// The transport plane's pass (PASS in constants.js). At a round's start a plane of each side flies in over its HQ,
// along the line to the other side's HQ and `side` m to the right of it (the two passing ~200 m apart, the second side's
// plane `stack` m higher), holds its height over its drop zone (from
// just short of its HQ to past the middle) while that side's soldiers may jump from its ramp (AIRDROP_SPAWN, the
// deploy screen's Airdrop), then banks away to its right, climbing, and leaves.
//
// The path is worked out from the map alone (the HQs, the combat area's line and the ground under the way), so the
// server - where the jumpers leave the ramp - and every client - which draws the plane - agree; only the tick it set out
// is sent (E.PASS, and WELCOME for one under way). Nothing collides with it, and it can't be shot down.
//
// A saved map may give a side a route of its own, drawn in the level editor (saved.airdrop: one a team, null for the usual
// one): { from, to: [x, z] the drop zone's two ends, agl: its height over the ground there, left: which way it banks after }.
import { PASS } from './constants.js';

// what's wrong with a route of a map's own whose combat area's line is `bound` m from its middle, or null
export function dropFault(v, bound) {
  const most = bound - PASS.inside;
  for (const [x, z] of [v.from, v.to]) if (!(Math.abs(x) <= most && Math.abs(z) <= most)) return `the drop zone must lie inside the combat area, ${PASS.inside} m from its line`;
  if (!(Math.hypot(v.to[0] - v.from[0], v.to[1] - v.from[1]) >= PASS.minDrop)) return `the drop zone must be at least ${PASS.minDrop} m long`;
  if (!(v.agl >= PASS.aglLeast && v.agl <= PASS.aglMost)) return `the plane flies ${PASS.aglLeast} to ${PASS.aglMost} m over the drop zone`;
  return null;
}

// -> { team, dur (s, set out to gone), drop: [t0, t1] (s: the ramp open for jumpers), alt, at(t, out) }
export function passPath(map, team) {
  const own = map.saved?.airdrop?.[team] ?? null;
  const a = map.hqs[team], b = map.hqs[1 - team], far = map.hardBound ?? map.half;
  let fx = own ? own.to[0] - own.from[0] : b.x - a.x, fz = own ? own.to[1] - own.from[1] : b.z - a.z;
  const D = Math.hypot(fx, fz) || 1;
  fx /= D; fz /= D;
  const rx = -fz, rz = fx;                                          // the right of the way (the sim's: yaw 0 looks down -z, right is +x)
  const bound = (map.playBound ?? map.half) - PASS.inside;
  // `side` m to the right of the line, unless that leaves no drop zone inside the combat area (an HQ near its edge):
  // then nearer the line, 12 m at a time, as far as it must
  let ox, oz, s0, s1, lead = PASS.lead;
  if (own) {   // s = 0: where its drop zone starts. It sets out from past where anyone can go, however far that is
    [ox, oz] = own.from; s0 = 0; s1 = D;
    while (Math.abs(ox - fx * lead) < far + PASS.unseen && Math.abs(oz - fz * lead) < far + PASS.unseen) lead += 10;
  } else for (let side = PASS.side; ; side -= 12) {
    ox = a.x + rx * side; oz = a.z + rz * side;                     // s = 0: abreast of the HQ
    const inside = (s) => Math.abs(ox + fx * s) <= bound && Math.abs(oz + fz * s) <= bound;
    // the drop zone: the run in from `behind` short of the HQ to `dropTo` of the way across, inside the combat area
    s0 = -PASS.behind; s1 = D * PASS.dropTo;
    while (s0 < s1 && !inside(s0)) s0 += 5;
    while (s1 > s0 && !inside(s1)) s1 -= 5;
    if (s1 - s0 >= PASS.minDrop || side <= 0) break;
  }
  const sT = (own ? D : D * PASS.dropTo) + PASS.runOn, arc = PASS.R * PASS.turn;   // the turn starts at sT and runs `arc` m
  const total = lead + sT + arc + PASS.out, k = own?.left ? -1 : 1;   // (k: the turn to its right, or left)
  const P = { team, fx, fz, rx: rx * k, rz: rz * k, k, ox, oz, lead, sT, arc, alt: 0, dur: total / PASS.speed, drop: [(s0 + lead) / PASS.speed, (s1 + lead) / PASS.speed] };
  if (s1 <= s0) P.drop = [0, -1];   // (no drop zone inside the combat area: the plane flies over, nobody jumps)
  // its height: `clear` m over the ground anywhere on the way (less what it has climbed by then), `agl` over the drop zone
  const o = {}, agl = own?.agl ?? PASS.agl;
  let alt = 0;
  for (let d = 0; d <= total; d += 10) {
    flat(P, d - lead, o);
    if (Math.abs(o.x) > far || Math.abs(o.z) > far) continue;
    const g = Math.max(0, map.heightAt(o.x, o.z)), s = d - lead;
    alt = Math.max(alt, g + PASS.clear - climbed(P, s), s >= s0 && s <= s1 ? g + agl : 0);
  }
  P.alt = alt + (own ? 0 : team * PASS.stack);   // (the two sides' planes pass each other mid-way: one flies higher; a route of the map's own says its height)
  P.at = (t, out = {}) => at(P, t, out);
  return P;
}

// how far it has climbed s m along the way: from the end of the drop zone's run on, the grade eased in over climbIn m
function climbed(P, s) {
  const u = s - (P.sT - PASS.runOn * 0.5);
  if (u <= 0) return 0;
  const g = PASS.climb, L = PASS.climbIn;
  return u < L ? g * u * u / (2 * L) : g * (L / 2 + u - L);
}
function grade(P, s) {
  const u = s - (P.sT - PASS.runOn * 0.5);
  return u <= 0 ? 0 : PASS.climb * Math.min(1, u / PASS.climbIn);
}

// the plane's ground track at s m along the way (s = 0 abreast of its HQ): x, z and its heading (hx, hz)
function flat(P, s, o) {
  if (s <= P.sT) {
    o.x = P.ox + P.fx * s; o.z = P.oz + P.fz * s; o.hx = P.fx; o.hz = P.fz; o.u = -1;
    return o;
  }
  const R = PASS.R, u = Math.min(s - P.sT, P.arc), th = u / R, c = Math.cos(th), sn = Math.sin(th);
  const ax = P.ox + P.fx * P.sT, az = P.oz + P.fz * P.sT;
  o.x = ax + P.fx * R * sn + P.rx * R * (1 - c); o.z = az + P.fz * R * sn + P.rz * R * (1 - c);
  o.hx = P.fx * c + P.rx * sn; o.hz = P.fz * c + P.rz * sn; o.u = u;
  const rest = s - P.sT - P.arc;
  if (rest > 0) { o.x += o.hx * rest; o.z += o.hz * rest; o.u = P.arc + rest; }
  return o;
}

// where it is t s after it set out: x, y, z, yaw / pitch / roll (as a vehicle's, mat4.compose: yaw 0 heads down -z,
// pitch > 0 nose up, roll < 0 the right wing down - into a right-hand turn) and its velocity
function at(P, t, o) {
  const s = t * PASS.speed - P.lead;
  flat(P, s, o);
  o.y = P.alt + climbed(P, s);
  const gr = grade(P, s);
  o.yaw = Math.atan2(-o.hx, -o.hz);
  o.pitch = Math.atan(gr);
  const ease = PASS.ease, u = s - P.sT;   // (banking in over the last half of `ease` before the turn and out over the first half after it)
  o.roll = -P.k * PASS.bank * Math.max(0, Math.min(1, (u + ease * 0.5) / ease, (P.arc + ease * 0.5 - u) / ease));
  o.vx = o.hx * PASS.speed; o.vz = o.hz * PASS.speed; o.vy = gr * PASS.speed;
  o.t = t;
  return o;
}

// where a jumper leaves the ramp at t: the plane's tail, a little under it
export function rampAt(P, t, out = {}) {
  const o = P.at(t, out);
  o.x -= o.hx * PASS.ramp; o.z -= o.hz * PASS.ramp; o.y -= PASS.drop;
  return o;
}

// when a jumper who picked f along the drop zone (0 its start, 1 its end; PASS.jumpAt unless they pick) leaves the ramp:
// s after the plane set out, no later than PASS.jumpEnd s before the zone ends, so a few in line all get out
export function jumpTime(P, f = PASS.jumpAt) {
  const [a, b] = P.drop, k = Math.min(1, Math.max(0, Number.isFinite(f) ? f : PASS.jumpAt));
  return Math.max(a, Math.min(a + (b - a) * k, b - PASS.jumpEnd));
}
