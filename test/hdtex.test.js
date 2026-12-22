// The HD texture pack: the shader's slices (HD_LAYERS), the build's layers and the manifest it wrote agree, in order,
// and every file the manifest names is there at the size it says (hdtex.js keys the cache by it).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { HD_LAYERS } from '../public/js/shaders.js';
import { LAYERS } from '../tools/textures/layers.js';
import { AUTO_WAIT, AutoWait } from '../public/js/hdtex.js';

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

test('HD textures under Auto: a steady half minute at high first, never in the first minute of play', () => {
  const secs = (w, n, ok, live) => { for (let i = 1; i <= n; i++) if (w.tick(ok, live)) return i; return 0; };
  // on the title: once the device has held it for `steady` seconds in a row, a dip starting the count again
  let w = new AutoWait();
  assert.equal(secs(w, AUTO_WAIT.steady, true, false), 0);
  w.tick(false, false);
  assert.equal(secs(w, 999, true, false), AUTO_WAIT.steady + 1);
  // straight into play: after the first minute there; back at the deploy screen: at once
  w = new AutoWait();
  assert.equal(secs(w, 999, true, true), AUTO_WAIT.play + 1);
  w = new AutoWait();
  assert.equal(secs(w, 40, true, true), 0);
  assert.equal(secs(w, 9, true, false), 1);
  // on here before: at once on the title, but not on a device that has slowed down since
  assert.equal(secs(new AutoWait(true), 9, true, false), 1);
  assert.equal(secs(new AutoWait(true), 999, false, false), 0);
});
