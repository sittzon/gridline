// Static PWA hosting: files from mounted directories, brotli/gzip by Accept-Encoding, ETags, and a service worker
// generated from a template with the asset list and a version hash, so every deploy updates clients atomically.
//
// Production reads and compresses every file once, at maximum quality, before the server listens (with `cacheDir`, the
// compressed copies are kept on disk by content hash, so a restart reads them back instead: the large files take most
// of a minute of a whole core at that quality; a directory filled ahead, as an image build can, serves read-only too). Dev mode reads
// from disk on each request (edit and reload) and keeps what it compressed until the file changes (size and
// mtime); a large file is compressed in the background (zlib's thread pool) and served uncompressed meanwhile,
// never on the thread a game loop shares.
import { readFileSync, readdirSync, statSync, existsSync, writeFileSync, renameSync, mkdirSync, unlinkSync, createReadStream } from 'node:fs';
import { join, extname, resolve, sep, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync, brotliCompressSync, gzip as gzipAsync, brotliCompress as brotliAsync, constants as zc } from 'node:zlib';
import { createHash } from 'node:crypto';
import { lean } from './lean.js';

export const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8', '.woff2': 'font/woff2', '.bin': 'application/octet-stream', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
};
const SW_TEMPLATE = join(dirname(fileURLToPath(import.meta.url)), '..', 'pwa', 'sw.js');
const COMPRESSIBLE = new Set(['.html', '.js', '.css', '.json', '.webmanifest', '.svg', '.txt', '.bin']);

// mounts: [[urlPrefix, dir], ...], most specific first ('/' last)
// sw: the service worker built from a template (fieldkit/pwa/sw.js unless `template` names another), served with
//     Service-Worker-Allowed: / at `path`:
//     { name (cache name prefix), path = '/sw.js', template, lazy = [] (URL prefixes downloaded on first use, not at
//       install), bypass = ['/ws', '/api', '/healthz'] (URL prefixes the worker never answers), shell = '/index.html'
//       (what navigations get) }
//     The template's CONFIG placeholder becomes { name, version, assets, lazy, bypass, shell, tags, pins } (tags: a
//     content tag per lazy file, which the worker keeps in a cache of their own that survives a new version).
//     In production the shell page is **pinned** to its build (`pin: false` leaves it as it is): its scripts and style
//     sheets carry their content tags (`/app.js?v=<tag>`), and an import map put into it gives every module the page
//     can import its own, so a page only ever gets the files it was built with, or none: a request for a tag this host
//     doesn't have is a 404, never another build's file. An import map doesn't reach into a worker: `workers` names the
//     module workers' scripts, whose own imports are given their tags in the script itself (one level: what a worker
//     imports may import nothing more), and the page starts one at `pinned(path)` (fieldkit/client/pwa.js). Without it a page opened while a new build's worker took over
//     ran some modules of each. (A browser without import maps asks for plain addresses, as before.) The map's hash is
//     added to the page's Content-Security-Policy, if `headers` has one.
// headers: extra headers on every static response and 404 (security headers)
// cacheDir: where production keeps its compressed copies (<content sha1>.<quality>.br / .gz), read back on the next
//   start; copies no file uses any more are removed. Unwritable (a read-only image): what is there is used, the rest
//   compressed in memory as without it.
// derive: files made from others, [{ url, from: [paths], replaces: [urls], make: () => bytes }]: served at `url` (always
//   compressed), made when the host starts (dev: when asked for, and again when one of `from` changes). `replaces` are
//   the URLs clients no longer need: still served, but not compressed. One that can't be made is left out.
// apart: { entries: [urls], roots: [[urlPrefix, dir], ...] }: a tool of the page's own that most players never open - its scripts, its
//   workers, its style sheets - served under the build's own address, `/@<build>/<url>` (`/@dev/` where there's no build), and nowhere
//   else: neither in the import map nor in what the service worker downloads. What's there is the entries and everything they import by
//   relative address, found in `roots` and `mounts`, and nothing else of those folders. A module worker of any depth is all of one build
//   this way, since its relative imports stay under the same address; another build's address is a 404. A page asks for one with
//   `apart(path)` (fieldkit/client/pwa.js); a page module there imports the page's own modules by their plain, absolute addresses.
// leanScripts: production sends the scripts without their comments and indentation (lean.js; line numbers as they are). Dev sends
//   them as they're written.
export function createStaticHost({ mounts, dev = false, sw = null, headers = {}, log = console.log, cacheDir = null, derive = [], leanScripts = true, apart = null }) {
  const swPath = sw?.path || '/sw.js';
  const swConf = sw && { template: SW_TEMPLATE, lazy: [], bypass: ['/ws', '/api', '/healthz'], shell: '/index.html', ...sw };
  if (swConf && apart) swConf.bypass = [...swConf.bypass, '/@'];
  const cache = new Map(), devCache = new Map();
  const pins = {};   // path -> content tag of the scripts and style sheets a pinned page asks for by it
  const under = (u, prefixes) => prefixes.some((x) => u.startsWith(x)), shortTag = (etag) => createHash('sha1').update(etag).digest('hex').slice(0, 10);
  let build = null;
  function pinShell() {
    const page = files.get(swConf.shell);
    if (!page) return;
    for (const [u] of files) if (/\.(js|css)$/.test(u) && !under(u, swConf.lazy) && !under(u, swConf.bypass)) pins[u] = shortTag(cache.get(u).etag);
    for (const u of swConf.workers || []) {
      if (!pins[u]) continue;
      const src = read(files.get(u)).toString('utf8').replace(/((?:\bfrom|\bimport)\s*)(['"])([^'"\n]+)\2/g, (all, word, q, spec) => {
        const at = new URL(spec, `http://host${u}`).pathname;
        return pins[at] ? `${word}${q}${at}?v=${pins[at]}${q}` : all;
      });
      const entry = entryOf(Buffer.from(src), '.js', true);
      cache.set(u, entry); pins[u] = shortTag(entry.etag);
    }
    const map = JSON.stringify({ imports: Object.fromEntries(Object.keys(pins).filter((u) => u.endsWith('.js')).sort().map((u) => [u, `${u}?v=${pins[u]}`])) });
    let html = readFileSync(page, 'utf8').replace(/(\s(?:src|href)=")(\/[^"?#]+)(?=")/g, (all, attr, u) => (Object.hasOwn(pins, u) ? `${attr}${u}?v=${pins[u]}` : all));
    // (before anything that loads a module: a map that comes after one is ignored)
    const at = html.search(/<script\b|<link\b[^>]*\brel="?modulepreload/i);
    if (at < 0) return;
    build = shortTag(html + map + [...apartFiles].sort(([a], [b]) => (a < b ? -1 : 1)).map(([u]) => u + cache.get(APART + u).etag).join());   // (which build this page is, for it to compare with the server's: `build` of what this returns, client/pwa.js updateFirst)
    html = `${html.slice(0, at)}<meta name="build" content="${build}"><script type="importmap">${map}</script>\n  ${html.slice(at)}`;
    const entry = entryOf(Buffer.from(html), '.html', true), csp = Object.keys(headers).find((k) => k.toLowerCase() === 'content-security-policy');
    if (csp) {
      const hash = `'sha256-${createHash('sha256').update(map).digest('base64')}'`, rules = headers[csp].split(';').map((r) => r.trim()).filter(Boolean);
      const i = rules.findIndex((r) => /^script-src\s/.test(r)), base = rules.find((r) => /^default-src\s/.test(r));
      if (i >= 0) rules[i] += ` ${hash}`; else if (base) rules.push(`${base.replace('default-src', 'script-src')} ${hash}`);
      entry.headers = { [csp]: rules.join('; ') };
    }
    cache.set(swConf.shell, entry);
  }

  const cacheUse = new Set();
  let cacheWritable = !!cacheDir, cacheHits = 0;
  function cached(name, make) {
    if (!cacheDir || dev) return make();
    cacheUse.add(name);
    const p = join(cacheDir, name);
    try { const b = readFileSync(p); cacheHits++; return b; } catch { /* not there yet */ }
    const out = make();
    if (cacheWritable) {
      try { mkdirSync(cacheDir, { recursive: true }); writeFileSync(p + '.tmp', out); renameSync(p + '.tmp', p); }
      catch (e) { cacheWritable = false; log(`[http] compression cache ${cacheDir} not writable (${e.code || e.message}): compressing in memory`); }
    }
    return out;
  }
  const derived = new Map(derive.map((d) => [d.url, d])), stamp = (d) => Math.max(...d.from.map((f) => statSync(f).mtimeMs));
  // a file's bytes as they're sent
  function read(abs) {
    const body = readFileSync(abs);
    if (dev || !leanScripts || extname(abs) !== '.js') return body;
    try { return Buffer.from(lean(body.toString('utf8'))); } catch (e) { log(`[http] ${abs} sent with its comments: ${e.message}`); return body; }
  }
  const loadFile = (abs, compress = true) => entryOf(read(abs), extname(abs), compress && COMPRESSIBLE.has(extname(abs)));
  function entryOf(body, ext, compress) {
    const sha = createHash('sha1').update(body);
    const entry = { body, type: MIME[ext] || 'application/octet-stream', etag: `"${sha.copy().digest('base64url').slice(0, 16)}"` };
    if (compress && body.length > 512) {
      // dev uses fast settings (the loop shares this thread); production compresses once (cacheDir: once per content)
      const hex = sha.digest('hex'), gzl = dev ? 5 : 9, brq = dev ? 5 : 11;
      entry.gz = cached(`${hex}.${gzl}.gz`, () => gzipSync(body, { level: gzl }));
      entry.br = cached(`${hex}.${brq}.br`, () => brotliCompressSync(body, { params: { [zc.BROTLI_PARAM_QUALITY]: brq } }));
    }
    return entry;
  }
  function pruneCache() {
    if (!cacheDir || !cacheWritable || !existsSync(cacheDir)) return;
    for (const f of readdirSync(cacheDir)) if (!cacheUse.has(f)) { try { unlinkSync(join(cacheDir, f)); } catch { cacheWritable = false; return; } }
  }
  // dev: a large file's compressed copies made in the background (zlib's thread pool)
  function squeezeLater(key, entry) {
    const here = () => devCache.get(key)?.entry === entry;
    gzipAsync(entry.body, { level: 5 }, (e, gz) => { if (!e && here()) entry.gz = gz; });
    brotliAsync(entry.body, { params: { [zc.BROTLI_PARAM_QUALITY]: 5 } }, (e, br) => { if (!e && here()) entry.br = br; });
  }
  function devDerived(d) {
    const mtimeMs = stamp(d), hit = devCache.get(d.url);
    if (hit && hit.mtimeMs === mtimeMs) return hit.entry;
    const entry = entryOf(Buffer.from(d.make()), extname(d.url), false);
    devCache.set(d.url, { mtimeMs, entry });
    squeezeLater(d.url, entry);
    return entry;
  }
  function devFile(abs) {
    const st = statSync(abs), hit = devCache.get(abs);
    if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size) return hit.entry;
    const ext = extname(abs), big = st.size > 1e6 && COMPRESSIBLE.has(ext);
    const entry = big ? loadFile(abs, false) : loadFile(abs);
    devCache.set(abs, { mtimeMs: st.mtimeMs, size: st.size, entry });
    if (big) squeezeLater(abs, entry);
    return entry;
  }
  function walk(dir, base, out) {
    for (const f of readdirSync(dir)) {
      if (f.startsWith('.')) continue;   // (a file manager's or an editor's own: a .DS_Store was served, and downloaded by every client's worker)
      const p = join(dir, f);
      if (statSync(p).isDirectory()) walk(p, base + f + '/', out);
      else out.set(base + f, p);
    }
  }
  const files = new Map();
  for (const [prefix, dir] of mounts) if (existsSync(dir)) walk(dir, prefix, files);

  // ---- apart: the entries and what they import, url -> file
  const APART = '@';   // (their place in `cache`, beside the page's own files)
  let apartFiles = new Map();
  function fileAt(url) {
    for (const [prefix, dir] of [...(apart.roots || []), ...mounts]) {
      if (!url.startsWith(prefix)) continue;
      const abs = resolve(dir, url.slice(prefix.length));
      if (abs.startsWith(resolve(dir) + sep) && existsSync(abs) && statSync(abs).isFile()) return abs;
    }
    return null;
  }
  function walkApart() {
    const found = new Map(), todo = apart.entries.map((u) => [u, 'an entry']);
    while (todo.length) {
      const [url, by] = todo.pop();
      if (found.has(url)) continue;
      const abs = fileAt(url);
      if (!abs) throw new Error(`${url} (${by}) is not there`);
      found.set(url, abs);
      if (extname(abs) !== '.js') continue;
      for (const [, , spec] of lean(readFileSync(abs, 'utf8')).matchAll(/(?:^|[;}\s])(?:(?:import|export)\s[^'"`;()=]*?\bfrom\s*|import\s*)(['"])([^'"\n]+)\1/g)) {
        if (/^\.\.?\//.test(spec)) todo.push([new URL(spec, `http://host${url}`).pathname, url]);
        else if (!spec.startsWith('/')) throw new Error(`${url} imports ${spec}, which no browser has`);
      }
    }
    return found;
  }
  if (apart) try { apartFiles = walkApart(); } catch (e) { log(`[http] left out: ${e.message}`); }

  const assetUrls = () => [...files.keys(), ...derived.keys()], mtimeOf = (u) => (derived.has(u) ? stamp(derived.get(u)) : statSync(files.get(u)).mtimeMs);

  function slim(entry, abs, squeeze = true) {
    if (entry.body.length > 64 * 1024 && ((entry.br && entry.gz) || !squeeze)) { if (extname(abs) === '.js') entry.make = () => read(abs); else { entry.path = abs; entry.size = entry.body.length; } entry.body = null; }
    return entry;
  }

  // The large model blobs take most of a minute at max quality, so say what is happening: a live progress line in a
  // terminal, a line per large file in a log.
  function preload() {
    const plain = new Set();   // (what a derived file stands in for)
    for (const [url, d] of derived) {
      try { const e = entryOf(Buffer.from(d.make()), extname(url), true); if (e.br && e.gz) { e.body = null; e.make = d.make; } cache.set(url, e); for (const r of d.replaces || []) plain.add(r); }
      catch (e) { derived.delete(url); log(`[http] ${url} not made: ${e.message}`); }
    }
    const list = [...files], sizes = list.map(([, abs]) => statSync(abs).size), total = sizes.reduce((a, b) => a + b, 0);
    const big = sizes.filter((s, i) => s > 1e6 && !plain.has(list[i][0]) && COMPRESSIBLE.has(extname(list[i][1]))).reduce((a, b) => a + b, 0);
    const mb = (n) => `${(n / 1048576).toFixed(1)} MB`, tty = process.stdout.isTTY, t0 = performance.now();
    if (cacheDir && existsSync(cacheDir)) log(`[http] preparing ${files.size} static files (${mb(total)}), compressed copies from ${cacheDir} where they match`);
    else log(`[http] preparing ${files.size} static files (${mb(total)}): compressing at max quality, ${big > 4e6 ? `about ${Math.round(big / 4e5)} s for the large model files — ` : ''}the server listens when done`);
    let done = 0;
    list.forEach(([url, abs], i) => {
      const size = sizes[i], squeeze = !plain.has(url) && COMPRESSIBLE.has(extname(abs)), slow = size > 1e6 && squeeze, t = performance.now();
      if (tty) process.stdout.write(`\r\x1b[2K[http] ${String(i + 1).padStart(String(list.length).length)}/${list.length}  ${Math.round(done / total * 100)}%  ${url} (${mb(size)})${slow ? ' — compressing…' : ''}`);
      const hits = cacheHits, entry = loadFile(abs, squeeze);
      // a file kept compressed both ways is kept only so: a client that takes neither (rare: tools, old proxies) is
      // sent it from disk (the uncompressed copies were ~31 MB of a game's resident memory)
      // (likewise a large file that doesn't compress: pictures, opt-in downloads)
      cache.set(url, slim(entry, abs, squeeze));
      done += size;
      if (slow && !tty && cacheHits === hits) log(`[http] compressed ${url} (${mb(size)} → br ${mb(entry.br.length)}) in ${((performance.now() - t) / 1000).toFixed(1)} s`);
    });
    for (const [u, abs] of apartFiles) cache.set(APART + u, files.get(u) === abs && cache.get(u) || slim(loadFile(abs), abs));
    if (tty) process.stdout.write('\r\x1b[2K');
    if (swConf && swConf.pin !== false) pinShell();
    pruneCache();
    log(`[http] ${files.size} static files preloaded in ${((performance.now() - t0) / 1000).toFixed(1)} s${cacheHits ? ` (${cacheHits} compressed copies from the cache)` : ''}`);
  }
  if (!dev) preload();
  else log(`[http] ${files.size} static files (dev mode, uncached)`);

  // version = hash of every asset and the template, so a deploy that changes any file or the worker itself installs a
  // new worker and a fresh cache (the template wasn't in it: a fixed worker kept the old one's version and ETag, and a
  // proxy revalidating it kept serving the old worker's body)
  function buildServiceWorker() {
    const assets = assetUrls().filter((u) => u !== swPath).sort();
    const template = readFileSync(swConf.template, 'utf8');
    const h = createHash('sha1').update(template);
    for (const u of assets) h.update(u + (dev ? mtimeOf(u) : cache.get(u).etag));
    const version = h.digest('hex').slice(0, 12);
    const { name, lazy, bypass, shell } = swConf;
    // the lazy files' own tags: they live in a cache that outlives the version, so a deploy re-downloads only the
    // big files that changed, not every one of them
    const tags = {};
    for (const u of assets) if (lazy.some((p) => u.startsWith(p))) tags[u] = createHash('sha1').update(String(dev ? mtimeOf(u) : cache.get(u).etag)).digest('hex').slice(0, 12);
    const config = JSON.stringify({ name, version, assets: ['/', ...assets], lazy, bypass, shell, tags, pins });
    const src = template.replace('__CONFIG__', () => config);
    const body = Buffer.from(src);
    return { body, type: MIME['.js'], etag: `"${version}"`, gz: gzipSync(body), br: brotliCompressSync(body) };
  }
  const swEntry = sw && !dev ? buildServiceWorker() : null;

  function resolveFile(pathname) {
    if (sw && pathname === swPath) return dev ? buildServiceWorker() : swEntry;
    if (pathname.endsWith('/')) pathname += 'index.html';
    if (!dev) return cache.get(pathname) || null;
    if (derived.has(pathname)) return devDerived(derived.get(pathname));
    for (const [prefix, dir] of mounts) {
      if (!pathname.startsWith(prefix)) continue;
      const abs = resolve(dir, '.' + pathname.slice(prefix.length - 1));
      if (!abs.startsWith(dir + sep) && abs !== dir) return null;
      if (existsSync(abs) && statSync(abs).isFile()) return devFile(abs);
    }
    return null;
  }

  // a file of `apart`, asked for under a build's address; null: not one of this build's
  function resolveApart(tag, url) {
    if (tag !== (build ?? 'dev')) return null;
    if (!dev) return cache.get(APART + url) || null;
    if (!apartFiles.has(url)) try { apartFiles = walkApart(); } catch (e) { log(`[http] ${e.message}`); }   // (one imported since the start)
    return apartFiles.has(url) ? devFile(apartFiles.get(url)) : null;
  }

  // answers a GET / HEAD (405 otherwise) from the mounts: 200, 304 or 404
  function serve(req, res, pathname) {
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
    let f = null;
    const own = apart && /^\/@([\w-]+)(\/.*)$/.exec(pathname);
    try { f = own ? resolveApart(own[1], decodeURIComponent(own[2])) : resolveFile(decodeURIComponent(pathname)); } catch { f = null; }   // (a malformed escape: not found)
    // (a file asked for by another build's tag: not here, rather than this build's under its name)
    const tag = own ? own[1] : Object.hasOwn(pins, pathname) && /[?&]v=([^&]*)/.exec(req.url || '')?.[1];
    if (!f || (tag && !own && tag !== pins[pathname])) { res.writeHead(404, { 'Content-Type': 'text/plain', ...(tag ? { 'Cache-Control': 'no-store' } : {}), ...headers }); return res.end('Not found'); }
    const h = {
      'Content-Type': f.type, ETag: f.etag, Vary: 'Accept-Encoding',
      'Cache-Control': own && build ? 'public, max-age=31536000, immutable' : 'no-cache', // always revalidate; the service worker provides offline caching (a build's own address never means anything else)
      ...headers, ...f.headers,
    };
    if (sw && pathname === swPath) h['Service-Worker-Allowed'] = '/';
    if (req.headers['if-none-match'] === f.etag) { res.writeHead(304, h); return res.end(); }
    const ae = req.headers['accept-encoding'] || '';
    let body = f.body;
    if (f.br && /\bbr\b/.test(ae)) { body = f.br; h['Content-Encoding'] = 'br'; }
    else if (f.gz && /\bgzip\b/.test(ae)) { body = f.gz; h['Content-Encoding'] = 'gzip'; }
    if (!body && f.make) body = f.make();   // (a derived file or a script, kept compressed only: made again)
    if (!body) {   // (kept compressed only: from disk)
      h['Content-Length'] = f.size;
      res.writeHead(200, h);
      if (req.method === 'HEAD') return res.end();
      return createReadStream(f.path).on('error', () => res.destroy()).pipe(res);
    }
    h['Content-Length'] = body.length;
    res.writeHead(200, h);
    res.end(req.method === 'HEAD' ? undefined : body);
  }

  return { files, resolve: resolveFile, serve, get build() { return build; } };
}
