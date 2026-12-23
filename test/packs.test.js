// The mesh packs as the server sends them (server/packs.js, fieldkit/assets/meshpack.js): each mesh reaches the GPU as
// the plain file's would, to the byte.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { modelPacks } from '../server/packs.js';
import { loadMeshes, streamMeshes, loadPack } from '../fieldkit/assets/meshes.js';
import { quantizeMesh } from '../fieldkit/assets/meshpack.js';

const pub = fileURLToPath(new URL('../public', import.meta.url)), packs = new Map(modelPacks(pub + '/models').map((d) => [d.url, d]));
const buf = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), real = globalThis.fetch;
globalThis.fetch = async (u) => { const b = packs.has(u) ? Buffer.from(packs.get(u).make()) : readFileSync(pub + u); return { ok: true, json: async () => JSON.parse(b), arrayBuffer: async () => buf(b) }; };
test.after(() => { globalThis.fetch = real; });
const eq = (a, b) => Buffer.compare(Buffer.from(a.buffer ?? a, a.byteOffset ?? 0, a.byteLength), Buffer.from(b.buffer ?? b, b.byteOffset ?? 0, b.byteLength)) === 0;

test('every packed mesh is the plain one as the renderer uploads it, to the byte', async () => {
  const plain = await loadMeshes('/models/'), got = {};
  const M = await streamMeshes('/models/', (m) => { Object.assign(got, m); }, null, { packed: true });
  for (const p of M.packs) if (p.lazy) Object.assign(got, await loadPack('/models/', M, p.name, { packed: true }));
  assert.deepEqual(Object.keys(got).sort(), Object.keys(plain).sort());
  for (const [n, m] of Object.entries(plain)) {
    const q = quantizeMesh(m), g = got[n].gpu();
    assert.ok(eq(g.data, q.data), `${n}: vertices`);
    assert.ok(eq(g.quant[0], q.quant[0]) && eq(g.quant[1], q.quant[1]), `${n}: its box`);
    assert.ok(eq(got[n].idx, m.idx), `${n}: indices`);
    assert.deepEqual([got[n].min, got[n].max], [m.min, m.max]);
  }
});
