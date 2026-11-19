// Network layer: resilient WebSocket session (auto-reconnect with backoff + session resume),
// clock synchronisation and snapshot buffering for entity interpolation.
import { C, S, Writer, Reader, writeInput, readWelcome, SnapshotBaselines, ackMessage } from '/shared/protocol.js';
import { PROTOCOL_VERSION, TICK_RATE, SNAPSHOT_EVERY } from '/shared/constants.js';

const TICK_MS = 1000 / TICK_RATE;

export class Net {
  constructor(handlers) {
    this.baselines = new SnapshotBaselines();
    this.h = handlers;
    this.ws = null;
    this.state = 'idle'; // idle | connecting | open | reconnecting | fatal
    this.attempt = 0;
    this.token = sessionStorage.getItem('bf.token') || '';
    this.name = 'Soldier';
    this.rtt = 0; this.jitter = 0;
    this.clockSamples = [];
    this.offset = null; // serverTick = now/TICK_MS + offset
    this.snaps = [];
    this.lastSnapAt = 0; this.snapIntervals = [];
    this.bytesIn = 0; this.bytesOut = 0;
    this.pingTimer = null;
    addEventListener('online', () => { if (this.state === 'reconnecting') this.connectNow(); });
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && this.state === 'reconnecting') this.connectNow();
    });
  }

  url() {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${location.host}/ws`;
  }

  // spectate: watch the battle from the title screen (snapshots and world events, no slot); a later connect() without
  // it swaps the socket for a real join
  connect(name, spectate = false) {
    this.name = name; this.spectate = spectate;
    this.attempt = 0;
    this.connectNow();
  }

  close() {
    clearTimeout(this.retryTimer); clearInterval(this.pingTimer); clearInterval(this.quickTimer);
    if (this.ws) { this.ws.onclose = null; try { this.ws.close(); } catch { /* ignore */ } this.ws = null; }
    this.state = 'idle'; this.snaps.length = 0;
  }

  connectNow() {
    clearTimeout(this.retryTimer);
    if (this.ws) { this.ws.onclose = null; try { this.ws.close(); } catch { /* ignore */ } }
    this.state = this.attempt ? 'reconnecting' : 'connecting';
    this.h.status?.(this.state, this.attempt);
    let ws;
    try { ws = new WebSocket(this.url()); } catch (e) { return this.scheduleRetry(); }
    ws.binaryType = 'arraybuffer';
    this.ws = ws;
    const openTimeout = setTimeout(() => { if (ws.readyState !== 1) ws.close(); }, 6000);
    ws.onopen = () => {
      clearTimeout(openTimeout);
      if (ws !== this.ws) return;
      const w = new Writer(64); w.u8(C.HELLO).u16(PROTOCOL_VERSION).str(this.spectate ? '' : this.token).str(this.name).u8(this.spectate ? 1 : 0);
      ws.send(w.bytes());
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

  sendInputs(list) {
    for (let i = 0; i < list.length; i += 16) {
      const chunk = list.slice(i, i + 16);
      const w = new Writer(8 + chunk.length * 26);
      w.u8(C.INPUT).u8(chunk.length);
      for (const inp of chunk) writeInput(w, inp);
      this.send(w.bytes());
    }
  }
  sendSpawn(point, cls = 0) { this.send(new Writer(4).u8(C.SPAWN).u8(point).u8(cls).bytes()); }
  sendChat(text) { this.send(new Writer(130).u8(C.CHAT).str(text).bytes()); }
  sendBotSkill(pct) { this.send(new Writer(4).u8(C.BOTSKILL).u8(pct).bytes()); }
  sendTeam(team) { this.send(new Writer(4).u8(C.TEAM).u8(team).bytes()); }

  sendSquad(squad) { this.send(new Writer(2).u8(C.SQUAD).u8(squad).bytes()); }
  sendCallout(kind, target = 0, x = 0, z = 0) { this.send(new Writer(8).u8(C.CALLOUT).u8(kind).u8(target).pos(x).pos(z).bytes()); }

  ping() {
    const w = new Writer(16); w.u8(C.PING).f64(performance.now()).u16(Math.round(this.rtt));
    this.send(w.bytes());
  }

  onMessage(data) {
    this.bytesIn += data.byteLength;
    let r;
    try {
      r = new Reader(data);
      let type = r.u8();
      if (type === S.SNAPSHOT || type === S.DELTA) {   // rebuild deltas into the full snapshot; confirm it (protocol.js)
        const x = this.baselines.expand(data);
        if (!x) { this.send(ackMessage(0)); return; }   // its baseline is gone: ask for a full one
        this.send(ackMessage(x.tick));
        r = new Reader(x.full); r.u8(); type = S.SNAPSHOT;
      }
      switch (type) {
        case S.WELCOME: {
          const welcome = readWelcome(r);
          this.baselines.clear();
          if (!this.spectate) { this.token = welcome.token; sessionStorage.setItem('bf.token', this.token); }
          this.state = 'open';
          const resumed = this.attempt > 0;
          this.attempt = 0;
          this.snaps.length = 0;
          this.clockSamples.length = 0;
          this.offset = welcome.tick - performance.now() / TICK_MS;
          this.lastSnapAt = this.jitter = 0; this.snapIntervals.length = 0;
          clearInterval(this.quickTimer);
          clearInterval(this.pingTimer);
          this.ping();
          let quick = 0;
          this.quickTimer = setInterval(() => { this.ping(); if (++quick >= 4) clearInterval(this.quickTimer); }, 150);
          this.pingTimer = setInterval(() => this.ping(), 1000);
          this.h.welcome({ ...welcome, resumed, spectate: this.spectate });
          this.h.status?.('open');
          break;
        }
        case S.PONG: {
          const t0 = r.f64(), st = r.f64(), now = performance.now();
          const rtt = now - t0;
          this.rtt = this.rtt ? this.rtt * 0.8 + rtt * 0.2 : rtt;
          const est = st + rtt / 2 / TICK_MS;
          this.clockSamples.push({ rtt, off: est - now / TICK_MS });
          if (this.clockSamples.length > 12) this.clockSamples.shift();
          const best = this.clockSamples.reduce((a, b) => (b.rtt < a.rtt ? b : a));
          if (this.offset === null || Math.abs(best.off - this.offset) > 6) this.offset = best.off;
          else this.offset += (best.off - this.offset) * 0.1;
          break;
        }
        case S.SNAPSHOT: {
          const now = performance.now();
          if (this.lastSnapAt) {
            const iv = now - this.lastSnapAt;
            this.snapIntervals.push(iv); if (this.snapIntervals.length > 40) this.snapIntervals.shift();
            const expected = SNAPSHOT_EVERY * TICK_MS;
            this.jitter = this.jitter * 0.95 + Math.abs(iv - expected) * 0.05;
          }
          this.lastSnapAt = now;
          this.h.snapshot(r);
          break;
        }
        case S.EVENTS: this.h.events(r); break;
        case S.CALLOUT:
          this.h.callout({ id: r.u8(), team: r.u8(), squad: r.u8(), kind: r.u8(), target: r.u8(),
            x: r.pos(), y: r.pos(), z: r.pos(), expires: r.u32() });
          break;
        case S.ROSTER: this.h.roster(r); break;
        case S.KICK: {
          const reason = r.str();
          const retry = /restart|full/i.test(reason);
          if (!retry) { this.state = 'fatal'; this.ws.close(); }
          this.h.kicked?.(reason, retry);
          break;
        }
      }
    } catch (e) {
      console.error('bad server message', e);
    }
  }

  serverTick() { return this.offset === null ? 0 : performance.now() / TICK_MS + this.offset; }

  // interpolation delay in ticks: two snapshot intervals + jitter allowance
  interpDelay() {
    const base = SNAPSHOT_EVERY * 2;
    return Math.min(20, base + (this.jitter / TICK_MS) * 2.5);
  }

  pushSnapshot(snap) {
    const s = this.snaps;
    if (s.length && snap.tick <= s[s.length - 1].tick) return; // out of order / duplicate
    s.push(snap);
    while (s.length > 40) s.shift();
  }

  // returns [a, b, t] for render tick
  sample(renderTick) {
    const s = this.snaps;
    if (!s.length) return null;
    if (renderTick <= s[0].tick) return [s[0], s[0], 0];
    for (let i = s.length - 1; i >= 0; i--) {
      if (s[i].tick <= renderTick) {
        const a = s[i], b = s[i + 1];
        if (!b) return [a, a, 0];
        return [a, b, (renderTick - a.tick) / (b.tick - a.tick)];
      }
    }
    return [s[0], s[0], 0];
  }
}
