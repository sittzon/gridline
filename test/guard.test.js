// A frame that throws doesn't stop the picture (public/js/guard.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FrameGuard, PassRest, retryWhenBack, GL_RETRY } from '../public/js/guard.js';

test('a stage that throws is left out and the rest go on; it is reported once a second', () => {
  let t = 0; const told = [], g = new FrameGuard({ report: (e) => told.push(e.message), now: () => t });
  const bad = () => { throw new Error('no weapon'); };
  for (let f = 0; f < 120; f++, t += 1000 / 60) {
    assert.equal(g.run('vehicles', bad), undefined);
    assert.equal(g.run('hud', (a, b) => a + b, 1, 2), 3);
  }
  assert.deepEqual(told, ['no weapon', 'no weapon']);
  assert.deepEqual([...g.failures.values()].map((f) => [f.stage, f.n]), [['vehicles', 120]]);
});

test('two different errors are both told, and messages that never repeat are counted by stage', () => {
  let told = 0; const g = new FrameGuard({ report: () => { told++; }, now: () => 0, most: 5 });
  for (let i = 0; i < 100; i++) g.fail('events', new Error('event ' + i));
  assert.equal(told, 6); assert.equal(g.failures.size, 6); assert.equal(g.failures.get('events').n, 95);
  g.fail('sim', null);   // (anything can be thrown)
  new FrameGuard({ report: () => { throw new Error('the report'); }, now: () => 0 }).fail('hud', new Error('x'));
});

test('dev: a tripped stage throws, whichever way it is guarded', () => {
  const g = new FrameGuard({ report: () => {}, now: () => 0 }); let ran = 0;
  g.trip = 'Dam'; g.run('Dam', () => ran++); g.run('Plant', () => ran++);
  assert.equal(ran, 1); assert.throws(() => g.at('Dam')); g.at('Plant');
});

test('a render pass that throws rests, is tried again, and rests longer each time', () => {
  const P = new PassRest({ foliage: { foliage: true }, post: { post: true, portrait: true } }, { rest: 5000, most: 60000 });
  assert.equal(P.add('setup', 0), false);   // (no switch for it)
  assert.equal(P.add('foliage', 0), true); assert.equal(P.add('post', 0), true);
  assert.deepEqual(P.update(4999), { foliage: true, post: true, portrait: true });
  assert.equal(P.add('foliage', 100), false);   // (left out, and threw all the same)
  assert.equal(P.update(5001), null);
  assert.equal(P.add('foliage', 5001), true); assert.deepEqual(P.update(14000), { foliage: true }); assert.equal(P.update(15002), null);
  let t = 15002; for (let i = 0; i < 6; i++) { P.add('foliage', t); t = P.failed.get('foliage').until + 1; }
  assert.equal(P.failed.get('foliage').wait, 60000);
  P.add('foliage', t + 120000); assert.equal(P.failed.get('foliage').wait, 5000);   // (long since: from the start)
});

test('graphics refused: the page asks again and reloads itself once they are back, a few times at most', () => {
  let t = 0, reloads = 0, back = false; const kept = new Map(), queue = [];
  const store = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) };
  const start = (st = store) => retryWhenBack({ probe: () => back, reload: () => { reloads++; }, store: st, now: () => t, later: (f, ms) => queue.push([t + ms, f]) });
  const run = (secs) => { const end = t + secs * 1000; while (queue.length && queue[0][0] <= end) { const [at, f] = queue.shift(); t = at; f(); } t = end; };
  assert.equal(start(), true);
  run(240); assert.equal(reloads, 0, 'refused for four minutes: no reload');
  back = true; run(GL_RETRY.every / 1000); assert.equal(reloads, 1, 'given again: one reload');
  assert.equal(start(), true); run(10); assert.equal(start(), true); run(10); assert.equal(reloads, 3);
  assert.equal(start(), false, 'failed again after three of them: left to the player'); run(60); assert.equal(reloads, 3);
  t += GL_RETRY.window; assert.equal(start(), true, 'and later it may again');
  back = false; queue.length = 0; start(); run(3600); assert.equal(queue.length, 0, 'never given: it stops asking');
  back = true; const n = reloads; start({ getItem: () => null, setItem() { throw new Error('no storage'); } }); run(60); assert.equal(reloads, n, 'nowhere to count: no reload of its own');
});

test('nothing that may stop a frame is put into the killcam: dead counts as off live play only once the deploy screen is up', async () => {
  const s = (await import('node:fs')).readFileSync(new URL('../public/js/main.js', import.meta.url), 'utf8');
  const body = (n) => s.match(new RegExp(`const ${n} = \\(\\) => ([^;]+);`))[1];
  const run = (G, hidden) => new Function('G', 'hud', `const calmNow = () => ${body('calmNow')}, offPlay = () => ${body('offPlay')}; return [offPlay(), calmNow()].map(Boolean);`)({ inGame: true, menuOpen: false, mapOpen: false, overhead: 0, ...G }, { el: { deploy: { hidden } } });
  assert.deepEqual(run({ alive: true }, true), [false, false], 'playing');
  assert.deepEqual(run({ alive: false, deathCam: 2, overhead: 0.4 }, true), [false, false], 'the fall, the flight, the replay');
  assert.deepEqual(run({ alive: false, overhead: 1 }, true), [true, true], 'over the deploy map');
  assert.deepEqual(run({ alive: false }, false), [true, true], 'the deploy screen');
  assert.ok(run({ alive: true, menuOpen: true }, true)[0] && run({ inGame: false, alive: false }, true)[0], 'a menu, the title');
  assert.match(s, /safe: \(\) => !G\.inGame \|\| calmNow\(\)/); assert.match(s, /warmShaders\(offPlay\(\)/);
});
