// Per-pass GPU timing (EXT_disjoint_timer_query_webgl2, where the browser exposes it). mark(name) closes the running
// pass and opens the next; results arrive a few frames later and are smoothed into .ms[name] - a pass's cost when it
// runs. A pass that runs only some frames (a cached shadow map re-cast now and then) costs less a frame than that:
// take() gives each pass's time per frame since the last take(), and the share of frames it ran in. collect() once a
// frame starts the next frame.
export class GpuTimer {
  constructor(gl) {
    this.gl = gl; this.ext = gl.getExtension('EXT_disjoint_timer_query_webgl2'); this.pending = []; this.cur = null; this.ms = {}; this.on = false;
    this.frame = 0; this.lastF = -1; this.frames = 0; this.sum = {}; this.runs = {};
  }
  mark(name) {
    if (!this.ext || !this.on) return;
    const gl = this.gl;
    if (this.cur) { gl.endQuery(this.ext.TIME_ELAPSED_EXT); this.pending.push(this.cur); this.cur = null; }
    if (!name) return;
    const q = gl.createQuery(); gl.beginQuery(this.ext.TIME_ELAPSED_EXT, q); this.cur = { q, name, f: this.frame };
  }
  collect() {
    this.frame++;
    if (!this.ext || (!this.on && !this.pending.length)) return;   // (off: no query to the GPU process every frame)
    const gl = this.gl, disjoint = gl.getParameter(this.ext.GPU_DISJOINT_EXT);
    while (this.pending.length && gl.getQueryParameter(this.pending[0].q, gl.QUERY_RESULT_AVAILABLE)) {
      const { q, name, f } = this.pending.shift();
      if (!disjoint) {
        const v = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6;
        this.ms[name] = this.ms[name] === undefined ? v : this.ms[name] * 0.9 + v * 0.1;
        if (f !== this.lastF) { this.lastF = f; this.frames++; }   // (a frame counts once any of its passes is in)
        this.sum[name] = (this.sum[name] || 0) + v; this.runs[name] = (this.runs[name] || 0) + 1;
      }
      gl.deleteQuery(q);
    }
    if (this.pending.length > 60) { for (const p of this.pending.splice(0, 30)) gl.deleteQuery(p.q); }
  }
  // { frames, perFrame: { pass: ms a frame }, share: { pass: share of frames it ran in } } since the last take()
  take() {
    const n = this.frames, perFrame = {}, share = {};
    if (n) for (const k in this.sum) { perFrame[k] = this.sum[k] / n; share[k] = Math.min(1, this.runs[k] / n); }
    this.frames = 0; this.sum = {}; this.runs = {};
    return { frames: n, perFrame, share };
  }
}

