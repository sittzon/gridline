// A trench's woodwork (shared/trenches.js): boards and posts holding its walls, duckboards on the floor, planks on the fire step and
// the steps out, ladders, sandbags along the parapet (bagsOf) and what lies about. Drawing alone, laid close on what's solid: nothing here
// stands higher than the earth that stops a bullet by more than a hand's breadth.
import { mat4 } from '/fieldkit/core/math.js';
import { CELL } from '/shared/trenches.js';

const WOOD = [[0.36, 0.285, 0.2], [0.31, 0.25, 0.18], [0.41, 0.335, 0.24], [0.28, 0.225, 0.165]], BAG = [[0.5, 0.42, 0.3], [0.44, 0.37, 0.27], [0.54, 0.46, 0.34]], CASE = [0.25, 0.27, 0.17];
const R = mat4.create(), L = mat4.create(), M = mat4.create();

// the runs of wall: [u0, v0, u1, v1, nu, nv (into the trench)], along the edges between trench and earth
export function wallsOf(t) {
  if (t.walls) return t.walls;
  const { u0, v0, nu, nv, way } = t.grid, is = (i, j) => i >= 0 && j >= 0 && i < nu && j < nv && way[j * nu + i] === 1, out = [];
  for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) for (let a = 0; a < (di ? nu : nv); a++) {
    let from = -1; const n = di ? nv : nu;
    for (let b = 0; b <= n; b++) {
      const i = di ? a : b, j = di ? b : a, edge = b < n && is(i, j) && !is(i + di, j + dj) && !t.theirs(u0 + (i + di + 0.5) * CELL, v0 + (j + dj + 0.5) * CELL) && !t.round(u0 + (i + di + 0.5) * CELL, v0 + (j + dj + 0.5) * CELL) && !t.theirs(u0 + (i + 0.5) * CELL, v0 + (j + 0.5) * CELL);   // (open into a mate's)
      if (edge && from < 0) from = b;
      if (!edge && from >= 0) {
        const line = (di ? u0 : v0) + (a + (di + dj > 0 ? 1 : 0)) * CELL, p = (di ? v0 : u0) + from * CELL, q = (di ? v0 : u0) + b * CELL, k = Math.max(1, Math.ceil((q - p) / 2.8));
        for (let s = 0; s < k; s++) { const x = p + (q - p) * s / k, y = p + (q - p) * (s + 1) / k; out.push(di ? [line, x, line, y, -di, 0] : [x, line, y, line, 0, -dj]); }
        from = -1;
      }
    }
  }
  return t.walls = out;
}

const BAG_ROWS = [0.22, 0.58];
// the parapet's sandbags, two rows deep along the edge of each fire bay: put(matrix, colour) for each, a pillow of the renderer's
export function bagsOf(t, put) {
  mat4.compose(R, t.x, 0, t.z, Math.atan2(-t.s, t.c), 0, 0, 1, 1, 1);
  let seed = Math.round(t.x * 5 + t.z * 11) >>> 0 || 1; const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  for (const r of t.plan) if (r[4] === 'step') BAG_ROWS.forEach((o, row) => {
    const du = r[2] - r[0], m = Math.round(du / 0.56);
    for (let q = 0; q < m + row; q++) {
      const u = Math.max(r[0] + 0.1, Math.min(r[2] - 0.1, r[0] + du * (q + 0.5 - row * 0.5) / m)), v = r[3] + o + (rnd() - 0.5) * 0.05, y = t.earth(u, v);
      mat4.compose(L, u, y - 0.1 + (rnd() - 0.5) * 0.03, v, (rnd() - 0.5) * 0.18, (rnd() - 0.5) * 0.08, (rnd() - 0.5) * 0.08, du / m * (1.08 + rnd() * 0.08), 0.29, 0.42);
      mat4.multiply(M, R, L); put(M, BAG[Math.floor(rnd() * BAG.length)]);
    }
  });
}
// w: the frame's instances; lod: 0 all of it, 1 the walls and bags as plain slabs
export function writeTrench(w, t, lod, MAT, BOX) {
  mat4.compose(R, t.x, 0, t.z, Math.atan2(-t.s, t.c), 0, 0, 1, 1, 1);
  let seed = Math.round(t.x * 13 + t.z * 7) >>> 0 || 1; const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296), pick = (l) => l[Math.floor(rnd() * l.length)];
  const put = (u, y, v, yaw, pitch, roll, sx, sy, sz, col, mat) => { mat4.compose(L, u, y, v, yaw, pitch, roll, 1, 1, 1); mat4.multiply(M, R, L); w.box(M, 0, 0, 0, sx, sy, sz, col, mat, BOX, 0, 0, 0); };
  for (const [a, b, c, d, nu, nv] of wallsOf(t)) {
    const len = Math.hypot(c - a, d - b), mu = (a + c) / 2, mv = (b + d) / 2, yaw = Math.atan2(-(d - b), c - a), foot = t.floor(mu + nu * 0.3, mv + nv * 0.3), lip = Math.min(t.earth(a - nu * 0.1, b - nv * 0.1), t.earth(c - nu * 0.1, d - nv * 0.1)) - 0.03;
    if (lip - foot < 0.3) continue;
    if (lod) { put(mu + nu * 0.03, (foot + lip) / 2, mv + nv * 0.03, yaw, 0, 0, len, lip - foot, 0.05, WOOD[1], MAT.TIMBER); continue; }
    const n = Math.max(2, Math.floor((lip - foot) / 0.21)), h = (lip - foot) / n;
    for (let k = 0; k < n; k++) if (rnd() > 0.05) put(mu + nu * (0.03 + rnd() * 0.02), foot + (k + 0.5) * h, mv + nv * (0.03 + rnd() * 0.02), yaw, 0, (rnd() - 0.5) * 0.018, len + 0.02, h * (0.8 + rnd() * 0.12), 0.035, pick(WOOD), MAT.TIMBER);
    // (none on a stairway's top riser: its post stood up out of the middle of the step)
    const m = t.plan.some((r) => r[4] === 'up' && Math.abs((r[5] ? mv : mu) - r[(r[6] > 0 ? 2 : 0) + r[5]]) < 0.05 && Math.abs(r[5] ? nv : nu) > 0.5) ? 0 : Math.max(1, Math.round(len / 1.3));
    for (let k = 0; k < m; k++) { const q = (k + 0.5) / m; put(a + (c - a) * q + nu * 0.09, (foot + lip) / 2 + 0.03, b + (d - b) * q + nv * 0.09, yaw, (rnd() - 0.5) * 0.04, (rnd() - 0.5) * 0.04, 0.09, lip - foot + 0.1, 0.09, pick(WOOD), MAT.TIMBER); }
  }
  // (a board lies as the earth under it does from end to end: level, one on a slope was half in it, half in the air. How much that rises across
  // u or v, its ends w apart)
  const rise = (f, u, v, du, dv) => { const a = f(u - du / 2, v - dv / 2), b = f(u + du / 2, v + dv / 2); return a === null || b === null ? 0 : (b - a) / (du + dv); };
  const slat = (u, v, along, y, wide, deep) => put(u, y, v, along ? 0 : Math.PI / 2, -Math.atan(rise(t.floor, u, v, along ? 0 : wide, along ? wide : 0)), (rnd() - 0.5) * 0.03, deep, 0.035, wide, pick(WOOD), MAT.TIMBER);
  for (const r of t.plan) {
    const du = r[2] - r[0], dv = r[3] - r[1], mu = (r[0] + r[2]) / 2, mv = (r[1] + r[3]) / 2;
    if (r[4] === 'way' && !lod) {   // duckboards down the middle
      const along = du >= dv, len = (along ? du : dv) - 0.1, n = Math.floor(len / 0.26);
      for (let k = 0; k < n; k++) { if (rnd() < 0.07) continue; const q = -len / 2 + (k + 0.5) * len / n, u = mu + (along ? q : 0), v = mv + (along ? 0 : q); slat(u, v, along, t.floor(u, v) + 0.06, 0.78 - rnd() * 0.08, 0.17); }
      for (const s of [-0.27, 0.27]) for (let k = 0; k < Math.ceil(len / 1.5); k++) { const c = Math.ceil(len / 1.5), q = -len / 2 + (k + 0.5) * len / c, u = mu + (along ? q : s), v = mv + (along ? s : q); put(u, t.floor(u, v) + 0.025, v, along ? 0 : Math.PI / 2, 0, 0, len / c, 0.05, 0.07, WOOD[3], MAT.TIMBER); }
    } else if (r[4] === 'step') {
      const n = lod ? 1 : 3, k = 2;
      for (let s = 0; s < k; s++) { const u = r[0] + du * (s + 0.5) / k, y = t.at(u, mv); for (let q = 0; q < n; q++) put(u, y + 0.012, r[1] + dv * (q + 0.5) / n, 0, 0, (rnd() - 0.5) * 0.01, du / k - 0.02, 0.05, dv / n - 0.025, pick(WOOD), MAT.TIMBER);
        put(u, y - 0.22, r[1] - 0.02, 0, 0, 0, du / k - 0.02, 0.44, 0.05, WOOD[1], MAT.TIMBER); }
      if (!lod) {   // a ladder against the front, cases of rounds on the step
        const lu = r[0] + 0.7 + rnd() * (du - 1.4), y = t.at(lu, mv), top = t.earth(lu, r[3] + 0.1) + 0.05;
        for (const s of [-0.21, 0.21]) put(lu + s, (y + top) / 2, r[3] - 0.17, 0, 0.1, 0, 0.06, top - y + 0.1, 0.06, WOOD[2], MAT.TIMBER);
        for (let q = y + 0.25; q < top - 0.05; q += 0.27) put(lu, q, r[3] - 0.17 + (q - (y + top) / 2) * 0.1, 0, 0, 0, 0.42, 0.045, 0.045, WOOD[0], MAT.TIMBER);
        const cu = r[0] + 0.45, cy = t.at(cu, mv); put(cu, cy + 0.14, r[3] - 0.27, 0.1, 0, 0, 0.5, 0.22, 0.3, CASE, MAT.TIMBER); if (rnd() < 0.6) put(cu + 0.05, cy + 0.35, r[3] - 0.28, -0.15, 0, 0, 0.5, 0.2, 0.3, CASE, MAT.TIMBER);
      }
      if (lod) for (let q = 0; q < 3; q++) for (const o of BAG_ROWS) { const u = r[0] + du * (q + 0.5) / 3, v = r[3] + o; put(u, t.earth(u, v) - 0.09, v, 0, 0, 0, du / 3, 0.25, 0.4, BAG[q], MAT.SANDBAG); }   // (near: bags of their own, bagsOf)
    } else if (r[4] === 'up' && !lod) {
      const n = Math.round((r[5] ? dv : du) / CELL);
      for (let k = 0; k < n; k++) { const q = (r[5] ? r[1] : r[0]) + (k + 0.5) * CELL, u = r[5] ? mu : q, v = r[5] ? q : mv, w = (r[5] ? du : dv) - 0.3, k1 = rise(t.at, u, v, r[5] ? w : 0, r[5] ? 0 : w); put(u, t.at(u, v) + 0.012, v, r[5] ? 0 : Math.PI / 2, 0, (rnd() - 0.5) * 0.01 + Math.atan(r[5] ? k1 : -k1), (r[5] ? du : dv) - 0.06, 0.05, CELL - 0.05, pick(WOOD), MAT.TIMBER); }
    }
  }
}
