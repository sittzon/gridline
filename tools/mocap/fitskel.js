// A frame's joints fitted as a skeleton, not one by one: each joint near its keypoints in every camera that sees it,
// each bone at the length it has over the whole take. Noise that would stretch a bone is held out, and a joint only one
// camera sees still has a place - on that camera's ray, a bone's length from its neighbour - where triangulating it
// alone had none (with two cameras, much of a take).
import { project, undistort } from './calib.js';
import { mv3, tr3, sub, add, scale, dot, norm, unit, cross, cholSolve, median } from './linalg.js';

// the bones whose lengths hold: limbs, trunk, feet, hands' knuckles, the head's points and the neck (nose to shoulders)
export const SKEL_BONES = [[11, 12], [11, 23], [12, 24], [23, 24], [11, 13], [13, 15], [12, 14], [14, 16], [23, 25], [25, 27], [24, 26], [26, 28],
  [27, 29], [27, 31], [29, 31], [28, 30], [28, 32], [30, 32], [15, 17], [15, 19], [16, 18], [16, 20], [0, 2], [0, 5], [2, 7], [5, 8], [7, 8], [0, 11], [0, 12]];
// MediaPipe's left and right landmarks, for bones of one side to share their length with the other's
const MIRROR = Object.fromEntries([[1, 4], [2, 5], [3, 6], [7, 8], [9, 10], [11, 12], [13, 14], [15, 16], [17, 18], [19, 20], [21, 22], [23, 24], [25, 26], [27, 28], [29, 30], [31, 32]].flatMap(([a, b]) => [[a, b], [b, a]]));
const key = (a, b) => (a < b ? `${a}-${b}` : `${b}-${a}`);

// each bone's length over the take: the median over the frames with both its joints triangulated well, the left and
// the right side's averaged. frames: [{ joints: [X|null], err: [px|null] }]
export function boneLengths(frames, { maxErr = 10 } = {}) {
  const raw = {};
  for (const [a, b] of SKEL_BONES) {
    const ls = [];
    for (const f of frames) if (f.joints[a] && f.joints[b] && f.err[a] <= maxErr && f.err[b] <= maxErr) ls.push(norm(sub(f.joints[a], f.joints[b])));
    if (ls.length >= 10) raw[key(a, b)] = median(ls);
  }
  const L = {};
  for (const [a, b] of SKEL_BONES) {
    const k = key(a, b), m = key(MIRROR[a] ?? a, MIRROR[b] ?? b), x = raw[k], y = raw[m];
    if (x != null || y != null) L[k] = x != null && y != null ? (x + y) / 2 : x ?? y;
  }
  return L;
}

// where a joint seen by one camera starts: on its ray, a bone's length from a neighbour already placed. Two points on
// the ray are that far from it (one nearer the camera, one further): the one nearer where the joint was the frame
// before, else the nearer the camera. If the ray never comes that close, straight across from the neighbour
// others: [[X, length]] the joint's other placed neighbours - which of the two points fits them better decides first
function onRay(view, nb, len, prev, others = [], wrong = () => 0) {
  const c = view.c, [x, y] = undistort(c, view.u, view.v), Rt = tr3(c.R);
  const C = scale(mv3(Rt, c.t), -1), d = unit(mv3(Rt, [x, y, 1]));
  const s0 = dot(sub(nb, C), d), off = norm(sub(add(C, scale(d, s0)), nb)), h = len * len - off * off;
  let s = s0;
  if (h > 0) {
    const cand = [s0 - Math.sqrt(h), s0 + Math.sqrt(h)].map((t) => {
      const P = add(C, scale(d, t));
      const fit = others.reduce((a, [Q, l]) => a + (norm(sub(P, Q)) - l) ** 2, 0) + (wrong(P) ? 1 : 0);
      return { t, fit, prev: prev ? norm(sub(P, prev)) : 0 };
    });
    // the other bones first (a clear difference: over 2 cm), then where it was, then the nearer the camera
    cand.sort((a, b) => (Math.abs(Math.sqrt(a.fit) - Math.sqrt(b.fit)) > 0.02 ? a.fit - b.fit : prev ? a.prev - b.prev : a.t - b.t));
    s = cand[0].t;
  }
  return s > 0.1 ? add(C, scale(d, s)) : null;
}

// A knee bends one way. Which way, about the hips' left-right line, comes from the take (kneeSides: the frames with
// hip, knee and ankle all seen by two cameras); a place for a one-camera knee or ankle that bends it the other way past
// KNEE_BACK isn't taken, and costs its stretch dearly when the sides are settled
const LEGS = [[23, 25, 27], [24, 26, 28]], KNEE_BACK = 0.35;
// (in the calibration's world - right-handed, y up - a knee bending as knees do turns the shin about the hips' left
// minus right line positively: +1 for both knees. A take's own clear evidence - both legs pooled - overrules it)
export function kneeSides(frames) {
  let s = 0;
  for (const [h, k, a] of LEGS) {
    for (const f of frames) {
      const J = f.joints;
      if (!J[h] || !J[k] || !J[a] || !J[23] || !J[24] || f.single?.some((j) => j === h || j === k || j === a)) continue;
      const t = sub(J[k], J[h]), sh = sub(J[a], J[k]), ang = Math.acos(Math.max(-1, Math.min(1, dot(unit(t), unit(sh)))));
      if (ang > KNEE_BACK) s += Math.sign(dot(cross(t, sh), sub(J[23], J[24])));
    }
  }
  const sign = Math.abs(s) >= 20 ? Math.sign(s) : 1;
  return { 25: sign, 26: sign };
}
// how badly a place P for joint j bends its knee backwards (0: not at all), the frame's other joints J as they are
export function kneeWrong(J, j, P, sides) {
  if (!sides) return 0;
  for (const [h, k, a] of LEGS) {
    if ((j !== k && j !== a) || !sides[k] || !J[23] || !J[24]) continue;
    const H = J[h], K = j === k ? P : J[k], A = j === a ? P : J[a];
    if (!H || !K || !A) return 0;
    const t = sub(K, H), sh = sub(A, K), ang = Math.acos(Math.max(-1, Math.min(1, dot(unit(t), unit(sh)))));
    return ang > KNEE_BACK && Math.sign(dot(cross(t, sh), sub(J[23], J[24]))) !== sides[k] ? ang : 0;
  }
  return 0;
}

// (px; a bone's stretch weighs relative to its length, as the calibration's does: 2% as 2 px - a centimetre for each bone
// alike had let the 21 cm across the hips wander +-21% while the thighs held to 4%)
const HUBER = 12, BONE_REL = (2 / 0.02) ** 2, bw = (l) => BONE_REL / (l * l);

// one frame: views[j] = [{ c, u, v, w }] (any number, single ones included), init[j] = triangulated X or null, prev[j]
// the frame before's.
// Returns { joints, err (rms px over each joint's views), single (joints placed from one camera) }
export function fitFrame(views, init, L, { iters = 8, prev = null, sides = null } = {}) {
  const X = init.map((p) => (p ? [...p] : null)), single = new Set(), via = {};
  // the joints one camera sees, placed off a neighbour two cameras saw (never off another placed so: a chain of them -
  // a foot's ankle, heel and toe - carried one wrong side on, 30-40 cm off)
  {
    for (let j = 0; j < 33; j++) {
      if (X[j] || views[j].length !== 1) continue;
      for (const [a, b] of SKEL_BONES) {
        const o = a === j ? b : b === j ? a : -1, len = o >= 0 ? L[key(a, b)] : null;
        if (o < 0 || !init[o] || !len) continue;
        const others = SKEL_BONES.flatMap(([p, q]) => { const m = p === j ? q : q === j ? p : -1; return m >= 0 && m !== o && X[m] && L[key(p, q)] ? [[X[m], L[key(p, q)]]] : []; });
        const p = onRay(views[j][0], X[o], len, prev && prev[j], others, (P) => kneeWrong(X, j, P, sides));
        if (p) { X[j] = p; single.add(j); via[j] = o; break; }
      }
    }
  }
  const idx = [], at = new Array(33).fill(-1);
  for (let j = 0; j < 33; j++) if (X[j] && views[j].length) { at[j] = idx.length; idx.push(j); }
  const n = idx.length * 3;
  if (!n) return { joints: X.map(() => null), err: X.map(() => null), single: [] };
  const bones = SKEL_BONES.filter(([a, b]) => at[a] >= 0 && at[b] >= 0 && L[key(a, b)]);
  const cost = (P) => {
    let s = 0;
    for (const j of idx) for (const o of views[j]) { const q = project(o.c, P[j]); const r = q[2] > 0 ? Math.hypot(q[0] - o.u, q[1] - o.v) : 1e3; s += o.w * (r <= HUBER ? r * r : 2 * HUBER * r - HUBER * HUBER); }
    for (const [a, b] of bones) s += bw(L[key(a, b)]) * (norm(sub(P[a], P[b])) - L[key(a, b)]) ** 2;
    return s;
  };
  let cur = cost(X), lam = 1e-3;
  for (let it = 0; it < iters; it++) {
    const H = new Float64Array(n * n), g = new Float64Array(n);
    for (const j of idx) {
      const base = at[j] * 3;
      for (const o of views[j]) {
        const c = o.c, xc = add(mv3(c.R, X[j]), c.t);
        if (!(xc[2] > 0)) continue;
        const q = project(c, X[j]), r = [q[0] - o.u, q[1] - o.v], rn = Math.hypot(r[0], r[1]);
        const w = o.w * (rn <= HUBER ? 1 : HUBER / rn), J = jac(c, X[j]);
        for (let a = 0; a < 2; a++) for (let i = 0; i < 3; i++) { g[base + i] -= w * J[a][i] * r[a]; for (let k = 0; k < 3; k++) H[(base + i) * n + base + k] += w * J[a][i] * J[a][k]; }
      }
    }
    for (const [a, b] of bones) {
      const d = sub(X[a], X[b]), len = norm(d) || 1e-9, u = scale(d, 1 / len), r = len - L[key(a, b)], W = bw(L[key(a, b)]);
      for (const [jj, sg] of [[a, 1], [b, -1]]) {
        const bi = at[jj] * 3;
        for (let i = 0; i < 3; i++) g[bi + i] -= W * sg * u[i] * r;
        for (const [kk, sk] of [[a, 1], [b, -1]]) { const bk = at[kk] * 3; for (let i = 0; i < 3; i++) for (let k = 0; k < 3; k++) H[(bi + i) * n + bk + k] += W * sg * sk * u[i] * u[k]; }
      }
    }
    let ok = false;
    for (let t = 0; t < 6 && !ok; t++) {
      const S = Float64Array.from(H);
      for (let i = 0; i < n; i++) S[i * n + i] = H[i * n + i] * (1 + lam) + 1e-6;
      const dx = cholSolve(S, g, n);
      if (!dx) { lam *= 10; continue; }
      const P = X.map((p, j) => (p && at[j] >= 0 ? [p[0] + dx[at[j] * 3], p[1] + dx[at[j] * 3 + 1], p[2] + dx[at[j] * 3 + 2]] : p));
      const nw = cost(P);
      if (nw < cur) { const gain = (cur - nw) / cur; for (const j of idx) X[j] = P[j]; cur = nw; lam = Math.max(lam / 3, 1e-9); ok = true; if (gain < 1e-6) it = iters; }
      else lam *= 6;
    }
    if (!ok) break;
  }
  const err = X.map((p, j) => {
    if (!p || at[j] < 0) return null;
    const e = views[j].map((o) => { const q = project(o.c, p); return q[2] > 0 ? (q[0] - o.u) ** 2 + (q[1] - o.v) ** 2 : 1e6; });
    return Math.sqrt(e.reduce((s, x) => s + x, 0) / e.length);
  });
  // each one-camera joint's other place: the ray's other point as far from the neighbour it was placed off (which of
  // the two is right is settled over the take: settleSides)
  const alts = {};
  for (const j of single) {
    const o = via[j], c = views[j][0].c, [x, y] = undistort(c, views[j][0].u, views[j][0].v), Rt = tr3(c.R);
    const C = scale(mv3(Rt, c.t), -1), d = unit(mv3(Rt, [x, y, 1])), s = dot(sub(X[j], C), d), s0 = dot(sub(X[o], C), d), t = 2 * s0 - s;
    if (t > 0.1 && Math.abs(t - s) > 0.02) alts[j] = add(C, scale(d, t));
  }
  return { joints: X.map((p, j) => (at[j] >= 0 ? p : null)), err, single: [...single], alts };
}
// d(u, v) / d(world point)
function jac(c, X) {
  const h = 1e-5, q = project(c, X), J = [[0, 0, 0], [0, 0, 0]];
  for (let i = 0; i < 3; i++) { const P = [...X]; P[i] += h; const p = project(c, P); J[0][i] = (p[0] - q[0]) / h; J[1][i] = (p[1] - q[1]) / h; }
  return J;
}

// which side of its neighbour each one-camera joint is on, settled over the take: through each unbroken stretch of
// frames with the joint in 3D, the sequence of places (its fitted one or the other, where it has one; frames where two
// cameras saw it have just theirs) that moves it least from frame to frame (squared steps, Viterbi). Changes frames;
// returns how many places it swapped
export function settleSides(frames, alts, sides = null) {
  let swapped = 0;
  for (let j = 0; j < 33; j++) {
    for (let i = 0; i < frames.length;) {
      if (!frames[i].joints[j]) { i++; continue; }
      let e = i; while (e + 1 < frames.length && frames[e + 1].joints[j]) e++;
      if (e > i) {
        const opts = [];
        for (let f = i; f <= e; f++) opts.push([frames[f].joints[j], ...(alts[f]?.[j] ? [alts[f][j]] : [])]);
        if (opts.some((o) => o.length > 1)) {
          const bad = (f, p) => (kneeWrong(frames[i + f].joints, j, p, sides) ? 1 : 0);   // (a knee bent backwards: a metre's step)
          let cost = opts[0].map((p) => bad(0, p));
          const back = [];
          for (let f = 1; f < opts.length; f++) {
            const nc = [], bk = [];
            for (const p of opts[f]) {   // eslint-disable-line no-loop-func
              let best = Infinity, arg = 0;
              opts[f - 1].forEach((q, k) => { const v = cost[k] + (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2; if (v < best) { best = v; arg = k; } });
              nc.push(best + bad(f, p)); bk.push(arg);
            }
            cost = nc; back.push(bk);
          }
          let k = cost.indexOf(Math.min(...cost));
          for (let f = opts.length - 1; f >= 0; f--) {
            if (k !== 0) { frames[i + f].joints[j] = opts[f][k]; swapped++; }
            if (f > 0) k = back[f - 1][k];
          }
        }
      }
      i = e + 1;
    }
  }
  return swapped;
}
