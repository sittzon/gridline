// Landmarks from a catalogue: an oil field, a fort or a radar station, built alone by the unchanged generator round a
// flag of an empty workshop level and lifted out - its colliders, its buildings, doors, props and lamps, its entry in
// the map's oil / fort / radar list (shared/map.js landmarks) and the ground it was built on - to be put down on any
// map, as a catalogue house is (houses.js). The ground comes with it cell for cell, raised or lowered to meet the
// map's at its middle, and is blended back over RING metres; what stands there refuses it, trees and scatter make
// way. It doesn't turn (its pipes, gates and stairs are laid along the grid).
import { landmarks, KIND } from '../../shared/map.js';
import { generateMap } from '../../shared/mapgen.js';
import { encodeMap } from '../../shared/mapfile.js';
import { boxTo, buildingTo, doorTo, propTo, lampTo } from '../../shared/placed.js';
import { mapRefs } from './refs.js';

export const MARKS = {
  oil: { name: 'Oil field' },
  fort: { name: 'Fort' },
  radar: { name: 'Radar station' },
};
export const CELL = 2.5;   // where a landmark goes: its ground is copied whole cells across, so it moves in cells
const RING = 6, MARGIN = 4;
const SCATTER = new Set(['fern', 'log', 'stump', 'rock_a', 'rock_b', 'rock_c']);
const EMPTY = Object.freeze({ trees: [], fences: [], posts: [], ammo: [], flags: [], towers: [], bagWalls: [], bridges: [], roads: [], jetties: [], dormant: [], vehOnly: [], powerSpans: [] });

// One landmark of a kind, built where the workshop level puts it: { kind, name, data, boxes, buildings, doors, props,
// lamps (ids from 0), centre [x, z] and y (its flag's: what it was built round), bounds [x0, z0, x1, z1] (what it
// reaches, its ground patch's), patch { x0, z0, n, m, h } (the workshop's heights there, on its 2.5 m grid) }.
// openBase is handed in (model.js: marks.js can't import it back) to find what belongs to it as the editor sees it.
const built = new Map();
export function catalogueMark(kind, seed, biome, openBase) {
  const key = `${kind}:${seed}:${biome}`;
  if (built.has(key)) return built.get(key);
  if (!MARKS[kind]) throw new Error(`no ${kind} in the catalogue`);
  // the biome's land and look (the archipelago's is the sea: its landmarks are built on the countryside's land)
  const land = biome === 'islands' ? 'countryside' : biome;
  const flag = (name, x, z, more = {}) => ({ name, x, z, title: '', approach: null, inner: 29, outer: 42, ...more });
  const D = generateMap({
    key: 'workshop', name: 'Workshop', seed, biome: land, size: 400, hqs: [{ x: -170, z: 0 }, { x: 170, z: 0 }],
    flags: [flag('A', -40, 0, { [kind]: true }), flag('B', 120, 130)], town: 'B', roads: [], junctions: {}, roadClearance: 0, towers: null,
    river: { x: 1000, wave: 0, ripple: 0, fords: [] }, cover: [], landmarks: [],
  });
  let data = landmarks(D[kind])[0];
  if (!data) throw new Error(`the generator built no ${kind} there`);
  const base = openBase(encodeMap(D)), f = D.flags[0];
  const mine = base.objects.list.find((o) => o.special === kind);
  // what belongs to it: its own object, and the buildings and structures within its reach (the radar station's
  // operations block and generator shed) - not the flag's pole, crates and sandbags, nor trees or scatter
  let reach = [mine.x0, mine.z0, mine.x1, mine.z1], cut = null;
  if (kind === 'oil') {   // the field, without its export line: every pipe ends where it leaves it, diving into the ground
    const pts = [...data.derricks, ...data.tanks, ...data.pumps].map((p) => [p.x, p.z]).concat(data.pipes.filter((p) => p.tee).flatMap((p) => p.pts.map(([x, , z]) => [x, z])));
    const core = [Math.min(...pts.map((p) => p[0])) - 12, Math.min(...pts.map((p) => p[1])) - 12, Math.max(...pts.map((p) => p[0])) + 12, Math.max(...pts.map((p) => p[1])) + 12];
    const inCore = (x, z) => x >= core[0] && x <= core[2] && z >= core[1] && z <= core[3];
    data = { ...data, pipes: data.pipes.map((p) => {
      const k = p.pts.findIndex(([x, , z]) => !inCore(x, z));
      if (k <= 0) return p;   // (all inside; one starting outside is the generator's business: kept)
      const a = p.pts[k - 1], b = p.pts[k], cx = Math.min(Math.max(b[0], core[0]), core[2]), cz = Math.min(Math.max(b[2], core[1]), core[3]);
      const run = Math.hypot(b[0] - a[0], b[2] - a[2]), u = run > 1e-9 ? Math.hypot(cx - a[0], cz - a[2]) / run : 0, c = [cx, a[1] + (b[1] - a[1]) * u, cz];   // (on its grade there)
      return { ...p, pts: [...p.pts.slice(0, k), c, [c[0], c[1] - 3, c[2]]] };
    }) };
    cut = (b) => b.surface === 'pipe' && !inCore((b.min[0] + b.max[0]) / 2, (b.min[2] + b.max[2]) / 2);   // its pieces out there go too
    reach = core;
  }
  // (the radar station's buildings stand round its flag, within 27 m: by their distance from it, so its reach is what
  // its parts cover, not a square round the flag)
  const inside = (o) => (kind === 'radar' ? Math.hypot((o.x0 + o.x1) / 2 - f.x, (o.z0 + o.z1) / 2 - f.z) < 30 : o.x0 >= reach[0] - 2 && o.x1 <= reach[2] + 2 && o.z0 >= reach[1] - 2 && o.z1 <= reach[3] + 2);
  const take = base.objects.list.filter((o) => o === mine || ((o.kind === 'house' || o.kind === 'structure') && inside(o)));
  const ids = new Set(take.flatMap((o) => o.boxes).filter((id) => !cut?.(D.boxes[id]))), houses = new Set(take.flatMap((o) => o.lists.buildings ?? []));
  const props = D.props.filter((p, i) => take.some((o) => o.lists.props?.includes(i)) || (p.support >= 0 && ids.has(p.support)));
  for (const p of props) for (const id of [p.boxId, p.postId]) if (id >= 0) ids.add(id);
  const lamps = D.lamps.filter((l) => l.boxId >= 0 && ids.has(l.boxId));
  const boxes = D.boxes.filter((b) => ids.has(b.id)), bid = new Map(boxes.map((b, i) => [b.id, i]));
  const buildings = D.buildings.filter((b) => houses.has(b.id)), hid = new Map(buildings.map((b, i) => [b.id, i]));
  const ref = (id) => { if (!bid.has(id)) throw new Error(`catalogue ${kind}: a part refers outside it (${id})`); return bid.get(id); };
  const part = mapRefs({ ...EMPTY, boxes, buildings, doors: D.doors.filter((d) => houses.has(d.building)), props, lamps }, ref, (id) => hid.get(id));
  // its reach and ground: every box and building, and its own data, with a margin
  const own = kind === 'radar' ? [] : [reach];   // (the radar's: its parts alone)
  const xs = [...own.flatMap((q) => [q[0], q[2]]), ...boxes.flatMap((b) => [b.min[0], b.max[0]])], zs = [...own.flatMap((q) => [q[1], q[3]]), ...boxes.flatMap((b) => [b.min[2], b.max[2]])];
  const snap = (v, up) => (up ? Math.ceil(v / CELL) : Math.floor(v / CELL)) * CELL;
  const bounds = [snap(Math.min(...xs) - MARGIN, false), snap(Math.min(...zs) - MARGIN, false), snap(Math.max(...xs) + MARGIN, true), snap(Math.max(...zs) + MARGIN, true)];
  const N = D.res + 1, i0 = Math.round((bounds[0] + D.half) / D.cell), j0 = Math.round((bounds[1] + D.half) / D.cell);
  const n = Math.round((bounds[2] - bounds[0]) / D.cell) + 1, m = Math.round((bounds[3] - bounds[1]) / D.cell) + 1, h = new Float32Array(n * m);
  for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) h[j * n + i] = D.heights[(j0 + j) * N + i0 + i];
  const out = { kind, name: MARKS[kind].name, data: structuredClone({ ...data, flag: -1 }), boxes: part.boxes, buildings: part.buildings, doors: part.doors, props: part.props, lamps: part.lamps,
    centre: [f.x, f.z], y: f.y, bounds, patch: { x0: bounds[0], z0: bounds[1], n, m, h } };
  built.set(key, out);
  return out;
}

// a landmark's own data, shifted (x, z by dx, dz; heights by dy)
export function markTo(kind, L, T) {
  const P = (p) => (p ? { ...p, x: p.x + T.dx, z: p.z + T.dz, ...(p.y !== undefined && { y: p.y + T.dy }), ...(p.base !== undefined && { base: p.base + T.dy }), ...(p.g !== undefined && { g: p.g + T.dy }) } : p);
  if (kind === 'oil') return { ...L, tanks: L.tanks.map(P), pumps: L.pumps.map(P), derricks: L.derricks.map(P), pipes: L.pipes.map((p) => ({ ...p, pts: p.pts.map(([x, y, z]) => [x + T.dx, y + T.dy, z + T.dz]) })) };
  if (kind === 'fort') return { ...P(L), towers: L.towers.map(P), stairs: L.stairs.map(P), gates: L.gates.map((g) => ({ ...P(g), doors: g.doors.map(P) })) };
  return { ...L, dome: P(L.dome), dish: P(L.dish), aerials: L.aerials.map(P) };
}

// Put the catalogue's landmarks down in map data D (model.js compile, after the houses): their parts appended after
// everything (owned by the edit: own(thing, uid)), shifted onto the ground at a.at, which is copied in under them; in
// the map's list of its kind. away: what's taken away (trees and scatter under it join it); refuse(why) throws.
export function placeMarks(D, base, edits, { away, refuse, own, sample, openBase }) {
  const N = D.res + 1;
  for (const a of edits.added) {
    if (!a.mark) continue;
    const M = catalogueMark(a.mark, a.seed, base.biome, openBase), what = M.name.toLowerCase();
    const dx = a.at.dx, dz = a.at.dz, r = [M.bounds[0] + dx, M.bounds[1] + dz, M.bounds[2] + dx, M.bounds[3] + dz];
    if (r.some((v) => Math.abs(v) > D.playBound - 1)) refuse(`${what}: outside the battlefield`);
    const inR = (x, z, m = 0) => x > r[0] - m && x < r[2] + m && z > r[1] - m && z < r[3] + m;
    for (const f of D.flags) if (inR(f.x, f.z, 8)) refuse(`${what}: flag ${f.name} is where it would go`);
    for (const h of D.hqs) if (inR(h.x, h.z, 20)) refuse(`${what}: an HQ is where it would go`);
    if (D.roadPts.some(([x, z]) => inR(x, z))) refuse(`${what}: a road runs where it would go`);
    const cx = M.centre[0] + dx, cz = M.centre[1] + dz, dy = sample(cx, cz) - M.y;
    if ([[r[0], r[1]], [r[2], r[3]], [r[0], r[3]], [r[2], r[1]], [cx, cz]].some(([x, z]) => sample(x, z) < 0.3)) refuse(`${what}: in the water`);
    // trees and scatter under it make way; anything else standing there refuses it
    const loose = new Set();
    D.trees.forEach((t, i) => { if (inR(t.x, t.z, 2)) { away.drop.trees.add(i); loose.add(t.boxId); } });
    D.bushes.forEach((b, i) => { if (inR(b.x, b.z, 1)) away.drop.bushes.add(i); });
    D.props.forEach((p, i) => { if (p.support < 0 && SCATTER.has(p.t) && inR(p.x, p.z, 1)) { away.drop.props.add(i); if (p.boxId >= 0) loose.add(p.boxId); } });
    for (const id of loose) away.bury.add(id);
    const dead = new Set(D.dormant);
    const blocked = D.boxes.find((b) => !dead.has(b.id) && !away.bury.has(b.id) && !loose.has(b.id) && b.max[0] > r[0] && b.min[0] < r[2] && b.max[2] > r[1] && b.min[2] < r[3] && b.max[1] > -50);
    if (blocked) refuse(`${what}: ${blocked.building >= 0 ? 'a building' : blocked.kind === KIND.TRUNK ? 'a tree' : 'something'} stands where it would go`);
    // the ground: its patch, raised to meet the map's at its middle, blended back over RING
    const P = M.patch, G = D.heights.slice();
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const x = -D.half + i * D.cell, z = -D.half + j * D.cell;
      const outside = Math.max(r[0] - x, 0, x - r[2], r[1] - z, 0, z - r[3]);
      if (outside > RING) continue;
      const si = Math.round((Math.min(Math.max(x, r[0]), r[2]) - dx - P.x0) / D.cell), sj = Math.round((Math.min(Math.max(z, r[1]), r[3]) - dz - P.z0) / D.cell);
      const src = P.h[Math.min(P.m - 1, Math.max(0, sj)) * P.n + Math.min(P.n - 1, Math.max(0, si))] + dy;
      const t = Math.min(1, outside / RING), w = 1 - t * t * (3 - 2 * t);
      D.heights[j * N + i] = G[j * N + i] + (src - G[j * N + i]) * w;
    }
    // its parts, after everything the map has
    const T = { turns: 0, px: 0, pz: 0, dx, dy, dz }, b0 = D.boxes.length, h0 = D.buildings.length, d0 = D.doors.length;
    const R = mapRefs({ ...EMPTY, boxes: M.boxes, buildings: M.buildings, doors: M.doors, props: M.props, lamps: M.lamps }, (id) => id + b0, (id) => id + h0);
    for (const b of R.boxes) D.boxes.push(own(boxTo(b, T), a.uid));
    for (const b of R.buildings) D.buildings.push(buildingTo(b, T));
    R.doors.forEach((d, i) => D.doors.push({ ...doorTo(d, T), id: d0 + i }));
    for (const p of R.props) D.props.push(own(propTo(p, T), a.uid));
    for (const l of R.lamps) D.lamps.push(lampTo(l, T));
    const list = [...landmarks(D[a.mark]), markTo(a.mark, M.data, T)];
    D[a.mark] = list.length === 1 ? list[0] : list;
  }
}
