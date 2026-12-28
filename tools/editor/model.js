// What the editor edits: a base map, never changed, and the edits - all of the gameplay points as they are now
// (flags, HQs, vehicle spawns), each naming the one in the base it came from. compile() makes the map the game plays
// from the two. Nothing is generated again, so an edit changes what compile says and nothing else, undo is the
// edits before, and a point moved back home gives the base's bytes again.
//
// Node only: the browser sends operations and is sent maps, and works out no map of its own (maths rounds
// differently in each engine: CLAUDE.md, "The map is the server's").
//
// Box ids never move, because looks hang off them (sandbag bulges, tiles): a removed box stays as a dead, buried
// one in map.dormant and new ones go at the end.
import { buildSkirt } from '../../shared/skirt.js';
import { KIND, ROAD_HALF, BRIDGE_HALF, landmarks, liveMap, roadDistIn, pavedDistIn } from '../../shared/map.js';
import { settleStruts, BRIDGE_WIDEST } from '../../shared/gen/roads.js';
import { BRUSHES, pins, stroke, spline, bridgesOn, widen, wideArea, grade, followLand } from './roads.js';
import { ground } from './brush.js';
import { decodeMap } from '../../shared/mapfile.js';
import { FLAG, PASS } from '../../shared/constants.js';
import { dropFault } from '../../shared/flyover.js';
import { worldBounds } from '../../shared/frames.js';
import { VT, VDEF } from '../../shared/vehicles.js';
import { LIMITS, TITLE } from '../../server/mapcheck.js';
import { LEVEL_RULES, STRIKE_RULES } from '../../shared/levels.js';
import { extraVehicleSpawns, NEWER } from '../../server/vehicle-spots.js';
import { objectsOf, takeAway } from './objects.js';
import { placeHouses, catalogueHouse, shapeOf, CATALOGUE } from './houses.js';
import { MARKS, CELL as MARK_CELL, catalogueMark, placeMarks } from './marks.js';
import { mapRefs } from './refs.js';
import { moveThings, MOVES } from './things.js';
import { applyPaint, paintable } from './paint.js';
import { BARREL, lookOf } from '../../shared/barrels.js';
import { PIECES, STEP as PIECE_STEP, placePieces, rehang } from './pieces.js';

export const YARD = { inner: 20, outer: 32, clear: 26 };          // an HQ's levelled yard (as generated)
const STROKES = 20000;   // a held brush dabs ten times a second, each dab a stroke
export const PAD = { inner: FLAG.radius, outer: 22, clear: FLAG.radius };  // a flag's, where it's asked to level the ground
const LETTERS = 'ABCDEF';
const DEPOT = 30;          // a vehicle parked this near its HQ goes along when the HQ moves
const HOME = 0.05;         // dropped this near where it came from, it's home: exactly
const NEAR_NODE = FLAG.radius;   // moved no further than this, a flag keeps its road
const SCATTER = new Set(['fern', 'log', 'stump', 'rock_a', 'rock_b', 'rock_c']);
const UNLINKED = new Set(['fence', 'tpole']);   // props whose box doesn't point back at them
const WHAT = { flag: 'flag', hq: 'HQ', spawn: 'vehicle' };
const PLACEABLE = new Set([VT.TANK, VT.JEEP, VT.HELI, VT.BOAT, ...NEWER]);   // (a cable car's cabins go with its line)
const PADLESS = new Set([VT.BOAT, VT.HMG]);   // (an HMG nest has its sandbags; the rest may stand on a painted pad)

export class Refused extends Error {}
// which object a list entry came from (a symbol: the map file never sees it)
export const OWNER = Symbol('owner');
const refuse = (why) => { throw new Refused(why); };
const d2 = (ax, az, bx, bz) => (ax - bx) ** 2 + (az - bz) ** 2;
const dist = (ax, az, bx, bz) => Math.sqrt(d2(ax, az, bx, bz));
// a rectangle on the ground: centre, half extents, turned by yaw (a vehicle's: yaw 0 faces -z)
const rectOf = (x, z, hw, hl, yaw = 0) => ({ x, z, ax: [Math.cos(yaw), -Math.sin(yaw)], az: [Math.sin(yaw), Math.cos(yaw)], hw, hl });
const boxRect = (b, m = 0) => rectOf((b.min[0] + b.max[0]) / 2, (b.min[2] + b.max[2]) / 2, (b.max[0] - b.min[0]) / 2 + m, (b.max[2] - b.min[2]) / 2 + m);
// separating axes: the two rectangles' own
function overlap(p, q) {
  const dx = q.x - p.x, dz = q.z - p.z;
  for (const [u, v] of [p.ax, p.az, q.ax, q.az]) {
    const reach = (r) => r.hw * Math.abs(r.ax[0] * u + r.ax[1] * v) + r.hl * Math.abs(r.az[0] * u + r.az[1] * v);
    if (Math.abs(dx * u + dz * v) >= reach(p) + reach(q)) return false;
  }
  return true;
}
const inCircle = (b, x, z, r) => d2(Math.max(b.min[0], Math.min(x, b.max[0])), Math.max(b.min[2], Math.min(z, b.max[2])), x, z) < r * r;

// ---------------- the base ----------------
// stood: the vehicles of the map as it was saved, where a project is opened again (vehicleKey each): one that stands
// there stays, whatever is asked of a vehicle put down today. Where the server puts the newer ones itself is worked out
// by its code as it is now, so a project from before a change to it had them down as moved, and was refused whole when
// one no longer passed (Hillside's transport, on ground that falls 1.4 m, once the HC-40 had grown)
export const vehicleKey = (v) => `${v.type}/${v.team}:${v.x},${v.z},${v.yaw}`;
export function openBase(bytes, stood = null) {
  const D = decodeMap(bytes), taken = new Set(), live = liveMap(decodeMap(bytes));
  const crates = (p, reach) => {
    const mine = D.ammo.map((a, i) => [i, dist(a.x, a.z, p.x, p.z)])
      .filter(([i, d]) => !taken.has(i) && d < reach && Math.abs(D.ammo[i].y - p.y) < 4).sort((a, b) => a[1] - b[1]).slice(0, 2).map(([i]) => i);
    for (const i of mine) taken.add(i);
    return mine;
  };
  // what moves with an HQ: the sandbags round its yard and its crates
  const hq = D.hqs.map((h) => ({
    bags: D.bagWalls.map((w, i) => [w, i]).filter(([w]) => Math.abs(w.y - h.y) < 0.3 && w.segs.every(({ id }) => {
      const b = D.boxes[id];
      return d2((b.min[0] + b.max[0]) / 2, (b.min[2] + b.max[2]) / 2, h.x, h.z) < (YARD.inner - 0.5) ** 2;
    })).map(([, i]) => i),
    ammo: crates(h, 10.8),
  }));
  const flag = D.flags.map((f) => ({ ammo: crates(f, 11.8) }));
  // what's edited as a gameplay point or a road, not taken away as an object
  const fixed = new Set([...D.flags.flatMap((f) => [f.baseId, f.poleId]), ...[...hq, ...flag].flatMap((g) => g.ammo.map((i) => D.ammo[i].boxId)),
    ...hq.flatMap((g) => g.bags.flatMap((w) => D.bagWalls[w].segs.map((s) => s.id))), ...D.bridges.flatMap((br) => [...br.deck, ...br.piers, ...br.deck.flatMap((id) => D.boxes[id].rails ?? [])])]);
  const objects = objectsOf(D, { boxes: fixed });
  for (const o of objects.list) if (o.kind === 'house') o.shape = shapeOf(o.lists.buildings.map((i) => D.buildings[i]), o.boxes.map((id) => D.boxes[id]));
  const edits = Object.freeze({
    ver: VER, gone: [], at: {}, looks: {}, added: [], strokes: [], roads: [], cut: [], paint: [], streets: [], unpave: [], wide: {},   // (looks: a barrel's look, by its uid; wide: how wide a road's bridges are, by its uid)
    flags: D.flags.map((f, i) => ({ from: i, x: f.x, z: f.z, title: f.title, level: false })),
    hqs: D.hqs.map((h) => ({ x: h.x, z: h.z })),
    spawns: [...D.vehicleSpawns, ...extraVehicleSpawns(live)].map((v, i) => ({ from: i, type: v.type, team: v.team, x: v.x, z: v.z, yaw: v.yaw, field: !!v.field || NEWER.has(v.type) })),
  });
  // The newer vehicles the server places itself (server/vehicle-spots.js) are edited as the map's own: a map that's
  // been edited at all carries every one of them, where they stand now, and the server then places none of its own.
  return { bytes, stood: stood && new Set(stood.map(vehicleKey)), hq, flag, edits, objects, roadCount: D.roads.length, streetCount: D.town?.streets.length ?? 0, live, ownSpawns: D.vehicleSpawns.length, biome: D.biome, seed: D.seed, boxCount: D.boxes.length, at: { flag: edits.flags, hq: edits.hqs, spawn: edits.spawns }, half: D.half };
}

// edits as they were when the base was opened (nothing done, or all of it undone)
function sameEdits(a, b) {
  if (a === b) return true;
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const x = a[k], y = b[k];
    if (x === y) continue;
    if (Array.isArray(x) !== Array.isArray(y) || (Array.isArray(x) && x.length !== y.length) || JSON.stringify(x) !== JSON.stringify(y)) return false;
  }
  return true;
}

// ---------------- operations ----------------
const listOf = { flag: 'flags', hq: 'hqs', spawn: 'spawns', object: 'gone' };
// the land as the edits so far have shaped it (the base's ground and the brush strokes, nothing holding it), for routing
function landOf(base, edits) {
  const L = base.live, natural = L.heights, D = { size: L.size, half: L.half, playBound: L.playBound, res: L.res, cell: L.cell, heights: Float32Array.from(natural), seed: base.seed, biome: base.biome };
  for (const s of edits.strokes) stroke(D, s, natural, null);
  return D;
}
// a level's vehicle return times (levels.js respawn, as server/mapcheck.js takes them): null for each type's usual time
const RESPAWN_TYPES = ['tank', 'jeep', 'heli', 'boat'];
function readRespawn(r) {
  if (r === null) return null;
  if (!r || typeof r !== 'object' || Object.keys(r).some((k) => k !== 'lead' && !RESPAWN_TYPES.includes(k))) refuse('respawn: { lead, tank, jeep, heli, boat } or null');
  const out = { lead: Math.round(number(r.lead, 'respawn lead', 1, 1000)) };
  for (const k of RESPAWN_TYPES) if (r[k] !== undefined) {
    if (!Array.isArray(r[k]) || r[k].length !== 2) refuse(`respawn ${k}: [seconds behind, seconds ahead]`);
    out[k] = r[k].map((v) => Math.round(number(v, `respawn ${k}`, 1, 300)));
  }
  return out;
}
// a map's starting tickets or bots (LEVEL_RULES, as server/mapcheck.js takes them): null for the server's own
// a map's strike settings (STRIKE_RULES, as server/mapcheck.js takes them): any of them, null or none set for STRIKE's own
const readStrike = (v) => {
  if (v === null) return null;
  if (typeof v !== 'object' || Array.isArray(v)) refuse('strike: its settings, or none');
  const out = {};
  for (const [k, x] of Object.entries(v)) {
    const r = STRIKE_RULES[k];
    if (!r) refuse(`strike: no setting ${k}`);
    if (x === null) continue;
    if (!Number.isInteger(x) || x < r[0] || x > r[1]) refuse(`strike ${k}: a whole number from ${r[0]} to ${r[1]}, or none`);
    out[k] = x;
  }
  return Object.keys(out).length ? out : null;
};
// the transport planes' routes (saved.airdrop, shared/flyover.js): one a side, null for the usual one; null: neither has its own
function readAirdrop(v, bound) {
  if (v === null) return null;
  if (!Array.isArray(v) || v.length !== 2) refuse('airdrop: a route for each side, or none');
  const out = v.map((r, team) => {
    if (r === null) return null;
    const end = (p) => (Array.isArray(p) && p.length === 2 ? [Math.round(number(p[0], 'x')), Math.round(number(p[1], 'z'))] : refuse('airdrop: { from: [x, z], to: [x, z], agl, left, via: [[x, z], ...] } or null'));
    if (r?.via !== undefined && !Array.isArray(r.via)) end(null);
    const q = { from: end(r?.from), to: end(r?.to), agl: Math.round(number(r.agl, 'airdrop height', PASS.aglLeast, PASS.aglMost)), left: r.left === true, ...(r.via?.length && { via: r.via.slice(0, PASS.viaMost + 1).map(end) }) }, why = dropFault(q, bound);
    return why ? refuse(`${['Vael', 'Kessar'][team]}’s airdrop: ${why}`) : q;
  });
  return out.some(Boolean) ? out : null;
}
const readRule = (v, what) => (v === null ? null : Number.isInteger(v) && v >= LEVEL_RULES[what][0] && v <= LEVEL_RULES[what][1] ? v : refuse(`${what}: a whole number from ${LEVEL_RULES[what][0]} to ${LEVEL_RULES[what][1]}, or none`));
const number = (v, what, lo = -1000, hi = 1000) => (typeof v === 'number' && v >= lo && v <= hi ? v : refuse(`${what}: not a number from ${lo} to ${hi}`));
function home(origin, x, z) {
  return origin && Math.abs(x - origin.x) < HOME && Math.abs(z - origin.z) < HOME ? [origin.x, origin.z] : [x, z];
}

// op: { do, kind: 'flag' | 'hq' | 'spawn', i, ... }
//   move x z · turn yaw · home · remove · add x z (type team yaw) · set (title, level | type, team, field)
// VER: how edits are compiled. 1: as they were until 2026-12-27 - a coil of barbed wire and its strip apart, neither the coil nor a moved
// pole's wires going along. A project saved then compiles as it did (else it no longer made its map, and its edits would be lost:
// document.js openSaved) until the first thing done to it, which brings it up to date. 2: until later that day - a new road's end joined
// only roads laid before it; put down beside one laid after it, it stopped short, and bots took it for a dead end (joinLater).
export const VER = 3;
export function applyOp(base, edits, op) {
  const out = applyOne(base, edits, op);
  return out.ver === VER ? out : { ...out, ver: VER };
}
function applyOne(base, edits, op) {
  if (op?.kind === 'road' && WAYS.has(op.do) && !op.path && !op.as) return clearWay(base, edits, applyOp(base, edits, { ...op, as: 'laid' }));
  if (!op || typeof op !== 'object' || !(Object.hasOwn(listOf, op.kind) || (['house', 'mark', 'piece'].includes(op.kind) && op.do === 'add') || op.kind === 'ground' || op.kind === 'road' || op.kind === 'paint' || op.kind === 'batch' || op.kind === 'level')) refuse('no such thing to edit');
  const { kind } = op, key = listOf[kind] ?? 'added', list = (edits[key] ?? []).slice(), next = { ...edits, [key]: list };
  if (op?.kind === 'batch' && op.do === 'batch') {   // several at once, one step for undo
    if (!Array.isArray(op.ops) || !op.ops.length || op.ops.length > 300) refuse('a batch is 1 to 300 operations');
    return op.ops.reduce((e, o) => (o?.kind === 'batch' ? refuse('a batch inside a batch') : applyOp(base, e, o)), edits);
  }
  if (op?.kind === 'paint') {   // put one down · scatter with a brush · erase
    if (edits.paint.length >= 3000) refuse('3000 strokes of paint is all a map takes');
    const what = op.what, seed = (Math.imul(edits.paint.length + 1, 2654435761) ^ base.seed) >>> 0;
    if (!(paintable(what) || (op.do === 'erase' && what === 'all'))) refuse('not something that can be painted');
    const pts = () => {
      if (!Array.isArray(op.pts) || op.pts.length < 1 || op.pts.length > 200) refuse('a stroke is 1 to 200 points');
      return op.pts.map((p) => [number(p?.[0], 'x'), number(p?.[1], 'z')]);
    };
    let s;
    if (op.do === 'put') s = { kind: 'put', what, x: number(op.x, 'x'), z: number(op.z, 'z'), turns: [0, 1, 2, 3].includes(op.turns) ? op.turns : 0, seed };
    else if (op.do === 'scatter') s = { kind: 'scatter', what, pts: pts(), r: number(op.r, 'radius', 2, 60), density: number(op.density, 'density', 0.05, 30), seed };
    else if (op.do === 'erase') s = { kind: 'erase', what, pts: pts(), r: number(op.r, 'radius', 1, 60) };
    else refuse('no such operation');
    return { ...edits, paint: [...edits.paint, s] };
  }
  if (op?.kind === 'level') {   // the level's own settings (null: the usual): how long a wrecked vehicle takes to come back,
    // each team's starting tickets, its bots where the server fills with them - one a step
    if (op.do !== 'set') refuse('no such operation');
    if (op.respawn !== undefined) return { ...edits, respawn: readRespawn(op.respawn) };
    if (op.tickets !== undefined) return { ...edits, tickets: readRule(op.tickets, 'tickets') };
    if (op.bots !== undefined) return { ...edits, bots: readRule(op.bots, 'bots') };
    if (op.strike !== undefined) return { ...edits, strike: readStrike(op.strike) };
    if (op.airdrop !== undefined) return { ...edits, airdrop: readAirdrop(op.airdrop, base.live.playBound) };
    refuse('no such operation');
  }
  if (op?.kind === 'ground' && op.do === 'stroke') {   // a brush stroke
    if (!BRUSHES.includes(op.tool)) refuse('no such brush');
    if (!Array.isArray(op.pts) || op.pts.length < 1 || op.pts.length > 200) refuse('a stroke is 1 to 200 points');
    const pts = op.pts.map((p) => [number(p?.[0], 'x'), number(p?.[1], 'z')]);
    if (edits.strokes.length >= STROKES) refuse(`${STROKES} strokes is all a map takes`);
    const level = op.tool === 'flatten' && op.level !== undefined ? { level: number(op.level, 'level', -40, 300) } : {};   // (a held flatten: the height it went down at)
    if (op.tool === 'ramp') {   // from one point to the other, at these heights
      if (pts.length !== 2 || !Array.isArray(op.ends) || op.ends.length !== 2) refuse('a ramp is two points and the height at each');
      if (Math.hypot(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]) < 2) refuse('a ramp needs its ends 2 m apart');
      level.ends = op.ends.map((h) => number(h, 'height', -40, 300));
    }
    return { ...edits, strokes: [...edits.strokes, { tool: op.tool, pts, r: number(op.r, 'radius', 2, 60), amount: number(op.amount, 'amount', 0.05, 20), ...level }] };
  }
  if (op?.kind === 'road' && (op.street === true || /^(street|town):/.test(op.uid ?? ''))) return streetOp(base, edits, op);
  if (op?.kind === 'road') {   // add · set (new control points) · remove
    const ctrl = () => {
      if (!Array.isArray(op.ctrl) || op.ctrl.length < 2 || op.ctrl.length > 60) refuse('a road is 2 to 60 points');
      return op.ctrl.map((p) => [number(p?.[0], 'x'), number(p?.[1], 'z')]);
    };
    const was = () => (op.base === undefined ? {} : Number.isInteger(op.base) && op.base >= 0 && op.base < base.roadCount ? { base: op.base } : refuse('a road of the base’s that isn’t one'));
    const flagsOf = () => ({ path: op.path === true, infantry: op.infantry === true, ...(op.track === true ? { track: true } : {}), ...was() });
    if (op.do === 'add') {
      const n = edits.roads.reduce((m, r) => Math.max(m, Number(r.uid.slice(5)) + 1), 0);
      if (edits.roads.length >= 100) refuse('100 new roads is all a map takes');
      // follow: routed along the land between the points given, once, as it's laid; the road keeps the points it got
      let pts = ctrl();
      if (op.follow === true) { if (op.ctrl.length > 12) refuse('a road that follows the land is 2 to 12 points'); try { pts = followLand(landOf(base, edits), pts); } catch (e) { refuse(e.message); } }
      const wide = op.width === undefined || op.path === true ? edits.wide : withWidth(base, edits.wide, `road:${n}`, op.width);
      return { ...edits, wide, roads: [...edits.roads, { uid: `road:${n}`, ctrl: pts, ...flagsOf() }] };
    }
    if (op.do === 'width') {   // how wide its bridges are, in metres (null: as they were)
      const own = edits.roads.find((r) => r.uid === op.uid), k = /^base:(\d+)$/.exec(op.uid)?.[1];
      if (own ? own.path : k === undefined || Number(k) >= base.roadCount || edits.cut.includes(Number(k))) refuse('no such road');
      if (!own && !base.live.roads[Number(k)].bridges.length) refuse('that road has no bridge');
      return { ...edits, wide: withWidth(base, edits.wide, op.uid, op.width) };
    }
    const mine = edits.roads.findIndex((r) => r.uid === op.uid);
    if (op.do === 'adopt') {   // a map's own road made one of the new ones: taken away, and drawn again through points fitted to its line (or the ones given: its first drag)
      const k = /^base:(\d+)$/.exec(op.uid)?.[1];
      if (k === undefined || Number(k) >= base.roadCount || edits.cut.includes(Number(k))) refuse('no such road');
      const fit = roadFit(base, Number(k));
      if (typeof fit === 'string') refuse(fit);
      if (edits.roads.length >= 100) refuse('100 new roads is all a map takes');
      const r = base.live.roads[Number(k)], n = edits.roads.reduce((m, q) => Math.max(m, Number(q.uid.slice(5)) + 1), 0);
      const road = { uid: `road:${n}`, ctrl: op.ctrl === undefined ? fit.map((p) => p.slice()) : ctrl(), path: false, infantry: !!r.infantry, base: Number(k) };
      if (r.track) road.track = true;
      const { [op.uid]: w = baseWidth(base, op.uid), ...wide } = edits.wide;   // (its bridges as wide as they were)
      return { ...edits, cut: [...edits.cut, Number(k)], roads: [...edits.roads, road], wide: withWidth(base, wide, road.uid, w) };
    }
    if (op.do === 'set') { if (mine < 0) refuse('only a new road’s points can be moved'); return { ...edits, roads: edits.roads.map((r, i) => (i === mine ? { ...r, ctrl: ctrl() } : r)) }; }
    if (op.do === 'remove') {
      const { [op.uid]: _, ...wide } = edits.wide;
      if (mine >= 0) return { ...edits, wide, roads: edits.roads.filter((_, i) => i !== mine) };
      const k = /^base:(\d+)$/.exec(op.uid)?.[1];
      if (k === undefined || Number(k) >= base.roadCount || edits.cut.includes(Number(k))) refuse('no such road');
      return { ...edits, wide, cut: [...edits.cut, Number(k)] };
    }
    return refuse('no such operation');
  }
  if (kind === 'house' && op.do === 'add' && op.copy !== undefined) {   // a copy of one of the map's own houses
    const s = baseHouse(base, op.copy).shape, n = edits.added.reduce((m, a) => Math.max(m, Number(a.uid.slice(6)) + 1), 0);
    const at = pose(Math.round(number(op.x, 'x') - s.px), Math.round(number(op.z, 'z') - s.pz), degOf(op));
    return { ...edits, added: [...edits.added, { uid: `added:${n}`, copy: op.copy, at }] };
  }
  if (kind === 'house' && op.do === 'add') {   // from the catalogue
    if (!Object.hasOwn(CATALOGUE, op.house)) refuse('no such house in the catalogue');
    const n = edits.added.reduce((m, a) => Math.max(m, Number(a.uid.slice(6)) + 1), 0), seed = (Math.imul(n + 1, 2654435761) ^ base.seed) >>> 0;
    const s = shapeOf(catalogueHouse(op.house, seed, base.biome).buildings, catalogueHouse(op.house, seed, base.biome).boxes);
    const at = pose(Math.round(number(op.x, 'x') - s.px), Math.round(number(op.z, 'z') - s.pz), degOf(op));
    return { ...edits, added: [...edits.added, { uid: `added:${n}`, house: op.house, seed, at }] };
  }
  if (kind === 'mark' && op.do === 'add') {   // a landmark from the catalogue (marks.js): its middle where it's put
    if (!Object.hasOwn(MARKS, op.mark)) refuse('no such landmark in the catalogue');
    const n = edits.added.reduce((m, a) => Math.max(m, Number(a.uid.slice(6)) + 1), 0), seed = (Math.imul(n + 1, 2654435761) ^ base.seed) >>> 0;
    const M = catalogueMark(op.mark, seed, base.biome, openBase), snap = (v) => Math.round(v / MARK_CELL) * MARK_CELL;
    const at = markPose(snap(number(op.x, 'x') - M.centre[0]), snap(number(op.z, 'z') - M.centre[1]));
    return { ...edits, added: [...edits.added, { uid: `added:${n}`, mark: op.mark, seed, at }] };
  }
  if (kind === 'piece' && op.do === 'add') {   // a fence, coil of wire, light, pole or jetty (pieces.js)
    if (!Object.hasOwn(PIECES, op.piece)) refuse('not one of the pieces');
    if (edits.added.length >= ADDED) refuse(`${ADDED} things put down is all a map takes`);
    const n = edits.added.reduce((m, a) => Math.max(m, Number(a.uid.slice(6)) + 1), 0);
    return { ...edits, added: [...edits.added, { uid: `added:${n}`, piece: op.piece, at: piecePose(number(op.x, 'x'), number(op.z, 'z'), op.deg ?? 0), ...pieceLen(op.piece, op.len) }] };
  }
  if (/^crate:/.test(op.uid ?? '')) return crateOp(base, edits, op);
  if (op.do === 'crates' && (kind === 'flag' || kind === 'hq')) {   // its own two put out again
    if (!list[op.i]?.bare) refuse('its own ammo crates are out already');
    const { bare, ...f } = list[op.i];
    list[op.i] = f;
    return next;
  }
  if (kind === 'object') {   // remove: taken away whole · restore: put back as it was · move: a house, in whole metres and degrees
    const added = edits.added.findIndex((a) => a.uid === op.uid), o = base.objects.byUid.get(op.uid), at = list.indexOf(op.uid);
    if (!o && added < 0) refuse('no such object');
    if (op.do === 'move') {
      if (added < 0 && o.kind !== 'house' && !MOVES[o.kind]) refuse(`a ${o.label.toLowerCase()} stays where it is (it can be taken away)`);
      if (at >= 0) refuse('it’s gone');
      if (added < 0 && o.kind !== 'house' && !o.free && op.deg) refuse('it doesn’t turn');
      const to = added >= 0 && edits.added[added].piece ? piecePose(op.dx, op.dz, op.deg ?? 0) : added >= 0 && edits.added[added].mark ? markPose(op.dx, op.dz, degOf(op)) : added >= 0 || o.kind === 'house' ? pose(op.dx, op.dz, degOf(op)) : poseOf(o.kind, op.dx, op.dz, op.turns, o.free ? op.deg ?? (op.turns ?? 0) * 90 : undefined);
      if (added >= 0) return { ...edits, added: edits.added.map((a, i) => (i === added ? { ...a, at: to } : a)) };
      const moved = { ...edits.at };
      if (to.dx || to.dz || to.turns || to.deg) moved[op.uid] = to; else delete moved[op.uid];   // home: not an edit
      const b = barrelOf(base, op.uid);   // (a barrel moved keeps the look it had: by where it stands, a red one had turned into another and back)
      return { ...edits, at: moved, ...(b && { looks: withLook(edits, op.uid, b, edits.looks[op.uid] ?? lookOf(b), !!moved[op.uid]) }) };
    }
    if (op.do === 'look') {   // which of its four a barrel is (paint.js BARREL_LOOKS)
      const b = barrelOf(base, op.uid) ?? refuse('only a barrel has looks to pick from');
      if (at >= 0) refuse('it’s gone');
      return { ...edits, looks: withLook(edits, op.uid, b, readLook(op.look), !!edits.at[op.uid]) };
    }
    if (added >= 0 && op.do === 'length') { const a = edits.added[added]; if (!a.piece || !PIECES[a.piece].len) refuse('only a jetty has a length'); return { ...edits, added: edits.added.map((q, i) => (i === added ? { ...q, ...pieceLen(q.piece, op.len) } : q)) }; }
    if (added >= 0) { if (op.do !== 'remove') refuse('no such operation'); return { ...edits, added: edits.added.filter((_, i) => i !== added) }; }
    if (op.do === 'remove') { if (at >= 0) refuse('it’s gone already'); list.push(op.uid); const moved = { ...edits.at }; delete moved[op.uid]; next.at = moved; return next; }
    if (op.do === 'restore') { if (at < 0) refuse('it’s still there'); list.splice(at, 1); return next; }
    return refuse('no such operation');
  }
  if (op.do === 'add') {
    const x = number(op.x, 'x'), z = number(op.z, 'z');
    if (kind === 'hq') refuse('a map has two HQs');
    if (kind === 'flag') {
      if (list.length >= LIMITS.flags) refuse(`a map takes ${LIMITS.flags} flags`);
      list.push({ from: -1, x, z, title: '', level: false });
      return next;
    }
    if (!PLACEABLE.has(op.type)) refuse('not a vehicle that can be placed');
    if (op.team !== 0 && op.team !== 1) refuse('team: 0 or 1');
    if (list.length >= LIMITS.vehicles) refuse(`a map takes ${LIMITS.vehicles} vehicles`);
    const own = edits.hqs[op.team];
    const yaw = op.yaw === undefined ? (op.team === 0 ? -Math.PI / 2 : Math.PI / 2) : number(op.yaw, 'yaw', -50, 50);
    // in the depot it gets a painted pad, out on the land none (as the generator does it)
    list.push({ from: -1, type: op.type, team: op.team, x, z, yaw, field: PADLESS.has(op.type) || dist(x, z, own.x, own.z) > DEPOT });
    return next;
  }
  const i = op.i;
  if (!Number.isInteger(i) || i < 0 || i >= list.length) refuse(`no ${WHAT[kind]} ${i}`);
  const was = list[i], origin = kind === 'hq' ? base.at.hq[i] : was.from >= 0 ? base.at[kind][was.from] : null;
  if (kind === 'spawn' && was.type === VT.GONDOLA) refuse('a cable car’s cabins go with its line');
  if (op.do === 'remove') {
    if (kind === 'hq') refuse('a map has two HQs');
    if (kind === 'flag' && list.length === 1) refuse('a map needs a flag');
    if (kind === 'spawn' && NEWER.has(was.type) && list.filter((v) => NEWER.has(v.type)).length === 1) refuse('the last of the newer vehicles: with none on the map, the server places its own');
    if (kind === 'flag') next.added = edits.added.filter((a) => !cratesAt(edits, kind, i).has(a.uid));   // (and the ammo crates put down round it)
    list.splice(i, 1);
    return next;
  }
  if (op.do === 'home' && !origin) refuse('it was added here: there’s nowhere to send it back to');
  if (op.do === 'move' || op.do === 'home') {
    const [x, z] = op.do === 'home' ? [origin.x, origin.z] : home(origin, number(op.x, 'x'), number(op.z, 'z'));
    if (kind !== 'spawn') {   // the ammo crates put down round it go along
      const mine = cratesAt(edits, kind, i);
      if (mine.size) next.added = edits.added.map((a) => (mine.has(a.uid) ? { ...a, at: piecePose(a.at.dx + x - was.x, a.at.dz + z - was.z, a.at.deg) } : a));
    }
    if (op.do === 'home' && kind !== 'hq') { list[i] = { ...origin, ...(was.bare && { bare: was.bare }) }; return next; }
    list[i] = { ...was, x, z };
    if (kind === 'hq') {   // its depot goes along
      const dx = x - was.x, dz = z - was.z;
      next.spawns = edits.spawns.map((v) => {
        if (v.team !== i || v.field || v.type === VT.GONDOLA || v.type === VT.BOAT || dist(v.x, v.z, was.x, was.z) > DEPOT) return v;
        const [vx, vz] = home(v.from >= 0 ? base.at.spawn[v.from] : null, v.x + dx, v.z + dz);
        return { ...v, x: vx, z: vz };
      });
    }
    return next;
  }
  if (op.do === 'turn' && kind === 'spawn') {
    let yaw = number(op.yaw, 'yaw', -50, 50);
    if (origin) { const r = (yaw - origin.yaw) / (2 * Math.PI); if (Math.abs(r - Math.round(r)) < 1e-4) yaw = origin.yaw; }
    list[i] = { ...was, yaw };
    return next;
  }
  if (op.do === 'set') {
    const set = { ...was };
    for (const [k, v] of Object.entries(op)) {
      if (k === 'do' || k === 'kind' || k === 'i') continue;
      if (kind === 'flag' && k === 'title') { if (typeof v !== 'string' || !TITLE.test(v)) refuse('a title is up to 32 letters, digits, spaces, dots and dashes'); }
      else if (kind === 'flag' && k === 'level') { if (typeof v !== 'boolean') refuse('level: true or false'); }
      else if (kind === 'spawn' && k === 'team') { if (v !== 0 && v !== 1) refuse('team: 0 or 1'); }
      else if (kind === 'spawn' && k === 'field') { if (typeof v !== 'boolean') refuse('field: true or false'); }
      else if (kind === 'spawn' && k === 'type') { if (!PLACEABLE.has(v)) refuse('not a vehicle that can be placed'); }
      else refuse(`a ${WHAT[kind]} has no ${String(k).slice(0, 20)} to set`);
      set[k] = v;
    }
    if (kind === 'spawn' && PADLESS.has(set.type)) set.field = true;
    list[i] = set;
    return next;
  }
  return refuse('no such operation');
}

// a thing that isn't a house: by its kind's step, and turned only if it can be (things.js MOVES)
// (deg: one that turns to any angle, a container: whole degrees instead of quarter turns)
function poseOf(kind, dx, dz, turns = 0, deg) {
  const { step, turns: turnable } = MOVES[kind], on = (v) => typeof v === 'number' && Math.abs(v) <= 2000 && Math.abs(v / step - Math.round(v / step)) < 1e-9;
  if (!on(dx) || !on(dz)) refuse(`it moves in steps of ${step} m`);
  if (deg !== undefined) { if (!Number.isInteger(deg)) refuse('it turns by whole degrees'); return { dx: Math.round(dx / step) * step, dz: Math.round(dz / step) * step, deg: ((deg % 360) + 360) % 360 }; }
  if (![0, 1, 2, 3].includes(turns) || (turns && !turnable)) refuse('it doesn’t turn');
  return { dx: Math.round(dx / step) * step, dz: Math.round(dz / step) * step, turns };
}
// ---- ammo crates ----
// A flag and an HQ put out two of their own (mapgen.js; compile), picked as crate:f<flag>:<0 | 1> and crate:h<hq>:<0 | 1>. One moved or
// turned by hand becomes a crate put down where it now stands (a piece), and its flag puts out the other alone: `bare` lists those it
// leaves out. Crates put down within CRATE_REACH of a flag or HQ, and no nearer another, go along with it when it's moved.
const CRATE_REACH = 16;
function cratesAt(edits, kind, i) {
  const points = [...edits.flags.map((p, k) => ({ p, kind: 'flag', k })), ...edits.hqs.map((p, k) => ({ p, kind: 'hq', k }))];
  return new Set(edits.added.filter((a) => {
    if (a.piece !== 'ammo') return false;
    const d = ({ p }) => dist(p.x, p.z, a.at.dx, a.at.dz), n = points.reduce((b, q) => (d(q) < d(b) ? q : b));
    return n.kind === kind && n.k === i && d(n) < CRATE_REACH;
  }).map((a) => a.uid));
}
function crateOp(base, edits, op) {
  const [, t, i, k] = /^crate:([fh])(\d+):([01])$/.exec(op.uid) ?? refuse('no such ammo crate'), key = t === 'f' ? 'flags' : 'hqs', own = edits[key][i];
  if (!own || own.bare?.includes(Number(k))) refuse('no such ammo crate');
  if (op.do !== 'move' && op.do !== 'remove') refuse('no such operation');
  const next = { ...edits, [key]: edits[key].map((f) => (f === own ? { ...f, bare: [...(f.bare ?? []), Number(k)].sort() } : f)) };
  return op.do === 'remove' ? next : applyOp(base, next, { do: 'add', kind: 'piece', piece: 'ammo', x: op.dx, z: op.dz, deg: op.deg ?? 0 });
}
// which of its own two a flag or HQ of a project leaves out (most: none said)
function readBare(bare) {
  if (bare === undefined) return {};
  if (!Array.isArray(bare) || !['0', '1', '0,1'].includes(bare.join()) || !bare.every(Number.isInteger)) refuse('bare: not which ammo crates are left out');
  return { bare: bare.slice() };
}
// a piece put down: where it stands to the 5 cm, in whole degrees
const ADDED = 2000;
function piecePose(x, z, deg) {
  const at = (v) => { if (typeof v !== 'number' || !(Math.abs(v) <= 2000)) refuse('not a place on the map'); return Math.round(Math.round(v / PIECE_STEP) * PIECE_STEP * 100) / 100; };
  if (!Number.isInteger(deg)) refuse('it turns by whole degrees');
  return { dx: at(x), dz: at(z), deg: ((deg % 360) + 360) % 360 };
}
// how long one is that has a length (a jetty), to the half metre
function pieceLen(piece, len) {
  const range = PIECES[piece].len;
  return range ? { len: Math.round(number(len, 'length', ...range) * 2) / 2 } : {};
}
// a catalogue landmark: whole 2.5 m cells (its ground is copied cell for cell), and no turn
function markPose(dx, dz, deg = 0) {
  const on = (v) => typeof v === 'number' && Math.abs(v) <= 2000 && Math.abs(v / MARK_CELL - Math.round(v / MARK_CELL)) < 1e-9;
  if (!on(dx) || !on(dz)) refuse(`it moves in steps of ${MARK_CELL} m`);
  if (deg) refuse('it doesn’t turn');
  return { dx: Math.round(dx / MARK_CELL) * MARK_CELL, dz: Math.round(dz / MARK_CELL) * MARK_CELL, deg: 0 };
}
// The strips that slow and cut (shared/sim.js inWire), one under each coil of barbed wire as it stands now: the coil's own
// where it still lies along it, else laid again. Apart, a coil dragged away had left its strip behind, unseen.
function wiresOf(D) {
  return D.props.filter((p) => p.t === 'wire').map((p) => {
    const ux = Math.cos(p.yaw), uz = -Math.sin(p.yaw), near = (a, b) => Math.abs(a - b) < 1e-6;
    const w = D.wires.find((q) => near(q.x, p.x) && near(q.y, p.y) && near(q.z, p.z) && near(q.ux, ux) && near(q.uz, uz)) ?? { x: p.x, y: p.y, z: p.z, ux, uz };
    w[OWNER] = p[OWNER];   // (picked with its coil)
    return w;
  });
}
// the barrel an object is (the prop, as the base has it), if it is one
function barrelOf(base, uid) {
  const o = base.objects.byUid.get(uid), i = o?.kind === 'prop' && o.lists.props?.length === 1 ? o.lists.props[0] : -1, p = i >= 0 ? base.live.props[i] : null;
  return p?.t === 'barrel' ? p : null;
}
// (at home with the look it has there: not an edit)
function withLook(edits, uid, b, look, moved) {
  const looks = { ...edits.looks };
  if (moved || look !== lookOf(b)) looks[uid] = look; else delete looks[uid];
  return looks;
}
// A road's bridges' width in metres (edits.wide, by the road's uid): kept only where it isn't what the bridges have anyway
export const BRIDGE_WIDTH = [2 * BRIDGE_HALF, 2 * BRIDGE_WIDEST];
export function baseWidth(base, uid) {
  const k = /^base:(\d+)$/.exec(uid)?.[1];
  return 2 * Math.max(BRIDGE_HALF, ...(k === undefined ? [] : base.live.roads[Number(k)].bridges.map((br) => br.half ?? BRIDGE_HALF)));
}
function withWidth(base, wide, uid, width) {
  const { [uid]: _, ...rest } = wide, own = baseWidth(base, uid);
  const w = width === null ? own : number(width, 'bridge width', ...BRIDGE_WIDTH);
  return Math.abs(w - own) < 0.005 ? rest : { ...rest, [uid]: w };
}
const readLook = (v) => (Number.isInteger(v) && v >= 0 && v < BARREL.looks ? v : refuse('not one of a barrel’s looks'));
// a house: whole metres and whole degrees of turn (0..359); a pose from before any angle (turns: quarter turns) is read as 90 a turn
function pose(dx, dz, deg) {
  if (![dx, dz].every((v) => Number.isInteger(v) && Math.abs(v) <= 2000) || !Number.isInteger(deg)) refuse('a house moves by whole metres and turns by whole degrees');
  return { dx, dz, deg: ((deg % 360) + 360) % 360 };
}
function degOf(p) {
  if (p?.turns !== undefined && p?.deg === undefined) { if (![0, 1, 2, 3].includes(p.turns)) refuse('a house turns by whole degrees'); return p.turns * 90; }
  return p?.deg ?? 0;
}

// ---------------- the ground ----------------
// what stands in a new road's or street's way: every box but the dead ones, scatter (it makes way) and what the edits moved
function standingIn(D, base, edits, bury) {
  const dormant = new Set(D.dormant), scatterBox = new Set([...D.trees.map((t) => t.boxId), ...D.props.filter((p) => p.support < 0 && SCATTER.has(p.t)).map((p) => p.boxId)]);
  const aside = new Set(Object.keys(edits.at).flatMap((uid) => { const o = base.objects.byUid.get(uid); return o && o.kind !== 'house' ? o.boxes : []; }));
  return D.boxes.filter((b) => !dormant.has(b.id) && !bury.has(b.id) && !scatterBox.has(b.id) && !aside.has(b.id));
}
function inField(D, x, z) {
  return D.plots.some((p) => {
    const a = x - p.x, b = z - p.z;
    return Math.abs(a * p.ux + b * p.uz) < p.hx && Math.abs(b * p.ux - a * p.uz) < p.hz;
  });
}
function blocker(D, b, objects) {
  if (b.building >= 0) return 'a building';
  if (b.surface === 'castle') return 'the castle’s walls';
  const o = objects && b.id < objects.ofBox.length && objects.ofBox[b.id] >= 0 ? objects.list[objects.ofBox[b.id]] : null;
  if (o?.special) return `the ${o.label.toLowerCase()}`;
  if (o && ['structure', 'jetty', 'cable'].includes(o.kind)) return `${o.kind === 'cable' ? 'the ' : o.label.endsWith('s') ? '' : 'a '}${o.label.toLowerCase()} (${Math.round(Math.max(o.x1 - o.x0, o.z1 - o.z0))} m)`;
  if (b.kind === KIND.BRIDGE) return 'a bridge';
  if (b.tower !== undefined) return 'a radio mast';
  if (b.kind === KIND.SANDBAG) return 'sandbags';
  if (b.kind === KIND.AMMO) return 'an ammo crate';
  if (b.kind === KIND.TRUNK) return 'a tree or a post';
  if (b.prop === 'tpole') return 'a telephone pole';
  if (b.kind === KIND.POLE) return 'a flagpole';
  if (b.prop) return `a ${b.prop.replace(/_.*/, '')}`;
  return 'something solid';
}

// ---------------- compile ----------------
// The map the edits make, or Refused: the first thing placed that can't stand where it is. What was never touched
// isn't judged (stock maps have their oddities), only what's placed and what it lands on.
export function compile(base, edits) {
  const D = decodeMap(base.bytes), G0 = ground(D, D.heights.slice()), G = ground(D, D.heights);
  const dead = new Set(D.dormant), away = takeAway(D, base.objects, edits.gone), bury = away.bury;   // one set: new roads, moved houses and things bury into away.bury too
  for (const k of ['bushes', 'props', 'wires', 'plots']) D[k].forEach((e, i) => { e[OWNER] = base.objects.of[k][i]; });
  for (const uid in edits.looks) D.props[base.objects.byUid.get(uid).lists.props[0]].look = edits.looks[uid];
  D.roads.forEach((r, i) => { r[OWNER] = `base:${i}`; });   // (a split road's halves keep it: a spread copies symbols)
  groundAndRoads(D, base, edits, away);
  paving(D, base, edits, away);
  const live = liveRoads(D, base);
  houses(D, { ...base, live }, edits, away);
  placeMarks(D, base, edits, { away, refuse, own: (t, uid) => { t[OWNER] = uid; return t; }, sample: G.at, openBase });
  const changed = { flags: [], hqs: [] };
  edits.hqs.forEach((h, i) => { const o = base.at.hq[i]; if (h.x !== o.x || h.z !== o.z) changed.hqs.push({ ...h, i, old: D.hqs[i] }); });
  edits.flags.forEach((f, i) => {
    const o = f.from >= 0 ? base.at.flag[f.from] : null, moved = !o || f.x !== o.x || f.z !== o.z;
    if (moved || f.level) changed.flags.push({ ...f, i, moved, old: o && D.flags[f.from] });
  });
  const name = (f) => `flag ${LETTERS[f.i]}`, inside = (p, m) => Math.abs(p.x) <= D.playBound - m && Math.abs(p.z) <= D.playBound - m;

  // -- may the points be there at all
  for (const h of changed.hqs) {
    if (!inside(h, YARD.inner + 4)) refuse('the HQ’s yard would leave the battlefield');
    if (edits.hqs.some((q, i) => i !== h.i && d2(q.x, q.z, h.x, h.z) < 100 * 100)) refuse('the HQs would be within 100 m of each other');
    if (edits.flags.some((f) => d2(f.x, f.z, h.x, h.z) < (YARD.inner + FLAG.radius) ** 2)) refuse('too near a flag');
  }
  for (const f of changed.flags) {
    if (!inside(f, FLAG.radius)) refuse(`${name(f)}: outside the battlefield`);
    if (edits.flags.some((q, i) => i !== f.i && d2(q.x, q.z, f.x, f.z) < (2 * FLAG.radius) ** 2)) refuse(`${name(f)}: its circle would overlap another flag’s`);
    if (edits.hqs.some((h) => d2(h.x, h.z, f.x, f.z) < (YARD.inner + FLAG.radius) ** 2)) refuse(`${name(f)}: too near an HQ`);
  }

  // -- whose boxes go along with what's moved (they neither block it nor hold the ground down)
  const along = new Set(), kept = new Set(edits.flags.map((f) => f.from));
  for (const h of changed.hqs) {
    for (const w of base.hq[h.i].bags) for (const s of D.bagWalls[w].segs) along.add(s.id);
    for (const a of base.hq[h.i].ammo) along.add(D.ammo[a].boxId);
  }
  for (const f of changed.flags) {
    if (!f.old) continue;
    along.add(f.old.baseId); along.add(f.old.poleId);
    for (const a of base.flag[f.from].ammo) along.add(D.ammo[a].boxId);
  }
  const lostAmmo = new Set();
  D.flags.forEach((f, i) => {   // a flag taken away takes its pole and crates
    if (kept.has(i)) return;
    bury.add(f.baseId); bury.add(f.poleId);
    for (const a of base.flag[i].ammo) { lostAmmo.add(a); bury.add(D.ammo[a].boxId); }
  });
  // a flag's or an HQ's own crates: left out where they've been moved by hand or taken away, else picked by their flag
  for (const [t, points, own] of [['f', edits.flags, (f) => (f.from >= 0 ? base.flag[f.from].ammo : [])], ['h', edits.hqs, (h, i) => base.hq[i].ammo]]) points.forEach((p, i) => own(p, i).forEach((a, k) => {
    if (p.bare?.includes(k)) { lostAmmo.add(a); bury.add(D.ammo[a].boxId); } else D.boxes[D.ammo[a].boxId][OWNER] = `crate:${t}${i}:${k}`;
  }));
  const standing = (b) => !dead.has(b.id) && !bury.has(b.id) && !along.has(b.id);

  // -- levelled ground: under a moved HQ, and a flag that asks for it
  const sites = [
    ...changed.hqs.map((h) => ({ x: h.x, z: h.z, ...YARD, of: h, what: 'the yard' })),
    ...changed.flags.filter((f) => f.level).map((f) => ({ x: f.x, z: f.z, ...PAD, of: f, what: `${name(f)}’s pad` })),
  ];
  const scatterProp = (p) => p.support < 0 && SCATTER.has(p.t);
  if (sites.length) {
    // what follows the ground rather than holding it
    const loose = [];
    const follows = (e, ids) => loose.push({ e, ids: ids.filter((id) => id >= 0) });
    for (const t of D.trees) follows(t, [t.boxId]);
    for (const b of D.bushes) follows(b, []);
    for (const l of D.lamps) if (l.kind === 'post' || l.kind === 'street') follows(l, [l.boxId]);
    for (const p of D.props) if (p.support < 0 && !(p.boxId >= 0 && D.boxes[p.boxId].building >= 0)) follows(p, [p.boxId, p.postId ?? -1]);
    for (const p of [...D.fences, ...D.posts]) follows(p, [p.boxId]);
    for (const w of D.wires) follows(w, []);
    for (const a of D.ammo) follows(a, [a.boxId]);
    const soft = new Set(loose.flatMap((q) => q.ids));
    sites.forEach((s, k) => {
      for (const q of sites.slice(0, k)) if (d2(q.x, q.z, s.x, s.z) < (q.inner + s.inner) ** 2) refuse(`${s.what} overlaps another`);
      s.y = G0.at(s.x, s.z);
      const R = s.outer + D.cell, r = s.inner;
      let lo = Infinity, hi = -Infinity;
      G0.verts([s.x - r, s.z - r, s.x + r, s.z + r], (n, x, z) => {
        if (d2(x, z, s.x, s.z) > r * r) return;
        const h = G0.at(x, z);
        lo = Math.min(lo, h); hi = Math.max(hi, h);
        if (inField(D, x, z)) refuse(`${s.what} would be in a field`);
      });
      if (lo < 0.5) refuse(`${s.what} would be in water`);
      if (hi - lo > 8) refuse(`too steep to level for ${s.what}`);
      const pinned = new Set();
      for (const b of D.boxes) {
        if (!standing(b) || soft.has(b.id) || !inCircle(b, s.x, s.z, R)) continue;
        if (inCircle(b, s.x, s.z, r)) refuse(`${s.what}: ${blocker(D, b)} in the way`);
        G0.verts([b.min[0], b.min[2], b.max[0], b.max[2]], (n) => pinned.add(n));
      }
      G0.verts([s.x - R, s.z - R, s.x + R, s.z + R], (n, x, z) => {
        if (pinned.has(n)) return;
        const t = Math.max(0, Math.min(1, (dist(x, z, s.x, s.z) - r) / (s.outer - r))), w = 1 - t * t * (3 - 2 * t);
        if (w > 0) D.heights[n] += (s.y - D.heights[n]) * w;
      });
    });
    const lifted = new Map(), gone = new Set(), scatter = new Set([...D.trees, ...D.bushes, ...D.props.filter(scatterProp)]);
    for (const { e, ids } of loose) {
      if (ids.some((id) => along.has(id) || bury.has(id))) continue;
      const s = sites.find((q) => d2(e.x, e.z, q.x, q.z) < (q.outer + D.cell * 2) ** 2);
      if (!s) continue;
      if (scatter.has(e) && d2(e.x, e.z, s.x, s.z) < s.clear * s.clear) {   // cleared (an HQ's to where its depot parks)
        gone.add(e);
        for (const id of ids) bury.add(id);
        continue;
      }
      const dy = G.at(e.x, e.z) - G0.at(e.x, e.z);
      if (!dy) continue;
      e.y += dy;
      for (const id of ids) {
        if (lifted.has(id)) continue;   // a fence is both a fence and a prop
        lifted.set(id, dy);
        D.boxes[id].min[1] += dy; D.boxes[id].max[1] += dy;
      }
    }
    if (lifted.size) for (const s of D.powerSpans) {
      if (lifted.has(s.boxes[0])) s.a[1] += lifted.get(s.boxes[0]);
      if (lifted.has(s.boxes[1])) s.b[1] += lifted.get(s.boxes[1]);
    }
    if (gone.size) for (const k of ['trees', 'bushes', 'props']) D[k] = D[k].filter((e) => !gone.has(e));
  }

  // -- what's in the way of something w x d, standing on the ground there
  const inWay = (x, z, hx, hz, water = false, r = rectOf(x, z, hx, hz)) => {
    const y = water ? Math.max(0, G.at(x, z)) : G.at(x, z), ex = Math.max(hx, hz) * 1.5;
    return D.boxes.find((b) => standing(b) && b.min[0] < x + ex && b.max[0] > x - ex && b.min[2] < z + ex && b.max[2] > z - ex && b.max[1] > y + 0.25 && b.min[1] < y + 2.5 && overlap(r, boxRect(b)));
  };
  const roadNear = (x, z, m) => D.roadPts.some(([rx, rz]) => d2(rx, rz, x, z) < m * m);

  // a crate in a frame of its own (turned to any angle in the editor, in a map saved since): its frame goes along
  const carry = (b, dx, dy, dz, plain) => {
    if (b.fr === undefined) return plain(b);
    const f = D.frames[b.fr] = { ...D.frames[b.fr], ox: D.frames[b.fr].ox + dx, oz: D.frames[b.fr].oz + dz };
    b.lmin = [b.lmin[0], b.lmin[1] + dy, b.lmin[2]]; b.lmax = [b.lmax[0], b.lmax[1] + dy, b.lmax[2]];
    [b.min, b.max] = worldBounds(f, b.lmin, b.lmax);
  };

  // -- the HQs
  for (const h of changed.hqs) {
    const site = sites.find((s) => s.of === h), H = D.hqs[h.i];
    const dx = h.x - H.x, dy = site.y - H.y, dz = h.z - H.z;
    const shift = (b) => { for (const v of [b.min, b.max]) { v[0] += dx; v[1] += dy; v[2] += dz; } };
    for (const i of base.hq[h.i].bags) {
      const w = D.bagWalls[i];
      w.ox += dx; w.oz += dz; w.y += dy;
      for (const s of w.segs) shift(D.boxes[s.id]);
    }
    for (const i of base.hq[h.i].ammo) { const a = D.ammo[i]; a.x += dx; a.y += dy; a.z += dz; carry(D.boxes[a.boxId], dx, dy, dz, shift); }
    H.x = h.x; H.z = h.z; H.y = site.y;
  }

  // -- the flags: pole and plinth where they're put
  const ids = [], addBox = (min, max, kind) => {
    const id = D.boxes.length;
    D.boxes.push({ id, min, max, kind, hp: 0, maxHp: 0, destructible: false, building: -1, color: null });
    ids.push(id);
    return id;
  };
  const flags = edits.flags.map((f) => (f.from >= 0 ? D.flags[f.from] : null)), placedFlags = [];
  for (const f of changed.flags) {
    const site = sites.find((s) => s.of === f), y = site ? site.y : G.at(f.x, f.z);
    let lo = y, hi = y;
    for (const ox of [-0.72, 0.72]) for (const oz of [-0.72, 0.72]) { const h = G.at(f.x + ox, f.z + oz); lo = Math.min(lo, h); hi = Math.max(hi, h); }
    if (lo < 0.3) refuse(`${name(f)}: in water`);
    if (hi > y + 0.45 || lo < y - 2) refuse(`${name(f)}: too steep (or level the ground)`);
    if (f.moved && inField(D, f.x, f.z)) refuse(`${name(f)}: in a field`);
    const hit = inWay(f.x, f.z, 0.9, 0.9);
    if (hit) refuse(`${name(f)}: ${blocker(D, hit, base.objects)} in the way`);
    const base0 = [[f.x - 0.72, y - 3, f.z - 0.72], [f.x + 0.72, y + 0.5, f.z + 0.72]], pole = [[f.x - 0.08, y + 0.5, f.z - 0.08], [f.x + 0.08, y + 8.6, f.z + 0.08]];
    let out = flags[f.i];
    if (out) {
      [out.baseId, out.poleId].forEach((id, k) => { [D.boxes[id].min, D.boxes[id].max] = k ? pole : base0; });
      out.x = f.x; out.z = f.z; out.y = y;
    } else {
      out = { id: f.i, name: LETTERS[f.i], title: f.title, x: f.x, z: f.z, y, inner: PAD.inner, outer: PAD.outer, radius: FLAG.radius, approach: null,
        baseId: addBox(...base0, KIND.POLE), poleId: addBox(...pole, KIND.POLE) };
      flags[f.i] = out;
    }
    along.delete(out.baseId); along.delete(out.poleId);
    placedFlags.push({ f, out });
  }
  for (const { f, out } of placedFlags) {   // two crates each, where there's room
    const own = f.from >= 0 ? base.flag[f.from].ammo : [], was = f.old && base.at.flag[f.from];
    const todo = own.map((i) => ({ a: D.ammo[i], first: [D.ammo[i].x - was.x, D.ammo[i].z - was.z] }));
    if (f.from < 0) todo.push({ a: null, first: null }, { a: null, first: null });
    todo.forEach(({ a, first }, k) => {
      if (f.bare?.includes(k)) return;
      const b = a && D.boxes[a.boxId], alongX = b ? b.max[0] - b.min[0] > b.max[2] - b.min[2] : k === 0;
      const hx = alongX ? 0.5 : 0.3, hz = alongX ? 0.3 : 0.5, tries = first ? [first] : [];
      for (const r of [7, 9, 5.5, 11]) for (let n = 0; n < 16; n++) {
        const t = ((n * 5 + k * 8) % 16) * Math.PI / 8;
        tries.push([Math.cos(t) * r, Math.sin(t) * r]);
      }
      for (const [ox, oz] of tries) {
        const x = out.x + ox, z = out.z + oz, hs = [[-hx, -hz], [hx, -hz], [-hx, hz], [hx, hz]].map(([p, q]) => G.at(x + p, z + q)), y = Math.min(...hs);
        const stays = first && ox === first[0] && oz === first[1] && !f.moved;
        if (!stays && (y < 0.3 || Math.max(...hs) - y > 0.4 || inWay(x, z, hx + 0.5, hz + 0.5) || roadNear(x, z, ROAD_HALF) || inField(D, x, z))) continue;
        const min = [x - hx, y, z - hz], max = [x + hx, y + 0.55, z + hz];
        if (a) { carry(b, x - a.x, y - a.y, z - a.z, () => { b.min = min; b.max = max; }); a.x = x; a.y = y; a.z = z; along.delete(b.id); }
        else { D.ammo.push({ x, y, z, boxId: addBox(min, max, KIND.AMMO) }); D.boxes[D.ammo.at(-1).boxId][OWNER] = `crate:f${f.i}:${k}`; }
        return;
      }
      refuse(`${name(f)}: no room for its ammo crates`);
    });
  }
  for (const h of changed.hqs) for (const i of base.hq[h.i].ammo) along.delete(D.ammo[i].boxId);
  for (const h of changed.hqs) for (const i of base.hq[h.i].bags) for (const s of D.bagWalls[i].segs) along.delete(s.id);

  // -- soldiers can deploy at what moved (server/game.js spawnSpot's rings)
  for (const [p, r0, r1, what] of [...changed.hqs.map((h) => [h, 3, 14, 'the HQ']), ...changed.flags.map((f) => [f, 5, 20, name(f)])]) {
    let free = 0;
    for (let n = 0; n < 36; n++) {
      const a = n * Math.PI / 18, r = r0 + ((n * 7) % 12) / 11 * (r1 - r0), x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r;
      if (G.at(x, z) >= -0.3 && Math.abs(x) <= D.playBound && Math.abs(z) <= D.playBound && !inWay(x, z, 0.5, 0.5)) free++;
    }
    if (free < 8) refuse(`${what}: too little room for soldiers to deploy`);
  }

  // -- vehicles
  const hull = (v, m = 0) => rectOf(v.x, v.z, VDEF[v.type].half[0] + m, VDEF[v.type].half[2] + m, v.yaw);
  const moved = edits.spawns.map((v) => {
    const o = v.from >= 0 ? base.at.spawn[v.from] : null;
    return { v, o, placed: (!o || v.x !== o.x || v.z !== o.z || v.yaw !== o.yaw || v.type !== o.type) && !base.stood?.has(vehicleKey(v)) };
  });
  let pads = 0;
  for (const { v } of moved) if (v.type !== VT.GONDOLA && !v.field) pads++;
  if (pads > LIMITS.pads) refuse(`${LIMITS.pads} painted pads are all the ground has: turn one's pad off`);
  moved.forEach(({ v, o, placed }, i) => {
    if (!placed) return;
    const def = VDEF[v.type], what = def.name.toLowerCase(), r = hull(v), reach = Math.abs(r.ax[0]) * r.hw + Math.abs(r.az[0]) * r.hl;
    // a depot vehicle that went along with its HQ stands on that yard as it stood on the old one
    const carried = o && v.type === o.type && v.yaw === o.yaw && changed.hqs.some((h) => h.i === v.team && dist(v.x - h.x, v.z - h.z, o.x - base.at.hq[h.i].x, o.z - base.at.hq[h.i].z) < HOME);
    if (!inside(v, reach)) refuse(`${what}: outside the battlefield`);
    let lo = Infinity, hi = -Infinity;
    const [wide, , long] = def.half, c = Math.cos(v.yaw), n = Math.sin(v.yaw);   // the ground under the hull itself, not under the box round it
    for (const a of [-long, 0, long]) for (const b of [-wide, 0, wide]) { const h = G.at(v.x - n * a + c * b, v.z - c * a - n * b); lo = Math.min(lo, h); hi = Math.max(hi, h); }
    if (def.boat) {
      if (hi > -(def.draft + 0.15)) refuse(`${what}: not enough water to float it`);
    } else {
      if (lo < 0.3) refuse(`${what}: in water`);
      if (hi - lo > (v.type === VT.HELI || v.type === VT.TRANSPORT ? 1.2 : 1.6) && !carried) refuse(`${what}: too steep`);
    }
    const hit = inWay(v.x, v.z, r.hw + 0.2, r.hl + 0.2, !!def.boat, hull(v, 0.2));
    if (hit && !(carried && hit.kind === KIND.SANDBAG)) refuse(`${what}: ${blocker(D, hit, base.objects)} in the way`);
    moved.forEach(({ v: q }, k) => {
      if (k === i || q.type === VT.GONDOLA) return;
      if (overlap(hull(v, 0.4), hull(q))) refuse(`${what}: another vehicle is parked there`);
    });
  });
  const untouched = sameEdits(edits, base.edits);   // (then the server places the newer ones just where they stand: the base's bytes)
  D.vehicleSpawns = moved.filter(({ v }) => !(untouched && v.from >= base.ownSpawns)).map(({ v }) => {
    const out = v.from >= 0 && v.from < base.ownSpawns ? { ...D.vehicleSpawns[v.from] } : {};
    out.team = v.team; out.type = v.type; out.x = v.x; out.z = v.z; out.yaw = v.yaw;
    if (v.field) out.field = true; else if (out.field) delete out.field;
    return out;
  });

  relink(D, base, edits, flags);

  // -- lists and references
  const now = new Map(edits.flags.map((f, i) => [f.from, i]));
  flags.forEach((f, i) => { f.id = i; f.name = LETTERS[i]; f.title = edits.flags[i].title; });
  // a landmark names the flag it was built round (nothing in play reads it): the nearest, if that's been taken away
  const still = (id, x, z) => now.get(id) ?? flags.reduce((b, f, i) => (d2(f.x, f.z, x, z) < d2(flags[b].x, flags[b].z, x, z) ? i : b), 0);
  if (D.town) D.town.flag = still(D.town.flag, D.town.x, D.town.z);
  for (const F of landmarks(D.fort)) F.flag = still(F.flag, F.x, F.z);
  const spotOf = (k, L) => (L.flag >= 0 ? D.flags[L.flag] : k === 'oil' ? L.derricks[0] ?? L.tanks[0] ?? L.pumps[0] : L.dome ?? L.dish ?? L.aerials[0]);   // (a catalogue one names none yet: -1)
  for (const k of ['oil', 'radar']) for (const L of landmarks(D[k])) { const o = spotOf(k, L); L.flag = still(L.flag, o.x, o.z); }
  for (const fm of D.farms) if (fm.flag >= 0) fm.flag = now.get(fm.flag) ?? -1;
  D.flags = flags;
  for (const i of away.drop.ammo) lostAmmo.add(i);
  away.apply();
  if (lostAmmo.size) D.ammo = D.ammo.filter((_, i) => !lostAmmo.has(i));
  const G1 = ground(D).at, roadNow = liveRoads(D, base).roadDist;
  if (edits.ver >= 2) rehang(D, new Map(base.live.props.filter((p) => p.t === 'tpole').map((p) => [p.boxId, p])), G1);
  const pieces = edits.added.filter((a) => a.piece);
  if (pieces.length) {
    const loose = new Set([...D.trees, ...D.props.filter((p) => p.support < 0 && SCATTER.has(p.t))].map((e) => e.boxId));
    placePieces(D, pieces, { own: (e, uid) => { e[OWNER] = uid; return e; }, g: G1, roadDist: roadNow, standing: () => D.boxes.filter((b) => !dead.has(b.id) && !bury.has(b.id)), soft: (b) => loose.has(b.id), bury, refuse, named: (b) => blocker(D, b, base.objects),
      parked: ([x, z], hw, hl, yaw) => { const r = rectOf(x, z, hw, hl, yaw), v = D.vehicleSpawns.find((q) => q.type !== VT.GONDOLA && overlap(r, hull(q))); return v ? VDEF[v.type].name.toLowerCase() : null; } });
  }
  if (edits.ver >= 2) D.wires = wiresOf(D);
  applyPaint(D, edits.paint, { bury, roadDist: roadNow, ground: G1, standing: () => D.boxes.filter((b) => !dead.has(b.id) && !bury.has(b.id)) });
  // a box knows its prop as that very object, whatever was copied on the way
  const propOf = new Map(D.props.filter((p) => p.boxId >= 0).map((p) => [p.boxId, p]));
  for (const b of D.boxes) {
    if (propOf.has(b.id) && !UNLINKED.has(propOf.get(b.id).t)) b.propObj = propOf.get(b.id);   // (as the generator links them)
    else delete b.propObj;
  }
  for (const id of bury) {   // dead, buried, and still holding its id
    D.boxes[id] = { id, min: [0, -99, 0], max: [0.01, -98.99, 0.01], kind: KIND.POLE, hp: 0, maxHp: 0, destructible: false, building: -1, color: null };
    if (!dead.has(id)) D.dormant.push(id);
  }
  // the land beyond the square, worked out again from the edge as the edits left it (shared/skirt.js: the generator's
  // far land kept - a seed's own, document.js seedLand, for a map made from one - the skirt's own noise drawn again
  // over the edge, its blend into the edge, roads, fields and trees redone); the skirt itself isn't edited
  D.skirt = buildSkirt(D);
  return D;
}

// the roads as they are now, for what's placed after them to keep off
function liveRoads(D, base) {
  const grid = new Map();
  for (const p of D.roadPts) { const k = (Math.floor(p[0] / 8) + 64) * 256 + Math.floor(p[1] / 8) + 64; (grid.get(k) || grid.set(k, []).get(k)).push(p); }
  return { roadDist: roadDistIn(grid), pavedDist: pavedDistIn(D.town?.streets ?? []) };
}

// roads taken away, brush strokes, new roads and bot paths: before anything else is placed, so it stands on them
function groundAndRoads(D, base, edits, away) {
  const { bury } = away;
  if (edits.cut.length) {
    const cut = new Set(edits.cut), gone = D.roads.filter((_, i) => cut.has(i)), kept = D.roads.filter((_, i) => !cut.has(i));
    const still = new Set(kept.flatMap((r) => r.pts.map((p) => p.join())));
    const lose = new Set(gone.flatMap((r) => r.pts.map((p) => p.join())).filter((k) => !still.has(k)));
    D.roadPts = D.roadPts.filter((p) => !lose.has(p.join()));
    const bridges = new Set(gone.flatMap((r) => r.bridges));
    for (const br of bridges) for (const id of [...br.deck, ...br.piers, ...br.deck.flatMap((id) => D.boxes[id].rails ?? [])]) bury.add(id);
    D.bridges = D.bridges.filter((br) => !bridges.has(br));
    D.roads = kept;
  }
  if (!edits.strokes.length && !edits.roads.length && !Object.keys(edits.wide).length) return;
  const standing = standingIn(D, base, edits, bury);
  const H0 = D.heights.slice();
  if (edits.strokes.length) {
    const held = pins(D, standing), natural = decodeMap(base.bytes).heights;
    for (const s of edits.strokes) stroke(D, s, natural, held);
  }
  let n = 0;
  const sites = [...D.flags.map((f) => ({ x: f.x, z: f.z, inner: f.inner })), ...D.hqs.map((h) => ({ x: h.x, z: h.z, inner: 20 }))];
  const addBox = (x0, y0, z0, x1, y1, z1, kind, hp) => {
    const b = { id: D.boxes.length, min: [x0, y0, z0], max: [x1, y1, z1], kind, hp, maxHp: hp, destructible: hp > 0, building: -1, color: null };
    D.boxes.push(b);
    return b;
  };
  const used = new Set(D.roads.flatMap((r) => [r.from, r.to]));
  const fresh = (stem) => { let k = 0; while (used.has(`${stem}${k}`)) k++; used.add(`${stem}${k}`); return `${stem}${k}`; };
  // a road split at its point i: two of them sharing the junction `node`
  const splitAt = (q, i, node = fresh('~E')) => {
    const head = { ...q, to: node, pts: q.pts.slice(0, i + 1), spans: [], bridges: [] }, tail = { ...q, from: node, pts: q.pts.slice(i), spans: [], bridges: [] };
    q.spans.forEach(([a, b], j) => { if (b < i) { head.spans.push([a, b]); head.bridges.push(q.bridges[j]); } else { tail.spans.push([a - i, b - i]); tail.bridges.push(q.bridges[j]); } });
    D.roads.splice(D.roads.indexOf(q), 1, head, tail);
    return node;
  };
  // the junction a map's own road (drawn over through points of its own) keeps at an end that hasn't moved, and where; null: none
  const keptEnd = (r, k, at) => {
    const was = r.base === undefined ? null : base.live.roads[r.base], old = was && (k ? was.pts.at(-1) : was.pts[0]);
    return old && Math.hypot(old[0] - at[0], old[1] - at[1]) < 0.05 ? { at: old, node: k ? was.to : was.from } : null;
  };
  // an end at (x, z) of road r with none to join yet: the nearest within reach of those laid after it - an end of one that keeps
  // its old junction, or a point along it, where it's split once it's laid (`waiting`). One whose own loose end comes here joins r by itself
  const waiting = [];
  const joinLater = (r, x, z) => {
    let best = null, bd = 10;
    for (const q of edits.roads.slice(edits.roads.indexOf(r) + 1)) {
      if (!!q.path !== !!r.path || q.track) continue;
      const line = spline(q.ctrl), last = line.length - 1, ends = [keptEnd(q, 0, line[0]), keptEnd(q, 1, line[last])];
      if (ends.some((e, k) => !e && Math.hypot(line[k * last][0] - x, line[k * last][1] - z) < 10)) continue;
      line.forEach((p, i) => {
        const end = i === 0 ? ends[0] : i === last ? ends[1] : null, at = end?.at ?? p, d = Math.hypot(at[0] - x, at[1] - z);
        if (d < bd && (end || (i > 0 && i < last))) { bd = d; best = { q, at, node: end?.node }; }
      });
    }
    if (best && !best.node) waiting.push({ uid: best.q.uid, at: best.at, node: best.node = fresh('~E') });
    return best;
  };
  for (const r of edits.roads) {
    const name = `new road ${r.uid.slice(5)}`, pts = spline(r.ctrl);
    if (pts.some(([x, z]) => Math.abs(x) > D.playBound || Math.abs(z) > D.playBound)) refuse(`${name}: it leaves the battlefield`);
    // its ends: at a flag (its square), on a road (that road is split there and they share the junction), or loose
    const ends = [0, pts.length - 1].map((k) => {
      // a map's own road keeps an end that hasn't moved as it was: its junction, its flag, or (a track's) loose on a road
      const old = keptEnd(r, k ? 1 : 0, pts[k]);
      if (old) { pts[k] = old.at.slice(); used.add(old.node); return old.node; }
      const [x, z] = pts[k], flag = D.flags.findIndex((f) => Math.hypot(f.x - x, f.z - z) < f.radius + 4);
      if (flag >= 0) return D.flags[flag].name;
      let best = null, bd = 10;
      for (const q of D.roads) {
        if (q.track || !!q.path !== !!r.path) continue;
        q.pts.forEach((p, i) => { const d = Math.hypot(p[0] - x, p[1] - z); if (d < bd && !q.spans.some(([a, b]) => i >= a && i <= b)) { bd = d; best = { q, i }; } });
      }
      if (!best) {
        const after = edits.ver >= 3 && !r.track ? joinLater(r, x, z) : null;
        if (!after) return fresh('~E');
        pts[k] = after.at.slice(); used.add(after.node);
        return after.node;
      }
      const { q, i } = best;
      pts[k] = q.pts[i].slice();
      if (i === 0) return q.from;
      if (i === q.pts.length - 1) return q.to;
      return splitAt(q, i);
    });
    let spans = [], bridges = [];
    if (!r.path) {
      // a real road: nothing solid in its way but what it crosses by bridge, bridges over the water, graded
      const hits = (x, z, m = 0) => (b) => b.kind !== KIND.BRIDGE && b.min[0] < x + ROAD_HALF + m && b.max[0] > x - ROAD_HALF - m && b.min[2] < z + ROAD_HALF + m && b.max[2] > z - ROAD_HALF - m && b.max[1] > base.live.heightAt(x, z) + 0.2;
      // a map's own road drawn again: what its old line already ran past (fences along it, a car parked on it) isn't in its way
      const passed = new Set(r.base === undefined ? [] : base.live.roads[r.base].pts.flatMap(([x, z]) => standing.filter(hits(x, z, 1.5))));
      const hitAt = (x, z) => standing.find((b) => !passed.has(b) && hits(x, z)(b));
      const square = (x, z) => D.flags.some((f) => Math.hypot(f.x - x, f.z - z) < f.radius + 2) || D.hqs.some((h) => Math.hypot(h.x - x, h.z - z) < 20);   // open ground: a road runs into it
      for (const [x, z] of pts) { if (square(x, z)) continue; const hit = hitAt(x, z); if (hit) refuse(`${name}: ${blocker(D, hit, base.objects)} in the way`); }
      try { ({ spans, bridges } = bridgesOn(D, pts, addBox)); } catch (e) { refuse(`${name}: ${e.message}`); }
      grade(D, pts, spans, sites);
      const clear = (k, list, idOf) => list.forEach((e, i) => { if (!away.drop[k].has(i) && pts.some(([x, z]) => Math.abs(e.x - x) < ROAD_HALF + 1 && Math.abs(e.z - z) < ROAD_HALF + 1)) { away.drop[k].add(i); const id = idOf(e); if (id >= 0) bury.add(id); } });
      clear('trees', D.trees, (t) => t.boxId);
      clear('bushes', D.bushes, () => -1);
      D.props.forEach((p, i) => { if (p.support < 0 && SCATTER.has(p.t) && !away.drop.props.has(i) && pts.some(([x, z]) => Math.abs(p.x - x) < ROAD_HALF + 1 && Math.abs(p.z - z) < ROAD_HALF + 1)) { away.drop.props.add(i); if (p.boxId >= 0) bury.add(p.boxId); } });
      D.roadPts.push(...pts.map((p) => p.slice()));
    }
    const road = { from: ends[0], to: ends[1], pts, spans, infantry: r.infantry, bridges };
    if (r.track) road.track = true;
    if (r.path) road.path = true;
    road[OWNER] = r.uid;
    D.roads.push(road);
    for (const w of waiting) if (w.uid === r.uid) {   // (roads laid before it that end on it)
      const q = D.roads.find((o) => o[OWNER] === r.uid && o.pts.some((p) => Math.hypot(p[0] - w.at[0], p[1] - w.at[1]) < 0.05)), i = q ? q.pts.findIndex((p) => Math.hypot(p[0] - w.at[0], p[1] - w.at[1]) < 0.05) : -1;
      if (i > 0 && i < q.pts.length - 1 && !q.spans.some(([a, b]) => i >= a && i <= b)) splitAt(q, i, w.node);
    }
    n++;
  }
  widenBridges(D, base, edits, away, standing, sites);
  // what stands loose on the ground follows it where strokes and roads changed it
  const G0 = ground(D, H0).at, G = ground(D).at, lifted = new Set();
  settleStruts(D.boxes, D.bridges, G);   // (a bridge's struts on the ground as it is now)
  const follow = (list, k, idsOf) => list.forEach((e, i) => {
    if (away.drop[k]?.has(i)) return;
    const dy = G(e.x, e.z) - G0(e.x, e.z);
    if (!dy) return;
    e.y += dy;
    for (const id of idsOf(e)) if (id >= 0 && !lifted.has(id)) { lifted.add(id); D.boxes[id].min[1] += dy; D.boxes[id].max[1] += dy; }
  });
  follow(D.trees, 'trees', (t) => [t.boxId]);
  follow(D.bushes, 'bushes', () => []);
  follow(D.wires, 'wires', () => []);
  follow(D.props.filter((p) => p.support < 0 && (SCATTER.has(p.t) || (p.t === 'wire' && edits.ver >= 2))), 'none', (p) => [p.boxId]);
}
// the bridges of the roads given a width of their own, widened where they stand; trees, bushes and scatter in their way go,
// anything solid (clearWay has moved the small things already) refuses it
function widenBridges(D, base, edits, away, standing, sites) {
  const { bury, drop } = away, done = new Set();
  const square = (x, z) => sites.some((s) => Math.hypot(s.x - x, s.z - z) < s.inner + 2);
  for (const r of D.roads) {
    const width = edits.wide[r[OWNER]];
    if (width === undefined) continue;
    for (const br of r.bridges) {
      if (done.has(br)) continue;
      done.add(br);
      const A = wideArea(br, width / 2);
      for (const b of standing) {
        if (b.kind === KIND.BRIDGE) continue;
        const nx = Math.ceil(b.max[0] - b.min[0]), nz = Math.ceil(b.max[2] - b.min[2]);
        for (let i = 0; i <= nx; i++) for (let j = 0; j <= nz; j++) {
          const x = b.min[0] + (b.max[0] - b.min[0]) * i / nx, z = b.min[2] + (b.max[2] - b.min[2]) * j / nz, y = A.at(x, z, 0.1);
          if (y === null || A.old(x, z) || b.max[1] < y - 0.6 || b.min[1] > y + 4 || A.out(x, z) > 0.5 || (A.out(x, z) > 0 && square(x, z))) continue;   // (beside the road past its end: the bank gives way to it)
          refuse(`a bridge ${width} m wide: ${blocker(D, b, base.objects)} in the way`);
        }
      }
      if (!widen(D, br, width / 2, pins(D, standing.filter((b) => b.kind !== KIND.BRIDGE)), sites)) refuse(`a bridge ${width} m wide: another bridge is too close`);
      const under = (e) => A.at(e.x, e.z, 1) !== null;
      D.trees.forEach((t, i) => { if (!drop.trees.has(i) && under(t)) { drop.trees.add(i); if (t.boxId >= 0) bury.add(t.boxId); } });
      D.bushes.forEach((t, i) => { if (under(t)) drop.bushes.add(i); });
      D.props.forEach((p, i) => { if (p.support < 0 && SCATTER.has(p.t) && !drop.props.has(i) && under(p)) { drop.props.add(i); if (p.boxId >= 0) bury.add(p.boxId); } });
    }
  }
}
const FITS = new WeakMap();

// What's small and stands in the way of a road or street laid or reshaped (crates, barrels, lamp posts, sandbags,
// car wrecks: no house, nothing bigger than SMALL a side) moves out of it as part of the same edit: pushed square off
// the line until it's clear (a move in edits.at the user can see and drag on), or taken away when there's no room
// within PUSH. A fence is cut instead (the pieces the road crosses go: a gap). Trees, bushes and scatter the compile clears as it always did.
const WAYS = new Set(['add', 'set', 'adopt', 'width']), SMALL = 8, PUSH = 8;
// the ground a road's wide bridges take: a map's own road's as they stand, a new one's as they'd be built on the map's own ground
function wideWays(base, edits, uid) {
  const half = edits.wide[uid] / 2, k = /^base:(\d+)$/.exec(uid)?.[1], r = edits.roads.find((q) => q.uid === uid);
  let bridges = k === undefined ? [] : base.live.roads[Number(k)].bridges;
  if (r) {
    const D = { ...base.live, heights: base.live.heights.slice(), boxes: [], bridges: [] };
    try { ({ bridges } = bridgesOn(D, spline(r.ctrl), (x0, y0, z0, x1, y1, z1) => { const b = { id: D.boxes.length, min: [x0, y0, z0], max: [x1, y1, z1] }; D.boxes.push(b); return b; })); } catch { /* the compile says why */ }
  }
  return bridges.map((br) => { const area = wideArea(br, half); return { pts: area.line, half, area }; });
}
function clearWay(base, before, edits) {
  const ways = [...edits.roads.filter((r) => !r.path && !before.roads.includes(r)).map((r) => ({ pts: spline(r.ctrl), half: ROAD_HALF })),
    ...edits.streets.filter((q) => !before.streets.includes(q)).map((q) => ({ pts: spline(q.ctrl), half: q.half })),
    ...Object.keys(edits.wide).filter((uid) => edits.wide[uid] !== before.wide[uid] || edits.roads.some((r) => r.uid === uid && !before.roads.includes(r))).flatMap((uid) => wideWays(base, edits, uid))];
  if (!ways.length) return edits;
  const segDist = (x, z, P) => {
    let best = Infinity;
    for (let i = 1; i < P.length; i++) {
      const [ax, az] = P[i - 1], dx = P[i][0] - ax, dz = P[i][1] - az, L = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L));
      best = Math.min(best, Math.hypot(ax + dx * t - x, az + dz * t - z));
    }
    return best;
  };
  const others = [...edits.roads.filter((r) => !r.path).map((r) => ({ pts: spline(r.ctrl), half: ROAD_HALF })), ...edits.streets.map((q) => ({ pts: spline(q.ctrl), half: q.half })), ...ways.filter((w) => w.area)];
  const gone = new Set(edits.gone), at = { ...edits.at }, cut = new Set();
  const moved = new Set(Object.keys(at)), dormant = new Set(base.live.dormant ?? []);
  const B = base.live.boxes, ofBox = base.objects.ofBox, list = base.objects.list;
  const small = (o) => ['prop', 'lamp', 'bags', 'structure'].includes(o.kind) && o.x1 - o.x0 <= SMALL && o.z1 - o.z0 <= SMALL && o.boxes.length
    && !(o.kind === 'prop' && (o.lists.props ?? []).every((i) => SCATTER.has(base.live.props[i].t)));
  // where it would stand, clear of every road and of what stands (its own boxes and whatever has moved aside)
  const free = (o, cx, cz, rx, rz) => {
    for (const w of others) if (segDist(cx, cz, w.pts) < w.half + 0.5 + Math.hypot(rx, rz)) return false;
    if (base.live.roadDist(cx, cz) < ROAD_HALF + 0.5 + Math.max(rx, rz)) return false;
    if (base.live.heightAt(cx, cz) < 0.4) return false;
    for (const b of B) {
      if (dormant.has(b.id)) continue;
      const k = ofBox[b.id], q = k >= 0 ? list[k] : null;
      if (q === o || (q && (gone.has(q.uid) || moved.has(q.uid)))) continue;
      if (b.min[0] < cx + rx + 0.3 && b.max[0] > cx - rx - 0.3 && b.min[2] < cz + rz + 0.3 && b.max[2] > cz - rz - 0.3) return false;
    }
    return Math.abs(cx) < base.live.playBound - rx - 2 && Math.abs(cz) < base.live.playBound - rz - 2;
  };
  for (const o of list) {
    if (gone.has(o.uid) || !small(o)) continue;
    const a = at[o.uid] ?? (o.free ? { dx: 0, dz: 0, deg: 0 } : { dx: 0, dz: 0, turns: 0 }), deg = a.deg ?? (a.turns ?? 0) * 90, odd = Math.round(deg / 90) % 2;
    let rx = (odd ? o.z1 - o.z0 : o.x1 - o.x0) / 2, rz = (odd ? o.x1 - o.x0 : o.z1 - o.z0) / 2;
    if (deg % 90) rx = rz = Math.hypot(rx, rz);   // turned off the quarters: its reach every way
    const cx = (o.x0 + o.x1) / 2 + a.dx, cz = (o.z0 + o.z1) / 2 + a.dz;
    const deck = (q) => { const y = q.area.at(cx, cz, Math.hypot(rx, rz) + 0.2); return y !== null && y - (q.area.end(cx, cz) ? 4 : 0.6) < Math.max(...o.boxes.map((id) => B[id].max[1])); };   // (not what stands down under a high bridge; on a bank the earth comes up round it)
    const w = ways.find((q) => (q.area ? deck(q)
      : q.pts.some(([x, z]) => Math.abs(x - cx) < q.half + rx && Math.abs(z - cz) < q.half + rz)));
    if (!w) continue;
    // square off the line at its nearest point, its own side first
    let n = null, nd = Infinity;
    for (let i = 1; i < w.pts.length; i++) {
      const [ax, az] = w.pts[i - 1], dx = w.pts[i][0] - ax, dz = w.pts[i][1] - az, L = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((cx - ax) * dx + (cz - az) * dz) / L));
      const d = Math.hypot(ax + dx * t - cx, az + dz * t - cz);
      if (d < nd) { nd = d; const l = Math.sqrt(L), side = (cx - ax) * -dz + (cz - az) * dx >= 0 ? 1 : -1; n = [-dz / l * side, dx / l * side]; }
    }
    let to = null;
    const fence = !!(o.lists.fences ?? o.lists.posts);   // a fence: the road goes through, a gap where it crosses
    for (const sgn of fence ? [] : [1, -1]) {
      for (let d = 0.25; d <= PUSH && !to; d += 0.25) {
        const x = cx + n[0] * sgn * d, z = cz + n[1] * sgn * d;
        if (segDist(x, z, w.pts) >= w.half + 0.5 + Math.hypot(rx, rz) && free(o, x, z, rx, rz)) to = [Math.round((x - cx) * 4) / 4, Math.round((z - cz) * 4) / 4];
      }
      if (to) break;
    }
    if (to) { at[o.uid] = { ...a, dx: Math.round((a.dx + to[0]) * 4) / 4, dz: Math.round((a.dz + to[1]) * 4) / 4 }; moved.add(o.uid); }
    else { gone.add(o.uid); delete at[o.uid]; cut.add(o.uid); }
  }
  // pieces put down where it runs now: taken away (barbed wire may lie across a road, vehicles drive over an ammo crate, and a road may run down to a jetty)
  const added = edits.added.filter((a) => !a.piece || a.piece === 'wire' || a.piece === 'jetty' || !ways.some((w) => (w.area ? w.area.at(a.at.dx, a.at.dz, 0.5) !== null : a.piece !== 'ammo' && segDist(a.at.dx, a.at.dz, w.pts) < w.half + 0.5)));
  return { ...edits, at, added, gone: [...gone] };
}

// The town's paving: its own streets (town:i, the square's round patches among them) taken away (unpave) or taken
// over through points fitted to their line (adopt), and new streets laid (street:n, { ctrl, half }): paved lanes, not
// roads (bots don't route along them; a road through town is paved where it's in it anyway).
function streetOp(base, edits, op) {
  const ctrl = () => {
    if (!Array.isArray(op.ctrl) || op.ctrl.length < 2 || op.ctrl.length > 60) refuse('a street is 2 to 60 points');
    return op.ctrl.map((p) => [number(p?.[0], 'x'), number(p?.[1], 'z')]);
  };
  const mine = edits.streets.findIndex((q) => q.uid === op.uid), k = /^town:(\d+)$/.exec(op.uid ?? '')?.[1];
  const theirs = () => { if (k === undefined || Number(k) >= base.streetCount || edits.unpave.includes(Number(k))) refuse('no such street'); return Number(k); };
  const fresh = () => {
    if (!base.live.town) refuse('this map has no town for a street');
    if (edits.streets.length >= 60) refuse('60 new streets is all a map takes');
    return `street:${edits.streets.reduce((m, q) => Math.max(m, Number(q.uid.slice(7)) + 1), 0)}`;
  };
  if (op.do === 'add') return { ...edits, streets: [...edits.streets, { uid: fresh(), ctrl: ctrl(), half: op.half === undefined ? 2 : number(op.half, 'half its width', 1, 6), ...(op.base === undefined ? {} : { base: Number.isInteger(op.base) && op.base >= 0 && op.base < base.streetCount ? op.base : refuse('a street of the town’s that isn’t one') }) }] };
  if (op.do === 'set') { if (mine < 0) refuse('no such street'); return { ...edits, streets: edits.streets.map((q, i) => (i === mine ? { ...q, ctrl: ctrl() } : q)) }; }
  if (op.do === 'remove') return mine >= 0 ? { ...edits, streets: edits.streets.filter((_, i) => i !== mine) } : { ...edits, unpave: [...edits.unpave, theirs()] };
  if (op.do === 'adopt') {
    const i = theirs(), fit = streetFit(base, i);
    if (typeof fit === 'string') refuse(fit);
    const st = base.live.town.streets[i];
    return { ...edits, unpave: [...edits.unpave, i], streets: [...edits.streets, { uid: fresh(), ctrl: op.ctrl === undefined ? fit.map((p) => p.slice()) : ctrl(), half: st.half, base: i }] };
  }
  return refuse('no such operation');
}
export function streetFit(base, i) {
  const fits = FITS.get(base) ?? FITS.set(base, new Map()).get(base), key = `town:${i}`;
  if (!fits.has(key)) { const st = base.live.town.streets[i]; fits.set(key, st.pts.length < 2 ? 'a patch of the square’s paving: it can be taken away' : fitCtrl(st.pts)); }
  return fits.get(key);
}

// a map's own road's points to edit it by, fitted to its line (worked out once per base), or why it can't be edited
export function roadFit(base, i) {
  const fits = FITS.get(base) ?? FITS.set(base, new Map()).get(base);
  if (!fits.has(i)) {
    const r = base.live.roads[i];
    fits.set(i, r.path ? 'a bot path of the map’s own: take it away and draw it again'
      : r.from === 'gorge' ? 'the gorge’s tracks go with its bridges: they stay as they are (they can be taken away)'
        : r.spans.some(([a, b]) => base.live.heightAt(...r.pts[(a + b) >> 1]) >= 0.5) ? 'its bridge crosses dry ground, and a new road only bridges water: it stays as it is'
          : fitCtrl(r.pts));
  }
  return fits.get(i);
}

// control points for a line of road points: from a coarse Douglas-Peucker cut, the point the spline misses most is
// added until it keeps within 0.75 m of the line (at most 60)
function fitCtrl(pts) {
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const go = (a, b) => {
    let far = -1, fd = 3;
    const [ax, az] = pts[a], dx = pts[b][0] - ax, dz = pts[b][1] - az, L = Math.hypot(dx, dz) || 1;
    for (let i = a + 1; i < b; i++) { const d = Math.abs((pts[i][0] - ax) * dz - (pts[i][1] - az) * dx) / L; if (d > fd) { fd = d; far = i; } }
    if (far >= 0) { keep[far] = 1; go(a, far); go(far, b); }
  };
  go(0, pts.length - 1);
  const ctrl = () => pts.filter((_, i) => keep[i]).map(([x, z]) => [Math.round(x * 100) / 100, Math.round(z * 100) / 100]);
  for (let n = keep.reduce((m, k) => m + k, 0); n < 60; n++) {
    const line = spline(ctrl());
    let worst = -1, wd = 0.75;
    pts.forEach(([x, z], i) => { if (keep[i]) return; let d = Infinity; for (const q of line) d = Math.min(d, (q[0] - x) ** 2 + (q[1] - z) ** 2); if (d > wd * wd) { wd = Math.sqrt(d); worst = i; } });
    if (worst < 0) break;
    keep[worst] = 1;
  }
  let c = ctrl();
  while (c.length > 60) c = c.filter((_, i) => i % 2 === 0 || i === c.length - 1);
  return c;
}
// the town's streets: those taken away go (their points out of the road-distance index), new ones are laid along
// their spline, keeping clear of what stands and clearing trees, bushes and scatter as a road does
function paving(D, base, edits, away) {
  if (!D.town) return;
  D.town.streets.forEach((st, i) => { st[OWNER] = `town:${i}`; });
  if (!edits.unpave.length && !edits.streets.length) return;
  const { bury } = away, gone = new Set(edits.unpave.map((i) => D.town.streets[i]));
  if (gone.size) {
    const kept = new Set(D.town.streets.filter((st) => !gone.has(st)).flatMap((st) => st.pts.map((p) => p.join())));
    const lose = new Set([...gone].flatMap((st) => st.pts.map((p) => p.join())).filter((k) => !kept.has(k)));
    D.roadPts = D.roadPts.filter((p) => !lose.has(p.join()));
    D.town.streets = D.town.streets.filter((st) => !gone.has(st));
  }
  const standing = standingIn(D, base, edits, bury).filter((b) => b.kind !== KIND.BRIDGE);
  const town = D.town, at = ground(D).at;
  const hits = (x, z, h) => (b) => b.min[0] < x + h && b.max[0] > x - h && b.min[2] < z + h && b.max[2] > z - h && b.max[1] > at(x, z) + 0.2;
  for (const s of edits.streets) {
    const name = `new street ${s.uid.slice(7)}`, pts = spline(s.ctrl), h = s.half;
    if (pts.some(([x, z]) => Math.hypot(x - town.x, z - town.z) > town.r + 6)) refuse(`${name}: it leaves the town (a road goes further)`);
    if (D.town.streets.length >= 100) refuse('100 streets is all a town takes');
    // a town street taken over: what its old line already ran past isn't in its way
    const passed = new Set(s.base === undefined ? [] : base.live.town.streets[s.base].pts.flatMap(([x, z]) => standing.filter(hits(x, z, h + 1.5))));
    for (const [x, z] of pts) { const hit = standing.find((b) => !passed.has(b) && hits(x, z, h)(b)); if (hit) refuse(`${name}: ${blocker(D, hit, base.objects)} in the way`); }
    const near = (ex, ez) => pts.some(([x, z]) => Math.abs(ex - x) < h + 1 && Math.abs(ez - z) < h + 1);
    const clear = (k, list, idOf) => list.forEach((e, i) => { if (!away.drop[k].has(i) && near(e.x, e.z)) { away.drop[k].add(i); const id = idOf(e); if (id >= 0) bury.add(id); } });
    clear('trees', D.trees, (t) => t.boxId);
    clear('bushes', D.bushes, () => -1);
    D.props.forEach((p, i) => { if (p.support < 0 && SCATTER.has(p.t) && !away.drop.props.has(i) && near(p.x, p.z)) { away.drop.props.add(i); if (p.boxId >= 0) bury.add(p.boxId); } });
    const st = { pts: pts.map(([x, z]) => [Math.round(x * 100) / 100, Math.round(z * 100) / 100]), half: h };
    st[OWNER] = s.uid;
    D.town.streets.push(st);
    D.roadPts.push(...st.pts.map((p) => p.slice()));
  }
}

// moved houses, and the catalogue's put down: their parts appended after everything the base has, ids and all
function houses(D, base, edits, away) {
  const moves = [];
  for (const [uid, at] of Object.entries(edits.at)) {
    const o = base.objects.byUid.get(uid), L = o.lists;
    if (o.kind !== 'house') continue;
    moves.push({ uid, label: o.label, o: o.shape, at, boxes: o.boxes, buildings: L.buildings, doors: L.doors ?? [], props: L.props ?? [], lamps: L.lamps ?? [] });
  }
  for (const a of edits.added) {
    if (a.mark || a.piece) continue;   // (a landmark: placeMarks, after; a piece: placePieces, last)
    const part = a.house ? catalogueHouse(a.house, a.seed, D.biome) : baseHouse(base, a.copy), b0 = D.boxes.length, h0 = D.buildings.length, n = { doors: D.doors.length, props: D.props.length, lamps: D.lamps.length };
    const R = mapRefs({ ...EMPTY, boxes: part.boxes, buildings: part.buildings, doors: part.doors, props: part.props, lamps: part.lamps }, (id) => id + b0, (id) => id + h0);
    for (const b of R.boxes) { b[OWNER] = a.uid; D.boxes.push(b); }
    D.buildings.push(...R.buildings);
    R.doors.forEach((d, i) => { if (a.house) d.col = (a.seed + i) % 6; D.doors.push(d); });   // (its doors' colours its own, not its place in the list's; a copy's, its original's)
    for (const p of R.props) { p[OWNER] = a.uid; D.props.push(p); }
    D.lamps.push(...R.lamps);
    const span = (k, m) => Array.from({ length: m }, (_, i) => n[k] + i);
    moves.push({ uid: a.uid, label: a.house ? CATALOGUE[a.house].name : part.name, o: a.house ? shapeOf(part.buildings, part.boxes) : part.shape, at: a.at, boxes: R.boxes.map((b) => b.id), buildings: R.buildings.map((b) => b.id),
      doors: span('doors', R.doors.length), props: span('props', R.props.length), lamps: span('lamps', R.lamps.length) });
  }
  D.doors.forEach((d, i) => { d.id = i; });
  placeHouses(D, moves, { away, live: base.live, spawns: edits.spawns, refuse, isHouseBox: (id) => id >= base.boxCount || base.objects.list[base.objects.ofBox[id]]?.kind === 'house' });
  const things = Object.entries(edits.at).map(([uid, at]) => ({ o: base.objects.byUid.get(uid), at })).filter(({ o }) => o.kind !== 'house');
  moveThings(D, things, { away, live: liveRoads(D, base), refuse, H0: D.heights.slice(), hung: edits.ver >= 2 });
}
// One of the map's own houses as a part to copy (edits.added's copy): its boxes, building(s), doors, props and lamps as
// the base has them, ids from 0, with every box they refer to (a sill, a lintel); its floor and doors look as the
// original's (what their places in the lists gave it). A house turned off the grid (a frame of its own) isn't copied.
const copies = new WeakMap();
export function baseHouse(base, uid) {
  let made = copies.get(base);
  if (!made) copies.set(base, (made = new Map()));
  if (made.has(uid)) return made.get(uid);
  const o = base.objects.byUid.get(uid);
  if (o?.kind !== 'house') refuse('only a house can be copied');
  const D = decodeMap(base.bytes), L = o.lists, pick = (k) => (L[k] ?? []).map((i) => D[k][i]);
  const buildings = pick('buildings'), doors = pick('doors'), props = pick('props'), lamps = pick('lamps');
  if (buildings.some((b) => b.fr !== undefined)) refuse('a house turned off the grid can’t be copied yet');
  const ids = new Set(o.boxes);
  for (let grown = true; grown;) {   // every box anything of it refers to, and what those refer to
    const n = ids.size;
    mapRefs({ ...EMPTY, boxes: [...ids].map((id) => D.boxes[id]), buildings, doors, props, lamps }, (id) => { ids.add(id); return id; }, (id) => id);
    grown = ids.size > n;
  }
  const boxes = [...ids].sort((a, b) => a - b).map((id) => D.boxes[id]), bid = new Map(boxes.map((b, i) => [b.id, i])), hid = new Map(buildings.map((b, i) => [b.id, i]));
  const part = mapRefs({ ...EMPTY, boxes, buildings: buildings.map((b) => ({ ...b, tiles: b.tiles ?? (!b.barn && (b.id * 7919 % 3) === 0) })), doors: doors.map((d) => ({ ...d, col: d.col ?? d.id })), props, lamps }, (id) => bid.get(id), (id) => hid.get(id));
  const out = { name: o.label, shape: o.shape, boxes: part.boxes, buildings: part.buildings, doors: part.doors, props: part.props, lamps: part.lamps };
  made.set(uid, out);
  return out;
}
const EMPTY = Object.freeze({ trees: [], fences: [], posts: [], ammo: [], flags: [], towers: [], bagWalls: [], bridges: [], roads: [], jetties: [], dormant: [], vehOnly: [], powerSpans: [] });

// Bots route to the road node named for the flag (server/routes.js). A flag that moved, or is new, takes that name
// to the nearest point of a road to drive on, which is split there as the generator splits one at a junction; the
// node it left stays a junction. The roads' points don't change, so nothing is drawn any differently.
function relink(D, base, edits, flags) {
  const keep = new Map(), seeking = [], named = new Set(D.roads.filter((r) => !r.track && !r.infantry && !r.path).flatMap((r) => [r.from, r.to]));
  edits.flags.forEach((f, i) => {
    const o = f.from >= 0 ? base.at.flag[f.from] : null;
    // (a flag keeps its node if it's near where it was, and a road still ends there)
    if (o && d2(f.x, f.z, o.x, o.z) <= NEAR_NODE * NEAR_NODE && named.has(LETTERS[f.from])) keep.set(LETTERS[f.from], LETTERS[i]);
    else seeking.push(i);
  });
  if (seeking.length || keep.size !== base.at.flag.length || [...keep].some(([a, b]) => a !== b)) {
    const used = new Set(D.roads.flatMap((r) => [r.from, r.to]));
    let n = 0;
    const left = new Map();
    const rename = (name) => {
      if (!LETTERS.includes(name) || name.length !== 1) return name;
      if (keep.has(name)) return keep.get(name);
      if (!left.has(name)) {
        while (used.has(`~X${n}`)) n++;
        used.add(`~X${n}`);
        left.set(name, `~X${n}`);
      }
      return left.get(name);
    };
    for (const r of D.roads) { r.from = rename(r.from); r.to = rename(r.to); }
  }
  for (const i of seeking) {
    const f = flags[i];
    let best = null, bestD = Infinity;
    for (const r of D.roads) {
      if (r.track || r.infantry) continue;
      for (let k = 0; k < r.pts.length; k++) {
        const d = d2(r.pts[k][0], r.pts[k][1], f.x, f.z);
        if (d >= bestD) continue;
        if (k === 0 || k === r.pts.length - 1) {
          const end = k ? r.to : r.from;
          if (end.length === 1 && LETTERS.includes(end)) continue;   // another flag's
        } else if (r.spans.some(([a, b]) => k >= a && k <= b)) continue;
        best = { r, k }; bestD = d;
      }
    }
    if (!best) refuse(`flag ${LETTERS[i]}: no road for bots to reach it by`);
    const { r, k } = best, letter = LETTERS[i];
    f.approach = r.pts[k].slice();
    if (k === 0 || k === r.pts.length - 1) {
      const node = k ? r.to : r.from;
      for (const q of D.roads) { if (q.from === node) q.from = letter; if (q.to === node) q.to = letter; }
      continue;
    }
    const head = { ...r, to: letter, pts: r.pts.slice(0, k + 1), spans: [], bridges: [] };
    const tail = { ...r, from: letter, pts: r.pts.slice(k), spans: [], bridges: [] };
    r.spans.forEach(([a, b], j) => {
      if (b < k) { head.spans.push([a, b]); head.bridges.push(r.bridges[j]); } else { tail.spans.push([a - k, b - k]); tail.bridges.push(r.bridges[j]); }
    });
    D.roads.splice(D.roads.indexOf(r), 1, head, tail);
  }
}

// Edits read back from a project file, which is a file like any other: only what applyOp could have made.
export function readEdits(base, v) {
  const list = (k, lo, hi, item) => (Array.isArray(v?.[k]) && v[k].length >= lo && v[k].length <= hi ? v[k].map(item) : refuse(`${k}: not a list of ${lo} to ${hi}`));
  const at = (p) => ({ x: number(p?.x, 'x'), z: number(p?.z, 'z') });
  const source = (kind) => {
    const seen = new Set();
    return (from) => {
      if (from === -1 || (kind === 'spawn' && Number.isInteger(from) && from >= base.ownSpawns && from >= base.at.spawn.length)) return -1;   // (one the server placed itself once, and places no more)
      if (!Number.isInteger(from) || from < 0 || from >= base.at[kind].length || seen.has(from)) refuse(`${WHAT[kind]}: not one of the base’s`);
      seen.add(from);
      return from;
    };
  };
  const flagFrom = source('flag'), spawnFrom = source('spawn');
  const gone = new Set(), named = new Set();
  const edits = {
    paint: list('paint', 0, 3000, (s) => {
      const op = s?.kind === 'put' ? { do: 'put', kind: 'paint', what: s.what, x: s.x, z: s.z, turns: s.turns } : s?.kind === 'scatter' ? { do: 'scatter', kind: 'paint', what: s.what, pts: s.pts, r: s.r, density: s.density } : s?.kind === 'erase' ? { do: 'erase', kind: 'paint', what: s.what, pts: s.pts, r: s.r } : null;
      if (!op) refuse('paint: not a stroke of paint');
      const got = applyOp(base, { ...base.edits, paint: [] }, op).paint[0];
      if (s.seed !== undefined) { if (!Number.isInteger(s.seed) || s.seed < 0 || s.seed > 0xffffffff) refuse('paint: a seed that isn’t one'); got.seed = s.seed; }
      return got;
    }),
    strokes: list('strokes', 0, STROKES, (s) => applyOp(base, { ...base.edits, strokes: [] }, { do: 'stroke', kind: 'ground', ...s }).strokes[0]),
    roads: list('roads', 0, 100, (r) => {
      if (!/^road:\d{1,6}$/.test(r?.uid) || named.has(r.uid)) refuse('roads: a new road that isn’t one');
      named.add(r.uid);
      return { ...applyOp(base, { ...base.edits, roads: [] }, { do: 'add', kind: 'road', ctrl: r.ctrl, path: r.path, infantry: r.infantry, track: r.track, base: r.base }).roads[0], uid: r.uid };
    }),
    streets: v?.streets === undefined ? [] : list('streets', 0, 60, (q) => {
      if (!/^street:\d{1,6}$/.test(q?.uid) || named.has(q.uid)) refuse('streets: a new street that isn’t one');
      named.add(q.uid);
      return { ...streetOp(base, { ...base.edits, streets: [] }, { do: 'add', kind: 'road', street: true, ctrl: q.ctrl, half: q.half, base: q.base }).streets[0], uid: q.uid };
    }),
    unpave: v?.unpave === undefined ? [] : list('unpave', 0, 100, (i) => { if (!Number.isInteger(i) || i < 0 || i >= base.streetCount || named.has(`unpave${i}`)) refuse('unpave: not a street of the town’s, or twice'); named.add(`unpave${i}`); return i; }),
    cut: list('cut', 0, 1000, (i) => { if (!Number.isInteger(i) || i < 0 || i >= base.roadCount || named.has(`cut${i}`)) refuse('cut: not a road of the base’s, or twice'); named.add(`cut${i}`); return i; }),
    at: (() => {
      if (!v?.at || typeof v.at !== 'object' || Array.isArray(v.at)) refuse('at: not a table');
      const out = {};
      for (const [uid, p] of Object.entries(v.at)) {
        const kind = base.objects.byUid.get(uid)?.kind;
        if (kind !== 'house' && !MOVES[kind]) refuse('at: not something of the base’s that moves');
        const o = base.objects.byUid.get(uid);
        out[uid] = kind === 'house' ? pose(p?.dx, p?.dz, degOf(p)) : poseOf(kind, p?.dx, p?.dz, p?.turns, o.free ? p?.deg ?? (p?.turns ?? 0) * 90 : undefined);
      }
      return out;
    })(),
    ver: Number.isInteger(v?.ver) && v.ver >= 1 && v.ver <= VER ? v.ver : 1,
    wide: Object.fromEntries(Object.entries(v?.wide ?? {}).map(([uid, w]) => {
      const k = /^base:(\d+)$/.exec(uid)?.[1], cut = new Set(v?.cut);
      if (k === undefined ? !v?.roads?.some((r) => r?.uid === uid && !r.path) : !base.live.roads[Number(k)]?.bridges.length || cut.has(Number(k))) refuse('wide: not a road with bridges');
      return [uid, number(w, 'bridge width', ...BRIDGE_WIDTH)];
    })),
    looks: Object.fromEntries(Object.entries(v?.looks ?? {}).map(([uid, k]) => (barrelOf(base, uid) ? [uid, readLook(k)] : refuse('looks: not a barrel of the base’s')))),
    added: list('added', 0, ADDED, (a) => {
      if (a?.piece !== undefined) {
        if (!Object.hasOwn(PIECES, a.piece) || !/^added:\d{1,6}$/.test(a.uid) || named.has(a.uid)) refuse('added: not a piece the editor puts down');
        named.add(a.uid);
        return { uid: a.uid, piece: a.piece, at: piecePose(a.at?.dx, a.at?.dz, a.at?.deg), ...pieceLen(a.piece, a.len) };
      }
      const house = Object.hasOwn(CATALOGUE, a?.house), mark = Object.hasOwn(MARKS, a?.mark), copy = typeof a?.copy === 'string' && base.objects.byUid.get(a.copy)?.kind === 'house';
      if (!/^added:\d{1,6}$/.test(a?.uid) || named.has(a.uid) || house + mark + copy !== 1 || (!copy && (!Number.isInteger(a.seed) || a.seed < 0 || a.seed > 0xffffffff))) refuse('added: not a house or landmark from the catalogue, nor a copy of a house');
      named.add(a.uid);
      if (copy) return { uid: a.uid, copy: a.copy, at: pose(a.at?.dx, a.at?.dz, degOf(a.at)) };
      return mark ? { uid: a.uid, mark: a.mark, seed: a.seed, at: markPose(a.at?.dx, a.at?.dz, degOf(a.at)) } : { uid: a.uid, house: a.house, seed: a.seed, at: pose(a.at?.dx, a.at?.dz, degOf(a.at)) };
    }),
    gone: list('gone', 0, 1e6, (uid) => {
      if (typeof uid !== 'string' || !base.objects.byUid.has(uid) || gone.has(uid)) refuse('gone: not an object of the base’s, or twice');
      gone.add(uid);
      return uid;
    }),
    flags: list('flags', 1, LIMITS.flags, (f) => {
      if (typeof f?.title !== 'string' || !TITLE.test(f.title) || typeof f.level !== 'boolean') refuse('flags: a title or pad that isn’t one');
      return { from: flagFrom(f.from), ...at(f), title: f.title, level: f.level, ...readBare(f.bare) };
    }),
    hqs: list('hqs', 2, 2, (h) => ({ ...at(h), ...readBare(h?.bare) })),
    spawns: list('spawns', 0, LIMITS.vehicles, (s) => {
      if (!Object.values(VT).includes(s?.type) || (s.team !== 0 && s.team !== 1) || typeof s.field !== 'boolean') refuse('spawns: a vehicle that isn’t one');
      return { from: spawnFrom(s.from), type: s.type, team: s.team, ...at(s), yaw: number(s.yaw, 'yaw', -50, 50), field: s.field };
    }),
  };
  // a project saved before the editor showed the newer vehicles: they stand where the server put them
  if (!edits.spawns.some((sp) => NEWER.has(sp.type) || sp.from >= base.ownSpawns)) edits.spawns.push(...base.at.spawn.slice(base.ownSpawns).map((sp) => ({ ...sp })));
  if (v?.respawn !== undefined) edits.respawn = readRespawn(v.respawn);   // (set in the editor; else the base's)
  if (v?.tickets !== undefined) edits.tickets = readRule(v.tickets, 'tickets');
  if (v?.bots !== undefined) edits.bots = readRule(v.bots, 'bots');
  if (v?.strike !== undefined) edits.strike = readStrike(v.strike);
  if (v?.airdrop !== undefined) edits.airdrop = readAirdrop(v.airdrop, base.live.playBound);
  // the cabins are their lines': exactly the base's
  const cabins = (all) => JSON.stringify(all.filter((s) => s.type === VT.GONDOLA));
  if (cabins(edits.spawns) !== cabins(base.at.spawn)) refuse('spawns: the cable cars’ cabins aren’t the base’s');
  return edits;
}
