// What of a map can be painted off the main thread, on its file as it arrived, decoded here too: the road texture (roadtex.js), then the
// ground under the minimap (mapimage.js), each sent back as it's done (transferred). main.js starts it the moment the file is in.
import { decodeMap } from '/shared/mapfile.js';
import { paintRoads, roadTexSize } from './roadtex.js';
import { groundPixels, imageSize } from './mapimage.js';

// looks: each biome's snow and sand, for the picture (from the page: what a worker imports may import nothing more, fieldkit/server/static.js)
self.onmessage = ({ data: { id, bytes, base, water, looks } }) => {
  let map;
  try {
    map = decodeMap(bytes);
    const S = roadTexSize(base, map.size), v = paintRoads(map, S);
    self.postMessage({ id, S, v }, [v.buffer]);
  } catch (e) { self.postMessage({ id, error: String(e?.message || e) }); }
  try {
    const px = groundPixels(map, imageSize(map.size), { water, ...looks[map.biome] });
    self.postMessage({ id, ground: px }, [px.buffer]);
  } catch { self.postMessage({ id, ground: null }); }   // (the page paints it)
};
