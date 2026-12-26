// The Coast base map (shared/levels.js coastLevel; its terrain shared/gen/coast.js, its ruins shared/gen/castle.js):
// cliffs over a rock strip and the sea, the castle and outlook of stone blocks, the two bridges, the harbour's boats for
// both sides, the artillery battery - and that it passes the saved-map check, as maps/coast.glmap must.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { liveMap, KIND } from '../shared/map.js';
import { generateMap } from '../shared/mapgen.js';
import { levelDefinition } from '../shared/levels.js';
import { encodeMap, decodeMap } from '../shared/mapfile.js';
import { saveLevel } from '../tools/save-map.js';

const data = generateMap(levelDefinition('coast-base'));
const map = liveMap(decodeMap(encodeMap(data)));

test('coast: the sea to the north and east, cliffs over a rock strip, the sea running on past the edge', () => {
  assert.equal(map.coast, true);
  assert.ok(map.heightAt(250, -250) < -6, 'open sea off the north-east');
  assert.ok(map.heightAt(-200, 150) > 8, 'land in the south-west');
  // walking out from the clifftop to the sea north of the land: a drop of 10 m or more within 10 m, then the rock strip just over the water
  let x = -200, z = -150, drop = 0;
  for (let k = 0; k < 60; k++, z -= 1) drop = Math.max(drop, map.heightAt(x, z) - map.heightAt(x, z - 8));
  assert.ok(drop > 10, `a cliff on the north coast (${drop.toFixed(1)} m over 8 m)`);
  assert.ok(map.heightAt(900, -900) < 0 && map.heightAt(-200, 900) > 0, 'past the skirt: sea where the edge is sea, land where it is land');
});

test('coast: the castle and the outlook are stone ruins, their bridges stone, no tank through the gates', () => {
  const stone = map.boxes.filter((b) => b.surface === 'castle');
  assert.ok(stone.filter((b) => b.kind === KIND.WALL).length > 400, 'the ruins are destructible blocks');
  assert.ok(stone.every((b) => b.max[1] > b.min[1]), 'every block stands the right way up');
  assert.equal(map.bridges.length, 2);
  assert.ok(map.bridges.every((b) => b.concrete), 'both bridges are stone');
  // the gate's passage through the gatehouse: 3.2 m between its walls (a jeep 2 m wide, a tank 3.5)
  const C = levelDefinition('coast-base').castle, z = C.front.z - 5.5;
  const inGate = stone.filter((b) => b.kind === KIND.WALL && b.min[2] < z && b.max[2] > z && b.max[0] > C.gate - 4 && b.min[0] < C.gate + 4);
  const left = Math.max(...inGate.filter((b) => b.max[0] <= C.gate).map((b) => b.max[0])), right = Math.min(...inGate.filter((b) => b.min[0] >= C.gate).map((b) => b.min[0]));
  assert.ok(right - left > 2.4 && right - left < 3.5, `the gate passage is ${(right - left).toFixed(2)} m`);
});

test('coast: the harbour has both sides\' boats, the battery its guns', () => {
  const boats = map.vehicleSpawns.filter((v) => v.type === 4);
  assert.deepEqual([0, 1].map((t) => boats.filter((v) => v.team === t).length), [2, 2]);
  for (const v of boats) assert.ok(map.heightAt(v.x, v.z) < -0.8, 'each boat afloat');
  // the jetties run out from the cove's beach (the battery's earth banks once filled the cove and left them 4 m stubs)
  for (const j of map.jetties) assert.ok(Math.hypot(j.b[0] - j.a[0], j.b[1] - j.a[1]) > 10 && j.a[0] < 85, `a jetty out from the beach (${j.a.map((v) => v.toFixed(0))} to ${j.b.map((v) => v.toFixed(0))})`);
  assert.equal(map.battery.guns.length, 3);
  assert.equal(map.battery.posts.length, 1);
  for (const g of map.battery.guns) {
    assert.ok(Math.abs(g.y - 0.5 - map.heightAt(g.x, g.z)) < 0.8, 'each gun on its casemate\'s floor');
    const roof = map.queryBoxes(g.x - 0.1, g.y + 5, g.z - 0.1, g.x + 0.1, g.y + 8, g.z + 0.1, []).filter((b) => b.surface === 'bunker');
    assert.ok(roof.length > 0, 'under its casemate\'s roof');
    const ax = -Math.sin(g.yaw), az = -Math.cos(g.yaw);
    assert.ok(map.heightAt(g.x + ax * 60, g.z + az * 60) < 4, 'laid out to sea');
  }
});

test('coast: the outlook can be reached from the sea: a jetty in deep water, a stair up to the top', () => {
  const O = levelDefinition('coast-base').outlook, J = O.landing, L = Math.hypot(J.ax, J.az), ux = J.ax / L, uz = J.az / L;
  const ex = J.x + ux * (J.L - 2), ez = J.z + uz * (J.L - 2);
  const deck = map.queryBoxes(ex - 0.2, 1.3, ez - 0.2, ex + 0.2, 1.6, ez + 0.2, []).filter((b) => b.max[1] > 1.4 && b.max[1] < 1.6);
  assert.ok(deck.length > 0, 'the jetty\'s deck at its end');
  assert.ok(map.heightAt(ex + uz * 4, ez - ux * 4) < -1.3, 'water deep enough for a boat alongside its end');
  // the switchback: every step of every flight stands (a tread at its height, a box or the rock), and the last landing
  // comes out on the stack's top
  for (const f of O.stair.flights) for (let k = 0; k < f.n; k++) {
    const a = (k + 0.5) * f.run, x = f.x + Math.cos(f.dir) * a, z = f.z + Math.sin(f.dir) * a, tread = f.y0 + f.rise * (k + 1);
    const step = map.queryBoxes(x - 0.05, tread - 0.1, z - 0.05, x + 0.05, tread - 0.02, z + 0.05, []).length > 0;
    assert.ok(step || Math.abs(map.heightAt(x, z) - tread) < 0.45, `step ${k} of a flight at ${tread.toFixed(1)} m`);
  }
  const last = O.stair.landings.at(-1), tx = last.x + Math.cos(last.dir) * (last.len + 2.5), tz = last.z + Math.sin(last.dir) * (last.len + 2.5);
  assert.ok(map.heightAt(tx, tz) > last.y - 0.6 && map.heightAt(tx, tz) < last.y + 1.5, 'the stair comes out on the top');
});

test('coast: it passes the saved-map check (server/mapcheck.js: the schema, ids, limits, every flag routable)', () => {
  assert.doesNotThrow(() => saveLevel('coast-base', 'coast'));
});
