// In-process end-to-end test of vehicle netcode: a fake socket with simulated latency drives the
// real Game through the real wire protocol; a mini client predicts its tank and reconciles.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Game } from '../server/game.js';
import { C, S, Writer, Reader, writeInput, readSelf, quantizeInput, readEnv } from '../shared/protocol.js';
import { PROTOCOL_VERSION, DT, BTN } from '../shared/constants.js';
import { createPlayerState, copyPlayerState, stepPlayer } from '../shared/sim.js';
import { VT, copyVehicle, readVehFull, stepVehicle, stepSeat, newVehEvent } from '../shared/vehicles.js';
import { createMap, deformCrater } from '../shared/map.js';

class FakeWS extends EventEmitter {
  constructor() { super(); this.open = true; this.bufferedAmount = 0; this.out = []; }
  send(b) { this.out.push(new Uint8Array(b)); }
  close() { this.open = false; }
  terminate() { this.open = false; }
}

test('tank driver prediction stays in lockstep with the server (100 ms latency)', () => {
  const game = new Game({ bots: 0, log: () => {}, weather: 'rain' });
  const ws = new FakeWS();
  game.handleConnection(ws, 'test');
  const toServer = []; // [deliverTick, bytes]
  const LAT = 6;
  const sendNow = (bytes) => ws.emit('message', Buffer.from(bytes), true);
  sendNow(new Writer().u8(C.HELLO).u16(PROTOCOL_VERSION).str('').str('driver').bytes());
  sendNow(new Writer().u8(C.SPAWN).u8(255).bytes());
  const player = [...game.players.values()][0];
  for (let i = 0; i < 400 && !player.alive; i++) game.update();
  assert.ok(player.alive);
  const tank = game.vehicles.find((v) => v.type === VT.TANK && v.team === player.team);
  player.s.x = tank.x + 3; player.s.z = tank.z; player.s.y = game.map.heightAt(player.s.x, player.s.z);

  const map = createMap(1337);
  const pred = createPlayerState(); let predVeh = null;
  const pending = [];
  let seq = 0, maxErr = 0, inTank = false, snapsInTank = 0;
  const env = { wet: 0 };
  const replay = (inp) => {
    stepPlayer(pred, inp, map, DT);
    if (pred.veh >= 0 && predVeh) { if (pred.seat === 0) stepVehicle(predVeh, inp, map, DT, env); else stepSeat(predVeh, pred.seat, inp, DT, newVehEvent()); }
  };
  const inbox = [];
  // destruction reaches the client with the same latency as events (the real client applies DESTROY on arrival)
  const destroyQ = []; let destroyedSeen = 0;
  for (let t = 0; t < 60 * 20; t++) {
    // client input
    const phase = t < 30 ? 'enter' : 'drive';
    const buttons = phase === 'enter' ? (t === 5 ? BTN.USE : 0) : ((t % 240 > 200 ? BTN.FIRE : 0) | (t > 600 ? BTN.SPRINT : 0));
    const inp = quantizeInput({ seq: ++seq, buttons, yaw: -Math.PI / 2 + Math.sin(t * 0.01), pitch: 0.05, mx: phase === 'drive' ? Math.sin(t * 0.013) : 0, mz: phase === 'drive' ? 1 : 0, weapon: 0, renderTick: game.tick });
    replay(inp);
    pending.push(inp);
    const w = new Writer(); w.u8(C.INPUT).u8(1); writeInput(w, inp);
    toServer.push([t + LAT, w.bytes().slice()]);
    while (toServer.length && toServer[0][0] <= t) sendNow(toServer.shift()[1]);
    game.update();
    for (const b of ws.out.splice(0)) inbox.push([t + LAT, b]);
    if (game.destroyed.length > destroyedSeen) { destroyQ.push([t + LAT, game.destroyed.slice(destroyedSeen)]); destroyedSeen = game.destroyed.length; }
    while (destroyQ.length && destroyQ[0][0] <= t) for (const id of destroyQ.shift()[1]) map.alive[id] = 0;
    // client receives
    while (inbox.length && inbox[0][0] <= t) {
      const r = new Reader(inbox.shift()[1]);
      const type = r.u8();
      if (type === S.EVENTS) {
        r.u32(); const n = r.u16();
        for (let k = 0; k < n; k++) {
          const et = r.u8();
          if (et === 5) { r.u8(); const x = r.pos(); r.pos(); const z = r.pos(); const cr = r.u8() / 20, cd = r.u8() / 100; if (cr > 0) deformCrater(map, x, z, cr, cd); }
          else break; // other events not needed for this test
        }
        continue;
      }
      if (type !== S.SNAPSHOT) continue;
      r.u32(); const ack = r.u32(); r.u8();
      const s = createPlayerState(); readSelf(r, s);
      const sv = s.veh >= 0 ? readVehFull(r, { w: [] }) : null;
      r.u16(); r.u16(); r.u8(); r.i8(); r.u16();
      env.wet = readEnv(r, {}).wet;
      while (pending.length && pending[0].seq <= ack) pending.shift();
      const old = predVeh ? [predVeh.x, predVeh.y, predVeh.z] : null;
      const wasVeh = pred.veh;
      copyPlayerState(pred, s);
      if (sv) {
        if (!predVeh || wasVeh !== s.veh) predVeh = copyVehicle({}, sv); else copyVehicle(predVeh, sv);
        for (const p of pending) replay(p);
        if (old && wasVeh === s.veh) { maxErr = Math.max(maxErr, Math.hypot(old[0] - predVeh.x, old[1] - predVeh.y, old[2] - predVeh.z)); snapsInTank++; }
        inTank = true;
      } else { predVeh = null; for (const p of pending) replay(p); }
    }
  }
  const moved = Math.hypot(tank.x - tank.spawn.x, tank.z - tank.spawn.z);
  console.log({ inTank, snapsInTank, maxErr, moved: Math.round(moved), turret: tank.turret.toFixed(3), craters: game.map.craters.length, destroyed: game.destroyed.length });
  assert.ok(inTank, 'player should have entered the tank');
  assert.ok(moved > 60, 'tank should have driven');
  assert.ok(maxErr < 0.02, `vehicle prediction drifted by ${maxErr}`);
});
