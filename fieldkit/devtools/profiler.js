// Where a frame's CPU time goes, by stage, on request. Off until run(): mark() then costs one test.
//
//   const prof = new FrameProfiler();
//   per frame:  prof.frame(performance.now()); ...work...; prof.mark('sim'); ...; prof.mark('render');
//   console:    await prof.run(5)  ->  { frames, msPerFrame: { stage: ms }, worstFrame: { stage: ms } }
//
// `acc` (stage -> total ms) may be shared with other code that adds its own stages while `on` (a renderer's passes).
export class FrameProfiler {
  constructor() { this.on = false; this.t = 0; this.acc = new Map(); this.max = new Map(); this.frames = 0; }
  frame(now) { if (!this.on) return; this.t = now; this.frames++; }
  // the time since the last mark (or the frame's start) goes to `label`
  mark(label) {
    if (!this.on) return;
    const t = performance.now(), d = t - this.t;
    this.acc.set(label, (this.acc.get(label) || 0) + d);
    if (d > (this.max.get(label) || 0)) this.max.set(label, d);
    this.t = t;
  }
  // profile for `seconds`; start(acc) / stop() run around it (hand the acc map to a renderer, say)
  run(seconds = 5, { start = null, stop = null } = {}) {
    this.acc.clear(); this.max.clear(); this.frames = 0; this.on = true; start?.(this.acc);
    return new Promise((resolve) => setTimeout(() => {
      this.on = false; stop?.();
      const per = Object.fromEntries([...this.acc].sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, +(v / this.frames).toFixed(2)]));
      const worst = Object.fromEntries([...this.max].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => [k, +v.toFixed(2)]));
      resolve({ frames: this.frames, msPerFrame: per, worstFrame: worst });
    }, seconds * 1000));
  }
}

// Startup timeline: [step, ms since page start] per step, for a console hook or a perf readout.
export class BootLog extends Array {
  static get [Symbol.species]() { return Array; }   // map / filter give plain arrays
  step(name) { this.push([name, Math.round(performance.now())]); }
  has(name) { return this.some(([k]) => k === name); }
}
