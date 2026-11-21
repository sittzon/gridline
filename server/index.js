// Gridline server entry: static PWA hosting + WebSocket game endpoint + fixed-rate game loop.
import http from 'node:http';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, extname, dirname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync, brotliCompressSync, gzip as gzipAsync, brotliCompress as brotliAsync, constants as zc } from 'node:zlib';
import { createHash } from 'node:crypto';
import { networkInterfaces } from 'node:os';
import { acceptUpgrade } from '../engine/server/ws.js';
import { Game } from './game.js';
import { WEATHER_MODES } from './environment.js';
import { TICK_RATE, botSkillName } from '../shared/constants.js';
import { AUTHORED_LEVELS, levelDefinition, parseLevelKey } from '../shared/levels.js';
import { presetWord } from '../shared/biomes.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const env = process.env;
const PORT = Number(env.PORT || 8080);
const HOST = env.HOST || '0.0.0.0';
const DEV = env.DEV === '1';
const MAX_CONN_PER_IP = Number(env.MAX_CONN_PER_IP || 6);
const ALLOWED_ORIGINS = (env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
const TRUST_PROXY = env.TRUST_PROXY === '1';

const log = (...a) => console.log(new Date().toISOString(), ...a);

const game = (() => { try { return new Game({
  seed: Number(env.SEED || 7),
  seedMax: Number(env.SEED_MAX ?? 100),   // generated maps: seeds 1..SEED_MAX (0: any)
  seeds: env.SEEDS ? env.SEEDS.split(',').map(Number).filter(Number.isFinite) : null,
  level: env.LEVEL || undefined,
  levels: env.LEVELS?.split(',').map((s) => s.trim()).filter(Boolean),
  mapRotation: env.MAP_ROTATION !== '0',
  maxPlayers: Number(env.MAX_PLAYERS || 32),
  bots: Number(env.BOTS ?? 16),
  botFill: env.BOT_FILL !== '0',   // each level its own number of bots (big levels full, the rest half to full); BOT_FILL=0: BOTS everywhere
  dayMinutes: Number(env.DAY_MINUTES ?? 24),
  startHour: Number(env.START_HOUR ?? 15.5),
  weather: env.WEATHER || 'dynamic',
  botDifficulty: Number(env.BOT_DIFFICULTY ?? 25) / 100,
  log,
}); } catch (e) { console.error(`gridline: ${e.message}`); process.exit(1); } })();   // (a seed above SEED_MAX, an unknown level)

// ---------------- static files ----------------
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8', '.woff2': 'font/woff2', '.bin': 'application/octet-stream', '.webp': 'image/webp',
};
const COMPRESSIBLE = new Set(['.html', '.js', '.css', '.json', '.webmanifest', '.svg', '.txt', '.bin']);
// engine/: only the parts that run in the browser are served (engine/server and the engine/pwa template stay private)
const mounts = [['/engine/core/', join(ROOT, 'engine', 'core')], ['/engine/wire/', join(ROOT, 'engine', 'wire')], ['/shared/', join(ROOT, 'shared')], ['/', join(ROOT, 'public')]];
const cache = new Map();

// Dev mode keeps what it compressed until the file changes (size and mtime), and compresses a large file in the
// background (zlib's thread pool) - serving it uncompressed meanwhile - instead of on the game loop's thread for
// every request: the two model blobs held the whole server, welcomes to joining players included, for ~0.6 s a page.
const devCache = new Map();
function devFile(abs) {
  const st = statSync(abs), hit = devCache.get(abs);
  if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size) return hit.entry;
  const ext = extname(abs), big = st.size > 1e6 && COMPRESSIBLE.has(ext);
  const entry = big ? loadFile(abs, false) : loadFile(abs);
  devCache.set(abs, { mtimeMs: st.mtimeMs, size: st.size, entry });
  if (big) {
    gzipAsync(entry.body, { level: 5 }, (e, gz) => { if (!e && devCache.get(abs)?.entry === entry) entry.gz = gz; });
    brotliAsync(entry.body, { params: { [zc.BROTLI_PARAM_QUALITY]: 5 } }, (e, br) => { if (!e && devCache.get(abs)?.entry === entry) entry.br = br; });
  }
  return entry;
}
function loadFile(abs, compress = true) {
  const body = readFileSync(abs);
  const ext = extname(abs);
  const entry = { body, type: MIME[ext] || 'application/octet-stream', etag: `"${createHash('sha1').update(body).digest('base64url').slice(0, 16)}"` };
  if (compress && COMPRESSIBLE.has(ext) && body.length > 512) {
    // the game loop shares this thread: max-quality brotli on a model blob would stall it for seconds, so dev uses
    // fast settings (and devFile compresses the big ones off the thread); production compresses once at startup
    entry.gz = gzipSync(body, { level: DEV ? 5 : 9 });
    entry.br = brotliCompressSync(body, { params: { [zc.BROTLI_PARAM_QUALITY]: DEV ? 5 : 11 } });
  }
  return entry;
}
function walk(dir, base, out) {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) walk(p, base + f + '/', out);
    else out.set(base + f, p);
  }
}
const files = new Map();
for (const [prefix, dir] of mounts) if (existsSync(dir)) walk(dir, prefix, files);
if (!DEV) preload();
else log(`[http] ${files.size} static files (dev mode, uncached)`);

// Production compresses every asset once, at maximum quality, before the server listens. The model and character
// blobs take most of a minute, so say what is happening: a live progress line in a terminal, a line per large file
// in a log.
function preload() {
  const list = [...files], sizes = list.map(([, abs]) => statSync(abs).size), total = sizes.reduce((a, b) => a + b, 0);
  const big = sizes.filter((s, i) => s > 1e6 && COMPRESSIBLE.has(extname(list[i][1]))).reduce((a, b) => a + b, 0);
  const mb = (n) => `${(n / 1048576).toFixed(1)} MB`, tty = process.stdout.isTTY, t0 = performance.now();
  log(`[http] preparing ${files.size} static files (${mb(total)}): compressing at max quality, ${big > 4e6 ? `about ${Math.round(big / 4e5)} s for the large model files — ` : ''}the server listens when done`);
  let done = 0;
  list.forEach(([url, abs], i) => {
    const size = sizes[i], slow = size > 1e6 && COMPRESSIBLE.has(extname(abs)), t = performance.now();
    if (tty) process.stdout.write(`\r\x1b[2K[http] ${String(i + 1).padStart(String(list.length).length)}/${list.length}  ${Math.round(done / total * 100)}%  ${url} (${mb(size)})${slow ? ' — compressing…' : ''}`);
    cache.set(url, loadFile(abs));
    done += size;
    if (slow && !tty) log(`[http] compressed ${url} (${mb(size)} → br ${mb(cache.get(url).br.length)}) in ${((performance.now() - t) / 1000).toFixed(1)} s`);
  });
  if (tty) process.stdout.write('\r\x1b[2K');
  log(`[http] ${files.size} static files preloaded in ${((performance.now() - t0) / 1000).toFixed(1)} s`);
}

// Service worker is generated per build: version = hash of all assets, so clients update atomically.
function buildServiceWorker() {
  const assets = [...files.keys()].filter((u) => u !== '/sw.js').sort();
  const h = createHash('sha1');
  for (const u of assets) h.update(u + (DEV ? statSync(files.get(u)).mtimeMs : cache.get(u).etag));
  const version = h.digest('hex').slice(0, 12);
  const src = readFileSync(join(ROOT, 'engine', 'pwa', 'sw.js'), 'utf8')
    .replace('__NAME__', 'gridline').replace('__VERSION__', version).replace('__ASSETS__', JSON.stringify(['/', ...assets]));
  const body = Buffer.from(src);
  return { body, type: MIME['.js'], etag: `"${version}"`, gz: gzipSync(body), br: brotliCompressSync(body) };
}
let swEntry = DEV ? null : buildServiceWorker();

function resolveStatic(pathname) {
  if (pathname === '/sw.js') return DEV ? buildServiceWorker() : swEntry;
  if (pathname.endsWith('/')) pathname += 'index.html';
  if (!DEV) return cache.get(pathname) || null;
  for (const [prefix, dir] of mounts) {
    if (!pathname.startsWith(prefix)) continue;
    const abs = resolve(dir, '.' + pathname.slice(prefix.length - 1));
    if (!abs.startsWith(dir + sep) && abs !== dir) return null;
    if (existsSync(abs) && statSync(abs).isFile()) return devFile(abs);
  }
  return null;
}

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Content-Security-Policy': "default-src 'self'; connect-src 'self' ws: wss:; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; worker-src 'self'; manifest-src 'self'",
};

// where players on the local network reach this server: every non-internal IPv4 address (wired, Wi-Fi, VPN)
function lanAddresses() {
  const out = [];
  const virtual = /^(bridge|vmnet|vboxnet|docker|br-|veth|utun|tun|tap|awdl|llw|zt|tailscale)/i;   // VMs, containers, tunnels
  for (const [name, list] of Object.entries(networkInterfaces())) for (const a of list || []) if (a.family === 'IPv4' && !a.internal && !virtual.test(name)) out.push({ name, url: `http://${a.address}:${PORT}` });
  return out.sort((a, b) => /^(en|eth|wl)/.test(b.name) - /^(en|eth|wl)/.test(a.name));
}
function fromLoopback(req) {
  const a = req.socket.remoteAddress || '', host = (req.headers.host || '').replace(/:\d+$/, '');
  return !req.headers['x-forwarded-for'] && (a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1') && ['localhost', '127.0.0.1', '[::1]'].includes(host);
}
function adminCommand(c) {
  if (c.cmd === 'time') {
    const h = Number(c.hour);
    if (!Number.isFinite(h) || h < 0 || h >= 24) return { ok: false, error: 'hour must be 0-24' };
    const d = game.env.setTime(h, 30);
    log(`[admin] time -> ${h.toFixed(2)} (+${d.toFixed(2)} h over 30 s)`);
    return { ok: true, msg: d > 0.01 ? `clock moving +${d.toFixed(1)} h, there in 30 s` : 'already there' };
  }
  if (c.cmd === 'weather') {
    c.mode = { sandstorm: 'storm', blizzard: 'storm', snow: 'rain', sand: 'rain' }[String(c.mode).toLowerCase()] || c.mode;   // the biome's names for them
    if (!game.env.setWeather(String(c.mode), 30)) return { ok: false, error: `weather: ${WEATHER_MODES.join(' | ')}` };
    log(`[admin] weather -> ${presetWord(c.mode, game.map.biome)}`);
    return { ok: true, msg: c.mode === 'dynamic' ? 'weather back to dynamic fronts' : `${presetWord(c.mode, game.map.biome)} rolling in over ~30 s` };
  }
  if (c.cmd === 'map') {
    const choice = c.level ?? c.seed;
    const key = parseLevelKey(choice);
    if (choice !== 'next' && key === null) return { ok: false, error: 'Choose a seed, a listed hand-crafted level, or next' };
    if (choice !== 'next' && !game.levelAllowed(key)) return { ok: false, error: `seeds go up to ${game.seedMax} (SEED_MAX)` };
    game.endRound(key);
    return { ok: true, msg: `Next battlefield · ${levelDefinition(game.nextLevel).name} in ${Math.ceil(game.phaseTimer)} s` };
  }
  if (c.cmd === 'reset') {
    game.restartRound();
    return { ok: true, msg: `Round restarted on ${game.map.name}` };
  }
  if (c.cmd === 'bots') {
    const v = Number(c.difficulty);
    if (!Number.isFinite(v) || v < 0 || v > 100) return { ok: false, error: 'bots: difficulty 0-100' };
    game.setBotDifficulty(Math.round(v) / 100);
    log(`[admin] bot difficulty -> ${Math.round(v)}%`);
    return { ok: true, msg: `bots now ${botSkillName(Math.round(v))} (${Math.round(v)}%)` };
  }
  if (c.cmd === 'mute') {
    const r = game.mute(Number(c.id), c.on === undefined ? null : !!c.on);
    return r ? { ok: true, msg: `${r.name} ${r.muted ? 'muted' : 'unmuted'}` } : { ok: false, error: 'no such player (bots have nothing to say)' };
  }
  if (c.cmd === 'team') {
    const r = game.moveToTeam(Number(c.id), c.team === undefined ? null : Number(c.team));
    return r ? { ok: true, msg: r.moved ? `${r.name} moved to ${r.team ? 'SOUTH' : 'NORTH'}` : `${r.name} is already ${r.team ? 'SOUTH' : 'NORTH'}` } : { ok: false, error: 'no such player' };
  }
  if (c.cmd === 'teams') {
    const r = game.rebalanceTeams();
    return { ok: true, msg: `teams ${r.counts[0]} / ${r.counts[1]}${r.moved.length ? ` · moved ${r.moved.join(', ')}` : ' · no humans moved'}` };
  }
  if (c.cmd === 'kick') {
    const name = game.kick(Number(c.id), c.reason ? String(c.reason).slice(0, 80) : undefined);
    return name ? { ok: true, msg: `kicked ${name}` } : { ok: false, error: 'no such player' };
  }
  return { ok: false, error: 'unknown command' };
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/healthz') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    return res.end(JSON.stringify({ ok: true, ...game.info() }));
  }
  // live server stats for tools/commander.js: loopback only, and never through a proxy
  if (url.pathname === '/api/stats') {
    if (!fromLoopback(req)) { res.writeHead(404); return res.end(); }
    const m = process.memoryUsage();
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    return res.end(JSON.stringify({ ...game.info(), ...liveStats, sockets: [...perIp.values()].reduce((a2, b) => a2 + b, 0), viewers: game.spectators.size,
      rssMB: Math.round(m.rss / 1048576), heapMB: Math.round(m.heapUsed / 1048576), seeds: game.seeds, nextSeed: levelDefinition(game.nextLevel).seed,
      levels: game.levels, nextLevel: game.nextLevel, authoredLevels: AUTHORED_LEVELS.map(({ key, name }) => ({ key, name })),
      spawnDeaths: [...game.spawnDeaths.values()], lastRound: game.lastRound ?? null, botDifficulty: Math.round(game.botDifficulty * 100), seedMax: game.seedMax, muted: [...game.players.values()].filter((p) => p.muted).map((p) => p.id), protocol: game.info().version, env: game.env.admin(), lan: HOST === '127.0.0.1' || HOST === 'localhost' ? [] : lanAddresses() }));
  }
  // admin commands from tools/commander.js. Loopback only, and never from a browser: a page can't send the custom
  // header without a CORS preflight (which gets no answer), and browsers always add Origin to a POST.
  if (url.pathname === '/api/admin') {
    if (!fromLoopback(req) || req.method !== 'POST' || req.headers.origin || req.headers['x-gridline-admin'] !== '1') { res.writeHead(404); return res.end(); }
    let body = '';
    req.on('data', (d) => { body += d; if (body.length > 4096) req.destroy(); });
    req.on('end', () => {
      let out;
      try { out = adminCommand(JSON.parse(body || '{}')); } catch (e) { out = { ok: false, error: String(e.message || e) }; }
      res.writeHead(out.ok ? 200 : 400, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(out));
    });
    return;
  }
  if (url.pathname === '/api/status') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...SECURITY_HEADERS });
    return res.end(JSON.stringify(game.info()));
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
  const f = resolveStatic(decodeURIComponent(url.pathname));
  if (!f) { res.writeHead(404, { 'Content-Type': 'text/plain', ...SECURITY_HEADERS }); return res.end('Not found'); }
  const headers = {
    'Content-Type': f.type, ETag: f.etag, Vary: 'Accept-Encoding',
    'Cache-Control': 'no-cache', // always revalidate; the service worker provides offline caching
    ...SECURITY_HEADERS,
  };
  if (url.pathname === '/sw.js') headers['Service-Worker-Allowed'] = '/';
  if (req.headers['if-none-match'] === f.etag) { res.writeHead(304, headers); return res.end(); }
  const ae = req.headers['accept-encoding'] || '';
  let body = f.body;
  if (f.br && /\bbr\b/.test(ae)) { body = f.br; headers['Content-Encoding'] = 'br'; }
  else if (f.gz && /\bgzip\b/.test(ae)) { body = f.gz; headers['Content-Encoding'] = 'gzip'; }
  headers['Content-Length'] = body.length;
  res.writeHead(200, headers);
  res.end(req.method === 'HEAD' ? undefined : body);
});

// ---------------- websocket ----------------
const perIp = new Map();
server.on('upgrade', (req, socket, head) => {
  const url = new URL(req.url, 'http://x');
  const ip = (TRUST_PROXY && req.headers['x-forwarded-for']?.split(',')[0].trim()) || socket.remoteAddress || '?';
  if (url.pathname !== '/ws') { socket.end('HTTP/1.1 404 Not Found\r\n\r\n'); return; }
  if (ALLOWED_ORIGINS.length && !ALLOWED_ORIGINS.includes(req.headers.origin)) { socket.end('HTTP/1.1 403 Forbidden\r\n\r\n'); return; }
  if ((perIp.get(ip) || 0) >= MAX_CONN_PER_IP) { socket.end('HTTP/1.1 429 Too Many Requests\r\n\r\n'); return; }
  const ws = acceptUpgrade(req, socket, head, { maxPayload: 16 * 1024 });
  if (!ws) return;
  perIp.set(ip, (perIp.get(ip) || 0) + 1);
  ws.on('close', () => { const n = (perIp.get(ip) || 1) - 1; if (n <= 0) perIp.delete(ip); else perIp.set(ip, n); });
  conns.add(ws);
  ws.on('close', () => conns.delete(ws));
  game.handleConnection(ws, ip);
});
const conns = new Set();

// Liveness: protocol-level pings are answered by the browser's network stack even when the
// page's main thread is stalled or the tab is throttled in the background, so only truly
// dead TCP connections get reaped.
setInterval(() => {
  const now = Date.now();
  for (const ws of conns) {
    const idle = now - ws.lastSeen;
    if (idle > 25000) ws.terminate();
    else if (idle > 4000) ws.ping();
  }
}, 2000).unref();

// ---------------- fixed-step game loop ----------------
const TICK_MS = 1000 / TICK_RATE;
let next = performance.now();
let tickCost = 0, ticks = 0;
// rolling 2 s window for /api/stats (the 60 s log below keeps its own counters)
let wCost = 0, wTicks = 0, wMax = 0, wBytes = 0, liveStats = { avgTickMs: 0, maxTickMs: 0, outKBs: 0, tickBudgetPct: 0 };
function loop() {
  const now = performance.now();
  let n = 0;
  while (now >= next && n < 5) {
    const t0 = performance.now();
    try { game.update(); } catch (e) { log('[game] tick error', e); }
    const dtc = performance.now() - t0; tickCost += dtc; ticks++;
    wCost += dtc; wTicks++; if (dtc > wMax) wMax = dtc;
    next += TICK_MS; n++;
  }
  if (now - next > 250) { log(`[game] loop fell behind by ${(now - next).toFixed(0)}ms, resyncing`); next = now; }
  const wait = Math.max(0, next - performance.now());
  setTimeout(loop, wait > 2 ? wait - 1 : 0);
}
loop();

let lastBytes = 0;
setInterval(() => {
  const b = game.stats.bytesTotal || 0;
  wBytes = b - lastBytes; lastBytes = b;
  const avg = wCost / Math.max(1, wTicks);
  liveStats = { avgTickMs: +avg.toFixed(3), maxTickMs: +wMax.toFixed(2), outKBs: +(wBytes / 1024 / 2).toFixed(1), tickBudgetPct: +(avg / TICK_MS * 100).toFixed(1), tickRate: +(wTicks / 2).toFixed(1) };
  wCost = 0; wTicks = 0; wMax = 0;
}, 2000).unref();

setInterval(() => {
  const i = game.info();
  log(`[stats] players=${i.players} humans=${i.humans} tick=${i.tick} time=${i.time}h rain=${i.rain} vehicles=${i.vehicles} avgTick=${(tickCost / Math.max(1, ticks)).toFixed(2)}ms out=${(game.stats.bytesOut / 1024 / 60).toFixed(1)}KB/s${game.stats.bytesFull ? ` (snapshots ${Math.round(100 - game.stats.bytesSnap / game.stats.bytesFull * 100)}% smaller as deltas)` : ''} tickets=${i.tickets.join('/')}`);
  tickCost = 0; ticks = 0; game.stats.bytesOut = 0; game.stats.bytesFull = 0; game.stats.bytesSnap = 0;
}, 60000).unref();

server.listen(PORT, HOST, () => log(`[http] Gridline listening on http://${HOST}:${PORT}`));

function shutdown(sig) {
  log(`[sys] ${sig} received, shutting down`);
  for (const p of game.players.values()) if (p.conn) game.sendKick(p.conn, 'Server restarting — reconnecting shortly');
  server.close();
  setTimeout(() => process.exit(0), 300).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
