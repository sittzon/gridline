// Red barrels (shared/barrels.js, server/barrels.js): a shot lights one, it burns, then goes up - hurting who's near,
// credited to whoever shot it - and lights the red ones by it; the others break as before.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Game } from '../server/game.js';
import { BARREL, isFuel } from '../shared/barrels.js';
import { C, S, Writer, Reader, readWelcome, mapReady } from '../shared/protocol.js';
import { PROTOCOL_VERSION, KW, TICK_RATE } from '../shared/constants.js';

class WS extends EventEmitter { constructor() { super(); this.open = true; this.bufferedAmount = 0; this.got = []; } send(b) { this.got.push(new Uint8Array(b)); } close() {} terminate() {} recv(b) { this.emit('message', Buffer.from(b), true); } }
const game = new Game({ seed: 1337, bots: 0, log: () => {}, weather: 'clear' });
const join = (name) => {
  const ws = new WS();
  game.handleConnection(ws, name);
  ws.recv(new Writer().u8(C.HELLO).u16(PROTOCOL_VERSION).str('').str(name).u8(0).bytes());
  ws.recv(mapReady(game.mapFile.hash));
  return ws;
};
const run = (n) => { for (let i = 0; i < n; i++) game.update(); };
const barrels = game.map.props.filter((p) => p.t === 'barrel');
const red = barrels.filter(isFuel);

test('some barrels are red, and only those are fuel', () => {
  assert.ok(red.length > 0 && red.length < barrels.length);
  assert.deepEqual([...game.barrels.fuel.keys()].sort(), red.map((p) => p.boxId).sort());
});

test('one shot lights a red barrel; it burns, then goes up and kills an enemy beside it, for the one who shot', () => {
  const a = join('a'); join('b');
  for (const ws of [a]) ws.recv(new Writer().u8(C.SPAWN).u8(255).u8(0).bytes());
  const [p, q] = [...game.players.values()];
  assert.notEqual(p.team, q.team);
  q.conn.recv(new Writer().u8(C.SPAWN).u8(255).u8(0).bytes());
  run(90);
  assert.ok(p.alive && q.alive);
  const kills = [], kill = game.kill.bind(game);
  game.kill = (v, by, w, ...r) => { kills.push([v.id, by?.id, w]); return kill(v, by, w, ...r); };
  const drum = red[0], id = drum.boxId;
  game.shootBox(id, 1, p);
  const start = game.tick, burn = game.barrels.burning.get(id);
  assert.ok(burn, 'alight');
  game.shootBox(id, 50, p);
  assert.equal(game.barrels.burning.get(id).at, burn.at, 'another round changes nothing');
  const late = join('late'), r = new Reader(late.got.find((u) => u[0] === S.WELCOME)); r.u8();
  const w = readWelcome(r);
  assert.equal(w.drums.length, 1); assert.equal(w.drums[0].id, id);
  assert.ok(w.drums[0].left >= BARREL.fuse[0] - 0.1 && w.drums[0].left <= BARREL.fuse[1] + 0.1);
  while (game.map.alive[id] && game.tick < start + 600) {
    q.health = 100;
    Object.assign(q.s, { x: drum.x, y: game.map.heightAt(drum.x, drum.z + 1.4), z: drum.z + 1.4, vx: 0, vz: 0 });
    game.update();
  }
  const secs = (game.tick - start) / TICK_RATE;
  assert.ok(secs >= BARREL.fuse[0] - 0.05 && secs <= BARREL.fuse[1] + 0.05, `after ${secs} s`);
  assert.deepEqual(kills, [[q.id, p.id, KW.BARREL]]);
  assert.equal(game.barrels.burning.size, 0);
  assert.ok(game.destroyed.includes(id));
});

test('a blast lights the red ones by it, sooner; an empty drum just breaks', () => {
  const d = red.find((p) => game.map.alive[p.boxId]);
  game.explode(d.x + 1, d.y + 0.5, d.z, 2, 7.5, 125, 170, 3.6, -1, KW.GRENADE);
  const q = game.barrels.burning.get(d.boxId);
  assert.ok(q && game.map.alive[d.boxId]);
  assert.ok(q.at - game.tick <= BARREL.fuseBlast[1] * TICK_RATE + 1);
  run(120);
  assert.equal(game.map.alive[d.boxId], 0, 'gone up');
  const e = barrels.find((p) => !isFuel(p) && game.map.alive[p.boxId]);
  game.shootBox(e.boxId, 50, { id: 0 });
  assert.equal(game.map.alive[e.boxId], 0);
  assert.ok(!game.barrels.burning.has(e.boxId));
});
