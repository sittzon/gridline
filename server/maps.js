// The maps this server built, as files (shared/mapfile.js) for its clients to play on: GET /maps/<hash>.glmap,
// named by what's in them, so a cached copy is never out of date. Only maps the server built are here: the route
// reads no disk and takes nothing from the request but which of them. Beside each, GET /maps/<hash>.scenery: where the scenery
// past its edge stands (shared/placement.js), worked out here once for everyone.
import { createHash } from 'node:crypto';
import { Worker } from 'node:worker_threads';
import { promisify } from 'node:util';
import { brotliCompress, gzip, constants as zc } from 'node:zlib';
import { liveMap } from '../shared/map.js';
import { generateMap } from '../shared/mapgen.js';
import { encodeMap, decodeMap } from '../shared/mapfile.js';
import { strikeLayout } from '../shared/gen/base.js';

const BUILT = 8;   // levels' encoded maps kept by key: one played before is decoded (~20 ms), not generated again
const KEEP = 3;   // files no match holds, kept as well, newest first (a download may still be running after a round change)
const ROUTE = /^\/maps\/([0-9a-f]{24})\.(glmap|scenery)$/;
const PACK = {   // off the loop's thread; browsers only offer brotli over HTTPS, so a game on the LAN gets gzip
  br: (b) => promisify(brotliCompress)(b, { params: { [zc.BROTLI_PARAM_QUALITY]: 5, [zc.BROTLI_PARAM_SIZE_HINT]: b.length } }),
  gzip: (b) => promisify(gzip)(b, { level: 6 }),
};

const SCENERY_AGAIN = 30000;   // ms

export class MapFiles {
  // One store for every match on the server (server/lobby.js): the /maps/ route serves any match's file. Each match
  // holds the files it plays and has just played (hold), so another match's round change can't drop a file whose
  // download is still running; beyond those, the KEEP newest stay.
  constructor() { this.files = new Map(); this.built = new Map(); this.jobs = new Map(); this.holds = new Map(); }

  hold(owner, hashes) { this.holds.set(owner, new Set(hashes.filter(Boolean))); this.trim(); }
  release(owner) { if (this.holds.delete(owner)) this.trim(); }
  held(hash) { for (const s of this.holds.values()) if (s.has(hash)) return true; return false; }
  trim() {
    let loose = 0;
    for (const hash of [...this.files.keys()].reverse()) if (!this.held(hash) && ++loose > KEEP) this.files.delete(hash);
  }

  // a level built: its live map for the server and its file for the clients, taken before play can write into it.
  // Built before (or by prebuild): decoded from its bytes, a fresh copy, as the clients do.
  // A strike round's level (Game.levelFor): { key: '<key>!strike<team>', strike: team, def: the level } - the level's
  // map with that side's base laid out on it (shared/gen/base.js), a map of its own.
  build(level) {
    const known = this.built.get(level.key);
    if (known) return this.open(known.bytes);
    const src = level.def || level, data = src.bytes ? decodeMap(src.bytes) : generateMap(src);
    if (level.strike != null) strikeLayout(data, level.strike);
    const out = encodeMap(data);
    return { map: liveMap(data), file: this.remember(level.key, out) };
  }
  // build a level in a worker thread, so a round change finds it done (no stall on the loop) and its file can be
  // offered to the clients while the round-end card is up (fileFor). A build still running at the change is not
  // waited for: build() then generates it on the spot, as before.
  prebuild(level) {
    const key = level.key;
    if (this.built.has(key) || this.jobs.has(key) || level.def?.bytes) return;   // (a saved map's strike layout: built on the spot, it's only decoded)
    let w;
    try { w = new Worker(new URL('./map-worker.js', import.meta.url), { workerData: { key: (level.def || level).key, strike: level.strike ?? null } }); } catch { return; }
    w.unref();
    let finish;
    const job = { worker: w, ready: new Promise((r) => { finish = r; }) };
    this.jobs.set(key, job);
    const done = () => { if (this.jobs.get(key) === job) this.jobs.delete(key); finish(this.built.has(key)); };
    w.once('message', (bytes) => {
      if (!this.built.has(key)) {
        const file = this.remember(key, bytes);
        if (!file.packed.br) { const br = file.packed.br = PACK.br(file.bytes); br.catch(() => { if (file.packed.br === br) file.packed.br = null; }); }   // compressed before the clients ask
        this.scenery(file);   // (and its scenery placed)
      }
      done();
    });
    w.once('error', done);
    w.once('exit', done);
  }
  // a level built off the loop's thread before a match starts on it (server/lobby.js): resolves true once build()
  // will only decode it, false if the worker couldn't (build() then generates it on the spot)
  prepare(level) {
    if (level.bytes || level.def?.bytes || this.built.has(level.key)) return Promise.resolve(true);
    this.prebuild(level);
    return this.jobs.get(level.key)?.ready ?? Promise.resolve(false);
  }
  // the file of a level already built (null while it builds, or if it isn't)
  fileFor(key) {
    const known = this.built.get(key);
    if (!known) return null;
    return this.files.get(known.hash) || this.keep(known.bytes);
  }
  remember(key, bytes) {
    const file = this.keep(bytes);
    this.built.delete(key); this.built.set(key, { bytes, hash: file.hash });
    if (this.built.size > BUILT) this.built.delete(this.built.keys().next().value);
    return file;
  }
  // a saved map (server/library.js): the file is the map, sent on as it is
  open(bytes) { return { map: liveMap(decodeMap(bytes)), file: this.keep(bytes) }; }
  keep(bytes) {
    const file = { hash: createHash('sha256').update(bytes).digest('hex').slice(0, 24), size: bytes.length, bytes, packed: {} };
    const kept = this.files.get(file.hash);   // the same map again: its compressed copies still hold
    this.files.delete(file.hash);
    this.files.set(file.hash, kept || file);
    this.trim();
    return kept || file;
  }

  // a map's scenery, worked out in a worker the first time someone asks (~0.2 s) and kept with its file: a promise of { bytes, packed },
  // null if it couldn't be (the page then works it out itself): tried again when it's asked for SCENERY_AGAIN later, not at every request
  scenery(file) {
    if (file.failedAt && Date.now() - file.failedAt >= SCENERY_AGAIN) file.scenery = file.failedAt = null;
    return file.scenery ||= new Promise((done) => {
      const w = new Worker(new URL('./scenery-worker.js', import.meta.url), { workerData: { bytes: file.bytes } });
      w.unref();
      w.once('message', (bytes) => done({ bytes, packed: {} }));
      w.once('error', (e) => { console.warn(`[maps] scenery: ${e.message}`); done(null); });
      w.once('exit', () => done(null));
    }).catch(() => null).then((made) => { if (!made) file.failedAt = Date.now(); return made; });
  }

  // answers a request under /maps/
  async serve(req, res, pathname, headers = {}) {
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, headers); return res.end(); }
    const [, hash, kind] = ROUTE.exec(pathname) || [], map = this.files.get(hash), file = map && kind === 'scenery' ? await this.scenery(map) : map;
    if (!file) { res.writeHead(404, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store', ...headers }); return res.end('Not found'); }
    // (the scenery's name is its map's, not its own contents': a new build may place it otherwise)
    const h = { 'Content-Type': 'application/octet-stream', 'Cache-Control': kind === 'scenery' ? 'no-store' : 'public, max-age=31536000, immutable', Vary: 'Accept-Encoding', ...headers };
    const accepts = req.headers['accept-encoding'] || '';
    const enc = /\bbr\b/.test(accepts) ? 'br' : /\bgzip\b/.test(accepts) ? 'gzip' : null;
    let body = file.bytes;
    if (enc) {
      try {
        body = await (file.packed[enc] ||= PACK[enc](file.bytes));   // once, however many ask at a round change
        h['Content-Encoding'] = enc;
      } catch { file.packed[enc] = null; body = file.bytes; }
    }
    h['Content-Length'] = body.length;
    res.writeHead(200, h);
    res.end(req.method === 'HEAD' ? undefined : body);
  }
}
