// Frame pacing: the display's refresh, the frame rates that pace evenly on it (whole divisors), and the gate that
// skips refreshes to hold one of them. No DOM: the times are passed in (ms, as requestAnimationFrame gives them).
//
// Refresh: first the grid fit (fitRefresh): requestAnimationFrame's times sit on the display's refresh grid, whatever
// number of refreshes a busy thread or GPU skips, so the window's timestamps are tested against each common rate from
// 48 Hz up, and the slowest grid that holds nearly as many of them as the best one is the refresh. 60 Hz times never
// fit a 90 Hz grid (they fall on two phases of it), and a thread busy for 2 and 3 refreshes of a 120 Hz display fits
// 120, not 60. Only when no grid holds them (a variable refresh, an odd rate, times far off their refresh) the
// interval method: a low percentile (p25) of the intervals over ~60 of them, snapped to the nearest display rate (RATES)
// within 5% of it - near none, the window says nothing - and intervals that aren't whole multiples of it mean it's a
// multiple of the real refresh.
// Either way a faster refresh is taken once three windows in a row agree (one window taken at once read a 60 Hz
// display as 90 Hz in Safari and held a storm at an uneven 45 fps); a slightly slower one (an estimate taken too low),
// or a common rate slower by a ratio that isn't whole (90 back to 60), after three. A much slower one is never taken
// from timings alone - a slow GPU makes refreshes look slow too: an outside limit (a browser's power saving) is set by
// the governor after a probe (limit), and lifted here when refreshes come faster again.
//
// Tiers: the refresh's whole divisors from the cap down. A game can also offer the cap itself on a faster display
// where it falls between divisors. The gate then alternates intervals to hold that rate on average.

// The refresh rates displays really run at. The estimate is only ever one of these: anything else read from frame
// times is the load, not the display - a phone GPU-bound at 18 ms a frame on its 60 Hz screen had been read as
// 55.56 Hz, taken as a refresh a little slower than 60, and paced to 56 fps, unevenly.
const RATES = [60, 75, 90, 100, 120, 144, 165, 240];
const isRate = (ms) => RATES.some((hz) => Math.abs(1000 / hz - ms) < 0.02);
// the display rate an interval (ms) is within 5% of, as its interval; 0 when it's near none
export function snapRefresh(ms) {
  let best = 0, off = 0.05;
  for (const hz of RATES) { const d = Math.abs(ms * hz / 1000 - 1); if (d < off) { off = d; best = 1000 / hz; } }
  return best;
}

// The refresh interval (ms) whose grid the timestamps sit on, or 0 if none does. A grid holds the times when nearly
// all of their phases on it fall inside one window (its densest, round the circle), less what chance would put there
// (random times fill the window's share of the interval). Of the grids that hold them, the slowest: a slower grid's
// points are on every faster grid that divides it, so the slowest is the refresh.
//  1. Strict: a window of 20% of the interval (2 ms at least), within 0.05 of the best grid, which must hold 70%.
//     A thread busy for 2 and 3 refreshes of a 120 Hz display (16.7 and 25 ms) fits 120, not 60.
//  2. Late callbacks: a callback is only ever late, never early. Late by a fixed few ms (a thread or GPU busy at the
//     refresh), 60 Hz times sit on two phases a third of the interval apart - which a 180 Hz grid holds strictly. So
//     each slower common rate the strict grid divides (180: 90, 60) is tried: if the times use only a run of the
//     strict grid's steps within it, starting on time and spanning at most 40% of its interval, never all of them,
//     the slower one is the refresh and the rest is lateness (on a real 180 Hz display a busy thread lands on every
//     step in turn). 60 Hz times use both of a 90 Hz grid's halves, so they never read as 90.
//  3. No strict grid (callbacks late by anything up to several ms): the same test with a window of 40%.
// (the grids tried: the display rates, and 180 Hz, which late 60 Hz callbacks sit on strictly - 2. above - before
// they're read as 60; a fit that ends on a grid that's no display rate is none)
const FIT_RATES = [...RATES, 180].sort((a, b) => a - b);
function holds(stamps, P, frac) {
  const n = stamps.length, t0 = stamps[0], w = Math.max(2, P * frac), ph = stamps.map((t) => ((t - t0) % P + P) % P).sort((a, b) => a - b);
  let most = 0, at = 0;   // the densest window [ph[i], ph[i] + w), round the circle
  for (let i = 0, j = 0; i < n; i++) {
    if (j < i) j = i;
    while (j < i + n && (ph[j % n] + (j >= n ? P : 0)) - ph[i] < w) j++;
    if (j - i > most) { most = j - i; at = ph[i]; }
  }
  const chance = w / P;
  return { P, score: (most / n - chance) / (1 - chance), at };
}
function slowest(stamps, frac) {
  const fits = FIT_RATES.map((hz) => holds(stamps, 1000 / hz, frac)), best = Math.max(...fits.map((f) => f.score));
  if (best < 0.7) return null;
  return fits.filter((f) => f.score >= best - 0.05).reduce((a, f) => (!a || f.P > a.P ? f : a), null);
}
export function fitRefresh(stamps) {
  if (stamps.length < 30) return 0;
  const strict = slowest(stamps, 0.2);
  if (!strict) { const loose = slowest(stamps, 0.4); return loose && isRate(loose.P) ? loose.P : 0; }
  const F = strict.P, t0 = stamps[0], n = stamps.length;
  let out = F;
  for (const k of [2, 3, 4, 5]) {   // the slower common rates F divides
    const S = F * k;
    if (!FIT_RATES.some((hz) => Math.abs(1000 / hz - S) < 0.02)) continue;
    const use = new Array(k).fill(0);
    for (const t of stamps) use[Math.round((((t - t0 - strict.at) % S + S) % S) / F) % k]++;
    const on = use.map((c) => c >= n * 0.08);
    if (on.every(Boolean)) continue;
    // the steps used are one run round the circle: from its first (on time) to its last (the latest callbacks)
    const first = on.findIndex((v, i) => v && !on[(i + k - 1) % k]);
    let len = 0; while (len < k && on[(first + len) % k]) len++;
    if (on.filter(Boolean).length === len && (len - 1) * F <= S * 0.4 + 0.5) out = S;
  }
  return isRate(out) ? out : 0;
}

const WAITS = 0.9;   // (gate, lock: up to this share of the slot spent, a callback before the due refresh waits for it. Modelled from 20 to 34 ms a frame, the best of 0 to 1)
export class Pacer {
  constructor({ maxFps = 60, minFps = 29.5, vsync = 1000 / 60, fractionalCap = false, lock = false } = {}) {
    Object.assign(this, { maxFps, minFps, vsync, fractionalCap, lock });   // (lock: hold the due times on the display's refreshes: see gate)
    this.refreshAt = null; this.astray = 0; this.turned = false;   // a refresh's time, as last seen; the last callback was turned away
    this.busy = 0;   // how long after a drawn frame the next callback comes (ms, evened out)
    this.limit = 0;   // an outside limit's frame interval (ms), 0: none
    this.fitted = false;   // the last window's estimate came from the grid fit
    this.window = [];      // the last window's intervals in order (ms, for telemetry)
    this.calls = []; this.drawnAt = 0; this.pace = { frames: 0, late: 0, gate: 0, none: 0, log: [] };
    this.stamps = []; this.raws = []; this.last = 0; this.slowerSeen = 0; this.fasterSeen = 0; this.fasterEst = 0; this.muchSlower = 0; this.due = 0;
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
    if (this.fractionalCap && hz > this.maxFps && out[0] < this.maxFps - 0.05) out.unshift(this.maxFps);
    return out;
  }
  // every refresh, before the gate: 'faster' | 'lifted' when the estimate moved (the tiers changed), else null
  tick(now) {
    const d = now - this.last; this.last = now;
    if (d > 2 && d < 100) { this.raws.push(d); this.stamps.push(now); } else this.stamps = [now];   // (a gap: the grid fit starts afresh)
    if (this.raws.length < 60) return null;
    this.window = this.raws.slice();
    const fit = fitRefresh(this.stamps);
    this.stamps = [now];
    const s = this.raws.sort((a, b) => a - b);
    // the low quarter (a busy thread makes intervals long, never short), then the middle of the intervals clustered
    // round it: refresh timestamps jitter (a ProMotion display, Safari's coarse timers), and the quarter alone sat a
    // jitter below the real refresh - 7.9 ms on a 120 Hz display, outside the snap, and the pace lost its 60 fps
    const lo = s[15], near = s.filter((d) => d > lo * 0.85 && d < lo * 1.25);
    let est = snapRefresh(near.length >= 8 ? near[near.length >> 1] : lo);   // (0: near no display rate)
    // A busy main thread never sees two refreshes in a row, so the low intervals can be two refreshes long: on a
    // 120 Hz display 16.7 and 25 ms, read as 60 Hz. Intervals that aren't multiples of the estimate (25 of 16.7) give
    // it away: take the slowest refresh that most of them are multiples of.
    const off = (v) => s.filter((d) => { const m = d / v; return Math.abs(m - Math.round(m)) * v > Math.max(1.2, v * 0.12); }).length / s.length;
    if (est && off(est) > 0.1) for (const k of [2, 3, 4]) { const v = snapRefresh(est / k); if (v && off(v) <= 0.1) { est = v; break; } }
    // (an outside limit is lifted only by intervals that come faster: 30 fps times sit on the 60 Hz grid too)
    const byIntervals = est;
    this.fitted = !!fit; if (fit) est = fit;
    this.raws = [];
    let moved = null;
    if (!est) { this.fasterSeen = 0; this.fasterEst = 0; this.slowerSeen = 0; this.muchSlower = 0; return null; }   // (no display rate in this window: it changes nothing)
    // (and only by the intervals themselves: under a cap, frames taking 35-45 ms aren't multiples of 33.3, and the
    // multiples rule above read them as a 60 Hz refresh and lifted a cap still there)
    if (this.limit && byIntervals && byIntervals < this.limit * 0.8 && lo < this.limit * 0.8) { this.limit = 0; moved = 'lifted'; }
    // Faster: once three windows in a row agree on it. Taken from one window, a jittery one (Safari's timestamps while
    // the GPU is busy) read a 60 Hz display as 90 Hz, and nothing below brought it back. And only when the intervals
    // say faster too: the grid fit's window is at least 2 ms, nearly half of a 240 Hz refresh, so callbacks a few ms
    // off their 120 Hz grid under load (Chrome on a 120 Hz Mac, the GPU busy) fitted 240 while every interval was 8.3.
    // And only to a refresh most intervals are whole multiples of: an iPhone at 30 fps calls back at scattered times
    // (3-34 ms apart, averaging ~21), and a window of them read its 60 Hz display as 67, 75, 100 or 111 Hz - three in
    // a row agreed now and then, and Auto paced to 37 fps (111 / 3) and dropped the picture to its floor to hold it.
    if (est < this.vsync * 0.97 && byIntervals && byIntervals < this.vsync * 0.97 && off(est) <= 0.25) {
      this.fasterSeen = this.fasterEst && Math.abs(est / this.fasterEst - 1) < 0.03 ? this.fasterSeen + 1 : 1;
      this.fasterEst = est; this.slowerSeen = 0; this.muchSlower = 0;
      if (this.fasterSeen >= 3) { this.vsync = est; this.fasterSeen = 0; this.fasterEst = 0; return moved || 'faster'; }
      return moved;
    }
    this.fasterSeen = 0; this.fasterEst = 0;
    const ratio = est / this.vsync, whole = Math.round(ratio), isWhole = whole >= 2 && Math.abs(ratio - whole) < whole * 0.03;
    const steady = s[6] >= est * 0.94 && s[45] <= est * 1.06;
    // Slower, a little (an estimate taken too low): three windows in a row. Slower by a ratio that isn't whole and
    // steady (90 Hz read for a 60 Hz display: 1.5x): the old estimate can't be the refresh - real intervals are whole
    // refreshes - so the same three windows; only to a common display rate of 48 Hz or more, which a busy GPU's pace
    // seldom is (a slow GPU makes refreshes look slow too), and steady or fitted to its grid.
    // ("A little" is under 10%: up to 1.4x had let a phone GPU-bound at 21-22 ms a frame, its timestamps too jittery
    // for the grid, re-read its 60 Hz display as 48 or 45.45 Hz in three windows and pace to that, unevenly.)
    const common = est <= 1000 / 48 + 0.01 && RATES.some((hz) => Math.abs(est - 1000 / hz) < 0.01);
    if (ratio > 1.03 && (ratio < 1.1 || (!isWhole && common && ratio <= 4.2 && (steady || this.fitted)))) { if (++this.slowerSeen >= 3) { this.vsync = est; this.slowerSeen = 0; this.muchSlower = 0; return moved || 'faster'; } }
    else this.slowerSeen = 0;
    // A whole multiple slower (2x-4x), steady, window after window (~8 s): the estimate was a glitch - a burst of quick
    // callbacks (a reload, the page shown again) read a 120 Hz display as 240 Hz, and taken by the rule above it
    // stayed for the session, every tier between 60 and 30 then unholdable (on the real refresh their frames come 2 and
    // 3 refreshes apart). Only whole multiples: a GPU-bound pace is steady too but seldom one; if it is, the cost is
    // the tiers in between until frames come faster again, which the first rule takes in three windows.
    // Steady here within 15%: Chrome on a 120 Hz Mac delivers refreshes in early / late pairs (7.5 and 9.2 ms round
    // 8.3), so the 6% test above failed most windows, the count started again each time, and a 240 Hz reading stayed
    // for minutes - its gate allowing half as early a refresh, those pairs made frames late and the governor stepped
    // down and held the rate down for nothing. 15% still can't take a 2x for a 1.5x or 3x.
    const roughly = s[6] >= est * 0.85 && s[45] <= est * 1.15;
    if (!this.limit && isWhole && whole <= 4 && roughly) {
      if (++this.muchSlower >= 8) { this.vsync = est; this.muchSlower = 0; return moved || 'faster'; }
    } else this.muchSlower = 0;
    return moved;
  }
  // should this refresh draw a frame, to hold `fps`? Due times accumulate (one interval after the last due time),
  // so a rate the refresh doesn't divide still averages out; after a hitch it starts afresh. A frame is drawn on the
  // refresh nearest its due time: one up to half a refresh early is that refresh, its timestamp early. (A fixed 1.5 ms
  // was too tight: Chromium on a 120 Hz Mac delivers a refresh now and then 1.6-2.3 ms early, then the next one late -
  // intervals of 6.7 and 10.3 ms round 8.3 - so the frame waited a refresh, came 25 ms after the last and the next
  // 8 ms after it: at a steady 60 fps, 3-6% of frames read late and the governor stepped the picture down for nothing.)
  //
  // lock (a policy's inTurn: Safari on an iPhone): there the callback after a drawn frame comes as soon as the page is
  // free again, 22-35 ms on and anywhere between two refreshes, while the one after a callback turned away comes at a
  // refresh (82% of a recorded phone's within 4 ms of one; of the others no more than chance). So those tell where the
  // refreshes are (follow), and the due times are held on them: wherever the first frame's callback happened to come,
  // they had lain anywhere, up to half a refresh off, and the callback at the right refresh was turned away by a ms or
  // two and the frame drawn a refresh late - half of all late frames at 30 fps, at any size of picture. And a callback
  // well before the due refresh waits for it (it comes on time then), so a frame's work always starts at a refresh and
  // has the same time to reach the screen: modelled with frames of 24 +- 3.5 ms, 92% of them stay up two refreshes, from 77%, and callbacks a refresh late go from 12% to 1.
  gate(now, fps) {
    if (!(fps > 0)) return true;
    const iv = 1000 / fps, V = this.vsync, k = iv / V, locked = this.lock && !this.limit && k > 1.5 && Math.abs(k - Math.round(k)) < 0.03;
    if (this.turned) this.follow(now);
    else if (this.drawnAt && now - this.drawnAt < 100) this.busy += (now - this.drawnAt - this.busy) * 0.1;
    // (frames that take nearly the whole slot have no time to wait: begun late, more of them miss the refresh they're for)
    const waits = locked && this.refreshAt != null && this.busy < iv * WAITS;
    this.turned = now < this.due - (waits ? Math.min(V * 0.5, Math.max(4, V * 0.3)) : V * 0.5);
    if (this.turned) { this.calls.push(now); return false; }
    this.note(now, iv);
    this.due = now - this.due > iv ? now + iv : this.due + iv;
    if (locked && this.refreshAt != null) this.due -= this.offRefresh(this.due);
    return true;
  }
  // how far a time is from the nearest refresh (ms, after it positive)
  offRefresh(t) { const e = t - this.refreshAt; return e - Math.round(e / this.vsync) * this.vsync; }
  // a callback at a refresh: the time kept follows it, evened out; a callback far from it twice in a row starts it afresh
  follow(now) {
    if (this.refreshAt == null || now - this.refreshAt > 20000) { this.refreshAt = now; this.astray = 0; return; }
    const e = this.offRefresh(now);
    if (Math.abs(e) < this.vsync * 0.3) { this.refreshAt = now - e * 0.6; this.astray = 0; }
    else if (++this.astray >= 2) { this.refreshAt = now; this.astray = 0; }
  }
  // What came before each late frame, for telemetry (takePace): a drawn frame more than a third of a refresh past
  // its slot is late, and the callbacks since the last drawn one tell why - 'gate': the gate turned one away that
  // came less than a refresh (less 2 ms) before the due time (its timestamp early, so the frame waited a refresh more:
  // the refresh before the due one would read a whole refresh early, or later); 'none': the
  // browser called back no sooner (a refresh the page or the system lost). `log` keeps the first few: the due time and
  // each callback after the last frame, in ms from it (a callback turned away as a number, the frame drawn last).
  note(now, iv) {
    const P = this.pace, prev = this.drawnAt, due = this.due, calls = this.calls;
    this.drawnAt = now; this.calls = [];
    if (!prev || now - prev > 250) return;
    P.frames++;
    if (now - prev <= iv + this.vsync * 0.35) return;
    P.late++;
    const near = calls.filter((t) => t > due - this.vsync + 2);
    if (near.length) P.gate++; else P.none++;
    const r = (t) => Math.round((t - prev) * 10) / 10;
    if (P.log.length < 24) P.log.push({ due: r(due), calls: [...calls.map(r), r(now)], why: near.length ? 'gate' : 'none' });
  }
  // the late frames since the last call, and why (see note); starts a new count
  takePace() { const P = this.pace; this.pace = { frames: 0, late: 0, gate: 0, none: 0, log: [] }; return P; }
}
