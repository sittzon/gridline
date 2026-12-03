// A solar power tower on the desert maps (SOLAR): a concrete tower with its receiver at the top, out past the skirt
// behind one HQ, ringed by a field of heliostats - mirrors on pedestals, each turned so the sun's light it catches goes
// up to the receiver, which glows white-hot while the sun is up. Scenery only, out of anyone's reach: the clients work
// it out from the map (solarSite) and turn the mirrors (heliostatNormal); nothing collides with it.

import { farGround } from './skirt.js';

// out: how far past the skirt's edge the tower stands (behind an HQ, on its x side); H: the receiver's middle over the
// tower's foot; r0 / r1: the field's inner and outer radius; ring: the rings' spacing, gap: the heliostats' along a
// ring (m); pivot: a mirror's pivot over the ground; W x D: a mirror; keep: no mirror within it of the refinery's or the
// launch site's parts, slope: nor where the ground falls more than that over a mirror's width
export const SOLAR = { out: 250, H: 123, r0: 48, r1: 225, ring: 15, gap: 14, pivot: 3.6, W: 6.2, D: 4.6, keep: 30, slope: 2.4 };

// -> null (not the desert), or { x, z, y (the tower's foot: the lowest ground round it), side, mirrors: Float32Array
// [x, y (its pivot), z, ...] }
export function solarSite(map, avoid = () => false) {
  if (map.biome !== 'desert' || !map.skirt || !map.hqs) return null;
  const S = SOLAR, E = map.half + map.skirt.width;
  let mean = 0, n0 = 0;
  for (let u = -E; u < E; u += 10) for (const [x, z] of [[u, -E], [E, u], [-u, E], [-E, -u]]) { mean += map.heightAt(x, z); n0++; }
  mean /= n0;
  const g = (x, z) => farGround(map, x, z, mean);
  // which side: the HQ side whose field lies flatter and drier
  let best = null;
  for (const side of [1, -1]) {
    const tx = side * (E + S.out);
    let lo = Infinity, hi = -Infinity, wet = 0;
    for (let a = 0; a < 24; a++) for (const k of [0.3, 0.65, 1]) { const h = g(tx + Math.cos(a / 24 * Math.PI * 2) * S.r1 * k, Math.sin(a / 24 * Math.PI * 2) * S.r1 * k); if (h < 0.3) wet++; lo = Math.min(lo, h); hi = Math.max(hi, h); }
    const score = hi - lo + wet * 4;
    if (!best || score < best.score) best = { score, side, tx };
  }
  const { side, tx } = best, tz = 0;
  let foot = Infinity;
  for (let a = 0; a < 12; a++) foot = Math.min(foot, g(tx + Math.cos(a / 12 * Math.PI * 2) * 10, tz + Math.sin(a / 12 * Math.PI * 2) * 10));
  const m = [];
  for (let r = S.r0, i = 0; r <= S.r1; r += S.ring, i++) {
    const n = Math.floor(2 * Math.PI * r / S.gap), a0 = (i % 2) * Math.PI / n;   // (each ring staggered against the one inside it)
    for (let j = 0; j < n; j++) {
      const a = a0 + j / n * Math.PI * 2, x = tx + Math.cos(a) * r, z = tz + Math.sin(a) * r;
      const h = g(x, z);
      if (h < 0.3 || avoid(x, z, S.keep)) continue;   // (not in water carried out past the edge, nor on the refinery or launch site)
      if (Math.abs(g(x + 3.5, z) - g(x - 3.5, z)) > S.slope || Math.abs(g(x, z + 3.5) - g(x, z - 3.5)) > S.slope) continue;
      m.push(x, h + S.pivot, z);
    }
  }
  return { x: tx, z: tz, y: foot - 1, side, mirrors: new Float32Array(m) };
}

// a mirror at (x, y, z) facing so the sun (sun: a unit vector toward it) is reflected up to the receiver at (rx, ry, rz):
// its normal halfway between the two -> out [nx, ny, nz]. With the sun down (or as good as) it's stowed face up
export function heliostatNormal(x, y, z, rx, ry, rz, sun, out = [0, 1, 0]) {
  if (sun[1] < 0.02) { out[0] = 0; out[1] = 1; out[2] = 0; return out; }
  let dx = rx - x, dy = ry - y, dz = rz - z;
  const l = Math.hypot(dx, dy, dz);
  dx = dx / l + sun[0]; dy = dy / l + sun[1]; dz = dz / l + sun[2];
  const k = Math.hypot(dx, dy, dz);
  out[0] = dx / k; out[1] = dy / k; out[2] = dz / k;
  return out;
}
