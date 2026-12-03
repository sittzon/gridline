// A freighter run aground on the archipelago (FREIGHTER): a rusting 130 m cargo ship stuck fast on a reef out past
// the second carrier's line (the side away from the wind farm), listing and down by the stern. Scenery only, out of
// anyone's reach: the clients work it out from the map (freighterSite); nothing collides with it.

import { carrierCourses } from './carrier.js';

// out: how far past the carrier's line; span: where along the side (its middle within +-span of the map's); list /
// trim: its heel (radians, to its seaward side) and how far down by the stern; sink: how far its waterline sits under
// its marks (negative: its keel on the reef, it stands that much out of the sea)
export const FREIGHTER = { out: 170, span: 260, list: 0.17, trim: 0.025, sink: -3.2, L: 130 };

// -> null (not the archipelago), or { x, z, yaw, side, list, trim, y (its waterline's height: the sea's, less `sink`) }
export function freighterSite(map) {
  if (map.biome !== 'islands') return null;
  const cs = carrierCourses(map), c = cs[1] || cs[0];
  if (!c) return null;
  const F = FREIGHTER, h = Math.sin((map.seed ?? 0) * 12.9898) * 43758.5453, f = h - Math.floor(h);
  const x = (f * 2 - 1) * F.span, z = c.side * (c.D + F.out);
  // lying roughly along the shore, its bow a little toward the map; heeled over to seaward
  const yaw = (f < 0.5 ? 0 : Math.PI) + (f - 0.5) * 0.6 * c.side;
  return { x, z, yaw, side: c.side, list: F.list * (f < 0.5 ? -c.side : c.side), trim: F.trim, y: -F.sink };
}
