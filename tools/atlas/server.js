#!/usr/bin/env node
// The seed atlas: every generated seed (1-100, and 1337) and every base map, as the server builds it today, drawn
// from above with its facts, grouped by biome, for picking the curated maps. npm run atlas (port 8095, this machine
// only), or behind npm run tools at atlas.localhost:8097 (tools/hub.js).
//
// The levels are built in worker threads (render.js: the generator itself, so a map takes 0.3-3 s) and kept in
// tools/atlas/out/<generator hash>/ (gitignored): a level's image and facts are built once, and built again only when
// the generator's code changes (every .js under shared/, and render.js). The page shows each as it lands.
import { createServer } from 'node:http';
import { Worker } from 'node:worker_threads';
import { createHash } from 'node:crypto';
import { availableParallelism } from 'node:os';
import { readFile, writeFile, mkdir, readdir, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BASE_MAPS } from '../../shared/levels.js';
import { savedMapsIn, savedMapStamp } from '../../server/library.js';
import { fileId } from './render.js';

const HERE = dirname(fileURLToPath(import.meta.url)), ROOT = join(HERE, '..', '..'), OUT = join(HERE, 'out');
const PORT = Number(process.env.PORT || 8095);
// what the atlas shows: the saved maps in maps/ (the curated ones), the base maps, the generated seeds the server
// allows (SEED_MAX, default 100) and 1337 (kept on purpose: Opus Crossing's land)
const KEYS = () => [...savedMapsIn().map((m) => m.key), ...BASE_MAPS.map((l) => l.key), ...[...Array(Number(process.env.SEED_MAX || 100)).keys()].map((i) => String(i + 1)), '1337'];
// a saved map's file as it is now (its size and time): built again when it changes; '' for anything generated
const stampOf = (key) => (key.startsWith('map:') ? savedMapStamp(key) ?? '' : '');

// the generator's hash: what a cached level was built from (a saved map also by its file's stamp)
async function generatorHash() {
  const h = createHash('sha1'), files = [];
  const walk = async (dir) => {
    for (const e of await readdir(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) await walk(p); else if (e.name.endsWith('.js')) files.push(p);
    }
  };
  await walk(join(ROOT, 'shared'));
  files.sort().push(join(HERE, 'render.js'));
  for (const f of files) h.update(f.slice(ROOT.length)).update(await readFile(f));
  return h.digest('hex').slice(0, 12);
}

// the atlas's state: the levels done (their facts), queued and failed, for the generator as it is now
// (out, keys: another cache directory and level list, for tests)
export function createAtlas({ port = PORT, workers = Math.max(1, Math.min(4, availableParallelism() - 2)), log = () => {}, out = OUT, keys: keysOf = KEYS } = {}) {
  const st = { gen: null, dir: null, done: new Map(), failed: new Map(), queue: [], busy: 0, started: 0 };
  let pool = [], checking = null;

  // look at the generator again; a new hash starts a new run (what the old one built is thrown away)
  function check(force = false) {
    return (checking ??= (async () => {
      try {
        const gen = await generatorHash();
        if (gen === st.gen && !force) {   // the same generator: only saved maps that came, went or changed since
          const keys = keysOf(), now = new Set(keys);
          for (const k of [...st.done.keys()]) if (!now.has(k) || st.done.get(k).stamp !== stampOf(k)) st.done.delete(k);
          const add = keys.filter((k) => !st.done.has(k) && !st.queue.includes(k) && !pool.some((w) => w.key === k));
          if (add.length) { for (const k of add) st.failed.delete(k); st.queue.unshift(...add); log(`atlas: building ${add.join(', ')}`); pump(); }
          return;
        }
        st.gen = gen; st.dir = join(out, gen); st.done = new Map(); st.failed = new Map(); st.started = Date.now();
        if (force) await rm(st.dir, { recursive: true, force: true });
        await mkdir(st.dir, { recursive: true });
        for (const old of await readdir(out)) if (old !== gen) await rm(join(out, old), { recursive: true, force: true });   // (only our own cache)
        const keys = keysOf();
        for (const key of keys) {
          const f = join(st.dir, `${fileId(key)}.json`);
          if (existsSync(f) && existsSync(join(st.dir, `${fileId(key)}.png`))) {
            try { const s = JSON.parse(await readFile(f, 'utf8')); if (s.stamp === stampOf(key)) { st.done.set(key, s); continue; } } catch { /* built again */ }
          }
        }
        // the saved and base maps and the default rotation's seeds first, then the rest in order
        const first = new Set(['1337', '18', '42', '99', '20']), rank = (k) => (k.startsWith('map:') ? 0 : /^\d+$/.test(k) ? (first.has(k) ? 2 : 3) : 1);
        st.queue = keys.filter((k) => !st.done.has(k)).sort((a, b) => rank(a) - rank(b));
        if (st.queue.length) log(`atlas: building ${st.queue.length} levels (generator ${gen}, ${st.done.size} kept)`);
        pump();
      } finally { checking = null; }
    })());
  }

  // hand the queue to the workers (started as needed, stopped once it's empty)
  function pump() {
    while (pool.length < workers && st.queue.length > pool.length) {
      const w = new Worker(join(HERE, 'worker.js'));
      w.gen = st.gen; w.idle = true;
      w.on('message', (m) => onDone(w, m));
      w.on('error', (e) => { log(`atlas: worker failed: ${e.message}`); if (w.key) st.failed.set(w.key, String(e.message)); drop(w); });
      pool.push(w);
    }
    for (const w of pool) if (w.idle && st.queue.length) { w.idle = false; w.key = st.queue.shift(); w.gen = st.gen; w.postMessage({ key: w.key, stamp: stampOf(w.key) }); }
    for (const w of [...pool]) if (w.idle && !st.queue.length) drop(w);
  }
  function drop(w) { pool = pool.filter((x) => x !== w); w.terminate(); }
  async function onDone(w, m) {
    w.idle = true; w.key = null;
    if (w.gen === st.gen) {   // (a result for an older generator is dropped)
      if (m.error) { st.failed.set(m.key, m.error); log(`atlas: ${m.key} failed: ${m.error}`); }
      else {
        await writeFile(join(st.dir, `${fileId(m.key)}.png`), Buffer.from(m.png));
        await writeFile(join(st.dir, `${fileId(m.key)}.json`), JSON.stringify(m.stats));
        st.done.set(m.key, m.stats);
        if (!st.queue.length && pool.every((x) => x === w || x.idle)) log(`atlas: done, ${st.done.size} levels in ${((Date.now() - st.started) / 1000).toFixed(0)} s`);
      }
    }
    pump();
  }

  const json = (res, code, body) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(body)); };
  const server = createServer(async (req, res) => {
    try {
      // loopback only, for our own host name (no DNS rebinding), from our own page (no other origin)
      const host = req.headers.host || '';
      if (!/^(127\.0\.0\.1|localhost|\[::1\]):\d+$/.test(host)) { res.writeHead(403); return res.end(); }
      const origin = req.headers.origin;
      if (origin && origin !== `http://${host}`) { res.writeHead(403); return res.end(); }
      const url = new URL(req.url, `http://${host}`), path = url.pathname;
      if (req.method === 'POST') {
        if (req.headers['x-atlas'] !== '1') { res.writeHead(403); return res.end(); }
        if (path === '/api/rebuild') { await check(true); return json(res, 200, { ok: true }); }
        res.writeHead(404); return res.end();
      }
      if (req.method !== 'GET') { res.writeHead(405); return res.end(); }
      if (path === '/' || path === '/index.html') {
        const page = await readFile(join(HERE, 'index.html'));
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY', 'X-Content-Type-Options': 'nosniff' });
        return res.end(page);
      }
      if (path === '/api/state') {
        if (url.searchParams.has('check')) await check();
        return json(res, 200, { gen: st.gen, total: st.done.size + st.queue.length + st.failed.size + pool.filter((w) => !w.idle).length,
          levels: [...st.done.values()], failed: [...st.failed].map(([key, error]) => ({ key, error })), building: pool.filter((w) => !w.idle).map((w) => w.key), queued: st.queue.length });
      }
      const img = /^\/img\/([a-z0-9.-]{1,48})\.png$/.exec(path), key = img && img[1].replace('.', ':');
      if (img && st.done.has(key)) {
        const data = await readFile(join(st.dir, `${fileId(key)}.png`));
        res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': data.length, 'Cache-Control': 'private, max-age=31536000, immutable' });   // (the page asks with ?g=<generator>&s=<file stamp>)
        return res.end(data);
      }
      res.writeHead(404); res.end();
    } catch (e) {
      log(`atlas: ${e.stack || e}`);
      if (!res.headersSent) json(res, 500, { error: String(e.message || e) }); else res.end();
    }
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      const at = server.address().port;
      check();
      resolve({ port: at, url: `http://127.0.0.1:${at}/`, close: () => new Promise((r) => { for (const w of pool) w.terminate(); pool = []; st.queue = []; server.closeAllConnections(); server.close(r); }) });
    });
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const atlas = await createAtlas({ log: console.log });
  console.log(`seed atlas: ${atlas.url}  (built levels kept in ${OUT})`);
}
