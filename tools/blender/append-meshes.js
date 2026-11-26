// Append to the committed models the meshes a new build has that they don't, leaving every committed mesh's bytes as
// they are. Blender's output isn't byte-reproducible (a rebuild of an unchanged script came out with 30 of 323 meshes
// slightly different: float noise in the boolean cuts), so adding meshes by a full rebuild would quietly change others.
//   blender -b --factory-startup --python tools/blender/build_models.py -- <scratch dir>
//   node tools/blender/append-meshes.js public/models <scratch dir>
import { readFileSync, writeFileSync } from 'node:fs';

const [into, from] = process.argv.slice(2);
if (!into || !from) { console.error('usage: node tools/blender/append-meshes.js <committed models dir> <new build dir>'); process.exit(1); }
const A = JSON.parse(readFileSync(`${into}/models.json`)), B = JSON.parse(readFileSync(`${from}/models.json`));
const ab = readFileSync(`${into}/models.bin`), bb = readFileSync(`${from}/models.bin`);
const parts = [ab], added = [];
let len = ab.length;
for (const [name, e] of Object.entries(B.meshes)) {
  if (A.meshes[name]) continue;
  const v = bb.subarray(e.vo, e.vo + e.vc * 28), i = bb.subarray(e.io, e.io + e.ic * 2);   // pos3 normal3 ao1 f32, u16 indices
  const vo = len; parts.push(v); len += v.length;
  const io = len; parts.push(i); len += i.length;
  const pad = (4 - (len % 4)) % 4;
  if (pad) { parts.push(Buffer.alloc(pad)); len += pad; }
  A.meshes[name] = { ...e, vo, io };
  added.push(name);
}
writeFileSync(`${into}/models.bin`, Buffer.concat(parts));
writeFileSync(`${into}/models.json`, JSON.stringify(A));
console.log(`${added.length} meshes added${added.length ? `: ${added.join(' ')}` : ''}`);
