// The HD texture pack's pictures made ready for the GPU off the main thread (hdtex.js): a WebP in, decoded without
// colour management, scaled to the size wanted if it isn't, and every mip level out - compressed (BC7 or ETC2,
// texcompress.js) or, where the GPU takes neither, as plain RGBA8 - transferred.
import { mipChain, encodeLevel } from './texcompress.js';

self.onmessage = async ({ data: { blob, fmt, size } }) => {
  try {
    const bmp = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none', ...(size ? { resizeWidth: size, resizeHeight: size, resizeQuality: 'high' } : {}) });
    const w = bmp.width, h = bmp.height, cv = new OffscreenCanvas(w, h), ctx = cv.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(bmp, 0, 0); bmp.close();
    const texels = ctx.getImageData(0, 0, w, h).data;   // (opaque: no premultiplied alpha to undo)
    const levels = mipChain(new Uint8Array(texels.buffer), w, h).map((l) => ({ w: l.w, h: l.h, data: fmt ? encodeLevel(fmt, l.data, l.w, l.h) : l.data }));
    self.postMessage({ levels }, levels.map((l) => l.data.buffer));
  } catch (e) { self.postMessage({ error: String(e?.message || e) }); }
};
