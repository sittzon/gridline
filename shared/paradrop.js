// The paradrop raid (PARADROP): now and then a side's transport flies high over the battlefield and drops a stick of
// paratroopers behind the enemy's lines - out past the enemy's edge, where nobody in the fight can go - the enemy's flak
// bursting round it as it comes over, the canopies blossoming one after another behind it and drifting down onto the
// horizon. The side ahead on tickets raids more often (main.js goesOn: shared/momentum.js). Scenery only: the plane's
// way, each jumper's fall and where it comes down are worked out from the map, the seed and the server's clock
// (raidAt, jumperAt), so every client sees the same raid; the flak is the client's own. Nothing reaches the fight.

import { drawnGround } from './skirt.js';

// every: a side's raid slot (s; the other side's halfway between); speed: the plane's (m/s); X: how far out from the
// middle it sets out and is gone (past any camera's far plane); lane: how far from the middle along z its line may lie
// (from the seed and the raid's number); up: over the airship's height (the air war's fighters fly higher still);
// clear: the least over the ground anywhere on its way; n: jumpers in a stick, gap: s from one leaving the ramp to the
// next; past: how far past where anyone can go the first leaves (m, past hardBound); fall: s in free fall before the
// canopy opens; carry: s over which a jumper loses the plane's speed; sink / drift: m/s under the canopy (down, and with
// the wind: its way from the seed); stay: s a jumper is still drawn after landing (gathering in the canopy); keep: how far past
// where anyone can go a jumper must land (else the lane is no good)
export const PARADROP = { every: 160, speed: 55, X: 2200, lane: 220, up: 60, clear: 150, n: 10, gap: 0.55, past: 30, fall: 3,
  carry: 1.6, sink: 5.5, drift: 2.4, stay: 25, keep: 40 };

function hash(a, b, c) { const v = Math.sin(a * 12.9898 + b * 78.233 + c * 37.719) * 43758.5453; return v - Math.floor(v); }

// -> null (no room: the archipelago, whose sea would take them), or { sides, E, hb, y, seed, mean, wx, wz, map }
export function paradropField(map, airshipY = 240) {
  if (!map.hqs || map.hqs.length < 2 || !map.skirt || map.biome === 'islands') return null;
  const E = map.half + map.skirt.width, seed = map.seed ?? 0;
  let mean = 0, n0 = 0;
  for (let u = -E; u < E; u += 10) for (const [x, z] of [[u, -E], [E, u], [-u, E], [-E, -u]]) { mean += map.heightAt(x, z); n0++; }
  const a = hash(seed, 9, 9) * Math.PI * 2;
  return { sides: map.hqs.map((h) => Math.sign(h.x) || 1), E, hb: map.hardBound ?? E, y: airshipY + PARADROP.up, seed, mean: mean / n0,
    wx: Math.cos(a) * PARADROP.drift, wz: Math.sin(a) * PARADROP.drift, map, raids: new Map() };
}

// team's raid n -> { team, n, t0 (s: it sets out), dir (+1 / -1: the way it flies along x), z (its line), y (its
// height), exit: [each jumper's time leaving the ramp, s after t0], land: [[x, y, z, s] each: where it lands and when, s after t0], end (s after t0: the last gathered in) }, or null where its lane
// would land anyone short of `keep`. Worked out once a raid and kept (F.raids)
export function raid(F, team, n) {
  const key = team * 1e6 + n;
  if (F.raids.has(key)) return F.raids.get(key);
  const P = PARADROP, map = F.map, dir = -F.sides[team], g = (x, z) => Math.max(0, drawnGround(map, x, z, F.mean));
  const z = (hash(F.seed, n * 2 + team, 1) * 2 - 1) * P.lane;
  let top = 0;
  for (let x = -P.X; x <= P.X; x += 25) top = Math.max(top, g(x, z));
  const y = Math.max(F.y, top + P.clear), t0 = n * P.every + team * P.every / 2;
  // the first leaves `past` m past where anyone can go over the enemy's side; the plane's x at s after t0: x0 + dir * speed * s
  const x0 = -dir * P.X, xs = dir * (F.hb + P.past), s0 = (xs - x0) / (dir * P.speed);
  const R = { team, n, t0, dir, z, y, x0, exit: [], land: [] };
  for (let k = 0; k < P.n; k++) {
    const te = s0 + k * P.gap;
    R.exit.push(te);
    // its fall: stepped until it meets the ground (as drawn) - where and when it lands
    const o = jumper(F, R, k, 0, {});
    let t = P.fall;
    for (; t < 400; t += 0.5) { jumper(F, R, k, t, o); if (o.y <= g(o.x, o.z)) break; }
    jumper(F, R, k, t, o);
    if (Math.abs(o.x) < F.hb + P.keep) { F.raids.set(key, null); return null; }
    R.land.push([o.x, g(o.x, o.z), o.z, te + t]);
  }
  R.end = Math.max(...R.land.map((l) => l[3])) + P.stay;
  F.raids.set(key, R);
  if (F.raids.size > 16) F.raids.delete(F.raids.keys().next().value);
  return R;
}

// jumper k of a raid `t` s after it left the ramp -> o: { x, y, z, open (s since its canopy opened; < 0 in free fall) }
// (the ground not counted: raid works out where it meets it)
function jumper(F, R, k, t, o) {
  const P = PARADROP, te = R.exit[k], v = P.speed * R.dir;
  const px = R.x0 + v * te, c = P.carry * (1 - Math.exp(-t / P.carry));   // (thrown off the ramp at the plane's speed, losing it)
  o.x = px + v * c; o.z = R.z + k * 0.6;
  if (t < P.fall) { o.y = R.y - 2 - 4.9 * t * t; o.open = t - P.fall; return o; }
  const u = t - P.fall;
  o.y = R.y - 2 - 4.9 * P.fall * P.fall - P.sink * u;
  o.x += Math.abs(F.wx) * R.dir * u; o.z += F.wz * u; o.open = u;   // (the wind's way out from the map: they never drift back over it)
  return o;
}

// the raid's plane `s` s after it set out -> o: { x, y, z, yaw (mat4.compose's: its nose, local -Z, the way it flies),
// ramp (0..1 open), vx, gone (past its X) }
export function planeAt(R, s, o = {}) {
  const P = PARADROP;
  o.x = R.x0 + R.dir * P.speed * s; o.y = R.y; o.z = R.z; o.yaw = R.dir > 0 ? -Math.PI / 2 : Math.PI / 2; o.vx = R.dir * P.speed;
  const a = R.exit[0], b = R.exit[R.exit.length - 1];
  o.ramp = Math.max(0, Math.min(1, Math.min((s - a + 5) / 3, (b + 4 - s) / 3)));
  o.gone = s < 0 || Math.abs(o.x) > P.X;
  return o;
}

// jumper k of a raid at s after it set out -> null (not out yet, or gathered in and gone), or { x, y, z, open (s since
// its canopy opened; < 0 falling free), down (s since it landed; < 0 still in the air) }
export function jumperAt(F, R, k, s, o = {}) {
  const te = R.exit[k], L = R.land[k];
  if (s < te || s > L[3] + PARADROP.stay) return null;
  const t = s - te;
  if (s >= L[3]) { o.x = L[0]; o.y = L[1]; o.z = L[2]; o.down = s - L[3]; o.open = 99; return o; }
  jumper(F, R, k, t, o); o.down = -1;
  return o;
}
