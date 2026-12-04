// The air war (AIRWAR): each side's fighters flying sorties over the battle - a pair coming in from beyond their own
// edge, sweeping high across the battlefield, turning beyond the enemy's edge and coming back over, then gone a while -
// the enemy's flak bursting round them while they're over its half. Nothing they do reaches the fight. Scenery only:
// where each jet is comes from the map and the server's clock (jetAt), so every client sees the same sorties; the flak
// is the client's own (main.js drawAirWar).

// out: how far past the skirt's edge a sortie starts, turns and ends; r: its turn's radius beyond the enemy's edge (its
// two legs cross the battlefield that far either side of the sortie's line); speed (m/s); every: a side's sorties'
// interval (s; the other side's halfway between); lane: how far from the middle the sortie's line may be (m, from its
// number and the seed); up: over the airship's height (they fly higher);
// wing: the wingman's place, behind and to the side (m); bank: the turn's (radians); down: the share of sorties whose
// wingman the enemy's flak brings down - level, and how much more the further ahead the flak's side is (a share of its
// lead on tickets: the client's, shared/momentum.js); hit: where along the enemy's half it's hit (a share of the way
// from the middle to the edge); sink: its fall (m/s down at the hit, and half the m/s^2 it gathers); keep: how far past
// where anyone can go it must come down (else that sortie's wingman isn't hit)
export const AIRWAR = { out: 500, r: 150, speed: 140, every: 110, lane: 60, up: 120, wing: [28, 45], bank: 1.05,
  down: [0.18, 0.3], hit: [0.05, 0.35], sink: [12, 4.5], keep: 80,
  colors: [[0.36, 0.42, 0.5], [0.52, 0.47, 0.36]] };

function hash(a, b, c) { const v = Math.sin(a * 12.9898 + b * 78.233 + c * 37.719) * 43758.5453; return v - Math.floor(v); }

// -> null (no HQs), or { E (the skirt's edge), y (their height), dur (s: a sortie, first leg to last), sides: [team 0's
// x side, team 1's] }
export function airWar(map, airshipY = 240) {
  if (!map.hqs || map.hqs.length < 2 || !map.skirt) return null;
  const A = AIRWAR, E = map.half + map.skirt.width, L = 2 * (E + A.out);
  const dur = (2 * L + Math.PI * A.r) / A.speed;   // (s: a sortie)
  let mean = 0, n0 = 0;   // (the edge's mean height: the ground out past it as drawn, where a downed jet comes down)
  for (let u = -E; u < E; u += 10) for (const [x, z] of [[u, -E], [E, u], [-u, E], [-E, -u]]) { mean += map.heightAt(x, z); n0++; }
  return { E, y: airshipY + A.up, dur, L, sides: map.hqs.map((h) => Math.sign(h.x) || 1), seed: map.seed ?? 0, mean: mean / n0, hb: map.hardBound ?? E };
}

// team's jet (wing 0: the leader, 1: the wingman) t s into the server's clock -> null (no sortie under way), or { x, y,
// z, yaw (mat4.compose's: its nose, local -Z, the way it flies), pitch, roll, vx, vz (its velocity), over (whether it's
// over the enemy's half of the battlefield, inside its skirt: under its flak) }
export function jetAt(W, team, wing, t, o = {}) {
  const A = AIRWAR, T = t - team * A.every / 2, n = Math.floor(T / A.every), u = T - n * A.every;
  if (u < 0 || u > W.dur) return null;
  const side = W.sides[team], half = W.L / 2, s = u * A.speed, turn = Math.PI * A.r;
  // the sortie's line (from its number and the seed): in along it on one side, round a half circle beyond the enemy's
  // edge, back along it on the other
  const c = (hash(W.seed, n, team * 2 + 1) * 2 - 1) * A.lane;
  let x, z, hx, hz, roll = 0;
  if (s < W.L) { x = side * half - side * s; z = c - side * A.r; hx = -side; hz = 0; }   // (in over its own edge, across, out past the enemy's)
  else if (s < W.L + turn) {
    const a = (s - W.L) / A.r;
    x = -side * half - side * Math.sin(a) * A.r; z = c - side * Math.cos(a) * A.r;
    hx = -side * Math.cos(a); hz = side * Math.sin(a); roll = -A.bank;
  } else if (s < 2 * W.L + turn) { const s2 = s - W.L - turn; x = -side * half + side * s2; z = c + side * A.r; hx = side; hz = 0; }   // (back over, home past its own edge)
  else return null;
  // the wingman: behind and to the outside of the turn
  if (wing) { const bx = -hx, bz = -hz, rx = -hz * side, rz = hx * side; x += bx * A.wing[1] + rx * A.wing[0]; z += bz * A.wing[1] + rz * A.wing[0]; }
  o.x = x; o.z = z; o.y = W.y + wing * 6 + Math.sin(t * 0.3 + team) * 4;
  o.yaw = Math.atan2(-hx, -hz); o.pitch = 0; o.roll = roll;
  o.vx = hx * A.speed; o.vz = hz * A.speed;
  o.over = Math.sign(x) === -side && Math.abs(x) < W.E && Math.abs(z) < W.E;
  return o;
}

// the share of a side's sorties whose wingman the enemy's flak brings down, the flak's side that far ahead on tickets
export function downRate(flakLead) { return AIRWAR.down[0] + AIRWAR.down[1] * Math.max(0, flakLead); }

// team's sortie n, if its wingman is brought down (the client decides whether, at downRate): where and when -> null (it
// would come down where someone could reach it), or { tHit (s on the server's clock), x, y, z (where it's hit), vx, vz,
// tCrash, crash: [x, y, z] (where it hits the ground or the sea), spin (1 or -1) }. ground(x, z): the ground as drawn
export function downing(W, team, n, ground) {
  const A = AIRWAR, u = A.hit[0] + (A.hit[1] - A.hit[0]) * hash(W.seed, n, team * 2 + 7);
  const tHit = n * A.every + team * A.every / 2 + (W.L / 2 + W.E * u) / A.speed;   // (on its way in, over the enemy's half)
  const h = jetAt(W, team, 1, tHit, {});
  if (!h || !h.over) return null;
  const vx = h.vx * 0.8, vz = h.vz * 0.8 + (hash(W.seed, n, team * 2 + 8) - 0.5) * 30;
  let tau = 0, x = h.x, y = h.y, z = h.z, g = 0;
  for (; tau < 40; tau += 0.05) {
    x = h.x + vx * tau; z = h.z + vz * tau; y = h.y - A.sink[0] * tau - A.sink[1] * tau * tau;
    g = Math.max(0, ground(x, z));
    if (y <= g) break;
  }
  if (tau > 0) {   // (the moment it touches, between the last two steps)
    let lo = tau - 0.05, hi = tau;
    for (let k = 0; k < 12; k++) {
      const m = (lo + hi) / 2, my = h.y - A.sink[0] * m - A.sink[1] * m * m;
      if (my <= Math.max(0, ground(h.x + vx * m, h.z + vz * m))) hi = m; else lo = m;
    }
    tau = hi; x = h.x + vx * tau; z = h.z + vz * tau; y = h.y - A.sink[0] * tau - A.sink[1] * tau * tau; g = y;
  }
  if (Math.max(Math.abs(x), Math.abs(z)) < W.hb + A.keep) return null;
  return { tHit, x: h.x, y: h.y, z: h.z, vx, vz, tCrash: tHit + tau, crash: [x, g, z], spin: hash(W.seed, n, team * 2 + 9) < 0.5 ? 1 : -1 };
}

// a downed jet t s into the server's clock (between tHit and tCrash) -> { x, y, z, yaw, pitch (nose down as it falls),
// roll (rolling over and over), vx, vy, vz }
export function fallAt(D, t, o = {}) {
  const A = AIRWAR, tau = Math.max(0, t - D.tHit), vy = -A.sink[0] - 2 * A.sink[1] * tau, hs = Math.hypot(D.vx, D.vz);
  o.x = D.x + D.vx * tau; o.z = D.z + D.vz * tau; o.y = D.y - A.sink[0] * tau - A.sink[1] * tau * tau;
  o.yaw = Math.atan2(-D.vx, -D.vz); o.pitch = Math.atan2(vy, hs); o.roll = D.spin * tau * (1.2 + tau * 0.25);
  o.vx = D.vx; o.vy = vy; o.vz = D.vz;
  return o;
}
