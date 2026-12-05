// The burning village on the front (VILLAGE): the front line between the HQs runs on out past the battlefield's north or
// south edge, and where it runs a village has been fought over until there's little left of it - houses gutted to their
// walls, roofs fallen in, some broken down to a corner or a heap of rubble, the church's tower shot through - and both
// sides still shell it: every `every` s one side's salvo falls among its houses (the other side's halfway between), and
// a house a shell strikes catches and burns a few minutes, its smoke climbing over the front. Whether a salvo goes
// follows the score (main.js goesOn, kind 12: the side ahead shells more). Scenery only, out of anyone's reach: where it
// stands and how each house is broken comes from the map and its seed (villageSite), when each shell lands and what
// burns from the server's clock (villageSalvo, houseFire), so every client sees the same. Nothing reaches the fight.

import { drawnGround } from './skirt.js';

// d0 / d1: how far past the square's edge its middle may stand (m; the skirt's edge is 150 out, hardBound 138);
// along: within that of the front's line (the HQs' middle x); step: the search's grid; street: its street's length;
// houses: how many [least, most]; setback: from the street's line to a house's middle; flat: the most a house's ground may
// rise and fall; level: the most the whole site's may; seen: the share of its houses an HQ or a flag must see (their
// walls' tops); every: s between salvos (a side's slot twice that: the other's halfway between); shells: per salvo
// [least, most]; ripple: s between them; spread: m round a house's middle a shell lands, stray: the share that miss the
// houses (landing up to `wide` m round the village); catch: the share of the shells that strike a house that set it
// alight; burn: s a struck house burns [least, most], rise / fade: s its
// fire takes to take hold and to die down; smoulder: the share of houses still smouldering from before
export const VILLAGE = { d0: 165, d1: 330, along: 200, step: 15, street: 130, houses: [10, 14], setback: [9, 12], flat: 3.5, level: 12, seen: 0.5,
  every: 30, shells: [3, 5], ripple: 0.8, spread: 5, stray: 0.3, wide: 70, catch: 0.4, burn: [100, 200], rise: 20, fade: 50, smoulder: 0.35 };

function hash(a, b, c) { const v = Math.sin(a * 12.9898 + b * 78.233 + c * 37.719) * 43758.5453; return v - Math.floor(v); }
function stream(seed, salt) {
  let a = (Math.floor(seed * 2654435761) ^ (salt * 40503)) >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// clear(x, z, r): whether a footprint of r there keeps off the other showpieces (the client's). -> null (none: the
// archipelago, or no room), or { x, z (its middle), side (+1 / -1: past which edge, along z), ux, uz (its street's way),
// mean, houses: [{ x, y (its floor: the lowest ground under it), z, yaw (its front to the street: mat4.compose's), L
// (along the street), D (deep), floors (storeys), ruin (0 gutted to its walls, 1 broken down, 2 a heap), seed, church }],
// fires: [house indices smouldering from before] }
export function villageSite(map, clear = () => true) {
  if (!map.skirt || !map.hqs || map.hqs.length < 2 || map.biome === 'islands') return null;
  const V = VILLAGE, E = map.half + map.skirt.width, half = map.half, seed = map.seed ?? 0;
  let mean = 0, n0 = 0;
  for (let u = -E; u < E; u += 10) for (const [x, z] of [[u, -E], [E, u], [-u, E], [-E, -u]]) { mean += map.heightAt(x, z); n0++; }
  mean /= n0;
  const g = (x, z) => drawnGround(map, x, z, mean);
  const mid = (map.hqs[0].x + map.hqs[1].x) / 2;
  const eyes = [...map.hqs, ...(map.flags || [])].map((h) => [h.x, map.heightAt(h.x, h.z) + 2, h.z]);
  const solid = (x, z) => Math.max(Math.abs(x), Math.abs(z)) < half ? map.heightAt(x, z) : g(x, z);
  const sight = (a, b) => { const n = Math.ceil(Math.hypot(b[0] - a[0], b[2] - a[2]) / 8); for (let i = 1; i < n; i++) { const t = i / n; if (solid(a[0] + (b[0] - a[0]) * t, a[2] + (b[2] - a[2]) * t) > a[1] + (b[1] - a[1]) * t + 1) return false; } return true; };
  // its street: along x (broadside to the battlefield), turned a little from the seed
  const ang = (hash(seed, 41, 7) - 0.5) * 0.5, ux = Math.cos(ang), uz = Math.sin(ang);
  const cands = [];
  for (const side of [-1, 1]) for (let d = V.d0; d <= V.d1; d += V.step) for (let dx = -V.along; dx <= V.along; dx += V.step) {
    const x = mid + dx, z = side * (half + d);
    let lo = Infinity, hi = -Infinity, ok = true;
    for (let s = -V.street / 2 - 10; s <= V.street / 2 + 10 && ok; s += 10) for (const o of [-V.setback[1] - 5, 0, V.setback[1] + 5]) {
      const px = x + ux * s - uz * o, pz = z + uz * s + ux * o, h = g(px, pz);
      if (h < 0.6 || Math.max(Math.abs(px), Math.abs(pz)) < (map.hardBound ?? E) + 20) { ok = false; break; }
      lo = Math.min(lo, h); hi = Math.max(hi, h);
    }
    if (!ok || hi - lo > V.level || !clear(x, z, V.street / 2 + 15)) continue;
    cands.push({ x, z, side, score: -(hi - lo) * 3 - Math.abs(dx) * 0.15 - (d - V.d0) * 0.08 });
  }
  cands.sort((a, b) => b.score - a.score || a.x - b.x || a.z - b.z);
  for (const c of cands.slice(0, 40)) {
    const houses = lay(c, g, ux, uz, seed);
    if (!houses) continue;
    let seen = 0;
    for (const H of houses) { const top = [H.x, H.y + H.floors * 3.2, H.z]; if (eyes.some((e) => sight(e, top))) seen++; }
    if (seen < houses.length * V.seen) continue;
    const rnd = stream(seed, 6151), fires = [];
    houses.forEach((H, i) => { if (H.ruin < 2 && rnd() < V.smoulder) fires.push(i); });
    return { x: c.x, y: houses.reduce((a, H) => a + H.y, 0) / houses.length, z: c.z, side: c.side, ux, uz, mean, houses, fires };
  }
  return null;
}

// its houses either side of the street (and its church at one end), each on the lowest ground under it -> null where
// one's ground rises and falls too much
function lay(c, g, ux, uz, seed) {
  const V = VILLAGE, rnd = stream(seed, 9377), n = V.houses[0] + Math.floor(rnd() * (V.houses[1] - V.houses[0] + 1)), out = [];
  const put = (s, side, L, D, floors, ruin, church) => {
    const o = side * (V.setback[0] + rnd() * (V.setback[1] - V.setback[0]) + (church ? 4 : 0)), x = c.x + ux * s - uz * o, z = c.z + uz * s + ux * o;
    let lo = Infinity, hi = -Infinity;
    for (const [a, b] of [[0, 0], [1, 1], [1, -1], [-1, 1], [-1, -1]]) { const h = g(x + ux * a * L / 2 - uz * b * D / 2, z + uz * a * L / 2 + ux * b * D / 2); lo = Math.min(lo, h); hi = Math.max(hi, h); }
    if (hi - lo > V.flat * (church ? 1.4 : 1)) return false;
    // its front (local -z) toward the street: the street lies -side across from it
    const fx = uz * side, fz = -ux * side;
    out.push({ x, y: lo - 0.2, z, yaw: Math.atan2(-fx, -fz) + (rnd() - 0.5) * 0.12, L, D, floors, ruin, seed: rnd(), church: !!church, rise: hi - lo });
    return true;
  };
  const end = rnd() < 0.5 ? -1 : 1, cside = rnd() < 0.5 ? -1 : 1;
  if (!put(end * (V.street / 2 - 8), cside, 20, 10, 2, 0, true)) return null;   // (its church: the nave and, at its end, the tower)
  let s = -V.street / 2, side = 1;
  for (let i = 0; i < n; i++) {
    const L = 8 + rnd() * 4, D = 6.5 + rnd() * 2.5, floors = rnd() < 0.55 ? 2 : 1, r = rnd(), ruin = r < 0.5 ? 0 : r < 0.82 ? 1 : 2;
    s += L / 2 + 2 + rnd() * 5;
    if (s > V.street / 2) break;
    const near = Math.abs(s - end * (V.street / 2 - 8)) < 16 && side === cside;   // (not on the church)
    if (!near && !put(s, side, L, D, floors, ruin, false)) return null;
    s += L / 2;
    if (rnd() < 0.6) { side = -side; s -= L + 2; }   // (the other side of the street, across from it)
  }
  return out.length >= 6 ? out : null;
}

// when a side's slot n begins (s on the server's clock): one side's salvo every `every` s, each side's slot twice that
export function villageStart(team, n) { return (2 * n + team) * VILLAGE.every; }

// side `team`'s salvo n on the village -> out: [{ t (s on the server's clock it lands), house (index; -1 a stray), x, z }]
export function villageSalvo(Q, team, n, out = []) {
  const V = VILLAGE, k = V.shells[0] + Math.floor(hash(n, team, 11) * (V.shells[1] - V.shells[0] + 1)), t0 = villageStart(team, n) + 2;
  out.length = 0;
  for (let i = 0; i < k; i++) {
    const r = hash(n * 7 + i, team, 13), a = hash(n * 7 + i, team, 17) * Math.PI * 2, t = t0 + i * V.ripple + hash(n, i, team + 19) * 0.4;
    if (r < V.stray) { const w = V.wide * Math.sqrt(hash(n * 7 + i, team, 23)); out.push({ t, house: -1, x: Q.x + Math.cos(a) * w, z: Q.z + Math.sin(a) * w }); continue; }
    const h = Math.floor(hash(n * 7 + i, team, 29) * Q.houses.length), H = Q.houses[h], w = V.spread * Math.sqrt(hash(n * 7 + i, team, 31));
    out.push({ t, house: h, x: H.x + Math.cos(a) * w, z: H.z + Math.sin(a) * w });
  }
  return out;
}

// how hard house i burns at time t (s on the server's clock) -> 0..1: struck by a shell of a salvo that went (goes(team,
// n): the client's goesOn), it takes hold over `rise` s, burns, and dies down over its last `fade`; one smouldering from
// before burns low
export function houseFire(Q, i, t, goes = () => true, buf = []) {
  const V = VILLAGE;
  let f = Q.fires.includes(i) ? 0.22 : 0;
  const n1 = Math.floor(t / (2 * V.every)), n0 = Math.floor((t - V.burn[1]) / (2 * V.every)) - 1;
  for (let n = Math.max(0, n0); n <= n1; n++) for (let team = 0; team < 2; team++) {
    if (villageStart(team, n) > t) continue;
    let hit = Infinity;
    for (const s of villageSalvo(Q, team, n, buf)) if (s.house === i && s.t <= t) { hit = s.t; break; }
    if (hit === Infinity || hash(n, team * 31 + i, 41) >= V.catch || !goes(team, n)) continue;
    const age = t - hit, burn = V.burn[0] + hash(n, team * 31 + i, 37) * (V.burn[1] - V.burn[0]);
    if (age > burn) continue;
    f = Math.max(f, Math.min(1, age / V.rise, (burn - age) / V.fade));
  }
  return f;
}
