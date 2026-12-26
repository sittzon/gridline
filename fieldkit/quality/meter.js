// Frame timing windows for the governor: frames gathered over at least half a second, summed up as pressure (the
// share of frames that missed their slot), never a mean - a mean can't tell one long frame from many slightly long
// ones. An isolated hitch (one long frame) shows as one late frame, and only frames late again and again, in a
// short window or across the last few, count as pressure.

const quantile = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(s.length * p))]; };

export class Meter {
  constructor({ windowMs = 500, minFrames = 10, history = 8 } = {}) {
    Object.assign(this, { windowMs, minFrames, history });
    this.frames = []; this.t0 = 0; this.hist = []; this.debt = 0; this.lost = 0;
  }
  clear() { this.frames = []; this.hist = []; this.debt = 0; this.lost = 0; }
  // one drawn frame: dt the interval since the last drawn one (ms), work the page's own work in it (ms)
  push(now, dt, work) {
    if (!this.frames.length && !this.t0) this.t0 = now;
    this.frames.push([dt, work]);
  }
  // a window's summary once it's complete, else null. slot: the frame interval aimed for (ms); vsync: the refresh
  // interval
  take(now, slot, vsync) {
    if (now - this.t0 < this.windowMs || this.frames.length < this.minFrames) return null;
    const W = this.frames; this.frames = []; this.t0 = now;
    // (late by over a third of a refresh, or of the slot if the refresh is thought slower than it: an estimate can run
    // a multiple of the real one until the pacer sees through it)
    // Uneven ratios can legitimately have several long intervals in a row (60 fps at 165 Hz). Check for drift over
    // the window, allowing one refresh of phase error. Count intervals that exceed even the longest intended gap
    // individually so one hitch can't look like a sustained drop.
    const tol = Math.min(vsync, slot) * 0.35, k = slot / vsync, even = Math.abs(k - Math.round(k)) < 0.05;
    const one = even ? slot + tol : Math.ceil(k) * vsync + tol;
    const n = W.length;
    // spikes: frames so long (2.5 slots, at least 100 ms) they're a hitch - a stall on a shot, a compile, an
    // allocation - not a GPU a step too slow, whose frames slip a refresh or two
    const spike = Math.max(slot * 2.5, 100);
    // A long interval the next one makes up for (together within two slots) is the callback's timestamp wobbling, not
    // a frame missed: an iPhone's callbacks come up to ~13 ms off the refresh, so at 30 fps 5-8% of its frames read 40-46
    // ms followed by 20-26 - on time, two by two - and Auto stepped down to its floor for them and never climbed back
    // over: the time the frames ran over their slots, hitches apart (what `share` can't tell: frames late and early in
    // turn lose none)
    let late = 0, drift = 0, spikes = 0, over = 0, kept = 0;
    for (const [dt] of W) if (dt <= spike) { over += dt - slot; kept++; }
    for (let i = 0; i < n; i++) {
      const dt = W[i][0];
      if (dt > one) {
        if (even && dt <= slot + vsync + tol && i + 1 < n && dt + W[i + 1][0] <= 2 * slot + tol) continue;
        late++; if (dt > spike) spikes++;
      } else if (!even) drift += dt - slot;
    }
    if (!even && drift > vsync + tol) late = Math.max(late, Math.round(drift / slot));
    // On an even ratio, frames that lose no time over the last few windows lose no frame: iOS calls back at uneven
    // times (an iPhone at 30 fps on 60 Hz averaged 21 ms between callbacks, 4-34 ms apart), so its frames came 25 and
    // 40 ms apart, not 33 and 33, 15-20% of them read late - and still 600 frames every 20 s. `debt` is the time the
    // frames ran over their slots, half of it carried to the next window (an early window pays back at most a
    // refresh): under a refresh and a half, only the window's spikes count - a window that ends just after a frame that
    // came 13 ms late carries 13 ms with nothing lost (three quarters of a refresh had counted a third of an iPhone's
    // windows at 30 fps, and its Auto never climbed off the floor). Frames slow window after window (iOS Low Power
    // Mode's 35-45 ms; a step whose frames slip a refresh one time in sixteen) build it past that, and are judged
    // frame by frame.
    if (even) {
      this.debt = Math.max(-vsync, this.debt * 0.5 + W.reduce((a, f) => a + f[0], 0) - n * slot);
      if (late > spikes && this.debt <= vsync * 1.5) late = spikes;
      // And the other way round: frames each a little long, none of them late by itself, lose frames all the same. An
      // iPhone calls back as soon as it's done, not at the next refresh, so one a little too slow for 30 fps came every
      // 36-38 ms, window after window: 26 fps, read as on time, and Auto stayed at the step that did it. The frames the
      // time lost comes to (hitches apart; half of what's carried is a window's own) count as late
      this.lost = Math.max(-vsync, this.lost * 0.5 + over);
      if (this.lost > vsync * 1.5) late = Math.max(late, spikes + Math.round(this.lost * 0.5 / slot));
    }
    const mid = quantile(W.map((f) => f[0]), 0.5), work = quantile(W.map((f) => f[1]), 0.7);
    const steady = W.filter((f) => Math.abs(f[0] - mid) < Math.max(2, mid * 0.04)).length / n;
    this.hist.push([late, n, spikes]); if (this.hist.length > this.history) this.hist.shift();
    const L = this.hist.reduce((a, h) => [a[0] + h[0], a[1] + h[1], a[2] + h[2]], [0, 0, 0]);
    // pressure: now (over 22% late, at least three frames) or over the last few windows (over 6%, at least five)
    const fast = late >= 3 && late / n > 0.22, slow = this.hist.length >= 4 && L[0] >= 5 && L[0] / L[1] > 0.06;
    // (without the spikes: what judges a step up - an isolated hitch in a trial isn't the step's cost)
    const slipped = late - spikes;
    return { n, late, spikes, steadyLate: slipped, steadyFast: slipped >= 3 && slipped / n > 0.22, share: late / n, longShare: L[1] ? L[0] / L[1] : 0,
      steadyLongShare: L[1] ? (L[0] - L[2]) / L[1] : 0, fast, slow, miss: fast || slow, mid, work, steady, over, kept, tail: quantile(W.slice(-5).map((f) => f[0]), 0.5), frames: W };
  }
}
