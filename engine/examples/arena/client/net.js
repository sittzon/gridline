// Arena's client netcode, on fieldkit's Connection: the message formats, and prediction of the player's own movement
// with reconciliation against each snapshot. No DOM here: the browser page and the headless test both use it.
import { Connection } from '../../../client/connection.js';
import { InputQueue, absorbError, decayError } from '../../../client/predict.js';
import { EventTimeline } from '../../../client/timeline.js';
import { EntityTracks } from '../../../client/tracks.js';
import { Writer } from '../../../wire/codec.js';
import { VERSION, TICK_MS, SNAPSHOT_EVERY, C, S, E, quantizeInput, writeInput, step, readSelf, readPlayers } from '../shared/game.js';

export class ArenaNet extends Connection {
  constructor(handlers, opts = {}) {
    super(handlers, { types: { welcome: S.WELCOME, snapshot: S.SNAPSHOT, delta: S.DELTA, pong: S.PONG }, tickMs: TICK_MS, snapshotEvery: SNAPSHOT_EVERY, tokenKey: 'arena.token', ...opts });
  }
  hello() { return new Writer(64).u8(C.HELLO).u8(VERSION).str(this.token).str(this.name).bytes(); }
  readWelcome(r) { return { id: r.u8(), tick: r.u32(), token: r.str() }; }
  ackMessage(tick) { return new Writer(5).u8(C.ACK).u32(tick).bytes(); }
  pingMessage() { return new Writer(9).u8(C.PING).f64(performance.now()).bytes(); }
  message(type, r) {
    if (type === S.EVENTS) {
      const tick = r.u32();
      for (let n = r.u16(); n > 0; n--) {
        const kind = r.u8();
        if (kind === E.SHOT) this.h.event?.({ tick, kind, id: r.u8(), x: r.pos(), z: r.pos(), aim: r.u16() / 65535 * 2 * Math.PI, dist: r.pos() });
        else if (kind === E.KILL) this.h.event?.({ tick, kind, killer: r.u8(), victim: r.u8() });
      }
    } else if (type === S.KICK) { this.h.kicked?.(r.str()); this.fail(); }
  }
  sendInputs(list) {
    const w = new Writer(4 + list.length * 9).u8(C.INPUT).u8(list.length);
    for (const i of list) writeInput(w, i);
    return this.send(w.bytes());
  }
}

// The player's side of a match: its predicted position, the unconfirmed inputs, the other players' snapshots to
// interpolate, and world events held for the interpolated timeline.
//   input(raw)        once a tick: { mx, mz, aim, buttons } -> stepped at once, sent with the two before it
//   snapshot (auto)   correct the prediction and replay what the server hasn't applied yet
//   frame(dt)         decay the visual correction; draw the player at self + offset
//   others(renderTick) the other players, each interpolated between its own samples (far ones arrive less often)
export class ArenaClient {
  constructor({ url = null, name = 'Player', onEvent = null, onKick = null } = {}) {
    this.self = { x: 0, z: 0, aim: 0, alive: false };
    this.id = 0; this.seq = 0; this.offset = [0, 0, 0];
    this.pending = new InputQueue(180);
    this.events = new EventTimeline({ lead: SNAPSHOT_EVERY, max: 200 });
    this.last = null;   // the newest snapshot: { tick, self, players }
    this.tracks = new EntityTracks({ snapshotEvery: SNAPSHOT_EVERY });
    this.fresh = 0; this.held = 0;   // records received fresh / repeated (interest management at work)
    this.snapshots = 0;
    this.net = new ArenaNet({
      welcome: (w) => { this.id = w.id; this.pending.clear(); },
      snapshot: (r) => this.onSnapshot(r),
      event: (e) => { if (e.kind === E.SHOT && e.id === this.id) return; this.events.push(e); onEvent?.(e); },   // own shots are drawn when fired
      kicked: onKick,
      disconnected: () => this.pending.clear(),
    }, url ? { url } : {});
    this.name = name;
  }
  connect() { this.net.connect(this.name); }
  close() { this.net.close(); }
  input(raw) {
    if (this.net.state !== 'open' || !this.self.alive) return null;
    const i = quantizeInput({ ...raw, seq: ++this.seq });
    step(this.self, i);
    this.pending.push(i);
    const l = this.pending.list;
    this.net.sendInputs(l.slice(-3));   // the last three: one lost packet costs nothing
    return i;
  }
  onSnapshot(r) {
    const tick = r.u32(), me = readSelf(r), players = readPlayers(r, tick);
    for (const p of players.values()) { if (this.tracks.push(p.id, p.tick, p)) this.fresh++; else this.held++; }
    this.tracks.retain(players);
    this.snapshots++;
    this.last = { tick, self: me, players };
    this.net.pushSnapshot(this.last);
    this.pending.ack(me.lastSeq);
    const bx = this.self.x, bz = this.self.z;
    const wasAlive = this.self.alive;
    Object.assign(this.self, { x: me.x, z: me.z, alive: me.alive });
    if (!me.alive) { this.pending.clear(); return; }
    this.pending.replay((i) => step(this.self, i));
    if (wasAlive) absorbError(this.offset, bx - this.self.x, 0, bz - this.self.z, 3);   // a respawn is a jump, not a correction
    else this.offset[0] = this.offset[2] = 0;
  }
  frame(dt) { decayError(this.offset, Math.exp(-dt * 12)); }
  *others(renderTick) {
    if (!this.last) return;
    for (const id of this.last.players.keys()) {
      if (id === this.id) continue;
      const s = this.tracks.sample(id, renderTick);
      if (s) yield s;
    }
  }
}
