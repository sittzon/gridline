// SPIKE. The editor's local server: the game's own page and modules (patched in memory, patches.js) with the editor
// on top. 127.0.0.1 only and read-only: there is nothing here that writes, so nothing to protect but the port.
//   node tools/editor/spike/server.js [level]        (PORT, default 8091)
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createStaticHost } from '../../../fieldkit/server/static.js';
import { attachWebSockets } from '../../../fieldkit/server/sockets.js';
import { startLoop } from '../../../fieldkit/server/loop.js';
import { requestPath, sendJson } from '../../../fieldkit/server/http.js';
import { MapFiles } from '../../../server/maps.js';
import { Game } from '../../../server/game.js';
import { TICK_RATE } from '../../../shared/constants.js';
import { PATCHES } from './patches.js';

const HERE = dirname(fileURLToPath(import.meta.url)), ROOT = resolve(HERE, '../../..');
const PORT = Number(process.env.PORT || 8091);
const HOSTS = new Set([`localhost:${PORT}`, `127.0.0.1:${PORT}`]);
const FILES = { '/js/renderer.js': 'public/js/renderer.js', '/js/houses.js': 'public/js/houses.js', '/js/main.js': 'public/js/main.js' };
const OWN = new Set(['world.js', 'refs.js', 'transform.js', 'editor.js', 'editor.css']);

// the game's renderer needs a world clock and weather: a battle with nobody in it, watched as the title screen does
const game = new Game({ maps: new MapFiles(), level: process.argv[2] || '1337', bots: 0, weather: 'clear', startHour: 11, dayMinutes: 0, log: () => {} });
const statics = createStaticHost({
  mounts: [...['core', 'wire', 'client', 'input', 'audio', 'assets', 'devtools', 'gfx'].map((d) => [`/fieldkit/${d}/`, join(ROOT, 'fieldkit', d)]), ['/shared/', join(ROOT, 'shared')], ['/', join(ROOT, 'public')]],
  dev: true, log: () => {},   // no service worker: it would serve yesterday's editor
});

const server = http.createServer((req, res) => {
  const path = requestPath(req);
  if (path === null || !HOSTS.has(req.headers.host)) { res.writeHead(400); return res.end(); }
  const send = (type, body) => { res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Frame-Options': 'SAMEORIGIN' }); res.end(body); };
  try {
    if (path === '/' || path === '/index.html') {
      return send('text/html; charset=utf-8', readFileSync(join(ROOT, 'public/index.html'), 'utf8')
        .replace('</head>', '<link rel="stylesheet" href="/spike/editor.css">\n</head>')
        .replace('<script type="module" src="/js/main.js"></script>', '<script type="module" src="/js/main.js"></script>\n<script type="module" src="/spike/editor.js"></script>'));
    }
    if (path === '/api/status') return sendJson(res, 200, game.info());   // the page under the editor asks for it
    if (path.startsWith('/maps/')) return game.maps.serve(req, res, path);   // the map it built: the editor's base
    if (Object.hasOwn(PATCHES, path)) return send('text/javascript; charset=utf-8', PATCHES[path](readFileSync(join(ROOT, FILES[path]), 'utf8')));
    if (path.startsWith('/spike/')) {
      const name = path.slice(7);
      if (!OWN.has(name)) { res.writeHead(404); return res.end(); }
      return send(name.endsWith('.css') ? 'text/css; charset=utf-8' : 'text/javascript; charset=utf-8', readFileSync(join(HERE, name)));
    }
  } catch (e) {
    console.error(`[editor spike] ${path}: ${e.message}`);
    res.writeHead(500); return res.end(e.message);
  }
  statics.serve(req, res, path);
});
attachWebSockets(server, { path: '/ws', allowedOrigins: [...HOSTS].map((h) => `http://${h}`), maxPerIp: 8, onConnection: (ws, ip) => game.handleConnection(ws, ip) });
startLoop({ rate: TICK_RATE, step: () => game.update() });
server.listen(PORT, '127.0.0.1', () => console.log(`[editor spike] listening on http://localhost:${PORT} (${game.map.name})`));
