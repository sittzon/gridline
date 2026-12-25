// The model files as they're sent: packed copies (fieldkit/assets/meshpack.js, shared/charpack.js) the static host makes
// from the plain files in public/models, which every tool reads and writes. Nothing here is kept on disk but the
// host's compressed copies (.static-cache, by content).
//   /models/models-<pack>.pk     a mesh pack: its vertices as the GPU gets them
//   /models/characters-core.pk   the soldiers but for their full-detail level; characters-full.pk that level
//   /models/<class>_fp.pk        a class's first-person arms
// The core also carries the SHA-256 of every class's full-size maps ({ file: hex }): a browser that keeps them prepared
// (public/js/charmaps.js, by that hash) knows from it which it has, without fetching any.
import { createHash } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { encodePack, quantizeMesh, STATIC_LAYOUT, SHEET_LAYOUT } from '../fieldkit/assets/meshpack.js';
import { packCore, packFull, packArms } from '../shared/charpack.js';

const json = (f) => JSON.parse(readFileSync(f, 'utf8'));
const bytes = (f) => { const b = readFileSync(f), u = new Uint8Array(b.byteLength); u.set(b); return u; };   // (a buffer of its own, from 0: aligned)

export function packModels(manifest, k, bin) {
  const meshes = [];
  let sheet = false;   // (any with a place on a texture sheet: the held weapons' lie among the plain ones)
  for (const [name, m] of Object.entries(manifest.meshes)) {
    if ((m.p ?? 0) !== k) continue;
    const floats = m.s || 7; sheet ||= floats === 9;
    const q = quantizeMesh({ floats, verts: new Float32Array(bin.buffer, m.vo, m.vc * floats) });
    if (!q) throw new Error(`${name}: no vertices`);
    meshes.push({ name, verts: new Uint8Array(q.data), idx: new Uint16Array(bin.buffer, m.io, m.ic), o: [...q.quant[0]], s: [...q.quant[1]], stride: q.stride });
  }
  const L = sheet ? SHEET_LAYOUT : STATIC_LAYOUT;
  for (const m of meshes) if (m.stride === L.stride) delete m.stride;
  return encodePack(meshes, L);
}

// -> the static host's `derive` list for a models directory served at `url`
export function modelPacks(dir, url = '/models/') {
  const M = join(dir, 'models.json'), C = join(dir, 'characters.json'), out = [];
  const add = (name, src, man, make, more = []) => out.push({ url: url + name, from: [man, join(dir, src), ...more], replaces: [url + src], make });
  if (existsSync(M)) (json(M).packs || []).forEach((p) => add(p.file.replace(/\.bin$/, '.pk'), p.file, M, () => { const m = json(M); return packModels(m, m.packs.findIndex((q) => q.file === p.file), bytes(join(dir, p.file))); }));
  if (existsSync(C)) {
    const bin = join(dir, 'characters.bin');
    const maps = (man) => Object.values(man.classes).flatMap((c) => [c.albedo, c.normal]).filter((f) => f && existsSync(join(dir, f)));
    add('characters-core.pk', 'characters.bin', C, () => { const man = json(C); return packCore(man, bytes(bin), Object.fromEntries(maps(man).map((f) => [f, createHash('sha256').update(readFileSync(join(dir, f))).digest('hex')]))); }, maps(json(C)).map((f) => join(dir, f)));
    add('characters-full.pk', 'characters.bin', C, () => packFull(json(C), bytes(bin)));
    for (const [name, c] of Object.entries(json(C).classes)) if (c.fp?.file) add(c.fp.file.replace(/\.bin$/, '.pk'), c.fp.file, C, () => packArms(json(C).classes[name].fp, bytes(join(dir, c.fp.file))));
  }
  return out;
}
