// The archipelago's freighter run aground (shared/freighter.js): out past the second carrier's line, away from the
// wind farm, out of anyone's reach.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMap } from '../shared/mapgen.js';
import { freighterSite } from '../shared/freighter.js';
import { windFarm } from '../shared/turbines.js';
import { carrierCourses } from '../shared/carrier.js';

test('a freighter aground on the archipelago, behind the carriers, opposite the wind farm', () => {
  for (const seed of [42, 1, 5]) {
    const map = createMap(seed), F = freighterSite(map), farm = windFarm(map);
    assert.ok(F, `${seed}: a freighter`);
    assert.ok(Math.abs(F.z) > Math.max(...carrierCourses(map).map((c) => c.D)) + 100, `${seed}: behind the carriers' line`);
    if (farm.length) assert.notEqual(Math.sign(F.z), Math.sign(farm[0].z), `${seed}: the other side from the wind farm`);
  }
  assert.equal(freighterSite(createMap(1337)), null, 'none in the countryside');
});
