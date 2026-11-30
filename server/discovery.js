// LAN discovery: answers "any Gridline servers here?" on UDP (DISCOVERY_PORT, default 47080), so a desktop app on the
// same network finds this server without being told its address (electron/discovery.cjs asks every 10 s by broadcast).
// The query is the bytes of QUERY; the answer one small JSON object: { gridline: 1, id, name, port, https, version,
// map, humans, players, max, matches }. Only queries from private, link-local or loopback addresses are answered, at
// most a few a second per address, and the answer is about as small as a query can be large: nothing to reflect off.
// Off with DISCOVERY=0, and when the server listens on loopback only (nobody on the network could join it anyway).
import dgram from 'node:dgram';
import os from 'node:os';
import { randomBytes } from 'node:crypto';

export const DISCOVERY_PORT = 47080;
export const QUERY = 'GRIDLINE?1';

// 10/8, 172.16/12, 192.168/16, 169.254/16 (link-local), 127/8, 100.64/10 (CGNAT, e.g. Tailscale)
export function privateV4(a) {
  const m = /^(?:::ffff:)?(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(a);
  if (!m) return false;
  const [x, y] = [Number(m[1]), Number(m[2])];
  return x === 10 || x === 127 || (x === 172 && y >= 16 && y < 32) || (x === 192 && y === 168) || (x === 169 && y === 254) || (x === 100 && y >= 64 && y < 128);
}

// a server name for the list: SERVER_NAME, else this machine's name (without its domain)
export function serverName(env = process.env) {
  const raw = env.SERVER_NAME || os.hostname().split('.')[0];   // MacBookPro.lan -> MacBookPro
  return String(raw).replace(/[^\p{L}\p{N} _\-.'()]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 40) || 'Gridline server';
}

// status(): what the answer says beyond id and name ({ port, https, version, map, humans, players, max, matches })
export function startDiscovery({ port = DISCOVERY_PORT, name = serverName(), status, log = () => {} }) {
  const id = randomBytes(6).toString('hex');   // one server, however many addresses it's reached on
  const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });   // several servers on one machine all hear a broadcast
  const recent = new Map();   // address -> [window start, count]
  sock.on('message', (msg, from) => {
    if (msg.length > 64 || msg.toString('latin1') !== QUERY || !privateV4(from.address)) return;
    const now = Date.now(), r = recent.get(from.address);
    if (r && now - r[0] < 1000) { if (++r[1] > 5) return; } else recent.set(from.address, [now, 1]);
    if (recent.size > 1024) recent.clear();
    let body;
    try { body = JSON.stringify({ gridline: 1, id, name, ...status() }); } catch { return; }
    sock.send(body, from.port, from.address);
  });
  sock.on('error', (e) => { log(`[discovery] off: ${e.code || e.message}`); try { sock.close(); } catch {} });
  sock.bind(port, '0.0.0.0', () => log(`[discovery] answering on udp ${port} as "${name}"`));
  sock.unref();
  return { id, close: () => { try { sock.close(); } catch {} } };
}
