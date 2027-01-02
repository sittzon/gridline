// How much standing grass there is at (x, z), 0..1: what a soldier lying (or crouched) in it is hidden by. The same
// fields the grass shader grows its clumps from (GRASS_VS: the meadow drifts, tall seed grass, bare ground on roads,
// flag squares, paving, ploughed fields, under the trees, in craters, on rock and at the waterline), recomputed here so
// the server (bots) knows where the long grass is. The hashes run in float32 like the GPU's, so the drifts land where
// players see them. Standing wheat counts as the tallest cover there is.
import { smoothstep, clamp } from '../fieldkit/core/math.js';
import { biome } from './biomes.js';
import { toLocalX, toLocalZ } from './frames.js';
import { churnAt } from './scars.js';

const f = Math.fround;
const fract = (v) => f(v - Math.floor(v));
const K = f(0.1031), C = f(33.33);
function hash12(x, y) {
  let a = fract(f(f(x) * K)), b = fract(f(f(y) * K)), c = a;   // p.xyx
  const d = f(f(f(a * f(b + C)) + f(b * f(c + C))) + f(c * f(a + C)));   // dot(p3, p3.yzx + 33.33)
  a = f(a + d); b = f(b + d); c = f(c + d);
  return fract(f(f(a + b) * c));
}
function vnoise(x, y) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const a = hash12(ix, iy), b = hash12(ix + 1, iy), c = hash12(ix, iy + 1), d = hash12(ix + 1, iy + 1);
  return (a + (b - a) * ux) * (1 - uy) + (c + (d - c) * ux) * uy;
}

const LIFT = 0.5;   // m over the ground: higher than this nobody lies in the grass, but on something over it

// in a house: none grows there, floor or trodden earth (main.js depotPads clears it to the walls), but in a ruin without a floor
function indoors(map, x, z) {
  for (const b of map.buildings || []) {
    if (b.floorId === undefined && b.cond === 2) continue;
    const f = b.fr === undefined ? null : map.frames[b.fr], u = f ? toLocalX(f, x, z) : x, v = f ? toLocalZ(f, x, z) : z;
    if (u > b.x0 && u < b.x1 && v > b.z0 && v < b.z1) return true;
  }
  return false;
}

export function grassCover(map, x, z) {
  if (indoors(map, x, z)) return 0;
  // in a field: wheat hides you, ploughed earth, rows and stubble don't
  for (const p of map.plots || []) {
    const dx = x - p.x, dz = z - p.z;
    if (Math.abs(dx * p.ux + dz * p.uz) < p.hx + 0.5 && Math.abs(-dx * p.uz + dz * p.ux) < p.hz + 0.5) return p.crop === 3 ? 1 : 0;
  }
  const h = map.heightAt(x, z);
  let k = smoothstep(0.6, 1.2, h);
  if (k <= 0) return 0;
  const n = map.normalAt(x, z), grad = Math.hypot(n[0], n[2]) / Math.max(n[1], 1e-3);
  k *= 1 - smoothstep(0.55, 0.9, grad);                                              // rock on the steep slopes
  for (const fl of map.flags) k *= smoothstep(24, 31, Math.hypot(x - fl.x, z - fl.z));   // trampled flag squares
  if (k <= 0.01) return 0;
  if (map.pavedDist && map.town && Math.hypot(x - map.town.x, z - map.town.z) < map.town.r + 4 && map.pavedDist(x, z) < 0.6) return 0;
  for (const r of map.roads || []) {                                                  // tracks: bare
    if (r.path) continue;
    if (r.infantry) continue;
    if (r.wide) { for (let i = 0; i < r.pts.length; i++) { const q = r.pts[i], m = r.wide[i] + 0.5; if (Math.abs(q[0] - x) < m && Math.abs(q[1] - z) < m && Math.hypot(q[0] - x, q[1] - z) < m) return 0; } continue; }   // (made wider in the level editor)
    for (let i = 0; i < r.pts.length; i += 2) { const q = r.pts[i]; if (Math.abs(q[0] - x) < 2.6 && Math.abs(q[1] - z) < 2.6 && Math.hypot(q[0] - x, q[1] - z) < 2.4) return 0; }
  }
  for (const rw of map.railways || []) {                                             // the railway's ballast: bare
    const P = rw.pts;   // (every 2 m, edge to edge along z, z rising: the nearest few by z)
    let lo = 0, hi = P.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (P[m][2] < z) lo = m; else hi = m; }
    for (let i = Math.max(0, lo - 2); i <= Math.min(P.length - 1, hi + 2); i++) if (Math.hypot(P[i][0] - x, P[i][2] - z) < 2.3) return 0;
  }
  for (const c of map.craters || []) if (Math.hypot(c[0] - x, c[1] - z) < c[2] * 1.2) return 0;   // churned earth
  if (map.craters?.length > 1) { k *= 1 - smoothstep(0.45, 0.7, churnAt(map.craters, x, z)); if (k <= 0.01) return 0; }   // and between craters that lie close (as it's drawn: public/js/scars.js)
  for (const t of map.trees || []) {                                                  // the forest floor under a canopy
    const dx = t.x - x, dz = t.z - z;
    if (Math.abs(dx) < t.r && Math.abs(dz) < t.r && dx * dx + dz * dz < t.r * t.r) { k *= 0.3; break; }
  }
  k *= biome(map.biome).grass ?? 1;   // the biome's grass: the desert's and the winter's thin cover hides little
  const meadow = smoothstep(0.30, 0.55, vnoise(x * 0.07, z * 0.07)) * 0.85 + 0.15;   // where the grass grows thick
  const tall = smoothstep(0.58, 0.8, vnoise(x * 0.035 + 23, z * 0.035 + 23));        // drifts of tall seed grass
  return clamp(smoothstep(0.35, 0.9, meadow) * (0.45 + 0.55 * tall) * k, 0, 1);
}

// How hidden soldier s is from a bot: the grass round them, by how low they are (prone most, crouched some, standing
// hardly), less when moving and hardly at all right after firing. 0 in plain sight .. ~0.95 lying still in long grass.
export function concealment(map, s, firedRecently = false) {
  if (s.veh >= 0) return 0;
  const low = s.prone ? 0.95 : s.crouch ? 0.45 : 0.08;
  if (low < 0.1 && !s.prone) return 0;
  if (s.y > map.heightAt(s.x, s.z) + LIFT) return 0;   // on a roof, a bridge, a tower's floor: the grass is down below
  let c = grassCover(map, s.x, s.z) * low;
  if (Math.hypot(s.vx || 0, s.vz || 0) > 1) c *= 0.6;   // crawling about shakes the grass
  if (firedRecently) c *= 0.2;                           // the muzzle flash gives you away
  return c;
}
