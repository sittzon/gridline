// The bomber raids (BOMBERS): now and then a side's heavy bombers - two vics of three, high over everything else in the
// sky - cross the battlefield toward the enemy and lay a carpet of bombs across the enemy's rear, out past where anyone
// in the fight can go: the bombs falling away from the bays over the enemy's half, arcing down ahead of the planes and
// walking across the ground in a line of bursts; the enemy's flak bursting round the formation as it comes over. The side
// ahead on tickets raids more often (main.js goesOn: shared/momentum.js). Scenery only: the planes' way, each bomb's fall
// and where it lands are worked out from the map, the seed and the server's clock (bomberRaid, bomberAt, bombAt), so
// every client sees the same raid; the flak is the client's own. Nothing reaches the fight. Never on a hospital.

import { drawnGround } from './skirt.js';

// every: a side's raid slot (s; the other side's halfway between); speed: the planes' (m/s); X: how far out from the
// middle they set out and are gone (past any camera's far plane); lane: how far from the middle along z the formation's
// line may lie (from the seed and the raid's number; tries others if a hospital is under it); up: over the airship's
// height (over the air war's fighters too); clear: the least over the ground anywhere on its way; bombs: a plane's
// stick, gap: s between one leaving the bay and the next; past: how far past where anyone can go the first lands (m,
// past hardBound); shift: m each plane's stick lands off its leader's along the line (from the seed); keep: the least
// past hardBound any bomb may land; g: gravity; vic: each plane's place in the formation [across (+: to the right of
// the way it flies), up, back] (m)
export const BOMBERS = { every: 200, speed: 75, X: 2600, lane: 200, up: 200, clear: 220, bombs: 6, gap: 0.42, past: 70, shift: 40, keep: 40,
  g: 9.8, vic: [[0, 0, 0], [-30, -6, 34], [30, -6, 34], [0, 10, 130], [-30, 4, 164], [30, 4, 164]] };

function hash(a, b, c) { const v = Math.sin(a * 12.9898 + b * 78.233 + c * 37.719) * 43758.5453; return v - Math.floor(v); }

// -> null (no hqs / skirt), or the field the raids are worked out on. avoid(x, z): whether a bomb landing there would
// hit something it mustn't (the hospitals)
export function bomberField(map, airshipY = 240, avoid = () => false) {
  if (!map.hqs || map.hqs.length < 2 || !map.skirt) return null;
  const E = map.half + map.skirt.width;
  let mean = 0, n0 = 0;
  for (let u = -E; u < E; u += 10) for (const [x, z] of [[u, -E], [E, u], [-u, E], [-E, -u]]) { mean += map.heightAt(x, z); n0++; }
  return { sides: map.hqs.map((h) => Math.sign(h.x) || 1), E, hb: map.hardBound ?? E, y: airshipY + BOMBERS.up, seed: map.seed ?? 0, mean: mean / n0,
    map, avoid, raids: new Map() };
}

// when a side's raid n sets out (s on the server's clock)
export function raidStart(team, n) { return n * BOMBERS.every + team * BOMBERS.every / 2; }

// team's raid n -> { team, n, t0, dir (+1 / -1: the way it flies along x), z (the formation's line), y (the leader's
// height), x0, rel: [[each plane's bombs' release, s after t0]], hits: [[x, y, z, s (after t0), sea]] every bomb where
// and when it lands, end (s after t0: the last plane past X) }, or null (no lane keeps off the hospitals). Worked out
// once and kept (F.raids)
export function bomberRaid(F, team, n) {
  const key = team * 1e6 + n;
  if (F.raids.has(key)) return F.raids.get(key);
  const B = BOMBERS, map = F.map, dir = -F.sides[team], seed = F.seed;
  const ground = (x, z) => drawnGround(map, x, z, F.mean);
  let R = null;
  for (let tr = 0; tr < 6 && !R; tr++) {
    const z = (hash(seed, n * 2 + team, 11 + tr) * 2 - 1) * B.lane;
    let top = 0;
    for (let x = -B.X; x <= B.X; x += 25) top = Math.max(top, ground(x, z));
    const y = Math.max(F.y, top + B.clear), t0 = raidStart(team, n), x0 = -dir * B.X;
    const T = { team, n, t0, dir, z, y, x0, rel: [], hits: [] };
    let ok = true;
    for (let k = 0; k < B.vic.length && ok; k++) {
      const [a, h, b] = B.vic[k], py = y + h, pz = z - dir * a;   // (its right, flying along +x, is -z)
      // where its first bomb should land; its release from the fall that takes (the ground there, as drawn)
      const land = dir * (F.hb + B.past + hash(seed, n * 8 + k, 21 + team) * B.shift);
      const gy = Math.max(0, ground(land, pz)), fall = Math.sqrt(2 * (py - gy) / B.g);
      const xr = land - dir * B.speed * fall, sr = ((xr - x0) * dir + b) / B.speed;   // (its x at s: x0 + dir * (speed * s - b))
      const rel = [];
      for (let j = 0; j < B.bombs; j++) {
        const s = sr + j * B.gap, bx0 = x0 + dir * (B.speed * s - b);
        // its fall to the ground where it comes down (as drawn: the sea at 0), worked out again from there till it holds
        let gg = gy, tt = 0, x = 0;
        for (let it = 0; it < 6; it++) { tt = Math.sqrt(2 * Math.max(1, py - 1.5 - gg) / B.g); x = bx0 + dir * B.speed * tt; gg = Math.max(0, ground(x, pz)); }
        tt = Math.sqrt(2 * Math.max(1, py - 1.5 - gg) / B.g);
        if (Math.abs(x) < F.hb + B.keep || F.avoid(x, pz)) { ok = false; break; }
        rel.push(s);
        T.hits.push([x, gg, pz, s + tt, ground(x, pz) < 0, k, j]);
      }
      T.rel.push(rel);
    }
    if (ok) { T.hits.sort((p, q) => p[3] - q[3]); T.end = (2 * B.X + B.vic[B.vic.length - 1][2]) / B.speed; R = T; }
  }
  F.raids.set(key, R);
  if (F.raids.size > 16) F.raids.delete(F.raids.keys().next().value);
  return R;
}

// plane k of a raid `s` s after it set out -> o: { x, y, z, yaw (mat4.compose's: its nose, local -Z, the way it
// flies), vx, gone (not out yet, or past X) }
export function bomberAt(R, k, s, o = {}) {
  const B = BOMBERS, [a, h, b] = B.vic[k];
  const d = B.speed * s - b;
  o.x = R.x0 + R.dir * d; o.y = R.y + h + Math.sin(s * 0.4 + k * 1.7) * 1.2; o.z = R.z - R.dir * a;
  o.yaw = R.dir > 0 ? -Math.PI / 2 : Math.PI / 2; o.vx = R.dir * B.speed;
  o.gone = d < 0 || d > 2 * B.X;
  return o;
}

// bomb j of plane k `s` s after the raid set out -> null (still in the bay, or landed), or o: { x, y, z, vx, vy }
export function bombAt(R, k, j, s, o = {}) {
  const B = BOMBERS, sr = R.rel[k]?.[j];
  if (sr === undefined || s < sr) return null;
  const hit = R.hits.find((h) => h[5] === k && h[6] === j);
  if (!hit || s >= hit[3]) return null;
  const [a, h, b] = B.vic[k], tau = s - sr;
  o.x = R.x0 + R.dir * (B.speed * sr - b) + R.dir * B.speed * tau; o.y = R.y + h - 1.5 - 0.5 * B.g * tau * tau; o.z = R.z - R.dir * a;
  o.vx = R.dir * B.speed; o.vy = -B.g * tau;
  return o;
}
