// Gridline's GPU steps for the quality governor (fieldkit/quality/governor.js), best first, per device class. A step is
// absolute: [scale, preset, relief, terrainLite?, up?] - the render scale in units of the device class's pixel budget (RES_TARGET, at
// up to 2 device pixels per CSS pixel; above 1 a phone renders past today's 100%, up to its native resolution at
// 2x), and the effects as a preset with a relief level on it (renderer.js QUALITY, RELIEF). The player's own preset
// stays for what isn't an effect (sandbag style). The fourth field can enable lite terrain before the weather cuts. The
// fifth, up: TAA in place of MSAA, the picture shown at `scale` but drawn that many times smaller a side.
//
// Tablets: docs/adaptive-plan.md. No step under 0.6 of the budget on a phone: an iPhone 12 mini sat at 0.48 at 30 fps, 678x313, too
// soft to see by, and a quarter of the pixels had saved it only ~3 ms of a 27 ms frame - its GPU frame hardly follows the
// pixels down there. A phone's own list: PHONE. Desktops: DESKTOP.
//
// keep: the worst step allowed before the frame rate drops a tier (floor: and at the slowest, before `enough` says so); trial: where a faster rate is tried and a slower
// one starts; start: a first run's step. Steps whose upgrade reallocates (MSAA or shadow map size) are
// found by the game (allocates) and only climbed into at safe moments.
const TABLET = [
  [1.2, 'medium', 0], [1.2, 'medium', 3], [1.2, 'low', 0], [1.0, 'low', 0], [1.0, 'low', 4],
  [0.85, 'low', 4], [0.85, 'low', 7], [0.72, 'low', 7], [0.6, 'low', 7], [0.48, 'low', 8],
];
// A phone's: medium at a middling size before any more pixels (1462x675 at the top on an iPhone 12 mini, then 1218x563: the user's
// call, after low at 1907x881 and 2119x979 - on a screen that small the grass and the shading show, the pixels don't), the
// effects given up there one level at a time (renderer.js RELIEF_TOUCH), and only then fewer pixels.
const PHONE = [
  [1.035, 'medium', 0], [0.8625, 'medium', 0], [0.8625, 'medium', 1], [0.8625, 'medium', 2], [0.8625, 'medium', 3], [0.8625, 'medium', 4],
  [0.8625, 'medium', 5], [0.8625, 'low', 7], [0.72, 'low', 7], [0.6, 'low', 7],
];
// what Auto preferring sharpness may ask for beyond them
export const SHARP_MORE = { phone: [[1.35, 'medium', 0], [1.2, 'medium', 0]] };
// A phone's for 60 fps (Auto preferring smoothness, the rate held at 60 and let float under it): the lightest level, `lean`, made for
// even frames - an iPhone 12 mini's took ~19 ms at 1218x563 on the lightest of PHONE's, and a quarter of the pixels saved it 5 of 28 (its
// tests of 9 and 21 December): what costs there is passes, draws and triangles, and a third frame dearer than the two before it. `ahead`: each frame drawn as soon as
// Safari has taken the last (main.js frame): 19 ms a frame -> 16.7, held, in the phone test of 30 December
export const PHONE_60 = { steps: [[0.8625, 'low', 9], [0.72, 'low', 9], [0.6, 'low', 9]], keep: 2, trial: 1, start: 1, cpuAtGpuFloor: 3, cpuIfLate: 3, inTurn: true, ahead: true };
// Whether 60 fps is worth aiming for on this phone when nobody asked for it by hand (Auto, main.js phone60): what its lightest step gives in play.
// Two of the last three stretches of 20 s there under 50 fps on average and it rests, at 30 and a fuller picture, `wait` minutes the first
// time, twice as long each time after, a day at most. A phone that has held it for a minute (`proven`, kept) can: slow now it's hot, and it's
// tried again within `hot` minutes (an iPhone 12 mini held 58 fps, slowed to 44 as it heated up, and held 60 the next morning - when it had
// been given up for a day). Five minutes held clear the count
export const SIXTY = { secs: 20, least: 50, proven: 60, held: 300, wait: 5, hot: 10, most: 1440 };
export class Sixty {
  constructor(storage = null, id = '', now = Date.now) {
    this.storage = storage; this.id = id; this.now = now; this.n = 0; this.until = 0; this.proven = false; this.ms = 0; this.frames = 0; this.good = 0; this.last = [];
    try { const v = JSON.parse(storage?.getItem('gl.sixty') || 'null'); if (v?.id === id) { this.n = v.n || 0; this.until = v.until || 0; this.proven = !!v.proven; } } catch {}
  }
  get off() { return this.now() < this.until; }
  get minutes() { return Math.max(0, Math.ceil((this.until - this.now()) / 60000)); }   // till it's tried again
  save() { try { this.storage?.setItem('gl.sixty', JSON.stringify({ id: this.id, n: this.n, until: this.until, proven: this.proven })); } catch {} }
  held(ms) {
    this.good += ms;
    if (this.good >= SIXTY.proven * 1000 && !this.proven) { this.proven = true; this.save(); }
    if (this.good > SIXTY.held * 1000 && this.n) { this.n = 0; this.save(); }
  }
  // a frame of play, ms after the last; least: drawn at the lightest step, nothing being tried. True: just given up
  frame(ms, least) {
    if (this.off || !(ms < 1000)) return false;
    if (!least) { this.held(ms); return false; }
    this.ms += ms; this.frames++;
    if (this.ms < SIXTY.secs * 1000) return false;
    const slow = this.frames * 1000 / this.ms < SIXTY.least;
    if (slow) this.good = 0; else this.held(this.ms);
    this.ms = this.frames = 0; this.last = [...this.last.slice(-2), slow];
    if (this.last.filter(Boolean).length < 2) return false;
    this.until = this.now() + 60000 * Math.min(this.proven ? SIXTY.hot : SIXTY.most, SIXTY.wait * 2 ** this.n++); this.last = []; this.save();
    return true;
  }
}
// A desktop's, in the user's order: a middling size (3/4 of the budget a side: 1920x1080 of 2560x1440, 1440x810 on a 1080p
// screen) and medium first, 60 fps held there by giving up single effects (renderer.js RELIEF), then high, then full size.
// Low at a middling size at 30 fps is the least, for integrated graphics (floor; `enough` lets a machine that can't hold that
// either go further). Everything between high 1 and medium 6 is drawn into the same targets, so no step there allocates: most
// of the longest freezes in play had come right after one that did.
const MIDDLE = [
  [0.75, 'high', 1], [0.75, 'medium', 1], [0.75, 'medium', 2], [0.75, 'medium', 3], [0.75, 'medium', 4], [0.75, 'medium', 5], [0.66, 'medium', 5],
  [0.66, 'medium', 6], [0.66, 'low', 7],
  // past the floor: a Chromebook on Intel UHD 600, 12-22 fps at 683x384
  [0.55, 'low', 7], [0.5, 'low', 8], [0.42, 'low', 8],
];
// High at full size: MSAA, then TAA drawing 1/1.25 and 1/1.5 a side with every effect kept.
// Timed on an M1 Pro (1920x937; town / field / high, ms): full size drawn at 1/1.5 with every effect 6.9 / 7.2 / 8.0, where
// 80% with FXAA and MSAA and fewer beams took 6.9 / 7.5 / 8.8. How much each flickers with the view
// creeping (the frame-to-frame change against a 4K picture's, four rounds; town / tall grass): MSAA and FXAA at full size
// 11.9 / 12.5, TAA drawn at 1/1.25 10.6 / 16.7, at 1/1.5 11.0 / 17.8, FXAA alone at 80% 15.0 / 20.5 - so MSAA stays the top
// step. A soldier 25-90 m off shows as clearly in all of them. TAA's own cost follows the size it's shown at (~3 of 9 ms at
// 2560x1440), so it's for the machines with room, not the middle.
const DESKTOP = [[1, 'high', 0], [1, 'high', 0, false, 1.25], [1, 'high', 0, false, 1.5], ...MIDDLE];
// and without TAA, on Windows (renderer.js noTaa: its programs would be compiled at their first draw, the whole browser waiting)
const NO_TAA = [[1, 'high', 0], [0.87, 'high', 0], [0.75, 'high', 0], ...MIDDLE];
export const GPU_STEPS = {
  // cpuIfLate: a phone's or tablet's browser has one frame under way at a time, so the page's work comes on top of the GPU's
  // (inTurn says so to the governor's own sums)
  // keep, a phone's: no fewer pixels than 1218x563 for the sake of 60 fps - 30 there instead
  // enough: and at 30 no fewer either, unless it's under ~27 fps for five seconds on end (an iPhone had gone down to 1017x470
  // for half a second of the killcam's, and stayed there)
  phone: { steps: PHONE, keep: 7, enough: 0.12, trial: 5, start: 5, cpuAtGpuFloor: 3, cpuIfLate: 3, inTurn: true },
  tablet: { steps: TABLET, keep: 8, trial: 5, start: 5, cpuIfLate: 3, inTurn: true },
  // keep: medium with its dearer effects off, at a middling size, is the least for 60 fps; 30 from there. floor: at 30, low at that size
  desktop: { steps: DESKTOP, keep: 10, floor: 11, enough: 0.12, trial: 9, start: 5 },
};

const WINDOWS = { ...GPU_STEPS.desktop, steps: NO_TAA };
// Intel's integrated graphics start further down: 60 fps at a middling size with a few effects off is about what they hold
const INTEL = { ...WINDOWS, start: 7 };

// How much of a frame's drawing calls was waiting (ms, for Auto: `take` gives the page's work without it). With the graphics card
// slow the browser's buffer of commands stands full, and the page waits in whatever drawing call comes next: on a GTX 1080 whose
// driver had left it at 708 of 1607 MHz the same frame's drawing took 15.8 ms instead of 3.9, its soldiers no longer than ever. Taken for the
// page's own work, that had Auto give up the processor's levels, which bought nothing, and leave the picture as it was. What's
// usual on this device is learnt as it plays (quickly down, over minutes up); drawing far over it counts as waiting, but not as
// far as the rest of the frame has grown with it: a processor slowed by its heat is slow at everything
export class DrawWait {
  constructor() { this.usual = 0; this.rest = 0; this.wait = 0; }
  take(work, draw) {
    if (!(draw > 0)) return work;
    const rest = Math.max(0.1, work - draw), learn = (was, v) => was + (v - was) * (v < was ? 0.08 : 0.0001);
    this.usual = learn(this.usual || draw, draw); this.rest = learn(this.rest || rest, rest);
    const u = this.usual * Math.max(1, rest / this.rest);
    this.wait = Math.max(0, draw - Math.max(u * 1.75, u + 2));
    return Math.max(0, work - this.wait);
  }
}

// where Auto draws the simple ground (renderer.js T_LITE) at every step: phones, whose screens hardly show what it lacks (rock close by
// in flat facets, no ripples in the sand), and Intel's integrated graphics, with nothing to spare: the user's call, 2026-12-29, from pictures
export const simpleGroundFor = (device, gpu = '') => device === 'phone' || device === 'desktop' && /\bIntel\b/i.test(gpu) && !/\b(?:Arc|SwiftShader)\b/i.test(gpu);

export function gpuStepsFor(device, renderer = '') {
  if (device === 'desktop' && /Direct3D/i.test(renderer)) return /\bIntel\b/i.test(renderer) && !/\b(?:Arc|SwiftShader)\b/i.test(renderer) ? INTEL : WINDOWS;
  return GPU_STEPS[device];
}

// What a frame at a step takes the GPU (ms), reckoned from one measured at another (probe: { ms, px, preset, relief }, main.js
// gpuProbe). By the pixels (px, the step's): as half a million more of them, the part that doesn't follow them - 40 probes of an
// iPhone 12 mini at low, relief 7: 10 ms at 848x391, 12.5 at 1201x555, 17.5 at 1413x652, 21-24 at 1907x881, 32 at 2119x979.
// By the effects (COST, a phone's: the lightest 1): low's and medium's ends from the same probes (12-15 ms and 30 at
// 1218x563), what lies between by each step's time on an M1 Pro. Null for a preset without figures.
const COST = {
  low: [1.55, 1.5, 1.5, 1.5, 1.4, 1.15, 1.05, 1, 1, 1],   // (9, lean: not timed on a phone, so no lighter than 7)
  medium: [2.2, 1.77, 1.61, 1.43, 1.27, 1.06, 1.03, 1, 1, 1],
};
// simple: the simple ground is on (simpleGroundFor): a tenth off the levels that had the full one (0-4; measured 9-17% at a phone's size)
export function estimateFrame(probe, [, preset, relief = 0], px, simple = false) {
  const cost = (p, l) => COST[p]?.[l] * (simple && l < 5 ? 0.9 : 1), a = cost(probe?.preset, probe?.relief || 0), b = cost(preset, relief);
  return a && b && probe.px > 0 ? probe.ms * (b / a) * (px + 5e5) / (probe.px + 5e5) : null;
}

// The least a frame at a step can take on a GPU with a timer, from one timed at another (seen: { ms, px, preset, relief }): by the pixels
// as above; of the effects only that lighter ones save something, at most a fourteenth a level and a quarter for the low preset,
// and heavier ones nothing. For saying no to a step or a rate that can't fit, never for how well one will do
export function atLeast(seen, [, preset, relief = 0], px) {
  const levels = relief - (seen.relief || 0) + (preset === 'low' && seen.preset !== 'low' ? 4 : 0);
  return seen.ms * (px + 5e5) / (seen.px + 5e5) * 0.93 ** Math.max(0, levels);
}

// What the GPU's timer has seen, and the least a step can take by it (for the governor's gpuFrame: it says no to a step or a rate that
// can't fit). A chip's clock follows its load: one with time to spare is let slow down until a frame about fills its slot. Intel's in
// four laptops took 11-13 ms over a picture at 60 fps and 24-28 over the same one at 30, and 24 at 806x433 on low: taken for what the
// chip could do, that kept them at 30 fps, and at such a picture, minutes after what had slowed them down was over. So a frame that
// leaves some of its slot free says only that the chip could do it in half the time, if asked; one that fills it is what it can do
// (or near it: a trial and its waits tell the rest). Of the last few minutes the quickest counts
export class GpuSeen {
  constructor(keep = 300000) { this.keep = keep; this.list = new Map(); }
  note(ms, [, preset, relief = 0], px, fps, now) { this.list.set(`${preset} ${relief} ${px} ${Math.round(fps)}`, { ms, px, preset, relief, at: now, room: ms < 900 / fps }); }
  least(step, px, now) {
    let least = null;
    for (const [k, e] of this.list) {
      if (now - e.at > this.keep) { this.list.delete(k); continue; }
      const ms = atLeast(e, step, px) * (e.room ? 0.5 : 1);
      if (least == null || ms < least) least = ms;
    }
    return least;
  }
}

// The steps a device's own benchmarks found buy nothing. tables: the step timings of one or more runStepBench results
// (views, and runs: [{ def, frame }] each, def the step joined with spaces). Each step's frame time is its mean over
// the tables, and a step is left out when it costs at least `margin` of the cheapest better step that stays: one
// timing of a step jumps by a millisecond in ten from view to view and run to run (an iPhone's lowest four steps
// all came out at 9-11 ms, which of them was dearest changing from run to run), so neither one table nor the step
// just above decides. The first step always stays. Returns the defs left out.
export function uselessSteps(tables, margin = 0.95) {
  tables = tables.filter((rows) => rows?.length);
  if (!tables.length) return [];
  const mean = (def) => { const v = tables.map((rows) => rows.find((r) => r.def === def)?.frame).filter((f) => f > 0); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
  const out = [];
  let best = Infinity;
  for (const [i, { def }] of tables[0].entries()) {
    const ms = mean(def);
    if (ms == null) continue;
    if (i > 0 && ms >= best * margin) out.push(def);
    else best = Math.min(best, ms);
  }
  return out;
}
