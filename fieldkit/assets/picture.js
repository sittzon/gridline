// Pictures whose alpha is data (a share of paint, an occlusion), decoded with every colour as it was authored.
// createImageBitmap(blob, { premultiplyAlpha: 'none' }) is how to ask for that, off the page's thread - and WebKit (Safari,
// every browser on an iPhone or iPad) multiplies the colour by its alpha all the same: where alpha is 0 the picture comes
// out black, for good. There:
//   on a page      straightPicture(blob): an <img>, whose own pixels WebGL uploads (decoded again as they go up)
//   in a worker    there's no <img>: straightTexels(gl, blob) takes a WebP apart (webpParts) - its colour and its alpha are
//                  streams of their own - and decodes each as an opaque picture, which nothing multiplies
const PLAIN = { premultiplyAlpha: 'none', colorSpaceConversion: 'none' };
export const isWebKit = (ua = globalThis.navigator?.userAgent || '') => /AppleWebKit\//.test(ua) && !/Chrom(e|ium)\//.test(ua);

// a picture to give texImage2D (UNPACK_PREMULTIPLY_ALPHA_WEBGL off, as it is by default): an ImageBitmap, or an <img>
export async function straightPicture(blob) {
  if (typeof createImageBitmap === 'function' && (!isWebKit() || typeof Image === 'undefined')) return createImageBitmap(blob, PLAIN);
  const img = new Image(), url = URL.createObjectURL(blob);
  img.src = url; img.close = () => URL.revokeObjectURL(url);   // (kept till it's uploaded; closed as a bitmap is)
  try { await img.decode(); } catch (e) { img.close(); throw e; }
  return img;
}

const tag = (b, i) => String.fromCharCode(b[i], b[i + 1], b[i + 2], b[i + 3]);
const u32 = (b, i) => (b[i] | b[i + 1] << 8 | b[i + 2] << 16 | b[i + 3] << 24) >>> 0;
function riff(name, ...parts) {   // a WebP of one chunk
  const n = parts.reduce((s, p) => s + p.length, 0), out = new Uint8Array(20 + n + (n & 1)), v = new DataView(out.buffer);
  for (const [at, s] of [[0, 'RIFF'], [8, 'WEBP'], [12, name]]) for (let i = 0; i < 4; i++) out[at + i] = s.charCodeAt(i);
  v.setUint32(4, out.length - 8, true); v.setUint32(16, n, true);
  let at = 20; for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
// a lossy WebP with alpha: { w, h, colour: its colour alone, a WebP; alpha: its alpha as a WebP to read the green of,
// or raw: the bytes themselves; filter: how those are predicted (unfilter) }; null for any other file (an opaque one, a
// lossless one: its alpha isn't apart)
export function webpParts(b) {
  if (b.length < 30 || tag(b, 0) !== 'RIFF' || tag(b, 8) !== 'WEBP' || tag(b, 12) !== 'VP8X') return null;
  const w = 1 + (b[24] | b[25] << 8 | b[26] << 16), h = 1 + (b[27] | b[28] << 8 | b[29] << 16);
  let vp8 = null, alph = null;
  for (let i = 12; i + 8 <= b.length;) { const n = u32(b, i + 4), d = b.subarray(i + 8, i + 8 + n), t = tag(b, i); if (t === 'VP8 ') vp8 = d; else if (t === 'ALPH') alph = d; i += 8 + n + (n & 1); }
  if (!vp8 || !alph) return null;
  const how = alph[0] & 3, filter = alph[0] >> 2 & 3, data = alph.subarray(1), out = { w, h, colour: riff('VP8 ', vp8), filter };
  if (how === 0) return { ...out, raw: data };
  // (the lossless codec's stream without its 5-byte header, the alpha as its green: with the header it's a picture)
  const size = (w - 1 | (h - 1) << 14) >>> 0;
  return how === 1 ? { ...out, alpha: riff('VP8L', new Uint8Array([0x2f, size & 255, size >> 8 & 255, size >> 16 & 255, size >>> 24]), data) } : null;
}
// the alpha's predictions undone in place: 1 from the left, 2 from above, 3 left + above - above left
export function unfilter(a, w, h, filter) {
  if (!filter) return a;
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
    const L = x ? a[i - 1] : 0, U = y ? a[i - w] : 0;
    a[i] += !y ? L : !x ? U : filter === 1 ? L : filter === 2 ? U : Math.max(0, Math.min(255, L + U - a[i - w - 1]));
  }
  return a;
}

// a lossy WebP without alpha as one with (solid, uncompressed): a decoder that would hand over its YUV planes gives RGB
export function withAlpha(b) {
  if (b.length < 30 || tag(b, 0) !== 'RIFF' || tag(b, 8) !== 'WEBP' || tag(b, 12) !== 'VP8 ') return b;
  const w = (b[26] | b[27] << 8) & 0x3fff, h = (b[28] | b[29] << 8) & 0x3fff, n = u32(b, 16), a = 1 + w * h, vp8 = b.subarray(12, 20 + n + (n & 1));
  const out = new Uint8Array(12 + 18 + 8 + a + (a & 1) + vp8.length), v = new DataView(out.buffer);
  out.set(b.subarray(0, 12)); v.setUint32(4, out.length - 8, true);
  out.set([0x56, 0x50, 0x38, 0x58, 10, 0, 0, 0, 0x10, 0, 0, 0, w - 1 & 255, w - 1 >> 8, 0, h - 1 & 255, h - 1 >> 8, 0], 12);   // VP8X, its alpha flag
  out.set([0x41, 0x4c, 0x50, 0x48], 30); v.setUint32(34, a, true); out.fill(255, 39, 38 + a);   // ALPH: how 0, as it is
  out.set(vp8, 38 + a + (a & 1));
  return out;
}
// Chromium's own decoder, which leaves the GPU alone (a secure page's or worker's); null where it isn't had or gives
// another format. Read back through a texture (below) a 2048 x 2048 picture held the GPU up for 10-20 ms, and a game
// drawing meanwhile with it. The same to the bit
const RGBS = /^(RGB|BGR)[AX]$/;
async function decoded(b) {
  if (typeof ImageDecoder === 'undefined' || tag(b, 8) !== 'WEBP' || !/Chrom(e|ium)\//.test(globalThis.navigator?.userAgent || '')) return null;
  let d = null, image = null;
  try {
    d = new ImageDecoder({ data: withAlpha(b), type: 'image/webp', ...PLAIN }); ({ image } = await d.decode());
    const w = image.displayWidth, h = image.displayHeight;
    if (!RGBS.test(image.format) || image.allocationSize() !== w * h * 4) return null;
    const data = new Uint8Array(w * h * 4); await image.copyTo(data);
    if (image.format[0] === 'B') for (let i = 0; i < data.length; i += 4) { const r = data[i + 2]; data[i + 2] = data[i]; data[i] = r; }
    if (image.format[3] === 'X') for (let i = 3; i < data.length; i += 4) data[i] = 255;
    return { w, h, data };
  } catch { return null; } finally { image?.close(); d?.close(); }
}

// a bitmap's own texels, through a texture and read back (a 2D canvas would multiply them)
function read(gl, bmp) {
  if (typeof gl === 'function') gl = gl();
  const w = bmp.width, h = bmp.height, t = gl.createTexture(), fbo = gl.createFramebuffer(), data = new Uint8Array(w * h * 4);
  gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, bmp);
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
  gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, data);
  const bad = gl.isContextLost() || gl.getError();   // (lost: the read gives nothing)
  gl.deleteFramebuffer(fbo); gl.deleteTexture(t); bmp.close();
  if (bad) throw new Error('the picture could not be read back');
  return { w, h, data };
}
// { w, h, data: RGBA8 } of a picture, its colour untouched by its alpha, in a worker or on a page; gl: a WebGL2 context
// to read it through, where the browser has no better way (decoded), or a function that makes one then. split: whether to take it apart (by default only where the browser would spoil it)
export async function straightTexels(gl, blob, split = isWebKit()) {
  const bytes = new Uint8Array(await blob.arrayBuffer()), p = split ? webpParts(bytes) : null, bitmap = (b) => createImageBitmap(b, PLAIN);
  if (!p) return (!split && await decoded(bytes)) || read(gl, await bitmap(blob));
  const out = read(gl, await bitmap(new Blob([p.colour], { type: 'image/webp' })));
  let a = p.raw && p.raw.slice(0, p.w * p.h);
  if (!a) { const g = read(gl, await bitmap(new Blob([p.alpha], { type: 'image/webp' }))).data; a = new Uint8Array(p.w * p.h); for (let i = 0; i < a.length; i++) a[i] = g[i * 4 + 1]; }
  unfilter(a, p.w, p.h, p.filter);
  for (let i = 0; i < a.length; i++) out.data[i * 4 + 3] = a[i];
  return out;
}
