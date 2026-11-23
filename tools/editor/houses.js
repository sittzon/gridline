// Houses moved, turned and placed: a rigid move by whole quarter turns (shared/placed.js), onto ground levelled
// under it and blended back over RING metres; trees and scatter under it make way, the rest round it follows the
// ground. A new house is one the unchanged generator built alone on an empty level, lifted out.
import { generateMap, KIND, ROAD_HALF } from '../../shared/map.js';
import { mapRefs } from './refs.js';
import { boxTo, buildingTo, doorTo, propTo, lampTo, rect } from '../../shared/placed.js';

export const RING = 6;
const SCATTER = new Set(['fern', 'log', 'stump', 'rock_a', 'rock_b', 'rock_c']);
export const CATALOGUE = {
  cottage: { name: 'Cottage', w: 8, d: 8, storeys: 1, cond: 0 },
  townhouse: { name: 'Town house', w: 10, d: 8, storeys: 2, cond: 0 },
  tenement: { name: 'Three storeys', w: 12, d: 8, storeys: 3, cond: 0 },
  ell: { name: 'House with annex', w: 10, d: 8, storeys: 1, cond: 1, annex: { side: 's', ox: 0, w: 6, d: 4 } },
  shop: { name: 'Shop', w: 10, d: 8, storeys: 2, cond: 0, shop: true, doorWall: 1 },
  hall: { name: 'Hall', w: 12, d: 10, storeys: 1, cond: 1, hall: true, noPartition: true, chimney: false, roof: 'gable' },
  barn: { name: 'Barn', w: 14, d: 10, storeys: 2, cond: 0, barn: true, noPartition: true, chimney: false, roof: 'gable', ridge: 'x', doorWall: 2, tint: [0.5, 0.2, 0.15] },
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
  const mine = new Set(D.buildings.filter((b, i) => i === 0 || (b.look?.annex && i === 1)).map((b) => b.id));
  const boxes = D.boxes.filter((b) => mine.has(b.building)), bid = new Map(boxes.map((b, i) => [b.id, i]));
  const inside = (p) => D.buildings.some((b) => mine.has(b.id) && p.x > b.x0 && p.x < b.x1 && p.z > b.z0 && p.z < b.z1);
  const props = D.props.filter((p) => (p.support >= 0 && bid.has(p.support)) || (FURNITURE.has(p.t) && inside(p)));
  const ref = (id) => { if (!bid.has(id)) throw new Error(`catalogue ${kind}: a part refers outside the house (${id})`); return bid.get(id); };
  for (const p of props) if (p.boxId >= 0 && !bid.has(p.boxId)) { bid.set(p.boxId, boxes.length); boxes.push(D.boxes[p.boxId]); }
  const part = mapRefs({ boxes, buildings: D.buildings.filter((b) => mine.has(b.id)), doors: D.doors.filter((d) => mine.has(d.building)), props, lamps: D.lamps.filter((l) => l.boxId >= 0 && bid.has(l.boxId)),
    trees: [], fences: [], posts: [], ammo: [], flags: [], towers: [], bagWalls: [], bridges: [], roads: [], jetties: [], dormant: [], vehOnly: [], powerSpans: [] }, ref, (id) => (id === 0 ? 0 : 1));
  const out = { name, boxes: part.boxes, buildings: part.buildings, doors: part.doors, props: part.props, lamps: part.lamps };
  built.set(key, out);
  return out;
}

const union = (rs) => rs.reduce((a, r) => [Math.min(a[0], r[0]), Math.min(a[1], r[1]), Math.max(a[2], r[2]), Math.max(a[3], r[3])]);
const grow = (r, m) => [r[0] - m, r[1] - m, r[2] + m, r[3] + m];
const meets = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
const within = (r, x, z) => x >= r[0] && x <= r[2] && z >= r[1] && z <= r[3];
const boxRect = (b) => [b.min[0], b.min[2], b.max[0], b.max[2]];
export const poseOf = (o, at, dy = 0) => ({ turns: at?.turns ?? 0, px: o.px, pz: o.pz, dx: at?.dx ?? 0, dy, dz: at?.dz ?? 0 });

// where a house is, as an object: its wings, the box round all of it, and the whole-metre pivot it turns about
export function shapeOf(buildings, boxes) {
  const rects = buildings.map((b) => [b.x0, b.z0, b.x1, b.z1]), r = union(rects);
  return { rects, bounds: union(boxes.map(boxRect)), y0: buildings[0].y0, top: Math.max(...boxes.map((b) => b.max[1])), px: Math.round((r[0] + r[2]) / 2), pz: Math.round((r[1] + r[3]) / 2) };
}

function grid(D, H) {
  const N = D.res + 1, C = D.cell, half = D.half, cl = (v) => Math.max(0, Math.min(D.res, v));
  return {
    at(x, z) {
      const gx = Math.max(0, Math.min(D.res - 1e-4, (x + half) / C)), gz = Math.max(0, Math.min(D.res - 1e-4, (z + half) / C));
      const i = Math.floor(gx), j = Math.floor(gz), fx = gx - i, fz = gz - j;
      const a = H[j * N + i], b = H[j * N + i + 1], c = H[(j + 1) * N + i], d = H[(j + 1) * N + i + 1];
      return fx + fz <= 1 ? a + (b - a) * fx + (c - a) * fz : d + (c - d) * (1 - fx) + (b - d) * (1 - fz);
    },
    verts(r, fn) {
      for (let j = cl(Math.floor((r[1] + half) / C)); j <= cl(Math.ceil((r[3] + half) / C)); j++)
        for (let i = cl(Math.floor((r[0] + half) / C)); i <= cl(Math.ceil((r[2] + half) / C)); i++) fn(j * N + i, -half + i * C, -half + j * C);
    },
  };
}
function samples(r, fn, step = 1) {
  for (let x = r[0]; ; x = Math.min(r[2], x + step)) {
    for (let z = r[1]; ; z = Math.min(r[3], z + step)) { fn(x, z); if (z >= r[3]) break; }
    if (x >= r[2]) break;
  }
}

// D: the map being compiled (base ids, before lists are filtered). moves: [{ uid, o (shape), boxes, buildings, doors,
// props, lamps: base indices or the added part's }, at]. away: the take-away (bury, drop). live: the base's live map
// (roads and streets don't move). Mutates D; refuse(why) for what can't be.
export function placeHouses(D, moves, { away, live, spawns, refuse, isHouseBox }) {
  if (!moves.length) return;
  const { bury, drop } = away;
  const H0 = D.heights.slice(), G0 = grid(D, H0), G1 = grid(D, D.heights);
  const placed = moves.map((m) => {
    const T = poseOf(m.o, m.at);
    return { ...m, T, rects: m.o.rects.map((r) => rect(r, T)), bounds: rect(m.o.bounds, T) };
  });
  const moving = new Set(placed.flatMap((p) => p.boxes));
  const treeBox = new Set(D.trees.map((t) => t.boxId)), dormant = new Set(D.dormant);
  const scatterBox = new Set([...treeBox, ...D.props.filter((p) => p.support < 0 && SCATTER.has(p.t) && p.boxId >= 0).map((p) => p.boxId)]);
  const standing = D.boxes.filter((b) => !scatterBox.has(b.id) && !dormant.has(b.id) && !bury.has(b.id) && !moving.has(b.id));

  // may it stand there?
  for (const p of placed) {
    const clear = grow(p.bounds, 0.4), what = p.label.toLowerCase();
    if (p.bounds.some((v) => Math.abs(v) > D.playBound - 2)) refuse(`${what}: outside the battlefield`);
    for (const q of placed) if (q !== p && q.rects.some((r) => meets(grow(r, 0.4), p.bounds))) refuse(`${what}: another building is there`);
    const hit = standing.find((b) => meets(boxRect(b), clear) && b.max[1] > G0.at((b.min[0] + b.max[0]) / 2, (b.min[2] + b.max[2]) / 2) + 0.05);
    if (hit) refuse(`${what}: ${isHouseBox(hit.id) ? 'another building' : 'something'} stands there`);
    if (spawns.some((v) => v.type !== 3 && meets(grow([v.x, v.z, v.x, v.z], 3.5), clear))) refuse(`${what}: a vehicle is parked there`);
    let lo = Infinity, hi = -Infinity, road = false, field = false;
    for (const w of p.rects) samples(w, (x, z) => {
      const h = G0.at(x, z);
      lo = Math.min(lo, h); hi = Math.max(hi, h);
      road ||= live.roadDist(x, z) < ROAD_HALF + 0.2 || live.pavedDist(x, z) < 0;
      field ||= D.plots.some((q) => { const a = x - q.x, b = z - q.z; return Math.abs(a * q.ux + b * q.uz) < q.hx && Math.abs(b * q.ux - a * q.uz) < q.hz; });
    });
    if (road) refuse(`${what}: on a road`);
    if (field) refuse(`${what}: in a field`);
    if (lo < 0.5) refuse(`${what}: in the water`);
    if (hi - lo > 4) refuse(`${what}: too steep`);
  }

  // the ground: level under each, blended out over RING, but never under what else stands there. Each one's height
  // comes from the base ground alone, so moving one never lifts another.
  for (const p of placed) {
    const area = grow(p.bounds, RING + D.cell), pinned = new Set();
    for (const b of standing) if (meets(boxRect(b), area)) G0.verts(boxRect(b), (k) => pinned.add(k));
    for (const q of placed) if (q !== p) for (const r of q.rects) G0.verts(r, (k) => pinned.add(k));
    let sum = 0, n = 0, all = 0, na = 0;
    for (const r of p.rects) G0.verts(r, (k) => { all += H0[k]; na++; if (pinned.has(k)) { sum += H0[k]; n++; } });
    p.y = n ? sum / n : all / na;   // beside something standing: at its level
    p.T.dy = p.y - p.o.y0;
    G0.verts(area, (k, x, z) => {
      if (pinned.has(k)) return;
      let d = Infinity;
      for (const r of p.rects) d = Math.min(d, Math.max(r[0] - x, 0, x - r[2], r[1] - z, z - r[3]));
      if (d >= D.cell + RING) return;
      const t = Math.min(1, Math.max(0, (d - D.cell) / RING)), w = 1 - t * t * (3 - 2 * t);
      D.heights[k] += (p.y - D.heights[k]) * w;
    });
  }

  // scatter under one makes way; round it, it follows the ground
  const cover = placed.map((p) => grow(p.bounds, 0.8)), near = placed.map((p) => grow(p.bounds, RING + D.cell * 2));
  const lift = new Map();
  const settle = (k, e, ids) => {
    if (cover.some((r) => within(r, e.x, e.z))) { drop[k].add(e.i); for (const id of ids) bury.add(id); return; }
    if (!near.some((r) => within(r, e.x, e.z))) return;
    const dy = G1.at(e.x, e.z) - G0.at(e.x, e.z);
    if (!dy) return;
    e.y += dy;
    for (const id of ids) if (!lift.has(id)) { lift.set(id, dy); D.boxes[id].min[1] += dy; D.boxes[id].max[1] += dy; }
  };
  D.trees.forEach((t, i) => { if (!drop.trees.has(i)) settle('trees', Object.assign(t, { i }), [t.boxId]); delete t.i; });
  D.bushes.forEach((b, i) => { if (!drop.bushes.has(i)) settle('bushes', Object.assign(b, { i }), []); delete b.i; });
  D.props.forEach((p, i) => { if (!drop.props.has(i) && p.support < 0 && SCATTER.has(p.t)) settle('props', Object.assign(p, { i }), p.boxId >= 0 ? [p.boxId] : []); delete p.i; });

  // the houses themselves, where they're put
  for (const p of placed) {
    const T = p.T;
    for (const id of p.boxes) D.boxes[id] = boxTo(D.boxes[id], T);
    for (const i of p.buildings) D.buildings[i] = { ...buildingTo(D.buildings[i], T), placed: { ...T } };
    for (const i of p.doors) D.doors[i] = doorTo(D.doors[i], T);
    for (const i of p.props) {
      const was = D.props[i];
      D.props[i] = propTo(was, T);
      const b = was.boxId >= 0 && D.boxes[was.boxId];
      if (b && b.propObj === was) b.propObj = D.props[i];   // a box knows its prop as that very object
    }
    for (const i of p.lamps) D.lamps[i] = lampTo(D.lamps[i], T);
  }
  // a wire hung on a house that has moved comes down
  D.powerSpans = D.powerSpans.filter((s) => !s.boxes.some((id) => moving.has(id)));

  const G2 = grid(D, D.heights);
  for (const p of placed) {
    let hi = -Infinity, lo = Infinity;
    for (const r of p.rects) samples(r, (x, z) => { const h = G2.at(x, z) - p.y; hi = Math.max(hi, h); lo = Math.min(lo, h); });
    if (hi > 0.06 || lo < -0.25) refuse(`${p.label.toLowerCase()}: the ground can’t be levelled this close to what stands beside it`);
  }
}
