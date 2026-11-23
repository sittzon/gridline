// Gridline's GPU steps for the quality governor (public/js/quality-steps.js): no step is a no-op, the policy's
// indexes are in range, and resolution never rises going down the list
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { GPU_STEPS } from '../public/js/quality-steps.js';

// the renderer's preset and relief tables, taken from its source (it only loads in a browser)
const src = fs.readFileSync(new URL('../public/js/renderer.js', import.meta.url), 'utf8');
const grab = (re) => src.match(re)[0].replace(/^export /, '');
const { QUALITY, withRelief } = new Function(`${grab(/export const QUALITY = \{[\s\S]*?\n\};/)}\n${grab(/export const RELIEF = \[[\s\S]*?\n\];/)}\n${grab(/export function withRelief[\s\S]*?\n}\n/)}\nreturn { QUALITY, withRelief };`)();

for (const [cls, P] of Object.entries(GPU_STEPS)) {
  test(`quality steps (${cls}): every step changes something, the list only gets lighter`, () => {
    const look = ([res, preset, relief]) => JSON.stringify({ ...withRelief(QUALITY[preset], relief), res });
    for (let i = 1; i < P.steps.length; i++) {
      assert.notEqual(look(P.steps[i]), look(P.steps[i - 1]), `step ${i} is the same as ${i - 1}`);
      assert.ok(P.steps[i][0] <= P.steps[i - 1][0], `step ${i} renders more pixels than ${i - 1}`);
    }
    for (const k of ['keep', 'trial', 'start']) assert.ok(P[k] >= 0 && P[k] < P.steps.length, k);
    assert.ok(P.trial <= P.keep && P.start <= P.keep);
  });
}
