import test from 'node:test';
import assert from 'node:assert/strict';
import { Program, makePrograms, programsReady, startNext } from '../gfx/program.js';

// a context that only notes what it's asked, its programs compiled once `done` says so
function context() {
  const calls = [], done = new Set(); let n = 0;
  const g = { VERTEX_SHADER: 1, FRAGMENT_SHADER: 2, LINK_STATUS: 3, calls, done, last: null,
    createShader: (type) => ({ type }), shaderSource(sh, src) { sh.src = src; }, compileShader() {}, attachShader(p, sh) { (p.src ||= []).push(sh.src); }, createProgram: () => ({ n: ++n }), linkProgram(p) { calls.push(p); },
    getExtension: () => ({ COMPLETION_STATUS_KHR: 4 }), getProgramParameter: (p, what) => (what === 4 ? done.has(p) : true), useProgram(p) { g.last = p; } };
  return g;
}

test('a program left for later is handed over when told to, or at its first use, and only once', () => {
  const g = context(), head = (src, d) => `#version 300 es\n${d}${src}`;
  const now = new Program(g, 'v', 'f', '#define A\n', head), later = new Program(g, 'v', 'f', '', head, true);
  assert.equal(g.calls.length, 1, 'the one alone'); assert.deepEqual(now.p.src, ['#version 300 es\n#define A\nv', '#version 300 es\n#define A\nf']);
  assert.equal(later.begun, null); assert.equal(later.ready(), false, 'one not handed over is not ready');
  assert.equal(later.start().start(), later); assert.equal(g.calls.length, 2); assert.equal(later.ready(), false); g.done.add(later.p); assert.equal(later.ready(), true);
  const used = new Program(g, 'v', 'f', '', head, true); used.use(); assert.equal(g.calls.length, 3); assert.equal(g.last, used.p, 'made for whoever uses it before its turn'); used.use(); assert.equal(g.calls.length, 3);
});

test('makePrograms leaves out what the first picture can do without; startNext hands it over a few at a time', () => {
  const g = context(), T = Object.fromEntries(['a', 'b', 'c', 'd', 'e', 'f'].map((k) => [k, [k, k]]));
  const P = makePrograms(g, T, undefined, (k) => k > 'b');
  assert.equal(P.c.name, 'c'); assert.deepEqual(Object.values(P).map((p) => !!p.begun), [true, true, false, false, false, false]);
  assert.equal(programsReady(P), false); g.done.add(P.a.p).add(P.b.p); assert.equal(programsReady(P), true, 'what waits its turn holds nothing up');
  assert.equal(startNext(P, 2), 2); assert.deepEqual([!!P.c.begun, !!P.d.begun, !!P.e.begun], [true, true, false], 'in the table\'s order');
  assert.equal(startNext(P, 2), 2, 'both still compiling: none more'); assert.equal(P.e.begun, null);
  g.done.add(P.c.p); assert.equal(startNext(P, 2), 1); assert.ok(P.e.begun); assert.equal(P.f.begun, null);
  g.done.add(P.d.p).add(P.e.p); assert.equal(startNext(P, 2), 0); assert.ok(P.f.begun); assert.equal(g.calls.length, 6);
});

test('learn asks for every uniform and vertex input once; after it nothing is asked again, not even what the program has not got', () => {
  const g = context(); let asked = 0;
  const U = [{ name: 'uA', size: 1, type: 5 }, { name: 'uL[0]', size: 4, type: 6 }];
  Object.assign(g, { ACTIVE_UNIFORMS: 7, ACTIVE_ATTRIBUTES: 8, getProgramParameter: (p, what) => (what === 7 ? 2 : what === 8 ? 1 : true), getActiveUniform: (p, i) => U[i],
    getActiveAttrib: () => ({ name: 'aPos', type: 9 }), getAttribLocation: () => 3, getUniformLocation: (p, name) => { asked++; return /^u(A|L(\[[0-3]\])?)$/.test(name) ? { name } : null; } });
  const p = new Program(g, 'v', 'f').learn();
  assert.equal(asked, 2); assert.deepEqual(p.info, U); assert.deepEqual(p.inputs, [{ name: 'aPos', type: 9, loc: 3 }]);
  assert.equal(p.u('uA').name, 'uA'); assert.equal(p.u('uL'), p.u('uL[0]')); assert.equal(p.u('uGone'), null); assert.equal(asked, 2);
  assert.equal(p.u('uL[2]').name, 'uL[2]'); p.u('uL[2]'); assert.equal(asked, 3, 'a later element of an array: asked for, once');
  p.learn(); assert.equal(asked, 3);
  const lost = new Program(Object.assign(context(), { getProgramParameter: () => null, getShaderParameter: () => null, isContextLost: () => true }), 'v', 'f');
  assert.equal(lost.learn().info, null, 'the context lost meanwhile: no complaint about the shaders');
});
