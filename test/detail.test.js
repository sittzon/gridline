// CPU detail levels (public/js/detail.js): rates in Hz, each level no richer than the one before
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CPU_LEVELS, CpuDetail, soldierPoseDue } from '../public/js/detail.js';

test('cpu detail: each level does no more work than the one before', () => {
  const hz = (v) => (v > 0 ? v : 1000);   // 0 = every frame
  for (let i = 1; i < CPU_LEVELS.length; i++) {
    const a = CPU_LEVELS[i - 1], b = CPU_LEVELS[i];
    for (const k of ['near', 'mid']) assert.ok(b.anim[k] <= a.anim[k], `C${i} ${k}`);
    for (const k of ['midHz', 'farHz', 'outHz']) assert.ok(hz(b.anim[k]) <= hz(a.anim[k]), `C${i} ${k}`);
    for (const k of ['fullRigs', 'shadowCast', 'ambient', 'budget', 'lodK', 'dressK']) assert.ok(b[k] <= a[k], `C${i} ${k}`);
    assert.ok(hz(b.miniHz) <= hz(a.miniHz), `C${i} miniHz`);
  }
});

test('cpu detail: C0 animates everything every frame, C3 keeps the touch rates', () => {
  const d = new CpuDetail(0);
  for (const [dist, seen] of [[5, true], [80, true], [40, false]]) assert.equal(d.animInterval(dist, seen, 99), 0);
  d.set(3);
  assert.equal(d.animInterval(10, true, 0), 0, 'near: every frame');
  assert.equal(d.animInterval(20, true, 0), 1 / 15);
  assert.equal(d.animInterval(60, true, 0), 1 / 7.5);
  assert.equal(d.animInterval(20, false, 0), 1 / 7.5, 'out of view');
  d.set(4);
  assert.equal(d.animInterval(10, true, 6), 1 / 15, 'past the six nearest full rigs');
  assert.equal(d.set(9), 5, 'clamped');
});

test('cpu detail: a rate in Hz holds whatever the frame rate', () => {
  for (const fps of [30, 60, 120]) {
    const d = new CpuDetail(0);
    let runs = 0;
    for (let i = 0; i < fps * 10; i++) if (d.due('x', 15, 1 / fps)) runs++;
    assert.ok(Math.abs(runs / 10 - 15) <= 0.5, `${fps} fps: ${runs / 10} Hz`);
  }
  assert.ok(new CpuDetail().due('y', 0, 1 / 60), 'every frame');
});

test('soldier poses keep their update phases after a shared spawn', () => {
  const soldiers = Array.from({ length: 24 }, (_, i) => ({ posePhase: ((i + 1) * 0.37) % 1, updates: 0 }));
  for (let frame = 0; frame < 150; frame++) {
    const updates = soldiers.filter((s) => soldierPoseDue(s, frame / 30, 1 / 5));
    for (const s of updates) s.updates++;
    if (frame === 0) assert.equal(updates.length, 0); // the caller renders missing poses immediately
    else assert.ok(updates.length <= 5, `${updates.length} pose updates on frame ${frame}`);
  }
  assert.ok(soldiers.every((s) => s.updates >= 24 && s.updates <= 25));
});

test('soldier poses skip missed updates and switch between full and reduced rates', () => {
  const s = { posePhase: 0.25 };
  assert.equal(soldierPoseDue(s, 1, 0.2), false);
  assert.equal(soldierPoseDue(s, 1.02, 0.2), false);
  assert.equal(soldierPoseDue(s, 1.37, 0.2), true);
  assert.equal(soldierPoseDue(s, 1.37, 0.2), false);
  assert.equal(soldierPoseDue(s, 1.4, 0.2), false);
  assert.equal(soldierPoseDue(s, 1.41, 0), true);
  assert.equal(soldierPoseDue(s, 1.42, 0), true);
  assert.equal(soldierPoseDue(s, 1.43, 0.2), false);
  assert.equal(soldierPoseDue(s, 1.45, 0.2), true);
});
