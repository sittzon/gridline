// What the ground is drawn from (public/js/groundwork.js): worked out in the page's worker from the map file, or by the renderer from the
// live map - the same arrays either way.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { liveMap, groundOf } from '../shared/map.js';
import { generateMap } from '../shared/mapgen.js';
import { decodeMap, encodeMap } from '../shared/mapfile.js';
import { SKIRT, farGround, ringLoops } from '../shared/skirt.js';
import { levelDefinition } from '../shared/levels.js';
import { biome } from '../shared/biomes.js';
import { readSavedMap } from '../server/library.js';
import { CELL, TRENCH } from '../shared/trenches.js';
import { mudOf } from '../public/js/trenchmesh.js';
import { cragsOf } from '../public/js/crags.js';
import { paintRoads } from '../public/js/roadtex.js';
import { EDGE_FADE, buildRing, canopy, canopyTexels, ringHeights, terrainVerts, writeVerts } from '../public/js/groundwork.js';

// the worker itself, its imports as Node finds them, asked about a map file: what it sends back
const root = new URL('..', import.meta.url).href, sent = [];
globalThis.self = { postMessage: (m) => sent.push(m) };
await import('data:text/javascript,' + encodeURIComponent(readFileSync(new URL('../public/js/roadtex-worker.js', import.meta.url), 'utf8')
  .replace(/from '\/shared\//g, `from '${root}shared/`).replace(/from '\.\//g, `from '${root}public/js/`)));
function work(bytes, looks) {
  sent.length = 0;
  globalThis.self.onmessage({ data: { id: 'x', bytes, base: 1024, water: 0, looks } });
  return Object.fromEntries(sent.map((m) => [m.key, m.v]));
}

test('the worker’s ground is the live map’s, to the bit, on land and islands', () => {
  for (const lv of ['18', '42', '99']) {
    const bytes = encodeMap(generateMap(levelDefinition(lv))), map = liveMap(decodeMap(bytes)), B = biome(map.biome);
    const { kind, land, roads, picture, crags } = work(bytes, { [map.biome]: { snow: B.snow > 0, sand: B.sand > 0, islands: !!B.terrain?.islands } });
    assert.ok(roads.v.length && picture.length, 'the roads and the picture after it'); assert.deepEqual(kind, { biome: map.biome, coast: !!map.coast });
    assert.equal(crags.length, map.outcrops.length);
    assert.deepEqual(land.verts, terrainVerts(map), `${lv}: the mesh`);
    const S = canopyTexels(map.size), veg = canopy(S, map.size, map.trees, map.bushes);
    assert.ok(veg.reduce((n, v, i) => n + (i % 4 < 3 && v > 0), 0) > S * S * 0.02, 'trees stand on it');
    assert.deepEqual(land.veg, veg, `${lv}: the vegetation`);
    assert.deepEqual(land.ring, buildRing(map, ringLoops(map.skirt.width), (x, z, mean) => farGround(map, x, z, mean), paintRoads), `${lv}: the land past the edge`);
  }
  {   // (and where there are outcrops, their rock as the page would make it: shared/outcrops.js)
    const bytes = readSavedMap('map:opus-crossing').bytes, map = liveMap(decodeMap(bytes)), { crags, land, mud } = work(bytes, { countryside: { snow: false, sand: false, islands: false } });
    assert.equal(crags.length, map.outcrops.length); assert.deepEqual(crags, cragsOf(map.outcrops, map.heightAt));
    // (and the ground let down for its trenches, and their earth: shared/trenches.js)
    assert.deepEqual(land.verts, terrainVerts(map)); assert.deepEqual(mud, mudOf({ list: map.trenches, holes: map.shellHoles }, map.heightAt, CELL, TRENCH.deep));
  }
  {   // (the first picture's map: the trenches' earth and the rock only once the page says so, and the same then)
    const bytes = readSavedMap('map:opus-crossing').bytes, looks = { countryside: { snow: false, sand: false, islands: false } }, whole = work(bytes, looks), keys = () => sent.map((m) => m.key);
    sent.length = 0; globalThis.self.onmessage({ data: { id: 'y', hold: true, bytes, base: 1024, water: 0, looks } });
    assert.deepEqual(keys(), ['kind', 'land', 'roads', 'picture']);
    sent.length = 0; for (const id of ['another', 'y', 'y']) globalThis.self.onmessage({ data: { op: 'rest', id } });
    assert.deepEqual(keys(), ['mud', 'crags'], 'asked twice: made once'); for (const m of sent) { assert.equal(m.id, 'y'); assert.deepEqual(m.v, whole[m.key]); }
  }
  const none = work(new Uint8Array(8), {});
  assert.deepEqual(none, { kind: null, land: null, roads: null, picture: null, mud: null, crags: null }, 'a file it can’t read: all of it left to the page');
});

test('a crater written into the mesh leaves what the whole mesh made afresh would be', () => {
  const map = liveMap(generateMap(levelDefinition('18'))), V = terrainVerts(map), N = map.res + 1;
  const dig = (i, j) => { for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) { const o = Math.min(N - 1, Math.max(0, j + b)) * N + Math.min(N - 1, Math.max(0, i + a)); map.heights[o] -= 0.7; } };
  for (const [i, j] of [[60, 80], [1, 100]]) { dig(i, j); writeVerts(map, V, Math.max(0, i - 3), j - 3, i + 3, j + 3); }
  assert.deepEqual(V, terrainVerts(map));
});

test('the ring meets the mesh at the edge, and faces up', () => {
  const map = liveMap(generateMap(levelDefinition('20'))), far = (x, z, mean) => farGround(map, x, z, mean), R = buildRing(map, ringLoops(map.skirt.width), far, paintRoads);
  const at = (v) => R.verts.subarray(v * 6, v * 6 + 6), mesh = terrainVerts(map), N = map.res + 1, cell = map.size / map.res;
  for (const v of R.loops[0].idx) {
    const [x, , z] = at(v), k = (Math.round((z + map.half) / cell) * N + Math.round((x + map.half) / cell)) * 6;
    for (let c = 0; c < 6; c++) assert.ok(Math.abs(at(v)[c] - mesh[k + c]) < 1e-3, `at ${x}, ${z}`);
  }
  for (let i = 0; i < R.ib.length; i += 3) {
    const [a, b, c] = [at(R.ib[i]), at(R.ib[i + 1]), at(R.ib[i + 2])];
    assert.ok((b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]) > 0);
  }
  assert.equal(R.sectors.reduce((n, S) => n + S.count, 0), R.ib.length);
  const before = R.verts.slice(); ringHeights(R, map, far); assert.deepEqual(R.verts, before, 'worked out again: the same');
});

test('a crater at the edge: only the part of the ring it reaches is worked out again, and comes out as the whole ring would', () => {
  assert.equal(EDGE_FADE, SKIRT.fade);
  for (const lv of ['18', '42', '99']) {
    const map = liveMap(generateMap(levelDefinition(lv))), far = (x, z, mean) => farGround(map, x, z, mean), R = buildRing(map, ringLoops(map.skirt.width), far, paintRoads);
    const N = map.res + 1, c = map.size / map.res, h = map.half;
    for (const [i, j] of [[2, 100], [N - 1, 60], [70, 0], [0, 0], [N - 2, N - 3], [90, N - 1]]) {
      let moved = false; const i0 = Math.max(0, i - 3), i1 = Math.min(N - 1, i + 3), j0 = Math.max(0, j - 3), j1 = Math.min(N - 1, j + 3);
      for (let b = Math.max(0, j - 2); b <= Math.min(N - 1, j + 2); b++) for (let a = Math.max(0, i - 2); a <= Math.min(N - 1, i + 2); a++) map.heights[b * N + a] -= 0.9;
      const was = R.verts.slice(); ringHeights(R, map, far, [i0 * c - h, j0 * c - h, i1 * c - h, j1 * c - h]);
      const whole = buildRing(map, ringLoops(map.skirt.width), far, paintRoads);
      assert.deepEqual(R.verts, whole.verts, `${lv}: ${i}, ${j}`); assert.deepEqual(R.sectors, whole.sectors);
      for (let k = 0; k < was.length; k++) if (was[k] !== R.verts[k]) { moved = true; assert.ok(k >= R.from * 6 && k < R.to * 6 + 6, 'inside what is sent'); }
      assert.ok(moved);
    }
  }
});

test("the page's end of it: the worker's answer about the grass, which may come before the rock that was told to wait, is left to who asked", () => {
  const src = readFileSync(new URL('../public/js/main.js', import.meta.url), 'utf8'), at = src.indexOf('let roadWorker;'), code = src.slice(at, src.indexOf('\n}\n', src.indexOf('function startMapJobs(')) + 3);
  const asked = [], heard = new Set(), G = { firstFrame: false };
  class Worker { addEventListener(kind, f) { if (kind === 'message') heard.add(f); } removeEventListener(kind, f) { heard.delete(f); } postMessage(m) { asked.push(m); } }
  const say = (data) => { for (const f of [...heard]) f({ data }); };
  const P = new Function('Worker', 'G', `const mapJobs = new Map(), pinned = (p) => p, fxBase = () => 1024, WATER_LEVEL = 0, groundLooks = () => ({}), EDITOR = false, TOOL_PAGE = false, renderer = null;\n${code}\nreturn { mapJobs, startMapJobs, restOfJobs };`)(Worker, G);
  P.startMapJobs('a', new Uint8Array(1)); assert.equal(asked[0].hold, true);
  for (const key of ['kind', 'land', 'roads', 'picture']) say({ id: 'a', key, v: null });
  say({ id: 'a', no: 1, grass: null });   // (it threw here, once a first visit)
  assert.equal(heard.size, 1, 'still waiting for the rock');
  P.restOfJobs(); P.restOfJobs(); assert.deepEqual(asked.slice(1), [{ op: 'rest', id: 'a' }]);
  say({ id: 'a', key: 'mud', v: null }); say({ id: 'a', key: 'crags', v: ['rock'] }); assert.equal(heard.size, 0);
  G.firstFrame = true; P.startMapJobs('b', new Uint8Array(1)); assert.equal(asked.at(-1).hold, false, 'a later map: all of it at once');
  return P.mapJobs.get('a').crags.then((v) => assert.deepEqual(v, ['rock']));
});
