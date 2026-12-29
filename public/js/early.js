// Runs first, before the game's modules have even been fetched (a plain script, in the page's head): starts what the
// title screen will wait on, so it arrives while the ~50 modules download and run. The server's status (the title's
// map line and server line read it), and through it the map file played now, which the connection then finds here
// instead of downloading it after the socket's handshake (net.js adoptEarly), with the few KB of where its scenery
// stands beside it (net.js sceneryOf). Nothing else: the big model files would
// only compete with the modules for the network.
(() => {
  const early = (self.GL_EARLY = {}), root = document.documentElement;
  // the level editor in the page itself (/?editor, the title's button): the same page with the editor over it, served apart from the
  // game under the page's build (fieldkit/server/static.js `apart`), and no battle on the server watched: browser.js runs its own.
  // The meta is what marks a page as a tool's (main.js TOOL_PAGE)
  early.editor = /[?&]editor\b/.test(location.search);
  if (early.editor) {
    const at = `/@${document.querySelector('meta[name="build"]')?.content ?? 'dev'}/tools/`, add = (tag, set) => document.head.appendChild(Object.assign(document.createElement(tag), set));
    root.classList.add('editor');
    add('meta', { name: 'gl-music', content: 'off' });
    for (const css of ['graphics.css', 'editor/editor.css']) add('link', { rel: 'stylesheet', href: at + css });
    add('script', { type: 'module', src: `${at}editor/browser.js` });
  }
  early.status = fetch('/api/status', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))));
  early.status.catch(() => {});
  // whether this page, out of the offline copy, is an older build than the server's (null: not from there, so it's the server's own):
  // main.js starts no shader before it knows, or has waited a second for it
  early.stale = navigator.serviceWorker?.controller ? early.status.then((s) => { const own = document.querySelector('meta[name="build"]')?.content; return !!(own && s.page && s.page !== own); }, () => false) : null;
  early.map = early.editor ? Promise.resolve(null) : early.status.then((s) => {
    const m = s && s.map;
    if (!m || !/^[0-9a-f]+$/.test(m.hash)) return null;
    early.scenery = fetch(`/maps/${m.hash}.scenery`, { cache: 'no-store' });
    early.scenery.catch(() => {});
    return fetch(`/maps/${m.hash}.glmap`).then((r) => (r.ok ? r.arrayBuffer() : null))
      .then((b) => (b && b.byteLength === m.size ? { hash: m.hash, bytes: new Uint8Array(b) } : null));
  }).catch(() => null);
  // A stale module graph: the service worker serves the game's modules from its cache, and a cache holding one build's
  // main.js with another's characters.js (a server started mid-edit, a worker swapped while the page loaded) fails to
  // link - "Importing binding name 'X' is not found" (Safari), "does not provide an export named 'X'" (Chrome) - and
  // nothing of the game runs. Such an error before main.js's body has run (it sets early.ran) unregisters the worker,
  // deletes its build caches (the lazy one, kept by content tag, stays) and reloads from the network: at most once a
  // minute, so a real error in the code still shows rather than reloading for ever.
  // The same when the modules can't be had at all: the page asks for its own build's files by their tags (the import
  // map the server puts into it), and once a newer build has replaced them they may be nowhere (the script element's
  // own 'error', which doesn't bubble: heard on its way down) - but only while the server answers: with it down, the
  // worker's copies are all there is. The level editor's script too (`own`; asked for whether or not main.js has run): a page out of the
  // offline copy asks for its own build's, which a server with a newer one doesn't have.
  early.ran = false;
  addEventListener('error', (e) => {
    const err = e.error, missing = e.target instanceof HTMLScriptElement && e.target.type === 'module', own = missing && /\/@/.test(e.target.src);
    if ((early.ran && !own) || early.purging || !(missing || err instanceof SyntaxError || /^(Uncaught )?SyntaxError/.test(e.message || ''))) return;
    const KEY = 'gl.stalePurge';
    let last = 0;
    try { last = +sessionStorage.getItem(KEY) || 0; } catch {}
    if (Date.now() - last < 60000) { const line = own && document.querySelector('#loading span'); if (line) line.textContent = 'The level editor couldn’t be loaded: try again in a minute'; return; }
    try { sessionStorage.setItem(KEY, String(Date.now())); } catch {}
    early.purging = true;
    (missing ? early.status : Promise.resolve()).then(() => startOver(missing ? 'one could not be fetched' : e.message || err), () => { early.purging = false; });
  }, true);
  const startOver = (why) => {
    console.warn('Gridline: the game\'s modules failed to load (' + why + '); clearing the offline cache and reloading');
    const sw = 'serviceWorker' in navigator ? navigator.serviceWorker.getRegistrations().then((rs) => Promise.all(rs.map((r) => r.unregister()))) : Promise.resolve();
    const cs = self.caches ? caches.keys().then((ks) => Promise.all(ks.filter((k) => /^gridline-/.test(k) && !/-lazy$/.test(k)).map((k) => caches.delete(k)))) : Promise.resolve();
    Promise.all([sw, cs]).catch(() => {}).then(() => location.reload());
  };
  // A worker swapped while the page starts: a new build's worker (the server restarted with changed files) installs,
  // skips waiting and claims open pages at once, so a page still fetching its modules gets some from the old build's
  // cache and the rest from the new one (one without import maps: with them it asks for its own build's by tag). They may
  // link (the same exports) and still not fit - one calling a method the other's class doesn't have yet ("renderer.setPostFx is not a function"). main.js's own watch (registerWorker, which
  // sets early.watched) reloads on a takeover once it runs; until then this one does: a takeover of a page that had a
  // worker when it opened, before main.js is watching, reloads it onto the new build (at most once a minute). The first
  // install claims a page with no worker: everything came from the network, nothing to mix.
  early.watched = false;
  // what a start that took very long was held up by (some iPhones' stood 30 s to 20 minutes waiting for the shaders): the page put away or
  // asleep, or the graphics hanging. early.held() -> { at: [[ms, event]], gaps (startwatch-worker.js; null: none ran) } for the boot telemetry
  const at = [], mark = (e) => at.length < 20 && at.push([Math.round(performance.now()), e.type === 'visibilitychange' ? document.visibilityState : e.type]);
  for (const k of ['visibilitychange', 'freeze', 'resume']) document.addEventListener(k, mark);
  for (const k of ['blur', 'focus', 'pagehide', 'pageshow']) addEventListener(k, mark);
  let clock = null;
  if (navigator.maxTouchPoints > 1 && !early.editor) try { clock = new Worker('/js/startwatch-worker.js'); clock.onerror = () => { clock = null; }; } catch {}
  early.held = () => new Promise((done) => {
    const w = clock, end = (m) => done({ at: at.slice(), seen: document.visibilityState, gaps: m ? m.gaps.map(([t, ms]) => [Math.round(m.start - performance.timeOrigin + t), ms]) : null });
    clock = null;
    if (!w) return end();
    const late = setTimeout(() => { w.terminate(); end(); }, 1500);
    w.onmessage = ({ data }) => { clearTimeout(late); end(data); };
    w.postMessage(0);
  });
  if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (early.watched || early.purging) return;
      const KEY = 'gl.swSplitReload';
      let last = 0;
      try { last = +sessionStorage.getItem(KEY) || 0; } catch {}
      if (Date.now() - last < 60000) return;
      try { sessionStorage.setItem(KEY, String(Date.now())); } catch {}
      console.warn('Gridline: a new build took over while the page was starting; reloading onto it');
      location.reload();
    });
  }
  // the poster: faded in once it has loaded and decoded, while the title's world gets ready behind it (posterOut in
  // main.js fades it away when the first frame is drawn; one that comes first takes it down before it ever shows)
  // the menu's panel waits (html.poster; the title shows over the poster), coming in as it fades out; at most 25 s, should the game never draw
  root.classList.add('poster');
  setTimeout(() => root.classList.remove('poster'), 25000);
  // and a loading line under the title when the first frame is more than 2 s away (main.js names the step, takes it down)
  setTimeout(() => root.classList.contains('ready') || root.classList.add('loading'), 2000);
  document.addEventListener('DOMContentLoaded', () => {
    const p = document.getElementById('poster');
    // the level editor (this page's, or npm run editor's) has none: one comes to it from the title, the game loaded already, and the
    // still picture over again was only in the way. A loading screen at once (style.css), until the map and the panels fade in
    if (p && document.querySelector('link[href$="/editor/editor.css"]')) { p.remove(); root.classList.remove('poster'); root.classList.add('noPoster', 'loading'); return; }
    if (!p) { root.classList.remove('poster'); return; }
    const show = () => { if (p.isConnected && !p.classList.contains('out')) p.decode().catch(() => {}).then(() => p.classList.contains('out') || p.classList.add('in')); };
    if (p.complete && p.naturalWidth) show(); else p.addEventListener('load', show, { once: true });
    p.addEventListener('error', () => { p.remove(); root.classList.remove('poster'); }, { once: true });
  });
})();
