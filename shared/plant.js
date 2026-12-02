// The power station on the countryside maps (PLANT): two hyperbolic cooling towers breathing steam, a turbine hall
// and a banded chimney, out past the combat area on one side away from the HQs. A showpiece: drawn by the clients
// from its models; solid (liveMap adds its colliders, as the alpine dam's); the server never thinks about it otherwise.
//
// Where it stands is worked out from the map alone (plantSite): along the side away from the HQs (they keep their x
// halves), the footprint over the flattest dry ground `d0`-`d1` m past the combat area's line. Each structure stands on
// a foundation reaching down to the lowest ground under it (the land past the edge is the generator's, not levelled;
// out past the skirt the ground as the renderer draws it, farGround, eased toward a level).

// layout in the station's frame (x along the map's side, z toward the map: -z away), metres: the towers (x, z, base
// radius, throat radius at `throat` of the height, top radius, height), the turbine hall (x, z, length, depth, height),
// the chimney (x, z, base radius, top radius, height); d0 / d1 / step: where its middle may stand past the line (m),
// along the side within `along` of the middle (out at 140+ m: nearer, its 110 m towers dwarfed the fighting); scale: the
// whole station drawn at this size (the models are a real station's)
import { farGround } from './skirt.js';

export const PLANT = {
  scale: 1,
  towers: [[-95, 0, 38, 24, 27, 110], [-5, 0, 38, 24, 27, 110]], throat: 0.78,
  hall: [78, 0, 64, 30, 34], chimney: [128, -14, 6, 3.6, 150],
  d0: 140, d1: 230, step: 15, along: 150, foot: 3,
};

// A site for a showpiece out past the combat area (the power station's; the desert's refinery too, shared/refinery.js):
// along the side away from the HQs (they keep their x halves), its footprint (hx by hz m either side of its middle)
// over the flattest dry ground d0-d1 m past the combat area's line, within `along` m of the middle along the side.
// -> null, or { side, cx, cz, at(lx, lz) -> [x, z] (its frame: local x along the side, world x * -side, so it reads the
// same way round from the map; local +z toward the map), low(x, z, r) (the lowest ground in r m), yaw (mat4.compose's
// for that frame) }. The ground is as drawn: past the skirt its edge eased toward the mean of its outer loop (farGround)
export function edgeSite(map, { d0, d1, step, along, hx, hz, sides = [1, -1], cxs = null }) {   // (sides / cxs: only those - the refinery's, where the oil field's export line leaves)
  const pb = map.playBound ?? map.half;
  const E = map.half + map.skirt.width;
  let mean = 0, n0 = 0;
  for (let u = -E; u < E; u += 10) for (const [x, z] of [[u, -E], [E, u], [-u, E], [-E, -u]]) { mean += map.heightAt(x, z); n0++; }
  mean /= n0;
  const ground = (x, z) => farGround(map, x, z, mean);
  let best = null;
  const mids = cxs || Array.from({ length: Math.floor(2 * along / 25) + 1 }, (_, i) => -along + i * 25);
  for (const side of sides) {
    for (const cx of mids) for (let d = d0; d <= d1; d += step) {
      const cz = side * (pb + d);
      let lo = Infinity, hi = -Infinity, wet = 0, n = 0;
      for (let x = cx - hx; x <= cx + hx; x += 10) for (let z = cz - hz; z <= cz + hz; z += 10) { const h = ground(x, z); n++; if (h < 0.3) { wet++; continue; } lo = Math.min(lo, h); hi = Math.max(hi, h); }
      if (wet / n > 0.15) continue;   // (not over a river or lake carried out past the edge)
      const score = (hi - lo) + wet / n * 60 + d * 0.04 + Math.abs(cx) * 0.01;   // (flat and dry; near the line and the middle)
      if (!best || score < best.score) best = { score, side, cx, cz };
    }
  }
  if (!best) return null;
  const { side, cx, cz } = best;
  const low = (x, z, r) => { let m = Infinity; for (let a = 0; a < 16; a++) for (const k of [0, 0.6, 1]) m = Math.min(m, ground(x + Math.cos(a / 16 * Math.PI * 2) * r * k, z + Math.sin(a / 16 * Math.PI * 2) * r * k)); return m; };
  return { side, cx, cz, at: (lx, lz) => [cx - side * lx, cz - side * lz], low, ground, yaw: side > 0 ? Math.PI : 0 };
}

// -> null (not the countryside), or { side, x, z (its middle), yaw, scale, parts: [{ kind, x, y (its foundation's
// foot), z, ... } world] }
export function plantSite(map) {
  if (map.biome !== 'countryside' || !map.hqs || !map.skirt) return null;
  const S = PLANT.scale, F = PLANT.foot * S;
  const site = edgeSite(map, { d0: PLANT.d0, d1: PLANT.d1, step: PLANT.step, along: PLANT.along, hx: 140 * S, hz: 50 * S });
  if (!site) return null;
  const { side, cx, cz, at, low } = site;
  const parts = [];
  for (const [lx, lz, r0, r1, r2, h] of PLANT.towers) { const [x, z] = at(lx * S, lz * S); parts.push({ kind: 'tower', x, z, y: low(x, z, r0 * S) - F, r0: r0 * S, r1: r1 * S, r2: r2 * S, h: h * S }); }
  { const [lx, lz, L, D, H] = PLANT.hall, [x, z] = at(lx * S, lz * S); parts.push({ kind: 'hall', x, z, y: low(x, z, Math.hypot(L, D) / 2 * S) - F, L: L * S, D: D * S, H: H * S }); }
  { const [lx, lz, r0, r1, h] = PLANT.chimney, [x, z] = at(lx * S, lz * S); parts.push({ kind: 'chimney', x, z, y: low(x, z, (r0 + 4) * S) - F, r0: r0 * S, r1: r1 * S, h: h * S }); }
  return { side, x: cx, z: cz, yaw: site.yaw, scale: S, parts };   // (yaw: its +z toward the map, its +x as at() lays it out - mat4.compose's)
}

// The station's colliders (liveMap adds them, as the dam's): each tower as three boxes inside its shell up its height,
// the hall and the chimney as one each. -> [[x0, y0, z0, x1, y1, z1], ...]
export function plantColliders(P) {
  const out = [];
  for (const p of P.parts) {
    if (p.kind === 'tower') {
      const H = p.h + PLANT.foot * P.scale;
      for (const [f0, f1, r] of [[0, 0.4, p.r0 * 0.82], [0.4, 0.8, p.r1 * 0.95], [0.8, 1, p.r2 * 0.85]]) out.push([p.x - r, p.y + H * f0, p.z - r, p.x + r, p.y + H * f1, p.z + r]);
    } else if (p.kind === 'hall') {
      const hx = p.L / 2, hz = p.D / 2;   // (the hall's length along the side: world x)
      out.push([p.x - hx, p.y, p.z - hz, p.x + hx, p.y + p.H + PLANT.foot * P.scale, p.z + hz]);
    } else {
      const r = p.r0 * 0.9;
      out.push([p.x - r, p.y, p.z - r, p.x + r, p.y + p.h + PLANT.foot * P.scale, p.z + r]);
    }
  }
  return out;
}

// whether (x, z) lies on its footprint: the land past the edge's trees there are taken away
export function plantCovers(P, x, z, pad = 8) {
  for (const p of P.parts) {
    const r = p.kind === 'tower' ? p.r0 : p.kind === 'hall' ? Math.hypot(p.L, p.D) / 2 : p.r0 + 6;
    if (Math.hypot(x - p.x, z - p.z) < r + pad) return true;
  }
  return false;
}
