// The ground and the roads: brush strokes, new roads (graded, bridged where they cross water) and bot paths, and
// roads taken away. The router, the grader and the bridge builder are the generator's own (shared/gen/roads.js), over
// map data, so a new road or bridge is the same thing to the game as a generated one.
import { contourRoute, gradeRoads, buildBridges } from '../../shared/gen/roads.js';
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
