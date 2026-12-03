// Paragliders over the alpine summer maps (GLIDERS): a few bright wings soaring over the valley's slopes - circling up
// in a thermal, then gliding off to the next, losing height on the way - high over the battle and out of anyone's reach.
// Scenery only: where each is comes from the map and the server's clock (gliderAt), so every client draws them in the
// same place; nothing collides with them, the server never thinks about them.

import { drawnGround } from './skirt.js';

// n: how many; thermals: each one's loop of them; r: a thermal's circle (m, from..to); v: airspeed (m/s); turns: whole
// turns circling in each thermal (from..to) on top of the part turn the way in and out need; leg: how far apart a loop's
// thermals are (m); out: how far past the square's edge they may be; slope: how far over the valley's floor a thermal's
// ground stands (it rises off the sunny slopes, not the floor); clear: how high over the ground under its loop it keeps
// at its lowest; climb: how much it gains in a thermal (m, from..to); bank: its lean in the circle (radians)
export const GLIDERS = {
  n: 4, thermals: 4, r: [45, 65], v: 9.5, turns: [2, 3], leg: [260, 520], out: 120, slope: 22, clear: 50, climb: [60, 100], bank: 0.42,
  biomes: new Set(['alpineSummer']),
  colors: [[[0.95, 0.42, 0.05], [0.98, 0.85, 0.2]], [[0.1, 0.35, 0.85], [0.92, 0.92, 0.95]], [[0.85, 0.08, 0.2], [0.2, 0.2, 0.25]], [[0.15, 0.7, 0.35], [0.98, 0.9, 0.3]], [[0.55, 0.15, 0.75], [0.95, 0.5, 0.75]]],
};

// a small seeded stream (the map's seed and a salt): the same numbers on the server and every client
function stream(seed, salt) {
  let a = (Math.floor(seed * 2654435761) ^ (salt * 40503)) >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// -> [] (none here), or one flight a glider: { col, T (s a loop), segs: [{ t0, t1, kind: 'turn' | 'glide', ... }] }
export function gliderFlights(map) {
  const G = GLIDERS;
  if (!G.biomes.has(map.biome) || !map.skirt || !map.hqs) return [];
  const E = map.half + map.skirt.width, lim = map.half + G.out;
  let mean = 0, n0 = 0;
  for (let u = -E; u < E; u += 10) for (const [x, z] of [[u, -E], [E, u], [-u, E], [-E, -u]]) { mean += map.heightAt(x, z); n0++; }
  mean /= n0;
  const g = (x, z) => drawnGround(map, x, z, mean);
  let floor = Infinity;
  for (const h of map.hqs) floor = Math.min(floor, map.heightAt(h.x, h.z));
  // where thermals rise: over the slopes, the ground well over the valley's floor, inside `out` past the square's edge
  const spots = [];
  for (let x = -lim; x <= lim; x += 40) for (let z = -lim; z <= lim; z += 40) if (g(x, z) > floor + G.slope) spots.push([x, z]);
  if (spots.length < G.thermals) return [];
  const out = [];
  for (let i = 0; i < G.n; i++) {
    const rnd = stream(map.seed ?? 0, 17 + i * 31), pick = (a) => a[Math.floor(rnd() * a.length) % a.length];
    const cs = [pick(spots)];
    while (cs.length < G.thermals) {   // each next one a leg away from the last, and from the first (the loop closes)
      const p = cs[cs.length - 1];
      let best = null, tries = 0;
      while (!best && tries++ < 200) { const q = pick(spots), d = Math.hypot(q[0] - p[0], q[1] - p[1]); if (d >= G.leg[0] && d <= G.leg[1] && !cs.some((c) => c !== p && Math.hypot(q[0] - c[0], q[1] - c[1]) < G.leg[0] * 0.6)) best = q; }
      if (!best) break;
      cs.push(best);
    }
    if (cs.length < 3) continue;
    const r = G.r[0] + rnd() * (G.r[1] - G.r[0]);
    // how high: over the highest ground under its loop (its circles and the legs between them)
    let top = -Infinity;
    for (let k = 0; k < cs.length; k++) {
      const [ax, az] = cs[k], [bx, bz] = cs[(k + 1) % cs.length];
      for (let a = 0; a < 12; a++) top = Math.max(top, g(ax + Math.cos(a / 12 * Math.PI * 2) * r, az + Math.sin(a / 12 * Math.PI * 2) * r));
      for (let s = 0; s <= 20; s++) top = Math.max(top, g(ax + (bx - ax) * s / 20, az + (bz - az) * s / 20));
    }
    const lo = top + G.clear, hi = lo + G.climb[0] + rnd() * (G.climb[1] - G.climb[0]);
    // the loop: in each thermal a turn (counter-clockwise, climbing lo -> hi) from where the last leg came in to where the
    // next leg leaves, both on its tangent; then the glide to the next (hi -> lo), offset by r from the centres' line
    const segs = [], heads = cs.map((c, k) => { const d = cs[(k + 1) % cs.length]; return Math.atan2(d[1] - c[1], d[0] - c[0]); });
    let t = 0;
    for (let k = 0; k < cs.length; k++) {
      const [cx, cz] = cs[k], inH = heads[(k + cs.length - 1) % cs.length], outH = heads[k];
      const a0 = inH - Math.PI / 2;
      let a1 = outH - Math.PI / 2;
      while (a1 <= a0) a1 += Math.PI * 2;
      a1 += Math.PI * 2 * (G.turns[0] + Math.floor(rnd() * (G.turns[1] - G.turns[0] + 1)));
      const dur = (a1 - a0) * r / G.v;
      segs.push({ kind: 'turn', t0: t, t1: t + dur, cx, cz, r, a0, a1, y0: lo, y1: hi });
      t += dur;
      const [nx, nz] = cs[(k + 1) % cs.length], ox = Math.cos(outH - Math.PI / 2) * r, oz = Math.sin(outH - Math.PI / 2) * r;
      const L = Math.hypot(nx - cx, nz - cz), gd = L / G.v;
      segs.push({ kind: 'glide', t0: t, t1: t + gd, x0: cx + ox, z0: cz + oz, x1: nx + ox, z1: nz + oz, y0: hi, y1: lo, h: outH });
      t += gd;
    }
    out.push({ col: G.colors[(i + Math.floor((map.seed ?? 0))) % G.colors.length], T: t, segs, phase: rnd() * t });
  }
  return out;
}

// t s into the server's clock -> { x, y (the pilot), z, yaw (mat4.compose's: local -Z the way it flies), roll (its
// bank: easing in and out at a turn's ends) }
export function gliderAt(F, t, o = {}) {
  const G = GLIDERS, u = ((t + F.phase) % F.T + F.T) % F.T;
  let lo = 0, hi = F.segs.length - 1;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (F.segs[m].t0 <= u) lo = m; else hi = m - 1; }
  const s = F.segs[lo], f = (u - s.t0) / (s.t1 - s.t0);
  let hx, hz, bank;
  if (s.kind === 'turn') {
    const a = s.a0 + (s.a1 - s.a0) * f;
    o.x = s.cx + Math.cos(a) * s.r; o.z = s.cz + Math.sin(a) * s.r;
    hx = -Math.sin(a); hz = Math.cos(a);   // (counter-clockwise: its heading the tangent)
    const ease = Math.min(1, (u - s.t0) / 4, (s.t1 - u) / 4);   // (rolling into and out of the turn over 4 s)
    bank = G.bank * Math.max(0, ease);
  } else {
    o.x = s.x0 + (s.x1 - s.x0) * f; o.z = s.z0 + (s.z1 - s.z0) * f;
    hx = Math.cos(s.h); hz = Math.sin(s.h); bank = 0;
  }
  o.y = s.y0 + (s.y1 - s.y0) * f;
  o.yaw = Math.atan2(-hx, -hz);
  o.roll = -bank;   // (leaning into a left turn: counter-clockwise seen from above)
  return o;
}
