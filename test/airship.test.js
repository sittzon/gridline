// The airship (shared/airship.js): on the countryside, desert and both alpine biomes' maps, flying a figure 8
// high over the map from the map and the clock alone, far out of reach.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMap } from '../shared/mapgen.js';
import { airshipCourse, airshipAt, AIRSHIP } from '../shared/airship.js';

test('where it flies: a figure 8 high over the map at an even pace, nose first, the same for everyone, always in sight', () => {
  for (const key of [1337, '42@desert', 20, 18]) {
    const map = createMap(key), C = airshipCourse(map);
    assert.ok(C, `${key}: an airship`);
    let prev = airshipAt(C, 0);
    for (let t = 1; t < C.T * 1.1; t += 1) {
      const o = airshipAt(C, t);
      assert.ok(o.y > 200, `${key}: high up`);
      assert.ok(Math.hypot(o.x, o.z) < Math.hypot(AIRSHIP.a, AIRSHIP.b / 2) + AIRSHIP.off + 1, `${key}: over the battlefield, never out of sight`);
      const step = Math.hypot(o.x - prev.x, o.z - prev.z);
      assert.ok(Math.abs(step - AIRSHIP.speed) < 0.3, `${key}: at its pace (${step.toFixed(1)} m/s)`);
      // its nose along the way it moves
      const yaw = Math.atan2(-(o.x - prev.x), -(o.z - prev.z)), dy = Math.abs(((o.yaw - yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
      assert.ok(dy < 0.1, `${key}: nose first`);
      prev = o;
    }
    const a = airshipAt(C, 50), b = airshipAt(C, 50 + C.T);
    assert.ok(Math.hypot(a.x - b.x, a.z - b.z) < 0.01, `${key}: round again after a lap`);
    assert.deepEqual(airshipAt(C, 123.4), airshipAt(airshipCourse(createMap(key)), 123.4), `${key}: the same on every client`);
  }
  assert.equal(airshipCourse(createMap(42)), null, 'not over the archipelago');
});
