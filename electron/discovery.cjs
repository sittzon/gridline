// Finds Gridline servers on the local network: every 10 s a broadcast of the query server/discovery.js answers, out
// of every network card (its subnet's broadcast address) and to 255.255.255.255. What answers is kept while it keeps
// answering: a server missing for 25 s (two scans and a half) is dropped. onChange gets the list when it changes.
const dgram = require('node:dgram');
const os = require('node:os');

const PORT = Number(process.env.DISCOVERY_PORT) || 47080;
const QUERY = 'GRIDLINE?1';
const EVERY = 10000, FORGET = 25000;

function broadcastAddresses() {
  const out = new Set(['255.255.255.255']);
  for (const a of Object.values(os.networkInterfaces()).flat()) {
    if (!a || a.family !== 'IPv4' || a.internal) continue;
    const ip = a.address.split('.').map(Number), mask = a.netmask.split('.').map(Number);
    out.add(ip.map((b, i) => (b | (~mask[i] & 255))).join('.'));
  }
  return [...out];
}

const ownAddresses = () => new Set(['127.0.0.1', ...Object.values(os.networkInterfaces()).flat().filter((a) => a && a.family === 'IPv4').map((a) => a.address)]);
const clip = (v, n) => String(v ?? '').slice(0, n);
const num = (v) => (Number.isFinite(Number(v)) ? Math.max(0, Math.min(9999, Math.round(Number(v)))) : 0);

// isOwn(address, port): an answer from a server to leave out (this app's own local one)
function startDiscovery({ onChange = () => {}, isOwn = () => false } = {}) {
  const found = new Map();   // server id -> entry
  let sock = null, timer = null, signature = '';

  const list = () => [...found.values()].sort((a, b) => b.humans - a.humans || a.name.localeCompare(b.name));
  function changed() {
    const sig = JSON.stringify(list().map((s) => [s.url, s.name, s.map, s.humans, s.players]));
    if (sig !== signature) { signature = sig; onChange(list()); }
  }

  function onMessage(msg, from) {
    if (msg.length > 2048) return;
    let r;
    try { r = JSON.parse(msg.toString('utf8')); } catch { return; }
    if (!r || r.gridline !== 1 || typeof r.id !== 'string') return;
    const port = num(r.port);
    if (!port || isOwn(from.address, port)) return;
    const mine = ownAddresses().has(from.address);
    const prev = found.get(r.id);
    // one server answering on several addresses (loopback and LAN, two cards): keep the address it was first seen on,
    // except that a server on this machine is reached on loopback
    const host = prev && !mine ? prev.host : mine ? '127.0.0.1' : from.address;
    found.set(r.id, {
      id: clip(r.id, 32), url: `http://${host}:${port}`, host, port, mine,
      name: clip(r.name, 40) || 'Gridline server', map: clip(r.map, 40), version: num(r.version),
      humans: num(r.humans), players: num(r.players), max: num(r.max), seen: Date.now(),
    });
    changed();
  }

  function scan() {
    const now = Date.now();
    for (const [id, s] of found) if (now - s.seen > FORGET) found.delete(id);
    changed();
    if (!sock) return;
    const q = Buffer.from(QUERY, 'latin1');
    for (const addr of broadcastAddresses()) sock.send(q, PORT, addr, () => {});   // a card with no route just fails
  }

  function open() {
    sock = dgram.createSocket({ type: 'udp4' });
    sock.on('message', onMessage);
    sock.on('error', () => { try { sock.close(); } catch {} sock = null; setTimeout(() => { if (timer) open(); }, EVERY); });
    sock.bind(0, () => { try { sock.setBroadcast(true); } catch {} scan(); });
  }

  open();
  timer = setInterval(scan, EVERY);
  return {
    list,
    scan,   // at once (the connect window opening)
    stop() { clearInterval(timer); timer = null; try { sock?.close(); } catch {} sock = null; },
  };
}

module.exports = { startDiscovery };
