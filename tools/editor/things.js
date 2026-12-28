// Everything but houses moved: small things settle on the ground where they're put; the oil field, fort, radar
// station and jetties take the ground they stand on with them, copied cell for cell (so they move in whole cells),
// and the land they leave stays as it is. A radio mast is built again where it's put (its feet on the ground there,
// its eight fall paths draped over the ground they'd land on, the same boxes); a field is data (its rectangle moved and
// turned, the ground under it as it is). Cable cars don't move: their pylon clearances were worked out over the land
// round them. Containers, car wrecks, barbed wire, sandbags, fields, fences,
// lights, telephone poles and masts turn to any angle (at.deg); the rest by quarters. A wire hung on something moved comes down, but for
// a telephone pole's: those go with it (pieces.js rehang; `hung`, not in a project from before that).
import { ROAD_HALF, KIND, landmarks, TOWER, TOWER_FEET, WATER_LEVEL, towerLay, towerHalf, bagWallPoint } from '../../shared/map.js';
import { towerCorner, towerStanding } from '../../shared/mapgen.js';
import { boxTo, propTo, lampTo, point, spin } from '../../shared/placed.js';
import { frameAbout, worldBounds, framedOverlaps, toWorldX, toWorldZ } from '../../shared/frames.js';
import { ground } from './brush.js';
import { grow, meets } from './houses.js';
import { fenceBox } from './pieces.js';

const CELL = 2.5;
// how each kind moves: step (metres), turns (quarter turns: things with axis-aligned colliders), carry (its ground)
export const MOVES = {
  tree: { step: 0.25 }, bush: { step: 0.25 }, wire: { step: 0.25 }, lamp: { step: 0.25 },
  prop: { step: 0.25, turns: true }, structure: { step: 0.25, turns: true }, bags: { step: 0.25 },
  mast: { step: 0.25 }, field: { step: 0.25 },
  oil: { step: CELL, carry: true }, fort: { step: CELL, carry: true }, radar: { step: CELL, carry: true }, jetty: { step: CELL, carry: true },
};
const RING = 6, MARGIN = 4;

export const pivotOf = (o, step) => [Math.round((o.x0 + o.x1) / 2 / step) * step, Math.round((o.z0 + o.z1) / 2 / step) * step];

// D: the map being compiled, after houses. moves: [{ o: the base object, at }]. Mutates D.
// A radio mast built again with its middle at (x, z), turned deg degrees more than at home: the same boxes (feet,
// lattice, the eight fall paths) in the same order as shared/map.js buildTower lays them, on the ground there. A turned
// mast's fundaments share a frame of their own (shared/frames.js); the lattice and fall paths are plain boxes round
// where they stand. Returns { t, boxes: id -> box, feet }.
function mastAt(D, ti, x, z, G, deg = 0) {
  const t0 = D.towers[ti], A = TOWER.half, boxes = new Map();
  let yaw = (t0.yaw ?? 0) + deg * Math.PI / 180;
  yaw = Math.atan2(Math.sin(yaw), Math.cos(yaw));
  if (Math.abs(yaw) < 1e-9) yaw = 0;
  const t = { ...t0, x, z, lay: t0.lay.map((secs) => secs.map((s) => ({ ...s, g: [] }))) };
  if (yaw) t.yaw = yaw; else delete t.yaw;
  const at = TOWER_FEET.map(([sx, sz]) => towerCorner(t, sx * A, sz * A));
  const ground = at.map(([fx, fz]) => G.at(fx, fz)), base = Math.max(...ground, G.at(x, z)) + 0.9;
  t.y = base;
  const f = yaw ? frameAbout(yaw, x, z) : null, fr = f ? (D.frames ||= []).push(f) - 1 : -1;
  TOWER_FEET.forEach(([sx, sz], k) => {
    const lx = x + sx * A, lz = z + sz * A, { fr: _f, lmin: _a, lmax: _b, ...b } = D.boxes[t.feet[k]];
    const lmin = [lx - 0.85, ground[k] - 0.6, lz - 0.85], lmax = [lx + 0.85, base, lz + 0.85];
    if (!f) { boxes.set(b.id, { ...b, min: lmin, max: lmax }); return; }
    const [min, max] = worldBounds(f, lmin, lmax);
    boxes.set(b.id, { ...b, lmin, lmax, min, max, fr });
  });
  towerStanding(t).forEach((q, k) => { const b = D.boxes[t.parts[k]]; boxes.set(b.id, { ...b, min: q.slice(0, 3), max: q.slice(3) }); });
  const p = [0, 0, 0, 0, 0];
  t.lay.forEach((secs, dir) => {
    const ids = t.fallen[dir];
    let j = 0;
    for (const s of secs) {
      for (let u = 0; u <= s.y1 - s.y0 + 0.25; u += 0.5) { towerLay(t, dir, s.y0 + Math.min(u, s.y1 - s.y0 - 1e-3), p, true); s.g.push(Math.max(G.at(p[0], p[1]), WATER_LEVEL - 0.8)); }
      for (let u = TOWER.seg / 2; u < s.y1 - s.y0; u += TOWER.seg) {
        const y = s.y0 + u, hw = Math.max(0.3, towerHalf(y)), h = hw * 0.95 + 0.3, b = D.boxes[ids[j++]];
        towerLay(t, dir, y, p);
        boxes.set(b.id, { ...b, min: [p[0] - h, p[2] - 0.3, p[1] - h], max: [p[0] + h, p[2] + 2 * hw, p[1] + h] });
      }
    }
  });
  return { t, boxes, feet: new Set(t.feet) };
}
// A sandbag wall turned by deg about (px, pz) and moved by at: its arc turned (bagWallPoint draws the bags along it)
// and each segment's box worked out round its stretch of the arc again, as shared/map.js bagWall does
function bagsAt(D, wi, deg, px, pz, at, dy) {
  const w0 = D.bagWalls[wi], phi = -deg * Math.PI / 180, c = Math.cos(phi), s = Math.sin(phi), boxes = new Map();
  const w = { ...w0, ox: px + c * (w0.ox - px) - s * (w0.oz - pz) + at.dx, oz: pz + s * (w0.ox - px) + c * (w0.oz - pz) + at.dz, a0: w0.a0 + phi, y: w0.y + dy };
  for (const g of w.segs) {
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const t of [0, 0.5, 1]) for (const off of [-0.3, 0.3]) {
      const [x, z] = bagWallPoint(w, g.s0 + t * (g.s1 - g.s0), off);
      x0 = Math.min(x0, x); z0 = Math.min(z0, z); x1 = Math.max(x1, x); z1 = Math.max(z1, z);
    }
    const b = D.boxes[g.id];
    boxes.set(g.id, { ...b, min: [x0, b.min[1] + dy, z0], max: [x1, b.max[1] + dy, z1] });
  }
  return { w, boxes };
}
// a light, telephone pole, fence panel or coil of wire carried by f (the turn about its pivot, then the move) and lifted by dy: its boxes
// where they stand then, and its list entries turned
function slimAt(D, o, f, dy) {
  const boxes = new Map(), entries = [], yawOf = new Map();
  const go = (e) => ({ ...e, x: toWorldX(f, e.x, e.z), y: e.y + dy, z: toWorldZ(f, e.x, e.z) }), way = (u, v) => [f.c * u - f.s * v, f.s * u + f.c * v];
  for (const i of o.lists.props ?? []) { const p = D.props[i], yaw = p.yaw + f.yaw; entries.push(['props', i, { ...go(p), yaw: Math.atan2(Math.sin(yaw), Math.cos(yaw)) }]); if (p.t === 'fence') yawOf.set(p.boxId, [entries.at(-1)[2], yaw]); }
  for (const i of o.lists.fences ?? []) { const e = go(D.fences[i]); [e.ux, e.uz] = way(e.ux, e.uz); entries.push(['fences', i, e]); }
  for (const i of o.lists.lamps ?? []) { const l = go(D.lamps[i]); [l.ax, l.az] = way(l.ax, l.az); entries.push(['lamps', i, l]); }
  for (const id of o.boxes) {
    const b = D.boxes[id], panel = yawOf.get(id);
    if (panel) { boxes.set(id, { ...b, ...fenceBox(panel[0].x, panel[0].y, panel[0].z, panel[1]) }); continue; }
    const cx = (b.min[0] + b.max[0]) / 2, cz = (b.min[2] + b.max[2]) / 2, dx = toWorldX(f, cx, cz) - cx, dz = toWorldZ(f, cx, cz) - cz;
    boxes.set(id, { ...b, min: [b.min[0] + dx, b.min[1] + dy, b.min[2] + dz], max: [b.max[0] + dx, b.max[1] + dy, b.max[2] + dz] });
  }
  return { boxes, entries };
}
// a box turned by a placed thing's frame: its own box (lifted by dy) kept local, its world bounds worked out
function framed(b, p) {
  const lmin = [b.min[0], b.min[1] + p.T.dy, b.min[2]], lmax = [b.max[0], b.max[1] + p.T.dy, b.max[2]], [min, max] = worldBounds(p.f, lmin, lmax);
  return { ...b, lmin, lmax, min, max };
}
// a box that has a frame already (a block of the castle's walls, running any way), carried by a quarter turn and a move: its frame is
// carried with it, a new one for the boxes moved together that shared it (frames: old index -> new)
function carriedBox(D, b, T, frames) {
  if (b.fr === undefined) return boxTo(b, T);
  if (!frames.has(b.fr)) {
    const f = D.frames[b.fr], [ox, oz] = point(f.ox, f.oz, T), [c, s] = spin(f.c, f.s, T.turns), yaw = f.yaw + T.turns * Math.PI / 2;
    frames.set(b.fr, D.frames.push({ ...f, ox, oz, c, s, yaw: Math.atan2(Math.sin(yaw), Math.cos(yaw)) }) - 1);
  }
  const fr = frames.get(b.fr), lmin = [b.lmin[0], b.lmin[1] + T.dy, b.lmin[2]], lmax = [b.lmax[0], b.lmax[1] + T.dy, b.lmax[2]], [min, max] = worldBounds(D.frames[fr], lmin, lmax);
  return { ...b, fr, lmin, lmax, min, max };
}
// from(o): the ground a thing stands on at home (edits.ver 4: the base's own; before, whatever the ground there had since become)
export function moveThings(D, moves, { away, live, refuse, H0, hung = true, from = null }) {
  if (!moves.length) return;
  const { bury, drop } = away, G0 = ground(D, H0), G = ground(D, D.heights);
  const moving = new Set(moves.flatMap(({ o }) => o.boxes));
  const dormant = new Set(D.dormant), trunk = new Set(D.trees.map((t) => t.boxId));
  const SCATTER = ['fern', 'log', 'stump', 'rock_a', 'rock_b', 'rock_c'];
  // the small signature props (milestones, shrines, benches...: a seeded level has them along every road) make way
  // for what's moved onto them like the scatter does; the big ones (chapel, windmill, lighthouse...) stand
  const WAYSIDE = ['milestone', 'shrine', 'bench', 'trough', 'firewood', 'clay_jars', 'lobster_pots', 'market_stall', 'hay_cart', 'rowboat', 'summit_cross'];
  const GIVES = [...SCATTER, ...WAYSIDE];
  const scatter = new Set([...trunk, ...D.props.filter((p) => p.support < 0 && GIVES.includes(p.t) && p.boxId >= 0).map((p) => p.boxId)]);
  // foliage and stones (trees, bushes, ferns, logs, stumps, rocks) give way to anything else moved onto them
  const foliage = (o) => o.kind === 'tree' || o.kind === 'bush' || (o.kind === 'prop' && (o.lists.props ?? []).every((i) => SCATTER.includes(D.props[i]?.t)));
  const standing = D.boxes.filter((b) => !moving.has(b.id) && !bury.has(b.id) && !dormant.has(b.id));
  const placed = [];

  for (const { o, at } of moves) {
    const rule = MOVES[o.kind], what = o.label.toLowerCase(), plot = o.kind === 'field' ? D.plots[o.lists.plots[0]] : null;
    const [px, pz] = plot ? [plot.x, plot.z] : pivotOf(o, rule.step);   // (a field turns about its own middle)
    // a container turns to any angle (at.deg): a quarter turn is a turn as for the rest, anything between gets a frame
    const deg = at.deg ?? (at.turns ?? 0) * 90, quarter = deg % 90 === 0;
    const T = { turns: quarter ? deg / 90 : 0, px, pz, dx: quarter ? at.dx : 0, dz: quarter ? at.dz : 0, dy: 0 };
    // (a light, a pole, a fence panel and a coil of wire turn as data: a round foot, a box worked out again round it, or none)
    const t0 = o.kind === 'prop' && o.lists.props?.length === 1 ? D.props[o.lists.props[0]].t : '', slim = o.kind === 'lamp' || ['fence', 'wire', 'tpole'].includes(t0);
    const f = quarter || slim || o.kind !== 'prop' ? null : frameAbout(deg * Math.PI / 180, px, pz, at.dx, at.dz);   // (sandbags and fields turn as data)
    const spin = !quarter || o.kind === 'bags' || o.kind === 'field' ? deg : 0;   // turned by its own data, not by the quarter-turn path
    if (spin) { T.turns = 0; T.dx = at.dx; T.dz = at.dz; }
    const home = [o.x0, o.z0, o.x1, o.z1], [a, b] = point(home[0], home[1], T), [c, d] = point(home[2], home[3], T);
    const r = f ? (([lo, hi]) => [lo[0], lo[2], hi[0], hi[2]])(worldBounds(f, [home[0], 0, home[1]], [home[2], 0, home[3]])) : [Math.min(a, c), Math.min(b, d), Math.max(a, c), Math.max(b, d)];
    if (r.some((v) => Math.abs(v) > D.playBound - 1)) refuse(`${what}: outside the battlefield`);
    const mt = o.kind === 'mast' ? D.towers[o.lists.towers[0]] : null;   // (a mast: its middle, not the reach of its fall paths)
    const cx = mt ? mt.x : (o.x0 + o.x1) / 2, cz = mt ? mt.z : (o.z0 + o.z1) / 2;

    if (rule.carry) {
      // the ground under it, and a margin, copied whole cells across; blended back over RING
      const src = grow(home, MARGIN), dst = grow(r, MARGIN), si = Math.round(at.dx / CELL), sj = Math.round(at.dz / CELL);
      const blocked = standing.find((q) => !scatter.has(q.id) && meets([q.min[0], q.min[2], q.max[0], q.max[2]], grow(dst, RING)) && !meets([q.min[0], q.min[2], q.max[0], q.max[2]], grow(src, RING)));
      if (blocked) refuse(`${what}: ${blocked.building >= 0 ? 'a building' : 'something'} stands where it would go`);
      if (o.kind !== 'jetty' && D.roadPts.some(([x, z]) => x > dst[0] && x < dst[2] && z > dst[1] && z < dst[3] && !(x > src[0] && x < src[2] && z > src[1] && z < src[3]))) refuse(`${what}: a road runs where it would go`);
      const N = D.res + 1;
      G0.verts(grow(dst, RING + D.cell), (k, x, z, i, j) => {
        const outside = Math.max(dst[0] - x, 0, x - dst[2], dst[1] - z, 0, z - dst[3]);
        if (outside > RING) return;
        const fi = i - si, fj = j - sj;
        if (fi < 0 || fj < 0 || fi > D.res || fj > D.res) return;
        const t = Math.min(1, outside / RING), w = 1 - t * t * (3 - 2 * t);
        D.heights[k] += (H0[fj * N + fi] - D.heights[k]) * w;
      });
      if (o.kind === 'jetty' ? false : Math.min(...[[r[0], r[1]], [r[2], r[3]], [cx + at.dx, cz + at.dz]].map(([x, z]) => G.at(x, z))) < 0.3) refuse(`${what}: in the water`);
    } else {
      T.dy = G0.at(cx + at.dx, cz + at.dz) - (from ? from(o, cx, cz) : G0.at(cx, cz));
      if (G0.at(cx + at.dx, cz + at.dz) < 0.3) refuse(`${what}: in the water`);
      if (t0 !== 'wire' && !['wire', 'lamp', 'field'].includes(o.kind) && live.roadDist(cx + at.dx, cz + at.dz) < ROAD_HALF) refuse(`${what}: on a road`);
      if (live.pavedDist(cx + at.dx, cz + at.dz) < -0.5 && o.kind === 'tree') refuse(`${what}: on paving`);
    }
    const p = { o, T, r, f, carry: !!rule.carry, deg: spin, px, pz };
    if (slim && !quarter) p.slim = slimAt(D, o, frameAbout(deg * Math.PI / 180, px, pz, at.dx, at.dz), T.dy);
    if (o.kind === 'mast') p.mast = mastAt(D, o.lists.towers[0], cx + at.dx, cz + at.dz, G, deg);
    if (o.kind === 'bags' && spin) p.bags = bagsAt(D, o.lists.bagWalls[0], spin, px, pz, at, T.dy);
    placed.push(p);
  }

  // nothing solid where something solid now stands (scatter under the moved structures makes way)
  for (const p of placed) {
    for (const id of p.o.boxes) {
      if (p.mast && !p.mast.feet.has(id)) continue;   // (a mast: its feet; the lattice stands above, its fall paths lie dormant)
      const b = p.mast?.boxes.get(id) ?? p.bags?.boxes.get(id) ?? p.slim?.boxes.get(id) ?? (p.f ? framed(D.boxes[id], p) : boxTo(D.boxes[id], p.T)), rb = [b.min[0] + 0.02, b.min[2] + 0.02, b.max[0] - 0.02, b.max[2] - 0.02];
      const over = (q) => meets([q.min[0], q.min[2], q.max[0], q.max[2]], rb) && q.max[1] > b.min[1] + 0.05 && q.min[1] < b.max[1] - 0.05
        && (q.fr === undefined || !D.frames?.[q.fr] || framedOverlaps(D.frames[q.fr], q, ...rb));   // (a turned house's wall: itself, not the square round it)
      const yields = p.carry || !foliage(p.o);
      const hit = standing.find((q) => !(yields && scatter.has(q.id)) && !bury.has(q.id) && q.kind !== KIND.FENCE && over(q));
      if (hit) refuse(`${p.o.label.toLowerCase()}: ${hit.building >= 0 ? 'a building' : hit.kind === KIND.TRUNK ? 'a tree or a post' : 'something'} is in the way`);
      if (yields && !p.carry) (p.under ??= []).push(rb);   // (what's under it makes way, below)
    }
    if (p.mast && p.under) p.under = [[Math.min(...p.under.map((q) => q[0])), Math.min(...p.under.map((q) => q[1])), Math.max(...p.under.map((q) => q[2])), Math.max(...p.under.map((q) => q[3]))]];   // (a mast: the whole square between its feet)
    if (p.under) {   // foliage and stones under a mast, a lamp, a crate...: taken away
      const on = (x, z, m) => p.under.some((q) => x > q[0] - m && x < q[2] + m && z > q[1] - m && z < q[3] + m);
      D.trees.forEach((t, i) => { if (!drop.trees.has(i) && !moving.has(t.boxId) && on(t.x, t.z, 0.4)) { drop.trees.add(i); bury.add(t.boxId); } });
      D.bushes.forEach((u, i) => { if (!drop.bushes.has(i) && on(u.x, u.z, 0.3)) drop.bushes.add(i); });
      D.props.forEach((q, i) => { if (!drop.props.has(i) && q.support < 0 && GIVES.includes(q.t) && !moving.has(q.boxId) && on(q.x, q.z, 0.3)) { drop.props.add(i); if (q.boxId >= 0) bury.add(q.boxId); } });
    }
    if (p.carry) {   // trees and scatter where it lands make way
      const zone = grow(p.r, 1);
      const clear = (k, list, ids) => list.forEach((e, i) => { if (!drop[k].has(i) && e.x > zone[0] && e.x < zone[2] && e.z > zone[1] && e.z < zone[3] && !moving.has(ids(e))) { drop[k].add(i); const id = ids(e); if (id >= 0) bury.add(id); } });
      clear('trees', D.trees, (t) => t.boxId);
      clear('bushes', D.bushes, () => -1);
      clear('props', D.props.map((q) => (q.support < 0 && scatter.has(q.boxId) || q.t === 'fern' ? q : { x: 1e9, z: 1e9 })), (q) => q.boxId ?? -1);
    }
  }

  // round what carried its ground, trees and scatter follow the ground as it is now
  const rings = placed.filter((p) => p.carry).map((p) => grow(p.r, MARGIN + RING + D.cell));
  if (rings.length) {
    const lifted = new Set();
    const follow = (k, list, idsOf) => list.forEach((e, i) => {
      if (drop[k].has(i) || !rings.some((q) => e.x > q[0] && e.x < q[2] && e.z > q[1] && e.z < q[3])) return;
      const ids = idsOf(e).filter((id) => id >= 0 && !moving.has(id));
      if (idsOf(e).some((id) => moving.has(id))) return;
      const dy = G.at(e.x, e.z) - G0.at(e.x, e.z);
      if (!dy) return;
      e.y += dy;
      for (const id of ids) if (!lifted.has(id)) { lifted.add(id); D.boxes[id].min[1] += dy; D.boxes[id].max[1] += dy; }
    });
    follow('trees', D.trees, (t) => [t.boxId]);
    follow('bushes', D.bushes, () => []);
    D.props.forEach((p, i) => { if (p.support < 0 && (scatter.has(p.boxId) || p.t === 'fern')) follow('props', [Object.assign(p)], () => [p.boxId]); });
  }

  // carried
  for (const p of placed) {
    const { o, T, f } = p;
    if (p.mast) { for (const [id, b] of p.mast.boxes) D.boxes[id] = b; D.towers[o.lists.towers[0]] = p.mast.t; continue; }
    if (p.bags) { for (const [id, b] of p.bags.boxes) D.boxes[id] = b; D.bagWalls[o.lists.bagWalls[0]] = p.bags.w; continue; }
    if (p.slim) { for (const [id, b] of p.slim.boxes) D.boxes[id] = b; for (const [k, i, e] of p.slim.entries) D[k][i] = e; continue; }
    if (o.kind === 'field') {   // its rectangle moved and turned about its middle
      const i = o.lists.plots[0], q = D.plots[i], yaw = p.deg * Math.PI / 180, c = Math.cos(yaw), s = -Math.sin(yaw);
      D.plots[i] = Object.assign(Object.create(Object.getPrototypeOf(q)), q, { x: q.x + T.dx, z: q.z + T.dz, ux: c * q.ux - s * q.uz, uz: s * q.ux + c * q.uz });
      for (const k of Object.getOwnPropertySymbols(q)) D.plots[i][k] = q[k];
      continue;
    }
    if (f) {   // turned off the quarters: its box framed (a frame of its own), its prop carried out by the frame
      const fr = (D.frames ||= []).push(f) - 1;
      for (const id of o.boxes) D.boxes[id] = { ...framed(D.boxes[id], p), fr };
      for (const i of o.lists.props ?? []) {
        const was = D.props[i], q = { ...was, x: toWorldX(f, was.x, was.z), y: was.y + T.dy, z: toWorldZ(f, was.x, was.z), yaw: Math.atan2(Math.sin(was.yaw + f.yaw), Math.cos(was.yaw + f.yaw)) };
        D.props[i] = q;
        const b = was.boxId >= 0 && D.boxes[was.boxId];
        if (b && b.propObj === was) b.propObj = q;   // a box knows its prop as that very object
      }
      continue;
    }
    const L = o.lists, mv = (e) => { const [x, z] = point(e.x, e.z, T); e.x = x; e.z = z; if (e.y !== undefined) e.y += T.dy; };
    const frames = new Map();
    for (const id of o.boxes) D.boxes[id] = carriedBox(D, D.boxes[id], T, frames);
    for (const i of L.trees ?? []) mv(D.trees[i]);
    for (const i of L.bushes ?? []) mv(D.bushes[i]);
    for (const i of L.ammo ?? []) mv(D.ammo[i]);
    for (const i of L.posts ?? []) mv(D.posts[i]);
    for (const k of ['fences', 'wires']) for (const i of L[k] ?? []) { const e = D[k][i]; mv(e); [e.ux, e.uz] = spin(e.ux, e.uz, T.turns); }
    for (const i of L.props ?? []) { const was = D.props[i]; D.props[i] = propTo(was, T); const b = was.boxId >= 0 && D.boxes[was.boxId]; if (b && b.propObj === was) b.propObj = D.props[i]; }
    for (const i of L.lamps ?? []) D.lamps[i] = lampTo(D.lamps[i], T);
    for (const i of L.bagWalls ?? []) { const w = D.bagWalls[i]; [w.ox, w.oz] = point(w.ox, w.oz, T); w.y += T.dy; }
    for (const i of L.jetties ?? []) { const j = D.jetties[i]; j.a = point(...j.a, T); j.b = point(...j.b, T); }
    const P = (e) => { if (e) mv(e); };
    if (o.special === 'oil') { const O = landmarks(D.oil)[o.index]; [...O.derricks, ...O.tanks, ...O.pumps].forEach(P); for (const p of O.pipes) p.pts = p.pts.map(([x, y, z]) => { const [a, b] = point(x, z, T); return [a, y, b]; }); }
    if (o.special === 'fort') { const F = landmarks(D.fort)[o.index]; P(F); [...F.towers, ...F.stairs, ...F.gates, ...F.gates.flatMap((g) => g.doors)].forEach(P); }
    if (o.special === 'radar') { const R = landmarks(D.radar)[o.index]; P(R.dome); P(R.dish); R.aerials.forEach(P); }
  }
  D.powerSpans = D.powerSpans.filter((s) => !s.boxes.some((id) => moving.has(id) && !(hung && D.boxes[id].prop === 'tpole')));
}
