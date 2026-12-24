// Loads a mesh pack: a manifest (models.json) and its binaries of interleaved f32 [pos3 normal3 ao1] vertices and u16
// indices, at the manifest's byte offsets and counts. A mesh drawn with a texture sheet has its place on it after those
// (uv2: nine floats a vertex, `s` 9 in its entry) and names the sheet (`sheet`, any name the game gives a meaning to). Detail levels are separate meshes by naming convention (`name`,
// `name_l1`, `name_l2`), picked by the game.
//   one binary   { meshes: { name: { vo, vc, io, ic, min, max } } } + models.bin
//   packs        { packs: [{ name, file }], meshes: { name: { p, vo, vc, io, ic, min, max } } }: one binary a pack, in
//                the order they're wanted (the far levels first, say), each mesh's offsets within its pack p
// pre: responses already requested ({ json, bin } for one binary; { json, packs: { [file]: response } } for packs), so
// the downloads can start before the parsing.

// packed: each pack as the host packs it (meshpack.js: <file>.pk for <file>.bin, about a third of the download), its
// meshes { gpu() -> { data, quant }, idx, min, max } in place of { verts, idx, min, max }, decoded when read; a pack
// that isn't there or can't be read is the plain file.
import { openPack } from './meshpack.js';

export const packedName = (file) => file.replace(/\.bin$/, '.pk');
const meshesOf = (manifest, bin, p) => {
  const out = {};
  for (const [name, m] of Object.entries(manifest.meshes)) {
    if ((m.p ?? 0) !== p) continue;
    out[name] = { verts: new Float32Array(bin, m.vo, m.vc * (m.s || 7)), idx: new Uint16Array(bin, m.io, m.ic), min: m.min, max: m.max, ...(m.s ? { floats: m.s, sheet: m.sheet } : {}) };
  }
  return out;
};
const packedOf = (manifest, pk, p) => {
  const out = {};
  for (const [name, m] of Object.entries(manifest.meshes)) {
    if ((m.p ?? 0) !== p) continue;
    const e = pk.meshes[name];
    if (!e) throw new Error(`no ${name} in its pack`);
    out[name] = { gpu: () => ({ data: e.verts(), quant: [new Float32Array(e.o), new Float32Array(e.s)] }), get idx() { return e.idx(); }, min: m.min, max: m.max, ...(m.s ? { floats: m.s, sheet: m.sheet } : {}) };
  }
  return out;
};
const getter = (base) => (f, p) => (p || fetch(base + f)).then((r) => { if (!r.ok) throw new Error(f + ' ' + r.status); return r; });

// pack k of a manifest -> its meshes; pre: { [file name]: response }
async function fetchPack(get, manifest, k, packed, pre) {
  const file = manifest.packs[k].file;
  if (packed) {
    const f = packedName(file);
    try { return packedOf(manifest, openPack(await get(f, pre?.[f]).then((r) => r.arrayBuffer())), k); } catch (e) { console.warn(`${f}: ${e.message} - the plain file`); }
  }
  return meshesOf(manifest, await get(file, pre?.[file]).then((r) => r.arrayBuffer()), k);
}

// every mesh at once (all packs)
export async function loadMeshes(base = '/models/', pre = null) {
  const out = {};
  const manifest = await streamMeshes(base, (meshes) => { Object.assign(out, meshes); }, pre);
  for (const p of manifest.packs || []) if (p.lazy) Object.assign(out, await loadPack(base, manifest, p.name));   // (the lazy ones too: every mesh)
  return out;
}

// pack by pack, in the manifest's order: onPack(meshes, pack, index) for each as it arrives (awaited before the next is
// read: a pack is fetched while the one before is handed over). A one-binary manifest is a single pack. A pack marked
// lazy is left out: loadPack fetches it when the game asks (say, what only one kind of level draws). onManifest(manifest):
// as soon as it's read, before the first pack
export async function streamMeshes(base = '/models/', onPack, pre = null, { onManifest, packed = false } = {}) {
  const get = getter(base);
  const manifest = await get('models.json', pre?.json).then((r) => r.json());
  onManifest?.(manifest);
  const packs = manifest.packs || [{ name: 'all', file: 'models.bin' }];
  const order = packs.map((_, k) => k).filter((k) => !packs[k].lazy);
  const fetchOne = (k) => (manifest.packs ? fetchPack(get, manifest, k, packed, pre?.packs) : get(packs[k].file, pre?.bin).then((r) => r.arrayBuffer()).then((b) => meshesOf(manifest, b, 0)));
  let next = order.length ? fetchOne(order[0]) : null;
  for (let i = 0; i < order.length; i++) {
    const k = order[i], meshes = await next;
    if (i + 1 < order.length) { next = fetchOne(order[i + 1]); next.catch(() => {}); }   // (its failure is told when it's awaited)
    await onPack(meshes, packs[k], k);
  }
  return manifest;
}

// one pack by name (a lazy one, mostly) from a manifest streamMeshes read -> its meshes, or null where there's no such pack
export async function loadPack(base = '/models/', manifest, name, { packed = false } = {}) {
  const k = (manifest.packs || []).findIndex((p) => p.name === name);
  return k < 0 ? null : fetchPack(getter(base), manifest, k, packed);
}
