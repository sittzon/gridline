// The audio core's steering of running voices: told only what has changed, and never left on a value it shouldn't have.
import test from 'node:test';
import assert from 'node:assert/strict';
import { steer, steerTo, placeAt, AudioCore } from '../audio/core.js';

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

test('setListener: nothing told to a context that is not running (it would keep it all), everything once it is', () => {
  const told = [], p = (name) => ({ setValueAtTime: (v) => told.push([name, v]) }), listener = Object.fromEntries(['positionX', 'positionY', 'positionZ', 'forwardX', 'forwardY', 'forwardZ', 'upX', 'upY', 'upZ'].map((n) => [n, p(n)]));
  const core = new AudioCore(); core.ctx = { state: 'suspended', currentTime: 0, listener };
  for (let i = 0; i < 100; i++) core.setListener(i, 2, 3, 0);
  assert.equal(told.length, 0); assert.equal(core.listener.x, 99, 'where it is is known all the same');
  core.ctx.state = 'running'; core.setListener(5, 2, 3, 0);
  assert.deepEqual(told.find(([n]) => n === 'positionX'), ['positionX', 5]); assert.deepEqual(told.find(([n]) => n === 'upY'), ['upY', 1]);
  const n = told.length; core.setListener(6, 2, 3, 0); assert.equal(told.length, n + 5, 'upright: once');
  core.offline = true; core.ctx.state = 'suspended'; core.setListener(7, 2, 3, 0); assert.equal(told.length, n + 10, 'an offline rendering is laid out before it runs');
});

test('init: the noises are made a little at a time, silent till they are in; at once for an offline rendering and for the next context', async () => {
  const node = () => new Proxy({ connect: (x) => x }, { get: (t, k) => t[k] ?? (t[k] = { value: 0 }) });
  class Ctx {
    constructor() { this.sampleRate = 48000; this.state = 'running'; this.currentTime = 0; }
    createBuffer(c, n) { const d = Array.from({ length: c }, () => new Float32Array(n)); return { getChannelData: (i) => d[i] }; }
    close() { return Promise.resolve(); }
  }
  for (const k of ['Gain', 'DynamicsCompressor', 'BiquadFilter', 'Convolver', 'Delay']) Ctx.prototype[`create${k}`] = node;
  class Game extends AudioCore { ready() { this.up = (this.up || 0) + 1; assert.ok(this.noise && this.brown && this.reverb.buffer, 'the ambience starts on noises that are there'); } }
  const was = globalThis.window; globalThis.window = { AudioContext: Ctx };
  try {
    const a = new Game(); a.init();
    assert.equal(a._live(), false); assert.equal(a.up, undefined); assert.ok(a.mix, 'music may join already');
    for (let i = 0; i < 400 && !a.made; i++) await new Promise((r) => setTimeout(r, 5));
    assert.equal(a._live(), true); assert.equal(a.up, 1); assert.ok(Math.abs(a.noise.getChannelData(0).at(-1)) > 0, 'to the end');
    const kept = a.noise; a.rebuild(); assert.equal(a._live(), true, 'a context made again in a fight has them at once'); assert.equal(a.noise, kept); assert.equal(a.up, 2);
    const b = new Game(); b.init(); b.rebuild(); for (let i = 0; i < 400 && !b.made; i++) await new Promise((r) => setTimeout(r, 5));
    await new Promise((r) => setTimeout(r, 60)); assert.equal(b.up, 1, 'one given up on half-way starts nothing');
    const c = new Game(); c.init(new Ctx()); assert.equal(c._live(), true); assert.equal(c.up, 1);
  } finally { if (was === undefined) delete globalThis.window; else globalThis.window = was; }
});
