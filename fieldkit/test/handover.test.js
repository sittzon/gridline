import test from 'node:test';
import assert from 'node:assert/strict';
import { Handover } from '../gfx/handover.js';

const F = Array.from({ length: 24 }, (_, i) => 'p' + i), REST = ['x', 'y', 'z'];
// a browser: `lanes` programs compile at a time, each `ms`; `stops`: no frame comes while any does. -> how it went
function load({ lanes, ms, stops, busy = null }) {
  let now = 0; const free = Array(lanes).fill(0), P = {}, given = [];
  for (const k of [...F, ...REST]) P[k] = { begun: false, at: Infinity, ready() { return now >= this.at; }, start() { this.begun = true; const i = free.indexOf(Math.min(...free)); this.at = free[i] = Math.max(now, free[i]) + ms; given.push([k, now]); } };
  const h = new Handover(P, { first: F, then: REST, now: 0 });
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
  assert.ok(r.given.at(-1)[1] <= 130, `the last handed over at ${r.given.at(-1)[1]} ms`);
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
