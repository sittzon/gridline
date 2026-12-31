// Outcrops: bare rock standing out of a hillside, big enough to fight round (a trial: Opus Crossing alone). Each is a ridge of
// bedded blocks along the slope, steep on its downhill side and going back into the hill in ledges, with a few blocks fallen
// off its face. They're part of the fight: liveMap (map.js) adds the blocks as colliders on the server and every client alike,
// and the rock that's drawn is worked out from the same blocks (public/js/crags.js), so what's seen is what stops a shot.
//
// Where they stand is a list by level key, found once by tools/outcrops.js and looked at by eye; how each is built comes from
// its size and seed here. Whole numbers, + - * / and comparisons only, and turns whose cosine and sine are fractions: every
// engine gets the same to the bit. This file imports nothing (the map's worker takes it: fieldkit/server/static.js).

// the first quarter's turns, [a, b, c]: cosine a / c, sine b / c (0 to 82 degrees); turn t: TURNS[t % 15] and t / 15 quarters on
const TURNS = [[1, 0, 1], [112, 15, 113], [40, 9, 41], [24, 7, 25], [12, 5, 13], [15, 8, 17], [4, 3, 5], [21, 20, 29], [20, 21, 29], [3, 4, 5], [8, 15, 17], [5, 12, 13], [7, 24, 25], [9, 40, 41], [15, 112, 113]];
export const TURN_COUNT = TURNS.length * 4;
export function turnOf(t) {   // -> [cos, sin] as a frame has them (shared/frames.js: world = o + (c x - s z, s x + c z))
  t = ((t % TURN_COUNT) + TURN_COUNT) % TURN_COUNT;
  const [a, b, h] = TURNS[t % 15], c = a / h, s = b / h, q = (t - t % 15) / 15;
  return q === 0 ? [c, s] : q === 1 ? [-s, c] : q === 2 ? [-c, -s] : [s, -c];
}

// a size: long along the ridge, deep across it, high over the ground at its middle; loose: blocks fallen off its face
export const SIZES = {
  tor: { long: 11, deep: 6.2, high: 4.1, loose: 4 },     // a crag: a house's height from below
  ledge: { long: 13, deep: 4.6, high: 2.2, loose: 3 },   // a long low wall of rock
  knoll: { long: 6.6, deep: 5, high: 2.8, loose: 2 },
};
const DOWN = 2.6;   // m the blocks go into the ground (a shell's crater at the foot doesn't come out under one)
const LEAST = 0.3;  // m over the ground: a block lower than this is left out

// x, z: the ridge's middle; turn: which way it runs, its face on the side of +v (turnOf); seed: its own shape
export const OUTCROPS = {
  'map:opus-crossing': [   // (seven a side: tools/outcrops.js)
    { x: -157, z: 75, turn: 13, size: 'tor', seed: 1 }, { x: -107, z: -29, turn: 9, size: 'ledge', seed: 2 }, { x: -89, z: -118, turn: 35, size: 'tor', seed: 3 },
    { x: -57, z: 119, turn: 28, size: 'knoll', seed: 4 }, { x: -111, z: 61, turn: 56, size: 'knoll', seed: 5 }, { x: -4, z: 43, turn: 38, size: 'ledge', seed: 6 },
    { x: -5, z: -50, turn: 40, size: 'tor', seed: 7 }, { x: 147, z: 61, turn: 13, size: 'tor', seed: 8 }, { x: 133, z: -83, turn: 32, size: 'ledge', seed: 9 },
    { x: 49, z: -87, turn: 21, size: 'knoll', seed: 10 }, { x: 54, z: -135, turn: 42, size: 'tor', seed: 11 }, { x: 84, z: 2, turn: 7, size: 'ledge', seed: 12 },
    { x: 47, z: 54, turn: 11, size: 'knoll', seed: 13 }, { x: 89, z: 127, turn: 1, size: 'knoll', seed: 14 },
  ],
};

const draws = (seed) => { let a = seed | 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };

// one outcrop's blocks in its own frame: [{ u, v (its middle: along, and out toward the face), hu, hv (half sizes), h (its top: over the
// ground at the outcrop's middle, or its own for a loose one), low (its foot, the same way; null: down into the ground), t (its own turn), loose }]
export function layBlocks(o) {
  const S = SIZES[o.size], R = draws(o.seed * 7919 + 17), out = [], L = S.long, W = S.deep;
  const small = () => { const r = R(); return r < 0.3 ? 0 : r < 0.5 ? 1 : r < 0.7 ? -1 : r < 0.85 ? 2 : -2; };
  // the ridge: columns side by side, highest about the middle, each its own height, face and turn; now and then one is broken down low
  const n = Math.max(3, Math.floor(L / 2.5 + 0.5)), gap = n > 3 && R() < 0.75 ? 1 + Math.floor(R() * (n - 2)) : -1, peak = 0.3 + 0.4 * R();
  let u = -L / 2;
  for (let k = 0; k < n; k++) {
    const w = (L / n) * (0.82 + 0.36 * R()), m = u + w / 2, at = (m + L / 2) / L, off = at < peak ? (peak - at) / peak : (at - peak) / (1 - peak);
    const tall = S.high * (1 - 0.55 * off * off) * (0.86 + 0.24 * R()) * (k === gap ? 0.45 : 1), t = small();
    const face = W / 2 - 0.9 * off * off - 0.7 * R(), deep = W * (0.36 + 0.14 * R());
    // the column itself: beds one on another, each standing a little in or out of the one below and turned its own way, drawing back toward the top
    const beds = Math.max(1, Math.floor(tall / 1.15 + 0.5)); let low = null;
    for (let j = 0; j < beds; j++) {
      const top = j === beds - 1 ? tall : tall * ((j + 1) / beds) * (0.9 + 0.2 * R()), out1 = face - 0.16 * j + 0.42 * (R() - 0.5), in1 = face - deep + 0.3 * R() * j;
      out.push({ u: m + 0.34 * (R() - 0.5), v: (out1 + in1) / 2, hu: w / 2 + 0.2 - 0.07 * j + 0.2 * (R() - 0.5), hv: (out1 - in1) / 2, h: top, low, t: j ? t + (R() < 0.35 ? 1 : R() < 0.35 ? -1 : 0) : t });
      low = top - 0.35;
    }
    // back into the hill in ledges, each lower than the one before
    let back = face - deep, h = tall;
    for (let j = 0; j < 2; j++) {
      const d = W * (0.16 + 0.12 * R()); h *= 0.5 + 0.16 * R();
      out.push({ u: m + 0.3 * (R() - 0.5), v: back - d / 2 + 0.2, hu: w / 2 + 0.1, hv: d / 2 + 0.2, h, t: small() });
      back -= d;
    }
    // a bed standing out at the foot of the face
    if (R() < 0.5 && k !== gap) { const d = 0.6 + 0.6 * R(); out.push({ u: m + 0.5 * (R() - 0.5), v: face + d / 2 - 0.25, hu: w * (0.3 + 0.16 * R()), hv: d / 2 + 0.25, h: tall * (0.16 + 0.22 * R()), t: small() }); }
    u += w;
  }
  for (let k = 0; k < S.loose; k++) {
    const a = 0.45 + 0.5 * R(), b = 0.4 + 0.4 * R();
    out.push({ u: (R() - 0.5) * L * 0.95, v: W / 2 + 1.5 + 2.6 * R(), hu: a, hv: b, h: 0.55 + 0.75 * R(), t: Math.floor(R() * TURN_COUNT), loose: true });
  }
  return out;
}

// an outcrop's blocks on this ground, in the world: [{ x, z, c, s, hx, hz, y0, y1, loose }] (its box, turned: a frame's c and s)
export function blocksOn(o, heightAt) {
  const [C, S] = turnOf(o.turn), base = heightAt(o.x, o.z), out = [];
  for (const b of layBlocks(o)) {
    const [c, s] = turnOf(b.t), x = o.x + C * b.u - S * b.v, z = o.z + S * b.u + C * b.v, g = heightAt(x, z), y1 = (b.loose ? g : base) + b.h;
    if (y1 < g + LEAST) continue;
    out.push({ x, z, c: C * c - S * s, s: S * c + C * s, hx: b.hu, hz: b.hv, y0: b.low == null || base + b.low < g ? g - DOWN : base + b.low, y1, loose: !!b.loose });
  }
  return out;
}

// the level's outcrops, laid on its ground: [{ x, z, y, r (how far its blocks reach from the middle), ridge (without the loose ones), size, seed, blocks }], none for most levels
export function outcropsOn(level, heightAt) {
  return (OUTCROPS[level] || []).map((o) => {
    const blocks = blocksOn(o, heightAt); let r = 0, ridge = 0;
    for (const b of blocks) { const dx = b.x - o.x, dz = b.z - o.z, d = Math.sqrt(dx * dx + dz * dz) + Math.sqrt(b.hx * b.hx + b.hz * b.hz); if (d > r) r = d; if (!b.loose && d > ridge) ridge = d; }
    return { ...o, y: heightAt(o.x, o.z), r, ridge, blocks };
  });
}
