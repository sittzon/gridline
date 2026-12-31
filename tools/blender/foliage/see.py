"""Pictures of what trees.py, leaves.py and bark.py wrote, read back from the files as the game will: blender -b --factory-startup --python see.py -- <dir> <out dir> <name[:level] | wd_name --solid <sheet.py's folder> | wood> [--bark oak] [--view full|near|crown|under] [--size 900x1200]
Beside a figure 1.8 m tall. The leaves' colours here are only this picture's: in the game they're the shader's."""
import bpy, sys, os, json, math
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path[:0] = [HERE, os.path.join(HERE, '..', 'vehicles')]
from mathutils import Vector, noise as noise_
import kit, paint
args = sys.argv[sys.argv.index('--') + 1:]; opt = lambda n, v: type(v)(args[args.index(n) + 1]) if n in args else v
src, out, what = args[:3]; os.makedirs(out, exist_ok=True); bpy.ops.wm.read_factory_settings(use_empty=True); SC = bpy.context.scene
def image(f, colour):   # (the file's first row is v = 0; Blender's own rows start at the bottom: turned over, uv 0 is the first row again)
    i = bpy.data.images.load(os.path.join(src, f)); i.alpha_mode = 'CHANNEL_PACKED'; i.colorspace_settings.name = 'Non-Color'; w, h = i.size; a = np.empty(w * h * 4, np.float32); i.pixels.foreach_get(a); o = bpy.data.images.new(f + '~', w, h, alpha=True, float_buffer=True); o.colorspace_settings.name = 'Non-Color'; o.alpha_mode = 'CHANNEL_PACKED'
    a = a.reshape(h, w, 4)[::-1].copy()
    if colour: c = a[..., :3]; a[..., :3] = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
    o.pixels.foreach_set(a.ravel()); o.pack(); return o
def tex(t, img): x = t.n('TexImage'); x.image = img; t.set(x.inputs[0], t.n('UVMap', uv_map='uv').outputs[0]); return x
def barkmat(name):
    m = bpy.data.materials.new('bark'); t = paint.Net(m); a, n = tex(t, image(f'bark_{name}_a.png', True)), tex(t, image(f'bark_{name}_n.png', False)); s = t.n('SeparateColor'); t.set(s.inputs[0], n.outputs[0]); x, y = (t.m('SUBTRACT', t.mul(s.outputs[i], 2), 1) for i in (0, 1)); z = t.m('SQRT', t.m('MAXIMUM', t.m('SUBTRACT', 1, t.add(t.mul(x, x), t.mul(y, y))), 0.0))
    c = t.n('CombineColor'); [t.set(c.inputs[i], q) for i, q in enumerate((s.outputs[0], s.outputs[1], t.add(t.mul(z, 0.5), 0.5)))]; k = t.n('NormalMap', uv_map='uv'); t.set(k.inputs['Color'], c.outputs[0]); p = t.n('BsdfPrincipled'); t.set(p.inputs['Base Color'], t.mix(1.0, a.outputs[0], t.add(0.45, t.mul(a.outputs[1], 0.55)), 'MULTIPLY')); t.set(p.inputs['Roughness'], s.outputs[2]); t.set(p.inputs['Normal'], k.outputs[0]); t.set(t.n('OutputMaterial').inputs[0], p.outputs[0]); return m
def leafmat(fern):
    m = bpy.data.materials.new('leaf'); t = paint.Net(m); a = tex(t, image('wood_leaves.png', False)); s = t.n('SeparateColor'); t.set(s.inputs[0], a.outputs[0]); ao = t.n('Attribute', attribute_name='ao').outputs['Fac']; A, B = ((0.1, 0.18, 0.032), (0.2, 0.27, 0.055)) if not fern else ((0.06, 0.12, 0.025), (0.12, 0.18, 0.04))
    c = t.mix(1.0, t.mix(s.outputs[0], A, B), t.add(0.25, t.mul(s.outputs[1], 1.4)), 'MULTIPLY'); c = t.mix(s.outputs[2], c, (0.11, 0.085, 0.06)); c = t.mix(1.0, c, t.add(0.35, t.mul(ao, 0.65)), 'MULTIPLY'); d, l, x = t.n('BsdfDiffuse'), t.n('BsdfTranslucent'), t.n('BsdfTransparent'); t.set(d.inputs[0], c); t.set(l.inputs[0], c); q = t.n('MixShader'); q.inputs[0].default_value = 0.5; t.nt.links.new(d.outputs[0], q.inputs[1]); t.nt.links.new(l.outputs[0], q.inputs[2])
    e = t.n('MixShader'); t.set(e.inputs[0], t.m('GREATER_THAN', a.outputs[1], 0.45)); t.nt.links.new(x.outputs[0], e.inputs[1]); t.nt.links.new(q.outputs[0], e.inputs[2]); t.set(t.n('OutputMaterial').inputs[0], e.outputs[0]); return m
def plant(name, lod, at, turn=0.0, k=1.0):
    J = json.load(open(os.path.join(src, 'wood_foliage.json')))[name]['levels'][lod]; a = np.fromfile(os.path.join(src, 'wood_foliage.bin'), '<f4')[J['offset']:J['offset'] + J['vertices'] * 10].reshape(-1, 10); me = bpy.data.meshes.new(name); P = np.stack([a[:, 0], -a[:, 2], a[:, 1]], 1); me.from_pydata(P.tolist(), [], np.arange(len(P)).reshape(-1, 3).tolist()); me.uv_layers.new(name='uv').data.foreach_set('uv', a[:, 6:8].ravel()); me.attributes.new('ao', 'FLOAT', 'POINT').data.foreach_set('value', a[:, 9])
    me.materials.append(MB); me.materials.append(ML); me.polygons.foreach_set('material_index', (a[::3, 8].round() % 3 > 0).astype(np.int32)); me.shade_smooth(); me.update(); me.normals_split_custom_set(np.stack([a[:, 3], -a[:, 5], a[:, 4]], 1).tolist()); ob = bpy.data.objects.new(name, me); ob.location = (at[0], -at[1], 0); ob.rotation_euler.z = turn; ob.scale = (k, k, k); SC.collection.objects.link(ob); return ob
def sheetmat(d):   # the solid pieces' sheet: colour; normal in rg, roughness in b, the open air in a
    global src; was, src = src, d; A, N = image('veh_wd_albedo.webp', True), image('veh_wd_normal.webp', False); src = was; m = bpy.data.materials.new('wd'); t = paint.Net(m); a, n = tex(t, A), tex(t, N); s = t.n('SeparateColor'); t.set(s.inputs[0], n.outputs[0]); x, y = (t.m('SUBTRACT', t.mul(s.outputs[i], 2), 1) for i in (0, 1)); z = t.m('SQRT', t.m('MAXIMUM', t.m('SUBTRACT', 1, t.add(t.mul(x, x), t.mul(y, y))), 0.0))
    c = t.n('CombineColor'); [t.set(c.inputs[i], q) for i, q in enumerate((s.outputs[0], s.outputs[1], t.add(t.mul(z, 0.5), 0.5)))]; k = t.n('NormalMap', uv_map='uv'); t.set(k.inputs['Color'], c.outputs[0]); p = t.n('BsdfPrincipled'); t.set(p.inputs['Base Color'], t.mix(1.0, a.outputs[0], t.add(0.4, t.mul(n.outputs[1], 0.6)), 'MULTIPLY')); t.set(p.inputs['Roughness'], s.outputs[2]); t.set(p.inputs['Normal'], k.outputs[0]); t.set(t.n('OutputMaterial').inputs[0], p.outputs[0]); return m
def solid(d, name, at, turn=0.0, k=1.0):
    J = json.load(open(os.path.join(d, 'models.json')))['meshes'][name]; b = open(os.path.join(d, 'models.bin'), 'rb').read(); a = np.frombuffer(b, '<f4', J['vc'] * 9, J['vo']).reshape(-1, 9); ix = np.frombuffer(b, '<u2', J['ic'], J['io']).reshape(-1, 3); me = bpy.data.meshes.new(name); me.from_pydata(np.stack([a[:, 0], -a[:, 2], a[:, 1]], 1).tolist(), [], ix.tolist()); me.uv_layers.new(name='uv').data.foreach_set('uv', a[ix.ravel(), 7:9].ravel()); me.materials.append(MS); me.shade_smooth(); me.update()
    n = np.stack([a[:, 3], -a[:, 5], a[:, 4]], 1); me.normals_split_custom_set(n[ix.ravel()].tolist()); ob = bpy.data.objects.new(name, me); ob.location = (at[0], -at[1], 0); ob.rotation_euler.z = turn; ob.scale = (k, k, k); SC.collection.objects.link(ob); print(name, len(ix), 'triangles', J['min'], J['max'], flush=True)
def figure(at):   # 1.8 m
    kit.Q = None; kit.BINS.clear(); f = lambda *a, **k: kit.cyl('m', *a, **k)
    with kit.frame(kit.at((at[0], 0, at[1]))):
        kit.ball('m', (0, 1.68, 0), (0.09, 0.12, 0.105), 20); f((0, 1.5, 0), (0, 1.6, 0), 0.055)
        kit.loft('m', [(-0.11, [(-0.17, 0.95), (0.17, 0.95), (0.21, 1.42), (0.1, 1.53), (-0.1, 1.53), (-0.21, 1.42)]), (0.11, [(-0.17, 0.95), (0.17, 0.95), (0.21, 1.42), (0.1, 1.53), (-0.1, 1.53), (-0.21, 1.42)])], 0.06, 4)
        for s in (-1, 1): f((s * 0.1, 0.98, 0), (s * 0.11, 0.5, 0), 0.085, 0.06); f((s * 0.11, 0.5, 0), (s * 0.115, 0.06, 0), 0.06, 0.045); kit.box('m', (s * 0.115, 0.04, -0.05), (0.1, 0.08, 0.27), 0.03); f((s * 0.24, 1.44, 0), (s * 0.3, 1.13, 0), 0.05, 0.042); f((s * 0.3, 1.13, 0), (s * 0.31, 0.84, -0.05), 0.042, 0.032)
    m = bpy.data.materials.new('fig'); t = paint.Net(m); p = t.n('BsdfPrincipled'); p.inputs['Base Color'].default_value = (0.45, 0.16, 0.05, 1); p.inputs['Roughness'].default_value = 0.8; t.set(t.n('OutputMaterial').inputs[0], p.outputs[0])
    for o in kit.finish(): o.data.materials.append(m)
def stage(cam, to, lens, size, samples=96, sun=(-0.55, -0.5, 0.67)):
    m = bpy.data.materials.new('ground'); t = paint.Net(m); p = t.n('BsdfPrincipled'); t.set(p.inputs['Base Color'], t.mix(t.noise(3, 6, 0.7), (0.12, 0.085, 0.05), (0.2, 0.15, 0.09))); p.inputs['Roughness'].default_value = 1; t.set(t.n('OutputMaterial').inputs[0], p.outputs[0]); me = bpy.data.meshes.new('g'); me.from_pydata([(-60, -60, 0), (60, -60, 0), (60, 60, 0), (-60, 60, 0)], [], [(0, 1, 2, 3)]); me.materials.append(m); SC.collection.objects.link(bpy.data.objects.new('g', me))
    L = bpy.data.lights.new('s', 'SUN'); L.energy = 4.2; L.angle = 0.03; L.color = (1, 0.93, 0.82); o = bpy.data.objects.new('s', L); o.rotation_euler = Vector(sun).to_track_quat('Z', 'Y').to_euler(); SC.collection.objects.link(o); W = bpy.data.worlds.new('w'); SC.world = W; W.use_nodes = True; W.node_tree.nodes['Background'].inputs[0].default_value = (0.52, 0.66, 0.86, 1); W.node_tree.nodes['Background'].inputs[1].default_value = 0.85
    b = lambda p: Vector((p[0], -p[2], p[1])); c = bpy.data.cameras.new('c'); c.lens = lens; c.clip_end = 300; o = bpy.data.objects.new('c', c); o.location = b(cam); o.rotation_euler = (b(to) - b(cam)).to_track_quat('-Z', 'Y').to_euler(); SC.collection.objects.link(o); SC.camera = o
    SC.render.engine = 'CYCLES'; kit.gpu(SC); SC.cycles.samples = samples; SC.cycles.transparent_max_bounces = 48; SC.cycles.max_bounces = 6; SC.cycles.use_denoising = False; SC.render.resolution_x, SC.render.resolution_y = size; SC.view_settings.view_transform = 'AgX'; SC.view_settings.look = 'AgX - Medium High Contrast'; SC.view_settings.exposure = opt('--ev', 0.0)
def shoot(f): SC.render.image_settings.file_format = 'PNG'; SC.render.filepath = os.path.join(out, f); bpy.ops.render.render(write_still=True)
if __name__ == '__main__' and what.startswith('wd_'):   # a solid piece, from the folder --solid
    d, view, size = opt('--solid', src), opt('--view', 'full'), tuple(int(x) for x in opt('--size', '900x1200').split('x')); MS = sheetmat(d); solid(d, what, (0, 0)); figure((-1.15, -0.95)); stage(*dict(full=((0.7, 1.7, 3.6), (-0.4, 0.72, 0), 34), near=((0.75, 1.15, 1.5), (0.05, 0.0, 0), 36))[view], size); shoot(f'{what}_{view}.png')
elif __name__ == '__main__' and what == 'wood':   # everything there is, stood together: trees 4-6 m apart, each with roots round it, ferns and sticks between them
    import random
    R = random.Random(opt('--seed', 4)); u = R.uniform; d = opt('--solid', src); size = tuple(int(x) for x in opt('--size', '1600x900').split('x')); J = json.load(open(os.path.join(src, 'wood_foliage.json'))); W = json.load(open(os.path.join(d, 'models.json')))['meshes']; pick = lambda k, a: [n for n in a if any(n.startswith(q) for q in k) and '_l' not in n]; MB, MS = barkmat(opt('--bark', 'oak')), sheetmat(d); green, frond_ = leafmat(False), leafmat(True); T, near = [], lambda p, r: all(math.hypot(p[0] - x, p[1] - z) > r for x, z in T)
    for _ in range(4000):
        p = (u(-26, 26), u(-44, 5))
        if near(p, 4.0) and not (abs(p[0] - 0.4) < 1.5 and p[1] > -7): T.append(p)
    ML = green
    for p in T: t, k = u(0, 6.28), u(0.85, 1.1); plant(R.choice(pick(('beech',), J)), 0 if p[1] > -22 else 1, p, t, k); solid(d, R.choice(pick(('wd_root',), W)), p, u(0, 6.28), k)
    ML = frond_
    for _ in range(420):
        p = (u(-15, 15), u(-26, 4.5)); g = noise_.noise(Vector((p[0] * 0.22, p[1] * 0.22, 3.0)))
        if near(p, 0.9) and g > -0.05 and math.hypot(p[0] - 1.0, p[1] - 6.0) > 1.7: plant(R.choice(pick(('fern',), J)), 0 if p[1] > -12 else 1, p, u(0, 6.28), u(0.7, 1.12))
    for _ in range(90): p = (u(-12, 12), u(-20, 5)); near(p, 1.0) and solid(d, R.choice(pick(('wd_twigs',), W)), p, u(0, 6.28), u(0.8, 1.2))
    figure((-0.6, -1.4)); stage((1.0, 1.65, 6.0), (-0.1, 2.0, -6), 24, size, opt('--samples', 128), (-0.62, 0.25, 0.74)); shoot('wood.png')
elif __name__ == '__main__':
    name, lod = (what.split(':') + ['0'])[:2]; view = opt('--view', 'full'); size = tuple(int(x) for x in opt('--size', '900x1200').split('x')); MB, ML = barkmat(opt('--bark', 'oak')), leafmat(name[:4] in ('fern', 'bram')); H = json.load(open(os.path.join(src, 'wood_foliage.json')))[name]['height']
    if H > 3: plant(name, int(lod), (0, 0)); figure((1.3, 0.6)); V_ = dict(full=((3, 1.7, 24), (0.3, 8.0, 0), 30), near=((1.6, 1.6, 4.2), (0.25, 1.35, 0), 30), crown=((3, 1.7, 14), (0, 10.6, 0), 34), under=((1.5, 1.6, 3.5), (0, 11, 0), 24))[view]
    else: plant(name, int(lod), (0, 0)); figure((-1.0, -0.5)); V_ = dict(full=((0.4, 1.6, 3.4), (-0.35, 0.72, 0), 36), near=((0.5, 1.0, 1.5), (0, 0.22, 0), 38), low=((0.2, 0.45, 1.9), (0, 0.24, 0), 40))[view]
    stage(*V_, size); shoot(f'{name}_{lod}_{view}.png')
