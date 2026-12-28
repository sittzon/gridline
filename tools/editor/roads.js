// The ground and the roads: brush strokes, new roads (graded, bridged where they cross water) and bot paths, and
// roads taken away. The router, the grader and the bridge builder are the generator's own (shared/gen/roads.js), over
// map data, so a new road or bridge is the same thing to the game as a generated one.
import { contourRoute, gradeRoads, buildBridges, widenBridge, bridgeFrame, bridgeFlare } from '../../shared/gen/roads.js';
import { BRIDGE_HALF, ROAD_HALF } from '../../shared/map.js';
import { smoothstep, clamp, lerp } from '../../fieldkit/core/math.js';
import { ground } from './brush.js';

export { BRUSHES, pins, stroke } from './brush.js';
const MAX_GRADE = 0.13;

export { spline } from './spline.js';   // (the client draws a dragged road with it too)

const landOf = (D, addBox = null) => ({ size: D.size, res: D.res, cell: D.cell, half: D.half, playBound: D.playBound, seed: D.seed, heights: D.heights, heightAt: ground(D).at,
  islands: D.biome === 'islands', seas: D.biome === 'islands' || !!D.coast, dry: D.biome === 'desert', boxes: D.boxes, bridges: D.bridges, addBox: addBox && ((...a) => addBox(...a).id) });

// bridges where pts dip into the water (straightening each span); returns [[i0, i1]...] and pushes D.bridges
export function bridgesOn(D, pts, addBox) {
  const had = D.bridges.length;
  const spans = buildBridges(landOf(D, addBox), pts, { ends: (i0, i1) => { if (i0 === 0 || i1 === pts.length - 1) throw new Error('a road can’t start or end in the water'); } });
  return { spans, bridges: D.bridges.slice(had) };
}

// a bridge half that wide, where it stands (shared/gen/roads.js): held, the vertices under what stands; sites, the squares left level
export function widen(D, br, half, held, sites) {
  return widenBridge(landOf(D), br, half, { held, free: (x, z) => sites.reduce((w, s) => Math.min(w, smoothstep(s.inner - 4, s.inner, Math.hypot(x - s.x, z - s.z))), 1) });
}

// what a bridge half that wide covers: a test of a place (m further out), its deck's height there where it's on the deck or on the
// bank that narrows back to the road at each end, else null; and the line down its middle, a metre between points, flares and all
export function wideArea(br, half) {
  const F = bridgeFrame(br), flare = bridgeFlare(half), more = half - BRIDGE_HALF, line = [];
  for (let s = -flare; s < F.L + flare + 1; s++) line.push([br.a[0] + F.ux * s, br.a[1] + F.uz * s]);
  return {
    line, half,
    at(x, z, m = 0) {
      const { t, w } = F.at(x, z), s = t < 0 ? -t * F.L : t > 1 ? (t - 1) * F.L : 0;
      return s < flare && w < BRIDGE_HALF + more * (1 - smoothstep(1.5, flare, s)) + m ? F.y(t) : null;
    },
    end: (x, z) => { const { t } = F.at(x, z); return Math.min(t, 1 - t) * F.L < 5; },   // (on or beside a bank, not out over the gap)
    old: (x, z) => F.at(x, z).w < BRIDGE_HALF,   // (where the bridge, or the road up to it, was already)
    out: (x, z) => { const { t } = F.at(x, z); return Math.max(0, -t, t - 1) * F.L; },   // (how far past its ends)
  };
}

// cuttings and embankments along pts, never in the water, under a bridge or into a flag's or HQ's square
export function grade(D, pts, spans, sites) {
  const free = (x, z, h) => sites.reduce((w, s) => Math.min(w, smoothstep(s.inner - 4, s.inner, Math.hypot(x - s.x, z - s.z))), smoothstep(0.6, 2.0, h));
  gradeRoads(landOf(D), [{ pts, pin: pts.map((_, i) => i === 0 || i === pts.length - 1 || spans.some(([a, b]) => i >= a && i <= b)) }], MAX_GRADE, free);
}

// ---- roads made wider (road.wide: half its width at each of its points, shared/map.js) ----
export const NARROWS = 0.3;   // m of half its width a wide road gains or gives up in a metre of the way, at most
const over = (r, i) => r.spans.some(([a, b]) => i > a && i < b);
// How wide a road may be at each of its points, wanting `want` (half its width): never narrower than the usual, narrower than asked
// where something stands or the water comes close - solid: rects [x0, z0, x1, z1] in the world; quads: a turned house's corners - and
// easing down to `ends` (half the width of what it runs on into at each end; null: as wide as it is). limit: the most at each point, if any. Returns { wide, tight: metres
// of it narrower than asked for what's beside it }.
export function roomFor(D, r, want, ends, { rects = [], quads = [] }, limit = null) {
  const { pts } = r, n = pts.length, at = ground(D).at, wide = pts.map((_, i) => Math.min(want, Math.max(ROAD_HALF, limit?.[i] ?? want))), step = pts.map((p, i) => (i ? Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0));
  const reach = want + 0.6, x0 = Math.min(...pts.map((p) => p[0])) - reach, x1 = Math.max(...pts.map((p) => p[0])) + reach, z0 = Math.min(...pts.map((p) => p[1])) - reach, z1 = Math.max(...pts.map((p) => p[1])) + reach;
  const near = rects.filter((b) => b[2] > x0 && b[0] < x1 && b[3] > z0 && b[1] < z1);
  pts.forEach(([x, z], i) => {
    if (over(r, i)) return;   // (its bridge: as wide as the road at the ends of it)
    let room = wide[i];
    for (const b of near) room = Math.min(room, Math.hypot(Math.max(b[0] - x, 0, x - b[2]), Math.max(b[1] - z, 0, z - b[3])) - 0.35);
    for (const q of quads) room = Math.min(room, quadDist(q, x, z) - 0.6);
    const [ax, az] = pts[Math.max(0, i - 1)], [bx, bz] = pts[Math.min(n - 1, i + 1)], L = Math.hypot(bx - ax, bz - az) || 1, ux = (bz - az) / L, uz = (ax - bx) / L;
    if (at(x, z) > 0.4) for (const o of [1, -1]) for (let s = ROAD_HALF; s < room + 0.7; s += 0.5) if (at(x + ux * s * o, z + uz * s * o) < 0.3) { room = s - 0.7; break; }
    wide[i] = clamp(room, ROAD_HALF, want);
  });
  for (const [a, b] of r.spans) { const w = Math.min(wide[a], wide[b]); for (let i = a; i <= b; i++) wide[i] = w; }
  let tight = 0;
  for (let i = 1; i < n; i++) if (wide[i] < want - 0.1) tight += step[i];
  if (ends[0] !== null) wide[0] = Math.min(wide[0], Math.max(ROAD_HALF, ends[0]));
  if (ends[1] !== null) wide[n - 1] = Math.min(wide[n - 1], Math.max(ROAD_HALF, ends[1]));
  const ease = (i, j, s) => { if (!(over(r, i) || over(r, j))) wide[i] = Math.min(wide[i], wide[j] + s * NARROWS); };
  for (let i = 1; i < n; i++) ease(i, i - 1, step[i]);
  for (let i = n - 2; i >= 0; i--) ease(i, i + 1, step[i + 1]);
  for (const [a, b] of r.spans) { const w = Math.min(wide[a], wide[b]); for (let i = a; i <= b; i++) wide[i] = w; }
  return { wide: wide.map((w) => Math.round(w * 100) / 100), tight };
}
function quadDist(q, x, z) {   // how far a point is outside a convex quad (0 in it)
  let best = Infinity, side = 0;
  for (let i = 0; i < 4; i++) {
    const [ax, az] = q[i], [bx, bz] = q[(i + 1) % 4], dx = bx - ax, dz = bz - az, t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
    best = Math.min(best, Math.hypot(ax + dx * t - x, az + dz * t - z));
    side += Math.sign((x - ax) * dz - (z - az) * dx);
  }
  return Math.abs(side) === 4 ? 0 : best;
}

// The ground made to suit roads that wide: level across each from its middle line out to its edge and a shoulder, the hillside cut back or
// a bank built up beyond, eased in as it widens; where two meet, between the two. Never in a flag's or HQ's square, under a bridge or in
// the water. held: grid vertices under what stands beside it (they give way by a little at most, and only right by its edge)
const BANK = 12, SHOULDER = 0.7;   // m the banks reach out; cells (with no vertex past the edge, a drop beside it would pull the road down with it)
export function levelAcross(D, roads, held, sites) {
  const { heights, res, cell: C, half: H } = D, N = res + 1, old = heights.slice(), at = ground(D, old).at;
  const best = new Float32Array(N * N).fill(Infinity), mid = new Float32Array(N * N), full = new Float32Array(N * N), sum = new Float32Array(N * N), share = new Float32Array(N * N);
  const free = (x, z) => sites.reduce((w, s) => Math.min(w, smoothstep(s.inner - 4, s.inner, Math.hypot(x - s.x, z - s.z))), 1);
  const decks = D.bridges.map(({ a, b }) => { const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz); return { x: a[0], z: a[1], ux: dx / L, uz: dz / L, L }; });
  const under = (x, z) => decks.some((q) => { const s = (x - q.x) * q.ux + (z - q.z) * q.uz; return s > 1 && s < q.L - 1 && Math.abs((x - q.x) * q.uz - (z - q.z) * q.ux) < 12; });
  // never up through a deck: at most its underside's height below it, and past its ends no higher than its own grade carried on
  const caps = D.bridges.map((br) => {
    const F = bridgeFrame(br), e = br.edge, n = e.length - 1, sec = F.L / n, out = (br.half ?? BRIDGE_HALF) + C * 1.5;
    return (x, z, h) => {
      const { t, w } = F.at(x, z), p = t < 0 ? -t * F.L : t > 1 ? (t - 1) * F.L : 0;
      if (w > out || p > 4.5) return h;
      return Math.min(h, (p === 0 ? F.y(t) - 0.06 : t < 0 ? e[0] + (e[0] - e[1]) / sec * p : e[n] + (e[n] - e[n - 1]) / sec * p) - 0.02 + 5 * smoothstep(2, 4.5, p));
    };
  });
  const others = D.roads.filter((r) => !r.path && !roads.includes(r)).flatMap((r) => r.pts), beside = (x, z) => others.some((p) => (p[0] - x) ** 2 + (p[1] - z) ** 2 < 16);
  for (const r of roads) {
    const { pts, wide } = r, y = pts.map(([x, z]) => at(x, z)), keep = pts.map((_, i) => i === 0 || i === pts.length - 1 || r.spans.some(([a, b]) => i >= a && i <= b)), near = new Map();
    r.spans.forEach(([a, b], j) => { const e = r.bridges[j]?.edge, br = r.bridges[j]; if (!e) return; const turned = Math.hypot(br.a[0] - pts[a][0], br.a[1] - pts[a][1]) > Math.hypot(br.b[0] - pts[a][0], br.b[1] - pts[a][1]); y[a] = Math.max(y[a], e[turned ? e.length - 1 : 0] - 0.05); y[b] = Math.max(y[b], e[turned ? 0 : e.length - 1] - 0.05); });   // (up to its bridges' decks)
    for (let pass = 0; pass < 4; pass++) for (let i = 1; i < pts.length - 1; i++) if (!keep[i]) y[i] = (y[i - 1] + 2 * y[i] + y[i + 1]) / 4;
    for (let i = 0; i + 1 < pts.length; i++) {
      if (r.spans.some(([a, b]) => i >= a && i < b) || Math.max(wide[i], wide[i + 1]) < ROAD_HALF + 0.05) continue;
      const [ax, az] = pts[i], dx = pts[i + 1][0] - ax, dz = pts[i + 1][1] - az, L2 = dx * dx + dz * dz || 1, m = Math.max(wide[i], wide[i + 1]) + BANK;
      const i0 = Math.max(0, Math.ceil((Math.min(ax, ax + dx) - m + H) / C)), i1 = Math.min(res, Math.floor((Math.max(ax, ax + dx) + m + H) / C));
      const j0 = Math.max(0, Math.ceil((Math.min(az, az + dz) - m + H) / C)), j1 = Math.min(res, Math.floor((Math.max(az, az + dz) + m + H) / C));
      for (let j = j0; j <= j1; j++) for (let k = i0; k <= i1; k++) {
        const x = -H + k * C, z = -H + j * C, t = clamp(((x - ax) * dx + (z - az) * dz) / L2, 0, 1), d = Math.hypot(ax + dx * t - x, az + dz * t - z), w = lerp(wide[i], wide[i + 1], t), o = j * N + k, was = near.get(o);
        if (!was || d < was.d) near.set(o, { d, off: d - w, y: lerp(y[i], y[i + 1], t), full: smoothstep(ROAD_HALF, ROAD_HALF + 0.8, w) });
      }
    }
    for (const [o, q] of near) {
      if (q.off < best[o]) { best[o] = q.off; mid[o] = q.y; full[o] = q.full; }
      const s = smoothstep(C * 1.5, 0, q.off) / (q.d * q.d + 0.5);
      sum[o] += q.y * s; share[o] += s;
    }
  }
  for (let j = 0; j < N; j++) for (let k = 0; k < N; k++) {
    const o = j * N + k, off = best[o], x = -H + k * C, z = -H + j * C;
    if (off > BANK || under(x, z)) continue;
    const h0 = old[o], y = share[o] > 0 ? sum[o] / share[o] : mid[o], out = Math.max(0, off - C * SHOULDER);
    if (h0 < 0.3 || y < 0.3 || (held[o] && out > 0)) continue;
    const up = out && beside(x, z) ? 0.2 : 0;   // (a road that joins it from the side climbs to it gently)
    let h = out === 0 ? y : h0 < y ? Math.max(h0, y - out * (up || Math.max(0.6, (y - h0) / 7))) : Math.min(h0, y + out * (up || Math.max(0.8, (h0 - y) / 7)));
    if (held[o] && off > 0) h = clamp(h, h0 - 0.35, h0 + 0.35);
    h = lerp(h0, h, full[o] * free(x, z));
    if (h > h0) for (const cap of caps) h = Math.max(h0, cap(x, z, h));
    heights[o] = h;
  }
}

// how far to each side of a wide road the ground is level with its middle (UNEVEN at most), at each of its points: the narrower side's
const UNEVEN = 0.45;
export function levelTo(D, r) {
  const { pts, wide } = r, at = ground(D).at;
  return pts.map(([x, z], i) => {
    if (r.spans.some(([a, b]) => i >= a && i <= b)) return wide[i];
    const [ax, az] = pts[Math.max(0, i - 1)], [bx, bz] = pts[Math.min(pts.length - 1, i + 1)], L = Math.hypot(bx - ax, bz - az) || 1, ux = (bz - az) / L, uz = (ax - bx) / L, y = at(x, z);
    for (let s = ROAD_HALF; s < wide[i] - 0.2; s += 0.4) if (Math.max(Math.abs(at(x + ux * s, z + uz * s) - y), Math.abs(at(x - ux * s, z - uz * s) - y)) > UNEVEN) return Math.max(ROAD_HALF, s - 0.4);
    return wide[i];
  });
}

// A road that follows the lie of the land: the generator's router (contourRoute) from each control point to the next, the legs
// joined and thinned (Douglas-Peucker, 1.5 m) into control points the road's spline runs through. D: { size, half,
// playBound, res, cell, heights, seed, biome }. Run once, as the road is laid (model.js): the road keeps the points.
export function followLand(D, ctrl, maxPts = 60) {
  const land = landOf(D), path = [ctrl[0].slice()];
  for (let k = 1; k < ctrl.length; k++) {
    const leg = contourRoute(land, ...ctrl[k - 1], ...ctrl[k]);
    if (leg.length < 2) throw new Error('no way along the land between two of its points');
    path.push(...leg.slice(1, -1), ctrl[k].slice());
  }
  for (let tol = 1.5; ; tol *= 1.5) { const out = thin(path, tol); if (out.length <= maxPts) return out; }
}
function thin(pts, tol) {
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const walk = (a, b) => {
    const [ax, az] = pts[a], [bx, bz] = pts[b], dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz) || 1;
    let far = -1, fd = tol;
    for (let i = a + 1; i < b; i++) { const d = Math.abs((pts[i][0] - ax) * dz - (pts[i][1] - az) * dx) / L; if (d > fd) { fd = d; far = i; } }
    if (far >= 0) { keep[far] = 1; walk(a, far); walk(far, b); }
  };
  walk(0, pts.length - 1);
  return pts.filter((_, i) => keep[i]).map((p) => [Math.round(p[0] * 100) / 100, Math.round(p[1] * 100) / 100]);
}
