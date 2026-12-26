// The burning village on the front (shared/village.js): past the north or south edge on the front's line, out of
// anyone's reach, its houses on their own ground; the salvos fall among them in turn, and a house struck burns a while
// and dies down; the same on every client; none on the archipelago.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMap } from '../shared/mapgen.js';
import { villageSite, villageSalvo, villageStart, houseFire, VILLAGE } from '../shared/village.js';

test('a village on the front past the edge, shelled in turn, its struck houses burning a while', () => {
  for (const seed of [1337, 99, 7, 3]) {
    const map = createMap(seed), Q = villageSite(map);
    assert.ok(Q, `${seed}: a village`);
    assert.deepEqual(villageSite(map).houses.map((H) => [H.x, H.z]), Q.houses.map((H) => [H.x, H.z]), `${seed}: the same every time`);
    const mid = (map.hqs[0].x + map.hqs[1].x) / 2;
    assert.ok(Math.abs(Q.x - mid) <= VILLAGE.along && Math.abs(Q.z) > map.half, `${seed}: on the front's line, past the north or south edge`);
    assert.ok(Q.houses.length >= 6 && Q.houses.filter((H) => H.church).length === 1, `${seed}: houses and its church`);
    for (const H of Q.houses) {
      assert.ok(Math.max(Math.abs(H.x), Math.abs(H.z)) - Math.max(H.L, H.D) > map.hardBound, `${seed}: out of anyone's reach`);
      assert.ok(H.rise <= VILLAGE.flat * 1.4, `${seed}: on its own level ground`);
    }
    // salvos in turn, each side's every other; most shells among the houses
    assert.equal(villageStart(1, 0) - villageStart(0, 0), VILLAGE.every);
    let hits = 0, all = 0;
    for (let n = 0; n < 40; n++) for (const team of [0, 1]) for (const s of villageSalvo(Q, team, n)) {
      all++; if (s.house >= 0) hits++;
      assert.ok(s.t >= villageStart(team, n) && s.t < villageStart(team, n) + VILLAGE.every, 'within its turn');
      assert.ok(Math.hypot(s.x - Q.x, s.z - Q.z) < VILLAGE.street / 2 + VILLAGE.wide, 'on the village');
    }
    assert.ok(hits > all * 0.5, `${seed}: most strike the houses`);
    // a struck house takes hold, burns, dies down; nothing burns when no salvo goes but what smoulders from before
    let up = 0, burning = 0;
    for (let t = 0; t < 1500; t += 5) {
      const fs = Q.houses.map((H, i) => houseFire(Q, i, t));
      burning = Math.max(burning, fs.filter((f) => f > 0.3).length);
      up += fs.some((f) => f > 0.9) ? 1 : 0;
      Q.houses.forEach((H, i) => assert.equal(houseFire(Q, i, t, () => false), Q.fires.includes(i) ? 0.22 : 0));
    }
    assert.ok(up > 0 && burning <= Q.houses.length * 0.8, `${seed}: some ablaze, not the whole village (${burning})`);
  }
  assert.equal(villageSite(createMap(42)), null, 'none on the archipelago');
});
