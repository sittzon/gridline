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
//
// At night the same buffer, blur, quality steps and switch carry the lamps' light in the air instead (CONES, conePlan;
// CONE_FS, renderer.marchCones): a cone under each street lamp and ahead of a flashlight, a headlamp or a helicopter's
// searchlight. Each is a draw over its own part of the screen, so a lamp far off costs next to nothing.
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

// ---------------- the lamps' cones at night ----------------
export const CONES = {
  cap: 0.05,                  // the most they add in all, as scene colour (before the night's exposure)
  air: 0.1, mist: 8, sand: 0.05,   // what a metre of a clear night's air scatters; more by the fog over a clear night's (E.fog), and in the desert
  most: 0.16,                 // however thick the weather
  dark: [0.2, 0.6],           // E.night: none, whole
  far: [90, 130],             // m off: whole, none
  fov: [0.2, 0.45],           // rad (the view's height): gone through a scope, whole
  ease: 0.5,                  // s
  // each kind's cone: k how strong, r m of air it shows in, cos and soft its edge (a headlamp's is narrower than its light), up
  // m the lantern is over where the lamp's light is worked out from, dim m from the lamp there's none of it. The street
  // lamps' are gone by head height and the headlamps' within a few metres, and the player's own flashlight, which is
  // before everything they look at, hardly has one: what a lamp's air veils is a soldier's outline (measured: see the
  // CLAUDE.md entry), and nobody may be harder to see for having the setting on
  street: { k: 1, r: 4.6, cos: 0.62, soft: 0.3, up: 0.15 }, post: { k: 1, r: 3.6, cos: 0.62, soft: 0.3, up: 0.15 },
  head: { k: 1.5, r: 8, cos: 0.93, soft: 0.06 }, search: { k: 2.2, r: 50, cos: 0.9, soft: 0.09 }, flash: { k: 0.03, r: 12, cos: 0.9, soft: 0.09, dim: 0.8 },
};

// how many cones a frame, and steps a pixel for each, by the sun beams' steps (so by preset, load and device as those)
export const coneBudget = (steps) => (steps >= 16 ? { lamps: 8, spots: 6, steps: 7 } : steps >= 10 ? { lamps: 6, spots: 4, steps: 5 } : steps > 0 ? { lamps: 4, spots: 3, steps: 4 } : { lamps: 0, spots: 0, steps: 0 });

// what a metre of the night's air scatters
export const coneAir = (E, sand = 0) => Math.min(CONES.most, CONES.air + Math.max(0, E.fog - 0.0032) * CONES.mist + CONES.sand * sand) * smoothstep(CONES.dark[0], CONES.dark[1], E.night || 0);

// The night's cones, or null for none: s is kept from frame to frame ({ k, div, steps, lamps }).
// o: { steps, div (the sun beams'), air (coneAir), fog (E.fog), eye, fov, off, spots: the frame's lights (those with a
// dir and a haze, one of CONES' kinds, count), lamps: the street lamps lit, seen(x, y, z, r): in view }. Each cone: { L, k: how strong }.
// Lamps ease in and out one by one (L.coneK), so one taking another's place doesn't pop.
export function conePlan(s, o, dt) {
  const on = !o.off && o.steps > 0 && o.air > 0, m = Math.min(1, dt / CONES.ease), B = coneBudget(on ? o.steps : s.steps || 0);
  if (o.off) { s.k = 0; for (const L of s.lamps || []) L.coneK = 0; s.lamps = null; return null; }   // (a cut: nothing to ease)
  const to = on ? 1 : 0;
  s.k = Math.abs(to - (s.k || 0)) <= m ? to : (s.k || 0) + Math.sign(to - (s.k || 0)) * m;
  if (on) { s.steps = o.steps; s.div = o.div; s.air = o.air; } else { s.steps = Math.min(s.steps || 8, 8); s.div = 4; }   // (on its way out: the light version)
  if (!(s.k > 0)) { for (const L of s.lamps || []) L.coneK = 0; s.lamps = null; return null; }
  const k = s.k * s.air * smoothstep(CONES.fov[0], CONES.fov[1], o.fov), out = [];
  if (k < 1e-4) return null;
  const E = o.eye, dist = (L) => Math.hypot(L.x - E[0], L.y - E[1], L.z - E[2]);
  const thin = (d) => (1 - smoothstep(CONES.far[0], CONES.far[1], d)) * Math.exp(-(o.fog || 0) * d);
  const spots = [], lamps = [];
  for (const L of o.spots || []) if (L.dir && L.haze) { const h = L.haze.r / 2, d = dist(L); if (d < CONES.far[1] && o.seen(L.x + L.dir[0] * h, L.y + L.dir[1] * h, L.z + L.dir[2] * h, h * 1.24)) spots.push({ L, d, k: k * L.haze.k * thin(d) }); }
  spots.sort((a, b) => a.d - b.d);
  for (const c of spots.slice(0, B.spots)) out.push(c);
  for (const L of o.lamps || []) { const d = dist(L); if (d < CONES.far[1] && o.seen(L.x, L.y - L.haze.r * 0.5, L.z, L.haze.r * 0.8)) lamps.push({ L, d, k: 0 }); }
  lamps.sort((a, b) => a.d - b.d);
  const was = s.lamps || [], now = [];
  for (let i = 0; i < lamps.length; i++) {
    const c = lamps[i], L = c.L, t = i < B.lamps ? 1 : 0, c0 = L.coneK || 0;
    L.coneK = Math.abs(t - c0) <= m ? t : c0 + Math.sign(t - c0) * m;
    if (L.coneK > 0) { now.push(L); c.k = k * L.haze.k * L.coneK * thin(c.d); if (c.k > 1e-5) out.push(c); }
  }
  for (const L of was) if (!now.includes(L)) L.coneK = 0;   // (out of view, or put out)
  s.lamps = now;
  return out.length ? { cones: out, steps: coneBudget(s.steps).steps, div: s.div } : null;
}

// The part of the screen a cone covers, as [x0, y0, x1, y1] in -1 .. 1, or null out of view: its tip and an eight-sided
// base at its reach through the view-projection M; all of it when any of that is behind the eye.
export function coneRect(M, x, y, z, dir, cos, r) {
  const t = r * Math.sqrt(1 - cos * cos) / cos * 1.09, [dx, dy, dz] = dir;
  const ux = Math.abs(dy) < 0.9 ? -dz : 0, uy = Math.abs(dy) < 0.9 ? 0 : dz, uz = Math.abs(dy) < 0.9 ? dx : -dy, ul = Math.hypot(ux, uy, uz) || 1;
  const ax = ux / ul, ay = uy / ul, az = uz / ul, bx = dy * az - dz * ay, by = dz * ax - dx * az, bz = dx * ay - dy * ax;
  let x0 = 1, y0 = 1, x1 = -1, y1 = -1, behind = 0;
  for (let i = 0; i < 9; i++) {
    const a = i * Math.PI / 4, c = i < 8 ? Math.cos(a) * t : 0, s = i < 8 ? Math.sin(a) * t : 0, l = i < 8 ? r : 0;
    const px = x + dx * l + ax * c + bx * s, py = y + dy * l + ay * c + by * s, pz = z + dz * l + az * c + bz * s;
    const w = M[3] * px + M[7] * py + M[11] * pz + M[15];
    if (w < 0.05) { behind++; continue; }
    const X = (M[0] * px + M[4] * py + M[8] * pz + M[12]) / w, Y = (M[1] * px + M[5] * py + M[9] * pz + M[13]) / w;
    x0 = Math.min(x0, X); x1 = Math.max(x1, X); y0 = Math.min(y0, Y); y1 = Math.max(y1, Y);
  }
  if (behind === 9) return null;
  if (behind) return [-1, -1, 1, 1];
  x0 = Math.max(-1, x0); y0 = Math.max(-1, y0); x1 = Math.min(1, x1); y1 = Math.min(1, y1);
  return x1 > x0 && y1 > y0 ? [x0, y0, x1, y1] : null;
}
