import test from 'node:test';
import assert from 'node:assert/strict';
import { leanState, stateOf } from '../gfx/state.js';
import { Rehearsal } from '../gfx/rehearse.js';

// a context that notes its calls and keeps the state they leave
function context() {
  const S = { unit: 0, tex: {}, vao: null, program: null, on: new Set(), calls: [] }, note = (k) => (...a) => { S.calls.push(k); return a; };
  return { S, TEXTURE0: 100, TEXTURE_2D: 1, TEXTURE_2D_ARRAY: 2,
    activeTexture: (t) => { S.calls.push('activeTexture'); S.unit = t - 100; }, bindTexture: (k, t) => { S.calls.push('bindTexture'); S.tex[S.unit + ':' + k] = t; },
    deleteTexture: (t) => { S.calls.push('deleteTexture'); for (const k in S.tex) if (S.tex[k] === t) S.tex[k] = null; }, texImage2D: (...a) => { S.calls.push('texImage2D'); S.wrote = S.tex[S.unit + ':1']; return a.length; }, getParameter: () => S.unit,
    useProgram: (p) => { S.calls.push('useProgram'); S.program = p; }, bindVertexArray: (v) => { S.calls.push('bindVertexArray'); S.vao = v; }, deleteVertexArray: (v) => { S.calls.push('deleteVertexArray'); if (S.vao === v) S.vao = null; },
    enable: (c) => { S.calls.push('enable'); S.on.add(c); }, disable: (c) => { S.calls.push('disable'); S.on.delete(c); }, drawArrays: note('drawArrays') };
}

test('leanState: the same state as without it whatever is asked for, in fewer calls', () => {
  const a = context(), b = context(); leanState(a);
  let seed = 5; const R = (n) => (seed = (seed * 48271) % 2147483647) % n, T = Array.from({ length: 5 }, (_, i) => ({ t: i })), V = Array.from({ length: 4 }, (_, i) => ({ v: i }));
  for (let i = 0; i < 20000; i++) {
    const k = R(12), x = R(4), t = R(9) ? T[R(5)] : null, v = R(9) ? V[R(4)] : null, target = 1 + (R(5) ? 0 : 1);
    for (const g of [a, b]) {
      if (k < 3) g.activeTexture(100 + x); else if (k < 6) g.bindTexture(target, t); else if (k === 6) g.bindVertexArray(v); else if (k === 7) g.useProgram(v); else if (k === 8) g[x & 1 ? 'enable' : 'disable'](x >> 1);
      else if (k === 9 && R.n !== i) g.texImage2D(1, 2, 3); else if (k === 10 && !(i % 7)) g.deleteTexture(T[x]); else if (k === 11 && !(i % 5)) g.deleteVertexArray(V[x]);
    }
    for (const key of Object.keys(b.S.tex)) assert.equal(a.S.tex[key] ?? null, b.S.tex[key] ?? null, `step ${i}: unit ${key}`);
    assert.equal(a.S.vao, b.S.vao); assert.equal(a.S.program, b.S.program); assert.deepEqual([...a.S.on].sort(), [...b.S.on].sort()); assert.equal(a.S.wrote, b.S.wrote, 'a picture went into the texture asked for');
    if (k === 1) assert.equal(a.getParameter(), b.getParameter());
  }
  assert.ok(a.S.calls.length < b.S.calls.length * 0.75, `${a.S.calls.length} of ${b.S.calls.length}`);
});

test('leanState: a context given back after a loss is asked for everything again', () => {
  const g = context(); leanState(g); g.enable(3); g.bindVertexArray('v'); g.useProgram('p'); g.activeTexture(102); g.bindTexture(1, 't');
  const n = g.S.calls.length; g.enable(3); g.bindVertexArray('v'); g.useProgram('p'); g.bindTexture(1, 't'); assert.equal(g.S.calls.length, n);
  Object.assign(g.S, { unit: 0, tex: {}, vao: null, program: null, on: new Set() });   // (lost: as new)
  assert.equal(leanState(g), g); g.enable(3); g.bindVertexArray('v'); g.useProgram('p'); g.activeTexture(102); g.bindTexture(1, 't');
  assert.deepEqual([g.S.vao, g.S.program, g.S.tex['2:1'], g.S.on.has(3)], ['v', 'p', 't', true]);
});

test('stateOf: what the context holds, as it was set', () => {
  const g = Object.assign(context(), { BLEND: 7, FRAMEBUFFER: 40, READ_FRAMEBUFFER: 41, DRAW_FRAMEBUFFER: 42, bindFramebuffer(t, f) { g.S.calls.push('bindFramebuffer'); }, deleteFramebuffer() {}, viewport() {}, blendFunc() { g.S.calls.push('blendFunc'); }, blendFuncSeparate() { g.S.calls.push('blendFuncSeparate'); }, colorMask() { g.S.calls.push('colorMask'); }, depthMask() {} });
  leanState(g); const S = stateOf(g);
  g.blendFunc(1, 2); g.blendFuncSeparate(1, 2, 1, 2); g.blendFuncSeparate(1, 2, 0, 1); g.blendFunc(1, 2);
  assert.deepEqual(g.S.calls, ['blendFunc', 'blendFuncSeparate', 'blendFunc'], 'the same blending said another way is left out');
  g.bindFramebuffer(40, 'scene'); g.bindFramebuffer(41, 'other'); assert.equal(S.fbo, 'scene', 'one only read from is not drawn into');
  g.bindFramebuffer(42, 'target'); g.viewport(0, 0, 8, 6); g.enable(7); g.colorMask(true, true, true, false);
  assert.deepEqual([S.fbo, S.viewport, S.on.get(7), S.colorMask], ['target', [0, 0, 8, 6], true, '1110']);
  g.deleteFramebuffer('target'); assert.equal(S.fbo, null);
});

test('Rehearsal: each kind of draw into the scene once more into its own target, one a frame, and done once nothing new comes', () => {
  const drawn = [], g = Object.assign(context(), { TRIANGLES: 4, BLEND: 7, SAMPLE_ALPHA_TO_COVERAGE: 9, RGBA8: 11, DEPTH_COMPONENT24: 12, FRAMEBUFFER: 40, RENDERBUFFER: 43, READ_FRAMEBUFFER: 41, DRAW_FRAMEBUFFER: 42, COLOR_ATTACHMENT0: 44, DEPTH_ATTACHMENT: 45,
    fbo: null, vp: null, bindFramebuffer(t, f) { g.fbo = f; }, deleteFramebuffer() {}, viewport: (...v) => { g.vp = v; }, blendFuncSeparate() {}, blendFunc() {}, createRenderbuffer: () => ({}), bindRenderbuffer() {}, renderbufferStorageMultisample() {}, createFramebuffer: () => 'warm', framebufferRenderbuffer() {}, deleteRenderbuffer() {} });
  const proto = { drawArrays(...a) { drawn.push([g.fbo, String(g.vp), g.S.program?.n, g.S.on.has(9), ...a]); }, drawElementsInstanced(...a) { drawn.push([g.fbo, String(g.vp), g.S.program?.n, g.S.on.has(9), ...a]); } };
  delete g.drawArrays; Object.setPrototypeOf(g, { ...proto, drawElements() {}, drawArraysInstanced() {} });
  leanState(g); const r = new Rehearsal(g, 4), box = { n: 'box' }, tree = { n: 'tree' }, A = { layout: 24 }, B = { layout: 112 };
  assert.equal(g.fbo, null, 'the target bound before is back');
  let done = false, frames = 0;
  const met = [], frame = () => { frames++; g.bindFramebuffer(40, 'shadow'); r.watch('scene'); g.useProgram(tree); g.drawArrays(4, 0, 30); g.bindFramebuffer(40, 'scene'); g.viewport(0, 0, 800, 600);
    g.useProgram(box); g.bindVertexArray(A); g.drawElementsInstanced(4, 36, 1, 0, 50); g.drawElementsInstanced(4, 36, 1, 0, 9); g.bindVertexArray(B); g.drawElementsInstanced(4, 18, 1, 0, 2); g.useProgram(tree); r.coverage = true; g.drawArrays(4, 0, 300); r.coverage = false; g.enable(7); g.useProgram(box); g.drawArrays(4, 0, 2); g.disable(7); done = r.end(); };
  while (!done && frames < 200) { frame(); met.push(...r.met.map((p) => p.n)); }
  assert.deepEqual(met, ['box', 'box', 'tree', 'box'], 'and it tells which programs it drew with, frame by frame');
  const warm = drawn.filter((d) => d[0] === 'warm');
  assert.deepEqual(warm.map((d) => d.slice(2)), [['box', false, 4, 3, 1, 0, 1], ['box', false, 4, 3, 1, 0, 1], ['tree', true, 4, 0, 3], ['box', false, 4, 0, 2]], 'three corners and one instance of each kind, coverage on where it will be');
  assert.ok(warm.every((d) => d[1] === '0,0,4,4')); assert.ok(done && frames > 50 && frames < 80, String(frames));
  const scene = drawn.filter((d) => d[0] === 'scene'); assert.equal(scene.length, frames * 5, 'the scene itself drawn as ever'); assert.ok(scene.every((d) => d[1] === '0,0,800,600' && !d[3]));
  assert.ok(!Object.hasOwn(g, 'drawArrays'), 'the context\'s own calls are back'); r.free();
});
