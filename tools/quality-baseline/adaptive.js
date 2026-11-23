// Frozen for tools/bench-quality.js: the adaptive-quality controller Gridline shipped before the governor (the
// engine's gfx/adaptive.js until adaptive-plan Phase 5), kept only as the bench's 'today' baseline. Not served.

// Adaptive quality: steers a renderer's resolution scale, and a ladder of effect "relief" levels on top of its
// preset, so frames arrive at the target rate (the frame-rate cap, or the display refresh when uncapped or slower).
//
// Auto resolution searches for the highest scale that still holds the target. At the target, frame times sit exactly
// on it whatever the headroom, so it climbs - halving the distance to the last scale that missed (the ceiling), every
// couple of checks - and settles just under that. Missing the target, it drops straight to an estimate (pixel cost ~
// scale^2) and lowers the ceiling there. Sat at the ceiling, it re-probes 5% higher: after 4 s, and twice as long
// after each probe that failed (up to 30 s). A step down that didn't make frames faster (the CPU, not the pixels,
// holds them back) is undone, and it doesn't go lower for a while.
// When resolution can't do it - at the lowest scale and still slow, or a step down that bought nothing - the
// renderer's relief levels switch the dearest effects off one at a time, each given a few seconds to show before the
// next, and the resolution may climb again. Back at full resolution and holding, it tries one level less: after
// 15 s, twice as long after each try that missed (up to 2 min). When the page's own (CPU) work fills most of the
// frame, fewer pixels can't help: it gives resolution back, then effects, a step at a time (undone if frames get
// slower, then held 20 s), and only tests a step down every 20 s.
//
// A window is judged without its two longest frames, so an isolated hitch (a GC pause, a buffer upload) is never
// read as load; frames that keep missing their slot are caught over the last few windows instead (`late`). An outside
// limit on the frame rate (a browser's power saving runs pages at 30) shows as steady intervals well over the goal
// with light work: after a short low-resolution probe that changes nothing, that interval becomes the goal (`ext`)
// rather than a reason to strip the picture, until frames come faster again.
//
// The renderer (target(), may be null) needs: dynScale (read/write), relief, setRelief(level) -> false at the end of
// the ladder, q.scaleFloor (the last relief level's floor), benchSync (true while benchmarking: hold still).
// Options:
//   auto()             auto resolution is on (else the scale is fixedScale())
//   fixedScale()       the scale the resolution setting asks for
//   capSetting()       the frame-rate cap chosen (0: none)
//   touch              a phone or tablet: effects go before pixels (floorFor)
//   floorFor(relief)   the lowest scale at a relief level (default: 0.5, or q.scaleFloor at the last level, 8)
//   fallback           { when(), cap, after = 15000, onSwitch() }: when 60 stays out of reach (clearly below it for
//                      `after` ms while when() holds), aim for a steady lower rate instead, for the session: `cap`, or
//                      by default the fastest whole divisor of the display's refresh under 60 (60 Hz: 30, 120: 40,
//                      144: 48, 90: 45), so frames stay evenly paced
//   onExternal(fps)    an outside frame-rate limit was found (fps), or has gone (0)
export class AdaptiveQuality {
  constructor({ target, auto, fixedScale, capSetting, touch = false, floorFor = null, fallback = null, onExternal = null }) {
    Object.assign(this, { target, auto, fixedScale, capSetting, touch, fallback, onExternal });
    this.floorFor = floorFor || ((r, q) => (r >= 8 ? q.scaleFloor || 0.45 : 0.5));
    this.vsync = 1000 / 60; this.timer = 0; this.raws = []; this.lastRaf = 0; this.slowWindows = 0; this.slowerSeen = 0;
    this.frameTimes = [];   // the last 45 frame times (s)
    this.fellBack = 0;      // the fallback's rate once it has switched (0: not switched)
    this.ext = 0;           // an outside limit's frame interval (s), 0: none
    this.extSeen = 0; this.extProbe = null; this.extQuietUntil = 0; this.extWait = 30000; this.recent = [];
  }
  // the frame-rate cap in force: the setting, or the fallback's once it has switched
  cap() { return this.fellBack || this.capSetting(); }
  // the rate the fallback aims for: its own, or the fastest whole divisor of the refresh below the cap chosen
  fallbackCap() {
    if (this.fallback?.cap) return this.fallback.cap;
    const hz = 1000 / this.vsync, top = (this.capSetting() || 60) * 0.95;
    for (let k = 1; k < 12; k++) { const f = hz / k; if (f < 29.5) break; if (f < top) return Math.round(f * 10) / 10; }
    return 30;
  }
  // Display refresh interval, from a low percentile of the intervals between display refreshes, snapped to a common
  // rate when it's near one. The first estimate is taken at page load (probe), and corrected later (tick).
  probe(done) {
    const t = []; let last = performance.now();
    const step = (now) => { t.push(now - last); last = now; if (t.length < 16) requestAnimationFrame(step); else { t.sort((a, b) => a - b); this.vsync = Math.min(this.vsync, snapRefresh(t[3])); done?.(); } };
    requestAnimationFrame(step);
  }
  // every display refresh (before a frame-rate cap skips any): keep the refresh estimate honest. A faster refresh is
  // taken at once; a slightly slower one (an estimate taken too low) once three windows in a row agree; a much
  // slower one only at the lowest resolution and after many (a window moved to a slower display: a slow GPU makes
  // refreshes look slow too, and an outside limit is ext's business)
  tick(now) {
    const d = now - this.lastRaf; this.lastRaf = now;
    if (d > 2 && d < 100) this.raws.push(d);
    if (this.raws.length < 60) return;
    const s = this.raws.sort((a, b) => a - b), est = snapRefresh(s[15]);
    this.raws = [];
    if (this.ext && est < this.ext * 1000 * 0.8) { this.ext = 0; this.extSeen = 0; this.onExternal?.(0); }   // the outside limit has gone
    const r = this.target();
    if (est < this.vsync * 0.97) { this.vsync = est; this.slowWindows = 0; this.slowerSeen = 0; }
    else if (est > this.vsync * 1.03 && est < this.vsync * 1.4) { if (++this.slowerSeen >= 3) { this.vsync = est; this.slowerSeen = 0; } }
    else if (est >= this.vsync * 1.4 && r && r.dynScale <= 0.5 && ++this.slowWindows > 10) { this.vsync = est; this.slowWindows = 0; }
    else this.slowerSeen = 0;
  }
  reset() {
    Object.assign(this, { samples: [], works: [], up: null, cpuHoldUntil: 0, good: 0, ceil: 1, floor: 0.5, floorUntil: 0, down: null, probeWait: 4000, relaxAt: performance.now() + 4000, probing: false, timer: 0,
      reliefAt: performance.now() + 3000, reliefWait: 15000, reliefTry: 0, recent: [], extSeen: 0, extProbe: null });
    this.frameTimes.length = 0;
    const r = this.target();
    if (r) { r.dynScale = this.auto() ? 1 : this.fixedScale(); r.setRelief(0); }
  }
  // one relief level more: give the resolution its head again, since the frame just got cheaper
  relieve(now) {
    const renderer = this.target();
    if (renderer.benchSync || now < this.reliefAt || !renderer.setRelief((renderer.relief || 0) + 1)) return false;
    if (now - this.reliefTry < 6000) this.reliefWait = Math.min(120000, this.reliefWait * 2);   // the last try at one less didn't hold
    this.reliefTry = 0;
    this.reliefAt = now + 3000; this.ceil = 1; this.floorUntil = 0; this.down = null; this.good = 0;
    return true;
  }
  // once a frame instead of update(), while the scale and relief must hold still (a view where a resize would show,
  // or whose cost says nothing about the frames to come): frame times are still kept, and the samples gathered so
  // far are dropped so the next update() judges only frames after the hold
  hold(dt) {
    this.frameTimes.push(dt); if (this.frameTimes.length > 45) this.frameTimes.shift();
    if (this.samples) { this.samples = []; this.works = []; this.timer = 0; this.recent = []; this.extSeen = 0; }
    if (this.extProbe) { const r = this.target(); if (r) r.dynScale = this.extProbe.s; this.extProbe = null; }   // a probe cut short
  }
  // An outside limit on the frame rate: true while it's being looked into (the window is not judged as load). Steady
  // intervals well over the goal with light work look like one, or like a GPU holding every frame back; a probe at
  // a much lower resolution tells them apart - an outside limit doesn't care. Found, the interval becomes the goal
  // (tick() lifts it when frames come faster); not found, it isn't asked again for a while (30 s, doubling to 4 min).
  external(sorted, w, goal, s, now) {
    const r = this.target(), n = sorted.length, med = sorted[n >> 1];
    const steadyAt = (m) => sorted.filter((f) => Math.abs(f - m) < m * 0.04).length >= n * 0.85;
    if (this.extProbe) {
      const p = this.extProbe;
      if (p.skip-- > 0) return true;                // the window the resize landed in
      this.extProbe = null; r.dynScale = p.s;
      if (steadyAt(p.med) && Math.abs(med - p.med) < p.med * 0.04) {
        this.ext = p.med; this.extWait = 30000;
        Object.assign(this, { up: null, down: null, good: 0, ceil: 1, floorUntil: 0, cpuHoldUntil: 0, probing: false, relaxAt: now, reliefAt: now, reliefWait: 6000, recent: [] });
        this.onExternal?.(Math.round(1 / p.med));
      } else { this.extQuietUntil = now + this.extWait; this.extWait = Math.min(240000, this.extWait * 2); }
      this.extSeen = 0;
      return true;
    }
    if (this.ext || r.benchSync || now < this.extQuietUntil || !(med > goal * 1.3 && w < med * 0.5 && steadyAt(med))) { this.extSeen = 0; return false; }
    if (++this.extSeen < 2) return true;           // hold still while it looks like one
    this.extProbe = { s, med, skip: 1 }; r.dynScale = Math.max(0.35, s * 0.6);
    return true;
  }
  // once a frame: dt the frame interval (s), workMs the page's own work in it
  update(dt, workMs = 0) {
    const renderer = this.target();
    this.frameTimes.push(dt); if (this.frameTimes.length > 45) this.frameTimes.shift();
    if (!this.auto()) { const s = this.fixedScale(); if (Math.abs(renderer.dynScale - s) > 1e-4) renderer.dynScale = s; return; }
    if (!this.samples) this.reset();
    this.samples.push(dt); this.works.push(workMs / 1000);
    this.timer += dt;
    if (this.timer < 0.6 || this.samples.length < 24) return;
    this.timer = 0;
    const cap = this.cap(), goal = Math.max(cap > 0 ? 1 / cap : 0, this.vsync / 1000, this.ext), now = performance.now();
    // the window without its two longest frames (an isolated hitch is not load; one counts as two frames at most
    // besides), and the page's own (CPU) work per frame the same way
    const n = this.samples.length, sorted = [...this.samples].sort((x, y) => x - y), trim = (v) => v.slice(0, n - 2).reduce((t, f) => t + Math.min(f, goal * 2), 0) / (n - 2);
    const a = trim(sorted), w = trim(this.works.sort((x, y) => x - y));
    // the share of frames that missed their slot (by most of a refresh: a cap the refresh doesn't divide, 40 on 60 Hz,
    // alternates one and two refreshes by design) over the last four windows: a few late in every window is pressure too
    const lateAt = goal + this.vsync / 1000 * 0.75;
    this.recent.push([sorted.filter((f) => f > lateAt).length, n]); if (this.recent.length > 4) this.recent.shift();
    const late = this.recent.length >= 3 ? this.recent.reduce((t, r) => t + r[0], 0) / this.recent.reduce((t, r) => t + r[1], 0) : 0;
    this.samples = []; this.works = [];
    const s = renderer.dynScale;
    if (this.external(sorted, w, goal, s, now)) return;
    // the fallback: when 60 stays out of reach, aim for a steady lower rate instead (capped, so it doesn't wander
    // between 40 and 55) and spend the spare time on resolution and effects. Kept for the session.
    const fb = this.fallback;
    if (fb && this.capSetting() === 60 && !this.fellBack && !this.ext && fb.when() && !renderer.benchSync) {
      if (a > goal * 1.12) { this.slowSince ||= now; if (now - this.slowSince > (fb.after ?? 15000)) {
        // keep the quality it has and climb from there toward the new target (resetting would jump to full and stutter)
        Object.assign(this, { fellBack: this.fallbackCap(), up: null, down: null, good: 0, ceil: 1, floorUntil: 0, cpuHoldUntil: 0, probeWait: 4000, relaxAt: now, reliefAt: now, reliefWait: 6000, reliefTry: 0, recent: [] });
        fb.onSwitch?.(); return;
      } }
      else if (a < goal * 1.05) this.slowSince = 0;
    }
    // margins: how far over budget counts as missing (4%, or 3% of frames late; under 1.5% to climb), and how far
    // under the scale that last missed it settles (8%): a little in hand, since a dip is felt more than a slightly
    // softer image is seen
    const missing = a > goal * 1.04 || late > 0.03, below = 0.08;
    if (this.down) {   // the last step down: did it buy anything?
      const d = this.down; this.down = null;
      if (a > d.a * 0.95 && missing) {   // no: the pixels aren't the problem - put it back and stay there for now
        renderer.dynScale = d.from; this.floor = d.from; this.floorUntil = now + 30000; this.ceil = Math.max(this.ceil, d.from);
        if (!(w > a * 0.75)) this.relieve(now);   // lighter effects may help - unless it's the page's own work
        return;
      }
    }
    if (this.up) {   // the last step up (CPU-bound): did it cost frames? then back down, and stay there for a while
      const u = this.up; this.up = null;
      // ...counting only what the page's own work doesn't explain (a fight flaring up isn't the pixels' fault)
      if ((a - u.a) - Math.max(0, w - u.w) > u.a * 0.06 && missing) {
        if (u.fx !== undefined) renderer.setRelief(u.fx); else { renderer.dynScale = u.from; this.ceil = u.from; }
        this.cpuHoldUntil = now + 20000; return;
      }
    }
    // CPU-bound: the page's own work fills most of the frame, so fewer pixels can't make it faster - give the
    // resolution back instead (a step at a time, undone if frames get slower)
    const cpuBound = missing && w > a * 0.75;
    if (cpuBound && now > this.cpuHoldUntil && !renderer.benchSync) {
      if (s < 1) { this.up = { from: s, a, w }; this.down = null; this.good = 0; renderer.dynScale = Math.min(1, s + 0.06); return; }
      if (renderer.relief > 0) { this.up = { fx: renderer.relief, a, w }; this.good = 0; renderer.setRelief(renderer.relief - 1); this.reliefAt = now; return; }   // then the effects
    }
    if (missing) {                                    // missing the target
      this.recent = [];                               // judge the step on the frames after it
      // CPU-bound with nothing left to give back: fewer pixels won't help, so hold - but test a step down now and
      // then, in case the GPU is the limit after all (a browser can make the page wait on it, which looks like work)
      if (cpuBound && now < (this.cpuQuietUntil || 0)) return;
      if (cpuBound) this.cpuQuietUntil = now + 20000;
      this.good = 0; this.ceil = Math.min(this.ceil, s);
      if (this.probing) { this.probeWait = Math.min(30000, this.probeWait * 2); this.probing = false; }   // that probe was a step too far
      if (this.reliefTry && now - this.reliefTry < 6000) { this.relieve(now); return; }   // a level less was too much: straight back
      const byRelief = this.floorFor(renderer.relief || 0, renderer.q);
      const floor = now < this.floorUntil ? Math.max(this.floor, byRelief) : byRelief;
      if (s <= floor + 1e-3) { this.relieve(now); return; }
      renderer.dynScale = Math.max(floor, Math.min(s - 0.03, s * Math.sqrt(goal / a) * 0.97));
      this.down = { from: s, a };
      this.relaxAt = now + this.probeWait;
    } else if (late < 0.015) {                              // holding it: climb toward the ceiling
      const top = this.ceil < 1 ? this.ceil - below : 1;   // the margin is below a scale that missed; none below full
      if (++this.good >= 2 && s < top - 0.015) {
        renderer.dynScale = Math.min(top, s + Math.max(0.02, Math.min(0.1, (this.ceil - s) / 2)));
        this.good = 0;
      }
      if (s >= top - 0.02 && this.ceil < 1 && now > this.relaxAt) {   // settled at the ceiling: probe above it
        if (this.probing) this.probeWait = 4000;                // the last probe held: keep climbing at a brisk pace
        this.ceil = Math.min(1, this.ceil + 0.05); this.probing = true; this.relaxAt = now + this.probeWait;
      }
      // full resolution and holding with effects off: try one level less
      if (s >= 0.985 && (renderer.relief || 0) > 0 && now > this.reliefAt + this.reliefWait && !renderer.benchSync) {
        renderer.setRelief(renderer.relief - 1); this.reliefTry = now; this.reliefAt = now;
      }
    } else this.good = 0;
  }
}

// a refresh interval (ms) snapped to the nearest common display rate, if it's within 5% of one
const RATES = [30, 48, 50, 60, 72, 75, 90, 100, 120, 144, 165, 180, 240];
export function snapRefresh(ms) {
  ms = Math.min(34, Math.max(4, ms));
  let best = ms, off = 0.05;
  for (const hz of RATES) { const d = Math.abs(ms * hz / 1000 - 1); if (d < off) { off = d; best = 1000 / hz; } }
  return best;
}
