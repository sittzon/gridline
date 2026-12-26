// The wind farms on the horizon (shared/turbines.js): on the countryside (the side away from the power station, on the
// land past the skirt) and the archipelago (offshore, behind the carriers' line), out of anyone's reach.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMap } from '../shared/mapgen.js';
import { windFarm, TURBINES } from '../shared/turbines.js';
import { carrierCourses } from '../shared/carrier.js';

test('a wind farm on the countryside, past the skirt opposite the power station', () => {
  for (const seed of [1337, 7]) {
    const map = createMap(seed), f = windFarm(map);
    assert.ok(f.length >= 4, `${seed}: a row of turbines (${f.length})`);
    for (const t of f) {
      assert.ok(Math.abs(t.z) > map.hardBound + TURBINES.R, `${seed}: out of reach, rotor and all (${t.z})`);
      if (map.plant) assert.equal(Math.sign(t.z), -map.plant.side, `${seed}: the other side from the power station`);
      assert.ok(!t.sea && Number.isFinite(t.y));
    }
  }
});

test('offshore on the archipelago, behind the carriers', () => {
  const map = createMap(42), f = windFarm(map), c = carrierCourses(map)[0];
  assert.ok(f.length >= 5);
  for (const t of f) { assert.ok(t.sea && t.y < 0, 'standing in the sea'); assert.ok(Math.abs(t.z) > c.D + 100, 'behind the carrier\'s line'); }
});

test('none in the mountains or the desert', () => {
  assert.equal(windFarm(createMap(18)).length, 0);
  assert.equal(windFarm(createMap('42@desert')).length, 0);
});
