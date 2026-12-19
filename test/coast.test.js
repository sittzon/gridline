// The Coast base map (shared/levels.js coastLevel; its terrain shared/gen/coast.js, its ruins shared/gen/castle.js):
// cliffs over a rock strip and the sea, the castle and outlook of stone blocks, the two bridges, the harbour's boats for
// both sides, the artillery battery - and that it passes the saved-map check, as maps/coast.glmap must.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateMap, liveMap, KIND } from '../shared/map.js';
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
  // the gate's passage: 3 m between the gatehouse's towers (a jeep 2 m wide, a tank 3.5)
  const C = levelDefinition('coast-base').castle, z = C.z + C.hz + 0.6;
  const inGate = stone.filter((b) => b.kind === KIND.WALL && b.min[2] < z && b.max[2] > z && b.max[0] > C.gate - 4 && b.min[0] < C.gate + 4);
  const left = Math.max(...inGate.filter((b) => b.max[0] <= C.gate).map((b) => b.max[0])), right = Math.min(...inGate.filter((b) => b.min[0] >= C.gate).map((b) => b.min[0]));
  assert.ok(right - left > 2.4 && right - left < 3.5, `the gate passage is ${(right - left).toFixed(2)} m`);
});

test('coast: the harbour has both sides\' boats, the battery its guns', () => {
  const boats = map.vehicleSpawns.filter((v) => v.type === 4);
  assert.deepEqual([0, 1].map((t) => boats.filter((v) => v.team === t).length), [2, 2]);
  for (const v of boats) assert.ok(map.heightAt(v.x, v.z) < -0.8, 'each boat afloat');
  assert.equal(map.battery.guns.length, 3);
  for (const g of map.battery.guns) assert.ok(Math.abs(g.y - map.heightAt(g.x, g.z)) < 0.3, 'each gun on its pad');
});

test('coast: it passes the saved-map check (server/mapcheck.js: the schema, ids, limits, every flag routable)', () => {
  assert.doesNotThrow(() => saveLevel('coast-base', 'coast'));
});
