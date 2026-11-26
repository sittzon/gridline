import { mapName, sheetLabel } from './names.js';
import { mulberry32 } from '../fieldkit/core/math.js';
import { BIOMES, biomeOf } from './biomes.js';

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

// Hand-crafted levels (key, name, layout: flags, roads, buildings, landmarks, a respawn rule) went in this list; Kiln
// Crossing and East Glen were removed for maps made in the level editor (maps/, map:<slug>). The code that plays an
// authored level stays (createMap takes a layout, the rules, commander and editor list them), for one added again.
export const AUTHORED_LEVELS = [];

// Saved maps (maps/<slug>.glmap, server/library.js): the key is map:<slug> and the name follows the slug, so anyone
// can label one from its key alone (the round-end card names the next map before anyone has its file).
export const SAVED_VERSION = 1;   // of what a saved map's data holds; raise it with a migration, or old files stop loading
// A saved map's own rules besides its respawn times (saved.tickets, saved.bots; absent: the server's own): each team's
// starting tickets, and how many bots it gets where the server fills with bots (BOT_FILL; BOTS=0 still means none)
export const LEVEL_RULES = { tickets: [50, 1000], bots: [0, 64] };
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
