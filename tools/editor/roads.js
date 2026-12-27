// The ground and the roads: brush strokes, new roads (graded, bridged where they cross water) and bot paths, and
// roads taken away. The router, the grader and the bridge builder are the generator's own (shared/gen/roads.js), over
// map data, so a new road or bridge is the same thing to the game as a generated one.
import { contourRoute, gradeRoads, buildBridges, widenBridge, bridgeFrame, bridgeFlare } from '../../shared/gen/roads.js';
import { BRIDGE_HALF } from '../../shared/map.js';
import { smoothstep } from '../../fieldkit/core/math.js';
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
