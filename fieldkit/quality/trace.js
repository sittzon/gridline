// Recording a session's frame timings and the governor's decisions, for bug reports and tests: a trace is
// { device, frames: [[now, kind, a, b]] } with kind 0 a refresh (tick), 1 a drawn frame (a: dt, b: work), 2 held.
// replay() runs a fresh governor over a trace on its own clock and returns its decisions, so a trace from a phone
// becomes a test case.

import { QualityGovernor } from './governor.js';

export class TraceRecorder {
  constructor({ max = 60 * 60 * 10 } = {}) { this.max = max; this.frames = []; this.on = false; }
  start(device) { this.device = device; this.frames = []; this.on = true; }
  stop() { this.on = false; return { device: this.device, frames: this.frames }; }
  tick(now) { if (this.on && this.frames.length < this.max) this.frames.push([Math.round(now * 100) / 100, 0]); }
  frame(now, dt, work, hold) { if (this.on && this.frames.length < this.max) this.frames.push([Math.round(now * 100) / 100, hold ? 2 : 1, Math.round(dt * 100) / 100, Math.round(work * 100) / 100]); }
}

// feed a trace to a new governor (options as QualityGovernor's, but its clock is the trace's)
export function replay(trace, opts = {}) {
  let t = 0;
  const G = new QualityGovernor({ device: trace.device || 'desktop', ...opts, now: () => t });
  for (const [now, kind, a, b] of trace.frames) {
    t = now;
    if (kind === 0) G.tick(now); else G.frame(a, b, { hold: kind === 2 });
  }
  return G;
}
