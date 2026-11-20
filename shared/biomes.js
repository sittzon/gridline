// Biomes: what kind of land a battlefield is. One description every system reads - the map generator (terrain,
// water, vegetation, which settlements and landmarks it builds), the renderer (terrain and grass palette), and later
// weather, sound, vehicles and camouflage. A generated level's biome comes from its seed (biomeOf), like its name, so
// server and clients agree without a word on the wire; an authored level names its own (levels.js: biome).
//
// Only the European countryside is built so far. The others are listed with weight 0 (never picked) and come in as
// they're implemented (see the biome plan): alpine summer, alpine winter (deep snow slows vehicles), desert; islands
// with boats later.
import { mulberry32 } from './math.js';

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
    structures: { town: true, farms: false, masts: true, cableCar: true },
    terrain: { alpine: 1, riverWidth: 0.7 },
    trees: { pine: 0.86, pineHigh: 0.14, broadleaf: 0.86 },   // spruce, a few birches
    snow: 1, grass: 0.22,                                   // snow cover; grass: what pokes through (density)
    houses: { roofPitch: 0.55, timber: 0.85 },              // chalets: steep roofs, timbered upper storeys
    palette: {
      grassA: [0.07, 0.08, 0.05], grassB: [0.17, 0.16, 0.1],
      dry: [0.3, 0.26, 0.17],
      dirt: [0.2, 0.17, 0.13], rock: [0.27, 0.28, 0.3], sand: [0.33, 0.32, 0.3],
      standLush: [0.12, 0.12, 0.08], standDry: [0.26, 0.23, 0.15],
      bladeBase: [0.12, 0.1, 0.06], bladeTip: [0.42, 0.37, 0.24],   // dead straw through the snow
    },
  },
  // planned (weight 0 until built)
  alpineSummer: { key: 'alpineSummer', name: 'Alpine summer', weight: 0, planned: true },
  desert: { key: 'desert', name: 'Desert', weight: 0, planned: true },
};

// a generated level's biome: a weighted pick from its seed (only biomes with weight > 0)
export function biomeOf(seed) {
  const list = Object.values(BIOMES).filter((b) => b.weight > 0);
  const total = list.reduce((a, b) => a + b.weight, 0);
  const r = mulberry32(((seed >>> 0) ^ 0x2545f491) >>> 0);
  r();   // the first draw correlates with nearby seeds
  let x = r() * total;
  for (const b of list) { if ((x -= b.weight) < 0) return b.key; }
  return list[list.length - 1].key;
}

// the biome description for a key (falls back to the countryside for anything unknown or not built yet)
export function biome(key) {
  const b = BIOMES[key];
  return b && !b.planned ? b : BIOMES.countryside;
}
