// A crashed airliner inside the combat area (WRECK), on the generated countryside and desert maps: its fuselage broken
// into three pieces along the furrow it ploughed - the tail with its fin, the open aft section, the forward section and
// its nose - a wing torn off and an engine thrown clear. The first showpiece fought round: the fuselage's pieces are
// shells soldiers walk into through their torn ends (floor, walls, roof as colliders), the rest solid cover.
//
// Worked out in liveMap from the map's own data, on the server and every client alike: comparisons, + and * only (its
// headings are the four quarter turns, so every collider is a box along the axes), so every engine gets the same.
// A map whose layout has no seeded shape (1337, base and saved maps, the editor's projects) gets none: they stay as they
// were made (and the curated maps as their author left them).

import { CLASSIC_SEEDS } from './levels.js';

// its pieces in its own frame (u along the furrow, from the tail; v across it; metres): each a fuselage section [u0, u1,
// v] (R m across, sunk `sink` m), the tail [u0, u1, v] (its fin `fin` m over the ground), the wing [u0, u1, v0, v1], the
// engine [u, v]. Its footprint: u -pad..`len`+pad, v `v0`..`v1`. d: how far its middle may stand from the line between
// the HQs' middles; clear: from any HQ / flag / spawn; flat: the most the ground may rise under one piece; a cabin's: its
// floor over its ground `floor`, the earth under it at most `under` over that, a step in of at most `up` (PLAYER.stepHeight)
export const WRECK = {
  R: 2.0, sink: 0.6, fin: 9.5,
  tail: [0, 10, 1.4], aft: [12, 26, 0], fwd: [35, 54, -1.2], wing: [26, 33, -17, -3], engine: [45, 8],
  len: 56, v0: -19, v1: 11, pad: 3,
  clear: { hq: 100, flag: 6, spawn: 16, road: 6, box: 0.6, tree: 0.6, wire: 3 }, flat: 3.2, floor: 0.35, under: 0.28, up: 0.52, door: 0.9, step: 6,
  biomes: new Set(['countryside', 'desert']),
};
// its pieces' footprints [name, u0, u1, v0, v1] (the nose past the forward section's end)
const PIECES = [['tail', WRECK.tail[0], WRECK.tail[1], WRECK.tail[2] - WRECK.R, WRECK.tail[2] + WRECK.R], ['aft', WRECK.aft[0], WRECK.aft[1], WRECK.aft[2] - WRECK.R, WRECK.aft[2] + WRECK.R],
  ['fwd', WRECK.fwd[0], WRECK.fwd[1] + 4.5, WRECK.fwd[2] - WRECK.R, WRECK.fwd[2] + WRECK.R], ['wing', WRECK.wing[0], WRECK.wing[1], WRECK.wing[2], WRECK.wing[3]],
  ['engine', WRECK.engine[0] - 2, WRECK.engine[0] + 2, WRECK.engine[1] - 1.4, WRECK.engine[1] + 1.4]];
export const wreckPieces = () => PIECES;
// the four headings: [cos, sin] of the model's yaw (world = middle + cos u + sin v in x, -sin u + cos v in z: mat4.compose's)
const HEADINGS = [[1, 0, 0], [0, -1, -Math.PI / 2], [-1, 0, Math.PI], [0, 1, Math.PI / 2]];

// -> null, or { x, z (the tail's root: u 0, v 0), c, s, yaw, y: { tail, aft, fwd, wing, engine } (each piece's ground,
// sunk), at(u, v) -> [x, z] }
export function wreckSite(data, heightAt) {
  if (!WRECK.biomes.has(data.biome) || data.saved || !data.hqs || data.hqs.length < 2) return null;
  const seed = typeof data.level === 'number' ? data.level : parseInt(String(data.level), 10);
  if (!(seed >= 0) || CLASSIC_SEEDS.has(seed)) return null;
  const W = WRECK, C = W.clear, pb = data.playBound, half = data.half, CELL = 2, N = Math.ceil(data.size / CELL);
  // what's taken: a grid of 2 m cells marking every collider, tree, road, wire, field, flag, spawn and water (bushes it
  // flattened: the client takes those under its pieces away)
  const taken = new Uint8Array(N * N);
  const mark = (x0, z0, x1, z1) => {
    const a = Math.max(0, Math.floor((x0 + half) / CELL)), b = Math.min(N - 1, Math.floor((x1 + half) / CELL));
    const c = Math.max(0, Math.floor((z0 + half) / CELL)), d = Math.min(N - 1, Math.floor((z1 + half) / CELL));
    for (let j = c; j <= d; j++) for (let i = a; i <= b; i++) taken[j * N + i] = 1;
  };
  const near = (x, z, r) => mark(x - r, z - r, x + r, z + r);
  for (const b of data.boxes) mark(b.min[0] - C.box, b.min[2] - C.box, b.max[0] + C.box, b.max[2] + C.box);
  for (const t of data.trees) near(t.x, t.z, 0.8 + C.tree);   // (its trunk: the crown may hang over a piece)
  for (const p of data.roadPts) near(p[0], p[1], C.road);
  for (const w of data.wires || []) near(w.x, w.z, C.wire);
  // (fields not: it lies across one as well as anywhere, its furrow through the crop)
  for (const f of data.flags) near(f.x, f.z, (f.radius || 12) + C.flag);
  for (const v of data.vehicleSpawns || []) near(v.x, v.z, C.spawn);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const x = -half + (i + 0.5) * CELL, z = -half + (j + 0.5) * CELL; if (heightAt(x, z) < 0.6) taken[j * N + i] = 1; }
  const free = (x0, z0, x1, z1) => {
    const a = Math.floor((x0 + half) / CELL), b = Math.floor((x1 + half) / CELL), c = Math.floor((z0 + half) / CELL), d = Math.floor((z1 + half) / CELL);
    if (a < 0 || c < 0 || b >= N || d >= N) return false;
    for (let j = c; j <= d; j++) for (let i = a; i <= b; i++) if (taken[j * N + i]) return false;
    return true;
  };
  // the HQs' line: its middle and direction (no square roots: compared squared)
  const [h0, h1] = data.hqs, mx = (h0.x + h1.x) / 2, mz = (h0.z + h1.z) / 2, ax = h1.x - h0.x, az = h1.z - h0.z, aa = ax * ax + az * az;
  let best = null;
  for (let cz = -pb + 40; cz <= pb - 40; cz += W.step) for (let cx = -pb + 40; cx <= pb - 40; cx += W.step) {
    const dhq = data.hqs.reduce((m, h) => { const dx = cx - h.x, dz = cz - h.z, q = dx * dx + dz * dz; return q < m ? q : m; }, Infinity);
    if (dhq < C.hq * C.hq) continue;
    const ox = cx - mx, oz = cz - mz, along = (ox * ax + oz * az), across = ox * az - oz * ax;   // (each times the line's length)
    const score = (along * along * 1.0 + across * across * 0.35) / aa;
    if (best && score >= best.score) continue;
    for (const [c, s, yaw] of HEADINGS) {
      // its middle at (cx, cz): the tail's root half its length back along u
      const tx = cx - c * W.len / 2, tz = cz + s * W.len / 2;
      const at = (u, v) => [tx + c * u + s * v, tz - s * u + c * v];
      const [x0, z0] = at(-W.pad, W.v0 - W.pad), [x1, z1] = at(W.len + W.pad, W.v1 + W.pad);
      if (Math.min(x0, x1) < -pb + 6 || Math.max(x0, x1) > pb - 6 || Math.min(z0, z1) < -pb + 6 || Math.max(z0, z1) > pb - 6) continue;
      if (!PIECES.every(([, u0, u1, v0, v1]) => { const [ax, az] = at(u0 - 1, v0 - 1), [bx, bz] = at(u1 + 1, v1 + 1); return free(Math.min(ax, bx), Math.min(az, bz), Math.max(ax, bx), Math.max(az, bz)); })) continue;
      const ys = {}, ok = PIECES.every(([k, u0, u1, v0, v1]) => {
        let lo = Infinity, hi = -Infinity;
        for (let u = u0; u <= u1 + 0.01; u += (u1 - u0) / 4) for (let v = v0; v <= v1 + 0.01; v += (v1 - v0) / 2) { const [x, z] = at(u, v), h = heightAt(x, z); if (h < lo) lo = h; if (h > hi) hi = h; }
        ys[k] = lo;
        if (k !== 'aft' && k !== 'fwd') return hi - lo <= W.flat;
        // a cabin sits by the highest ground under its floor, looked at every metre (five and three points a piece had let the
        // earth come up through the floor on half the maps, by up to 0.9 m), its hull's bottom still in the ground all along
        const [f0, f1, v] = W[k]; let top = -Infinity, low = Infinity;
        for (let u = f0; u <= f1; u += 1) for (let q = -1.6; q <= 1.61; q += 0.8) { const [x, z] = at(u, v + q), h = heightAt(x, z); if (h > top) top = h; if (q > -0.9 && q < 0.9 && h < low) low = h; }
        const y = ys[k] = top - W.under > lo ? top - W.under : lo;
        if (low < y - W.sink) return false;
        // its torn ends open to walk into: the ground on the way in (3 m out, the 2 m round its axis) no more than `door` over
        // its floor's ground, so a soldier standing gets under its roof, and its floor no more than a step up at the end
        for (const ue of k === 'aft' ? [u0 - 1.5, u1 + 3] : [u0 - 3]) for (let uu = ue; Math.abs(uu - ue) <= 3; uu += (ue < u0 ? -1 : 1)) for (const vv of [v - 1, v, v + 1]) { const [x, z] = at(uu, vv); if (heightAt(x, z) > y + W.door) return false; }
        for (const ue of k === 'aft' ? [f0 - 0.4, f1 + 0.4] : [f0 - 0.4]) { let in_ = false; for (const vv of [v - 1, v, v + 1]) { const [x, z] = at(ue, vv); if (y + W.floor - heightAt(x, z) <= W.up) in_ = true; } if (!in_) return false; }
        return true;
      });
      if (!ok) continue;
      best = { score, x: tx, z: tz, c, s, yaw, y: ys, at };
      break;
    }
  }
  return best;
}

// its colliders (liveMap adds them, after the showpieces past the edge): each fuselage section a floor, two walls and a
// roof round a walkway (its torn ends open; the forward one's nose closed), the tail and its fin, the wing lying flat,
// the engine. -> [[x0, y0, z0, x1, y1, z1], ...]
export function wreckColliders(Q) {
  const W = WRECK, R = W.R, out = [];
  const box = (u0, u1, v0, v1, y0, y1) => { const [ax, az] = Q.at(u0, v0), [bx, bz] = Q.at(u1, v1); out.push([Math.min(ax, bx), y0, Math.min(az, bz), Math.max(ax, bx), y1, Math.max(az, bz)]); };
  for (const k of ['aft', 'fwd']) {
    const [u0, u1, v] = W[k], g = Q.y[k], base = g - W.sink, top = base + 2 * R;
    box(u0, u1, v - R + 0.4, v + R - 0.4, base, g + W.floor);   // (the floor: the cabin's, over the hold)
    box(u0, u1, v - R, v - R + 0.4, base, top - 0.5); box(u0, u1, v + R - 0.4, v + R, base, top - 0.5);   // (its sides)
    box(u0, u1, v - R + 0.4, v + R - 0.4, top - 0.5, top);   // (its roof)
  }
  { const [u0, u1, v] = W.fwd, g = Q.y.fwd; box(u1, u1 + 4.5, v - R + 0.3, v + R - 0.3, g - W.sink, g - W.sink + 2 * R - 0.6); }   // (the nose: closed)
  { const [u0, u1, v] = W.tail, g = Q.y.tail; box(u0, u1, v - R * 0.8, v + R * 0.8, g - W.sink, g - W.sink + 2 * R * 0.85); box(u0, u0 + 4.5, v - 0.25, v + 0.25, g, g + W.fin); }   // (the tail cone, the fin)
  { const [u0, u1, v0, v1] = W.wing, g = Q.y.wing; box(u0, u1, v0, v1, g - 0.2, g + 0.9); }
  { const [u, v] = W.engine, g = Q.y.engine; box(u - 2, u + 2, v - 1.3, v + 1.3, g - 0.3, g + 2.3); }
  return out;
}

// whether (x, z) lies on it (+ pad): the client takes the grass off the furrow and the pieces
export function wreckCovers(Q, x, z, pad = 2) {
  const W = WRECK, du = (x - Q.x) * Q.c - (z - Q.z) * Q.s, dv = (x - Q.x) * Q.s + (z - Q.z) * Q.c;
  return du > -pad && du < W.len + pad && dv > W.v0 - pad && dv < W.v1 + pad;
}
