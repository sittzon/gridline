// The level editor in a player's own browser (/?editor; public/js/early.js puts this into the game's page): the editor's page
// (client.js) with its server in a worker beside it (browser-worker.js) instead of a process on one's own machine. The maps stay in
// this browser; all that's asked of the game's server is its saved maps, to start from.
//
// self.GL_LOCAL, for client.js: call(name, body) -> the answer; served: [{ slug, name }], the server's maps; exit(); lasting: whether
// this browser keeps anything
import { apart } from '/fieldkit/client/pwa.js';

const LAST = 'gl.editor.last';   // the map that was open: opened again the next time
const line = (text) => { const el = document.querySelector('#loading span'); if (el) el.textContent = text; };
const failed = (why) => { document.documentElement.classList.add('loading'); line(`The level editor couldn’t start: ${why}`); console.error(`[editor] ${why}`); };
const until = async (ok) => { while (!ok()) await new Promise((r) => setTimeout(r, 50)); };
document.title = 'Gridline — level editor';
line('Building the land…');

// ---------------- the worker ----------------
const worker = new Worker(apart('/tools/editor/browser-worker.js'), { type: 'module' });
const asked = new Map(), sockets = new Map();
let n = 0, started;
const ready = new Promise((resolve, reject) => { started = resolve; worker.onerror = (e) => { reject(new Error(e.message || 'its files are from another version of the game: reload the page')); for (const f of asked.values()) f({ ok: false, error: `the editor failed: ${e.message}` }); asked.clear(); }; });
const ask = (m, move = []) => new Promise((resolve) => { asked.set(++n, resolve); worker.postMessage({ ...m, n }, move); });
worker.onmessage = ({ data: m }) => {
  if (m.t === 'answer') { asked.get(m.n)?.(m.out); asked.delete(m.n); }
  else if (m.t === 'data') sockets.get(m.id)?.onmessage?.({ data: m.bytes });
  else if (m.t === 'close') sockets.get(m.id)?.closed(m.code, m.reason);
  else if (m.t === 'started') started(m);
};

// the game's connection to the battle in the worker: as much of a WebSocket as it uses (fieldkit/client/connection.js)
class Socket {
  constructor() {
    this.id = ++n; this.readyState = 0; this.bufferedAmount = 0; this.binaryType = 'arraybuffer';
    this.onopen = this.onmessage = this.onclose = this.onerror = null;
    sockets.set(this.id, this);
    worker.postMessage({ t: 'open', id: this.id });
    queueMicrotask(() => { if (this.readyState) return; this.readyState = 1; this.onopen?.(); });
  }
  send(bytes) { if (this.readyState === 1) worker.postMessage({ t: 'data', id: this.id, bytes: bytes.slice().buffer }); }
  close() { if (this.readyState > 1) return; worker.postMessage({ t: 'close', id: this.id }); this.closed(1000, ''); }
  closed(code, reason) { if (this.readyState > 1) return; this.readyState = 3; sockets.delete(this.id); this.onclose?.({ code, reason }); }
}

// ---------------- the server's saved maps ----------------
async function serverMaps() {
  try {
    const { levels } = await (await fetch('/api/matches', { cache: 'no-store', signal: AbortSignal.timeout(4000) })).json();
    return levels.filter((l) => /^map:/.test(l.key)).map((l) => ({ slug: l.key.slice(4), name: l.name }));
  } catch { return []; }   // (no server just now: new land and one's own maps are all there)
}
async function serverMap(slug) {
  const { name } = local.served.find((m) => m.slug === slug) ?? {};
  if (!name) throw new Error('the server has no such map');
  const r = await fetch(`/maps/saved/${slug}.glmap`, { signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(`the server didn’t send ${name}`);
  return { bytes: new Uint8Array(await r.arrayBuffer()), name };
}

// ---------------- what the page calls ----------------
function trial(m) {
  return new Promise((resolve) => {
    const w = new Worker(apart('/tools/editor/trial-worker.js'), { type: 'module' });
    const end = (out) => { w.terminate(); resolve(out); };
    w.onmessage = ({ data }) => end({ ok: true, rev: m.rev, ...data });
    w.onerror = (e) => end({ ok: false, error: `the bots couldn’t play it: ${e.message || 'reload the page'}` });
    w.postMessage(m);
  });
}
const local = self.GL_LOCAL = {
  served: [], lasting: true,
  async call(name, body = {}) {
    if (name === 'trial') { const m = await ask({ t: 'call', name: 'trialmap', body }); return m.ok ? trial(m) : m; }
    if (name === 'open' && body.what?.served !== undefined) {
      try { body = { ...body, what: await serverMap(body.what.served) }; } catch (e) { return { ok: false, error: e.message }; }
    }
    const out = await ask({ t: 'call', name, body });
    if (out.ok && (name === 'open' || name === 'save' || name === 'remove')) try { if (out.slug) localStorage.setItem(LAST, out.slug); else localStorage.removeItem(LAST); } catch { /* none kept */ }
    if (out.ok && name === 'save') navigator.storage?.persist?.().catch(() => {});   // (asked not to be cleared when the device runs short: the browser may say no)
    return out;
  },
  async exit() { await Promise.race([ask({ t: 'call', name: 'keep' }), new Promise((r) => setTimeout(r, 3000))]); location.href = '/'; },
};
document.addEventListener('visibilitychange', () => { if (document.hidden) ask({ t: 'call', name: 'keep' }); });

// open in two tabs at once: each has its own document, and the unsaved work of one alone is kept
let twice = false;
if (typeof BroadcastChannel !== 'undefined') {
  const others = new BroadcastChannel('gridline-editor');
  others.onmessage = ({ data }) => { if (data === 'here?') others.postMessage('here'); else twice = true; };
  others.postMessage('here?');
}

// ---------------- start ----------------
try {
  local.served = await serverMaps();
  let last = null;
  try { last = localStorage.getItem(LAST); } catch { /* none kept */ }
  const what = last ? [{ slug: last }] : [];
  if (!last && local.served.length) try { what.push(await serverMap(local.served[0].slug)); } catch { /* new land then */ }
  what.push({ seed: 1 });
  worker.postMessage({ t: 'start', what });
  const s = await ready;
  if (s.failed) throw new Error(s.failed);
  local.lasting = s.lasting; local.note = twice ? 'The level editor is open in another tab too: only the unsaved work of the one you changed last is kept' : s.error;
  await until(() => window.BF);
  window.BF.watchLocal({ socket: () => new Socket(), map: (hash) => ask({ t: 'file', hash }) });
  await import('./client.js');
} catch (e) { failed(e.message); }
