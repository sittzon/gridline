// Hot-air balloons over the alpine summer maps (BALLOONS): a handful drifting up the valley - lifting off from a field
// past the skirt beyond one HQ, climbing over the valley, drifting its length high over the battle, coming down past
// the skirt beyond the other and landing, then (out of sight) setting off again. Scenery only: where each is comes from
// the map and the server's clock (balloonAt), so every client sees the same; nothing collides with them.

import { drawnGround } from './skirt.js';

// n: balloons; speed (m/s along the way); out: how far past the skirt's edge they lift off and land; spread: how far
// either side of the valley's line they fly (m); clear: their cruise over the highest ground under any balloon's way;
// stack: each higher than the last by; climb: how far along their way they climb to the cruise (and come down at the
// end); rest: how long between landing and lifting off again (s); bob: their gentle rise and fall (m)
export const BALLOONS = { n: 5, speed: 3.2, out: 60, spread: 140, clear: 80, stack: 22, climb: 260, rest: 120, bob: 3,
  biomes: new Set(['alpineSummer']),
  colors: [[[0.85, 0.12, 0.1], [0.98, 0.85, 0.2]], [[0.1, 0.3, 0.75], [0.95, 0.95, 0.95]], [[0.15, 0.6, 0.3], [0.98, 0.7, 0.1]], [[0.6, 0.15, 0.6], [0.98, 0.55, 0.15]], [[0.95, 0.45, 0.05], [0.15, 0.2, 0.55]]] };

// a small seeded stream (the map's seed and a salt): the same on every client
function stream(seed, salt) {
  let a = (Math.floor(seed * 2654435761) ^ (salt * 40503)) >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// -> [] (none here), or one flight a balloon: { x0, z0, x1, z1 (lift-off and landing), g0, g1 (the ground there), y
// (its cruise), len, fly (s aloft), T (s: a flight and its rest), prof (the ground under its way every 5 m), phase, col }
export function balloonFlights(map) {
  const B = BALLOONS;
  if (!B.biomes.has(map.biome) || !map.skirt || !map.hqs || map.hqs.length < 2) return [];
  const E = map.half + map.skirt.width;
  let mean = 0, n0 = 0;
  for (let u = -E; u < E; u += 10) for (const [x, z] of [[u, -E], [E, u], [-u, E], [-E, -u]]) { mean += map.heightAt(x, z); n0++; }
  mean /= n0;
  const g = (x, z) => drawnGround(map, x, z, mean);
  const rnd = stream(map.seed ?? 0, 433);
  // the valley's line through both HQs, carried on past the skirt either way; which way they drift from the seed
  let [a, b] = map.hqs;
  if (rnd() < 0.5) [a, b] = [b, a];
  const lx = b.x - a.x, lz = b.z - a.z, ll = Math.hypot(lx, lz), dx = lx / ll, dz = lz / ll, px = -dz, pz = dx;
  const past = (h, s) => { let k = 0; while (Math.max(Math.abs(h.x + dx * s * k), Math.abs(h.z + dz * s * k)) < E + B.out && k < 2000) k += 5; return k; };
  const k0 = past(a, -1), k1 = past(b, 1);
  const out = [];
  let top = -Infinity;
  const ways = [];
  for (let i = 0; i < B.n; i++) {
    const off = (i / (B.n - 1) * 2 - 1) * B.spread + (rnd() - 0.5) * 30;
    const x0 = a.x - dx * k0 + px * off, z0 = a.z - dz * k0 + pz * off, x1 = b.x + dx * k1 + px * off * 0.6, z1 = b.z + dz * k1 + pz * off * 0.6;
    for (let s = 0; s <= 60; s++) { const t = s / 60; top = Math.max(top, g(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t)); }
    ways.push({ x0, z0, x1, z1, g0: g(x0, z0), g1: g(x1, z1) });
  }
  for (let i = 0; i < B.n; i++) {
    const w = ways[i], len = Math.hypot(w.x1 - w.x0, w.z1 - w.z0), fly = len / B.speed, T = fly + B.rest;
    const prof = new Float32Array(Math.ceil(len / 5) + 2);   // (the ground under its way every 5 m: it climbs off it and comes down onto it)
    for (let j = 0; j < prof.length; j++) { const f = Math.min(1, j * 5 / len); prof[j] = g(w.x0 + (w.x1 - w.x0) * f, w.z0 + (w.z1 - w.z0) * f); }
    out.push({ ...w, y: top + B.clear + i * B.stack, len, fly, T, prof, phase: (i / B.n + rnd() * 0.1) * T, col: B.colors[(i + Math.floor(map.seed ?? 0)) % B.colors.length] });
  }
  return out;
}

// t s into the server's clock -> null (landed: packed away, out of sight), or { x, y (the basket's floor), z, yaw (its
// drift's way), inflate (0..1: the envelope filling on the ground before lift-off, emptying after landing), burn (0..1:
// the burner's flare) }
export function balloonAt(F, t, o = {}) {
  const B = BALLOONS, u = ((t + F.phase) % F.T + F.T) % F.T;
  const fill = 25;   // (s: filling before lift-off, emptying after landing)
  if (u > F.fly + 2 * fill) return null;
  let s, inflate;
  if (u < fill) { s = 0; inflate = u / fill; }
  else if (u < fill + F.fly) { s = (u - fill) * B.speed; inflate = 1; }
  else { s = F.len; inflate = 1 - (u - fill - F.fly) / fill; }
  const f = s / F.len;
  o.x = F.x0 + (F.x1 - F.x0) * f; o.z = F.z0 + (F.z1 - F.z0) * f;
  const j = Math.min(F.prof.length - 2, Math.floor(s / 5)), q = s / 5 - j, ground = F.prof[j] + (F.prof[j + 1] - F.prof[j]) * Math.min(1, q);
  // climbing over the first `climb` m, coming down over the last, eased; a gentle bob at the cruise
  const e = (k) => k * k * (3 - 2 * k), up = e(Math.min(1, s / B.climb)), down = e(Math.min(1, (F.len - s) / B.climb));
  const k = Math.min(up, down);
  o.y = ground + (F.y - ground) * k + Math.sin(t * 0.13 + F.phase) * B.bob * k;
  o.yaw = Math.atan2(-(F.x1 - F.x0), -(F.z1 - F.z0)) + Math.sin(t * 0.02 + F.phase) * 0.6;
  o.inflate = Math.max(0, Math.min(1, inflate));
  // the burner: in bursts, more while climbing
  const burst = (Math.sin(t * 0.9 + F.phase * 3) + Math.sin(t * 0.37 + F.phase)) * 0.5;
  o.burn = burst > (s < B.climb ? 0.2 : 0.75) ? 1 : 0;
  return o;
}
