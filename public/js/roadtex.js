// The road texture's raster (renderer.js createRoadTex): R the dirt roads and tracks, G the paved streets and the roads
// through town, at S texels a side over the map. Pure arithmetic over the map's data, so it also runs in a worker
// (roadtex-worker.js) on the file as it arrives, before the renderer even starts: ~90 ms on an M1 Pro for East Glen
// at 2048, several times that on a phone, all of it once on the main thread.
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);   // (no imports: Node's tests load this file as it is)

// what the texture depends on: the same key, the same texels (a new round on the same map, an editor edit that left
// the roads as they were, paint nothing)
export function roadKey(map, S) {
  const town = map.town;
  return JSON.stringify([S, map.size, town && [town.x, town.z, town.r, town.streets], (map.roads || []).map((r) => [r.pts, r.spans, !!r.infantry, !!r.path]), (map.skirt?.roads || []).map((r) => r.pts), (map.railways || []).map((r) => r.pts), (map.skirt?.rails || []).map((r) => r.pts)]);
}

// texels a side for a map this size: renderer.js's mapTex(fxBase()), here for the worker (a mismatch only means the
// worker's texels go unused and the renderer paints them itself)
export const roadTexSize = (base, mapSize) => Math.min(base * 2.5, Math.round(base * mapSize / 400 / 16) * 16);

export function paintRoads(map, S) {
  const MAP_SIZE = map.size, px = MAP_SIZE / S, town = map.town;   // (map: a map, or { size, roads } - the skirt's)
  const v = new Uint8Array(S * S * 2);
  const pave = (pts, half) => {   // a polyline (or a round patch) into the paved channel
    const segs = pts.length === 1 ? [[pts[0], pts[0]]] : pts.slice(1).map((q, i) => [pts[i], q]);
    for (const [[ax, az], [bx, bz]] of segs) {
      const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1, m = half + 2.2;
      const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - m + MAP_SIZE / 2) / px)), i1 = Math.min(S - 1, Math.ceil((Math.max(ax, bx) + m + MAP_SIZE / 2) / px));
      const j0 = Math.max(0, Math.floor((Math.min(az, bz) - m + MAP_SIZE / 2) / px)), j1 = Math.min(S - 1, Math.ceil((Math.max(az, bz) + m + MAP_SIZE / 2) / px));
      for (let j = j0; j <= j1; j++) for (let ii = i0; ii <= i1; ii++) {
        const x = (ii + 0.5) * px - MAP_SIZE / 2, z = (j + 0.5) * px - MAP_SIZE / 2;
        const t = clamp(((x - ax) * dx + (z - az) * dz) / l2, 0, 1), ex = x - ax - dx * t, ez = z - az - dz * t, d = Math.sqrt(ex * ex + ez * ez) - half;
        const val = Math.round(255 * clamp(1 - (d + 2) / 4, 0, 1)), o = (j * S + ii) * 2 + 1;
        if (val > v[o]) v[o] = val;
      }
    }
  };
  if (town) {
    for (const st of town.streets) pave(st.pts, st.half);
    for (const r of map.roads || []) if (!r.infantry && !r.path) {   // the roads through town are paved where they're in it
      let run = [];
      for (const q of [...r.pts, null]) {
        if (q && Math.hypot(q[0] - town.x, q[1] - town.z) < town.r) { run.push(q); continue; }
        if (run.length) pave(run, 2.4); run = [];
      }
    }
  }
  const tr2 = town && town.r > 9 ? (town.r - 9) ** 2 : -1;
  // the roads running on off the map (shared/skirt.js): their first stretch, from a road's end to the map's edge, is
  // painted here; renderer.js paints the rest on the land beyond (paintRoads over the skirt, skirtRoads)
  // the railway's bed too (shared/map.js RAIL; not under its decks), and its line carried on past the edge
  const rails = [...(map.railways || []).map((rw) => {
    const spans = [];
    for (let i = 0; i < rw.deck.length; i++) if (rw.deck[i]) { let j = i; while (j + 1 < rw.deck.length && rw.deck[j + 1]) j++; spans.push([i, j]); i = j; }
    return { pts: rw.pts.map((q) => [q[0], q[2]]), spans };
  }), ...(map.skirt?.rails || [])];
  for (const r of [...(map.roads || []), ...(map.skirt?.roads || []), ...rails]) {
    if (r.path) continue;   // a bot path: routed along, never drawn
    for (let i = 0; i + 1 < r.pts.length; i++) {
      if ((r.spans || []).some(([a0, a1]) => i >= a0 && i < a1)) continue;   // carried by a bridge: nothing painted on the ground below
      const [ax, az] = r.pts[i], [bx, bz] = r.pts[i + 1], dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
      const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - 4 + MAP_SIZE / 2) / px)), i1 = Math.min(S - 1, Math.ceil((Math.max(ax, bx) + 4 + MAP_SIZE / 2) / px));
      const j0 = Math.max(0, Math.floor((Math.min(az, bz) - 4 + MAP_SIZE / 2) / px)), j1 = Math.min(S - 1, Math.ceil((Math.max(az, bz) + 4 + MAP_SIZE / 2) / px));
      for (let j = j0; j <= j1; j++) for (let ii = i0; ii <= i1; ii++) {
        const x = (ii + 0.5) * px - MAP_SIZE / 2, z = (j + 0.5) * px - MAP_SIZE / 2;
        const t = clamp(((x - ax) * dx + (z - az) * dz) / l2, 0, 1), ex = x - ax - dx * t, ez = z - az - dz * t, d = Math.sqrt(ex * ex + ez * ez);
        if (town && (x - town.x) ** 2 + (z - town.z) ** 2 < tr2) continue;   // paved there (the dirt shows through where the setts give out)
        const val = Math.round(255 * Math.max(0, 1 - d / (r.infantry ? 1.8 : 4)));
        if (val > v[(j * S + ii) * 2]) v[(j * S + ii) * 2] = val;
      }
    }
  }
  return v;
}
