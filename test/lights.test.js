import { test } from 'node:test';
import assert from 'node:assert/strict';
import { selectLights, stampLightGrid } from '../public/js/lights.js';

const cam = { pos: [0, 1.5, 0], yaw: 0, pitch: 0, fov: Math.PI / 3 };
const lamp = (x, z, r = 8) => ({ x, y: 3, z, r, i0: 1, i: 1 });
const flash = (z, r = 7, x = 0) => ({ x, y: 1.5, z, r, i: 5 });

test('the occupied vehicle keeps both lights at the phone cap', () => {
  const beams = [-1, 1].map((x) => ({ ...lamp(x, 100), keep: true, dir: [0, 0, -1] }));
  const other = { ...lamp(0, -40), dir: [0, 0, -1] };
  const lamps = [lamp(0, -5), lamp(0, -11), lamp(0, -25)];
  const flashes = [flash(-9), flash(-9), flash(-9)];
  assert.deepEqual(selectLights([other, ...lamps, ...beams], flashes, 6, cam, 2), [
    ...beams, flashes[2], flashes[1], ...lamps.slice(0, 2),
  ]);
  assert.deepEqual(selectLights([other, ...lamps], flashes, 6, cam, 2), [flashes[2], flashes[1], ...lamps, other]);
});

test('lamps are selected by visible reach, even with the bulb behind the camera', () => {
  const viewLamps = [lamp(0, -19, 20), lamp(0, 3, 14)];
  const outOfView = [lamp(0, 8, 5), lamp(1, 10, 5), lamp(-1, 11, 5)];
  assert.deepEqual(selectLights([...outOfView, ...viewLamps], [], 6, cam, 2), [viewLamps[1], viewLamps[0]]);
  const edge = lamp(12, -10, 1);
  assert.deepEqual(selectLights([edge], [], 6, cam, 0.5), []);
  assert.deepEqual(selectLights([edge], [], 6, cam, 2.5), [edge]);
});

test('firing preserves lamp allocation and repeat updates preserve the original strength', () => {
  const nearby = lamp(0, -4), next = lamp(0, -9), excluded = lamp(0, -13);
  const lamps = [nearby, next, excluded];
  const playerLight = { keep: true }, secondBeam = { keep: true }, shot = flash(-6);
  const candidates = [...lamps, playerLight, secondBeam];
  const first = selectLights(candidates, [], 6, cam, 2);
  const strength = next.i;
  assert.ok(strength > 0 && strength < 1);
  assert.deepEqual(selectLights(candidates, [shot], 6, cam, 2).slice(3), first.slice(2));
  assert.equal(next.i, strength);
  assert.equal(selectLights(lamps, [], 6, cam, 2).length, 3);
  assert.equal(next.i, 1);
});

test('a flash that lights nothing in view is left out; of too many, those whose light comes nearest the eye', () => {
  const behind = [flash(12), flash(40), flash(150, 60)], close = flash(4), beside = flash(-10, 7, 40);
  assert.deepEqual(selectLights([], behind, 12, cam, 2), []);
  assert.deepEqual(selectLights([], [...behind, beside], 12, cam, 1), []);
  assert.deepEqual(selectLights([], [close, ...behind], 12, cam, 2), [close], 'behind him, but its light falls past him into the view');
  const near = flash(-8), blast = flash(-90, 60), far = [flash(-60), flash(-70), flash(-80), flash(-100)];
  assert.deepEqual(selectLights([], [near, blast, ...far], 6, cam, 2), [near, blast], 'the newest had pushed them out');
  assert.equal(selectLights([], [near, blast, ...far], 12, cam, 2).length, 4);
});

test('the light grid trims corner cells and includes everything clamped onto its edge', () => {
  const grid = new Uint32Array(64);
  stampLightGrid(grid, 1, 24, 24, 10, 16);
  assert.equal(grid[0], 0, 'the diagonal corner is outside the light');
  assert.equal(grid[1], 1, 'the neighboring edge touches the light');
  assert.equal(grid[8], 1);
  assert.equal(grid[9], 1);
  stampLightGrid(grid, 2, 160, 160, 20, 16);
  assert.equal(grid[63], 2, 'the last cell covers lights outside the grid');
  stampLightGrid(grid, 4, -100, -100, 5, 16);
  assert.equal(grid[0], 4, 'the first cell also covers lights outside the grid');
});
