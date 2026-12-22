// MusicTrack's release: a looping track silent for a while lets go of its decoded buffer, and is fetched and decoded
// again when it's wanted; one wanted again sooner, or a cue, keeps it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MusicTrack } from '../audio/music.js';

function fakeCtx() {
  const param = () => ({ value: 0, cancelScheduledValues() {}, setTargetAtTime() {}, setValueAtTime() {} });
  const ctx = { currentTime: 0, decodes: 0, playing: 0,
    async decodeAudioData() { ctx.decodes++; return { duration: 10 }; },
    createGain: () => ({ gain: param(), connect: (n) => n, disconnect() {} }),
    createBufferSource: () => ({ connect: (n) => n, start: () => { ctx.playing++; }, stop: () => { ctx.playing--; } }) };
  return ctx;
}
const settle = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };

test('music: a silent looping track lets its decoded buffer go and gets it back when wanted', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const real = globalThis.fetch; let fetched = 0;
  globalThis.fetch = async () => { fetched++; return { ok: true, arrayBuffer: async () => new ArrayBuffer(8) }; };
  t.after(() => { globalThis.fetch = real; });
  const ctx = fakeCtx(), m = new MusicTrack();
  m.release = 45;
  await m.load({ file: 'a', loopStart: 1, loopEnd: 9 });
  m.attach(ctx, {}); m.level(1); await settle();
  assert.ok(m.buffer && m.playing, 'plays');
  m.level(0, 1); t.mock.timers.tick(20000);
  assert.ok(m.buffer && !m.playing, 'faded out and stopped, the buffer kept so far');
  m.level(1); await settle();
  assert.ok(m.playing); assert.equal(ctx.decodes, 1, 'wanted again soon: nothing decoded');
  t.mock.timers.tick(60000);
  assert.ok(m.buffer, 'the first silence\'s timer doesn\'t take it while it plays');
  m.level(0, 1); t.mock.timers.tick(46000);
  assert.equal(m.buffer, null, 'silent long enough: gone');
  m.level(0, 1); await settle();
  assert.equal(fetched, 1, 'still not wanted: not fetched');
  m.level(0.6); m.level(0.7); await settle();
  assert.ok(m.buffer && m.playing, 'back, and playing');
  assert.deepEqual([fetched, ctx.decodes], [2, 2], 'once, however often it was asked for');
  // let go of, then moved to a new context (AudioCore.rebuild) while silent: fetched only once it's wanted
  m.level(0, 1); t.mock.timers.tick(46000);
  m.detach(); m.attach(fakeCtx(), {}); await settle();
  assert.equal(fetched, 2);
  m.level(1); await settle();
  assert.ok(m.playing);
});

test('music: without release the buffer is kept, and so is a cue\'s', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const real = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) });
  t.after(() => { globalThis.fetch = real; });
  for (const [release, def] of [[0, { file: 'a', loopStart: 1, loopEnd: 9 }], [45, { file: 'c', loop: false }]]) {
    const m = new MusicTrack(); m.release = release;
    await m.load(def); m.attach(fakeCtx(), {}); await settle();
    m.level(0, 1); t.mock.timers.tick(600000);
    assert.ok(m.buffer, def.file);
  }
});
