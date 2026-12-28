// The level editor in a player's own browser (/?editor; public/js/early.js puts this into the game's page): the editor's page
// (client.js) with its server in a worker beside it (browser-worker.js) instead of a process on one's own machine. The maps stay in
// this browser. The game's server is asked for its saved maps, to start from, and keeps the player's own if they want it to: to be
// played in a private match, and opened again on another device (server/own-maps.js, under their profile).
//
// self.GL_LOCAL, for client.js: call(name, body) -> the answer; served: [{ slug, name }], the server's maps; own: [{ key, slug, name,
// time }], the player's own there; send(rev, slug, replace) / share(key, on) / unsend(key) / play(key); exit(); lasting: whether this browser keeps anything
import { apart } from '/fieldkit/client/pwa.js';
import { ownMaps } from '/js/own-maps.js';

const LAST = 'gl.editor.last';   // the map that was open: opened again the next time
const SENT = 'gl.editor.sent';   // { level key: time }: the server's copies this browser put there or opened, so its next replaces them unasked
const sent = () => { try { return JSON.parse(localStorage.getItem(SENT)) || {}; } catch { return {}; } };
const note = (key, time) => { try { localStorage.setItem(SENT, JSON.stringify({ ...sent(), [key]: time })); } catch { /* none kept: it asks */ } };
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
  served: [], own: [], lasting: true,
  stopped: false,   // (the admin has stopped this player sharing)
  async refreshOwn() { const r = await ownMaps('list'); if (r.ok) { local.own = r.maps; local.stopped = r.stopped; } return r; },
  async share(key, on) { const r = await ownMaps('share', { key, on: on ? 1 : 0 }); if (r.ok) local.own = local.own.map((o) => (o.key === key ? r.map : o)); return r; },
  // the map as it is, onto the server (replace: over a copy the player said may go)
  async send(rev, slug, replace = null) {
    const m = await ask({ t: 'call', name: 'sendable', body: { rev } });
    if (!m.ok) return m;
    const there = local.own.find((o) => o.slug === slug);
    const r = await ownMaps('save', { slug, replace: replace ?? (there && sent()[there.key]) }, [m.map, m.project]);
    if (r.ok) { note(r.map.key, r.map.time); local.own = [r.map, ...local.own.filter((o) => o.key !== r.map.key)]; }
    return r;
  },
  async unsend(key) { const r = await ownMaps('remove', { key }); if (r.ok) local.own = r.maps; return r; },
  async play(key) { await local.keep(); location.href = `/#make=${key}`; },   // (main.js MAKE_ON_LOAD)
  async call(name, body = {}) {
    if (name === 'trial') { const m = await ask({ t: 'call', name: 'trialmap', body }); return m.ok ? trial(m) : m; }
    if (name === 'open' && body.what?.served !== undefined) {
      try { body = { ...body, what: await serverMap(body.what.served) }; } catch (e) { return { ok: false, error: e.message }; }
    }
    if (name === 'open' && body.what?.own !== undefined) {
      const o = local.own.find((m) => m.key === body.what.own), r = o ? await ownMaps('open', { key: o.key }) : { error: 'that map isn’t on the server any more' };
      if (!r.ok) return { ok: false, error: r.error };
      note(o.key, o.time);
      body = { ...body, what: { bytes: r.bytes, name: 'your copy on the server' } };
    }
    const out = await ask({ t: 'call', name, body });
    if (out.ok && (name === 'open' || name === 'save' || name === 'remove')) try { if (out.slug) localStorage.setItem(LAST, out.slug); else localStorage.removeItem(LAST); } catch { /* none kept */ }
    if (out.ok && name === 'save') navigator.storage?.persist?.().catch(() => {});   // (asked not to be cleared when the device runs short: the browser may say no)
    return out;
  },
  keep: () => Promise.race([ask({ t: 'call', name: 'keep' }), new Promise((r) => setTimeout(r, 3000))]),
  async exit() { await local.keep(); location.href = '/'; },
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
  await Promise.all([import('./client.js'), local.refreshOwn()]);
  dispatchEvent(new Event('gl-own-maps'));
} catch (e) { failed(e.message); }
