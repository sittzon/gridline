// The quality governor (engine/quality/) on modelled devices (sim.js) and recorded traces
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { QualityGovernor, Pacer, Meter, deviceProfile, TraceRecorder, replay } from '../quality/index.js';
import { play, governorController } from '../quality/sim.js';

const clock = { now: 0 };
const gov = (o = {}) => new QualityGovernor({ cpuLevels: 5, now: () => clock.now, ...o });
const run = (D, G, secs = 120, watch) => { clock.now = 0; return play(D, governorController(G, clock), { secs, clock, watch }); };
// a phone that has to give up some effects to hold 60
const phone = { cls: 'phone', hz: 60, out: 0.5, cpu: () => 7, gpu: (s, e) => 6 + 15 * s * s - 0.6 * e };

test('pacer: tiers are 60, 40 and 30 on a display that shows 60, divisors below it; a busy thread does not hide a 120 Hz display', () => {
  const p = new Pacer();
  assert.deepEqual(p.tiers().map(Math.round), [60, 40, 30]);
  let t = 0;
  for (let i = 0; i < 180; i++) { t += i % 2 ? 1000 / 60 : 1000 / 40; p.tick(t); }   // 16.7 and 25 ms: two and three refreshes
  assert.equal(Math.round(1000 / p.vsync), 120);
  assert.deepEqual(p.tiers().map(Math.round), [60, 40, 30]);
  for (const hz of [90, 72, 144]) assert.deepEqual(new Pacer({ vsync: 1000 / hz }).tiers().map(Math.round), [60, 40, 30], `${hz} Hz: never 45, 36 or 48`);
  assert.deepEqual(new Pacer({ vsync: 1000 / 50 }).tiers().map(Math.round), [50], 'a 50 Hz display');
  assert.deepEqual(new Pacer({ uneven: false }).tiers().map(Math.round), [60, 30], 'a phone on 60 Hz: the even tiers');
  assert.deepEqual(new Pacer({ uneven: false, vsync: 1000 / 120 }).tiers().map(Math.round), [60, 40, 30], 'a phone on 120 Hz');
  p.limit = 1000 / 30;
  assert.deepEqual(p.tiers().map(Math.round), [30], 'an outside limit');
});

test('pacer: one jittery fast window is not taken as the refresh, and a 60 Hz display read as 90 Hz comes back', () => {
  const p = new Pacer();
  let t = 0;
  for (let i = 0; i < 60; i++) { t += i % 2 ? 1000 / 90 : 2000 / 90; p.tick(t); }   // one window of 11 / 22 ms
  for (let i = 0; i < 120; i++) { t += 1000 / 60; p.tick(t); }
  assert.equal(Math.round(1000 / p.vsync), 60);
  const q = new Pacer({ vsync: 1000 / 90 });   // (as Safari's timestamps once had it)
  t = 0;
  for (let i = 0; i < 60 * 3; i++) { t += 1000 / 60 + (i % 3 - 1) * 0.3; q.tick(t); }
  assert.equal(Math.round(1000 / q.vsync), 60);
});

test('meter: 40 fps on 60 Hz alternating one and two refreshes is on time; every frame two refreshes is late', () => {
  const V = 1000 / 60, slot = 25;
  const m = new Meter({ windowMs: 0, minFrames: 1 });
  for (let i = 0; i < 40; i++) m.push(i, i % 2 ? V : 2 * V, 3);
  assert.equal(m.take(1000, slot, V).late, 0);
  for (let i = 0; i < 40; i++) m.push(i, 2 * V, 3);
  assert.ok(m.take(2000, slot, V).miss);
  for (let i = 0; i < 40; i++) m.push(i, V, 3);   // and 60 fps on 60 Hz as before
  assert.equal(m.take(3000, V, V).late, 0);
});

test('pacer: a jittery 120 Hz display reads as 120 Hz and keeps 60 fps; a refresh read a hair fast still offers 60', () => {
  // the intervals a ProMotion display gave in a browser: mostly 8.0-8.5 ms, a tail either side (the low quarter: 7.9 ms)
  const J = [8.3, 8.4, 8.3, 8.2, 8.0, 7.9, 8.4, 8.3, 10.2, 8.1, 6.7, 9.6, 8.5, 8.3, 7.3, 8.4, 6.9, 8.3, 10.0, 8.4];
  const p = new Pacer();
  let t = 0;
  for (let i = 0; i < 240; i++) { t += J[i % J.length]; p.tick(t); }
  assert.equal(Math.round(1000 / p.vsync), 120);
  assert.deepEqual(p.tiers().map(Math.round), [60, 40, 30]);
  const q = new Pacer({ vsync: 7.9 });   // (as it was measured before: 126.6 Hz, whose divisors are 63, 42 and 32)
  assert.equal(Math.round(q.tiers()[0]), 60, 'the cap, not 42');
});

test('pacer: a 120 Hz display once read as 240 Hz comes back to 120 Hz; a busy thread on a 240 Hz one keeps it', () => {
  const p = new Pacer({ vsync: 1000 / 240 });   // (a burst of quick callbacks was taken as the refresh)
  let t = 0;
  const steady = [8.3, 8.4, 8.3, 8.2, 8.3, 8.4, 8.3, 8.5, 8.3, 8.1];   // the intervals the display then gave
  for (let i = 0; i < 60 * 9; i++) { t += steady[i % steady.length]; p.tick(t); }
  assert.equal(Math.round(1000 / p.vsync), 120);
  assert.deepEqual(p.tiers().map(Math.round), [60, 40, 30]);
  const b = new Pacer({ vsync: 1000 / 240 });   // a real 240 Hz display, the thread busy for 2 or 3 refreshes a frame
  t = 0;
  for (let i = 0; i < 60 * 9; i++) { t += (i % 3 ? 2 : 3) * (1000 / 240); b.tick(t); }
  assert.equal(Math.round(1000 / b.vsync), 240);
});

test('governor: settles, and an isolated hitch changes nothing', () => {
  clock.now = 0; const calm = run(phone, gov({ device: 'phone' }));
  let next = 2;
  const h = run({ ...phone, cpu: (e, t) => { if (t >= next) { next += 2; return 70; } return 7; } }, gov({ device: 'phone' }));
  assert.ok(calm.fps > 58, `holds 60 (${calm.fps})`);
  assert.ok(calm.changesPerMin <= 3, `settled (${calm.changesPerMin}/min)`);
  assert.deepEqual([h.scale, h.effect, h.cpu], [calm.scale, calm.effect, calm.cpu]);
});

test('governor: an outside 30 fps limit is probed, taken as the pace, and costs no quality', () => {
  let ext = null;
  const G = gov({ device: 'phone', onExternal: (f) => { ext = f; } });
  const calm = run(phone, gov({ device: 'phone' }));
  const o = run({ ...phone, hzAt: (t) => (t < 40 ? 60 : 30) }, G);
  assert.equal(ext, 30);
  assert.equal(Math.round(G.fps), 30);
  assert.ok(o.scale >= calm.scale - 0.02 && o.effect <= calm.effect + 0.1, `${o.scale}/${o.effect} vs ${calm.scale}/${calm.effect}`);
});

test('governor: severe overload is relieved within 2 s', () => {
  let relieved = null, win = [], t0 = 30;
  run({ ...phone, gpu: (s, e, t) => phone.gpu(s, e) * (t >= 30 ? 3 : 1) }, gov({ device: 'phone' }), 60, (t, v, dt) => {
    if (t < 30 || relieved !== null) return;
    win.push(dt); if (t - t0 < 0.5) return;
    t0 = t; if (win.filter((d) => d > 24).length / win.length < 0.22) relieved = t - 30; win = [];
  });
  assert.ok(relieved !== null && relieved <= 2, `relieved after ${relieved} s`);
});

test('governor: CPU-bound moves the CPU level, never the resolution', () => {
  const G = gov({ device: 'phone' });
  const o = run({ ...phone, cpu: () => 19, gpu: () => 4 }, G);
  assert.ok(o.fps > 57, `60 held by the CPU levels (${o.fps})`);
  assert.ok(o.cpu >= 2, `C${o.cpu}`);
  assert.equal(o.scale, 1);
});

test('governor: pinned tracks never move', () => {
  const G = gov({ device: 'desktop', pins: () => ({ fps: 30, gpu: 0 }) });
  run({ ...phone, cls: 'desktop', gpu: () => 40 }, G, 30);
  assert.equal(Math.round(G.fps), 30);
  assert.equal(G.g, 0);
});

test('governor: held frames are not judged', () => {
  const G = gov({ device: 'phone' }), g0 = G.g;
  clock.now = 0;
  for (let i = 0; i < 600; i++) { clock.now += 50; G.tick(clock.now); G.frame(50, 2, { hold: true }); }
  assert.equal(G.g, g0);
});

test('governor: the settled state is saved and the next session starts a step below it', () => {
  const store = new Map(), storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  const profile = deviceProfile({ storage, id: 'phone|test gpu' });
  const G = gov({ device: 'phone', profile });
  run(phone, G, 120);
  const saved = profile.load();
  assert.ok(saved && saved.fps === 60, JSON.stringify(saved));
  const H = gov({ device: 'phone', profile });
  assert.equal(H.g, Math.min(H.P.steps.length - 1, saved.gpu + 1));
});

test('trace: a recorded session replays to the same decisions', () => {
  const G = gov({ device: 'phone' }), rec = new TraceRecorder();
  rec.start('phone'); clock.now = 0;
  const ctl = governorController(G, clock);
  play(phone, { ...ctl, tick: (now) => { rec.tick(now); G.tick(now); }, frame: (dt, w) => { rec.frame(clock.now, dt, w); G.frame(dt, w); } }, { secs: 40, clock });
  const R = replay(rec.stop(), { cpuLevels: 5 });
  assert.ok(G.log.length > 2);
  assert.deepEqual(R.log.map((l) => [l.what, l.gpu, l.cpu, l.fps]), G.log.map((l) => [l.what, l.gpu, l.cpu, l.fps]));
});
