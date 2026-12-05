// The observation balloons (KITE): each side's kite balloon flies on its winch cable over its own rear, past the skirt
// behind its HQ - its two observers in the basket under it watching the enemy's lines - leaning off downwind with its
// nose into the wind. Now and then an enemy fighter dives on it out of the battlefield's sky, its guns hammering; the
// balloon catches fire and comes down burning, its observers jumping and drifting down under their canopies, and a while
// later a new one is winched up from the lorry. How often the enemy gets one follows the score (main.js goesOn, kind 11:
// the side ahead strikes more). Scenery only: where it flies comes from the map and the seed (kiteSites), the attack's
// timing from the server's clock (kiteAt, fighterAt, observerAt), so every client sees the same. Nothing reaches the fight.

import { drawnGround } from './skirt.js';

// d0 / d1: how far past the skirt's edge its winch may stand; along: within that of its HQ's z; step: the search's grid;
// flat: the most the ground round the lorry may rise and fall; clear: the radius kept off the other showpieces; alt: the
// balloon's middle over the winch (m: under the airship's 240); lean: how far downwind of the winch it flies (m: its
// way from the seed, the same for both); every: a side's slot (s; the other side's halfway between); at: s into a slot
// the fighter's guns hit it; run: the fighter's speed (m/s), dive: how far over the balloon it starts its dive (m) and
// from how far out (`from` m), fire: s it shoots before the hit; pass: m to one side it goes by; fall: m/s^2 the burning
// balloon comes down at; burn: s its wreck smokes on the ground; refill: s after the hit a new one leaves the ground,
// climb: m/s it's winched up at; jump: s after the hit each observer jumps, free: s falling free before the canopy
// opens, sink / drift: m/s under it (down; with the wind), stay: s each is still drawn after landing
export const KITE = { d0: 20, d1: 240, along: 240, step: 20, flat: 4, clear: 26, alt: 170, lean: 26, every: 240, at: 50, run: 120, dive: 110,
  from: 900, fire: 2.6, pass: 24, fall: 1.2, burn: 30, refill: 95, climb: 2.2, jump: [1.0, 2.2], free: 2.4, sink: 5.2, drift: 2.5, stay: 20 };

function hash(a, b, c) { const v = Math.sin(a * 12.9898 + b * 78.233 + c * 37.719) * 43758.5453; return v - Math.floor(v); }

// -> [team 0's, team 1's] (null where it has none: the archipelago, or no room), each { team, side, winch: { x, y, z },
// wx, wz (the wind's way: unit), yaw (its nose into the wind: mat4.compose's), mean }. clear(x, z, r): whether a footprint
// of r there keeps off the other showpieces
export function kiteSites(map, clear = () => true) {
  if (!map.skirt || !map.hqs || map.hqs.length < 2 || map.biome === 'islands') return [null, null];
  const K = KITE, E = map.half + map.skirt.width, hb = map.hardBound ?? E, seed = map.seed ?? 0;
  let mean = 0, n0 = 0;
  for (let u = -E; u < E; u += 10) for (const [x, z] of [[u, -E], [E, u], [-u, E], [-E, -u]]) { mean += map.heightAt(x, z); n0++; }
  mean /= n0;
  const g = (x, z) => drawnGround(map, x, z, mean);
  const a = hash(seed, 5, 13) * Math.PI * 2, wx = Math.cos(a), wz = Math.sin(a);
  return [0, 1].map((team) => {
    const hq = map.hqs[team], side = Math.sign(hq.x) || (team ? 1 : -1);
    let best = null;
    for (let d = K.d0; d <= K.d1; d += K.step) for (let dz = -K.along; dz <= K.along; dz += K.step) {
      const x = side * (E + d), z = hq.z + dz;
      if (Math.abs(x) - 10 < hb + 20) continue;
      let lo = Infinity, hi = -Infinity;
      for (const [u, v] of [[0, 0], [8, 0], [-8, 0], [0, 8], [0, -8]]) { const h = g(x + u, z + v); lo = Math.min(lo, h); hi = Math.max(hi, h); }
      // (the balloon downwind of it must keep off the others too: its fall and its observers' drift come down there)
      if (lo < 0.5 || hi - lo > K.flat || !clear(x, z, K.clear) || !clear(x + wx * K.lean, z + wz * K.lean, K.clear + 20)) continue;
      const score = -d - Math.abs(dz) * 0.5 - (hi - lo) * 4;
      if (!best || score > best.score) best = { score, x, z, y: g(x, z) };
    }
    if (!best) return null;
    return { team, side, winch: { x: best.x, y: best.y, z: best.z }, wx, wz, yaw: Math.atan2(wx, wz), mean, seed, map };
  });
}

// when a side's slot n begins (s on the server's clock)
export function kiteStart(team, n) { return n * KITE.every + team * KITE.every / 2; }

// the balloon `tau` s into a slot, attacked in it or not -> o: { x, y, z (its middle), yaw, pitch, up (0..1: of its
// height on the cable), burn (-1 not burning; else s since it caught), down (s since its wreck reached the ground; -1
// not down), cable (whether it's on its cable: drawn from the winch), gone (nothing to draw: on the ground, waiting) }
export function kiteAt(S, tau, attacked, o = {}) {
  const K = KITE, W = S.winch, bob = Math.sin(tau * 0.31 + S.team * 2) * 1.5;
  o.yaw = S.yaw; o.pitch = Math.sin(tau * 0.23 + S.team) * 0.03; o.burn = -1; o.down = -1; o.cable = true; o.gone = false; o.up = 1;
  const hang = (k) => { o.x = W.x + S.wx * K.lean * k; o.z = W.z + S.wz * K.lean * k; o.y = W.y + 6 + (K.alt - 6) * k + bob * k; };
  if (!attacked || tau < K.at) { hang(1); return o; }
  const s = tau - K.at, h0 = K.alt + bob, tFall = Math.sqrt(2 * (h0 - 4) / K.fall);
  if (s < tFall) {   // burning and coming down, its nose dropping, drifting off downwind
    const dy = 0.5 * K.fall * s * s;
    o.x = W.x + S.wx * (K.lean + s * 2); o.z = W.z + S.wz * (K.lean + s * 2); o.y = W.y + h0 - dy;
    o.pitch = -Math.min(0.45, s * 0.06); o.burn = s; o.cable = false; o.up = 1 - dy / h0;
    return o;
  }
  const rise = s - K.refill;
  if (rise < 0) {   // its wreck on the ground, then the lorry readying the next
    o.x = W.x + S.wx * (K.lean + tFall * 2); o.z = W.z + S.wz * (K.lean + tFall * 2); o.y = drawnGround(S.map, o.x, o.z, S.mean) + 1;
    o.burn = s; o.down = s - tFall; o.cable = false; o.gone = s - tFall > K.burn; o.pitch = -0.2;
    return o;
  }
  const k = Math.min(1, rise * K.climb / (K.alt - 6));   // the new one winched up at an even pace
  hang(k); o.up = k;
  return o;
}

// the fighter's run on a balloon `tau` s into an attacked slot -> null (not on its run), or o: { x, y, z, yaw, pitch,
// roll, vx, vy, vz, firing } - in from over the battlefield, diving at it, guns going for the last `fire` s, past it
// `pass` m to one side and climbing away out past its rear
export function fighterAt(S, tau, o = {}) {
  const K = KITE, s = tau - K.at, T0 = -K.from / K.run;
  if (s < T0 || s > 10) return null;
  const W = S.winch, bx = W.x + S.wx * K.lean, bz = W.z + S.wz * K.lean, by = W.y + K.alt;
  const dx = S.side, side = hash(S.seed, S.team, 3) < 0.5 ? -1 : 1;   // (out from the battlefield toward the rear; which side it goes by)
  const along = K.run * s;
  o.x = bx + dx * along; o.z = bz + side * K.pass;
  let vy;
  if (s < 0) { o.y = by + 4 + K.dive * (along / -K.from); vy = -K.dive / K.from * K.run; }   // (along < 0: diving in)
  else { o.y = by + 4 + 4 * s * s; vy = 8 * s; }   // (pulling up and away)
  o.vx = dx * K.run; o.vy = vy; o.vz = 0;
  o.yaw = dx > 0 ? -Math.PI / 2 : Math.PI / 2; o.pitch = Math.atan2(vy, K.run); o.roll = s > 1 ? side * Math.min(0.9, (s - 1) * 0.3) * -dx : 0;
  o.firing = s >= -K.fire && s < 0.2;
  return o;
}

// observer j (0, 1) `tau` s into an attacked slot -> null (aboard, or gone), or o: { x, y, z, open (s since its canopy
// opened; < 0 falling free), down (s since landing; -1 in the air) }
export function observerAt(S, j, tau, o = {}) {
  const K = KITE, s = tau - K.at - K.jump[j];
  if (s < 0) return null;
  const W = S.winch, h0 = K.alt - 11, x0 = W.x + S.wx * (K.lean + K.jump[j] * 2) + (j ? 1.5 : -1.5), z0 = W.z + S.wz * (K.lean + K.jump[j] * 2);
  const yf = W.y + h0 - 4.9 * Math.min(s, K.free) ** 2;
  const u = Math.max(0, s - K.free);
  o.x = x0 + S.wx * K.drift * u; o.z = z0 + S.wz * K.drift * u; o.y = yf - K.sink * u;
  o.open = s - K.free; o.down = -1;
  const gy = drawnGround(S.map, o.x, o.z, S.mean);
  if (o.y <= gy) {   // landed: when it met the ground
    const fall = W.y + h0 - 4.9 * K.free * K.free - gy, tl = K.free + Math.max(0, fall) / K.sink;
    o.y = gy; o.down = s - tl;
    if (o.down > K.stay) return null;
    o.x = x0 + S.wx * K.drift * (tl - K.free); o.z = z0 + S.wz * K.drift * (tl - K.free);
  }
  return o;
}
