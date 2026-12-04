// The artillery duel (ARTY): each side's battery of howitzers dug in past the skirt behind its own HQ, out of anyone's
// reach, firing salvos at the other's - counter-battery fire, the shells falling round the enemy's guns, past the
// skirt beyond the other HQ: muzzle flashes and smoke on one horizon, bursts and dust on the other, the booms arriving as
// late as sound takes. Nothing reaches the fight. Scenery only: where they stand comes from the map (artillerySites),
// when each gun fires and where each shell lands from the server's clock and the seed (salvo), so every client sees the
// same; nothing collides with it, the server never thinks about it.

import { drawnGround } from './skirt.js';

// d0 / d1: how far past the skirt's edge a battery may stand; along: within that of its HQ's z; step: the search's
// grid; guns, gap: how many and how far apart (m, in a line across the line of fire); flat: the most its ground may
// rise and fall; clear: how far from the other showpieces (the main.js callback's radius); every: a salvo's interval (s;
// the other side's halfway between), ripple: between one gun's shot and the next, flight: a shell's time in the air;
// spread: how far round the enemy battery its shells fall (m)
export const ARTY = { d0: 40, d1: 320, along: 260, step: 20, guns: 4, gap: 16, flat: 5, clear: 40, every: 36, ripple: 0.8, flight: 12, spread: 150, elev: 0.55 };

// -> [site of team 0, site of team 1] (null where it has none: the archipelago, whose sides fire from the sea, or no
// room), each { team, x, y, z (its middle), yaw (mat4.compose's: its guns' muzzles, local -Z, toward the enemy), guns:
// [{ x, y, z }] }. clear(x, z, r): whether a footprint of r there keeps off the other showpieces
export function artillerySites(map, clear = () => true) {
  if (!map.skirt || !map.hqs || map.hqs.length < 2 || map.biome === 'islands') return [null, null];
  const A = ARTY, E = map.half + map.skirt.width, hb = map.hardBound ?? E;
  let mean = 0, n0 = 0;
  for (let u = -E; u < E; u += 10) for (const [x, z] of [[u, -E], [E, u], [-u, E], [-E, -u]]) { mean += map.heightAt(x, z); n0++; }
  mean /= n0;
  const g = (x, z) => drawnGround(map, x, z, mean);
  const half = (A.guns - 1) * A.gap / 2 + 12;
  return [0, 1].map((team) => {
    const hq = map.hqs[team], side = Math.sign(hq.x) || (team ? 1 : -1);
    let best = null;
    for (let d = A.d0; d <= A.d1; d += A.step) for (let dz = -A.along; dz <= A.along; dz += A.step) {
      const x = side * (E + d), z = hq.z + dz;
      if (Math.abs(z) > E + A.d1) continue;
      if (Math.max(Math.abs(x), Math.abs(z)) - half < hb + 20) continue;   // (out of anyone's reach)
      let lo = Infinity, hi = -Infinity;
      for (const u of [-1, -0.5, 0, 0.5, 1]) for (const v of [-1, 0, 1]) { const h = g(x + v * 14, z + u * half); lo = Math.min(lo, h); hi = Math.max(hi, h); }
      if (lo < 0.5 || hi - lo > A.flat) continue;   // (dry, level ground)
      if (!clear(x, z, half + A.clear)) continue;
      const score = -d - Math.abs(dz) * 0.5 - (hi - lo) * 4;   // (near its HQ, level)
      if (!best || score > best.score) best = { score, x, z, y: lo };
    }
    if (!best) return null;
    const { x, z } = best, guns = [];
    for (let k = 0; k < A.guns; k++) { const gz = z + (k - (A.guns - 1) / 2) * A.gap; guns.push({ x, y: g(x, gz), z: gz }); }
    return { team, x, z, y: best.y, side, yaw: side > 0 ? Math.PI / 2 : -Math.PI / 2, guns, mean };   // (mean: for drawnGround where its shells land)
  });
}

// a hash of (seed, salvo, gun, k) -> 0..1: where a shell falls, the same on every client
function hash(a, b, c, d) { const v = Math.sin(a * 12.9898 + b * 78.233 + c * 37.719 + d * 4.581) * 43758.5453; return v - Math.floor(v); }

// team's salvo n: when its guns fire (s on the server's clock) and where each shell lands round the target (the enemy's
// battery: { x, z, keep } - keep: the least |x| a shell lands at, past where anyone can go), -> { at: [fire time of each gun], land: [[x, z] each], t: [land time each] }
export function salvo(team, n, target, seed = 0, out = { at: [], land: [], t: [] }) {
  const A = ARTY, t0 = n * A.every + team * A.every / 2;
  out.at.length = out.land.length = out.t.length = 0;
  for (let k = 0; k < A.guns; k++) {
    const at = t0 + k * A.ripple, a = hash(seed, n * 2 + team, k, 1) * Math.PI * 2, r = Math.sqrt(hash(seed, n * 2 + team, k, 2)) * A.spread;
    out.at.push(at); out.t.push(at + A.flight);
    let lx = target.x + Math.cos(a) * r;
    if (target.keep && Math.abs(lx) < target.keep) lx = Math.sign(target.x) * target.keep;   // (never inside where anyone can go: nothing there may look like a hit in play)
    out.land.push([lx, target.z + Math.sin(a) * r]);
  }
  return out;
}
