// An asset in numbers: its meshes put together as the model lab shows them (parts.js), each split into its pieces (the
// separate solids it was built from: positions welded, triangles joined through shared corners), the pieces' boxes,
// and where pieces nearly line up but don't, pass through each other, or float just off each other:
//   node tools/model-lab/measure.js <asset | mesh>... [--level 1|2] [--all] [--json]
//     weapon:pistol, prop:barrel, veh:tank (the lab's ids) or a mesh's name (gun_pistol_poly); --all lists every piece
// Coordinates are the game's: x to the right, y up, z to the back (an asset's front is -z); printed in millimetres.
// Findings (also the lab's checks, checks.js, as notes):
//   shift   two touching pieces, both long along an axis, both ends there 0.8-15 mm off the same way: one slid along
//           the other (the P-9's slide and frame were 10 mm apart at both ends). A narrower piece centred on a wider
//           one (its ends in from both sides) is nesting, not this.
//   flush   the same pair with one end lined up and the other 0.8-2 mm off it: meant to line up?
//   through a piece passes through a wall under 12 mm thick of one at least twice its size, out the other side (the
//           launcher's venturi ribs ran through its cone into the bore). A rod ending inside a block isn't this, nor
//           two of a size crossing (a rocket's fins).
//   gap     a piece touching nothing, 0.3-3 mm off another: floating just off it (a light seam)
// The piece list's `open` is how many edges have a face on one side only: mostly the build's own work (append-meshes
// takes out the triangles no camera sees), so only a hint; the lab's back-faces view shows what's really one-sided.
import { readModels } from '../blender/model-packs.js';
import { mat4 } from '../../fieldkit/core/math.js';
import { PART_SCALE, partAt } from './parts.js';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const LIMITS = { shift: [0.0008, 0.015], flush: [0.0003, 0.0008, 0.002], wall: 0.012, gap: [0.0003, 0.003], touch: 0.0015 };
const AXES = ['x', 'y', 'z'], END = [['left', 'right'], ['bottom', 'top'], ['front', 'back']];
const mm = (v) => Math.round(v * 10000) / 10;

// the asset's meshes in one set of arrays, placed as the lab places them; level: 0 full, 1 / 2 its levels
export function assemble(pk, names, level = 0) {
  const parts = [];
  for (const base of names) {
    const name = level ? (pk.meshes[`${base}_l${level}`] ? `${base}_l${level}` : null) : base;
    if (!name || !pk.meshes[name]) continue;
    const e = pk.meshes[name], d = pk.data(name);
    const V = new Float32Array(d.v.buffer.slice(d.v.byteOffset, d.v.byteOffset + d.v.length));
    const I = e.u32 ? new Uint32Array(d.i.buffer.slice(d.i.byteOffset, d.i.byteOffset + d.i.length)) : new Uint16Array(d.i.buffer.slice(d.i.byteOffset, d.i.byteOffset + d.i.length));
    const j = partAt(base) || [0, 0, 0, 0, 0, 0], s = PART_SCALE[base] || [1, 1, 1], M = mat4.create(), p = [0, 0, 0];
    mat4.compose(M, j[0], j[1], j[2], j[3], j[4], j[5], s[0], s[1], s[2]);
    const pos = new Float64Array(e.vc * 3);
    const S = e.s || 7;   // (floats a vertex: 9 with a texture sheet)
    for (let i = 0; i < e.vc; i++) { mat4.transformPoint(M, V[i * S], V[i * S + 1], V[i * S + 2], p); pos.set(p, i * 3); }
    parts.push({ name: base, mesh: name, pos, idx: I });
  }
  return parts;
}

// a mesh's pieces: corners welded by position, triangles joined through shared corners
function piecesOf(part) {
  const { pos, idx } = part, nv = pos.length / 3, weld = new Int32Array(nv), keys = new Map();
  for (let i = 0; i < nv; i++) {
    const k = `${Math.round(pos[i * 3] * 1e5)},${Math.round(pos[i * 3 + 1] * 1e5)},${Math.round(pos[i * 3 + 2] * 1e5)}`;
    let w = keys.get(k); if (w === undefined) { w = keys.size; keys.set(k, w); } weld[i] = w;
  }
  const up = new Int32Array(keys.size).map((_, i) => i), find = (a) => { while (up[a] !== a) { up[a] = up[up[a]]; a = up[a]; } return a; };
  const nt = idx.length / 3;
  for (let t = 0; t < nt; t++) { const a = find(weld[idx[t * 3]]); for (let k = 1; k < 3; k++) { const b = find(weld[idx[t * 3 + k]]); if (a !== b) up[b] = a; } }
  const byRoot = new Map();
  for (let t = 0; t < nt; t++) {
    const r = find(weld[idx[t * 3]]);
    if (!byRoot.has(r)) byRoot.set(r, []);
    byRoot.get(r).push(t);
  }
  return [...byRoot.values()].map((tris) => {
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity], edges = new Map();
    for (const t of tris) for (let k = 0; k < 3; k++) {
      const v = idx[t * 3 + k];
      for (let a = 0; a < 3; a++) { const c = pos[v * 3 + a]; if (c < min[a]) min[a] = c; if (c > max[a]) max[a] = c; }
      const a = weld[idx[t * 3 + k]], b = weld[idx[t * 3 + (k + 1) % 3]], key = a < b ? `${a}:${b}` : `${b}:${a}`;
      const e = edges.get(key); if (e) e.n++; else edges.set(key, { n: 1, a: idx[t * 3 + k], b: idx[t * 3 + (k + 1) % 3] });
    }
    let open = 0; for (const e of edges.values()) if (e.n === 1) open++;
    return { part, tris, min, max, size: max.map((v, a) => v - min[a]), edges: [...edges.values()], open };
  });
}

// ---- geometry
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const vtx = (part, i) => [part.pos[i * 3], part.pos[i * 3 + 1], part.pos[i * 3 + 2]];
const triPts = (pc, t) => { const I = pc.part.idx; return [vtx(pc.part, I[t * 3]), vtx(pc.part, I[t * 3 + 1]), vtx(pc.part, I[t * 3 + 2])]; };
// a segment p..q through triangle a b c: the point and the triangle's normal, or null
function segTri(p, q, a, b, c) {
  const e1 = sub(b, a), e2 = sub(c, a), d = sub(q, p), h = cross(d, e2), det = dot(e1, h);
  if (Math.abs(det) < 1e-14) return null;
  const f = 1 / det, s = sub(p, a), u = f * dot(s, h); if (u < 0 || u > 1) return null;
  const qq = cross(s, e1), v = f * dot(d, qq); if (v < 0 || u + v > 1) return null;
  const t = f * dot(e2, qq); if (t <= 1e-9 || t >= 1 - 1e-9) return null;
  const n = cross(e1, e2), L = Math.hypot(...n) || 1;
  return { t, at: [p[0] + d[0] * t, p[1] + d[1] * t, p[2] + d[2] * t], n: [n[0] / L, n[1] / L, n[2] / L] };
}
// the nearest point of triangle a b c to p (Ericson, Real-Time Collision Detection 5.1.5): its distance
function pointTri(p, a, b, c) {
  const ab = sub(b, a), ac = sub(c, a), ap = sub(p, a), d1 = dot(ab, ap), d2 = dot(ac, ap);
  const at = (q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]), mix = (o, d, k) => [o[0] + d[0] * k, o[1] + d[1] * k, o[2] + d[2] * k];
  if (d1 <= 0 && d2 <= 0) return at(a);
  const bp = sub(p, b), d3 = dot(ab, bp), d4 = dot(ac, bp); if (d3 >= 0 && d4 <= d3) return at(b);
  const vc = d1 * d4 - d3 * d2; if (vc <= 0 && d1 >= 0 && d3 <= 0) return at(mix(a, ab, d1 / (d1 - d3)));
  const cp = sub(p, c), d5 = dot(ab, cp), d6 = dot(ac, cp); if (d6 >= 0 && d5 <= d6) return at(c);
  const vb = d5 * d2 - d1 * d6; if (vb <= 0 && d2 >= 0 && d6 <= 0) return at(mix(a, ac, d2 / (d2 - d6)));
  const va = d3 * d6 - d5 * d4; if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) return at(mix(b, sub(c, b), (d4 - d3) / ((d4 - d3) + (d5 - d6))));
  const den = 1 / (va + vb + vc); return at([a[0] + ab[0] * vb * den + ac[0] * vc * den, a[1] + ab[1] * vb * den + ac[1] * vc * den, a[2] + ab[2] * vb * den + ac[2] * vc * den]);
}
const boxGap = (A, B) => Math.max(0, ...[0, 1, 2].map((a) => Math.max(A.min[a] - B.max[a], B.min[a] - A.max[a])));
const inBox = (p, B, r) => p[0] >= B.min[0] - r && p[0] <= B.max[0] + r && p[1] >= B.min[1] - r && p[1] <= B.max[1] + r && p[2] >= B.min[2] - r && p[2] <= B.max[2] + r;
// a piece's triangles in a grid (cells of `cell` metres), for the tests below; a triangle (or a question) spanning more
// than CELLS_MAX cells goes on a plain list instead (a long beam laid diagonally covered tens of thousands)
const CELLS_MAX = 256, ckey = (i, j, k) => ((i * 73856093) ^ (j * 19349663) ^ (k * 83492791)) | 0;
function gridOf(pc, cell) {
  if (pc.grid) return pc.grid;
  const g = new Map(), big = [], span = (lo, hi) => (hi[0] - lo[0] + 1) * (hi[1] - lo[1] + 1) * (hi[2] - lo[2] + 1);
  for (const t of pc.tris) {
    const P = triPts(pc, t), lo = [0, 1, 2].map((a) => Math.floor(Math.min(P[0][a], P[1][a], P[2][a]) / cell)), hi = [0, 1, 2].map((a) => Math.floor(Math.max(P[0][a], P[1][a], P[2][a]) / cell));
    if (span(lo, hi) > CELLS_MAX) { big.push(t); continue; }
    for (let i = lo[0]; i <= hi[0]; i++) for (let j = lo[1]; j <= hi[1]; j++) for (let k = lo[2]; k <= hi[2]; k++) { const kk = ckey(i, j, k); let c = g.get(kk); if (!c) g.set(kk, (c = [])); c.push(t); }
  }
  pc.grid = { near(qlo, qhi) {
    const a = qlo.map((v) => Math.floor(v / cell)), b = qhi.map((v) => Math.floor(v / cell));
    if (span(a, b) > CELLS_MAX) return pc.tris;
    const out = new Set(big);
    for (let i = a[0]; i <= b[0]; i++) for (let j = a[1]; j <= b[1]; j++) for (let k = a[2]; k <= b[2]; k++) for (const t of g.get(ckey(i, j, k)) || []) out.add(t);
    return out;
  } };
  return pc.grid;
}
// A's edges through B's triangles: an edge going in through one face and out of one turned the other way within
// LIMITS.wall passes through a wall of B (out the other side)
function throughWall(A, B, cell) {
  const G = gridOf(B, cell);
  for (const e of A.edges) {
    const p = vtx(A.part, e.a), q = vtx(A.part, e.b);
    if (!inBox(p, B, 0) && !inBox(q, B, 0) && boxGap({ min: p.map((v, a) => Math.min(v, q[a])), max: p.map((v, a) => Math.max(v, q[a])) }, B) > 0) continue;
    const hits = [];
    for (const t of G.near(p.map((v, a) => Math.min(v, q[a])), p.map((v, a) => Math.max(v, q[a])))) { const P = triPts(B, t), h = segTri(p, q, ...P); if (h) hits.push(h); }
    if (hits.length < 2) continue;
    hits.sort((x, y) => x.t - y.t);
    for (let i = 0; i + 1 < hits.length; i++) {
      const h1 = hits[i], h2 = hits[i + 1], d = sub(h2.at, h1.at), L = Math.hypot(...d);
      if (L > 0.0005 && L < LIMITS.wall && dot(h1.n, h2.n) < -0.5) return { at: h1.at.map((v, a) => (v + h2.at[a]) / 2), thick: L };
    }
  }
  return null;
}
// does any edge of A cross B (or B's cross A)?
function touches(A, B, cell) {
  for (const [X, Y] of [[A, B], [B, A]]) {
    const G = gridOf(Y, cell);
    for (const e of X.edges) {
      const p = vtx(X.part, e.a), q = vtx(X.part, e.b);
      if (boxGap({ min: p.map((v, a) => Math.min(v, q[a])), max: p.map((v, a) => Math.max(v, q[a])) }, Y) > LIMITS.touch) continue;   // (the edge's own box: both its ends may lie outside a thin wall it crosses)
      for (const t of G.near(p.map((v, a) => Math.min(v, q[a])), p.map((v, a) => Math.max(v, q[a])))) if (segTri(p, q, ...triPts(Y, t))) return true;
    }
  }
  return false;
}
// is point p inside closed piece B (a ray's crossings, odd)?
function inside(p, B) {
  if (B.open) return false;
  const q = [p[0] + 0.0013 + 0.31 * 50, p[1] + 0.27 * 50, p[2] + 0.11 * 50];   // (a slanted ray: off the axes the boxes line up on)
  let n = 0; for (const t of B.tris) if (segTri(p, q, ...triPts(B, t))) n++;
  return n % 2 === 1;
}
// the least distance between A and B's surfaces (corner to triangle, both ways), up to LIMITS.gap
function gapOf(A, B, cell) {
  let best = Infinity, where = null;
  for (const [X, Y] of [[A, B], [B, A]]) {
    const G = gridOf(Y, cell), r = LIMITS.gap[1];
    for (const t of X.tris) for (let k = 0; k < 3; k++) {
      const p = vtx(X.part, X.part.idx[t * 3 + k]); if (!inBox(p, Y, r)) continue;
      for (const u of G.near(p.map((v) => v - r), p.map((v) => v + r))) { const d = pointTri(p, ...triPts(Y, u)); if (d < best) { best = d; where = p; } }
    }
  }
  return { d: best, at: where };
}

// the pieces, largest first, and the findings
export function measure(parts) {
  const pieces = parts.flatMap(piecesOf);
  const lo = [0, 1, 2].map((a) => Math.min(...pieces.map((p) => p.min[a]))), hi = [0, 1, 2].map((a) => Math.max(...pieces.map((p) => p.max[a])));
  const span = hi.map((v, a) => v - lo[a]), longest = Math.max(...span), cell = Math.max(0.002, longest / 64);
  pieces.sort((a, b) => b.size[0] * b.size[1] * b.size[2] - a.size[0] * a.size[1] * a.size[2] || b.tris.length - a.tris.length);
  const per = new Map(); for (const p of pieces) { const k = per.get(p.part.mesh) || 0; p.id = `${p.part.mesh}#${k}`; per.set(p.part.mesh, k + 1); }
  const findings = [];
  // pairs near each other (a sweep along x)
  const order = [...pieces].sort((a, b) => a.min[0] - b.min[0]), pairs = [];
  for (let i = 0; i < order.length; i++) for (let j = i + 1; j < order.length && order[j].min[0] <= order[i].max[0] + LIMITS.gap[1]; j++) if (boxGap(order[i], order[j]) <= LIMITS.gap[1]) pairs.push([order[i], order[j]]);
  const major = (p) => Math.max(...p.size) >= 0.15 * longest, vol = (p) => p.size[0] * p.size[1] * p.size[2];
  const touching = new Map(pieces.map((p) => [p, new Set()])), apart = [];
  for (const [A, B] of pairs) {
    const hit = touches(A, B, cell);
    if (hit) { touching.get(A).add(B); touching.get(B).add(A); } else apart.push([A, B]);
    // shift / flush: both long along an axis, touching, their ends there a little off
    if (major(A) && major(B) && (hit || boxGap(A, B) <= LIMITS.touch)) for (let a = 0; a < 3; a++) {
      if (Math.min(A.size[a], B.size[a]) < 0.25 * span[a]) continue;
      const d0 = B.min[a] - A.min[a], d1 = B.max[a] - A.max[a], m0 = Math.abs(d0), m1 = Math.abs(d1), [S0, S1] = LIMITS.shift, [F0, F1, F2] = LIMITS.flush;
      const where = `${A.id} and ${B.id} along ${AXES[a]}: ${END[a][0]} ends ${mm(A.min[a])} and ${mm(B.min[a])}, ${END[a][1]} ends ${mm(A.max[a])} and ${mm(B.max[a])}`;
      if (m0 >= S0 && m0 <= S1 && m1 >= S0 && m1 <= S1 && Math.sign(d0) === Math.sign(d1))
        findings.push({ kind: 'shift', a: A.id, b: B.id, axis: AXES[a], d: (m0 + m1) / 2, text: `${where}: one slid ${mm((d0 + d1) / 2)} mm along the other` });
      else for (const [lined, off, end] of [[m0, m1, 1], [m1, m0, 0]]) if (lined < F0 && off >= F1 && off <= F2)
        findings.push({ kind: 'flush', a: A.id, b: B.id, axis: AXES[a], d: off, text: `${where}: ${END[a][1 - end]} ends lined up, ${END[a][end]} ends ${mm(off)} mm off` });
    }
    // through: the smaller one out through a thin wall of the bigger
    if (hit) {
      const [X, Y] = vol(A) <= vol(B) ? [A, B] : [B, A], w = vol(Y) >= 2 * vol(X) && throughWall(X, Y, cell);   // (equals crossing - a rocket's fins, a cross of planks - are built so)
      if (w) findings.push({ kind: 'through', a: X.id, b: Y.id, d: w.thick, at: w.at, text: `${X.id} passes through ${Y.id}'s wall (${mm(w.thick)} mm thick) at (${w.at.map(mm).join(', ')})` });
    }
  }
  // gap: a piece touching nothing, just off another
  for (const [A, B] of apart) {
    const lone = [A, B].filter((p) => !touching.get(p).size);
    if (!lone.length) continue;
    const g = gapOf(A, B, cell);
    if (g.d >= LIMITS.gap[0] && g.d <= LIMITS.gap[1] && !inside(vtx(A.part, A.part.idx[A.tris[0] * 3]), B) && !inside(vtx(B.part, B.part.idx[B.tris[0] * 3]), A))
      findings.push({ kind: 'gap', a: lone[0].id, b: (lone[0] === A ? B : A).id, d: g.d, at: g.at, text: `${lone[0].id} touches nothing: ${mm(g.d)} mm off ${(lone[0] === A ? B : A).id} near (${g.at.map(mm).join(', ')})` });
  }
  for (const p of pieces) { delete p.grid; }
  return { lo, hi, span, pieces, findings };
}

// an asset's meshes measured together (as the lab puts them together: props, weapons, the jeep wheel) or each alone
// (vehicles, structures, the legacy soldier: the lab lays those out in a row, so pieces of different meshes aren't
// compared)
export const together = (asset) => asset.kind === 'prop' || asset.kind === 'weapon' || asset.kind === 'show' || asset.id === 'veh:wheel';
export function measureMeshes(pk, names, level = 0, joined = true) {
  if (joined || names.length < 2) return measure(assemble(pk, names, level));
  const rs = names.map((n) => measure(assemble(pk, [n], level))).filter((r) => r.pieces.length);
  const lo = [0, 1, 2].map((a) => Math.min(...rs.map((r) => r.lo[a]))), hi = [0, 1, 2].map((a) => Math.max(...rs.map((r) => r.hi[a])));
  return { lo, hi, span: hi.map((v, a) => v - lo[a]), pieces: rs.flatMap((r) => r.pieces), findings: rs.flatMap((r) => r.findings) };
}
// a lab asset (checks.js's): its full meshes
export const measureAsset = (pk, asset, level = 0) => measureMeshes(pk, asset.meshes, level, together(asset));

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2), flag = (f) => { const i = args.indexOf(f); return i >= 0 ? args.splice(i, 2)[1] : null; };
  const level = Number(flag('--level') || 0), all = args.includes('--all'), json = args.includes('--json');
  const targets = args.filter((a) => !a.startsWith('--'));
  if (!targets.length) { console.log('usage: node tools/model-lab/measure.js <asset | mesh>... [--level 1|2] [--all] [--json]'); process.exit(0); }
  const pk = readModels(join(ROOT, 'public/models'));
  const { checkMeshes } = await import('./checks.js'), assets = checkMeshes(ROOT);
  const out = [];
  for (const t of targets) {
    const a = assets.find((x) => x.id === t), names = a ? a.meshes : pk.meshes[t] ? [t.replace(/_l[12]$/, '')] : null;
    if (!names) { console.error(`no asset or mesh ${t}`); process.exitCode = 1; continue; }
    const r = a ? measureAsset(pk, a, level) : measureMeshes(pk, names, level);
    if (a && !together(a) && names.length > 1) console.log(`(${t}: its meshes measured each alone, as the lab lays them out apart)`);
    out.push({ target: t, level, box: { min: r.lo, max: r.hi, size: r.span }, pieces: r.pieces.map((p) => ({ id: p.id, tris: p.tris.length, min: p.min, max: p.max, size: p.size, open: p.open })), findings: r.findings.map(({ text, ...f }) => ({ ...f, text })) });
    if (json) continue;
    console.log(`${t}${level ? ` (level ${level})` : ''}: ${names.length} mesh${names.length > 1 ? 'es' : ''}, ${r.pieces.length} pieces, ${r.pieces.reduce((s, p) => s + p.tris.length, 0)} triangles`);
    console.log(`  box ${r.span.map(mm).join(' x ')} mm (x ${mm(r.lo[0])}..${mm(r.hi[0])}, y ${mm(r.lo[1])}..${mm(r.hi[1])}, z ${mm(r.lo[2])}..${mm(r.hi[2])}; x right, y up, z back)`);
    const shown = all ? r.pieces : r.pieces.slice(0, 25);
    console.log(`  pieces${all ? '' : ' (largest 25; --all for every one)'}: min .. max per axis, mm`);
    for (const p of shown) console.log(`    ${p.id.padEnd(26)} ${String(p.tris.length).padStart(5)} tris   x ${mm(p.min[0])}..${mm(p.max[0])}   y ${mm(p.min[1])}..${mm(p.max[1])}   z ${mm(p.min[2])}..${mm(p.max[2])}${p.open ? `   open (${p.open})` : ''}`);
    console.log(r.findings.length ? `  findings:` : '  findings: none');
    for (const f of r.findings) console.log(`    ${f.kind.padEnd(8)} ${f.text}`);
  }
  if (json) console.log(JSON.stringify(out, null, 2));
}
