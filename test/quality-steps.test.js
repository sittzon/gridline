// Gridline's GPU steps for the quality governor (public/js/quality-steps.js): no step is a no-op, the policy's
// indexes are in range, and resolution never rises going down the list
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { LEAN, FLOOR, CLUMPS } from '../public/js/grass.js';
import { GPU_STEPS, gpuStepsFor, uselessSteps, estimateFrame, atLeast, PHONE_60, Sixty, SIXTY } from '../public/js/quality-steps.js';

// the renderer's preset and relief tables, taken from its source (it only loads in a browser)
const src = fs.readFileSync(new URL('../public/js/renderer.js', import.meta.url), 'utf8');
const grab = (re) => src.match(re)[0].replace(/^export /, '');
const { QUALITY, withRelief, reliefTable } = new Function(`${grab(/export const QUALITY = \{[\s\S]*?\n\};/)}\n${grab(/export const RELIEF = \[[\s\S]*?\n\];/)}\nconst deviceClass = () => 'desktop';\n${grab(/export const RELIEF_TOUCH = \[[\s\S]*?\n\];/)}\n${grab(/export const reliefTable = .*/)}\n${grab(/export function withRelief[\s\S]*?\n}\n/)}\nreturn { QUALITY, withRelief, reliefTable };`)();

const intelRenderer = 'ANGLE (Intel, Intel(R) Graphics (0x00007D45) Direct3D11 vs_5_0 ps_5_0, D3D11)';
const intelDesktop = gpuStepsFor('desktop', intelRenderer);

for (const [cls, P] of Object.entries({ ...GPU_STEPS, intelDesktop })) {
  const table = reliefTable(cls in GPU_STEPS ? cls : 'desktop');
  test(`quality steps (${cls}): every step changes something, the list only gets lighter`, () => {
    const look = ([res, preset, relief, terrainLite, up = 0]) => JSON.stringify({ ...withRelief(QUALITY[preset], relief, terrainLite, table), res, up });
    for (let i = 1; i < P.steps.length; i++) {
      assert.notEqual(look(P.steps[i]), look(P.steps[i - 1]), `step ${i} is the same as ${i - 1}`);
      assert.ok(P.steps[i][0] <= P.steps[i - 1][0], `step ${i} renders more pixels than ${i - 1}`);
    }
    for (const k of ['keep', 'trial', 'start']) assert.ok(P[k] >= 0 && P[k] < P.steps.length, k);
    assert.ok(P.trial <= P.keep && P.start <= P.keep);
  });

  test(`quality steps (${cls}): Auto can select each lite shader at a fixed resolution`, () => {
    const effects = P.steps.map(([, preset, relief, terrainLite]) => withRelief(QUALITY[preset], relief, terrainLite, table));
    assert.ok(!effects[0].compositeLite && !effects[0].terrainLite);
    assert.ok(effects.every((q) => !q.compositeLite || q.terrainLite), 'keep sharpening until at least the lite terrain step');
    for (const shader of ['compositeLite', 'terrainLite']) {
      const firstLite = effects.findIndex((q) => q[shader]);
      assert.ok(firstLite > 0 && firstLite <= (P.floor ?? P.keep), shader);
      assert.ok(effects.slice(firstLite).every((q) => q[shader]), shader);
      assert.equal(P.steps[firstLite][0], P.steps[firstLite - 1][0], shader);
    }
  });
}

const nvidia = 'ANGLE (NVIDIA, NVIDIA GeForce GTX 1080 (0x00001B80) Direct3D11 vs_5_0 ps_5_0, D3D11)';
for (const [name, P] of Object.entries({ 'a Mac': GPU_STEPS.desktop, Windows: gpuStepsFor('desktop', nvidia), 'Intel graphics': intelDesktop })) {
  test(`a desktop's order (${name}): a middling size, medium, 60 fps, high, full size - and at the least low at a middling size at 30`, () => {
    const at60 = P.steps.slice(0, P.keep + 1), last = at60.at(-1), floor = P.steps[P.floor];
    assert.equal(last[1], 'medium', 'medium is the least for 60 fps'); assert.ok(last[0] >= 0.66);
    assert.deepEqual([...new Set(at60.map((q) => q[1]))], ['high', 'medium'], 'high above medium');
    const high = at60.findLastIndex((q) => q[1] === 'high');
    assert.ok(at60[high][0] <= 0.75, 'high at the middling size before any more pixels');
    assert.ok(at60.slice(high).every((q) => q[0] <= 0.75)); assert.equal(P.steps[0].slice(0, 3).join(' '), '1 high 0');
    assert.equal(floor[1], 'low'); assert.ok(floor[0] >= 0.66, 'no fewer pixels than the middling size at 30 fps'); assert.ok(P.enough > 0 && P.floor > P.keep);
    assert.ok(P.steps.length > P.floor + 1, 'a machine that can\'t hold that either goes further');
  });
  test(`a desktop's order (${name}): one effect or two at a time, and no buffer made again between high at the middling size and the last step at 60 fps`, () => {
    const looks = P.steps.map(([sc, preset, relief, lite, up]) => ({ sc, up: up || 0, preset, relief, q: withRelief(QUALITY[preset], relief, lite) }));
    const from = looks.findLastIndex((l) => l.preset === 'high');
    for (let i = from + 1; i <= P.keep; i++) for (const k of ['msaa', 'shadow']) assert.equal(looks[i].q[k], looks[from].q[k], `step ${i}: ${k}`);
    assert.ok(looks.slice(from, P.keep + 1).every((l) => !l.up && !l.q.msaa), 'neither MSAA nor TAA there');
    for (let i = from + 2; i < P.keep; i++) assert.ok(looks[i].relief === looks[i - 1].relief + 1 || looks[i].sc < looks[i - 1].sc, `step ${i}`);
  });
}
test('where a program drawn into two pictures is built at the draw (Windows), no step has TAA; elsewhere only full size does', () => {
  for (const g of [nvidia, intelRenderer, 'ANGLE (AMD, AMD Radeon RX 7800 XT (0x0000747E) Direct3D11 vs_5_0 ps_5_0, D3D11)']) assert.ok(gpuStepsFor('desktop', g).steps.every((st) => !st[4]), g);
  assert.ok(GPU_STEPS.desktop.steps.every((st) => !st[4] || st[0] === 1));
  assert.ok(intelDesktop.start > gpuStepsFor('desktop', nvidia).start, 'integrated graphics start further down');
  assert.deepEqual(gpuStepsFor('desktop', 'ANGLE (Intel, Intel Arc A770 Graphics Direct3D11)'), gpuStepsFor('desktop', nvidia));
  for (const g of ['ANGLE (Apple, ANGLE Metal Renderer: Apple M1 Pro)', 'ANGLE (Intel, Intel Iris OpenGL)', '']) assert.equal(gpuStepsFor('desktop', g), GPU_STEPS.desktop);
  assert.equal(gpuStepsFor('phone', intelRenderer), GPU_STEPS.phone);
});

test('desktop Auto gives up pixels under TAA before any effect, and MSAA only at the top', () => {
  const P = GPU_STEPS.desktop, effects = ([, preset, relief, lite]) => withRelief(QUALITY[preset], relief, lite), up = P.steps.map((st) => st[4] || 0);
  assert.equal(up[0], 0); assert.equal(P.steps[0][2], 0);
  const taa = up.map((u, i) => (u ? i : -1)).filter((i) => i >= 0);
  assert.deepEqual(taa, taa.map((_, i) => i + 1), 'TAA from the second step on, in one run (each change of it reallocates the targets)');
  const half = up.indexOf(1.5);   // drawn at 1/1.5 a side with the preset whole
  assert.deepEqual(effects(P.steps[half]), QUALITY.high); assert.equal(P.steps[half][0], 1);
  assert.ok(effects(P.steps[P.start]).ao && effects(P.steps[P.start]).grassNear, 'a first run starts with the occlusion and the dense grass');
  for (const st of P.steps.filter((q) => q[4])) assert.ok(st[0] / st[4] >= 0.5, `${st}: under half a side TAA's own cost buys more as pixels`);
  for (const cls of ['phone', 'tablet']) assert.ok(GPU_STEPS[cls].steps.every((st) => !st[4]), cls);
});

test('steps a device measured no cheaper are left out, over its views and runs', () => {
  // an iPhone's two full benchmarks (town, field; ms per frame, the phone list's steps in order): the four lowest steps
  // came out at 9-11 ms, and which was dearest changed from run to run
  const defs = GPU_STEPS.tablet.steps.map((st) => st.join(' '));   // (the phone's list before its two top steps)
  const table = (ms) => ms.map((frame, i) => ({ def: defs[i], frame }));
  const run1 = [table([18.4, 15.2, 13.2, 11.0, 10.7, 10.3, 10.0, 10.7, 10.9, 8.8]), table([25.4, 18.9, 17.7, 14.2, 13.3, 11.2, 10.0, 10.7, 10.9, 9.6])];
  const run2 = [table([19.6, 15.7, 14.1, 11.6, 11.2, 9.6, 10.4, 10.8, 8.1, 10.1]), table([25.8, 19.0, 18.0, 14.2, 13.4, 11.1, 8.8, 8.5, 10.1, 11.0])];
  assert.deepEqual(uselessSteps([...run1, ...run2]), [defs[4], defs[7], defs[8], defs[9]]);
  // a step is set against the cheapest better step that stays, not only the one above it
  assert.deepEqual(uselessSteps([table([20, 16, 12, 12.5, 12.2, 11.9, 9, 8, 7, 6])]), [defs[3], defs[4], defs[5]]);
  // every step paying: none left out; the first never; nothing measured: nothing
  assert.deepEqual(uselessSteps([table([20, 18, 16, 14, 12, 10, 9, 8, 7, 6])]), []);
  assert.deepEqual(uselessSteps([table([10, 30, 30, 30, 30, 30, 30, 30, 30, 30])]), defs.slice(1));
  assert.deepEqual(uselessSteps([]), []);
});

test('a frame measured at one step tells what another takes, by its pixels and its effects', () => {
  const probe = { ms: 24, px: 1907 * 881, preset: 'low', relief: 7 };   // (an iPhone 12 mini's, on the deploy screen)
  const at = (step, w, h) => estimateFrame(probe, step, w * h), near = (v, want, by) => assert.ok(Math.abs(v - want) < by, `${v} for ${want}`);
  near(at([1.35, 'low', 7], 1907, 881), 24, 0.01);
  near(at([0.8625, 'low', 7], 1218, 563), 13, 1.5);    // (and what it measured at the others)
  near(at([1, 'low', 7], 1413, 652), 17, 2);
  near(at([0.8625, 'medium', 0], 1218, 563), 30, 2.5);
  for (let i = 1; i <= 8; i++) assert.ok(at([1, 'medium', i], 1413, 652) <= at([1, 'medium', i - 1], 1413, 652), `medium ${i}`);
  assert.equal(at([1, 'high', 0], 1413, 652), null);
  assert.equal(estimateFrame(null, [1, 'low', 7], 1), null);
});

test('a phone gets medium at a middling size before any more pixels, and its grass and occlusion before its multisampling', () => {
  const P = GPU_STEPS.phone, touch = ([, preset, relief]) => withRelief(QUALITY[preset], relief, false, reliefTable('phone'));
  const at = P.steps.filter((s) => s[0] === 0.8625).map(touch);
  assert.ok(P.steps.every((s) => s[0] <= 1.04));
  const last = (f) => at.findLastIndex(f);
  assert.ok(last((q) => q.msaa > 0) < last((q) => q.ao) && last((q) => q.ao) < last((q) => q.grassNear > 0), 'multisampling, occlusion, then the dense grass');
  assert.equal(P.steps[P.keep][0], 0.8625, 'no fewer pixels for the sake of 60 fps');
});

test('a quality step leaves the frame just drawn alone: its size follows as the next one starts', async () => {
  // (the governor steps after a frame; resized there, the player saw that frame at the new step's scale for a refresh)
  const { registerHooks } = await import('node:module'), root = new URL('..', import.meta.url);
  const hooks = registerHooks({ resolve: (q, c, next) => next(/^\/(fieldkit|shared)\//.test(q) ? new URL('.' + q, root).href : q, c) });   // (the browser's absolute imports)
  const { Renderer } = await import('../public/js/renderer.js').finally(() => hooks.deregister());
  const r = Object.assign(Object.create(Renderer.prototype), { qualityName: 'high', postFx: { aa: 'both' }, withPost: (q) => q, createShadowMap() {} });
  let resized = 0; r.resize = () => { resized++; };
  assert.ok(r.setStep('high', 0)); const full = r.q.msaa;
  assert.ok(r.setStep('high', 4)); assert.notEqual(r.q.msaa, full, 'a step that switches MSAA');
  assert.equal(resized, 0);
  const src = fs.readFileSync(new URL('../public/js/renderer.js', import.meta.url), 'utf8');
  assert.match(src, /this\.usePresetFor\([^\n]*\);\n\s*this\.resize\(\);/, 'render() sizes its targets itself, after the preset is settled');
});

test('the last pass and whatever copies the picture go by the output size, whether TAA runs this frame or not', () => {
  // over the overviews (the match list, the deploy map) TAA rests while the canvas stays laid out for its upscale: drawn
  // at the scene's size there, the picture covered the lower left two thirds of the window, black round it
  assert.match(src, /bindFramebuffer\(gl\.FRAMEBUFFER, null\);\n\s*const ow = this\.ow, oh = this\.oh;[^\n]*\n\s*gl\.viewport\(0, 0, ow, oh\);/);
  const main = fs.readFileSync(new URL('../public/js/main.js', import.meta.url), 'utf8');
  assert.doesNotMatch(main, /drawImage\(canvas, 0, canvas\.height - renderer\.h\b/);
});

test('the least a frame can take at another step: more pixels cost, heavier effects are not guessed, lighter ones save a little', () => {
  const seen = { ms: 22, px: 1184 * 642, preset: 'high', relief: 6 }, px = 1337 * 725;
  assert.equal(atLeast(seen, [0.62, 'high', 6], seen.px), 22);
  assert.ok(atLeast(seen, [0.7, 'high', 4], px) > 22 && atLeast(seen, [0.7, 'high', 4], px) < 27);
  const light = atLeast(seen, [0.5, 'low', 8], 764 * 414);
  assert.ok(light > 8 && light < 15, `${light}`);
  assert.ok(atLeast(seen, [0.7, 'high', 5], px) > 1000 / 60 * 0.85, 'a laptop at 22 ms isn’t tried at 60');
});

test('waiting on a slow graphics card is not taken for the page\'s own work, a heavier view is', async () => {
  const { DrawWait } = await import('../public/js/quality-steps.js'), W = new DrawWait(), frames = (n, work, draw) => { let own = 0; for (let i = 0; i < n; i++) { const j = Math.sin(i * 1.7) * 0.4; own += W.take(work + j, draw + j) / n; } return own; };
  assert.ok(Math.abs(frames(600, 8, 3.9) - 8) < 0.05, 'as it is while nothing waits');
  const slow = frames(600, 19.9, 15.8); assert.ok(slow < 12, `the card at half its clock: ${slow.toFixed(1)} of 19.9 ms its own, well within a 60 fps slot`);
  assert.ok(Math.abs(frames(300, 8, 3.9) - 8) < 0.2, 'and as before once it is back');
  assert.ok(Math.abs(frames(300, 11, 5.6) - 11) < 0.3, 'a town seen from a field: its own work');
  assert.ok(Math.abs(frames(300, 16, 4) - 16) < 0.05, 'a slow page is the page');
  assert.ok(Math.abs(frames(600, 24, 11.7) - 24) < 0.3, 'a processor slowed three times over is slow at all of it: its own work');
  assert.equal(new DrawWait().take(9, 0), 9);
});

test('what a chip takes with time to spare is not taken for what it can do: Auto is soon back at 60 fps after a rough patch', async () => {
  const { GpuSeen, gpuStepsFor, atLeast } = await import('../public/js/quality-steps.js'), { QualityGovernor } = await import('../fieldkit/quality/governor.js');
  const step = [0.66, 'medium', 5], px = 1267 * 680, S = new GpuSeen();
  assert.equal(S.least(step, px, 0), null);
  S.note(26, step, px, 30, 1000); assert.equal(S.least(step, px, 2000), 13, 'a frame of 26 ms at 30 fps leaves room: the chip may be resting');
  S.note(32, step, px, 30, 3000); assert.equal(S.least(step, px, 4000), 32, 'one that fills the slot is what it can do');
  S.note(12, step, px, 60, 5000); assert.equal(S.least(step, px, 6000), 6); assert.equal(S.least(step, px, 400000), null, 'forgotten after some minutes');
  // a laptop's built-in graphics as its telemetry had it (13 ms at 60 fps, 25 at 30): the clock follows the load, ten seconds of something else taking the chip at two minutes
  const P = gpuStepsFor('desktop', 'ANGLE (Intel, Intel(R) Graphics (0x00007D45) Direct3D11 vs_5_0 ps_5_0, D3D11)'), size = ([s]) => 1920 * 1031 * s * s, V = 1000 / 60, seen = new GpuSeen(), out = [];
  let seed = 5, now = 0, clock = 1, busy = 0, win = 0, free = 0, last = 0, smooth = 0, G = null; const R = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  G = new QualityGovernor({ policy: P, cpuLevels: 5, now: () => now, gpuFrame: (i) => (G.P.steps[i] ? seen.least(G.P.steps[i], size(G.P.steps[i]), now) : null) });
  for (let next = 0; next < 300000;) {
    now = next; G.tick(now); let end = now;
    if (G.shouldDraw(now)) {
      const st = G.P.steps[G.g], light = atLeast({ ms: 11.5, px: 1344 * 722, preset: 'high', relief: 4 }, st, size(st)), ms = light * (0.9 + 0.2 * R()) * (now > 120000 && now < 130000 ? 2.6 : 1) / clock, dt = now - last;
      last = now; end = now + 5; free = Math.max(free, now + 1.5) + ms; busy += ms; smooth = smooth ? smooth + (ms - smooth) * 0.05 : ms; seen.note(smooth, st, size(st), G.fps, now); G.frame(dt, 5); out.push([now, G.fps, clock]);
    }
    if (now - win > 100) { const use = Math.min(1, busy / (now - win)); busy = 0; win = now; clock = Math.min(1, Math.max(0.3, clock * (use > 0.92 ? 1.25 : 1 + (use / 0.82 - 1) * 0.35))); }
    next = (Math.floor(Math.max(end, free - V, now + 0.2) / V + 1e-7) + 1) * V;
  }
  const at = (from, to) => { const q = out.filter(([t]) => t > from * 1000 && t < to * 1000); return q.length / (to - from); };
  assert.ok(at(60, 120) > 57, `60 fps before it (${at(60, 120).toFixed(1)})`);
  assert.ok(out.some(([t, fps]) => t > 120000 && t < 135000 && fps < 40), 'down to 30 while it lasts');
  assert.ok(Math.min(...out.filter(([, fps]) => fps < 40).map((q) => q[2])) < 0.75, 'where the clock goes down with it');
  assert.ok(at(150, 210) > 55, `and back within twenty seconds (${at(150, 210).toFixed(1)} fps; it had been five minutes)`);
});

test('Auto draws the simple ground on phones and on Intel graphics, whatever draws for them, nowhere else', async () => {
  const { simpleGroundFor } = await import('../public/js/quality-steps.js');
  assert.ok(simpleGroundFor('phone', 'Apple GPU') && simpleGroundFor('desktop', intelRenderer) && simpleGroundFor('desktop', 'ANGLE (Intel, Intel Iris OpenGL)'));
  for (const [cls, gpu] of [['tablet', 'Apple GPU'], ['desktop', nvidia], ['desktop', ''], ['desktop', 'ANGLE (Apple, ANGLE Metal Renderer: Apple M1 Pro)'], ['desktop', 'ANGLE (Intel, Intel Arc A770 Graphics Direct3D11)']]) assert.ok(!simpleGroundFor(cls, gpu), `${cls} ${gpu}`);
  // its frame is reckoned cheaper where the ground was drawn in full before, and no different where it never was
  const probe = { ms: 12, px: 1218 * 563, preset: 'low', relief: 7 }, px = probe.px;
  assert.ok(estimateFrame(probe, [1, 'medium', 0], px, true) < estimateFrame(probe, [1, 'medium', 0], px));
  assert.equal(estimateFrame(probe, [1, 'medium', 5], px, true), estimateFrame(probe, [1, 'medium', 5], px));
});

test("a phone's 60 fps list: its own lightest level, which no other list uses, and nothing left out that hides a soldier", () => {
  const T = reliefTable('phone'), used = Object.values(GPU_STEPS).flatMap((P) => P.steps.map((st) => st[2] || 0));
  const top = Math.max(...PHONE_60.steps.map((st) => st[2]));
  assert.equal(top, T.length - 1); assert.ok(T[top].lean); assert.ok(!used.includes(top), 'only when smoothness is asked for');
  assert.ok(T.slice(0, top).every((r) => !r?.lean));
  for (const k of ['keep', 'trial', 'start']) assert.ok(PHONE_60[k] >= 0 && PHONE_60[k] < PHONE_60.steps.length, k);
  for (let i = 1; i < PHONE_60.steps.length; i++) assert.ok(PHONE_60.steps[i][0] < PHONE_60.steps[i - 1][0]);
  const now = withRelief(QUALITY.low, top - 2, false, T), lean = withRelief(QUALITY.low, top, false, T);   // (the lightest of the usual list, and this one)
  assert.ok(lean.lean && lean.terrainLite);
  const may = new Set(['lean', 'leanGrass', 'shadowEvery', 'bloomLevels', 'scaleFloor']);
  for (const k of new Set([...Object.keys(now), ...Object.keys(lean)])) if (!may.has(k)) assert.deepEqual(lean[k], now[k], k);   // (grass that hides, smoke, lights, how far trees are drawn: the same)
});

test("the ground's pictures: painted by the ground's own shader, their programs made only when a step wants them", () => {
  const sh = fs.readFileSync(new URL('../public/js/shaders.js', import.meta.url), 'utf8');
  assert.match(src, /terrainBake: \[SH\.TERRAIN_VS, SH\.TERRAIN_FS, .*T_BAKE/);
  assert.match(src, /without\(PROGRAMS, \[\.\.\.BAKED,/);
  for (const u of ['uGroundC', 'uGroundN']) { assert.ok(sh.includes(u)); assert.ok(src.includes(`'${u}'`), u); }
});

test('60 fps as an iPhone\'s standard: rests where its lightest step doesn\'t hold it, minutes for a phone that has held it, longer each time for one that never has', () => {
  const kept = {}, storage = { getItem: (k) => kept[k] ?? null, setItem: (k, v) => { kept[k] = v; } }; let t = 1e12; const now = () => t, min = 60000;
  const play = (S, fps, secs, least = true) => { for (let i = 0; i < fps * secs; i++) { t += 1000 / fps; if (S.frame(1000 / fps, least)) return true; } return false; };
  // never held: 5 minutes, 10, 20, 40, ... a day at most
  const slow = new Sixty(storage, 'slow', now);
  for (const wait of [5, 10, 20, 40]) {
    assert.equal(play(slow, 44, 65), true); assert.ok(!slow.proven); assert.equal(slow.minutes, wait); assert.ok(new Sixty(storage, 'slow', now).off, 'the next visit too');
    t += (wait - 0.1) * min; assert.ok(slow.off); t += 0.2 * min; assert.ok(!slow.off);
  }
  for (let i = 0; i < 12; i++) { play(slow, 44, 65); assert.ok(slow.minutes <= SIXTY.most); t += slow.minutes * min; }
  assert.equal(slow.n, 16);
  // held for a minute, then hot: never longer than ten minutes, however often, the next visit too
  const S = new Sixty(storage, 'a', now); assert.ok(!S.off, 'another phone\'s is not its own');
  assert.equal(play(S, 57, 1200), false); assert.ok(S.proven); assert.equal(play(S, 40, 21), false, 'one slow stretch');
  assert.equal(play(S, 57, 90), false);
  for (const wait of [5, 10, 10, 10]) { assert.equal(play(S, 44, 65), true); assert.equal(S.minutes, wait); t += (wait + 0.1) * min; }
  const again = new Sixty(storage, 'a', now); assert.ok(again.proven && !again.off);
  assert.equal(play(again, 58, 400), false); assert.equal(new Sixty(storage, 'a', now).n, 0, 'held: the count forgotten'); assert.ok(new Sixty(storage, 'a', now).proven);
});

test("a phone's lean grass: dense close by, out as far as the floor of grass it stands in for (it hides soldiers)", () => {
  const reach = (r, n) => (r.n || n) * r.spacing / 2, far = (R, n) => Math.max(...R.map((r) => reach(r, n)));
  assert.ok(far(LEAN.rings) >= far(FLOOR.rings, FLOOR.n)); assert.ok(LEAN.rings[0].near && LEAN.rings[0].spacing <= 0.25);
  for (const r of LEAN.rings) assert.ok(r.geos.every((g) => CLUMPS[g]));
});
