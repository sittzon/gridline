// The model lab's Original level: the characters' full-detail originals (tools/blender/build_original.py) are gitignored,
// so the lab lists only those built on this machine, and serves their files alone.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('the lab lists the originals that are built, and serves nothing else from their folder', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'gl-originals-'));
  process.env.MODEL_LAB_ORIGINALS = dir;
  let lab = null;
  try {
    const man = (n) => JSON.stringify({ classes: { [n]: { map: 8192, lods: [{ ic: 300, vc: 120 }] } } });
    mkdirSync(join(dir, 'rifleman')); writeFileSync(join(dir, 'rifleman/characters.json'), man('rifleman')); writeFileSync(join(dir, 'rifleman/characters.bin'), 'mesh'); writeFileSync(join(dir, 'rifleman/notes.txt'), 'private');
    mkdirSync(join(dir, 'medic')); writeFileSync(join(dir, 'medic/characters.json'), man('medic'));   // (half built: no mesh)
    mkdirSync(join(dir, 'engineer')); writeFileSync(join(dir, 'engineer/characters.json'), '{');
    const { createLab, listOriginals } = await import(`../tools/model-lab/server.js?t=${Date.now()}`);
    const got = await listOriginals(dir);
    assert.deepEqual(Object.keys(got), ['rifleman']);
    assert.equal(got.rifleman.tris, 100); assert.equal(got.rifleman.verts, 120); assert.equal(got.rifleman.map, 8192);
    assert.deepEqual(await listOriginals(join(dir, 'none')), {});
    lab = await createLab({ port: 0, level: '1337', log: () => {} });
    const get = (p) => fetch(`${lab.url}lab/original/${p}`);
    assert.equal(await (await get('rifleman/characters.bin')).text(), 'mesh');
    for (const p of ['rifleman/notes.txt', 'rifleman/medic_albedo.webp', 'rifleman/rifleman_normal.webp', '..%2f..%2fpackage.json', 'rifleman/']) assert.equal((await get(p)).status >= 400, true, p);
  } finally { await lab?.close(); delete process.env.MODEL_LAB_ORIGINALS; rmSync(dir, { recursive: true, force: true }); }
});
