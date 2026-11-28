// SampleBank: manifest reading, the format fallback, decoding once per sample rate, and play()'s fallback contract.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SampleBank } from '../audio/samples.js';

function fakeFetch(files) {
  const asked = [];
  const f = async (url) => {
    asked.push(url);
    const body = files[url];
    if (body === undefined) return { ok: false, status: 404 };
    return { ok: true, status: 200, json: async () => body, arrayBuffer: async () => new TextEncoder().encode(body).buffer };
  };
  return { f, asked };
}
function fakeCtx(sampleRate = 48000) {
  const ctx = {
    sampleRate, decodes: 0, started: [],
    async decodeAudioData(bytes) {
      ctx.decodes++;
      const text = new TextDecoder().decode(bytes);
      if (text.startsWith('bad')) throw new Error('cannot decode');
      return { duration: 0.5, text };
    },
    createBufferSource() { return { playbackRate: { value: 1 }, connect: (n) => n, start: (...a) => ctx.started.push(a) }; },
    createGain() { return { gain: { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {} }, connect: (n) => n }; },
  };
  return ctx;
}

test('sample bank: loads, falls back to the next format, decodes once per rate', async (t) => {
  const { f, asked } = fakeFetch({
    '/s/sounds.json': { formats: ['ogg', 'm4a'], sounds: { shot: { files: ['shot_1', 'shot_2'], gain: 0.5 }, empty: { files: [] } } },
    '/s/shot_1.ogg': 'one', '/s/shot_2.ogg': 'bad ogg', '/s/shot_2.m4a': 'two',
  });
  const realFetch = globalThis.fetch; globalThis.fetch = f;
  t.after(() => { globalThis.fetch = realFetch; });
  const bank = new SampleBank();
  const ctx = fakeCtx();
  const early = bank.decode(ctx);   // asked before load(): waits for it
  await bank.load('/s/sounds.json', '/s/');
  await early;
  assert.ok(bank.has('shot', 48000));
  assert.ok(!bank.has('empty', 48000), 'a sound with no files is not there');
  assert.ok(!bank.has('shot', 44100), 'not decoded at that rate yet');
  assert.ok(!asked.includes('/s/shot_1.m4a'), 'the fallback format is fetched only when needed');
  assert.ok(asked.includes('/s/shot_2.m4a'));
  const n = ctx.decodes;
  await bank.decode(fakeCtx());   // another context at the same rate: nothing decoded again
  assert.equal(ctx.decodes, n);
  assert.ok(bank.play(ctx, {}, 1, 'shot', { pick: 1 }));
  assert.equal(ctx.started.length, 1);
  assert.equal(bank.play(ctx, {}, 1, 'nothing'), null, 'an unknown sound leaves the synth to play');
  bank.off = true;
  assert.ok(!bank.has('shot', 48000));
  assert.equal(bank.play(ctx, {}, 1, 'shot'), null);
});

test('sample bank: a missing manifest leaves it empty', async (t) => {
  const { f } = fakeFetch({});
  const realFetch = globalThis.fetch, realWarn = console.warn; globalThis.fetch = f; console.warn = () => {};
  t.after(() => { globalThis.fetch = realFetch; console.warn = realWarn; });
  const bank = new SampleBank();
  await bank.load('/nowhere/sounds.json', '/nowhere/');
  await bank.decode(fakeCtx());
  assert.deepEqual(bank.ids(), []);
});
