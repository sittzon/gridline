// The soldiers as they're sent (server/packs.js makes them from public/models/characters.*, public/js/characters.js reads
// them): characters-core.pk has all but the full-detail level - the middle and far ones, the clips and, taken from the
// full level here, the bones the first-person arms move and the eyes' centres (and the stand-in arms themselves, for a
// class with no arms of its own: the others' are cut from the middle level, ~0.9 MB less); characters-full.pk has the
// full level alone, fetched after it on a desktop and only if one is wanted on a phone; <class>_fp.pk the first-person
// arms' own mesh. A vertex is the file's (32 bytes: pos f32 x3, normal i8 x4, tangent i8 x4, uv u16 x2, joints u8 x4,
// weights u8 x4) with its position in 16 bits over the mesh's box: within 0.02 mm on a soldier. Everything else is exact.
import { encodePack } from '../fieldkit/assets/meshpack.js';

export const SKIN_LAYOUT = { stride: 26, words: [0, 2, 4, 14, 16], skip: [] };
const V = 32;

// a mesh's 32-byte vertices with positions quantized -> { verts (26 bytes each), o, s }
export function quantSkin(verts) {
  const n = verts.byteLength / V, D = new DataView(verts.buffer, verts.byteOffset, verts.byteLength), out = new Uint8Array(n * 26), W = new DataView(out.buffer);
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) { const x = D.getFloat32(i * V + k * 4, true); if (x < lo[k]) lo[k] = x; if (x > hi[k]) hi[k] = x; }
  const s = lo.map((a, k) => (hi[k] - a) / 65535 || 0);
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 3; k++) W.setUint16(i * 26 + k * 2, s[k] ? Math.round((D.getFloat32(i * V + k * 4, true) - lo[k]) / s[k]) : 0, true);
    out.set(verts.subarray(i * V + 12, i * V + 32), i * 26 + 6);
  }
  return { verts: out, o: lo, s };
}
// and back to the 32 bytes the renderer uploads
export function skinVerts({ verts, o, s }) {
  const q = verts(), n = q.byteLength / 26, out = new Uint8Array(n * V), F = new Float32Array(out.buffer), Q = new DataView(q.buffer);
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 3; k++) F[i * 8 + k] = o[k] + Q.getUint16(i * 26 + k * 2, true) * s[k];
    for (let k = 0; k < 20; k++) out[i * V + 12 + k] = q[i * 26 + 6 + k];
  }
  return out;
}

// the full level's triangles that hang off the arm bones (sleeves, gloves or hands, cuffs; whole arms: no open sleeve
// ends in view) -> their indices, and which bones their vertices are weighted to at all
export function armCut(bones, verts, idx) {
  const armBone = bones.map((b) => /^(upperarm|lowerarm|hand|index|middle|ring|pinky|thumb)_/.test(b.name)), keep = [], used = new Set();
  const dominant = (i) => { const o = i * V; let best = 0; for (let k = 1; k < 4; k++) if (verts[o + 28 + k] > verts[o + 28 + best]) best = k; return verts[o + 24 + best]; };
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t], b = idx[t + 1], d = idx[t + 2];
    if (armBone[dominant(a)] && armBone[dominant(b)] && armBone[dominant(d)]) keep.push(a, b, d);
  }
  for (const v of keep) for (let k = 0; k < 4; k++) if (verts[v * V + 28 + k] > 0) used.add(verts[v * V + 24 + k]);
  return { keep, used: [...used].sort((a, b) => a - b) };
}
// those triangles as a mesh of their own
export function apartMesh(verts, keep) {
  const ids = [...new Set(keep)], at = new Map(ids.map((v, j) => [v, j])), out = new Uint8Array(ids.length * V);
  ids.forEach((v, j) => out.set(verts.subarray(v * V, v * V + V), j * V));
  const u32 = ids.length > 65535;
  return { verts: out, idx: (u32 ? Uint32Array : Uint16Array).from(keep, (v) => at.get(v)), count: keep.length, u32 };
}
// the eyeballs' centres in the rest pose (a sphere fitted to each eye's vertices, material 5: their mean sits well
// forward, the hidden back of the ball having been culled): the skin shader places the face's shading and paint round
// them (SKIN_FS uEyeL / uEyeR)
export function eyeCentres(verts) {
  const pts = [[], []], dv = new DataView(verts.buffer, verts.byteOffset, verts.byteLength);
  for (let i = 0, n = verts.byteLength / V; i < n; i++) {
    if (dv.getInt8(i * V + 15) !== 5) continue;
    const x = dv.getFloat32(i * V, true);
    pts[x > 0 ? 0 : 1].push([x, dv.getFloat32(i * V + 4, true), dv.getFloat32(i * V + 8, true)]);
  }
  return pts.map((p) => (p.length >= 4 ? fitSphere(p) : [0, -9, 0]));
}
// least squares sphere through points: x^2 + y^2 + z^2 = 2ax + 2by + 2cz + d -> its centre [a, b, c]
function fitSphere(pts) {
  const A = [0, 1, 2, 3].map(() => [0, 0, 0, 0]), B = [0, 0, 0, 0];
  for (const [x, y, z] of pts) { const r = [2 * x, 2 * y, 2 * z, 1], t = x * x + y * y + z * z; for (let i = 0; i < 4; i++) { B[i] += r[i] * t; for (let k = 0; k < 4; k++) A[i][k] += r[i] * r[k]; } }
  for (let i = 0; i < 4; i++) {   // (Gaussian elimination, partial pivoting)
    let p = i; for (let k = i + 1; k < 4; k++) if (Math.abs(A[k][i]) > Math.abs(A[p][i])) p = k;
    [A[i], A[p]] = [A[p], A[i]]; [B[i], B[p]] = [B[p], B[i]];
    for (let k = i + 1; k < 4; k++) { const f = A[k][i] / A[i][i]; for (let m = i; m < 4; m++) A[k][m] -= f * A[i][m]; B[k] -= f * B[i]; }
  }
  const s = [0, 0, 0, 0];
  for (let i = 3; i >= 0; i--) { let v = B[i]; for (let k = i + 1; k < 4; k++) v -= A[i][k] * s[k]; s[i] = v / A[i][i]; }
  return [s[0], s[1], s[2]];
}

// ---- the packs, from the manifest (characters.json) and the files' bytes (Uint8Array, 4-aligned) ----
const levelOf = (bin, l) => {
  const at = bin.byteOffset;
  return { verts: bin.subarray(l.vo, l.vo + l.vc * V), idx: l.u32 ? new Uint32Array(bin.buffer, at + l.io, l.ic) : new Uint16Array(bin.buffer, at + l.io, l.ic) };
};
const packed = (name, { verts, idx }) => ({ name, idx, ...quantSkin(verts) });

export function packCore(manifest, bin, maps = null) {
  const meshes = [], cls = {}, parts = [], at = {}, nb = manifest.boneNames.length;
  let raw = 0;
  const keepRaw = (off, bytes) => { if (off in at) return; at[off] = raw; parts.push(bin.subarray(off, off + bytes)); raw += bytes; };   // (whole floats: 4-aligned)
  for (const c of Object.values(manifest.clips)) keepRaw(c.off, c.frames * nb * 28);
  for (const [name, c] of Object.entries(manifest.classes)) {
    for (const t of Object.values(c.clips || {})) keepRaw(t.off, t.frames * t.bones.length * 28);
    const L0 = levelOf(bin, c.lods[0]), { keep, used } = armCut(c.bones, L0.verts, L0.idx);
    cls[name] = { used, eyes: eyeCentres(L0.verts) };
    if (!c.fp) meshes.push(packed(`${name}:arms`, apartMesh(L0.verts, keep)));
    c.lods.forEach((l, k) => { if (k) meshes.push(packed(`${name}:${k}`, levelOf(bin, l))); });
  }
  const R = new Uint8Array(raw);
  let o = 0; for (const p of parts) { R.set(p, o); o += p.length; }
  return encodePack(meshes, SKIN_LAYOUT, { raw: R, at, classes: cls, ...(maps ? { maps } : {}) });
}
export const packFull = (manifest, bin) => encodePack(Object.entries(manifest.classes).map(([name, c]) => packed(`${name}:0`, levelOf(bin, c.lods[0]))), SKIN_LAYOUT);
export const packArms = (fp, bin) => encodePack([packed('fp', levelOf(bin, { vo: 0, vc: fp.vc, io: fp.io, ic: fp.ic, u32: fp.u32 }))], SKIN_LAYOUT);
