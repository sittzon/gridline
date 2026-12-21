// A coast where the land meets the sea in cliffs (a base map's layout.coast; never drawn for a seed): the land's
// outline is a few polygons (the mainland, a headland, sea stacks), each smoothed and its coastline roughened, and
// where it meets the sea it ends in a cliff - sheer in places, stepped in others - over a strip of wave-cut rock and
// boulders just above the water, before the sea floor drops away. Gullies and a cove cut down through the cliffs: the
// ways to the shore. Between two coasts closer than two rock strips (a chasm) the rock floor runs through, dry.
// The map generator (shared/map.js) calls coastShape on its rolling land; server-side like all generation.
import { smoothstep, lerp, clamp, fbm } from '../../fieldkit/core/math.js';

// a closed Catmull-Rom loop through the control points, sampled about every `step` m
function loop(ctrl, step) {
  const out = [], n = ctrl.length;
  for (let i = 0; i < n; i++) {
    const p0 = ctrl[(i + n - 1) % n], p1 = ctrl[i], p2 = ctrl[(i + 1) % n], p3 = ctrl[(i + 2) % n];
    const L = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]), m = Math.max(1, Math.ceil(L / step));
    for (let k = 0; k < m; k++) {
      const t = k / m, t2 = t * t, t3 = t2 * t;
      const f = (a, b, c, d) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  return out;
}

// The signed distance to the land's outline (positive on land) on a grid of `cell` m out to `ext` m from the middle:
// exact within `band` m of a coast (each segment marks the cells near it), the sign from each row's crossings
export function coastField(polys, ext, cell = 2.5, band = 48) {
  const n = Math.round((2 * ext) / cell) + 1, D = new Float32Array(n * n).fill(band);
  const segs = [];
  for (const P of polys) for (let i = 0; i < P.length; i++) segs.push([P[i], P[(i + 1) % P.length]]);
  const toI = (v) => (v + ext) / cell;
  for (const [a, b] of segs) {
    const i0 = Math.max(0, Math.floor(toI(Math.min(a[0], b[0]) - band))), i1 = Math.min(n - 1, Math.ceil(toI(Math.max(a[0], b[0]) + band)));
    const j0 = Math.max(0, Math.floor(toI(Math.min(a[1], b[1]) - band))), j1 = Math.min(n - 1, Math.ceil(toI(Math.max(a[1], b[1]) + band)));
    const dx = b[0] - a[0], dz = b[1] - a[1], L2 = dx * dx + dz * dz || 1;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = -ext + i * cell, z = -ext + j * cell, t = clamp(((x - a[0]) * dx + (z - a[1]) * dz) / L2, 0, 1);
      const d = Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t), o = j * n + i;
      if (d < D[o]) D[o] = d;
    }
  }
  for (let j = 0; j < n; j++) {   // inside any polygon: positive (crossings of the row, parity per polygon)
    const z = -ext + j * cell, inside = new Uint8Array(n);
    for (const P of polys) {
      const xs = [];
      for (let i = 0; i < P.length; i++) {
        const a = P[i], b = P[(i + 1) % P.length];
        if ((a[1] <= z) !== (b[1] <= z)) xs.push(a[0] + (z - a[1]) / (b[1] - a[1]) * (b[0] - a[0]));
      }
      xs.sort((p, q) => p - q);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const i0 = Math.max(0, Math.ceil(toI(xs[k]))), i1 = Math.min(n - 1, Math.floor(toI(xs[k + 1])));
        for (let i = i0; i <= i1; i++) inside[i] = 1;
      }
    }
    for (let i = 0; i < n; i++) if (!inside[i]) D[j * n + i] = -D[j * n + i];
  }
  return { n, ext, cell, D, band };
}

// The coast's shape for a layout: coastShape(x, z, land) is the ground there given the generator's rolling land, and
// coastDist(x, z) the signed distance to the (roughened) coastline
export function makeCoast(C, seed) {
  const polys = C.polys.map((p) => loop(p.pts, 4));
  const ext = C.ext ?? 520, F = coastField(polys, ext, 2.5, C.hills ? 150 : 48);   // (hills inland want the distance further in)
  const tops = C.polys.map((p) => p.top ?? C.top);
  const raw = (x, z) => {   // bilinear over the field; out past it, far inland or far out to sea
    const u = (x + ext) / F.cell, v = (z + ext) / F.cell;
    if (u < 0 || v < 0 || u >= F.n - 1 || v >= F.n - 1) {
      const P = polys[0];   // (the mainland: in or out by parity alone)
      let c = 0;
      for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length]; if ((a[1] <= z) !== (b[1] <= z) && x < a[0] + (z - a[1]) / (b[1] - a[1]) * (b[0] - a[0])) c++; }
      return c & 1 ? F.band : -F.band;
    }
    const i = Math.floor(u), j = Math.floor(v), fu = u - i, fv = v - j, o = j * F.n + i;
    return lerp(lerp(F.D[o], F.D[o + 1], fu), lerp(F.D[o + F.n], F.D[o + F.n + 1], fu), fv);
  };
  // the coastline wanders off the smooth outline: points and coves (~30 m), and a ragged edge (a few metres)
  const coastDist = (x, z) => raw(x, z) + 9 * (fbm(x * 0.022 + 4.1, z * 0.022 - 2.7, seed + 201, 3) - 0.5) * 2 + 2.6 * (fbm(x * 0.11 - 1.3, z * 0.11 + 5.2, seed + 203, 2) - 0.5) * 2;
  // which polygon's top applies: the one nearest (its own outline's distance)
  const topNear = (x, z) => {
    if (polys.length === 1) return tops[0];
    let best = tops[0], bd = -Infinity;
    for (let k = 0; k < polys.length; k++) {
      const P = polys[k];
      let d = Infinity;
      for (let i = 0; i < P.length; i += 2) d = Math.min(d, Math.hypot(P[i][0] - x, P[i][1] - z));
      // (inside: the polygon itself)
      let c = 0;
      for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length]; if ((a[1] <= z) !== (b[1] <= z) && x < a[0] + (z - a[1]) / (b[1] - a[1]) * (b[0] - a[0])) c++; }
      const s = c & 1 ? d : -d;
      if (s > bd) { bd = s; best = tops[k]; }
    }
    return best;
  };
  // (on a 5 m grid, worked out as it's asked for, blended between nodes so a headland's top meets the mainland's softly)
  const TC = 5, TN = Math.round((2 * ext) / TC) + 1, TG = new Float32Array(TN * TN).fill(NaN);
  const topNode = (i, j) => { i = clamp(i, 0, TN - 1); j = clamp(j, 0, TN - 1); const o = j * TN + i; if (TG[o] !== TG[o]) TG[o] = topNear(-ext + i * TC, -ext + j * TC); return TG[o]; };
  const topAt = (x, z) => {
    const u = (x + ext) / TC, v = (z + ext) / TC, i = Math.floor(u), j = Math.floor(v), fu = u - i, fv = v - j;
    return lerp(lerp(topNode(i, j), topNode(i + 1, j), fu), lerp(topNode(i, j + 1), topNode(i + 1, j + 1), fu), fv);
  };
  const SEA = C.sea ?? -9, SHORE = C.shore ?? 9;
  // a cut down through the cliff: from its foot (x, z, at the shore) up along `dir` (radians, inland) over `len` m to
  // the clifftop, `w` wide, its sides steep (side: their grade), seaward of its foot falling at `sea` into the water;
// the ground under it is never raised
  const cuts = (C.cuts ?? []).map((c) => ({ ...c, ux: Math.cos(c.dir), uz: Math.sin(c.dir) }));
  const cutAt = (x, z, h) => {
    for (const c of cuts) {
      const rx = x - c.x, rz = z - c.z, a = rx * c.ux + rz * c.uz, w = Math.abs(rx * -c.uz + rz * c.ux);
      if (a < -40 || a > c.len + 40 || w > c.w + 30) continue;
      const foot = c.foot ?? 1.4, floor = a >= 0 ? foot + a * (c.grade ?? (c.top - foot) / c.len) : foot + a * (c.sea ?? 0);   // (sea: the floor runs on down into the water - a cove's shingle beach)
      const side = floor + Math.max(0, w - c.w / 2) * (c.side ?? 1.4) + Math.max(0, a - c.len) * (c.end ?? 0.8);   // (end: how steeply it closes past its top)
      if (side < h) h = side;
    }
    return h;
  };
  // the country inland (C.hills): rolling hills and a few peaks rising over the plateau, eased in from `from` to `to` m
  // in from the coast, so the cliffs and what stands on their edge keep their height. Rolling: `amp` m of soft swells
  // and broken ridges `scale` m apart; each peak { x, z, h, r, crag }: a dome h m high r m round, steepening to a
  // rocky top broken into ledges (crag 0..1); calm: [[x, z, r, ease]] where the hills ease away to nothing (the flags'
  // and HQs' levelled sites, which would otherwise cut steep banks into them)
  const H = C.hills;
  const hillsAt = (x, z, d) => {
    if (!H) return 0;
    const k = smoothstep(H.from ?? 55, H.to ?? 130, d), kp = smoothstep(25, 70, d);   // (the peaks stand where they're put: their own, shorter ease)
    if (kp <= 0) return 0;
    const f = 1 / (H.scale ?? 150), a = fbm(x * f + 3.3, z * f - 7.1, seed + 221, 3), r = 1 - Math.abs(2 * fbm(x * f * 1.7 - 2.2, z * f * 1.7 + 4.4, seed + 223, 3) - 1);
    let h = (H.amp ?? 10) * (smoothstep(0.32, 0.78, a) * 0.75 + smoothstep(0.55, 0.95, r) * 0.45) * k;
    for (const P of H.peaks ?? []) {
      const dd = Math.hypot(x - P.x, z - P.z) / P.r;
      if (dd >= 1.4) continue;
      const dome = Math.pow(clamp(1 - dd, 0, 1), 1.6) * (1 - dd * 0.15) + 0.06 * smoothstep(1.4, 0.9, dd);
      const n = fbm(x * 0.045 + P.x * 0.01, z * 0.045 - P.z * 0.01, seed + 225, 3);
      let p = P.h * dome * (0.8 + 0.4 * n);
      if (P.crag && dome > 0.35) { const step = 3.2, q = p / step, t = q - Math.floor(q); p = (Math.floor(q) + smoothstep(0.25, 0.75, t)) * step * P.crag + p * (1 - P.crag); }   // (ledges near the top)
      h = Math.max(h, h * 0.4 + p * kp);
    }
    for (const [cx, cz, r, ease] of H.calm ?? []) { const dd = Math.hypot(x - cx, z - cz); if (dd < r + ease) h *= smoothstep(r, r + ease, dd); }
    return h;
  };
  const coastShape = (x, z, land) => {
    const dFull = coastDist(x, z), d = Math.min(dFull, 48);   // (the cliffs and the rise read it as they always did, out to 48 m)
    const top = topAt(x, z);
    // the clifftop's land: the rolling country lifted to the cliff's height and rising inland
    const up = top + (land - 5) * (C.relief ?? 0.55) + (C.rise ?? 12) * smoothstep(0, C.riseOver ?? 180, d) + hillsAt(x, z, dFull);
    // the rock strip: wave-cut ledges and boulders just over the water, highest at the cliff's foot
    const rock = 0.45 + 0.9 * fbm(x * 0.13 + 7.7, z * 0.13 - 3.3, seed + 207, 2);
    const n = fbm(x * 0.21 - 5.1, z * 0.21 + 1.9, seed + 209, 2), knob = 1 - Math.abs(2 * n - 1);
    const shore = rock + 2.2 * Math.pow(knob, 6) + smoothstep(-SHORE * 0.5, 0, d) * 0.8;
    let h;
    if (d >= 0) {
      // the cliff: sheer where its width is a cell, stepped where it's wider (a ledge part-way up)
      const cw = 2.5 + 5 * smoothstep(0.45, 0.75, fbm(x * 0.03 + 9.9, z * 0.03 - 8.8, seed + 211, 2)), t = d / cw;
      const prof = t >= 1 ? 1 : t < 0.45 ? smoothstep(0, 0.45, t) * 0.55 : 0.55 + 0.45 * smoothstep(0.62, 1, t);
      h = lerp(shore + 0.4, up, prof);
    } else {
      const w = SHORE * (0.65 + 0.7 * fbm(x * 0.017 - 3.9, z * 0.017 + 6.1, seed + 213, 2));   // (the strip comes and goes)
      h = d > -w ? shore : lerp(Math.min(shore, -0.4), SEA - 2.5 * fbm(x * 0.01, z * 0.01, seed + 215, 2), smoothstep(-w, -w - 26, d));
    }
    return cutAt(x, z, h);
  };
  return { coastShape, coastDist, polys };
}
