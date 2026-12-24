// Squad play (docs/aaa-plan.md Stage 2; server/game.js spot, markSquad, placeBeacon, squadLeader / squadOrder; server/
// bots.js): the squad's leader is its first human; an enemy in sight near the aim is spotted for the whole team and a
// teammate's kill on it pays the spotter; the leader's pings are orders that stand, that bots follow and that pay;
// the leader's spawn beacon is spawned on and wrecked by a blast; bots answer a call for a medic.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../server/game.js';
import { BotBrain } from '../server/bots.js';
import { CALLOUT, SPOT, ORDER, BEACON_SPAWN, SQUAD_SPAWN, PROJ, CLASS, TICK_RATE, BOOM, KW } from '../shared/constants.js';
import { VDEF, VT } from '../shared/vehicles.js';

const seconds = (game, s) => { for (let i = 0; i < Math.round(s * TICK_RATE); i++) game.update(); };
function openGround(game) {
  for (let r = 0; r < 120; r += 4) for (let a = 0; a < 6.28; a += 0.5) {
    const x = Math.cos(a) * r, z = Math.sin(a) * r, h = game.map.heightAt(x, z);
    let flat = h > 2;
    for (const [dx, dz] of [[12, 0], [-12, 0], [0, 12], [0, -12], [0, -24]]) flat = flat && Math.abs(game.map.heightAt(x + dx, z + dz) - h) < 0.5;
    if (flat && game.map.raycast(x, h + 3, z, 0, -1, 0, 3.2).kind !== 2 && game.map.visible(x, h + 1.6, z, x, h + 1.2, z - 20)) return [x, z];
  }
  throw new Error('no open ground');
}
// three soldiers taken over by the test: a and b in one squad on team 0, e on team 1; all alive on open ground
function trio() {
  const game = new Game({ seed: 1337, bots: 3, log: () => {}, weather: 'clear' });
  seconds(game, 1);
  const [a, b, e] = game.players.values();
  for (const p of [a, b, e]) { p.bot = null; p.order = undefined; p.callout = null; p.nextMarkTick = 0; p.beaconReady = 0; if (!p.alive) game.spawn(p, 255); game.leaveVehicle(p, true); }   // (as bots they may have given orders)
  a.team = 0; b.team = 0; e.team = 1; a.squad = b.squad = 0; e.squad = 0;
  const [x, z] = openGround(game);
  const put = (p, dx, dz, yaw = 0) => Object.assign(p.s, { x: x + dx, z: z + dz, y: game.map.heightAt(x + dx, z + dz), vx: 0, vy: 0, vz: 0, yaw, pitch: 0, onGround: 1, veh: -1 });
  put(a, 0, 0); put(b, 2, 0); put(e, 0, -20);
  return { game, a, b, e, put, x, z };
}

test('the squad leader is its first human, else its first bot', () => {
  const { game, a, b } = trio();
  assert.equal(game.squadLeader(0, 0), a.id < b.id ? a : b, 'all bots: the lowest id');
  const later = a.id < b.id ? b : a;
  later.bot = null; (later === a ? b : a).bot = {};   // (one human, one bot)
  assert.equal(game.squadLeader(0, 0), later, 'a human leads');
});

test('spotting: an enemy in sight at the aim is marked for the team, not one aimed away from; a kill on it pays the spotter', () => {
  const { game, a, b, e } = trio();
  const pitch = Math.atan2(e.s.y + 1.1 - (a.s.y + 1.6), 20);
  a.s.yaw = Math.PI; a.s.pitch = pitch;   // (looking away: -z is yaw 0)
  assert.equal(game.spot(a, e.id, false), false, 'aimed away');
  a.s.yaw = 0;
  assert.equal(game.spot(a, e.id, false), true, 'aimed at it');
  assert.ok(e.spotUntil > game.tick && e.spotTeam === 0 && e.spotBy === a.id);
  assert.equal(game.spot(a, e.id, false), false, 'not again at once');
  const before = a.score;
  game.damage(e, 200, b, KW.RIFLE, false);
  assert.equal(a.score, before + SPOT.assist, "the spotter's assist");
});

test("the leader's pings stand as orders; bots in the squad follow them; a kill near one pays", () => {
  const { game, a, b, e } = trio();
  const [lead, mate] = game.squadLeader(0, 0) === a ? [a, b] : [b, a];
  game.markSquad(mate, CALLOUT.OBJECTIVE, 0, 0, 0);
  assert.equal(mate.order, undefined, "a squadmate's flag ping is a callout");
  assert.equal(game.squadOrder(mate), null);
  game.markSquad(lead, CALLOUT.GO, 0, e.s.x, e.s.z);
  const ord = game.squadOrder(mate);
  assert.ok(ord && ord.kind === CALLOUT.GO && ord.expires - game.tick > (ORDER.life - 1) * TICK_RATE, 'an order that stands');
  // a bot in the squad goes there
  mate.bot = new BotBrain(game, mate);
  mate.bot.mast = null; mate.bot.tryMast = () => false;   // (not off to a radio mast meanwhile)
  const rnd = Math.random; Math.random = () => 0.1;   // (bots obey 70% of the time: this one does)
  try { mate.bot.pickGoal(); } finally { Math.random = rnd; }
  assert.ok(Math.hypot(mate.bot.goal[0] - e.s.x, mate.bot.goal[1] - e.s.z) < 8, 'the bot heads for the ordered point');
  mate.bot = null;
  Object.assign(mate.s, { x: e.s.x + 3, z: e.s.z, y: game.map.heightAt(e.s.x + 3, e.s.z) });
  const before = mate.score;
  game.damage(e, 200, mate, KW.RIFLE, false);
  assert.ok(mate.score >= before + ORDER.kill, 'a kill near the order pays');
});

test("the leader's spawn beacon: only the leader sets it, the squad spawns on it, a blast wrecks it", () => {
  const { game, a, b } = trio();
  const [lead, mate] = game.squadLeader(0, 0) === a ? [a, b] : [b, a];
  assert.equal(game.placeBeacon(mate), false, 'not a squadmate');
  assert.equal(game.placeBeacon(lead), true);
  const beacon = game.squadBeacon(0, 0);
  assert.ok(beacon && beacon.type === PROJ.BEACON);
  game.kill(mate, null, KW.WORLD, false, true);
  game.spawn(mate, BEACON_SPAWN);
  assert.ok(Math.hypot(mate.s.x - beacon.x, mate.s.z - beacon.z) < 2.5, 'deployed on it');
  game.explode(beacon.x + 1, beacon.y + 0.3, beacon.z, BOOM.GRENADE, 5, 0, 0, 0, -1, KW.GRENADE);
  assert.equal(game.squadBeacon(0, 0), null, 'wrecked');
});

test('a bot medic answers a squadmate calling for a medic', () => {
  const game = new Game({ seed: 1337, bots: 3, log: () => {}, weather: 'clear' });
  seconds(game, 1);
  const [m, q] = game.players.values();
  for (const p of [m, q]) { if (!p.alive) game.spawn(p, 255); game.leaveVehicle(p, true); }   // (on foot: a bot may have boarded one in that first second)
  m.team = q.team = 0; m.squad = q.squad = 0; m.cls = CLASS.MEDIC; q.bot = null;
  const [x, z] = openGround(game);
  Object.assign(m.s, { x, z, y: game.map.heightAt(x, z) }); Object.assign(q.s, { x: x + 20, z, y: game.map.heightAt(x + 20, z) });
  q.health = 30; q.nextMarkTick = 0; m.bot.target = null; m.bot.targetVeh = null; m.bot.job = null; m.bot.wantVeh = null;
  game.markSquad(q, CALLOUT.MEDIC, 0, 0, 0);
  m.bot.pickJob();
  assert.equal(m.bot.job?.kind, 'reach');
  assert.equal(m.bot.job.q, q);
});

test('a shell that wrecks two spawn beacons as it bursts leaves the projectiles in order (each handled once)', () => {
  const { game } = trio();
  const at = { x: 0, z: 0 }, y = game.map.heightAt(at.x, at.z);
  const beacon = (team, squad, dx) => ({ id: 900 + dx, type: PROJ.BEACON, owner: 250, team, squad, veh: -1, born: game.tick, x: at.x + dx, y, z: at.z, vx: 0, vy: 0, vz: 0, life: 99, g: 0, rest: true, hp: 1 });
  let bursts = 0;
  const explode = game.explode.bind(game);
  game.explode = (...a) => { bursts++; return explode(...a); };
  const W = { boom: BOOM.ROCKET, radius: 6, dmg: 0, blockDmg: 0, blockRadius: 0, kw: KW.LAUNCHER, crater: null, vehDmg: 0 };
  game.projectiles.push(beacon(1, 6, 1), beacon(1, 7, -1),
    { id: 950, type: PROJ.ROCKET, owner: 250, team: 0, veh: -1, born: game.tick, x: at.x, y: y + 0.4, z: at.z, vx: 0, vy: -40, vz: 0, life: 0.001, g: 0, def: W });
  assert.doesNotThrow(() => game.updateProjectiles());
  assert.equal(bursts, 1, 'the shell bursts once');
  assert.ok(!game.projectiles.some((p) => p.id === 950 || p.type === PROJ.BEACON && p.team === 1), 'the shell and both beacons gone');
});

test('spawning on a squadmate in a vehicle seats you in a free seat of it; a full one, or a cable car, is no spawn', () => {
  const { game, a, b } = trio();
  const tank = game.vehicles.find((v) => v.type === VT.TANK && v.alive);
  for (const v of game.vehicles) for (let i = 0; i < v.occ.length; i++) if (v.occ[i] === a.id || v.occ[i] === b.id) v.occ[i] = -1;
  tank.occ.fill(-1); tank.team = 0;
  Object.assign(a.s, { x: tank.x, y: tank.y, z: tank.z });
  assert.ok(game.tryEnter(a), 'a climbs into the tank');
  a.lastDamageTick = -9999;
  assert.ok(game.safeSquadMate(a), 'a squadmate in a vehicle with room is somewhere to spawn');
  b.s.alive = 0; b.health = 0;
  game.spawn(b, SQUAD_SPAWN + a.id);
  assert.equal(b.s.veh, tank.id, 'b deploys into the tank');
  assert.notEqual(b.s.seat, a.s.seat);
  assert.equal(tank.occ[b.s.seat], b.id);
  assert.ok(b.alive);
  // full: no seat left, so a is no spawn point just now, and b waits for one (not sent to a base it didn't pick)
  game.leaveVehicle(b, true); b.s.alive = 0; b.health = 0;
  for (let i = 0; i < VDEF[tank.type].seats.length; i++) if (tank.occ[i] < 0) tank.occ[i] = 99;
  assert.equal(game.safeSquadMate(a), false);
  game.spawn(b, SQUAD_SPAWN + a.id);
  assert.ok(!b.alive && b.s.veh === -1, 'not into a full vehicle: still waiting');
  // hurt just now: not a spawn
  for (let i = 0; i < tank.occ.length; i++) if (tank.occ[i] === 99) tank.occ[i] = -1;
  a.lastDamageTick = game.tick;
  assert.equal(game.safeSquadMate(a), false);
});

test('spawning on a squadmate in a firefight waits for them (not the nearest base); clear again, onto them', () => {
  const { game, a, b, e } = trio();
  game.kill(e, null, KW.WORLD, false, true); e.spawnChoice = -1;   // (the enemy out of it: only the shooting keeps a from being a spawn)
  game.kill(b, null, KW.WORLD, false, true);
  b.respawnTick = game.tick; b.spawnChoice = SQUAD_SPAWN + a.id;
  a.lastFireTick = game.tick;   // a is shooting: no spawn for a while (ABILITY.squadSafe)
  assert.equal(game.safeSquadMate(a), false);
  for (let i = 0; i < 2; i++) { game.update(); a.lastFireTick = game.tick; }
  assert.ok(!b.alive, 'b waits, not deployed elsewhere');
  a.lastFireTick = a.lastDamageTick = -9999;
  for (let i = 0; i < TICK_RATE && !b.alive; i++) { game.update(); a.lastFireTick = a.lastDamageTick = -9999; }
  assert.ok(b.alive, 'a clear again: b deploys');
  assert.ok(Math.hypot(b.s.x - a.s.x, b.s.z - a.s.z) < 4, 'beside a');
  // a squadmate gone from the squad isn't waited for
  game.kill(b, null, KW.WORLD, false, true);
  b.respawnTick = game.tick; b.spawnChoice = SQUAD_SPAWN + a.id; a.squad = 3;
  game.update();
  assert.ok(b.alive, 'not in the squad any more: the nearest base');
});
