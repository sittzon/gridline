// Packed meshes: a mesh binary as it's sent. The files the tools build and read are plain arrays (assets/meshes.js); a
// packed one holds each vertex as the GPU gets it, split into byte planes (every mesh's x low bytes, then the high
// ones, ...), each byte or 16-bit word the difference from the vertex before, and the indices likewise - which is what
// a general compressor (the static host's brotli) does well on: about a third of the plain file's compressed size.
// It's made by the host from the plain file (server/static.js `derive`), never kept beside it, so it can't go stale.
//
//   'FKP1', u32 header length, header (JSON, padded to 4), raw section, vertex planes, index planes
//   header: { stride, words, skip, raw: bytes, nv, ni, w, m: [{ name, vc, ic, u32?, ...the game's own fields }], ... }
//     stride  bytes a vertex; words: byte offsets of its 16-bit little-endian words; skip: bytes always 0, not sent
//     w       bytes an index (2, or 3 where a mesh has over 65536 vertices)
// The raw section is bytes sent as they are (say, animation tracks), 4-aligned so it can be viewed as floats in place.
const MAGIC = 0x31504b46;   // 'FKP1'
const zig = (d) => (d << 1) ^ (d >> 31), zag = (z) => (z >>> 1) ^ -(z & 1);

// A static mesh's vertices on the GPU: [pos int16 x3, unused int16, normal int8 x3, ao int8] - 12 bytes a vertex against
// the file's 28 (f32 pos3 normal3 ao1) - the positions normalized over the mesh's own box, so a 1 m weapon keeps
// ~0.03 mm and a 300 m hull ~5 mm; the vertex shader scales them back: quant = [offset, scale].
// A mesh with a texture sheet (nine floats a vertex, mesh.floats) has uint16 x2 after those, its place on it: 16 bytes.
export const STATIC_LAYOUT = { stride: 12, words: [0, 2, 4], skip: [6, 7] };
export const SHEET_LAYOUT = { stride: 16, words: [0, 2, 4, 12, 14], skip: [6, 7] };
export function quantizeMesh(mesh) {
  const S = mesh.floats || 7, T = S === 9 ? 16 : 12, v = mesh.verts, n = v.length / S, buf = new ArrayBuffer(n * T), I = new Int16Array(buf), B = new Int8Array(buf), U = new Uint16Array(buf);
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) { const x = v[i * S + k]; if (x < lo[k]) lo[k] = x; if (x > hi[k]) hi[k] = x; }
  if (!n) return null;
  const o = new Float32Array(3), sc = new Float32Array(3);
  for (let k = 0; k < 3; k++) { o[k] = (lo[k] + hi[k]) / 2; sc[k] = Math.max((hi[k] - lo[k]) / 2, 1e-6); }
  const sn = (x) => Math.max(-127, Math.min(127, Math.round(x * 127)));
  for (let i = 0; i < n; i++) {
    const a = i * S;
    for (let k = 0; k < 3; k++) I[i * T / 2 + k] = Math.max(-32767, Math.min(32767, Math.round((v[a + k] - o[k]) / sc[k] * 32767)));
    // a normal's largest component to 127 first, so the bytes keep its direction (the shader normalizes it again)
    const nx = v[a + 3], ny = v[a + 4], nz = v[a + 5], m = Math.max(Math.abs(nx), Math.abs(ny), Math.abs(nz)) || 1;
    B[i * T + 8] = sn(nx / m); B[i * T + 9] = sn(ny / m); B[i * T + 10] = sn(nz / m);
    B[i * T + 11] = sn(Math.max(0, Math.min(1, v[a + 6])));
    if (T === 16) for (let k = 0; k < 2; k++) U[i * 8 + 6 + k] = Math.round(Math.max(0, Math.min(1, v[a + 7 + k])) * 65535);
  }
  return { data: buf, quant: [o, sc], stride: T };
}

// the planes of a layout, in the order they're written: [byte offset, 16-bit?]
const planesOf = ({ stride, words, skip }) => {
  const out = [];
  for (let k = 0; k < stride; k++) { if (skip.includes(k)) continue; if (words.includes(k)) { out.push([k, true]); k++; } else out.push([k, false]); }
  return out;
};

// meshes: [{ name, verts: Uint8Array (stride bytes a vertex), idx: Uint16Array | Uint32Array, ...fields kept in the header }]
export function encodePack(meshes, { stride, words = [], skip = [] }, { raw = new Uint8Array(0), ...more } = {}) {
  const planes = planesOf({ stride, words, skip });
  const m = meshes.map(({ name, verts, idx, ...f }) => ({ name, vc: verts.byteLength / stride, ic: idx.length, ...(idx instanceof Uint32Array ? { u32: 1 } : {}), ...f }));
  const nv = m.reduce((a, e) => a + e.vc, 0), ni = m.reduce((a, e) => a + e.ic, 0), w = m.some((e) => e.vc > 65536) ? 3 : 2;
  const rawLen = (raw.byteLength + 3) & ~3;
  let head = new TextEncoder().encode(JSON.stringify({ ...more, stride, words, skip, raw: rawLen, nv, ni, w, m }));
  if (head.length & 3) { const h = new Uint8Array((head.length + 3) & ~3).fill(32); h.set(head); head = h; }
  const out = new Uint8Array(8 + head.length + rawLen + nv * planes.reduce((a, p) => a + (p[1] ? 2 : 1), 0) + ni * w), dv = new DataView(out.buffer);
  dv.setUint32(0, MAGIC, true); dv.setUint32(4, head.length, true);
  out.set(head, 8); out.set(new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength), 8 + head.length);
  let at = 8 + head.length + rawLen;
  for (const [k, word] of planes) {
    let o = at;
    for (const { verts: V } of meshes) {
      const n = V.byteLength / stride;
      let p = 0;
      for (let i = 0, s = k; i < n; i++, s += stride, o++) {
        if (word) { const q = V[s] | (V[s + 1] << 8), z = zig(((q - p) << 16) >> 16); out[o] = z; out[o + nv] = z >> 8; p = q; }
        else { out[o] = V[s] - p; p = V[s]; }
      }
    }
    at += word ? nv * 2 : nv;
  }
  let o = at;
  for (const { idx } of meshes) {
    let p = 0;
    for (let i = 0; i < idx.length; i++, o++) { const d = idx[i] - p, z = zig(w === 2 ? (d << 16) >> 16 : d); for (let b = 0; b < w; b++) out[o + b * ni] = z >>> (8 * b); p = idx[i]; }
  }
  return out;
}

// -> { head, raw: Uint8Array (a view), meshes: { name: { ...its header fields, verts(), idx() } } }: each mesh is decoded
// when it's asked for (verts() a Uint8Array of its own, idx() a Uint16Array or Uint32Array), so installing hundreds can
// be spread over frames
export function openPack(buffer) {
  const U = new Uint8Array(buffer), dv = new DataView(buffer);
  if (buffer.byteLength < 8 || dv.getUint32(0, true) !== MAGIC) throw new Error('not a mesh pack');
  const hl = dv.getUint32(4, true), head = JSON.parse(new TextDecoder().decode(U.subarray(8, 8 + hl)));
  const { stride, nv, ni, w } = head, planes = planesOf(head), vAt = 8 + hl + head.raw, iAt = vAt + nv * planes.reduce((a, p) => a + (p[1] ? 2 : 1), 0);
  if (iAt + ni * w !== buffer.byteLength) throw new Error('a mesh pack cut short');
  const meshes = {};
  let v0 = 0, i0 = 0;
  for (const e of head.m) {
    const vs = v0, is = i0; v0 += e.vc; i0 += e.ic;
    meshes[e.name] = {
      ...e,
      verts() {
        const out = new Uint8Array(e.vc * stride), n = e.vc;
        let at = vAt + vs;
        for (const [k, word] of planes) {
          let p = 0;
          if (word) for (let i = 0, s = k; i < n; i++, s += stride) { p += zag(U[at + i] | (U[at + nv + i] << 8)); out[s] = p; out[s + 1] = p >> 8; }
          else for (let i = 0, s = k; i < n; i++, s += stride) { p += U[at + i]; out[s] = p; }
          at += word ? nv * 2 : nv;
        }
        return out;
      },
      idx() {
        const out = e.u32 ? new Uint32Array(e.ic) : new Uint16Array(e.ic), a = iAt + is, b = a + ni, c = b + ni;
        let p = 0;
        for (let i = 0; i < e.ic; i++) { p += zag(U[a + i] | (U[b + i] << 8) | (w > 2 ? U[c + i] << 16 : 0)); out[i] = p; }
        return out;
      },
    };
  }
  return { head, raw: U.subarray(8 + hl, vAt), meshes };
}
