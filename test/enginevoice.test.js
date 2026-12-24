// The vehicles' engine voices (public/js/audio.js engine / pruneEngines), kept by the vehicle's number: on a new map
// that number may be another kind of vehicle's. Played into a stand-in for WebAudio that only notes what was done.
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
const root = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');
registerHooks({ resolve: (s, c, next) => next(/^\/(fieldkit|shared)\//.test(s) ? pathToFileURL(root + s).href : s, c) });   // (the browser's absolute imports)
globalThis.window ??= globalThis;
const { Audio } = await import('../public/js/audio.js');

function standIn() {
  const param = () => ({ value: 0, target: null, setTargetAtTime(v) { this.target = v; }, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, cancelScheduledValues() {}, setValueCurveAtTime() {} });
  const node = (own = {}) => new Proxy({ connect: (d) => d, disconnect() { this.gone = true; }, start() {}, stop(at) { this.stopped = at ?? 0; }, setPosition() {}, setOrientation() {}, addEventListener() {}, ...own }, {
    get: (o, k) => (k in o || typeof k === 'symbol' || ['onended', 'gone', 'stopped'].includes(k) ? o[k] : (o[k] = param())) });
  const buffer = (n, len, rate) => { const d = Array.from({ length: n }, () => new Float32Array(len)); return { length: len, sampleRate: rate, duration: len / rate, numberOfChannels: n, getChannelData: (i) => d[i], copyToChannel() {} }; };
  return new Proxy({ currentTime: 0, sampleRate: 8000, state: 'running', destination: node(), listener: node(), createBuffer: buffer, resume: async () => {} }, {
    get: (o, k) => (k in o || typeof k !== 'string' ? o[k] : k.startsWith('create') ? () => node() : undefined) });
}
const AT = [3, 1, 4], HELI = 2, HC40 = 7, KINDS = { tank: 0, jeep: 1, helicopter: HELI, boat: 4, transport: HC40 };

test('a vehicle number that comes back as another kind of vehicle gets a voice of its own', () => {
  for (const [was, a] of Object.entries(KINDS)) for (const [is, b] of Object.entries(KINDS)) {
    if (a === b) continue;
    const audio = new Audio(), ctx = standIn(); audio.init(ctx);
    const play = (type, frame) => { ctx.currentTime = frame / 60; audio.engine(5, type, AT, 0.6, 6, frame, 25); audio.pruneEngines(frame); };
    for (let f = 1; f <= 5; f++) play(a, f);
    const old = audio.engines.get(5);
    for (let f = 6; f <= 10; f++) play(b, f);   // (the next frame: too soon for the old one to have been given up)
    const now = audio.engines.get(5);
    assert.notEqual(now, old, `${was} -> ${is}: a new voice`); assert.equal(now.type, b);
    assert.ok(now.out.gain.target > 0, `${was} -> ${is}: heard`);
    assert.equal(old.out.gain.target, 0, `${was} -> ${is}: the old one fades`);
    for (const s of old.sources) assert.ok(s.stopped >= 0, `${was} -> ${is}: and stops`);
    old.sources[0].onended(); assert.ok(old.out.gone, 'and is let go of');
    assert.equal(audio.engines.size, 1);
  }
});

test('the same vehicle keeps its voice, and one no longer heard is given up', () => {
  const audio = new Audio(), ctx = standIn(); audio.init(ctx);
  audio.engine(5, 1, AT, 1, 5, 1); const e = audio.engines.get(5);
  audio.engine(5, 1, AT, 1, 9, 2); audio.pruneEngines(2); assert.equal(audio.engines.get(5), e);
  audio.pruneEngines(40); assert.equal(audio.engines.size, 0); assert.ok(e.out.gone);
});

test('with every voice in use, a number that changes kind still gets its own', () => {
  const audio = new Audio(), ctx = standIn(); audio.init(ctx);
  for (let id = 0; id < 9; id++) audio.engine(id, 1, AT, 0, 0, 1);
  assert.equal(audio.engines.size, 8);
  audio.engine(3, HELI, AT, 1, 0, 2, 25); assert.equal(audio.engines.get(3).type, HELI); assert.equal(audio.engines.size, 8);
});
