// The road texture's raster (renderer.js createRoadTex): R the dirt roads and tracks, G the paved streets and the roads
// through town, at S texels a side over the map. Pure arithmetic over the map's data, so it also runs in a worker
// (roadtex-worker.js) on the file as it arrives, before the renderer even starts: ~90 ms on an M1 Pro for East Glen
// at 2048, several times that on a phone, all of it once on the main thread.
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);   // (no imports: Node's tests load this file as it is)

// A road made wider in the level editor (r.wide: half its width at each of its points): how far from the middle of a usual road (1.9 m
// to its edge, its ruts 0.88 off its middle, grass on the crown between them) what lies d m off its own middle looks like, h half its
// width there. A pair of ruts runs along each edge, as far in from it as a usual road's, bare earth between them, no grass
const USUAL = 1.9;
const lies = (d, h) => {
  const e = d - (h - USUAL), bare = clamp((h - 2.1) / 0.7, 0, 1);
  return Math.max(Math.min(Math.abs(e), 1.25), e, 0.46 * bare);
};

// what the texture depends on: the same key, the same texels (a new round on the same map, an editor edit that left
// the roads as they were, paint nothing)
export function roadKey(map, S) {
  const town = map.town;
  return JSON.stringify([S, map.size, town && [town.x, town.z, town.r, town.streets], (map.roads || []).map((r) => [r.pts, r.spans, !!r.infantry, !!r.path, r.wide]), (map.skirt?.roads || []).map((r) => [r.pts, r.wide]), (map.railways || []).map((r) => r.pts), (map.skirt?.rails || []).map((r) => r.pts)]);
}

// texels a side for a map this size: renderer.js's mapTex(fxBase()), here for the worker (a mismatch only means the
// worker's texels go unused and the renderer paints them itself)
export const roadTexSize = (base, mapSize) => Math.min(base * 2.5, Math.round(base * mapSize / 400 / 16) * 16);

export function paintRoads(map, S) {
  const MAP_SIZE = map.size, px = MAP_SIZE / S, town = map.town;   // (map: a map, or { size, roads } - the skirt's)
  const v = new Uint8Array(S * S * 2);
  // the texels within m of the line a-b: fn(where in v, how far from the line, x, z, how far along it 0..1)
  const along = (ax, az, bx, bz, m, fn) => {
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
    const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - m + MAP_SIZE / 2) / px)), i1 = Math.min(S - 1, Math.ceil((Math.max(ax, bx) + m + MAP_SIZE / 2) / px));
    const j0 = Math.max(0, Math.floor((Math.min(az, bz) - m + MAP_SIZE / 2) / px)), j1 = Math.min(S - 1, Math.ceil((Math.max(az, bz) + m + MAP_SIZE / 2) / px));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = (i + 0.5) * px - MAP_SIZE / 2, z = (j + 0.5) * px - MAP_SIZE / 2;
      const t = clamp(((x - ax) * dx + (z - az) * dz) / l2, 0, 1), ex = x - ax - dx * t, ez = z - az - dz * t;
      fn((j * S + i) * 2, Math.sqrt(ex * ex + ez * ez), x, z, t);
    }
  };
  const pave = (pts, half) => {   // a polyline (or a round patch) into the paved channel; half: half its width, or that at each point
    const segs = pts.length === 1 ? [[pts[0], pts[0], 0, 0]] : pts.slice(1).map((q, i) => [pts[i], q, i, i + 1]), at = (i) => (typeof half === 'number' ? half : half[i]);
    for (const [[ax, az], [bx, bz], i, j] of segs) {
      const h0 = at(i), h1 = at(j);
      along(ax, az, bx, bz, Math.max(h0, h1) + 2.2, (o, d, x, z, t) => {
        const val = Math.round(255 * clamp(1 - (d - (h0 + (h1 - h0) * t) + 2) / 4, 0, 1));
        if (val > v[o + 1]) v[o + 1] = val;
      });
    }
  };
  if (town) {
    for (const st of town.streets) pave(st.pts, st.half);
    for (const r of map.roads || []) if (!r.infantry && !r.path) {   // the roads through town are paved where they're in it
      let run = [], from = 0;
      [...r.pts, null].forEach((q, i) => {
        if (q && Math.hypot(q[0] - town.x, q[1] - town.z) < town.r) { if (!run.length) from = i; run.push(q); return; }
        if (run.length) pave(run, r.wide ? r.wide.slice(from, i).map((h) => h + 0.5) : 2.4); run = [];
      });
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
  const lines = [...(map.roads || []), ...(map.skirt?.roads || []), ...rails];
  for (const r of lines) {
    if (r.path || r.wide) continue;   // a bot path: routed along, never drawn (a wide road: below)
    for (let i = 0; i + 1 < r.pts.length; i++) {
      if ((r.spans || []).some(([a0, a1]) => i >= a0 && i < a1)) continue;   // carried by a bridge: nothing painted on the ground below
      along(...r.pts[i], ...r.pts[i + 1], 4, (o, d, x, z) => {
        if (town && (x - town.x) ** 2 + (z - town.z) ** 2 < tr2) return;   // paved there (the dirt shows through where the setts give out)
        const val = Math.round(255 * Math.max(0, 1 - d / (r.infantry ? 1.8 : 4)));
        if (val > v[o]) v[o] = val;
      });
    }
  }
  // the wide ones last, each whole: every texel by the nearest place on its line, its own over whatever runs into it from the side
  const wides = lines.filter((r) => r.wide && !r.path), near = wides.length ? new Float32Array(S * S).fill(99) : null, half = near && new Float32Array(S * S);
  for (const r of wides) {
    const hit = [], spans = r.spans || [];
    for (let i = 0; i + 1 < r.pts.length; i++) {
      if (spans.some(([a0, a1]) => i >= a0 && i < a1)) continue;
      const h0 = r.wide[i], h1 = r.wide[i + 1];
      along(...r.pts[i], ...r.pts[i + 1], Math.max(h0, h1) + 2.1, (o, d, x, z, t) => {
        const k = o >> 1;
        if (d >= near[k] || (town && (x - town.x) ** 2 + (z - town.z) ** 2 < tr2)) return;
        if (near[k] === 99) hit.push(k);
        near[k] = d; half[k] = h0 + (h1 - h0) * t;
      });
    }
    const decks = spans.map(([a0, a1]) => { const [ax, az] = r.pts[a0], dx = r.pts[a1][0] - ax, dz = r.pts[a1][1] - az, L = Math.sqrt(dx * dx + dz * dz) || 1; return [ax, az, dx / L, dz / L, L]; });
    for (const k of hit) {
      const d = near[k], h = half[k], x = (k % S + 0.5) * px - MAP_SIZE / 2, z = (Math.floor(k / S) + 0.5) * px - MAP_SIZE / 2;
      near[k] = 99;
      // (it stops square at a bridge's ends: round, its end had run out under the deck and down the bank)
      if (decks.some(([ax, az, ux, uz, L]) => { const s = (x - ax) * ux + (z - az) * uz; return s > 0.6 && s < L - 0.6 && Math.abs((x - ax) * uz - (z - az) * ux) < 10; })) continue;
      const val = Math.round(255 * Math.max(0, 1 - lies(d, h) / 4));
      if (val > v[k * 2] || d < h - USUAL - 0.3) v[k * 2] = val;
    }
  }
  return v;
}
