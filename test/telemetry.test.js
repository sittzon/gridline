// server/telemetry.js: device performance batches over plain HTTP, outside the game protocol
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createTelemetry, checkBatch } from '../server/telemetry.js';

const batch = (n = 1) => ({ session: 'abcdef0123456789', device: { ua: 'test', gpu: 'x' }, samples: Array.from({ length: n }, (_, i) => ({ t: i * 20, fps: 60 })) });

async function withServer(opts, fn) {
  const dir = mkdtempSync(join(tmpdir(), 'gl-tele-'));
  const t = createTelemetry({ dir, level: () => ({ key: 'map:opus-crossing' }), ...opts });
  const srv = http.createServer((req, res) => t.route(req, res));
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${srv.address().port}/api/telemetry`;
  const post = (body) => fetch(url, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body), headers: { 'Content-Type': 'application/json' } }).then((r) => r.status);
  try { await fn({ post, url, dir }); } finally { srv.close(); rmSync(dir, { recursive: true, force: true }); }
}
const lines = (dir) => readdirSync(dir).flatMap((f) => readFileSync(join(dir, f), 'utf8').trim().split('\n')).filter(Boolean).map((l) => JSON.parse(l));
const settle = () => new Promise((r) => setTimeout(r, 50));

test('telemetry: a batch is stored as one line with the level and the time', async () => {
  await withServer({}, async ({ post, dir }) => {
    assert.equal(await post(batch(3)), 204);
    await settle();
    const got = lines(dir);
    assert.equal(got.length, 1);
    assert.equal(got[0].level.key, 'map:opus-crossing');
    assert.equal(got[0].samples.length, 3);
    assert.ok(got[0].at);
  });
});

test('telemetry: refuses junk, oversized bodies, GETs, and floods', async () => {
  await withServer({}, async ({ post, url, dir }) => {
    assert.equal(await post('not json'), 400);
    assert.equal(await post({ session: 'x', device: {}, samples: [] }), 400);
    assert.equal(await post({ ...batch(), samples: Array(41).fill({}) }), 400);
    assert.equal(await post({ ...batch(), pad: 'x'.repeat(70000) }).catch(() => 413), 413);
    assert.equal((await fetch(url)).status, 404);
    const statuses = [];
    for (let i = 0; i < 8; i++) statuses.push(await post(batch()));
    assert.ok(statuses.includes(429), 'the token bucket runs out');
    await settle();
    assert.ok(lines(dir).length <= 6);
  });
  assert.equal(checkBatch(batch()), null);
  assert.equal(checkBatch({ ...batch(), samples: [], events: [{ kind: 'contextLost' }] }), null);
  assert.equal(checkBatch({ session: 'abcdef0123456789', kind: 'bench', device: {}, bench: { views: [] } }), null);
  assert.equal(checkBatch({ session: 'abcdef0123456789', kind: 'bench', device: {} }), 'no bench');
  assert.equal(checkBatch({ ...batch(), kind: 'other' }), 'bad kind');
});

test('telemetry: off answers 404 and writes nothing', async () => {
  await withServer({ enabled: false }, async ({ post, dir }) => {
    assert.equal(await post(batch()), 404);
    await settle();
    assert.deepEqual(readdirSync(dir), []);
  });
});

test('a batch of errors the page threw is accepted on its own, and a malformed one is not', () => {
  // (public/js/telemetry.js: each distinct error is counted and sent with the next batch - a frame loop throwing every
  // frame stops the picture while the game runs on, and nothing had said so)
  assert.equal(checkBatch({ session: 'abcd1234abcd1234', kind: 'samples', device: {}, samples: [], errors: [{ msg: 'x is not defined', where: 'models.js:1345:9', n: 238 }] }), null);
  assert.equal(checkBatch({ session: 'abcd1234abcd1234', kind: 'samples', device: {}, samples: [], errors: 'oops' }), 'bad errors');
});
