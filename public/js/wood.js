// The woods in detail, on every map but the desert's. Where they lie, what each tree is drawn as, and what lies about on their floor,
// worked out here from the map alone and apart from the GPU so it can be tested; woodfield.js draws it.
//
// It's drawing alone: the trees are the map's own, where they stood, with the trunks shots and soldiers meet; nothing is added
// that anything could collide with, and nothing goes on the wire. So what lies on the floor stays low (LOW), or it would hide a
// soldier lying down from one player and not stop another's shot, and what's thinned on a light preset is only what lies flat.
import { stream } from '/shared/scenery.js';
import { clamp, smoothstep } from '/fieldkit/core/math.js';

export const LOW = 0.35;   // m over the ground: the most anything solid lying about may stand

// How much of a wood a place is in, from how thickly the trees stand round it: each counts out to `reach` m, `from` of them together is a wood's
// edge, `full` the thick of it; kept every `cell` m. From the map's trees with + - * alone: every client must find the same (the undergrowth hides soldiers)
export const WOOD = { reach: 14, cell: 4, from: 1.7, full: 3.4, tile: 16 };
// The mist, a round bank of it in each thick part of a wood: how wide, how many a map, how far apart (in radii), k how thick, high how high over the ground, cap the most it may hide
const MIST = { r: 46, most: 14, apart: 1.5, least: 0.45, k: 0.016, high: 5, cap: 0.3 };
// (no desert woods: palms and acacias alone in the open; in the winter no ferns or brambles, they lie under the snow)
export const wooded = (map) => map.biome !== 'desert', green = (map) => map.biome !== 'alpineWinter';

export function woodField(map) {
  const C = WOOD.cell, n = Math.ceil(map.size / C) + 1, half = map.size / 2, D = new Float32Array(n * n), R = WOOD.reach;
  for (const t of map.trees) {
    if (!LOOKS[t.type]) continue;
    const i0 = Math.max(0, Math.ceil((t.x - R + half) / C)), i1 = Math.min(n - 1, Math.floor((t.x + R + half) / C)), j0 = Math.max(0, Math.ceil((t.z - R + half) / C)), j1 = Math.min(n - 1, Math.floor((t.z + R + half) / C));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const dx = i * C - half - t.x, dz = j * C - half - t.z, q = 1 - (dx * dx + dz * dz) / (R * R);
      if (q > 0) D[j * n + i] += q * q;
    }
  }
  for (let k = 0; k < D.length; k++) D[k] = smoothstep(WOOD.from, WOOD.full, D[k]);
  return { D, n, half, cell: C };
}

// what a tree of the map's is drawn as here, by its type (0 pine, 1 broadleaf, 2 birch): the first of the pair or the second by its seed; a few
// of the pines and broadleaves stand dead
const LOOKS = [['spruce_a', 'spruce_b'], ['beech_a', 'beech_b'], ['birch_a', 'birch_a']];
const DEAD = 0.06;
// Its models: h and r what a tree of the map's of that size is drawn as (they stand taller than the plain ones, on the same trunks); low: a
// plant, drawn to `far` m, no picture of it; col: its leaves' two colours
export const PLANTS = {
  beech_a: { h: 11.5, r: 3.1, col: [[0.07, 0.11, 0.034], [0.12, 0.15, 0.05]], bark: 'beech' }, beech_b: { h: 11.5, r: 3.1, col: [[0.065, 0.105, 0.034], [0.125, 0.15, 0.05]], bark: 'oak' },
  spruce_a: { h: 12.5, r: 2.9, col: [[0.035, 0.065, 0.03], [0.07, 0.1, 0.04]], bark: 'spruce' }, spruce_b: { h: 12.5, r: 2.9, col: [[0.035, 0.065, 0.03], [0.075, 0.1, 0.045]], bark: 'spruce' },
  birch_a: { h: 11, r: 2.0, col: [[0.09, 0.125, 0.045], [0.155, 0.17, 0.062]], bark: 'birch' }, dead_a: { h: 11, r: 2.4, col: [[0.1, 0.1, 0.06], [0.14, 0.12, 0.07]], bark: 'oak' },
  sapling_a: { h: 3.8, r: 0.9, col: [[0.08, 0.12, 0.036], [0.135, 0.16, 0.054]], bark: 'beech', low: 1, far: 75 }, sapling_b: { h: 2.76, r: 0.9, col: [[0.08, 0.12, 0.036], [0.14, 0.155, 0.054]], bark: 'beech', low: 1, far: 75 },
  // (in the place of the map's own bushes, and as thick: they hide soldiers; drawn as far as those)
  bush_a: { h: 1.5, r: 1.0, col: [[0.075, 0.12, 0.03], [0.17, 0.19, 0.055]], bark: 'beech', low: 1 }, bush_b: { h: 1.33, r: 1.0, col: [[0.08, 0.12, 0.03], [0.19, 0.18, 0.055]], bark: 'beech', low: 1 },
  fern_a: { h: 0.48, r: 0.55, col: [[0.05, 0.085, 0.024], [0.11, 0.14, 0.04]], bark: 'beech', low: 1, far: 55 }, fern_b: { h: 0.41, r: 0.55, col: [[0.055, 0.085, 0.026], [0.14, 0.135, 0.045]], bark: 'beech', low: 1, far: 55 },
  bramble_a: { h: 0.46, r: 0.75, col: [[0.05, 0.085, 0.025], [0.12, 0.11, 0.04]], bark: 'beech', low: 1, far: 55 },
};
// The solid pieces: how many tries for each, r the ground it covers, lie: it lies along the slope, by: how near a trunk it wants to
// be (0 anywhere .. 1 hard against one), s its sizes, d how far off it's drawn
export const PIECES = {
  wd_stone_a: { n: 34, r: 0.5, by: 0.45, s: [0.6, 1.0], d: 90 }, wd_stone_b: { n: 34, r: 0.5, by: 0.45, s: [0.6, 1.0], d: 90 }, wd_stone_c: { n: 30, r: 0.6, by: 0.2, s: [0.7, 1.0], d: 90 },
  wd_twigs_a: { n: 150, r: 0.7, by: 0.6, lie: 1, s: [0.7, 1.25], d: 40 }, wd_twigs_b: { n: 150, r: 0.7, by: 0.6, lie: 1, s: [0.7, 1.25], d: 40 },
  wd_branch_a: { n: 42, r: 0.9, by: 0.5, lie: 1, s: [0.75, 1.2], d: 70 }, wd_branch_b: { n: 42, r: 0.9, by: 0.5, lie: 1, s: [0.75, 1.2], d: 70 },
  wd_log_a: { n: 9, r: 1.5, by: 0.15, lie: 1, s: [0.8, 1.05], d: 110 }, wd_log_b: { n: 9, r: 1.5, by: 0.15, lie: 1, s: [0.8, 1.05], d: 110 },
};
const ROOTS = ['wd_root_a', 'wd_root_b'], ROOT_D = 75, ROOT_S = 1.05;   // (their most: LOW)

// how much a place is in a wood: 1 well inside, 0 out in the open
export function woodAt(F, x, z) {
  const u = (x + F.half) / F.cell, v = (z + F.half) / F.cell, i = Math.floor(u), j = Math.floor(v), n = F.n, D = F.D;
  if (i < 0 || j < 0 || i >= n - 1 || j >= n - 1) return 0;
  const a = u - i, b = v - j, k = j * n + i;
  return (D[k] * (1 - a) + D[k + 1] * a) * (1 - b) + (D[k + n] * (1 - a) + D[k + n + 1] * a) * b;
}
// whether something of radius r may lie there: dry, not on a road or path, nor in or against a house or a flag's square, not on a cliff
const near = [];
export function clearAt(map, x, z, r) {
  if (map.roadDist(x, z) < 1.9 + r || map.heightAt(x, z) < 0.35) return false;
  for (const f of map.flags) if (Math.hypot(f.x - x, f.z - z) < 9 + r) return false;
  for (const h of map.hqs || []) if (Math.hypot((h.x ?? h[0]) - x, (h.z ?? h[1]) - z) < 22 + r) return false;
  if (map.normalAt(x, z)[1] < 0.8) return false;
  const y = map.heightAt(x, z);
  for (const b of map.queryBoxes(x - r, y - 0.5, z - r, x + r, y + 2, z + r, near)) if (b.kind !== 5) return false;   // (5: a trunk, which it may lean on)
  return true;
}

// The woods of this map, or null: { field, look: Map(tree or bush -> a name of PLANTS), plants: [{ name, x, y, z, h, r, seed }], pieces: [{ name, x, y, z,
// yaw, s, n: the slope's normal or null, rank: 0..1, d }], tiles: Map(key -> { x, z, plants, pieces }), banks }. rank: a light preset draws those under its share
const AREA = Math.PI * 50 * 50;   // (what PIECES' tries are for)
const tileKey = (x, z) => Math.floor(x / WOOD.tile) * 4096 + Math.floor(z / WOOD.tile);
export function woodPlan(map) {
  if (!wooded(map)) return null;
  const F = woodField(map), look = new Map(), plants = [], pieces = [], trunks = new Map(), tiles = new Map(), G = green(map);
  for (const t of [...map.trees, ...(map.skirt?.trees || [])]) {
    const L = LOOKS[t.type], u = (t.seed * 7919) % 1;
    if (L) look.set(t, t.type !== 2 && (t.seed * 104729) % 1 < DEAD ? 'dead_a' : L[u < 0.5 ? 0 : 1]);
  }
  if (!look.size) return null;
  for (const t of map.trees) if (look.has(t) && woodAt(F, t.x, t.z) >= 0.2) { const k = tileKey(t.x, t.z); if (!trunks.has(k)) trunks.set(k, []); trunks.get(k).push(t); }
  for (const b of map.bushes) if (woodAt(F, b.x, b.z) >= 0.2) look.set(b, (b.seed * 7919) % 1 < 0.5 ? 'bush_a' : 'bush_b');
  const T = WOOD.tile, share = T * T / AREA, seed = map.seed || 1, edge = Math.ceil(map.size / 2 / T);
  // a tile at a time, each with its own draws
  for (let tj = -edge; tj < edge; tj++) for (let ti = -edge; ti < edge; ti++) {
    const X = ti * T, Z = tj * T, key = tileKey(X + 1, Z + 1), near = trunks.get(key) || [];
    if (!near.length && ![[0, 0], [1, 0], [0, 1], [1, 1], [0.5, 0.5]].some(([a, b]) => woodAt(F, X + a * T, Z + b * T) > 0)) continue;
    const rnd = stream(seed, 9127 + (ti + 256) * 512 + tj + 256), tile = { plants: [], pieces: [] };
    const piece = (p) => { pieces.push(p); tile.pieces.push(p); };
    // how many of something there are `n` of in a wood 50 m round: whole ones, and the rest by chance
    const many = (n) => { const q = n * share, w = Math.floor(q); return w + (rnd() < q - w ? 1 : 0); };
    // roots round every trunk
    for (const t of near) piece({ name: ROOTS[rnd() < 0.5 ? 0 : 1], x: t.x, y: map.heightAt(t.x, t.z), z: t.z, yaw: rnd() * Math.PI * 2, s: clamp(t.r / 3.1, 0.8, ROOT_S) * (t.type === 2 ? 0.72 : 1), n: [...map.normalAt(t.x, t.z)], rank: 0, d: ROOT_D });
    const spot = (by) => {   // a place in it, or beside one of its trunks
      if (near.length && rnd() < by) { const t = near[Math.floor(rnd() * near.length)], a = rnd() * Math.PI * 2, d = 0.55 + rnd() * rnd() * 2.6; return [t.x + Math.cos(a) * d, t.z + Math.sin(a) * d]; }
      return [X + rnd() * T, Z + rnd() * T];
    };
    const taken = [], free = (x, z, r) => taken.every((p) => (p[0] - x) ** 2 + (p[1] - z) ** 2 > (p[2] + r) ** 2 * 0.6);
    for (const [name, P] of Object.entries(PIECES)) for (let i = many(P.n); i > 0; i--) {
      const [x, z] = spot(P.by), s = P.s[0] + rnd() * (P.s[1] - P.s[0]), yaw = rnd() * Math.PI * 2, rank = rnd(), keep = rnd(), twigs = name.startsWith('wd_twigs');
      if (keep >= woodAt(F, x, z) || (!twigs && !free(x, z, P.r * s)) || (P.r > 0.8 && near.some((t) => (t.x - x) ** 2 + (t.z - z) ** 2 < 0.5)) || !clearAt(map, x, z, P.r * s)) continue;
      if (!twigs) taken.push([x, z, P.r * s]);
      piece({ name, x, y: map.heightAt(x, z), z, yaw, s, n: P.lie ? [...map.normalAt(x, z)] : null, rank, d: P.d });
    }
    // the undergrowth: ferns in drifts, brambles toward the edge, saplings where there's light between the trunks. The same on every
    // device: what stands up enough to hide somebody must hide them from everyone
    if (G) {
      const plant = (name, x, z, h) => { const p = { name, x, y: map.heightAt(x, z), z, h, r: PLANTS[name].r * (h / PLANTS[name].h) * (0.85 + rnd() * 0.3), seed: rnd(), type: 3 }; plants.push(p); tile.plants.push(p); };
      for (let k = many(34); k > 0; k--) {
        const [x0, z0] = spot(0.35), n = 4 + Math.floor(rnd() * 9), wide = 1.2 + rnd() * 2.6;
        for (let i = 0; i < n; i++) {
          const a = rnd() * Math.PI * 2, d = Math.sqrt(rnd()) * wide, x = x0 + Math.cos(a) * d, z = z0 + Math.sin(a) * d, h = 0.34 + rnd() * 0.22, u = rnd();
          if (woodAt(F, x, z) > 0.3 && clearAt(map, x, z, 0.4)) plant(u < 0.6 ? 'fern_a' : 'fern_b', x, z, h);
        }
      }
      for (let i = many(90); i > 0; i--) { const [x, z] = spot(0.2), k = woodAt(F, x, z), h = 0.32 + rnd() * 0.16, u = rnd(); if (k > 0.05 && u > k * 0.75 && clearAt(map, x, z, 0.6)) plant('bramble_a', x, z, h); }
      for (let i = many(110); i > 0; i--) { const [x, z] = spot(0), h = 2.2 + rnd() * 1.8, u = rnd(); if (woodAt(F, x, z) > 0.35 && near.every((t) => (t.x - x) ** 2 + (t.z - z) ** 2 > 3.2) && clearAt(map, x, z, 0.5)) plant(u < 0.5 ? 'sapling_a' : 'sapling_b', x, z, h); }
    }
    tiles.set(key, tile);
  }
  return { field: F, look, plants, pieces, tiles, banks: banksOf(map, F) };
}
// where the mist lies: the thickest places first, each bank clear of those before it
function banksOf(map, F) {
  const r = MIST.r, L = map.size / 2, at = [], banks = [], N = 24, ring = Array.from({ length: N }, (_, i) => { const d = Math.sqrt((i + 0.5) / N) * r * 0.85; return [Math.cos(i * 2.39996) * d, Math.sin(i * 2.39996) * d]; });
  for (let x = -L + 20; x <= L - 20; x += 12) for (let z = -L + 20; z <= L - 20; z += 12) { let k = 0; for (const [a, b] of ring) k += woodAt(F, x + a, z + b); if (k / N > MIST.least) at.push({ x, z, k: k / N }); }
  at.sort((a, b) => b.k - a.k || a.x - b.x || a.z - b.z);
  for (const q of at) {
    if (banks.length >= MIST.most) break;
    if (banks.some((b) => (b.x - q.x) ** 2 + (b.z - q.z) ** 2 < (r * MIST.apart) ** 2)) continue;
    let y = 0; for (const [a, b] of ring) y += map.heightAt(q.x + a, q.z + b);
    banks.push({ x: q.x, z: q.z, r, floor: y / N });
  }
  return banks;
}

// A crater of radius r in the plan's woods, the map's ground dug already: takes what grew or lay in it out of the plan (`gone`) and sets what lies
// round it on the ground as it is now. -> the tiles it touched, or null
export function cratered(plan, map, x, z, r) {
  const hit = new Set(), T = WOOD.tile, rim = r * 1.25 + 3.6, R = rim + 4;   // (the ground moves out to a node of its grid past the rim; a thing may lie ~4 m outside its tile)
  for (let a = Math.floor((x - R) / T); a <= Math.floor((x + R) / T); a++) for (let b = Math.floor((z - R) / T); b <= Math.floor((z + R) / T); b++) {
    const tile = plan.tiles.get(a * 4096 + b);
    if (!tile) continue;
    for (const l of ['plants', 'pieces']) {
      let gone = false;
      for (const p of tile[l]) {
        const d = Math.hypot(p.x - x, p.z - z);
        if (d > rim) continue;
        hit.add(tile);
        if (d < r + 0.2 && !p.name.startsWith('wd_root')) p.gone = gone = true;
        else { p.y = map.heightAt(p.x, p.z); if (p.n) p.n = [...map.normalAt(p.x, p.z)]; }
      }
      if (gone) tile[l] = tile[l].filter((p) => !p.gone);
    }
  }
  return hit.size ? hit : null;
}

// The vegetation texture (renderer.js bakeVegetation: r conifers', g broadleaves' canopy, b bushes) with leaf litter all over the wood's
// floor, in patches, so the meadow's grass thins out under the trees as it does under each, and a: 1 less how much of a wood it is (dark humus): a copy (the map's own is kept for BF.renderer.showWood)
export function woodFloor(plan, veg, S, size) {
  const out = veg.slice(), F = plan.field, n = F.n, D = F.D, k = F.cell / size * S;
  for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) {
    const q = j * n + i, a = D[q], b = D[q + 1], c = D[q + n], d = D[q + n + 1];
    if (!(a || b || c || d)) continue;
    for (let v = Math.ceil(j * k - 0.5); v < (j + 1) * k - 0.5 && v < S; v++) for (let u = Math.ceil(i * k - 0.5); u < (i + 1) * k - 0.5 && u < S; u++) {
      if (u < 0 || v < 0) continue;
      const s = (u + 0.5) / k - i, t = (v + 0.5) / k - j, w = (a * (1 - s) + b * s) * (1 - t) + (c * (1 - s) + d * s) * t, o = (v * S + u) * 4, x = ((u + 0.5) / S - 0.5) * size, z = ((v + 0.5) / S - 0.5) * size;
      const patch = 0.5 + 0.25 * Math.sin(x * 0.31 + 1.7 * Math.sin(z * 0.19)) + 0.25 * Math.sin(z * 0.37 + 1.3 * Math.sin(x * 0.23 + 2));
      out[o + 1] = Math.max(out[o + 1], Math.round(255 * w * (0.45 + 0.5 * patch))); out[o + 3] = 255 - Math.round(255 * w);
    }
  }
  return out;
}

// How thick the wood's mist is now, for fog() in shaders.js: uMist = middle x, z, 1 / radius, how much a metre of it scatters; uMistY = its floor,
// 1 / its height, the most it may hide. It lies there at dawn and dusk and in the wet, and is thin at a clear noon. Every device and
// preset has the same: it hides a little of what's far off, and must hide it from everyone
// (one bank at a time, the nearest to the eye: gone as another comes as near, so none jumps)
export function mistNow(plan, E, eye, on = true, out = { a: [0, 0, 0, 0], b: [0, 0, 0, 0] }) {
  const a = out.a, b = out.b;
  let W = null, d1 = 1e9, d2 = 1e9;
  for (const q of plan?.banks || []) { const d = Math.sqrt((q.x - eye[0]) ** 2 + (q.z - eye[2]) ** 2); if (d < d1) { d2 = d1; d1 = d; W = q; } else if (d < d2) d2 = d; }
  if (!W || !on) { a[3] = 0; return out; }
  const k = 0.55 + 0.45 * Math.max(E.golden || 0, clamp((E.fog - 0.0028) * 120, 0, 1), (E.night || 0) * 0.6);
  a[0] = W.x; a[1] = W.z; a[2] = 1 / W.r; a[3] = MIST.k * k * smoothstep(0, 14, d2 - d1);
  b[0] = W.floor; b[1] = 1 / MIST.high; b[2] = MIST.cap; b[3] = 0;
  return out;
}

// setFoliage stands every tree up, unburnt; the wood's files come down in the middle of a battle. What had befallen each is kept over make():
// felled or falling (falling: the set of those on their way down, which make() empties), charred or alight. Without it the trees shot down
// stood again on the screen, with nothing there to hit, and one alight had lost its fire, which main.js's wildfire reads every frame
export function keepTrees(trees, falling, make) {
  const was = trees.filter((t) => t.fallTarget || t.fall || t.burn || t.fire).map((t) => [t, { fallTarget: t.fallTarget, fall: t.fall, fallDir: t.fallDir, fallV: t.fallV, bounced: t.bounced, burn: t.burn, fire: t.fire }]), down = [...falling];
  make();
  for (const [t, v] of was) Object.assign(t, v);
  for (const t of down) falling.add(t);
}
