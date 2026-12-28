// A resilient WebSocket session to an authoritative server: connect, auto-reconnect with backoff (sooner when the
// browser comes back online or the tab is shown), session resume by token, clock synchronisation from ping/pong,
// snapshot jitter tracking, and delta snapshots rebuilt and confirmed (fieldkit/wire/delta.js).
//
// A game subclasses it and supplies its message formats:
//   hello()              bytes of the first message (version, token, name, ...)
//   readWelcome(r)       parse the welcome after its type byte; must return { tick, token, ... }
//   ackMessage(tick)     bytes confirming a snapshot (0: lost the baselines, send a full one)
//   pingMessage()        bytes of a ping; the server answers with types.pong: f64 the ping's time, f64 its tick
//   message(type, r)     every other message from the server
// and handlers: status(state, attempt, delay), welcome(w), snapshot(r), disconnected(code).
//
// opts: { types: { welcome, snapshot, delta, pong }, tickMs, snapshotEvery (ticks between snapshots),
//         tokenKey (sessionStorage key for the resume token), path = '/ws', url (a full ws:// URL instead of this
//         page's host + path: a headless client, a test) }
// Outside a browser (Node 22+ has WebSocket) it runs without sessionStorage or page events: bots, load tests.
const storage = { get: (k) => { try { return globalThis.sessionStorage?.getItem(k) || ''; } catch { return ''; } }, set: (k, v) => { try { globalThis.sessionStorage?.setItem(k, v); } catch { /* none */ } } };

import { Reader } from '../wire/codec.js';
import { SnapshotBaselines } from '../wire/delta.js';
import { SnapshotBuffer } from './snapshots.js';

export class Connection {
  constructor(handlers, { types, tickMs, snapshotEvery, tokenKey, path = '/ws', url = null }) {
    this.types = types; this.tickMs = tickMs; this.snapshotEvery = snapshotEvery; this.tokenKey = tokenKey; this.path = path; this.fixedUrl = url;
    this.baselines = new SnapshotBaselines({ keep: 64, snapshot: types.snapshot, delta: types.delta });
    this.buffer = new SnapshotBuffer();
    this.h = handlers;
    this.ws = null;
    this.state = 'idle'; // idle | connecting | open | reconnecting | fatal
    this.attempt = 0;
    this.token = storage.get(tokenKey);
    this.name = '';
    this.rtt = 0; this.jitter = 0;
    this.clockSamples = [];
    this.offset = null; // serverTick = now / tickMs + offset
    this.lastSnapAt = 0; this.snapIntervals = [];
    this.bytesIn = 0; this.bytesOut = 0;
    this.pingTimer = null;
    if (typeof document !== 'undefined') {
      addEventListener('online', () => { if (this.state === 'reconnecting') this.connectNow(); });
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden && this.state === 'reconnecting') this.connectNow();
      });
    }
  }

  get snaps() { return this.buffer.list; }

  url() {
    if (this.fixedUrl) return this.fixedUrl;
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${location.host}${this.path}`;
  }

  // (a game whose server runs in the page itself - a worker - gives something with a WebSocket's readyState, send, close and on* here)
  openSocket() { return new WebSocket(this.url()); }

  // spectate: watch without a slot (the game's hello says so); a later connect() without it swaps the socket for a join
  connect(name, spectate = false) {
    this.name = name; this.spectate = spectate;
    this.attempt = 0;
    this.connectNow();
  }

  close() {
    clearTimeout(this.retryTimer); clearInterval(this.pingTimer); clearInterval(this.quickTimer);
    if (this.ws) { this.ws.onclose = null; try { this.ws.close(); } catch { /* ignore */ } this.ws = null; }
    this.state = 'idle'; this.buffer.clear();
  }

  // give up: no more reconnects (a kick the game won't retry)
  fail() { this.state = 'fatal'; this.ws?.close(); }

  connectNow() {
    clearTimeout(this.retryTimer);
    if (this.ws) { this.ws.onclose = null; try { this.ws.close(); } catch { /* ignore */ } }
    this.state = this.attempt ? 'reconnecting' : 'connecting';
    this.h.status?.(this.state, this.attempt);
    let ws;
    try { ws = this.openSocket(); } catch (e) { return this.scheduleRetry(); }
    ws.binaryType = 'arraybuffer';
    this.ws = ws;
    const openTimeout = setTimeout(() => { if (ws.readyState !== 1) ws.close(); }, 6000);
    ws.onopen = () => {
      clearTimeout(openTimeout);
      if (ws !== this.ws) return;
      ws.send(this.hello());
    };
    ws.onmessage = (e) => { if (ws === this.ws) this.onMessage(e.data); };
    ws.onclose = (e) => {
      console.warn(`[net] socket closed code=${e.code} reason=${e.reason || '-'} state=${this.state}`);
      clearTimeout(openTimeout);
      clearInterval(this.pingTimer);
      if (this.state === 'fatal') return;
      this.h.disconnected?.(e.code);
      this.scheduleRetry();
    };
    ws.onerror = () => { /* onclose follows */ };
  }

  scheduleRetry() {
    this.attempt++;
    this.state = 'reconnecting';
    const delay = Math.min(8000, 400 * 2 ** Math.min(this.attempt, 5)) * (0.75 + Math.random() * 0.5);
    this.h.status?.('reconnecting', this.attempt, delay);
    this.retryTimer = setTimeout(() => this.connectNow(), delay);
  }

  send(bytes) {
    if (this.ws && this.ws.readyState === 1 && this.state === 'open') {
      if (this.ws.bufferedAmount > 64 * 1024) return false; // don't pile onto a congested socket
      this.ws.send(bytes); this.bytesOut += bytes.byteLength; return true;
    }
    return false;
  }

  ping() { this.send(this.pingMessage()); }

  onMessage(data) {
    this.bytesIn += data.byteLength;
    const T = this.types;
    let r;
    try {
      r = new Reader(data);
      let type = r.u8();
      if (type === T.snapshot || type === T.delta) {   // rebuild deltas into the full snapshot; confirm it
        const x = this.baselines.expand(data);
        if (!x) { this.send(this.ackMessage(0)); return; }   // its baseline is gone: ask for a full one
        this.send(this.ackMessage(x.tick));
        r = new Reader(x.full); r.u8(); type = T.snapshot;
      }
      if (type === T.snapshot) {
        const now = performance.now();
        if (this.lastSnapAt) {
          const iv = now - this.lastSnapAt;
          this.snapIntervals.push(iv); if (this.snapIntervals.length > 40) this.snapIntervals.shift();
          const expected = this.snapshotEvery * this.tickMs;
          this.jitter = this.jitter * 0.95 + Math.abs(iv - expected) * 0.05;
        }
        this.lastSnapAt = now;
        this.h.snapshot(r);
      } else if (type === T.pong) {
        const t0 = r.f64(), st = r.f64(), now = performance.now();
        const rtt = now - t0;
        this.rtt = this.rtt ? this.rtt * 0.8 + rtt * 0.2 : rtt;
        const est = st + rtt / 2 / this.tickMs;
        this.clockSamples.push({ rtt, off: est - now / this.tickMs });
        if (this.clockSamples.length > 12) this.clockSamples.shift();
        const best = this.clockSamples.reduce((a, b) => (b.rtt < a.rtt ? b : a));
        if (this.offset === null || Math.abs(best.off - this.offset) > 6) this.offset = best.off;
        else this.offset += (best.off - this.offset) * 0.1;
      } else if (type === T.welcome) {
        const welcome = this.readWelcome(r);
        this.baselines.clear();
        if (!this.spectate) { this.token = welcome.token; storage.set(this.tokenKey, this.token); }
        this.state = 'open';
        const resumed = this.attempt > 0;
        this.attempt = 0;
        this.buffer.clear();
        this.clockSamples.length = 0;
        this.offset = welcome.tick - performance.now() / this.tickMs;
        this.lastSnapAt = this.jitter = 0; this.snapIntervals.length = 0;
        clearInterval(this.quickTimer);
        clearInterval(this.pingTimer);
        this.ping();
        let quick = 0;   // a few quick pings to settle the clock, then one a second
        this.quickTimer = setInterval(() => { this.ping(); if (++quick >= 4) clearInterval(this.quickTimer); }, 150);
        this.pingTimer = setInterval(() => this.ping(), 1000);
        this.h.welcome({ ...welcome, resumed, spectate: this.spectate });
        this.h.status?.('open');
      } else this.message(type, r);
    } catch (e) {
      console.error('bad server message', e);
    }
  }

  // the server's tick now (fractional), from the synchronised clock
  serverTick() { return this.offset === null ? 0 : performance.now() / this.tickMs + this.offset; }

  // interpolation delay in ticks: two snapshot intervals + jitter allowance
  interpDelay() {
    const base = this.snapshotEvery * 2;
    return Math.min(20, base + (this.jitter / this.tickMs) * 2.5);
  }

  pushSnapshot(snap) { return this.buffer.push(snap); }   // (the snapshot let go of, to reuse: SnapshotBuffer.push)
  sample(renderTick) { return this.buffer.sample(renderTick); }
}
