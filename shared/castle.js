// A castle on the countryside maps (CASTLE): a medieval fortress on a hill past the skirt, in sight of the battlefield -
// curtain walls, round towers at the corners, a gatehouse, the keep and a chapel - on the grassy mound it stands on.
// Scenery only, out of anyone's reach: the clients work it out from the map (castleSite); nothing collides with it.

import { drawnGround } from './skirt.js';
import { plantCovers } from './plant.js';

// d0 / d1: how far past the skirt's edge it may stand (any side); along: within that of the middle along the side;
// clear: how far from the railway's line, the power station and the wind turbines; r: the footprint's radius (its
// walls 30 x 22 m either side of the middle); base: the mound's own height in the model (scaled to reach the lowest
// ground under the walls), steep: the most the ground under it may fall, sink: how far its foot goes on under the
// lowest ground (the ring's triangles may cut a little lower than straight between its vertices); ring: how far round
// it its surroundings are, which it likes to stand over
export const CASTLE = { d0: 60, d1: 300, along: 450, step: 25, clear: 60, r: 34, base: 30, steep: 16, sink: 3, ring: 110 };

// rail / plant / turbines: the railway's site (railwaySite's), map.plant and the wind farm (windFarm's), kept clear of;
// the viaduct hides what's behind it up to its deck. -> null (not the countryside, or nowhere in sight), or { x, y (the
// courtyard's level: the highest ground under the walls), foot (the lowest, sunk `sink`), z, yaw (its gate toward the
// map's middle), whole (whether an HQ sees it down to its mound, not just its walls over a rise) }
export function castleSite(map, { rail = null, plant = null, turbines = [] } = {}) {
  if (map.biome !== 'countryside' || !map.skirt || !map.hqs || map.coast) return null;   // (a coast has its own ruined castle, inside the combat area)
  const C = CASTLE, E = map.half + map.skirt.width;
  let mean = 0, n0 = 0;
  for (let u = -E; u < E; u += 10) for (const [x, z] of [[u, -E], [E, u], [-u, E], [-E, -u]]) { mean += map.heightAt(x, z); n0++; }
  mean /= n0;
  const g = (x, z) => drawnGround(map, x, z, mean);   // (the ground as the ring draws it: its far loops are tens of metres apart)
  // a clear line of sight from (ax, ay, az) to (bx, by, bz): over the ground all the way, and over the viaduct's deck
  const sight = (ax, ay, az, bx, by, bz) => {
    if (rail && (ax - rail.x) * (bx - rail.x) < 0) { const t = (rail.x - ax) / (bx - ax); if (ay + (by - ay) * t < rail.y + 2) return false; }
    const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 6);
    for (let i = 1; i < n; i++) { const t = i / n; if (g(ax + (bx - ax) * t, az + (bz - az) * t) > ay + (by - ay) * t) return false; }
    return true;
  };
  const eyes = map.hqs.map((h) => [h.x, map.heightAt(h.x, h.z) + 2, h.z]);   // (where the players are: either HQ)
  const disc = (x, z, r) => { let lo = Infinity, hi = -Infinity, s = 0; for (let a = 0; a < 12; a++) for (const k of [0.5, 1]) { const h = g(x + Math.cos(a / 12 * Math.PI * 2) * r * k, z + Math.sin(a / 12 * Math.PI * 2) * r * k); lo = Math.min(lo, h); hi = Math.max(hi, h); s += h; } return [lo, hi, s / 24]; };
  let best = null;
  for (const [sx, sz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) for (let d = C.d0; d <= C.d1; d += C.step) for (let u = -C.along; u <= C.along; u += C.step) {
    const x = sx ? sx * (E + d) : u, z = sz ? sz * (E + d) : u;
    if (rail && Math.abs(x - rail.x) < C.clear + C.r) continue;
    if (plant && plantCovers(plant, x, z, C.clear + C.r)) continue;
    if (turbines.some((t) => Math.hypot(t.x - x, t.z - z) < C.clear + C.r)) continue;
    const [lo, hi0] = disc(x, z, C.r), hi = Math.max(hi0, g(x, z));
    if (lo < 0.5 || hi - lo > C.steep) continue;   // (not in water, nor hung on a steep slope)
    const [, , around] = disc(x, z, C.ring);
    const base = (hi - around) * 1.0 - (hi - lo) * 0.8 - d * 0.03;   // (up over its surroundings, a level top, near)
    if (best && base + 30 <= best.score) continue;
    let whole = false, walls = false;
    for (const e of eyes) { if (sight(e[0], e[1], e[2], x, lo + 3, z)) whole = true; else if (sight(e[0], e[1], e[2], x, hi + 10, z)) walls = true; }
    if (!whole && !walls) continue;
    const score = base + (whole ? 30 : 15);
    if (!best || score > best.score) best = { score, x, z, lo, hi, whole };
  }
  if (!best) return null;
  const { x, z } = best;
  return { x, z, y: best.hi + 0.3, foot: best.lo - C.sink, yaw: Math.atan2(x, z), whole: best.whole };
}
