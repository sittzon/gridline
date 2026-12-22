// Which way a soldier looks as they deploy: toward the front - the nearest flag their side doesn't hold, one further
// from the enemy's HQ than they are counting as twice as far, or that HQ where every flag is theirs - turned aside as
// far as it takes to see past what stands in the way: a parked helicopter's flank had filled a new player's first view.
// The server picks the spot at a base by it (game.js spawnSpot), the client turns the player's view (main.js): nobody
// sees the other's answer, so the two needn't agree to the bit.
import { rayVehicle, distToVehicle, VDEF } from './vehicles.js';

export const LOOKOUT = {
  far: 18,          // m: open this far is open
  eye: 1.62, up: 0.03,   // the rays leave the eye, a hair upward (rise over run)
  step: Math.PI / 15,    // 12 degrees between rays
  fan: [1, 0.95, 0.8, 0.65, 0.55, 0.45],   // how much each ray counts, from the middle of the view out to 60 degrees: past its edge (78 degrees tall is ~110 across)
  turn: 5,          // up to 60 degrees off the front, in steps of 12
  turnCost: 0.05,   // what a step aside costs, in openness (0..1)
  room: 1.2,        // m clear of any vehicle's hull
  near: 45,         // m: what stands further off than this isn't looked at
};
const SPAN = LOOKOUT.turn + LOOKOUT.fan.length - 1, open = new Float64Array(SPAN * 2 + 1);

// owners: each flag's side (-1 none), as map.flags has them -> the way to look, a yaw (0 is -z)
export function frontYaw(map, owners, team, x, z) {
  const foe = map.hqs[1 - team], fx = foe.x - x, fz = foe.z - z, fl = Math.hypot(fx, fz) || 1;
  let tx = fx, tz = fz, best = Infinity;
  map.flags.forEach((f, i) => {
    if (owners[i] === team) return;
    const dx = f.x - x, dz = f.z - z, d = Math.hypot(dx, dz);
    if (d < 12) return;   // (standing on it)
    const k = d * (1 + 0.5 * (1 - (dx * fx + dz * fz) / (d * fl)));
    if (k < best) { best = k; tx = dx; tz = dz; }
  });
  return Math.atan2(-tx, -tz);
}
// what stands near a base, sorted out once for the spots tried there
export function around(map, vehicles, x, z) {
  const near = (o, r) => Math.abs(o.x - x) < r && Math.abs(o.z - z) < r, veh = [];
  for (const v of vehicles) if (!v.hidden && !VDEF[v.type].rail && near(v, LOOKOUT.near)) veh.push(v);
  return { veh, bushes: (map.bushes || []).filter((b) => near(b, LOOKOUT.near)) };
}
export const clearOfVehicles = (A, x, y, z) => A.veh.every((v) => distToVehicle(v, x, y + 1, z) > LOOKOUT.room);

function reach(map, A, x, y, z, yaw) {
  const dx = -Math.sin(yaw), dz = -Math.cos(yaw);
  let t = map.raycast(x, y, z, dx, LOOKOUT.up, dz, LOOKOUT.far).t;
  for (const v of A.veh) { const h = rayVehicle(x, y, z, dx, LOOKOUT.up, dz, t, v.x, v.y, v.z, v.yaw, v.type); if (h && h.t < t) t = h.t; }
  for (const b of A.bushes) {
    const bx = b.x - x, bz = b.z - z, along = bx * dx + bz * dz, r = b.r ?? 1;
    if (along > 0 && along - r < t && Math.abs(bx * dz - bz * dx) < r * 0.8) t = Math.max(0, along - r);
  }
  return t / LOOKOUT.far;
}
// -> { yaw, open }: the way nearest `front` that shows the most, and how open it is there, 0 (a wall in the face) to 1
export function lookOut(map, A, x, y, z, front) {
  const { fan, turn, step, turnCost } = LOOKOUT;
  for (let i = -SPAN; i <= SPAN; i++) open[i + SPAN] = reach(map, A, x, y + LOOKOUT.eye, z, front + i * step);
  let sum = fan[0]; for (let k = 1; k < fan.length; k++) sum += fan[k] * 2;
  let best = -Infinity, yaw = front, shown = 0;
  for (let i = -turn; i <= turn; i++) {
    let o = open[i + SPAN] * fan[0];
    for (let k = 1; k < fan.length; k++) o += (open[i + k + SPAN] + open[i - k + SPAN]) * fan[k];
    o /= sum;
    const score = o - Math.abs(i) * turnCost;
    if (score > best) { best = score; yaw = front + i * step; shown = o; }
  }
  return { yaw, open: shown, score: best };
}
