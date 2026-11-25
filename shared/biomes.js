// Biomes: what kind of land a battlefield is. One description every system reads - the map generator (terrain,
// water, vegetation, which settlements and landmarks it builds), the renderer (terrain and grass palette), and later
// weather, sound, vehicles and camouflage. A generated level's biome comes from its seed (biomeOf), like its name, so
// server and clients agree without a word on the wire; an authored level names its own (levels.js: biome).
//
// Built: the European countryside, alpine winter, the desert, the archipelago (islands) and alpine summer. The others are listed with weight 0 (never picked)
// and come in as they're implemented (see the biome plan).
import { mulberry32 } from '../fieldkit/core/math.js';

export const BIOMES = {
  countryside: {
    key: 'countryside', name: 'European countryside', weight: 1,
    // what the generator builds (shared/map.js; the settlements in shared/gen/countryside.js)
    structures: { town: true, farms: true, masts: true },
    // tree kinds: 0 pine, 1 broadleaf, 2 birch. A tree is a pine below `pine` (+ `pineHigh` on high ground), else a
    // broadleaf below `broadleaf`, else a birch (one roll, as the generator always did)
    trees: { pine: 0.35, pineHigh: 0.45, broadleaf: 0.82 },
    terrain: {}, snow: 0, grass: 1, houses: {},
    // terrain and grass colours (renderer: uPal / uBlade); linear RGB
    palette: {
      grassA: [0.08, 0.13, 0.045], grassB: [0.21, 0.23, 0.09],     // meadow, dark to light
      dry: [0.33, 0.29, 0.16],                                      // dry, trampled grass
      dirt: [0.31, 0.24, 0.16], rock: [0.3, 0.29, 0.27], sand: [0.42, 0.38, 0.3],
      standLush: [0.085, 0.1, 0.04], standDry: [0.2, 0.18, 0.085],  // a dense stand of grass seen from above
      bladeBase: [0.05, 0.07, 0.03], bladeTip: [0.17, 0.19, 0.08],  // grass blades, root to tip
    },
  },
  // A snowbound valley between mountain walls: ridged peaks with cliff bands, the battle along the valley floor (the
  // flags and the village keep to it), spruce forest, an alpine village under snow, a cable car up to a summit
  // station. Deep snow off the ploughed roads slows vehicles (snow: how deep, 0-1); snowfall instead of rain.
  alpineWinter: {
    key: 'alpineWinter', name: 'Alpine winter', weight: 1,
    size: 600,                                              // metres a side: room for the mountain ranges inside the battlefield (the others: 400)
    structures: { town: true, farms: false, masts: true, cableCar: true },
    terrain: { alpine: 1, riverWidth: 0.7 },
    trees: { pine: 0.86, pineHigh: 0.14, broadleaf: 0.86 },   // spruce, a few birches
    snow: 1, grass: 0.1,                                    // snow cover; grass: the share of clumps poking through
    grassH: 0.55,                                           // short: the straw barely clears the snow
    houses: { roofPitch: 0.55, timber: 0.85 },              // chalets: steep roofs, timbered upper storeys
    palette: {
      grassA: [0.07, 0.08, 0.05], grassB: [0.17, 0.16, 0.1],
      dry: [0.3, 0.26, 0.17],
      dirt: [0.2, 0.17, 0.13], rock: [0.27, 0.28, 0.3], sand: [0.33, 0.32, 0.3],
      standLush: [0.12, 0.12, 0.08], standDry: [0.26, 0.23, 0.15],
      bladeBase: [0.12, 0.1, 0.06], bladeTip: [0.42, 0.37, 0.24],   // dead straw through the snow
    },
  },
  // Sand sea and rock: dune fields, flat-topped buttes with cliff walls, a dry wadi where the river would run (one
  // oasis pond in it, ringed with palms), a flat-roofed mud-brick town, an oil field of derricks along a pipeline.
  // Palms by water and in town, thorn scrub elsewhere, sparse dry grass; sandstorms instead of rain.
  desert: {
    key: 'desert', name: 'Desert', weight: 1,
    structures: { town: true, farms: false, masts: true, oilField: true, fort: true },   // fort: the ruined fortress and the radar station
    terrain: { desert: 1, dry: 1 },
    trees: { pine: 0, pineHigh: 0, broadleaf: 1, palm: 1 },   // palms by the water and in town; acacia scrub (broadleaf) elsewhere
    snow: 0, grass: 0.12, sand: 1,
    houses: { flat: 1, chimney: 0, timber: 0, tints: [[0.74, 0.6, 0.44], [0.8, 0.68, 0.52], [0.68, 0.54, 0.4], [0.84, 0.76, 0.62], [0.72, 0.62, 0.5]] },   // mud brick and lime plaster
    palette: {
      grassA: [0.2, 0.17, 0.08], grassB: [0.34, 0.28, 0.14],
      dry: [0.44, 0.35, 0.2],
      dirt: [0.4, 0.29, 0.17], rock: [0.42, 0.27, 0.17], sand: [0.6, 0.47, 0.3],
      standLush: [0.24, 0.21, 0.1], standDry: [0.38, 0.31, 0.17],
      bladeBase: [0.22, 0.17, 0.08], bladeTip: [0.5, 0.42, 0.25],   // dry desert grass
    },
  },
  // planned (weight 0 until built)
  reserved: { key: 'reserved', name: '(reserved)', weight: 0, planned: true },   // (holds the seed draw of a biome once planned here: removing it would move seeds between the built ones)
  // An archipelago in open sea: each HQ on a home island, a big main island with the town, smaller islets with the
  // other flags, sandy beaches and shallow sandbars between some of them (wadeable), long road bridges across the
  // straits. Deep water is swum; vehicles that drive into it flood. Broadleaf woods inland, pines on the heights,
  // palms along the beaches. Each team keeps two patrol boats at a jetty on its home island (VT.BOAT).
  islands: {
    key: 'islands', name: 'Archipelago', weight: 1,
    size: 600,                                               // room for the sea between the islands
    structures: { town: true, farms: false, masts: true },
    terrain: { islands: 1 },
    trees: { pine: 0.18, pineHigh: 0.5, broadleaf: 0.92, coast: 1 },   // coast: palms along the beaches
    snow: 0, grass: 0.85,
    houses: { timber: 0, tints: [[0.9, 0.87, 0.8], [0.86, 0.8, 0.7], [0.78, 0.84, 0.86], [0.92, 0.84, 0.74], [0.84, 0.86, 0.8]] },   // lime-washed fishing village
    palette: {
      grassA: [0.07, 0.13, 0.04], grassB: [0.2, 0.25, 0.08],
      dry: [0.36, 0.32, 0.17],
      dirt: [0.33, 0.26, 0.17], rock: [0.33, 0.31, 0.28], sand: [0.62, 0.55, 0.42],   // pale beach sand
      standLush: [0.08, 0.11, 0.04], standDry: [0.22, 0.2, 0.09],
      bladeBase: [0.05, 0.08, 0.03], bladeTip: [0.19, 0.22, 0.08],
    },
  },
  // The alpine valley in summer: the same land as the winter (a valley between mountains with a range down the
  // middle, two passes, the gorge, cable cars up to each team's mast), but green - flowering hay meadows on the
  // valley floor, spruce and larch forest up the slopes, bare grey rock and scree above, old snowfields left on the
  // highest peaks (snowLine), clear turquoise lakes and a glacier-fed river, timbered chalets and hay farms.
  alpineSummer: {
    key: 'alpineSummer', name: 'Alpine summer', weight: 1,
    size: 600,
    structures: { town: true, farms: true, masts: true, cableCar: true },
    terrain: { alpine: 1, riverWidth: 0.7 },   // (the winter's land: the same valley, ranges and gorge)
    trees: { pine: 0.72, pineHigh: 0.24, broadleaf: 0.86 },   // spruce and larch, a few birches
    snow: 0, snowLine: 62, grass: 1, grassH: 1.05, water: 0.55,   // snowLine: m above which the peaks keep snow; water: clear mountain water (0 murky .. 1 sea)
    houses: { roofPitch: 0.5, timber: 0.85 },                // chalets
    palette: {
      grassA: [0.06, 0.13, 0.035], grassB: [0.2, 0.27, 0.07],   // lush alpine meadow
      dry: [0.34, 0.31, 0.15],
      dirt: [0.27, 0.22, 0.15], rock: [0.32, 0.32, 0.31], sand: [0.4, 0.38, 0.33],
      standLush: [0.07, 0.12, 0.035], standDry: [0.21, 0.21, 0.08],
      bladeBase: [0.04, 0.08, 0.025], bladeTip: [0.18, 0.25, 0.07],
    },
  },
};

// a generated level's biome: a weighted pick from its seed (only biomes with weight > 0). Picked biome by biome in
// the table's order, each with its own draw (reservoir style: biome i takes the seed with chance weight / weight so
// far), so a biome added at the end only takes seeds over and never moves one between the biomes already there - and
// every biome keeps its draw whether or not it's built yet. New biomes go at the end of BIOMES.
export function biomeOf(seed) {
  const r = mulberry32(((seed >>> 0) ^ 0x2545f491) >>> 0);
  r();   // the first draw correlates with nearby seeds
  let pick = null, total = 0;
  Object.values(BIOMES).forEach((b, i) => {
    const d = i === 1 ? 1 - r() : i > 1 ? r() : 0;   // (the second biome's draw kept as it was when there were two)
    if (!(b.weight > 0) || b.planned) return;
    total += b.weight;
    if (!pick || d < b.weight / total) pick = b.key;
  });
  return pick;
}

// the biome description for a key (falls back to the countryside for anything unknown or not built yet)
export function biome(key) {
  const b = BIOMES[key];
  return b && !b.planned ? b : BIOMES.countryside;
}

// What the weather is called on a biome: rain falls as snow in the winter (a blizzard at storm strength) and is
// blown sand in the desert (a sandstorm). rain / cloud: the environment's 0..1 values. Upper case for the HUD.
export function skyWord(rain, cloud, key) {
  const b = biome(key);
  if (b.sand) return rain > 0.75 ? 'SANDSTORM' : rain > 0.3 ? 'BLOWING SAND' : rain > 0.05 ? 'DUST' : cloud > 0.7 ? 'OVERCAST' : cloud > 0.4 ? 'CLOUDY' : 'CLEAR';
  if (b.snow) return rain > 0.75 ? 'BLIZZARD' : rain > 0.3 ? 'SNOW' : rain > 0.05 ? 'LIGHT SNOW' : cloud > 0.7 ? 'OVERCAST' : cloud > 0.4 ? 'CLOUDY' : 'CLEAR';
  return rain > 0.75 ? 'STORM' : rain > 0.3 ? 'RAIN' : rain > 0.05 ? 'DRIZZLE' : cloud > 0.7 ? 'OVERCAST' : cloud > 0.4 ? 'CLOUDY' : 'CLEAR';
}
// a weather preset's name on a biome (the admin and commander's clear / overcast / rain / storm)
export function presetWord(mode, key) {
  const b = biome(key), m = { rain: b.sand ? 'blowing sand' : b.snow ? 'snow' : 'rain', storm: b.sand ? 'sandstorm' : b.snow ? 'blizzard' : 'storm' };
  return m[mode] || mode;
}
