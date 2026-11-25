// The title screen's startup: what the page asks for before its modules run.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { preloadList } from '../tools/preload-list.js';

test('index.html preloads exactly the module graph of main.js (node tools/preload-list.js --write)', () => {
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const listed = [...html.matchAll(/<link rel="modulepreload" href="([^"]+)">/g)].map((m) => m[1]);
  assert.deepEqual([...listed].sort(), [...preloadList()].sort());
});

test('early.js runs as a plain script before the modules', () => {
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const early = html.indexOf('<script src="/js/early.js">'), main = html.indexOf('<script type="module" src="/js/main.js">');
  assert.ok(early > 0 && early < main, 'early.js is a plain script ahead of main.js');
});

test('the road texture painted from the map file (the worker) is the live map’s, texel for texel', async () => {
  const { generateMap, liveMap } = await import('../shared/map.js');
  const { encodeMap, decodeMap } = await import('../shared/mapfile.js');
  const { paintRoads, roadKey, roadTexSize } = await import('../public/js/roadtex.js');
  for (const level of ['east-glen', 18]) {
    const bytes = encodeMap(generateMap(level)), file = decodeMap(bytes), live = liveMap(decodeMap(bytes));
    const S = roadTexSize(1024, live.size) / 4;   // (a quarter size: the same code, a quicker test)
    assert.equal(roadKey(file, S), roadKey(live, S), `${level}: key`);
    assert.deepEqual(paintRoads(file, S), paintRoads(live, S), `${level}: texels`);
  }
});
