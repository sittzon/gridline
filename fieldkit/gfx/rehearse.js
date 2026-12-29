import { stateOf } from './state.js';
// The scene's draws tried out ahead of time on a target of another kind. On Metal (every Apple device, in Safari and in
// Chrome) a program is built again for each kind of target it's drawn into, blending and vertex layout with it, at its first draw
// there: a game's first frame with MSAA took 2.7-3.2 s on an M1-class Mac and 4-5 s on an iPhone and an iPad, once a build of the game.
// Drawing with each program alone beforehand left 1.3 s of it, since how a thing is drawn is part of it too. So: while there's
// nothing going on (a menu, a deploy screen), watch() a frame's own draws into the scene, and each of a kind not met yet is drawn
// once more, three corners of it, into a few texels with that many samples - `most` a frame, so the page stays alive - until a run of
// frames has brought nothing new (done). What was built before is known to the driver, and costs nothing.
//   const r = new Rehearsal(gl, 4, gl.RGBA16F); each frame: r.watch(sceneFbo); ...the scene's draws...; if (r.end()) switch to 4 samples
// While the game is on, watch(scene, false) builds nothing: it notes what's new (`due`), with all a draw needs, for the frames of a calm
// moment to build (a view from high over a deploy map shows little of what play draws, and dead with a camera to watch isn't one).
//   r.coverage: whether the next draws will have SAMPLE_ALPHA_TO_COVERAGE there (it isn't on without samples)
//   vao.layout (a number or a string set on it by whoever makes it): tells two vertex layouts drawn with one program apart
const COUNT = { drawArrays: 2, drawElements: 1, drawArraysInstanced: 2, drawElementsInstanced: 1 };   // (which argument)
const QUIET = 45, REST = 2;   // (frames; REST: left alone after one that built something, so the page answers in between)
let ids = 0; const idOf = new WeakMap(), id = (o) => { if (!o) return 0; let n = idOf.get(o); if (!n) idOf.set(o, n = ++ids); return n; };

export class Rehearsal {
  constructor(gl, samples, colour = gl.RGBA8, depth = gl.DEPTH_COMPONENT24, most = 1) {
    Object.assign(this, { gl, samples, most, seen: new Set(), due: [], fresh: 0, quiet: 0, rest: 0, took: 0, drawn: 0, coverage: false, own: null, met: [] });   // (met: the programs drawn with in this frame's rehearsing, WebGL's own)
    const rb = (format) => { const b = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, b); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, format, 4, 4); return b; };
    const was = stateOf(gl).fbo ?? null;
    this.colour = rb(colour); this.depth = rb(depth); this.fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, this.colour); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.depth);
    gl.bindFramebuffer(gl.FRAMEBUFFER, was);
  }
  watch(scene, build = true) {
    const gl = this.gl, S = stateOf(gl);
    this.end(); this.took = 0; this.fresh = 0; this.drawn = 0; this.met.length = 0;
    if (build) { if (this.rest-- > 0) return; while (this.due.length && this.took < this.most) this.again(this.due.shift()); }
    this.own = {};
    for (const k in COUNT) {
      const f = gl[k]; this.own[k] = Object.hasOwn(gl, k) ? f : null;
      gl[k] = (...a) => {
        f.apply(gl, a);
        if (S.fbo !== scene) return;
        this.drawn++;
        if (build && this.took >= this.most) return;
        const cover = this.coverage && !S.on.get(gl.SAMPLE_ALPHA_TO_COVERAGE), key = `${id(S.program)}:${S.vao?.layout ?? 0}:${S.on.get(gl.BLEND) ? S.blend : 0}:${S.colorMask}:${this.coverage}:${a[0]}`;
        if (this.seen.has(key)) return;
        this.seen.add(key); this.fresh++;
        if (!build) {
          const args = [...a]; args[COUNT[k]] = Math.min(a[COUNT[k]], 3); if (k.endsWith('Instanced')) args[args.length - 1] = 1;
          this.due.push({ key, k, args, cover, program: S.program, vao: S.vao, on: !!S.on.get(gl.BLEND), blend: S.blend, mask: S.colorMask, units: S.units.map((u) => u && [...u]) });
          return;
        }
        this.took++; this.met.push(S.program);
        const vp = S.viewport;
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo); gl.viewport(0, 0, 4, 4); if (cover) gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE);
        a[COUNT[k]] = Math.min(a[COUNT[k]], 3); if (k.endsWith('Instanced')) a[a.length - 1] = 1;
        f.apply(gl, a);
        if (cover) gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE); gl.bindFramebuffer(gl.FRAMEBUFFER, scene); if (vp) gl.viewport(...vp);
      };
    }
  }
  // a draw noted earlier, into the few texels; the state it found is put back
  again(d) {
    const gl = this.gl, S = stateOf(gl), was = { program: S.program, vao: S.vao, on: !!S.on.get(gl.BLEND), blend: S.blend, mask: S.colorMask }, { fbo, viewport: vp, unit } = S, kept = [];
    if (d.vao && S.gone.has(d.vao)) { this.seen.delete(d.key); return; }   // (its mesh went meanwhile: noted again when the next is drawn)
    const set = (q) => { gl.useProgram(q.program); gl.bindVertexArray(q.vao); gl[q.on ? 'enable' : 'disable'](gl.BLEND); if (q.blend) gl.blendFuncSeparate(...q.blend.split(',').map(Number)); if (q.mask) gl.colorMask(...[...q.mask].map((c) => c === '1')); };
    d.units.forEach((u, i) => { for (const [target, t] of u || []) { if (t && S.gone.has(t)) continue; kept.push([i, target, S.units[i]?.get(target) ?? null]); gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(target, t); } });
    set(d); gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo); gl.viewport(0, 0, 4, 4); if (d.cover) gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    gl[d.k](...d.args); this.took++; this.met.push(d.program);
    if (d.cover) gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    for (const [i, target, t] of kept) { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(target, t); }
    set(was); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindFramebuffer(gl.FRAMEBUFFER, fbo ?? null); if (vp) gl.viewport(...vp);
  }
  // the frame's watch over; true once QUIET frames that drew something have brought nothing new and none is due (whole: a view that shows
  // all there is to show; one that doesn't is no sign that nothing's left)
  end(whole = true) {
    if (!this.own) return false;
    for (const k in this.own) if (this.own[k]) this.gl[k] = this.own[k]; else delete this.gl[k];
    this.own = null; this.coverage = false;
    if (this.took) this.rest = REST;
    if (whole && this.fresh) this.quiet = 0; else if (whole && this.drawn && !this.took) this.quiet++;
    return !this.due.length && this.quiet >= QUIET;
  }
  free() { this.end(); const gl = this.gl; gl.deleteFramebuffer(this.fbo); gl.deleteRenderbuffer(this.colour); gl.deleteRenderbuffer(this.depth); }
}
