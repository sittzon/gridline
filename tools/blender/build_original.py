# A character's full-detail original in the game's own character format, for the model lab's Original level (beside L0,
# L1 and L2; tools/model-lab): the mesh as it was made, not thinned, and its maps at their full size.
#   blender -b --python tools/blender/build_original.py -- <rigged .blend> <class> [out dir] [--gain 1] [--ao 0.25]
# The .blend holds one mesh on the class's skeleton (an Armature modifier, the same bones and rest pose), its UVs in
# 'atlas', each material a Principled shader with base colour, occlusion / roughness / metallic (glTF's packing) and normal
# images; up to four sets of them, laid as the quarters of one sheet (four 4K sets: 8192). A material named for skin
# or eyes is drawn as that (the skin shader's ids), the rest as it is painted: no team camouflage over it; what is
# polished (a roughness under 0.2: goggles) as a lens.
# Written to tools/blender/cache/original/<class>/ (gitignored): characters.{json,bin} (loadCharacters' `over`: it plays
# the class's own clips) and <class>_{albedo,normal}.webp, with half-size _small copies for a GPU that takes no 8192.
import bpy, os, sys, json, subprocess
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
args = sys.argv[sys.argv.index('--') + 1:]
def opt(name, v): return float(args[args.index(name) + 1]) if name in args else v
GAIN, AO = opt('--gain', 1.0), opt('--ao', 0.25)   # (the colours' brightness: the game's light wants them as bright as its own models'; the occlusion's strength)
pos = [a for i, a in enumerate(args) if not a.startswith('--') and not (i and args[i - 1].startswith('--'))]
src, cls = os.path.abspath(pos[0]), pos[1]
out = os.path.abspath(pos[2]) if len(pos) > 2 else os.path.join(HERE, 'cache', 'original', cls)
os.makedirs(out, exist_ok=True)

# the build's functions, without running it
sys.argv = [sys.argv[0], '--', out]
path = os.path.join(HERE, 'build_characters.py')
code = open(path).read()
B = {'__file__': path, '__name__': 'build_characters'}
exec(compile(code[:code.rindex('\nmain()')], path, 'exec'), B)
if cls not in B['CLASSES']: raise SystemExit(f'{cls}: not a class of the build ({", ".join(B["CLASSES"])})')

bpy.ops.wm.open_mainfile(filepath=src)
B['SCENE'] = bpy.context.scene
ob = next(o for o in bpy.data.objects if o.type == 'MESH' and any(m.type == 'ARMATURE' for m in o.modifiers))
rig = next(m.object for m in ob.modifiers if m.type == 'ARMATURE')
me = ob.data
import bmesh
bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4]); bm.to_mesh(me); bm.free()   # (tangents want triangles and quads)

# ---- the image sets: which maps each material reads, found back through its shader
def image_into(sock):
    seen, todo = set(), [l.from_node for l in sock.links]
    while todo:
        n = todo.pop()
        if n in seen: continue
        seen.add(n)
        if n.type == 'TEX_IMAGE': return n.image
        todo += [l.from_node for i in n.inputs for l in i.links]
sets, set_of = [], []
for m in me.materials:
    b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    s = tuple(image_into(b.inputs[k]) for k in ('Base Color', 'Roughness', 'Normal'))
    if None in s: raise SystemExit(f'{m.name}: wants a base colour, a roughness (occlusion / roughness / metallic) and a normal image')
    if s not in sets: sets.append(s)
    set_of.append(sets.index(s))
if len(sets) > 4: raise SystemExit(f'{len(sets)} image sets: at most four')
size = max(s[0].size[0] for s in sets); grid = 1 if len(sets) == 1 else 2; full = size * grid
def pixels(im, n):
    a = np.empty(im.size[0] * im.size[1] * 4, np.float32); im.pixels.foreach_get(a); a = a.reshape(im.size[1], im.size[0], 4)[..., :3]
    if a.shape[0] != n: raise SystemExit(f'{im.name}: {a.shape[0]} px, the others {n}')
    return a
A = np.zeros((full, full, 4), np.uint8); N = np.zeros((full, full, 4), np.uint8); A[..., 3] = N[..., 3] = 255
rough = []
for i, (c, r, n) in enumerate(sets):
    y, x = (i // grid) * size, (i % grid) * size; q = np.s_[y:y + size, x:x + size]
    orm = pixels(r, size)   # (the game keeps no occlusion map: laid lightly into the colour, in linear light - on the sRGB values it was three times as dark)
    s_ = pixels(c, size); lin = np.where(s_ < 0.04045, s_ / 12.92, ((s_ + 0.055) / 1.055) ** 2.4) * (np.maximum(orm[..., :1], 0.02) ** AO) * GAIN
    A[q][..., :3] = np.clip(np.where(lin < 0.0031308, lin * 12.92, 1.055 * np.maximum(lin, 1e-6) ** (1 / 2.4) - 0.055) * 255 + 0.5, 0, 255)
    nm = pixels(n, size); N[q][..., 0] = np.clip(nm[..., 0] * 255 + 0.5, 0, 255); N[q][..., 1] = np.clip(nm[..., 1] * 255 + 0.5, 0, 255); N[q][..., 2] = np.clip(orm[..., 1] * 255 + 0.5, 0, 255)
    rough.append(orm[::8, ::8, 1].copy())
for a, kind in ((A, 'albedo'), (N, 'normal')):
    png = os.path.join(out, f'_{kind}.png')
    im = bpy.data.images.new(kind, full, full, alpha=True); im.colorspace_settings.name = 'Non-Color'
    im.pixels.foreach_set((a.astype(np.float32) / 255).ravel()); im.filepath_raw = png; im.file_format = 'PNG'; im.save(); bpy.data.images.remove(im)
    for suffix, resize in (('', []), ('_small', ['-resize', str(full // 2), str(full // 2)])):
        subprocess.run(['cwebp', '-quiet', '-exact', '-sharp_yuv', '-q', '92' if kind == 'albedo' else '95', *resize, png, '-o', os.path.join(out, f'{cls}_{kind}{suffix}.webp')], check=True)
    os.remove(png)
    print('MAP', kind, full, flush=True)

# ---- the mesh: its UVs moved to their set's quarter, the materials the runtime's ids
nl, npoly = len(me.loops), len(me.polygons)
mi = np.zeros(npoly, np.int32); me.polygons.foreach_get('material_index', mi)
tot = np.zeros(npoly, np.int32); me.polygons.foreach_get('loop_total', tot)
start = np.zeros(npoly, np.int32); me.polygons.foreach_get('loop_start', start)
uv = np.zeros(nl * 2, np.float32); lay = me.uv_layers['atlas'].uv; lay.foreach_get('vector', uv); uv = uv.reshape(-1, 2)
mid_uv = np.add.reduceat(uv, start) / tot[:, None]
sidx = np.array(set_of)[mi]
MID = B['MID']
kind = np.array([MID['skin'] if 'skin' in m.name.lower() else MID['eye'] if 'eye' in m.name.lower() else MID['matte'] for m in me.materials])[mi]
h = rough[0].shape[0]; p = np.clip((mid_uv * h).astype(int), 0, h - 1)
r = np.array([rough[s][y, x] for s, (x, y) in zip(sidx, p)])
kind[(kind == MID['matte']) & (r < 0.2)] = MID['gloss']
lay.foreach_set('vector', ((uv + np.stack([sidx % grid, sidx // grid], 1).repeat(tot, axis=0)) / grid).astype(np.float32).ravel())
ids = sorted(set(kind.tolist())); me.materials.clear()
for k in ids:
    m = bpy.data.materials.new(f'mid{k}'); m['mid'] = k; me.materials.append(m)
me.polygons.foreach_set('material_index', np.array([ids.index(k) for k in kind], np.int32)); me.update()

blob = bytearray(); man = {'version': 2, 'alt': True, 'original': True, 'classes': {}, 'boneNames': [b.name for b in rig.data.bones]}
B['write_small'] = lambda c, d: {'albedoSmall': f'{c}_albedo_small.webp', 'normalSmall': f'{c}_normal_small.webp'}
B['export_class'](cls, rig, [ob], None, out, blob, man)
man['classes'][cls]['base'] = cls; man['classes'][cls]['map'] = full
with open(os.path.join(out, 'characters.bin'), 'wb') as f: f.write(blob)
with open(os.path.join(out, 'characters.json'), 'w') as f: json.dump(man, f, separators=(',', ':'))
l = man['classes'][cls]['lods'][0]
print('ORIGINAL', cls, l['ic'] // 3, 'triangles', l['vc'], 'vertices', len(blob) // 1024, 'KB, maps', full, 'ids', ids, '->', out)
