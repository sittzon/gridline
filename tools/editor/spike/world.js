// SPIKE. An editable map = base + edits.
//   base   a generated map, frozen, each part tagged with the object it belongs to (owner). Never changed.
//   edits  { at: { uid: { dx, dz, turns } }, gone: [uid], added: [a house from the catalogue] }
// compile(base, edits) gives the data the game loads. Nothing is generated again, so an edit can only change what
// compile says it changes; undo is the previous edits; moving back is exact.
import { liveMap, ROAD_HALF, KIND } from '../../../shared/map.js';
import { createMap } from '../../../shared/mapgen.js';
import { mapRefs } from './refs.js';
import { buildingTo, boxTo, doorTo, propTo, lampTo, rect } from './transform.js';

const FURNITURE = new Set(['bed', 'wardrobe', 'shelf', 'dresser', 'stove', 'sofa', 'armchair', 'workbench', 'crate', 'sacks', 'table', 'chair', 'rug', 'picture', 'rubble']);
const SCATTER = new Set(['fern', 'log', 'stump', 'rock_a', 'rock_b', 'rock_c']);   // makes way for a house
const RUNTIME = new Set(['alive', 'origHeights', 'craters', 'support', '_houseDetail', 'routeVersion', 'hash']);   // (wires are kept, not worked out again: their sines differ between engines)
const RING = 6;   // metres out from a placed house over which the ground is blended back
export const NO_EDITS = Object.freeze({ at: {}, gone: [], added: [] });

// ---------------- import ----------------
export function importMap(m) {
  const D = {};
  for (const [k, v] of Object.entries(m)) if (typeof v !== 'function' && !RUNTIME.has(k)) D[k] = v;
  let uid = '';
  D.buildings = m.buildings.map((b) => {
    if (!b.look?.annex) uid = `h${b.id}`;   // an annex always follows the house it's built on to
    return { ...b, owner: uid, tiles: !b.barn && b.id * 7919 % 3 === 0 };
  });
  const ownerOfBox = (id) => { const b = m.boxes[id]?.building ?? -1; return b >= 0 ? D.buildings[b].owner : undefined; };
  D.boxes = m.boxes.map((b) => {
    const o = { ...b };
    delete o.propObj;
    if (b.building >= 0) o.owner = D.buildings[b.building].owner;
    if (b.kind === KIND.SANDBAG) o.jitter = b.id;
    return o;
  });
  D.doors = m.doors.map((d) => ({ ...d, owner: D.buildings[d.building].owner, col: d.id }));
  D.props = m.props.map((p) => {
    if (!FURNITURE.has(p.t)) return { ...p };
    const b = m.buildings.find((q) => p.x > q.x0 && p.x < q.x1 && p.z > q.z0 && p.z < q.z1 && p.y > q.y0 - 0.2 && p.y < q.y0 + q.storeys * 3.2);
    return b ? { ...p, owner: D.buildings[b.id].owner } : { ...p };
  });
  D.lamps = m.lamps.map((l) => { const owner = ownerOfBox(l.boxId); return owner ? { ...l, owner } : { ...l }; });
  D.heights = m.heights.slice();
  return D;
}

// ---------------- the catalogue: a house built alone by the unchanged generator, then lifted out ----------------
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
export function buildHouse(kind, seed, biome, uid) {
  const { name, ...plan } = CATALOGUE[kind];
  const flag = (n, x, z) => ({ name: n, x, z, title: '', approach: null, inner: 29, outer: 42 });
  const D = importMap(createMap({
    key: 'workshop', name: 'Workshop', seed, biome, size: 400, hqs: [{ x: -150, z: 0 }, { x: 150, z: 0 }],
    flags: [flag('A', -90, -90), flag('B', 90, 90)], town: 'B', roads: [], junctions: {}, roadClearance: 0, towers: null,
    river: { x: 0, wave: 0, ripple: 0, fords: [] }, cover: [], landmarks: [],
    buildings: [{ ...plan, flag: 'A', x: -100, z: -82 }],   // the first built, so building 0
  }));
  const own = D.buildings[0].owner;
  const boxes = D.boxes.filter((b) => b.owner === own), buildings = D.buildings.filter((b) => b.owner === own);
  const bid = new Map(boxes.map((b, i) => [b.id, i])), hid = new Map(buildings.map((b, i) => [b.id, i]));
  const g = mapRefs({ ...EMPTY(), boxes, buildings, doors: D.doors.filter((d) => d.owner === own), props: D.props.filter((p) => p.owner === own), lamps: D.lamps.filter((l) => l.owner === own) },
    (id) => must(bid, id), (id) => must(hid, id));
  const tag = (list) => list.map((e) => ({ ...e, owner: uid }));
  return { uid, kind, seed, boxes: tag(g.boxes), buildings: tag(g.buildings),
    doors: tag(g.doors).map((d, i) => ({ ...d, col: (seed + i) >>> 0 })), props: tag(g.props), lamps: tag(g.lamps) };
}
const EMPTY = () => Object.fromEntries(['trees', 'fences', 'posts', 'ammo', 'flags', 'towers', 'bagWalls', 'bridges', 'roads', 'jetties', 'dormant', 'vehOnly', 'powerSpans'].map((k) => [k, []]));
function must(ids, id) {
  const v = ids.get(id);
  if (v === undefined) throw new Error(`edit leaves a reference to removed id ${id}`);
  return v;
}

// base with the added houses appended: ids of what was there don't move
function withAdded(base, added) {
  if (!added.length) return base;
  const D = { ...base };
  for (const k of ['boxes', 'buildings', 'doors', 'props', 'lamps']) D[k] = base[k].slice();
  for (const g of added) {
    const b0 = D.boxes.length, h0 = D.buildings.length;
    const r = mapRefs({ ...EMPTY(), ...g }, (id) => id + b0, (id) => id + h0);
    for (const k of ['boxes', 'buildings', 'doors', 'props', 'lamps']) D[k].push(...r[k]);
  }
  return D;
}

// ---------------- objects ----------------
const union = (rs) => rs.reduce((a, r) => [Math.min(a[0], r[0]), Math.min(a[1], r[1]), Math.max(a[2], r[2]), Math.max(a[3], r[3])]);
const grow = (r, m) => [r[0] - m, r[1] - m, r[2] + m, r[3] + m];
const meets = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
const inside = (r, x, z) => x >= r[0] && x <= r[2] && z >= r[1] && z <= r[3];
const boxRect = (b) => [b.min[0], b.min[2], b.max[0], b.max[2]];

// every house as an object where it was imported: uid -> { uid, rects (one per wing), bounds, y0, height, px, pz }
export function objects(D) {
  const out = new Map();
  for (const b of D.buildings) {
    const o = out.get(b.owner) || out.set(b.owner, { uid: b.owner, rects: [], boxes: [], y0: b.y0, floor: true, top: -Infinity }).get(b.owner);
    o.rects.push([b.x0, b.z0, b.x1, b.z1]);
    o.floor &&= b.floorId !== undefined;
  }
  for (const b of D.boxes) if (b.owner) { const o = out.get(b.owner); o.boxes.push(boxRect(b)); o.top = Math.max(o.top, b.max[1]); }
  for (const o of out.values()) {
    o.bounds = union(o.boxes); o.height = o.top - o.y0; delete o.boxes;
    const r = union(o.rects);
    o.px = Math.round((r[0] + r[2]) / 2); o.pz = Math.round((r[1] + r[3]) / 2);   // whole metres: the wall grid stays on them
  }
  return out;
}
export const poseOf = (o, at, dy = 0) => ({ turns: at?.turns ?? 0, px: o.px, pz: o.pz, dx: at?.dx ?? 0, dy, dz: at?.dz ?? 0 });

function grid(D, H = D.heights) {
  const N = D.res + 1, C = D.cell, half = D.half;
  const at = (x, z) => {
    const gx = Math.max(0, Math.min(D.res - 1e-4, (x + half) / C)), gz = Math.max(0, Math.min(D.res - 1e-4, (z + half) / C));
    const i = Math.floor(gx), j = Math.floor(gz), fx = gx - i, fz = gz - j;
    const a = H[j * N + i], b = H[j * N + i + 1], c = H[(j + 1) * N + i], d = H[(j + 1) * N + i + 1];
    return fx + fz <= 1 ? a + (b - a) * fx + (c - a) * fz : d + (c - d) * (1 - fx) + (b - d) * (1 - fz);
  };
  const verts = (r, fn) => {
    const cl = (v) => Math.max(0, Math.min(D.res, v));
    for (let j = cl(Math.floor((r[1] + half) / C)); j <= cl(Math.ceil((r[3] + half) / C)); j++)
      for (let i = cl(Math.floor((r[0] + half) / C)); i <= cl(Math.ceil((r[2] + half) / C)); i++) fn(j * N + i, -half + i * C, -half + j * C);
  };
  return { at, verts };
}
function samples(r, fn, step = 1) {
  for (let x = r[0]; ; x = Math.min(r[2], x + step)) {
    for (let z = r[1]; ; z = Math.min(r[3], z + step)) { fn(x, z); if (z >= r[3]) break; }
    if (x >= r[2]) break;
  }
}

// ---------------- compile ----------------
export function compile(base, edits = NO_EDITS) {
  const D = withAdded(base, edits.added), gone = new Set(edits.gone), objs = objects(D);
  const isPlaced = (uid) => uid !== undefined && !gone.has(uid) && edits.at[uid] !== undefined;
  const placed = [...objs.values()].filter((o) => isPlaced(o.uid)).map((o) => {
    const T = poseOf(o, edits.at[o.uid]);
    return { o, T, rects: o.rects.map((r) => rect(r, T)), bounds: rect(o.bounds, T) };
  });
  const treeBox = new Set(D.trees.map((t) => t.boxId)), dormant = new Set(D.dormant);
  const scatterBox = new Set([...treeBox, ...D.props.filter((p) => !p.owner && SCATTER.has(p.t) && p.boxId >= 0).map((p) => p.boxId)]);
  const heights = base.heights.slice(), G0 = grid(D, base.heights), G1 = grid(D, heights);

  // the ground: level under each placed house, blended out over RING, but never under what else stands there.
  // Each house's height comes from the base ground alone, so moving one never lifts another.
  for (const p of placed) {
    const area = grow(p.bounds, RING + D.cell), pinned = new Set();
    const pin = (r) => { if (meets(r, area)) G0.verts(r, (k) => pinned.add(k)); };
    for (const b of D.boxes) {
      if (scatterBox.has(b.id) || dormant.has(b.id) || (b.owner && (gone.has(b.owner) || isPlaced(b.owner)))) continue;
      pin(boxRect(b));
    }
    for (const q of placed) if (q !== p) for (const r of q.rects) pin(r);
    let sum = 0, n = 0, all = 0, na = 0;
    for (const r of p.rects) G0.verts(r, (k) => {
      all += base.heights[k]; na++;
      if (pinned.has(k)) { sum += base.heights[k]; n++; }
    });
    p.y = n ? sum / n : all / na;   // beside something standing: at its level
    p.T.dy = p.y - p.o.y0;
    G0.verts(area, (k, x, z) => {
      if (pinned.has(k)) return;
      let d = Infinity;
      for (const r of p.rects) d = Math.min(d, Math.max(r[0] - x, 0, x - r[2], r[1] - z, z - r[3]));
      if (d >= D.cell + RING) return;
      const t = Math.min(1, Math.max(0, (d - D.cell) / RING)), w = 1 - t * t * (3 - 2 * t);
      heights[k] += (p.y - heights[k]) * w;
    });
  }

  // scatter makes way under a placed house, and follows the ground round it
  const cover = placed.map((p) => grow(p.bounds, 0.8)), near = placed.map((p) => grow(p.bounds, RING + D.cell * 2));
  const covered = (e) => cover.some((r) => inside(r, e.x, e.z));
  const lift = (e) => (near.some((r) => inside(r, e.x, e.z)) ? G1.at(e.x, e.z) - G0.at(e.x, e.z) : 0);
  const dropBox = new Set(), boxLift = new Map();
  const settle = (list, loose) => {
    if (!placed.length) return list;
    const out = [];
    for (const e of list) {
      if (!loose(e)) { out.push(e); continue; }
      if (covered(e)) { if (e.boxId >= 0) dropBox.add(e.boxId); continue; }
      const dy = lift(e);
      if (dy && e.boxId >= 0) boxLift.set(e.boxId, dy);
      out.push(dy ? { ...e, y: e.y + dy } : e);
    }
    return out;
  };
  const pose = new Map(placed.map((p) => [p.o.uid, p.T]));
  const live = (e) => !(e.owner && gone.has(e.owner));
  const to = (fn) => (e) => { const T = e.owner && pose.get(e.owner); return T ? fn(e, T) : e; };
  const next = { ...D, heights };
  next.trees = settle(D.trees, () => true);
  next.bushes = settle(D.bushes, () => true);
  next.props = settle(D.props.filter(live), (p) => !p.owner && SCATTER.has(p.t)).map(to(propTo));
  next.lamps = D.lamps.filter(live).map(to(lampTo));
  next.doors = D.doors.filter(live).map(to(doorTo));
  next.buildings = D.buildings.filter(live).map(to((b, T) => ({ ...buildingTo(b, T), placed: { ...T } })));
  next.boxes = D.boxes.filter((b) => live(b) && !dropBox.has(b.id)).map(to(boxTo)).map((b) => {
    const dy = boxLift.get(b.id);
    return dy ? { ...b, min: [b.min[0], b.min[1] + dy, b.min[2]], max: [b.max[0], b.max[1] + dy, b.max[2]] } : b;
  });
  // a wire hung on a house that has moved or gone comes down; it's still in the base, for moving back
  next.powerSpans = D.powerSpans.filter((s) => !s.boxes.some((id) => { const o = D.boxes[id]?.owner; return o && (gone.has(o) || pose.has(o)); }));

  // dense ids again, in file order
  const bid = new Int32Array(D.boxes.length).fill(-1), hid = new Int32Array(D.buildings.length).fill(-1);
  next.boxes.forEach((b, i) => { bid[b.id] = i; });
  next.buildings.forEach((b, i) => { hid[b.id] = i; });
  const ref = (table, what) => (id) => {
    if (!(table[id] >= 0)) throw new Error(`edit leaves a reference to removed ${what} ${id}`);
    return table[id];
  };
  const out = mapRefs(next, ref(bid, 'box'), ref(hid, 'building'));
  out.doors.forEach((d, i) => { d.id = i; });

  const G2 = grid(out), problems = [];
  for (const p of placed) {
    let hi = -Infinity, lo = Infinity;
    for (const r of p.rects) samples(r, (x, z) => { const h = G2.at(x, z) - p.y; hi = Math.max(hi, h); lo = Math.min(lo, h); });
    if (hi > 0.06 || lo < -0.25) problems.push({ uid: p.o.uid, why: 'the ground can’t be levelled this close to what stands beside it' });
  }
  return { data: out, problems };
}

// The live map the game uses. A copy all the way down: the game and the renderer write into what they're given
// (bushes' sway and fall, doors' angles), and none of that may reach the base.
export function load(data) {
  const D = structuredClone(data);
  D.heights = Float32Array.from(data.heights);
  for (const p of D.props) if (p.boxId >= 0) D.boxes[p.boxId].propObj = p;
  return liveMap(D);
}
export const toText = (data) => JSON.stringify({ ...data, heights: Array.from(data.heights) });
export const fromText = (text) => { const D = JSON.parse(text); D.heights = Float32Array.from(D.heights); return D; };

// ---------------- may it stand there? ----------------
// null, or the reason it can't. map: the current compiled map (roads and streets don't move in this spike).
export function placer(base, edits, map) {
  const D = withAdded(base, edits.added), objs = objects(D), gone = new Set(edits.gone), G = grid(D);
  const loose = new Set([...D.trees.map((t) => t.boxId), ...D.dormant, ...D.props.filter((p) => !p.owner && SCATTER.has(p.t) && p.boxId >= 0).map((p) => p.boxId)]);
  const fixed = D.boxes.filter((b) => !b.owner && !loose.has(b.id)).map(boxRect);
  for (const p of D.props) if (!p.owner && !SCATTER.has(p.t) && p.boxId < 0) fixed.push(grow([p.x, p.z, p.x, p.z], p.t === 'wire' ? 2 : 0.3));
  for (const v of D.vehicleSpawns) fixed.push(grow([v.x, v.z, v.x, v.z], 3));
  const others = [...objs.values()].filter((o) => !gone.has(o.uid)).map((o) => ({ uid: o.uid, r: rect(o.bounds, poseOf(o, edits.at[o.uid])) }));
  return (uid, at) => {
    const o = objs.get(uid), T = poseOf(o, at), bounds = rect(o.bounds, T), clear = grow(bounds, 0.4);
    if (others.some((q) => q.uid !== uid && meets(q.r, clear))) return 'another building is there';
    if (!at || (!at.dx && !at.dz && !at.turns)) return null;   // where it came from
    if (bounds.some((v) => Math.abs(v) > D.playBound - 2)) return 'outside the battlefield';
    if (fixed.some((r) => meets(r, clear))) return 'something stands there';
    let lo = Infinity, hi = -Infinity, road = false, field = false;
    for (const w of o.rects) samples(rect(w, T), (x, z) => {
      const h = G.at(x, z);
      lo = Math.min(lo, h); hi = Math.max(hi, h);
      road ||= map.roadDist(x, z) < ROAD_HALF + 0.2 || map.pavedDist(x, z) < 0;
      field ||= D.plots.some((p) => { const a = x - p.x, b = z - p.z; return Math.abs(a * p.ux + b * p.uz) < p.hx && Math.abs(b * p.ux - a * p.uz) < p.hz; });
    });
    return road ? 'on a road' : field ? 'in a field' : lo < 0.5 ? 'in the water' : hi - lo > 4 ? 'too steep' : null;
  };
}
