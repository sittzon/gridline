// The naval duel (WARSHIPS): the archipelago's sides fire from the sea - each side's pair of destroyers steaming round a
// patrol line offshore behind its own HQ, out of anyone's reach, trading salvos with the other's: the flash and smoke of
// their guns on one horizon, white columns of water bursting up round the enemy's ships on the other, the booms arriving
// as late as sound takes. Nothing reaches the fight and no shell ever hits. Scenery only: where each ship is comes from
// the map and the server's clock (warshipCourses, shipAt), when each gun fires and where each shell falls from the clock
// and the seed (navalSalvo), so every client sees the same; nothing collides with it.

import { drawnGround } from './skirt.js';
import { carrierCourses } from './carrier.js';
import { portSite } from './port.js';
import { oilrigSite } from './oilrig.js';

// out: how far past the skirt's edge the patrol's middle may lie (m), along: how far from its HQ's z, step: the search's
// grid; a / b: the patrol's half length along x and its turns' radius (an oval, its straights along x: in toward the map and out); deep: the most
// its water may rise to (m: the sea floor under every bit of it); keep: how far from the carriers' lines, the port and
// the oil rig; speed (m/s); ships: a side's; every: a side's salvo interval (s; the other side's halfway between),
// ripple: from one gun's shot to the next, guns: shots a salvo (its ship's two turrets in turn), flight: a shell's time
// in the air, spread: how far round the target ship its shells fall, near: the least (always a miss); elev: the guns'
export const WARSHIPS = { out: [300, 900], along: 260, step: 25, a: 160, b: 70, deep: -6, keep: 90, speed: 6, ships: 2,
  every: 42, ripple: 1.1, guns: 4, flight: 16, spread: 90, near: 28, elev: 0.16 };

function hash(a, b, c, d) { const v = Math.sin(a * 12.9898 + b * 78.233 + c * 37.719 + d * 4.581) * 43758.5453; return v - Math.floor(v); }

// -> null (not the archipelago, or no room), or [team 0's patrol, team 1's], each { team, side, x, z (its middle), P
// (its length round, m), dir (1 or -1: which way round) }
export function warshipCourses(map) {
  if (map.biome !== 'islands' || !map.skirt || !map.hqs || map.hqs.length < 2) return null;
  const W = WARSHIPS, E = map.half + map.skirt.width, hb = map.hardBound ?? E;
  let mean = 0, n0 = 0;
  for (let u = -E; u < E; u += 10) for (const [x, z] of [[u, -E], [E, u], [-u, E], [-E, -u]]) { mean += map.heightAt(x, z); n0++; }
  mean /= n0;
  const g = (x, z) => drawnGround(map, x, z, mean);
  const lanes = carrierCourses(map).map((C) => Math.abs(C.D)), port = portSite(map), rig = oilrigSite(map);
  const P = 4 * W.a + 2 * Math.PI * W.b;
  let pin = Infinity, pout = -Infinity;   // (the port's reach out from the map: its moored ship to the back of its yard)
  if (port) { pin = Math.abs(port.shipX) - 20; pout = pin; for (const q of port.stacks) pout = Math.max(pout, Math.abs(q.x) + 20); }
  const clear = (x, z) => {
    if (g(x, z) > W.deep) return false;
    if (lanes.some((D) => Math.abs(z) > D - W.keep)) return false;   // (between the carriers' lanes, clear of them)
    if (port && Math.sign(x) === port.side && Math.abs(x) > pin - W.keep && Math.abs(x) < pout + W.keep * 0.6 && Math.abs(z) < 240 + W.keep) return false;
    if (rig && Math.hypot(x - rig.x, z - rig.z) < 60 + W.keep) return false;
    return true;
  };
  return [0, 1].map((team) => {
    const hq = map.hqs[team], side = Math.sign(hq.x) || (team ? 1 : -1);
    let best = null;
    for (let d = W.out[0]; d <= W.out[1] && !best; d += W.step) for (let dz = -W.along; dz <= W.along; dz += W.step) {
      const x = side * (E + d), z = hq.z + dz;
      if (Math.abs(x) - W.a - W.b < hb + 60) continue;   // (out of anyone's reach)
      let ok = true;
      for (let s = 0; s < P && ok; s += 20) { const o = ovalAt(x, z, s); ok = clear(o.x, o.z); }
      if (!ok) continue;
      const score = -Math.abs(dz);
      if (!best || score > best.score) best = { score, x, z };   // (the nearest line out from its HQ that's clear, near its HQ's z)
    }
    if (!best) return null;
    return { team, side, x: best.x, z: best.z, P, dir: hash(map.seed ?? 0, team, 3, 3) < 0.5 ? 1 : -1, mean };
  });
}

// a point s m round the oval about (cx, cz) -> { x, z, hx, hz (the way along it), turn (1 in a turn) }: its straights
// along x (in toward the map and out again), its turns at either end
const ov = {};
function ovalAt(cx, cz, s, o = ov) {
  const { a, b } = WARSHIPS, L = 2 * a, T = Math.PI * b;
  let u, v, hu, hv, turn = 0;   // (u along x, v across it)
  if (s < L) { v = b; u = -a + s; hu = 1; hv = 0; }
  else if (s < L + T) { const w = (s - L) / b; v = Math.cos(w) * b; u = a + Math.sin(w) * b; hu = Math.cos(w); hv = -Math.sin(w); turn = 1; }
  else if (s < 2 * L + T) { v = -b; u = a - (s - L - T); hu = -1; hv = 0; }
  else { const w = (s - 2 * L - T) / b + Math.PI; v = Math.cos(w) * b; u = -a + Math.sin(w) * b; hu = Math.cos(w); hv = -Math.sin(w); turn = 1; }
  o.x = cx + u; o.z = cz + v; o.hx = hu; o.hz = hv; o.turn = turn;
  return o;
}

// ship i of a patrol t s into the server's clock -> { x, z, yaw (mat4.compose's: its bow, local -Z, the way it steams),
// roll (heeling into its turns), vx, vz }; the ships evenly spaced round the oval
export function shipAt(C, i, t, o = {}) {
  const W = WARSHIPS;
  let s = (t * W.speed + i * C.P / W.ships) % C.P;
  if (s < 0) s += C.P;
  if (C.dir < 0) s = C.P - s;
  const q = ovalAt(C.x, C.z, s);
  const hx = q.hx * C.dir, hz = q.hz * C.dir;
  o.x = q.x; o.z = q.z; o.yaw = Math.atan2(-hx, -hz); o.roll = q.turn * 0.06 * C.dir; o.vx = hx * W.speed; o.vz = hz * W.speed;
  return o;
}

// team's salvo n -> { ship (which of its ships fires), target (which of the enemy's), at: [each shot's time], t: [each
// shell's landing time], off: [[dx, dz] from the target ship where each falls] }: four shots, its two turrets in turn
export function navalSalvo(team, n, seed = 0, out = { at: [], t: [], off: [] }) {
  const W = WARSHIPS, t0 = n * W.every + team * W.every / 2;
  out.ship = ((n % W.ships) + W.ships) % W.ships; out.target = Math.floor(hash(seed, n, team, 7) * W.ships);
  out.at.length = out.t.length = out.off.length = 0;
  for (let k = 0; k < W.guns; k++) {
    const at = t0 + k * W.ripple, a = hash(seed, n * 2 + team, k, 1) * Math.PI * 2, r = W.near + Math.sqrt(hash(seed, n * 2 + team, k, 2)) * (W.spread - W.near);
    out.at.push(at); out.t.push(at + W.flight); out.off.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  return out;
}
