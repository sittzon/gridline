import test from 'node:test';
import assert from 'node:assert/strict';
import { Handover } from '../gfx/handover.js';

const F = Array.from({ length: 24 }, (_, i) => 'p' + i), REST = ['x', 'y', 'z'];
// a browser: `lanes` programs compile at a time, each `ms`; `stops`: no frame comes while any does. -> how it went
function load({ lanes, ms, stops, busy = null, beside = false, single = false }) {
  let now = 0; const free = Array(lanes).fill(0), P = {}, given = [];
  for (const k of [...F, ...REST]) P[k] = { begun: false, at: Infinity, ready() { return now >= this.at; }, start() { this.begun = true; const i = free.indexOf(Math.min(...free)); this.at = free[i] = Math.max(now, free[i]) + ms; given.push([k, now]); } };
  const h = new Handover(P, { first: F, then: REST, beside, single, now: 0 });
  let last = 0, longest = 0, nextFrame = 0;
  for (; now < 120000 && !h.over(); now += 4) {
    const still = (stops && free[0] > now) || (busy && now >= busy[0] && now < busy[1]);
    if (!still && now >= nextFrame) { longest = Math.max(longest, now - last); last = now; nextFrame = now + 16; h.frame(now); }
    if (!(busy && now >= busy[0] && now < busy[1]) && now % 8 === 0) h.step(now);
  }
  return { h, now, longest, given, P };
}

test('a driver that compiles beside the page has them all within a few frames', () => {
  const r = load({ lanes: 8, ms: 60, stops: false });
  assert.equal(r.h.slow, false); assert.equal(r.h.held, false); assert.equal(r.given.length, 27);
  assert.ok(r.given.at(-1)[1] <= 240, `the last handed over at ${r.given.at(-1)[1]} ms`);   // (the three it could do without once the 24 are in: three rounds of eight, 60 ms each)
});

test('one that stops the page gets one at a time, a frame between each, and the rest is left for later', () => {
  const r = load({ lanes: 1, ms: 400, stops: true });
  assert.ok(r.longest < 1300, `the longest stop ${r.longest} ms, not ${24 * 400}`);
  assert.equal(r.h.held, true); assert.equal(r.h.slow, true);
  assert.ok(REST.every((k) => !r.P[k].begun)); assert.ok(r.now < 24 * 400 * 1.1, 'and hardly later for it');
});

test('slow but beside the page: many at a time all the same, the first picture not kept waiting for the rest', () => {
  const r = load({ lanes: 4, ms: 3000, stops: false });
  assert.equal(r.h.held, false); assert.equal(r.h.slow, true); assert.ok(r.now < 18100);
});

test('a stop of the page\'s own making is got over', () => {
  const r = load({ lanes: 8, ms: 60, stops: false, busy: [40, 500] });
  assert.equal(r.h.held, false); assert.equal(r.given.length, 27); assert.ok(r.now < 1100, `${r.now} ms`);
});

test('out of view, where no frames come, it goes on', () => {
  const P = Object.fromEntries(F.map((k) => [k, { begun: false, ready: () => true, start() { this.begun = true; } }]));
  const h = new Handover(P, { first: F, now: 0 });
  for (let t = 0; t < 100 && !h.over(); t += 8) h.step(t, true);
  assert.equal(h.over(), true);
});

test('those the page can do without aren\'t started beside the ones it waits for, and it goes on without them where they take long', () => {
  const run = (long) => {   // eight lanes; `x` takes `long`, everything else 60 ms
    let now = 0; const P = {}, at = {};
    for (const k of [...F, ...REST]) P[k] = { begun: false, start() { this.begun = true; at[k] = now; this.end = now + (k === 'x' ? long : 60); }, ready() { return this.begun && now >= this.end; } };
    const h = new Handover(P, { first: F, then: REST, now: 0 });
    for (; now < 60000 && !h.over(); now += 8) { if (now % 16 === 0) h.frame(now); h.step(now); }
    return { h, now, firstIn: Math.max(...F.map((k) => P[k].end)), at };
  };
  const quick = run(100), slow = run(29000);
  for (const r of [quick, slow]) assert.ok(REST.every((k) => r.at[k] >= r.firstIn), 'started once the first were in');
  assert.equal(quick.h.slow, false); assert.ok(quick.now < 500, `everything in: ${quick.now} ms`);
  assert.equal(slow.h.slow, true); assert.ok(slow.now >= 2500 && slow.now < 2700, `on without it at ${slow.now} ms`); assert.equal(slow.h.ready(), true);
});

test('a driver known to compile beside the page has so many under way all the time, never more, whatever the page itself is busy with', () => {
  const busy = [10, 1500], tried = load({ lanes: 8, ms: 900, stops: false, busy }), known = load({ lanes: 8, ms: 900, stops: false, busy, beside: 4 });
  const under = (t) => known.given.filter(([k, at]) => at <= t && known.P[k].at > t).length;
  for (let t = 0; t < known.now; t += 20) assert.ok(under(t) <= 4, `${under(t)} at ${t} ms`);
  assert.equal(under(10), 4); assert.deepEqual(known.given.map(([k]) => k), F, 'in the order given');
  assert.equal(known.h.held, false); assert.equal(known.h.slow, true, 'the rest after the first picture, as ever'); assert.ok(tried.h);
  const quick = load({ lanes: 8, ms: 20, stops: false, beside: 4 }); assert.equal(quick.h.slow, false); assert.equal(quick.given.length, 27); assert.ok(quick.now < 400, `${quick.now} ms`);
});

test('whenEarlyReady tells how long it waited, nothing under way at once', async () => {
  const { whenEarlyReady } = await import('../gfx/program.js'), w = await whenEarlyReady();
  assert.equal(w.late, false); assert.equal(w.polls, 1); assert.ok(w.ms < 100 && w.asked <= w.ms + 1);
});

test('Program.ready where the browser says nothing of a program (Firefox): a fence behind the link tells, and nothing is asked that would wait', async () => {
  const { Program } = await import('../gfx/program.js');
  const gl = { VERTEX_SHADER: 1, FRAGMENT_SHADER: 2, SYNC_GPU_COMMANDS_COMPLETE: 3, SYNC_STATUS: 4, SIGNALED: 5, LINK_STATUS: 6, made: [], asked: 0, gone: 0,
    getExtension: () => null, createProgram: () => ({}), createShader: () => ({}), shaderSource() {}, compileShader() {}, attachShader() {}, linkProgram() { gl.made.push('link'); },
    fenceSync() { gl.made.push('fence'); return gl.sync = { in: false }; }, getSyncParameter: (s) => (s.in ? 5 : 0), deleteSync() { gl.gone++; }, getProgramParameter() { gl.asked++; return true; } };
  const p = new Program(gl, 'v', 'f', '', undefined, true);
  assert.equal(p.ready(), false, 'not handed over yet');
  p.start(); assert.deepEqual(gl.made, ['link', 'fence']); assert.equal(p.ready(), false); assert.equal(gl.asked, 0);
  gl.sync.in = true; assert.equal(p.ready(), true); assert.equal(p.ready(), true); assert.equal(gl.gone, 1); assert.equal(gl.asked, 0);
  const q = new Program({ ...gl, fenceSync: undefined }, 'v', 'f'); assert.equal(q.ready(), true, 'no fence: as before, its use waits');
  const lost = new Program({ ...gl, isContextLost: () => true }, 'v', 'f'); assert.equal(lost.ready(), true);
});

test('one at a time where the page is drawn in turn with them, quick as they may come', () => {
  const r = load({ lanes: 1, ms: 700, stops: true, beside: 2, single: true }), two = load({ lanes: 1, ms: 700, stops: true, beside: 2 });
  assert.ok(r.longest < 800, `a frame between any two: ${r.longest} ms`); assert.ok(two.longest > 5000, `${two.longest} ms with two under way`);
  assert.ok(r.now < two.now * 1.1); assert.equal(load({ lanes: 1, ms: 5, stops: true, single: true }).h.held, true);
});
