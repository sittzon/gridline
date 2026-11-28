// Class loadouts (PRIMARIES, LOADOUTS; docs/aaa-plan.md Stage 2): a class carries only its own primaries, a soldier
// spawns with the one asked for (its magazine and reserve), the semi-automatic DMR fires once a pull, and the primary
// goes to its owner and to everyone over the wire.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPlayerState, resetLoadout, stepPlayer } from '../shared/sim.js';
import { Writer, Reader, writeSelf, readSelf, quantizeInput } from '../shared/protocol.js';
import { PRIMARIES, LOADOUTS, primaryFor, weaponIn, WEAPONS, BTN, DT, CLASS, KW, KW_NAMES } from '../shared/constants.js';

test('each class has three primaries of its own, the first the default; anything else falls back to it', () => {
  for (const c of [CLASS.RIFLEMAN, CLASS.MEDIC, CLASS.ENGINEER]) {
    assert.equal(LOADOUTS[c].length, 3);
    for (const i of LOADOUTS[c]) assert.equal(primaryFor(c, i), i);
    assert.equal(primaryFor(c, 99), LOADOUTS[c][0]);
  }
  assert.equal(primaryFor(CLASS.MEDIC, 2), LOADOUTS[CLASS.MEDIC][0], "the medic can't take the LMG");
  for (const P of PRIMARIES) assert.equal(KW_NAMES[P.kw], P.short, `${P.name}: kill-feed name`);
  assert.equal(PRIMARIES[0].mag, WEAPONS[0].mag, 'the AR-7 is the rifle it was');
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

const map = { boxes: [], fences: [], posts: [], wires: [], ammo: [], frames: [], playBound: 180, hardBound: 190, heightAt: () => 5, solidAt: () => 5, queryBoxes: (a, b, c, d, e, f, out) => { out.length = 0; return out; } };
function fireFor(prim, ticks) {
  const s = createPlayerState(); resetLoadout(s, prim);
  Object.assign(s, { alive: 1, y: 5, onGround: 1 });
  let shots = 0;
  for (let i = 0; i < ticks; i++) if (stepPlayer(s, quantizeInput({ buttons: BTN.FIRE, yaw: 0, pitch: 0, mx: 0, mz: 0, weapon: 0 }), map, DT).fired === 0) shots++;
  return { shots, s };
}
test('the DMR fires once a pull; the automatics keep firing at their own rates', () => {
  assert.equal(fireFor(3, 60).shots, 1, 'DMR held: one shot');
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
