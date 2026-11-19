# Gridline model builder — run with Blender (dev-time only; the game itself has no dependencies):
#
#   blender -b --factory-startup --python tools/blender/build_models.py -- public/models [--preview screenshots/models]
#
# Every mesh is authored procedurally in GAME coordinates (+X right, +Y up, -Z forward, metres) so it
# plugs straight into the joint hierarchy in public/js/models.js. Blender does the heavy lifting:
# bevels, subdivision, solidify, smoothing/split normals and per-vertex ambient-occlusion baking.
# Output: models.bin (interleaved f32 pos3 normal3 ao1 + u16 indices) and models.json (offsets).
import bpy, bmesh, math, json, struct, os, sys, random
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = argv[0] if argv else 'public/models'
PREVIEW = argv[argv.index('--preview') + 1] if '--preview' in argv else None
random.seed(7)

bpy.ops.wm.read_factory_settings(use_empty=True)
SCENE = bpy.context.scene
COL = bpy.data.collections.new('build')
SCENE.collection.children.link(COL)

# ---------------------------------------------------------------- toolkit
def obj_from_bm(bm, name='part'):
    me = bpy.data.meshes.new(name)
    bm.normal_update()
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    COL.objects.link(ob)
    return ob

def modifier(ob, kind, **kw):
    m = ob.modifiers.new(kind.lower(), kind)
    for k, v in kw.items():
        setattr(m, k, v)
    return ob

def apply(ob):
    if not ob.modifiers:
        return ob
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    ob.modifiers.clear()
    ob.data = me
    return ob

def smooth(ob, sharp_deg=None):
    """organic: sharp_deg None -> fully smooth; hard surface: split edges sharper than sharp_deg"""
    me = ob.data
    me.shade_smooth()
    if sharp_deg is not None:
        me.set_sharp_from_angle(angle=math.radians(sharp_deg))
    ob['sharp'] = -1 if sharp_deg is None else sharp_deg
    return ob

def xform(bm, fn):
    for v in bm.verts:
        v.co = Vector(fn(*v.co))

def box(c, s, bevel=0.0, seg=2, rot=None, fn=None, sharp=35, name='box'):
    """box centred at c with full size s; fn(x,y,z) deforms unit-cube coords (-0.5..0.5) before scaling"""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    if fn:
        xform(bm, fn)
    xform(bm, lambda x, y, z: (x * s[0], y * s[1], z * s[2]))
    if rot:
        bmesh.ops.rotate(bm, verts=bm.verts, matrix=rot)
    bmesh.ops.translate(bm, verts=bm.verts, vec=Vector(c))
    ob = obj_from_bm(bm, name)
    if bevel > 0:
        modifier(ob, 'BEVEL', width=bevel, segments=seg, limit_method='ANGLE', angle_limit=math.radians(30))
        apply(ob)
    return smooth(ob, sharp)

def rot_x(a): return Matrix.Rotation(a, 3, 'X')
def rot_y(a): return Matrix.Rotation(a, 3, 'Y')
def rot_z(a): return Matrix.Rotation(a, 3, 'Z')

def ring(center, a, b, n=2.0, N=16, axis='y', phase=0.0, wobble=None):
    """superellipse ring perpendicular to axis; n=2 ellipse, larger n -> rounded rectangle"""
    cx, cy, cz = center
    pts = []
    for i in range(N):
        t = 2 * math.pi * i / N + phase
        c, s = math.cos(t), math.sin(t)
        u = a * math.copysign(abs(c) ** (2 / n), c)
        w = b * math.copysign(abs(s) ** (2 / n), s)
        if wobble:
            k = wobble(t)
            u *= k; w *= k
        if axis == 'y':
            pts.append((cx + u, cy, cz + w))
        elif axis == 'z':
            pts.append((cx + u, cy + w, cz))
        else:
            pts.append((cx, cy + u, cz + w))
    return pts

def loft(rings, cap0=True, cap1=True, sharp=None, name='loft', closed=True):
    bm = bmesh.new()
    vs = [[bm.verts.new(p) for p in r] for r in rings]
    N = len(rings[0])
    for a, b in zip(vs, vs[1:]):
        for i in range(N if closed else N - 1):
            j = (i + 1) % N
            try:
                bm.faces.new((a[i], a[j], b[j], b[i]))
            except ValueError:
                pass
    def fan(r, rev):
        c = bm.verts.new(sum((v.co for v in r), Vector()) / len(r))
        for i in range(N):
            j = (i + 1) % N
            f = (r[i], c, r[j]) if rev else (r[j], c, r[i])
            try:
                bm.faces.new(f)
            except ValueError:
                pass
    if cap0:
        fan(vs[0], False)
    if cap1:
        fan(vs[-1], True)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    ob = obj_from_bm(bm, name)
    return smooth(ob, sharp)

def poly_loft(stations, sharp=40, name='ploft'):
    """stations: list of (z, [(x, y), ...]) polygons (same vertex count) lofted along Z"""
    return loft([[(x, y, z) for x, y in pts] for z, pts in stations], sharp=sharp, name=name)

def frame_along(t):
    t = t.normalized()
    ref = Vector((0, 1, 0)) if abs(t.y) < 0.9 else Vector((1, 0, 0))
    u = t.cross(ref).normalized()
    v = u.cross(t).normalized()
    return u, v

def tube(path, radii, N=8, cap=True, sharp=None, name='tube', flat=1.0):
    """tube along a polyline; radii per point (or scalar); flat squashes the v axis"""
    path = [Vector(p) for p in path]
    if not isinstance(radii, (list, tuple)):
        radii = [radii] * len(path)
    rings = []
    for i, p in enumerate(path):
        a = path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]
        u, v = frame_along(a)
        r = radii[i]
        rings.append([tuple(p + (u * math.cos(2 * math.pi * k / N) + v * math.sin(2 * math.pi * k / N) * flat) * r) for k in range(N)])
    return loft(rings, cap, cap, sharp=sharp, name=name)

def cyl(p0, p1, r0, r1=None, N=16, sharp=40, bevel=0.0, name='cyl'):
    ob = tube([p0, p1], [r0, r1 if r1 is not None else r0], N=N, sharp=sharp, name=name)
    if bevel > 0:
        modifier(ob, 'BEVEL', width=bevel, segments=2, limit_method='ANGLE', angle_limit=math.radians(40))
        apply(ob); smooth(ob, sharp)
    return ob

def uvsphere(c, r, seg=16, rings=10, fn=None, name='sph'):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=rings, radius=1.0)
    # Blender's uv sphere poles are on Z; rotate so poles sit on Y (game up)
    bmesh.ops.rotate(bm, verts=bm.verts, matrix=rot_x(-math.pi / 2))
    if fn:
        xform(bm, fn)
    xform(bm, lambda x, y, z: (c[0] + x * r[0], c[1] + y * r[1], c[2] + z * r[2]))
    return smooth(obj_from_bm(bm, name))

def subsurf(ob, levels=1):
    modifier(ob, 'SUBSURF', levels=levels, render_levels=levels)
    apply(ob)
    return smooth(ob, None if ob.get('sharp', -1) == -1 else ob['sharp'])

def solidify(ob, t, offset=-1):
    modifier(ob, 'SOLIDIFY', thickness=t, offset=offset)
    apply(ob)
    return smooth(ob, None if ob.get('sharp', -1) == -1 else ob['sharp'])

def displace_noise(ob, amp, scale, seed=0):
    rnd = random.Random(seed)
    ph = [rnd.random() * 10 for _ in range(6)]
    me = ob.data
    me.calc_normals_split() if hasattr(me, 'calc_normals_split') else None
    for v in me.vertices:
        p = v.co
        n = (math.sin(p.x * scale + ph[0]) * math.sin(p.y * scale * 1.3 + ph[1]) + math.sin(p.z * scale * 0.9 + ph[2]) * math.sin(p.x * scale * 1.7 + ph[3]) * 0.6
             + math.sin(p.y * scale * 2.3 + ph[4]) * 0.3)
        v.co = p + v.normal * amp * n
    me.update()
    return ob

def mirror_x(ob):
    modifier(ob, 'MIRROR', use_axis=(True, False, False), use_clip=False, use_mirror_merge=True)
    apply(ob)
    return smooth(ob, None if ob.get('sharp', -1) == -1 else ob['sharp'])

# ---------------------------------------------------------------- export
MESHES = {}  # name -> list of objects

def part(name, *obs):
    MESHES.setdefault(name, []).extend(obs)

def extract(ob):
    me = ob.data
    me.calc_loop_triangles()
    cn = me.corner_normals
    verts, idx, keymap = [], [], {}
    for tri in me.loop_triangles:
        for li in tri.loops:
            vi = me.loops[li].vertex_index
            p = me.vertices[vi].co
            n = cn[li].vector
            key = (round(p.x, 5), round(p.y, 5), round(p.z, 5), round(n.x, 3), round(n.y, 3), round(n.z, 3))
            k = keymap.get(key)
            if k is None:
                k = len(verts)
                keymap[key] = k
                verts.append([p.x, p.y, p.z, n.x, n.y, n.z, 1.0])
            idx.append(k)
    return verts, idx

# fixed cosine-weighted hemisphere sample set
AO_DIRS = []
for i in range(28):
    u1 = (i + 0.5) / 28
    u2 = (i * 0.618034) % 1.0
    r = math.sqrt(u1)
    th = 2 * math.pi * u2
    AO_DIRS.append((r * math.cos(th), r * math.sin(th), math.sqrt(max(0.0, 1 - u1))))

def bake_ao(verts, idx, dist, strength):
    bvh = BVHTree.FromPolygons([Vector(v[:3]) for v in verts], [idx[i:i + 3] for i in range(0, len(idx), 3)], epsilon=0.0)
    for v in verts:
        p, n = Vector(v[:3]), Vector(v[3:6]).normalized()
        t = n.orthogonal().normalized()
        b = n.cross(t)
        hits = 0
        for dx, dy, dz in AO_DIRS:
            d = (t * dx + b * dy + n * dz).normalized()
            loc, _, _, _ = bvh.ray_cast(p + n * 0.0015, d, dist)
            if loc is not None:
                hits += 1
        v[6] = max(0.25, 1.0 - strength * hits / len(AO_DIRS))

def export():
    os.makedirs(OUT, exist_ok=True)
    blob = bytearray()
    manifest = {}
    total_tris = 0
    for name, obs in MESHES.items():
        verts, idx = [], []
        for ob in obs:
            v, i = extract(ob)
            base = len(verts)
            verts += v
            idx += [k + base for k in i]
        ao = AO.get(name)
        if ao:
            bake_ao(verts, idx, *ao)
        if len(verts) > 65535:
            raise RuntimeError(f'{name}: too many vertices ({len(verts)})')
        lo = [min(v[k] for v in verts) for k in range(3)]
        hi = [max(v[k] for v in verts) for k in range(3)]
        vo = len(blob)
        for v in verts:
            blob += struct.pack('<7f', *v)
        io = len(blob)
        blob += struct.pack(f'<{len(idx)}H', *idx)
        while len(blob) % 4:
            blob += b'\0'
        manifest[name] = {'vo': vo, 'vc': len(verts), 'io': io, 'ic': len(idx), 'min': [round(x, 4) for x in lo], 'max': [round(x, 4) for x in hi]}
        total_tris += len(idx) // 3
        print(f'  {name:14s} {len(verts):6d} verts {len(idx) // 3:6d} tris')
    with open(os.path.join(OUT, 'models.bin'), 'wb') as f:
        f.write(blob)
    with open(os.path.join(OUT, 'models.json'), 'w') as f:
        json.dump({'format': 'pos3 normal3 ao1 f32 + u16 indices', 'meshes': manifest}, f, separators=(',', ':'))
    print(f'wrote {len(manifest)} meshes, {total_tris} tris, {len(blob) / 1024:.0f} KiB -> {OUT}')

AO = {}  # name -> (ray distance, strength)

# ================================================================= SOLDIER
# All soldier parts live in the joint spaces used by writeSoldier() in public/js/models.js.

def build_head():
    # head joint at the top of the neck; skull centred ~0.115 above it
    def skull(x, y, z):
        u, v, w = x, y, z  # unit sphere coords (y up, -z = face)
        front = max(0.0, -w)
        if v < -0.2:  # jaw narrows, chin juts slightly forward
            k = min(1.0, (-0.2 - v) / 0.8)
            u *= 1 - 0.28 * k
            w = w * (1 - 0.18 * k) - 0.06 * k * front
        if w > 0 and v > -0.3:
            w *= 1.08  # occiput
        w -= 0.26 * math.exp(-((u / 0.14) ** 2 + ((v + 0.04) / 0.2) ** 2)) * (front ** 3)   # nose bridge & tip
        w -= 0.1 * math.exp(-((u / 0.25) ** 2 + ((v + 0.2) / 0.06) ** 2)) * (front ** 3)   # nostrils / base
        w += 0.04 * math.exp(-((u / 0.3) ** 2 + ((v + 0.42) / 0.035) ** 2)) * front      # mouth line
        w -= 0.05 * math.exp(-((u / 0.3) ** 2 + ((v + 0.68) / 0.12) ** 2)) * front      # chin
        w -= 0.07 * math.exp(-((v - 0.3) / 0.09) ** 2) * front ** 2                         # brow ridge
        w += 0.1 * math.exp(-(((abs(u) - 0.38) / 0.17) ** 2 + ((v - 0.15) / 0.12) ** 2)) * front  # eye sockets
        u *= 1 + 0.06 * math.exp(-((v - 0.0) / 0.2) ** 2) * front                           # cheekbones
        return u, v, w
    head = uvsphere((0, 0.115, -0.003), (0.079, 0.113, 0.098), seg=40, rings=28, fn=skull, name='head')
    ears = [uvsphere((sx * 0.078, 0.11, 0.008), (0.012, 0.029, 0.02), seg=10, rings=6, name='ear') for sx in (-1, 1)]
    neck = cyl((0, -0.07, 0.01), (0, 0.06, 0.008), 0.052, 0.05, N=16, sharp=None)
    part('head', head, neck, *ears)
    AO['head'] = (0.05, 0.7)

def build_scarf():
    # shemagh wrapped round the neck and up over the jaw (head joint space)
    rings = []
    for y, a, b in [(-0.075, 0.066, 0.07), (-0.02, 0.07, 0.075), (0.02, 0.079, 0.088), (0.055, 0.086, 0.1), (0.078, 0.084, 0.1)]:
        rings.append(ring((0, y, -0.002), a, b, 2.2, 22, 'y', wobble=lambda t, y=y: 1 + 0.035 * math.sin(t * 7 + y * 60)))
    ob = loft(rings, False, False)
    solidify(ob, 0.008, 1)
    knot = uvsphere((0.0, -0.035, 0.08), (0.035, 0.028, 0.025), 10, 6)
    part('scarf', ob, knot)
    AO['scarf'] = (0.04, 0.6)

def build_helmet():
    # high-cut ballistic helmet over the skull (head joint space)
    def cut_y(x, z):
        th = math.atan2(x, -z)  # 0 = front
        return 0.112 + 0.07 * max(math.cos(th), 0) ** 0.7 + 0.055 * math.exp(-((abs(th) - 1.65) / 0.42) ** 2) - 0.012 * max(-math.cos(th), 0)
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=32, v_segments=20, radius=1.0)
    bmesh.ops.rotate(bm, verts=bm.verts, matrix=rot_x(-math.pi / 2))
    xform(bm, lambda x, y, z: (x * 0.126, 0.128 + y * 0.142, 0.004 + z * 0.142 * (1.04 if z > 0 else 1.0)))
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.y < cut_y(v.co.x, v.co.z)], context='VERTS')
    shell = obj_from_bm(bm, 'helmet')
    smooth(shell)
    solidify(shell, 0.011, 1)
    modifier(shell, 'BEVEL', width=0.003, segments=2, limit_method='ANGLE', angle_limit=math.radians(50)); apply(shell); smooth(shell)
    bits = []
    for sx in (-1, 1):  # ARC rails
        bits.append(box((sx * 0.128, 0.19, 0.0), (0.012, 0.022, 0.13), 0.003, rot=rot_y(0) @ rot_z(sx * 0.18)))
    bits.append(box((0, 0.245, -0.128), (0.05, 0.035, 0.025), 0.004, rot=rot_x(0.35)))     # NVG shroud
    bits.append(box((0, 0.27, 0.06), (0.08, 0.008, 0.06), 0.002, rot=rot_x(-0.5)))         # velcro patch
    bits.append(box((0, 0.2, 0.135), (0.06, 0.03, 0.012), 0.003, rot=rot_x(-0.25)))       # counterweight pouch
    part('helmet', shell, *bits)
    AO['helmet'] = (0.04, 0.6)

def build_torso():
    # hip joint space: crotch at -0.08, neck base at 0.6
    prof = [(-0.09, 0.11, 0.085, 0.01), (-0.05, 0.15, 0.105, 0.005), (0.02, 0.172, 0.115, 0.0), (0.09, 0.174, 0.113, 0.0),
            (0.17, 0.156, 0.104, -0.006), (0.25, 0.163, 0.11, -0.012), (0.33, 0.183, 0.12, -0.016), (0.41, 0.196, 0.118, -0.01),
            (0.47, 0.2, 0.108, 0.0), (0.52, 0.168, 0.09, 0.006), (0.565, 0.105, 0.07, 0.01), (0.6, 0.06, 0.055, 0.01)]
    rings = [ring((0, y, z), a, b, 2.5, 22, 'y') for y, a, b, z in prof]
    ob = loft(rings)
    subsurf(ob, 1)
    displace_noise(ob, 0.003, 60, 1)
    part('torso', ob)
    AO['torso'] = (0.08, 0.6)

def build_vest():
    obs = []
    def plate(z, front):
        return box((0, 0.36, z), (0.29, 0.31, 0.045), 0.012, 3,
                   fn=lambda x, y, zz: (x, y, zz + (0.035 * (x / 0.5) ** 2) * (1 if front else -1)))
    obs += [plate(-0.135, True), plate(0.128, False)]
    # cummerbund wrapping the ribs
    cb = loft([ring((0, y, 0), 0.2, 0.135, 2.6, 22, 'y') for y in (0.22, 0.29, 0.36)], False, False)
    obs.append(solidify(cb, 0.012, 1))
    for sx in (-1, 1):  # shoulder straps over the trapezius
        obs.append(tube([(sx * 0.1, 0.49, -0.15), (sx * 0.105, 0.535, -0.06), (sx * 0.105, 0.54, 0.05), (sx * 0.1, 0.5, 0.14)], 0.032, 6, flat=0.35, sharp=None))
    for i in (-1, 0, 1):  # rifle mag pouches with flaps
        obs.append(box((i * 0.083, 0.28, -0.175), (0.072, 0.115, 0.05), 0.008, 2))
        obs.append(box((i * 0.083, 0.335, -0.18), (0.076, 0.02, 0.056), 0.006, 2))
    obs.append(box((-0.075, 0.43, -0.168), (0.1, 0.08, 0.03), 0.008))                   # admin pouch
    obs.append(box((0.2, 0.33, 0.03), (0.055, 0.16, 0.095), 0.01))                      # radio pouch
    obs.append(box((0, 0.5, 0.165), (0.1, 0.03, 0.02), 0.006))                          # drag handle
    # belt + pouches
    belt = loft([ring((0, y, 0.0), 0.18, 0.124, 2.4, 22, 'y') for y in (0.08, 0.13)], False, False)
    obs.append(solidify(belt, 0.014, 1))
    obs.append(box((0, 0.105, -0.13), (0.06, 0.04, 0.02), 0.004))                       # buckle
    obs.append(box((0.165, 0.05, 0.06), (0.05, 0.11, 0.11), 0.012))                     # dump pouch
    obs.append(box((-0.15, 0.06, 0.09), (0.05, 0.1, 0.08), 0.012))                      # IFAK
    obs.append(box((-0.19, 0.08, -0.02), (0.04, 0.12, 0.06), 0.008))                    # holster-ish pouch
    # assault pack
    obs.append(box((0, 0.34, 0.195), (0.25, 0.3, 0.1), 0.03, 3, fn=lambda x, y, z: (x * (1 - 0.1 * (y + 0.5)), y, z * (1 - 0.15 * (y + 0.5)))))
    obs.append(box((0, 0.48, 0.2), (0.22, 0.04, 0.11), 0.015, 2))                        # lid
    obs.append(box((0, 0.27, 0.25), (0.17, 0.13, 0.03), 0.012, 2))                       # front pocket
    for sx in (-1, 1):
        obs.append(box((sx * 0.08, 0.34, 0.247), (0.025, 0.28, 0.008), 0.002))          # compression straps
    for o in obs:
        if o.get('sharp', -1) != -1:
            smooth(o, 45)
    part('vest', *obs)
    AO['vest'] = (0.07, 0.75)

def limb(name, prof, back=None, N=14, folds=0.025):
    """unit limb along Z: t=0 (proximal) at z=+0.5, t=1 (distal) at z=-0.5, radius <= 0.5.
    prof: [(t, r)], back: (t0, t1, amount) bulge toward -y (calf) or +y."""
    rings = []
    for t, r in prof:
        cy = 0.0
        if back:
            t0, t1, amt = back
            if t0 < t < t1:
                cy = amt * math.sin(math.pi * (t - t0) / (t1 - t0))
        rings.append(ring((0, cy, 0.5 - t), r, r * 0.96, 2.0, N, 'z', wobble=lambda a, t=t: 1 + folds * math.sin(a * 5 + t * 17)))
    ob = loft(rings)
    part(name, ob)
    AO[name] = (0.08, 0.35)

def build_limbs():
    limb('thigh', [(0, 0.2), (0.03, 0.4), (0.1, 0.49), (0.3, 0.47), (0.55, 0.42), (0.78, 0.35), (0.93, 0.32), (0.98, 0.25), (1, 0.12)], (0.05, 0.6, 0.03))
    limb('shin', [(0, 0.18), (0.03, 0.38), (0.1, 0.46), (0.25, 0.49), (0.45, 0.43), (0.7, 0.33), (0.9, 0.3), (0.97, 0.24), (1, 0.12)], (0.05, 0.6, -0.05))
    limb('uarm', [(0, 0.25), (0.04, 0.44), (0.14, 0.5), (0.4, 0.45), (0.7, 0.42), (0.9, 0.4), (0.97, 0.3), (1, 0.14)], (0.1, 0.6, 0.03))
    limb('farm', [(0, 0.22), (0.04, 0.42), (0.18, 0.5), (0.45, 0.43), (0.75, 0.36), (0.86, 0.4), (0.92, 0.38), (0.98, 0.3), (1, 0.12)], (0.05, 0.5, 0.03))

def build_boot():
    # shin joint space; ground at y = -0.5
    st = [(0.08, 0.025, 0.02, -0.47), (0.068, 0.046, 0.045, -0.463), (0.03, 0.053, 0.05, -0.458), (-0.04, 0.054, 0.046, -0.463),
          (-0.11, 0.051, 0.035, -0.472), (-0.165, 0.044, 0.026, -0.479), (-0.195, 0.03, 0.017, -0.484), (-0.205, 0.012, 0.008, -0.487)]
    foot = loft([ring((0, yc, z), a, b, 3.0, 16, 'z') for z, a, b, yc in st])
    shaft = loft([ring((0, y, 0.008), 0.052, 0.058, 2.6, 16, 'y') for y in (-0.475, -0.42, -0.36, -0.315)], True, True)
    sole = box((0, -0.497, -0.062), (0.112, 0.022, 0.3), 0.008, 2)
    heel = box((0, -0.49, 0.045), (0.1, 0.03, 0.08), 0.006, 2)
    laces = box((0, -0.43, -0.045), (0.05, 0.02, 0.1), 0.006, 2, rot=rot_x(-0.5))
    part('boot', foot, shaft, sole, heel, laces)
    AO['boot'] = (0.04, 0.6)

def finger_arc(axis_c, r, a0, a1, y, thick, segs=6, plane='xz'):
    pts = []
    for i in range(segs + 1):
        a = a0 + (a1 - a0) * i / segs
        if plane == 'xz':  # wrapping round a vertical (Y) grip
            pts.append((axis_c[0] + math.cos(a) * r, y, axis_c[2] + math.sin(a) * r))
        else:              # wrapping round a Z-axis handguard
            pts.append((axis_c[0] + math.cos(a) * r, axis_c[1] + math.sin(a) * r, y))
    rad = [thick * (1 - 0.25 * i / segs) for i in range(segs + 1)]
    return tube(pts, rad, 7, True, None)

def build_hands():
    # right hand round a pistol grip: grip axis = local Y through the origin, palm on +x/+z side
    obs = [box((0.016, -0.005, 0.026), (0.034, 0.085, 0.05), 0.014, 3, sharp=None)]         # palm
    obs.append(box((0.03, 0.0, 0.03), (0.022, 0.09, 0.06), 0.01, 2, sharp=None))            # back of hand
    for i in range(4):
        y = 0.022 - i * 0.019
        obs.append(finger_arc((0, 0, 0), 0.029, 0.25, math.pi + 0.35, y, 0.0105 - i * 0.0008))
    obs.append(tube([(-0.012, 0.042, 0.028), (-0.025, 0.05, 0.005), (-0.026, 0.05, -0.022)], [0.011, 0.01, 0.009], 7, True, None))  # thumb
    obs.append(cyl((0.022, 0.03, 0.045), (0.035, 0.06, 0.08), 0.03, 0.033, 12, None))       # wrist / cuff
    part('hand_grip', *obs)
    AO['hand_grip'] = (0.03, 0.6)
    # left hand under a handguard: handguard axis = local Z, palm under/left
    obs = [box((-0.012, -0.034, 0.0), (0.045, 0.03, 0.09), 0.013, 3, sharp=None)]
    for i in range(4):
        z = -0.03 + i * 0.019
        obs.append(finger_arc((0, 0, 0), 0.04, -math.pi * 0.62, 0.42, z, 0.0105 - i * 0.0007, plane='xy'))
    obs.append(tube([(-0.03, -0.02, 0.035), (-0.04, 0.005, 0.0), (-0.036, 0.02, -0.035)], [0.012, 0.011, 0.009], 7, True, None))
    obs.append(cyl((-0.02, -0.045, 0.04), (-0.04, -0.075, 0.09), 0.032, 0.035, 12, None))
    part('hand_fore', *obs)
    AO['hand_fore'] = (0.03, 0.6)

# ---------------------------------------------------------------- weapons (gun space: bore along -Z at y = 0.012)
def build_rifle():
    m = []
    m.append(box((0, 0.026, -0.03), (0.05, 0.048, 0.25), 0.004))                          # upper receiver
    m.append(box((0, -0.016, 0.005), (0.046, 0.054, 0.2), 0.004))                         # lower receiver
    m.append(box((0, -0.058, -0.065), (0.032, 0.046, 0.075), 0.003))                      # magwell
    m.append(tube([(0, -0.045, 0.06), (0, -0.058, 0.04), (0, -0.058, -0.01), (0, -0.045, -0.02)], 0.004, 6))  # trigger guard
    m.append(cyl((0, 0.004, 0.07), (0, 0.004, 0.2), 0.0145, None, 14))                    # buffer tube
    m.append(box((0, 0.053, -0.03), (0.022, 0.007, 0.25), 0.001))                         # top rail
    for i in range(22):
        m.append(box((0, 0.0585, 0.085 - i * 0.0105), (0.022, 0.004, 0.005)))             # rail teeth
    m.append(cyl((0, 0.012, -0.42), (0, 0.012, -0.585), 0.0095, None, 14))                # barrel
    m.append(box((0, 0.03, -0.45), (0.028, 0.026, 0.024), 0.003))                         # gas block
    m.append(cyl((0, 0.012, -0.578), (0, 0.012, -0.635), 0.0145, 0.0135, 14, bevel=0.002))  # flash hider
    m.append(box((0, 0.04, 0.095), (0.05, 0.012, 0.02), 0.003))                           # charging handle
    m.append(cyl((0.024, 0.032, 0.03), (0.034, 0.032, 0.03), 0.008, None, 10))            # forward assist
    m.append(box((0.026, 0.026, -0.03), (0.003, 0.022, 0.06), 0.001))                     # dust cover
    # holographic sight: open window so the reticle shows through
    m.append(box((0, 0.064, -0.03), (0.034, 0.016, 0.075), 0.004))                        # base / battery
    m.append(box((0, 0.105, -0.03), (0.046, 0.007, 0.07), 0.003))                         # hood
    for sx in (-1, 1):
        m.append(box((sx * 0.0205, 0.084, -0.03), (0.006, 0.042, 0.07), 0.002))
    m.append(box((0.026, 0.07, -0.02), (0.008, 0.012, 0.02), 0.002))                      # buttons
    m.append(cyl((0.033, 0.026, -0.36), (0.033, 0.026, -0.41), 0.0105, None, 14, bevel=0.002))  # weapon light
    part('rifle', *m)
    AO['rifle'] = (0.03, 0.65)
    p = []
    stock = poly_loft([(0.17, [(-0.018, -0.005), (0.018, -0.005), (0.02, 0.03), (-0.02, 0.03)]),
                       (0.2, [(-0.021, -0.06), (0.021, -0.06), (0.022, 0.03), (-0.022, 0.03)]),
                       (0.32, [(-0.022, -0.075), (0.022, -0.075), (0.022, 0.03), (-0.022, 0.03)]),
                       (0.335, [(-0.022, -0.078), (0.022, -0.078), (0.022, 0.031), (-0.022, 0.031)])], 40)
    p.append(stock)
    p.append(box((0, -0.024, 0.338), (0.046, 0.114, 0.012), 0.004))                       # butt pad
    p.append(box((0, 0.042, 0.25), (0.03, 0.022, 0.12), 0.008))                           # cheek riser
    grip = box((0, -0.035, 0.0), (0.03, 0.085, 0.042), 0.01, 3, rot=rot_x(-0.32),
               fn=lambda x, y, z: (x, y, z + 0.08 * (y + 0.5) * 0))
    grip.data.transform(Matrix.Translation((0, -0.06, 0.07)))
    p.append(grip)
    hg = poly_loft([(z, [(-0.029, -0.015), (-0.02, -0.03), (0.02, -0.03), (0.029, -0.015), (0.029, 0.04), (0.022, 0.05), (-0.022, 0.05), (-0.029, 0.04)])
                    for z in (-0.14, -0.43)], 30)
    p.append(hg)
    for i in range(4):  # M-LOK style slots read as darker bars via AO
        for sx in (-1, 1):
            p.append(box((sx * 0.0295, 0.012, -0.2 - i * 0.06), (0.003, 0.012, 0.035), 0.001))
    p.append(box((0, -0.032, -0.33), (0.026, 0.022, 0.03), 0.006))                        # hand stop
    part('rifle_poly', *p)
    AO['rifle_poly'] = (0.03, 0.6)
    # curved polymer magazine in its own joint space (top at y=0)
    path = [(0, 0.01, 0.0), (0, -0.05, -0.006), (0, -0.11, -0.018), (0, -0.165, -0.036)]
    mag = loft([ring(c, 0.013, 0.032, 4.0, 12, 'y') for c in path], True, True, sharp=40)
    base = box((0, -0.175, -0.04), (0.03, 0.016, 0.07), 0.004, rot=rot_x(0.3))
    ribs = [box((sx * 0.0135, -0.08, -0.012), (0.002, 0.08, 0.004)) for sx in (-1, 1)]
    part('mag', mag, base, *ribs)
    AO['mag'] = (0.02, 0.5)

def build_launcher():
    t = []
    t.append(cyl((0, 0, 0.5), (0, 0, -0.5), 0.058, None, 20))
    t.append(cyl((0, 0, -0.47), (0, 0, -0.54), 0.064, 0.068, 20, bevel=0.003))            # muzzle bell
    t.append(cyl((0, 0, 0.45), (0, 0, 0.56), 0.062, 0.078, 20))                           # venturi flare
    t.append(cyl((0, 0, -0.15), (0, 0, -0.1), 0.063, None, 20))                           # band
    t.append(box((0, -0.095, -0.05), (0.03, 0.09, 0.045), 0.008, rot=rot_x(-0.2)))         # trigger grip
    t.append(box((0, -0.085, -0.25), (0.026, 0.07, 0.035), 0.008))                         # fore grip
    t.append(box((-0.075, 0.045, -0.12), (0.04, 0.065, 0.12), 0.008))                     # sight unit
    t.append(box((0, -0.065, 0.2), (0.07, 0.03, 0.18), 0.012))                             # shoulder pad
    part('launcher', *t)
    AO['launcher'] = (0.05, 0.6)

# ================================================================= VEHICLES (vehicle root space)
def plate(pts, axis, a, b, bevel=0.0, sharp=35, name='plate'):
    """flat outline extruded into a panel. axis 'x': pts are (z, y) and the panel spans x = a..b; 'z': (x, y); 'y': (x, z)"""
    P = (lambda u, v, w: (w, v, u)) if axis == 'x' else (lambda u, v, w: (u, v, w)) if axis == 'z' else (lambda u, v, w: (u, w, v))
    bm = bmesh.new()
    lo = [bm.verts.new(P(u, v, a)) for u, v in pts]; hi = [bm.verts.new(P(u, v, b)) for u, v in pts]
    n = len(pts)
    bm.faces.new(lo); bm.faces.new(list(reversed(hi)))
    for i in range(n): bm.faces.new((lo[i], hi[i], hi[(i + 1) % n], lo[(i + 1) % n]))
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    ob = obj_from_bm(bm, name)
    if bevel > 0:
        modifier(ob, 'BEVEL', width=bevel, segments=2, limit_method='ANGLE', angle_limit=math.radians(30)); apply(ob)
    return smooth(ob, sharp)

def arc(cu, cv, r, a0, a1, n):
    return [(cu + r * math.cos(math.radians(a0 + (a1 - a0) * i / n)), cv + r * math.sin(math.radians(a0 + (a1 - a0) * i / n))) for i in range(n + 1)]

def torus(c, R, r, N=28, n=8):
    """ring in the XY plane (axis Z)"""
    rings = []
    for i in range(N + 1):
        a = math.tau * i / N
        rings.append([(c[0] + (R + r * math.cos(math.tau * k / n)) * math.cos(a), c[1] + (R + r * math.cos(math.tau * k / n)) * math.sin(a), c[2] + r * math.sin(math.tau * k / n)) for k in range(n)])
    return loft(rings, False, False, sharp=None)

def bent(path, r, N=8, round_=0.06):
    """tube through corner points with the corners rounded off"""
    path = [Vector(p) for p in path]; out = [path[0]]
    for a, b, c in zip(path, path[1:], path[2:]):
        d0, d1 = (a - b), (c - b)
        k0, k1 = min(round_, d0.length * 0.45), min(round_, d1.length * 0.45)
        p0, p1 = b + d0.normalized() * k0, b + d1.normalized() * k1
        out += [p0, (p0 + p1) * 0.25 + b * 0.5, p1]
    out.append(path[-1])
    return tube(out, r, N=N, sharp=None)

def at(ob, M):
    ob.data.transform(M); return ob

def build_tank():
    """MBT-4: one mesh per surface and per moving part. Hull space: -Z forward, ground at y = 0, tracks centred on
    x = +-1.45 (road wheels y 0.38, idler z -3.0, sprocket z +3.0); turret space: ring at y = 0 (hull 0, 1.48, -0.1);
    gun space: trunnion at the origin (turret 0, 0.4, -1.6), bore along -Z."""
    H, HG, HS, HL, HT = [], [], [], [], []       # hull paint, hull dark steel, hull stowage (canvas / timber), lamps, tail lights
    # ---- hull: lofted stations along Z ----
    def hull_poly(yb, yt, ys, inset=0.0):
        ys = min(max(ys, yb + 0.01), yt - 0.02)
        w0, w1 = 1.15 - inset, 1.84 - inset
        return [(-w0, yb), (w0, yb), (w0, ys), (w1, ys), (w1, yt - 0.06), (w1 - 0.16, yt), (-w1 + 0.16, yt), (-w1, yt - 0.06), (-w1, ys), (-w0, ys)]
    st = [(-3.42, hull_poly(0.92, 0.98, 1.12, 0.12)), (-3.3, hull_poly(0.78, 1.06, 1.12, 0.02)), (-2.92, hull_poly(0.44, 1.24, 1.12)),
          (-2.3, hull_poly(0.42, 1.46, 1.12)), (2.85, hull_poly(0.42, 1.46, 1.12)), (3.12, hull_poly(0.62, 1.42, 1.12)), (3.2, hull_poly(0.7, 1.36, 1.12, 0.04))]
    hull = poly_loft(st, 35, 'hull')
    modifier(hull, 'BEVEL', width=0.025, segments=2, limit_method='ANGLE', angle_limit=math.radians(25)); apply(hull); smooth(hull, 35)
    H.append(hull)
    gl = rot_x(-math.atan2(0.22, 0.62))                    # the glacis plane
    def glacis(x, z, lift=0.0): return (x, 1.46 - (-2.3 - z) * 0.355 + lift, z)
    for r in range(2):                                      # reactive armour tiles in two rows, bolted
        for i in range(7):
            x = -1.38 + i * 0.46
            H.append(box(glacis(x, -2.46 - r * 0.29, 0.04), (0.42, 0.06, 0.25), 0.012, rot=gl))
            for dx in (-0.15, 0.15): HG.append(box(glacis(x + dx, -2.46 - r * 0.29, 0.078), (0.03, 0.012, 0.03), 0.0, rot=gl))
    for i in range(6):                                      # spare track links across the lower glacis
        HG.append(box((-0.75 + i * 0.3, 1.1, -3.08), (0.27, 0.05, 0.4), 0.01, rot=rot_x(-0.44)))
        HG.append(box((-0.75 + i * 0.3, 1.14, -3.06), (0.06, 0.05, 0.1), 0.0, rot=rot_x(-0.44)))
    HG.append(box((0, 1.13, -3.1), (1.95, 0.03, 0.05), 0.006, rot=rot_x(-0.44)))
    for sx in (-1, 1):
        H.append(box((sx * 0.62, 1.5, -1.4), (1.35, 0.09, 0.035), 0.008, rot=rot_y(sx * 0.3)))               # splash guard
        H.append(box((sx * 1.5, 1.09, -3.12), (0.66, 0.035, 0.56), 0.01, rot=rot_x(-0.5)))                    # front mudguards
        HG.append(box((sx * 1.5, 0.93, -3.36), (0.62, 0.2, 0.02), 0.004, rot=rot_x(-0.25)))                   # rubber flap
        H.append(box((sx * 1.86, 1.3, 0.2), (0.05, 0.3, 6.2), 0.012))                                         # fender edge
        # headlight cluster with a guard
        H.append(box((sx * 1.25, 1.28, -3.2), (0.34, 0.2, 0.14), 0.02))
        HL.append(cyl((sx * 1.32, 1.28, -3.27), (sx * 1.32, 1.28, -3.285), 0.07, None, 14, 40))
        HL.append(cyl((sx * 1.16, 1.28, -3.27), (sx * 1.16, 1.28, -3.285), 0.045, None, 12, 40))
        HG.append(bent([(sx * 1.05, 1.16, -3.18), (sx * 1.05, 1.43, -3.34), (sx * 1.45, 1.43, -3.34), (sx * 1.45, 1.16, -3.18)], 0.018, 6, 0.05))
        HG.append(tube([(sx * 1.25, 1.17, -3.19), (sx * 1.25, 1.43, -3.34)], 0.012, 5))
        for z in (-3.4, 3.22):                                                                               # tow shackles
            x = sx * (0.75 if z < 0 else 0.9); d = -1 if z < 0 else 1
            HG.append(box((x, 0.8, z), (0.14, 0.2, 0.06), 0.015))
            HG.append(at(torus((0, 0, 0), 0.07, 0.022, 12, 6), Matrix.Translation((x, 0.76, z + d * 0.08)) @ Matrix.Rotation(math.pi / 2, 4, 'Y')))
        # side skirts: three armoured modules at the front, lighter plates behind that leave the running gear showing
        for k in range(7):
            z = -2.75 + k * 0.85
            if k < 3:
                H.append(box((sx * 1.89, 0.86, z), (0.13, 0.66, 0.82), 0.02, fn=lambda x, y, zz, k=k: (x, y, zz + (0.14 * (y + 0.5) if k == 0 else 0))))
                for dz in (-0.2, 0.2): H.append(box((sx * 1.96, 0.86, z + dz), (0.02, 0.56, 0.08), 0.006))
            else:
                z0, z1 = z - 0.41, z + 0.41
                H.append(plate([(z0, 1.19), (z0, 0.72), (z0 + 0.14, 0.64), (z1 - 0.14, 0.64), (z1, 0.72), (z1, 1.19)], 'x', sx * 1.83, sx * 1.875, 0.008))
                H.append(box((sx * 1.88, 0.95, z), (0.012, 0.03, 0.7), 0.004))
            for dz in (-0.28, 0.0, 0.28): HG.append(cyl((sx * 1.86, 1.14, z + dz), (sx * (1.9 + (0.07 if k < 3 else 0)), 1.14, z + dz), 0.018, None, 6))
        # fender stowage: two bins a side with lids, latches and grab handles
        for zc, ln in ((2.45, 0.8), (-0.95, 1.15)):
            H.append(box((sx * 1.56, 1.58, zc), (0.44, 0.22, ln), 0.02))
            H.append(box((sx * 1.56, 1.7, zc), (0.46, 0.03, ln + 0.02), 0.012))
            for dz in (-ln * 0.3, ln * 0.3): HG.append(box((sx * 1.79, 1.63, zc + dz), (0.02, 0.07, 0.04), 0.005))
            HG.append(bent([(sx * 1.56, 1.715, zc - 0.1), (sx * 1.56, 1.75, zc - 0.1), (sx * 1.56, 1.75, zc + 0.1), (sx * 1.56, 1.715, zc + 0.1)], 0.008, 5, 0.02))
        # running gear behind the tracks: swing arms, return rollers, final drive and idler mount
        for k in range(7):
            z = -2.45 + k * 0.82
            HG.append(box((sx * 1.17, 0.47, z + 0.17), (0.07, 0.1, 0.44), 0.02, rot=rot_x(0.5)))
            HG.append(cyl((sx * 1.12, 0.56, z + 0.36), (sx * 1.22, 0.56, z + 0.36), 0.09, None, 10))
        for z in (-1.6, 0.0, 1.6): HG.append(cyl((sx * 1.16, 0.93, z), (sx * 1.7, 0.93, z), 0.085, None, 10))
        HG.append(cyl((sx * 1.1, 0.7, 3.0), (sx * 1.24, 0.7, 3.0), 0.3, 0.26, 16, 40, 0.01))
        HG.append(cyl((sx * 1.1, 0.66, -3.0), (sx * 1.24, 0.66, -3.0), 0.16, None, 12))
        # rear: exhaust louvres, tail lamps, mud flaps
        H.append(box((sx * 0.72, 1.15, 3.2), (0.68, 0.34, 0.06), 0.012))
        for i in range(5): HG.append(box((sx * 0.72, 1.04 + i * 0.055, 3.235), (0.6, 0.02, 0.04), 0.004, rot=rot_x(0.5)))
        HT.append(box((sx * 1.62, 1.3, 3.19), (0.16, 0.08, 0.03), 0.01))
        HG.append(box((sx * 1.62, 1.3, 3.18), (0.2, 0.12, 0.02), 0.008))
        HG.append(box((sx * 1.5, 0.74, 3.2), (0.62, 0.46, 0.025), 0.005))
        for z in (-1.7, 2.6): H.append(at(torus((0, 0, 0), 0.05, 0.015, 10, 5), Matrix.Translation((sx * 1.05, 1.5, z)) @ Matrix.Rotation(math.pi / 2, 4, 'Y')))   # lifting eyes
    # engine deck: intake louvres either side of a spine, two cooling fans aft
    H.append(box((0, 1.5, 1.85), (1.9, 0.08, 2.0), 0.02))
    H.append(box((0, 1.55, 1.5), (0.26, 0.03, 1.25), 0.008))
    for sx in (-1, 1):
        for i in range(7): HG.append(box((sx * 0.56, 1.555, 0.98 + i * 0.16), (0.78, 0.025, 0.07), 0.006, rot=rot_x(0.5)))
        for dz in (-0.6, 0.6): H.append(box((sx * 0.56, 1.555, 1.5 + dz), (0.84, 0.03, 0.04), 0.006))
        for dx in (-0.4, 0.4): H.append(box((sx * 0.56 + dx, 1.555, 1.5), (0.04, 0.03, 1.2), 0.006))
        H.append(cyl((sx * 0.52, 1.54, 2.5), (sx * 0.52, 1.6, 2.5), 0.34, 0.32, 20, 40, 0.01))
        HG.append(cyl((sx * 0.52, 1.585, 2.5), (sx * 0.52, 1.605, 2.5), 0.28, None, 18, 40))
        HG.append(cyl((sx * 0.52, 1.6, 2.5), (sx * 0.52, 1.63, 2.5), 0.07, None, 8))
        for i in range(8):
            a = i / 8 * math.tau
            HG.append(box((sx * 0.52 + math.cos(a) * 0.17, 1.615, 2.5 + math.sin(a) * 0.17), (0.24, 0.012, 0.025), 0.0, rot=rot_y(-a)))
        HG.append(cyl((sx * 0.2, 1.55, 0.92), (sx * 0.2, 1.59, 0.92), 0.06, None, 10, 40, 0.008))             # filler caps
    H.append(box((0, 1.5, 0.35), (1.2, 0.05, 0.6), 0.015))                                                    # turret ring guard
    H.append(cyl((0, 1.46, -0.1), (0, 1.5, -0.1), 1.2, 1.16, 36, 40, 0.01))
    # driver's hatch with periscopes
    H.append(cyl((-0.5, 1.46, -1.9), (-0.5, 1.56, -1.9), 0.38, 0.36, 24, 40, 0.01))
    HG.append(bent([(-0.62, 1.565, -1.78), (-0.62, 1.6, -1.78), (-0.38, 1.6, -1.78), (-0.38, 1.565, -1.78)], 0.01, 5, 0.02))
    HG.append(box((-0.5, 1.53, -1.5), (0.3, 0.08, 0.08), 0.01))
    for i in range(3):
        H.append(box((-0.5 + (i - 1) * 0.2, 1.53, -2.3 - abs(i - 1) * 0.03), (0.16, 0.1, 0.1), 0.01))
        HG.append(box((-0.5 + (i - 1) * 0.2, 1.545, -2.355 - abs(i - 1) * 0.03), (0.12, 0.05, 0.012), 0.0))
    # pioneer tools and the tow cable on the fenders, an unditching beam across the stern
    HG.append(bent([(1.05, 1.5, -1.9), (1.3, 1.52, -1.75), (1.36, 1.52, 0.2), (1.2, 1.52, 1.7), (1.25, 1.5, 2.0)], 0.022, 6, 0.1))
    for p_ in ((1.05, 1.5, -1.98), (1.25, 1.5, 2.08)): HG.append(at(torus((0, 0, 0), 0.06, 0.02, 10, 5), Matrix.Translation(p_) @ Matrix.Rotation(math.pi / 2, 4, 'X')))
    HS.append(cyl((-1.56, 1.52, 0.0), (-1.56, 1.52, 1.5), 0.02, None, 6)); HG.append(box((-1.56, 1.52, 1.62), (0.2, 0.02, 0.26), 0.006))      # shovel
    HS.append(cyl((-1.42, 1.52, 0.1), (-1.42, 1.52, 1.3), 0.02, None, 6)); HG.append(box((-1.42, 1.53, 0.1), (0.5, 0.04, 0.05), 0.01))         # pick
    HG.append(cyl((-1.68, 1.5, -0.2), (-1.68, 1.5, 1.6), 0.014, None, 5))                                                                        # crowbar
    for z in (0.4, 1.1): HG.append(box((-1.55, 1.5, z), (0.4, 0.05, 0.04), 0.006))
    HS.append(cyl((-1.25, 0.98, 3.36), (1.25, 0.98, 3.36), 0.115, None, 12, 40, 0.015))
    for x in (-0.9, 0.0, 0.9): HG.append(box((x, 0.98, 3.36), (0.05, 0.27, 0.27), 0.01)); HG.append(box((x, 0.98, 3.25), (0.05, 0.05, 0.1), 0.0))
    HG.append(box((1.05, 1.36, 3.22), (0.2, 0.16, 0.1), 0.015))                                               # infantry telephone
    HG.append(cyl((0, 0.8, 3.2), (0, 0.78, 3.38), 0.04, None, 8))                                             # tow pintle
    for name, obs, ao in (('tank_hull', H, (0.5, 0.75)), ('tank_hull_gear', HG, (0.3, 0.6)), ('tank_hull_stow', HS, (0.2, 0.5)), ('tank_lamps', HL, None), ('tank_tail', HT, None)):
        part(name, *obs)
        if ao: AO[name] = ao

    # ---- turret ----
    T, TG, TS, TC = [], [], [], []               # paint, dark steel, canvas stowage, olive cans and boxes
    def tpoly(w, yt, yb=0.02):
        return [(-w, yb), (w, yb), (w + 0.1, yb + 0.36 * (yt - yb)), (w - 0.2, yt), (-w + 0.2, yt), (-w - 0.1, yb + 0.36 * (yt - yb))]
    body = poly_loft([(-1.35, tpoly(1.17, 0.74)), (0.2, tpoly(1.26, 0.8)), (1.3, tpoly(1.22, 0.78)), (1.55, tpoly(1.14, 0.76, 0.1)), (2.4, tpoly(1.04, 0.7, 0.14)), (2.5, tpoly(0.96, 0.64, 0.18))], 35, 'turret')
    modifier(body, 'BEVEL', width=0.03, segments=2, limit_method='ANGLE', angle_limit=math.radians(25)); apply(body); smooth(body, 35)
    T.append(body)
    for sx in (-1, 1):
        # arrow-head cheek armour either side of the gun, with a bolted outer skin
        wedge = poly_loft([(-1.3, [(sx * 0.42, 0.04), (sx * 1.3, 0.04), (sx * 1.24, 0.72), (sx * 0.42, 0.74)]),
                           (-2.3, [(sx * 0.6, 0.12), (sx * 0.7, 0.12), (sx * 0.7, 0.56), (sx * 0.6, 0.58)])], 30, 'wedge')
        modifier(wedge, 'BEVEL', width=0.02, segments=1, limit_method='ANGLE', angle_limit=math.radians(25)); apply(wedge); smooth(wedge, 30)
        T.append(wedge)
        ang = math.atan2(0.6, 1.0)
        for i in range(3):
            c = Vector((sx * (1.2 - i * 0.2), 0.4, -1.42 - i * 0.33))
            T.append(box(tuple(c + Vector((sx * 0.03, 0, -0.03))), (0.04, 0.5 - i * 0.07, 0.34), 0.008, rot=rot_y(-sx * ang)))
            for dy in (-0.16, 0.16): TG.append(box(tuple(c + Vector((sx * 0.055, dy * (1 - i * 0.15), -0.055))), (0.014, 0.03, 0.03), 0.0, rot=rot_y(-sx * ang)))
        # side armour modules, spare links and a rail down each flank
        for i in range(3):
            T.append(box((sx * 1.36, 0.36, -0.75 + i * 0.62), (0.07, 0.42, 0.56), 0.015))
        for i in range(4): TG.append(box((sx * 1.33, 0.36, 1.25 + i * 0.27), (0.05, 0.36, 0.24), 0.01))
        TG.append(bent([(sx * 1.14, 0.8, -0.9), (sx * 1.2, 0.88, -0.8), (sx * 1.2, 0.88, 1.2), (sx * 1.14, 0.8, 1.3)], 0.018, 6, 0.04))
        for z in (-0.2, 0.5): TG.append(cyl((sx * 1.16, 0.78, z), (sx * 1.2, 0.88, z), 0.012, None, 5))
        # smoke dischargers: a bank of six a side
        T.append(box((sx * 1.3, 0.72, -0.98), (0.24, 0.06, 0.36), 0.01, rot=rot_y(-sx * 0.35)))
        for i in range(6):
            bx, bz = sx * (1.24 + (i % 3) * 0.085), -1.0 + (i // 3) * 0.13
            TG.append(cyl((bx, 0.74, bz), (bx + sx * 0.1, 0.92 + (i // 3) * 0.03, bz - 0.2), 0.04, None, 8))
        T.append(at(torus((0, 0, 0), 0.05, 0.015, 10, 5), Matrix.Translation((sx * 0.85, 0.8, -1.1)) @ Matrix.Rotation(math.pi / 2, 4, 'Y')))      # lifting eyes
        T.append(box((sx * 1.02, 0.83, 1.35), (0.1, 0.08, 0.1), 0.015))                                       # laser warning receivers
        TG.append(cyl((sx * 0.95, 0.76, 1.45 + (0.25 if sx < 0 else 0)), (sx * 0.95, 0.9, 1.45 + (0.25 if sx < 0 else 0)), 0.045, 0.03, 8))        # aerial bases
    T.append(at(torus((0, 0, 0), 0.05, 0.015, 10, 5), Matrix.Translation((0, 0.76, 2.3)) @ Matrix.Rotation(math.pi / 2, 4, 'Y')))
    # commander's cupola (right) with vision blocks, closed hatch and the gunner's sight ahead of it
    cx, cz = 0.62, 0.7
    T.append(cyl((cx, 0.76, cz), (cx, 0.95, cz), 0.37, 0.34, 24, 40, 0.012))
    for i in range(8):
        a = i / 8 * math.tau
        T.append(box((cx + math.cos(a) * 0.34, 0.88, cz + math.sin(a) * 0.34), (0.08, 0.07, 0.15), 0.008, rot=rot_y(-a)))
        TG.append(box((cx + math.cos(a) * 0.385, 0.885, cz + math.sin(a) * 0.385), (0.012, 0.035, 0.11), 0.0, rot=rot_y(-a)))
    T.append(cyl((cx, 0.95, cz), (cx, 1.0, cz), 0.3, 0.27, 24, 40, 0.01))
    TG.append(bent([(cx - 0.1, 1.0, cz), (cx - 0.1, 1.04, cz), (cx + 0.1, 1.04, cz), (cx + 0.1, 1.0, cz)], 0.01, 5, 0.02))
    T.append(box((0.62, 0.86, -0.45), (0.38, 0.22, 0.5), 0.03))                                               # gunner's primary sight
    TG.append(box((0.62, 0.87, -0.705), (0.3, 0.14, 0.012), 0.0))
    for dx in (-0.2, 0.2): T.append(box((0.62 + dx, 0.87, -0.72), (0.03, 0.18, 0.05), 0.006))
    T.append(cyl((0.05, 0.78, 1.1), (0.05, 1.08, 1.1), 0.11, None, 14, 40, 0.01))                             # commander's panoramic sight
    T.append(box((0.05, 1.19, 1.1), (0.3, 0.24, 0.3), 0.035)); TG.append(box((0.05, 1.2, 0.945), (0.2, 0.14, 0.012), 0.0))
    TG.append(cyl((-0.25, 0.76, 1.75), (-0.25, 1.3, 1.75), 0.014, None, 5)); TG.append(cyl((-0.25, 1.3, 1.75), (-0.25, 1.38, 1.75), 0.04, None, 8))   # wind sensor
    # loader's hatch (left), open: skate ring for the machine gun, the lid stood up behind, padding inside it
    hx, hz = -0.62, 0.4
    T.append(cyl((hx, 0.76, hz), (hx, 0.84, hz), 0.4, 0.37, 24, 40, 0.012))
    TG.append(cyl((hx, 0.835, hz), (hx, 0.845, hz), 0.31, None, 20, 40))                                      # the opening
    TG.append(at(torus((0, 0, 0), 0.43, 0.022, 28, 6), Matrix.Translation((hx, 0.88, hz)) @ Matrix.Rotation(math.pi / 2, 4, 'X')))
    for i in range(6):
        a = i / 6 * math.tau + 0.3
        TG.append(cyl((hx + math.cos(a) * 0.43, 0.8, hz + math.sin(a) * 0.43), (hx + math.cos(a) * 0.43, 0.88, hz + math.sin(a) * 0.43), 0.014, None, 5))
    T.append(cyl((hx, 1.12, hz + 0.39), (hx, 1.15, hz + 0.44), 0.31, None, 20, 40, 0.01))
    TS.append(cyl((hx, 1.115, hz + 0.375), (hx, 1.12, hz + 0.39), 0.24, None, 16, 40))
    TG.append(box((hx, 0.83, hz + 0.4), (0.3, 0.07, 0.06), 0.012))
    TG.append(bent([(hx, 0.88, hz - 0.43), (hx, 0.95, hz - 0.6), (hx, 0.92, hz - 0.7)], 0.03, 6, 0.04))       # gun cradle arm: the gun pivots at (hx, 1.0, hz - 0.7)
    TG.append(cyl((hx, 0.86, hz - 0.7), (hx, 0.96, hz - 0.7), 0.035, None, 8))
    # bustle rack: frame, mesh floor and sides, and what the crew has lashed into it
    T.append(bent([(-1.0, 0.72, 1.7), (-1.06, 1.02, 1.75), (-1.06, 1.02, 2.78), (1.06, 1.02, 2.78), (1.06, 1.02, 1.75), (1.0, 0.72, 1.7)], 0.02, 6, 0.06))
    T.append(bent([(-1.06, 0.74, 1.8), (-1.06, 0.74, 2.78), (1.06, 0.74, 2.78), (1.06, 0.74, 1.8)], 0.016, 6, 0.06))
    T.append(box((0, 0.7, 2.28), (2.08, 0.03, 0.98), 0.01))
    for i in range(9): T.append(cyl((-1.0 + i * 0.25, 0.72, 2.78), (-1.0 + i * 0.25, 1.02, 2.78), 0.01, None, 4))
    for sx in (-1, 1):
        for i in range(4): T.append(cyl((sx * 1.06, 0.72, 1.95 + i * 0.25), (sx * 1.06, 1.02, 1.95 + i * 0.25), 0.01, None, 4))
    TS.append(cyl((-0.95, 0.86, 2.56), (0.2, 0.86, 2.56), 0.14, None, 12, None))                              # rolled tarpaulin
    for x in (-0.6, -0.1): TG.append(at(torus((0, 0, 0), 0.143, 0.01, 12, 4), Matrix.Translation((x, 0.86, 2.56)) @ Matrix.Rotation(math.pi / 2, 4, 'Y')))
    TS.append(box((-0.62, 0.86, 2.08), (0.6, 0.3, 0.42), 0.09, 3)); TS.append(box((0.0, 0.83, 2.1), (0.5, 0.24, 0.4), 0.08, 3))   # kit bags
    TS.append(box((-0.3, 1.02, 2.1), (0.7, 0.14, 0.36), 0.06, 3, rot=rot_y(0.15)))
    for i in range(3):
        TC.append(box((0.5 + i * 0.2, 0.95, 2.5), (0.16, 0.46, 0.34), 0.025)); TC.append(cyl((0.5 + i * 0.2, 1.18, 2.42), (0.5 + i * 0.2, 1.21, 2.42), 0.03, None, 8))   # jerry cans
    TC.append(box((0.75, 0.84, 2.05), (0.5, 0.22, 0.3), 0.012)); TC.append(box((0.72, 1.04, 2.05), (0.44, 0.18, 0.28), 0.012, rot=rot_y(0.1)))   # ammunition boxes
    for name, obs, ao in (('tank_turret', T, (0.45, 0.75)), ('tank_turret_gear', TG, (0.25, 0.6)), ('tank_stow', TS, (0.2, 0.55)), ('tank_cans', TC, (0.2, 0.55))):
        part(name, *obs); AO[name] = ao

    # ---- mantlet & barrel (gun joint space) ----
    mant = box((0, 0, 0.05), (0.95, 0.6, 0.5), 0.04, 3, fn=lambda x, y, z: (x * (1 - 0.15 * (0.5 - z)), y * (1 - 0.12 * (0.5 - z)), z))
    mo = [mant, box((0.32, 0.18, -0.18), (0.18, 0.14, 0.2), 0.02), cyl((0.3, 0.02, -0.15), (0.3, 0.02, -0.5), 0.022, None, 8),          # coaxial gun
          cyl((0, 0, -0.1), (0, 0, -0.42), 0.2, 0.16, 20, 40, 0.012)]
    for i in range(10):
        a = i / 10 * math.tau
        mo.append(cyl((math.cos(a) * 0.19, math.sin(a) * 0.19, -0.2), (math.cos(a) * 0.19, math.sin(a) * 0.19, -0.23), 0.016, None, 6))
    part('tank_mantlet', *mo)
    AO['tank_mantlet'] = (0.2, 0.5)
    b = []
    b.append(cyl((0, 0, -0.1), (0, 0, -4.7), 0.12, 0.085, 24))
    b.append(cyl((0, 0, -1.4), (0, 0, -2.3), 0.155, None, 24, bevel=0.03))                 # fume extractor
    b.append(cyl((0, 0, -2.6), (0, 0, -3.9), 0.115, 0.105, 24, bevel=0.01))                # thermal sleeve
    for z in (-0.6, -1.0, -2.6, -3.25, -3.9):
        b.append(cyl((0, 0, z + 0.03), (0, 0, z - 0.03), 0.132 if z > -1.2 else 0.122, None, 24))
    b.append(cyl((0, 0, -4.62), (0, 0, -4.8), 0.105, 0.1, 24, bevel=0.01))
    b.append(box((0, 0.13, -4.65), (0.05, 0.08, 0.08), 0.01))                               # muzzle reference
    part('tank_barrel', *b)
    AO['tank_barrel'] = (0.15, 0.4)

    # ---- running gear (unit meshes: diameter 1, width 1, axle along Z) ----
    rw = []
    for z0, z1 in ((-0.5, -0.12), (0.12, 0.5)):                                           # twin-disc road wheel
        rw.append(cyl((0, 0, z0), (0, 0, z1), 0.42, None, 16, 40))
    rw.append(cyl((0, 0, -0.12), (0, 0, 0.12), 0.16, None, 12))
    rw.append(cyl((0, 0, 0.5), (0, 0, 0.6), 0.15, 0.1, 10, 40))
    rw.append(cyl((0, 0, 0.46), (0, 0, 0.52), 0.3, 0.24, 14, 40))
    for i in range(8):
        a = i / 8 * math.tau
        rw.append(cyl((math.cos(a) * 0.2, math.sin(a) * 0.2, 0.5), (math.cos(a) * 0.2, math.sin(a) * 0.2, 0.56), 0.028, None, 5))
    part('tank_wheel', *rw); AO['tank_wheel'] = (0.15, 0.6)
    ty = []
    for z0, z1 in ((-0.5, -0.12), (0.12, 0.5)):
        ty.append(loft([ring((0, 0, z), r, r, 2.0, 16, 'z') for z, r in ((z0, 0.44), (z0 + 0.03, 0.5), (z1 - 0.03, 0.5), (z1, 0.44))], True, True, sharp=40))
    part('tank_tyre', *ty)
    sp = []
    for z in (-0.3, 0.3):                                                                 # drive sprocket: two toothed rings on a drum
        sp.append(cyl((0, 0, z - 0.05), (0, 0, z + 0.05), 0.42, None, 24, 40))
        for i in range(12):
            a = i / 12 * math.tau
            sp.append(box((math.cos(a) * 0.45, math.sin(a) * 0.45, z), (0.14, 0.1, 0.09), 0.0, rot=rot_z(a), fn=lambda x, y, zz: (x, y * (1 - 0.6 * (x + 0.5)), zz)))
    sp.append(cyl((0, 0, -0.3), (0, 0, 0.3), 0.26, None, 16))
    sp.append(cyl((0, 0, 0.3), (0, 0, 0.5), 0.2, 0.12, 14, 40, 0.01))
    for i in range(8):
        a = i / 8 * math.tau
        sp.append(cyl((math.cos(a) * 0.3, math.sin(a) * 0.3, 0.34), (math.cos(a) * 0.3, math.sin(a) * 0.3, 0.39), 0.03, None, 6))
    part('tank_sprocket', *sp); AO['tank_sprocket'] = (0.15, 0.6)
    # one track link (true size): lies along Z, 0.158 pitch; -Y is the ground side, +Y carries the guide horn
    lk = [box((0, 0, 0), (0.6, 0.036, 0.146)), box((0, 0.065, 0), (0.05, 0.1, 0.08), fn=lambda x, y, z: (x * (1 - 0.5 * (y + 0.5)), y, z * (1 - 0.5 * (y + 0.5))))]
    for sx in (-1, 1):
        lk.append(box((sx * 0.15, -0.028, 0), (0.22, 0.024, 0.11)))                       # rubber pads
        lk.append(box((sx * 0.3, 0.0, 0.0), (0.04, 0.055, 0.158)))                        # end connectors
    part('tank_link', *lk); AO['tank_link'] = (0.08, 0.5)

def build_wheels():
    # generic dished hub (unit: diameter 1, width 1, axle along Z)
    h = [cyl((0, 0, -0.5), (0, 0, 0.5), 0.5, None, 24, 40, 0.03)]
    h.append(cyl((0, 0, 0.5), (0, 0, 0.56), 0.18, 0.15, 16, 40))                           # hub cap
    for i in range(8):
        a = i / 8 * math.tau
        h.append(cyl((math.cos(a) * 0.27, math.sin(a) * 0.27, 0.49), (math.cos(a) * 0.27, math.sin(a) * 0.27, 0.56), 0.04, None, 8))  # bolts
    for i in range(5):
        a = i / 5 * math.tau
        h.append(box((math.cos(a) * 0.36, math.sin(a) * 0.36, 0.5), (0.14, 0.1, 0.04), 0.01, rot=rot_z(a)))
    part('hub', *h)
    AO['hub'] = (0.15, 0.6)
    # off-road tyre with tread blocks (unit diameter / width, axle along Z)
    t = [loft([ring((0, 0, z), r, r, 2.0, 32, 'z') for z, r in ((-0.5, 0.33), (-0.47, 0.44), (-0.4, 0.47), (0.4, 0.47), (0.47, 0.44), (0.5, 0.33))], True, True, sharp=None)]
    for i in range(24):
        a = i / 24 * math.tau
        for sz in (-1, 1):
            z = sz * 0.22 + (0.06 if i % 2 else -0.06) * sz
            t.append(box((math.cos(a) * 0.47, math.sin(a) * 0.47, z), (0.06, 0.1, 0.3), 0.01, rot=rot_z(a)))
    part('tyre', *t)
    AO['tyre'] = (0.1, 0.5)

def build_jeep():
    """LRV: an open-topped light reconnaissance 4x4. One mesh per surface so the game can colour them: body (team
    paint), chassis (dark steel: frame, axles, bumpers, roll cage, screen frame), seats (canvas), glass, kit (olive
    stowage), lamps and tail lights; the steering wheel and the pintle-mounted machine gun are separate so they turn.
    Game coordinates: -Z is forward, the ground is y = 0, wheels at x = +-0.98, z = -1.38 / +1.35, diameter 0.86."""
    B, C, S, G, K, LP, TL = [], [], [], [], [], [], []      # body, chassis, seats, glass, kit, lamps, tail lights
    W, T = 0.9, 0.04            # outer half width, panel thickness
    YS, YB, YF = 0.66, 1.42, 0.85   # sill, belt line, floor top
    ZF, ZT = -0.95, 2.1         # firewall, tail
    FA, RA, AR = -1.38, 1.35, 0.57   # front / rear axle z, wheel-arch radius
    # ---------------- tub
    B.append(box((0, YF - 0.035, (ZF + ZT) / 2), (2 * W - 0.02, 0.07, ZT - ZF), 0.01))                       # floor
    for i in range(9):                                                                                        # pressed floor ribs
        B.append(box((0, YF + 0.004, -0.75 + i * 0.16), (1.1, 0.012, 0.05), 0.004))
    B.append(box((0, YF + 0.06, -0.15), (0.26, 0.12, 1.5), 0.03))                                             # transmission tunnel
    for sx in (-1, 1):
        side = [(ZF, YS), (RA - 0.52, YS)] + arc(RA, 0.43, AR, 156, 24, 8) + [(RA + 0.52, YS), (ZT, YS), (ZT, YB), (0.52, YB), (0.4, 1.1), (-0.5, 1.1), (-0.62, YB), (ZF, YB)]
        B.append(plate(side, 'x', sx * (W - T), sx * W, 0.008))
        lip = arc(RA, 0.43, AR + 0.075, 160, 20, 8) + list(reversed(arc(RA, 0.43, AR - 0.005, 160, 20, 8)))   # arch flare
        B.append(plate(lip, 'x', sx * (W - 0.01), sx * (W + 0.11), 0.012))
        B.append(box((sx * 0.7, 1.0, RA), (0.4, 0.3, 1.16), 0.02))                                            # wheel housing in the bed
        B.append(box((sx * (W + 0.006), 1.26, 1.2), (0.012, 0.035, 1.5), 0.004))                              # pressed swage lines
        B.append(box((sx * (W + 0.006), 0.8, -0.05), (0.012, 0.035, 1.5), 0.004))
        B.append(box((sx * (W - T / 2), YB + 0.012, 1.3), (T + 0.03, 0.03, 1.56), 0.01))                      # capping rail
        B.append(box((sx * (W - T / 2), YB + 0.012, -0.785), (T + 0.03, 0.03, 0.33), 0.01))
        B.append(box((sx * (W - T / 2), 1.112, -0.05), (T + 0.03, 0.03, 0.84), 0.01))                         # door sill rail
        S.append(box((sx * (W - T / 2), 1.3, -0.05), (0.012, 0.05, 1.0), 0.004, rot=rot_x(0.34 * 0)))           # canvas door strap
        for k in range(2):
            C.append(box((sx * (W + 0.008), 1.36, 0.62 + k * 0.5), (0.02, 0.05, 0.035), 0.006))               # tie-down cleats
        # front wing: flat top over the wheel, sloped nose, step down to the sill
        wing = [(ZF + 0.02, 1.03), (-1.84, 1.03), (-2.1, 0.8), (-2.07, 0.74), (-1.82, 0.975), (ZF + 0.02, 0.975)]
        B.append(plate(wing, 'x', sx * 0.62, sx * 1.03, 0.012))
        B.append(plate([(ZF + 0.02, 1.03), (ZF + 0.02, YS), (ZF - 0.03, YS), (ZF - 0.03, 1.03)], 'x', sx * 0.62, sx * 1.03, 0.01))   # wing back plate
        B.append(box((sx * 0.83, 1.05, -1.95), (0.1, 0.05, 0.07), 0.015))                                     # marker lamp housing
        LP.append(box((sx * 0.83, 1.05, -1.99), (0.07, 0.03, 0.012), 0.004))
        C.append(box((sx * 0.98, 0.68, -0.05), (0.16, 0.05, 1.5), 0.015))                                     # side step
        for z in (-0.6, 0.5):
            C.append(box((sx * 0.92, 0.72, z), (0.05, 0.1, 0.05), 0.01))
    # ---------------- bonnet, grille, cowl
    def prof(w, yb, yt): return [(-w, yb), (w, yb), (w, yt - 0.07), (w - 0.09, yt), (-(w - 0.09), yt), (-w, yt - 0.07)]
    hood = poly_loft([(-2.17, prof(0.63, 0.72, 1.3)), (ZF, prof(0.74, 0.72, 1.42))], 35, 'hood')
    modifier(hood, 'BEVEL', width=0.02, segments=2, limit_method='ANGLE', angle_limit=math.radians(25)); apply(hood); smooth(hood, 35)
    B.append(hood)
    tilt = rot_x(-math.atan2(0.12, 1.22))
    B.append(box((0, 1.365, -1.56), (0.035, 0.016, 1.16), 0.005, rot=tilt))                                   # centre hinge
    for sx in (-1, 1):
        B.append(box((sx * 0.33, 1.363, -1.56), (0.5, 0.012, 1.0), 0.006, rot=tilt))                          # raised bonnet panels
        for i in range(6):
            B.append(box((sx * 0.705, 1.13, -1.95 + i * 0.13), (0.03, 0.14, 0.045), 0.008, rot=rot_y(sx * 0.3)))   # side louvres
        C.append(box((sx * 0.66, 1.25, -1.2), (0.03, 0.03, 0.09), 0.006))                                     # bonnet catches
        C.append(box((sx * 0.6, 1.26, -2.1), (0.03, 0.03, 0.09), 0.006))
    B.append(box((0, 1.02, -2.19), (1.3, 0.6, 0.05), 0.012))                                                  # grille panel
    B.append(box((0, 1.33, -2.2), (1.3, 0.04, 0.08), 0.012))                                                  # grille top bar
    for i in range(7):
        C.append(box((-0.27 + i * 0.09, 1.0, -2.213), (0.045, 0.4, 0.02), 0.004))                             # slots (read as openings)
    for sx in (-1, 1):
        B.append(cyl((sx * 0.47, 1.08, -2.2), (sx * 0.47, 1.08, -2.26), 0.115, 0.105, 20, 40, 0.008))         # headlight bowls
        LP.append(cyl((sx * 0.47, 1.08, -2.258), (sx * 0.47, 1.08, -2.272), 0.088, 0.08, 20, 40))
        LP.append(cyl((sx * 0.47, 0.88, -2.21), (sx * 0.47, 0.88, -2.228), 0.04, None, 12, 40))               # side lights
    B.append(box((0, 1.21, -0.83), (2 * W, 0.42, 0.25), 0.02))                                                # scuttle
    B.append(box((0, 0.93, ZF + 0.015), (2 * W - 0.04, 0.2, 0.04), 0.008))                                    # toe board
    C.append(box((0, 1.26, -0.7), (1.62, 0.24, 0.02), 0.006))                                                 # instrument panel
    for dx, r in ((-0.6, 0.04), (-0.3, 0.04), (-0.13, 0.055), (0.0, 0.04)):
        G.append(cyl((dx, 1.29, -0.69), (dx, 1.29, -0.683), r, None, 14, 40))                                 # dials
    C.append(box((0.45, 1.25, -0.685), (0.42, 0.14, 0.012), 0.004))                                           # glove box lid
    C.append(bent([(0.22, 1.36, -0.68), (0.22, 1.36, -0.6), (0.7, 1.36, -0.6), (0.7, 1.36, -0.68)], 0.012, 6, 0.03))   # passenger grab rail
    C.append(cyl((-0.45, 1.27, -0.75), (-0.45, 1.535, -0.47), 0.022, None, 10))                               # steering column
    C.append(cyl((-0.45, 1.51, -0.5), (-0.45, 1.55, -0.455), 0.045, 0.04, 12))
    for dx, h in ((-0.58, 0.06), (-0.45, 0.06), (-0.3, 0.09)):
        C.append(box((dx, 0.93, -0.86), (0.07, h, 0.02), 0.006, rot=rot_x(0.5)))                              # pedals
    for dx, top in ((0.04, (0.07, 1.22, -0.22)), (-0.05, (-0.06, 1.12, -0.12))):
        C.append(cyl((dx, 0.95, -0.3), top, 0.011, None, 6)); C.append(uvsphere(top, (0.025, 0.025, 0.025), 8, 6))   # gear and transfer levers
    C.append(cyl((0.1, 0.96, 0.05), (0.1, 1.1, -0.05), 0.012, None, 6))                                       # handbrake
    # ---------------- windscreen: frame, two panes, wipers, mirrors (hinged at the scuttle, leaning back)
    wr = rot_x(0.3)
    def ws(x, y, z=0.0):     # screen-space point -> body space (pivot at the foot of the screen)
        v = wr @ Vector((x, y, z)); return (v.x, v.y + 1.44, v.z - 0.79)
    def wbox(c, s, bevel=0.008): return box(ws(*c), s, bevel, rot=wr)
    C += [wbox((0, 0.02, 0), (1.78, 0.05, 0.05)), wbox((0, 0.62, 0), (1.78, 0.05, 0.045)), wbox((-0.87, 0.32, 0), (0.05, 0.62, 0.045)), wbox((0.87, 0.32, 0), (0.05, 0.62, 0.045)),
          wbox((0, 0.32, 0), (0.035, 0.6, 0.04))]
    G += [wbox((-0.43, 0.32, 0), (0.82, 0.56, 0.012), 0.0), wbox((0.43, 0.32, 0), (0.82, 0.56, 0.012), 0.0)]
    for sx in (-1, 1):
        C.append(cyl(ws(sx * 0.43, 0.63, -0.02), ws(sx * 0.43, 0.63, -0.06), 0.022, None, 8))                 # wiper motor
        C.append(tube([ws(sx * 0.43, 0.6, -0.022), ws(sx * 0.3, 0.3, -0.022)], 0.006, 4))                     # wiper arm
        C.append(wbox((sx * 0.3, 0.3, -0.02), (0.012, 0.3, 0.012), 0.0))
        C.append(cyl(ws(sx * 0.87, 0.02, 0), (sx * 0.9, 1.36, -0.8), 0.022, None, 8))                         # hinge post
        C.append(bent([ws(sx * 0.9, 0.42, 0), ws(sx * 1.06, 0.44, 0.02), ws(sx * 1.06, 0.52, 0.02)], 0.01, 6, 0.03))   # mirror arm
        C.append(box(ws(sx * 1.06, 0.6, 0.02), (0.13, 0.17, 0.025), 0.012, rot=wr))
        G.append(box(ws(sx * 1.06, 0.6, 0.034), (0.11, 0.15, 0.004), 0.0, rot=wr))
    # ---------------- seats: two buckets in front, a bench pad over the right wheel housing
    for sx in (-0.45, 0.45):
        C.append(box((sx, 0.99, 0.17), (0.42, 0.26, 0.42), 0.02))                                             # seat box
        S.append(box((sx, 1.185, 0.15), (0.5, 0.13, 0.5), 0.045, 3))
        S.append(box((sx, 1.53, 0.475), (0.5, 0.62, 0.11), 0.045, 3, rot=rot_x(0.2)))
        for dx in (-0.2, 0.2):
            C.append(cyl((sx + dx, 1.2, 0.42), (sx + dx, 1.55, 0.52), 0.014, None, 6))                        # back frame
    S.append(box((0.5, 1.2, 1.3), (0.46, 0.1, 0.5), 0.04, 3))                                                 # rear seat pad
    S.append(box((0.5, 1.5, 1.6), (0.46, 0.5, 0.09), 0.04, 3, rot=rot_x(0.16)))
    C.append(box((0.5, 1.03, 1.3), (0.4, 0.26, 0.44), 0.02))
    # ---------------- stowage in the bed and on the body
    for i, (x, z, h) in enumerate(((-0.52, 0.95, 0.2), (-0.52, 1.28, 0.2), (-0.5, 1.12, 0.2))):
        y = 1.15 + h / 2 + (h if i == 2 else 0)
        K.append(box((x, y, z), (0.3, h, 0.3 if i < 2 else 0.46), 0.012, rot=rot_y(0.1 * (i - 1))))           # ammunition boxes, stacked
        C.append(box((x, y + h / 2 + 0.01, z), (0.1, 0.02, 0.03), 0.004))
    S.append(cyl((-0.86, 1.52, 0.75), (-0.86, 1.52, 1.85), 0.09, None, 12, None))                             # rolled tarpaulin on the rail
    for z in (1.0, 1.6): C.append(torus((0, 0, 0), 0.093, 0.008, 12, 4)); C[-1].data.transform(Matrix.Translation((-0.86, 1.52, z)))
    for sx in (-1, 1):                                                                                        # jerry cans on the rear corners
        K.append(box((sx * 0.62, 1.2, ZT + 0.1), (0.34, 0.46, 0.15), 0.03))
        K.append(box((sx * 0.62, 1.2, ZT + 0.178), (0.2, 0.3, 0.01), 0.004))
        K.append(cyl((sx * 0.72, 1.43, ZT + 0.1), (sx * 0.72, 1.47, ZT + 0.1), 0.03, None, 8))
        K.append(bent([(sx * 0.52, 1.43, ZT + 0.1), (sx * 0.52, 1.47, ZT + 0.1), (sx * 0.64, 1.47, ZT + 0.1), (sx * 0.64, 1.43, ZT + 0.1)], 0.01, 6, 0.02))
        C.append(box((sx * 0.62, 0.98, ZT + 0.1), (0.38, 0.03, 0.18), 0.008))                                 # can tray and strap
        C.append(box((sx * 0.62, 1.22, ZT + 0.182), (0.36, 0.03, 0.01), 0.003))
        TL.append(box((sx * 0.84, 1.3, ZT + 0.012), (0.07, 0.12, 0.03), 0.01))
        C.append(box((sx * 0.84, 1.3, ZT + 0.004), (0.1, 0.16, 0.02), 0.008))
        C.append(box((sx * 0.62, 0.66, ZT + 0.1), (0.3, 0.12, 0.12), 0.02))                                   # bumperettes
    # pioneer tools under the left door: shovel and axe
    K.append(cyl((-(W + 0.03), 0.93, -0.55), (-(W + 0.03), 0.93, 0.35), 0.016, None, 8))
    K.append(box((-(W + 0.03), 0.93, 0.47), (0.02, 0.17, 0.24), 0.008, fn=lambda x, y, z: (x, y * (1 - 0.5 * max(0, z)), z)))
    K.append(cyl((-(W + 0.03), 0.8, -0.45), (-(W + 0.03), 0.8, 0.25), 0.014, None, 8))
    K.append(box((-(W + 0.035), 0.8, -0.5), (0.03, 0.16, 0.09), 0.008))
    for z in (-0.3, 0.15): C.append(box((-(W + 0.035), 0.865, z), (0.03, 0.2, 0.03), 0.006))
    # tailgate with pressed ribs and the spare-wheel carrier
    B.append(box((0, (YS + YB) / 2, ZT - 0.02), (2 * W - 0.02, YB - YS, 0.04), 0.01))
    for x in (-0.32, 0.32): B.append(box((x, 1.04, ZT + 0.004), (0.5, 0.5, 0.014), 0.008))
    C.append(cyl((0, 1.45, ZT), (0, 1.45, ZT + 0.1), 0.09, 0.07, 12))
    C.append(box((0, 1.2, ZT + 0.02), (0.16, 0.6, 0.03), 0.008))
    C.append(cyl((0, 0.62, ZT), (0, 0.6, ZT + 0.22), 0.03, None, 8)); C.append(torus((0, 0, 0), 0.04, 0.012, 10, 5)); C[-1].data.transform(Matrix.Translation((0, 0.6, ZT + 0.24)) @ Matrix.Rotation(math.pi / 2, 4, 'X'))   # tow hitch
    # ---------------- chassis and running gear
    for sx in (-1, 1):
        C.append(box((sx * 0.4, 0.6, -0.05), (0.09, 0.15, 4.25), 0.012))                                      # frame rails
        for z in (FA, RA):
            C.append(box((sx * 0.56, 0.5, z), (0.07, 0.035, 1.05), 0.008, fn=lambda x, y, z_: (x, y + 0.45 * z_ * z_, z_)))   # leaf springs
            C.append(box((sx * 0.56, 0.47, z), (0.075, 0.03, 0.7), 0.006, fn=lambda x, y, z_: (x, y + 0.3 * z_ * z_, z_)))
            C.append(cyl((sx * 0.5, 0.43, z + 0.12), (sx * 0.44, 0.85, z + 0.2), 0.028, None, 8))             # dampers
            C.append(cyl((sx * 0.5, 0.5, z + 0.13), (sx * 0.46, 0.75, z + 0.18), 0.04, None, 8))
        C.append(bent([(sx * 0.55, 0.7, -2.43), (sx * 0.55, 0.7, -2.5), (sx * 0.63, 0.7, -2.5), (sx * 0.63, 0.7, -2.43)], 0.018, 6, 0.03))   # recovery eyes
    for z in (-2.05, -0.9, 0.3, 1.0, 1.95): C.append(box((0, 0.6, z), (0.86, 0.1, 0.08), 0.01))               # cross members
    for z in (FA, RA):
        C.append(cyl((-0.86, 0.43, z), (0.86, 0.43, z), 0.055, None, 10))                                     # axle tube
        C.append(uvsphere((0.18 if z == FA else 0.0, 0.43, z), (0.16, 0.15, 0.17), 12, 8))                    # differential
    C.append(cyl((0.18, 0.45, FA + 0.15), (0.05, 0.62, -0.25), 0.03, None, 8))                                # prop shafts
    C.append(cyl((0.0, 0.45, RA - 0.15), (0.05, 0.62, 0.15), 0.03, None, 8))
    C.append(box((0.03, 0.62, -0.05), (0.3, 0.26, 0.5), 0.04))                                                # gearbox and transfer case
    C.append(box((0, 0.66, -1.5), (0.5, 0.3, 0.75), 0.05))                                                    # sump
    C.append(bent([(0.3, 0.68, -1.2), (0.62, 0.58, -0.9), (0.62, 0.56, 1.4), (0.74, 0.56, 1.9), (0.74, 0.56, 2.2)], 0.03, 8, 0.1))   # exhaust
    C.append(cyl((0.62, 0.56, 0.2), (0.62, 0.56, 0.95), 0.075, None, 12, 40, 0.015))                          # silencer
    C.append(box((-0.3, 0.63, 1.5), (0.6, 0.22, 0.55), 0.04))                                                 # fuel tank
    C.append(cyl((-(W - 0.01), 1.18, 1.72), (-(W + 0.035), 1.18, 1.72), 0.045, None, 10))                     # filler cap
    C.append(box((0, 0.66, -2.36), (1.94, 0.16, 0.13), 0.02))                                                 # front bumper
    C.append(box((0, 0.8, -2.31), (0.5, 0.17, 0.2), 0.03)); C.append(cyl((-0.17, 0.82, -2.36), (0.17, 0.82, -2.36), 0.07, None, 12))   # winch and drum
    C.append(box((0, 0.7, -2.44), (0.28, 0.1, 0.03), 0.008))
    C.append(bent([(-0.62, 0.72, -2.42), (-0.62, 1.37, -2.4), (0.62, 1.37, -2.4), (0.62, 0.72, -2.42)], 0.035, 8, 0.1))   # bull bar
    C.append(cyl((-0.62, 1.02, -2.41), (0.62, 1.02, -2.41), 0.028, None, 8))
    for sx in (-1, 1):
        C.append(cyl((sx * 0.3, 0.74, -2.42), (sx * 0.3, 1.37, -2.4), 0.022, None, 8))
    # ---------------- roll cage and the gun pintle
    R_ = 0.036
    C.append(bent([(-0.86, YB, 0.6), (-0.86, 2.12, 0.6), (0.86, 2.12, 0.6), (0.86, YB, 0.6)], R_, 8, 0.14))   # main hoop
    for sx in (-1, 1):
        C.append(bent([(sx * 0.82, 2.11, 0.6), (sx * 0.84, 1.9, 1.3), (sx * 0.86, YB, 1.98)], R_ * 0.9, 8, 0.2))        # rear stays
        C.append(bent([(sx * 0.82, 2.11, 0.6), ws(sx * 0.87, 0.64, 0.03)], R_ * 0.9, 8))                                # front rails to the screen
        C.append(cyl((sx * 0.86, 1.72, 0.6), (sx * 0.85, 1.72, 0.86), 0.02, None, 6))                                   # gussets
        C.append(box((sx * 0.86, YB + 0.02, 0.6), (0.1, 0.02, 0.12), 0.006)); C.append(box((sx * 0.86, YB + 0.02, 1.98), (0.1, 0.02, 0.12), 0.006))
    C.append(cyl((-0.86, 1.78, 0.6), (0.86, 1.78, 0.6), 0.026, None, 8))                                      # harness bar
    C.append(bent([(0, 2.12, 0.6), (0, 2.2, 0.42), (0, 2.2, 0.25)], 0.04, 8, 0.05))                           # pintle arm: the gun pivots at (0, 2.3, 0.25)
    C.append(cyl((0, 2.13, 0.25), (0, 2.25, 0.25), 0.05, None, 10, 40, 0.008))
    C.append(cyl((-0.3, 2.12, 0.6), (0, 2.19, 0.36), 0.018, None, 6)); C.append(cyl((0.3, 2.12, 0.6), (0, 2.19, 0.36), 0.018, None, 6))
    C.append(cyl((0.86, 1.6, 1.75), (0.86, 2.0, 1.75), 0.02, 0.012, 6)); C.append(box((0.86, 1.56, 1.75), (0.08, 0.06, 0.08), 0.01))   # aerial base
    for name, obs, ao in (('jeep_body', B, (0.35, 0.75)), ('jeep_chassis', C, (0.25, 0.6)), ('jeep_seats', S, (0.25, 0.7)), ('jeep_glass', G, None),
                          ('jeep_kit', K, (0.2, 0.6)), ('jeep_lamps', LP, None), ('jeep_tail', TL, None)):
        part(name, *obs)
        if ao: AO[name] = ao
    # steering wheel: rim, three spokes, boss (true size, axis Z, the boss sits on the column)
    sw = [torus((0, 0, 0), 0.185, 0.016, 28, 8), cyl((0, 0, -0.03), (0, 0, 0.012), 0.04, 0.035, 12)]
    for a in (90, 210, 330):
        ca, sa = math.cos(math.radians(a)), math.sin(math.radians(a))
        sw.append(tube([(ca * 0.03, sa * 0.03, -0.012), (ca * 0.1, sa * 0.1, -0.006), (ca * 0.18, sa * 0.18, 0)], 0.011, 6, flat=0.6))
    part('jeep_swheel', *sw); AO['jeep_swheel'] = (0.08, 0.4)
    # heavy machine gun on its cradle: pivot at the origin, bore along -Z
    mg = [box((0, 0.045, 0.1), (0.085, 0.11, 0.52), 0.012),                                                   # receiver
          cyl((0, 0.06, -0.16), (0, 0.06, -1.0), 0.019, None, 10),                                            # barrel
          cyl((0, 0.06, -0.16), (0, 0.06, -0.62), 0.036, None, 12, 40, 0.004),                                # cooling jacket
          cyl((0, 0.06, -1.0), (0, 0.06, -1.1), 0.028, 0.034, 10),                                            # flash hider
          box((0, 0.115, -0.02), (0.1, 0.02, 0.2), 0.006),                                                    # feed cover
          box((0, 0.14, 0.3), (0.012, 0.05, 0.012), 0.0), box((0, 0.105, -0.98), (0.01, 0.05, 0.01), 0.0),    # sights
          box((0, -0.03, 0.02), (0.12, 0.06, 0.2), 0.012), cyl((0, -0.14, 0.0), (0, -0.04, 0.0), 0.032, None, 10),   # cradle and pintle
          box((0.075, 0.03, 0.02), (0.04, 0.03, 0.06), 0.006)]                                                # cocking handle
    for i in range(7): mg.append(torus((0, 0, 0), 0.036, 0.006, 12, 4)); mg[-1].data.transform(Matrix.Translation((0, 0.06, -0.2 - i * 0.065)))
    for sx in (-1, 1):
        mg.append(bent([(sx * 0.035, 0.07, 0.36), (sx * 0.06, 0.07, 0.42), (sx * 0.06, -0.03, 0.42), (sx * 0.035, -0.03, 0.36)], 0.012, 6, 0.02))   # spade grips
    mg.append(box((0, 0.02, 0.4), (0.03, 0.04, 0.02), 0.006))                                                 # butterfly trigger
    part('jeep_mg', *mg); AO['jeep_mg'] = (0.1, 0.5)
    part('jeep_mgbox', box((-0.14, 0.0, -0.02), (0.11, 0.19, 0.3), 0.012), box((-0.14, 0.1, -0.02), (0.115, 0.02, 0.31), 0.006),
         box((-0.075, 0.08, 0.0), (0.08, 0.012, 0.05), 0.0), box((-0.14, -0.11, -0.02), (0.13, 0.02, 0.2), 0.004))
    AO['jeep_mgbox'] = (0.1, 0.5)
    shield = plate([(-0.32, -0.02), (-0.32, 0.3), (-0.2, 0.42), (-0.06, 0.42), (-0.06, 0.2), (0.06, 0.2), (0.06, 0.42), (0.2, 0.42), (0.32, 0.3), (0.32, -0.02), (0.07, -0.02), (0.07, 0.11), (-0.07, 0.11), (-0.07, -0.02)], 'z', -0.2, -0.185, 0.004)
    part('jeep_mgshield', shield, box((0, 0.0, -0.17), (0.2, 0.03, 0.05), 0.006)); AO['jeep_mgshield'] = (0.15, 0.5)

def build_heli():
    """AH-9: a gunship with a troop cabin. Tandem stepped cockpit under a faceted canopy, twin engines over the cabin,
    stub wings with rocket pods and missile rails, skids. Body space: -Z forward, ground at y = 0; main rotor hub at
    (0, 3.32, 0.2), tail rotor at (0.25, 3.0, 6.3), chin gun at (0, 0.8, -3.2). One mesh per surface, the rotor head,
    tail rotor, blades and gun on their own so they can turn."""
    B, G, GL = [], [], []        # paint, dark fittings, glass
    st = [(-3.72, 0.05, 0.05, 1.05, 2.0), (-3.5, 0.26, 0.23, 1.05, 2.2), (-3.0, 0.48, 0.42, 1.08, 2.6), (-2.4, 0.64, 0.58, 1.14, 3.0), (-1.6, 0.8, 0.76, 1.28, 3.4),
          (-0.6, 0.92, 0.95, 1.55, 3.8), (0.9, 0.92, 0.98, 1.6, 3.8), (1.6, 0.74, 0.8, 1.78, 3.0), (2.2, 0.45, 0.5, 2.0, 2.4), (3.2, 0.3, 0.32, 2.08, 2.0),
          (5.2, 0.22, 0.23, 2.12, 2.0), (6.5, 0.15, 0.17, 2.15, 2.0)]
    fus = loft([ring((0, y, z), a_, b_, n, 28, 'z') for z, a_, b_, y, n in st])
    subsurf(fus, 1)
    B.append(fus)
    # canopy: flat panes over the gunner (front, low) and the pilot (behind, higher), framed
    def cpoly(wb, wt, yb, yt): ym = yb + 0.45 * (yt - yb); return [(-wb, yb), (wb, yb), (wb * 1.04, ym), (wt, yt), (-wt, yt), (-wb * 1.04, ym)]
    cst = [(-3.08, 0.3, 0.1, 1.32, 1.42), (-2.55, 0.54, 0.3, 1.3, 1.96), (-1.8, 0.62, 0.36, 1.4, 2.08), (-1.72, 0.64, 0.38, 1.42, 2.27), (-0.95, 0.7, 0.42, 1.55, 2.44), (-0.45, 0.66, 0.38, 1.7, 2.42)]
    GL.append(poly_loft([(z, cpoly(wb, wt, yb, yt)) for z, wb, wt, yb, yt in cst], 20, 'canopy'))
    for i in (2, 3, 4):                                    # side ridge points sit just outside the glass
        pass
    rails = [[], [], [], []]
    for z, wb, wt, yb, yt in cst:
        P = cpoly(wb, wt, yb, yt)
        for k, idx in enumerate((2, 3, 4, 5)): rails[k].append((P[idx][0] * 1.01, P[idx][1] + 0.005, z))
        if z in (-2.55, -1.8, -1.72, -0.95, -0.45):
            B.append(tube([(P[i][0] * 1.012, P[i][1] + 0.006, z) for i in (1, 2, 3, 4, 5, 0)], 0.028, 6))     # hoops
    for r in rails: B.append(tube(r, 0.026, 6))
    B.append(tube([(0, 1.43, -3.09), (0, 1.97, -2.55)], 0.022, 6))                                           # windscreen centre post
    for sx in (-1, 1):
        G.append(tube([(sx * 0.12, 1.52, -3.0), (sx * 0.2, 1.8, -2.72)], 0.008, 4))                           # wipers
        G.append(box((sx * 0.68, 1.6, -1.35), (0.02, 0.05, 0.16), 0.006)); G.append(box((sx * 0.6, 1.5, -2.2), (0.02, 0.05, 0.14), 0.006))   # canopy handles
    # nose: sensor ball, pitot tubes, wire cutters above and below the cockpit
    G.append(uvsphere((0, 1.24, -3.62), (0.17, 0.17, 0.17), 14, 10)); GL.append(cyl((0, 1.24, -3.76), (0, 1.24, -3.795), 0.08, None, 12, 40))
    B.append(cyl((0, 1.24, -3.5), (0, 1.24, -3.62), 0.2, 0.18, 16, 40))
    for sx in (-1, 1): G.append(tube([(sx * 0.3, 1.0, -3.4), (sx * 0.34, 1.0, -3.85)], 0.012, 5))
    G.append(plate([(-0.5, 2.44), (-0.9, 2.44), (-0.72, 2.78)], 'x', -0.012, 0.012, 0.0))
    G.append(plate([(-2.7, 0.62), (-2.3, 0.6), (-2.62, 0.3)], 'x', -0.012, 0.012, 0.0))
    B.append(uvsphere((0, 0.8, -3.2), (0.24, 0.2, 0.24), 14, 8))                                              # chin turret
    B.append(box((0, 0.62, -2.6), (0.36, 0.14, 0.9), 0.05, 3))                                                # ammunition fairing
    # engines: gearbox fairing, two nacelles with intakes and upturned exhausts
    B.append(loft([ring((0, 2.62, z), a_, b_, 3.0, 18, 'z') for z, a_, b_ in ((-0.75, 0.2, 0.12), (-0.5, 0.42, 0.3), (1.0, 0.44, 0.32), (1.5, 0.3, 0.2), (2.0, 0.12, 0.08))]))
    for sx in (-1, 1):
        B.append(loft([ring((sx * 0.52, 2.5, z), a_, b_, 2.6, 16, 'z') for z, a_, b_ in ((-0.35, 0.22, 0.22), (-0.2, 0.3, 0.29), (1.0, 0.31, 0.3), (1.5, 0.24, 0.24))]))
        B.append(at(torus((0, 0, 0), 0.22, 0.035, 16, 6), Matrix.Translation((sx * 0.52, 2.5, -0.36))))                    # intake lip
        G.append(cyl((sx * 0.52, 2.5, -0.33), (sx * 0.52, 2.5, -0.3), 0.2, None, 14, 40)); G.append(uvsphere((sx * 0.52, 2.5, -0.38), (0.09, 0.09, 0.14), 10, 6))
        G.append(bent([(sx * 0.52, 2.5, 1.45), (sx * 0.6, 2.55, 1.85), (sx * 0.86, 2.82, 2.15)], 0.19, 12, 0.2))           # exhaust, turned up and out
        G.append(at(torus((0, 0, 0), 0.19, 0.02, 12, 4), Matrix.Translation((sx * 0.87, 2.83, 2.16)) @ Matrix.Rotation(-0.75, 4, 'X') @ Matrix.Rotation(sx * 0.6, 4, 'Y')))
        for i in range(4): G.append(box((sx * 0.84, 2.5, 0.0 + i * 0.22), (0.02, 0.2, 0.12), 0.004))                        # cooling louvres
    B.append(cyl((0, 2.9, 0.2), (0, 3.0, 0.2), 0.3, 0.24, 16, 40, 0.01))                                      # mast fairing
    G.append(cyl((0, 2.98, 0.2), (0, 3.3, 0.2), 0.09, None, 12)); G.append(cyl((0, 3.06, 0.2), (0, 3.1, 0.2), 0.22, None, 16, 40, 0.008))   # mast and swashplate
    G.append(cyl((0, 2.93, 1.7), (0, 3.08, 1.7), 0.1, 0.12, 10)); G.append(uvsphere((0, 3.12, 1.7), (0.12, 0.08, 0.12), 10, 6))            # infra-red jammer
    # cabin: sliding doors with windows, rails, steps
    for sx in (-1, 1):
        B.append(box((sx * 0.93, 1.62, 0.3), (0.035, 1.02, 1.3), 0.012))
        GL.append(box((sx * 0.95, 1.86, 0.3), (0.012, 0.42, 0.8), 0.0))
        GL.append(box((sx * 0.935, 1.86, -0.72), (0.012, 0.36, 0.45), 0.0))
        G.append(box((sx * 0.955, 2.16, 0.5), (0.02, 0.03, 1.9), 0.006)); G.append(box((sx * 0.955, 1.1, 0.5), (0.02, 0.03, 1.9), 0.006))
        G.append(box((sx * 0.955, 1.55, -0.25), (0.02, 0.12, 0.03), 0.006))
        G.append(box((sx * 0.96, 0.78, 0.3), (0.2, 0.03, 0.5), 0.008))                                        # boarding step
        # stub wing with a rocket pod under it and a twin missile rail at the tip
        B.append(box((sx * 1.28, 1.32, -0.45), (1.0, 0.1, 0.8), 0.035, fn=lambda x, y, z, sx=sx: (x, y - 0.06 * (x * sx + 0.5), z * (1 - 0.35 * (x * sx + 0.5)))))
        B.append(box((sx * 1.42, 1.2, -0.45), (0.06, 0.16, 0.5), 0.02))
        B.append(cyl((sx * 1.42, 1.0, 0.25), (sx * 1.42, 1.0, -1.1), 0.21, None, 18, 40, 0.02))
        B.append(cyl((sx * 1.42, 1.0, 0.25), (sx * 1.42, 1.0, 0.5), 0.2, 0.08, 18, 40))
        G.append(cyl((sx * 1.42, 1.0, -1.1), (sx * 1.42, 1.0, -1.115), 0.19, None, 18, 40))
        for i in range(7):
            a = i / 6 * math.tau; r = 0.0 if i == 6 else 0.115
            B.append(cyl((sx * 1.42 + math.cos(a) * r, 1.0 + math.sin(a) * r, -1.1), (sx * 1.42 + math.cos(a) * r, 1.0 + math.sin(a) * r, -1.13), 0.045, 0.03, 8))
        B.append(box((sx * 1.78, 1.2, -0.45), (0.05, 0.3, 0.9), 0.015))
        for dy in (-0.14, 0.14):
            G.append(cyl((sx * 1.86, 1.2 + dy, 0.2), (sx * 1.86, 1.2 + dy, -1.0), 0.055, None, 10)); G.append(cyl((sx * 1.86, 1.2 + dy, -1.0), (sx * 1.86, 1.2 + dy, -1.14), 0.055, 0.015, 10))
            for a in range(4):
                G.append(box((sx * 1.86, 1.2 + dy, 0.12), (0.2, 0.008, 0.14), 0.0, rot=rot_z(a * math.pi / 2 + math.pi / 4)))
        B.append(box((sx * 0.5, 2.1, 3.9), (0.1, 0.16, 0.34), 0.02))                                          # flare dispensers on the boom
        # skids: tube with an upturned toe, two bowed cross tubes, a step
        G.append(bent([(sx * 1.05, 0.36, -2.6), (sx * 1.05, 0.08, -2.2), (sx * 1.05, 0.08, 1.5)], 0.055, 8, 0.25))
        for z in (-1.3, 0.6):
            G.append(bent([(sx * 1.05, 0.08, z), (sx * 0.92, 0.5, z), (sx * 0.55, 0.78, z), (0, 0.84, z)], 0.045, 8, 0.2))
        G.append(box((sx * 1.05, 0.03, -0.3), (0.12, 0.03, 2.6), 0.006))
    # tail: drive-shaft cover, stabiliser with end plates, swept fin, gearbox, tail bumper, aerials
    B.append(box((0, 2.33, 4.2), (0.16, 0.08, 4.2), 0.03))
    B.append(box((0, 2.15, 5.7), (2.3, 0.07, 0.52), 0.02, fn=lambda x, y, z: (x, y, z + 0.25 * abs(x))))
    for sx in (-1, 1): B.append(plate([(5.75, 1.85), (6.25, 1.92), (6.3, 2.5), (5.95, 2.48)], 'x', sx * 1.15 - 0.02, sx * 1.15 + 0.02, 0.006))
    B.append(poly_loft([(5.5, [(-0.07, 2.0), (0.07, 2.0), (0.07, 2.35), (-0.07, 2.35)]), (6.1, [(-0.06, 2.0), (0.06, 2.0), (0.05, 3.0), (-0.05, 3.0)]), (6.75, [(-0.04, 2.9), (0.04, 2.9), (0.03, 3.95), (-0.03, 3.95)])], 30))
    B.append(plate([(5.6, 1.98), (6.5, 2.0), (6.35, 1.62), (6.0, 1.7)], 'x', -0.03, 0.03, 0.008))             # ventral fin
    G.append(bent([(0, 1.7, 6.1), (0, 1.5, 6.35), (0, 1.52, 6.55)], 0.025, 6, 0.08))                          # tail bumper
    B.append(cyl((-0.05, 3.0, 6.3), (0.2, 3.0, 6.3), 0.14, 0.1, 12, 40, 0.01))                                # tail rotor gearbox
    G.append(cyl((0, 3.95, 6.72), (0, 4.05, 6.72), 0.03, None, 6))
    for z, y in ((2.6, 2.42), (4.6, 2.4)): G.append(plate([(z, y), (z + 0.3, y), (z + 0.2, y + 0.32), (z + 0.08, y + 0.32)], 'x', -0.008, 0.008, 0.0))   # blade aerials
    G.append(plate([(-0.2, 0.62), (0.15, 0.62), (0.05, 0.36), (-0.12, 0.36)], 'x', -0.008, 0.008, 0.0))
    G.append(tube([(0, 2.4, 3.0), (0, 2.42, 5.4), (0, 3.2, 6.25)], 0.006, 4))                                 # HF wire
    part('heli_body', *B); AO['heli_body'] = (0.5, 0.7)
    part('heli_gear', *G); AO['heli_gear'] = (0.25, 0.6)
    part('heli_glass', *GL)
    # rotor head (turns): hub, four blade grips with pitch horns and links, dampers
    hub = [cyl((0, -0.06, 0), (0, 0.1, 0), 0.2, 0.16, 16, 40, 0.01), uvsphere((0, 0.13, 0), (0.14, 0.06, 0.14), 12, 6), cyl((0, -0.22, 0), (0, -0.06, 0), 0.1, None, 10)]
    for i in range(4):
        Rm = Matrix.Rotation(i * math.pi / 2, 4, 'Y')
        hub.append(at(box((0, 0.02, -0.38), (0.2, 0.09, 0.4), 0.02), Rm))
        hub.append(at(box((0, 0.02, -0.6), (0.26, 0.05, 0.14), 0.012), Rm))
        hub.append(at(box((0.15, 0.0, -0.3), (0.12, 0.04, 0.06), 0.008), Rm))
        hub.append(at(cyl((0.2, -0.24, -0.2), (0.2, 0.0, -0.3), 0.014, None, 5), Rm))
        hub.append(at(cyl((-0.08, 0.02, -0.22), (-0.16, 0.02, -0.5), 0.025, None, 6), Rm))
    part('heli_hub', *hub); AO['heli_hub'] = (0.15, 0.5)
    blade = poly_loft([(z, [(-0.18 * k + sw, -0.02 * k), (0.18 * k + sw, 0.0), (0.16 * k + sw, 0.025 * k), (-0.16 * k + sw, 0.02 * k)])
                       for z, k, sw in ((-0.5, 0.55, 0.0), (-0.75, 1.0, 0.0), (-5.35, 0.95, 0.0), (-5.7, 0.7, 0.1), (-5.8, 0.35, 0.16))], 40, 'blade')
    part('heli_blade', blade)
    # tail rotor (turns about X): hub and four blades
    tr = [cyl((-0.04, 0, 0), (0.1, 0, 0), 0.07, 0.05, 10)]
    for i in range(4):
        Rm = Matrix.Rotation(i * math.pi / 2, 4, 'X')
        tr.append(at(box((0.03, 0.42, 0), (0.022, 0.66, 0.15), 0.006, fn=lambda x, y, z: (x, y, z * (1 - 0.25 * (y + 0.5)))), Rm))
        tr.append(at(cyl((0.03, 0.05, 0), (0.03, 0.12, 0), 0.03, None, 6), Rm))
    part('heli_trotor', *tr)
    # chin gun (pivot at the origin, bore along -Z): cradle, three-barrel cannon, flash hider
    gun = [box((0, -0.04, -0.12), (0.2, 0.16, 0.34), 0.03), cyl((0, -0.05, -0.25), (0, -0.05, -0.55), 0.07, None, 12)]
    for i in range(3):
        a = i / 3 * math.tau
        gun.append(cyl((math.cos(a) * 0.032, -0.05 + math.sin(a) * 0.032, -0.3), (math.cos(a) * 0.032, -0.05 + math.sin(a) * 0.032, -1.0), 0.018, None, 8))
    gun += [cyl((0, -0.05, -0.72), (0, -0.05, -0.76), 0.06, None, 10), cyl((0, -0.05, -0.98), (0, -0.05, -1.03), 0.06, None, 10)]
    part('heli_gun', *gun); AO['heli_gun'] = (0.1, 0.5)

# ================================================================= PROPS (world dressing; origin at the base centre, +Y up)
def build_props():
    # oil drum: rolled rings, rim lips, recessed lid
    t = [cyl((0, 0.02, 0), (0, 0.86, 0), 0.29, None, 20, 40)]
    for y in (0.29, 0.59):
        t.append(cyl((0, y - 0.018, 0), (0, y + 0.018, 0), 0.302, None, 20, 40))
    for y0, y1 in ((0.0, 0.03), (0.85, 0.88)):
        t.append(cyl((0, y0, 0), (0, y1, 0), 0.296, 0.296, 20, 40))
    t.append(cyl((0.12, 0.87, 0.05), (0.12, 0.89, 0.05), 0.03, None, 8))                       # bung
    part('barrel', *t)
    AO['barrel'] = (0.12, 0.5)

    # burnt-out sedan (front = -Z): lofted body with real wheel arches and an open, gutted cabin, crushed roof on
    # pillars, seat frames, steering wheel, bumpers, bare rims sunk into the dirt
    def cut(ob, cutter):
        modifier(ob, 'BOOLEAN', operation='DIFFERENCE', object=cutter, solver='EXACT')
        apply(ob)
        COL.objects.unlink(cutter)
        return ob
    def prof(k_top, k_w):
        # half-profile (x, y), bottom to top, mirrored: rocker, side bulge, shoulder/belt line
        pts = [(0.78, 0.28), (0.86, 0.36), (0.9, 0.58), (0.88, 0.8), (0.84, 0.92), (0.7, k_top)]
        side = [(x * k_w, y) for x, y in pts]
        return [(-x, y) for x, y in reversed(side)] + side
    stations = [(-2.3, 0.74, 0.86), (-2.22, 0.86, 0.95), (-2.0, 0.9, 0.98), (-1.0, 0.95, 1.0), (1.2, 0.97, 1.0), (2.0, 0.99, 0.98), (2.22, 0.96, 0.95), (2.3, 0.84, 0.88)]
    body = loft([[(x, y, z) for x, y in prof(top, w)] for z, top, w in stations], True, True, sharp=32, name='body')
    for zc in (-1.38, 1.36):   # wheel arches
        arch = cyl((-1.2, 0.3, zc), (1.2, 0.3, zc), 0.44, None, 28)
        cut(body, arch)
    tub = box((0, 0.98, 0.45), (1.48, 0.42, 2.1))   # gutted cabin opening
    cut(body, tub)
    modifier(body, 'BEVEL', width=0.015, segments=1, limit_method='ANGLE', angle_limit=math.radians(35)); apply(body); smooth(body, 32)
    parts = [body]
    # roof: slightly caved in, on A/B/C pillars
    roof = box((0, 1.4, 0.45), (1.3, 0.05, 1.5), 0.02, fn=lambda x, y, z: (x, y - 0.6 * (0.25 - x * x) * (0.25 - z * z) * 2.2, z))
    parts.append(roof)
    for sx in (-1, 1):
        parts.append(tube([(sx * 0.74, 0.96, -0.62), (sx * 0.64, 1.39, -0.26)], 0.04, N=6))         # A pillar
        parts.append(tube([(sx * 0.76, 0.96, 0.45), (sx * 0.65, 1.39, 0.45)], 0.045, N=6))          # B pillar
        parts.append(tube([(sx * 0.64, 1.39, 1.18), (sx * 0.78, 0.97, 1.55)], 0.05, N=6))           # C pillar
        parts.append(tube([(sx * 0.65, 1.395, -0.26), (sx * 0.64, 1.395, 1.18)], 0.03, N=6))         # roof rail
    # bumpers, light holes, grille bars
    for zc, d in ((-2.33, -1), (2.33, 1)):
        parts.append(box((0, 0.42, zc), (1.7, 0.16, 0.12), 0.03))
    for sx in (-1, 1):
        parts.append(box((sx * 0.6, 0.72, -2.29), (0.26, 0.12, 0.04), 0.01))                        # dead headlights
        parts.append(box((sx * 0.62, 0.78, 2.31), (0.24, 0.1, 0.04), 0.01))                         # tail lights
    for i in range(4):
        parts.append(box((0, 0.6 + i * 0.045, -2.31), (0.7, 0.015, 0.03)))
    # interior: seat frames with springs, dash, steering wheel
    for zs in (-0.05, 0.95):
        for sx in ((-0.36, 0.36) if zs < 0.5 else (0,)):
            w = 0.5 if zs < 0.5 else 1.3
            parts.append(box((sx, 0.62, zs), (w, 0.05, 0.5), 0.01))
            parts.append(box((sx, 0.95, zs + 0.27), (w, 0.6, 0.05), 0.01, rot=rot_x(-0.2)))
            for k in range(4):
                parts.append(tube([(sx - w / 2 + 0.06, 0.66, zs - 0.2 + k * 0.13), (sx + w / 2 - 0.06, 0.66, zs - 0.2 + k * 0.13)], 0.008, N=4, cap=False))
    parts.append(box((0, 0.9, -0.55), (1.45, 0.16, 0.3), 0.02))
    wheel_ring = [(-0.36 + 0.17 * math.cos(a), 1.02 + 0.17 * math.sin(a) * 0.85, -0.4 + 0.17 * math.sin(a) * 0.5) for a in [i / 16 * math.tau for i in range(17)]]
    parts.append(tube(wheel_ring, 0.015, N=5, cap=False))
    parts.append(tube([(-0.36, 1.02, -0.4), (-0.36, 0.92, -0.52)], 0.02, N=5))
    # bare steel rims (tyres burnt away), sitting low
    for sx in (-1, 1):
        for zc in (-1.38, 1.36):
            rim = [cyl((sx * 0.66, 0.26, zc), (sx * 0.86, 0.26, zc), 0.27, None, 20, 40, 0.01)]
            rim.append(cyl((sx * 0.86, 0.26, zc), (sx * 0.9, 0.26, zc), 0.12, 0.09, 12))
            for k in range(5):
                a = k / 5 * math.tau
                rim.append(cyl((sx * 0.865, 0.26 + 0.18 * math.sin(a), zc + 0.18 * math.cos(a)), (sx * 0.875, 0.26 + 0.18 * math.sin(a), zc + 0.18 * math.cos(a)), 0.035, None, 6))
            parts.extend(rim)
    part('car_wreck', *parts)
    AO['car_wreck'] = (0.5, 0.7)

    # Czech hedgehog: three steel beams through a common centre, each tipped 35 deg, standing on three legs
    hb = []
    for i in range(3):
        a = i / 3 * math.tau
        hb.append(box((0, 0.72, 0), (0.13, 0.13, 2.0), 0.01, rot=rot_y(a) @ rot_x(math.radians(35))))
    part('hedgehog', *hb)
    AO['hedgehog'] = (0.3, 0.6)

    # 20 ft shipping container: corrugated sides, corner castings, door bars at +X
    c = [box((0, 1.295, 0), (6.06, 2.59, 2.44), 0.02)]
    for i in range(20):
        x = -2.85 + i * 0.3
        for sz in (-1, 1):
            c.append(box((x, 1.295, sz * 1.225), (0.07, 2.38, 0.05)))
        c.append(box((x, 2.6, 0), (0.07, 0.04, 2.3)))
    for sx in (-1, 1):
        for sz in (-1, 1):
            for y in (0.09, 2.5):
                c.append(box((sx * 2.96, y, sz * 1.14), (0.17, 0.18, 0.18), 0.01))
    for z in (-0.85, -0.35, 0.35, 0.85):
        c.append(cyl((3.06, 0.1, z), (3.06, 2.5, z), 0.025, None, 8))
    part('container', *c)
    AO['container'] = (0.4, 0.5)

    # round hay bale lying on its side (axis X), wrapped in twine
    hb = cyl((-0.6, 0.7, 0), (0.6, 0.7, 0), 0.7, None, 24, 40, 0.08)
    displace_noise(hb, 0.02, 9.0, 3)
    tw = [cyl((x - 0.008, 0.7, 0), (x + 0.008, 0.7, 0), 0.705, None, 24) for x in (-0.3, 0.0, 0.3)]
    part('hay', hb, *tw)
    AO['hay'] = (0.2, 0.4)

    # village well: stone ring, two posts, crossbar with winch drum, little roof. Like the flag plinths, the outer
    # wall runs 1.5 m into the ground, so the ring meets the terrain on a slope and after nearby craters
    rings = [ring((0, y, 0), r, r, 2.0, 22, 'y') for y, r in ((-1.5, 0.95), (0.82, 0.95), (0.86, 0.9), (0.86, 0.7), (0.1, 0.7))]
    wl = loft(rings, False, False, sharp=50, name='wellring')
    displace_noise(wl, 0.02, 7.0, 5)
    wp = [box((sx * 0.85, 1.25, 0), (0.12, 1.0, 0.12), 0.01) for sx in (-1, 1)]
    wp.append(cyl((-0.85, 1.6, 0), (0.85, 1.6, 0), 0.07, None, 10))
    wp.append(cyl((-0.4, 1.6, 0), (0.4, 1.6, 0), 0.12, None, 12))
    for sz in (-1, 1):
        wp.append(box((0, 1.98, sz * 0.32), (2.0, 0.04, 0.72), 0.01, rot=rot_x(-sz * 0.55)))
    part('well', wl)                                                                          # fieldstone ring
    AO['well'] = (0.5, 0.6)
    part('well_wood', *wp)                                                                    # timber frame, winch, roof
    AO['well_wood'] = (0.3, 0.5)
    part('well_water', cyl((0, 0.6, 0), (0, 0.62, 0), 0.7, None, 22))                         # water standing high in the shaft

    # boulders: noisy, flattened icospheres (three shapes)
    for name, sq, seed in (('rock_a', (1.0, 0.7, 0.85), 11), ('rock_b', (0.8, 0.9, 1.1), 23), ('rock_c', (1.2, 0.55, 0.9), 37)):
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=4, radius=0.62)
        xform(bm, lambda x, y, z, sq=sq: (x * sq[0], y * sq[1] + 0.32, z * sq[2]))
        ob = obj_from_bm(bm, name)
        displace_noise(ob, 0.09, 3.1, seed)
        displace_noise(ob, 0.03, 9.0, seed + 1)
        smooth(ob, 55)
        part(name, ob)
        AO[name] = (0.4, 0.5)

    # furniture (front = -Z, back against the wall at +Z)
    tb = [box((0, 0.745, 0), (1.3, 0.05, 0.75), 0.01)]
    for sx in (-1, 1):
        for sz in (-1, 1):
            tb.append(box((sx * 0.58, 0.36, sz * 0.31), (0.06, 0.72, 0.06), 0.005))
    tb.append(box((0, 0.65, -0.33), (1.15, 0.08, 0.025)))
    part('table', *tb)
    AO['table'] = (0.3, 0.6)
    ch = [box((0, 0.45, 0), (0.44, 0.04, 0.42), 0.008), box((0, 0.75, 0.2), (0.42, 0.42, 0.035), 0.008)]
    for sx in (-1, 1):
        for sz in (-1, 1):
            ch.append(box((sx * 0.19, 0.22, sz * 0.18), (0.04, 0.45, 0.04)))
    part('chair', *ch)
    AO['chair'] = (0.2, 0.6)
    bd = [box((0, 0.2, 0), (0.95, 0.12, 2.0), 0.01), box((0, 0.5, 0.98), (0.95, 0.75, 0.06), 0.01), box((0, 0.32, -0.98), (0.95, 0.35, 0.05), 0.01)]
    for sx in (-1, 1):
        for sz in (-1, 1):
            bd.append(box((sx * 0.44, 0.12, sz * 0.94), (0.06, 0.24, 0.06)))
    part('bed', *bd)
    AO['bed'] = (0.3, 0.5)
    mt = box((0, 0.35, -0.02), (0.88, 0.17, 1.88), 0.05, 3)
    pil = box((0, 0.47, 0.72), (0.6, 0.1, 0.32), 0.04, 3)
    part('mattress', mt, pil)
    AO['mattress'] = (0.2, 0.5)
    sh = [box((sx * 0.49, 0.95, 0), (0.03, 1.9, 0.35)) for sx in (-1, 1)]
    sh.append(box((0, 0.95, 0.165), (1.0, 1.9, 0.02)))
    for y in (0.04, 0.5, 0.95, 1.4, 1.88):
        sh.append(box((0, y, 0), (0.96, 0.03, 0.34)))
    rnd = random.Random(5)
    bk = []
    for y in (0.06, 0.52, 0.97, 1.42):
        # books on a 4.2 cm pitch (the book shader colours each pitch slot as one book)
        for k in range(1, 22):
            if rnd.random() < 0.18:
                continue
            w, h = 0.034 + rnd.random() * 0.004, 0.18 + rnd.random() * 0.14
            x = -0.5 + 0.003 + 0.042 * k
            bk.append(box((x + w / 2, y + h / 2, 0.02), (w, h, 0.22 + rnd.random() * 0.06), rot=rot_z((rnd.random() - 0.5) * 0.06)))
    part('shelf', *sh)
    AO['shelf'] = (0.25, 0.6)
    part('books', *bk)                                                                         # own mesh: own material
    AO['books'] = (0.15, 0.6)

    # concertina wire: a stretched helix along X with steel pickets
    pts = []
    for i in range(22 * 14 + 1):
        a = i / 14 * math.tau
        pts.append((-2.0 + i / (22 * 14) * 4.0, 0.45 + math.sin(a) * 0.45, math.cos(a) * 0.45))
    wr = [tube(pts, 0.012, N=4, cap=False, name='coil')]
    for x in (-1.8, 0.0, 1.8):
        wr.append(box((x, 0.55, 0), (0.04, 1.1, 0.04)))
    part('wire', *wr)

    # timber fence section along Z (3 m), one rail slipped
    fn = [box((0, 0.6, sz * 1.5), (0.12, 1.2, 0.12), 0.01) for sz in (-1, 1)]
    fn.append(box((0.07, 0.95, 0), (0.05, 0.11, 3.1), 0.005))
    fn.append(box((0.07, 0.5, 0.05), (0.05, 0.11, 3.0), 0.005, rot=rot_x(0.12)))
    part('fence', *fn)
    AO['fence'] = (0.2, 0.5)

    # telephone pole: tapered post, crossarm across the road line (X), insulators on top
    tp = [cyl((0, 0, 0), (0, 7.2, 0), 0.13, 0.1, 12, 40), box((0, 6.9, 0), (1.4, 0.1, 0.1), 0.01)]
    for x in (-0.55, 0.55):
        tp.append(cyl((x, 6.95, 0), (x, 7.08, 0), 0.035, 0.025, 8))
    tp.append(box((0.07, 6.75, 0.0), (0.03, 0.4, 0.03), rot=rot_z(0.6)))
    part('tpole', *tp)
    AO['tpole'] = (0.2, 0.5)

    # signpost with an arrow-ended board (facing -Z)
    sg = [box((0, 1.0, 0), (0.08, 2.0, 0.08), 0.005)]
    sg.append(poly_loft([(z, [(-0.5, 1.62), (0.38, 1.62), (0.5, 1.77), (0.38, 1.92), (-0.5, 1.92)]) for z in (-0.06, -0.025)], 30, 'board'))
    part('sign', *sg)
    AO['sign'] = (0.1, 0.5)

    # rubble heap: bricks, plaster chunks, a broken beam
    rnd = random.Random(9)
    rb = []
    for i in range(34):
        a, r = rnd.random() * math.tau, 0.75 * math.sqrt(rnd.random())
        surf = 0.32 * math.sqrt(max(0.0, 1 - (r / 0.85) ** 2)) - 0.05          # sit on the mound, not inside it
        size = (0.22, 0.07, 0.1) if rnd.random() < 0.6 else (0.15 + rnd.random() * 0.2, 0.06 + rnd.random() * 0.08, 0.12 + rnd.random() * 0.2)
        rb.append(box((math.cos(a) * r, surf + size[1] * 0.3, math.sin(a) * r), size, 0.01, rot=rot_y(rnd.random() * 6) @ rot_x((rnd.random() - 0.5) * 0.8)))
    hump = uvsphere((0, -0.05, 0), (0.85, 0.32, 0.8), 14, 8)
    displace_noise(hump, 0.05, 6.0, 2)
    rb.append(box((0.1, 0.25, 0), (0.14, 0.12, 1.6), 0.01, rot=rot_y(0.7) @ rot_x(0.25)))
    part('rubble', hump, *rb)
    AO['rubble'] = (0.25, 0.6)

# ---------------------------------------------------------------- build everything
ONLY = argv[argv.index('--only') + 1] if '--only' in argv else None      # e.g. --only jeep: build just that (preview only, nothing written)
if ONLY == 'jeep':
    build_wheels(); build_jeep()
elif ONLY == 'tank':
    build_wheels(); build_tank()
elif ONLY == 'heli':
    build_heli()
else:
    build_head(); build_scarf(); build_helmet(); build_torso(); build_vest(); build_limbs(); build_boot(); build_hands()
    build_rifle(); build_launcher()
    build_tank(); build_wheels(); build_jeep(); build_heli()
    build_props()
    export()

# ---------------------------------------------------------------- optional preview renders (workbench)
if PREVIEW:
    os.makedirs(PREVIEW, exist_ok=True)
    SCENE.render.engine = 'BLENDER_WORKBENCH'
    SCENE.display.shading.light = 'STUDIO'
    SCENE.display.shading.show_cavity = True
    SCENE.display.shading.color_type = 'SINGLE'
    SCENE.render.resolution_x = SCENE.render.resolution_y = 512
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    SCENE.collection.objects.link(cam)
    SCENE.camera = cam
    for o in COL.objects:
        o.hide_render = True
    groups = dict(MESHES)
    if 'heli_gear' in MESHES:       # the whole helicopter, coloured by part
        SCENE.display.shading.color_type = 'OBJECT'
        whole = []
        def hinst(name, M, col):
            for o in MESHES[name]:
                c = bpy.data.objects.new(o.name + '_i', o.data); COL.objects.link(c); c.matrix_world = M; c.color = col; whole.append(c)
        I4 = Matrix.Identity(4); dark = (0.07, 0.07, 0.07, 1)
        hinst('heli_body', I4, (0.3, 0.34, 0.22, 1)); hinst('heli_gear', I4, dark); hinst('heli_glass', I4, (0.16, 0.22, 0.27, 1))
        HM = Matrix.Translation((0, 3.32, 0.2)); hinst('heli_hub', HM, dark)
        for i in range(4): hinst('heli_blade', HM @ Matrix.Rotation(0.4 + i * math.pi / 2, 4, 'Y'), dark)
        hinst('heli_trotor', Matrix.Translation((0.25, 3.0, 6.3)) @ Matrix.Rotation(0.5, 4, 'X'), dark)
        hinst('heli_gun', Matrix.Translation((0, 0.8, -3.2)) @ Matrix.Rotation(-0.2, 4, 'X'), dark)
        SCENE.render.resolution_x = SCENE.render.resolution_y = 1100
        for tag, d, c, r in (('front', (-0.75, 0.35, -1.0), (0, 1.8, 0.8), 5.2), ('rear', (0.8, 0.45, 1.0), (0, 1.8, 1.2), 5.2), ('side', (-1.0, 0.08, 0.02), (0, 1.8, 1.2), 5.0), ('nose', (-0.6, 0.3, -1.0), (0, 1.6, -2.0), 2.0), ('top', (-0.3, 1.0, 0.3), (0, 2.0, 0.8), 4.6)):
            for o in COL.objects: o.hide_render = o not in whole
            c = Vector(c); d = Vector(d).normalized()
            cam.location = c + d * r * 2.6
            f = (c - cam.location).normalized(); rt = f.cross(Vector((0, 1, 0))).normalized(); up = rt.cross(f)
            m = Matrix((rt, up, -f)).transposed().to_4x4(); m.translation = cam.location
            cam.matrix_world = m; cam.data.clip_end = 100
            SCENE.render.filepath = os.path.join(PREVIEW, 'heli_whole_' + tag + '.png')
            bpy.ops.render.render(write_still=True)
        for o in whole: bpy.data.objects.remove(o)
        SCENE.display.shading.color_type = 'SINGLE'; SCENE.render.resolution_x = SCENE.render.resolution_y = 512
        if ONLY: groups = {}
    if 'tank_hull' in MESHES:       # the whole tank, coloured by part, turret trained off to one side
        SCENE.display.shading.color_type = 'OBJECT'
        paint, dark, canvas, can = (0.3, 0.34, 0.22, 1), (0.07, 0.07, 0.07, 1), (0.4, 0.36, 0.25, 1), (0.2, 0.24, 0.15, 1)
        whole = []
        def tinst(name, M, col):
            for o in MESHES[name]:
                c = bpy.data.objects.new(o.name + '_i', o.data); COL.objects.link(c); c.matrix_world = M; c.color = col; whole.append(c)
        I4 = Matrix.Identity(4)
        for n, col in (('tank_hull', paint), ('tank_hull_gear', dark), ('tank_hull_stow', canvas), ('tank_lamps', (0.95, 0.9, 0.7, 1)), ('tank_tail', (0.8, 0.1, 0.08, 1))): tinst(n, I4, col)
        TM = Matrix.Translation((0, 1.48, -0.1)) @ Matrix.Rotation(0.35, 4, 'Y')
        for n, col in (('tank_turret', paint), ('tank_turret_gear', dark), ('tank_stow', canvas), ('tank_cans', can)): tinst(n, TM, col)
        GM = TM @ Matrix.Translation((0, 0.4, -1.6))
        tinst('tank_mantlet', GM, paint); tinst('tank_barrel', GM, paint)
        for sx in (-1, 1):
            flip = Matrix.Rotation(sx * math.pi / 2, 4, 'Y')
            for k in range(7):
                Mw = Matrix.Translation((sx * 1.45, 0.38, -2.45 + k * 0.82)) @ flip
                tinst('tank_wheel', Mw @ Matrix.Diagonal((0.66, 0.66, 0.5, 1)), (0.16, 0.17, 0.13, 1)); tinst('tank_tyre', Mw @ Matrix.Diagonal((0.66, 0.66, 0.5, 1)), dark)
            tinst('tank_sprocket', Matrix.Translation((sx * 1.45, 0.7, 3.0)) @ flip @ Matrix.Diagonal((0.68, 0.68, 0.52, 1)), (0.16, 0.16, 0.15, 1))
            tinst('tank_wheel', Matrix.Translation((sx * 1.45, 0.66, -3.0)) @ flip @ Matrix.Diagonal((0.6, 0.6, 0.5, 1)), (0.16, 0.17, 0.13, 1))
            for i in range(38): tinst('tank_link', Matrix.Translation((sx * 1.45, 0.02, -2.9 + i * 0.158)), (0.1, 0.1, 0.09, 1))
            for i in range(38): tinst('tank_link', Matrix.Translation((sx * 1.45, 1.04, -2.9 + i * 0.158)) @ Matrix.Rotation(math.pi, 4, 'Z'), (0.1, 0.1, 0.09, 1))
        SCENE.render.resolution_x = SCENE.render.resolution_y = 1100
        for tag, d, c, r in (('front', (-0.75, 0.4, -1.0), (0, 1.3, 0), 4.6), ('rear', (0.8, 0.5, 1.0), (0, 1.3, 0), 4.6), ('top', (-0.2, 1.0, 0.35), (0, 1.3, 0.3), 4.2), ('side', (-1.0, 0.1, 0.02), (0, 1.2, 0), 4.3), ('roof', (0.5, 0.8, 0.7), (0, 2.2, 0.6), 1.9)):
            for o in COL.objects: o.hide_render = o not in whole
            c = Vector(c); d = Vector(d).normalized()
            cam.location = c + d * r * 2.6
            f = (c - cam.location).normalized(); rt = f.cross(Vector((0, 1, 0))).normalized(); up = rt.cross(f)
            m = Matrix((rt, up, -f)).transposed().to_4x4(); m.translation = cam.location
            cam.matrix_world = m; cam.data.clip_end = 100
            SCENE.render.filepath = os.path.join(PREVIEW, 'tank_whole_' + tag + '.png')
            bpy.ops.render.render(write_still=True)
        for o in whole: bpy.data.objects.remove(o)
        SCENE.display.shading.color_type = 'SINGLE'; SCENE.render.resolution_x = SCENE.render.resolution_y = 512
        if ONLY: groups = {}
    if 'jeep_body' in MESHES:       # the whole vehicle, coloured by part, with its wheels on, from several sides
        SCENE.display.shading.color_type = 'OBJECT'
        tint = {'jeep_body': (0.3, 0.34, 0.22, 1), 'jeep_chassis': (0.06, 0.06, 0.06, 1), 'jeep_seats': (0.4, 0.36, 0.25, 1), 'jeep_glass': (0.25, 0.35, 0.42, 1), 'jeep_kit': (0.2, 0.24, 0.15, 1),
                'jeep_lamps': (0.95, 0.9, 0.7, 1), 'jeep_tail': (0.8, 0.1, 0.08, 1), 'jeep_swheel': (0.05, 0.05, 0.05, 1), 'jeep_mg': (0.08, 0.08, 0.09, 1), 'jeep_mgbox': (0.2, 0.24, 0.15, 1), 'jeep_mgshield': (0.3, 0.34, 0.22, 1)}
        whole = []
        def inst(name, M):
            for o in MESHES[name]:
                c = bpy.data.objects.new(o.name + '_i', o.data); COL.objects.link(c); c.matrix_world = M; c.color = tint.get(name, (0.07, 0.07, 0.07, 1) if name == 'tyre' else (0.2, 0.22, 0.17, 1)); whole.append(c)
        for n in tint:
            if n in ('jeep_swheel', 'jeep_mg', 'jeep_mgbox', 'jeep_mgshield'): continue
            inst(n, Matrix.Identity(4))
        inst('jeep_swheel', Matrix.Translation((-0.45, 1.55, -0.45)) @ Matrix.Rotation(-0.9, 4, 'X'))
        for n in ('jeep_mg', 'jeep_mgbox', 'jeep_mgshield'): inst(n, Matrix.Translation((0, 2.3, 0.25)))
        for sx in (-1, 1):
            for z in (-1.38, 1.35):
                Mw = Matrix.Translation((sx * 0.98, 0.43, z)) @ Matrix.Rotation(sx * math.pi / 2, 4, 'Y')
                inst('tyre', Mw @ Matrix.Diagonal((0.86, 0.86, 0.34, 1))); inst('hub', Mw @ Matrix.Diagonal((0.516, 0.516, 0.333, 1)))
        inst('tyre', Matrix.Translation((0, 1.45, 2.22)) @ Matrix.Diagonal((0.8, 0.8, 0.28, 1)))
        SCENE.render.resolution_x = SCENE.render.resolution_y = 1000
        for tag, d in (('front', (-0.75, 0.4, -1.0)), ('rear', (0.8, 0.45, 1.0)), ('top', (-0.25, 1.0, 0.45)), ('side', (-1.0, 0.12, 0.05)), ('cab', (-0.5, 0.75, 0.9))):
            for o in COL.objects: o.hide_render = o not in whole
            c, r = Vector((0, 1.1, 0)), (1.9 if tag == 'cab' else 2.9)
            d = Vector(d).normalized()
            cam.location = c + d * r * 2.6
            f = (c - cam.location).normalized(); rt = f.cross(Vector((0, 1, 0))).normalized(); up = rt.cross(f)
            m = Matrix((rt, up, -f)).transposed().to_4x4(); m.translation = cam.location
            cam.matrix_world = m; cam.data.clip_end = 100
            SCENE.render.filepath = os.path.join(PREVIEW, 'jeep_whole_' + tag + '.png')
            bpy.ops.render.render(write_still=True)
        for o in whole: bpy.data.objects.remove(o)
        SCENE.display.shading.color_type = 'SINGLE'; SCENE.render.resolution_x = SCENE.render.resolution_y = 512
        if ONLY: groups = {}
    for name, obs in groups.items():
        for o in COL.objects:
            o.hide_render = o not in obs
        pts = [o.matrix_world @ Vector(c) for o in obs for c in o.bound_box]
        lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
        hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
        c, r = (lo + hi) / 2, (hi - lo).length / 2
        # game coords are Y-up: view from front-left-above in that frame
        d = Vector((-0.75, 0.45, -1.0)).normalized()
        cam.location = c + d * r * 2.6
        f = (c - cam.location).normalized()
        rt = f.cross(Vector((0, 1, 0))).normalized()
        up = rt.cross(f)
        m = Matrix((rt, up, -f)).transposed().to_4x4()
        m.translation = cam.location
        cam.matrix_world = m
        cam.data.clip_end = r * 10
        SCENE.render.filepath = os.path.join(PREVIEW, name + '.png')
        bpy.ops.render.render(write_still=True)
    print('previews ->', PREVIEW)
