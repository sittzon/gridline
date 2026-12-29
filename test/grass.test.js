// The grass's windows on the map (public/js/grass.js): which tiles of clumps are worked out, and when.
import test from 'node:test';
import assert from 'node:assert/strict';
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

test('the clumps read back: every one the shader leaves anything of is drawn, wherever the eye has gone meanwhile', () => {
  const step = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const T = 16, W = 3, def = RINGS[1], m = def.spacing, reach = 40, band = [10, 17, reach * 0.48, reach], L = new ClumpList(W), row = T * W;
  let seed = 5; const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296);
  const px = new Uint32Array(row * row * 4), u32 = () => Math.floor(rnd() * 4294967296);
  for (let i = 0; i < px.length; i++) px[i] = u32();
  for (let i = 3; i < px.length; i += 4) if (rnd() < 0.7) px[i] &= ~1023;   // (most cells have none)
  const tile = (s) => [s % W - 1, Math.floor(s / W) - 1], out = new Int32Array(T * T * W * W);
  assert.equal(L.unread, W * W); assert.equal(L.put(4, 0, 0, band, 2, 0, 99, 0, 0, out, 0), T * T, 'not known yet: all its cells');
  for (let s = 0; s < W * W; s++) { const [tx, tz] = tile(s); L.take(s, tx, tz, px, (Math.floor(s / W) * T * row + (s % W) * T) * 4, row, def); }
  // the size GRASS_VS comes to for a cell, from (cx, cz)
  const sizeAt = (i, j, cx, cz) => {
    const q = ((j + T) * row + i + T) * 4, y = px[q + 1], r1 = (y & 255) / 255, r2 = def.wide ? (r1 * 37.7 + (y >>> 8 & 255) / 255 * 11.3) % 1 : (y >>> 16 & 255) / 255;
    const d = Math.hypot((i + r1) * m - cx, (j + r2) * m - cz), th = 0.2 + (px[q + 2] >>> 24) / 255 * 0.799, ft = step(band[2], band[3], d);
    return (px[q + 3] & 1023) * 1.6 / 1023 * (1 - ft * 0.4) * step(0, 0.2, th - ft) * step(0, 0.2, step(band[0], band[1], d) * 1.2 - 1 + th);
  };
  let drawn = 0, all = 0;
  for (const [cx, cz] of [[0, 0], [1.2, 0.8], [1.9, -0.5], [5, 5], [30, 4], [31.5, 5], [-20, 26]]) {
    let k = 0; for (let s = 0; s < W * W; s++) k = L.put(s, ...tile(s), band, 2, 0, 99, cx, cz, out, k);
    const got = new Set(out.subarray(0, k)); assert.equal(got.size, k, 'each once'); drawn += k;
    for (let j = -T; j < 2 * T; j++) for (let i = -T; i < 2 * T; i++) { all++; if (sizeAt(i, j, cx, cz) >= 0.01) assert.ok(got.has(i & 0xffff | j << 16), `cell ${i}, ${j} from ${cx}, ${cz}`); }
  }
  assert.ok(drawn < all * 0.4, `and few of the others: ${drawn} of ${all}`);
  L.forget(4); assert.equal(L.put(4, 0, 0, band, 2, 0, 99, 0, 0, out, 0), T * T, 'its ground changed: all of them again');
});
