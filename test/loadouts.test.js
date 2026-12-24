// Class loadouts (PRIMARIES, LOADOUTS; docs/aaa-plan.md Stage 2): a class carries only its own primaries, a soldier
// spawns with the one asked for (its magazine and reserve), the semi-automatics (DMR, shotgun) fire once a pull, the
// primary goes to its owner and to everyone over the wire, and a shotgun's pellets fly in a full pattern that the
// server sums into one hit a victim, hard close up and weak far off.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPlayerState, resetLoadout, stepPlayer, pelletDirection, shotSeed } from '../shared/sim.js';
import { Game } from '../server/game.js';
import { TICK_RATE } from '../shared/constants.js';
import { Writer, Reader, writeSelf, readSelf, quantizeInput } from '../shared/protocol.js';
import { PRIMARIES, LOADOUTS, primaryFor, weaponIn, WEAPONS, BTN, DT, CLASS, KW, KW_NAMES, SLOT, SLOT_ORDER, GRENADE, OPTICS, GRIPS, MUZZLES, attByte, attParts, attachFor, primaryWith } from '../shared/constants.js';

test('each class has three or four primaries of its own, the first the default; anything else falls back to it', () => {
  for (const c of [CLASS.RIFLEMAN, CLASS.MEDIC, CLASS.ENGINEER]) {
    assert.ok(LOADOUTS[c].length >= 3 && LOADOUTS[c].length <= 4);
    for (const i of LOADOUTS[c]) assert.equal(primaryFor(c, i), i);
    assert.equal(primaryFor(c, 99), LOADOUTS[c][0]);
  }
  assert.equal(primaryFor(CLASS.MEDIC, 2), LOADOUTS[CLASS.MEDIC][0], "the medic can't take the LMG");
  for (const P of PRIMARIES) assert.equal(KW_NAMES[P.kw], P.short, `${P.name}: kill-feed name`);
  assert.equal(PRIMARIES[0].mag, WEAPONS[0].mag, 'the AR-7 is the rifle it was');
  assert.ok(LOADOUTS[CLASS.ENGINEER].includes(SHOTGUN) && !LOADOUTS[CLASS.RIFLEMAN].includes(SHOTGUN) && !LOADOUTS[CLASS.MEDIC].includes(SHOTGUN), 'the shotgun is the engineer\'s');
});

test('a soldier spawns with the primary in slot 0, its own magazine and reserve; the other slots unchanged', () => {
  const s = createPlayerState();
  for (let i = 0; i < PRIMARIES.length; i++) {
    resetLoadout(s, i);
    assert.equal(weaponIn(s, 0), PRIMARIES[i]);
    assert.equal(s.mag[0], PRIMARIES[i].mag); assert.equal(s.reserve[0], PRIMARIES[i].reserve);
    assert.equal(weaponIn(s, 1), WEAPONS[1]); assert.equal(weaponIn(s, 2), WEAPONS[2]);
  }
});

const SHOTGUN = PRIMARIES.findIndex((P) => P.id === 'shotgun');
const map = { boxes: [], fences: [], posts: [], wires: [], ammo: [], frames: [], playBound: 180, hardBound: 190, heightAt: () => 5, solidAt: () => 5, queryBoxes: (a, b, c, d, e, f, out) => { out.length = 0; return out; } };
function fireFor(prim, ticks) {
  const s = createPlayerState(); resetLoadout(s, prim);
  Object.assign(s, { alive: 1, y: 5, onGround: 1 });
  let shots = 0;
  for (let i = 0; i < ticks; i++) if (stepPlayer(s, quantizeInput({ buttons: BTN.FIRE, yaw: 0, pitch: 0, mx: 0, mz: 0, weapon: 0 }), map, DT).fired === 0) shots++;
  return { shots, s };
}
test('the DMR and the shotgun fire once a pull; the automatics keep firing at their own rates', () => {
  assert.equal(fireFor(3, 60).shots, 1, 'DMR held: one shot');
  assert.equal(fireFor(SHOTGUN, 60).shots, 1, 'shotgun held: one shot');
  for (const i of [0, 1, 2, 4]) {
    const P = PRIMARIES[i], { shots } = fireFor(i, 60), want = Math.min(P.mag, Math.floor(1 / P.interval));
    assert.ok(Math.abs(shots - want) <= 1, `${P.name}: ${shots} rounds in a second (about ${want})`);
  }
});

test('the primary goes to its owner (self state) exactly', () => {
  const s = createPlayerState(); resetLoadout(s, 2);
  const w = new Writer(); writeSelf(w, s, 100, 0);
  const t = createPlayerState(); readSelf(new Reader(w.bytes()), t);
  assert.equal(t.prim, 2); assert.equal(t.mag[0], 100);
  assert.equal(KW.LMG, PRIMARIES[2].kw);
});

test('a shotgun\'s pellets: the same on every run, the first on the line, the rest a ring within the cone', () => {
  const W = PRIMARIES[SHOTGUN], dir = [0, 0, -1], seed = shotSeed(3, 77);
  assert.equal(W.pellets, 8);
  const a = [], b = [];
  for (let k = 0; k < W.pellets; k++) { a.push(pelletDirection(dir, k, W.pellets, W.pelletSpread, seed)); b.push(pelletDirection(dir, k, W.pellets, W.pelletSpread, seed)); }
  assert.deepEqual(a, b, 'deterministic');
  assert.deepEqual(a[0], dir, 'the first pellet flies on the aimed line');
  const angles = [];
  for (const d of a.slice(1)) {
    const off = Math.acos(Math.min(1, -d[2]));
    assert.ok(off > W.pelletSpread * 0.4 && off <= W.pelletSpread * 1.01, `a pellet ${off.toFixed(4)} rad off the line (cone ${W.pelletSpread})`);
    angles.push(Math.atan2(d[1], d[0]));
  }
  angles.sort((x, y) => x - y);   // spread all round: no gap wider than a third of the circle
  const gaps = angles.map((x, i) => (i ? x - angles[i - 1] : x + 2 * Math.PI - angles[angles.length - 1]));
  assert.ok(Math.max(...gaps) < (2 * Math.PI) / 3, 'a full ring');
});

test('the server sums a shotgun\'s pellets into one hit: most of a soldier\'s health at 5 m, little at 28 m', () => {
  const game = new Game({ seed: 1337, bots: 2, log: () => {}, weather: 'clear' });
  for (let i = 0; i < TICK_RATE; i++) game.update();
  const [shooter, target] = [...game.players.values()];
  for (const p of [shooter, target]) { p.bot = null; if (!p.alive) game.spawn(p, 255); game.leaveVehicle(p, true); }
  shooter.team = 0; target.team = 1;
  let seq = 1;
  const shotAt = (range) => {
    const x = 0, z = 0, h = game.map.heightAt(x, z);
    target.health = 100; target.s.alive = 1;
    const place = () => {
      Object.assign(shooter.s, { x, z, y: h, vx: 0, vy: 0, vz: 0, yaw: 0, onGround: 1, weapon: 0, switchT: 0, cooldown: 0, reload: 0, trigHeld: 0 });
      Object.assign(target.s, { x, z: z - range, y: game.map.heightAt(x, z - range), vx: 0, vy: 0, vz: 0, yaw: 0, onGround: 1 });
    };
    resetLoadout(shooter.s, SHOTGUN);
    for (let i = 0; i < 20; i++) { place(); game.update(); }   // (the target's lag-compensation history where it stands)
    const calls = [], damage = game.damage;
    game.damage = function (victim, amount, ...rest) { calls.push({ victim, amount }); return damage.call(this, victim, amount, ...rest); };
    const ty = target.s.y + 1.2, ey = shooter.s.y + 1.6, pitch = Math.atan2(ty - ey, range);
    shooter.inputs.push({ seq: seq++, buttons: BTN.FIRE, yaw: 0, pitch, mx: 0, mz: 0, weapon: 0, renderTick: game.tick });
    game.update();
    game.damage = damage;
    return calls.filter((c) => c.victim === target);
  };
  const near = shotAt(5);
  assert.equal(near.length, 1, 'one hit for the whole shot');
  assert.ok(near[0].amount >= 60, `${near[0].amount} at 5 m`);
  const far = shotAt(28);
  assert.ok(far.length <= 1);
  assert.ok((far[0]?.amount ?? 0) < 30, `${far[0]?.amount ?? 0} at 28 m`);
});

test('the pistol: a fourth slot every soldier carries, a pull a shot, its rounds to its owner and from an ammo crate', () => {
  const P = WEAPONS[SLOT.PISTOL];
  assert.equal(P.id, 'pistol'); assert.equal(KW_NAMES[P.kw], P.short); assert.equal(KW.PISTOL, P.kw);
  assert.deepEqual([...SLOT_ORDER].sort(), [0, 1, 2, 3], 'the wheel steps through every slot');
  const s = createPlayerState();
  for (let i = 0; i < PRIMARIES.length; i++) { resetLoadout(s, i); assert.equal(s.mag[3], P.mag); assert.equal(s.reserve[3], P.reserve); assert.equal(weaponIn(s, 3), P); }
  // drawn (the switch), then held: one shot
  resetLoadout(s, 0); Object.assign(s, { alive: 1, y: 5, onGround: 1 });
  const step = (buttons, weapon = 3) => stepPlayer(s, quantizeInput({ buttons, yaw: 0, pitch: 0, mx: 0, mz: 0, weapon }), map, DT);
  for (let i = 0; i < 40; i++) step(0);
  assert.equal(s.weapon, 3);
  let shots = 0;
  for (let i = 0; i < 60; i++) if (step(BTN.FIRE).fired === 3) shots++;
  assert.equal(shots, 1, 'held: one shot');
  for (let i = 0; i < 6; i++) { step(0); if (step(BTN.FIRE).fired === 3) shots++; for (let k = 0; k < 10; k++) step(0); }
  assert.equal(s.mag[3], P.mag - shots, 'a round a shot from its own magazine');
  assert.equal(s.mag[0], PRIMARIES[0].mag, 'the rifle untouched');
  // to its owner exactly
  s.reserve[3] = 17;
  const w = new Writer(); writeSelf(w, s, 100, 0);
  const t = createPlayerState(); readSelf(new Reader(w.bytes()), t);
  assert.equal(t.mag[3], s.mag[3]); assert.equal(t.reserve[3], 17); assert.equal(t.weapon, 3);
  // an ammo crate tops it up with the rest
  const crate = { ...map, ammo: [{ x: s.x, y: s.y, z: s.z }] };
  stepPlayer(s, quantizeInput({ buttons: BTN.RELOAD, yaw: 0, pitch: 0, mx: 0, mz: 0, weapon: 3 }), crate, DT);
  assert.equal(s.reserve[3], P.reserve); assert.equal(s.grenades, GRENADE.count);
});

test('attachments: each primary takes only what it may; they change its numbers; the choice reaches its owner and spawns with it', () => {
  const dmr = PRIMARIES.findIndex((P) => P.id === 'dmr'), smg = PRIMARIES.findIndex((P) => P.id === 'smg');
  const all = attByte(2, 1, 1);   // a 3x scope, a vertical grip, a suppressor
  assert.deepEqual(attParts(attachFor(0, all)), [2, 1, 1], 'the AR-7 takes all three');
  assert.deepEqual(attParts(attachFor(dmr, all)), [0, 1, 1], 'the DMR keeps its own scope');
  assert.deepEqual(attParts(attachFor(smg, all)), [2, 0, 1], 'the SMG keeps its own grip');
  const base = primaryWith(0, 0), W = primaryWith(0, all);
  assert.equal(base.recoil, PRIMARIES[0].recoil); assert.equal(base.quiet, false);
  assert.ok(Math.abs(W.recoil - PRIMARIES[0].recoil * GRIPS[1].recoil) < 1e-9, 'the grip takes recoil off');
  assert.equal(W.zoom, OPTICS[2].zoom, "the scope's zoom");
  assert.equal(W.quiet, true); assert.ok(W.dmgFar < PRIMARIES[0].dmgFar, 'a suppressor costs a little reach');
  assert.ok(W.muzzle < PRIMARIES[0].muzzle - 0.1, 'the muzzle moves out past the can');
  assert.equal(primaryWith(0, all), W, 'worked out once');
  // the sim reads them through weaponIn, and the owner gets them exactly
  const s = createPlayerState(); resetLoadout(s, 0, all);
  assert.equal(weaponIn(s, 0), W);
  const w = new Writer(); writeSelf(w, s, 100, 0);
  const t = createPlayerState(); readSelf(new Reader(w.bytes()), t);
  assert.equal(t.att, all); assert.equal(weaponIn(t, 0).zoom, OPTICS[2].zoom);
  // a spawn asking for them gets what its primary may have
  const game = new Game({ seed: 1337, bots: 1, log: () => {}, weather: 'clear' });
  for (let i = 0; i < TICK_RATE; i++) game.update();
  const [p] = game.players.values(); p.bot = null; p.cls = CLASS.RIFLEMAN; p.primChoice = dmr; p.attChoice = all;
  game.spawn(p, 255);
  assert.equal(p.s.prim, dmr); assert.deepEqual(attParts(p.s.att), [0, 1, 1]);
  assert.equal(weaponIn(p.s, 0).quiet, true);
});
