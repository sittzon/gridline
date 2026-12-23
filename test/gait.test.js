// The gaits' feet (tools/model-lab/gait.js), on the shipped character files: a foot that's flat on the ground moves
// back under the hips at the pace its clip is played at, on every class's own skeleton (docs/polish-plan.md, 1c).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadChars, measureGait, classSpeeds, gaitClips } from '../tools/model-lab/gait.js';

const chars = loadChars(), classes = Object.keys(chars.man.classes);
// every upright gait is solved to a foot's path (build_characters.py path_gait, stride_gait, walk_gait); the crawl isn't
const PATHED = gaitClips(chars).filter((n) => n !== 'crawl');

test('gaits: every path-solved gait has its feet planted at its pace, on every class', () => {
  assert.ok(['walk', 'run', 'sprint', 'crouch_walk'].every((n) => PATHED.includes(n)) && PATHED.length >= 25);
  for (const cls of classes) for (const name of PATHED) {
    const g = measureGait(chars, cls, name);
    assert.ok(g && g.flat >= 2, `${cls} ${name}: a foot flat on the ground for two frames or more (${g?.flat})`);
    assert.ok(g.slide <= 0.05, `${cls} ${name}: feet at ${g.feet} m/s, played at ${g.plays}`);
    if (g.flat >= 3) assert.ok(g.spread <= 0.05 * g.feet, `${cls} ${name}: one pace through the contact (spread ${g.spread.toFixed(2)} of ${g.feet})`);
  }
});

test('gaits: the run and sprint are a runner\'s - short contacts, a flight between, joints in range', () => {
  for (const cls of classes) {
    const run = measureGait(chars, cls, 'run'), spr = measureGait(chars, cls, 'sprint');
    assert.ok(run.contact <= 0.24 && spr.contact <= 0.18, `${cls}: contact ${run.contact} s at a run, ${spr.contact} s sprinting`);
    assert.ok(run.stance < 45 && spr.stance < 45, `${cls}: a flight between the steps (stance ${run.stance}%, ${spr.stance}%)`);
    assert.ok(run.kneeMax <= 135 && spr.kneeMax <= 135, `${cls}: knees ${run.kneeMax} / ${spr.kneeMax}`);
    assert.ok(run.travel > 0.45 && run.travel < 1.0, `${cls}: the ball's travel while down ${run.travel} m`);   // (the jog lands on its heel: the ball comes down a fifth of the way into the stance)
    assert.ok(run.plays > 4.4 && run.plays < 5.4 && spr.plays > 6.6 && spr.plays < 8, `${cls}: paces ${run.plays}, ${spr.plays}`);
  }
});

test('gaits: each class\'s own paces are in the manifest and are what its feet measure', () => {
  const sp = classSpeeds(chars);
  for (const cls of classes) {
    const kept = chars.man.classes[cls].speeds;
    assert.ok(kept && kept.run > 0 && kept.sprint > 0, `${cls}: speeds in characters.json`);
    for (const n of PATHED) assert.ok(Math.abs((kept[n] ?? 0) - (sp[cls][n] ?? -1)) < 0.002, `${cls} ${n}: kept ${kept[n]}, measured ${sp[cls][n]} (run the build's gait.js --write)`);
  }
});

test('every class stands on the rifleman\'s skeleton and plays the shared clips as they are', () => {
  const R = chars.man.classes.rifleman;
  for (const cls of classes.filter((c) => c !== 'rifleman')) {
    const M = chars.man.classes[cls];
    assert.equal(M.skeleton, 'rifleman'); assert.equal(M.clips, undefined, `${cls}: no clips of its own`);
    assert.equal(M.scale, R.scale); assert.equal(M.height, R.height); assert.deepEqual(M.bones, R.bones);
    for (const n of PATHED) assert.ok(Math.abs(M.speeds[n] - R.speeds[n]) < 0.002, `${cls} ${n}`);
  }
});

test('gaits: the walk lands on its heel - the ball still in the air as the stance begins, then flat down', () => {
  const w = measureGait(chars, classes[0], 'walk'), tr = w.trace.l, n = tr.length, low = Math.min(...tr);
  // the frames before the ball is flat down: coming down from a few cm, not from a swing's height
  const first = tr.findIndex((h, i) => h <= low && tr[(i + n - 1) % n] > low), before = tr[(first + n - 1) % n];
  assert.ok(before > low && before <= low + 6, `the ball ${before - low} cm up a frame before it's flat (the heel already down)`);
  assert.ok(w.contact >= 0.4 && w.stance >= 50 && w.stance <= 66, `a walk: one foot always down (stance ${w.stance}%, ${w.contact} s)`);
  assert.ok(w.kneeMax >= 45 && w.kneeMax <= 70 && w.hipsRange >= 2 && w.hipsRange <= 6, `knee ${w.kneeMax}, hips ${w.hipsRange} cm`);
});
