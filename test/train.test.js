// The armoured train's railway (shared/map.js RAIL): a seeded countryside or desert map that draws one gets a line
// along the front, edge to edge, held to its grade, its track in breakable pieces (explosives only), kept off the HQs
// and the flag squares, carried on past the edge; the classic map, the archipelago and the alps get none.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMap, RAIL } from '../shared/map.js';

test('the railway: a graded line along the front, its track in breakable pieces', () => {
  for (const seed of [2024, 44, 43]) {
    const map = createMap(seed), [rw] = map.railways || [];
    assert.ok(rw, `${seed}: a railway`);
    const P = rw.pts, mid = (map.hqs[0].x + map.hqs[1].x) / 2;
    assert.ok(P[0][2] < -map.half && P[P.length - 1][2] > map.half, `${seed}: edge to edge`);
    for (let i = 1; i < P.length; i++) {
      const run = Math.hypot(P[i][0] - P[i - 1][0], P[i][2] - P[i - 1][2]);
      if (Math.abs(P[i][2]) < map.playBound) assert.ok(Math.abs(P[i][1] - P[i - 1][1]) <= run * (RAIL.grade + 0.002), `${seed}: within its grade at ${i}`);
    }
    for (const [x, , z] of P) {
      if (Math.abs(z) > map.playBound) continue;
      assert.ok(Math.abs(x - mid) < RAIL.off + RAIL.wander + 5, `${seed}: near the front's line`);
      for (const h of map.hqs) assert.ok(Math.hypot(x - h.x, z - h.z) >= RAIL.hq - 1e-6, `${seed}: off the HQs`);
    }
    assert.ok(rw.pieces.length >= Math.floor((P.length - 1) / (RAIL.piece / RAIL.step)), 'its track in pieces');
    for (const id of rw.pieces) { const b = map.boxes[id]; assert.ok(b.rocketOnly && b.destructible && b.ghost, 'explosives only'); }
    assert.ok(map.skirt.rails?.length === 2, `${seed}: carried on past the edge both ways`);
  }
  for (const seed of [1337, 42, 18, 20, 7]) assert.equal(createMap(seed).railways, undefined, `${seed}: none`);
});
