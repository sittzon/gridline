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
// (edgeSite; fixed by the oil field's export line where it has one: exportLine); foot: how far each part's foundation
// reaches under the lowest ground beneath it; HEAD: the tank farm's header pipe's height on its sleepers
export const REFINERY = {
  columns: [[-92, -12, 1], [-74, 12, 0.8], [-56, -8, 0.68]],
  spheres: [[-12, 26], [10, 26], [32, 26]],
  tanks: [[82, -20, 1], [120, -20, 1], [82, 22, 0.75], [114, 22, 0.75]],
  racks: [[-90, 0, 0], [-70, 0, 0], [-50, 0, 0], [-30, 0, 0], [-10, 0, 0], [10, 0, 0], [30, 0, 0], [50, 0, 0], [70, 0, 0]],
  inlet: [100, 16],   // where the oil field's export line comes in (from the map's side, +z) to the tank farm's header
  heater: [-24, -26], flare: [-128, -36],
  COL: [3.5, 58], SPH: [8.5, 12.5], TANK: [16, 15], HEAT: [28, 12, 14], FLARE: 75, HEAD: 1.1,
  d0: 100, d1: 200, step: 15, along: 150, foot: 2,   // (nearer than the power station: it stands half as tall)
};

// -> null (not the desert), or { side, x, z (its middle), yaw, parts: [{ kind, x, y (its foundation's foot), z, s
// (scale), foot (its plinth's), pr, ... } world], flame: [x, y, z] (the flare's tip), pipes (refineryPipes'), inlet: [x, y, z] (the export
// line's end) }
export function refinerySite(map) {
  if (map.biome !== 'desert' || !map.hqs || !map.skirt) return null;
  const R = REFINERY, ex = exportLine(map);
  // the end of the oil field's export line: on the side it leaves the map from, its middle set so the line arrives at the
  // inlet (local x = inlet[0]: world x = cx - side * lx). Without one, anywhere along the side away from the HQs
  const fix = ex ? { sides: [ex.side], cxs: [ex.x + ex.side * R.inlet[0]] } : {};
  const site = edgeSite(map, { d0: R.d0, d1: R.d1, step: R.step, along: R.along, hx: 140, hz: 50, ...fix });
  if (!site) return null;
  const { side, cx, cz, at, low, ground } = site, F = R.foot, parts = [];
  // each part stands on the highest ground under it (the dunes would bury it otherwise), on a concrete plinth down to
  // the lowest (`foot`): y is its model's foot (its own foundation F m tall), pr the plinth's half-size
  const high = (x, z, r) => { let m = -Infinity; for (let a = 0; a < 16; a++) for (const k of [0, 0.6, 1]) m = Math.max(m, ground(x + Math.cos(a / 16 * Math.PI * 2) * r * k, z + Math.sin(a / 16 * Math.PI * 2) * r * k)); return m; };
  const put = (kind, lx, lz, r, extra = {}) => { const [x, z] = at(lx, lz); parts.push({ kind, x, z, y: high(x, z, r) + 0.2 - F, foot: low(x, z, r) - F, pr: r, ...extra }); };
  for (const [lx, lz, s] of R.columns) put('column', lx, lz, R.COL[0] * s + 2, { s, r: R.COL[0] * s, h: R.COL[1] * s });
  for (const [lx, lz] of R.spheres) put('sphere', lx, lz, R.SPH[0], { s: 1, r: R.SPH[0], h: R.SPH[1] + R.SPH[0] });
  for (const [lx, lz, s] of R.tanks) put('tank', lx, lz, R.TANK[0] * s, { s, r: R.TANK[0] * s, h: R.TANK[1] * s });
  for (const [lx, lz, yaw] of R.racks) put('rack', lx, lz, 10, { s: 1, yaw });
  put('heater', R.heater[0], R.heater[1], Math.hypot(R.HEAT[0], R.HEAT[1]) / 2, { s: 1, L: R.HEAT[0], D: R.HEAT[1], h: R.HEAT[2] });
  put('flare', R.flare[0], R.flare[1], 4, { s: 1, h: R.FLARE });
  const fl = parts[parts.length - 1];
  const Q = { side, x: cx, z: cz, yaw: site.yaw, parts, flame: [fl.x, fl.y + F + R.FLARE + 1.5, fl.z] };
  // the pipes between the parts, in the world: each end's height off its anchor's ground (a part's foundation top, the
  // nearest rack section's, or the ground there)
  const base = (anchor, x, z) => {
    if (anchor === 'g') return high(x, z, 3);
    if (anchor === 'rack') return parts.filter((p) => p.kind === 'rack').reduce((a, p) => (Math.hypot(p.x - x, p.z - z) < Math.hypot(a.x - x, a.z - z) ? p : a)).y + F;
    const [kind, i] = anchor.split(':'), p = parts.filter((q) => q.kind === kind)[+(i || 0)];
    return p.y + F;
  };
  Q.pipes = refineryPipes((anchor, lx, lz) => { const [x, z] = at(lx, lz); return [x, base(anchor, x, z), z]; });
  { const [x, z] = at(R.inlet[0], R.inlet[1]); Q.inlet = [x, high(x, z, 3) + R.HEAD, z]; }   // (the export line's end: pipeOut in main.js stops here)
  return Q;
}

// The oil field's export line (shared/map.js buildOil: the header's capped end runs on out past the edge along z): the
// side it leaves from and its x. -> null, or { side, x }
export function exportLine(map) {
  const oils = Array.isArray(map.oil) ? map.oil : map.oil ? [map.oil] : [];
  for (const O of oils) {
    const H = O.pipes?.find((p) => p.cap), P = H?.pts;
    if (!P || P.length < 2) continue;
    const e = P[P.length - 1], f = P[P.length - 2], dx = e[0] - f[0], dz = e[2] - f[2];
    if (Math.abs(dz) > Math.abs(dx) && Math.abs(dz) > 0.5) return { side: Math.sign(dz), x: e[0] };
  }
  return null;
}

// The pipes between its parts: segments [x0, y0, z0, x1, y1, z1, r] from at(anchor, lx, lz) -> [x, ground y, z] for
// each end (its local place and what it rests on) plus that end's height over it. The rack's tiers (RL, RT), the tank
// farm's header on sleepers (HEAD); from the rack to each column, to the heater's front, under each gas sphere, to the
// flare's foot, down to the header and along it to every tank, and the inlet's spur from the export line to the header
export function refineryPipes(at) {
  const R = REFINERY, RL = 6.6, RT = 9.8, HD = R.HEAD, out = [];
  const seg = (a, b, r) => { const p = at(a[0], a[1], a[3]), q = at(b[0], b[1], b[3]); out.push([p[0], p[1] + a[2], p[2], q[0], q[1] + b[2], q[2], r]); };
  R.columns.forEach(([lx, lz, s], i) => { const k = Math.sign(lz); seg(['rack', lx, RT, k * 3], [`column:${i}`, lx, RT, lz - k * (R.COL[0] * s + 0.2)], 0.4); });
  seg(['rack', R.heater[0], RL, -3], ['heater', R.heater[0], RL, R.heater[1] + R.HEAT[1] / 2 + 0.2], 0.45);
  R.spheres.forEach(([lx, lz], i) => { seg(['rack', lx, RL, 3], ['rack', lx, 3.2, 3], 0.35); seg(['rack', lx, 3.2, 3], [`sphere:${i}`, lx, 3.2, lz], 0.35); });
  seg(['rack', -100, RT, -3], ['flare', R.flare[0] + 1.5, RT, -3], 0.4); seg(['flare', R.flare[0] + 1.5, RT, -3], ['flare', R.flare[0] + 1.5, RT, R.flare[1] + 1.5], 0.4);
  seg(['rack', 80, RL, 0], ['g', 80, HD, 0], 0.5);
  seg(['g', 80, HD, 0], ['g', 124, HD, 0], 0.5);   // the header along the tank farm
  R.tanks.forEach(([lx, lz, s], i) => { const k = Math.sign(lz); seg(['g', lx, HD, 0], [`tank:${i}`, lx, HD, lz - k * (R.TANK[0] * s + 0.2)], 0.4); });
  seg(['g', R.inlet[0], HD, R.inlet[1]], ['g', R.inlet[0], HD, 0], 0.5);   // the inlet's spur
  seg(['g', R.inlet[0], HD, 8], ['g', R.inlet[0], HD + 1.6, 8], 0.55);     // its valve
  return out;
}

// the matrix that stretches the unit cylinder (the renderer's CYL: round its local Z, -0.5..0.5, radius 0.5) along a
// segment: the pipes' and plinths' draws
export function cylMatrix(out, x0, y0, z0, x1, y1, z1, r) {
  const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0, L = Math.hypot(dx, dy, dz) || 1e-3, ux = dx / L, uy = dy / L, uz = dz / L;
  const ax = Math.abs(uy) < 0.9 ? 0 : 1, ay = Math.abs(uy) < 0.9 ? 1 : 0;   // (a helper axis off the segment's)
  let xx = ay * uz, xy = -ax * uz, xz = ax * uy - ay * ux; const xl = Math.hypot(xx, xy, xz) || 1; xx /= xl; xy /= xl; xz /= xl;
  const yx = uy * xz - uz * xy, yy = uz * xx - ux * xz, yz = ux * xy - uy * xx, d = 2 * r;
  out[0] = xx * d; out[1] = xy * d; out[2] = xz * d; out[3] = 0; out[4] = yx * d; out[5] = yy * d; out[6] = yz * d; out[7] = 0;
  out[8] = dx; out[9] = dy; out[10] = dz; out[11] = 0; out[12] = (x0 + x1) / 2; out[13] = (y0 + y1) / 2; out[14] = (z0 + z1) / 2; out[15] = 1;
  return out;
}

// its colliders (liveMap adds them): each column, sphere, tank, the heater and the flare stack as a box inside it; the
// pipe racks are left open. -> [[x0, y0, z0, x1, y1, z1], ...]
export function refineryColliders(Q) {
  const out = [], F = REFINERY.foot;
  for (const p of Q.parts) {
    if (p.kind === 'rack') continue;
    if (p.kind === 'heater') { const a = p.L / 2, b = p.D / 2; out.push([p.x - a, p.foot, p.z - b, p.x + a, p.y + F + p.h, p.z + b]); continue; }   // (its length along the side: world x)
    const r = p.kind === 'flare' ? 1.4 : p.r * 0.85, y0 = p.kind === 'sphere' ? p.y + F + p.h - 2 * p.r : p.foot;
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
