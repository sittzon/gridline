// The engine's platform helpers that run without a browser: the frame profiler, the boot log, the mesh-pack loader.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FrameProfiler, BootLog } from '../engine/devtools/profiler.js';
import { loadMeshes } from '../engine/assets/meshes.js';

test('frame profiler: off costs nothing and records nothing; on, stages per frame', async () => {
  const p = new FrameProfiler();
  p.frame(performance.now()); p.mark('a');
  assert.equal(p.acc.size, 0, 'off: no marks kept');
  let shared = null;
  const run = p.run(0.05, { start: (acc) => { shared = acc; }, stop: () => { shared = null; } });
  for (let f = 0; f < 4; f++) {
    p.frame(performance.now());
    const t = performance.now(); while (performance.now() - t < 1);
    p.mark('sim'); p.mark('render');
  }
  assert.ok(shared === p.acc, 'start() gets the stage map to share');
  const r = await run;
  assert.equal(r.frames, 4);
  assert.ok(r.msPerFrame.sim >= 0.9, 'about 1 ms a frame in sim');
  assert.ok(r.msPerFrame.render < r.msPerFrame.sim);
  assert.equal(shared, null, 'stop() ran');
  assert.equal(p.on, false);
});

test('boot log: steps in order, has()', () => {
  const b = new BootLog();
  b.step('one'); b.step('two');
  assert.deepEqual(b.map(([k]) => k), ['one', 'two']);
  assert.ok(b.has('two') && !b.has('three'));
  assert.ok(b[1][1] >= b[0][1]);
});

test('mesh pack: views into one binary at the manifest offsets', async () => {
  const verts = new Float32Array([0, 1, 2, 0, 1, 0, 1, 3, 4, 5, 0, 0, 1, 0.5]);   // two vertices of 7 floats
  const idx = new Uint16Array([0, 1, 1, 0]);
  const bin = new Uint8Array(verts.byteLength + idx.byteLength);
  bin.set(new Uint8Array(verts.buffer), 0); bin.set(new Uint8Array(idx.buffer), verts.byteLength);
  const manifest = { meshes: { box: { vo: 0, vc: 2, io: verts.byteLength, ic: 4, min: [0, 1, 2], max: [3, 4, 5] } } };
  const res = (body) => Promise.resolve(new Response(body));
  const m = await loadMeshes('/m/', { json: res(JSON.stringify(manifest)), bin: res(bin) });
  assert.deepEqual([...m.box.verts], [...verts]);
  assert.deepEqual([...m.box.idx], [0, 1, 1, 0]);
  assert.deepEqual(m.box.max, [3, 4, 5]);
  await assert.rejects(loadMeshes('/m/', { json: Promise.resolve(new Response('', { status: 404 })), bin: res(bin) }), /models.json 404/);
});
