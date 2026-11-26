// The combat area's guard (server/game.js updateGuard, shared/skirt.js): past map.playBound a soldier - on foot or
// aboard anything - has SKIRT.guard seconds to come back. The server counts and kills (KW.BOUNDS), wrecking the
// vehicle he's in; one back in time lives and his count starts afresh; a vehicle left out there empty is wrecked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Game } from '../server/game.js';
import { C, E, Writer, mapReady } from '../shared/protocol.js';
import { PROTOCOL_VERSION, KW, TICK_RATE } from '../shared/constants.js';
import { VT } from '../shared/vehicles.js';
import { SKIRT } from '../shared/skirt.js';
import { mulberry32 } from '../fieldkit/core/math.js';

class WS extends EventEmitter { constructor() { super(); this.open = true; this.bufferedAmount = 0; } send() {} close() {} terminate() {} recv(b) { this.emit('message', Buffer.from(b), true); } }

// a game with one deployed soldier; what it tells him of the guard (E.BOUNDS values) and who it kills with what
function battle() {
  const game = new Game({ seed: 1337, bots: 0, log: () => {}, weather: 'clear' });
  const ws = new WS();
  game.handleConnection(ws, 'a');
  ws.recv(new Writer().u8(C.HELLO).u16(PROTOCOL_VERSION).str('').str('tester').u8(0).bytes());
  ws.recv(mapReady(game.mapFile.hash));
  ws.recv(new Writer().u8(C.SPAWN).u8(255).u8(0).bytes());
  for (let i = 0; i < 60; i++) game.update();
  const p = [...game.players.values()][0];
  assert.ok(p.alive, 'deployed');
  const told = [], kills = [];
  const evTo = game.evTo.bind(game);
  game.evTo = (q) => {
    const w = evTo(q), u8 = w.u8.bind(w);
    let n = 0, bounds = false;
    w.u8 = (v) => { if (n === 0 && v === E.BOUNDS) bounds = true; else if (n === 1 && bounds && q === p) told.push(v); n++; return u8(v); };
    return w;
  };
  const kill = game.kill.bind(game);
  game.kill = (v, a, w, h, silent) => { kills.push({ who: v, w }); return kill(v, a, w, h, silent); };
  return { game, p, told, kills };
}
const stand = (game, p, x, z) => { Object.assign(p.s, { x, z, y: game.map.heightAt(x, z) + 0.05, vx: 0, vz: 0, vy: 0 }); };
const seconds = (game, s, each = () => {}) => { for (let i = 0; i < Math.round(s * TICK_RATE); i++) { each(); game.update(); } };

test('on foot past the combat line: warned at once, killed by the server after 10 s (KW.BOUNDS)', () => {
  const random = Math.random; Math.random = mulberry32(3);
  try {
    const { game, p, told, kills } = battle(), pb = game.map.playBound;
    assert.equal(SKIRT.guard, 10);
    assert.ok(game.map.hardBound > pb + 100, 'the hard limit is out in the land beyond');
    const x = pb + 6, z = 0;
    seconds(game, 0.2, () => stand(game, p, x, z));
    assert.deepEqual(told, [100], 'told: 10.0 s');
    seconds(game, SKIRT.guard - 0.5, () => stand(game, p, x, z));
    assert.ok(p.alive, 'alive at 9.7 s');
    seconds(game, 0.5, () => stand(game, p, x, z));
    assert.ok(!p.alive, 'dead at 10 s');
    assert.deepEqual(kills.map((k) => k.w), [KW.BOUNDS]);
  } finally { Math.random = random; }
});

test('back inside in time: alive, told so, and the next time out the count starts afresh', () => {
  const random = Math.random; Math.random = mulberry32(5);
  try {
    const { game, p, told, kills } = battle(), pb = game.map.playBound;
    seconds(game, 9, () => stand(game, p, -pb - 4, 30));
    seconds(game, 0.2, () => stand(game, p, -pb + 4, 30));
    assert.deepEqual(told, [100, 255], 'warned, then back in');
    seconds(game, 3, () => stand(game, p, -pb + 4, 30));
    seconds(game, 9, () => stand(game, p, 20, pb + 3));
    assert.ok(p.alive, 'out again for 9 s: still alive (a fresh 10 s)');
    assert.equal(kills.length, 0);
    seconds(game, 1.2, () => stand(game, p, 20, pb + 3));
    assert.ok(!p.alive && kills[0].w === KW.BOUNDS);
    assert.deepEqual(told, [100, 255, 100]);
  } finally { Math.random = random; }
});

test('in a vehicle the same 10 s: the crew dies and the vehicle is wrecked; one left out there empty is wrecked too', () => {
  const random = Math.random; Math.random = mulberry32(7);
  try {
    const { game, p, kills } = battle(), pb = game.map.playBound;
    const jeep = game.vehicles.find((v) => v.type === VT.JEEP && v.alive && v.team === p.team);
    stand(game, p, jeep.x + 1.5, jeep.z);
    assert.ok(game.tryEnter(p), 'in the jeep');
    assert.equal(p.s.veh, jeep.id);
    const park = () => { jeep.x = pb + 20; jeep.z = -40; jeep.y = game.map.heightAt(jeep.x, jeep.z) + 0.2; jeep.vx = jeep.vz = jeep.vy = 0; };
    seconds(game, SKIRT.guard - 0.4, park);
    assert.ok(p.alive && jeep.alive, 'both still there at 9.6 s');
    seconds(game, 0.6, park);
    assert.ok(!p.alive, 'the driver is dead');
    assert.equal(kills[0].w, KW.BOUNDS);
    assert.ok(!jeep.alive, 'the jeep is wrecked');
    // an empty tank rolled out past the line: wrecked after the same time, nobody aboard to blame
    const tank = game.vehicles.find((v) => v.type === VT.TANK && v.alive);
    const out = () => { tank.x = -pb - 15; tank.z = 10; tank.y = game.map.heightAt(tank.x, tank.z) + 0.2; tank.vx = tank.vz = tank.vy = 0; };
    seconds(game, SKIRT.guard - 0.4, out);
    assert.ok(tank.alive, 'still there at 9.6 s');
    seconds(game, 0.6, out);
    assert.ok(!tank.alive, 'wrecked at 10 s');
  } finally { Math.random = random; }
});

test('bots keep to the combat area: a bot set down past the line walks back in', () => {
  const random = Math.random; Math.random = mulberry32(9);
  try {
    const game = new Game({ seed: 1337, bots: 4, log: () => {}, weather: 'clear' });
    for (let i = 0; i < 4 * TICK_RATE; i++) game.update();
    const bot = [...game.players.values()].find((q) => q.bot && q.alive && q.s.veh < 0);
    assert.ok(bot, 'a bot on foot');
    const pb = game.map.playBound;
    Object.assign(bot.s, { x: pb + 8, z: 0, y: game.map.heightAt(pb + 8, 0) + 0.05, vx: 0, vz: 0 });
    for (let i = 0; i < 8 * TICK_RATE && bot.alive; i++) game.update();
    assert.ok(bot.alive, 'not killed by the guard');
    assert.ok(Math.abs(bot.s.x) < pb && Math.abs(bot.s.z) < pb, `back inside (${bot.s.x.toFixed(1)}, ${bot.s.z.toFixed(1)})`);
    // and nothing spawns outside it
    for (const q of game.players.values()) if (q.alive && q.deployment) assert.ok(Math.abs(q.deployment.x) < pb && Math.abs(q.deployment.z) < pb);
  } finally { Math.random = random; }
});
