// Loads a mesh pack: a manifest (models.json: { meshes: { name: { vo, vc, io, ic, min, max } } }) and one binary
// (models.bin) of interleaved f32 [pos3 normal3 ao1] vertices and u16 indices, at those byte offsets and counts.
// Detail levels are separate meshes by naming convention (`name`, `name_l1`, `name_l2`), picked by the game.
// (Gridline writes them with tools/blender/build_models.py.)
// pre: responses already requested ({ json, bin }: fetch promises), so the download can start before the parsing
export async function loadMeshes(base = '/models/', pre = null) {
  const get = (f, p) => (p || fetch(base + f)).then((r) => { if (!r.ok) throw new Error(f + ' ' + r.status); return r; });
  const [manifest, bin] = await Promise.all([get('models.json', pre?.json).then((r) => r.json()), get('models.bin', pre?.bin).then((r) => r.arrayBuffer())]);
  const out = {};
  for (const [name, m] of Object.entries(manifest.meshes)) {
    out[name] = { verts: new Float32Array(bin, m.vo, m.vc * 7), idx: new Uint16Array(bin, m.io, m.ic), min: m.min, max: m.max };
  }
  return out;
}
