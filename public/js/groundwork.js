// What the ground is drawn from, worked out of a map's data into plain arrays: the terrain mesh's vertices, the ring of land past its edge
// (shared/skirt.js) and where trees and bushes stand over it. ~40 ms on an M1 Pro at every change of map, several times that on a
// phone, so roadtex-worker.js does it as the map file arrives and the renderer takes what's ready (Renderer.groundJob); without it, and
// for a crater, the renderer calls the same functions. No imports (see roadtex-worker.js).
//
// G, throughout: { heights, size, res, half, skirt, heightAt } - a live map, or the file's data with groundOf's heightAt.

// ---- where the vegetation stands: r conifer canopy, g broadleaf canopy, b bushes, S texels a side over `size` m about the middle ----
export const canopyTexels = (size) => Math.min(1280, Math.round(512 * size / 400 / 16) * 16);   // (~0.8 m a texel)
// rim: texels left empty round the edge (a texture whose edge is carried on out)
export function canopy(S, size, trees, bushes = [], rim = 0) {
  const acc = new Float32Array(S * S * 3), k = S / size, half = size / 2, top = S - 1 - rim;
  const splat = (x, z, r, ch, w) => {
    const cx = (x + half) * k - 0.5, cz = (z + half) * k - 0.5, R = r * k, q = w / (R * R);
    const i0 = Math.max(rim, Math.ceil(cx - R)), i1 = Math.min(top, Math.floor(cx + R)), j1 = Math.min(top, Math.floor(cz + R));
    for (let j = Math.max(rim, Math.ceil(cz - R)); j <= j1; j++) {
      const dz = j - cz, a = w - dz * dz * q;
      for (let i = i0, o = (j * S + i0) * 3 + ch; i <= i1; i++, o += 3) { const dx = i - cx, v = a - dx * dx * q; if (v > 0) acc[o] += v; }
    }
  };
  for (const t of trees) splat(t.x, t.z, t.r * 1.35, t.type === 0 ? 0 : 1, 1);
  for (const b of bushes) splat(b.x, b.z, b.r * 1.2, 2, 0.8);
  const out = new Uint8Array(S * S * 4);
  for (let i = 0, a = 0, o = 0; i < S * S; i++, a += 3, o += 4) {
    out[o] = Math.min(255, acc[a] * 255); out[o + 1] = Math.min(255, acc[a + 1] * 255); out[o + 2] = Math.min(255, acc[a + 2] * 255); out[o + 3] = 255;
  }
  return out;
}

// ---- the terrain mesh: a vertex a height sample, its place and normal (6 floats) ----
export const terrainVerts = (G) => writeVerts(G, new Float32Array((G.res + 1) ** 2 * 6), 0, 0, G.res, G.res);
// the samples i0..i1 by j0..j1 written (again) into V
export function writeVerts(G, V, i0, j0, i1, j1) {
  const N = G.res + 1, H = G.heights, cell = G.size / G.res, half = G.size / 2, ny = 2 * cell;
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const o = j * N + i, k = o * 6, x = -half + i * cell, z = -half + j * cell, edge = i === 0 || j === 0 || i === N - 1 || j === N - 1;
    let hl, hr, hd, hu;
    // (at the edge its neighbours are out on the skirt: the ring's own normals there are worked out the same way)
    if (edge && G.skirt) { hl = G.heightAt(x - cell, z); hr = G.heightAt(x + cell, z); hd = G.heightAt(x, z - cell); hu = G.heightAt(x, z + cell); }
    else { hl = H[i ? o - 1 : o]; hr = H[i < N - 1 ? o + 1 : o]; hd = H[j ? o - N : o]; hu = H[j < N - 1 ? o + N : o]; }
    const nx = hl - hr, nz = hd - hu, l = Math.sqrt(nx * nx + ny * ny + nz * nz);
    V[k] = x; V[k + 1] = H[o]; V[k + 2] = z; V[k + 3] = nx / l; V[k + 4] = ny / l; V[k + 5] = nz / l;
  }
  return V;
}

// ---- the ring of land past the edge ----
// Square loops out from the map's edge: the first on the edge itself with the terrain's own vertices, then every 5 m to 40 m out, every
// 10 m to the skirt's edge, and `wide` ones on to the horizon (ringLoops), zipped loop to loop so it meets the terrain without a crack.
// -> { verts (as the terrain's), ib, sectors ({ off, count } in ib and a bounding sphere, 16 round the middle), loops ({ d, idx }) },
// its heights still to come (ringHeights)
export function ringMesh(G, wide) {
  const half = G.half, W = G.skirt.width, ds = [[0, G.size / G.res]];
  for (let d = 5; d <= 40; d += 5) ds.push([d, 5]);
  for (let d = 50; d <= W; d += 10) ds.push([d, 10]);
  for (const [d, sp] of wide.slice(1)) ds.push([d, sp]);
  const loops = [], pos = [];
  for (const [d, sp] of ds) {
    const r = half + d, m = Math.max(1, Math.round((2 * r) / sp)), idx = new Uint32Array(4 * m);
    for (let k = 0; k < 4 * m; k++) {
      const side = Math.floor(k / m), u = -r + ((k % m) / m) * 2 * r;
      idx[k] = pos.length / 2;
      if (side === 0) pos.push(u, -r); else if (side === 1) pos.push(r, u); else if (side === 2) pos.push(-u, r); else pos.push(-r, -u);
    }
    loops.push({ d, idx });
  }
  const tris = [];
  for (let l = 0; l + 1 < loops.length; l++) {   // zip: walk both loops by their share of the way round
    const A = loops[l].idx, B = loops[l + 1].idx, nA = A.length, nB = B.length;
    let i = 0, j = 0;
    while (i < nA || j < nB) {
      const ta = i < nA ? (i + 1) / nA : Infinity, tb = j < nB ? (j + 1) / nB : Infinity, a0 = A[i % nA], b0 = B[j % nB];
      if (ta <= tb) { tris.push(a0, A[(i + 1) % nA], b0); i++; } else { tris.push(a0, B[(j + 1) % nB], b0); j++; }
    }
  }
  const nv = pos.length / 2, verts = new Float32Array(nv * 6);
  for (let v = 0; v < nv; v++) { verts[v * 6] = pos[v * 2]; verts[v * 6 + 2] = pos[v * 2 + 1]; }
  // facing up (front faces as the terrain's), in sectors round the middle for culling
  const SEC = 16, bySec = Array.from({ length: SEC }, () => []);
  for (let k = 0; k < tris.length; k += 3) {
    const a = tris[k], b = tris[k + 1], c = tris[k + 2], ax = pos[a * 2], az = pos[a * 2 + 1];
    const ux = pos[b * 2] - ax, uz = pos[b * 2 + 1] - az, vx = pos[c * 2] - ax, vz = pos[c * 2 + 1] - az, up = uz * vx - ux * vz > 0;
    const cx = (ax + pos[b * 2] + pos[c * 2]) / 3, cz = (az + pos[b * 2 + 1] + pos[c * 2 + 1]) / 3;
    bySec[Math.min(SEC - 1, Math.floor(((Math.atan2(cz, cx) / (2 * Math.PI)) + 0.5) * SEC))].push(a, up ? b : c, up ? c : b);
  }
  const ib = new Uint32Array(tris.length), sectors = [];
  let o = 0;
  for (const list of bySec) { sectors.push({ off: o, count: list.length, x: 0, y: 0, z: 0, r: -1 }); ib.set(list, o); o += list.length; }
  return { verts, ib, sectors, loops };
}
// the ring's heights and normals from the map, and its sectors' spheres: again whenever the edge moves (a crater, a brush). far(x, z,
// mean): the ground out there (shared/skirt.js farGround), mean its height at the skirt's edge. near ([x0, z0, x1, z1], optional): only the
// square's own heights in there have changed since the last time, the skirt's not - a crater: the map's edge reaches SKIRT.fade m out and
// straight across it, so the rest of the ring stands as it was (all of it had been a crater's whole stall, 20 ms on a slow laptop).
// R.from .. R.to: the vertices written
export const EDGE_FADE = 20;   // (SKIRT.fade, shared/ground.js: no imports here)
export function ringHeights(R, G, far, near = null) {
  const V = R.verts, W = G.skirt.width, cell = G.size / G.res, outer = R.loops.find((L) => L.d === W).idx;
  let mean = 0, from = Infinity, to = -1; const half = G.half, reach = EDGE_FADE + cell + 2.5, on = near && new Uint8Array(V.length / 6);
  for (const v of outer) mean += G.heightAt(V[v * 6], V[v * 6 + 2]);
  mean /= outer.length;
  for (const L of R.loops) {
    if (near && L.d > reach) continue;
    const e = L.d === 0 ? cell : L.d <= 40 ? 2.5 : L.d <= W ? 5 : 30, ny = 2 * e;   // (on the edge: as the terrain's own edge normals)
    for (const v of L.idx) {
      const k = v * 6, x = V[k], z = V[k + 2];
      if (near) {
        const cx = Math.max(-half, Math.min(half, x)), cz = Math.max(-half, Math.min(half, z)), m = e + cell;
        if (cx < near[0] - m || cx > near[2] + m || cz < near[1] - m || cz > near[3] + m) continue;
        on[v] = 1;
      }
      if (v < from) from = v; if (v > to) to = v;
      const nx = far(x - e, z, mean) - far(x + e, z, mean), nz = far(x, z - e, mean) - far(x, z + e, mean), l = Math.sqrt(nx * nx + ny * ny + nz * nz);
      V[k + 1] = far(x, z, mean); V[k + 3] = nx / l; V[k + 4] = ny / l; V[k + 5] = nz / l;
    }
  }
  for (const S of R.sectors) {
    if (!S.count) continue;
    if (near) { let i = S.off; const n = S.off + S.count; while (i < n && !on[R.ib[i]]) i++; if (i === n) continue; }
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let i = S.off; i < S.off + S.count; i++) {
      const k = R.ib[i] * 6, x = V[k], y = V[k + 1], z = V[k + 2];
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (z < z0) z0 = z; if (z > z1) z1 = z;
    }
    S.x = (x0 + x1) / 2; S.y = (y0 + y1) / 2; S.z = (z0 + z1) / 2; S.r = Math.hypot(x1 - x0, y1 - y0, z1 - z0) / 2 + 1;
  }
  R.from = from; R.to = to;
  return R;
}
// the ring whole, and the roads over the skirt's square (paint: roadtex.js paintRoads)
export const RING_VEG = 256, RING_ROAD = 512;
export function buildRing(G, wide, far, paint) {
  const sk = G.skirt, side = 2 * (G.half + sk.width), R = ringHeights(ringMesh(G, wide), G, far);
  R.road = paint({ size: side, roads: [...sk.roads, ...(sk.rails || [])], town: null }, RING_ROAD);   // (the railway carried on out as a road bed)
  return R;
}
