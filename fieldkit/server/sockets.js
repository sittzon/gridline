// WebSocket endpoint on an http.Server: path and origin checks, a per-IP connection limit, and liveness pings.
import { acceptUpgrade } from './ws.js';
import { requestPath, clientAddress } from './http.js';

// path: the endpoint ('/ws'); allowedOrigins: [] = any; maxPerIp: open sockets per address; ipHeader / trustProxy: where
// the address comes from behind a proxy (clientAddress in http.js: a header the proxy sets, e.g. 'cf-connecting-ip', or
// X-Forwarded-For); maxPayload: largest message accepted (bytes); verify(req): false refuses the upgrade (401: e.g. a
// session cookie the endpoint wants); onConnection(ws, ip)
export function attachWebSockets(server, { path = '/ws', allowedOrigins = [], maxPerIp = 6, ipHeader = '', trustProxy = false, maxPayload = 16 * 1024, verify = null, onConnection }) {
  const perIp = new Map(), conns = new Set();
  server.on('upgrade', (req, socket, head) => {
    socket.on('error', () => socket.destroy());   // the HTTP server stops listening at an upgrade: unheard, a client's reset ends the process
    const pathname = requestPath(req);
    if (pathname === null) { socket.end('HTTP/1.1 400 Bad Request\r\n\r\n'); return; }
    const ip = clientAddress(req, { header: ipHeader, trustProxy }) || '?';
    if (pathname !== path) { socket.end('HTTP/1.1 404 Not Found\r\n\r\n'); return; }
    if (allowedOrigins.length && !allowedOrigins.includes(req.headers.origin)) { socket.end('HTTP/1.1 403 Forbidden\r\n\r\n'); return; }
    if (verify && !verify(req)) { socket.end('HTTP/1.1 401 Unauthorized\r\n\r\n'); return; }
    if ((perIp.get(ip) || 0) >= maxPerIp) { socket.end('HTTP/1.1 429 Too Many Requests\r\n\r\n'); return; }
    const ws = acceptUpgrade(req, socket, head, { maxPayload });
    if (!ws) return;
    perIp.set(ip, (perIp.get(ip) || 0) + 1);
    ws.on('close', () => { const n = (perIp.get(ip) || 1) - 1; if (n <= 0) perIp.delete(ip); else perIp.set(ip, n); });
    conns.add(ws);
    ws.on('close', () => conns.delete(ws));
    onConnection(ws, ip);
  });

  // Liveness: protocol-level pings are answered by the browser's network stack even when the page's main thread is
  // stalled or the tab is throttled in the background, so only truly dead TCP connections get reaped.
  setInterval(() => {
    const now = Date.now();
    for (const ws of conns) {
      const idle = now - ws.lastSeen;
      if (idle > 25000) ws.terminate();
      else if (idle > 4000) ws.ping();
    }
  }, 2000).unref();

  return { conns, count: () => [...perIp.values()].reduce((a, b) => a + b, 0) };
}
