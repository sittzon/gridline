// The desert maps' rocket launch site (shared/rocket.js): on every desert map and no other, out past the combat area on
// the side away from the refinery; solid, its colliders in the live map; its flight climbs away from the map.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMap } from '../shared/mapgen.js';
import { biomeOf } from '../shared/biomes.js';
import { rocketSite, launchPath, ROCKET } from '../shared/rocket.js';

const desert = [];
for (let s = 1; s <= 100 && desert.length < 6; s++) if (biomeOf(s) === 'desert') desert.push(s);

test('the launch site: desert maps only', () => {
  assert.equal(rocketSite(createMap(1337)), null, 'none in the countryside');
  assert.equal(createMap(18).rocket, null, 'none in the mountains');
});

test('it stands out past the combat area, opposite the refinery, and is solid', () => {
  for (const seed of desert) {
    const map = createMap(seed), Q = map.rocket;
    assert.ok(Q, `${seed}: a launch site`);
    if (map.refinery) assert.equal(Q.side, -map.refinery.side, `${seed}: on the other side from the refinery`);
    for (const p of Q.parts) {
      const r = p.kind === 'pad' ? 30 : p.kind === 'bunker' ? 9 : p.kind === 'sphere' ? p.r : 4;
      assert.ok(Math.abs(p.z) - r > map.playBound + 60, `${seed}: its ${p.kind} out past the line (${(Math.abs(p.z) - r).toFixed(0)})`);
    }
    assert.ok(Math.abs(Q.deck[2]) < map.hardBound + 200, `${seed}: within sight`);
    // a shot at the rocket from the combat area's line stops on it
    const [x, y, z] = Q.deck, s = Math.sign(z);
    const hit = map.raycast(x, y + 30, s * map.playBound, 0, 0, s, 400);
    assert.ok(hit.box?.rocket || hit.box?.showpiece, `${seed}: a shot hits it (${hit.kind})`);
  }
});

test('its flight: off the pad straight up, then over downrange, faster all the way', () => {
  let last = launchPath(0);
  assert.equal(last.up, 0);
  for (let t = 1; t <= ROCKET.gone; t += 1) {
    const p = launchPath(t);
    assert.ok(p.up >= last.up && p.down >= last.down && p.v > last.v, `climbing on at ${t} s`);
    last = p;
  }
  assert.ok(launchPath(8).down < 1 && launchPath(8).up > 60, 'straight up while it clears the tower');
  assert.ok(launchPath(60).pitch > 1, 'well over by a minute');
});
