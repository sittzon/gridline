// The sun beams (public/js/beams.js): when they're worth drawing, how they come and go, and at which quality steps and
// on which devices (the renderer's preset and relief tables, taken from its source as test/quality-steps.test.js does)
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { GPU_STEPS, gpuStepsFor } from '../public/js/quality-steps.js';
const root = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');
registerHooks({ resolve: (s, c, next) => next(/^\/(fieldkit|shared)\//.test(s) ? pathToFileURL(root + s).href : s, c) });
const { BEAMS, beamSteps, beamSun, openAir, houseNear, beamPlan } = await import('../public/js/beams.js');
const src = readFileSync(root + '/public/js/renderer.js', 'utf8'), grab = (re) => src.match(re)[0].replace(/^export /, '');
const { QUALITY, withRelief } = new Function(`${grab(/export const QUALITY = \{[\s\S]*?\n\};/)}\n${grab(/export const RELIEF = \[[\s\S]*?\n\];/)}\n${grab(/export function withRelief[\s\S]*?\n}\n/)}\nreturn { QUALITY, withRelief };`)();

const NOON = { sun: [0.2, 0.85, 0.4], cloud: 0.1, night: 0, golden: 0, fog: 0.0026 }, LOW = { ...NOON, sun: [0.95, 0.15, 0.2], golden: 0.75 };
const frame = (o = {}) => ({ steps: 16, div: 2, sun: 1, open: 0, room: 0, fov: 1.0, off: false, ...o });
const settle = (s, o, secs = 1) => { let p = null; for (let t = 0; t < secs; t += 1 / 60) p = beamPlan(s, o, 1 / 60); return p; };

test('nothing is drawn where there is nothing to see: noon in the open, night, overcast, the overview, a scope', () => {
  assert.equal(openAir(NOON), 0);
  assert.equal(settle({}, frame()), null);
  assert.equal(settle({}, frame({ room: 1, sun: beamSun({ ...NOON, sun: [0, -0.3, 0.9], night: 1 }) })), null);
  assert.equal(settle({}, frame({ room: 1, sun: beamSun({ ...NOON, cloud: 1 }) })), null);
  assert.equal(settle({}, frame({ room: 1, off: true })), null);
  assert.equal(settle({}, frame({ room: 1, fov: 0.2 })), null);
  assert.equal(settle({}, frame({ room: 1, steps: 0 })), null);
});

test('a house at noon has them, close by only; a low sun has them in the open too, further out', () => {
  const inside = settle({}, frame({ room: 1, sun: beamSun(NOON) }));
  assert.ok(inside.room > 0.03 && inside.open === 0 && inside.reach === BEAMS.reach[0]);
  const low = settle({}, frame({ open: openAir(LOW), sun: beamSun(LOW) }));
  assert.ok(low.open > 0.002 && low.reach === BEAMS.reach[1]);
  const houses = [{ cx: 0, cz: 0, r: 6 }, { cx: 80, cz: 0, r: 5 }];
  assert.equal(houseNear(houses, 1, 2), 1); assert.equal(houseNear(houses, 40, 0), 0); assert.equal(houseNear([], 0, 0), 0);
  assert.ok(houseNear(houses, 0, 15) > 0 && houseNear(houses, 0, 15) < 1);
});

test('they ease in and out: no jump at a door or a quality step, and the way out is the light version', () => {
  const s = {}, on = frame({ room: 1 });
  let was = 0;
  for (let i = 0; i < 60; i++) { const k = beamPlan(s, on, 1 / 60)?.room || 0; assert.ok(Math.abs(k - was) < BEAMS.room * 0.08, `frame ${i}`); was = k; }
  assert.ok(Math.abs(was - BEAMS.room) < 1e-6);
  let frames = 0;
  for (let i = 0; i < 60; i++) {
    const p = beamPlan(s, { ...on, steps: 0 }, 1 / 60), k = p?.room || 0;
    assert.ok(Math.abs(k - was) < BEAMS.room * 0.08); was = k;
    if (p) { frames++; assert.ok(p.steps <= 8 && p.div === 4); }
  }
  assert.ok(was === 0 && frames < 35, `${frames} frames on the way out`);
});

test('phones and tablets never draw them; desktops by preset, lighter at the first relief, none from the second', () => {
  for (const d of ['phone', 'tablet']) for (const q of Object.values(QUALITY)) assert.equal(beamSteps(q, d), 0);
  const at = (name, relief) => { const q = withRelief(QUALITY[name], relief); return [beamSteps(q, 'desktop'), q.beamDiv]; };
  assert.deepEqual(at('high', 0), [16, 2]); assert.deepEqual(at('medium', 0), [10, 2]); assert.equal(at('low', 0)[0], 0);
  assert.deepEqual(at('high', 1), [8, 4]); assert.deepEqual(at('medium', 1), [8, 4]);
  for (let r = 2; r <= 8; r++) for (const n of ['low', 'medium', 'high']) assert.equal(at(n, r)[0], 0, `${n} ${r}`);
  assert.equal(at('low', 1)[0], 0);
});

test('Auto on a desktop: work only falls down the steps, and none is left where a first run starts', () => {
  for (const P of [GPU_STEPS.desktop, gpuStepsFor('desktop', 'ANGLE (Intel, Intel(R) Graphics (0x00007D45) Direct3D11 vs_5_0 ps_5_0, D3D11)')]) {
    const cost = P.steps.map(([res, preset, relief, lite]) => { const q = withRelief(QUALITY[preset], relief, lite); return res * res * (q.beams || 0) / (q.beamDiv || 1) ** 2; });
    for (let i = 1; i < cost.length; i++) assert.ok(cost[i] <= cost[i - 1], `step ${i}`);
    assert.ok(cost[0] > 0); assert.equal(cost[P.start], 0);
  }
});

test("the shader's step loop holds every preset's steps", () => {
  const max = +readFileSync(root + '/public/js/shaders.js', 'utf8').match(/export const BEAMS_FS[\s\S]*?i < (\d+); i\+\+/)[1];
  for (const q of Object.values(QUALITY)) assert.ok((q.beams || 0) <= max);
});
