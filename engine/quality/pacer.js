// Frame pacing: the display's refresh, the frame rates that pace evenly on it (whole divisors), and the gate that
// skips refreshes to hold one of them. No DOM: the times are passed in (ms, as requestAnimationFrame gives them).
//
// Refresh: a low percentile (p25) of the intervals between refreshes over ~60 of them, snapped to the nearest common
// rate when it's within 5% of one. A faster refresh is taken at once; a slightly slower one (an estimate taken too
// low) once three windows in a row agree. Intervals that aren't whole multiples of the estimate mean it's a multiple of
// the real refresh (below). A much slower one is never taken from timings alone - a slow GPU makes
// refreshes look slow too: an outside limit (a browser's power saving) is set by the governor after a probe
// (limit), and lifted here when refreshes come faster again.

const RATES = [30, 48, 50, 60, 72, 75, 90, 100, 120, 144, 165, 180, 240];
export function snapRefresh(ms) {
  ms = Math.min(34, Math.max(4, ms));
  let best = ms, off = 0.05;
  for (const hz of RATES) { const d = Math.abs(ms * hz / 1000 - 1); if (d < off) { off = d; best = 1000 / hz; } }
  return best;
}

export class Pacer {
  constructor({ maxFps = 60, minFps = 29.5, vsync = 1000 / 60 } = {}) {
    Object.assign(this, { maxFps, minFps, vsync });
    this.limit = 0;   // an outside limit's frame interval (ms), 0: none
    this.raws = []; this.last = 0; this.slowerSeen = 0; this.muchSlower = 0; this.due = 0;
  }
  // the interval frames can come at: the refresh, or the outside limit
  get interval() { return Math.max(this.vsync, this.limit); }
  // the frame rates that pace evenly, fastest first: whole divisors of the refresh from maxFps (a hair over counts,
  // so a 61 Hz display still offers 60) down to minFps; at least one
  tiers() {
    const hz = 1000 / this.interval, out = [];
    for (let k = 1; k < 12; k++) {
      const f = hz / k;
      // a hair over the cap (a refresh measured a little fast, an odd rate): the cap itself, which the gate's
      // accumulating due times hold on average, rather than losing it to the next divisor down
      if (f > this.maxFps * 1.04) { if (f <= this.maxFps * 1.12 && !out.length) out.push(this.maxFps); continue; }
      if (f < this.minFps && out.length) break;
      out.push(f);
    }
    return out;
  }
  // every refresh, before the gate: 'faster' | 'lifted' when the estimate moved (the tiers changed), else null
  tick(now) {
    const d = now - this.last; this.last = now;
    if (d > 2 && d < 100) this.raws.push(d);
    if (this.raws.length < 60) return null;
    const s = this.raws.sort((a, b) => a - b);
    // the low quarter (a busy thread makes intervals long, never short), then the middle of the intervals clustered
    // round it: refresh timestamps jitter (a ProMotion display, Safari's coarse timers), and the quarter alone sat a
    // jitter below the real refresh - 7.9 ms on a 120 Hz display, outside the snap, and the pace lost its 60 fps
    const lo = s[15], near = s.filter((d) => d > lo * 0.85 && d < lo * 1.25);
    let est = snapRefresh(near.length >= 8 ? near[near.length >> 1] : lo);
    // A busy main thread never sees two refreshes in a row, so the low intervals can be two refreshes long: on a
    // 120 Hz display 16.7 and 25 ms, read as 60 Hz. Intervals that aren't multiples of the estimate (25 of 16.7) give
    // it away: take the slowest refresh that most of them are multiples of.
    const off = (v) => s.filter((d) => { const m = d / v; return Math.abs(m - Math.round(m)) * v > Math.max(1.2, v * 0.12); }).length / s.length;
    if (off(est) > 0.1) for (const k of [2, 3, 4]) { const v = snapRefresh(est / k); if (v >= 4 && off(v) <= 0.1) { est = v; break; } }
    this.raws = [];
    let moved = null;
    if (this.limit && est < this.limit * 0.8) { this.limit = 0; moved = 'lifted'; }
    if (est < this.vsync * 0.97) { this.vsync = est; this.slowerSeen = 0; return moved || 'faster'; }
    if (est > this.vsync * 1.03 && est < this.vsync * 1.4) { if (++this.slowerSeen >= 3) { this.vsync = est; this.slowerSeen = 0; return moved || 'faster'; } }
    else this.slowerSeen = 0;
    // A whole multiple slower (2x-4x), steady, window after window (~8 s): the estimate was a glitch - a burst of quick
    // callbacks (a reload, the page shown again) read a 120 Hz display as 240 Hz, and taken at once by the rule above it
    // stayed for the session, every tier between 60 and 30 then unholdable (on the real refresh their frames come 2 and
    // 3 refreshes apart). Only whole multiples: a GPU-bound pace is steady too but seldom one; if it is, the cost is
    // the tiers in between until frames come faster again, which the first rule takes at once.
    const ratio = est / this.vsync, whole = Math.round(ratio);
    const steady = s[6] >= est * 0.94 && s[45] <= est * 1.06;
    if (!this.limit && whole >= 2 && whole <= 4 && Math.abs(ratio - whole) < whole * 0.03 && steady) {
      if (++this.muchSlower >= 8) { this.vsync = est; this.muchSlower = 0; return moved || 'faster'; }
    } else this.muchSlower = 0;
    return moved;
  }
  // should this refresh draw a frame, to hold `fps`? Due times accumulate (one interval after the last due time),
  // so a rate the refresh doesn't divide still averages out; after a hitch it starts afresh
  gate(now, fps) {
    if (!(fps > 0)) return true;
    const iv = 1000 / fps;
    if (now < this.due - 1.5) return false;
    this.due = now - this.due > iv ? now + iv : this.due + iv;
    return true;
  }
}
