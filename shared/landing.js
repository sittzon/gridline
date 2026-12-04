// The amphibious landings (LANDING): the archipelago's land war - an outlying island past the skirt, off the map's
// north or south edge in sight of both sides, fought over from the sea. Now and then a side's landing craft come in
// from far out along its side of the map, run in abreast through the enemy's shell splashes, ground on the island's
// beach facing them, drop their ramps and put a section of troops ashore - running up the sand and going to ground -
// then back off, turn and head out again. The side ahead on tickets lands more often (main.js goesOn: shared/momentum.js).
// Scenery only: where the island, the beaches and each craft are comes from the map and the server's clock (landingSites,
// craftAt, troopAt), so every client sees the same landing; the shellfire is the client's own. Nothing reaches the fight.

import { drawnGround } from './skirt.js';

// band: how far past the square's edge the island's ground may lie (m); craft: a wave's boats, gap: m between them
// abreast, stagger: s between one setting out and the next; X: how far out from the middle a craft sets out (past any
// camera's far plane); near / vNear: within that of its beach it comes in at vNear (m/s), vFar out past near + ease (it
// hurries there, far out in the haze); run: m it runs back the last bit in, slowing; depth: the water it grounds in (m);
// clearWater: m of open water it needs out from its beach; hold: s on the beach, ramp down; ramp: s to lower or raise
// it; back: m it backs off at vBack before it turns (turn s); troops: a craft's section, pace: their run up the beach
// (m/s), inland: m the first runs before going to ground (each after a few more); every: a side's slot (s; the other
// side's halfway between); lane: how far a craft's line keeps from a carrier's (m)
export const LANDING = { band: [10, 150], craft: 3, gap: 17, stagger: 4, X: 2000, near: 380, ease: 220, vNear: 7, vFar: 24, run: 18,
  depth: 0.9, clearWater: 60, hold: 30, ramp: 2.5, back: 25, vBack: 2, turn: 7, troops: 6, pace: 3.4, inland: 14, every: 360, lane: 45 };

// the island's beaches for each side -> [team 0's, team 1's] (null where it has none: not the archipelago, or no island
// with open water on its way in), each { team, side (the x side it comes from), cx, cz (the island's middle), mean,
// boats: [{ z (its line), bx (where it grounds), tab (its run's times: s at every 2 m out from the beach) }] }
// lanes: the carriers' lines (their z); clear(x, z): whether a point of a craft's way keeps off the other showpieces
export function landingSites(map, lanes = [], clear = () => true) {
  if (map.biome !== 'islands' || !map.skirt || !map.hqs || map.hqs.length < 2) return [null, null];
  const L = LANDING, half = map.half, E = half + map.skirt.width;
  let mean = 0, n0 = 0;
  for (let u = -E; u < E; u += 10) for (const [x, z] of [[u, -E], [E, u], [-u, E], [-E, -u]]) { mean += map.heightAt(x, z); n0++; }
  mean /= n0;
  const g = (x, z) => drawnGround(map, x, z, mean);
  // the islands off the north and south edges: land past the square, grouped
  const isles = [];
  for (const sz of [-1, 1]) for (let d = L.band[0]; d <= L.band[1]; d += 8) for (let x = -half - 100; x <= half + 100; x += 8) {
    const z = sz * (half + d);
    if (g(x, z) <= 1) continue;
    let c = isles.find((o) => Math.hypot(o.x - x, o.z - z) < 70);
    if (!c) isles.push(c = { x, z, n: 0, sx: 0, sz: 0 });
    c.n++; c.sx += x; c.sz += z;
  }
  const list = isles.filter((o) => o.n >= 12).map((o) => ({ cx: o.sx / o.n, cz: o.sz / o.n, n: o.n })).sort((a, b) => Math.abs(a.cx) - Math.abs(b.cx));
  // a side's beaches on island I -> its site, or null
  const landOn = (I, team) => {
    const side = Math.sign(map.hqs[team].x) || (team ? 1 : -1), boats = [];
    for (let k = 0; k < L.craft; k++) {
      const z = I.cz + (k - (L.craft - 1) / 2) * L.gap;
      if (lanes.some((D) => Math.abs(z - D) < L.lane)) return null;
      if (g(I.cx, z) < 0.5) return null;   // (the island doesn't reach this line)
      let bx = null;   // where it grounds: out from the middle toward its side, the first water `depth` deep
      for (let x = I.cx; Math.abs(x - I.cx) < 160; x += side * 2) if (g(x, z) < -L.depth) { bx = x; break; }
      if (bx === null) return null;
      for (let s = 12; s <= L.X; s += 10) {   // (open water all the way out, clear of the other showpieces)
        const x = bx + side * s;
        if (Math.abs(x) > E + 200) break;   // (out past the skirt: open sea)
        if (g(x, z) > -L.depth - (s < L.clearWater ? 0 : 1) || !clear(x, z)) return null;
      }
      // its run's times: s from every 2 m out to the beach (as it slows in), out to X - |bx|
      const len = L.X - Math.abs(bx), tab = new Float32Array(Math.ceil(len / 2) + 2);
      for (let i = 1; i < tab.length; i++) tab[i] = tab[i - 1] + 2 / speed((i - 0.5) * 2);
      boats.push({ z, bx, len, tab });
    }
    return { team, side, cx: I.cx, cz: I.cz, mean, boats, map };
  };
  // one island both sides land on, the nearest the middle (fought over from either end); else each its own
  for (const I of list) { const a = landOn(I, 0), b = a && landOn(I, 1); if (a && b) return [a, b]; }
  return [0, 1].map((team) => { for (const I of list) { const S = landOn(I, team); if (S) return S; } return null; });
}

// its speed s m out from its beach (m/s): slowing in to the beach, hurrying far out
function speed(s) {
  const L = LANDING, k = Math.max(0, Math.min(1, (s - L.near) / L.ease)), e = k * k * (3 - 2 * k);
  return (L.vNear + (L.vFar - L.vNear) * e) * Math.min(1, 0.12 + s / L.run);
}
// s m out -> the time it takes from there to the beach (s), and back
function timeAt(b, s) { const f = Math.max(0, Math.min(b.tab.length - 1.001, s / 2)), i = Math.floor(f); return b.tab[i] + (b.tab[i + 1] - b.tab[i]) * (f - i); }
function outAt(b, t) {
  let lo = 0, hi = b.tab.length - 1;
  if (t >= b.tab[hi]) return hi * 2;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (b.tab[m] <= t) lo = m; else hi = m; }
  return (lo + (t - b.tab[lo]) / (b.tab[hi] - b.tab[lo])) * 2;
}

// a craft's times: [run in, ramp down at, ramp up at, backed off at, turned at, gone at] (s after it set out)
export function craftTimes(b) {
  const L = LANDING, tin = timeAt(b, b.len), down = tin + 1, up = down + L.ramp + L.hold, back = up + L.ramp + L.back / L.vBack, turned = back + L.turn;
  return [tin, down, up, back, turned, turned + timeAt(b, b.len) - timeAt(b, L.back)];
}
// when wave n of a side sets out (s on the server's clock); craft k a little after
export function waveStart(team, n) { return n * LANDING.every + team * LANDING.every / 2; }
// how long a side's wave takes, set out to the last gone (s)
export function waveTime(S) { return Math.max(...S.boats.map((b, k) => k * LANDING.stagger + craftTimes(b)[5])); }

// craft k of a side `tau` s after its wave set out -> null (not out, or gone), or { x, z, yaw (mat4.compose's: its bow,
// local -Z), ramp (0 up .. 1 down), v (m/s), out (m from its beach), stage ('in', 'beach', 'back', 'turn', 'out') }
export function craftAt(S, k, tau, o = {}) {
  const L = LANDING, b = S.boats[k], t = tau - k * L.stagger, [tin, down, up, back, turned, gone] = craftTimes(b);
  if (t < 0 || t > gone) return null;
  const inward = S.side > 0 ? Math.PI / 2 : -Math.PI / 2;   // (its bow toward the island: -x for a craft from +x)
  let s, yaw = inward, v = 0, stage;
  o.ramp = 0;
  if (t < tin) { s = outAt(b, tin - t); v = speed(s); stage = 'in'; }
  else if (t < back - L.back / L.vBack) {   // grounded: its ramp lowered, the troops out, raised again
    s = 0; stage = 'beach';
    o.ramp = t < down ? 0 : t < down + L.ramp ? ease((t - down) / L.ramp) : t < up ? 1 : t < up + L.ramp ? 1 - ease((t - up) / L.ramp) : 0;
  } else if (t < back) { s = L.back * ease((t - (back - L.back / L.vBack)) / (L.back / L.vBack)); v = -L.vBack; stage = 'back'; }
  else if (t < turned) { s = L.back; yaw = inward + Math.PI * ease((t - back) / L.turn); stage = 'turn'; }
  else { s = outAt(b, timeAt(b, L.back) + (t - turned)); v = speed(s); yaw = inward + Math.PI; stage = 'out'; }
  o.x = b.bx + S.side * s; o.z = b.z; o.yaw = yaw; o.v = v; o.out = s; o.stage = stage;
  return o;
}
const ease = (x) => x <= 0 ? 0 : x >= 1 ? 1 : 0.5 - 0.5 * Math.cos(Math.PI * x);

// soldier j of craft k's section `tau` s after the wave set out -> null (still aboard, or gone), or { x, y, z, yaw,
// prone (gone to ground), run (s running) }: off the ramp one after another, up the beach toward the island's middle,
// down on the ground a few metres apart; gone once their craft is hurrying out again
export function troopAt(S, k, j, tau, o = {}) {
  const L = LANDING, b = S.boats[k], t = tau - k * L.stagger, T = craftTimes(b), off = T[1] + L.ramp + j * 0.7;
  if (t < off || t > T[5] - (timeAt(b, b.len) - timeAt(b, L.near))) return null;
  const dx = S.cx - b.bx, dz = S.cz - b.z, dl = Math.hypot(dx, dz) || 1, ux = dx / dl, uz = dz / dl;
  const far = L.inland + (j % 3) * 4, run = Math.min(t - off, far / L.pace), d = 2.4 + run * L.pace, sx = ((j % 2) * 2 - 1) * (0.6 + j * 0.35);
  o.x = b.bx + ux * d - uz * sx * Math.min(1, run / 2); o.z = b.z + uz * d + ux * sx * Math.min(1, run / 2);
  o.y = Math.max(0, drawnGround(S.map, o.x, o.z, S.mean));
  o.yaw = Math.atan2(-ux, -uz); o.prone = run >= far / L.pace; o.run = run;
  return o;
}
