// The desert maps' oil refinery (shared/refinery.js): on every desert map and no other, out past the combat area away
// from the HQs; solid, its colliders in the live map; its flare's tip over its stack.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMap } from '../shared/map.js';
import { biomeOf } from '../shared/biomes.js';
import { refinerySite, REFINERY } from '../shared/refinery.js';

const desert = [];
for (let s = 1; s <= 100 && desert.length < 6; s++) if (biomeOf(s) === 'desert') desert.push(s);

test('the refinery: desert maps only', () => {
  assert.equal(refinerySite(createMap(1337)), null, 'none in the countryside');
  assert.equal(refinerySite(createMap(18)), null, 'none in the mountains');
});

test('it stands out past the combat area and is solid', () => {
  for (const seed of desert) {
    const map = createMap(seed), Q = map.refinery;
    assert.ok(Q, `${seed}: a refinery`);
    for (const p of Q.parts) {
      const r = p.kind === 'rack' ? 11 : p.kind === 'heater' ? Math.hypot(p.L, p.D) / 2 : p.kind === 'flare' ? 3 : p.r;
      assert.ok(Math.abs(p.z) - r > map.playBound + 60, `${seed}: its ${p.kind} out past the line (${(Math.abs(p.z) - r).toFixed(0)})`);
    }
    const fl = Q.parts.find((p) => p.kind === 'flare');
    assert.ok(Math.hypot(Q.flame[0] - fl.x, Q.flame[2] - fl.z) < 0.01 && Q.flame[1] > fl.y + REFINERY.FLARE, `${seed}: the flame over the flare's tip`);
    // a shot at a column from the combat area's line stops on it
    const c = Q.parts.find((p) => p.kind === 'column'), s = Math.sign(c.z);
    const hit = map.raycast(c.x, c.y + 20, s * map.playBound, 0, 0, s, 400);
    assert.ok(hit.box?.refinery || hit.box?.showpiece, `${seed}: a shot hits it (${hit.kind})`);
  }
});
