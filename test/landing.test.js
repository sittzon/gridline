// The archipelago's amphibious landings (shared/landing.js): each side's craft running in from its own side to an
// outlying island past the square, grounding in shallow water off its beach, the troops ashore on dry land, backing
// off and out again within the side's slot, clear of the carriers' lanes; none on land maps.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMap } from '../shared/mapgen.js';
import { drawnGround } from '../shared/skirt.js';
import { carrierCourses } from '../shared/carrier.js';
import { landingSites, craftAt, troopAt, craftTimes, waveTime, waveStart, LANDING } from '../shared/landing.js';

test('each side lands on an island past the edge, from its own side', () => {
  let both = 0;
  for (const seed of [42, 133, 8, 5, 1]) {
    const map = createMap(seed), lanes = carrierCourses(map).map((C) => C.side * C.D), sites = landingSites(map, lanes);
    assert.ok(sites[0] && sites[1], `${seed}: both sides land`);
    if (sites[0].cx === sites[1].cx) both++;
    for (const S of sites) {
      assert.equal(S.side, Math.sign(map.hqs[S.team].x), 'from its own side');
      assert.ok(waveTime(S) < LANDING.every, `${seed}: a wave (${waveTime(S).toFixed(0)} s) fits its slot`);
      assert.ok(Math.abs(S.cz) > map.half, `${seed}: the island lies past the square`);
      for (const b of S.boats) {
        assert.ok(lanes.every((D) => Math.abs(b.z - D) >= LANDING.lane), 'clear of the carriers');
        const g = drawnGround(map, b.bx, b.z, S.mean);
        assert.ok(g < -LANDING.depth + 0.01 && g > -4, `${seed}: grounds in shallow water off the beach (${g.toFixed(1)})`);
      }
    }
  }
  assert.ok(both >= 3, `most maps fight over one island from both ends (${both})`);
  assert.deepEqual(landingSites(createMap(1337), []), [null, null], 'none on land maps');
});

test('a wave: in, ramps down, troops ashore, back off, turn, out and gone', () => {
  const map = createMap(8), S = landingSites(map, carrierCourses(map).map((C) => C.side * C.D))[0];
  for (let k = 0; k < S.boats.length; k++) {
    const b = S.boats[k], T = craftTimes(b), off = k * LANDING.stagger;
    assert.equal(craftAt(S, k, off - 0.1), null, 'not out yet');
    const first = craftAt(S, k, off + 0.1, {});
    assert.ok(Math.abs(first.x) > 1800 && first.stage === 'in', 'sets out far out');
    const beached = craftAt(S, k, off + T[1] + LANDING.ramp + 1, {});
    assert.equal(beached.stage, 'beach'); assert.equal(beached.ramp, 1); assert.ok(Math.abs(beached.x - b.bx) < 1e-6);
    assert.equal(craftAt(S, k, off + T[3] + 1, {}).stage, 'turn');
    assert.equal(craftAt(S, k, off + T[5] + 0.1), null, 'gone');
    let prev = null;
    for (let t = off; t < off + T[5]; t += 0.5) {   // never a jump
      const o = craftAt(S, k, t, {});
      if (prev) assert.ok(Math.hypot(o.x - prev.x, o.z - prev.z) < LANDING.vFar * 0.5 + 0.5, `smooth at ${t}`);
      prev = o;
    }
    for (let j = 0; j < LANDING.troops; j++) {   // the section: ashore on dry land, then gone again
      const q = troopAt(S, k, j, off + T[2], {});
      assert.ok(q, 'ashore while the ramp is down');
      assert.ok(drawnGround(map, q.x, q.z, S.mean) > 0, 'on dry land');
      assert.equal(troopAt(S, k, j, off + T[1]), null, 'still aboard as the ramp starts down');
    }
  }
  assert.equal(waveStart(1, 4) - waveStart(0, 4), LANDING.every / 2);
});
