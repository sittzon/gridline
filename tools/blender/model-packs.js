// The mesh pack's files on disk, in either layout (Node only):
//   one binary   models.json { meshes: { name: { vo, vc, io, ic, min, max } } } + models.bin (a Blender build's output)
//   packs        models.json { packs: [{ name, file }], meshes: { name: { p, vo, vc, io, ic, min, max } } } + one file a
//                pack (the game's: public/models), offsets within the mesh's own pack p
// The game loads the packs in their order (fieldkit/assets/meshes.js streamMeshes), drawing with each as it arrives,
// so the order is what's needed first (PACKS):
//   far   every mesh's far level (_l2), and the small meshes that have no levels: the whole battlefield at the title's
//         distances (~2.4 MB of the 15)
//   sheets-far   the middle and far levels of the vehicles drawn with a texture sheet (an entry's `sheet`; two floats
//         more a vertex, its place on the sheet: `s` 9, tools/blender/vehicles/)
//   arms  the held weapons at full detail (first person, the moment one deploys)
//   mid   the middle levels (_l1)
//   near  every other full mesh (vehicles, structures and props up close)
//   sheets   the sheet vehicles at full detail
// Until a mesh's own level has arrived the game draws the best one it has (renderer.installMeshes).
// After them, the scenery past the edge in packs of its own, every level of a mesh together, fetched only for the
// biome being played (lazy: streamMeshes skips them; main.js loadShowMeshes asks for its biome's, SHOW_PACKS):
//   show-all          on every biome (wind turbines, bombers)
//   show-land         every biome but the archipelago (airship, viaduct and train, howitzers, kite balloons)
//   show-countryside, show-desert, show-alpine, show-islands   each biome's own
// The solid showpieces (carrier and its jet, dam, power station, refinery, launch site, the wreck) stay in the packs
// above: they're met in play, and the transport plane carries the airdrop
import { readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';

export const PACKS = ['far', 'sheets-far', 'arms', 'mid', 'near', 'sheets'];
// a scenery mesh's pack group, by its name's prefix (each listed group a pack 'show-<group>'); the game's SHOW_PACKS in
// main.js names which a biome loads
export const SHOW_GROUPS = { all: ['wt', 'bb'], land: ['as', 'vd', 'tr', 'hz', 'kb'], countryside: ['ca'], desert: ['cs', 'bx', 'radar', 'oil'], alpine: ['rt', 'sj', 'hb', 'cable'],
  islands: ['fw', 'pt', 'or', 'yt', 'ws', 'hs', 'lc'], wreck: ['aw'], wood: ['wd'] };
const GROUP_OF = new Map(Object.entries(SHOW_GROUPS).flatMap(([g, l]) => l.map((pre) => [pre, g])));
export const groupOf = (name) => GROUP_OF.get(name.split('_')[0]) ?? null;
const ARMS = /^(rifle|mag|gun_|att_|launcher|rocket|knife|grenade|hand_)/;
// a mesh's pack among PACKS (its name; names: every mesh's; e: its entry)
export function packOf(name, names, e = null) {
  const base = name.replace(/_l[12]$/, ''), levels = names.has(base + '_l1') || names.has(base + '_l2');
  if (e?.sheet && !ARMS.test(base)) return /_l[12]$/.test(name) ? 'sheets-far' : 'sheets';   // (a held weapon's go where the other weapons' do: it's in the hands from the first moment)
  if (/_l2$/.test(name)) return 'far';
  // a mesh with no levels goes with the far levels (it's all there is of it at any distance) - but not a held weapon's
  // markings (<gun>_marks / _stamps: drawn at full detail only, in first person), which go with the arms: they had been
  // 745 KB of the pack every page prefetches at load
  if (!levels) return ARMS.test(base) && /_(marks|stamps)$/.test(base) ? 'arms' : 'far';
  if (/_l1$/.test(name)) return 'mid';
  return ARMS.test(base) ? 'arms' : 'near';
}
export const floatsOf = (e) => e.s || 7;   // floats a vertex: pos3 normal3 ao1, and uv2 for a sheet's
const bytesOf = (e) => ({ v: e.vc * floatsOf(e) * 4, i: e.ic * (e.u32 ? 4 : 2) });   // pos3 normal3 ao1 f32; u16 (or u32) indices

// { meshes: { name: entry (no offsets) }, data(name) -> { v: Buffer, i: Buffer } } from a directory in either layout
export function readModels(dir) {
  const man = JSON.parse(readFileSync(join(dir, 'models.json'), 'utf8'));
  const bins = man.packs ? man.packs.map((p) => readFileSync(join(dir, p.file))) : [readFileSync(join(dir, 'models.bin'))];
  const meshes = {};
  for (const [name, e] of Object.entries(man.meshes)) { const { p, vo, io, ...rest } = e; meshes[name] = rest; }
  return {
    manifest: man, meshes,
    data(name) {
      const e = man.meshes[name], bin = bins[e.p ?? 0], n = bytesOf(e);
      return { v: bin.subarray(e.vo, e.vo + n.v), i: bin.subarray(e.io, e.io + n.i) };
    },
  };
}

// write meshes ([name, entry, { v, i }] in the order wanted within each pack) as packs into dir: models.json, one
// models-<pack>.bin each; a models.bin left from the one-binary layout is removed. extra: other manifest fields kept
export function writeModels(dir, list, extra = {}) {
  const names = new Set(list.map(([n]) => n)), groups = Object.keys(SHOW_GROUPS), all = [...PACKS, ...groups.map((g) => 'show-' + g)];
  const parts = all.map(() => []), len = all.map(() => 0), meshes = {};
  for (const [name, e, d] of list) {
    const g = groupOf(name), p = g ? PACKS.length + groups.indexOf(g) : PACKS.indexOf(packOf(name, names, e)), add = (buf) => { const at = len[p]; parts[p].push(buf); len[p] += buf.length; const pad = (4 - (len[p] % 4)) % 4; if (pad) { parts[p].push(Buffer.alloc(pad)); len[p] += pad; } return at; };
    const { p: _p, vo: _v, io: _i, ...rest } = e;
    const vo = add(d.v), io = add(d.i);
    meshes[name] = { ...rest, p, vo, io };
  }
  const packs = all.map((name, k) => ({ name, file: `models-${name}.bin`, bytes: len[k], ...(k >= PACKS.length ? { lazy: true } : {}) }));
  packs.forEach((pk, k) => writeFileSync(join(dir, pk.file), Buffer.concat(parts[k])));
  const { meshes: _m, packs: _p, ...keep } = extra;
  writeFileSync(join(dir, 'models.json'), JSON.stringify({ ...keep, packs, meshes }));
  if (existsSync(join(dir, 'models.bin'))) rmSync(join(dir, 'models.bin'));
  return packs;
}
