// The soldiers' maps compressed off the main thread (texcompress.js): RGBA8 texels in, every mip level's blocks out
// (transferred). renderer.initCharacters starts it once a class's textures are up and swaps them in when done.
import { mipChain, encodeLevel } from './texcompress.js';

self.onmessage = ({ data: { id, fmt, w, h, texels } }) => {
  try {
    const levels = mipChain(new Uint8Array(texels), w, h).map((l) => ({ w: l.w, h: l.h, data: encodeLevel(fmt, l.data, l.w, l.h) }));
    self.postMessage({ id, levels }, levels.map((l) => l.data.buffer));
  } catch (e) { self.postMessage({ id, error: String(e?.message || e) }); }
};
