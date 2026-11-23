// The ground and the roads: brush strokes, new roads (graded, bridged where they cross water) and bot paths, and
// roads taken away. The bridge builder and the grader are the generator's (shared/map.js buildBridges, gradeRoads)
// rewritten over map data, so a new bridge is the same thing to the game as a generated one.
import { KIND, ROAD_HALF, BRIDGE_HALF, BRIDGE_CLEAR, BRIDGE_DECK } from '../../shared/map.js';
import { smoothstep, lerp } from '../../engine/core/math.js';

export const BRUSHES = ['raise', 'lower', 'smooth', 'flatten', 'restore'];
const MAX_GRADE = 0.13;

function ground(D) {
  const N = D.res + 1, C = D.cell, half = D.half, H = D.heights;
  return {
    N, C, half,
    at(x, z) {
      const gx = Math.max(0, Math.min(D.res - 1e-4, (x + half) / C)), gz = Math.max(0, Math.min(D.res - 1e-4, (z + half) / C));
      const i = Math.floor(gx), j = Math.floor(gz), fx = gx - i, fz = gz - j;
      const a = H[j * N + i], b = H[j * N + i + 1], c = H[(j + 1) * N + i], d = H[(j + 1) * N + i + 1];
      return fx + fz <= 1 ? a + (b - a) * fx + (c - a) * fz : d + (c - d) * (1 - fx) + (b - d) * (1 - fz);
    },
    each(x, z, R, fn) {
      const i0 = Math.max(0, Math.floor((x - R + half) / C)), i1 = Math.min(D.res, Math.ceil((x + R + half) / C));
      const j0 = Math.max(0, Math.floor((z - R + half) / C)), j1 = Math.min(D.res, Math.ceil((z + R + half) / C));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) fn(j * N + i, -half + i * C, -half + j * C, i, j);
    },
  };
}

// vertices that hold: under what stands (but scatter, which follows), and under the roads
export function pins(D, standing, roadPts) {
  const g = ground(D), out = new Uint8Array(D.heights.length);
  for (const b of standing) g.each((b.min[0] + b.max[0]) / 2, (b.min[2] + b.max[2]) / 2, Math.max(b.max[0] - b.min[0], b.max[2] - b.min[2]) / 2 + g.C, (k, x, z) => {
    if (x >= b.min[0] - g.C && x <= b.max[0] + g.C && z >= b.min[2] - g.C && z <= b.max[2] + g.C) out[k] = 1;
  });
  for (const [x, z] of roadPts) g.each(x, z, ROAD_HALF + 1, (k, vx, vz) => { if ((vx - x) ** 2 + (vz - z) ** 2 < (ROAD_HALF + 1) ** 2) out[k] = 1; });
  return out;
}

// one brush stroke: { tool, pts: [[x, z]...], r, amount }. base: the base's ground, for restore.
export function stroke(D, s, base, pinned) {
  const g = ground(D), H = D.heights, w = new Float32Array(H.length);
  for (const [px, pz] of s.pts) g.each(px, pz, s.r, (k, x, z) => { if (!pinned[k]) w[k] = Math.max(w[k], smoothstep(s.r, s.r * 0.35, Math.hypot(x - px, z - pz))); });
  const target = s.tool === 'flatten' ? g.at(s.pts[0][0], s.pts[0][1]) : 0, before = H.slice();
  for (let k = 0; k < H.length; k++) {
    if (!w[k]) continue;
    if (s.tool === 'raise') H[k] += s.amount * w[k];
    else if (s.tool === 'lower') H[k] -= s.amount * w[k];
    else if (s.tool === 'flatten') H[k] += (target - H[k]) * w[k];
    else if (s.tool === 'restore') H[k] += (base[k] - H[k]) * w[k];
    else if (s.tool === 'smooth') {
      const N = g.N, i = k % N, j = (k - i) / N;
      let sum = 0, n = 0;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const a = i + di, b = j + dj; if (a >= 0 && b >= 0 && a < N && b < N) { sum += before[b * N + a]; n++; } }
      H[k] += (sum / n - H[k]) * w[k] * Math.min(1, s.amount / 4);
    }
    H[k] = Math.max(-40, Math.min(300, H[k]));
  }
}

// Catmull-Rom through the control points, sampled every ~2 m, ending exactly on the last (as the generator's)
export function spline(ctrl) {
  const cr = (a0, a1, a2, a3, t) => 0.5 * (2 * a1 + (-a0 + a2) * t + (2 * a0 - 5 * a1 + 4 * a2 - a3) * t * t + (-a0 + 3 * a1 - 3 * a2 + a3) * t * t * t);
  const pts = [];
  for (let i = 0; i < ctrl.length - 1; i++) {
    const c0 = ctrl[Math.max(0, i - 1)], c1 = ctrl[i], c2 = ctrl[i + 1], c3 = ctrl[Math.min(ctrl.length - 1, i + 2)];
    const n = Math.max(2, Math.ceil(Math.hypot(c2[0] - c1[0], c2[1] - c1[1]) / 2));
    for (let k = 0; k < n; k++) { const t = k / n; pts.push([cr(c0[0], c1[0], c2[0], c3[0], t), cr(c0[1], c1[1], c2[1], c3[1], t)]); }
  }
  pts.push(ctrl[ctrl.length - 1].slice());
  return pts;
}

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
