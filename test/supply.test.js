// The supply columns (shared/supply.js): each side's dump behind its own HQ past the guard's reach on foot, its trucks
// coming in from far out, stopping in a line at the dump, turning round it and going back out, within the side's slot,
// never jumping, never nearer the map than the loop's tip; none on the archipelago.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMap } from '../shared/mapgen.js';
import { supplySites, truckAt, columnTime, columnStart, SUPPLY } from '../shared/supply.js';

test('a dump behind each HQ and a column in and out', () => {
  let found = 0;
  for (const seed of [99, 18, 20, 7, 1337]) {
    const map = createMap(seed), sites = supplySites(map);
    assert.deepEqual(supplySites(map).map((S) => S && S.dump), sites.map((S) => S && S.dump), `${seed}: the same every time`);
    for (const S of sites) {
      if (!S) continue;
      found++;
      assert.equal(Math.sign(S.dump.x), Math.sign(map.hqs[S.team].x), 'behind its own HQ');
      assert.ok(Math.abs(S.dump.x) - map.half >= SUPPLY.near - 0.01, 'past the guard');
      const T = columnTime(S);
      assert.ok(T < SUPPLY.every, `${seed}: a column (${T.toFixed(0)} s) is gone before the next`);
      for (let k = 0; k < SUPPLY.trucks; k++) {
        let prev = null, stopped = false, out = false, nearest = Infinity;
        for (let t = 0; t <= T; t += 0.5) {
          const o = truckAt(S, k, t, {});
          if (!o) { if (prev) out = true; continue; }
          if (o.stage === 'dump') stopped = true;
          nearest = Math.min(nearest, Math.max(Math.abs(o.x), Math.abs(o.z)) - map.half);
          if (prev) assert.ok(Math.hypot(o.x - prev.x, o.z - prev.z) <= SUPPLY.vFar * 0.5 + 0.5, `${seed}: truck ${k} never jumps at ${t}`);
          prev = o;
        }
        assert.ok(stopped, `${seed}: truck ${k} stops to unload`);
        assert.ok(out || prev, 'goes back out');
        assert.ok(nearest > SUPPLY.near - 2 * SUPPLY.R - 6, `${seed}: never nearer the map than the loop's tip (${nearest.toFixed(0)})`);
      }
      // the trucks keep their distance along the way, and the first one sets out far out of sight
      const a = truckAt(S, 0, 60, {}), b = truckAt(S, 1, 60, {});
      assert.ok(Math.abs(a.s - b.s - SUPPLY.gap) < 1e-6);
      assert.ok(Math.hypot(truckAt(S, 0, 0.1, {}).x, truckAt(S, 0, 0.1, {}).z) > 1500, 'sets out far out');
    }
  }
  assert.ok(found >= 8, `most land maps have both (${found})`);
  assert.deepEqual(supplySites(createMap(42)), [null, null], 'none on the archipelago');
  assert.equal(columnStart(1, 3) - columnStart(0, 3), SUPPLY.every / 2);
});
