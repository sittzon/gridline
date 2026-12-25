"""A vehicle's sheet, baked from the original onto the levels' layout: blender -b --factory-startup --python bake.py -- <original .blend> <low .blend> <out dir> [--size 4096] [--only normal,colour,rest] [--module heli]: the vehicle's script, where it has materials of its own (dress)
Every joint stands 20 m (the module's APART) from the next, so what the game moves apart neither shades nor hides the rest; the three levels
are baked at once, lying in each other (rays meet the original alone). How far off a face its rays start is worked out
face by face (reach): the least from which they meet the original's outside - further, and they'd meet a neighbour's.
Written as <out>/<pass>.npy: colour (rgb, linear), rest (paint / PAINT_MAX + 2 where the outside was met, roughness, ao),
normal (tangent space). One sample a texel: bake at twice the sheet's size, sheet.py halves it."""
import bpy, bmesh, sys, os, time, math, importlib
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); sys.path += [os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', d) for d in ('weapons', 'landmarks')]
import paint, kit
from mathutils import Vector
from mathutils.bvhtree import BVHTree
args = sys.argv[sys.argv.index('--') + 1:]; src, low, out = (os.path.abspath(a) for a in args[:3]); os.makedirs(out, exist_ok=True); t0 = time.time()
def opt(n, v): return type(v)(args[args.index(n) + 1]) if n in args else v
N = opt('--size', 4096); only = opt('--only', 'normal,colour,rest').split(','); own = opt('--module', ''); V_ = importlib.import_module(own) if own else None
def dress(k): V_.dress(paint, k) if V_ else paint.dress(k)
STEPS = {0: (0.0073, 0.0157, 0.0263, 0.043, 0.073), 1: (0.0134, 0.0277, 0.0463, 0.083, 0.124), 2: (0.031, 0.062, 0.103, 0.18, 0.3)}; DEEP = getattr(V_, 'DEEP', {0: 0.09, 1: 0.14, 2: 0.4})
bpy.ops.wm.open_mainfile(filepath=src); SC = bpy.context.scene; high = [o for o in SC.objects if o.type == 'MESH' and 'mat' in o]
with bpy.data.libraries.load(low) as (a, b): b.objects = [n for n in a.objects if n.startswith('L')]
lows = [o for o in b.objects if 'joint' in o]; J = list(dict.fromkeys(o['joint'] for o in lows)); at = {j: k * getattr(V_, 'APART', 20.0) for k, j in enumerate(J)}
def tree(j):
    V, F, n = [], [], 0
    for o in high:
        if o['joint'] != j: continue
        me = o.data; v = np.empty(len(me.vertices) * 3, np.float32); me.vertices.foreach_get('co', v); V += v.reshape(-1, 3).tolist(); F += [tuple(i + n for i in p.vertices) for p in me.polygons]; n = len(V)
    return BVHTree.FromPolygons(V, F)
T = {j: tree(j) for j in J}; pick = np.random.default_rng(3)
BC = [(1 / 3, 1 / 3)] + [(0.05 + 0.9 * u, 0.05 + 0.9 * v) if u + v < 1 else (0.95 - 0.9 * u, 0.95 - 0.9 * v) for u, v in pick.random((3000, 2))]
def reach(T, P, NN, q):
    """how far off this triangle its rays start"""
    area = (P[1] - P[0]).cross(P[2] - P[0]).length / 2; n = max((6, 24, 100)[q], min(3000, int(area / (0.02 + 0.03 * q) ** 2))); got = np.zeros((n, len(STEPS[q])), bool); air = got.copy()
    for i in range(n):
        u, v = BC[i]; w = 1 - u - v; p = P[0] * w + P[1] * u + P[2] * v; d = (NN[0] * w + NN[1] * u + NN[2] * v).normalized()
        for k, e in enumerate(STEPS[q]):
            got[i, k] = all(h[0] is not None and h[1].dot(d) > 0.05 for h in (T.ray_cast(p + d * a, -d, a + DEEP[q]) for a in (e, e * 0.86)))   # (not a start that lies on a face)
            if got[i, k]: h = T.ray_cast(p + d * e, d, 0.35); air[i, k] = h[0] is None or h[1].dot(d) < 0.05   # (nor one inside a part, under whose skin the ray would meet what the part covers: a wheel's disc under its hub came out black)
    if air.any(): got = air
    can = got.any(1);
    if not can.any(): return STEPS[q][1]
    s = got[can].mean(0); return STEPS[q][int(np.argmax(s >= s.max() - min(0.005, max(0.0004, 2e-4 / max(area, 1e-9)))))]   # (what's lost is no more than a coin's size: half a per cent of a wall was a dark wedge over its skirting)
parts, cages, stat = [], [], {}
for o in lows:   # a joint of a level, without the faces that take another's place, and the surface its rays start from
    c = o.copy(); c.data = o.data.copy(); SC.collection.objects.link(c); me = c.data; bm = bmesh.new(); bm.from_mesh(me); tw = bm.faces.layers.int['twin']
    keep = np.array([l.vector[:] for l in me.corner_normals], np.float32).reshape(-1, 3, 3); on = np.array([f[tw] == 0 for f in bm.faces]); bm.free()
    co = np.array([v.co for v in me.vertices]); tri = np.array([p.vertices[:] for p in me.polygons]); assert tri.shape[1] == 3
    # its own copy with every triangle apart, its corners' normals as they were
    v = co[tri[on]].reshape(-1, 3); nn = keep[on]; uv = np.array([l.uv for l in me.uv_layers['sheet'].data]).reshape(-1, 3, 2)[on]; f = np.arange(len(v)).reshape(-1, 3); bpy.data.objects.remove(c)
    e = np.array([reach(T[o['joint']], [Vector(x) for x in v[t]], [Vector(x) for x in nn[i]], o['q']) for i, t in enumerate(f)]); stat[o.name] = {float(k): int((e == k).sum()) for k in np.unique(e)}
    off = np.array([at[o['joint']], 0, 0]); parts.append((v + off, nn, uv)); cages.append(v + off + nn.reshape(-1, 3) * np.repeat(e, 3)[:, None])
def make(name, V):
    me = bpy.data.meshes.new(name); me.from_pydata(V.tolist(), [], np.arange(len(V)).reshape(-1, 3).tolist()); me.update(); ob = bpy.data.objects.new(name, me); SC.collection.objects.link(ob); ob.hide_render = True; return ob
lo = make('low', np.concatenate([p[0] for p in parts])); cage = make('cage', np.concatenate(cages)); me = lo.data; me.shade_smooth()
me.uv_layers.new(name='sheet').data.foreach_set('uv', np.concatenate([p[2] for p in parts]).astype(np.float32).ravel()); me.normals_split_custom_set(np.concatenate([p[1] for p in parts]).reshape(-1, 3).tolist())
print(f'REACH {time.time() - t0:.0f} s', stat, flush=True)
img = bpy.data.images.new('bake', N, N, float_buffer=True, alpha=True); img.colorspace_settings.name = 'Non-Color'
m = bpy.data.materials.new('target'); m.use_nodes = True; tn = m.node_tree.nodes.new('ShaderNodeTexImage'); tn.image = img; m.node_tree.nodes.active = tn; me.materials.append(m)
for o in high: o.location.x = at[o['joint']]
SC.render.engine = 'CYCLES'; cy = SC.cycles; cy.use_denoising = False; print('ON', kit.gpu(SC), flush=True)
if SC.world is None: SC.world = bpy.data.worlds.new('w')
B = SC.render.bake; B.use_selected_to_active = True; B.use_cage = True; B.cage_object = cage; B.cage_extrusion = 0.0; B.max_ray_distance = 0.0; B.margin = 0
for k in only:
    t1 = time.time(); dress(k); buf = np.zeros(N * N * 4, np.float32); img.pixels.foreach_set(buf); cy.samples = opt('--samples', 1)
    lo.hide_render = False; bpy.ops.object.select_all(action='DESELECT'); [h.select_set(True) for h in high]; lo.select_set(True); bpy.context.view_layer.objects.active = lo
    bpy.ops.object.bake(type='NORMAL' if k == 'normal' else 'EMIT', use_clear=False, margin=0, use_selected_to_active=True, use_cage=True, cage_object='cage'); lo.hide_render = True
    img.pixels.foreach_get(buf); np.save(os.path.join(out, f'{k}.npy'), buf.reshape(N, N, 4)[..., :3].astype(np.float16)); print(f'BAKED {k} {time.time() - t1:.0f} s', flush=True)
