// Gridline server entry: static PWA hosting + WebSocket game endpoint + fixed-rate game loop.
import http from 'node:http';
import https from 'node:https';
import { readFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createStaticHost } from '../fieldkit/server/static.js';
import { attachWebSockets } from '../fieldkit/server/sockets.js';
import { startLoop } from '../fieldkit/server/loop.js';
import { sendJson, requestPath, clientAddress, fromLocalTool, adminRoute, lanAddresses } from '../fieldkit/server/http.js';
import { Game, sanitizeName } from './game.js';
import { Lobby } from './lobby.js';
import { runCommand } from './commands.js';
import { ensureAdminToken } from './admin-token.js';
import { TICK_RATE } from '../shared/constants.js';
import { BASE_MAPS, isOwnMap } from '../shared/levels.js';
import { createOwnMaps, OWN_MAPS } from './own-maps.js';
import { loadSavedMaps, readSavedMap, savedMapsIn, MAPS_DIR } from './library.js';
import { createTelemetry } from './telemetry.js';
import { DEFAULT_ROTATION } from './rotation.js';   // (server/rotation.js: which maps, and why)
import { STATIC_MOUNTS, STATIC_SW, STATIC_DERIVE, STATIC_APART, staticCacheDir } from './static-files.js';
import { startDiscovery, DISCOVERY_PORT } from './discovery.js';
import { startAdminWeb } from './admin-web.js';
import { createHistory } from './history.js';
import { createProfiles } from './profiles.js';
import { createLeaders } from './leaders.js';
import { checkProof, tagOf, FRIEND, BLOCKED } from './profiles.js';
import { randomBytes } from 'node:crypto';
import { standing } from '../shared/ranks.js';
import { buildInfo } from './build-info.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BUILD = buildInfo(ROOT);   // the git commit and branch this server runs (server/build-info.js; the title shows it)
const env = process.env;
const PORT = Number(env.PORT || 8080);
const HOST = env.HOST || '0.0.0.0';
const DEV = env.DEV === '1';
const MAX_CONN_PER_IP = Number(env.MAX_CONN_PER_IP || 6);
const ALLOWED_ORIGINS = (env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
const TRUST_PROXY = env.TRUST_PROXY === '1';
// CLIENT_IP_HEADER: a header the proxy in front sets to each client's own address, replacing any the client sent
// (Cloudflare: CF-Connecting-IP). The per-address limits go by it: sockets (MAX_CONN_PER_IP), matches made, wrong codes,
// telemetry. Behind a proxy that hides the address (OrbStack's port forward hands traefik every connection from the
// docker network's gateway) they'd otherwise treat every player as one. Only set it where nothing but that proxy can
// reach the server: anyone else could send the header and pick an address.
const CLIENT_IP_HEADER = (env.CLIENT_IP_HEADER || '').trim().toLowerCase();
if (CLIENT_IP_HEADER && !/^[a-z0-9-]+$/.test(CLIENT_IP_HEADER)) { console.error(`gridline: CLIENT_IP_HEADER is a header's name (e.g. CF-Connecting-IP), not ${JSON.stringify(env.CLIENT_IP_HEADER)}`); process.exit(1); }
const ipOf = (req) => clientAddress(req, { header: CLIENT_IP_HEADER, trustProxy: TRUST_PROXY });
// HTTPS beside HTTP: TLS_CERT and TLS_KEY (PEM files, e.g. from mkcert) also serve the game on HTTPS_PORT. Browsers
// only install the app and run its service worker over HTTPS (or on localhost), so a game on the LAN needs this to be
// installable. Plain HTTP stays on PORT (the commander, tests, localhost).
const TLS = env.TLS_CERT || env.TLS_KEY ? { cert: env.TLS_CERT, key: env.TLS_KEY } : null;
const HTTPS_PORT = Number(env.HTTPS_PORT || 8443);

// local time with its UTC offset (toISOString is always UTC): 2026-11-26T14:05:09.123+01:00
const p2 = (n) => String(n).padStart(2, '0');
const stamp = (d = new Date()) => {
  const o = -d.getTimezoneOffset(), ao = Math.abs(o);
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}T${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}.${String(d.getMilliseconds()).padStart(3, '0')}${o < 0 ? '-' : '+'}${p2(Math.floor(ao / 60))}:${p2(ao % 60)}`;
};
const log = (...a) => console.log(stamp(), ...a);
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
  savedMaps: loadSavedMaps([env.LEVEL, ...(env.LEVELS?.split(',') ?? defaultRotation ?? [])].filter(Boolean), { dir: mapsDir, log }),   // map:<slug> (maps/, server/library.js), the default rotation's too
  mapRotation: env.MAP_ROTATION !== '0',
  maxPlayers: Number(env.MAX_PLAYERS || 32),
  bots: Number(env.BOTS ?? 16),
  botFill: env.BOT_FILL !== '0',
  ferry: env.FERRY !== '0',   // bots ferrying idle vehicles to the front on the HC-40's sling (server/bots.js planFerry)
  airdrop: env.AIRDROP !== '0',   // the transport planes' pass at each round's start, and the deploy screen's Airdrop (shared/flyover.js)   // each level its own number of bots (big levels full, the rest half to full); BOT_FILL=0: BOTS everywhere
  dayMinutes: Number(env.DAY_MINUTES ?? 24),
  startHour: Number(env.START_HOUR ?? 12.5),
  weather: env.WEATHER || 'dynamic',
  botDifficulty: Number(env.BOT_DIFFICULTY ?? 25) / 100,
  log,
}; } catch (e) { console.error(`gridline: ${e.message}`); process.exit(1); } })();
const cap = (name) => (env[name] !== undefined && Number.isFinite(Number(env[name])) ? Number(env[name]) : undefined);
const caps = Object.fromEntries(Object.entries({ matches: cap('MAX_MATCHES'), humans: cap('MAX_HUMANS'), bots: cap('MAX_BOTS') }).filter(([, v]) => v !== undefined));
// IDLE_PAUSE: seconds with nobody connected (no player, no title-screen viewer) before a match stops being stepped
// until someone connects (default 15; 0 keeps every battle running)
const idleMs = Math.max(0, Number(env.IDLE_PAUSE ?? 15)) * 1000;
// who played, when and how long (server/history.js): the commanders' History view. HISTORY_DIR moves it, HISTORY=0 off
// players' profiles (server/profiles.js, docs/profile-plan.md): a record per profile, summed from the finished sessions.
// PROFILES_DIR moves it (a Docker volume: it must outlive the container), PROFILES=0 off
const profiles = createProfiles({ dir: env.PROFILES_DIR || join(ROOT, 'profiles'), enabled: env.PROFILES !== '0', log });
const history = createHistory({ dir: env.HISTORY_DIR || join(ROOT, 'history'), enabled: env.HISTORY !== '0', log, onFinish: (s) => profiles.record(s) });
profiles.prune(); setInterval(() => profiles.prune(), 86400000).unref();
// players' own maps, from the level editor in their browser (server/own-maps.js): beside the profiles, so on the same volume. OWN_MAPS: how
// many in all (default 300; 0 off)
const ownMaps = createOwnMaps({ dir: join(env.PROFILES_DIR || join(ROOT, 'profiles'), 'maps'), profiles, all: Number(env.OWN_MAPS ?? OWN_MAPS.all), log });
const lobby = new Lobby({ log, caps, house: houseOptions, mapsDir, idleMs, history, profiles, ownMaps });
const leaders = createLeaders({ history, profiles });   // the leaderboards (server/leaders.js): /api/leaders   // (any saved map in maps/ can be chosen for a new match)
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
const statics = createStaticHost({ mounts: STATIC_MOUNTS, sw: STATIC_SW, derive: STATIC_DERIVE, apart: STATIC_APART, dev: DEV, headers: SECURITY_HEADERS, log, cacheDir: staticCacheDir(env) });

// performance samples and benchmark results from players' devices (public/js/telemetry.js), outside the game protocol:
// one JSON line per batch in telemetry/<day>.jsonl (TELEMETRY=0 turns it off, TELEMETRY_DIR moves it; npm run telemetry)
const telemetry = createTelemetry({
  dir: env.TELEMETRY_DIR || join(ROOT, 'telemetry'), enabled: env.TELEMETRY !== '0', log,
  level: () => ({ key: game.map.level, name: game.map.name, humans: game.humans(), players: game.players.size }),
  ipOf,
});

// admin commands (tools/commander.js): to a match (c.match: its id; the first house match without one), or about
// the matches themselves
function adminCommand(c) {
  if (c.cmd === 'telemetry') {   // the devices' performance telemetry, server-wide: on / off (no state: say which)
    if (c.on == null) { const t = telemetry.state(); return { ok: true, msg: `telemetry ${t.on ? 'on' : t.env ? 'off (paused)' : 'off (TELEMETRY=0)'}` }; }
    return telemetry.set(!!c.on);
  }
  if (['playermaps', 'takedown', 'allowmap', 'deletemap', 'sharing'].includes(c.cmd)) {   // (players' own maps: server/own-maps.js)
    const r = ownMaps.command(c);
    if (!r.ok) return r;
    const n = r.gone?.length ? lobby.dropMaps(r.gone, r.all) : 0;
    if (c.cmd !== 'playermaps') log(`[admin] ${r.msg}${n ? ` (${n} match${n > 1 ? 'es' : ''} ended)` : ''}`);
    return { ok: true, msg: `${r.msg}${n ? ` · ${n} match${n > 1 ? 'es' : ''} on ${r.gone.length > 1 ? 'them' : 'it'} ended` : ''}` };
  }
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
function matchCommand(game, c) { return runCommand(game, c, { admin: true, log, mapsDir, readSavedMap }); }   // (server/commands.js: the match commander's too)

// live server stats for the commanders (tools/commander.js, the web commander): [status, body], the house match or `id`
function statsFor(id) {
  const match = id != null ? lobby.matches.get(Number(id)) : lobby.house;
  if (!match) return [404, { error: `no match #${id}` }];
  const game = match.game, m = process.memoryUsage();
  return [200, { ...game.info(), ...loop.live(), match: lobby.summary(match, true), matches: [...lobby.matches.values()].map((x) => lobby.summary(x, true)), lobbyHumans: lobby.humans(), sockets: sockets.count(), viewers: game.spectators.size,
    rssMB: Math.round(m.rss / 1048576), heapMB: Math.round(m.heapUsed / 1048576), seeds: game.seeds, nextSeed: game.levelInfo(game.nextLevel).seed,
    levels: game.levels, nextLevel: game.nextLevel, baseMaps: BASE_MAPS.map(({ key, name }) => ({ key, name })), savedMaps: [...new Map([...[...game.savedMaps.values()].filter((m) => !isOwnMap(m.key)), ...savedMapsIn(mapsDir)].map(({ key, name }) => [key, { key, name }])).values()],
    spawnDeaths: [...game.spawnDeaths.values()], lastRound: game.lastRound ?? null, botDifficulty: Math.round(game.botDifficulty * 100), seedMax: game.seedMax, muted: [...game.players.values()].filter((p) => p.muted).map((p) => p.id), tags: Object.fromEntries([...game.players.values()].filter((p) => p.pid).map((p) => [p.id, tagOf(p.pid)])), protocol: game.info().version, env: game.env.admin(), telemetry: telemetry.state(), lan: HOST === '127.0.0.1' || HOST === 'localhost' ? [] : lanAddresses(PORT) }];
}

// every map players keep here, with how many matches play on each now (the web commander's Maps tab)
function playerMapsFor() {
  const all = ownMaps.everything();
  for (const m of all.maps) m.matches = [...lobby.matches.values()].filter(({ game }) => game.map.level === m.key || game.levels.includes(m.key)).length;
  return all;
}

// the history summary: ?days= (1-400, default 30), ?tz= the viewer's minutes east of UTC
function historyFor(q) {
  const days = Math.max(1, Math.min(400, Number(q.get('days')) || 30)), tz = Math.max(-840, Math.min(840, Number(q.get('tz')) || 0));
  return { enabled: history.enabled, ...history.summary({ days, tz }) };
}

// what a profile's record shows its player (server/profiles.js): totals, no device or other names
// (and the career: level and rank, time as each class, rounds on each map, the counting stats, the bests)
const COUNTS = ['heads', 'knife', 'vehicles', 'revives', 'healed', 'repaired', 'resupplies', 'captures', 'spots', 'masts'];
function publicRecord(p) {
  return { name: p.name, first: p.first, last: p.last, sessions: p.sessions, hours: Math.round(p.secs / 360) / 10, rounds: p.rounds, wins: p.wins, losses: p.losses, draws: p.draws,
    kills: p.kills, deaths: p.deaths, score: p.score, captures: p.st?.captures ?? 0, medals: p.medals, classSecs: p.classSecs, best: p.best,
    standing: standing(p), levels: p.levels || {}, counts: Object.fromEntries(COUNTS.map((k) => [k, Math.round(p.st?.[k] || 0)])) };
}

// every profile this server keeps, for the web commander's Profiles tab: the record (as publicRecord, and what only
// the admin sees: the key, the other names used, the device, friends) and where the player is now, if on; players on
// now whose record isn't written yet (no session finished) are listed too, from what the match knows. ?pid= instead:
// where that key's record is now (a code replaced by New code hands its record on: movedTo), for the tab's code lookup
function playersFor(q = null) {
  const ask = q?.get('pid');
  if (ask != null) {
    let pid = String(ask), hops = 0;
    while (hops < 4 && profiles.movedTo(pid)) { pid = profiles.movedTo(pid); hops++; }
    return { pid: String(ask), now: pid, moved: hops > 0, known: !!profiles.get(pid) || !!lobby.friends?.online().has(pid) };
  }
  const on = lobby.friends?.online() ?? new Map(), players = [];
  const where = (pid) => {
    const o = on.get(pid); if (!o) return null;
    return { match: o.match.name, matchId: o.match.id, house: !!o.match.house, playing: o.playing, id: o.playing ? o.p.id : null, name: o.p.name || '', team: o.playing ? o.p.team : null, muted: !!o.p.muted, hidden: !!profiles.doc(pid).hidden?.[0] };
  };
  for (const pid of new Set([...profiles.pids(), ...on.keys()])) {
    const p = profiles.get(pid), o = where(pid);
    if (p?.movedTo) continue;
    if (!p) { players.push({ pid, tag: tagOf(pid), name: o?.name || 'Soldier', on: o, fresh: true }); continue; }
    const fr = Object.values(p.doc?.friends?.[0] || {});
    players.push({ pid, tag: tagOf(pid), ...publicRecord(p), name: p.name || p.doc?.name?.[0] || o?.name || 'Soldier', secs: p.secs, left: p.left || 0,
      names: Object.keys(p.names || {}).filter((n) => n !== p.name), device: p.device || null, form: p.form || null,
      friends: fr.filter((e) => e[2] === FRIEND).length, blocked: fr.filter((e) => e[2] === BLOCKED).length, on: o });
  }
  return { enabled: profiles.enabled, players };
}

// ---- a request a profile signs for, as it does a join: a nonce from here, good once and for a minute, and its signature of it
// (server/profiles.js checkProof). For presence and for players' own maps
const presenceNonces = new Map(), presenceHits = new Map();   // nonce -> until; address -> [times]
function proven({ pid, nonce, sig } = {}) {
  const until = presenceNonces.get(nonce);
  presenceNonces.delete(nonce);
  return !!until && until >= Date.now() && checkProof(pid, lobby.serverId, nonce, typeof sig === 'string' ? Buffer.from(sig, 'base64url') : null);
}
function presenceChallenge() {
  const t = Date.now();
  for (const [k, until] of presenceNonces) if (until < t) presenceNonces.delete(k);
  if (presenceNonces.size > 2000) presenceNonces.delete(presenceNonces.keys().next().value);
  const nonce = randomBytes(16).toString('base64url');
  presenceNonces.set(nonce, t + 60000);
  return { server: lobby.serverId, nonce };
}
// ---- presence for another server's page (the desktop app)
function presenceRoute(req, res) {
  const ip = ipOf(req), t = Date.now(), hits = (presenceHits.get(ip) || []).filter((x) => t - x < 60000);
  if (hits.push(t) > 30) return sendJson(res, 429, { error: 'slow down' });
  presenceHits.set(ip, hits);
  if (presenceHits.size > 5000) presenceHits.delete(presenceHits.keys().next().value);
  let body = '';
  req.on('data', (d) => { body += d; if (body.length > 2048) req.destroy(); });
  req.on('end', () => {
    let q; try { q = JSON.parse(body); } catch { return sendJson(res, 400, { error: 'bad request' }); }
    if (!proven(q ?? {})) return sendJson(res, 403, { error: 'not proven' });
    const fr = lobby.friends;
    const friends = fr ? fr.view(q.pid, fr.online()).friends.filter((f) => f.on).map((f) => ({ name: f.name, tag: f.tag, on: f.on, matchName: f.matchName ?? null, team: f.team ?? null, squad: f.squad ?? null })) : [];
    return sendJson(res, 200, { friends }, SECURITY_HEADERS);
  });
}

// ---- players' own maps (server/own-maps.js; public/js/own-maps.js asks): GET .../shared, everybody's list; GET .../challenge -> { ok, server,
// nonce }, then POST /api/maps?do=list|save|share|open|remove with the profile's signature in the headers; save's body is the map and its
// project, open answers with the project
const mapHits = new Map(), sending = new Set(), newMaps = new Map();   // address -> [times]; the addresses sending one now; address -> [times of a new one]
async function mapsRoute(req, res, q) {
  const say = (status, o) => { if (!res.writableEnded) sendJson(res, status, o, SECURITY_HEADERS); }, no = (status, error) => { req.resume(); say(status, { ok: false, error }); };
  if (!ownMaps.enabled) return no(200, 'This server keeps no players’ maps');
  if (req.method === 'GET') return say(200, { ok: true, ...presenceChallenge() });
  if (req.method !== 'POST') return no(405, 'POST');
  const ip = ipOf(req), t = Date.now(), hits = (mapHits.get(ip) || []).filter((x) => t - x < 60000), h = req.headers, pid = h['x-gridline-pid'];
  hits.push(t); mapHits.set(ip, hits);
  if (mapHits.size > 5000) mapHits.delete(mapHits.keys().next().value);
  if (hits.length > 40) return no(429, 'Too many requests: try again in a minute');
  if (!proven({ pid, nonce: h['x-gridline-nonce'], sig: h['x-gridline-sig'] })) return no(403, 'Could not check your profile: try again');
  if (profiles.movedTo(pid)) return no(403, 'This profile code was replaced by a newer one: use your new code');
  const what = q.get('do'), key = q.get('key') ?? '', by = sanitizeName(q.get('name'));
  if (what === 'list') { req.resume(); return say(200, ownMaps.list(pid)); }
  if (what === 'remove') { req.resume(); return say(200, ownMaps.remove(pid, key)); }
  if (what === 'share') { req.resume(); return say(200, ownMaps.share(pid, key, q.get('on') === '1', by)); }
  if (what === 'open') {
    req.resume();
    const file = await ownMaps.open(pid, key);
    if (!file) return no(404, 'There’s no such map of yours on this server');
    res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Encoding': 'gzip', 'Content-Length': file.length, 'Cache-Control': 'no-store', ...SECURITY_HEADERS });
    return res.end(file);
  }
  if (what !== 'save') return no(400, 'do: list, save, share, open or remove');
  // (new ones, so many a day from an address: profiles cost nothing to make, and the server holds only so many maps)
  const slug = q.get('slug') ?? '', fresh = !ownMaps.list(pid).maps.some((m) => m.slug === slug), made = (newMaps.get(ip) || []).filter((x) => t - x < 86400000);
  if (fresh && made.length >= OWN_MAPS.day) return no(429, `That’s ${OWN_MAPS.day} new maps today: try again tomorrow, or save over one you have`);
  // (held in memory while they come in: one at a time from an address, a few in all)
  if (Number(h['content-length']) > OWN_MAPS.body) return no(413, 'It’s too big');
  if (sending.has(ip) || sending.size > OWN_MAPS.waiting) return no(429, 'The server is busy with other maps: try again in a moment');
  sending.add(ip);
  const parts = []; let size = 0;
  try {
    for await (const d of req) { size += d.length; if (size > OWN_MAPS.body) { say(413, { ok: false, error: 'It’s too big' }); return req.destroy(); } parts.push(d); }
  } finally { sending.delete(ip); }
  const out = await ownMaps.save(pid, slug, new Uint8Array(Buffer.concat(parts)), Number(q.get('replace')) || null, by);
  if (out.ok && fresh) { newMaps.set(ip, [...made, t]); if (newMaps.size > 5000) newMaps.delete(newMaps.keys().next().value); }
  say(200, out);
}

function handleRequest(req, res) {
  const pathname = requestPath(req);
  if (pathname === null) { res.writeHead(400); return res.end(); }
  if (pathname === '/healthz') return sendJson(res, 200, { ok: true, ...game.info() });
  // live server stats for tools/commander.js: loopback and the admin secret
  if (pathname === '/api/stats') {
    if (!fromLocalTool(req, admin)) { res.writeHead(404); return res.end(); }
    const [status, body] = statsFor(new URL(req.url, 'http://x').searchParams.get('match') || null);
    return sendJson(res, status, body);
  }
  // the play history for the commanders (server/history.js): loopback and the admin secret
  if (pathname === '/api/history') {
    if (!fromLocalTool(req, admin)) { res.writeHead(404); return res.end(); }
    return sendJson(res, 200, historyFor(new URL(req.url, 'http://x').searchParams));
  }
  // every profile this server keeps (the web commander's Profiles tab): loopback and the admin secret
  if (pathname === '/api/players') {
    if (!fromLocalTool(req, admin)) { res.writeHead(404); return res.end(); }
    return sendJson(res, 200, playersFor(new URL(req.url, 'http://x').searchParams));
  }
  // admin commands from tools/commander.js (loopback, the secret, never from a browser: fieldkit/server/http.js)
  if (pathname === '/api/admin') return adminRoute(req, res, { ...admin, handle: adminCommand });
  if (pathname === '/api/telemetry') return telemetry.route(req, res);
  if (pathname === '/api/status') {   // the house match, or ?match=<id> (a private one with &code=): the next map a client fetches during the round-end card
    const q = new URL(req.url, 'http://x').searchParams, id = q.get('match');
    if (!id) return sendJson(res, 200, { ...game.info(), build: BUILD, page: statics.build }, SECURITY_HEADERS);   // (page: the build of the page served now, early.js's `stale`)
    const m = lobby.matches.get(Number(id));
    if (!m || (!m.public && String(q.get('code') || '').toUpperCase() !== m.code)) return sendJson(res, 404, { error: 'no such match' }, SECURITY_HEADERS);
    return sendJson(res, 200, m.game.info(), SECURITY_HEADERS);
  }
  // a profile's record on this server (the title's Profile card): what it's played here, nothing more
  if (pathname === '/api/profile') {
    const p = profiles.get(new URL(req.url, 'http://x').searchParams.get('pid'));
    // the addresses another device on the LAN reaches this server by (Play on another device's QR code), only to a page
    // on this machine itself - not through a proxy, and not when this server listens on loopback alone
    const local = /^(127\.|::1$|::ffff:127\.)/.test(req.socket.remoteAddress || '') && !req.headers['x-forwarded-for'];
    const lan = local && HOST !== '127.0.0.1' && HOST !== 'localhost' ? lanAddresses(PORT) : [];
    return sendJson(res, 200, { kept: profiles.enabled, record: p && !p.movedTo ? publicRecord(p) : null, lan }, SECURITY_HEADERS);
  }
  // a leaderboard (server/leaders.js): ?board=week|season|all &sort=xp|sph|win|kd|kills &map= &cls= &pid= (the asker's
  // own row) &pids=a,b (a friends board: those alone)
  if (pathname === '/api/leaders') {
    const q = new URL(req.url, 'http://x').searchParams;
    return sendJson(res, 200, leaders({ board: q.get('board'), sort: q.get('sort'), map: q.get('map'), cls: q.get('cls'), pid: q.get('pid'), pids: q.get('pids') ? q.get('pids').split(',') : null, limit: q.get('limit') }), SECURITY_HEADERS);
  }
  // presence for a player on another server (the desktop app asking the LAN's servers: electron/main.cjs lanFriends):
  // GET .../challenge -> { server, nonce }; POST with { pid, nonce, sig } (the profile's signature, as at a join) ->
  // the asker's mutual friends on this server now, where they are (none hidden)
  if (pathname === '/api/presence/challenge' && req.method === 'GET') return sendJson(res, 200, presenceChallenge(), SECURITY_HEADERS);
  if (pathname === '/api/presence' && req.method === 'POST') return presenceRoute(req, res);
  if (pathname === '/api/maps/shared') return sendJson(res, 200, { maps: ownMaps.enabled ? ownMaps.shared() : [] }, SECURITY_HEADERS);
  if (pathname === '/api/maps' || pathname === '/api/maps/challenge') return void mapsRoute(req, res, new URL(req.url, 'http://x').searchParams).catch((e) => { log(`[maps] a request failed: ${e.message}`); if (!res.headersSent) sendJson(res, 500, { ok: false, error: 'Something went wrong on the server' }, SECURITY_HEADERS); });
  if (pathname === '/api/matches') return sendJson(res, 200, { matches: lobby.list(), ...lobby.levelChoices() }, SECURITY_HEADERS);   // the public ones, for the title's list (no codes), and the maps a match can be made on
  const saved = /^\/maps\/saved\/([a-z0-9-]{1,40})\.glmap$/.exec(pathname);   // (one of its saved maps, for the level editor on a player's page: tools/editor/browser.js)
  if (saved) return lobby.serveSaved(req, res, saved[1], SECURITY_HEADERS);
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
  path: '/ws', allowedOrigins: ALLOWED_ORIGINS, maxPerIp: MAX_CONN_PER_IP, ipHeader: CLIENT_IP_HEADER, trustProxy: TRUST_PROXY, maxPayload: 16 * 1024,
  onConnection: (ws, ip) => lobby.handleConnection(ws, ip),
};
const endpoints = [attachWebSockets(server, wsOptions), ...(tlsServer ? [attachWebSockets(tlsServer, wsOptions)] : [])];
const sockets = { count: () => endpoints.reduce((n, e) => n + e.count(), 0) };

// ---------------- fixed-step game loop ----------------
const loop = startLoop({ rate: TICK_RATE, step: () => lobby.update(), bytes: () => lobby.bytesTotal(), log });

setInterval(() => history.checkpoint([...lobby.matches.values()]), 60000).unref();
setInterval(() => {
  const i = game.info();
  log(`[stats] matches=${lobby.matches.size} players=${i.players} humans=${i.humans} tick=${i.tick} time=${i.time}h rain=${i.rain} vehicles=${i.vehicles} avgTick=${loop.takeAverage().toFixed(2)}ms out=${(game.stats.bytesOut / 1024 / 60).toFixed(1)}KB/s${game.stats.bytesFull ? ` (snapshots ${Math.round(100 - game.stats.bytesSnap / game.stats.bytesFull * 100)}% smaller as deltas)` : ''} tickets=${i.tickets.join('/')}`);
  game.stats.bytesOut = 0; game.stats.bytesFull = 0; game.stats.bytesSnap = 0;
}, 60000).unref();

server.listen(PORT, HOST, () => log(`[http] Gridline listening on http://${HOST}:${PORT}${BUILD.short ? ` (build ${BUILD.branch ? BUILD.branch + ' ' : ''}${BUILD.short})` : ''}`));
if (CLIENT_IP_HEADER) log(`[http] players' addresses from ${CLIENT_IP_HEADER}${TRUST_PROXY ? ', else X-Forwarded-For' : ''}, else the socket's`);
// the web commander (server/admin-web.js, tools/web-commander/): ADMIN_PORT, on ADMIN_HOST (default HOST); signed in
// with the admin secret. Never route it through the public proxy (in Docker: publish it on 127.0.0.1 only).
if (env.ADMIN_PORT && Number(env.ADMIN_PORT) === PORT) { console.error('gridline: ADMIN_PORT must differ from PORT (the web commander has a port of its own)'); process.exit(1); }
const adminWeb = env.ADMIN_PORT ? startAdminWeb({
  port: Number(env.ADMIN_PORT), host: env.ADMIN_HOST || HOST, token: admin.token, log,
  stats: statsFor, command: adminCommand, history: historyFor, players: playersFor, playerMaps: playerMapsFor,
  serveStatic: (req, res, pathname) => statics.serve(req, res, pathname),
  serveMap: (req, res, pathname) => lobby.maps.serve(req, res, pathname, SECURITY_HEADERS),
  onSocket: (ws, ip) => lobby.handleConnection(ws, ip),
}) : null;
tlsServer?.listen(HTTPS_PORT, HOST, () => log(`[http] and on https://${HOST}:${HTTPS_PORT} (installable on the LAN: ${lanAddresses(HTTPS_PORT).map((a) => a.url.replace('http:', 'https:')).join(', ') || 'no LAN address'})`));
// LAN discovery (server/discovery.js): desktop apps on the network find this server; not when only loopback can join
const discovery = env.DISCOVERY !== '0' && !/^(127\.|localhost$|::1$)/.test(HOST) ? startDiscovery({
  port: Number(env.DISCOVERY_PORT || DISCOVERY_PORT), log,
  status: () => { const i = game.info(); return { port: PORT, https: TLS ? HTTPS_PORT : 0, version: i.version, map: i.mapName, humans: i.humans, players: i.players, max: houseOptions.maxPlayers, matches: lobby.matches.size }; },
}) : null;

function shutdown(sig) {
  log(`[sys] ${sig} received, shutting down`);
  history.close();
  lobby.closeAll('Server restarting — reconnecting shortly');
  server.close(); tlsServer?.close(); discovery?.close(); adminWeb?.close();
  setTimeout(() => process.exit(0), 300).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
