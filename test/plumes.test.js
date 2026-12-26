// Smoke on the horizon (shared/plumes.js): about half the maps have one to three fires burning out past the skirt, out
// of anyone's reach, apart from each other and from the other showpieces, the same for every client.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMap } from '../shared/mapgen.js';
import { plumeSites, PLUMES } from '../shared/plumes.js';

test('some maps have fires burning on the horizon, out of reach', () => {
  const counts = [0, 0, 0, 0];
  for (let s = 1; s <= 30; s++) {
    const map = createMap(s), P = plumeSites(map);
    counts[P.length]++;
    assert.deepEqual(plumeSites(map), P, `${s}: the same every time`);
    for (const p of P) {
      assert.ok(Math.max(Math.abs(p.x), Math.abs(p.z)) >= map.half + map.skirt.width + PLUMES.d0 - 1e-6, `${s}: past the skirt`);
      assert.ok(p.k >= PLUMES.k[0] && p.k <= PLUMES.k[1] && p.y >= 0, `${s}: a fire's size and foot`);
      for (const q of P) if (q !== p) assert.ok(Math.hypot(p.x - q.x, p.z - q.z) >= PLUMES.apart, `${s}: fires apart`);
      for (const o of [map.plant, map.refinery, map.rocket].filter(Boolean)) assert.ok(Math.hypot(o.x - p.x, o.z - p.z) >= PLUMES.clear, `${s}: off the showpieces`);
    }
  }
  assert.ok(counts[0] >= 6 && counts[0] <= 22, `some maps without (${counts.join('/')})`);
  assert.ok(counts[1] + counts[2] + counts[3] >= 8, `and some with (${counts.join('/')})`);
});
