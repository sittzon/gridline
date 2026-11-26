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

// The main river in its own frame: `angle` turns it from running north-south (0, as every river once did: across the
// line between the HQs) toward east-west (pi / 2: along the HQs' flank). a is the distance across the river's frame,
// b along it; the channel's middle lies at a = x + the bends (river.x the offset). The generator and the seeded
// layout both read the water through this, so a level's HQs are kept dry by the same geometry that carves it.
export function riverFrame(river) {
  const th = river.angle ?? 0, c = Math.cos(th), s = Math.sin(th);
  const f1 = river.freq ?? 0.018, f2 = river.freq2 ?? 0.047, p1 = river.phase ?? 0, p2 = river.phase2 ?? 1.3;
  const across = (x, z) => (th ? x * c + z * s : x), along = (x, z) => (th ? -x * s + z * c : z);
  const mid = (b) => river.x + river.wave * Math.sin(b * f1 + p1) + river.ripple * Math.sin(b * f2 + p2);
  return {
    across, along, mid,
    at: (b, off = 0) => { const a = mid(b) + off; return th ? [a * c - b * s, a * s + b * c] : [a, b]; },   // the point at b along it, off across
    off: (x, z) => across(x, z) - mid(along(x, z)),   // signed metres across from the channel's middle
    dir: [c, s],                                         // the across direction in the world (x, z)
  };
}

// A generated level's water comes from its seed: where the main river runs and how it bends, how wide it is, and
// how wet the land around it is (a "wet" seed gets a broader river, more ponds and often a tributary to one edge).
// (s: the level's size over 400 - every distance scaled up, the bends' frequencies down, so a big map's water is the
// same shape, larger)
function seededRiver(seed, s = 1, hqs = seededLayout.hqs) {
  const r = mulberry32((seed ^ 0x3c6ef372) >>> 0);
  r();
  const wet = r(), side = r() < 0.5 ? -1 : 1;
  const lakes = [];
  for (let n = Math.floor(wet * 3.4), tries = 0; lakes.length < n && tries < 40; tries++) {
    const x = (r() * 2 - 1) * 140, z = (r() * 2 - 1) * 140, radius = 16 + r() * 22;
    if (hqs.some((q) => Math.abs(x - q.x) < 55 && Math.abs(z - q.z) < 50 + radius)) continue;   // keep the HQs dry (hqs: at the standard size)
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
// A generated level's shape, from its seed (own stream): where the HQs stand, which way the river runs, and the
// biome's own layout. Every map once had its HQs face to face across the middle, the river north-south between
// them, one big island in the sea, a split alpine valley and sheer buttes; now each seed draws one of several:
//   hqs    'opposite' (face to face, a little off the middle line), 'staggered' (one north of it, one south) or
//          'sameSide' (both toward one edge: the battle bends round between them). The HQs keep their x sides.
//   river  'crossing' (across the line between the HQs, as before), 'diagonal', 'flank' (along the HQs' line, to
//          one side or between staggered HQs, which then stand further apart), 'meander' (wide slow bends),
//          'offcenter' (across, but near one team's end) or 'none' (lakes and ponds only); the alpine gorge stays
//          near a crossing (its bridges span it in x). Never within reach of an HQ.
//   isles  (archipelago) 'main' (a big island in the middle, as before), 'twin' (two long islands north and
//          south of a central strait), 'ring' (islands round a lagoon) or 'chain' (a string of islands HQ to HQ).
//   ridge  (alpine) 'split' (the central range, as before), 'short' (a shorter one) or 'open' (one wide valley).
//   towns  the settlements, none to three: each a 'village' (a small site, no square, a dozen houses), a 'town' (as
//          before) or a 'large' town (a bigger site, more lanes and houses); the houses along a bending street turn
//          to face it.
//   desert 'buttes' (as before, now each with a spur ramp to its top), 'mesa' (a broad table land in the
//          middle reached by spur ramps, a butte or two) or 'canyon' (the wadi cut deep between cliffs, crossed
//          where its banks come down).
// A layout without a shape (an authored level, the editor's workshops) is built as every map once was.
const TOWN_RANK = { village: 0, town: 1, large: 2 };
const pick = (r, opts) => { let t = r() * opts.reduce((a, o) => a + o[1], 0); for (const [v, w] of opts) if ((t -= w) < 0) return v; return opts[opts.length - 1][0]; };
function seededShape(seed, biomeKey, s) {
  const r = mulberry32((seed ^ 0x6a09e667) >>> 0), B = BIOMES[biomeKey] ?? {}, alpine = !!B.terrain?.alpine, islands = !!B.terrain?.islands;
  const hq = pick(r, [['opposite', 3], ['staggered', 4], ['sameSide', islands ? 1 : 2.5]]), sgn = r() < 0.5 ? -1 : 1;
  let z0 = 0, z1 = 0;
  if (hq === 'opposite') z0 = z1 = (r() - 0.5) * 40;
  else if (hq === 'staggered') { const d = 45 + r() * 35; z0 = sgn * d; z1 = -sgn * d; }
  else { const z = sgn * (50 + r() * 30); z0 = z + (r() - 0.5) * 20; z1 = z + (r() - 0.5) * 20; }
  return {
    hq, hqs: [{ x: -150 * s, z: Math.round(z0 * s) }, { x: 150 * s, z: Math.round(z1 * s) }],
    river: islands ? null : alpine ? pick(r, [['crossing', 3], ['diagonal', 3], ['offcenter', 3], ['none', 1.5]])
      : B.terrain?.desert ? pick(r, [['crossing', 2], ['diagonal', 3], ['flank', 2.5], ['meander', 2]])
      : pick(r, [['crossing', 2], ['diagonal', 3], ['flank', 2.5], ['meander', 2], ['offcenter', 1.5], ['none', 1]]),
    isles: islands ? pick(r, [['main', 2], ['twin', 2.5], ['ring', 2], ['chain', 2.5]]) : null,
    ridge: alpine ? pick(r, [['split', 4], ['short', 2.5], ['open', 3.5]]) : null,
    desert: B.terrain?.desert ? pick(r, [['buttes', 4], ['mesa', 3], ['canyon', 3]]) : null,
    r: r(),   // (a draw for the river's turn, so the river can be drawn again without moving the rest)
    // the settlements: none, one, two or three, each a village, a town or a large town (biggest first)
    towns: B.structures?.town ? Array.from({ length: pick(r, [[0, 1], [1, 4], [2, 3.5], [3, 1.5]]) }, () => pick(r, [['village', 3], ['town', 4], ['large', 2.5]]))
      .sort((a, b) => TOWN_RANK[b] - TOWN_RANK[a]) : null,
  };
}
// the river turned to the shape's kind: its angle and offset, drawn again (up to 40 times) until it keeps clear of
// both HQs; failing that, the old north-south river, which always does
function shapeRiver(river, shape, s) {
  if (!shape.river) return river;
  if (shape.river === 'none') return { ...river, none: true, branch: null, fords: [] };
  const r = mulberry32(Math.floor(shape.r * 4294967296) >>> 0), side = r() < 0.5 ? -1 : 1;
  for (let k = 0; k < 40; k++) {
    const out = { ...river };
    if (shape.river === 'crossing') out.angle = (r() - 0.5) * 0.5;
    else if (shape.river === 'diagonal') out.angle = side * (shape.ridge ? 0.22 + r() * 0.16 : 0.45 + r() * 0.35);
    else if (shape.river === 'meander') { out.angle = (r() - 0.5) * 0.4; out.wave = (36 + r() * 22) * s; out.freq = (0.006 + r() * 0.004) / s; }
    else if (shape.river === 'offcenter') { out.angle = (r() - 0.5) * 0.3; out.x = side * (60 + r() * 22) * s; out.wave = Math.min(out.wave, 14 * s); }
    else {   // flank: along the line between the HQs, off to one side (or between them, where they're staggered)
      out.angle = Math.PI / 2 + (r() - 0.5) * 0.3;
      const mz = (shape.hqs[0].z + shape.hqs[1].z) / 2;
      out.x = shape.hq === 'staggered' ? mz + (r() - 0.5) * 20 * s : mz - Math.sign(mz || side) * (95 + r() * 45) * s;
      out.wave = Math.min(out.wave, 16 * s);
    }
    if (shape.river !== 'flank' && shape.river !== 'offcenter') out.x = river.x * (shape.river === 'crossing' ? 1 : 0.6);
    const F = riverFrame(out), reach = (out.width ?? 1) * 22 + 46 * s;
    if (shape.hqs.every((q) => Math.abs(F.off(q.x, q.z)) > reach)) return out;
  }
  return river;
}
// a generated level of the given seed and biome, at the biome's size (HQs and water scaled to it)
// size: the biome's own unless the level editor asks for another (tools/editor/document.js)
// Seeds kept as they were generated before shapes: 1337 (the tests' land, and Opus Crossing's)
export const CLASSIC_SEEDS = new Set([1337]);
// (classic: the seed's land as it was generated before shapes - tests of a known map's details ask for it)
export function seededLevel(key, seed, biomeKey, size = BIOMES[biomeKey]?.size ?? 400, classic = CLASSIC_SEEDS.has(seed)) {
  const s = size / 400;
  if (classic) return { ...seededLayout, key, seed, name: mapName(seed), river: seededRiver(seed, s), biome: biomeKey, size, hqs: seededLayout.hqs.map((h) => ({ x: h.x * s, z: h.z * s })) };
  const shape = seededShape(seed, biomeKey, s);
  if (shape.river === 'flank' && shape.hq === 'staggered') for (const q of shape.hqs) q.z = Math.sign(q.z) * Math.max(Math.abs(q.z), 88 * s);   // (room for the river between them)
  const river = shapeRiver(seededRiver(seed, s, shape.hqs.map((h) => ({ x: h.x / s, z: h.z / s }))), shape, s);
  return { ...seededLayout, key, seed, name: mapName(seed), river, biome: biomeKey, size, hqs: shape.hqs, shape: { hq: shape.hq, river: shape.river, isles: shape.isles, ridge: shape.ridge, desert: shape.desert, towns: shape.towns } };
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
