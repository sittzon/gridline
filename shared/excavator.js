// A bucket-wheel excavator on the desert maps (EXCAVATOR): a mining giant working past the skirt behind the HQ the
// solar tower isn't behind - on its crawlers, its lattice boom reaching out to a wheel of buckets that turns as it cuts,
// a mast and cables holding the boom up, a discharge conveyor running back - slewing slowly to and fro across its face.
// Scenery only, out of anyone's reach: the clients work it out from the map (excavatorSite) and move it (excavatorPose)
// on the server's clock, so every client sees the same; nothing collides with it.

import { drawnGround } from './skirt.js';
import { solarSite } from './solar.js';
import { refineryCovers } from './refinery.js';
import { rocketCovers } from './rocket.js';

// out: how far past the skirt's edge it stands (on an x side); span: within that of the middle along z; clear: how far
// its reach (r) keeps from the refinery's and launch site's parts; slew: how far either way its boom swings (radians)
// and how long a sweep takes (s); rpm: its wheel's; wheel: the wheel's hub in its frame (x across, y up, z along the
// boom), at slew 0
export const EXCAVATOR = { out: 200, span: 240, step: 20, clear: 40, r: 70, slew: 0.45, sweep: 150, rpm: 3, wheel: [0, 14, -62] };

// -> null (not the desert), or { x, y (its crawlers' foot: the lowest ground under them, less 1.5 m), z, side, yaw (its
// boom's mid swing: along z, broadside to the map) }
export function excavatorSite(map) {
  if (map.biome !== 'desert' || !map.skirt || !map.hqs) return null;
  const X = EXCAVATOR, E = map.half + map.skirt.width, solar = solarSite(map);
  const side = solar ? -solar.side : 1, x = side * (E + X.out);
  let mean = 0, n0 = 0;
  for (let u = -E; u < E; u += 10) for (const [px, pz] of [[u, -E], [E, u], [-u, E], [-E, -u]]) { mean += map.heightAt(px, pz); n0++; }
  mean /= n0;
  const g = (px, pz) => drawnGround(map, px, pz, mean);
  const clash = (px, pz) => (map.refinery && refineryCovers(map.refinery, px, pz, X.clear + X.r)) || (map.rocket && rocketCovers(map.rocket, px, pz, X.clear + X.r));
  let best = null;
  for (let z = -X.span; z <= X.span; z += X.step) {
    if (clash(x, z)) continue;
    let lo = Infinity, hi = -Infinity;
    for (let a = 0; a < 8; a++) for (const k of [0, 0.5, 1]) { const h = g(x + Math.cos(a / 8 * Math.PI * 2) * 25 * k, z + Math.sin(a / 8 * Math.PI * 2) * 25 * k); lo = Math.min(lo, h); hi = Math.max(hi, h); }
    if (lo < 0.5) continue;   // (not in a wadi's pool)
    const score = -(hi - lo) - Math.abs(z) * 0.01;   // (its crawlers on level ground, near the middle)
    if (!best || score > best.score) best = { score, z, y: lo - 1.5 };   // (its crawlers sunk into the sand a little: no contact shadow reaches this far out)
  }
  if (!best) return null;
  const s = map.seed ?? 0, dir = (Math.floor(s) % 2) ? 1 : -1;   // (which way along z its boom reaches, from the seed)
  return { x, y: best.y, z: best.z, side, yaw: dir > 0 ? Math.PI : 0 };
}

// t s into the server's clock -> { slew (radians off its mid swing), wheel (the wheel's turn, radians) }
export function excavatorPose(t, out = {}) {
  const X = EXCAVATOR, u = (t % (2 * X.sweep) + 2 * X.sweep) % (2 * X.sweep) / X.sweep;   // 0..2: out and back
  const f = u < 1 ? u : 2 - u, e = f * f * (3 - 2 * f);
  out.slew = (e * 2 - 1) * X.slew;
  out.wheel = t * X.rpm / 60 * Math.PI * 2;
  return out;
}
