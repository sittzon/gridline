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
export class Program {
  // head(src, defines): the full source (a shared #version / precision / common block, then the defines); by default
  // just the defines in front
  constructor(gl, vs, fs, defines = '', head = (src, d) => d + src) {
    this.gl = gl;
    const p = gl.createProgram();
    this.src = [head(vs, defines), head(fs, defines)];
    this.sh = [compile(gl, gl.VERTEX_SHADER, this.src[0]), compile(gl, gl.FRAGMENT_SHADER, this.src[1])];
    gl.attachShader(p, this.sh[0]); gl.attachShader(p, this.sh[1]);
    gl.linkProgram(p);
    this.p = p; this.checked = false;
    this.loc = new Map();
  }
  check() {
    if (this.checked) return;
    const gl = this.gl;
    if (!gl.getProgramParameter(this.p, gl.LINK_STATUS)) {
      checkShader(gl, this.sh[0], this.src[0]); checkShader(gl, this.sh[1], this.src[1]);
      throw new Error('Link failed: ' + gl.getProgramInfoLog(this.p));
    }
    this.checked = true; this.src = null;
  }
  // whether the driver has finished compiling and linking it (KHR_parallel_shader_compile; without the extension a
  // program counts as ready: using it just waits for it). A frame that would use one not ready yet blocks until it is,
  // so a page can draw something lighter meanwhile and keep its menus and input live.
  ready() {
    if (this.checked) return true;
    const ext = (this.ksc ??= this.gl.getExtension('KHR_parallel_shader_compile') || false);
    return !ext || !!this.gl.getProgramParameter(this.p, ext.COMPLETION_STATUS_KHR);
  }
  use() {
    if (!this.used) { this.used = true; Program.onFirstUse?.(this); }   // (a game can note it: a first draw is when a driver may build the pipeline)
    if (!this.checked) this.check(); this.gl.useProgram(this.p); return this;
  }
  u(name) {
    if (!this.checked) this.check();
    let l = this.loc.get(name);
    if (l === undefined) { l = this.gl.getUniformLocation(this.p, name); this.loc.set(name, l); }
    return l;
  }
  m4(n, v) { const l = this.u(n); if (l) this.gl.uniformMatrix4fv(l, false, v); return this; }
  v3(n, v) { const l = this.u(n); if (l) this.gl.uniform3fv(l, v); return this; }
  v4(n, v) { const l = this.u(n); if (l) this.gl.uniform4fv(l, v); return this; }
  v2(n, x, y) { const l = this.u(n); if (l) this.gl.uniform2f(l, x, y); return this; }
  f(n, v) { const l = this.u(n); if (l) this.gl.uniform1f(l, v); return this; }
  i(n, v) { const l = this.u(n); if (l) this.gl.uniform1i(l, v); return this; }
  i2(n, x, y) { const l = this.u(n); if (l) this.gl.uniform2i(l, x, y); return this; }
}


// A WebGL2 context for rendering into a canvas, with parallel shader compiling asked for where the driver offers it.
export function glContext(canvas, attrs = {}) {
  const gl = canvas.getContext('webgl2', { antialias: false, depth: true, stencil: false, alpha: false, powerPreference: 'high-performance', preserveDrawingBuffer: false, ...attrs });
  if (gl) gl.getExtension('KHR_parallel_shader_compile');
  return gl;
}

// table: { name: [vertexSrc, fragmentSrc, defines?] } -> { name: Program }
export function makePrograms(gl, table, head) {
  return Object.fromEntries(Object.entries(table).map(([k, [vs, fs, d]]) => { const p = new Program(gl, vs, fs, d, head); p.name = k; return [k, p]; }));
}

// Hand a program table to the driver at page load (before the socket opens, the map builds, ...) so it compiles
// alongside; the renderer takes the context and programs over with takeEarly(canvas) (null: start afresh). `table` may
// be a function of the context (gl) -> table, for programs only some GPUs use: none compiled where it isn't.
let early = null;
export function startPrograms(canvas, table, { head, attrs } = {}) {
  if (early) return;
  const gl = glContext(canvas, attrs);
  if (!gl) return;   // (the renderer reports it)
  early = { canvas, gl, programs: makePrograms(gl, typeof table === 'function' ? table(gl) : table, head) };
  gl.flush();
}
// every program of a table ready (Program.ready): a page can hold its first frame until then rather than freeze in it
export function programsReady(programs) {
  for (const k in programs) if (programs[k] && !programs[k].ready()) return false;
  return true;
}
// the early table compiled (true with nothing started, or once the renderer took it over). Until then a synchronous
// call on the context (getParameter, a readback, the first texture uploads) waits behind every compile queued: a page
// can hold back whatever starts its renderer until this, and keep its main thread free meanwhile.
export function earlyReady() { return !early || programsReady(early.programs); }
// resolves once earlyReady(), checked every few ms (timers, not frames: a page may be hidden), or after maxMs anyway
export function whenEarlyReady(maxMs = 4000) {
  const t0 = performance.now();
  // (a flush each poll: a driver may only get on with queued work, and report it, after one)
  return new Promise((done) => { const poll = () => (earlyReady() || performance.now() - t0 > maxMs ? done() : (early?.gl.flush(), setTimeout(poll, 8))); poll(); });
}
export function takeEarly(canvas) { const e = early?.canvas === canvas ? early : null; early = null; return e; }
