// A radio telescope on the alpine maps (TELESCOPE): a 40 m dish on its turning mount, up on a summit past the skirt on
// the side away from the HQs, slewing from one point of the sky to the next. Scenery only, out of anyone's reach: the
// clients work it out from the map (telescopeSite) and turn it (pointing); nothing collides with it.

import { farGround } from './skirt.js';

// d0 / d1: how far past the skirt's edge it may stand; along: within that of the middle along the side; r: the pad's
// radius; axis: the elevation axis's height over the pad; D: the dish across; hold / slew: how long it holds a target
// and how long a slew takes (s)
export const TELESCOPE = { d0: 40, d1: 360, along: 500, step: 20, r: 22, axis: 34, D: 40, hold: 70, slew: 25 };

// -> null (not alpine), or { x, y (the pad's top: the highest ground under it), foot (the lowest), z, side }
export function telescopeSite(map) {
  if (!/^alpine/.test(map.biome || '') || !map.skirt || !map.hqs) return null;
  const T = TELESCOPE, E = map.half + map.skirt.width;
  let mean = 0, n0 = 0;
  for (let u = -E; u < E; u += 10) for (const [x, z] of [[u, -E], [E, u], [-u, E], [-E, -u]]) { mean += map.heightAt(x, z); n0++; }
  mean /= n0;
  const g = (x, z) => farGround(map, x, z, mean);
  const ring = (x, z, r) => { let lo = Infinity, hi = -Infinity; for (let a = 0; a < 12; a++) for (const k of [0.5, 1]) { const h = g(x + Math.cos(a / 12 * Math.PI * 2) * r * k, z + Math.sin(a / 12 * Math.PI * 2) * r * k); lo = Math.min(lo, h); hi = Math.max(hi, h); } return [lo, hi]; };
  let best = null;
  for (const side of [1, -1]) for (let d = T.d0; d <= T.d1; d += T.step) for (let x = -T.along; x <= T.along; x += T.step) {
    const z = side * (E + d), h = g(x, z);
    if (best && h < best.h - 25) continue;
    const [lo, hi] = ring(x, z, T.r), score = h - (hi - lo) * 1.5;   // (high, and not on a needle)
    if (!best || score > best.score) best = { score, h, x, z, side, lo, hi };
  }
  if (!best) return null;
  return { x: best.x, z: best.z, side: best.side, y: best.hi + 0.5, foot: best.lo - 1 };
}

// where it points t s into the map's clock: { az (radians about Y, 0 the dish facing -Z), el (radians up from the
// horizon) }. Targets from a hash of the slot, held `hold` s, eased between over `slew` s
const target = (i) => { const h = Math.sin(i * 127.1 + 311.7) * 43758.5453, f = h - Math.floor(h), k = Math.sin(i * 269.5 + 183.3) * 43758.5453, e = k - Math.floor(k); return [f * Math.PI * 2, 0.35 + e * 0.95]; };
export function pointing(t) {
  const T = TELESCOPE, P = T.hold + T.slew, i = Math.floor(t / P), u = t - i * P;
  const a = target(i), b = target(i + 1);
  if (u < T.hold) return { az: a[0], el: a[1] };
  const f = (u - T.hold) / T.slew, s = f * f * (3 - 2 * f);
  let da = b[0] - a[0]; if (da > Math.PI) da -= Math.PI * 2; if (da < -Math.PI) da += Math.PI * 2;
  return { az: a[0] + da * s, el: a[1] + (b[1] - a[1]) * s };
}
