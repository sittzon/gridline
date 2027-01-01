// Houses moved, turned and placed: a rigid move to any angle about its pivot, then a shift - the house keeps the
// boxes and metadata it was built with and is given a frame (shared/frames.js) - onto ground levelled under it and
// blended back over RING metres; trees and scatter under it make way, the rest round it follows the ground. A new
// house is one the unchanged generator built alone on an empty level, lifted out.
import { ROAD_HALF } from '../../shared/map.js';
import { generateMap } from '../../shared/mapgen.js';
import { mapRefs } from './refs.js';
import { ground } from './brush.js';
import { boxTo, buildingTo, doorTo, propTo, lampTo } from '../../shared/placed.js';
import { frameAbout, worldBounds, toWorldX, toWorldZ, toLocalX, toLocalZ } from '../../shared/frames.js';

export const RING = 6;
// Set down on a slope the ground is cut and filled just as far as it takes: up to STEEP metres across it, the banks round it reaching out
// further the higher they are (`deep`, edits.ver 4; before, nothing over 4 m)
const STEEP = 12, bankOf = (rise) => RING + Math.max(0, rise - 4) * 1.2;
const SCATTER = new Set(['fern', 'log', 'stump', 'rock_a', 'rock_b', 'rock_c']);
export const CATALOGUE = {
  cottage: { name: 'Cottage', w: 8, d: 8, storeys: 1, cond: 0 },
  townhouse: { name: 'Town house', w: 10, d: 8, storeys: 2, cond: 0 },
  tenement: { name: 'Three storeys', w: 12, d: 8, storeys: 3, cond: 0 },
  ell: { name: 'House with annex', w: 10, d: 8, storeys: 1, cond: 1, annex: { side: 's', ox: 0, w: 6, d: 4 } },
  shop: { name: 'Shop', w: 10, d: 8, storeys: 2, cond: 0, shop: true, doorWall: 1 },
  hall: { name: 'Hall', w: 12, d: 10, storeys: 1, cond: 1, hall: true, noPartition: true, chimney: false, roof: 'gable' },
  barn: { name: 'Barn', w: 14, d: 10, storeys: 2, cond: 0, barn: true, noPartition: true, chimney: false, roof: 'gable', ridge: 'x', doorWall: 2, tint: [0.5, 0.2, 0.15] },
  row: { name: 'Row of houses', w: 16, d: 10.3, sort: 'row' },
  inn: { name: 'Inn', w: 14, d: 10, sort: 'inn' },
  works: { name: 'Workshop', w: 12, d: 10, sort: 'works' },
  ruin: { name: 'Ruin', w: 8, d: 10, storeys: 2, cond: 2 },
};
const FURNITURE = new Set(['bed', 'wardrobe', 'shelf', 'dresser', 'stove', 'sofa', 'armchair', 'workbench', 'crate', 'sacks', 'table', 'chair', 'rug', 'picture', 'rubble']);

// one house of a kind, built where the workshop level puts it, ids from 0
const built = new Map();
export function catalogueHouse(kind, seed, biome) {
  const key = `${kind}:${seed}:${biome}`;
  if (built.has(key)) return built.get(key);
  const { name, ...plan } = CATALOGUE[kind];
  const flag = (n, x, z) => ({ name: n, x, z, title: '', approach: null, inner: 29, outer: 42 });
  const D = generateMap({
    key: 'workshop', name: 'Workshop', seed, biome, size: 400, hqs: [{ x: -150, z: 0 }, { x: 150, z: 0 }],
    flags: [flag('A', -90, -90), flag('B', 90, 90)], town: 'B', roads: [], junctions: {}, roadClearance: 0, towers: null,
    river: { x: 0, wave: 0, ripple: 0, fords: [] }, cover: [], landmarks: [],
    buildings: [{ ...plan, flag: 'A', x: -100, z: -82 }],   // the first built, so building 0 (and its annex 1)
  });
  const mine = new Set(D.buildings.filter((b, i) => i === 0 || (b.look?.annex && i === 1) || b.row === 0).map((b) => b.id));
  const boxes = D.boxes.filter((b) => mine.has(b.building)), bid = new Map(boxes.map((b, i) => [b.id, i]));
  const inside = (p) => D.buildings.some((b) => mine.has(b.id) && p.x > b.x0 && p.x < b.x1 && p.z > b.z0 && p.z < b.z1);
  const props = D.props.filter((p) => (p.support >= 0 && bid.has(p.support)) || (FURNITURE.has(p.t) && inside(p)));
  const ref = (id) => { if (!bid.has(id)) throw new Error(`catalogue ${kind}: a part refers outside the house (${id})`); return bid.get(id); };
  for (const p of props) if (p.boxId >= 0 && !bid.has(p.boxId)) { bid.set(p.boxId, boxes.length); boxes.push(D.boxes[p.boxId]); }
  const part = mapRefs({ boxes, buildings: D.buildings.filter((b) => mine.has(b.id)), doors: D.doors.filter((d) => mine.has(d.building)), props, lamps: D.lamps.filter((l) => l.boxId >= 0 && bid.has(l.boxId)),
    trees: [], fences: [], posts: [], ammo: [], flags: [], towers: [], bagWalls: [], bridges: [], roads: [], jetties: [], dormant: [], vehOnly: [], powerSpans: [] }, ref, (id) => id);
  const out = { name, boxes: part.boxes, buildings: part.buildings, doors: part.doors, props: part.props, lamps: part.lamps };
  built.set(key, out);
  return out;
}

const union = (rs) => rs.reduce((a, r) => [Math.min(a[0], r[0]), Math.min(a[1], r[1]), Math.max(a[2], r[2]), Math.max(a[3], r[3])]);
export const grow = (r, m) => [r[0] - m, r[1] - m, r[2] + m, r[3] + m];
export const meets = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
const within = (r, x, z) => x >= r[0] && x <= r[2] && z >= r[1] && z <= r[3];
const boxRect = (b) => [b.min[0], b.min[2], b.max[0], b.max[2]];
// a house's pose: { dx, dz, deg } (whole degrees of yaw; a quarter turn is 90, as shared/placed.js's turns), as a frame
export const degOf = (at) => at?.deg ?? (at?.turns ?? 0) * 90;
const motionOf = (o, at) => frameAbout(degOf(at) * Math.PI / 180, o.px, o.pz, at?.dx ?? 0, at?.dz ?? 0);   // (how it's been turned and moved from home)
export function frameOf(o, at) {
  const M = motionOf(o, at), F = o.fr;
  if (!F) return M;
  const yaw = M.yaw + F.yaw;   // (its own frame, carried)
  return { ox: toWorldX(M, F.ox, F.oz), oz: toWorldZ(M, F.ox, F.oz), c: M.c * F.c - M.s * F.s, s: M.s * F.c + M.c * F.s, yaw: Math.atan2(Math.sin(yaw), Math.cos(yaw)) };
}

// a footprint (a rect in the house's own coordinates) where its frame puts it: corners, world bounds, and points
const corners = (f, r) => [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]].map(([x, z]) => [toWorldX(f, x, z), toWorldZ(f, x, z)]);
export const clearing = (o, at, m) => corners(frameOf(o, at), grow(o.bounds, m));   // (all of it, trim and steps too, and m round it)
export const footprints = (o, at) => { const f = frameOf(o, at); return o.rects.map((r) => corners(f, r)); };   // (each wing's, as it stands)
const cornersOf = (r) => [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]];
function boundsOf(pts) { const xs = pts.map((p) => p[0]), zs = pts.map((p) => p[1]); return [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)]; }
const gap = (f, r, x, z) => { const lx = toLocalX(f, x, z), lz = toLocalZ(f, x, z); return Math.max(r[0] - lx, 0, lx - r[2], r[1] - lz, lz - r[3]); };   // how far outside (along its axes)
// do two convex quads (world corners) overlap? separating axes, the edges of both
export function quadsMeet(A, B) {
  for (const Q of [A, B]) for (let i = 0; i < 4; i++) {
    const [ax, az] = Q[i], [bx, bz] = Q[(i + 1) % 4], nx = az - bz, nz = bx - ax;
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (const [x, z] of A) { const d = x * nx + z * nz; a0 = Math.min(a0, d); a1 = Math.max(a1, d); }
    for (const [x, z] of B) { const d = x * nx + z * nz; b0 = Math.min(b0, d); b1 = Math.max(b1, d); }
    if (a1 <= b0 || b1 <= a0) return false;
  }
  return true;
}

// where a house is, as an object: its wings, the box round all of it, and the whole-metre pivot it turns about
// (one the generator turned to face its street has a frame of its own already, `frame`: its outline is in that frame's coordinates, `fr`)
export function shapeOf(buildings, boxes, frame = null) {
  const own = (b) => (b.lmin ? [b.lmin[0], b.lmin[2], b.lmax[0], b.lmax[2]] : boundsOf(cornersOf(boxRect(b)).map(([x, z]) => [toLocalX(frame, x, z), toLocalZ(frame, x, z)])));
  const rects = buildings.map((b) => [b.x0, b.z0, b.x1, b.z1]), r = union(rects), mx = (r[0] + r[2]) / 2, mz = (r[1] + r[3]) / 2;
  return { rects, bounds: union(boxes.map(frame ? own : boxRect)), y0: buildings[0].y0, top: Math.max(...boxes.map((b) => b.max[1])),
    px: Math.round(frame ? toWorldX(frame, mx, mz) : mx), pz: Math.round(frame ? toWorldZ(frame, mx, mz) : mz), ...(frame && { fr: frame }) };
}
// where it lies at home, as a rect turned about its pivot by so many degrees (the page draws its outline so)
export function homeOf(o) {
  if (!o.fr) return { home: o.bounds, deg0: 0 };
  const back = frameAbout(-o.fr.yaw, o.px, o.pz, 0, 0), at = (x, z) => { const X = toWorldX(o.fr, x, z), Z = toWorldZ(o.fr, x, z); return [toWorldX(back, X, Z), toWorldZ(back, X, Z)]; };
  return { home: [...at(o.bounds[0], o.bounds[1]), ...at(o.bounds[2], o.bounds[3])], deg0: o.fr.yaw * 180 / Math.PI };
}

function samples(r, fn, step = 1) {
  for (let x = r[0]; ; x = Math.min(r[2], x + step)) {
    for (let z = r[1]; ; z = Math.min(r[3], z + step)) { fn(x, z); if (z >= r[3]) break; }
    if (x >= r[2]) break;
  }
}

// D: the map being compiled (base ids, before lists are filtered). moves: [{ uid, o (shape), boxes, buildings, doors,
// props, lamps: base indices or the added part's }, at]. away: the take-away (bury, drop). live: the base's live map
// (roads and streets don't move). Mutates D; refuse(why) for what can't be. deep (edits.ver 4): { aside: what's been moved elsewhere (its
// boxes, and its places in the lists), no longer where the base has it; smalls: the small things that don't hold the ground but follow it,
// named(b): what a box is }; a move with `old` was made before that and is levelled as it was then
export function placeHouses(D, moves, { away, live, spawns, refuse, isHouseBox, deep = null }) {
  if (!moves.length) return;
  const { bury, drop } = away;
  const H0 = D.heights.slice(), G0 = ground(D, H0), G1 = ground(D, D.heights);
  const placed = moves.map((m) => {
    const f = frameOf(m.o, m.at);
    // core: how far out from its walls the ground is level, so that no triangle of it under the house has a corner on the slope (a cell; turned,
    // the cells lie aslant to its walls and it takes up to a cell's diagonal)
    return { ...m, f, m: m.o.fr ? motionOf(m.o, m.at) : f, bounds: boundsOf(corners(f, m.o.bounds)), core: D.cell * (deep && !m.old ? Math.abs(f.c) + Math.abs(f.s) : 1) };
  });
  // the grid vertices under a footprint (within a cell of it, as G.verts takes a rect), and its sample points
  const vertsOf = (G, { f, core }, r, fn) => G.verts(boundsOf(corners(f, grow(r, core))), (k, x, z) => { if (gap(f, r, x, z) < core) fn(k, x, z); });
  const samplesOf = (f, r, fn) => samples(r, (x, z) => fn(toWorldX(f, x, z), toWorldZ(f, x, z)));
  const moving = new Set(placed.flatMap((p) => p.boxes));
  const treeBox = new Set(D.trees.map((t) => t.boxId)), dormant = new Set(D.dormant);
  const scatterBox = new Set([...treeBox, ...D.props.filter((p) => p.support < 0 && SCATTER.has(p.t) && p.boxId >= 0).map((p) => p.boxId)]);
  const every = D.boxes.filter((b) => !scatterBox.has(b.id) && !dormant.has(b.id) && !bury.has(b.id) && !moving.has(b.id)), standing = deep ? every.filter((b) => !deep.aside.boxes.has(b.id)) : every;
  const soft = new Set((deep?.smalls ?? []).flatMap((o) => o.boxes)), firm = deep ? standing.filter((b) => !soft.has(b.id)) : standing;

  // may it stand there?
  for (const p of placed) {
    const clearQ = corners(p.f, grow(p.o.bounds, 0.4)), clear = boundsOf(clearQ), what = p.label.toLowerCase();
    if (p.bounds.some((v) => Math.abs(v) > D.playBound - 2)) refuse(`${what}: outside the battlefield`);
    const own = corners(p.f, p.o.bounds);
    for (const q of placed) if (q !== p && q.o.rects.some((r) => quadsMeet(corners(q.f, grow(r, 0.4)), own))) refuse(`${what}: another building is there`);
    const hit = standing.find((b) => meets(boxRect(b), clear) && quadsMeet(cornersOf(boxRect(b)), clearQ) && b.max[1] > G0.at((b.min[0] + b.max[0]) / 2, (b.min[2] + b.max[2]) / 2) + 0.05);
    if (hit) refuse(`${what}: ${isHouseBox(hit.id) ? 'another building stands there' : deep ? `${deep.named(hit)} in the way` : 'something stands there'}`);
    if (spawns.some((v) => v.type !== 3 && gap(p.f, p.o.bounds, v.x, v.z) < 3.9)) refuse(`${what}: a vehicle is parked there`);
    let lo = Infinity, hi = -Infinity, road = false, field = false;
    for (const w of p.o.rects) samplesOf(p.f, w, (x, z) => {
      const h = G0.at(x, z);
      lo = Math.min(lo, h); hi = Math.max(hi, h);
      road ||= live.roadDist(x, z) < ROAD_HALF + 0.2 || live.pavedDist(x, z) < 0;
      field ||= D.plots.some((q) => { const a = x - q.x, b = z - q.z; return Math.abs(a * q.ux + b * q.uz) < q.hx && Math.abs(b * q.ux - a * q.uz) < q.hz; });
    });
    if (road) refuse(`${what}: on a road`);
    if (field) refuse(`${what}: in a field`);
    if (lo < 0.5) refuse(`${what}: in the water`);
    if (hi - lo > (deep ? STEEP : 4)) refuse(`${what}: too steep`);
    p.ring = deep ? bankOf(hi - lo) : RING;
  }

  // the ground: level under each, blended out over RING, but never under what else stands there. Each one's height
  // comes from the base ground alone, so moving one never lifts another.
  for (const p of placed) {
    const area = grow(p.bounds, p.ring + p.core), pinned = new Set(), banks = p.ring > RING;
    for (const b of p.old ? every : firm) if (meets(boxRect(b), area)) G0.verts(boxRect(b), (k) => pinned.add(k));
    // (another house's as far out as its triangles go, an old one's too: this one's bank mustn't tip it)
    for (const q of placed) if (q !== p) { const wide = deep && !p.old ? { f: q.f, core: D.cell * (Math.abs(q.f.c) + Math.abs(q.f.s)) } : q; for (const r of q.o.rects) vertsOf(G0, wide, r, (k) => pinned.add(k)); }
    let sum = 0, n = 0, all = 0, na = 0;
    for (const r of p.o.rects) vertsOf(G0, p, r, (k) => { all += H0[k]; na++; if (pinned.has(k)) { sum += H0[k]; n++; } });
    p.y = n ? sum / n : all / na;   // beside something standing: at its level
    p.dy = p.y - p.o.y0;
    G0.verts(area, (k, x, z) => {
      if (pinned.has(k)) return;
      let d = Infinity;
      for (const r of p.o.rects) d = Math.min(d, gap(p.f, r, x, z));
      if (d >= p.core + p.ring) return;
      const t = Math.min(1, Math.max(0, (d - p.core) / p.ring));
      let w = 1 - t * t * (3 - 2 * t);
      if (banks && d > p.core) { const r = (live.roadDist(x, z) - ROAD_HALF - 0.5) / 3; w *= Math.min(1, Math.max(0, r)); }   // (a high bank stops at a road)
      D.heights[k] += (p.y - D.heights[k]) * w;
    });
  }

  // scatter under one makes way; round it, it follows the ground
  const near = placed.map((p) => grow(p.bounds, p.ring + D.cell * 2));
  const lift = new Map();
  const settle = (k, e, ids) => {
    if (placed.some((p) => gap(p.f, p.o.bounds, e.x, e.z) <= 0.8)) { drop[k].add(e.i); for (const id of ids) bury.add(id); return; }
    if (!near.some((r) => within(r, e.x, e.z))) return;
    const dy = G1.at(e.x, e.z) - G0.at(e.x, e.z);
    if (!dy) return;
    e.y += dy;
    for (const id of ids) if (!lift.has(id)) { lift.set(id, dy); D.boxes[id].min[1] += dy; D.boxes[id].max[1] += dy; }
  };
  const off = (k, i) => deep?.aside[k].has(i);   // (moved elsewhere: moveThings sets it down there)
  D.trees.forEach((t, i) => { if (!drop.trees.has(i) && !off('trees', i)) settle('trees', Object.assign(t, { i }), [t.boxId]); delete t.i; });
  D.bushes.forEach((b, i) => { if (!drop.bushes.has(i) && !off('bushes', i)) settle('bushes', Object.assign(b, { i }), []); delete b.i; });
  D.props.forEach((p, i) => { if (!drop.props.has(i) && !off('props', i) && p.support < 0 && SCATTER.has(p.t)) settle('props', Object.assign(p, { i }), p.boxId >= 0 ? [p.boxId] : []); delete p.i; });
  // and so do the small things round it: a lamp, a pole, a crate goes up or down with the ground under it
  const levelled = near.filter((_, i) => !placed[i].old);
  for (const o of deep?.smalls ?? []) {
    const x = (o.x0 + o.x1) / 2, z = (o.z0 + o.z1) / 2;
    if (!levelled.some((r) => within(r, x, z))) continue;
    const dy = G1.at(x, z) - G0.at(x, z);
    if (Math.abs(dy) < 1e-4) continue;
    for (const id of o.boxes) { const b = D.boxes[id]; for (const q of [b.min, b.max, b.lmin, b.lmax]) if (q) q[1] += dy; }
    for (const [k, list] of Object.entries(o.lists)) for (const i of list) if (D[k][i].y !== undefined) D[k][i].y += dy;
  }

  // the houses themselves, where they're put: lifted onto their ground (shared/placed.js with no turn), the rest by
  // the frame - its own boxes and metadata framed, props and lamps (and a collider no building owns) carried out
  for (const p of placed) {
    // (f: from its own coordinates; m: from where it stood, for what isn't in them)
    const T = { turns: 0, px: 0, pz: 0, dx: 0, dz: 0, dy: p.dy }, f = p.f, m = p.m, fr = (D.frames ||= []).push(f) - 1;
    for (const id of p.boxes) {
      const was = D.boxes[id], local = p.o.fr && was.lmin, b = boxTo(local ? { ...was, min: was.lmin, max: was.lmax } : was, T);
      if (b.building >= 0 || local) { b.fr = fr; b.lmin = b.min; b.lmax = b.max; }
      [b.min, b.max] = worldBounds(local || !p.o.fr ? f : m, b.min, b.max);
      D.boxes[id] = b;
    }
    for (const i of p.buildings) { const { placed: _, ...b } = buildingTo(D.buildings[i], T); D.buildings[i] = { ...b, fr }; }
    for (const i of p.doors) D.doors[i] = { ...doorTo(D.doors[i], T), fr };
    for (const i of p.props) {
      const was = D.props[i], q = propTo(was, T);
      D.props[i] = { ...q, x: toWorldX(m, q.x, q.z), z: toWorldZ(m, q.x, q.z), yaw: Math.atan2(Math.sin(q.yaw + m.yaw), Math.cos(q.yaw + m.yaw)) };
      const b = was.boxId >= 0 && D.boxes[was.boxId];
      if (b && b.propObj === was) b.propObj = D.props[i];   // a box knows its prop as that very object
    }
    for (const i of p.lamps) {
      const l = lampTo(D.lamps[i], T);
      D.lamps[i] = { ...l, x: toWorldX(m, l.x, l.z), z: toWorldZ(m, l.x, l.z), ax: m.c * l.ax - m.s * l.az, az: m.s * l.ax + m.c * l.az };
    }
  }
  // a wire hung on a house that has moved comes down
  D.powerSpans = D.powerSpans.filter((s) => !s.boxes.some((id) => moving.has(id)));

  const G2 = ground(D, D.heights), over = (p) => {
    let hi = -Infinity, lo = Infinity;
    for (const r of p.o.rects) samplesOf(p.f, r, (x, z) => { const h = G2.at(x, z) - p.y; hi = Math.max(hi, h); lo = Math.min(lo, h); });
    return [lo, hi];
  };
  // houses close together share the ground between them: where it stands up through one's floor, it comes down to the lower one's
  if (deep) for (const p of placed) if (over(p)[1] > 0.06) {
    const held = new Set(), area = grow(p.bounds, D.cell * 2);
    for (const b of firm) if (meets(boxRect(b), area)) G0.verts(boxRect(b), (k) => held.add(k));
    for (const r of p.o.rects) vertsOf(G0, { f: p.f, core: D.cell * (Math.abs(p.f.c) + Math.abs(p.f.s)) }, r, (k) => { if (!held.has(k)) D.heights[k] = Math.min(D.heights[k], p.y); });
  }
  for (const p of placed) {
    const [lo, hi] = over(p);
    if (hi > 0.06 || lo < -0.25) refuse(`${p.label.toLowerCase()}: the ground can’t be levelled this close to what stands beside it`);
  }
}
