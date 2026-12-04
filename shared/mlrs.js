// Rocket artillery (MLRS): each side's two multiple-rocket launchers dug in past the skirt behind its own HQ, ripple-
// firing salvos into the enemy's rear - one rocket after another off their pods, their smoke trails arcing high over the
// battlefield (glowing streaks at night) and coming down in a string of bursts past the enemy's edge, out of anyone's
// reach. The side ahead on tickets fires more often (main.js goesOn: shared/momentum.js). Scenery only: where the
// launchers stand comes from the map (mlrsSites), when each rocket goes, its flight and where it lands from the server's
// clock and the seed (mlrsSalvo, rocketAt), so every client sees the same salvos. Nothing reaches the fight.

import { drawnGround } from './skirt.js';

// d0 / d1: how far past the skirt's edge the launchers may stand; along: within that of their HQ's z; step: the
// search's grid; gap: m between the two; flat: the most the ground under them may rise and fall; clear: the radius kept
// off the other showpieces; every: a side's salvo slot (s; the other side's halfway between); rockets: a salvo's
// (half off each launcher), ripple: s between one and the next; speed: over the ground (m/s); arc: the apex's height
// over the line between launcher and target, as a share of the range; spread: m round the aim point it lands, along /
// across the line of fire; past: how far past where anyone can go the aim point lies (m past hardBound); elev: the
// pods' elevation (radians)
export const MLRS = { d0: 40, d1: 300, along: 260, step: 20, gap: 14, flat: 3, clear: 30, every: 75, rockets: 12, ripple: 0.45, speed: 95,
  arc: 0.32, spread: [90, 45], past: 120, elev: 0.9 };

function hash(a, b, c, d) { const v = Math.sin(a * 12.9898 + b * 78.233 + c * 37.719 + d * 4.581) * 43758.5453; return v - Math.floor(v); }

// -> [team 0's, team 1's] (null where it has none: the archipelago, or no room), each { team, side, x, z (the middle),
// yaw (mat4.compose's: the pods, local -Z, toward the enemy), units: [{ x, y, z }], mean }.
// clear(x, z, r): whether a footprint of r there keeps off the other showpieces
export function mlrsSites(map, clear = () => true) {
  if (!map.skirt || !map.hqs || map.hqs.length < 2 || map.biome === 'islands') return [null, null];
  const M = MLRS, E = map.half + map.skirt.width, hb = map.hardBound ?? E;
  let mean = 0, n0 = 0;
  for (let u = -E; u < E; u += 10) for (const [x, z] of [[u, -E], [E, u], [-u, E], [-E, -u]]) { mean += map.heightAt(x, z); n0++; }
  mean /= n0;
  const g = (x, z) => drawnGround(map, x, z, mean);
  return [0, 1].map((team) => {
    const hq = map.hqs[team], side = Math.sign(hq.x) || (team ? 1 : -1);
    let best = null;
    for (let d = M.d0; d <= M.d1; d += M.step) for (let dz = -M.along; dz <= M.along; dz += M.step) {
      const x = side * (E + d), z = hq.z + dz;
      if (Math.abs(z) > E + M.d1 || Math.abs(x) - 20 < hb + 20) continue;
      let lo = Infinity, hi = -Infinity;
      for (const u of [-1, -0.5, 0, 0.5, 1]) for (const v of [-1, 0, 1]) { const h = g(x + v * 8, z + u * (M.gap / 2 + 6)); lo = Math.min(lo, h); hi = Math.max(hi, h); }
      if (lo < 0.5 || hi - lo > M.flat || !clear(x, z, M.gap / 2 + 10 + M.clear)) continue;
      const score = -d - Math.abs(dz) * 0.4 - (hi - lo) * 4;
      if (!best || score > best.score) best = { score, x, z };
    }
    if (!best) return null;
    const units = [-1, 1].map((k) => { const z = best.z + k * M.gap / 2; return { x: best.x, y: g(best.x, z), z }; });
    return { team, side, x: best.x, z: best.z, yaw: side > 0 ? Math.PI / 2 : -Math.PI / 2, units, mean, hb };
  });
}

// team's salvo n -> { at: [each rocket's launch time], unit: [which launcher], to: [[x, z] where each lands] } (out:
// reused). Its aim point: past the enemy's edge, along the enemy's side (target: the enemy's site, or a point opposite)
export function mlrsSalvo(S, target, n, seed = 0, out = { at: [], unit: [], to: [] }) {
  const M = MLRS, t0 = n * M.every + S.team * M.every / 2;
  out.at.length = out.unit.length = out.to.length = 0;
  const ax = -S.side * (S.hb + M.past + hash(seed, n, S.team, 9) * 160), az = target.z + (hash(seed, n, S.team, 8) * 2 - 1) * 120;
  for (let k = 0; k < M.rockets; k++) {
    out.at.push(t0 + k * M.ripple); out.unit.push(k % 2);
    const u = (hash(seed, n * 16 + k, S.team, 1) * 2 - 1) * M.spread[0], v = (hash(seed, n * 16 + k, S.team, 2) * 2 - 1) * M.spread[1];
    let x = ax - S.side * u;
    if (Math.abs(x) < S.hb + 40) x = -S.side * (S.hb + 40);   // (never inside where anyone can go)
    out.to.push([x, az + v]);
  }
  return out;
}

// a rocket from (x0, y0, z0) to (x1, y1, z1) `s` s after launch -> null (not yet, or landed: o.landed set), or o: { x,
// y, z, vx, vy, vz, T (its flight time) }: an arc over the line between, its apex `arc` of the range up, at an even
// pace over the ground
export function rocketAt(x0, y0, z0, x1, y1, z1, s, o = {}) {
  const M = MLRS, R = Math.hypot(x1 - x0, z1 - z0), T = R / M.speed, H = R * M.arc;
  o.T = T; o.landed = s >= T;
  if (s < 0 || s >= T) return null;
  const u = s / T;
  o.x = x0 + (x1 - x0) * u; o.z = z0 + (z1 - z0) * u; o.y = y0 + (y1 - y0) * u + 4 * H * u * (1 - u);
  o.vx = (x1 - x0) / T; o.vz = (z1 - z0) / T; o.vy = ((y1 - y0) + 4 * H * (1 - 2 * u)) / T;
  return o;
}
