// The archipelago's naval duel (shared/warships.js): each side's destroyers on a patrol offshore behind its own HQ, out
// of reach, in deep water clear of the carriers' lanes, the port and the oil rig; their salvos falling round the enemy's
// ships, never on them; the same on every client.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMap } from '../shared/mapgen.js';
import { warshipCourses, shipAt, navalSalvo, WARSHIPS } from '../shared/warships.js';
import { carrierCourses } from '../shared/carrier.js';

test('each side\'s destroyers patrol offshore behind its HQ and trade salvos that always miss', () => {
  const W = WARSHIPS;
  for (const seed of [42, 133, 1, 5, 24]) {
    const map = createMap(seed);
    assert.equal(map.biome, 'islands');
    const Cs = warshipCourses(map), lanes = carrierCourses(map).map((C) => Math.abs(C.D));
    assert.ok(Cs && Cs[0] && Cs[1], `${seed}: both sides have a patrol`);
    for (const C of Cs) {
      assert.equal(C.side, Math.sign(map.hqs[C.team].x), `${seed}: behind its own HQ`);
      let last = null;
      for (let t = 0; t < C.P / W.speed; t += 3) for (let i = 0; i < W.ships; i++) {
        const o = shipAt(C, i, t);
        assert.ok(Math.abs(o.x) > map.hardBound + 60, `${seed}: out of reach`);
        assert.ok(lanes.every((D) => Math.abs(o.z) < D - W.keep + 1), `${seed}: clear of the carriers`);
        assert.ok(Math.abs(Math.hypot(o.vx, o.vz) - W.speed) < 1e-9);
        if (i === 0 && last) assert.ok(Math.hypot(o.x - last.x, o.z - last.z) < W.speed * 3 + 0.5, `${seed}: no jumps round the oval`);
        if (i === 0) last = { x: o.x, z: o.z };
      }
      const a = shipAt(C, 0, 100), b = shipAt(C, 1, 100);
      assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > 150, 'the two ships apart');
    }
  }
  for (const seed of [1337, 99]) assert.equal(warshipCourses(createMap(seed)), null, 'only on the archipelago');
  for (let n = 0; n < 40; n++) for (const team of [0, 1]) {
    const S = navalSalvo(team, n, 42);
    assert.ok(S.ship >= 0 && S.ship < W.ships && S.target >= 0 && S.target < W.ships);
    for (let k = 0; k < S.at.length; k++) {
      const r = Math.hypot(...S.off[k]);
      assert.ok(r >= W.near - 1e-9 && r <= W.spread + 1e-9, 'round the target, never on it');
      assert.ok(Math.abs(S.t[k] - S.at[k] - W.flight) < 1e-9);
    }
  }
  assert.deepEqual(navalSalvo(1, 7, 42), navalSalvo(1, 7, 42));
});
