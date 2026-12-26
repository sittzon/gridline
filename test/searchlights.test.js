// The night war behind the lines (shared/searchlights.js): each side's searchlights and guns past the skirt behind its
// own HQ, out of reach; the lights sweeping over the enemy's side, up into the sky, the same on every client.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMap } from '../shared/mapgen.js';
import { nightPosts, lightAim, NIGHT } from '../shared/searchlights.js';

test('searchlights and guns behind each side, sweeping over the enemy', () => {
  for (const seed of [1337, 42, 18]) {
    const map = createMap(seed), P = nightPosts(map);
    for (const p of P) {
      assert.equal(p.side, Math.sign(map.hqs[p.team].x), `${seed}: behind its own HQ`);
      for (const q of [...p.lights, ...p.guns]) assert.ok(Math.abs(q.x) > map.hardBound + 20 && q.y >= 0, `${seed}: out of reach, on the ground or the sea`);
      assert.equal(p.lights.length, NIGHT.lights.length);
    }
  }
  for (const side of [1, -1]) for (let i = 0; i < 3; i++) for (let t = 0; t < 120; t += 1.7) {
    const d = lightAim(side, i, t);
    assert.ok(Math.abs(Math.hypot(...d) - 1) < 1e-9 && d[1] > 0.4, 'a unit vector, up into the sky');
    assert.ok(d[0] * -side > 0, 'over the enemy side');
    assert.deepEqual(lightAim(side, i, t), d, 'the same on every client');
  }
});
