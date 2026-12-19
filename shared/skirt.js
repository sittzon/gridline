// The land beyond the combat area: a skirt of coarse ground SKIRT.width metres wide all round the map's square, so the
// battlefield isn't walled in. Scenery only: sparse trees, a few fields, a farmstead or two and the roads running on
// off the map (drawn, never collided with: nothing out here is fought over). The combat area is the map's playBound
// (the old hard limit): a soldier or vehicle past it has SKIRT.guard seconds to come back (server/game.js, the guard),
// and the hard physical limit is the skirt's edge less SKIRT.margin (hardBound).
//
// buildSkirt(D) derives it from the map's own data - its edge heights blended out into far noise - so a level edited
// inside (the level editor's brushes) carries smoothly out: the generator calls it at the end of generateMap, the
// editor when it compiles, and the server when it loads a saved map from before (server/library.js). Like map
// generation it is the server's alone (it uses Math.hypot / exp / sin): the skirt travels in the map file.
//
// skirtGround(...) is what both sides play on: plain + and * over the skirt's grid and the map's own edge, so a
// client and the server agree to the bit on the height of the ground out there.
import { fbm, mulberry32, smoothstep, lerp, clamp } from '../fieldkit/core/math.js';
import { biome } from './biomes.js';

export const SKIRT = {
  cell: 5,       // m between the skirt's height samples
  width: 150,    // m of land beyond the map's square on every side
  fade: 20,      // m over which the map's own edge detail fades into the skirt's coarser grid (the seam is exact)
  margin: 12,    // the hard limit stands this far inside the skirt's outer edge
  guard: 10,     // s outside the combat area before the server kills (on foot, any vehicle)
};

// the combat area's line and the hard limit, for a map (live or data)
export const combatBound = (m) => m.playBound;
export const hardBound = (m) => (m.skirt ? m.half + m.skirt.width - SKIRT.margin : m.playBound);
export const outsideCombat = (m, x, z) => Math.abs(x) > m.playBound || Math.abs(z) > m.playBound;

// The ground beyond the map's square: the skirt's grid, bilinear, with the map's own edge (fineAt clamped onto the
// square) faded in over SKIRT.fade so the two meet exactly at the edge. Only + and * (and comparisons): the same on
// every engine.
export function skirtGround(sk, half, fineAt) {
  const C = sk.cell, E = half + sk.width, n = sk.n, H = sk.heights, top = n - 1 - 1e-6, F = SKIRT.fade;
  const grid = (x, z) => {
    const gx = clamp((x + E) / C, 0, top), gz = clamp((z + E) / C, 0, top);
    const i = Math.floor(gx), j = Math.floor(gz), fx = gx - i, fz = gz - j, o = j * n + i;
    const a = H[o] + (H[o + 1] - H[o]) * fx, b = H[o + n] + (H[o + n + 1] - H[o + n]) * fx;
    return a + (b - a) * fz;
  };
  return (x, z) => {
    const cx = x < -half ? -half : x > half ? half : x, cz = z < -half ? -half : z > half ? half : z;
    const dx = x - cx, dz = z - cz, d = Math.max(dx < 0 ? -dx : dx, dz < 0 ? -dz : dz);
    const s = grid(x, z);
    if (d >= F) return s;
    const t = d / F, w = 1 - t * t * (3 - 2 * t);
    return s + (fineAt(cx, cz) - grid(cx, cz)) * w;
  };
}

// the map's own ground at (x, z) clamped into its square (its triangles, as shared/map.js groundOf reads them)
function fineGround(heights, size, res) {
  const N = res + 1, CELL = size / res, HALF = size / 2;
  return (x, z) => {
    const gx = clamp((x + HALF) / CELL, 0, res - 1e-4), gz = clamp((z + HALF) / CELL, 0, res - 1e-4);
    const i = Math.floor(gx), j = Math.floor(gz), fx = gx - i, fz = gz - j;
    const h00 = heights[j * N + i], h10 = heights[j * N + i + 1], h01 = heights[(j + 1) * N + i], h11 = heights[(j + 1) * N + i + 1];
    if (fx + fz <= 1) return h00 + (h10 - h00) * fx + (h01 - h00) * fz;
    return h11 + (h01 - h11) * (1 - fx) + (h10 - h11) * (1 - fz);
  };
}

const segDist = (x, z, a, b) => {
  const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1, t = clamp(((x - a[0]) * dx + (z - a[1]) * dz) / l2, 0, 1);
  return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t);
};
const polyDist = (x, z, pts) => { let d = Infinity; for (let i = 1; i < pts.length; i++) d = Math.min(d, segDist(x, z, pts[i - 1], pts[i])); return d; };

// The generator's old edge hills (hill(x, z): metres it added near the edge, 0 inside) taken off the finished map:
// its ground, and everything standing on them lowered with it - trees, bushes, props, wire, posts and the boxes
// that aren't part of a building or bridge (rocks, trunks, fences, crates) - so the land inside, where the hills
// are 0, stays to the byte, and the skirt runs on from ground that isn't walled in.
export function easeEdge(D, hill) {
  const N = D.res + 1, C = D.size / D.res, half = D.half, H = D.heights, H0 = H.slice();
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const d = hill(-half + i * C, -half + j * C);
    if (d !== 0) H[j * N + i] -= d;
  }
  // how far the ground under a point came down, as the grid's own triangles have it (what it was placed on)
  const was = fineGround(H0, D.size, D.res), now = fineGround(H, D.size, D.res);
  hill = (x, z) => was(x, z) - now(x, z);
  moveWith(D, (x, z) => -hill(x, z));
}
// lift (or lower) what stands on the ground by rise(x, z): the scenery lists and the loose boxes
function moveWith(D, rise) {
  const up = (o) => { const d = rise(o.x, o.z); if (d !== 0) o.y += d; };
  for (const k of ['trees', 'bushes', 'props', 'wires', 'posts', 'fences', 'lamps', 'ammo', 'bagWalls']) for (const o of D[k] || []) if (o.x !== undefined) up(o);
  for (const b of D.boxes) {
    if (b.building >= 0 || b.kind === 11 || b.kind === 0 || b.kind === 1) continue;   // (houses, bridges: never out on the hills)
    if (b.surface === 'pipe') continue;   // (the oil field's pipes: laid on the ground as it ends up, shared/map.js buildOil)
    const d = rise((b.min[0] + b.max[0]) / 2, (b.min[2] + b.max[2]) / 2);
    if (d !== 0) { b.min[1] += d; b.max[1] += d; if (b.lmin) { b.lmin[1] += d; b.lmax[1] += d; } }
  }
  for (const sp of D.powerSpans || []) for (const e of [sp.a, sp.b]) { const d = rise(e[0], e[2]); if (d !== 0) e[1] += d; }
}
// what the generator put down just past the square's edge (it scattered trees and props a few metres over it, on the
// edge carried straight out) seated on the skirt's ground there
export function seatOutside(D) {
  const fine = fineGround(D.heights, D.size, D.res), out = skirtGround(D.skirt, D.half, fine), h = D.half;
  moveWith(D, (x, z) => (Math.abs(x) > h || Math.abs(z) > h ? out(x, z) - fine(x, z) : 0));
}

// D: generateMap's data (or the editor's compiled copy of it): size, res, half, playBound, heights, seed, biome, roads.
// farAt: the generator's own terrain function (its noise, rivers and hills, carried on past the square); without
// one the land far off is the skirt's own noise over the edge's level. The generator's far land is kept in the skirt
// (sk.far, gen 1), so a skirt worked out again after an edit (the level editor) keeps it and only the blend from the
// edge changes; the skirt's own noise is drawn again over the edge as it is now.
export function buildSkirt(D, farAt = null) {
  const B = biome(D.biome), T = B.terrain || {};
  const IS = !!T.islands, AL = !!T.alpine, DRY = !!T.desert;
  const half = D.half, res = D.res, size = D.size, N = res + 1, H = D.heights, cellIn = size / res;
  const C = SKIRT.cell, W = SKIRT.width, E = half + W, n = Math.round((2 * E) / C) + 1;
  const seed = D.seed >>> 0, rng = mulberry32((seed ^ 0x51c3a7e5) >>> 0);
  const fine = fineGround(H, size, res);

  // the map's edge as one loop round the square (perimeter samples every cellIn m, from the north-west corner), with
  // prefix sums for windowed means
  const L = 4 * res, P = new Float64Array(L);
  const at = (k) => {   // perimeter sample k: its grid point on the edge, and the inward step
    const side = Math.floor(k / res), t = k % res;
    if (side === 0) return [t, 0, 0, 1];                 // z = -half, x rising
    if (side === 1) return [res, t, -1, 0];              // x = +half, z rising
    if (side === 2) return [res - t, res, 0, -1];        // z = +half, x falling
    return [0, res - t, 1, 0];                           // x = -half, z falling
  };
  for (let k = 0; k < L; k++) {
    const [i, j, di, dj] = at(k);
    P[k] = H[j * N + i];
  }
  const prefix = (A) => { const S = new Float64Array(2 * L + 1); for (let k = 0; k < 2 * L; k++) S[k + 1] = S[k] + A[k % L]; return S; };
  const SP = prefix(P);
  const mean = (S, s, w) => {   // the mean over samples s-w .. s+w round the loop
    w = Math.min(Math.round(w), Math.floor(L / 2) - 1);
    let a = Math.round(s) - w, b = Math.round(s) + w + 1;
    a = ((a % L) + L) % L; b = a + (2 * w + 1);
    return (S[b] - S[a]) / (2 * w + 1);
  };
  // the perimeter coordinate (in samples) of a point on the edge
  const perim = (cx, cz) => {
    const u = (v) => (v + half) / cellIn;
    if (cz <= -half + 1e-6) return u(cx);
    if (cx >= half - 1e-6) return res + u(cz);
    if (cz >= half - 1e-6) return 2 * res + (res - u(cx));
    return 3 * res + (res - u(cz));
  };

  // the land's general level out there, per biome
  const edgeAll = mean(SP, 0, L / 2 - 2);
  const farFloor = IS ? -10 : DRY ? 1.5 : AL ? Math.max(12, edgeAll * 0.6) : 2.2;
  const amp = IS ? 0 : AL ? 85 : DRY ? 9 : B.key === 'countryside' ? 16 : 14;
  const heights = new Float32Array(n * n);

  // distant islands (the archipelago): scenery out in the sea, clear of the map's square
  const isles = [];
  if (IS) for (let k = 0, tries = 0; k < 5 && tries < 200; tries++) {
    const side = Math.floor(rng() * 4), along = (rng() * 2 - 1) * (half + 60), out = half + 55 + rng() * 75;
    const x = side === 0 ? along : side === 1 ? out : side === 2 ? along : -out, z = side === 0 ? -out : side === 1 ? along : side === 2 ? out : along;
    const rx = 22 + rng() * 38, rz = 16 + rng() * 26, a = rng() * Math.PI;
    const dIn = Math.max(Math.abs(x), Math.abs(z)) - half;
    if (dIn - Math.max(rx, rz) < 28 || isles.some((o) => Math.hypot(o.x - x, o.z - z) < o.rx + rx + 30)) continue;
    isles.push({ x, z, rx, rz, c: Math.cos(a), s: Math.sin(a), h: 6 + rng() * 16 }); k++;
  }
  const isleH = (x, z) => {
    let h = -Infinity;
    for (const o of isles) {
      const dx = x - o.x, dz = z - o.z, u = (dx * o.c + dz * o.s) / o.rx, v = (-dx * o.s + dz * o.c) / o.rz;
      const q = Math.hypot(u, v) * (0.82 + 0.36 * fbm(x * 0.03, z * 0.03, seed + 411, 2));
      if (q < 1.3) h = Math.max(h, -10 + (o.h + 10) * smoothstep(1.3, 0.85, q) * (0.7 + 0.3 * smoothstep(0.85, 0.2, q)));
    }
    return h;
  };

  // (kept only when it is the generator's: its rivers and valleys are the land's own. The skirt's own noise is drawn
  // again, over the edge as it is now, so an edit to the edge brings the land out there with it)
  const kept = D.skirt && D.skirt.far && D.skirt.gen && D.skirt.n === n && D.skirt.cell === C ? D.skirt : null;
  const fromGen = farAt ? 1 : kept ? kept.gen || 0 : 0;   // (the generator's far land has its rivers in it)
  const farGrid = new Float32Array(n * n);
  const nodeXZ = (i, j) => [-E + i * C, -E + j * C];
  // the far land at every node outside the square and on its edge: the generator's, or the biome's own over the
  // edge's level (kept from before when there is one)
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const [x, z] = nodeXZ(i, j);
    const cx = clamp(x, -half, half), cz = clamp(z, -half, half), d = Math.hypot(x - cx, z - cz);
    if (d === 0 && Math.abs(x) !== half && Math.abs(z) !== half) continue;   // (inside the square: never read, left 0)
    const s = perim(cx, cz), base = mean(SP, s, 70 / cellIn), rise = smoothstep(15, W, d);
    let far;
    if (kept) far = kept.far[j * n + i];
    else if (farAt) far = farAt(x, z);
    else if (IS) far = -10 - 1.5 * fbm(x * 0.01, z * 0.01, seed + 401, 2);
    else if (AL) {
      const r = 1 - Math.abs(2 * fbm(x * 0.0065, z * 0.0065, seed + 403, 4) - 1);
      far = Math.max(base, farFloor) + amp * rise * (0.25 + r * r) + 6 * fbm(x * 0.04, z * 0.04, seed + 405, 3);
    } else {
      const hill = Math.max(0, fbm(x * 0.0075, z * 0.0075, seed + 407, 4) - 0.32) * 2.2;
      far = Math.max(base * 0.5 + farFloor * 0.5, farFloor) + amp * rise * hill + 2.5 * fbm(x * 0.05, z * 0.05, seed + 409, 2);
      if (DRY) far += 3.5 * Math.max(0, Math.sin(x * 0.045 + z * 0.02 + 5 * fbm(x * 0.01, z * 0.01, seed + 413, 2)));   // dunes
    }
    if (IS && !kept) far = Math.max(far, isleH(x, z));
    farGrid[j * n + i] = Math.round(clamp(far, -60, 380) * 16) / 16;
  }
  // how the map's edge stands against the far land along it (the edge's own ground less the far land there): carried
  // out over a window that widens with distance and fading into the far land over ~125 m. The far land keeps what it
  // has (the generator's rivers and valleys run on), the edge's own changes (sites, roads, edits) carry out
  const farAtEdge = (x, z) => {   // bilinear over the far grid's nodes on the edge
    const gx = (x + E) / C, gz = (z + E) / C, i = Math.min(n - 2, Math.floor(gx)), j = Math.min(n - 2, Math.floor(gz)), fx = gx - i, fz = gz - j, o = j * n + i;
    const A = farGrid[o] + (farGrid[o + 1] - farGrid[o]) * fx, Bv = farGrid[o + n] + (farGrid[o + n + 1] - farGrid[o + n]) * fx;
    return A + (Bv - A) * fz;
  };
  const Dl = new Float64Array(L);
  for (let k = 0; k < L; k++) { const [i, j] = at(k); Dl[k] = P[k] - farAtEdge(-half + i * cellIn, -half + j * cellIn); }
  const SD = prefix(Dl);
  // rivers running on: where the map's edge is under water (a river leaving the map, or a channel cut to the edge in
  // the level editor), a channel carries on outward along the lowest far land ahead - so it finds a river out there
  // and joins it, or follows the valleys - which the blend from the edge would otherwise fill in. Not where the
  // generator made the far land in this very build (generateMap: its rivers already run on, and its maps stay to the
  // byte), nor on the archipelago or in the desert; a lake that only touches the edge (over 45 m of it) is left to the
  // blend.
  const rivers = [];
  if (!IS && !DRY && !farAt) {
    for (let k = 0; k < L; k++) {
      if (!(P[k] < -0.3) || P[(k + L - 1) % L] < -0.3) continue;
      let m = k; while (m - k < L && P[m % L] < -0.3) m++;
      const w = (m - k) * cellIn, mid = ((k + m - 1) / 2) % L;   // (the run's middle sample)
      if (w < 4 || w > 45) continue;
      const [i, j, di, dj] = at(Math.round(mid) % L), x0 = -half + i * cellIn, z0 = -half + j * cellIn, ox = -di, oz = -dj;
      // no channel where the water runs on without one: the blend leaves it under water 20 m out, or (over the
      // generator's land) the edge round it stands no higher than that land - a generated map's river, untouched
      const out20 = farAtEdge(clamp(x0 + ox * 20, -E, E), clamp(z0 + oz * 20, -E, E)) + mean(SD, mid, (4 + 0.45 * 20) / cellIn) * (1 - smoothstep(6, 125, 20));
      if (out20 < -0.3 || (fromGen && mean(SD, mid, 30 / cellIn) < 1)) continue;
      const pts = [[x0, z0]];
      let x = x0, z = z0;
      for (let t = 10; t <= W + 20; t += 10) {   // each 10 m on, the lowest far land within 8 m either side (straight ahead if level)
        let best = null;
        for (const off of [-8, -4, 0, 4, 8]) {
          const cx = x + ox * 10 - oz * off, cz = z + oz * 10 + ox * off;
          const sc = farAtEdge(clamp(cx, -E, E), clamp(cz, -E, E)) + 0.06 * Math.abs(off);
          if (!best || sc < best[0]) best = [sc, cx, cz];
        }
        x = best[1]; z = best[2]; pts.push([x, z]);
      }
      // over the generator's far land, a channel only where it meets its water within 60 m (a river cut to the edge
      // joins the one out there and keeps it open on out, where the blend from the edge would fill it; a lake or pond
      // that only touches the edge is left to the blend)
      if (fromGen && !pts.slice(0, 7).some(([px, pz]) => farAtEdge(clamp(px, -E, E), clamp(pz, -E, E)) < -0.3)) continue;
      rivers.push({ pts, half: Math.max(3, w / 2) });
    }
  }
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const [x, z] = nodeXZ(i, j);
    const cx = clamp(x, -half, half), cz = clamp(z, -half, half), d = Math.hypot(x - cx, z - cz);
    if (d === 0) { if (Math.abs(x) === half || Math.abs(z) === half) heights[j * n + i] = fine(x, z); continue; }
    const s = perim(cx, cz), far = farGrid[j * n + i];
    let h = far + mean(SD, s, (4 + 0.45 * d) / cellIn) * (1 - smoothstep(6, 125, d));
    for (const rv of rivers) {
      const rd = polyDist(x, z, rv.pts);
      if (rd < rv.half + 18) h = lerp(h, Math.min(h, -1.1), smoothstep(rv.half + 18, rv.half + 2, rd));
    }
    if (!IS && h < -1.4) h = -1.4 + (h + 1.4) * 0.1;
    heights[j * n + i] = Math.round(clamp(h, -60, 380) * 16) / 16;   // (whole sixteenths: the file packs them small)
  }
  const sk = { cell: C, width: W, n, gen: fromGen, heights, far: farGrid, trees: [], roads: [], plots: [], farms: [] };
  let ground = skirtGround(sk, half, fine);
  const dOut = (x, z) => Math.max(Math.abs(x), Math.abs(z)) - half;
  const slope = (x, z) => Math.hypot(ground(x + 3, z) - ground(x - 3, z), ground(x, z + 3) - ground(x, z - 3)) / 6;

  // the roads running on off the map: every road (not a bot path) ending near the edge and heading out carries on,
  // easing toward straight out and wandering a little, past the skirt's edge
  const ends = [];
  for (const r of D.roads || []) {
    if (r.path || r.infantry || r.pts.length < 2) continue;
    for (const first of [true, false]) {
      const p = first ? r.pts[0] : r.pts[r.pts.length - 1];
      if (dOut(p[0], p[1]) < -40) continue;
      let q = null;   // a point some 12 m back along the road, for its heading
      for (let k = 1; k < r.pts.length; k++) { const c = first ? r.pts[k] : r.pts[r.pts.length - 1 - k]; q = c; if (Math.hypot(c[0] - p[0], c[1] - p[1]) > 12) break; }
      const hx = p[0] - q[0], hz = p[1] - q[1], hl = Math.hypot(hx, hz);
      if (hl < 1) continue;
      const ax = Math.abs(p[0]) > Math.abs(p[1]), nx = ax ? Math.sign(p[0]) : 0, nz = ax ? 0 : Math.sign(p[1]);
      if ((hx * nx + hz * nz) / hl < 0.25) continue;   // not heading out
      if (ends.some((e) => Math.hypot(e.x - p[0], e.z - p[1]) < 20)) continue;
      ends.push({ x: p[0], z: p[1], hx: hx / hl, hz: hz / hl, nx, nz, track: !!r.track });
    }
  }
  for (const e of ends) {
    const pts = [[e.x, e.z]], ph = rng() * 6.283;
    let x = e.x, z = e.z, ux = e.hx, uz = e.hz;
    for (let k = 0; k < 60 && dOut(x, z) < W + 10; k++) {
      const steer = 0.12 * smoothstep(-5, 30, dOut(x, z)), wob = 0.18 * Math.sin(k * 0.45 + ph);
      let tx = ux + (e.nx - ux) * steer, tz = uz + (e.nz - uz) * steer;
      const c = Math.cos(wob * 0.25), s = Math.sin(wob * 0.25); [tx, tz] = [tx * c - tz * s, tx * s + tz * c];
      const l = Math.hypot(tx, tz); ux = tx / l; uz = tz / l;
      x += ux * 8; z += uz * 8;
      pts.push([Math.round(x * 100) / 100, Math.round(z * 100) / 100]);
    }
    sk.roads.push({ pts, track: e.track });
  }
  // the railway along the front (shared/map.js RAIL) carried straight on out past the skirt's edge from each end
  // (no draws: the rest stays as it was)
  for (const rw of D.railways || []) for (const first of [true, false]) {
    const P = rw.pts, a = first ? P[0] : P[P.length - 1], b = first ? P[8] : P[P.length - 9], l = Math.hypot(a[0] - b[0], a[2] - b[2]) || 1;
    const ux = (a[0] - b[0]) / l, uz = (a[2] - b[2]) / l, pts = [[a[0], a[2]]];
    for (let k = 1; k < 60 && dOut(a[0] + ux * 8 * (k - 1), a[2] + uz * 8 * (k - 1)) < W + 10; k++) pts.push([Math.round((a[0] + ux * 8 * k) * 100) / 100, Math.round((a[2] + uz * 8 * k) * 100) / 100]);
    (sk.rails ||= []).push({ pts });
  }
  // and country roads of the skirt's own passing by: in from beyond its edge, along a side of the map some way out,
  // and away again (Chaikin-smoothed through a few points, kept off the water where it can)
  const chaikin = (pts) => { const o = [pts[0]]; for (let i = 0; i + 1 < pts.length; i++) { const [a, b] = [pts[i], pts[i + 1]]; o.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]); } o.push(pts[pts.length - 1]); return o; };
  const sides = [0, 1, 2, 3].filter(() => rng() < (IS ? 0 : 0.55));
  for (const side of sides) {
    const toW = (a, o) => (side === 0 ? [a, -(half + o)] : side === 1 ? [half + o, a] : side === 2 ? [-a, half + o] : [-(half + o), -a]);
    const a0 = (rng() * 1.2 - 0.9) * half, a1 = a0 + (0.5 + rng() * 0.6) * half, o = 40 + rng() * 45;
    const ctrl = [toW(a0 - 40, W + 15), toW(a0, o + 25), toW((a0 * 2 + a1) / 3, o + (rng() - 0.5) * 20), toW((a0 + a1 * 2) / 3, o + (rng() - 0.5) * 20), toW(a1, o + 20), toW(a1 + 50, W + 15)];
    let pts = ctrl; for (let k = 0; k < 3; k++) pts = chaikin(pts);
    const out = [pts[0]];
    for (const q of pts) { const l = out[out.length - 1]; if (Math.hypot(q[0] - l[0], q[1] - l[1]) >= 7) out.push(q); }
    const wet = out.filter((q) => ground(q[0], q[1]) < 0.3).length;
    if (wet > out.length * 0.15 || out.some((q) => dOut(q[0], q[1]) < 25)) continue;
    sk.roads.push({ pts: out.map((q) => [Math.round(q[0] * 100) / 100, Math.round(q[1] * 100) / 100]), track: false });
  }
  const nearRoad = (x, z, m) => sk.roads.some((r) => polyDist(x, z, r.pts) < m) || (sk.rails || []).some((r) => polyDist(x, z, r.pts) < m);
  const nearRiver = (x, z, m) => rivers.some((r) => polyDist(x, z, r.pts) < r.half + m);

  // a few fields and a farmstead or two (beside the roads out here where there are some)
  const farmLand = !IS && !(AL && B.snow);
  const flatAt = (x, z, r) => {
    let lo = Infinity, hi = -Infinity;
    for (let a = -r; a <= r; a += r / 2) for (let b = -r; b <= r; b += r / 2) { const h = ground(x + a, z + b); lo = Math.min(lo, h); hi = Math.max(hi, h); }
    return [lo, hi];
  };
  const inPlot = (x, z, m) => sk.plots.some((p) => { const dx = x - p.x, dz = z - p.z; return Math.abs(dx * p.ux + dz * p.uz) < p.hx + m && Math.abs(-dx * p.uz + dz * p.ux) < p.hz + m; });
  const site = (tries, test) => {
    for (let k = 0; k < tries; k++) {
      let x, z;
      const r = sk.roads.length && rng() < 0.75 ? sk.roads[Math.floor(rng() * sk.roads.length)] : null;
      if (r) { const p = r.pts[Math.min(r.pts.length - 1, 3 + Math.floor(rng() * (r.pts.length - 3)))], a = rng() * 6.283, o = 18 + rng() * 22; x = p[0] + Math.cos(a) * o; z = p[1] + Math.sin(a) * o; }
      else { const side = Math.floor(rng() * 4), along = (rng() * 2 - 1) * (half + 80), out = half + 30 + rng() * 95; x = side < 2 ? along : (side === 2 ? out : -out); z = side < 2 ? (side === 0 ? out : -out) : along; }
      const v = test(x, z);
      if (v) return v;
    }
    return null;
  };
  if (farmLand) {
    const want = DRY ? 0 : AL ? 2 : 2 + Math.floor(rng() * 3);
    for (let k = 0; k < want; k++) {
      const pl = site(60, (x, z) => {
        const hx = 22 + rng() * 22, hz = 14 + rng() * 14, a = rng() * Math.PI, ux = Math.cos(a), uz = Math.sin(a), R = Math.hypot(hx, hz);
        if (dOut(x, z) - R < 15 || dOut(x, z) + R > W - 15) return null;
        const [lo, hi] = flatAt(x, z, R * 0.8);
        if (lo < 1 || hi - lo > 6 || slope(x, z) > 0.2 || nearRoad(x, z, R + 3) || nearRiver(x, z, R + 6) || sk.plots.some((p) => Math.hypot(p.x - x, p.z - z) < Math.hypot(p.hx, p.hz) + R + 6)) return null;
        return { x: Math.round(x * 10) / 10, z: Math.round(z * 10) / 10, ux, uz, hx, hz, crop: Math.floor(rng() * 4), seed: rng() };
      });
      if (pl) sk.plots.push(pl);
    }
  }
  if (!IS) {
    const want = 1 + (rng() < 0.6 ? 1 : 0);
    for (let k = 0; k < want; k++) {
      const fm = site(80, (x, z) => {
        if (dOut(x, z) < 30 || dOut(x, z) > W - 25) return null;
        const [lo, hi] = flatAt(x, z, 12);
        if (lo < 1.2 || hi - lo > 4.5 || nearRoad(x, z, 9) || inPlot(x, z, 8) || nearRiver(x, z, 12) || sk.farms.some((f) => Math.hypot(f.x - x, f.z - z) < 80)) return null;
        let yaw = rng() * 6.283;   // facing the nearest road where there's one
        let best = Infinity;
        for (const r of sk.roads) for (const p of r.pts) { const dd = Math.hypot(p[0] - x, p[1] - z); if (dd < best) { best = dd; yaw = Math.atan2(p[0] - x, p[1] - z); } }
        return { x: Math.round(x * 10) / 10, z: Math.round(z * 10) / 10, yaw: Math.round(yaw * 100) / 100, barn: rng() < (DRY || AL ? 0.3 : 0.8) ? 1 : 0, seed: rng() };
      });
      if (fm) sk.farms.push(fm);
    }
    // level ground under them (the grid's nodes round each): a yard to stand on
    for (const fm of sk.farms) {
      const pts = [];
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const [x, z] = nodeXZ(i, j); if (dOut(x, z) > 0 && Math.hypot(x - fm.x, z - fm.z) < 22) pts.push(j * n + i); }
      const y = pts.reduce((s, o) => s + heights[o], 0) / (pts.length || 1);
      for (const o of pts) { const [x, z] = nodeXZ(o % n, Math.floor(o / n)); heights[o] = Math.round(lerp(heights[o], y, smoothstep(22, 10, Math.hypot(x - fm.x, z - fm.z))) * 16) / 16; }
      fm.y = Math.round(y * 100) / 100;
    }
    ground = skirtGround(sk, half, fine);
    for (const fm of sk.farms) fm.y = Math.round(ground(fm.x, fm.z) * 100) / 100;
  }

  // sparse trees: the map's own forests carried out (the same forest field the generator grows them by), thinner
  const TR = B.trees || {}, budget = Math.round((IS ? 160 : DRY ? 40 : 420) * (size / 400));
  const treeline = AL ? (B.snowLine ? B.snowLine - 10 : 60) : Infinity;
  for (let k = 0; k < budget * 30 && sk.trees.length < budget; k++) {
    const side = Math.floor(rng() * 4), along = (rng() * 2 - 1) * E, out = half + 4 + rng() * (W - 8);
    const x = side < 2 ? along : (side === 2 ? out : -out), z = side < 2 ? (side === 0 ? out : -out) : along;
    if (dOut(x, z) < 4) continue;
    const y = ground(x, z);
    if (y < 0.8 || slope(x, z) > 0.75) continue;
    if (y > treeline + (fbm(x * 0.02, z * 0.02, seed + 91, 2) - 0.5) * 16) continue;
    if (nearRoad(x, z, 5) || inPlot(x, z, 4) || nearRiver(x, z, 3) || sk.farms.some((f) => Math.hypot(f.x - x, f.z - z) < 16)) continue;
    let type, hgt, r;
    if (TR.palm) {   // the desert: acacias alone in the open
      if (sk.trees.some((t) => Math.hypot(t.x - x, t.z - z) < 25)) continue;
      type = 5; hgt = 4.5 + rng() * 2.5; r = 3 + rng() * 1.4;
    } else if (TR.coast && y < 3.4) {   // the archipelago's beaches: palms
      type = 4; hgt = 7 + rng() * 6; r = 3 + rng() * 1.3;
    } else {
      const forest = fbm(x * 0.011, z * 0.011, seed + 99, 3);
      if (forest < 0.45 && rng() > 0.05) continue;
      if (forest >= 0.45 && rng() > 0.45) continue;
      const r0 = rng(), highland = smoothstep(8, 22, y);
      type = r0 < (TR.pine || 0) + highland * (TR.pineHigh || 0) ? 0 : r0 < (TR.broadleaf ?? 1) ? 1 : 2;
      hgt = type === 0 ? 8 + rng() * 9 : type === 1 ? 6.5 + rng() * 5.5 : 7 + rng() * 5;
      r = type === 0 ? 2.0 + rng() * 1.1 : type === 1 ? 2.8 + rng() * 1.6 : 1.7 + rng() * 0.8;
    }
    const q = (v) => Math.round(v * 100) / 100;
    sk.trees.push({ x: q(x), y: q(ground(q(x), q(z))), z: q(z), h: q(hgt), r: q(r), type, seed: q(rng()) });
  }
  return sk;
}

// The ground as the renderer draws it out past the skirt (its ring's wide loops, buildSkirtRing / skirtHeights in
// renderer.js): the skirt's edge straight in toward the middle, eased over 600 m to a level - the sea floor on the
// archipelago, else about the edge's mean. Inside the skirt it is the map's own. mean: the skirt edge's mean height
// (the renderer works it out from its ring's outer loop; 0 will do on the archipelago, where it isn't used)
export function farGround(map, x, z, mean = 0) {
  const half = map.half, W = map.skirt?.width ?? 0, E = half + W;
  const d = Math.max(Math.abs(x), Math.abs(z)) - half;
  if (d <= W) return map.heightAt(x, z);
  const k = E / (d + half), t = smoothstep(W, W + 600, d), edge = map.heightAt(x * k, z * k);
  // (a coast: the sea floor where the skirt's edge out that way is under water, the land's level where it's land)
  const level = biome(map.biome).terrain?.islands ? -12 : map.coast ? -12 + (Math.max(1.5, mean * 0.8) + 12) * smoothstep(-1, 3, edge) : Math.max(1.5, mean * 0.8);
  return edge * (1 - t) + level * t;
}

// The ring's loops out past the skirt (buildSkirtRing in renderer.js): [distance past the square's edge, vertex
// spacing along the loop], from the skirt's own edge (W) out to the horizon
export const ringLoops = (W) => [[W, 10], [W + 40, 20], [W + 120, 40], [W + 300, 80], [W + 700, 160], [W + 1500, 400]];

// The ground exactly as the ring draws it out there: farGround at its vertices, straight between them (its loops are
// 20-400 m apart, so on a mountainside it can lie metres off farGround's own). Inside the skirt, the map's own. For
// what stands out past the skirt and must sit on the drawn ground rather than over or under it
export function drawnGround(map, x, z, mean = 0) {
  const half = map.half, W = map.skirt?.width ?? 0;
  const d = Math.max(Math.abs(x), Math.abs(z)) - half;
  if (d <= W) return map.heightAt(x, z);
  const L = loopsOf(W);
  let i = 0;
  while (i + 2 < L.length && L[i + 1][0] < d) i++;
  // the point's share of the way round its square (the ring zips its loops by it), as the ring lays its vertices
  const m = Math.max(Math.abs(x), Math.abs(z)), side = z <= -m + 1e-9 && Math.abs(z) >= Math.abs(x) ? 0 : x >= m - 1e-9 ? 1 : z >= m - 1e-9 ? 2 : 3;
  const u = side === 0 ? x : side === 1 ? z : side === 2 ? -x : -z, t = (side + (u + m) / (2 * m)) / 4;
  const a = L[i], b = L[i + 1], f = Math.max(0, Math.min(1, (d - a[0]) / (b[0] - a[0])));
  return onLoop(map, half, a[0], a[1], t, mean) * (1 - f) + onLoop(map, half, b[0], b[1], t, mean) * f;
}
// (drawnGround's parts, with nothing made per call: the scenery past the edge asks it every frame - the tank clash
// for each tank - and its loops' lists, closures and pairs had been ~1.5 MB/s of garbage)
const loopsByW = new Map();
const loopsOf = (W) => loopsByW.get(W) || (loopsByW.set(W, ringLoops(W)), loopsByW.get(W));
function onLoop(map, half, dl, sp, t, mean) {
  const r = half + dl, n = Math.max(1, Math.round((2 * r) / sp)), f = t * 4 * n, k0 = Math.floor(f) % (4 * n), k1 = (k0 + 1) % (4 * n), w = f - Math.floor(f);
  return loopVertex(map, r, n, k0, mean) * (1 - w) + loopVertex(map, r, n, k1, mean) * w;
}
function loopVertex(map, r, n, k, mean) {
  const s = Math.floor(k / n), v = -r + ((k % n) / n) * 2 * r;
  return s === 0 ? farGround(map, v, -r, mean) : s === 1 ? farGround(map, r, v, mean) : s === 2 ? farGround(map, -v, r, mean) : farGround(map, -r, -v, mean);
}
