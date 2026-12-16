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
import { CLASS_NAMES, botSkillName, TEAM_NAMES } from '../shared/constants.js';
import { levelLabel } from '../shared/levels.js';
import { skyWord, biome } from '../shared/biomes.js';
import { Reader, SnapshotBaselines, ackMessage, mapReady, mapPath, S } from '../shared/protocol.js';
import { readAdminToken } from '../server/admin-token.js';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { newState, helloMessage, pingMessage, stepMatch, watchMatch, readMessage, phaseText, VEHICLE_LETTERS, mix, buildBackground, hhmm, cmdHint, complete, parseCommand, commandBody, telemetryWord } from './commander-core.js';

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
const st = Object.assign(newState({ matchArg: MATCH_ARG }), {   // (tools/commander-core.js)
  bg: null, bgKey: '', names: true, trees: true, showMap: false,   // (view settings: as last left, from .commander.json)
  cmd: null, msg: null, confirm: null,   // command line being typed; last result { text, ok, until }; confirm: { text, body } waiting for y/n
});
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
    ws.send(helloMessage(st));
    ws.pinger = setInterval(() => { try { ws.send(pingMessage(performance.now())); } catch { /* closing */ } }, 2000);
  };
  const baselines = new SnapshotBaselines(), sock = ws;
  ws.onmessage = (e) => {
    st.bytes += e.data.byteLength;
    try {
      let data = e.data;
      const type = new Uint8Array(data)[0];
      if (type === S.WELCOME) { baselines.clear(); st.bgKey = ''; }
      if (type === S.SNAPSHOT || type === S.DELTA) {   // deltas rebuild into full snapshots (protocol.js)
        const x = baselines.expand(data);
        ws.send(ackMessage(x ? x.tick : 0));
        if (!x) return;
        data = x.full;
      }
      readMessage(st, new Reader(data), { takeMap: (offer) => takeMap(sock, offer) });
    } catch { /* skip a bad frame */ }
  };
  ws.onclose = () => { clearInterval(ws.pinger); if (ws.switching) return connect(); st.conn = 'offline — retrying'; setTimeout(connect, 2000); };
  ws.onerror = () => {};
}
// watch another match: ↑ ↓ step through them by id
function switchMatch(dir) {
  const id = stepMatch(st, dir);
  if (id === null) return say('only one match is running', false);
  watchMatch(st, id);
  pollStats();
  if (ws) { ws.switching = true; ws.close(); }
}
// the map the server built (S.MAP): fetched, kept for the round, confirmed; then it streams
async function takeMap(sock, { hash }) {
  try {
    if (st.mapFile?.hash !== hash) {
      st.conn = 'loading the map';
      const res = await fetch(`http://${HOST}${mapPath(hash)}`, { signal: AbortSignal.timeout(30000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const bytes = new Uint8Array(await res.arrayBuffer());
      if (sock !== ws) return;
      st.mapFile = { hash, bytes };
    }
    if (sock === ws && sock.readyState === 1) sock.send(mapReady(hash));
  } catch {
    if (sock === ws) sock.close();   // reconnects, and is told again which map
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
  if (st.history) {   // h: the play history in place of the map and sidebar
    for (const l of historyLines(Math.min(cols - 2, 110), rows - 2)) lines.push(' ' + l);
    return footer(lines, cols, rows);
  }
  if (!st.showMap) {   // map view off: the sidebar alone, wider
    for (const l of sidebar(Math.max(side, Math.min(cols - 2, 72)), rows - 2)) lines.push(' ' + l);
    return footer(lines, cols, rows);
  }
  const key = `${st.map.level}:${N}:${st.trees}`;
  if (st.bgKey !== key) { st.bg = buildBackground(st.map, N, st.trees); st.bgKey = key; }
  // overlay glyphs on the cell grid: [ch, colour, bold]
  const MAP_SIZE = st.map.size, cell = new Map(), half = MAP_SIZE / 2, k = MAP_SIZE / N;
  const at = (x, z) => { const i = Math.floor((x + half) / k), j = Math.floor((z + half) / k / 2); return i >= 0 && j >= 0 && i < N && j < mapRows ? j * N + i : -1; };
  const mark = (x, z, ch, c, bold = false, pri = 0) => { const id = at(x, z); if (id < 0) return; const o = cell.get(id); if (!o || o[3] <= pri) cell.set(id, [ch, c, bold, pri]); };
  for (const h of st.map.hqs || []) { mark(h.x - k, h.z, 'H', DIM, true, 1); mark(h.x + k, h.z, 'Q', DIM, true, 1); }
  st.map.flags.forEach((f, i) => { const s = st.flags[i] || { owner: -1, cap: 0 }; mark(f.x, f.z, f.name || 'ABCDE'[i], s.owner < 0 ? NEUTRAL : TEAM[s.owner], true, 5); });
  for (const pr of st.projs) mark(pr.x, pr.z, '·', YELLOW, false, 2);
  for (const v of st.vehicles) {
    const ch = VEHICLE_LETTERS[v.type] || '?';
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
  if (st.confirm) lines.push(fg(YELLOW) + '\x1b[1m ' + st.confirm.text + ' (y/n)\x1b[22m' + '\x1b[0m');
  else if (st.cmd !== null) lines.push(fg(YELLOW) + ' › ' + fg(TEXT) + st.cmd + '\x1b[7m \x1b[27m' + fg(DIM) + '   ' + cmdHint(st, st.cmd) + '\x1b[0m');
  else {   // keys first (they matter most), then the legend if there's room
    const keys = st.history ? [['h', 'back'], ['1 7 3 9', '24 h / 7 / 30 / 90 days'], ['q', 'quit']] : [[':', 'cmd (Tab completes)'], ['↑ ↓', 'match'], ...(st.showMap ? [['n', 'names'], ['f', 'trees']] : []), ['v', 'map view'], ['h', 'history'], ['q', 'quit']];
    const plain = ' ' + keys.map(([a, b]) => `${a} ${b}`).join('  '), legend = !st.showMap || st.history ? '' : '   ● soldier ✦ firing T J H vehicles × wreck';
    lines.push(' ' + keys.map(([a, b]) => fg(YELLOW) + a + fg(DIM) + ' ' + b).join('  ') + fg(DIM) + (plain.length + legend.length <= cols ? legend : '') + '\x1b[0m');
  }
  paint(lines, rows);
}
function sidebar(w, maxRows) {
  const L = [], add = (s = '') => L.push(s + '\x1b[0m'), hdr = (s) => add(fg(YELLOW) + '\x1b[1m' + s + '\x1b[22m');
  const ss = st.stats, e = st.env;
  hdr(`GRIDLINE COMMANDER`);
  add(fg(DIM) + `${levelLabel(st.map.level)} · ${biome(st.map.biome).name.toLowerCase()}${ss?.mode === 'strike' ? ' · strike' : ''} · ${st.conn}`);
  if (ss?.strike) { const k = ss.strike; add(fg(TEXT) + `strike: ${['vael', 'kessar'][k.attacker]} bomb · base ${Math.round(k.integ * 100)}% · bombers ${k.reserve} left, ${k.aloft} up`); }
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
  add(fg(NORTH) + `${TEAM_NAMES[0]} ${String(st.tickets[0]).padStart(3)} ` + bgc(NORTH) + ' '.repeat(nb) + bgc(SOUTH) + ' '.repeat(bw - nb) + '\x1b[49m' + fg(SOUTH) + ` ${st.tickets[1]} ${TEAM_NAMES[1]}`);
  if (st.vote) add(fg(DIM) + (st.vote.open ? 'vote ' : 'voted ') + st.vote.options.map((o) => fg(TEXT) + levelLabel(o.level).slice(0, 14) + fg(YELLOW) + ` ${o.votes}`).join(fg(DIM) + ' · '));
  if (st.roundsToWin) add(fg(TEXT) + 'series ' + fg(NORTH) + st.series[0] + fg(DIM) + ' – ' + fg(SOUTH) + st.series[1] + fg(DIM) + ` · first to ${st.roundsToWin}`);
  add(fg(st.stats?.match?.paused ? YELLOW : TEXT) + phaseText(st));
  if (ss?.nextLevel != null && ss.nextLevel !== st.map.level) add(fg(DIM) + `next map ${levelLabel(ss.nextLevel)}`);
  add([...st.map.flags.map((f, i) => [f.name || 'ABCDE'[i], st.flags[i]]), ...(st.holds || []).map((h) => ['TRAIN', h])].map(([name, s = { owner: -1, cap: 0 }]) => fg(s.owner < 0 ? NEUTRAL : TEAM[s.owner]) + '\x1b[1m' + name + '\x1b[22m' + (Math.abs(s.cap) > 0.02 && Math.abs(s.cap) < 0.98 ? fg(DIM) + `${Math.round(Math.abs(s.cap) * 100)}%` : '')).join(fg(DIM) + ' · '));   // (the armoured train's hold after the flags)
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
    add(fg(TEXT) + `vehicles ${ss.vehicles} · protocol ${ss.protocol} · telemetry ` + (ss.telemetry && !ss.telemetry.on ? fg(YELLOW) : '') + telemetryWord(ss.telemetry));
  } else add(fg(DIM) + '/api/stats unavailable (localhost + secret)');
  add(fg(DIM) + `this view: ${st.snapRate.toFixed(0)} snap/s · ${st.kbs.toFixed(1)} KB/s`);
  add();
  const per = Math.max(2, Math.floor((maxRows - L.length) / 2) - 3);   // roster rows that fit, per team
  for (const team of [0, 1]) {
    const list = [...st.roster.values()].filter((p) => p.team === team).sort((a, b) => b.score - a.score);
    hdr(`${TEAM_NAMES[team]} · ${list.length}`);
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

// ---------------- h: the play history (server/history.js) ----------------
async function pollHistory() {
  const h = st.history; if (!h) return;
  try {
    const r = await fetch(`http://${HOST}/api/history?days=${h.days}&tz=${-new Date().getTimezoneOffset()}`, { headers: adminHeaders(), redirect: 'error', signal: AbortSignal.timeout(3000) });
    h.data = r.ok ? await r.json() : { error: r.status === 404 ? 'refused: localhost only, with the admin secret' : `HTTP ${r.status}` };
  } catch (e) { h.data = { error: e.message }; }
  frame();
}
setInterval(() => { if (st.history) pollHistory(); }, 30000);
const dur = (secs) => (secs >= 3600 ? `${Math.floor(secs / 3600)}h${String(Math.round(secs / 60) % 60).padStart(2, '0')}` : `${Math.max(1, Math.round(secs / 60))}m`);
const when = (t) => { const d = new Date(t); return `${d.toDateString() === new Date().toDateString() ? 'today ' : d.toISOString().slice(5, 10) + ' '}${d.toTimeString().slice(0, 5)}`; };
function historyLines(w, maxRows) {
  const L = [], add = (s = '') => L.push(s + '\x1b[0m'), hdr = (s) => add(fg(YELLOW) + '\x1b[1m' + s + '\x1b[22m');
  const h = st.history, d = h.data;
  hdr(`WHO PLAYED · last ${h.days === 1 ? '24 hours' : `${h.days} days`}`);
  if (!d) { add(fg(DIM) + 'loading…'); return L; }
  if (d.error) { add(fg(RED) + d.error); return L; }
  if (d.enabled === false) add(fg(YELLOW) + 'recording is off on this server (HISTORY=0, or its folder can’t be written)');
  const T = d.totals;
  add(fg(TEXT) + `players ${T.players} · sessions ${T.sessions} · rounds ${T.rounds ?? 0} · play time ${T.hours} h · a session ${T.medianMin} min (median) · most at once ${T.peak}${T.peakAt ? fg(DIM) + ` (${when(T.peakAt)})` : ''}` + fg(TEXT) + ` · online ${T.online}`);
  // what they play on (server/history.js forms / devices: shared/device.js)
  if (d.forms?.length) add(fg(DIM) + 'played on  ' + fg(TEXT) + d.forms.map((f) => `${f.key} ${f.players}p ${f.hours} h`).join(' · ') + fg(DIM) + (d.devices?.length ? `   ${d.devices.slice(0, 4).map((x) => `${x.key} (${x.sessions})`).join(', ')}` : ''));
  add();
  // day by day, newest last, as bars of players
  const days = d.byDay.slice(-Math.max(3, Math.min(d.byDay.length, Math.floor((maxRows - 6) / 2.4)))), maxP = Math.max(1, ...days.map((x) => x.players)), bw = Math.max(10, w - 44);
  hdr('DAY        PLAYERS' + ' '.repeat(Math.max(1, bw - 7)) + '  SESSIONS  HOURS  PEAK');
  for (const x of days) {
    const n = Math.round(bw * x.players / maxP);
    add(fg(DIM) + x.day.slice(5) + '  ' + fg(TEXT) + String(x.players).padStart(3) + ' ' + fg([143, 169, 196]) + '█'.repeat(n) + ' '.repeat(bw - n) + fg(TEXT) + String(x.sessions).padStart(9) + String(x.hours).padStart(7) + String(x.peak).padStart(6));
  }
  add();
  // hours of day: one row of block heights
  const blocks = ' ▁▂▃▄▅▆▇█', maxH = Math.max(0.001, ...d.byHour);
  add(fg(TEXT) + 'hour of day  ' + fg([143, 169, 196]) + d.byHour.map((v) => blocks[Math.round(8 * v / maxH)].repeat(2)).join(''));
  add(fg(DIM) + '             ' + '00          06          12          18        23');
  add();
  // the rounds by map: who wins them (rounds won on tickets; admin-ended and unfinished ones apart), and the same
  // at an even and an odd bot count (at an odd one team 0 has a bot more)
  const maps = (d.maps || []).slice(0, Math.max(0, Math.min(5, Math.floor((maxRows - L.length - 8) / 3))));
  if (maps.length) {
    const pct = (w, n) => (n ? `${Math.round(100 * w / n)}%` : '–');
    hdr(`MAPS                     ROUNDS  ${pad(TEAM_NAMES[0].toUpperCase(), 7)}${pad(TEAM_NAMES[1].toUpperCase(), 7)}LENGTH  MARGIN  EVEN BOTS  ODD BOTS`);
    for (const m of maps) {
      const side = (t) => (t.rounds ? `${pct(t.wins[0], t.rounds)} of ${t.rounds}` : '–'), n = m.rounds;
      add(fg(TEXT) + pad(m.name || (m.level ? levelLabel(m.level) : '?'), 24) + `${n}${m.other ? `+${m.other}` : ''}`.padStart(7) + '  ' + fg([143, 169, 196]) + pad(pct(m.wins[0], n), 7) + fg([214, 150, 90]) + pad(pct(m.wins[1], n), 7) + fg(TEXT) + (n ? `${m.meanMin}m` : '–').padStart(6) + (n ? `${m.margin}%` : '–').padStart(8) + fg(DIM) + '  ' + pad(side(m.even), 11) + side(m.odd));
    }
    add(fg(DIM) + `rounds won on tickets by side (+n ended by the admin or unfinished) · margin: the winner's tickets left · bots: ${TEAM_NAMES[0]}'s share`);
    add();
  }
  const left = Math.max(2, maxRows - L.length - 3), nP = Math.min(d.players.length, Math.ceil(left / 2)), nR = Math.max(0, left - nP - 2);
  const devShort = (dev) => (dev ? dev.split(' · ').slice(0, 3).join(' · ') : '');   // (kind, OS, browser: shared/device.js)
  hdr('PLAYERS          SESSIONS     TIME    K/D      W-L      LAST SEEN     DEVICE');
  for (const p of d.players.slice(0, nP)) add(fg(TEXT) + pad(p.name, 16) + String(p.sessions).padStart(9) + dur(p.secs).padStart(9) + `${p.kills}/${p.deaths}`.padStart(9) + `${p.wins ?? 0}-${p.losses ?? 0}`.padStart(9) + '   ' + (p.live ? fg([140, 200, 120]) + pad('playing now', 14) : fg(DIM) + pad(when(p.last), 14)) + fg(DIM) + devShort(p.device) + (p.devices?.length > 1 ? ` +${p.devices.length - 1}` : ''));
  if (!d.players.length) add(fg(DIM) + 'nobody yet');
  if (nR > 0) {
    add();
    hdr('LATEST SESSIONS');
    for (const s of d.recent.slice(0, nR)) add(fg(DIM) + when(s.start).padEnd(12) + fg(TEXT) + pad(s.name, 14) + dur(s.play ?? s.secs).padStart(6) + fg(DIM) + '  ' + pad(s.level ? levelLabel(s.level).toLowerCase() : '', 22) + fg(TEXT) + `${s.kills ?? 0}/${s.deaths ?? 0}`.padStart(7) + fg(DIM) + (s.rounds ? ` ${s.rounds.map((r) => ({ win: 'W', loss: 'L', draw: 'D' })[r.result] || '·').join('')}`.padEnd(6) : '      ') + fg(s.live ? [140, 200, 120] : DIM) + '  ' + pad(s.live ? 'playing' : s.why || '', 12) + fg(DIM) + devShort(s.device));
  }
  return L;
}

// ---------------- commands (parsed in tools/commander-core.js) ----------------
function typeKey(c) {
  if (c === '\x1b') st.cmd = null;                                   // Esc
  else if (c === '\r' || c === '\n') { const line = st.cmd.trim(); st.cmd = null; if (line) runCommand(line); }
  else if (c === '\x7f' || c === '\b') st.cmd = st.cmd.slice(0, -1);
  else if (c === '\t') {
    const { line, options } = complete(st, st.cmd);
    if (line !== null) st.cmd = line;
    else if (options.length > 1) say(options.join('  '), true);
  } else if (c.length === 1 && c >= ' ') st.cmd += c;
  else if (c.length > 1 && !c.startsWith('\x1b')) st.cmd += c.replace(/[\x00-\x1f]/g, '');   // pasted text
  frame();
}
function say(text, ok) { st.msg = { text, ok, until: Date.now() + 6000 }; }
function runCommand(line) {
  const r = parseCommand(st, line);
  if (r.say) return say(r.say.text, r.say.ok);
  if (r.confirm) { st.confirm = r.confirm; return; }
  return send(r.body);
}
async function send(body) {
  try {
    const r = await fetch(`http://${HOST}/api/admin`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...adminHeaders() }, redirect: 'error', body: JSON.stringify(commandBody(st, body)), signal: AbortSignal.timeout(body.cmd === 'create' ? 30000 : 2000) });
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
    if (c === 'h') { st.history = st.history ? null : { days: st.historyDays || 30, data: null }; if (st.history) pollHistory(); prevLines = []; out.write('\x1b[2J'); }
    if (st.history && '1739'.includes(c) && c.length === 1) { st.historyDays = st.history.days = { 1: 1, 7: 7, 3: 30, 9: 90 }[c]; pollHistory(); }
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
