// What the settlements' other kinds of building (shared/gen/kinds.js) have that a plain house hasn't, as trim.js's: each piece names the
// blocks it hangs off and goes with them, and below 2.4 m none stands out from a wall by more than masonry.js OUT. A row's stepped gables and
// attic windows; an inn's archways, gates, name, sign and dormers; a workshop's sawtooth roof, glazing bars, sliding door, chimney bands, and
// the machines inside with the line shaft and belts that drive them.
import { MAT } from './renderer.js';
import { BRICK, TORN } from './masonry.js';

const IRON = [0.09, 0.09, 0.09], STEEL = [0.3, 0.31, 0.31], TIMBER = [0.24, 0.17, 0.11], GOLD = [0.72, 0.55, 0.2], GLASS = [0.2, 0.24, 0.26], BELT = [0.2, 0.13, 0.08], SLATE = [0.24, 0.25, 0.28];
// a workshop's walls are bare brick: how the wall shader is told so (BOX_FS: the red of a torn block's colour)
export const bare = (b, c) => (b?.sort === 'works' ? [c[0] + TORN * BRICK, c[1], c[2]] : c);
const rnd = (a, b = 0) => { const v = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453; return v - Math.floor(v); };

// how far a gable roof comes out over the wall at its first end: a row's shows its gable to the street, and where that goes up in steps the
// roof ends behind it
const stepped = (b) => b.sort === 'row' && rnd(b.id, 3) < 0.5;
export const gableFront = (b) => (b.sort !== 'row' ? 0.3 : stepped(b) ? -0.34 : -0.02);

// letters as strokes on a 2 x 4 grid: [x0, y0, x1, y1]
const LETTERS = { A: [[0, 0, 0, 4], [2, 0, 2, 4], [0, 4, 2, 4], [0, 2, 2, 2]], U: [[0, 0, 0, 4], [2, 0, 2, 4], [0, 0, 2, 0]], B: [[0, 0, 0, 4], [0, 4, 1.7, 4], [0, 2, 2, 2], [0, 0, 2, 0], [2, 0, 2, 2], [1.7, 2, 1.7, 4]], E: [[0, 0, 0, 4], [0, 4, 2, 4], [0, 2, 1.6, 2], [0, 0, 2, 0]],
  R: [[0, 0, 0, 4], [0, 4, 2, 4], [0, 2, 2, 2], [2, 2, 2, 4], [0.8, 2, 2, 0]], G: [[0, 0, 0, 4], [0, 4, 2, 4], [0, 0, 2, 0], [2, 0, 2, 1.8], [1.1, 1.8, 2, 1.8]] };

// h: what trim.js hands over (slab, beam, boxAt, raw, stone, inside, facePt, jambs...), for a building in its own frame
export function kindTrim(map, b, h) {
  if (b.sort === 'row') row(b, h); else if (b.sort === 'inn') inn(b, h); else if (b.sort === 'works') works(map, b, h);
}

// a pane in a dark frame with a cross of bars, facing out from wall wi (or standing anywhere: at)
function pane(h, deps, at, w, v, col = GLASS) {   // at(u, y, o): u along, o out
  const bx = (u0, u1, y0, y1, o0, o1, c, mat) => { const p = at(u0, y0, o0), q = at(u1, y1, o1); h.boxAt(deps, p[0], p[1], p[2], q[0], q[1], q[2], c, mat); };
  bx(-w / 2, w / 2, 0, v, -0.02, 0.01, col, MAT.WINDOW);
  for (const s of [-1, 1]) bx(s * w / 2 - 0.035, s * w / 2 + 0.035, -0.03, v + 0.03, -0.03, 0.045, [0.6, 0.57, 0.5], MAT.TIMBER);
  for (const y of [0, v]) bx(-w / 2, w / 2, y - 0.035, y + 0.035, -0.03, 0.045, [0.6, 0.57, 0.5], MAT.TIMBER);
  bx(-0.018, 0.018, 0, v, -0.02, 0.03, [0.6, 0.57, 0.5], MAT.TIMBER); bx(-w / 2, w / 2, v * 0.55 - 0.018, v * 0.55 + 0.018, -0.02, 0.03, [0.6, 0.57, 0.5], MAT.TIMBER);
}

function row(b, h) {
  const g = b.gable; if (!g || b.cond === 2) return;
  // the gable over the street: a window in the attic, and on some the wall goes on up in steps, each under a coping
  const s = b.gables.find((q) => q.end === -1) ?? b.gables[0], deps = [s.lo, s.hi], half = g.span / 2, rise = g.rise + 0.12, z = b.z0, info = ((b.cond ?? 1) + 1) * 1000 + b.y0, steps = stepped(b);
  const face = (u, y, o) => [g.c + u, g.y + y, z - o];
  h.boxAt([s.lo], g.c - half, g.y - 0.26, z - 0.012, g.c + half, g.y + 0.01, z + 0.36, h.wallCol, MAT.PLASTER, info);   // (the edge of the roof's tiles under it)
  if (steps) {
    const n = Math.max(4, Math.round(rise / 0.42)), dy = rise / n;
    for (let k = 0; k < n; k++) {
      const w = (half + 0.1) * (1 - k / n) + 0.08, y0 = k * dy, y1 = (k + 1) * dy + 0.16, d = k < n / 2 ? [s.lo] : deps, in_ = (half + 0.1) * (1 - (k + 1) / n) + 0.08;
      h.boxAt(d, g.c - w, g.y + y0, z - 0.012, g.c + w, g.y + y1, z + 0.36, h.wallCol, MAT.PLASTER, info);
      for (const sd of k === n - 1 ? [0] : [-1, 1]) { const a = sd ? sd * (w + 0.05) : -w - 0.05, c = sd ? sd * in_ : w + 0.05; h.boxAt(d, g.c + a, g.y + y1, z - 0.06, g.c + c, g.y + y1 + 0.07, z + 0.41, h.stoneCol, MAT.RUIN, 3); }
    }
  }
  const w = Math.min(0.85, half * 0.4), y = 0.32, v = Math.min(0.95, rise * (1 - (w / 2 + 0.2) / half) - y);
  if (v > 0.4) {
    pane(h, deps, (u, yy, o) => face(u, y + yy, o + 0.02), w, v);
    h.boxAt(deps, g.c - w / 2 - 0.12, g.y + y - 0.13, z - 0.11, g.c + w / 2 + 0.12, g.y + y - 0.04, z + 0.02, h.stoneCol, MAT.RUIN, 3);
  }
  if (!steps && rise > 1.7) {   // a hoist beam under the peak, for what never went up the stairs
    h.boxAt(deps, g.c - 0.08, g.y + rise - 0.62, z - 0.95, g.c + 0.08, g.y + rise - 0.44, z + 0.1, TIMBER, MAT.TIMBER);
    h.boxAt(deps, g.c - 0.05, g.y + rise - 0.84, z - 0.88, g.c + 0.05, g.y + rise - 0.62, z - 0.78, IRON, MAT.METAL);
  }
}

function inn(b, h) {
  const { slab, beam, raw, stone, inside, facePt, jambs, wallCol } = h, y0 = b.y0, info = ((b.cond ?? 1) + 1) * 1000 + y0;
  // the carriageway's arches, and its gates standing open against the walls inside
  for (const [wi, a0, a1] of b.ways || []) {
    const am = (a0 + a1) / 2, L = a1 - a0, top = inside(wi, am, y0 + 3.4), spring = y0 + 2.45, ra = 0.66; jambs(wi, a0, a1, y0 + 0.04, spring, 0.06);
    if (top < 0) continue;
    const N = 9;
    for (let i = 0; i < N; i++) {   // the corners over the arch
      const t0 = i / N * Math.PI / 2, t1 = (i + 1) / N * Math.PI / 2, ya = spring + ra * Math.sin(t0), yb = spring + ra * Math.sin(t1), fill = L / 2 * (1 - Math.cos((t0 + t1) / 2)) + 0.01;
      for (const sd of [-1, 1]) slab([top], wi, sd < 0 ? a0 : a1 - fill, sd < 0 ? a0 + fill : a1, ya, yb + 0.004, -b.t + 0.005, -0.005, wallCol, MAT.PLASTER, info);
    }
    slab([top], wi, a0, a1, spring + ra, y0 + 3.21, -b.t + 0.005, -0.005, wallCol, MAT.PLASTER, info);
    const K = 13, nrm = wi < 2 ? [0, 0, 1] : [1, 0, 0];
    for (let i = 0; i < K; i++) {
      const key = i === K >> 1, deep = key ? 0.36 : i % 2 ? 0.24 : 0.3, o = key ? 0.11 : 0.06, e = 0.47 / K * Math.PI, c = Math.PI * (i + 0.5) / K, s = 0.86 + 0.22 * rnd(i, b.id);
      const p = (t) => facePt(wi, am - Math.cos(t) * (L / 2 + deep / 2 - 0.02), spring + Math.sin(t) * (ra + deep / 2 - 0.02), o / 2 - 0.02);
      beam([top], p(c - e), p(c + e), o + 0.04, deep, h.stoneCol.map((v) => v * s), MAT.RUIN, nrm, 3);
    }
    if (wi === 0) for (const sd of [-1, 1]) {
      const u = sd < 0 ? Math.min(a0, a1) : Math.max(a0, a1), wall = u < (b.x0 + b.x1) / 2 === sd < 0 ? inside(sd < 0 ? 2 : 3, b.z0 + 1.2, y0 + 1.6) : b.partition?.ids[0] ?? -1;
      const face = wall === b.partition?.ids[0] ? b.partition.c - sd * 0.1 : sd < 0 ? b.x0 + b.t : b.x1 - b.t;
      if (wall < 0) continue;
      const g = (za, zb, ya, yb, o0, o1, c) => h.boxAt([wall], face - sd * o0, y0 + ya, b.z0 + za, face - sd * o1, y0 + yb, b.z0 + zb, c, MAT.TIMBER);
      g(0.5, 2.05, 0.12, 2.75, 0.03, 0.09, [0.2, 0.27, 0.2]); for (const y of [0.4, 1.4, 2.4]) g(0.55, 2.0, y - 0.08, y + 0.08, 0.09, 0.12, [0.15, 0.2, 0.15]);
    }
  }
  // its name over the windows, on a painted board, and a sign on an iron arm
  const gate = b.ways?.find(([wi]) => wi === 0); if (!gate) return;
  const low = gate[1] < (b.x0 + b.x1) / 2, a0 = low ? gate[2] + 1.35 : b.x0 + 0.5, a1 = low ? b.x1 - 0.5 : gate[1] - 1.35, y = y0 + 2.58, W = a1 - a0, col = [[0.09, 0.2, 0.15], [0.26, 0.07, 0.06], [0.08, 0.13, 0.24]][b.id % 3];
  for (let u = a0; u < a1 - 0.05; u += 0.8) { const e = Math.min(a1, u + 0.8), id = inside(0, (u + e) / 2, y + 0.3); if (id >= 0) { slab([id], 0, u, e, y, y + 0.56, 0, 0.05, col, MAT.TIMBER); for (const v of [0.02, 0.5]) slab([id], 0, u, e, y + v, y + v + 0.035, 0.05, 0.065, GOLD, MAT.TIMBER); } }
  const word = 'AUBERGE', S = 0.078, pitch = Math.min(0.42, (W - 0.6) / word.length), u0 = (a0 + a1) / 2 - (pitch * word.length - 0.12) / 2;
  [...word].forEach((q, i) => {   // (seen from the street, x runs to the left: the letters run down it)
    const at = (x, v) => { const u = u0 + pitch * (word.length - 1 - i) + (2 - x) * S; return facePt(0, u, y + 0.125 + v * S, 0.062); }, mid = facePt(0, u0 + pitch * (word.length - 1 - i) + S, 0, 0)[0], id = inside(0, mid, y + 0.3);
    if (id >= 0) for (const [x, v, x1, v1] of LETTERS[q]) { const p = at(x, v), r = at(x1, v1), e = 0.022, d = Math.hypot(r[0] - p[0], r[1] - p[1]), X = (r[0] - p[0]) / d * e, Y = (r[1] - p[1]) / d * e; beam([id], [p[0] - X, p[1] - Y, p[2]], [r[0] + X, r[1] + Y, r[2]], 0.02, 0.045, GOLD, MAT.TIMBER, [0, 0, 1]); }
  });
  const sa = low ? gate[2] + 0.5 : gate[1] - 0.5, sy = y0 + 4.3, id = inside(0, sa, sy);
  if (id >= 0) {
    slab([id], 0, sa - 0.022, sa + 0.022, sy, sy + 0.045, 0, 1.25, IRON, MAT.METAL); beam([id], facePt(0, sa, sy - 0.6, 0.01), facePt(0, sa, sy, 0.75), 0.025, 0.025, IRON, MAT.METAL); beam([id], facePt(0, sa, sy + 0.55, 0.01), facePt(0, sa, sy + 0.03, 1.1), 0.02, 0.02, IRON, MAT.METAL);
    for (const o of [0.4, 1.08]) slab([id], 0, sa - 0.008, sa + 0.008, sy - 0.16, sy, o, o + 0.016, IRON, MAT.METAL);
    slab([id], 0, sa - 0.025, sa + 0.025, sy - 1.0, sy - 0.16, 0.3, 1.2, col, MAT.TIMBER);
    for (const [o0, o1, v0, v1] of [[0.28, 1.22, -1.02, -0.96], [0.28, 1.22, -0.2, -0.14], [0.28, 0.34, -1.0, -0.16], [1.16, 1.22, -1.0, -0.16], [0.6, 0.86, -0.78, -0.4], [0.86, 0.95, -0.7, -0.66], [0.91, 0.95, -0.7, -0.5], [0.86, 0.95, -0.54, -0.5]]) slab([id], 0, sa - 0.034, sa + 0.034, sy + v0, sy + v1, o0, o1, GOLD, MAT.TIMBER);   // (a tankard)
    slab([id], 0, sa - 0.038, sa + 0.038, sy - 0.43, sy - 0.36, 0.57, 0.89, [0.8, 0.77, 0.68], MAT.TIMBER);
  }
  // dormers, front and back, over the windows upstairs
  const g = b.gable; if (!g || g.hip) return;
  const half = g.span / 2 + 0.35, rise = g.rise + 0.12, slope = rise / half, n = Math.max(2, Math.floor((b.x1 - b.x0) / 4.5));
  for (const sd of [-1, 1]) for (let i = 0; i < n; i++) {
    const u = b.x0 + (b.x1 - b.x0) * (i + 0.5) / n, near = b.gables.filter((q) => q.u1 > u - 0.8 && q.u0 < u + 0.8).flatMap((q) => [q.lo, q.hi]), s0 = 1.1, hh = 1.2, y1 = slope * s0 + hh, s1 = Math.min(half - 0.2, (y1 + 0.55) / slope), W2 = 0.62;
    const v = (s) => g.c + sd * (half - s), c = bare(b, wallCol);
    h.boxAt(near, u - W2, g.y + slope * s0 - 0.25, v(s0), u + W2, g.y + y1, v(Math.min(s1, y1 / slope)), c, MAT.PLASTER, info);
    raw(near, u, g.y + y1 + 0.3 - 0.01, (v(s0 - 0.18) + v(s1)) / 2, 0, -Math.PI / 2, 2 * W2 + 0.4, s1 - s0 + 0.18, 0.62, h.tile, MAT.ROOF, 10 + b.cond, 1);
    raw(near, u, g.y + y1 + 0.26, v(s0 + 0.02), 0, -Math.PI / 2, 2 * W2, 0.1, 0.52, wallCol, MAT.PLASTER, info, 1);
    pane(h, near, (a, yy, o) => [u + a, g.y + slope * s0 + 0.16 + yy, v(s0) + sd * (o + 0.01)], 0.78, 0.86);
  }
}

function works(map, b, h) {
  const { slab, beam, boxAt, inside } = h, y0 = b.y0, S = b.saw, info = ((b.cond ?? 1) + 1) * 1000 + y0, brick = bare(b, h.wallCol), z0 = b.z0, z1 = b.z1, t = b.t;
  // the teeth: a slated slope up to a wall of glass, brick at the ends course by course under the slates
  for (const T of S?.teeth || []) {
    const up = Math.sign(T.u1 - T.u0), L = Math.abs(T.u1 - T.u0), y = S.y, at = (s) => T.u0 + up * L * s, zm = (z0 + z1) / 2, wide = z1 - z0;
    for (const [s0, s1, out, deps] of [[0.02, 0.3, -0.02, [T.lo]], [0.3, 0.5, 0.1, [T.lo]], [0.5, 1.04, 0.1, [T.lo, T.hi]]]) beam(deps, [at(s0), y + S.rise * s0 + 0.05, zm], [at(s1), y + S.rise * s1 + 0.05, zm], wide + out, 0.16, SLATE, MAT.ROOF, [0, 0, 1], 11 + b.cond);
    for (let y1 = 0; y1 < S.rise - 0.1; y1 += 0.15) for (const z of [z0 + 0.02, z1 - 0.3]) boxAt(y1 < S.rise / 2 ? [T.lo] : [T.lo, T.hi], at(Math.min(0.97, (y1 + 0.02) / S.rise)), y + y1, z, at(0.985), y + Math.min(S.rise, y1 + 0.15), z + 0.28, brick, MAT.PLASTER, info);
    const g = (za, zb, ya, yb, o0, o1, c, mat, deps = [T.lo, T.hi], i = 0) => boxAt(deps, at(1) + up * o0, y + ya, za, at(1) + up * o1, y + yb, zb, c, mat, i);
    g(z0 + 0.3, z1 - 0.3, 0, 0.32, -0.2, 0, brick, MAT.PLASTER, [T.lo], info); g(z0 + 0.3, z1 - 0.3, 0.32, S.rise - 0.02, -0.07, -0.04, [0.17, 0.21, 0.22], MAT.WINDOW);
    const n = Math.round((z1 - z0 - 0.6) / 0.62);
    for (let k = 0; k <= n; k++) { const z = z0 + 0.3 + (z1 - z0 - 0.6) * k / n; g(z - (k % 3 ? 0.016 : 0.04), z + (k % 3 ? 0.016 : 0.04), 0.3, S.rise, -0.05, k % 3 ? 0 : 0.03, STEEL, MAT.METAL); }
    for (const v of [0.34, 0.86, 1.38]) g(z0 + 0.3, z1 - 0.3, v - 0.016, v + 0.016, -0.05, 0, STEEL, MAT.METAL);
  }
  // iron bars in the wide windows
  for (const id of b.glassIds || []) {
    const q = h.boxes[id]; if (q.sillId < 0) continue;
    const X = q.frameAxis === 'x', a0 = X ? q.min[0] : q.min[2], a1 = X ? q.max[0] : q.max[2], c = X ? (q.min[2] + q.max[2]) / 2 : (q.min[0] + q.max[0]) / 2, n = Math.round((a1 - a0) / 0.38);
    const bar = (u0, u1, ya, yb) => (X ? boxAt([q.sillId], u0, ya, c - 0.025, u1, yb, c + 0.025, IRON, MAT.METAL) : boxAt([q.sillId], c - 0.025, ya, u0, c + 0.025, yb, u1, IRON, MAT.METAL));
    for (let k = 1; k < n; k++) { const u = a0 + (a1 - a0) * k / n; bar(u - 0.012, u + 0.012, q.min[1], q.max[1] - 0.06); }
    for (const v of [0.33, 0.66]) bar(a0, a1, q.min[1] + (q.max[1] - q.min[1]) * v - 0.012, q.min[1] + (q.max[1] - q.min[1]) * v + 0.012);
  }
  // the gateway: a steel beam, and its plank door slid aside along a rail
  for (const [wi, a0, a1] of b.ways || []) {
    const top = inside(wi, (a0 + a1) / 2, y0 + 3.0); if (top < 0) continue;
    for (const v of [2.85, 3.04]) slab([top], wi, a0 - 0.2, a1 + 0.2, y0 + v, y0 + v + 0.03, -0.02, 0.09, STEEL, MAT.PAINT, 0.5); slab([top], wi, a0 - 0.2, a1 + 0.2, y0 + 2.88, y0 + 3.04, -0.02, 0.03, STEEL, MAT.PAINT, 0.5);
    const low = (a0 + a1) / 2 < (b.x0 + b.x1) / 2, d0 = low ? a1 + 0.02 : a0 - 1.92, d1 = d0 + 1.9, id = inside(wi, low ? a1 + 0.3 : a0 - 0.3, y0 + 1.5), paint = [[0.16, 0.27, 0.22], [0.3, 0.13, 0.09], [0.17, 0.23, 0.32]][b.id % 3];
    slab([top], wi, low ? a0 : d0, low ? d1 : a1, y0 + 3.1, y0 + 3.15, 0.04, 0.09, IRON, MAT.METAL);
    if (id < 0) continue;
    for (let k = 0; k < 8; k++) slab([id], wi, d0 + k * 0.2375, d0 + k * 0.2375 + 0.23, y0 + 0.1, y0 + 2.98, 0.1, 0.145, paint.map((v) => v * (0.85 + 0.3 * rnd(k, b.id))), MAT.TIMBER);
    for (const y of [0.35, 1.5, 2.7]) slab([id], wi, d0 + 0.03, d1 - 0.03, y0 + y - 0.08, y0 + y + 0.08, 0.145, 0.18, paint.map((v) => v * 0.7), MAT.TIMBER);
    for (const u of [d0 + 0.3, d1 - 0.3]) slab([id], wi, u - 0.03, u + 0.03, y0 + 2.85, y0 + 3.2, 0.1, 0.15, IRON, MAT.METAL);
  }
  // bands round the chimney
  for (const id of b.stackIds || []) { const q = h.boxes[id]; if (!q || q.cap) continue; const y = q.max[1] - 0.06; if (q.min[1] > y0 + 2) boxAt([id], q.min[0] - 0.015, y - 0.07, q.min[2] - 0.015, q.max[0] + 0.015, y, q.max[2] + 0.015, IRON, MAT.METAL); }
  // the line shaft under the ceiling, its hangers and pulleys, a belt down to each machine; each a lathe or a press on its bed
  const M = (b.machineIds || []).map((id) => h.boxes[id]); if (!M.length) return;
  const roof = b.roofIds.map((id) => h.boxes[id]).filter((r) => !r.ghost), over = (x, z) => roof.find((r) => x >= r.min[0] && x <= r.max[0] && z >= r.min[2] && z <= r.max[2])?.id, sy = y0 + 2.82, mz = (M[0].min[2] + M[0].max[2]) / 2;
  const sz = mz + 0.55;
  for (let x = b.x0 + t; x < b.x1 - t - 0.05; x += 1.2) { const e = Math.min(b.x1 - t, x + 1.2), d = over((x + e) / 2, sz); if (d !== undefined) { boxAt([d], x, sy - 0.03, sz - 0.03, e, sy + 0.03, sz + 0.03, STEEL, MAT.METAL); boxAt([d], (x + e) / 2 - 0.03, sy - 0.08, sz - 0.05, (x + e) / 2 + 0.03, y0 + 3.2, sz + 0.05, IRON, MAT.METAL); } }
  M.forEach((q, k) => {
    const id = q.id, top = q.max[1], x0 = q.min[0], x1 = q.max[0], za = q.min[2], zb = q.max[2], green = [[0.14, 0.24, 0.18], [0.19, 0.22, 0.25], [0.23, 0.2, 0.14]][k % 3], bx = (a, c, ya, yb, z2, z3, col, mat, i = 0) => boxAt([id], x0 + a, top + ya, z2, x0 + c, top + yb, z3, col, mat, i), d = over(x0 + 0.45, sz);
    bx(-0.06, x1 - x0 + 0.06, -0.06, 0.02, za - 0.06, zb + 0.06, STEEL, MAT.METAL);   // (the bed over it)
    bx(0.1, 0.62, 0, 0.34, za + 0.15, zb - 0.1, green, MAT.PAINT, 0.45); bx(1.35, 1.65, 0, 0.26, za + 0.22, zb - 0.22, green, MAT.PAINT, 0.45);
    bx(0.62, 1.35, 0.13, 0.19, mz - 0.04, mz + 0.04, STEEL, MAT.METAL); bx(0.85, 1.1, 0, 0.12, za + 0.05, zb - 0.15, IRON, MAT.METAL); bx(0.66, 0.74, 0.02, 0.3, mz - 0.14, mz + 0.14, STEEL, MAT.METAL);
    for (let i = 0; i < 6; i++) { const a = i * Math.PI / 6; for (const [y, x, r, deps] of [[top + 0.18, x0 + 0.32, 0.2, [id]], ...(d === undefined ? [] : [[sy, x0 + 0.32, 0.24, [d]]])]) { const X = Math.cos(a) * r, Z = Math.sin(a) * r, zc = y === sy ? sz : zb + 0.02; beam(deps, [x, y - Z, zc - X], [x, y + Z, zc + X], 0.1, 0.11, IRON, MAT.METAL, [1, 0, 0]); } }   // pulleys
    if (d !== undefined) for (const s of [-1, 1]) beam([id, d], [x0 + 0.32, top + 0.18, zb + 0.02 + s * 0.2], [x0 + 0.32, sy, sz + s * 0.24], 0.09, 0.012, BELT, MAT.CLOTH, [1, 0, 0]);
  });
}
