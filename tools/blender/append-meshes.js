// Append to the committed models the meshes a new build has that they don't, leaving every committed mesh's bytes as
// they are (written as the game's packs: model-packs.js). Blender's output isn't byte-reproducible (a rebuild of an unchanged script came out with 30 of 323 meshes
// slightly different: float noise in the boolean cuts), so adding meshes by a full rebuild would quietly change others.
//   blender -b --factory-startup --python tools/blender/build_models.py -- <scratch dir>
//   node tools/blender/append-meshes.js public/models <scratch dir> [--replace <regexp>]
// --replace takes the meshes whose names match from the new build too (e.g. '_l[12]$': every detail level made again,
// the full meshes kept to the byte). The file is written afresh, every kept mesh's bytes copied as they were.
import { readModels, writeModels } from './model-packs.js';

const args = process.argv.slice(2), r = args.indexOf('--replace'), replace = r >= 0 ? new RegExp(args.splice(r, 2)[1]) : null;
const [into, from] = args;
if (!into || !from) { console.error('usage: node tools/blender/append-meshes.js <committed models dir> <new build dir> [--replace <regexp>]'); process.exit(1); }
// either layout on either side (model-packs.js): the committed models are written back as packs
const A = readModels(into), B = readModels(from);
const list = [], have = new Set(), added = [], replaced = [], missing = [];
for (const name of Object.keys(A.meshes)) {
  if (replace?.test(name)) {
    if (B.meshes[name]) { list.push([name, B.meshes[name], B.data(name)]); replaced.push(name); } else missing.push(name);   // (a level the new build no longer makes is dropped)
  } else list.push([name, A.meshes[name], A.data(name)]);
  have.add(name);
}
for (const name of Object.keys(B.meshes)) if (!have.has(name) && !missing.includes(name)) { list.push([name, B.meshes[name], B.data(name)]); added.push(name); }
const packs = writeModels(into, list, A.manifest);
console.log(`packs: ${packs.map((p) => `${p.name} ${(p.bytes / 1e6).toFixed(2)} MB`).join(', ')}`);
console.log(`${added.length} meshes added${added.length ? `: ${added.join(' ')}` : ''}`);
if (replace) console.log(`${replaced.length} replaced${missing.length ? `; ${missing.length} no longer built, dropped: ${missing.join(' ')}` : ''}`);
