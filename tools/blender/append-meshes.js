// Append to the committed models the meshes a new build has that they don't, leaving every committed mesh's bytes as
// they are. Blender's output isn't byte-reproducible (a rebuild of an unchanged script came out with 30 of 323 meshes
// slightly different: float noise in the boolean cuts), so adding meshes by a full rebuild would quietly change others.
//   blender -b --factory-startup --python tools/blender/build_models.py -- <scratch dir>
//   node tools/blender/append-meshes.js public/models <scratch dir> [--replace <regexp>]
// --replace takes the meshes whose names match from the new build too (e.g. '_l[12]$': every detail level made again,
// the full meshes kept to the byte). The file is written afresh, every kept mesh's bytes copied as they were.
import { readFileSync, writeFileSync } from 'node:fs';

const args = process.argv.slice(2), r = args.indexOf('--replace'), replace = r >= 0 ? new RegExp(args.splice(r, 2)[1]) : null;
const [into, from] = args;
if (!into || !from) { console.error('usage: node tools/blender/append-meshes.js <committed models dir> <new build dir> [--replace <regexp>]'); process.exit(1); }
const A = JSON.parse(readFileSync(`${into}/models.json`)), B = JSON.parse(readFileSync(`${from}/models.json`));
const ab = readFileSync(`${into}/models.bin`), bb = readFileSync(`${from}/models.bin`);
const parts = [], out = {}, added = [], replaced = [], missing = [];
let len = 0;
const put = (name, e, bin) => {
  const v = bin.subarray(e.vo, e.vo + e.vc * 28), i = bin.subarray(e.io, e.io + e.ic * 2);   // pos3 normal3 ao1 f32, u16 indices
  const vo = len; parts.push(v); len += v.length;
  const io = len; parts.push(i); len += i.length;
  const pad = (4 - (len % 4)) % 4;
  if (pad) { parts.push(Buffer.alloc(pad)); len += pad; }
  out[name] = { ...e, vo, io };
};
for (const [name, e] of Object.entries(A.meshes)) {
  if (replace?.test(name)) {
    if (B.meshes[name]) { put(name, B.meshes[name], bb); replaced.push(name); } else missing.push(name);   // (a level the new build no longer makes is dropped)
  } else put(name, e, ab);
}
for (const [name, e] of Object.entries(B.meshes)) if (!out[name] && !missing.includes(name)) { put(name, e, bb); added.push(name); }
A.meshes = out;
writeFileSync(`${into}/models.bin`, Buffer.concat(parts));
writeFileSync(`${into}/models.json`, JSON.stringify(A));
console.log(`${added.length} meshes added${added.length ? `: ${added.join(' ')}` : ''}`);
if (replace) console.log(`${replaced.length} replaced${missing.length ? `; ${missing.length} no longer built, dropped: ${missing.join(' ')}` : ''}`);
