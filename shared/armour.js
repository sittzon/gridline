// The tank clash on the front (ARMOUR): out past the battlefield's north or south edge - the side away from the burning
// village where it can - each side's tanks roll up out of the haze to firing positions either side of the front's line
// and trade fire across it: each tank shoots and scoots (rolling forward to fire, back into cover), a hit either glances
// off in sparks or knocks the tank out, and a knocked-out tank brews up and burns. As each bout runs down the survivors
// pull back into the haze, the next bout's tanks rolling up in their place; a bout's wrecks burn on through the next.
// Which side presses a bout - hits more - follows the score (main.js goesOn, kind 13). Scenery only, out of anyone's
// reach: where comes from the map (armourSite), each bout's shots, hits and kills from the seed and the server's clock
// (armourBout, tankAt), so every client sees the same. Nothing reaches the fight.

import { drawnGround } from './skirt.js';

// d0 / d1: the band past the square's edge the tanks fight in (m); along: within that of the front's line its middle
// stands; sep: m between the two sides' firing lines; spread: m between a side's tanks across (z); tanks: a side's;
// rear: m behind its firing line each comes in from (and pulls back to); speed: m/s it drives at; slope: the steepest
// ground (rise over run) it fights on; every: s a bout; arrive: s into a bout the first rolls off, stagger: s between
// them; rate: s between a tank's shots [least, most]; scoot: s a shoot-and-scoot cycle, back: m it pulls back between
// shots; hit: the chance a shot hits [a side pressing, not]; kill: the chance a hit knocks it out (else it glances);
// pull: s before the bout ends the survivors pull back; flight: s a shell flies
export const ARMOUR = { d0: 150, d1: 400, along: 300, sep: 240, spread: 26, tanks: 3, rear: 190, speed: 6, slope: 0.32, every: 420, arrive: 6, stagger: 9,
  rate: [7, 12], scoot: 24, back: 9, hit: [0.32, 0.2], kill: 0.11, pull: 70, flight: 0.3 };

// (an integer hash: the sine hash's draws for neighbouring shots went together, and one side lost every bout)
function hash(a, b, c) {
  let h = Math.imul((a | 0) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul((b | 0) + 0x632be5ab, 0xc2b2ae35) ^ Math.imul((c | 0) + 0x27d4eb2f, 0x165667b1);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

// clear(x, z, r): whether a footprint of r keeps off the other showpieces (the client's); avoid: a side (+1 / -1) to
// prefer not (the village's). -> null (none: the archipelago, or no room), or { x (the front's line), z (the middle of
// the fight), side, mean, lanes: [team 0's, team 1's], each [{ z (its lane), fx (its firing spot's x), dir (+1 / -1: the
// way to the enemy along x) }] }
export function armourSite(map, clear = () => true, avoid = 0) {
  if (!map.skirt || !map.hqs || map.hqs.length < 2 || map.biome === 'islands') return null;
  const A = ARMOUR, E = map.half + map.skirt.width, half = map.half, hb = map.hardBound ?? E;
  let mean = 0, n0 = 0;
  for (let u = -E; u < E; u += 10) for (const [x, z] of [[u, -E], [E, u], [-u, E], [-E, -u]]) { mean += map.heightAt(x, z); n0++; }
  mean /= n0;
  // (the search asks the same points again and again - a candidate 20 m along tests the lanes the last one did, shifted
  // by two of its 10 m steps - so the ground and each point's verdict are kept: 120-350 ms at a map's load had been
  // ~90% repeats; the same answers, the same site)
  const gk = new Map(), okk = new Map();
  const g = (x, z) => { const k = x * 65536 + z; let h = gk.get(k); if (h === undefined) gk.set(k, (h = drawnGround(map, x, z, mean))); return h; };
  const mid = (map.hqs[0].x + map.hqs[1].x) / 2, dir0 = Math.sign(map.hqs[1].x - map.hqs[0].x) || 1;   // (team 0 fires toward team 1's side)
  const test = (x, z) => {   // somewhere a tank can drive: dry, not steep, out of reach, clear of the rest
    if (Math.max(Math.abs(x), Math.abs(z)) < hb + 15) return false;
    const h = g(x, z);
    if (h < 0.6) return false;
    if (Math.hypot(g(x + 5, z) - g(x - 5, z), g(x, z + 5) - g(x, z - 5)) / 10 > A.slope) return false;
    return clear(x, z, 15);
  };
  const ok = (x, z) => { const k = x * 65536 + z; let v = okk.get(k); if (v === undefined) okk.set(k, (v = test(x, z))); return v; };
  let best = null;
  for (const side of avoid ? [-avoid, avoid] : [-1, 1]) {
    for (let d = A.d0 + A.spread; d <= A.d1 - A.spread; d += 15) for (let dx = -A.along; dx <= A.along; dx += 20) {
      const x = mid + dx, z = side * (half + d);
      // every lane from the rear to its firing spot (and its scoot back) on drivable ground
      let good = true, worst = 0;
      for (let k = 0; k < A.tanks && good; k++) for (const team of [0, 1]) for (const alt of [0, A.spread / 2]) {
        const lz = z + (k - (A.tanks - 1) / 2) * A.spread + (team ? A.spread / 3 : 0) + alt, dir = team ? -dir0 : dir0, fx = x - dir * A.sep / 2;
        for (let s = -A.back - 4; s <= A.rear; s += 10) { const px = fx - dir * s; if (!ok(px, lz)) { good = false; break; } worst = Math.max(worst, Math.abs(g(px, lz) - g(fx, lz))); }
        if (!good) break;
      }
      if (!good) continue;
      const score = -Math.abs(dx) * 0.2 - worst * 0.5 - (avoid && side === avoid ? 1000 : 0);
      if (!best || score > best.score) best = { score, x, z, side };
    }
    if (best && avoid) break;
  }
  if (!best) return null;
  const lanes = [0, 1].map((team) => Array.from({ length: A.tanks }, (_, k) => {
    const dir = team ? -dir0 : dir0;
    return { z: best.z + (k - (A.tanks - 1) / 2) * A.spread + (team ? A.spread / 3 : 0), fx: best.x - dir * A.sep / 2, dir };
  }));
  return Object.defineProperty({ x: best.x, z: best.z, side: best.side, mean, lanes }, 'map', { value: map });   // (the map not enumerable: kept out of comparisons and printing)
}

// bout b's plan (worked out once a bout; press: [team 0 presses, team 1 presses]) -> { b, shots: [{ t (s into the bout),
// team, k (the shooter), tk (the target), hit, kill }], dead: [[s into the bout each of team 0's tanks was knocked out,
// or Infinity], [team 1's]] }
export function armourBout(Q, b, press = [false, false]) {
  const A = ARMOUR, n = A.tanks, dead = [Array(n).fill(Infinity), Array(n).fill(Infinity)], shots = [];
  const ready = (team, k) => A.arrive + k * A.stagger + hash(b, team * 7 + k, 3) * 6 + A.rear / A.speed;
  const next = [0, 1].map((team) => Array.from({ length: n }, (_, k) => ready(team, k) + hash(b, team * 7 + k, 5) * A.rate[1]));
  const end = A.every - A.pull;
  for (;;) {
    let team = -1, k = -1, t = Infinity;
    for (const tm of [0, 1]) for (let j = 0; j < n; j++) if (dead[tm][j] === Infinity && next[tm][j] < t) { t = next[tm][j]; team = tm; k = j; }
    if (team < 0 || t > end) break;
    const i = shots.length, foes = [];
    for (let j = 0; j < n; j++) if (dead[1 - team][j] === Infinity && ready(1 - team, j) - 8 < t) foes.push(j);
    next[team][k] = t + A.rate[0] + hash(b, i, 7) * (A.rate[1] - A.rate[0]);
    if (!foes.length) continue;
    const tk = foes[Math.floor(hash(b, i, 11) * foes.length)];
    const hit = hash(b, i, 13) < A.hit[press[team] ? 0 : 1], kill = hit && hash(b, i, 17) < A.kill;
    shots.push({ t, team, k, tk, hit, kill });
    if (kill) dead[1 - team][tk] = t + A.flight;
  }
  return { b, shots, dead };
}

// tank k of `team` `tau` s into bout b (P: its plan) -> o: { x, y, z, yaw, speed (m/s, + forward), dead (s since it was
// knocked out; -1 alive), gone (not on the field) }. A bout's lanes lie between the last one's
export function tankAt(Q, team, k, tau, P, o = {}) {
  const A = ARMOUR, L = Q.lanes[team][k], b0 = A.arrive + k * A.stagger + hash(P.b ?? 0, team * 7 + k, 3) * 6, tr = A.rear / A.speed;
  const td = P.dead[team][k];
  const lz = L.z + ((P.b ?? 0) % 2) * A.spread / 2;   // (every other bout's lanes between the last's: its wrecks lie between them)
  const pos = (u) => {   // along its lane: u m short of its firing spot (toward its rear)
    o.x = L.fx - L.dir * u; o.z = lz;
  };
  const at = Math.min(tau, td);
  let u, v = 0;
  o.gone = false; o.dead = tau >= td ? tau - td : -1;
  if (at < b0) { o.gone = true; u = A.rear; }
  else if (at < b0 + tr) { u = A.rear - (at - b0) * A.speed; v = A.speed; }   // rolling up
  else if (at < A.every - A.pull) {   // shoot and scoot: forward to fire, back into cover
    const ph = (at - b0 - tr) / A.scoot, c = 0.5 - 0.5 * Math.cos(ph * Math.PI * 2);
    u = A.back * c; v = -A.back * Math.PI / A.scoot * Math.sin(ph * Math.PI * 2);
  } else {   // pulling back into the haze, reversing out
    const s = at - (A.every - A.pull), ph = (A.every - A.pull - b0 - tr) / A.scoot;
    u = A.back * (0.5 - 0.5 * Math.cos(ph * Math.PI * 2)) + s * A.speed * 0.8; v = -A.speed * 0.8;
    if (u > A.rear) o.gone = o.dead < 0;
  }
  if (o.dead >= 0) v = 0;
  pos(u);
  o.yaw = L.dir > 0 ? -Math.PI / 2 : Math.PI / 2;   // (facing the enemy: forward along +x is a yaw of -pi/2)
  o.speed = v;
  o.y = drawnGround(Q.map, o.x, o.z, Q.mean);
  return o;
}
