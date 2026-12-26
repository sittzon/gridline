// The countryside maps' castle (shared/castle.js): on every one, out of reach past the skirt, on a hill an HQ can see,
// clear of the power station, the wind farm and the railway.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMap } from '../shared/mapgen.js';
import { biomeOf } from '../shared/biomes.js';
import { castleSite, CASTLE } from '../shared/castle.js';
import { railwaySite } from '../shared/railway.js';
import { windFarm } from '../shared/turbines.js';
import { plantCovers } from '../shared/plant.js';

test('a castle in sight on every countryside map, clear of the other showpieces', () => {
  const seeds = [];
  for (let s = 1; s <= 100 && seeds.length < 4; s++) if (biomeOf(s) === 'countryside') seeds.push(s);
  for (const seed of seeds) {
    const map = createMap(seed), rail = railwaySite(map), turbines = windFarm(map);
    const Q = castleSite(map, { rail, plant: map.plant, turbines });
    assert.ok(Q, `${seed}: a castle`);
    assert.ok(Math.max(Math.abs(Q.x), Math.abs(Q.z)) - CASTLE.r > map.hardBound + 20, `${seed}: out of reach`);
    const base = Q.y - Q.foot;
    assert.ok(base >= CASTLE.sink && base <= CASTLE.sink + CASTLE.steep + 1, `${seed}: its mound ${base.toFixed(0)} m`);
    assert.ok(Math.abs(Math.atan2(-Q.x, -Q.z) - Math.atan2(-Math.sin(Q.yaw), -Math.cos(Q.yaw))) < 1e-9, `${seed}: its gate toward the middle`);
    if (rail) assert.ok(Math.abs(Q.x - rail.x) >= CASTLE.clear + CASTLE.r, `${seed}: off the railway`);
    if (map.plant) assert.ok(!plantCovers(map.plant, Q.x, Q.z, CASTLE.clear), `${seed}: off the power station`);
    for (const t of turbines) assert.ok(Math.hypot(t.x - Q.x, t.z - Q.z) >= CASTLE.clear + CASTLE.r, `${seed}: off the wind farm`);
  }
  assert.equal(castleSite(createMap(20)), null, 'none in the mountains');
});
