// The HD texture pack: the shader's slices (HD_LAYERS), the build's layers and the manifest it wrote agree, in order,
// and every file the manifest names is there at the size it says (hdtex.js keys the cache by it).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { HD_LAYERS } from '../public/js/shaders.js';
import { LAYERS } from '../tools/textures/layers.js';

test('HD texture pack: slices, layers and manifest agree', () => {
  assert.deepEqual(LAYERS.map((l) => l.name), HD_LAYERS);
  const m = JSON.parse(readFileSync(new URL('../public/textures/hd/manifest.json', import.meta.url), 'utf8'));
  assert.deepEqual(m.layers.map((l) => l.name), HD_LAYERS);
  for (const l of m.layers) {
    assert.equal(l.mean.length, 3);
    assert.ok(l.metres > 0);
    for (const k of ['a', 'n']) for (const r of ['2k', '1k']) {
      assert.equal(statSync(new URL(`../public/textures/hd/${l[k][r].file}`, import.meta.url)).size, l[k][r].bytes, l[k][r].file);
    }
  }
});
