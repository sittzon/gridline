// The draw-call test's sums (public/js/drawtest.js): what it says of a device, from made-up rounds. The page itself
// needs a GPU (/drawtest.html).
import test from 'node:test';
import assert from 'node:assert/strict';
import { judge, paired, GATE } from '../public/js/drawtest.js';

// rounds with each way's times (one at a time, the page's part, four in a row), slowing as a phone warms up
const rounds = (ways, n = 12) => Object.fromEntries(Object.entries(ways).map(([k, [one, page, row]]) => [k, Array.from({ length: n }, (_, i) => {
  const hot = 1 + i * 0.04, wob = 0.05 * Math.sin(i * 2.3 + one);
  return { one: one * hot + wob, page: page * hot, row: row * hot + wob };
})]));

test('the draw-call test: a clear saving, a clear miss, and one too close to call', () => {
  const yes = judge(rounds({ empty: [0.5, 0, 0.2], now: [5, 1, 4], shared: [2.6, 0.5, 2.2] }), 1);
  assert.equal(yes.verdict, 'yes'); assert.equal(yes.best, 'shared'); assert.ok(Math.abs(yes.ways.shared.saves.by - 2.9) < 0.3, `saves ${yes.ways.shared.saves.by}`);
  assert.equal(judge(rounds({ empty: [0.5, 0, 0.2], now: [3, 1, 2.5], shared: [2.7, 0.6, 2.4] }), 1).verdict, 'no');
  const close = rounds({ empty: [0.5, 0, 0.2], now: [3, 1, 2.5], shared: [2.2, 0.6, 1.8] });
  close.now.forEach((r, i) => { r.one += i % 2 ? 0.6 : -0.3; });
  assert.equal(judge(close, 1).verdict, 'close');
});

test('the draw-call test: where scripts run slowly the page\'s own share is left out of the verdict', () => {
  const r = rounds({ empty: [0.5, 0, 0.2], now: [9, 6, 8], shared: [5, 2.5, 4.5] });   // 4 ms saved, 3.5 of them the page's own
  assert.equal(judge(r, 1).verdict, 'yes');
  const slow = judge(r, GATE.slowProbe * 3);
  assert.equal(slow.slow, true); assert.equal(slow.verdict, 'no'); assert.ok(slow.ways.shared.saves.by < 1);
});

test('the draw-call test: multi-draw is only the best way when it beats the simpler one by more than the noise', () => {
  assert.equal(judge(rounds({ empty: [0.5, 0, 0.2], now: [5, 1, 4], shared: [2.6, 0.5, 2.2], multi: [2.58, 0.1, 2.2] }), 1).best, 'shared');
  assert.equal(judge(rounds({ empty: [0.5, 0, 0.2], now: [5, 1, 4], shared: [2.6, 0.5, 2.2], multi: [1.4, 0.1, 1.1] }), 1).best, 'multi');
  assert.deepEqual(paired([3, 4, 5], [1, 2, 3]), { by: 2, spread: 0 });
});
