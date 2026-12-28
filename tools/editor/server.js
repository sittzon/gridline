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
import { MAPS_DIR } from '../../server/library.js';
import { MapFiles } from '../../server/maps.js';
import { TICK_RATE } from '../../shared/constants.js';
import { Doc } from './disk.js';
import { Refused } from './model.js';
import { Playtest } from './playtest.js';
import { createSession, openingOf, trialOf, answer } from './session.js';
import { trial } from './trial.js';

const ROOT = fileURLToPath(new URL('../..', import.meta.url)), HERE = fileURLToPath(new URL('.', import.meta.url));
export const TOKEN_HEADER = 'x-gridline-editor', TOKEN = '1';   // a fixed value: the same link works every launch
const BODY_MAX = 16 * 1024;
// what the page loads of the editor's own (client.js and what it imports, at the addresses they import by)
const PAGE = new Map(['editor/client.js', 'editor/view.js', 'editor/thumbs.js', 'editor/spline.js', 'editor/shore.js', 'editor/brush.js', 'editor/editor.css', 'graphics.js', 'graphics.css'].map((f) => [`/tools/${f}`, join(HERE, '..', f)]));
const HEADERS = {
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Cross-Origin-Opener-Policy': 'same-origin', 'X-Frame-Options': 'DENY',
  'Content-Security-Policy': "default-src 'self'; connect-src 'self' ws:; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; worker-src 'self'; frame-ancestors 'none'",
};

export { openingOf };

export async function createEditor({ port = 8092, host = '127.0.0.1', dir = MAPS_DIR, level = 'map:opus-crossing', log = console.log } = {}) {
  if (host !== '127.0.0.1') throw new Error(`the editor runs on 127.0.0.1 only, not on ${host} (from another machine: ssh -L ${port}:127.0.0.1:${port})`);
  const doc = new Doc(dir), play = new Playtest();
  doc.open(openingOf(level));

  const { game, reads, writes, state, current } = createSession({ doc, maps: new MapFiles(), playing: () => play.url });

  const statics = createStaticHost({
    mounts: [...['core', 'wire', 'client', 'input', 'audio', 'assets', 'devtools', 'gfx', 'quality'].map((d) => [`/fieldkit/${d}/`, join(ROOT, 'fieldkit', d)]), ['/shared/', join(ROOT, 'shared')], ['/', join(ROOT, 'public')]],
    derive: modelPacks(join(ROOT, 'public', 'models')),
    dev: true, headers: HEADERS, log: () => {},   // no service worker: it would serve yesterday's editor
  });
  let hosts, origins;

  // what takes a process or a thread of its own
  Object.assign(writes, {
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
      return { ok: true, rev: doc.rev, ...(await trial(doc.built.bytes, doc.key, trialOf(b))) };
    },
  });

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
    const { status, out } = await answer(async (b) => table[name](req.method === 'POST' ? await body(req) : b), {}, (m) => log(`${m} (${name})`));
    return sendJson(res, status, out, HEADERS);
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
        return page(res, 'text/html; charset=utf-8', html.replace('</head>', '<meta name="gl-music" content="off">\n<link rel="stylesheet" href="/tools/graphics.css">\n<link rel="stylesheet" href="/tools/editor/editor.css">\n</head>').replace(tag, `${tag}\n<script type="module" src="/tools/editor/client.js"></script>`));
      }
      if (path.startsWith('/tools/')) {
        if (PAGE.has(path)) return page(res, path.endsWith('.css') ? 'text/css; charset=utf-8' : 'text/javascript; charset=utf-8', readFileSync(PAGE.get(path)));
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
