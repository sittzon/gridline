// A sailing regatta on the archipelago (REGATTA): yachts racing round a course out at sea between the carriers' lane
// and the offshore wind farm - a long racetrack, two straights and a rounding mark at each end - heeling to the wind,
// spinnakers set. Scenery only, out of anyone's reach: the clients work out the course from the map (regattaCourse) and
// where each yacht is from the server's clock (yachtAt), so every client sees the same race; nothing collides with it.

import { drawnGround } from './skirt.js';
import { carrierCourses } from './carrier.js';

// n: yachts; out: the course's middle past the carriers' line (its first carrier's: the wind farm's side); a: half its
// straights' length, b: its turns' radius; lane: how far apart the yachts sail abreast (m, either side of the line);
// speed (m/s); gap: between yachts along the course (m); deep: the sea floor under it at least this far down
export const REGATTA = { n: 6, out: 135, a: 300, b: 45, lane: 9, speed: 5.5, gap: 70, deep: -3, along: 220 };

// a small seeded stream (the map's seed and a salt): the same on every client
function stream(seed, salt) {
  let a = (Math.floor(seed * 2654435761) ^ (salt * 40503)) >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// -> null (not the archipelago, or no open water), or { cx, cz (its middle), dir (1: round it counter-clockwise from
// above), len (m a lap), yachts: [{ off (m along the course at t 0), lane (m across), col (index) }] }
export function regattaCourse(map) {
  if (map.biome !== 'islands' || !map.skirt) return null;
  const R = REGATTA, C = carrierCourses(map)[0];
  if (!C) return null;
  const E = map.half + map.skirt.width;
  let mean = 0, n0 = 0;
  for (let u = -E; u < E; u += 10) for (const [x, z] of [[u, -E], [E, u], [-u, E], [-E, -u]]) { mean += map.heightAt(x, z); n0++; }
  mean /= n0;
  const g = (x, z) => drawnGround(map, x, z, mean);
  const rnd = stream(map.seed ?? 0, 727), cz = C.side * (C.D + R.out), want = (rnd() * 2 - 1) * R.along;
  let cx = null;
  for (const dx of [0, 50, -50, 100, -100, 150, -150, 200, -200]) {   // (the seed's spot first, then either side of it)
    const x = want + dx;
    let ok = true;
    for (let u = -R.a - R.b - 20; u <= R.a + R.b + 20 && ok; u += 20) for (const v of [-R.b - 15, 0, R.b + 15]) if (g(x + u, cz + v) > R.deep) { ok = false; break; }
    if (ok) { cx = x; break; }
  }
  if (cx === null) return null;
  const len = 4 * R.a + 2 * Math.PI * R.b, yachts = [];
  for (let i = 0; i < R.n; i++) yachts.push({ off: i * R.gap + rnd() * 20, lane: (rnd() * 2 - 1) * R.lane, col: i });
  return { cx, cz, dir: rnd() < 0.5 ? 1 : -1, len, yachts };
}

// yacht i t s into the server's clock -> { x, z, yaw (mat4.compose's: its bow, local -Z, the way it sails), turn (its
// rate of turn's sign: 0 on the straights) }
export function yachtAt(Q, i, t, o = {}) {
  const R = REGATTA, Y = Q.yachts[i], L = Q.len, b = R.b + Y.lane;
  const s = ((Y.off + R.speed * t) % L + L) % L;
  let px, pz, hx, hz, turn = 0;
  // the track (counter-clockwise from above): along the near straight +x, round the east turn, back along the far
  // straight -x, round the west turn; dir -1 runs it the other way
  const S = 2 * R.a, T = Math.PI * R.b;
  if (s < S) { px = -R.a + s; pz = -b; hx = 1; hz = 0; }
  else if (s < S + T) { const a = (s - S) / T * Math.PI - Math.PI / 2; px = R.a + Math.cos(a) * b; pz = Math.sin(a) * b; hx = -Math.sin(a); hz = Math.cos(a); turn = 1; }
  else if (s < 2 * S + T) { px = R.a - (s - S - T); pz = b; hx = -1; hz = 0; }
  else { const a = (s - 2 * S - T) / T * Math.PI + Math.PI / 2; px = -R.a + Math.cos(a) * b; pz = Math.sin(a) * b; hx = -Math.sin(a); hz = Math.cos(a); turn = 1; }
  if (Q.dir < 0) { pz = -pz; hz = -hz; hx = hx; turn = -turn; }
  o.x = Q.cx + px; o.z = Q.cz + pz;
  o.yaw = Math.atan2(-hx, -hz); o.turn = turn;
  return o;
}
