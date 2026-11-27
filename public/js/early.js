// Runs first, before the game's modules have even been fetched (a plain script, in the page's head): starts what the
// title screen will wait on, so it arrives while the ~50 modules download and run. The server's status (the title's
// map line and server line read it), and through it the map file played now, which the connection then finds here
// instead of downloading it after the socket's handshake (net.js adoptEarly). Nothing else: the big model files would
// only compete with the modules for the network.
(() => {
  const early = (self.GL_EARLY = {});
  early.status = fetch('/api/status', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))));
  early.status.catch(() => {});
  early.map = early.status.then((s) => {
    const m = s && s.map;
    if (!m || !/^[0-9a-f]+$/.test(m.hash)) return null;
    return fetch(`/maps/${m.hash}.glmap`).then((r) => (r.ok ? r.arrayBuffer() : null))
      .then((b) => (b && b.byteLength === m.size ? { hash: m.hash, bytes: new Uint8Array(b) } : null));
  }).catch(() => null);
  // the poster: faded in once it has loaded and decoded, while the title's world gets ready behind it (posterOut in
  // main.js fades it away when the first frame is drawn; one that comes first takes it down before it ever shows)
  // the menu's panel waits (html.poster; the title shows over the poster), coming in as it fades out; at most 25 s, should the game never draw
  const root = document.documentElement;
  root.classList.add('poster');
  setTimeout(() => root.classList.remove('poster'), 25000);
  // and a loading line under the title when the first frame is more than 2 s away (main.js names the step, takes it down)
  setTimeout(() => root.classList.contains('ready') || root.classList.add('loading'), 2000);
  document.addEventListener('DOMContentLoaded', () => {
    const p = document.getElementById('poster');
    if (!p) { root.classList.remove('poster'); return; }
    const show = () => { if (p.isConnected && !p.classList.contains('out')) p.decode().catch(() => {}).then(() => p.classList.contains('out') || p.classList.add('in')); };
    if (p.complete && p.naturalWidth) show(); else p.addEventListener('load', show, { once: true });
    p.addEventListener('error', () => { p.remove(); root.classList.remove('poster'); }, { once: true });
  });
})();
