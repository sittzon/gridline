// What a round's shelling adds up to: how churned the ground is, from every crater so far. Where several lie near one another the
// earth between them is torn up too, and no grass stands on it - so the bots (grass.js: what hides a soldier) and the picture
// (public/js/scars.js) both go by this. From the craters alone, which every client has, late ones too, and in no order that matters;
// + - * / alone: every engine the same.
import { smoothstep } from '../fieldkit/core/math.js';

// a crater of radius r counts out to r * wide + more m round it; the ground is bare from `from`, wholly so at `full`. One crater alone never
// gets there past its own rim: two about 10 m apart do, half-way
export const SCAR = { wide: 2.6, more: 4, from: 0.95, full: 1.45 };
export const scarReach = (r) => r * SCAR.wide + SCAR.more;
export function scarOf(dx, dz, r) {
  const R = scarReach(r), q = 1 - (dx * dx + dz * dz) / (R * R);
  return q > 0 ? q * q * Math.min(1.3, r / 2.8) : 0;
}
export const bareOf = (heat) => smoothstep(SCAR.from, SCAR.full, heat);
// how churned it is at a place, 0..1
export function churnAt(craters, x, z) {
  let h = 0;
  for (const c of craters) h += scarOf(c[0] - x, c[1] - z, c[2]);
  return bareOf(h);
}
