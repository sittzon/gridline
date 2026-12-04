// The motion capture tool (tools/mocap): the clock estimate, and the phone link's pairing and signalling.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import https from 'node:https';
import { ClockSync } from '../tools/mocap/clock.js';
import { createMocap } from '../tools/mocap/server.js';
import { qrMatrix } from '../tools/mocap/qr.js';

test('mocap: the clock offset comes from the quickest pings', () => {
  const c = new ClockSync();
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const OFF = 123456.7;   // the camera's clock ahead of the desk's
  for (let i = 0; i < 80; i++) {
    const a = i * 250, up = 2 + rnd() * (i % 5 ? 3 : 40), down = 2 + rnd() * (i % 7 ? 3 : 60);   // now and then a slow leg one way
    c.add(a, a + up + OFF, a + up + down);
  }
  assert.ok(c.ready);
  assert.ok(Math.abs(c.offset - OFF) < 1.5, `offset ${c.offset}`);
  assert.ok(Math.abs(c.toDesk(5000 + OFF) - 5000) < 1.5);
});

test('mocap: the QR code holds a phone link', () => {
  const m = qrMatrix('https://192.168.100.200:8448/cam.html#abcdefghijklmnopqrstuvwxyz01');
  assert.ok(m.length >= 21 && m.every((r) => r.length === m.length));
});

const get = (port, path, opts = {}) => fetch(`http://127.0.0.1:${port}${path}`, { ...opts, headers: { 'X-Mocap': '1', ...(opts.headers || {}) } });
function phone(port, path, body) {
  return new Promise((resolve, reject) => {
    const req = https.request({ host: '127.0.0.1', port, path, method: body ? 'POST' : 'GET', rejectUnauthorized: false, agent: false, headers: body ? { 'Content-Type': 'application/json' } : {} }, (res) => {
      let s = ''; res.on('data', (d) => { s += d; }); res.on('end', () => resolve({ status: res.statusCode, body: /json/.test(res.headers['content-type'] || '') ? JSON.parse(s) : s }));
    });
    req.on('error', reject);
    req.end(body ? JSON.stringify(body) : undefined);
  });
}

test('mocap: a phone with the token hands its offer to the desk and gets the answer', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'mocap-'));
  const m = await createMocap({ port: 0, linkPort: 18448, stateDir: dir, log: () => {} });
  try {
    assert.equal((await fetch(`http://127.0.0.1:${m.port}/api/link`)).status, 403, 'no header, no answer');
    assert.equal((await get(m.port, '/api/link', { headers: { Origin: 'http://evil.example' } })).status, 403);
    const info = await (await get(m.port, '/api/link')).json();
    const token = m.link.token, lp = m.link.port;
    if (info.ok) assert.ok(info.url.endsWith(`#${token}`));
    assert.equal((await phone(lp, '/link/offer', { token: 'nope', dev: 'a', sdp: 'x' })).status, 403);
    assert.equal((await phone(lp, '/desk.js')).status, 404, 'the LAN gets the phone page only');
    assert.equal((await phone(lp, '/cam.html')).status, 200);
    const waiting = get(m.port, '/api/offer?after=0').then((r) => r.json());
    const { body: { id } } = await phone(lp, '/link/offer', { token, dev: 'ph1', name: 'Test phone', sdp: 'v=0 offer' });
    const o = await waiting;
    assert.deepEqual([o.id, o.dev, o.name, o.sdp], [id, 'ph1', 'Test phone', 'v=0 offer']);
    const answer = phone(lp, `/link/answer?id=${id}&token=${token}`);
    assert.equal((await get(m.port, '/api/answer', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, sdp: 'v=0 answer' }) })).status, 200);
    assert.equal((await answer).body.sdp, 'v=0 answer');
    // the same phone again: its earlier offer is gone
    const { body: { id: id2 } } = await phone(lp, '/link/offer', { token, dev: 'ph1', name: 'Test phone', sdp: 'v=0 again' });
    assert.equal(m.link.nextOffer(0).id, id2);
  } finally {
    await m.close();
    await rm(dir, { recursive: true, force: true });
  }
});
