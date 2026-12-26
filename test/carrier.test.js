// The archipelago's aircraft carrier (shared/carrier.js): only on archipelago maps; its whole loop over water, well past
// the combat area's line; its jets leave the deck and climb away out to sea.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMap } from '../shared/mapgen.js';
import { biomeOf } from '../shared/biomes.js';
import { carrierAt, carrierCourses, carrierJet, CARRIER } from '../shared/carrier.js';
import { farGround } from '../shared/skirt.js';

const islandSeeds = [];
for (let s = 1; s <= 100 && islandSeeds.length < 6; s++) if (biomeOf(s) === 'islands') islandSeeds.push(s);

test('the carrier: archipelago maps only', () => {
  assert.deepEqual(carrierCourses(createMap(1337)), [], 'none in the countryside');
  assert.ok(islandSeeds.length >= 3, `archipelago seeds: ${islandSeeds}`);
});

test('both lines out at sea, past the combat area\'s line', () => {
  for (const seed of islandSeeds) {
    const map = createMap(seed), Cs = carrierCourses(map), edge = map.half + map.skirt.width;
    assert.equal(Cs.length, 2, `${seed}: two carriers`);
    assert.equal(Cs[0].side, -Cs[1].side, `${seed}: one each side of the map`);
    for (const C of Cs)
    for (let t = 0; t < C.T; t += 1) {
      const o = carrierAt(C, t);
      assert.ok(Math.max(Math.abs(o.x), Math.abs(o.z)) - 45 > map.playBound + 40 && Math.max(Math.abs(o.x), Math.abs(o.z)) >= edge + CARRIER.off - 1, `${seed}: ${o.x.toFixed(0)}, ${o.z.toFixed(0)} too near at ${t} s`);
      for (const [dx, dz] of [[0, 0], [o.hx * 150, o.hz * 150], [-o.hx * 150, -o.hz * 150]]) {   // bow, middle, stern
        const g = farGround(map, o.x + dx, o.z + dz);   // (the ground as drawn out there)
        assert.ok(g <= CARRIER.deep, `${seed}: ground ${g.toFixed(1)} under it at ${t} s`);   // (under water: no land through the hull)
      }
    }
  }
});

test('it passes close, in view most of the time; out of sight it comes round', () => {
  const map = createMap(islandSeeds[0]), C = carrierCourses(map)[1];
  let near = 0;
  for (let t = 0; t < C.T; t += 1) {
    const o = carrierAt(C, t);
    if (Math.abs(o.x) <= CARRIER.seen) near++;
    else assert.ok(Math.abs(o.x) - 160 - map.hardBound > 1000, `hurrying only ~1 km past anyone (${o.x.toFixed(0)})`);
  }
  assert.ok(near / C.T > 0.85, `in view ${(100 * near / C.T).toFixed(0)}% of the time`);
  const a = carrierAt(C, C.T - 0.5), b = carrierAt(C, C.T + 0.5);   // (where it comes round: far past any camera's far plane, 1500 m)
  for (const o of [a, b]) if (Math.abs(o.x) > CARRIER.X - 50) assert.ok(Math.abs(o.x) - 160 - map.hardBound > 1500);
});

test('the two are in view together most of the time', () => {
  const Cs = carrierCourses(createMap(islandSeeds[0]));
  let both = 0;
  for (let t = 0; t < Cs[0].T; t += 1) if (Cs.every((C) => Math.abs(carrierAt(C, t).x) <= CARRIER.seen)) both++;
  assert.ok(both / Cs[0].T > 0.75, `both in view ${(100 * both / Cs[0].T).toFixed(0)}% of the time`);
});

test('a jet: held on the catapult, shot off it, climbing out to sea', () => {
  const map = createMap(islandSeeds[0]), C = carrierCourses(map)[1], tl = CARRIER.every * 7 - C.jetOff;
  assert.equal(carrierJet(C, tl - CARRIER.hold - 1), null, 'nothing on the catapult before');
  const held = carrierJet(C, tl - 2), off = carrierJet(C, tl + 3), away = carrierJet(C, tl + 20);
  assert.ok(held && held.speed === 0 && Math.abs(held.y - 19.6) < 0.5, 'waiting on the deck');
  assert.ok(off.speed > 60, `off the bow at ${off.speed.toFixed(0)} m/s`);
  assert.ok(away.y > 150 && away.speed === CARRIER.top, `climbing away (${away.y.toFixed(0)} m up)`);
  assert.ok(Math.abs(away.z) > Math.abs(off.z) || Math.abs(away.x) > Math.abs(off.x), 'away from the map');
  assert.equal(carrierJet(C, tl + CARRIER.fly + 1), null, 'gone');
});

test('the carriers are solid on the server: a vehicle inside one is wrecked, shots stop at the hull', async () => {
  const { Game } = await import('../server/game.js');
  const { HIT } = await import('../shared/protocol.js');
  const g = new Game({ seed: 42, bots: 0, log: () => {}, weather: 'clear' });   // (42: its nearer carrier's hull is within reach, 380 m out)
  assert.equal(g.carrierBoxes().length, 8, 'two carriers, four solid parts each');
  // a moment when the nearer one is abreast of the map
  const near = (C) => C.D === Math.min(...g.carrierList.map((q) => q.D));
  for (let k = 0; k < 400 && Math.abs(carrierAt(g.carrierList.find(near), g.tick / 20).x) > 150; k++) g.tick += 20;
  const boxes = g.carrierBoxes(), i0 = g.carrierList.findIndex(near) * 4;
  // a shot fired at the first carrier's hull from the combat area's line stops on it
  const hull = boxes[i0], cx = (hull[0] + hull[3]) / 2, s = Math.sign(hull[2] + hull[5]), cz = s > 0 ? hull[2] + 10 : hull[5] - 10;   // (10 m inside its near side: within reach)
  const o = [cx, 8, s * g.map.playBound], dir = [0, 0, s];
  const res = g.traceShot({ id: 250, team: 0 }, o, dir, 800, g.tick);
  assert.equal(res.kind, HIT.BOX, 'a hit');
  assert.ok(Math.abs(res.z - (s > 0 ? hull[2] : hull[5])) < 0.01, `on its near side (${res.z.toFixed(1)})`);
  // a vehicle put inside it is wrecked on the next tick
  const v = g.vehicles.find((q) => q.alive && !q.hidden);
  Object.assign(v, { x: cx, y: 6, z: cz, vx: 0, vy: 0, vz: 0 });
  assert.ok(Math.abs(cz) < g.map.hardBound, 'a place it could get to');
  g.update();
  assert.ok(!g.vehicles[v.id].alive || g.vehicles[v.id] !== v, 'wrecked');
});
