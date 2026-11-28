// The soldier classes' work (server/game.js updateAbilities, throwKit, kitPickup; server/bots.js pickJob / thinkJob):
// a medic's first aid kit heals the first hurt teammate who comes by it, an engineer repairs a friendly vehicle only
// while standing at it with the tools out, and bots do both, and revive.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Game } from '../server/game.js';
import { C, Writer, writeInput, mapReady } from '../shared/protocol.js';
import { BTN, CLASS, KIT, ABILITY, PROJ, PLAYER, TICK_RATE, PROTOCOL_VERSION } from '../shared/constants.js';
import { VT, VDEF, distToVehicle } from '../shared/vehicles.js';
import { mulberry32 } from '../fieldkit/core/math.js';

const seconds = (game, s, each = () => {}) => { for (let i = 0; i < Math.round(s * TICK_RATE); i++) { each(); game.update(); } };
const stand = (game, p, x, z, yaw = 0) => { Object.assign(p.s, { x, z, y: game.map.heightAt(x, z) + 0.05, vx: 0, vz: 0, vy: 0, yaw, onGround: 1 }); };
// open level ground near the middle, well away from both HQs
function openGround(game) {
  for (let r = 0; r < 120; r += 4) for (let a = 0; a < 6.28; a += 0.5) {
    const x = Math.cos(a) * r, z = Math.sin(a) * r, h = game.map.heightAt(x, z);
    let flat = h > 2;
    for (const [dx, dz] of [[8, 0], [-8, 0], [0, 8], [0, -8]]) flat = flat && Math.abs(game.map.heightAt(x + dx, z + dz) - h) < 0.4;
    if (flat && game.map.raycast(x, h + 3, z, 0, -1, 0, 3.2).kind !== 2) return [x, z];
  }
  throw new Error('no open ground');
}
function withRandom(seed, fn) { const random = Math.random; Math.random = mulberry32(seed); try { fn(); } finally { Math.random = random; } }
// a game of bots taken over by the test: their brains off, alive, on team 0 (enemies kept away)
function squad(n, seed = 1) {
  const game = new Game({ seed: 1337, bots: n, log: () => {}, weather: 'clear' });
  seconds(game, 1);
  const ps = [...game.players.values()];
  for (const p of ps) { p.team = 0; if (!p.alive) game.spawn(p, 255); }
  return { game, ps };
}
let seq = 1;
const press = (p, buttons, yaw = 0, pitch = 0, mz = 0) => p.inputs.push({ seq: seq++, buttons, yaw, pitch, mx: 0, mz, weapon: 0, renderTick: 0 });

test('a medic\'s kit: thrown with GADGET, it heals the first hurt teammate who reaches it; cooldown and a cap', () => withRandom(2, () => {
  const { game, ps: [medic, hurt] } = squad(2);
  for (const p of [medic, hurt]) p.bot = null;
  medic.cls = CLASS.MEDIC;
  const [x, z] = openGround(game);
  hurt.health = 30;
  seconds(game, 0.05, () => { stand(game, medic, x, z); stand(game, hurt, x + 30, z); });
  press(medic, BTN.GADGET, 0, -0.6);
  seconds(game, 0.1, () => { stand(game, medic, x, z); stand(game, hurt, x + 30, z); press(medic, 0, 0, -0.6); });
  const kits = () => game.projectiles.filter((pr) => pr.type === PROJ.KIT);
  assert.equal(kits().length, 1, 'one kit out');
  seconds(game, 2, () => { stand(game, hurt, x + 30, z); hurt.lastDamageTick = game.tick; press(medic, BTN.GADGET, 0, -0.6); press(medic, 0, 0, -0.6); });
  assert.equal(kits().length, 1, 'no second kit before the cooldown');
  assert.ok(kits()[0].rest, 'it lies where it landed');
  const k = kits()[0];
  hurt.health = 30;
  seconds(game, 0.2, () => { stand(game, hurt, k.x, k.z); hurt.lastDamageTick = game.tick; });
  assert.ok(hurt.health >= 30 + KIT.heal && hurt.health < 30 + KIT.heal + 2, `healed by the kit (${hurt.health}; the medic's own aura adds a little)`);
  assert.equal(kits().length, 0, 'and it is gone');
  // the cap: no more than KIT.max out at once, however long it waits
  hurt.health = PLAYER.maxHealth;
  for (let i = 0; i < KIT.max + 1; i++) {
    seconds(game, KIT.cooldown + 0.2, () => { stand(game, medic, x, z); stand(game, hurt, x + 30, z); press(medic, 0, 0, -0.6); });
    press(medic, BTN.GADGET, 0, -0.6);
  }
  seconds(game, 0.2, () => { stand(game, medic, x, z); press(medic, 0, 0, -0.6); });
  assert.equal(kits().length, KIT.max, `at most ${KIT.max} out`);
  // a rifleman has no kit
  medic.cls = CLASS.RIFLEMAN; medic.kitReady = 0;
  for (const pr of kits()) pr.life = 0;
  seconds(game, 0.1);
  press(medic, BTN.GADGET); seconds(game, 0.1, () => press(medic, 0));
  assert.equal(kits().length, 0, 'GADGET does nothing for a rifleman');
}));

test('an engineer repairs a friendly vehicle only standing at it, tools out, not firing or aiming', () => withRandom(3, () => {
  const { game, ps: [eng] } = squad(1);
  eng.bot = null; eng.cls = CLASS.ENGINEER;
  const v = game.vehicles.find((q) => q.type === VT.TANK && q.alive);
  const D = VDEF[v.type];
  v.team = 0; v.hp = D.hp * 0.5; v.lastDamageTick = game.tick;
  // beside the hull, just outside it
  const side = (o) => { const c = Math.cos(v.yaw), s = Math.sin(v.yaw), lx = D.half[0] + o; return [v.x + lx * c, v.z - lx * s]; };
  const [ax, az] = side(0.6);
  assert.ok(distToVehicle(v, ax, game.map.heightAt(ax, az) + 1, az) < ABILITY.repairReach);
  const hp0 = v.hp;
  seconds(game, 2, () => { stand(game, eng, ax, az); press(eng, 0); v.lastDamageTick = game.tick; });
  assert.ok(v.hp > hp0 + D.hp * ABILITY.repair * 1.5, `repaired while still (${(v.hp / D.hp).toFixed(2)})`);
  assert.equal(eng.repairing, v.id, 'at work on it (the stance bit)');
  const hp1 = v.hp;
  seconds(game, 1, () => { stand(game, eng, ax, az); press(eng, BTN.FIRE); v.lastDamageTick = game.tick; });
  assert.ok(v.hp - hp1 < D.hp * 0.01, 'firing: no repair');
  assert.equal(eng.repairing, -1);
  const [fx, fz] = side(4);
  const hp2 = v.hp;
  seconds(game, 1, () => { stand(game, eng, fx, fz); press(eng, 0); v.lastDamageTick = game.tick; });
  assert.ok(v.hp - hp2 < D.hp * 0.01, 'four metres off: no repair');
  v.team = 1; const hp3 = v.hp;
  seconds(game, 1, () => { stand(game, eng, ax, az); press(eng, 0); v.lastDamageTick = game.tick; });
  assert.ok(v.hp - hp3 < D.hp * 0.01, 'the enemy\'s: no repair');
}));

test('bots: a medic runs to a teammate who just fell and revives them; an engineer walks to a damaged vehicle and mends it', () => withRandom(4, () => {
  const { game, ps } = squad(2);
  const [medic, fallen] = ps;
  medic.cls = CLASS.MEDIC; fallen.bot = null;
  const [x, z] = openGround(game);
  seconds(game, 0.05, () => { stand(game, medic, x, z); stand(game, fallen, x + 14, z); });
  game.kill(fallen, null, 3, false);
  assert.ok(!fallen.alive);
  let revived = false;
  seconds(game, ABILITY.reviveWindow, () => { if (fallen.alive) revived = true; });
  assert.ok(revived, 'revived by the bot medic');

  const g2 = squad(1);
  const eng = g2.ps[0]; eng.cls = CLASS.ENGINEER;
  const v = g2.game.vehicles.find((q) => q.type === VT.JEEP && q.alive && q.occ.every((o) => o < 0));
  const D = VDEF[v.type];
  v.team = 0; v.hp = D.hp * 0.4;
  seconds(g2.game, 0.05, () => stand(g2.game, eng, v.x + 18, v.z));
  let worked = 0;
  seconds(g2.game, 25, () => { v.lastDamageTick = g2.game.tick; if (!eng.bot.job) eng.bot.wantVeh = null; if (eng.repairing === v.id) worked++; });   // (the repair, not a drive: no vehicle wanted meanwhile)
  assert.ok(worked > TICK_RATE, 'the bot engineer worked on it');
  assert.ok(v.hp > D.hp * 0.7, `repaired (${(v.hp / D.hp).toFixed(2)})`);
}));

class WS extends EventEmitter { constructor() { super(); this.open = true; this.bufferedAmount = 0; } send() {} close() {} terminate() {} recv(b) { this.emit('message', Buffer.from(b), true); } }
test('GADGET comes through the input packet: a medic client\'s Q throws a kit', () => withRandom(5, () => {
  const game = new Game({ seed: 1337, bots: 0, log: () => {}, weather: 'clear' });
  const ws = new WS();
  game.handleConnection(ws, 'a');
  ws.recv(new Writer().u8(C.HELLO).u16(PROTOCOL_VERSION).str('').str('medic').u8(0).bytes());
  ws.recv(mapReady(game.mapFile.hash));
  ws.recv(new Writer().u8(C.SPAWN).u8(255).u8(CLASS.MEDIC).bytes());
  seconds(game, 1);
  const p = [...game.players.values()][0];
  assert.ok(p.alive && p.cls === CLASS.MEDIC);
  let n = 1;
  const send = (buttons) => { const w = new Writer().u8(C.INPUT).u8(1); writeInput(w, { seq: n++, buttons, yaw: 0, pitch: 0, mx: 0, mz: 0, weapon: 0, renderTick: game.tick }); ws.recv(w.bytes()); game.update(); };
  send(0); send(BTN.GADGET); send(0);
  assert.equal(game.projectiles.filter((pr) => pr.type === PROJ.KIT).length, 1, 'a kit is out');
}));
