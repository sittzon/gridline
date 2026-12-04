// The air war (AIRWAR): each side's fighters flying sorties over the battle - a pair coming in from beyond their own
// edge, sweeping high across the battlefield, turning beyond the enemy's edge and coming back over, then gone a while -
// the enemy's flak bursting round them while they're over its half. Nothing they do reaches the fight. Scenery only:
// where each jet is comes from the map and the server's clock (jetAt), so every client sees the same sorties; the flak
// is the client's own (main.js drawAirWar).

// out: how far past the skirt's edge a sortie starts, turns and ends; r: its turn's radius beyond the enemy's edge (its
// two legs cross the battlefield that far either side of the sortie's line); speed (m/s); every: a side's sorties'
// interval (s; the other side's halfway between); lane: how far from the middle the sortie's line may be (m, from its
// number and the seed); up: over the airship's height (they fly higher);
// wing: the wingman's place, behind and to the side (m); bank: the turn's (radians)
export const AIRWAR = { out: 500, r: 150, speed: 140, every: 110, lane: 60, up: 120, wing: [28, 45], bank: 1.05,
  colors: [[0.36, 0.42, 0.5], [0.52, 0.47, 0.36]] };

function hash(a, b, c) { const v = Math.sin(a * 12.9898 + b * 78.233 + c * 37.719) * 43758.5453; return v - Math.floor(v); }

// -> null (no HQs), or { E (the skirt's edge), y (their height), dur (s: a sortie, first leg to last), sides: [team 0's
// x side, team 1's] }
export function airWar(map, airshipY = 240) {
  if (!map.hqs || map.hqs.length < 2 || !map.skirt) return null;
  const A = AIRWAR, E = map.half + map.skirt.width, L = 2 * (E + A.out);
  const dur = (2 * L + Math.PI * A.r) / A.speed;   // (s: a sortie)
  return { E, y: airshipY + A.up, dur, L, sides: map.hqs.map((h) => Math.sign(h.x) || 1), seed: map.seed ?? 0 };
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
