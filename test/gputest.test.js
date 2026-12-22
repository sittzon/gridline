// The WebGPU test's sums (public/js/gputest.js), from made-up rounds. The page itself needs a GPU (/gputest.html).
import test from 'node:test';
import assert from 'node:assert/strict';
import { sums, judge, BAR } from '../public/js/gputest.js';

test('the WebGPU test: each way against today\'s WebGL, its own API\'s empty frame taken off, however warm the device gets', () => {
  const t = { 'gl.empty': [0.5, 0.2], 'gl.now': [5.5, 4.2], 'gl.blocks': [4.5, 3.2], 'gl.px': [3.5, 3.2], 'gpu.empty': [1.5, 0.6], 'gpu.base': [4.5, 2.6], 'gpu.px': [4.5, 3.6] };
  const rounds = Object.fromEntries(Object.entries(t).map(([k, [one, row]]) => [k, Array.from({ length: 8 }, (_, i) => ({ one: one * (1 + i * 0.05), page: 0.1, row: row * (1 + i * 0.05) }))]));
  const w = sums(rounds), near = (a, b) => assert.ok(Math.abs(a - b) < 0.6, `${a} is not near ${b}`);
  near(w['gpu.base'].net, 3 * 1.175); near(w['gpu.base'].netRow, 2 * 1.175);   // (a promise's wait is no part of the drawing)
  near(w['gpu.base'].saves.by, 2 * 1.175); near(w['gl.blocks'].saves.by, 1.175);
  near(w['gpu.px'].saves.by, 0); assert.equal(w['gl.now'].saves, undefined); assert.equal(w['gl.px'].saves, undefined); assert.equal(w['gpu.empty'].net, undefined);
  // 1 ms over the best WebGL alone but level in a row: no reason for a second renderer, though it saves 2 on today's
  const v = judge(w, { gl: 100, gpu: 90 }); assert.equal(v.best, 'gpu.base'); assert.ok(v.lead < BAR.calls); assert.equal(v.calls, false); assert.equal(v.compile, false);
  assert.equal(judge(w, { gl: 4000, gpu: 1500 }).compile, true);
});
