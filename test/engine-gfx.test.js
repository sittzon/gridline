// The engine's rendering helpers that need no GPU: frustum planes and sphere tests, the static cell index, the
// resolution budget, and the adaptive-quality controller (driven with made-up frame times).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mat4 } from '../engine/core/math.js';
import { extractPlanes, sphereVisible, buildCells, cullCells } from '../engine/gfx/cull.js';
import { renderSize, resScale } from '../engine/gfx/device.js';
import { AdaptiveQuality } from '../engine/gfx/adaptive.js';

// a camera at the origin looking down -Z, 90 degree fov
function planes() {
  const proj = mat4.create(), view = mat4.create(), vp = mat4.create();
  mat4.perspective(proj, Math.PI / 2, 1, 0.1, 100);
  mat4.multiply(vp, proj, view);
  return extractPlanes(vp, new Float32Array(24));
}

test('frustum: in front seen, behind and beyond the far plane not, radius counts', () => {
  const P = planes();
  assert.ok(sphereVisible(P, 0, 0, -10, 0.5));
  assert.ok(!sphereVisible(P, 0, 0, 10, 0.5), 'behind');
  assert.ok(!sphereVisible(P, 0, 0, -150, 1), 'past the far plane');
  assert.ok(!sphereVisible(P, 30, 0, -10, 1), 'off to the side');
  assert.ok(sphereVisible(P, 30, 0, -10, 20), 'a big one reaching in');
});

test('cells: instances grouped by cell, culled whole, runs copied in order', () => {
  const S = 20, pts = [[5, 5], [70, 5], [6, 6], [-40, 10], [71, 4]], n = pts.length;
  const data = new Float32Array(n * S);
  pts.forEach(([x, z], i) => { const o = i * S; data[o] = data[o + 5] = data[o + 10] = 1; data[o + 15] = 1; data[o + 12] = x; data[o + 14] = z; data[o + 16] = i; });
  const { sorted, cells } = buildCells(data, n, S, 32);
  assert.equal(cells.length, 3);
  assert.deepEqual(cells.map((c) => c.n).sort(), [1, 2, 2]);
  for (const c of cells) for (let j = c.off; j < c.off + c.n; j++) assert.equal(Math.floor(sorted[j * S + 12] / 32), Math.floor(c.c[0] / 32), 'a cell holds its own instances');
  assert.deepEqual([...data], [...sorted], 'data reordered in place');
  const dst = new Float32Array(n * S);
  const all = cullCells(cells, sorted, dst, S, () => true);
  assert.equal(all, n); assert.deepEqual([...dst], [...sorted]);
  const east = cullCells(cells, sorted, dst, S, (x) => x > 50);
  assert.equal(east, 2);
  assert.deepEqual([dst[16], dst[S + 16]].sort(), [1, 4], 'the two at x 70');
});

test('resolution: a pixel budget in the display shape, named resolutions as scales', () => {
  assert.deepEqual(renderSize(5120, 2880, 1, 'desktop'), [2560, 1440], '5K renders 1440p');
  assert.deepEqual(renderSize(1600, 900, 1, 'desktop'), [1600, 900], 'a smaller display renders native');
  assert.deepEqual(renderSize(2532, 1170, 1, 'phone'), [1412, 653], 'a phone: 1280x720 worth of pixels, in its own shape');
  assert.ok(Math.abs(resScale('1080p', 3840, 2160, 'desktop') - 0.75) < 1e-9);
  assert.equal(resScale('0.8', 3840, 2160, 'desktop'), 0.8);
});

test('adaptive quality: pixel-bound drops the scale, effects go when that is not enough, both come back', () => {
  let now = 0;
  const realNow = performance.now;
  performance.now = () => now;
  try {
    const r = { dynScale: 1, relief: 0, q: {}, setRelief(l) { if (l > 8) return false; this.relief = l; return true; } };
    const aq = new AdaptiveQuality({ target: () => r, auto: () => true, fixedScale: () => 1, capSetting: () => 60 });
    aq.reset();
    // a frame costs a fixed part (less with each relief level) plus pixels (~ scale^2)
    let base = 6;
    const ms = () => Math.max(1000 / 60, base - 2 * r.relief + 18 * r.dynScale * r.dynScale);
    const run = (secs) => { for (let t = 0; t < secs * 60; t++) { const f = ms(); now += f; aq.update(f / 1000, 2); } };
    run(30);   // (holds 60 up to 0.79; it settles a little under and probes above now and then)
    assert.ok(r.dynScale < 0.85 && r.dynScale > 0.65, `pixel-bound: settles just under what holds 60 (${r.dynScale.toFixed(3)})`);
    assert.equal(r.relief, 0, 'resolution was enough');
    base = 16; run(40);
    assert.ok(r.relief > 0, 'at the floor and still slow: effects go');
    assert.ok(r.dynScale >= 0.5 - 1e-9, 'never below the desktop floor');
    base = -4; run(240);
    assert.ok(r.dynScale > 0.95, `room again: full resolution (${r.dynScale.toFixed(3)})`);
    assert.ok(r.relief < 2, `and the effects come back (${r.relief})`);
    assert.equal(aq.frameTimes.length, 45);
  } finally { performance.now = realNow; }
});
