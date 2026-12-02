// The archipelago's aircraft carrier (shared/carrier.js): only on archipelago maps; its whole loop over water, out past
// the land beyond the combat area and past where any boat can go; its jets leave the deck and climb away out to sea.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMap } from '../shared/map.js';
import { biomeOf } from '../shared/biomes.js';
import { carrierCourse, carrierJet, CARRIER } from '../shared/carrier.js';
import { farGround } from '../shared/skirt.js';

const islandSeeds = [];
for (let s = 1; s <= 100 && islandSeeds.length < 6; s++) if (biomeOf(s) === 'islands') islandSeeds.push(s);

test('the carrier: archipelago maps only', () => {
  assert.equal(carrierCourse(createMap(1337)), null, 'none in the countryside');
  assert.ok(islandSeeds.length >= 3, `archipelago seeds: ${islandSeeds}`);
});

test('its loop stays out at sea, past the land beyond the combat area', () => {
  for (const seed of islandSeeds) {
    const map = createMap(seed), C = carrierCourse(map), edge = map.half + map.skirt.width;
    assert.ok(C, `${seed}: a carrier`);
    for (let t = 0; t < C.P / CARRIER.speed; t += 1) {
      const o = C.at(t);
      assert.ok(Math.max(Math.abs(o.x), Math.abs(o.z)) - 45 > map.hardBound && Math.max(Math.abs(o.x), Math.abs(o.z)) >= edge + CARRIER.off - 1, `${seed}: ${o.x.toFixed(0)}, ${o.z.toFixed(0)} too near at ${t} s`);
      for (const [dx, dz] of [[0, 0], [o.hx * 150, o.hz * 150], [-o.hx * 150, -o.hz * 150]]) {   // bow, middle, stern
        const g = farGround(map, o.x + dx, o.z + dz);   // (the ground as drawn out there)
        assert.ok(g <= CARRIER.deep, `${seed}: ground ${g.toFixed(1)} under it at ${t} s`);   // (under water: no land through the hull)
      }
    }
  }
});

test('a jet: held on the catapult, shot off it, climbing out to sea', () => {
  const map = createMap(islandSeeds[0]), C = carrierCourse(map), tl = CARRIER.every * 7;
  assert.equal(carrierJet(C, tl - CARRIER.hold - 1), null, 'nothing on the catapult before');
  const held = carrierJet(C, tl - 2), off = carrierJet(C, tl + 3), away = carrierJet(C, tl + 20);
  assert.ok(held && held.speed === 0 && Math.abs(held.y - 19.6) < 0.5, 'waiting on the deck');
  assert.ok(off.speed > 60, `off the bow at ${off.speed.toFixed(0)} m/s`);
  assert.ok(away.y > 150 && away.speed === CARRIER.top, `climbing away (${away.y.toFixed(0)} m up)`);
  assert.ok(Math.abs(away.z) > Math.abs(off.z) || Math.abs(away.x) > Math.abs(off.x), 'away from the map');
  assert.equal(carrierJet(C, tl + CARRIER.fly + 1), null, 'gone');
});
