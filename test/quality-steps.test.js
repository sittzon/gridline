// Gridline's GPU steps for the quality governor (public/js/quality-steps.js): no step is a no-op, the policy's
// indexes are in range, and resolution never rises going down the list
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { GPU_STEPS, gpuStepsFor } from '../public/js/quality-steps.js';

// the renderer's preset and relief tables, taken from its source (it only loads in a browser)
const src = fs.readFileSync(new URL('../public/js/renderer.js', import.meta.url), 'utf8');
const grab = (re) => src.match(re)[0].replace(/^export /, '');
const { QUALITY, withRelief } = new Function(`${grab(/export const QUALITY = \{[\s\S]*?\n\};/)}\n${grab(/export const RELIEF = \[[\s\S]*?\n\];/)}\n${grab(/export function withRelief[\s\S]*?\n}\n/)}\nreturn { QUALITY, withRelief };`)();

const intelRenderer = 'ANGLE (Intel, Intel(R) Graphics (0x00007D45) Direct3D11 vs_5_0 ps_5_0, D3D11)';
const intelDesktop = gpuStepsFor('desktop', intelRenderer);

for (const [cls, P] of Object.entries({ ...GPU_STEPS, intelDesktop })) {
  test(`quality steps (${cls}): every step changes something, the list only gets lighter`, () => {
    const look = ([res, preset, relief, terrainLite]) => JSON.stringify({ ...withRelief(QUALITY[preset], relief, terrainLite), res });
    for (let i = 1; i < P.steps.length; i++) {
      assert.notEqual(look(P.steps[i]), look(P.steps[i - 1]), `step ${i} is the same as ${i - 1}`);
      assert.ok(P.steps[i][0] <= P.steps[i - 1][0], `step ${i} renders more pixels than ${i - 1}`);
    }
    for (const k of ['keep', 'trial', 'start']) assert.ok(P[k] >= 0 && P[k] < P.steps.length, k);
    assert.ok(P.trial <= P.keep && P.start <= P.keep);
  });

  test(`quality steps (${cls}): Auto can select each lite shader at a fixed resolution`, () => {
    const effects = P.steps.map(([, preset, relief, terrainLite]) => withRelief(QUALITY[preset], relief, terrainLite));
    assert.ok(!effects[0].compositeLite && !effects[0].terrainLite);
    assert.ok(effects.every((q) => !q.compositeLite || q.terrainLite), 'keep sharpening until at least the lite terrain step');
    for (const shader of ['compositeLite', 'terrainLite']) {
      const firstLite = effects.findIndex((q) => q[shader]);
      assert.ok(firstLite > 0 && firstLite <= P.keep, shader);
      assert.ok(effects.slice(firstLite).every((q) => q[shader]), shader);
      assert.equal(P.steps[firstLite][0], P.steps[firstLite - 1][0], shader);
    }
  });
}

test('desktop Auto can try lite terrain at 80% before cutting resolution or weather quality', () => {
  for (const P of [GPU_STEPS.desktop, intelDesktop]) {
    const i = P.steps.findIndex(([, , , terrainLite]) => terrainLite);
    const [scale, preset, relief, lite] = P.steps[i];
    assert.equal(scale, 0.8);
    assert.deepEqual(P.steps[i - 1], [scale, preset, relief]);
    assert.deepEqual(withRelief(QUALITY[preset], relief, lite), { ...withRelief(QUALITY[preset], relief), terrainLite: true });
    assert.ok(P.steps[i + 1][0] < scale);
    assert.ok(P.start < i);
  }
});

test('Intel D3D11 desktop Auto reaches zero MSAA and drops near grass before 80% scale', () => {
  const firstLight = (p) => p.steps.findIndex(([, preset, relief]) => {
    const q = withRelief(QUALITY[preset], relief);
    return !q.msaa && !q.grassNear;
  });
  const first = firstLight(intelDesktop);
  assert.ok(first < firstLight(GPU_STEPS.desktop));
  assert.ok(first <= intelDesktop.start);
  assert.equal(intelDesktop.steps[first][0], 0.9);
  const scales = (p) => [...new Set(p.steps.map(([scale]) => scale))];
  assert.deepEqual(scales(intelDesktop), scales(GPU_STEPS.desktop));
  assert.equal(gpuStepsFor('desktop', 'ANGLE (Intel, Intel Arc A770 Graphics Direct3D11)'), GPU_STEPS.desktop);
  assert.equal(gpuStepsFor('desktop', 'ANGLE (Apple, ANGLE Metal Renderer: Apple M1 Pro)'), GPU_STEPS.desktop);
  assert.equal(gpuStepsFor('desktop', 'ANGLE (Intel, Intel Iris OpenGL)'), GPU_STEPS.desktop);
  assert.equal(gpuStepsFor('phone', intelRenderer), GPU_STEPS.phone);
});
