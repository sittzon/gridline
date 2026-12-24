// Sun beams: the sunlight in the air itself, seen from any side - through windows, doorways and holes in walls, under
// trees and between houses (the light shafts, RAYS_FS, show only looking toward the sun). The renderer marches each
// pixel's way through the air against the shadow map (BEAMS_FS, renderer.drawBeams); this file is when it's worth doing
// and how much, kept apart from the GPU so it can be tested.
//
// What it costs follows what there is to see and what the device has to spare:
// - nothing at all with the sun down or behind cloud, over the overview maps, under water, aimed through a scope, and
//   at a clear noon away from houses (air() next to nothing): the passes aren't drawn;
// - by preset (QUALITY's beams / beamDiv in renderer.js): high 16 steps a pixel at half size, medium 10, low none;
// - by load (RELIEF, the governor's steps): the first step down 8 steps at a quarter size, the second none;
// - phones and tablets never (beamSteps), whatever the preset.
// It eases in and out over EASE s, so neither a door nor a quality step makes the air jump.
//
// Fair play: beams only ever add light, never more than `cap` of the sun's colour however long the way through them,
// so they can't hide what's behind; they're drawn before the smoke, which covers what it covered.
import { smoothstep } from '/fieldkit/core/math.js';

export const BEAMS = {
  cap: 0.075,                 // the most a beam adds, as a share of the sun's colour
  room: 0.05,                 // how much the dusty air in a house scatters a metre
  day: 0.0004, low: 0.0045, mist: 0.35, sand: 0.0012,   // the open air: a clear noon's, more at a low sun, by the fog over a clear day's (E.fog), and in the desert
  worth: 0.0011,              // open air thinner than this isn't worth the pass
  near: [4, 14],              // m from a house's outside: all of its beams, none
  reach: [16, 45],            // m of the way marched: for houses alone, for the open air
  fov: [0.35, 0.7],           // rad (the view's height): gone through a scope, whole
  ease: 0.5,                  // s
};

// steps a pixel for this preset (with its relief) on this class of device
export const beamSteps = (q, device) => (device === 'desktop' ? q.beams || 0 : 0);

// how much of the sun there is to make a beam of (E: the renderer's environment)
export const beamSun = (E) => smoothstep(0.0, 0.08, E.sun[1]) * (1 - smoothstep(0.6, 0.95, E.cloud)) * (1 - (E.night || 0));

// how much the open air scatters a metre
export function openAir(E, sand = 0) {
  const a = BEAMS.day + BEAMS.low * (E.golden || 0) + Math.max(0, E.fog - 0.0028) * BEAMS.mist + BEAMS.sand * sand;
  return a < BEAMS.worth ? 0 : a;
}

// how near the camera is to a house (roomlight.js's list: cx, cz, r), 0..1
export function houseNear(houses, x, z) {
  let d = Infinity;
  for (const h of houses) d = Math.min(d, Math.hypot(x - h.cx, z - h.cz) - h.r);
  return 1 - smoothstep(BEAMS.near[0], BEAMS.near[1], d);
}

// The frame's beams, or null for none: s is kept from frame to frame ({ k, room, open, steps, div }).
// o: { steps, div, sun, open (openAir), room (houseNear), fov, off (overview, under water, switched off) }
export function beamPlan(s, o, dt) {
  const on = !o.off && o.steps > 0 && o.sun > 0.02, m = Math.min(1, dt / BEAMS.ease), ease = (a, b) => (Math.abs(b - a) <= m ? b : a + Math.sign(b - a) * m);
  if (o.off) { s.k = 0; s.room = o.room > 0 ? 1 : 0; s.open = o.open > 0 ? 1 : 0; return null; }   // (a cut: nothing to ease)
  s.k = ease(s.k || 0, on ? 1 : 0);
  s.room = ease(s.room || 0, o.room > 0 ? 1 : 0); s.open = ease(s.open || 0, o.open > 0 ? 1 : 0);
  if (o.open > 0) s.air = o.open;   // (what it fades out from)
  if (on) { s.steps = o.steps; s.div = o.div; } else { s.div = 4; s.steps = Math.min(s.steps || 8, 8); }   // (on its way out: the light version)
  const k = s.k * o.sun * smoothstep(BEAMS.fov[0], BEAMS.fov[1], o.fov);
  const room = BEAMS.room * s.room * o.room * k, open = (s.air || 0) * s.open * k;
  if (room < 1e-3 && open < 1e-5) return null;
  return { steps: s.steps, div: s.div, room, open, reach: open >= 1e-5 ? BEAMS.reach[1] : BEAMS.reach[0] };
}
