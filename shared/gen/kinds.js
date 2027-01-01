// The settlements' other kinds of building, beside the plain houses, shops and halls: a row of narrow town houses wall to wall, gable ends to
// the street and some of them open into each other; an inn, a carriageway through it from the street to the yard; a brick workshop under a
// sawtooth roof. Each is made of what every house is (mapgen.js makeBuilding), told its walls column by column (plan.walls), and so stands,
// falls and is walked through as they do. They take the place of houses a town had already: it's laid out as it was, then those picked are
// taken up and these put down there, every other house kept to the byte with the draws it had, so nothing else on the map moves for them.
// Generation's alone, on seeded levels (the level editor's catalogue has one of each).
import { mulberry32 } from '../../fieldkit/core/math.js';
import { frameAbout, toWorldX, toWorldZ } from '../frames.js';

// row, inn, works: how many a settlement may have by its kind, and how often each comes
export const KINDS = { row: { village: [1, 0.7], town: [2, 0.8], large: [3, 0.85] }, inn: { village: [1, 0.5], town: [1, 0.85], large: [1, 1] }, works: { village: [1, 0.5], town: [1, 0.8], large: [2, 0.8] } };
const cm5 = (v) => Math.round(v * 20) / 20;

// ---- their plans: door wall 0 (toward -z). { x, z (from the corner), w, d, plan } each

// n houses side by side over w metres, d deep. R: a stream
export function rowPlans(w, d, n, R) {
  const cuts = [0]; for (let i = 1; i < n; i++) cuts.push(cm5(w * i / n + (R() - 0.5) * 0.7)); cuts.push(w);
  // which are open into each other, two and two (an odd one out at either end)
  const first = n % 2 && R() < 0.5 ? 1 : 0, mate = (i) => { const k = i - first; return k < 0 || (k % 2 === 0 && i === n - 1) ? 0 : k % 2 ? -1 : 1; };
  const bombed = R() < 0.3 ? Math.floor(R() * n) : -1, out = [];
  for (let i = 0; i < n; i++) {
    const wi = cm5(cuts[i + 1] - cuts[i]), m = mate(i), cond = i === bombed ? 2 : R() < 0.6 ? 0 : 1, front = cm5([0, 0.15, 0.3][Math.floor(R() * 3)]);
    const storeys = cond === 2 ? 2 : d >= 10 && cond === 0 && R() < 0.6 ? 3 : 2, flip = R() < 0.5, door = flip ? 3 : 1, win = flip ? 1 : 3;
    const face = [0, 0.75, 1.95, cm5(wi - 1.95), cm5(wi - 0.75), wi], back = !m || R() < 0.5;
    const ends = [i === 0, i === n - 1], cols = Math.max(2, Math.round((d - 0.8) / 2)), stairs = m > 0 ? 2 : m < 0 ? 3 : i === 0 ? 2 : 3;
    const side = (e) => ({ win: [], win2: ends[e] && R() < 0.7 ? [Math.floor(cols / 2)] : [] });
    out.push({ x: cuts[i], z: front, w: wi, d: d - 0.3, plan: {
      sort: 'row', doorWall: 0, cond, storeys, roof: 'gable', ridge: 'z', floor: true, back: back ? 1 : -1, stairs, chimney: R() < 0.8,
      party: [...(ends[0] ? [] : [2]), ...(ends[1] ? [] : [3])], ...(m && { gap: { wall: m > 0 ? 3 : 2, col: Math.floor(cols / 2) } }),
      walls: [{ cuts: face, door, win: [win], win2: [1, 3] }, { cuts: face, door: back ? door : -1, win: back ? [win] : [1, 3], win2: [1, 3] }, side(0), side(1)],
    } });
  }
  return out;
}

// an inn w x d (w 11 m or more), its carriageway at one end
export function innPlan(w, d, R) {
  const far = R() < 0.5, n = Math.max(1, Math.floor((w - 7.1) / 2.2)), s = (w - 6.1 - 1.2 * n) / (n + 1), cuts = [0, 0.7, 1.7, 2.9, 3.9, 4.9, 6.1], win = [];
  for (let k = 0; k < n; k++) { const a = 6.1 + s * (k + 1) + 1.2 * k; win.push(7 + 2 * k); cuts.push(cm5(a), cm5(a + 1.2)); }
  cuts.push(w);
  const N = cuts.length - 1, turn = (c) => (far ? N - 1 - c : c), face = far ? cuts.map((v) => cm5(w - v)).reverse() : cuts, cols = Math.max(2, Math.round((d - 0.8) / 2));
  const wall = (o) => ({ cuts: face, open: [turn(far ? 3 : 1), turn(far ? 1 : 3)], ...o });
  const cond = R() < 0.65 ? 0 : 1, up = [2, 5, ...win].map(turn), end = far ? 3 : 2, other = 5 - end;
  const sides = { [end]: { win: [], win2: [1, cols - 2] }, [other]: { win: [], win2: [Math.floor(cols / 2)] } };
  return [{ x: 0, z: 0, w, d, plan: {
    sort: 'inn', doorWall: 0, cond, storeys: 2, roof: 'gable', ridge: 'x', floor: true, back: 1, stairs: other, chimney: true,
    way: { side: far ? 1 : 0, at: cm5(far ? w - 4.1 : 4.1), door: cm5(d * (0.55 + 0.2 * R())) },
    walls: [wall({ door: turn(5), win: win.map(turn), win2: up }), wall({ door: -1, win: [5, ...win.slice(1)].map(turn), win2: up }), sides[2], sides[3]],
  } }];
}

// a workshop w x d (10 x 8 or more)
export function worksPlan(w, d, R) {
  const n = Math.max(1, Math.floor((w - 6.2) / 2.5)), s = (w - 5.4 - 1.9 * n) / (n + 1), cuts = [0, 0.9, 4.5, 5.4], win = [];
  for (let k = 0; k < n; k++) { const a = 5.4 + s * (k + 1) + 1.9 * k; win.push(4 + 2 * k); cuts.push(cm5(a), cm5(a + 1.9)); }
  cuts.push(w);
  const far = R() < 0.5, N = cuts.length - 1, turn = (c) => (far ? N - 1 - c : c), face = far ? cuts.map((v) => cm5(w - v)).reverse() : cuts;
  const cols = Math.max(3, Math.round((d - 0.8) / 2.6)), L = d - 0.8, side = [0]; for (let c = 0; c < cols; c++) { const a = L * (c + 0.5) / cols; side.push(cm5(a - 0.95), cm5(a + 0.95)); } side.push(cm5(L));
  const all = Array.from({ length: cols }, (_, c) => 1 + 2 * c);
  const rear = [0, 0.9, 2.1, 3.8, ...cuts.slice(3)], M = rear.length - 1, back = (c) => (far ? M - 1 - c : c);   // (the wall behind has a door of a man's width instead)
  return [{ x: 0, z: 0, w, d, plan: {
    sort: 'works', doorWall: 0, cond: R() < 0.7 ? 0 : 1, storeys: 1, roof: 'saw', floor: true, back: 1, chimney: false, noPartition: true, stack: far ? 1 : 0,   // (its chimney at the other end from the door behind)
    walls: [{ cuts: face, open: [turn(1), turn(1)], head: 0.35, win: win.map(turn), win2: [] }, { cuts: far ? rear.map((v) => cm5(w - v)).reverse() : rear, door: back(1), win: win.slice(0, -1).map((c) => back(c + 1)), win2: [] }, { cuts: side, win: all, win2: [] }, { cuts: side, win: all.slice(0, -1), win2: [] }],
  } }];
}

// ---- where a settlement gets them

// laid: what it had, in order: { front: its street and side or -1 (a yard's), t: 'house' | 'shop' | 'hall', cx, cz, yaw (its door wall toward -z
// turned by it), w (along that wall), d, rects: [x0, z0, x1, z1] in the world, its own first }. env: kind (village, town, large), R (a
// stream), others (rects of what stands besides), free(x, z): whether a point is off the streets and level, street(x, z): how far off one
// it is, flat: no sawtooth roofs (the desert). -> [{ take: [indices into laid], parts, x0, z0, yaw, cx, cz }]: parts at (x0, z0) in the
// frame about (cx, cz) turned by yaw
const FRONT = 1.8, REAR = 1.5;   // m kept clear before its front and behind it
export function pickKinds(laid, { kind, R, others, free, street, flat }) {
  const gone = new Set(), out = [], square = (r) => [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]], frame = (l) => frameAbout(l.yaw, l.cx, l.cz);
  const quad = (F, x0, z0, x1, z1) => square([x0, z0, x1, z1]).map(([x, z]) => [toWorldX(F, x, z), toWorldZ(F, x, z)]);
  // (each as it stands: its walls, and an annex or a chimney by the box round it)
  const quads = laid.map((l) => [quad(frame(l), l.cx - l.w / 2, l.cz - l.d / 2, l.cx + l.w / 2, l.cz + l.d / 2), ...l.rects.slice(1).map(square)]), rest = others.map(square);
  // somewhere for one w x d, front to the street where house i has its own, and the houses it takes the place of: most at the most
  const site = (i, w, d, most) => {
    const l = laid[i], F = frame(l), u = l.cx - l.w / 2, v = l.cz - l.d / 2;
    for (const back of [0, 0.5, 1, 1.5, 2.2]) for (const k of [0.5, 0.25, 0.75, 0, 1]) {
      const x0 = cm5(u - (w - l.w) * k), z0 = cm5(v + back), Q = quad(F, x0 - 0.45, z0 - 0.3, x0 + w + 0.45, z0 + d + 0.6), clear = quad(F, x0, z0 - FRONT, x0 + w, z0 + d + REAR);   // (clear: nothing before its doors, front and back)
      if (rest.some((q) => meet(q, Q) || meet(q, clear)) || out.some((o) => meet(o.quad, Q) || meet(o.quad, clear) || meet(o.clear, Q))) continue;
      const take = []; laid.forEach((_, n) => { if (!gone.has(n) && quads[n].some((q) => meet(q, Q))) take.push(n); });
      if (laid.some((_, n) => !gone.has(n) && !take.includes(n) && quads[n].some((q) => meet(q, clear)))) continue;
      if (take.length > most || take.filter((n) => laid[n].t === 'shop').length > 1) continue;
      let ok = true, near = Infinity;
      for (let a = 0; ok && a <= 8; a++) for (let b = 0; ok && b <= 4; b++) {
        const X = toWorldX(F, x0 + w * a / 8, z0 + d * b / 4), Z = toWorldZ(F, x0 + w * a / 8, z0 + d * b / 4);
        ok = free(X, Z); if (ok && !b) near = Math.min(near, street(X, Z));
      }
      if (ok && (l.front < 0 || near < 3.2)) return { take: take.sort((p, q) => p - q), x0, z0, quad: quad(F, x0, z0, x0 + w, z0 + d), clear, yaw: l.yaw, cx: l.cx, cz: l.cz };
    }
    return null;
  };
  const put = (from, [most, often], sizes, take, make) => {
    let n = 0;
    for (let k = 0; k < most; k++) if (R() < often) n++;
    const list = laid.map((l, i) => [R(), i]).filter(([, i]) => from(laid[i])).sort((p, q) => p[0] - q[0]).map(([, i]) => i);
    for (const [w, d] of sizes) for (const i of list) {
      if (!n) return;
      if (gone.has(i)) continue;
      const at = site(i, w, d, take(w)); if (!at || !at.take.length) continue;
      out.push({ ...at, parts: make(w, d, R) }); for (const q of at.take) gone.add(q);
      n--;
    }
  };
  const front = (l) => l.front >= 0;
  put(front, KINDS.row[kind], [[20.5, 10.3], [15.6, 10.3], [20.5, 8.3], [15.6, 8.3], [14.4, 8.3], [14.4, 7.5]], (w) => (w > 16 ? 3 : 2), (w, d) => rowPlans(w, d, w > 16 ? 4 : 3, R));
  put(front, KINDS.inn[kind], [[14, 10], [12, 10], [14, 8], [12, 8]], () => 2, (w, d) => innPlan(w, d, R));
  if (!flat) put((l) => l.t === 'hall' || l.w >= 8, KINDS.works[kind], [[12, 10], [11, 8], [10, 8]], () => 1, (w, d) => worksPlan(w, d, R));
  return out;
}
// do two four-cornered plots overlap? (separating axes)
function meet(A, B) {
  for (const Q of [A, B]) for (let i = 0; i < 4; i++) {
    const [ax, az] = Q[i], [bx, bz] = Q[(i + 1) % 4], nx = az - bz, nz = bx - ax; let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (const [x, z] of A) { const d = x * nx + z * nz; a0 = Math.min(a0, d); a1 = Math.max(a1, d); }
    for (const [x, z] of B) { const d = x * nx + z * nz; b0 = Math.min(b0, d); b1 = Math.max(b1, d); }
    if (a1 <= b0 || b1 <= a0) return false;
  }
  return true;
}

// the catalogue's (tools/editor/houses.js): w, d as picked there
export function kindPlans(sort, w, d, seed) {
  const R = mulberry32((seed ^ 0x6b43a9b5) >>> 0), parts = sort === 'row' ? rowPlans(w, d, Math.max(3, Math.min(4, Math.round(w / 5.4))), R) : sort === 'inn' ? innPlan(w, d, R) : worksPlan(w, d, R);
  for (const p of parts) if (p.plan.cond !== 0) { p.plan.cond = 0; }   // (all kept up)
  return parts;
}
