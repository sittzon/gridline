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
// The renderer (target(), may be null) needs: dynScale (read/write), relief, setRelief(level) -> false at the end of
// the ladder, q.scaleFloor (the last relief level's floor), benchSync (true while benchmarking: hold still).
// Options:
//   auto()             auto resolution is on (else the scale is fixedScale())
//   fixedScale()       the scale the resolution setting asks for
//   capSetting()       the frame-rate cap chosen (0: none)
//   touch              a phone or tablet: effects go before pixels (floorFor), and fallback applies
//   floorFor(relief)   the lowest scale at a relief level (default: 0.5, or q.scaleFloor at the last level, 8)
//   fallback           { when(), cap = 30, after = 15000, onSwitch() }: when 60 stays out of reach (clearly below it
//                      for `after` ms while when() holds), aim for a steady `cap` instead, for the session
export class AdaptiveQuality {
  constructor({ target, auto, fixedScale, capSetting, touch = false, floorFor = null, fallback = null }) {
    Object.assign(this, { target, auto, fixedScale, capSetting, touch, fallback });
    this.floorFor = floorFor || ((r, q) => (r >= 8 ? q.scaleFloor || 0.45 : 0.5));
    this.vsync = 1000 / 60; this.timer = 0; this.raws = []; this.lastRaf = 0; this.slowWindows = 0;
    this.frameTimes = [];   // the last 45 frame times (s)
    this.fps30 = false;
  }
  // the frame-rate cap in force: the setting, or the fallback's once it has switched
  cap() { return this.fps30 ? this.fallback.cap ?? 30 : this.capSetting(); }
  // Display refresh interval. The browser never runs frames faster than the display refreshes, so the fastest steady
  // frame intervals seen (the 10th percentile of each second or so) only ever over-estimate it: track their minimum.
  probe(done) {
    const t = []; let last = performance.now();
    const step = (now) => { t.push(now - last); last = now; if (t.length < 16) requestAnimationFrame(step); else { t.sort((a, b) => a - b); this.vsync = Math.min(this.vsync, Math.min(34, Math.max(4, t[2]))); done?.(); } };
    requestAnimationFrame(step);
  }
  // every display refresh (before a frame-rate cap skips any): keep the refresh estimate honest
  tick(now) {
    const d = now - this.lastRaf; this.lastRaf = now;
    if (d > 2 && d < 100) this.raws.push(d);
    if (this.raws.length < 60) return;
    const s = this.raws.sort((a, b) => a - b), p10 = Math.min(34, Math.max(4, s[6]));
    this.raws = [];
    const r = this.target();
    if (p10 < this.vsync) { this.vsync = p10; this.slowWindows = 0; }
    // a window moved to a slower display: steady intervals well above the estimate, even at the lowest resolution
    else if (p10 > this.vsync * 1.4 && r && r.dynScale <= 0.5 && ++this.slowWindows > 10) { this.vsync = p10; this.slowWindows = 0; }
  }
  reset() {
    Object.assign(this, { samples: [], works: [], up: null, cpuHoldUntil: 0, good: 0, ceil: 1, floor: 0.5, floorUntil: 0, down: null, probeWait: 4000, relaxAt: performance.now() + 4000, probing: false, timer: 0,
      reliefAt: performance.now() + 3000, reliefWait: 15000, reliefTry: 0 });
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
    if (this.samples) { this.samples = []; this.works = []; this.timer = 0; }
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
    const cap = this.cap(), goal = Math.max(cap > 0 ? 1 / cap : 0, this.vsync / 1000), now = performance.now();
    const a = this.samples.reduce((t, f) => t + Math.min(f, goal * 2), 0) / this.samples.length;   // one hitch counts as two frames at most
    const w = this.works.reduce((t, f) => t + Math.min(f, goal * 2), 0) / this.works.length;           // the page's own (CPU) work per frame
    this.samples = []; this.works = [];
    // the fallback: when 60 stays out of reach, aim for a steady 30 instead - capped, so it doesn't wander between 40
    // and 55 - and spend the spare time on resolution and effects. Kept for the session.
    const fb = this.fallback;
    if (fb && this.touch && this.capSetting() === 60 && !this.fps30 && fb.when() && !renderer.benchSync) {
      if (a > goal * 1.12) { this.slowSince ||= now; if (now - this.slowSince > (fb.after ?? 15000)) {
        // keep the quality it has and climb from there toward the new target (resetting would jump to full and stutter)
        Object.assign(this, { fps30: true, up: null, down: null, good: 0, ceil: 1, floorUntil: 0, cpuHoldUntil: 0, probeWait: 4000, relaxAt: now, reliefAt: now, reliefWait: 6000, reliefTry: 0 });
        fb.onSwitch?.(); return;
      } }
      else if (a < goal * 1.05) this.slowSince = 0;
    }
    const s = renderer.dynScale;
    // margins: how far over budget counts as missing (4%), and how far under the scale that last missed it settles
    // (8%): a little in hand, since a dip is felt more than a slightly softer image is seen
    const miss = goal * 1.04, below = 0.08;
    if (this.down) {   // the last step down: did it buy anything?
      const d = this.down; this.down = null;
      if (a > d.a * 0.95 && a > miss) {   // no: the pixels aren't the problem - put it back and stay there for now
        renderer.dynScale = d.from; this.floor = d.from; this.floorUntil = now + 30000; this.ceil = Math.max(this.ceil, d.from);
        if (!(w > a * 0.75)) this.relieve(now);   // lighter effects may help - unless it's the page's own work
        return;
      }
    }
    if (this.up) {   // the last step up (CPU-bound): did it cost frames? then back down, and stay there for a while
      const u = this.up; this.up = null;
      // ...counting only what the page's own work doesn't explain (a fight flaring up isn't the pixels' fault)
      if ((a - u.a) - Math.max(0, w - u.w) > u.a * 0.06 && a > miss) {
        if (u.fx !== undefined) renderer.setRelief(u.fx); else { renderer.dynScale = u.from; this.ceil = u.from; }
        this.cpuHoldUntil = now + 20000; return;
      }
    }
    // CPU-bound: the page's own work fills most of the frame, so fewer pixels can't make it faster - give the
    // resolution back instead (a step at a time, undone if frames get slower)
    const cpuBound = a > miss && w > a * 0.75;
    if (cpuBound && now > this.cpuHoldUntil && !renderer.benchSync) {
      if (s < 1) { this.up = { from: s, a, w }; this.down = null; this.good = 0; renderer.dynScale = Math.min(1, s + 0.06); return; }
      if (renderer.relief > 0) { this.up = { fx: renderer.relief, a, w }; this.good = 0; renderer.setRelief(renderer.relief - 1); this.reliefAt = now; return; }   // then the effects
    }
    if (a > miss) {                                   // missing the target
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
    } else if (a < goal * 1.04) {                            // holding it: climb toward the ceiling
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
