"""Pictures of a vehicle's original: blender -b <original.blend> --python shots.py -- <out dir> [view,view] [--clay] [--size 1600] [--samples 64]
or of one of the game's levels under its baked sheet: blender -b <low.blend> --python shots.py -- <out dir> [views] --level 0 [--maps <bake dir>] (none: plain grey)
--module tankb: another vehicle's than the Vael tank's; --camo <name>: painted otherwise than its own (paint.py CAMO)"""
import bpy, math, sys, os, importlib
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); sys.path += [os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', d) for d in ('weapons', 'landmarks')]
from mathutils import Matrix, Vector
import kit
args = sys.argv[sys.argv.index('--') + 1:]
def opt(n, v): return type(v)(args[args.index(n) + 1]) if n in args else v
T = importlib.import_module(opt('--module', 'tank'))
out = args[0]; os.makedirs(out, exist_ok=True); want = args[1].split(',') if len(args) > 1 and not args[1].startswith('--') else None
SC = bpy.context.scene; B = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))   # the game's axes to Blender's
def b(p): return Vector((p[0], -p[2], p[1]))
by = {}; LEVEL = opt('--level', -1)
for o in SC.objects:
    if o.type != 'MESH': continue
    if LEVEL >= 0 and o.get('q') != LEVEL: o.hide_render = True
    elif 'joint' in o: by.setdefault(o['joint'], []).append(o)
X_, IDLER_D = getattr(T, 'TRACK_X', 1.45), getattr(T, 'IDLER_D', 0.6)
TURN, ELEV = opt('--turret', 0.0), opt('--gun', 0.03)

def place(j, M):   # the joint's objects, copied to M (the game's axes)
    for o in by[j]:
        c = o.copy(); SC.collection.objects.link(c); c.matrix_world = B @ M @ B.inverted()
def assemble():
    if hasattr(T, 'assemble'): T.assemble(by, B); return   # (it knows its own way together)
    if not hasattr(T, 'WHEELS'):   # a turret alone (aa.py): every joint at its own place
        for j, p in T.JOINTS.items():
            for o in by[j]: o.matrix_world = B @ Matrix.Translation(p) @ Matrix.Rotation(ELEV if j == 'gun' else 0.0, 4, 'X') @ B.inverted()
        return
    Tm = Matrix.Translation(T.TURRET) @ Matrix.Rotation(TURN, 4, 'Y'); G = Tm @ Matrix.Translation(Vector(T.GUN) - Vector(T.TURRET)) @ Matrix.Rotation(ELEV, 4, 'X')
    for o in by['turret']: o.matrix_world = B @ Tm @ B.inverted()
    for j in ('gun', 'barrel'):
        for o in by[j]: o.matrix_world = B @ G @ B.inverted()
    for sx in (-1, 1):
        S = Matrix.Translation((sx * X_, 0, 0)) @ (Matrix.Rotation(math.pi, 4, 'Y') if sx < 0 else Matrix())
        for i, (y, z) in enumerate(T.WHEELS): place('wheel', Matrix.Translation((sx * X_, y, z)) @ Matrix.Rotation(i * 1.3, 4, 'X') @ (Matrix.Rotation(math.pi, 4, 'Y') if sx < 0 else Matrix()))
        place('wheel', Matrix.Translation((sx * X_, *T.IDLER)) @ (Matrix.Rotation(math.pi, 4, 'Y') if sx < 0 else Matrix()) @ Matrix.Diagonal((1, IDLER_D / T.WHEEL_D, IDLER_D / T.WHEEL_D, 1)))
        place('sprocket', Matrix.Translation((sx * X_, *T.SPROCKET)) @ (Matrix.Rotation(math.pi, 4, 'Y') if sx < 0 else Matrix()))
        # the track, as trackPath / trackLinks in public/js/models.js lay it
        C = T.PATH; psi = []; segs = []; L = 0
        for i in range(4):
            a, c = C[i], C[(i + 1) % 4]; dz, dy = c[0] - a[0], c[1] - a[1]; p = math.atan2(dy, dz) + math.asin((a[2] - c[2]) / math.hypot(dz, dy))
            while i and p < psi[-1]: p += math.tau
            psi.append(p)
        for i in range(4):
            a, c = C[i], C[(i + 1) % 4]; o = (math.sin(psi[i]), -math.cos(psi[i])); p0 = (a[0] + a[2] * o[0], a[1] + a[2] * o[1]); p1 = (c[0] + c[2] * o[0], c[1] + c[2] * o[1]); l = math.dist(p0, p1)
            segs.append((L, l, p0, p1, psi[i])); L += l; q = psi[(i + 1) % 4] + (math.tau if i == 3 else 0); segs.append((L, c[2] * (q - psi[i]), c, None, psi[i])); L += c[2] * (q - psi[i])
        n = round(L / 0.158); s = 0.05; k = 0
        for i in range(n):
            while k < len(segs) - 1 and s > segs[k][0] + segs[k][1]: k += 1
            g = segs[k]; t = s - g[0]
            if g[3]: z, y, ps = g[2][0] + (g[3][0] - g[2][0]) * t / g[1], g[2][1] + (g[3][1] - g[2][1]) * t / g[1], g[4]
            else: ps = g[4] + t / g[2][2]; z, y = g[2][0] + g[2][2] * math.sin(ps), g[2][1] - g[2][2] * math.cos(ps)
            place('link', Matrix.Translation((sx * X_, y, z)) @ Matrix.Rotation(-ps, 4, 'X')); s += L / n
    for j in ('wheel', 'sprocket', 'link'):
        for o in by[j]: o.hide_render = True

PLAIN = dict(paint=(0.16, 0.175, 0.115, 0.55, 0), gear=(0.045, 0.045, 0.042, 0.5, 0.4), steel=(0.32, 0.31, 0.29, 0.35, 1), track=(0.09, 0.075, 0.06, 0.55, 0.7), rubber=(0.022, 0.022, 0.022, 0.8, 0), glass=(0.02, 0.03, 0.045, 0.06, 0), lamp=(0.75, 0.75, 0.7, 0.12, 0),
    redlens=(0.4, 0.015, 0.01, 0.15, 0), canvas=(0.2, 0.18, 0.115, 0.95, 0), tarp=(0.12, 0.125, 0.075, 0.9, 0), pack=(0.14, 0.13, 0.075, 0.95, 0), net=(0.1, 0.105, 0.06, 1, 0), strap=(0.11, 0.1, 0.06, 0.9, 0), wood=(0.33, 0.22, 0.12, 0.75, 0), bark=(0.26, 0.19, 0.12, 0.9, 0),
    olive=(0.105, 0.125, 0.065, 0.6, 0), red=(0.3, 0.02, 0.012, 0.4, 0), grip=(0.12, 0.13, 0.088, 0.95, 0), dark=(0.008, 0.008, 0.008, 0.9, 0), stencil=(0.6, 0.6, 0.55, 0.7, 0))
PLAIN.update(getattr(T, 'PLAIN', {}))
def plain():
    for o in SC.objects:
        if o.type != 'MESH' or 'mat' not in o: continue
        n = o['mat']; m = bpy.data.materials.get(n)
        if not m:
            m = bpy.data.materials.new(n); m.use_nodes = True; p = m.node_tree.nodes['Principled BSDF']; r, g, bl, ro, me = PLAIN[n]
            p.inputs['Base Color'].default_value = (r, g, bl, 1); p.inputs['Roughness'].default_value = ro; p.inputs['Metallic'].default_value = me
        if not o.data.materials: o.data.materials.append(m)

def sheet(d):
    """the levels' material: the baked sheet put together as the game's shader does, the pictures' camouflage on it"""
    import numpy as np, paint
    def img(n, a, rgb=None):
        h = a.shape[0]; px = np.ones((h, h, 4), np.float32); px[..., :3] = a; i = bpy.data.images.new(n, h, h, float_buffer=True); i.colorspace_settings.name = 'Non-Color'; i.pixels.foreach_set(px.ravel()); i.pack(); return i
    m = bpy.data.materials.new('sheet'); t = paint.Net(m); p = t.n('BsdfPrincipled'); t.set(t.n('OutputMaterial').inputs[0], p.outputs[0])
    if not d: p.inputs['Base Color'].default_value = (0.2, 0.2, 0.19, 1); p.inputs['Roughness'].default_value = 0.6
    else:
        M = {}
        for k in ('colour', 'rest', 'normal'):
            v = np.load(os.path.join(d, k + '.npy')).astype(np.float32); v[..., 0] -= 2.0 * (v[..., 0] > 1.5) if k == 'rest' else 0.0; x = t.n('TexImage'); x.image = img(k, v); M[k] = x.outputs[0]
        r = t.xyz(M['rest']); gear = hasattr(T, 'GEAR'); col = M['colour'] if gear else t.mix(1.0, M['colour'], t.mix(1.0, paint.camouflage(t), t.mul(r[0], paint.PAINT_MAX), 'MULTIPLY'), 'ADD')
        if gear: t.set(p.inputs['Metallic'], r[0])   # (a weapon's: the metal, where a vehicle's has its paint)
        t.set(p.inputs['Base Color'], col); t.set(p.inputs['Roughness'], r[1]); n = t.n('NormalMap', uv_map='sheet'); t.set(n.inputs['Color'], M['normal']); t.set(p.inputs['Normal'], n.outputs[0])
    for o in SC.objects:
        if o.type == 'MESH' and 'joint' in o: o.data.materials.clear(); o.data.materials.append(m)
        elif o.type == 'MESH' and 'lit' in o: o['mat'] = 'lamp' if o.name.endswith('lamps') else 'redlens'

def world():
    w = bpy.data.worlds.new('w'); SC.world = w; w.use_nodes = True; nt = w.node_tree; bg = nt.nodes['Background']
    g = nt.nodes.new('ShaderNodeTexGradient'); co = nt.nodes.new('ShaderNodeTexCoord'); mp = nt.nodes.new('ShaderNodeMapping'); ra = nt.nodes.new('ShaderNodeValToRGB')
    mp.inputs['Rotation'].default_value = (0, math.radians(90), 0); mp.inputs['Location'].default_value = (0.5, 0, 0); mp.inputs['Scale'].default_value = (0.5, 0.5, 0.5)
    nt.links.new(co.outputs['Generated'], mp.inputs['Vector']); nt.links.new(mp.outputs['Vector'], g.inputs['Vector']); nt.links.new(g.outputs['Fac'], ra.inputs['Fac']); nt.links.new(ra.outputs['Color'], bg.inputs['Color'])
    e = ra.color_ramp.elements; e[0].position = 0.0; e[0].color = (0.62, 0.7, 0.8, 1); e[1].position = 1.0; e[1].color = (0.2, 0.19, 0.18, 1); bg.inputs['Strength'].default_value = 0.75
    s = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); s.data.energy = 4.2; s.data.angle = 0.02; s.data.color = (1, 0.93, 0.83); s.rotation_euler = (math.radians(48), math.radians(6), math.radians(opt('--sun', 215.0))); SC.collection.objects.link(s)
    bpy.ops.mesh.primitive_plane_add(size=80, location=(0, 0, getattr(T, 'FLOOR', -0.035))); m = bpy.data.materials.new('floor'); m.use_nodes = True; m.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.3, 0.29, 0.27, 1); m.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = 0.95; bpy.context.object.data.materials.append(m)

VIEWS = dict(lid=((-0.4, 2.9, -1.6), (-0.62, 2.55, 0.6), 45), front=((5.6, 3.0, -8.4), (0, 1.0, -0.6), 35), rear=((-5.8, 3.4, 8.0), (0, 1.05, 0.3), 35), side=((11.5, 1.8, 0), (0, 1.15, -0.55), 38), left=((-5.6, 2.6, -8.4), (0, 1.0, -0.6), 35), top=((3.6, 7.6, 2.6), (0, 1.3, -0.3), 40),
    bow=((2.6, 2.3, -5.6), (0.55, 1.0, -2.6), 45), roof=((-2.6, 3.9, 2.9), (0.0, 2.25, 0.3), 45), bustle=((2.4, 3.4, 5.0), (0.2, 2.0, 2.0), 45), stern=((-2.2, 2.0, 6.2), (0.15, 1.1, 3.0), 45),
    wheels=((-4.4, 1.0, 3.6), (-1.6, 0.65, 1.7), 42), cheek=((3.6, 2.3, -3.6), (0.95, 1.85, -1.3), 50), fender=((-3.4, 2.9, 1.6), (-1.4, 1.5, 0.4), 45), deck=((0.6, 4.2, 3.9), (0.1, 1.5, 1.9), 45), muzzle=((1.0, 2.25, -7.2), (0, 1.95, -6.1), 50), hatch=((-0.2, 2.9, -1.4), (-0.55, 2.3, 0.35), 45))
VIEWS.update(getattr(T, 'VIEWS', {}))
def shoot():
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); SC.collection.objects.link(cam); SC.camera = cam; n = opt('--size', 1600)
    SC.render.engine = 'CYCLES'; cy = SC.cycles; cy.samples = opt('--samples', 48); cy.use_denoising = True; print('ON', kit.gpu(SC), flush=True)
    SC.render.resolution_x = n; SC.render.resolution_y = round(n * 0.66); SC.view_settings.view_transform = 'AgX'; SC.view_settings.look = 'AgX - Medium High Contrast'; SC.view_settings.exposure = opt('--ev', 0.35)
    SC.render.use_persistent_data = True; SC.render.image_settings.file_format = 'JPEG'; SC.render.image_settings.quality = 93
    for k in (want or VIEWS):
        e, t, l = VIEWS[k]; e, t = b(e), b(t); cam.location = e; cam.rotation_euler = (t - e).to_track_quat('-Z', 'Y').to_euler(); cam.data.lens = l; SC.render.filepath = os.path.join(out, k + '.jpg'); bpy.ops.render.render(write_still=True)

if __name__ == '__main__':
    import paint; paint.LOOK = opt('--camo', T.CAMO)
    if LEVEL >= 0: sheet(opt('--maps', '')); plain()
    elif '--clay' in args: plain()
    else:
        T.dress(paint) if hasattr(T, 'dress') else paint.dress()
    assemble(); world(); shoot()
