import test from 'node:test';
import assert from 'node:assert/strict';
import { springTo, mat4 } from '../core/math.js';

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

test('mat4.between: a unit box stretched from one point to the other, its sides square to the way and to each other', () => {
  const at = (m, x, y, z) => mat4.transformPoint(m, x, y, z), near = (a, b) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 1e-6, `${a} is ${b}`));
  for (const [p, q, face] of [[[1, 2, 3], [4, 6, 3]], [[0, 0, 0], [0, 5, 0]], [[2, 1, -4], [-3, 1, 7]], [[1, 0, 2], [3, 4, -1], [0, 0, 1]]]) {
    const m = mat4.between(mat4.create(), p, q, 0.2, 0.5, face), L = Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]);
    near(at(m, 0, -0.5, 0), p); near(at(m, 0, 0.5, 0), q);
    const X = [m[0], m[1], m[2]], Y = [m[4], m[5], m[6]], Z = [m[8], m[9], m[10]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    near([Math.hypot(...X), Math.hypot(...Y), Math.hypot(...Z)], [0.2, L, 0.5]);
    near([dot(X, Y), dot(Y, Z), dot(Z, X)], [0, 0, 0]);
    if (face) assert.ok(dot(X, face) > 0, 'its x side turned the way asked');
  }
});
