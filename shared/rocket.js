// The desert maps' rocket launch site (ROCKET): a launch pad - a concrete hardstand with a raised launch mount and its
// flame trench - a lattice service tower with its swing arms and a hammerhead crane, a rocket standing on the mount
// (a core stage, an upper stage under its fairing, four strap-on boosters), two propellant spheres, four lightning
// masts and a domed blockhouse, out past the combat area on the side away from the HQs, opposite the refinery
// (shared/refinery.js). A showpiece: drawn by the clients from its models, solid (liveMap adds its colliders), and as
// a round ends the rocket launches (the client's alone: launchState, from when it saw the round end).

import { edgeSite } from './plant.js';

// layout in its frame (x along the map's side, z toward the map: -z away), metres. mount: the launch mount's middle,
// its deck `deck` m up (the rocket's foot); tower: the service tower's middle (a 7 m square, `TOWER` m), its arms at
// `arms` m up reaching toward the rocket; spheres: [x, z, scale] of the refinery's gas sphere (ref_sphere); masts: the
// lightning masts (`MAST` m); bunker: the blockhouse [x, z]. d0 / d1 / step / along: where its middle may stand past the
// combat area's line (edgeSite); foot: how far each part's foundation reaches under the lowest ground beneath it.
// The rocket: `H` m tall, its core `R` m across.
export const ROCKET = {
  mount: [0, 0], deck: 9, tower: [17, 0], TOWER: 82, arms: [55, 38],
  spheres: [[-58, 34, 0.7], [-38, 34, 0.7]], masts: [[-36, -32], [36, -32], [-36, 32], [36, 32]], MAST: 96,
  bunker: [78, 52], trench: 30,
  H: 64, R: 1.9,
  d0: 130, d1: 230, step: 15, along: 150, foot: 2,
  // the launch: ignition `ignite` s after the round ends, released from the hold-down `hold` s later; the boosters burn out
  // and fall away at `sep` s of flight; drawn until `gone` s
  ignite: 0.8, hold: 2.6, sep: 30, gone: 150,
};

// -> null (not the desert), or { side, x, z, yaw, parts: [{ kind, x, y (its foundation's foot), z, foot (its plinth's),
// pr, s, ... } world], deck: the rocket's foot [x, y, z], down: the way downrange (away from the map) [dx, dz], at(lx,
// lz) }
export function rocketSite(map, refinery = null) {
  if (map.biome !== 'desert' || !map.hqs || !map.skirt) return null;
  const R = ROCKET;
  // the other side from the refinery (it takes the side its oil field's export line leaves from); else either
  const sides = refinery ? [-refinery.side] : [1, -1];
  const site = edgeSite(map, { d0: R.d0, d1: R.d1, step: R.step, along: R.along, hx: 95, hz: 65, sides });
  if (!site) return null;
  const { side, cx, cz, at, low, ground } = site, F = R.foot, parts = [];
  const high = (x, z, r) => { let m = -Infinity; for (let a = 0; a < 16; a++) for (const k of [0, 0.6, 1]) m = Math.max(m, ground(x + Math.cos(a / 16 * Math.PI * 2) * r * k, z + Math.sin(a / 16 * Math.PI * 2) * r * k)); return m; };
  // each part on the highest ground under it, on a plinth down to the lowest (as the refinery's)
  const put = (kind, lx, lz, r, extra = {}) => { const [x, z] = at(lx, lz); parts.push({ kind, x, z, y: high(x, z, r) + 0.2 - F, foot: low(x, z, r) - F, pr: r, s: 1, ...extra }); };
  put('pad', R.mount[0], R.mount[1], 30, { L: 60, D: 60 });
  const pad = parts[0];
  // the tower and the rocket stand on the pad's deck, whatever the ground under them
  { const [x, z] = at(R.tower[0], R.tower[1]); parts.push({ kind: 'tower', x, z, y: pad.y, s: 1 }); }
  for (const [lx, lz, s] of R.spheres) put('sphere', lx, lz, 8.5 * s, { s, r: 8.5 * s, h: (12.5 + 8.5) * s });
  for (const [lx, lz] of R.masts) put('mast', lx, lz, 2);
  put('bunker', R.bunker[0], R.bunker[1], 12);
  const [mx, mz] = at(R.mount[0], R.mount[1]);
  return { side, x: cx, z: cz, yaw: site.yaw, parts, deck: [mx, pad.y + F + R.deck, mz], down: [0, side], at };   // (local -z: world z * side, away from the map)
}

// The rocket's flight, the same for every client (and the model lab): t s after its release -> { up, down (m
// downrange), pitch (radians off the vertical, toward downrange), v (m/s), boost (its boosters burning) }. Straight up
// off the pad, then a gravity turn past 160 m; worked out once in 0.1 s steps
const STEP = 0.1, FLIGHT = [];
{
  let up = 0, down = 0, v = 0, pitch = 0;
  for (let i = 0; i * STEP <= ROCKET.gone + 1; i++) {
    const t = i * STEP;
    FLIGHT.push([up, down, pitch, v]);
    const a = (t < ROCKET.sep ? 2.6 + t * 0.24 : 6 + (t - ROCKET.sep) * 0.3);   // (thrust over the weight: a slow lift-off, quickening as the propellant burns off)
    v += a * STEP;
    if (up > 160) pitch = Math.min(1.35, pitch + STEP * 0.018 * (1 + pitch * 1.6));
    up += Math.cos(pitch) * v * STEP; down += Math.sin(pitch) * v * STEP;
  }
}
export function launchPath(t) {
  if (t <= 0) return { up: 0, down: 0, pitch: 0, v: 0, boost: true };
  const f = Math.min(FLIGHT.length - 2, t / STEP), i = Math.floor(f), k = f - i, a = FLIGHT[i], b = FLIGHT[i + 1];
  return { up: a[0] + (b[0] - a[0]) * k, down: a[1] + (b[1] - a[1]) * k, pitch: a[2] + (b[2] - a[2]) * k, v: a[3] + (b[3] - a[3]) * k, boost: t < ROCKET.sep };
}

// its colliders (liveMap adds them): the pad's hardstand and launch mount, the tower, the rocket, the spheres, the masts
// and the blockhouse. -> [[x0, y0, z0, x1, y1, z1], ...]
export function rocketColliders(Q) {
  const out = [], R = ROCKET, F = R.foot;
  for (const p of Q.parts) {
    if (p.kind === 'pad') {
      out.push([p.x - 30, p.foot, p.z - 30, p.x + 30, p.y + F + 1, p.z + 30]);   // (the hardstand)
      out.push([p.x - 11, p.y + F, p.z - 11, p.x + 11, p.y + F + R.deck, p.z + 11]);   // (the mount: the trench under it left out)
    } else if (p.kind === 'tower') out.push([p.x - 3.5, p.y + F, p.z - 3.5, p.x + 3.5, p.y + F + R.TOWER, p.z + 3.5]);
    else if (p.kind === 'sphere') { const r = p.r * 0.85, c = p.y + F + 12.5 * p.s; out.push([p.x - r, c - r, p.z - r, p.x + r, c + r, p.z + r]); }
    else if (p.kind === 'mast') out.push([p.x - 0.8, p.foot, p.z - 0.8, p.x + 0.8, p.y + F + R.MAST, p.z + 0.8]);
    else if (p.kind === 'bunker') out.push([p.x - 9, p.foot, p.z - 9, p.x + 9, p.y + F + 6.5, p.z + 9]);
  }
  const [x, y, z] = Q.deck;   // the rocket, its core and boosters within
  out.push([x - 3.4, y, z - 3.4, x + 3.4, y + R.H, z + 3.4]);
  return out;
}

// whether (x, z) lies on its footprint: the land past the edge's trees there are taken away
export function rocketCovers(Q, x, z, pad = 6) {
  for (const p of Q.parts) {
    const r = p.kind === 'pad' ? 44 : p.kind === 'tower' ? 6 : p.kind === 'mast' ? 3 : p.pr;
    if (Math.hypot(x - p.x, z - p.z) < r + pad) return true;
  }
  return false;
}
