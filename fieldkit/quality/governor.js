// The quality governor: three tracks - the frame-rate tier, a CPU detail level and a GPU step - steered so frames
// arrive evenly at the highest rate the device holds, with the best picture that leaves. It finds what limits the
// frame and moves only that track; every step up is a trial that is undone if it costs frames.
//
//   frame timings -> Meter (pressure, work, steadiness) -> classify (ok / cpu / gpu / outside limit) -> one move
//
// Rules: down fast (severe pressure acts within a window, and may skip steps), up carefully (two quiet windows, then
// one step, judged over the next few; a failed trial doubles that step's wait, 5 s to 3 min, a passed one clears it;
// a hitch's lone spike - 2.5 slots or 100 ms - neither fails a trial nor holds the next one back, and the late share
// the device shows whatever it draws - its noise - is taken off the pressure). A step that has held its rate a while
// (holds) isn't given up for a slow patch of a second or so, nor is a climb from it undone for one.
// CPU-bound (the page's own work over 85% of the slot): a CPU level down, at the last a frame-rate tier down; never
// the resolution. GPU-bound: a GPU step down, at the tier's floor (policy.keep) a tier down, starting that tier at
// policy.trial. A move on one track that buys nothing, twice, sends the next moves to the other track for a while. Back up a
// tier when the work measured, less what the CPU levels taken would give back, fits 80% of the faster slot (a policy
// with rateLast - the picture first - only from the best GPU step).
// Steady intervals well over the slot with light work look like an outside limit (power saving) or a GPU holding
// every frame: a probe at the lowest GPU step tells them apart, by its frames and by how soon the browser calls back,
// and an outside limit becomes the pace (pacer.limit).
// The same probe runs when the browser never calls back faster than about the slot, though frames come unevenly
// (iOS Low Power Mode: 30 fps, frames that take longer than that on a slowed CPU coming at 35-45 ms).
// Holds (a menu, a map, a loading screen) drop the frames and wait a second after. Pinned tracks never move.
// The settled state is saved per device (profile) and the next session starts a step below it.
//
// The game supplies the tracks' meaning: apply({ fps, gpu: steps[i], gpuIndex, cpu }) runs on every change. A policy
// may mark steps that allocate (P.alloc[i]); climbing into one waits for safe(). gpuFrame(i): what a frame at step i takes
// the GPU (ms), as far as the game has measured it, else null: a climb or a faster rate that can't fit isn't tried.
// P.enough: a share of the time. The picture at policy.keep is worth a few late frames: at the slowest rate the steps past it are
// taken only once more than that share of the last five seconds was lost (or frames take half as long again), the page's
// own work going down before them, and a climb back as far as keep is judged by the same measure.
// P.inTurn: the device has one frame under way at a time (Safari on an iPhone), so the page's work adds to the GPU's. P.ahead: but the game
// draws each frame as soon as the last is handed on, so the two go on side by side after all.
// P.floor: at the slowest rate the steps P.enough guards start past this one, further down than P.keep (which is then for the
// faster rates alone): a machine whose least at the slowest rate is a lighter picture than its least at the others. A rate the
// player set is the slowest there is: its picture goes past P.keep rather than its frames come late for good.

import { Pacer, snapRefresh } from './pacer.js';
import { Meter } from './meter.js';
import { policyFor } from './policy.js';

// frames seen at a step, and at the cheaper ones together, before noBetterBelow() says anything; a step climbed to and given up again
// within GIVEN_UP ms counts as a failed trial; and the longest a faster rate that keeps failing is left alone
const PATIENT = { own: 150, below: 450, again: 60000 }, GIVEN_UP = 90000, RATE_WAIT = 600000;

export class QualityGovernor {
  constructor({ device = 'desktop', policy = null, cpuLevels = 0, cpuGain = 0.08, maxFps = 60, minFps = 29.5, fractionalCap = false, pins = () => ({}),
    apply = () => {}, onExternal = null, profile = null, now = () => performance.now(), pacer = null, safe = () => true, gpuFrame = null } = {}) {
    this.P = policy || policyFor(device);
    Object.assign(this, { device, cpuMax: cpuLevels, cpuGain, pins, apply, onExternal, profile, clock: now, safe, gpuFrame });
    this.pacer = pacer || new Pacer({ maxFps, minFps, fractionalCap, lock: !!this.P.inTurn });
    this.meter = new Meter();
    this.k = 0;                  // the tier: index into pacer.tiers()
    this.g = this.P.start ?? 0;  // the GPU step: index into P.steps (0 the best)
    this.c = Math.min(this.cpuMax, device === 'desktop' ? 0 : 2);   // the CPU level (0 full detail)
    this.wait = {}; this.next = {};
    const saved = profile?.load();
    if (saved) {   // a step below where the last session settled
      this.g = Math.min(this.P.enough ? this.floorStep : this.P.steps.length - 1, (saved.gpu ?? this.g) + 1);
      this.c = Math.min(this.cpuMax, (saved.cpu ?? this.c) + (saved.cpu > 0 ? 1 : 0));
      if (saved.fps) this.k = this.nearestTier(saved.fps);
      // the waits its trials had earned (a failed one doubles them), at half: a device that can't hold a faster rate had
      // tried it again every session from 5 s on, each failed trial a second of frames gone late
      for (const [key, ms] of Object.entries(saved.waits || {})) { this.wait[key] = Math.round(ms / 2); this.next[key] = this.now + this.wait[key]; }
    }
    this.trial = null; this.probe = null; this.probedAt = -1e9; this.probeWait = 20000;
    this.settle = 1; this.good = 0; this.blocked = 0; this.held = false; this.heldUntil = 0;
    this.lastMove = null; this.noGain = { cpu: 0, gpu: 0 }; this.lateBy = {}; this.kept = {}; this.seenAt = {}; this.bad = []; this.climbs = {}; this.stood = {}; this.fell = { n: 0, at: -1e9 }; this.blame = null; this.blameUntil = 0;
    this.changedAt = 0; this.savedAt = 0; this.why = 'starting';
    this.log = [];               // the last decisions: { t, what, why, fps, gpu, cpu }
    this.applyPins(); this.push('start');
  }
  get now() { return this.clock(); }
  get fps() { return this.pacer.tiers()[Math.min(this.k, this.pacer.tiers().length - 1)]; }
  get slot() { return 1000 / this.fps; }
  get adds() { return !!this.P.inTurn && !this.P.ahead; }   // (the page's work on top of the GPU's)
  // A game may reserve CPU headroom at minimum graphics detail. The temporary GPU probe changes graphics alone.
  get cpuFloor() { return (this.probe?.g ?? this.g) === this.P.steps.length - 1 ? Math.min(this.cpuMax, this.P.cpuAtGpuFloor ?? 0) : 0; }
  // the browser's own cap on callbacks, if the last window of them shows one: every interval but the odd one at
  // least `slot` (less a little), on a display that refreshes faster - the interval it allows (ms: a whole number of
  // refreshes, as power saving's 30 fps on 60 Hz), else 0
  capped(slot) {
    const iv = this.pacer.window, V = this.pacer.vsync;
    if (iv.length < 30 || V > slot * 0.8) return 0;
    const lo = [...iv].sort((a, b) => a - b)[Math.floor(iv.length * 0.1)], k = Math.round(lo / V);
    return lo >= slot * 0.85 && k >= 2 ? k * V : 0;
  }
  // the interval an outside limit near `ms` would have: a whole number of refreshes (power saving) or a display's own
  // rate; 0 when it's near neither
  limitAt(ms) {
    const V = this.pacer.vsync, k = Math.round(ms / V);
    return k >= 2 && Math.abs(ms / (k * V) - 1) < 0.05 ? k * V : snapRefresh(ms);
  }
  get state() { return { fps: this.fps, gpuIndex: this.g, gpu: this.P.steps[this.g], cpu: this.c, why: this.why, ext: this.pacer.limit ? 1000 / this.pacer.limit : 0 }; }
  nearestTier(fps) { const T = this.pacer.tiers(); return T.reduce((b, f, i) => (Math.abs(f - fps) < Math.abs(T[b] - fps) ? i : b), 0); }
  applyPins() {
    const p = this.pins() || {};
    if (p.fps) this.k = this.nearestTier(p.fps);
    if (p.gpu != null) this.g = Math.max(0, Math.min(this.P.steps.length - 1, p.gpu));
    if (p.cpu != null) this.c = Math.max(0, Math.min(this.cpuMax, p.cpu));
    return p;
  }
  push(what) {
    const floor = this.cpuFloor;
    if (this.c < floor && this.pins()?.cpu == null) this.c = floor;
    this.log.push({ t: Math.round(this.now), what, why: this.why, fps: Math.round(this.fps * 10) / 10, gpu: this.g, cpu: this.c, ...this.seen });
    if (this.log.length > 60) this.log.shift();
    this.changedAt = this.now; this.allocSince = null;
    this.apply(this.state);
  }
  // a new step list (the player pinned or freed a dial): the same place in it, proportionally, and fresh judgement
  setPolicy(P) {
    const was = this.P.steps.length > 1 ? this.g / (this.P.steps.length - 1) : 0;
    this.kept = {}; this.lateBy = {}; this.seenAt = {}; this.climbs = {}; this.stood = {};   // (by step: another list's)
    this.P = P; this.g = Math.round(was * Math.max(0, P.steps.length - 1));
    this.trial = null; this.probe = null; this.wait = {}; this.next = {}; this.why = 'settings changed';
    this.applyPins(); this.restart(); this.push('policy');
  }
  fail(key) { this.wait[key] = Math.min(key === 'rate' ? RATE_WAIT : 180000, (this.wait[key] || 5000) * 2); this.next[key] = this.now + this.wait[key];
    if (key[0] !== 'g') return;
    // climbs failing one after another, whichever step: each a longer wait for the next of any (5 s to 1 min; a couple of quiet minutes clear it)
    const u = this.fell;
    if (this.now - u.at > 120000) u.n = 0;
    u.at = this.now; this.next.up = this.now + Math.min(60000, 2500 * 2 ** ++u.n);
  }
  can(key) { return this.now >= (this.next[key] || 0); }
  longWaits() { const o = {}; for (const k in this.wait) if (this.wait[k] >= 20000) o[k] = this.wait[k]; return o; }   // (the waits worth keeping for the next session)
  restart(windows = 1) { this.meter.clear(); this.good = 0; this.settle = windows; this.bad = []; }

  // every display refresh, before the gate
  tick(now) {
    if (this.probe && !(this.settle > 0) && this.calledAt) this.probe.calls.push(now - this.calledAt);   // (how soon the browser calls back at the lowest step)
    this.calledAt = now;
    const moved = this.pacer.tick(now);
    if (moved) {   // the tiers changed: keep the frame rate nearest the one we had
      const fps = this.fpsBefore ?? 60; this.k = this.nearestTier(fps); this.trial = null; this.kept = {}; this.restart();
      if (moved === 'lifted') { this.why = 'outside limit lifted'; this.onExternal?.(0); }
      this.push('refresh');
    }
    this.fpsBefore = this.fps;
  }
  // should this refresh draw a frame?
  shouldDraw(now) { return this.pacer.gate(now, this.fps); }

  // after each drawn frame: dt the interval since the last one (ms), work the page's own work in it (ms). hold: the
  // view says nothing about the frames to come (a menu, the map, a load); frames are dropped until a second after. climb
  // false: the picture is a lighter one than the step's for now, so room in it says nothing: only down (setPolicy(P) once it's whole)
  frame(dt, work, { hold = false, climb = true } = {}) {
    const now = this.now; this.downOnly = !climb;
    if (hold) { this.held = true; this.meter.clear(); this.heldUntil = now + 1000; return; }
    if (now < this.heldUntil) { this.meter.clear(); return; }
    if (this.held) { this.held = false; this.restart(); }
    this.meter.push(now, dt, work);
    const w = this.meter.take(now, this.slot, this.pacer.vsync);
    if (!w) return;
    if (this.settle > 0) { this.settle--; return; }
    this.decide(w, now);
    if (!this.trial && !this.probe && climb && now - this.changedAt > 30000 && now - this.savedAt > 30000) { this.savedAt = now; this.profile?.save({ fps: this.fps, gpu: this.g, cpu: this.c, waits: this.longWaits() }); }
  }

  // the late share this device shows whatever it draws: the least, over the cheaper GPU steps it has been seen at, of
  // the share over its last windows outside trials, at most 8%. An iPhone loses a refresh now and then at its lowest
  // step as at its highest; the allowances for a step's own lateness grow with it (twice it, never under the usual),
  // and lateness no cheaper step showed is the step's own (at the cheapest step, its own counts: nothing is cheaper)
  get noise() {
    let best = Infinity;
    const last = this.P.steps.length - 1;
    for (const [g, h] of Object.entries(this.lateBy)) {
      if (+g < this.g || (+g === this.g && this.g < last) || h.length < 4) continue;
      best = Math.min(best, h.reduce((a, x) => a + x, 0) / h.length);
    }
    return best === Infinity ? 0 : Math.min(0.08, best);
  }
  // Does step g hold the rate? Its frames outside trials (the last ~10-20 s of them), hitches apart, lost under 2.5% of
  // their time. A step that does isn't given up for a slow patch - half a second of a fight, a blast close by - that is
  // over before a cheaper step could help: only for one that goes on (`bad` in decide: the slow windows of the last eight). An iPhone held 29.8 fps at
  // 1201x555 and at 848x391 alike, 14% of its frames a refresh late at either, and went down a step at every patch and
  // lost its way back up to the next one: most of the game at half the pixels, for nothing.
  // (by rate: a try at a faster one leaves the slower one's record as it was. A step just climbed to starts from the
  // record of the one it came from, less a second or so: a patch in its first seconds is no more its cost than later)
  // Or is it no better off lower down? Frames late as often at the cheaper steps as at this one (a good stretch of each) aren't
  // this step's cost, and going down for a slow patch buys nothing: Intel graphics in a laptop, its GPU clocked by how busy it is and
  // shared with the browser, took 20-26 ms a frame at 1528x828 and at 955x518 alike, 6% of its frames late at the better steps
  // and 14% at the lighter, and Auto made 103 moves in 11 minutes. (late by over a fifth, a lighter step or the
  // slower rate past the last of them is worth a try whatever was seen; at the slowest rate there's nothing past them)
  noBetterBelow(g) {
    const S = this.seenAt[this.k] || {}, own = S[g];
    let n = 0, late = 0;
    for (const i in S) if (+i > g) { n += S[i].n; late += S[i].late; }
    if (n < PATIENT.below) return false;
    const below = late / n, here = own?.n >= PATIENT.own ? own.late / own.n : below;   // (not seen for long here: the cheaper ones late a good deal is enough)
    return below >= Math.max(0.05, here * 0.7) && (here < 0.2 || this.last);
  }
  patient(g) { return this.holds(g) || this.noBetterBelow(g); }
  // no slower rate to go to: the last tier, or a rate the player set (whose picture goes past P.keep instead)
  get last() { return !!this.pins()?.fps || this.k >= this.pacer.tiers().length - 1; }
  // the step the picture isn't given up past lightly at the slowest rate (P.enough)
  get floorStep() { return Math.max(this.P.keep, this.P.floor ?? 0); }
  // the worst step there is to go to now: P.keep, at the slowest rate the last - but see P.enough above
  floorNow(last, slot, mid = 0) {
    if (!last) return this.P.keep;
    const n = this.P.steps.length - 1, R = this.ran, low = this.floorStep;
    if (!this.P.enough || this.g > low || mid > slot * 1.5) return n;
    let frames = 0, over = 0;
    for (const w of R.w) { frames += w.n; over += w.over; }
    return frames * slot > 5000 && over > frames * slot * this.P.enough ? n : Math.min(n, low);
  }
  holds(g) { const r = this.kept[this.k]?.[g]; return !!r && r.n >= 240 && r.over < r.n * this.slot * 0.025; }
  decide(w, now) {
    this.wins = (this.wins || 0) + 1;   // (windows judged: a move's age in windows)
    const kept = this.kept[this.k] ||= {}, bad = w.steadyLate >= 2 && w.steadyLate / w.n > 0.1;
    this.bad.push(bad); if (this.bad.length > 8) this.bad.shift();
    if (!this.trial && !this.probe) {
      const r = kept[this.g] ||= { n: 0, over: 0 };
      if (r.n > 600) { r.n /= 2; r.over /= 2; }
      r.n += w.kept ?? 0; r.over += w.over ?? 0;
      const S = (this.seenAt[this.k] ||= {})[this.g] ||= { n: 0, late: 0 };
      if (S.n > 1800) { S.n /= 2; S.late /= 2; }
      S.n += w.n; S.late += w.steadyLate ?? w.late ?? 0;
    }
    if (this.ran?.g !== this.g || this.ran.k !== this.k) this.ran = { g: this.g, k: this.k, w: [] };   // (the last windows at this step: floorNow)
    this.ran.w.push({ n: w.kept ?? 0, over: w.over ?? 0 }); if (this.ran.w.length > 12) this.ran.w.shift();
    if (!this.trial && !this.probe) { const h = (this.lateBy[this.g] ||= []); h.push((w.steadyLate ?? w.late ?? 0) / (w.n || 1)); if (h.length > 12) h.shift(); }
    const noise = this.noise;
    // (what the window that decided showed, kept with the move in the log: late frames of all, the long share, work)
    this.seen = { late: w.late, of: w.n, long: Math.round((w.longShare ?? 0) * 1000) / 1000, work: Math.round((w.work ?? 0) * 10) / 10, noise: Math.round(noise * 1000) / 1000, slong: Math.round((w.steadyLongShare ?? 0) * 1000) / 1000, debt: Math.round(this.meter.debt ?? 0) };
    const pins = this.applyPins(), T = this.pacer.tiers(), last = this.last, slot = this.slot;
    // the outside-limit probe: did the lowest GPU step change the pace?
    if (this.probe) {
      const p = this.probe; this.probe = null; this.g = p.g;
      // no: the browser or display sets it (a cap seen in the callbacks: its interval) - if it's a rate one sets, and the
      // browser calls back no sooner at the lowest step either. The frames alone can't say: the gate holds them to the
      // tier, so at 30 fps a GPU a little too slow for it (36 ms) showed 33 at best at the lowest step, "no change", and an
      // iPhone was taken for one in power saving; and one that took 24 ms whatever it drew was held to 42 fps
      const iv = p.cap || this.limitAt(p.mid), calls = p.calls.sort((a, b) => a - b), sooner = calls.length >= 8 && calls[Math.floor(calls.length * 0.1)] < iv * 0.85;
      if (iv && !sooner && w.mid > p.mid * 0.88) {
        this.pacer.limit = iv; this.k = 0; this.why = `outside limit ${Math.round(1000 / iv)} fps`;
        this.onExternal?.(Math.round(1000 / iv));
        this.probeWait = 20000;
      } else {
        // (frames at half the rate or worse, and the lowest step mended it: on from half-way there, not a few steps at a
        // time from where they were far too slow)
        if (p.mid > slot * 1.9 && w.share < 0.22) this.g = Math.min(last ? this.P.steps.length - 1 : this.P.keep, p.g + Math.ceil((this.P.steps.length - 1 - p.g) / 2));
        this.why = 'gpu-bound (probe)'; this.probeWait = Math.min(300000, this.probeWait * 2);
      }   // (a GPU at 30 fps calls back no faster either: probe it less and less)
      this.probedAt = now; this.restart(); this.push('probe');
      return;
    }
    // a trial running: did the step up cost frames?
    if (this.trial) {
      const t = this.trial;
      t.late += w.steadyLate; t.of += w.n; t.bad += bad ? 1 : 0; if (w.steadyLate > t.worst) { t.worst = w.steadyLate; t.worstOf = w.n; }   // (a hitch's spike isn't the step's cost: frames slipping again and again are)
      // From a step that holds, one slow window isn't the trial's cost either, it's a patch: two are - three, back up to
      // a step that held before - or late frames in the others too
      const late = t.late - (t.calm ? t.worst : 0), of = t.of - (t.calm ? t.worstOf : 0);
      t.over += w.over ?? 0; t.kept += w.kept ?? 0;
      const back = this.P.enough && last && t.k === this.k && t.g > this.g && this.g >= this.floorStep;   // (P.enough)
      if (back ? w.mid > slot * 1.5 || (t.kept > 20 && t.over > t.kept * slot * this.P.enough) : t.calm ? t.bad >= (t.held ? 3 : 2) || (!t.held && late >= 3 && late / of > Math.max(0.06, noise * 2)) : w.steadyFast || (late >= 3 && late / of > Math.max(0.06, noise * 2))) {
        if (t.g !== this.g) delete kept[this.g];
        this.k = t.k; this.g = t.g; this.c = t.c; this.trial = null; this.fail(t.key);
        this.why = `trial ${t.key} failed`; this.seen = { ...this.seen, trialLate: t.late, trialOf: t.of }; this.restart(); this.push('revert');
        // a faster rate at which the browser called back no faster than before, not once: its own limit, most likely - asked now,
        // not after three more such tries (a desktop held to 30 fps had made four in two minutes)
        const cap = t.key === 'rate' && !this.pacer.limit && pins.gpu == null && w.work < w.mid * 0.5 && now - this.probedAt > this.probeWait ? this.capped(this.slot) : 0;
        if (cap) { this.probe = { mid: w.mid, g: this.g, cap, calls: [] }; this.g = this.P.steps.length - 1; this.why = 'probing for an outside limit'; this.push('probe'); }
        return;
      }
      if (++t.n < t.need) return;
      this.climbs[t.key] = { at: now, wait: this.wait[t.key] || 0 };
      this.wait[t.key] = 0; this.trial = null; this.why = `trial ${t.key} held`;
      const from = kept[t.g];
      if (t.k === this.k && t.g !== this.g && !kept[this.g] && from?.n >= 200) kept[this.g] = { n: 200, over: from.over * 200 / from.n };
    }
    // CPU-bound: the work over the slot, and a good part of the frame as it came - work of 35 ms in frames 200 ms apart
    // is not what holds them back (a weak GPU on a desktop had its CPU levels taken one by one at 4 fps for minutes
    // while its GPU step never moved)
    const cpuBound = w.work > slot * 0.85 && !(w.mid > w.work * 2.5);
    if (w.miss && (w.fast || (w.late !== 0 && !(w.longShare <= Math.max(0.06, noise * 2))))) {
      this.good = 0;
      // the frames turned far too slow within this window: the next, all of it slow, says how far down to go (moved a
      // step by the half of it, the governor had half a second more to wait before it could move again)
      if (w.tail > slot * 1.9 && w.mid <= slot * 1.9) return;
      // a slow patch at a step that holds: wait for it to pass, unless it goes on (four windows of the last eight; two
      // where the frames take half as long again as they should) or is far too slow (twice as long: at once)
      if (this.patient(this.g) && this.bad.filter(Boolean).length < (w.mid > slot * 1.9 ? 1 : w.mid > slot * 1.5 ? 2 : 4)) return;
      // no better off lower down, and nothing past it: a step down now and then all the same, to see whether that still holds
      if (last && !cpuBound && this.noBetterBelow(this.g)) { if (!this.can('down')) return; this.next.down = now + PATIENT.again; w.share = Math.min(w.share, 0.6); }
      delete kept[this.g];
      // moves on a track that bought nothing, twice: the other track gets the blame for a while - if it could be the
      // limit (a GPU step's saving can be too small to show; the CPU is only suspected with work near the slot). The
      // move counts if it was this window's or the one before (or under 3 s ago): at a few frames a second a window
      // takes seconds, and by time alone no move had ever counted
      const recent = this.lastMove && (now - this.lastMove.at < 3000 || this.wins - this.lastMove.win <= 2);
      if (recent && w.share >= this.lastMove.share * 0.75) {
        const m = this.lastMove, other = m.track === 'gpu' ? 'cpu' : 'gpu';
        if (++this.noGain[m.track] >= 2 && now >= this.blameUntil && (other === 'gpu' || w.work > slot * 0.6)) { this.noGain[m.track] = 0; this.blame = other; this.blameUntil = now + 20000; }
      } else if (this.lastMove) this.noGain[this.lastMove.track] = 0;
      let track = now < this.blameUntil ? this.blame : cpuBound ? 'cpu' : 'gpu';
      if (track === 'cpu' && (pins.cpu != null || this.c >= this.cpuMax)) track = 'rate';
      // steady, light, well over the slot - or callbacks capped at about the slot: an outside limit, or the GPU? (not
      // while the CPU is the limit)
      const cap = this.pacer.limit ? 0 : this.capped(slot);
      if (!cpuBound && !this.pacer.limit && ((w.steady > 0.85 && w.mid > slot * 1.3) || cap) && w.work < w.mid * 0.5 && now - this.probedAt > this.probeWait && pins.gpu == null) {
        this.probe = { mid: w.mid, g: this.g, cap, calls: [] }; this.g = this.P.steps.length - 1; this.why = 'probing for an outside limit'; this.restart(); this.push('probe');
        return;
      }
      // the page's work over the slot, all its levels given up and no slower rate to go to, and the frames longer still than that work: the
      // rest of it is the GPU's, and the picture goes (an old laptop had stayed at 11-14 fps, 62 ms of GPU a frame, for work of 30-64)
      if (track === 'rate' && last && w.mid > Math.max(slot * 1.4, w.work * 1.1)) track = 'gpu';
      if (track === 'gpu') {
        const floor = this.floorNow(last, slot, w.mid);
        if (pins.gpu == null && this.g < floor) {
          const from = this.g;
          this.g = Math.min(floor, this.g + (w.share > 0.6 ? 3 : 1));
          // (given up again soon after its trial held: the trial had been too short to show it, and counts as a failed one)
          // (every step given up in this move: climbed one after another while it was quiet, only the last had counted)
          for (let i = from + 1; i <= this.g; i++) {
            const up = this.climbs['g' + i]; delete this.climbs['g' + i];
            if (up && now - up.at < GIVEN_UP) { this.wait['g' + i] = up.wait; this.fail('g' + i); }
          }
          this.why = 'gpu-bound'; this.lastMove = { track: 'gpu', share: w.share, at: now, win: this.wins };
          this.restart(); this.push('gpu down');
          return;
        }
        // nothing left to give up in the picture (the steps pinned, or at the last): what the page does itself comes off the frame
        // next, where the two add up (P.cpuIfLate, a CPU level) - given back a level at a time once there's room
        const c = Math.min(this.cpuMax, this.P.cpuIfLate ?? 0);
        if (pins.cpu == null && this.c < c) {
          this.fail('c' + (this.c + 1)); this.c = c; this.why = 'gpu-bound, nothing left in the picture'; this.lastMove = null;
          this.restart(); this.push('cpu down');
          return;
        }
        track = 'rate';
      }
      if (track === 'cpu') {
        this.c++; this.why = 'cpu-bound'; this.lastMove = { track: 'cpu', share: w.share, at: now, win: this.wins };
        this.restart(); this.push('cpu down');
        return;
      }
      if (!last && !pins.fps && !w.fast && w.mid < slot * 1.3 && this.bad.filter(Boolean).length < 2 && this.seenAt[this.k]?.[this.g]?.n > PATIENT.own) return;   // (one slow window of a scattered few isn't the rate's: the next tells)
      if (!last && !pins.fps) {   // a tier down, and spend the room on the picture
        // (back at a rate it had been at: the step it stood at there, not the whole climb from P.trial once more)
        this.k++; if (pins.gpu == null) this.g = Math.min(this.g, this.stood[this.k] ?? this.P.trial, this.P.steps.length - 1);
        // (a rate whose trial held and that's given up again within a few minutes: the waits its failed trials had earned stand, or a
        // machine just able to hold it in a quiet moment went to and fro between the two all game)
        const up = this.climbs.rate; delete this.climbs.rate;
        if (up && now - up.at < GIVEN_UP * 2) this.wait.rate = Math.max(this.wait.rate || 0, up.wait);
        this.triedRate = now; this.fail('rate'); this.why = cpuBound ? 'cpu-bound at the last level' : 'gpu-bound at the floor';
        this.lastMove = null; this.restart(); this.push('fps down');
      }
      return;
    }
    // no pressure: after two quiet windows, one trial step up
    this.lastMove = null;
    if (++this.good < 2 || this.downOnly) return;
    if (w.steadyLongShare > Math.max(0.03, noise * 1.5) && !this.holds(this.g)) {
      // never quiet enough to try a step up: is the lateness this step's, or the device's whatever it draws? A step
      // down shows it (after ~5 s of this; from the same step again after 20 s, doubling, as a failed trial)
      if (pins.gpu == null && this.g < (this.P.enough ? this.floorNow(last, slot) : this.P.steps.length - 1) && ++this.blocked >= 10 && this.can('n' + this.g)) {
        this.blocked = 0; this.wait['n' + this.g] = Math.min(180000, (this.wait['n' + this.g] || 10000) * 2); this.next['n' + this.g] = now + this.wait['n' + this.g];
        this.g++; this.why = 'is the lateness the step\'s?'; this.restart(); this.push('noise');
      }
      return;
    }
    this.blocked = 0;
    const begin = (key, need, why, f) => { this.trial = { key, k: this.k, g: this.g, c: this.c, n: 0, need, late: 0, of: 0, over: 0, kept: 0, bad: 0, worst: 0, worstOf: 0, calm: key !== 'rate' && this.patient(this.g) }; f(); this.why = why; this.restart(); this.push('try ' + key); };
    // back up a tier: if the work, less what the CPU levels still in hand would save, fits 80% of the faster slot
    // (a policy that puts the picture first - P.rateLast, Auto preferring sharpness - tries it only from the best step:
    // a faster rate starts lower down the list, and the climb back up the steps comes first)
    if (this.k > 0 && !pins.fps && this.can('rate') && (!this.P.rateLast || this.g === 0 || pins.gpu != null)) {
      const faster = 1000 / T[this.k - 1], spare = pins.cpu != null ? 0 : this.cpuMax - this.c;
      // the game's measured GPU frame (gpuFrame(): ms, where it has a timer), at a step the trial would keep: one that
      // can't fit the faster slot is no trial - look again in a while (an Intel laptop at 30-37 ms of GPU a frame had
      // tried 60 fps again and again, each time a second of late frames)
      const gm = this.gpuFrame?.(pins.gpu != null ? this.g : Math.max(this.g, this.P.trial ?? 0)) ?? null;
      // (but asked for all the same now and then: a GPU clocked down at the slower rate takes longer over a frame than it would at the faster)
      if (gm != null && gm + (this.adds ? w.work : 0) > faster * 0.85 && now - (this.triedRate ??= now) < RATE_WAIT / 2) this.next.rate = now + 20000;
      else if (w.work * (1 - this.cpuGain) ** spare < faster * 0.8) {
        this.triedRate = now; this.stood[this.k] = this.g;
        return begin('rate', 4, 'headroom for a faster rate', () => {
          this.k--;
          if (pins.gpu == null) this.g = Math.max(this.g, this.P.trial);
          while (pins.cpu == null && this.c < this.cpuMax && w.work * (1 - this.cpuGain) ** (this.c - this.trial.c) > faster * 0.8) this.c++;
        });
      }
    }
    if (pins.cpu == null && this.c > this.cpuFloor && w.work * (1 + this.cpuGain) < slot * 0.78 && this.can('c' + this.c)) return begin('c' + this.c, this.holds(this.g) ? 3 : 2, 'cpu headroom', () => this.c--);
    // (a step up that reallocates - P.alloc[i]: going to step i allocates buffers, a long frame - waits for a moment
    // the game says is safe: dead, a menu, the map - or, none coming, 20 s: a phone's every step up in size
    // reallocates its targets, and a player who didn't die sat at the lowest step all game)
    if (pins.gpu == null && this.g > 0 && this.can('g' + this.g) && this.can('up')) {
      // (measured, a better step's frame that leaves nothing over for a fight isn't tried: an iPhone climbed to one while it was
      // quiet, 29 of its 33 ms gone, and the first explosions two seconds later came at 5 frames a second. One frame at a time, a
      // fifth of the slot stays free: past it frames miss the refresh they're for now and then, see Pacer.gate)
      const gm = this.gpuFrame?.(this.g - 1) ?? null;
      if (gm != null && gm + (this.adds ? w.work : 0) > slot * (this.P.enough && last && this.g > this.floorStep ? 1 : this.adds ? 0.8 : 0.9)) { this.next['g' + this.g] = now + 20000; return; }
      const waited = now - (this.allocSince ??= now);
      if (!this.P.alloc?.[this.g - 1] || this.safe() || waited > 20000) {
        const held = this.holds(this.g - 1);
        return begin('g' + this.g, held ? 4 : this.holds(this.g) ? 3 : 2, 'gpu headroom', () => { this.g--; this.trial.held = held; });
      }
    }
  }
}
