// Loads the Blender-authored meshes (tools/blender/build_models.py -> public/models).
// Format: interleaved f32 [pos3 normal3 ao1] vertices + u16 indices per mesh, offsets in models.json.
export async function loadMeshes(base = '/models/') {
  const [manifest, bin] = await Promise.all([
    fetch(base + 'models.json').then((r) => { if (!r.ok) throw new Error('models.json ' + r.status); return r.json(); }),
    fetch(base + 'models.bin').then((r) => { if (!r.ok) throw new Error('models.bin ' + r.status); return r.arrayBuffer(); }),
  ]);
  const out = {};
  for (const [name, m] of Object.entries(manifest.meshes)) {
    out[name] = { verts: new Float32Array(bin, m.vo, m.vc * 7), idx: new Uint16Array(bin, m.io, m.ic), min: m.min, max: m.max };
  }
  return out;
}
