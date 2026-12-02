// The aircraft carrier on the archipelago's horizon (CARRIER): a showpiece out at sea past the land beyond the combat
// area, steaming round a long racetrack - a straight leg past the map, a wide right turn out to sea, back on a farther
// leg, round again - and launching a jet off its bow catapult now and then. Scenery only: nothing collides with it,
// nobody boards it, the server never thinks about it.
//
import { farGround } from './skirt.js';

// Where it is is worked out from the map and the server's clock alone (carrierCourse(map).at(t), t the server tick in
// seconds), so every client draws it in the same place without a byte on the wire. Only the archipelago has one.

// off: how far past the skirt's edge the near leg runs (m; out to offMax in `step`s where the sea there is shallower than `deep`); r: the turns' radius; L: half the straights' length; speed
// (m/s, ~17 knots); every: a jet launched every this many seconds, sat on the catapult `hold` s first, then shot off it
// at `accel` m/s/s for `run` m; it climbs out at `climb` rad, turning off by `turn` rad, to `top` m/s
export const CARRIER = { off: 50, offMax: 450, step: 15, deep: 0, r: 320, L: 1100, speed: 9, every: 55, hold: 14, accel: 32, run: 92, climb: 0.2, turn: 0.5, top: 150, fly: 26 };
// the catapult's start on the flight deck and how high the deck is, in the hull's frame (-z ahead, the waterline y 0)
export const CARRIER_CAT = [7, 19.6, -52];

// -> null (not the archipelago), or { side, D, P (the loop's length, m), at(t, out) }. Its near leg runs CARRIER.off m
// past the skirt's edge, on the side away from the HQs (they keep their x halves) where the sea under it is deepest, as
// drawn out there (farGround: an island at the skirt's edge runs on out under the sea toward the horizon); where both
// sides would have it over shallows (`deep`), it stands farther out, `step` m at a time
export function carrierCourse(map) {
  if (map.biome !== 'islands' || !map.hqs) return null;
  const edge = (map.half ?? 300) + (map.skirt?.width ?? 0);
  let best = null;
  for (let off = CARRIER.off; off <= CARRIER.offMax && !best; off += CARRIER.step) {
    for (const side of [1, -1]) {
      const C = course(map, side, edge + off), g = shallowest(map, C);
      if (g <= CARRIER.deep && (!best || g < best.g)) best = { C, g };
    }
  }
  return best ? best.C : course(map, 1, edge + CARRIER.offMax);
}
// the highest ground under its hull anywhere round the loop (bow, middle and stern, and either side of its beam)
function shallowest(map, C) {
  let m = -99;
  const o = {};
  for (let u = 0; u < C.P; u += 20) {
    C.at(u / CARRIER.speed - C.phase / CARRIER.speed, o);
    for (const a of [-140, 0, 140]) for (const b of [-30, 0, 30]) m = Math.max(m, farGround(map, o.x + o.hx * a - o.hz * b, o.z + o.hz * a + o.hx * b));
  }
  return m;
}
function course(map, side, D) {
  const L = CARRIER.L, r = CARRIER.r;
  const P = 4 * L + 2 * Math.PI * r;
  const phase = ((map.seed ?? 0) * 97.31) % P;   // (each map's carrier somewhere else round its loop at a given time)
  const C = { side, D, P, phase };
  C.at = (t, o = {}) => {
    let u = (((t * CARRIER.speed + phase) % P) + P) % P, hx, hz;
    const half = Math.PI * r;
    if (u < 2 * L) { o.x = side * (-L + u); o.z = side * D; hx = side; hz = 0; }   // the near leg, past the map
    else if ((u -= 2 * L) < half) {                                                   // turning out to sea (right)
      const a = u / r; o.x = side * (L + r * Math.sin(a)); o.z = side * (D + r - r * Math.cos(a)); hx = side * Math.cos(a); hz = side * Math.sin(a);
    } else if ((u -= half) < 2 * L) { o.x = side * (L - u); o.z = side * (D + 2 * r); hx = -side; hz = 0; }   // the far leg
    else {                                                                             // and back round
      const a = (u - 2 * L) / r; o.x = side * (-L - r * Math.sin(a)); o.z = side * (D + r + r * Math.cos(a)); hx = -side * Math.cos(a); hz = -side * Math.sin(a);
    }
    o.hx = hx; o.hz = hz; o.yaw = Math.atan2(-hx, -hz); o.vx = hx * CARRIER.speed; o.vz = hz * CARRIER.speed;
    // the swell: a slow pitch and roll (visual)
    o.pitch = Math.sin(t * 0.21) * 0.004; o.roll = Math.sin(t * 0.17 + 1.3) * 0.006; o.y = Math.sin(t * 0.31) * 0.15;
    return o;
  };
  return C;
}

// The jet of launch k (every CARRIER.every s) at t: null before it's on the catapult or once it's gone; else where it
// is (x, y, z, yaw, pitch, roll), how far into its run (tau: s since the launch, < 0 still holding), its speed
const jo = {}, cr = {};
export function carrierJet(C, t, out = {}) {
  const k = Math.floor((t + CARRIER.hold) / CARRIER.every), tl = k * CARRIER.every, tau = t - tl;   // (the launch at tl; it sits there `hold` s first)
  if (tau < -CARRIER.hold || tau > CARRIER.fly) return null;
  const c = C.at(Math.min(t, tl + runTime()), cr);   // (the carrier as the jet leaves the deck: after that it flies free)
  const cy = Math.cos(c.yaw), sy = Math.sin(c.yaw);
  const local = (lx, ly, lz, o) => { o.x = c.x + cy * lx + sy * lz; o.z = c.z - sy * lx + cy * lz; o.y = c.y + ly; return o; };   // (hull frame -> world, as mat4.compose's yaw)
  const [cx, cyy, cz] = CARRIER_CAT, T = runTime();
  if (tau <= T) {   // on the deck: held, then shot down the catapult
    const s = tau > 0 ? 0.5 * CARRIER.accel * tau * tau : 0;
    if (tau < 0) C.at(t, c);   // (holding: the carrier moves on under it)
    local(cx, cyy, cz - s, out);
    out.yaw = c.yaw; out.pitch = 0; out.roll = 0; out.tau = tau; out.speed = tau > 0 ? CARRIER.accel * tau : 0;
    return out;
  }
  // off the bow: speeding up to `top`, climbing, turning off to the side away from the map
  const f = tau - T, v0 = CARRIER.accel * T, a = 12, tf = (CARRIER.top - v0) / a;
  const d = f < tf ? v0 * f + 0.5 * a * f * f : v0 * tf + 0.5 * a * tf * tf + CARRIER.top * (f - tf);
  local(cx, cyy, cz - CARRIER.run, jo);
  const turn = -C.side * Math.sign(c.hx || 1) * CARRIER.turn * Math.min(1, f / 8);   // (out to sea)
  const yaw = c.yaw + turn, mid = c.yaw + turn / 2;
  out.x = jo.x - Math.sin(mid) * d; out.z = jo.z - Math.cos(mid) * d;
  const g = CARRIER.climb * Math.min(1, f / 3);
  out.y = jo.y + d * Math.tan(g * 0.7);
  out.yaw = yaw; out.pitch = g; out.roll = f < 8 ? -Math.sign(turn) * 0.5 * Math.sin(Math.PI * f / 8) : 0;
  out.tau = tau; out.speed = Math.min(CARRIER.top, v0 + a * f);
  return out;
}
const runTime = () => Math.sqrt(2 * CARRIER.run / CARRIER.accel);
