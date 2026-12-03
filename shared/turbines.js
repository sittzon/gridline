// Wind farms on the horizon (TURBINES): a row of wind turbines on the land past the skirt on the countryside maps (the
// side away from the power station), and offshore on the archipelago (behind the carriers' line). Scenery only, out of
// anyone's reach: nothing collides with them, the server never thinks about them; the clients turn their rotors with
// the wind and face them into it.

import { farGround } from './skirt.js';
import { carrierCourses } from './carrier.js';

// hub: the hub's height over the ground (the tower's top), R: the rotor's radius; land / sea: the rows - `out` m past
// the skirt's edge (land) or past the carriers' line (sea), `n` turbines `gap` m apart along the side, staggered `zig`
// m in and out; offshore each stands on a monopile whose transition piece reaches `deck` m over the water
export const TURBINES = {
  hub: 80, R: 36, deck: 14,
  land: { out: 70, n: 6, gap: 125, zig: 30 },
  sea: { out: 260, n: 7, gap: 150, zig: 40 },
};

// -> [] (no wind farm here), or [{ x, y (its foot: the ground, or the sea's floor for a monopile), z, sea, phase }]
export function windFarm(map) {
  const T = TURBINES, sea = !!(map.biome === 'islands'), land = map.biome === 'countryside';
  if ((!sea && !land) || !map.skirt) return [];
  const E = map.half + map.skirt.width;
  let mean = 0, n0 = 0;
  for (let u = -E; u < E; u += 10) for (const [x, z] of [[u, -E], [E, u], [-u, E], [-E, -u]]) { mean += map.heightAt(x, z); n0++; }
  mean /= n0;
  let side, D;
  if (sea) { const c = carrierCourses(map)[0]; if (!c) return []; side = c.side; D = c.D + T.sea.out; }
  else { side = map.plant ? -map.plant.side : (map.hqs?.[0]?.z ?? 0) > 0 ? -1 : 1; D = E + T.land.out; }
  const R = sea ? T.sea : T.land, out = [];
  for (let i = 0; i < R.n; i++) {
    const x = (i - (R.n - 1) / 2) * R.gap, z = side * (D + (i % 2 ? R.zig : 0));
    const g = farGround(map, x, z, mean);
    if (!sea && g < 0.5) continue;   // (not in a lake or a river carried out past the edge)
    out.push({ x, y: sea ? Math.min(g, -2) : g, z, sea, phase: i * 0.83 });
  }
  return out;
}
