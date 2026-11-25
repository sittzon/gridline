import { mapName, sheetLabel } from './names.js';
import { mulberry32 } from '../fieldkit/core/math.js';
import { BIOMES, biomeOf } from './biomes.js';

// Both sources describe the same battlefield. Routes join named flags, HQs or junctions.
// Omitting via lets the seed choose the bends. Omitting buildings generates the towns.
const flag = (name, x, z, title = '', approach = null, inner = 29, outer = 42) => ({ name, x, z, title, approach, inner, outer });
const road = (from, to, via, infantry = false) => ({ from, to, via, infantry });
// Generated levels leave flags and roads null: createMap places the flags on the seed's dry land and links them.
// A level's size: metres a side (a generated level's from its biome, an authored one's own; 400 unless it says).
const seededLayout = {
  size: 400,
  hqs: [{ x: -150, z: 0 }, { x: 150, z: 0 }],
  flags: null, roads: null,
  roadClearance: 0, junctions: {}, river: null,
  buildings: null, cover: null, landmarks: [], towers: null,
};

// A generated level's water comes from its seed: where the main river runs and how it bends, how wide it is, and
// how wet the land around it is (a "wet" seed gets a broader river, more ponds and often a tributary to one edge).
// (s: the level's size over 400 - every distance scaled up, the bends' frequencies down, so a big map's water is the
// same shape, larger)
function seededRiver(seed, s = 1) {
  const r = mulberry32((seed ^ 0x3c6ef372) >>> 0);
  r();
  const wet = r(), side = r() < 0.5 ? -1 : 1;
  const lakes = [];
  for (let n = Math.floor(wet * 3.4), tries = 0; lakes.length < n && tries < 40; tries++) {
    const x = (r() * 2 - 1) * 140, z = (r() * 2 - 1) * 140, radius = 16 + r() * 22;
    if (Math.abs(x) > 95 && Math.abs(z) < 50 + radius) continue;   // keep the HQs dry
    if (lakes.some((l) => Math.hypot(l.x - x, l.z - z) < l.r + radius + 20)) continue;
    lakes.push({ x: Math.round(x * s), z: Math.round(z * s), r: Math.round(radius * s), depth: 7 + r() * 7 });
  }
  return {
    x: Math.round((r() - 0.5) * 70 * s), wave: (5 + r() * 19) * s, ripple: (2 + r() * 6) * s,
    freq: (0.009 + r() * 0.016) / s, freq2: (0.034 + r() * 0.03) / s, phase: r() * 6.283, phase2: r() * 6.283,
    width: 0.6 + wet * 1.05,
    fords: Array.from({ length: Math.floor(r() * 2.4) }, () => ({ z: Math.round((r() * 2 - 1) * 120 * s), halfWidth: 4 + Math.round(r() * 3) })),
    lakes,
    branch: r() < 0.15 + wet * 0.45 ? { side, z: (r() < 0.5 ? -1 : 1) * (62 + r() * 60) * s, wave: (6 + r() * 14) * s, freq: (0.012 + r() * 0.02) / s, phase: r() * 6.283, width: 0.55 + r() * 0.3 } : null,
  };
}
// a generated level of the given seed and biome, at the biome's size (HQs and water scaled to it)
// size: the biome's own unless the level editor asks for another (tools/editor/document.js)
export function seededLevel(key, seed, biomeKey, size = BIOMES[biomeKey]?.size ?? 400) {
  const s = size / 400;
  return { ...seededLayout, key, seed, name: mapName(seed), river: seededRiver(seed, s), biome: biomeKey, size, hqs: seededLayout.hqs.map((h) => ({ x: h.x * s, z: h.z * s })) };
}

// Parts use local centre X/Z, bottom Y, width/height/depth and a surface.
// The same solid parts make the landmark visible and give it collision at every detail level.
const chimney = (x, z) => ({
  x, z,
  parts: [
    [0, 0, 0, 5.0, 1.0, 5.0, 'concrete'], [0, 1, 0, 3.8, 3.2, 3.8, 'brick'],
    [0, 4.2, 0, 2.8, 7.8, 2.8, 'brick'], [0, 12, 0, 2.35, 5.6, 2.35, 'brick'],
    [0, 17.6, 0, 2.3, 0.65, 2.3, 'pale'], [0, 18.25, 0, 2.05, 2.0, 2.05, 'brick'],
    [0, 20.25, 0, 2.5, 0.55, 2.5, 'metal'],
  ],
});
const raceWall = (x, z, width) => ({ x, z, parts: [[0, -0.35, 0, width, 1.9, 0.8, 'concrete']] });
const arc = (cx, cz, r, from, to, n) => Array.from({ length: n }, (_, i) => {
  const a = (from + (to - from) * i / (n - 1)) * Math.PI / 180;
  return [Math.round(cx + Math.cos(a) * r), Math.round(cz + Math.sin(a) * r)];
});

// Kiln Crossing: a river gorge between two uplands. The kiln stands on a steep-sided knoll above the west bluff,
// the quarry is a walled pit, and a ridge, a lone signal hill and the orchard rise break up the long sight lines.
// Roads are graded into the hills (roadGrade), so every climb a vehicle needs is a sunken lane.
const K = {
  A: { x: -100, z: -68 }, B: { x: -94, z: 66 }, C: { x: -38, z: 2 }, D: { x: 76, z: -58 }, E: { x: 98, z: 56 },
};
// x/z offsets are the building's northwest corner relative to its flag.
const house = (f, dx, dz, w, d, storeys, cond) => ({ flag: f, x: K[f].x + dx, z: K[f].z + dz, w, d, storeys, cond });
const kilnCrossing = {
  key: 'kiln-crossing', name: 'Kiln Crossing', seed: 43991, biome: 'countryside',   // authored levels name their biome
  hqs: [{ x: -153, z: 6 }, { x: 151, z: -6 }],
  flags: [
    flag('A', K.A.x, K.A.z, 'Old Quarry', [K.A.x + 6, K.A.z + 5], 25, 34),
    flag('B', K.B.x, K.B.z, 'Timber Yard', [K.B.x + 4, K.B.z - 5]),
    flag('C', K.C.x, K.C.z, 'Kiln House', [K.C.x + 5, K.C.z + 3], 30, 38),
    flag('D', K.D.x, K.D.z, 'Goods Depot', [K.D.x - 2, K.D.z - 6]),
    flag('E', K.E.x, K.E.z, 'East Orchard', [K.E.x - 3, K.E.z - 6], 24, 34),
  ],
  town: 'C',   // the village on the kiln knoll
  roadClearance: 3.8, roadGrade: 0.15, junctions: { Gate: { x: 46, z: 0 } },
  towers: [{ x: 40, z: -40 }],   // the radio mast on signal hill
  river: { x: 8, wave: 4, ripple: 2, fords: [{ z: 32, halfWidth: 5 }] },
  terrain: {
    relief: 0.75,
    hills: [
      { x: -38, z: 2, r: 58, h: 10, top: 0.44 },      // the kiln knoll: flat top, steep flanks to the gorge
      { x: -104, z: -66, r: 46, h: 5, top: 0.5 },     // quarry floor, raised clear of the pond by the west road
      { x: 98, z: 58, r: 52, h: 9, top: 0.45 },       // orchard rise
      { x: 40, z: -40, r: 25, h: 17, top: 0.12 },     // signal hill: a lone steep cone over the depot road
      { x: -34, z: -146, r: 46, h: 24, top: 0.1 },    // north tor
      { x: 30, z: 146, r: 46, h: 22, top: 0.12 },     // south downs
      { x: 128, z: -112, r: 34, h: 15, top: 0.2 },
      { x: -128, z: 118, r: 34, h: 14, top: 0.2 },
    ],
    ridges: [
      { pts: arc(K.A.x, K.A.z, 44, 160, 305, 7), w: 14, h: 14, top: 0.3 },        // quarry walls, open to the southeast
      { pts: [[-73, -26], [-68, -2], [-74, 24]], w: 18, h: 8, top: 0.2 },        // kiln ridge, cut by both west roads
      { pts: [[56, -104], [90, -96], [118, -100]], w: 16, h: 10, top: 0.2 },     // depot bank
      { pts: [[-60, 96], [-120, 92]], w: 14, h: 7, top: 0.2 },                  // timber yard hedge bank
    ],
  },
  roads: [
    road('H0', 'A', [[-134, -30]]), road('H0', 'B', [[-130, 42]]),
    road('A', 'C', [[-70, -46], [-56, -16]]), road('B', 'C', [[-68, 48], [-54, 20]]),
    road('C', 'Gate', [[-12, 4], [30, 0]]),
    road('C', 'Gate', [[-22, 24], [-6, 32], [29, 32], [39, 21]], true),
    road('A', 'D', [[-66, -84], [0, -84], [52, -80]]), road('Gate', 'D', [[60, -24]]),
    road('B', 'E', [[-56, 86], [6, 88], [62, 82]]), road('Gate', 'E', [[64, 28]]),
    road('D', 'H1', [[116, -40]]), road('E', 'H1', [[128, 26]]),
  ],
  // Each building stands on its flag's graded pad.
  buildings: [
    house('A', -19, -10, 10, 8, 1, 2), house('A', 4, -20, 8, 8, 2, 1),
    house('B', -12, 10, 16, 6, 1, 0), house('B', 8, -26, 8, 8, 1, 1),
    house('C', -8, -18, 14, 6, 2, 1), house('C', -19, -2, 7, 7, 1, 2),
    house('D', 5, -19, 16, 8, 1, 0), house('D', 6, 9, 8, 10, 2, 1),
    house('E', 4, 10, 10, 8, 1, 0), house('E', 11, -4, 8, 10, 2, 0),
  ],
  // Flag, centre offset X/Z, facing angle and length of each low wall.
  cover: [['A', -3, 7, 1.4, 7], ['A', 8, 2, 0, 5], ['B', -6, -4, -2, 6], ['B', 7, 6, 1, 5],
    ['C', 4, -5, -1.3, 5], ['C', -7, 5, 2, 4], ['D', -6, 2, 3, 6], ['D', 4, -6, -1, 5],
    ['E', -5, 5, 2.2, 6], ['E', 7, 4, 0, 4]],
  // Staggered millrace walls shelter the shallow foot crossing beyond the main bridge.
  landmarks: [chimney(K.C.x + 12, K.C.z - 14), raceWall(-5, 28, 6), raceWall(5, 36, 7), raceWall(14, 28, 8), raceWall(23, 36, 6)],
};

// East Glen: seed 1337's glen by hand - the same river, fords and land. The flags are mirrored pairs (A/D, B/E: as
// far from their own HQ) round a bridgehead on the river, midway between the HQs. Three bridges alternate with the
// two fords, each square to the grid where the banks stand about level: four via points on one z hold each straight.
const G = {
  A: { x: -70, z: -60 }, B: { x: -95, z: 100 }, C: { x: 0, z: 0 }, D: { x: 70, z: -60 }, E: { x: 95, z: 100 },
};
// x/z offsets are the building's northwest corner relative to its flag.
const glenHouse = (f, dx, dz, w, d, storeys, cond) => ({ flag: f, x: G[f].x + dx, z: G[f].z + dz, w, d, storeys, cond });
const eastGlen = {
  key: 'east-glen', name: 'East Glen', seed: 1337, biome: 'countryside',
  // Balance is tuned here, never by the layout, and the same for both teams: seconds until a wrecked vehicle is back,
  // [its depot's team `lead` or more tickets behind, that many ahead]. Level on tickets: the type's usual time. A long
  // ramp on purpose: full effect from a small lead punished whoever was briefly ahead early in the round.
  respawn: { lead: 100, tank: [15, 90], jeep: [10, 30], heli: [30, 75] },
  hqs: [{ x: -150, z: 0 }, { x: 150, z: 0 }],
  flags: [
    flag('A', G.A.x, G.A.z, 'Town', null, 44, 58),
    flag('B', G.B.x, G.B.z, 'West Meadow'),
    flag('C', G.C.x, G.C.z, 'Bridgehead', null, 14, 24),   // a small pad: it mustn't fill the river
    flag('D', G.D.x, G.D.z, 'North Bank'),
    flag('E', G.E.x, G.E.z, 'East Meadow'),
  ],
  town: 'A',
  roadClearance: 0, junctions: { West: { x: -64, z: -26 }, Bridge: { x: 0, z: -28 }, East: { x: 64, z: -26 } }, towers: null,
  river: seededRiver(1337),
  roads: [
    road('H0', 'A', [[-130, -28], [-100, -52]]), road('H1', 'D', [[130, -26], [100, -52]]),
    road('H0', 'B', [[-140, 40], [-124, 78]]), road('H1', 'E', [[140, 40], [124, 78]]),
    // the main road mirrors itself up to the middle bridge, so both teams drive about as far to C
    road('H0', 'West', [[-114, -10], [-82, -22]]), road('H1', 'East', [[114, -10], [82, -22]]),
    road('West', 'A', [[-70, -42]]), road('East', 'D', [[70, -42]]),
    road('West', 'Bridge', [[-40, -27], [-16, -28]]), road('Bridge', 'C', [[-1, -14]]),
    road('B', 'C', [[-60, 60], [-24, 30]]), road('East', 'E', [[72, 20], [84, 62]]),
    road('Bridge', 'East', [[8, -28], [44, -28], [56, -28]]),                                              // middle bridge
    road('A', 'D', [[-66, -96], [-44, -112], [-28, -112], [-16, -112], [26, -112], [38, -112], [58, -100]]),   // north bridge
    road('B', 'E', [[-56, 98], [-30, 88], [-4, 80], [6, 80], [40, 80], [52, 80], [72, 90]]),                 // south bridge
  ],
  buildings: [
    glenHouse('B', -14, -23, 10, 8, 2, 0), glenHouse('B', 17, -14, 8, 8, 1, 1),
    glenHouse('B', -19, 9, 8, 10, 1, 0), glenHouse('B', 9, 11, 10, 6, 1, 2),
    glenHouse('C', -13, -4, 6, 6, 1, 1),
    glenHouse('D', 8, -18, 10, 8, 2, 0), glenHouse('D', -17, -19, 8, 8, 2, 1),
    glenHouse('D', 11, 9, 8, 10, 1, 0), glenHouse('D', -19, 11, 10, 6, 1, 2),
    glenHouse('E', 4, -23, 10, 8, 2, 0), glenHouse('E', -20, -22, 8, 8, 1, 1),
    glenHouse('E', 11, 9, 8, 10, 1, 0), glenHouse('E', -19, 11, 10, 6, 1, 2),
  ],
  cover: null, landmarks: [],
};

export const AUTHORED_LEVELS = [kilnCrossing, eastGlen];

// Saved maps (maps/<slug>.glmap, server/library.js): the key is map:<slug> and the name follows the slug, so anyone
// can label one from its key alone (the round-end card names the next map before anyone has its file).
export const SAVED_VERSION = 1;   // of what a saved map's data holds; raise it with a migration, or old files stop loading
const SAVED_KEY = /^map:[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;
export const isSavedMap = (key) => typeof key === 'string' && SAVED_KEY.test(key);
export const savedMapName = (key) => key.slice(4).split('-').filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');

// Canonical keys keep a terrain seed and an authored level using that seed distinguishable on the wire.
// A level key: a seed (its biome from the seed), "seed@biome" (that seed's land in the named biome, e.g.
// "1337@alpineWinter": for map rotation lists, the commander and testing), an authored level's key or name, or a
// saved map's key.
export function parseLevelKey(value) {
  const text = String(value ?? '').trim().toLowerCase();
  if (/^\d+$/.test(text) && Number(text) <= 0xffffffff) return Number(text);
  if (isSavedMap(text)) return text;
  const at = /^(\d+)@([a-z]+)$/.exec(text);
  if (at && Number(at[1]) <= 0xffffffff) {
    const b = Object.values(BIOMES).find((q) => q.key.toLowerCase() === at[2] && !q.planned);
    return b ? `${Number(at[1])}@${b.key}` : null;
  }
  return AUTHORED_LEVELS.find((level) => text === level.key || text === level.name.toLowerCase())?.key ?? null;
}

export function levelDefinition(value) {
  const key = parseLevelKey(value);
  if (key === null) throw new Error(`Unknown battlefield "${value}"`);
  if (isSavedMap(key)) throw new Error(`${key} is a saved map: it has no definition, only its file`);
  if (typeof key === 'number') return seededLevel(key, key, biomeOf(key));
  if (key.includes('@')) { const [n, b] = key.split('@'); return seededLevel(key, Number(n), b); }
  return AUTHORED_LEVELS.find((level) => level.key === key);
}

export function levelLabel(key) {
  if (isSavedMap(key)) return savedMapName(key).toUpperCase();
  const level = levelDefinition(key);
  if (typeof level.key === 'number') return sheetLabel(level.seed);
  if (level.key.includes('@')) return `${sheetLabel(level.seed)} · ${BIOMES[level.biome].name.toUpperCase()}`;
  return level.name.toUpperCase();
}
