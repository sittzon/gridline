// Illumination flares (shared/flares.js): going up out past where anyone can go, climbing, opening, hanging and
// drifting down as they burn, always well over the ground; the same for every client.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMap } from '../shared/mapgen.js';
import { flareField, flareLaunch, flaresAt, FLARES } from '../shared/flares.js';
import { drawnGround } from '../shared/skirt.js';

test('flares go up past the edge and hang burning over it', () => {
  for (const seed of [1337, 42, 18]) {
    const map = createMap(seed), F = flareField(map);
    for (let k = 0; k < 200; k++) {
      const q = flareLaunch(F, k);
      assert.ok(Math.max(Math.abs(q.x), Math.abs(q.z)) >= map.hardBound + 29, `${seed}: fired from out of reach`);
      assert.ok(Math.abs(q.t0 - k * FLARES.every) <= FLARES.every * 0.45);
    }
    let up = 0, lit = 0;
    for (let t = 1000; t < 1400; t += 0.5) {
      const L = flaresAt(F, t);
      up += L.length;
      for (const f of L) {
        if (f.light > 0) lit++;
        assert.ok(f.light >= 0 && f.light <= 1);
        assert.ok(f.y > Math.max(0, drawnGround(map, f.x, f.z, F.mean)) + 30 || f.rising, `${seed}: hanging well over the ground`);
      }
      assert.deepEqual(flaresAt(F, t), L, 'the same every time');
    }
    const mean = up / 800;   // (flares in the air at once, on average: burn / every)
    assert.ok(mean > 5 && mean < 12, `${seed}: ${mean} up at once`);
    assert.ok(lit > 0);
  }
});
