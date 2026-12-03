// Smoke on the horizon (PLUMES): on some maps one to three great columns of dark smoke rise from fires burning out past
// the skirt - the war going on beyond this battle - climbing a few hundred metres and leaning off downwind, a fire's glow
// at the foot. Scenery only: where they are comes from the map alone (plumeSites), so every client sees them in the
// same place; the smoke is particles (main.js drawPlumes); nothing collides with it, the server never thinks about it.

import { drawnGround } from './skirt.js';

// share: the chance of a map having any, and of having two and three given that it has one; d0 / d1: how far past the
// skirt's edge each fire burns; apart: how far apart two fires are at least; clear: how far from the other showpieces
// (the dam, power station, refinery, launch site); k: a fire's size (from..to: its smoke's spawn rate and puff size)
export const PLUMES = { share: 0.55, two: 0.35, three: 0.12, d0: 180, d1: 520, apart: 300, clear: 250, k: [0.75, 1.3] };

// a small seeded stream (the map's seed and a salt): the same numbers on every client
function stream(seed, salt) {
  let a = (Math.floor(seed * 2654435761) ^ (salt * 40503)) >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// -> [] (none on this map), or [{ x, y (the fire's foot: the ground as drawn, or the sea), z, k }]
export function plumeSites(map) {
  const P = PLUMES;
  if (!map.skirt || !map.size) return [];
  const rnd = stream(map.seed ?? 0, 911);
  if (rnd() >= P.share) return [];
  const n = 1 + (rnd() < P.two ? 1 + (rnd() < P.three ? 1 : 0) : 0);
  const E = map.half + map.skirt.width;
  let mean = 0, n0 = 0;
  for (let u = -E; u < E; u += 10) for (const [x, z] of [[u, -E], [E, u], [-u, E], [-E, -u]]) { mean += map.heightAt(x, z); n0++; }
  mean /= n0;
  const keep = [map.dam && [map.dam.x, (map.dam.zL + map.dam.zR) / 2], map.plant && [map.plant.x, map.plant.z], map.refinery && [map.refinery.x, map.refinery.z], map.rocket && [map.rocket.x, map.rocket.z]].filter(Boolean);
  const out = [];
  for (let tries = 0; out.length < n && tries < 60; tries++) {
    // a point on the square ring past the skirt: a side, how far along it, how far out
    const side = Math.floor(rnd() * 4), u = (rnd() * 2 - 1) * (E + P.d0), d = E + P.d0 + rnd() * (P.d1 - P.d0);
    const [x, z] = side === 0 ? [u, -d] : side === 1 ? [d, u] : side === 2 ? [-u, d] : [-d, -u];
    if (out.some((p) => Math.hypot(p.x - x, p.z - z) < P.apart) || keep.some(([kx, kz]) => Math.hypot(kx - x, kz - z) < P.clear)) continue;
    out.push({ x, y: Math.max(0, drawnGround(map, x, z, mean)), z, k: P.k[0] + rnd() * (P.k[1] - P.k[0]) });
  }
  return out;
}
