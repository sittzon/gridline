// LAN discovery (server/discovery.js): the query gets one small JSON answer; anything else, none.
import test from 'node:test';
import assert from 'node:assert/strict';
import dgram from 'node:dgram';
import { startDiscovery, privateV4, serverName, QUERY } from '../server/discovery.js';

function ask(port, payload, ms = 400) {
  return new Promise((done) => {
    const s = dgram.createSocket('udp4'), got = [];
    s.on('message', (m) => got.push(m.toString()));
    s.bind(0, '127.0.0.1', () => s.send(payload, port, '127.0.0.1'));
    setTimeout(() => { s.close(); done(got); }, ms);
  });
}

test('discovery answers the query with the server and its battle, and nothing else', async () => {
  const port = 40000 + Math.floor(Math.random() * 20000);
  const d = startDiscovery({ port, name: 'Test', status: () => ({ port: 8080, map: 'Opus Crossing', humans: 2, players: 24, max: 32 }) });
  await new Promise((r) => setTimeout(r, 100));
  const [answer, ...more] = await ask(port, QUERY);
  assert.equal(more.length, 0);
  const r = JSON.parse(answer);
  assert.deepEqual({ ...r, id: undefined }, { gridline: 1, id: undefined, name: 'Test', port: 8080, map: 'Opus Crossing', humans: 2, players: 24, max: 32 });
  assert.equal(r.id, d.id);
  assert.deepEqual(await ask(port, 'GRIDLINE?0'), []);
  assert.deepEqual(await ask(port, QUERY + ' and a lot more bytes than a query has, to bounce'), []);
  d.close();
});

test('only private, link-local and loopback addresses are answered', () => {
  for (const a of ['10.1.2.3', '172.16.0.1', '172.31.255.1', '192.168.1.20', '169.254.3.4', '127.0.0.1', '100.100.1.1', '::ffff:192.168.0.2']) assert.ok(privateV4(a), a);
  for (const a of ['8.8.8.8', '172.32.0.1', '192.169.0.1', '100.128.0.1', '::1', 'fe80::1']) assert.ok(!privateV4(a), a);
  assert.equal(serverName({ SERVER_NAME: 'Den <script>' }), 'Den script');
});
