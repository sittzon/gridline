#!/usr/bin/env node
// Gridline commander: a terminal view of a running server — the map with every soldier, vehicle and flag, the
// battle state, rosters and live server stats. Zero dependencies: it connects as a title-screen viewer (no slot,
// no team; the server already streams to those), draws the battlefield from the map file the server built, and redraws a
// few times a second, rewriting only the terminal lines that changed.
//
//   node tools/commander.js [--host localhost:8080] [--fps 4] [--match <id | code>]      (or: npm run commander)
//   keys: : (or Enter) a command, Tab completes its name and arguments · ↑ ↓ previous / next match · n soldiers' names on the map · f trees · v map view on/off · q quit
//   commands (sent to the server's loopback-only /api/admin, with the secret from .admin-token or ADMIN_TOKEN):
//     time <06:30 | 21.5 | dawn | noon | dusk | night>   clock eases forward to it over 30 s
//     weather <clear | overcast | rain | storm | dynamic>  blends in over ~30 s
//     kick <name | #id>                                    Tab completes names
//     map <seed | level name | next>                       Tab completes level keys and saved maps
//     reset                                                restart the current round on the same map (asks y/n)
//     matches · end · create [private] [maps a,b,c] [bots none|fill|N]   the server's matches (server/lobby.js): list
//                                                          them, end the one watched (asks y/n), make one
//     commander <name | #id>                               make a player the match commander (a player-made match)
//   Every command goes to the match watched (--match, or ↑ ↓; the first house match by default).
import { liveMap, WATER_LEVEL, ROAD_HALF } from '../shared/map.js';
import { decodeMap } from '../shared/mapfile.js';
import { toWorldX, toWorldZ } from '../shared/frames.js';
import { C, S, JOIN, HELLO_FLAG, Writer, Reader, writeJoin, readMatch, readSelf, readEnv, readWelcome, readRosterEntry, SnapshotBaselines, ackMessage, readMapOffer, mapReady, mapPath } from '../shared/protocol.js';
import { PROTOCOL_VERSION, CLASS_NAMES, BOT_SKILL_NAMES, botSkillName } from '../shared/constants.js';
import { createPlayerState } from '../shared/sim.js';
import { VT } from '../shared/vehicles.js';
import { AUTHORED_LEVELS, levelLabel, parseLevelKey } from '../shared/levels.js';
import { skyWord, presetWord, biome } from '../shared/biomes.js';
import { readAdminToken } from '../server/admin-token.js';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const HOST = arg('--host', 'localhost:8080');
const FPS = Math.max(1, Math.min(15, Number(arg('--fps', 4))));
const MATCH_ARG = arg('--match', null);   // a match id, or a private match's code
const out = process.stdout;
const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(HOST);
// the admin secret's header: read each time (the server may make it after the commander starts), only ever sent to this machine
const adminHeaders = () => { const t = LOCAL && readAdminToken(); return t ? { 'X-Gridline-Admin': t } : {}; };
if (!out.isTTY) { console.error('commander needs a terminal'); process.exit(1); }

// ---------------- state ----------------
const st = {
  conn: 'connecting', map: null, bg: null, bgKey: '',
  players: new Map(), vehicles: [], projs: [], flags: [], tickets: [0, 0], phase: 0, winner: -1, phaseTimer: 0,
  env: { time: 0, windSpeed: 0, rain: 0, cloud: 0 }, roster: new Map(), stats: null, snaps: 0, snapRate: 0, bytes: 0, kbs: 0,
  names: true, trees: true, showMap: false, lastSnapAt: 0,   // (view settings: as last left, from .commander.json)
  matchId: MATCH_ARG && /^\d+$/.test(MATCH_ARG) ? Number(MATCH_ARG) : null, matchCode: MATCH_ARG && !/^\d+$/.test(MATCH_ARG) ? MATCH_ARG.toUpperCase() : null, match: null,
  cmd: null, msg: null, confirm: null,   // confirm: { text, body } waiting for y/n   // command line being typed; last result { text, ok, until }
};
// the view settings (map view, names, trees) as last left, in the gitignored .commander.json beside the repo's root
const PREFS = fileURLToPath(new URL('../.commander.json', import.meta.url));
try { const p = JSON.parse(readFileSync(PREFS, 'utf8')); for (const k of ['showMap', 'names', 'trees']) if (typeof p[k] === 'boolean') st[k] = p[k]; } catch {}
const savePrefs = () => { try { writeFileSync(PREFS, JSON.stringify({ showMap: st.showMap, names: st.names, trees: st.trees }) + '\n'); } catch {} };


// ---------------- network: a viewer connection ----------------
let ws = null;
function connect() {
  st.conn = 'connecting';
  try { ws = new WebSocket(`ws://${HOST}/ws`); } catch { return setTimeout(connect, 2000); }
  ws.binaryType = 'arraybuffer';
  ws.onopen = () => {
    ws.send(writeJoin(new Writer(32).u8(C.HELLO).u16(PROTOCOL_VERSION).str('').str('').u8(HELLO_FLAG.VIEWER | HELLO_FLAG.PASSIVE), joinFor()).bytes());   // (passive: looking on doesn't wake a paused match)
    ws.pinger = setInterval(() => { try { ws.send(new Writer(16).u8(C.PING).f64(performance.now()).u16(0).bytes()); } catch { /* closing */ } }, 2000);
  };
  const baselines = new SnapshotBaselines();
  ws.onmessage = (e) => {
    st.bytes += e.data.byteLength;
    try {
      let data = e.data;
      const type = new Uint8Array(data)[0];
      if (type === S.WELCOME) baselines.clear();
      if (type === S.SNAPSHOT || type === S.DELTA) {   // deltas rebuild into full snapshots (protocol.js)
        const x = baselines.expand(data);
        ws.send(ackMessage(x ? x.tick : 0));
        if (!x) return;
        data = x.full;
      }
      onMessage(new Reader(data));
    } catch { /* skip a bad frame */ }
  };
  ws.onclose = () => { clearInterval(ws.pinger); if (ws.switching) return connect(); st.conn = 'offline — retrying'; setTimeout(connect, 2000); };
  ws.onerror = () => {};
}
// which match to watch: a private one by its code (the stats name it: the admin sees codes), a public one by its id
function joinFor() {
  if (st.matchCode) return { kind: JOIN.CODE, code: st.matchCode };
  if (st.matchId === null) return { kind: JOIN.HOUSE };
  const m = st.stats?.matches?.find((x) => x.id === st.matchId);
  return m && !m.public && m.code ? { kind: JOIN.CODE, code: m.code } : { kind: JOIN.ID, id: st.matchId };
}
// watch another match: [ and ] step through them by id
function switchMatch(dir) {
  const list = (st.stats?.matches ?? []).map((m) => m.id).sort((a, b) => a - b);
  if (list.length < 2) return say('only one match is running', false);
  const here = list.indexOf(st.match?.id ?? st.matchId ?? list[0]);
  st.matchId = list[(here + dir + list.length) % list.length]; st.matchCode = null;
  st.map = null; st.roster = new Map(); st.players = new Map(); st.vehicles = []; st.conn = 'switching match';
  pollStats();
  if (ws) { ws.switching = true; ws.close(); }
}
// the map the server built (S.MAP): fetched, kept for the round, confirmed; then it streams
let mapFile = null;
async function takeMap(sock, { hash }) {
  try {
    if (mapFile?.hash !== hash) {
      st.conn = 'loading the map';
      const res = await fetch(`http://${HOST}${mapPath(hash)}`, { signal: AbortSignal.timeout(30000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const bytes = new Uint8Array(await res.arrayBuffer());
      if (sock !== ws) return;
      mapFile = { hash, bytes };
    }
    if (sock === ws && sock.readyState === 1) sock.send(mapReady(hash));
  } catch {
    if (sock === ws) sock.close();   // reconnects, and is told again which map
  }
}
const self = createPlayerState();
function onMessage(r) {
  const type = r.u8();
  if (type === S.MATCH) { st.match = readMatch(r); st.matchId = st.match.id; st.matchCode = null; }
  else if (type === S.MAP) takeMap(ws, readMapOffer(r));
  else if (type === S.WELCOME) {
    const welcome = readWelcome(r);
    st.map = liveMap(decodeMap(mapFile.bytes));
    st.env = welcome.env;
    for (const id of welcome.destroyed) st.map.alive[id] = 0;
    st.bgKey = '';
    st.conn = 'live';
  } else if (type === S.SNAPSHOT) {
    r.u32(); r.u32(); r.u8();
    readSelf(r, self);   // a viewer's own state: always dead, never in a vehicle
    st.tickets = [r.u16(), r.u16()]; st.phase = r.u8(); st.winner = r.i8(); st.phaseTimer = r.u16() / 10;
    st.vote = null;
    if (st.phase === 1) {
      const seed = r.u32(); st.nextLevel = r.str() || seed;
      const n = r.u8();   // the next-map vote
      if (n) { const options = []; for (let i = 0; i < n; i++) { const sd = r.u32(); options.push({ level: r.str() || sd, votes: r.u8() }); } st.vote = { options, open: r.u8() }; }
    } else st.nextLevel = null;
    st.roundsToWin = r.u8(); st.series = [r.u8(), r.u8()];   // a match's series (0: none)
    readEnv(r, st.env);
    const nf = r.u8(); st.flags = [];
    for (let i = 0; i < nf; i++) { const o = r.i8(); st.flags.push({ owner: o >= 3 ? o - 4 : o, contested: o >= 3, cap: r.i8() / 127 }); }
    const np = r.u8(), players = new Map();
    for (let i = 0; i < np; i++) {
      const id = r.u8(), b = r.u8();
      const p = { id, alive: b & 1, team: (b >> 1) & 1, firing: (b >> 4) & 1, x: r.pos(), y: r.pos(), z: r.pos() };
      r.u16(); r.i16(); p.health = r.u8(); p.weapon = r.u8();
      const v = r.u8(); p.veh = v === 255 ? -1 : v; p.seat = r.u8(); r.u8(); r.i8(); r.u8();   // (stance, lean, attachments)
      players.set(id, p);
    }
    st.players = players;
    const nv = r.u8(); st.vehicles = [];
    for (let i = 0; i < nv; i++) {
      const id = r.u8(), b = r.u8();
      const v = { id, type: b & 3, team: (b >> 2) & 1, alive: (b >> 3) & 1, burning: (b >> 4) & 1, x: r.pos(), y: r.pos(), z: r.pos() };
      r.u16(); r.i8(); r.i8(); r.u16(); r.i16(); v.hp = r.u8() / 255; v.occ = r.u8(); v.type |= (((v.occ >> 4) & 1) << 2) | (((v.occ >> 7) & 1) << 3); v.occ = (v.occ & 15) | (((v.occ >> 5) & 3) << 4); r.i8(); r.i16(); r.i16(); r.i16();
      st.vehicles.push(v);
    }
    const npr = r.u8(); st.projs = [];
    for (let i = 0; i < npr; i++) { r.u16(); const t = r.u8() & 0x7f; st.projs.push({ type: t, x: r.pos(), y: r.pos(), z: r.pos() }); r.i16(); r.i16(); r.i16(); }
    st.snaps++; st.lastSnapAt = Date.now();
  } else if (type === S.ROSTER) {
    const n = r.u8(); const m = new Map();
    for (let i = 0; i < n; i++) { const p = readRosterEntry(r); m.set(p.id, p); }
    st.roster = m;
  } else if (type === S.KICK) {
    st.conn = `kicked: ${r.str()}`;
    st.matchId = null; st.matchCode = null; st.match = null;   // (that match is gone, or the code was wrong: back to the house match)
  }
}
async function pollStats() {
  try { st.stats = await (await fetch(`http://${HOST}/api/stats${st.matchId !== null ? `?match=${st.matchId}` : ''}`, { headers: adminHeaders(), redirect: 'error', signal: AbortSignal.timeout(1500) })).json(); }
  catch { st.stats = null; }
}
setInterval(() => { st.snapRate = st.snaps / 2; st.snaps = 0; st.kbs = st.bytes / 1024 / 2; st.bytes = 0; pollStats(); }, 2000);

// ---------------- colours ----------------
const NORTH = [90, 160, 255], SOUTH = [255, 138, 61], NEUTRAL = [225, 225, 215], YELLOW = [232, 196, 90], RED = [230, 70, 60], DIM = [120, 124, 116], TEXT = [205, 208, 198];
const TEAM = [NORTH, SOUTH];
const fg = (c) => `\x1b[38;2;${c[0]};${c[1]};${c[2]}m`;
const bgc = (c) => `\x1b[48;2;${c[0]};${c[1]};${c[2]}m`;
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t | 0, a[1] + (b[1] - a[1]) * t | 0, a[2] + (b[2] - a[2]) * t | 0];

// ---------------- the map background: one colour per half-cell pixel, rebuilt on resize / new map ----------------
// Each biome its own ground: low to high ground (lo, hi), steep rock, water shallow and deep, the shore, trees,
// roads and houses - so the countryside reads green, the alpine winter white with grey crags and ice, the desert
// sand with red buttes, the archipelago blue sea with turquoise shallows round sandy islands.
const PALETTES = {
  countryside: { lo: [70, 92, 52], hi: [128, 118, 88], rock: [150, 146, 136], shallow: [38, 70, 96], deep: [20, 40, 60], shore: [150, 140, 105], tree: [34, 58, 30], road: [176, 156, 112], house: [168, 160, 150], ruin: [96, 90, 84] },
  alpineWinter: { lo: [214, 220, 228], hi: [240, 243, 248], rock: [112, 112, 116], shallow: [150, 172, 188], deep: [130, 156, 176], shore: [196, 204, 212], tree: [38, 56, 44], road: [176, 168, 152], house: [150, 108, 78], ruin: [96, 84, 76], steep: [0.7, 0.5], snow: true },
  desert: { lo: [206, 172, 120], hi: [186, 146, 98], rock: [150, 96, 64], shallow: [70, 120, 120], deep: [40, 80, 90], shore: [176, 150, 104], tree: [86, 110, 52], road: [214, 190, 146], house: [196, 166, 124], ruin: [140, 116, 90], steep: [0.7, 0.5] },
  alpineSummer: { lo: [76, 112, 52], hi: [112, 126, 78], rock: [128, 126, 122], shallow: [70, 150, 160], deep: [30, 90, 110], shore: [150, 144, 120], tree: [26, 52, 30], road: [176, 156, 112], house: [150, 108, 78], ruin: [96, 84, 76], steep: [0.72, 0.52], snowLine: 62 },
  islands: { lo: [82, 118, 58], hi: [120, 128, 82], rock: [140, 136, 122], shallow: [62, 160, 168], deep: [18, 52, 96], shore: [222, 206, 158], tree: [30, 70, 34], road: [176, 156, 112], house: [226, 220, 206], ruin: [120, 112, 104], sea: true },
};
function buildBackground(N) {
  const map = st.map, MAP_SIZE = map.size, px = new Array(N * N), k = MAP_SIZE / N, half = MAP_SIZE / 2;
  const P = PALETTES[biome(map.biome).key] || PALETTES.countryside;
  const ice = map.iceY != null;   // frozen water: pale ice, not open water
  let hmin = Infinity, hmax = -Infinity;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const h = map.heightAt(i * k - half + k / 2, j * k - half + k / 2); if (h < hmin) hmin = h; if (h > hmax) hmax = h; }
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = i * k - half + k / 2, z = j * k - half + k / 2, h = map.heightAt(x, z);
    let c;
    if (h < WATER_LEVEL + 0.05) {
      const d = WATER_LEVEL - h;
      c = ice ? mix(P.shallow, P.deep, Math.min(1, d / 3)) : P.sea ? (d < 1.7 ? mix(P.shallow, mix(P.shallow, P.deep, 0.35), d / 1.7) : mix(mix(P.shallow, P.deep, 0.55), P.deep, Math.min(1, (d - 1.7) / 6))) : mix(P.shallow, P.deep, Math.min(1, d / 4));
    } else if (h < WATER_LEVEL + 0.6) c = P.shore;
    else {
      const t = (h - Math.max(WATER_LEVEL, hmin)) / Math.max(1, hmax - Math.max(WATER_LEVEL, hmin));
      c = P.snow ? mix(P.lo, P.hi, t) : t < 0.7 ? mix(P.lo, P.hi, t / 0.7) : mix(P.hi, P.rock, (t - 0.7) / 0.3);   // (snow lies on the heights too: only the steep is rock)
      const n = map.normalAt ? map.normalAt(x, z) : null;   // hill shading from the north-west
      if (n && P.steep) c = mix(c, P.rock, Math.max(0, Math.min(1, (P.steep[0] - n[1]) / (P.steep[0] - P.steep[1]))));
      if (P.snowLine && h > P.snowLine && (!n || n[1] > 0.6)) c = mix(c, [236, 240, 246], Math.min(1, (h - P.snowLine) / 10));   // (summer: snow left on the high peaks)   // cliffs and crags bare (snow and sand don't lie on them): steep [where it starts, where it's all rock] in normal y
      if (n) { const sh = Math.max(P.snow ? 0.72 : 0.55, Math.min(P.snow ? 1.08 : 1.25, (P.snow ? 0.96 : 0.9) + (-n[0] * 0.6 - n[2] * 0.6) * (P.snow ? 0.9 : 1.4))); c = c.map((v) => Math.min(255, v * sh | 0)); }   // (softer on snow)
    }
    px[j * N + i] = c;
  }
  const put = (x, z, c) => { const i = Math.floor((x + half) / k), j = Math.floor((z + half) / k); if (i >= 0 && j >= 0 && i < N && j < N) px[j * N + i] = c; };
  if (st.trees) for (const t of map.trees) { const i = Math.floor((t.x + half) / k), j = Math.floor((t.z + half) / k); if (i >= 0 && j >= 0 && i < N && j < N) px[j * N + i] = mix(px[j * N + i], P.tree, P.snow ? 0.4 : 0.55); }
  for (const r of map.roads) for (let s = 1; s < r.pts.length && !r.path; s++) {   // roads, stamped along each segment
    const [ax, az] = r.pts[s - 1], [bx, bz] = r.pts[s], L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(L / (k * 0.5)));
    for (let q = 0; q <= n; q++) { const x = ax + (bx - ax) * q / n, z = az + (bz - az) * q / n; if (map.heightAt(x, z) >= WATER_LEVEL - 0.2 || k > ROAD_HALF) put(x, z, P.road); }
  }
  for (const br of map.bridges || []) for (const id of br.deck) {   // bridge decks (destroyed sections leave a gap)
    const b = map.boxes[id]; if (!b || !map.alive[id]) continue;
    for (let x = b.min[0]; x <= b.max[0]; x += k * 0.5) for (let z = b.min[2]; z <= b.max[2]; z += k * 0.5) put(x, z, [130, 100, 70]);
  }
  for (const jt of map.jetties || []) for (const id of jt.deck) {   // the archipelago's jetties
    const b = map.boxes[id];
    for (let x = b.min[0]; x <= b.max[0]; x += k * 0.5) for (let z = b.min[2]; z <= b.max[2]; z += k * 0.5) put(x, z, [130, 100, 70]);
  }
  for (const L of map.cableLines || []) for (let s = 1; s < L.pts.length; s++) {   // the alpine cable cars' lines, dotted
    const [ax, , az] = L.pts[s - 1], [bx, , bz] = L.pts[s], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / k));
    for (let q = 0; q <= n; q += 2) put(ax + (bx - ax) * q / n, az + (bz - az) * q / n, [214, 150, 40]);
  }
  for (const b of map.buildings) {   // (a turned house: its footprint stepped through in its own frame, shared/frames.js)
    const f = b.fr === undefined ? null : map.frames[b.fr];
    for (let x = b.x0; x <= b.x1; x += k * 0.5) for (let z = b.z0; z <= b.z1; z += k * 0.5) put(f ? toWorldX(f, x, z) : x, f ? toWorldZ(f, x, z) : z, b.cond === 2 ? P.ruin : P.house);
  }
  return px;
}

// ---------------- frame ----------------
let prevLines = [];
const pad = (s, n) => (s.length > n ? s.slice(0, n) : s + ' '.repeat(n - s.length));
function frame() {
  const cols = out.columns || 100, rows = out.rows || 40;
  const side = 38, mapCols = Math.max(20, Math.min(cols - side - 2, (rows - 3) * 2));
  const N = mapCols, mapRows = N / 2 | 0;
  const lines = [];
  if (!st.map) {
    lines.push(fg(YELLOW) + ' GRIDLINE COMMANDER ' + fg(DIM) + `· ${HOST} · ${st.conn}` + '\x1b[0m');
    return paint(lines, rows);
  }
  if (!st.showMap) {   // map view off: the sidebar alone, wider
    for (const l of sidebar(Math.max(side, Math.min(cols - 2, 72)), rows - 2)) lines.push(' ' + l);
    return footer(lines, cols, rows);
  }
  const key = `${st.map.level}:${N}:${st.trees}`;
  if (st.bgKey !== key) { st.bg = buildBackground(N); st.bgKey = key; }
  // overlay glyphs on the cell grid: [ch, colour, bold]
  const MAP_SIZE = st.map.size, cell = new Map(), half = MAP_SIZE / 2, k = MAP_SIZE / N;
  const at = (x, z) => { const i = Math.floor((x + half) / k), j = Math.floor((z + half) / k / 2); return i >= 0 && j >= 0 && i < N && j < mapRows ? j * N + i : -1; };
  const mark = (x, z, ch, c, bold = false, pri = 0) => { const id = at(x, z); if (id < 0) return; const o = cell.get(id); if (!o || o[3] <= pri) cell.set(id, [ch, c, bold, pri]); };
  for (const h of st.map.hqs || []) { mark(h.x - k, h.z, 'H', DIM, true, 1); mark(h.x + k, h.z, 'Q', DIM, true, 1); }
  st.map.flags.forEach((f, i) => { const s = st.flags[i] || { owner: -1, cap: 0 }; mark(f.x, f.z, f.name || 'ABCDE'[i], s.owner < 0 ? NEUTRAL : TEAM[s.owner], true, 5); });
  for (const pr of st.projs) mark(pr.x, pr.z, '·', YELLOW, false, 2);
  for (const v of st.vehicles) {
    const ch = 'TJHCBAFUGM'[v.type] || '?';   // (tank, jeep, helicopter, cable car, boat, APC, flak AA, UH transport, gun nest, missile)
    if (!v.alive) mark(v.x, v.z, '×', [140, 60, 50], false, 3);
    else mark(v.x, v.z, ch, v.burning ? RED : (v.occ ? TEAM[v.team] : mix(TEAM[v.team], DIM, 0.6)), true, 6);
  }
  for (const p of st.players.values()) {
    if (!p.alive || p.veh >= 0) continue;
    mark(p.x, p.z, p.firing ? '✦' : '●', p.firing ? mix(TEAM[p.team], [255, 255, 255], 0.45) : TEAM[p.team], p.firing, 4);
  }
  // names beside the soldiers (humans always, bots when there's room)
  if (st.names) for (const bots of [false, true]) for (const p of st.players.values()) {   // humans first, then bots in what room is left
    const rp = st.roster.get(p.id); if (!rp || !p.alive || p.veh >= 0 || !!rp.bot !== bots) continue;
    const id = at(p.x, p.z); if (id < 0) continue;
    const name = rp.name.slice(0, 10), col = bots ? mix(TEAM[p.team], [200, 200, 190], 0.5) : [240, 240, 230];
    let room = 0; while (room < name.length && (id + 1 + room) % N !== 0 && !cell.has(id + 1 + room)) room++;
    if (bots && room < Math.min(4, name.length)) continue;   // a bot's name only where most of it fits
    for (let q = 0; q < room; q++) cell.set(id + 1 + q, [name[q], col, false, 0]);
  }
  // map rows: half-block ▀ = top pixel in fg, bottom pixel in bg; overlays print a glyph on the top pixel's colour
  const sideLines = sidebar(side, rows - 2);
  for (let j = 0; j < mapRows; j++) {
    let s = '', lf = '', lb = '';
    for (let i = 0; i < N; i++) {
      const top = st.bg[(j * 2) * N + i], bot = st.bg[(j * 2 + 1) * N + i] || top, o = cell.get(j * N + i);
      let f, b, ch;
      if (o) { b = mix(top, bot, 0.5).map((v) => v * 0.7 | 0); f = o[1]; ch = (o[2] ? '\x1b[1m' : '') + o[0] + (o[2] ? '\x1b[22m' : ''); }
      else { f = top; b = bot; ch = '▀'; }
      const fs = fg(f), bs = bgc(b);
      if (fs !== lf) { s += fs; lf = fs; }
      if (bs !== lb) { s += bs; lb = bs; }
      s += ch;
    }
    lines.push(s + '\x1b[0m  ' + (sideLines[j] || ''));
  }
  for (let j = mapRows; j < sideLines.length && j < rows - 2; j++) lines.push(' '.repeat(N + 2) + sideLines[j]);
  footer(lines, cols, rows);
}
function footer(lines, cols, rows) {
  if (st.msg && Date.now() < st.msg.until) lines.push(fg(st.msg.ok ? [140, 200, 120] : RED) + pad(' ' + st.msg.text, cols) + '\x1b[0m');
  if (st.confirm) lines.push(fg(YELLOW) + '\x1b[1m ' + st.confirm.text + '\x1b[22m' + '\x1b[0m');
  else if (st.cmd !== null) lines.push(fg(YELLOW) + ' › ' + fg(TEXT) + st.cmd + '\x1b[7m \x1b[27m' + fg(DIM) + '   ' + cmdHint(st.cmd) + '\x1b[0m');
  else {   // keys first (they matter most), then the legend if there's room
    const keys = [[':', 'cmd (Tab completes)'], ['↑ ↓', 'match'], ...(st.showMap ? [['n', 'names'], ['f', 'trees']] : []), ['v', 'map view'], ['q', 'quit']];
    const plain = ' ' + keys.map(([a, b]) => `${a} ${b}`).join('  '), legend = !st.showMap ? '' : '   ● soldier ✦ firing T J H vehicles × wreck';
    lines.push(' ' + keys.map(([a, b]) => fg(YELLOW) + a + fg(DIM) + ' ' + b).join('  ') + fg(DIM) + (plain.length + legend.length <= cols ? legend : '') + '\x1b[0m');
  }
  paint(lines, rows);
}
function sidebar(w, maxRows) {
  const L = [], add = (s = '') => L.push(s + '\x1b[0m'), hdr = (s) => add(fg(YELLOW) + '\x1b[1m' + s + '\x1b[22m');
  const ss = st.stats, e = st.env;
  hdr(`GRIDLINE COMMANDER`);
  add(fg(DIM) + `${levelLabel(st.map.level)} · ${biome(st.map.biome).name.toLowerCase()} · ${st.conn}`);
  const ms = ss?.matches ?? [];
  if (st.match) add(fg(TEXT) + `match #${st.match.id} ${st.match.name}` + fg(DIM) + (st.match.house ? ' · house' : st.match.public ? ' · public' : ` · private ` + fg(YELLOW) + st.match.code));
  const here = ms.find((m) => m.id === st.match?.id);
  if (here && !here.house) add(fg(DIM) + 'commander ' + (here.commander ? fg(YELLOW) + here.commander + ' [CMD]' : fg(RED) + 'none (offering)'));
  if (ms.length > 1) {
    for (const m of ms.slice(0, 6)) add((m.id === st.match?.id ? fg(YELLOW) + '▸' : fg(DIM) + ' ') + fg(TEXT) + `#${String(m.id).padEnd(3)}` + fg(DIM) + `${m.name.slice(0, 16).padEnd(17)}${m.humans}+${m.bots}/${m.maxPlayers} ${levelLabel(m.level).slice(0, 12)}${m.public ? '' : ' ' + m.code}`);
    if (ms.length > 6) add(fg(DIM) + `+${ms.length - 6} more · ↑ ↓ to switch`);
  }
  add();
  hdr('BATTLE');
  const T = Math.max(1, st.tickets[0] + st.tickets[1]), bw = w - 14, nb = Math.round(bw * st.tickets[0] / T);
  add(fg(NORTH) + `NORTH ${String(st.tickets[0]).padStart(3)} ` + bgc(NORTH) + ' '.repeat(nb) + bgc(SOUTH) + ' '.repeat(bw - nb) + '\x1b[49m' + fg(SOUTH) + ` ${st.tickets[1]}`);
  if (st.vote) add(fg(DIM) + (st.vote.open ? 'vote ' : 'voted ') + st.vote.options.map((o) => fg(TEXT) + levelLabel(o.level).slice(0, 14) + fg(YELLOW) + ` ${o.votes}`).join(fg(DIM) + ' · '));
  if (st.roundsToWin) add(fg(TEXT) + 'series ' + fg(NORTH) + st.series[0] + fg(DIM) + ' – ' + fg(SOUTH) + st.series[1] + fg(DIM) + ` · first to ${st.roundsToWin}`);
  const paused = !!st.stats?.match?.paused;   // (the server stopped stepping it: nobody connected, IDLE_PAUSE)
  add(fg(paused ? YELLOW : TEXT) + (paused ? 'paused · nobody connected' : st.phase === 0 ? 'in progress' : st.phase === 2 ? (st.phaseTimer > 0 ? `match lobby · starting in ${Math.ceil(st.phaseTimer)} s` : 'match lobby · waiting for its commander to start') : `round over · ${st.winner === 0 ? 'NORTH' : st.winner === 1 ? 'SOUTH' : 'draw'} · next${st.nextLevel != null ? ` ${levelLabel(st.nextLevel)}` : ''} in ${Math.ceil(st.phaseTimer)} s`));
  if (ss?.nextLevel != null && ss.nextLevel !== st.map.level) add(fg(DIM) + `next map ${levelLabel(ss.nextLevel)}`);
  add(st.map.flags.map((f, i) => { const s = st.flags[i] || { owner: -1, cap: 0 }; return fg(s.owner < 0 ? NEUTRAL : TEAM[s.owner]) + '\x1b[1m' + (f.name || 'ABCDE'[i]) + '\x1b[22m' + (Math.abs(s.cap) > 0.02 && Math.abs(s.cap) < 0.98 ? fg(DIM) + `${Math.round(Math.abs(s.cap) * 100)}%` : ''); }).join(fg(DIM) + ' · '));
  const sky = skyWord(e.rain, e.cloud, st.map.biome).toLowerCase();   // (named for the biome: snow, sand)
  add(fg(TEXT) + `${String(Math.floor(e.time)).padStart(2, '0')}:${String(Math.floor((e.time % 1) * 60)).padStart(2, '0')} · ${sky} · wind ${Math.round(e.windSpeed)} m/s`);
  const A = ss?.env;
  if (A && (A.timeTarget !== null || A.weatherLeft > 0 || A.mode !== 'dynamic')) {
    add(fg(YELLOW) + (A.timeTarget !== null ? `→ ${hhmm(A.timeTarget)} in ${Math.ceil(A.timeLeft)} s  ` : '') + fg(DIM) + `weather ${A.mode}${A.weatherLeft > 0 ? ` (${Math.ceil(A.weatherLeft)} s)` : ''}`);
  }
  const alive = [0, 0], inVeh = [0, 0];
  for (const p of st.players.values()) if (p.alive) { alive[p.team]++; if (p.veh >= 0) inVeh[p.team]++; }
  add(fg(TEXT) + `alive ` + fg(NORTH) + `${alive[0]}` + fg(DIM) + ` (${inVeh[0]} in veh) ` + fg(SOUTH) + `${alive[1]}` + fg(DIM) + ` (${inVeh[1]} in veh)`);
  add();
  hdr('SERVER');
  if (ss?.lan?.length) for (const a of ss.lan.slice(0, 2)) add(fg(TEXT) + 'join ' + fg(YELLOW) + '\x1b[1m' + a.url + '\x1b[22m' + fg(DIM) + ` (${a.name})`);
  else if (ss?.lan) add(fg(DIM) + 'not reachable on the network (HOST is loopback)');
  if (ss) {
    const up = ss.uptime, hh = Math.floor(up / 3600), mm = Math.floor(up / 60) % 60;
    const load = ss.tickBudgetPct ?? 0, lc = load > 60 ? RED : load > 30 ? YELLOW : [140, 200, 120];
    add(fg(TEXT) + `tick ${ss.tick} · ${ss.tickRate ?? '?'} Hz · up ${hh}h${String(mm).padStart(2, '0')}`);
    if (ss.match?.paused) add(fg(YELLOW) + '\x1b[1mPAUSED\x1b[22m' + fg(DIM) + ' · nobody connected (the commander only looks on)');
    add(fg(TEXT) + `sim ${ss.avgTickMs ?? '?'} ms avg · ${ss.maxTickMs ?? '?'} max · ` + fg(lc) + `${load}%`);
    add(fg(TEXT) + `out ${ss.outKBs ?? '?'} KB/s · mem ${ss.rssMB} MB (heap ${ss.heapMB})`);
    add(fg(TEXT) + `humans ${ss.humans} · soldiers ${ss.players} · viewers ${ss.viewers} · sockets ${ss.sockets}`);
    if (ss.botDifficulty != null) add(fg(TEXT) + `bot difficulty ${botSkillName(ss.botDifficulty)} · ${ss.botDifficulty}%`);
    add(fg(TEXT) + `vehicles ${ss.vehicles} · protocol ${ss.protocol}`);
  } else add(fg(DIM) + '/api/stats unavailable (localhost + secret)');
  add(fg(DIM) + `this view: ${st.snapRate.toFixed(0)} snap/s · ${st.kbs.toFixed(1)} KB/s`);
  add();
  const per = Math.max(2, Math.floor((maxRows - L.length) / 2) - 3);   // roster rows that fit, per team
  for (const team of [0, 1]) {
    const list = [...st.roster.values()].filter((p) => p.team === team).sort((a, b) => b.score - a.score);
    hdr(`${team === 0 ? 'NORTH' : 'SOUTH'} · ${list.length}`);
    add(fg(DIM) + pad('name', 12) + pad('class', 6) + ' K/D    score  ping');
    for (const p of list.slice(0, per)) {
      const live = st.players.get(p.id), dead = !live?.alive;
      add(fg(dead ? DIM : TEAM[team]) + pad(p.name, 12) + fg(DIM) + pad((CLASS_NAMES?.[p.cls] || '').slice(0, 5).toLowerCase(), 6) + fg(TEXT) + ` ${String(p.kills).padStart(2)}/${String(p.deaths).padEnd(3)} ${String(p.score).padStart(5)}  ${p.bot ? fg(DIM) + 'bot' : ss?.muted?.includes(p.id) ? fg(RED) + 'muted' : `${p.ping}ms`}`);
    }
    if (list.length > per) add(fg(DIM) + `+${list.length - per} more`);
    if (team === 0) add();
  }
  return L;
}
// write only the lines that changed since the last frame
function paint(lines, rows) {
  let s = '';
  for (let j = 0; j < rows; j++) {
    const l = lines[j] ?? '';
    if (prevLines[j] !== l) s += `\x1b[${j + 1};1H\x1b[2K` + l;
  }
  prevLines = lines.slice(0, rows);
  if (s) out.write(s);
}

// ---------------- commands ----------------
const hhmm = (h) => `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.round((h % 1) * 60) % 60).padStart(2, '0')}`;
const CMDS = ['time', 'weather', 'bots', 'kick', 'mute', 'team', 'teams', 'map', 'reset', 'matches', 'end', 'create', 'commander', 'start'], WEATHERS = ['clear', 'overcast', 'rain', 'storm', 'dynamic', 'sandstorm', 'blizzard'];   // (sandstorm / blizzard: storm, by the biome's name)
const NAMED_HOURS = { dawn: 6, morning: 8.5, noon: 12, afternoon: 15, dusk: 19, evening: 20.5, night: 23, midnight: 0 };
function cmdHint(line) {
  const [c] = line.trim().split(/\s+/);
  if (c === 'time') return '06:30 · 21.5 · dawn noon dusk night   (Enter run · Esc cancel)';
  if (c === 'weather') return ['clear', 'overcast', 'rain', 'storm', 'dynamic'].map((w) => { const n = presetWord(w, st.map?.biome); return n === w ? w : `${w} (${n})`; }).join(' · ') + '   (Tab completes)';
  if (c === 'kick') return 'name or #id   (Tab completes)';
  if (c === 'mute') return 'name or #id: silence their chat, or let them speak again   (Tab completes)';
  if (c === 'teams') return 'even the teams out: bots first, then the humans lowest on the scoreboard   (asks y/n)';
  if (c === 'team') return 'name or #id [north | south]: to the other side, or the one named   (Tab completes)';
  if (c === 'bots') return `difficulty 0-100 or ${BOT_SKILL_NAMES.map(([, n]) => n.toLowerCase()).join(' / ')}   (now ${st.stats?.botDifficulty ?? '?'}%)`;
  if (c === 'map') return 'Hand-crafted · ' + (st.stats?.authoredLevels ?? AUTHORED_LEVELS).map((l) => l.name).join(' / ') + (st.stats?.savedMaps?.length ? ` · saved ${st.stats.savedMaps.map((l) => l.key.slice(4)).join(' / ')}` : '') + `   |   seed${st.stats?.seedMax ? ` 1-${st.stats.seedMax}` : ''} or next · Tab completes`;
  if (c === 'reset') return 'start this round over on the same map, a saved one read from disk again   (asks y/n)';
  if (c === 'matches') return 'list the server’s matches';
  if (c === 'commander') return 'name or #id: the match commander of the match watched (a player-made match; not a bot, not on a touch screen)   (Tab completes)';
  if (c === 'start') return 'start the match watched: its match lobby counts down 5 s, then the battle begins';
  if (c === 'end') return 'end the match watched: everyone in it goes back to the title   (asks y/n)';
  if (c === 'create') return '[private] [maps map:opus-crossing,18,42] [bots none | fill | 0-31]: a new match (private: its code shows here)';
  return 'time · weather · bots · kick · mute · team · teams · map · reset · matches · start · end · create';
}
function completions(line) {
  const parts = line.split(' '), last = parts[parts.length - 1].toLowerCase();
  if (parts.length === 1) return CMDS.filter((x) => x.startsWith(last)).map((x) => x + ' ');
  if (parts[0] === 'weather') return WEATHERS.filter((x) => x.startsWith(last));
  if (parts[0] === 'time') return Object.keys(NAMED_HOURS).filter((x) => x.startsWith(last));
  if (parts[0] === 'bots') return BOT_SKILL_NAMES.map(([, n]) => n.toLowerCase()).filter((x) => x.startsWith(last));
  if (parts[0] === 'kick' || parts[0] === 'mute' || parts[0] === 'commander' || (parts[0] === 'team' && parts.length === 2)) return [...st.roster.values()].filter((p) => parts[0] !== 'mute' || !p.bot).map((p) => p.name).filter((n) => n.toLowerCase().startsWith(last));
  if (parts[0] === 'team') return ['north', 'south'].filter((x) => x.startsWith(last));
  if (parts[0] === 'map') {
    const levels = [...(st.stats?.authoredLevels ?? AUTHORED_LEVELS), ...(st.stats?.savedMaps ?? [])];
    const files = (st.stats?.savedMaps ?? []).map((l) => l.key.slice(4)).filter((s) => parseLevelKey(s) === null);   // (a saved map by its file name, unless that name is another level's)
    return [...new Set([...levels.map((l) => l.key), ...files, 'next', ...(st.stats?.levels || []).map(String)])].filter((x) => x.startsWith(last));
  }
  return [];
}
function typeKey(c) {
  if (c === '\x1b') st.cmd = null;                                   // Esc
  else if (c === '\r' || c === '\n') { const line = st.cmd.trim(); st.cmd = null; if (line) runCommand(line); }
  else if (c === '\x7f' || c === '\b') st.cmd = st.cmd.slice(0, -1);
  else if (c === '\t') {
    const opts = completions(st.cmd);
    if (opts.length === 1) { const parts = st.cmd.split(' '); parts[parts.length - 1] = opts[0]; st.cmd = parts.join(' '); }
    else if (opts.length > 1) say(opts.join('  '), true);
  } else if (c.length === 1 && c >= ' ') st.cmd += c;
  else if (c.length > 1 && !c.startsWith('\x1b')) st.cmd += c.replace(/[\x00-\x1f]/g, '');   // pasted text
  frame();
}
// a player by #id or name (exact, else the only one it starts): the player, a 'which one?' message, or null
function findPlayer(arg) {
  if (!arg) return null;
  if (/^#\d+$/.test(arg)) return st.roster.get(Number(arg.slice(1))) || null;
  const all = [...st.roster.values()], a = arg.toLowerCase();
  const hits = all.filter((q) => q.name.toLowerCase() === a);
  const pre = hits.length ? hits : all.filter((q) => q.name.toLowerCase().startsWith(a));
  if (pre.length > 1) return `which one? ${pre.map((q) => `${q.name} #${q.id}`).join(', ')}`;
  return pre[0] || null;
}
function say(text, ok) { st.msg = { text, ok, until: Date.now() + 6000 }; }
async function runCommand(line) {
  const [c, ...rest] = line.split(/\s+/), arg = rest.join(' ');
  let body;
  if (c === 'time') {
    const a = arg.toLowerCase(), m = /^(\d{1,2})(?::(\d{2}))?$/.exec(a);
    const h = a in NAMED_HOURS ? NAMED_HOURS[a] : m ? Number(m[1]) + (m[2] ? Number(m[2]) / 60 : 0) : Number(a);
    if (!a || !Number.isFinite(h) || h < 0 || h >= 24) return say('time: 06:30, 21.5 or dawn / noon / dusk / night', false);
    body = { cmd: 'time', hour: h };
  } else if (c === 'weather') {
    if (!WEATHERS.includes(arg.toLowerCase())) return say(`weather: ${WEATHERS.join(' | ')}`, false);
    body = { cmd: 'weather', mode: arg.toLowerCase() };
  } else if (c === 'bots') {   // a percentage, or a name (the middle of its band)
    const a = arg.toLowerCase(), named = BOT_SKILL_NAMES.findIndex(([, n]) => n.toLowerCase() === a);
    const v = named >= 0 ? Math.round(((named ? BOT_SKILL_NAMES[named - 1][0] : 0) + Math.min(100, BOT_SKILL_NAMES[named][0])) / 2) : Number(a.replace('%', ''));
    if (!a || !Number.isFinite(v) || v < 0 || v > 100) return say(cmdHint('bots'), false);
    body = { cmd: 'bots', difficulty: v };
  } else if (c === 'commander') {   // (server/commands.js handover: the admin's sets it at once)
    const p = findPlayer(arg.trim());
    if (typeof p === 'string') return say(`commander: ${p}`, false);
    if (!p) return say('commander: no such player', false);
    body = { cmd: 'handover', id: p.id };
  } else if (c === 'kick' || c === 'mute' || c === 'team') {
    let who = arg, team;
    if (c === 'team') { const m = /\s+(north|south)$/i.exec(arg); if (m) { team = m[1].toLowerCase() === 'south' ? 1 : 0; who = arg.slice(0, m.index); } }
    const p = findPlayer(who.trim());
    if (typeof p === 'string') return say(`${c}: ${p}`, false);
    if (!p) return say(`${c}: no such player`, false);
    body = c === 'team' ? { cmd: 'team', id: p.id, ...(team === undefined ? {} : { team }) } : { cmd: c, id: p.id };
  } else if (c === 'teams') {
    st.confirm = { text: 'Even the teams out now? Bots move first, then the humans lowest on the scoreboard (y/n)', body: { cmd: 'teams' } };
    return;
  } else if (c === 'map') {
    const bare = (st.stats?.savedMaps ?? []).find((l) => l.key === `map:${arg.trim().toLowerCase()}`)?.key;   // a saved map by its file name alone
    const level = arg.toLowerCase() === 'next' ? 'next' : parseLevelKey(arg) ?? bare ?? null;
    if (level === null) return say(cmdHint('map'), false);
    const label = level === 'next' ? 'the next map in the rotation' : levelLabel(level);
    st.confirm = { text: `End the round now and go to ${label}? (y/n)`, body: { cmd: 'map', level } };
    return;
  } else if (c === 'reset') {
    st.confirm = { text: `Restart the round now on ${st.map ? levelLabel(st.map.level) : 'this map'}? Tickets, flags and destruction reset (y/n)`, body: { cmd: 'reset' } };
    return;
  } else if (c === 'matches') {
    const ms = st.stats?.matches ?? [];
    return say(ms.map((m) => `#${m.id} ${m.name} ${m.humans}+${m.bots}/${m.maxPlayers}${m.public ? '' : ` code ${m.code}`}`).join(' · ') || 'no stats yet', true);
  } else if (c === 'start') {
    body = { cmd: 'start' };
  } else if (c === 'end') {
    const m = st.match;
    if (!m) return say('end: no match watched', false);
    st.confirm = { text: `End match #${m.id} ${m.name} now? Everyone in it goes back to the title (y/n)`, body: { cmd: 'end' } };
    return;
  } else if (c === 'create') {
    const words = rest.map((x) => x.toLowerCase()), rules = { public: !words.includes('private') };
    const mi = words.indexOf('maps'), bi = words.indexOf('bots');
    if (mi >= 0 && words[mi + 1]) rules.maps = words[mi + 1].split(',').filter(Boolean).map((k) => (/^\d+$/.test(k) ? Number(k) : k));
    if (bi >= 0 && words[bi + 1]) rules.bots = /^\d+$/.test(words[bi + 1]) ? Number(words[bi + 1]) : words[bi + 1];
    body = { cmd: 'create', rules };
  } else return say(`unknown command "${c}" — time · weather · bots · kick · mute · team · teams · map · reset · matches · start · end · create`, false);
  return send(body);
}
async function send(body) {
  try {
    const r = await fetch(`http://${HOST}/api/admin`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...adminHeaders() }, redirect: 'error', body: JSON.stringify({ ...body, ...(st.match ? { match: st.match.id } : {}) }), signal: AbortSignal.timeout(body.cmd === 'create' ? 30000 : 2000) });
    const j = await r.json().catch(() => ({ ok: false, error: r.status === 404 ? 'refused: localhost only, and the admin secret must match (.admin-token or ADMIN_TOKEN)' : `HTTP ${r.status}` }));
    say(j.ok ? j.msg : j.error, j.ok);
    pollStats();
  } catch (e) { say(`server unreachable: ${e.message}`, false); }
  frame();
}

// ---------------- terminal setup ----------------
out.write('\x1b[?1049h\x1b[?25l\x1b[2J');
const restore = () => { out.write('\x1b[0m\x1b[?25h\x1b[?1049l'); };
process.on('exit', restore);
process.on('SIGINT', () => process.exit(0));
process.on('SIGTERM', () => process.exit(0));
out.on('resize', () => { prevLines = []; out.write('\x1b[2J'); });
if (process.stdin.isTTY) {
  process.stdin.setRawMode(true); process.stdin.resume();
  process.stdin.on('data', (d) => {
    const c = String(d);
    if (c === '\x03') process.exit(0);
    if (st.confirm) { const b = st.confirm.body; st.confirm = null; if (c === 'y' || c === 'Y') send(b); else say('cancelled', false); frame(); return; }
    if (st.cmd !== null) return typeKey(c);
    if (c === 'q') process.exit(0);
    if (c === 'n' && st.showMap) { st.names = !st.names; savePrefs(); }   // (map keys: only while the map is shown)
    if (c === 'f' && st.showMap) { st.trees = !st.trees; savePrefs(); }
    if (c === 'v') { st.showMap = !st.showMap; savePrefs(); prevLines = []; out.write('\x1b[2J'); }
    if (c === '\x1b[A' || c === '\x1bOA') switchMatch(-1);   // up arrow (normal or application cursor mode)
    if (c === '\x1b[B' || c === '\x1bOB') switchMatch(1);    // down arrow
    if (c === ':' || c === '\r') st.cmd = '';
    frame();
  });
}
connect();
pollStats();
setInterval(frame, 1000 / FPS);
