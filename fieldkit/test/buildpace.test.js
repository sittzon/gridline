import test from 'node:test';
import assert from 'node:assert/strict';
import { BuildPace } from '../gfx/buildpace.js';

// A driver that builds for `takes` ms, on a clock of its own; fenceSync makes the caller wait till it's done (as Safari's does) if `holds`
function driver({ holds = true } = {}) {
  const real = performance.now, D = { t: 1000, free: 0, held: 0, asked: 0, holds };
  performance.now = () => D.t;
  D.restore = () => { performance.now = real; };
  D.build = (ms) => { D.free = Math.max(D.free, D.t) + ms; };
  D.gl = { SYNC_GPU_COMMANDS_COMPLETE: 1, SYNC_STATUS: 2, SIGNALED: 3, flush() {}, deleteSync() {}, getSyncParameter: () => (D.t >= D.free ? 3 : 0),
    fenceSync() { D.asked++; if (D.holds && D.free > D.t) { D.held += D.free - D.t; D.t = D.free; } return {}; } };
  return D;
}
// one lot waited for, a frame every 16 ms: how long it took and how long the page was held up in it
const run = (D, pace, size, ms) => { const t = D.t, held = D.held; D.build(ms); pace.begin(size); let n = 0; while (!pace.done() && n++ < 5000) D.t += 16; return [D.t - t, D.held - held]; };

test('a build is waited for without holding the page up, once one has shown how fast the device is', () => {
  const D = driver(); try {
    const pace = new BuildPace(D.gl);
    assert.equal(pace.done(), true, 'nothing under way');
    const [, first] = run(D, pace, 100, 200);
    assert.ok(first > 150, 'the first is asked after at once: nothing is known yet');
    for (const size of [300, 50, 600, 120]) { const [took, held] = run(D, pace, size, size * 2); assert.ok(held <= size * 2 * 0.2 + 1 && took < size * 2 * 1.2 + 40, `${size}: held ${held} of ${size * 2} ms, over after ${took}`); }
    assert.equal(pace.quick(), false);
  } finally { D.restore(); }
});

test('a device that has them from the last visit is asked at the next frame, and is known for quick', () => {
  const D = driver(); try {
    const pace = new BuildPace(D.gl);
    for (let i = 0; i < 4; i++) { const [took] = run(D, pace, 400, 4); assert.ok(took <= 48, `lot ${i}: ${took} ms`); }
    assert.equal(pace.quick(), true);
    run(D, pace, 400, 500); run(D, pace, 400, 500); run(D, pace, 400, 4); assert.equal(pace.quick(), false, 'one done at once among slow ones tells nothing');
  } finally { D.restore(); }
});

test('where the fence doesn’t hold the page it is polled, and given up after a while', () => {
  const D = driver({ holds: false }); try {
    const pace = new BuildPace(D.gl, 2000);
    const [took, held] = run(D, pace, 100, 500); assert.ok(held === 0 && took >= 500 && took < 540, `${took}`);
    assert.equal(pace.quick(), false, 'slow, though nothing was held up');
    const [long] = run(D, pace, 100, 1e6); assert.ok(long >= 2000 && long < 2100, `${long}`);
    D.free = 0; D.gl.fenceSync = () => null;   // (the context lost: no fence to be had)
    pace.begin(10); D.t += 5000; assert.equal(pace.done(), true);
  } finally { D.restore(); }
});

test('`now` asks at the first frame whatever is known', () => {
  const D = driver(); try {
    const pace = new BuildPace(D.gl); run(D, pace, 100, 300);
    D.build(300); pace.begin(100, true); D.t += 16; assert.equal(pace.done(), true); assert.equal(D.asked, 2);
  } finally { D.restore(); }
});
