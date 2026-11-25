// Gridline's GPU steps for the quality governor (fieldkit/quality/governor.js), best first, per device class. A step is
// absolute: [scale, preset, relief, terrainLite?] - the render scale in units of the device class's pixel budget (RES_TARGET, at
// up to 2 device pixels per CSS pixel; above 1 a phone renders past today's 100%, up to its native resolution at
// 2x), and the effects as a preset with a relief level on it (renderer.js QUALITY, RELIEF). The player's own preset
// stays for what isn't an effect (sandbag style). The fourth field can enable lite terrain before the weather cuts.
//
// Phones (docs/adaptive-plan.md, render pixels per CSS pixel on an iPhone 12 in brackets): P9 shafts and 2x MSAA, P8
// grass, full terrain shading and bloom [2.0], P7 today's Low [2.0], P6 today's Low [1.67], P5 readability (shadows
// and clouds kept, the rest light) [1.67], P4 the same [1.42 - today's 100%], P3 minimum effects [1.42], P2 [1.2],
// P1 [1.0] - the floor for 60 - and P0 [0.8], only at 30. Tablets the same. Desktops alternate: a little resolution,
// the cheap-to-lose effects, more resolution, MSAA, the rest, then half.
//
// keep: the worst step allowed before the frame rate drops a tier; trial: where a faster rate is tried and a slower
// one starts; start: a first run's step. Steps whose upgrade reallocates (MSAA or shadow map size) are
// found by the game (allocates) and only climbed into at safe moments.
const PHONE = [
  [1.2, 'medium', 0], [1.2, 'medium', 3], [1.2, 'low', 0], [1.0, 'low', 0], [1.0, 'low', 4],
  [0.85, 'low', 4], [0.85, 'low', 7], [0.72, 'low', 7], [0.6, 'low', 7], [0.48, 'low', 8],
];
const DESKTOP = [
  [1, 'high', 0], [0.9, 'high', 0], [0.9, 'high', 1], [0.8, 'high', 1], [0.8, 'high', 2], [0.8, 'high', 3],
  [0.8, 'high', 3, true], [0.7, 'high', 4, true], [0.7, 'high', 5], [0.62, 'high', 5],
  [0.62, 'high', 6], [0.62, 'high', 7], [0.55, 'high', 7], [0.5, 'high', 8],
];
export const GPU_STEPS = {
  phone: { steps: PHONE, keep: 8, trial: 5, start: 6, cpuAtGpuFloor: 3 },
  tablet: { steps: PHONE, keep: 8, trial: 5, start: 5 },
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
