// The aircraft carrier on the archipelago's horizon (CARRIER): a showpiece out at sea just past the combat area,
// steaming past the map along one line, always the same way, and launching a jet off its bow catapult now and then.
// Out past `seen` m along that line, ~1 km beyond the nearest place anyone can stand and deep in the haze, it hurries
// (`hidden` m/s) on to `X`, past the far plane of any camera, and comes round again from the other end out of sight:
// so it's in view, close, most of the time (a racetrack's far leg had kept it ~1 km out two thirds of the time).
// Scenery only: nothing collides with it, nobody boards it, the server never thinks about it.
//
import { farGround } from './skirt.js';

// Where each is is worked out from the map and the server's clock alone (carrierAt(carrierCourses(map)[i], t), t the server tick in
// seconds), so every client draws it in the same place without a byte on the wire. Only the archipelago has them: two, one each side.

// off: how far past the skirt's edge its line runs (m, < 0 inside it; out to offMax in `step`s where land would show
// through its hull: `deep`); seen / X: how far along it it sails at `speed` (m/s, ~17 knots) / where it comes round; every: a jet launched every this many seconds, sat on the catapult `hold` s first, then shot off it
// at `accel` m/s/s for `run` m; it climbs out at `climb` rad, turning off by `turn` rad, to `top` m/s
export const CARRIER = { off: -50, offMax: 450, step: 15, deep: 0, seen: 1600, X: 2200, hidden: 30, speed: 9, every: 55, hold: 14, accel: 32, run: 92, climb: 0.2, turn: 0.5, top: 150, fly: 26 };
// the catapult's start on the flight deck and how high the deck is, in the hull's frame (-z ahead, the waterline y 0)
export const CARRIER_CAT = [7, 19.6, -52];

// -> [] (not the archipelago), or two carriers, one each side of the map away from the HQs (they keep their x halves),
// steaming past opposite ways: each { side, D, T (s, a pass and back round), phase, jetOff, at(t, out) }. Each one's
// line runs CARRIER.off m past the skirt's edge; where land would show through its hull out there (farGround: an
// island at the skirt's edge runs on out under the sea toward the horizon), it stands farther out, `step` m at a time.
// Sailing opposite ways ~20 s apart, they pass the map at about the same time; they launch their jets half a launch apart.
export function carrierCourses(map) {
  if (map.biome !== 'islands' || !map.hqs) return [];
  const edge = (map.half ?? 300) + (map.skirt?.width ?? 0);
  return [1, -1].map((side, i) => {
    let off = CARRIER.off;
    while (off < CARRIER.offMax && shallowest(map, side, edge + off) > CARRIER.deep) off += CARRIER.step;
    return course(map, side, edge + off, i);
  });
}
// the highest ground under its hull anywhere along its line (bow, middle and stern, and either side of its beam)
function shallowest(map, side, D) {
  let m = -99;
  for (let x = -CARRIER.X; x <= CARRIER.X; x += 20) for (const a of [-140, 0, 140]) for (const b of [-30, 0, 30]) m = Math.max(m, farGround(map, x + a, side * D + b));
  return m;
}
function course(map, side, D, i) {
  const { seen, X, hidden, speed } = CARRIER;
  const T1 = 2 * seen / speed, T = T1 + 2 * (X - seen) / hidden;   // (in view at speed; then out to X, round and back in, hurrying)
  const phase = ((map.seed ?? 0) * 7.31 + i * T * 0.05) % T;   // (each map's somewhere else along its line at a given time; sailing opposite ways, the two pass the map at about the same time, ~20 s apart)
  return { side, D, T, phase, jetOff: i * CARRIER.every / 2 };
}
// where carrier C is at t (s, the server's clock)
export function carrierAt({ side, D, T, phase }, t, o = {}) {
  const { seen, X, hidden, speed } = CARRIER, T1 = 2 * seen / speed;
  const u = (((t + phase) % T) + T) % T;
  let x, v;
  if (u < T1) { x = -seen + u * speed; v = speed; }
  else { x = seen + (u - T1) * hidden; v = hidden; if (x > X) x -= 2 * X; }   // (past X: on round from the far end, unseen)
  o.x = side * x; o.z = side * D;
  o.hx = side; o.hz = 0; o.yaw = Math.atan2(-side, 0); o.vx = side * v; o.vz = 0;
  // the swell: a slow pitch and roll (visual)
  o.pitch = Math.sin(t * 0.21) * 0.004; o.roll = Math.sin(t * 0.17 + 1.3) * 0.006; o.y = Math.sin(t * 0.31) * 0.15;
  return o;
}

// The jet of launch k (every CARRIER.every s) at t: null before it's on the catapult or once it's gone; else where it
// is (x, y, z, yaw, pitch, roll), how far into its run (tau: s since the launch, < 0 still holding), its speed
const jo = {}, cr = {};
export function carrierJet(C, t, out = {}) {
  const k = Math.floor((t + C.jetOff + CARRIER.hold) / CARRIER.every), tl = k * CARRIER.every - C.jetOff, tau = t - tl;   // (the launch at tl; it sits there `hold` s first)
  if (tau < -CARRIER.hold || tau > CARRIER.fly) return null;
  const c = carrierAt(C, Math.min(t, tl + runTime()), cr);   // (the carrier as the jet leaves the deck: after that it flies free)
  const cy = Math.cos(c.yaw), sy = Math.sin(c.yaw);
  const local = (lx, ly, lz, o) => { o.x = c.x + cy * lx + sy * lz; o.z = c.z - sy * lx + cy * lz; o.y = c.y + ly; return o; };   // (hull frame -> world, as mat4.compose's yaw)
  const [cx, cyy, cz] = CARRIER_CAT, T = runTime();
  if (tau <= T) {   // on the deck: held, then shot down the catapult
    const s = tau > 0 ? 0.5 * CARRIER.accel * tau * tau : 0;
    if (tau < 0) carrierAt(C, t, c);   // (holding: the carrier moves on under it)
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
