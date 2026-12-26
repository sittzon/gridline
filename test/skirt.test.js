// The land beyond the combat area (shared/skirt.js): every map runs on past its square into a skirt that meets its
// edge exactly, follows it (the level editor's brushes carry out), travels in the map file and is worked out at load
// for a saved map from before it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { liveMap } from '../shared/map.js';
import { createMap, generateMap } from '../shared/mapgen.js';
import { SKIRT, buildSkirt, hardBound } from '../shared/skirt.js';
import { encodeMap, decodeMap } from '../shared/mapfile.js';
import { saveLevel } from '../tools/save-map.js';
import { openBase, applyOp, compile } from '../tools/editor/model.js';
import { readSavedMap } from '../server/library.js';
import { checkMap } from '../server/mapcheck.js';
import { Doc } from '../tools/editor/document.js';

test('every biome runs on past its square: seamless at the edge, no walls, its own land out there', () => {
  for (const [level, kind] of [['1337', 'countryside'], ['18', 'alpineWinter'], ['42', 'islands'], ['99', 'desert'], ['20', 'alpineSummer']]) {
    const m = createMap(level), h = m.half, sk = m.skirt;
    assert.equal(m.biome, kind);
    assert.ok(sk && sk.n === Math.round((m.size + 2 * SKIRT.width) / SKIRT.cell) + 1, `${level}: a skirt`);
    assert.equal(m.hardBound, h + SKIRT.width - SKIRT.margin);
    let seam = 0, step = 0;
    for (let a = -h; a <= h; a += 1.3) for (const [x, z, ox, oz] of [[a, -h, 0, -1], [a, h, 0, 1], [-h, a, -1, 0], [h, a, 1, 0]]) {
      seam = Math.max(seam, Math.abs(m.heightAt(x - ox * 1e-6, z - oz * 1e-6) - m.heightAt(x + ox * 1e-6, z + oz * 1e-6)));
      for (let d = 0; d < SKIRT.width; d += 1) step = Math.max(step, Math.abs(m.heightAt(x + ox * (d + 1), z + oz * (d + 1)) - m.heightAt(x + ox * d, z + oz * d)));
    }
    assert.ok(seam < 1e-3, `${level}: the skirt meets the edge (${seam})`);
    assert.ok(step < (kind.startsWith('alpine') ? 20 : 3.5), `${level}: no cliff walls out there (steepest metre ${step.toFixed(2)}; the alpine gorge runs on out between its walls, steeper still inside)`);
    // the old edge hills are gone: the ground at the edge stands no higher than the land just inside it, by much
    let wall = 0;
    for (let a = -h + 20; a <= h - 20; a += 10) wall = Math.max(wall, m.heightAt(a, h) - m.heightAt(a, h - 40), m.heightAt(h, a) - m.heightAt(h - 40, a));
    if (kind !== 'alpineWinter' && kind !== 'alpineSummer') assert.ok(wall < 25, `${level}: no edge wall (${wall.toFixed(1)} m)`);
    if (kind === 'islands') {
      let sea = 0, n = 0;
      for (let a = -h - 140; a <= h + 140; a += 20) { n++; if (m.heightAt(a, h + 100) < -4) sea++; }
      assert.ok(sea / n > 0.6, `${level}: the sea runs on (${sea}/${n})`);
    }
    assert.ok(sk.trees.length > 10, `${level}: trees out there (${sk.trees.length})`);
    for (const t of sk.trees) assert.ok(Math.max(Math.abs(t.x), Math.abs(t.z)) > h, 'skirt trees are outside the square');
  }
});

test('generation inside the square is untouched: only the edge hills come off, and what stood on them with the ground', () => {
  const m = createMap(1337), h = m.half;
  for (const t of m.trees) assert.ok(Math.abs(t.y - m.heightAt(t.x, t.z)) < 0.05, `tree at ${t.x.toFixed(0)},${t.z.toFixed(0)} on the ground (${(t.y - m.heightAt(t.x, t.z)).toFixed(2)})`);
  // the flags, HQs and everything round them stand where they did: the middle of the map is the generator's as ever
  for (const f of m.flags) assert.ok(Math.abs(f.x) < h - 60 && Math.abs(f.z) < h - 60);
});

test('the skirt follows the land inside: a brush stroke at the edge carries out; the far land stays', () => {
  const { bytes } = saveLevel('1337', 'probe'), base = openBase(bytes);
  const before = liveMap(decodeMap(bytes)), h = before.half, z = 30;
  const edits = applyOp(base, base.edits, { do: 'stroke', kind: 'ground', tool: 'raise', pts: [[h - 6, z]], r: 14, amount: 8 });
  const D = compile(base, edits), after = liveMap(D);
  const rise = (x) => after.heightAt(x, z) - before.heightAt(x, z);
  assert.ok(rise(h - 2) > 3, `raised at the edge inside (${rise(h - 2).toFixed(2)})`);
  assert.ok(rise(h + 3) > 2, `and just past it, outside (${rise(h + 3).toFixed(2)})`);
  assert.ok(Math.abs(after.heightAt(h - 1e-6, z) - after.heightAt(h + 1e-6, z)) < 1e-3, 'still seamless');
  assert.ok(Math.abs(rise(h + 130)) < 0.25, `far off it is the land it was (${rise(h + 130).toFixed(2)})`);
  assert.ok(Math.abs(after.heightAt(h + 60, -h + 30) - before.heightAt(h + 60, -h + 30)) < 0.05, 'elsewhere round the edge, unchanged');
  // and the compiled map passes the server's check with it
  D.level = 'map:probe'; D.name = 'Probe';
  assert.equal(checkMap(() => decodeMap(encodeMap(D)), 'map:probe'), null);
});

test('a saved map from before the skirt loads with one worked out from its edge, and plays on it', () => {
  const dir = mkdtempSync(join(tmpdir(), 'gridline-skirt-'));
  try {
    const { bytes } = saveLevel('7', 'old-one'), D = decodeMap(bytes);
    delete D.skirt;   // (as files saved before it were)
    writeFileSync(join(dir, 'old-one.glmap'), encodeMap(D));
    const read = readSavedMap('map:old-one', { dir, log: () => {} }), m = liveMap(decodeMap(read.bytes));
    assert.ok(m.skirt && m.skirt.heights.length === m.skirt.n * m.skirt.n, 'worked out at load');
    assert.equal(m.hardBound, hardBound(m));
    assert.ok(Math.abs(m.heightAt(m.half + 1e-6, 0) - m.heightAt(m.half - 1e-6, 0)) < 1e-3);
    // the same as a skirt made from that data directly (the land far off its own noise: no generator to ask)
    const again = buildSkirt(decodeMap(encodeMap(D)));
    assert.deepEqual([...again.heights.slice(0, 500)], [...m.skirt.heights.slice(0, 500)]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the skirt is data the file carries, the same on every load (the client plays on the server\'s)', () => {
  const D = generateMap(42), a = encodeMap(D), b = encodeMap(decodeMap(a));
  assert.ok(Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0, 'lossless');
  const m = liveMap(decodeMap(a)), g = liveMap(D);
  for (let x = -450; x <= 450; x += 37) for (let z = -450; z <= 450; z += 41) assert.equal(m.heightAt(x, z), g.heightAt(x, z));
});

test('a map made from a seed whose land outside came from its edge alone takes the seed\'s own in the level editor', () => {
  const dir = mkdtempSync(join(tmpdir(), 'gridline-skirt-'));
  try {
    const { bytes } = saveLevel('1337', 'probe'), D = decodeMap(bytes), own = D.skirt.far.slice();
    D.skirt.gen = 0; D.skirt.far = D.skirt.far.map(() => 30);   // (as a map from before the skirt: noise over its edge)
    writeFileSync(join(dir, 'probe.glmap'), encodeMap(D));
    const doc = new Doc(dir);
    doc.open({ slug: 'probe' });
    const sk = doc.built.data.skirt;
    assert.equal(sk.gen, 1, 'the generator\'s land');
    assert.deepEqual([...sk.far], [...own], 'seed 1337\'s own far land, rivers and all');
    // and a skirt of its own noise is drawn again over the edge as it is (never kept from before)
    const E = decodeMap(bytes);
    E.skirt.gen = 0; E.skirt.far = E.skirt.far.map(() => 30);
    const again = buildSkirt(E);
    assert.ok(again.far.some((v) => v !== 30), 'redrawn');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('water cut to the edge runs on out: a channel from the cut itself, along the low land ahead', () => {
  const { bytes } = saveLevel('1337', 'probe'), D = decodeMap(bytes);
  delete D.skirt;   // (the skirt's own land: no river out there to join)
  const N = D.res + 1, C = D.size / D.res, h = D.half;
  // a dry stretch of the north edge, cut 7.5 m wide to under water (as lowered in the level editor)
  let i0 = -1;
  for (let i = 20; i < N - 20 && i0 < 0; i++) if ([...Array(9).keys()].every((k) => D.heights[i - 4 + k] > 3)) i0 = i;
  assert.ok(i0 > 0, 'a dry stretch');
  for (let k = -1; k <= 1; k++) D.heights[i0 + k] = -3;
  const sk = buildSkirt(D), x = -h + i0 * C;
  const at = (xx, zz) => { const E = h + sk.width, gi = Math.round((xx + E) / sk.cell), gj = Math.round((zz + E) / sk.cell); return sk.heights[gj * sk.n + gi]; };
  // the channel starts at the cut (not elsewhere along the edge) and carries on out
  let low = Infinity;
  for (let dx = -10; dx <= 10; dx += 5) low = Math.min(low, at(x + dx, -h - 20));
  assert.ok(low < -0.9, `water 20 m out from the cut (${low})`);
  let far = Infinity;
  for (let dx = -60; dx <= 60; dx += 5) far = Math.min(far, at(x + dx, -h - 100));
  assert.ok(far < -0.9, `and 100 m out (${far})`);
});
