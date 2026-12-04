// Calibration from the performer: works out every camera's lens and place from a take of someone moving about in
// view of them all - no board, no wand. Runs in the desk page (in a worker) and in Node alike.
//
//  1. resample: every camera's keypoints put on one 30 Hz timeline on the desk's clock (linear between its frames).
//  2. a first guess at the cameras, from MediaPipe's world landmarks (the body in metres about the hips, in each
//     camera's own axes): the rotation between two cameras is the one that turns one's view of the body into the
//     other's (Horn), and each camera's distance to the hips comes from fitting those landmarks to its 2D points.
//     Which way MediaPipe's axes point is tried every way (its sign conventions aren't documented), and if none fits
//     - or there are no world landmarks - from the essential matrix between the cameras' 2D points instead.
//  3. bundle adjustment: each camera's rotation, position and focal length and the joints' 3D positions over a few
//     hundred frames moved together to fit every 2D keypoint (Levenberg-Marquardt, the points eliminated by the Schur
//     complement, Huber-weighted against detector blunders, by each keypoint's visibility).
//  4. the world: up from the body (ankles to shoulders), the floor under the feet, the scale from the performer's
//     height (eye height ~93.6% of stature), the origin under the hips' mean, the first camera ahead along +z.
// Camera model: pinhole, square pixels, principal point mid-picture, and the lens's radial distortion (two terms, k1 and
// k2: projectCam; webcams and wide lenses bend lines toward the edges, phones correct theirs mostly);
// x_cam = R x_world + t, u = f x/z + w/2, v = f y/z + h/2 (y down).
import { eigSym, horn, expRot, mul3, tr3, mv3, cross, dot, sub, add, scale, norm, unit, cholSolve, inv3, median, quantile, skew, I3 } from './linalg.js';

// an ordinary camera: about 64° across the long side (phones' main cameras and laptop webcams are 60-80°); how loose
// the pull toward it is (sigma, as a fraction of f), and its weight (per unit of keypoint weight, in px²)
export const LENS_GAIN = 0.05;
export const PRIOR = { k: 0.8, sigma: 0.35, perObs: 0.5, lens: 1.0 };   // (lens: how loose the pull of k1, k2 toward no distortion: at 0.3 it held a synthetic barrel lens, k1 -0.18, at two thirds of its distortion)

export const BODY = [0, 2, 5, 7, 8, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32];
const SIGNS = [[1, 1, 1], [1, 1, -1], [1, -1, 1], [1, -1, -1], [-1, 1, 1], [-1, 1, -1], [-1, -1, 1], [-1, -1, -1]];

// ----- 1. one timeline -----
export function resample(take, { rate = 30, gap = 80, ids } = {}) {
  ids ||= Object.keys(take.frames || {}).filter((id) => take.frames[id].filter((f) => f.k).length > 30);
  const cams = ids.map((id) => ({ id, name: take.cams[id]?.name || id, w: take.cams[id].w, h: take.cams[id].h, fr: take.frames[id].filter((f) => f.d != null).sort((a, b) => a.d - b.d) }));
  if (cams.length < 2) return { ids, cams, times: [], obs: [], world: [] };
  const t0 = Math.max(...cams.map((c) => c.fr[0].d)), t1 = Math.min(...cams.map((c) => c.fr[c.fr.length - 1].d));
  const times = [];
  for (let t = t0; t <= t1; t += 1000 / rate) times.push(t);
  const obs = [], world = [];
  for (const c of cams) {
    const o = [], wo = [];
    let j = 0;
    for (const t of times) {
      while (j + 1 < c.fr.length && c.fr[j + 1].d <= t) j++;
      const a = c.fr[j], b = c.fr[Math.min(j + 1, c.fr.length - 1)];
      const s = b.d > a.d ? Math.min(1, Math.max(0, (t - a.d) / (b.d - a.d))) : 0;
      if (!a.k || !b.k || b.d - a.d > gap) { o.push(null); wo.push(null); continue; }
      const k = new Float64Array(99);
      for (let i = 0; i < 33; i++) {
        k[i * 3] = ((a.k[i * 3] + (b.k[i * 3] - a.k[i * 3]) * s) / 1e4) * c.w;
        k[i * 3 + 1] = ((a.k[i * 3 + 1] + (b.k[i * 3 + 1] - a.k[i * 3 + 1]) * s) / 1e4) * c.h;
        k[i * 3 + 2] = Math.min(a.k[i * 3 + 2], b.k[i * 3 + 2]) / 100;
      }
      o.push(k);
      if (a.wk && b.wk) {
        const wk = new Float64Array(99);
        for (let i = 0; i < 99; i++) wk[i] = (a.wk[i] + (b.wk[i] - a.wk[i]) * s) / 1000;
        wo.push(wk);
      } else wo.push(null);
    }
    obs.push(o); world.push(wo);
  }
  return { ids, cams: cams.map(({ id, name, w, h }) => ({ id, name, w, h })), times, obs, world };
}

// ----- projection and triangulation -----
// a camera-space point to the picture, through the lens's radial distortion (k1, k2: the point's distance from the
// middle scaled by 1 + k1 r^2 + k2 r^4, r in focal lengths; none when absent - a calibration from before has none);
// with jac, d(u, v)/d(the camera-space point) and the parts the bundle needs
export function projectCam(c, xc, jac = false) {
  const iz = 1 / xc[2], x = xc[0] * iz, y = xc[1] * iz, r2 = x * x + y * y, k1 = c.k1 || 0, k2 = c.k2 || 0;
  const d = 1 + k1 * r2 + k2 * r2 * r2, u = c.f * x * d + c.cx, v = c.f * y * d + c.cy;
  if (!jac) return [u, v];
  const gd = 2 * k1 + 4 * k2 * r2;   // (d d / d x = gd x)
  const ux = c.f * (d + x * x * gd), uy = c.f * x * y * gd, vx = uy, vy = c.f * (d + y * y * gd);
  return { u, v, x, y, r2, d, J: [[ux * iz, uy * iz, -(ux * x + uy * y) * iz], [vx * iz, vy * iz, -(vx * x + vy * y) * iz]] };
}
export function project(cam, X) {
  const xc = [cam.R[0] * X[0] + cam.R[1] * X[1] + cam.R[2] * X[2] + cam.t[0], cam.R[3] * X[0] + cam.R[4] * X[1] + cam.R[5] * X[2] + cam.t[1], cam.R[6] * X[0] + cam.R[7] * X[1] + cam.R[8] * X[2] + cam.t[2]];
  const [u, v] = projectCam(cam, xc);
  return [u, v, xc[2]];
}
// a picture point back to the undistorted normalised one (x/z, y/z): the distortion undone by fixed-point steps
export function undistort(c, u, v) {
  const xd = (u - c.cx) / c.f, yd = (v - c.cy) / c.f, k1 = c.k1 || 0, k2 = c.k2 || 0;
  if (!k1 && !k2) return [xd, yd];
  let x = xd, y = yd;
  for (let i = 0; i < 12; i++) { const r2 = x * x + y * y, d = 1 + k1 * r2 + k2 * r2 * r2; x = xd / d; y = yd / d; }
  return [x, y];
}

// a point from its views [{ c: camera, u, v, w: weight }]: linear (DLT) then Gauss-Newton on the pixel error;
// views that disagree badly are dropped. { X, err (rms px), n views kept } or null
export function triangulate(views, { refine = 4, reject = true } = {}) {
  if (views.length < 2) return null;
  const M = new Float64Array(16);
  for (const { c, u, v, w } of views) {
    const [a, b] = undistort(c, u, v), R = c.R, t = c.t;
    const P0 = [R[0], R[1], R[2], t[0]], P1 = [R[3], R[4], R[5], t[1]], P2 = [R[6], R[7], R[8], t[2]];
    for (const row of [P2.map((x, i) => (a * x - P0[i]) * w), P2.map((x, i) => (b * x - P1[i]) * w)]) {
      for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) M[i * 4 + j] += row[i] * row[j];
    }
  }
  const h = eigSym(M, 4).vectors[0];
  if (Math.abs(h[3]) < 1e-12) return null;
  let X = [h[0] / h[3], h[1] / h[3], h[2] / h[3]];
  for (let it = 0; it < refine; it++) {
    const A = new Array(9).fill(0), g = [0, 0, 0];
    for (const { c, u, v, w } of views) {
      const p = project(c, X);
      if (!(p[2] > 0)) continue;
      const Jp = jproj(c, X), J = [mul13(Jp[0], c.R), mul13(Jp[1], c.R)], r = [p[0] - u, p[1] - v];
      for (let i = 0; i < 3; i++) { for (let j = 0; j < 3; j++) A[i * 3 + j] += w * (J[0][i] * J[0][j] + J[1][i] * J[1][j]); g[i] -= w * (J[0][i] * r[0] + J[1][i] * r[1]); }
    }
    const Ai = inv3(A);
    if (!Ai) break;
    const dX = mv3(Ai, g);
    X = add(X, dX);
    if (norm(dX) < 1e-7) break;
  }
  const errs = views.map(({ c, u, v }) => { const p = project(c, X); return p[2] > 0 ? Math.hypot(p[0] - u, p[1] - v) : Infinity; });
  if (reject && views.length > 2) {
    const lim = Math.max(15, 4 * median(errs));
    const keep = views.filter((_, i) => errs[i] <= lim);
    if (keep.length >= 2 && keep.length < views.length) return triangulate(keep, { refine, reject: false });
  }
  if (errs.some((e) => !isFinite(e))) return null;
  return { X, err: Math.sqrt(errs.reduce((s, e) => s + e * e, 0) / errs.length), n: views.length };
}
const mul13 = (r, R) => [r[0] * R[0] + r[1] * R[3] + r[2] * R[6], r[0] * R[1] + r[1] * R[4] + r[2] * R[7], r[0] * R[2] + r[1] * R[5] + r[2] * R[8]];
// d(u, v) / d(camera-space point), at world point X
function jproj(c, X) { return projectCam(c, add(mv3(c.R, X), c.t), true).J; }

// the views of joint j at timeline index i (visibility over minVis)
export function viewsOf(data, cams, i, j, minVis = 0.5) {
  const v = [];
  for (let c = 0; c < cams.length; c++) {
    const k = data.obs[c][i];
    if (cams[c] && k && k[j * 3 + 2] >= minVis) v.push({ c: cams[c], u: k[j * 3], v: k[j * 3 + 1], w: k[j * 3 + 2] });
  }
  return v;
}

// how good a guess these cameras are: a sample of the take triangulated with them, each camera's median pixel error
// against its keypoints, and the worst camera's (over all cameras at once one camera badly placed among three hid in
// the median)
function scoreCams(data, cams, step = 7) {
  const per = cams.map(() => []);
  let behind = 0, tried = 0;
  for (let i = 0; i < data.times.length; i += step) {
    for (const j of BODY) {
      const v = viewsOf(data, cams, i, j, 0.6);
      if (v.length < 2) continue;
      tried++;
      const r = triangulate(v, { refine: 2, reject: false });
      if (!r) { behind++; continue; }
      for (const o of v) { const p = project(o.c, r.X); per[cams.indexOf(o.c)].push(Math.hypot(p[0] - o.u, p[1] - o.v)); }
    }
  }
  if (!tried || behind >= tried * 0.2 || per.some((e) => e.length < 10)) return Infinity;
  return Math.max(...per.map(median));
}

const camOf = (c, R, t, f) => ({ id: c.id, name: c.name, w: c.w, h: c.h, cx: c.w / 2, cy: c.h / 2, f, R, t });

// ----- 2a. first guess from the world landmarks -----
function initWorld(data, ref, f0, sg) {
  const C = data.cams.length, Rs = [], hips = [];
  const B = (c, i) => { const w = data.world[c][i]; if (!w) return null; const b = new Float64Array(99); for (let k = 0; k < 99; k++) b[k] = w[k] * sg[k % 3]; return b; };
  for (let c = 0; c < C; c++) {
    if (c === ref) { Rs[c] = I3(); continue; }
    const S = new Array(9).fill(0);
    let n = 0;
    for (let i = 0; i < data.times.length; i++) {
      const a = B(ref, i), b = B(c, i), ka = data.obs[ref][i], kb = data.obs[c][i];
      if (!a || !b || !ka || !kb) continue;
      for (const j of BODY) {
        if (ka[j * 3 + 2] < 0.5 || kb[j * 3 + 2] < 0.5) continue;
        for (let p = 0; p < 3; p++) for (let q = 0; q < 3; q++) S[p * 3 + q] += a[j * 3 + p] * b[j * 3 + q];
        n++;
      }
    }
    if (n < 100) return null;
    Rs[c] = horn(S);   // ref's axes to c's
  }
  // where the hips are in each camera, frame by frame: the landmarks (metres) slid along so they fit its 2D points
  for (let c = 0; c < C; c++) {
    hips[c] = [];
    const { w, h } = data.cams[c];
    for (let i = 0; i < data.times.length; i++) {
      const b = B(c, i), k = data.obs[c][i];
      if (!b || !k) { hips[c].push(null); continue; }
      const A = new Array(9).fill(0), g = [0, 0, 0];
      let n = 0;
      for (const j of BODY) {
        const vis = k[j * 3 + 2];
        if (vis < 0.5) continue;
        const a = (k[j * 3] - w / 2) / f0, bb = (k[j * 3 + 1] - h / 2) / f0, X = b[j * 3], Y = b[j * 3 + 1], Z = b[j * 3 + 2];
        for (const [row, rhs] of [[[1, 0, -a], a * Z - X], [[0, 1, -bb], bb * Z - Y]]) {
          for (let p = 0; p < 3; p++) { for (let q = 0; q < 3; q++) A[p * 3 + q] += vis * row[p] * row[q]; g[p] += vis * row[p] * rhs; }
        }
        n++;
      }
      const Ai = n >= 6 && inv3(A);
      const hp = Ai ? mv3(Ai, g) : null;
      hips[c].push(hp && hp[2] > 0.3 ? hp : null);
    }
  }
  const cams = [];
  for (let c = 0; c < C; c++) {
    if (c === ref) { cams[c] = camOf(data.cams[c], I3(), [0, 0, 0], f0); continue; }
    const d = [[], [], []];
    for (let i = 0; i < data.times.length; i++) {
      const a = hips[ref][i], b = hips[c][i];
      if (!a || !b) continue;
      const tt = sub(b, mv3(Rs[c], a));
      for (let p = 0; p < 3; p++) d[p].push(tt[p]);
    }
    if (d[0].length < 10) return null;
    cams[c] = camOf(data.cams[c], Rs[c], d.map(median), f0);
  }
  return cams;
}

// ----- 2b. first guess from the 2D points alone (the essential matrix, camera by camera against the reference) -----
function initEssential(data, ref, f0, r) {
  const C = data.cams.length, cams = [];
  const n0 = (c, k, j) => [(k[j * 3] - data.cams[c].w / 2) / f0, (k[j * 3 + 1] - data.cams[c].h / 2) / f0];
  cams[ref] = camOf(data.cams[ref], I3(), [0, 0, 0], f0);
  let base = null;   // (point, depth in ref) triangulated with the first other camera, for the others' scale
  for (let c = 0; c < C; c++) {
    if (c === ref) continue;
    const P = [];
    for (let i = 0; i < data.times.length; i++) {
      const a = data.obs[ref][i], b = data.obs[c][i];
      if (!a || !b) continue;
      for (const j of BODY) if (a[j * 3 + 2] >= 0.6 && b[j * 3 + 2] >= 0.6) P.push({ i, j, x: n0(ref, a, j), y: n0(c, b, j) });
    }
    if (P.length < 50) return null;
    const E = ransacE(P, r);
    if (!E) return null;
    const pose = poseFromE(E.E, E.inliers);
    if (!pose) return null;
    let cam = camOf(data.cams[c], pose.R, pose.t, f0);
    if (!base) base = { cam, c };
    else {
      // the scale against the first pair: depths in the reference camera of the same points from both pairs
      const ratios = [];
      for (let i = 0; i < data.times.length; i += 3) {
        const kr = data.obs[ref][i], k1 = data.obs[base.c][i], kc = data.obs[c][i];
        if (!kr || !k1 || !kc) continue;
        for (const j of BODY) {
          if (kr[j * 3 + 2] < 0.6 || k1[j * 3 + 2] < 0.6 || kc[j * 3 + 2] < 0.6) continue;
          const o = { c: cams[ref], u: kr[j * 3], v: kr[j * 3 + 1], w: 1 };
          const A = triangulate([o, { c: base.cam, u: k1[j * 3], v: k1[j * 3 + 1], w: 1 }], { refine: 0, reject: false });
          const Bp = triangulate([o, { c: cam, u: kc[j * 3], v: kc[j * 3 + 1], w: 1 }], { refine: 0, reject: false });
          if (A && Bp && A.X[2] > 0 && Bp.X[2] > 0) ratios.push(A.X[2] / Bp.X[2]);
        }
      }
      if (ratios.length < 20) return null;
      cam = camOf(data.cams[c], pose.R, scale(pose.t, median(ratios)), f0);
    }
    cams[c] = cam;
  }
  return cams;
}

function eightPoint(P) {
  const M = new Float64Array(81);
  for (const { x: [x1, y1], y: [x2, y2] } of P) {
    const row = [x2 * x1, x2 * y1, x2, y2 * x1, y2 * y1, y2, x1, y1, 1];
    for (let i = 0; i < 9; i++) for (let j = 0; j < 9; j++) M[i * 9 + j] += row[i] * row[j];
  }
  const e = eigSym(M, 9).vectors[0];
  // the nearest essential matrix: singular values (s, s, 0)
  const { U, S, V } = svd3(e);
  const s = (S[0] + S[1]) / 2;
  return mul3(mul3(U, [s, 0, 0, 0, s, 0, 0, 0, 0]), tr3(V));
}
// x2^T E x1 = 0; Sampson distance
function sampson(E, x1, x2) {
  const a = [x1[0], x1[1], 1], b = [x2[0], x2[1], 1];
  const Ea = mv3(E, a), Etb = mv3(tr3(E), b), e = dot(b, Ea);
  return (e * e) / (Ea[0] ** 2 + Ea[1] ** 2 + Etb[0] ** 2 + Etb[1] ** 2);
}
function ransacE(P, r, iters = 300, thr = (6 / 1000) ** 2) {
  let best = null;
  for (let it = 0; it < iters; it++) {
    const s = [];
    for (let k = 0; k < 8; k++) s.push(P[Math.floor(r() * P.length)]);
    const E = eightPoint(s), inl = P.filter((p) => sampson(E, p.x, p.y) < thr);
    if (!best || inl.length > best.inliers.length) best = { E, inliers: inl };
  }
  if (!best || best.inliers.length < 30) return null;
  return { E: eightPoint(best.inliers), inliers: best.inliers };
}
// singular value decomposition of a 3x3 (from the eigen of A^T A)
export function svd3(A) {
  const ev = eigSym(mul3(tr3(A), A), 3);
  const vs = [ev.vectors[2], ev.vectors[1], ev.vectors[0]], S = [ev.values[2], ev.values[1], ev.values[0]].map((x) => Math.sqrt(Math.max(0, x)));
  const us = [0, 1].map((k) => unit(mv3(A, vs[k])));
  // the third from A itself unless it's (nearly) singular there, as an essential matrix is
  us.push(S[2] > 1e-9 * S[0] ? unit(mv3(A, vs[2])) : cross(us[0], us[1]));
  const V = [0, 1, 2].flatMap((r) => vs.map((v) => v[r])), U = [0, 1, 2].flatMap((r) => us.map((u) => u[r]));
  return { U, S, V };
}
function poseFromE(E, P) {
  let { U, V } = svd3(E);
  const det = (M) => M[0] * (M[4] * M[8] - M[5] * M[7]) - M[1] * (M[3] * M[8] - M[5] * M[6]) + M[2] * (M[3] * M[7] - M[4] * M[6]);
  if (det(U) < 0) U = U.map((x, i) => (i % 3 === 2 ? -x : x));
  if (det(V) < 0) V = V.map((x, i) => (i % 3 === 2 ? -x : x));
  const W = [0, -1, 0, 1, 0, 0, 0, 0, 1];
  const Rs = [mul3(mul3(U, W), tr3(V)), mul3(mul3(U, tr3(W)), tr3(V))], u3 = [U[2], U[5], U[8]];
  let best = null;
  for (const R of Rs) for (const t of [u3, scale(u3, -1)]) {
    const c0 = { R: I3(), t: [0, 0, 0], f: 1, cx: 0, cy: 0 }, c1 = { R, t, f: 1, cx: 0, cy: 0 };
    let front = 0;
    for (let k = 0; k < P.length; k += Math.max(1, Math.floor(P.length / 200))) {
      const p = P[k], X = triangulate([{ c: c0, u: p.x[0], v: p.x[1], w: 1 }, { c: c1, u: p.y[0], v: p.y[1], w: 1 }], { refine: 0, reject: false });
      if (X && X.X[2] > 0 && mv3(R, X.X)[2] + t[2] > 0) front++;
    }
    if (!best || front > best.front) best = { R, t, front };
  }
  return best;
}

// ----- 3. bundle adjustment -----
function huber(r, k) { return r <= k ? r * r : 2 * k * r - k * k; }

// prior: { f: [each camera's usual focal length], w: [its weight] } - a gentle pull toward an ordinary lens, for when
// the take can't tell a wide lens near from a narrow one further off (two cameras, little of the body in common)
export function bundleAdjust(cams, pts, { iters = 40, fixed = 0, kPx = 12, fixFocal = false, fixLens = false, prior = null, log = () => {} } = {}) {
  // per camera NP parameters: a turn (3), a move (3), the focal length, the lens's two distortion terms
  const C = cams.length, NP = 9, n = NP * C, lensFree = !fixFocal && !fixLens;
  const pull = (cs) => (prior && !fixFocal ? cs.reduce((s, c, k) => s + prior.w[k] * (c.f - prior.f[k]) ** 2 + (lensFree ? (prior.wk || 0) * ((c.k1 || 0) ** 2 + (c.k2 || 0) ** 2) : 0), 0) : 0);
  const cost = (cs, ps) => dataCost(cs, ps) + pull(cs);
  const dataCost = (cs, ps) => {
    let s = 0;
    for (const p of ps) for (const o of p.obs) {
      const q = project(cs[o.c], p.X);
      s += o.w * (q[2] > 0 ? huber(Math.hypot(q[0] - o.u, q[1] - o.v), kPx) : 1e6);
    }
    return s;
  };
  let cur = cost(cams, pts), lambda = 1e-3;
  for (let it = 0; it < iters; it++) {
    const U = new Float64Array(n * n), g = new Float64Array(n), blocks = [];
    for (const p of pts) {
      const V = new Array(9).fill(0), gp = [0, 0, 0], Ws = [];
      for (const o of p.obs) {
        const c = cams[o.c], RX = mv3(c.R, p.X), xc = add(RX, c.t);
        if (!(xc[2] > 0)) continue;
        const q = projectCam(c, xc, true), r = [q.u - o.u, q.v - o.v], rn = Math.hypot(r[0], r[1]);
        const w = o.w * (rn <= kPx ? 1 : kPx / rn);
        const Jp = q.J;
        const Sk = skew(RX).map((x) => -x);   // d(exp(w) R X)/dw = -[RX]x
        // d(u, v) / d(f, k1, k2): the distorted normalised point, and f times it by r^2 and r^4
        const Jc = [0, 1].map((a) => {
          const xn = a ? q.y : q.x;
          return [...mul13r(Jp[a], Sk), ...Jp[a], fixFocal ? 0 : xn * q.d, lensFree ? c.f * xn * q.r2 : 0, lensFree ? c.f * xn * q.r2 * q.r2 : 0];
        });
        const Jx = [0, 1].map((a) => mul13(Jp[a], c.R));
        const base = o.c * NP;
        for (let a = 0; a < 2; a++) {
          for (let i = 0; i < NP; i++) {
            g[base + i] -= w * Jc[a][i] * r[a];
            for (let j = 0; j < NP; j++) U[(base + i) * n + base + j] += w * Jc[a][i] * Jc[a][j];
          }
          for (let i = 0; i < 3; i++) { gp[i] -= w * Jx[a][i] * r[a]; for (let j = 0; j < 3; j++) V[i * 3 + j] += w * Jx[a][i] * Jx[a][j]; }
        }
        const W = new Array(NP * 3).fill(0);
        for (let a = 0; a < 2; a++) for (let i = 0; i < NP; i++) for (let j = 0; j < 3; j++) W[i * 3 + j] += w * Jc[a][i] * Jx[a][j];
        Ws.push({ c: o.c, W });
      }
      blocks.push({ V, gp, Ws });
    }
    if (prior && !fixFocal) for (let k = 0; k < C; k++) {
      const i = k * NP + 6; U[i * n + i] += prior.w[k]; g[i] -= prior.w[k] * (cams[k].f - prior.f[k]);
      if (lensFree && prior.wk) for (const [d, kv] of [[7, cams[k].k1 || 0], [8, cams[k].k2 || 0]]) { const j = k * NP + d; U[j * n + j] += prior.wk; g[j] -= prior.wk * kv; }
    }
    let accepted = false;
    for (let tries = 0; tries < 10 && !accepted; tries++) {
      const S = Float64Array.from(U), rhs = Float64Array.from(g);
      for (let i = 0; i < n; i++) S[i * n + i] = U[i * n + i] * (1 + lambda) + 1e-9;
      const Vis = [];
      for (const b of blocks) {
        const V = b.V.slice();
        for (let i = 0; i < 3; i++) V[i * 4] = V[i * 4] * (1 + lambda) + 1e-9;
        const Vi = inv3(V);
        Vis.push(Vi);
        if (!Vi) continue;
        const WV = b.Ws.map(({ W }) => { const out = new Array(NP * 3).fill(0); for (let i = 0; i < NP; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) out[i * 3 + j] += W[i * 3 + k] * Vi[k * 3 + j]; return out; });
        b.Ws.forEach(({ c: c1 }, x) => {
          const A = WV[x];
          for (let i = 0; i < NP; i++) rhs[c1 * NP + i] -= A[i * 3] * b.gp[0] + A[i * 3 + 1] * b.gp[1] + A[i * 3 + 2] * b.gp[2];
          b.Ws.forEach(({ c: c2, W }) => {
            for (let i = 0; i < NP; i++) for (let j = 0; j < NP; j++) S[(c1 * NP + i) * n + c2 * NP + j] -= A[i * 3] * W[j * 3] + A[i * 3 + 1] * W[j * 3 + 1] + A[i * 3 + 2] * W[j * 3 + 2];
          });
        });
      }
      const pin = (k) => { for (let i = 0; i < n; i++) { S[k * n + i] = 0; S[i * n + k] = 0; } S[k * n + k] = 1; rhs[k] = 0; };
      for (let i = 0; i < 6; i++) pin(fixed * NP + i);
      for (let c = 0; c < C; c++) { if (fixFocal) pin(c * NP + 6); if (!lensFree) { pin(c * NP + 7); pin(c * NP + 8); } }
      const dc = cholSolve(S, rhs, n);
      if (!dc) { lambda *= 10; continue; }
      const nc = cams.map((c, k) => ({ ...c, R: mul3(expRot([dc[k * NP], dc[k * NP + 1], dc[k * NP + 2]]), c.R), t: add(c.t, [dc[k * NP + 3], dc[k * NP + 4], dc[k * NP + 5]]), f: c.f + dc[k * NP + 6],
        k1: (c.k1 || 0) + dc[k * NP + 7], k2: (c.k2 || 0) + dc[k * NP + 8] }));
      const np = pts.map((p, x) => {
        const b = blocks[x], Vi = Vis[x];
        if (!Vi) return p;
        const r = b.gp.slice();
        for (const { c, W } of b.Ws) for (let j = 0; j < 3; j++) for (let i = 0; i < NP; i++) r[j] -= W[i * 3 + j] * dc[c * NP + i];
        return { ...p, X: add(p.X, mv3(Vi, r)) };
      });
      const nw = cost(nc, np);
      if (nw < cur && nc.every((c) => c.f > 50 && Math.abs(c.k1) < 1.5 && Math.abs(c.k2) < 1.5)) {
        const gain = (cur - nw) / cur;
        cams = nc; pts = np; cur = nw; lambda = Math.max(lambda / 3, 1e-9); accepted = true;
        log(`  bundle ${it}: cost ${cur.toFixed(0)} (λ ${lambda.toExponential(1)})`);
        if (gain < 1e-6) return { cams, pts, cost: cur, data: dataCost(cams, pts) };
      } else lambda *= 6;
    }
    if (!accepted) break;
  }
  return { cams, pts, cost: cur, data: dataCost(cams, pts) };
}
const mul13r = (r, M) => [0, 1, 2].map((j) => r[0] * M[j] + r[1] * M[3 + j] + r[2] * M[6 + j]);

// ----- 4. the world: up, the floor, scale, origin, heading -----
export function worldFrame(data, cams, { height = 1.75, ref = 0 } = {}) {
  const pts = [];   // per sampled frame: joints
  for (let i = 0; i < data.times.length; i += 2) {
    const J = {};
    for (const j of [2, 5, 11, 12, 23, 24, 27, 28, 29, 30, 31, 32]) { const r = triangulate(viewsOf(data, cams, i, j, 0.5)); if (r && r.err < 25) J[j] = r.X; }
    pts.push(J);
  }
  // up: ankles to shoulders, or with the feet out of view hips to shoulders
  // (each side on its own: a frame with one shoulder and the joint below it on that side counts)
  const upFrom = (lo) => { let u = [0, 0, 0], n = 0; for (const J of pts) for (const [s, l] of [[11, lo[0]], [12, lo[1]]]) if (J[s] && J[l]) { u = add(u, unit(sub(J[s], J[l]))); n += 0.5; } return { u: unit(u), n: Math.floor(n) }; };
  let U = upFrom([27, 28]);
  const feetSeen = U.n >= 20;
  if (!feetSeen) U = upFrom([23, 24]);
  if (!U.n) throw new Error('No frames with the shoulders and hips seen by two cameras at once.');
  const up = U.u;
  const feet = [], eyes = [], hips = [], hipH = [], torso = [];
  for (const J of pts) {
    for (const j of [29, 30, 31, 32]) if (J[j]) feet.push(dot(J[j], up));
    if (J[2] && J[5]) eyes.push(dot(add(J[2], J[5]), up) / 2);
    if (J[23] && J[24]) { const h = scale(add(J[23], J[24]), 0.5); hips.push(h); hipH.push(dot(h, up)); if (J[2] && J[5]) torso.push(dot(add(J[2], J[5]), up) / 2 - dot(h, up)); }
  }
  // the scale and the floor: from the feet and the eyes (eye height 93.6% of stature), or without feet from the eyes over
  // the hips (40.6%) and the hips' height (53%) - Drillis and Contini's proportions; standing frames by the 90th percentile
  let s, floor;
  if (feetSeen && feet.length >= 30) {
    floor = quantile(feet, 0.02);
    const eyeH = quantile(eyes, 0.9) - floor;
    if (!(eyeH > 0)) throw new Error('Could not tell where the floor and the eyes are.');
    s = (height * 0.936) / eyeH;
  } else {
    const t = quantile(torso, 0.9);
    if (!(t > 0)) throw new Error('Could not see the eyes and hips together to judge the scale.');
    s = (height * 0.406) / t;
    floor = quantile(hipH, 0.9) - (height * 0.53) / s;
  }
  let o = hips.reduce((a, b) => add(a, b), [0, 0, 0]);
  o = scale(o, 1 / (hips.length || 1));
  o = sub(o, scale(up, dot(o, up) - floor));   // on the floor
  // the reference camera's centre, along the floor from the origin, is +z
  const cRef = scale(mv3(tr3(cams[ref].R), cams[ref].t), -1);
  let z = sub(cRef, o);
  z = unit(sub(z, scale(up, dot(z, up))));
  const x = cross(up, z), Q = [...x, ...up, ...z];   // rows: the new axes in the old frame
  const out = cams.map((c) => ({ ...c, R: mul3(c.R, tr3(Q)), t: scale(add(mv3(c.R, o), c.t), s) }));
  return { cams: out, scale: s, feet: feetSeen };
}

export const centre = (c) => scale(mv3(tr3(c.R), c.t), -1);

// ----- all of it -----
export function calibrate(take, { height = 1.75, maxFrames = 240, seed = 7, log = () => {}, ids, f0: fStart } = {}) {
  const data = resample(take, { ids });
  if (data.cams.length < 2) throw new Error('A calibration needs two or more cameras that saw someone.');
  if (data.times.length < 60) throw new Error('The take is too short: the cameras overlap for under two seconds.');
  const C = data.cams.length;
  const seen = data.obs.map((o) => o.filter(Boolean).length);
  const ref = seen.indexOf(Math.max(...seen));
  log(`${C} cameras, ${data.times.length} frames on the timeline (${(data.times.length / 30).toFixed(1)} s); reference ${data.cams[ref].name}`);
  // how much of the body each camera saw: a calibration from cameras that saw little of it in common is loose
  const coverage = data.cams.map((c, k) => {
    const fr = data.obs[k].filter(Boolean);
    const part = (js) => fr.filter((o) => js.filter((j) => o[j * 3 + 2] >= 0.5).length >= js.length / 2).length / (fr.length || 1);
    return { id: c.id, feet: part([27, 28, 29, 30, 31, 32]), knees: part([25, 26]) };
  });
  for (const [k, c] of coverage.entries()) if (c.feet < 0.5) log(`${data.cams[k].name} saw the feet in only ${Math.round(c.feet * 100)}% of the take${c.knees < 0.5 ? ` (the knees in ${Math.round(c.knees * 100)}%)` : ''}: stand it further back so it sees all of you`);

  // points for the bundle: frames spread over the take, joints seen by two or more cameras
  const step = Math.max(1, Math.floor(data.times.length / maxFrames));
  const mkPts = (cams) => {
    const pts = [];
    for (let i = 0; i < data.times.length; i += step) for (const j of BODY) {
      const v = viewsOf(data, cams, i, j, 0.5);
      if (v.length < 2) continue;
      const r = triangulate(v);
      if (!r || r.err > 60) continue;
      pts.push({ X: r.X, obs: v.map((o) => ({ c: cams.indexOf(o.c), u: o.u, v: o.v, w: o.w })) });
    }
    return pts;
  };
  const prior = { f: data.cams.map((c) => PRIOR.k * Math.max(c.w, c.h)), w: [] };

  // from one starting lens: a first guess, then the bundle
  const solveFrom = (f0, say) => {
    // the first guess: the world landmarks every way round, else the essential matrix
    let best = null;
    for (const sg of SIGNS) {
      const cams = initWorld(data, ref, f0, sg);
      if (!cams) continue;
      const sc = scoreCams(data, cams);
      if (!best || sc < best.score) best = { cams, score: sc, how: `world landmarks (axes ${sg.map((x) => (x > 0 ? '+' : '-')).join('')})` };
    }
    if (!best || !(best.score < 40)) {
      // several random samplings (RANSAC), the best kept
      for (let k = 0; k < 4 && !(best && best.score < 8); k++) {
        const r = (() => { let s = seed + k * 7919; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })();
        const cams = initEssential(data, ref, f0, r);
        const sc = cams ? scoreCams(data, cams) : Infinity;
        if (cams && (!best || sc < best.score)) best = { cams, score: sc, how: 'essential matrix' };
      }
    }
    if (!best || !isFinite(best.score)) return null;
    say(`from a ${(2 * Math.atan(Math.max(data.cams[0].w, data.cams[0].h) / 2 / f0) * 180 / Math.PI).toFixed(0)}° start: first guess from the ${best.how}, ${best.score.toFixed(1)} px median`);
    // focal lengths held first (a poor guess of the cameras makes a free focal wander), then free with a gentle pull
    // toward an ordinary lens (PRIOR), then free without it: a lens the pull moved a lot for next to no better fit is
    // one the take doesn't pin down, and is reported as a guess
    let pts = mkPts(best.cams);
    if (pts.length < 100) return null;
    let cams = bundleAdjust(best.cams, pts, { fixed: ref, fixFocal: true, log, iters: 15 }).cams;
    pts = mkPts(cams);
    if (pts.length < 100) return null;
    const wsum = pts.reduce((x, p) => x + p.obs.reduce((y, o) => y + o.w, 0), 0);
    const pr = { f: prior.f, w: prior.f.map((f) => (PRIOR.perObs * wsum) / (PRIOR.sigma * f) ** 2), wk: (PRIOR.perObs * wsum) / PRIOR.lens ** 2 };
    // the lens's bend kept only where it earns its place: fitted both ways, and the bend kept only for a fit 5% better
    // (a lens that bends: 30-50% better; a real two-camera take: 2-3%, and there the freedom went into the ambiguity -
    // the lens 20 degrees wider and bent hard one way and back the other)
    const bent = bundleAdjust(cams, pts, { fixed: ref, prior: pr, log, iters: 60 });
    // (straight from where the bent fit ended, its bend taken out: from the first guess it could stick somewhere worse)
    const straight = bundleAdjust(bent.cams.map((c) => ({ ...c, k1: 0, k2: 0 })), bent.pts, { fixed: ref, prior: pr, fixLens: true, log: () => {}, iters: 60 });
    const lensKept = bent.data < straight.data * (1 - LENS_GAIN);
    const held = lensKept ? bent : straight;
    const free = bundleAdjust(held.cams, held.pts, { fixed: ref, fixLens: !lensKept, log: () => {}, iters: 40 });
    cams = held.cams;
    const weak = cams.map((c, k) => Math.abs(free.cams[k].f / c.f - 1) > 0.08 && held.data <= free.data * 1.03);
    return { best, held, free, cams, weak, score: held.cost / wsum, lens: { kept: lensKept, gain: 1 - bent.data / straight.data } };
  };
  // a two-camera take can have more than one fit nearly as good: start from a wide, an ordinary and a narrow lens and
  // keep the best
  const maxDim = Math.max(...data.cams.map((c) => Math.max(c.w, c.h)));
  let sol = null;
  for (const k of fStart ? [fStart / maxDim] : C > 2 ? [0.8] : [0.55, 0.8, 1.1]) {
    const r = solveFrom(k * maxDim, log);
    if (r && (!sol || r.score < sol.score)) sol = r;
  }
  if (!sol) throw new Error('Could not make a first guess at where the cameras are, or too few joints were seen by two cameras at once. Do the cameras each see most of the body for most of the take?');
  const { best, held, free, weak } = sol;
  log(sol.lens.kept ? `the lenses' bend fitted (${(sol.lens.gain * 100).toFixed(0)}% better than straight)` : `the lenses taken as straight (their bend fitted only ${(sol.lens.gain * 100).toFixed(1)}% better)`);
  let cams = sol.cams;
  if (weak.some(Boolean)) log(`lens width not pinned down by this take for ${cams.filter((_, k) => weak[k]).map((c) => c.name).join(', ')}: kept near an ordinary lens (free, it would drift to ${cams.map((c, k) => (weak[k] ? `${free.cams[k].f.toFixed(0)} px` : null)).filter(Boolean).join(', ')} for ${(100 * (1 - free.data / held.data)).toFixed(1)}% better fit)`);
  const W = worldFrame(data, cams, { height, ref });
  cams = W.cams;
  if (!W.feet) log('the feet were out of view: the floor and the scale are judged from the hips and eyes instead (less sure)');

  // how well it fits: every joint of every frame
  const per = cams.map(() => []);
  let tri = 0;
  for (let i = 0; i < data.times.length; i++) for (const j of BODY) {
    const v = viewsOf(data, cams, i, j, 0.5);
    const r = triangulate(v);
    if (!r) continue;
    tri++;
    for (const o of v) { const p = project(o.c, r.X); per[cams.indexOf(o.c)].push(Math.hypot(p[0] - o.u, p[1] - o.v)); }
  }
  const report = {
    how: best.how, lens: sol.lens, frames: data.times.length, triangulated: tri, feet: W.feet, objective: held.cost, coverage,
    cams: cams.map((c, k) => ({ id: c.id, name: c.name, f: c.f, k1: c.k1 || 0, k2: c.k2 || 0, guessed: weak[k], fov: (2 * Math.atan(c.w / 2 / c.f) * 180) / Math.PI, pos: centre(c), px: median(per[k]), px90: quantile(per[k], 0.9) })),
  };
  log(report.cams.map((c) => `${c.name}: f ${c.f.toFixed(0)} px (${c.fov.toFixed(0)}° across), lens k1 ${c.k1.toFixed(3)} k2 ${c.k2.toFixed(3)}, at ${c.pos.map((x) => x.toFixed(2)).join(', ')} m, ${c.px.toFixed(1)} px median error`).join('\n'));
  return {
    version: 1, created: new Date().toISOString(), height, ref: data.cams[ref].id,
    cams: Object.fromEntries(cams.map((c) => [c.id, { name: c.name, lens: take.cams[c.id]?.info?.cam?.label || null, w: c.w, h: c.h, f: c.f, k1: c.k1 || 0, k2: c.k2 || 0, cx: c.cx, cy: c.cy, R: c.R, t: c.t }])),
    report,
  };
}

// cameras of a saved calibration, as triangulate wants them
export function camsOf(calib) { return Object.entries(calib.cams).map(([id, c]) => ({ id, ...c })); }
