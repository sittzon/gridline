// A railway viaduct past the skirt (RAILWAY): a stone-arched viaduct carrying a line across the land behind one HQ, on
// the countryside and both alpine biomes' maps (in the mountains across the valley, opposite the dam), and a freight train
// crossing it now and then on the server's clock. Scenery only, out of anyone's reach: the clients work out where it
// runs (railwaySite) and where the train is (trainAt); nothing collides with them.

import { farGround } from './skirt.js';
import { edgeMean } from './scenery.js';

// out: how far past the skirt's edge the line runs (along z, behind an HQ); half: how far it runs either way along the
// side (m: past any far plane); seen: how much of that must have land under it on a coast; span: an arch's length; deck: the rails' height over the valley floor under the
// middle (alpine) or over the highest ground along the middle stretch (countryside); speed (m/s), wait: how long the
// train is gone between crossings (s), each crossing the other way; cars: the wagons behind the locomotive, `car` m
// each (the locomotive `loco`)
export const RAILWAY = {
  out: 120, half: 1600, seen: 1000, span: 25, deck: { alpine: 46, flat: 10 }, speed: 22, wait: 70, cars: 14, car: 15.5, loco: 21,
  biomes: new Set(['countryside', 'alpineSummer', 'alpineWinter']),
};

// -> null (none here), or { x (the line's), side, y (the rails' height), spans: [{ z, g (the ground under it), pier
// (the ground at its far pier, or null where the ground stands over the deck: a cutting or tunnel) }] }
export function railwaySite(map) {
  const R = RAILWAY;
  if (!R.biomes.has(map.biome) || !map.skirt || !map.hqs) return null;
  const E = map.half + map.skirt.width;
  const mean = edgeMean(map);
  const g = (x, z) => farGround(map, x, z, mean);
  const alpine = /^alpine/.test(map.biome);
  // which side: in the mountains the other from the dam; else whichever's land behind its HQ lies lower
  let side;
  if (alpine && map.dam) side = -map.dam.side;
  else { let lo = Infinity; for (const s of [1, -1]) { let sum = 0; for (let z = -400; z <= 400; z += 50) sum += g(s * (E + R.out), z); if (sum < lo) { lo = sum; side = s; } } }
  if (map.coast) {   // (the sea runs on past the edge: only where the line has land under it as far as it's seen, or there's no railway - it had run along out in the water)
    const dry = (s) => { for (let z = -R.seen; z <= R.seen; z += 25) if (g(s * (E + R.out), z) < 0.5) return false; return true; };
    if (!dry(side)) { side = -side; if (!dry(side)) return null; }
  }
  const x = side * (E + R.out);
  let y;
  if (alpine) { let floor = Infinity; for (let z = -300; z <= 300; z += 10) floor = Math.min(floor, g(x, z)); y = floor + R.deck.alpine; }
  else { let hi = -Infinity; for (let z = -400; z <= 400; z += 10) hi = Math.max(hi, g(x, z)); y = hi + R.deck.flat; }
  const spans = [];
  for (let z = -R.half; z < R.half; z += R.span) {
    const zc = z + R.span / 2, gm = g(x, zc), gp = g(x, z + R.span);
    spans.push({ z: zc, g: gm, pier: gp < y - 2 ? gp : null });
  }
  return { x, side, y, spans };
}

// t s into the server's clock -> null (the train's gone: off past either end), or { z (the locomotive's front), dir
// (+1: running toward +z), cars: [{ z (its middle), kind }] }: crossing one way, gone a while, crossing back
export function trainAt(t, seed = 0, out = { cars: [] }) {
  const R = RAILWAY, len = R.loco + R.cars * R.car, run = (2 * R.half + len) / R.speed, P = 2 * (run + R.wait);
  const u = ((t + (seed * 37.1) % P) % P + P) % P, back = u >= P / 2, v = back ? u - P / 2 : u;
  if (v > run) return null;
  const dir = back ? -1 : 1, front = -dir * R.half + dir * v * R.speed;
  out.z = front; out.dir = dir; out.cars.length = 0;
  out.cars.push({ z: front - dir * R.loco / 2, kind: 0 });
  for (let i = 0; i < R.cars; i++) out.cars.push({ z: front - dir * (R.loco + (i + 0.5) * R.car), kind: (i * 7 + Math.floor(seed)) % 3 === 0 ? 2 : 1 });
  return out;
}
