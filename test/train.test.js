// The armoured train's railway (shared/map.js RAIL): a seeded countryside or desert map that draws one gets a line
// along the front, edge to edge, held to its grade, its track in breakable pieces (explosives only), kept off the HQs
// and the flag squares, carried on past the edge; the classic map, the archipelago and the alps get none.
import test from 'node:test';
import assert from 'node:assert/strict';
import { RAIL } from '../shared/map.js';
import { createMap } from '../shared/mapgen.js';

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
  assert.deepEqual(C.map((v) => v.type), [VT.TRAIN_CAR, VT.TRAIN_CAR, VT.TRAIN_LOCO], 'the locomotive at an end, never between the wagons');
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
  for (const p of [a, b]) { p.bot = null; if (!p.alive) game.spawn(p, 255); game.leaveVehicle(p, false); }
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
  p.bot = null; p.lastInput = { ...p.lastInput, buttons: 0, mx: 0, mz: 0 }; p.cls = CLASS.ENGINEER; if (!p.alive) game.spawn(p, 255); game.leaveVehicle(p, false);   // (as a bot it may have got into the HQ's tank already)
  game.leaveVehicle(p, false);   // (the bot it was may have taken a jeep from its depot in that first second: on foot, or nothing's mended)
  const C = cars(game), rw = game.map.railways[0], cum = railCum(rw), P = RAIL.piece / RAIL.step, [lo, hi] = trainLimits(game.map, rw);
  const k = rw.pieces.findIndex((_, k) => (cum[k * P] - C[1].rs) * C[1].rd > 60 && cum[k * P] > lo + 30 && cum[k * P] < hi - 30), id = rw.pieces[k];
  const at = railPieceAt(game.map, id), W = WEAPONS[1];
  // the train's own shells don't cut it (Game.trainShot): its 30 mm fired down at the track, many times over
  const pr = { veh: C[0].id };
  assert.ok(game.trainShot(pr), 'a wagon\'s shell is the train\'s own');
  for (let i = 0; i < 40; i++) game.explode(at[0], at[1] + 0.2, at[2], BOOM.ROCKET, W.radius, W.dmg, W.blockDmg, W.blockRadius, -1, KW.LAUNCHER, null, W.vehDmg, -1, game.trainShot(pr));
  assert.equal(game.map.alive[id], 1, 'the train\'s own guns leave its track whole');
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
import { seatAim, seatMuzzle, seatWorld, toWorld, WAGON_MG } from '../shared/vehicles.js';
import { wrapAngle } from '../fieldkit/core/math.js';
test('the wagons face away from the locomotive; its holders fire the 30 mm and the machine gun, never into their own train', () => {
  const game = new Game({ seed: 44, bots: 1, log: () => {}, weather: 'clear' });
  seconds(game, 1);
  const C = cars(game), [W0, W2, L] = C;
  assert.ok(Math.abs(wrapAngle(W0.yaw - L.yaw)) > 3 && Math.abs(wrapAngle(W2.yaw - L.yaw)) > 3, 'both wagons turned round');
  const [p] = [...game.players.values()];
  p.bot = null; p.team = 0; if (!p.alive) game.spawn(p, 255); game.leaveVehicle(p, false);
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
  // the inner wagon's: laid straight ahead over the outer wagon, it holds its fire (the outer one's doesn't)
  assert.equal(fire(W2.yaw, 0.05, 60), 0, 'not over the outer wagon');
  W2.occ[0] = -1; W0.occ[0] = p.id; Object.assign(p.s, { veh: W0.id, seat: 0 });
  assert.ok(fire(W0.yaw, 0.05, 60) > 0, 'the outer wagon\'s fires ahead');
  W0.occ[0] = -1; W2.occ[0] = p.id; Object.assign(p.s, { veh: W2.id, seat: 0 });
  // the machine gun (seat 1): aimed straight back over the locomotive, it's held off it
  W2.occ[0] = -1; W2.occ[1] = p.id; Object.assign(p.s, { veh: W2.id, seat: 1 });
  const d = seatAim(W2, 1, W2.yaw + Math.PI, 0, [0, 0, 0]), back = wrapAngle(Math.atan2(-d[0], -d[2]) - (W2.yaw + Math.PI));
  assert.ok(Math.abs(back) >= WAGON_MG.clear - 1e-6, 'not back over the locomotive');
  assert.ok(fire(W2.yaw + Math.PI / 2, 0) > 0, 'the machine gun fires');
});

test('the 30 mm turns on its own ring: its shells leave its barrel and its gunner stands behind it, whichever way it points', () => {
  const v = { type: VT.TRAIN_CAR, x: 40, y: 6, z: -25, yaw: 0.4, pitch: 0, turret: 0, gun: 0 }, T = VDEF[v.type].turret;
  const ring = toWorld(v.x, v.y, v.z, v.yaw, 0, T.pivot[1], T.ring);
  for (const a of [0, 0.7, Math.PI / 2, -T.arc, T.arc]) {
    v.turret = v.yaw + a;
    const m = seatMuzzle(v, 0, v.turret, 0), g = seatWorld(v, 0), d = [-Math.sin(v.turret), 0, -Math.cos(v.turret)];
    for (let i = 0; i < 3; i++) assert.ok(Math.abs(m[i] - ring[i] - d[i] * T.barrel) < 1e-9, `the muzzle at ${a}`);
    for (const i of [0, 2]) assert.ok(Math.abs(g[i] - ring[i] + d[i] * 1.2) < 1e-9, `the gunner at ${a}`);
  }
});

test('no seat in a train the other side holds; its riding seats while nobody does', () => {
  const game = new Game({ seed: 44, bots: 1, log: () => {}, weather: 'clear' });
  seconds(game, 1);
  const [W0] = cars(game), [p] = [...game.players.values()];
  p.team = 0;
  game.holds[0].owner = 1;
  for (let seat = 0; seat < 4; seat++) assert.equal(game.takeable(p, W0, seat), false, `seat ${seat} refused`);
  game.holds[0].owner = -1;
  assert.equal(game.takeable(p, W0, 0), false, 'its gun its holders\' alone');
  assert.equal(game.takeable(p, W0, 2), true, 'a riding seat while nobody holds it');
});

// Never rails in the air: under every point of the line in the combat area, the ground as graded or its deck (the
// roads' rule had refused fill near water and on low ground, and left 140 m of seed 19's and 85's track up to 4 m
// over the ground with nothing under it); and every piece can be mended from where a soldier stands (on the ground
// or the deck - set to the rails once the edge hills are off: by the combat line it had stood 1.5 m over them)
import { railMendGoal } from '../shared/train.js';
const standY = (map, x, y, z) => {   // the ground, or the top of a solid box under y + 1.5 (a deck)
  let g = map.heightAt(x, z);
  for (const b of map.queryBoxes(x - 0.05, y - 6, z - 0.05, x + 0.05, y + 1.5, z + 0.05, [])) if (!b.ghost && map.alive[b.id] && b.max[1] > g && b.max[1] <= y + 1.5) g = b.max[1];
  return g;
};
test('the track never stands in the air, and every piece of it can be mended from where a soldier stands', () => {
  for (const seed of [19, 85, 79, 60]) {
    const map = createMap(seed), rw = map.railways[0];
    rw.pts.forEach(([x, y, z], i) => {
      if (Math.abs(z) > map.playBound) return;
      // (deck 1 is the deck or the bank it reaches onto: on the bank the ground, on the deck its slab)
      const g = Math.max(...[-RAIL.half, 0, RAIL.half].map((o) => map.heightAt(x + o, z))), under = rw.deck[i] ? standY(map, x, y, z) : g;
      assert.ok(y - under <= RAIL.under * 1.6 + 0.05, `${seed}: something under the rails at z ${z} (${(y - under).toFixed(1)} m)`);
      if (rw.deck[i] && under > map.heightAt(x, z) + 0.3) assert.ok(y - under >= 0 && y - under < 0.5, `${seed}: the deck just under the rails at z ${z} (${(y - under).toFixed(2)} m)`);
    });
    for (const id of rw.pieces) {
      const at = railPieceAt(map, id);
      if (Math.abs(at[2]) > map.playBound) continue;
      map.alive[id] = 0;
      let ok = false;
      for (let a = 0; a < 16 && !ok; a++) { const x = at[0] + Math.cos(a * Math.PI / 8) * 1.5, z = at[2] + Math.sin(a * Math.PI / 8) * 1.5; ok = railCut(map, x, standY(map, x, at[1], z), z) === id; }
      map.alive[id] = 1;
      assert.ok(ok, `${seed}: piece ${rw.pieces.indexOf(id)} can be mended`);
    }
  }
});

// A bot engineer at a cut in the deck climbs onto it from its end and mends it (they had stood on the ground under
// the cut for good)
test('a bot engineer goes up onto the deck to mend a cut in it', () => {
  const game = new Game({ seed: 55, bots: 1, log: () => {}, weather: 'clear' });
  seconds(game, 1);
  const [p] = [...game.players.values()], rw = game.map.railways[0], P = RAIL.piece / RAIL.step;
  p.cls = CLASS.ENGINEER; if (!p.alive) game.spawn(p, 255); game.leaveVehicle(p, false);   // (as a bot it may have got into the HQ's tank already)
  // a piece of the deck over dry ground, the train away from it
  const C = cars(game);
  const k = rw.pieces.findIndex((id, k) => { const m = k * P + (P >> 1), [x, y, z] = rw.pts[m]; return rw.deck[m] && rw.deck[m - 1] && rw.deck[m + 1] && Math.abs(z) < game.map.playBound - 20 && game.map.heightAt(x, z) > 0.6 && y - game.map.heightAt(x, z) > 3 && C.every((v) => Math.hypot(v.x - x, v.z - z) > 40); });
  assert.ok(k >= 0, 'a deck piece over dry ground');
  const id = rw.pieces[k], at = railPieceAt(game.map, id), W = WEAPONS[1];
  game.explode(at[0], at[1] + 0.2, at[2], BOOM.ROCKET, W.radius, W.dmg, W.blockDmg, W.blockRadius, -1, KW.LAUNCHER, null, W.vehDmg, -1);
  assert.equal(game.map.alive[id], 0, 'cut');
  // stood on the ground under it (out of any vehicle it got into in that first second: it had driven off in it)
  if (p.s.veh >= 0) game.leaveVehicle(p, true);
  const q = p.s, side = [3, -3, 2, -2, 4, -4].find((o) => { const x = at[0] + o, g = game.map.heightAt(x, at[2]); return g > 0.6 && railCut(game.map, x, g, at[2]) !== id; });   // (on dry ground, out of reach: wading under it, a bot had drowned)
  assert.ok(side !== undefined, 'dry ground beside it');
  q.x = at[0] + side; q.z = at[2]; q.y = game.map.heightAt(q.x, q.z); q.vx = q.vy = q.vz = 0;
  assert.notEqual(railCut(game.map, q.x, q.y, q.z), id, 'out of reach under the deck');
  const goal = railMendGoal(game.map, id, q.x, q.y, q.z);
  assert.ok(Math.hypot(goal[0] - at[0], goal[2] - at[2]) > 6, 'sent to the deck\'s end first');
  p.bot.wantVeh = null;   // (not on its way to a vehicle: that comes before class work)
  let t = 0;
  for (; t < 90 * TICK_RATE && !game.map.alive[id]; t++) { if (p.bot.wantVeh && !p.bot.job) p.bot.wantVeh = null; game.update(); }
  assert.equal(game.map.alive[id], 1, `mended by the bot (it ended at ${q.x.toFixed(0)}, ${q.y.toFixed(1)}, ${q.z.toFixed(0)})`);
});

// Not from a car's deck over the track: a piece cut under a wagon (the train stopped at another cut) was within reach
// of an engineer up on its deck, 1.15 m over the rails, who mended it from behind its armour
test('a cut is mended from the track, never from aboard the train over it', () => {
  const game = new Game({ seed: 44, bots: 1, log: () => {}, weather: 'clear' });
  seconds(game, 1);
  const [p] = [...game.players.values()];
  p.bot = null; p.lastInput = { ...p.lastInput, buttons: 0 }; p.cls = CLASS.ENGINEER; if (!p.alive) game.spawn(p, 255); game.leaveVehicle(p, false);   // (as a bot it may have got into the HQ's tank already)
  const q = p.s, C = cars(game), rw = game.map.railways[0], cum = railCum(rw), P = RAIL.piece / RAIL.step, [lo, hi] = trainLimits(game.map, rw);
  const away = (x, z) => { q.x = x + 40; q.z = z; q.y = game.map.heightAt(q.x, q.z) + 0.05; q.vx = q.vy = q.vz = 0; };
  for (let i = 0; i < 7 * TICK_RATE; i++) { away(C[1].x, C[1].z); game.update(); }   // (setting out)
  const dir = C[1].rd, k = rw.pieces.findIndex((_, k) => (cum[k * P] - C[1].rs) * dir > 50 && cum[k * P] > lo + 30 && cum[k * P] < hi - 30), id = rw.pieces[k];
  const at = railPieceAt(game.map, id), W = WEAPONS[1];
  game.explode(at[0], at[1] + 0.2, at[2], BOOM.ROCKET, W.radius, W.dmg, W.blockDmg, W.blockRadius, -1, KW.LAUNCHER, null, W.vehDmg, -1);
  assert.equal(game.map.alive[id], 0, 'cut');
  for (const o of rw.pieces) if (o !== id && !game.map.alive[o]) game.restoreBox(o);   // (just the one: the blast can take its neighbour too)
  // the train runs up to it and stops (out of the way meanwhile)
  const cutAt = dir > 0 ? cum[k * P] : cum[(k + 1) * P], gap = () => (cutAt - (C[1].rs + dir * (TRAIN.gap + TRAIN.ends))) * dir;
  for (let i = 0; i < 40 * TICK_RATE && !(Math.abs(C[1].rv) < 0.01 && gap() < 4); i++) { away(at[0], at[2]); game.update(); }
  assert.ok(Math.abs(C[1].rv) < 0.01 && gap() < 4, `stopped short of the cut (${gap().toFixed(1)} m)`);
  // a piece under the leading wagon cut too, and an engineer up on its deck over it: within reach (the deck 1.15 m over
  // the rails), but aboard - never mended from there
  const lead = [C[0], C[2]].sort((a, b) => Math.hypot(a.x - at[0], a.z - at[2]) - Math.hypot(b.x - at[0], b.z - at[2]))[0];
  const under = rw.pieces.find((o) => { const c = railPieceAt(game.map, o); return Math.hypot(c[0] - lead.x, c[2] - lead.z) < 3; });
  assert.ok(under !== undefined && under !== id, 'a piece under the wagon');
  game.map.alive[under] = 0; game.destroyed.push(under);
  const u = railPieceAt(game.map, under);
  const onDeck = () => { q.x = u[0]; q.z = u[2]; q.y = lead.y + TRAIN.car[11].deck + 0.01; q.vx = q.vy = q.vz = 0; };
  onDeck();
  assert.ok(game.aboard(p, 0), 'aboard');
  assert.equal(railCut(game.map, q.x, q.y, q.z), under, 'within reach of the cut under it');
  for (let i = 0; i < (TRAIN.fix.secs + 2) * TICK_RATE; i++) { onDeck(); game.update(); }
  assert.equal(game.map.alive[under], 0, 'not mended from the deck');
  // down beside the track, it is (and the one ahead, at it)
  const beside = (c) => { const sx = -Math.cos(lead.yaw) * 2.1, sz = Math.sin(lead.yaw) * 2.1; q.x = c[0] + sx; q.z = c[2] + sz; q.y = game.map.heightAt(q.x, q.z); q.vx = q.vy = q.vz = 0; };
  for (let i = 0; i < (TRAIN.fix.secs + 3) * TICK_RATE && !game.map.alive[under]; i++) { beside(u); game.update(); }
  assert.equal(game.map.alive[under], 1, 'mended from beside the track');
});
