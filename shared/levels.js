import { mapName, sheetLabel } from './names.js';
import { mulberry32 } from '../fieldkit/core/math.js';
import { BIOMES, biomeOf } from './biomes.js';

// Generated levels leave flags and roads null: createMap places the flags on the seed's dry land and links them.
// A level's size: metres a side (a generated level's from its biome, a base map's own; 400 unless it says).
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
// A layout without a shape (a base map, the editor's workshops) is built as every map once was.
const TOWN_RANK = { village: 0, town: 1, large: 2 };
const pick = (r, opts) => { let t = r() * opts.reduce((a, o) => a + o[1], 0); for (const [v, w] of opts) if ((t -= w) < 0) return v; return opts[opts.length - 1][0]; };
function seededShape(seed, biomeKey, s) {
  const r = mulberry32((seed ^ 0x6a09e667) >>> 0), B = BIOMES[biomeKey] ?? {}, alpine = !!B.terrain?.alpine, islands = !!B.terrain?.islands;
  const hq = pick(r, [['opposite', 3], ['staggered', 4], ['sameSide', islands ? 1 : 2.5]]), sgn = r() < 0.5 ? -1 : 1;
  let z0 = 0, z1 = 0;
  if (hq === 'opposite') z0 = z1 = (r() - 0.5) * 40;
  else if (hq === 'staggered') { const d = 45 + r() * 35; z0 = sgn * d; z1 = -sgn * d; }
  else { const z = sgn * (50 + r() * 30); z0 = z + (r() - 0.5) * 20; z1 = z + (r() - 0.5) * 20; }
  // a railway along the front (shared/map.js RAIL): its own draw, so it moves nothing else; countryside and desert
  // (the archipelago's sea and the alps' valley, running from HQ to HQ between mountains, leave no line along the front)
  const rail = !islands && !alpine && mulberry32((seed ^ 0x3c6ef372) >>> 0)() < 0.6;
  return {
    rail, hq, hqs: [{ x: -150 * s, z: Math.round(z0 * s) }, { x: 150 * s, z: Math.round(z1 * s) }],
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
  return { ...seededLayout, key, seed, name: mapName(seed), river, biome: biomeKey, size, hqs: shape.hqs, shape: { hq: shape.hq, river: shape.river, isles: shape.isles, ridge: shape.ridge, desert: shape.desert, towns: shape.towns, ...(shape.rail ? { rail: true } : {}) } };
}

// Base maps (key, name, layout: flags, roads, buildings, landmarks, a respawn rule) went in this list; Kiln
// Crossing and East Glen were removed for maps made in the level editor (maps/, map:<slug>). The code that plays a
// base map stays (createMap takes a layout, the rules, commander and editor list them), for one added again.
// Hillside (alpine summer, 600 m; a curated map's starting point, finished in the level editor): the battle is on a
// hillside and the mountainside above it, infantry country of spurs, gullies and rock, with a wide floor below for the
// vehicles. Both HQs stand on the floor at its ends, with a village between them; the other flags climb the slope,
// two of them up on the mountainside.
// Roads for vehicles run on the floor only; the hillside is reached by footpaths (infantry roads) and the cable cars.
// Its terrain is the generator's pass (shape.ridge 'hillside', map.js hillLift), a side each: foot, the wandering line
// where its slope leaves the floor (z, metres; wave its swing), crest (z: where the hillside meets the mountainside)
// and top (its height over the floor), dir (1: it rises toward the north, -z; -1 toward the south), spur / spurLen
// (the spurs and gullies down it), crag (the rock outcrops' steps), mtnGrade / mtnLen (the mountainside's grade, and
// how far up it is climbable before the peaks), salt (its own noise).
function hillsideLevel() {
  const base = seededLevel('hillside-base', 4407, 'alpineSummer', 600, true);
  return {
    ...base, key: 'hillside-base', name: 'Hillside',
    // a river winding along the floor below the north side's foot (angle pi / 2: it runs east-west; x is its offset in
    // z), wadeable, no fords: between the vehicles' floor and the slope; and a lake at the south side's foot
    river: { ...base.river, none: false, angle: Math.PI / 2, x: 85, wave: 24, ripple: 6, freq: 0.0145, freq2: 0.037, phase: 1.2, phase2: 0.4, width: 1.25, branch: null, fords: [],
      lakes: [{ x: -110, z: 200, r: 22, depth: 6, shape: { sx: 1.7, sz: 0.85, rot: 0.35, lobes: [[2, 0.12, 0.5], [3, 0.1, 1.9], [5, 0.07, 0.3]] } }] },
    hqs: [{ x: -225, z: 170 }, { x: 225, z: 170 }],
    shape: { hq: 'opposite', river: 'flank', isles: null, ridge: 'hillside', desert: null, towns: ['village'] },
    // the pass: the north side a long hillside under a climbable mountainside (the fighting), the south a short slope
    // under a steep mountain wall
    hillside: { sides: [
      { foot: 40, wave: 16, ph: 0.8, crest: -95, top: 30, dir: 1, spur: 6, spurLen: 105, crag: 3.5, mtnGrade: 0.42, mtnLen: 200, salt: 0 },
      { foot: 245, wave: 12, ph: 2.3, crest: 270, top: 10, dir: -1, spur: 5, spurLen: 90, crag: 3, mtnGrade: 0.55, mtnLen: 40, salt: 17 },
    ] },
    flags: [   // foot: a flag for infantry - bot drivers park on the nearest vehicle road and walk up (server/routes.js)
      { name: 'A', title: '', foot: true, x: -135, z: 5, inner: 24, outer: 36, approach: null },
      { name: 'B', title: 'Village', x: 0, z: 175, inner: 30, outer: 42, approach: null, town: true },
      { name: 'C', title: '', foot: true, x: 0, z: -65, inner: 22, outer: 34, approach: null },
      { name: 'D', title: '', foot: true, x: 135, z: 5, inner: 24, outer: 36, approach: null },
      { name: 'E', title: '', foot: true, x: -100, z: -195, inner: 20, outer: 32, approach: null },
      { name: 'F', title: '', foot: true, x: 100, z: -195, inner: 20, outer: 32, approach: null },
    ],
    roads: [   // (vehicles on the floor; footpaths up the slopes, each laid by hand clear of the mast pads and cable lines)
      { from: 'H0', to: 'B', via: null, infantry: false },
      { from: 'B', to: 'H1', via: null, infantry: false },
      { from: 'H0', to: 'A', via: [[-205, 105], [-165, 50]], infantry: true },
      { from: 'H1', to: 'D', via: [[205, 105], [165, 50]], infantry: true },
      { from: 'B', to: 'A', via: [[-55, 125], [-105, 55]], infantry: true },
      { from: 'B', to: 'D', via: [[55, 125], [105, 55]], infantry: true },
      { from: 'A', to: 'C', via: [[-90, -15], [-40, -50]], infantry: true },
      { from: 'D', to: 'C', via: [[90, -15], [40, -50]], infantry: true },
      { from: 'C', to: 'E', via: [[-30, -115], [-60, -185]], infantry: true },
      { from: 'C', to: 'F', via: [[10, -115], [55, -190]], infantry: true },
      { from: 'A', to: 'E', via: [[-190, -90], [-165, -175]], infantry: true },
      { from: 'D', to: 'F', via: [[190, -90], [165, -175]], infantry: true },
      { from: 'E', to: 'F', via: [[0, -240]], infantry: true },
    ],
  };
}

// Coast (countryside, 600 m; a curated map's starting point, finished in the level editor): the land meets the sea in
// cliffs over a strip of wave-cut rock and boulders - the sea to the north and east. A ruined castle stands out on a
// headland cut off from the mainland by a deep chasm, reached over a high bridge from its gatehouse on the mainland;
// a second high bridge crosses the water from the castle to a ruined outlook tower on a sea stack. A village in the
// middle, a harbour in a cove below it (the patrol boats, both sides'), an artillery battery on the south-east
// clifftop (scenery). Its terrain is the generator's coast (shape.coast, shared/gen/coast.js): polys the land's
// outlines (the mainland first, reaching far past the map; top the cliff's height over the sea), cuts the ways down
// through the cliffs to the shore (x, z its foot, dir inland, len, w, top).
// The way cut into the outlook's cliff for its switchback stair (shared/gen/castle.js switchStair builds the stair itself,
// OUTLOOK_STAIR below): `flights` shelves zigzagging up the face, each band `gap` m further in than the last, with a
// level place at each turn. From its foot (x, z, at y0), the first along (ax, az), in toward (nx, nz)
function switchbackCuts({ x, z, ax, az, nx, nz, flights = 3, L = 6, H = 5.16, gap = 2.6, y0 = 1.4, w = 1.6 }) {
  const cuts = [];
  for (let k = 0; k < flights; k++) {
    const bx = x + nx * gap * k, bz = z + nz * gap * k, fwd = k % 2 ? -1 : 1, sx = bx + (fwd < 0 ? ax * L : 0), sz = bz + (fwd < 0 ? az * L : 0);
    const dir = Math.atan2(az * fwd, ax * fwd), yk = y0 + k * H;
    cuts.push({ x: sx, z: sz, dir, len: L, w: w + 0.8, foot: yk - 0.3, top: yk + H - 0.3, side: 2.5, sea: -3, end: 4 });
    const ex = sx + ax * fwd * (L + w / 2 + 0.2), ez = sz + az * fwd * (L + w / 2 + 0.2);
    cuts.push({ x: ex - nx * 0.8, z: ez - nz * 0.8, dir: Math.atan2(nz, nx), len: gap + 0.8, w: w + 1.2, foot: yk + H - 0.05, top: yk + H - 0.05, side: 2.5, sea: -3, end: k + 1 < flights ? 4 : 0.8 });
  }
  return cuts;
}
const OUTLOOK_CUTS = switchbackCuts({ x: 112.5, z: -184.6, ax: -1, az: 0, nx: 0, nz: -1, y0: 2.6 });
// The outlook's stair on that shelf: `flights` flights of `steps` steps climbing `H` m over `L` m each, to and fro along x
// (the first from x toward dir), each `band` m deeper into the cliff (into: along z) than the one below it, whose outer
// wall its own parapet stands on; `land` m of landing at each turn. (x, z) the first flight's foot at the outer face of
// its parapet, y the height it starts from, `sunk` more steps down into the ground there
const OUTLOOK_STAIR = { x: 113.1, z: -183.55, dir: -1, into: -1, y: 2.6, flights: 3, steps: 26, H: 5.16, L: 7, band: 2.6, wall: 0.35, land: 1.9, sunk: 3 };

function coastLevel() {
  const base = seededLevel('coast-base', 5101, 'countryside', 600, true);
  return {
    ...base, key: 'coast-base', name: 'Coast',
    river: { ...base.river, none: true, branch: null, fords: [], lakes: [] },
    hqs: [{ x: -235, z: 25 }, { x: 80, z: 225 }],
    shape: { hq: 'opposite', river: 'none', isles: null, ridge: null, desert: null, towns: ['village'], coast: true },
    terrain: { relief: 0.8, rough: 0.6 },
    coast: {
      top: 16, shore: 9, sea: -9, relief: 0.5, rise: 10, riseOver: 200,
      // the country inland: rolling hills and four peaks - Watch Hill in the middle between the HQ and the village (its
      // top broken into ledges), a ridge's head north-west by flag A, a crag south of F, and a rise behind the village
      // (calm round the village and the inland flags and HQs: their levelled sites meet the hills without a bank)
      hills: { amp: 9, scale: 150, from: 55, to: 130, calm: [[-20, 45, 34, 50], [-150, -125, 24, 30], [-110, 175, 24, 30], [-235, 25, 22, 30], [80, 225, 22, 30]], peaks: [
        { x: -95, z: -35, h: 28, r: 60, crag: 0.6 }, { x: -245, z: -115, h: 20, r: 48, crag: 0.3 },
        { x: -60, z: 250, h: 22, r: 55, crag: 0.5 }, { x: 40, z: 150, h: 13, r: 42 },
      ] },
      polys: [
        { pts: [   // the mainland: the north coast west to east, the chasm's south side, the east coast down past the cove
          [-1400, -215], [-300, -212], [-250, -196], [-215, -172], [-180, -186], [-140, -182], [-112, -160], [-86, -150], [-68, -126], [-50, -104],
          [-20, -94], [15, -90], [44, -84], [62, -66], [72, -38], [80, -10], [90, 14], [84, 34], [74, 52], [82, 72], [100, 82],
          [116, 100], [126, 132], [140, 168], [152, 204], [164, 242], [174, 280], [190, 330], [260, 1400], [-1400, 1400],
        ] },
        { top: 20, pts: [   // the castle's headland, north of the chasm
          [-50, -124], [-16, -114], [18, -110], [50, -106], [64, -122], [68, -148], [60, -172], [36, -186], [4, -188], [-26, -178], [-46, -162], [-58, -142],
        ] },
        { top: 17, pts: [   // the sea stack: the outlook's
          [100, -226], [116, -220], [122, -204], [116, -190], [100, -184], [86, -190], [80, -206], [86, -220],
        ] },
      ],
      cuts: [   // the ways down: a gully to the north shore, the cove's road down to the harbour, a gully on the east coast, the outlook's stair
        { x: -150, z: -186, dir: Math.PI / 2, len: 40, w: 5, top: 17, side: 1.2 },
        { x: 80, z: 52, dir: Math.PI, len: 150, w: 20, top: 24, foot: 0.5, sea: 0.12, side: 0.7 },
        { x: 138, z: 150, dir: Math.PI, len: 40, w: 5, top: 18, side: 1.2 },
        ...OUTLOOK_CUTS,   // (the outlook's switchback stair up from its landing: a shelf cut for each flight and landing)
      ],
    },
    flags: [
      { name: 'A', title: '', x: -150, z: -125, inner: 22, outer: 34, approach: null },
      { name: 'B', title: 'Castle', x: 6, z: -148, inner: 18, outer: 26, approach: null },
      { name: 'C', title: 'Outlook', foot: true, x: 101, z: -205, inner: 10, outer: 15, approach: null },
      { name: 'D', title: 'Village', x: -20, z: 45, inner: 30, outer: 42, approach: null, town: true },
      { name: 'E', title: 'Harbour', x: 58, z: 52, inner: 10, outer: 15, approach: null },
      { name: 'F', title: '', x: -110, z: 175, inner: 22, outer: 34, approach: null },
    ],
    // the ruins (shared/gen/castle.js): the castle round flag B - its landward front across the headland facing the
    // bridge (z of the curtain's outer face, its round end towers' x, a breach), the gatehouse's passage x, the sea
    // curtain's outer face along the cliff's edge from the west tower round to the east one (a leg fallen with the
    // cliff, a breach, the postern onto the footbridge), the keep (a tower house), the hall; the barbican at the
    // bridge's mainland end (a passage 3.4 m wide: no tank through)
    castle: {
      flag: 'B', gate: 5, front: { z: -123, x0: -28, x1: 38, breach: [22, 28] },
      sea: [[-31, -128], [-45, -136], [-48, -149], [-42, -160], [-29, -166], [-10, -172], [6, -176], [24, -182], [42, -182], [51, -173], [57, -160], [59, -146], [58, -132], [42, -127]],
      gone: [7], breach: [{ leg: 2, at: 5.5, w: 7 }], postern: { leg: 9, at: 7.7 },
      keep: { x0: -37, z0: -158, x1: -23, z1: -147 }, hall: { x0: -6, z0: -169, x1: 16, z1: -160, gable: 'w' },
      keepClear: [-56, -192, 68, -112],
      barbican: { x: 5, z: -80, gw: 1.7, axis: 'z', wing: 7 },
    },
    // the outlook on its sea stack (flag C): the old round watch tower, its door toward the footbridge; an observation
    // tower of the last war on the seaward side; the stair up the face (OUTLOOK_STAIR)
    // from the landing, a concrete jetty out into the bay with a hand crane, a hut on the rock shelf
    outlook: {
      flag: 'C', x: 94, z: -211, R: 4.5, door: 1.63, hi: -0.6,
      obs: { x: 112, z: -202 },
      stair: OUTLOOK_STAIR,
      landing: { x: 113.5, z: -179.5, ax: 0.5, az: 0.87, L: 22 }, crane: true, hut: { x: 119, z: -183.5 },
    },
    // the harbour's jetties: from the cove's beach (x, z) out along (ax, az) into water deep enough to moor, a patrol
    // boat each side of the end - [side, team] - Vael's on the north one, Kessar's on the south
    harbour: { jetties: [{ x: 79, z: 45, ax: 1, az: 0, boats: [[-1, 0], [1, 0]] }, { x: 79, z: 60, ax: 1, az: 0, boats: [[-1, 1], [1, 1]] }] },
    // Kessar's coastal battery on the east clifftop (shared/gen/battery.js): three casemated guns, each facing its
    // stretch of sea (yaw: -pi/2 east), the northern one bombed; the fire-control post on the cliff's edge between the
    // southern two, an ammunition bunker and a flak pit behind
    battery: {
      team: 1,
      casemates: [{ x: 97, z: 122, yaw: -Math.PI / 2, bombed: true }, { x: 117, z: 193, yaw: -1.05 }, { x: 135, z: 245, yaw: -1.1 }],
      post: { x: 148, z: 214, yaw: -Math.PI / 2 }, ammo: { x: 106, z: 168, yaw: Math.PI / 2 }, flak: { x: 86, z: 163, yaw: -0.53 },
    },
    bollards: [[52.6, -165.3, 0.815, -0.579], [95.4, -195.7, -0.815, 0.579]],
    // G: before the castle's gatehouse, on the mainland at the chasm's edge
    junctions: { G: { x: 5, z: -72 } },
    // the gaps the roads are carried over (shared/map.js viaducts): the chasm from the gatehouse to the castle, the
    // water from the castle to the outlook's sea stack (a footbridge)
    viaducts: [[5, -85, 5, -116, 'arch'], [55, -167, 93, -194]], stoneBridges: true,
    roads: [
      { from: 'H0', to: 'D', via: null, infantry: false },
      { from: 'D', to: 'H1', via: null, infantry: false },
      { from: 'H0', to: 'A', via: null, infantry: false },
      { from: 'H0', to: 'F', via: null, infantry: false },
      { from: 'F', to: 'H1', via: null, infantry: false },
      { from: 'D', to: 'G', via: null, infantry: false },
      { from: 'A', to: 'G', via: null, infantry: false },
      { from: 'D', to: 'E', via: [[12, 50], [36, 52]], infantry: false },
      { from: 'G', to: 'B', via: [[5, -85], [5, -116], [5, -128]], infantry: false },
      { from: 'B', to: 'C', via: [[38, -158], [55, -167], [93, -194]], infantry: true, bridge: true },
    ],
  };
}

export const BASE_MAPS = [hillsideLevel(), coastLevel()];

// Saved maps (maps/<slug>.glmap, server/library.js): the key is map:<slug> and the name follows the slug, so anyone
// can label one from its key alone (the round-end card names the next map before anyone has its file).
export const SAVED_VERSION = 1;   // of what a saved map's data holds; raise it with a migration, or old files stop loading
// A saved map's own rules besides its respawn times (saved.tickets, saved.bots; absent: the server's own): each team's
// starting tickets, and how many bots it gets where the server fills with bots (BOT_FILL; BOTS=0 still means none)
export const LEVEL_RULES = { tickets: [50, 1000], bots: [0, 64] };
// and its own strike settings (saved.strike, each optional, whole numbers; absent: STRIKE's): the attackers' bombers in
// reserve, how many may be up at once, the seconds between take-offs and the round's clock in seconds (Game.strikeRule)
export const STRIKE_RULES = { reserve: [1, 40], inAir: [1, 6], sortie: [0, 120], secs: [180, 3600] };
// (a player's own map on a server, server/own-maps.js, is a saved map with its owner's mark behind the name: map:my-island~k3v9q0x7ab)
const SAVED_KEY = /^map:[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?(?:~[a-z0-9]{10})?$/;
export const isSavedMap = (key) => typeof key === 'string' && SAVED_KEY.test(key);
export const isOwnMap = (key) => isSavedMap(key) && key.includes('~');
export const savedMapName = (key) => key.slice(4).split('~')[0].split('-').filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');

// Canonical keys keep a terrain seed and a base map using that seed distinguishable on the wire.
// A level key: a seed (its biome from the seed), "seed@biome" (that seed's land in the named biome, e.g.
// "1337@alpineWinter": for map rotation lists, the commander and testing), a base map's key or name, or a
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
  return BASE_MAPS.find((level) => text === level.key || text === level.name.toLowerCase())?.key ?? null;
}

export function levelDefinition(value) {
  const key = parseLevelKey(value);
  if (key === null) throw new Error(`Unknown battlefield "${value}"`);
  if (isSavedMap(key)) throw new Error(`${key} is a saved map: it has no definition, only its file`);
  if (typeof key === 'number') return seededLevel(key, key, biomeOf(key));
  if (key.includes('@')) { const [n, b] = key.split('@'); return seededLevel(key, Number(n), b); }
  return BASE_MAPS.find((level) => level.key === key);
}

export function levelLabel(key) {
  if (isSavedMap(key)) return savedMapName(key).toUpperCase();
  const level = levelDefinition(key);
  if (typeof level.key === 'number') return sheetLabel(level.seed);
  if (level.key.includes('@')) return `${sheetLabel(level.seed)} · ${BIOMES[level.biome].name.toUpperCase()}`;
  return level.name.toUpperCase();
}
