// In-process end-to-end test of vehicle netcode: a fake socket with simulated latency drives the
// real Game through the real wire protocol; a mini client predicts its tank and reconciles.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Game } from '../server/game.js';
import { C, S, Writer, Reader, writeInput, readSelf, quantizeInput, readEnv } from '../shared/protocol.js';
import { PROTOCOL_VERSION, DT, BTN, PLAYER } from '../shared/constants.js';
import { createPlayerState, copyPlayerState, stepPlayer } from '../shared/sim.js';
import { VT, VDEF, parkedPush, wirePose, copyVehicle, readVehFull, stepVehicle, stepSeat, newVehEvent } from '../shared/vehicles.js';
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

// the server's vehicles as a snapshot carries them
function snapshotVehicles(r) {
  r.u16(); r.u16();
  const phase = r.u8(); r.i8(); r.u16();
  assert.equal(phase, 0);
  readEnv(r, {});
  const flags = r.u8();
  for (let i = 0; i < flags * 2; i++) r.u8();
  const players = r.u8();
  for (let i = 0; i < players * 17; i++) r.u8();
  const out = [];
  for (let i = r.u8(); i > 0; i--) {
    const id = r.u8(), b = r.u8(), x = r.pos(), y = r.pos(), z = r.pos(), yaw = (r.u16() / 65535) * Math.PI * 2 - Math.PI;
    r.i8(); r.i8(); r.u16(); r.i16(); r.u8();
    const type = (b & 3) | (((r.u8() >> 4) & 1) << 2);
    r.i8();
    const vx = r.i16() / 64; r.i16();
    out.push({ id, type, alive: (b >> 3) & 1, x, y, z, yaw, vx, vz: r.i16() / 64 });
  }
  return out;
}

test('walking into parked tanks and jeeps is predicted exactly (100 ms latency, inputs in bursts)', () => {
  let touched = 0, worst = 0, checked = 0;
  for (const level of ['east-glen', 18]) {
    const game = new Game({ level, bots: 0, log: () => {}, weather: 'clear' }), map = createMap(level), ws = new FakeWS();
    game.handleConnection(ws, 'test');
    const recv = (bytes) => ws.emit('message', Buffer.from(bytes), true);
    recv(new Writer().u8(C.HELLO).u16(PROTOCOL_VERSION).str('').str('walker').bytes());
    recv(new Writer().u8(C.MAP).str(game.mapFile.hash).bytes());
    recv(new Writer().u8(C.SPAWN).u8(255).bytes());
    const player = [...game.players.values()][0];
    for (let i = 0; i < 400 && !player.alive; i++) game.update();
    for (let i = 0; i < 120; i++) game.update();
    let seq = 0;
    for (const v of game.vehicles.filter((q) => VDEF[q.type].ground && !VDEF[q.type].cable)) {
      for (let k = 0; k < 10; k++) {
        const a = k * 0.6283 + 0.2, off = (k % 5 - 2) * 0.8;   // at it square and askew, then along it
        Object.assign(player.s, { x: v.x + Math.cos(a) * 4.4 - Math.sin(a) * off, z: v.z + Math.sin(a) * 4.4 + Math.cos(a) * off, vx: 0, vy: 0, vz: 0 });
        player.s.y = game.map.heightAt(player.s.x, player.s.z); player.inputs.length = 0; player.health = 100;
        const pred = createPlayerState(); copyPlayerState(pred, player.s);
        let latest = game.vehicles.filter((q) => !q.hidden).map((q) => ({ id: q.id, ...wirePose(q) }));
        const push = (s) => { for (const q of latest) if (parkedPush(s, q)) touched++; };
        const pending = [], up = [], down = [];
        ws.out.length = 0;
        for (let t = 0; t < 130; t++) {
          const inp = quantizeInput({ seq: ++seq, buttons: k % 3 === 0 ? BTN.SPRINT : 0, yaw: Math.atan2(Math.cos(a), Math.sin(a)) + (t > 70 ? 0.9 : 0), pitch: 0, mx: 0, mz: 1, weapon: 0, renderTick: game.tick - 6 });
          stepPlayer(pred, inp, map, DT); push(pred);
          pending.push(inp);
          const w = new Writer(); w.u8(C.INPUT).u8(1); writeInput(w, inp);
          up.push([t + 6 + (t % 2), w.bytes()]);   // two in one tick, none in the next
          while (up.length && up[0][0] <= t) recv(up.shift()[1]);
          game.update();
          for (const m of ws.out.splice(0)) down.push([t + 6, m]);
          while (down.length && down[0][0] <= t) {
            const u = down.shift()[1];
            if (u[0] !== S.SNAPSHOT) continue;   // (no acks: every snapshot comes in full)
            const r = new Reader(u); r.u8(); r.u32();
            const ack = r.u32(); r.u8();
            const s = createPlayerState(); readSelf(r, s);
            if (!s.alive || ack <= seq - 130) continue;
            latest = snapshotVehicles(r);
            if (t % 30 === 0) for (const q of latest) {
              const { vx, vz, x, y, z, yaw } = wirePose(game.vehicles[q.id]);
              if (VDEF[q.type].ground) assert.deepEqual({ x: q.x, y: q.y, z: q.z, yaw: q.yaw, vx: q.vx, vz: q.vz }, { x, y, z, yaw, vx, vz }, 'wirePose is what the wire has');
            }
            while (pending.length && pending[0].seq <= ack) pending.shift();
            for (const i of pending) { stepPlayer(s, i, map, DT); push(s); }
            worst = Math.max(worst, Math.hypot(s.x - pred.x, s.z - pred.z));
            checked++;
            copyPlayerState(pred, s);
          }
        }
      }
    }
  }
  assert.ok(touched > 2000 && checked > 1000, `it did walk into them (${touched} pushes, ${checked} snapshots)`);
  assert.ok(worst < 0.001, `corrected by ${worst} m`);
});

test('a parked hull pushes to its outside, once', () => {
  for (const type of [VT.TANK, VT.JEEP]) {
    const D = VDEF[type], R = D.radius + PLAYER.radius, pose = { type, alive: 1, x: 120, y: 5, z: -80, yaw: 0, vx: 0, vz: 0 };
    for (let lx = -2.4; lx <= 2.4; lx += 0.13) for (let lz = -4.6; lz <= 4.6; lz += 0.13) {
      const at = (s) => D.circles.map((c) => Math.hypot(s.x - pose.x, s.z - (pose.z - c)));
      const s = Object.assign(createPlayerState(), { x: pose.x + lx, y: 5, z: pose.z - lz });
      const was = Math.min(...at(s)) < R - 1e-9, pushed = parkedPush(s, pose);
      assert.equal(pushed, was, `${lx}, ${lz}: pushed only from inside`);
      assert.ok(Math.min(...at(s)) >= R - 1e-6, `${lx}, ${lz}: out of every circle`);
      assert.ok(!parkedPush(s, pose), `${lx}, ${lz}: and a second push does nothing`);
    }
  }
});

test('a moving jeep still runs enemies down and shoves friends aside', () => {
  for (const enemy of [true, false]) {
    const game = new Game({ level: 'east-glen', bots: 0, log: () => {}, weather: 'clear' });
    const v = game.vehicles.find((q) => q.type === VT.JEEP);
    const p = game.addPlayer('walker', 't1'), d = game.addPlayer('driver', 't2');
    game.spawn(p, 255); game.spawn(d, 255);
    d.team = v.team; p.team = enemy ? 1 - v.team : v.team;
    v.occ[0] = d.id; d.s.veh = v.id; d.s.seat = 0; v.stepTick = game.tick;
    v.vx = -Math.sin(v.yaw) * 8; v.vz = -Math.cos(v.yaw) * 8;
    p.s.x = v.x - Math.sin(v.yaw) * 1.5; p.s.z = v.z - Math.cos(v.yaw) * 1.5; p.s.y = v.y;
    game.findParked();
    game.updateVehicles();
    if (enemy) assert.ok(!p.alive, 'run down');
    else {
      assert.ok(p.alive, 'not a friend');
      assert.ok(Math.hypot(p.s.x - (v.x - Math.sin(v.yaw)), p.s.z - (v.z - Math.cos(v.yaw))) >= VDEF[v.type].radius + PLAYER.radius - 0.05, 'shoved out');
    }
  }
});
