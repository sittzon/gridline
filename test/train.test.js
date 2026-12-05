// The armoured train's railway (shared/map.js RAIL): a seeded countryside or desert map that draws one gets a line
// along the front, edge to edge, held to its grade, its track in breakable pieces (explosives only), kept off the HQs
// and the flag squares, carried on past the edge; the classic map, the archipelago and the alps get none.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMap, RAIL } from '../shared/map.js';

test('the railway: a graded line along the front, its track in breakable pieces', () => {
  for (const seed of [2024, 44, 43]) {
    const map = createMap(seed), [rw] = map.railways || [];
    assert.ok(rw, `${seed}: a railway`);
    const P = rw.pts, mid = (map.hqs[0].x + map.hqs[1].x) / 2;
    assert.ok(P[0][2] < -map.half && P[P.length - 1][2] > map.half, `${seed}: edge to edge`);
    for (let i = 1; i < P.length; i++) {
      const run = Math.hypot(P[i][0] - P[i - 1][0], P[i][2] - P[i - 1][2]);
      if (Math.abs(P[i][2]) < map.playBound) assert.ok(Math.abs(P[i][1] - P[i - 1][1]) <= run * (RAIL.grade + 0.012), `${seed}: within a point of its grade at ${i}`);   // (a lift clear of the ground eased in at 1%)
    }
    // never in the land: no ground over its bed across the track's width, anywhere in the combat area
    for (const [x, y, z] of P) {
      if (Math.abs(z) > map.playBound) continue;
      for (const o of [-RAIL.half, 0, RAIL.half]) assert.ok(map.heightAt(x + o, z) <= y + 0.05, `${seed}: the ground under its bed at z ${z.toFixed(0)}`);
    }
    // a gentle curve, never dead straight
    const xs = P.filter((p) => Math.abs(p[2]) < map.playBound).map((p) => p[0]);
    assert.ok(Math.max(...xs) - Math.min(...xs) >= RAIL.swing - 1e-6, `${seed}: curved`);
    for (const [x, , z] of P) {
      if (Math.abs(z) > map.playBound) continue;
      assert.ok(Math.abs(x - mid) < RAIL.off + RAIL.wander + 5, `${seed}: near the front's line`);
      for (const h of map.hqs) assert.ok(Math.hypot(x - h.x, z - h.z) >= RAIL.hq - 1e-6, `${seed}: off the HQs`);
    }
    assert.ok(rw.pieces.length >= Math.floor((P.length - 1) / (RAIL.piece / RAIL.step)), 'its track in pieces');
    for (const id of rw.pieces) { const b = map.boxes[id]; assert.ok(b.rocketOnly && b.destructible && b.ghost, 'explosives only'); }
    assert.ok(map.skirt.rails?.length === 2, `${seed}: carried on past the edge both ways`);
  }
  for (const seed of [1337, 42, 18, 20, 7]) assert.equal(createMap(seed).railways, undefined, `${seed}: none`);
});

import { Game } from '../server/game.js';
import { TICK_RATE } from '../shared/constants.js';
import { VT, VDEF, stepVehicle, copyVehicle } from '../shared/vehicles.js';
import { TRAIN, trainLimits, railCum, trainSolid } from '../shared/train.js';

const seconds = (game, s) => { for (let i = 0; i < Math.round(s * TICK_RATE); i++) game.update(); };
const cars = (game) => game.vehicles.filter((v) => VDEF[v.type].rail);

test('the armoured train runs the line end to end and back, its cars together', () => {
  const game = new Game({ seed: 44, bots: 0, log: () => {}, weather: 'clear' });
  const C = cars(game), rw = game.map.railways[0], [lo, hi] = trainLimits(game.map, rw);
  assert.deepEqual(C.map((v) => v.type), [VT.TRAIN_CAR, VT.TRAIN_LOCO, VT.TRAIN_CAR], 'a locomotive between two wagons');
  let min = Infinity, max = -Infinity, turns = 0, last = C[0].rd;
  for (let t = 0; t < 360; t += 0.5) {
    seconds(game, 0.5);
    const s = C[1].rs;
    min = Math.min(min, s); max = Math.max(max, s);
    if (C[1].rd !== last) { turns++; last = C[1].rd; }
    assert.ok(C.every((v) => v.rs === s), 'its cars share one state');
    assert.ok(Math.abs(Math.hypot(C[0].x - C[1].x, C[0].z - C[1].z) - TRAIN.gap) < 0.6, 'coupled');
    for (const v of C) assert.ok(Math.max(Math.abs(v.x), Math.abs(v.z)) < game.map.playBound, 'inside the combat area');
  }
  assert.ok(max > hi - 1 && min < lo + 1 && turns >= 2, `out to both buffers and back (${min.toFixed(0)}..${max.toFixed(0)} of ${lo.toFixed(0)}..${hi.toFixed(0)}, ${turns} turns)`);
});

test('a cut in the line stops the train short of it; mended, it runs on', () => {
  const game = new Game({ seed: 44, bots: 0, log: () => {}, weather: 'clear' });
  const C = cars(game), rw = game.map.railways[0], cum = railCum(rw), P = RAIL.piece / RAIL.step;
  seconds(game, 8);   // (setting out)
  const dir = C[1].rd, s = C[1].rs;
  const [lo, hi] = trainLimits(game.map, rw), k = rw.pieces.findIndex((_, k) => (cum[k * P] - s) * dir > 50 && cum[k * P] > lo + 30 && cum[k * P] < hi - 30);   // a piece some way ahead, short of its buffer
  game.map.alive[rw.pieces[k]] = 0;
  const cutAt = dir > 0 ? cum[k * P] : cum[(k + 1) * P];
  let nearest = Infinity;
  for (let i = 0; i < 60 * TICK_RATE; i++) {   // (it comes up to the cut, waits, and goes back the way it came)
    game.update();
    const gap = (cutAt - (C[1].rs + dir * (TRAIN.gap + TRAIN.ends))) * dir;
    assert.ok(gap > 0, 'never over the cut');
    nearest = Math.min(nearest, gap);
  }
  assert.ok(nearest < TRAIN.margin + 1, `stopped just short of it (${nearest.toFixed(2)} m)`);
  // mended, it runs on past where the cut was
  game.map.alive[rw.pieces[k]] = 1;
  let past = false;
  for (let t = 0; t < 240 && !past; t += 1) { seconds(game, 1); past = (C[1].rs - cutAt) * dir > 0; }
  assert.ok(past, 'on past it once mended');
});

test('a gunner predicts the train as the server moves it; soldiers ride a wagon\'s deck', () => {
  const game = new Game({ seed: 44, bots: 0, log: () => {}, weather: 'clear' });
  const [W] = cars(game);
  seconds(game, 10);
  const pred = copyVehicle({}, W);
  for (let i = 0; i < 120; i++) { game.update(); stepVehicle(pred, null, game.map, 1 / TICK_RATE, {}); }
  assert.ok(Math.hypot(pred.x - W.x, pred.y - W.y, pred.z - W.z) < 0.01, `within a centimetre (${Math.hypot(pred.x - W.x, pred.z - W.z).toFixed(4)})`);
  // a soldier dropped onto the deck stands on it and is carried along
  const s = { x: W.x, y: W.y + 1.4, z: W.z, vx: 0, vy: -1, vz: 0, onGround: 0, veh: -1 };
  for (let i = 0; i < 30; i++) { game.update(); trainSolid(s, W, 0.35, 1.8, 1 / TICK_RATE); }
  assert.ok(Math.abs(s.y - (W.y + TRAIN.car[VT.TRAIN_CAR].deck + Math.tan(W.pitch) * 0)) < 0.2 && Math.hypot(s.x - W.x, s.z - W.z) < 1.5, 'standing on its deck, carried along');
});

import { E } from '../shared/protocol.js';
import { TRAIN_SPAWN } from '../shared/constants.js';

test('the train is taken by the soldiers aboard it, its guns are its holders\', it counts as a flag, its holders deploy aboard', () => {
  const game = new Game({ seed: 44, bots: 2, log: () => {}, weather: 'clear' });
  seconds(game, 1);
  const [a, b] = [...game.players.values()];
  for (const p of [a, b]) { p.bot = null; if (!p.alive) game.spawn(p, 255); }
  a.team = 0; b.team = 1;
  const C = cars(game), W = C[0];
  assert.equal(game.takeable(a, W, 0), false, 'a neutral train\'s guns: nobody\'s');
  // a soldier of team 0 rides a wagon (a rider's seat): the train becomes team 0's
  const put = (p) => { p.s.x = W.x; p.s.z = W.z; p.s.y = W.y + 1.2; };
  put(a);
  assert.ok(game.tryEnter(a), 'boards it');
  assert.ok(game.aboard(a, 0));
  for (let i = 0; i < 25 * TICK_RATE && game.holds[0].owner !== 0; i++) game.update();
  assert.equal(game.holds[0].owner, 0, 'taken by the side aboard');
  assert.ok(C.every((v) => v.team === 0), 'its cars change hands');
  assert.equal(game.takeable(a, W, 0), true, 'its guns are its holders\'');
  assert.equal(game.takeable(b, W, 0), false, 'not the other side\'s');
  // an enemy aboard contests it
  put(b); b.s.veh = -1;
  game.tryEnter(b);
  game.update();
  assert.ok(game.holdContested(0), 'an enemy aboard: contested');
  // it counts as a flag in the bleed (held, with nothing else: the majority)
  game.leaveVehicle(b, true); b.s.x += 40;
  for (const f of game.flags) { f.owner = -1; f.cap = 0; }
  game.flags[0].owner = 0; game.flags[1].owner = 0;
  const t = game.tickets[1];
  seconds(game, 6);
  assert.equal(game.flags.length, 4);
  assert.ok(game.tickets[1] < t, 'two flags and the train of five: the majority, bleeding the other side');
  // its holders deploy aboard a wagon
  game.kill(a, null, 0, false);
  game.spawn(a, TRAIN_SPAWN);
  assert.ok(game.aboard(a, 0), 'deployed aboard');
});

import { BOOM, KW, CLASS, WEAPONS } from '../shared/constants.js';
import { railCut, railPieceAt } from '../shared/train.js';
test('a rocket cuts the line; an engineer standing at the cut mends it', () => {
  const game = new Game({ seed: 44, bots: 1, log: () => {}, weather: 'clear' });
  seconds(game, 1);
  const [p] = [...game.players.values()];
  p.bot = null; p.lastInput = { ...p.lastInput, buttons: 0 }; p.cls = CLASS.ENGINEER; if (!p.alive) game.spawn(p, 255);
  const C = cars(game), rw = game.map.railways[0], cum = railCum(rw), P = RAIL.piece / RAIL.step, [lo, hi] = trainLimits(game.map, rw);
  const k = rw.pieces.findIndex((_, k) => (cum[k * P] - C[1].rs) * C[1].rd > 60 && cum[k * P] > lo + 30 && cum[k * P] < hi - 30), id = rw.pieces[k];
  const at = railPieceAt(game.map, id), W = WEAPONS[1];
  game.explode(at[0], at[1] + 0.2, at[2], BOOM.ROCKET, W.radius, W.dmg, W.blockDmg, W.blockRadius, -1, KW.LAUNCHER, null, W.vehDmg, -1);
  assert.equal(game.map.alive[id], 0, 'a rocket on the track cuts it');
  assert.ok(game.destroyed.includes(id));
  // the engineer stands still beside the cut, and the work goes on until it's whole
  const q = p.s; q.x = at[0] + 1; q.z = at[2]; q.y = game.map.heightAt(q.x, q.z); q.vx = q.vy = q.vz = 0;
  assert.equal(railCut(game.map, q.x, q.y, q.z), id, 'at the cut');
  const sent = [];
  const ev = game.evAll.bind(game);
  game.evAll = () => { const w = ev(); const u8 = w.u8.bind(w); w.u8 = (v) => { if (v === E.RESTORE) sent.push(v); return u8(v); }; return w; };
  for (let i = 0; i < (TRAIN.fix.secs + 3) * TICK_RATE && !game.map.alive[id]; i++) { q.x = at[0] + 1; q.z = at[2]; game.update(); }
  game.evAll = ev;
  assert.equal(game.map.alive[id], 1, 'mended');
  assert.ok(!game.destroyed.includes(id), 'out of what a joining client is told is gone');
  assert.equal(sent.length, 1, 'E.RESTORE sent');
  assert.equal(game.map.boxes[id].hp, game.map.boxes[id].maxHp);
});

import { BTN } from '../shared/constants.js';
import { seatAim, WAGON_MG } from '../shared/vehicles.js';
import { wrapAngle } from '../fieldkit/core/math.js';
test('the wagons face out, their guns at the train\'s ends; its holders fire the 30 mm and the machine gun, never into their own train', () => {
  const game = new Game({ seed: 44, bots: 1, log: () => {}, weather: 'clear' });
  seconds(game, 1);
  const C = cars(game), [W0, , W2] = C;
  assert.ok(Math.abs(wrapAngle(W0.yaw - W2.yaw)) > 3, 'the leading wagon turned round');
  const [p] = [...game.players.values()];
  p.bot = null; p.team = 0; if (!p.alive) game.spawn(p, 255);
  game.holds[0].owner = 0; for (const v of C) v.team = 0;
  let seq = 1;
  const fire = (yaw, pitch, n = 30) => {
    const shots = [];
    const ev = game.evAll.bind(game);
    game.evAll = () => { const w = ev(); const u8 = w.u8.bind(w); w.u8 = (v) => { if (v === E.VFIRE) shots.push(v); return u8(v); }; return w; };
    for (let i = 0; i < n; i++) { game.processInput(p, { seq: seq++, buttons: BTN.FIRE, mx: 0, mz: 0, yaw, pitch, renderTick: game.tick }); game.update(); }
    game.evAll = ev;
    return shots.length;
  };
  // the 30 mm (seat 0): laid toward where it's aimed, within its arc; it fires
  Object.assign(p.s, { veh: W2.id, seat: 0 }); W2.occ[0] = p.id;
  assert.ok(fire(W2.yaw + 0.5, 0.1) > 0, 'the 30 mm fires');
  assert.ok(Math.abs(wrapAngle(W2.turret - W2.yaw)) <= VDEF[VT.TRAIN_CAR].turret.arc + 1e-6, 'within its arc');
  // the machine gun (seat 1): aimed straight back over the locomotive, it's held off it
  W2.occ[0] = -1; W2.occ[1] = p.id; Object.assign(p.s, { veh: W2.id, seat: 1 });
  const d = seatAim(W2, 1, W2.yaw + Math.PI, 0, [0, 0, 0]), back = wrapAngle(Math.atan2(-d[0], -d[2]) - (W2.yaw + Math.PI));
  assert.ok(Math.abs(back) >= WAGON_MG.clear - 1e-6, 'not back over the locomotive');
  assert.ok(fire(W2.yaw + Math.PI / 2, 0) > 0, 'the machine gun fires');
});
