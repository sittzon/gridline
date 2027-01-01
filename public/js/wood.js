// A wood drawn in more detail than the rest of the map, one on every map with trees for it. Where it lies, what each of its trees is
// drawn as, and what lies about on its floor, worked out here from the map alone and apart from the GPU so it can be tested;
// woodfield.js draws it.
//
// It's drawing alone: the trees are the map's own, where they stood, with the trunks shots and soldiers meet; nothing is added
// that anything could collide with, and nothing goes on the wire. So what lies on the floor stays low (LOW), or it would hide a
// soldier lying down from one player and not stop another's shot, and what's thinned on a light preset is only what lies flat.
import { stream } from '/shared/scenery.js';
import { clamp, smoothstep } from '/fieldkit/core/math.js';

export const LOW = 0.35;   // m over the ground: the most anything solid lying about may stand

// by level key, where it was chosen by hand. x, z: its middle, r: how far out it reaches (its edge wanders); mist: how thick, how high over the ground, the most it may hide
export const WOODS = {
  'map:opus-crossing': { x: -85, z: 35, r: 50, mist: { k: 0.016, high: 5, cap: 0.3 } },
};

// Every other map's own: the 20-50 m round where a wood of the map's trees stands, people come by, and there aren't more of them than a phone can
// draw. From the map's data alone, with + - * and Math.sqrt: every client must find the same one (its undergrowth hides soldiers). None in the
// desert, nor in the winter (these trees have no snow on their boughs)
const PICK = { r: [50, 42, 35, 28], least: 55, most: 150, near: [22, 95], step: 10, mist: { k: 0.016, high: 5, cap: 0.3 } };
export function pickWood(map) {
  if (map.biome === 'desert' || map.biome === 'alpineWinter') return null;
  const T = map.trees.filter((t) => LOOKS[t.type]), L = map.playBound, C = PICK.step, cells = new Map(), key = (i, j) => i * 4096 + j, at = (v) => Math.floor((v + 2048) / C);
  for (const t of T) { const k = key(at(t.x), at(t.z)); if (!cells.has(k)) cells.set(k, []); cells.get(k).push(t); }
  const count = (x, z, r) => { let n = 0; for (let i = at(x - r); i <= at(x + r); i++) for (let j = at(z - r); j <= at(z + r); j++) for (const t of cells.get(key(i, j)) || []) if ((t.x - x) * (t.x - x) + (t.z - z) * (t.z - z) < r * r) n++; return n; };
  const far = (list, x, z) => list.reduce((d, q) => Math.min(d, Math.sqrt((q[0] - x) * (q[0] - x) + (q[1] - z) * (q[1] - z))), 1e9);
  const flags = map.flags.map((f) => [f.x, f.z]), hqs = (map.hqs || []).map((h) => [h.x ?? h[0], h.z ?? h[1]]), homes = map.buildings.map((b) => { const f = b.fr === undefined ? null : map.frames[b.fr], x = (b.x0 + b.x1) / 2, z = (b.z0 + b.z1) / 2; return f ? [f.ox + f.c * x - f.s * z, f.oz + f.s * x + f.c * z] : [x, z]; });
  let best = null, most = 0;
  for (const r of PICK.r) {
    for (let x = -Math.floor((L - r) / C) * C; x <= L - r; x += C) for (let z = -Math.floor((L - r) / C) * C; z <= L - r; z += C) {
      const n = count(x, z, r); if (n < PICK.least || n > PICK.most) continue;
      const f = far(flags, x, z); if (f < PICK.near[0] || f > PICK.near[1] || far(hqs, x, z) < r + 25) continue;
      const score = n - homes.filter((h) => (h[0] - x) * (h[0] - x) + (h[1] - z) * (h[1] - z) < r * r).length * 12 - f * 0.4;
      if (score > most) { most = score; best = { x, z, r, mist: PICK.mist }; }
    }
    if (best) return best;   // (the widest there's room for)
  }
  return null;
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

// how much a place is in the wood: 1 well inside, 0 past its edge, which wanders
export function woodAt(W, x, z) {
  const dx = x - W.x, dz = z - W.z, a = Math.atan2(dz, dx), r = W.r * (1 + 0.09 * Math.sin(a * 3 + 1.1) + 0.06 * Math.sin(a * 7 + 4.0));
  return 1 - smoothstep(r * 0.78, r, Math.sqrt(dx * dx + dz * dz));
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

// The wood of this level, or null: { W, look: Map(tree or bush -> a name of PLANTS), plants: [{ name, x, y, z, h, r, seed }], pieces: [{ name, x, y, z,
// yaw, s, n: the slope's normal or null, rank: 0..1, d }], mist }. rank: a light preset draws those under its share
export function woodPlan(map, level = map.level) {
  const W = WOODS[level] || pickWood(map);
  if (!W) return null;
  const rnd = stream(map.seed || 1, 9127), look = new Map(), plants = [], pieces = [], trunks = [];
  for (const t of map.trees) {
    const k = woodAt(W, t.x, t.z), L = LOOKS[t.type], u = (t.seed * 7919) % 1;
    if (!L || k < 0.2) continue;
    look.set(t, t.type !== 2 && (t.seed * 104729) % 1 < DEAD ? 'dead_a' : L[u < 0.5 ? 0 : 1]);
    trunks.push(t);
  }
  for (const b of map.bushes) if (woodAt(W, b.x, b.z) >= 0.2) look.set(b, (b.seed * 7919) % 1 < 0.5 ? 'bush_a' : 'bush_b');
  // roots round every trunk
  for (const t of trunks) pieces.push({ name: ROOTS[rnd() < 0.5 ? 0 : 1], x: t.x, y: map.heightAt(t.x, t.z), z: t.z, yaw: rnd() * Math.PI * 2, s: clamp(t.r / 3.1, 0.8, ROOT_S) * (t.type === 2 ? 0.72 : 1), n: [...map.normalAt(t.x, t.z)], rank: 0, d: ROOT_D });
  const spot = (by) => {   // a place in it, or beside one of its trunks
    if (trunks.length && rnd() < by) { const t = trunks[Math.floor(rnd() * trunks.length)], a = rnd() * Math.PI * 2, d = 0.55 + rnd() * rnd() * 2.6; return [t.x + Math.cos(a) * d, t.z + Math.sin(a) * d]; }
    const a = rnd() * Math.PI * 2, d = Math.sqrt(rnd()) * W.r * 1.05; return [W.x + Math.cos(a) * d, W.z + Math.sin(a) * d];
  };
  const taken = [], free = (x, z, r) => taken.every((p) => (p[0] - x) ** 2 + (p[1] - z) ** 2 > (p[2] + r) ** 2 * 0.6);
  for (const [name, P] of Object.entries(PIECES)) for (let i = 0; i < P.n; i++) {
    const [x, z] = spot(P.by), s = P.s[0] + rnd() * (P.s[1] - P.s[0]), yaw = rnd() * Math.PI * 2, rank = rnd(), keep = rnd();
    if (keep > woodAt(W, x, z) || !clearAt(map, x, z, P.r * s) || (P.r > 0.8 && trunks.some((t) => (t.x - x) ** 2 + (t.z - z) ** 2 < 0.5)) || (!name.startsWith('wd_twigs') && !free(x, z, P.r * s))) continue;
    if (!name.startsWith('wd_twigs')) taken.push([x, z, P.r * s]);
    pieces.push({ name, x, y: map.heightAt(x, z), z, yaw, s, n: P.lie ? [...map.normalAt(x, z)] : null, rank, d: P.d });
  }
  // the undergrowth: ferns in drifts, brambles toward the edge, saplings where there's light between the trunks. The same on every
  // device: what stands up enough to hide somebody must hide them from everyone
  const plant = (name, x, z, h) => plants.push({ name, x, y: map.heightAt(x, z), z, h, r: PLANTS[name].r * (h / PLANTS[name].h) * (0.85 + rnd() * 0.3), seed: rnd(), type: 3 });
  for (let k = 0; k < 34; k++) {
    const [x0, z0] = spot(0.35), n = 4 + Math.floor(rnd() * 9), wide = 1.2 + rnd() * 2.6;
    for (let i = 0; i < n; i++) {
      const a = rnd() * Math.PI * 2, d = Math.sqrt(rnd()) * wide, x = x0 + Math.cos(a) * d, z = z0 + Math.sin(a) * d, h = 0.34 + rnd() * 0.22, u = rnd();
      if (woodAt(W, x, z) > 0.3 && clearAt(map, x, z, 0.4)) plant(u < 0.6 ? 'fern_a' : 'fern_b', x, z, h);
    }
  }
  for (let i = 0; i < 90; i++) { const [x, z] = spot(0.2), k = woodAt(W, x, z), h = 0.32 + rnd() * 0.16, u = rnd(); if (k > 0.05 && u > k * 0.75 && clearAt(map, x, z, 0.6)) plant('bramble_a', x, z, h); }
  for (let i = 0; i < 110; i++) { const [x, z] = spot(0), h = 2.2 + rnd() * 1.8, u = rnd(); if (woodAt(W, x, z) > 0.35 && clearAt(map, x, z, 0.5) && trunks.every((t) => (t.x - x) ** 2 + (t.z - z) ** 2 > 3.2)) plant(u < 0.5 ? 'sapling_a' : 'sapling_b', x, z, h); }
  let y = 0, n = 0; for (let a = 0; a < 24; a++) for (const f of [0.2, 0.5, 0.75]) { y += map.heightAt(W.x + Math.cos(a) * W.r * f, W.z + Math.sin(a) * W.r * f); n++; }
  return { W, look, plants, pieces, floor: y / n };
}

// A crater of radius r in the plan's wood, the map's ground dug already: takes what grew or lay in it out of the plan (`gone`) and sets what lies
// round it on the ground as it is now. False: it touched nothing
export function cratered(plan, map, x, z, r) {
  if (Math.hypot(x - plan.W.x, z - plan.W.z) > plan.W.r * 1.2 + r) return false;
  let hit = false;
  for (const l of ['plants', 'pieces']) {
    for (const p of plan[l]) {
      const d = Math.hypot(p.x - x, p.z - z);
      if (d > r + 2) continue;
      hit = true;
      if (d < r + 0.2 && !p.name.startsWith('wd_root')) p.gone = true;
      else { p.y = map.heightAt(p.x, p.z); if (p.n) p.n = [...map.normalAt(p.x, p.z)]; }
    }
    plan[l] = plan[l].filter((p) => !p.gone);
  }
  return hit;
}

// The vegetation texture (renderer.js bakeVegetation: r conifers', g broadleaves' canopy, b bushes) with leaf litter all over the wood's
// floor, in patches, so the meadow's grass thins out under the trees as it does under each, and a: 1 less how much of a wood it is (dark humus): a copy (the map's own is kept for BF.renderer.showWood)
export function woodFloor(plan, veg, S, size) {
  const out = veg.slice(), W = plan.W, at = (v) => Math.floor((v / size + 0.5) * S), R = W.r * 1.2;
  for (let j = Math.max(0, at(W.z - R)); j <= Math.min(S - 1, at(W.z + R)); j++) for (let i = Math.max(0, at(W.x - R)); i <= Math.min(S - 1, at(W.x + R)); i++) {
    const x = ((i + 0.5) / S - 0.5) * size, z = ((j + 0.5) / S - 0.5) * size, k = woodAt(W, x, z), o = (j * S + i) * 4;
    if (k <= 0) continue;
    const patch = 0.5 + 0.25 * Math.sin(x * 0.31 + 1.7 * Math.sin(z * 0.19)) + 0.25 * Math.sin(z * 0.37 + 1.3 * Math.sin(x * 0.23 + 2));
    out[o + 1] = Math.max(out[o + 1], Math.round(255 * k * (0.45 + 0.5 * patch))); out[o + 3] = 255 - Math.round(255 * k);
  }
  return out;
}

// How thick the wood's mist is now, for fog() in shaders.js: uMist = middle x, z, 1 / radius, how much a metre of it scatters; uMistY = its floor,
// 1 / its height, the most it may hide. It lies there at dawn and dusk and in the wet, and is thin at a clear noon. Every device and
// preset has the same: it hides a little of what's far off, and must hide it from everyone
export function mistNow(plan, E, on = true, out = { a: [0, 0, 0, 0], b: [0, 0, 0, 0] }) {
  const M = plan?.W.mist, a = out.a, b = out.b;
  if (!M || !on) { a[3] = 0; return out; }
  const k = 0.55 + 0.45 * Math.max(E.golden || 0, clamp((E.fog - 0.0028) * 120, 0, 1), (E.night || 0) * 0.6);
  a[0] = plan.W.x; a[1] = plan.W.z; a[2] = 1 / plan.W.r; a[3] = M.k * k;
  b[0] = plan.floor; b[1] = 1 / M.high; b[2] = M.cap; b[3] = 0;
  return out;
}
