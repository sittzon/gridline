// What anyone who can reach a server can send it: malformed request targets and upgrades reset mid-answer mustn't
// take the process down.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { createArenaServer } from '../examples/arena/server.js';

const UPGRADE = 'Connection: Upgrade\r\nUpgrade: websocket\r\n';
// one raw request; the first line of the answer (reset: hang up with a TCP reset as soon as it's sent)
const raw = (port, target, headers = '', reset = false) => new Promise((resolve) => {
  let got = '';
  const s = net.connect(port, '127.0.0.1', () => s.write(`GET ${target} HTTP/1.1\r\nHost: x\r\n${headers}\r\n`, () => { if (reset) s.resetAndDestroy(); }));
  s.on('data', (d) => { got += d; s.destroy(); });
  s.on('error', () => {});
  s.on('close', () => resolve(got.split('\r\n')[0]));
  s.setTimeout(2000, () => s.destroy());
});

test('malformed targets and reset upgrades leave the server up', async () => {
  const srv = await createArenaServer({ port: 0, bots: 0 });
  try {
    assert.match(await raw(srv.port, '//'), / 400 /);
    assert.match(await raw(srv.port, '//', UPGRADE), / 400 /);
    for (let i = 0; i < 20; i++) await raw(srv.port, '/elsewhere', UPGRADE, true);
    await new Promise((r) => setTimeout(r, 100));   // (the write errors arrive a moment later)
    assert.match(await raw(srv.port, '/elsewhere', UPGRADE), / 404 /);
  } finally { await srv.close(); }
});
