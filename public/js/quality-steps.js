// Gridline's GPU steps for the quality governor (fieldkit/quality/governor.js), best first, per device class. A step is
// absolute: [scale, preset, relief, terrainLite?] - the render scale in units of the device class's pixel budget (RES_TARGET, at
// up to 2 device pixels per CSS pixel; above 1 a phone renders past today's 100%, up to its native resolution at
// 2x), and the effects as a preset with a relief level on it (renderer.js QUALITY, RELIEF). The player's own preset
// stays for what isn't an effect (sandbag style). The fourth field can enable lite terrain before the weather cuts.
//
// Phones (docs/adaptive-plan.md, render pixels per CSS pixel on an iPhone 12 in brackets): P9 shafts and 2x MSAA, P8
// grass, full terrain shading and bloom [2.0], P7 today's Low [2.0], P6 today's Low [1.67], P5 readability (shadows
// and clouds kept, the rest light) [1.67], P4 the same [1.42 - today's 100%], P3 minimum effects [1.42], P2 [1.2],
// P1 [1.0] - the floor, at 60 and at 30 alike. (P0, 0.48 of the budget [0.8], went: an iPhone 12 mini sat there
// at 30 fps, 678x313, too soft to see by, and a quarter of the pixels had saved it only ~3 ms of a 27 ms frame - its
// GPU frame hardly follows the pixels down there; relief 8 is no further effect, only that resolution.) A phone's list starts higher, up to its ceiling of 1080p's
// worth of pixels (1.5, at up to 3 device pixels per CSS pixel: RES_CEILING): an iPhone held 30 fps at 1413x652 with
// pixels to spare while Auto sat at 678x313. Tablets keep the list without them. Desktops alternate: a little resolution,
// the cheap-to-lose effects, more resolution, MSAA, the rest, then half, then the low preset.
//
// keep: the worst step allowed before the frame rate drops a tier; trial: where a faster rate is tried and a slower
// one starts; start: a first run's step. Steps whose upgrade reallocates (MSAA or shadow map size) are
// found by the game (allocates) and only climbed into at safe moments.
const TABLET = [
  [1.2, 'medium', 0], [1.2, 'medium', 3], [1.2, 'low', 0], [1.0, 'low', 0], [1.0, 'low', 4],
  [0.85, 'low', 4], [0.85, 'low', 7], [0.72, 'low', 7], [0.6, 'low', 7], [0.48, 'low', 8],
];
const PHONE = [[1.5, 'medium', 0], [1.35, 'medium', 0], ...TABLET.slice(0, -1)];   // (to 0.6 of the budget: TABLET's 0.48 below it left out)
const DESKTOP = [
  [1, 'high', 0], [0.9, 'high', 0], [0.9, 'high', 1], [0.8, 'high', 1], [0.8, 'high', 2], [0.8, 'high', 3],
  [0.8, 'high', 3, true], [0.7, 'high', 4, true], [0.7, 'high', 5], [0.62, 'high', 5],
  [0.62, 'high', 6], [0.62, 'high', 7], [0.55, 'high', 7], [0.5, 'high', 8],
  // below keep, reached only at the slowest rate: the low preset - half the trees' and bushes' reach, the near trees
  // pulled in, 6 lights, a quarter of the rain, a bloom level less - then fewer pixels. A Chromebook on Intel UHD 600
  // sat at [0.5 high 8], 683x384, with 35-86 ms of GPU a frame (terrain and foliage most of it) at 12-22 fps
  [0.5, 'low', 8], [0.42, 'low', 8],
];
export const GPU_STEPS = {
  phone: { steps: PHONE, keep: 10, trial: 7, start: 7, cpuAtGpuFloor: 3 },
  tablet: { steps: TABLET, keep: 8, trial: 5, start: 5 },
  desktop: { steps: DESKTOP, keep: 12, trial: 7, start: 4 },
};

// Intel integrated graphics on D3D11 benefit from giving up MSAA and dense near grass before dropping to 80%.
const INTEL_D3D11 = { ...GPU_STEPS.desktop, start: 5, steps: [
  ...DESKTOP.slice(0, 3), [0.9, 'high', 2], [0.9, 'high', 3], ...DESKTOP.slice(5),
] };

export function gpuStepsFor(device, renderer = '') {
  if (device === 'desktop' && /\bIntel\b.*\bDirect3D11\b/i.test(renderer) && !/\b(?:Arc|SwiftShader)\b/i.test(renderer)) return INTEL_D3D11;
  return GPU_STEPS[device];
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
