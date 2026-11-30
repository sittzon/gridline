// A vehicle's hitbox turns and tilts with the hull as it is drawn (rayVehicle / distToVehicle / hullCorners in
// shared/vehicles.js; the server keeps the tilt in its lag-compensation history).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { VT, VDEF, rayVehicle, distToVehicle, hullCorners } from '../shared/vehicles.js';

const D = VDEF[VT.TANK];

test('a level hull box is unchanged by the tilt arguments', () => {
  const a = rayVehicle(10, 1.2, 0.3, -1, 0, 0, 50, 0, 0, 0, 0.4, VT.TANK);
  const b = rayVehicle(10, 1.2, 0.3, -1, 0, 0, 50, 0, 0, 0, 0.4, VT.TANK, 0, 0);
  assert.ok(a && b); assert.equal(a.t, b.t);
});

test('nose up: a shot just over the level box hits the raised front, and passes over the lowered back', () => {
  const pitch = 0.25, top = D.cy + D.half[1] + 0.3;   // (30 cm over the level box's roof)
  // facing yaw 0 the tank's front is toward -z; shoot across it in x, near the front and near the back
  const front = rayVehicle(-20, top, -D.half[2] * 0.6, 1, 0, 0, 50, 0, 0, 0, 0, VT.TANK, pitch, 0);
  const back = rayVehicle(-20, top, D.half[2] * 0.6, 1, 0, 0, 50, 0, 0, 0, 0, VT.TANK, pitch, 0);
  const level = rayVehicle(-20, top, -D.half[2] * 0.6, 1, 0, 0, 50, 0, 0, 0, 0, VT.TANK);
  assert.ok(front, 'the raised front is hit'); assert.equal(back, null); assert.equal(level, null);
});

test('roll right side up: the right side stands higher', () => {
  const c = hullCorners({ x: 0, y: 0, z: 0, yaw: 0 }, VT.TANK, 0, 0.2);
  assert.ok(c[4] > c[1], 'right corner above left');   // (corner 0 is the back left, corner 1 the back right)
});

test('the corners lie on the tilted box, and its middle is inside', () => {
  const v = { x: 3, y: 2, z: -5, yaw: 1.1, type: VT.TANK };
  const c = hullCorners(v, VT.TANK, -0.3, 0.2);
  for (let k = 0; k < 24; k += 3) assert.ok(distToVehicle(v, c[k], c[k + 1], c[k + 2], -0.3, 0.2) < 1e-9);
  const m = [0, 0, 0];
  for (let k = 0; k < 24; k += 3) for (let i = 0; i < 3; i++) m[i] += c[k + i] / 8;
  assert.equal(distToVehicle(v, m[0], m[1], m[2], -0.3, 0.2), 0);
  const r = rayVehicle(m[0], m[1] + 30, m[2], 0, -1, 0, 60, v.x, v.y, v.z, v.yaw, VT.TANK, -0.3, 0.2);
  assert.ok(r && r.t > 25 && r.t < 30);
});
