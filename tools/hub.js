#!/usr/bin/env node
// The developer tools in one: npm run tools [-- <level>]   (this machine only, one port: 8097, or PORT)
//
// Starts the level editor (tools/editor), the model lab (tools/model-lab), the sound lab (tools/sound) and the seed
// atlas (tools/atlas) and motion capture (tools/mocap) in this one
// process, each on a port of its own that only this front server uses, and puts them all behind one port by host
// name: every *.localhost name is this machine (macOS and the browsers resolve them so), and the game's page each tool
// serves asks for absolute paths (/js/, /models/, /ws ...), so a tool can't live under a path of the port - it gets a
// name instead:
//   http://localhost:8097/            a small page to pick one
//   http://editor.localhost:8097/     the level editor
//   http://models.localhost:8097/     the model lab
//   http://sounds.localhost:8097/     the sound lab
//   http://atlas.localhost:8097/      the seed atlas
//   http://mocap.localhost:8097/      motion capture (its phone link listens on the LAN itself, https, once asked)
// and localhost:8097/editor, /models, /sounds, /atlas, /mocap forward there: typed without http:// an address bar takes
// "editor.localhost:8097" for a link of a kind called editor.localhost (and searches for it), never "localhost:8097/..."
// Requests and web sockets are passed on as they are, with the tool's own Host and Origin put in their place, so each
// tool's own checks (loopback, its host, its origin, the editor's token) still hold; this server first checks that
// the request is from this machine, for one of these names, and (with an Origin) from that same name's page.
// <level>: the map the editor opens and the model lab stages on (default map:opus-crossing).
import http from 'node:http';
import net from 'node:net';
import { createEditor } from './editor/server.js';
import { createLab } from './model-lab/server.js';
import { createSoundLab } from './sound/server.js';
import { createAtlas } from './atlas/server.js';
import { createMocap } from './mocap/server.js';

const PORT = Number(process.env.PORT || 8097), LEVEL = process.argv[2] || 'map:opus-crossing';
const TOOLS = [
  { host: 'editor', name: 'Level editor', what: 'Flags, houses, roads, ground, bot trials - on the game’s own view of the map.' },
  { host: 'models', name: 'Model lab', what: 'Characters, clips, vehicles, weapons and props one at a time, with their checks and your notes.' },
  { host: 'sounds', name: 'Sound lab', what: 'Every sound scene rendered through the game’s audio, analysed, rated and compared.' },
  { host: 'atlas', name: 'Seed atlas', what: 'Every seed, base map and saved map drawn from above with its facts, by biome, to pick from.' },
  { host: 'mocap', name: 'Motion capture', what: 'Phones (by a QR code) and webcams filming you, 2D pose on each, clocks lined up, takes recorded.' },
];

// the short ways in, on localhost:8097 itself (/editor, /models, /sounds, /atlas, and the npm scripts' names)
const SHORT = { editor: 'editor', models: 'models', 'model-lab': 'models', sounds: 'sounds', 'sound-lab': 'sounds', atlas: 'atlas', 'seed-atlas': 'atlas', mocap: 'mocap' };
const log = (...a) => console.log(...a);
const [editor, lab, sound, atlas, mocap] = await Promise.all([
  createEditor({ port: 0, host: '127.0.0.1', level: LEVEL, log }),
  createLab({ port: 0, level: LEVEL, log }),
  createSoundLab({ port: 0 }),
  createAtlas({ port: 0, log }),
  createMocap({ port: 0, log }),
]);
const backend = { editor: editor.port, models: lab.port, sounds: sound.port, atlas: atlas.port, mocap: mocap.port };

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const home = new Set([`localhost:${PORT}`, `127.0.0.1:${PORT}`, `[::1]:${PORT}`, `tools.localhost:${PORT}`]);
// which tool a request is for ('home': the picker), or null when it mustn't be answered at all
function route(req) {
  if (!LOOPBACK.has(req.socket.remoteAddress)) return null;
  const host = String(req.headers.host || '').toLowerCase();
  const origin = req.headers.origin;
  if (origin !== undefined && origin !== `http://${host}`) return null;   // only a tool's own page talks to it
  if (home.has(host)) return 'home';
  const name = host.endsWith(`.localhost:${PORT}`) ? host.slice(0, -`.localhost:${PORT}`.length) : null;
  return name && backend[name] ? name : null;
}
// the request's headers for the tool: its own host and origin in place of ours
function headersFor(req, port) {
  const out = [];
  for (let i = 0; i < req.rawHeaders.length; i += 2) {
    const k = req.rawHeaders[i], lk = k.toLowerCase();
    if (lk === 'host') out.push(k, `127.0.0.1:${port}`);
    else if (lk === 'origin') out.push(k, `http://127.0.0.1:${port}`);
    else if (lk !== 'referer') out.push(k, req.rawHeaders[i + 1]);
  }
  return out;
}

const page = () => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Gridline tools</title><style>
:root { color-scheme: dark; --fg: #e8eae2; --dim: #9aa094; --line: #2c322b; --accent: #f2c14e; }
body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #101310; color: var(--fg); font: 14px/1.45 system-ui, sans-serif; }
main { width: min(440px, 92vw); }
h1 { font-size: 13px; letter-spacing: .3em; font-weight: 700; margin: 0 0 14px; color: var(--dim); }
a { display: block; padding: 13px 16px; margin-bottom: 8px; border: 1px solid var(--line); border-radius: 3px; color: inherit; text-decoration: none; background: #161a16; }
a:hover, a:focus-visible { border-color: var(--accent); outline: none; }
b { display: block; letter-spacing: .12em; font-size: 12px; color: var(--accent); margin-bottom: 3px; text-transform: uppercase; }
span { color: var(--dim); font-size: 12.5px; }
p { color: var(--dim); font-size: 11.5px; margin-top: 14px; }
</style></head><body><main><h1>GRIDLINE · TOOLS</h1>
${TOOLS.map((t) => `<a href="http://${t.host}.localhost:${PORT}/"><b>${t.name}</b><span>${t.what}</span></a>`).join('\n')}
<p>Each on its own name on this port (${TOOLS.map((t) => `${t.host}.localhost`).join(', ')}); typed by hand, <i>localhost:${PORT}/editor</i>, <i>/models</i>, <i>/sounds</i>, <i>/atlas</i> or <i>/mocap</i> take you there. One per tab, as many tabs as you like. This machine only.</p>
</main></body></html>`;

const server = http.createServer((req, res) => {
  const to = route(req);
  if (!to) { res.writeHead(403); return res.end(); }
  if (to === 'home') {
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
    const short = SHORT[req.url.replace(/\/+$/, '').slice(1).toLowerCase()];   // localhost:8097/editor -> the editor's own name
    if (short) { res.writeHead(302, { Location: `http://${short}.localhost:${PORT}/`, 'Cache-Control': 'no-store' }); return res.end(); }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer' });
    return res.end(req.method === 'HEAD' ? undefined : page());
  }
  const port = backend[to];
  const up = http.request({ host: '127.0.0.1', port, method: req.method, path: req.url, headers: headersFor(req, port) }, (r) => {
    res.writeHead(r.statusCode, r.rawHeaders);
    r.pipe(res);
  });
  up.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end(); });
  req.pipe(up);
});
// web sockets (the game client's /ws): the upgrade passed on to the tool as it came, then the two sockets joined
server.on('upgrade', (req, socket, head) => {
  const to = route(req);
  if (!to || to === 'home') return socket.destroy();
  const port = backend[to], h = headersFor(req, port);
  const up = net.connect(port, '127.0.0.1', () => {
    let lines = `${req.method} ${req.url} HTTP/1.1\r\n`;
    for (let i = 0; i < h.length; i += 2) lines += `${h[i]}: ${h[i + 1]}\r\n`;
    up.write(lines + '\r\n');
    if (head.length) up.write(head);
    socket.pipe(up).pipe(socket);
  });
  const end = () => { socket.destroy(); up.destroy(); };
  up.on('error', end); socket.on('error', end); up.on('close', end); socket.on('close', end);
});

// on both loopback addresses: a browser may try either for a *.localhost name
await Promise.all(['127.0.0.1', '::1'].map((addr) => new Promise((resolve, reject) => {
  const s = addr === '127.0.0.1' ? server : http.createServer(server.listeners('request')[0]);
  if (s !== server) s.on('upgrade', server.listeners('upgrade')[0]);
  s.once('error', reject); s.listen(PORT, addr, resolve);
})));

const link = (u) => (process.stdout.isTTY && !process.env.NO_COLOR ? `\x1b]8;;${u}\x1b\\${u}\x1b]8;;\x1b\\` : u);
console.log(`Gridline tools (this machine only)\n\n  ${link(`http://localhost:${PORT}/`)}\n\n${TOOLS.map((t) => `  ${t.name.padEnd(13)} ${link(`http://${t.host}.localhost:${PORT}/`)}   (or localhost:${PORT}/${t.host})`).join('\n')}\n\nCtrl-C stops them all.`);
const stop = async () => {
  try { await Promise.all([editor.close(), lab.close(), sound.close(), atlas.close(), mocap.close()]); } catch { /* as they are */ }
  process.exit(0);
};
process.on('SIGINT', stop); process.on('SIGTERM', stop);
process.on('exit', () => editor.play.stop());
