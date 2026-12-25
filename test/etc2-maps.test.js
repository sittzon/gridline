// The soldiers' half-size maps compressed at build time for phones and tablets (tools/blender/etc2-maps.js, the format
// writeEtc2File / readEtc2File / fetchEtc2 in public/js/texcompress.js): one beside every map characters.json names,
// made from the WebP as it is now (a map rebuilt without them would be drawn stale on a phone), each a whole mip chain
// of ETC2 + EAC blocks; and what the page unpacks is what the build wrote.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { smallMaps, etc2Of, upToDate } from '../tools/blender/etc2-maps.js';
import { readEtc2File, writeEtc2File, fetchEtc2, mipChain, encodeLevel } from '../public/js/texcompress.js';

const models = join(resolve(dirname(fileURLToPath(import.meta.url)), '..'), 'public', 'models');

test('every half-size map has its .etc2, made from the WebP as it is now', () => {
  const maps = smallMaps(models);
  assert.ok(maps.length >= 24, `${maps.length} maps`);   // (each class's body and first-person arms, albedo and normal)
  const stale = maps.filter((m) => !upToDate(m)).map((m) => etc2Of(m).split('/').pop());
  assert.deepEqual(stale, [], 'run node tools/blender/etc2-maps.js');
});

test('each holds a whole mip chain of 16-byte blocks', () => {
  for (const m of smallMaps(models)) {
    const f = readEtc2File(gunzipSync(readFileSync(etc2Of(m))));
    let w = f.width, h = f.height;
    assert.equal(f.levels.length, Math.floor(Math.log2(Math.max(w, h))) + 1, m);
    for (const l of f.levels) {
      assert.deepEqual([l.w, l.h], [w, h], m);
      assert.equal(l.data.byteLength, Math.ceil(w / 4) * Math.ceil(h / 4) * 16, m);
      w = Math.max(1, w >> 1); h = Math.max(1, h >> 1);
    }
  }
});

test('a map of 768 a side, whose chain ends 6, 3, 1, comes back whole', () => {
  const n = 768, px = new Uint8Array(n * n * 4);
  for (let y = 0, i = 0; y < n; y++) for (let x = 0; x < n; x++, i += 4) { px[i] = x / 3; px[i + 1] = y / 3; px[i + 2] = (x ^ y) & 255; px[i + 3] = 200; }
  const chain = mipChain(px, n, n), levels = chain.map((l) => ({ w: l.w, h: l.h, data: encodeLevel('etc2', l.data, l.w, l.h) }));
  assert.deepEqual(chain.map((l) => [l.w, l.h]), [768, 384, 192, 96, 48, 24, 12, 6, 3, 1].map((s) => [s, s]));
  const three = chain[8].data;   // (the 1 after it is the mean of four of these nine: a level drawn only where the whole map is a pixel)
  [127, 127, 127, 200].forEach((v, k) => { let m = 0; for (let i = k; i < 36; i += 4) m += three[i] / 9; assert.ok(Math.abs(m - v) <= 4, `the map's mean at 3 x 3, channel ${k}: ${m}`); });
  const back = readEtc2File(writeEtc2File(n, n, levels, new Uint8Array(32)));
  assert.deepEqual([back.width, back.height, back.levels.length], [n, n, 10]);
  back.levels.forEach((l, i) => {
    assert.deepEqual([l.w, l.h, l.data.byteLength], [chain[i].w, chain[i].h, Math.ceil(l.w / 4) ** 2 * 16]);
    assert.equal(Buffer.compare(Buffer.from(l.data), Buffer.from(levels[i].data)), 0, `level ${i}`);
  });
});

test('the page unpacks what the build wrote', async () => {
  const px = new Uint8Array(32 * 16 * 4).map((_, i) => (i * 37) & 255);
  const levels = mipChain(px, 32, 16).map((l) => ({ w: l.w, h: l.h, data: encodeLevel('etc2', l.data, l.w, l.h) }));
  const src = new Uint8Array(32).map((_, i) => i * 7);
  const file = writeEtc2File(32, 16, levels, src), back = readEtc2File(file);
  assert.deepEqual([back.width, back.height, back.levels.length], [32, 16, levels.length]);
  back.levels.forEach((l, i) => assert.deepEqual([l.w, l.h, [...l.data]], [levels[i].w, levels[i].h, [...levels[i].data]]));
  assert.equal(back.src, Buffer.from(src).toString('hex'));
  const real = etc2Of(smallMaps(models)[0]), fetchWas = globalThis.fetch;
  globalThis.fetch = async () => new Response(readFileSync(real));
  try {
    const got = await fetchEtc2('/models/x.etc2'), want = readEtc2File(gunzipSync(readFileSync(real)));
    assert.equal(got.src, want.src);
    assert.ok(got.levels.every((l, i) => Buffer.compare(Buffer.from(l.data), Buffer.from(want.levels[i].data)) === 0));
  } finally { globalThis.fetch = fetchWas; }
});
