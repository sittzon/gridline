// The archipelago's sailing regatta (shared/regatta.js): on every archipelago map, out of reach in deep water between
// the carriers' lane and the wind farm; each yacht sails round the course without a jump.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMap } from '../shared/mapgen.js';
import { biomeOf } from '../shared/biomes.js';
import { drawnGround } from '../shared/skirt.js';
import { carrierCourses } from '../shared/carrier.js';
import { regattaCourse, yachtAt, REGATTA } from '../shared/regatta.js';

test('a regatta out at sea on every archipelago map', () => {
  const seeds = [];
  for (let s = 1; s <= 100 && seeds.length < 3; s++) if (biomeOf(s) === 'islands') seeds.push(s);
  for (const seed of seeds) {
    const map = createMap(seed), Q = regattaCourse(map), C = carrierCourses(map)[0];
    assert.ok(Q, `${seed}: a regatta`);
    for (let i = 0; i < Q.yachts.length; i++) {
      let p = yachtAt(Q, i, 0, {});
      for (let t = 0.5; t < Q.len / REGATTA.speed; t += 0.5) {
        const q = yachtAt(Q, i, t, {});
        assert.ok(Math.hypot(q.x - p.x, q.z - p.z) / 0.5 < REGATTA.speed * 1.4, `${seed}: no jump`);
        assert.ok(Math.abs(q.z) > map.hardBound && Math.abs(q.z - C.side * C.D) > 60, `${seed}: out of reach, off the carriers' lane`);
        assert.ok(drawnGround(map, q.x, q.z) < 0, `${seed}: afloat`);
        p = q;
      }
    }
  }
  assert.equal(regattaCourse(createMap(1337)), null, 'none on the countryside');
});
