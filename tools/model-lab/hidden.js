#!/usr/bin/env node
// Triangles no camera can see: for each triangle of a mesh, rays are cast from points on it (nudged off the surface)
// over the hemisphere it faces; a triangle none of whose rays get out of the mesh's bounding sphere is buried - inside
// another part (a cylinder's cap sunk in a hull, a box's faces inside the next box), under clothing, between parts
// pressed together. Drawn for nothing (and shaded, where nothing in front of them was drawn first).
//
//   node tools/model-lab/hidden.js [--only <regex>] [--chars] [--min <share>] [--json] [--rays N] [--nudge m]
//   node tools/model-lab/hidden.js --raw <in.bin> <out.bin>     (for build_characters.py: see readRaw)
//
// Per mesh within itself only: what a separate mesh drawn over it would hide (the jeep's body over its chassis) isn't
// counted. Exported for the builders: hiddenTriangles(pos, idx, opts) -> Uint8Array flags, and hiddenParallel (the
// same, split over worker threads; same answer).
import { readModels } from '../blender/model-packs.js';
import { readFileSync, writeFileSync } from 'node:fs';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

// ---- a BVH over triangles (median split), ray -> any hit before tmax
function buildBVH(P, I) {
  const n = I.length / 3, cen = new Float32Array(n * 3), bmin = new Float32Array(n * 3), bmax = new Float32Array(n * 3);
  for (let t = 0; t < n; t++) for (let k = 0; k < 3; k++) {
    const a = P[I[t * 3] * 3 + k], b = P[I[t * 3 + 1] * 3 + k], c = P[I[t * 3 + 2] * 3 + k];
    bmin[t * 3 + k] = Math.min(a, b, c); bmax[t * 3 + k] = Math.max(a, b, c); cen[t * 3 + k] = (a + b + c) / 3;
  }
  const order = new Uint32Array(n); for (let i = 0; i < n; i++) order[i] = i;
  const nodes = [];   // { lo:[3], hi:[3], l, r, s, e }
  const make = (s, e) => {
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let i = s; i < e; i++) { const t = order[i]; for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], bmin[t * 3 + k]); hi[k] = Math.max(hi[k], bmax[t * 3 + k]); } }
    const id = nodes.length; nodes.push({ lo, hi, l: -1, r: -1, s, e });
    if (e - s <= 4) return id;
    let ax = 0; for (let k = 1; k < 3; k++) if (hi[k] - lo[k] > hi[ax] - lo[ax]) ax = k;
    const sub = Array.from(order.subarray(s, e)).sort((a, b) => cen[a * 3 + ax] - cen[b * 3 + ax]);
    order.set(sub, s);
    const m = (s + e) >> 1;
    nodes[id].l = make(s, m); nodes[id].r = make(m, e);
    return id;
  };
  if (n) make(0, n);
  return { nodes, order };
}

function rayHits(bvh, P, I, ox, oy, oz, dx, dy, dz, tmax) {
  const { nodes, order } = bvh, stack = [0];
  const ix = 1 / dx, iy = 1 / dy, iz = 1 / dz;
  while (stack.length) {
    const nd = nodes[stack.pop()];
    let t0 = 0, t1 = tmax;
    for (let k = 0; k < 3; k++) {
      const o = k === 0 ? ox : k === 1 ? oy : oz, inv = k === 0 ? ix : k === 1 ? iy : iz;
      let a = (nd.lo[k] - o) * inv, b = (nd.hi[k] - o) * inv;
      if (a > b) { const c = a; a = b; b = c; }
      if (a > t0) t0 = a; if (b < t1) t1 = b;
      if (t0 > t1) break;
    }
    if (t0 > t1) continue;
    if (nd.l < 0) {
      for (let i = nd.s; i < nd.e; i++) {
        const t = order[i];
        const a = I[t * 3] * 3, b = I[t * 3 + 1] * 3, c = I[t * 3 + 2] * 3;
        const e1x = P[b] - P[a], e1y = P[b + 1] - P[a + 1], e1z = P[b + 2] - P[a + 2];
        const e2x = P[c] - P[a], e2y = P[c + 1] - P[a + 1], e2z = P[c + 2] - P[a + 2];
        const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x;
        const det = e1x * px + e1y * py + e1z * pz;
        if (Math.abs(det) < 1e-14) continue;
        const inv = 1 / det, sx = ox - P[a], sy = oy - P[a + 1], sz = oz - P[a + 2];
        const u = (sx * px + sy * py + sz * pz) * inv; if (u < 0 || u > 1) continue;
        const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
        const v = (dx * qx + dy * qy + dz * qz) * inv; if (v < 0 || u + v > 1) continue;
        const tt = (e2x * qx + e2y * qy + e2z * qz) * inv;
        if (tt > 1e-6 && tt < tmax) return true;
      }
    } else { stack.push(nd.l, nd.r); }
  }
  return false;
}

const TRI_PTS = [[1 / 3, 1 / 3, 1 / 3], [0.98, 0.01, 0.01], [0.01, 0.98, 0.01], [0.01, 0.01, 0.98], [0.495, 0.495, 0.01], [0.01, 0.495, 0.495], [0.495, 0.01, 0.495],
  [0.8, 0.1, 0.1], [0.1, 0.8, 0.1], [0.1, 0.1, 0.8]];
// connected pieces: triangles joined through corners at the same place (welded to 0.01 mm)
function pieces(P, I) {
  const n = I.length / 3, key = new Map(), vid = new Int32Array(P.length / 3);
  for (let v = 0; v < vid.length; v++) {
    const k = `${Math.round(P[v * 3] * 1e5)},${Math.round(P[v * 3 + 1] * 1e5)},${Math.round(P[v * 3 + 2] * 1e5)}`;
    let id = key.get(k); if (id === undefined) key.set(k, id = key.size); vid[v] = id;
  }
  const up = new Int32Array(key.size).map((_, i) => i), find = (x) => { while (up[x] !== x) x = up[x] = up[up[x]]; return x; };
  for (let t = 0; t < n; t++) { const a = find(vid[I[t * 3]]), b = find(vid[I[t * 3 + 1]]), c = find(vid[I[t * 3 + 2]]); up[b] = a; up[find(c)] = a; }
  const out = new Int32Array(n); for (let t = 0; t < n; t++) out[t] = find(vid[I[t * 3]]);
  return out;
}

// is any triangle of another piece within d of point p? (BVH over the blockers, `own` the piece to leave out)
function nearOther(bvh, P, I, piece, own, px, py, pz, d) {
  const { nodes, order } = bvh, stack = [0], d2 = d * d;
  while (stack.length) {
    const nd = nodes[stack.pop()];
    if (px < nd.lo[0] - d || px > nd.hi[0] + d || py < nd.lo[1] - d || py > nd.hi[1] + d || pz < nd.lo[2] - d || pz > nd.hi[2] + d) continue;
    if (nd.l >= 0) { stack.push(nd.l, nd.r); continue; }
    for (let i = nd.s; i < nd.e; i++) {
      const t = order[i]; if (piece[t] === own) continue;
      if (pointTri2(P, I, t, px, py, pz) < d2) return true;
    }
  }
  return false;
}
// squared distance from a point to triangle t (Ericson's closest point)
function pointTri2(P, I, t, px, py, pz) {
  const a = I[t * 3] * 3, b = I[t * 3 + 1] * 3, c = I[t * 3 + 2] * 3;
  const A = [P[a], P[a + 1], P[a + 2]], B = [P[b], P[b + 1], P[b + 2]], C = [P[c], P[c + 1], P[c + 2]], p = [px, py, pz];
  const sub = (u, v) => [u[0] - v[0], u[1] - v[1], u[2] - v[2]], dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
  const ab = sub(B, A), ac = sub(C, A), ap = sub(p, A), d1 = dot(ab, ap), d2 = dot(ac, ap);
  const at = (q) => { const e = sub(p, q); return dot(e, e); }, lerp3 = (u, v, k) => [u[0] + (v[0] - u[0]) * k, u[1] + (v[1] - u[1]) * k, u[2] + (v[2] - u[2]) * k];
  if (d1 <= 0 && d2 <= 0) return at(A);
  const bp = sub(p, B), d3 = dot(ab, bp), d4 = dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return at(B);
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) return at(lerp3(A, B, d1 / (d1 - d3)));
  const cp = sub(p, C), d5 = dot(ab, cp), d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return at(C);
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) return at(lerp3(A, C, d2 / (d2 - d6)));
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) return at(lerp3(B, C, (d4 - d3) / ((d4 - d3) + (d5 - d6))));
  const den = 1 / (va + vb + vc), v = vb * den, w = vc * den;
  return at([A[0] + ab[0] * v + ac[0] * w, A[1] + ab[1] * v + ac[1] * w, A[2] + ab[2] * v + ac[2] * w]);
}

// directions over the sphere (Fibonacci), fixed
function sphereDirs(n) {
  const out = [], g = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) { const y = 1 - (2 * (i + 0.5)) / n, r = Math.sqrt(1 - y * y), a = g * i; out.push([Math.cos(a) * r, y, Math.sin(a) * r]); }
  return out;
}

// pos: Float32Array xyz per vertex; idx: index array. Returns Uint8Array(tris): 1 = no ray from it gets out.
// Both sides of a triangle are tried when twoSided (a card, a cloth panel drawn without culling). test: a Uint8Array
// per triangle, only those with 1 are tried (the rest come back 0); occ: only triangles with 1 block rays (alpha
// cards - hair, lashes - are seen through). from / to: the range of triangles tried (a worker's share). dense: false
// tries only the ten points (~30x quicker on a hidden triangle: it never gets out early, and the dense pass is up to
// 600 points), no contact test.
// A hidden triangle comes back 2 instead of 1 when another piece comes within `contact` of it (a part pressed flush
// on it, or running into it): what hides it there is a seam, and a bevelled seam leaves hairline crevices no sampling
// finds (a rail tooth's foot showed specks a pixel wide). The full-detail meshes, seen close, keep those (append-meshes).
// Each point is tried at two heights off the surface: right on it (0.5 mm: through a slit between parts) and a little
// further (nudge: past a thin layer lying on it). A triangle still unseen is then tried point by point along its edges
// (every `edgeStep`) and across it (every `areaStep`): a long bevel strip along a seam may show only through a
// slit a millimetre or two wide somewhere along it (a crate's slat edge went see-through when only ten points were tried).
export function hiddenTriangles(pos, idx, { rays = 192, nudge = 0.004, twoSided = false, edgeStep = 0.01, areaStep = 0.02, maxPts = 600, test = null, occ = null, from = 0, to = Infinity, contact = 0.002, dense = true } = {}) {
  const n = idx.length / 3, out = new Uint8Array(n);
  if (!n) return out;
  let oidx = idx;   // (the blockers' triangles; the BVH's own numbering)
  if (occ) { const k = []; for (let t = 0; t < n; t++) if (occ[t]) k.push(idx[t * 3], idx[t * 3 + 1], idx[t * 3 + 2]); oidx = Uint32Array.from(k); }
  if (!oidx.length) return out;
  const bvh = buildBVH(pos, oidx), root = bvh.nodes[0];
  const allPiece = pieces(pos, idx), opiece = occ ? Int32Array.from(allPiece.filter((_, t) => occ[t])) : allPiece;
  const cx = (root.lo[0] + root.hi[0]) / 2, cy = (root.lo[1] + root.hi[1]) / 2, cz = (root.lo[2] + root.hi[2]) / 2;
  const R = Math.hypot(root.hi[0] - root.lo[0], root.hi[1] - root.lo[1], root.hi[2] - root.lo[2]) * 0.5 + 0.01;
  const dirs = sphereDirs(rays), denseDirs = sphereDirs(Math.max(48, rays >> 1));
  const heights = [0.0005, nudge];
  for (let t = from; t < Math.min(n, to); t++) {
    if (test && !test[t]) continue;
    const a = idx[t * 3] * 3, b = idx[t * 3 + 1] * 3, c = idx[t * 3 + 2] * 3;
    const e1 = [pos[b] - pos[a], pos[b + 1] - pos[a + 1], pos[b + 2] - pos[a + 2]], e2 = [pos[c] - pos[a], pos[c + 1] - pos[a + 1], pos[c + 2] - pos[a + 2]];
    let nx = e1[1] * e2[2] - e1[2] * e2[1], ny = e1[2] * e2[0] - e1[0] * e2[2], nz = e1[0] * e2[1] - e1[1] * e2[0];
    const nl = Math.hypot(nx, ny, nz);
    if (nl < 1e-12) { out[t] = 1; continue; }   // (zero area: nothing to see either)
    nx /= nl; ny /= nl; nz /= nl;
    const sees = (w, D) => {
      for (const side of twoSided ? [1, -1] : [1]) for (const hgt of heights) {
        const px = pos[a] * w[0] + pos[b] * w[1] + pos[c] * w[2] + nx * hgt * side;
        const py = pos[a + 1] * w[0] + pos[b + 1] * w[1] + pos[c + 1] * w[2] + ny * hgt * side;
        const pz = pos[a + 2] * w[0] + pos[b + 2] * w[1] + pos[c + 2] * w[2] + nz * hgt * side;
        const far = Math.hypot(px - cx, py - cy, pz - cz) + R;
        for (const d of D) {
          if ((d[0] * nx + d[1] * ny + d[2] * nz) * side <= 0.02) continue;
          if (!rayHits(bvh, pos, oidx, px, py, pz, d[0], d[1], d[2], far)) return true;
        }
      }
      return false;
    };
    // first the centre, the edges' middles and right at each corner (a triangle straddling a seam - a hoop's top face
    // running into the drum - shows only a sliver by its outer corner)
    if (TRI_PTS.some((w) => sees(w, dirs))) continue;
    if (!dense) { out[t] = 1; continue; }   // (the quick test alone: build_characters.py's poses after the bind pose)
    // then densely: along each edge (1% in from it) and over a grid across it
    const L = [Math.hypot(...e1), Math.hypot(e2[0] - e1[0], e2[1] - e1[1], e2[2] - e1[2]), Math.hypot(...e2)];
    const pts = [];
    const E = [[0, 1, 2], [1, 2, 0], [2, 0, 1]];
    for (let k = 0; k < 3; k++) {
      const m = Math.min(64, Math.ceil(L[k] / edgeStep));
      for (let i = 1; i < m; i++) { const u = i / m, w = [0, 0, 0]; w[E[k][0]] = (1 - u) * 0.99; w[E[k][1]] = u * 0.99; w[E[k][2]] = 0.01; pts.push(w); }
    }
    const g = Math.min(24, Math.ceil(Math.max(...L) / areaStep));
    for (let i = 1; i < g; i++) for (let j = 1; i + j < g; j++) pts.push([i / g, j / g, 1 - (i + j) / g]);
    if (pts.length > maxPts) { const k = pts.length / maxPts; const s = []; for (let i = 0; i < maxPts; i++) s.push(pts[Math.floor(i * k)]); pts.length = 0; pts.push(...s); }
    if (pts.some((w) => sees(w, denseDirs))) continue;
    const near = contact > 0 && TRI_PTS.some((w) => nearOther(bvh, pos, oidx, opiece, allPiece[t],
      pos[a] * w[0] + pos[b] * w[1] + pos[c] * w[2], pos[a + 1] * w[0] + pos[b + 1] * w[1] + pos[c + 1] * w[2], pos[a + 2] * w[0] + pos[b + 2] * w[1] + pos[c + 2] * w[2], contact));
    out[t] = near ? 2 : 1;
  }
  return out;
}

// the same over worker threads: each takes an interleaved share of the triangles (neighbours cost alike)
export async function hiddenParallel(pos, idx, opts = {}, threads = Math.max(1, availableParallelism() - 1)) {
  const n = idx.length / 3;
  if (threads <= 1 || n < 2000) return hiddenTriangles(pos, idx, opts);
  const chunk = 512, shares = [];
  for (let s = 0; s < n; s += chunk) shares.push([s, Math.min(n, s + chunk)]);
  const out = new Uint8Array(n);
  await Promise.all(Array.from({ length: threads }, (_, w) => new Promise((res, rej) => {
    const mine = shares.filter((_, k) => k % threads === w);
    const wk = new Worker(new URL(import.meta.url), { workerData: { pos, idx, opts, mine }, execArgv: [] });
    wk.on('message', (r) => { for (const [s, e, flags] of r) out.set(flags.subarray(s, e), s); res(); });
    wk.on('error', rej);
  })));
  return out;
}
if (!isMainThread && workerData?.mine) {
  const { pos, idx, opts, mine } = workerData;
  parentPort.postMessage(mine.map(([s, e]) => [s, e, hiddenTriangles(pos, idx, { ...opts, from: s, to: e })]));
}

// --raw in out: in = u32 nv, u32 nt, u32 flags (bit 0: two-sided, bit 1: the quick test only), f32 rays, f32 nudge, then f32 xyz per vertex, u32
// three per triangle, u8 per triangle (bit 0: try it, bit 1: it blocks rays); out = u8 per triangle (1: hidden)
async function raw(inp, outp) {
  const b = readFileSync(inp), dv = new DataView(b.buffer, b.byteOffset);
  const nv = dv.getUint32(0, true), nt = dv.getUint32(4, true), fl = dv.getUint32(8, true), rays = dv.getFloat32(12, true), nudge = dv.getFloat32(16, true);
  let o = 20;
  const pos = new Float32Array(b.buffer.slice(b.byteOffset + o, b.byteOffset + o + nv * 12)); o += nv * 12;
  const idx = new Uint32Array(b.buffer.slice(b.byteOffset + o, b.byteOffset + o + nt * 12)); o += nt * 12;
  const m = b.subarray(o, o + nt), test = new Uint8Array(nt), occ = new Uint8Array(nt);
  for (let t = 0; t < nt; t++) { test[t] = m[t] & 1; occ[t] = (m[t] >> 1) & 1; }
  const h = await hiddenParallel(pos, idx, { rays, nudge, twoSided: !!(fl & 1), dense: !(fl & 2), test, occ });
  writeFileSync(outp, h);
}

async function main() {
  const args = process.argv.slice(2), opt = (k, d) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);
  const only = opt('--only') ? new RegExp(opt('--only')) : null, rays = +opt('--rays', 192), nudge = +opt('--nudge', 0.004), min = +opt('--min', 0.03);
  if (args.includes('--raw')) { const i = args.indexOf('--raw'); return raw(args[i + 1], args[i + 2]); }
  const rows = [];
  if (args.includes('--chars')) {
    const man = JSON.parse(readFileSync(join(ROOT, 'public/models/characters.json'), 'utf8')), bin = readFileSync(join(ROOT, 'public/models/characters.bin'));
    for (const [cls, c] of Object.entries(man.classes)) for (const [k, l] of c.lods.entries()) {
      const name = `${cls}_lod${k}`; if (only && !only.test(name)) continue;
      const pos = new Float32Array(l.vc * 3), dv = new DataView(bin.buffer, bin.byteOffset + l.vo);
      for (let i = 0; i < l.vc; i++) for (let j = 0; j < 3; j++) pos[i * 3 + j] = dv.getFloat32(i * 32 + j * 4, true);
      const idx = l.u32 ? new Uint32Array(bin.buffer.slice(bin.byteOffset + l.io, bin.byteOffset + l.io + l.ic * 4)) : new Uint16Array(bin.buffer.slice(bin.byteOffset + l.io, bin.byteOffset + l.io + l.ic * 2));
      const h = await hiddenParallel(pos, idx, { rays, nudge, twoSided: true });
      rows.push({ name, tris: l.ic / 3, hidden: h.reduce((s, v) => s + (v ? 1 : 0), 0), deep: h.reduce((s, v) => s + (v === 1 ? 1 : 0), 0) });
    }
  } else {
    const pk = readModels(opt('--dir') || join(ROOT, 'public/models'));
    for (const name of Object.keys(pk.meshes)) {
      if (only && !only.test(name)) continue;
      const m = pk.meshes[name], d = pk.data(name);
      const V = new Float32Array(d.v.buffer.slice(d.v.byteOffset, d.v.byteOffset + d.v.length));
      const pos = new Float32Array(m.vc * 3); for (let i = 0; i < m.vc; i++) for (let j = 0; j < 3; j++) pos[i * 3 + j] = V[i * 7 + j];
      const idx = m.u32 ? new Uint32Array(d.i.buffer.slice(d.i.byteOffset, d.i.byteOffset + d.i.length)) : new Uint16Array(d.i.buffer.slice(d.i.byteOffset, d.i.byteOffset + d.i.length));
      const h = await hiddenParallel(pos, idx, { rays, nudge });
      rows.push({ name, tris: m.ic / 3, hidden: h.reduce((s, v) => s + (v ? 1 : 0), 0), deep: h.reduce((s, v) => s + (v === 1 ? 1 : 0), 0) });
    }
  }
  rows.sort((a, b) => b.hidden - a.hidden);
  if (args.includes('--json')) { console.log(JSON.stringify(rows)); return; }
  let tot = 0, hid = 0;
  for (const r of rows) { tot += r.tris; hid += r.hidden; if (r.hidden / r.tris >= min && r.hidden >= 8) console.log(`${r.name.padEnd(28)} ${String(r.hidden).padStart(6)} of ${String(r.tris).padStart(6)} hidden (${Math.round((100 * r.hidden) / r.tris)}%), ${r.deep} with nothing pressed on them`); }
  console.log(`${rows.length} meshes: ${hid} of ${tot} triangles hidden (${((100 * hid) / Math.max(1, tot)).toFixed(1)}%)`);
}
if (isMainThread && process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();
