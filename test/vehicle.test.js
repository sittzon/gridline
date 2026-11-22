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

// a map whose tank drives out over open ground: ramming a house is mispredicted by the latency of its destruction
// (the client hears of each fallen block 100 ms late), which isn't what this measures
test('tank driver prediction stays in lockstep with the server (100 ms latency)', () => lockstep(2024, VT.TANK, 60));
// the archipelago's patrol boat: afloat, planing, heeling and running aground, all predicted the same
test('boat driver prediction stays in lockstep with the server (100 ms latency)', () => lockstep(42, VT.BOAT, 25));

function lockstep(SEED, TYPE, minMoved) {
  const game = new Game({ seed: SEED, bots: 0, log: () => {}, weather: 'rain' });
  const ws = new FakeWS();
  game.handleConnection(ws, 'test');
  const toServer = []; // [deliverTick, bytes]
  const LAT = 6;
  const sendNow = (bytes) => ws.emit('message', Buffer.from(bytes), true);
  sendNow(new Writer().u8(C.HELLO).u16(PROTOCOL_VERSION).str('').str('driver').bytes());
  sendNow(new Writer().u8(C.MAP).str(game.mapFile.hash).bytes());
  sendNow(new Writer().u8(C.SPAWN).u8(255).bytes());
  const player = [...game.players.values()][0];
  for (let i = 0; i < 400 && !player.alive; i++) game.update();
  assert.ok(player.alive);
  const tank = game.vehicles.find((v) => v.type === TYPE && v.team === player.team);
  player.s.x = tank.x + 3; player.s.z = tank.z; player.s.y = Math.max(game.map.heightAt(player.s.x, player.s.z), TYPE === VT.BOAT ? -1.3 : -99);   // (beside a boat: afloat)

  const map = createMap(SEED);   // (both sides are Node here, so this is the server's map)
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
  assert.ok(inTank, 'player should have entered the vehicle');
  assert.ok(moved > minMoved, `the vehicle should have driven (${moved.toFixed(0)} m)`);
  assert.ok(maxErr < 0.02, `vehicle prediction drifted by ${maxErr}`);
}

test('helicopter fuel: burns in flight, an empty tank autorotates down, its own HQ refuels it', async () => {
  const { createVehicle, HELI_FUEL } = await import('../shared/vehicles.js');
  const map = createMap(1337);
  const h = map.hqs[0], far = map.hqs[1];
  // up and away from home: climbing burns fuel
  const v = createVehicle(0, VT.HELI, 0, far.x - 60, map.heightAt(far.x - 60, far.z) + 30, far.z, 0);
  v.onGround = 0;
  const hover = { buttons: 0, mx: 0, mz: 0, yaw: 0, pitch: 0 }, climb = { ...hover, buttons: BTN.JUMP };
  for (let i = 0; i < 60 * 10; i++) stepVehicle(v, hover, map, DT, { wet: 0 });
  assert.ok(Math.abs(v.fuel - (1 - 10 / HELI_FUEL.time)) < 0.01, `10 s of level flight burns 10 s of fuel (${v.fuel.toFixed(3)})`);
  const rate = (inp, secs = 5) => { const f0 = v.fuel; for (let i = 0; i < 60 * secs; i++) stepVehicle(v, inp, map, DT, { wet: 0 }); return (f0 - v.fuel) * HELI_FUEL.time / secs; };
  assert.ok(Math.abs(rate({ ...hover, mz: 1 }) - 1) < 0.01, 'flying along: the normal rate');
  assert.ok(Math.abs(rate(climb, 2) - HELI_FUEL.climb) < 0.01, 'climbing burns more');
  assert.ok(Math.abs(rate({ ...hover, buttons: BTN.CROUCH }, 2) - HELI_FUEL.idle) < 0.01, 'letting down: the idle rate');
  // run dry: it comes down however hard the pilot climbs, and can't lift off again
  v.fuel = 0.001; const y0 = v.y;
  for (let i = 0; i < 60 * 3; i++) stepVehicle(v, climb, map, DT, { wet: 0 });
  assert.ok(v.fuel === 0 && v.y < y0 - 8, `engine out: autorotates down (${(y0 - v.y).toFixed(1)} m in 3 s)`);
  assert.ok(v.throttle === -1, 'the dead engine shows (rotors stop once down)');
  for (let i = 0; i < 60 * 20 && !v.onGround; i++) stepVehicle(v, hover, map, DT, { wet: 0 });
  assert.ok(v.onGround, 'it lands');
  for (let i = 0; i < 60 * 2; i++) stepVehicle(v, climb, map, DT, { wet: 0 });
  assert.ok(v.onGround, 'no lift-off on an empty tank');
  // idling on the ground with the rotors turning burns the idle rate (away from home, so no top-up)
  const w = createVehicle(2, VT.HELI, 0, far.x - 60, map.heightAt(far.x - 60, far.z) + 0.5, far.z, 0);
  for (let i = 0; i < 60 * 2; i++) stepVehicle(w, null, map, DT, { wet: 0 });   // settle on its skids
  for (let i = 0; i < 60 * 10; i++) stepVehicle(w, hover, map, DT, { wet: 0 });
  assert.ok(w.onGround && Math.abs((1 - w.fuel) * HELI_FUEL.time / 10 - HELI_FUEL.idle) < 0.01, `idling on the ground burns the idle rate (${w.fuel.toFixed(4)})`);
  // set down at its own HQ, the bowser fills it
  const u = createVehicle(1, VT.HELI, 0, h.x + 10, map.heightAt(h.x + 10, h.z), h.z, 0); u.fuel = 0;
  for (let i = 0; i < 60 * (HELI_FUEL.refill + 1); i++) stepVehicle(u, null, map, DT, { wet: 0 });
  assert.equal(u.fuel, 1, 'refuelled at home');
});

test('a landed helicopter is solid to soldiers on foot', async () => {
  const { createVehicle, heliPush } = await import('../shared/vehicles.js');
  const v = createVehicle(0, VT.HELI, 0, 0, 5, 0, 0.7);
  const s = createPlayerState(); s.alive = 1; s.x = 0.3; s.y = 5; s.z = 0.2;
  assert.ok(heliPush(s, v), 'pushed');
  assert.ok(!heliPush(s, v), 'and now clear of the fuselage');
  v.onGround = 0; s.x = 0; s.z = 0;
  assert.ok(!heliPush(s, v), 'a hovering one is not in the way on foot');
});
