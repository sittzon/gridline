// Everything but houses moved: small things settle on the ground where they're put; the oil field, fort, radar
// station and jetties take the ground they stand on with them, copied cell for cell (so they move in whole cells),
// and the land they leave stays as it is. Masts and cable cars don't move: their fall paths and pylon clearances were
// worked out over the land round them. A wire hung on something moved comes down.
import { ROAD_HALF, KIND } from '../../shared/map.js';
import { boxTo, propTo, lampTo, point } from '../../shared/placed.js';
import { frameAbout, worldBounds, toWorldX, toWorldZ } from '../../shared/frames.js';

const CELL = 2.5;
// how each kind moves: step (metres), turns (quarter turns: things with axis-aligned colliders), carry (its ground)
export const MOVES = {
  tree: { step: 0.25 }, bush: { step: 0.25 }, wire: { step: 0.25 }, lamp: { step: 0.25 },
  prop: { step: 0.25, turns: true }, structure: { step: 0.25, turns: true }, bags: { step: 0.25 },
  oil: { step: CELL, carry: true }, fort: { step: CELL, carry: true }, radar: { step: CELL, carry: true }, jetty: { step: CELL, carry: true },
};
const RING = 6, MARGIN = 4;
const spin = (x, z, k) => (k === 1 ? [z, -x] : k === 2 ? [-x, -z] : k === 3 ? [-z, x] : [x, z]);
const meets = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
const grow = (r, m) => [r[0] - m, r[1] - m, r[2] + m, r[3] + m];

export const pivotOf = (o, step) => [Math.round((o.x0 + o.x1) / 2 / step) * step, Math.round((o.z0 + o.z1) / 2 / step) * step];

function grid(D, H) {
  const N = D.res + 1, C = D.cell, half = D.half, cl = (v) => Math.max(0, Math.min(D.res, v));
  return {
    at(x, z) {
      const gx = Math.max(0, Math.min(D.res - 1e-4, (x + half) / C)), gz = Math.max(0, Math.min(D.res - 1e-4, (z + half) / C));
      const i = Math.floor(gx), j = Math.floor(gz), fx = gx - i, fz = gz - j;
      const a = H[j * N + i], b = H[j * N + i + 1], c = H[(j + 1) * N + i], d = H[(j + 1) * N + i + 1];
      return fx + fz <= 1 ? a + (b - a) * fx + (c - a) * fz : d + (c - d) * (1 - fx) + (b - d) * (1 - fz);
    },
    vert(i, j) { return H[j * N + i]; },
    verts(r, fn) {
      for (let j = cl(Math.floor((r[1] + half) / C)); j <= cl(Math.ceil((r[3] + half) / C)); j++)
        for (let i = cl(Math.floor((r[0] + half) / C)); i <= cl(Math.ceil((r[2] + half) / C)); i++) fn(j * N + i, i, j, -half + i * C, -half + j * C);
    },
  };
}

// D: the map being compiled, after houses. moves: [{ o: the base object, at }]. Mutates D.
// a box turned by a placed thing's frame: its own box (lifted by dy) kept local, its world bounds worked out
function framed(b, p) {
  const lmin = [b.min[0], b.min[1] + p.T.dy, b.min[2]], lmax = [b.max[0], b.max[1] + p.T.dy, b.max[2]], [min, max] = worldBounds(p.f, lmin, lmax);
  return { ...b, lmin, lmax, min, max };
}
export function moveThings(D, moves, { away, live, refuse, H0 }) {
  if (!moves.length) return;
  const { bury, drop } = away, G0 = grid(D, H0), G = grid(D, D.heights);
  const moving = new Set(moves.flatMap(({ o }) => o.boxes));
  const dormant = new Set(D.dormant), trunk = new Set(D.trees.map((t) => t.boxId));
  const scatter = new Set([...trunk, ...D.props.filter((p) => p.support < 0 && ['fern', 'log', 'stump', 'rock_a', 'rock_b', 'rock_c'].includes(p.t) && p.boxId >= 0).map((p) => p.boxId)]);
  const standing = D.boxes.filter((b) => !moving.has(b.id) && !bury.has(b.id) && !dormant.has(b.id));
  const placed = [];

  for (const { o, at } of moves) {
    const rule = MOVES[o.kind], [px, pz] = pivotOf(o, rule.step), what = o.label.toLowerCase();
    // a container turns to any angle (at.deg): a quarter turn is a turn as for the rest, anything between gets a frame
    const deg = at.deg ?? (at.turns ?? 0) * 90, quarter = deg % 90 === 0;
    const T = { turns: quarter ? deg / 90 : 0, px, pz, dx: quarter ? at.dx : 0, dz: quarter ? at.dz : 0, dy: 0 };
    const f = quarter ? null : frameAbout(deg * Math.PI / 180, px, pz, at.dx, at.dz);
    const home = [o.x0, o.z0, o.x1, o.z1], [a, b] = point(home[0], home[1], T), [c, d] = point(home[2], home[3], T);
    const r = f ? (([lo, hi]) => [lo[0], lo[2], hi[0], hi[2]])(worldBounds(f, [home[0], 0, home[1]], [home[2], 0, home[3]])) : [Math.min(a, c), Math.min(b, d), Math.max(a, c), Math.max(b, d)];
    if (r.some((v) => Math.abs(v) > D.playBound - 1)) refuse(`${what}: outside the battlefield`);
    const cx = (o.x0 + o.x1) / 2, cz = (o.z0 + o.z1) / 2;

    if (rule.carry) {
      // the ground under it, and a margin, copied whole cells across; blended back over RING
      const src = grow(home, MARGIN), dst = grow(r, MARGIN), si = Math.round(at.dx / CELL), sj = Math.round(at.dz / CELL);
      const blocked = standing.find((q) => !scatter.has(q.id) && meets([q.min[0], q.min[2], q.max[0], q.max[2]], grow(dst, RING)) && !meets([q.min[0], q.min[2], q.max[0], q.max[2]], grow(src, RING)));
      if (blocked) refuse(`${what}: ${blocked.building >= 0 ? 'a building' : 'something'} stands where it would go`);
      if (o.kind !== 'jetty' && D.roadPts.some(([x, z]) => x > dst[0] && x < dst[2] && z > dst[1] && z < dst[3] && !(x > src[0] && x < src[2] && z > src[1] && z < src[3]))) refuse(`${what}: a road runs where it would go`);
      const N = D.res + 1;
      G0.verts(grow(dst, RING + D.cell), (k, i, j, x, z) => {
        const outside = Math.max(dst[0] - x, 0, x - dst[2], dst[1] - z, 0, z - dst[3]);
        if (outside > RING) return;
        const fi = i - si, fj = j - sj;
        if (fi < 0 || fj < 0 || fi > D.res || fj > D.res) return;
        const t = Math.min(1, outside / RING), w = 1 - t * t * (3 - 2 * t);
        D.heights[k] += (H0[fj * N + fi] - D.heights[k]) * w;
      });
      if (o.kind === 'jetty' ? false : Math.min(...[[r[0], r[1]], [r[2], r[3]], [cx + at.dx, cz + at.dz]].map(([x, z]) => G.at(x, z))) < 0.3) refuse(`${what}: in the water`);
    } else {
      T.dy = G0.at(cx + at.dx, cz + at.dz) - G0.at(cx, cz);
      if (G0.at(cx + at.dx, cz + at.dz) < 0.3) refuse(`${what}: in the water`);
      if (!['wire', 'lamp'].includes(o.kind) && live.roadDist(cx + at.dx, cz + at.dz) < ROAD_HALF) refuse(`${what}: on a road`);
      if (live.pavedDist(cx + at.dx, cz + at.dz) < -0.5 && o.kind === 'tree') refuse(`${what}: on paving`);
    }
    placed.push({ o, T, r, f, carry: !!rule.carry });
  }

  // nothing solid where something solid now stands (scatter under the moved structures makes way)
  for (const p of placed) {
    for (const id of p.o.boxes) {
      const b = p.f ? framed(D.boxes[id], p) : boxTo(D.boxes[id], p.T), rb = [b.min[0] + 0.02, b.min[2] + 0.02, b.max[0] - 0.02, b.max[2] - 0.02];
      const hit = standing.find((q) => (p.carry ? !scatter.has(q.id) : true) && q.kind !== KIND.FENCE && meets([q.min[0], q.min[2], q.max[0], q.max[2]], rb) && q.max[1] > b.min[1] + 0.05 && q.min[1] < b.max[1] - 0.05);
      if (hit) refuse(`${p.o.label.toLowerCase()}: ${hit.building >= 0 ? 'a building' : hit.kind === KIND.TRUNK ? 'a tree or a post' : 'something'} is in the way`);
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
    for (const id of o.boxes) D.boxes[id] = boxTo(D.boxes[id], T);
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
    if (o.special === 'oil') { const O = D.oil; [...O.derricks, ...O.tanks, ...O.pumps].forEach(P); for (const p of O.pipes) p.pts = p.pts.map(([x, y, z]) => { const [a, b] = point(x, z, T); return [a, y, b]; }); }
    if (o.special === 'fort') { const F = D.fort; P(F); [...F.towers, ...F.stairs, ...F.gates, ...F.gates.flatMap((g) => g.doors)].forEach(P); }
    if (o.special === 'radar') { const R = D.radar; P(R.dome); P(R.dish); R.aerials.forEach(P); }
  }
  D.powerSpans = D.powerSpans.filter((s) => !s.boxes.some((id) => moving.has(id)));
}
