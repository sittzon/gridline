// A ski jump on the alpine winter maps (SKIJUMP): an inrun on its tower and legs coming down a steep mountainside past
// the skirt, facing the map, its take-off table a few metres over the slope that is its landing hill, a judges' tower
// beside it and floodlights along the hill. Scenery only, out of anyone's reach: the clients work it out from the map
// (skijumpSite); nothing collides with it.

import { farGround } from './skirt.js';

// the inrun: `run` m long in plan, falling at `deg` to the knee, then the take-off table's last `table` m at `tdeg`; its
// lip `lip` m over the ground; the top of its tower `tower` m over the ground there; the hill falling at least `fall` m
// over the 80 m below the lip (its landing hill). d0 / d1: where its top may
// stand past the skirt's edge; along: within that of the middle along the side
export const SKIJUMP = { run: 95, deg: 35, table: 9, tdeg: 11, lip: 3, tower: [6, 62], fall: 15, d0: 40, d1: 320, along: 450, step: 20 };

// the inrun's profile in its own frame (z forward, down the hill; y from its top): [[z, y], ...] from the start to the lip
export function inrunProfile() {
  const S = SKIJUMP, a = S.deg * Math.PI / 180, t = S.tdeg * Math.PI / 180, z1 = S.run - S.table;
  const pts = [];
  for (let i = 0; i <= 8; i++) { const z = z1 * i / 8; pts.push([z, -z * Math.tan(a)]); }
  const y1 = -z1 * Math.tan(a);
  for (let i = 1; i <= 3; i++) { const z = z1 + S.table * i / 3; pts.push([z, y1 - (z - z1) * Math.tan(t)]); }   // (eased flatter into the table)
  return pts;
}

// -> null (not alpine winter), or { x, z, y (the inrun's top), yaw (mat4.compose's: its local +z down the hill), dx, dz
// (down the hill, toward the map), side, gt (the ground at its top), legs: [{ z (along it), top (the track's underside),
// g (the ground under it) }], judgesY (the judges' tower's foot), masts: [{ x, z, g }] (the floodlights') }
export function skijumpSite(map, telescope = null) {
  if (map.biome !== 'alpineWinter' || !map.skirt || !map.hqs) return null;
  const S = SKIJUMP, E = map.half + map.skirt.width, prof = inrunProfile(), drop = -prof[prof.length - 1][1];
  let mean = 0, n0 = 0;
  for (let u = -E; u < E; u += 10) for (const [x, z] of [[u, -E], [E, u], [-u, E], [-E, -u]]) { mean += map.heightAt(x, z); n0++; }
  mean /= n0;
  const g = (x, z) => farGround(map, x, z, mean);
  const sides = telescope ? [-telescope.side, telescope.side] : [1, -1];   // (away from the telescope if it can)
  let best = null;
  for (const side of sides) for (let d = S.d0; d <= S.d1; d += S.step) for (let x = -S.along; x <= S.along; x += S.step) {
    const z = side * (E + d);
    for (const turn of [-0.4, 0, 0.4]) {   // (facing the map, or a little to either side)
      const dx = Math.sin(turn) * side, dz = -side * Math.cos(turn);
      // the take-off's lip `lip` m over the ground at the end of the run, and the tower at its top within reach
      const gl = g(x + dx * S.run, z + dz * S.run), top = gl + S.lip + drop, gt = g(x, z), h = top - gt;
      if (h < S.tower[0] || h > S.tower[1]) continue;
      // the track never under the ground on the way, and the hill falling on below the lip (its landing hill)
      let ok = true;
      for (const [pz, py] of prof) if (top + py < g(x + dx * pz, z + dz * pz) + 0.5) { ok = false; break; }
      const fall = gl - g(x + dx * (S.run + 80), z + dz * (S.run + 80));
      if (!ok || fall < S.fall) continue;
      const score = fall - h * 0.4 - d * 0.03 - (telescope && side === telescope.side ? 1000 : 0);   // (a long landing hill, a short tower, near)
      if (!best || score > best.score) best = { score, x, z, top, dx, dz, side };
    }
  }
  if (!best) return null;
  const { x, z, top, dx, dz, side } = best;
  const legs = [];
  for (let k = 1; k < prof.length; k++) { const [pz, py] = prof[k]; legs.push({ z: pz, top: top + py - 1.2, g: g(x + dx * pz, z + dz * pz) }); }
  // beside the landing hill (v across it, to its right): the judges' tower and floodlight masts either side down it
  const at = (u, v) => [x + dx * u + dz * v, z + dz * u - dx * v];
  const [jx, jz] = at(S.run + 40, 28), masts = [];
  for (const u of [S.run + 10, S.run + 50, S.run + 90]) for (const v of [-24, 24]) { const [mx, mz] = at(u, v); masts.push({ x: mx, z: mz, g: g(mx, mz) }); }
  return { x, z, y: top, dx, dz, side, yaw: Math.atan2(dx, dz), gt: g(x, z), legs, judgesY: g(jx, jz) - 1, masts };
}
