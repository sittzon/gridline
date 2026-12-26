// The destroyed convoy (shared/convoy.js): a column of wrecks on a road in the skirt, past the guard's reach, on the
// ground, the same on every client; none on the archipelago.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMap } from '../shared/mapgen.js';
import { convoySite, CONVOY } from '../shared/convoy.js';

test('a wrecked convoy on a road past the combat area, on the ground', () => {
  let found = 0;
  for (const seed of [99, 6, 3, 20, 25, 1337]) {
    const map = createMap(seed), Q = convoySite(map);
    if (!Q) continue;
    found++;
    assert.deepEqual(convoySite(map), Q, `${seed}: the same every time`);
    assert.ok(Q.cars.length >= CONVOY.n[0] && Q.cars.length <= CONVOY.n[1]);
    assert.ok(Q.team === 0 || Q.team === 1);
    assert.ok(Q.cars.some((c) => c.fire > 0), `${seed}: something still burning`);
    for (const c of Q.cars) {
      const past = Math.max(Math.abs(c.x), Math.abs(c.z)) - map.half;
      assert.ok(past > CONVOY.near - CONVOY.ditch[1] - 1 && past < map.skirt.width, `${seed}: out past the line, in the skirt (${past.toFixed(1)})`);
      if (!c.rolled) assert.ok(Math.abs(c.y + 0.12 - map.heightAt(c.x, c.z)) < 1.2, `${seed}: on the ground`);
      assert.ok(Math.abs(c.pitch) < 0.8 && (c.rolled || Math.abs(c.roll) < 0.8), `${seed}: tilted as the ground is`);
    }
    for (let i = 1; i < Q.cars.length; i++) {
      const a = Q.cars[i - 1], b = Q.cars[i];
      assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > 6, `${seed}: one after another along the road`);
    }
  }
  assert.ok(found >= 4, 'most land maps have one');
  for (const seed of [42, 4]) { const m = createMap(seed); if (m.biome === 'islands') assert.equal(convoySite(m), null, 'none at sea'); }
  // a spot the client finds taken (another showpiece's) keeps it off
  const map = createMap(99), Q = convoySite(map);
  const Q2 = convoySite(map, (x, z) => Math.hypot(x - Q.x, z - Q.z) > 80);
  assert.ok(!Q2 || Q2.cars.every((c) => Math.hypot(c.x - Q.x, c.z - Q.z) > 70));
});
