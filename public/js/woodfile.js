// The detailed wood's models as a file (tools/blender/wood-files.js writes it, woodfield.js opens it): 16 bytes a vertex, one kind of number
// after the other, so they come down as a small part of the 10 floats a vertex the foliage's meshes are made from. Place in 32767ths of
// the model's reach, normal, uv (in the level's own span of it: a bark's goes round), part, openness. No imports: both sides load it.
const PLANES = [[Int16Array, 3], [Uint16Array, 2], [Int8Array, 3], [Uint8Array, 2]];
function planes(buf, n) { let o = 0; return PLANES.map(([T, k]) => { const A = new T(buf, o, n * k); o += A.byteLength; return A; }); }
// M: name -> { height, levels: [{ offset, vertices }] } in the floats D
export function packFoliage(M, D) {
  const kinds = {}; let n = 0;
  for (const [name, K] of Object.entries(M)) {
    let reach = 0;
    const levels = K.levels.map((L) => {
      const lo = [Infinity, Infinity], hi = [-Infinity, -Infinity];
      for (let v = 0, o = L.offset; v < L.vertices; v++, o += 10) {
        for (let c = 0; c < 3; c++) reach = Math.max(reach, Math.abs(D[o + c]));
        for (let c = 0; c < 2; c++) { lo[c] = Math.min(lo[c], D[o + 6 + c]); hi[c] = Math.max(hi[c], D[o + 6 + c]); }
      }
      const at = n; n += L.vertices; return { at, vertices: L.vertices, uv: [lo[0], lo[1], hi[0] - lo[0] || 1, hi[1] - lo[1] || 1] };
    });
    kinds[name] = { height: K.height, reach, levels };
  }
  const [P, U, N, B] = planes(new ArrayBuffer(n * 16), n);
  for (const [name, K] of Object.entries(kinds)) K.levels.forEach((L, l) => {
    for (let v = 0, o = M[name].levels[l].offset; v < L.vertices; v++, o += 10) {
      const i = L.at + v;
      for (let c = 0; c < 3; c++) { P[i + c * n] = Math.round(D[o + c] / K.reach * 32767); N[i + c * n] = Math.round(D[o + 3 + c] * 127); }
      for (let c = 0; c < 2; c++) U[i + c * n] = Math.round((D[o + 6 + c] - L.uv[c]) / L.uv[2 + c] * 65535);
      B[i] = D[o + 8]; B[i + n] = Math.round(Math.min(1, Math.max(0, D[o + 9])) * 255);
    }
  });
  return { kinds, bytes: new Uint8Array(P.buffer) };
}
// -> name -> { near, low (10 floats a vertex), height }
export function openFoliage(kinds, buf) {
  const n = buf.byteLength / 16, [P, U, N, B] = planes(buf, n), out = {};
  const open = (K, L) => {
    const F = new Float32Array(L.vertices * 10);
    for (let v = 0, o = 0; v < L.vertices; v++, o += 10) {
      const i = L.at + v;
      for (let c = 0; c < 3; c++) { F[o + c] = P[i + c * n] / 32767 * K.reach; F[o + 3 + c] = N[i + c * n] / 127; }
      for (let c = 0; c < 2; c++) F[o + 6 + c] = L.uv[c] + U[i + c * n] / 65535 * L.uv[2 + c];
      F[o + 8] = B[i]; F[o + 9] = B[i + n] / 255;
    }
    return F;
  };
  for (const [name, K] of Object.entries(kinds)) out[name] = { near: open(K, K.levels[0]), low: open(K, K.levels[Math.min(1, K.levels.length - 1)]), height: K.height };
  return out;
}
