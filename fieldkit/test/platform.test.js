// The engine's platform helpers that run without a browser: the frame profiler, the boot log, the mesh-pack loader.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FrameProfiler, BootLog } from '../devtools/profiler.js';
import { loadMeshes, streamMeshes } from '../assets/meshes.js';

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

test('mesh packs: streamed one pack at a time in the manifest\'s order, each mesh at its offsets in its own pack', async () => {
  const one = (x) => { const v = new Float32Array([x, 0, 0, 0, 1, 0, 1]), i = new Uint16Array([0, 0]), b = new Uint8Array(v.byteLength + i.byteLength); b.set(new Uint8Array(v.buffer)); b.set(new Uint8Array(i.buffer), v.byteLength); return b; };
  const e = (p) => ({ p, vo: 0, vc: 1, io: 28, ic: 2, min: [0, 0, 0], max: [1, 1, 1] });
  const manifest = { packs: [{ name: 'far', file: 'a.bin' }, { name: 'near', file: 'b.bin' }], meshes: { tree_l2: e(0), tree: e(1) } };
  const res = (body) => Promise.resolve(new Response(body));
  const seen = [];
  await streamMeshes('/m/', (meshes, pack, k) => { seen.push([k, pack.name, Object.keys(meshes), meshes[Object.keys(meshes)[0]].verts[0]]); },
    { json: res(JSON.stringify(manifest)), packs: { 'a.bin': res(one(7)), 'b.bin': res(one(9)) } });
  assert.deepEqual(seen, [[0, 'far', ['tree_l2'], 7], [1, 'near', ['tree'], 9]]);
  const all = await loadMeshes('/m/', { json: res(JSON.stringify(manifest)), packs: { 'a.bin': res(one(7)), 'b.bin': res(one(9)) } });
  assert.deepEqual(Object.keys(all).sort(), ['tree', 'tree_l2']);
});
