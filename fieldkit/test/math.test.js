import test from 'node:test';
import assert from 'node:assert/strict';
import { springTo } from '../core/math.js';

test('springTo: the spring as stepped finely, however long the step', () => {
  for (const [k, c] of [[260, 16], [90, 13], [110, 15]]) for (const dt of [1 / 120, 1 / 60, 1 / 15, 0.24, 1 / 3, 2]) {
    const S = { p: 0.3, v: -2 }, F = { p: 0.3, v: -2 };
    for (let i = 0; i < 12; i++) {
      const to = i % 3 ? 0.1 : -0.2, n = Math.ceil(dt / 2e-5), h = dt / n;
      springTo(S, 'p', 'v', to, dt, k, c);
      for (let j = 0; j < n; j++) { F.v += (k * (to - F.p) - c * F.v) * h; F.p += F.v * h; }
      assert.ok(Math.abs(S.p - F.p) < 1e-3 && Math.abs(S.v - F.v) < 2e-2, `k ${k} c ${c} dt ${dt}: ${S.p} ${S.v} against ${F.p} ${F.v}`);
    }
  }
});
