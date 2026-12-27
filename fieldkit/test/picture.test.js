import test from 'node:test';
import assert from 'node:assert/strict';
import { webpParts, unfilter, isWebKit, withAlpha } from '../assets/picture.js';

const u32 = (n) => [n & 255, n >> 8 & 255, n >> 16 & 255, n >>> 24], text = (s) => [...s].map((c) => c.charCodeAt(0));
const chunk = (name, d) => [...text(name), ...u32(d.length), ...d, ...(d.length & 1 ? [0] : [])];
const webp = (...chunks) => { const body = [...text('WEBP'), ...chunks.flat()]; return new Uint8Array([...text('RIFF'), ...u32(body.length), ...body]); };
const vp8x = (w, h) => chunk('VP8X', [0x10, 0, 0, 0, ...u32(w - 1).slice(0, 3), ...u32(h - 1).slice(0, 3)]);

test('a WebP with alpha is taken apart into two files of one opaque picture each', () => {
  const p = webpParts(webp(vp8x(700, 1025), chunk('ALPH', [1 | 2 << 2 | 1 << 4, 9, 8, 7]), chunk('VP8 ', [1, 2, 3, 4, 5])));
  assert.deepEqual([p.w, p.h, p.filter], [700, 1025, 2]);
  assert.deepEqual([...p.colour], [...webp(chunk('VP8 ', [1, 2, 3, 4, 5]))]);
  const size = 699 + 1024 * 2 ** 14;   // (the lossless codec's header: its signature, 14 bits of width - 1, 14 of height - 1, no alpha of its own, version 0)
  assert.deepEqual([...p.alpha], [...webp(chunk('VP8L', [0x2f, ...u32(size), 9, 8, 7]))]);
  assert.deepEqual([...webpParts(webp(vp8x(2, 1), chunk('ALPH', [0, 50, 60]), chunk('VP8 ', [1]))).raw], [50, 60]);
  assert.equal(webpParts(webp(chunk('VP8 ', [1, 2, 3]), chunk('XXXX', [0, 0, 0, 0, 0, 0, 0, 0]))), null, 'an opaque one: as it is');
  assert.equal(webpParts(new Uint8Array(40)), null);
});

test('the alpha\'s predictions are undone, each way it may be filtered', () => {
  const w = 13, h = 9, A = Uint8Array.from({ length: w * h }, (_, i) => (i * 73 + (i >> 3) * 41) & 255);
  for (const f of [0, 1, 2, 3]) {
    const e = A.map((v, i) => { const x = i % w, y = i / w | 0, L = x ? A[i - 1] : 0, U = y ? A[i - w] : 0; if (!f) return v; return v - (!y ? L : !x ? U : f === 1 ? L : f === 2 ? U : Math.max(0, Math.min(255, L + U - A[i - w - 1]))); });
    assert.deepEqual([...unfilter(e, w, h, f)], [...A], `filter ${f}`);
  }
});

test('which browsers spoil such a picture: WebKit, on a phone whatever it calls itself', () => {
  const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/';
  assert.equal(isWebKit(mac + '605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15'), true);
  assert.equal(isWebKit('Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/137.0 Mobile/15E148 Safari/604.1'), true);
  assert.equal(isWebKit(mac + '537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36'), false);
  assert.equal(isWebKit('Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:139.0) Gecko/20100101 Firefox/139.0'), false);
});

test('an opaque lossy WebP given a solid alpha: its colour stream as it was, and nothing else touched', () => {
  for (const [w, h] of [[7, 5], [2048, 1024], [16, 16]]) {   // (an odd count of texels: the chunk is padded)
    const vp8 = [0x10, 0x20, 0x30, 0x9d, 0x01, 0x2a, w & 255, w >> 8, h & 255, h >> 8, 1, 2, 3], one = webp(chunk('VP8 ', vp8)), p = webpParts(withAlpha(one));
    assert.deepEqual([p.w, p.h, p.filter, p.raw.length], [w, h, 0, w * h]);
    assert.ok(p.raw.every((v) => v === 255)); assert.deepEqual([...p.colour], [...one]);
  }
  const has = webp(vp8x(2, 1), chunk('ALPH', [0, 50, 60]), chunk('VP8 ', [1]), chunk('XXXX', [0, 0, 0, 0]));
  assert.equal(withAlpha(has), has, 'one with an alpha: as it is');
});
