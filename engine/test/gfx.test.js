// The engine's rendering helpers that need no GPU: frustum planes and sphere tests, the static cell index, the
// resolution budget, and the adaptive-quality controller (driven with made-up frame times).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mat4 } from '../core/math.js';
import { extractPlanes, sphereVisible, buildCells, cullCells } from '../gfx/cull.js';
import { renderSize, resScale } from '../gfx/device.js';
import { AdaptiveQuality, snapRefresh } from '../gfx/adaptive.js';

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

// a controller on a fake renderer and clock; frames(ms) feeds one frame of that interval, at 2 ms of work
function rig(opts = {}) {
  let now = 0;
  const r = { dynScale: 1, relief: 0, q: {}, setRelief(l) { l = Math.max(0, Math.min(8, l)); if (l === this.relief) return false; this.relief = l; return true; } };
  const aq = new AdaptiveQuality({ target: () => r, auto: () => true, fixedScale: () => 1, capSetting: () => 60, ...opts });
  const clock = { get now() { return now; } };
  const frame = (ms, work = 2) => { now += ms; aq.tick(now); aq.update(ms / 1000, work); };
  return { r, aq, clock, frame, advance: (ms) => { now += ms; } };
}
function withClock(fn) {
  const realNow = performance.now;
  try { return fn((c) => { performance.now = () => c.now; }); } finally { performance.now = realNow; }
}

test('adaptive quality: an isolated hitch is not load', () => withClock((use) => {
  for (const [cap, every] of [[30, 2], [30, 5], [60, 2]]) {
    const t = rig({ capSetting: () => cap }); use(t.clock); t.aq.reset();
    const iv = 1000 / cap;
    for (let i = 0; i < cap * 300; i++) t.frame(i % Math.round(cap * every) === 0 ? iv * 2.4 : iv);
    assert.ok(t.r.dynScale > 0.99 && t.r.relief === 0, `cap ${cap}, a hitch every ${every} s: full quality (${t.r.dynScale.toFixed(2)} / ${t.r.relief})`);
  }
}));

test('adaptive quality: a few late frames in every window are pressure', () => withClock((use) => {
  const t = rig(); use(t.clock); t.aq.reset();
  for (let i = 0; i < 60 * 30; i++) t.frame(i % 12 === 0 ? 33.3 : 16.7);   // one in twelve frames a refresh late: the mean is only 4% over
  assert.ok(t.r.dynScale < 1 || t.r.relief > 0, 'it acted');
}));

test('adaptive quality: a cap the refresh does not divide is not pressure', () => withClock((use) => {
  const t = rig({ capSetting: () => 40 }); use(t.clock); t.aq.reset();
  for (let i = 0; i < 40 * 120; i++) t.frame(i % 3 === 2 ? 33.3 : 16.7);   // 40 fps on 60 Hz: two refreshes, then one
  assert.ok(t.r.dynScale > 0.99 && t.r.relief === 0, `full quality (${t.r.dynScale.toFixed(2)} / ${t.r.relief})`);
}));

test('adaptive quality: an outside 30 fps limit is found, not fought, and lifts', () => withClock((use) => {
  let found = null;
  const t = rig({ onExternal: (f) => { found = f; } }); use(t.clock); t.aq.reset();
  for (let i = 0; i < 60 * 10; i++) t.frame(1000 / 60);
  for (let i = 0; i < 30 * 120; i++) t.frame(1000 / 30);   // power saving: every frame 33 ms whatever the resolution
  assert.equal(found, 30, 'reported');
  assert.ok(Math.abs(t.aq.ext - 1 / 30) < 1e-3, 'taken as the goal');
  assert.ok(t.r.dynScale > 0.99 && t.r.relief === 0, `quality kept (${t.r.dynScale.toFixed(2)} / ${t.r.relief})`);
  for (let i = 0; i < 60 * 5; i++) t.frame(1000 / 60);
  assert.equal(t.aq.ext, 0, 'gone when frames come faster');
  assert.equal(found, 0);
}));

test('adaptive quality: a slow GPU at a steady 30 is not mistaken for an outside limit', () => withClock((use) => {
  const t = rig(); use(t.clock); t.aq.reset();
  // GPU-bound: 33 ms at full resolution, a refresh at 60% and below
  for (let i = 0; i < 2000; i++) t.frame(t.r.dynScale > 0.8 ? 1000 / 30 : 1000 / 60);
  assert.equal(t.aq.ext, 0);
  assert.ok(t.r.dynScale <= 0.8, `resolution came down (${t.r.dynScale.toFixed(2)})`);
}));

test('adaptive quality: the refresh estimate snaps to a common rate and corrects upward', () => withClock((use) => {
  assert.equal(snapRefresh(8.2), 1000 / 120);
  assert.equal(snapRefresh(16.9), 1000 / 60);
  assert.equal(snapRefresh(12.5), 12.5, 'no common rate near: as measured');
  assert.equal(snapRefresh(13.5), 1000 / 75, 'the nearest: 75 Hz, not 72');
  const t = rig(); use(t.clock); t.aq.reset();
  t.aq.vsync = 7.6;   // an estimate taken too low at page load
  for (let i = 0; i < 600; i++) t.frame(1000 / 120 + (i % 5 - 2) * 0.2);
  assert.equal(t.aq.vsync, 1000 / 120);
}));

test('adaptive quality: the fallback works everywhere and picks an even divisor of the refresh', () => withClock((use) => {
  for (const [hz, want] of [[60, 30], [120, 40], [144, 48], [90, 45]]) {
    const t = rig({ fallback: { when: () => true, after: 15000 } }); use(t.clock); t.aq.reset();
    t.aq.vsync = 1000 / hz;
    for (let i = 0; i < 1500; i++) t.frame(25, 22);   // 40 fps of CPU work: no scale or effect makes 60
    assert.equal(t.aq.cap(), want, `${hz} Hz`);
  }
}));
