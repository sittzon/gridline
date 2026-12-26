// The archipelago's offshore oil platform (shared/oilrig.js): on every archipelago map, out of reach past the skirt in
// open water behind the HQ the container port isn't behind, its flare out over the sea away from the map.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMap } from '../shared/mapgen.js';
import { biomeOf } from '../shared/biomes.js';
import { drawnGround } from '../shared/skirt.js';
import { oilrigSite, OILRIG } from '../shared/oilrig.js';
import { portSite } from '../shared/port.js';

test('an oil platform in open water on every archipelago map', () => {
  const seeds = [];
  for (let s = 1; s <= 100 && seeds.length < 4; s++) if (biomeOf(s) === 'islands') seeds.push(s);
  for (const seed of seeds) {
    const map = createMap(seed), Q = oilrigSite(map), P = portSite(map);
    assert.ok(Q, `${seed}: a platform`);
    assert.ok(Math.abs(Q.x) - OILRIG.r > map.hardBound + 100, `${seed}: out of reach`);
    if (P) assert.equal(Q.side, -P.side, `${seed}: the other side from the port`);
    for (let a = 0; a < 8; a++) { const x = Q.x + Math.cos(a) * 40, z = Q.z + Math.sin(a) * 40; assert.ok(drawnGround(map, x, z) < 0, `${seed}: in the sea`); }
    assert.ok(Math.abs(Q.flare[0]) > Math.abs(Q.x) + 50 && Q.flare[1] > 40, `${seed}: the flare out over the sea, away from the map`);
  }
  assert.equal(oilrigSite(createMap(1337)), null, 'none on the countryside');
});
