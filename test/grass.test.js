// The grass's windows on the map (public/js/grass.js): which tiles of clumps are worked out, and when.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TileWindow, RINGS, FLOOR, CLUMPS, grassGeometry } from '../public/js/grass.js';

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
