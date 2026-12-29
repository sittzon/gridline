// GPU texture compression, done on the client (texcompress-worker.js, charmaps.js): the soldiers' maps arrive as WebP
// (small to download) and were uploaded as RGBA8 - 16 MB a 2048 map before its mips, 12 of them. Encoded here into a block
// format the GPU samples directly, they take a byte a texel: a quarter of the memory and of the bandwidth the skin
// shader reads. Two formats, so every WebGL2 device has one:
//   BC7 (EXT_texture_compression_bptc: desktops, Macs) - mode 6 alone: one RGBA line per 4x4 block, 7-bit endpoints
//     with a shared bit, sixteen weights;
//   ETC2 RGBA8 + EAC alpha (WEBGL_compressed_texture_etc: phones, tablets, Macs) - the colour in ETC1's
//     individual / differential modes (always valid ETC2), the alpha its own EAC block.
// The alpha is data (the albedo's: 27% of it is 0 over colour still read), so nothing here premultiplies, and the
// mips are plain 2x2 boxes of the stored values, as before.
// Not a best-quality encoder: a fast one (a soldier's six maps at 2048 in a few seconds of a worker).

// raise it when what the encoder below gives changes: the blocks a browser kept from before (texcompress-worker.js) are
// then made again
export const ENCODER = 1;

// the mip chain of an RGBA8 image (w, h powers of two or not: each level halves, rounding down, to 1x1)
export function mipChain(data, w, h) {
  const out = [{ data, w, h }];
  while (w > 1 || h > 1) {
    const nw = Math.max(1, w >> 1), nh = Math.max(1, h >> 1), src = out[out.length - 1].data, d = new Uint8Array(nw * nh * 4);
    for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) {
      const x0 = Math.min(w - 1, x * 2), x1 = Math.min(w - 1, x * 2 + 1), y0 = Math.min(h - 1, y * 2), y1 = Math.min(h - 1, y * 2 + 1);
      for (let c = 0; c < 4; c++) d[(y * nw + x) * 4 + c] = (src[(y0 * w + x0) * 4 + c] + src[(y0 * w + x1) * 4 + c] + src[(y1 * w + x0) * 4 + c] + src[(y1 * w + x1) * 4 + c] + 2) >> 2;
    }
    out.push({ data: d, w: nw, h: nh }); w = nw; h = nh;
  }
  return out;
}

const clamp8 = (v) => (v < 0 ? 0 : v > 255 ? 255 : v);
// a 4x4 block's 64 values (RGBA, row by row), the edge repeated past the image
function readBlock(src, w, h, bx, by, out) {
  if (bx * 4 + 4 <= w && by * 4 + 4 <= h) {   // (whole: no edge to look out for)
    for (let y = 0, o = 0, s = (by * 4 * w + bx * 4) * 4; y < 4; y++, s += (w - 4) * 4) for (let k = 0; k < 16; k++) out[o++] = src[s++];
    return;
  }
  for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
    const sx = Math.min(w - 1, bx * 4 + x), sy = Math.min(h - 1, by * 4 + y), s = (sy * w + sx) * 4, o = (y * 4 + x) * 4;
    out[o] = src[s]; out[o + 1] = src[s + 1]; out[o + 2] = src[s + 2]; out[o + 3] = src[s + 3];
  }
}

// ---------------- BC7, mode 6 ----------------
const W4 = [0, 4, 9, 13, 17, 21, 26, 30, 34, 38, 43, 47, 51, 55, 60, 64];
// (a 2048 map is 350,000 blocks: everything below works in these few arrays, made once, its loops over the four channels written out - an
// array made a block here and there had been two thirds of the time)
const E0 = new Float64Array(4), E1 = new Float64Array(4), Q0 = new Int32Array(5), Q1 = new Int32Array(5), PAL = new Int32Array(64), IDX = new Uint8Array(16);
// the endpoints, 7 bits a channel and a shared low bit (Q[4]): the nearer of the two choices of that bit
const near7 = (v) => { const r = Math.round(v / 2); return r < 0 ? 0 : r > 127 ? 127 : r; };
function quant7(e, Q) {
  let best = Infinity;
  for (let p = 0; p < 2; p++) {
    const a = near7(e[0] - p), b = near7(e[1] - p), c = near7(e[2] - p), d = near7(e[3] - p);
    const da = ((a << 1) | p) - e[0], db = ((b << 1) | p) - e[1], dc = ((c << 1) | p) - e[2], dd = ((d << 1) | p) - e[3], err = da * da + db * db + dc * dc + dd * dd;
    if (err < best) { best = err; Q[0] = a; Q[1] = b; Q[2] = c; Q[3] = d; Q[4] = p; }
  }
}
function bc7Block(px, out, o) {
  // the line: mean and main axis (a few rounds of power iteration on the covariance)
  let m0 = 0, m1 = 0, m2 = 0, m3 = 0;
  for (let i = 0; i < 64; i += 4) { m0 += px[i]; m1 += px[i + 1]; m2 += px[i + 2]; m3 += px[i + 3]; }
  m0 /= 16; m1 /= 16; m2 /= 16; m3 /= 16;
  let c00 = 0, c01 = 0, c02 = 0, c03 = 0, c11 = 0, c12 = 0, c13 = 0, c22 = 0, c23 = 0, c33 = 0;
  for (let i = 0; i < 64; i += 4) {
    const a = px[i] - m0, b = px[i + 1] - m1, c = px[i + 2] - m2, d = px[i + 3] - m3;
    c00 += a * a; c01 += a * b; c02 += a * c; c03 += a * d; c11 += b * b; c12 += b * c; c13 += b * d; c22 += c * c; c23 += c * d; c33 += d * d;
  }
  let a0 = 1, a1 = 1, a2 = 1, a3 = 1;
  for (let it = 0; it < 6; it++) {
    const n0 = c00 * a0 + c01 * a1 + c02 * a2 + c03 * a3, n1 = c01 * a0 + c11 * a1 + c12 * a2 + c13 * a3, n2 = c02 * a0 + c12 * a1 + c22 * a2 + c23 * a3, n3 = c03 * a0 + c13 * a1 + c23 * a2 + c33 * a3;
    const l = Math.sqrt(n0 * n0 + n1 * n1 + n2 * n2 + n3 * n3);
    if (l < 1e-9) break;
    a0 = n0 / l; a1 = n1 / l; a2 = n2 / l; a3 = n3 / l;
  }
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < 64; i += 4) { const t = (px[i] - m0) * a0 + (px[i + 1] - m1) * a1 + (px[i + 2] - m2) * a2 + (px[i + 3] - m3) * a3; if (t < lo) lo = t; if (t > hi) hi = t; }
  if (!(hi > lo)) { lo = 0; hi = 0; }
  E0[0] = m0 + a0 * lo; E0[1] = m1 + a1 * lo; E0[2] = m2 + a2 * lo; E0[3] = m3 + a3 * lo;
  E1[0] = m0 + a0 * hi; E1[1] = m1 + a1 * hi; E1[2] = m2 + a2 * hi; E1[3] = m3 + a3 * hi;
  for (let pass = 0; pass < 2; pass++) {
    quant7(E0, Q0); quant7(E1, Q1);
    for (let c = 0; c < 4; c++) { const r0 = (Q0[c] << 1) | Q0[4], r1 = (Q1[c] << 1) | Q1[4]; for (let k = 0; k < 16; k++) PAL[k * 4 + c] = ((64 - W4[k]) * r0 + W4[k] * r1 + 32) >> 6; }
    // each texel's nearest of the sixteen
    for (let i = 0; i < 16; i++) {
      const p0 = px[i * 4], p1 = px[i * 4 + 1], p2 = px[i * 4 + 2], p3 = px[i * 4 + 3];
      let bi = 0, be = 1e9;
      for (let k = 0; k < 16; k++) { const a = PAL[k * 4] - p0, b = PAL[k * 4 + 1] - p1, c = PAL[k * 4 + 2] - p2, d = PAL[k * 4 + 3] - p3, e = a * a + b * b + c * c + d * d; if (e < be) { be = e; bi = k; } }
      IDX[i] = bi;
    }
    if (pass) break;
    // the endpoints again, least squares on those weights
    let aa = 0, ab = 0, bb = 0, x0 = 0, x1 = 0, x2 = 0, x3 = 0, y0 = 0, y1 = 0, y2 = 0, y3 = 0;
    for (let i = 0; i < 16; i++) {
      const t = W4[IDX[i]] / 64, s = 1 - t, p0 = px[i * 4], p1 = px[i * 4 + 1], p2 = px[i * 4 + 2], p3 = px[i * 4 + 3];
      aa += s * s; ab += s * t; bb += t * t; x0 += s * p0; x1 += s * p1; x2 += s * p2; x3 += s * p3; y0 += t * p0; y1 += t * p1; y2 += t * p2; y3 += t * p3;
    }
    const det = aa * bb - ab * ab;
    if (Math.abs(det) < 1e-6) break;
    E0[0] = clamp8((bb * x0 - ab * y0) / det); E0[1] = clamp8((bb * x1 - ab * y1) / det); E0[2] = clamp8((bb * x2 - ab * y2) / det); E0[3] = clamp8((bb * x3 - ab * y3) / det);
    E1[0] = clamp8((aa * y0 - ab * x0) / det); E1[1] = clamp8((aa * y1 - ab * x1) / det); E1[2] = clamp8((aa * y2 - ab * x2) / det); E1[3] = clamp8((aa * y3 - ab * x3) / det);
  }
  // the first texel's weight is stored in 3 bits: its top bit must be 0 (swap the ends if not)
  let A = Q0, B = Q1;
  if (IDX[0] & 8) { A = Q1; B = Q0; for (let i = 0; i < 16; i++) IDX[i] = 15 - IDX[i]; }
  // 128 bits, LSB first: mode 6 (0000001), R0 R1 G0 G1 B0 B1 A0 A1 (7 each), P0, P1, indices (3 bits, then 4 each)
  const w0 = 64 | (A[0] << 7) | (B[0] << 14) | (A[1] << 21) | (B[1] << 28), w1 = (B[1] >> 4) | (A[2] << 3) | (B[2] << 10) | (A[3] << 17) | (B[3] << 24) | (A[4] << 31);
  out[o] = w0; out[o + 1] = w0 >> 8; out[o + 2] = w0 >> 16; out[o + 3] = w0 >> 24; out[o + 4] = w1; out[o + 5] = w1 >> 8; out[o + 6] = w1 >> 16; out[o + 7] = w1 >> 24;
  out[o + 8] = B[4] | (IDX[0] << 1) | (IDX[1] << 4);
  for (let i = 1; i < 8; i++) out[o + 8 + i] = IDX[i * 2] | (IDX[i * 2 + 1] << 4);
}

// ---------------- ETC2 RGBA8: EAC alpha + ETC1-mode colour ----------------
const EAC = [[-3, -6, -9, -15, 2, 5, 8, 14], [-3, -7, -10, -13, 2, 6, 9, 12], [-2, -5, -8, -13, 1, 4, 7, 12], [-2, -4, -6, -13, 1, 3, 5, 12],
  [-3, -6, -8, -12, 2, 5, 7, 11], [-3, -7, -9, -11, 2, 6, 8, 10], [-4, -7, -8, -11, 3, 6, 7, 10], [-3, -5, -8, -11, 2, 4, 7, 10],
  [-2, -6, -8, -10, 1, 5, 7, 9], [-2, -5, -8, -10, 1, 4, 7, 9], [-2, -4, -8, -10, 1, 3, 7, 9], [-2, -5, -7, -10, 1, 4, 6, 9],
  [-3, -4, -7, -10, 2, 3, 6, 9], [-1, -2, -3, -10, 0, 1, 2, 9], [-4, -6, -8, -9, 3, 5, 7, 8], [-3, -5, -7, -9, 2, 4, 6, 8]];
const ETC = [[2, 8], [5, 17], [9, 29], [13, 42], [18, 60], [24, 80], [33, 106], [47, 183]];

// writes the 64-bit big-endian value hi:lo (two 32-bit halves) at out[o..o+7]
function put64(out, o, hi, lo) {
  out[o] = hi >>> 24; out[o + 1] = (hi >>> 16) & 255; out[o + 2] = (hi >>> 8) & 255; out[o + 3] = hi & 255;
  out[o + 4] = lo >>> 24; out[o + 5] = (lo >>> 16) & 255; out[o + 6] = (lo >>> 8) & 255; out[o + 7] = lo & 255;
}
function eacBlock(px, out, o) {
  let mn = 255, mx = 0;
  for (let i = 0; i < 16; i++) { const a = px[i * 4 + 3]; if (a < mn) mn = a; if (a > mx) mx = a; }
  // [base 8][mult 4][table 4][16 x 3-bit indices, texel (x, y) at x * 4 + y]: 64 bits
  let best = Infinity, bBase = mn, bMul = 0, bTab = 0, bIdx = null;
  if (mx === mn) { bBase = mn; bMul = 0; bTab = 0; bIdx = new Uint8Array(16); }   // (flat: a multiplier of 0 is the base alone)
  else {
    const idx = new Uint8Array(16);
    for (let t = 0; t < 16; t++) {
      const T = EAC[t], span = T[7] - T[3];
      const m0 = Math.max(1, Math.min(15, Math.round((mx - mn) / span)));
      for (let mul = Math.max(1, m0 - 1); mul <= Math.min(15, m0 + 1); mul++) {
        const base = clamp8(Math.round((mx + mn) / 2 - ((T[7] + T[3]) / 2) * mul));
        let err = 0;
        for (let i = 0; i < 16 && err < best; i++) {
          const a = px[i * 4 + 3];
          let be = Infinity, bk = 0;
          for (let k = 0; k < 8; k++) { const e = Math.abs(clamp8(base + T[k] * mul) - a); if (e < be) { be = e; bk = k; } }
          err += be * be; idx[i] = bk;
        }
        if (err < best) { best = err; bBase = base; bMul = mul; bTab = t; bIdx = idx.slice(); }
      }
    }
  }
  // the 48 index bits, texel (x, y) at x * 4 + y, the first the most significant
  let hiBits = (bBase << 24) | (bMul << 20) | (bTab << 16), loBits = 0;
  for (let x = 0; x < 4; x++) for (let y = 0; y < 4; y++) {
    const n = x * 4 + y, v = bIdx[y * 4 + x], pos = 47 - n * 3;   // (its top bit's position in the 48)
    for (let b = 0; b < 3; b++) {
      const bitPos = pos - b, val = (v >> (2 - b)) & 1;
      if (!val) continue;
      if (bitPos >= 32) hiBits |= 1 << (bitPos - 32); else loBits |= 1 << bitPos;
    }
  }
  put64(out, o, hiBits >>> 0, loBits >>> 0);
}
// a half-block's best table and indices, round a base colour (expanded to 8 bits)
function etcHalf(px, texels, base, res) {
  let best = Infinity;
  for (let t = 0; t < 8; t++) {
    const [a, b] = ETC[t], mods = [a, b, -a, -b];
    let err = 0;
    const ids = res.tmp;
    for (let j = 0; j < 8 && err < best; j++) {
      const i = texels[j];
      let be = Infinity, bk = 0;
      for (let k = 0; k < 4; k++) {
        const d = mods[k];
        const e = (clamp8(base[0] + d) - px[i * 4]) ** 2 + (clamp8(base[1] + d) - px[i * 4 + 1]) ** 2 + (clamp8(base[2] + d) - px[i * 4 + 2]) ** 2;
        if (e < be) { be = e; bk = k; }
      }
      err += be; ids[j] = bk;
    }
    if (err < best) { best = err; res.table = t; res.ids = ids.slice(0, 8); }
  }
  res.err = best;
  return res;
}
const HALVES = [   // [flip][half] -> texels (row by row index y * 4 + x)
  [[0, 1, 4, 5, 8, 9, 12, 13], [2, 3, 6, 7, 10, 11, 14, 15]],   // flip 0: left, right (2x4)
  [[0, 1, 2, 3, 4, 5, 6, 7], [8, 9, 10, 11, 12, 13, 14, 15]],   // flip 1: top, bottom (4x2)
];
function etcBlock(px, out, o) {
  let best = null;
  for (let flip = 0; flip < 2; flip++) {
    const avg = HALVES[flip].map((T) => { const s = [0, 0, 0]; for (const i of T) for (let c = 0; c < 3; c++) s[c] += px[i * 4 + c]; return s.map((v) => v / 8); });
    // differential when the halves' 5-bit colours are within [-4, 3] of each other, else individual (4 bits each)
    const c5 = avg.map((a) => a.map((v) => Math.max(0, Math.min(31, Math.round(v * 31 / 255)))));
    const dd = [0, 1, 2].map((c) => c5[1][c] - c5[0][c]);
    const diff = dd.every((d) => d >= -4 && d <= 3);
    let bases, enc;
    if (diff) { bases = c5.map((c) => c.map((v) => (v << 3) | (v >> 2))); enc = { diff, c5, dd }; }
    else { const c4 = avg.map((a) => a.map((v) => Math.max(0, Math.min(15, Math.round(v * 15 / 255))))); bases = c4.map((c) => c.map((v) => (v << 4) | v)); enc = { diff, c4 }; }
    const h = [0, 1].map((k) => etcHalf(px, HALVES[flip][k], bases[k], { tmp: new Uint8Array(8) }));
    const err = h[0].err + h[1].err;
    if (!best || err < best.err) best = { err, flip, enc, h };
  }
  const { flip, enc, h } = best;
  let hi;
  if (enc.diff) {
    const [c, d] = [enc.c5[0], enc.dd.map((v) => v & 7)];
    hi = (c[0] << 27) | (d[0] << 24) | (c[1] << 19) | (d[1] << 16) | (c[2] << 11) | (d[2] << 8);
  } else {
    const [a, b] = enc.c4;
    hi = (a[0] << 28) | (b[0] << 24) | (a[1] << 20) | (b[1] << 16) | (a[2] << 12) | (b[2] << 8);
  }
  hi |= (h[0].table << 5) | (h[1].table << 2) | ((enc.diff ? 1 : 0) << 1) | flip;
  // indices: modifier k (0 +a, 1 +b, 2 -a, 3 -b) as (msb, lsb) = 00, 01, 10, 11; texel (x, y) at bit x * 4 + y
  let msb = 0, lsb = 0;
  for (let k = 0; k < 2; k++) HALVES[flip][k].forEach((i, j) => {
    const x = i & 3, y = i >> 2, n = x * 4 + y, v = h[k].ids[j];
    if (v & 2) msb |= 1 << n;
    if (v & 1) lsb |= 1 << n;
  });
  put64(out, o, hi >>> 0, ((msb << 16) | lsb) >>> 0);
}

// one level into blocks of the format ('bc7' | 'etc2'): 16 bytes a 4x4 block either way
export function encodeLevel(fmt, data, w, h) {
  const bw = Math.ceil(w / 4), bh = Math.ceil(h / 4), out = new Uint8Array(bw * bh * 16), px = new Uint8Array(64);
  for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
    readBlock(data, w, h, bx, by, px);
    const o = (by * bw + bx) * 16;
    if (fmt === 'bc7') bc7Block(px, out, o);
    else { eacBlock(px, out, o); etcBlock(px, out, o + 8); }
  }
  return out;
}

// ---- the build's compressed maps (tools/blender/etc2-maps.js) ----
// The soldiers' half-size maps for phones and tablets, encoded at build time (here, as above: on a phone the encoding
// held a core for a minute at every load) and loaded as they are (characters.js loadCharacters' etc2): <map>_1k.etc2,
// gzipped, holding 'GLT2', a version, the width, height and level count, the SHA-256 of the WebP it was made from
// (test/etc2-maps.test.js: none stale), then each level's width, height, byte length and ETC2 + EAC blocks, the mips
// as mipChain makes them. Unpacked with the browser's own DecompressionStream.
const ETC2_MAGIC = 0x32544c47;   // 'GLT2'
export function writeEtc2File(w, h, levels, src) {
  const size = 52 + levels.reduce((a, l) => a + 12 + l.data.byteLength, 0), out = new Uint8Array(size), dv = new DataView(out.buffer);
  dv.setUint32(0, ETC2_MAGIC, true); dv.setUint32(4, 1, true); dv.setUint32(8, w, true); dv.setUint32(12, h, true); dv.setUint32(16, levels.length, true);
  out.set(src.subarray(0, 32), 20);
  let o = 52;
  for (const l of levels) { dv.setUint32(o, l.w, true); dv.setUint32(o + 4, l.h, true); dv.setUint32(o + 8, l.data.byteLength, true); out.set(l.data, o + 12); o += 12 + l.data.byteLength; }
  return out;
}
export function readEtc2File(buf) {
  const dv = new DataView(buf instanceof ArrayBuffer ? buf : buf.buffer, buf.byteOffset || 0, buf.byteLength);
  if (dv.getUint32(0, true) !== ETC2_MAGIC || dv.getUint32(4, true) !== 1) throw new Error('not a GLT2 v1 file');
  const width = dv.getUint32(8, true), height = dv.getUint32(12, true), n = dv.getUint32(16, true), levels = [];
  const bytes = new Uint8Array(dv.buffer, dv.byteOffset, dv.byteLength);
  let o = 52;
  for (let i = 0; i < n; i++) { const w = dv.getUint32(o, true), h = dv.getUint32(o + 4, true), len = dv.getUint32(o + 8, true); levels.push({ w, h, data: bytes.subarray(o + 12, o + 12 + len) }); o += 12 + len; }
  return { width, height, levels, src: [...bytes.subarray(20, 52)].map((b) => b.toString(16).padStart(2, '0')).join('') };
}
export async function fetchEtc2(url) {
  if (typeof DecompressionStream !== 'function') throw new Error('no DecompressionStream');
  const r = await fetch(url);
  if (!r.ok) throw new Error(url + ' ' + r.status);
  return readEtc2File(await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
}
