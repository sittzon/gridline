// The paradrop raids (shared/paradrop.js): a side's transport crossing high over the battlefield toward the enemy, its
// stick leaving the ramp past the enemy's edge, every jumper coming down out of anyone's reach, the same on every
// client; none on the archipelago.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMap } from '../shared/mapgen.js';
import { paradropField, raid, planeAt, jumperAt, PARADROP } from '../shared/paradrop.js';

test('each raid flies toward the enemy and drops its stick behind the enemy lines', () => {
  for (const seed of [1337, 99, 18, 20]) {
    const map = createMap(seed), F = paradropField(map, 240);
    assert.ok(F, `${seed}: raids on a land map`);
    for (let n = 0; n < 12; n++) for (const team of [0, 1]) {
      const R = raid(F, team, n);
      if (!R) continue;
      assert.deepEqual(raid(paradropField(map, 240), team, n), R, `${seed}: the same on every client`);
      const enemy = Math.sign(map.hqs[1 - team].x);
      assert.equal(R.dir, enemy, 'it flies toward the enemy');
      assert.ok(R.end < PARADROP.every, `${seed}: a raid (${R.end.toFixed(0)} s) fits its slot`);
      for (const [x, y, z, s] of R.land) {
        assert.equal(Math.sign(x), enemy, 'they come down on the enemy side');
        assert.ok(Math.abs(x) > F.hb + PARADROP.keep, `${seed}: out of anyone's reach (${x.toFixed(0)})`);
        assert.ok(s > 0 && y >= 0);
      }
      // the plane is over the ramp's spot as each leaves; each comes down steadily, never under where it lands
      const o = {};
      for (let k = 0; k < PARADROP.n; k++) {
        const p = planeAt(R, R.exit[k], {});
        assert.ok(p.ramp > 0.99, 'the ramp is open');
        const j0 = jumperAt(F, R, k, R.exit[k] + 0.01, o);
        assert.ok(Math.abs(j0.x - p.x) < 2 && Math.abs(j0.y - p.y) < 3, 'it leaves from the ramp');
        let prevY = Infinity;
        for (let s = R.exit[k]; s < R.land[k][3]; s += 1) {
          const j = jumperAt(F, R, k, s, o);
          assert.ok(j.y <= prevY + 1e-9, 'always coming down');
          prevY = j.y;
        }
        assert.equal(jumperAt(F, R, k, R.exit[k] - 0.1, o), null, 'not out before it jumps');
        assert.equal(jumperAt(F, R, k, R.land[k][3] + PARADROP.stay + 0.1, o), null, 'gone a while after landing');
      }
      assert.ok(planeAt(R, -1, {}).gone && planeAt(R, 2 * PARADROP.X / PARADROP.speed + 1, {}).gone, 'set out and gone past the far plane');
    }
  }
  assert.equal(paradropField(createMap(42), 240), null, 'none on the archipelago');
});
