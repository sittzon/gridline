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
// keep: the worst step allowed before the frame rate drops a tier; trial: where a faster rate is tried and a slower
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
// A desktop's: MSAA at full size, then TAA drawing 1/1.25 and 1/1.5 a side with every effect kept, before any effect goes.
// Timed on an M1 Pro (1920x937; town / field / high, ms): full size drawn at 1/1.5 with every effect 6.9 / 7.2 / 8.0, where
// 80% with FXAA and MSAA and fewer beams (MSAA_STEPS' fourth) took 6.9 / 7.5 / 8.8. How much each flickers with the view
// creeping (the frame-to-frame change against a 4K picture's, four rounds; town / tall grass): MSAA and FXAA at full size
// 11.9 / 12.5, TAA drawn at 1/1.25 10.6 / 16.7, at 1/1.5 11.0 / 17.8, FXAA alone at 80% 15.0 / 20.5 - so MSAA stays the top
// step. A soldier 25-90 m off shows as clearly in all of them. Under 1/2 a side TAA's own ~1 ms buys more as pixels: the
// last steps are without.
const DESKTOP = [
  [1, 'high', 0], [1, 'high', 0, false, 1.25], [1, 'high', 0, false, 1.5], [1, 'high', 2, false, 1.5], [0.9, 'high', 2, false, 1.5],
  [0.9, 'high', 3, true, 1.5], [0.9, 'high', 5, true, 1.5], [0.8, 'high', 5, true, 1.5], [0.8, 'high', 7, true, 1.5],
  [0.55, 'high', 7], [0.5, 'high', 8], [0.5, 'low', 8], [0.42, 'low', 8],
];
// and without TAA: Intel's integrated graphics, where its passes haven't been timed
const MSAA_STEPS = [
  [1, 'high', 0], [0.9, 'high', 0], [0.9, 'high', 1], [0.8, 'high', 1], [0.8, 'high', 2], [0.8, 'high', 3],
  [0.8, 'high', 3, true], [0.7, 'high', 4, true], [0.7, 'high', 5], [0.62, 'high', 5],
  [0.62, 'high', 6], [0.62, 'high', 7], [0.55, 'high', 7], [0.5, 'high', 8],
  // below keep, reached only at the slowest rate: the low preset - half the trees' and bushes' reach, the near trees
  // pulled in, 6 lights, a quarter of the rain, a bloom level less - then fewer pixels. A Chromebook on Intel UHD 600
  // sat at [0.5 high 8], 683x384, with 35-86 ms of GPU a frame (terrain and foliage most of it) at 12-22 fps
  [0.5, 'low', 8], [0.42, 'low', 8],
];
export const GPU_STEPS = {
  // cpuIfLate: a phone's or tablet's browser has one frame under way at a time, so the page's work comes on top of the GPU's
  // (inTurn says so to the governor's own sums)
  // keep, a phone's: no fewer pixels than 1218x563 for the sake of 60 fps - 30 there instead
  // enough: and at 30 no fewer either, unless it's under ~27 fps for five seconds on end (an iPhone had gone down to 1017x470
  // for half a second of the killcam's, and stayed there)
  phone: { steps: PHONE, keep: 7, enough: 0.12, trial: 5, start: 5, cpuAtGpuFloor: 3, cpuIfLate: 3, inTurn: true },
  tablet: { steps: TABLET, keep: 8, trial: 5, start: 5, cpuIfLate: 3, inTurn: true },
  desktop: { steps: DESKTOP, keep: 9, trial: 7, start: 3 },
};

// Intel integrated graphics on D3D11 benefit from giving up MSAA and dense near grass before dropping to 80%.
const INTEL_D3D11 = { keep: 12, trial: 7, start: 5, steps: [
  ...MSAA_STEPS.slice(0, 3), [0.9, 'high', 2], [0.9, 'high', 3], ...MSAA_STEPS.slice(5),
] };

export function gpuStepsFor(device, renderer = '') {
  if (device === 'desktop' && /\bIntel\b.*\bDirect3D11\b/i.test(renderer) && !/\b(?:Arc|SwiftShader)\b/i.test(renderer)) return INTEL_D3D11;
  return GPU_STEPS[device];
}

// What a frame at a step takes the GPU (ms), reckoned from one measured at another (probe: { ms, px, preset, relief }, main.js
// gpuProbe). By the pixels (px, the step's): as half a million more of them, the part that doesn't follow them - 40 probes of an
// iPhone 12 mini at low, relief 7: 10 ms at 848x391, 12.5 at 1201x555, 17.5 at 1413x652, 21-24 at 1907x881, 32 at 2119x979.
// By the effects (COST, a phone's: the lightest 1): low's and medium's ends from the same probes (12-15 ms and 30 at
// 1218x563), what lies between by each step's time on an M1 Pro. Null for a preset without figures.
const COST = {
  low: [1.55, 1.5, 1.5, 1.5, 1.4, 1.15, 1.05, 1, 1],
  medium: [2.2, 1.77, 1.61, 1.43, 1.27, 1.06, 1.03, 1, 1],
};
export function estimateFrame(probe, [, preset, relief = 0], px) {
  const a = COST[probe?.preset]?.[probe.relief || 0], b = COST[preset]?.[relief];
  return a && b && probe.px > 0 ? probe.ms * (b / a) * (px + 5e5) / (probe.px + 5e5) : null;
}

// The least a frame at a step can take on a GPU with a timer, from one timed at another (seen: { ms, px, preset, relief }): by the pixels
// as above; of the effects only that lighter ones save something, at most a fourteenth a level and a quarter for the low preset,
// and heavier ones nothing. For saying no to a step or a rate that can't fit, never for how well one will do
export function atLeast(seen, [, preset, relief = 0], px) {
  const levels = relief - (seen.relief || 0) + (preset === 'low' && seen.preset !== 'low' ? 4 : 0);
  return seen.ms * (px + 5e5) / (seen.px + 5e5) * 0.93 ** Math.max(0, levels);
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
