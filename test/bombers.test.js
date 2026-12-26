// The bomber raids (shared/bombers.js): a side's formation crossing high toward the enemy, every bomb falling from its
// plane's bay on a steady arc and landing past where anyone can go on the enemy's side, never on a hospital, within the
// side's slot, the same on every client.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMap } from '../shared/mapgen.js';
import { bomberField, bomberRaid, bomberAt, bombAt, raidStart, BOMBERS } from '../shared/bombers.js';

test('each raid flies toward the enemy and lays its carpet past the enemy edge', () => {
  for (const seed of [1337, 99, 18, 20, 42]) {
    const map = createMap(seed), F = bomberField(map, 240);
    let found = 0;
    for (let n = 0; n < 8; n++) for (const team of [0, 1]) {
      const R = bomberRaid(F, team, n);
      if (!R) continue;
      found++;
      assert.deepEqual(bomberRaid(bomberField(map, 240), team, n), R, `${seed}: the same on every client`);
      const enemy = Math.sign(map.hqs[1 - team].x);
      assert.equal(R.dir, enemy, 'it flies toward the enemy');
      assert.ok(R.end + 15 < BOMBERS.every, `${seed}: a raid (${R.end.toFixed(0)} s) fits its slot`);
      assert.equal(R.hits.length, BOMBERS.vic.length * BOMBERS.bombs);
      for (const [x, y, , s] of R.hits) {
        assert.equal(Math.sign(x), enemy, 'on the enemy side');
        assert.ok(Math.abs(x) >= F.hb + BOMBERS.keep, `${seed}: out of anyone's reach (${x.toFixed(0)})`);
        assert.ok(s > 0 && y >= 0);
      }
      // each bomb leaves its plane's bay and comes down steadily to where it lands
      const o = {};
      for (let k = 0; k < BOMBERS.vic.length; k++) for (let j = 0; j < BOMBERS.bombs; j++) {
        const sr = R.rel[k][j], p = bomberAt(R, k, sr, {});
        assert.equal(bombAt(R, k, j, sr - 0.01, o), null, 'in the bay before');
        const b = bombAt(R, k, j, sr + 0.01, o);
        assert.ok(Math.hypot(b.x - p.x, b.y - p.y, b.z - p.z) < 3, 'it leaves from under the plane');
        const h = R.hits.find((q) => q[5] === k && q[6] === j);
        const e = bombAt(R, k, j, h[3] - 0.01, {});
        assert.ok(Math.hypot(e.x - h[0], e.z - h[2]) < 2 && Math.abs(e.y - h[1]) < 3, `${seed}: it comes down where it lands`);
        assert.equal(bombAt(R, k, j, h[3] + 0.01, o), null, 'gone once landed');
      }
      assert.ok(bomberAt(R, 0, -1, {}).gone && bomberAt(R, 5, R.end + 1, {}).gone, 'set out and gone past the far plane');
    }
    assert.ok(found >= 12, `${seed}: most raids find a line (${found})`);
  }
  assert.equal(raidStart(1, 3) - raidStart(0, 3), BOMBERS.every / 2);
});

test('never a bomb on a hospital', () => {
  const map = createMap(1337), spot = { x: 460, z: 0 };
  const F = bomberField(map, 240, (x, z) => Math.hypot(x - spot.x, z - spot.z) < 150);
  for (let n = 0; n < 12; n++) for (const team of [0, 1]) {
    const R = bomberRaid(F, team, n);
    if (R) for (const [x, , z] of R.hits) assert.ok(Math.hypot(x - spot.x, z - spot.z) >= 150);
  }
});
