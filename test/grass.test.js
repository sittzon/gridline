// The grass's windows on the map (public/js/grass.js): which tiles of clumps are worked out, and when.
import test from 'node:test';
import assert from 'node:assert/strict';
import { grassCells, cellRand } from '../public/js/grasscells.js';
import { GRASS_BAKE_FS } from '../public/js/shaders.js';
import { TileWindow, ClumpList, RINGS, FLOOR, CLUMPS, grassGeometry } from '../public/js/grass.js';

// a model of the texture: what each slot holds, filled as the runs say
const fill = (W, w, runs, tex) => { for (const [i, j, n] of runs) for (let k = 0; k < n; k++) { const s = j * W + i + k; assert.ok(i + k < W, 'a run stays in its row'); tex[s] = `${w.tx[s]},${w.tz[s]}`; } };
const holds = (w, tex) => { for (let z = w.z0; z < w.z0 + w.W; z++) for (let x = w.x0; x < w.x0 + w.W; x++) assert.equal(tex[w.slot(x, z)], `${x},${z}`, `tile ${x},${z} is where the grass looks for it`); };

test('a window that moves holds every tile in it, working out only those that came in', () => {
  const W = 7, w = new TileWindow(W), tex = [];
  const at = (x, z) => { const told = [], runs = w.move(x, z, (s, tx, tz) => told.push([tx, tz])); fill(W, w, runs, tex); holds(w, tex); const n = runs.reduce((a, r) => a + r[2], 0); assert.equal(told.length, n); return n; };
  assert.equal(at(-3, -4), W * W, 'all of it at first');
  assert.equal(at(-3, -4), 0, 'nothing while it stands still');
  assert.equal(at(-2, -4), W, 'a column in');
  assert.equal(at(-2, -5), W, 'a row back');
  assert.equal(at(-1, -4), 2 * W - 1, 'a step aslant: a column and a row');
  assert.equal(at(40, 90), W * W, 'far off: all of it');
  let x = 40, z = 90; for (let i = 0; i < 200; i++) { x += (i * 7) % 3 - 1; z += (i * 5) % 3 - 1; assert.ok(at(x, z) <= 2 * W - 1); }
});

test('ground that changes is worked out again, and only there', () => {
  const W = 9, w = new TileWindow(W), tex = []; fill(W, w, w.move(-4, -4), tex);
  const again = () => w.move(w.x0, w.z0).flatMap(([i, j, n]) => Array.from({ length: n }, (_, k) => `${w.tx[j * W + i + k]},${w.tz[j * W + i + k]}`)).sort();
  w.dirty(-1, 2, 0, 2); assert.deepEqual(again(), ['-1,2', '0,2']);
  w.dirty(50, 50, 60, 60); assert.deepEqual(again(), [], 'outside the window: nothing');
  w.dirty(-100, -4, -4, -4); assert.deepEqual(again(), ['-4,-4'], 'partly outside: the part inside');
  // a tile that left and comes back is worked out again (it may have changed meanwhile, unseen)
  w.move(5, -4); const back = w.move(-4, -4).reduce((a, r) => a + r[2], 0); assert.equal(back, W * W);
  w.clear(); assert.equal(w.move(-4, -4).reduce((a, r) => a + r[2], 0), W * W);
});

test('the rings hand over to each other, sparser and coarser outward', () => {
  for (const rings of [RINGS, FLOOR.rings]) for (let i = 1; i < rings.length; i++) assert.ok(rings[i].spacing > rings[i - 1].spacing * 1.8 && rings[i].spacing < rings[i - 1].spacing * 2.3);
  // each ring's clumps cost no more vertices than the last's, and every ring's clump exists
  const verts = (n) => grassGeometry(CLUMPS[n]).length / 8, all = [...RINGS, ...FLOOR.rings];
  for (const r of all) for (const g of r.geos) assert.ok(verts(g) > 0, g);
  for (let i = 1; i < RINGS.length; i++) assert.ok(verts(RINGS[i].geos.at(-1)) <= verts(RINGS[i - 1].geos.at(-1)));
  assert.ok(RINGS.at(-1).tall < 1, 'the far ring stays low: a soldier lying out there shows over it');
});

test('the clumps listed: every one the shader leaves anything of is drawn, wherever the eye has gone meanwhile', () => {
  const step = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const T = 16, W = 3, def = RINGS[1], m = def.spacing, reach = 40, band = [10, 17, reach * 0.48, reach], L = new ClumpList(W);
  let seed = 5; const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296);
  const tile = (s) => [s % W - 1, Math.floor(s / W) - 1], out = new Int32Array(T * T * W * W), clumps = new Map();
  for (let s = 0; s < W * W; s++) L.hold(s, ...tile(s));
  assert.equal(L.put(4, 0, 0, band, 2, 0, 99, 0, 0, out, 0), T * T, 'not known yet: all its cells');
  for (let s = 0; s < W * W; s++) {
    const [tx, tz] = tile(s), v = [];   // (as grasscells.js gives them; most cells have none)
    for (let q = 0; q < T * T; q++) if (rnd() < 0.3) { const i = tx * T + q % T, j = tz * T + Math.floor(q / T), c = [(i + rnd()) * m, (j + rnd()) * m, 0.2 + rnd() * 0.799, 0.02 + rnd() * 1.4]; clumps.set(`${i},${j}`, c); v.push(q, ...c); }
    L.take(s, v.length / 5, Float32Array.from(v), 0);
  }
  // the size GRASS_VS comes to for a cell, from (cx, cz)
  const sizeAt = (i, j, cx, cz) => {
    const c = clumps.get(`${i},${j}`); if (!c) return 0;
    const d = Math.hypot(c[0] - cx, c[1] - cz), th = c[2], ft = step(band[2], band[3], d);
    return c[3] * (1 - ft * 0.4) * step(0, 0.2, th - ft) * step(0, 0.2, step(band[0], band[1], d) * 1.2 - 1 + th);
  };
  let drawn = 0, all = 0;
  for (const [cx, cz] of [[0, 0], [1.2, 0.8], [1.9, -0.5], [5, 5], [30, 4], [31.5, 5], [-20, 26]]) {
    let k = 0; for (let s = 0; s < W * W; s++) k = L.put(s, ...tile(s), band, 2, 0, 99, cx, cz, out, k);
    const got = new Set(out.subarray(0, k)); assert.equal(got.size, k, 'each once'); drawn += k;
    for (let j = -T; j < 2 * T; j++) for (let i = -T; i < 2 * T; i++) { all++; if (sizeAt(i, j, cx, cz) >= 0.01) assert.ok(got.has(i & 0xffff | j << 16), `cell ${i}, ${j} from ${cx}, ${cz}`); }
  }
  assert.ok(drawn < all * 0.4, `and few of the others: ${drawn} of ${all}`);
  L.hold(4, 0, 0); assert.ok(L.put(4, 0, 0, band, 2, 0, 99, 0, 0, out, 0) < T * T, 'worked out again: still known');
  L.hold(4, 7, 0); assert.equal(L.put(4, 7, 0, band, 2, 0, 99, 0, 0, out, 0), T * T, 'another tile in its place: all of its cells');
  L.hold(4, 0, 0); assert.equal(L.put(4, 0, 0, band, 2, 0, 99, 0, 0, out, 0), T * T);
});

test('where grass may stand: open ground has it; roads, paving, flag squares, cliffs and fields have none', () => {
  const size = 80, res = 32, N = res + 1, S = 256, heights = new Float32Array(N * N).fill(5), roads = new Uint8Array(S * S * 2), T = 16, def = RINGS[1], out = new Float32Array(T * T * 5);
  const count = (x, z, { flags = [], plots = [], dens = 1, d = def } = {}) => { const m = d.spacing * T, n = grassCells({ heights, size, res }, roads, S, flags, plots, dens)(Math.floor(x / m), Math.floor(z / m), d, T, out, 0); for (let k = 0; k < n; k++) { assert.ok(out[k * 5] >= 0 && out[k * 5] < T * T); assert.ok(Math.abs(out[k * 5 + 1] - x) < m + 1 && Math.abs(out[k * 5 + 2] - z) < m + 1); } return n; };
  const open = count(1, 1); assert.ok(open > 60, `open ground: ${open}`);
  assert.ok(count(1, 1, { dens: 0.1 }) < open * 0.5, 'a thin biome');
  assert.ok(count(1, 1, { flags: [3, 3, 0, 0] }) < open * 0.35, 'a flag square: the odd one');
  assert.equal(count(1, 1, { flags: [3, 3, 0, 0], d: RINGS[2] }), 0, 'and none in the wide rings');
  assert.equal(count(1, 1, { plots: [3, 3, 1, 0, 20, 20, 0, 0.3] }), 0, 'a ploughed field');
  assert.ok(count(1, 1, { plots: [3, 3, 1, 0, 20, 20, 3, 0.3] }) > 200, 'standing wheat');
  roads.fill(255); assert.equal(count(1, 1), 0, 'paving'); for (let i = 0; i < roads.length; i += 2) { roads[i] = 255 * (1 - 0.9 / 4); roads[i + 1] = 0; } assert.equal(count(1, 1), 0, 'a wheel track'); roads.fill(0);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) heights[j * N + i] = 5 + i * 3; assert.equal(count(1, 1, { d: RINGS[2] }), 0, 'a cliff');
});

test("a clump's random numbers: whole-number arithmetic, the shader's own, spread evenly", () => {
  // the shader's lines run as they stand, in 32-bit unsigned numbers: the same to the bit
  const lines = GRASS_BAKE_FS.match(/float cellRand\(ivec2 g, uint salt\)\{([\s\S]*?)\n\}/)[1], m = (t) => [...t.matchAll(/(\d+)u/g)].map((q) => BigInt(q[1])), u = (v) => BigInt.asUintN(32, v), [A, B, C, D, E] = m(lines);
  const ref = (x, y, s) => { let n = u((u(BigInt(x)) * A ^ u(BigInt(y)) * B) + BigInt(s) * C); n ^= n >> 15n; n = u(n * D); n ^= n >> 12n; n = u(n * E); n ^= n >> 15n; return Number(n >> 8n) / 16777216; };
  for (let k = 0; k < 4000; k++) { const x = (k * 7919) % 3601 - 1800, y = (k * 104729) % 3601 - 1800; assert.equal(cellRand(x, y, k % 6), ref(x, y, k % 6)); }
  assert.ok(!/hash12\(cell/.test(GRASS_BAKE_FS.slice(GRASS_BAKE_FS.indexOf('void main')).split('bool wheat')[0]), 'what decides where a clump stands is never the rounding kind');
  for (let salt = 0; salt < 6; salt++) {
    const bins = new Array(16).fill(0), pair = new Array(16).fill(0), n = 256; let along = 0;
    for (let y = -n / 2; y < n / 2; y++) for (let x = -n / 2; x < n / 2; x++) { const v = cellRand(x, y, salt), w = cellRand(x, y, (salt + 1) % 6); bins[v * 16 | 0]++; pair[(v * 4 | 0) * 4 + (w * 4 | 0)]++; along += (v - 0.5) * (cellRand(x + 1, y, salt) - 0.5) + (v - 0.5) * (cellRand(x, y + 1, salt) - 0.5); }
    for (const b of [...bins, ...pair]) assert.ok(Math.abs(b / (n * n / 16) - 1) < 0.08, `salt ${salt}: ${b}`);
    assert.ok(Math.abs(along / (n * n) / 0.1667) < 0.02, 'no pattern from cell to cell');
  }
});
