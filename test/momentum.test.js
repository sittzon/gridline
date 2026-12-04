// The war past the edge follows the score (shared/momentum.js): the side ahead on tickets fires more, the side behind
// less (never not at all) and burns harder behind its lines; a draw from the seed, the same on every client.
import test from 'node:test';
import assert from 'node:assert/strict';
import { lead, pressRate, burnRate, goes, MOMENTUM } from '../shared/momentum.js';

test('the side ahead presses, the side behind holds back and burns', () => {
  assert.equal(lead([300, 300], 300, 0), 0);
  assert.equal(lead([300, 150], 300, 0), 0.5);
  assert.equal(lead([300, 150], 300, 1), -0.5);
  assert.equal(lead(null, 300, 0), 0);
  assert.equal(pressRate(0), MOMENTUM.even);
  assert.equal(pressRate(MOMENTUM.full), 1);
  assert.equal(pressRate(-1), MOMENTUM.min);
  for (let l = -1; l < 1; l += 0.05) assert.ok(pressRate(l + 0.05) >= pressRate(l), 'more the further ahead');
  assert.equal(burnRate(0), 1); assert.equal(burnRate(0.3), 1);
  assert.equal(burnRate(-1), 1 + MOMENTUM.burn);
  // over many salvos, a side goes on about its rate's share; the same draw every time
  for (const rate of [0.25, 0.7, 1]) {
    let n = 0;
    for (let i = 0; i < 2000; i++) if (goes(42, 1, 0, i, rate)) n++;
    assert.ok(Math.abs(n / 2000 - rate) < 0.04, `${rate}: ${n / 2000}`);
  }
  for (let i = 0; i < 50; i++) assert.equal(goes(7, 2, 1, i, 0.5), goes(7, 2, 1, i, 0.5));
  // a higher rate keeps every salvo a lower one went on (the draw is the same; only the bar moves)
  for (let i = 0; i < 200; i++) if (goes(9, 3, 0, i, 0.4)) assert.ok(goes(9, 3, 0, i, 0.8));
});
