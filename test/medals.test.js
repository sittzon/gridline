// Medals and the round summary (shared/constants.js MEDALS / newStats; server/game.js stat, checkMedals,
// roundSummaries): what a soldier does in a round earns medals once each, told to them (E.MEDAL) and carried in the
// roster; the round's top score is the MVP; a new round starts them over.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../server/game.js';
import { MEDALS, MEDAL_MVP, TICK_RATE, KW } from '../shared/constants.js';
import { E, Reader, readRosterEntry } from '../shared/protocol.js';

const bit = (id) => 1 << MEDALS.findIndex((m) => m.id === id);
function pair() {
  const game = new Game({ seed: 1337, bots: 2, log: () => {}, weather: 'clear' });
  for (let i = 0; i < TICK_RATE; i++) game.update();
  const [a, e] = game.players.values();
  for (const p of [a, e]) { p.bot = null; if (!p.alive) game.spawn(p, 255); game.leaveVehicle(p, true); }
  a.team = 0; e.team = 1;
  return { game, a, e };
}
// kill e (respawned each time) as a, from `dist` metres, with the weapon and a headshot or not
function killOnce(game, a, e, { dist = 20, weapon = KW.RIFLE, head = false } = {}) {
  if (!e.alive) game.spawn(e, 255);
  Object.assign(e.s, { x: a.s.x, y: a.s.y, z: a.s.z - dist });
  game.kill(e, a, weapon, head);
}

test('headshots, a long life, a burst, a long shot and the knife each earn their medal once', () => {
  const { game, a, e } = pair();
  for (let i = 0; i < 4; i++) killOnce(game, a, e, { head: true });
  assert.equal(a.medals & bit('headhunter'), 0, 'four headshots: not yet');
  killOnce(game, a, e, { head: true });
  assert.ok(a.medals & bit('headhunter'), 'five headshots');
  assert.ok(a.medals & bit('rampage'), 'five kills in one life');
  assert.ok(a.medals & bit('triple'), 'three kills within four seconds');
  killOnce(game, a, e, { dist: 160 });
  assert.ok(a.medals & bit('marksman'), 'a kill at 160 m');
  killOnce(game, a, e, { weapon: KW.KNIFE, dist: 1 }); killOnce(game, a, e, { weapon: KW.KNIFE, dist: 1 });
  assert.ok(a.medals & bit('blade'), 'two knife kills');
  assert.equal(a.st.bestLife, 8);
  game.kill(a, e, KW.RIFLE, false);
  assert.equal(a.st.life, 0, 'a death ends the life');
});

test('support work earns its medals; each is told to the soldier once', () => {
  const { game, a } = pair();
  const told = [];
  a.conn = { open: true, send() {} };   // (evTo queues for a soldier with a connection)
  const push = a.events.push.bind(a.events);
  a.events.push = () => { const w = push(); const u8 = w.u8.bind(w); w.u8 = (v) => { if (v === E.MEDAL) w.u8 = (i) => { told.push(i); return u8(i); }; return u8(v); }; return w; };
  for (let i = 0; i < 5; i++) game.stat(a, 'revives');
  game.stat(a, 'revives');
  assert.ok(a.medals & bit('lifesaver'));
  assert.deepEqual(told, [MEDALS.findIndex((m) => m.id === 'lifesaver')], 'told once');
  game.stat(a, 'captures', 3); game.stat(a, 'healed', 300); game.stat(a, 'masts');
  for (const id of ['runner', 'medic', 'demolition']) assert.ok(a.medals & bit(id), id);
});

test('the top score is MVP as the round ends, and a new round starts the medals over', () => {
  const { game, a, e } = pair();
  a.score = 900; e.score = 300; a.st.heads = 3; a.medals = bit('runner');
  game.roundSummaries();
  assert.ok(a.medals & (1 << MEDAL_MVP), 'MVP');
  assert.equal(e.medals & (1 << MEDAL_MVP), 0, 'one MVP');
  game.resetRound();
  for (const p of [a, e]) { assert.equal(p.medals, 0); assert.equal(p.st.heads, 0); }
});

test('the roster carries each soldier\'s medal bits', () => {
  const { game, a } = pair();
  a.medals = bit('runner') | bit('spotter');
  let msg = null;
  a.conn = { open: true, send(b) { msg = b; } }; a.ready = true;
  game.sendRoster(a);
  const r = new Reader(msg); r.u8();
  const n = r.u8(), got = new Map();
  for (let i = 0; i < n; i++) { const e = readRosterEntry(r); got.set(e.id, e.medals); }   // (the shared reader: the entry's other fields move)
  assert.equal(got.get(a.id), a.medals);
});
