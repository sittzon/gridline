// The alpine summer maps' paragliders (shared/paragliders.js): a few on every one, each flying a closed loop of thermals
// without a jump, always well over the ground, circling up in a thermal and gliding down to the next.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMap } from '../shared/mapgen.js';
import { biomeOf } from '../shared/biomes.js';
import { drawnGround } from '../shared/skirt.js';
import { gliderFlights, gliderAt, GLIDERS } from '../shared/paragliders.js';

test('paragliders soar from thermal to thermal over every alpine summer map', () => {
  const seeds = [];
  for (let s = 1; s <= 100 && seeds.length < 3; s++) if (biomeOf(s) === 'alpineSummer') seeds.push(s);
  for (const seed of seeds) {
    const map = createMap(seed), F = gliderFlights(map);
    assert.equal(F.length, GLIDERS.n, `${seed}: ${GLIDERS.n} gliders`);
    for (const f of F) {
      let p = gliderAt(f, 0, {}), minClear = Infinity;
      for (let t = 0.25; t <= f.T + 1; t += 0.25) {
        const q = gliderAt(f, t, {});
        const step = Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z) / 0.25;
        assert.ok(step < GLIDERS.v * 1.2, `${seed}: no jump (${step.toFixed(1)} m/s at ${t} s)`);
        minClear = Math.min(minClear, q.y - drawnGround(map, q.x, q.z));
        p = q;
      }
      assert.ok(minClear > 30, `${seed}: over the ground (${minClear.toFixed(0)} m at the lowest)`);
      const turns = f.segs.filter((s) => s.kind === 'turn'), glides = f.segs.filter((s) => s.kind === 'glide');
      assert.ok(turns.every((s) => s.y1 > s.y0) && glides.every((s) => s.y1 < s.y0), `${seed}: up in the thermals, down on the glides`);
    }
  }
  assert.deepEqual(gliderFlights(createMap(18)), [], 'none in the winter');
});
