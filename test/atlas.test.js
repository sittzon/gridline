// The seed atlas (tools/atlas): a level drawn and summed up, and the server building levels in its workers, serving
// them, keeping them for the same generator and refusing other sites.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import http from 'node:http';
import { renderLevel, encodePng, fileId } from '../tools/atlas/render.js';
import { createAtlas } from '../tools/atlas/server.js';

const PNG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

test('atlas: a PNG of the pixels given, read back exactly', () => {
  const w = 3, h = 2, px = new Uint8Array(w * h * 3).map((_, i) => i * 7);
  const png = encodePng(w, h, px);
  assert.deepEqual(png.subarray(0, 8), PNG);
  const idat = png.subarray(png.indexOf('IDAT') + 4, png.indexOf('IEND') - 8), raw = inflateSync(idat);
  for (let y = 0; y < h; y++) assert.deepEqual([...raw.subarray(y * (w * 3 + 1) + 1, (y + 1) * (w * 3 + 1))], [...px.subarray(y * w * 3, (y + 1) * w * 3)]);
});

test('atlas: a seed, a base map and a saved map drawn with their facts', () => {
  const seed = renderLevel('1337');
  assert.deepEqual(seed.png.subarray(0, 8), PNG);
  assert.equal(seed.stats.kind, 'seed');
  assert.equal(seed.stats.seed, 1337);
  assert.equal(seed.stats.biome, 'countryside');
  assert.ok(seed.stats.flags >= 3 && seed.stats.buildings > 0 && seed.stats.roadKm > 0);
  const base = renderLevel('hillside-base');
  assert.equal(base.stats.kind, 'base');
  assert.equal(base.stats.foot, 5);
  const saved = renderLevel('map:hillside', 'stamp');
  assert.equal(saved.stats.kind, 'saved');
  assert.equal(saved.stats.id, 'map.hillside');
  assert.equal(saved.stats.stamp, 'stamp');
  assert.equal(fileId('map:hillside'), 'map.hillside');
});

test('atlas: the server builds its levels, serves them, keeps them, and answers only its own pages', async () => {
  const out = await mkdtemp(join(tmpdir(), 'atlas-'));
  const keys = () => ['1', '2'];
  let atlas = await createAtlas({ port: 0, workers: 2, out, keys });
  const at = (path, init) => fetch(`http://127.0.0.1:${atlas.port}${path}`, init);
  try {
    let state;
    for (let t = 0; t < 300; t++) {   // (up to 30 s)
      state = await (await at('/api/state')).json();
      if (state.levels.length === 2 || state.failed.length) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.deepEqual(state.failed, []);
    assert.deepEqual(state.levels.map((l) => l.key).sort(), ['1', '2']);
    const img = await at('/img/1.png');
    assert.equal(img.status, 200);
    assert.deepEqual(Buffer.from(await img.arrayBuffer()).subarray(0, 8), PNG);
    assert.equal((await at('/img/3.png')).status, 404);
    const page = await at('/');
    assert.match(await page.text(), /Seed <span>Atlas<\/span>/);
    // other sites: another host name, another origin, a rebuild without the page's header
    const otherHost = await new Promise((resolve, reject) => http.get({ host: '127.0.0.1', port: atlas.port, path: '/api/state', headers: { Host: 'evil.example:80' } }, (r) => { r.resume(); resolve(r.statusCode); }).on('error', reject));
    assert.equal(otherHost, 403);
    assert.equal((await at('/api/state', { headers: { Origin: 'http://evil.example' } })).status, 403);
    assert.equal((await at('/api/rebuild', { method: 'POST' })).status, 403);
    // started again on the same generator: nothing to build
    await atlas.close();
    atlas = await createAtlas({ port: 0, workers: 2, out, keys });
    await new Promise((r) => setTimeout(r, 300));
    state = await (await at('/api/state?check')).json();
    assert.equal(state.levels.length, 2);
    assert.equal(state.queued + state.building.length, 0);
    assert.equal((await readdir(out)).length, 1);
  } finally {
    await atlas.close();
    await rm(out, { recursive: true, force: true });
  }
});
