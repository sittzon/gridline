# A class's three detail levels made by hand (or by a script of their own), put in the game in place of the ones the
# character build thins by itself: for a model whose levels are meshes of their own with maps baked for them.
#   blender -b --python tools/blender/install_levels.py -- <levels .blend> <class> <albedo .png> <normal .png> [public/models]
#   blender -b --python tools/blender/install_levels.py -- --fp <arms .blend> <class> <albedo .png> <normal .png> [public/models]
# The .blend holds three meshes named LOD0, LOD1 and LOD2 on the class's skeleton (its bones and rest pose), their UVs in
# 'atlas' (one sheet for the three), their materials carrying the runtime's ids ('mid': MID in build_characters.py, and
# 9 painted cloth, 10 painted webbing: SKIN_FS). The maps: albedo with its alpha opaque; normal x, y and roughness in
# the blue. The middle and far levels are put on the body bones alone (bake_body), the flush layers lifted, and the
# class's entry in characters.{json,bin} given the new levels; every clip, every other class and this one's skeleton,
# scale and first-person arms are copied as they are, to the byte. The entry is marked 'made': --stage lods leaves such
# a class alone. With --fp the .blend holds one mesh, FP: the class's first-person arms (build_characters.py 4d) in the
# same rest pose, on a sheet of their own; written as <class>_fp.bin and its maps, characters.bin not touched.
# A whole build (or one with --only <class>) makes its own levels again: run this after it.
#   ... --skeleton <other class>: the levels are on that class's skeleton, and this one takes it: its bones, scale and
# height, and the clips it plays (none of its own: 'skeleton' in the entry, which --stage clips keeps to). Every
# class stands on the rifleman's so.
import bpy, os, sys, json, struct, subprocess, tempfile, shutil
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
args = sys.argv[sys.argv.index('--') + 1:]
share = None
if '--skeleton' in args: i = args.index('--skeleton'); share = args[i + 1]; del args[i:i + 2]
arms = args[0] == '--fp'
if arms: args = args[1:]
src, cls, albedo, normal = os.path.abspath(args[0]), args[1], os.path.abspath(args[2]), os.path.abspath(args[3])
out = os.path.abspath(args[4] if len(args) > 4 else os.path.join(HERE, '..', '..', 'public', 'models'))

# the build's functions, without running it
sys.argv = [sys.argv[0], '--', out]
path = os.path.join(HERE, 'build_characters.py')
code = open(path).read()
B = {'__file__': path, '__name__': 'build_characters'}
exec(compile(code[:code.rindex('\nmain()')], path, 'exec'), B)

man = json.load(open(os.path.join(out, 'characters.json'))); old = open(os.path.join(out, 'characters.bin'), 'rb').read()
entry = man['classes'][cls]
if share:
    if arms: raise SystemExit('--skeleton goes with the levels: install those first, then --fp')
    of = man['classes'][share]
    if 'clips' in of or 'skeleton' in of or share == cls: raise SystemExit(f'{share} has clips of its own: only the class the shared clips are solved on can be shared')
    for k in ('scale', 'height', 'bones'): entry[k] = of[k]
    entry.pop('clips', None); entry['skeleton'] = share; entry['speeds'] = dict(of['speeds'])
bpy.ops.wm.open_mainfile(filepath=src); B['SCENE'] = bpy.context.scene
lods = [bpy.data.objects[n] for n in (('FP',) if arms else ('LOD0', 'LOD1', 'LOD2'))]
rig = next(m.object for m in lods[0].modifiers if m.type == 'ARMATURE')
bones = [b.name for b in rig.data.bones]
if bones != [b['name'] for b in entry['bones']]: raise SystemExit(f'{cls}: the levels are on another skeleton')
K = B['Matrix'].Scale(entry['scale'], 4)
for b, e in zip(rig.data.bones, entry['bones']):   # (the clips are solved on the class's rest pose: it must be this one)
    inv = [x for col in (K @ B['C4'] @ b.matrix_local).inverted().transposed() for x in col]
    if max(abs(x - y) for x, y in zip(inv, e['invBind'])) > 1e-4: raise SystemExit(f'{cls}: {b.name} rests elsewhere')
for l in lods[1:]: B['bake_body'](l)

# the body's full-size maps: a third off the download (13.2 -> 9.0 MB for the six) with hardly a difference 40 cm from a
# face; at 85 the stubble softens, at 80 the skin smooths. The first-person arms, always near the eye, keep 92 / 94
BODY_Q = 88
def webps(stem, where, qa=92, qn=94, more=()):   # (the small copies for phones made from them: write_small)
    for png, kind, q in ((albedo, 'albedo', qa), (normal, 'normal', qn)):
        subprocess.run(['cwebp', '-quiet', '-exact', '-sharp_yuv', *more, '-q', str(q), '-alpha_q', '100', png, '-o', os.path.join(where, f'{stem}_{kind}.webp')], check=True)
if arms:
    verts, index, nv = B['mesh_arrays'](lods[0], bones, entry['scale'])
    wide = nv > 65535; data = bytearray(verts); io = len(data); data += struct.pack(f'<{len(index)}{"I" if wide else "H"}', *index)   # (a vertex is 32 bytes: the indices start aligned)
    webps(cls + '_fp', out)
    entry['fp'] = {'file': f'{cls}_fp.bin', 'vc': nv, 'io': io, 'ic': len(index), 'u32': wide,
                   'bones': sorted({verts[o + 24 + k] for o in range(0, len(verts), 32) for k in range(4) if verts[o + 28 + k] > 0}),
                   'albedo': f'{cls}_fp_albedo.webp', 'normal': f'{cls}_fp_normal.webp', **B['write_small'](cls, out, cls + '_fp', B['FP_TEX'] // 2)}
    open(os.path.join(out, f'{cls}_fp.bin'), 'wb').write(data)
    json.dump(man, open(os.path.join(out, 'characters.json'), 'w'), separators=(',', ':'))
    print('INSTALLED', cls, 'first-person arms', len(index) // 3, 'triangles', nv, 'vertices ->', out)
    sys.exit(0)

def put(blob, data):
    while len(blob) % 4: blob.append(0)
    o = len(blob); blob += data
    return o
tmp = tempfile.mkdtemp(prefix='levels-')
try:
    # the new levels alone, so the flush layers are looked for (and lifted) in them and nowhere else
    piece, new = bytearray(), []
    for i, l in enumerate(lods):
        verts, index, nv = B['mesh_arrays'](l, bones, entry['scale'])
        wide = nv > 65535
        vo = put(piece, verts); io = put(piece, struct.pack(f'<{len(index)}{"I" if wide else "H"}', *index))
        new.append({'vo': vo, 'vc': nv, 'io': io, 'ic': len(index), 'u32': wide, **({'body': True} if l.get('body') else {})})
        print('LEVEL', cls, i, nv, 'vertices', len(index) // 3, 'triangles', flush=True)
    open(os.path.join(tmp, 'characters.bin'), 'wb').write(piece)
    json.dump({'classes': {cls: {'lods': new}}}, open(os.path.join(tmp, 'characters.json'), 'w'))
    subprocess.run(['node', os.path.join(HERE, 'flush-layers.js'), tmp], check=True)
    piece = open(os.path.join(tmp, 'characters.bin'), 'rb').read()
    # the whole file laid out again
    blob, nb = bytearray(), len(man['boneNames'])
    man['clips'] = {n: B['copy_clip'](old, c, nb, blob) for n, c in man['clips'].items()}
    for c, e in man['classes'].items():
        data = piece if c == cls else old
        if c == cls: e['lods'] = new; e['made'] = True
        for l in e['lods']:
            v, ix = data[l['vo']:l['vo'] + l['vc'] * 32], data[l['io']:l['io'] + l['ic'] * (4 if l['u32'] else 2)]
            l['vo'] = put(blob, v); l['io'] = put(blob, ix)
        if 'clips' in e: e['clips'] = {n: B['copy_clip'](old, k, len(k['bones']), blob) for n, k in e['clips'].items()}
    webps(cls, tmp)
    B['write_small'](cls, tmp)
    webps(cls, tmp, BODY_Q, BODY_Q, ('-m', '6'))   # (after the small copies: theirs come from the better ones)
    for f in os.listdir(tmp):
        if f.endswith(('.webp', '.etc2')): shutil.copyfile(os.path.join(tmp, f), os.path.join(out, f))
    open(os.path.join(out, 'characters.bin'), 'wb').write(blob)
    json.dump(man, open(os.path.join(out, 'characters.json'), 'w'), separators=(',', ':'))
finally:
    shutil.rmtree(tmp)
print('INSTALLED', cls, [l['ic'] // 3 for l in new], len(blob) // 1024, 'KB ->', out)
