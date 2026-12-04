// The supply column (SUPPLY): each side's trucks coming up from its rear - out of the haze far behind its HQ, across
// country in a line, raising dust - to a supply dump just past the combat area behind the HQ (stacked crates, fuel
// drums, a camouflage net), stopping there in a row to unload, then swinging round the dump and heading back out the
// way they came. The living counterpart of the destroyed convoy. Scenery only: where the dump and the route lie come from
// the map (supplySites), where each truck is from the server's clock (truckAt), so every client sees the same column;
// the enemy's shells that now and then fall round it are the client's own. Nothing reaches the fight.

import { drawnGround } from './skirt.js';

// near: how far past the square's edge the dump stands (m: its turning loop reaches ~23 m nearer, still past where the
// guard's 10 s reach on foot); along: within that
// of its HQ's z; step: the search's grid; slope: the steepest rise over run along the route; clear: the radius kept off
// the other showpieces along it (a truck's: the batteries, launchers and hospital behind the HQ leave lanes between them); X: how far out from the middle a column sets out (past any camera's far plane); trucks, gap: a
// column's, m apart; vNear / vFar: its pace near the dump (within `slow` m) and far out in the haze; unload: s stopped
// at the dump; R: the turning loop's radius; every: a side's slot (s; the other side's halfway between); go: the share
// of slots a column comes up (a column takes ~4.5 min: it must be gone before the next sets out)
export const SUPPLY = { near: 90, along: 160, step: 10, slope: 0.22, clear: 12, X: 1800, trucks: 5, gap: 24, vNear: 7, vFar: 22, slow: 350, ease: 200,
  unload: 35, R: 9, every: 300, go: 0.8 };

function ease(x) { return x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x); }

// -> [team 0's, team 1's] (null where it has none: the archipelago, or no way in), each { team, side, dump: { x, y, z },
// pts: [[x, z, s] ...] (its way in, from far out to the dump, s the metres along it, then round the loop and back out),
// S1 (s at the dump), L (the whole way's length), tab (s from the start at every 2 m: the leader's time), mean }
// clear(x, z, r): whether a point keeps off the other showpieces
export function supplySites(map, clear = () => true) {
  if (!map.skirt || !map.hqs || map.hqs.length < 2 || map.biome === 'islands') return [null, null];
  const U = SUPPLY, half = map.half, E = half + map.skirt.width;
  let mean = 0, n0 = 0;
  for (let u = -E; u < E; u += 10) for (const [x, z] of [[u, -E], [E, u], [-u, E], [-E, -u]]) { mean += map.heightAt(x, z); n0++; }
  mean /= n0;
  const g = (x, z) => drawnGround(map, x, z, mean);
  return [0, 1].map((team) => {
    const hq = map.hqs[team], side = Math.sign(hq.x) || (team ? 1 : -1);
    // the dump's z (nearest its HQ's first) and the way's angle off straight out (straight first, then more and more
    // aslant: the batteries, launchers, hospital and the rear's own showpieces fill much of what's straight behind)
    for (const th of [0, 0.35, -0.35, 0.7, -0.7, 1.05, -1.05]) for (let dz = 0; dz <= U.along; dz += U.step) for (const sz of dz ? [1, -1] : [1]) {
      const z = hq.z + sz * dz, x0 = side * (half + U.near), dx = side * Math.cos(th), dzz = Math.sin(th);   // (dx, dzz: the way out)
      if (Math.abs(z) > half - 30) continue;
      // the way out: dry, never too steep, clear of the other showpieces (to 900 m out: past that it's deep in the haze)
      let ok = true, prev = g(x0, z);
      if (prev < 0.5 || !clear(x0, z, 24)) continue;
      const len = U.X - half - U.near;
      for (let s = 10; s <= len && ok; s += 10) {
        const x = x0 + dx * s, zz = z + dzz * s, y = g(x, zz);
        if (s < 900 && (y < 0.3 || Math.abs(y - prev) / 10 > U.slope || !clear(x, zz, U.clear))) ok = false;
        if (s < 200 && Math.max(Math.abs(x), Math.abs(zz)) < half + U.near - 5) ok = false;   // (never back in toward the map)
        prev = y;
      }
      // the dump's own ground: the loop's room ahead of it (toward the map) and to its side, dry and level enough
      for (const [a, b] of [[0, 2 * U.R], [U.R, U.R], [-U.R, U.R], [0, 0]]) { const y = g(x0 - dx * U.R + dx * a - dzz * b * 0, z + b * (dx > 0 ? 1 : 1)); if (y < 0.4 || Math.abs(y - g(x0, z)) > 3) ok = false; }
      if (!ok) continue;
      // the way: in from X to the dump, a balloon loop round past it, back out along the way in
      const pts = [];
      for (let s = len; s > 0; s -= 10) pts.push([x0 + dx * s, z + dzz * s]);
      pts.push([x0, z]);
      // the loop: right a little, round left, right a little back onto the line, heading out (a balloon turn)
      const R = U.R, al = 0.9;
      let px = x0, pz = z, hd = Math.atan2(-dzz, -dx);   // (hd: the heading's angle in x-z, atan2(dz, dx); in: toward the map)
      const arc = (turn, ang) => {   // (turn: the sign the heading's angle changes by)
        const n = Math.max(2, Math.round(ang * R / 3));
        for (let i = 1; i <= n; i++) { const d = ang / n; const ch = 2 * R * Math.sin(d / 2), mid = hd + turn * d / 2; px += Math.cos(mid) * ch; pz += Math.sin(mid) * ch; hd += turn * d; pts.push([px, pz]); }
      };
      arc(-1, al); arc(1, Math.PI + 2 * al); arc(-1, al);
      pts.push([x0, z]);
      for (let s = 10; s <= len; s += 10) pts.push([x0 + dx * s, z + dzz * s]);
      // metres along, and the leader's time table (s from the start at every 2 m along)
      let cum = 0;
      pts[0].push(0);
      for (let i = 1; i < pts.length; i++) { cum += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); pts[i].push(cum); }
      const S1 = pts.find((p, i) => i > 0 && p[0] === x0 && p[1] === z)[2], L = cum;
      const tab = new Float32Array(Math.ceil(L / 2) + 2);
      for (let i = 1; i < tab.length; i++) { const s = (i - 0.5) * 2, d = Math.abs(s - S1); tab[i] = tab[i - 1] + 2 / speed(d, s - S1); }
      return { team, side, dump: { x: x0, y: g(x0, z), z }, pts, S1, L, tab, mean, map };
    }
    return null;
  });
}

// the leader's pace d m from the dump along the way (ahead < 0: coming in, slowing to a stop at it)
function speed(d, ahead) {
  const U = SUPPLY, k = ease((d - U.slow) / U.ease), v = U.vNear + (U.vFar - U.vNear) * k;
  return ahead < 0 ? v * Math.min(1, 0.15 + d / 25) : v * Math.min(1, 0.25 + d / 15);
}
function timeAt(S, s) { const f = Math.max(0, Math.min(S.tab.length - 1.001, s / 2)), i = Math.floor(f); return S.tab[i] + (S.tab[i + 1] - S.tab[i]) * (f - i); }
function sAt(S, t) {
  let lo = 0, hi = S.tab.length - 1;
  if (t >= S.tab[hi]) return hi * 2;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (S.tab[m] <= t) lo = m; else hi = m; }
  return (lo + (t - S.tab[lo]) / (S.tab[hi] - S.tab[lo])) * 2;
}

// when column n of a side sets out (s on the server's clock); how long a column takes, set out to its last truck gone
export function columnStart(team, n) { return n * SUPPLY.every + team * SUPPLY.every / 2; }
export function columnTime(S) { return timeAt(S, S.S1) + SUPPLY.unload + (timeAt(S, S.L) - timeAt(S, S.S1)) + (SUPPLY.trucks - 1) * SUPPLY.gap / SUPPLY.vFar + 5; }

// the leader's s (m along the way) `tau` s after the column set out: in, stopped at the dump `unload` s, then on round
// the loop and out
export function leaderAt(S, tau) {
  const tin = timeAt(S, S.S1);
  if (tau <= tin) return sAt(S, tau);
  if (tau <= tin + SUPPLY.unload) return S.S1;
  return sAt(S, tau - SUPPLY.unload);
}

// a point s m along the way -> o: { x, z, yaw (mat4.compose's: its nose, local -Z, the way it drives) }
export function wayAt(S, s, o = {}) {
  const P = S.pts;
  let lo = 0, hi = P.length - 1;
  s = Math.max(0, Math.min(S.L, s));
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (P[m][2] <= s) lo = m; else hi = m; }
  const a = P[lo], b = P[hi], k = (s - a[2]) / Math.max(1e-6, b[2] - a[2]);
  o.x = a[0] + (b[0] - a[0]) * k; o.z = a[1] + (b[1] - a[1]) * k; o.yaw = Math.atan2(-(b[0] - a[0]), -(b[1] - a[1]));
  return o;
}

// truck k of a column `tau` s after it set out -> null (not on the way yet, or gone), or { x, z, yaw, s, v (its pace,
// m/s; 0 stopped), stage ('in', 'dump', 'out') }: each `gap` m behind the one ahead along the way
export function truckAt(S, k, tau, o = {}) {
  const U = SUPPLY, s = leaderAt(S, tau) - k * U.gap;
  if (s < 0 || s >= S.L || tau < 0) return null;
  wayAt(S, s, o);
  const s2 = leaderAt(S, tau + 0.25) - k * U.gap;
  o.s = s; o.v = (s2 - s) / 0.25; o.stage = o.v < 0.05 ? 'dump' : s > S.S1 ? 'out' : 'in';
  return o;
}
