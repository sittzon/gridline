import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cloudTexels, CLOUD_MAP as S, CLOUD_LOW, CLOUD_SPAN } from '../public/js/cloudmap.js';
import { hash12 } from '../public/js/grasscells.js';

// shaders.js cloudShadow's light for a thickness, how broken the cloud is
const light = (cloud, v) => { const thr = 0.66 - 0.3 * cloud, t = Math.max(0, Math.min(1, (v - thr) / 0.16)); return 1 - t * t * (3 - 2 * t) * 0.72; };
const noise = (x, y) => { const i = Math.floor(x), j = Math.floor(y), a = x - i, b = y - j, u = a * a * (3 - 2 * a), v = b * b * (3 - 2 * b); return (hash12(i, j) * (1 - u) + hash12(i + 1, j) * u) * (1 - v) + (hash12(i, j + 1) * (1 - u) + hash12(i + 1, j + 1) * u) * v; };

test("the clouds' shadow kept as a picture: as much shade as the noise it stands for, and no seam where it repeats", () => {
  const T = cloudTexels(), at = (i, j) => T[((j % S + S) % S) * S + (i % S + S) % S] / 255 * CLOUD_SPAN + CLOUD_LOW;
  for (const cloud of [0.15, 0.3, 0.5, 0.7]) {
    let kept = 0, all = 0; const n = 60000;
    for (let q = 0; q < S * S; q++) kept += light(cloud, at(q % S, Math.floor(q / S))) / (S * S);
    for (let q = 0; q < n; q++) { const x = (q * 0.7548776662) % 1 * 400, y = (q * 0.5698402910) % 1 * 400; all += light(cloud, noise(x, y) * 0.62 + noise(x * 2.3 + 7.1, y * 2.3 + 7.1) * 0.28 + noise(x * 5.1 + 3.3, y * 5.1 + 3.3) * 0.1) / n; }
    assert.ok(Math.abs(kept - all) < 0.01, `cloud ${cloud}: light ${kept.toFixed(3)} for ${all.toFixed(3)}`);
  }
  let seam = 0, inside = 0;
  for (let k = 0; k < S; k++) for (let i = 0; i < S; i++) { const d = Math.max(Math.abs(at(i, k) - at(i + 1, k)), Math.abs(at(k, i) - at(k, i + 1))); if (i === S - 1) seam = Math.max(seam, d); else inside = Math.max(inside, d); }
  assert.ok(seam <= inside, `a step over the seam ${seam.toFixed(3)}, elsewhere at most ${inside.toFixed(3)}`);
});
