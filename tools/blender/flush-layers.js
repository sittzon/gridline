// Parts of a soldier pressed flat on another (a strap on a pouch, a patch on a plate bag, a vest on the shirt) can lie
// so close that the depth buffer can't tell them apart: they flicker, worst on the middle level, whose decimation
// pressed many of them flat (a magazine strap 0.03 mm off its pouch) and which is drawn 7-34 m off, where 24-bit depth
// with a 6 cm near plane separates only ~0.1-1.2 mm. Wherever two loose pieces of one level face each other within
// that, the smaller is inflated along its vertex normals: its outer face rises clear, its inner one sinks into the
// part under it, out of sight. Only positions change (characters.bin in place; sizes, offsets and the manifest stay).
//   node tools/blender/flush-layers.js public/models [--dry]
// build_characters.py runs it on what it writes.
import fs from 'node:fs';
import path from 'node:path';

// per level: how close counts as flush, and how far a piece is inflated (the full level is drawn within ~7 m)
const LEVELS = [{ gap: 0.0003, push: 0.0004 }, { gap: 0.0015, push: 0.0025 }, { gap: 0.0015, push: 0.0025 }];
// eyes (5) and hair cards (6) are never lifted: an eyeball grown would come out through its lids
const KEEP = new Set([5, 6]);

export function flushLayers(dir, { dry = false, log = console.log } = {}) {
  const json = JSON.parse(fs.readFileSync(path.join(dir, 'characters.json'))), file = path.join(dir, 'characters.bin');
  const bin = fs.readFileSync(file), ab = bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.length);
  const report = [];
  for (const [cls, c] of Object.entries(json.classes)) c.lods.forEach((l, li) => {
    const L = LEVELS[Math.min(li, LEVELS.length - 1)];
    const dv = new DataView(ab, l.vo, l.vc * 32), I = l.u32 ? new Uint32Array(ab, l.io, l.ic) : new Uint16Array(ab, l.io, l.ic);
    const lifted = new Set();
    let left = 0;
    for (let pass = 0; pass < 6; pass++) {   // (layers stacked three deep - a strap on a pouch on the vest - rise together: look again)
      const hits = findFlush(dv, I, l.vc, L.gap);
      left = hits.size;
      if (!left || pass === 5) break;
      for (const piece of hits) { inflate(dv, piece.verts, L.push); lifted.add(piece.id); }
    }
    report.push(`${cls} L${li}: ${lifted.size} pieces lifted${left ? `, ${left} still flush` : ''}`);
  });
  for (const r of report) log(r);
  if (!dry) fs.writeFileSync(file, Buffer.from(ab));
  return report;
}

const pos = (dv, i) => [dv.getFloat32(i * 32, true), dv.getFloat32(i * 32 + 4, true), dv.getFloat32(i * 32 + 8, true)];
// the pieces (vertices welded by position) whose faces lie flush on another piece's: the smaller of each pair
function findFlush(dv, I, vc, gap) {
  const key = new Map(), vid = new Int32Array(vc);
  for (let v = 0; v < vc; v++) { const k = pos(dv, v).map((x) => Math.round(x * 1e5)).join(); if (!key.has(k)) key.set(k, key.size); vid[v] = key.get(k); }
  const up = Int32Array.from({ length: key.size }, (_, i) => i), find = (x) => { while (up[x] !== x) x = up[x] = up[up[x]]; return x; };
  for (let t = 0; t < I.length; t += 3) { const a = find(vid[I[t]]); up[find(vid[I[t + 1]])] = a; up[find(vid[I[t + 2]])] = a; }
  const tris = [], area = new Map(), fixed = new Set();
  for (let t = 0; t < I.length; t += 3) {
    const P = [0, 1, 2].map((k) => pos(dv, I[t + k])), e1 = P[1].map((x, k) => x - P[0][k]), e2 = P[2].map((x, k) => x - P[0][k]);
    const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]], len = Math.hypot(...n);
    if (len < 1e-10) continue;
    const piece = find(vid[I[t]]);
    if (KEEP.has(dv.getInt8(I[t] * 32 + 15))) fixed.add(piece);
    area.set(piece, (area.get(piece) || 0) + len / 2);
    tris.push({ piece, P, n: n.map((x) => x / len), c: [0, 1, 2].map((k) => (P[0][k] + P[1][k] + P[2][k]) / 3) });
  }
  const cell = 0.02, G = new Map(), ck = (p) => p.map((x) => Math.floor(x / cell)).join();
  tris.forEach((t, i) => { for (const p of [...t.P, t.c]) { const k = ck(p); (G.get(k) || G.set(k, []).get(k)).push(i); } });
  const inTri = (p, P, n) => { for (let k = 0; k < 3; k++) { const a = P[k], b = P[(k + 1) % 3], e = b.map((x, j) => x - a[j]), q = p.map((x, j) => x - a[j]); if ((e[1] * q[2] - e[2] * q[1]) * n[0] + (e[2] * q[0] - e[0] * q[2]) * n[1] + (e[0] * q[1] - e[1] * q[0]) * n[2] < -1e-10) return false; } return true; };
  const inner = (t) => [t.c, ...t.P.map((p) => p.map((x, k) => x * 0.75 + t.c[k] * 0.25))];
  const small = new Set();
  tris.forEach((a, i) => {
    const seen = new Set();
    for (const p of [...a.P, a.c]) for (const j of G.get(ck(p)) || []) {
      if (j <= i || seen.has(j)) continue; seen.add(j);
      const b = tris[j]; if (a.piece === b.piece) continue;
      if (Math.abs(a.n[0] * b.n[0] + a.n[1] * b.n[1] + a.n[2] * b.n[2]) < 0.995) continue;   // (drawn two-sided: either facing)
      const d = Math.abs((a.c[0] - b.P[0][0]) * b.n[0] + (a.c[1] - b.P[0][1]) * b.n[1] + (a.c[2] - b.P[0][2]) * b.n[2]);
      if (d > gap) continue;
      if (!inner(a).some((q) => inTri(q, b.P, b.n)) && !inner(b).some((q) => inTri(q, a.P, a.n))) continue;
      const sa = area.get(a.piece) <= area.get(b.piece) ? a.piece : b.piece;
      if (!fixed.has(sa)) small.add(sa);   // (an eye or a card: left as it is)
    }
  });
  const out = new Set();
  for (const id of small) { const verts = []; for (let v = 0; v < vc; v++) if (find(vid[v]) === id) verts.push(v); out.add({ id, verts }); }
  return out;
}
// along each vertex's own normal (int8, bytes 12-14): a thin piece grows on both faces
function inflate(dv, verts, d) {
  for (const v of verts) {
    const o = v * 32, n = [dv.getInt8(o + 12), dv.getInt8(o + 13), dv.getInt8(o + 14)].map((x) => x / 127), l = Math.hypot(...n) || 1;
    for (let k = 0; k < 3; k++) dv.setFloat32(o + k * 4, dv.getFloat32(o + k * 4, true) + n[k] / l * d, true);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  flushLayers(args.find((a) => !a.startsWith('--')) || 'public/models', { dry: args.includes('--dry') });
}
