// Small HTTP helpers for a game server: JSON replies, the client's address, loopback-only routes, a local admin
// endpoint, LAN addresses.
import { networkInterfaces } from 'node:os';
import { timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';

export function sendJson(res, status, data, headers = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers });
  res.end(JSON.stringify(data));
}

// the request target's path, or null when it doesn't parse as a URL (GET //): anyone can send one, so answer 400
export function requestPath(req) {
  try { return new URL(req.url, 'http://x').pathname; } catch { return null; }
}

// The client's address, for limits kept per address. header: one the proxy in front sets to the client's own address,
// replacing any a client sent (e.g. 'cf-connecting-ip'); trustProxy: X-Forwarded-For's first entry (a proxy that passes
// a client's own X-Forwarded-For on lets the client pick it). Each only if it's an IP address; else the socket's.
export function clientAddress(req, { header = '', trustProxy = false } = {}) {
  const ip = (v) => { const s = String(v ?? '').trim(); return isIP(s) ? s : ''; };
  return (header && ip(req.headers[header.toLowerCase()])) || (trustProxy && ip(String(req.headers['x-forwarded-for'] ?? '').split(',')[0])) || req.socket.remoteAddress || '';
}

// a request from this machine, addressed to it by a loopback name, and not relayed by a proxy
export function fromLoopback(req) {
  const a = req.socket.remoteAddress || '', host = (req.headers.host || '').replace(/:\d+$/, '');
  return !req.headers['x-forwarded-for'] && (a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1') && ['localhost', '127.0.0.1', '[::1]'].includes(host);
}

// A local tool that has the secret. fromLoopback alone doesn't show that: a proxy on this machine that rewrites Host
// and adds no X-Forwarded-For passes it for anyone. So the request must also carry the secret in `header`, and have
// no Origin (never from a browser page). No secret: nobody is let in.
export function fromLocalTool(req, { header, token }) {
  if (!token || !fromLoopback(req) || req.headers.origin) return false;
  const given = Buffer.from(String(req.headers[header.toLowerCase()] ?? '')), want = Buffer.from(token);
  return given.length === want.length && timingSafeEqual(given, want);
}

// An admin command endpoint for local tools: POST only, fromLocalTool only.
// handle(command) returns { ok, ... } (or a promise of it); a thrown error becomes { ok: false, error }. Anything else gets a bare 404.
export function adminRoute(req, res, { header, token, handle }) {
  if (req.method !== 'POST' || !fromLocalTool(req, { header, token })) { res.writeHead(404); return res.end(); }
  let body = '';
  req.on('data', (d) => { body += d; if (body.length > 4096) req.destroy(); });
  req.on('end', async () => {   // (handle may return a promise)
    let out;
    try { out = await handle(JSON.parse(body || '{}')); } catch (e) { out = { ok: false, error: String(e.message || e) }; }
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
