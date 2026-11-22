// The maps this server built, as files (shared/mapfile.js) for its clients to play on: GET /maps/<hash>.glmap,
// named by what's in them, so a cached copy is never out of date. Only maps the server built are here: the route
// reads no disk and takes nothing from the request but which of them.
import { createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { brotliCompress, gzip, constants as zc } from 'node:zlib';
import { generateMap, liveMap } from '../shared/map.js';
import { encodeMap, decodeMap } from '../shared/mapfile.js';

const KEEP = 3;   // the map in play and the ones just before it (a download may still be running at a round change)
const ROUTE = /^\/maps\/([0-9a-f]{24})\.glmap$/;
const PACK = {   // off the loop's thread; browsers only offer brotli over HTTPS, so a game on the LAN gets gzip
  br: (b) => promisify(brotliCompress)(b, { params: { [zc.BROTLI_PARAM_QUALITY]: 5, [zc.BROTLI_PARAM_SIZE_HINT]: b.length } }),
  gzip: (b) => promisify(gzip)(b, { level: 6 }),
};

export class MapFiles {
  constructor() { this.files = new Map(); }

  // a level built: its live map for the server and its file for the clients, taken before play can write into it
  build(level) {
    const data = generateMap(level), bytes = encodeMap(data);
    return { map: liveMap(data), file: this.keep(bytes) };
  }
  // a saved map (server/library.js): the file is the map, sent on as it is
  open(bytes) { return { map: liveMap(decodeMap(bytes)), file: this.keep(bytes) }; }
  keep(bytes) {
    const file = { hash: createHash('sha256').update(bytes).digest('hex').slice(0, 24), size: bytes.length, bytes, packed: {} };
    const kept = this.files.get(file.hash);   // the same map again: its compressed copies still hold
    this.files.delete(file.hash);
    this.files.set(file.hash, kept || file);
    if (this.files.size > KEEP) this.files.delete(this.files.keys().next().value);
    return kept || file;
  }

  // answers a request under /maps/
  async serve(req, res, pathname, headers = {}) {
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, headers); return res.end(); }
    const file = this.files.get(ROUTE.exec(pathname)?.[1]);
    if (!file) { res.writeHead(404, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store', ...headers }); return res.end('Not found'); }
    const h = { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'public, max-age=31536000, immutable', Vary: 'Accept-Encoding', ...headers };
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
