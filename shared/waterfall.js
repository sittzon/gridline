// A waterfall on the alpine summer maps (WATERFALL): meltwater off the snow pouring down the steepest face past the skirt
// that an HQ can see, its spray falling with it and mist rising off the pool at its foot. Scenery only, out of anyone's
// reach: the clients work out where it falls from the map (waterfallSite); nothing collides with it.

import { drawnGround } from './skirt.js';
import { damCovers } from './dam.js';

// drop: the least it falls over `run` m (steeper than ~45 degrees); out: how far past where anyone can go (hardBound) its
// lip stands; reach: how far past the square's edge it may be; step: the search's grid; clear: from the railway's line;
// flat: where its course ends (the ground falling less than this over `pace` m); most: the longest course (m); facing:
// how square its face must be turned to the HQ that sees it (the cosine)
export const WATERFALL = { drop: 30, run: 30, out: 30, reach: 160, step: 15, clear: 70, flat: 1.5, pace: 6, most: 140, facing: 0.35 };

// rail / dam: those sites, kept clear of. -> null (not alpine summer, or no face fit), or { pts: [[x, y, z], ...] (its
// course down the face from the lip, on the ground as drawn), drop (m from the lip to its foot), foot: [x, y, z] }
export function waterfallSite(map, { rail = null, dam = null } = {}) {
  if (map.biome !== 'alpineSummer' || !map.skirt || !map.hqs) return null;
  const W = WATERFALL, E = map.half + map.skirt.width, hb = map.hardBound ?? E;
  let mean = 0, n0 = 0;
  for (let u = -E; u < E; u += 10) for (const [x, z] of [[u, -E], [E, u], [-u, E], [-E, -u]]) { mean += map.heightAt(x, z); n0++; }
  mean /= n0;
  const g = (x, z) => drawnGround(map, x, z, mean);
  const eyes = map.hqs.map((h) => [h.x, map.heightAt(h.x, h.z) + 2, h.z]);
  const sight = (a, b) => { const n = Math.ceil(Math.hypot(b[0] - a[0], b[2] - a[2]) / 8); for (let i = 1; i < n; i++) { const t = i / n; if (g(a[0] + (b[0] - a[0]) * t, a[2] + (b[2] - a[2]) * t) > a[1] + (b[1] - a[1]) * t) return false; } return true; };
  const lim = E + W.reach;
  let best = null;
  for (let x = -lim; x <= lim; x += W.step) for (let z = -lim; z <= lim; z += W.step) {
    if (Math.max(Math.abs(x), Math.abs(z)) < hb + W.out) continue;
    if (rail && Math.abs(x - rail.x) < W.clear) continue;
    if (dam && damCovers(dam, x, z, 40)) continue;
    const h = g(x, z);
    let bd = 0, dir = null;
    for (let a = 0; a < 16; a++) { const dx = Math.cos(a / 16 * Math.PI * 2), dz = Math.sin(a / 16 * Math.PI * 2), d = h - g(x + dx * W.run, z + dz * W.run); if (d > bd) { bd = d; dir = [dx, dz]; } }
    if (bd < W.drop) continue;
    // seen from an HQ, its face turned to that HQ (falling toward it: seen square on, not edge on)
    const mid = [x + dir[0] * W.run / 2, h - bd / 2, z + dir[1] * W.run / 2];
    let facing = -1;
    for (const e of eyes) {
      const ex = e[0] - x, ez = e[2] - z, el = Math.hypot(ex, ez), f = (dir[0] * ex + dir[1] * ez) / el;
      if (f > facing && f >= W.facing && sight(e, mid)) facing = f;
    }
    if (facing < W.facing) continue;
    const score = bd + facing * 25 - Math.max(Math.abs(x), Math.abs(z)) * 0.01;   // (tall, facing the HQ, near)
    if (!best || score > best.score) best = { score, x, z };
  }
  if (!best) return null;
  // its course: down the steepest way from the lip, `pace` m at a time, till the ground eases (or the `most` m)
  const pts = [];
  let x = best.x, z = best.z, y = g(x, z);
  pts.push([x, y, z]);
  for (let s = 0; s < W.most; s += W.pace) {
    let lo = Infinity, nx = x, nz = z;
    for (let a = 0; a < 24; a++) { const px = x + Math.cos(a / 24 * Math.PI * 2) * W.pace, pz = z + Math.sin(a / 24 * Math.PI * 2) * W.pace, h = g(px, pz); if (h < lo) { lo = h; nx = px; nz = pz; } }
    if (y - lo < W.flat) break;
    x = nx; z = nz; y = lo;
    pts.push([x, y, z]);
  }
  if (pts.length < 3) return null;
  return { pts, drop: pts[0][1] - y, foot: pts[pts.length - 1] };
}
