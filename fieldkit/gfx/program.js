import { leanState } from './state.js';
import { Handover } from './handover.js';
// Shader programs: compiled and linked when made, checked on first use, uniform locations cached; and a program
// table started at page load, so the driver compiles it while the page does everything else.
export function compile(gl, type, src) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  return sh;
}
export function checkShader(gl, sh, src) {
  if (gl.getShaderParameter(sh, gl.COMPILE_STATUS)) return;
  const log = gl.getShaderInfoLog(sh);
  console.error(log, '\n', src.split('\n').map((l, i) => `${i + 1}: ${l}`).join('\n'));
  throw new Error('Shader compile failed: ' + log);
}

// Programs are compiled and linked as they're made, but checked only on first use: asking for the status at once
// makes the driver finish each one before the next is even handed over, while checking later lets it work on them
// all together (KHR_parallel_shader_compile, where offered) - a game's ~30 programs were a large part of startup.
// Program.onFirstUse(program): called the first time a program is used (program.name: its key in a makePrograms table)
const FENCE_MOST = 90000;
export class Program {
  // head(src, defines): the full source (a shared #version / precision / common block, then the defines); by default
  // just the defines in front. later: made without a word to the driver; it compiles once start() says so, or at its first use
  constructor(gl, vs, fs, defines = '', head = (src, d) => d + src, later = false) {
    this.gl = gl;
    this.src = [head(vs, defines), head(fs, defines)];
    this.begun = null; this.checked = false;
    this.info = this.inputs = null;   // once learn() has asked: its uniforms ({ name, size, type } each) and vertex inputs ({ name, type, loc })
    this.loc = new Map();
    this.val = new Map();   // the values set through the setters below, by location (see same())
    if (!later) this.start();
  }
  start() {
    if (this.begun) return this;
    const gl = this.gl, p = gl.createProgram();
    this.sh = [compile(gl, gl.VERTEX_SHADER, this.src[0]), compile(gl, gl.FRAGMENT_SHADER, this.src[1])];
    gl.attachShader(p, this.sh[0]); gl.attachShader(p, this.sh[1]);
    gl.linkProgram(p);
    this.begun = p;
    if (!this.tells) { this.fence = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) || null; this.fenceAt = performance.now(); }
    return this;
  }
  get p() { return this.begun || this.start().begun; }
  check() {
    if (this.checked) return;
    const gl = this.gl;
    if (!gl.getProgramParameter(this.p, gl.LINK_STATUS)) {
      if (gl.isContextLost?.()) return;   // (nothing answers then, and nothing is drawn: whoever makes the graphics again makes the programs again)
      checkShader(gl, this.sh[0], this.src[0]); checkShader(gl, this.sh[1], this.src[1]);
      throw new Error('Link failed: ' + gl.getProgramInfoLog(this.p));
    }
    this.checked = true; this.src = null;
  }
  // whether the browser says when a program is compiled (KHR_parallel_shader_compile)
  get tells() { return !!(this.ksc ??= this.gl.getExtension?.('KHR_parallel_shader_compile') || false); }
  // whether the driver has finished compiling and linking it. Where the browser doesn't say (Firefox) a fence behind the link does:
  // asking after that waits for nothing, while asking for the program itself, or for anything else the graphics must answer, stops the page
  // until all that's queued is built - a laptop's page stood still for 33 s so, every program taken for ready at once. (No
  // fence to be had, or none come through in FENCE_MOST: it counts as ready, and using it waits.) A frame that would use one not ready yet blocks until it is,
  // so a page can draw something lighter meanwhile and keep its menus and input live.
  ready() {
    if (this.checked) return true;
    if (!this.begun) return false;
    const gl = this.gl;
    if (this.tells) return !!gl.getProgramParameter(this.p, this.ksc.COMPLETION_STATUS_KHR);
    if (!this.fence) return true;
    if (!gl.isContextLost?.() && performance.now() - this.fenceAt < FENCE_MOST && gl.getSyncParameter(this.fence, gl.SYNC_STATUS) !== gl.SIGNALED) return false;
    gl.deleteSync(this.fence); this.fence = null;
    return true;
  }
  use() {
    if (!this.used) { this.used = true; Program.onFirstUse?.(this); }   // (a game can note it: a first draw is when a driver may build the pipeline)
    if (!this.checked) this.check(); this.gl.useProgram(this.p); return this;
  }
  u(name) {
    if (!this.checked) this.check();
    let l = this.loc.get(name);
    if (l === undefined) { l = this.info && !/\[[1-9]/.test(name) ? null : this.gl.getUniformLocation(this.p, name); this.loc.set(name, l); }   // (one it hasn't got: known without asking once learn() has been)
    return l;
  }
  // Every uniform's place, and the vertex inputs, asked for at once, while the driver has nothing else to do. Where WebGL runs in
  // another process and an answer waits its turn (Safari), asked at the first draw instead they'd wait for whatever was drawn with
  // just before to be built
  learn() {
    if (this.info) return this;
    this.check(); if (!this.checked) return this;
    const gl = this.gl, info = [];
    for (let i = 0, n = gl.getProgramParameter(this.p, gl.ACTIVE_UNIFORMS); i < n; i++) {
      const u = gl.getActiveUniform(this.p, i);
      if (!u) continue;
      info.push(u);
      const l = this.loc.get(u.name) ?? gl.getUniformLocation(this.p, u.name);
      this.loc.set(u.name, l);
      if (u.name.endsWith('[0]')) this.loc.set(u.name.slice(0, -3), l);   // (an array goes by either name)
    }
    this.inputs = [];
    for (let i = 0, n = gl.getProgramParameter(this.p, gl.ACTIVE_ATTRIBUTES); i < n; i++) { const a = gl.getActiveAttrib(this.p, i); if (a) this.inputs.push({ name: a.name, type: a.type, loc: gl.getAttribLocation(this.p, a.name) }); }
    this.info = info;
    return this;
  }
  // A program keeps its uniforms' values, so a setter given the value its uniform already holds makes no GL call: most of
  // a frame's uniform calls had been just that (a game measured ~480 of ~770 a frame), each a trip through the browser's
  // command buffer and validation, and on Direct3D a constant buffer rewritten. The setters must be called with this
  // program in use (as GL requires anyway); a value set on one of its locations some other way, gl.uniform* directly,
  // isn't known here: forget() after doing that (or a location set only directly is never cached at all)
  same(l, v) {   // (a vector: v's numbers against the last ones set, kept as doubles so the comparison is exact)
    let c = this.val.get(l);
    const n = v.length;
    if (c !== undefined && c.length === n) {
      let k = 0;
      while (k < n && c[k] === v[k]) k++;
      if (k === n) return true;
    } else this.val.set(l, c = new Float64Array(n));
    for (let k = 0; k < n; k++) c[k] = v[k];
    return false;
  }
  same2(l, x, y) {
    let c = this.val.get(l);
    if (c !== undefined && c[0] === x && c[1] === y) return true;
    if (c === undefined) this.val.set(l, c = new Float64Array(2));
    c[0] = x; c[1] = y;
    return false;
  }
  same1(l, v) { if (this.val.get(l) === v) return true; this.val.set(l, v); return false; }
  forget() { this.val.clear(); }
  m4(n, v) { const l = this.u(n); if (l && !this.same(l, v)) this.gl.uniformMatrix4fv(l, false, v); return this; }
  v3(n, v) { const l = this.u(n); if (l && !this.same(l, v)) this.gl.uniform3fv(l, v); return this; }
  v4(n, v) { const l = this.u(n); if (l && !this.same(l, v)) this.gl.uniform4fv(l, v); return this; }
  v2(n, x, y) { const l = this.u(n); if (l && !this.same2(l, x, y)) this.gl.uniform2f(l, x, y); return this; }
  f(n, v) { const l = this.u(n); if (l && !this.same1(l, v)) this.gl.uniform1f(l, v); return this; }
  i(n, v) { const l = this.u(n); if (l && !this.same1(l, v)) this.gl.uniform1i(l, v); return this; }
  i2(n, x, y) { const l = this.u(n); if (l && !this.same2(l, x, y)) this.gl.uniform2i(l, x, y); return this; }
}


// A WebGL2 context for rendering into a canvas, with parallel shader compiling asked for where the driver offers it. Asked for
// again on the same canvas (a lost context given back) it's the same object with none of its state.
export function glContext(canvas, attrs = {}) {
  const gl = canvas.getContext('webgl2', { antialias: false, depth: true, stencil: false, alpha: false, powerPreference: 'high-performance', preserveDrawingBuffer: false, ...attrs });
  if (gl) leanState(gl).getExtension('KHR_parallel_shader_compile');   // (what's set already isn't set again: state.js)
  return gl;
}

// table: { name: [vertexSrc, fragmentSrc, defines?] } -> { name: Program }. later(name): true for one the first picture can do
// without: it's handed to the driver by startNext once that is up
export function makePrograms(gl, table, head, later) {
  return Object.fromEntries(Object.entries(table).map(([k, [vs, fs, d]]) => { const p = new Program(gl, vs, fs, d, head, !!later?.(k)); p.name = k; return [k, p]; }));
}

// Hand a program table to the driver at page load (before the socket opens, the map builds, ...) so it compiles
// alongside; the renderer takes the context and programs over with takeEarly(canvas) (null: start afresh). `table` may
// be a function of the context (gl) -> table, for programs only some GPUs use: none compiled where it isn't. lots(gl):
// { first, then, beside } to hand them over in lots as the driver takes them (handover.js), or null for all at once. wait: a promise to hold
// them back until (the context is made at once): a page that may be about to reload.
let early = null;
export function startPrograms(canvas, table, { head, attrs, later, lots, wait = null } = {}) {
  if (early) return;
  const gl = glContext(canvas, attrs);
  if (!gl) return;   // (the renderer reports it)
  const e = early = { canvas, gl, hand: null, programs: null };
  const start = () => { if (early === e) handOver(e, table, { head, later, L: lots?.(gl) || null }); };
  if (wait) wait.then(start, start); else start();
}
function handOver(e, table, { head, later, L }) {
  const gl = e.gl;
  e.programs = makePrograms(gl, typeof table === 'function' ? table(gl) : table, head, L ? () => true : later);
  if (L) {
    const h = e.hand = new Handover(e.programs, L), on = () => early === e && !h.over();
    const frame = () => { if (on()) { h.frame(performance.now()); requestAnimationFrame(frame); } };
    const step = () => { if (!on()) return; h.step(performance.now(), document.hidden); gl.flush(); setTimeout(step, 8); };
    requestAnimationFrame(frame); step();
  }
  gl.flush();
}
// how far the ones the page waits for have come, while they're handed over in lots: { done, all } (else null)
// The page has just done work of its own for so long that it isn't to be taken for the driver's (Handover's `stop`)
export const earlyBusy = () => { if (early?.hand) early.hand.seen = performance.now(); };
export const earlyProgress = () => (early?.hand ? { done: early.hand.done, all: early.hand.first.length } : null);
// every program of a table handed over so far ready (Program.ready): a page can hold its first frame until then rather than
// freeze in it
export function programsReady(programs) {
  for (const k in programs) if (programs[k]?.begun && !programs[k].ready()) return false;
  return true;
}
// the ones left for later handed to the driver in the table's order, at most `most` compiling at a time (called each frame once
// the first picture is up): how many still wait
export function startNext(programs, most = 2) {
  let busy = 0, left = 0;
  for (const k in programs) if (programs[k]?.begun && !programs[k].ready() && ++busy >= most) break;
  for (const k in programs) if (programs[k] && !programs[k].begun) { if (busy < most) { programs[k].start(); busy++; } else left++; }
  return left;
}
// the early table compiled (true with nothing started, or once the renderer took it over). Until then a synchronous
// call on the context (getParameter, a readback, the first texture uploads) waits behind every compile queued: a page
// can hold back whatever starts its renderer until this, and keep its main thread free meanwhile.
export function earlyReady() { return !early || !!early.programs && (early.hand ? early.hand.ready() : programsReady(early.programs)); }
// resolves once earlyReady(), checked every few ms (timers, not frames: a page may be hidden), or after maxMs anyway; handed
// over in lots they're waited for while they still come: given up on after `stall` ms without one, or `most` in all. Resolves with
// { ms, polls, asked: the longest a single look took (Safari's page stands still in one until its graphics answer), late: given up }
export function whenEarlyReady(maxMs = 4000, stall = 40000, most = 90000) {
  const from = performance.now(); let t0 = from, polls = 0, asked = 0;
  const look = () => { const a = performance.now(), r = earlyReady(); polls++; asked = Math.max(asked, performance.now() - a); return r; };
  const late = () => { const now = performance.now(), h = early?.hand; if (early && !early.programs) t0 = now; return h ? now - h.moved > stall || now - h.t0 > most : now - t0 > maxMs; };
  // (a flush each poll: a driver may only get on with queued work, and report it, after one)
  return new Promise((done) => { const end = (gaveUp) => done({ ms: Math.round(performance.now() - from), polls, asked: Math.round(asked), late: gaveUp }), poll = () => (look() ? end(false) : late() ? end(true) : (early?.gl.flush(), setTimeout(poll, 8))); poll(); });
}
export function takeEarly(canvas) { const e = early?.canvas === canvas ? early : null; early = null; return e; }
