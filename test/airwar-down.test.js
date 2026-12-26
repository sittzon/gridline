// A fighter shot down (shared/airwar.js downing / fallAt): hit over the enemy's half on its way in, it falls burning
// and comes down out past where anyone can go, on the ground or the sea; the same for every client.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMap } from '../shared/mapgen.js';
import { drawnGround } from '../shared/skirt.js';
import { airWar, jetAt, downing, fallAt, downRate, AIRWAR } from '../shared/airwar.js';

test('a downed wingman falls burning and comes down out of reach', () => {
  for (const seed of [1337, 42, 18]) {
    const map = createMap(seed), W = airWar(map, 240), g = (x, z) => drawnGround(map, x, z, W.mean);
    let found = 0;
    for (let n = 0; n < 30; n++) for (const team of [0, 1]) {
      const D = downing(W, team, n, g);
      if (!D) continue;
      found++;
      assert.deepEqual(downing(W, team, n, g), D, 'the same every time');
      const h = jetAt(W, team, 1, D.tHit);
      assert.ok(h.over, 'hit over the enemy\'s half');
      assert.ok(Math.hypot(h.x - D.x, h.z - D.z) < 1e-6, 'from where it was flying');
      assert.ok(Math.max(Math.abs(D.crash[0]), Math.abs(D.crash[2])) > map.hardBound + AIRWAR.keep, `${seed}: down out of reach`);
      assert.ok(D.tCrash > D.tHit + 3 && D.tCrash < D.tHit + 20);
      let last = fallAt(D, D.tHit);
      for (let t = D.tHit + 0.5; t <= D.tCrash; t += 0.5) {
        const o = fallAt(D, t);
        assert.ok(o.y < last.y, 'always falling'); assert.ok(o.pitch < 0, 'nose down');
        assert.ok(Math.hypot(o.x - last.x, o.z - last.z) < 80, 'no jumps');
        last = o;
      }
      assert.ok(Math.abs(fallAt(D, D.tCrash).y - D.crash[1]) < 2, 'onto the ground');
    }
    assert.ok(found > 20, `${seed}: most sorties could lose their wingman (${found})`);
  }
  assert.equal(downRate(0), AIRWAR.down[0]); assert.ok(downRate(0.5) > downRate(0)); assert.equal(downRate(-0.5), AIRWAR.down[0]);
});
