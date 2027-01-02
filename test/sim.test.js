// Headless simulation soak test: bots fight a full round without errors.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../server/game.js';
import { createMap } from '../shared/mapgen.js';
import { seededLevel, levelDefinition } from '../shared/levels.js';
import { mulberry32 } from '../fieldkit/core/math.js';
import { MapFiles } from '../server/maps.js';
// one map store for the file's games (as the lobby shares one): each level generated once, every game a fresh copy
const maps = new MapFiles();

test('map generation is deterministic', () => {
  const a = createMap(42), b = createMap(42);
  assert.equal(a.boxes.length, b.boxes.length);
  assert.deepEqual(Array.from(a.heights.slice(0, 500)), Array.from(b.heights.slice(0, 500)));
});

// Seeded (bots, spawns, weather all draw on Math.random): unseeded, about one battle in twelve ended with too few
// kills. Seed 3 plays 20 kills, all five flags held, up to six bots in vehicles.
test('bots play: kills, captures, destruction', () => {
  const random = Math.random;
  Math.random = mulberry32(3);
  try { botsPlay(); } finally { Math.random = random; }
});
function botsPlay() {
  const g = new Game({ maps, bots: 16, log: () => {} });
  const ticks = 60 * 240;
  let maxDestroyed = 0, maxInVeh = 0, vehDestroyed = 0;
  const vehKills = 0;
  const origDestroy = g.destroyVehicle.bind(g);
  g.destroyVehicle = (...a) => { vehDestroyed++; return origDestroy(...a); };
  for (let i = 0; i < ticks; i++) {
    g.update(); maxDestroyed = Math.max(maxDestroyed, g.destroyed.length);
    maxInVeh = Math.max(maxInVeh, [...g.players.values()].filter((p) => p.s.veh >= 0).length);
  }
  const kills = [...g.players.values()].reduce((a, p) => a + p.kills, 0);
  const owned = g.flags.filter((f) => f.owner >= 0).length;
  console.log({ kills, owned, tickets: g.tickets, destroyed: maxDestroyed, alive: [...g.players.values()].filter(p => p.alive).length,
    vehKills, maxInVeh, vehDestroyed, craters: g.map.craters.length });
  assert.ok(maxInVeh > 0, 'bots should use vehicles');
  assert.ok(kills > 5, 'bots should get kills');
  assert.ok(owned >= 2, 'bots should capture flags');
}

test('bot difficulty scales bot skill and is broadcast', () => {
  const g = new Game({ maps, bots: 8, log: () => {}, botDifficulty: 0.9 });
  const bots = [...g.players.values()].filter((p) => p.bot);
  const avg = () => bots.reduce((a, p) => a + p.bot.skill, 0) / bots.length;
  const hi = avg();
  g.setBotDifficulty(0.1);
  assert.ok(avg() < hi - 0.5, `skill should drop (${hi} -> ${avg()})`);
  assert.ok(g.events.n > 0, 'difficulty change is sent to clients');
  for (let i = 0; i < 60 * 20; i++) g.update();
});

test('bot difficulty is the commander\'s: a player\'s old difficulty message changes nothing', async () => {
  const { EventEmitter } = await import('node:events');
  const { C, Writer } = await import('../shared/protocol.js');
  const { PROTOCOL_VERSION } = await import('../shared/constants.js');
  const g = new Game({ maps, bots: 2, log: () => {}, botDifficulty: 0.3 });
  const ws = Object.assign(new EventEmitter(), { open: true, bufferedAmount: 0, send() {}, close() { this.open = false; }, terminate() { this.open = false; } });
  g.handleConnection(ws, 'test');
  ws.emit('message', Buffer.from(new Writer().u8(C.HELLO).u16(PROTOCOL_VERSION).str('').str('player').bytes()), true);
  ws.emit('message', Buffer.from(new Writer().u8(C.MAP).str(g.mapFile.hash).bytes()), true);
  ws.emit('message', Buffer.from(new Writer().u8(C.BOTSKILL).u8(95).bytes()), true);
  g.update();
  assert.equal(g.botDifficulty, 0.3, 'unchanged');
  assert.ok(ws.open, 'and the player stays connected');
});

// A phone whose Wi-Fi uplink stalls delivers seconds of normal traffic at once (seen at round end, while it fetched the
// next map): that must pass. A client that keeps flooding is still cut off, and the kick is logged once.
test('message flood guard: a delayed backlog passes, a sustained flood is kicked', async () => {
  const { EventEmitter } = await import('node:events');
  const { C, Writer } = await import('../shared/protocol.js');
  const { PROTOCOL_VERSION } = await import('../shared/constants.js');
  const logs = [];
  const g = new Game({ maps, bots: 0, log: (m) => logs.push(m) });
  const ws = Object.assign(new EventEmitter(), { open: true, bufferedAmount: 0, send() {}, close() { this.open = false; }, terminate() { this.open = false; } });
  g.handleConnection(ws, 'test');
  const send = (bytes) => ws.emit('message', Buffer.from(bytes), true);
  send(new Writer().u8(C.HELLO).u16(PROTOCOL_VERSION).str('').str('phone').bytes());
  send(new Writer().u8(C.MAP).str(g.mapFile.hash).bytes());
  const ping = new Writer().u8(C.PING).f64(0).u16(30).bytes();
  for (let i = 0; i < 60 * 3; i++) g.update();
  for (let i = 0; i < 600; i++) send(ping);   // ~7 s of a normal client's traffic, arriving together
  assert.ok(ws.open, 'a backlog arriving at once is let through');
  for (let s = 0; s < 10 && ws.open; s++) { for (let i = 0; i < 400; i++) send(ping); for (let i = 0; i < 60; i++) g.update(); }   // 400 a second, kept up
  assert.ok(!ws.open, 'a sustained flood is kicked');
  assert.equal(logs.filter((m) => m.includes('rate limit kick')).length, 1, 'and logged once');
});

test('structural support: unsupported blocks collapse', async () => {
  const { supportCosts, damageBox, KIND } = await import('../shared/map.js');
  const m = createMap(1337);
  const cost = supportCosts(m);
  const structural = m.boxes.filter((b) => [KIND.WALL, KIND.ROOF, KIND.CRATE, KIND.SANDBAG].includes(b.kind));
  assert.ok(structural.every((b) => cost[b.id] !== 255), 'every block is supported on an intact map');
  // knock out a whole building's ground row: walls above and the roof must come down, flagged as fell
  const bld = m.buildings[0];
  const ground = bld.wallIds.filter((id) => m.boxes[id].min[1] <= bld.y0 + 0.01);
  const out = [];
  for (const id of ground) damageBox(m, id, 1e6, out);
  for (const id of [...bld.wallIds, ...bld.roofIds]) assert.equal(m.alive[id], 0, `block ${id} should have fallen`);
  assert.ok(out.fell && out.fell.size > 0, 'collapsed blocks are flagged as fell');
  // a crate stacked on another falls when the bottom one is destroyed
  const top = m.boxes.find((b) => b.kind === KIND.CRATE && m.boxes.some((o) => o.kind === KIND.CRATE && Math.abs(o.max[1] - b.min[1]) < 0.03 && Math.abs((o.min[0] + o.max[0]) - (b.min[0] + b.max[0])) < 0.3));
  if (top) {
    const under = m.boxes.find((o) => o.kind === KIND.CRATE && o !== top && Math.abs(o.max[1] - top.min[1]) < 0.03 && Math.abs((o.min[0] + o.max[0]) - (top.min[0] + top.max[0])) < 0.3);
    const o2 = damageBox(m, under.id, 1e6, []);
    assert.equal(m.alive[top.id], 0, 'stacked crate falls');
    assert.ok(o2.fell.has(top.id));
  }
  // a single hole in a wall leaves the blocks above bridging it (masonry spans up to two blocks)
  const m2 = createMap(1337), b2 = m2.buildings.find((b) => b.cond !== 2 && b.storeys === 1);   // an intact single-storey house (ruins have weak spans)
  const g2 = b2.wallIds.find((id) => m2.boxes[id].min[1] <= b2.y0 + 0.01 && !b2.topIds.includes(id));
  const above = b2.wallIds.find((id) => Math.abs(m2.boxes[id].min[1] - m2.boxes[g2].max[1]) < 0.02 && Math.abs(m2.boxes[id].min[0] - m2.boxes[g2].min[0]) < 0.01 && Math.abs(m2.boxes[id].min[2] - m2.boxes[g2].min[2]) < 0.01);
  damageBox(m2, g2, 1e6, []);
  if (above !== undefined) assert.equal(m2.alive[above], 1, 'one-block hole is bridged');
});

test('knife: one stab per click, no ammo, lethal from behind; ammo crates resupply', async () => {
  const { createPlayerState, stepPlayer } = await import('../shared/sim.js');
  const { WEAPONS, GRENADE, BTN, KW } = await import('../shared/constants.js');
  const m = createMap(1337);
  const s = createPlayerState(); s.alive = 1;
  const far = m.flags[0]; s.x = far.x + 40; s.z = far.z + 40; s.y = m.heightAt(s.x, s.z);
  const inp = (buttons, weapon) => ({ buttons, weapon, yaw: 0, pitch: 0, mx: 0, mz: 0 });
  for (let i = 0; i < 40; i++) stepPlayer(s, inp(0, 2), m, 1 / 60);   // switch to knife
  assert.equal(s.weapon, 2);
  const mag = s.mag[0];
  let stabs = 0;
  for (let i = 0; i < 120; i++) if (stepPlayer(s, inp(BTN.FIRE, 2), m, 1 / 60).fired === 2) stabs++;
  assert.equal(stabs, 1, 'holding fire stabs once');
  for (let i = 0; i < 240; i++) if (stepPlayer(s, inp(i % 45 > 5 && i % 45 < 20 ? BTN.FIRE : 0, 2), m, 1 / 60).fired === 2) stabs++;
  assert.ok(stabs >= 5, `clicking stabs repeatedly (${stabs})`);
  assert.equal(s.mag[0], mag, 'knife uses no ammo');
  // resupply at a crate: reload beside it
  s.reserve[0] = 0; s.reserve[1] = 0; s.grenades = 0;
  const c = m.ammo[0]; s.x = c.x + 1.3; s.z = c.z; s.y = c.y;
  const ev = stepPlayer(s, inp(BTN.RELOAD, 2), m, 1 / 60);
  assert.equal(s.reserve[0], WEAPONS[0].reserve); assert.equal(s.reserve[1], WEAPONS[1].reserve); assert.equal(s.grenades, GRENADE.count);
  assert.ok(ev.resupplied);
  // server: a stab in the back kills
  const g = new Game({ maps, bots: 0, log: () => {} });
  const a = g.addPlayer('a', null), b = g.addPlayer('b', null);
  assert.notEqual(a.team, b.team);
  const spot = m.flags[0];
  for (const [p, dx] of [[a, 0], [b, -1.2]]) { p.s.alive = 1; p.alive; p.health = 100; p.s.x = spot.x + 40 + dx; p.s.z = spot.z + 40; p.s.y = g.map.heightAt(p.s.x, p.s.z); }
  // a stands behind b; both face -x
  for (let i = 0; i < 3; i++) g.update();   // record lag-compensation history at the new positions
  for (const p of [a, b]) p.s.yaw = Math.PI / 2;
  a.s.pitch = -0.25;
  let killedWith = -1; const k0 = g.kill.bind(g); g.kill = (v, kp, w, ...r) => { killedWith = w; return k0(v, kp, w, ...r); };
  g.fire(a, { seq: 1, renderTick: g.tick }, 2, 0);
  assert.equal(killedWith, KW.KNIFE, 'backstab is lethal');
});

test('prone: stance, speed and getting up', async () => {
  const { createPlayerState, stepPlayer, eyeHeight } = await import('../shared/sim.js');
  const { BTN, PLAYER } = await import('../shared/constants.js');
  const m = createMap(1337);
  const s = createPlayerState(); s.alive = 1;
  const f = m.flags[0]; s.x = f.x + 40; s.z = f.z + 40; s.y = m.heightAt(s.x, s.z);
  const run = (buttons, n, mz = 0) => { for (let i = 0; i < n; i++) stepPlayer(s, { buttons, weapon: 0, yaw: 0, pitch: 0, mx: 0, mz }, m, 1 / 60); };
  run(0, 10);
  run(BTN.PRONE, 5);
  assert.equal(s.prone, 1); assert.equal(eyeHeight(s), PLAYER.proneEye);
  run(BTN.PRONE | BTN.SPRINT, 60, 1);
  assert.ok(Math.hypot(s.vx, s.vz) <= PLAYER.proneSpeed + 1e-6, 'crawling is slow');
  assert.equal(s.sprint, 0);
  run(BTN.PRONE | BTN.JUMP, 5); assert.equal(s.vy <= 0, true, 'no jumping while prone');
  run(0, 5); assert.equal(s.prone, 0, 'stands up when released');
});

test('bots under fire hold fire and head for cover', () => {
  const g = new Game({ maps, bots: 0, log: () => {} });
  const bot = g.addPlayer('bot', null, true), enemy = g.addPlayer('enemy', null);
  assert.notEqual(bot.team, enemy.team);
  const f = g.map.flags[2];   // a town, so there is cover around
  bot.s.alive = 1; bot.s.x = f.x + 6; bot.s.z = f.z + 6; bot.s.y = g.map.heightAt(bot.s.x, bot.s.z);
  enemy.s.alive = 1; enemy.s.x = bot.s.x + 25; enemy.s.z = bot.s.z; enemy.s.y = g.map.heightAt(enemy.s.x, enemy.s.z);
  g.tick = 100;
  // a shot cracks past the bot
  g.nearMisses(enemy, enemy.s.x, enemy.s.y + 1.6, enemy.s.z, bot.s.x - 3, bot.s.y + 1.3, bot.s.z + 0.8);
  assert.ok(bot.bot.suppressedUntil > g.tick, 'near miss suppresses the bot');
  let fired = false;
  const until = bot.bot.holdFireUntil;
  while (g.tick < until - 1) { bot.bot.think(); const inp = bot.inputs[bot.inputs.length - 1]; if (inp && inp.buttons & 8) fired = true; g.tick++; }
  assert.equal(fired, false, 'holds fire while suppressed');
  if (bot.bot.cover) assert.ok(!g.map.visible(enemy.s.x, enemy.s.y + 1.4, enemy.s.z, bot.bot.cover[0], g.map.heightAt(bot.bot.cover[0], bot.bot.cover[1]) + 0.9, bot.bot.cover[1]), 'chosen cover hides the bot from the shooter');
});

test('buildings: varied condition, two storeys with walkable stairs, all blocks supported', async () => {
  const { createPlayerState, stepPlayer } = await import('../shared/sim.js');
  const { supportCosts } = await import('../shared/map.js');
  let climbed = 0, tried = 0;
  for (const seed of [1337, 42, 7, 99]) {
    const m = createMap(seed);
    const cost = supportCosts(m);
    for (const id of m.support.ids) assert.notEqual(cost[id], 255, `seed ${seed}: block ${id} unsupported in the intact map`);
    for (const b of m.buildings.filter((b) => b.storeys === 2).slice(0, 2)) {
      const s0 = m.boxes[b.stairIds[0]], s1 = m.boxes[b.stairIds[1]], f = b.fr === undefined ? null : m.frames[b.fr];   // (a turned house: in its frame)
      const mid = (bx) => { const lo = bx.lmin ?? bx.min, hi = bx.lmax ?? bx.max, x = (lo[0] + hi[0]) / 2, z = (lo[2] + hi[2]) / 2; return f ? [f.ox + f.c * x - f.s * z, f.oz + f.s * x + f.c * z] : [x, z]; };
      const c0 = mid(s0), c1 = mid(s1), L = Math.hypot(c1[0] - c0[0], c1[1] - c0[1]), dx = (c1[0] - c0[0]) / L, dz = (c1[1] - c0[1]) / L;
      const s = createPlayerState(); s.alive = 1;
      s.x = c0[0] - dx * 0.75; s.z = c0[1] - dz * 0.75; s.y = b.y0 + 0.05;
      const yaw = Math.atan2(-dx, -dz);
      for (let i = 0; i < 300; i++) stepPlayer(s, { buttons: 0, weapon: 0, yaw, pitch: 0, mx: 0, mz: 1 }, m, 1 / 60);
      tried++;
      if (s.y > b.y0 + 3.4) climbed++;
    }
  }
  assert.ok(tried >= 4, 'maps should have two-storey buildings');
  assert.equal(climbed, tried, 'every staircase leads up to the first floor');
});

test('vehicle MG overheats under sustained fire and fully cools afterwards', async () => {
  const { createVehicle, stepSeat, newVehEvent, VT } = await import('../shared/vehicles.js');
  const { BTN } = await import('../shared/constants.js');
  const v = createVehicle(0, VT.TANK, 0, 0, 0, 0, 0), st = v.w[1];
  const run = (buttons, n) => { let shots = 0; for (let i = 0; i < n; i++) if (stepSeat(v, 1, { buttons, yaw: 0, pitch: 0 }, 1 / 60, newVehEvent()).fired >= 0) shots++; return shots; };
  run(BTN.FIRE, 60 * 4);
  assert.ok(st.lock > 0, 'holding the trigger overheats the MG');
  assert.equal(run(BTN.FIRE, 30), 0, 'no fire while overheated');
  run(0, 60 * 2);
  assert.ok(st.lock === 0 && st.heat === 0, 'heat resets fully after the lockout');
  assert.ok(run(BTN.FIRE, 60) > 10, 'fires again once cooled');
  run(0, 60 * 2);
  assert.equal(st.heat, 0, 'releasing the trigger cools the barrel');
});

test('jeep handbrake (Space): locks the rear, slides sideways, holds still when stopped', async () => {
  const { createVehicle, stepVehicle, VT } = await import('../shared/vehicles.js');
  const { BTN } = await import('../shared/constants.js');
  const map = createMap(1337), env = { wet: 0 };
  const drive = (sp, n, buttons, mz, mx) => { const v = createVehicle(0, VT.JEEP, 0, sp.x, map.heightAt(sp.x, sp.z), sp.z, sp.yaw); for (let t = 0; t < n; t++) stepVehicle(v, { buttons, mz, mx, yaw: 0, pitch: 0 }, map, 1 / 60, env); return v; };
  const { newVehEvent } = await import('../shared/vehicles.js');
  // an open stretch where the jeep reaches top speed, with room to slide: nothing in the way of the handbrake turn
  const clearSlide = (c) => {   // (and level: a slide up a bank stops short for reasons of its own)
    const v = drive(c, 180, 0, 1, 0), y0 = v.y;
    for (let t = 0; t < 36; t++) { const ev = newVehEvent(); stepVehicle(v, { buttons: BTN.JUMP, mz: 0, mx: 1, yaw: 0, pitch: 0 }, map, 1 / 60, env, ev); if (ev.impact > 0 || Math.abs(v.y - y0) > 1.0) return false; }
    return true;
  };
  let sp = null;
  for (let i = 0; i < 400 && !sp; i++) { const c = { x: -150 + (i * 37.1) % 300, z: -150 + (i * 91.7) % 300, yaw: i * 0.7 }; const v = drive(c, 180, 0, 1, 0); if (Math.hypot(v.vx, v.vz) > 18.5 && clearSlide(c)) sp = c; }   // (near top speed: level ground)
  assert.ok(sp, 'found open ground');
  const v = drive(sp, 180, 0, 1, 0);
  for (let t = 0; t < 36; t++) stepVehicle(v, { buttons: BTN.JUMP, mz: 0, mx: 1, yaw: 0, pitch: 0 }, map, 1 / 60, env);
  const fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw), s = Math.hypot(v.vx, v.vz);
  const slip = Math.acos((v.vx * fx + v.vz * fz) / s);
  assert.ok(slip > 0.6, `handbrake turn slides (slip ${(slip * 57.3).toFixed(0)} deg)`);
  assert.ok(s > 9, 'keeps sliding rather than stopping dead');
  const w = drive(sp, 60, BTN.JUMP, 1, 0);
  assert.ok(Math.hypot(w.vx, w.vz) < 0.2, 'handbrake overrides the throttle');
});

test('jeep: follows smooth slopes, leaves the ground over crests and bumps for a moment', async () => {
  const { createVehicle, stepVehicle, VT } = await import('../shared/vehicles.js');
  const map = createMap(1337), env = { wet: 0 };
  let total = 0, air = 0, bigHop = 0;
  for (let i = 0; i < 20; i++) {
    const x = -140 + (i * 53.3) % 280, z = -140 + (i * 71.9) % 280;
    const v = createVehicle(0, VT.JEEP, 0, x, map.heightAt(x, z), z, i * 1.3);
    for (let t = 0; t < 600; t++) {
      stepVehicle(v, { buttons: 0, mz: 1, mx: Math.sin(t * 0.01 + i) * 0.3, yaw: 0, pitch: 0 }, map, 1 / 60, env);
      if (t < 120) continue;
      total++;
      if (!v.onGround) { air++; if (v.y - map.groundAt(v.x, v.z, v.y + 0.5) > 0.15) bigHop++; }
    }
  }
  // flat out across country (ridges, river banks, rocks), so most of it is coming off real edges; not floating
  assert.ok(air / total > 0.01 && air / total < 0.15, `airborne ${(100 * air / total).toFixed(1)}% of the time at full throttle`);
  assert.ok(bigHop > 0, 'some hops clear 15 cm');
});

test('vehicles collide hull-to-hull: jeeps crossing at an angle are pushed apart', async () => {
  const { VT, VDEF } = await import('../shared/vehicles.js');
  const game = new Game({ maps, bots: 0, log: () => {} });
  const [a, b] = game.vehicles.filter((v) => v.type === VT.JEEP);
  const f = game.map.flags[0], x = f.x + 45, z = f.z + 45, y = game.map.heightAt(x, z);
  Object.assign(a, { x, y, z, yaw: 0, vx: 0, vz: 0 });
  Object.assign(b, { x: x + 1.6, y, z: z - 1.6, yaw: 1.2, vx: 0, vz: 0 });   // front ends overlapping, centres ~2.3 m apart
  for (let i = 0; i < 30; i++) game.update();
  const D = VDEF[VT.JEEP];
  let minGap = Infinity;
  for (const ca of D.circles) for (const cb of D.circles) {
    const ax = a.x - Math.sin(a.yaw) * ca, az = a.z - Math.cos(a.yaw) * ca, bx = b.x - Math.sin(b.yaw) * cb, bz = b.z - Math.cos(b.yaw) * cb;
    minGap = Math.min(minGap, Math.hypot(ax - bx, az - bz) - 2 * D.radius);
  }
  assert.ok(minGap > -0.05, `hulls still overlap by ${(-minGap).toFixed(2)} m`);
});

test('map rotation: a new round moves to the next seed with a fresh, fully supported map', async () => {
  const { supportCosts } = await import('../shared/map.js');
  const game = new Game({ maps, bots: 4, log: () => {}, seed: 1337, mapRotation: true });
  const first = game.seed;
  game.resetRound();
  assert.notEqual(game.seed, first, 'seed rotated');
  assert.equal(game.map.seed, game.seed);
  const { extraVehicleSpawns } = await import('../shared/vehicle-spots.js');
  assert.equal(game.vehicles.length, game.map.vehicleSpawns.length + extraVehicleSpawns(game.map).length, "vehicles respawned at the new depots (the map's own, then the server's own: vehicle-spots.js)");
  assert.ok(game.map.roads.length > 0 && game.map.props.length > 100, 'new map has roads and props');
  const cost = supportCosts(game.map);
  for (const id of game.map.support.ids) assert.notEqual(cost[id], 255);
  for (let i = 0; i < 120; i++) game.update();   // keeps running on the new map
  assert.equal(game.info().seed, game.seed);
});

test('admin map change: the round ends now (winner on tickets, or a draw), then the next round is on the picked seed', async () => {
  const { TICK_RATE } = await import('../shared/constants.js');
  const game = new Game({ maps, bots: 4, log: () => {}, seed: 1337, mapRotation: true });
  game.tickets = [180, 120];
  game.endRound(4242);
  assert.equal(game.phase, 1); assert.equal(game.winner, 0, 'more tickets wins');
  for (let i = 0; i < TICK_RATE * 30 && game.phase === 1; i++) game.update();
  assert.equal(game.phase, 0, 'a new round started');
  assert.equal(game.seed, 4242); assert.equal(game.map.seed, 4242);
  // level tickets: a draw; "next" goes on with the rotation
  game.tickets = [200, 200];
  game.endRound(null);
  assert.equal(game.winner, 2, 'level tickets: draw');
  for (let i = 0; i < TICK_RATE * 30 && game.phase === 1; i++) game.update();
  assert.ok(game.seeds.includes(game.seed) && game.seed !== 4242, 'back on the rotation');
});

test('classes: medic heals and revives, engineer repairs, squad spawn lands next to a teammate', async () => {
  const { CLASS, BTN, SQUAD_SPAWN, PLAYER, TICK_RATE } = await import('../shared/constants.js');
  const { VDEF } = await import('../shared/vehicles.js');
  const game = new Game({ maps, bots: 0, log: () => {} });
  const medic = game.addPlayer('medic', 't1'), mate = game.addPlayer('mate', 't2');
  mate.team = medic.team; medic.cls = CLASS.MEDIC;
  game.spawn(medic, 255); game.spawn(mate, 255);
  for (const p of [medic, mate]) { p.s.x = 0; p.s.z = 0; p.s.y = game.map.heightAt(0, 0); }
  mate.s.x = 1.2;
  // heal aura
  mate.health = 40;
  for (let i = 0; i < TICK_RATE * 2; i++) game.updateAbilities(), game.tick++;
  assert.ok(mate.health > 45, `medic heals nearby teammates (${mate.health.toFixed(1)})`);
  // revive: the teammate falls; the medic presses USE beside the body
  const tickets = game.tickets[mate.team];
  game.kill(mate, null, 0, false);
  assert.ok(!mate.alive);
  game.processInput(medic, { seq: 1, buttons: BTN.USE, yaw: 0, pitch: 0, mx: 0, mz: 0, weapon: 0, renderTick: game.tick });
  assert.ok(mate.alive, 'revived');
  assert.ok(Math.hypot(mate.s.x - 1.2, mate.s.z) < 0.01, 'revived where they fell');
  assert.equal(game.tickets[mate.team], tickets, 'revive refunds the ticket');
  // too late: no revive after the window
  game.kill(mate, null, 0, false);
  game.tick += 11 * TICK_RATE;
  game.processInput(medic, { seq: 2, buttons: 0, yaw: 0, pitch: 0, mx: 0, mz: 0, weapon: 0, renderTick: game.tick });
  game.processInput(medic, { seq: 3, buttons: BTN.USE, yaw: 0, pitch: 0, mx: 0, mz: 0, weapon: 0, renderTick: game.tick });
  assert.ok(!mate.alive, 'bodies older than the revive window stay down');
  // squad spawn next to the medic
  game.spawn(mate, SQUAD_SPAWN + medic.id);
  assert.ok(mate.alive && Math.hypot(mate.s.x - medic.s.x, mate.s.z - medic.s.z) < 2.5, 'spawned beside the squadmate');
  // engineer repairs a damaged friendly vehicle nearby
  const eng = game.addPlayer('eng', 't3'); eng.cls = CLASS.ENGINEER; game.spawn(eng, 255);
  const v = game.vehicles.find((x) => x.team === eng.team);
  v.hp = VDEF[v.type].hp * 0.5;
  eng.s.x = v.x + 3; eng.s.z = v.z; eng.s.y = v.y;
  const before = v.hp;
  for (let i = 0; i < TICK_RATE * 2; i++) game.updateAbilities(), game.tick++;
  assert.ok(v.hp > before, 'engineer repairs nearby vehicles');
  assert.ok(PLAYER.maxHealth > 0);
});

test('bridges: roads cross water on supported decks vehicles can drive on; destroyed piers drop the span', async () => {
  const { damageBox, supportCosts } = await import('../shared/map.js'), { BRIDGE_CLEAR } = await import('../shared/gen/roads.js');
  const { createVehicle, stepVehicle, VT } = await import('../shared/vehicles.js');
  const m = createMap(1337);
  assert.ok(m.bridges.length > 0, 'roads over the river get bridges');
  for (const r of m.roads) for (let i = 0; i < r.pts.length; i++) {
    const [x, z] = r.pts[i];
    if (m.heightAt(x, z) >= 0.2) continue;
    const deck = m.bridges.some((b) => b.deck.some((id) => { const d = m.boxes[id]; return x >= d.min[0] - 0.01 && x <= d.max[0] + 0.01 && z >= d.min[2] - 0.01 && z <= d.max[2] + 0.01; }));
    assert.ok(deck, `road point over water at ${x.toFixed(0)},${z.toFixed(0)} has a deck over it`);
  }
  const br = m.bridges.find((b) => b.piers.length > 0);
  // a jeep set on the deck rests on it instead of sinking to the riverbed
  const d = m.boxes[br.deck[Math.floor(br.deck.length / 2)]], cx = (d.min[0] + d.max[0]) / 2, cz = (d.min[2] + d.max[2]) / 2;
  const top = d.max[1];
  assert.ok(Math.max(...br.tops) >= BRIDGE_CLEAR - 0.35, 'the span arches well clear of the water');
  for (let k = 1; k < br.tops.length; k++) assert.ok(Math.abs(br.tops[k] - br.tops[k - 1]) <= 0.31, 'deck steps are climbable');
  const v = createVehicle(0, VT.JEEP, 0, cx, top, cz, 0);
  for (let i = 0; i < 60; i++) stepVehicle(v, null, m, 1 / 60, { wet: 0 });
  const surf = m.groundAt(cx, cz, top + 0.5);   // the deck surface there (a section is a ramp, not level)
  assert.ok(Math.abs(v.y - surf) < 0.05, `jeep stays on the deck (y ${v.y.toFixed(2)}, deck ${surf.toFixed(2)})`);
  // blow the piers: the unsupported middle falls, and the jeep goes into the river
  const out = [];
  for (const pid of br.piers) damageBox(m, pid, 1e6, out);
  assert.ok(out.fell && out.fell.size > 0, 'deck sections fall without their piers');
  const cost = supportCosts(m);
  for (const id of br.deck) if (m.alive[id]) assert.notEqual(cost[id], 255);
  for (let i = 0; i < 120; i++) stepVehicle(v, null, m, 1 / 60, { wet: 0 });
  if (!m.alive[d.id]) assert.ok(v.y < top - 0.5, 'jeep drops when its deck section is gone');
});

test('a destroyed bridge pier brings down the deck sections it carries, railings included', async () => {
  const { damageBox, BRIDGE_HALF, ROAD_HALF } = await import('../shared/map.js');
  const m = createMap(1337);
  const br = m.bridges.find((b) => b.piers.length > 0);
  const d0 = m.boxes[br.deck[0]];
  const across = d0.alongX ? d0.max[2] - d0.min[2] : d0.max[0] - d0.min[0];
  assert.ok(across >= 2 * BRIDGE_HALF - 0.01 && BRIDGE_HALF > ROAD_HALF + 1, `deck is wider than the road (${across.toFixed(2)} m)`);
  const pid = br.piers[0], carried = m.boxes[pid].carries;
  assert.equal(carried.length, 3, 'a pier carries three sections');
  const out = [];
  damageBox(m, pid, 1e6, out);
  for (const id of carried) {
    assert.equal(m.alive[id], 0, `section ${m.boxes[id].k} above the pier is gone`);
    assert.ok(out.fell.has(id), 'and is sent as falling');
    for (const r of m.boxes[id].rails) assert.equal(m.alive[r], 0, 'its railings go with it');
  }
});

test('tanks and jeeps drive across a bridge without breaking it', async () => {
  const { createVehicle, stepVehicle, VT, newVehEvent } = await import('../shared/vehicles.js');
  const { BTN } = await import('../shared/constants.js');
  const m = createMap(1337);
  const br = m.bridges.reduce((a, b) => (b.deck.length > a.deck.length ? b : a));
  const [ax, az] = br.a, [bx, bz] = br.b, L = Math.hypot(bx - ax, bz - az), dx = (bx - ax) / L, dz = (bz - az) / L;
  const sx = ax - dx * 6, sz = az - dz * 6;                 // start on the road before the bank, facing across
  const yaw = Math.atan2(-dx, -dz);
  for (const type of [VT.TANK, VT.JEEP]) {
    const v = createVehicle(0, type, 0, sx, m.groundAt(sx, sz, 50), sz, yaw);
    const crushed = [];
    for (let i = 0; i < 60 * 25; i++) {
      const ev = stepVehicle(v, { buttons: 0, mx: 0, mz: 1, yaw, pitch: 0 }, m, 1 / 60, { wet: 0 }, newVehEvent());
      for (const id of ev.crush) if (m.boxes[id].kind === 11) crushed.push(id);
      if ((v.x - ax) * dx + (v.z - az) * dz > L + 4) break;
    }
    const s = (v.x - ax) * dx + (v.z - az) * dz;
    assert.deepEqual(crushed, [], `the ${type === VT.TANK ? 'tank' : 'jeep'} crushed no bridge part`);
    assert.ok(s > L + 2, `the ${type === VT.TANK ? 'tank' : 'jeep'} made it across (${s.toFixed(1)} of ${L.toFixed(1)} m)`);
  }
  for (const id of br.deck) assert.equal(m.alive[id], 1, 'every deck section still stands');
  void BTN;
});

test('a tank climbs a steep bridge past its piers, and a pier still stops one on the river bed', async () => {
  const { createVehicle, stepVehicle, VT, VDEF, newVehEvent } = await import('../shared/vehicles.js');
  const m = createMap(1337);
  const br = m.bridges.reduce((a, b) => (b.deck.length > a.deck.length ? b : a));
  const [ax, az] = br.a, [bx, bz] = br.b, L = Math.hypot(bx - ax, bz - az), dx = (bx - ax) / L, dz = (bz - az) / L;
  const yaw = Math.atan2(-dx, -dz), along = (x, z) => (x - ax) * dx + (z - az) * dz;
  // a pier stops a tank driving into it on the ground under the deck, square across the bridge
  const pier = m.boxes[br.piers[1]], px = (pier.min[0] + pier.max[0]) / 2, pz = (pier.min[2] + pier.max[2]) / 2;
  const rx = -dz, rz = dx, sx = px - rx * 12, sz = pz - rz * 12, cross = Math.atan2(-rx, -rz);
  const low = createVehicle(0, VT.TANK, 0, sx, m.groundAt(sx, sz, -50), sz, cross);
  for (let i = 0; i < 60 * 15; i++) stepVehicle(low, { buttons: 0, mx: 0, mz: 1, yaw: cross, pitch: 0 }, m, 1 / 60, { wet: 0 }, newVehEvent());
  // (the tank's middle to the pier's near face, across the bridge; its front collision circle reaches to the face)
  const face = (pier.max[0] - pier.min[0]) / 2 * Math.abs(rx) + (pier.max[2] - pier.min[2]) / 2 * Math.abs(rz), gap = -((low.x - px) * rx + (low.z - pz) * rz) - face;
  const reach = Math.max(...VDEF[VT.TANK].circles) + VDEF[VT.TANK].radius;
  assert.ok(Math.abs(gap - reach) < 0.3, `the tank on the river bed drove up to the pier and stopped against it (${gap.toFixed(2)} m off it, reach ${reach.toFixed(2)})`);
  // tilt the bridge to a 26% climb from a to b (an editor road between banks 6.6 m apart in height): the deck, its
  // rails and the piers' tops rise with it. Climbing, the next pier's top (under the deck ahead) had stopped tanks
  const k = 0.26, lift = (b) => k * along((b.min[0] + b.max[0]) / 2, (b.min[2] + b.max[2]) / 2);
  for (const id of br.deck) for (const b of [m.boxes[id], m.boxes[id + 1], m.boxes[id + 2]]) {
    const h = lift(b);
    if (b.ramp) { const R = b.ramp, s = (u) => (R.alongX ? (u - ax) / dx : (u - az) / dz); R.ya += k * s(R.ua); R.yb += k * s(R.ub); }
    b.min[1] += h; b.max[1] += h;
  }
  for (const id of br.piers) m.boxes[id].max[1] += lift(m.boxes[id]);
  const tx = ax - dx * 10, tz = az - dz * 10, v = createVehicle(0, VT.TANK, 0, tx, m.groundAt(tx, tz, 50), tz, yaw);
  let best = -Infinity;
  for (let i = 0; i < 60 * 25 && along(v.x, v.z) < L - 1; i++) {
    stepVehicle(v, { buttons: 0, mx: 0, mz: 1, yaw, pitch: 0 }, m, 1 / 60, { wet: 0 }, newVehEvent());
    best = Math.max(best, along(v.x, v.z));
  }
  assert.ok(best >= L - 1, `the tank climbed the steep deck to its end (${best.toFixed(1)} of ${L.toFixed(1)} m)`);
});

test('bridges are smooth ramps: no staircase walking or driving across', async () => {
  const { createPlayerState, stepPlayer } = await import('../shared/sim.js');
  const { createVehicle, stepVehicle, VT, newVehEvent } = await import('../shared/vehicles.js');
  const m = createMap(1337);
  const br = m.bridges.reduce((a, b) => (b.deck.length > a.deck.length ? b : a));
  const [ax, az] = br.a, [bx, bz] = br.b, L = Math.hypot(bx - ax, bz - az), dx = (bx - ax) / L, dz = (bz - az) / L;
  const yaw = Math.atan2(-dx, -dz), sx = ax - dx * 6, sz = az - dz * 6, along = (o) => (o.x - ax) * dx + (o.z - az) * dz;
  // a soldier walking across: height changes tick to tick stay at slope size, never a step
  const p = createPlayerState(); p.alive = 1; p.x = sx; p.z = sz; p.y = m.groundAt(sx, sz, 50); p.onGround = 1;
  let worst = 0, prev = p.y;
  for (let i = 0; i < 60 * 20 && along(p) < L + 3; i++) {
    stepPlayer(p, { buttons: 0, weapon: 0, yaw, pitch: 0, mx: 0, mz: 1 }, m, 1 / 60);
    if (i > 30 && along(p) > -2 && along(p) < L + 2) worst = Math.max(worst, Math.abs(p.y - prev));
    prev = p.y;
  }
  assert.ok(along(p) > L, 'walked across');
  assert.ok(worst < 0.06, `soldier rises smoothly (worst ${worst.toFixed(3)} m in one tick)`);
  // and a jeep: its hull height changes smoothly too
  const v = createVehicle(0, VT.JEEP, 0, sx, m.groundAt(sx, sz, 50), sz, yaw);
  worst = 0; prev = v.y;
  for (let i = 0; i < 60 * 20 && along(v) < L + 3; i++) {
    stepVehicle(v, { buttons: 0, mx: 0, mz: 1, yaw, pitch: 0 }, m, 1 / 60, { wet: 0 }, newVehEvent());
    if (i > 60 && along(v) > -2 && along(v) < L + 2) worst = Math.max(worst, Math.abs(v.y - prev));
    prev = v.y;
  }
  assert.ok(along(v) > L, 'drove across');
  assert.ok(worst < 0.08, `jeep rides smoothly (worst ${worst.toFixed(3)} m in one tick)`);
});

test('a jeep bursts through a low sandbag wall instead of stopping dead', async () => {
  const { createVehicle, stepVehicle, VT, newVehEvent } = await import('../shared/vehicles.js');
  const { KIND } = await import('../shared/map.js');
  const m = createMap(1337);
  // a destructible, low bag segment with open, flat-ish ground on its long side
  const b = m.boxes.find((q) => q.kind === KIND.SANDBAG && q.destructible && q.max[1] - q.min[1] < 1.2 && Math.max(q.max[0] - q.min[0], q.max[2] - q.min[2]) > 0.8);
  assert.ok(b, 'map has a low sandbag wall');
  const cx = (b.min[0] + b.max[0]) / 2, cz = (b.min[2] + b.max[2]) / 2, alongX = b.max[0] - b.min[0] > b.max[2] - b.min[2];
  let hit = false, best = 0;
  for (const sgn of [1, -1]) {   // approach across the wall, from whichever side works
    if (hit) break;
    const sx = alongX ? cx : cx + sgn * 7, sz = alongX ? cz + sgn * 7 : cz, yaw = alongX ? (sgn > 0 ? 0 : Math.PI) : (sgn > 0 ? Math.PI / 2 : -Math.PI / 2);
    const v = createVehicle(0, VT.JEEP, 0, sx, m.groundAt(sx, sz, 50), sz, yaw);
    for (let i = 0; i < 60 * 3 && !hit; i++) {
      const ev = stepVehicle(v, { buttons: 0, mx: 0, mz: 1, yaw, pitch: 0 }, m, 1 / 60, { wet: 0 }, newVehEvent());
      if (ev.crush.includes(b.id)) { hit = true; best = Math.hypot(v.vx, v.vz); }
    }
  }
  assert.ok(hit, 'the jeep crushed the bag segment');
  assert.ok(best > 3, `and kept going (${best.toFixed(1)} m/s)`);
});

test('vehicles knock oil barrels flying and shove hay bales rolling, without stopping', async () => {
  const { createVehicle, stepVehicle, VT, newVehEvent } = await import('../shared/vehicles.js');
  const m = createMap(1337);
  for (const [type, what] of [[VT.JEEP, 'barrel'], [VT.TANK, 'barrel'], [VT.JEEP, 'hay'], [VT.TANK, 'hay']]) {
    const b = m.boxes.find((q) => q[what] && m.alive[q.id]);
    assert.ok(b, `the map has ${what}s`);
    const cx = (b.min[0] + b.max[0]) / 2, cz = (b.min[2] + b.max[2]) / 2;
    let hit = false, speedAt = 0, before = 0;
    for (const [ox, oz, yaw] of [[8, 0, Math.PI / 2], [-8, 0, -Math.PI / 2], [0, 8, 0], [0, -8, Math.PI]]) {
      if (hit) break;
      const v = createVehicle(0, type, 0, cx + ox, m.groundAt(cx + ox, cz + oz, 50), cz + oz, yaw);
      for (let i = 0; i < 60 * 3 && !hit; i++) {
        before = Math.hypot(v.vx, v.vz);
        const ev = stepVehicle(v, { buttons: 0, mx: 0, mz: 1, yaw, pitch: 0 }, m, 1 / 60, { wet: 0 }, newVehEvent());
        if (ev.crush.includes(b.id)) { hit = true; speedAt = Math.hypot(v.vx, v.vz); }
      }
    }
    assert.ok(hit, `the ${type === VT.TANK ? 'tank' : 'jeep'} hit the ${what}`);
    assert.ok(speedAt > before * (what === 'hay' ? 0.75 : 0.9), `and kept going (${before.toFixed(1)} -> ${speedAt.toFixed(1)} m/s)`);
  }
});

test('a helicopter on its skids stays put while the pilot looks around, and turns once lifting off', async () => {
  const { createVehicle, stepVehicle, VT, newVehEvent } = await import('../shared/vehicles.js');
  const { BTN } = await import('../shared/constants.js');
  const m = createMap(1337);
  const sp = m.vehicleSpawns.find((q) => q.type === VT.HELI);
  const v = createVehicle(0, VT.HELI, 0, sp.x, m.groundAt(sp.x, sp.z, 50), sp.z, sp.yaw), y0 = v.yaw;
  for (let i = 0; i < 90; i++) stepVehicle(v, { buttons: 0, mx: 0, mz: 0, yaw: y0 + Math.sin(i * 0.2) * 1.5, pitch: 0 }, m, 1 / 60, { wet: 0 }, newVehEvent());
  assert.equal(v.yaw, y0, 'heading unchanged on the ground');
  for (let i = 0; i < 60; i++) stepVehicle(v, { buttons: BTN.JUMP, mx: 0, mz: 0, yaw: y0 + 1.5, pitch: 0 }, m, 1 / 60, { wet: 0 }, newVehEvent());
  assert.ok(v.yaw - y0 > 1, 'turns toward the view lifting off');
});

test('ammo crates resupply only when reloading beside them', async () => {
  const { createPlayerState, stepPlayer } = await import('../shared/sim.js');
  const { BTN, WEAPONS, GRENADE } = await import('../shared/constants.js');
  const m = createMap(1337), a = m.ammo[0];
  const s = createPlayerState(); s.alive = 1; s.x = a.x + 1.2; s.z = a.z; s.y = m.heightAt(s.x, s.z); s.onGround = 1;
  s.mag[0] = 0; s.reserve[0] = 0; s.reserve[1] = 0; s.grenades = 0;
  const step = (buttons) => stepPlayer(s, { buttons, weapon: 0, yaw: 0, pitch: 0, mx: 0, mz: 0 }, m, 1 / 60);
  for (let i = 0; i < 60; i++) step(0);
  assert.equal(s.reserve[0], 0, 'standing next to the crate does nothing');
  assert.equal(s.grenades, 0);
  const ev = step(BTN.RELOAD);
  assert.ok(ev.resupplied, 'reload beside the crate resupplies');
  assert.equal(s.reserve[1], WEAPONS[1].reserve); assert.equal(s.grenades, GRENADE.count);
  assert.ok(s.reload > 0, 'and the empty rifle starts reloading at once');
  // away from any crate, reload only reloads
  s.x += 40; s.z += 40; s.y = m.heightAt(s.x, s.z); s.reserve[1] = 0;
  for (let i = 0; i < 200; i++) step(BTN.RELOAD);
  assert.equal(s.reserve[1], 0, 'no resupply away from crates');
});

test('parked vehicles stay put, even on a slope', async () => {
  const { VT } = await import('../shared/vehicles.js');
  const game = new Game({ maps, bots: 0, log: () => {} });
  const start = game.vehicles.map((v) => [v.x, v.z]);
  for (let i = 0; i < 60 * 20; i++) game.update();
  game.vehicles.forEach((v, i) => assert.ok(Math.hypot(v.x - start[i][0], v.z - start[i][1]) < 0.01, `vehicle ${i} crept`));
  const j = game.vehicles.find((v) => v.type === VT.JEEP);
  let spot = null;
  for (let x = -150; x < 150 && !spot; x += 3) for (let z = -150; z < 150 && !spot; z += 3) {
    const sl = Math.abs(game.map.heightAt(x + 2, z) - game.map.heightAt(x - 2, z)) / 4;
    if (sl > 0.12 && sl < 0.25 && game.map.heightAt(x, z) > 1 && !game.map.queryBoxes(x - 3, 0, z - 3, x + 3, 50, z + 3, []).length) spot = [x, z];
  }
  Object.assign(j, { x: spot[0], z: spot[1], y: game.map.heightAt(spot[0], spot[1]), yaw: Math.PI / 2, vx: 0, vz: 0, vy: 0 });
  for (let i = 0; i < 60 * 10; i++) game.update();
  assert.ok(Math.hypot(j.x - spot[0], j.z - spot[1]) < 0.05, 'jeep holds on a slope');
});

test('a helicopter destroyed in the air falls, crashes and stays on the ground', async () => {
  const { VT, VDEF } = await import('../shared/vehicles.js');
  const game = new Game({ maps, bots: 0, log: () => {} });
  const h = game.vehicles.find((v) => v.type === VT.HELI);
  h.y += 40; h.vx = 12; h.onGround = 0;
  const x0 = h.x;
  game.damageVehicle(h, VDEF[VT.HELI].hp * 2, null, 0, true);
  assert.ok(!h.alive);
  let crashed = false;
  for (let i = 0; i < 60 * 6; i++) { const n = game.map.craters.length; game.update(); if (game.map.craters.length > n) crashed = true; }
  const g = game.map.groundAt(h.x, h.z, h.y + 0.5);
  assert.ok(Math.abs(h.y - g) < 0.05, `wreck rests on the ground (y ${h.y.toFixed(2)}, ground ${g.toFixed(2)})`);
  assert.ok(h.x > x0 + 3, 'it keeps some of its momentum as it falls');
  assert.ok(crashed, 'it blows up on impact (crater)');
});

test('bridge railings stop a soldier walking off the side', async () => {
  const { createPlayerState, stepPlayer } = await import('../shared/sim.js');
  const m = createMap(1337);
  const br = m.bridges.reduce((a, b) => (b.deck.length > a.deck.length ? b : a));
  const d = m.boxes[br.deck[Math.floor(br.deck.length / 2)]];
  assert.ok(d.rails && d.rails.length === 2, 'each deck section has two railings');
  const cx = (d.min[0] + d.max[0]) / 2, cz = (d.min[2] + d.max[2]) / 2;
  const dx = br.b[0] - br.a[0], dz = br.b[1] - br.a[1], l = Math.hypot(dx, dz);
  for (const side of [-1, 1]) {
    const s = createPlayerState(); s.alive = 1; s.x = cx; s.z = cz; s.y = d.max[1];
    const nx = (-dz / l) * side, nz = (dx / l) * side;   // walk straight at the edge
    const yaw = Math.atan2(-nx, -nz);
    for (let i = 0; i < 180; i++) stepPlayer(s, { buttons: 0, weapon: 0, yaw, pitch: 0, mx: 0, mz: 1 }, m, 1 / 60);
    // still standing on the deck (the span slopes, and the rail can slide them along it onto a neighbouring section)
    const deck = m.groundAt(s.x, s.z, s.y + 0.1), terrain = m.heightAt(s.x, s.z);
    assert.ok(deck > terrain + 0.5 && Math.abs(s.y - deck) < 0.05, `stays on the deck walking ${side < 0 ? 'left' : 'right'} (y ${s.y.toFixed(2)}, deck ${deck.toFixed(2)}, ground ${terrain.toFixed(2)})`);
  }
});

test('driving through a fence smashes it and slows the vehicle; bullets pass, soldiers are stopped (or hop it)', async () => {
  const { createVehicle, stepVehicle, VT } = await import('../shared/vehicles.js');
  const { KIND } = await import('../shared/map.js');
  const m = createMap(1337);
  const fid = m.vehOnly[0], b = m.boxes[fid];
  assert.equal(b.kind, KIND.FENCE);
  const cx = (b.min[0] + b.max[0]) / 2, cz = (b.min[2] + b.max[2]) / 2;
  assert.equal(m.queryBoxes(cx - 0.2, b.min[1], cz - 0.2, cx + 0.2, b.max[1], cz + 0.2, []).some((o) => o.id === fid), false, 'not in the spatial hash');
  // a jeep driving straight at it from 8 m out at speed
  const v = createVehicle(0, VT.JEEP, 0, cx + 8, m.heightAt(cx + 8, cz), cz, Math.PI / 2);
  v.vx = -15; v.vz = 0;
  let crushed = false, before = 0, after = 0;
  for (let i = 0; i < 90 && !crushed; i++) {
    before = Math.hypot(v.vx, v.vz);
    const ev = stepVehicle(v, { buttons: 0, mx: 0, mz: 1, yaw: 0, pitch: 0 }, m, 1 / 60, { wet: 0 });
    if (ev.crush.includes(fid)) { crushed = true; after = Math.hypot(v.vx, v.vz); }
  }
  assert.ok(crushed, 'the jeep smashes the fence');
  assert.ok(after < before * 0.9, `and loses speed doing it (${before.toFixed(1)} -> ${after.toFixed(1)} m/s)`);
  // soldiers: walk square at a standing fence and stay on their side; a jump carries them over
  const { createPlayerState, stepPlayer } = await import('../shared/sim.js');
  const { BTN } = await import('../shared/constants.js');
  const m2 = createMap(1337);
  let f = null, nx = 0, nz = 0;
  const cross = (jump) => {
    const s = createPlayerState(); s.alive = 1; s.x = f.x + nx * 3; s.z = f.z + nz * 3; s.y = m2.heightAt(s.x, s.z); s.onGround = 1;
    const yaw = Math.atan2(nx, nz);   // facing -n: toward the fence
    for (let i = 0; i < 120; i++) stepPlayer(s, { buttons: jump && i === 22 ? BTN.JUMP : 0, mx: 0, mz: 1, yaw, pitch: 0, weapon: 0 }, m2, 1 / 60);
    return (s.x - f.x) * nx + (s.z - f.z) * nz;   // which side it ended on
  };
  // a fence on level ground with nothing else in the way either side (gone, a soldier walks straight through)
  for (const q of m2.fences) {
    if (!(Math.abs(m2.heightAt(q.x + q.uz * 3, q.z - q.ux * 3) - q.y) < 0.3 && Math.abs(m2.heightAt(q.x - q.uz * 3, q.z + q.ux * 3) - q.y) < 0.3)) continue;
    f = q; nx = q.uz; nz = -q.ux;
    m2.alive[q.boxId] = 0; const clear = cross(false) < 0; m2.alive[q.boxId] = 1;
    if (clear) break;
    f = null;
  }
  assert.ok(f, 'a fence on level ground');
  assert.ok(cross(false) > 0, 'walking: stopped by the fence');
  assert.ok(cross(true) < 0, 'jumping: over it');
  const hit = m2.raycast(f.x + nx * 3, f.y + 0.8, f.z + nz * 3, -nx, 0, -nz, 6);
  assert.ok(!hit.kind || hit.t > 3.2, 'bullets pass through the rails');
  m2.alive[f.boxId] = 0;
  assert.ok(cross(false) < 0, 'a smashed fence no longer stops anyone');
});

test('radio mast: two fundaments lost to explosives topple it; it lands as fixed cover and resets with the round', async () => {
  const { BOOM, KW, TICK_RATE } = await import('../shared/constants.js');
  const { TOWER, TOWER_TICKETS, damageBox } = await import('../shared/map.js');
  const g = new Game({ maps, level: 1337, bots: 0, log: () => {} });
  const t = g.map.towers[0];
  assert.ok(t, 'seed 1337 has its masts');
  assert.ok(g.map.dormant.every((id) => !g.map.alive[id]), 'fallen colliders start switched off');
  const foot = (k) => g.map.boxes[t.feet[k]];
  assert.equal(damageBox(g.map, t.feet[0], 1e6).length, 0, 'bullets and blows do nothing to a fundament');
  const rocket = (k) => { const b = foot(k); g.explode((b.min[0] + b.max[0]) / 2, b.max[1] - 0.3, (b.min[2] + b.max[2]) / 2, BOOM.ROCKET, 6.5, 120, 260, 4.2, -1, KW.LAUNCHER, [3.2, 0.8], 280); };
  assert.ok(t.team === 0 || t.team === 1, 'the mast belongs to a team');
  const own = t.team, foe = 1 - own;
  g.tickets[foe] = 200;
  const before = [...g.tickets];
  rocket(0);
  assert.equal(t.dir, -1, 'one fundament down: still standing');
  rocket(3);
  assert.ok(t.dir >= 0, 'two fundaments down: it falls');
  assert.equal(g.tickets[own], before[own] - TOWER_TICKETS.lost, 'its team loses tickets');
  assert.equal(g.tickets[foe], before[foe] + TOWER_TICKETS.gained, 'the other team gains');
  assert.ok(t.parts.every((id) => !g.map.alive[id]) && !t.landed);
  for (let i = 0; i < TOWER.fall * TICK_RATE + 2; i++) g.update();
  assert.ok(t.landed && t.fallen[t.dir].every((id) => g.map.alive[id]), 'landed: the fallen mast collides');
  assert.ok(t.fallen[t.dir].every((id) => !g.map.boxes[id].destructible), 'and cannot be destroyed or shoved');
  g.resetRound();
  const m = g.map.towers[0];
  assert.ok(m.dir === -1 && m.parts.every((id) => g.map.alive[id]) && g.map.dormant.every((id) => !g.map.alive[id]), 'new round: standing again');
});

test('bots give up their vehicle seats to real players', async () => {
  const { VT, VDEF } = await import('../shared/vehicles.js');
  const g = new Game({ maps, bots: 0, log: () => {} });
  const jeep = g.vehicles.find((v) => v.type === VT.JEEP);
  const seats = VDEF[VT.JEEP].seats.length;
  const bots = Array.from({ length: seats }, (_, i) => g.addPlayer('bot' + i, null, true));
  const human = g.addPlayer('human', 'tok'), enemy = g.addPlayer('enemy', 'tok2');
  for (const p of [...bots, human, enemy]) { p.team = jeep.team; g.spawn(p, 255); }
  enemy.team = 1 - jeep.team;
  const at = (p) => { p.s.x = jeep.x + 1.5; p.s.z = jeep.z; p.s.y = jeep.y; };
  for (const b of bots) { at(b); assert.ok(g.tryEnter(b), 'bot gets in'); }
  assert.ok(jeep.occ.slice(0, seats).every((o) => o >= 0), 'jeep full of bots');
  at(enemy);
  assert.equal(g.tryEnter(enemy), false, 'an enemy cannot take a seat from a bot');
  at(human);
  assert.ok(g.tryEnter(human), 'the player gets in');
  assert.equal(human.s.veh, jeep.id); assert.equal(human.s.seat, 0, 'and drives');
  const out = bots.filter((b) => b.s.veh < 0);
  assert.equal(out.length, 1, 'the displaced bot climbed out (no free seat)');
  // switching seats swaps places with the bot sitting there
  const before = jeep.occ[1];
  g.switchSeat(human);
  assert.equal(human.s.seat, 1); assert.equal(jeep.occ[0], before, 'the bot took the driver seat');
  assert.equal(g.players.get(before).s.seat, 0);
});

test('delta snapshots rebuild exactly and cut snapshot bandwidth', async () => {
  const { C, S, Reader, SnapshotBaselines, ackMessage } = await import('../shared/protocol.js');
  const g = new Game({ maps, bots: 16, log: () => {} });
  const baselines = new SnapshotBaselines(), pending = [];
  let full = 0, delta = 0, bytes = 0, fullBytes = 0, mismatches = 0, p = null;
  const ws = {
    open: true, bufferedAmount: 0, on() {}, close() {}, terminate() {},
    send(b) {
      if (b[0] !== S.SNAPSHOT && b[0] !== S.DELTA) return;
      if (b[0] === S.DELTA) delta++; else full++;
      const x = baselines.expand(b);
      assert.ok(x, 'every delta has its baseline');
      const sent = p.session.bodies.get(x.tick);
      if (sent.length !== x.full.length - 5 || sent.some((v, i) => v !== x.full[5 + i])) mismatches++;
      bytes += b.length; fullBytes += x.full.length;
      pending.push(x.tick);
      // confirm with a lag of three snapshots (~150 ms), as a real client over the network would
      if (pending.length > 3) { const r = new Reader(ackMessage(pending.shift())); r.u8(); g.onMessage(p, C.ACK, r); }
    },
  };
  p = g.attach(ws, 'tok', 'tester', '127.0.0.1');
  g.confirmMap(p, g.mapFile.hash);
  for (let i = 0; i < 60 * 20; i++) g.update();
  assert.equal(mismatches, 0, 'every rebuilt snapshot matches what the server sent, byte for byte');
  assert.ok(delta > full * 10, `nearly all snapshots go as deltas (${delta} deltas, ${full} full)`);
  assert.ok(bytes < fullBytes * 0.5, `snapshot bytes at least halved (${bytes} of ${fullBytes})`);
  // a client that lost its baselines confirms tick 0 and gets a full snapshot next
  const r = new Reader(ackMessage(0)); r.u8(); g.onMessage(p, C.ACK, r);
  const before = full;
  for (let i = 0; i < 3; i++) g.update();
  assert.ok(full > before, 'full snapshot after confirming tick 0');
});

test('barbed wire: soldiers wade through slowly and get cut; vehicles roll over it', async () => {
  const { createPlayerState, stepPlayer, inWire, WIRE } = await import('../shared/sim.js');
  const { createVehicle, stepVehicle, VT } = await import('../shared/vehicles.js');
  const m = createMap(1337);
  assert.ok(m.wires.length >= m.flags.length * 3, `wire around every flag (${m.wires.length} coils)`);
  const flatAt = (w) => [3, -3].every((k) => Math.abs(m.heightAt(w.x + w.uz * k, w.z - w.ux * k) - w.y) < 0.25);
  const w = m.wires.find(flatAt);
  assert.ok(w, 'a coil on level ground');
  const nx = w.uz, nz = -w.ux;   // across the coil
  // walk straight across from 3 m out: slowed inside, but through
  const s = createPlayerState(); s.alive = 1; s.x = w.x + nx * 3; s.z = w.z + nz * 3; s.y = m.heightAt(s.x, s.z); s.onGround = 1;
  const yaw = Math.atan2(nx, nz);
  let inside = 0, vIn = 0, vOut = 0, through = false;   // measured in this coil only (a run may have another behind it)
  for (let i = 0; i < 240; i++) {
    stepPlayer(s, { buttons: 0, mx: 0, mz: 1, yaw, pitch: 0, weapon: 0 }, m, 1 / 60);
    const v = Math.hypot(s.vx, s.vz);
    if (inWire(s, m)) { if (!through) { inside++; if (inside > 10) vIn = Math.max(vIn, v); } } else { if (inside) through = true; if (i < 20) vOut = Math.max(vOut, v); }
  }
  assert.ok(inside > 20, 'spent a while in the wire');
  assert.ok(vIn < vOut * WIRE.slow + 0.3, `slowed in the wire (${vIn.toFixed(2)} vs ${vOut.toFixed(2)} m/s)`);
  assert.ok((s.x - w.x) * nx + (s.z - w.z) * nz < -1, 'and out the other side');
  // the server cuts a soldier standing in it
  const g = new Game({ maps, seed: 1337, bots: 0, log: () => {} });
  const p = g.addPlayer('p', 'tok'); g.spawn(p, 255);
  const gw = g.map.wires.find((q) => q.x === w.x && q.z === w.z);
  p.s.x = gw.x; p.s.z = gw.z; p.s.y = g.map.heightAt(gw.x, gw.z); p.s.onGround = 1;
  const hp = p.health;
  for (let i = 0; i < 150; i++) { p.s.x = gw.x; p.s.z = gw.z; g.update(); }
  assert.ok(p.health < hp - 2 && p.alive, `cut, not killed (${hp} -> ${p.health})`);
  // a jeep has no collider to hit (a coil with a clear, level run across it: nothing else in the jeep's way)
  const runClear = (q) => {
    const ax = q.uz, az = -q.ux;
    for (let k = -6; k <= 9; k++) {
      const x = q.x + ax * k, z = q.z + az * k;
      if (Math.abs(m.heightAt(x, z) - q.y) > 0.6 || m.queryBoxes(x - 1.6, q.y, z - 1.6, x + 1.6, q.y + 2, z + 1.6, []).some((b) => m.alive[b.id] !== 0)) return false;
    }
    return true;
  };
  const wj = m.wires.find(runClear);
  assert.ok(wj, 'a coil with a clear run across it');
  const jx = wj.uz, jz = -wj.ux;
  const v = createVehicle(0, VT.JEEP, 0, wj.x + jx * 8, m.heightAt(wj.x + jx * 8, wj.z + jz * 8) + 0.5, wj.z + jz * 8, Math.atan2(jx, jz));
  for (let i = 0; i < 240; i++) stepVehicle(v, { buttons: 0, mx: 0, mz: 1, yaw: 0, pitch: 0 }, m, 1 / 60, { wet: 0 });   // 4 s: from a standstill
  assert.ok((v.x - wj.x) * jx + (v.z - wj.z) * jz < -2, 'the jeep drives over the wire');
});

test('doors: shut ones block, USE swings them, bots open them, ruins have none', async () => {
  const { BTN } = await import('../shared/constants.js');
  const { doorAt } = await import('../shared/map.js');
  const g = new Game({ maps, seed: 1337, bots: 0, log: () => {} });
  const m = g.map;
  assert.ok(m.doors.length > 4, `houses have doors (${m.doors.length})`);
  assert.ok(m.doors.every((d) => (m.buildings[d.building].cond ?? 1) !== 2), 'no doors on ruins');
  const d = m.doors.find((q) => !q.open);
  const p = g.addPlayer('p', 'tok'); g.spawn(p, 255);
  // stand outside the door, facing it
  const mid = (d.a0 + d.a1) / 2, ox = d.axis === 'x' ? 0 : -d.inward, oz = d.axis === 'x' ? -d.inward : 0;
  const cx = d.axis === 'x' ? mid : d.c, cz = d.axis === 'x' ? d.c : mid;
  const place = () => { p.s.x = cx + ox * 1.2; p.s.z = cz + oz * 1.2; p.s.y = d.y; p.s.vx = p.s.vz = 0; p.s.onGround = 1; };
  const yaw = Math.atan2(ox, oz);   // forward = -(ox, oz): toward the door
  place(); p.s.yaw = yaw;
  assert.equal(doorAt(m, p.s), d, 'the door in front is the one USE works');
  let seq = 0;
  const walk = (ticks, buttons = 0) => { for (let i = 0; i < ticks; i++) { p.inputs.push({ seq: ++seq, buttons, mx: 0, mz: 1, yaw, pitch: 0, weapon: 0, renderTick: g.tick }); g.update(); } };
  const inside = () => (p.s.x - cx) * -ox + (p.s.z - cz) * -oz;   // > 0: past the door, into the house
  walk(90);
  assert.ok(inside() < 0, 'a shut door stops you');
  place();
  p.inputs.push({ seq: ++seq, buttons: BTN.USE, mx: 0, mz: 0, yaw, pitch: 0, weapon: 0, renderTick: g.tick }); g.update();
  assert.ok(d.open && !m.alive[d.boxId], 'USE opens it');
  walk(90);
  assert.ok(inside() > 0.5, 'and you walk through');
  // can't shut it on someone standing in the doorway
  p.s.x = cx; p.s.z = cz; p.s.yaw = yaw;
  g.tryDoor(p);
  assert.ok(d.open, 'stays open while someone is in the way');
  place(); p.s.yaw = yaw; g.tryDoor(p);
  assert.ok(!d.open && m.alive[d.boxId], 'shuts once clear');
  // a bot walking up to it opens it
  const bot = g.addPlayer('bot', null, true); g.spawn(bot, 255);
  bot.s.x = cx + ox * 0.9; bot.s.z = cz + oz * 0.9; bot.s.y = d.y;
  g.botDoors();
  assert.ok(d.open, 'bots get doors opened for them');
  g.restartRound();
  assert.ok(m.doors.every((q) => !q.open), 'a new round starts with every door shut');
});

test('held flags are always spawn points (contested ones too); a lost one sends you to the nearest base we hold', () => {
  const g = new Game({ maps, seed: 1337, bots: 0, log: () => {} });
  const p = g.addPlayer('p', 'tok'), foe = g.addPlayer('foe', 'tok2');
  p.team = 0; foe.team = 1;
  g.flags.forEach((f) => { f.owner = 0; f.cap = -1; });
  const hq = g.map.hqs[0], far = g.map.flags.reduce((a, f) => (Math.hypot(f.x - hq.x, f.z - hq.z) > Math.hypot(a.x - hq.x, a.z - hq.z) ? f : a));
  g.spawn(foe, 255); foe.s.x = far.x; foe.s.z = far.z; foe.s.y = g.map.heightAt(far.x, far.z);
  assert.ok(g.contested(far.id), 'an enemy is on the flag');
  assert.ok(g.spawnPoints(0).some((q) => q.id === far.id), 'it is still a spawn point');
  g.spawn(p, far.id);
  assert.ok(Math.hypot(p.s.x - far.x, p.s.z - far.z) < 25, 'and we deploy there');
  // lost before we drop in: the nearest flag we still hold, not HQ
  g.flags[far.id].owner = 1;
  g.spawn(p, far.id);
  const open = g.spawnPoints(0), best = open.reduce((a, q) => (Math.hypot(q.x - far.x, q.z - far.z) < Math.hypot(a.x - far.x, a.z - far.z) ? q : a));
  assert.ok(Math.hypot(p.s.x - best.x, p.s.z - best.z) < 25, `deployed at the nearest held base (${best.id})`);
  assert.notEqual(best.id, 255, 'not HQ');
});

test('signposts stop soldiers; a vehicle knocks them down and then they are out of the way', async () => {
  const { createPlayerState, stepPlayer } = await import('../shared/sim.js');
  const { createVehicle, stepVehicle, VT } = await import('../shared/vehicles.js');
  const m = createMap(1337);
  assert.ok(m.posts.length > 0, `signposts at crossings (${m.posts.length})`);
  const flat = (q) => [[2, 0], [-2, 0], [0, 2], [0, -2]].every(([dx, dz]) => Math.abs(m.heightAt(q.x + dx, q.z + dz) - q.y) < 0.3);
  // a post with a clear, level run-up on one side along x (a crate or a fence beside a post would stop the jeep first)
  const runUp = (q, sx) => m.queryBoxes(Math.min(q.x + sx * 0.4, q.x + sx * 10), q.y - 0.5, q.z - 1.6, Math.max(q.x + sx * 0.4, q.x + sx * 10), q.y + 2.5, q.z + 1.6, []).every((b) => b.id === q.boxId)
    && Math.abs(m.heightAt(q.x + sx * 9, q.z) - q.y) < 0.6;
  let p = null, sx = 1;
  for (const q of m.posts) for (const d of [1, -1]) if (!p && flat(q) && runUp(q, d)) { p = q; sx = d; }
  for (const q of m.posts) for (const d of [1, -1]) if (!p && runUp(q, d)) { p = q; sx = d; }   // or on a slope
  assert.ok(p, 'a signpost with a clear run-up');
  const walk = () => {
    const s = createPlayerState(); s.alive = 1; s.x = p.x + 2 * sx; s.z = p.z; s.y = m.heightAt(s.x, s.z); s.onGround = 1;
    for (let i = 0; i < 90; i++) stepPlayer(s, { buttons: 0, mx: 0, mz: 1, yaw: sx * Math.PI / 2, pitch: 0, weapon: 0 }, m, 1 / 60);   // facing the post
    return (s.x - p.x) * sx;
  };
  const end = walk();
  assert.ok(end > 0.3 || Math.abs(m.heightAt(p.x, p.z) - p.y) > 0.3, `stopped at the post (ended ${end.toFixed(2)} m from it)`);
  // a jeep runs it down
  const v = createVehicle(0, VT.JEEP, 0, p.x + 9 * sx, m.heightAt(p.x + 9 * sx, p.z), p.z, sx * Math.PI / 2);
  v.vx = -12 * sx;
  let crushed = false;
  for (let i = 0; i < 90 && !crushed; i++) crushed = stepVehicle(v, { buttons: 0, mx: 0, mz: 1, yaw: 0, pitch: 0 }, m, 1 / 60, { wet: 0 }).crush.includes(p.boxId);
  assert.ok(crushed, 'the jeep knocks the sign down');
  m.alive[p.boxId] = 0;   // the server destroys the collider
  assert.ok(walk() < -0.5, 'and soldiers walk on past where it stood');
});

test('a helicopter set down on a roof sits on it, on the ground (rotors stop)', async () => {
  const { createVehicle, stepVehicle, VT } = await import('../shared/vehicles.js');
  const m = createMap(1337);
  const houses = m.buildings.filter((b) => b.cond === 0);
  assert.ok(houses.length, 'a kept-up house');
  for (const b of houses) {
    const cx = (b.x0 + b.x1) / 2 + 0.3, cz = (b.z0 + b.z1) / 2 - 0.4;   // off the roof tiles' seams
    const v = createVehicle(0, VT.HELI, 0, cx, b.y0 + 25, cz, 0);
    for (let i = 0; i < 600; i++) stepVehicle(v, null, m, 1 / 60, { wet: 0 });
    const top = Math.max(...m.queryBoxes(v.x - 0.01, b.y0, v.z - 0.01, v.x + 0.01, b.y0 + 30, v.z + 0.01, []).map((q) => q.max[1]));
    assert.ok(v.onGround, `on the ground on the roof of the house at ${cx.toFixed(0)}, ${cz.toFixed(0)}`);
    assert.ok(Math.abs(v.y - top) < 0.05, `skids on the roof (${v.y.toFixed(2)} vs ${top.toFixed(2)})`);
  }
});

test('a house left on one corner drops what is above it; one lost wall it carries', async () => {
  const { destroyBox, settleStructures, resetMap } = await import('../shared/map.js');
  const m = createMap(1337);
  const houses = m.buildings.filter((b) => b.cond !== 2 && (b.storeys || 1) >= 2);
  assert.ok(houses.length, 'a two-storey house');
  for (const b of houses) {
    const ground = b.wallIds.filter((id) => m.boxes[id].min[1] < b.y0 + 2.5);
    const up = [...b.wallIds, ...(b.roofIds || []), ...(b.slabIds || [])].filter((id) => m.boxes[id].min[1] >= b.y0 + 2.5 && !m.boxes[id].flue);
    // one ground-floor wall face gone: the rest carries the storey above
    for (const id of ground) if (m.boxes[id].max[2] <= b.z0 + 0.6) destroyBox(m, id, []);
    settleStructures(m, []);
    assert.ok(up.filter((id) => m.alive[id]).length > up.length * 0.8, `house ${b.id} stands on three walls`);
    resetMap(m);
    // only one corner left: the storey above comes down
    for (const id of ground) { const w = m.boxes[id]; if (Math.hypot((w.min[0] + w.max[0]) / 2 - b.x0, (w.min[2] + w.max[2]) / 2 - b.z0) > 2.6) destroyBox(m, id, []); }
    settleStructures(m, []);
    assert.equal(up.filter((id) => m.alive[id]).length, 0, `house ${b.id} can't stand on one corner`);
    resetMap(m);
  }
});

test('a bot near the enemy mast with rockets goes for a fundament; under fire it lets the mast be', async () => {
  const { TICK_RATE } = await import('../shared/constants.js');
  const g = new Game({ maps, bots: 1, seed: 1337, log: () => {} });
  const bot = [...g.players.values()].find((p) => p.bot);
  for (let i = 0; i < TICK_RATE * 3 && !bot.alive; i++) g.update();
  assert.ok(bot.alive, 'the bot spawned');
  const ti = g.map.towers.findIndex((t) => t.team !== bot.team), t = g.map.towers[ti];
  const feet = () => g.map.boxes.filter((b) => b.tower === ti && b.foot !== undefined && g.map.alive[b.id]).length;
  const before = feet();
  // stand it in the open 24 m from the mast with a clear shot at the fundament it will pick, the nearest (it doesn't
  // path round props: that's not what's tested here), rockets loaded, and let it think
  const feetBoxes = g.map.boxes.filter((b) => b.tower === ti && b.foot !== undefined);
  const sees = (x, y, z) => {
    const mid = (b) => [(b.min[0] + b.max[0]) / 2, b.max[1] - 0.25, (b.min[2] + b.max[2]) / 2];
    const b = feetBoxes.reduce((p, q) => (Math.hypot(mid(q)[0] - x, mid(q)[2] - z) < Math.hypot(mid(p)[0] - x, mid(p)[2] - z) ? q : p));
    const [fx, fy, fz] = mid(b), dx = fx - x, dy = fy - y, dz = fz - z, l = Math.hypot(dx, dy, dz), hit = g.map.raycast(x, y, z, dx / l, dy / l, dz / l, l + 1, true);
    return hit.box ? hit.box.id === b.id : hit.t >= l - 0.6;
  };
  let placed = false;
  for (let a = 0; a < 6.28 && !placed; a += 0.4) {
    const x = t.x + Math.cos(a) * 24, z = t.z + Math.sin(a) * 24, y = g.map.heightAt(x, z);
    if (y < 1 || g.map.queryBoxes(x - 1, y, z - 1, x + 1, y + 2, z + 1, []).length || !sees(x, y + 1.6, z)) continue;
    Object.assign(bot.s, { x, y, z, vx: 0, vy: 0, vz: 0 }); placed = true;
  }
  assert.ok(placed, 'room to stand near the mast');
  bot.s.mag[1] = 1; bot.s.reserve[1] = 1; bot.bot.wantVeh = null;   // not still heading for a vehicle at its spawn
  bot.bot.skill = 0.8;   // a steady shot: a poor one may miss with both rockets, which is fine in a game but not here
  bot.bot.mastChance = 1;   // it goes for the mast at its first chance rather than on a roll
  assert.equal(bot.bot.tryMast(), false, 'not in a round’s first minutes (BOT_MAST)');
  g.battleTick = g.tick - TICK_RATE * 600;   // (ten minutes in)
  let tried = false;
  const shots = [];
  for (let i = 0; i < TICK_RATE * 40 && feet() === before; i++) { const r = bot.s.mag[1] + bot.s.reserve[1]; g.update(); tried ||= !!bot.bot.mast; if (bot.s.mag[1] + bot.s.reserve[1] < r) shots.push(i); }
  assert.ok(tried, 'it went for the mast');
  assert.ok(feet() < before, `and brought a fundament down (rockets fired: ${shots.length})`);
  // shot at: the mast drops down its list for a while
  g.mastNextTry = []; g.mastClaims = [];
  bot.bot.mast = null; bot.bot.tryMast();
  const enemy = { s: { x: bot.s.x + 20, y: bot.s.y, z: bot.s.z } };
  bot.bot.underFire(enemy);
  assert.equal(bot.bot.mast, null, 'under fire it drops the attempt');
  assert.equal(bot.bot.tryMast(), false, 'and leaves masts be for a while');
});

test('a falling mast kills whoever it lands on, and the kill is the mast\'s', async () => {
  const { BOOM, KW, TICK_RATE } = await import('../shared/constants.js');
  const { TOWER, towerDirVec } = await import('../shared/map.js');
  const g = new Game({ maps, level: 1337, bots: 0, log: () => {} });
  const t = g.map.towers[0];
  const p = g.addPlayer('p', 'tok'); g.spawn(p, 255);
  const kills = [];
  const kill = g.kill.bind(g);
  g.kill = (victim, attacker, weapon, ...rest) => { kills.push({ victim, attacker, weapon }); return kill(victim, attacker, weapon, ...rest); };
  const rocket = (k) => { const b = g.map.boxes[t.feet[k]]; g.explode((b.min[0] + b.max[0]) / 2, b.max[1] - 0.3, (b.min[2] + b.max[2]) / 2, BOOM.ROCKET, 6.5, 120, 260, 4.2, -1, KW.LAUNCHER, [3.2, 0.8], 280); };
  rocket(0); rocket(3);
  assert.ok(t.dir >= 0, 'it falls');
  // stand the player where the mast comes down, halfway along it
  const [dx, dz] = towerDirVec(t.dir), x = t.x + dx * TOWER.height * 0.5, z = t.z + dz * TOWER.height * 0.5;
  Object.assign(p.s, { x, y: g.map.heightAt(x, z), z, vx: 0, vy: 0, vz: 0 });
  for (let i = 0; i < TOWER.fall * TICK_RATE + 2 && p.alive; i++) { g.update(); if (p.alive) Object.assign(p.s, { x, z, y: Math.max(p.s.y, g.map.heightAt(x, z)) }); }
  assert.ok(!p.alive, 'crushed');
  const k = kills.find((e) => e.victim === p);
  assert.equal(k?.weapon, KW.MAST, 'killed by the mast');
});

test('a flag is taken on the ground: a helicopter on it captures nothing', async () => {
  const { TICK_RATE } = await import('../shared/constants.js');
  const { VT } = await import('../shared/vehicles.js');
  const g = new Game({ maps, seed: 1337, bots: 0, log: () => {} });
  const p = g.addPlayer('p', 'tok'); g.spawn(p, 255);
  const i = g.flags.findIndex((fs) => fs.owner === -1), f = g.map.flags[i];
  assert.ok(i >= 0, 'a neutral flag');
  const heli = g.vehicles.find((v) => v.type === VT.HELI);
  // the helicopter set down on the flag square, the player at the controls
  Object.assign(heli, { x: f.x + 4, z: f.z, y: f.y, vx: 0, vy: 0, vz: 0 });
  heli.occ[0] = p.id; Object.assign(p.s, { veh: heli.id, seat: 0, x: heli.x, y: heli.y, z: heli.z });
  for (let k = 0; k < TICK_RATE * 3; k++) g.update();
  assert.equal(g.flags[i].cap, 0, 'no capture from the helicopter');
  assert.equal(g.contested(i), false, 'nor does it contest the flag');
  // out and on foot: the capture starts
  heli.occ[0] = -1; Object.assign(p.s, { veh: -1, seat: 0, x: f.x + 4, z: f.z, y: g.map.heightAt(f.x + 4, f.z) });
  for (let k = 0; k < TICK_RATE * 3; k++) { g.update(); p.s.x = f.x + 4; p.s.z = f.z; }
  assert.notEqual(g.flags[i].cap, 0, 'on foot it captures');
});

test('a bot shot at hides, then turns on whoever shot it before anyone else', async () => {
  const { TICK_RATE } = await import('../shared/constants.js');
  const g = new Game({ maps, seed: 1337, bots: 1, log: () => {} });
  const bot = [...g.players.values()].find((p) => p.bot);
  for (let i = 0; i < TICK_RATE * 3 && !bot.alive; i++) g.update();
  bot.bot.wantVeh = null;
  // an open spot, the bot facing north; one enemy in front of it, the shooter behind it
  let at = null;
  for (let x = -120; x <= 120 && !at; x += 8) for (let z = -120; z <= 120 && !at; z += 8) {
    const y = g.map.heightAt(x, z), clear = (dx, dz) => g.map.visible(x, y + 1.6, z, x + dx, g.map.heightAt(x + dx, z + dz) + 1.3, z + dz);
    if (y > 2 && clear(0, -25) && clear(0, 25) && !g.map.queryBoxes(x - 2, y, z - 27, x + 2, y + 3, z + 27, []).length) at = [x, y, z];
  }
  assert.ok(at, 'open ground');
  const enemyTeam = 1 - bot.team;
  const front = g.addPlayer('front', 't1'), shooter = g.addPlayer('shooter', 't2');
  for (const o of [front, shooter]) { o.team = enemyTeam; g.spawn(o, 255); }
  Object.assign(bot.s, { x: at[0], y: at[1], z: at[2], yaw: 0 }); bot.bot.yaw = 0;   // yaw 0 looks toward -z
  Object.assign(front.s, { x: at[0], y: g.map.heightAt(at[0], at[2] - 25), z: at[2] - 25 });
  Object.assign(shooter.s, { x: at[0], y: g.map.heightAt(at[0], at[2] + 25), z: at[2] + 25 });
  bot.bot.scan();
  assert.equal(bot.bot.target, front, 'before: it picks the one it can see in front');
  bot.bot.underFire(shooter);
  assert.ok(g.tick < bot.bot.suppressedUntil, 'shot at: it breaks off for cover first');
  bot.bot.scan();
  assert.equal(bot.bot.target, shooter, 'and the shooter is its target, though behind it');
});

test('a captured vehicle changes side but keeps its make (model and paint)', async () => {
  const { VT } = await import('../shared/vehicles.js');
  const g = new Game({ maps, seed: 1337, bots: 0, log: () => {} });
  const heli = g.vehicles.find((v) => v.type === VT.HELI && v.team === 0);
  assert.ok(heli && heli.make === 0, 'a team 0 helicopter, made by team 0');
  const p = g.addPlayer('thief', 'tok'); p.team = 1; g.spawn(p, 255);
  Object.assign(p.s, { x: heli.x + 2, y: heli.y, z: heli.z });
  g.tryEnter(p);
  assert.equal(p.s.veh, heli.id, 'in the enemy helicopter');
  assert.equal(heli.team, 1, 'it fights for its crew now');
  assert.equal(heli.make, 0, 'but stays the model it was built as');
});

test('a blast shoves a container (it is never destroyed); clients move it to the same place; a reset puts it back', async () => {
  const { BOOM, KW, GRENADE } = await import('../shared/constants.js');
  const g = new Game({ maps, seed: 1337, bots: 0, log: () => {} });
  const b = g.map.boxes.find((q) => q.shove);
  assert.ok(b, 'a container on the map');
  const x0 = b.min[0], z0 = b.min[2], cx = (b.min[0] + b.max[0]) / 2, cz = (b.min[2] + b.max[2]) / 2;
  const hz = (b.max[2] - b.min[2]) / 2, hx = (b.max[0] - b.min[0]) / 2;
  // a rocket against one side: try each side until one has room to slide
  let moved = 0;
  for (const [ox, oz] of [[-(hx + 0.3), 0], [hx + 0.3, 0], [0, -(hz + 0.3)], [0, hz + 0.3]]) {
    g.explode(cx + ox, b.min[1] + 1, cz + oz, BOOM.ROCKET, 4, 100, 400, 3, -1, KW.ROCKET);
    moved = Math.hypot(b.min[0] - x0, b.min[2] - z0);
    if (moved > 0.5) break;
  }
  assert.ok(moved > 0.5, `shoved ${moved.toFixed(2)} m`);
  assert.ok(g.map.alive[b.id], 'and still there');
  assert.equal(b.min[0] * 64, Math.round(b.min[0] * 64), 'at wire precision');
  assert.ok(g.map.queryBoxes(b.min[0] + 0.1, b.min[1] + 0.5, b.min[2] + 0.1, b.max[0] - 0.1, b.max[1] - 0.1, b.max[2] - 0.1, []).includes(b), 'its collider moved with it');
  // a client that applies the same move ends up with the same box
  const m = createMap(1337); m.moveBox(b.id, b.min[0], b.min[1], b.min[2]);
  assert.deepEqual(m.boxes[b.id].max, b.max);
  const { resetMap } = await import('../shared/map.js');
  resetMap(g.map);
  assert.equal(b.min[0], x0, 'a new round puts it back');
  void GRENADE;
});

test('a tank snaps a telephone pole; a jeep stops against it', async () => {
  const { createVehicle, stepVehicle, VT, VDEF } = await import('../shared/vehicles.js');
  const m = createMap(1337);
  const p = m.props.find((q) => q.t === 'tpole' && Math.abs(m.heightAt(q.x + 6, q.z) - q.y) < 0.6 && !m.queryBoxes(q.x + 0.5, q.y + 0.5, q.z - 2, q.x + 9, q.y + 2, q.z + 2, []).length);
  assert.ok(p, 'a pole with open ground beside it');
  for (const [type, snaps] of [[VT.TANK, true], [VT.JEEP, false]]) {
    const mm = createMap(1337), v = createVehicle(0, type, 0, p.x + 8, mm.heightAt(p.x + 8, p.z) + 0.05, p.z, Math.PI / 2);   // facing -x, at the pole
    const ev = { fired: -1, seat: 0, crush: [], impact: 0 };
    for (let i = 0; i < 60 * 4; i++) stepVehicle(v, { buttons: 0, mx: 0, mz: 1, yaw: 0, pitch: 0 }, mm, 1 / 60, { wet: 0 }, ev);
    assert.equal(ev.crush.includes(p.boxId), snaps, `${VDEF[type].name} ${snaps ? 'snaps' : 'stops at'} the pole`);
  }
});

test('lying in long grass hides you from bots; standing in it does not', async () => {
  const { grassCover } = await import('../shared/grass.js');
  const g = new Game({ maps, seed: 1337, bots: 1, log: () => {} });
  const m = g.map;
  // a spot in long grass, open ground around it
  let spot = null;
  for (let i = 0; i < 4000 && !spot; i++) {
    const x = (Math.sin(i * 12.9898) * 0.5) * 300, z = (Math.cos(i * 78.233) * 0.5) * 300;
    if (grassCover(m, x, z) > 0.75) spot = [x, z];
  }
  assert.ok(spot, 'long grass somewhere on the map');
  const bot = [...g.players.values()].find((p) => p.bot);
  const me = g.addPlayer('me', 'tok'); g.spawn(me, 255);
  for (let i = 0; i < 120 && !(bot.alive && me.alive); i++) g.update();
  const [x, z] = spot, y = m.heightAt(x, z);
  // the bot 35 m off, on a line of sight it has to the standing soldier, facing them
  let placed = false;
  for (let a = 0; a < 6.28 && !placed; a += 0.2) {
    const bx = x + Math.cos(a) * 35, bz = z + Math.sin(a) * 35, by = m.heightAt(bx, bz);
    if (by < 1 || !m.visible(bx, by + 1.6, bz, x, y + 0.35, z) || m.queryBoxes(bx - 0.5, by, bz - 0.5, bx + 0.5, by + 2, bz + 0.5, []).length) continue;
    Object.assign(bot.s, { x: bx, y: by, z: bz }); bot.bot.yaw = Math.atan2(-(x - bx), -(z - bz)); placed = true;
  }
  assert.ok(placed, 'somewhere for the bot to stand');
  Object.assign(me.s, { x, y, z, vx: 0, vz: 0, prone: 0, crouch: 0 }); me.lastFireTick = -9999;
  bot.bot.skill = 0.8;
  bot.bot.scan();
  assert.equal(bot.bot.target, me, 'standing: seen');
  bot.bot.target = null;
  me.s.prone = 1; me._concTick = -1;   // (the cover is worked out once a tick)
  bot.bot.scan();
  assert.equal(bot.bot.target, null, `prone in grass (cover ${grassCover(m, x, z).toFixed(2)}): not seen at 35 m`);
});

test('no grass hides a soldier in a house, nor on anything over the ground; in a roofless ruin without a floor it does', async () => {
  const { grassCover, concealment } = await import('../shared/grass.js');
  let turned = 0, bare = 0, ruins = 0, hid = 0;
  for (const seed of [1337, 28, 99]) {
    const m = createMap(seed), was = { ...m, buildings: [] }, prone = (x, y, z) => ({ x, y, z, vx: 0, vz: 0, prone: 1, crouch: 0, veh: -1 });
    for (const b of m.buildings) {
      const f = b.fr === undefined ? null : m.frames[b.fr], ruin = b.floorId === undefined && b.cond === 2;
      if (f) turned++; if (ruin) ruins++; else if (b.floorId === undefined) bare++;
      for (let i = 1; i < 6; i++) for (let j = 1; j < 6; j++) {
        const u = b.x0 + (b.x1 - b.x0) * i / 6, v = b.z0 + (b.z1 - b.z0) * j / 6, x = f ? f.ox + f.c * u - f.s * v : u, z = f ? f.oz + f.s * u + f.c * v : v, y = m.heightAt(x, z), open = concealment(was, prone(x, y, z));
        if (open > 0.2) hid++;
        assert.equal(concealment(m, prone(x, y, z)), ruin ? open : 0, `seed ${seed}, house ${b.id}`);
      }
    }
    let x = 0, z = 0; for (let i = 0; i < 4000 && !(grassCover(m, x, z) > 0.6); i++) { x = Math.sin(i * 12.9898) * 150; z = Math.cos(i * 78.233) * 150; }
    if (grassCover(m, x, z) > 0.6) { const y = m.heightAt(x, z); assert.ok(concealment(m, prone(x, y, z)) > 0.5); assert.equal(concealment(m, prone(x, y + 3, z)), 0, 'on something 3 m up'); }
  }
  assert.ok(turned && bare && ruins && hid > 50, `${turned} turned, ${bare} without a floor, ${ruins} ruins, ${hid} spots that had counted as grass`);
});

test('three-storey houses: kept up, two flights one after the other take you to the top floor', async () => {
  const { createPlayerState, stepPlayer } = await import('../shared/sim.js');
  let tried = 0;
  for (const seed of [1337, 7, 42]) {
    const m = createMap(seed);
    for (const b of m.buildings.filter((q) => q.storeys === 3)) {
      assert.equal(b.cond, 0, 'always a kept-up house');
      assert.ok(b.stair2 && b.stairIds.length === 14 && b.rooms.some((r) => r.floor === 2), 'a second flight and a top floor');
      const st = b.stair, ax = st.along === "x", vm = (st.vWall + st.vOpen) / 2, u = st.s0 - st.up * 0.45, f = b.fr === undefined ? null : m.frames[b.fr];
      const s = createPlayerState(); s.alive = 1;
      const lx = ax ? u : vm, lz = ax ? vm : u, ldx = ax ? st.up : 0, ldz = ax ? 0 : st.up;   // (a turned house: its stairs in its frame)
      s.x = f ? f.ox + f.c * lx - f.s * lz : lx; s.z = f ? f.oz + f.s * lx + f.c * lz : lz; s.y = b.y0 + 0.05;
      const wdx = f ? f.c * ldx - f.s * ldz : ldx, wdz = f ? f.s * ldx + f.c * ldz : ldz;
      const yaw = Math.atan2(-wdx, -wdz);
      for (let i = 0; i < 60 * 8; i++) stepPlayer(s, { buttons: 0, weapon: 0, yaw, pitch: 0, mx: 0, mz: 1 }, m, 1 / 60);
      assert.ok(s.y > b.y0 + 6.5, `house ${b.id}: up both flights (${(s.y - b.y0).toFixed(2)} m above the ground floor)`);
      tried++;
    }
  }
  assert.ok(tried >= 2, 'some three-storey houses');
});

test('map generation is unchanged by refactors: fingerprints of known maps', async () => {
  const { fingerprint } = await import('./fingerprint.js');
  // countryside maps as of the biome groundwork; refresh (node test/fingerprint.js) only for an intended change
  const GOLDEN = { 1337: '987b6e36', '42@countryside': '41e0e57a', 7: '7943a129', '99@countryside': '3800a42a', 2024: 'f9f88644' };   // (last for the garden walls, shared/gen/yards.js: with { walled: false } they're still the ones before; before that for the settlements' rows, inns and workshops, shared/gen/kinds.js, and furniture between joined houses; before that for fences, foxholes, tank traps and wire kept out of the woods and off the roads, test/placing.test.js; before that refreshed for a jeep at every flag, FLAG_JEEP; 2024: a railway along the front, shared/map.js RAIL - refreshed for its bed graded clear of the land and a curve required, then for its bed filled by the shore and a deck wherever the ground still falls away under it. Refreshed for seeded shapes - 1337 kept classic - and then for the land beyond the combat area: the edge hills off the finished ground, the skirt, shared/skirt.js; then for the signature props on seeded levels; then for power lines joined to the nearest pole, ended with guy wires)
  for (const [k, v] of Object.entries(GOLDEN)) assert.equal(fingerprint(/^\d+$/.test(k) ? Number(k) : k), v, `map ${k}`);
  // houses are joined up (shared/gen/joined.js) and the trenches, shell holes and rock laid (digin.js) over the finished map: without them it's as it always was
  const BARE = { '42@countryside': 'babe3ba2', 7: 'f57fc4f8', '99@countryside': 'a68f759c', 2024: '33c5f2b2' };
  for (const [k, v] of Object.entries(BARE)) assert.equal(fingerprint(/^\d+$/.test(k) ? Number(k) : k, { dug: false }), v, `map ${k} without them`);
});

test('biomes: every generated level has one from its seed (only built ones are picked); the map carries it', async () => {
  const { BIOMES, biomeOf, biome } = await import('../shared/biomes.js');
  for (const seed of [1, 42, 1337, 99999, 4000000000]) {
    const k = biomeOf(seed);
    assert.equal(k, biomeOf(seed), 'the same seed, the same biome');
    assert.ok(BIOMES[k] && BIOMES[k].weight > 0 && !BIOMES[k].planned, `${seed}: a built biome (${k})`);
  }
  assert.equal(biome('reserved').key, 'countryside', 'a planned biome falls back to the countryside until it is built');
  assert.equal(createMap(1337).biome, 'countryside');
});

test('a bridge high over a gorge stands on struts raking out to its walls, not on piers from the floor', async () => {
  const { supportCosts, settleStructures, destroyBox } = await import('../shared/map.js'), { STRUT } = await import('../shared/gen/roads.js');
  const m = createMap(levelDefinition('21'));   // (alpine summer: a 75 m span 72 m over the gorge's floor)
  const br = m.bridges.reduce((a, b) => (Math.max(...a.tops) > Math.max(...b.tops) ? a : b));
  assert.ok(br.piers.length > 0 && br.piers.every((id) => m.boxes[id].strut), 'every support of the high bridge is a strut');
  const struts = new Map();
  for (const id of br.piers) { const k = m.boxes[id].k; (struts.get(k) || struts.set(k, []).get(k)).push(id); }
  for (const ids of struts.values()) {
    const top = m.boxes[ids.find((id) => m.boxes[id].strutTop)], foot = m.boxes[ids.find((id) => m.boxes[id].strutFoot)];
    assert.ok(top && foot, 'a strut has a top and a foot');
    const [tx, ty, tz] = top.strut, [fx, fy, fz] = foot.strut.slice(3), floor = m.heightAt(tx, tz), h = ty - floor;
    const lean = (Math.atan2(Math.hypot(fx - tx, fz - tz), ty - fy) * 180) / Math.PI;
    assert.ok(lean >= 29 && lean <= 56, `it rakes at ${lean.toFixed(0)} degrees`);
    assert.ok(fy >= floor + STRUT.wall * h - 0.01 && m.heightAt(fx, fz) >= fy - 0.05 && m.heightAt(foot.strut[0], foot.strut[2]) < foot.strut[1], 'its foot is where it meets the wall, up off the floor');
    assert.ok(br.deck.some((d) => Math.abs(m.boxes[d].min[1] - top.max[1]) < 0.01), 'the deck rests on its top');
  }
  const cost = supportCosts(m);
  assert.ok([...br.piers, ...br.deck].every((id) => cost[id] < 255), 'struts and deck all stand at load');
  // knock out the middle of the longest strut: what's above it and the deck it carries come down, nothing else
  const longest = [...struts.values()].sort((a, b) => b.length - a.length)[0], hit = longest[Math.floor(longest.length / 2)];
  const out = []; out.fell = new Set();
  destroyBox(m, hit, out); settleStructures(m, out);
  assert.deepEqual(longest.filter((id) => !m.alive[id]), longest.slice(0, longest.indexOf(hit) + 1), 'the strut above the hit falls, below it stands');
  assert.deepEqual(br.deck.filter((id) => !m.alive[id]), m.boxes[hit].carries, 'the deck sections it carried fall');
});

test('alpine: the gorge bridges\' tracks are graded down from the rims (no track straight up a cliff)', () => {
  const m = createMap(seededLevel('18', 18, 'alpineWinter', 600, true));   // South Gate's land as it was (classic): a bridge over a slot gorge ~60 m deep, rims far above the valley
  const gorge = m.roads.filter((r) => r.from === 'gorge');
  assert.equal(gorge.reduce((s, r) => s + r.bridges.length, 0), 3, 'its three gorge bridges are kept');
  assert.ok(gorge.some((r) => r.bridges.some((b) => b.edge[0] > 45)), 'the high one among them');
  for (const r of gorge) {
    const onSpan = (i) => r.spans.some(([a, b]) => i > a && i <= b);
    for (let i = 1; i < r.pts.length; i++) {
      if (onSpan(i)) continue;
      const [x0, z0] = r.pts[i - 1], [x1, z1] = r.pts[i], d = Math.hypot(x1 - x0, z1 - z0);
      if (d < 0.5) continue;
      const g = Math.abs(m.heightAt(x1, z1) - m.heightAt(x0, z0)) / d;
      assert.ok(g < 0.4, `gorge track at ${x1.toFixed(0)},${z1.toFixed(0)}: ${(g * 100).toFixed(0)}% (was up to 300%)`);
    }
  }
});

test('alpine: a graded track runs from a road up to each team\'s mast on its summit', () => {
  const m = createMap(18);
  const tracks = m.roads.filter((r) => r.from === 'summit');
  for (const t of m.towers) {
    const r = tracks.find((q) => Math.hypot(q.pts[0][0] - t.x, q.pts[0][1] - t.z) < 35);
    assert.ok(r, `a track up to team ${t.team}'s mast`);
    let L = 0, steep = 0;
    for (let i = 1; i < r.pts.length; i++) {
      const [x0, z0] = r.pts[i - 1], [x1, z1] = r.pts[i], d = Math.hypot(x1 - x0, z1 - z0);
      L += d; if (Math.abs(m.heightAt(x1, z1) - m.heightAt(x0, z0)) / d > 0.25) steep += d;
    }
    assert.ok(steep < L * 0.1, `team ${t.team}'s track: ${steep.toFixed(0)} of ${L.toFixed(0)} m steeper than 25%`);
  }
  assert.equal(m.cableLines.length, 2, 'both cable cars still stand');
});

test('alpine winter: a valley between mountains, flags on its floor, a cable car, snow that slows vehicles off the roads', async () => {
  const { supportCosts } = await import('../shared/map.js');
  const { createVehicle, stepVehicle, VT } = await import('../shared/vehicles.js');
  for (const lvl of ['1337@alpineWinter', '42@alpineWinter']) {
    const m = createMap(lvl);
    assert.equal(m.biome, 'alpineWinter');
    const cost = supportCosts(m);
    for (const id of m.support.ids) assert.notEqual(cost[id], 255, `${lvl}: block ${id} supported`);
    let peak = -Infinity; for (const h of m.heights) peak = Math.max(peak, h);
    assert.ok(peak > 60, `${lvl}: mountains (${peak.toFixed(0)} m)`);
    for (const f of m.flags) assert.ok(f.y < 30, `${lvl}: flag ${f.name} on the valley floor (${f.y.toFixed(1)} m)`);
    assert.ok(m.town && !m.plots.length, `${lvl}: a village, no farm fields`);
    assert.ok(m.powerSpans.some((s) => s.cable), `${lvl}: a cable car`);
  }
  // the same jeep, the same open slope off the road: much slower in deep snow
  const speed = (lvl) => {
    const m = createMap(lvl), h = m.hqs[0];
    let at = null;
    for (let a = 0; a < 6.28 && !at; a += 0.2) { const x = h.x + Math.cos(a) * 40, z = h.z + Math.sin(a) * 40; if (m.roadDist(x, z) > 8 && m.normalAt(x, z)[1] > 0.97) at = [x, z]; }
    const v = createVehicle(0, VT.JEEP, 0, at[0], m.heightAt(at[0], at[1]) + 0.05, at[1], 0);
    for (let i = 0; i < 60 * 5; i++) stepVehicle(v, { buttons: 0, mx: 0, mz: 1, yaw: 0, pitch: 0 }, m, 1 / 60, { wet: 0 });
    return Math.hypot(v.vx, v.vz);
  };
  assert.ok(speed('1337@alpineWinter') < speed(1337) * 0.7, 'deep snow slows a jeep');
});

test('alpine winter: frozen water carries soldiers, vehicles and bullets (no buildings on it); a ski lodge and a cable car on every map', async () => {
  const { createPlayerState, stepPlayer } = await import('../shared/sim.js');
  for (const lvl of ['133@alpineWinter', '12@alpineWinter', '1337@alpineWinter']) {
    const m = createMap(lvl);
    assert.ok(m.cableLines.length === 2 && m.powerSpans.filter((s) => s.cable).length >= 2, `${lvl}: a cable car per team`);
    assert.ok(m.buildings.some((b) => b.lodge), `${lvl}: a ski lodge`);
    for (const b of m.buildings) assert.ok(m.heightAt((b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2) > 0.2, `${lvl}: no building out on the water`);
  }
  const m = createMap('133@alpineWinter');
  assert.equal(m.iceY, 0.02);
  let w = null;
  for (let i = 0; i < 40000 && !w; i++) { const x = ((i * 7919) % 300) - 150, z = ((i * 104729) % 300) - 150; if (m.heightAt(x, z) < -0.8) w = [x, z]; }
  assert.ok(w, 'some deep water');
  const s = createPlayerState(); s.alive = 1; s.x = w[0]; s.z = w[1]; s.y = 1;
  for (let i = 0; i < 120; i++) stepPlayer(s, { buttons: 0, weapon: 0, yaw: 0, pitch: 0, mx: 0, mz: 0 }, m, 1 / 60);
  assert.ok(Math.abs(s.y - m.iceY) < 0.01, `standing on the ice (${s.y.toFixed(2)})`);
  assert.ok(Math.abs(m.groundAt(w[0], w[1], 1) - m.iceY) < 0.01, 'vehicles too');
  const hit = m.raycast(w[0], 5, w[1], 0, -1, 0, 20);
  assert.ok(hit.kind === 'terrain' && Math.abs(5 - hit.t - m.iceY) < 0.05, 'a shot down at the ice stops on it');
  assert.equal(createMap(1337).iceY, null, 'no ice in the countryside');
});

test('cable cars: one up to each mast, clear of the ground all the way, cabins that ride them and can be boarded', async () => {
  const { VT, VDEF, gondolaCycle, gondolaPlace, stepVehicle, createVehicle } = await import('../shared/vehicles.js');
  for (const lvl of ['133@alpineWinter', '12@alpineWinter', '1337@alpineWinter', '7@alpineWinter', '8@alpineWinter', '2024@alpineWinter']) {
    const m = createMap(lvl);
    assert.equal(m.cableLines.length, 2, `${lvl}: two lines`);
    for (const L of m.cableLines) {
      const t = m.towers.find((q) => q.team === L.team);
      assert.ok(t && Math.hypot(t.x - L.summit.x, t.z - L.summit.z) < 1, `${lvl}: team ${L.team}'s mast on its line's summit`);
      // ride both cabins through a whole cycle: never within reach of the ground across the cabin
      const cabins = m.vehicleSpawns.map((sp, id) => [sp, id]).filter(([sp]) => sp.type === VT.GONDOLA && m.cableLines[sp.line] === L);
      assert.equal(cabins.length, 2);
      const c = gondolaCycle(L);
      const vs = cabins.map(([sp, id]) => { const v = createVehicle(id, VT.GONDOLA, sp.team, 0, 0, 0, 0); v.gun = sp.track * c.half; gondolaPlace(v, m); return v; });
      let minClear = Infinity, top = 0, passed = false, vmax = 0;
      for (let k = 0; k < c.period * 20; k++) {
        for (const v of vs) {
          stepVehicle(v, null, m, 1 / 20, { wet: 0 });
          const fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw), rx = Math.cos(v.yaw), rz = -Math.sin(v.yaw);
          for (const a of [-1.1, 0, 1.1]) for (const b of [-1.15, 0, 1.15]) minClear = Math.min(minClear, v.y - m.heightAt(v.x + rx * a + fx * b, v.z + rz * a + fz * b));
          top = Math.max(top, v.y);
          vmax = Math.max(vmax, Math.hypot(v.vx, v.vy, v.vz));
        }
        if (Math.abs(vs[0].y - vs[1].y) < 2 && Math.hypot(vs[0].x - vs[1].x, vs[0].z - vs[1].z) < 6) passed = true;
      }
      assert.ok(minClear > 0.4, `${lvl}: a cabin keeps clear of the mountain (${minClear.toFixed(2)} m)`);
      assert.ok(top > L.summit.y - 1, `${lvl}: and gets up to the summit`);
      assert.ok(passed, `${lvl}: the two cabins pass mid-way`);
      assert.ok(vmax < 6.6, `${lvl}: at the cable's pace, steep spans too (${vmax.toFixed(1)} m/s)`);
    }
  }
  // boarding: a soldier on the platform gets in, rides up with it, and anyone (either team) may join
  const g = new Game({ maps, bots: 0, level: '133@alpineWinter', log: () => {} });
  const p = g.addPlayer('rider', null), q = g.addPlayer('other', null);
  q.team = 1 - p.team;
  const v = g.vehicles.find((x) => x.type === VT.GONDOLA && x.gun < 5);   // waiting at the valley station
  assert.ok(v, 'a cabin at the valley station');
  for (const pl of [p, q]) { g.spawn(pl); pl.s.x = v.x + 1; pl.s.z = v.z; pl.s.y = v.y; }
  assert.ok(g.tryEnter(p) && p.s.veh === v.id, 'boards');
  assert.ok(g.tryEnter(q) && q.s.veh === v.id, 'the other team boards too');
  assert.equal(VDEF[v.type].invulnerable, true);
  const y0 = v.y;
  for (let k = 0; k < 60 * 40; k++) { g.tick++; g.updateVehicles(); }
  assert.ok(v.y > y0 + 20 && Math.abs(p.s.y - v.y) < 2, `rides up (${(v.y - y0).toFixed(1)} m)`);
});

test('desert: dunes and buttes, a dry wadi with an oasis and no bridges over water, palms by the water, flat roofs, an oil field', async () => {
  const { biome } = await import('../shared/biomes.js');
  for (const lvl of ['42@desert', '99', '12', '5@desert', '1337@desert']) {
    const m = createMap(/^\d+$/.test(lvl) ? Number(lvl) : lvl);
    assert.equal(m.biome, 'desert', `${lvl}: a desert`);
    for (const br of m.bridges) {   // the wadi is dry - roads cross it on the ground, unless a long way round earned a bridge across a gap
      const mx = (br.a[0] + br.b[0]) / 2, mz = (br.a[1] + br.b[1]) / 2;
      assert.ok(m.viaducts.some(([ax, az, bx, bz]) => Math.hypot((ax + bx) / 2 - mx, (az + bz) / 2 - mz) < 20), `${lvl}: a bridge only as a shortcut across a gap`);
    }
    let wet = 0, high = 0;
    for (let x = -180; x <= 180; x += 3) for (let z = -180; z <= 180; z += 3) { const h = m.heightAt(x, z); if (h < 0) wet++; if (h > 22 && Math.max(Math.abs(x), Math.abs(z)) < 160) high++; }
    assert.ok(wet > 10 && wet < 400, `${lvl}: one oasis pond, not a river (${wet} wet samples)`);
    assert.ok(high > 20, `${lvl}: buttes standing up out of the basin (${high})`);
    assert.ok(m.trees.filter((t) => t.type === 4).length > 30 && m.trees.every((t) => t.type === 4 || t.type === 5), `${lvl}: palms and acacias only`);
    for (const b of m.buildings) if (!b.lodge && b.cond !== 2) assert.ok(!b.gable, `${lvl}: flat roofs`);
    assert.ok(m.oil && m.oil.derricks.length >= 1 && m.oil.pumps.length >= 2 && m.oil.pipes.length >= 4, `${lvl}: an oil field`);
    // its pipes: joined paths straight in plan (each stretch along x or z, or upright), following the ground - out of it
    // but where they dive under a road or a low step, never floating over it - branches meeting the header on its line
    const header = m.oil.pipes.find((p) => p.cap);
    for (const pp of m.oil.pipes) {
      const P = pp.pts;
      for (let i = 1; i < P.length; i++) {
        const a = P[i - 1], c = P[i], dx = Math.abs(c[0] - a[0]), dz = Math.abs(c[2] - a[2]);
        assert.ok(dx < 1e-6 || dz < 1e-6, `${lvl}: pipe runs along x or z in plan`);
        const dive = [a, c].some((q) => q[1] < m.heightAt(q[0], q[2]) - 0.5);   // (going under a road or a low step, or coming up)
        for (let t = 0.1; t < 1; t += 0.2) {
          const x = a[0] + (c[0] - a[0]) * t, z = a[2] + (c[2] - a[2]) * t, y = a[1] + (c[1] - a[1]) * t;
          if (m.roadDist(x, z) > 4.5 && !dive && !(pp.cap && i === P.length - 1)) assert.ok(y > m.heightAt(x, z) - 0.25, `${lvl}: a pipe out of the ground off the roads (${(m.heightAt(x, z) - y).toFixed(2)} m under at ${x.toFixed(1)}, ${z.toFixed(1)})`);
        }
        for (let t = 0.1; t < 1; t += 0.2) {   // and it never floats: down into the hollows, as low over the ground as a dune's slip face lets it
          const x = a[0] + (c[0] - a[0]) * t, z = a[2] + (c[2] - a[2]) * t, y = a[1] + (c[1] - a[1]) * t;
          assert.ok(y - m.heightAt(x, z) < 3, `${lvl}: a pipe ${(y - m.heightAt(x, z)).toFixed(1)} m over the ground at ${x.toFixed(1)}, ${z.toFixed(1)}`);
        }
      }
      if (pp.tee) {
        const e = P[P.length - 1];
        assert.ok(Math.abs(e[0] - header.pts[0][0]) < 1e-6, `${lvl}: a branch ends on the header's line`);
        const k = header.pts.findIndex((q, k) => k > 0 && (e[2] - q[2]) * (e[2] - header.pts[k - 1][2]) <= 0), q0 = header.pts[k - 1], q1 = header.pts[k];
        const y = Math.abs(q1[2] - q0[2]) < 1e-9 ? q0[1] : q0[1] + (q1[1] - q0[1]) * (e[2] - q0[2]) / (q1[2] - q0[2]);
        assert.ok(Math.abs(y - e[1]) < 1e-6, `${lvl}: and meets it at its height`);
      }
    }
    assert.ok(Math.abs(header.pts[header.pts.length - 1][2]) > m.playBound - 8, `${lvl}: the export line runs out to the edge`);
    assert.ok(m.boxes.filter((b) => b.surface === 'pipe').length > 10, `${lvl}: pipe colliders`);
    assert.equal(m.flags[m.oil.flag].title, 'Oil Field');
    for (const f of m.flags) assert.ok(Math.abs(m.heightAt(f.x, f.z) - f.y) < 1, `${lvl}: flag ${f.name} on its levelled ground`);
  }
  assert.ok(biome('desert').sand > 0);
});

test('desert: the oil field\'s stairs are climbed - a derrick\'s to its drilling floor, a tank\'s spiral to its roof', async () => {
  const { stepPlayer, createPlayerState } = await import('../shared/sim.js');
  const climb = (m, s, aim, secs = 12) => {   // walk toward aim(s) (a point [x, z] worked out each tick), returns the soldier
    for (let i = 0; i < secs * 60; i++) {
      const [tx, tz] = aim(s), yaw = Math.atan2(-(tx - s.x), -(tz - s.z));
      stepPlayer(s, { buttons: 0, mx: 0, mz: 1, yaw, pitch: 0 }, m, 1 / 60, { wet: 0 });
    }
    return s;
  };
  for (const lvl of ['42@desert', 99, '5@desert']) {
    const m = createMap(lvl);
    const d = m.oil.derricks[0], F = 3.0;
    let s = createPlayerState(); s.alive = 1; s.x = d.x - F - 0.55; s.z = d.z + 6.5; s.y = m.groundAt(s.x, s.z, 50); s.onGround = 1;
    climb(m, s, (s) => (s.z > d.z - 0.2 ? [d.x - F - 0.55, d.z - 0.9] : [d.x - 1.5, d.z - 0.9]), 8);
    assert.ok(Math.abs(s.y - (d.y + 3.9)) < 0.1 && Math.abs(s.x - (d.x - 1.5)) < 0.6, `${lvl}: up the derrick's stairs onto its floor (at ${s.y.toFixed(2)}, floor ${(d.y + 3.9).toFixed(2)})`);
    s = createPlayerState(); s.alive = 1; s.x = d.x; s.z = d.z + F + 9; s.y = m.groundAt(s.x, s.z, 50); s.onGround = 1;
    climb(m, s, () => [d.x, d.z + 1.5], 6);
    assert.ok(Math.abs(s.y - (d.y + 3.9)) < 0.1, `${lvl}: up the catwalk onto the floor (${s.y.toFixed(2)})`);
    const t = m.oil.tanks[0], R = t.r + 0.55, ang = (a) => (-20 + 180 * a) * Math.PI / 180;
    s = createPlayerState(); s.alive = 1; s.x = t.x + Math.cos(ang(-0.06)) * R; s.z = t.z + Math.sin(ang(-0.06)) * R; s.y = m.groundAt(s.x, s.z, 50); s.onGround = 1;
    climb(m, s, (s) => {   // round the spiral, a little ahead of where he is, then in onto the roof
      const a = Math.atan2(s.z - t.z, s.x - t.x), done = s.y > t.y + t.h;
      if (done) return [t.x, t.z];
      const b = a + 0.35;
      return [t.x + Math.cos(b) * R, t.z + Math.sin(b) * R];
    }, 20);
    assert.ok(s.y > t.y + t.h && Math.hypot(s.x - t.x, s.z - t.z) < 3.5, `${lvl}: up the tank's stair onto its roof (${s.y.toFixed(2)} of ${(t.y + t.h + 0.2).toFixed(2)}, ${Math.hypot(s.x - t.x, s.z - t.z).toFixed(1)} m from its middle)`);
  }
});

test('doors open away from whoever opens them: into the house from outside, out of it from inside', async () => {
  const { doorAway, doorMid } = await import('../shared/map.js');
  for (const lvl of [1337, '42@countryside']) {
    const m = createMap(lvl);
    let n = 0;
    for (const d of m.doors) {
      const [cx, cz] = doorMid(m, d), b = m.buildings[d.building], f = d.fr !== undefined ? m.frames[d.fr] : null;
      // the house's middle, in the world: toward it is inside
      const lx = (b.x0 + b.x1) / 2, lz = (b.z0 + b.z1) / 2, mx = f ? f.ox + f.c * lx - f.s * lz : lx, mz = f ? f.oz + f.s * lx + f.c * lz : lz;
      const ux = (mx - cx) / Math.hypot(mx - cx, mz - cz), uz = (mz - cz) / Math.hypot(mx - cx, mz - cz);
      assert.equal(doorAway(m, d, cx - ux * 0.8, cz - uz * 0.8), 1, `${lvl}: door ${d.id} from outside swings in`);
      assert.equal(doorAway(m, d, cx + ux * 0.8, cz + uz * 0.8), -1, `${lvl}: door ${d.id} from inside swings out`);
      n++;
    }
    assert.ok(n > 20, `${lvl}: doors (${n})`);
  }
});

test('desert: the oil field pipes break to explosives and tanks, never to bullets or jeeps', async () => {
  const { createVehicle, stepVehicle, VT, newVehEvent } = await import('../shared/vehicles.js');
  const { damageBoxesInRadius, damageBox, resetMap, PIPE } = await import('../shared/map.js');
  // a level piece along x, out of the ground, with open ground either side of it in z: on the first of these maps with one
  let m, p;
  for (const level of ['42@desert', 99, 12, '5@desert', '1@desert']) {
    m = createMap(level);
    const pieces = m.boxes.filter((b) => b.surface === 'pipe');
    assert.ok(pieces.length > 20 && pieces.every((b) => b.rocketOnly && b.destructible && b.hp === PIPE.hp), 'pipe pieces: explosives only');
    p = pieces.find((b) => b.max[0] - b.min[0] > 2 && b.max[2] - b.min[2] < 0.5 && b.min[1] > m.heightAt((b.min[0] + b.max[0]) / 2, b.min[2]) - 0.2
    && m.queryBoxes(b.min[0] - 3, b.min[1] - 2, b.min[2] - 10, b.max[0] + 3, b.max[1] + 4, b.max[2] + 10, []).every((o) => o.surface === 'pipe'));
    if (p) break;
  }
  assert.ok(p, 'a level pipe piece in the open');
  const x = (p.min[0] + p.max[0]) / 2, z = p.min[2] - 8;
  assert.equal(damageBox(m, p.id, 1e6).length, 0, 'a bullet does nothing');
  for (const type of [VT.JEEP, VT.TANK]) {
    resetMap(m);
    const v = createVehicle(0, type, 0, x, m.groundAt(x, z, 50), z, Math.PI);   // facing +z, across the pipe
    let crushed = false;
    for (let i = 0; i < 60 * 6; i++) {
      const ev = stepVehicle(v, { buttons: 0, mx: 0, mz: 1, yaw: Math.PI, pitch: 0 }, m, 1 / 60, { wet: 0 }, newVehEvent());
      for (const id of ev.crush) if (id === p.id) { crushed = true; m.alive[id] = 0; }
    }
    if (type === VT.TANK) assert.ok(crushed && v.z > p.max[2] + 2, `the tank drives through the pipe (${v.z.toFixed(1)})`);
    else assert.ok(!crushed && v.z < p.min[2], `the jeep stops against it (${v.z.toFixed(1)})`);
  }
  resetMap(m);
  const out = damageBoxesInRadius(m, (p.min[0] + p.max[0]) / 2, p.max[1], (p.min[2] + p.max[2]) / 2, 4.2, 260);
  assert.ok(out.includes(p.id) && out.every((id) => m.boxes[id].surface === 'pipe'), 'a rocket breaks the pipe where it bursts');
});

test('desert: a ruined fort and a radar station on their flags; a breach brings down the wall above it', async () => {
  const { destroyBox, settleStructures, supportCosts, KIND } = await import('../shared/map.js');
  for (const lvl of ['42@desert', 99, 12, '5@desert', '1@desert']) {
    const m = createMap(lvl);
    assert.ok(m.fort && m.flags[m.fort.flag].title === 'Fort', `${lvl}: a fort flag`);
    assert.ok(m.radar && m.radar.dome && m.radar.dish && m.flags[m.radar.flag].title === 'Radar', `${lvl}: a radar station`);
    const walls = m.boxes.filter((b) => b.surface === 'fort' && b.kind === KIND.WALL);
    assert.ok(walls.length > 80, `${lvl}: curtain walls (${walls.length} blocks)`);
    assert.ok(m.boxes.filter((b) => b.surface === 'fortstep').length >= 36, `${lvl}: stairs up all four walls`);
    assert.equal(m.fort.towers.length, 4, `${lvl}: four corner towers`);
    assert.equal(m.fort.gates.length, 2, `${lvl}: two gatehouses`);
    assert.ok(m.fort.gates.every((g) => g.doors.length === 2), `${lvl}: each with its two doors`);
    assert.equal(m.fort.stairs.length, 4, `${lvl}: stairs up every wall`);
    // whole all the way round: every wall column but the gatehouses' has its three courses
    assert.ok(walls.filter((b) => b.max[1] - b.min[1] >= 1.1).length >= 3 * (4 * 10 - 2 * 5), `${lvl}: the walls stand whole`);
    const F = m.flags[m.fort.flag];
    assert.ok(Math.hypot(F.x - m.fort.x, F.z - m.fort.z) < 1);
  }
  // knock out the bottom course of a whole column: the courses and the merlon on it come down
  const m = createMap('42@desert');
  const walls = m.boxes.filter((b) => b.surface === 'fort' && b.kind === KIND.WALL);
  const top = walls.filter((b) => b.max[1] - b.min[1] < 1 && b.max[1] > m.flags[m.fort.flag].y + 4)[0];   // a merlon
  const col = walls.filter((b) => Math.abs((b.min[0] + b.max[0]) / 2 - (top.min[0] + top.max[0]) / 2) < 1.1 && Math.abs((b.min[2] + b.max[2]) / 2 - (top.min[2] + top.max[2]) / 2) < 1.1).sort((a, b) => a.min[1] - b.min[1]);
  supportCosts(m);   // (as the server does on loading a map: the support graph from the intact map)
  const out = [];
  destroyBox(m, col[0].id, out);
  settleStructures(m, out);
  assert.ok(!m.alive[top.id], 'the merlon fell with the column under it');
  assert.ok(col.every((b) => !m.alive[b.id]), 'and the courses between');
});

test('weather names follow the biome: a storm is a sandstorm in the desert, a blizzard in the winter', async () => {
  const { skyWord, presetWord } = await import('../shared/biomes.js');
  assert.equal(skyWord(1, 1, 'desert'), 'SANDSTORM');
  assert.equal(skyWord(0.5, 1, 'desert'), 'BLOWING SAND');
  assert.equal(skyWord(1, 1, 'alpineWinter'), 'BLIZZARD');
  assert.equal(skyWord(1, 1, 'countryside'), 'STORM');
  assert.equal(skyWord(0, 0.2, 'desert'), 'CLEAR');
  assert.equal(presetWord('storm', 'desert'), 'sandstorm');
  assert.equal(presetWord('clear', 'desert'), 'clear');
});

test('levels choose their size: alpine winter 600 m with its HQs, flags and cable cars inside it; the others 400 m', async () => {
  const { createPlayerState, stepPlayer } = await import('../shared/sim.js');
  const a = createMap('133@alpineWinter'), c = createMap(1337);
  assert.equal(c.size, 400); assert.equal(c.res, 160); assert.equal(c.playBound, 188);
  assert.equal(a.size, 600); assert.equal(a.res, 240); assert.equal(a.playBound, 288);
  assert.equal(a.heights.length, 241 * 241);
  assert.ok(Math.abs(a.hqs[0].x) > 200, 'the HQs spread out with it');
  for (const f of a.flags) assert.ok(Math.abs(f.x) < a.playBound && Math.abs(f.z) < a.playBound, `flag ${f.name} inside`);
  let peak = 0;
  for (let x = -280; x <= 280; x += 4) for (let z = -280; z <= 280; z += 4) peak = Math.max(peak, a.heightAt(x, z));
  assert.ok(peak > 80, `ranges stand inside the level (${peak.toFixed(0)} m)`);
  // more vehicles for more ground: a second tank and a third jeep in each depot, a jeep out by a building per team
  for (const lvl of ['133@alpineWinter', '7@alpineWinter', '2024@alpineWinter']) {
    const m = createMap(lvl);
    for (const team of [0, 1]) {
      const own = m.vehicleSpawns.filter((sp) => sp.team === team && sp.type !== 3);
      assert.equal(own.filter((sp) => sp.type === 0).length, 2, `${lvl}: team ${team} two tanks`);
      assert.equal(own.filter((sp) => sp.type === 1 && !sp.field).length, 3, `${lvl}: team ${team} three depot jeeps`);
      const out = own.filter((sp) => sp.field && !sp.flag);   // (not the flags' own jeeps, FLAG_JEEP)
      assert.equal(out.length, 1, `${lvl}: team ${team} a jeep out by a building`);
      const h = m.hqs[team], f = out[0];
      assert.ok(Math.hypot(f.x - h.x, f.z - h.z) > 80, `${lvl}: well out from the HQ`);
      assert.ok(m.buildings.some((b) => f.x > b.x0 - 6 && f.x < b.x1 + 6 && f.z > b.z0 - 6 && f.z < b.z1 + 6), `${lvl}: beside a building`);
    }
    for (let i = 0; i < m.vehicleSpawns.length; i++) for (let j = i + 1; j < m.vehicleSpawns.length; j++) {
      const p = m.vehicleSpawns[i], q = m.vehicleSpawns[j];
      if (p.type !== 3 && q.type !== 3) assert.ok(Math.hypot(p.x - q.x, p.z - q.z) > 8, `${lvl}: vehicles ${i} and ${j} apart`);
    }
  }
  assert.equal(c.vehicleSpawns.filter((sp) => sp.type !== 3 && !sp.flag).length, 8, 'a standard level keeps its eight (and the flags\' jeeps)');
  // a soldier walks on past the bigger level's combat line (288) into the land beyond it (shared/skirt.js), and is
  // held at its hard limit out there (the guard, not physics, keeps him in the fight: server tests)
  const s = createPlayerState(); s.alive = 1; s.x = 280; s.z = 0; s.y = a.heightAt(280, 0) + 1;
  for (let i = 0; i < 240; i++) stepPlayer(s, { buttons: 0, weapon: 0, yaw: -Math.PI / 2, pitch: 0, mx: 0, mz: 1 }, a, 1 / 60);
  assert.ok(s.x > 289, `walks on past the combat line (${s.x.toFixed(1)})`);
  assert.equal(a.hardBound, 300 + 150 - 12);
  s.x = a.hardBound - 3; s.y = a.heightAt(s.x, 0) + 1;
  for (let i = 0; i < 240; i++) stepPlayer(s, { buttons: 0, weapon: 0, yaw: -Math.PI / 2, pitch: 0, mx: 0, mz: 1 }, a, 1 / 60);
  assert.ok(s.x <= a.hardBound && s.x > a.hardBound - 1, `held at the hard limit (${s.x.toFixed(1)})`);
});

test('archipelago: islands in open sea, flags and HQs on land, masts at home, every flag reached by road and bridge; deep water is swum', async () => {
  const { createPlayerState, stepPlayer } = await import('../shared/sim.js');
  const { SWIM, BTN } = await import('../shared/constants.js');
  for (const lvl of [42, 133, 8, '1337@islands']) {
    const m = createMap(lvl);
    assert.equal(m.biome, 'islands', `${lvl}: an archipelago`);
    assert.equal(m.size, 600);
    let deep = 0, land = 0, n = 0, edgeWet = 0, edgeN = 0;
    for (let x = -280; x <= 280; x += 8) for (let z = -280; z <= 280; z += 8) {
      const h = m.heightAt(x, z); n++;
      if (h < -5) deep++;
      if (h > 0.5) land++;
      if (Math.max(Math.abs(x), Math.abs(z)) > 270) { edgeN++; if (h < 0) edgeWet++; }
    }
    assert.ok(deep / n > 0.25 && land / n > 0.2, `${lvl}: sea and land (${(deep / n).toFixed(2)} deep, ${(land / n).toFixed(2)} land)`);
    assert.ok(edgeWet / edgeN > 0.6, `${lvl}: open sea toward the edge, no edge hills (${(edgeWet / edgeN).toFixed(2)})`);
    for (const q of m.hqs) assert.ok(m.heightAt(q.x, q.z) > 2, `${lvl}: HQ on land`);
    assert.ok(m.flags.length >= 4 && m.flags.length <= 6, `${lvl}: ${m.flags.length} flags`);
    const towns = levelDefinition(String(lvl)).shape?.towns;   // (a seeded layout may have no settlement at all)
    assert.equal(m.flags.some((f) => f.town), !towns || towns.length > 0, `${lvl}: a town where its layout has one`);
    for (const f of m.flags) for (let k = 0; k < 12; k++) assert.ok(m.heightAt(f.x + Math.cos(k * 0.52) * 14, f.z + Math.sin(k * 0.52) * 14) > 0.3, `${lvl}: flag ${f.name} on land`);
    for (const t of m.towers) assert.ok(Math.hypot(t.x - m.hqs[t.team].x, t.z - m.hqs[t.team].z) < 110, `${lvl}: team ${t.team}'s mast on its home island`);
    assert.ok(m.bridges.length >= 3, `${lvl}: bridges across the straits (${m.bridges.length})`);
    for (const b of m.buildings) for (const [x, z] of [[b.x0, b.z0], [b.x1, b.z1], [b.x0, b.z1], [b.x1, b.z0]]) assert.ok(m.heightAt(x, z) > -0.5, `${lvl}: building ${b.id} on land`);
    // the road network joins both HQs and every flag (over the bridges)
    const up = {}, find = (a) => (up[a] === undefined || up[a] === a ? a : (up[a] = find(up[a])));
    for (const r of m.roads) if (!r.infantry) up[find(r.from)] = find(r.to);
    for (const name of ['H1', ...m.flags.map((f) => f.name)]) assert.equal(find(name), find('H0'), `${lvl}: ${name} reached by road from H0`);
  }
  // swimming: wade out from a beach into deep water - he floats with his head clear, slowly, and can't fire
  const m = createMap('1337@islands');   // (1337 keeps its classic land)
  let sx = null, sz = 0;
  for (let x = 0; x < 290 && sx === null; x += 2) if (m.heightAt(x, 60) < -6) sx = x;
  const s = createPlayerState(); s.alive = 1; s.x = sx; s.z = 60; s.y = -SWIM.depth;
  const mag = s.mag[0];
  for (let i = 0; i < 120; i++) stepPlayer(s, { buttons: BTN.FIRE | BTN.SPRINT, weapon: 0, yaw: -Math.PI / 2, pitch: 0, mx: 0, mz: 1 }, m, 1 / 60);
  assert.ok(m.heightAt(s.x, s.z) < -3, 'still over deep water');
  assert.ok(Math.abs(s.y - (-SWIM.depth)) < 0.05, `afloat at the surface (${s.y.toFixed(2)})`);
  assert.equal(s.mag[0], mag, 'no firing while swimming');
  assert.equal(s.sprint, 0, 'no sprinting');
  assert.ok(Math.hypot(s.vx, s.vz) < 2.3, `swims slowly (${Math.hypot(s.vx, s.vz).toFixed(2)} m/s)`);
  // wading in from a beach: down the shelf, then afloat once out of his depth (never down the sea floor)
  const H = m.hqs[1];
  let bx = H.x, bz = H.z;
  while (m.heightAt(bx, bz) > 0.6 && bz < 290) bz += 1;
  const w = createPlayerState(); w.alive = 1; w.x = bx; w.z = bz - 4; w.y = m.heightAt(w.x, w.z); w.onGround = 1;
  let low = Infinity;
  for (let i = 0; i < 60 * 14; i++) { stepPlayer(w, { buttons: 0, weapon: 0, yaw: Math.PI, pitch: 0, mx: 0, mz: 1 }, m, 1 / 60); low = Math.min(low, w.y); }
  assert.ok(m.heightAt(w.x, w.z) < -SWIM.depth - 1, `out over deep water (${m.heightAt(w.x, w.z).toFixed(1)})`);
  assert.ok(low > -SWIM.depth - 0.05, `never sank below the surface line (${low.toFixed(2)})`);
});

test('archipelago: every bridge over water a boat floats on leaves it room to pass under', () => {
  for (const seed of [42, 1, 5, 89]) {
    const m = createMap(seed);
    assert.equal(m.biome, 'islands');
    for (const br of m.bridges) {
      const [ax, az] = br.a, L = Math.hypot(br.b[0] - ax, br.b[1] - az), ux = (br.b[0] - ax) / L, uz = (br.b[1] - az) / L;
      const piers = br.piers.map((id) => { const b = m.boxes[id]; return ((b.min[0] + b.max[0]) / 2 - ax) * ux + ((b.min[2] + b.max[2]) / 2 - az) * uz; });
      let deep = false, run = 0, best = 0;
      for (let s = 0; s <= L; s += 0.25) {
        const x = ax + ux * s, z = az + uz * s, floats = m.heightAt(x, z) < -0.5;
        let under = Infinity;
        for (const id of br.deck) { const b = m.boxes[id]; if (x >= b.min[0] - 0.01 && x <= b.max[0] + 0.01 && z >= b.min[2] - 0.01 && z <= b.max[2] + 0.01) under = Math.min(under, b.min[1]); }
        if (floats) { deep = true; assert.ok(under >= 2, `map ${seed}: a deck ${under.toFixed(2)} m over boat water (a boat needs 1.2, its helm stands)`); }
        run = floats && !piers.some((p) => Math.abs(p - s) < 0.45) ? run + 0.25 : 0; best = Math.max(best, run);
      }
      if (deep) assert.ok(best >= 4.5, `map ${seed}: a ${L.toFixed(0)} m bridge with no ${best.toFixed(1)} m gap between piers`);
    }
  }
});

test('patrol boats: four a team at jetties round its half, plane at speed, heel into turns, run aground and back off, pass under bridges', async () => {
  const { createVehicle, stepVehicle, VT, VDEF } = await import('../shared/vehicles.js');
  const { WATER_LEVEL } = await import('../shared/map.js');
  for (const lvl of [42, 133, 8]) {
    const m = createMap(lvl);
    assert.ok(m.jetties.length >= 4, `${lvl}: jetties on the home islands and round each half (${m.jetties.length})`);
    for (const team of [0, 1]) {
      const boats = m.vehicleSpawns.filter((sp) => sp.type === VT.BOAT && sp.team === team), h = m.hqs[team], foe = m.hqs[1 - team];
      assert.equal(boats.length, 4, `${lvl}: team ${team} four boats`);
      assert.ok(boats.filter((b) => Math.hypot(b.x - h.x, b.z - h.z) < 160).length >= 2, `${lvl}: two moored at home`);
      let spread = 0;
      for (const a of boats) for (const b of boats) spread = Math.max(spread, Math.hypot(a.x - b.x, a.z - b.z));
      assert.ok(spread > 120, `${lvl}: team ${team}'s boats spread round its half (${spread.toFixed(0)} m)`);
      for (const b of boats) {
        assert.ok(Math.hypot(b.x - h.x, b.z - h.z) < Math.hypot(b.x - foe.x, b.z - foe.z), `${lvl}: in its own half`);
        const fx = -Math.sin(b.yaw), fz = -Math.cos(b.yaw);
        for (const t of [-4, 0, 4]) assert.ok(m.heightAt(b.x + fx * t, b.z + fz * t) < WATER_LEVEL - VDEF[VT.BOAT].draft - 0.4, `${lvl}: afloat along its length`);
      }
    }
    assert.equal(m.vehicleSpawns.filter((sp) => sp.type === VT.BOAT).length, 8);
  }
  assert.equal(createMap(1337).vehicleSpawns.filter((sp) => sp.type === VT.BOAT).length, 0, 'no boats away from the archipelago');
  // open water: up to speed on the plane, bow up; a hard turn heels it into the turn
  const m = createMap(42), dt = 1 / 60;
  const v = createVehicle(0, VT.BOAT, 0, 0, 0, -280, Math.PI / 2);
  const go = (secs, inp) => { for (let i = 0; i < secs * 60; i++) stepVehicle(v, inp, m, dt, { wet: 0 }); };
  go(5, { buttons: 0, mx: 0, mz: 1 });
  assert.ok(Math.hypot(v.vx, v.vz) > 19 && v.pitch > 0.05 && Math.abs(v.y - WATER_LEVEL) < 0.05, `planing (${Math.hypot(v.vx, v.vz).toFixed(1)} m/s, bow ${v.pitch.toFixed(2)})`);
  go(1, { buttons: 0, mx: 1, mz: 1 });
  assert.ok(v.roll < -0.1, `heels into a right turn (${v.roll.toFixed(2)})`);
  // head for a beach: it runs aground short of dry land, can't drive on, but backs off
  const H = m.hqs[1];
  let bz = H.z; while (m.heightAt(H.x, bz) > -3 && bz < 290) bz += 1;
  const w = createVehicle(1, VT.BOAT, 1, H.x, 0, bz + 12, 0);   // bow toward the island (-z)
  for (let i = 0; i < 60 * 12; i++) stepVehicle(w, { buttons: 0, mx: 0, mz: 1 }, m, dt, { wet: 0 });
  assert.ok(w.onGround, 'aground');
  assert.ok(m.heightAt(w.x, w.z) < WATER_LEVEL + 0.4, `stopped at the water's edge (${m.heightAt(w.x, w.z).toFixed(2)})`);
  for (let i = 0; i < 60 * 8; i++) stepVehicle(w, { buttons: 0, mx: 0, mz: -1 }, m, dt, { wet: 0 });
  assert.ok(!w.onGround, 'backed off into deep water');
  // its deck: stepped onto from the jetty and stood on; its hull: a swimmer is stopped against its side
  {
    const { boatSolid, BOAT_DECK } = await import('../shared/vehicles.js');
    const { createPlayerState, stepPlayer } = await import('../shared/sim.js');
    const { PLAYER } = await import('../shared/constants.js');
    const J = m.jetties[0], sp = m.vehicleSpawns.find((q) => q.type === VT.BOAT && q.team === 0);
    const b = createVehicle(3, VT.BOAT, 0, sp.x, 0, sp.z, sp.yaw);
    const ax = Math.sign(J.b[0] - J.a[0]), az = Math.sign(J.b[1] - J.a[1]);
    const p = createPlayerState(); p.alive = 1; p.x = J.b[0] - ax * 3; p.z = J.b[1] - az * 3; p.y = 0.75; p.onGround = 1;
    const at = Math.atan2(-(b.x - p.x), -(b.z - p.z));
    for (let i = 0; i < 80; i++) { stepVehicle(b, null, m, dt, { wet: 0 }); stepPlayer(p, { buttons: 0, weapon: 0, yaw: at, pitch: 0, mx: 0, mz: i > 30 && i < 78 ? 1 : 0 }, m, dt); boatSolid(p, b, PLAYER.radius, PLAYER.height, dt); }
    assert.ok(Math.abs(p.y - (b.y + BOAT_DECK)) < 0.02 && Math.hypot(p.x - b.x, p.z - b.z) < 1.5 && p.onGround, `stands on its deck (${p.y.toFixed(2)})`);
    const rx = Math.cos(b.yaw), rz = -Math.sin(b.yaw), side = (J.b[0] - b.x) * rx + (J.b[1] - b.z) * rz > 0 ? -1 : 1;
    const q = createPlayerState(); q.alive = 1; q.x = b.x + rx * 5 * side; q.z = b.z + rz * 5 * side; q.y = -1.3;
    const toward = Math.atan2(-(b.x - q.x), -(b.z - q.z));
    for (let i = 0; i < 240; i++) { stepPlayer(q, { buttons: 0, weapon: 0, yaw: toward, pitch: 0, mx: 0, mz: 1 }, m, dt); boatSolid(q, b, PLAYER.radius, PLAYER.height, dt); }
    const lat = Math.abs((q.x - b.x) * rx + (q.z - b.z) * rz);
    assert.ok(lat > 1.6 && lat < 1.9, `a swimmer stops against the hull (${lat.toFixed(2)} m out)`);
  }
  // a bridge's deck overhead is passed under; its piers stop it
  const br = m.bridges.find((b) => Math.min(...b.deck.map((id) => m.boxes[id].min[1])) > 1.5);
  if (br) {
    const mid = br.deck[br.deck.length >> 1], d = m.boxes[mid];
    const cx = (d.min[0] + d.max[0]) / 2, cz = (d.min[2] + d.max[2]) / 2, along = d.alongX;
    if (m.heightAt(cx, cz) < -2) {
      const u = createVehicle(2, VT.BOAT, 0, cx + (along ? 0 : -20), 0, cz + (along ? -20 : 0), along ? Math.PI : -Math.PI / 2);   // across the bridge
      for (let i = 0; i < 60 * 3; i++) stepVehicle(u, { buttons: 0, mx: 0, mz: 0.6 }, m, dt, { wet: 0 });
      assert.ok(along ? u.z > cz + 5 : u.x > cx + 5, 'through under the deck');
    }
  }
});

test('bot numbers per level: bigger levels fill to the player limit, standard ones half to full; BOTS=0 off', () => {
  const max = 32;
  for (const lvl of [42, '133@alpineWinter']) assert.equal(new Game({ maps, level: lvl, bots: 16, botFill: true, log: () => {} }).botTarget, max, `${lvl}: full`);
  const counts = [1337, 7, 2024, 99, 12].map((lvl) => new Game({ maps, level: lvl, bots: 16, botFill: true, log: () => {} }).botTarget);
  for (const n of counts) assert.ok(n >= max / 2 && n <= max, `between half and full (${n})`);
  assert.ok(new Set(counts).size > 2, `they vary (${counts})`);
  assert.equal(new Game({ maps, level: 42, bots: 0, botFill: true, log: () => {} }).botTarget, 0, 'BOTS=0: none');
  assert.equal(new Game({ maps, level: 42, bots: 10, log: () => {} }).botTarget, 10, 'without botFill: BOTS everywhere');
});

test('commander moderation: mute a player\'s chat, move a player to a team, even the teams out', async () => {
  const { EventEmitter } = await import('node:events');
  const { C, E, Writer } = await import('../shared/protocol.js');
  const { PROTOCOL_VERSION } = await import('../shared/constants.js');
  const g = new Game({ maps, bots: 0, log: () => {} });
  const join = (name) => {
    const ws = Object.assign(new EventEmitter(), { open: true, bufferedAmount: 0, send() {}, close() { this.open = false; }, terminate() { this.open = false; } });
    g.handleConnection(ws, 'test-' + name);
    ws.emit('message', Buffer.from(new Writer().u8(C.HELLO).u16(PROTOCOL_VERSION).str('').str(name).bytes()), true);
    ws.emit('message', Buffer.from(new Writer().u8(C.MAP).str(g.mapFile.hash).bytes()), true);
    return { ws, p: [...g.players.values()].find((q) => q.name === name) };
  };
  const a = join('Alpha'), b = join('Bravo');
  // mute: their chat goes nowhere (no CHAT event for everyone), unmute and it does again
  const chats = () => { let n = 0; const orig = g.chat.bind(g); g.chat = (...x) => { n++; return orig(...x); }; return () => n; };
  assert.equal(g.mute(a.p.id).muted, true);
  let count = chats();
  a.ws.emit('message', Buffer.from(new Writer().u8(C.CHAT).str('hello').bytes()), true);
  assert.equal(count(), 0, 'a muted player\'s chat is dropped');
  assert.equal(g.mute(a.p.id).muted, false);
  a.ws.emit('message', Buffer.from(new Writer().u8(C.CHAT).str('hello').bytes()), true);
  assert.equal(count(), 1, 'unmuted: heard again');
  assert.equal(g.mute(9999), null, 'no such player');
  // move: whatever the balance
  const t0 = a.p.team, r = g.moveToTeam(a.p.id);
  assert.ok(r.moved && a.p.team === 1 - t0, 'moved to the other side');
  assert.equal(g.moveToTeam(a.p.id, 1 - t0).moved, false, 'already there');
  // rebalance: four humans piled on one side end up two and two
  const c = join('Charlie'), d = join('Delta');
  for (const q of [a, b, c, d]) g.moveToTeam(q.p.id, 0);
  assert.deepEqual(g.teamCounts(), [4, 0]);
  const rb = g.rebalanceTeams();
  assert.deepEqual(rb.counts, [2, 2], 'even again');
  assert.equal(rb.moved.length, 2);
  void E;
});

test('alpine summer: the winter\'s valley in green - open water, a treeline under the summer snow, cable cars, farms on the floor', async () => {
  const { biome, biomeOf } = await import('../shared/biomes.js');
  assert.equal(biomeOf(20), 'alpineSummer', 'a seed of its own (added at the end: no seed moved between the others)');
  for (const lvl of [20, '133@alpineSummer', '1337@alpineSummer', '7@alpineSummer']) {
    const m = createMap(lvl), B = biome(m.biome);
    assert.equal(m.biome, 'alpineSummer');
    assert.equal(m.size, 600);
    assert.equal(m.iceY, null, `${lvl}: water, not ice`);
    assert.equal(m.snowDepth, 0, `${lvl}: no deep snow to slow vehicles`);
    assert.equal(m.cableLines.length, 2, `${lvl}: a cable car up to each mast`);
    let peak = 0; for (const h of m.heights) peak = Math.max(peak, h);
    assert.ok(peak > B.snowLine + 10, `${lvl}: peaks above the snow line (${peak.toFixed(0)} m)`);
    assert.ok(Math.max(...m.trees.map((t) => t.y)) < B.snowLine, `${lvl}: no trees in the snow`);
    for (const f of m.flags) assert.ok(f.y < 30, `${lvl}: flag ${f.name} on the valley floor`);
  }
  const w = createMap('133@alpineWinter'), s = createMap('133@alpineSummer');
  let same = 0; for (let i = 0; i < w.heights.length; i += 97) if (Math.abs(w.heights[i] - s.heights[i]) < 0.01) same++;
  assert.ok(same / Math.ceil(w.heights.length / 97) > 0.9, 'the same land as the winter');
});

test('map rotation: a different biome every round, and no level passed over for good', () => {
  const play = (seeds, rounds) => {
    const g = new Game({ maps, levels: seeds, seedMax: 100, mapRotation: true, bots: 0, log: () => {} });
    const seq = [[g.map.level, g.map.biome]];
    for (let r = 1; r < rounds; r++) { g.resetRound(); seq.push([g.map.level, g.map.biome]); }
    return seq;
  };
  // the server's default rotation (DEFAULT_ROTATION in server/index.js), with seed 1337 for its saved first map (Opus
  // Crossing: seed 1337's land, the countryside)
  const def = play([1337, 18, 42, 99, 20], 7);
  assert.deepEqual(def.map(([l]) => l), [1337, 18, 42, 99, 20, 1337, 18]);
  assert.deepEqual(def.slice(0, 5).map(([, b]) => b), ['countryside', 'alpineWinter', 'islands', 'desert', 'alpineSummer']);
  // two countryside levels side by side (7, 3) and one alpine winter (18): the biome still changes every round, and
  // 3 is played instead of skipped each time
  const mixed = play([7, 3, 18], 9);
  for (let i = 1; i < mixed.length; i++) assert.notEqual(mixed[i][1], mixed[i - 1][1], `round ${i}: ${mixed[i - 1][0]} -> ${mixed[i][0]}`);
  assert.ok(mixed.some(([l]) => l === 3) && mixed.some(([l]) => l === 7), 'both countryside levels come up');
});

test('seed ceiling: with seedMax the rotation stays in 1..seedMax and higher seeds are refused; 0 lifts it', () => {
  const g = new Game({ maps, seed: 7, seedMax: 100, mapRotation: true, bots: 0, log: () => {} });
  for (const key of g.levels) assert.ok(g.levelAllowed(key), `${key} in range`);
  assert.ok(g.levels.filter((k) => typeof k === 'number').every((n) => n >= 1 && n <= 100), `the made-up rotation is inside (${g.levels})`);
  assert.equal(g.levelAllowed(101), false);
  assert.equal(g.levelAllowed('133@alpineWinter'), false, 'a seed@biome key counts its seed');
  assert.equal(g.levelAllowed('99@alpineWinter'), true);
  assert.throws(() => new Game({ maps, seed: 1338, seedMax: 100, bots: 0, log: () => {} }), /SEED_MAX/);
  const kept = new Game({ maps, seed: 1337, seedMax: 100, mapRotation: true, bots: 0, log: () => {} });
  assert.equal(kept.levels[0], 1337, 'a kept seed (KEPT_SEEDS) starts despite the ceiling');
  for (const key of kept.levels.slice(1)) assert.ok(typeof key !== 'number' || key <= 100, `the rest of its rotation folds into range (${key})`);
  assert.equal(kept.levelAllowed(1337), true); assert.equal(kept.levelAllowed('1337@desert'), true);
  const big = new Game({ maps, seed: 1337, seedMax: 5000, bots: 0, log: () => {} });
  assert.equal(big.map.seed, 1337, 'a higher ceiling lets it in');
  assert.ok(new Game({ maps, seed: 1337, bots: 0, log: () => {} }).levelAllowed(4000000000), 'no ceiling: any seed');
});

test('level balance: wrecked vehicles come back sooner for the side behind on tickets, later for the leader, the same for both', async () => {
  const { VT, VDEF } = await import('../shared/vehicles.js');
  const { TICK_RATE } = await import('../shared/constants.js');
  // the rule rides in a saved map (East Glen's, a base map since removed): seed 1337 saved with it, then 18
  const { saveLevel } = await import('../tools/save-map.js'), { loadSavedMaps } = await import('../server/library.js');
  const fs = await import('node:fs'), os = await import('node:os'), path = await import('node:path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gridline-rule-'));
  fs.writeFileSync(path.join(dir, 'rule.glmap'), saveLevel('1337', 'rule', { respawn: { lead: 100, tank: [15, 90], jeep: [10, 30], heli: [30, 75] } }).bytes);
  const savedMaps = loadSavedMaps(['map:rule'], { dir, log: () => {} });
  fs.rmSync(dir, { recursive: true, force: true });
  const g = new Game({ maps, levels: ['map:rule', 18], savedMaps, mapRotation: true, bots: 0, log: () => {} });
  const tank = (team) => g.vehicles.find((v) => v.type === VT.TANK && v.spawn.team === team);
  const usual = VDEF[VT.TANK].respawn, wait = (tickets) => { g.tickets = tickets; return [0, 1].map((team) => g.respawnDelay(tank(team))); };
  assert.deepEqual(wait([200, 200]), [usual, usual], 'level on tickets: the usual time');
  assert.deepEqual(wait([100, 200]), [15, 90]);
  assert.deepEqual(wait([200, 100]), [90, 15], 'the same rule whichever side leads');
  assert.deepEqual(wait([200, 150]), [67.5, 30], 'eased by the size of the lead');
  assert.deepEqual(wait([250, 1]), [90, 15], 'never longer, however big the lead');
  g.vehicles.forEach((v) => { if (v.type !== VT.GONDOLA) assert.ok(g.respawnDelay(v) <= 90, 'no vehicle waits over 90 s'); });

  const run = (secs) => { for (let i = 0; i < secs * TICK_RATE; i++) g.update(); };
  g.tickets = [200, 100];
  const { id } = tank(0);
  tank(0).team = 1;   // captured: still the western depot's
  g.destroyVehicle(g.vehicles[id], null);
  run(usual + 1);
  assert.ok(!g.vehicles[id].alive && g.vehicles[id].hidden, 'the leader still waits, its wreck cleared at the usual time');
  g.tickets = [100, 200];
  run(0.1);
  assert.ok(g.vehicles[id].alive, 'fallen behind while waiting: back at once');
  g.tickets = [200, 100];
  g.destroyVehicle(g.vehicles[id], null);
  run(89);
  assert.ok(!g.vehicles[id].alive);
  run(2);
  assert.ok(g.vehicles[id].alive, 'the leader has it back after 90 s');

  g.resetRound();
  assert.deepEqual(wait([250, 1]), [usual, usual], 'a level without the rule keeps the usual times');
  g.resetRound();
  assert.deepEqual(wait([250, 1]), [90, 15], 'and the rule returns with its map');
});
