// Calls that would set what is already set, left out. Every WebGL call is a trip through the browser's command buffer -
// in Safari to another process - and a frame drawn pass by pass binds the same textures, programs and vertex arrays again
// and again (a game's phone frame: about 1,370 calls, 230 of them this). leanState(gl) puts filters over the context's own methods:
//   bindTexture        skipped where that unit has that texture; activeTexture is held back until a call needs it
//   useProgram, bindVertexArray, enable / disable   skipped when nothing changes
// Everything on the context must go through it (it's the same object, so it does), and calling it again - a context lost and given back,
// all its state gone - starts its knowledge afresh.
const TEXTURE_CALLS = ['texImage2D', 'texImage3D', 'texSubImage2D', 'texSubImage3D', 'texStorage2D', 'texStorage3D', 'compressedTexImage2D', 'compressedTexImage3D', 'compressedTexSubImage2D', 'compressedTexSubImage3D',
  'copyTexImage2D', 'copyTexSubImage2D', 'copyTexSubImage3D', 'generateMipmap', 'texParameterf', 'texParameteri', 'getTexParameter', 'getParameter'];   // (they work on the active unit, or tell of it)
const LEAN = Symbol('lean');

export function leanState(gl) {
  if (gl[LEAN]) { gl[LEAN](); return gl; }
  const raw = {}, T0 = gl.TEXTURE0;
  for (const k of ['activeTexture', 'bindTexture', 'deleteTexture', 'useProgram', 'bindVertexArray', 'deleteVertexArray', 'enable', 'disable', ...TEXTURE_CALLS]) if (typeof gl[k] === 'function') raw[k] = gl[k].bind(gl);
  let unit, want, units, program, vao, on;   // (undefined: not known yet, so the first call always goes through)
  (gl[LEAN] = () => { unit = undefined; want = 0; units = []; program = vao = undefined; on = new Map(); })();
  const settle = () => { if (unit !== want) { unit = want; raw.activeTexture(T0 + unit); } };
  gl.activeTexture = (t) => { want = t - T0; };
  gl.bindTexture = (target, tex) => {
    const u = units[want] || (units[want] = new Map());
    if (u.get(target) === tex) return;
    settle(); u.set(target, tex); raw.bindTexture(target, tex);
  };
  gl.deleteTexture = (tex) => { for (const u of units) if (u) for (const [k, t] of u) if (t === tex) u.set(k, null); raw.deleteTexture(tex); };   // (a deleted texture leaves its units empty)
  for (const k of TEXTURE_CALLS) if (raw[k]) { const f = raw[k]; gl[k] = (...a) => { settle(); return f(...a); }; }
  gl.useProgram = (p) => { if (p !== program) raw.useProgram(program = p); };
  gl.bindVertexArray = (v) => { if (v !== vao) raw.bindVertexArray(vao = v); };
  gl.deleteVertexArray = (v) => { if (v === vao) vao = null; raw.deleteVertexArray(v); };
  gl.enable = (c) => { if (on.get(c) !== true) { on.set(c, true); raw.enable(c); } };
  gl.disable = (c) => { if (on.get(c) !== false) { on.set(c, false); raw.disable(c); } };
  return gl;
}
