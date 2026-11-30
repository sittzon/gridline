// tools/model-lab/measure.js: the findings it makes on pieces built to have them, and none on pieces that don't
import test from 'node:test';
import assert from 'node:assert/strict';
import { measure } from '../tools/model-lab/measure.js';

// a mesh of axis-aligned boxes ([cx, cy, cz, sx, sy, sz] each), as measure.js takes it: { name, mesh, pos, idx }
function boxes(name, list) {
  const pos = [], idx = [];
  for (const [cx, cy, cz, sx, sy, sz] of list) {
    const b = pos.length / 3;
    for (let k = 0; k < 8; k++) pos.push(cx + (k & 1 ? sx : -sx) / 2, cy + (k & 2 ? sy : -sy) / 2, cz + (k & 4 ? sz : -sz) / 2);
    for (const f of [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]]) idx.push(b + f[0], b + f[1], b + f[2], b + f[0], b + f[2], b + f[3]);
  }
  return { name, mesh: name, pos: Float64Array.from(pos), idx: Uint16Array.from(idx) };
}
const kinds = (r) => r.findings.map((f) => f.kind).sort();

test('a slide sitting a centimetre along its frame is a shift; lined up, or a narrower one centred on it, is not', () => {
  const shifted = measure([boxes('slide', [[0, 0.013, -0.035, 0.029, 0.026, 0.19]]), boxes('frame', [[0, -0.012, -0.025, 0.027, 0.024, 0.19]])]);
  assert.deepEqual(kinds(shifted), ['shift']);
  assert.equal(shifted.findings[0].axis, 'z');
  const lined = measure([boxes('slide', [[0, 0.013, -0.035, 0.029, 0.026, 0.19]]), boxes('frame', [[0, -0.012, -0.035, 0.027, 0.024, 0.19]])]);
  assert.deepEqual(kinds(lined), []);
});

test('one end lined up and the other a millimetre or two off is a flush finding', () => {
  const r = measure([boxes('a', [[0, 0.01, 0, 0.03, 0.02, 0.2]]), boxes('b', [[0, -0.01, 0.0008, 0.03, 0.02, 0.2016]])]);
  assert.deepEqual(kinds(r), ['flush']);
});

test('a rib through a thin wall into what lies behind it passes through; a block sitting on it does not', () => {
  const wall = boxes('wall', [[0, 0, 0, 0.3, 0.3, 0.004]]);
  assert.deepEqual(kinds(measure([wall, boxes('rib', [[0, 0, 0, 0.01, 0.01, 0.05]])])), ['through']);
  assert.deepEqual(kinds(measure([wall, boxes('block', [[0, 0, 0.012, 0.03, 0.03, 0.022]])])), []);
});

test('a knob touching nothing, a millimetre off the tube it belongs on, is a gap; one sunk into it is not', () => {
  const tube = boxes('tube', [[0, 0, 0, 0.034, 0.034, 0.16]]);
  assert.deepEqual(kinds(measure([tube, boxes('knob', [[0, 0.025, 0, 0.012, 0.014, 0.012]])])), ['gap']);   // (its foot at 18 mm, the tube's top at 17)
  assert.deepEqual(kinds(measure([tube, boxes('knob', [[0, 0.022, 0, 0.012, 0.014, 0.012]])])), []);
});

test('pieces are split by what joins them: two boxes in one mesh are two pieces, largest first', () => {
  const r = measure([boxes('m', [[0, 0, 0, 0.1, 0.1, 0.1], [1, 0, 0, 0.2, 0.2, 0.2]])]);
  assert.equal(r.pieces.length, 2);
  assert.equal(r.pieces[0].id, 'm#0');
  assert.ok(Math.abs(r.pieces[0].size[0] - 0.2) < 1e-9);
});
