// The battle's damage adding up, in the picture: the ground torn up where craters lie close (shared/scars.js), clods, splinters and bricks
// thrown out round each, trees with their crowns shot thin, a splintered stump where one stood, house walls pocked and shedding their render
// round what's been knocked out of them. Worked out here apart from the GPU, so it can be tested; renderer.js draws it.
//
// All of it comes from the map, its craters and what's gone from it - which every client has, whoever joins late as well - so everyone
// sees the same. It's drawing alone: nothing solid, nothing on the wire, so nothing that lies about stands over HIGH.
import { mat4 } from '/fieldkit/core/math.js';
import { hashInt } from '/shared/scenery.js';
import { scarOf, scarReach, bareOf } from '/shared/scars.js';
import { toLocalX, toLocalZ } from '/shared/frames.js';

export const HIGH = 0.33;        // m over the ground: the most anything here may stand
export const TORN_MOST = 0.6;    // the share of a crown that can be shot away (past 0.7 TREE_VS leaves the trunk out too)
const S = 20, RUIN = 36, TIMBER = 18, CELL = 2.5;
const BRICKS = [[0.44, 0.22, 0.14], [0.52, 0.29, 0.19], [0.38, 0.19, 0.13], [0.5, 0.36, 0.27]];
const EARTH = { desert: [0.62, 0.48, 0.3], alpineWinter: [0.2, 0.16, 0.125] }, SOIL = [0.17, 0.125, 0.085];
const PALE = [0.46, 0.35, 0.21], BARK = [0.17, 0.13, 0.095];

// ---------------- the ground ----------------
// how churned each 2.5 m of it is, kept up as craters come
export class ChurnField {
  constructor(size) { this.size = size; this.n = Math.ceil(size / CELL) + 1; this.heat = new Float32Array(this.n * this.n); this.laid = new Uint8Array(this.n * this.n); this.due = new Set(); }
  add(x, z, r) {
    const n = this.n, h = this.size / 2, R = scarReach(r), i0 = Math.max(0, Math.ceil((x - R + h) / CELL)), i1 = Math.min(n - 1, Math.floor((x + R + h) / CELL)), j0 = Math.max(0, Math.ceil((z - R + h) / CELL)), j1 = Math.min(n - 1, Math.floor((z + R + h) / CELL));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const k = j * n + i, v = scarOf(i * CELL - h - x, j * CELL - h - z, r);
      if (v > 0) { this.heat[k] += v; if (bareOf(this.heat[k]) * 20 - this.laid[k] >= 1) this.due.add(k); }
    }
  }
  // what has to be laid on the ground's texture since last time, `most` places at a time: mark(x, z, how bare)
  lay(mark, most = 1200) {
    for (const k of this.due) { if (--most < 0) return; this.due.delete(k); const b = bareOf(this.heat[k]); this.laid[k] = Math.floor(b * 20); mark((k % this.n) * CELL - this.size / 2, Math.floor(k / this.n) * CELL - this.size / 2, b); }
  }
}

// ---------------- the trees ----------------
// how much of its crown crater c takes off tree t, 0 .. 1 (added up over the craters, TORN_MOST at most)
export function tornBy(t, x, z, r) {
  const R = r * 2 + 4 + t.r, d2 = (t.x - x) ** 2 + (t.z - z) ** 2;
  return d2 < R * R ? 0.5 * (1 - Math.sqrt(d2) / R) * Math.min(1.3, r / 2.8) : 0;
}

// ---------------- what lies about ----------------
const m = mat4.create();
const box = (out, x, y, z, sx, sy, sz, c, mat, yaw, pitch, roll, taper = 0, info = mat === RUIN ? 2 : 0) => {
  const a = new Float32Array(S); mat4.compose(m, x, y, z, yaw, pitch, roll, sx, sy, sz); a.set(m); a[3] = a[7] = taper; a[11] = info; a[16] = c[0]; a[17] = c[1]; a[18] = c[2]; a[19] = mat;
  out.push(a); if (taper) { const q = Float32Array.from(a); q[15] = -1; out.push(q); }   // (a tapered box goes in twice: BOX_VS uCorner)
};
const shade = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
const within = (map, b, x, z, by) => { const f = b.fr === undefined ? null : map.frames[b.fr], u = f ? toLocalX(f, x, z) : x, v = f ? toLocalZ(f, x, z) : z; return u > b.x0 - by && u < b.x1 + by && v > b.z0 - by && v < b.z1 + by; };
const flat = (out) => { if (!out.length) return null; const D = new Float32Array(out.length * S); out.forEach((a, i) => D.set(a, i * S)); return D; };
// A stick l long lying at (x, z) as the ground does from end to end
const stick = (out, map, x, z, w, h, l, c, yaw, taper) => {
  const dx = Math.sin(yaw) * l / 2, dz = Math.cos(yaw) * l / 2, a = map.heightAt(x - dx, z - dz), b = map.heightAt(x + dx, z + dz);
  if (Math.abs(a - b) > l * 0.8 || a < 0.1 || b < 0.1) return;   // (too steep to lie there)
  box(out, x, Math.max((a + b) / 2, map.heightAt(x, z)) + h * 0.5 + 0.012, z, w, h, l, c, TIMBER, yaw, -Math.atan2(b - a, l), 0, taper);   // (a box narrows along its z: a splinter to its point)
};
// Crater i's: clods of earth thrown out round its rim, and what it tore up - splinters where trees stood near, bricks by a house. On the ground
// as it is now; none in a crater dug since, in a house, in water or over something dug in
export function craterBits(map, craters, i) {
  const [x, z, r] = craters[i], sx = Math.round(x * 64), sz = Math.round(z * 64), rnd = (k) => hashInt(sx, sz, k), out = [];
  const later = craters.slice(i + 1).filter((c) => (c[0] - x) ** 2 + (c[1] - z) ** 2 < (c[2] + r * 2.6 + 3) ** 2), homes = map.buildings.filter((b) => within(map, b, x, z, r * 2.6 + 3));
  const at = (k, from, wide) => {   // a place thrown out to: [x, z, its ground, how far out 0..1], or null
    const a = rnd(k) * 6.2832, o = rnd(k + 1), d = r * from + o * o * (r * wide + 1), X = x + Math.cos(a) * d, Z = z + Math.sin(a) * d;
    if (Math.abs(X) > map.half || Math.abs(Z) > map.half || later.some((c) => (c[0] - X) ** 2 + (c[1] - Z) ** 2 < c[2] * c[2]) || homes.some((b) => within(map, b, X, Z, 0.25))) return null;
    const y = map.heightAt(X, Z);
    return y < 0.15 || Math.abs(map.groundAt(X, Z, 1e3) - y) > 0.08 ? null : [X, Z, y, o];
  };
  const soil = EARTH[map.biome] || SOIL;
  for (let q = 0, n = Math.round(18 + 11 * r); q < n; q++) {
    const p = at(100 + q * 9, 0.72, 1.3); if (!p) continue;
    const u = (k) => rnd(102 + q * 9 + k), s = (0.05 + 0.17 * u(0) ** 3) * (1 - 0.45 * p[3]) * Math.min(1.15, 0.6 + r * 0.16);
    box(out, p[0], p[2] + s * 0.22, p[1], s * (1 + 0.5 * u(1)), s * (0.6 + 0.3 * u(2)), s, shade(soil, 0.75 + 0.5 * u(3)), RUIN, u(4) * 6.28, (u(5) - 0.5) * 0.7, (u(6) - 0.5) * 0.7, 0.35 + 0.3 * u(1), 4);
  }
  let trees = 0; for (const t of map.trees) if ((t.x - x) ** 2 + (t.z - z) ** 2 < (r + 6) ** 2 && ++trees === 3) break;
  for (let q = 0; q < trees * 5; q++) {
    const p = at(1000 + q * 9, 0.6, 1.7); if (!p) continue;
    const u = (k) => rnd(1002 + q * 9 + k), l = 0.18 + 0.7 * u(0) ** 3, w = 0.035 + 0.05 * u(1);
    stick(out, map, p[0], p[1], w, w * 0.7, l, shade(u(2) < 0.45 ? PALE : BARK, 0.7 + 0.4 * u(3)), u(4) * 6.28, 0.55 + 0.4 * u(5));
  }
  const near = homes.filter((b) => !b.barn && !b.station && within(map, b, x, z, r + 4)).length;
  for (let q = 0; q < Math.min(2, near) * 7; q++) {
    const p = at(2000 + q * 9, 0.4, 1.6); if (!p) continue;
    const u = (k) => rnd(2002 + q * 9 + k), k = u(0) < 0.5 ? 0.6 : 1;
    box(out, p[0], p[2] + 0.03, p[1], (0.16 + 0.1 * u(1)) * k, 0.075, 0.115, BRICKS[Math.floor(u(2) * 4)], RUIN, u(3) * 6.28, (u(4) - 0.5) * 0.7, (u(5) - 0.5) * 0.7);
  }
  return flat(out);
}
// What's left of a tree knocked down: a stump torn off in splinters, pale inside, broken boughs about it
export function stumpBits(map, t) {
  const out = [], sx = Math.round(t.x * 64), sz = Math.round(t.z * 64), rnd = (k) => hashInt(sx, sz, k + 5000), y = map.heightAt(t.x, t.z), w = Math.min(0.21, 0.1 + t.r * 0.03);
  if (y < 0.1) return null;
  const up = -Math.PI / 2;   // (stood on end: a box narrows along its z)
  for (const k of [0, 0.785]) box(out, t.x, y + 0.03, t.z, w * 2.3, w * 2.3, 0.22, shade(BARK, 0.9 + k * 0.2), TIMBER, rnd(0) * 6.28 + k, up, 0, 0.15);
  for (let q = 0; q < 12; q++) {   // (each from the ground up to its point, the tallest at the edge)
    const a = (q + rnd(q * 7 + 1) * 0.7) * 0.524, rim = q % 3 > 0, d = w * (rim ? 0.95 : 0.4), h = (rim ? 0.19 : 0.15) + 0.11 * rnd(q * 7 + 2), s = 0.06 + 0.07 * rnd(q * 7 + 3);
    const X = t.x + Math.cos(a) * d, Z = t.z + Math.sin(a) * d;
    box(out, X, Math.min(y, map.heightAt(X, Z)) + h * 0.5, Z, s, s * 0.6, h, shade(rim && q % 2 ? BARK : PALE, 0.8 + 0.35 * rnd(q * 7 + 4)), TIMBER, 1.571 - a, up + (rnd(q * 7 + 5) - 0.5) * 0.3, 0, 0.9);
  }
  for (let q = 0; q < 7; q++) {
    const u = (k) => rnd(100 + q * 9 + k), a = u(0) * 6.28, d = 0.5 + 2.4 * u(1), X = t.x + Math.cos(a) * d, Z = t.z + Math.sin(a) * d, g = map.heightAt(X, Z), s = 0.025 + 0.035 * u(2);
    if (g > 0.15 && Math.abs(map.groundAt(X, Z, 1e3) - g) < 0.08) stick(out, map, X, Z, s * 1.3, s, 0.35 + 0.9 * u(3), shade(u(4) < 0.3 ? PALE : BARK, 0.75 + 0.3 * u(5)), u(6) * 6.28, 0.45 + 0.4 * u(7));
  }
  return flat(out);
}

// ---------------- the houses ----------------
// How battered each of a house's walls is, 0..3 (w.bat; W: masonry.js wallsOf), from what's gone within a few metres of it and the craters before
// it. Whether any changed
export const BATTER = 64;   // (over the torn sides in a wall's colour: masonry.js TORN)
export function batterWalls(map, b, W, vis, craters) {
  const gone = [], holes = []; let changed = false;
  for (const w of W) if (!vis[w.id]) gone.push([(w.lo[0] + w.hi[0]) / 2, (w.lo[1] + w.hi[1]) / 2, (w.lo[2] + w.hi[2]) / 2]);
  const f = b.fr === undefined ? null : map.frames[b.fr];
  for (const c of craters) { const x = f ? toLocalX(f, c[0], c[1]) : c[0], z = f ? toLocalZ(f, c[0], c[1]) : c[1], R = c[2] + 4; if (x > b.x0 - R && x < b.x1 + R && z > b.z0 - R && z < b.z1 + R) holes.push([x, z, R]); }
  for (const w of W) {
    let k = 0;
    if ((gone.length || holes.length) && vis[w.id]) {
      const x = (w.lo[0] + w.hi[0]) / 2, y = (w.lo[1] + w.hi[1]) / 2, z = (w.lo[2] + w.hi[2]) / 2;
      for (const g of gone) { const d2 = (g[0] - x) ** 2 + (g[1] - y) ** 2 + (g[2] - z) ** 2; if (d2 < 20) k += 0.9 * (1 - Math.sqrt(d2 / 20)); }
      for (const h of holes) { const d = Math.hypot(h[0] - x, h[1] - z, Math.max(0, y - b.y0 - 1)); if (d < h[2]) k += 1.5 * (1 - d / h[2]); }
    }
    const v = Math.min(3, Math.floor(k * 1.7 + 0.35));
    if ((w.bat || 0) !== v) { w.bat = v; changed = true; }
  }
  return changed;
}
