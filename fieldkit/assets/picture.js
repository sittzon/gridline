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

// a bitmap's own texels, through a texture and read back (a 2D canvas would multiply them)
function read(gl, bmp) {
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
// to read it through. split: whether to take it apart (by default only where the browser would spoil it)
export async function straightTexels(gl, blob, split = isWebKit()) {
  const p = split ? webpParts(new Uint8Array(await blob.arrayBuffer())) : null, bitmap = (b) => createImageBitmap(b, PLAIN);
  if (!p) return read(gl, await bitmap(blob));
  const out = read(gl, await bitmap(new Blob([p.colour], { type: 'image/webp' })));
  let a = p.raw && p.raw.slice(0, p.w * p.h);
  if (!a) { const g = read(gl, await bitmap(new Blob([p.alpha], { type: 'image/webp' }))).data; a = new Uint8Array(p.w * p.h); for (let i = 0; i < a.length; i++) a[i] = g[i * 4 + 1]; }
  unfilter(a, p.w, p.h, p.filter);
  for (let i = 0; i < a.length; i++) out.data[i * 4 + 3] = a[i];
  return out;
}
