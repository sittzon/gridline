// Casualty evacuation (MEDEVAC): each side's field hospital stands past the skirt behind its own HQ - a helipad, a row
// of ward tents marked with the red cross, ambulances - and its medevac helicopter flies out to a landing zone just past
// the combat area behind the HQ (where the wounded are brought back to), sets down beside the ambulance there while
// they're loaded, and flies them back. The harder a side is being hit (the tickets it lost of late, medevacRate), the
// more often it flies. Scenery only: where they stand comes from the map (medevacSites), where the helicopter is from
// the server's clock (sortieAt), so every client sees the same flights; whether a flight goes is the client's (main.js
// goesOn, from the tickets the snapshots carry). Nothing collides with it, nothing reaches the fight.

import { drawnGround } from './skirt.js';
import { edgeMean } from './scenery.js';

// pick: how far past the square's edge its landing zone may lie (m: the convoy's `near` - the guard's 10 s don't reach
// it on foot - out to the skirt's middle); d0 / d1: how far past the skirt's edge its hospital may stand; along: within
// that of its HQ's z; step: the search's grid; flat: the most the ground under a pad (r m round) may rise and fall;
// clear: the radius kept off the other showpieces; every: a sortie's slot (s; the other side's halfway between); spin:
// its rotor running up or down on the pad (s); speed: its pace over the ground (m/s: its mean over a long leg; a short one is held back by accel); lift / settle: s straight up off the ground before it moves off, straight down after it is there; accel: its most speeding up and slowing down (m/s^2);
// cruise: how high over the ground under its way it flies (m); load: on the ground at the landing zone (s)
export const MEDEVAC = { pick: [62, 120], d0: 30, d1: 260, along: 220, step: 15, flat: 3, r: 9, clear: 30, every: 110, spin: 8, speed: 30, cruise: 40, load: 22,
  lift: 4, settle: 5, accel: 4, base: 0.3, gain: 10,
  // the archipelago's (seaSites): its hospital ship anchored out past the skirt behind the HQ (d0-d1 past its edge,
  // along its HQ's z within `along`, its hull lying along z in water deeper than `deep` all round it), the helicopter
  // based on its helideck forward (`deck` m over the sea, `heli` m from amidships toward the bow); the landing zone a
  // boat bringing the wounded out `pick` past the square, in water at least `wet` deep, the helicopter hovering `hover`
  // m over it while they're winched up
  sea: { d0: 40, d1: 320, deep: -7, deck: 10.4, heli: -46, hover: 12, wet: -2.5, keep: 90 } };

// how often a side flies (the share of its slots) when it lost `lost` tickets over the last two minutes, of `start`
export function medevacRate(lost, start) {
  if (!start) return MEDEVAC.base;
  return Math.max(MEDEVAC.base, Math.min(1, MEDEVAC.base + MEDEVAC.gain * Math.max(0, lost) / start));
}

// -> [team 0's, team 1's] (null where it has none: no room, or the archipelago's sea behind its HQ), each { team, side,
// pad: { x, y, z } (the hospital's helipad), lz: { x, y, z } (the landing zone), L (m between them), clr (its height over
// the line between them at the cruise), yaw (the way from the pad to the landing zone: mat4.compose's), mean }.
// clear(x, z, r): whether a footprint of r there keeps off the other showpieces
export function medevacSites(map, clear = () => true) {
  if (!map.skirt || !map.hqs || map.hqs.length < 2) return [null, null];
  if (map.biome === 'islands') return seaSites(map, clear);
  const M = MEDEVAC, E = map.half + map.skirt.width, hb = map.hardBound ?? E, half = map.half;
  const mean = edgeMean(map);
  const g = (x, z) => drawnGround(map, x, z, mean);
  const level = (x, z, r, h) => {   // (dry and level within r: -> the ground at its middle, or null)
    let lo = Infinity, hi = -Infinity;
    for (const [u, v] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]]) { const y = h(x + u * r, z + v * r); lo = Math.min(lo, y); hi = Math.max(hi, y); }
    return lo < 0.5 || hi - lo > M.flat ? null : h(x, z);
  };
  return [0, 1].map((team) => {
    const hq = map.hqs[team], side = Math.sign(hq.x) || (team ? 1 : -1);
    // the landing zone: the nearest dry level ground behind the HQ, just past where anyone can go on foot
    let lz = null;
    for (let p = M.pick[0]; p <= M.pick[1] && !lz; p += 6) for (let dz = 0; dz <= 120; dz += 6) {
      for (const sz of dz ? [1, -1] : [1]) {
        const x = side * (half + p), z = hq.z + sz * dz;
        if (Math.abs(z) > half - 20) continue;
        const y = level(x, z, M.r, (a, b) => map.heightAt(a, b));
        if (y === null || !clear(x, z, M.r + 8)) continue;
        lz = { x, y, z }; break;
      }
      if (lz) break;
    }
    if (!lz) return null;
    // the hospital: level dry ground out past the skirt behind it, its tents beside the pad
    let best = null;
    for (let d = M.d0; d <= M.d1; d += M.step) for (let dz = -M.along; dz <= M.along; dz += M.step) {
      const x = side * (E + d), z = hq.z + dz;
      if (Math.abs(z) > E + M.d1 || Math.abs(x) - 30 < hb + 20) continue;
      const y = level(x, z, 18, g);
      if (y === null || !clear(x, z, 30 + M.clear)) continue;
      const score = -d - Math.abs(z - lz.z) * 0.7;
      if (!best || score > best.score) best = { score, x, y, z };
    }
    if (!best) return null;
    const pad = { x: best.x, y: best.y + 0.3, z: best.z },   // (y: the top of its slab)
      dx = lz.x - pad.x, dz = lz.z - pad.z, L = Math.hypot(dx, dz);
    // its height at the cruise over the straight line between them: clear of the ground under every bit of it
    let over = 0;
    for (let s = 0; s <= L; s += 5) { const k = s / L, y = g(pad.x + dx * k, pad.z + dz * k); over = Math.max(over, y - (pad.y + (lz.y - pad.y) * k)); }
    return { team, side, pad, lz, L, dx: dx / L, dz: dz / L, clr: over + M.cruise, yaw: Math.atan2(-dx, -dz), mean };
  });
}

// the archipelago's: as medevacSites', each also { ship: { x, z, yaw (its bow toward -Z turned by it: 0 or pi) },
// hover } - pad the helideck, lz the hover point over the boat (lz.y: the hover's height; the sea is at 0)
function seaSites(map, clear) {
  const M = MEDEVAC, Q = M.sea, E = map.half + map.skirt.width, hb = map.hardBound ?? E, half = map.half;
  const mean = edgeMean(map);
  const g = (x, z) => drawnGround(map, x, z, mean);
  return [0, 1].map((team) => {
    const hq = map.hqs[team], side = Math.sign(hq.x) || (team ? 1 : -1);
    let lz = null;
    for (let p = M.pick[0]; p <= M.pick[1] && !lz; p += 6) for (let dz = 0; dz <= 160 && !lz; dz += 8) for (const sz of dz ? [1, -1] : [1]) {
      const x = side * (half + p), z = hq.z + sz * dz;
      if (Math.abs(z) > half - 20) continue;
      let wet = true;
      for (const [u, v] of [[0, 0], [8, 0], [-8, 0], [0, 8], [0, -8]]) if (g(x + u, z + v) > Q.wet) wet = false;
      if (!wet || !clear(x, z, 14)) continue;
      lz = { x, y: Q.hover, z }; break;
    }
    if (!lz) return null;
    let best = null;
    for (let d = Q.d0; d <= Q.d1; d += M.step) for (let dz = -M.along; dz <= M.along; dz += M.step) {
      const x = side * (E + d), z = hq.z + dz;
      if (Math.abs(x) - 14 < hb + 30) continue;
      let deep = true;
      for (let u = -75; u <= 75 && deep; u += 15) for (const v of [-14, 0, 14]) if (g(x + v, z + u) > Q.deep) { deep = false; break; }
      if (!deep || !clear(x, z, Q.keep)) continue;
      const score = -d - Math.abs(z - lz.z) * 0.5;
      if (!best || score > best.score) best = { score, x, z };
    }
    if (!best) return null;
    const yaw = lz.z < best.z ? 0 : Math.PI, fz = yaw ? 1 : -1;   // (its helideck, forward, at the end nearer the boat)
    const pad = { x: best.x, y: Q.deck, z: best.z - fz * Q.heli };
    const dx = lz.x - pad.x, dz = lz.z - pad.z, L = Math.hypot(dx, dz);
    return { team, side, pad, lz, L, dx: dx / L, dz: dz / L, clr: M.cruise, yaw: Math.atan2(-dx, -dz), mean, sea: true,
      ship: { x: best.x, z: best.z, yaw }, hover: Q.hover };
  });
}

const ease = (x) => x <= 0 ? 0 : x >= 1 ? 1 : 0.5 - 0.5 * Math.cos(Math.PI * x);
// a leg's times (s): lifting `lift` straight up before it moves off, `run` going over (as quick as its pace allows, its
// speeding up and slowing down held to `accel`), `settle` setting down straight down after it's there
function legParts(S) { const M = MEDEVAC; return [M.lift, Math.max(S.L / M.speed * 1.6, Math.sqrt(S.L * Math.PI * Math.PI / (2 * M.accel))), M.settle]; }
export function legTime(S) { const [a, r, b] = legParts(S); return a + r + b; }
// where along a leg it is `tau` s into it -> [metres along, height over the line]
function legAt(S, tau) {
  const [a, r, b] = legParts(S), T = a + r + b;
  return [S.L * ease((tau - a) / r), S.clr * ease(Math.min(tau / (a + r * 0.6), (T - tau) / (b + r * 0.6)))];
}

// when sortie n of a side sets out (s on the server's clock)
export function sortieStart(team, n) { return n * MEDEVAC.every + team * MEDEVAC.every / 2; }

// the helicopter `tau` s into a sortie (tau < 0 or past its end: on the pad) -> o: { x, y, z, yaw, pitch, rotor (0..1 of
// full speed), stage ('pad', 'out', 'lz', 'back'), u (0..1 through that stage), up (m over the ground under it) }
export function sortieAt(S, tau, o = {}) {
  const M = MEDEVAC, T = legTime(S), end = 2 * M.spin + 2 * T + M.load;
  o.pitch = 0;
  if (tau < M.spin || tau >= end - M.spin) {   // on the pad, its rotor running up or down (or stopped)
    o.x = S.pad.x; o.y = S.pad.y; o.z = S.pad.z; o.yaw = S.yaw + Math.PI; o.up = 0;
    o.rotor = tau >= 0 && tau < M.spin ? tau / M.spin : tau >= end - M.spin && tau < end ? (end - tau) / M.spin : 0;
    o.stage = 'pad'; o.u = 0;
    return o;
  }
  const t1 = M.spin + T, t2 = t1 + M.load;
  if (tau >= t1 && tau < t2) {   // set down at the landing zone, loading
    o.x = S.lz.x; o.y = S.lz.y; o.z = S.lz.z; o.yaw = S.yaw; o.up = S.hover || 0; o.rotor = 1; o.stage = 'lz'; o.u = (tau - t1) / M.load;
    return o;
  }
  const back = tau >= t2, l = back ? tau - t2 : tau - M.spin, u = l / T;
  const at = (ll) => { const [s] = legAt(S, Math.max(0, Math.min(T, ll))); return s; };
  const [s0, h] = legAt(S, l), s = back ? S.L - s0 : s0, k = s / S.L;
  o.x = S.pad.x + S.dx * s; o.z = S.pad.z + S.dz * s; o.y = S.pad.y + (S.lz.y - S.pad.y) * k + h; o.up = S.sea ? Math.min(h, o.y) : h;
  // turning about in the hover as it lifts off (it came in facing the way it was going), nose down as it picks up speed
  // and while it cruises, nose up as it flares to set down
  const head = back ? S.yaw + Math.PI : S.yaw;
  o.yaw = head - Math.PI * (1 - ease(l / M.lift));
  const dl = 0.05, v = (at(l + dl) - at(l - dl)) / (2 * dl), a = (at(l + dl) - 2 * at(l) + at(l - dl)) / (dl * dl);
  o.pitch = Math.max(-0.32, Math.min(0.32, -a * 0.07 - v * 0.005));
  o.rotor = 1; o.stage = back ? 'back' : 'out'; o.u = u;
  return o;
}
// a whole sortie's length (s)
export function sortieTime(S) { return 2 * MEDEVAC.spin + 2 * legTime(S) + MEDEVAC.load; }

// a point in a hospital's own frame: [across (its tents' way), along (toward the landing zone)]
export function medLocal(S, x, z, out) { const dx = x - S.pad.x, dz = z - S.pad.z; out[0] = dx * -S.dz + dz * S.dx; out[1] = dx * S.dx + dz * S.dz; return out; }
