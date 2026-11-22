// Small HTTP helpers for a game server: JSON replies, loopback-only routes, a local admin endpoint, LAN addresses.
import { networkInterfaces } from 'node:os';

export function sendJson(res, status, data, headers = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers });
  res.end(JSON.stringify(data));
}

// the request target's path, or null when it doesn't parse as a URL (GET //): anyone can send one, so answer 400
export function requestPath(req) {
  try { return new URL(req.url, 'http://x').pathname; } catch { return null; }
}

// a request from this machine, addressed to it by a loopback name, and not relayed by a proxy
export function fromLoopback(req) {
  const a = req.socket.remoteAddress || '', host = (req.headers.host || '').replace(/:\d+$/, '');
  return !req.headers['x-forwarded-for'] && (a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1') && ['localhost', '127.0.0.1', '[::1]'].includes(host);
}

// An admin command endpoint for local tools: loopback only, POST only, and never from a browser - a page can't send
// the custom header without a CORS preflight (which gets no answer), and browsers always add Origin to a POST.
// handle(command) returns { ok, ... }; a thrown error becomes { ok: false, error }. Anything else gets a bare 404.
export function adminRoute(req, res, { header, handle }) {
  if (!fromLoopback(req) || req.method !== 'POST' || req.headers.origin || req.headers[header] !== '1') { res.writeHead(404); return res.end(); }
  let body = '';
  req.on('data', (d) => { body += d; if (body.length > 4096) req.destroy(); });
  req.on('end', () => {
    let out;
    try { out = handle(JSON.parse(body || '{}')); } catch (e) { out = { ok: false, error: String(e.message || e) }; }
    sendJson(res, out.ok ? 200 : 400, out);
  });
}

// where players on the local network reach this server: every non-internal IPv4 address (wired, Wi-Fi, VPN)
export function lanAddresses(port) {
  const out = [];
  const virtual = /^(bridge|vmnet|vboxnet|docker|br-|veth|utun|tun|tap|awdl|llw|zt|tailscale)/i;   // VMs, containers, tunnels
  for (const [name, list] of Object.entries(networkInterfaces())) for (const a of list || []) if (a.family === 'IPv4' && !a.internal && !virtual.test(name)) out.push({ name, url: `http://${a.address}:${port}` });
  return out.sort((a, b) => /^(en|eth|wl)/.test(b.name) - /^(en|eth|wl)/.test(a.name));
}
