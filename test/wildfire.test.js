// Wildfire (server/wildfire.js): lightning lands on trees and may set them alight, fire spreads to neighbouring
// foliage and burns out, soldiers standing in it get burnt, and a client joining mid-fire is told what's alight.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Game } from '../server/game.js';
import { Wildfire, FIRE } from '../server/wildfire.js';
import { createMap } from '../shared/mapgen.js';
import { C, S, Writer, Reader, readWelcome, mapReady } from '../shared/protocol.js';
import { PROTOCOL_VERSION, KW, BOOM } from '../shared/constants.js';
import { mulberry32 } from '../fieldkit/core/math.js';

const map = createMap(1337);
const still = { wet: 0, windDir: 0, windSpeed: 0 };

test('lightning lands on a tall tree near it, and only kindles fuel', () => {
  const wf = new Wildfire(map, mulberry32(3));
  const t = map.trees[100];
  const at = wf.strike(t.x + 3, t.z - 2);
  assert.ok(at.hit && at.hit.kind === 0, 'it found a tree');
  assert.ok(Math.hypot(at.x - t.x, at.z - t.z) < FIRE.strikeTree, 'near where it struck');
  assert.equal(at.x, at.hit.x); assert.equal(at.z, at.hit.z);
  let lit = 0;
  for (let i = 0; i < 200; i++) { const w = new Wildfire(map, mulberry32(i)); if (w.kindle(w.strike(t.x, t.z).hit)) lit++; }
  assert.ok(lit > 40 && lit < 110, `about a third of strikes on a tree set it alight (${lit} of 200)`);
  const open = new Wildfire(map, mulberry32(1)).strike(9999, 9999);
  assert.equal(open.hit, null, 'open ground: nothing to hit');
});

test('fire spreads to neighbouring foliage, faster dry than soaked, and burns out', () => {
  const run = (wet, seed) => {
    const wf = new Wildfire(map, mulberry32(seed));
    // the tree with the most fuel round it
    const crowded = wf.items.filter((it) => it.kind === 0).map((it) => { let n = 0; wf.near(it.x, it.z, 8, () => n++); return [n, it]; }).sort((a, b) => b[0] - a[0])[0][1];
    wf.ignite(crowded, 0);
    for (let s = 0; s < 60 * 900 && wf.burning.length; s++) wf.update(1 / 60, { ...still, wet });
    assert.equal(wf.burning.length, 0, 'every fire burns out');
    for (const it of wf.burnt) assert.equal(it.state, 2);
    return wf.burnt.length;
  };
  let dry = 0, wet = 0;
  for (let i = 0; i < 12; i++) { dry += run(0, i); wet += run(1, i); }
  assert.ok(dry > 12 * 3, `a dry fire spreads (${dry / 12} burnt on average)`);
  assert.ok(wet < dry, `rain holds it back (${wet / 12} soaked against ${dry / 12} dry)`);
});

test('rockets, grenades and shells sometimes set a tree beside them alight; bigger blasts more often, rain less', () => {
  const t = map.trees[200];
  const wf = new Wildfire(map);
  const rate = (boom, wet = 0, dx = 0.2) => {
    let n = 0;
    for (let i = 0; i < 2000; i++) {
      wf.rng = mulberry32(i);
      const lit = wf.blast(t.x + dx, t.y + 1, t.z, boom, wet);
      if (lit) { n++; lit.state = 0; wf.burning.length = 0; }
    }
    return n / 2000;
  };
  const g = rate(BOOM.GRENADE), r = rate(BOOM.ROCKET), sh = rate(BOOM.SHELL);
  assert.ok(g > 0.01 && g < r && r < sh && sh < 0.15, `grenade ${g}, rocket ${r}, shell ${sh}`);
  assert.ok(rate(BOOM.SHELL, 1) < sh * 0.6, 'soaked: much less often');
  assert.equal(rate(BOOM.SHELL, 0, 12), 0, 'out of reach: never');
  assert.equal(rate(BOOM.VEHICLE), 0, 'only the blast types FIRE.blast lists');
  assert.equal(new Wildfire(map).blast(t.x, t.y + t.h + 8, t.z, BOOM.SHELL), null, 'high above the crown: never');
});

test('a burning tree that is knocked down goes out; a fallen one never catches', () => {
  const wf = new Wildfire(map, mulberry32(5));
  const it = wf.items.find((q) => q.kind === 0);
  wf.ignite(it, 0);
  map.alive[it.boxId] = 0;
  try {
    wf.update(1 / 60, still);
    assert.equal(it.state, 2);
    const other = wf.items.filter((q) => q.kind === 0)[1];
    map.alive[other.boxId] = 0;
    assert.equal(wf.ignite(other, 0), null);
    map.alive[other.boxId] = 1;
  } finally { map.alive[it.boxId] = 1; }
});

test('a soldier in a burning bush is burnt (KW.FIRE); the welcome lists what is alight and burnt', () => {
  const random = Math.random;
  Math.random = mulberry32(11);
  try {
    const game = new Game({ seed: 1337, bots: 0, log: () => {}, weather: 'clear' });
    class WS extends EventEmitter { constructor() { super(); this.open = true; this.bufferedAmount = 0; this.got = []; } send(b) { this.got.push(new Uint8Array(b)); } close() {} terminate() {} recv(b) { this.emit('message', Buffer.from(b), true); } }
    const ws = new WS();
    game.handleConnection(ws, 'a');
    ws.recv(new Writer().u8(C.HELLO).u16(PROTOCOL_VERSION).str('').str('tester').u8(0).bytes());
    ws.recv(mapReady(game.mapFile.hash));
    ws.recv(new Writer().u8(C.SPAWN).u8(255).u8(0).bytes());
    for (let i = 0; i < 90; i++) game.update();
    const p = [...game.players.values()][0];
    assert.ok(p.alive, 'deployed');
    const wf = game.wildfire, bush = wf.items.find((it) => it.kind === 1 && it.r > 1.2);
    wf.ignite(bush, 0);
    const done = wf.items.find((it) => it.kind === 0);
    wf.ignite(done, 0); done.t0 -= done.dur; wf.update(0, still);   // (one already burnt out)
    bush.t0 -= bush.dur * 0.3;   // (at full heat)
    const hurt = [];
    const dmg = game.damage.bind(game);
    game.damage = (v, a, att, w, h) => { if (v === p) hurt.push(w); return dmg(v, a, att, w, h); };
    for (let i = 0; i < 60; i++) { Object.assign(p.s, { x: bush.x, y: bush.y, z: bush.z, vx: 0, vz: 0 }); game.update(); }
    assert.ok(hurt.length >= 3 && hurt.every((w) => w === KW.FIRE), `burnt in 3 hp bites (${hurt.length} in a second)`);
    // a client joining now
    const late = new WS();
    game.handleConnection(late, 'b');
    late.recv(new Writer().u8(C.HELLO).u16(PROTOCOL_VERSION).str('').str('late').u8(0).bytes());
    late.recv(mapReady(game.mapFile.hash));
    const welcome = late.got.find((u) => u[0] === S.WELCOME);
    const r = new Reader(welcome); r.u8();
    const w = readWelcome(r);
    assert.deepEqual(w.burning.map((f) => [f.kind, f.i]), [[1, bush.i]]);
    assert.ok(w.burning[0].age >= Math.floor(bush.dur * 0.3) && w.burning[0].dur === bush.dur);
    assert.deepEqual(w.burnt, [{ kind: 0, i: done.i }]);
  } finally { Math.random = random; }
});
