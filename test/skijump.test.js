// The alpine winter maps' ski jump (shared/skijump.js): on every one, out of reach past the skirt, the other side from
// the telescope; its track never under the ground, its lip just over the slope, a landing hill falling away below.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMap } from '../shared/mapgen.js';
import { biomeOf } from '../shared/biomes.js';
import { skijumpSite, inrunProfile, SKIJUMP } from '../shared/skijump.js';
import { telescopeSite } from '../shared/telescope.js';

test('a ski jump on every alpine winter map', () => {
  const seeds = [];
  for (let s = 1; s <= 100 && seeds.length < 5; s++) if (biomeOf(s) === 'alpineWinter') seeds.push(s);
  for (const seed of seeds) {
    const map = createMap(seed), T = telescopeSite(map), Q = skijumpSite(map, T);
    assert.ok(Q, `${seed}: a ski jump`);
    assert.ok(Math.max(Math.abs(Q.x), Math.abs(Q.z)) > map.hardBound + 20, `${seed}: out of reach`);
    if (T) assert.notEqual(Q.side, T.side, `${seed}: the other side from the telescope`);
    const h = Q.y - Q.gt;
    assert.ok(h >= SKIJUMP.tower[0] && h <= SKIJUMP.tower[1], `${seed}: its tower ${h.toFixed(0)} m`);
    const lip = Q.legs[Q.legs.length - 1];
    assert.ok(lip.top + 1.2 - lip.g < SKIJUMP.lip + 1 && lip.top + 1.2 - lip.g > 0, `${seed}: its lip just over the slope`);
    for (const L of Q.legs) assert.ok(L.top + 1.2 > L.g, `${seed}: the track over the ground`);
  }
  assert.equal(skijumpSite(createMap(20)), null, 'none in the summer');
});

test('its inrun: steep, then the take-off table flatter', () => {
  const P = inrunProfile();
  for (let i = 1; i < P.length; i++) assert.ok(P[i][1] < P[i - 1][1], 'falling all the way');
  const steep = (P[1][1] - P[0][1]) / (P[1][0] - P[0][0]), table = (P[P.length - 1][1] - P[P.length - 2][1]) / (P[P.length - 1][0] - P[P.length - 2][0]);
  assert.ok(steep < -0.6 && table > -0.25, 'the table flatter than the run');
});
