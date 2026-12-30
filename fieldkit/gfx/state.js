// Calls that would set what is already set, left out. Every WebGL call is a trip through the browser's command buffer -
// in Safari to another process - and a frame drawn pass by pass binds the same textures, programs and vertex arrays again
// and again (a game's phone frame: about 1,370 calls, 230 of them this). leanState(gl) puts filters over the context's own methods:
//   bindTexture        skipped where that unit has that texture; activeTexture is held back until a call needs it
//   useProgram, bindVertexArray, enable / disable, blendFunc(Separate), colorMask, depthMask   skipped when nothing changes
// Everything on the context must go through it (it's the same object, so it does), and calling it again - a context lost and given back,
// all its state gone - starts its knowledge afresh.
const TEXTURE_CALLS = ['texImage2D', 'texImage3D', 'texSubImage2D', 'texSubImage3D', 'texStorage2D', 'texStorage3D', 'compressedTexImage2D', 'compressedTexImage3D', 'compressedTexSubImage2D', 'compressedTexSubImage3D',
  'copyTexImage2D', 'copyTexSubImage2D', 'copyTexSubImage3D', 'generateMipmap', 'texParameterf', 'texParameteri', 'getTexParameter', 'getParameter'];   // (they work on the active unit, or tell of it)
const LEAN = Symbol('lean'), STATE = Symbol('state');
// what the context holds as far as has gone through it: { program, vao, on: Map cap -> boolean, blend, colorMask, fbo (drawn into), viewport,
// unit: the active one, units: [Map target -> texture], gone: the textures and vertex arrays deleted };
// undefined: not known yet
export const stateOf = (gl) => gl[STATE];

export function leanState(gl) {
  if (gl[LEAN]) { gl[LEAN](); return gl; }
  const raw = {}, T0 = gl.TEXTURE0;
  for (const k of ['activeTexture', 'bindTexture', 'deleteTexture', 'useProgram', 'bindVertexArray', 'deleteVertexArray', 'enable', 'disable', 'blendFunc', 'blendFuncSeparate', 'colorMask', 'depthMask', 'bindFramebuffer', 'deleteFramebuffer', 'viewport', ...TEXTURE_CALLS]) if (typeof gl[k] === 'function') raw[k] = gl[k].bind(gl);
  let unit, want, units;   // (undefined: not known yet, so the first call always goes through)
  const S = gl[STATE] = { get unit() { return want; }, get units() { return units; }, gone: new WeakSet() };
  (gl[LEAN] = () => { unit = undefined; want = 0; units = []; Object.assign(S, { program: undefined, vao: undefined, on: new Map(), blend: undefined, colorMask: undefined, depthMask: undefined, fbo: undefined, viewport: undefined }); })();
  const settle = () => { if (unit !== want) { unit = want; raw.activeTexture(T0 + unit); } };
  gl.activeTexture = (t) => { want = t - T0; };
  gl.bindTexture = (target, tex) => {
    const u = units[want] || (units[want] = new Map());
    if (u.get(target) === tex) return;
    settle(); u.set(target, tex); raw.bindTexture(target, tex);
  };
  gl.deleteTexture = (tex) => { if (tex) S.gone.add(tex); for (const u of units) if (u) for (const [k, t] of u) if (t === tex) u.set(k, null); raw.deleteTexture(tex); };   // (a deleted texture leaves its units empty)
  for (const k of TEXTURE_CALLS) if (raw[k]) { const f = raw[k]; gl[k] = (...a) => { settle(); return f(...a); }; }
  gl.useProgram = (p) => { if (p !== S.program) raw.useProgram(S.program = p); };
  gl.bindVertexArray = (v) => { if (v !== S.vao) raw.bindVertexArray(S.vao = v); };
  gl.deleteVertexArray = (v) => { if (v) S.gone.add(v); if (v === S.vao) S.vao = null; raw.deleteVertexArray(v); };
  gl.enable = (c) => { if (S.on.get(c) !== true) { S.on.set(c, true); raw.enable(c); } };
  gl.disable = (c) => { if (S.on.get(c) !== false) { S.on.set(c, false); raw.disable(c); } };
  const once = (k, name, of) => { if (raw[k]) gl[k] = (...a) => { const v = of(a); if (S[name] !== v) { S[name] = v; raw[k](...a); } }; };   // (one value holds the lot)
  once('blendFunc', 'blend', (a) => `${a[0]},${a[1]},${a[0]},${a[1]}`); once('blendFuncSeparate', 'blend', (a) => a.join());
  once('colorMask', 'colorMask', (a) => a.map(Number).join('')); once('depthMask', 'depthMask', (a) => !!a[0]);
  // S.eager: what's drawn so far is handed to the GPU as another target is taken up, so it begins on a frame's first passes while the rest
  // are still being called for (a browser that draws a frame's steps one after another otherwise leaves it waiting for the last call)
  if (raw.bindFramebuffer) gl.bindFramebuffer = (t, f) => { if (t !== gl.READ_FRAMEBUFFER) { if (S.eager && f !== S.fbo && S.fbo !== undefined) gl.flush(); S.fbo = f; } raw.bindFramebuffer(t, f); };   // (told apart, never left out)
  if (raw.deleteFramebuffer) gl.deleteFramebuffer = (f) => { if (f && f === S.fbo) S.fbo = null; raw.deleteFramebuffer(f); };
  if (raw.viewport) gl.viewport = (x, y, w, h) => { S.viewport = [x, y, w, h]; raw.viewport(x, y, w, h); };
  return gl;
}
