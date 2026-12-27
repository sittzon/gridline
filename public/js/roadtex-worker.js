// What of a map can be worked out off the main thread, on its file as it arrived, decoded here too: what the ground is drawn from
// (groundwork.js), then the road texture (roadtex.js), then the ground under the minimap (mapimage.js), each sent back as it's done
// (transferred). main.js starts it the moment the file is in.
import { decodeMap } from '/shared/mapfile.js';
import { groundOf, pastSkirt, ringLoops } from '/shared/ground.js';
import { canopy, canopyTexels, terrainVerts, buildRing } from './groundwork.js';
import { paintRoads, roadTexSize } from './roadtex.js';
import { groundPixels, imageSize } from './mapimage.js';

function groundwork(map, islands) {
  const { heights, size, res, half, skirt = null, coast } = map, G = { heights, size, res, half, skirt, coast, heightAt: groundOf(heights, size, res, null, [], skirt).heightAt };
  const far = (x, z, mean) => (Math.max(Math.abs(x), Math.abs(z)) - half <= skirt.width ? G.heightAt(x, z) : pastSkirt(G, x, z, mean, islands));   // (shared/skirt.js farGround)
  return { verts: terrainVerts(G), veg: canopy(canopyTexels(size), size, map.trees, map.bushes), ring: skirt ? buildRing(G, ringLoops(skirt.width), far, paintRoads) : null };
}

// each piece in turn; one that can't be done is sent as null, and the page does it itself.
// looks: each biome's snow, sand and islands (from the page: what a worker imports may import nothing more, fieldkit/server/static.js)
self.onmessage = ({ data: { id, bytes, base, water, looks } }) => {
  let map = null;
  const send = (key, make, give) => { let v = null; try { v = make(); } catch { /* the page's to do */ } self.postMessage({ id, key, v }, v ? give(v) : []); };
  try { map = decodeMap(bytes); } catch { /* every piece null */ }
  send('kind', () => ({ biome: map.biome, coast: !!map.coast }), () => []);   // (which ground's shaders it needs: Renderer.landAhead)
  send('land', () => groundwork(map, looks[map.biome].islands), (v) => [v.verts, v.veg, ...(v.ring ? [v.ring.verts, v.ring.ib, v.ring.road] : [])].map((a) => a.buffer));
  send('roads', () => { const S = roadTexSize(base, map.size); return { S, v: paintRoads(map, S) }; }, (v) => [v.v.buffer]);
  send('picture', () => groundPixels(map, imageSize(map.size), { water, ...looks[map.biome] }), (v) => [v.buffer]);
};
