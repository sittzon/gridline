// What of a map can be worked out off the main thread, on its file as it arrived, decoded here too: what the ground is drawn from
// (groundwork.js), then the road texture (roadtex.js), then the ground under the minimap (mapimage.js), then the outcrops' rock
// (crags.js), each sent back as it's done
// (transferred). main.js starts it the moment the file is in. `hold`: the trenches' earth and the rock not before it's told (op 'rest')
import { decodeMap } from '/shared/mapfile.js';
import { fineGround, groundOf, pastSkirt, ringLoops } from '/shared/ground.js';
import { CELL, TRENCH, trenchesOn } from '/shared/trenches.js';
import { canopy, canopyTexels, terrainVerts, buildRing } from './groundwork.js';
import { paintRoads, roadTexSize } from './roadtex.js';
import { groundPixels, imageSize } from './mapimage.js';
import { grassCells } from './grasscells.js';
import { outcropsOn } from '/shared/outcrops.js';
import { cragsOf } from './crags.js';
import { mudOf, DRY } from './trenchmesh.js';

function groundwork(map, islands) {
  const { heights, size, res, half, skirt = null, coast } = map, G = { heights, size, res, half, skirt, coast, heightAt: groundOf(heights, size, res, null, [], skirt).heightAt };
  const far = (x, z, mean) => (Math.max(Math.abs(x), Math.abs(z)) - half <= skirt.width ? G.heightAt(x, z) : pastSkirt(G, x, z, mean, islands));   // (shared/skirt.js farGround)
  return { verts: terrainVerts(G), veg: canopy(canopyTexels(size), size, map.trees, map.bushes), ring: skirt ? buildRing(G, ringLoops(skirt.width), far, paintRoads) : null };
}

// the outcrops' rock; for the level editor, which has a new map at every step, each is kept and made again only if it or its ground changed
const rocks = new Map();
function cragsKept(list, heightAt, map, edit) {
  if (!edit) return cragsOf(list, heightAt);
  return list.map((o) => {
    const C = map.size / map.res, R = o.r + 10, g = []; for (let z = Math.floor((o.z - R) / C); z <= (o.z + R) / C + 1; z++) for (let x = Math.floor((o.x - R) / C); x <= (o.x + R) / C + 1; x++) g.push(heightAt(x * C, z * C));
    const key = JSON.stringify([o.x, o.z, o.c, o.s, o.size, o.seed, g]), v = rocks.get(key) ?? cragsOf([o], heightAt)[0];
    rocks.delete(key); rocks.set(key, v); while (rocks.size > 40) rocks.delete(rocks.keys().next().value);
    return structuredClone(v);   // (what's sent is given away)
  });
}
// each piece in turn; one that can't be done is sent as null, and the page does it itself.
// looks: each biome's snow, sand and islands (from the page: what a worker imports may import nothing more, fieldkit/server/static.js)
// And after them, for as long as the map is played, which of the grass's cells have a clump (grass.js ask): what it needs of the last two maps
// is kept. { id, op: 'grass', no, key, flags, plots, dens, want, T } -> { id, no, grass: { n, v } }, null for a map it doesn't have
const kept = new Map(), held = new Map();
let cells = null, cellsOf = null, room = new Float32Array(0);
function grass({ id, key, flags, plots, dens, want, T }) {
  const M = kept.get(id); if (!M?.roads) return null;
  if (cellsOf !== key) { cells = grassCells(M, M.roads, M.S, flags, plots, dens); cellsOf = key; }
  const tiles = want.length / 6, n = new Int32Array(tiles); let o = 0;
  if (room.length < tiles * T * T * 5) room = new Float32Array(tiles * T * T * 5);
  for (let k = 0; k < tiles; k++) { const [, tx, tz, spacing, near, wide] = want.slice(k * 6, k * 6 + 6); n[k] = cells(tx, tz, { spacing, near, wide }, T, room, o); o += n[k] * 5; }
  return { n, v: room.slice(0, o) };
}
self.onmessage = ({ data }) => {
  const { id, bytes, base, water, looks } = data;
  if (data.op === 'rest') { const rest = held.get(id); held.delete(id); rest?.(); return; }
  if (data.op === 'grass') { let g = null; try { g = grass(data); } catch { /* every cell drawn */ } self.postMessage({ id, no: data.no, grass: g }, g ? [g.v.buffer] : []); return; }
  let map = null, dug = null;
  const send = (key, make, give) => { let v = null; try { v = make(); } catch { /* the page's to do */ } self.postMessage({ id, key, v }, v ? give(v) : []); };
  try { map = decodeMap(bytes); dug = trenchesOn(map.earthworks, map.heights, map.size, map.res, fineGround); if (dug) map.heights = dug.heights; } catch { map = null; /* every piece null */ }   // (the ground let down for trenches, as liveMap has it)
  send('kind', () => ({ biome: map.biome, coast: !!map.coast }), () => []);   // (which ground's shaders it needs: Renderer.landAhead)
  send('land', () => groundwork(map, looks[map.biome].islands), (v) => [v.verts, v.veg, ...(v.ring ? [v.ring.verts, v.ring.ib, v.ring.road] : [])].map((a) => a.buffer));
  send('roads', () => {
    const S = roadTexSize(base, map.size), v = paintRoads(map, S);
    kept.delete(id); while (kept.size >= 2) kept.delete(kept.keys().next().value);
    kept.set(id, { heights: map.heights, size: map.size, res: map.res, roads: v.slice(), S });
    return { S, v };
  }, (v) => [v.v.buffer]);
  send('picture', () => groundPixels(map, imageSize(map.size), { water, ...looks[map.biome] }), (v) => [v.buffer]);
  const rest = () => {
    send('mud', () => (dug ? mudOf(dug, fineGround(map.heights, map.size, map.res), CELL, TRENCH.deep, DRY[map.biome]) : null), (v) => [...v.lines, v.pools].flatMap((m) => [m.v.buffer, m.idx.buffer]));
    send('crags', () => { const { heightAt } = groundOf(map.heights, map.size, map.res, null, [], map.skirt); return cragsKept(outcropsOn(map.outcrops, heightAt), heightAt, map, data.edit); },
      (v) => v.flatMap((c) => [...c.levels, c.scree]).flatMap((m) => [m.v.buffer, m.idx.buffer]));
  };
  if (data.hold) held.set(id, rest); else rest();
};
