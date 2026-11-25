// The road texture painted off the main thread (roadtex.js): the map file as it arrived, decoded here too, and the
// texels sent back (transferred). main.js starts it the moment the file is in; the renderer takes the result.
import { decodeMap } from '/shared/mapfile.js';
import { paintRoads, roadTexSize } from './roadtex.js';

self.onmessage = ({ data: { id, bytes, base } }) => {
  try {
    const map = decodeMap(bytes), S = roadTexSize(base, map.size), v = paintRoads(map, S);
    self.postMessage({ id, S, v }, [v.buffer]);
  } catch (e) { self.postMessage({ id, error: String(e?.message || e) }); }
};
