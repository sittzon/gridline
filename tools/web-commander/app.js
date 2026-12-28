// The web commander (served by server/admin-web.js on ADMIN_PORT): what the terminal commander shows and does, as a
// page. It signs in with the admin secret (a cookie from then on), watches the battle as a passive viewer over the
// port's own socket, polls /api/stats and sends commands to /api/admin, parsed as the terminal's are
// (tools/commander-core.js, served here as /wc/core.js).
import { newState, helloMessage, pingMessage, stepMatch, watchMatch, readMessage, phaseText, hhmm, cmdHint, complete, completions, parseCommand, commandBody, VEHICLE_NAMES, telemetryWord } from './core.js';
import { Reader, SnapshotBaselines, ackMessage, mapReady, mapPath, S } from '../shared/protocol.js';
import { CLASS_NAMES, botSkillName, TEAM_NAMES, FACTIONS } from '../shared/constants.js';
import { levelLabel } from '../shared/levels.js';
import { skyWord, biome } from '../shared/biomes.js';
import { MapView } from './map.js';
import { normalCode, seedOf } from '../shared/profile-code.js';
import { publicKey } from '../fieldkit/core/ed25519.js';

const $ = (id) => document.getElementById(id);
const st = newState({ matchArg: new URLSearchParams(location.search).get('match') });
const POST = { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Gridline-Web': '1' } };

// ---------------- signing in ----------------
async function signedIn() { return (await fetch('/api/stats', { cache: 'no-store' }).catch(() => null))?.status !== 401; }
function showLogin(text = '') { $('app').hidden = true; $('login').hidden = false; $('loginMsg').textContent = text; $('token').focus(); }
$('login').addEventListener('submit', async (e) => {
  e.preventDefault();
  const r = await fetch('/login', { ...POST, body: JSON.stringify({ token: $('token').value }) }).catch(() => null);
  const j = await r?.json().catch(() => null);
  if (!r?.ok) return showLogin(j?.error || 'the server did not answer');
  $('token').value = ''; start();
});
$('logout').addEventListener('click', async () => { await fetch('/logout', POST).catch(() => {}); location.reload(); });

// ---------------- the viewer connection ----------------
let ws = null;
function connect() {
  st.conn = 'connecting';
  ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
  ws.binaryType = 'arraybuffer';
  const sock = ws, baselines = new SnapshotBaselines();
  ws.onopen = () => {
    ws.send(helloMessage(st));
    ws.pinger = setInterval(() => { try { ws.send(pingMessage(performance.now())); } catch { /* closing */ } }, 2000);
  };
  ws.onmessage = (e) => {
    st.bytes += e.data.byteLength;
    try {
      let data = e.data;
      const type = new Uint8Array(data)[0];
      if (type === S.WELCOME) baselines.clear();
      if (type === S.SNAPSHOT || type === S.DELTA) {
        const x = baselines.expand(data);
        ws.send(ackMessage(x ? x.tick : 0));
        if (!x) return;
        data = x.full;
      }
      readMessage(st, new Reader(data), { takeMap: (offer) => takeMap(sock, offer) });
      if (type === S.ROSTER) dirty.roster = true;
    } catch (err) { console.warn('commander: a bad frame', err); }
  };
  ws.onclose = async () => {
    clearInterval(ws.pinger);
    if (ws.switching) return connect();
    if (!(await signedIn())) return showLogin('signed out');
    st.conn = 'offline — retrying'; setTimeout(connect, 2000);
  };
}
async function takeMap(sock, { hash }) {
  try {
    if (st.mapFile?.hash !== hash) {
      st.conn = 'loading the map';
      const res = await fetch(mapPath(hash));
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const bytes = new Uint8Array(await res.arrayBuffer());
      if (sock !== ws) return;
      st.mapFile = { hash, bytes };
    }
    if (sock === ws && sock.readyState === 1) sock.send(mapReady(hash));
  } catch { if (sock === ws) sock.close(); }
}
function switchTo(id) {
  if (id === null || id === (st.match?.id ?? st.matchId)) return;
  watchMatch(st, id); pollStats(); dirty.roster = true;
  if (ws) { ws.switching = true; ws.close(); }
}
async function pollStats() {
  try {
    const r = await fetch(`/api/stats${st.matchId !== null ? `?match=${st.matchId}` : ''}`, { cache: 'no-store' });
    if (r.status === 401) return showLogin('signed out');
    st.stats = await r.json();
  } catch { st.stats = null; }
  dirty.side = true;
}

// ---------------- commands ----------------
let msgTimer = 0;
function say(text, ok) {
  const m = $('msg'); m.textContent = text; m.className = 'msg ' + (ok ? 'good' : 'bad');
  clearTimeout(msgTimer); msgTimer = setTimeout(() => { m.textContent = ''; }, 8000);
}
let pending = null;   // a command waiting for yes / no
function ask(confirm) { pending = confirm; $('confirmText').textContent = confirm.text.replace(/\??$/, '?'); $('confirm').hidden = false; $('yes').focus(); }
function answer(yes) {
  const c = pending; pending = null; $('confirm').hidden = true;
  if (!c) return;
  if (yes) send(c.body); else say('cancelled', false);
  $('cmd').focus();
}
$('yes').addEventListener('click', () => answer(true));
$('no').addEventListener('click', () => answer(false));
function run(line) {
  if (!line.trim()) return;
  const r = parseCommand(st, line);
  if (r.say) return say(r.say.text, r.say.ok);
  if (r.confirm) return ask(r.confirm);
  return send(r.body);
}
async function send(body) {
  try {
    const r = await fetch('/api/admin', { ...POST, body: JSON.stringify(commandBody(st, body)) });
    if (r.status === 401) return showLogin('signed out');
    const j = await r.json().catch(() => ({ ok: false, error: `HTTP ${r.status}` }));
    say(j.ok ? j.msg : j.error, j.ok);
    pollStats();
    if (tab.now === 'maps') loadMaps();
    return j;
  } catch (e) { say(`server unreachable: ${e.message}`, false); }
}
const history = []; let hi = -1;
const cmd = $('cmd'), KEYS = { run: '(Enter runs · Esc clears)', tab: '(Tab completes)', confirm: '(asks first)' };
const showHint = () => { $('hint').textContent = phone.matches && !cmd.value.trim() ? '' : cmdHint(st, cmd.value, phone.matches ? PHONE_KEYS : KEYS); showChips(); };   // (a phone's empty line: the chips say it)
const PHONE_KEYS = { run: '', tab: '', confirm: '(asks first)' };
function submit() {
  const line = cmd.value.trim(); cmd.value = ''; showHint();
  if (phone.matches) cmd.blur();   // (the keyboard down again, so the answer shows)
  if (line) { history.unshift(line); history.length = Math.min(history.length, 50); hi = -1; run(line); }
}
$('runCmd').addEventListener('click', submit);
// the command line's completions as buttons (a phone has no Tab): a command's name, then its arguments
let chipsKey = '';
function showChips() {
  const C = $('chips');
  if (!phone.matches) { if (chipsKey) { C.replaceChildren(); chipsKey = ''; } return; }
  const opts = completions(st, cmd.value).slice(0, 60), key = cmd.value + '|' + opts.join('|');
  if (key === chipsKey) return;
  chipsKey = key;
  C.replaceChildren(...opts.map((o) => {
    const b = h('button', null, o.trim());
    b.type = 'button';
    b.addEventListener('click', () => {
      const parts = cmd.value.split(' '); parts[parts.length - 1] = o;
      cmd.value = parts.join(' '); showHint();
    });
    return b;
  }));
  C.scrollLeft = 0;
}
cmd.addEventListener('input', showHint);
cmd.addEventListener('focus', showHint);
cmd.addEventListener('keydown', (e) => {
  if (e.key === 'Tab') {
    e.preventDefault();
    const { line, options } = complete(st, cmd.value);
    if (line !== null) cmd.value = line; else if (options.length > 1) $('hint').textContent = options.join('  ');
  } else if (e.key === 'Enter') { e.preventDefault(); submit(); }
  else if (e.key === 'Escape') { cmd.value = ''; cmd.blur(); showHint(); }
  else if (e.key === 'ArrowUp' && history.length) { e.preventDefault(); hi = Math.min(history.length - 1, hi + 1); cmd.value = history[hi]; showHint(); }
  else if (e.key === 'ArrowDown') { e.preventDefault(); hi = Math.max(-1, hi - 1); cmd.value = hi < 0 ? '' : history[hi]; showHint(); }
});
document.addEventListener('keydown', (e) => {
  if (pending) { if (e.key === 'y' || e.key === 'Y') { e.preventDefault(); answer(true); } else if (e.key === 'n' || e.key === 'N' || e.key === 'Escape') { e.preventDefault(); answer(false); } return; }
  if (e.target === cmd || e.target.closest?.('input, textarea, select') || e.metaKey || e.ctrlKey || e.altKey || $('app').hidden) return;   // (typing in the profiles' search box too)
  if (e.key === ':' || e.key === 'Enter') { e.preventDefault(); cmd.focus(); }
  else if (e.key === 'n') toggle('names');
  else if (e.key === 'f') toggle('trees');
  else if (e.key === '0') view.fit();
  else if (e.key === 'h') showTab(tab.now === 'history' ? 'battle' : 'history');
  else if (e.key === 'p') showTab(tab.now === 'profiles' ? 'battle' : 'profiles');
  else if (e.key === 'm') showTab(tab.now === 'maps' ? 'battle' : 'maps');
  else if (e.key === 'ArrowUp') { e.preventDefault(); switchTo(stepMatch(st, -1)); }
  else if (e.key === 'ArrowDown') { e.preventDefault(); switchTo(stepMatch(st, 1)); }
});

// ---------------- the panels (a phone shows one at a time: map, battle, players, history, profiles, player maps) ----------------
const phone = matchMedia('(max-width: 760px), (max-height: 500px)');
const PANEL = 'gl.webCommander.panel';
function showPanel(name) {
  $('app').dataset.panel = name;
  for (const b of document.querySelectorAll('.mnav button')) b.classList.toggle('on', b.dataset.panel === name);
  const over = OVERLAYS.includes(name) ? name : 'battle';   // (the map pane's view: the battle, or a tab over it)
  if (over !== tab.now) showTab(over);
  sessionStorage.setItem(PANEL, name);
  if (name === 'map') view.resize();
}
for (const b of document.querySelectorAll('.mnav button')) b.addEventListener('click', () => showPanel(b.dataset.panel));
phone.addEventListener('change', () => { if (!phone.matches) { showPanel(tab.now === 'battle' ? 'map' : tab.now); closeCard(); } showHint(); });
if (phone.matches) cmd.placeholder = 'a command, or tap one below';

// ---------------- the map ----------------
let selected = null;   // a roster row opened (its actions shown), by player id
const view = new MapView($('map'), { onPick: (hit) => {
  if (phone.matches) return hit ? openCard(hit) : closeCard();   // (a phone: the card over the map)
  if (hit?.kind === 'player') select(hit.p.id);
} });
const PREFS = 'gl.webCommander';
const prefs = (() => { try { return JSON.parse(localStorage.getItem(PREFS)) || {}; } catch { return {}; } })();
view.names = prefs.names ?? true; view.trees = prefs.trees ?? true;
function toggle(k) {
  view[k] = !view[k];
  localStorage.setItem(PREFS, JSON.stringify({ names: view.names, trees: view.trees }));
  $(k === 'names' ? 'tNames' : 'tTrees').classList.toggle('on', view[k]);
}
$('tNames').classList.toggle('on', view.names); $('tTrees').classList.toggle('on', view.trees);
$('tNames').addEventListener('click', () => toggle('names'));
$('tTrees').addEventListener('click', () => toggle('trees'));
$('tFit').addEventListener('click', () => view.fit());
function select(id) { selected = selected === id ? null : id; view.selected = selected; dirty.roster = true; }
// a soldier's or vehicle's card over the map, kept up to date while it's open
let card = null;   // { kind: 'player' | 'vehicle', id }
function openCard(hit) {
  card = hit.kind === 'player' ? { kind: 'player', id: hit.p.id } : { kind: 'vehicle', id: hit.v.id };
  view.selected = card.kind === 'player' ? card.id : null; view.selectedVeh = card.kind === 'vehicle' ? card.id : null;
  renderCard();
}
function closeCard() { card = null; view.selected = selected; view.selectedVeh = null; $('card').hidden = true; $('card').dataset.key = ''; }
function renderCard() {
  const C = $('card');
  if (!card) return;
  const close = () => { const b = h('button', 'cClose', '✕'); b.addEventListener('click', closeCard); return b; };
  if (card.kind === 'vehicle') {
    const v = st.vehicles.find((x) => x.id === card.id);
    if (!v) return closeCard();
    const crew = [...st.players.values()].filter((p) => p.veh === v.id).map((p) => st.roster.get(p.id)?.name ?? '#' + p.id);
    const key = JSON.stringify(['v', v.id, v.team, v.alive, Math.round(v.hp * 100), v.burning, crew]);
    if (C.dataset.key === key) return;
    C.dataset.key = key;
    C.replaceChildren(close(), h('div', 'cTitle ' + TEAMCLS[v.team ? 1 : 0], `${VEHICLE_NAMES[v.type] || 'vehicle'} · ${TEAM_NAMES[v.team ? 1 : 0]}`),
      line(v.alive ? `${Math.round(v.hp * 100)}%${v.burning ? ' · burning' : ''}` : span('bad', 'wrecked')),
      line(span('dim', 'crew '), crew.length ? crew.join(', ') : span('dim', 'empty')));
  } else {
    const p = st.roster.get(card.id), live = st.players.get(card.id);
    if (!p) return closeCard();
    const muted = st.stats?.muted ?? [];
    const key = JSON.stringify(['p', p.id, st.stats?.tags?.[p.id], p.team, p.name, p.cls, p.kills, p.deaths, p.score, live?.alive, live?.health, live?.veh, muted.includes(p.id), p.bot ? 0 : Math.round(p.ping / 10)]);
    if (C.dataset.key === key) return;
    C.dataset.key = key;
    const veh = live?.alive && live.veh >= 0 ? st.vehicles.find((x) => x.id === live.veh) : null;
    C.replaceChildren(close(), h('div', 'cTitle ' + TEAMCLS[p.team], [p.name, ...tagSpan(p.id)]),
      line(span('dim', `${FACTIONS[p.team].full} · ${(CLASS_NAMES?.[p.cls] || '').toLowerCase()} · ${p.bot ? 'bot' : muted.includes(p.id) ? 'muted' : `${p.ping} ms`}`)),
      line(live?.alive ? `${live.health} hp${veh ? ` · in a ${(VEHICLE_NAMES[veh.type] || 'vehicle').toLowerCase()}` : ''}` : span('dim', 'dead'), span('dim', ` · ${p.kills}/${p.deaths} · ${p.score} pts`)),
      h('div', 'cActs', actions(p)));
  }
  C.hidden = false;
}
// what can be done to a player: the roster's row and the card share these
function actions(p, { onMap = false } = {}) {
  const muted = st.stats?.muted ?? [], team = p.team, ref = `#${p.id}`, other = TEAM_NAMES[team ? 0 : 1], live = st.players.get(p.id);
  const act = (label, c, cls = '') => { const b = h('button', cls, label); b.addEventListener('click', (e) => { e.stopPropagation(); c(); }); return b; };
  return [
    ...(onMap && live?.alive ? [act('Show on map', () => { if (phone.matches) { showPanel('map'); openCard({ kind: 'player', p: live }); } view.centerOn(live.x, live.z, 3); })] : []),
    act(`Move to ${other}`, () => ask({ text: `Move ${p.name} to ${other}`, body: { cmd: 'team', id: p.id, team: team ? 0 : 1 } })),
    ...(p.bot ? [] : [act(muted.includes(p.id) ? 'Unmute' : 'Mute', () => run(`mute ${ref}`)), act('Make commander', () => run(`commander ${ref}`)), act('Kick', () => ask({ text: `Kick ${p.name}`, body: { cmd: 'kick', id: p.id } }), 'danger')]),
  ];
}

// ---------------- the sidebar ----------------
const dirty = { side: true, roster: true };
// an element: h('div', 'cls', 'text' | [children])
function h(tag, cls, kids) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (kids != null) for (const k of [].concat(kids)) e.append(k instanceof Node ? k : document.createTextNode(String(k)));
  return e;
}
const line = (...kids) => h('div', null, kids);
const span = (cls, text) => h('span', cls, text);
const TEAMCLS = ['n', 's'];

function renderMatches(M, ms, key) {
  M.dataset.key = key; M.replaceChildren();
  if (st.match) {
    M.append(line(`match #${st.match.id} ${st.match.name}`, span('dim', st.match.house ? ' · house' : st.match.public ? ' · public' : ' · private '), st.match.code && !st.match.public ? span('y', st.match.code) : ''));
    const here = ms.find((m) => m.id === st.match.id);
    if (here && !here.house) M.append(line(span('dim', 'commander '), here.commander ? span('y', here.commander + ' [CMD]') : span('bad', 'none (offering)')));
  }
  if (ms.length > 1) {
    M.append(h('h2', null, `Matches · ${ms.length}`));
    for (const m of ms) {
      const row = h('div', 'match' + (m.id === st.match?.id ? ' here' : ''), [span('y', `#${m.id}`), span('mn', m.name), span('dim', `${m.humans}+${m.bots}/${m.maxPlayers}`), span('dim', levelLabel(m.level).slice(0, 14)), m.public ? '' : span('y', m.code)]);
      row.title = 'Watch this match (↑ ↓)';
      row.addEventListener('click', () => switchTo(m.id));
      M.append(row);
    }
  }
}

const telemetryButton = h('button', 'link');
function renderSide() {
  const ss = st.stats, e = st.env, map = st.map;
  const k = ss?.strike, strike = k ? ` · strike: ${['Vael', 'Kessar'][k.attacker]} bomb, base ${Math.round(k.integ * 100)}%, bombers ${k.reserve} left, ${k.aloft} up` : '';
  $('where').textContent = map ? `${levelLabel(map.level)} · ${biome(map.biome).name.toLowerCase()}${strike} · ${st.conn}` : st.conn;
  // matches
  const ms = ss?.matches ?? [], M = $('matches'), mKey = JSON.stringify([st.match, ms.map((m) => [m.id, m.name, m.humans, m.bots, m.maxPlayers, m.level, m.public, m.code, m.commander, m.house])]);
  if (M.dataset.key !== mKey) renderMatches(M, ms, mKey);   // (only when changed: a row replaced under the pointer loses its click)
  // battle
  const B = $('battle'); B.replaceChildren();
  const T = Math.max(1, st.tickets[0] + st.tickets[1]), bar = h('div', 'bar', [h('i', 'bn'), h('i', 'bs')]);
  bar.children[0].style.width = `${100 * st.tickets[0] / T}%`; bar.children[1].style.width = `${100 * st.tickets[1] / T}%`;
  B.append(h('div', 'tickets', [span('n', `${TEAM_NAMES[0]} ${st.tickets[0]}`), bar, span('s', `${st.tickets[1]} ${TEAM_NAMES[1]}`)]));
  if (st.vote) B.append(line(span('dim', st.vote.open ? 'vote ' : 'voted '), st.vote.options.map((o) => `${levelLabel(o.level)} ${o.votes}`).join(' · ')));
  if (st.roundsToWin) B.append(line('series ', span('n', st.series[0]), span('dim', ' – '), span('s', st.series[1]), span('dim', ` · first to ${st.roundsToWin}`)));
  B.append(line(span(ss?.match?.paused ? 'y' : '', phaseText(st))));
  if (ss?.nextLevel != null && map && ss.nextLevel !== map.level) B.append(line(span('dim', `next map ${levelLabel(ss.nextLevel)}`)));
  if (map) {
    const F = h('div', 'flags');
    map.flags.forEach((f, i) => {
      const fs = st.flags[i] || { owner: -1, cap: 0 };
      F.append(h('span', 'flag ' + (fs.owner < 0 ? '' : TEAMCLS[fs.owner]), [f.name || 'ABCDEF'[i], Math.abs(fs.cap) > 0.02 && Math.abs(fs.cap) < 0.98 ? h('small', null, ` ${Math.round(Math.abs(fs.cap) * 100)}%`) : '', f.title ? h('small', null, ` ${f.title}`) : '']));
    });
    (st.holds || []).forEach((fs) => F.append(h('span', 'flag ' + (fs.owner < 0 ? '' : TEAMCLS[fs.owner]), ['TRAIN', Math.abs(fs.cap) > 0.02 && Math.abs(fs.cap) < 0.98 ? h('small', null, ` ${Math.round(Math.abs(fs.cap) * 100)}%`) : '', h('small', null, ' armoured train')])));   // (its hold, as a flag's)
    B.append(F);
    B.append(line(`${hhmm(e.time)} · ${skyWord(e.rain, e.cloud, map.biome).toLowerCase()} · wind ${Math.round(e.windSpeed)} m/s`));
  }
  const A = ss?.env;
  if (A && (A.timeTarget !== null || A.weatherLeft > 0 || A.mode !== 'dynamic')) B.append(line(A.timeTarget !== null ? span('y', `→ ${hhmm(A.timeTarget)} in ${Math.ceil(A.timeLeft)} s  `) : '', span('dim', `weather ${A.mode}${A.weatherLeft > 0 ? ` (${Math.ceil(A.weatherLeft)} s)` : ''}`)));
  const alive = [0, 0], inVeh = [0, 0];
  for (const p of st.players.values()) if (p.alive) { alive[p.team]++; if (p.veh >= 0) inVeh[p.team]++; }
  B.append(line('alive ', span('n', alive[0]), span('dim', ` (${inVeh[0]} in vehicles) `), span('s', alive[1]), span('dim', ` (${inVeh[1]} in vehicles)`)));
  // server
  const Sv = $('server'); Sv.replaceChildren();
  if (ss && !ss.error) {
    const up = ss.uptime, load = ss.tickBudgetPct ?? 0;
    if (ss.match?.paused) Sv.append(line(span('y', 'PAUSED'), span('dim', ' · nobody connected (the commander only looks on)')));
    Sv.append(line(`tick ${ss.tick} · ${ss.tickRate ?? '?'} Hz · up ${Math.floor(up / 3600)}h${String(Math.floor(up / 60) % 60).padStart(2, '0')}`));
    Sv.append(line(`sim ${ss.avgTickMs ?? '?'} ms avg · ${ss.maxTickMs ?? '?'} max · `, span(load > 60 ? 'load-hi' : load > 30 ? 'load-mid' : 'load-lo', `${load}%`)));
    Sv.append(line(`out ${ss.outKBs ?? '?'} KB/s · mem ${ss.rssMB} MB (heap ${ss.heapMB})`));
    Sv.append(line(`humans ${ss.humans} · soldiers ${ss.players} · viewers ${ss.viewers} · sockets ${ss.sockets}`));
    if (ss.botDifficulty != null) Sv.append(line(`bot difficulty ${botSkillName(ss.botDifficulty)} · ${ss.botDifficulty}%`));
    const tl = ss.telemetry, tb = telemetryButton;   // (one button kept: the panel is built again every 500 ms, and a new one under the pointer loses its click)
    tb.textContent = tl?.env === false ? telemetryWord(tl) : tl?.on ? 'on · turn off' : 'off · turn on';
    tb.style.color = tl && !tl.on ? 'var(--yellow)' : '';
    tb.disabled = tl?.env === false; tb.onclick = () => send({ cmd: 'telemetry', on: !tl?.on });
    Sv.append(line(`vehicles ${ss.vehicles} · protocol ${ss.protocol}`));
    Sv.append(line('telemetry from devices ', tb));
  } else Sv.append(line(span('dim', ss?.error ?? '/api/stats unavailable')));
  Sv.append(line(span('dim', `this view: ${st.snapRate.toFixed(0)} snap/s · ${st.kbs.toFixed(1)} KB/s`)));
}

// a player's profile tag (the key's first two bytes, as the title shows it: Magnus·a3f9), from /api/stats; none for bots and old clients
function tagSpan(id) { const t = st.stats?.tags?.[id]; return t ? [h('span', 'tag', '·' + t)] : []; }
// the same from a profile key (the history's sessions and players carry theirs): its first two bytes in hex
function pidTag(pid) {
  if (!pid) return [];
  try { const b = atob(pid.slice(0, 4).replace(/-/g, '+').replace(/_/g, '/')); return [h('span', 'tag', '·' + [0, 1].map((i) => b.charCodeAt(i).toString(16).padStart(2, '0')).join(''))]; }
  catch { return []; }
}

function renderRosters() {
  const R = $('rosters'); R.replaceChildren();
  const muted = st.stats?.muted ?? [];
  for (const team of [0, 1]) {
    const list = [...st.roster.values()].filter((p) => p.team === team).sort((a, b) => b.score - a.score);
    R.append(h('h2', null, `${FACTIONS[team].full} · ${list.length}`));
    const t = h('table');
    t.append(h('tr', null, [h('th', null, 'name'), h('th', null, 'class'), h('th', 'num', 'K/D'), h('th', 'num', 'score'), h('th', 'num', 'ping')]));
    for (const p of list) {
      const live = st.players.get(p.id), dead = !live?.alive;
      const tr = h('tr', 'p' + (dead ? ' dead' : '') + (selected === p.id ? ' sel' : ''), [h('td', 'name ' + TEAMCLS[team], [p.name, ...tagSpan(p.id)]), h('td', 'dim', (CLASS_NAMES?.[p.cls] || '').slice(0, 5).toLowerCase()), h('td', 'num', `${p.kills}/${p.deaths}`), h('td', 'num', p.score), h('td', 'num ' + (p.bot ? 'dim' : muted.includes(p.id) ? 'bad' : ''), p.bot ? 'bot' : muted.includes(p.id) ? 'muted' : `${p.ping}ms`)]);
      tr.title = 'Show actions';
      tr.addEventListener('click', () => select(p.id));
      t.append(tr);
      if (selected === p.id) {
        const where = live?.alive ? `at ${Math.round(live.x)}, ${Math.round(live.z)} · ${live.health} hp` : 'dead';
        t.append(h('tr', 'acts', h('td', null, [...actions(p, { onMap: true }), span('dim', ' ' + where)])));
        t.lastChild.firstChild.colSpan = 5;
      }
    }
    R.append(t);
  }
}

// ---------------- the history (server/history.js): who played, when, how long ----------------
const hist = { open: false, days: 30, data: null, at: 0 };
// the map pane's tabs: the battle (the map), or the history, the profiles or the players' maps over it
const OVERLAYS = ['history', 'profiles', 'maps'], tab = { now: 'battle' };
function showTab(name) {
  tab.now = name; hist.open = name === 'history';
  $('history').hidden = name !== 'history'; $('profiles').hidden = name !== 'profiles'; $('maps').hidden = name !== 'maps';
  $('tabBattle').classList.toggle('on', name === 'battle'); $('tabHistory').classList.toggle('on', name === 'history'); $('tabProfiles').classList.toggle('on', name === 'profiles'); $('tabMaps').classList.toggle('on', name === 'maps');
  $('tip').hidden = true;
  if (name === 'history') loadHistory();
  if (name === 'profiles') loadProfiles();
  if (name === 'maps') loadMaps();
  if (phone.matches) { const panel = $('app').dataset.panel; if (name !== 'battle' ? panel !== name : OVERLAYS.includes(panel)) showPanel(name === 'battle' ? 'map' : name); }
}
$('tabBattle').addEventListener('click', () => showTab('battle'));
$('tabHistory').addEventListener('click', () => showTab('history'));
$('tabProfiles').addEventListener('click', () => showTab('profiles'));
$('tabMaps').addEventListener('click', () => showTab('maps'));
for (const b of document.querySelectorAll('.ranges button')) b.addEventListener('click', () => {
  hist.days = Number(b.dataset.days);
  for (const x of document.querySelectorAll('.ranges button')) x.classList.toggle('on', x === b);
  loadHistory();
});
async function loadHistory() {
  try {
    const r = await fetch(`/api/history?days=${hist.days}&tz=${-new Date().getTimezoneOffset()}`, { cache: 'no-store' });
    if (r.status === 401) return showLogin('signed out');
    hist.data = await r.json(); hist.at = Date.now();
  } catch (e) { $('hNote').textContent = `history unavailable: ${e.message}`; return; }
  renderHistory();
}
const dur = (secs) => (secs >= 3600 ? `${Math.floor(secs / 3600)} h ${String(Math.round(secs / 60) % 60).padStart(2, '0')} min` : `${Math.max(1, Math.round(secs / 60))} min`);
const when = (t) => { const d = new Date(t), today = new Date().toDateString() === d.toDateString(); return today ? `today ${d.toTimeString().slice(0, 5)}` : `${d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })} ${d.toTimeString().slice(0, 5)}`; };
// one series of bars: values, a label and tooltip per bar
function bars(el, vals, { tip, axis, highlight = -1 }) {
  el.replaceChildren();
  const max = Math.max(1, ...vals);
  vals.forEach((v, i) => {
    const b = h('div', 'b' + (i === highlight ? ' today' : '')), bar = h('i');
    bar.style.height = `${(100 * v / max).toFixed(1)}%`;
    b.append(bar);
    b.addEventListener('pointermove', show);
    b.addEventListener('pointerdown', show);
    function show(e) { const t = $('tip'), r = $('history').closest('.mapPane').getBoundingClientRect(); t.textContent = tip(i); t.style.left = `${e.clientX - r.left + 12}px`; t.style.top = `${e.clientY - r.top - 28}px`; t.hidden = false; }
    b.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') $('tip').hidden = true; });   // (a finger's stays until the next tap)
    el.append(b);
  });
  const ax = h('div', 'axis', axis.map((a) => span(null, a)));
  el.nextElementSibling?.classList.contains('axis') ? el.nextElementSibling.replaceWith(ax) : el.after(ax);
}
// a row whose title has more to say opens it under itself on a click or tap (a phone has no hover)
function more(table) {
  for (const tr of table.querySelectorAll('tr[title]')) tr.addEventListener('click', () => {
    if (tr.nextElementSibling?.classList.contains('more')) return tr.nextElementSibling.remove();
    const td = h('td', null, h('div', null, tr.title)); td.colSpan = tr.children.length;   // (its text kept in view while the table scrolls sideways)
    tr.after(h('tr', 'more', td));
  });
}
function renderHistory() {
  const d = hist.data; if (!d) return;
  const T = d.totals;
  $('hNote').textContent = d.enabled === false ? 'recording is off on this server (HISTORY=0, or its folder can’t be written)' : `since ${new Date(d.from).toLocaleDateString()} · updated ${new Date(hist.at).toTimeString().slice(0, 5)}`;
  const tile = (k, v, sub = '') => h('div', 'tile', [h('div', 'k', k), h('div', 'v', v), sub ? h('div', 's', sub) : '']);
  $('hTiles').replaceChildren(
    tile('Players', T.players, 'different names'),
    tile('Sessions', T.sessions),
    tile('Rounds', T.rounds ?? 0, 'finished'),
    tile('Play time', `${T.hours} h`),
    tile('A session', `${T.medianMin} min`, `median · mean ${T.meanMin} min`),
    tile('Most at once', T.peak, T.peakAt ? when(T.peakAt) : ''),
    tile('Online now', T.online),
    ...(d.forms?.length ? [tile('Played on', d.forms.map((f) => `${f.key} ${f.players}`).join(' · '), (d.devices || []).slice(0, 3).map((x) => `${x.key} (${x.sessions})`).join(', '))] : []),
  );
  const days = d.byDay, n = days.length;
  $('hDaysBox').hidden = hist.days <= 1;   // (24 h is a single bar: nothing to compare)
  bars($('hDays'), days.map((x) => x.players), {
    highlight: n - 1,
    tip: (i) => { const x = days[i]; return `${new Date(x.day + 'T12:00').toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })} · ${x.players} player${x.players === 1 ? '' : 's'} · ${x.sessions} session${x.sessions === 1 ? '' : 's'} · ${x.hours} h · most at once ${x.peak}`; },
    axis: n > 1 ? [days[0].day.slice(5), days[Math.floor(n / 2)].day.slice(5), 'today'] : ['today'],
  });
  bars($('hHours'), d.byHour, { tip: (i) => `${String(i).padStart(2, '0')}:00–${String((i + 1) % 24).padStart(2, '0')}:00 · ${d.byHour[i]} player-hours`, axis: ['00', '06', '12', '18', '24'] });
  const P = $('hPlayers');
  const devShort = (dev) => (dev ? dev.split(' · ').slice(0, 3).join(' · ') : '');   // (kind, OS, browser: shared/device.js; the whole line on hover)
  P.replaceChildren(h('tr', null, [h('th', null, 'name'), h('th', 'num', 'sessions'), h('th', 'num', 'time'), h('th', 'num', 'K/D'), h('th', 'num', 'W–L'), h('th', null, 'last seen'), h('th', null, 'device')]));
  for (const p of d.players.slice(0, 40)) {
    const tr = h('tr', null, [h('td', 'name', [p.name, ...pidTag(p.pid)]), h('td', 'num', p.sessions), h('td', 'num', dur(p.secs)), h('td', 'num', `${p.kills}/${p.deaths}`), h('td', 'num', `${p.wins ?? 0}–${p.losses ?? 0}`), h('td', p.live ? 'live' : 'dim', p.live ? 'playing now' : when(p.last)), h('td', 'dim', devShort(p.device) + (p.devices?.length > 1 ? ` +${p.devices.length - 1}` : ''))]);
    tr.title = [p.rounds ? `${p.rounds} round${p.rounds === 1 ? '' : 's'}: ${p.wins} won, ${p.losses} lost${p.draws ? `, ${p.draws} drawn` : ''}, ${p.rounds - p.wins - p.losses - p.draws} left or unfinished` : '', ...(p.devices || [])].filter(Boolean).join('\n');
    P.append(tr);
  }
  if (!d.players.length) P.append(h('tr', null, h('td', 'dim', 'nobody yet')));
  const R = $('hRecent');
  R.replaceChildren(h('tr', null, [h('th', null, 'from'), h('th', null, 'name'), h('th', 'num', 'played'), h('th', null, 'map'), h('th', 'num', 'K/D'), h('th', 'num', 'score'), h('th', null, 'ended'), h('th', null, 'device')]));
  for (const s of d.recent) {
    const tr = h('tr', null, [h('td', 'dim', when(s.start)), h('td', 'name', [s.name, ...pidTag(s.pid)]), h('td', 'num', dur(s.play ?? s.secs)), h('td', 'dim', s.level ? levelLabel(s.level).toLowerCase().replace(/^\d+ · /, '') : ''), h('td', 'num', `${s.kills ?? 0}/${s.deaths ?? 0}`), h('td', 'num', s.score ?? 0), h('td', s.live ? 'live' : 'dim', s.live ? 'playing' : s.why || ''), h('td', 'dim', devShort(s.device))]);
    tr.title = `${s.name}${s.device ? ` · ${s.device}` : ''} · ${s.matchName}${s.house ? '' : ' (player-made)'} · ${new Date(s.start).toLocaleString()} – ${s.live ? 'now' : new Date(s.end).toLocaleTimeString()}${s.away > 60 ? ` · ${dur(s.away)} of it away (dropped, came back)` : ''}`
      + (s.rounds || []).map((r) => `\n  ${r.level ? levelLabel(r.level).replace(/^\d+ · /, '') : ''} · ${TEAM_NAMES[r.team] ?? ''} · ${r.result} · ${r.kills}/${r.deaths} · ${r.score} pts · ${r.played != null ? `played ${dur(r.played)} of ${dur(r.secs)}` : dur(r.secs)}`).join('');
    R.append(tr);
  }
  if (!d.recent.length) R.append(h('tr', null, h('td', 'dim', 'no sessions in this range')));
  // the rounds by map (level balance): rounds won on tickets by side, and the same at an even and an odd bot count
  const M = $('hMaps'), pct = (w, n) => (n ? `${Math.round(100 * w / n)}%` : '–');
  M.replaceChildren(h('tr', null, [h('th', null, 'map'), h('th', 'num', 'rounds'), h('th', 'num', TEAM_NAMES[0]), h('th', 'num', TEAM_NAMES[1]), h('th', 'num', 'length'), h('th', 'num', 'margin'), h('th', 'num', 'humans'), h('th', 'num', 'even bots'), h('th', 'num', 'odd bots')]));
  for (const m of d.maps || []) {
    const par = (t) => (t.rounds ? `${pct(t.wins[0], t.rounds)} of ${t.rounds}` : '–');
    const tr = h('tr', null, [h('td', 'name', m.name || (m.level ? levelLabel(m.level) : '?')), h('td', 'num', m.rounds), h('td', 'num', pct(m.wins[0], m.rounds)), h('td', 'num', pct(m.wins[1], m.rounds)), h('td', 'num', m.rounds ? `${m.meanMin} min` : '–'), h('td', 'num', m.rounds ? `${m.margin}%` : '–'), h('td', 'num', m.rounds ? `${m.humanShare}%` : '–'), h('td', 'num dim', par(m.even)), h('td', 'num dim', par(m.odd))]);
    tr.title = `${m.level} · ${m.rounds} won on tickets${m.other ? `, ${m.other} more ended by the admin or unfinished` : ''} · last ${when(m.last)} · margin: the winner's tickets left at the end, of the start · bot columns: ${TEAM_NAMES[0]}'s share at that bot count`;
    M.append(tr);
  }
  if (!(d.maps || []).length) M.append(h('tr', null, h('td', 'dim', 'no rounds in this range')));
  for (const t of [P, R, M]) more(t);
}
setInterval(() => { if (hist.open && !$('app').hidden) loadHistory(); }, 30000);
$('history').addEventListener('pointerdown', () => { $('tip').hidden = true; }, true);   // (before a bar's own shows it again)
$('history').addEventListener('scroll', () => { $('tip').hidden = true; }, { passive: true });

// ---------------- the profiles (server/profiles.js): every player this server keeps a record of ----------------
const prof = { data: null, at: 0, sort: 'status', desc: false, open: new Set(), only: null };   // only: a key found by its code (the list narrowed to it)
// A player's code (shared/profile-code.js) -> their profile key, as their device makes it: the code stays in this page
// (never sent, never kept); the server is asked only where that key's record is now (moved on by New code).
const b64u = (b) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
$('pCodeForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const note = $('pCodeNote'), code = normalCode($('pCode').value);
  if (!code) { note.textContent = 'not a profile code: four groups like K7QM-2XPA-9RTV-HC (a typo is caught by its last character)'; note.className = 'bad'; return; }
  $('pCode').value = '';
  const pid = b64u(publicKey(seedOf(code)));
  let where;
  try {
    const r = await fetch(`/api/players?pid=${encodeURIComponent(pid)}`, { cache: 'no-store' });
    if (r.status === 401) return showLogin('signed out');
    if (!r.ok) throw new Error(`${r.status}`);
    where = await r.json();
  }
  catch (err) { note.textContent = `couldn't ask the server: ${err.message}`; note.className = 'bad'; return; }
  const tag = (k) => pidTag(k)[0]?.textContent.slice(1) ?? '';
  if (!where.known) { note.textContent = `no player here with that code (its tag would be ·${tag(pid)}): they haven't played on this server under it, or their record was pruned`; note.className = 'bad'; prof.only = null; return renderProfiles(); }
  prof.only = where.now; prof.open.add(where.now);
  note.textContent = where.moved ? `that code was replaced by a newer one (New code): the record moved to ·${tag(where.now)}, shown below` : `found ·${tag(pid)}, shown below`;
  note.className = 'good';
  $('pFind').value = ''; $('pOnline').checked = false;
  await loadProfiles();
});
const CLASS_LOW = (i) => (CLASS_NAMES?.[i] || '').toLowerCase();
async function loadProfiles() {
  try {
    const r = await fetch('/api/players', { cache: 'no-store' });
    if (r.status === 401) return showLogin('signed out');
    if (!r.ok) throw new Error(`${r.status}`);
    prof.data = await r.json(); prof.at = Date.now();
  } catch (e) { $('pNote').textContent = `profiles unavailable: ${e.message}`; return; }
  renderProfiles();
}
const ratio = (a, b) => (b ? (a / b).toFixed(2) : a ? '∞' : '–');
const pctOf = (a, n) => (n ? `${Math.round(100 * a / n)}%` : '–');
const mainClass = (p) => { const c = p.classSecs || [], t = c.reduce((a, b) => a + b, 0); if (!t) return ''; const i = c.indexOf(Math.max(...c)); return CLASS_LOW(i); };
const perHour = (p) => (p.secs > 60 ? Math.round(p.score / (p.secs / 3600)) : 0);
const statusOf = (p) => (p.on ? (p.on.playing ? `playing · ${p.on.match}${p.on.team != null ? ` · ${TEAM_NAMES[p.on.team]}` : ''}` : `on the title · ${p.on.match}`) : p.last ? when(p.last) : '');
// the columns: header, sort value (bigger first, but for names), cell
const PCOLS = [
  ['player', (p) => (p.name || '').toLowerCase(), (p) => h('td', 'name', [p.name, span('tag', '·' + p.tag)]), true],
  ['level', (p) => p.standing?.xp ?? -1, (p) => h('td', 'num', p.standing ? `${p.standing.level}` : '–')],
  ['rank', (p) => p.standing?.xp ?? -1, (p) => h('td', 'dim', p.standing?.rank ?? '')],
  ['status', (p) => (p.on ? (p.on.playing ? 3e15 : 2e15) : 0) + (p.last || 0), (p) => h('td', p.on?.playing ? 'live' : p.on ? 'y' : 'dim', statusOf(p))],
  ['played', (p) => p.secs || 0, (p) => h('td', 'num', p.secs ? dur(p.secs) : '–')],
  ['sessions', (p) => p.sessions || 0, (p) => h('td', 'num', p.sessions ?? 0)],
  ['rounds', (p) => p.rounds || 0, (p) => h('td', 'num', p.rounds ?? 0)],
  ['W–L', (p) => (p.wins || 0) - (p.losses || 0), (p) => h('td', 'num', p.rounds ? `${p.wins}–${p.losses}` : '–')],
  ['win %', (p) => (p.wins + p.losses ? p.wins / (p.wins + p.losses) : -1), (p) => h('td', 'num', pctOf(p.wins || 0, (p.wins || 0) + (p.losses || 0)))],
  ['K/D', (p) => (p.deaths ? p.kills / p.deaths : p.kills || 0), (p) => h('td', 'num', p.kills != null ? `${p.kills}/${p.deaths}` : '–')],
  ['ratio', (p) => (p.deaths ? p.kills / p.deaths : p.kills || 0), (p) => h('td', 'num dim', p.kills != null ? ratio(p.kills, p.deaths) : '–')],
  ['score', (p) => p.score || 0, (p) => h('td', 'num', p.score ?? 0)],
  ['score/h', perHour, (p) => h('td', 'num', perHour(p) || '–')],
  ['medals', (p) => p.medals || 0, (p) => h('td', 'num', p.medals ?? 0)],
  ['class', (p) => mainClass(p), (p) => h('td', 'dim', mainClass(p))],
  ['device', (p) => p.form || '', (p) => h('td', 'dim', p.device ? p.device.split(' · ').slice(0, 3).join(' · ') : '')],
  ['first seen', (p) => -(p.first || 0), (p) => h('td', 'dim', p.first ? new Date(p.first).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: '2-digit' }) : '')],
];
// what a row opens: everything else the record holds
function profileMore(p) {
  const L = [];
  L.push(`profile key ${p.pid}`);
  if (p.on) L.push(`${p.on.playing ? 'playing' : 'on the title'} in ${p.on.match}${p.on.house ? '' : ' (player-made)'}${p.on.playing ? ` as #${p.on.id} ${p.on.name}` : ''}${p.on.muted ? ' · muted' : ''}${p.on.hidden ? ' · appears offline to friends' : ''}`);
  if (p.fresh) { L.push('no finished session here yet: no record'); return L.join('\n'); }
  if (p.standing) L.push(`level ${p.standing.level} ${p.standing.rank} · ${p.standing.xp} XP (${Math.round(p.standing.into * 100)}% to level ${p.standing.level + 1})`);
  L.push(`first ${new Date(p.first).toLocaleString()} · last ${new Date(p.last).toLocaleString()}`);
  if (p.names?.length) L.push(`also called ${p.names.join(', ')}`);
  L.push(`${p.rounds} round${p.rounds === 1 ? '' : 's'}: ${p.wins} won, ${p.losses} lost${p.draws ? `, ${p.draws} drawn` : ''}${p.left ? `, ${p.left} left or unfinished` : ''}`);
  const cs = p.classSecs || [], ct = cs.reduce((a, b) => a + b, 0);
  if (ct) L.push('as ' + cs.map((v, i) => `${CLASS_LOW(i)} ${pctOf(v, ct)}`).join(' · '));
  const b = p.best || {};
  L.push(`best round ${b.score || 0} pts · ${b.kills || 0} kills${b.streak ? ` · ${b.streak} kills in one life` : ''}${b.longest ? ` · longest kill ${Math.round(b.longest)} m` : ''}`);
  const c = p.counts || {}, cn = Object.entries(c).filter(([, v]) => v).map(([k, v]) => `${k} ${v}`);
  if (cn.length) L.push(cn.join(' · '));
  const maps = Object.entries(p.levels || {}).sort((a, b) => b[1] - a[1]).slice(0, 6);
  if (maps.length) L.push('maps ' + maps.map(([k, n]) => `${levelLabel(k).replace(/^\d+ · /, '')} ${n}`).join(' · '));
  if (p.friends || p.blocked) L.push(`${p.friends} friend${p.friends === 1 ? '' : 's'} named${p.blocked ? ` · ${p.blocked} blocked` : ''}`);
  if (p.device) L.push(`${p.device}${p.form ? ` (${p.form})` : ''}`);
  return L.join('\n');
}
function renderProfiles() {
  const d = prof.data; if (!d) return;
  const all = d.players, onNow = all.filter((p) => p.on), week = Date.now() - 7 * 86400000;
  $('pNote').textContent = d.enabled === false ? 'records are off on this server (PROFILES=0, or its folder can’t be written): only those on now are listed' : `updated ${new Date(prof.at).toTimeString().slice(0, 5)}`;
  const tile = (k, v, sub = '') => h('div', 'tile', [h('div', 'k', k), h('div', 'v', v), sub ? h('div', 's', sub) : '']);
  const secs = all.reduce((a, p) => a + (p.secs || 0), 0);
  $('pTiles').replaceChildren(
    tile('Profiles', all.length),
    tile('On now', onNow.length, `${onNow.filter((p) => p.on.playing).length} playing`),
    tile('Played this week', all.filter((p) => p.last > week || p.on).length),
    tile('Play time', `${Math.round(secs / 360) / 10} h`, 'all of them'),
    tile('Rounds', all.reduce((a, p) => a + (p.rounds || 0), 0), 'player-rounds'),
  );
  const q = $('pFind').value.trim().toLowerCase().replace(/^.*·/, (m) => m);   // (Magnus·a3f9 finds by both)
  const [qn, qt] = q.includes('·') ? q.split('·') : [q, ''];
  const rows = prof.only ? all.filter((p) => p.pid === prof.only) : all.filter((p) => (!$('pOnline').checked || p.on) && (!q || (qt ? (p.name || '').toLowerCase().includes(qn) && p.tag.startsWith(qt) : (p.name || '').toLowerCase().includes(q) || p.tag.startsWith(q) || (p.names || []).some((n) => n.toLowerCase().includes(q)))));
  const col = PCOLS.find((c) => c[0] === prof.sort) ?? PCOLS[3], key = col[1], up = col[3] ? !prof.desc : prof.desc;   // (names A-Z first; numbers biggest first)
  rows.sort((a, b) => { const x = key(a), y = key(b); return (x < y ? 1 : x > y ? -1 : 0) * (up ? -1 : 1) || (b.last || 0) - (a.last || 0); });
  const T = $('pTable');
  T.replaceChildren(h('tr', null, PCOLS.map(([name, , cell]) => {
    const th = h('th', (['player', 'rank', 'status', 'class', 'device', 'first seen'].includes(name) ? '' : 'num') + (prof.sort === name ? ' sorted' : ''), name + (prof.sort === name ? (prof.desc ? ' ▴' : ' ▾') : ''));
    th.addEventListener('click', () => { if (prof.sort === name) prof.desc = !prof.desc; else { prof.sort = name; prof.desc = false; } renderProfiles(); });
    return th;
  })));
  for (const p of rows) {
    const tr = h('tr', 'pr' + (p.on?.playing ? ' playing' : ''), PCOLS.map((c) => c[2](p)));
    tr.addEventListener('click', () => { prof.open.has(p.pid) ? prof.open.delete(p.pid) : prof.open.add(p.pid); renderProfiles(); });
    T.append(tr);
    if (prof.open.has(p.pid)) { const td = h('td', null, h('div', null, profileMore(p))); td.colSpan = PCOLS.length; T.append(h('tr', 'more', td)); }
  }
  if (!rows.length) T.append(h('tr', null, h('td', 'dim', all.length ? 'nobody matches' : 'nobody yet')));
  if (prof.only) { const b = h('button', 'link', 'show everyone'); b.addEventListener('click', () => { prof.only = null; $('pCodeNote').textContent = ''; renderProfiles(); }); T.append(h('tr', null, h('td', null, b))); }
}
$('pFind').addEventListener('input', () => { prof.only = null; renderProfiles(); });
$('pOnline').addEventListener('change', renderProfiles);
setInterval(() => { if (tab.now === 'profiles' && !$('app').hidden && document.visibilityState === 'visible') loadProfiles(); }, 15000);

// ---------------- players' own maps (server/own-maps.js): what's shared, by whom, and taking one down ----------------
const pmaps = { data: null };
async function loadMaps() {
  try {
    const r = await fetch('/api/player-maps', { cache: 'no-store' });
    if (r.status === 401) return showLogin('signed out');
    if (!r.ok) throw new Error(`${r.status}`);
    pmaps.data = await r.json();
  } catch (e) { $('mNote').textContent = `maps unavailable: ${e.message}`; return; }
  renderMaps();
}
// a private match on it, watched here: gone by itself once it has stood empty a while
async function lookAt(m) {
  const j = await send({ cmd: 'create', rules: { public: false, maps: [m.key], bots: 'none' } });
  if (!j?.ok) return;
  await pollStats(); switchTo(j.id); showTab('battle');
}
function mapActions(m) {
  const b = (text, fn, title = '') => { const x = h('button', 'link', text); x.title = title; x.addEventListener('click', fn); return x; }, who = `${m.by}${m.tag ? `·${m.tag}` : ''}`;
  const sure = (text, body) => () => ask({ text, body });
  return [
    b('look at it', () => lookAt(m), 'a private match on it, without bots, shown on the map here'),
    m.down ? b('allow it again', () => send({ cmd: 'allowmap', key: m.key }), 'its owner may share it again') : m.shared ? b('take down', sure(`Take down ${m.name} by ${who}, and end the matches others play on it`, { cmd: 'takedown', key: m.key })) : '',
    m.stopped ? b('let them share', () => send({ cmd: 'sharing', key: m.key, on: true })) : b('stop them sharing', sure(`Stop ${who} sharing maps, and end the matches others play on them`, { cmd: 'sharing', key: m.key, on: false })),
    b('delete', sure(`Delete ${m.name} by ${who} from the server for good`, { cmd: 'deletemap', key: m.key })),
  ].filter(Boolean);
}
function renderMaps() {
  const d = pmaps.data; if (!d) return;
  const q = $('mFind').value.trim().toLowerCase(), shared = d.maps.filter((m) => m.shared).length;
  $('mNote').textContent = d.enabled ? `${d.maps.length} of ${d.all} places used · ${shared} shared` : 'this server keeps no players’ maps';
  const rows = d.maps.filter((m) => (!$('mShared').checked || m.shared) && (!q || `${m.name} ${m.by}·${m.tag}`.toLowerCase().includes(q)));
  const state = (m) => (m.stopped ? h('td', 'bad', 'stopped') : m.down ? h('td', 'bad', `taken down ${when(m.down)}`) : m.shared ? h('td', 'live', `shared ${when(m.shared)}`) : h('td', 'dim', 'private'));
  $('mTable').replaceChildren(h('tr', null, ['map', 'by', 'state', 'matches', 'land', 'saved'].map((t) => h('th', t === 'matches' ? 'num' : '', t))),
    ...rows.flatMap((m) => { const acts = h('td', 'acts', h('div', null, mapActions(m))); acts.colSpan = 6; return [h('tr', null, [h('td', 'name', m.name), h('td', 'name', [m.by, m.tag ? span('tag', '·' + m.tag) : '']), state(m), h('td', 'num', m.matches || '–'), h('td', 'dim', m.biome ? `${biome(m.biome).name.toLowerCase()} · ${m.size} m · ${m.flags} flags` : ''), h('td', 'dim', when(m.time))]), h('tr', 'under', acts)]; }));
  if (!rows.length) $('mTable').append(h('tr', null, h('td', 'dim', d.maps.length ? 'no map matches' : 'none yet')));
}
$('mFind').addEventListener('input', renderMaps);
$('mShared').addEventListener('change', renderMaps);
setInterval(() => { if (tab.now === 'maps' && !$('app').hidden && document.visibilityState === 'visible') loadMaps(); }, 15000);

// ---------------- the frame ----------------
function frame() {
  view.draw(st);
  const tip = $('tip');
  if (tab.now === 'battle' && view.hover && view.pointer && view.pointerType === 'mouse') { tip.textContent = view.tipFor(st, view.hover); tip.style.left = `${view.pointer[0] + 14}px`; tip.style.top = `${view.pointer[1] + 10}px`; tip.hidden = false; }
  else if (tab.now === 'battle') tip.hidden = true;
  $('mapStatus').textContent = st.map ? '' : st.conn;
  requestAnimationFrame(frame);
}
let started = false;
// which server this is, by the branch it was built from (main is prod, qa is qa), so the two tabs aren't mixed up
async function showEnv() {
  const b = await fetch('/api/build', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const name = b?.branch === 'main' ? 'prod' : b?.branch || '';
  if (!name) return;
  const el = $('env');
  el.textContent = name.toUpperCase(); el.className = `env ${name === 'prod' ? 'prod' : name === 'qa' ? 'qa' : 'other'}`;
  el.title = b?.short ? `${b.branch} @ ${b.short}` : ''; el.hidden = false;
  document.title = `${name.toUpperCase()} · Gridline Commander`;
}
// #vp in the address: what Safari says about the screen, for layout trouble on a phone
// (or a tap on the environment label: the home-screen app has no address bar)
function viewportReadout() {
  if (location.hash !== '#vp' || $('vp')) return;
  const probe = (v) => { const d = h('div'); d.style.cssText = `position:fixed;top:0;height:${v};width:0;visibility:hidden;box-sizing:content-box`; document.body.append(d); const r = Math.round(d.getBoundingClientRect().height); d.remove(); return r; };
  const out = document.body.appendChild(h('div')); out.id = 'vp';
  const show = () => {
    const m = $('app').getBoundingClientRect();
    out.textContent = [`inner ${innerWidth}×${innerHeight}  screen ${screen.width}×${screen.height}`,
      `visual ${Math.round(visualViewport?.height)} @${Math.round(visualViewport?.offsetTop)}  scrollY ${scrollY}`,
      `svh ${probe('100svh')}  dvh ${probe('100dvh')}  lvh ${probe('100lvh')}`,
      `safe top ${probe('env(safe-area-inset-top)')}  bottom ${probe('env(safe-area-inset-bottom)')}`,
      `main top ${Math.round(m.top)} h ${Math.round(m.height)}  ${matchMedia('(display-mode: standalone)').matches ? 'standalone' : 'browser'}`].join('\n');
  };
  show(); setInterval(show, 1000);
}
async function start() {
  if (!(await signedIn())) return showLogin();
  $('login').hidden = true; $('app').hidden = false;
  if (started) return;
  started = true;
  if (phone.matches) showPanel(sessionStorage.getItem(PANEL) || 'map');
  view.resize();
  connect(); pollStats(); showEnv(); viewportReadout();
  $('env').addEventListener('click', () => { if ($('vp')) return location.reload(); location.hash = 'vp'; viewportReadout(); });
  setInterval(() => { st.snapRate = st.snaps / 2; st.snaps = 0; st.kbs = st.bytes / 1024 / 2; st.bytes = 0; pollStats(); }, 2000);
  let rosterKey = '';   // (the rosters are built again only when what they show changed: a row replaced under the pointer loses its click)
  setInterval(() => {
    renderSide();
    const muted = st.stats?.muted ?? [], key = JSON.stringify([selected, muted, st.stats?.tags, [...st.roster.values()].map((p) => [p.id, p.team, p.name, p.cls, p.kills, p.deaths, p.score, p.bot ? 0 : Math.round(p.ping / 10), st.players.get(p.id)?.alive ?? 0]), selected != null && st.players.get(selected) ? [Math.round(st.players.get(selected).x / 5), Math.round(st.players.get(selected).z / 5), st.players.get(selected).health] : 0]);
    if (dirty.roster || key !== rosterKey) { renderRosters(); dirty.roster = false; rosterKey = key; }
    renderCard(); showChips();
  }, 500);
  showHint();
  requestAnimationFrame(frame);
}
start();
