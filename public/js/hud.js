// HUD: DOM widgets + 2D canvas overlays (flag markers, name tags, damage arcs, minimap, deploy map).
import { groundPixels, imageSize } from './mapimage.js';
import { BIOMES, biome } from '/shared/biomes.js';
import { cssSize } from './layout.js';
import { deviceClass } from '/fieldkit/gfx/device.js';
import { devFlag } from './devflags.js';
// The marker canvas's pixels per CSS pixel. It is redrawn every frame over the whole screen, and on a phone Safari draws
// a 2D canvas in its GPU process (CoreAnimation's CG renderer): at 2x an iPhone's was a 1624x750, ~10 MB surface
// filled and composited every frame. At 1x a quarter of that; its markers and labels a little softer.
// ?overlaydpr=2 (or any) to compare.
const OVERLAY_DPR = +devFlag('overlaydpr') || (deviceClass() === 'phone' ? 1 : 2);
import { WATER_LEVEL, ROAD_HALF } from '/shared/map.js';
import { toWorldX, toWorldZ } from '/shared/frames.js';
// the current level's size and grid (levels can differ in size; set by buildMapImage)
let MAP_SIZE = 400, MAP_RES = 160, PLAY_BOUND = 188;
// what roadtex-worker.js asks of each biome (and mapimage.js here): whether it has snow, or sand, or is islands in the sea
export const groundLooks = () => Object.fromEntries(Object.keys(BIOMES).map((k) => { const B = biome(k); return [k, { snow: B.snow > 0, sand: B.sand > 0, islands: !!B.terrain?.islands }]; }));
import { ribbonBar, medalSvg } from './medals.js';
import { icon } from './icons.js';
import { levelOf, xpFor, rankOf } from '/shared/ranks.js';
// one set of timings for what moves (style.css's --t-fast / --t / --t-slow are the panels'): toasts in and out, the
// round-end card's numbers counting, the tickets counting down
export const MOTION = { count: 1.1, tickets: 6 };
import { FLAG, weaponIn, TEAM_NAMES, KW_NAMES, SQUAD_SPAWN, SQUAD_SIZE, SQUAD_NAMES, CALLOUT, CALLOUT_LABELS, BEACON_SPAWN, AIRDROP_SPAWN, AIRSHIP_SPAWN, TRAIN_SPAWN, BOMBER_SPAWN, STRIKE, MEDALS } from '/shared/constants.js';
import { VDEF } from '/shared/vehicles.js';
import { $, esc } from './page.js';
// what a squadmate's vehicle is called in the deploy list ("In Anna's tank"), by type (shared/vehicles.js VT)
const MATE_RIDES = ['tank', 'jeep', 'helicopter', 'cable car', 'patrol boat', 'IFV', 'AA gun', 'transport helicopter', 'HMG nest', 'TOW launcher'];

const CLASS_NAMES = ['Rifleman', 'Medic', 'Engineer'];
export const TEAM_CSS = ['#4aa3ff', '#ff7a2e'];
// a lattice mast glyph: tapering legs, two cross braces and a dot for the beacon
// the cable cars (alpine): each line station to station in its team's colour over a dark casing, ticks across it at
// the stations, and the cabins on it as white dots. pts: [[ax, ay], [bx, by]] in canvas units; w: line width
// (the map helpers below put back only what they change, not ctx.save() / restore(): each save() is a whole copy of
// the canvas state on the browser's heap, freed only by a full GC - the minimap's per-vehicle saves and these were
// most of what started one every ~10 s in play. canvasState / canvasBack)
const CS = { lineCap: 'butt', lineJoin: 'miter', lineWidth: 1, strokeStyle: '', fillStyle: '', globalAlpha: 1 };
function canvasState(ctx, o = CS) { o.lineCap = ctx.lineCap; o.lineJoin = ctx.lineJoin; o.lineWidth = ctx.lineWidth; o.strokeStyle = ctx.strokeStyle; o.fillStyle = ctx.fillStyle; o.globalAlpha = ctx.globalAlpha; return o; }
function canvasBack(ctx, o = CS) { ctx.lineCap = o.lineCap; ctx.lineJoin = o.lineJoin; ctx.lineWidth = o.lineWidth; ctx.strokeStyle = o.strokeStyle; ctx.fillStyle = o.fillStyle; ctx.globalAlpha = o.globalAlpha; ctx.setLineDash(NO_DASH); }
const NO_DASH = [];
// a font, set only when it differs from the one this context last had from here: each font set makes the browser
// parse it again (a CSS parser context on its heap, ~1000 a second as the overlay switched between two fonts per flag).
// The context's state resets with its size and comes back with restore(): fontLost() after either
export function setFont(ctx, f) { if (ctx.glFont !== f) { ctx.font = f; ctx.glFont = f; } }
// text outlined in black, legible against sky and grass alike; and the four corners of a bracket round (x, y), s out to each
function inked(ctx, t, x, y, col) { ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.65)'; ctx.strokeText(t, x, y); ctx.fillStyle = col; ctx.fillText(t, x, y); }
function bracket(ctx, x, y, s) {
  for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { ctx.moveTo(x + i * s, y + j * s * 0.5); ctx.lineTo(x + i * s, y + j * s); ctx.lineTo(x + i * s * 0.5, y + j * s); }
}
export function fontLost(ctx) { ctx.glFont = null; }
function cableLine(ctx, a, b, col, w, cabins = []) {
  canvasState(ctx);
  ctx.lineCap = 'butt';
  ctx.strokeStyle = 'rgba(0,0,0,.65)'; ctx.lineWidth = w * 2.4; ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
  ctx.strokeStyle = col; ctx.lineWidth = w; ctx.setLineDash([w * 2.5, w * 1.5]); ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
  ctx.setLineDash([]);
  const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1, nx = -dy / l * w * 2.6, ny = dx / l * w * 2.6;
  ctx.strokeStyle = col; ctx.lineWidth = w * 1.4;
  for (const p of [a, b]) { ctx.beginPath(); ctx.moveTo(p[0] - nx, p[1] - ny); ctx.lineTo(p[0] + nx, p[1] + ny); ctx.stroke(); }
  ctx.fillStyle = '#fff'; ctx.strokeStyle = 'rgba(0,0,0,.7)'; ctx.lineWidth = w * 0.6;
  for (const c of cabins) { ctx.beginPath(); ctx.arc(c[0], c[1], w * 1.5, 0, 7); ctx.fill(); ctx.stroke(); }
  canvasBack(ctx);
}
// the railway along the front and the armoured train on it (shared/map.js RAIL, shared/train.js) on a map: the line
// dark with ties, the train's cars in the colour of whoever holds it, seen by everyone. P: world (x, z) -> canvas [x, y];
// lw: the line's width in canvas units. P is also given the height (the deploy sheet projects the live view) and may
// return null for a point off it
function trainOnMap(ctx, g, P, lw) {
  (g.map.railways || []).forEach((rw, li) => {
    ctx.strokeStyle = 'rgba(30,28,26,.85)'; ctx.lineWidth = lw; ctx.beginPath();
    let on = false;
    for (const q of rw.pts) { const c = P(q[0], q[2], q[1]); if (!c) { on = false; continue; } if (on) ctx.lineTo(c[0], c[1]); else ctx.moveTo(c[0], c[1]); on = true; }
    ctx.stroke();
    const col = ownerCss(g.holds?.[li]?.owner ?? -1);
    for (const v of vehiclesOf(g)) {
      if (!v.alive || v.type < 10 || (v.line ?? 0) !== li) continue;
      const a = P(v.x, v.z, v.y + 2), b = P(v.x - Math.sin(v.yaw) * 5.5, v.z - Math.cos(v.yaw) * 5.5, v.y + 2);
      if (!a || !b) continue;
      const [x, y] = a, [x2, y2] = b;
      ctx.strokeStyle = 'rgba(0,0,0,.75)'; ctx.lineWidth = lw * 3.2; ctx.beginPath(); ctx.moveTo(2 * x - x2, 2 * y - y2); ctx.lineTo(x2, y2); ctx.stroke();
      ctx.strokeStyle = col; ctx.lineWidth = lw * 2.2; ctx.beginPath(); ctx.moveTo(2 * x - x2, 2 * y - y2); ctx.lineTo(x2, y2); ctx.stroke();
    }
  });
}
const cabinsOf = (g, li) => (g.vehiclesList || []).filter((v) => v.type === 3 && g.map.vehicleSpawns[v.id]?.line === li);

function mastIcon(ctx, x, y, h, col) {
  canvasState(ctx);
  ctx.strokeStyle = 'rgba(0,0,0,.65)'; ctx.lineWidth = 3.5; ctx.lineJoin = 'round';
  const path = () => { ctx.beginPath(); ctx.moveTo(x - h * 0.45, y + h * 0.55); ctx.lineTo(x, y - h * 0.65); ctx.lineTo(x + h * 0.45, y + h * 0.55);
    ctx.moveTo(x - h * 0.3, y + h * 0.15); ctx.lineTo(x + h * 0.3, y + h * 0.15); ctx.moveTo(x - h * 0.16, y - h * 0.22); ctx.lineTo(x + h * 0.16, y - h * 0.22); };
  path(); ctx.stroke();
  ctx.strokeStyle = col; ctx.lineWidth = 1.6; path(); ctx.stroke();
  ctx.fillStyle = col; ctx.beginPath(); ctx.arc(x, y - h * 0.75, h * 0.14, 0, 7); ctx.fill();
  canvasBack(ctx);
}
const SQUAD_COLOR = '#5dff7a';   // (a vivid green: found at a glance on the maps and over the battle - it had been a pale sage)
const SQUAD_TAG = 250;   // m a squadmate's tag shows over the battle (the rest of the team's: 70)
// the vehicles a view has: the list handed in, else the game's own (the deploy screen's callers pass the state as it is)
// a strike round's radar warning (docs/strike-plan.md): an enemy bomber within STRIKE.radar of a bunker our side holds
// (a bunker bombed to a ruin sees nothing: S.bunkers, main.js bunkerSees)
const bunkerRuin = (g, i) => { const k = g.map.base?.bunkers?.findIndex((b) => b.flag === i) ?? -1; return k >= 0 && g.strike?.bunkers?.[k] === 0; };
const onRadar = (g, v) => !!g.strike && v.type === 12 && v.team !== g.team && g.map.flags.some((f, i) => f.bunker && g.flags?.[i]?.owner === g.team && !bunkerRuin(g, i) && Math.hypot(v.x - f.x, v.z - f.z) < STRIKE.radar);
// a plane's mark on a map: a cross of wings and fuselage, nose along yaw
function planeMark(ctx, x, y, yaw, sz, col) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(-yaw);
  ctx.fillStyle = col; ctx.strokeStyle = 'rgba(0,0,0,.7)'; ctx.lineWidth = sz * 0.12;
  ctx.beginPath(); ctx.rect(-sz * 0.12, -sz * 0.6, sz * 0.24, sz * 1.2); ctx.rect(-sz * 0.6, -sz * 0.15, sz * 1.2, sz * 0.22); ctx.rect(-sz * 0.28, sz * 0.4, sz * 0.56, sz * 0.14);
  ctx.fill(); ctx.stroke(); ctx.restore();
}
const vehiclesOf = (g) => g.vehiclesList || (g.vehicles?.values ? [...g.vehicles.values()] : []);
// the squad on the maps: each squadmate alive, where they are - their vehicle's place if they're riding one
function squadmates(g) {
  const out = [];
  for (const p of g.others || []) {
    if (!p.alive || p.team !== g.team || p.squad !== g.squad || p.id === g.myId) continue;
    const v = p.veh >= 0 ? vehiclesOf(g).find((q) => q.id === p.veh) : null;
    out.push(v ? { x: v.x, y: v.y, z: v.z, name: p.name || '', veh: true } : { x: p.x, y: p.y, z: p.z, name: p.name || '', veh: false });
  }
  return out;
}
const bigRange = () => 2 * PLAY_BOUND + 20;
// the combat area's line (map.playBound: past it the server gives 10 s to come back, shared/skirt.js) on a map: a
// dashed danger-red square through pts (its four corners on the canvas), the land beyond it shaded
const BOUND_CSS = '#ff4a3a';
function combatLine(ctx, pts, lw, dash, shade = null) {
  canvasState(ctx);
  if (shade) {
    ctx.fillStyle = 'rgba(40, 6, 4, .28)'; ctx.beginPath(); shade(ctx);
    ctx.moveTo(pts[0][0], pts[0][1]); for (let i = 3; i >= 0; i--) ctx.lineTo(pts[i][0], pts[i][1]); ctx.closePath(); ctx.fill('evenodd');
  }
  ctx.strokeStyle = BOUND_CSS; ctx.globalAlpha = 0.85; ctx.lineWidth = lw; ctx.setLineDash([dash, dash * 0.7]);
  ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath(); ctx.stroke();
  canvasBack(ctx);
}
// a rectangle w x h about (x, y) turned by a (radians) in the current transform, filled (in place of save, translate,
// rotate, fillRect, restore: a canvas state on the browser's heap each). ox, oy: its centre's offset in its own frame
function fillTurnedRect(ctx, x, y, a, ox, oy, w, h) {
  const c = Math.cos(a), s = Math.sin(a), x0 = ox - w / 2, x1 = ox + w / 2, y0 = oy - h / 2, y1 = oy + h / 2;
  ctx.beginPath();
  ctx.moveTo(x + x0 * c - y0 * s, y + x0 * s + y0 * c); ctx.lineTo(x + x1 * c - y0 * s, y + x1 * s + y0 * c);
  ctx.lineTo(x + x1 * c - y1 * s, y + x1 * s + y1 * c); ctx.lineTo(x + x0 * c - y1 * s, y + x0 * s + y1 * c);
  ctx.closePath(); ctx.fill();
}   // metres across the M map: the whole battlefield (the minimap shows 170)
const markColor = (kind, order) => order ? '#f2c14e' : kind === CALLOUT.DANGER ? '#ff9271' : kind === CALLOUT.MEDIC || kind === CALLOUT.AMMO ? '#9fd4ff' : SQUAD_COLOR;
// a callout's symbol on the maps and over the world (CALLOUT order)
const MARK_GLYPH = ['◇', '!', '+', '⚒', '➤', '⛨', '✚', '▤', '◉', '⌂'];
const NEUTRAL = '#d8d8d8';
const ownerCss = (o) => (o < 0 ? NEUTRAL : TEAM_CSS[o]);
// map grid reference: 10 m squares, easting + northing (2 digits each), like a field map ("4417")
export function gridRef(x, z) {
  const e = Math.floor((x + MAP_SIZE / 2) / 10), n = Math.floor((MAP_SIZE / 2 - z) / 10);
  return String(((e % 100) + 100) % 100).padStart(2, '0') + String(((n % 100) + 100) % 100).padStart(2, '0');
}
// key caps follow the device in use: main sets the labeller (input.label) - keyboard keys, or gamepad buttons
let keyLabel = (k) => ({ text: k, pad: false });
export function setKeyLabel(fn) { keyLabel = fn; }
export const kbd = (k) => { const l = keyLabel(k); return `<kbd${l.pad ? ` class="pad${l.face ? ' face' : ''}"` : ''}>${esc(l.text)}</kbd>`; };
// one notice at a time: a higher-priority message never gets stepped on by a lower one
// (0 chatter, 1 team news, 2 personal, 3 objective)

// A toast's entrance played again from the start (fading in from `from`) with the Web Animations API: taking the class
// off, reading offsetWidth and putting it back had forced a style and layout of the whole page mid-frame each time.
function pop(el, from, ms, easing) {
  el.getAnimations?.().forEach((a) => { if (a.id === 'pop') a.cancel(); });
  const a = el.animate?.([{ opacity: 0, transform: from }, { opacity: 1, transform: 'translate(-50%, 0)' }], { duration: ms, easing });
  if (a) a.id = 'pop';
}

// how a strike round was decided (docs/strike-plan.md), from its last state: the base flattened, the bombers spent, or
// the base held to the end of the clock
function strikeWhy(S, winner) {
  const att = TEAM_NAMES[S.attacker], def = TEAM_NAMES[1 - S.attacker];
  if (winner === S.attacker) return `${att} FLATTENED ${def}’S BASE`;
  if (S.reserve <= 0 && S.aloft <= 0) return `${def} DOWNED EVERY BOMBER`;
  return `${def} HELD THE BASE · ${Math.round(S.integ * 100)}% STANDING`;
}

export class Hud {
  constructor() {
    this.el = {
      hud: $('#hud'), tt0: $('#tickets .t0'), tt1: $('#tickets .t1'), teamChip: $('#teamChip'), t0: $('#tickets .t0 .num'), t1: $('#tickets .t1 .num'), b0: $('#tickets .t0 .bar i'), b1: $('#tickets .t1 .bar i'),
      flagrow: $('#flagrow'), killfeed: $('#killfeed'), cross: $('#crosshair'), scope: $('#scope'), hit: $('#hitmarker'),
      cap: $('#capture'), capLabel: $('#capture .label'), capBar: $('#capture .bar i'),
      bounds: $('#bounds'), boundsN: $('#bounds .n'),
      hp: $('#health .bar i'), hpNum: $('#health span'), mag: $('#ammo .mag'), res: $('#ammo .res'), wname: $('#ammo .wname'), nades: $('#ammo .nades'),
      notice: $('#notice'), chatLog: $('#chat .log'), chatInput: $('#chatInput'), net: $('#netinfo'), reload: $('#reloadHint'),
      deploy: $('#deploy'), deployMap: $('#deployMap'), deployInfo: $('#deploy .info'), deployBtn: $('#deployBtn'),
      score: $('#scoreboard'), conn: $('#conn'), round: $('#roundEnd'), mini: $('#minimap'), overlay: $('#overlay'),
      teamTag: $('#teamTag'), veh: $('#vehHud'), vehName: $('#vehHud .vname'), vehHp: $('#vehHud .hp i'), vehFuel: $('#vehHud .fuel'), vehFuelBar: $('#vehHud .fuel i'), vehW: $('#vehHud .wname'),
      vehAmmo: $('#vehHud .ammo'), vehBar: $('#vehHud .wbar i'), vehSeats: $('#vehHud .seats'), prompt: $('#prompt'), health: $('#health'), ammo: $('#ammo'),
      kit: $('#ammo .kit'), aidFeed: $('#aidFeed'), bonusFeed: $('#bonusFeed'), repair: $('#repair'), repLabel: $('#repair .label'), repBar: $('#repair .bar i'),
    };
    this.healedT = 0;
    this.cache = {};
    this.flagEls = [];
    this.damageArcs = [];
    this.hitT = 0; this.hitDur = 0.22; this.hitS = 1;
    this.noticeT = 0;
    this.overlayCtx = this.el.overlay.getContext('2d');
    this.miniCtx = this.el.mini.getContext('2d');
    this.deployCtx = this.el.deployMap.getContext('2d');
    this.selectedSpawn = 255;
    this.noticeQ = [];
    this.noticePrio = -1;
    this.vitals = { hp: { v: -1, t: -99 }, ammo: { v: '', t: -99 } };
    this.flagPrev = [];
    this.coachEl = $('#coach');
    // The canvases' sizes are measured now, at load, not on their first draw: there the first clientWidth forced a
    // style and layout of the whole page, the deploy screen just shown with it (~22 ms on an M1, ~40-75 on an iPhone,
    // the frame the deploy screen opens). One hidden now reads 0 and its ResizeObserver puts it right once it shows.
    for (const c of [this.el.overlay, this.el.mini, this.el.deployMap, $('#lobbyMap'), $('#bigmap canvas')]) if (c) cssSize(c);
  }

  set(key, el, value, prop = 'textContent') {
    if (this.cache[key] === value) return;
    this.cache[key] = value;
    if (prop === 'width') el.style.width = value; else el[prop] = value;
  }
  // the same for a style property, a class and `hidden`, remembered on the element: update() runs every frame, and a
  // write to the page - even of the value it already has - is work the browser does
  sty(el, prop, v) { const c = (el._sty ||= {}); if (c[prop] !== v) { c[prop] = v; el.style[prop] = v; } }
  cls(el, name, on) { const c = (el._cls ||= {}); if (c[name] !== on) { c[name] = on; el.classList.toggle(name, on); } }
  hide(el, on) { if (el._hid !== on) { el._hid = on; el.hidden = on; } }

  // px: its ground as the worker painted it (main.js mapArrived; mapimage.js), else painted here
  buildMapImage(map, px = null) {
    MAP_SIZE = map.size; MAP_RES = map.res; PLAY_BOUND = map.playBound;
    const S = imageSize(MAP_SIZE), c = document.createElement('canvas'); c.width = c.height = S;
    const g = c.getContext('2d'), looks = groundLooks();
    if (px?.length !== S * S * 4) px = groundPixels(map, S, { water: WATER_LEVEL, ...looks[map.biome] });
    g.putImageData(new ImageData(px, S, S), 0, 0);
    // trees
    g.fillStyle = 'rgba(25,45,20,0.55)';
    for (const t of map.trees) { g.beginPath(); g.arc((t.x / MAP_SIZE + 0.5) * S, (t.z / MAP_SIZE + 0.5) * S, 1.6, 0, 7); g.fill(); }
    // the town's paved streets and square
    if (map.town) {
      g.strokeStyle = g.fillStyle = 'rgba(150,146,136,0.85)'; g.lineCap = g.lineJoin = 'round';
      const k = S / MAP_SIZE, X = (v) => (v / MAP_SIZE + 0.5) * S;
      for (const st of map.town.streets) {
        if (st.pts.length === 1) { g.beginPath(); g.arc(X(st.pts[0][0]), X(st.pts[0][1]), st.half * k, 0, 7); g.fill(); continue; }
        g.lineWidth = st.half * 2 * k; g.beginPath(); st.pts.forEach(([x, z], i) => (i ? g.lineTo(X(x), X(z)) : g.moveTo(X(x), X(z)))); g.stroke();
      }
    }
    // farm fields, each in its crop's colour
    for (const p of map.plots || []) {
      g.fillStyle = ['rgba(92,70,48,0.85)', 'rgba(84,98,52,0.85)', 'rgba(170,148,96,0.85)', 'rgba(176,146,70,0.85)'][p.crop];
      const X = (v) => (v / MAP_SIZE + 0.5) * S;
      g.beginPath();
      for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const x = p.x + a * p.hx * p.ux - b * p.hz * p.uz, z = p.z + a * p.hx * p.uz + b * p.hz * p.ux; g.lineTo(X(x), X(z)); }
      g.closePath(); g.fill();
    }
    // the outcrops, block by block (shared/outcrops.js)
    g.fillStyle = 'rgba(120,118,110,0.95)';
    for (const o of map.outcrops || []) for (const b of o.blocks) {
      const X = (v) => (v / MAP_SIZE + 0.5) * S;
      g.beginPath(); for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) g.lineTo(X(b.x + b.c * b.hx * u - b.s * b.hz * v), X(b.z + b.s * b.hx * u + b.c * b.hz * v)); g.closePath(); g.fill();
    }
    g.strokeStyle = 'rgba(96,92,82,0.95)'; g.lineWidth = Math.max(1, 0.55 / MAP_SIZE * S);   // (garden walls: shared/walls.js)
    for (const w of map.walls || []) { const X = (v) => (v / MAP_SIZE + 0.5) * S; g.beginPath(); g.moveTo(X(w.x - w.c * w.len / 2), X(w.z - w.s * w.len / 2)); g.lineTo(X(w.x + w.c * w.len / 2), X(w.z + w.s * w.len / 2)); g.stroke(); }
    // the trenches: the way through them, dark, on their spoil (shared/trenches.js)
    for (const [style, more] of [['rgba(122,98,68,0.9)', 1.6], ['rgba(38,30,22,0.95)', 0]]) {
      g.fillStyle = style;
      for (const t of map.trenches || []) for (const r of t.plan) { const X = (v) => (v / MAP_SIZE + 0.5) * S; g.beginPath(); for (const [u, v] of [[r[0] - more, r[1] - more], [r[2] + more, r[1] - more], [r[2] + more, r[3] + more], [r[0] - more, r[3] + more]]) g.lineTo(X(t.X(u, v)), X(t.Z(u, v))); g.closePath(); g.fill(); }
    }
    // buildings
    g.fillStyle = 'rgba(30,28,26,0.9)';
    for (const b of map.buildings) {
      if (b.fr === undefined) { g.fillRect((b.x0 / MAP_SIZE + 0.5) * S, (b.z0 / MAP_SIZE + 0.5) * S, ((b.x1 - b.x0) / MAP_SIZE) * S, ((b.z1 - b.z0) / MAP_SIZE) * S); continue; }
      const f = map.frames[b.fr], X = (v) => (v / MAP_SIZE + 0.5) * S;   // a turned house (shared/frames.js): its footprint's corners
      g.beginPath();
      for (const [x, z] of [[b.x0, b.z0], [b.x1, b.z0], [b.x1, b.z1], [b.x0, b.z1]]) g.lineTo(X(toWorldX(f, x, z)), X(toWorldZ(f, x, z)));
      g.closePath(); g.fill();
    }
    this.mapImg = c;
  }

  initFlags(map) {
    this.el.flagrow.innerHTML = ''; this.flagPrev = [];
    this.flagEls = map.flags.map((f, i) => {
      delete this.cache['f' + i];
      const d = document.createElement('div'); d.className = 'flag'; d.textContent = f.name; d.title = f.title || f.name;
      if (f.bunker) {   // (an AA bunker's health: S.bunkers, by its index in map.base.bunkers - found here, since update()'s view has no map)
        d._hp = document.createElement('i'); d._hp.className = 'hp'; d.appendChild(d._hp);
        d._bk = map.base?.bunkers?.findIndex((b) => b.flag === i) ?? -1; d._title = d.title;
      }
      this.el.flagrow.appendChild(d); return d;
    });
    for (let i = 0; i < (map.railways || []).length; i++) {   // the armoured train (shared/train.js): held as a flag is
      const d = document.createElement('div'); d.className = 'flag train'; d.textContent = 'T'; d.title = 'Armoured train';
      this.el.flagrow.appendChild(d); this.flagEls.push(d);
    }
  }

  show(on) { this.el.hud.hidden = !on; }

  update(g) {
    const e = this.el;
    // tickets
    if (g.strike) {   // a strike round (docs/strike-plan.md): the defenders' base and the attackers' bombers in place of tickets
      const S = g.strike, num = (t) => (t === S.attacker ? `${S.reserve}${S.aloft ? '+' + S.aloft : ''}` : `${Math.round(S.integ * 100)}%`);
      this.set('t0', e.t0, num(0)); this.set('t1', e.t1, num(1));
    } else {
      // the tickets count down to what the snapshot says rather than jump (MOTION.tickets: how fast they close in); a
      // drop of several at once (a mast down, a bleed) flashes the side's number. A new round's refill is taken at once.
      const tk = this.tk ||= [g.tickets[0], g.tickets[1]];
      for (let t = 0; t < 2; t++) {
        const want = g.tickets[t], d = want - tk[t];
        if (d > 0 || Math.abs(d) > 120) tk[t] = want;
        else if (d < 0) {
          if (d <= -5 && !this.tkFlash?.[t]) { (this.tkFlash ||= [0, 0])[t] = 1; const el = t ? e.tt1 : e.tt0; el.classList.remove('drop'); void el.offsetWidth; el.classList.add('drop'); setTimeout(() => { this.tkFlash[t] = 0; }, 700); }
          tk[t] = Math.abs(d) < 0.5 ? want : tk[t] + d * Math.min(1, (g.dt || 0.016) * MOTION.tickets);
        }
      }
      this.set('t0', e.t0, String(Math.round(tk[0]))); this.set('t1', e.t1, String(Math.round(tk[1])));
    }
    this.seriesBar(g.roundsToWin, g.series);
    this.strikeBar(g.strike, g.team);
    if (this.myTeam !== g.team || this.mySquad !== g.squad) {   // which side is yours: marked on the scores, and named with your squad by your health
      this.myTeam = g.team; this.mySquad = g.squad;
      e.tt0.classList.toggle('mine', g.team === 0); e.tt1.classList.toggle('mine', g.team === 1);
      e.teamChip.textContent = `${TEAM_NAMES[g.team] || ''}${SQUAD_NAMES[g.squad] ? ` · ${SQUAD_NAMES[g.squad].toUpperCase()}` : ''}`; e.teamChip.style.color = TEAM_CSS[g.team] || '#fff';
    }
    const tkv = !g.strike && this.tk ? this.tk : g.tickets;
    const k0 = Math.max(0, Math.min(1, tkv[0] / g.startTickets)), k1 = Math.max(0, Math.min(1, tkv[1] / g.startTickets));
    this.sty(e.b0, 'transform', `scaleX(${k0.toFixed(4)})`); this.sty(e.b1, 'transform', `scaleX(${k1.toFixed(4)})`);
    const held = g.holds?.length ? [...g.flags, ...g.holds] : g.flags;   // (the train's hold after the flags)
    for (let i = 0; i < held.length; i++) {
      const f = held[i], el = this.flagEls[i];
      if (!el) continue;
      const v = (f.owner + 2) * 100 + Math.round(f.cap * 20) + 50;   // (owner and capture in twentieths, as one number)
      if (el._v !== v) {
        el._v = v;
        el.style.borderColor = ownerCss(f.owner);
        el.style.color = ownerCss(f.owner);
        const pc = Math.abs(f.cap) * 100, col = f.cap > 0 ? TEAM_CSS[1] : TEAM_CSS[0];
        el.style.background = `linear-gradient(to top, ${col}55 ${pc}%, transparent ${pc}%)`;
      }
      // being taken right now: the capture value is moving - held half a second past its last change, since it moves
      // only when a snapshot comes (20 a second) and a frame without one had turned it off, restarting the pulse
      const prev = this.flagPrev[i] ?? f.cap, now = performance.now();
      if (Math.abs(f.cap - prev) > 1e-4) el._moved = now;
      const hot = Math.abs(f.cap) < 1 && now - (el._moved || -1e9) < 500;
      this.flagPrev[i] = f.cap;
      if (hot !== el._hot) { el._hot = hot; el.classList.toggle('hot', hot); }
      if (el._hp) {   // an AA bunker's health bar over its token; a ruin crossed out
        const k = el._bk, h = k >= 0 ? g.strike?.bunkers?.[k] ?? 1 : 1;
        if (el._h !== h) { el._h = h; el._hp.style.transform = `scaleX(${h.toFixed(3)})`; el._hp.style.background = h > 0.5 ? '#e9ece4' : h > 0.25 ? '#f2c14e' : '#ff6b5b'; el.classList.toggle('ruin', h === 0); el.title = h === 0 ? `${el._title} · destroyed` : el._title; }
      }
      const here = !!g.capture && g.capture.id === el.textContent;
      if (here !== el._here) { el._here = here; el.classList.toggle('here', here); }
    }
    // past the combat area's line: the seconds the server gives to come back (E.BOUNDS; g.outLeft < 0: inside)
    const out = g.outLeft ?? -1;
    this.hide(e.bounds, out < 0);
    if (out >= 0) this.set('boundsN', e.boundsN, String(Math.ceil(out)));
    // health & ammo: full-strength while something changes (or is low), faded back otherwise
    const hp = Math.max(0, g.health), now = g.time || 0;
    this.set('hp', e.hp, `${hp}%`, 'width');
    this.set('hpn', e.hpNum, String(hp));
    this.sty(e.hp, 'background', hp < 35 ? 'var(--danger)' : 'var(--fg)');
    if (hp !== this.vitals.hp.v) { this.vitals.hp.v = hp; this.vitals.hp.t = now; }
    const hpIdle = hp >= 100 && now - this.vitals.hp.t > 3;
    this.cls(e.health, 'idle', hpIdle); this.cls(e.health, 'low', hp < 35);
    const s = g.self, W = weaponIn(s, s.weapon);
    const melee = W.kind === 'melee';
    this.set('mag', e.mag, melee ? '—' : String(s.mag[s.weapon]));
    this.set('res', e.res, melee ? '' : `/ ${s.reserve[s.weapon]}`);
    // the weapon drawn beside its name (icons.js): a primary's or the pistol's own, the launcher's, the knife's
    const wkw = W.kw ?? (W.kind === 'melee' ? 9 : W.kind === 'rocket' ? 1 : 0);
    this.set('wn', e.wname, `${icon('kw', wkw, { h: 12 })}<span>${esc(W.name)}</span>`, 'innerHTML');
    this.set('nd', e.nades, '● '.repeat(s.grenades).trim() || '—');
    // low: a fifth of the magazine or less, rounded down (a single-shot launcher is only "low" once it's empty)
    const mag = s.mag[s.weapon], lowAmmo = !melee && mag <= Math.floor(W.mag * 0.2) && s.reload <= 0;
    const ammoKey = `${s.weapon}|${s.mag[s.weapon]}|${s.reserve[s.weapon]}|${s.grenades}|${s.reload > 0}`;
    if (ammoKey !== this.vitals.ammo.v) { this.vitals.ammo.v = ammoKey; this.vitals.ammo.t = now; }
    const ammoIdle = !lowAmmo && now - this.vitals.ammo.t > 4;
    this.cls(e.ammo, 'idle', ammoIdle); this.cls(e.ammo, 'low', lowAmmo);
    const lastText = W.mag === 1 ? 'LAST ROCKET' : 'LAST MAGAZINE';
    this.set('rl', e.reload, s.reload > 0 ? 'RELOADING' : !lowAmmo ? '' : s.reserve[s.weapon] > 0 ? `${kbd('R')} RELOAD`
      : mag > 0 ? `${lastText} · FIND AN AMMO CRATE` : `NO AMMO · ${kbd('3')} KNIFE · FIND AN AMMO CRATE`, 'innerHTML');
    // crosshair spread
    const spread = Math.max(6, g.spreadPx);
    if (Math.abs((this.cache.spread || 0) - spread) > 0.5) {
      this.cache.spread = spread;
      e.cross.style.setProperty('--gap', `${spread}px`);
    }
    this.sty(e.cross, 'opacity', g.ads > 0.5 ? (s.weapon === 0 || s.weapon === 3 ? '0' : '0.5') : '1');   // (aimed down sights: the rifle's or the pistol's)
    this.hide(e.scope, !g.scoped);   // (the DMR's scope view: main.js)
    if (g.scoped && g.scopeShift) {   // (its shadow: the eye off the axis, in vmin)
      const t = `translate(${g.scopeShift[0].toFixed(1)}vmin, ${g.scopeShift[1].toFixed(1)}vmin)`, sh = (e.scopeSh ||= e.scope.querySelector('.sh'));
      if (sh) this.sty(sh, 'transform', t);   // (a transform on its own layer: moved, not painted again)
    }
    // hitmarker
    if (this.hitT > 0) {
      this.hitT -= g.dt;
      const pop = Math.max(0, 1 - (this.hitDur - this.hitT) / 0.1);   // 1 at the hit, 0 a tenth of a second on
      this.sty(e.hit, 'opacity', String(Math.min(1, this.hitT * 5)));
      this.sty(e.hit, 'transform', `scale(${(this.hitS * (1 + 0.35 * pop)).toFixed(2)})`);
    } else this.sty(e.hit, 'opacity', '0');
    this.medalTick(g.dt);
    if (this.noticeT > 0) {
      this.noticeT -= g.dt;
      if (this.noticeT <= 0) { e.notice.classList.remove('on'); this.noticePrio = -1; if (this.noticeQ.length) { this.noticeQ.sort((a, b) => b[3] - a[3]); this.notice(...this.noticeQ.shift()); } }
    }
    // capture
    if (g.capture) {
      this.hide(e.cap, false);
      const c = g.capture;
      const mine = c.cap * (g.team === 1 ? 1 : -1);
      this.set('capl', e.capLabel, c.owner === g.team ? `DEFENDING ${c.name}` : c.contested ? `CONTESTED ${c.name}` : `CAPTURING ${c.name}`);
      this.sty(e.capBar, 'width', `${Math.abs(c.cap) * 100}%`);
      this.sty(e.capBar, 'background', mine >= 0 ? TEAM_CSS[g.team] : TEAM_CSS[1 - g.team]);
    } else this.hide(e.cap, true);
    // vehicle panel
    const V = g.vehicle;
    this.hide(e.veh, !V);
    this.hide(e.health, !!V); this.hide(e.ammo, !!V);
    if (V) {
      this.set('vn', e.vehName, `${icon('veh', V.type, { h: 18 })}<span>${esc(V.name)}</span>`, 'innerHTML');
      this.set('vhp', e.vehHp, `${Math.round(V.hp * 100)}%`, 'width');
      this.sty(e.vehHp, 'background', V.hp < 0.3 ? '#ff4a3a' : '#e8eef2');
      // helicopter fuel: the gauge, and a warning as it runs low and when it's gone
      this.hide(e.vehFuel, V.fuel === null);
      if (V.fuel !== null) {
        this.set('vfuel', e.vehFuelBar, `${Math.round(V.fuel * 100)}%`, 'width');
        this.sty(e.vehFuelBar, 'background', V.fuel < 0.2 ? '#ff4a3a' : V.fuel < 0.4 ? '#f2c14e' : '#e8eef2');
        const lvl = V.fuel <= 0 ? 2 : V.fuel < 0.2 ? 1 : 0;
        if (lvl > (this.fuelWarn ?? 0)) this.notice(lvl === 2 ? 'ENGINE OUT · NO FUEL' : 'LOW FUEL · RETURN TO BASE', '#ff4a3a', lvl === 2 ? 3 : 2.5, 2);
        this.fuelWarn = lvl;
      } else this.fuelWarn = 0;
      this.set('vw', e.vehW, V.weapon);
      this.set('va', e.vehAmmo, V.ammo);
      this.sty(e.vehBar, 'width', `${Math.round(V.bar * 100)}%`); this.sty(e.vehBar, 'background', V.barCol);
      this.set('vs', e.vehSeats, V.seats.map((q, i) => `<span class="${q === 2 ? 'me' : q ? 'taken' : ''}">${V.labels[i]}</span>`).join(''), 'innerHTML');
    }
    // the prompt line: [{ key, text, known }] actions available right now, or { info } for a status note
    const pr = g.prompt || [];
    if (!!V !== e.prompt._veh) { e.prompt._veh = !!V; e.prompt.classList.toggle('veh', !!V); }   // driving: out of the line of sight, down by the bottom edge
    const prKey = pr.map((a) => `${a.key}|${a.text}|${a.known ? 1 : 0}|${a.now ? 1 : 0}|${a.info || ''}`).join(';');
    if (this.cache.pr !== prKey) {
      this.cache.pr = prKey;
      e.prompt.innerHTML = pr.map((a) => (a.info ? `<span class="info">${esc(a.info)}</span>` : `<span class="a${a.known ? ' known' : ''}${a.now ? ' now' : ''}">${kbd(a.key)}${esc(a.text)}</span>`)).join('');
    }
    if (this.vhitT > 0) this.vhitT -= g.dt;
    // the class gadget (g.kit: { readyAt, out, max, name }: a smoke grenade, a first aid kit, AT mines): ready, cooling
    // down, or all out on the field
    const kit = g.kit;
    this.hide(e.kit, !kit);
    if (kit) {
      const wait = Math.max(0, kit.readyAt - now), full = kit.out >= kit.max, ic = icon('gadget', kit.name, { h: 13 }), nm = kit.name;
      this.set('kit', e.kit, full ? `${ic} ${nm === 'SMOKE' ? 'SMOKE OUT' : nm + 'S OUT'} ${kit.out}/${kit.max}` : wait > 0 ? `${ic} ${nm} ${Math.ceil(wait)} S` : `${ic} ${nm} READY${kit.max > 1 ? ` · ${kit.max - kit.out}` : ''}`, 'innerHTML');
      this.cls(e.kit, 'wait', full || wait > 0);
    }
    // an engineer at work (g.repair: { name, hp 0..1 }): what's being mended and how far
    this.hide(e.repair, !g.repair);
    if (g.repair) {
      this.set('repl', e.repLabel, `REPAIRING ${g.repair.name} · ${Math.round(g.repair.hp * 100)}%`);
      this.set('repb', e.repBar, `${g.repair.hp * 100}%`, 'width');
    }
    if (this.healedT > 0) this.healedT -= g.dt;
    this.cls(e.health, 'healed', this.healedT > 0);
    // net info
    this.set('net', e.net, g.netText);
  }
  // help arriving (E.AID): a line above the health for a few seconds (at most four); heal: the health bar flashes green
  aid(text, by, color = 'var(--good)', heal = false) {
    const el = document.createElement('div');
    el.className = 'new'; el.style.color = color;
    el.innerHTML = `<b>${esc(text)}</b>${by ? esc(by) : ''}`;
    const feed = this.el.aidFeed;
    feed.prepend(el);
    while (feed.children.length > 4) feed.lastChild.remove();
    requestAnimationFrame(() => el.classList.remove('new'));
    setTimeout(() => el.classList.add('gone'), 2600);
    setTimeout(() => el.remove(), 3300);
    if (heal) this.healedT = 0.9;
  }
  // bonus points (main.js onAid): '+50  KILL ASSIST  name' under the kill banner, newest on top, up to four at once
  drawBombHits(ctx, g, renderer, pt) {
    for (const h of g.bombHits || []) {
      const age = g.time - h.t;
      if (age > 9 || !renderer.project(h.x, h.y + 1, h.z, pt)) continue;
      const k = Math.min(1, age / 0.4), s = 8 + 10 * k;
      ctx.globalAlpha = Math.max(0, 1 - age / 9) * (h.own ? 1 : 0.55);
      ctx.strokeStyle = h.own ? '#ff6b3d' : '#ffb48a'; ctx.lineWidth = h.own ? 3 : 2;
      ctx.beginPath(); ctx.moveTo(pt.x - s, pt.y - s); ctx.lineTo(pt.x + s, pt.y + s); ctx.moveTo(pt.x + s, pt.y - s); ctx.lineTo(pt.x - s, pt.y + s); ctx.stroke();
      if (age < 0.6) { ctx.beginPath(); ctx.arc(pt.x, pt.y, s * 2.2 * k, 0, 7); ctx.stroke(); }
    }
    ctx.globalAlpha = 1;
  }

  // the HC-40 pilot's sling sight (main.js slingSight): looking for a load, a bracket on the nearest liftable vehicle
  // and a mark on the ground under the hook, with what's left to do (LOWER 3 m RIGHT); carrying one, the ground where
  // it would land if let go now - green safe, amber damaged, red wrecked - and FIRE's hold to let go filling round it
  drawSlingSight(ctx, g, renderer, pt, S) {
    const txt = (t, x, y, c) => inked(ctx, t, x, y, c);
    setFont(ctx, '800 13px system-ui, sans-serif'); ctx.textAlign = 'center';
    if (!S.carry) {
      const col = S.ready ? '#5ee07a' : '#f2c14e';
      // under the hook: a small cross on the ground
      if (renderer.project(S.hx, S.hg + 0.3, S.hz, pt)) {
        ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.globalAlpha = 0.8; ctx.beginPath();
        ctx.moveTo(pt.x - 8, pt.y); ctx.lineTo(pt.x + 8, pt.y); ctx.moveTo(pt.x, pt.y - 8); ctx.lineTo(pt.x, pt.y + 8); ctx.stroke(); ctx.globalAlpha = 1;
      }
      if (renderer.project(S.x, S.y, S.z, pt)) {
        const s = 20; ctx.strokeStyle = col; ctx.lineWidth = 3; ctx.beginPath();
        bracket(ctx, pt.x, pt.y, s);
        ctx.stroke();
        txt(`${S.foe ? 'ENEMY ' : ''}${S.name}`, pt.x, pt.y - s - 8, col);
        txt(S.ready ? 'HOOK READY' : S.cue, pt.x, pt.y + s + 18, col);
      } else txt(`${S.name} · ${S.ready ? 'HOOK READY' : S.cue}`, innerWidth / 2, innerHeight / 2 + 48, col);
      return;
    }
    const col = S.rest ? '#5ee07a' : S.k <= 0 ? '#5ee07a' : S.k >= 1 ? '#ff6b5b' : '#f2c14e';
    const ring = [];
    for (let i = 0; i <= 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      if (renderer.project(S.x + Math.cos(a) * S.r, S.y + 0.3, S.z + Math.sin(a) * S.r, pt)) ring.push([pt.x, pt.y]);
    }
    ctx.strokeStyle = col; ctx.lineWidth = 2.5;
    if (ring.length > 12) { ctx.beginPath(); ring.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke(); }
    const word = S.rest ? `${S.name} SET DOWN` : S.k <= 0 ? 'SAFE DROP' : S.cargo ? 'DROP CRUSHES WHAT IS UNDER IT' : S.k >= 1 ? `DROP WRECKS THE ${S.name}` : `DROP DAMAGES THE ${S.name}`;
    const seen = renderer.project(S.x, S.y + 0.3, S.z, pt) && pt.x > 0 && pt.x < innerWidth && pt.y > 0 && pt.y < innerHeight;
    const x = seen ? pt.x : innerWidth / 2, y = seen ? pt.y + 34 : innerHeight / 2 + 48;
    txt(word, x, y, col);
    // FIRE held: an arc round the crosshair filling to the release
    if (S.hold > 0 && !S.rest) {
      ctx.strokeStyle = '#f2c14e'; ctx.lineWidth = 4; ctx.beginPath();
      ctx.arc(innerWidth / 2, innerHeight / 2, 22, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, S.hold)); ctx.stroke();
    }
  }

  drawBombSight(ctx, g, renderer, pt, B) {
    const col = B.reload ? '#9aa4ab' : B.on ? '#5ee07a' : '#f2c14e';
    ctx.lineWidth = 2; ctx.strokeStyle = col; ctx.fillStyle = col;
    // the first bomb's reach on the ground, as a ring (projected point by point: it's seen at a slant)
    const R = STRIKE.bomb.radius, ring = [];
    for (let i = 0; i <= 24; i++) {
      const a = (i / 24) * Math.PI * 2, x = B.a[0] + Math.cos(a) * R, z = B.a[2] + Math.sin(a) * R;
      if (renderer.project(x, B.a[1] + 0.5, z, pt)) ring.push([pt.x, pt.y]);
    }
    if (ring.length > 12) { ctx.beginPath(); ring.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.globalAlpha = 0.85; ctx.stroke(); }
    // the stick: a line and a dot where each bomb lands
    const pts = [];
    for (let i = 0; i < B.n; i++) {
      const x = B.a[0] + B.ux * B.step * i, z = B.a[2] + B.uz * B.step * i, y = i === 0 ? B.a[1] : i === B.n - 1 ? B.b[1] : B.a[1] + (B.b[1] - B.a[1]) * i / (B.n - 1);
      if (renderer.project(x, y + 0.5, z, pt)) pts.push([pt.x, pt.y]);
    }
    ctx.globalAlpha = 1;
    if (pts.length > 1) { ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke(); }
    for (const [x, y] of pts) { ctx.beginPath(); ctx.arc(x, y, 3, 0, 7); ctx.fill(); }
    // the release point's reticle: big, so it's found at a glance; off the screen (looking ahead at the target), the
    // sight's state under the crosshair with which way to look
    const seen = renderer.project(B.a[0], B.a[1] + 0.5, B.a[2], pt) && pt.x > 0 && pt.x < innerWidth && pt.y > 0 && pt.y < innerHeight;
    if (!seen) {
      const t = g.time - (B.away ?? -1e9) < 2.2 ? 'BOMBS AWAY' : B.reload ? `BAY RELOADING · ${Math.ceil(B.reload)} S` : B.on ? `ON TARGET · ${B.on.name}` : `BOMBSIGHT · ${B.look}`;
      setFont(ctx, '800 13px system-ui, sans-serif'); ctx.textAlign = 'center';
      inked(ctx, t, innerWidth / 2, innerHeight / 2 + 48, t === 'BOMBS AWAY' ? '#ff8a3d' : col);
    } else {
      const x = pt.x, y = pt.y;
      ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(x, y, 14, 0, 7);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { ctx.moveTo(x + dx * 14, y + dy * 14); ctx.lineTo(x + dx * 26, y + dy * 26); }
      ctx.stroke();
      const lines = [];
      if (g.time - (B.away ?? -1e9) < 2.2) lines.push(['BOMBS AWAY', '#ff8a3d']);
      if (B.reload) lines.push([`BAY RELOADING · ${Math.ceil(B.reload)} S`, col]);
      else if (B.on) lines.push([`ON TARGET · ${B.on.name}`, col]);
      else lines.push([`${B.left} BOMB${B.left === 1 ? '' : 'S'} · NO TARGET UNDER THE STICK`, col]);
      setFont(ctx, '800 13px system-ui, sans-serif'); ctx.textAlign = 'center';
      lines.forEach(([t, c], i) => inked(ctx, t, x, y + 44 + i * 17, c));
    }
    // the target it straddles: a bracket over it
    if (B.on && !B.reload && renderer.project(B.on.x, B.on.y + 4, B.on.z, pt)) {
      const s = 18; ctx.strokeStyle = col; ctx.lineWidth = 3; ctx.beginPath();
      bracket(ctx, pt.x, pt.y, s);
      ctx.stroke();
    }
  }

  bonus(pts, what, who = '') {
    const feed = this.el.bonusFeed;
    if (!feed) return;
    const el = document.createElement('div');
    el.className = 'new';
    el.innerHTML = `<b>+${pts}</b>${esc(what)}${who ? `<span>${esc(who)}</span>` : ''}`;
    feed.prepend(el);
    while (feed.children.length > 4) feed.lastChild.remove();
    requestAnimationFrame(() => el.classList.remove('new'));
    setTimeout(() => el.classList.add('gone'), 2800);
    setTimeout(() => el.remove(), 3400);
  }
  vehicleHit(dmg) { this.vhitT = 0.4; this.notice(dmg <= 1 ? 'ARMOUR GLANCE' : 'HULL −' + dmg, '#f2c14e', 0.7); }

  // a hit marker: white, gold for the head, red for a kill; a blast's heavier; it pops out bigger the more the hit
  // did and settles back (hitS) in a tenth of a second
  hitmarker(head, kill, blast = false, dmg = 25) {
    this.hitT = kill ? 0.45 : blast ? 0.32 : 0.22; this.hitDur = this.hitT;
    this.hitS = Math.min(1.7, 0.85 + dmg / 90 + (blast ? 0.25 : 0));
    this.el.hit.className = (kill ? 'kill' : head ? 'head' : '') + (blast ? ' blast' : '');
  }
  // the killcam's overlay (main.js makeKillcam): who, with what, and the way to skip it; slow: the replay has slowed
  // into the kill
  killcam(k) {
    const el = this.el.kc ||= document.getElementById('killcam');
    if (!el) return;
    el.innerHTML = `<div class="tag"><i></i>KILLCAM</div><div class="who" style="color:${TEAM_CSS[k.team] || '#fff'}">${esc(k.name)}</div><div class="how">${k.kw != null ? icon('kw', k.kw, { h: 13 }) + ' ' : ''}${esc(k.weapon)}${k.head ? ' · HEADSHOT' : ''}</div><div class="skip">${kbd('Space')} SKIP</div>`;
  }
  killcamShow(on, slow = false) {
    const el = this.el.kc ||= document.getElementById('killcam');
    if (!el) return;
    this.hide(el, !on);
    this.cls(el, "slow", slow);
  }
  // a medal earned (E.MEDAL): its ribbon, name and what it was for, sliding in under the ticket bar for ~3 s, one
  // at a time (several at once wait their turn)
  medal(i) {
    const M = MEDALS[i];
    if (!M) return;
    (this.medalQ ||= []).push(M);
  }
  medalTick(dt) {
    const el = this.el.medal ||= document.getElementById('medalToast');
    if (!el) return;
    if (this.medalT > 0) { this.medalT -= dt; if (this.medalT <= 0.35) el.classList.remove('on'); return; }
    const M = this.medalQ?.shift();
    if (!M) return;
    el.innerHTML = `<div class="glow"></div><div class="art">${medalSvg(M.id, 50)}</div><div><small>MEDAL EARNED</small><b>${M.name}</b><span>${M.desc}</span></div>`;
    el.classList.add('on'); pop(el, 'translate(-50%, -10px)', 350, 'cubic-bezier(.2, 1.4, .4, 1)');
    this.medalT = 3.2;
    this.onMedalShown?.(M);
  }
  notice(text, color = '#fff', time = 2.5, prio = 2) {
    if (this.noticeT > 0.35 && prio < this.noticePrio) {        // something more important is up: wait in line
      if (this.noticeQ.length < 4) this.noticeQ.push([text, color, time, prio]);
      return;
    }
    const n = this.el.notice;
    n.textContent = text; n.style.color = color;
    n.classList.add('on'); pop(n, 'translate(-50%, 8px)', 200, 'ease-out');
    this.noticeT = time; this.noticePrio = prio;
  }
  // coach line: a few key hints shown at spawn until the player has used them
  coach(items, secs = 6) {
    const el = this.coachEl;
    this.coachItems = items;
    if (!items.length) { el.hidden = true; return; }
    el.innerHTML = items.map(([k, t]) => `<span>${k.map(kbd).join(' ')} ${esc(t)}</span>`).join('');
    el.hidden = false; el.classList.remove('off');
    clearTimeout(this._coachT); this._coachT = setTimeout(() => el.classList.add('off'), secs * 1000);
  }
  recoach() { if (this.coachItems && !this.coachEl.hidden && !this.coachEl.classList.contains('off')) this.coach(this.coachItems, 4); }   // device switched: same hints, new key caps
  // killer card under the death cam: who, with what, from how far
  deathCard(info) {
    const el = $('#deathCard');
    if (!info) { el.hidden = true; return; }
    el.querySelector('.by').textContent = info.self ? 'YOU DIED' : 'KILLED BY';
    const who = el.querySelector('.who');
    who.textContent = info.self ? '' : info.name; who.style.color = TEAM_CSS[info.team] || '#fff';
    const ic = !info.self && info.kw != null ? icon('kw', info.kw, { h: 16 }) : '';
    el.querySelector('.how').innerHTML = (ic ? `<span class="w">${ic}</span>` : '') + esc(info.self ? 'Pick a spawn point to deploy again' : [info.weapon, info.dist != null ? `${Math.round(info.dist)} m` : '', info.head ? 'HEADSHOT' : ''].filter(Boolean).join('  ·  '));
    el.hidden = false;
  }
  setClassRole(html) { $('#classRole').innerHTML = html; }
  killfeed(killer, victim, weapon, head, myId) {
    const d = document.createElement('div');
    const wname = KW_NAMES[weapon] || '?';
    const k = killer ? `<b style="color:${TEAM_CSS[killer.team]}">${esc(killer.name)}</b>` : '';
    // the weapon drawn (icons.js), named on hover; a headshot's mark after it
    const w = icon('kw', weapon, { h: 14, title: wname }) || `[${esc(wname)}]`;
    d.innerHTML = `${k}<span class="w">${w}${head ? icon('gadget', 'HEAD', { h: 12, cls: 'hs', title: 'Headshot' }) : ''}</span><b style="color:${TEAM_CSS[victim.team]}">${esc(victim.name)}</b>`;
    if ((killer && killer.id === myId) || victim.id === myId) d.classList.add('me');
    this.el.killfeed.prepend(d);
    while (this.el.killfeed.children.length > 4) this.el.killfeed.lastChild.remove();
    setTimeout(() => d.classList.add('fade'), 6000);
    setTimeout(() => d.remove(), 7000);
  }
  chat(name, team, text) {
    const d = document.createElement('div');
    d.innerHTML = name ? `<b style="color:${TEAM_CSS[team] || '#fff'}">${esc(name)}:</b> ${esc(text)}` : `<i>${esc(text)}</i>`;
    this.el.chatLog.appendChild(d);
    while (this.el.chatLog.children.length > 7) this.el.chatLog.firstChild.remove();
    setTimeout(() => d.classList.add('fade'), 9000);
  }
  // a red arc toward where a hit came from: thicker the more it did, a blast's wider, longer-lasting and orange-hot
  damageFrom(angle, dmg = 25, blast = false) { this.damageArcs.push({ a: angle, t: blast ? 1.8 : 1.2, w: Math.min(11, 4 + dmg / 8), half: blast ? 0.62 : 0.3, blast }); }

  // ------- overlay canvas: markers / tags / damage arcs -------
  drawOverlay(g, renderer) {
    const cv = this.el.overlay, ctx = this.overlayCtx;
    const dpr = Math.min(devicePixelRatio || 1, OVERLAY_DPR);
    const cs = cssSize(cv), W = cs.w, H = cs.h;   // (not cv.clientWidth: a layout in the middle of the frame)
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); fontLost(ctx); }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    if (!g.alive) return;
    const pt = { x: 0, y: 0, d: 0 };
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    // flags: markers and letters, then the distances under them (a pass each: one font each - setFont)
    const FP = this.flagPts || (this.flagPts = []), r = 13;
    g.map.flags.forEach((f, i) => {
      const st = g.flags[i], q = FP[i] || (FP[i] = { on: false, x: 0, y: 0, dist: 0 });
      q.on = renderer.project(f.x, f.y + 9, f.z, pt);
      if (!q.on) return;
      const dist = Math.hypot(f.x - g.pos[0], f.z - g.pos[2]);
      q.x = pt.x; q.y = pt.y; q.dist = dist;
      ctx.globalAlpha = dist < FLAG.radius ? 0.35 : 0.9;
      ctx.lineWidth = 2.5; ctx.strokeStyle = ownerCss(st.owner); ctx.fillStyle = 'rgba(0,0,0,0.45)';
      ctx.beginPath(); ctx.arc(pt.x, pt.y, r, 0, 7); ctx.fill(); ctx.stroke();
      if (st.cap !== 0 && Math.abs(st.cap) < 1) {
        ctx.strokeStyle = st.cap > 0 ? TEAM_CSS[1] : TEAM_CSS[0];
        ctx.beginPath(); ctx.arc(pt.x, pt.y, r + 4, -Math.PI / 2, -Math.PI / 2 + Math.abs(st.cap) * Math.PI * 2); ctx.stroke();
      }
      ctx.fillStyle = ownerCss(st.owner); setFont(ctx, '700 13px system-ui, sans-serif');
      ctx.fillText(f.name, pt.x, pt.y + 1);
    });
    setFont(ctx, '600 10px system-ui, sans-serif'); ctx.fillStyle = 'rgba(255,255,255,0.8)';
    for (let i = 0; i < g.map.flags.length; i++) {
      const q = FP[i];
      if (!q?.on) continue;
      ctx.globalAlpha = q.dist < FLAG.radius ? 0.35 : 0.9;
      ctx.fillText(`${Math.round(q.dist)} m`, q.x, q.y + r + 10);
    }
    ctx.globalAlpha = 1;
    for (const mark of g.marks.values()) {
      if (!renderer.project(mark.x, mark.y + 2.5, mark.z, pt)) continue;
      setFont(ctx, 'bold 12px system-ui'); ctx.lineWidth = 3; ctx.strokeStyle = '#19201b'; ctx.fillStyle = markColor(mark.kind, mark.order);
      const label = (MARK_GLYPH[mark.kind] || '◇') + ' ' + (mark.order ? 'ORDER · ' : '') + CALLOUT_LABELS[mark.kind].toUpperCase() +
        (mark.kind === CALLOUT.OBJECTIVE ? ' ' + g.map.flags[mark.target].name : '');
      ctx.strokeText(label, pt.x, pt.y); ctx.fillText(label, pt.x, pt.y);
    }
    // teammate tags & spotted enemies
    for (const p of g.others) {
      if (!p.alive || p.veh >= 0) continue;
      const dist = Math.hypot(p.x - g.pos[0], p.z - g.pos[2]);
      if (p.team === g.team) {
        const sq = p.squad === g.squad, reach = sq ? SQUAD_TAG : 70;
        if (dist > reach || !renderer.project(p.x, p.y + 2.15, p.z, pt)) continue;
        ctx.globalAlpha = sq ? Math.max(0.8, 1 - dist / reach) : Math.max(0.25, 1 - dist / reach);
        ctx.fillStyle = sq ? SQUAD_COLOR : TEAM_CSS[g.team]; setFont(ctx, sq ? '700 12px system-ui, sans-serif' : '600 11px system-ui, sans-serif');
        if (sq) { ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.65)'; ctx.strokeText(p.name, pt.x, pt.y - 10); }   // (outlined: legible against sky and grass alike)
        ctx.fillText(p.name, pt.x, pt.y - (sq ? 10 : 9));
        const w = sq ? 7 : 5, h = sq ? 8 : 6;
        ctx.beginPath(); ctx.moveTo(pt.x - w, pt.y - 2); ctx.lineTo(pt.x + w, pt.y - 2); ctx.lineTo(pt.x, pt.y - 2 + h); ctx.closePath();
        if (sq) { ctx.lineWidth = 2; ctx.stroke(); }
        ctx.fill();
      } else if (p.spotted > 0 && dist < 150) {
        if (!renderer.project(p.x, p.y + 2.2, p.z, pt)) continue;
        ctx.globalAlpha = Math.min(1, p.spotted);
        ctx.fillStyle = '#ff3b30';
        ctx.beginPath(); ctx.moveTo(pt.x - 6, pt.y - 4); ctx.lineTo(pt.x + 6, pt.y - 4); ctx.lineTo(pt.x, pt.y + 5); ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
    // vehicles: friendly labels, spotted enemies
    for (const v of g.vehiclesList || []) {
      if (!v.alive || v.id === g.pred.veh) continue;
      const dist = Math.hypot(v.x - g.pos[0], v.z - g.pos[2]);
      if (dist < 6 || dist > 220) continue;
      const friendly = v.team === g.team;
      if (!friendly && !(v.spotted > 0) && !onRadar(g, v)) continue;
      if (!renderer.project(v.x, v.y + VDEF[v.type].half[1] * 2 + 1.6, v.z, pt)) continue;
      ctx.globalAlpha = friendly ? Math.max(0.3, 1 - dist / 220) : onRadar(g, v) ? 1 : Math.min(1, v.spotted);
      ctx.strokeStyle = friendly ? TEAM_CSS[g.team] : '#ff3b30'; ctx.lineWidth = 2;
      ctx.strokeRect(pt.x - 7, pt.y - 5, 14, 10);
      if (friendly && dist < 80) { ctx.fillStyle = TEAM_CSS[g.team]; setFont(ctx, '600 10px system-ui'); ctx.fillText(['TANK', 'JEEP', 'HELI', 'CABLE CAR', 'BOAT', 'APC', 'AA', 'TRANSPORT', 'HMG', 'TOW', 'TRAIN', 'TRAIN', 'BOMBER', 'FLAK PIT'][v.type], pt.x, pt.y - 12); }
    }
    ctx.globalAlpha = 1;
    // a strike round's base targets our side spotted for the bombers (main.js baseSpots): a bracket over each, its name
    // and distance, at any range - larger for a bomber's crew, who drop on them
    const bs = g.baseSpots, BT = g.map.base?.targets;
    if (bs?.hash === g.map.hash && BT && g.strike?.attacker === g.team) {
      const aboard = g.predVeh?.type === 12, labels = [], off = new Map();
      for (let i = 0; i < bs.until.length; i++) if (bs.until[i] > g.time && BT[i] && renderer.project(BT[i].x, (BT[i].y ?? 0) + 4, BT[i].z, pt)) off.set(i, Math.hypot(pt.x - innerWidth / 2, pt.y - innerHeight / 2));
      for (const i of [...off.keys()].sort((a, b) => off.get(a) - off.get(b))) {   // (nearest the crosshair first)
        const until = bs.until[i];
        const t = BT[i], left = until - g.time;
        if (!t || !(left > 0) || !t.boxes.some((id) => g.map.alive[id])) continue;
        const y = (t.y ?? g.map.heightAt(t.x, t.z)) + 4;
        if (!renderer.project(t.x, y, t.z, pt)) continue;
        const s = aboard ? 16 : 11, d = Math.hypot(t.x - g.pos[0], y - g.pos[1], t.z - g.pos[2]);
        ctx.globalAlpha = Math.min(1, left / 3) * (0.75 + 0.25 * Math.sin(g.time * 6));
        ctx.strokeStyle = '#ff8a3d'; ctx.lineWidth = aboard ? 2.5 : 2;
        ctx.beginPath();
        bracket(ctx, pt.x, pt.y, s);
        ctx.stroke();
        setFont(ctx, '700 11px system-ui, sans-serif'); ctx.fillStyle = '#ff8a3d'; ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.6)';
        // named only where it clears the names already drawn (nearest the crosshair first): a base's targets far off overlap
        const label = `${t.kind.toUpperCase()} · ${Math.round(d)} m`, ly = pt.y - s - 6, lw = ctx.measureText(label).width;
        if (labels.some((q) => Math.abs(q.x - pt.x) < (q.w + lw) / 2 + 4 && Math.abs(q.y - ly) < 14)) continue;
        labels.push({ x: pt.x, y: ly, w: lw });
        ctx.strokeText(label, pt.x, ly); ctx.fillText(label, pt.x, ly);
      }
      ctx.globalAlpha = 1;
    }
    // a strike round's bombsight (main.js bombSight): the stick's footprint on the ground - each bomb's point, the first
    // one's reach as a ring - green with the target's name when it straddles one; where the last bombs went off
    // (G.bombHits) marked as they fall, ours brighter; BOMBS AWAY as a stick leaves
    const BS = g.bombSight;
    if (BS || (g.predVeh?.type === 12 && g.bombHits?.length)) this.drawBombHits(ctx, g, renderer, pt);
    if (BS) this.drawBombSight(ctx, g, renderer, pt, BS);
    else if (g.slingSight) this.drawSlingSight(ctx, g, renderer, pt, g.slingSight);
    else if (g.aimMarker && renderer.project(g.aimMarker[0], g.aimMarker[1], g.aimMarker[2], pt)) {
      const cannon = g.predVeh?.type === 0 && g.pred.seat === 0;
      const loading = cannon && g.predVeh.w[0].cd > 0.05;
      ctx.strokeStyle = loading ? '#f2c14e' : cannon ? SQUAD_COLOR : '#f2c14e'; ctx.lineWidth = 2;
      if (loading) {
        setFont(ctx, 'bold 11px system-ui'); ctx.fillStyle = ctx.strokeStyle;
        ctx.fillText(g.predVeh.w[0].cd.toFixed(1) + ' s', pt.x, pt.y + 21);
      }
      ctx.beginPath(); ctx.arc(pt.x, pt.y, 9, 0, 7); ctx.moveTo(pt.x - 15, pt.y); ctx.lineTo(pt.x - 9, pt.y); ctx.moveTo(pt.x + 9, pt.y); ctx.lineTo(pt.x + 15, pt.y); ctx.stroke();
    }
    // grenade warnings
    for (const pr of g.grenades) {
      const d = Math.hypot(pr.x - g.pos[0], pr.y - g.pos[1], pr.z - g.pos[2]);
      if (d > 9 || !renderer.project(pr.x, pr.y + 0.4, pr.z, pt)) continue;
      ctx.fillStyle = '#ffcc00'; setFont(ctx, '800 16px system-ui, sans-serif');
      ctx.fillText('⚠', pt.x, pt.y);
    }
    // objective arrow: the nearest flag worth fighting for, pinned to the screen edge when it is out of view
    let obj = null, od = Infinity;
    g.map.flags.forEach((f, i) => {
      const st = g.flags[i];
      if (st.owner === g.team && Math.abs(st.cap) < 0.02) return;
      const d = Math.hypot(f.x - g.pos[0], f.z - g.pos[2]);
      if (d > FLAG.radius && d < od) { od = d; obj = { f, st }; }
    });
    if (obj && !(renderer.project(obj.f.x, obj.f.y + 9, obj.f.z, pt) && pt.x > 40 && pt.x < W - 40 && pt.y > 60 && pt.y < H - 60)) {
      const dx = obj.f.x - g.pos[0], dz = obj.f.z - g.pos[2], cy_ = Math.cos(g.yaw), sy_ = Math.sin(g.yaw);
      const rel = Math.atan2(dx * cy_ - dz * sy_, -dx * sy_ - dz * cy_);   // 0 = straight ahead, + = to the right
      const ex = Math.sin(rel), ey = -Math.cos(rel);
      const k = Math.min((W / 2 - 46) / Math.max(1e-3, Math.abs(ex)), (H / 2 - 70) / Math.max(1e-3, Math.abs(ey)));
      const ax = W / 2 + ex * k, ay = H / 2 + ey * k;
      const rc = Math.cos(rel), rs = Math.sin(rel), at = (x, y) => [ax + x * rc - y * rs, ay + x * rs + y * rc];   // (turned by hand: no save / restore)
      ctx.fillStyle = ownerCss(obj.st.owner); ctx.globalAlpha = 0.9;
      ctx.beginPath(); ctx.moveTo(...at(0, -11)); ctx.lineTo(...at(8, 4)); ctx.lineTo(ax, ay); ctx.lineTo(...at(-8, 4)); ctx.closePath(); ctx.fill();
      setFont(ctx, '700 12px system-ui, sans-serif'); ctx.fillStyle = '#fff'; ctx.globalAlpha = 0.9;
      ctx.fillText(`${obj.f.name} ${Math.round(od)} m`, ax - ex * 26, ay - ey * 22);
      ctx.globalAlpha = 1;
    }
    // damage direction arcs
    const cx = W / 2, cy = H / 2;
    for (let i = this.damageArcs.length - 1; i >= 0; i--) {
      const a = this.damageArcs[i];
      a.t -= g.dt;
      if (a.t <= 0) { this.damageArcs.splice(i, 1); continue; }
      const ang = a.a - g.yaw;
      const al = Math.min(1, a.t) * 0.85, w = a.w ?? 6, half = a.half ?? 0.32;
      ctx.strokeStyle = a.blast ? `rgba(255,96,36,${al})` : `rgba(255,40,30,${al})`; ctx.lineWidth = w;
      ctx.beginPath(); ctx.arc(cx, cy, 90 + w / 2, -Math.PI / 2 - ang - half, -Math.PI / 2 - ang + half); ctx.stroke();
    }
  }

  // M: the whole battlefield, north up, on a map sheet: 50 m grid with references, capture zones, HQs, radio masts,
  // our soldiers and vehicles, spotted enemies, squad marks and our own position and heading
  showBigMap(on, closeLabel = '') {
    const el = this.el.bigmap || (this.el.bigmap = $('#bigmap'));
    if (!!on === el.classList.contains('open')) return;
    clearTimeout(this.bigMapT);
    if (on) {
      el.querySelector('.close').innerHTML = closeLabel;
      el.hidden = false;
      const cv = el.querySelector('canvas');
      el.style.setProperty('--from', String(this.el.mini.clientWidth / Math.max(1, cv.clientWidth)));
      void el.offsetWidth;   // start the grow from the minimap's size
      el.classList.add('open');
      this.el.mini.style.visibility = 'hidden';   // the minimap is what opened out
    } else {
      el.classList.remove('open');
      this.bigMapT = setTimeout(() => { if (!el.classList.contains('open')) { el.hidden = true; this.el.mini.style.visibility = ''; } }, 240);
    }
  }
  drawBigMap(g) {
    const el = this.el.bigmap; if (!el || el.hidden || !this.mapImg) return;
    // a phone's or tablet's sheet at most every 30 ms: it's a 2D canvas Safari's GPU process paints again whole each time
    // (the units on it move with the snapshots, 20 a second)
    if (deviceClass() !== 'desktop') { const now = performance.now(); if (now - (this.bigMapAt || 0) < 30) return; this.bigMapAt = now; }
    const cv = el.querySelector('canvas'), dpr = Math.min(2, devicePixelRatio || 1);
    const W = Math.round(cssSize(cv).w * dpr);
    if (W < 8) return;   // (not laid out yet - the first frames after it opens: the still layer can't be a canvas of no size)
    if (cv.width !== W) { cv.width = cv.height = W; }
    // the whole battlefield, north up, on a square sheet (bigRange() metres across, centred on the map's middle)
    const R = bigRange(), cx0 = 0, cz0 = 0;
    const ctx = cv.getContext('2d'), k = W / R, P = (x, z) => [(x - cx0) * k + W / 2, (z - cz0) * k + W / 2], u = dpr;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, W, W);
    // a map sheet: a square with softened corners
    const rad = W / 2 - u, cr = 10 * u;
    ctx.save(); ctx.beginPath(); ctx.roundRect(u, u, W - 2 * u, W - 2 * u, cr); ctx.clip();
    // what doesn't change while it's open - the ground, roads, grid and references, the combat line, the HQs - painted
    // once into a canvas of its own (bigMapSheet) and laid down whole: it had all been drawn again every frame
    ctx.drawImage(this.bigMapSheet(g, W, R, k, P, u), 0, 0);
    (g.map.cableLines || []).forEach((L, li) => cableLine(ctx, P(L.lo.x, L.lo.z), P(L.hi.x, L.hi.z), TEAM_CSS[L.team], 2.4 * u, cabinsOf(g, li).map((v) => P(v.x, v.z))));
    trainOnMap(ctx, g, P, 1.8 * u);
    // capture zones
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';   // (the labels' alignment: the still layer's own canvas has its own)
    g.map.flags.forEach((f, i) => {
      const [x, y] = P(f.x, f.z), o = g.flags[i].owner, col = ownerCss(o);
      ctx.fillStyle = col + '40'; ctx.strokeStyle = col; ctx.lineWidth = 2 * u;
      ctx.beginPath(); ctx.arc(x, y, FLAG.radius * k, 0, 7); ctx.fill(); ctx.stroke();
      ctx.font = `800 ${15 * u}px system-ui`; ctx.lineWidth = 4 * u; ctx.strokeStyle = 'rgba(0,0,0,.7)';
      ctx.strokeText(f.name, x, y); ctx.fillStyle = '#fff'; ctx.fillText(f.name, x, y);
      if (f.title) { ctx.font = `600 ${10 * u}px system-ui`; ctx.lineWidth = 3 * u; ctx.strokeText(f.title, x, y + FLAG.radius * k + 9 * u); ctx.fillStyle = col; ctx.fillText(f.title, x, y + FLAG.radius * k + 9 * u); }
    });
    for (const t of g.map.towers || []) { const [x, y] = P(t.x, t.z); mastIcon(ctx, x, y, 13 * u, t.dir >= 0 ? '#888' : TEAM_CSS[t.team]); }
    // vehicles and soldiers we know about
    for (const v of g.vehiclesList || []) if (v.alive && v.type === 12 && (v.team === g.team || v.spotted > 0 || onRadar(g, v))) { const [x, y] = P(v.x, v.z); planeMark(ctx, x, y, v.yaw, 16 * u, v.team === g.team ? TEAM_CSS[g.team] : '#ff3b30'); }   // bombers: ours, and the enemy's our radar sees
    for (const v of g.vehiclesList || []) {
      if (!v.alive || v.type === 3 || (v.type >= 10 && v.type !== 13) || (v.team !== g.team && !(v.spotted > 0))) continue;
      const [x, y] = P(v.x, v.z), sz = (v.type === 0 ? 6 : 5) * u;
      if (v.type === 13) { ctx.fillStyle = v.team === g.team ? TEAM_CSS[g.team] : '#ff3b30'; ctx.beginPath(); ctx.arc(x, y, 3.5 * u, 0, 7); ctx.fill(); continue; }
      ctx.save(); ctx.translate(x, y); ctx.rotate(-v.yaw);
      ctx.fillStyle = v.team === g.team ? TEAM_CSS[g.team] : '#ff3b30'; ctx.strokeStyle = 'rgba(0,0,0,.7)'; ctx.lineWidth = 1.2 * u;
      ctx.fillRect(-sz / 2, -sz * 0.7, sz, sz * 1.4); ctx.strokeRect(-sz / 2, -sz * 0.7, sz, sz * 1.4);
      ctx.restore();
    }
    for (const p of g.others) {
      if (!p.alive || p.veh >= 0 || (p.team !== g.team && !(p.spotted > 0))) continue;
      const [x, y] = P(p.x, p.z);
      ctx.fillStyle = p.team !== g.team ? '#ff3b30' : p.squad === g.squad ? SQUAD_COLOR : TEAM_CSS[g.team]; ctx.strokeStyle = 'rgba(0,0,0,.7)'; ctx.lineWidth = 1.2 * u;
      ctx.beginPath(); ctx.arc(x, y, 3 * u, 0, 7); ctx.fill(); ctx.stroke();
    }
    // the squad, marked out: a bigger dot ringed light, a ring round the vehicle a squadmate rides, and their names
    ctx.font = `600 ${11 * u}px system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const m of squadmates(g)) {
      const [x, y] = P(m.x, m.z);
      if (m.veh) { ctx.strokeStyle = SQUAD_COLOR; ctx.lineWidth = 2 * u; ctx.beginPath(); ctx.arc(x, y, 7 * u, 0, 7); ctx.stroke(); }
      else { ctx.fillStyle = SQUAD_COLOR; ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = 1.3 * u; ctx.beginPath(); ctx.arc(x, y, 5.2 * u, 0, 7); ctx.fill(); ctx.stroke(); }
      if (m.name) { ctx.lineWidth = 3 * u; ctx.strokeStyle = 'rgba(0,0,0,.7)'; ctx.strokeText(m.name, x, y - 11 * u); ctx.fillStyle = SQUAD_COLOR; ctx.fillText(m.name, x, y - 11 * u); }
    }
    for (const mark of g.marks.values()) {
      const [x, y] = P(mark.x, mark.z);
      ctx.fillStyle = markColor(mark.kind, mark.order); ctx.font = `bold ${15 * u}px system-ui`;
      ctx.fillText(MARK_GLYPH[mark.kind] || '◇', x, y);
    }
    // us: an arrow along our heading
    const [mx, my] = P(g.pos[0], g.pos[2]);
    ctx.save(); ctx.translate(mx, my); ctx.rotate(-g.yaw);
    ctx.fillStyle = '#f2c14e'; ctx.strokeStyle = 'rgba(0,0,0,.85)'; ctx.lineWidth = 2 * u;
    ctx.beginPath(); ctx.moveTo(0, -13 * u); ctx.lineTo(8.5 * u, 8.5 * u); ctx.lineTo(0, 3.5 * u); ctx.lineTo(-8.5 * u, 8.5 * u); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();
    ctx.restore();   // the sheet clip
    ctx.strokeStyle = 'rgba(233,236,228,.35)'; ctx.lineWidth = 1.5 * u;
    ctx.beginPath(); ctx.roundRect(1.5 * u, 1.5 * u, W - 3 * u, W - 3 * u, cr); ctx.stroke();
    const ref = el.querySelector('.ref'), txt = `YOU · ${gridRef(g.pos[0], g.pos[2])}`;
    if (ref.textContent !== txt) ref.textContent = txt;
  }

  // the open map's still layer (drawBigMap): painted again only when the sheet's size, the map or its image changes
  bigMapSheet(g, W, R, k, P, u) {
    const S = this.bigSheet;
    if (S && S.W === W && S.R === R && S.map === g.map && S.img === this.mapImg && S.bound === PLAY_BOUND) return S.cv;
    const cv = S?.cv || document.createElement('canvas');
    cv.width = cv.height = W;
    const ctx = cv.getContext('2d');
    ctx.fillStyle = '#0b0f0d'; ctx.fillRect(0, 0, W, W);
    { const [x0, y0] = P(-MAP_SIZE / 2, -MAP_SIZE / 2); ctx.drawImage(this.mapImg, x0, y0, MAP_SIZE * k, MAP_SIZE * k); }
    ctx.fillStyle = 'rgba(8,10,9,.18)'; ctx.fillRect(0, 0, W, W);
    // roads
    ctx.strokeStyle = 'rgba(214,196,150,.55)'; ctx.lineWidth = 2.2 * u; ctx.lineCap = ctx.lineJoin = 'round';
    for (const r of g.map.roads || []) { if (r.path) continue; ctx.lineWidth = 2.2 * u * (r.wide ? Math.max(...r.wide) / ROAD_HALF : 1); ctx.beginPath(); r.pts.forEach((q, i) => { const [x, y] = P(q[0], q[1]); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); ctx.stroke(); }
    // grid and references
    ctx.strokeStyle = 'rgba(233,236,228,.12)'; ctx.lineWidth = 1;
    ctx.font = `600 ${9 * u}px ui-monospace, Menlo, monospace`; ctx.fillStyle = 'rgba(233,236,228,.55)'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (let v = -MAP_SIZE / 2; v <= MAP_SIZE / 2 + 0.1; v += 50) {
      const [a] = P(v, 0), [, b] = P(0, v);
      ctx.beginPath(); ctx.moveTo(a, 0); ctx.lineTo(a, W); ctx.moveTo(0, b); ctx.lineTo(W, b); ctx.stroke();
      if (v + 25 < MAP_SIZE / 2) {
        const [lx] = P(v + 25, 0), [, ly] = P(0, v + 25);
        // references just inside the edge: columns along the top, rows down the left
        if (lx > 22 * u && lx < W - 22 * u) ctx.fillText(gridRef(v + 25, 0).slice(0, 2), lx, 11 * u);
        if (ly > 22 * u && ly < W - 22 * u) ctx.fillText(gridRef(0, v + 25).slice(2), 12 * u, ly);
      }
    }
    { const b = PLAY_BOUND; combatLine(ctx, [P(-b, -b), P(b, -b), P(b, b), P(-b, b)], 2 * u, 9 * u, (c) => c.rect(0, 0, W, W)); }
    g.map.hqs.forEach((hq, t) => {
      const [x, y] = P(hq.x, hq.z), h = 10 * u;
      ctx.fillStyle = TEAM_CSS[t]; ctx.strokeStyle = 'rgba(0,0,0,.6)'; ctx.lineWidth = 2 * u;
      ctx.fillRect(x - h, y - h, 2 * h, 2 * h); ctx.strokeRect(x - h, y - h, 2 * h, 2 * h);
      ctx.font = `800 ${9 * u}px system-ui`; ctx.fillStyle = '#000'; ctx.fillText('HQ', x, y + 0.5);
    });
    this.bigSheet = { cv, W, R, map: g.map, img: this.mapImg, bound: PLAY_BOUND };
    return cv;
  }

  drawMinimap(g) {
    const cv = this.el.mini, ctx = this.miniCtx, S = cv.width;
    if (!this.mapImg) return;
    const range = 170; // meters visible
    const scale = S / range;
    // (no ctx.save(): each is a copy of the canvas state on the browser's heap, swept only in a full GC. The disc is a
    // mask laid over what's drawn - destination-in - in place of a clip, and the transform is set back by hand)
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, S, S);
    ctx.translate(S / 2, S / 2);
    ctx.rotate(g.yaw); // heading-up
    ctx.scale(scale, scale);
    ctx.translate(-g.pos[0], -g.pos[2]);
    ctx.globalAlpha = 0.9;
    ctx.drawImage(this.mapImg, -MAP_SIZE / 2, -MAP_SIZE / 2, MAP_SIZE, MAP_SIZE);
    ctx.globalAlpha = 1;
    // 50 m grid, like the map sheet it is
    ctx.strokeStyle = 'rgba(233,236,228,0.13)'; ctx.lineWidth = 1 / scale;
    ctx.beginPath();
    const x0 = Math.floor((g.pos[0] - range) / 50) * 50, z0 = Math.floor((g.pos[2] - range) / 50) * 50;
    for (let x = x0; x <= g.pos[0] + range; x += 50) { ctx.moveTo(x, g.pos[2] - range); ctx.lineTo(x, g.pos[2] + range); }
    for (let z = z0; z <= g.pos[2] + range; z += 50) { ctx.moveTo(g.pos[0] - range, z); ctx.lineTo(g.pos[0] + range, z); }
    ctx.stroke();
    { const b = PLAY_BOUND, R = range * 2, px = g.pos[0], pz = g.pos[2];
      if (Math.abs(px) + range > b || Math.abs(pz) + range > b) combatLine(ctx, [[-b, -b], [b, -b], [b, b], [-b, b]], 2 / scale, 7 / scale, (c) => c.rect(px - R, pz - R, 2 * R, 2 * R)); }
    g.map.flags.forEach((f, i) => {
      const o = g.flags[i].owner;
      ctx.fillStyle = ownerCss(o) + '55'; ctx.strokeStyle = ownerCss(o); ctx.lineWidth = 1.5 / scale;
      ctx.beginPath(); ctx.arc(f.x, f.z, FLAG.radius, 0, 7); ctx.fill(); ctx.stroke();
    });
    (g.map.cableLines || []).forEach((L, li) => cableLine(ctx, [L.lo.x, L.lo.z], [L.hi.x, L.hi.z], TEAM_CSS[L.team], 2.2 / scale, cabinsOf(g, li).map((v) => [v.x, v.z])));
    trainOnMap(ctx, g, (x, z) => [x, z], 1.6 / scale);
    for (const v of g.vehiclesList || []) if (v.alive && v.type === 12 && (v.team === g.team || v.spotted > 0 || onRadar(g, v))) planeMark(ctx, v.x, v.z, v.yaw, 14 / scale * 2, v.team === g.team ? TEAM_CSS[g.team] : '#ff3b30');
    for (const v of g.vehiclesList || []) {
      if (!v.alive || v.type === 3 || v.type >= 10 || (v.team !== g.team && !(v.spotted > 0))) continue;
      ctx.fillStyle = v.team === g.team ? TEAM_CSS[g.team] : '#ff3b30';
      const sz = (v.type === 0 ? 5 : 4) / scale * 2;
      fillTurnedRect(ctx, v.x, v.z, -v.yaw, 0, 0, sz, sz * 1.4);
    }
    for (const p of g.others) {
      if (!p.alive || p.veh >= 0) continue;
      if (p.team !== g.team && !(p.spotted > 0)) continue;
      ctx.fillStyle = p.team !== g.team ? '#ff3b30' : p.squad === g.squad ? SQUAD_COLOR : TEAM_CSS[g.team];
      ctx.beginPath(); ctx.arc(p.x, p.z, 2.6 / scale * 2, 0, 7); ctx.fill();
    }
    // the squad, marked out: a bigger dot ringed light, a ring round the vehicle a squadmate rides
    for (const m of squadmates(g)) {
      if (m.veh) { ctx.strokeStyle = SQUAD_COLOR; ctx.lineWidth = 1.8 / scale; ctx.beginPath(); ctx.arc(m.x, m.z, 6 / scale, 0, 7); ctx.stroke(); }
      else { ctx.fillStyle = SQUAD_COLOR; ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = 1.2 / scale; ctx.beginPath(); ctx.arc(m.x, m.z, 4.6 / scale, 0, 7); ctx.fill(); ctx.stroke(); }
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'destination-in'; ctx.fillStyle = '#000';
    ctx.beginPath(); ctx.arc(S / 2, S / 2, S / 2 - 1, 0, 7); ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
    // flag letters (unrotated text)
    setFont(ctx, '700 11px system-ui'); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    g.map.flags.forEach((f, i) => {
      const dx = f.x - g.pos[0], dz = f.z - g.pos[2];
      const c = Math.cos(g.yaw), s = Math.sin(g.yaw);
      const rx = (dx * c - dz * s) * scale, ry = (dx * s + dz * c) * scale;
      const r = Math.hypot(rx, ry), m = S / 2 - 10;
      const k = r > m ? m / r : 1;
      ctx.fillStyle = ownerCss(g.flags[i].owner);
      ctx.fillText(f.name, S / 2 + rx * k, S / 2 + ry * k);
    });
    for (const t of g.map.towers || []) {   // radio masts in their team's colour (grey once down)
      const dx = t.x - g.pos[0], dz = t.z - g.pos[2], c = Math.cos(g.yaw), s = Math.sin(g.yaw);
      const rx = (dx * c - dz * s) * scale, ry = (dx * s + dz * c) * scale, r = Math.hypot(rx, ry), m = S / 2 - 10, k = r > m ? m / r : 1;
      mastIcon(ctx, S / 2 + rx * k, S / 2 + ry * k, 6, t.dir >= 0 ? '#777' : TEAM_CSS[t.team]);
    }
    for (const mark of g.marks.values()) {
      const dx = mark.x - g.pos[0], dz = mark.z - g.pos[2], c = Math.cos(g.yaw), s = Math.sin(g.yaw);
      const k = Math.min(scale, (S / 2 - 9) / (Math.hypot(dx, dz) || 1));
      ctx.fillStyle = markColor(mark.kind, mark.order); setFont(ctx, 'bold 14px system-ui');
      ctx.fillText(MARK_GLYPH[mark.kind] || '◇', S / 2 + (dx * c - dz * s) * k, S / 2 + (dx * s + dz * c) * k);
    }
    // self arrow
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.moveTo(S / 2, S / 2 - 7); ctx.lineTo(S / 2 + 5, S / 2 + 5); ctx.lineTo(S / 2, S / 2 + 2); ctx.lineTo(S / 2 - 5, S / 2 + 5); ctx.fill();
    ctx.strokeStyle = 'rgba(233,236,228,0.22)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(S / 2, S / 2, S / 2 - 1, 0, 7); ctx.stroke();
    ctx.fillStyle = 'rgba(233,236,228,0.55)'; setFont(ctx, '600 9px system-ui');
    ctx.fillText(gridRef(g.pos[0], g.pos[2]), S / 2, S - 9);
  }

  // ------- deploy screen -------
  // release the mouse so the spawn map can be clicked (the deploy button re-captures it)
  showDeploy(on) { this.el.deploy.hidden = !on; if (on) $('#deathCard').hidden = true; }   // the mouse stays captured: main.js shows the game's pointer
  // the map sheet over the live overhead view (main.js overheadCam): the land beyond the edge darkened, the 100 m grid
  // with its references, cable cars, capture zones, masts and HQs. viewTeam: whose side the masts are named from
  // (null: neither, the lobby's). The deploy screen and the lobby draw it.
  drawSheet(cv, ctx, g, renderer, viewTeam) {
    const dpr = Math.min(2, devicePixelRatio || 1), cs = cssSize(cv), W = cs.w, H = cs.h;
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const o = { x: 0, y: 0, d: 0 }, P = (x, y, z) => { const r = renderer.project(x, y, z, o); return r ? { x: r.x, y: r.y } : null; };
    const pxPerM = (() => { const a = P(0, 5, 0), b = P(10, 5, 0); return a && b ? Math.hypot(b.x - a.x, b.y - a.y) / 10 : 1; })();
    // darken everything beyond the battlefield edge
    const hm = MAP_SIZE / 2, corners = [[-hm, -hm], [hm, -hm], [hm, hm], [-hm, hm]].map(([x, z]) => P(x, 4, z));
    if (corners.every(Boolean)) {
      ctx.fillStyle = 'rgba(6, 8, 10, .82)'; ctx.beginPath(); ctx.rect(0, 0, W, H);
      ctx.moveTo(corners[0].x, corners[0].y); for (let i = 3; i >= 0; i--) ctx.lineTo(corners[i].x, corners[i].y);
      ctx.closePath(); ctx.fill('evenodd');
      this.sheetRight = Math.max(...corners.map((c) => c.x));   // (main.js portraitRoom: the room between the sheet and the panel)
      const pr = this.portraitRect; if (pr && cv === this.el.deployMap) ctx.clearRect(pr.x, pr.y, pr.w, pr.h);   // (the deploy screen's soldier shows through)
      ctx.strokeStyle = 'rgba(255,255,255,.25)'; ctx.lineWidth = 1; ctx.beginPath(); corners.forEach((c, i) => (i ? ctx.lineTo(c.x, c.y) : ctx.moveTo(c.x, c.y))); ctx.closePath(); ctx.stroke();
    }
    // 100 m grid with references along the edges: the deploy view is a map sheet
    if (corners.every(Boolean)) {
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.strokeStyle = 'rgba(233,236,228,0.09)'; ctx.lineWidth = 1; ctx.font = '600 10px ui-monospace, Menlo, monospace'; ctx.fillStyle = 'rgba(233,236,228,0.4)';
      for (let v = -hm; v <= hm + 0.1; v += 100) {
        const a = P(v, 4, -hm), b = P(v, 4, hm), c2 = P(-hm, 4, v), d2 = P(hm, 4, v);
        if (a && b) { ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); }
        if (c2 && d2) { ctx.beginPath(); ctx.moveTo(c2.x, c2.y); ctx.lineTo(d2.x, d2.y); ctx.stroke(); }
        if (v + 50 < hm) {
          const lt = P(v + 50, 4, -hm), ll = P(-hm, 4, v + 50);
          if (lt) ctx.fillText(gridRef(v + 50, 0).slice(0, 2), lt.x, lt.y - 9);
          if (ll) ctx.fillText(gridRef(0, v + 50).slice(2), ll.x - 14, ll.y);
        }
      }
    }
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const L of g.map.cableLines || []) {   // the cable cars
      const a = P(L.lo.x, L.pts[0][1] - 5, L.lo.z), b = P(L.hi.x, L.hi.y, L.hi.z);
      if (a && b) cableLine(ctx, [a.x, a.y], [b.x, b.y], TEAM_CSS[L.team], 2.4);
    }
    // the railway and the armoured train, in the colour of whoever holds it (its deploy point is marked with the flags')
    trainOnMap(ctx, g, (x, z, y) => { const r = P(x, y ?? g.map.heightAt(x, z), z); return r ? [r.x, r.y] : null; }, Math.max(1.5, 1.6 * pxPerM));
    // capture zones
    g.map.flags.forEach((f, i) => {
      const c = P(f.x, f.y, f.z); if (!c) return;
      const own = g.flags[i].owner, rad = FLAG.radius * pxPerM;
      ctx.fillStyle = ownerCss(own) + '30'; ctx.strokeStyle = ownerCss(own); ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(c.x, c.y, rad, 0, 7); ctx.fill(); ctx.stroke();
      ctx.font = '800 16px system-ui'; ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,.7)';
      ctx.strokeText(f.name, c.x, c.y); ctx.fillStyle = '#fff'; ctx.fillText(f.name, c.x, c.y);
      if (f.title) {
        ctx.font = '600 11px system-ui'; ctx.lineWidth = 3;
        ctx.strokeText(f.title, c.x, c.y + rad + 9); ctx.fillText(f.title, c.x, c.y + rad + 9);
      }
    });
    for (const t of g.map.towers || []) {
      const c = P(t.x, t.y, t.z); if (!c) continue;
      const down = t.dir >= 0, col = down ? '#888' : TEAM_CSS[t.team];
      mastIcon(ctx, c.x, c.y, 11, col);
      ctx.font = '700 10px system-ui'; ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.7)';
      const label = down ? 'MAST DOWN' : viewTeam == null ? `${TEAM_NAMES[t.team]} MAST` : t.team === viewTeam ? 'OUR MAST · GUARD' : 'ENEMY MAST';
      ctx.strokeText(label, c.x, c.y + 18); ctx.fillStyle = col; ctx.fillText(label, c.x, c.y + 18);
    }
    g.map.hqs.forEach((hq, t) => {
      const c = P(hq.x, hq.y, hq.z); if (!c) return;
      ctx.fillStyle = TEAM_CSS[t]; ctx.strokeStyle = 'rgba(0,0,0,.6)'; ctx.lineWidth = 2;
      ctx.fillRect(c.x - 11, c.y - 11, 22, 22); ctx.strokeRect(c.x - 11, c.y - 11, 22, 22);
      ctx.font = '800 10px system-ui'; ctx.fillStyle = '#000'; ctx.fillText('HQ', c.x, c.y + 0.5);
    });
    return { ctx, P, pxPerM };
  }
  // the lobby (public/js/lobby.js): only the live battle shows, no sheet over it (flags, HQs and the grid wait for the
  // deploy screen); the canvas is kept sized and clear, since the lobby's swap (captureLobbyView) composites it
  // The land outside the combat line is blurred a little (#lobbyBlur: a backdrop blur clipped to everything but the
  // line as projected; on touch devices a light shade instead, style.css), the clip written only when it moves.
  drawLobby(cv, renderer, blur) {
    const dpr = Math.min(2, devicePixelRatio || 1), cs = cssSize(cv), w = Math.round(cs.w * dpr), h = Math.round(cs.h * dpr);
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    else if (!cv.dataset.clear) (this.lobbyCtx ||= cv.getContext('2d')).clearRect(0, 0, w, h);
    cv.dataset.clear = '1';
    const o = { x: 0, y: 0, d: 0 }, b = PLAY_BOUND, pts = [];
    for (const [x, z] of [[-b, -b], [b, -b], [b, b], [-b, b]]) { const r = renderer.project(x, 4, z, o); if (!r) break; pts.push(`${r.x.toFixed(1)}px ${r.y.toFixed(1)}px`); }
    const clip = pts.length === 4 ? `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${pts.join(', ')}, ${pts[0]}, 0 0)` : 'none';
    if (blur.dataset.clip !== clip) { blur.dataset.clip = clip; blur.style.clipPath = clip; blur.hidden = clip === 'none'; }
  }
  // markers projected over the live overhead view of the battlefield (main.js frames it with overheadCam)
  drawDeploy(g, renderer) {
    const { ctx, P, pxPerM } = this.drawSheet(this.el.deployMap, this.deployCtx, g, renderer, g.team);
    const pts = this.spawnOptions(g);
    if (!pts.some((p) => p.id === this.selectedSpawn)) this.selectedSpawn = this.nearestSpawn(g, g.deathPos);
    this.spawnListDom(g, pts);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    // teammates; the squad marked out - a bigger dot ringed light, a ring round a vehicle one rides, their names
    for (const p of g.others) {
      if (!p.alive || p.team !== g.team || p.squad === g.squad || p.veh >= 0) continue;
      const c = P(p.x, p.y, p.z); if (!c) continue;
      ctx.fillStyle = TEAM_CSS[g.team]; ctx.strokeStyle = 'rgba(0,0,0,.7)'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(c.x, c.y, 3.5, 0, 7); ctx.fill(); ctx.stroke();
    }
    ctx.font = '600 11px system-ui, sans-serif';
    for (const m of squadmates(g)) {
      const c = P(m.x, m.y, m.z); if (!c) continue;
      if (m.veh) { ctx.strokeStyle = SQUAD_COLOR; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(c.x, c.y, 8, 0, 7); ctx.stroke(); }
      else { ctx.fillStyle = SQUAD_COLOR; ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.arc(c.x, c.y, 6, 0, 7); ctx.fill(); ctx.stroke(); }
      if (m.name) { ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.7)'; ctx.strokeText(m.name, c.x, c.y + 15); ctx.fillStyle = SQUAD_COLOR; ctx.fillText(m.name, c.x, c.y + 15); }
    }
    // our side's transport plane: its drop zone along its track, dashed, an arrowhead the way it flies
    const dz = g.airdrop?.line;
    this.dropLinePx = null;
    if (dz) {
      const line = dz.map(([x, z]) => P(x, g.map.heightAt(x, z), z));   // (evenly along it: it curves)
      if (line.every(Boolean)) {
        this.dropLinePx = line;   // (pickSpawnAt: a click along it picks where to jump)
        const b = line.at(-1), q = line.at(-2), m = line[line.length >> 1];
        const sel = this.selectedSpawn === AIRDROP_SPAWN, ang = Math.atan2(b.y - q.y, b.x - q.x);
        ctx.strokeStyle = sel ? '#fff' : TEAM_CSS[g.team]; ctx.lineWidth = sel ? 3 : 2; ctx.setLineDash([8, 6]);
        ctx.beginPath(); for (const p of line) ctx.lineTo(p.x, p.y); ctx.stroke(); ctx.setLineDash([]);
        ctx.fillStyle = ctx.strokeStyle; ctx.beginPath();
        ctx.moveTo(b.x + Math.cos(ang) * 9, b.y + Math.sin(ang) * 9);
        ctx.lineTo(b.x + Math.cos(ang + 2.5) * 9, b.y + Math.sin(ang + 2.5) * 9);
        ctx.lineTo(b.x + Math.cos(ang - 2.5) * 9, b.y + Math.sin(ang - 2.5) * 9); ctx.fill();
        ctx.font = '700 10px system-ui'; ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.7)';
        const mx = m.x, my = m.y - 12;
        ctx.strokeText('DROP ZONE', mx, my); ctx.fillStyle = '#fff'; ctx.fillText('DROP ZONE', mx, my);
      }
    }
    // spawn choices (pulsing ring on the selected one)
    this.deployPts = [];
    const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 220);
    for (const p of pts) {
      const y = p.y !== undefined ? p.y : p.id === 255 ? g.map.hqs[g.team].y : g.map.flags[p.id].y;
      const c = P(p.x, y, p.z); if (!c) continue;
      if (!(p.bomber && p.blocked && p.id !== this.selectedSpawn)) this.deployPts.push({ id: p.id, x: c.x, y: c.y });   // (a bomber with none to board can't be clicked onto)
      const sel = p.id === this.selectedSpawn, rad = p.mate ? 11 : Math.max(24, FLAG.radius * pxPerM * 1.35);
      if (p.blocked) {   // the squadmate picked, no spawn just now: why, over them
        ctx.font = '700 10px system-ui'; ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.7)';
        ctx.strokeText(p.blocked, c.x, c.y + rad + 12); ctx.fillStyle = '#ff4a3a'; ctx.fillText(p.blocked, c.x, c.y + rad + 12);
      }
      if (p.contested) {   // under attack: still a spawn point, with a warning over it
        ctx.font = '700 10px system-ui'; ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.7)';
        ctx.strokeText('CONTESTED', c.x, c.y - rad - 8); ctx.fillStyle = '#ff4a3a'; ctx.fillText('CONTESTED', c.x, c.y - rad - 8);
      }
      if (p.mate && sel) { ctx.font = '700 11px system-ui'; ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.7)'; ctx.strokeText(p.mate, c.x, c.y - 19); ctx.fillStyle = '#fff'; ctx.fillText(p.mate, c.x, c.y - 19); }
      ctx.strokeStyle = sel ? '#fff' : TEAM_CSS[g.team]; ctx.lineWidth = sel ? 3 + pulse * 2 : 2;
      ctx.setLineDash(sel ? [] : [6, 5]);
      ctx.beginPath(); ctx.arc(c.x, c.y, rad + (sel ? pulse * 4 : 0), 0, 7); ctx.stroke();
    }
    ctx.setLineDash([]);
    const t = Math.max(0, g.respawn);
    const held = pts.find((p) => p.blocked && p.id === this.selectedSpawn), why = held && { 'DOWN': 'is down', 'NO SEAT': 'has no free seat', 'IN THE AIR': 'is in the air', 'IN A FIREFIGHT': 'is in a firefight' }[held.blocked];
    this.set('dinfo', this.el.deployInfo, held?.bomber && g.waitInfo === undefined ? (g.deployRequested ? `Waiting for a bomber · ${held.blocked.toLowerCase()}` : `No bomber to board · ${held.blocked.toLowerCase()} · you’ll deploy when one is`) : held && g.waitInfo === undefined ? (g.deployRequested ? `Waiting for ${held.name} · ${held.blocked.toLowerCase()}` : `${held.name} ${why} · you’ll deploy when they’re clear`) : g.waitInfo !== undefined ? g.waitInfo : g.deployRequested ? (t > 0.05 ? `Deploying in ${t.toFixed(1)} s` : 'Deploying…') : t > 0 ? `Ready in ${t.toFixed(1)} s` : 'Ready');
    this.set('dteam', this.el.teamTag, `${TEAM_NAMES[g.team]}`);
    this.el.teamTag.style.color = TEAM_CSS[g.team];
  }
  // the spawn choices as a list beside the map (the map stays clickable too)
  spawnListDom(g, pts) {
    const key = pts.map((p) => `${p.id}:${p.mate || ''}:${p.contested ? 1 : 0}:${p.blocked || ''}`).join(',') + '|' + this.selectedSpawn + '|' + g.team;
    const drop = pts.find((p) => p.id === AIRDROP_SPAWN), dropText = drop ? (drop.call ? `ON CALL · ${Math.ceil(drop.wait)} S` : drop.wait > 0.05 ? `IN ${Math.ceil(drop.wait)} S` : 'JUMP NOW') : '';
    const ship = pts.find((p) => p.id === AIRSHIP_SPAWN), shipText = !ship ? '' : ship.wait > 0.05 ? `IN ${Math.ceil(ship.wait)} S` : ship.left < 20 ? `${Math.ceil(ship.left)} S LEFT` : 'JUMP NOW';
    // (the airdrop's countdown is written into its row as it runs: the list rebuilt each second had swallowed clicks)
    const fresh = !!drop && !drop.call && drop.wait > 0.05 && this.selectedSpawn !== AIRDROP_SPAWN;   // (flashing while the plane comes in and it isn't picked)
    if (this.cache.spawnList === key) {
      if (ship && this.cache.shipText !== shipText) { this.cache.shipText = shipText; const r = $('#spawnList .ship .ref'); if (r) r.textContent = shipText; }
      if (drop && this.cache.dropText !== dropText) { this.cache.dropText = dropText; const r = $('#spawnList .drop .ref'); if (r) r.textContent = dropText; }
      if (this.cache.dropFresh !== fresh) { this.cache.dropFresh = fresh; $('#spawnList .drop')?.classList.toggle('fresh', fresh); }
      return;
    }
    this.cache.dropFresh = fresh;
    this.cache.spawnList = key; this.cache.dropText = dropText; this.cache.shipText = shipText;
    const el = $('#spawnList');
    el.innerHTML = pts.map((p) => {
      const isHq = p.id === 255, f = !isHq && !p.mate ? g.map.flags[p.id] : null;
      const sym = isHq ? 'HQ' : f ? f.name : '';
      // a mark in the sym for what isn't a flag: the vehicle a squadmate rides, the beacon, the bomber, the train
      const mk = p.vt != null ? icon('veh', p.vt, { h: 11 }) : p.id === BEACON_SPAWN ? icon('gadget', 'BEACON', { h: 12 }) : p.bomber ? icon('veh', 12, { h: 11 }) : p.id === TRAIN_SPAWN ? icon('veh', 10, { h: 11 }) : '';
      const label = isHq ? 'Headquarters' : f ? (f.title || `Flag ${f.name}`) : p.id === BEACON_SPAWN ? 'Squad beacon' : p.id === AIRDROP_SPAWN ? 'Airdrop' : p.id === AIRSHIP_SPAWN ? 'Airship' : p.bomber ? 'Bomber' : p.veh ? `In ${p.mate}` : `On ${p.mate}`;
      if (p.bomber) return `<button data-id="${p.id}" class="${p.id === this.selectedSpawn ? 'on' : ''}${p.blocked && p.id !== this.selectedSpawn ? ' held' : ''}" style="color:${TEAM_CSS[g.team]}"${p.blocked && p.id !== this.selectedSpawn ? ' aria-disabled="true"' : ''}><span class="sym mate">${mk}</span><span style="color:var(--fg)">${label}</span>${p.blocked ? `<span class="ref" style="color:var(--danger)">${p.blocked}</span>` : `<span class="ref">${g.strike.reserve} LEFT${g.strike.aloft ? ` · ${g.strike.aloft} UP` : ''}</span>`}</button>`;
      if (p.id === AIRSHIP_SPAWN) return `<button data-id="${p.id}" class="ship${p.id === this.selectedSpawn ? ' on' : ''}" style="color:${TEAM_CSS[g.team]}"><span class="sym mate"></span><span style="color:var(--fg)">${label}</span><span class="ref">${shipText}</span></button>`;
      if (p.id === AIRDROP_SPAWN) return `<button data-id="${p.id}" class="drop${p.id === this.selectedSpawn ? ' on' : ''}${fresh ? ' fresh' : ''}" style="color:${TEAM_CSS[g.team]}"><span class="sym mate"></span><span style="color:var(--fg)">${label}</span><span class="ref">${dropText}</span></button>`;
      if (p.blocked) return `<button data-id="${p.id}" class="${p.id === this.selectedSpawn ? 'on' : ''}" style="color:${TEAM_CSS[g.team]}"><span class="sym mate">${mk}</span><span style="color:var(--fg)">${esc(label)}</span><span class="ref" style="color:var(--danger)">${p.blocked}</span></button>`;
      if (p.contested) return `<button data-id="${p.id}" class="${p.id === this.selectedSpawn ? 'on' : ''}" style="color:${TEAM_CSS[g.team]}"><span class="sym">${mk || esc(sym)}</span><span style="color:var(--fg)">${esc(label)}</span><span class="ref" style="color:var(--danger)">CONTESTED</span></button>`;
      return `<button data-id="${p.id}" class="${p.id === this.selectedSpawn ? 'on' : ''}" style="color:${TEAM_CSS[g.team]}"><span class="sym${p.mate ? ' mate' : ''}">${mk || esc(sym)}</span><span style="color:var(--fg)">${esc(label)}</span><span class="ref">${gridRef(p.x, p.z)}</span></button>`;
    }).join('');
    for (const b of el.querySelectorAll('button')) b.onclick = () => { if (b.getAttribute('aria-disabled')) return; this.selectedSpawn = Number(b.dataset.id); this.cache.spawnList = ''; };   // (a bomber with none to board: not picked - spawnOptions)
  }
  // spawn point (HQ or a held flag) closest to pos; HQ when there is no position
  nearestSpawn(g, pos) {
    const pts = this.spawnOptions(g);
    let best = pts.some((p) => p.id === 255) ? 255 : (pts.find((p) => p.bomber && !p.blocked) || pts.find((p) => p.id === AIRDROP_SPAWN) || pts[0])?.id ?? 255, bd = Infinity;   // (no HQ - a strike round's attackers: a bomber, else the airdrop)
    if (pos) for (const p of pts) { if (p.mate) continue; const d = Math.hypot(p.x - pos[0], p.z - pos[1]); if (d < bd) { bd = d; best = p.id; } }
    return best;
  }
  spawnOptions(g) {
    const S = g.strike, attacking = !!S && S.attacker === g.team;
    const pts = attacking ? [] : [{ id: 255, x: g.map.hqs[g.team].x, z: g.map.hqs[g.team].z }];   // (a strike round's attackers have no HQ: game.js spawnPoints)
    // held flags, always open; one with an enemy on it is marked contested (a warning, not a lock)
    g.map.flags.forEach((f, i) => { if (g.flags[i].owner === g.team) pts.push({ id: i, x: f.x, z: f.z, contested: !!g.flags[i].contested }); });
    const beacon = g.marks?.get('beacon');   // (the squad's spawn beacon, while it stands)
    if (beacon) pts.push({ id: BEACON_SPAWN, x: beacon.x, y: beacon.y, z: beacon.z, mate: 'beacon' });
    const drop = g.airdrop;   // (our side's transport plane, on its way to its drop zone or over it: main.js airdropState)
    if (drop) pts.push({ id: AIRDROP_SPAWN, x: drop.x, y: g.map.heightAt(drop.x, drop.z), z: drop.z, mate: 'Airdrop', wait: drop.wait, call: drop.call });
    const ship = g.airshipJump;   // (the airship, over the battlefield or there within half a minute: main.js airshipJump. Its mark is on the ship itself)
    if (ship) pts.push({ id: AIRSHIP_SPAWN, x: ship.x, y: ship.y, z: ship.z, mate: 'Airship', wait: ship.wait, left: ship.left });
    if (attacking && (S.reserve > 0 || S.aloft > 0)) {   // a strike round's attackers: into a bomber (game.js boardBomber)
      // a seat in one in the air, or the next off the reserve - none while STRIKE.inAir are up or until the last one's
      // STRIKE.sortie s have passed (blocked: why). Like a squadmate in a firefight: listed, picked only if it already was
      // (then the deploy waits for one, as the server does)
      const hq = g.map.hqs[g.team];
      const seat = vehiclesOf(g).some((v) => v.alive && VDEF[v.type]?.plane && v.team === g.team && VDEF[v.type].seats.some((_, i) => !(v.occ & (1 << i))));
      const blocked = seat ? '' : S.reserve <= 0 ? 'NO SEAT' : S.aloft >= (S.inAir || STRIKE.inAir) ? `${S.inAir || STRIKE.inAir} IN THE AIR` : S.sortie > 0 ? `NEXT IN ${S.sortie} S` : '';
      pts.push({ id: BOMBER_SPAWN, x: hq.x, y: g.map.heightAt(hq.x, hq.z) + 150, z: hq.z, mate: 'Bomber', bomber: true, blocked });
    }
    (g.holds || []).forEach((h, li) => {   // the armoured train our side holds: aboard it (game.js spawn)
      if (h.owner !== g.team) return;
      const v = vehiclesOf(g).find((q) => q.alive && q.type === 10 && (q.line ?? 0) === li);
      if (v) pts.push({ id: TRAIN_SPAWN, x: v.x, y: v.y + 1.2, z: v.z, mate: 'Armoured train', contested: !!h.contested });
    });
    // squadmates: on foot somewhere safe, or in a vehicle with a free seat (the server's spawnSafe says which: game.js
    // safeSquadMate), into that seat. The one picked stays listed while they're no spawn (blocked: why - in a firefight,
    // in the air, down, no free seat), so the pick holds and comes good when they’re clear (the server waits too:
    // waitForMate) instead of moving to some other point
    for (const o of g.others || g.remote.values()) {
      if (o.team !== g.team || o.squad !== g.squad || o.id === g.myId) continue;
      const id = SQUAD_SPAWN + o.id, ok = o.spawnSafe && o.alive;
      if (!ok && id !== this.selectedSpawn) continue;
      const v = o.alive && o.veh >= 0 ? vehiclesOf(g).find((q) => q.id === o.veh) : null;
      if (ok && o.veh >= 0 && !v) continue;
      const kind = v ? MATE_RIDES[v.type] || 'vehicle' : '', name = o.name || 'squadmate';
      const blocked = ok ? '' : !o.alive ? 'DOWN' : o.veh >= 0 ? 'NO SEAT' : o.chute ? 'IN THE AIR' : 'IN A FIREFIGHT';
      pts.push({ id, x: v ? v.x : o.x, y: v ? v.y : o.y, z: v ? v.z : o.z, mate: v ? `${name}’s ${kind}` : name, name, veh: !!v, vt: v ? v.type : undefined, blocked });
    }
    return pts;
  }
  // -> where along the drop zone to jump (0..1) when the click was on its line (the Airdrop picked too), else undefined
  pickSpawnAt(g, clientX, clientY) {
    const r = this.el.deployMap.getBoundingClientRect(), x = clientX - r.left, y = clientY - r.top;
    const L = this.dropLinePx;
    if (L) {   // on the drop zone's line (or just past its ends): the Airdrop, jumping there
      let near = 18, f = -1;
      for (let k = 1; k < L.length; k++) {
        const a = L[k - 1], dx = L[k].x - a.x, dy = L[k].y - a.y, u = Math.min(1, Math.max(0, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1))), d = Math.hypot(a.x + dx * u - x, a.y + dy * u - y);
        if (d < near) { near = d; f = (k - 1 + u) / (L.length - 1); }
      }
      if (f >= 0) { this.selectedSpawn = AIRDROP_SPAWN; this.cache.spawnList = ''; return f; }
    }
    let best = null, bd = 60;
    for (const p of this.deployPts || []) { const d = Math.hypot(p.x - x, p.y - y); if (d < bd) { bd = d; best = p; } }
    if (best) this.selectedSpawn = best.id;
  }

  // ------- scoreboard -------
  showScore(on, g) {
    this.el.score.hidden = !on;
    if (!on) return;
    const cols = [0, 1].map((t) => {
      const ps = [...g.roster.values()].filter((p) => p.team === t).sort((a, b) => b.score - a.score);
      const rows = ps.map((p) => `<tr class="${p.id === g.myId ? 'me' : t === g.team && p.squad === g.squad ? 'sq' : ''}"><td>${p.level ? `<span class="lv">${p.level}</span>` : ''}${icon('class', p.cls, { h: 12, cls: 'cl', title: CLASS_NAMES[p.cls] })}${p.leader ? '★ ' : ''}${esc(p.name)}${p.bot ? ' <small>BOT</small>' : ''}${g.friendIds?.has(p.id) ? ' <small class="fr">FRIEND</small>' : ''}</td><td>${SQUAD_NAMES[p.squad] || '—'}</td><td>${p.score}</td><td>${p.kills}</td><td>${p.deaths}</td><td class="medals">${ribbons(p.medals)}</td><td>${p.bot ? '—' : p.ping}</td></tr>`).join('');
      const humans = ps.filter((p) => !p.bot).length;
      return `<div class="col"><h3 style="color:${TEAM_CSS[t]}">${TEAM_NAMES[t]} <em>${ps.length} ${ps.length === 1 ? 'player' : 'players'}${humans && humans < ps.length ? ` · ${humans} ${humans === 1 ? 'human' : 'humans'}` : ''}</em><span>${g.tickets[t]}</span></h3><table><tr><th>Name</th><th>Squad</th><th>Score</th><th>K</th><th>D</th><th>Medals</th><th>Ping</th></tr>${rows}</table></div>`;
    });
    // how many are in the battle: everyone, and of them people and bots
    const all = [...g.roster.values()], humans = all.filter((p) => !p.bot).length, bots = all.length - humans;
    const sum = `<div class="sum">${all.length} ${all.length === 1 ? 'PLAYER' : 'PLAYERS'} <small>· ${humans} ${humans === 1 ? 'HUMAN' : 'HUMANS'} · ${bots} ${bots === 1 ? 'BOT' : 'BOTS'}</small></div>`;
    // rows shrink to fit the bigger team on screen (--rows: style.css works out the row height and type size)
    const most = Math.max(1, ...[0, 1].map((t) => all.filter((p) => p.team === t).length));
    if (this.cache.scoreRows !== most) { this.cache.scoreRows = most; this.el.score.style.setProperty('--rows', most); }
    this.el.score.innerHTML = sum + cols.join('');
  }

  // The wait states (docs/polish-plan.md 4c): connecting, loading the map, reconnecting, offline, an update, server
  // full, turned away - a card at the top with what's happening, a drawn mark (icons.js), and a bar while loading.
  // st: '' / null clears it; { kind, title, detail, progress (0..1, a bar), attempt } or a line of text (its kind
  // worked out from the words: connKind)
  setConn(st) {
    const el = this.el.conn;
    if (!st) { this.hide(el, true); this.cache.conn = ''; return; }
    if (typeof st === 'string') st = { kind: connKind(st), detail: st };
    const K = CONN[st.kind] || CONN.kicked, title = st.title || K.title;
    const key = `${st.kind}|${title}|${st.detail || ''}|${st.progress != null}`;
    if (this.cache.conn !== key) {
      this.cache.conn = key;
      el.className = `reg ${K.tone}${K.busy ? ' busy' : ''}`;
      el.innerHTML = `<div class="mk">${icon('ui', K.icon, { h: 22 })}</div><div class="tx"><b>${esc(title)}</b>${st.detail ? `<span>${esc(st.detail)}</span>` : ''}</div>`
        + (st.progress != null ? '<div class="bar"><i></i></div>' : '');
    }
    if (st.progress != null) el.querySelector('.bar i').style.width = `${Math.round(Math.max(0, Math.min(1, st.progress)) * 100)}%`;
    this.hide(el, false);
  }
  // the next-map vote, kept as one element while the card is up and changed in place: rewritten with the card each
  // second, it played its arrival (@starting-style) again at every tick and its bars' widths never eased
  voteFoot(v, nextName, timer) {
    const el = this.el.vote ||= Object.assign(document.createElement('div'), { className: 'vote', innerHTML: '<div class="next"></div><div class="opts"></div>' });
    const head = v.open ? `VOTE FOR THE NEXT BATTLEFIELD · ${v.left} S` : `NEXT BATTLEFIELD${nextName ? ` <b>${esc(nextName)}</b>` : ''} IN ${Math.ceil(timer)} S`;
    this.set('voteHead', el.firstChild, head, 'innerHTML');
    const opts = el.lastChild, names = v.options.map((o) => o.name).join('\n');
    if (this.cache.voteNames !== names) {
      this.cache.voteNames = names;
      opts.innerHTML = v.options.map((o, i) => `<button data-vote="${i}"><span class="key"></span><span>${esc(o.name)}</span><b></b><i style="width:0"></i></button>`).join('');
    }
    const total = v.options.reduce((n, o) => n + o.votes, 0);
    v.options.forEach((o, i) => {
      const b = opts.children[i];
      if (!b) return;
      this.cls(b, 'mine', i === v.mine);
      this.cls(b, 'won', !v.open && o.name === nextName);
      if (b.disabled !== !v.open) b.disabled = !v.open;
      const key = v.open ? kbd(String(i + 1)) : '';
      if (b._key !== key) { b._key = key; b.firstChild.innerHTML = key; }
      const n = String(o.votes);
      if (b.children[2].textContent !== n) b.children[2].textContent = n;
      this.sty(b.lastChild, 'width', `${total ? (o.votes / total) * 100 : 0}%`);
    });
    return el;
  }
  // a strike round's line under the scores (docs/strike-plan.md): who attacks, what each side is counting, the clock
  strikeBar(S, team) {
    const el = this.el.strike ||= $('#strikeBar');
    const key = S ? `${S.attacker}:${team}:${Math.ceil(S.secs)}` : '';
    if (this.cache.strike === key) return;
    this.cache.strike = key;
    el.hidden = !S;
    if (!S) return;
    const t = Math.max(0, Math.ceil(S.secs)), clock = `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
    const side = (k) => `<span class="p${k}">${k === S.attacker ? 'BOMBERS' : 'BASE'}</span>`;
    el.innerHTML = `${side(0)}<span>${team === S.attacker ? 'ATTACK' : team === 1 - S.attacker ? 'DEFEND' : 'STRIKE'} · ${clock}</span>${side(1)}`;
  }
  // a match's series under the ticket bar: a pip per round to win, filled for the rounds each side has won
  seriesBar(to, wins) {
    const el = this.el.series ||= $('#series');
    const key = to ? `${to}:${wins[0]}:${wins[1]}` : '';
    if (this.cache.series === key) return;
    this.cache.series = key;
    el.hidden = !to;
    if (!to) return;
    const pips = (t) => `<span class="pips p${t}">${Array.from({ length: to }, (_, i) => `<i class="${i < wins[t] ? 'on' : ''}"></i>`).join('')}</span>`;
    el.innerHTML = `${pips(0)}<span>FIRST TO ${to}</span>${pips(1)}`;
  }
  // series: { to, wins, over } in a match with rounds to win (over: this round won the match)
  // vote: { open, mine, options: [{ name, votes }], left } - the next-map vote (1 / 2 / 3, or a click: onVote)
  // summary (E.SUMMARY, ours): the round in numbers and the medals earned, under the highlights
  // the round end's line-up (main.js portraitSoldier): each soldier's place, name, score and medals under his feet
  // (tags: where renderer.drawPortrait put them last frame, CSS pixels); null hides it
  lineup(ps, tags) {
    let el = this.el.lineup;
    if (!ps) { if (el && !el.hidden) el.hidden = true; this.cache.lineup = ''; return; }
    if (!el) el = this.el.lineup = document.body.appendChild(Object.assign(document.createElement('div'), { id: 'lineup' }));
    const key = ps.map((p) => `${p.id}:${p.score}:${p.medals}:${p.name}`).join(',');
    if (this.cache.lineup !== key) {
      this.cache.lineup = key;
      el.innerHTML = ps.map((p, i) => `<div class="tag${i ? '' : ' mvp'}"><small>${['MVP', '2ND', '3RD'][i]}</small>`
        + `<b style="color:${TEAM_CSS[p.team]}">${esc(p.name)}</b><span>${p.score} pts · ${p.kills} kills</span><i>${ribbons(p.medals)}</i></div>`).join('');
    }
    el.hidden = false;
    for (let i = 0; i < el.children.length; i++) {
      const t = tags?.[i], c = el.children[i];
      this.sty(c, 'transform', t ? `translate(${Math.round(t.x)}px, ${Math.round(t.y)}px) translate(-50%, 4px)` : 'translate(-9999px, 0)');
    }
  }
  roundEnd(winner, myTeam, timer, roster, mapName, nextName = '', series = null, vote = null, summary = null, strike = null, xp = null) {
    if (winner < 0) {
      this.hide(this.el.round, true); this.cache.round = ''; this.cache.roundMain = '';
      if (this.el.vote?.parentNode) { this.el.vote.remove(); this.cache.voteHead = this.cache.voteNames = undefined; }   // (the next card's vote arrives anew)
      cancelAnimationFrame(this.countRaf); this.countRaf = 0;
      return;
    }
    this.hide(this.el.round, false);
    const win = winner === myTeam, draw = winner === 2;   // 2: the round was called with the tickets level
    const ps = [...(roster ? roster.values() : [])];
    const best = (f) => ps.reduce((a, p) => (!a || f(p) > f(a) ? p : a), null);
    const mvp = best((p) => p.score), frag = best((p) => p.kills), kd = best((p) => (p.kills + 1) / (p.deaths + 1));
    const card = (t, p, v) => `<div><small>${t}</small><b style="color:${p ? TEAM_CSS[p.team] : '#fff'}">${esc(p ? p.name : '—')}</b><span>${v}</span></div>`;
    const over = !!series?.over;
    const res = over ? (win ? 'MATCH WON' : 'MATCH LOST') : draw ? 'DRAW' : win ? 'VICTORY' : 'DEFEAT';
    const struck = strike && !draw ? strikeWhy(strike, winner) : '';   // (a strike round: how it was decided)
    const sub = over ? `${TEAM_NAMES[winner]} WINS THE MATCH` : struck ? struck : draw ? `NO SIDE HOLDS ${esc(mapName || 'THE FIELD')}` : `${TEAM_NAMES[winner]} HOLDS ${esc(mapName || 'THE FIELD')}`;
    const tally = series ? `<div class="series"><span class="n">${TEAM_NAMES[0]}</span><b class="n">${series.wins[0]}</b>–<b class="s">${series.wins[1]}</b><span class="s">${TEAM_NAMES[1]}</span>${over ? '' : ` · FIRST TO ${series.to}`}</div>` : '';
    // a strike round's air war: what went up, how many bombs found a target, what was shot down
    const A = strike?.air, air = A ? `<div class="series">AIR WAR · ${A.sorties} SORTIE${A.sorties === 1 ? '' : 'S'} · ${A.hits}/${A.dropped} BOMBS ON TARGET · ${A.downed} BOMBER${A.downed === 1 ? '' : 'S'} DOWN</div>` : '';
    // the card's body in two parts: what the round was (written when it changes, its numbers counted up and the XP bar
    // filled once as it arrives) and the line under it (rewritten each second as the timer runs)
    const main = `<div class="res">${res}</div><div class="sub">${sub}</div>${tally}${air}`
      + `<div class="hl">${card('MVP', mvp, mvp ? `${mvp.score} pts` : '')}${card('TOP FRAGGER', frag, frag ? `${frag.kills} kills` : '')}${card('BEST K/D', kd, kd ? (kd.kills / Math.max(1, kd.deaths)).toFixed(2) : '')}</div>`
      + (summary ? summaryHtml(summary) : '') + (xp ? xpHtml(xp) : '');
    const next = over ? `<div class="next">BACK TO THE MATCH LIST IN ${Math.ceil(timer)} S</div>`
      : vote ? ''
      : `<div class="next">NEXT BATTLEFIELD${nextName ? ` <b>${esc(nextName)}</b>` : ''} IN ${Math.ceil(timer)} S</div>`;
    if (!this.voteBound) {   // (the card is rewritten as it changes: one listener on it)
      this.voteBound = true;
      this.el.round.addEventListener('click', (e) => { const b = e.target.closest('[data-vote]'); if (b) this.onVote?.(Number(b.dataset.vote)); });
    }
    const body = this.el.roundBody ||= this.el.round.appendChild(Object.assign(document.createElement('div'), { className: 'body', innerHTML: '<div class="main"></div><div class="tail"></div>' }));
    if (this.cache.roundMain !== main) {
      const first = !this.cache.roundMain || this.cache.roundRes !== res;   // (the card arriving, not a name changing under it)
      this.cache.roundMain = main; this.cache.roundRes = res;
      body.firstChild.innerHTML = main;
      if (first) this.countUp(body.firstChild); else this.countUp(body.firstChild, true);
    }
    this.set('roundTail', body.lastChild, next, 'innerHTML');
    const foot = vote && !over ? this.voteFoot(vote, nextName, timer) : null;
    if (foot && foot.parentNode !== this.el.round) this.el.round.appendChild(foot);
    if (!foot && this.el.vote?.parentNode) { this.el.vote.remove(); this.cache.voteHead = this.cache.voteNames = undefined; }
    this.el.round.className = `panel reg ${draw ? 'draw' : win ? 'win' : 'lose'}${over ? ' match' : ''}`;
  }
  // The card's numbers count up from 0 ([data-n]: the value, [data-fmt] how it's written) and its XP bar fills from
  // where we stood to where the round leaves us, a promotion stopping at the full bar with its rank and sound
  // (MOTION.count s, eased out). done: written again with the card up - shown at their values at once.
  countUp(root, done = false) {
    cancelAnimationFrame(this.countRaf);
    const nums = [...root.querySelectorAll('[data-n]')], bar = root.querySelector('.xp');
    const fmt = (el, v) => { const f = el.dataset.fmt || ''; el.textContent = f.replace('#', String(Math.round(v))) || String(Math.round(v)); };
    if (done || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      for (const el of nums) fmt(el, Number(el.dataset.n));
      if (bar) xpShow(bar, 1, null);
      return;
    }
    const t0 = performance.now(), D = MOTION.count * 1000, xpAt = D * 0.55;
    let promoted = false, ticked = 0;
    const step = (now) => {
      const u = Math.min(1, (now - t0) / D), k = 1 - (1 - u) ** 3;
      for (const el of nums) fmt(el, Number(el.dataset.n) * k);
      if (Math.floor(u * 14) > ticked && u < 1) { ticked = Math.floor(u * 14); this.onSound?.('count'); }
      // the bar: after the numbers have mostly landed, over its own stretch
      const xu = Math.max(0, Math.min(1, (now - t0 - xpAt) / (D * 1.1)));
      if (bar) { const p = xpShow(bar, 1 - (1 - xu) ** 2, promoted); if (p && !promoted) { promoted = true; this.onSound?.('promote'); } }
      if (u < 1 || xu < 1) this.countRaf = requestAnimationFrame(step); else this.countRaf = 0;
    };
    this.countRaf = requestAnimationFrame(step);
  }
}

// a medal's ribbon bar (medals.js), named on hover
// the ribbons for a roster entry's medal bits, MVP first
function ribbons(bits) {
  if (!bits) return '';
  const out = [];
  for (let i = MEDALS.length - 1; i >= 0; i--) if (bits & (1 << i)) out.push(`<span class="rib" title="${MEDALS[i].name}: ${MEDALS[i].desc}">${ribbonBar(MEDALS[i].id, 26, 9)}</span>`);
  return out.join('');
}
// our round on the round-end card: the numbers worth reading (those at zero left out) and the medals earned
function summaryHtml(s) {
  const kd = s.deaths ? (s.kills / s.deaths).toFixed(2) : String(s.kills);
  const place = s.place === 1 ? '1ST' : s.place === 2 ? '2ND' : s.place === 3 ? '3RD' : `${s.place}TH`;
  const nums = [['SCORE', s.score], ['PLACE ON THE TEAM', place], ['KILLS', s.kills], ['DEATHS', s.deaths], ['K/D', kd], ['HEADSHOTS', s.heads], ['BEST LIFE', s.bestLife ? `${s.bestLife} kills` : 0],
    ['LONGEST KILL', s.longest ? `${s.longest} m` : 0], ['REVIVES', s.revives], ['HEALTH GIVEN', s.healed], ['REPAIRED', s.repaired ? `${s.repaired}%` : 0], ['FLAGS', s.captures], ['VEHICLES', s.vehicles], ['SORTIES', s.sorties], ['BOMBS ON TARGET', s.bombsOn], ['BOMBERS DOWNED', s.downed], ['AMMO GIVEN', s.resupplies]]
    .filter(([k, v], i) => i < 5 || (v && v !== '0'));
  const medals = [];
  for (let i = MEDALS.length - 1; i >= 0; i--) if (s.medals & (1 << i)) medals.push(`<div class="m" title="${MEDALS[i].desc}">${medalSvg(MEDALS[i].id, 38)}<b>${MEDALS[i].name}</b></div>`);
  // (a number on its own, or with a unit around it, counts up: countUp)
  const num = (v) => { const m = /^(\D*)(\d+)(\D*)$/.exec(String(v)); return m ? `<b data-n="${m[2]}" data-fmt="${esc(m[1])}#${esc(m[3])}">${esc(m[1])}0${esc(m[3])}</b>` : `<b>${esc(v)}</b>`; };
  return `<div class="mine"><div class="nums">${nums.map(([k, v]) => `<div><small>${k}</small>${num(v)}</div>`).join('')}</div>`
    + (medals.length ? `<div class="medals">${medals.join('')}</div>` : '<div class="medals none">NO MEDALS THIS ROUND</div>') + '</div>';
}

// the XP bar under our round (xp: { before, after, level, rank, nextRank } from main.js roundXp; levels from
// shared/ranks.js): LEVEL n · RANK, the bar from where we stood, +N XP
function xpHtml(xp) {
  const gain = Math.max(0, xp.after - xp.before);
  return `<div class="xp" data-before="${xp.before}" data-after="${xp.after}"><div class="lvl"><span class="lv">${levelOf(xp.before)}</span><b class="rk">${esc(rankOf(levelOf(xp.before)).toUpperCase())}</b><span class="gain">+<b data-n="${gain}" data-fmt="#">0</b> XP</span></div>`
    + `<div class="track"><i class="was"></i><i class="now"></i></div><div class="promo" hidden><small>PROMOTED</small><b></b></div></div>`;
}
// the XP bar at share u (0..1) of the way from before to after: the level it's in, the fill, and past a level its
// promotion shown (-> true once promoted)
function xpShow(el, u, shown) {
  const before = Number(el.dataset.before), after = Number(el.dataset.after), xp = before + (after - before) * u;
  const lv0 = levelOf(before), lv = levelOf(xp), from = xpFor(lv), to = xpFor(lv + 1);
  const into = to > from ? (xp - from) / (to - from) : 1;
  const was = lv === lv0 ? (before - from) / Math.max(1, to - from) : 0;
  el.querySelector('.was').style.width = `${(was * 100).toFixed(2)}%`;
  el.querySelector('.now').style.width = `${(into * 100).toFixed(2)}%`;
  const lvEl = el.querySelector('.lv');
  if (lvEl.textContent !== String(lv)) { lvEl.textContent = String(lv); el.querySelector('.rk').textContent = rankOf(lv).toUpperCase(); }
  if (lv > lv0) {
    if (!shown) { const p = el.querySelector('.promo'); p.querySelector('b').textContent = `LEVEL ${lv} · ${rankOf(lv).toUpperCase()}`; p.hidden = false; el.classList.add('up'); }
    return true;
  }
  return false;
}

// the wait states' look (Hud.setConn): the mark, the heading, the tone (its colour), busy (the mark pulses: still trying)
const CONN = {
  connecting: { icon: 'link', title: 'CONNECTING', tone: 'calm', busy: true },
  loading: { icon: 'map', title: 'LOADING THE BATTLEFIELD', tone: 'calm', busy: true },
  reconnecting: { icon: 'lost', title: 'CONNECTION LOST', tone: 'warn', busy: true },
  offline: { icon: 'server', title: 'SERVER OFFLINE', tone: 'warn', busy: true },
  update: { icon: 'update', title: 'NEW VERSION', tone: 'accent', busy: true },
  full: { icon: 'full', title: 'SERVER FULL', tone: 'danger' },
  kicked: { icon: 'stop', title: 'DISCONNECTED', tone: 'danger' },
  graphics: { icon: 'update', title: 'RESTORING GRAPHICS', tone: 'warn', busy: true },   // (a lost WebGL context, rebuilt in place: main.js glLoss)
};
// a line of text's wait state (a kick's reason, mostly: server/lobby.js and game.js word them)
function connKind(t) {
  if (/full/i.test(t)) return 'full';
  if (/version|out of date|updat/i.test(t)) return 'update';
  if (/offline/i.test(t)) return 'offline';
  if (/reconnect|connection lost/i.test(t)) return 'reconnecting';
  if (/connecting/i.test(t)) return 'connecting';
  if (/loading/i.test(t)) return 'loading';
  return 'kicked';
}
