// Sling loads (docs/sling-plan.md): the HC-40 transport carries a ground vehicle, or a
// shipping container (a box of the map while it stands: map.placeBox), on a cable under its belly. Shared by
// the server and the pilot's prediction, so everything here is + - * / and Math.sqrt / atan2 on both sides alike.
//
// The load hangs from the hook as a pendulum (position-based: integrated under gravity and air drag, then put back
// on the cable's sphere if it has swung out past it; a cable can't push, so a load nearer the hook than the cable is
// long - resting on the ground, set down - is slack and puts nothing on the helicopter). What the cable takes out of
// the load's motion it gives the helicopter in the ratio of their masses (SLING.couple: the arcade flight model pulls
// itself back), so a swinging tank tugs at it. The load meets the ground and what's built (its hull circles), and
// can be set down on either; its heading follows the helicopter's (two hooks hold it, as on the real aircraft) and it
// leans with the cable, which is what the snapshot's pitch and roll carry to everyone else.
import { clamp, wrapAngle } from '../fieldkit/core/math.js';
import { WATER_LEVEL, boxTop } from './map.js';

export const SLING = {
  len: 10,              // m of cable, the hook to the load's lift point
  hook: 0.44,           // m over the helicopter's origin (the ground under it) the hook hangs: its belly (build_models.py HC_HOOKS)
  window: { r: 3.5, lo: 2.5, hi: 22, speed: 3 },   // a pickup: the hook within r m sideways of the lift point, lo-hi m over it, slower than speed m/s
  reel: 6,              // m/s the cable is wound in when a load is hooked from further up than its length
  deploy: 0.8,          // s the cables take to reach the load once hooked (the client's animation; attached at once)
  drag: 0.15,           // air drag on the load, 1/s: damps the swing and trails it behind at speed
  damp: 0.2,            // 1/s the load's motion relative to the helicopter dies away (the cable's friction and the air round it): settles a swing without trailing it further
  twist: 1.6,           // 1/s the two hooks bring the load's heading round to the helicopter's
  lean: 0.5,            // how much of the cable's angle the load leans with
  tilt: 4,              // 1/s the load's lean follows
  couple: 0.6,          // the helicopter's share of a pull is m / (1 + m), m = the load's mass * couple
  friction: 3,          // 1/s a load dragged along the ground loses its way
  drop: { safe: 10, wreck: 30 },  // m/s at touchdown after a drop (a ground vehicle falls at 18 m/s^2: ~3 m and ~25 m): up to safe nothing, then damage rising to destroyed at wreck
  crew: 90,             // hp the crew of a load dropped at the wreck speed lose (less in proportion, as the vehicle's damage)
  swing: { hurt: 9, k: 30 },   // a load swung into something faster than hurt m/s loses k hp a m/s over it
  fall: { g: 18, most: 28 },   // a container falling: m/s^2 (as the ground vehicles), and its top speed
  crush: 60,            // hp a vehicle under a falling container loses for each m/s it comes down at over drop.safe
  release: 0.35,        // s FIRE is held to let go in the air (a press when the load rests on something)
  // the flight model under a load of mass m (0..1): climb, top speed, response each lose this share times m; the
  // ceiling comes down ceil * m metres; fuel burns (1 + m) times as fast
  climb: 0.55, speed: 0.35, resp: 0.4, ceil: 35,
};

// where the cable meets a load: over its middle, at the top of its hull box
export const liftY = (D) => (D.cy ?? 0) + (D.half ? D.half[1] : 1);
// the mass a load hangs on the helicopter with (0: nothing slung)
export const slungMass = (load, D) => (load && D?.sling ? D.sling.mass : 0);

const tmpB = [], nearP = [0, 0];
// a load against the world, moved for this step already: the walls it's pushed out of, what it comes to rest on
function meetWorld(load, map, dt, ev, LD) {
  // its hull circles against what's built (anything under its belly's reach is something to rest on), and
  // the ground (or a boat's water) as the floor
  let floor = map.groundAt ? map.groundAt(load.x, load.z, load.y + 0.5) : map.heightAt(load.x, load.z);
  if (LD.boat) floor = Math.max(floor, WATER_LEVEL);
  const fx = -Math.sin(load.yaw), fz = -Math.cos(load.yaw), r = LD.radius ?? 1.5, cy = load.y + (LD.cy ?? 1);
  for (const oz of LD.circles || [0]) {
    let sx = load.x + fx * oz, sz = load.z + fz * oz;
    const hits = map.queryBoxes(sx - r, load.y, sz - r, sx + r, cy + (LD.half ? LD.half[1] : 1), sz + r, tmpB);
    for (const b of hits) {
      if (map.alive && !map.alive[b.id]) continue;
      const [qx, qz] = map.nearestXZ ? map.nearestXZ(b, sx, sz, nearP) : [clamp(sx, b.min[0], b.max[0]), clamp(sz, b.min[2], b.max[2])];
      const t = boxTop(b, qx, qz);
      if (t <= load.y + 0.5) { if (t > floor) floor = t; continue; }   // (under it: a roof, a wall top to set it on)
      let ex = sx - qx, ez = sz - qz;
      const d = Math.sqrt(ex * ex + ez * ez);
      if (d >= r) continue;
      if (d < 1e-6) { ex = fx; ez = fz; } else { ex /= d; ez /= d; }
      const push = r - (d < 1e-6 ? 0 : d);
      load.x += ex * push; load.z += ez * push; sx += ex * push; sz += ez * push;
      const vn = load.vx * ex + load.vz * ez;
      if (vn < 0) { load.vx -= vn * ex; load.vz -= vn * ez; ev.loadImpact = Math.max(ev.loadImpact || 0, -vn); }
    }
  }
  if (load.y <= floor) {
    if (load.vy < 0) { ev.loadImpact = Math.max(ev.loadImpact || 0, -load.vy); load.vy = 0; }
    load.y = floor;
    const fk = Math.max(0, 1 - SLING.friction * dt);   // dragged along it, it loses its way
    load.vx *= fk; load.vz *= fk;
    load.onGround = 1;
  } else load.onGround = load.y - floor < 0.05 ? 1 : 0;
}
// One step of a load slung under its helicopter: after the helicopter's own step (its position final for this tick).
// LD is VDEF[load.type]. ev.loadImpact: the hardest the load struck something this step (m/s).
export function stepSling(heli, load, map, dt, ev, LD) {
  const S = SLING, m = LD.sling.mass * S.couple, kH = m / (1 + m);
  const ly = liftY(LD);
  // the cable's length now: S.len, or - hooked from higher than that - what it was last step, wound in S.reel m/s
  const px = load.x - (heli.x - heli.vx * dt), py = load.y + ly - (heli.y + S.hook - heli.vy * dt), pz = load.z - (heli.z - heli.vz * dt);
  const len = Math.max(S.len, Math.sqrt(px * px + py * py + pz * pz) - S.reel * dt);
  // the load under gravity and air drag
  load.vy -= 9.8 * dt;
  const dk = 1 - S.drag * dt, dm = S.damp * dt;
  load.vx *= dk; load.vy *= dk; load.vz *= dk;
  load.vx -= (load.vx - heli.vx) * dm; load.vz -= (load.vz - heli.vz) * dm;
  load.x += load.vx * dt; load.y += load.vy * dt; load.z += load.vz * dt;
  // the cable: the lift point back onto the sphere round the hook if it's out past it, both bodies sharing the
  // correction and the motion along the cable by their masses
  const hx = heli.x, hy = heli.y + S.hook, hz = heli.z;
  let dx = load.x - hx, dy = load.y + ly - hy, dz = load.z - hz;
  const L = Math.sqrt(dx * dx + dy * dy + dz * dz);
  let taut = false;
  if (L > len && L > 1e-6) {
    taut = true;
    dx /= L; dy /= L; dz /= L;
    const over = L - len;
    load.x -= dx * over; load.y -= dy * over; load.z -= dz * over;   // (the load takes all of it: the helicopter is moved through its speed)
    const vrel = (load.vx - heli.vx) * dx + (load.vy - heli.vy) * dy + (load.vz - heli.vz) * dz;
    if (vrel > 0) {   // separating along the cable: it takes it up
      // the helicopter's share (its mass's), less the load's weight this step: its rotor carries that (the flight
      // model's climb under a load says how well) - given it whole, it had dragged the helicopter down to the ground;
      // the load takes the rest, so the two then move apart no more
      const pull = Math.max(0, vrel + 9.8 * dt * dy) * kH, rest = vrel - pull;
      heli.vx += dx * pull; heli.vz += dz * pull;   // (sideways only: the up and down of a swing is the rotor's to hold - given it too, a swinging tank dragged the helicopter down 26 m in 15 s once it stopped)
      load.vx -= dx * rest; load.vy -= dy * rest; load.vz -= dz * rest;
    }
  }
  meetWorld(load, map, dt, ev, LD);
  // its heading round to the helicopter's; its lean with the cable (none resting on the ground)
  load.yaw = wrapAngle(load.yaw + wrapAngle(heli.yaw - load.yaw) * Math.min(1, S.twist * dt));
  let tp = 0, tr = 0;
  if (taut && !load.onGround) {
    const ux = hx - load.x, uy = hy - (load.y + ly), uz = hz - load.z;   // up the cable
    const fx = -Math.sin(load.yaw), fz = -Math.cos(load.yaw), f = ux * fx + uz * fz, rr = ux * -fz + uz * fx;                 // (right: (cos yaw, -sin yaw) = (-fz, fx))
    tp = -S.lean * Math.atan2(f, uy);    // the hook ahead: the top pulled forward, nose down
    tr = -S.lean * Math.atan2(rr, uy);   // to the right: the right side down
  }
  const kt = Math.min(1, S.tilt * dt);
  load.pitch += (tp - load.pitch) * kt; load.roll += (tr - load.roll) * kt;
  load.throttle = 0;
  return taut;
}

// A container let go of (VT.CONTAINER; a vehicle falls by its own step): straight down with the way it had, turning no
// more, its lean easing off, no faster than SLING.fall.most (a step it can't pass through a roof in)
export function stepFall(load, map, dt, ev, LD) {
  const F = SLING.fall, k = Math.min(1, SLING.tilt * dt);
  load.vy = Math.max(-F.most, load.vy - F.g * dt);
  load.x += load.vx * dt; load.y += load.vy * dt; load.z += load.vz * dt;
  load.pitch -= load.pitch * k; load.roll -= load.roll * k;
  meetWorld(load, map, dt, ev, LD);
}

// The container a hook at (x, y, z) is over: the nearest sideways standing within r m of it, its top lo-hi m below; of a
// stack, the one on top. -> its box, or null (the server's slingTarget and the pilot's sight, main.js slingSight)
export function containerUnder(map, x, y, z, r, lo, hi) {
  let best = null, bd = Infinity;
  for (const b of map.loose || []) {
    if (!map.alive[b.id]) continue;
    const dx = (b.min[0] + b.max[0]) / 2 - x, dz = (b.min[2] + b.max[2]) / 2 - z, d = Math.sqrt(dx * dx + dz * dz), below = y - b.max[1];
    if (d > r || below < lo || below > hi || d + below * 0.5 >= bd) continue;
    bd = d + below * 0.5; best = b;
  }
  return best;
}

// The flight model's numbers under a load of mass m (0..1), from its own F (stepHeli)
export function loadedFly(F, m, out) {
  const S = SLING;
  out.resp = F.resp * (1 - S.resp * m); out.vresp = F.vresp * (1 - S.resp * m);
  out.climb = F.climb * (1 - S.climb * m); out.strafe = F.strafe * (1 - S.speed * m); out.tilt = F.tilt;
  return out;
}
