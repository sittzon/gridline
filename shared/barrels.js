// The red barrels: fuel drums. A shot or a blast sets one alight; it burns for its fuse, then goes up (server/barrels.js),
// lighting the red ones near it. The others are empty drums, knocked about and broken as before. Which are red comes from
// where they stand, so the server and every client agree on it with nothing sent - unless the level editor gave one a look
// of its own (p.look, in the map's data).

export const BARREL = {
  red: 1,                 // the red one of PROP_LOOK.barrel's colours (renderer.js), of
  looks: 4,               // this many
  fuse: [4, 6],           // s from a shot to the blast
  fuseBlast: [0.6, 1.5],  // and from another blast: a stack goes up one after another
  burn: { reach: 0.9, heat: 0.8 },   // stood against while alight (FIRE.dps, server/wildfire.js)
  flee: 8,                // bots get this far off a burning one (m)
  radius: 6.5, dmg: 150, blockDmg: 150, blockRadius: 2.6, vehDmg: 130, crater: [1.8, 0.35],
};

// a prop's own number, 0..1, by where it stands (or by the look it was given): which of its looks it has
export const propSeed = (p) => (p.look !== undefined ? (p.look + 0.5) / BARREL.looks : Math.abs(Math.sin(p.x * 12.9898 + p.z * 78.233)) * 43758.5453 % 1);
export const lookOf = (p) => Math.floor(propSeed(p) * BARREL.looks);
export const isFuel = (p) => p.t === 'barrel' && lookOf(p) === BARREL.red;
