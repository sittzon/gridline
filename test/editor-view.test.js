// The level editor's camera (tools/editor/view.js): the arrow keys move it level over the map, whichever way it looks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { View } from '../tools/editor/view.js';

// (without a page: the constructor hooks into the renderer)
function camera({ yaw = 0, pitch = -1.53, y = 100, ground = 0, half = 200 } = {}) {
  const v = Object.create(View.prototype);
  return Object.assign(v, { BF: { map: { half, heightAt: () => ground } }, pos: [0, y, 0], yaw, pitch, player: null, held: new Set(), last: 0, moves: 0, flown() { this.moves++; } });
}
const run = (v, ...keys) => { v.held = new Set(keys); v.fly(v.last + 50); return v.pos.map((p) => Math.round(p * 1000) / 1000); };

test('the editor’s arrow keys: up the screen and across it, level, looking straight down or not', () => {
  for (const pitch of [-1.53, -0.5, 0.3]) {
    assert.deepEqual(run(camera({ pitch }), 'ArrowUp'), [0, 100, -3.5], 'ahead is north, facing north');
    assert.deepEqual(run(camera({ pitch }), 'ArrowDown'), [0, 100, 3.5]);
    assert.deepEqual(run(camera({ pitch }), 'ArrowRight'), [3.5, 100, 0]);
    assert.deepEqual(run(camera({ pitch }), 'ArrowLeft'), [-3.5, 100, 0]);
  }
  // turned: the screen's own up and right, as W and D are when it looks level
  for (const yaw of [0.7, 2, -2.6]) for (const [arrow, key] of [['ArrowUp', 'KeyW'], ['ArrowRight', 'KeyD'], ['ArrowLeft', 'KeyA'], ['ArrowDown', 'KeyS']]) {
    const a = camera({ yaw, pitch: 0 }), b = camera({ yaw, pitch: 0 });
    run(a, arrow); run(b, key);
    const L = Math.hypot(a.pos[0], a.pos[2]), M = Math.hypot(b.pos[0], b.pos[2]);
    assert.ok((a.pos[0] * b.pos[0] + a.pos[2] * b.pos[2]) / (L * M) > 0.9999, `${arrow} goes ${key}'s way`);
  }
});

test('the editor’s arrow keys: as fast across the picture at any height, Shift faster and C slower, no faster aslant, never off the map', () => {
  const far = (o, ...keys) => { const p = run(camera(o), ...keys); return Math.hypot(p[0], p[2]); }, near = (a, b) => assert.ok(Math.abs(a - b) < 0.002, `${a} ${b}`);
  near(far({ y: 300 }, 'ArrowUp'), 3 * far({ y: 100 }, 'ArrowUp'));
  near(far({ y: 140, ground: 40 }, 'ArrowUp'), far({ y: 100 }, 'ArrowUp'));   // (over the ground, not the sea)
  near(far({ y: 3 }, 'ArrowUp'), 0.7);
  near(far({}, 'ArrowUp', 'ShiftLeft'), 3 * far({}, 'ArrowUp'));
  near(far({}, 'ArrowUp', 'KeyC'), far({}, 'ArrowUp') / 4);
  near(far({}, 'ArrowUp', 'ArrowRight'), far({}, 'ArrowUp'));
  assert.equal(far({}, 'ArrowUp', 'ArrowDown'), 0);
  const v = camera({ y: 400 });
  for (let i = 0; i < 100; i++) run(v, 'ArrowRight', 'ShiftLeft');
  assert.equal(v.pos[0], 260);
  // what's under the pointer is looked at again when the keys moved it, and only then
  const still = v.moves; run(v); run(v, 'ArrowRight'); assert.equal(v.moves, still, 'at the edge, or no key: it didn’t move');
  run(v, 'ArrowLeft'); assert.equal(v.moves, still + 1);
});
