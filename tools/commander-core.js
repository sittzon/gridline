// The commander's working parts, shared by the terminal commander (tools/commander.js) and the web commander
// (tools/web-commander/, served by server/admin-web.js): the viewer's state and how the server's messages fill it,
// the map's colours per biome, and the admin commands typed at it (parsed, completed, explained). Runs in Node and in
// the browser alike: it imports only shared/.
import { liveMap, WATER_LEVEL, ROAD_HALF, RAIL } from '../shared/map.js';
import { decodeMap } from '../shared/mapfile.js';
import { toWorldX, toWorldZ } from '../shared/frames.js';
import { C, S, JOIN, HELLO_FLAG, Writer, writeJoin, readMatch, readSelf, readEnv, readWelcome, readRosterEntry, readMapOffer } from '../shared/protocol.js';
import { PROTOCOL_VERSION, BOT_SKILL_NAMES, SQUAD_NAMES, TEAM_NAMES, TEAM_WORDS, TEAM_WORD_RE, teamOfWord } from '../shared/constants.js';
import { createPlayerState } from '../shared/sim.js';
import { BASE_MAPS, levelLabel, parseLevelKey, isOwnMap } from '../shared/levels.js';
import { biome, presetWord } from '../shared/biomes.js';

// ---------------- state ----------------
export function newState({ matchArg = null } = {}) {
  return {
    conn: 'connecting', map: null, mapFile: null,
    players: new Map(), vehicles: [], projs: [], flags: [], tickets: [0, 0], phase: 0, winner: -1, phaseTimer: 0,
    env: { time: 0, windSpeed: 0, rain: 0, cloud: 0 }, roster: new Map(), stats: null, snaps: 0, snapRate: 0, bytes: 0, kbs: 0, lastSnapAt: 0,
    vote: null, nextLevel: null, roundsToWin: 0, series: [0, 0],
    matchId: matchArg && /^\d+$/.test(matchArg) ? Number(matchArg) : null, matchCode: matchArg && !/^\d+$/.test(matchArg) ? matchArg.toUpperCase() : null, match: null,
  };
}

// the HELLO a commander sends: a passive viewer (no slot; looking on doesn't wake a paused match), for the match watched
export const helloMessage = (st) => writeJoin(new Writer(32).u8(C.HELLO).u16(PROTOCOL_VERSION).str('').str('').u8(HELLO_FLAG.VIEWER | HELLO_FLAG.PASSIVE), joinFor(st)).bytes();
export const pingMessage = (now) => new Writer(16).u8(C.PING).f64(now).u16(0).bytes();

// which match to watch: a private one by its code (the stats name it: the admin sees codes), a public one by its id
export function joinFor(st) {
  if (st.matchCode) return { kind: JOIN.CODE, code: st.matchCode };
  if (st.matchId === null) return { kind: JOIN.HOUSE };
  const m = st.stats?.matches?.find((x) => x.id === st.matchId);
  return m && !m.public && m.code ? { kind: JOIN.CODE, code: m.code } : { kind: JOIN.ID, id: st.matchId };
}
// the match ids in order and the one `dir` steps from the match watched (null: only one runs)
export function stepMatch(st, dir) {
  const list = (st.stats?.matches ?? []).map((m) => m.id).sort((a, b) => a - b);
  if (list.length < 2) return null;
  const here = list.indexOf(st.match?.id ?? st.matchId ?? list[0]);
  return list[(here + dir + list.length) % list.length];
}
// forget the battle watched (switching to another match): the next WELCOME fills it again
export function watchMatch(st, id) {
  st.matchId = id; st.matchCode = null;
  st.map = null; st.roster = new Map(); st.players = new Map(); st.vehicles = []; st.projs = []; st.conn = 'switching match';
}

// One server message (S.SNAPSHOT already rebuilt from a delta) into the state. S.MAP calls takeMap({ hash }), which
// fetches the file into st.mapFile = { hash, bytes } and confirms it (mapReady).
const self = createPlayerState();
export function readMessage(st, r, { takeMap }) {
  const type = r.u8();
  if (type === S.MATCH) { st.match = readMatch(r); st.matchId = st.match.id; st.matchCode = null; }
  else if (type === S.MAP) takeMap(readMapOffer(r));
  else if (type === S.WELCOME) {
    const welcome = readWelcome(r);
    st.map = liveMap(decodeMap(st.mapFile.bytes));
    st.env = welcome.env;
    for (const id of welcome.destroyed) st.map.alive[id] = 0;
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
    st.strike = null;
    if (r.u8()) {   // a strike round (game.js broadcast, read as main.js does): attacker, integrity, reserve, aloft, clock, the air war, each bunker's health
      const S = st.strike = { attacker: r.u8(), integ: r.u8() / 200, reserve: r.u8(), aloft: r.u8(), secs: r.u16(), sortie: r.u8(), inAir: r.u8() };
      S.air = { sorties: r.u8(), dropped: r.u16(), hits: r.u16(), downed: r.u8() };
      const nb = r.u8(); S.bunkers = [];
      for (let i = 0; i < nb; i++) S.bunkers.push(r.u8() / 255);
    }
    readEnv(r, st.env);
    const nf = r.u8(); st.flags = [];
    for (let i = 0; i < nf; i++) { const o = r.i8(); st.flags.push({ owner: o >= 3 ? o - 4 : o, contested: o >= 3, cap: r.i8() / 127 }); }
    const nh = r.u8(); st.holds = [];   // (the armoured train's hold on each railway: shared/train.js)
    for (let i = 0; i < nh; i++) { const o = r.i8(); st.holds.push({ owner: o >= 3 ? o - 4 : o, contested: o >= 3, cap: r.i8() / 127 }); }
    const np = r.u8(), players = new Map();
    for (let i = 0; i < np; i++) {
      const id = r.u8(), b = r.u8();
      const p = { id, alive: b & 1, team: (b >> 1) & 1, firing: (b >> 4) & 1, x: r.pos(), y: r.pos(), z: r.pos() };
      p.yaw = r.u16() / 65535 * Math.PI * 2 - Math.PI; r.i16(); p.health = r.u8(); p.weapon = r.u8();
      const v = r.u8(); p.veh = v === 255 ? -1 : v; p.seat = r.u8(); r.u8(); r.i8(); r.u8();   // (stance, lean, attachments)
      players.set(id, p);
    }
    st.players = players;
    const nv = r.u8(); st.vehicles = [];
    for (let i = 0; i < nv; i++) {
      const id = r.u8(), b = r.u8();
      const v = { id, type: b & 3, team: (b >> 2) & 1, alive: (b >> 3) & 1, burning: (b >> 4) & 1, x: r.pos(), y: r.pos(), z: r.pos() };
      v.yaw = r.u16() / 65535 * Math.PI * 2 - Math.PI; r.i8(); r.i8(); r.u16(); r.i16(); v.hp = r.u8() / 255; v.occ = r.u8(); v.type |= (((v.occ >> 4) & 1) << 2) | (((v.occ >> 7) & 1) << 3); v.occ = (v.occ & 15) | (((v.occ >> 5) & 3) << 4); r.i8(); r.i16(); r.i16(); r.i16(); { const c = r.u8(); v.slung = c === 255 ? -1 : c; }
      if (v.type !== 15) st.vehicles.push(v);   // (15: a container on a transport's sling, no vehicle)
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

// what the battle is doing, in a line
export function phaseText(st) {
  if (st.stats?.match?.paused) return 'paused · nobody connected';   // (the server stopped stepping it: IDLE_PAUSE)
  if (st.phase === 0) return 'in progress';
  if (st.phase === 2) return st.phaseTimer > 0 ? `match lobby · starting in ${Math.ceil(st.phaseTimer)} s` : 'match lobby · waiting for its commander to start';
  return `round over · ${st.winner === 0 || st.winner === 1 ? TEAM_NAMES[st.winner] : 'draw'} · next${st.nextLevel != null ? ` ${levelLabel(st.nextLevel)}` : ''} in ${Math.ceil(st.phaseTimer)} s`;
}
export const VEHICLE_LETTERS = 'TJHCBAFUGMLW';   // (tank, jeep, helicopter, cable car, boat, APC, flak AA, UH transport, gun nest, missile, the armoured train's locomotive and wagons)
export const VEHICLE_NAMES = ['tank', 'jeep', 'helicopter', 'cable car', 'boat', 'IFV', 'AA gun', 'transport', 'HMG nest', 'TOW', 'armoured locomotive', 'armoured wagon'];

// ---------------- the map's colours ----------------
export const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t | 0, a[1] + (b[1] - a[1]) * t | 0, a[2] + (b[2] - a[2]) * t | 0];
// Each biome its own ground: low to high ground (lo, hi), steep rock, water shallow and deep, the shore, trees,
// roads and houses - so the countryside reads green, the alpine winter white with grey crags and ice, the desert
// sand with red buttes, the archipelago blue sea with turquoise shallows round sandy islands.
export const PALETTES = {
  countryside: { lo: [70, 92, 52], hi: [128, 118, 88], rock: [150, 146, 136], shallow: [38, 70, 96], deep: [20, 40, 60], shore: [150, 140, 105], tree: [34, 58, 30], road: [176, 156, 112], house: [168, 160, 150], ruin: [96, 90, 84] },
  alpineWinter: { lo: [214, 220, 228], hi: [240, 243, 248], rock: [112, 112, 116], shallow: [150, 172, 188], deep: [130, 156, 176], shore: [196, 204, 212], tree: [38, 56, 44], road: [176, 168, 152], house: [150, 108, 78], ruin: [96, 84, 76], steep: [0.7, 0.5], snow: true },
  desert: { lo: [206, 172, 120], hi: [186, 146, 98], rock: [150, 96, 64], shallow: [70, 120, 120], deep: [40, 80, 90], shore: [176, 150, 104], tree: [86, 110, 52], road: [214, 190, 146], house: [196, 166, 124], ruin: [140, 116, 90], steep: [0.7, 0.5] },
  alpineSummer: { lo: [76, 112, 52], hi: [112, 126, 78], rock: [128, 126, 122], shallow: [70, 150, 160], deep: [30, 90, 110], shore: [150, 144, 120], tree: [26, 52, 30], road: [176, 156, 112], house: [150, 108, 78], ruin: [96, 84, 76], steep: [0.72, 0.52], snowLine: 62 },
  islands: { lo: [82, 118, 58], hi: [120, 128, 82], rock: [140, 136, 122], shallow: [62, 160, 168], deep: [18, 52, 96], shore: [222, 206, 158], tree: [30, 70, 34], road: [176, 156, 112], house: [226, 220, 206], ruin: [120, 112, 104], sea: true },
};
// The battlefield as N x N colours ([r, g, b], row by row from -z, column by column from -x): ground by height and
// slope, hill-shaded from the north-west, water, trees (if `trees`), roads, bridges, jetties, cable car lines, houses.
export function buildBackground(map, N, trees = true) {
  const MAP_SIZE = map.size, px = new Array(N * N), k = MAP_SIZE / N, half = MAP_SIZE / 2;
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
      if (n && P.steep) c = mix(c, P.rock, Math.max(0, Math.min(1, (P.steep[0] - n[1]) / (P.steep[0] - P.steep[1]))));   // cliffs and crags bare (snow and sand don't lie on them): steep [where it starts, where it's all rock] in normal y
      if (P.snowLine && h > P.snowLine && (!n || n[1] > 0.6)) c = mix(c, [236, 240, 246], Math.min(1, (h - P.snowLine) / 10));   // (summer: snow left on the high peaks)
      if (n) { const sh = Math.max(P.snow ? 0.72 : 0.55, Math.min(P.snow ? 1.08 : 1.25, (P.snow ? 0.96 : 0.9) + (-n[0] * 0.6 - n[2] * 0.6) * (P.snow ? 0.9 : 1.4))); c = c.map((v) => Math.min(255, v * sh | 0)); }   // (softer on snow)
    }
    px[j * N + i] = c;
  }
  const put = (x, z, c) => { const i = Math.floor((x + half) / k), j = Math.floor((z + half) / k); if (i >= 0 && j >= 0 && i < N && j < N) px[j * N + i] = c; };
  if (trees) for (const t of map.trees) { const i = Math.floor((t.x + half) / k), j = Math.floor((t.z + half) / k); if (i >= 0 && j >= 0 && i < N && j < N) px[j * N + i] = mix(px[j * N + i], P.tree, P.snow ? 0.4 : 0.55); }
  for (const r of map.roads) for (let s = 1; s < r.pts.length && !r.path; s++) {   // roads, stamped along each segment
    const [ax, az] = r.pts[s - 1], [bx, bz] = r.pts[s], L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(L / (k * 0.5)));
    const w = r.wide ? Math.max(0, Math.min(r.wide[s - 1], r.wide[s]) - k / 2) : 0, ux = (bz - az) / (L || 1), uz = (ax - bx) / (L || 1);   // (one made wider: across it too)
    for (let q = 0; q <= n; q++) for (let o = -w; o <= w; o += Math.max(k * 0.5, 0.01)) { const x = ax + (bx - ax) * q / n + ux * o, z = az + (bz - az) * q / n + uz * o; if (map.heightAt(x, z) >= WATER_LEVEL - 0.2 || k > ROAD_HALF) put(x, z, P.road); }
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
  for (const rw of map.railways || []) {   // the railway along the front (shared/map.js RAIL): its cut pieces left out
    const P = Math.round(RAIL.piece / RAIL.step);
    for (let s = 1; s < rw.pts.length; s++) {
      if (!map.alive[rw.pieces[Math.floor((s - 1) / P)]]) continue;
      const [ax, , az] = rw.pts[s - 1], [bx, , bz] = rw.pts[s], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / (k * 0.5)));
      for (let q = 0; q <= n; q++) put(ax + (bx - ax) * q / n, az + (bz - az) * q / n, [58, 50, 44]);
    }
  }
  for (const o of map.outcrops || []) for (const b of o.blocks) for (let u = -b.hx; u <= b.hx; u += k * 0.5) for (let v = -b.hz; v <= b.hz; v += k * 0.5) put(b.x + b.c * u - b.s * v, b.z + b.s * u + b.c * v, [122, 120, 112]);
  for (const w of map.walls || []) for (let u = -w.len / 2; u <= w.len / 2; u += k * 0.5) put(w.x + w.c * u, w.z + w.s * u, [104, 100, 90]);
  for (const t of map.trenches || []) for (const r of t.plan) for (let u = r[0]; u <= r[2]; u += k * 0.5) for (let v = r[1]; v <= r[3]; v += k * 0.5) put(t.X(u, v), t.Z(u, v), [66, 50, 36]);
  for (const b of map.buildings) {   // (a turned house: its footprint stepped through in its own frame, shared/frames.js)
    const f = b.fr === undefined ? null : map.frames[b.fr];
    for (let x = b.x0; x <= b.x1; x += k * 0.5) for (let z = b.z0; z <= b.z1; z += k * 0.5) put(f ? toWorldX(f, x, z) : x, f ? toWorldZ(f, x, z) : z, b.cond === 2 ? P.ruin : P.house);
  }
  return px;
}

// ---------------- commands ----------------
// the server's telemetry switch as /api/stats gives it ({ env, on }), in a word
export const telemetryWord = (t) => (!t ? '?' : t.on ? 'on' : t.env ? 'off' : 'off (TELEMETRY=0)');
export const hhmm = (h) => `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.round((h % 1) * 60) % 60).padStart(2, '0')}`;
export const CMDS = ['time', 'weather', 'bots', 'kick', 'mute', 'team', 'squad', 'teams', 'map', 'reset', 'matches', 'end', 'create', 'commander', 'start', 'telemetry', 'playermaps', 'takedown', 'allowmap'];
export const WEATHERS = ['clear', 'overcast', 'rain', 'storm', 'dynamic', 'sandstorm', 'blizzard'];   // (sandstorm / blizzard: storm, by the biome's name)
export const NAMED_HOURS = { dawn: 6, morning: 8.5, noon: 12, afternoon: 15, dusk: 19, evening: 20.5, night: 23, midnight: 0 };
const ALL = 'time · weather · bots · kick · mute · team · squad · teams · map · reset · matches · start · end · create · telemetry · playermaps · takedown · allowmap';
// what a command takes, for the line being typed (`keys`: how this commander's keys read, e.g. the terminal's Enter / Esc)
export function cmdHint(st, line, keys = { run: '(Enter run · Esc cancel)', tab: '(Tab completes)', confirm: '(asks y/n)' }) {
  const [c] = line.trim().split(/\s+/);
  if (c === 'time') return `06:30 · 21.5 · dawn noon dusk night   ${keys.run}`;
  if (c === 'weather') return ['clear', 'overcast', 'rain', 'storm', 'dynamic'].map((w) => { const n = presetWord(w, st.map?.biome); return n === w ? w : `${w} (${n})`; }).join(' · ') + `   ${keys.tab}`;
  if (c === 'kick') return `name or #id   ${keys.tab}`;
  if (c === 'mute') return `name or #id: silence their chat, or let them speak again   ${keys.tab}`;
  if (c === 'teams') return `even the teams out: bots first, then the humans lowest on the scoreboard   ${keys.confirm}`;
  if (c === 'team') return `name or #id [${TEAM_WORDS.join(' | ')}]: to the other side, or the one named   ${keys.tab}`;
  if (c === 'squad') return `name or #id, then ${SQUAD_NAMES.join(' | ')}: another squad of their side   ${keys.tab}`;
  if (c === 'bots') return `difficulty 0-100 or ${BOT_SKILL_NAMES.map(([, n]) => n.toLowerCase()).join(' / ')}   (now ${st.stats?.botDifficulty ?? '?'}%)`;
  if (c === 'map') return 'Base · ' + (st.stats?.baseMaps ?? BASE_MAPS).map((l) => l.name).join(' / ') + (st.stats?.savedMaps?.length ? ` · saved ${st.stats.savedMaps.map((l) => l.key.slice(4)).join(' / ')}` : '') + `   |   seed${st.stats?.seedMax ? ` 1-${st.stats.seedMax}` : ''} or next · ${keys.tab}`;
  if (c === 'reset') return `start this round over on the same map, a saved one read from disk again   ${keys.confirm}`;
  if (c === 'matches') return 'list the server’s matches';
  if (c === 'telemetry') return `on | off: the devices' performance telemetry, server-wide (now ${telemetryWord(st.stats?.telemetry)}; kept across restarts)   ${keys.tab}`;
  if (c === 'playermaps') return 'the maps players share on this server, by the names takedown takes';
  if (c === 'takedown') return `a shared map's name (playermaps lists them: my-island~3ujxrwhnjw): off the list, matches on it ended   ${keys.confirm}`;
  if (c === 'allowmap') return 'a map taken down: its owner may share it again';
  if (c === 'commander') return `name or #id: the match commander of the match watched (a player-made match; not a bot, not on a touch screen)   ${keys.tab}`;
  if (c === 'start') return 'start the match watched: its match lobby counts down 5 s, then the battle begins';
  if (c === 'end') return `end the match watched: everyone in it goes back to the title   ${keys.confirm}`;
  if (c === 'create') return '[private] [maps map:opus-crossing,18,42] [bots none | fill | 0-31]: a new match (private: its code shows here)';
  return ALL;
}
// what the last word of a line can be completed to
export function completions(st, line) {
  const parts = line.split(' '), last = parts[parts.length - 1].toLowerCase();
  if (parts.length === 1) return CMDS.filter((x) => x.startsWith(last)).map((x) => x + ' ');
  if (parts[0] === 'weather') return WEATHERS.filter((x) => x.startsWith(last));
  if (parts[0] === 'time') return Object.keys(NAMED_HOURS).filter((x) => x.startsWith(last));
  if (parts[0] === 'bots') return BOT_SKILL_NAMES.map(([, n]) => n.toLowerCase()).filter((x) => x.startsWith(last));
  if (parts[0] === 'kick' || parts[0] === 'mute' || parts[0] === 'commander' || ((parts[0] === 'team' || parts[0] === 'squad') && parts.length === 2)) return [...st.roster.values()].filter((p) => parts[0] !== 'mute' || !p.bot).map((p) => p.name).filter((n) => n.toLowerCase().startsWith(last));
  if (parts[0] === 'telemetry') return ['on', 'off'].filter((x) => x.startsWith(last));
  if (parts[0] === 'team') return TEAM_WORDS.filter((x) => x.startsWith(last));
  if (parts[0] === 'squad') return SQUAD_NAMES.map((n) => n.toLowerCase()).filter((x) => x.startsWith(last));
  if (parts[0] === 'map') {
    const levels = [...(st.stats?.baseMaps ?? BASE_MAPS), ...(st.stats?.savedMaps ?? [])];
    const files = (st.stats?.savedMaps ?? []).map((l) => l.key.slice(4)).filter((s) => parseLevelKey(s) === null);   // (a saved map by its file name, unless that name is another level's)
    return [...new Set([...levels.map((l) => l.key), ...files, 'next', ...(st.stats?.levels || []).map(String)])].filter((x) => x.startsWith(last));
  }
  return [];
}
// the line with its last word completed, if only one completion fits; else null (and the choices in `options`)
export function complete(st, line) {
  const options = completions(st, line);
  if (options.length !== 1) return { line: null, options };
  const parts = line.split(' '); parts[parts.length - 1] = options[0];
  return { line: parts.join(' '), options };
}
// a player by #id or name (exact, else the only one it starts): the player, a 'which one?' message, or null
export function findPlayer(st, arg) {
  if (!arg) return null;
  if (/^#\d+$/.test(arg)) return st.roster.get(Number(arg.slice(1))) || null;
  const all = [...st.roster.values()], a = arg.toLowerCase();
  const hits = all.filter((q) => q.name.toLowerCase() === a);
  const pre = hits.length ? hits : all.filter((q) => q.name.toLowerCase().startsWith(a));
  if (pre.length > 1) return `which one? ${pre.map((q) => `${q.name} #${q.id}`).join(', ')}`;
  return pre[0] || null;
}
// A typed line into what to do: { body } to send to /api/admin now, { confirm: { text, body } } to ask y/n first, or
// { say: { text, ok } } to answer at once (a mistake, or `matches`).
export function parseCommand(st, line) {
  const say = (text, ok = false) => ({ say: { text, ok } });
  const [c, ...rest] = line.trim().split(/\s+/), arg = rest.join(' ');
  if (c === 'time') {
    const a = arg.toLowerCase(), m = /^(\d{1,2})(?::(\d{2}))?$/.exec(a);
    const h = a in NAMED_HOURS ? NAMED_HOURS[a] : m ? Number(m[1]) + (m[2] ? Number(m[2]) / 60 : 0) : Number(a);
    if (!a || !Number.isFinite(h) || h < 0 || h >= 24) return say('time: 06:30, 21.5 or dawn / noon / dusk / night');
    return { body: { cmd: 'time', hour: h } };
  }
  if (c === 'weather') {
    if (!WEATHERS.includes(arg.toLowerCase())) return say(`weather: ${WEATHERS.join(' | ')}`);
    return { body: { cmd: 'weather', mode: arg.toLowerCase() } };
  }
  if (c === 'bots') {   // a percentage, or a name (the middle of its band)
    const a = arg.toLowerCase(), named = BOT_SKILL_NAMES.findIndex(([, n]) => n.toLowerCase() === a);
    const v = named >= 0 ? Math.round(((named ? BOT_SKILL_NAMES[named - 1][0] : 0) + Math.min(100, BOT_SKILL_NAMES[named][0])) / 2) : Number(a.replace('%', ''));
    if (!a || !Number.isFinite(v) || v < 0 || v > 100) return say(cmdHint(st, 'bots'));
    return { body: { cmd: 'bots', difficulty: v } };
  }
  if (c === 'commander') {   // (server/commands.js handover: the admin's sets it at once)
    const p = findPlayer(st, arg.trim());
    if (typeof p === 'string') return say(`commander: ${p}`);
    if (!p) return say('commander: no such player');
    return { body: { cmd: 'handover', id: p.id } };
  }
  if (c === 'kick' || c === 'mute' || c === 'team') {
    let who = arg, team;
    if (c === 'team') { const m = TEAM_WORD_RE.exec(arg); if (m) { team = teamOfWord(m[1]); who = arg.slice(0, m.index); } }
    const p = findPlayer(st, who.trim());
    if (typeof p === 'string') return say(`${c}: ${p}`);
    if (!p) return say(`${c}: no such player`);
    return { body: c === 'team' ? { cmd: 'team', id: p.id, ...(team === undefined ? {} : { team }) } : { cmd: c, id: p.id } };
  }
  if (c === 'squad') {   // (a name may have spaces in it: the squad is the last word)
    const m = /^(.*\S)\s+(\S+)$/.exec(arg.trim()), squad = m ? SQUAD_NAMES.findIndex((n) => n.toLowerCase() === m[2].toLowerCase()) : -1;
    if (squad < 0) return say(cmdHint(st, 'squad'));
    const p = findPlayer(st, m[1]);
    if (typeof p === 'string') return say(`squad: ${p}`);
    if (!p) return say('squad: no such player');
    return { body: { cmd: 'squad', id: p.id, squad } };
  }
  if (c === 'teams') return { confirm: { text: 'Even the teams out now? Bots move first, then the humans lowest on the scoreboard', body: { cmd: 'teams' } } };
  if (c === 'map') {
    const bare = (st.stats?.savedMaps ?? []).find((l) => l.key === `map:${arg.trim().toLowerCase()}`)?.key;   // a saved map by its file name alone
    const level = arg.toLowerCase() === 'next' ? 'next' : parseLevelKey(arg) ?? bare ?? null;
    if (level === null) return say(cmdHint(st, 'map'));
    const label = level === 'next' ? 'the next map in the rotation' : levelLabel(level);
    return { confirm: { text: `End the round now and go to ${label}?`, body: { cmd: 'map', level } } };
  }
  if (c === 'reset') return { confirm: { text: `Restart the round now on ${st.map ? levelLabel(st.map.level) : 'this map'}? Tickets, flags and destruction reset`, body: { cmd: 'reset' } } };
  if (c === 'matches') {
    const ms = st.stats?.matches ?? [];
    return say(ms.map((m) => `#${m.id} ${m.name} ${m.humans}+${m.bots}/${m.maxPlayers}${m.public ? '' : ` code ${m.code}`}`).join(' · ') || 'no stats yet', true);
  }
  if (c === 'start') return { body: { cmd: 'start' } };
  if (c === 'playermaps') return { body: { cmd: 'playermaps' } };   // (players' own maps: server/own-maps.js)
  if (c === 'takedown' || c === 'allowmap') {
    const key = `map:${arg.trim().toLowerCase().replace(/^map:/, '')}`;
    if (!isOwnMap(key)) return say(cmdHint(st, c));
    const body = { cmd: c, key };
    return c === 'allowmap' ? { body } : { confirm: { text: `Take down ${levelLabel(key)}, and end the matches others play on it?`, body } };
  }
  if (c === 'telemetry') {
    const a = arg.toLowerCase();
    if (!a) return { body: { cmd: 'telemetry' } };
    if (a !== 'on' && a !== 'off') return say('telemetry: on | off');
    return { body: { cmd: 'telemetry', on: a === 'on' } };
  }
  if (c === 'end') {
    const m = st.match;
    if (!m) return say('end: no match watched');
    return { confirm: { text: `End match #${m.id} ${m.name} now? Everyone in it goes back to the title`, body: { cmd: 'end' } } };
  }
  if (c === 'create') {
    const words = rest.map((x) => x.toLowerCase()), rules = { public: !words.includes('private') };
    const mi = words.indexOf('maps'), bi = words.indexOf('bots');
    if (mi >= 0 && words[mi + 1]) rules.maps = words[mi + 1].split(',').filter(Boolean).map((k) => (/^\d+$/.test(k) ? Number(k) : k));
    if (bi >= 0 && words[bi + 1]) rules.bots = /^\d+$/.test(words[bi + 1]) ? Number(words[bi + 1]) : words[bi + 1];
    return { body: { cmd: 'create', rules } };
  }
  return say(`unknown command "${c}" — ${ALL}`);
}
// the body sent to /api/admin: the command, for the match watched
export const commandBody = (st, body) => ({ ...body, ...(st.match ? { match: st.match.id } : {}) });
