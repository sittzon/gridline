// Gridline's connection to its server: the engine's session (engine/client/connection.js: reconnect, resume, clock
// sync, delta snapshots, the interpolation buffer) with Gridline's message formats and senders on top.
import { Connection } from '/engine/client/connection.js';
import { C, S, Writer, writeInput, readWelcome, ackMessage } from '/shared/protocol.js';
import { PROTOCOL_VERSION, TICK_RATE, SNAPSHOT_EVERY } from '/shared/constants.js';

export class Net extends Connection {
  constructor(handlers) {
    super(handlers, {
      types: { welcome: S.WELCOME, snapshot: S.SNAPSHOT, delta: S.DELTA, pong: S.PONG },
      tickMs: 1000 / TICK_RATE, snapshotEvery: SNAPSHOT_EVERY, tokenKey: 'bf.token',
    });
    this.name = 'Soldier';
  }

  // ---- the engine's hooks: Gridline's message formats
  hello() { return new Writer(64).u8(C.HELLO).u16(PROTOCOL_VERSION).str(this.spectate ? '' : this.token).str(this.name).u8(this.spectate ? 1 : 0).bytes(); }
  readWelcome(r) { return readWelcome(r); }
  ackMessage(tick) { return ackMessage(tick); }
  pingMessage() { return new Writer(16).u8(C.PING).f64(performance.now()).u16(Math.round(this.rtt)).bytes(); }
  message(type, r) {
    switch (type) {
      case S.EVENTS: this.h.events(r); break;
      case S.CALLOUT:
        this.h.callout({ id: r.u8(), team: r.u8(), squad: r.u8(), kind: r.u8(), target: r.u8(),
          x: r.pos(), y: r.pos(), z: r.pos(), expires: r.u32() });
        break;
      case S.ROSTER: this.h.roster(r); break;
      case S.KICK: {
        const reason = r.str();
        const retry = /restart|full/i.test(reason);
        if (!retry) this.fail();
        this.h.kicked?.(reason, retry);
        break;
      }
    }
  }

  // ---- what the client says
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
  sendTeam(team) { this.send(new Writer(4).u8(C.TEAM).u8(team).bytes()); }
  sendSquad(squad) { this.send(new Writer(2).u8(C.SQUAD).u8(squad).bytes()); }
  sendCallout(kind, target = 0, x = 0, z = 0) { this.send(new Writer(8).u8(C.CALLOUT).u8(kind).u8(target).pos(x).pos(z).bytes()); }
}
