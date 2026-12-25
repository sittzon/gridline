// A vehicle's hitboxes turn and tilt with the hull as it is drawn (rayVehicle / distToVehicle / hullBoxes in
// shared/vehicles.js; the server keeps the tilt in its lag-compensation history).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { VT, VDEF, createVehicle, seatMuzzle, rayVehicle, distToVehicle, hullBoxes } from '../shared/vehicles.js';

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
  const c = hullBoxes({ x: 0, y: 0, z: 0, yaw: 0 }, VT.TANK, 0, 0.2)[0].pts;
  assert.ok(c[4] > c[1], 'right corner above left');   // (corner 0 is the back left, corner 1 the back right)
});

test('the corners lie on the tilted box, and its middle is inside', () => {
  const v = { x: 3, y: 2, z: -5, yaw: 1.1, type: VT.TANK };
  const c = hullBoxes(v, VT.TANK, -0.3, 0.2)[0].pts;
  for (let k = 0; k < 24; k += 3) assert.ok(distToVehicle(v, c[k], c[k + 1], c[k + 2], -0.3, 0.2) < 1e-9);
  const m = [0, 0, 0];
  for (let k = 0; k < 24; k += 3) for (let i = 0; i < 3; i++) m[i] += c[k + i] / 8;
  assert.equal(distToVehicle(v, m[0], m[1], m[2], -0.3, 0.2), 0);
  const r = rayVehicle(m[0], m[1] + 30, m[2], 0, -1, 0, 60, v.x, v.y, v.z, v.yaw, VT.TANK, -0.3, 0.2);
  assert.ok(r && r.t > 25 && r.t < 30);
});

test('the helicopter: hit on its tail boom and fin (as from behind), missed ahead of its nose and beside the boom', () => {
  const at = (z, y = 1.5, x = -20) => rayVehicle(x, y, z, 1, 0, 0, 50, 0, 0, 0, 0, VT.HELI);   // (yaw 0: ahead is -z)
  assert.equal(at(-4.1), null, 'the old box reached 0.7 m past the nose');
  assert.ok(at(-3, 1.2) && !at(-3, 1.2).rear, 'the nose');
  const boom = at(4, 2.1), fin = at(6.2, 3.5), rotor = at(6.9, 3.0);
  assert.ok(boom && boom.rear, 'the boom'); assert.ok(fin && fin.rear, 'the fin'); assert.ok(rotor, 'the tail rotor');
  assert.equal(at(4, 0.8), null, 'under the boom: open air (the old box was solid there)');
  // a blast beside the fin is near it; one ahead of the nose isn't touching
  assert.ok(distToVehicle({ x: 0, y: 0, z: 0, yaw: 0, type: VT.HELI }, 0, 3, 6.3) === 0);
  assert.ok(distToVehicle({ x: 0, y: 0, z: 0, yaw: 0, type: VT.HELI }, 0, 1.5, -4.2) > 0.4);
});

test('both helicopters\u2019 meshes sit inside their hitboxes give or take a little', async () => {
  const { readModels, floatsOf } = await import('../tools/blender/model-packs.js'), M = readModels(new URL('../public/models', import.meta.url).pathname);
  const boxes = hullBoxes({ x: 0, y: 0, z: 0, yaw: 0 }, VT.HELI);
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const b of boxes) for (let k = 0; k < 24; k++) { lo[k % 3] = Math.min(lo[k % 3], b.pts[k]); hi[k % 3] = Math.max(hi[k % 3], b.pts[k]); }
  for (const p of ['ah', 'ahb']) {
    const m = M.meshes[`${p}_body`], d = M.data(`${p}_body`), S = floatsOf(m), V = new Float32Array(Uint8Array.from(d.v).buffer);   // (mesh z is back: the boxes' world z at yaw 0 is too)
    let nose = Infinity; for (let i = 0; i < m.vc; i++) if (Math.abs(V[i * S]) > 0.3) nose = Math.min(nose, V[i * S + 2]);   // (the Kessar's thin probe, 0.9 m out ahead by the middle, isn't its hull)
    assert.ok(Math.abs(nose - lo[2]) < 0.25, `${p}: nose ${nose} vs ${lo[2]}`);
    assert.ok(hi[2] - m.max[2] > 0 && hi[2] - m.max[2] < 0.4, `${p}: tail ${m.max[2]} vs ${hi[2]}`);
  }
});

test('every armed seat has a muzzle on a vehicle without its weapon state yet (just got into: only the snapshot\'s pose)', () => {
  for (const [type, D] of Object.entries(VDEF)) D.seats.forEach((q, seat) => {
    if (q.w < 0) return;
    const v = createVehicle(1, Number(type), 0, 10, 20, 30, 0.5), full = seatMuzzle(v, seat, 0.3, 0.1);
    delete v.w;   // (the attack helicopter's pods read which side fires next from it: it threw in the frame loop)
    assert.deepEqual(seatMuzzle(v, seat, 0.3, 0.1), full, `${D.name} seat ${seat}`);
  });
});
