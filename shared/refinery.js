// The oil refinery on the desert maps (REFINERY): distillation columns ringed with platforms, spherical gas tanks on
// legs, big storage tanks, pipe racks between them, a process heater with its stacks, and a flare stack burning at the
// top, out past the combat area on one side away from the HQs. A showpiece, as the countryside's power station
// (shared/plant.js, whose edgeSite places it): drawn by the clients from its models, solid (liveMap adds its colliders),
// otherwise the server never thinks about it.

import { edgeSite } from './plant.js';

// layout in its frame (x along the map's side, z toward the map), metres; each kind is one model drawn at a scale:
// columns [x, z, scale] of a 3.5 m by 58 m column; spheres [x, z] (8.5 m, their middles 12.5 m up); tanks [x, z, scale]
// of a 16 m by 15 m tank; racks [x, z, yaw] of a 20 m pipe rack section; the heater [x, z] (28 x 12 x 14 m, two 34 m
// stacks); the flare [x, z] (a 75 m stack, its flame at the top). d0 / d1 / step / along: where its middle may stand
// (edgeSite); foot: how far each part's foundation reaches under the lowest ground beneath it
export const REFINERY = {
  columns: [[-92, -12, 1], [-74, 12, 0.8], [-56, -8, 0.68]],
  spheres: [[-12, 26], [10, 26], [32, 26]],
  tanks: [[82, -20, 1], [120, -20, 1], [82, 22, 0.75], [114, 22, 0.75]],
  racks: [[-60, 0, 0], [-40, 0, 0], [-20, 0, 0], [0, 0, 0], [20, 0, 0], [40, 0, 0], [60, 0, 0]],
  heater: [-24, -26], flare: [-128, -36],
  COL: [3.5, 58], SPH: [8.5, 12.5], TANK: [16, 15], HEAT: [28, 12, 14], FLARE: 75,
  d0: 100, d1: 200, step: 15, along: 150, foot: 2,   // (nearer than the power station: it stands half as tall)
};

// -> null (not the desert), or { side, x, z (its middle), yaw, parts: [{ kind, x, y (its foundation's foot), z, s
// (scale), ... } world], flame: [x, y, z] (the flare's tip) }
export function refinerySite(map) {
  if (map.biome !== 'desert' || !map.hqs || !map.skirt) return null;
  const R = REFINERY, site = edgeSite(map, { d0: R.d0, d1: R.d1, step: R.step, along: R.along, hx: 140, hz: 50 });
  if (!site) return null;
  const { side, cx, cz, at, low } = site, F = R.foot, parts = [];
  const put = (kind, lx, lz, r, extra = {}) => { const [x, z] = at(lx, lz); parts.push({ kind, x, z, y: low(x, z, r) - F, ...extra }); };
  for (const [lx, lz, s] of R.columns) put('column', lx, lz, R.COL[0] * s + 2, { s, r: R.COL[0] * s, h: R.COL[1] * s });
  for (const [lx, lz] of R.spheres) put('sphere', lx, lz, R.SPH[0], { s: 1, r: R.SPH[0], h: R.SPH[1] + R.SPH[0] });
  for (const [lx, lz, s] of R.tanks) put('tank', lx, lz, R.TANK[0] * s, { s, r: R.TANK[0] * s, h: R.TANK[1] * s });
  for (const [lx, lz, yaw] of R.racks) put('rack', lx, lz, 10, { s: 1, yaw });
  put('heater', R.heater[0], R.heater[1], Math.hypot(R.HEAT[0], R.HEAT[1]) / 2, { s: 1, L: R.HEAT[0], D: R.HEAT[1], h: R.HEAT[2] });
  put('flare', R.flare[0], R.flare[1], 4, { s: 1, h: R.FLARE });
  const fl = parts[parts.length - 1];
  return { side, x: cx, z: cz, yaw: site.yaw, parts, flame: [fl.x, fl.y + F + R.FLARE + 1.5, fl.z] };
}

// its colliders (liveMap adds them): each column, sphere, tank, the heater and the flare stack as a box inside it; the
// pipe racks are left open. -> [[x0, y0, z0, x1, y1, z1], ...]
export function refineryColliders(Q) {
  const out = [], F = REFINERY.foot;
  for (const p of Q.parts) {
    if (p.kind === 'rack') continue;
    if (p.kind === 'heater') { const a = p.L / 2, b = p.D / 2; out.push([p.x - a, p.y, p.z - b, p.x + a, p.y + F + p.h, p.z + b]); continue; }   // (its length along the side: world x)
    const r = p.kind === 'flare' ? 1.4 : p.r * 0.85, y0 = p.kind === 'sphere' ? p.y + F + p.h - 2 * p.r : p.y;
    out.push([p.x - r, y0, p.z - r, p.x + r, p.y + F + p.h, p.z + r]);
  }
  return out;
}

// whether (x, z) lies on its footprint: the land past the edge's trees (palms, scrub) there are taken away
export function refineryCovers(Q, x, z, pad = 6) {
  for (const p of Q.parts) {
    const r = p.kind === 'rack' ? 11 : p.kind === 'heater' ? Math.hypot(p.L, p.D) / 2 : p.kind === 'flare' ? 4 : p.r;
    if (Math.hypot(x - p.x, z - p.z) < r + pad) return true;
  }
  return false;
}
