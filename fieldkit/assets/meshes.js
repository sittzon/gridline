// Loads a mesh pack: a manifest (models.json) and its binaries of interleaved f32 [pos3 normal3 ao1] vertices and u16
// indices, at the manifest's byte offsets and counts. Detail levels are separate meshes by naming convention (`name`,
// `name_l1`, `name_l2`), picked by the game.
//   one binary   { meshes: { name: { vo, vc, io, ic, min, max } } } + models.bin
//   packs        { packs: [{ name, file }], meshes: { name: { p, vo, vc, io, ic, min, max } } }: one binary a pack, in
//                the order they're wanted (the far levels first, say), each mesh's offsets within its pack p
// pre: responses already requested ({ json, bin } for one binary; { json, packs: { [file]: response } } for packs), so
// the downloads can start before the parsing.

const meshesOf = (manifest, bin, p) => {
  const out = {};
  for (const [name, m] of Object.entries(manifest.meshes)) {
    if ((m.p ?? 0) !== p) continue;
    out[name] = { verts: new Float32Array(bin, m.vo, m.vc * 7), idx: new Uint16Array(bin, m.io, m.ic), min: m.min, max: m.max };
  }
  return out;
};
const getter = (base) => (f, p) => (p || fetch(base + f)).then((r) => { if (!r.ok) throw new Error(f + ' ' + r.status); return r; });

// every mesh at once (all packs)
export async function loadMeshes(base = '/models/', pre = null) {
  const out = {};
  await streamMeshes(base, (meshes) => { Object.assign(out, meshes); }, pre);
  return out;
}

// pack by pack, in the manifest's order: onPack(meshes, pack, index) for each as it arrives (awaited before the next is
// read: a pack is fetched while the one before is handed over). A one-binary manifest is a single pack.
export async function streamMeshes(base = '/models/', onPack, pre = null) {
  const get = getter(base);
  const manifest = await get('models.json', pre?.json).then((r) => r.json());
  const packs = manifest.packs || [{ name: 'all', file: 'models.bin' }];
  const fetchPack = (k) => get(packs[k].file, pre?.packs?.[packs[k].file] ?? (k === 0 && !manifest.packs ? pre?.bin : null)).then((r) => r.arrayBuffer());
  let next = fetchPack(0);
  for (let k = 0; k < packs.length; k++) {
    const bin = await next;
    if (k + 1 < packs.length) next = fetchPack(k + 1);
    await onPack(meshesOf(manifest, bin, manifest.packs ? k : 0), packs[k], k);
  }
  return manifest;
}
