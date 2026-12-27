#!/usr/bin/env node
// The level editor's own process: npm run editor [-- <level or saved map>]
//
// 127.0.0.1 only and no part of the game server, which has no route that writes. This one's routes do, so:
//   - it refuses to be bound to anything else;
//   - every request: from this machine, the exact Host (DNS rebinding), not relayed by a proxy;
//   - every /editor/api/ call: the editor's own header (a page elsewhere can't send it without a CORS preflight,
//     and there are no CORS headers), never from another site (Sec-Fetch-Site); a write also the exact Origin and JSON;
//   - it writes maps/<slug>.glmap and .glproject, and nothing else.
//
// The view is the game's. This process runs a battle with nobody in it on the map being edited; the game's own
// client watches it as a title screen does, and after each edit is sent the new map as at a new round.
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createStaticHost } from '../../fieldkit/server/static.js';
import { modelPacks } from '../../server/packs.js';
import { attachWebSockets } from '../../fieldkit/server/sockets.js';
import { startLoop } from '../../fieldkit/server/loop.js';
import { requestPath, sendJson, fromLoopback } from '../../fieldkit/server/http.js';
import { Game } from '../../server/game.js';
import { MAPS_DIR } from '../../server/library.js';
import { TICK_RATE } from '../../shared/constants.js';
import { BIOMES } from '../../shared/biomes.js';
import { decodeMap } from '../../shared/mapfile.js';
import { BASE_MAPS, parseLevelKey, isSavedMap } from '../../shared/levels.js';
import { LIMITS } from '../../server/mapcheck.js';
import { Doc, Conflict } from './document.js';
import { Refused } from './model.js';
import { Playtest } from './playtest.js';
import { MARKS } from './marks.js';
import { CATALOGUE, catalogueHouse } from './houses.js';
import { trial } from './trial.js';
import { BRUSHES } from './roads.js';
import { PAINTS, BARREL_LOOKS } from './paint.js';
import { PIECES } from './pieces.js';

const ROOT = fileURLToPath(new URL('../..', import.meta.url)), HERE = fileURLToPath(new URL('.', import.meta.url));
export const TOKEN_HEADER = 'x-gridline-editor', TOKEN = '1';   // a fixed value: the same link works every launch
const BODY_MAX = 16 * 1024;
const PAGE = new Map([['client.js', 'text/javascript; charset=utf-8'], ['view.js', 'text/javascript; charset=utf-8'], ['thumbs.js', 'text/javascript; charset=utf-8'], ['spline.js', 'text/javascript; charset=utf-8'], ['shore.js', 'text/javascript; charset=utf-8'], ['brush.js', 'text/javascript; charset=utf-8'], ['editor.css', 'text/css; charset=utf-8'], ['graphics.js', 'text/javascript; charset=utf-8'], ['graphics.css', 'text/css; charset=utf-8']]);
const SHARED = new Set(['graphics.js', 'graphics.css']);   // (the model lab's too: in tools/)
// a catalogue house's boxes, for its thumbnail on the shelf (the page draws them): [x0, y0, z0, x1, y1, z1, kind], round its middle
const boxesOf = new Map();
function houseBoxes(key) {
  if (!boxesOf.has(key)) {
    const { boxes } = catalogueHouse(key, 1, 'countryside'), live = boxes.filter((b) => b.min[1] > -50);
    const cx = (Math.min(...live.map((b) => b.min[0])) + Math.max(...live.map((b) => b.max[0]))) / 2, cz = (Math.min(...live.map((b) => b.min[2])) + Math.max(...live.map((b) => b.max[2]))) / 2, y = Math.min(...live.map((b) => b.min[1]));
    const r = (v) => Math.round(v * 100) / 100;
    boxesOf.set(key, live.map((b) => [r(b.min[0] - cx), r(b.min[1] - y), r(b.min[2] - cz), r(b.max[0] - cx), r(b.max[1] - y), r(b.max[2] - cz), b.kind]));
  }
  return boxesOf.get(key);
}
const HEADERS = {
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Cross-Origin-Opener-Policy': 'same-origin', 'X-Frame-Options': 'DENY',
  'Content-Security-Policy': "default-src 'self'; connect-src 'self' ws:; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; worker-src 'self'; frame-ancestors 'none'",
};

// a key as a game takes it -> what Doc.open takes
export function openingOf(level) {
  const key = parseLevelKey(level);
  if (key === null) throw new Refused(`"${level}" is not a seed, seed@biome, base map or map:<slug>`);
  if (isSavedMap(key)) return { slug: key.slice(4) };
  if (typeof key === 'number') return { seed: key };
  if (key.includes('@')) { const [seed, biome] = key.split('@'); return { seed: Number(seed), biome }; }
  return { level: key };
}

export async function createEditor({ port = 8092, host = '127.0.0.1', dir = MAPS_DIR, level = 'map:opus-crossing', log = console.log } = {}) {
  if (host !== '127.0.0.1') throw new Error(`the editor runs on 127.0.0.1 only, not on ${host} (from another machine: ssh -L ${port}:127.0.0.1:${port})`);
  const doc = new Doc(dir), play = new Playtest();
  doc.open(openingOf(level));

  // the battle with nobody in it
  const info = (built = doc.built) => ({ key: doc.key, name: built.data.name, seed: built.data.seed, biome: built.data.biome, respawn: built.data.saved?.respawn ?? undefined, tickets: built.data.saved?.tickets, bots: built.data.saved?.bots, strike: built.data.saved?.strike, bytes: built.bytes });
  const savedMaps = new Map([[doc.key, info()]]);
  const game = new Game({ levels: [doc.key], savedMaps, bots: 0, weather: 'clear', startHour: 11, dayMinutes: 0, log: () => {} });
  let shown = doc.built, unshown = 0;
  // what's watched: the document's map, or one a drag is trying out (built.data is the same map's)
  const show = (built = doc.built) => {
    if (shown === built) return;
    savedMaps.clear(); savedMaps.set(doc.key, info(built));
    game.levels = [doc.key]; game.levelIndex = 0;
    game.loadMap(doc.key);
    game.restartRound();   // sends everyone watching the new map
    shown = built;
  };

  const statics = createStaticHost({
    mounts: [...['core', 'wire', 'client', 'input', 'audio', 'assets', 'devtools', 'gfx', 'quality'].map((d) => [`/fieldkit/${d}/`, join(ROOT, 'fieldkit', d)]), ['/shared/', join(ROOT, 'shared')], ['/', join(ROOT, 'public')]],
    derive: modelPacks(join(ROOT, 'public', 'models')),
    dev: true, headers: HEADERS, log: () => {},   // no service worker: it would serve yesterday's editor
  });
  let hosts, origins;

  let baseFor = null, baseHeights = null;
  const baseGround = () => {
    if (baseFor !== doc.base) { const H = Float32Array.from(decodeMap(doc.base.bytes).heights); baseHeights = Buffer.from(H.buffer).toString('base64'); baseFor = doc.base; }
    return baseHeights;
  };
  const state = (more = {}, quick = false) => ({ ok: true, ...doc.state({ quick }), hash: game.mapFile.hash, round: game.round, playing: play.url, ...more });
  const reads = {
    state: () => state(),
    objects: () => ({ ok: true, hash: game.mapFile.hash, ...doc.built.owners }),
    ground: () => ({ ok: true, hash: game.mapFile.hash, heights: baseGround() }),   // the base's heights, for the page's restore brush
    catalog: () => ({
      ok: true, brushes: BRUSHES, paints: PAINTS, looks: BARREL_LOOKS, pieces: Object.entries(PIECES).map(([key, p]) => ({ key, ...p })), houses: Object.entries(CATALOGUE).map(([key, c]) => ({ key, name: c.name, w: c.w, d: c.d, barn: !!c.barn, boxes: houseBoxes(key) })), marks: Object.entries(MARKS).map(([key, c]) => ({ key, name: c.name })), maps: doc.list(), recover: doc.recoverable(), levels: BASE_MAPS.map(({ key, name }) => ({ key, name })), limits: LIMITS,
      biomes: Object.values(BIOMES).filter((b) => !b.planned).map((b) => ({ key: b.key, name: b.name, size: b.size ?? 400 })),
    }),
  };
  const current = (b) => { if (b.rev !== doc.rev) throw new Conflict('stale', 'the map has changed since (another tab?)', { state: state() }); };
  const writes = {
    open(b) { doc.open(b.what, { discard: b.discard === true }); show(); return state(); },
    preview(b) {
      current(b);
      if (b.show !== true) return { ok: true, why: doc.preview(b.op) };
      // a drag: the map it would make is shown as it goes (unless the page has since said it's done with it)
      const { why, built } = doc.tryOut(b.op);
      if (Number.isInteger(b.seq) && b.seq > unshown) show(built ?? doc.built);
      return { ok: true, why };
    },
    unpreview(b) { if (Number.isInteger(b.seq)) unshown = Math.max(unshown, b.seq); show(); return { ok: true }; },
    edit(b) { current(b); doc.edit(b.op); show(); return state({ became: doc.became }, true); },   // (the check follows: GET state)
    undo(b) { current(b); doc.undo(); show(); return state({}, true); },
    redo(b) { current(b); doc.redo(); show(); return state({}, true); },
    jump(b) { current(b); doc.jump(b.n); show(); return state({}, true); },   // through the history: n steps back (< 0) or on
    save(b) { current(b); const file = doc.save(String(b.slug ?? ''), { replace: b.replace ?? null }); show(); return state({ file }); },
    async play(b) {
      current(b);
      if (doc.built.wrong) throw new Refused(`it can’t be played: ${doc.built.wrong}`);
      await play.start(doc.key, doc.built.bytes);
      return state();
    },
    stop() { play.stop(); return state(); },
    async trial(b) {   // a battle of bots on the map as it is, in a worker
      current(b);
      if (doc.built.wrong) throw new Refused(`bots can’t play it: ${doc.built.wrong}`);
      const bots = Number.isInteger(b.bots) && b.bots >= 2 && b.bots <= 64 ? b.bots : 16, rounds = Number.isInteger(b.rounds) && b.rounds >= 1 && b.rounds <= 8 ? b.rounds : 1;
      return { ok: true, rev: doc.rev, ...(await trial(doc.built.bytes, doc.key, { seconds: 180, bots, rounds })) };
    },
  };

  function mayCall(req) {
    if (req.headers[TOKEN_HEADER] !== TOKEN) return false;
    const site = req.headers['sec-fetch-site'];
    if (site !== undefined && site !== 'same-origin' && site !== 'none') return false;
    const { origin } = req.headers;
    if (origin !== undefined && !origins.includes(origin)) return false;
    return req.method === 'GET' || (origin !== undefined && /^application\/json\b/.test(req.headers['content-type'] || ''));
  }
  function body(req) {
    return new Promise((resolve, reject) => {
      const parts = [];
      let n = 0;
      req.on('data', (d) => { n += d.length; if (n > BODY_MAX) reject(new Refused('too much at once')); else parts.push(d); });
      req.on('end', () => {
        try {
          const v = JSON.parse(Buffer.concat(parts).toString('utf8') || '{}');
          if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('not an object');
          resolve(v);
        } catch { reject(new Refused('that isn’t JSON')); }
      });
      req.on('error', reject);
    });
  }
  async function api(req, res, name) {
    if (!mayCall(req)) { res.writeHead(403, HEADERS); return res.end(); }
    const table = req.method === 'GET' ? reads : req.method === 'POST' ? writes : {};
    if (!Object.hasOwn(table, name)) { res.writeHead(404, HEADERS); return res.end(); }
    try {
      const out = await table[name](req.method === 'POST' ? await body(req) : {});
      return sendJson(res, 200, out, HEADERS);
    } catch (e) {
      if (e instanceof Conflict) return sendJson(res, 409, { ok: false, code: e.code, error: e.message, ...e.more }, HEADERS);
      if (e instanceof Refused) return sendJson(res, 422, { ok: false, error: e.message }, HEADERS);
      log(`[editor] ${name}: ${e.stack || e}`);
      return sendJson(res, 500, { ok: false, error: `the editor failed: ${e.message}` }, HEADERS);
    }
  }

  function page(res, type, text) {
    res.writeHead(200, { ...HEADERS, 'Content-Type': type, 'Cache-Control': 'no-store' });
    res.end(text);
  }
  const server = http.createServer((req, res) => {
    const path = requestPath(req);
    if (path === null) { res.writeHead(400); return res.end(); }
    if (!fromLoopback(req) || !hosts.includes(req.headers.host)) { res.writeHead(403); return res.end(); }
    if (path.startsWith('/editor/api/')) return void api(req, res, path.slice(12));
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, HEADERS); return res.end(); }
    try {
      if (path === '/' || path === '/index.html') {
        const tag = '<script type="module" src="/js/main.js"></script>', html = readFileSync(join(ROOT, 'public/index.html'), 'utf8');
        if (!html.includes(tag) || !html.includes('</head>')) throw new Error('public/index.html: where the game’s script is added has changed');
        return page(res, 'text/html; charset=utf-8', html.replace('</head>', '<meta name="gl-music" content="off">\n<link rel="stylesheet" href="/editor/graphics.css">\n<link rel="stylesheet" href="/editor/editor.css">\n</head>').replace(tag, `${tag}\n<script type="module" src="/editor/client.js"></script>`));
      }
      if (path.startsWith('/editor/')) {
        const name = path.slice(8);
        if (PAGE.has(name)) return page(res, PAGE.get(name), readFileSync(join(HERE, SHARED.has(name) ? '..' : '', name)));
        res.writeHead(404, HEADERS); return res.end();
      }
      if (path === '/api/status') return sendJson(res, 200, game.info(), HEADERS);   // the game's page asks for it
      if (path.startsWith('/maps/')) return void game.maps.serve(req, res, path, HEADERS);
    } catch (e) {
      log(`[editor] ${path}: ${e.message}`);
      res.writeHead(500, HEADERS); return res.end();
    }
    statics.serve(req, res, path);
  });

  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, host, resolve); });
  const at = server.address().port;
  hosts = [`127.0.0.1:${at}`, `localhost:${at}`];
  origins = hosts.map((h) => `http://${h}`);
  const sockets = attachWebSockets(server, { path: '/ws', allowedOrigins: origins, maxPerIp: 16, onConnection: (ws, ip) => game.handleConnection(ws, ip) });   // (an Origin is required)
  const keep = () => { try { doc.autosave(); } catch (e) { log(`[editor] autosave: ${e.message}`); } };
  const autosaving = setInterval(keep, 20000);   // the work since the last save, kept beside the maps (Doc.autosave)
  const loop = startLoop({ rate: TICK_RATE, step: () => game.update(), log: (msg, e) => { if (e) log(msg, e); } });   // (building land holds it up: only errors are news)
  return {
    port: at, origin: origins[0], url: `${origins[0]}/`, doc, game, play,
    close() {
      clearInterval(autosaving); keep();
      play.stop();
      loop.stop();
      for (const ws of sockets.conns) ws.terminate();
      server.closeAllConnections();
      return new Promise((resolve) => server.close(resolve));
    },
  };
}

if (import.meta.main ?? process.argv[1]?.endsWith('server.js')) {
  const level = process.argv[2];
  try {
    const editor = await createEditor({
      port: Number(process.env.PORT || 8092), dir: process.env.MAPS_DIR || MAPS_DIR, level,
      host: !process.env.HOST || process.env.HOST === 'localhost' ? '127.0.0.1' : process.env.HOST,
    });
    // An OSC 8 hyperlink, so the link is one click in a terminal that knows them.
    const link = process.stdout.isTTY && !process.env.NO_COLOR ? `\x1b]8;;${editor.url}\x1b\\${editor.url}\x1b]8;;\x1b\\` : editor.url;
    console.log(`Gridline level editor (this machine only)\n\n  ${link}\n\nCtrl-C stops it.`);
    const end = () => { try { editor.doc.autosave(); } catch { /* as it is */ } editor.play.stop(); process.exit(0); };
    process.on('SIGINT', end); process.on('SIGTERM', end);
    process.on('exit', () => editor.play.stop());
  } catch (e) {
    console.error(`editor: ${e.message}`);
    process.exit(1);
  }
}
