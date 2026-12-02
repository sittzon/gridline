// The hydro dam on the alpine maps (DAM): a concrete gravity dam closing the valley just past the combat area behind
// one HQ, its reservoir behind it, a spillway over its deepest part and a powerhouse at its foot. A showpiece: scenery
// only, nothing collides with it, the server never thinks about it.
//
// Where it stands is worked out from the map alone (damSite), so every client puts it in the same place: the valley
// runs through both HQs on every alpine map and on out past the map's edge into the land beyond (the skirt carries
// the generator's own terrain on), where its cross-section across the HQs' line is a floor 5-15 m up between walls of
// 80-110 m. The dam stands where that's narrowest for its height, `d0`-`d1` m past the edge.

import { farGround } from './skirt.js';

// d0 / d1 / step: how far past the map's edge it may stand (m); H: its height over the valley floor, the tallest that
// fits in wMax m of crest; block: the wall's sections (m along the crest), keyed `key` m into the slopes at each end;
// its toe at least `clear` m past the combat area's line, its crest wMin-wMax m long; spill: how many sections over the deepest part are the spillway; lake: how far the reservoir runs back, `down` m
// under the crest (lakeCells: `cell` m cells, out to `reach` m behind it and `wide` m either side); the powerhouse
// `foot` m out from the dam's toe and `houseOff` m to the side of the spillway, where the ground under it is flattest
export const DAM = { houseOff: [35, 80], cell: 20, reach: 1200, wide: 700, d0: 40, d1: 140, step: 10, H: [42, 80], wMin: 140, wMax: 330, clear: 20, block: 20, key: 30, spill: 3, lake: 420, down: 3, foot: 14, slope: 0.75, crestW: 9 };

// -> null (not an alpine map), or { side, x (the upstream face's, world), yaw, floor, crest, zL, zR (the crest's ends,
// world z), blocks: [{ z, spill }], deepZ, lake: { x0, x1, z0, z1, y }, house: { x, y, z } }
export function damSite(map) {
  if (!/^alpine/.test(map.biome || '') || !map.hqs || !map.skirt) return null;
  const lim = map.half + map.skirt.width - 6;
  let best = null;
  for (const side of [1, -1]) {
    const hq = map.hqs.reduce((a, h) => (h.x * side > a.x * side ? h : a));   // (the HQ on this side)
    for (let d = DAM.d0; d <= DAM.d1; d += DAM.step) {
      const x = side * (map.half + d);
      // the valley's floor across the HQs' line: the lowest ground within 220 m of this side's HQ
      let fz = hq.z, floor = Infinity;
      for (let z = Math.max(-lim, hq.z - 220); z <= Math.min(lim, hq.z + 220); z += 5) { const h = map.heightAt(x, z); if (h < floor) { floor = h; fz = z; } }
      for (let H = DAM.H[1]; H >= DAM.H[0]; H -= 2) {
        const crest = floor + H, wall = (dir) => { for (let z = fz; Math.abs(z) <= lim; z += dir * 5) if (map.heightAt(x, z) >= crest) return z; return null; };
        const zL = wall(-1), zR = wall(1);
        if (zL === null || zR === null || zR - zL > DAM.wMax) continue;
        if (zR - zL < DAM.wMin) break;   // (a slot, not a valley: lower only narrows it)
        if (Math.abs(x) - (DAM.crestW + DAM.slope * (H - 6)) < (map.playBound ?? map.half) + DAM.clear) continue;   // (its toe stays out past the combat area's line)
        const score = H * 4 - (zR - zL) * 0.3 - d * 0.15;   // (tall, narrow, near the map)
        if (!best || score > best.score) best = { score, side, x, floor, crest, zL, zR, fz };
        break;   // (the tallest that fits here)
      }
    }
  }
  if (!best) return null;
  const { side, x, floor, crest, fz } = best;
  // the wall's sections along the crest, keyed into the slopes at each end; the spillway over the deepest
  const z0 = best.zL - DAM.key, z1 = best.zR + DAM.key, n = Math.ceil((z1 - z0) / DAM.block), zs = (z0 + z1) / 2;
  const blocks = [];
  for (let i = 0; i < n; i++) blocks.push({ z: zs + (i - (n - 1) / 2) * DAM.block, spill: false });
  const deep = blocks.reduce((a, b, i) => (Math.abs(b.z - fz) < Math.abs(blocks[a].z - fz) ? i : a), 0);
  for (let k = -((DAM.spill - 1) >> 1); k <= (DAM.spill >> 1); k++) if (blocks[deep + k]) blocks[deep + k].spill = true;
  // the toe: where the downstream face meets the floor, toward the map (-side in x)
  const toe = DAM.crestW + DAM.slope * (crest - floor - 6);
  // the powerhouse at the foot, beside the spillway (not under its water): to whichever side the floor is lower, set
  // down on the lowest ground under its footprint (46 m along the valley's width, 22 m deep) so no corner hangs in the air
  const hx = x - side * (toe + DAM.foot);
  const under = (z) => [-23, 0, 23].flatMap((dz) => [-11, 0, 11].map((dx) => map.heightAt(hx + dx, z + dz)));
  const groundAt = (z) => Math.min(...under(z));
  let hz = blocks[deep].z + DAM.houseOff[0], spread = Infinity;   // (the flattest spot either side, houseOff[0]-[1] m off the spillway)
  for (let off = DAM.houseOff[0]; off <= DAM.houseOff[1]; off += 5) for (const sgn of [-1, 1]) {
    const z = blocks[deep].z + sgn * off, g = under(z), r = Math.max(...g) - Math.min(...g) + off * 0.02;
    if (r < spread) { spread = r; hz = z; }
  }
  return {
    side, x, yaw: -side * Math.PI / 2, floor, crest, zL: z0, zR: z1, blocks, deepZ: blocks[deep].z,
    lake: { x0: x, x1: x + side * DAM.lake, z0: z0 - 20, z1: z1 + 20, y: crest - DAM.down },
    house: { x: hx, y: groundAt(hz), z: hz },
  };
}

// whether (x, z) lies under the dam or its reservoir: the land past the edge's trees there are taken away
export function damCovers(D, x, z, pad = 6) {
  const lx0 = Math.min(D.lake.x0, D.lake.x1), lx1 = Math.max(D.lake.x0, D.lake.x1);
  const toeX = D.x - D.side * (DAM.crestW + DAM.slope * (D.crest - D.floor) + DAM.foot + 30);   // (the dam's footprint and the powerhouse's yard)
  const ax0 = Math.min(lx0, toeX), ax1 = Math.max(lx1, toeX);
  return x > ax0 - pad && x < ax1 + pad && z > D.lake.z0 - pad && z < D.lake.z1 + pad;
}

// The reservoir's water: every `cell` m cell behind the dam whose ground, as the renderer draws it (farGround: past the
// skirt its edge eased toward a level), dips under the water line, flooded out from the dam's upstream face - so the
// slopes cut its shore and, where the far land is low, it runs on out into the haze. Each row's runs of cells come back
// as one strip: [{ x0, x1, z0, z1 }] (world), and the water's height in D.lake.y
export function lakeStrips(map, D) {
  const C = DAM.cell, nx = Math.ceil(DAM.reach / C), nz = Math.ceil(2 * DAM.wide / C), y = D.lake.y;
  // the skirt edge's mean height, as the renderer's ring has it (skirtHeights' level past the skirt)
  const E = map.half + map.skirt.width;
  let mean = 0, n = 0;
  for (let u = -E; u < E; u += 10) for (const [x, z] of [[u, -E], [E, u], [-u, E], [-E, -u]]) { mean += map.heightAt(x, z); n++; }
  mean /= n;
  const wx = (i) => D.x + D.side * i * C, wz = (j) => -DAM.wide + j * C;   // (cell i, j's near corner)
  const wet = new Uint8Array(nx * nz), seen = new Uint8Array(nx * nz), under = (i, j) => {
    const x0 = wx(i), x1 = wx(i + 1), z0 = wz(j), z1 = wz(j + 1);
    return Math.min(farGround(map, x0, z0, mean), farGround(map, x1, z0, mean), farGround(map, x0, z1, mean), farGround(map, x1, z1, mean),
      farGround(map, (x0 + x1) / 2, (z0 + z1) / 2, mean)) < y;
  };
  const q = [];
  for (let j = 0; j < nz; j++) if (wz(j + 1) > D.zL && wz(j) < D.zR) { q.push(j * nx); seen[j * nx] = 1; }   // (against the dam's face)
  while (q.length) {
    const k = q.pop(), i = k % nx, j = (k - i) / nx;
    if (!under(i, j)) continue;
    wet[k] = 1;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const a = i + di, b = j + dj, kk = b * nx + a;
      if (a < 0 || b < 0 || a >= nx || b >= nz || seen[kk]) continue;
      seen[kk] = 1; q.push(kk);
    }
  }
  const out = [];
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    if (!wet[j * nx + i]) continue;
    let e = i; while (e + 1 < nx && wet[j * nx + e + 1]) e++;
    const a = wx(i), b = wx(e + 1);
    out.push({ x0: Math.min(a, b), x1: Math.max(a, b), z0: wz(j), z1: wz(j + 1) });
    i = e;
  }
  return out;
}

// The dam's colliders (liveMap adds them, server and clients alike, after the map's own boxes: ghost landmarks the
// models draw over): its wall in 2 m layers, each out to the downstream face at its middle (within ~0.75 m of the
// sloped face), along the whole crest and down to below the valley's floor; the powerhouse as one box.
// -> [[x0, y0, z0, x1, y1, z1], ...]
export function damColliders(D) {
  const out = [], s = D.side, face = (depth) => DAM.crestW + DAM.slope * Math.max(0, depth - 6);
  for (let top = D.crest; top > D.floor - 4; top -= 2) {
    const z = face(D.crest - (top - 1));   // (out to the face at the layer's middle)
    const xa = D.x, xb = D.x - s * z;
    out.push([Math.min(xa, xb), top - 2, D.zL, Math.max(xa, xb), top, D.zR]);
  }
  const H = D.house;   // (46 m along the valley's width - world z - 22 m deep, 20.8 m tall)
  out.push([H.x - 11, H.y - 1, H.z - 23.5, H.x + 11, H.y + 20.8, H.z + 23.5]);
  return out;
}
