// The islands' lighthouses at night (the signature prop, map.props; most generated archipelago maps have one): two beams
// back to back turning over the sea, on the server's clock, so every client sees them point the same way. Scenery only,
// nothing on the wire: the beams are light in the air (main.js drawLighthouses) and light nothing in the fight.

// lamp: m the lantern's middle stands over the prop's foot (at scale 1); turn: s a full turn; rise: how much a beam
// climbs a metre out (level, it would sweep through whoever stands on the hills); len: its reach (m); k: how bright
// against the night war's searchlights - faint, since soldiers stand behind it; far: seen no further than this (m)
export const LIGHTHOUSE = { lamp: 15.5, turn: 14, rise: 0.05, len: 320, k: 0.4, far: 900 };

// -> [{ x, y, z, at }]: the lanterns, and where in its turn each starts (radians, from where it stands)
export function lighthouses(map) {
  return (map.props || []).filter((p) => p.t === 'lighthouse').map((p) => ({ x: p.x, y: p.y + LIGHTHOUSE.lamp * (p.s || 1), z: p.z, at: ((p.x * 0.37 + p.z * 0.61) % 1) * Math.PI * 2 }));
}
// the way beam i (0, 1) points t s into the server's clock: a unit vector into out
export function beamOf(L, i, t, out = [0, 0, 0]) {
  const a = L.at + (t % LIGHTHOUSE.turn) / LIGHTHOUSE.turn * Math.PI * 2 + i * Math.PI, l = Math.hypot(1, LIGHTHOUSE.rise);
  out[0] = Math.cos(a) / l; out[1] = LIGHTHOUSE.rise / l; out[2] = Math.sin(a) / l;
  return out;
}
