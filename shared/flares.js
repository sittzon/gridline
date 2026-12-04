// Illumination flares at night (FLARES): out past the combat area, all round, both sides send up parachute flares over
// the ground between the lines - a streak climbing from the ground, a pop, and a hard white light hanging under its
// parachute, drifting down and off with the wind as it burns, a trail of smoke left in the air above it. Scenery only:
// when and where each goes up comes from the map and the server's clock (flaresAt), so every client sees the same; its
// light is the client's (main.js drawFlares) and lights nothing in the fight.

import { drawnGround } from './skirt.js';

// every: one goes up every that many s on average (each a little early or late); burn: how long it burns once it's
// open (s); out: how far from the skirt's edge it goes up (m: a little inside, out past the guard's reach, to out past
// the skirt); h: how high it opens (m over the ground it went up from); rise: s from the ground to opening; sink: its fall
// under the parachute (m/s); drift: the wind carrying it (m/s, its way from the seed); fade: s over which it dies away; low: how near
// the ground under it it may come down (it gutters out over the last 20 m before)
export const FLARES = { every: 4, burn: 40, out: [-60, 320], h: [220, 320], rise: 3.5, sink: 4.2, drift: 2.2, fade: 6, low: 35 };

function hash(a, b, c) { const v = Math.sin(a * 12.9898 + b * 78.233 + c * 37.719) * 43758.5453; return v - Math.floor(v); }

// -> null (no skirt), or { E (the skirt's edge), hb, mean, seed, wx, wz (the drift) }
export function flareField(map) {
  if (!map.skirt || !map.size) return null;
  const E = map.half + map.skirt.width, seed = map.seed ?? 0;
  let mean = 0, n0 = 0;
  for (let u = -E; u < E; u += 10) for (const [x, z] of [[u, -E], [E, u], [-u, E], [-E, -u]]) { mean += map.heightAt(x, z); n0++; }
  const a = hash(seed, 5, 5) * Math.PI * 2;
  return { E, hb: map.hardBound ?? E, mean: mean / n0, seed, wx: Math.cos(a) * FLARES.drift, wz: Math.sin(a) * FLARES.drift, map };
}

// flare k: when it goes up (s on the server's clock) and from where -> { t0, x, y (the ground), z, h }
export function flareLaunch(F, k, o = {}) {
  const L = FLARES, s = F.seed;
  o.t0 = k * L.every + (hash(s, k, 1) - 0.5) * L.every * 0.9;
  const side = Math.floor(hash(s, k, 2) * 4), u = (hash(s, k, 3) * 2 - 1) * (F.E + 100), d = F.E + L.out[0] + hash(s, k, 4) * (L.out[1] - L.out[0]);
  let [x, z] = side === 0 ? [u, -d] : side === 1 ? [d, u] : side === 2 ? [-u, d] : [-d, -u];
  if (Math.max(Math.abs(x), Math.abs(z)) < F.hb + 30) { const m = (F.hb + 30) / Math.max(Math.abs(x), Math.abs(z)); x *= m; z *= m; }   // (never fired from where anyone can go)
  o.x = x; o.z = z; o.y = Math.max(0, drawnGround(F.map, x, z, F.mean)); o.h = L.h[0] + hash(s, k, 6) * (L.h[1] - L.h[0]);
  return o;
}

// the flares up at t -> out: [{ k, x, y, z, light (0..1: 0 while it climbs), rising (whether it's still climbing) }]
const tmp = {};
export function flaresAt(F, t, out = []) {
  const L = FLARES;
  out.length = 0;
  const k1 = Math.floor(t / L.every) + 1, k0 = Math.floor((t - L.rise - L.burn) / L.every) - 1;
  for (let k = k0; k <= k1; k++) {
    const q = flareLaunch(F, k, tmp), tau = t - q.t0;
    if (tau < 0 || tau > L.rise + L.burn) continue;
    const f = { k, x: q.x, y: 0, z: q.z, light: 0, rising: tau < L.rise };
    if (f.rising) { const v = tau / L.rise; f.y = q.y + q.h * (1 - (1 - v) * (1 - v)); }   // (slowing as it climbs)
    else {
      const b = tau - L.rise;
      f.x += F.wx * b; f.z += F.wz * b; f.y = q.y + q.h - L.sink * b;
      f.light = Math.min(1, b / 0.4) * Math.min(1, (L.burn - b) / L.fade);
      const above = f.y - Math.max(0, drawnGround(F.map, f.x, f.z, F.mean));   // (drifted down near a slope: it gutters out first)
      if (above < L.low) continue;
      f.light *= Math.min(1, (above - L.low) / 20);
    }
    out.push(f);
  }
  return out;
}
