// The desert maps' bucket-wheel excavator (shared/excavator.js): on every desert map, out of reach past the skirt
// behind the HQ the solar tower isn't behind, clear of the refinery and launch site; its slew and wheel smooth on the
// clock, the slew within its bounds.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMap } from '../shared/mapgen.js';
import { biomeOf } from '../shared/biomes.js';
import { excavatorSite, excavatorPose, EXCAVATOR } from '../shared/excavator.js';
import { solarSite } from '../shared/solar.js';
import { refineryCovers } from '../shared/refinery.js';
import { rocketCovers } from '../shared/rocket.js';

test('an excavator past the edge of every desert map', () => {
  const seeds = [];
  for (let s = 1; s <= 100 && seeds.length < 4; s++) if (biomeOf(s) === 'desert') seeds.push(s);
  for (const seed of seeds) {
    const map = createMap(seed), Q = excavatorSite(map), S = solarSite(map);
    assert.ok(Q, `${seed}: an excavator`);
    assert.ok(Math.abs(Q.x) - EXCAVATOR.r > map.hardBound + 50, `${seed}: out of reach`);
    if (S) assert.equal(Q.side, -S.side, `${seed}: the other side from the solar tower`);
    if (map.refinery) assert.ok(!refineryCovers(map.refinery, Q.x, Q.z, EXCAVATOR.r), `${seed}: off the refinery`);
    if (map.rocket) assert.ok(!rocketCovers(map.rocket, Q.x, Q.z, EXCAVATOR.r), `${seed}: off the launch site`);
  }
  assert.equal(excavatorSite(createMap(1337)), null, 'none on the countryside');
});

test('it slews to and fro within its bounds, smoothly, the wheel turning', () => {
  let p = excavatorPose(0, {}), lo = Infinity, hi = -Infinity;
  for (let t = 0.5; t < 2 * EXCAVATOR.sweep + 1; t += 0.5) {
    const q = excavatorPose(t, {});
    assert.ok(Math.abs(q.slew - p.slew) < 0.02, `smooth slew at ${t} s`);
    assert.ok(q.wheel > p.wheel, 'the wheel turning');
    lo = Math.min(lo, q.slew); hi = Math.max(hi, q.slew); p = q;
  }
  assert.ok(lo >= -EXCAVATOR.slew - 1e-9 && hi <= EXCAVATOR.slew + 1e-9 && hi - lo > EXCAVATOR.slew * 1.9, 'the whole sweep');
});
