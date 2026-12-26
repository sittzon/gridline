// The desert maps' solar power tower (shared/solar.js): on every one, out of reach past the skirt behind an HQ, its
// heliostats clear of the refinery and the launch site, each mirror turned to send the sun up to the receiver.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMap } from '../shared/mapgen.js';
import { biomeOf } from '../shared/biomes.js';
import { solarSite, heliostatNormal, SOLAR } from '../shared/solar.js';
import { refineryCovers } from '../shared/refinery.js';
import { rocketCovers } from '../shared/rocket.js';

test('a solar tower on every desert map, its field clear of the other showpieces', () => {
  const seeds = [];
  for (let s = 1; s <= 100 && seeds.length < 4; s++) if (biomeOf(s) === 'desert') seeds.push(s);
  for (const seed of seeds) {
    const map = createMap(seed);
    const avoid = (x, z, p) => (map.refinery && refineryCovers(map.refinery, x, z, p)) || (map.rocket && rocketCovers(map.rocket, x, z, p));
    const Q = solarSite(map, avoid);
    assert.ok(Q, `${seed}: a solar tower`);
    assert.ok(Math.abs(Q.x) > map.hardBound + 100, `${seed}: out of reach`);
    assert.equal(Math.sign(Q.x), Q.side, `${seed}: behind an HQ (on an x side)`);
    const n = Q.mirrors.length / 3;
    assert.ok(n > 400, `${seed}: ${n} heliostats`);
    for (let i = 0; i < Q.mirrors.length; i += 3) {
      const x = Q.mirrors[i], z = Q.mirrors[i + 2];
      assert.ok(Math.abs(x) > map.hardBound, `${seed}: a mirror past the guard's line`);
      assert.ok(!avoid(x, z, SOLAR.keep - 1), `${seed}: a mirror on another showpiece`);
    }
  }
  assert.equal(solarSite(createMap(1337)), null, 'none on the countryside');
});

test('a heliostat reflects the sun onto the receiver, and stows face up at night', () => {
  const sun = [0.3, 0.8, -0.52], l = Math.hypot(...sun); for (let i = 0; i < 3; i++) sun[i] /= l;
  const p = [120, 4, 60], r = [0, 123, 0], n = heliostatNormal(...p, ...r, sun);
  // the reflection of the sun's ray about n points at the receiver
  const d = [-sun[0], -sun[1], -sun[2]], k = 2 * (d[0] * n[0] + d[1] * n[1] + d[2] * n[2]);
  const ref = [d[0] - k * n[0], d[1] - k * n[1], d[2] - k * n[2]];
  const to = [r[0] - p[0], r[1] - p[1], r[2] - p[2]], tl = Math.hypot(...to);
  assert.ok(ref[0] * to[0] / tl + ref[1] * to[1] / tl + ref[2] * to[2] / tl > 0.9999, 'onto the receiver');
  assert.deepEqual(heliostatNormal(...p, ...r, [0.6, -0.2, 0.77]), [0, 1, 0]);
});
