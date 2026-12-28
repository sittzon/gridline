// The parachute (writeCanopy; main.js drawChutes, the paradrop raids, the kite balloons' observers): a ram-air canopy of nine
// cells blown up by the air through their open noses, on lines gathered at a slider and four risers. Its meshes are made here
// (canopyMeshes), nothing to download: one inflated cell, its trailing edge apart, hinged - pulled down on the side he steers to,
// both to flare - and the panel hanging at either tip, at three levels of detail; MAT.CANOPY lights them as thin fabric, the
// sun shining through. It fills from its middle outward as it opens, and once he's down it falls over behind him.
import { mat4 } from '/fieldkit/core/math.js';
import { MAT, SHAPE, MESH } from './renderer.js';

// N cells `step` rad apart round an arc of radius R; chord: nose to tail (m); up: the arc's top over the shoulders' height; ahead: how
// far ahead of him it flies; trim: its nose down (rad); hinge: where along the chord (0 its middle) the trailing edge turns
const C = { N: 9, step: 0.205, R: 4.6, chord: 2.95, up: 4.75, shoulder: 1.42, ahead: 1.15, trim: 0.11, hinge: 0.2 };
const CELL = 2 * C.R * Math.sin(C.step / 2), WEDGE = 2 * C.chord * Math.tan(C.step / 2) / CELL;   // (a cell is wider at its top, so that it meets the next round the arc)
// the aerofoil, in chords: its upper side from the open nose's lip back, its lower side from the lower lip
const UP = [[-0.482, 0.068], [-0.46, 0.088], [-0.41, 0.108], [-0.33, 0.126], [-0.22, 0.135], [-0.1, 0.133], [0.02, 0.121], [0.12, 0.103], [0.2, 0.084], [0.3, 0.058], [0.4, 0.03], [0.5, 0.004]];
const LOW = [[-0.425, -0.02], [-0.37, -0.024], [-0.26, -0.024], [-0.1, -0.02], [0.06, -0.012], [0.2, -0.005], [0.35, 0], [0.5, 0.001]];
const at = (P, z) => { let k = 1; while (k < P.length - 1 && P[k][0] < z) k++; const [a, b] = [P[k - 1], P[k]]; return a[1] + (b[1] - a[1]) * (z - a[0]) / (b[0] - a[0]); };
const HINGE_Y = at(UP, C.hinge);
const puff = (z) => Math.min(1, (z + 0.56) * 7) * Math.min(1, (0.52 - z) * 2.6);   // (how far the fabric bulges out between the ribs, along the chord)

function mesh() {
  const v = [], idx = [];
  return {
    // a sheet of fabric across the cell: rows of [z, y, bulge, ao] from front to back (or round the nose), n strips wide; out: which way it faces
    sheet(rows, n, out, oy = 0, oz = 0) {
      const p = (r, u) => [u * (1 + WEDGE * Math.max(0, r[1])), r[1] + r[2] * (1 - 4 * u * u) - oy, r[0] - oz], base = v.length / 7, W = n + 1;
      for (let j = 0; j < rows.length; j++) for (let i = 0; i <= n; i++) {
        const u = i / n - 0.5, e = 1e-3, a = p(rows[j], u - e), b = p(rows[j], u + e), c = p(rows[Math.max(0, j - 1)], u), d = p(rows[Math.min(rows.length - 1, j + 1)], u);
        const s = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], t = [d[0] - c[0], d[1] - c[1], d[2] - c[2]];
        let m = [s[1] * t[2] - s[2] * t[1], s[2] * t[0] - s[0] * t[2], s[0] * t[1] - s[1] * t[0]];
        const l = Math.hypot(...m) * (m[1] * out[1] + m[2] * out[2] < 0 ? -1 : 1) || 1; m = m.map((k) => k / l);
        v.push(...p(rows[j], u), ...m, rows[j][3] * (1 - 0.12 * Math.abs(2 * u) ** 6));
      }
      for (let j = 0; j + 1 < rows.length; j++) for (let i = 0; i < n; i++) { const a = base + j * W + i; this.tri(a, a + 1, a + W + 1); this.tri(a, a + W + 1, a + W); }
    },
    tri(a, b, c) {   // (turned to face as its corners' normals do together)
      const P = (k) => v.slice(k * 7, k * 7 + 3), [p, q, r] = [P(a), P(b), P(c)], s = q.map((x, k) => x - p[k]), t = r.map((x, k) => x - p[k]);
      const N = (k) => v[a * 7 + k] + v[b * 7 + k] + v[c * 7 + k], d = (s[1] * t[2] - s[2] * t[1]) * N(3) + (s[2] * t[0] - s[0] * t[2]) * N(4) + (s[0] * t[1] - s[1] * t[0]) * N(5);
      idx.push(a, ...(d < 0 ? [c, b] : [b, c]));
    },
    flat(top, bottom, u = 0, ao = []) {   // a flat panel between two lines, both its sides (u: at that rib of the cell)
      const X = (y) => u * (1 + WEDGE * Math.max(0, y));
      for (const s of [-1, 1]) { const base = v.length / 7; top.forEach(([z, y], k) => { const o = ao[k] ?? 1; v.push(X(y) + s * 0.004, y, z, s, 0, 0, o, X(bottom[k]) + s * 0.004, bottom[k], z, s, 0, 0, o * 0.9); }); for (let k = 0; k + 1 < top.length; k++) { const a = base + k * 2; this.tri(a, a + 1, a + 3); this.tri(a, a + 3, a + 2); } }
    },
    done() {
      const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i < v.length; i += 7) for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], v[i + k]); max[k] = Math.max(max[k], v[i + k]); }
      return { verts: new Float32Array(v), idx: new Uint16Array(idx), min, max };
    },
  };
}
export function canopyMeshes() {
  const out = {};
  for (const [lod, n, ups, lows, tu, tl] of [['', 6, [0, 1, 2, 3, 4, 6, 7, 8], [0, 1, 2, 3, 4, 5], [8, 9, 10, 11], [5, 6, 7]], ['_l1', 4, [0, 2, 4, 6, 8], [0, 2, 5], [8, 10, 11], [5, 7]], ['_l2', 2, [0, 3, 8], [0, 5], [8, 11], [5, 7]]]) {
    const up = (k) => [UP[k][0], UP[k][1], 0.036 * puff(UP[k][0]), 1], low = (k) => [LOW[k][0], LOW[k][1], -0.02 * puff(LOW[k][0]), 1];
    const cell = mesh(), tail = mesh(), side = mesh();
    cell.sheet(ups.map(up), n, [0, 1, -0.3]); cell.sheet(lows.map(low), n, [0, -1, 0]);
    const lip = up(0), lower = low(0);   // the open nose: dark inside
    cell.sheet([[lip[0], lip[1], lip[2], 0.3], [-0.42, 0.05, 0, 0.05], [-0.33, 0.02, 0, 0.02], [-0.37, -0.012, 0, 0.05], [lower[0], lower[1], lower[2], 0.3]], n, [0, 0, -1]);
    for (const u of [-0.5, 0.5]) cell.flat([lip, [-0.425, at(UP, -0.425)], [-0.32, at(UP, -0.32)]], [lip[1] - 0.004, lower[1], at(LOW, -0.32)], u, [0.22, 0.09, 0.03]);   // (the ribs either side of it)
    tail.sheet(tu.map(up), n, [0, 1, 0.3], HINGE_Y, C.hinge); tail.sheet(tl.map(low), n, [0, -1, 0], HINGE_Y, C.hinge);
    const zs = lod === '_l2' ? [-0.47, -0.1, 0.46] : [-0.48, -0.4, -0.25, -0.05, 0.15, 0.3, 0.48];
    side.flat(zs.map((z) => [z, at(UP, z)]), zs.map((z) => -0.03 - 0.2 * Math.max(0, Math.min(1, (z + 0.5) * 8)) * Math.max(0, Math.min(1, (0.44 - z) * 1.7))));
    Object.assign(out, { [`chute_cell${lod}`]: cell.done(), [`chute_tail${lod}`]: tail.done(), [`chute_side${lod}`]: side.done() });
  }
  return out;
}

// each side's fabric: two drab shades of its own, and its colour, faded, on the middle cell and the tips (the user's call: no livelier than the uniforms)
const FABRIC = [{ a: [0.125, 0.138, 0.115], b: [0.145, 0.158, 0.132], own: [0.075, 0.1, 0.145] }, { a: [0.195, 0.172, 0.135], b: [0.222, 0.197, 0.155], own: [0.2, 0.11, 0.075] }];
const LINE = [0.3, 0.29, 0.25], HAZE = [0.52, 0.56, 0.6], WEB = [0.14, 0.15, 0.11], GRIP = [0.3, 0.15, 0.09], NONE = [0, 0];
const A = mat4.create(), B = mat4.create(), K = mat4.create(), M = mat4.create(), T = mat4.create(), p0 = [0, 0, 0], p1 = [0, 0, 0], p2 = [0, 0, 0];
const clamp01 = (v) => Math.max(0, Math.min(1, v)), ease = (v) => { const u = 1 - clamp01(v); return 1 - u * u * u; }, soft = (v) => { const u = clamp01(v); return u * u * (3 - 2 * u); };
const on = (m, x, y, z, o) => mat4.transformPoint(m, x, y, z, o);

// age: s since it opened (99: long since); pull: the toggles, [left, right] in m; d: how far off the eye is, px: a pixel's size
// there (m); down: s since he touched down (it falls over and is gathered in, gone after CANOPY_DOWN), ground(x, z): the land under it
export const CANOPY_DOWN = 5;
export function writeCanopy(w, { x, y, z, yaw, age = 99, team = 0, pull = NONE, d = 0, px = 0.001, down = -1, ground = null }) {
  const F = FABRIC[team] || FABRIC[0], lod = d < 26 ? '' : d < 80 ? '_l1' : '_l2', cell = MESH['chute_cell' + lod], tail = MESH['chute_tail' + lod], side = MESH['chute_side' + lod];
  if (cell === undefined) return;
  const fall = down >= 0 ? soft(down / 1.5) : 0, gone = down >= 0 ? soft((down - 2.2) / (CANOPY_DOWN - 2.2)) : 0;
  // it bursts open: the lines draw out, the cells fill from the middle outward and it spreads, a little past its span and back;
  // then it sways under its own weight, less and less, banks into a turn, and rocks back as he flares
  const spread = ease(age / 0.55), wild = Math.exp(-age * 1.6), swing = Math.sin(age * 3.1) * wild * 0.1 + Math.sin(age * 0.9) * 0.012;
  const span = (0.16 + 0.84 * spread) * (1 + 0.07 * Math.sin(Math.min(age, 1.2) * 5.2) * wild), up = C.up * (0.5 + 0.5 * ease(age / 0.3));
  const bank = (pull[0] - pull[1]) * 0.55, flare = Math.min(pull[0], pull[1]);
  mat4.compose(B, x, y + C.shoulder, z, yaw, (swing + flare * 0.3) * (1 - fall), (bank + Math.sin(age * 2.3) * wild * 0.07) * (1 - fall), 1, 1, 1);
  const chord = C.chord * (0.6 + 0.4 * spread) * (1 - 0.7 * gone), step = C.step * span, R = C.R;
  // the wing's own frame: its top middle, nose down by its trim, so the cells' ribs meet all along the arc; falling over, behind him and down
  mat4.compose(A, 0, up * (1 - fall), -C.ahead + fall * 4.8 * (1 - 0.55 * gone), 0, -C.trim * (1 - fall) + 3 * fall * (1 - fall), 0, 1, 1, 1); mat4.multiply(A, B, A);
  if (fall > 0) for (let r = 0; r <= C.N; r++) {   // on its way down the fabric hangs from rib to rib: the arc flattens out, folds up between them and settles on the land
    const s = r - C.N / 2, flat = step * (1 - 0.92 * fall), th = s * flat, Rf = R * step / flat * (1 - 0.16 * fall - 0.62 * gone), o = RIB[r];
    on(A, Math.sin(th) * Rf, (Math.cos(th) - 1) * Rf, fall * 0.5 * Math.sin(r * 2.3) * (1 - 0.6 * gone), o);
    const g = (ground ? ground(o[0], o[2]) : y) + 0.03 + (r & 1 ? 0.17 + 0.1 * Math.sin(r * 1.7) : 0) * (1 - 0.5 * gone) * fall;
    o[1] = Math.max(g, o[1] + (g - o[1]) * fall * fall);
  }
  for (let i = 0; i < C.N; i++) {
    const n = i - (C.N - 1) / 2, full = ease((age - 0.12 - Math.abs(n) * 0.06) / 0.4) * (1 + 0.05 * Math.sin(age * 2.4 + i * 1.7) * (0.4 + wild));   // (breathing)
    const col = n === 0 || Math.abs(n) === 4 ? F.own : i & 1 ? F.a : F.b;
    let thick = 0.22 + 0.78 * full, wide = 2 * R * Math.sin(step / 2) * 1.005;
    if (fall > 0) {
      thick *= 1 - 0.8 * fall * (0.85 + 0.15 * Math.sin(i * 2.7));   // (the air going out of it)
      const a = RIB[i], b = RIB[i + 1], X = p0, Y = p1; X[0] = b[0] - a[0]; X[1] = b[1] - a[1]; X[2] = b[2] - a[2];
      wide = Math.hypot(X[0], X[1], X[2]) || 1e-3; X[0] /= wide; X[1] /= wide; X[2] /= wide;
      Y[0] = A[9] * X[2] - A[10] * X[1]; Y[1] = A[10] * X[0] - A[8] * X[2]; Y[2] = A[8] * X[1] - A[9] * X[0];   // (up: across its chord and its width)
      const l = Math.hypot(Y[0], Y[1], Y[2]) || 1; Y[0] /= l; Y[1] /= l; Y[2] /= l;
      K[0] = X[0]; K[1] = X[1]; K[2] = X[2]; K[3] = 0; K[4] = Y[0]; K[5] = Y[1]; K[6] = Y[2]; K[7] = 0;
      K[8] = X[1] * Y[2] - X[2] * Y[1]; K[9] = X[2] * Y[0] - X[0] * Y[2]; K[10] = X[0] * Y[1] - X[1] * Y[0]; K[11] = 0;
      K[12] = (a[0] + b[0]) / 2; K[13] = (a[1] + b[1]) / 2; K[14] = (a[2] + b[2]) / 2; K[15] = 1;
    } else { const th = n * step; mat4.compose(K, Math.sin(th) * R, (Math.cos(th) - 1) * R, 0, 0, Math.sin(age * 7 + i * 1.3) * (0.002 + 0.06 * wild), -th, 1, 1, 1); mat4.multiply(K, A, K); }
    w.box(K, 0, 0, 0, wide, chord * thick, chord, col, MAT.CANOPY, cell, 0, 0, i + 0.5);
    // the trailing edge, turned down about its upper side: by the toggle of its side, the outer cells most, and a flutter
    const u = n / 4, dip = (u < 0 ? pull[0] : pull[1]) * Math.min(1, 0.25 + Math.abs(u) * 1.1) * 1.25 + Math.sin(age * 11 + i * 2.2) * (0.012 + 0.1 * wild) + fall * 0.3;
    mat4.compose(T, 0, HINGE_Y * chord * thick, C.hinge * chord, 0, dip, 0, 1, 1, 1); mat4.multiply(M, K, T);
    w.box(M, 0, 0, 0, wide, chord * thick, chord, col, MAT.CANOPY, tail, 0, 0, i + 0.5);
    if (Math.abs(n) === 4) w.box(K, Math.sign(n) * wide / 2, 0, 0, 1, chord * (1 - 0.7 * fall), chord, F.own, MAT.CANOPY, side, 0, 0, i + 0.5);
  }
  if (d > 130 || fall > 0.35) return;
  // (never under a pixel wide, or they'd break into dots; as much wider than they are, as much paler)
  const thin = Math.max(0.0042, Math.min(0.1, px * 0.95)), pale = clamp01((thin - 0.008) / 0.06) * 0.8, line = [0, 1, 2].map((k) => LINE[k] + (HAZE[k] - LINE[k]) * pale), rod = (a, b, t, col, mat = MAT.CLOTH, shape = d < 9 ? SHAPE.CYL : SHAPE.BOX) => w.rod((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2, b[0] - a[0], b[1] - a[1], b[2] - a[2], t, col, mat, shape);
  // the slider: it holds the lines together under the canopy as it opens, and is driven down them to the risers' tops as it spreads
  const slid = soft((age - 0.15) / 0.9), sy = SLIDER + (up - 0.7 - SLIDER) * (1 - slid), sx = 0.19 + 0.16 * (1 - slid), sz = -0.1 - 0.8 * (1 - slid);
  if (d < 60) { mat4.compose(K, 0, sy + 0.015, sz, 0, -0.1, 0, 1, 1, 1); mat4.multiply(K, B, K); w.box(K, 0, 0, 0, sx * 2, 0.006, 0.2, F.a, MAT.CANOPY); }
  // a point on the canopy's underside: rib r (0-9), z along its chord
  const rib = (r, zc, o) => {
    if (fall > 0) { const q = RIB[r], k = zc * chord; o[0] = q[0] + A[8] * k; o[1] = q[1] + A[9] * k; o[2] = q[2] + A[10] * k; return o; }
    const th = (r - C.N / 2) * step; return on(A, Math.sin(th) * (R - 0.04), (Math.cos(th) - 1) * R - 0.05, zc * chord, o);
  };
  const near = d < 40, ribs = near ? RIBS : RIBS_FAR;
  for (const s of [-1, 1]) for (let f = 0; f < 2; f++) {   // each side, the front lines and the rear ones
    on(B, s * sx, sy, sz + (f ? 0.09 : -0.09), p2);
    for (const r of ribs) {
      const k = s < 0 ? r : C.N - r, za = f ? 0.1 : -0.36;
      rib(k, za + (near ? 0 : 0.12), p0);
      if (!near) { rod(p0, p2, thin, line); continue; }
      rib(k, za + 0.24, p1);   // (two lines off the canopy joined into one)
      const jx = (p0[0] + p1[0]) / 2, jy = (p0[1] + p1[1]) / 2, jz = (p0[2] + p1[2]) / 2, q = J; q[0] = jx + (p2[0] - jx) * 0.3; q[1] = jy + (p2[1] - jy) * 0.3; q[2] = jz + (p2[2] - jz) * 0.3;
      rod(p0, q, thin, line); rod(p1, q, thin, line); rod(q, p2, thin, line);
    }
    if (d < 60) { on(B, s * 0.17, 0.03, 0.02, p1); on(B, s * 0.19, SLIDER - 0.05, -0.1 + (f ? 0.09 : -0.09), p0); mat4.between(K, p1, p0, 0.004, 0.028); w.raw(K, WEB, MAT.CLOTH); if (slid < 0.99) rod(p0, p2, thin * 1.6, line); }   // the riser: flat webbing beside his head
  }
  if (d > 60) return;
  // the toggles, held up ahead of him (chuteHands: in first person they're in the top of the view), their lines through the rear risers' tops to the trailing edge
  for (const s of [-1, 1]) {
    const pl = pull[s > 0 ? 1 : 0];
    on(B, s * 0.19, SLIDER - 0.1, -0.01, p1);
    p0[0] = x + Math.cos(yaw) * s * 0.27 - Math.sin(yaw) * 0.55; p0[1] = y + 1.72 - pl; p0[2] = z - Math.sin(yaw) * s * 0.27 - Math.cos(yaw) * 0.55;
    rod(p0, p1, Math.max(0.0055, thin), line);
    p2[0] = p0[0]; p2[1] = p0[1] - 0.08; p2[2] = p0[2]; rod(p0, p2, 0.022, GRIP, MAT.CLOTH, SHAPE.CAP);
    if (near) for (const r of [0, 2]) { rib(s < 0 ? r : C.N - r, 0.44, p0); p0[1] -= pl * 0.8; rod(p1, p0, thin, line); }
  }
  if (near && spread > 0.5) {   // the pilot chute that drew it out, trailing on its bridle
    on(B, 0, up + 0.3, -C.ahead + 0.3, p0); on(B, Math.sin(age * 2.7) * 0.25, up + 1.35 + Math.sin(age * 3.9) * 0.1, -C.ahead + 2.1, p1);
    rod(p0, p1, thin, line); p2[0] = p1[0] + (p1[0] - p0[0]) * 0.16; p2[1] = p1[1] + (p1[1] - p0[1]) * 0.16; p2[2] = p1[2] + (p1[2] - p0[2]) * 0.16; rod(p2, p1, 0.62, F.own, MAT.CANOPY, SHAPE.DOME);
  }
}
const SLIDER = 1.2;   // (over the shoulders: ~a metre over his eyes)
const RIBS = [0, 2, 4], RIBS_FAR = [0, 3], J = [0, 0, 0], RIB = Array.from({ length: C.N + 1 }, () => [0, 0, 0]);
