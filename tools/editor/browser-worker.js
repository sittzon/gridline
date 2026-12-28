// The level editor's other half in a player's own browser: what server.js is on one's own machine. A module worker of the game's page
// (browser.js starts it) with the document, its maps kept in the browser (browser-store.js), and the battle with nobody in it - the
// server's own Game - which the page watches over messages in place of a socket.
//
// From the page:                                          to it:
//   { t: 'start', what: [openings, the first that will] }   { t: 'started', error, lasting }
//   { t: 'call', n, name, body }                             { t: 'answer', n, out }
//   { t: 'file', n, hash }      (a map the battle named)     { t: 'answer', n, out: bytes or null }
//   { t: 'open' | 'data' | 'close', id, bytes }  a socket    { t: 'data' | 'close', id, bytes, code, reason }
import { startLoop } from '../../fieldkit/server/loop.js';
import { MapStore } from '../../server/map-store.js';
import { TICK_RATE } from '../../shared/constants.js';
import { Doc, nameIn } from './document.js';
import { Refused } from './model.js';
import { BrowserStore } from './browser-store.js';
import { createSession, trialOf, answer } from './session.js';

// The work since the last save is kept beside the maps this long after an edit (ms). Soon: a page that's closed takes its worker with it
// at once, with no time left to write anything
const KEEP_AFTER = 700;
let store = null, session = null, keeping = 0;
const sockets = new Map();

// the page's connection, with what a Game asks of one (fieldkit/server/ws.js)
class Socket {
  constructor(id) { this.id = id; this.open = true; this.bufferedAmount = 0; this.heard = { message: [], close: [] }; }
  on(type, fn) { this.heard[type]?.push(fn); return this; }
  tell(type, ...args) { for (const fn of this.heard[type]) fn(...args); }
  send(bytes) { if (this.open) { const b = bytes.slice().buffer; postMessage({ t: 'data', id: this.id, bytes: b }, [b]); } }   // (a copy: the game writes its next message into the same bytes)
  close(code = 1000, reason = '') { if (this.gone()) postMessage({ t: 'close', id: this.id, code, reason }); }
  terminate() { this.close(1006); }
  gone() { if (!this.open) return false; this.open = false; sockets.delete(this.id); this.tell('close'); return true; }
}

// the saved map an opening is held against, fetched: its own, or the one the work kept (or a file handed over) was made on
async function readyFor(what) {
  const slug = what.slug ?? (what.autosave !== undefined ? nameIn(store.kept()) : what.bytes ? nameIn(what.bytes) : null);
  if (slug) await store.ready(String(slug));
}
const calls = {
  async open(b) {
    await readyFor(b.what ?? {});
    return session.writes.open(b);
  },
  async catalog() { await store.refresh(); return { ...session.reads.catalog(), lasting: store.lasting }; },
  async save(b) {
    await store.ready(String(b.slug ?? ''));   // (another tab may have saved over it since: the document sees that it has changed)
    const out = session.writes.save(b);
    await store.settled();
    return out;
  },
  async remove(b) {   // a saved map taken out of the browser; the one that's open stays open, unsaved
    const slug = String(b.slug ?? ''), { doc } = session;
    if (!doc.list().includes(slug)) throw new Refused(`there’s no saved map ${slug}`);
    store.remove(slug);
    if (doc.slug === slug) { doc.unsave(); session.show(); }
    await store.settled();
    return session.state();
  },
  async keep() { keep(); await store.settled(); return { ok: true }; },   // (the page is being left)
  project() { return { ok: true, name: session.doc.slug ?? 'untitled', bytes: session.doc.project(true) }; },   // (a file of it, to keep or hand over)
  sendable(b) {   // (for the game's server: the finished map and what it's made from)
    session.current(b);
    const { doc } = session;
    if (doc.built.wrong) throw new Refused(`it can’t be played: ${doc.built.wrong}`);
    return { ok: true, map: doc.built.bytes, project: doc.project(true) };
  },
  trialmap(b) {
    session.current(b);
    const { doc } = session;
    if (doc.built.wrong) throw new Refused(`bots can’t play it: ${doc.built.wrong}`);
    return { ok: true, rev: doc.rev, bytes: doc.built.bytes, key: doc.key, ...trialOf(b) };
  },
};
const callOf = (name) => calls[name] ?? (Object.hasOwn(session.reads, name) ? session.reads[name] : Object.hasOwn(session.writes, name) ? session.writes[name] : null);

async function start(openings) {
  store = await BrowserStore.open();
  const doc = new Doc(store);
  let error = null;
  if (store.kept()) openings = [{ autosave: true }, ...openings];   // (work that wasn't saved: gone on with, not asked about)
  for (const what of openings) {
    try {
      await readyFor(what);
      doc.open(what);
      break;
    } catch (e) { if (!(e instanceof Refused)) throw e; error ??= e.message; }
  }
  if (!doc.base) throw new Error(error ?? 'nothing to open');
  session = createSession({ doc, maps: new MapStore() });
  startLoop({ rate: TICK_RATE, step: () => session.game.update(), log: (msg, e) => { if (e) console.error(msg, e); } });   // (building land holds it up: only errors are news)
  return error;
}
function keep() { clearTimeout(keeping); keeping = 0; try { session?.doc.autosave(); } catch (e) { console.warn(`[editor] the work wasn’t kept: ${e.message}`); } }

// one call at a time, in the order they came: opening and saving wait for the database, and nothing may change the document meanwhile.
// The first waits for the start to be over (a page hidden while it loads asks for its work to be kept, before there's any), and one that
// fails is answered like any other: the rest come after it
let begun, queue = new Promise((resolve) => { begun = resolve; });
onmessage = ({ data: m }) => {
  switch (m.t) {
    case 'start':
      start(m.what).then((error) => postMessage({ t: 'started', error, lasting: store.lasting }), (e) => { console.error(e); postMessage({ t: 'started', failed: e.message }); }).then(begun);
      break;
    case 'call':
      queue = queue.then(async () => {
        if (!session) return postMessage({ t: 'answer', n: m.n, out: { ok: false, error: 'the editor couldn’t start' } });
        const fn = callOf(m.name), { out } = fn ? await answer(async (b) => fn(b), m.body ?? {}) : { out: { ok: false, error: `the editor has no ${m.name}` } };
        postMessage({ t: 'answer', n: m.n, out });
        if (session.doc.edits !== session.doc.autosaved) { clearTimeout(keeping); keeping = setTimeout(keep, KEEP_AFTER); }
      }).catch((e) => { console.error(e); postMessage({ t: 'answer', n: m.n, out: { ok: false, error: `the editor failed: ${e.message}` } }); });
      break;
    case 'file': postMessage({ t: 'answer', n: m.n, out: session.game.maps.files.get(m.hash)?.bytes ?? null }); break;
    case 'open': { const s = new Socket(m.id); sockets.set(m.id, s); session.game.handleConnection(s, 'page'); break; }
    case 'data': sockets.get(m.id)?.tell('message', new Uint8Array(m.bytes), true); break;
    case 'close': sockets.get(m.id)?.gone(); break;
  }
};
