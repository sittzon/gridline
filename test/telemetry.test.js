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
    assert.deepEqual(await (await fetch(url)).json(), { on: true }, 'a GET says whether to send');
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
  await withServer({ enabled: false }, async ({ post, url, dir }) => {
    assert.equal(await post(batch()), 404);
    assert.equal((await fetch(url)).status, 404, 'TELEMETRY=0: a GET 404 too, and the device stops for good');
    await settle();
    assert.deepEqual(readdirSync(dir), []);
  });
});

test('telemetry: the admin pauses it and turns it back on, and a restart keeps the pause; TELEMETRY=0 can’t be turned on', async () => {
  await withServer({}, async ({ post, dir }) => {
    const again = createTelemetry({ dir });   // (the switch is the server's: one per process)
    assert.deepEqual(again.state(), { env: true, on: true });
    assert.equal(again.set(false).ok, true);
    assert.deepEqual(again.state(), { env: true, on: false });
    assert.deepEqual(createTelemetry({ dir }).state(), { env: true, on: false }, 'a restart keeps the pause');
    const t = createTelemetry({ dir }), srv = http.createServer((req, res) => t.route(req, res));
    await new Promise((r) => srv.listen(0, '127.0.0.1', r));
    const url = `http://127.0.0.1:${srv.address().port}/api/telemetry`, send = () => fetch(url, { method: 'POST', body: JSON.stringify(batch()) }).then((r) => r.status);
    try {
      assert.equal(await send(), 404, 'paused: 404, so devices stop sending');
      assert.deepEqual(await (await fetch(url)).json(), { on: false }, 'and a GET says so: devices pause without a reload');
      assert.match(t.set(true).msg, /on/);
      assert.equal(await send(), 204);
      await settle();
      assert.equal(lines(dir).length, 1);
    } finally { srv.close(); }
    assert.equal(createTelemetry({ dir }).state().on, true, 'and on again after a restart');
    void post;
  });
  const off = createTelemetry({ dir: join(tmpdir(), 'gl-tele-none'), enabled: false });
  assert.equal(off.set(true).ok, false);
  assert.deepEqual(off.state(), { env: false, on: false });
});

test('a batch of errors the page threw is accepted on its own, and a malformed one is not', () => {
  // (public/js/telemetry.js: each distinct error is counted and sent with the next batch - a frame loop throwing every
  // frame stops the picture while the game runs on, and nothing had said so)
  assert.equal(checkBatch({ session: 'abcd1234abcd1234', kind: 'samples', device: {}, samples: [], errors: [{ msg: 'x is not defined', where: 'models.js:1345:9', n: 238 }] }), null);
  assert.equal(checkBatch({ session: 'abcd1234abcd1234', kind: 'samples', device: {}, samples: [], errors: 'oops' }), 'bad errors');
});
