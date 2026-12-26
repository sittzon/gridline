// The engine's client-side helpers (fieldkit/client): the input queue and error smoothing used by prediction, the
// interpolation buffer, and the event timeline.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { InputQueue, absorbError, decayError } from '../client/predict.js';
import { SnapshotBuffer } from '../client/snapshots.js';
import { EventTimeline } from '../client/timeline.js';

test('input queue: keeps the newest, drops what the server confirmed, replays in order', () => {
  const q = new InputQueue(5);
  for (let s = 1; s <= 8; s++) q.push({ seq: s });
  assert.deepEqual(q.list.map((i) => i.seq), [4, 5, 6, 7, 8], 'capped at max, oldest dropped');
  q.ack(6);
  assert.deepEqual(q.list.map((i) => i.seq), [7, 8]);
  const seen = []; q.replay((i) => seen.push(i.seq));
  assert.deepEqual(seen, [7, 8]);
  q.ack(3); assert.equal(q.length, 2, 'an old ack changes nothing');
  q.clear(); assert.equal(q.length, 0);
});

test('error offset: small corrections add up and decay, a teleport drops it', () => {
  const o = [0, 0, 0];
  absorbError(o, 0.3, 0, 0, 4); absorbError(o, 0.2, 0.1, 0, 4);
  assert.deepEqual(o.map((v) => +v.toFixed(6)), [0.5, 0.1, 0]);
  absorbError(o, 1e-5, 0, 0, 4); assert.equal(o[0], 0.5, 'below a tenth of a millimetre: ignored');
  decayError(o, 0.5); assert.deepEqual(o.map((v) => +v.toFixed(6)), [0.25, 0.05, 0]);
  absorbError(o, 3, 3, 0, 4); assert.deepEqual(o, [0, 0, 0], 'over snapDist: dropped, not drawn');
});

test('snapshot buffer: in tick order, late and repeated ones dropped, sampled between neighbours', () => {
  const b = new SnapshotBuffer(3);
  assert.equal(b.sample(5), null);
  for (const t of [3, 6, 6, 4, 9, 12]) b.push({ tick: t });
  assert.deepEqual(b.list.map((s) => s.tick), [6, 9, 12], 'kept the last 3, dropped 6 again and 4');
  assert.deepEqual(b.sample(2).map((x) => x.tick ?? x), [6, 6, 0], 'before the first: held');
  const [a, c, t] = b.sample(7.5); assert.equal(a.tick, 6); assert.equal(c.tick, 9); assert.equal(t, 0.5);
  assert.deepEqual(b.sample(20).map((x) => x.tick ?? x), [12, 12, 0], 'past the last: held');
});

test('event timeline: plays at renderTick + lead, early when stale or overfull, removable', () => {
  const tl = new EventTimeline({ lead: 3, max: 4 });
  for (const tick of [10, 12, 20]) tl.push({ tick });
  assert.equal(tl.next(6, 0), null, 'not yet');
  assert.equal(tl.next(7, 0).tick, 10, 'tick - lead reached');
  assert.equal(tl.next(7, 0), null);
  assert.equal(tl.next(7, 13).tick, 12, 'older than stale: plays now');
  for (const tick of [21, 22, 23, 24]) tl.push({ tick });
  assert.equal(tl.next(0, 0).tick, 20, 'more than max waiting: plays now');
  tl.remove((e) => e.tick % 2 === 0);
  assert.deepEqual(tl.list.map((e) => e.tick), [21, 23]);
});

test('event timeline: past() tells the events of a gap from those just reached', () => {
  const tl = new EventTimeline({ lead: 3 }), past = (tick, render, now) => tl.past({ tick }, render, now - 60, 30);
  assert.equal(past(1000, 1000, 1006), false, 'as it is reached');
  assert.equal(past(985, 1000, 1006), false, 'a slow frame after it');
  assert.equal(past(700, 1000, 1006), true, 'the page was away: the clock has jumped past it');
  assert.equal(past(1000, 700, 1300), true, 'the timeline stopped, the event only played for its age');
  assert.equal(past(1000, 1000, 1090), false, 'a connection a second and a half behind: every event is this old, and played as it is reached');
});
