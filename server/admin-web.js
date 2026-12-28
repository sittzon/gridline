// The web commander's own listener (ADMIN_PORT): the commander's view and commands as a page (tools/web-commander/),
// for a server whose loopback the admin can't reach - in a container, behind a proxy. The game's port keeps its rule
// (/api/admin and /api/stats from loopback with the secret, never from a browser); this port is the only way in from a
// browser, and only with the admin secret: signed in once (POST /login with the secret), the page holds a cookie made
// from it (an HMAC, so a restart keeps it and a new secret ends it), HttpOnly and SameSite=Strict. Everything but the
// page and the scripts it loads wants that cookie; a POST also wants the page's own header (no other site can send
// one without asking first) and, like the socket, an Origin of this host if any. Never route this port through the
// public proxy: publish it on the host's loopback (docker-compose.yml) and tunnel to it from elsewhere.
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { attachWebSockets } from '../fieldkit/server/sockets.js';
import { sendJson, requestPath } from '../fieldkit/server/http.js';
import { ROOT } from './static-files.js';
import { buildInfo } from './build-info.js';

const BUILD = buildInfo(ROOT);   // the branch it was built from: the page's PROD / QA label

const COOKIE = 'gl_cmd';
const WEB_HEADER = 'x-gridline-web';   // the page sends it on every POST
// the page's own files (the rest it loads - /shared/, /fieldkit/ - are the game's, served as the game serves them)
export const PAGE_FILES = {
  '/': ['tools/web-commander/index.html', 'text/html; charset=utf-8'],
  '/wc/app.js': ['tools/web-commander/app.js', 'text/javascript; charset=utf-8'],
  '/wc/map.js': ['tools/web-commander/map.js', 'text/javascript; charset=utf-8'],
  '/wc/commander.css': ['tools/web-commander/commander.css', 'text/css; charset=utf-8'],
  '/wc/core.js': ['tools/commander-core.js', 'text/javascript; charset=utf-8'],
  // installed as an app (a phone's home screen): its manifest and icons
  '/wc/manifest.webmanifest': ['tools/web-commander/manifest.webmanifest', 'application/manifest+json; charset=utf-8'],
  '/wc/icons/icon.svg': ['tools/web-commander/icons/icon.svg', 'image/svg+xml'],
  '/wc/icons/icon-192.png': ['tools/web-commander/icons/icon-192.png', 'image/png'],
  '/wc/icons/icon-512.png': ['tools/web-commander/icons/icon-512.png', 'image/png'],
  '/wc/icons/maskable-512.png': ['tools/web-commander/icons/maskable-512.png', 'image/png'],
  '/wc/icons/apple-touch-icon.png': ['tools/web-commander/icons/apple-touch-icon.png', 'image/png'],
  '/favicon.ico': ['tools/web-commander/icons/icon-192.png', 'image/png'],   // (asked for by browsers that ignore the page's links)
};
const HEADERS = {
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY', 'Cross-Origin-Opener-Policy': 'same-origin',
  'Content-Security-Policy': "default-src 'self'; connect-src 'self' ws: wss:; img-src 'self' data: blob:; style-src 'self'; script-src 'self'; frame-ancestors 'none'; form-action 'self'",
};

// the session cookie's value for a secret
export const sessionFor = (token) => createHmac('sha256', token).update('gridline web commander').digest('base64url');
const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && timingSafeEqual(x, y); };
const cookieOf = (req) => { for (const c of String(req.headers.cookie || '').split(';')) { const i = c.indexOf('='); if (i > 0 && c.slice(0, i).trim() === COOKIE) return c.slice(i + 1).trim(); } return ''; };
// an Origin, if the browser sent one, of this very host
const sameOrigin = (req) => { const o = req.headers.origin; if (!o) return true; try { return new URL(o).host === req.headers.host; } catch { return false; } };

// stats(matchId | null) -> [status, body]; command(body) -> result (or a promise of it); history(searchParams) -> the
// play history's summary (server/history.js); serveStatic / serveMap(req, res,
// pathname) as the game serves them; onSocket(ws, ip) the lobby's; token: the admin secret (null: the page is off);
// players(searchParams) -> every profile this server keeps, with where each is now (the Profiles tab)
// playerMaps() -> every map players keep here (the Maps tab)
export function startAdminWeb({ port, host = '127.0.0.1', token, stats, command, history = null, players = null, playerMaps = null, serveStatic, serveMap, onSocket, log = console.log, root = ROOT }) {
  if (!token) { log('[admin] web commander off: no admin secret (set ADMIN_TOKEN)'); return null; }
  const session = sessionFor(token);
  const authed = (req) => same(cookieOf(req), session);
  const fails = new Map();   // address -> { n, since }: failed sign-ins, 8 per 10 minutes
  const limited = (ip) => { const f = fails.get(ip); if (f && Date.now() - f.since > 600000) fails.delete(ip); return (fails.get(ip)?.n ?? 0) >= 8; };
  const failed = (ip) => { const f = fails.get(ip) ?? { n: 0, since: Date.now() }; f.n++; fails.set(ip, f); };

  const readBody = (req, max = 4096) => new Promise((resolve) => {
    let body = '';
    req.on('data', (d) => { body += d; if (body.length > max) { req.destroy(); resolve(null); } });
    req.on('end', () => { try { resolve(JSON.parse(body || '{}')); } catch { resolve(null); } });
  });
  const json = (res, status, body) => sendJson(res, status, body, { ...HEADERS, 'Cache-Control': 'no-store' });

  async function handle(req, res) {
    const pathname = requestPath(req);
    if (pathname === null) { res.writeHead(400); return res.end(); }
    const file = PAGE_FILES[pathname];
    if (file && (req.method === 'GET' || req.method === 'HEAD')) {
      let body;
      try { body = readFileSync(join(root, file[0])); } catch { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'Content-Type': file[1], 'Content-Length': body.length, 'Cache-Control': 'no-cache', ...HEADERS });
      return res.end(req.method === 'HEAD' ? undefined : body);
    }
    if (pathname.startsWith('/shared/') || pathname.startsWith('/fieldkit/')) return serveStatic(req, res, pathname);   // (public on the game's port too)
    const ip = req.socket.remoteAddress || '?';
    if (req.method === 'POST') {   // only from this page: its header, and this host's Origin if any
      if (req.headers[WEB_HEADER] !== '1' || !sameOrigin(req)) return json(res, 403, { ok: false, error: 'refused' });
      if (pathname === '/login') {
        if (limited(ip)) return json(res, 429, { ok: false, error: 'too many tries: wait ten minutes' });
        const b = await readBody(req, 1024);
        if (!b || typeof b.token !== 'string' || !same(b.token.trim(), token)) { failed(ip); log(`[admin] web commander: wrong secret from ${ip}`); return json(res, 401, { ok: false, error: 'that is not the admin secret' }); }
        fails.delete(ip);
        log(`[admin] web commander: signed in from ${ip}`);
        res.setHeader('Set-Cookie', `${COOKIE}=${session}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${30 * 86400}`);
        return json(res, 200, { ok: true });
      }
      if (pathname === '/logout') { res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0`); return json(res, 200, { ok: true }); }
    }
    if (!authed(req)) return json(res, 401, { ok: false, error: 'sign in' });
    if (pathname === '/api/stats' && req.method === 'GET') {
      const id = new URL(req.url, 'http://x').searchParams.get('match');
      const [status, body] = stats(id ? Number(id) : null);
      return json(res, status, body);
    }
    if (pathname === '/api/build' && req.method === 'GET') return json(res, 200, BUILD);
    if (pathname === '/api/history' && req.method === 'GET' && history) return json(res, 200, history(new URL(req.url, 'http://x').searchParams));
    if (pathname === '/api/players' && req.method === 'GET' && players) return json(res, 200, players(new URL(req.url, 'http://x').searchParams));
    if (pathname === '/api/player-maps' && req.method === 'GET' && playerMaps) return json(res, 200, playerMaps());
    if (pathname === '/api/admin' && req.method === 'POST') {
      const b = await readBody(req);
      if (!b) return json(res, 400, { ok: false, error: 'bad request' });
      let out;
      try { out = await command(b); } catch (e) { out = { ok: false, error: String(e.message || e) }; }
      if (out.ok) log(`[admin] web commander: ${JSON.stringify(b).slice(0, 200)}`);
      return json(res, out.ok ? 200 : 400, out);
    }
    if (pathname.startsWith('/maps/')) return serveMap(req, res, pathname);
    return json(res, 404, { ok: false, error: 'not found' });
  }

  const server = http.createServer((req, res) => { handle(req, res).catch((e) => { log(`[admin] web commander: ${e.message}`); if (!res.headersSent) { res.writeHead(500); res.end(); } }); });
  const sockets = attachWebSockets(server, { path: '/ws', maxPerIp: 8, maxPayload: 16 * 1024, verify: (req) => authed(req) && sameOrigin(req), onConnection: onSocket });
  server.listen(port, host, () => log(`[admin] web commander on http://${host === '0.0.0.0' ? 'localhost' : host}:${server.address().port} (the admin secret signs in; keep this port off the public proxy)`));
  return { server, sockets, close: () => server.close() };
}
