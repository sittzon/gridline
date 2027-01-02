// The editor's page, over the game's own page: the game's client draws the map this editor's server sends it; this
// flies the camera, turns gestures into operations and asks the server to carry them out.
import { View } from './view.js';
import { spline } from './spline.js';
import { strokeOn, pins } from './brush.js';
import { asTrench, isTrench, jettyAt, pieceRect } from './shore.js';
import { LINK, endNear, inTrench, layTrenches, meet } from '/shared/trenches.js';
import { frameAbout, toWorldX, toWorldZ } from '/shared/frames.js';
import { towerLay } from '/shared/map.js';
import { passPath, dropFault, dropLine, dropPoint } from '/shared/flyover.js';
import { PASS } from '/shared/constants.js';
import { graphicsPanel } from '../graphics.js';

const { PI, sin, cos, abs, hypot, atan2, round } = Math;
const TYPES = [[0, 'Tank', 3.3, 1.75], [1, 'Jeep', 2.2, 1], [2, 'Helicopter', 4.4, 1.3], [4, 'Boat', 4, 1.3], [5, 'IFV', 3.05, 1.6], [6, 'AA gun', 3.3, 1.75], [7, 'Transport', 5.6, 1.4], [8, 'HMG nest', 1.3, 1.3], [9, 'TOW', 1.0, 1.0], [3, 'Cable car', 1.15, 1.1]];
const TYPE = new Map(TYPES.map(([t, name, long, wide]) => [t, { name, long, wide }]));
const TEAMS = ['Vael', 'Kessar'];   // (the sides' nations: FACTIONS)
const SNAP = 1, FINE = 0.1, TURN = PI / 12;
// the overview's land, low and high (the game's own map image isn't built for a map nobody plays)
const LAND = { countryside: [[74, 92, 58], [150, 150, 124]], alpineWinter: [[196, 202, 206], [236, 240, 244]], desert: [[170, 142, 98], [206, 170, 126]],
  islands: [[112, 120, 74], [160, 156, 124]], alpineSummer: [[70, 98, 52], [172, 172, 160]] };

const el = (tag, props = {}, parent = null, children = []) => {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...children);
  parent?.append(e);
  return e;
};
const svg = (tag, attrs = {}, parent = null) => {
  const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  parent?.append(e);
  return e;
};
const until = (cond) => new Promise((done) => { const t = setInterval(() => { if (cond()) { clearInterval(t); done(); } }, 100); });

// ---------------- the editor's header (a page elsewhere can't send it without a CORS preflight) ----------------
const token = '1';
const LOCAL = self.GL_LOCAL ?? null;   // in a player's own browser (browser.js): the server's part is a worker of this page, and the maps are kept in the browser
if (location.hash) history.replaceState(null, '', location.pathname + location.search);   // (an old link with a key: drop it)

async function call(name, body) {
  if (LOCAL) return LOCAL.call(name, body);
  let r, out;
  try {
    r = await fetch(`/editor/api/${name}`, body === undefined ? { headers: { 'X-Gridline-Editor': token } }
      : { method: 'POST', headers: { 'X-Gridline-Editor': token, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    out = await r.json().catch(() => null);
  } catch { return { ok: false, error: 'the editor’s server isn’t answering: is it still running?' }; }
  if (r.status === 403) return { ok: false, error: 'the editor refused this tab: open it at the address it printed when it started' };
  return out ?? { ok: false, error: `the editor answered ${r.status}` };
}

// ---------------- the page ----------------
const surface = el('div', { id: 'ed-view' }, document.body);
const marks = svg('svg', { id: 'ed-marks' }, document.body);
// The panel: a rail of tabs down its left edge, one drawer of tools open beside it (each tab a colour from a
// survey map's legend), the map's name and state above. What's picked has a card of its own on the right.
const ICON = {   // 24 x 24 line pictograms
  map: 'M3 6.5 9 4l6 2.5L21 4v13.5L15 20l-6-2.5L3 20Z M9 4v13.5 M15 6.5V20',
  battle: 'M6 21V3.5 M6 4h11l-2.5 4L17 12H6',
  buildings: 'M3 11.5 12 4l9 7.5 M5.5 10v10h13V10 M10 20v-5.5h4V20',
  ground: 'M2 19c3.5-6 6.5-10 10-10s6.5 4 10 10 M6.5 19c1.8-3 3.6-5 5.5-5s3.7 2 5.5 5 M10.5 19c.5-1 1-1.5 1.5-1.5s1 .5 1.5 1.5',
  roads: 'M8 21c1-6 2.5-12 3.2-18 M16 21c-1-6-2.5-12-3.2-18 M12 19.5v-2.5 M12 13.5v-2 M12 8v-1.5',
  nature: 'M12 2.5 17.5 11h-3.5l4.5 7h-13l4.5-7H6.5Z M12 18v3.5',
  graphics: 'M4 7h9 M17 7h3 M15 5v4 M4 12h3 M11 12h9 M9 10v4 M4 17h10 M18 17h2 M16 15v4',
  keys: 'M3 7h18v11H3Z M6.5 10.5h1 M10 10.5h1 M13.5 10.5h1 M17 10.5h1 M8 14.5h8',
  exit: 'M10 4H5v16h5 M14 8l4 4-4 4 M18 12H9',
  undo: 'M9 14 4 9l5-5 M4 9h10.5a5.5 5.5 0 0 1 0 11H11',
  redo: 'M15 14l5-5-5-5 M20 9H9.5a5.5 5.5 0 0 0 0 11H13',
  raise: 'M2 20c5 0 6-7 10-7s5 7 10 7 M12 3.5v6.5 M9 6.5l3-3 3 3',
  lower: 'M2 13c5 0 6 7 10 7s5-7 10-7 M12 3.5V10 M9 7l3 3 3-3',
  smooth: 'M2 15c1.5-3.5 3-3.5 4.5 0s3 3.5 4.5 0 M13 15h9 M16 11l2.5 4-2.5 4',
  flatten: 'M2 19c3 0 4-7 7-7h6c3 0 4 7 7 7 M9 8h6',
  restore: 'M4 12a8 8 0 1 0 2.5-5.8 M4 3.5v5h5',
  noise: 'M2 16l2.5-4 2 3 2.5-6 2 5 2-3 2.5 4 2-2 2.5 3',
  erode: 'M3 20l6-14h3l9 14 M13.5 9.5l1.5 1.5 M15.5 13l1.5 1.5 M17.5 16.5l1.5 1.5',
  ramp: 'M2 19h20 M4 19l16-11 M16 6.5l4 1.5-1.5 4',
  road: 'M5 21c1.5-6 3-12 4-18 M19 21c-1.5-6-3-12-4-18 M12 20v-3 M12 13.5v-2.5 M12 7.5V6',
  street: 'M4 20 7 4h10l3 16Z M5.5 12h13 M8.5 4l-.8 16 M15.5 4l.8 16',
  path: 'M4 20c2-1 3-3 4-5 M10 11.5c1-2 2.5-4 4.5-5 M17 5.5c1-.5 2-.8 3-1',
  place: 'M12 21s-6-6.2-6-11a6 6 0 1 1 12 0c0 4.8-6 11-6 11Z M12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5',
  scatter: 'M5 7h.01 M10 5h.01 M15 8h.01 M19 5h.01 M7 12h.01 M13 13h.01 M18 12h.01 M5 18h.01 M10 17h.01 M16 18h.01',
  erase: 'M15 4l5 5-9.5 9.5H6L3.5 16Z M9 10l5 5 M6 18.5h14',
};
const icon = (name, parent = null) => { const s = svg('svg', { viewBox: '0 0 24 24', class: 'ico', 'aria-hidden': 'true' }, parent); svg('path', { d: ICON[name] }, s); return s; };
const panel = el('div', { id: 'ed-panel', className: 'reg' }, document.body);
const rail = el('nav', { className: 'rail', 'aria-label': 'Tools' }, panel), sheet = el('div', { className: 'sheet' }, panel);
const head = el('header', { className: 'head' }, sheet);
const title = el('h1', { textContent: 'LOADING…' }, head);
const status = el('div', { className: 'status' }, head);
const histRow = el('div', { className: 'hist' }, head);
// the tool that's on, whichever drawer is open: its name (a click, or Esc, ends it), and a mark on its tab
const toolChip = el('button', { id: 'ed-tool', type: 'button', hidden: true, title: 'The tool that’s on: click (or Esc) to end it', onclick() { this.blur(); cancel(); } }, head);
// what has a key says so after its name: "Trees and foliage (T)" (the keys themselves: the keydown listener below)
const MOD = /Mac|iP(hone|ad)/.test(navigator.platform) ? '⌘' : 'Ctrl ';
const KEY_OF = { 'ed-save': `${MOD}S`, 'ed-turn': 'R', 'ed-home': 'H', 'ed-frame': 'F', 'ed-remove': 'Del' };
const keyed = (key) => el('span', { className: 'keyed', textContent: ` (${key})` });
const button = (text, onclick, parent, id = '', cls = '') => {
  const b = el('button', { id, className: cls, textContent: text, type: 'button', onclick(e) { this.blur(); onclick(e); } }, parent);
  if (KEY_OF[id]) b.append(keyed(KEY_OF[id]));
  return b;
};
// a tool with its picture (an icon name, or an image URL that may come later), its name under it
const tile = (text, onclick, parent, id, pic) => {
  const b = el('button', { id, className: 'tile', type: 'button', title: text, onclick(e) { this.blur(); onclick(e); } }, parent);
  const frame = el('span', { className: 'pic' }, b);
  if (typeof pic === 'string' && ICON[pic]) icon(pic, frame);
  else if (pic) Promise.resolve(pic).then((url) => { if (url) el('img', { src: url, alt: '' }, frame); });
  el('span', { className: 'name', textContent: text }, b);
  return b;
};
const drawers = new Map(), tabs = new Map();
const TABS = [['map', 'Map'], ['battle', 'Battle'], ['buildings', 'Buildings'], ['ground', 'Ground'], ['roads', 'Roads'], ['nature', 'Nature']];
function drawer(key, name, hint) {
  const t = el('button', { className: 'tab', type: 'button', title: `${name} (key ${TABS.findIndex(([k]) => k === key) + 1})`, onclick() { this.blur(); openTab(key); } }, rail);
  t.dataset.tab = key; icon(key, t); el('i', { className: 'num', textContent: TABS.findIndex(([k]) => k === key) + 1 }, t); el('span', { textContent: TABS.find(([k]) => k === key)[1] }, t);
  const d = el('section', { className: 'drawer', hidden: true }, sheet);
  d.dataset.tab = key;
  el('h2', { textContent: name }, d);
  if (hint) el('p', { className: 'hint', textContent: hint }, d);
  tabs.set(key, t); drawers.set(key, d);
  return d;
}
function openTab(key) {
  for (const [k, d] of drawers) d.hidden = k !== key;
  for (const [k, t] of tabs) t.classList.toggle('on', k === key);
  panel.dataset.tab = key;
  sessionStorage.setItem('gl.editor.tab', key);
}
const inspect = el('aside', { id: 'ed-inspect', className: 'reg', hidden: true }, document.body);
const note = el('div', { id: 'ed-note', className: 'reg', hidden: true }, document.body);
let noteTimer = 0;
function say(text, bad = false, choices = null) {
  note.replaceChildren(el('span', { textContent: text }));
  for (const [label, fn] of choices || []) button(label, () => { say(''); fn?.(); }, note);
  note.classList.toggle('bad', bad); note.classList.toggle('ask', !!choices); note.hidden = !text;
  clearTimeout(noteTimer);
  if (text && !choices) noteTimer = setTimeout(() => { note.hidden = true; }, 4000);
}

// ---------------- the document, as the server has it ----------------
let S = null, catalog = null, view = null, picked = null, hover = null, drag = null, placing = null, camDrag = null, team = 0, objs = null;
let brush = null, drawing = null, stuck = [], deaths = [], group = [], survey = null, sight = null, band = null, clip = null;
const pointer = { x: innerWidth / 2, y: innerHeight / 2, buttons: 0 };
// touch: one finger is the left button; two orbit (drag) and move in and out (pinch), and drop what the first began
const fingers = new Map();
let pinch = null;
function twoFingers() { const [a, b] = [...fingers.values()]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: hypot(a.x - b.x, a.y - b.y) }; }
function abandon() {
  if (held) { clearInterval(held.timer); held = null; regroundDue = true; }   // (its dabs undrawn: the server's ground again)
  if (drag) { unpreview(); drag = null; wanted = null; say(''); }
  ramp = null; band = null; camDrag = null;
  if (brush) brush.pts = null;
  if (survey?.kind === 'measure' && survey.pts.length) survey.pts.pop();
}
const leafy = (o) => o.kind === 'tree' || o.kind === 'bush' || o.label === 'Fern';
const objIndex = (uid) => objs?.uids.indexOf(uid) ?? -1;
const roadOf = (id) => objs?.roads.find((r) => r.id === id) ?? null;
const has = (p) => !!p && (p.kind === 'drop' ? dropsIn.checked : p.kind === 'road' ? !!roadOf(p.uid) : p.kind === 'object' ? objIndex(p.uid) >= 0 : p.i < S[`${p.kind}s`].length);
const itemOf = (p) => (!has(p) ? null : p.kind === 'drop' ? dropOf(p.i) : p.kind === 'road' ? roadOf(p.uid) : p.kind === 'object' ? objs.info[objIndex(p.uid)] : S[`${p.kind}s`][p.i]);
const groundY = (x, z) => Math.max(0, view.map.heightAt(x, z));
const posOf = (p) => {
  const o = itemOf(p);
  if (p.kind === 'object') { const b = o.b, x = (b[0] + b[3]) / 2, z = (b[2] + b[5]) / 2; return [x, Math.max(b[1], groundY(x, z)), z]; }
  return [o.x, o.y ?? groundY(o.x, o.z), o.z];
};

async function objectsFor(hash) {
  if (objs?.hash === hash) return;
  const out = await call('objects');
  if (out.ok && out.hash === S?.hash) { objs = out; if (picked && !has(picked)) picked = null; refresh(); }
}
function adopt(next, pick = picked) {
  const newSlug = !S || next.slug !== S.slug;
  if (next.checking && S?.rev === next.rev && !S.checking) next = { ...next, wrong: S.wrong, place: S.place, checking: false };   // (the same map: its check holds)
  S = next;
  if (S.checking) checkSoon();
  if (objs?.hash !== S.hash) objectsFor(S.hash);
  if (newSlug) { slugIn.value = S.slug ?? ''; showShare(); }
  picked = pick?.kind === 'object' || pick?.kind === 'road' || has(pick) ? pick : null;   // (an object's list comes after)
  hover = null;
  refresh();
}
// an edit's answer comes before the game's check of the map it made: asked for once the map is on its way
let checkTimer = 0;
function checkSoon() {
  clearTimeout(checkTimer);
  checkTimer = setTimeout(async () => {
    const rev = S?.rev, out = await call('state');
    if (out.ok && S?.rev === rev && out.rev === rev) { S = { ...S, wrong: out.wrong, place: out.place, checking: false }; refresh(); }
  }, 150);
}
// one at a time and each on what the last made
let queue = Promise.resolve();
const serial = (fn) => (queue = queue.then(fn).catch((e) => say(`the editor failed: ${e.message}`, true)));
function edit(make, pick) {
  return serial(async () => {
    const op = typeof make === 'function' ? make() : make;
    if (!op) return;
    const out = await call('edit', { rev: S.rev, op });
    if (out.ok && out.became) {   // (a flag's own ammo crate moved: one put down from now on, picked by its new name)
      const now = (uid) => out.became[uid] ?? uid;
      group = group.map(now);
      if (picked?.kind === 'object') picked = { ...picked, uid: now(picked.uid) };
    }
    if (out.ok) return adopt(out, typeof pick === 'function' ? pick(out) : pick === undefined ? picked : pick);
    if (out.code === 'stale') adopt(out.state);
    say(out.error, true);
  });
}
function step(name, body = {}) {
  return serial(async () => {
    const out = await call(name, { rev: S.rev, ...body });
    if (out.ok) adopt(out);
    else { if (out.code === 'stale') adopt(out.state); say(out.error, true); }
  });
}
function open(what, discard = false) {
  return serial(async () => {
    say('Building the land…');
    const out = await call('open', { what, discard });
    if (out.code === 'unsaved') return say('There are changes that aren’t saved.', true, [['Discard them', () => open(what, true)], ['Keep editing', null]]);
    if (!out.ok) return say(out.error, true);
    cancel();
    adopt(out, null);
    say(out.note, !!out.note);
    catalog = await call('catalog'); fillOpen();
    await until(() => window.BF.map?.hash === S.hash);
    overlook();
  });
}
// the name to save it under. In the browser any will do: "My Island" is my-island
const typedName = () => { const t = slugIn.value.trim(); return LOCAL ? t.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40).replace(/^-+|-+$/g, '') : t; };
function save(replace = null, then = null) {
  return serial(async () => {
    const slug = typedName();
    if (LOCAL && !slug) return say('Give it a name first', true);
    const out = await call('save', { rev: S.rev, slug, replace });
    if (out.code === 'exists') return say(`${out.error}. Replace it?`, true, [['Replace it', () => save(out.replace, then)], ['Cancel', null]]);
    if (!out.ok) return say(out.error, true);
    adopt(out);
    catalog = await call('catalog'); fillOpen();
    slugIn.value = slug;
    if (then) return void setTimeout(then);
    say(LOCAL ? `Saved in this browser as ${slug}` : `Saved maps/${slug}.glmap. A server plays it with LEVELS=map:${slug}`);
  });
}
function play() {
  return serial(async () => {
    say('Starting a game on it…');
    const out = await call('play', { rev: S.rev });
    if (!out.ok) return say(out.error, true);
    adopt(out);
    say('The game is running on it: the link is in the panel.');
    window.open(out.playing, 'gridline-playtest', 'noopener');
  });
}

// ---------------- panel ----------------
const row = (parent, ...children) => el('div', { className: 'row' }, parent, children);
const slider = (parent, id, label, min, max, step, value, unit = '') => {
  const out = el('output', { textContent: `${value}${unit}` }), input = el('input', { id, type: 'range', min, max, step, value, oninput() { out.textContent = `${this.value}${unit}`; } });
  el('label', { className: 'slider' }, parent, [el('span', { textContent: label }), input, out]);
  return input;
};
const thumbs = import('./thumbs.js');   // (drawn in the page once the game's meshes are in)
const pic = (fn) => thumbs.then((T) => fn(T)).catch(() => null);

const mapBox = drawer('map', 'Map', LOCAL ? 'Start from new land or one of the server’s maps. What you save stays in this browser. Play it with friends in a private match, or save it to the server to open it on another device.' : 'Start from a seed, open a saved map, save, or play it.');
const seedIn = el('input', { id: 'ed-seed', type: 'number', min: 0, placeholder: 'seed', value: '1' });
const biomeIn = el('select', { id: 'ed-biome' }), sizeIn = el('select', { id: 'ed-size' });
row(mapBox, seedIn, biomeIn, sizeIn);
button('New map from seed', () => {
  if (!/^\d+$/.test(seedIn.value.trim())) return say('A seed is a whole number from 0', true);
  open({ seed: Number(seedIn.value), ...(biomeIn.value && { biome: biomeIn.value }), ...(sizeIn.value && { size: Number(sizeIn.value) }) });
}, mapBox, 'ed-new', 'wide');
const openIn = el('select', { id: 'ed-open' });
const openRow = row(mapBox, openIn);
button('Open', () => { const at = openIn.value.indexOf(':'), kind = openIn.value.slice(0, at), v = openIn.value.slice(at + 1); if (v) open({ [kind]: v }); }, openRow, 'ed-open-go');
el('div', { className: 'rule' }, mapBox);
const slugIn = el('input', { id: 'ed-slug', placeholder: 'file name', maxLength: 40, spellcheck: false });
const saveRow = row(mapBox, slugIn);
button('Save', () => save(), saveRow, 'ed-save', LOCAL ? '' : 'primary');
// in the browser: a map out as a file and in again (a browser may clear what a page keeps), and one taken out of it
const fileIn = el('input', { id: 'ed-file', type: 'file', accept: '.glproject,.glmap', hidden: true, async onchange() {
  const f = this.files[0]; this.value = '';
  if (f) open({ bytes: new Uint8Array(await f.arrayBuffer()), name: f.name });
} }, mapBox);
if (LOCAL) {
  button('Play in a match', () => toServer((m) => { say('Making the match…'); return LOCAL.play(m.key); }), mapBox, 'ed-match', 'wide primary').title = 'a private match on this map: friends join with its code. Rounds on a map of your own don’t count toward your level';
  const r = row(mapBox), r2 = row(mapBox);
  button('Save to server', () => toServer(), r, 'ed-send').title = 'a copy under your profile: open it on any device you play on';
  button('Delete', () => removeSaved(), r, 'ed-delete').title = 'takes this map out of the browser, or off the server';
  button('Download', download, r2, 'ed-download').title = 'the map as it is now, with everything you’ve done to it, as a file';
  button('Open a file', () => fileIn.click(), r2, 'ed-file-go');
}
// in everybody's list on the server, or not
const shareIn = LOCAL && el('input', { id: 'ed-share', type: 'checkbox', onchange() { share(this.checked); } });
const shareRow = LOCAL && el('label', { className: 'check' }, mapBox, [shareIn, el('span')]);
const onServer = () => LOCAL.own.find((o) => o.slug === S?.slug);
function showShare() {
  if (!LOCAL || !S) return;
  const there = onServer();
  shareIn.checked = !!there?.shared; shareIn.disabled = !!there?.down || LOCAL.stopped;
  shareRow.lastChild.textContent = !shareIn.disabled ? 'Shared: everybody here can play it' : there?.down ? 'Taken off the list by the server’s admin' : 'Sharing stopped by the server’s admin';
  shareRow.title = shareIn.disabled ? 'you can still play it in private matches' : 'in the list everybody gets on this server when they make a match, under your callsign';
}
// (on: as it is now, so it's sent first)
function share(on) {
  const put = async (key) => {
    const out = await LOCAL.share(key, on);
    fillOpen(); showShare();
    if (!out.ok) return say(out.error, true);
    say(on ? `${out.map.name} is shared: it’s in everybody’s list when they make a match. Save to server again to share what you change.` : `${out.map.name} isn’t shared any more`);
  };
  if (on) { shareIn.checked = false; return toServer((m) => put(m.key)); }   // (ticked once it is)
  return serial(() => put(onServer().key));
}
// onto the game's server, under the player's profile; then(map): what comes of it there
function toServer(then = null, replace = null) {
  if (S.dirty || !S.slug || typedName() !== S.slug) return save(null, () => toServer(then, replace));   // (saved here first, under its name)
  const slug = S.slug;
  return serial(async () => {
    say('Sending it to the server…');
    const out = await LOCAL.send(S.rev, slug, replace);
    if (out.code === 'exists') return say(`${out.error}. Replace it?`, true, [['Replace it', () => toServer(then, out.replace)], ['Cancel', null]]);
    if (!out.ok) return say(out.error, true);
    fillOpen(); showShare();
    if (then) return then(out.map);
    say(out.map.shared ? `${out.map.name} is on the server: everybody plays it as it is now` : `${out.map.name} is on the server too: open it from any device you play on`);
  });
}
addEventListener('gl-own-maps', () => { if (catalog) fillOpen(); showShare(); });
function download() {
  return serial(async () => {
    const out = await call('project');
    if (!out.ok) return say(out.error, true);
    const url = URL.createObjectURL(new Blob([out.bytes], { type: 'application/octet-stream' }));
    el('a', { href: url, download: `${out.name}.glproject` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  });
}
function removeSaved(from = null) {
  const slug = S.slug, there = LOCAL.own.find((o) => o.slug === slug);
  if (!slug) return say('This map isn’t saved anywhere', true);
  if (!from) return say(`Delete ${slug}? It can’t be brought back.`, true, [...(catalog.maps.includes(slug) ? [['From this browser', () => removeSaved('here')]] : []), ...(there ? [['From the server', () => removeSaved('there')]] : []), ['Cancel', null]]);
  return serial(async () => {
    const out = from === 'there' ? await LOCAL.unsend(there.key) : await call('remove', { slug });
    if (!out.ok) return say(out.error, true);
    if (from === 'here') { adopt(out); catalog = await call('catalog'); }
    fillOpen(); showShare();
    say(from === 'there' ? `${slug} is off the server` : `${slug} is deleted. What’s open is still here, unsaved.`);
  });
}
// the game's fog and haze over the view (off by default: in the editor the far side of the map should be as plain as the near)
const fogIn = el('input', { id: 'ed-fog', type: 'checkbox', checked: localStorage.getItem('gl.editor.fog') === '1', onchange() { this.blur(); localStorage.setItem('gl.editor.fog', this.checked ? '1' : '0'); showFog(); } });
el('label', { className: 'check', title: 'the game’s distance fog and weather haze (the game always has it)' }, mapBox, [fogIn, 'Fog']);
function showFog() { if (window.BF?.renderer) window.BF.renderer.fogScale = fogIn.checked ? 1 : 0; }
// what's looked at, not what's made: the hour, trees and grass left out, every asset marked (kept by the browser, never in a map)
const kept = (key, or) => localStorage.getItem(`gl.editor.${key}`) ?? or, keep = (key, v) => localStorage.setItem(`gl.editor.${key}`, v);
const clock = (h) => `${String(Math.floor(h) % 24).padStart(2, '0')}:${String(Math.round((h % 1) * 60)).padStart(2, '0')}`;
const hourOut = el('output', { textContent: clock(Number(kept('hour', '11'))) });
const hourIn = el('input', { id: 'ed-hour', type: 'range', min: 0, max: 23.75, step: 0.25, value: kept('hour', '11'), oninput() { hourOut.textContent = clock(Number(this.value)); keep('hour', this.value); showHour(); }, onchange() { this.blur(); } });
el('label', { className: 'slider', title: 'the hour the map is looked at in (in a game the clock runs; double-click: 11:00)', ondblclick() { hourIn.value = '11'; hourIn.oninput(); } }, mapBox, [el('span', { textContent: 'Time of day' }), hourIn, hourOut]);
const treesIn = el('input', { id: 'ed-trees', type: 'checkbox', checked: kept('trees', '1') === '1', onchange() { this.blur(); keep('trees', this.checked ? '1' : '0'); showTrees(); } });
el('label', { className: 'check', title: 'trees, bushes, ferns and grass, only out of this view: they stay on the map' }, mapBox, [treesIn, el('span', { textContent: 'Trees and foliage' }, null, [keyed('T')])]);
const marksIn = el('input', { id: 'ed-marks-on', type: 'checkbox', checked: kept('marks', '0') === '1', onchange() { this.blur(); keep('marks', this.checked ? '1' : '0'); showMarks(); } });
el('label', { className: 'check', title: 'everything that stands on the map but trees, bushes and ferns in one bright colour, a dot on what’s small or far off' }, mapBox, [marksIn, el('span', { textContent: 'Mark every asset' }, null, [keyed('G')])]);
const MARKED = [1.0, 0.24, 0.02, 0.86];
function showHour() { window.BF?.env?.({ time: Number(hourIn.value) }); }
function showTrees() { window.BF?.renderer?.showFoliage(treesIn.checked); }
function showMarks() { if (window.BF?.renderer) window.BF.renderer.assetTint = marksIn.checked ? MARKED : null; }
const playRow = row(mapBox);
playRow.hidden = !!LOCAL;   // (a game of its own takes a process: only on one's own machine)
button('Play it', play, playRow, 'ed-play', 'primary');
const stopBtn = button('Stop the game', () => step('stop'), playRow, 'ed-stop');
const playLink = el('a', { id: 'ed-play-link', target: 'gridline-playtest', rel: 'noopener' }, mapBox);

const placeBox = drawer('battle', 'Battle', 'Flags, ammo crates and vehicles. Pick one, then click the ground.');
const teamIn = el('select', { id: 'ed-team', hidden: true, onchange: () => { team = Number(teamIn.value); aimPlacing(); } });
TEAMS.forEach((name, v) => el('option', { value: v, textContent: `${name}’s vehicles` }, teamIn));
const sides = el('div', { className: 'sides', role: 'radiogroup', 'aria-label': 'Vehicles for' }, placeBox);
el('span', { textContent: 'Vehicles for' }, sides);
const sideBtns = TEAMS.map((name, v) => button(name, () => { teamIn.value = v; team = v; teamIn.onchange(); showSide(); }, sides, `ed-side-${v}`, `side t${v}`));
const placeBtns = new Map(), shelf = el('div', { className: 'tiles' }, placeBox);
placeBtns.set('flag', tile('Flag', () => startPlacing({ kind: 'flag' }), shelf, 'ed-place-flag', pic((T) => T.thumb('flag', T.flagParts()))));
const vehicleTiles = [];
for (const [type, name] of TYPES) if (type !== 3) { const b = tile(name, () => startPlacing({ kind: 'spawn', type }), shelf, `ed-place-${type}`); placeBtns.set(type, b); vehicleTiles.push([type, b]); }
placeBox.append(teamIn);
// survey: a measuring line, sight lines from a point, and how far each flag is from each HQ
el('div', { className: 'rule' }, placeBox);
el('h3', { textContent: 'Survey' }, placeBox);
const surveyRow = row(placeBox);
button('Measure', () => startSurvey('measure'), surveyRow, 'ed-measure');
button('Sight lines', () => startSurvey('sight'), surveyRow, 'ed-sight');
const sightRow = row(placeBox);
const eyeIn = el('select', { id: 'ed-eye', title: 'the eye the sight lines are seen from', onchange() { this.blur(); if (sight) sightFrom(sight.at); } }, sightRow);
for (const [v, t] of [[1.6, 'Seen standing'], [1.0, 'Seen crouched'], [0.35, 'Seen lying down']]) el('option', { value: v, textContent: t }, eyeIn);
el('p', { className: 'hint', textContent: 'Sight lines (on until Esc or clicked again): click where the eye is; pink is seen from it (a soldier’s chest, within 250 m, past the ground and what’s built; trees and grass don’t count), dark is hidden.' }, placeBox);
const distOut = el('div', { id: 'ed-dists', className: 'info' }, placeBox);
// the transport planes' routes (shared/flyover.js; a side's own: saved.airdrop), shown and dragged while this is on
const dropsIn = el('input', { id: 'ed-drops', type: 'checkbox', checked: kept('drops', '0') === '1', onchange() { this.blur(); keep('drops', this.checked ? '1' : '0'); if (!has(picked) && picked?.kind === 'drop') picked = null; refresh(); } });
el('label', { className: 'check', title: 'where each side’s transport plane flies, and where its soldiers may jump: dashed on the ground, the way its arrow points' }, placeBox, [dropsIn, 'Airdrop routes']);
el('p', { className: 'hint', textContent: 'Airdrop routes: click one to pick it. Drag its white points; drag a small dot between them to bend it there (double-click a bend to take it away), or the line to move all of it.' }, placeBox);
// the player camera: a player's eye somewhere on the map, and what the game draws for it (View.player, the renderer's
// f.drawCam): seen from this view with everything culled and chosen as for that eye, or through its eyes
el('div', { className: 'rule' }, placeBox);
el('h3', { textContent: 'Player camera' }, placeBox);
const camRow = row(placeBox);
button('Place', () => startSurvey('camera'), camRow, 'ed-cam');
button('From this view', camHere, camRow, 'ed-cam-here');
const camModeIn = el('select', { id: 'ed-cam-mode', title: 'what the player camera shows (V: through its eyes and back)', onchange() { this.blur(); setCamMode(this.value || null); } }, camRow);
for (const [v, t] of [['', 'Off'], ['cull', 'What it draws, from here'], ['look', 'Through its eyes (V)']]) el('option', { value: v, textContent: t }, camModeIn);
const camRow2 = row(placeBox);
const camEyeIn = el('select', { id: 'ed-cam-eye', title: 'how high the eye is placed over the ground', onchange() { this.blur(); camEye(); } }, camRow2);
for (const [v, t] of [[1.62, 'Standing'], [1.1, 'Crouched'], [0.38, 'Lying down'], ['', 'As placed']]) el('option', { value: v, textContent: t }, camEyeIn);
const camAspectIn = el('select', { id: 'ed-cam-aspect', title: 'the player’s screen: the frustum culled with', onchange() { this.blur(); camSet({ aspect: Number(this.value) || null }); } }, camRow2);
for (const [v, t] of [['', 'This window'], [16 / 9, '16:9'], [21 / 9, '21:9'], [19.5 / 9, 'Phone 19.5:9'], [4 / 3, 'Tablet 4:3']]) el('option', { value: v, textContent: t }, camAspectIn);
const camFovIn = el('input', { id: 'ed-cam-fov', type: 'number', min: 50, max: 110, step: 1, value: Number(localStorage.getItem('bf.fov') || 78), title: 'field of view (the game’s setting, degrees up and down)', onchange() { camSet({ fov: Number(this.value) * PI / 180 }); } });
el('label', { className: 'num' }, camRow2, [camFovIn, el('span', { textContent: '° fov' })]);
const camPitchIn = el('input', { id: 'ed-cam-pitch', type: 'number', min: -85, max: 85, step: 1, value: 0, title: 'looking up (+) or down (-), degrees', onchange() { camSet({ pitch: Number(this.value) * PI / 180 }); } });
el('label', { className: 'num' }, camRow2, [camPitchIn, el('span', { textContent: '° up' })]);
const camRow3 = row(placeBox);
button('Copy for the game', camCopy, camRow3, 'ed-cam-copy');
const backIn = el('input', { id: 'ed-cam-back', type: 'checkbox', checked: sessionStorage.getItem('gl.editor.back') !== '0', onchange() { this.blur(); view.cullBack = this.checked; sessionStorage.setItem('gl.editor.back', this.checked ? '1' : '0'); } });
el('label', { className: 'check', title: 'What it draws: faces of boxes (buildings, sandbags far off, crates) turned away from its eye left out, as its graphics card culls them; Blender meshes and soldiers keep both sides here' }, placeBox, [backIn, 'Leave out faces turned away from it']);
const lodIn = el('input', { id: 'ed-lod', type: 'checkbox', checked: sessionStorage.getItem('gl.editor.lod') === '1', onchange() { this.blur(); showLod(); } });
el('label', { className: 'check' }, placeBox, [lodIn, 'Colour by detail level']);
const lodKey = el('div', { id: 'ed-lod-key', className: 'lodkey', hidden: true }, placeBox,
  [['full', 'l0'], ['mid', 'l1'], ['far', 'l2'], ['no levels', 'none']].map(([t, c]) => el('span', { className: c, textContent: t })));
el('p', { className: 'hint', textContent: 'Colour by detail level: vehicles’ and props’ meshes, soldiers, trees and bushes (near cards or the low-card mesh) and sandbags tinted by the level drawn; buildings’ boxes have no levels, only the cut of what is too small to see, so they show how near it they are - green well over it, yellow small (under 12 px), red within 3x of it (under 4.5 px), the next to go -, chosen for the player camera’s eye when it’s on (else this view’s). Shadows always take the far level and aren’t tinted.' }, placeBox);
el('p', { className: 'hint', textContent: 'Place: press where the eye stands and drag the way it looks. What it draws: the frustum, culling, detail levels, draw distances, shadows, lights, grass and furniture are the game’s for that eye (the player’s quality as set now); what it wouldn’t draw is missing from this view. Through its eyes (V): its view, moved with this view’s keys. Copy gives BF.camOverride for the game’s console (BF.bench, BF.report). Esc removes it (placing it, looking through it and all) and turns the colours by detail level off.' }, placeBox);
const camOut = el('div', { id: 'ed-cam-info', className: 'info' }, placeBox);
// balance, by parameters (never the layout): how long a wrecked vehicle takes to come back, following the score
// (levels.js respawn), and bots playing it
el('div', { className: 'rule' }, placeBox);
el('h3', { textContent: 'Balance' }, placeBox);
// the map's starting tickets and bots (saved.tickets / bots; empty: the server's own - 250, and its pick by the map's
// size and seed). Saved with the map; the server's BOTS=0 or BOT_FILL=0 still wins over the bots
const rulesBox = el('div', { className: 'respawn' }, placeBox);
const ticketsIn = el('input', { id: 'ed-tickets', type: 'number', min: 50, max: 1000, step: 10, placeholder: 250, onchange() { setRule('tickets', this.value, 50, 1000); } });
const botsIn = el('input', { id: 'ed-bots', type: 'number', min: 0, max: 64, step: 1, placeholder: 'server', onchange() { setRule('bots', this.value, 0, 64); } });
el('label', { className: 'num' }, rulesBox, [el('span', { textContent: 'Tickets per team' }), ticketsIn, el('span')]);
el('label', { className: 'num' }, rulesBox, [el('span', { textContent: 'Bots' }), botsIn, el('span')]);
// its strike settings (saved.strike, levels.js STRIKE_RULES; empty: the game's own), a 600 m map's alone
const STRIKE_IN = [['reserve', 'Strike: bombers in reserve', 7], ['inAir', 'Strike: bombers up at once', 3], ['sortie', 'Strike: s between take-offs', 20], ['secs', 'Strike: round length s', 900]];
const strikeBox = el('div', { className: 'respawn' }, placeBox), strikeIns = new Map();
for (const [k, name, usual] of STRIKE_IN) {
  const input = el('input', { id: `ed-strike-${k}`, type: 'number', step: 1, placeholder: usual, onchange() { readStrikeIn(); } });
  strikeIns.set(k, input);
  el('label', { className: 'num' }, strikeBox, [el('span', { textContent: name }), input, el('span')]);
}
function readStrikeIn() {
  const v = {};
  for (const [k, input] of strikeIns) if (input.value.trim() !== '') v[k] = Math.round(Number(input.value) || 0);
  edit({ do: 'set', kind: 'level', strike: Object.keys(v).length ? v : null });
}
function setRule(what, text, lo, hi) { edit({ do: 'set', kind: 'level', [what]: text.trim() === '' ? null : Math.max(lo, Math.min(hi, Math.round(Number(text) || lo))) }); }
function showRules() {
  if (document.activeElement === ticketsIn || document.activeElement === botsIn) return;   // (not under the cursor)
  ticketsIn.value = S.tickets ?? ''; botsIn.value = S.bots ?? '';
  strikeBox.hidden = !(S.size >= 600);
  if (![...strikeIns.values()].includes(document.activeElement)) for (const [k, input] of strikeIns) input.value = S.strike?.[k] ?? '';
}
const RESPAWN_TYPES = [['tank', 'Tank', 45], ['jeep', 'Jeep', 20], ['heli', 'Helicopter', 50], ['boat', 'Boat', 30]];   // (VDEF's usual times)
const followIn = el('input', { id: 'ed-respawn', type: 'checkbox', onchange() { this.blur(); setRespawn(this.checked ? { lead: 100 } : null); } });
el('label', { className: 'check' }, placeBox, [followIn, 'Wrecks come back sooner for the side behind']);
const respawnBox = el('div', { className: 'respawn' }, placeBox);
const leadIn = el('input', { id: 'ed-respawn-lead', type: 'number', min: 1, max: 1000, step: 10, onchange: readRespawnIn });
el('label', { className: 'num' }, respawnBox, [el('span', { textContent: 'Full effect at a lead of' }), leadIn, el('span', { textContent: 'tickets' })]);
el('div', { className: 'num head' }, respawnBox, [el('span'), el('span', { textContent: 'behind' }), el('span', { textContent: 'ahead' })]);
const respawnIns = new Map();
for (const [k, name, usual] of RESPAWN_TYPES) {
  const behind = el('input', { id: `ed-respawn-${k}-0`, type: 'number', min: 1, max: 300, placeholder: usual, onchange: readRespawnIn });
  const ahead = el('input', { id: `ed-respawn-${k}-1`, type: 'number', min: 1, max: 300, placeholder: usual, onchange: readRespawnIn });
  respawnIns.set(k, [behind, ahead]);
  el('label', { className: 'num' }, respawnBox, [el('span', { textContent: `${name} s` }), behind, ahead]);
}
function readRespawnIn() {
  const r = { lead: Math.max(1, Math.min(1000, Math.round(Number(leadIn.value) || 100))) };
  for (const [k, [b, a]] of respawnIns) if (b.value !== '' || a.value !== '') { const usual = RESPAWN_TYPES.find(([t]) => t === k)[2], v = (i) => Math.max(1, Math.min(300, Math.round(Number(i.value) || usual))); r[k] = [v(b), v(a)]; }
  setRespawn(r);
}
function setRespawn(r) { edit({ do: 'set', kind: 'level', respawn: r }); }
function showRespawn() {
  const r = S.respawn;
  followIn.checked = !!r; respawnBox.hidden = !r;
  if (!r) return;
  if (document.activeElement?.closest?.('.respawn')) return;   // (not under the cursor)
  leadIn.value = r.lead;
  for (const [k, [b, a]] of respawnIns) { b.value = r[k]?.[0] ?? ''; a.value = r[k]?.[1] ?? ''; }
}
const trialRow = row(placeBox);
const trialBots = el('select', { id: 'ed-trial-bots', title: 'bots in the battle (an odd count: North has one more)' }, trialRow);
for (const n of [8, 16, 17, 24, 32]) el('option', { value: n, textContent: `${n} bots`, selected: n === 16 }, trialBots);
const trialRounds = el('select', { id: 'ed-trial-rounds' }, trialRow);
for (const n of [1, 3, 5]) el('option', { value: n, textContent: `${n} round${n > 1 ? 's' : ''}` }, trialRounds);
button('Test with bots', runTrial, placeBox, 'ed-trial', 'wide');
const deathsIn = el('input', { id: 'ed-deaths', type: 'checkbox', checked: true, onchange() { this.blur(); } });
el('label', { className: 'check' }, placeBox, [deathsIn, 'Show where they fell (team colours) and got stuck (red)']);
const trialOut = el('div', { id: 'ed-trial-out', className: 'info' }, placeBox);
function showSide() {   // the vehicles as that side's own models
  sideBtns.forEach((b, v) => b.classList.toggle('on', v === team));
  for (const [type, b] of vehicleTiles) {
    const frame = b.querySelector('.pic'), want = `${type}:${team}`;
    frame.dataset.want = want;
    pic((T) => T.thumb(`veh:${want}`, T.vehicleParts(type, team))).then((url) => { if (url && frame.dataset.want === want) frame.replaceChildren(el('img', { src: url, alt: '' })); });
  }
}
showSide();
const houseShelf = el('div', { className: 'tiles' }, drawer('buildings', 'Buildings', 'Pick a house, then click the ground. Turn it with R or its white knob.'));
// the landmarks from the catalogue (marks.js): built alone by the generator in this map's biome and put down whole,
// with the ground they stand on; they move in 2.5 m cells and don't turn
const marksBox = houseShelf.parentElement;
el('div', { className: 'rule' }, marksBox);
el('h3', { textContent: 'Landmarks' }, marksBox);
const markShelf = el('div', { className: 'tiles' }, marksBox);
el('p', { className: 'hint', textContent: 'An oil field, fort or radar station, as the generator builds one in this biome, with the ground it stands on: click where its middle goes. It needs room: no road, flag, HQ or building where it goes (trees make way).' }, marksBox);
function fillHouses() {
  if (houseShelf.childElementCount || !catalog?.houses) return;
  for (const h of catalog.houses) placeBtns.set(`house:${h.key}`, tile(h.name, () => startPlacing({ kind: 'house', house: h.key, w: h.w, d: h.d, deg: 0 }), houseShelf, `ed-house-${h.key}`, h.boxes && pic((T) => T.thumb(`house:${h.key}`, T.houseParts(h.boxes, h.barn), { yaw: 0.7, pitch: 0.55 }))));
  for (const m of catalog.marks ?? []) placeBtns.set(`mark:${m.key}`, tile(m.name, () => startPlacing({ kind: 'mark', mark: m.key }), markShelf, `ed-mark-${m.key}`, 'place'));
}

const groundBox = drawer('ground', 'Ground', 'Pick a brush and drag on the land; hold still to keep going. Shift swaps raise and lower, [ ] sizes it. Noise roughens, erode slumps steep ground, ramp: drag from one end to the other.');
const brushRow = el('div', { className: 'tiles tools' }, groundBox);
const brushes = new Map();
for (const tool of ['raise', 'lower', 'smooth', 'flatten', 'restore', 'noise', 'erode', 'ramp']) brushes.set(tool, tile(tool[0].toUpperCase() + tool.slice(1), () => startBrush(tool), brushRow, `ed-brush-${tool}`, tool));
slider(groundBox, 'ed-brush-r', 'Size ([ ])', 2, 60, 1, 12, ' m');
slider(groundBox, 'ed-brush-a', 'Strength', 0.5, 20, 0.5, 2);
// what the land is like, drawn over it (the terrain shader's editorOverlay): contours, how steep, the shore
el('div', { className: 'rule' }, groundBox);
const overlayOf = { contours: 0, slope: 0, water: 0, sight: 0 };
function setOverlay() { const o = window.BF?.renderer?.overlay; if (o) { o[0] = overlayOf.contours; o[1] = overlayOf.slope; o[2] = overlayOf.water; o[3] = overlayOf.sight; } }
const contourIn = el('select', { id: 'ed-contours', onchange() { this.blur(); overlayOf.contours = Number(this.value); setOverlay(); } });
for (const [v, t] of [[0, 'No contours'], [1, 'Contours every 1 m'], [2, 'Contours every 2 m'], [5, 'Contours every 5 m']]) el('option', { value: v, textContent: t }, contourIn);
row(groundBox, contourIn);
for (const [key, text] of [['slope', 'Slope: green up to a road’s 13%, red past 70%'], ['water', 'Shore, and where a soldier swims']]) {
  const box = el('input', { id: `ed-${key}`, type: 'checkbox', onchange() { this.blur(); overlayOf[key] = this.checked ? 1 : 0; setOverlay(); } });
  el('label', { className: 'check' }, groundBox, [box, text]);
}

const roadBox = drawer('roads', 'Roads', 'Click points along the way, Enter to finish. Drag a road’s points to reshape it.');
const roadRow = el('div', { className: 'tiles tools' }, roadBox);
tile('Road', () => startRoad(false), roadRow, 'ed-road', 'road');
tile('Street', () => startRoad('street'), roadRow, 'ed-street', 'street');
tile('Bot path', () => startRoad(true), roadRow, 'ed-path', 'path');
slider(roadBox, 'ed-street-w', 'Street width', 2, 12, 0.5, 4, ' m');
const BRIDGE_W = [6.4, 16, 0.2], ROAD_W = [3.8, 12, 0.2];   // (model.js BRIDGE_WIDTH, ROAD_WIDTH: the usual width, the widest)
const roadIn = slider(roadBox, 'ed-road-w', 'Road width', ...ROAD_W, 3.8, ' m');
roadIn.parentElement.title = 'the roads you draw from now on; one that’s there already: click it';
const bridgeIn = slider(roadBox, 'ed-bridge-w', 'Bridge width', ...BRIDGE_W, 6.4, ' m');
bridgeIn.parentElement.title = 'the bridges of the roads you draw from now on; one that’s there already: click its road';
const firmIn = el('input', { id: 'ed-bridge-firm', type: 'checkbox', onchange() { this.blur(); } });
el('label', { className: 'check', title: 'the bridges of the roads you draw from now on; one that’s there already: click its road' }, roadBox, [firmIn, 'Bridges can’t be destroyed']);
const followIn2 = el('input', { id: 'ed-follow', type: 'checkbox', onchange() { this.blur(); } });
el('label', { className: 'check' }, roadBox, [followIn2, 'New roads follow the land between their points (as the generator routes them)']);
el('div', { className: 'rule' }, roadBox);
const routesIn = el('input', { id: 'ed-routes', type: 'checkbox', onchange() { this.blur(); refresh(); } });
el('label', { className: 'check' }, roadBox, [routesIn, 'Show the bots’ routes']);

const paintBox = drawer('nature', 'Nature and props', 'Click a picture to put one down, or scatter and erase with a brush.');
el('h3', { textContent: 'Fences, wire, lights, poles and jetties' }, paintBox);
const pieceShelf = el('div', { className: 'tiles' }, paintBox);
el('p', { className: 'hint', textContent: 'Click to put one down, or press and drag: fences, wire and poles are laid in a line, a light turns its arm that way. R turns (Shift+R back). A pole is strung to the nearest one within 40 m. A jetty starts at the water’s edge nearest the pointer and runs out to where a boat floats, if the water gets that deep; drag out over the water for another way or length, and put a boat (Battle) beside its end. Picked, any of them turns to any angle by its white knob.' }, paintBox);
function fillPieces() {
  if (pieceShelf.childElementCount || !catalog?.pieces) return;
  for (const p of catalog.pieces) placeBtns.set(`piece:${p.key}`, tile(p.name, () => startPlacing({ kind: 'piece', piece: p.key, deg: null }), p.tab === 'battle' ? shelf : p.tab === 'earth' ? earthShelf : pieceShelf, `ed-piece-${p.key}`, pic((T) => T.thumb(`piece:${p.key}`, T.pieceParts(p.key)))));
  if (placeBtns.has('piece:ammo')) placeBtns.get('flag').after(placeBtns.get('piece:ammo'));   // (beside the flag it goes round)
}
el('h3', { textContent: 'Trenches, shell holes and rock' }, paintBox);
const earthShelf = el('div', { className: 'tiles' }, paintBox);
const wireIn = el('input', { id: 'ed-trench-wire', type: 'checkbox', checked: true, onchange() { this.blur(); } });
el('label', { className: 'check', title: 'coils of barbed wire 8 m before it, with a gap to go out by' }, paintBox, [wireIn, 'New trenches with wire in front']);
el('p', { className: 'hint', textContent: 'Click to put one down, or press and drag the way it faces; R turns it. Left alone a trench faces the enemy and rock faces downhill. Bring a trench’s end within 3 m of another and they join (Shift: they don’t); drag a connecting trench from one to the other. Click one that’s there for its size, or another shape of rock.' }, paintBox);
el('h3', { textContent: 'Trees, stones and props' }, paintBox);
const paintIn = el('select', { id: 'ed-paint', hidden: true });
const paintRow = el('div', { className: 'tiles tools' }, paintBox);
tile('Put one', () => { cancel(); placing = { kind: 'paint', what: paintIn.value, turns: 0, at: null, why: null }; refresh(); }, paintRow, 'ed-paint-put', 'place');
tile('Scatter', () => startBrush('scatter'), paintRow, 'ed-paint-scatter', 'scatter');
tile('Erase', () => startBrush('erase'), paintRow, 'ed-paint-erase', 'erase');
slider(paintBox, 'ed-paint-r', 'Brush ([ ])', 1, 60, 1, 12, ' m');
slider(paintBox, 'ed-density', 'Per 100 m²', 0.5, 30, 0.5, 2);
const eraseAll = el('input', { id: 'ed-erase-all', type: 'checkbox' });
el('label', { className: 'check' }, paintBox, [eraseAll, 'Erase every kind']);
const paintShelf = el('div', { className: 'tiles kinds' }, paintBox);
paintBox.append(paintIn);
const paintTiles = new Map();
function fillPaints() {
  if (paintIn.options.length || !catalog?.paints) return;
  for (const p of catalog.paints) {
    el('option', { value: p.key, textContent: p.name }, paintIn);
    paintTiles.set(p.key, tile(p.name, () => { const again = placing?.kind === 'paint' && placing.what === p.key; paintIn.value = p.key; if (!brush) { cancel(); if (!again) placing = { kind: 'paint', what: p.key, turns: 0, at: null, why: null }; } refresh(); }, paintShelf, `ed-kind-${p.key.replace(':', '-')}`, pic((T) => T.thumb(`paint:${p.key}`, T.paintParts(p.key)))));
  }
}
const pickBox = el('div', { className: 'body' }, inspect);
const undoBtn = el('button', { id: 'ed-undo', type: 'button', title: 'Undo (Ctrl/Cmd Z)', onclick() { this.blur(); step('undo'); } }, histRow), redoBtn = el('button', { id: 'ed-redo', type: 'button', title: 'Redo (Shift Ctrl/Cmd Z)', onclick() { this.blur(); step('redo'); } }, histRow);
icon('undo', undoBtn); el('span', { textContent: 'Undo' }, undoBtn); icon('redo', redoBtn); el('span', { textContent: 'Redo' }, redoBtn);
// the history: any step back or on in one go
const historyIn = el('select', { id: 'ed-history', title: 'History: go back (or on) to any step', onchange() { this.blur(); const n = Number(this.value); this.value = '0'; if (n) step('jump', { n }); } }, histRow);
function showHistory() {
  const h = S.history ?? { past: [], future: [] };
  historyIn.replaceChildren(
    ...h.future.map((t, i) => el('option', { value: h.future.length - i, textContent: `↷ ${t}` })),
    el('option', { value: 0, textContent: 'Steps', selected: true }),
    ...h.past.slice().reverse().map((t, i) => el('option', { value: -(i + 1), textContent: `↶ ${t}` })));
  historyIn.disabled = !h.past.length && !h.future.length;
}
const keysTab = el('button', { className: 'tab keys', type: 'button', title: 'Mouse and keys', onclick() { this.blur(); help.hidden = !help.hidden; this.classList.toggle('on', !help.hidden); } }, rail);
icon('keys', keysTab); el('span', { textContent: 'Keys' }, keysTab);
// the game's graphics settings, as its pause menu has them (tools/graphics.js)
const gfxTab = el('button', { className: 'tab gfx', type: 'button', title: 'Graphics settings, as in the game’s pause menu' }, rail);
icon('graphics', gfxTab); el('span', { textContent: 'Graphics' }, gfxTab);
graphicsPanel(gfxTab, '#fov, #fxDof, #fxDistort');   // (this view's lens is its own, the player camera's set in Battle; nobody aims here, and nothing burns or blows up)
if (LOCAL) {
  const exitTab = el('button', { className: 'tab exit', type: 'button', title: 'Back to the title (work that isn’t saved is kept for next time)', onclick() { this.blur(); LOCAL.exit(); } }, rail);
  icon('exit', exitTab); el('span', { textContent: 'Exit' }, exitTab);
}
const help = el('div', { id: 'ed-keys', className: 'reg', hidden: true }, document.body);
el('h2', { textContent: 'Mouse and keys' }, help);
for (const [k, v] of [['Click', 'pick anything · Shift-click: several'], ['Drag', 'move it (Shift: fine) · its arrows: one axis'], ['White knob', 'turn (15°, Shift 1°) · R a quarter, Shift R back'],
  ['Right-drag', 'look · Alt-drag or middle button: orbit'], ['W A S D', 'fly · Q E down, up · Shift faster · C (crouch) slower'], ['Wheel', 'forward · F frames what’s picked'], ['Arrows', 'move over the map, level · with something picked: nudge it 1 m'],
  ['H', 'send home'], ['Del', 'take it away'], ['Esc', 'cancel, or drop the pick'], ['Ctrl/Cmd Z', 'undo · with Shift, redo'], ['Ctrl/Cmd S', 'save'], ['1 – 6', 'the tool tabs'],
  ['T', 'trees and foliage shown or not'], ['G', 'mark every asset'],
  ['Brushes', 'hold still to keep going · Shift: lower for raise and back · [ ] or Alt-wheel: size'],
  ['Two houses', 'Shift-click the second: Join together'],
  ['Drag on nothing', 'a band: picks every object in it (Shift: adds)'], ['Ctrl/Cmd C V D', 'copy, put down under the pointer, a copy beside it'],
  ['Roads', 'click points, Enter to finish, Backspace takes one off']]) el('div', { className: 'key' }, help, [el('b', { textContent: k }), el('span', { textContent: v })]);
openTab(sessionStorage.getItem('gl.editor.tab') ?? (LOCAL ? 'map' : 'battle'));

function fillOpen() {
  if (!catalog?.ok) return;
  fillHouses(); fillPieces(); fillPaints();
  openIn.replaceChildren(el('option', { value: '', textContent: 'open…' }));
  if (catalog.recover) el('option', { value: 'autosave:1', textContent: `Recover unsaved work: ${catalog.recover.name} (${new Date(catalog.recover.time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})` }, openIn);
  const own = LOCAL && catalog.maps.length ? el('optgroup', { label: 'Saved in this browser' }, openIn) : openIn;
  for (const slug of catalog.maps) el('option', { value: `slug:${slug}`, textContent: slug }, own);
  if (LOCAL?.own.length) { const g = el('optgroup', { label: 'Yours on this server' }, openIn); for (const m of LOCAL.own) el('option', { value: `own:${m.key}`, textContent: `${m.name}${m.shared ? ' · shared' : ''}` }, g); }
  if (LOCAL?.served.length) { const g = el('optgroup', { label: 'This server’s maps' }, openIn); for (const m of LOCAL.served) el('option', { value: `served:${m.slug}`, textContent: m.name }, g); }
  if (!LOCAL) for (const l of catalog.levels) el('option', { value: `level:${l.key}`, textContent: `${l.name} (base)` }, openIn);
  if (biomeIn.options.length) return;
  el('option', { value: '', textContent: 'seed’s biome' }, biomeIn);
  for (const b of catalog.biomes) el('option', { value: b.key, textContent: b.name }, biomeIn);
  el('option', { value: '', textContent: 'its size' }, sizeIn);
  const [lo, hi] = catalog.limits.size;
  for (let s = lo; s <= hi; s += 100) el('option', { value: s, textContent: `${s} m` }, sizeIn);
}
function refresh() {
  if (!S) return;
  title.textContent = S.name.toUpperCase();
  const pads = S.spawns.filter((v) => v.type !== 3 && !v.field).length;
  status.replaceChildren(
    el('div', { className: S.dirty ? 'changed' : '', textContent: `${S.dirty ? 'not saved · ' : ''}${S.biome} · ${S.size} m` }),
    el('div', { textContent: `flags ${S.flags.length}/${catalog?.limits?.flags ?? ''} · pads ${pads}/${catalog?.limits?.pads ?? ''} · vehicles ${S.spawns.length}` }));
  if (S.wrong) {
    const why = el('div', { id: 'ed-wrong', className: 'wrong', textContent: `Can’t be saved or played: ${S.wrong.replace(/^the map: (roads: )?/, '')}` }, status), at = S.place;
    if (at) el('button', { id: 'ed-wrong-at', type: 'button', textContent: 'Show where', title: 'flies there', onclick() { this.blur(); view.frame([at[0], groundY(at[0], at[1]), at[1]], 25); } }, why);
  }
  undoBtn.disabled = !S.canUndo; redoBtn.disabled = !S.canRedo; showHistory();
  document.getElementById('ed-measure')?.classList.toggle('on', survey?.kind === 'measure');
  document.getElementById('ed-sight')?.classList.toggle('on', survey?.kind === 'sight');
  document.getElementById('ed-cam')?.classList.toggle('on', survey?.kind === 'camera');
  camModeIn.value = view?.player?.mode ?? '';
  showDistances(); showRespawn(); showRules();
  stopBtn.disabled = !S.playing;
  playLink.hidden = !S.playing;
  if (S.playing) { playLink.href = S.playing; playLink.textContent = `Game running: ${S.playing}`; }
  for (const [k, b] of brushes) b.classList.toggle('on', brush?.tool === k);
  document.querySelector('#ed-paint-scatter')?.classList.toggle('on', brush?.tool === 'scatter');
  document.querySelector('#ed-paint-erase')?.classList.toggle('on', brush?.tool === 'erase');
  document.querySelector('#ed-paint-put')?.classList.toggle('on', placing?.kind === 'paint');
  for (const [k, b] of paintTiles) b.classList.toggle('chosen', k === paintIn.value);
  for (const id of ['ed-road', 'ed-street', 'ed-path']) document.getElementById(id)?.classList.toggle('on', !!drawing && (id === 'ed-street' ? drawing.street : id === 'ed-path' ? drawing.path && !drawing.street : !drawing.path && !drawing.street));
  for (const [k, b] of placeBtns) b.classList.toggle('on', !!placing && (placing.kind === 'flag' ? k === 'flag' : placing.kind === 'house' ? k === `house:${placing.house}` : placing.kind === 'mark' ? k === `mark:${placing.mark}` : placing.kind === 'piece' ? k === `piece:${placing.piece}` : k === placing.type));
  const tool = toolOn();
  toolChip.hidden = !tool;
  if (tool) toolChip.textContent = `${tool.name} · Esc ends`;
  for (const [k, t] of tabs) t.classList.toggle('tooled', tool?.tab === k);
  fillPicked();
}
// which tool is on, in which tab, by what name
function toolOn() {
  const cap = (t) => t[0].toUpperCase() + t.slice(1);
  const kindName = (key) => catalog?.paints?.find((p) => p.key === key)?.name ?? key;
  if (brush) return brush.tool === 'scatter' || brush.tool === 'erase' ? { tab: 'nature', name: `${cap(brush.tool)} ${brush.tool === 'erase' && eraseAll.checked ? 'every kind' : kindName(paintIn.value).toLowerCase()}` } : { tab: 'ground', name: `${cap(brush.tool)} brush` };
  if (placing) {
    if (placing.kind === 'paint') return { tab: 'nature', name: `Put down: ${kindName(placing.what).toLowerCase()}` };
    if (placing.kind === 'piece') return { tab: pieceType(placing.piece).tab === 'battle' ? 'battle' : 'nature', name: `Put down: ${pieceType(placing.piece).name.toLowerCase()}` };
    if (placing.kind === 'house') return { tab: 'buildings', name: `Put down: ${(catalog?.houses?.find((h) => h.key === placing.house)?.name ?? 'house').toLowerCase()}` };
    if (placing.kind === 'mark') return { tab: 'buildings', name: `Put down: ${(catalog?.marks?.find((m) => m.key === placing.mark)?.name ?? 'landmark').toLowerCase()}` };
    return { tab: 'battle', name: `Put down: ${placing.kind === 'flag' ? 'flag' : `${TYPE.get(placing.type)?.name.toLowerCase()} for ${TEAMS[team]}`}` };
  }
  if (drawing) return { tab: 'roads', name: `Draw a ${drawing.street ? 'street' : drawing.path ? 'bot path' : 'road'}` };
  if (survey) return { tab: 'battle', name: survey.kind === 'measure' ? 'Measure' : survey.kind === 'camera' ? 'Place the player camera' : 'Sight lines' };
  return null;
}
function fillPicked() {
  pickBox.replaceChildren();
  const o = itemOf(picked);
  inspect.hidden = !o && !placing && !drawing;
  if (!o) { el('div', { className: 'info', textContent: drawing ? 'click the ground for each point, Enter to finish' : 'click the ground to place it' }, pickBox); return; }
  if (picked.kind === 'drop') return fillDrop(picked.i, o);
  const { kind, i } = picked, set = (more) => edit({ do: 'set', kind, i, ...more });
  const what = kind === 'object' || kind === 'road' ? '' : kind === 'flag' ? `Flag ${o.letter}` : kind === 'hq' ? `${TEAMS[i]}’s HQ` : `${TEAMS[o.team]}’s ${TYPE.get(o.type).name.toLowerCase()}`;
  if (kind !== 'object') el('div', { id: 'ed-what', className: 'what', textContent: what }, pickBox);
  if (kind === 'road') {
    el('div', { id: 'ed-what', className: 'what', textContent: o.street ? (o.pts.length < 2 ? 'Paving of the square' : 'Street') : o.path ? 'Bot path' : o.track ? 'Track' : o.infantry ? 'Footpath' : 'Road' }, pickBox);
    el('div', { className: 'info', textContent: o.ctrl || o.fit ? 'drag its points' : o.fixed ?? 'the map’s own' }, pickBox);
    if (o.road !== undefined) {   // its own width: it narrows by itself where something stands close, and says so
      const uid = o.id, w = slider(pickBox, 'ed-road-own-w', 'Road width', ...ROAD_W, Math.round(o.road * 10) / 10, ' m');
      w.onchange = () => { w.blur(); edit({ do: 'width', kind: 'road', uid, road: Number(w.value) }); };
      if (o.road > ROAD_W[0] + 0.05) {
        const no = o.widest < ROAD_W[0] + 0.3;
        if (no || o.tight > 2) el('div', { id: 'ed-road-tight', className: 'info', textContent: no ? 'no room to widen it: something stands close all the way, or it’s short and runs into narrower roads' : `narrower along ${o.tight} m of it, where something stands close or the ground is too steep` }, pickBox);
      }
      const on = alongRoad(o).filter((r) => Math.abs(r.road - o.road) > 0.05);
      if (on.length) button('Same width on along the road', () => edit({ do: 'batch', kind: 'batch', ops: on.map((r) => ({ do: 'width', kind: 'road', uid: r.id, road: o.road })) }), el('div', { className: 'grid' }, pickBox), 'ed-road-on', 'wide').title = 'the road it runs straight on into at each end, as far as the next flag or HQ';
    }
    if (o.width !== undefined) {   // its bridges, widened where they stand (let go of: a width with something in its way is refused, and says what)
      const uid = o.id, w = slider(pickBox, 'ed-road-bridge-w', 'Bridge width', Math.max(BRIDGE_W[0], Math.ceil((2 * o.over + 2.6) * 5 - 0.01) / 5), BRIDGE_W[1], BRIDGE_W[2], Math.round(o.width * 10) / 10, ' m');
      w.onchange = () => { w.blur(); edit({ do: 'width', kind: 'road', uid, width: Number(w.value) }).then(() => { const now = roadOf(uid)?.width; if (now !== undefined && w.isConnected) { w.value = now; w.oninput(); } }); };
      const firm = el('input', { id: 'ed-road-firm', type: 'checkbox', checked: !!o.firm, onchange() { this.blur(); edit({ do: 'firm', kind: 'road', uid, firm: this.checked }); } });
      el('label', { className: 'check', title: 'its bridges stand whatever hits them: deck, railings and piers' }, pickBox, [firm, 'Bridges can’t be destroyed']);
    }
    button('Remove', remove, el('div', { className: 'grid' }, pickBox), 'ed-remove');
    return;
  }
  if (kind === 'object') {
    el('div', { id: 'ed-what', className: 'what', textContent: o.label }, pickBox);
    el('div', { className: 'info', textContent: o.of ? `${o.of.kind === 'flag' ? `flag ${S.flags[o.of.i]?.letter ?? ''}` : `${TEAMS[o.of.i]}’s HQ`}’s own` : o.uid }, pickBox);
    const acts = el('div', { className: 'grid' }, pickBox);
    if (o.look !== undefined) {   // a barrel: which of its four (the red one burns and goes up)
      const sel = el('select', { id: 'ed-look', onchange() { this.blur(); edit({ do: 'look', kind: 'object', uid: o.uid, look: Number(this.value) }); } });
      catalog.looks.forEach((t, v) => el('option', { value: v, textContent: t }, sel)); sel.value = o.look;
      acts.before(sel);
    }
    if (o.move?.free && !o.joined) {   // turned by the number
      const deg = el('input', { id: 'ed-deg', type: 'number', min: 0, max: 359, step: 1, value: degOf(o.at), onchange() { this.blur(); const v = round(Number(this.value)); if (Number.isFinite(v)) edit({ do: 'move', kind: 'object', uid: o.uid, ...o.at, deg: ((v % 360) + 360) % 360 }); } });
      acts.before(el('label', { className: 'degrees', title: 'turned by so many degrees (its white knob: Shift for whole degrees)' }, null, [el('span', { textContent: 'Turned' }), deg, el('span', { textContent: '°' })]));
    }
    if (o.seed !== undefined) button('Another shape', () => edit({ do: 'shape', kind: 'object', uid: o.uid, seed: (o.seed * 31 + 7) % 99991 }), acts, 'ed-shape');
    if (o.len) {   // a jetty's length from the shore, a trench's bays, a shell hole's radius (let go of; refused with why if something's in its way)
      const P = pieceType(o.piece), w = slider(el('div', {}), 'ed-len', P?.sized ?? 'Length', ...(P?.len ?? [4, 60]), P?.step ?? 0.5, o.len, P?.unit ?? ' m');
      acts.before(w.parentElement);
      w.onchange = () => { w.blur(); edit({ do: 'length', kind: 'object', uid: o.uid, len: Number(w.value) }).then(() => { const now = itemOf(picked)?.len; if (now && w.isConnected) { w.value = now; w.oninput(); } }); };
    }
    // two houses picked: joined together · one that is: what it's joined to, and taken apart
    const two = group.length === 2 && group.map((uid) => itemOf({ kind: 'object', uid })), both = two && two.every((q) => q?.kind === 'house') && two;
    if (both && !both[0].joined?.includes(both[1].uid)) {
      const [to, one] = o.uid === both[0].uid ? [both[1], both[0]] : both, join = (how) => edit({ do: how, kind: 'object', uid: one.uid, to: to.uid }, (out) => { group = []; return { kind: 'object', uid: one.uid }; });
      const line = el('div', { className: 'grid' }); acts.before(el('div', { className: 'info', textContent: 'two houses picked' }), line);
      button('Join together', () => join('join'), line, 'ed-join', 'wide').title = 'walls, a floor and a roof between them, and a doorway into each: their walls in line, 8 m apart at the most';
      button('Bring beside it and join', () => join('bring'), line, 'ed-bring', 'wide').title = 'moves and turns the one picked last to stand beside the other, then joins them';
    }
    if (o.joined) {
      acts.before(el('div', { className: 'info', textContent: `joined to ${o.joined.length === 1 ? 'another house: they move' : `${o.joined.length} other houses: they move`} as one` }));
      button('Take apart', () => edit({ do: 'apart', kind: 'object', uid: o.uid }), acts, 'ed-apart');
    } else if (o.kind === 'house' && !both) acts.after(el('p', { className: 'hint', textContent: 'Shift-click another house to join the two.' }));
    if (o.move?.turns && !o.joined) button('Turn', () => turn(1), acts, 'ed-turn');
    if (!o.added && !o.of && o.at && (o.at.dx || o.at.dz || o.at.turns || o.at.deg)) button('Send home', goHome, acts, 'ed-home');
    if (!o.move) el('div', { className: 'info', textContent: 'stays where it is: it can be taken away' }, pickBox);
    button('Frame', () => view.frame(posOf(picked), 30 + (o.b[3] - o.b[0])), acts, 'ed-frame');
    button('Remove', remove, acts, 'ed-remove');
    return;
  }
  el('div', { className: 'info', textContent: `x ${o.x.toFixed(2)}  z ${o.z.toFixed(2)}` }, pickBox);
  const check = (id, text, checked, onto) => {
    const input = el('input', { id, type: 'checkbox', checked, onchange() { this.blur(); onto(this.checked); } });
    el('label', { className: 'check' }, pickBox, [input, text]);
  };
  const choose = (id, options, value, onto) => {
    const sel = el('select', { id, onchange() { this.blur(); onto(Number(this.value)); } });
    for (const [v, text] of options) el('option', { value: v, textContent: text }, sel);
    sel.value = value;
    return sel;
  };
  const acts = el('div', { className: 'grid' });
  if (kind === 'flag') {
    el('input', { id: 'ed-title', value: o.title, placeholder: 'title', maxLength: 32, onchange() { this.blur(); set({ title: this.value.trim() }); } }, pickBox);
    check('ed-level', 'Level the ground round it', o.level, (level) => set({ level }));
  } else if (kind === 'hq') {
    el('div', { className: 'info', textContent: 'moves with its sandbags, crates and depot, onto levelled ground' }, pickBox);
  } else if (o.type === 3) {
    el('div', { className: 'info', textContent: 'a cable car’s cabin goes with its line' }, pickBox);
    return;
  } else {
    row(pickBox, choose('ed-v-team', TEAMS.map((n, v) => [v, n]), o.team, (v) => set({ team: v })),
      choose('ed-v-type', TYPES.filter(([t]) => t !== 3).map(([t, n]) => [t, n]), o.type, (v) => set({ type: v })));
    if (o.type !== 4 && o.type !== 8) check('ed-pad', 'Painted pad', !o.field, (on) => set({ field: !on }));
    button('Turn', () => turn(1), acts, 'ed-turn');
  }
  if (o.bare) button(o.bare === 1 ? 'Put its own ammo crate back' : 'Put its own two ammo crates back', () => edit({ do: 'crates', kind, i }), pickBox, 'ed-crates').title = 'the ones it had to begin with, moved or taken away since; those put down round it stay';
  button('Frame', () => view.frame(posOf(picked)), acts, 'ed-frame');
  if (!o.added) button('Send home', goHome, acts, 'ed-home');
  if (kind !== 'hq') button('Remove', remove, acts, 'ed-remove');
  pickBox.append(acts);
}

// ---------------- doing things ----------------
// a house turns to any angle in whole degrees (at.deg); R and the Turn button turn it a quarter, its knob freely
const degOf = (at) => at?.deg ?? (at?.turns ?? 0) * 90;
const quarter = (deg, by) => (((Math.round(deg / 90) + (by > 0 ? 1 : -1)) * 90) % 360 + 360) % 360;
function turn(by) {
  if (placing?.kind === 'house') { placing.deg = quarter(placing.deg, by); return aimPlacing(); }
  if (placing?.kind === 'piece') { if (!placing.at) return; const d = placing.piece === 'jetty' ? pieceSpots()[0][2] : pieceDeg(placing.piece, ...placing.at); placing.deg = (((round(d / 15) + (by > 0 ? 1 : -1)) * 15) % 360 + 360) % 360; return aimPlacing(); }
  if (placing?.kind === 'paint') { placing.turns = (placing.turns + (by > 0 ? 1 : 3)) % 4; return aimPlacing(); }
  if (picked?.kind === 'object') {
    const p = picked;
    return edit(() => { const o = itemOf(p); if (!o?.move?.turns) return null; return o.move.free ? { do: 'move', kind: 'object', uid: p.uid, ...joined(o, { ...o.at, deg: quarter(degOf(o.at), by) }) } : { do: 'move', kind: 'object', uid: p.uid, ...o.at, turns: (o.at.turns + (by > 0 ? 1 : 3)) % 4 }; });
  }
  if (placing?.kind === 'spawn') { placing.yaw = (placing.yaw ?? yawFor(team)) + by * TURN; return aimPlacing(); }
  if (picked?.kind === 'drop') return setDrop(picked.i, dropBack);
  if (picked?.kind !== 'spawn') return;
  const p = picked;
  edit(() => (has(p) ? { do: 'turn', kind: 'spawn', i: p.i, yaw: wrap(itemOf(p).yaw + by * TURN) } : null));
}
function nudge(dx, dz) {
  const p = picked;
  if (p?.kind === 'drop') return setDrop(p.i, (r) => dropMoved(r, null, dx, dz));
  if (p?.kind === 'object') return edit(() => { const o = itemOf(p), k = Math.max(1, o?.move?.step ?? 1); return o?.move && { do: 'move', kind: 'object', uid: p.uid, ...o.at, dx: o.at.dx + dx * k, dz: o.at.dz + dz * k }; });
  edit(() => { const o = itemOf(p); return o && { do: 'move', kind: p.kind, i: p.i, x: o.x + dx, z: o.z + dz }; });
}
function remove() {
  if (group.length > 1) { const uids = group.slice(); group = []; return edit({ do: 'batch', kind: 'batch', ops: uids.map((uid) => ({ do: 'remove', kind: 'object', uid })) }, null); }
  if (picked?.kind === 'drop') return setDrop(picked.i, null);
  if (picked?.kind === 'road') return edit({ do: 'remove', kind: 'road', uid: picked.uid }, null);
  if (picked?.kind === 'object') return edit({ do: 'remove', kind: 'object', uid: picked.uid }, null);
  if (picked && picked.kind !== 'hq') edit({ do: 'remove', kind: picked.kind, i: picked.i }, null);
}
function goHome() {
  if (picked?.kind === 'drop') return setDrop(picked.i, null);
  if (picked?.kind === 'object') return itemOf(picked)?.added || itemOf(picked)?.of ? say('It was put down here: there’s nowhere to send it back to', true) : edit({ do: 'move', kind: 'object', uid: picked.uid, dx: 0, dz: 0, turns: 0, deg: 0 });
  if (picked) edit({ do: 'home', kind: picked.kind, i: picked.i });
}
const wrap = (a) => atan2(sin(a), cos(a));
const yawFor = (t) => (t === 0 ? -PI / 2 : PI / 2);

// is it allowed there? the server says, for the newest place asked about
// A drag (not placing: that follows every move of the pointer) also has the server show the map it would make, so
// the thing itself moves as it's dragged; the page says when it's done with that (unpreview), and previews it sent
// before then aren't shown.
let asking = false, wanted = null, previewSeq = 0, previewing = false;
function unpreview() {
  if (!previewing) return;
  previewing = false;
  call('unpreview', { seq: ++previewSeq });
}
async function ask(target, op) {
  wanted = { target, op, show: target === drag };
  if (asking) return;
  asking = true;
  while (wanted) {
    const w = wanted;
    wanted = null;
    if (w.show && w.target !== drag) continue;   // (let go meanwhile)
    if (w.show) previewing = true;
    const out = await call('preview', { rev: S.rev, op: w.op, ...(w.show && { show: true, seq: ++previewSeq }) });
    if ((drag === w.target || placing === w.target) && !wanted) {
      w.target.why = out.ok ? out.why : out.error;
      say(w.target.why || '', !!w.target.why);
    }
  }
  asking = false;
}

// Every tool stays on until Esc, its button clicked again, or another tool: one flag, house or tree after another,
// road after road, sight lines from one point after another.
function startPlacing(what) {
  const again = placing && placing.kind === what.kind && placing.type === what.type && placing.piece === what.piece && placing.house === what.house && placing.mark === what.mark;
  cancel();
  if (again) return;
  placing = { ...what, yaw: null, at: null, why: null };
  picked = null;
  refresh();
}
function placingOp() {
  const { kind, type, at } = placing, op = { do: 'add', kind, x: at[0], z: at[1] };
  if (kind === 'piece') return pieceOp();
  if (kind === 'paint') return { do: 'put', kind: 'paint', what: placing.what, x: at[0], z: at[1], turns: placing.turns };
  if (kind === 'mark') return { do: 'add', kind: 'mark', mark: placing.mark, x: at[0], z: at[1] };
  if (kind === 'house') return { ...op, house: placing.house, deg: placing.deg };
  if (kind === 'spawn') { op.type = type; op.team = team; if (placing.yaw !== null) op.yaw = wrap(placing.yaw); }
  return op;
}
// ---- fences, wire, lights and poles (pieces.js) ----
const pieceType = (key) => catalog.pieces.find((p) => p.key === key);
const front = (dx, dz) => ((round(atan2(-dx, -dz) * 180 / PI) % 360) + 360) % 360;   // (the turn that points -z along (dx, dz))
// turned by hand (R, a drag), else as it would stand there: a light's arm out over the road, a pole's wires toward the next pole
function pieceDeg(key, x, z) {
  if (placing.deg !== null) return placing.deg;
  const m = view.map, { faces } = pieceType(key);
  if (faces === 'enemy') { const [far] = m.hqs.slice().sort((a, b) => hypot(b.x - x, b.z - z) - hypot(a.x - x, a.z - z)); return round(front(far.x - x, far.z - z) / 5) * 5 % 360; }   // (the farther HQ)
  if (faces === 'downhill') { const h = (a, b) => m.heightAt(x + a, z + b), dx = h(-5, 0) - h(5, 0), dz = h(0, -5) - h(0, 5); return hypot(dx, dz) > 0.2 ? front(dx, dz) : 0; }
  const nearest = (pts, r) => { let best = null, bd = r; for (const p of pts) { const d = hypot(p[0] - x, p[1] - z); if (d < bd && d > 0.5) { bd = d; best = p; } } return best; };
  const to = pieceType(key).aim ? nearest(m.roads.flatMap((r) => (r.path ? [] : r.pts)), 16) : key === 'tpole' ? nearest(m.props.filter((p) => p.t === 'tpole').map((p) => [p.x, p.z]), 40) : null;
  return to ? front(to[0] - x, to[1] - z) : 0;
}
// the trenches there are, but for one (moved now): what one's end is brought to, within 3 m (Shift: left where it is)
const trenchesBut = (uid) => layTrenches(objs.info.filter((o) => isTrench(o.piece) && o.uid !== uid && o.at && o.len)
  .map((o) => asTrench(o.piece, o.at.dx, o.at.dz, o.at.deg, o.len)), () => 0);
const endBy = ([x, z]) => (!shiftDown && endNear(x, z, trenchesBut())) || [x, z];
function joined(o, at) {
  if (!isTrench(o?.piece) || shiftDown) return at;
  const to = meet(asTrench(o.piece, at.dx, at.dz, at.deg, o.len), trenchesBut(o.uid)), q = (v) => round(v * 20) / 20;
  return to ? { ...at, dx: q(to[0]), dz: q(to[1]) } : at;
}
// where they'd stand: one, or a line of them from where the pointer went down to where it is (a fence left open where a road crosses)
function pieceSpots() {
  const { piece, at, from } = placing, P = pieceType(piece), [x, z] = from ?? at, L = from ? hypot(at[0] - x, at[1] - z) : 0;
  if (piece === 'jetty') return [jettyAt((px, pz) => view.map.heightAt(px, pz), [x, z], L >= 2 ? at : null, L >= 2 ? null : placing.deg, P.len) ?? [x, z, placing.deg ?? 0, 12]];   // (no shore near: the server says so)
  if (piece === 'wall' && from && L >= 2) {   // (from end to end)
    const len = Math.max(P.len[0], Math.min(P.len[1], round(L * 2) / 2)), k = len / L / 2; return [[x + (at[0] - x) * k, z + (at[1] - z) * k, (front(at[0] - x, at[1] - z) + 90) % 360, len]];
  }
  if (piece === 'link' && from && L >= 2) {   // dragged from one end to the other, each to the trench it's by
    const p = endBy(from), q = endBy(at), dx = q[0] - p[0], dz = q[1] - p[1], d = hypot(dx, dz) || 1, deg = (front(dx, dz) + 90) % 360, len = Math.max(LINK.len[0], Math.min(LINK.len[1], round(d / LINK.step) * LINK.step)), k = d > LINK.len[1] + 0.8 || d < LINK.len[0] - 0.8 ? len / d / 2 : 0.5;
    return [[p[0] + dx * k, p[1] + dz * k, deg, len]];
  }
  if (!from || L < 1 || !P.line) {
    const deg = from && L >= 1 && piece !== 'link' ? front(at[0] - x, at[1] - z) : pieceDeg(piece, x, z), to = isTrench(piece) && !shiftDown && meet(asTrench(piece, x, z, deg, P.usual), trenchesBut());
    return [[...(to || [x, z]), deg, P.usual]];
  }
  const ux = (at[0] - x) / L, uz = (at[1] - z) / L, deg = front(ux, uz), pole = P.line > 10, out = [];
  const n = pole ? Math.max(1, Math.ceil(L / 32)) : Math.max(1, round(L / P.line)), gap = pole ? L / n : P.line;
  for (let i = 0; i < n + (pole ? 1 : 0) && i < 200; i++) {
    const s = pole ? i * gap : (i + 0.5) * gap, px = x + ux * s, pz = z + uz * s;
    if (piece !== 'fence' || view.map.roadDist(px, pz) > 4.6) out.push([px, pz, deg]);
  }
  return out;
}
function pieceOp() {
  const ops = pieceSpots().map(([x, z, deg, len]) => ({ do: 'add', kind: 'piece', piece: placing.piece, x, z, deg, ...(len && { len }) }));
  if (placing.piece === 'trench' && wireIn.checked) {   // its wire: a coil every 4 m along the front, a gap about its middle
    const { x, z, deg, len } = ops[0], others = trenchesBut(), a = deg * PI / 180, fx = -sin(a), fz = -cos(a), n = 2 * len + 1;
    for (let i = 0; i < n; i++) { if (i === (n >> 1) + 1) continue; const u = (i - (n - 1) / 2) * 4, v = 8.4 + 0.5 * sin(i * 2.4 + x), wx = x + fz * u + fx * v, wz = z - fx * u + fz * v; if (others.some((t) => t.own(...inTrench(t, wx, wz)) < 3.2)) continue; ops.push({ do: 'add', kind: 'piece', piece: 'wire', x: wx, z: wz, deg: front(fz, -fx) }); }
  }
  return ops.length === 1 ? ops[0] : ops.length ? { do: 'batch', kind: 'batch', ops } : null;
}
function aimPlacing() { const op = placing?.at && placingOp(); if (op) ask(placing, op); }
function resizeBrush(by) {   // [ ] and Alt-wheel: about a tenth at a time
  const input = document.querySelector(brush?.tool === 'scatter' || brush?.tool === 'erase' ? '#ed-paint-r' : '#ed-brush-r'), v = Number(input.value);
  input.value = String(Math.max(Number(input.min), Math.min(Number(input.max), v + by * Math.max(1, Math.round(v * 0.1)))));
  input.dispatchEvent(new Event('input'));
}
function startSurvey(kind) {
  const again = survey?.kind === kind;
  cancel(); picked = null;
  if (again) return;
  survey = { kind, pts: [], at: null };
  if (kind === 'camera' && view.player?.mode === 'look') setCamMode('cull');   // (placed from outside)
  say(kind === 'measure' ? 'Click the ground for each point; Backspace takes one off, Esc ends' : kind === 'camera' ? 'Press where the eye stands and drag the way it looks (again to move it); Esc ends' : 'Click where the eye is (again to move it); Esc ends', false); refresh();
}
// ---------------- the player camera ----------------
const camFov = () => (Number(camFovIn.value) || 78) * PI / 180;
function camPut(P) {
  view.player = P; view.hold();
  camPitchIn.value = String(round(P.pitch * 180 / PI));
  sessionStorage.setItem('gl.editor.cam', JSON.stringify({ ...P, mode: P.mode === 'look' ? 'cull' : P.mode }));
  refresh();
}
function camPlace(at, to) {   // pressed at `at`, let go at `to` (the way it looks)
  const P = view.player, dx = to[0] - at[0], dz = to[1] - at[1], eye = Number(camEyeIn.value) || 1.62;
  const yaw = hypot(dx, dz) > 1 ? atan2(-dx, -dz) : P?.yaw ?? view.yaw;
  camPut({ pos: [at[0], groundY(at[0], at[1]) + eye, at[1]], yaw, pitch: P?.pitch ?? 0, fov: camFov(), aspect: Number(camAspectIn.value) || null, mode: P?.mode || 'cull' });
}
function camHere() {
  const P = view.player;
  if (P?.mode === 'look') return say('That is the view you’re looking through', false);
  camEyeIn.value = '';
  camPut({ pos: view.pos.slice(), yaw: view.yaw, pitch: view.pitch, fov: camFov(), aspect: Number(camAspectIn.value) || null, mode: P?.mode || 'cull' });
}
function camEye() {   // the eye put at that height over the ground under it
  const P = view.player, eye = Number(camEyeIn.value);
  if (!P || !eye) return;
  if (P.mode === 'look') { view.pos[1] = groundY(view.pos[0], view.pos[2]) + eye; view.hold(); } else camPut({ ...P, pos: [P.pos[0], groundY(P.pos[0], P.pos[2]) + eye, P.pos[2]] });
}
function camSet(more) {
  const P = view.player;
  if (!P) return;
  Object.assign(P, more);
  if (P.mode === 'look') { if (more.fov) view.fov = more.fov; if (more.pitch !== undefined) view.pitch = more.pitch; }
  camPut(P);
}
function setCamMode(mode) {
  if (!view.player) { camModeIn.value = ''; if (mode) say('Place the camera first (or From this view)', true); return; }
  if (mode === 'look' && survey?.kind === 'camera') cancel();
  view.setPlayerMode(mode); camPut(view.player);
}
// the player camera taken away: back to this view (from looking through it), off the map, forgotten for the tab
function camRemove() {
  if (!view.player) return;
  view.setPlayerMode(null);
  view.player = null; view.hold();
  sessionStorage.removeItem('gl.editor.cam');
  camModeIn.value = ''; camInfoAt = 0;
  refresh();
}
function camCopy() {
  const P = view.player;
  if (!P) return say('Place the camera first', true);
  const r3 = (v) => Math.round(v * 1000) / 1000, text = `BF.camOverride = ${JSON.stringify({ pos: P.pos.map(r3), yaw: r3(P.yaw), pitch: r3(P.pitch) })}`;
  navigator.clipboard?.writeText(text).then(() => say('Copied: paste it into the game’s console'), () => say(text));
}
function showLod() {
  window.BF.renderer.lodView = lodIn.checked; lodKey.hidden = !lodIn.checked;
  sessionStorage.setItem('gl.editor.lod', lodIn.checked ? '1' : '0');
  camInfoAt = 0;
}
// what the frame drawn for it holds (the renderer's counts for the last frame: every pass, shadows included)
let camInfoAt = 0;
function camInfo() {
  const r = window.BF.renderer, P = view.player, now = performance.now();
  if (now - camInfoAt < 250) return;
  camInfoAt = now;
  const L = r.lodView && r.lodStats, lod = L ? el('div', { textContent: `full · mid · far: ${L.parts.join(' · ')} mesh parts, ${L.soldiers.join(' · ')} soldiers, ${L.foliage[0]} · – · ${L.foliage[2]} trees and bushes; buildings ${(L.boxes ?? [0, 0, 0]).join(' · ')} boxes (well over the size cut · small · next to go)` }) : null;
  if (!P) { camOut.replaceChildren(...(lod ? [lod] : [])); return; }
  const h = P.pos[1] - groundY(P.pos[0], P.pos[2]), at = `${P.pos.map((v) => v.toFixed(1)).join(', ')} · ${h.toFixed(2)} m up · facing ${((((-P.yaw * 180) / PI) % 360 + 360) % 360).toFixed(0)}°`;
  if (!P.mode) { camOut.replaceChildren(el('div', { textContent: at }), ...(lod ? [lod] : [])); return; }
  let trees = 0;
  for (const m of r.folMeshes || []) trees += m.count;
  const tris = r.stats.tris >= 1e6 ? `${(r.stats.tris / 1e6).toFixed(2)} M` : `${Math.round(r.stats.tris / 1000)} k`;
  camOut.replaceChildren(el('div', { textContent: at }),
    el('div', { textContent: `${r.stats.draws} draws · ${tris} triangles (every pass) · ${r.staticBoxesView?.count ?? 0} static boxes · ${trees} trees and bushes · ${r.numLights} lights` }),
    el('div', { textContent: `${r.w}×${r.h} · ${r.qualityName ?? ''}${r.relief ? ` · fx −${r.relief}` : ''}` }), ...(lod ? [lod] : []));
}
// what can be seen from a point: every grid point within SIGHT_R, at a soldier's chest (1 m up), past the ground and
// what's built (not foliage or grass), from the eye chosen; worked out a few rows a frame, drawn by the terrain shader
const SIGHT_R = 250;
function sightFrom(at) {
  const m = view.map, N = m.res + 1, C = m.cell, eye = Number(eyeIn.value), [ex, ez] = at, ey = m.heightAt(ex, ez) + eye;
  const data = new Uint8Array(N * N), job = sight = { at, data, row: 0 };
  overlayOf.sight = 1; setOverlay(); refresh();
  const r = window.BF.renderer;
  const j0 = Math.max(0, Math.floor((ez - SIGHT_R + m.half) / C)), j1 = Math.min(N - 1, Math.ceil((ez + SIGHT_R + m.half) / C));
  const i0 = Math.max(0, Math.floor((ex - SIGHT_R + m.half) / C)), i1 = Math.min(N - 1, Math.ceil((ex + SIGHT_R + m.half) / C));
  let j = j0;
  const work = () => {
    if (sight !== job || view.map !== m) return;
    const until = performance.now() + 12;
    for (; j <= j1 && performance.now() < until; j++) for (let i = i0; i <= i1; i++) {
      const x = -m.half + i * C, z = -m.half + j * C;
      if (hypot(x - ex, z - ez) > SIGHT_R) continue;
      const y = Math.max(0, m.heightAt(x, z)) + 1;
      data[j * N + i] = m.visible(ex, ey, ez, x, y, z) ? 255 : 128;
    }
    r.overlayTex(data, N);
    if (j <= j1) requestAnimationFrame(work);
  };
  work();
}
// each flag from each HQ: as the crow flies, and along the bots' route
function showDistances() {
  if (!S?.hqs?.length) return;
  const route = (team, flag) => { const q = objs?.routes?.find((r) => r.team === team && r.flag === flag); if (!q?.pts) return null; let L = 0; for (let k = 1; k < q.pts.length; k++) L += hypot(q.pts[k][0] - q.pts[k - 1][0], q.pts[k][1] - q.pts[k - 1][1]); return L; };
  distOut.replaceChildren(el('div', { textContent: `from the HQs, ${TEAMS[0]} · ${TEAMS[1]} (by road)` }), ...S.flags.map((f, i) => {
    const d = S.hqs.map((h, t) => { const L = route(t, i); return `${hypot(f.x - h.x, f.z - h.z).toFixed(0)}${L ? ` (${L.toFixed(0)})` : ''}`; });
    return el('div', { textContent: `${f.letter}${f.title ? ` ${f.title}` : ''}: ${d.join(' · ')} m` });
  }));
}
function brushR() { return Number(document.querySelector(brush?.tool === 'scatter' || brush?.tool === 'erase' ? '#ed-paint-r' : '#ed-brush-r').value) || 12; }
function startBrush(tool) { const again = brush?.tool === tool; cancel(); if (again) return; brush = { tool, at: null, pts: null }; picked = null; if (tool === 'restore') baseGround(); refresh(); }
const groundTool = () => brush && brush.tool !== 'scatter' && brush.tool !== 'erase';
// a road's points moved: a new road's set again; a map's own becomes a new road through them (its first drag)
// (a town street: the same, as street:n)
// ---------------- the airdrop routes ----------------
// A side's route as it is: its own, else the usual one along the HQs' line. { x, z the drop zone's middle, y the plane's
// height there, from, to, agl, left, own, P the path the game flies }
const dropMost = () => S.playBound - PASS.inside;
let dropKept = [null, null], dropSent = null;   // (sent: let go of, shown there till the map has it)
function dropPath(team, own) {
  const m = Object.create(view.map, { saved: { value: { airdrop: team ? [null, own] : [own, null] } }, hqs: { value: S.hqs } });
  return passPath(m, team);
}
function dropOf(team) {
  const own = S.airdrop?.[team] ?? null, was = dropKept[team];
  if (was && was.rev === S.rev && was.map === view.map) return was;
  const hold = (v) => Math.max(-dropMost(), Math.min(dropMost(), round(v)));
  let P = dropPath(team, own);
  const none = P.drop[1] <= P.drop[0], u = P.route, pt = ([x, z]) => [hold(x), hold(z)];
  const h = S.hqs[team], q = S.hqs[1 - team];
  // (the usual one's height as it comes out: the second side's flies higher, both under the airship)
  const agl = () => Math.max(PASS.aglLeast, Math.min(PASS.aglMost, round((P.alt - Math.max(...dropLine(P, 10).map(([x, z]) => view.map.heightAt(x, z)))) / 5) * 5));
  const r = own ?? (none ? { from: pt([h.x, h.z]), to: pt([h.x + (q.x - h.x) * 0.6, h.z + (q.z - h.z) * 0.6]), agl: PASS.agl, left: false } : { from: pt(u.from), via: u.via.map(pt), to: pt(u.to), agl: agl(), left: u.left });
  if (none) P = dropPath(team, r);   // (the usual one has no room on this map: one to start from)
  return (dropKept[team] = { ...dropMid(P), y: P.at(P.drop[0], {}).y, none, from: r.from, via: r.via ?? [], to: r.to, agl: r.agl, left: r.left, own: !!own, P, rev: S.rev, map: view.map });
}
const dropMid = (P) => { const [x, z] = dropPoint(P, P.W.L / 2); return { x, z }; };
const dropPts = (r) => [r.from, ...r.via, r.to], dropOn = (r, pts) => ({ ...r, from: pts[0], via: pts.slice(1, -1), to: pts.at(-1) });
// one of its points (the k-th) or all of it moved, kept inside the combat area
function dropMoved(r, k, dx, dz) {
  const most = dropMost(), hold = (v) => Math.max(-most, Math.min(most, round(v))), pts = dropPts(r);
  if (k !== null) return dropOn(r, pts.map((p, i) => (i === k ? [hold(p[0] + dx), hold(p[1] + dz)] : p)));
  const fit = (d, c) => { const v = pts.map((p) => p[c]); return Math.max(-most - Math.min(...v), Math.min(most - Math.max(...v), round(d))); }, mx = fit(dx, 0), mz = fit(dz, 1);
  return dropOn(r, pts.map(([x, z]) => [x + mx, z + mz]));
}
const dropBack = (r) => dropOn(r, dropPts(r).reverse());
// change: the side's route -> the route it should have; null: the usual one again. Worked out as its turn comes (several quick ones)
function setDrop(team, change) {
  const p = { kind: 'drop', i: team };
  return edit(() => {
    if (!change && !S.airdrop?.[team]) return null;
    const next = change ? change(dropOf(team)) : null, all = [S.airdrop?.[0] ?? null, S.airdrop?.[1] ?? null];
    all[team] = next && { from: next.from, to: next.to, agl: next.agl, left: next.left, ...(next.via.length && { via: next.via }) };
    return { do: 'set', kind: 'level', airdrop: all.some(Boolean) ? all : null };
  }, p);
}
// drawn: the drop zone dashed on the ground, an arrow the way it's flown, the plane's way in the air over it
let dropLines = [];   // (each side's zone on the screen: pickAt)
function drawDrops(rings, knobs, texts) {
  dropLines = [];
  if (!dropsIn.checked) return;
  for (const team of [0, 1]) {
    const on = picked?.kind === 'drop' && picked.i === team, d = drag?.drop === team && drag.moved ? drag : dropSent?.drop === team ? dropSent : null, r = d ? d.r : dropOf(team);
    const P = d ? (d.P ??= dropPath(team, d.r)) : r.P, cls = `t${team}${on || same(hover, { kind: 'drop', i: team }) ? ' on' : ''}${d?.why ? ' bad' : ''}`;
    const at = (x, z, up = 0.5) => view.project(x, groundY(x, z) + up, z), air = [], o = {}, L = P.W.L, zone = dropLine(P, 4).map(([x, z]) => at(x, z)), pts = dropPts(r);
    const [bx, bz] = r.to, { hx: fx, hz: fz } = P.at(P.drop[1], o);
    const back = (side) => at(bx - fx * 14 - fz * side * 7, bz - fz * 14 + fx * side * 7);
    const line = screenPath(zone);
    rings.push([line, 'drop under'], [line, `drop ${cls}`], [screenPath([back(1), zone.at(-1), back(-1)]), `drop head ${cls}`]);
    for (let t = 0; t <= P.dur; t += 0.4) { P.at(t, o); air.push(view.project(o.x, o.y, o.z)); }
    rings.push([screenPath(air), `drop air ${cls}`]);
    for (const [k, [x, z]] of pts.entries()) {   // its points; the plane over each end, and how high
      const g = at(x, z), end = k === 0 ? 0 : k === pts.length - 1 ? 1 : -1;
      if (on && g) { knobs.push([g, 'ctrl']); gizmo.push({ axis: 'ctrl', k, a: g, b: g }); }
      if (end < 0) continue;
      P.at(P.drop[end], o); const up = view.project(x, o.y, z);
      if (g && up) rings.push([screenPath([g, up]), `drop post ${cls}`]);
      if (on && g) texts.push([{ x: g.x, y: g.y + 22 }, `${end ? 'last' : 'first'} jump · ${round(o.y - groundY(x, z))} m up`, 'readout']);
    }
    // between each two of them a dot to bend it by (a new point, as it's dragged)
    if (on && !d && pts.length < PASS.viaMost + 2) for (let k = 1; k < pts.length; k++) {
      const [x, z] = dropPoint(P, (P.W.knots[k - 1] + P.W.knots[k]) / 2), g = at(x, z);
      if (g) { knobs.push([g, 'mid']); gizmo.push({ axis: 'bend', k, x, z, a: g, b: g }); }
    }
    const m = dropMid(P), c = at(m.x, m.z);
    if (on && c) texts.push([{ x: c.x, y: c.y + 22 }, `${round(L)} m · ${(L / PASS.speed).toFixed(1)} s of jumping`, 'readout']);
    dropLines.push({ team, pts: zone, r, on, P });
  }
}
function dropAt(x, y) {
  for (const { team, pts } of dropLines) for (let k = 1; k < pts.length; k++) {
    const a = pts[k - 1], b = pts[k];
    if (!a || !b) continue;
    const dx = b.x - a.x, dy = b.y - a.y, t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1)));
    if (hypot(a.x + dx * t - x, a.y + dy * t - y) < 7) return { kind: 'drop', i: team };
  }
  return null;
}
function fillDrop(team, o) {
  const P = o.P;
  el('div', { id: 'ed-what', className: 'what', textContent: `${TEAMS[team]}’s airdrop` }, pickBox);
  el('div', { className: 'info', textContent: o.none ? 'none yet: the usual route has no room for a drop zone here. Move this one and it’s the side’s own' : `${o.own ? 'a route of its own' : 'the usual route, in past the middle of the map'} · the ramp opens ${round(P.drop[0])} s after the plane sets out` }, pickBox);
  const h = slider(pickBox, 'ed-drop-agl', 'Height', PASS.aglLeast, PASS.aglMost, 5, o.agl, ' m');
  h.onchange = () => { h.blur(); setDrop(team, (r) => ({ ...r, agl: Number(h.value) })); };
  h.parentElement.title = 'over the highest ground under the drop zone';
  const w = el('select', { id: 'ed-drop-turn', title: 'the way the plane banks once its drop zone is behind it', onchange() { this.blur(); setDrop(team, (r) => ({ ...r, left: this.value === '1' })); } });
  for (const [v, t] of [[0, 'Leaves to the right'], [1, 'Leaves to the left']]) el('option', { value: v, textContent: t }, w);
  w.value = o.left ? '1' : '0';
  pickBox.append(w);
  const acts = el('div', { className: 'grid' }, pickBox);
  button('Fly it back', () => setDrop(team, dropBack), acts, 'ed-drop-back').title = 'the same drop zone, flown the other way (R)';
  if (o.via.length) button('Straighten', () => setDrop(team, (r) => ({ ...r, via: [] })), acts, 'ed-drop-straight').title = 'without its bends (double-click one to take it away alone)';
  button('Frame', () => view.frame(posOf(picked), 60 + hypot(o.to[0] - o.from[0], o.to[1] - o.from[1]) * 0.8), acts, 'ed-frame');
  if (o.own) button('Usual route', () => setDrop(team, null), acts, 'ed-home').title = 'back to the one the game works out itself (H)';
}

function roadOp(d) { return { do: /^(base|town):/.test(d.road) ? 'adopt' : 'set', kind: 'road', uid: d.road, ctrl: d.ctrl }; }
function roadPick(d) {
  const stem = d.road.startsWith('base:') ? 'road' : d.road.startsWith('town:') ? 'street' : null;
  if (!stem) return undefined;
  const re = new RegExp(`^${stem}:(\\d+)$`), n = objs.roads.reduce((m, r) => (re.test(r.id) ? Math.max(m, Number(re.exec(r.id)[1]) + 1) : m), 0);
  return { kind: 'road', uid: `${stem}:${n}` };
}
function startRoad(mode) {   // false: a road · true: a bot path · 'street': a paved street in the town
  const again = !!drawing && drawing.street === (mode === 'street') && drawing.path === (mode === true);
  cancel();
  if (again) return; drawing = { path: mode === true, street: mode === 'street', ctrl: [], at: null }; picked = null;
  say(`Click the ground for each point of the ${mode === 'street' ? 'street (inside the town)' : mode ? 'path' : 'road'}; Enter to finish`, false); refresh();
}
// the roads a road runs on into, straight on at each of its ends, one after another until a flag, an HQ or a fork with no way straight on
// (a road drawn here is several stretches of one id, from junction to junction)
function alongRoad(o) {
  const out = new Map(), roads = objs.roads.filter((r) => r.road !== undefined && r.pts.length > 1), mine = roads.filter((r) => r.id === o.id), seen = new Set(mine);
  const near = (a, b) => hypot(a[0] - b[0], a[1] - b[1]) < 0.3, way = (a, b) => { const L = hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / L, (b[1] - a[1]) / L]; };
  const stops = [...S.flags, ...S.hqs];
  for (let line of mine.flatMap((r) => [r.pts, r.pts.slice().reverse()])) for (;;) {
    const end = line.at(-1), dir = way(line.at(-2), end);
    if (stops.some((f) => hypot(f.x - end[0], f.z - end[1]) < 12)) break;
    let best = null, most = 0.5;   // (within 60 degrees of straight on)
    for (const r of roads) for (const pts of [r.pts, r.pts.slice().reverse()]) {
      if (!near(pts[0], end)) continue;
      const d = way(pts[0], pts[1]), c = d[0] * dir[0] + d[1] * dir[1];
      if (c > most) { most = c; best = { r, pts }; }
    }
    if (!best || seen.has(best.r)) break;   // (its own next stretch, or been that way)
    seen.add(best.r); line = best.pts;
    if (best.r.id !== o.id) out.set(best.r.id, best.r);
  }
  return [...out.values()];
}
function finishRoad() {
  const d = drawing;
  if (!d || d.ctrl.length < 2) return say(`A ${d?.street ? 'street' : 'road'} needs at least two points`, true);
  drawing = { ...d, ctrl: [], at: null };   // (the next one)
  say(`Click the ground for each point of the next ${d.street ? 'street' : d.path ? 'path' : 'road'}; Esc ends`, false);
  if (d.street) return edit({ do: 'add', kind: 'road', street: true, ctrl: d.ctrl, half: (Number(document.querySelector('#ed-street-w').value) || 4) / 2 }, null);
  edit({ do: 'add', kind: 'road', ctrl: d.ctrl, path: d.path, ...(followIn2.checked && { follow: true }), ...(!d.path && Number(bridgeIn.value) > BRIDGE_W[0] && { width: Number(bridgeIn.value) }), ...(!d.path && firmIn.checked && { firm: true }), ...(!d.path && Number(roadIn.value) > ROAD_W[0] && { road: Number(roadIn.value) }) }, null);
}
function runTrial() {
  return serial(async () => {
    const rounds = Number(trialRounds.value), bots = Number(trialBots.value);
    trialOut.textContent = `Bots are playing it (a few seconds a round)…`;
    const out = await call('trial', { rev: S.rev, bots, rounds });
    if (!out.ok) { trialOut.textContent = ''; return say(out.error, true); }
    stuck = out.stuck; deaths = out.deaths ?? [];
    const bridges = out.bridges.filter((b) => b.vehicleSeconds > 0).length, wins = [0, 1].map((t) => out.rounds.filter((r) => r.winner === t).length);
    const pct = (v, all) => (all ? Math.round(v / all * 100) : 0);
    trialOut.replaceChildren(
      el('div', { textContent: `${out.bots} bots, ${out.rounds.length} × up to ${out.seconds} s: rounds won or ahead ${TEAMS[0]} ${wins[0]}, ${TEAMS[1]} ${wins[1]}${out.bots % 2 ? ` (odd: ${TEAMS[0]} has a bot more)` : ''}` }),
      ...out.rounds.map((r, i) => el('div', { textContent: `round ${i + 1}: ${r.tickets[0]} · ${r.tickets[1]} tickets, ${r.winner < 0 ? 'level' : `${TEAMS[r.winner]} ${r.ended ? 'won' : 'ahead'}`} at ${r.seconds} s` })),
      el('div', { textContent: 'flags held, North · South:' }),
      ...out.hold.map((h) => { const all = out.rounds.reduce((n, r) => n + r.seconds, 0); return el('div', { textContent: `  ${h.flag}${h.title ? ` ${h.title}` : ''}: ${pct(h.north, all)}% · ${pct(h.south, all)}%` }); }),
      el('div', { textContent: `stuck ${Math.round(out.stuckShare * 100)}% of the time, ${out.deaths.length} fell, ${bridges} of ${out.bridges.length} bridges driven over` }));
  });
}
const brushOp = () => {
  const r = brushR();
  if (brush.tool === 'scatter') return { do: 'scatter', kind: 'paint', what: paintIn.value, pts: brush.pts, r, density: Number(document.querySelector('#ed-density').value) || 2 };
  if (brush.tool === 'erase') return { do: 'erase', kind: 'paint', what: eraseAll.checked ? 'all' : paintIn.value, pts: brush.pts, r };
  return null;
};

// ---------------- the ground brush, at once ----------------
// A ground brush is drawn into the page's own copy of the map as it goes (brush.js, the same code the editor's process
// compiles it with), so nothing waits for the server: the drag is one stroke, as it always was, and holding the button
// still keeps dabbing where it is (REPEAT_AFTER, then every DAB ms, at REPEAT of the strength: raise and lower climb
// steadily, flatten, smooth and restore keep spreading). Let go and it's sent as one step for undo (a batch). The
// server's map replaces the page's copy when it comes; what it hasn't got yet (a stroke still on its way, the one under
// way) is drawn again on top of it. Only a preview: trees don't follow and the road texture isn't redrawn until then.
const SWAP = { raise: 'lower', lower: 'raise' };   // (Shift held as it goes down)
let shiftDown = false;
const DAB = 100, REPEAT_AFTER = 250, REPEAT = 0.2, STILL = 0.5, SPACING = 2, BATCH = 300;
let held = null;                 // the stroke under the button: { s (the path stroke), seen, last, moved, repeats: [{ at, amount }], timer }
let sentStrokes = [];            // strokes let go of but not yet in the map shown: { ops, answered }
let shownMap = null, fresh = null, pinned = null, baseH = null, baseHFor = null, onTop = false, regroundDue = false;
function baseGround() {
  if (baseH && baseHFor === S?.land) return;
  const want = S?.land;
  call('ground').then((out) => {
    if (!out.ok || want !== S?.land) return;
    const b = atob(out.heights), u = new Uint8Array(b.length);
    for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i);
    baseH = new Float32Array(u.buffer); baseHFor = want;
  });
}
function pinsOf(m) {   // what holds the ground under it (the server works these out from the map it compiles: near enough)
  const scatter = new Set([...m.trees.map((t) => t.boxId), ...m.props.filter((p) => p.support < 0 && ['fern', 'log', 'stump', 'rock_a', 'rock_b', 'rock_c'].includes(p.t)).map((p) => p.boxId)]);
  return pins(m, m.boxes.filter((b) => m.alive[b.id] && !scatter.has(b.id)));
}
function dab(m, op, pts, seen) {
  if (op.tool === 'restore' && (!baseH || baseH.length !== m.heights.length)) return null;   // (its ground hasn't come yet: the server's map will show it)
  pinned ??= pinsOf(m);
  return strokeOn(m, op, pts, seen, baseH, pinned);
}
function terrainChanged(rect) {
  const r = window.BF.renderer;
  if (r.map === view.map) r.updateTerrain(rect);
}
// the map shown changed, or a stroke sent was answered: the server's ground, and on it what it hasn't got yet
function syncGround() {
  const m = view?.map;
  if (!m?.heights) return;
  let redo = regroundDue;
  regroundDue = false;
  if (m !== shownMap) { shownMap = m; fresh = m.heights.slice(); pinned = null; onTop = false; redo = true; }
  const k = m.hash === S?.hash ? sentStrokes.findLastIndex((h) => h.answered) : -1;   // (answered and the newest map shown: in it, or undone since)
  if (k >= 0) { sentStrokes = sentStrokes.slice(k + 1); redo = true; }
  if (!redo || (!onTop && !sentStrokes.length && !held)) return;
  m.heights.set(fresh); onTop = false;
  const ops = sentStrokes.flatMap((h) => h.ops);
  for (const op of ops) dab(m, op, op.pts, new Map());
  if (held) {   // the one under way: its path (keeping its weights for the points to come), then its dabs
    held.seen = new Map();
    dab(m, held.s, held.s.pts, held.seen);
    for (const d of held.repeats) dab(m, { ...held.s, amount: d.amount }, [d.at], new Map());
  }
  onTop = ops.length > 0 || !!held;
  terrainChanged(null);
}
function heldOps() {
  const h = held, ops = [];
  for (let i = 0; i < h.s.pts.length; i += 200) ops.push({ ...h.s, pts: h.s.pts.slice(i, i + 200) });
  // dabs where it was held still: one stroke each (raise and lower add up, so one spot's run is one stroke, up to 20)
  for (const d of h.repeats) {
    const last = ops.at(-1);
    if ((h.s.tool === 'raise' || h.s.tool === 'lower') && last?.repeat && last.pts[0] === d.at && last.amount + d.amount <= 20) last.amount = Math.round((last.amount + d.amount) * 1000) / 1000;
    else ops.push({ ...h.s, pts: [d.at], amount: d.amount, repeat: true });
  }
  return ops.map(({ repeat, ...op }) => op);
}
function holdDown(at, swap = false) {
  syncGround();
  const m = view.map, tool = (swap && SWAP[brush.tool]) || brush.tool, amount = Number(document.querySelector('#ed-brush-a').value) || 2;
  const s = { do: 'stroke', kind: 'ground', tool, pts: [at], r: brushR(), amount, ...(tool === 'flatten' && { level: Math.round(m.heightAt(at[0], at[1]) * 1000) / 1000 }) };
  held = { s, seen: new Map(), last: at, moved: performance.now(), repeats: [], timer: setInterval(holdTick, DAB) };
  layDown([at]);
}
function layDown(pts) {   // more of the path
  const rect = dab(view.map, held.s, pts, held.seen);
  if (rect) { onTop = true; terrainChanged(rect); }
}
function holdMove(at) {
  const l = held.last, d = hypot(at[0] - l[0], at[1] - l[1]);
  if (d > STILL) held.moved = performance.now();
  if (d > SPACING && held.s.pts.length < 2000) { held.s.pts.push(at); held.last = at; layDown([at]); }
}
function holdTick() {
  if (!held) return;
  const now = performance.now();
  if (now - held.moved < REPEAT_AFTER) return;
  const at = brush?.at;
  if (at && hypot(at[0] - held.last[0], at[1] - held.last[1]) > STILL) { held.s.pts.push(at); held.last = at; layDown([at]); }   // (crept a little: there)
  if (held.repeats.length >= 3000) return;
  const amount = Math.max(0.05, Math.round(held.s.amount * REPEAT * 1000) / 1000), d = { at: held.last, amount };
  held.repeats.push(d);
  const rect = dab(view.map, { ...held.s, amount }, [d.at], new Map());
  if (rect) { onTop = true; terrainChanged(rect); }
}
function holdUp() {
  const h = held, ops = heldOps();
  clearInterval(h.timer); held = null;
  sendStrokes(ops);
}
// a ramp: pressed at one end, let go at the other; laid at once, then sent
let ramp = null;
function rampDown(at) { syncGround(); ramp = { a: at, b: at, ha: Math.round(view.map.heightAt(...at) * 1000) / 1000 }; }
function rampUp() {
  const R = ramp, m = view.map;
  ramp = null;
  if (hypot(R.b[0] - R.a[0], R.b[1] - R.a[1]) < 2) return say('Drag from one end of the ramp to the other', true);
  const op = { do: 'stroke', kind: 'ground', tool: 'ramp', pts: [R.a, R.b], r: brushR(), amount: 1, ends: [R.ha, Math.round(m.heightAt(...R.b) * 1000) / 1000] };
  const rect = dab(m, op, op.pts, new Map());
  if (rect) { onTop = true; terrainChanged(rect); }
  sendStrokes([op]);
}
function sendStrokes(ops) {
  const entry = { ops, answered: false };
  sentStrokes.push(entry);
  for (let i = 0; i < ops.length; i += BATCH) {
    const part = ops.slice(i, i + BATCH), last = i + BATCH >= ops.length;
    edit(part.length === 1 ? part[0] : { do: 'batch', kind: 'batch', ops: part }).then(() => {
      if (!last) return;
      entry.answered = true;   // (failed or not: the state now is the server's, and the newest map shows it)
      syncGround();
    });
  }
}
function cancel() {
  if (placing || drag || drawing || survey) say('');
  if (drag) unpreview();
  if (survey?.kind === 'sight' || sight) { sight = null; overlayOf.sight = 0; setOverlay(); }
  placing = null; drag = null; wanted = null; brush = null; drawing = null; survey = null;
  refresh();
}

// ---------------- what's drawn over the game ----------------
const layer = { rings: svg('g', {}, marks), gizmo: svg('g', {}, marks), labels: svg('g', {}, marks) };
let gizmo = [];

// An SVG path through projected points (null: behind the eye, the pen lifts), each segment clipped to the window and a
// margin. A ring round an eye near this view (the player camera's reach) projects to points far off the window, and
// unclipped its dashed path ran to ~800,000 px - a hundred thousand dashes rasterised every frame, more than the
// whole 3D frame cost.
const CLIP_M = 40;
function screenPath(pts) {
  const x0 = -CLIP_M, y0 = -CLIP_M, x1 = innerWidth + CLIP_M, y1 = innerHeight + CLIP_M;
  let d = '', ex = NaN, ey = NaN;   // where the pen is (NaN: up)
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    if (!a || !b) continue;
    // Liang-Barsky: the part of a-b inside the rectangle
    const dx = b.x - a.x, dy = b.y - a.y;
    let t0 = 0, t1 = 1, ok = true;
    for (const [p, q] of [[-dx, a.x - x0], [dx, x1 - a.x], [-dy, a.y - y0], [dy, y1 - a.y]]) {
      if (p === 0) { if (q < 0) { ok = false; break; } continue; }
      const t = q / p;
      if (p < 0) { if (t > t1) { ok = false; break; } if (t > t0) t0 = t; } else { if (t < t0) { ok = false; break; } if (t < t1) t1 = t; }
    }
    if (!ok) { ex = NaN; continue; }
    const sx = (a.x + dx * t0).toFixed(1), sy = (a.y + dy * t0).toFixed(1), fx = (a.x + dx * t1).toFixed(1), fy = (a.y + dy * t1).toFixed(1);
    if (sx !== ex || sy !== ey) d += `M${sx} ${sy}`;
    d += `L${fx} ${fy}`;
    ex = fx; ey = fy;
    if (t1 < 1) ex = NaN;   // (left the window: the next piece starts afresh)
  }
  if (pts.length === 1 && pts[0]) d = `M${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  return d;
}
function ringPath(x, z, r, n = 40) {
  const pts = [];
  for (let i = 0; i <= n; i++) { const a = i / n * 2 * PI, wx = x + cos(a) * r, wz = z + sin(a) * r; pts.push(view.project(wx, groundY(wx, wz) + 0.15, wz)); }
  return screenPath(pts);
}
function hullPath(x, z, yaw, type) {
  const { long, wide } = TYPE.get(type), fx = -sin(yaw), fz = -cos(yaw), y = groundY(x, z) + 0.2;
  const pts = [[long, wide], [long + 1.4, 0], [long, -wide], [-long, -wide], [-long, wide]].map(([f, s]) => view.project(x + fx * f - fz * s, y, z + fz * f + fx * s));
  return pts.every(Boolean) ? `${pts.map((p, k) => `${k ? 'L' : 'M'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join('')}Z` : '';
}
// a box's twelve edges, on screen
function boxPath([x0, y0, z0, x1, y1, z1]) {
  const c = [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]].map((p) => view.project(...p));
  let d = '';
  for (const [a, b] of [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]]) if (c[a] && c[b]) d += `M${c[a].x.toFixed(1)} ${c[a].y.toFixed(1)}L${c[b].x.toFixed(1)} ${c[b].y.toFixed(1)}`;
  return d;
}
// a box standing on a footprint of four world corners, its twelve edges on screen
function quadPath(q, y0, y1) {
  const c = [...q.map(([x, z]) => view.project(x, y0, z)), ...q.map(([x, z]) => view.project(x, y1, z))];
  let d = '';
  for (const [a, b] of [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]]) if (c[a] && c[b]) d += `M${c[a].x.toFixed(1)} ${c[a].y.toFixed(1)}L${c[b].x.toFixed(1)} ${c[b].y.toFixed(1)}`;
  return d;
}
// a footprint turned by deg about (px, pz), then shifted: its corners (shared/frames.js, as the server places it)
function turnedRect(r, deg, px, pz, dx, dz) {
  const f = frameAbout(deg * PI / 180, px, pz, dx, dz);
  return [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]].map(([x, z]) => [toWorldX(f, x, z), toWorldZ(f, x, z)]);
}
// a mast's fall paths at a pose: for each of its eight directions, each section's line along the ground (the mast
// breaks into sections that lie a little apart: shared/map.js towerLay, turned with the mast)
function fallPaths(o, at) {
  const t = { x: o.pivot[0] + at.dx, z: o.pivot[1] + at.dz, yaw: (degOf(at) + (o.deg0 ?? 0)) * PI / 180, lay: o.fall }, p = [0, 0, 0, 0, 0], out = [];
  for (let dir = 0; dir < 8; dir++) for (const s of o.fall[dir]) {
    const pts = [];
    for (let y = s.y0; ; y += 2.5) { const u = Math.min(y, s.y1 - 1e-3); towerLay(t, dir, u, p, true); pts.push([p[0], p[1]]); if (u >= s.y1 - 1e-3) break; }
    out.push(pts);
  }
  return out;
}
// an object where it is: its box, or a house turned off the axes as it stands
const objectPath = (o) => (o.pivot && (degOf(o.at) % 90 || o.deg0 !== undefined) ? houseAt(o, o.at, o.b[1]) : boxPath(o.b));
// a house (or a turnable thing) at another pose: its home footprint carried there
function houseAt(o, at, y0) {
  if (!o.pivot) return boxPath(o.b);
  const q = turnedRect(o.home, degOf(at) + (o.deg0 ?? 0), o.pivot[0], o.pivot[1], at.dx, at.dz);   // (deg0: a field lies turned at home)
  const y = y0 ?? groundY((q[0][0] + q[2][0]) / 2, (q[0][1] + q[2][1]) / 2), h = o.b[4] - o.b[1];
  return quadPath(q, y, y + h);
}
function shapeOf(kind, x, z, o) {
  if (kind === 'object') return o.move && drag?.house ? houseAt(o, drag.house) : objectPath(o);
  if (kind === 'paint') return ringPath(x, z, 1.2, 12);
  if (kind === 'mark') return ringPath(x, z, 30, 48);   // (roughly: the preview shows the real thing)
  if (kind === 'house') { const y = groundY(x, z); return quadPath(turnedRect([x - o.w / 2, z - o.d / 2, x + o.w / 2, z + o.d / 2], o.deg ?? 0, x, z, 0, 0), y, y + 3 * (o.storeys ?? 1)); }
  if (kind === 'flag') return ringPath(x, z, 12);
  if (kind === 'hq') return ringPath(x, z, 20);
  return hullPath(x, z, o.yaw, o.type);
}
function anchors() {
  const out = [];
  const add = (kind, i, x, y, z, text, cls) => {
    const p = view.project(x, y, z);
    if (p && p.x > -20 && p.y > -20 && p.x < innerWidth + 20 && p.y < innerHeight + 20) out.push({ kind, i, p, text, cls, far: hypot(x - view.pos[0], z - view.pos[2]) });
  };
  S.flags.forEach((f, i) => add('flag', i, f.x, f.y + 9.6, f.z, `${f.letter}${f.title ? ` ${f.title}` : ''}`, 'flag'));
  S.hqs.forEach((h, i) => add('hq', i, h.x, h.y + 4, h.z, `${TEAMS[i]} HQ`, `t${i}`));
  S.spawns.forEach((v, i) => { if (v.type !== 3) add('spawn', i, v.x, groundY(v.x, v.z) + 3.2, v.z, TYPE.get(v.type).name, `t${v.team} small`); });
  if (dropsIn.checked) for (const i of [0, 1]) { const o = dropOf(i); add('drop', i, o.x, groundY(o.x, o.z) + 4, o.z, `${TEAMS[i]} airdrop`, `t${i}`); }
  return out.sort((a, b) => b.far - a.far);
}

let labels = [];
// every asset marked: a dot on those too small on the screen to show their colour, on a canvas of its own (there may be thousands)
const dots = el('canvas', { id: 'ed-dots', hidden: true }, document.body), dotAt = { x: 0, y: 0, d: 0 };
function drawDots() {
  dots.hidden = !marksIn.checked || !objs;
  if (dots.hidden) return;
  const k = devicePixelRatio || 1, w = Math.round(innerWidth * k), h = Math.round(innerHeight * k), c = dots.getContext('2d'), r = window.BF.renderer, P = view.pos, px = innerHeight / (2 * Math.tan(view.fov / 2));
  if (dots.width !== w || dots.height !== h) { dots.width = w; dots.height = h; }
  c.setTransform(k, 0, 0, k, 0, 0); c.clearRect(0, 0, innerWidth, innerHeight);
  c.fillStyle = '#ff6a1a'; c.strokeStyle = 'rgba(0, 0, 0, 0.75)'; c.lineWidth = 1; c.beginPath();
  for (const o of objs.info) {
    const b = o?.b;
    if (!b || !Number.isFinite(b[0]) || leafy(o) || o.kind === 'field' || o.kind === 'piste') continue;
    const x = (b[0] + b[3]) / 2, y = (b[1] + b[4]) / 2, z = (b[2] + b[5]) / 2, d = hypot(x - P[0], y - P[1], z - P[2]);
    if (Math.max(b[3] - b[0], b[4] - b[1], b[5] - b[2]) * px > 14 * d || !r.project(x, y, z, dotAt) || dotAt.x < 0 || dotAt.y < 0 || dotAt.x > innerWidth || dotAt.y > innerHeight) continue;
    c.rect(dotAt.x - 2.5, dotAt.y - 2.5, 5, 5);
  }
  c.stroke(); c.fill();
}
function draw() {
  if (!S || !view.map) return;
  drawDots();
  syncGround();
  const rings = [], lines = [], knobs = [];
  gizmo = [];
  for (const uid of [...group, ...(picked?.kind === 'object' && itemOf(picked)?.joined || [])]) { const k = objIndex(uid); if (k >= 0 && !same({ kind: 'object', uid }, picked)) rings.push([objectPath(objs.info[k]), 'pick']); }
  if (hover && hover.kind !== 'road' && hover.kind !== 'drop' && !drag && !placing && has(hover) && !same(hover, picked)) {
    const o = itemOf(hover);
    rings.push([shapeOf(hover.kind, o.x, o.z, o), 'hover']);
  }
  if (placing?.at && placing.kind === 'piece') {
    for (const [x, z, deg, len] of pieceSpots()) { const R = pieceRect(placing.piece, pieceType(placing.piece).rect, len); rings.push([quadPath(turnedRect([x + R[0], z + R[1], x + R[2], z + R[3]], deg, x, z, 0, 0), groundY(x, z), groundY(x, z) + (/pole/.test(placing.piece) ? 7 : placing.piece === 'ammo' ? 0.8 : placing.piece === 'street' ? 5.4 : placing.piece === 'post' ? 4.2 : placing.piece === 'tor' ? 4 : placing.piece === 'knoll' ? 2.8 : placing.piece === 'ledge' ? 2.2 : 1.2)), placing.why ? 'bad' : 'pick']); }
  } else if (placing?.at) rings.push([shapeOf(placing.kind, placing.at[0], placing.at[1], { yaw: placing.yaw ?? yawFor(team), type: placing.type, w: placing.w, d: placing.d, deg: placing.deg, turns: placing.turns }), placing.why ? 'bad' : 'pick']);
  else if (drag?.moved && drag.p && has(drag.p)) {
    const o = itemOf(drag.p);
    rings.push([shapeOf(drag.p.kind, drag.at[0], drag.at[1], { ...o, yaw: drag.yaw }), drag.why ? 'bad' : 'pick']);
  } else if (picked && picked.kind !== 'road' && picked.kind !== 'drop' && has(picked)) {
    const o = itemOf(picked), [x, y, z] = posOf(picked), c = view.project(x, y + 0.3, z);
    rings.push([shapeOf(picked.kind, x, z, o), 'pick']);
    if (c && o.type !== 3 && (picked.kind !== 'object' || o.move)) {
      const L = hypot(x - view.pos[0], y - view.pos[1], z - view.pos[2]) * 0.14;
      for (const axis of [0, 2]) {
        const e = view.project(x + (axis === 0 ? L : 0), y + 0.3, z + (axis === 2 ? L : 0));
        if (!e) continue;
        lines.push([c, e, axis === 0 ? 'ax' : 'az']); knobs.push([e, axis === 0 ? 'ax' : 'az']);
        gizmo.push({ axis, a: c, b: e });
      }
      knobs.push([c, 'mid']);
      gizmo.unshift({ axis: 1, a: c, b: c });
      if (picked.kind === 'spawn') {
        const e = view.project(x - sin(o.yaw) * L * 1.4, y + 0.3, z - cos(o.yaw) * L * 1.4);
        if (e) { lines.push([c, e, 'turner']); knobs.push([e, 'turner']); gizmo.unshift({ axis: 'turn', a: e, b: e }); }
      }
      if (picked.kind === 'object' && o.move?.turns) {   // the white knob points where its front (-z at home) faces: a house any way, the rest by quarters
        const a = (degOf(drag?.house && same(drag.p, picked) ? drag.house : o.at) + (o.knob ?? 0)) * PI / 180, e = view.project(x - sin(a) * L * 1.4, y + 0.3, z - cos(a) * L * 1.4);
        if (e) { lines.push([c, e, 'turner']); knobs.push([e, 'turner']); gizmo.unshift({ axis: 'turn', a: e, b: e }); }
      }
    }
  }
  const line = (pts, y = 0.3) => screenPath(pts.map(([x, z]) => view.project(x, groundY(x, z) + y, z)));
  // a radio mast's fall lines: the eight ways it can come down, each section where it would lie (picked, dragged, hovered)
  const fallOf = (p, at, cls) => { const o = p?.kind === 'object' && itemOf(p); if (o?.fall && o.pivot) for (const pts of fallPaths(o, at ?? o.at)) rings.push([line(pts, 0.4), cls]); };
  if (picked) fallOf(picked, drag?.house && same(drag.p, picked) ? drag.house : null, 'fall');
  if (hover && !drag && !placing && has(hover) && !same(hover, picked)) fallOf(hover, null, 'fall dim');
  if (objs?.roads) {
    for (const r of objs.roads) if (r.path || same(picked, { kind: 'road', uid: r.id }) || same(hover, { kind: 'road', uid: r.id })) rings.push([r.pts.length === 1 ? ringPath(r.pts[0][0], r.pts[0][1], r.half) : line(r.pts), same(picked, { kind: 'road', uid: r.id }) ? (drag?.road === r.id && drag.moved ? 'hover road' : 'pick road') : r.path ? 'path' : 'hover']);
    if (routesIn.checked) for (const q of objs.routes) if (q.pts) rings.push([line(q.pts, 0.6 + q.team * 0.3), `route t${q.team}`]);
    const p = picked?.kind === 'road' && roadOf(picked.uid), dragged = drag?.road && drag.moved && drag.road === picked?.uid;
    if (dragged) rings.push([line(spline(drag.ctrl)), drag.why ? 'bad road' : 'pick road']);   // where it will run (the old line stays under it)
    if (p?.ctrl || p?.fit) (dragged ? drag.ctrl : p.ctrl ?? p.fit).forEach(([x, z], k) => { const c = view.project(x, groundY(x, z) + 0.3, z); if (c) { knobs.push([c, 'ctrl']); gizmo.push({ axis: 'ctrl', k, a: c, b: c }); } });
  }
  const texts = [];
  drawDrops(rings, knobs, texts);
  if (deathsIn.checked) {
    for (const [x, z] of stuck) { const c = view.project(x, groundY(x, z) + 0.5, z); if (c) knobs.push([c, 'stuck']); }
    for (const [team, x, z] of deaths) { const c = view.project(x, groundY(x, z) + 0.5, z); if (c) knobs.push([c, `fell t${team}`]); }
  }
  if (survey?.kind === 'measure') {   // each leg's length, and the whole, along the ground and as the crow flies
    const pts = survey.at ? [...survey.pts, survey.at] : survey.pts;
    if (pts.length > 1) rings.push([line(pts, 0.4), 'measure']);
    let flat = 0, walk = 0;
    for (let k = 1; k < pts.length; k++) {
      const [ax, az] = pts[k - 1], [bx, bz] = pts[k], d = hypot(bx - ax, bz - az);
      for (let n = Math.max(1, Math.ceil(d / 2)), i = 0; i < n; i++) { const t0 = i / n, t1 = (i + 1) / n; walk += hypot(d / n, groundY(ax + (bx - ax) * t1, az + (bz - az) * t1) - groundY(ax + (bx - ax) * t0, az + (bz - az) * t0)); }
      flat += d;
      const mx = (ax + bx) / 2, mz = (az + bz) / 2, c = view.project(mx, groundY(mx, mz) + 1, mz);
      if (c && d > 3) texts.push([c, `${d.toFixed(0)} m`, 'measure']);
    }
    for (const [x, z] of survey.pts) { const c = view.project(x, groundY(x, z) + 0.4, z); if (c) knobs.push([c, 'ctrl']); }
    if (pts.length > 1) {
      const [x, z] = pts.at(-1), c = view.project(x, groundY(x, z) + 0.4, z), dh = groundY(x, z) - groundY(...pts[0]);
      if (c) texts.push([{ x: c.x, y: c.y + 22 }, `${flat.toFixed(0)} m · ${walk.toFixed(0)} m on foot · ${dh >= 0 ? '+' : ''}${dh.toFixed(1)} m`, 'readout']);
    }
  }
  if (band) { const { x0, y0, x1, y1 } = band; rings.push([`M${x0} ${y0}H${x1}V${y1}H${x0}Z`, 'band']); }
  if (ramp) {
    const { a, b, ha } = ramp, d = hypot(b[0] - a[0], b[1] - a[1]), hb = view.map.heightAt(...b);
    rings.push([line([a, b], 0.4), 'measure']);
    const c = view.project(b[0], groundY(...b) + 0.4, b[1]);
    if (c && d > 1) texts.push([{ x: c.x, y: c.y + 22 }, `${d.toFixed(0)} m · ${hb - ha >= 0 ? '+' : ''}${(hb - ha).toFixed(1)} m · ${(Math.abs(hb - ha) / d * 100).toFixed(0)}% grade`, 'readout']);
  }
  if (sight) { const [x, z] = sight.at, c = view.project(x, groundY(x, z) + Number(eyeIn.value), z); if (c) knobs.push([c, 'eye']); }
  let readout = null;
  if (brush?.at) {
    const [x, z] = brush.at, r = brushR();
    rings.push([ringPath(x, z, r), 'brush']);
    if (groundTool()) {   // the full-strength core (brush.js: the weight falls off from 35% of the radius) and the height there
      rings.push([ringPath(x, z, r * 0.35, 24), 'brush core']);
      const h = view.map.heightAt(x, z), c = view.project(x, groundY(x, z) + 0.15, z), tool = held?.s.tool ?? ((shiftDown && SWAP[brush.tool]) || brush.tool);
      if (c) readout = [c, `${h < 0 ? `${(-h).toFixed(1)} m under water` : `${h.toFixed(1)} m`}${held?.s.tool === 'flatten' ? ` → ${held.s.level.toFixed(1)}` : ''}${tool !== brush.tool ? ` · ${tool}` : ''}`];
    }
  }
  if (drawing) { const pts = drawing.at ? [...drawing.ctrl, drawing.at] : drawing.ctrl; rings.push([line(pts), 'pick']); for (const [x, z] of drawing.ctrl) { const c = view.project(x, groundY(x, z) + 0.3, z); if (c) knobs.push([c, 'ctrl']); } }
  const P = view.player;
  if (survey?.kind === 'camera' && survey.down && survey.at) rings.push([line([survey.down, survey.at], 0.4), 'measure']);
  if (P && P.mode !== 'look') {   // the eye, the way it looks and its frustum out to 60 m
    const [e, ...q] = view.playerFrustum(60).map((p) => view.project(...p)), on = P.mode ? 'cam' : 'cam off';
    let d = '';
    for (let k = 0; k < 4; k++) d += screenPath([e, q[k]]) + screenPath([q[k], q[(k + 1) % 4]]);
    rings.push([d, on]);
    if (e) knobs.push([e, 'eye']);
  }
  if (P?.mode === 'cull') {   // how far the game reaches from it: trees, the shadow map (round its middle, 35 m ahead), furniture in whole houses
    const r = window.BF.renderer, [x, , z] = P.pos, fx = -sin(P.yaw), fz = -cos(P.yaw);
    const reach = [[x, z, r.q?.treeDist ?? 0, 'trees'], [x, z, r.q?.bushDist ?? 0, 'bushes'], [x + fx * 35, z + fz * 35, 72, 'shadows'], [x, z, 30, 'furniture']];
    for (const [cx, cz, R, what] of reach) {
      if (!R) continue;
      rings.push([ringPath(cx, cz, R, R > 100 ? 120 : 48), `reach ${what}`]);
      const tx = cx + fx * R, tz = cz + fz * R, c = view.project(tx, groundY(tx, tz) + 1, tz);
      if (c) texts.push([c, `${what} ${R} m`, 'reach']);
    }
  }
  if (P?.mode === 'look' && P.aspect) {   // the player's screen, where it's narrower than this window (the frustum culled with)
    const cs = { w: innerWidth, h: innerHeight }, w = cs.h * P.aspect;
    if (w < cs.w - 2) { const x0 = (cs.w - w) / 2; rings.push([`M${x0} 0V${cs.h}M${x0 + w} 0V${cs.h}`, 'cam']); }
  }
  camInfo();
  labels = anchors();
  layer.rings.replaceChildren(...rings.map(([d, cls]) => svg('path', { d, class: cls })));
  layer.gizmo.replaceChildren(...lines.map(([a, b, cls]) => svg('line', { x1: a.x, y1: a.y, x2: b.x, y2: b.y, class: cls })),
    ...knobs.map(([p, cls]) => svg('circle', { cx: p.x, cy: p.y, r: cls === 'mid' ? 5 : cls === 'stuck' ? 3.5 : cls.startsWith('fell') ? 2.5 : 7, class: cls })));
  layer.labels.replaceChildren(...labels.map((l) => {
    const t = svg('text', { x: l.p.x, y: l.p.y, class: `${l.cls}${same(l, picked) ? ' on' : ''}` });
    t.textContent = l.text;
    return t;
  }), ...(readout ? [Object.assign(svg('text', { x: readout[0].x, y: readout[0].y + 26, class: 'readout' }), { textContent: readout[1] })] : []),
    ...texts.map(([p, t, cls]) => Object.assign(svg('text', { x: p.x, y: p.y, class: cls }), { textContent: t })));
  drawOverviewMarks();
}
const same = (a, b) => !!a && !!b && a.kind === b.kind && a.i === b.i && a.uid === b.uid;

function gizmoAt(x, y) {
  for (const g of gizmo) {
    const dx = g.b.x - g.a.x, dy = g.b.y - g.a.y, L = dx * dx + dy * dy;
    // an axis is taken by its outer part: the middle is free movement
    const t = L ? Math.max(0.3, Math.min(1, ((x - g.a.x) * dx + (y - g.a.y) * dy) / L)) : 0;
    if (hypot(g.a.x + dx * t - x, g.a.y + dy * t - y) < 11) return g;
  }
  return null;
}
function pickAt(x, y) {
  let best = null, bestD = 22;
  for (const l of labels) { const d = hypot(l.p.x - x, (l.p.y - 4 - y) * 1.6); if (d <= bestD) { best = l; bestD = d; } }
  if (best) return { kind: best.kind, i: best.i };
  const line = dropAt(x, y);
  if (line) return line;
  const hit = view.hit(x, y);
  if (hit?.box) {
    const i = view.map.flags.findIndex((f) => f.poleId === hit.box.id || f.baseId === hit.box.id);
    if (i >= 0 && i < S.flags.length) return { kind: 'flag', i };
  }
  // what's dug, and the rock: their boxes are the live map's alone; a shell hole has none
  const earth = !objs || !hit ? -1 : hit.box?.trench !== undefined ? objs.trenches[hit.box.trench] : hit.box?.outcrop !== undefined ? objs.outcrops[hit.box.outcrop] : hit.box?.garden !== undefined ? objs.walls[hit.box.garden] : hit.box ? -1 : objs.shellHoles[view.map.shellHoles.findIndex((h) => hypot(h.x - hit.at[0], h.z - hit.at[2]) < h.r)] ?? -1;
  if (earth >= 0) return { kind: 'object', uid: objs.uids[earth] };
  if (hit?.box && objs && objs.boxes[hit.box.id] >= 0) {
    const k = objs.boxes[hit.box.id];
    if (!S.flags.some((f) => hypot(f.x - hit.at[0], f.z - hit.at[2]) < 2)) return { kind: 'object', uid: objs.uids[k] };
  }
  const at = hit?.at ?? view.ground(x, y);
  if (!at) return null;
  const within = (list, r) => list.findIndex((o) => hypot(o.x - at[0], o.z - at[2]) < r);
  const s = S.spawns.findIndex((v) => v.type !== 3 && hypot(v.x - at[0], v.z - at[2]) < TYPE.get(v.type).long);
  if (s >= 0) return { kind: 'spawn', i: s };
  const f = within(S.flags, 2.5);
  if (f >= 0) return { kind: 'flag', i: f };
  const h = within(S.hqs, 4);
  if (h >= 0) return { kind: 'hq', i: h };
  // what has no box: bushes, ferns, wire, fields
  if (!objs) return null;
  const m = view.map;
  let own = -1, ownD = 2.2;
  const near = (list, owners, r) => list.forEach((e, i) => { const d = hypot(e.x - at[0], e.z - at[2]) - r(e); if (owners[i] >= 0 && d < ownD) { ownD = d; own = owners[i]; } });
  if (treesIn.checked) near(m.bushes, objs.bushes, (e) => e.r * 0.7);
  near(m.props, objs.props, (e) => (e.t === 'fern' && !treesIn.checked ? -9 : e.t === 'fence' ? 1.2 : 0.3)); near(m.wires, objs.wires, () => 1.5);
  if (own < 0) m.plots.forEach((q, i) => { const a = at[0] - q.x, b = at[2] - q.z; if (objs.plots[i] >= 0 && Math.abs(a * q.ux + b * q.uz) < q.hx && Math.abs(b * q.ux - a * q.uz) < q.hz) own = objs.plots[i]; });
  if (own >= 0) return { kind: 'object', uid: objs.uids[own] };
  // a road: near enough its line
  let road = null, rd = 3;   // (a street: from its kerb, so a wide one or the square's paving is picked anywhere on it)
  for (const r of objs.roads) {
    const off = r.street ? r.half - 2 : r.over ? r.over - ROAD_W[0] / 2 : 0;
    if (r.pts.length === 1) { const d = hypot(r.pts[0][0] - at[0], r.pts[0][1] - at[2]) - off; if (d < rd) { rd = d; road = r.id; } }
    for (let k = 1; k < r.pts.length; k++) {
      const [ax, az] = r.pts[k - 1], [bx, bz] = r.pts[k], dx = bx - ax, dz = bz - az, L = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((at[0] - ax) * dx + (at[2] - az) * dz) / L)), d = hypot(ax + dx * t - at[0], az + dz * t - at[2]) - off;
      if (d < rd) { rd = d; road = r.id; }
    }
  }
  return road ? { kind: 'road', uid: road } : null;
}

// the band let go: every object whose middle is inside it joins the group (Shift held: added to it)
function bandUp() {
  const { x0, y0, x1, y1 } = band;
  band = null;
  if (Math.abs(x1 - x0) < 6 && Math.abs(y1 - y0) < 6) return;
  const [lx, hx, ly, hy] = [Math.min(x0, x1), Math.max(x0, x1), Math.min(y0, y1), Math.max(y0, y1)];
  for (const o of objs?.info ?? []) {
    if (!o || !Number.isFinite(o.b[0]) || (!treesIn.checked && leafy(o))) continue;
    const c = view.project((o.b[0] + o.b[3]) / 2, (o.b[1] + o.b[4]) / 2, (o.b[2] + o.b[5]) / 2);
    if (c && c.x >= lx && c.x <= hx && c.y >= ly && c.y <= hy && !group.includes(o.uid)) group.push(o.uid);
  }
  if (picked?.kind === 'object' && !group.includes(picked.uid)) group.unshift(picked.uid);
  picked = group.length ? { kind: 'object', uid: group.at(-1) } : null;
  say(group.length ? `${group.length} picked: drag one to move them all, Del takes them away` : '');
  refresh();
}
// Ctrl/Cmd C copies what's picked (a vehicle, a flag, catalogue houses), V puts it down under the pointer, D a copy
// beside it. A map's own house copies as it was built (a copy of a copy is one of the same original).
function copyable(p) {
  const o = itemOf(p);
  if (!o) return null;
  if (p.kind === 'spawn' && o.type !== 3) return { kind: 'spawn', type: o.type, team: o.team, yaw: o.yaw, x: o.x, z: o.z };
  if (p.kind === 'flag') return { kind: 'flag', x: o.x, z: o.z };
  if (p.kind === 'object' && o.house) { const [x, , z] = posOf(p); return { kind: 'house', house: o.house, deg: degOf(o.at), x, z }; }
  if (p.kind === 'object' && o.kind === 'house') { const [x, , z] = posOf(p); return { kind: 'house', copy: o.copy ?? p.uid, deg: degOf(o.at), x, z }; }   // (the map's own: a copy of it as it was built)
  if (p.kind === 'object' && (o.piece || o.like)) { const at = o.piece ? [o.at.dx, o.at.dz] : [posOf(p)[0], posOf(p)[2]]; return { kind: 'piece', piece: o.piece ?? o.like, x: at[0], z: at[1], deg: ((round(degOf(o.at) + (o.knob ?? 0)) % 360) + 360) % 360, ...(o.len && { len: o.len }) }; }
  if (p.kind === 'object' && o.mark) return { kind: 'mark', mark: o.mark, x: o.pivot[0] + o.at.dx, z: o.pivot[1] + o.at.dz };   // (its middle, as it's put down)
  return null;
}
function copy() {
  const items = (group.length > 1 ? group.map((uid) => ({ kind: 'object', uid })) : picked ? [picked] : []).map(copyable).filter(Boolean);
  if (!items.length) return say(picked ? 'Only vehicles, flags, houses, fences, wire, lights, poles and landmarks from the catalogue can be copied' : 'Pick something to copy', true);
  const cx = items.reduce((s, q) => s + q.x, 0) / items.length, cz = items.reduce((s, q) => s + q.z, 0) / items.length;
  clip = items.map((q) => ({ ...q, x: q.x - cx, z: q.z - cz }));
  say(`Copied ${items.length === 1 ? 'it' : `${items.length}`}: Ctrl/Cmd V puts it down under the pointer`);
}
function paste(at) {
  if (!clip) return say('Nothing copied yet (Ctrl/Cmd C)', true);
  if (!at) return say('Point at the ground to put it down', true);
  const ops = clip.map((q) => {
    const x = round(at[0] + q.x), z = round(at[1] + q.z);
    if (q.kind === 'spawn') return { do: 'add', kind: 'spawn', x, z, type: q.type, team: q.team, yaw: q.yaw };
    if (q.kind === 'flag') return { do: 'add', kind: 'flag', x, z };
    if (q.kind === 'piece') return { do: 'add', kind: 'piece', piece: q.piece, x: at[0] + q.x, z: at[1] + q.z, deg: q.deg, ...(q.len && { len: q.len }) };
    if (q.kind === 'mark') return { do: 'add', kind: 'mark', mark: q.mark, x, z };
    return q.copy ? { do: 'add', kind: 'house', copy: q.copy, x, z, deg: q.deg } : { do: 'add', kind: 'house', house: q.house, x, z, deg: q.deg };
  });
  edit(ops.length === 1 ? ops[0] : { do: 'batch', kind: 'batch', ops }, null);
}
function duplicate() {
  const was = clip;
  copy();
  if (clip && clip !== was) { const p = picked && posOf(picked), r = view.right(); if (p) paste([p[0] + r[0] * 12, p[2] + r[2] * 12]); }
  clip = was ?? clip;
}
// a group dragged: each by the same distance in its own steps, one step for undo
function groupMove(d, o) {
  const ddx = d.house.dx - o.at.dx, ddz = d.house.dz - o.at.dz;
  const ops = group.map((uid) => objs.info[objIndex(uid)]).filter((q) => q?.move).map((q) => { const k = q.move.step; return { do: 'move', kind: 'object', uid: q.uid, ...q.at, dx: Math.round((q.at.dx + ddx) / k) * k, dz: Math.round((q.at.dz + ddz) / k) * k }; });
  return { do: 'batch', kind: 'batch', ops };
}
// ---------------- pointer ----------------
function orbitPoint() {
  if (picked && has(picked)) return posOf(picked);
  return view.ground(innerWidth / 2, innerHeight / 2) ?? view.pos.map((v, i) => v + view.forward()[i] * 50);
}
surface.addEventListener('contextmenu', (e) => e.preventDefault());
surface.addEventListener('pointerdown', (e) => {
  if (!S || !view) return;
  document.activeElement?.blur?.();
  pointer.buttons = e.buttons;
  try { surface.setPointerCapture(e.pointerId); } catch { /* a scripted pointer */ }
  const { clientX: x, clientY: y } = e;
  if (e.pointerType === 'touch') {
    fingers.set(e.pointerId, { x, y });
    if (fingers.size === 2) { abandon(); pinch = { ...twoFingers(), round: orbitPoint() }; return; }
    if (fingers.size > 2 || pinch) return;
  }
  if (e.button === 2) { camDrag = { x, y, round: null }; return; }   // right looks, left picks, drags and places
  if (e.button === 1 || (e.button === 0 && e.altKey)) { e.preventDefault(); camDrag = { x, y, round: orbitPoint() }; return; }
  if (e.button !== 0) return;
  if (brush) { const at = view.ground(x, y); if (at) { brush.at = [at[0], at[2]]; if (brush.tool === 'ramp') rampDown(brush.at); else if (groundTool()) holdDown(brush.at, e.shiftKey); else brush.pts = [[at[0], at[2]]]; } return; }
  if (drawing) { const at = view.ground(x, y); if (at) drawing.ctrl.push([round(at[0]), round(at[2])]); return; }
  if (survey) {
    const at = view.ground(x, y);
    if (!at) return;
    if (survey.kind === 'measure') { survey.pts.push([at[0], at[2]]); return; }
    if (survey.kind === 'camera') { survey.down = [at[0], at[2]]; survey.at = survey.down; return; }
    sightFrom([at[0], at[2]]); return;
  }
  const cg = picked?.kind === 'road' && gizmoAt(x, y);
  if (cg?.axis === 'ctrl') { const r = roadOf(picked.uid); drag = { road: picked.uid, k: cg.k, ctrl: (r.ctrl ?? r.fit).map((p) => p.slice()), moved: false, x, y }; return; }
  if (placing) {
    const at = view.ground(x, y);
    if (!at) return;
    if (placing.kind === 'piece') { placing.from = placing.at = [at[0], at[2]]; return; }   // (put down as the button's let go)
    placing.at = [round(at[0] / SNAP) * SNAP, round(at[2] / SNAP) * SNAP];
    const was = placing, op = placingOp();
    edit(op, (out) => {
      return op.kind === 'house' || op.kind === 'paint' || op.kind === 'mark' ? null : { kind: op.kind, i: out[`${op.kind}s`].length - 1 };
    });
    return;
  }
  const g = picked && !e.shiftKey && gizmoAt(x, y), p = g ? picked : pickAt(x, y);   // (Shift-click picks, never grabs a handle)
  if (e.shiftKey && !g && p?.kind === 'object') {   // Shift-click: one more (or one fewer) in the group
    if (picked?.kind === 'object' && !group.includes(picked.uid)) group.push(picked.uid);
    const at = group.indexOf(p.uid);
    if (at >= 0) group.splice(at, 1); else group.push(p.uid);
    picked = group.length ? { kind: 'object', uid: group.at(-1) } : null; refresh(); return;
  }
  if (!g && !(p?.kind === 'object' && group.includes(p.uid)) && !(!p && e.shiftKey)) group = [];
  if (!p) band = { x0: x, y0: y, x1: x, y1: y };   // on nothing: a band round several
  picked = p ?? (e.shiftKey ? picked : null);
  refresh();
  if (p?.kind === 'drop') {   // its points one by one, a new one between two of them, or all of it by its name or the line
    const o0 = itemOf(p), at = view.ground(x, y), bend = g?.axis === 'bend', o = bend ? dropOn(o0, dropPts(o0).toSpliced(g.k, 0, [round(g.x), round(g.z)])) : o0;
    if (at) drag = { drop: p.i, k: bend || g?.axis === 'ctrl' ? g.k : null, was: o, r: o, grab: at, x, y, moved: false, why: null, P: null };
    return;
  }
  if (!p || p.kind === 'road' || itemOf(p).type === 3 || (p.kind === 'object' && !itemOf(p).move)) return;
  const o = itemOf(p), py = posOf(p)[1], grab = view.plane(x, y, py), c = posOf(p);
  drag = { house: p.kind === 'object' ? { ...o.at } : null, p, axis: g ? g.axis : 1, x, y, py, grab, from: [o.x ?? c[0], o.z ?? c[2]], at: [o.x ?? c[0], o.z ?? c[2]], yaw: o.yaw, yaw0: o.yaw, moved: false, why: null };
});
surface.addEventListener('pointermove', pointerMoved);
function pointerMoved(e) {
  if (!S || !view) return;
  const { clientX: x, clientY: y } = e;
  if (e.pointerType === 'touch' && fingers.has(e.pointerId)) {
    fingers.set(e.pointerId, { x, y });
    if (pinch && fingers.size === 2) {   // two fingers: drag orbits, pinch moves in and out
      const now = twoFingers();
      view.orbit(pinch.round, now.x - pinch.x, now.y - pinch.y);
      view.dolly(now.x, now.y, (now.d - pinch.d) * 0.25);
      pinch = { ...now, round: pinch.round };
      return;
    }
    if (pinch) return;
  }
  pointer.x = x; pointer.y = y; pointer.buttons = e.buttons;
  if (band) { band.x1 = x; band.y1 = y; return; }
  if (camDrag) {
    if (camDrag.round) view.orbit(camDrag.round, x - camDrag.x, y - camDrag.y); else view.look(x - camDrag.x, y - camDrag.y);
    camDrag.x = x; camDrag.y = y;
    return;
  }
  if (survey) { const at = view.ground(x, y); survey.at = at ? [at[0], at[2]] : null; return; }
  if (brush || drawing) {
    const at = view.ground(x, y);
    if (brush && at) { brush.at = [at[0], at[2]]; if (ramp && e.buttons & 1) ramp.b = brush.at; else if (held && e.buttons & 1) holdMove(brush.at); else if (brush.pts && e.buttons & 1) { const l = brush.pts.at(-1); if (hypot(at[0] - l[0], at[2] - l[1]) > 2 && brush.pts.length < 200) brush.pts.push([at[0], at[2]]); } }
    if (drawing && at) drawing.at = [round(at[0]), round(at[2])];
    return;
  }
  if (drag?.road) {
    const at = view.ground(x, y);
    if (at && hypot(x - drag.x, y - drag.y) > 3) { drag.moved = true; drag.ctrl[drag.k] = [round(at[0]), round(at[2])]; ask(drag, roadOp(drag)); }
    return;
  }
  if (drag?.drop !== undefined) {
    const at = view.ground(x, y);
    if (at && (drag.moved || hypot(x - drag.x, y - drag.y) > 3)) {
      const r = dropMoved(drag.was, drag.k, at[0] - drag.grab[0], at[2] - drag.grab[2]);
      drag.moved = true; drag.r = r; drag.P = null; drag.why = dropFault(r, S.playBound); if (!drag.why) drag.good = r;
      say(drag.why ? drag.why[0].toUpperCase() + drag.why.slice(1) : '', !!drag.why);
    }
    return;
  }
  if (placing) {
    const at = view.ground(x, y);
    if (!at) return;
    if (placing.kind === 'piece') { placing.at = [at[0], at[2]]; aimPlacing(); return; }
    const next = [round(at[0] / SNAP) * SNAP, round(at[2] / SNAP) * SNAP];
    if (!placing.at || next[0] !== placing.at[0] || next[1] !== placing.at[1]) { placing.at = next; aimPlacing(); }
    return;
  }
  if (!drag) { hover = pickAt(x, y); return; }
  if (!drag.moved && hypot(x - drag.x, y - drag.y) < 4) return;
  const to = view.plane(x, y, drag.py);
  if (!to || !drag.grab) return;
  const { kind, i } = drag.p;
  if (drag.axis === 'turn') {
    const dx = to[0] - drag.from[0], dz = to[2] - drag.from[1];
    if (abs(dx) + abs(dz) < 0.2) return;
    if (drag.house) {   // a house: any angle, snapping to 15 degrees (Shift: 1); a turnable thing: quarter turns
      const free = itemOf(drag.p).move.free, step = free ? (e.shiftKey ? 1 : 15) : 90, knob = itemOf(drag.p).knob ?? 0;   // (knob: how far its front is turned at home)
      const deg = ((round((atan2(-dx, -dz) * 180 / PI - knob) / step) * step) % 360 + 360) % 360, next = free ? { deg } : { turns: deg / 90 };
      if (drag.moved && (free ? deg === degOf(drag.house) : next.turns === drag.house.turns)) return;
      drag.moved = true; drag.house = joined(itemOf(drag.p), { ...itemOf(drag.p).at, ...next });
      return ask(drag, { do: 'move', kind: 'object', uid: drag.p.uid, ...drag.house });
    }
    const by = wrap(atan2(-dx, -dz) - drag.yaw0), yaw = e.shiftKey ? wrap(drag.yaw0 + by) : wrap(drag.yaw0 + round(by / TURN) * TURN);
    if (drag.moved && yaw === drag.yaw) return;
    drag.moved = true; drag.yaw = yaw;
    ask(drag, { do: 'turn', kind, i, yaw });
    return;
  }
  const step = drag.house ? itemOf(drag.p).move.step : 0, grid = drag.house ? (e.shiftKey ? step : Math.max(step, SNAP)) : e.shiftKey ? FINE : SNAP, snap = (v) => round(v / grid) * grid;
  const at = [drag.axis === 2 ? drag.from[0] : drag.from[0] + snap(to[0] - drag.grab[0]), drag.axis === 0 ? drag.from[1] : drag.from[1] + snap(to[2] - drag.grab[2])];
  if (drag.moved && at[0] === drag.at[0] && at[1] === drag.at[1]) return;
  drag.moved = true; drag.at = at;
  if (drag.house) {
    const o = itemOf(drag.p);
    const k = o.move.step, q = (v) => round(v / k) * k;
    drag.house = { ...o.at, dx: q(o.at.dx + snap(at[0] - drag.from[0])), dz: q(o.at.dz + snap(at[1] - drag.from[1])) };
    if (group.length < 2) drag.house = joined(o, drag.house);
    return ask(drag, group.length > 1 && group.includes(drag.p.uid) ? groupMove(drag, o) : { do: 'move', kind: 'object', uid: drag.p.uid, ...drag.house });
  }
  ask(drag, { do: 'move', kind, i, x: at[0], z: at[1] });
}
surface.addEventListener('dblclick', (e) => {   // a bend of the picked airdrop route taken away
  if (picked?.kind !== 'drop' || !has(picked) || brush || drawing || placing || survey) return;
  const g = gizmoAt(e.clientX, e.clientY), i = picked.i;
  if (g?.axis === 'ctrl' && g.k > 0 && g.k <= dropOf(i).via.length) setDrop(i, (r) => ({ ...r, via: r.via.toSpliced(g.k - 1, 1) }));
});
surface.addEventListener('pointercancel', () => { if (held) holdUp(); });
surface.addEventListener('pointerup', (e) => {
  pointer.buttons = e?.buttons ?? 0;
  if (e?.pointerType === 'touch') {
    fingers.delete(e.pointerId);
    if (pinch) { if (!fingers.size) pinch = null; return; }   // (the rest of a two-finger gesture lifts: nothing more)
  }
  camDrag = null;
  if (survey?.kind === 'camera' && survey.down) { const d = survey.down; survey.down = null; return camPlace(d, survey.at ?? d); }
  if (held) return holdUp();
  if (ramp) return rampUp();
  if (band) return bandUp();
  if (brush?.pts) { const op = brushOp(); brush.pts = null; edit(op); return; }
  if (placing?.from) { const op = pieceOp(); placing.from = null; if (op) edit(op, () => null); return; }
  if (drag?.road) { const d = drag; drag = null; if (d.moved) { previewing = false; edit(roadOp(d), roadPick(d)); } else unpreview(); return; }
  if (drag?.drop !== undefined) { const d = drag; drag = null; if (!d.moved) return say(''); if (!d.good) return; d.r = d.good; d.P = d.why = null; dropSent = d; setDrop(d.drop, () => d.r).then(() => { if (dropSent === d) dropSent = null; }); return; }   // (let go where it can't be flown: as it last could, the reason left standing)
  if (!drag) return;
  const d = drag;
  drag = null; wanted = null;
  if (!d.moved) return unpreview();
  // an edit shows its own map; anything else ends the drag's
  let sent = false;
  const editDrag = (...a) => { sent = true; previewing = false; return edit(...a); };
  try {
    say('');
    const { kind, i } = d.p;
    if (d.house) {
      const o = itemOf(d.p);
      if (!o || (d.house.dx === o.at.dx && d.house.dz === o.at.dz && d.house.turns === o.at.turns && d.house.deg === o.at.deg)) return;
      if (group.length > 1 && group.includes(d.p.uid) && d.axis !== 'turn') {   // the whole group, each by the same distance in its own steps
        return editDrag(groupMove(d, o));
      }
      editDrag({ do: 'move', kind: 'object', uid: d.p.uid, ...d.house });
      return;
    }
    if (d.axis === 'turn') { if (d.yaw !== d.yaw0) editDrag({ do: 'turn', kind, i, yaw: d.yaw }); }
    else if (d.at[0] !== d.from[0] || d.at[1] !== d.from[1]) editDrag({ do: 'move', kind, i, x: d.at[0], z: d.at[1] });
  } finally { if (!sent) unpreview(); }
});
surface.addEventListener('pointercancel', (e) => { fingers.delete(e.pointerId); if (!fingers.size) pinch = null; camDrag = null; band = null; if (drag) unpreview(); drag = null; });
surface.addEventListener('wheel', (e) => { e.preventDefault(); if (brush && e.altKey) return resizeBrush(e.deltaY < 0 ? 1 : -1); view?.dolly(e.clientX, e.clientY, -e.deltaY * 0.05); }, { passive: false });

// ---------------- keys: none of them reach the game ----------------
addEventListener('keydown', (e) => {
  e.stopImmediatePropagation();
  const mod = e.metaKey || e.ctrlKey;
  if (mod && e.code === 'KeyS') { e.preventDefault(); if (S) { if (slugIn.value.trim()) save(); else slugIn.focus(); } return; }
  if (e.target.closest?.('input, select, textarea')) {
    if (e.code === 'Escape') e.target.blur();
    else if (e.code === 'Enter') { if (e.target === slugIn) save(); else e.target.blur(); }
    if (e.code === 'Escape' || e.code === 'Enter') return;
    return;
  }
  if (!S || !view) return;
  shiftDown = e.shiftKey;
  if (mod && e.code === 'KeyZ') { e.preventDefault(); return void step(e.shiftKey ? 'redo' : 'undo'); }
  if (mod && e.code === 'KeyC') { e.preventDefault(); return copy(); }
  if (mod && e.code === 'KeyV') { e.preventDefault(); const at = view.ground(pointer.x, pointer.y); return paste(at && [at[0], at[2]]); }
  if (mod && e.code === 'KeyD') { e.preventDefault(); return duplicate(); }
  if (mod) return;
  if (/^(Arrow|Tab$|Space$|Backspace$)/.test(e.code)) e.preventDefault();
  // the arrows move the camera unless something's picked (nudged, below); with a tool on they do whatever it last put down
  const arrow = e.code.startsWith('Arrow'), nudges = arrow && !!picked && !placing;
  if (!nudges && !(arrow && e.repeat)) view.held.add(e.code);
  if (e.repeat) return;
  if (drawing && (e.code === 'Enter' || e.code === 'NumpadEnter')) return finishRoad();
  if (drawing && e.code === 'Backspace') { drawing.ctrl.pop(); return; }
  if (survey?.kind === 'measure' && e.code === 'Backspace') { survey.pts.pop(); return; }
  if (/^Digit[1-6]$/.test(e.code) && !mod) return openTab(TABS[Number(e.code.slice(5)) - 1][0]);
  if (brush && (e.code === 'BracketLeft' || e.code === 'BracketRight')) resizeBrush(e.code === 'BracketRight' ? 1 : -1);
  else if (e.code === 'KeyR') turn(e.shiftKey ? -1 : 1);
  else if (e.code === 'KeyF' && picked) view.frame(posOf(picked));
  else if (e.code === 'KeyH') goHome();
  else if (e.code === 'KeyT') treesIn.click();
  else if (e.code === 'KeyG') marksIn.click();
  else if (e.code === 'KeyV') setCamMode(view.player?.mode === 'look' ? 'cull' : 'look');
  else if (e.code === 'Delete' || e.code === 'Backspace') remove();
  else if (e.code === 'Escape') {   // the tool on; else the player camera, placing it, looking through it and all; else what's picked
    if (placing || drag || brush || drawing || (survey && survey.kind !== 'camera') || sight) cancel();
    else if (survey?.kind === 'camera' || view.player) {   // (and the colours by detail level with it)
      const was = !!view.player; cancel(); camRemove();
      if (lodIn.checked) { lodIn.checked = false; showLod(); }
      if (was) say('Player camera removed');
    }
    else if (picked || group.length) { picked = null; group = []; say(''); refresh(); }
  }
  else if (nudges) {
    // along whichever world axis is nearest the screen's
    const q = round(view.yaw / (PI / 2)), fx = -round(sin(q * PI / 2)), fz = -round(cos(q * PI / 2));
    const [dx, dz] = { ArrowUp: [fx, fz], ArrowDown: [-fx, -fz], ArrowRight: [-fz, fx], ArrowLeft: [fz, -fx] }[e.code];
    nudge(dx * SNAP, dz * SNAP);
  }
}, true);
addEventListener('keyup', (e) => { e.stopImmediatePropagation(); shiftDown = e.shiftKey; view?.held.delete(e.code); }, true);
addEventListener('blur', () => { view?.held.clear(); camDrag = null; });
addEventListener('beforeunload', (e) => { if (S?.dirty && !LOCAL?.lasting) e.preventDefault(); });   // (in the browser it's kept as it's made)

// ---------------- the overview ----------------
const over = el('div', { id: 'ed-overview', className: 'reg' }, document.body);
const overLand = el('canvas', { width: 220, height: 220 }, over), overMarks = el('canvas', { width: 220, height: 220 }, over);
let overHash = '';
function drawOverview(m) {
  overHash = m.hash;
  const W = overLand.width, g = overLand.getContext('2d'), img = g.createImageData(W, W), step = m.size / W;
  for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) {
    const x = -m.half + (i + 0.5) * step, z = -m.half + (j + 0.5) * step, h = m.heightAt(x, z);
    const shade = Math.max(-28, Math.min(28, (h - m.heightAt(x + step, z + step)) * 14)), up = Math.min(1, Math.max(0, h) / 50);
    const [lo, hi] = LAND[m.biome] ?? LAND.countryside, wet = h < 0 && m.biome !== 'desert';
    const c = wet ? (m.iceY !== null ? [150, 176, 190] : [52, 82, 100]) : lo.map((v, k) => v + (hi[k] - v) * up + shade);
    img.data.set([...c, 255], (j * W + i) * 4);
  }
  g.putImageData(img, 0, 0);
  g.fillStyle = '#c9b58c';
  for (const r of m.roads) r.pts.forEach(([x, z], i) => { const w = Math.max(1.2, 2 * (r.wide?.[i] ?? 0) / step); g.fillRect((x + m.half) / step + 0.1 - w / 2, (z + m.half) / step + 0.1 - w / 2, w, w); });
  g.fillStyle = '#2b2a26';
  for (const b of m.buildings) g.fillRect((b.x0 + m.half) / step, (b.z0 + m.half) / step, Math.max(1.5, (b.x1 - b.x0) / step), Math.max(1.5, (b.z1 - b.z0) / step));
}
function drawOverviewMarks() {
  const m = view.map;
  if (m.hash !== overHash) drawOverview(m);
  const g = overMarks.getContext('2d'), W = overMarks.width, css = getComputedStyle(document.documentElement);
  const P = (x, z) => [(x + m.half) / m.size * W, (z + m.half) / m.size * W];
  g.clearRect(0, 0, W, W);
  g.font = 'bold 11px monospace'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = '#fff';
  for (const f of S.flags) g.fillText(f.letter, ...P(f.x, f.z));
  S.hqs.forEach((h, i) => { const [x, z] = P(h.x, h.z); g.fillStyle = i ? '#e0704f' : '#58a6e0'; g.fillRect(x - 4, z - 4, 8, 8); });
  for (const { team, on, P: way } of dropLines) {   // the airdrop routes, an arrowhead the way they're flown
    const line = dropLine(way, 8).map((p) => P(...p)), [bx, bz] = line.at(-1), ux = way.W.hx.at(-1), uz = way.W.hz.at(-1);
    g.strokeStyle = g.fillStyle = team ? '#f0a58a' : '#8cc8f2'; g.lineWidth = on ? 3 : 2; g.setLineDash([5, 3]);
    g.beginPath(); for (const p of line) g.lineTo(...p); g.stroke(); g.setLineDash([]);
    g.beginPath(); g.moveTo(bx + ux * 5, bz + uz * 5); g.lineTo(bx - ux * 4 - uz * 5, bz - uz * 4 + ux * 5); g.lineTo(bx - ux * 4 + uz * 5, bz - uz * 4 - ux * 5); g.fill();
  }
  const [x, z] = P(view.pos[0], view.pos[2]), fx = -sin(view.yaw), fz = -cos(view.yaw);
  g.fillStyle = css.getPropertyValue('--accent').trim() || '#f2c14e';
  g.beginPath(); g.moveTo(x + fx * 9, z + fz * 9); g.lineTo(x - fz * 4, z + fx * 4); g.lineTo(x + fz * 4, z - fx * 4); g.fill();
}
over.addEventListener('pointerdown', (e) => {
  if (!view?.map) return;
  const r = overMarks.getBoundingClientRect(), m = view.map;
  const x = (e.clientX - r.left) / r.width * m.size - m.half, z = (e.clientY - r.top) / r.height * m.size - m.half;
  view.frame([x, groundY(x, z), z], 70);
});

function overlook() {
  const m = view.map, f = m.flags.find((q) => q.town) ?? m.flags[0];
  view.frame([f.x, f.y, f.z], 60);
}

// ---------------- start ----------------
await until(() => window.BF?.map?.hash && window.BF.renderer);
view = new View(window.BF);
showFog(); showHour(); showTrees(); showMarks();
view.hidden = (b) => !treesIn.checked && ['tree', 'bush'].includes(objs?.info[objs.boxes[b.id]]?.kind);
window.BF.renderer.showCombatLine = true;   // the combat area's line on the ground, the land beyond it tinted (the skirt: shared/skirt.js; not edited here)
view.cullBack = backIn.checked;
showLod();
try {   // the player camera this tab had (a reload keeps it)
  const c = JSON.parse(sessionStorage.getItem('gl.editor.cam') || 'null');
  if (c?.pos?.length === 3) { view.player = c; camPitchIn.value = String(round(c.pitch * 180 / PI)); camFovIn.value = String(round(c.fov * 180 / PI)); camAspectIn.value = c.aspect ? String(c.aspect) : ''; camEyeIn.value = ''; }
} catch { /* none */ }
const [first, cat] = await Promise.all([call('state'), call('catalog')]);
if (!first.ok) { title.textContent = 'NO KEY'; say(first.error, true, [['OK', null]]); }
else {
  catalog = cat; fillOpen();
  adopt(first);
  await until(() => window.BF.map.hash === S.hash);
  overlook();
  view.drawn = draw;
  view.flown = () => { if (placing || drawing || brush || survey) pointerMoved({ clientX: pointer.x, clientY: pointer.y, buttons: pointer.buttons, shiftKey: shiftDown, pointerType: 'mouse' }); };   // (what's to be put down stays under the pointer)
  if (LOCAL && !LOCAL.lasting) say('This browser won’t keep your maps (a private window?): download what you want to keep', true, [['OK', null]]);
  else if (LOCAL?.note) say(LOCAL.note, true);
  else if (S.note) say(S.note, true);
  else if (catalog?.recover && !S.dirty) say(`Work that wasn’t saved was kept (${catalog.recover.name}, ${new Date(catalog.recover.time).toLocaleString()})`, true, [['Recover it', () => open({ autosave: 1 })], ['Not now', null]]);
}
// the game's own gauge, top right: time and weather, wind, ping, fps, render size, effect relief and CPU level
const gauge = el('div', { id: 'ed-gauge' }, document.body);
setInterval(() => {
  const { G, net, renderer: r } = window.BF, e = G.env, ft = G.frameTimes;
  if (!e || !r) return;
  const fps = ft.length ? ft.length / ft.reduce((a, b) => a + b) : 60;
  const wx = e.rain > 0.75 ? '⛈' : e.rain > 0.1 ? '🌧' : e.cloud > 0.7 ? '☁' : r.E?.night > 0.5 ? '☾' : '☀', c = window.BF.cpu();
  gauge.textContent = `${clock(Number(hourIn.value))} ${wx}  ·  wind ${Math.round(e.windSpeed)} m/s  ·  ping ${Math.round(net.rtt)} ms  ·  ${Math.round(fps)} fps  ·  ${r.w}×${r.h}${r.relief ? `  ·  fx −${r.relief}` : ''}${c ? `  ·  C${c}` : ''}`;
  gauge.title = window.BF.quality;
}, 500);
// a new version of the game while this is open: it's loaded when the player says, never under their hands (main.js loadNewBuild)
addEventListener('gl-new-build', () => say('There’s a new version of the game. Your work is kept: reload when it suits you.', false, [['Reload', () => location.reload()], ['Later', null]]));
// for scripted checks
window.ED = { view, get group() { return group; }, get brush() { return brush; }, get placing() { return placing; }, pick(p) { picked = p; refresh(); }, get state() { return S; }, get objects() { return objs; }, get picked() { return picked; }, get labels() { return labels; }, get gizmo() { return gizmo; }, get busy() { return queue; }, camPlace, setCamMode };
