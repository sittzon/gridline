// The audio core's steering of running voices: told only what has changed, and never left on a value it shouldn't have.
import test from 'node:test';
import assert from 'node:assert/strict';
import { steer, steerTo, placeAt } from '../audio/core.js';

const param = () => ({ sent: [], setTargetAtTime(v, t, tau) { this.sent.push([v, t, tau]); } });

test('steer: a setting is sent when it changes, not every frame, and what plays stays within a thousandth of what is asked', () => {
  const p = param();
  for (let i = 0; i < 100; i++) steer(p, 0.5, i / 60, 0.05);
  assert.deepEqual(p.sent, [[0.5, 0, 0.05]], 'once for a hundred frames of the same');
  let worst = 0;
  for (let i = 0; i <= 600; i++) { const v = 100 + i * 0.05; steer(p, v, 2 + i / 60, 0.05); worst = Math.max(worst, Math.abs(p.sent.at(-1)[0] - v) / v); }
  assert.ok(worst <= 1.001e-3, `a slow glide is followed (${worst})`);
  assert.ok(p.sent.length < 400, 'by fewer calls than frames');
  steer(p, 0, 20, 0.05);
  assert.equal(p.sent.at(-1)[0], 0, 'and off is off');
});

test('steerTo and placeAt: a voice is moved when it has moved a centimetre; browsers without the params get setPosition', () => {
  const pan = { positionX: param(), positionY: param(), positionZ: param() };
  steerTo(pan, [1, 2, 3], 0, 0.05); steerTo(pan, [1.005, 2, 3], 1, 0.05); steerTo(pan, [1.02, 2, 3], 2, 0.05);
  assert.deepEqual(pan.positionX.sent.map((q) => q[0]), [1, 1.02]);
  assert.deepEqual(pan.positionZ.sent.map((q) => q[0]), [3, 3]);
  placeAt(pan, [7, 8, 9]);
  assert.deepEqual([pan.positionX.value, pan.positionY.value, pan.positionZ.value], [7, 8, 9]);
  const old = { got: [], setPosition(...q) { this.got.push(q); } };
  placeAt(old, [1, 2, 3]); steerTo(old, [4, 5, 6], 0, 0.05);
  assert.deepEqual(old.got, [[1, 2, 3], [4, 5, 6]]);
});
