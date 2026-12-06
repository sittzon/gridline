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
  const manifest = await streamMeshes(base, (meshes) => { Object.assign(out, meshes); }, pre);
  for (const p of manifest.packs || []) if (p.lazy) Object.assign(out, await loadPack(base, manifest, p.name));   // (the lazy ones too: every mesh)
  return out;
}

// pack by pack, in the manifest's order: onPack(meshes, pack, index) for each as it arrives (awaited before the next is
// read: a pack is fetched while the one before is handed over). A one-binary manifest is a single pack. A pack marked
// lazy is left out: loadPack fetches it when the game asks (say, what only one kind of level draws). onManifest(manifest):
// as soon as it's read, before the first pack
export async function streamMeshes(base = '/models/', onPack, pre = null, { onManifest } = {}) {
  const get = getter(base);
  const manifest = await get('models.json', pre?.json).then((r) => r.json());
  onManifest?.(manifest);
  const packs = manifest.packs || [{ name: 'all', file: 'models.bin' }];
  const order = packs.map((_, k) => k).filter((k) => !packs[k].lazy);
  const fetchPack = (k) => get(packs[k].file, pre?.packs?.[packs[k].file] ?? (k === 0 && !manifest.packs ? pre?.bin : null)).then((r) => r.arrayBuffer());
  let next = order.length ? fetchPack(order[0]) : null;
  for (let i = 0; i < order.length; i++) {
    const k = order[i], bin = await next;
    if (i + 1 < order.length) next = fetchPack(order[i + 1]);
    await onPack(meshesOf(manifest, bin, manifest.packs ? k : 0), packs[k], k);
  }
  return manifest;
}

// one pack by name (a lazy one, mostly) from a manifest streamMeshes read -> its meshes, or null where there's no such pack
export async function loadPack(base = '/models/', manifest, name) {
  const k = (manifest.packs || []).findIndex((p) => p.name === name);
  if (k < 0) return null;
  const bin = await getter(base)(manifest.packs[k].file).then((r) => r.arrayBuffer());
  return meshesOf(manifest, bin, k);
}
