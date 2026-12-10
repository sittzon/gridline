// Strike mode, phase 1 (docs/strike-plan.md): the mode's rules (600 m maps only), the roles swapping each round, the
// base's integrity from what's destroyed, and each way a round is decided - the base flattened, the bombers spent,
// the clock - with bombs dropped by command before anything flies.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../server/game.js';
import { parseRules } from '../server/rules.js';
import { runCommand } from '../server/commands.js';
import { attackerFor, integrityOf } from '../server/strike.js';
import { STRIKE, START_TICKETS } from '../shared/constants.js';
import { levelDefinition } from '../shared/levels.js';
import { Reader } from '../shared/protocol.js';

const quiet = () => {};
const strikeGame = (o = {}) => new Game({ level: 20, mode: 'strike', bots: 0, log: quiet, ...o });   // (Bitter Saddle: 600 m)
const view = (rotation = [1337, 20, 42]) => ({ allowed: () => true, info: (k) => levelDefinition(k), seedMax: 100, saved: [], rotation });

test('rules: strike is played on 600 m maps only', () => {
  const conquest = parseRules({}, view());
  assert.ok(conquest.ok); assert.equal(conquest.rules.mode, 'conquest');
  const s = parseRules({ mode: 'strike' }, view());
  assert.ok(s.ok, s.error);
  assert.deepEqual(s.rules.levels, [20, 42], 'the rotation kept to the big maps');
  assert.equal(parseRules({ mode: 'strike', maps: [1337] }, view()).ok, false, 'a 400 m map refused');
  assert.ok(parseRules({ mode: 'strike', maps: [18, 42] }, view()).ok);
  const r = parseRules({ mode: 'strike', maps: 'random' }, view());
  assert.ok(r.ok && r.rules.levels.length && r.rules.levels.every((k) => levelDefinition(k).size >= STRIKE.size), 'a random draw of big maps');
  assert.equal(parseRules({ mode: 'siege' }, view()).ok, false, 'an unknown mode refused');
});

test('roles swap every round, the first from the seed', () => {
  assert.notEqual(attackerFor(1, 20), attackerFor(2, 20));
  assert.equal(attackerFor(1, 20), attackerFor(3, 20));
  assert.notEqual(attackerFor(1, 20), attackerFor(1, 21));
  const g = strikeGame();
  const first = g.strike.attacker;
  g.restartRound();
  assert.equal(g.strike.attacker, 1 - first, 'the other side attacks the next round');
  assert.ok(g.strike.targets.length >= 3, 'the defenders have targets');
  const hq = g.map.hqs[1 - g.strike.attacker], far = g.map.hqs[g.strike.attacker];
  for (const t of g.strike.targets) assert.ok(Math.hypot(t.x - hq.x, t.z - hq.z) < Math.hypot(t.x - far.x, t.z - far.z), 'every target on the defenders’ side');
});

test('conquest has no strike state', () => {
  const g = new Game({ level: 20, bots: 0, log: quiet });
  assert.equal(g.strike, null);
  assert.equal(g.strikeBomb({}).ok, false);
});

test('integrity follows what is destroyed, and bombing the base flat wins it for the attackers', () => {
  const g = strikeGame(), S = g.strike;
  assert.equal(integrityOf(g.map, S.targets), 1);
  assert.deepEqual(g.tickets, [START_TICKETS, START_TICKETS]);
  let runs = 0;
  while (g.phase === 0 && runs < 60) {
    const before = S.integ, r = g.strikeBomb({ target: runs % S.targets.length });
    assert.ok(r.ok, r.error);
    assert.ok(S.integ <= before + 1e-9, 'integrity never rises under bombs');
    runs++;
  }
  assert.equal(g.phase, 1, `the round over after ${runs} runs`);
  assert.equal(g.winner, S.attacker);
  assert.equal(S.why, 'base');
  assert.ok(S.integ <= STRIKE.flatten);
  assert.equal(g.tickets[1 - S.attacker], Math.round(S.integ * START_TICKETS), 'the defenders’ tickets mirror the base');
});

test('the defenders win when the reserve is spent', () => {
  const g = strikeGame(), S = g.strike;
  for (let i = 0; i < STRIKE.reserve && g.phase === 0; i++) g.strikeBomb({ x: g.map.hqs[S.attacker].x, z: g.map.hqs[S.attacker].z, down: true });   // (on their own side: the base untouched)
  assert.equal(S.reserve, 0);
  assert.equal(g.phase, 1); assert.equal(g.winner, 1 - S.attacker); assert.equal(S.why, 'reserve');
  assert.equal(g.tickets[S.attacker], 0, 'the attackers’ tickets mirror the bombers');
});

test('the defenders win when the clock runs out', () => {
  const g = strikeGame(), S = g.strike;
  S.secs = 0.02;
  for (let i = 0; i < 3; i++) g.update();
  assert.equal(g.phase, 1); assert.equal(g.winner, 1 - S.attacker); assert.equal(S.why, 'time');
});

test('the ground bleed wears the base down while the attackers hold most flags, never into the last stretch', () => {
  const g = strikeGame(), S = g.strike;
  for (const f of g.flags) { f.owner = S.attacker; f.cap = S.attacker ? 1 : -1; }
  const steps = Math.ceil((1 - STRIKE.flatten) / STRIKE.bleed) + 20;
  for (let i = 0; i < steps * 150; i++) { for (const f of g.flags) f.owner = S.attacker; g.updateStrike([S.attacker === 0 ? g.flags.length : 0, S.attacker === 1 ? g.flags.length : 0]); }
  assert.equal(g.phase, 0, 'the bleed alone never ends the round');
  assert.ok(Math.abs(S.integ - (STRIKE.flatten + STRIKE.floor)) < 1e-6, `held at ${S.integ}`);
});

test('the snapshot carries the strike part; the commander’s bomb command', () => {
  const g = strikeGame(), S = g.strike;
  const r = runCommand(g, { cmd: 'bomb', target: 0 }, { admin: true });
  assert.ok(r.ok, r.error);
  g.broadcast();
  const rd = new Reader(g.common.bytes());
  rd.u16(); rd.u16(); assert.equal(rd.u8(), 0); rd.i8(); rd.u16();   // tickets, phase, winner, timer
  rd.u8(); rd.u8(); rd.u8();   // the series
  assert.equal(rd.u8(), 1, 'a strike part');
  assert.equal(rd.u8(), S.attacker);
  assert.equal(rd.u8(), Math.round(S.integ * 200));
  assert.equal(rd.u8(), S.reserve); assert.equal(rd.u8(), 0);
  assert.equal(rd.u16(), Math.ceil(S.secs));
  assert.equal(runCommand(g, { cmd: 'map', level: 1337 }, { admin: true }).ok, false, 'a strike match keeps to the big maps');
});
