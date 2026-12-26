// Append to the committed models the meshes a new build has that they don't, leaving every committed mesh's bytes as
// they are (written as the game's packs: model-packs.js). Blender's output isn't byte-reproducible (a rebuild of an unchanged script came out with 30 of 323 meshes
// slightly different: float noise in the boolean cuts), so adding meshes by a full rebuild would quietly change others.
//   blender -b --factory-startup --python tools/blender/build_models.py -- <scratch dir>
//   node tools/blender/append-meshes.js public/models <scratch dir> [--replace <regexp>]
// --replace takes the meshes whose names match from the new build too (e.g. '_l[12]$': every detail level made again,
// the full meshes kept to the byte). The file is written afresh, every kept mesh's bytes copied as they were.
//
// Every mesh written loses the triangles no camera can see (tools/model-lab/hidden.js: no ray from them gets out of
// the mesh - a hoop's caps inside a barrel, a bolt's shank inside a hull, zero-area slivers; on the _l1 / _l2 levels
// faces pressed between parts as well), once: the entry is marked `cull` and kept to the byte after. Meshes seen through or from inside are left
// whole (NO_CULL). `append-meshes.js public/models public/models` culls whatever isn't yet.
//
// What the vehicles and the weapons were drawn from before they were modelled in full (GONE: tools/blender/vehicles/, weapons/)
// is left out, whichever side has it: build_models.py still makes them, some beside what's still used (the jeeps' gun).
import { readModels, writeModels, floatsOf } from './model-packs.js';
import { hiddenParallel } from '../model-lab/hidden.js';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { etc2Of, encodeMap, upToDate } from './etc2-maps.js';

// glass and lamp lenses (drawn see-through: what's behind a pane of the same mesh shows), the fern (decimated whole,
// leaves back to back), the transport plane's hold (its lining is seen from inside, through the ramp)
const NO_CULL = /(glass|lamps|lens)(_l[12])?$|^fern/;
async function cull(name, e, d) {
  if (e.cull || NO_CULL.test(name)) return [e, d];
  const S = floatsOf(e), V = new Float32Array(d.v.buffer.slice(d.v.byteOffset, d.v.byteOffset + d.v.length));
  const I = e.u32 ? new Uint32Array(d.i.buffer.slice(d.i.byteOffset, d.i.byteOffset + d.i.length)) : new Uint16Array(d.i.buffer.slice(d.i.byteOffset, d.i.byteOffset + d.i.length));
  const pos = new Float32Array(e.vc * 3); for (let k = 0; k < e.vc; k++) for (let j = 0; j < 3; j++) pos[k * 3 + j] = V[k * S + j];
  const hid = await hiddenParallel(pos, I);
  // (a full-detail mesh, seen close, keeps what's hidden only by a part pressed on it: a seam's hairline crevices; its
  // levels, 20 m off and more, lose those too)
  const far = /_l[12]$/.test(name);
  const keep = []; for (let t = 0; t < I.length / 3; t++) if (!(hid[t] === 1 || (far && hid[t] === 2))) keep.push(I[t * 3], I[t * 3 + 1], I[t * 3 + 2]);
  if (!keep.length) return [{ ...e, cull: 1 }, d];   // (nothing seen at all: leave it, something is odd)
  const remap = new Int32Array(e.vc).fill(-1), verts = [];
  for (const k of keep) if (remap[k] < 0) { remap[k] = verts.length; verts.push(k); }
  const nv = new Float32Array(verts.length * S); verts.forEach((k, n) => nv.set(V.subarray(k * S, k * S + S), n * S));
  const ni = (e.u32 ? Uint32Array : Uint16Array).from(keep, (k) => remap[k]);
  const min = [0, 1, 2].map((j) => +Math.min(...verts.map((k) => V[k * S + j])).toFixed(4)), max = [0, 1, 2].map((j) => +Math.max(...verts.map((k) => V[k * S + j])).toFixed(4));
  culled.push([name, e.ic / 3 - keep.length / 3]);
  return [{ ...e, vc: verts.length, ic: keep.length, min, max, cull: 1 }, { v: Buffer.from(nv.buffer), i: Buffer.from(ni.buffer) }];
}
const culled = [];

const GONE = /^(?:(?:tankb?|helib?|apcb?|aab?|thelib?|boat|at|emp|pumpjack)_\w+|gondola_\w+|(?:derrick(?:_deck|_house)?|oil_tank_trim|pipe_(?:elbow|tee|flange|valve|support))(?:_l[12])?$|(?:plane_(?:glass|gear|bay)|aw_\w+_(?:dark|paint))(?:_l[12])?$|(?:radome|radar_trim|radar_antenna)(?:_l[12])?$|cable_(?:station_(?:base|roof|trim|glass)|pylon|sheaves|bullwheel(?:_frame)?)(?:_l[12])?|jeepb?_(?!mg(?:box)?(?:_l[12])?$)\w+|(?:hub|tyre|rifle_steel|rifle_poly|gun_[a-z]+_(?:steel|poly|shells|brass|mag_brass)|knife_(?:blade|grip)|grenade_fuze|launcher_gear|rocket_tip)(?:_l[12])?)$/;

const args = process.argv.slice(2), r = args.indexOf('--replace'), replace = r >= 0 ? new RegExp(args.splice(r, 2)[1]) : null;
const [into, from] = args;
if (!into || !from) { console.error('usage: node tools/blender/append-meshes.js <committed models dir> <new build dir> [--replace <regexp>]'); process.exit(1); }
// either layout on either side (model-packs.js): the committed models are written back as packs
const A = readModels(into), B = readModels(from);
const list = [], have = new Set(), added = [], replaced = [], missing = [];
const kept = (name) => A.meshes[name]?.sheet && B.meshes[name] && !B.meshes[name].sheet;   // (nor does a rebuild take a sheet mesh's place: `rifle`, `mag`, `att_holo` are still its names)
const dropped = [];
for (const name of Object.keys(A.meshes)) {
  if (GONE.test(name)) { dropped.push(name); continue; }
  if (replace?.test(name) && !kept(name)) {
    if (B.meshes[name]) { list.push([name, B.meshes[name], B.data(name)]); replaced.push(name); } else missing.push(name);   // (a level the new build no longer makes is dropped)
  } else list.push([name, A.meshes[name], A.data(name)]);
  have.add(name);
}
for (const name of Object.keys(B.meshes)) if (!have.has(name) && !missing.includes(name) && !GONE.test(name)) { list.push([name, B.meshes[name], B.data(name)]); added.push(name); }
for (const m of list) [m[1], m[2]] = await cull(m[0], m[1], m[2]);
// a build's texture sheets (tools/blender/vehicles/sheet.py): the maps copied in, the full ones' hashes noted for the
// browsers that keep them prepared (public/js/charmaps.js), the half-size ones compressed for phones (etc2-maps.js)
const sheets = { ...A.manifest.sheets };
for (const [name, S] of Object.entries(B.manifest.sheets || {})) {
  if (resolve(into) !== resolve(from)) for (const f of ['albedo', 'normal', 'albedoSmall', 'normalSmall'].map((k) => S[k])) if (existsSync(join(from, f))) copyFileSync(join(from, f), join(into, f));
  sheets[name] = { ...S, hash: Object.fromEntries(['albedo', 'normal'].map((k) => [k, createHash('sha256').update(readFileSync(join(into, S[k]))).digest('hex')])) };
  for (const k of ['albedoSmall', 'normalSmall']) if (!upToDate(join(into, S[k]))) { encodeMap(join(into, S[k])); console.log(`${etc2Of(S[k])} written`); }
}
const packs = writeModels(into, list, { ...A.manifest, ...(Object.keys(sheets).length ? { sheets } : {}) });
console.log(`packs: ${packs.map((p) => `${p.name} ${(p.bytes / 1e6).toFixed(2)} MB`).join(', ')}`);
if (dropped.length) console.log(`${dropped.length} meshes no longer drawn left out`);
console.log(`${added.length} meshes added${added.length ? `: ${added.join(' ')}` : ''}`);
if (culled.length) console.log(`${culled.length} meshes culled: ${culled.reduce((s, [, n]) => s + n, 0)} hidden triangles out`);
if (replace) console.log(`${replaced.length} replaced${missing.length ? `; ${missing.length} no longer built, dropped: ${missing.join(' ')}` : ''}`);
