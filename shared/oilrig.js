// An offshore oil platform on the archipelago (OILRIG): a steel jacket standing in the open sea past the skirt behind
// the HQ the container port isn't behind, its decks of process modules, an accommodation block with a helideck, a
// drilling derrick, two pedestal cranes and a flare boom reaching out over the water with a flame burning at its tip.
// Scenery only, out of anyone's reach: the clients work it out from the map (oilrigSite); nothing collides with it.

import { drawnGround } from './skirt.js';
import { portSite } from './port.js';

// out: how far past the skirt's edge it stands (on the x side behind an HQ); span: within that of the middle along z;
// step: how finely its z is looked for; deep: the most the sea floor under its footprint may rise to (it stands in open
// water); r: its footprint's reach (the flare boom's tip ~70 m out); flare: the flame's place in its frame (x along the
// boom, y over the sea, z)
export const OILRIG = { out: 260, span: 260, step: 20, deep: -5, r: 75, flare: [-66, 52, 0] };

// -> null (not the archipelago, or no open water), or { x, z, side, yaw (mat4.compose's: its boom, local -X, toward
// the open sea, away from the map), flare: [x, y, z] (the flame's tip, world) }
export function oilrigSite(map) {
  if (map.biome !== 'islands' || !map.skirt || !map.hqs) return null;
  const O = OILRIG, E = map.half + map.skirt.width, port = portSite(map);
  const side = port ? -port.side : 1, x = side * (E + O.out);
  let mean = 0, n0 = 0;
  for (let u = -E; u < E; u += 10) for (const [px, pz] of [[u, -E], [E, u], [-u, E], [-E, -u]]) { mean += map.heightAt(px, pz); n0++; }
  mean /= n0;
  const g = (px, pz) => drawnGround(map, px, pz, mean);
  // where along z: the deepest water under its footprint, nearer the middle when it's all deep (from the seed's lean)
  const lean = ((map.seed ?? 0) * 37 % 7) / 7 - 0.5;
  let best = null;
  for (let z = -O.span; z <= O.span; z += O.step) {
    let hi = -Infinity;
    for (let a = 0; a < 12; a++) for (const k of [0, 0.5, 1]) hi = Math.max(hi, g(x + Math.cos(a / 12 * Math.PI * 2) * O.r * k, z + Math.sin(a / 12 * Math.PI * 2) * O.r * k));
    if (hi > O.deep) continue;
    const score = -Math.abs(z - lean * O.span * 0.8) * 0.01 - hi * 0.02;
    if (!best || score > best.score) best = { score, z };
  }
  if (!best) return null;
  const z = best.z, yaw = side > 0 ? Math.PI : 0;   // (its local -X points out to sea: away from the map)
  const c = Math.cos(yaw), s = Math.sin(yaw), [fx, fy, fz] = O.flare;
  return { x, z, side, yaw, flare: [x + c * fx + s * fz, fy, z - s * fx + c * fz] };
}
