// The alpine summer maps' hot-air balloons (shared/balloons.js): on every one, drifting up the valley without a jump,
// over the land all the way while aloft, high over the battle at the cruise; landed and packed away between flights.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMap } from '../shared/mapgen.js';
import { biomeOf } from '../shared/biomes.js';
import { drawnGround } from '../shared/skirt.js';
import { balloonFlights, balloonAt, BALLOONS } from '../shared/balloons.js';

test('balloons drift up the valley on every alpine summer map', () => {
  const seeds = [];
  for (let s = 1; s <= 100 && seeds.length < 3; s++) if (biomeOf(s) === 'alpineSummer') seeds.push(s);
  for (const seed of seeds) {
    const map = createMap(seed), F = balloonFlights(map), floor = Math.max(...map.hqs.map((h) => map.heightAt(h.x, h.z)));
    assert.equal(F.length, BALLOONS.n, `${seed}: ${BALLOONS.n} balloons`);
    for (const f of F) {
      let p = null, landed = false, high = false;
      for (let t = 0; t < f.T; t += 0.5) {
        const o = balloonAt(f, t, {});
        if (!o) { landed = true; p = null; continue; }
        if (p) assert.ok(Math.hypot(o.x - p.x, o.y - p.y, o.z - p.z) / 0.5 < 12, `${seed}: no jump`);
        if (o.inflate >= 1) assert.ok(o.y - drawnGround(map, o.x, o.z) > -3, `${seed}: over the land`);
        if (o.y > floor + 120) high = true;
        p = o;
      }
      assert.ok(landed && high, `${seed}: high over the battle, and packed away between flights`);
    }
  }
  assert.deepEqual(balloonFlights(createMap(18)), [], 'none in the winter');
});
