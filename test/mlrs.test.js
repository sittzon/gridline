// Rocket artillery (shared/mlrs.js): each side's launchers behind its own HQ out of anyone's reach, its salvos landing
// past the enemy's edge, each rocket's flight an arc from the pod to the ground, the same on every client; none on the
// archipelago.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMap } from '../shared/mapgen.js';
import { mlrsSites, mlrsSalvo, rocketAt, MLRS } from '../shared/mlrs.js';

test('launchers behind each HQ, salvos into the enemy rear', () => {
  for (const seed of [1337, 99, 18, 20, 7]) {
    const map = createMap(seed), sites = mlrsSites(map);
    assert.deepEqual(mlrsSites(map), sites, `${seed}: the same every time`);
    for (const S of sites) {
      assert.ok(S, `${seed}: both sides have launchers`);
      assert.equal(Math.sign(S.x), Math.sign(map.hqs[S.team].x), 'behind its own HQ');
      assert.ok(Math.abs(S.x) > S.hb, `${seed}: out of anyone's reach`);
      const E = sites[1 - S.team];
      for (let n = 0; n < 20; n++) {
        const V = mlrsSalvo(S, E, n, map.seed);
        assert.equal(V.at.length, MLRS.rockets);
        assert.ok(V.at[0] >= n * MLRS.every && V.at[V.at.length - 1] < (n + 1) * MLRS.every, 'within its slot');
        for (const [x] of V.to) {
          assert.equal(Math.sign(x), -S.side, 'it lands on the enemy side');
          assert.ok(Math.abs(x) >= S.hb + 40, `${seed}: out of anyone's reach (${x.toFixed(0)})`);
        }
      }
    }
  }
  assert.deepEqual(mlrsSites(createMap(42)), [null, null], 'none on the archipelago');
});

test("a rocket's flight: off the pod, an arc high over the battlefield, down where it's aimed", () => {
  const o = {};
  assert.equal(rocketAt(0, 10, 0, 900, 0, 0, -0.1, o), null);
  const a = rocketAt(0, 10, 0, 900, 0, 0, 0, {});
  assert.ok(Math.abs(a.x) < 1e-9 && Math.abs(a.y - 10) < 1e-9, 'leaves the pod');
  assert.ok(a.vy > 0 && Math.atan2(a.vy, a.vx) > 0.7, 'climbing steeply');
  const T = a.T, mid = rocketAt(0, 10, 0, 900, 0, 0, T / 2, {});
  assert.ok(mid.y > 900 * MLRS.arc * 0.9, `high over the middle (${mid.y.toFixed(0)} m)`);
  assert.equal(rocketAt(0, 10, 0, 900, 0, 0, T, o), null); assert.ok(o.landed);
  const end = rocketAt(0, 10, 0, 900, 0, 0, T - 1e-6, {});
  assert.ok(Math.abs(end.x - 900) < 0.1 && Math.abs(end.y) < 0.1, 'down where it was aimed');
});
