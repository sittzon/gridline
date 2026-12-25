// The soldiers' maps made ready for the GPU off the main thread (charmaps.js asks): a WebP's address in, its blocks out
// (texcompress.js: BC7 or ETC2, every mip level), transferred. What was encoded is kept in the Cache API by the file's
// own hash, so a map is encoded once a browser, not at every load; a page on plain http has no such cache and has them
// made each time.
//   { id, op: 'load', url, small, hash, fmt }
//                                  -> { id, img, key }: the kept blocks (img.fmt = fmt), else the map at half its size
//                                     as RGBA8 (img.fmt 'rgba'), to draw with until op 'encode' has given its blocks:
//                                     `small`, a file of its own, or the map halved here. With its hash (hex SHA-256)
//                                     given, the map itself isn't fetched to know whether it's kept
//   { id, op: 'encode', url, fmt } -> { id, img, key }: the blocks, kept for the next load
//   { id, op: 'prune', keys, hashes, fmt }
//                                  -> { id }: every kept map but these deleted (a file since replaced)
// img: { width, height, fmt, levels: [{ w, h, data }] }
import { mipChain, encodeLevel, writeEtc2File, readEtc2File, ENCODER } from './texcompress.js';

const CACHE = 'gl-charmaps';
const store = typeof caches === 'undefined' || !self.crypto?.subtle ? Promise.resolve(null) : caches.open(CACHE).catch(() => null);

let gl = null;
// the picture's own values: through a texture and read back, since a 2D canvas multiplies them by their alpha, which
// here is data (27% of the albedo's is 0 over colour still read)
async function texelsOf(blob) {
  const bmp = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  gl ||= new OffscreenCanvas(1, 1).getContext('webgl2');
  if (!gl) throw new Error('no WebGL2 in a worker');
  const w = bmp.width, h = bmp.height, t = gl.createTexture(), fbo = gl.createFramebuffer(), out = new Uint8Array(w * h * 4);
  gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, bmp);
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
  gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, out);
  const bad = gl.isContextLost() || gl.getError();   // (lost: the read gives nothing, and black blocks would have been kept for good)
  gl.deleteFramebuffer(fbo); gl.deleteTexture(t); bmp.close();
  if (bad) { gl = null; throw new Error('the map could not be read back'); }
  return { w, h, data: out };
}
async function file(url, priority = 'auto') {
  const r = await fetch(url, { priority });
  if (!r.ok) throw new Error(`${url} ${r.status}`);
  return r.arrayBuffer();
}
const ops = {
  async load({ url, small, hash, fmt }) {
    const c = await store;
    let buf = null;
    if (c && !hash) hash = hexOf(await crypto.subtle.digest('SHA-256', buf = await file(url)));
    const key = c && keyOf(hash, fmt);
    const hit = c && await c.match(key).catch(() => null);
    if (hit) {
      try { const f = readEtc2File(await hit.arrayBuffer()); return { key, img: { width: f.width, height: f.height, fmt, levels: f.levels } }; }
      catch { await c.delete(key).catch(() => {}); }   // (cut short or unreadable: made again)
    }
    const m = await texelsOf(new Blob([small && !buf ? await file(small) : buf ||= await file(url)])), half = mipChain(m.data, m.w, m.h).slice(small && !buf ? 0 : 1);
    return { key, img: { width: half[0].w, height: half[0].h, fmt: 'rgba', levels: half } };
  },
  async encode({ url, fmt }) {
    const buf = await file(url, 'low'), c = await store;   // (behind the game's own traffic)
    const hash = c && new Uint8Array(await crypto.subtle.digest('SHA-256', buf)), key = c && keyOf(hexOf(hash), fmt);
    const m = await texelsOf(new Blob([buf])), levels = mipChain(m.data, m.w, m.h).map((l) => ({ w: l.w, h: l.h, data: encodeLevel(fmt, l.data, l.w, l.h) }));
    if (c) await c.put(key, new Response(writeEtc2File(m.w, m.h, levels, hash))).catch(() => {});   // (no room: made again next time)
    return { key, img: { width: m.w, height: m.h, fmt, levels } };
  },
  async prune({ keys, hashes = [], fmt }) {
    const c = await store, keep = new Set([...keys, ...hashes.map((h) => keyOf(h, fmt))]);
    if (c) for (const req of await c.keys()) if (!keep.has(new URL(req.url).pathname)) await c.delete(req);
    return {};
  },
};
const hexOf = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
const keyOf = (hex, fmt) => `/charmaps/${ENCODER}-${fmt}-${hex}`;

let turn = Promise.resolve();   // (one at a time: a 2048 map's texels and mips are 22 MB)
self.onmessage = ({ data }) => {
  turn = turn.then(async () => {
    try {
      const r = await ops[data.op](data);
      self.postMessage({ id: data.id, ...r }, r.img ? [...new Set(r.img.levels.map((l) => l.data.buffer))] : []);
    } catch (e) { self.postMessage({ id: data.id, error: String(e?.message || e) }); }
  });
};
