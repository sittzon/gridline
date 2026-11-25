// Two-word battlefield names derived from the map seed ("1337 · LOW FRUIT"). Pure and deterministic,
// so server, title screen and every client agree on what a seed is called.
import { mulberry32 } from '../fieldkit/core/math.js';

const FIRST = [
  'Low', 'High', 'Cold', 'Broken', 'Hollow', 'Iron', 'Silent', 'Red', 'Grey', 'Green', 'Black', 'Burnt',
  'Long', 'Far', 'Lost', 'Still', 'Dry', 'Wet', 'Old', 'Last', 'Bitter', 'Quiet', 'Pale', 'Rusted',
  'Sunken', 'Windy', 'Stone', 'Copper', 'Ash', 'Salt', 'Crooked', 'Lone', 'North', 'South', 'East', 'West',
  'Upper', 'Lower', 'Twin', 'Hidden', 'Muddy', 'Frost', 'Amber', 'Dusty', 'Shallow', 'Steep', 'Wild', 'Narrow',
];
const SECOND = [
  'Fruit', 'Ridge', 'Hollow', 'Ford', 'Crossing', 'Meadow', 'Orchard', 'Valley', 'Pass', 'Bend', 'Field', 'Hill',
  'Creek', 'Pines', 'Mill', 'Quarry', 'Gate', 'Fork', 'Harbor', 'Basin', 'Moor', 'Heath', 'Bridge', 'Spur',
  'Saddle', 'Gully', 'Knoll', 'Barrow', 'Grove', 'Hedge', 'Furrow', 'Marsh', 'Rise', 'Well', 'Yard', 'Watch',
  'Line', 'Trench', 'Farm', 'Acre', 'Bluff', 'Brook', 'Glen', 'Wood', 'Run', 'Cut', 'Flats', 'Hold',
];

export function mapName(seed) {
  const r = mulberry32(((seed >>> 0) ^ 0x6d2b79f5) >>> 0);
  r(); // discard the first draw: mulberry32's first output correlates with nearby seeds
  const a = FIRST[Math.floor(r() * FIRST.length)];
  let b = SECOND[Math.floor(r() * SECOND.length)];
  if (b === a) b = SECOND[(SECOND.indexOf(b) + 1) % SECOND.length];   // no "Hollow Hollow"
  return `${a} ${b}`;
}

/** "1337 · LOW FRUIT" — the sheet label used on the title, deploy and round-end screens. */
export function sheetLabel(seed) { return `${seed} · ${mapName(seed).toUpperCase()}`; }
