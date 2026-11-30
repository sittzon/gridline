// The ground and the roads: brush strokes, new roads (graded, bridged where they cross water) and bot paths, and
// roads taken away. The bridge builder and the grader are the generator's (shared/map.js buildBridges, gradeRoads)
// rewritten over map data, so a new bridge is the same thing to the game as a generated one.
import { KIND, ROAD_HALF, BRIDGE_HALF, BRIDGE_CLEAR, BRIDGE_DECK, strutPieces, strutBox } from '../../shared/map.js';
import { smoothstep, lerp, fbm } from '../../fieldkit/core/math.js';
import { ground } from './brush.js';

export { BRUSHES, pins, stroke } from './brush.js';
const MAX_GRADE = 0.13;

export { spline } from './spline.js';   // (the client draws a dragged road with it too)

// bridges where pts dip into the water (straightening each span); returns [[i0, i1]...] and pushes D.bridges
export function bridgesOn(D, pts, addBox) {
  const g = ground(D), H = D.heights, N = g.N, wet = (q) => g.at(q[0], q[1]) < 0.5, spans = [], made = [];
  for (let i = 0; i < pts.length; i++) {
    if (!wet(pts[i])) continue;
    let i0 = i, i1 = i;
    while (i1 + 1 < pts.length && wet(pts[i1 + 1])) i1++;
    const hAt = (k) => g.at(pts[k][0], pts[k][1]), prevEnd = spans.length ? spans[spans.length - 1][1] : 0;
    while (i0 > prevEnd + 1 && i - i0 < 30 && (hAt(i0) < 1.0 || hAt(i0 - 1) > hAt(i0) + 0.3)) i0--;
    const wetEnd = i1;
    while (i1 + 1 < pts.length && i1 - wetEnd < 50 && (hAt(i1) < 1.0 || hAt(i1 + 1) > hAt(i1) + 0.3)) i1++;
    i = i1;
    const A = pts[i0], B = pts[i1], dx = B[0] - A[0], dz = B[1] - A[1], L = Math.hypot(dx, dz);
    if (L < 4 || i0 === 0 || i1 === pts.length - 1) { if (L >= 4) throw new Error('a road can’t start or end in the water'); continue; }
    for (let k = i0 + 1; k < i1; k++) { const t = (k - i0) / (i1 - i0); pts[k] = [A[0] + dx * t, A[1] + dz * t]; }
    const alongX = Math.abs(dx) >= Math.abs(dz);
    const ua = alongX ? A[0] : A[1], ub = alongX ? B[0] : B[1], va = alongX ? A[1] : A[0], vb = alongX ? B[1] : B[0];
    const slope = (vb - va) / (ub - ua), half = BRIDGE_HALF * Math.hypot(1, slope);
    const hA = g.at(A[0], A[1]) + 0.05, hB = g.at(B[0], B[1]) + 0.05;
    const n = Math.max(2, Math.ceil(Math.abs(ub - ua) / 1.5), Math.ceil(Math.abs(hB - hA) / 0.25)), step = (ub - ua) / n;
    const arch = Math.max(0, BRIDGE_CLEAR - (hA + hB) / 2), tops = [], secs = [];
    for (let k = 0; k < n; k++) { const t = (k + 0.5) / n; tops.push(hA + (hB - hA) * t + arch * Math.sin(Math.PI * t)); }
    for (let pass = 0; pass < 30; pass++) for (let k = 1; k < n; k++) {
      const d = tops[k] - tops[k - 1];
      if (Math.abs(d) > 0.3) { const mid = (tops[k] + tops[k - 1]) / 2; tops[k] = mid + Math.sign(d) * 0.15; tops[k - 1] = mid - Math.sign(d) * 0.15; }
    }
    const edge = [hA, ...tops.slice(1).map((t, k) => (tops[k] + t) / 2), hB];
    const concrete = L >= 38, hpK = concrete ? 1.6 : 1, bridge = { a: A, b: B, deck: [], piers: [], tops, edge, concrete };
    spans.push([i0, i1]);
    for (let k = 0; k < n; k++) {
      const u0 = ua + step * k, u1 = u0 + step, um = (u0 + u1) / 2, vm = va + slope * (um - ua);
      const vlo = vm - half - Math.abs(slope * step) / 2, vhi = vm + half + Math.abs(slope * step) / 2;
      const [x0, x1, z0, z1] = alongX ? [Math.min(u0, u1), Math.max(u0, u1), vlo, vhi] : [vlo, vhi, Math.min(u0, u1), Math.max(u0, u1)];
      const ya = edge[k], yb = edge[k + 1], top = Math.max(ya, yb), low = Math.min(ya, yb);
      const box = addBox(x0, low - BRIDGE_DECK, z0, x1, top, z1, KIND.BRIDGE, 240 * hpK);
      if (concrete) box.surface = 'concrete';
      box.u = [um, vm]; box.alongX = alongX; box.k = k; box.ramp = { alongX, ua: u0, ub: u1, ya, yb };
      bridge.deck.push(box.id);
      const rt = 0.12 + Math.abs(slope * step) * 0.5, reach = BRIDGE_HALF * Math.hypot(1, slope);
      for (const sd of [-1, 1]) {
        const e = vm + sd * reach, r0 = sd < 0 ? e - 0.04 : e - rt + 0.04, r1 = r0 + rt;
        const [rx0, rx1, rz0, rz1] = alongX ? [Math.min(u0, u1), Math.max(u0, u1), r0, r1] : [r0, r1, Math.min(u0, u1), Math.max(u0, u1)];
        const rail = addBox(rx0, top, rz0, rx1, top + 1.0, rz1, KIND.BRIDGE, 80 * hpK);
        if (concrete) rail.surface = 'concrete';
        rail.rail = true; (box.rails ||= []).push(rail.id);
      }
      secs.push({ cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, g: g.at((x0 + x1) / 2, (z0 + z1) / 2), low });
    }
    const np = Math.max(2, Math.min(12, Math.round(L / 11)));
    for (let p = 0; p < np; p++) {
      const k = Math.round(((p + 1) / (np + 1)) * (n - 1)), s = secs[k];
      if (!(s.g + 0.15 < s.low - BRIDGE_DECK)) continue;
      // high up: a raking strut to the wall instead (the generator's rule: shared/map.js strutPieces), not on the islands
      const pieces = D.biome === 'islands' ? null : strutPieces(g.at, s, k, n, alongX, dx / L, dz / L);
      if (pieces) {
        for (const q of pieces) { const box = addBox(q.min[0], q.min[1], q.min[2], q.max[0], q.max[1], q.max[2], KIND.BRIDGE, 420 * hpK); strutBox(box, q, k, concrete); bridge.piers.push(box.id); }
        continue;
      }
      const ha = 0.45, hc = 1.1;
      const pier = addBox(s.cx - (alongX ? ha : hc), s.g - 0.6, s.cz - (alongX ? hc : ha), s.cx + (alongX ? ha : hc), s.low - BRIDGE_DECK, s.cz + (alongX ? hc : ha), KIND.BRIDGE, 420 * hpK);
      pier.pier = true; pier.k = k; bridge.piers.push(pier.id);
      if (concrete) pier.surface = 'concrete';
    }
    const held = secs.map((s, k) => bridge.piers.some((id) => D.boxes[id].k === k) || s.low - BRIDGE_DECK <= s.g + 0.15);
    let reach = 2;
    for (let k = 0; k < n; k++) { let d = Infinity; held.forEach((h, j) => { if (h) d = Math.min(d, Math.abs(j - k)); }); if (d < Infinity) reach = Math.max(reach, d + 1); }
    for (const id of bridge.deck) D.boxes[id].span = Math.min(250, reach);
    for (const id of bridge.piers) { const k = D.boxes[id].k; D.boxes[id].carries = bridge.deck.slice(Math.max(0, k - 1), k + 2); }
    // earth embankments at both ends, fill only
    const ux = dx / L, uz = dz / L, sec = Math.abs(step) * Math.hypot(1, slope);
    for (const [E, out, top, grade] of [[A, -1, edge[0], (edge[0] - edge[1]) / sec], [B, 1, edge[n], (edge[n] - edge[n - 1]) / sec]]) {
      const T = top - 0.01, ox = ux * out, oz = uz * out, rise = Math.max(0, T - g.at(E[0] + ox * 4, E[1] + oz * 4));
      const ramp = Math.max(6, rise * 7), core = BRIDGE_HALF + 0.7;
      g.each(E[0], E[1], ramp + core + 8, (k, x, z) => {
        const rx = x - E[0], rz = z - E[1], sAlong = rx * ox + rz * oz, w = Math.abs(rx * oz - rz * ox);
        if (sAlong < -sec * 1.2) return;
        const sa = Math.max(0, sAlong), h0 = H[k];
        let t = T + grade * sa + (h0 - T - grade * sa) * smoothstep(0, ramp, sa);
        if (w <= core) { H[k] = sAlong >= 0 ? t : T + grade * sAlong - 0.12 * smoothstep(0, sec, -sAlong); return; }
        t -= Math.max(0, w - core) * 0.7;
        if (sAlong < 0) t -= Math.max(0, w - core) * 0.6;
        if (t > h0) H[k] = t;
      });
    }
    D.bridges.push(bridge);
    made.push(bridge);
  }
  return { spans, bridges: made };
}

// cuttings and embankments along pts, never in the water, under a bridge or into a flag's or HQ's square
export function grade(D, pts, spans, sites) {
  const g = ground(D), H = D.heights, weight = new Float32Array(H.length), target = new Float32Array(H.length);
  const free = (x, z, h) => sites.reduce((w, s) => Math.min(w, smoothstep(s.inner - 4, s.inner, Math.hypot(x - s.x, z - s.z))), smoothstep(0.6, 2.0, h));
  const n = pts.length, gnd = pts.map(([x, z]) => g.at(x, z)), via = pts.map((_, i) => spans.some(([a, b]) => i >= a && i <= b));
  const pinned = pts.map(([x, z], i) => gnd[i] < 1.2 || free(x, z, gnd[i]) < 0.5 || via[i] || i === 0 || i === n - 1);
  const step = (i) => Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]) * MAX_GRADE;
  const lo = gnd.slice(), hi = gnd.slice();
  for (let i = 1; i < n; i++) if (!pinned[i]) { lo[i] = Math.min(lo[i], lo[i - 1] + step(i)); hi[i] = Math.max(hi[i], hi[i - 1] - step(i)); }
  for (let i = n - 2; i >= 0; i--) if (!pinned[i]) { lo[i] = Math.min(lo[i], lo[i + 1] + step(i + 1)); hi[i] = Math.max(hi[i], hi[i + 1] - step(i + 1)); }
  const prof = lo.map((h, i) => (h + hi[i]) / 2);
  for (let pass = 0; pass < 160; pass++) for (let i = 1; i < n - 1; i++) if (!pinned[i]) prof[i] = (prof[i - 1] + prof[i] * 2 + prof[i + 1]) / 4;
  for (let i = 0; i < n; i++) {
    if (gnd[i] < 1.2 || via[i]) continue;
    const h = Math.max(prof[i], 0.8), shift = Math.abs(gnd[i] - h);
    if (shift < 0.05) continue;
    const core = ROAD_HALF + 1, reach = core + 2 + shift * 2.4, [px, pz] = pts[i];
    g.each(px, pz, reach, (k, x, z) => { const w = smoothstep(reach, core, Math.hypot(x - px, z - pz)); if (w > weight[k]) { weight[k] = w; target[k] = h; } });
  }
  g.each(0, 0, D.half * 2, (k, x, z) => { if (weight[k] > 0) H[k] = lerp(H[k], target[k], weight[k] * free(x, z, H[k])); });
}

// A road that follows the lie of the land: the generator's router (shared/map.js contourRoute) over map data - A* on a
// 5 m grid with a heading, a turn cost, a grade toll and dear water - from each control point to the next, the legs
// joined and thinned (Douglas-Peucker, 1.5 m) into control points the road's spline runs through. D: { size, half,
// playBound, res, cell, heights, seed, biome }. Run once, as the road is laid (model.js): the road keeps the points.
export function followLand(D, ctrl, maxPts = 60) {
  const g = ground(D), IS = D.biome === 'islands', Hs = IS ? (x, z) => Math.max(0.3, g.at(x, z)) : (x, z) => g.at(x, z);
  const path = [ctrl[0].slice()];
  for (let k = 1; k < ctrl.length; k++) {
    const leg = contourRoute(D, Hs, IS, ctrl[k - 1], ctrl[k]);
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
function contourRoute(D, Hs, IS, [x0, z0], [x1, z1], soft = 1) {
  const R = 5, M = Math.round(D.size / R), DN = 16, HALF = D.half;
  const lim = Math.floor((D.playBound - 20 + HALF) / R), lo = M - lim;
  const toI = (v) => Math.max(lo, Math.min(lim, Math.round((v + HALF) / R)));
  const wx = (i) => -HALF + i * R;
  const si = toI(x0), sj = toI(z0), ti = toI(x1), tj = toI(z1), W = M + 1;
  const DIRS = [[1, 0], [2, 1], [1, 1], [1, 2], [0, 1], [-1, 2], [-1, 1], [-2, 1], [-1, 0], [-2, -1], [-1, -1], [-1, -2], [0, -1], [1, -2], [1, -1], [2, -1]];
  const DLEN = DIRS.map(([p, q]) => Math.sqrt(p * p + q * q) * R), DANG = DIRS.map(([p, q]) => Math.atan2(q, p));
  const TURN = [];
  for (let d = 0; d < DN; d++) for (let e = 0; e < DN; e++) {
    let t = Math.abs(DANG[e] - DANG[d]); if (t > Math.PI) t = 2 * Math.PI - t;
    const k = t / (Math.PI / 4);
    TURN.push(t > 2.4 ? Infinity : 8 * k * k);
  }
  const hAt = new Float64Array(W * W).fill(NaN), H = (i, j) => { const o = j * W + i; if (hAt[o] !== hAt[o]) hAt[o] = Hs(wx(i), wx(j)); return hAt[o]; };
  const tollAt = new Float64Array(W * W).fill(-1);
  const toll = (i, j) => { const o = j * W + i; if (tollAt[o] < 0) tollAt[o] = 0.85 + 0.3 * fbm(wx(i) * 0.018 + 5.3, wx(j) * 0.018 - 2.1, D.seed + 77, 2); return tollAt[o]; };
  const NS = W * W * (DN + 1), gc = new Float64Array(NS).fill(Infinity), from = new Int32Array(NS).fill(-1), done = new Uint8Array(NS);
  const edge = new Float64Array(W * W * DN), edgeWet = new Uint8Array(W * W * DN), edgeDone = new Uint8Array(W * W);
  let hf = new Float64Array(4096), hs = new Int32Array(4096), hn = 0;
  const less = (i, j) => hf[i] < hf[j] || (hf[i] === hf[j] && hs[i] < hs[j]);
  const swap = (i, j) => { const f = hf[i]; hf[i] = hf[j]; hf[j] = f; const t = hs[i]; hs[i] = hs[j]; hs[j] = t; };
  const push = (f, st) => {
    if (hn === hf.length) { const nf = new Float64Array(hn * 2), ns = new Int32Array(hn * 2); nf.set(hf); ns.set(hs); hf = nf; hs = ns; }
    hf[hn] = f; hs[hn] = st; let i = hn++;
    while (i > 0) { const pa = (i - 1) >> 1; if (!less(i, pa)) break; swap(i, pa); i = pa; }
  };
  const pop = () => {
    const top = hs[0]; hn--;
    if (hn > 0) {
      hf[0] = hf[hn]; hs[0] = hs[hn]; let i = 0;
      for (;;) { const l = i * 2 + 1, r = l + 1; let m = i; if (l < hn && less(l, m)) m = l; if (r < hn && less(r, m)) m = r; if (m === i) break; swap(i, m); i = m; }
    }
    return top;
  };
  const hEst = (i, j) => Math.sqrt((i - ti) * (i - ti) + (j - tj) * (j - tj)) * R * (IS ? 2.2 : 0.85);
  const S = (sj * W + si) * (DN + 1) + DN;
  gc[S] = 0; push(hEst(si, sj), S);
  let goal = -1;
  while (hn > 0) {
    const st = pop();
    if (done[st]) continue;
    done[st] = 1;
    const d = st % (DN + 1), o = (st - d) / (DN + 1), i = o % W, j = (o - i) / W;
    if (i === ti && j === tj) { goal = st; break; }
    if (!edgeDone[o]) {
      edgeDone[o] = 1;
      const h0 = H(i, j);
      for (let e = 0; e < DN; e++) {
        const ni = i + DIRS[e][0], nj = j + DIRS[e][1];
        if (ni < lo || nj < lo || ni > lim || nj > lim) { edge[o * DN + e] = Infinity; continue; }
        const h1 = H(ni, nj), hm = Hs((wx(i) + wx(ni)) / 2, (wx(j) + wx(nj)) / 2), len = DLEN[e];
        const gr = Math.max(Math.abs(hm - h0), Math.abs(h1 - hm)) / (len / 2);
        edge[o * DN + e] = len * (1 + soft * (30 * gr * gr + (gr > 0.12 ? 60 * (gr - 0.12) : 0))) * toll(ni, nj);
        edgeWet[o * DN + e] = h1 < 0.5 || hm < 0.5 ? (IS ? 2 : 1) : 0;
      }
    }
    for (let e = 0; e < DN; e++) {
      const b = edge[o * DN + e];
      if (b === Infinity) continue;
      const turn = d === DN ? 0 : TURN[d * DN + e];
      if (turn === Infinity) continue;
      const ni = i + DIRS[e][0], nj = j + DIRS[e][1], ns = (nj * W + ni) * (DN + 1) + e;
      if (done[ns]) continue;
      let c = b + turn;
      if (edgeWet[o * DN + e]) c *= edgeWet[o * DN + e] === 2 ? 2.4 : 12;
      const ng = gc[st] + c;
      if (ng < gc[ns]) { gc[ns] = ng; from[ns] = st; push(ng + hEst(ni, nj), ns); }
    }
  }
  if (goal < 0) return [];
  const path = [];
  for (let st = goal; st !== -1; st = from[st]) { const o = Math.floor(st / (DN + 1)); path.push([wx(o % W), wx(Math.floor(o / W))]); }
  path.reverse();
  path[0] = [x0, z0]; path[path.length - 1] = [x1, z1];
  let L = 0;
  for (let k = 1; k < path.length; k++) L += Math.hypot(path[k][0] - path[k - 1][0], path[k][1] - path[k - 1][1]);
  if (soft === 1 && L > 2.2 * Math.hypot(x1 - x0, z1 - z0) + 20) return contourRoute(D, Hs, IS, [x0, z0], [x1, z1], 0.6);
  return path;
}
