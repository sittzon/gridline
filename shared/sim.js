// Shared player simulation (movement + weapon state machine).
// The server runs this authoritatively; the client runs the exact same code for prediction
// and replays un-acknowledged inputs after each snapshot (reconciliation).
import { PLAYER, BTN, WEAPONS, GRENADE, SWITCH_TIME, AMMO_CRATE, RIFLE_HANDLING, SWIM, SLOPE, MOVE, LEAN, CHUTE, PRIMARIES, weaponIn, attachFor } from './constants.js';
import { PLAY_BOUND, WATER_LEVEL, boxTop } from './map.js';
import { clamp, mulberry32, dirFromAngles } from '../fieldkit/core/math.js';
import { toLocalX, toLocalZ, toWorldX, toWorldZ } from './frames.js';

export function createPlayerState() {
  return {
    x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0,
    onGround: 0, crouch: 0, prone: 0, ads: 0, sprint: 0,
    weapon: 0, prim: 0, att: 0, mag: [WEAPONS[0].mag, WEAPONS[1].mag, 0, WEAPONS[3].mag], reserve: [WEAPONS[0].reserve, WEAPONS[1].reserve, 0, WEAPONS[3].reserve],   // by slot (SLOT; the knife's 2 unused); prim: the primary in slot 0 (PRIMARIES), att: its attachments (attByte)
    raise: 0, cooldown: 0, reload: 0, switchT: 0, bloom: 0, grenades: GRENADE.count, nadeCd: 0,
    trigHeld: 0, gHeld: 0, alive: 0, veh: -1, seat: 0,
    lean: 0,   // -1 (left) .. 1 (right): LEAN
    chute: 0,   // the parachute (CHUTE): 0 none, 1 falling free after a bail-out, 2 open, 3 falling free with jump not let go yet
    mv: 0, mvT: 0, mvDur: 0, mvX0: 0, mvY0: 0, mvZ0: 0, mvX1: 0, mvY1: 0, mvZ1: 0, mvTop: 0,   // a move under way (MOVE: vault, mantle, slide)
  };
}

export function resetLoadout(s, prim = s.prim || 0, att = s.att || 0) {
  s.prim = PRIMARIES[prim] ? prim : 0;
  s.att = attachFor(s.prim, att);
  const P = PRIMARIES[s.prim];
  s.weapon = 0; s.mag[0] = P.mag; s.mag[1] = WEAPONS[1].mag; s.mag[3] = WEAPONS[3].mag;
  s.reserve[0] = P.reserve; s.reserve[1] = WEAPONS[1].reserve; s.reserve[3] = WEAPONS[3].reserve;
  s.raise = s.sprint = s.trigHeld = s.gHeld = 0; s.cooldown = 0; s.reload = 0; s.switchT = 0; s.bloom = 0; s.grenades = GRENADE.count; s.nadeCd = 0;
  s.vx = s.vy = s.vz = 0; s.crouch = 0; s.prone = 0; s.ads = 0; s.veh = -1; s.seat = 0; s.mv = 0; s.lean = 0;
}

const FIELDS = ['x', 'y', 'z', 'vx', 'vy', 'vz', 'yaw', 'pitch', 'onGround', 'crouch', 'prone', 'ads', 'sprint', 'weapon', 'prim', 'att', 'cooldown',
  'reload', 'raise', 'switchT', 'bloom', 'grenades', 'nadeCd', 'trigHeld', 'gHeld', 'alive', 'veh', 'seat',
  'lean', 'chute', 'mv', 'mvT', 'mvDur', 'mvX0', 'mvY0', 'mvZ0', 'mvX1', 'mvY1', 'mvZ1', 'mvTop'];
export function copyPlayerState(dst, src) {
  for (const f of FIELDS) dst[f] = src[f];
  dst.mag[0] = src.mag[0]; dst.mag[1] = src.mag[1]; dst.mag[3] = src.mag[3];
  dst.reserve[0] = src.reserve[0]; dst.reserve[1] = src.reserve[1]; dst.reserve[3] = src.reserve[3];
  return dst;
}

// vaulting or mantling the soldier is crouch-sized (tucked over the wall)
const climbing = (s) => s.mv === MOVE.VAULT || s.mv === MOVE.MANTLE;
export const playerHeight = (s) => (s.prone ? PLAYER.proneHeight : s.crouch || climbing(s) ? PLAYER.crouchHeight : PLAYER.height);
export const eyeHeight = (s) => (s.prone ? PLAYER.proneEye : s.crouch || climbing(s) ? PLAYER.crouchEye : PLAYER.eye);
// where the eye is, leaning included (the camera, and where shots come from on both sides): out along the soldier's
// right by lean x LEAN.side, a little lower the further over
export function eyePos(s, out = [0, 0, 0]) {
  const l = s.lean || 0, k = l * LEAN.side;
  out[0] = s.x + Math.cos(s.yaw) * k; out[1] = s.y + eyeHeight(s) - l * l * LEAN.drop; out[2] = s.z - Math.sin(s.yaw) * k;
  return out;
}
// 0 standing, 1 crouched, 2 prone (hitboxes & lag-compensation history)
export const stanceOf = (s) => (s.prone ? 2 : s.crouch || climbing(s) ? 1 : 0);

const tmp = [];
const EPS = 1e-4;

// a ramp (bridge deck) only blocks below its sloped top; standing on it is not being inside it
const RAMP_TOL = 0.03;
const solid = (b, x, y, z) => !b.ramp || y < boxTop(b, x, z) - RAMP_TOL;
// Against a turned building's box (shared/frames.js) a soldier is the circle of his radius, not the square the box
// query takes: the square's corners would catch on a slanted wall. Every test below that meets boxes asks this too.
const nq = [0, 0];
function touches(map, b, x, z) {
  if (b.fr === undefined) return true;
  map.nearestXZ(b, x, z, nq);
  const dx = nq[0] - x, dz = nq[1] - z;
  return dx * dx + dz * dz < PLAYER.radius * PLAYER.radius;
}
function blocked(map, x, y, z, h) {
  const r = PLAYER.radius;
  for (const b of map.queryBoxes(x - r, y, z - r, x + r, y + h, z + r, tmp)) if (solid(b, x, y, z) && touches(map, b, x, z)) return true;
  return false;
}
// out of a turned box: the circle to its radius off the nearest point of the box (from inside: across the nearest
// face), and only the speed going into the wall is lost, so he slides along it
function pushOut(s, map, b, r) {
  const f = map.frames[b.fr], lx = toLocalX(f, s.x, s.z), lz = toLocalZ(f, s.x, s.z);
  const qx = clamp(lx, b.lmin[0], b.lmax[0]), qz = clamp(lz, b.lmin[2], b.lmax[2]);
  let nx = lx - qx, nz = lz - qz, ox, oz;
  const d2 = nx * nx + nz * nz;
  if (d2 > 0) {
    const d = Math.sqrt(d2);
    if (d >= r) return;
    nx /= d; nz /= d; ox = qx + nx * (r + EPS); oz = qz + nz * (r + EPS);
  } else {
    const e0 = lx - b.lmin[0], e1 = b.lmax[0] - lx, e2 = lz - b.lmin[2], e3 = b.lmax[2] - lz, m = Math.min(e0, e1, e2, e3);
    nx = 0; nz = 0; ox = lx; oz = lz;
    if (m === e0) { nx = -1; ox = b.lmin[0] - r - EPS; } else if (m === e1) { nx = 1; ox = b.lmax[0] + r + EPS; }
    else if (m === e2) { nz = -1; oz = b.lmin[2] - r - EPS; } else { nz = 1; oz = b.lmax[2] + r + EPS; }
  }
  s.x = toWorldX(f, ox, oz); s.z = toWorldZ(f, ox, oz);
  const wx = f.c * nx - f.s * nz, wz = f.s * nx + f.c * nz, vn = s.vx * wx + s.vz * wz;
  if (vn < 0) { s.vx -= vn * wx; s.vz -= vn * wz; }
}

function moveAxis(s, map, axis, delta, h, allowStep) {
  if (delta === 0) return;
  const r = PLAYER.radius;
  if (axis === 0) s.x += delta; else s.z += delta;
  const hits = map.queryBoxes(s.x - r, s.y + EPS, s.z - r, s.x + r, s.y + h, s.z + r, tmp).filter((b) => solid(b, s.x, s.y, s.z) && touches(map, b, s.x, s.z));
  if (!hits.length) return;
  // Try step-up over low obstacles (crates, rubble, stairs); up a ramp this lifts onto its slope every tick
  if (allowStep) {
    let top = -Infinity;
    for (const b of hits) top = Math.max(top, boxTop(b, s.x, s.z));
    if (top - s.y <= PLAYER.stepHeight && !blocked(map, s.x, top + EPS, s.z, h)) { s.y = top; return; }
  }
  let square = false;
  for (const b of hits) {
    if (b.fr !== undefined) continue;
    square = true;
    if (axis === 0) {
      if (delta > 0) s.x = Math.min(s.x, b.min[0] - r - EPS); else s.x = Math.max(s.x, b.max[0] + r + EPS);
    } else {
      if (delta > 0) s.z = Math.min(s.z, b.min[2] - r - EPS); else s.z = Math.max(s.z, b.max[2] + r + EPS);
    }
  }
  if (square) { if (axis === 0) s.vx = 0; else s.vz = 0; }
  for (const b of hits) if (b.fr !== undefined) pushOut(s, map, b, r);
}

// Fences stop soldiers on foot: each is a 3 m run of rails at its real angle (the AABB collider is the vehicles'
// - for a slanted fence it is a square much bigger than the fence). Pushed back out along the fence's normal, the
// soldier loses the speed carried into it. It blocks feet below FENCE.clear (step height); a jump at it vaults it
// (startClimb, fenceAhead), a hand on its top rail (`top` over its foot).
export const FENCE = { half: 1.5, thick: 0.07, clear: 0.55, top: 1.0 };
function fencePush(s, map, h, px, pz) {
  const R = PLAYER.radius + FENCE.thick;
  for (const f of map.fences || []) {
    if (Math.abs(s.x - f.x) > 2.2 || Math.abs(s.z - f.z) > 2.2 || !map.alive[f.boxId]) continue;
    if (s.y >= f.y + FENCE.clear || s.y + h <= f.y) continue;
    const rx = s.x - f.x, rz = s.z - f.z, a = clamp(rx * f.ux + rz * f.uz, -FENCE.half, FENCE.half);
    const cx = f.x + f.ux * a, cz = f.z + f.uz * a;
    let nx = s.x - cx, nz = s.z - cz, d = Math.hypot(nx, nz);
    if (d >= R) continue;
    if (d < 1e-6) {   // right on the rail: back out to the side we came from
      const side = (px - f.x) * f.uz - (pz - f.z) * f.ux >= 0 ? 1 : -1;
      nx = f.uz * side; nz = -f.ux * side;
    } else { nx /= d; nz /= d; }
    s.x = cx + nx * (R + EPS); s.z = cz + nz * (R + EPS);
    const vn = s.vx * nx + s.vz * nz;
    if (vn < 0) { s.vx -= nx * vn; s.vz -= nz * vn; }
  }
}

// the fence the line ahead from (x, z) along (fx, fz) meets first within maxD: { t (how far along it), top (its rail's
// top), f }, or null. Not one run along (the heading within ~20 degrees of its line) nor one broken down.
export function fenceAhead(map, x, z, fx, fz, maxD) {
  let best = null;
  for (const f of map.fences || []) {
    if (Math.abs(x - f.x) > maxD + 1.6 || Math.abs(z - f.z) > maxD + 1.6 || !map.alive[f.boxId]) continue;
    const nx = f.uz, nz = -f.ux, den = fx * nx + fz * nz;   // (its normal, and how squarely the heading meets it)
    if (den < 0.35 && den > -0.35) continue;
    const t = ((f.x - x) * nx + (f.z - z) * nz) / den;
    if (t <= 0 || t > maxD || (best && t >= best.t)) continue;
    const a = (x + fx * t - f.x) * f.ux + (z + fz * t - f.z) * f.uz;
    if (a > FENCE.half + 0.05 || a < -FENCE.half - 0.05) continue;
    best = { t, top: f.y + FENCE.top, f };
  }
  return best;
}

// Barbed wire (map.wires: { x, y, z, ux, uz } centre and run direction of a 4 m coil): no collider, but a soldier on
// foot inside one wades through at WIRE.slow of their speed (and the server cuts them for WIRE.dps while moving).
// Vehicles roll straight over it.
export const WIRE = { half: 2.0, thick: 0.46, height: 1.1, slow: 0.35, dps: 12 };
export function inWire(s, map) {
  const ws = map.wires;
  if (!ws) return false;
  const R = PLAYER.radius * 0.6;
  for (const w of ws) {
    const rx = s.x - w.x, rz = s.z - w.z;
    if (Math.abs(rx) > 3 || Math.abs(rz) > 3 || s.y > w.y + WIRE.height || s.y + 0.5 < w.y) continue;
    if (Math.abs(rx * w.ux + rz * w.uz) < WIRE.half + R && Math.abs(rx * w.uz - rz * w.ux) < WIRE.thick + R) return true;
  }
  return false;
}

// Signposts: a thin round post a soldier on foot can't walk through (pushed out round it, losing the speed carried
// into it). Knocked flat by a vehicle (its collider gone), it's no longer in the way.
const POST = { r: 0.07, h: 2.0 };
function postPush(s, map, h) {
  const R = PLAYER.radius + POST.r;
  for (const p of map.posts || []) {
    if (Math.abs(s.x - p.x) > 1 || Math.abs(s.z - p.z) > 1 || !map.alive[p.boxId] || s.y >= p.y + POST.h || s.y + h <= p.y) continue;
    let nx = s.x - p.x, nz = s.z - p.z, d = Math.hypot(nx, nz);
    if (d >= R) continue;
    if (d < 1e-6) { nx = 1; nz = 0; } else { nx /= d; nz /= d; }
    s.x = p.x + nx * (R + EPS); s.z = p.z + nz * (R + EPS);
    const vn = s.vx * nx + s.vz * nz;
    if (vn < 0) { s.vx -= nx * vn; s.vz -= nz * vn; }
  }
}

// on foot: walking, running, sliding, jumping and falling, against the boxes, fences, posts and the ground
function moveOnFoot(s, map, dt, b, mx, mz, swim, ev) {
  // --- horizontal movement ---
  let speed = s.prone ? PLAYER.proneSpeed : s.crouch ? PLAYER.crouchSpeed : s.ads ? PLAYER.adsSpeed * (weaponIn(s, s.weapon).adsSpeed ?? 1) : s.sprint ? PLAYER.sprint : PLAYER.walk;
  const inWater = s.y < WATER_LEVEL - 0.35;
  if (swim) speed = PLAYER.walk * SWIM.speed;
  else if (inWater) speed *= 0.55;
  const wired = s.onGround && inWire(s, map);
  if (wired) speed *= WIRE.slow;
  if (s.lean) speed *= 1 - (1 - LEAN.speed) * Math.abs(s.lean);
  const sy = Math.sin(s.yaw), cy = Math.cos(s.yaw);
  // forward = (-sy, -cy), right = (cy, -sy)
  let wx = -sy * mz + cy * mx, wz = -cy * mz - sy * mx;
  const wl = Math.hypot(wx, wz);
  if (wl > 1) { wx /= wl; wz /= wl; }
  // steep ground underfoot (not a deck or a floor over it): the climb's grade the way he's going slows him
  if (s.onGround && !swim && wl > 0.05) {
    const g0 = map.solidAt ? map.solidAt(s.x, s.z) : map.heightAt(s.x, s.z);
    if (s.y - g0 < 0.15) {
      const n = Math.min(wl, 1), ux = wx / n, uz = wz / n, P = SLOPE.probe;   // (the way he's going, as a unit)
      const g1 = map.solidAt ? map.solidAt(s.x + ux * P, s.z + uz * P) : map.heightAt(s.x + ux * P, s.z + uz * P);
      const g = (g1 - g0) / P, t = clamp((g - SLOPE.start) / (SLOPE.steep - SLOPE.start), 0, 1);
      if (t > 0) speed = Math.min(speed, (speed + (SLOPE.slow - speed) * t) / Math.sqrt(1 + g * g * t));   // (the speed up the slope itself, not across the map: a cliff climbed at SLOPE.slow)
    }
  }
  if (s.mv === MOVE.SLIDE) {   // sliding: straight on, slowing evenly
    const v = MOVE.slideSpeed + (MOVE.slideEnd - MOVE.slideSpeed) * Math.min(1, s.mvT / s.mvDur);
    s.vx = s.mvX1 * v; s.vz = s.mvZ1 * v;
  } else {
    const tx = wx * (s.chute === 2 ? CHUTE.glide : speed), tz = wz * (s.chute === 2 ? CHUTE.glide : speed);
    const acc = (s.chute === 2 ? CHUTE.accel : s.onGround ? PLAYER.groundAccel : PLAYER.airAccel) * dt;
    let ddx = tx - s.vx, ddz = tz - s.vz;
    const dl = Math.hypot(ddx, ddz);
    if (dl > acc) { ddx *= acc / dl; ddz *= acc / dl; }
    s.vx += ddx; s.vz += ddz;
  }

  if ((b & BTN.JUMP) && s.onGround && !s.crouch && !s.prone && !swim && !s.mv && mz > 0.3 && startClimb(s, map)) { ev.climbed = s.mv; stepClimb(s, dt, ev); return; }
  if ((b & BTN.JUMP) && s.onGround && !s.crouch && !s.prone) { s.vy = PLAYER.jump * (inWater ? 0.6 : wired ? 0.45 : 1); s.onGround = 0; ev.jumped = true; }
  if (s.chute === 3 && !(b & BTN.JUMP)) s.chute = 1;
  else if (s.chute === 1 && (b & BTN.JUMP)) { s.chute = 2; ev.chute = true; }   // (a press, not a key held since before)
  if (s.chute === 2) s.vy += (-(b & (BTN.CROUCH | BTN.PRONE) ? CHUTE.spill : CHUTE.sink) - s.vy) * Math.min(1, CHUTE.brake * dt);   // under the canopy: braked hard, then sinking (faster with crouch or prone held: air spilled)
  else s.vy += PLAYER.gravity * dt;
  if (s.vy < -40) s.vy = -40;

  const h = playerHeight(s);
  const wasGround = s.onGround;
  // grounded step-ups, plus mantling onto low cover at the top of a jump
  const canStep = wasGround || s.vy < 2.5, px = s.x, pz = s.z;
  const vWant = Math.hypot(s.vx, s.vz);
  moveAxis(s, map, 0, s.vx * dt, h, canStep);
  moveAxis(s, map, 2, s.vz * dt, h, canStep);
  if (s.mv === MOVE.SLIDE && Math.hypot(s.x - px, s.z - pz) < vWant * dt * 0.3) s.mv = 0;   // ran into something
  fencePush(s, map, h, px, pz);
  postPush(s, map, h);
  const pb = map.hardBound ?? map.playBound ?? PLAY_BOUND;   // (the hard limit out in the land beyond the combat area: shared/skirt.js)
  s.x = clamp(s.x, -pb, pb);
  s.z = clamp(s.z, -pb, pb);

  // --- vertical ---
  const prevVy = s.vy;
  s.onGround = 0;
  s.y += s.vy * dt;
  const r = PLAYER.radius;
  const hits = map.queryBoxes(s.x - r, s.y, s.z - r, s.x + r, s.y + h, s.z + r, tmp);
  for (const bx of hits) {
    if (!touches(map, bx, s.x, s.z)) continue;
    const top = boxTop(bx, s.x, s.z);
    if (bx.ramp && s.y >= top - RAMP_TOL && s.vy <= 0) { if (s.y - top <= RAMP_TOL) { s.y = top; s.vy = 0; s.onGround = 1; } continue; }   // on (or just above) the deck
    if (bx.ramp && s.y >= top) continue;
    if (s.vy <= 0 && top - s.y <= 0.6) { s.y = top; s.vy = 0; s.onGround = 1; }
    else if (s.vy > 0) { s.y = Math.min(s.y, bx.min[1] - h - EPS); s.vy = 0; }
  }
  const g = map.solidAt ? map.solidAt(s.x, s.z) : map.heightAt(s.x, s.z);   // (solidAt: the ground, or the ice on frozen water)
  const float = WATER_LEVEL - SWIM.depth;   // deep water: he floats at the surface (and swims) instead of sinking to the bottom
  if (s.y <= g) { s.y = g; if (s.vy < 0) s.vy = 0; s.onGround = 1; }
  else if (g < float && s.y <= float && !s.onGround) { s.y = float; if (s.vy < 0) s.vy = 0; s.onGround = 1; }
  else if (wasGround && s.vy <= 0 && !s.onGround) {
    // stick to the ground or a bridge deck walking downhill, unless standing on something else
    let deck = -Infinity, other = false;
    for (const bx of map.queryBoxes(s.x - r, s.y - 0.45, s.z - r, s.x + r, s.y, s.z + r, tmp)) {
      if (!bx.ramp) { if (touches(map, bx, s.x, s.z)) other = true; continue; }
      const t = boxTop(bx, s.x, s.z);
      if (t <= s.y + EPS && t > s.y - 0.45 && t > deck) deck = t;
    }
    if (deck > -Infinity) { s.y = Math.max(deck, g); s.vy = 0; s.onGround = 1; }
    else if (!other && s.y - g < 0.4) { s.y = Math.max(g, float); s.vy = 0; s.onGround = 1; }   // (wading out of his depth: afloat, not down the sea floor)
  }
  if (!s.onGround && s.vy <= 0) for (const bx of map.queryBoxes(s.x - r, s.y - 0.02, s.z - r, s.x + r, s.y, s.z + r, tmp)) {
    if ((!bx.ramp && touches(map, bx, s.x, s.z)) || (bx.ramp && Math.abs(boxTop(bx, s.x, s.z) - s.y) < RAMP_TOL)) { s.onGround = 1; break; }
  }
  if (s.onGround && !wasGround) ev.landed = -prevVy;
  if (s.chute && (s.onGround || swim)) { s.chute = 0; ev.chuteOff = true; }   // down: the canopy packed away
}

// ---- vault, mantle (docs/aaa-plan.md 1d) ----
// A jump with a low wall in front, moving forward: over it if it's thin enough and there's somewhere to land on the far
// side (a vault), else up onto it if there's room to stand on top (a mantle). Found with the same box queries as
// movement, so the server and the predicting client agree. The move itself is a scripted path (stepClimb).
// (the far side is looked for with a thin column: the finding column's width had added 0.4 m to every wall's thickness,
// and a sandbag wall's chain of world-aligned boxes is up to ~1.4 m across where it runs diagonally - those were climbed
// onto, not vaulted; the landing is checked for room on its own)
const PROBE = 0.2, FAR_PROBE = 0.05, tmp2 = [];
function nearBox(map, b, x, z, rad) {
  if (b.fr === undefined) return true;
  map.nearestXZ(b, x, z, nq);
  const dx = nq[0] - x, dz = nq[1] - z;
  return dx * dx + dz * dz < rad * rad;
}
// the highest top of the boxes in a thin column at (x, z) reaching into [y0, y1]; -Infinity: none
function obstacleTop(map, x, z, y0, y1, pr = PROBE) {
  let top = -Infinity;
  for (const b of map.queryBoxes(x - pr, y0, z - pr, x + pr, y1, z + pr, tmp2)) {
    if (b.ramp || !nearBox(map, b, x, z, pr)) continue;
    const t = boxTop(b, x, z);
    if (t > top) top = t;
  }
  return top;
}
// a trench's lip is bare earth, never quite level: the highest of it under a whole soldier at (x, z), if that's within a step of top
function lipOf(map, x, z, top) {
  const r = PLAYER.radius; let t = top;
  for (const b of map.queryBoxes(x - r, top - 0.05, z - r, x + r, top + PLAYER.stepHeight, z + r, tmp2)) if (b.surface === 'earth' && b.max[1] > t && b.max[1] <= top + PLAYER.stepHeight && touches(map, b, x, z)) t = b.max[1];
  return t;
}
// what a soldier landing at (x, z) from above y would stand on: the highest box top under y, or the ground
function groundUnder(map, x, z, y) {
  let g = map.solidAt ? map.solidAt(x, z) : map.heightAt(x, z);
  const r = PLAYER.radius;
  for (const b of map.queryBoxes(x - r, g, z - r, x + r, y, z + r, tmp2)) {
    if (!touches(map, b, x, z)) continue;
    const t = boxTop(b, x, z);
    if (t <= y + EPS && t > g) g = t;
  }
  return g;
}
function beginMove(s, kind, x1, y1, z1, top, dur) {
  s.mv = kind; s.mvT = 0; s.mvDur = dur;
  s.mvX0 = s.x; s.mvY0 = s.y; s.mvZ0 = s.z; s.mvX1 = x1; s.mvY1 = y1; s.mvZ1 = z1; s.mvTop = top + MOVE.clear;
  s.vx = s.vy = s.vz = 0; s.sprint = 0; s.ads = 0; s.onGround = 0;
  return true;
}
// over a fence (fenceAhead): a vault onto the far side of its rail, if there's room over it and to land
function vaultFence(s, map, fx, fz, fe) {
  const h = fe.top - s.y;
  if (h <= PLAYER.stepHeight || h > MOVE.vaultMax) return false;
  const cx = s.x + fx * fe.t, cz = s.z + fz * fe.t;
  if (blocked(map, cx, fe.top + EPS, cz, PLAYER.crouchHeight)) return false;   // no room over it
  const k = PLAYER.radius + FENCE.thick + 0.15, lx = cx + fx * k, lz = cz + fz * k;
  const ly = groundUnder(map, lx, lz, fe.top - 0.05);
  if (ly < s.y - MOVE.drop || blocked(map, lx, ly + EPS, lz, PLAYER.height)) return false;
  return beginMove(s, MOVE.VAULT, lx, ly, lz, fe.top, MOVE.vaultDur);
}
function startClimb(s, map) {
  const fx = -Math.sin(s.yaw), fz = -Math.cos(s.yaw);
  const fence = fenceAhead(map, s.x, s.z, fx, fz, MOVE.reach[MOVE.reach.length - 1] + PROBE);
  for (const d of MOVE.reach) {
    if (fence && fence.t <= d + PROBE) return vaultFence(s, map, fx, fz, fence);   // (a fence before any wall)
    const x = s.x + fx * d, z = s.z + fz * d;
    let top = obstacleTop(map, x, z, s.y + PLAYER.stepHeight, s.y + MOVE.mantleMax + 0.4);
    if (top === -Infinity) continue;
    if (map.trenches?.length) top = Math.max(lipOf(map, x, z, top), lipOf(map, x + fx * 0.3, z + fz * 0.3, top));
    const h = top - s.y;
    if (h <= PLAYER.stepHeight || h > MOVE.mantleMax) return false;
    if (blocked(map, x, top + EPS, z, PLAYER.crouchHeight)) return false;   // no room over it
    if (h <= MOVE.vaultMax) {
      for (let k = 1; k * 0.2 <= MOVE.depth + 1e-6; k++) {
        const ex = x + fx * k * 0.2, ez = z + fz * k * 0.2;
        if (obstacleTop(map, ex, ez, top - 0.3, top - 0.05, FAR_PROBE) !== -Infinity) continue;   // still over the wall
        const lx = ex + fx * (PLAYER.radius + 0.15), lz = ez + fz * (PLAYER.radius + 0.15);
        const ly = groundUnder(map, lx, lz, top - 0.05);
        if (ly < s.y - MOVE.drop || blocked(map, lx, ly + EPS, lz, PLAYER.height) || blocked(map, ex, top + EPS, ez, PLAYER.crouchHeight)) break;
        return beginMove(s, MOVE.VAULT, lx, ly, lz, top, MOVE.vaultDur);
      }
    }
    const mx = x + fx * 0.3, mz = z + fz * 0.3;   // mantle: stand on the top, a little in from its edge
    if (Math.abs(obstacleTop(map, mx, mz, top - 0.3, top + 0.05) - top) < (map.trenches?.length ? 0.31 : 0.06) && !blocked(map, mx, top + EPS, mz, PLAYER.height)) {
      const k = (h - PLAYER.stepHeight) / (MOVE.mantleMax - PLAYER.stepHeight);
      return beginMove(s, MOVE.MANTLE, mx, top, mz, top, MOVE.mantleDur[0] + (MOVE.mantleDur[1] - MOVE.mantleDur[0]) * k);
    }
    return false;
  }
  return false;
}
const smooth = (u) => u * u * (3 - 2 * u);
// a move ends within this of its time: its clock goes to the client as a float32, and a hair's difference must not end
// it a tick sooner there than on the server
const MV_EPS = 1e-4;
// the scripted path: a vault crosses at an even pace, the feet up over the top by 45% of the way and down to the
// landing; a mantle goes up first (hands on the top, a knee over) and forward after. At the end he stands where it
// was checked he can, a vault carrying on at a jog.
function stepClimb(s, dt, ev) {
  s.mvT = Math.min(s.mvDur, s.mvT + dt);
  const u = s.mvT >= s.mvDur - MV_EPS ? 1 : s.mvT / s.mvDur;
  let hu, y;
  if (s.mv === MOVE.VAULT) {
    hu = u;
    y = u < 0.45 ? s.mvY0 + (s.mvTop - s.mvY0) * (1 - (1 - u / 0.45) ** 2) : s.mvTop + (s.mvY1 - s.mvTop) * ((u - 0.45) / 0.55) ** 2;
  } else {
    hu = u < 0.4 ? 0 : smooth((u - 0.4) / 0.6);
    y = u < 0.7 ? s.mvY0 + (s.mvTop - s.mvY0) * smooth(u / 0.7) : s.mvTop + (s.mvY1 - s.mvTop) * smooth((u - 0.7) / 0.3);
  }
  s.x = s.mvX0 + (s.mvX1 - s.mvX0) * hu; s.y = y; s.z = s.mvZ0 + (s.mvZ1 - s.mvZ0) * hu;
  s.vx = s.vz = s.vy = 0; s.onGround = 0;
  if (u >= 1) {
    s.x = s.mvX1; s.y = s.mvY1; s.z = s.mvZ1; s.onGround = 1;
    if (s.mv === MOVE.VAULT) { s.vx = -Math.sin(s.yaw) * MOVE.vaultCarry; s.vz = -Math.cos(s.yaw) * MOVE.vaultCarry; ev.landed = 3; }
    else ev.landed = 1;
    s.mv = 0;
  }
}

export function stepPlayer(s, inp, map, dt) {
  const ev = { fired: -1, spread: 0, threw: false, reloaded: false, jumped: false, landed: 0 };
  if (!s.alive) return ev;
  const b = inp.buttons;
  s.yaw = inp.yaw;
  s.pitch = clamp(inp.pitch, -1.45, 1.45);
  if (s.veh >= 0) { s.trigHeld = (b & BTN.FIRE) ? 1 : 0; s.gHeld = (b & BTN.GRENADE) ? 1 : 0; s.vx = s.vy = s.vz = 0; return ev; }

  // --- stance ---
  const swim = isSwimming(s, map);
  // (under an open canopy crouch and prone don't change the stance - the handles and lines are hung off the standing
  // eye - they spill air from it instead: moveOnFoot, CHUTE.spill)
  const wantCrouch = (b & BTN.CROUCH) !== 0 && !swim && s.chute !== 2, wantProne = (b & BTN.PRONE) !== 0 && s.chute !== 2;
  const deep = s.y < WATER_LEVEL - 0.25;
  if (wantProne && s.onGround && !deep) { s.prone = 1; s.crouch = 0; }
  else if (s.prone && (!wantProne || deep)) {
    // get up only where there's room: to a crouch if that's all that fits
    if (!blocked(map, s.x, s.y + EPS, s.z, wantCrouch ? PLAYER.crouchHeight : PLAYER.height)) s.prone = 0;
    else if (!blocked(map, s.x, s.y + EPS, s.z, PLAYER.crouchHeight)) { s.prone = 0; s.crouch = 1; }
  }
  if (!s.prone) {
    if (wantCrouch) s.crouch = 1;
    else if (s.crouch && !blocked(map, s.x, s.y + EPS, s.z, PLAYER.height)) s.crouch = 0;
  }
  const mx = clamp(inp.mx, -1, 1), mz = clamp(inp.mz, -1, 1);
  s.ads = (b & BTN.ADS) && !s.switchT && !swim && weaponIn(s, s.weapon).kind !== 'melee' ? 1 : 0;
  const wasSprinting = s.sprint;
  s.sprint = (b & BTN.SPRINT) && !s.chute && mz > 0.3 && !s.crouch && !s.prone && !s.ads && !swim && !(b & BTN.FIRE) && s.reload <= 0 && !s.mv ? 1 : 0;
  // slide: crouching from a sprint at speed; it runs down from MOVE.slideSpeed over slideDur, ended early by letting
  // go of crouch, leaving the ground, going prone or swimming (and in moveOnFoot by running into something)
  if (s.mv === MOVE.SLIDE) {
    s.mvT += dt;
    if (!wantCrouch || s.prone || swim || !s.onGround || s.mvT >= s.mvDur - MV_EPS) s.mv = 0;
  } else if (!s.mv && wantCrouch && wasSprinting && s.onGround && !s.prone && Math.hypot(s.vx, s.vz) >= MOVE.slideMin) {
    const v = Math.hypot(s.vx, s.vz);
    s.mv = MOVE.SLIDE; s.mvT = 0; s.mvDur = MOVE.slideDur; s.mvX1 = s.vx / v; s.mvZ1 = s.vz / v; ev.slid = true;
  }

  // --- lean: toward the side asked, as far as there's room at the shoulder; back upright otherwise ---
  const leanAsk = ((b & BTN.LEAN_R) ? 1 : 0) - ((b & BTN.LEAN_L) ? 1 : 0);
  let leanTo = 0;
  if (leanAsk && s.onGround && !s.prone && !s.sprint && !s.mv && !swim) {
    const sh = s.y + eyeHeight(s) - 0.3, rx = Math.cos(s.yaw), rz = -Math.sin(s.yaw);
    for (const f of [1, 2 / 3, 1 / 3]) {
      const d = leanAsk * f * (LEAN.side + PLAYER.radius * 0.5), px = s.x + rx * d, pz = s.z + rz * d, P = LEAN.probe;
      if (!map.queryBoxes(px - P, sh, pz - P, px + P, sh + 0.45, pz + P, tmp).some((bx) => nearBox(map, bx, px, pz, P))) { leanTo = leanAsk * f; break; }
    }
  }
  const leanStep = LEAN.rate * dt;
  s.lean = s.lean < leanTo ? Math.min(leanTo, s.lean + leanStep) : Math.max(leanTo, s.lean - leanStep);

  s.raise = wasSprinting && !s.sprint && s.weapon === 0 ? RIFLE_HANDLING.raise : Math.max(0, s.raise - dt);

  if (climbing(s)) stepClimb(s, dt, ev);
  else moveOnFoot(s, map, dt, b, mx, mz, swim, ev);

  // --- weapons ---
  const W = weaponIn(s, s.weapon);
  if (s.cooldown > 0) s.cooldown -= dt;
  s.bloom = Math.max(0, s.bloom - W.bloomDecay * dt);
  if (inp.weapon !== s.weapon && inp.weapon >= 0 && inp.weapon < WEAPONS.length && s.switchT <= 0) {
    s.weapon = inp.weapon; s.raise = 0; s.switchT = SWITCH_TIME; s.reload = 0;
  }
  if (s.switchT > 0) { s.switchT -= dt; if (s.switchT < 0) s.switchT = 0; }
  const Wc = weaponIn(s, s.weapon);
  const wi = s.weapon;
  if (s.reload > 0) {
    const before = s.reload, seatAt = wi === 0 ? Wc.reload * (1 - RIFLE_HANDLING.seated) : 0;
    s.reload = Math.max(0, before - dt);
    if (before > seatAt && s.reload <= seatAt) {
      const take = Math.min(Wc.mag - s.mag[wi], s.reserve[wi]);
      s.mag[wi] += take; s.reserve[wi] -= take;
      ev.magSeated = wi === 0;
    }
    ev.reloaded = s.reload === 0;
  }
  // ammo crates: reloading beside one tops up reserves and grenades first (so an empty soldier can reload at once)
  if ((b & BTN.RELOAD) && map.ammo) for (const a of map.ammo) {
    if (Math.abs(a.y - s.y) < 2 && Math.hypot(a.x - s.x, a.z - s.z) < AMMO_CRATE.radius) {
      const P = PRIMARIES[s.prim || 0];
      if (s.reserve[0] < P.reserve || s.reserve[1] < WEAPONS[1].reserve || s.reserve[3] < WEAPONS[3].reserve || s.grenades < GRENADE.count) ev.resupplied = true;
      s.reserve[0] = P.reserve; s.reserve[1] = WEAPONS[1].reserve; s.reserve[3] = WEAPONS[3].reserve; s.grenades = GRENADE.count;
      break;
    }
  }
  if ((b & BTN.RELOAD) && s.reload <= 0 && s.switchT <= 0 && s.mag[wi] < Wc.mag && s.reserve[wi] > 0) { s.reload = Wc.reload; ev.reloadStarted = true; }

  const fire = (b & BTN.FIRE) !== 0;
  if (Wc.kind === 'melee') {
    // knife: one stab per click, no ammo
    if (fire && !s.trigHeld && !climbing(s) && s.switchT <= 0 && s.cooldown <= 0) { s.cooldown = Wc.interval; ev.fired = wi; ev.spread = 0; }
  } else if (fire && !swim && !climbing(s) && s.switchT <= 0 && s.raise <= 0 && s.reload <= 0 && s.cooldown <= 0) {
    if (s.mag[wi] > 0) {
      if (Wc.auto || !s.trigHeld) {
        s.mag[wi]--;
        s.cooldown += Wc.interval;
        if (s.cooldown < 0) s.cooldown = Wc.interval * 0.5;
        const hs = Math.hypot(s.vx, s.vz) / PLAYER.walk;
        ev.spread = (s.ads ? Wc.spreadAds : Wc.spreadHip) + Math.min(1, hs) * Wc.spreadMove * (s.ads ? 0.4 : 1) + s.bloom + (s.onGround ? 0 : 0.04);
        if (s.crouch) ev.spread *= 0.75;
        if (s.prone) ev.spread *= 0.5;
        s.bloom = Math.min(Wc.bloomMax, s.bloom + Wc.bloom);
        ev.fired = wi;
      }
    } else if (s.reserve[wi] > 0 && !s.trigHeld) { s.reload = Wc.reload; ev.reloadStarted = true; }
  }
  if (s.cooldown < 0 && !fire) s.cooldown = 0;
  s.trigHeld = fire ? 1 : 0;

  if (s.nadeCd > 0) s.nadeCd -= dt;
  const gr = (b & BTN.GRENADE) !== 0;
  if (gr && !s.gHeld && !swim && !climbing(s) && s.nadeCd <= 0 && s.grenades > 0 && s.switchT <= 0) {
    s.grenades--; s.nadeCd = GRENADE.cooldown; ev.threw = true;
  }
  s.gHeld = gr ? 1 : 0;
  return ev;
}

// swimming: afloat in water deeper than SWIM.depth (the surface holds him up there; see the vertical step)
export function isSwimming(s, map) {
  const g = map.solidAt ? map.solidAt(s.x, s.z) : map.heightAt(s.x, s.z);
  return s.veh < 0 && g < WATER_LEVEL - SWIM.depth && s.y < WATER_LEVEL - SWIM.depth + 0.15;
}

// Deterministic spread: same seed on client & server => same bullet direction.
export function shotSeed(playerId, seq) {
  return (Math.imul(seq, 2654435761) ^ Math.imul(playerId + 1, 40503)) >>> 0;
}
export function shotDirection(yaw, pitch, spread, seed, out = [0, 0, 0]) {
  const rng = mulberry32(seed);
  const a = rng() * Math.PI * 2;
  const r = Math.sqrt(rng()) * spread;
  return dirFromAngles(yaw + Math.cos(a) * r, pitch + Math.sin(a) * r, out);
}

// A shotgun's pellet k of n (PRIMARIES' pellets): the first flies along dir (the aimed line, already spread), the rest
// in a ring round it - evenly spaced, turned and jittered by the shot's seed - between 45% and 100% of cone (rad) out,
// so every shot is a full pattern rather than a clump. Same seed on both sides, same pellets.
export function pelletDirection(dir, k, n, cone, seed, out = [0, 0, 0]) {
  out[0] = dir[0]; out[1] = dir[1]; out[2] = dir[2];
  if (k === 0 || n < 2) return out;
  const rng = mulberry32((seed ^ Math.imul(k, 0x9e3779b1)) >>> 0), turn = mulberry32(seed)();
  const a = ((k - 1) / (n - 1) + turn + (rng() - 0.5) * 0.1) * Math.PI * 2, r = cone * (0.45 + 0.55 * Math.sqrt(rng()));
  const ux = -dir[2], uz = dir[0], ul = Math.hypot(ux, uz) || 1, px = ux / ul, pz = uz / ul;   // across the line, level
  const qx = dir[1] * pz, qy = dir[2] * px - dir[0] * pz, qz = -dir[1] * px;                  // and up it
  const c = Math.cos(a) * r, sn = Math.sin(a) * r;
  out[0] += px * c + qx * sn; out[1] += qy * sn; out[2] += pz * c + qz * sn;
  const l = Math.hypot(out[0], out[1], out[2]); out[0] /= l; out[1] /= l; out[2] /= l;
  return out;
}

// Hitboxes for a player at position (x,y,z) with stance; returns test against ray.
// Returns {t, head} or null.
export function rayPlayer(ox, oy, oz, dx, dy, dz, maxT, px, py, pz, crouch, lx = 0, ly = 0, lz = 0) {
  // crouch: stance code (0 standing, 1 crouched, 2 prone); booleans still work for 0/1. (lx, ly, lz): how far a lean
  // has moved the head (leanShift); the body box stays where the feet are
  if (crouch === 2) {   // lying flat: a low, wide body box and a small head box
    const tHead = rayBox(ox, oy, oz, dx, dy, dz, px - 0.15, py + 0.18, pz - 0.15, px + 0.15, py + 0.5, pz + 0.15, maxT);
    const tBody = rayBox(ox, oy, oz, dx, dy, dz, px - 0.6, py, pz - 0.6, px + 0.6, py + 0.35, pz + 0.6, maxT);
    if (tHead >= 0 && (tBody < 0 || tHead <= tBody)) return { t: tHead, head: true };
    if (tBody >= 0) return { t: tBody, head: false };
    return null;
  }
  const h = crouch ? PLAYER.crouchHeight : PLAYER.height;
  const headY = py + (crouch ? PLAYER.crouchEye : PLAYER.eye);
  const r = 0.3;
  // head box
  const hx = px + lx, hz = pz + lz, hy = headY + ly;
  const tHead = rayBox(ox, oy, oz, dx, dy, dz, hx - 0.15, hy - 0.14, hz - 0.15, hx + 0.15, hy + 0.18, hz + 0.15, maxT);
  const tBody = rayBox(ox, oy, oz, dx, dy, dz, px - r, py, pz - r, px + r, headY - 0.14, pz + r, maxT);
  if (tHead >= 0 && (tBody < 0 || tHead <= tBody)) return { t: tHead, head: true };
  if (tBody >= 0) return { t: tBody, head: false };
  void h;
  return null;
}
// how far a lean moves the head: [x, y, z] (the eye's offset, eyePos)
export function leanShift(lean, yaw, out = [0, 0, 0]) {
  const k = lean * LEAN.side;
  out[0] = Math.cos(yaw) * k; out[1] = -lean * lean * LEAN.drop; out[2] = -Math.sin(yaw) * k;
  return out;
}
function rayBox(ox, oy, oz, dx, dy, dz, x0, y0, z0, x1, y1, z1, maxT) {
  let tmin = 0, tmax = maxT;
  const o = [ox, oy, oz], d = [dx, dy, dz], mn = [x0, y0, z0], mx = [x1, y1, z1];
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]) < 1e-9) { if (o[i] < mn[i] || o[i] > mx[i]) return -1; continue; }
    let t1 = (mn[i] - o[i]) / d[i], t2 = (mx[i] - o[i]) / d[i];
    if (t1 > t2) { const t = t1; t1 = t2; t2 = t; }
    if (t1 > tmin) tmin = t1;
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return -1;
  }
  return tmin;
}

export function weaponDamage(W, dist, head) {
  const t = clamp((dist - W.nearRange) / (W.farRange - W.nearRange), 0, 1);
  const d = W.dmgNear + (W.dmgFar - W.dmgNear) * t;
  return Math.round(head ? d * W.headMul : d);
}
