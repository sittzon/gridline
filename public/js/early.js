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
})();
