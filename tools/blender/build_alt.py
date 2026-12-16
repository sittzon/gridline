# Alternate character models, to try on the client beside the built ones (Settings > Graphics > Alternate soldier
# models, gl.altModels; the client's alone, cosmetic):
#   blender -b --python tools/blender/build_alt.py -- [out=public/models/alt] [--only rifleman,medic]
# Each alternate is a rigged full-detail mesh on its class's skeleton, kept with its maps in the gitignored
# tools/blender/cache/alt/: <class>.blend (a mesh marked lod0_of = <class> with an Armature modifier, as the build's own
# kept meshes are: glb_to_class.py makes one from a GLB) and <class>_albedo.png / <class>_normal.png (rg the normal,
# b roughness). Written as a pack of its own - <out>/characters.{json,bin}, <class>_{albedo,normal}[_1k].webp - by the
# build's own functions (make_lod, make_proxy, bake_body, export_class, write_small: build_characters.py run short of
# its main()), each class's entry carrying its base class (`base`): the client plays the base class's clips (and its
# own tracks and paces) and first-person arms on it. A full character build never touches the pack.
import bpy, os, sys, json, subprocess

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, 'cache', 'alt')
args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
out = os.path.abspath(args[0] if args and not args[0].startswith('--') else 'public/models/alt')
only = args[args.index('--only') + 1].split(',') if '--only' in args else None
os.makedirs(out, exist_ok=True)

# the build's functions, without running it (its argv: OUT is the pack's folder)
sys.argv = [sys.argv[0], '--', out]
path = os.path.join(HERE, 'build_characters.py')
src = open(path).read()
B = {'__file__': path, '__name__': 'build_characters'}
exec(compile(src[:src.rindex('\nmain()')], path, 'exec'), B)

man_path = os.path.join(out, 'characters.json')
old = json.load(open(man_path)) if os.path.exists(man_path) else {'classes': {}}
old_bin = open(os.path.join(out, 'characters.bin'), 'rb').read() if old['classes'] else b''
blob = bytearray(); man = {'version': 2, 'alt': True, 'classes': {}}
names = sorted(f[:-6] for f in os.listdir(SRC) if f.endswith('.blend')) if os.path.isdir(SRC) else []
for cls in sorted(set(names) | set(old['classes'])):
    if cls not in names or (only and cls not in only):   # (kept as it is: its bytes copied)
        if cls not in old['classes']: continue
        e = old['classes'][cls]
        for l in e['lods']:
            vb, ib = old_bin[l['vo']:l['vo'] + l['vc'] * 32], old_bin[l['io']:l['io'] + l['ic'] * (4 if l['u32'] else 2)]
            while len(blob) % 4: blob.append(0)
            l['vo'] = len(blob); blob += vb
            while len(blob) % 4: blob.append(0)
            l['io'] = len(blob); blob += ib
        man['classes'][cls] = e; print('ALT', cls, 'kept'); continue
    if cls not in B['CLASSES']: raise SystemExit(f'{cls}: not a class of the build ({", ".join(B["CLASSES"])})')
    for kind, q in (('albedo', 90), ('normal', 93)):
        subprocess.run(['cwebp', '-quiet', '-exact', '-q', str(q), os.path.join(SRC, f'{cls}_{kind}.png'), '-o', os.path.join(out, f'{cls}_{kind}.webp')], check=True)
    bpy.ops.wm.open_mainfile(filepath=os.path.join(SRC, cls + '.blend'))
    B['SCENE'] = bpy.context.scene
    lod0 = next(o for o in bpy.data.objects if o.type == 'MESH' and o.get('lod0_of') == cls)
    rig = next(m.object for m in lod0.modifiers if m.type == 'ARMATURE')
    LT = B['LOD_TRIS_DETAIL'] if B['CLASSES'][cls].get('detail') else B['LOD_TRIS']
    lods = [B['make_lod'](lod0, 0, LT[0]), B['bake_body'](B['make_lod'](lod0, 1, LT[1])), B['bake_body'](B['make_proxy'](lod0, 2, LT[2]))]
    tmp = {'classes': {}}
    B['export_class'](cls, rig, lods, None, out, blob, tmp)
    man['classes'][cls] = {**tmp['classes'][cls], 'base': cls}
    man['boneNames'] = [b.name for b in rig.data.bones]
    print('ALT', cls, [l['ic'] // 3 for l in man['classes'][cls]['lods']], flush=True)
man.setdefault('boneNames', old.get('boneNames', []))
with open(os.path.join(out, 'characters.bin'), 'wb') as f: f.write(blob)
with open(man_path, 'w') as f: json.dump(man, f, separators=(',', ':'))
subprocess.run(['node', os.path.join(HERE, 'flush-layers.js'), out], check=True)
print('WROTE alt', list(man['classes']), len(blob) // 1024, 'KB ->', out)
