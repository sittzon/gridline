import test from 'node:test';
import assert from 'node:assert/strict';
import { leanState } from '../gfx/state.js';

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
