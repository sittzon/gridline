import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync, utimesSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import { encodePack, openPack } from '../assets/meshpack.js';
import { createStaticHost } from '../server/static.js';

const own = (u) => u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength);

test('a pack gives back every byte: words that wrap, small and large indices, an empty mesh, a raw section', () => {
  let s = 7; const rnd = () => (s = (Math.imul(s, 1103515245) + 12345) >>> 0) >>> 8;
  const layout = { stride: 8, words: [0, 2], skip: [5] };
  const mesh = (name, n, big) => {
    const verts = Uint8Array.from({ length: n * 8 }, (_, i) => (i % 8 === 5 ? 0 : rnd())), T = big ? Uint32Array : Uint16Array;
    return { name, verts, idx: T.from({ length: n ? 300 : 0 }, (_, i) => (i === 0 ? n - 1 : i === 1 ? 0 : rnd() % n)), tag: name + '!' };
  };
  for (const list of [[mesh('a', 40), mesh('none', 0), mesh('b', 65536)], [mesh('c', 70000, true), mesh('d', 3)]]) {
    const raw = Uint8Array.of(1, 2, 3, 4, 5), P = openPack(own(encodePack(list, layout, { raw, more: 'x' })));
    assert.equal(P.head.more, 'x'); assert.deepEqual([...P.raw.subarray(0, 5)], [...raw]); assert.equal(P.raw.byteOffset % 4, 0);
    for (const m of list) { const g = P.meshes[m.name]; assert.equal(g.tag, m.tag); assert.deepEqual(g.verts(), m.verts); assert.deepEqual(g.idx(), m.idx); }
  }
  // meshes whose vertex ends sooner than the pack's, first, between and last: the planes past it leave them out
  const short = (name, n) => { const m = mesh(name, n); return { ...m, stride: 4, verts: m.verts.subarray(0, n * 4) }; };
  for (const list of [[short('a', 9), mesh('b', 40), short('c', 300), mesh('d', 7)], [mesh('a', 5), short('b', 6)]]) {
    const P = openPack(own(encodePack(list, layout)));
    for (const m of list) { assert.deepEqual(P.meshes[m.name].verts(), m.verts, m.name); assert.deepEqual(P.meshes[m.name].idx(), m.idx, m.name); }
  }
  assert.throws(() => openPack(new ArrayBuffer(16)), /not a mesh pack/);
  const whole = encodePack([mesh('a', 4)], layout);
  assert.throws(() => openPack(own(whole.subarray(0, whole.length - 1))), /cut short/);
});

test('derived files: made from others, served compressed, made again in dev when one changes; the one they replace still served', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'derive-')), src = join(dir, 'a.bin');
  const get = (host, url, ae = '') => new Promise((res) => { const out = { code: 0, h: null }; host.serve({ method: 'GET', headers: { 'accept-encoding': ae } }, { writeHead: (c, h) => { out.code = c; out.h = h; }, end: (b) => res({ ...out, body: b }), on() { return this; }, once() { return this; }, emit() { return true; }, write(b) { out.part = Buffer.concat([out.part || Buffer.alloc(0), b]); return true; } }, url); });
  try {
    writeFileSync(src, 'x'.repeat(2000));
    let made = 0;
    const derive = [{ url: '/a.pk', from: [src], replaces: ['/a.bin'], make: () => { made++; return Buffer.from('y'.repeat(3000) + made); } }, { url: '/bad.pk', from: [src], make: () => { throw new Error('no'); } }];
    const host = createStaticHost({ mounts: [['/', dir]], derive, log: () => {}, sw: { name: 'toy' } });
    const br = await get(host, '/a.pk', 'br'), gz = await get(host, '/a.pk', 'gzip'), none = await get(host, '/a.pk');
    assert.equal(brotliDecompressSync(br.body).length, 3001); assert.equal(gunzipSync(gz.body).length, 3001); assert.equal(none.body.length, 3001);
    assert.equal((await get(host, '/bad.pk')).code, 404);
    assert.equal((await get(host, '/a.bin', 'br')).h['Content-Encoding'], undefined, 'the plain one: as it is');
    const sw = String(host.resolve('/sw.js').body); assert.ok(sw.includes('"/a.pk"') && !sw.includes('/bad.pk'));
    const dev = createStaticHost({ mounts: [['/', dir]], derive, dev: true, log: () => {} }), before = made;
    await get(dev, '/a.pk'); await get(dev, '/a.pk'); assert.equal(made, before + 1);
    utimesSync(src, new Date(), new Date(Date.now() + 5000)); await get(dev, '/a.pk'); assert.equal(made, before + 2);
  } finally { rmSync(dir, { recursive: true }); }
});
