// A container port on the archipelago (PORT): a terminal on reclaimed land out past the skirt behind one HQ, its quay
// facing the map, three ship-to-shore cranes along it working a container ship moored alongside, and the yard behind
// stacked with containers. Scenery only, out of anyone's reach: the clients work it out from the map (portSite) and
// move the cranes' spreaders; nothing collides with it.

// out: how far past the skirt's edge the quay's face stands (the ship moored `ship` m off it, toward the map); L: the
// terminal's length along the quay, D its depth behind it, top its deck over the sea; cranes: along the quay (m from its
// middle); yard: rows of container stacks behind the cranes' legs (rows, blocks a row, containers a block along the quay
// and across it, the most stacked); cycle: a crane's lift, ship to quay and back (s)
export const PORT = {
  out: 230, ship: 22, L: 440, D: 190, top: 2.6, cranes: [-70, 0, 70],
  yard: { rows: 6, blocks: 5, along: 6, across: 4, high: 4, gap: 14 }, cycle: 72,
  palette: [[0.62, 0.16, 0.12], [0.16, 0.3, 0.52], [0.2, 0.42, 0.26], [0.7, 0.55, 0.15], [0.55, 0.55, 0.52], [0.32, 0.2, 0.14], [0.85, 0.38, 0.12], [0.2, 0.22, 0.24]],
};

// -> null (not the archipelago), or { side (its x side: the HQ it's behind), x (the quay's face), shipX, top, stacks:
// [{ x, y, z, col }] (each container's middle: 12.2 m long along the quay, z; 2.44 across, 2.6 high; col into
// PORT.palette), deck: [{ x, y, z, col }] (the ship's deck cargo, in its frame: z along it) }
export function portSite(map) {
  if (map.biome !== 'islands' || !map.skirt || !map.hqs) return null;
  const P = PORT, E = map.half + map.skirt.width, s = map.seed ?? 0;
  const hq = map.hqs[(s | 0) % 2], side = Math.sign(hq.x) || 1;
  const x = side * (E + P.out);
  let k = (s * 9301 + 49297) % 233280;
  const rnd = () => { k = (k * 9301 + 49297) % 233280; return k / 233280; };
  // the yard: containers along the quay (12.2 m along z), in blocks of rows, stacked 1..high, a few slots empty
  const stacks = [], Y = P.yard, back = side;   // (back: away from the map, into the terminal)
  for (let r = 0; r < Y.rows; r++) {
    const rx = x + back * (48 + r * (Y.across * 2.6 + Y.gap));
    for (let b = 0; b < Y.blocks; b++) {
      const z0 = -P.L / 2 + 40 + b * ((P.L - 80) / Y.blocks);
      for (let i = 0; i < Y.along; i++) for (let j = 0; j < Y.across; j++) {
        const n = rnd() < 0.08 ? 0 : 1 + Math.floor(rnd() * Y.high);
        for (let h = 0; h < n; h++) stacks.push({ x: rx + back * j * 2.6, y: P.top + 1.3 + h * 2.6, z: z0 + i * 13.0, col: Math.floor(rnd() * P.palette.length) });
      }
    }
  }
  // the ship's deck cargo: bays along it, rows across, tiers stacked (in the ship's frame: z along it, x across)
  const deck = [];
  for (let bay = 0; bay < 11; bay++) for (let row = 0; row < 8; row++) {
    const n = 1 + Math.floor(rnd() * 4);
    for (let h = 0; h < n; h++) deck.push({ x: (row - 3.5) * 2.6, y: 8.0 + 1.3 + h * 2.6, z: -68 + bay * 13.2, col: Math.floor(rnd() * P.palette.length) });
  }
  return { side, x, shipX: x - side * P.ship, top: P.top, stacks, deck };
}

// a crane's spreader t s into the clock: how far out along its boom (0: over the quay's back, 1: over the ship's far side)
// and how far down from the boom (0..1), and whether it carries a container
export function spreaderAt(t, i) {
  const c = PORT.cycle, u = ((t + i * c * 0.37) % c + c) % c / c;
  // out over the ship (0-.3), down, up loaded (.3-.45), back over the quay (.45-.75), down, up empty (.75-1)
  const ease = (a) => a * a * (3 - 2 * a);
  if (u < 0.3) return { out: ease(u / 0.3), down: 0, load: false };
  if (u < 0.45) { const v = (u - 0.3) / 0.15; return { out: 1, down: Math.sin(v * Math.PI), load: v > 0.5 }; }
  if (u < 0.75) return { out: 1 - ease((u - 0.45) / 0.3), down: 0, load: true };
  const v = (u - 0.75) / 0.25; return { out: 0, down: Math.sin(v * Math.PI), load: v < 0.5 };
}
