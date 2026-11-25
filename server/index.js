// Gridline server entry: static PWA hosting + WebSocket game endpoint + fixed-rate game loop.
import http from 'node:http';
import https from 'node:https';
import { readFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createStaticHost } from '../fieldkit/server/static.js';
import { attachWebSockets } from '../fieldkit/server/sockets.js';
import { startLoop } from '../fieldkit/server/loop.js';
import { sendJson, requestPath, fromLocalTool, adminRoute, lanAddresses } from '../fieldkit/server/http.js';
import { Game } from './game.js';
import { Lobby } from './lobby.js';
import { ensureAdminToken } from './admin-token.js';
import { WEATHER_MODES } from './environment.js';
import { TICK_RATE, botSkillName } from '../shared/constants.js';
import { AUTHORED_LEVELS, parseLevelKey, isSavedMap } from '../shared/levels.js';
import { loadSavedMaps, readSavedMap, savedMapsIn, MAPS_DIR } from './library.js';
import { presetWord } from '../shared/biomes.js';
import { createTelemetry } from './telemetry.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const env = process.env;
const PORT = Number(env.PORT || 8080);
const HOST = env.HOST || '0.0.0.0';
const DEV = env.DEV === '1';
const MAX_CONN_PER_IP = Number(env.MAX_CONN_PER_IP || 6);
const ALLOWED_ORIGINS = (env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
const TRUST_PROXY = env.TRUST_PROXY === '1';
// HTTPS beside HTTP: TLS_CERT and TLS_KEY (PEM files, e.g. from mkcert) also serve the game on HTTPS_PORT. Browsers
// only install the app and run its service worker over HTTPS (or on localhost), so a game on the LAN needs this to be
// installable. Plain HTTP stays on PORT (the commander, tests, localhost).
const TLS = env.TLS_CERT || env.TLS_KEY ? { cert: env.TLS_CERT, key: env.TLS_KEY } : null;
const HTTPS_PORT = Number(env.HTTPS_PORT || 8443);

const log = (...a) => console.log(new Date().toISOString(), ...a);
// The default rotation, a different land each round: East Glen (countryside: seed 1337 by hand, levels.js), 18 South
// Gate (alpine winter), 42 Quiet Bend (archipelago), 99 Copper Pines (desert), 20 Bitter Saddle (alpine summer).
const DEFAULT_ROTATION = ['east-glen', 18, 42, 99, 20];
const defaultRotation = env.SEED || env.SEEDS || env.LEVEL || env.LEVELS ? null : DEFAULT_ROTATION;

const mapsDir = env.MAPS_DIR || MAPS_DIR;   // saved maps (maps/<slug>.glmap): the rotation's, and any the commander picks
// the matches this server runs (server/lobby.js). House matches come from the env vars; the first is built here before
// the server listens and is the battle /api/status speaks of, and the admin routes' when they name no match (`game`).
const houseOptions = (() => { try { return {
  seed: Number(env.SEED || 1337),   // the first battlefield (1337: above SEED_MAX, kept by KEPT_SEEDS in game.js)
  seedMax: Number(env.SEED_MAX ?? 100),   // generated maps: seeds 1..SEED_MAX (0: any)
  // the rotation: SEEDS, or (with no SEED / LEVEL(S) to start from either) the default round of landscapes
  seeds: env.SEEDS ? env.SEEDS.split(',').map(Number).filter(Number.isFinite) : null,
  level: env.LEVEL || undefined,
  levels: env.LEVELS?.split(',').map((s) => s.trim()).filter(Boolean) ?? defaultRotation,
  savedMaps: loadSavedMaps([env.LEVEL, ...(env.LEVELS?.split(',') ?? [])].filter(Boolean), { dir: mapsDir, log }),   // map:<slug> (maps/, server/library.js)
  mapRotation: env.MAP_ROTATION !== '0',
  maxPlayers: Number(env.MAX_PLAYERS || 32),
  bots: Number(env.BOTS ?? 16),
  botFill: env.BOT_FILL !== '0',   // each level its own number of bots (big levels full, the rest half to full); BOT_FILL=0: BOTS everywhere
  dayMinutes: Number(env.DAY_MINUTES ?? 24),
  startHour: Number(env.START_HOUR ?? 15.5),
  weather: env.WEATHER || 'dynamic',
  botDifficulty: Number(env.BOT_DIFFICULTY ?? 25) / 100,
  log,
}; } catch (e) { console.error(`gridline: ${e.message}`); process.exit(1); } })();
const cap = (name) => (env[name] !== undefined && Number.isFinite(Number(env[name])) ? Number(env[name]) : undefined);
const caps = Object.fromEntries(Object.entries({ matches: cap('MAX_MATCHES'), humans: cap('MAX_HUMANS'), bots: cap('MAX_BOTS') }).filter(([, v]) => v !== undefined));
const lobby = new Lobby({ log, caps, house: houseOptions });
const game = (() => { try { return new Game({ ...houseOptions, maps: lobby.maps }); } catch (e) { console.error(`gridline: ${e.message}`); process.exit(1); } })();   // (a seed above SEED_MAX, an unknown level)
lobby.add(game, { house: true });

const admin = (() => { try { return { header: 'x-gridline-admin', token: ensureAdminToken({ env, log }) }; } catch (e) { console.error(`gridline: ${e.message}`); process.exit(1); } })();

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Content-Security-Policy': "default-src 'self'; connect-src 'self' ws: wss:; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; worker-src 'self'; manifest-src 'self'",
};

// ---------------- static files ----------------
// fieldkit/: only the parts that run in the browser are served (fieldkit/server and the fieldkit/pwa template stay private)
const statics = createStaticHost({
  mounts: [...['core', 'wire', 'client', 'input', 'audio', 'assets', 'devtools', 'gfx', 'quality'].map((d) => [`/fieldkit/${d}/`, join(ROOT, 'fieldkit', d)]), ['/shared/', join(ROOT, 'shared')], ['/', join(ROOT, 'public')]],
  dev: DEV, headers: SECURITY_HEADERS, log,
  sw: { name: 'gridline', lazy: ['/models/'], bypass: ['/ws', '/api', '/healthz', '/maps/'] },   // the model files download when the game asks for them; maps are the network's and the HTTP cache's
});

// performance samples and benchmark results from players' devices (public/js/telemetry.js), outside the game protocol:
// one JSON line per batch in telemetry/<day>.jsonl (TELEMETRY=0 turns it off, TELEMETRY_DIR moves it; npm run telemetry)
const telemetry = createTelemetry({
  dir: env.TELEMETRY_DIR || join(ROOT, 'telemetry'), enabled: env.TELEMETRY !== '0', log,
  level: () => ({ key: game.map.level, name: game.map.name, humans: game.humans(), players: game.players.size }),
  ipOf: (req) => (TRUST_PROXY && String(req.headers['x-forwarded-for'] || '').split(',')[0].trim()) || req.socket.remoteAddress || '',
});

// admin commands (tools/commander.js): to a match (c.match: its id; the first house match without one), or about
// the matches themselves
function adminCommand(c) {
  if (c.cmd === 'matches') return { ok: true, matches: [...lobby.matches.values()].map((m) => lobby.summary(m, true)) };
  if (c.cmd === 'create') {   // a player-made match's rules (server/rules.js), outside the per-address limits; nobody owns it
    return lobby.createFromRules(c.rules ?? {}).then((r) => (r.ok ? { ok: true, msg: `match #${r.match.id} made${r.match.code ? ` · code ${r.match.code}` : ' · public'}`, id: r.match.id, code: r.match.code } : r));
  }
  const m = c.match == null || c.match === '' ? lobby.house : lobby.matches.get(Number(c.match));
  if (!m) return { ok: false, error: `no match #${c.match}` };
  if (c.cmd === 'end') {
    if (m === lobby.house) return { ok: false, error: 'the first house match keeps running (reset or map instead)' };
    lobby.end(m, c.reason ? String(c.reason).slice(0, 80) : 'The match was ended by the server admin');
    return { ok: true, msg: `match #${m.id} ended` };
  }
  return matchCommand(m.game, c);
}
function matchCommand(game, c) {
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
    const choice = String(c.level ?? c.seed ?? '').trim().toLowerCase() === 'next' ? 'next' : c.level ?? c.seed;
    let key = parseLevelKey(choice);
    if (key === null && choice !== 'next' && isSavedMap(`map:${String(choice ?? '').trim().toLowerCase()}`)) key = `map:${String(choice).trim().toLowerCase()}`;   // a saved map by its file name alone
    if (choice !== 'next' && key === null) return { ok: false, error: 'Choose a seed, a listed hand-crafted level, a saved map, or next' };
    if (isSavedMap(key)) {   // read and checked now, so the file as it is on disk is the one played
      try { game.savedMaps.set(key, readSavedMap(key, { dir: mapsDir, log })); }
      catch (e) { return { ok: false, error: e.message.replace(mapsDir, 'maps') }; }
    }
    if (choice !== 'next' && !game.levelAllowed(key)) return { ok: false, error: isSavedMap(key) ? `${key} can’t be played` : `seeds go up to ${game.seedMax} (SEED_MAX)` };
    game.endRound(key);
    return { ok: true, msg: `Next battlefield · ${game.levelInfo(game.nextLevel).name} in ${Math.ceil(game.phaseTimer)} s` };
  }
  if (c.cmd === 'reset') {
    const key = game.map.level;
    if (isSavedMap(key)) {   // read again, so edits saved in the editor since the round began are played (resetRound loads it when its hash changed)
      try { game.savedMaps.set(key, readSavedMap(key, { dir: mapsDir, log })); }
      catch (e) { return { ok: false, error: e.message.replace(mapsDir, 'maps') }; }
    }
    const before = game.mapFile.hash;
    game.restartRound();
    return { ok: true, msg: `Round restarted on ${game.map.name}${game.mapFile.hash !== before ? ' (map reloaded from disk)' : ''}` };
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

function handleRequest(req, res) {
  const pathname = requestPath(req);
  if (pathname === null) { res.writeHead(400); return res.end(); }
  if (pathname === '/healthz') return sendJson(res, 200, { ok: true, ...game.info() });
  // live server stats for tools/commander.js: loopback and the admin secret
  if (pathname === '/api/stats') {
    if (!fromLocalTool(req, admin)) { res.writeHead(404); return res.end(); }
    const id = new URL(req.url, 'http://x').searchParams.get('match'), match = id ? lobby.matches.get(Number(id)) : lobby.house;
    if (!match) return sendJson(res, 404, { error: `no match #${id}` });
    const game = match.game, m = process.memoryUsage();
    return sendJson(res, 200, { ...game.info(), ...loop.live(), match: lobby.summary(match, true), matches: [...lobby.matches.values()].map((x) => lobby.summary(x, true)), lobbyHumans: lobby.humans(), sockets: sockets.count(), viewers: game.spectators.size,
      rssMB: Math.round(m.rss / 1048576), heapMB: Math.round(m.heapUsed / 1048576), seeds: game.seeds, nextSeed: game.levelInfo(game.nextLevel).seed,
      levels: game.levels, nextLevel: game.nextLevel, authoredLevels: AUTHORED_LEVELS.map(({ key, name }) => ({ key, name })), savedMaps: [...new Map([...game.savedMaps.values(), ...savedMapsIn(mapsDir)].map(({ key, name }) => [key, { key, name }])).values()],
      spawnDeaths: [...game.spawnDeaths.values()], lastRound: game.lastRound ?? null, botDifficulty: Math.round(game.botDifficulty * 100), seedMax: game.seedMax, muted: [...game.players.values()].filter((p) => p.muted).map((p) => p.id), protocol: game.info().version, env: game.env.admin(), lan: HOST === '127.0.0.1' || HOST === 'localhost' ? [] : lanAddresses(PORT) });
  }
  // admin commands from tools/commander.js (loopback, the secret, never from a browser: fieldkit/server/http.js)
  if (pathname === '/api/admin') return adminRoute(req, res, { ...admin, handle: adminCommand });
  if (pathname === '/api/telemetry') return telemetry.route(req, res);
  if (pathname === '/api/status') return sendJson(res, 200, game.info(), SECURITY_HEADERS);
  if (pathname === '/api/matches') return sendJson(res, 200, { matches: lobby.list(), ...lobby.levelChoices() }, SECURITY_HEADERS);   // the public ones, for the title's list (no codes), and the maps a match can be made on
  if (pathname.startsWith('/maps/')) return lobby.maps.serve(req, res, pathname, SECURITY_HEADERS);   // the map it built (server/maps.js)
  statics.serve(req, res, pathname);
}
const server = http.createServer(handleRequest);
let tlsServer = null;
if (TLS) {
  if (!TLS.cert || !TLS.key) { console.error('gridline: TLS_CERT and TLS_KEY go together (PEM files)'); process.exit(1); }
  try { tlsServer = https.createServer({ cert: readFileSync(TLS.cert), key: readFileSync(TLS.key) }, handleRequest); }
  catch (e) { console.error(`gridline: TLS: ${e.message}`); process.exit(1); }
}

// ---------------- websocket ----------------
const wsOptions = {
  path: '/ws', allowedOrigins: ALLOWED_ORIGINS, maxPerIp: MAX_CONN_PER_IP, trustProxy: TRUST_PROXY, maxPayload: 16 * 1024,
  onConnection: (ws, ip) => lobby.handleConnection(ws, ip),
};
const endpoints = [attachWebSockets(server, wsOptions), ...(tlsServer ? [attachWebSockets(tlsServer, wsOptions)] : [])];
const sockets = { count: () => endpoints.reduce((n, e) => n + e.count(), 0) };

// ---------------- fixed-step game loop ----------------
const loop = startLoop({ rate: TICK_RATE, step: () => lobby.update(), bytes: () => lobby.bytesTotal(), log });

setInterval(() => {
  const i = game.info();
  log(`[stats] matches=${lobby.matches.size} players=${i.players} humans=${i.humans} tick=${i.tick} time=${i.time}h rain=${i.rain} vehicles=${i.vehicles} avgTick=${loop.takeAverage().toFixed(2)}ms out=${(game.stats.bytesOut / 1024 / 60).toFixed(1)}KB/s${game.stats.bytesFull ? ` (snapshots ${Math.round(100 - game.stats.bytesSnap / game.stats.bytesFull * 100)}% smaller as deltas)` : ''} tickets=${i.tickets.join('/')}`);
  game.stats.bytesOut = 0; game.stats.bytesFull = 0; game.stats.bytesSnap = 0;
}, 60000).unref();

server.listen(PORT, HOST, () => log(`[http] Gridline listening on http://${HOST}:${PORT}`));
tlsServer?.listen(HTTPS_PORT, HOST, () => log(`[http] and on https://${HOST}:${HTTPS_PORT} (installable on the LAN: ${lanAddresses(HTTPS_PORT).map((a) => a.url.replace('http:', 'https:')).join(', ') || 'no LAN address'})`));

function shutdown(sig) {
  log(`[sys] ${sig} received, shutting down`);
  lobby.closeAll('Server restarting — reconnecting shortly');
  server.close(); tlsServer?.close();
  setTimeout(() => process.exit(0), 300).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
