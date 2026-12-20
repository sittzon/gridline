# Gridline model builder — run with Blender (dev-time only; the game itself has no dependencies):
#
#   blender -b --factory-startup --python tools/blender/build_models.py -- public/models [--preview screenshots/models]
#
# Every mesh is authored procedurally in GAME coordinates (+X right, +Y up, -Z forward, metres) so it
# plugs straight into the joint hierarchy in public/js/models.js. Blender does the heavy lifting:
# bevels, subdivision, solidify, smoothing/split normals and per-vertex ambient-occlusion baking.
# Output: models.bin (interleaved f32 pos3 normal3 ao1 + u16 indices) and models.json (offsets).
import bpy, bmesh, math, json, struct, os, sys, random, re, time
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

BEVEL_SEGS = None   # (set by @chamfered: the bevels of box / plate / cyl made in a builder so marked are one flat step)

def chamfered(fn):
    """a builder whose bevels are chamfers - one flat, hard-edged step that catches the light as a machined or moulded edge
    does - rather than rounded (the held weapons: the user's call, 2026-12-14, rounded edges read as toys)"""
    def run(*a, **k):
        global BEVEL_SEGS
        old = BEVEL_SEGS; BEVEL_SEGS = 1
        try: return fn(*a, **k)
        finally: BEVEL_SEGS = old
    run.__name__ = fn.__name__; run.__doc__ = fn.__doc__
    return run

def box(c, s, bevel=0.0, seg=None, rot=None, fn=None, sharp=35, name='box'):
    """box centred at c with full size s; fn(x,y,z) deforms unit-cube coords (-0.5..0.5) before scaling"""
    if seg is None: seg = BEVEL_SEGS or 2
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

def box_open(c, s, drop, sharp=35, name='box'):
    """box() without the faces whose outward normal is one of `drop` ('+x' '-x' '+y' '-y' '+z' '-z'): sides that lie
    inside or against another piece and are never seen (a track link's pads in its plate), so they cost nothing"""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    xform(bm, lambda x, y, z: (x * s[0], y * s[1], z * s[2]))
    bmesh.ops.translate(bm, verts=bm.verts, vec=Vector(c))
    bm.normal_update()
    ax = {'x': 0, 'y': 1, 'z': 2}
    gone = [f for f in bm.faces if any(f.normal[ax[d[1]]] * (1 if d[0] == '+' else -1) > 0.9 for d in drop)]
    bmesh.ops.delete(bm, geom=gone, context='FACES_ONLY')
    return smooth(obj_from_bm(bm, name), sharp)

def box1(c, s, bevel=0.0, seg=1, rot=None, fn=None, sharp=35, name='box'):
    """box() with a one-step bevel whose normals are hardened: the faces stay flat and the chamfer shades from one
    face's normal to the other's, so it reads as a rounded edge - 44 triangles a box against the two-step bevel's 108
    (a plain one-step chamfer shaded flat showed as a bright strip along every edge)"""
    if bevel <= 0: return box(c, s, 0.0, seg, rot, fn, sharp, name)
    ob = box(c, s, 0.0, seg, rot, fn, None, name)          # fully smooth (no sharp edges): harden sets the normals
    modifier(ob, 'BEVEL', width=bevel, segments=seg, limit_method='ANGLE', angle_limit=math.radians(30), harden_normals=True)
    apply(ob)
    return ob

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
        # the end closed with one polygon of the whole outline (triangulated on export, concave or not); a fan from the
        # centroid folds over itself on a concave outline (the tank hull's T section) and turned its ends inside out
        try:
            bm.faces.new(list(r) if rev else list(reversed(r)))
            return
        except ValueError:
            pass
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
    # a closed loft must face out: recalc can settle on inside-out (it did for the tank hull - every face culled from
    # outside, so it looked like plates were missing front and back); a negative volume says so
    if cap0 and cap1 and closed and bm.calc_volume(signed=True) < 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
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
        modifier(ob, 'BEVEL', width=bevel, segments=BEVEL_SEGS or 2, limit_method='ANGLE', angle_limit=math.radians(40))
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

# Levels of detail: vehicles, weapons and the desert's structures (fort, oil field, radar) also export `<name>_l1` (mid
# distance) and `<name>_l2` (far, and what casts shadows): the same parts welded and decimated. The game picks by
# distance (lm() in models.js; structLod in main.js for the structures).
LOD_PREFIX = ('jeep', 'tank', 'heli', 'boat', 'tyre', 'hub', 'rifle', 'launcher', 'mag', 'gun_', 'att_',
              'fort_', 'derrick', 'oil_tank', 'pumpjack', 'pipe_', 'radar', 'radome',
              'gondola', 'cable_',   # (the cable cars: a cabin ~3k triangles, a pylon's sheaves and crosshead ~1k, drawn to 600 m)
              'apc', 'aa', 'theli', 'emp_', 'plane', 'carrier', 'dam_', 'plant_', 'ref_', 'lp_', 'lr_', 'aw_', 'wt_', 'rt_', 'fw_', 'as_', 'vd_', 'tr_', 'pt_', 'sj_', 'cs_', 'ca_', 'or_', 'bx_', 'yt_', 'hb_', 'hz_', 'ws_', 'hs_', 'lc_', 'bb_', 'kb_', 'at_')   # (the transport plane, the carrier, the dam, the power station, the refinery; the IFV, the mobile AA gun's turret, the transport helicopter, the emplacements)
LOD_RATIO = (0.3, 0.07)
# props too ('wire' builds its own levels; the renderer picks a prop's level by its size on screen, PROP_LOD_PX): seen from an HQ or a hilltop,
# 100-140k of a frame's ~185k prop triangles were wire coils, rubble, wrecks, rocks and crates over 120 m off
LOD_PROPS = {'barrel', 'car_wreck', 'container', 'hedgehog', 'hay', 'well', 'well_wood', 'rock_a', 'rock_b', 'rock_c', 'sign',
             'tpole', 'fence', 'rubble', 'crate', 'sacks', 'log', 'stump', 'fern', 'table', 'chair', 'bed', 'mattress',
             'books', 'stove', 'dresser', 'dresser_ware', 'wardrobe', 'sofa', 'armchair', 'rug_border', 'workbench',
             'workbench_iron', 'picture_frame'}

# Held weapons: their middle level is drawn on every soldier from 9 to 30 m (writeHeldWeapon in models.js; past 30 m
# three boxes, so _l2 is never drawn held), where an 85 cm rifle is 30-90 px long on a desktop and a third of that on a
# phone. At the shared settings the rifle's came to 3394 triangles, 27% of a soldier's whole middle level (9-10k), and
# the magazine had no levels (272 triangles at full detail in every hand). Their own: decimated harder, a looser
# tolerance (~2.5 cm on the rifle: about two pixels at 9 m on a 1080p screen), pieces under ~2 cm left out.
WEAPON_LOD = {'ratio': (0.1, 0.05), 'tol': (0.03, 0.08), 'drop': (0.025, 0.05)}
WEAPON_LODS = {'rifle', 'rifle_poly', 'mag', 'launcher', 'launcher_gear'}
LOD_OVERRIDE = {'hub': {'drop': (0.12, 0.12)},   # (the jeep rim's middle and far levels without their wheel nuts: a few pixels at most past 20 m)
                # (the transport helicopter's skin: at the shared far tolerance, ~0.9 m on a 13 m body, its convex hull passed - a 50-triangle blob over the tail boom)
                'theli_body': {'tol': (0.02, 0.03)}, 'thelib_body': {'tol': (0.02, 0.03)},
                # (the transport's dark fittings spread nose to tail: at the shared far drop, ~0.45 m of its 13 m, the pitot
                # tubes, tail skid and bumper went and the far level's box shrank by a fifth to a third - popping at the switch)
                'theli_gear': {'drop': (0.012, 0.012)}, 'thelib_gear': {'drop': (0.012, 0.012)},
                # (the other side's tank hull: chunky enough for the whole-hull shortcut, and at the shared far tolerance,
                # ~0.56 m on its 8 m, an 18-triangle wedge passed - the wheel bays under the fenders filled in, 55% of the surface)
                'tankb_hull': {'tol': (0.02, 0.03)},
                # (the sights' first-person detail - knurling, ring screws, bezels, the clamp's lever - is 9-16 mm: past
                # 9 m it's a pixel, and at the shared drop it had kept their middle and far levels at 4x the triangles)
                'att_holo': {'drop': (0.1, 0.14)}, 'gun_pistol': {'drop': (0.065, 0.1)}, 'att_scope3': {'drop': (0.07, 0.1)}, 'gun_dmr_scope': {'drop': (0.06, 0.1)},
                # (the shotgun's and launcher's first-person detail - ridges, ribs, knurling, screws, 2-40 mm: the
                # launcher's dark fittings' middle level had gone 293 -> 981 triangles with it)
                'gun_shotgun': {'drop': (0.05, 0.08)}, 'gun_shotgun_poly': {'drop': (0.04, 0.08)}, 'launcher_gear': {'drop': (0.035, 0.07)}}
def lod_param(name, what, k):
    if what in LOD_OVERRIDE.get(name, {}): return LOD_OVERRIDE[name][what][k]
    return WEAPON_LOD[what][k] if name in WEAPON_LODS or name.startswith(('gun_', 'att_')) else {'ratio': LOD_RATIO, 'tol': LOD_TOL, 'drop': LOD_DROP}[what][k]

# The primitive soldier's meshes (writeSoldierMesh in models.js): every soldier is drawn with them until the skinned
# characters have loaded (~2.6 s into the title on an iPhone, the battle already showing) and past 63 soldiers in a
# frame; ~15k triangles each (both legs and arms counted), at any distance, until they had levels (models.js picks
# one by distance, as for the characters). The limbs too: 220-248 triangles each, but four of them were 1928 of the
# far level's 3050, more than a whole far character (2400-2600).
LEGACY_LODS = {'head', 'scarf', 'helmet', 'torso', 'vest', 'boot', 'hand_grip', 'hand_fore', 'thigh', 'shin', 'uarm', 'farm'}

def lod_ratio(name, k, tris):
    """the decimation ratio of a mesh's level k (0: _l1, 1: _l2), or None when it has no levels"""
    if not ((name.startswith(LOD_PREFIX) or name in LOD_PROPS or name in LEGACY_LODS) and name not in ('tank_link', 'heli_blade', 'theli_blade') and not name.endswith(('_marks', '_stamps')) and tris > 150): return None   # (a gun's markings: drawn at full detail only, models.js)
    return max(lod_param(name, 'ratio', k), 16.0 / max(1, tris))

# A level is made piece by piece: the mesh welded, split into its loose pieces, and each decimated on its own, never
# collapsed into its neighbours (decimating the whole mesh at once had torn a third of the 140 meshes with levels into
# shards: wheels, tyres, containers, barrels, pipe fittings; and the far level casts every prop's and vehicle's shadow).
# A piece too small to see at that level is left out; every decimated piece is checked against the original surface
# both ways (LOD_TOL of the whole mesh's size), and if it strays the next ratio up is tried, then its convex hull
# decimated the same way (a wheel, a flange), then the piece's box, then the piece as it is. A chunky mesh that lies
# within that of its own convex hull (a container, a barrel, a tyre: their shaders and the near levels carry the detail)
# is that hull, decimated, whole.
LOD_DROP = (0.012, 0.035)   # a piece smaller than this share of the whole mesh's diagonal is left out of the level
LOD_TOL = (0.02, 0.07)
# decimated whole as before: a fern is spiky anyway, and the most numerous prop (~600k triangles a frame), where piece
# by piece its far level came to 480 triangles against 68
# levels built by hand in place of the generated one: name -> { level k (1 or 2): [objects] }. The fort's stairs' far
# level is their outline, one stepped block (each of their 69 stones had stayed a 12-triangle box of its own: 762)
LOD_BUILT = {}
LOD_WHOLE = {'fern'}     # how far a decimated piece may stray from the original, as a share of the diagonal

def _bvh_err(src, dst, cap=600):
    """the farthest any (sampled) vertex or face centre of src lies from the surface of dst (face centres catch a face
    spanning an opening: a hull over a window)"""
    tree = BVHTree.FromBMesh(dst)
    ps = [v.co.copy() for v in src.verts] + [f.calc_center_median() for f in src.faces]
    if len(ps) > cap: ps = [ps[int(i * len(ps) / cap)] for i in range(cap)]
    far = 0.0
    for p in ps:
        hit = tree.find_nearest(p)
        far = max(far, (hit[0] - p).length if hit[0] is not None else 1e9)
    return far

def _decimate(bm, ratio):
    ob = obj_from_bm(bm.copy(), 'lodp')
    modifier(ob, 'DECIMATE', ratio=ratio, use_collapse_triangulate=True)
    apply(ob)
    out = bmesh.new(); out.from_mesh(ob.data)
    bpy.data.objects.remove(ob)
    return out

def _box_of(bm):
    lo = Vector((min(v.co.x for v in bm.verts), min(v.co.y for v in bm.verts), min(v.co.z for v in bm.verts)))
    hi = Vector((max(v.co.x for v in bm.verts), max(v.co.y for v in bm.verts), max(v.co.z for v in bm.verts)))
    out = bmesh.new(); bmesh.ops.create_cube(out, size=1.0)
    for v in out.verts: v.co = Vector((lo.x + (v.co.x + 0.5) * (hi.x - lo.x), lo.y + (v.co.y + 0.5) * (hi.y - lo.y), lo.z + (v.co.z + 0.5) * (hi.z - lo.z)))
    return out

def _hull_lod(src, ratio, tol, most):
    """src's convex hull decimated as far as it stays within tol of src, if src lies within tol of its hull and the
    result has fewer than `most` triangles; else None"""
    hull = bmesh.new(); hv = [hull.verts.new(v.co) for v in src.verts]
    bmesh.ops.convex_hull(hull, input=hv)
    bmesh.ops.delete(hull, geom=[v for v in hull.verts if not v.link_faces], context='VERTS')
    bmesh.ops.triangulate(hull, faces=hull.faces)
    best = None
    if len(hull.faces) and _bvh_err(src, hull) <= tol:
        r = max(ratio, 12.0 / max(1, len(hull.faces)))
        while r < 1.0 and best is None:
            d = _decimate(hull, r)
            if len(d.faces) and _bvh_err(src, d) <= tol and _bvh_err(d, src) <= tol: best = d
            else: d.free(); r *= 2
        if best is None and _bvh_err(hull, src) <= tol: best = hull.copy()   # (a face of it may span an opening)
    hull.free()
    if best is not None and len(best.faces) >= most: best.free(); best = None
    return best

def lod_object(obs, ratio, k=1, name=''):
    bm = bmesh.new()
    for ob in obs: bm.from_mesh(ob.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    if name in LOD_WHOLE:   # decimated whole, as all meshes were once
        ob = obj_from_bm(bm, 'lod')
        modifier(ob, 'DECIMATE', ratio=ratio, use_collapse_triangulate=True)
        apply(ob)
        return smooth(ob, 42)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bm.faces.index_update(); bm.verts.index_update()
    lo = Vector((min(v.co.x for v in bm.verts), min(v.co.y for v in bm.verts), min(v.co.z for v in bm.verts)))
    hi = Vector((max(v.co.x for v in bm.verts), max(v.co.y for v in bm.verts), max(v.co.z for v in bm.verts)))
    diag = max((hi - lo).length, 1e-4); tol = lod_param(name, 'tol', k) * diag; drop = lod_param(name, 'drop', k) * diag
    # the whole mesh near enough convex and chunky (a container, a barrel, a tyre): its hull. Not a thin one (a rifle's
    # parts, a vehicle's glass or gear): its parts' hulls would be the same wedge, drawn over each other
    chunky = min(hi - lo) >= 0.15 * diag
    whole = _hull_lod(bm, ratio, tol, max(13, int(len(bm.faces) * ratio * 1.5))) if chunky else None
    if whole is not None:
        bm.free()
        return smooth(obj_from_bm(whole, 'lod'), 42)
    # the loose pieces (faces joined through shared vertices)
    seen, pieces = set(), []
    for f0 in bm.faces:
        if f0.index in seen: continue
        stack, faces = [f0], []
        seen.add(f0.index)
        while stack:
            f = stack.pop(); faces.append(f)
            for v in f.verts:
                for g in v.link_faces:
                    if g.index not in seen: seen.add(g.index); stack.append(g)
        pieces.append(faces)
    out = bmesh.new()
    for faces in pieces:
        piece = bmesh.new(); vmap = {}
        for f in faces:
            vs = [vmap.setdefault(v.index, piece.verts.new(v.co)) for v in f.verts]
            try: piece.faces.new(vs)
            except ValueError: pass
        pl = Vector((min(v.co.x for v in piece.verts), min(v.co.y for v in piece.verts), min(v.co.z for v in piece.verts)))
        ph = Vector((max(v.co.x for v in piece.verts), max(v.co.y for v in piece.verts), max(v.co.z for v in piece.verts)))
        if (ph - pl).length < drop: piece.free(); continue
        best, n = None, len(piece.faces)
        if n > 12:
            r = max(ratio, 12.0 / n)
            while r < 0.75 and best is None:
                d = _decimate(piece, r)
                if len(d.faces) and _bvh_err(piece, d) <= tol and _bvh_err(d, piece) <= tol: best = d
                else: d.free(); r *= 2
            if best is None: best = _hull_lod(piece, ratio, tol, n)   # its convex hull, if the piece is near enough convex
            if best is None:
                bx = _box_of(piece)
                if _bvh_err(piece, bx) <= tol and _bvh_err(bx, piece) <= tol: best = bx
                else: bx.free()
        if best is None: best = piece.copy()
        tmp = obj_from_bm(best, 'lodq')     # (best freed by obj_from_bm)
        out.from_mesh(tmp.data); bpy.data.objects.remove(tmp)
        piece.free()
    bm.free()
    if not out.faces:   # (everything too small: the whole mesh's box)
        out.free(); out = bmesh.new(); bmesh.ops.create_cube(out, size=1.0)
        for v in out.verts: v.co = Vector((lo.x + (v.co.x + 0.5) * (hi.x - lo.x), lo.y + (v.co.y + 0.5) * (hi.y - lo.y), lo.z + (v.co.z + 0.5) * (hi.z - lo.z)))
    ob = obj_from_bm(out, 'lod')
    return smooth(ob, 42)

def export():
    os.makedirs(OUT, exist_ok=True)
    blob = bytearray()
    manifest = {}
    total_tris = 0
    todo = []
    for name, obs in MESHES.items():
        todo.append((name, obs))
        tris = sum(len(p.vertices) - 2 for o in obs for p in o.data.polygons)   # (triangles: counting polygons, mostly quads, left meshes of up to ~400 triangles - a tank's road wheels, barrels, the boat's console - without levels)
        if name in SIG_LODS:   # the signature props' levels, built at lower detail (build_signature_levels)
            if tris > 150:
                for k, lobs in enumerate(SIG_LODS[name]):
                    todo.append((f'{name}_l{k + 1}', lobs))
                    if name in AO: AO[f'{name}_l{k + 1}'] = AO[name]
        elif lod_ratio(name, 0, tris):
            print(f'  levels of {name} ({tris} tris)', flush=True)
            for k in range(len(LOD_RATIO)):
                built = LOD_BUILT.get(name, {}).get(k + 1)
                todo.append((f'{name}_l{k + 1}', built if built else [lod_object(obs, lod_ratio(name, k, tris), k, name)]))
                if name in AO: AO[f'{name}_l{k + 1}'] = AO[name]
    for name, obs in todo:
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
def plate(pts, axis, a, b, bevel=0.0, sharp=35, name='plate'):
    """flat outline extruded into a panel. axis 'x': pts are (z, y) and the panel spans x = a..b; 'z': (x, y); 'y': (x, z)"""
    P = (lambda u, v, w: (w, v, u)) if axis == 'x' else (lambda u, v, w: (u, v, w)) if axis == 'z' else (lambda u, v, w: (u, w, v))
    keep = []   # (an outline point within 5 mm of the one before - an arc ending at a corner already given - only makes slivers)
    for p in pts:
        if not keep or abs(p[0] - keep[-1][0]) + abs(p[1] - keep[-1][1]) > 0.005: keep.append(p)
    while len(keep) > 3 and abs(keep[0][0] - keep[-1][0]) + abs(keep[0][1] - keep[-1][1]) <= 0.005: keep.pop()
    pts = keep
    bm = bmesh.new()
    lo = [bm.verts.new(P(u, v, a)) for u, v in pts]; hi = [bm.verts.new(P(u, v, b)) for u, v in pts]
    n = len(pts)
    bm.faces.new(lo); bm.faces.new(list(reversed(hi)))
    for i in range(n): bm.faces.new((lo[i], hi[i], hi[(i + 1) % n], lo[(i + 1) % n]))
    bm.normal_update()   # (a new face's normal is zero: triangulate then projects a concave outline wrongly, filling the jeep's door opening and wheel arch)
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    ob = obj_from_bm(bm, name)
    if bevel > 0:
        modifier(ob, 'BEVEL', width=bevel, segments=BEVEL_SEGS or 2, limit_method='ANGLE', angle_limit=math.radians(30)); apply(ob)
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

# a face's frame for stamp(): its columns the text's reading way, its up and the face's outward normal
LEFT = Matrix(((0, 0, -1), (0, 1, 0), (1, 0, 0)))          # a left side (-X out), read with the muzzle (-Z) to the left
TOP = Matrix(((1, 0, 0), (0, 0, 1), (0, -1, 0)))           # a top face (+Y out), upright to the shooter behind it (its top toward the muzzle)
def tube_face(a, read=(0, 0, -1)):
    """the frame on a tube along Z at angle a (radians from +X): the text read along `read`, its normal out"""
    n = Vector((math.cos(a), math.sin(a), 0)); x = Vector(read); y = n.cross(x)
    return Matrix(((x[0], y[0], n[0]), (x[1], y[1], n[1]), (x[2], y[2], n[2])))

def stamp(text, size, c, frame, depth=0.00024, res=1):
    """a line of text raised `depth` out of a face (most of it proud, a little sunk so no gap shows): the maker's
    stamps, serials and selector marks (polish plan 2a). c: the line's middle on the face; frame: LEFT or tube_face's.
    The build's own font, its curves at `res` steps a segment (glyphs 2-6 mm across: a handful of steps is enough)"""
    cu = bpy.data.curves.new('stamp', 'FONT'); cu.body = text; cu.size = size; cu.align_x = 'CENTER'; cu.align_y = 'CENTER'
    cu.resolution_u = res; cu.extrude = depth / 2
    tmp = bpy.data.objects.new('stamp', cu); COL.objects.link(tmp)
    me = bpy.data.meshes.new_from_object(tmp.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    bpy.data.objects.remove(tmp); bpy.data.curves.remove(cu)
    me.transform(Matrix.Translation(Vector(c)) @ frame.to_4x4() @ Matrix.Translation((0, 0, depth * 0.3)))
    ob = bpy.data.objects.new('stamp', me); COL.objects.link(ob)
    return smooth(ob, 35)

def ar_marks(name, model, cal, serial, auto=True, gaps=(), skip=lambda z: False):
    """an AR-receiver gun's markings on its lower's left side (x = -0.023): the maker's roll stamp and model ahead of the
    selector and the serial under them (<name>_stamps: a stamp cuts through the black finish, so models.js draws them
    as bare steel - raised in the receiver's own black they didn't show at all), the selector's SAFE / SEMI / AUTO
    paint-filled round its pivot (<name>_marks, drawn light); both only at full detail, sized to read in first person"""
    part(name + '_stamps', stamp('HALDEN ARMS', 0.0032, (-0.023, -0.009, -0.052), LEFT), stamp(f'{model}  CAL {cal}', 0.0026, (-0.023, -0.019, -0.052), LEFT),
         stamp(f'SN {serial}', 0.0024, (-0.023, -0.028, -0.052), LEFT))
    part(name + '_marks', stamp('SAFE', 0.0026, (-0.023, -0.0015, 0.075), LEFT), stamp('SEMI' if auto else 'FIRE', 0.0026, (-0.023, -0.0115, 0.074), LEFT))
    if auto: part(name + '_marks', stamp('AUTO', 0.0026, (-0.023, -0.0195, 0.05), LEFT))
    # the top rail's numbers, paint-filled on its teeth's tops down their left half, every other tooth numbered from the
    # rear (gaps: the teeth's z, rear first; skip: where something sits on the rail) - in plain view in first person,
    # where the receiver's sides aren't (in the slots between, the teeth hid them from the eye behind)
    for n, z in enumerate(gaps, 1):
        if n % 2 == 0 and not skip(z): part(name + '_marks', stamp(str(n), 0.0024, (-0.0056, 0.0605, z), TOP))

@chamfered
def build_rifle():
    """AR-7 carbine (gun space: bore along -Z at y = 0.012, muzzle at z = -0.64). The game needs: the sight line at
    (0, 0.083, -0.03) (the optic, an attachment: build_attachments; the reticle is drawn in its window), the pistol grip at (0, -0.06, 0.07), the support
    hand under the handguard at z = -0.3, the magazine well at (0, -0.08, -0.068), the butt at z = 0.34.
    Three meshes by finish: rifle (black metal), rifle_steel (bare steel), rifle_poly (furniture)."""
    m, st, p = [], [], []
    # receivers
    m.append(box((0, 0.026, -0.03), (0.05, 0.048, 0.25), 0.005))                           # upper
    m.append(box((0, -0.016, 0.005), (0.046, 0.054, 0.2), 0.005))                          # lower
    m.append(box((0, -0.06, -0.066), (0.036, 0.05, 0.08), 0.004, fn=lambda x, y, z: (x * (1 + 0.12 * (0.5 - y) * 0.6), y, z * (1 + 0.1 * (0.5 - y) * 0.5))))   # flared magazine well
    m.append(bent([(0, -0.043, 0.062), (0, -0.068, 0.05), (0, -0.07, -0.015), (0, -0.046, -0.026)], 0.0042, 6, 0.012))       # trigger guard
    st.append(bent([(0, -0.043, 0.03), (0, -0.056, 0.027), (0, -0.064, 0.02)], 0.003, 5, 0.006))                              # trigger
    m.append(box((0.027, 0.03, -0.035), (0.004, 0.026, 0.075), 0.001)); st.append(box((0.0262, 0.03, -0.035), (0.003, 0.02, 0.066), 0.0))   # ejection port, bolt carrier showing
    m.append(box((0.03, 0.012, -0.035), (0.003, 0.022, 0.07), 0.001, rot=rot_z(0.5)))                                         # dust cover, open
    m.append(plate([(0.005, 0.018), (0.03, 0.03), (0.03, 0.04), (0.005, 0.045)], 'x', 0.025, 0.034, 0.002))                   # brass deflector
    m.append(cyl((0.024, 0.034, 0.05), (0.036, 0.034, 0.05), 0.008, 0.007, 10)); m.append(cyl((0.036, 0.034, 0.05), (0.04, 0.034, 0.05), 0.01, None, 10))   # forward assist
    m.append(box((0, 0.042, 0.1), (0.052, 0.012, 0.022), 0.003)); m.append(box((-0.03, 0.042, 0.104), (0.012, 0.01, 0.012), 0.002))                       # charging handle and latch
    m.append(box((-0.0245, -0.006, 0.045), (0.004, 0.006, 0.026), 0.001, rot=rot_x(0.5))); st.append(cyl((-0.023, -0.004, 0.055), (-0.027, -0.004, 0.055), 0.006, None, 8))   # selector
    m.append(box((-0.0245, 0.004, -0.02), (0.004, 0.03, 0.014), 0.001)); m.append(cyl((0.023, -0.012, -0.03), (0.028, -0.012, -0.03), 0.006, None, 8))                       # bolt catch, magazine release
    for z in (0.085, -0.085):
        for sx in (-1, 1): st.append(cyl((sx * 0.022, -0.012, z), (sx * 0.0245, -0.012, z), 0.0045, None, 8))                 # take-down pins
    m.append(cyl((0, 0.004, 0.07), (0, 0.004, 0.21), 0.0145, None, 14)); m.append(cyl((0, 0.004, 0.103), (0, 0.004, 0.113), 0.019, None, 12, 40, 0.002))     # buffer tube, castle nut
    m.append(box((0, -0.004, 0.102), (0.03, 0.036, 0.004), 0.001)); m.append(cyl((-0.014, 0.004, 0.1), (-0.024, 0.004, 0.1), 0.006, None, 8))                # end plate with a sling socket
    for i in range(6): m.append(box((0, -0.0115, 0.125 + i * 0.014), (0.008, 0.004, 0.007)))                                  # stock position notches
    upper_detail(m, st)
    knurl(m, (0, 0.004, 0.108), 'z', 0.0192, 0.008, 8, 0.0035)                                                       # the castle nut's lugs
    # barrel, gas system, muzzle brake
    st.append(cyl((0, 0.012, -0.13), (0, 0.012, -0.59), 0.0092, None, 12)); st.append(cyl((0, 0.012, -0.13), (0, 0.012, -0.2), 0.0125, 0.0105, 12))
    m.append(box((0, 0.028, -0.42), (0.026, 0.028, 0.03), 0.004)); st.append(cyl((0, 0.036, -0.16), (0, 0.036, -0.41), 0.0032, None, 6))                    # gas block and tube
    m.append(cyl((0, 0.012, -0.578), (0, 0.012, -0.64), 0.0135, None, 12, 40, 0.002)); st.append(cyl((0, 0.012, -0.574), (0, 0.012, -0.58), 0.012, None, 10))
    for z in (-0.596, -0.612, -0.628):
        for sx in (-1, 1): m.append(box((sx * 0.0125, 0.012, z), (0.004, 0.012, 0.007)))                                      # brake ports (dark insets)
    # free-float handguard: an open cage of rails and rings round the barrel
    for k in range(8):
        a = k * math.pi / 4 + math.pi / 8
        cx, cy = math.cos(a) * 0.0255, 0.012 + math.sin(a) * 0.0255
        m.append(box((cx, cy, -0.3), (0.012, 0.004, 0.3), 0.001, rot=rot_z(a + math.pi / 2)))
    for z in (-0.152, -0.225, -0.3, -0.375, -0.448):
        m.append(at(torus((0, 0, 0), 0.0265, 0.004, 16, 4), Matrix.Translation((0, 0.012, z))))
    m.append(cyl((0, 0.012, -0.13), (0, 0.012, -0.152), 0.03, 0.028, 16, 40, 0.002))                                          # barrel nut
    # top rail the whole length, folded back-up sights
    m.append(box((0, 0.053, -0.16), (0.022, 0.007, 0.58), 0.001))
    for i in range(48):
        z = 0.115 - i * 0.012
        if -0.066 < z < 0.008: continue                     # under the sight
        m.append(box((0, 0.0585, z), (0.022, 0.004, 0.0055), 0.0007, 1))
    m.append(box((0, 0.064, 0.085), (0.02, 0.008, 0.04), 0.002)); m.append(box((0, 0.068, 0.07), (0.016, 0.005, 0.03), 0.001))          # rear sight, folded
    m.append(box((0, 0.064, -0.41), (0.02, 0.008, 0.04), 0.002)); m.append(box((0, 0.068, -0.395), (0.006, 0.005, 0.03), 0.001))        # front sight, folded
    # (the sight is an attachment of its own: att_holo, build_attachments)
    # aiming module ahead of the sight, weapon light on the right with its lens, pressure switch cable
    # (nothing ahead of the sight may stand above y = 0.07: the window's sill is at 0.072; the module sits on the left of the guard)
    m.append(box((-0.046, 0.016, -0.33), (0.026, 0.04, 0.075), 0.005)); st.append(cyl((-0.046, 0.026, -0.3675), (-0.046, 0.026, -0.371), 0.006, None, 8)); st.append(cyl((-0.046, 0.008, -0.3675), (-0.046, 0.008, -0.371), 0.0045, None, 8))
    m.append(cyl((0.041, 0.022, -0.3), (0.041, 0.022, -0.4), 0.0115, None, 12, 40, 0.002)); m.append(cyl((0.041, 0.022, -0.4), (0.041, 0.022, -0.425), 0.0145, None, 12, 40, 0.002))
    st.append(cyl((0.041, 0.022, -0.425), (0.041, 0.022, -0.427), 0.012, None, 12)); m.append(box((0.034, 0.022, -0.34), (0.012, 0.016, 0.03), 0.003))
    m.append(tube([(0.045, 0.03, -0.3), (0.04, 0.045, -0.26), (0.012, 0.06, -0.24), (0.0, 0.061, -0.2)], 0.0022, 4)); m.append(box((0, 0.063, -0.18), (0.016, 0.005, 0.05), 0.002))
    ar_marks('rifle', 'AR-7', '5.56', '041729', gaps=[0.115 - i * 0.012 for i in range(48)], skip=lambda z: z > 0.062 or -0.072 < z < 0.014 or z < -0.375)
    part('rifle', *m); AO['rifle'] = (0.03, 0.65)
    part('rifle_steel', *st); AO['rifle_steel'] = (0.02, 0.5)
    # furniture: skeleton stock with a ribbed butt pad and cheek rest, raked grip, hand stop under the guard
    # (the stock and its cheek riser are what's nearest the eye in first person, filling the bottom right: faceted and
    # chamfered, a riser of facets on a seam strip, its pad, side panels, cross screws and buttons, the stock's panels,
    # a sling cup, a collar round the buffer tube - all in the stock's mesh, so the metal's box stays the receiver's)
    stock = plate([(0.165, 0.03), (0.165, -0.012), (0.2, -0.03), (0.215, -0.07), (0.335, -0.078), (0.335, 0.032), (0.21, 0.032)], 'x', -0.021, 0.021, 0.004)
    p.append(stock)
    p.append(box((0, -0.024, 0.34), (0.047, 0.116, 0.012), 0.004))
    for i in range(7): p.append(box((0, -0.072 + i * 0.016, 0.3465), (0.047, 0.006, 0.004), 0.001))
    p.append(box((0, 0.0335, 0.252), (0.036, 0.004, 0.13), 0.001))                                                    # the riser's seam strip on the stock
    riser = [(0.317, 0.034), (0.317, 0.05), (0.309, 0.0555), (0.222, 0.0555), (0.196, 0.047), (0.188, 0.034)]           # its side profile (z, y): sloping front
    p.append(plate(riser, 'x', -0.0165, 0.0165, 0.003))
    for sx in (-1, 1):                                                                                                # its top's side facets
        p.append(box((sx * 0.0142, 0.0538, 0.266), (0.004, 0.004, 0.082), 0.0008, rot=rot_z(sx * 0.6)))
    p.append(box((0, 0.0562, 0.266), (0.019, 0.0016, 0.074), 0.0007))                                                 # the pad on top
    for i in range(9): p.append(box((0, 0.0574, 0.232 + i * 0.0085), (0.016, 0.0008, 0.0022), 0.0, 1))              # its grip ridges
    for sx in (-1, 1):
        p.append(box((sx * 0.0172, 0.044, 0.262), (0.0018, 0.012, 0.07), 0.0006))                                    # side panels on the riser
        p.append(box((sx * 0.0172, 0.0395, 0.209), (0.0018, 0.005, 0.016), 0.0005))                                  # height buttons, ahead of them
        for z in (0.214, 0.304):                                                                                      # cross screws: head and hex socket's rim
            p.append(cyl((sx * 0.0158, 0.04, z), (sx * 0.0178, 0.04, z), 0.0029, None, 12, 40, 0.0005))
            p.append(cyl((sx * 0.0177, 0.04, z), (sx * 0.0181, 0.04, z), 0.0016, None, 6))
        p.append(box((sx * 0.0215, -0.03, 0.28), (0.003, 0.05, 0.07), 0.001))                                       # the stock's side panels
        p.append(box((sx * 0.0215, 0.012, 0.29), (0.003, 0.012, 0.05), 0.0008))                                      # and its upper ones under the riser
    p.append(box((0, 0.0415, 0.1925), (0.012, 0.007, 0.005), 0.0012, rot=rot_x(-0.55)))                              # the riser's release button, on its sloping front
    p.append(box((0, -0.02, 0.215), (0.046, 0.018, 0.035), 0.004))                                                    # the adjustment lever
    p.append(cyl((0, 0.004, 0.163), (0, 0.004, 0.18), 0.0195, None, 16, 40, 0.0012))                                  # the stock's collar round the buffer tube
    p.append(cyl((-0.0205, -0.05, 0.312), (-0.0232, -0.05, 0.312), 0.0078, None, 16, 40, 0.0006))                     # a QD sling cup on the left
    p.append(at(torus((0, 0, 0), 0.0058, 0.0014, 16, 4), Matrix.Translation((-0.0238, -0.05, 0.312)) @ Matrix.Rotation(math.pi / 2, 4, 'Y')))
    grip = plate([(0.052, -0.04), (0.094, -0.04), (0.118, -0.132), (0.08, -0.14), (0.062, -0.09)], 'x', -0.015, 0.015, 0.006)
    p.append(grip)
    for i in range(5): p.append(box((0, -0.066 - i * 0.014, 0.084 + i * 0.0045), (0.033, 0.004, 0.03), 0.001, rot=rot_x(-0.26)))       # grip ribs
    p.append(plate([(-0.34, -0.014), (-0.372, -0.014), (-0.384, -0.048), (-0.364, -0.052)], 'x', -0.011, 0.011, 0.004))               # hand stop
    for k in (1, 3):                                         # rail covers left and right of the guard
        a = k * math.pi / 2 + math.pi / 2
        for z in (-0.19, -0.265):
            p.append(box((math.cos(a) * 0.031, 0.012 + math.sin(a) * 0.031, z), (0.02, 0.005, 0.06), 0.002, rot=rot_z(a + math.pi / 2)))
    part('rifle_poly', *p); AO['rifle_poly'] = (0.03, 0.6)
    # curved polymer magazine in its own joint space (top at y = 0): body with ribs, base pad, the top round
    path = [(0, 0.01, 0.0), (0, -0.05, -0.006), (0, -0.11, -0.018), (0, -0.165, -0.036)]
    mg = [loft([ring(c, 0.013, 0.032, 4.0, 12, 'y') for c in path], True, True, sharp=40), box((0, -0.176, -0.04), (0.032, 0.018, 0.074), 0.005, rot=rot_x(0.3))]
    for sx in (-1, 1):
        for i in range(3): mg.append(box((sx * 0.0135, -0.045 - i * 0.04, -0.005 - i * 0.008), (0.002, 0.026, 0.045), 0.0, rot=rot_x(0.12 + i * 0.06)))
    part('mag', *mg); AO['mag'] = (0.02, 0.5)
    part('mag_round', cyl((0, 0.014, 0.022), (0, 0.014, -0.012), 0.0048, None, 8), cyl((0, 0.014, -0.012), (0, 0.014, -0.03), 0.0048, 0.0012, 8))

def ar_receiver(m, st):
    """the AR-7's upper and lower receiver, trigger group and buffer tube (build_rifle's, the same anchors: the pistol
    grip at (0, -0.06, 0.07), the magazine well at (0, -0.08, -0.068), the bore at y = 0.012)"""
    # receivers
    m.append(box((0, 0.026, -0.03), (0.05, 0.048, 0.25), 0.005))                           # upper
    m.append(box((0, -0.016, 0.005), (0.046, 0.054, 0.2), 0.005))                          # lower
    m.append(box((0, -0.06, -0.066), (0.036, 0.05, 0.08), 0.004, fn=lambda x, y, z: (x * (1 + 0.12 * (0.5 - y) * 0.6), y, z * (1 + 0.1 * (0.5 - y) * 0.5))))   # flared magazine well
    m.append(bent([(0, -0.043, 0.062), (0, -0.068, 0.05), (0, -0.07, -0.015), (0, -0.046, -0.026)], 0.0042, 6, 0.012))       # trigger guard
    st.append(bent([(0, -0.043, 0.03), (0, -0.056, 0.027), (0, -0.064, 0.02)], 0.003, 5, 0.006))                              # trigger
    m.append(box((0.027, 0.03, -0.035), (0.004, 0.026, 0.075), 0.001)); st.append(box((0.0262, 0.03, -0.035), (0.003, 0.02, 0.066), 0.0))   # ejection port, bolt carrier showing
    m.append(box((0.03, 0.012, -0.035), (0.003, 0.022, 0.07), 0.001, rot=rot_z(0.5)))                                         # dust cover, open
    m.append(plate([(0.005, 0.018), (0.03, 0.03), (0.03, 0.04), (0.005, 0.045)], 'x', 0.025, 0.034, 0.002))                   # brass deflector
    m.append(cyl((0.024, 0.034, 0.05), (0.036, 0.034, 0.05), 0.008, 0.007, 10)); m.append(cyl((0.036, 0.034, 0.05), (0.04, 0.034, 0.05), 0.01, None, 10))   # forward assist
    m.append(box((0, 0.042, 0.1), (0.052, 0.012, 0.022), 0.003)); m.append(box((-0.03, 0.042, 0.104), (0.012, 0.01, 0.012), 0.002))                       # charging handle and latch
    m.append(box((-0.0245, -0.006, 0.045), (0.004, 0.006, 0.026), 0.001, rot=rot_x(0.5))); st.append(cyl((-0.023, -0.004, 0.055), (-0.027, -0.004, 0.055), 0.006, None, 8))   # selector
    m.append(box((-0.0245, 0.004, -0.02), (0.004, 0.03, 0.014), 0.001)); m.append(cyl((0.023, -0.012, -0.03), (0.028, -0.012, -0.03), 0.006, None, 8))                       # bolt catch, magazine release
    for z in (0.085, -0.085):
        for sx in (-1, 1): st.append(cyl((sx * 0.022, -0.012, z), (sx * 0.0245, -0.012, z), 0.0045, None, 8))                 # take-down pins
    m.append(cyl((0, 0.004, 0.07), (0, 0.004, 0.21), 0.0145, None, 14)); m.append(cyl((0, 0.004, 0.103), (0, 0.004, 0.113), 0.019, None, 12, 40, 0.002))     # buffer tube, castle nut
    m.append(box((0, -0.004, 0.102), (0.03, 0.036, 0.004), 0.001)); m.append(cyl((-0.014, 0.004, 0.1), (-0.024, 0.004, 0.1), 0.006, None, 8))                # end plate with a sling socket
    for i in range(6): m.append(box((0, -0.0115, 0.125 + i * 0.014), (0.008, 0.004, 0.007)))                                  # stock position notches
    upper_detail(m, st)
    knurl(m, (0, 0.004, 0.108), 'z', 0.0192, 0.008, 8, 0.0035)                                                       # the castle nut's lugs
    # barrel, gas system, muzzle brake

def upper_detail(m, st):
    """what first person sees of the upper receiver past its blocks (build_rifle and ar_receiver): the charging handle's
    latches both sides with grip ridges, the rail's left edge marked every other slot, a relief panel down the upper's
    left side, the bolt catch's pin"""
    for sx in (-1, 1):
        if sx > 0: m.append(box((0.03, 0.042, 0.104), (0.012, 0.01, 0.012), 0.002))                                    # the right latch (ambidextrous)
        for i in range(3): m.append(box((sx * 0.031, 0.0475, 0.1 + i * 0.0038), (0.01, 0.0016, 0.0016), 0.0004, 1))      # its ridges
    m.append(box((0, 0.0475, 0.108), (0.03, 0.0016, 0.004), 0.0005, 1))                                                # the handle's rear lip
    for i in range(0, 48, 2):
        z = 0.115 - i * 0.012
        if -0.072 < z < 0.014 or z < -0.15: continue
        m.append(box((-0.0116, 0.0552, z + 0.006), (0.0012, 0.0024, 0.0014), 0.0, 1))                                  # rail marks, every other slot
    m.append(box((-0.0256, 0.024, -0.075), (0.0016, 0.024, 0.13), 0.0006, 1))                                          # relief panel, upper's left
    st.append(cyl((-0.0262, 0.012, -0.013), (-0.0272, 0.012, -0.013), 0.0022, None, 8))                                # bolt catch roll pin

def knurl(lst, c, axis, r, length, n, w=0.0016):
    """n ribs of w x w round an axis ('x', 'y' or 'z') through c at radius r, each length long: a knurled ring or cap"""
    for k in range(n):
        a = k * math.tau / n; u, v = math.cos(a) * r, math.sin(a) * r
        if axis == 'z': lst.append(box((c[0] + u, c[1] + v, c[2]), (w, w, length), 0.0, 1, rot=rot_z(a)))
        elif axis == 'y': lst.append(box((c[0] + u, c[1], c[2] + v), (w, length, w), 0.0, 1, rot=rot_y(-a)))
        else: lst.append(box((c[0], c[1] + v, c[2] + u), (length, w, w), 0.0, 1, rot=rot_x(-a)))

def scope_detail(sc, eye_z, eye_r, power_z, tube_r, turret_top, turret_z, turret_r, rings, ring_r, windage=None):
    """what first person sees of a scope from behind: the eyepiece's knurled focus ring, the magnification ring with its
    throw lever, knurled turret caps, the rings' cap screws"""
    sc.append(cyl((0, 0.083, eye_z + 0.006), (0, 0.083, eye_z - 0.006), eye_r, None, 24, 40, 0.0006))             # the eyepiece's focus ring
    knurl(sc, (0, 0.083, eye_z), 'z', eye_r, 0.0095, 30, 0.0012)
    sc.append(cyl((0, 0.083, power_z + 0.006), (0, 0.083, power_z - 0.006), tube_r + 0.002, None, 18, 40, 0.001))     # magnification ring
    knurl(sc, (0, 0.083, power_z), 'z', tube_r + 0.0022, 0.008, 18)
    a = 0.85; sc.append(box((math.sin(a) * (tube_r + 0.0058), 0.083 + math.cos(a) * (tube_r + 0.0058), power_z), (0.004, 0.008, 0.005), 0.001, 1, rot=rot_z(-a)))   # throw lever
    knurl(sc, (0, turret_top - 0.004, turret_z), 'y', turret_r + 0.0002, 0.007, 16)
    sc.append(box((0, turret_top + 0.0003, turret_z + turret_r * 0.6), (0.0012, 0.0008, turret_r * 0.7), 0.0, 1))    # its zero line
    if windage: knurl(sc, (windage - 0.004, 0.083, turret_z), 'x', turret_r + 0.0002, 0.007, 16)
    for z in rings:
        for a in (0.8, -0.8):                                                                                       # cap screws, upper left and right
            d = Vector((math.sin(a), math.cos(a), 0))
            sc.append(cyl(Vector((0, 0.083, z)) + d * (ring_r - 0.0008), Vector((0, 0.083, z)) + d * (ring_r + 0.0011), 0.0028, None, 10))

def holo_sight(m):
    """the AR-7's holographic sight: its open window centred on (0, 0.083, -0.03), where the reticle is drawn (open x
    +-0.0165, y 0.074..0.1005 inside the bezels); hood, base with a QD clamp on the left and a battery cap on the right,
    the controls on a housing at its back"""
    m.append(box((0, 0.064, -0.03), (0.036, 0.016, 0.078), 0.004))                                                   # body under the window
    m.append(box((0, 0.064, 0.0155), (0.032, 0.014, 0.015), 0.002))                                                   # control housing at its back
    for x in (-0.009, 0.0, 0.009): m.append(box((x, 0.0645, 0.0235), (0.0065, 0.0065, 0.002), 0.0009, 1))             # its three buttons
    m.append(box((0, 0.0715, 0.0155), (0.034, 0.002, 0.016), 0.0006, 1))                                              # a guard ridge over them
    m.append(box((0, 0.106, -0.03), (0.048, 0.007, 0.072), 0.003))                                                    # hood
    for k in range(-2, 3): m.append(box((0, 0.1101, -0.03 + k * 0.012), (0.038, 0.0016, 0.004), 0.0005, 1))          # its grip ridges
    for sx in (-1, 1):
        m.append(box((sx * 0.0215, 0.084, -0.03), (0.006, 0.044, 0.072), 0.002))                                       # window posts
        m.append(plate([(-0.065, 0.072), (-0.065, 0.108), (-0.094, 0.072)], 'x', sx * 0.0185, sx * 0.0245, 0.001))      # hood wings forward
        for z in (0.006, -0.066):                                                                                     # window bezels, back and front
            m.append(box((sx * 0.0175, 0.08725, z), (0.002, 0.0305, 0.003), 0.0, 1))
    for z in (0.006, -0.066):
        m.append(box((0, 0.1015, z), (0.037, 0.002, 0.003), 0.0, 1)); m.append(box((0, 0.073, z), (0.037, 0.002, 0.003), 0.0, 1))
    m.append(cyl((0.02, 0.066, 0.012), (0.034, 0.066, 0.012), 0.009, None, 12))                                       # battery cap
    for k in range(14):
        a = k * math.tau / 14
        m.append(box((0.029, 0.066 + math.sin(a) * 0.0092, 0.012 + math.cos(a) * 0.0092), (0.009, 0.0016, 0.0016), 0.0, 1, rot=rot_x(-a)))   # its knurl
    m.append(box((-0.0165, 0.0555, -0.03), (0.007, 0.01, 0.034), 0.0015))                                             # clamp jaw on the rail's edge
    m.append(cyl((-0.0198, 0.0545, -0.042), (-0.0222, 0.0545, -0.042), 0.0042, None, 6))                               # cross-bolt's nut
    m.append(cyl((-0.0175, 0.0635, -0.018), (-0.0215, 0.0635, -0.018), 0.0038, None, 10))                              # QD lever's pivot on the body
    m.append(box((-0.0205, 0.0635, -0.031), (0.003, 0.006, 0.026), 0.001, 1))                                          # the lever, shut along it
    m.append(box((-0.0215, 0.0632, -0.045), (0.0045, 0.0085, 0.005), 0.0015))                                         # its thumb tab

def rail(m, z0, z1, y=0.053):
    """a top rail from z0 (rear) to z1 (front), slotted except under the sight"""
    m.append(box((0, y, (z0 + z1) / 2), (0.022, 0.007, z0 - z1), 0.001))
    z = z0 - 0.006
    while z > z1 + 0.006:
        if not (-0.066 < z < 0.008): m.append(box((0, y + 0.0055, z), (0.022, 0.004, 0.0055), 0.0007, 1))
        z -= 0.012

def pistol_grip(p):
    p.append(plate([(0.052, -0.04), (0.094, -0.04), (0.118, -0.132), (0.08, -0.14), (0.062, -0.09)], 'x', -0.015, 0.015, 0.006))
    for i in range(5): p.append(box((0, -0.066 - i * 0.014, 0.084 + i * 0.0045), (0.033, 0.004, 0.03), 0.001, rot=rot_x(-0.26)))

def straight_mag(name, h, w, d, ribs=2, rake=0.0):
    """a straight box magazine in its joint space (top at y = 0): body, base pad, ribs, the top round"""
    mg = [box((0, -h / 2 + 0.008, -rake / 2), (w, h, d), 0.003, fn=lambda x, y, z: (x, y, z + rake * (0.5 - y) / d * 0.0)),
          box((0, -h + 0.002, -rake), (w + 0.006, 0.014, d + 0.01), 0.004)]
    for sx in (-1, 1):
        for i in range(ribs): mg.append(box((sx * (w / 2 + 0.0005), -0.03 - i * (h - 0.05) / max(1, ribs), 0), (0.002, 0.02, d * 0.7), 0.0))
    mg.append(cyl((0, 0.014, d * 0.35), (0, 0.014, -d * 0.4), 0.0045, None, 8))
    part(name, *mg); AO[name] = (0.02, 0.5)

@chamfered
def build_primaries():
    """The loadouts' primaries (shared/constants.js PRIMARIES), each on the AR-7's receiver so the game's anchors hold:
    pistol grip (0, -0.06, 0.07), magazine well (0, -0.08, -0.068), sight line y = 0.083 at z = -0.03 (a holographic
    sight there, or the DMR's scope on that axis), bore along -Z at y = 0.012. Meshes gun_<id> (black metal),
    gun_<id>_steel, gun_<id>_poly (furniture) and gun_<id>_mag (its magazine in joint space, top at y = 0); the support
    hand's place is in PRIMARIES' fore (z)."""
    # ---- C-5 carbine: 11.5" barrel, short rail handguard, collapsible stock, A2 flash hider; muzzle at z = -0.5
    m, st, p = [], [], []
    ar_receiver(m, st); rail(m, 0.115, -0.33)
    st.append(cyl((0, 0.012, -0.13), (0, 0.012, -0.46), 0.0092, None, 12))
    m.append(cyl((0, 0.012, -0.13), (0, 0.012, -0.152), 0.03, 0.028, 16, 40, 0.002))
    m.append(box((0, 0.012, -0.25), (0.054, 0.056, 0.2), 0.008, fn=lambda x, y, z: (x * (1 - 0.06 * (y + 0.5)), y, z)))    # quad-rail guard
    for k in range(4):
        a = k * math.pi / 2
        m.append(box((math.cos(a) * 0.031, 0.012 + math.sin(a) * 0.031, -0.25), (0.016, 0.005, 0.2), 0.001, rot=rot_z(a + math.pi / 2)))
    m.append(box((0, 0.034, -0.37), (0.024, 0.022, 0.026), 0.003))                                                    # gas block
    m.append(cyl((0, 0.012, -0.46), (0, 0.012, -0.5), 0.0115, None, 10, 40, 0.002))                                   # flash hider
    for i in range(5):
        a = i * math.tau / 5
        m.append(box((math.cos(a) * 0.0105, 0.012 + math.sin(a) * 0.0105, -0.488), (0.004, 0.004, 0.022), 0.0, rot=rot_z(a)))
    p.append(plate([(0.14, 0.03), (0.14, -0.01), (0.3, -0.052), (0.3, 0.03)], 'x', -0.02, 0.02, 0.005))               # collapsible stock
    p.append(box((0, -0.012, 0.302), (0.044, 0.09, 0.014), 0.004))
    p.append(box((0, -0.03, -0.27), (0.032, 0.05, 0.03), 0.006))                                                     # angled foregrip stub
    pistol_grip(p)
    ar_marks('gun_carbine', 'C-5', '5.56', '118204', gaps=[0.109 - k * 0.012 for k in range(48)], skip=lambda z: z < -0.322 or -0.072 < z < 0.014)
    part('gun_carbine', *m); AO['gun_carbine'] = (0.03, 0.65); part('gun_carbine_steel', *st); part('gun_carbine_poly', *p); AO['gun_carbine_poly'] = (0.03, 0.6)
    # ---- PX-9 SMG: short shrouded barrel, straight pistol-calibre magazine, vertical foregrip, folding wire stock
    m, st, p = [], [], []
    ar_receiver(m, st); rail(m, 0.115, -0.2)
    st.append(cyl((0, 0.012, -0.13), (0, 0.012, -0.31), 0.008, None, 12))
    m.append(cyl((0, 0.012, -0.13), (0, 0.012, -0.29), 0.024, 0.024, 14, 40, 0.002))                                  # ventilated shroud
    for z in (-0.16, -0.19, -0.22, -0.25):
        for sx in (-1, 1): m.append(box((sx * 0.0225, 0.012, z), (0.004, 0.014, 0.018), 0.0))
    m.append(cyl((0, 0.012, -0.29), (0, 0.012, -0.335), 0.0135, 0.012, 12, 40, 0.002))                                 # compensator
    for sx in (-1, 1):                                                                                                # wire stock, folded out
        m.append(bent([(sx * 0.018, 0.02, 0.1), (sx * 0.018, 0.02, 0.27), (sx * 0.018, -0.05, 0.29)], 0.0045, 6, 0.02))
    m.append(box((0, -0.015, 0.29), (0.05, 0.085, 0.012), 0.004))
    m.append(box((0, -0.017, -0.2), (0.02, 0.016, 0.05), 0.002))                                                      # its rail clamp under the shroud
    p.append(box((0, -0.067, -0.2), (0.028, 0.088, 0.032), 0.008))                                                    # vertical foregrip
    for i in range(4): p.append(box((0, -0.035 - i * 0.018, -0.2), (0.031, 0.004, 0.034), 0.001))
    pistol_grip(p)
    ar_marks('gun_smg', 'PX-9', '9MM', '207391', gaps=[0.109 - k * 0.012 for k in range(48)], skip=lambda z: z < -0.192 or -0.072 < z < 0.014)
    part('gun_smg', *m); AO['gun_smg'] = (0.03, 0.65); part('gun_smg_steel', *st); part('gun_smg_poly', *p); AO['gun_smg_poly'] = (0.03, 0.6)
    straight_mag('gun_smg_mag', 0.135, 0.022, 0.03, ribs=2)
    # ---- KM-9 LMG: heavy fluted barrel, long ventilated handguard, carrying handle ahead of the sight (below y =
    # 0.07), bipod folded under the barrel, fixed stock, a 100-round box
    m, st, p = [], [], []
    ar_receiver(m, st); rail(m, 0.115, -0.2)
    st.append(cyl((0, 0.012, -0.13), (0, 0.012, -0.71), 0.0125, None, 14))
    for k in range(6):
        a = k * math.tau / 6
        m.append(box((math.cos(a) * 0.0118, 0.012 + math.sin(a) * 0.0118, -0.6), (0.003, 0.003, 0.18), 0.0, rot=rot_z(a)))   # flutes' ribs
    m.append(box((0, 0.012, -0.32), (0.066, 0.07, 0.34), 0.01))                                                       # handguard
    for z in (-0.2, -0.26, -0.32, -0.38, -0.44):
        for sx in (-1, 1): m.append(box((sx * 0.0335, 0.012, z), (0.003, 0.03, 0.034), 0.0))                            # vents
    m.append(box((0, 0.058, -0.32), (0.018, 0.012, 0.16), 0.003))                                                    # carrying handle (y < 0.07)
    for z in (-0.25, -0.39): m.append(box((0, 0.052, z), (0.014, 0.016, 0.014), 0.003))
    m.append(cyl((0, 0.012, -0.71), (0, 0.012, -0.76), 0.016, 0.015, 12, 40, 0.002))                                  # flash hider
    m.append(box((0, -0.015, -0.53), (0.04, 0.02, 0.03), 0.004))                                                      # bipod yoke
    for sx in (-1, 1):
        m.append(cyl((sx * 0.016, -0.02, -0.52), (sx * 0.016, -0.03, -0.32), 0.0055, 0.005, 8))                         # legs folded back
        m.append(box((sx * 0.016, -0.032, -0.31), (0.012, 0.01, 0.024), 0.002))                                       # feet
    p.append(plate([(0.14, 0.034), (0.14, -0.02), (0.22, -0.07), (0.37, -0.08), (0.37, 0.036), (0.22, 0.036)], 'x', -0.023, 0.023, 0.006))   # fixed stock
    p.append(box((0, -0.022, 0.375), (0.05, 0.122, 0.014), 0.004))
    pistol_grip(p)
    ar_marks('gun_lmg', 'KM-9', '5.56', '300652', gaps=[0.109 - k * 0.012 for k in range(48)], skip=lambda z: z < -0.192 or -0.072 < z < 0.014)
    part('gun_lmg', *m); AO['gun_lmg'] = (0.03, 0.65); part('gun_lmg_steel', *st); part('gun_lmg_poly', *p); AO['gun_lmg_poly'] = (0.03, 0.6)
    lm = [box((0, -0.05, 0.0), (0.07, 0.1, 0.12), 0.006), box((0, -0.004, 0.0), (0.03, 0.012, 0.05), 0.002),          # the box, its feed
          box((0.0362, -0.05, 0.0), (0.002, 0.07, 0.09), 0.0), box((0, -0.101, 0.0), (0.074, 0.006, 0.124), 0.002)]
    lm.append(box((-0.0362, -0.04, 0.02), (0.003, 0.03, 0.05), 0.001))                                               # latch
    part('gun_lmg_mag', *lm); AO['gun_lmg_mag'] = (0.02, 0.5)
    # ---- SR-3 DMR: long free-floated barrel and guard, muzzle brake, precision stock with a cheek riser, a 10-round
    # magazine, and a scope on the sight line (y = 0.083): its eyepiece behind z = 0.06, objective bell ahead
    m, st, p = [], [], []
    ar_receiver(m, st); rail(m, 0.115, -0.42)
    st.append(cyl((0, 0.012, -0.13), (0, 0.012, -0.8), 0.0105, None, 14))
    m.append(cyl((0, 0.012, -0.13), (0, 0.012, -0.152), 0.03, 0.028, 16, 40, 0.002))
    m.append(cyl((0, 0.012, -0.15), (0, 0.012, -0.5), 0.029, 0.028, 16, 40, 0.003))                                  # round free-float guard
    for z in (-0.21, -0.27, -0.33, -0.39, -0.45):
        for sx in (-1, 1): m.append(box((sx * 0.0285, 0.012, z), (0.003, 0.016, 0.03), 0.0))                            # M-LOK slots
    m.append(cyl((0, 0.012, -0.8), (0, 0.012, -0.86), 0.0145, None, 12, 40, 0.002))                                   # muzzle brake
    for z in (-0.815, -0.83, -0.845):
        for sx in (-1, 1): m.append(box((sx * 0.0135, 0.012, z), (0.004, 0.012, 0.007)))
    scope = [cyl((0, 0.083, 0.06), (0, 0.083, -0.2), 0.0155, None, 20, 40, 0.001),                                    # main tube
             cyl((0, 0.083, 0.06), (0, 0.083, 0.11), 0.019, 0.0195, 20, 40, 0.002),                                    # eyepiece
             cyl((0, 0.083, -0.2), (0, 0.083, -0.26), 0.0155, 0.026, 20, 40, 0.002), cyl((0, 0.083, -0.26), (0, 0.083, -0.3), 0.026, None, 20, 40, 0.002),   # objective bell
             cyl((0, 0.083, -0.04), (0, 0.083, -0.08), 0.022, None, 14, 40, 0.002),                                   # turret ring
             cyl((0, 0.108, -0.06), (0, 0.083, -0.06), 0.011, None, 12), cyl((0.0225, 0.083, -0.06), (0.04, 0.083, -0.06), 0.011, None, 12)]   # elevation and windage turrets
    for z in (0.02, -0.15):
        scope.append(torus((0, 0, 0), 0.0175, 0.004, 16, 4)); at(scope[-1], Matrix.Translation((0, 0.083, z)))       # rings
        scope.append(box((0, 0.064, z), (0.018, 0.024, 0.014), 0.002))                                               # ring bases on the rail
    scope_detail(scope, 0.094, 0.0203, 0.05, 0.0155, 0.108, -0.06, 0.011, (0.02, -0.15), 0.0215, windage=0.04)
    part('gun_dmr_scope', *scope); AO['gun_dmr_scope'] = (0.02, 0.5)
    p.append(plate([(0.14, 0.034), (0.14, -0.015), (0.21, -0.07), (0.36, -0.075), (0.36, 0.03), (0.2, 0.03)], 'x', -0.022, 0.022, 0.006))   # precision stock
    p.append(box((0, 0.05, 0.27), (0.03, 0.022, 0.11), 0.006))                                                       # cheek riser
    p.append(box((0, -0.022, 0.365), (0.048, 0.112, 0.014), 0.004))
    p.append(box((0, -0.072, 0.3), (0.016, 0.03, 0.03), 0.004))                                                       # monopod stub
    pistol_grip(p)
    ar_marks('gun_dmr', 'SR-3', '7.62', '410917', auto=False, gaps=[0.109 - k * 0.012 for k in range(48)], skip=lambda z: z < -0.412 or -0.072 < z < 0.014 or z > -0.31)
    part('gun_dmr', *m); AO['gun_dmr'] = (0.03, 0.65); part('gun_dmr_steel', *st); part('gun_dmr_poly', *p); AO['gun_dmr_poly'] = (0.03, 0.6)
    straight_mag('gun_dmr_mag', 0.09, 0.03, 0.07, ribs=1)
    # ---- M-12 combat shotgun: semi-automatic, tube-fed (12 gauge), built to read as a shotgun at a glance, not on the
    # AR-7's receiver: a slab-sided receiver with a loading port underneath (at the magazine well's anchor), the
    # charging handle and ejection port on the right, a side-saddle of four shells on the left; a thick barrel with a
    # bead, the tube magazine under it to near the muzzle (cap, sling loop, a clamp joining the two), a fluted fore-end
    # round both (the support hand's place, PRIMARIES fore -0.3, its underside at `under` -0.033), a ghost-ring rear
    # sight on a short rail (the optics' sight line y = 0.083 kept), the fixed stock and the pistol grip at the game's
    # anchor. Muzzle at z = -0.64. gun_shotgun_shells / _brass: the side-saddle's hulls and heads (models.js colours
    # them); gun_shotgun_mag / _mag_brass: two shells, what the reload carries to the loading port (at rest hidden in the
    # receiver, in the magazine's joint space: top at y = 0, models.js at (0, -0.08, -0.068) tilted 0.05)
    m, st, p, sh, br = [], [], [], [], []
    m.append(box((0, 0.0045, -0.02), (0.046, 0.093, 0.24), 0.007))                                                    # receiver, z -0.14..0.10
    st.append(box((0, -0.0425, -0.075), (0.026, 0.003, 0.075), 0.0005))                                                # the lifter in the loading port
    st.append(box((0.0232, 0.022, -0.055), (0.002, 0.022, 0.06), 0.0005))                                              # ejection port: the bolt showing
    st.append(cyl((0.022, 0.022, -0.035), (0.042, 0.022, -0.035), 0.0045, None, 10)); st.append(cyl((0.042, 0.022, -0.035), (0.048, 0.022, -0.035), 0.0065, None, 12, 40, 0.001))   # charging handle
    m.append(box((0.0235, -0.012, -0.065), (0.004, 0.008, 0.016), 0.001))                                              # bolt release
    st.append(cyl((-0.025, -0.034, 0.052), (0.025, -0.034, 0.052), 0.0035, None, 10))                                  # cross-bolt safety
    for z in (0.08, -0.12):
        for sx in (-1, 1): st.append(cyl((sx * 0.021, -0.022, z), (sx * 0.0245, -0.022, z), 0.0035, None, 8))          # trigger group pins
    m.append(bent([(0, -0.04, 0.062), (0, -0.068, 0.05), (0, -0.07, -0.015), (0, -0.04, -0.026)], 0.0042, 6, 0.012))   # trigger guard
    st.append(bent([(0, -0.04, 0.03), (0, -0.056, 0.027), (0, -0.064, 0.02)], 0.003, 5, 0.006))                         # trigger
    rail(m, 0.09, -0.13)
    m.append(box((0, 0.0605, 0.075), (0.023, 0.008, 0.014), 0.001))                                                    # ghost ring: its base, ears and aperture
    for sx in (-1, 1): m.append(box((sx * 0.0095, 0.065, 0.075), (0.004, 0.018, 0.012), 0.001))
    m.append(at(torus((0, 0, 0), 0.0055, 0.0016, 14, 5), Matrix.Translation((0, 0.07, 0.075))))
    m.append(cyl((0, 0.012, -0.135), (0, 0.012, -0.16), 0.02, 0.018, 16, 40, 0.002))                                   # barrel collar
    st.append(cyl((0, 0.012, -0.14), (0, 0.012, -0.62), 0.0125, None, 16))                                               # the barrel
    st.append(cyl((0, 0.012, -0.62), (0, 0.012, -0.64), 0.0135, 0.013, 16, 40, 0.0015))                                 # its crown
    m.append(box((0, 0.027, -0.6), (0.006, 0.008, 0.022), 0.001)); st.append(cyl((0, 0.033, -0.594), (0, 0.033, -0.598), 0.003, None, 8))   # front post and bead
    m.append(cyl((0, -0.0135, -0.135), (0, -0.0135, -0.535), 0.0125, None, 16))                                         # tube magazine
    m.append(cyl((0, -0.0135, -0.535), (0, -0.0135, -0.56), 0.0138, 0.0128, 16, 40, 0.002))                              # its cap
    m.append(at(torus((0, 0, 0), 0.008, 0.0018, 14, 5), Matrix.Translation((0, -0.03, -0.548)) @ Matrix.Rotation(math.pi / 2, 4, 'Y')))   # sling loop under the cap
    m.append(box((0, 0.001, -0.505), (0.03, 0.05, 0.016), 0.004))                                                     # barrel clamp
    p.append(box((0, -0.006, -0.285), (0.05, 0.054, 0.25), 0.012))                                                    # fore-end, z -0.41..-0.16
    for sx in (-1, 1):
        for y in (-0.019, -0.007, 0.005): p.append(box((sx * 0.0252, y, -0.285), (0.0016, 0.006, 0.2), 0.0005))        # its flutes
    p.append(box((-0.0245, 0.006, -0.075), (0.004, 0.05, 0.1), 0.002))                                                # side-saddle (left)
    for z in (-0.111, -0.087, -0.063, -0.039):
        sh.append(cyl((-0.036, -0.016, z), (-0.036, 0.03, z), 0.0102, None, 12)); br.append(cyl((-0.036, -0.032, z), (-0.036, -0.016, z), 0.0104, None, 12, 40, 0.001))   # shells, brass down
    p.append(plate([(0.095, 0.036), (0.095, -0.03), (0.22, -0.068), (0.35, -0.085), (0.35, 0.04), (0.22, 0.04)], 'x', -0.024, 0.024, 0.007))   # fixed stock, from the receiver's back
    p.append(box((0, -0.022, 0.362), (0.054, 0.13, 0.026), 0.008))                                                    # thick recoil pad
    # first person's detail (polish plan 2a, the receiver's left and the stock's comb nearest the eye): a milled panel on
    # the receiver behind the side-saddle and the action release under its front; the saddle's screws and a lip over its
    # shells; a ventilated rib on posts down the barrel; the magazine cap knurled; finger stops at the fore-end's ends; a
    # rubber cheek pad ridged across the comb, the stock's bolt covers, a QD sling cup, ribs down the recoil pad's sides
    for y in (-0.014, 0.038): m.append(box((-0.0238, y, 0.05), (0.0016, 0.0018, 0.09), 0.0004, 1))                     # milled panel: its long edges
    for z in (0.005, 0.095): m.append(box((-0.0238, 0.012, z), (0.0016, 0.054, 0.0018), 0.0004, 1))                   # and its ends
    m.append(box((-0.0245, -0.032, -0.118), (0.004, 0.007, 0.022), 0.001))                                             # action release
    for z in (-0.123, -0.027): st.append(cyl((-0.0262, 0.024, z), (-0.0286, 0.024, z), 0.0028, None, 8))              # side-saddle screws
    p.append(box((-0.031, 0.0322, -0.075), (0.013, 0.0026, 0.098), 0.0006))                                             # its lip over the shells
    m.append(box((0, 0.0285, -0.3825), (0.007, 0.0022, 0.405), 0.0004))                                                # ventilated rib
    for k in range(12): m.append(box((0, 0.026, -0.2 + k * -0.034), (0.004, 0.003, 0.004), 0.0))                       # its posts
    knurl(m, (0, -0.0135, -0.5475), 'z', 0.0133, 0.02, 16)                                                              # magazine cap, knurled
    for z in (-0.405, -0.165): p.append(box((0, -0.006, z), (0.054, 0.06, 0.008), 0.003))                             # fore-end's finger stops
    p.append(box((0, 0.0425, 0.285), (0.034, 0.005, 0.12), 0.0015))                                                    # cheek pad on the comb
    for i in range(9): p.append(box((0, 0.0455, 0.235 + i * 0.0125), (0.03, 0.0014, 0.0035), 0.0004, 1))              # its ridges
    for z, y in ((0.15, 0.0), (0.27, -0.035)): p.append(cyl((-0.0238, y, z), (-0.0258, y, z), 0.005, None, 12, 40, 0.0006))   # stock bolt covers
    p.append(cyl((-0.0238, -0.055, 0.315), (-0.0262, -0.055, 0.315), 0.0065, None, 14, 40, 0.0006))                    # QD sling cup (moulded in: in the steel mesh, the only steel back there, its levels' box had shrunk 27%)
    for sx in (-1, 1):
        for y in (-0.065, -0.045, -0.025, -0.005, 0.015): p.append(box((sx * 0.0275, y, 0.362), (0.0016, 0.0028, 0.02), 0.0004, 1))   # recoil pad ribs
    part('gun_shotgun_stamps', stamp('HALDEN M-12', 0.0034, (-0.0238, 0.0195, 0.05), LEFT), stamp('12 GA  76 MM', 0.0026, (-0.0238, 0.006, 0.05), LEFT),   # in the milled panel
         stamp('SN 120388', 0.0024, (-0.023, -0.032, 0.03), LEFT))
    pistol_grip(p)
    part('gun_shotgun', *m); AO['gun_shotgun'] = (0.03, 0.65); part('gun_shotgun_steel', *st); part('gun_shotgun_poly', *p); AO['gun_shotgun_poly'] = (0.03, 0.6)
    part('gun_shotgun_shells', *sh); part('gun_shotgun_brass', *br)
    mg, mb = [], []
    for sx in (-1, 1):   # two shells side by side along the bore, as they go into the loading port
        mg.append(cyl((sx * 0.0105, 0.05, -0.03), (sx * 0.0105, 0.05, 0.019), 0.0102, None, 12)); mb.append(cyl((sx * 0.0105, 0.05, 0.019), (sx * 0.0105, 0.05, 0.035), 0.0104, None, 12, 40, 0.001))
    part('gun_shotgun_mag', *mg); part('gun_shotgun_mag_brass', *mb)
    build_pistol()
    build_attachments()

@chamfered
def build_attachments():
    """The primaries' attachments (shared/constants.js OPTICS, GRIPS, MUZZLES; models.js drawAttachments), each where
    every gun has its anchor. Optics sit on the top rail with the sight line at (0, 0.083, -0.03) - the reticle drawn in
    the window there, the 3x scope looked through like the DMR's - in gun space: att_holo (the AR-7's holographic sight,
    as it was), att_reflex (a small open reflex dot), att_scope3 (a short 3x scope: eyepiece behind z = 0.07). Grips and
    the suppressor are in their own joint space: a grip's top at y = 0 on the rail under the handguard, hanging down
    (att_vgrip vertical, att_agrip an angled stub); the suppressor from the muzzle at z = 0 forward along -Z (att_supp)."""
    h = []; holo_sight(h); part('att_holo', *h); AO['att_holo'] = (0.02, 0.6)
    r = [box((0, 0.062, -0.03), (0.026, 0.01, 0.046), 0.002),                                                          # base on the rail
         box((0, 0.07, -0.018), (0.024, 0.014, 0.018), 0.003)]                                                         # emitter housing behind the window
    for sx in (-1, 1): r.append(box((sx * 0.0155, 0.084, -0.044), (0.005, 0.03, 0.012), 0.0015))                        # the window's posts
    r.append(box((0, 0.1, -0.044), (0.036, 0.005, 0.014), 0.0015))                                                     # and its top
    r.append(box((0.016, 0.066, -0.01), (0.008, 0.008, 0.012), 0.001))                                                 # brightness button
    part('att_reflex', *r); AO['att_reflex'] = (0.02, 0.6)
    sc = [cyl((0, 0.083, 0.04), (0, 0.083, -0.13), 0.0135, None, 18, 40, 0.001),                                        # main tube
          cyl((0, 0.083, 0.04), (0, 0.083, 0.072), 0.017, 0.0175, 18, 40, 0.002),                                       # eyepiece
          cyl((0, 0.083, -0.13), (0, 0.083, -0.155), 0.0135, 0.02, 18, 40, 0.002), cyl((0, 0.083, -0.155), (0, 0.083, -0.18), 0.02, None, 18, 40, 0.002),   # objective bell
          cyl((0, 0.083, -0.035), (0, 0.083, -0.06), 0.017, None, 14, 40, 0.002), cyl((0, 0.102, -0.048), (0, 0.083, -0.048), 0.008, None, 10)]   # turret ring and its cap
    for z in (0.015, -0.1):
        sc.append(torus((0, 0, 0), 0.0155, 0.0035, 16, 4)); at(sc[-1], Matrix.Translation((0, 0.083, z)))            # rings
        sc.append(box((0, 0.065, z), (0.016, 0.022, 0.012), 0.002))                                                    # their bases on the rail
    scope_detail(sc, 0.06, 0.0183, 0.033, 0.0135, 0.102, -0.048, 0.008, (0.015, -0.1), 0.019)
    part('att_scope3', *sc); AO['att_scope3'] = (0.02, 0.5)
    vg = [box((0, -0.006, 0), (0.022, 0.012, 0.04), 0.002), cyl((0, -0.01, 0.0), (0, -0.092, 0.008), 0.0135, 0.0145, 14, 40, 0.003)]   # rail clamp, the grip
    for i in range(5): vg.append(cyl((0, -0.03 - i * 0.012, 0.002 + i * 0.0012), (0, -0.034 - i * 0.012, 0.002 + i * 0.0012), 0.0152, None, 14))   # finger rings
    vg.append(cyl((0, -0.092, 0.008), (0, -0.098, 0.0085), 0.0155, None, 14, 40, 0.002))                                 # end cap
    part('att_vgrip', *vg); AO['att_vgrip'] = (0.02, 0.6)
    ag = [plate([(-0.032, 0.0), (0.034, 0.0), (0.046, -0.012), (-0.026, -0.046), (-0.036, -0.04)], 'x', -0.0115, 0.0115, 0.003)]
    for i in range(3): ag.append(box((0, -0.017 - i * 0.009, -0.012 - i * 0.008), (0.0235, 0.003, 0.02), 0.0005, rot=rot_x(0.55)))   # its texture
    part('att_agrip', *ag); AO['att_agrip'] = (0.02, 0.6)
    sp = [cyl((0, 0, 0.004), (0, 0, -0.024), 0.0145, None, 14, 40, 0.002),                                              # its mount on the muzzle device
          cyl((0, 0, -0.022), (0, 0, -0.17), 0.0195, None, 20, 40, 0.004),                                              # the can
          cyl((0, 0, -0.17), (0, 0, -0.175), 0.0165, 0.012, 20, 40, 0.001)]                                              # its end cap round the bore
    for z in (-0.05, -0.145): sp.append(cyl((0, 0, z), (0, 0, z - 0.004), 0.0201, None, 20))                               # seams
    part('att_supp', *sp); AO['att_supp'] = (0.02, 0.55)

@chamfered
def build_pistol():
    """The P-9 pistol (shared/constants.js WEAPONS[3]; models.js pistolMesh): the bore along -Z at y = 0, muzzle at z =
    -0.135, the sights' line at y = 0.03, the grip raked back 0.3 rad from under the slide's rear (the right hand's frame
    at (0, -0.078, 0.073)); gun_pistol the slide and its sights (black metal), gun_pistol_steel the barrel's crown, the
    trigger and the slide stop, gun_pistol_poly the polymer frame, trigger guard and grip, gun_pistol_mag the magazine in
    its joint space (top at y = 0, models.js at (0, -0.04, 0.062) raked -0.3): its base pad shows at the grip's foot."""
    m, st, p = [], [], []
    m.append(box((0, 0.009, -0.035), (0.029, 0.026, 0.19), 0.003))                                                   # slide
    m.append(box((0, 0.0215, -0.035), (0.021, 0.004, 0.18), 0.0015))                                                 # its flat top
    for z in (0.034, 0.041, 0.048, 0.055):                                                                            # rear serrations
        for sx in (-1, 1): m.append(box((sx * 0.0148, 0.009, z), (0.0016, 0.017, 0.0025), 0.0))
    m.append(box((0.0148, 0.016, -0.012), (0.0016, 0.01, 0.032), 0.0))                                               # ejection port's edge
    m.append(box((0, 0.0265, -0.117), (0.0042, 0.0075, 0.006), 0.001))                                                 # front sight
    for sx in (-1, 1): m.append(box((sx * 0.0062, 0.0265, 0.047), (0.0048, 0.0075, 0.007), 0.001))                      # rear sight, its notch between
    # what first person sees of it: the rear sight's base, an anti-glare ribbed top between the sights, front serrations,
    # the extractor on the right, the slide's back plate with the striker's tip (all of it past 9 m only a pixel or two: dropped
    # from the middle level, LOD_OVERRIDE)
    m.append(box((0, 0.0245, 0.047), (0.017, 0.003, 0.008), 0.0008, 1))
    z = 0.036
    while z > -0.108:
        m.append(box((0, 0.0239, z), (0.011, 0.0012, 0.0011), 0.0, 1)); z -= 0.003
    for z in (-0.084, -0.091, -0.098, -0.105):
        for sx in (-1, 1): m.append(box((sx * 0.0148, 0.012, z), (0.0016, 0.012, 0.0025), 0.0))
    m.append(box((0.0149, 0.0165, -0.006), (0.0014, 0.0045, 0.02), 0.0004, 1))
    m.append(box((0, 0.009, 0.0606), (0.014, 0.017, 0.0016), 0.0005, 1)); m.append(cyl((0, 0.005, 0.061), (0, 0.005, 0.0625), 0.0022, None, 10))
    st.append(cyl((0, 0.0, -0.118), (0, 0.0, -0.135), 0.0074, None, 14))                                               # barrel's crown out of the slide
    st.append(plate([(0.004, -0.014), (0.011, -0.014), (0.014, -0.035), (0.008, -0.037)], 'x', -0.0035, 0.0035, 0.001))   # trigger
    st.append(box((-0.0155, -0.004, -0.022), (0.003, 0.006, 0.024), 0.001))                                            # slide stop
    p.append(box((0, -0.012, -0.0335), (0.027, 0.016, 0.187), 0.003))                                                 # frame: its dust cover 3 mm short of the slide's face, its rear flush with the slide's (z 0.06)
    for z in (-0.06, -0.074, -0.088, -0.102): p.append(box((0, -0.0215, z), (0.022, 0.004, 0.006), 0.0005))          # rail under the dust cover
    p.append(bent([(0, -0.02, -0.035), (0, -0.046, -0.03), (0, -0.047, 0.014), (0, -0.034, 0.046)], 0.0032, 6, 0.012))   # trigger guard
    # the grip, round the magazine: built in the magazine's joint space (down its axis, -Y; front -Z) and turned onto it
    # (models.js: (0, -0.04, 0.062), raked 0.3 rad back), so it rakes as one piece and its foot is square to the axis
    # where the base pad meets it. Rounded sections (a 30 mm wide grip, ~47 mm front to back, a slight palm swell and a
    # flared well at the foot) round the 22 x 30 mm magazine; the back strap's top just behind the slide's rear (z 0.06)
    # and a short beavertail over the web of the hand. (It had been a flat slab, deep at the top and narrow at the foot,
    # its back strap 4.4 cm past the slide.)
    rake = Matrix.Translation((0, -0.04, 0.062)) @ Matrix.Rotation(-0.3, 4, 'X')
    sec = [(0.03, 0.026, 0.02, 0.0145), (0.0, 0.025, 0.021, 0.015), (-0.03, 0.0245, 0.0235, 0.0155), (-0.056, 0.0235, 0.0225, 0.0155),
           (-0.072, 0.0245, 0.0225, 0.016), (-0.077, 0.0255, 0.0232, 0.0165)]                     # (y, front, back, half width)
    p.append(at(loft([ring((0, y, (bk - fr) / 2), hw, (fr + bk) / 2, 3.2, 24, 'y') for y, fr, bk, hw in sec], True, True, sharp=40), rake))
    p.append(plate([(0.056, -0.008), (0.066, -0.008), (0.073, -0.011), (0.075, -0.016), (0.07, -0.02), (0.058, -0.022)], 'x', -0.011, 0.011, 0.002))   # beavertail, sloping down from under the slide's rear
    for sx in (-1, 1): p.append(at(box((sx * 0.015, -0.034, 0.0), (0.0012, 0.05, 0.026), 0.0005), rake))     # stippled panels, a hair proud
    p.append(at(box((-0.0152, 0.012, -0.022), (0.004, 0.009, 0.01), 0.0015), rake))                           # magazine release behind the guard
    part('gun_pistol_stamps', stamp('HALDEN P-9', 0.0026, (-0.0145, 0.0105, -0.025), LEFT), stamp('9MM', 0.0022, (-0.0145, 0.0035, 0.012), LEFT))   # the slide's left, between its serrations
    part('gun_pistol', *m); AO['gun_pistol'] = (0.02, 0.6); part('gun_pistol_steel', *st); part('gun_pistol_poly', *p); AO['gun_pistol_poly'] = (0.02, 0.6)
    straight_mag('gun_pistol_mag', 0.086, 0.022, 0.03, ribs=0)

@chamfered
def build_launcher():
    """Shoulder-fired launcher (tube along Z, muzzle at -0.52, grip at (0, -0.095, -0.06), fore grip at (0, -0.035, -0.27)).
    launcher: the painted tube and fittings; launcher_gear: black grips, sight and firing mechanism."""
    t, g = [], []
    t.append(cyl((0, 0, 0.5), (0, 0, -0.5), 0.058, None, 20))
    t.append(cyl((0, 0, -0.44), (0, 0, -0.54), 0.062, 0.07, 20, bevel=0.003))             # muzzle bell
    # venturi: a flared cone with a wall, out along its outside, round the lip and back in along its inside (a lathe profile,
    # so the inside faces turn in); its open edge lies inside the tube (r < 0.058), out of sight. (It had been one sheet
    # with no thickness: from behind, looking in, every face showed its back.)
    t.append(loft([ring((0, 0, z), r, r, 2.0, 20, 'z') for z, r in ((0.42, 0.057), (0.5, 0.07), (0.596, 0.09), (0.6, 0.087), (0.597, 0.083), (0.5, 0.064), (0.43, 0.052))], False, False, sharp=40))
    for i in range(8):
        a = i / 8 * math.tau
        t.append(box((math.cos(a) * 0.078, math.sin(a) * 0.078, 0.52), (0.008, 0.012, 0.14), 0.0, rot=rot_z(a + math.pi / 2) @ rot_x(0.2)))   # venturi ribs, leaning out along the cone (upright they ran through its inside)
    for z in (-0.36, -0.15, 0.1, 0.34): t.append(cyl((0, 0, z - 0.012), (0, 0, z + 0.012), 0.063, None, 20, 40, 0.003))        # reinforcing bands
    t.append(box((0, 0.07, -0.02), (0.014, 0.03, 0.26), 0.004)); t.append(box((0, 0.062, -0.14), (0.014, 0.02, 0.02), 0.002)); t.append(box((0, 0.062, 0.1), (0.014, 0.02, 0.02), 0.002))   # carrying handle
    g.append(plate([(-0.085, -0.055), (-0.04, -0.055), (-0.02, -0.15), (-0.06, -0.155)], 'x', -0.014, 0.014, 0.006))            # pistol grip
    g.append(bent([(0, -0.058, -0.04), (0, -0.095, -0.095), (0, -0.06, -0.125)], 0.004, 5, 0.01)); g.append(box((0, -0.064, -0.07), (0.006, 0.016, 0.006), 0.001))      # guard and trigger (the trigger clear of the guard: it had run through it)
    g.append(box((0, -0.055, -0.07), (0.034, 0.02, 0.13), 0.006))                           # firing mechanism housing
    g.append(cyl((0.02, -0.05, -0.02), (0.034, -0.05, -0.02), 0.008, None, 8))              # cocking lever
    g.append(box((0, -0.092, -0.27), (0.028, 0.08, 0.036), 0.01)); g.append(box((0, -0.055, -0.27), (0.034, 0.014, 0.05), 0.004))          # fore grip
    g.append(box((0, -0.068, 0.2), (0.072, 0.032, 0.19), 0.014)); 
    for i in range(5): g.append(box((0, -0.086, 0.13 + i * 0.035), (0.074, 0.006, 0.012), 0.002))                              # shoulder rest, ribbed
    g.append(box((0, 0.004, 0.2), (0.118, 0.01, 0.14), 0.004, fn=lambda x, y, z: (x, y + 0.12 * (1 - (2 * x) ** 2) * 1.0 - 0.06, z)))   # face shield strip over the tube
    # optical sight on the left: bracket, tube, objective, rubber eyecup; folded iron sights
    g.append(box((-0.066, 0.03, -0.12), (0.016, 0.03, 0.06), 0.004)); g.append(cyl((-0.082, 0.052, -0.2), (-0.082, 0.052, -0.04), 0.017, None, 12, 40, 0.002))
    g.append(cyl((-0.082, 0.052, -0.2), (-0.082, 0.052, -0.225), 0.022, None, 12, 40, 0.002)); g.append(cyl((-0.082, 0.052, -0.04), (-0.082, 0.052, 0.0), 0.02, 0.024, 12))
    g.append(cyl((-0.082, 0.066, -0.12), (-0.082, 0.084, -0.12), 0.008, None, 8)); g.append(cyl((-0.096, 0.052, -0.12), (-0.11, 0.052, -0.12), 0.008, None, 8))   # its turrets, seated on the tube (they had floated 1-3 mm off it)
    g.append(box((0.0, 0.066, -0.42), (0.01, 0.02, 0.012), 0.002)); g.append(box((0.0, 0.062, 0.3), (0.012, 0.012, 0.03), 0.002))   # front and rear iron sights, in line on the tube's top
    for z in (-0.38, 0.36): g.append(at(torus((0, 0, 0), 0.012, 0.003, 10, 4), Matrix.Translation((0.064, 0.0, z)) @ Matrix.Rotation(math.pi / 2, 4, 'Y')))        # sling loops
    # first person's detail (polish plan 2a: the tube's top, the sight and the rear half nearest the eye): a rubber bumper
    # ring where the venturi meets the tube, ribbed; a bolt block low on each band's right; the handle's grip ridges and
    # hinge pins; the sight's eyecup ribbed, its focus ring and turret caps knurled, its bracket's screws, a flip cap
    # standing open over the objective; the rear sight a folding aperture, the front post between guard ears; the safety
    # lever on the mechanism's left
    g.append(cyl((0, 0, 0.385), (0, 0, 0.425), 0.0635, None, 24, 40, 0.0015)); knurl(g, (0, 0, 0.405), 'z', 0.064, 0.032, 28, 0.003)   # bumper
    for z in (-0.36, -0.15, 0.1, 0.34):
        g.append(box((0.046, -0.046, z), (0.01, 0.016, 0.028), 0.0015, rot=rot_z(math.pi / 4)))                            # band's bolt block
        g.append(cyl((0.05, -0.05, z), (0.054, -0.054, z), 0.0035, None, 8))                                               # and its bolt
    for i in range(10): t.append(box((0, 0.0858, -0.115 + i * 0.022), (0.0125, 0.0022, 0.004), 0.0004, 1))            # handle's grip ridges
    for z in (-0.14, 0.1): g.append(cyl((-0.0085, 0.064, z), (0.0085, 0.064, z), 0.0032, None, 8))                     # its hinge pins
    knurl(g, (-0.082, 0.052, -0.02), 'z', 0.0222, 0.03, 20, 0.002)                                                      # eyecup ribs
    g.append(cyl((-0.082, 0.052, -0.06), (-0.082, 0.052, -0.048), 0.0186, None, 16, 40, 0.0006)); knurl(g, (-0.082, 0.052, -0.054), 'z', 0.0188, 0.009, 22, 0.0012)   # focus ring
    knurl(g, (-0.082, 0.079, -0.12), 'y', 0.0082, 0.007, 14, 0.0012); knurl(g, (-0.105, 0.052, -0.12), 'x', 0.0082, 0.007, 14, 0.0012)   # turret caps
    for z in (-0.14, -0.1): g.append(cyl((-0.074, 0.022, z), (-0.0758, 0.022, z), 0.0028, None, 8))                    # bracket screws
    g.append(cyl((-0.089, 0.075, -0.223), (-0.075, 0.075, -0.223), 0.0025, None, 8))                                   # flip cap's hinge
    g.append(cyl((-0.082, 0.098, -0.225), (-0.082, 0.098, -0.221), 0.022, None, 16, 40, 0.0008))                       # the cap, open
    for sx in (-1, 1): g.append(box((sx * 0.006, 0.078, 0.3), (0.004, 0.02, 0.003), 0.0006))                          # rear aperture's posts
    g.append(at(torus((0, 0, 0), 0.0045, 0.0013, 12, 4), Matrix.Translation((0, 0.084, 0.3))))                          # and its ring
    for sx in (-1, 1): g.append(box((sx * 0.0085, 0.068, -0.42), (0.003, 0.024, 0.012), 0.0006))                      # front post's guard ears
    g.append(cyl((-0.017, -0.052, -0.03), (-0.021, -0.052, -0.03), 0.005, None, 10)); g.append(box((-0.0215, -0.045, -0.04), (0.003, 0.004, 0.022), 0.0006, rot=rot_x(0.4)))   # safety lever
    # its markings (polish plan 2a): stencilled along the tube's top left, read from the shooter outward, and a band round
    # the front for the round's type (launcher_marks, drawn yellow, only at full detail)
    tf = tube_face(math.radians(108))
    part('launcher_marks', stamp('RKT LCHR 84MM  M3', 0.011, tf @ Vector((0, 0, 0.0582)) + Vector((0, 0, -0.255)), tf, 0.0006, 1),   # (raised enough that the flat line's edges clear the tube's curve)
         stamp('BACKBLAST AREA', 0.009, tf @ Vector((0, 0, 0.0582)) + Vector((0, 0, 0.025)), tf, 0.0006, 1),
         cyl((0, 0, -0.425), (0, 0, -0.405), 0.0583, None, 24))
    part('launcher', *t); AO['launcher'] = (0.05, 0.6)
    part('launcher_gear', *g); AO['launcher_gear'] = (0.04, 0.6)
    # rocket (flies along -Z, centred): shaped-charge nose with a stand-off probe, body, motor, four fins
    r = [loft([ring((0, 0, z), rr, rr, 2.0, 14, 'z') for z, rr in ((-0.36, 0.012), (-0.3, 0.03), (-0.2, 0.045), (-0.05, 0.045), (0.0, 0.035), (0.28, 0.03), (0.34, 0.036))], True, True)]
    r.append(cyl((0, 0, -0.05), (0, 0, -0.02), 0.047, None, 14, 40))
    part('rocket', *r); AO['rocket'] = (0.05, 0.5)
    rt = [cyl((0, 0, -0.44), (0, 0, -0.36), 0.008, 0.012, 8), cyl((0, 0, -0.455), (0, 0, -0.44), 0.012, None, 8), cyl((0, 0, 0.34), (0, 0, 0.38), 0.03, 0.022, 12)]
    for i in range(4): rt.append(box((0, 0, 0.3), (0.2, 0.004, 0.09), 0.0, rot=rot_z(i * math.pi / 2), fn=lambda x, y, z: (x * (0.25 if abs(x) < 0.2 else 1.0), y, z + 0.3 * abs(x))))
    part('rocket_tip', *rt)

def build_small_arms():
    """Knife (blade along +Z from the guard at z = 0.06; handle back to -0.07) and hand grenade (centred, fuze up +Y)."""
    edge = [(0.066, -0.019), (0.2, -0.019), (0.236, 0.006), (0.2, 0.018), (0.15, 0.021), (0.066, 0.021)]
    bl = [plate(edge, 'x', -0.0022, 0.0022, 0.0015), box((0, 0.012, 0.125), (0.0052, 0.004, 0.1), 0.0)]                # blade with a fuller
    for i in range(6): bl.append(box((0, 0.0225, 0.078 + i * 0.011), (0.0046, 0.004, 0.005), 0.0, rot=rot_x(0.6)))      # saw teeth on the spine
    bl.append(box((0, 0.002, 0.062), (0.014, 0.07, 0.009), 0.003))                                                    # guard
    bl.append(cyl((0, 0, -0.064), (0, 0, -0.078), 0.016, 0.014, 10, 40, 0.002))                                       # pommel
    part('knife_blade', *bl); AO['knife_blade'] = (0.02, 0.4)
    hd = [loft([ring((0, 0, z), 0.012 * k, 0.016 * k, 2.6, 12, 'z') for z, k in ((0.056, 0.95), (0.03, 1.08), (-0.01, 0.96), (-0.045, 1.08), (-0.064, 0.98))], True, True)]
    for i in range(5): hd.append(at(torus((0, 0, 0), 0.0155, 0.0022, 12, 4), Matrix.Translation((0, 0, 0.04 - i * 0.022)) @ Matrix.Diagonal((0.8, 1.05, 1, 1))))
    part('knife_grip', *hd); AO['knife_grip'] = (0.02, 0.4)
    gb = [uvsphere((0, 0, 0), (0.03, 0.036, 0.03), 14, 10)]
    for i in range(4): gb.append(at(torus((0, 0, 0), 0.0305, 0.0016, 16, 4), Matrix.Rotation(i * math.pi / 4, 4, 'Y') @ Matrix.Diagonal((1, 1.18, 1, 1))))    # segment ridges, pole to pole
    for y in (-0.014, 0.0, 0.014): gb.append(at(torus((0, 0, 0), 0.0305 * math.sqrt(1 - (y / 0.036) ** 2), 0.0016, 14, 4), Matrix.Translation((0, y, 0)) @ Matrix.Rotation(math.pi / 2, 4, 'X')))
    part('grenade', *gb); AO['grenade'] = (0.02, 0.5)
    fz = [cyl((0, 0.034, 0), (0, 0.052, 0), 0.012, 0.01, 10), cyl((0, 0.052, 0), (0, 0.06, 0), 0.008, None, 8),
          box((0.016, 0.03, 0), (0.004, 0.06, 0.014), 0.002, rot=rot_z(-0.25)), box((0.006, 0.058, 0), (0.022, 0.004, 0.014), 0.001),               # safety lever
          at(torus((0, 0, 0), 0.012, 0.0016, 12, 4), Matrix.Translation((-0.02, 0.056, 0)) @ Matrix.Rotation(0.3, 4, 'X'))]                         # pull ring
    part('grenade_fuze', *fz)

# ================================================================= VEHICLES (vehicle root space)
def build_tank():
    """MBT-4: one mesh per surface and per moving part. Hull space: -Z forward, ground at y = 0, tracks centred on
    x = +-1.45 (road wheels y 0.38, idler z -3.0, sprocket z +3.0); turret space: ring at y = 0 (hull 0, 1.48, -0.1);
    gun space: trunnion at the origin (turret 0, 0.4, -1.6), bore along -Z."""
    box = box1                                   # one-step bevels (see box1)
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
    # spare track links across the lower glacis (the plate from z -3.3, y 1.06 to z -2.92, y 1.24), lying on it: moved
    # out along its normal by `up` (they had sat 6 cm inside the hull, 240 of their 264 triangles never seen)
    nl = (0.904, -0.428); up = 0.084
    def onplate(y, z, k=0.0): return (y + nl[0] * (up + k), z + nl[1] * (up + k))
    for i in range(6):
        y, z = onplate(1.1, -3.08); HG.append(box((-0.75 + i * 0.3, y, z), (0.27, 0.05, 0.4), 0.01, rot=rot_x(-0.44)))
        y, z = onplate(1.14, -3.06); HG.append(box((-0.75 + i * 0.3, y, z), (0.06, 0.05, 0.1), 0.0, rot=rot_x(-0.44)))
    y, z = onplate(1.13, -3.1, 0.004); HG.append(box((0, y, z), (1.95, 0.03, 0.05), 0.006, rot=rot_x(-0.44)))   # the retaining bar, over the links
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
    # a rubber band round each disc, open in the middle: capped, its ends were whole discs in the planes of the wheel's
    # faces and z-fought with them. The flat lip from 0.435 to 0.44 meets the rim and clears both wheels' faces (0.42
    # here, 0.43 on tankb_wheel)
    for z0, z1 in ((-0.5, -0.12), (0.12, 0.5)):
        ty.append(loft([ring((0, 0, z), r, r, 2.0, 16, 'z') for z, r in ((z0, 0.435), (z0, 0.44), (z0 + 0.03, 0.5), (z1 - 0.03, 0.5), (z1, 0.44), (z1, 0.435))], False, False, sharp=40))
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
    # one track link (true size): lies along Z, 0.158 pitch; -Y is the ground side, +Y carries the guide horn. The plate
    # runs the link's full width (the end connectors that once bulged 1 cm above and below it are part of it now) with
    # the guide horn on top and two rubber pads under it, their tops left off (they lie inside the plate): 42 triangles
    # a link, ~7.6k a tank's 182 (it was 66 and 12k; side by side in the lab the lighter one held up at any distance)
    horn = box((0, 0.065, 0), (0.05, 0.1, 0.08), fn=lambda x, y, z: (x * (1 - 0.5 * (y + 0.5)), y, z * (1 - 0.5 * (y + 0.5))))
    pads = [box_open((sx * 0.15, -0.028, 0), (0.22, 0.024, 0.11), ('+y',)) for sx in (-1, 1)]
    part('tank_link', box((0, 0, 0), (0.64, 0.036, 0.146)), horn, *pads); AO['tank_link'] = (0.08, 0.5)
    # its far level, for the shadow pass alone (drawShapesLow): one box over the link's footprint and depth, 12
    # triangles. The main pass always draws the link itself (trackLinks: the near and middle bands; plain runs beyond).
    part('tank_link_l2', box((0, -0.002, 0), (0.64, 0.076, 0.158))); AO['tank_link_l2'] = (0.08, 0.5)

def wheel_lathe(profile, N, out, lugs=None, sharp=35, name='lathe'):
    """an open surface turned round Z: profile [(r, z), ...]; lugs[k] (optional, per profile point) = (depth, phase):
    that ring's radius dips by depth on half of every 4 steps round, starting at phase - the tread blocks. out(c) is
    the way a face at c must face (an open surface leaves recalc to guess, and the faces it turns away are culled)."""
    bm = bmesh.new()
    rows = []
    for k, (r, z) in enumerate(profile):
        d, ph = (lugs[k] if lugs and lugs[k] else (0.0, 0))
        row = []
        for i in range(N):
            # every 4 steps one tread period: a block's top, a steep flank, the groove, a steep flank (the samples
            # bunched at the flanks, so the blocks read square rather than as a cog)
            t = (i // 4 + (0.0, 0.42, 0.5, 0.92)[i % 4]) * 4 / N * math.tau if lugs else i / N * math.tau
            rr = r - (d if ((i + ph) // 2) % 2 else 0.0)
            row.append(bm.verts.new((math.cos(t) * rr, math.sin(t) * rr, z)))
        rows.append(row)
    for a_, b_ in zip(rows, rows[1:]):
        for i in range(N):
            j = (i + 1) % N
            bm.faces.new((a_[i], a_[j], b_[j], b_[i]))
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)   # (a ring of radius 0: the dish's centre, one point)
    bm.normal_update()
    flip = [f for f in bm.faces if f.normal.dot(out(f.calc_center_median())) < 0]
    bmesh.ops.reverse_faces(bm, faces=flip)
    return smooth(obj_from_bm(bm, name), sharp)

def build_wheels():
    """The jeep's wheel (and the spare): a tyre and a rim, unit diameter and width, axle along Z. The game draws the rim
    at 0.6 of the tyre's diameter and 0.98 of its width (meshWheel in models.js), the two sides' wheels turned the same
    way, so the rim is dished on both faces. The tyre is an open ring whose beads (r 0.30, z +-0.42) sit just inside the
    rim's lip (0.52 x 0.6 = 0.312 at z +-0.39), so nothing is coplanar: the old tyre was a capped drum with the rim's
    plates and bolts poking through its caps (z-fighting on the side), 48 tread boxes and a bevelled solid hub, 2064
    triangles a wheel; this is ~730, the tread blocks turned into the crown (staggered between its two halves)."""
    N = 32
    tyre = [(0.30, -0.42), (0.455, -0.48), (0.5, -0.30), (0.5, -0.02), (0.5, 0.02), (0.5, 0.30), (0.455, 0.48), (0.30, 0.42)]
    lug = [None, (0.04, 0), (0.06, 0), (0.06, 0), (0.06, 2), (0.06, 2), (0.04, 2), None]   # (as deep as the old blocks)
    def carcass(c):   # away from the circle through the tyre's section (r 0.40, z 0)
        rc = math.hypot(c.x, c.y) or 1e-6
        return Vector((c.x / rc * (rc - 0.40), c.y / rc * (rc - 0.40), c.z))
    part('tyre', wheel_lathe(tyre, N, carcass, lug, sharp=40, name='tyre'))
    AO['tyre'] = (0.1, 0.5)
    # the rim: each face a dish from the lip in to the hub boss and its cap (r in rim units: x 0.6 in the tyre)
    rim = [(0.52, 0.40), (0.47, 0.43), (0.42, 0.37), (0.24, 0.34), (0.17, 0.43), (0.0, 0.45)]
    for sz in (-1, 1):
        part('hub', wheel_lathe([(r, sz * z) for r, z in rim], 16, lambda c, sz=sz: Vector((0, 0, sz)), sharp=35, name='hub'))   # (out of the wheel)
        for i in range(6):   # the wheel nuts: hexagons standing ~5 mm proud of the dish (~20 triangles each)
            a = (i + 0.5) / 6 * math.tau
            part('hub', cyl((math.cos(a) * 0.30, math.sin(a) * 0.30, sz * 0.33), (math.cos(a) * 0.30, math.sin(a) * 0.30, sz * 0.40), 0.035, None, 6, 40))
    AO['hub'] = (0.15, 0.6)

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
        B.append(box((sx * 0.69, 1.0, RA), (0.38, 0.3, 1.16), 0.02))                                          # wheel housing in the bed (ending inside the side panel: flush with its outer skin, 0.9, it z-fought above the rear wheel)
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
        B.append(plate([(ZF + 0.018, 1.025), (ZF + 0.018, YS), (ZF - 0.03, YS), (ZF - 0.03, 1.025)], 'x', sx * 0.625, sx * 1.025, 0.01))   # wing back plate (inset 2-5 mm: flush with the wing's faces it z-fought)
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
    B.append(box((0, 1.21, -0.83), (2 * W - 0.02, 0.42, 0.25), 0.02))                                         # scuttle (ending inside the side panels: flush with their skin it z-fought below the windscreen)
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
    B.append(box((0, (YS + YB) / 2, ZT - 0.022), (2 * W - 0.02, YB - YS, 0.04), 0.01))   # (2 mm inside the sides' rear edges, not in their plane)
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
          box((0, 0.11, -0.02), (0.1, 0.02, 0.2), 0.006),                                                     # feed cover (on the receiver's top, 0.1: it floated 5 mm over it)
          box((0, 0.125, 0.3), (0.012, 0.05, 0.012), 0.0), box((0, 0.1, -0.98), (0.01, 0.05, 0.01), 0.0),     # sights (seated: the rear on the receiver, 0.1, the front into the barrel; they floated 15 and 1 mm over them)
          box((0, -0.03, 0.02), (0.12, 0.06, 0.2), 0.012), cyl((0, -0.14, 0.0), (0, -0.04, 0.0), 0.032, None, 10),   # cradle and pintle
          box((0.06, 0.03, 0.02), (0.04, 0.03, 0.06), 0.006)]                                                 # cocking handle (into the receiver's side: it stood 12 mm off it)
    for i in range(7): mg.append(torus((0, 0, 0), 0.036, 0.006, 12, 4)); mg[-1].data.transform(Matrix.Translation((0, 0.06, -0.2 - i * 0.065)))
    for sx in (-1, 1):
        mg.append(bent([(sx * 0.035, 0.07, 0.36), (sx * 0.06, 0.07, 0.42), (sx * 0.06, -0.03, 0.42), (sx * 0.035, -0.03, 0.36)], 0.012, 6, 0.02))   # spade grips
    mg.append(box((0, 0.02, 0.37), (0.03, 0.04, 0.02), 0.006))                                                # butterfly trigger (on the back plate, 0.36: it hung 3 cm behind it)
    part('jeep_mg', *mg); AO['jeep_mg'] = (0.1, 0.5)
    part('jeep_mgbox', box((-0.14, 0.0, -0.02), (0.11, 0.19, 0.3), 0.012), box((-0.14, 0.1, -0.02), (0.115, 0.02, 0.31), 0.006),
         box((-0.075, 0.08, 0.0), (0.08, 0.012, 0.05), 0.0), box((-0.14, -0.11, -0.02), (0.13, 0.02, 0.2), 0.004))
    AO['jeep_mgbox'] = (0.1, 0.5)
    shield = plate([(-0.32, -0.02), (-0.32, 0.3), (-0.2, 0.42), (-0.06, 0.42), (-0.06, 0.2), (0.06, 0.2), (0.06, 0.42), (0.2, 0.42), (0.32, 0.3), (0.32, -0.02), (0.07, -0.02), (0.07, 0.11), (-0.07, 0.11), (-0.07, -0.02)], 'z', -0.2, -0.185, 0.004)
    part('jeep_mgshield', shield, box((0, 0.0, -0.17), (0.2, 0.03, 0.05), 0.006)); AO['jeep_mgshield'] = (0.15, 0.5)

def build_jeep_b():
    """The other side's light vehicle: an open-topped armoured scout car. Same wheels, seats, steering wheel and gun
    pivot as the LRV (so the game treats them alike), but a slab-sided hull with sloped upper plates, a wedge bonnet
    with shuttered radiator, full-length mudguard shelves, armoured visor flaps for a windscreen, a spare wheel on the
    bonnet, sand channels on the flanks and a pedestal-mounted heavy machine gun with no shield."""
    B, C, S, G, K, LP, TL = [], [], [], [], [], [], []
    W, YS, YM, YB, YF = 0.9, 0.62, 1.1, 1.5, 0.85     # half width at the waist, sill, waist, top edge, floor
    ZF, ZT, FA, RA = -0.95, 2.05, -1.38, 1.35
    B.append(box((0, YF - 0.035, (ZF + ZT) / 2), (2 * W - 0.02, 0.07, ZT - ZF), 0.01))                       # floor
    B.append(box((0, YF + 0.05, -0.15), (0.24, 0.1, 1.5), 0.02))
    for sx in (-1, 1):
        # lower hull side, then the upper plate leaning in
        B.append(plate([(ZF, YS), (ZT - 0.25, YS), (ZT, YS + 0.3), (ZT, YM), (ZF, YM)], 'x', sx * (W - 0.05), sx * W, 0.008))
        up = poly_loft([(ZF, [(sx * W, YM), (sx * (W - 0.05), YM), (sx * (W - 0.19), YB), (sx * (W - 0.14), YB)]), (ZT, [(sx * W, YM), (sx * (W - 0.05), YM), (sx * (W - 0.19), YB - 0.06), (sx * (W - 0.14), YB - 0.06)])], 30)
        B.append(up)
        B.append(box((sx * (W + 0.004), 0.98, -0.05), (0.014, 0.6, 0.86), 0.006))                             # door outline
        C.append(box((sx * (W + 0.016), 1.0, 0.3), (0.02, 0.03, 0.12), 0.006))
        for z in (-0.4, 0.3): C.append(box((sx * (W + 0.012), 1.24, z), (0.02, 0.1, 0.05), 0.006))            # hinges
        for k in range(9): C.append(cyl((sx * (W - 0.01), YM - 0.03, ZF + 0.15 + k * 0.34), (sx * (W + 0.012), YM - 0.03, ZF + 0.15 + k * 0.34), 0.014, None, 6))   # rivets along the waist
        # mudguard shelf running the whole length, boxed over each wheel
        shelf = [(-2.2, 0.82), (-1.95, 1.0), (-0.85, 1.0), (-0.7, 0.92), (0.75, 0.92), (0.9, 1.0), (1.95, 1.0), (2.15, 0.84), (2.13, 0.79), (1.93, 0.95), (0.92, 0.95), (0.77, 0.87), (-0.72, 0.87), (-0.87, 0.95), (-1.93, 0.95), (-2.17, 0.77)]
        B.append(plate(shelf, 'x', sx * 0.6 if False else sx * (W - 0.02), sx * 1.04, 0.01))
        B.append(box((sx * 1.035, 0.86, FA), (0.02, 0.2, 0.5), 0.006)); B.append(box((sx * 1.035, 0.86, RA), (0.02, 0.2, 0.5), 0.006))   # valances
        # sand channels strapped to the flank
        K.append(box((sx * (W + 0.045), 1.3, 0.95), (0.03, 0.3, 1.6), 0.008))
        for i in range(8):
            for dy in (-0.07, 0.07): C.append(cyl((sx * (W + 0.055), 1.3 + dy, 0.3 + i * 0.19), (sx * (W + 0.065), 1.3 + dy, 0.3 + i * 0.19), 0.035, None, 8))
        for z in (0.45, 1.45): C.append(box((sx * (W + 0.065), 1.3, z), (0.012, 0.36, 0.04), 0.004))
        # headlamp pods on the mudguards with brush guards
        B.append(cyl((sx * 0.84, 1.12, -1.75), (sx * 0.84, 1.12, -1.98), 0.1, 0.11, 14, 40, 0.01))
        LP.append(cyl((sx * 0.84, 1.12, -1.98), (sx * 0.84, 1.12, -1.995), 0.09, None, 14, 40))
        C.append(bent([(sx * 0.72, 1.02, -1.98), (sx * 0.72, 1.26, -2.04), (sx * 0.96, 1.26, -2.04), (sx * 0.96, 1.02, -1.98)], 0.012, 5, 0.04))
        TL.append(cyl((sx * 0.72, 1.2, ZT + 0.0), (sx * 0.72, 1.2, ZT + 0.03), 0.05, None, 10, 40))
        C.append(cyl((sx * 0.72, 1.2, ZT - 0.01), (sx * 0.72, 1.2, ZT + 0.015), 0.065, None, 10, 40))
    # wedge bonnet: flat plates up to the scuttle, shuttered nose, louvred top
    def bprof(w, yb, yt): return [(-w, yb), (w, yb), (w, yt - 0.1), (w - 0.14, yt), (-(w - 0.14), yt), (-w, yt - 0.1)]
    bon = poly_loft([(-2.22, bprof(0.6, 0.7, 1.02)), (-2.05, bprof(0.66, 0.7, 1.16)), (ZF, bprof(0.78, 0.7, 1.44))], 28, 'bonnet')
    modifier(bon, 'BEVEL', width=0.012, segments=1, limit_method='ANGLE', angle_limit=math.radians(25)); apply(bon); smooth(bon, 28)
    B.append(bon)
    sl = rot_x(-math.atan2(0.28, 1.1))
    for i in range(5): C.append(box((0, 1.22 + i * 0.045, -1.82 + i * 0.18), (0.9, 0.02, 0.1), 0.004, rot=rot_x(-0.25 - 0.4)))      # bonnet louvres
    for i in range(6): C.append(box((0, 0.74 + i * 0.058, -2.235 + i * 0.018), (1.0, 0.035, 0.03), 0.006, rot=rot_x(0.5)))            # radiator shutters
    B.append(box((0, 0.9, -2.2), (1.14, 0.44, 0.04), 0.01, rot=rot_x(0.3)))
    C.append(box((0, 0.66, -2.34), (1.9, 0.14, 0.1), 0.02))                                                   # bumper
    for sx in (-1, 1):
        C.append(bent([(sx * 0.5, 0.72, -2.38), (sx * 0.5, 0.72, -2.47), (sx * 0.6, 0.72, -2.47), (sx * 0.6, 0.72, -2.38)], 0.018, 6, 0.03))
        C.append(box((sx * 0.3, 0.9, -2.36), (0.05, 0.4, 0.05), 0.01))                                        # push-bar uprights
    C.append(box((0, 1.08, -2.37), (0.72, 0.05, 0.05), 0.01))
    C.append(bent([(-0.5, 1.2, -1.0), (-0.52, 1.3, -1.25), (0.52, 1.3, -1.25), (0.5, 1.2, -1.0)], 0.02, 6, 0.08))     # tow rope coiled over the scuttle
    B.append(box((0, 1.24, -0.83), (2 * (W - 0.1), 0.44, 0.25), 0.02))                                        # scuttle
    C.append(box((0, 1.28, -0.7), (1.5, 0.24, 0.02), 0.006))
    for dx in (-0.62, -0.28, -0.1): G.append(cyl((dx, 1.3, -0.69), (dx, 1.3, -0.683), 0.045, None, 12, 40))
    C.append(cyl((-0.45, 1.27, -0.75), (-0.45, 1.535, -0.47), 0.022, None, 10)); C.append(cyl((-0.45, 1.51, -0.5), (-0.45, 1.55, -0.455), 0.045, 0.04, 12))
    for dx, h in ((-0.58, 0.06), (-0.45, 0.06), (-0.3, 0.09)): C.append(box((dx, 0.93, -0.86), (0.07, h, 0.02), 0.006, rot=rot_x(0.5)))
    C.append(cyl((0.04, 0.95, -0.3), (0.07, 1.22, -0.22), 0.011, None, 6)); C.append(uvsphere((0.07, 1.22, -0.22), (0.025, 0.025, 0.025), 8, 6))
    # windscreen: a low glass strip and two armoured visor flaps propped open above it
    C.append(box((0, 1.5, -0.86), (1.56, 0.04, 0.04), 0.008)); C.append(box((0, 1.72, -0.84), (1.56, 0.04, 0.04), 0.008))
    for x in (-0.78, 0.0, 0.78): C.append(box((x, 1.61, -0.85), (0.04, 0.24, 0.04), 0.008))
    for sx in (-1, 1):
        G.append(box((sx * 0.39, 1.61, -0.85), (0.74, 0.2, 0.012), 0.0))
        B.append(box((sx * 0.39, 1.9, -1.02), (0.74, 0.03, 0.44), 0.008, rot=rot_x(0.5)))                     # visor flap
        C.append(box((sx * 0.39, 1.905, -1.04), (0.3, 0.012, 0.03), 0.0, rot=rot_x(0.5)))                     # vision slit
        C.append(cyl((sx * 0.7, 1.72, -0.86), (sx * 0.7, 1.84, -1.12), 0.01, None, 5))                        # prop
    # seats: plain pads on tube frames, a bench pad at the rear right
    for sx in (-0.45, 0.45):
        C.append(bent([(sx - 0.2, 0.86, 0.36), (sx - 0.2, 1.1, 0.36), (sx - 0.2, 1.1, -0.06), (sx - 0.2, 0.86, -0.06)], 0.016, 6, 0.04))
        C.append(bent([(sx + 0.2, 0.86, 0.36), (sx + 0.2, 1.1, 0.36), (sx + 0.2, 1.1, -0.06), (sx + 0.2, 0.86, -0.06)], 0.016, 6, 0.04))
        S.append(box((sx, 1.18, 0.15), (0.46, 0.12, 0.48), 0.03, 2))
        S.append(box((sx, 1.5, 0.47), (0.46, 0.5, 0.08), 0.03, 2, rot=rot_x(0.16)))
        for dx in (-0.2, 0.2): C.append(cyl((sx + dx, 1.12, 0.4), (sx + dx, 1.72, 0.52), 0.014, None, 6))
    C.append(box((0.5, 1.03, 1.3), (0.4, 0.26, 0.44), 0.02)); S.append(box((0.5, 1.2, 1.3), (0.46, 0.1, 0.5), 0.03, 2)); S.append(box((0.5, 1.46, 1.6), (0.46, 0.42, 0.08), 0.03, 2, rot=rot_x(0.14)))
    # the gun's pedestal between the seats, braced to the floor (the gun pivots at (0, 2.3, 0.25))
    C.append(cyl((0, YF, 0.25), (0, 2.22, 0.25), 0.045, 0.04, 10)); C.append(cyl((0, 2.14, 0.25), (0, 2.26, 0.25), 0.06, None, 10, 40, 0.008))
    for dx, dz in ((-0.3, 0.6), (0.3, 0.6), (0, -0.2)): C.append(cyl((dx, YF, 0.25 + dz), (0, 1.5, 0.25), 0.02, None, 6))
    C.append(cyl((0, YF, 0.25), (0, YF + 0.03, 0.25), 0.16, None, 12, 40))
    # stowage: camouflage net across the stern, crates and cans in the bed, tools on the right flank
    S.append(cyl((-0.74, 1.56, ZT - 0.12), (0.74, 1.56, ZT - 0.12), 0.13, None, 12, None)); S[-1] = displace_noise(S[-1], 0.02, 14, 3)
    for x in (-0.4, 0.4): C.append(at(torus((0, 0, 0), 0.135, 0.01, 12, 4), Matrix.Translation((x, 1.56, ZT - 0.12)) @ Matrix.Rotation(math.pi / 2, 4, 'Y')))
    K.append(box((-0.5, 1.02, 1.05), (0.42, 0.34, 0.6), 0.012)); K.append(box((-0.5, 1.2, 1.05), (0.44, 0.03, 0.62), 0.008)); C.append(box((-0.5, 1.03, 0.74), (0.12, 0.03, 0.02), 0.004))
    for i in range(2): K.append(box((-0.5, 1.08, 1.5 + i * 0.2), (0.34, 0.46, 0.15), 0.03)); K.append(cyl((-0.42, 1.31, 1.5 + i * 0.2), (-0.42, 1.35, 1.5 + i * 0.2), 0.03, None, 8))
    B.append(plate([(ZT - 0.25, YS), (ZT, YS + 0.3), (ZT, YB - 0.06), (ZT - 0.04, YB - 0.06), (ZT - 0.04, YS + 0.31), (ZT - 0.27, YS + 0.03)], 'x', -(W - 0.05), W - 0.05, 0.008))   # stern plate
    C.append(box((0, 1.15, ZT + 0.005), (0.6, 0.5, 0.012), 0.006)); C.append(box((0.24, 1.15, ZT + 0.02), (0.03, 0.1, 0.03), 0.006))
    C.append(cyl((0, 0.62, ZT - 0.1), (0, 0.6, ZT + 0.16), 0.03, None, 8))
    C.append(cyl((-0.86, 1.52, 1.75), (-0.86, 1.9, 1.75), 0.02, 0.012, 6)); C.append(box((-0.86, 1.48, 1.75), (0.08, 0.06, 0.08), 0.01))        # aerial base
    # chassis and running gear
    for sx in (-1, 1):
        C.append(box((sx * 0.4, 0.6, -0.05), (0.09, 0.15, 4.2), 0.012))
        for z in (FA, RA):
            C.append(box((sx * 0.56, 0.5, z), (0.07, 0.035, 1.05), 0.008, fn=lambda x, y, z_: (x, y + 0.45 * z_ * z_, z_)))
            C.append(cyl((sx * 0.5, 0.43, z + 0.12), (sx * 0.44, 0.85, z + 0.2), 0.03, None, 8))
    for z in (-2.0, -0.9, 0.3, 1.0, 1.9): C.append(box((0, 0.6, z), (0.86, 0.1, 0.08), 0.01))
    for z in (FA, RA):
        C.append(cyl((-0.86, 0.43, z), (0.86, 0.43, z), 0.055, None, 10)); C.append(uvsphere((0.0, 0.43, z), (0.16, 0.15, 0.17), 12, 8))
    C.append(cyl((0.0, 0.45, FA + 0.15), (0.0, 0.6, RA - 0.15), 0.03, None, 8))
    C.append(box((0, 0.64, -1.5), (0.5, 0.26, 0.75), 0.05)); C.append(box((0.3, 0.63, 1.5), (0.6, 0.22, 0.55), 0.04))
    C.append(bent([(-0.3, 0.68, -1.2), (-0.72, 0.8, -0.9), (-(W + 0.07), 0.8, -0.6), (-(W + 0.07), 0.8, 0.9)], 0.035, 8, 0.1))     # side exhaust with a heat shield
    C.append(cyl((-(W + 0.07), 0.8, -0.2), (-(W + 0.07), 0.8, 0.5), 0.07, None, 10, 40, 0.01))
    for name, obs, ao in (('jeepb_body', B, (0.35, 0.75)), ('jeepb_chassis', C, (0.25, 0.6)), ('jeepb_seats', S, (0.25, 0.7)), ('jeepb_glass', G, None),
                          ('jeepb_kit', K, (0.2, 0.6)), ('jeepb_lamps', LP, None), ('jeepb_tail', TL, None)):
        part(name, *obs)
        if ao: AO[name] = ao
    # heavy machine gun: long finned barrel, big muzzle brake, box feed on the left, twin grips (pivot at the origin)
    mg = [box((0, 0.05, 0.12), (0.1, 0.13, 0.6), 0.012), cyl((0, 0.07, -0.18), (0, 0.07, -1.25), 0.02, None, 10),
          cyl((0, 0.07, -1.25), (0, 0.07, -1.4), 0.05, 0.035, 10, 40, 0.006), box((0, 0.07, -1.33), (0.13, 0.03, 0.06), 0.004),
          box((0, 0.127, 0.0), (0.11, 0.025, 0.26), 0.006), box((0, 0.15, 0.36), (0.012, 0.07, 0.012)), cyl((0, 0.08, -1.2), (0, 0.2, -1.2), 0.008, None, 4),   # sights: on the receiver (top 0.115) and down into the barrel (they floated 2 and 6 cm over them)
         
          box((0, -0.035, 0.03), (0.13, 0.07, 0.24), 0.012), cyl((0, -0.14, 0.0), (0, -0.04, 0.0), 0.034, None, 10), cyl((0.045, 0.02, 0.1), (0.14, 0.02, 0.1), 0.012, None, 6)]   # (feed cover and cocking handle seated on the receiver: they floated 2.5 and 10 mm off it)
    for i in range(14): mg.append(cyl((0, 0.07, -0.22 - i * 0.045), (0, 0.07, -0.235 - i * 0.045), 0.034, None, 10))      # cooling fins
    for sx in (-1, 1):
        mg.append(cyl((sx * 0.05, 0.0, 0.42), (sx * 0.05, 0.0, 0.56), 0.016, None, 6)); mg.append(cyl((sx * 0.05, -0.06, 0.56), (sx * 0.05, 0.08, 0.56), 0.018, None, 6))
    part('jeepb_mg', *mg); AO['jeepb_mg'] = (0.1, 0.5)
    part('jeepb_mgbox', box((-0.17, 0.02, 0.0), (0.16, 0.26, 0.34), 0.012), box((-0.17, 0.16, 0.0), (0.165, 0.02, 0.35), 0.006), box((-0.075, 0.1, 0.02), (0.1, 0.012, 0.06)),
         box((-0.12, -0.12, 0.0), (0.2, 0.02, 0.24), 0.004))
    AO['jeepb_mgbox'] = (0.1, 0.5)

def build_tank_b():
    """The other side's tank: low hull with a long shallow glacis, a rounded cast turret ringed with handrails and
    armour bricks, six big spoked road wheels a side, gill-plate skirts, fuel drums and a log across the stern. Same
    turret ring, gun trunnion, roof-gun pivot and track gauge as the MBT-4, so the game treats the two alike."""
    box = box1                                   # one-step bevels (see box1)
    H, HG, HS, HL, HT = [], [], [], [], []
    def hull_poly(yb, yt, ys, inset=0.0):
        ys = min(max(ys, yb + 0.01), yt - 0.02)
        w0, w1 = 1.12 - inset, 1.8 - inset
        return [(-w0, yb), (w0, yb), (w0, ys), (w1, ys), (w1, yt - 0.04), (w1 - 0.1, yt), (-w1 + 0.1, yt), (-w1, yt - 0.04), (-w1, ys), (-w0, ys)]
    st = [(-3.4, hull_poly(0.86, 0.94, 1.16, 0.1)), (-3.25, hull_poly(0.66, 1.0, 1.16)), (-2.9, hull_poly(0.46, 1.08, 1.16)), (-1.55, hull_poly(0.44, 1.42, 1.16)),
          (2.75, hull_poly(0.44, 1.42, 1.16)), (3.1, hull_poly(0.56, 1.34, 1.16)), (3.2, hull_poly(0.7, 1.26, 1.16, 0.04))]
    hull = poly_loft(st, 35, 'hullb')
    modifier(hull, 'BEVEL', width=0.02, segments=2, limit_method='ANGLE', angle_limit=math.radians(25)); apply(hull); smooth(hull, 35)
    H.append(hull)
    gl = rot_x(-math.atan2(0.34, 1.35))
    def glacis(x, z, lift=0.0): return (x, 1.42 - (-1.55 - z) * 0.252 + lift, z)
    for sx in (-1, 1):
        H.append(box(glacis(sx * 0.72, -2.2, 0.06), (1.5, 0.12, 0.035), 0.008, rot=gl @ rot_y(sx * 0.42)))           # V splash board
        for i in range(4):                                                                                    # armour bricks on the glacis
            for r in range(2): H.append(box(glacis(sx * (0.3 + i * 0.36), -2.55 - r * 0.24, 0.035), (0.32, 0.07, 0.2), 0.012, rot=gl))
        HL.append(cyl((sx * 0.95, 1.2, -2.86), (sx * 0.95, 1.21, -2.875), 0.085, None, 14, 40)); H.append(cyl((sx * 0.95, 1.2, -2.7), (sx * 0.95, 1.2, -2.86), 0.1, None, 14, 40, 0.01))
        HG.append(bent([(sx * 0.8, 1.1, -2.72), (sx * 0.8, 1.34, -2.9), (sx * 1.1, 1.34, -2.9), (sx * 1.1, 1.1, -2.72)], 0.014, 5, 0.04))
        H.append(box((sx * 1.46, 1.0, -3.2), (0.66, 0.03, 0.5), 0.01, rot=rot_x(-0.75)))                      # rounded-off front mudguards
        HG.append(box((sx * 1.46, 0.78, -3.34), (0.62, 0.22, 0.02), 0.004))
        H.append(box((sx * 1.82, 1.26, 0.1), (0.04, 0.26, 6.0), 0.01))
        for z in (-3.38, 3.22):
            x = sx * 0.8; d = -1 if z < 0 else 1
            HG.append(bent([(x - 0.1, 0.84, z), (x - 0.1, 0.84, z + d * 0.16), (x + 0.1, 0.84, z + d * 0.16), (x + 0.1, 0.84, z)], 0.03, 6, 0.05))    # tow hooks
        # skirts: gill plates angled out over the front half, plain rubber behind
        for k in range(4):
            z = -2.55 + k * 0.6
            H.append(box((sx * 1.9, 0.95, z), (0.03, 0.5, 0.56), 0.008, rot=rot_y(-sx * 0.45)))
            HG.append(cyl((sx * 1.8, 1.16, z + 0.22), (sx * 1.84, 1.16, z + 0.22), 0.02, None, 6))
        HG.append(plate([(-0.2, 1.18), (-0.2, 0.86), (2.9, 0.86), (2.9, 1.18)], 'x', sx * 1.8, sx * 1.83, 0.006))
        for i in range(5): HG.append(box((sx * 1.835, 1.02, 0.1 + i * 0.6), (0.012, 0.3, 0.03), 0.0))
        # running gear behind the tracks
        for k in range(6):
            z = -2.35 + k * 0.92
            HG.append(box((sx * 1.15, 0.5, z + 0.2), (0.07, 0.1, 0.5), 0.02, rot=rot_x(0.45))); HG.append(cyl((sx * 1.1, 0.6, z + 0.42), (sx * 1.2, 0.6, z + 0.42), 0.09, None, 10))
        HG.append(cyl((sx * 1.08, 0.74, 3.0), (sx * 1.22, 0.74, 3.0), 0.28, 0.24, 16, 40, 0.01)); HG.append(cyl((sx * 1.08, 0.72, -3.0), (sx * 1.22, 0.72, -3.0), 0.15, None, 12))
        HT.append(cyl((sx * 1.55, 1.2, 3.12), (sx * 1.55, 1.2, 3.15), 0.05, None, 10, 40)); HG.append(cyl((sx * 1.55, 1.2, 3.1), (sx * 1.55, 1.2, 3.13), 0.065, None, 10, 40))
    # fenders: flat fuel cells down the right, stowage boxes down the left
    for i in range(3):
        H.append(box((1.5, 1.5, -0.9 + i * 1.15), (0.5, 0.14, 1.05), 0.03)); HG.append(cyl((1.5, 1.57, -0.9 + i * 1.15 - 0.3), (1.5, 1.6, -0.9 + i * 1.15 - 0.3), 0.05, None, 8))
        if i < 2: HG.append(tube([(1.5, 1.58, -0.9 + i * 1.15 + 0.4), (1.62, 1.6, -0.9 + i * 1.15 + 0.58), (1.5, 1.58, -0.9 + (i + 1) * 1.15 - 0.4)], 0.012, 5))
    for zc, ln in ((-0.7, 1.2), (0.8, 1.0), (2.1, 0.9)):
        H.append(box((-1.5, 1.52, zc), (0.5, 0.18, ln), 0.02)); H.append(box((-1.5, 1.62, zc), (0.52, 0.025, ln + 0.02), 0.01))
        for dz in (-ln * 0.3, ln * 0.3): HG.append(box((-1.76, 1.56, zc + dz), (0.02, 0.07, 0.04), 0.005))
    # driver's hatch on the centre line with a single wide periscope
    H.append(cyl((0, 1.24, -2.25), (0, 1.3, -2.25), 0.36, 0.33, 22, 40, 0.01))
    H.append(box((0, 1.3, -2.6), (0.34, 0.1, 0.12), 0.012)); HG.append(box((0, 1.31, -2.665), (0.28, 0.05, 0.012), 0.0))
    HG.append(bent([(-0.12, 1.3, -2.15), (-0.12, 1.34, -2.15), (0.12, 1.34, -2.15), (0.12, 1.3, -2.15)], 0.01, 5, 0.02))
    # engine deck: mesh-covered grilles, a side exhaust, filler caps
    H.append(box((0, 1.45, 1.9), (2.0, 0.06, 1.7), 0.015))
    for x, zc, sz in ((-0.5, 1.5, (0.8, 0.02, 0.7)), (0.5, 1.5, (0.8, 0.02, 0.7)), (0, 2.35, (1.7, 0.02, 0.6))):
        HG.append(box((x, 1.485, zc), sz, 0.004))
        nx, nz = int(sz[0] / 0.1), int(sz[2] / 0.1)
        for i in range(1, nx): H.append(box((x - sz[0] / 2 + i * sz[0] / nx, 1.5, zc), (0.015, 0.012, sz[2]), 0.0))
        for i in range(1, nz): H.append(box((x, 1.4985, zc - sz[2] / 2 + i * sz[2] / nz), (sz[0], 0.009, 0.015), 0.0))   # (3 mm under the bars across them: in one plane, every crossing z-fought)
        H.append(box((x, 1.495, zc - sz[2] / 2), (sz[0] + 0.04, 0.03, 0.03), 0.006)); H.append(box((x, 1.495, zc + sz[2] / 2), (sz[0] + 0.04, 0.03, 0.03), 0.006))
    HG.append(box((-1.82, 1.2, 2.2), (0.1, 0.16, 0.5), 0.02)); HG.append(box((-1.88, 1.2, 2.2), (0.02, 0.1, 0.42), 0.0))      # exhaust port and shroud
    H.append(cyl((0, 1.42, -0.1), (0, 1.46, -0.1), 1.26, 1.2, 36, 40, 0.01))
    # stern: two fuel drums on brackets, an unditching log under them, tow cable across the plate
    for sx in (-1, 1):
        HS_ = cyl((sx * 0.25, 1.52, 3.18), (sx * 1.35, 1.52, 3.18), 0.24, None, 16, 40, 0.02); H.append(HS_)
        for dx in (0.45, 1.15): HG.append(at(torus((0, 0, 0), 0.245, 0.014, 16, 4), Matrix.Translation((sx * dx, 1.52, 3.18)) @ Matrix.Rotation(math.pi / 2, 4, 'Y')))
        HG.append(box((sx * 0.8, 1.3, 3.14), (0.06, 0.2, 0.3), 0.01))
    HS.append(cyl((-1.3, 1.02, 3.32), (1.3, 1.02, 3.32), 0.11, None, 12, 40, 0.015))
    for x in (-0.9, 0.0, 0.9): HG.append(box((x, 1.02, 3.3), (0.05, 0.26, 0.26), 0.01))
    HG.append(bent([(-1.0, 0.8, 3.24), (-0.6, 0.72, 3.27), (0.6, 0.72, 3.27), (1.0, 0.8, 3.24)], 0.02, 6, 0.1))
    HS.append(cyl((-1.3, 1.6, 0.0), (-1.3, 1.6, 1.3), 0.02, None, 6)); HG.append(box((-1.3, 1.6, 1.42), (0.2, 0.02, 0.26), 0.006))       # shovel on the bins
    for name, obs, ao in (('tankb_hull', H, (0.5, 0.75)), ('tankb_hull_gear', HG, (0.3, 0.6)), ('tankb_hull_stow', HS, (0.2, 0.5)), ('tankb_lamps', HL, None), ('tankb_tail', HT, None)):
        part(name, *obs)
        if ao: AO[name] = ao

    # ---- turret: a cast dome, wider than long, flattened on top ----
    T, TG, TS, TC = [], [], [], []
    prof = [(0.0, 1.42, 1.62, 0.12), (0.12, 1.5, 1.7, 0.12), (0.3, 1.42, 1.62, 0.14), (0.48, 1.18, 1.36, 0.18), (0.6, 0.86, 1.0, 0.22), (0.66, 0.5, 0.6, 0.25)]   # y, half width, half length, centre z
    def dome_r(y):
        for (y0, a0, b0, c0), (y1, a1, b1, c1) in zip(prof, prof[1:]):
            if y0 <= y <= y1:
                f = (y - y0) / (y1 - y0); return a0 + (a1 - a0) * f, b0 + (b1 - b0) * f, c0 + (c1 - c0) * f
        return prof[-1][1:]
    def on_dome(az, y, out=0.0):       # az 0 = front (-Z), positive to the right (+X)
        a_, b_, c_ = dome_r(y)
        return ((a_ + out) * math.sin(az), y, c_ - (b_ + out) * math.cos(az))
    dome = loft([ring((0, y, c_), a_, b_, 2.2, 36, 'y') for y, a_, b_, c_ in prof])
    subsurf(dome, 1); T.append(dome)
    for i in range(-5, 6):                                 # armour bricks in two tiers round the front arc, leaving the gun clear
        az = i * 0.2
        if abs(i) < 2: continue
        for tier, y in enumerate((0.2, 0.4)):
            p_ = on_dome(az, y, 0.05)
            T.append(box(p_, (0.3, 0.2, 0.09), 0.012, rot=rot_y(-az) @ rot_x(-0.25 - tier * 0.35)))
    for sx in (-1, 1):                                     # handrails round the flanks and rear, smoke dischargers, aerial
        for a0 in (1.15, 1.75, 2.35):
            pts = [on_dome(sx * (a0 + t * 0.45), 0.36, 0.07) for t in (0, 0.5, 1.0)]
            ends = [on_dome(sx * a0, 0.36, 0.0), on_dome(sx * (a0 + 0.45), 0.36, 0.0)]
            TG.append(bent([ends[0]] + pts + [ends[1]], 0.016, 5, 0.04))
        for i in range(4):
            p_ = on_dome(sx * (0.62 + i * 0.09), 0.5, 0.04)
            TG.append(cyl(p_, (p_[0] + sx * 0.08, p_[1] + 0.2, p_[2] - 0.16), 0.045, None, 8))
        TG.append(cyl(on_dome(sx * 2.5, 0.56, -0.1), tuple(Vector(on_dome(sx * 2.5, 0.56, -0.1)) + Vector((0, 0.16, 0))), 0.04, 0.03, 8))
    # infra-red searchlight beside the gun, range-finder ears, wind sensor
    T.append(cyl((0.62, 0.52, -1.25), (0.62, 0.52, -1.5), 0.17, 0.19, 16, 40, 0.012)); TG.append(cyl((0.62, 0.52, -1.5), (0.62, 0.52, -1.515), 0.165, None, 16, 40))
    TG.append(box((0.62, 0.36, -1.3), (0.1, 0.14, 0.1), 0.02))
    # commander's cupola (right): low drum with vision blocks and a closed hatch
    cx, cz = 0.62, 0.55
    T.append(cyl((cx, 0.6, cz), (cx, 0.8, cz), 0.36, 0.33, 22, 40, 0.012)); T.append(cyl((cx, 0.8, cz), (cx, 0.85, cz), 0.28, 0.24, 20, 40, 0.01))
    for i in range(7):
        a = i / 7 * math.tau
        T.append(box((cx + math.cos(a) * 0.33, 0.73, cz + math.sin(a) * 0.33), (0.07, 0.06, 0.14), 0.008, rot=rot_y(-a))); TG.append(box((cx + math.cos(a) * 0.37, 0.735, cz + math.sin(a) * 0.37), (0.012, 0.03, 0.1), 0.0, rot=rot_y(-a)))
    T.append(cyl((0.2, 0.62, 0.95), (0.2, 0.9, 0.95), 0.09, None, 12, 40, 0.01)); T.append(box((0.2, 0.98, 0.95), (0.24, 0.18, 0.24), 0.03)); TG.append(box((0.2, 0.985, 0.825), (0.16, 0.1, 0.012), 0.0))
    # loader's hatch (left), open, with a tall ring for the gun (it pivots at (-0.62, 1.0, -0.3))
    hx, hz = -0.62, 0.4
    T.append(cyl((hx, 0.56, hz), (hx, 0.8, hz), 0.4, 0.37, 22, 40, 0.012)); TG.append(cyl((hx, 0.795, hz), (hx, 0.805, hz), 0.31, None, 20, 40))
    TG.append(at(torus((0, 0, 0), 0.43, 0.022, 26, 6), Matrix.Translation((hx, 0.86, hz)) @ Matrix.Rotation(math.pi / 2, 4, 'X')))
    for i in range(6):
        a = i / 6 * math.tau + 0.3
        TG.append(cyl((hx + math.cos(a) * 0.43, 0.76, hz + math.sin(a) * 0.43), (hx + math.cos(a) * 0.43, 0.86, hz + math.sin(a) * 0.43), 0.014, None, 5))
    T.append(cyl((hx, 1.1, hz + 0.39), (hx, 1.13, hz + 0.44), 0.31, None, 20, 40, 0.01)); TS.append(cyl((hx, 1.095, hz + 0.375), (hx, 1.1, hz + 0.39), 0.24, None, 16, 40))
    TG.append(bent([(hx, 0.86, hz - 0.43), (hx, 0.95, hz - 0.6), (hx, 0.92, hz - 0.7)], 0.03, 6, 0.04)); TG.append(cyl((hx, 0.86, hz - 0.7), (hx, 0.96, hz - 0.7), 0.035, None, 8))
    # rear: stowage bins following the curve, a snorkel tube lashed across, a tarpaulin
    for i in range(-2, 3):
        az = math.pi + i * 0.3
        T.append(box(on_dome(az, 0.3, 0.2), (0.42, 0.34, 0.36), 0.03, rot=rot_y(-az)))
        TG.append(box(on_dome(az, 0.36, 0.385), (0.1, 0.03, 0.02), 0.004, rot=rot_y(-az)))
    TC.append(cyl((-1.0, 0.72, 1.82), (1.0, 0.72, 1.82), 0.13, None, 14, 40, 0.012))
    for x in (-0.7, 0.7): TG.append(at(torus((0, 0, 0), 0.135, 0.012, 12, 4), Matrix.Translation((x, 0.72, 1.82)) @ Matrix.Rotation(math.pi / 2, 4, 'Y')))
    TS.append(cyl((-0.7, 0.62, 2.12), (0.5, 0.62, 2.12), 0.12, None, 12, None))
    for name, obs, ao in (('tankb_turret', T, (0.45, 0.75)), ('tankb_turret_gear', TG, (0.25, 0.6)), ('tankb_stow', TS, (0.2, 0.55)), ('tankb_cans', TC, (0.2, 0.55))):
        part(name, *obs); AO[name] = ao
    # mantlet: a narrow embrasure with a canvas boot; barrel with the fume extractor well forward
    mo = [box((0, 0, 0.0), (0.62, 0.62, 0.5), 0.08, 3), cyl((0.34, 0.06, -0.1), (0.34, 0.06, -0.5), 0.022, None, 8)]
    for i in range(5): mo.append(cyl((0, 0, -0.26 - i * 0.07), (0, 0, -0.33 - i * 0.07), 0.26 - i * 0.022, 0.25 - i * 0.022, 16, None))
    part('tankb_mantlet', *mo); AO['tankb_mantlet'] = (0.2, 0.5)
    b = [cyl((0, 0, -0.1), (0, 0, -4.7), 0.115, 0.08, 20), cyl((0, 0, -3.0), (0, 0, -3.75), 0.15, None, 20, bevel=0.03)]
    for z0, z1 in ((-0.7, -1.6), (-1.7, -2.9), (-3.85, -4.5)): b.append(cyl((0, 0, z0), (0, 0, z1), 0.125, 0.118, 20, bevel=0.008))
    for z in (-0.7, -1.65, -2.9, -3.85, -4.5): b.append(cyl((0, 0, z + 0.025), (0, 0, z - 0.025), 0.135, None, 20))
    b.append(cyl((0, 0, -4.62), (0, 0, -4.8), 0.1, 0.095, 20, bevel=0.008))
    part('tankb_barrel', *b); AO['tankb_barrel'] = (0.15, 0.4)
    # big road wheel: a dished disc with six spokes pressed into it (unit: diameter 1, width 1, axle along Z)
    rw = []
    for z0, z1 in ((-0.5, -0.12), (0.12, 0.5)): rw.append(cyl((0, 0, z0), (0, 0, z1), 0.43, None, 16, 40))
    rw.append(cyl((0, 0, -0.12), (0, 0, 0.12), 0.14, None, 10)); rw.append(cyl((0, 0, 0.5), (0, 0, 0.62), 0.13, 0.09, 10, 40))
    for i in range(6):
        a = i / 6 * math.tau
        rw.append(box((math.cos(a) * 0.25, math.sin(a) * 0.25, 0.51), (0.3, 0.09, 0.05), 0.0, rot=rot_z(a), fn=lambda x, y, z: (x, y * (1.3 - 0.8 * (x + 0.5)), z)))
    part('tankb_wheel', *rw); AO['tankb_wheel'] = (0.15, 0.6)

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

def build_heli_b():
    """The other side's helicopter: a heavier gunship. Two separate bubble canopies in tandem, round intakes with dust
    domes, drooping wings with two pylons each, a wheeled tricycle undercarriage instead of skids, a long nose probe and
    a five-blade rotor. Rotor hub, tail rotor, chin gun and rocket pods sit where the AH-9's do."""
    B, G, GL = [], [], []
    st = [(-3.7, 0.06, 0.06, 1.1, 2.0), (-3.45, 0.3, 0.26, 1.08, 2.2), (-2.9, 0.52, 0.5, 1.12, 2.4), (-2.2, 0.66, 0.68, 1.22, 2.6), (-1.3, 0.76, 0.86, 1.4, 2.8),
          (-0.4, 0.86, 1.0, 1.58, 3.0), (1.0, 0.86, 1.02, 1.62, 3.0), (1.8, 0.66, 0.78, 1.82, 2.6), (2.6, 0.42, 0.46, 2.02, 2.2), (4.0, 0.3, 0.32, 2.1, 2.0), (6.5, 0.17, 0.2, 2.15, 2.0)]
    fus = loft([ring((0, y, z), a_, b_, n, 28, 'z') for z, a_, b_, y, n in st]); subsurf(fus, 1); B.append(fus)
    # two bubbles: the gunner's low in the nose, the pilot's behind and above, each on a frame ring with ribs
    for (cx, cy, cz), (rx, ry, rz) in (((0, 1.5, -2.55), (0.46, 0.5, 0.62)), ((0, 1.98, -1.45), (0.5, 0.52, 0.7))):
        GL.append(uvsphere((cx, cy, cz), (rx, ry, rz), 18, 12, fn=lambda x, y, z: (x, max(y, -0.35), z)))
        B.append(loft([[(cx + (rx + 0.03) * math.cos(t) * k, cy - 0.35 * ry + dy, cz + (rz + 0.03) * math.sin(t) * k) for t in [i * math.tau / 24 for i in range(24)]] for dy, k in ((-0.1, 0.9), (0.0, 0.94), (0.03, 0.94))], False, False))
        for a in (0.0, math.pi / 2):                                                                          # ribs over the top
            B.append(tube([(cx + (rx + 0.012) * math.cos(a) * math.cos(t), cy + (ry + 0.012) * math.sin(t), cz + (rz + 0.012) * math.sin(a) * math.cos(t)) for t in [i * math.pi / 12 for i in range(-3, 16)]], 0.02, 5))
    # nose: long air-data probe with vanes, an optics box under it, the chin turret
    G.append(tube([(0.18, 1.2, -3.5), (0.2, 1.2, -4.6)], [0.02, 0.008], 5))
    for dz in (-4.0, -4.25): G.append(box((0.2, 1.2, dz), (0.16, 0.006, 0.05), 0.0)); G.append(box((0.2, 1.2, dz), (0.006, 0.16, 0.05), 0.0))
    B.append(box((-0.2, 0.92, -3.3), (0.3, 0.26, 0.36), 0.05, 3)); GL.append(box((-0.2, 0.92, -3.49), (0.2, 0.16, 0.012), 0.0))
    B.append(uvsphere((0, 0.8, -3.2), (0.22, 0.2, 0.22), 14, 8))
    for sx in (-1, 1): B.append(uvsphere((sx * 0.56, 1.25, -2.9), (0.08, 0.1, 0.16), 10, 6))                  # warning-receiver blisters
    # engines side by side high on the back, big round intakes with dust domes, exhausts out to the sides
    for sx in (-1, 1):
        B.append(loft([ring((sx * 0.46, 2.62, z), a_, b_, 2.2, 18, 'z') for z, a_, b_ in ((-0.9, 0.3, 0.3), (-0.6, 0.36, 0.36), (0.9, 0.36, 0.36), (1.6, 0.26, 0.26), (2.1, 0.12, 0.12))]))
        B.append(at(torus((0, 0, 0), 0.29, 0.045, 18, 6), Matrix.Translation((sx * 0.46, 2.62, -0.92))))
        G.append(uvsphere((sx * 0.46, 2.62, -0.98), (0.2, 0.2, 0.22), 12, 8))
        G.append(bent([(sx * 0.6, 2.62, 0.9), (sx * 0.9, 2.62, 1.05), (sx * 1.02, 2.6, 1.15)], 0.16, 10, 0.12))
        B.append(box((sx * 0.98, 2.6, 1.15), (0.16, 0.46, 0.6), 0.04))                                        # exhaust mixer box
        for i in range(4): G.append(box((sx * 1.065, 2.46 + i * 0.09, 1.15), (0.012, 0.05, 0.5), 0.0))
    B.append(loft([ring((0, 2.75, z), a_, b_, 3.0, 14, 'z') for z, a_, b_ in ((-0.4, 0.2, 0.16), (0.0, 0.34, 0.26), (0.5, 0.34, 0.26), (1.2, 0.2, 0.14))]))
    G.append(cyl((0, 2.95, 0.2), (0, 3.3, 0.2), 0.1, None, 12)); G.append(cyl((0, 3.05, 0.2), (0, 3.09, 0.2), 0.24, None, 16, 40, 0.008))
    # cabin: a door with a round window each side, two portholes
    for sx in (-1, 1):
        B.append(box((sx * 0.875, 1.6, 0.25), (0.035, 1.0, 0.9), 0.012))
        for z in (0.25, 1.0, -0.5): GL.append(cyl((sx * 0.87, 1.85, z), (sx * 0.9, 1.85, z), 0.17, None, 14, 40)); B.append(at(torus((0, 0, 0), 0.175, 0.02, 14, 4), Matrix.Translation((sx * 0.895, 1.85, z)) @ Matrix.Rotation(math.pi / 2, 4, 'Y')))
        G.append(box((sx * 0.9, 1.55, 0.6), (0.02, 0.12, 0.03), 0.006))
        # drooping wing, two pylons: rocket pod inboard, a quad launcher outboard, end plate
        B.append(box((sx * 1.3, 1.36, -0.45), (1.1, 0.11, 0.95), 0.04, fn=lambda x, y, z, sx=sx: (x, y - 0.38 * (x * sx + 0.5), z * (1 - 0.3 * (x * sx + 0.5)))))
        B.append(box((sx * 1.42, 1.18, -0.45), (0.06, 0.14, 0.5), 0.02))
        B.append(cyl((sx * 1.42, 0.98, 0.3), (sx * 1.42, 0.98, -1.05), 0.2, None, 16, 40, 0.02)); B.append(cyl((sx * 1.42, 0.98, 0.3), (sx * 1.42, 0.98, 0.55), 0.19, 0.06, 16, 40))
        B.append(cyl((sx * 1.42, 0.98, -1.05), (sx * 1.42, 0.98, -1.2), 0.2, 0.14, 16, 40)); G.append(cyl((sx * 1.42, 0.98, -1.2), (sx * 1.42, 0.98, -1.21), 0.13, None, 16, 40))
        B.append(box((sx * 1.85, 1.05, -0.45), (0.04, 0.5, 0.8), 0.012))                                      # end plate
        for dx in (-0.09, 0.09):
            for dy in (-0.09, 0.09):
                G.append(cyl((sx * 1.72 + dx, 0.84 + dy, 0.2), (sx * 1.72 + dx, 0.84 + dy, -0.95), 0.075, None, 8))
        G.append(box((sx * 1.715, 0.84, -0.4), (0.29, 0.3, 0.06), 0.01)); G.append(box((sx * 1.72, 1.0, -0.4), (0.05, 0.14, 0.4), 0.01))   # (the clamp ends inside the end plate: flush with its outer face, 1.87, it z-fought)
        # main undercarriage: braced leg and wheel under each side of the cabin
        G.append(bent([(sx * 0.7, 0.9, 0.5), (sx * 1.02, 0.5, 0.6), (sx * 1.05, 0.24, 0.6)], 0.05, 8, 0.1))
        G.append(cyl((sx * 0.7, 1.0, 1.1), (sx * 1.02, 0.45, 0.62), 0.03, None, 6)); G.append(cyl((sx * 0.6, 0.72, 0.1), (sx * 1.02, 0.42, 0.58), 0.03, None, 6))
        G.append(cyl((sx * 0.98, 0.24, 0.6), (sx * 1.18, 0.24, 0.6), 0.24, None, 16, 40, 0.05)); G.append(cyl((sx * 1.18, 0.24, 0.6), (sx * 1.2, 0.24, 0.6), 0.1, None, 10))
        B.append(box((sx * 0.5, 2.12, 4.6), (0.1, 0.16, 0.34), 0.02))
    # nose gear: twin wheels on an oleo
    G.append(cyl((0, 0.9, -2.3), (0, 0.2, -2.42), 0.045, None, 8)); G.append(cyl((0, 0.55, -2.36), (0, 0.9, -2.05), 0.025, None, 6))
    for sx in (-1, 1): G.append(cyl((sx * 0.04, 0.2, -2.42), (sx * 0.16, 0.2, -2.42), 0.2, None, 14, 40, 0.04))
    # tail: low stabilator, tall fin canted back, ventral strake with a bumper wheel, gearbox
    B.append(box((0, 1.95, 5.5), (2.2, 0.06, 0.6), 0.02, fn=lambda x, y, z: (x, y, z + 0.2 * abs(x))))
    B.append(poly_loft([(5.3, [(-0.07, 2.0), (0.07, 2.0), (0.07, 2.3), (-0.07, 2.3)]), (6.0, [(-0.06, 2.0), (0.06, 2.0), (0.05, 3.1), (-0.05, 3.1)]), (6.8, [(-0.04, 3.0), (0.04, 3.0), (0.03, 4.1), (-0.03, 4.1)])], 30))
    B.append(plate([(5.4, 1.98), (6.5, 2.0), (6.4, 1.5), (6.0, 1.56)], 'x', -0.03, 0.03, 0.008))
    G.append(cyl((-0.05, 1.5, 6.25), (0.05, 1.5, 6.25), 0.1, None, 10, 40, 0.02)); G.append(cyl((0, 1.6, 6.2), (0, 1.5, 6.25), 0.02, None, 5))
    B.append(cyl((-0.05, 3.0, 6.3), (0.2, 3.0, 6.3), 0.15, 0.1, 12, 40, 0.01))
    B.append(box((0, 2.36, 4.4), (0.18, 0.08, 4.0), 0.03))
    for z, y in ((3.0, 2.44), (5.0, 2.4)): G.append(plate([(z, y), (z + 0.3, y), (z + 0.2, y + 0.32), (z + 0.08, y + 0.32)], 'x', -0.008, 0.008, 0.0))
    part('helib_body', *B); AO['helib_body'] = (0.5, 0.7)
    part('helib_gear', *G); AO['helib_gear'] = (0.25, 0.6)
    part('helib_glass', *GL)
    # five-arm rotor head
    hub = [cyl((0, -0.06, 0), (0, 0.12, 0), 0.22, 0.17, 20, 40, 0.01), cyl((0, 0.12, 0), (0, 0.3, 0), 0.07, None, 8), uvsphere((0, 0.34, 0), (0.16, 0.07, 0.16), 12, 6), cyl((0, -0.22, 0), (0, -0.06, 0), 0.1, None, 10)]
    for i in range(5):
        Rm = Matrix.Rotation(i * math.tau / 5, 4, 'Y')
        hub.append(at(box((0, 0.02, -0.4), (0.18, 0.09, 0.42), 0.02), Rm)); hub.append(at(box((0, 0.02, -0.62), (0.24, 0.05, 0.12), 0.012), Rm))
        hub.append(at(cyl((0.18, -0.24, -0.22), (0.18, 0.0, -0.32), 0.014, None, 5), Rm))
    part('helib_hub', *hub); AO['helib_hub'] = (0.15, 0.5)
    tr = [cyl((-0.04, 0, 0), (0.1, 0, 0), 0.08, 0.05, 10)]
    for i in range(3):
        Rm = Matrix.Rotation(i * math.tau / 3, 4, 'X')
        tr.append(at(box((0.03, 0.46, 0), (0.022, 0.74, 0.2), 0.006, fn=lambda x, y, z: (x, y, z * (1 - 0.2 * (y + 0.5)))), Rm)); tr.append(at(cyl((0.03, 0.05, 0), (0.03, 0.12, 0), 0.03, None, 6), Rm))
    part('helib_trotor', *tr)
    gun = [uvsphere((0, -0.03, -0.05), (0.14, 0.12, 0.2), 10, 6)]                           # twin-barrel cannon in a slotted housing
    for sx in (-1, 1): gun.append(cyl((sx * 0.035, -0.04, -0.15), (sx * 0.035, -0.04, -1.05), 0.022, None, 8)); gun.append(cyl((sx * 0.035, -0.04, -0.95), (sx * 0.035, -0.04, -1.08), 0.034, None, 8))
    gun.append(box((0, -0.04, -0.6), (0.11, 0.035, 0.06), 0.008))
    part('helib_gun', *gun); AO['helib_gun'] = (0.1, 0.5)

# ================================================================= IFV, MOBILE AA, TRANSPORT HELICOPTER, EMPLACEMENTS
# The IFV's running gear is the tank's: the game draws its road wheels, idler, sprocket and track links from the
# tank_wheel / tank_tyre / tank_sprocket / tank_link meshes, so these hulls leave the bays behind the tracks open (swing
# arms, return rollers, final drives) and their skirts stop above the lower run. The mobile AA gun rides the tank's own
# hull: only its turret, guns and spinning search radar are here. The transport helicopter's rotor head, blades and tail
# rotor are the gunship's, drawn larger.
def ifv_poly(yb, yt, ys=1.04, w0=1.0, w1=1.62, inset=0.0, ch=0.06):
    """an IFV hull station: the tub between the tracks (half-width w0) under the sponsons over them (w1, from ys up)"""
    ys = min(max(ys, yb + 0.01), yt - 0.02)
    w0, w1 = w0 - inset, w1 - inset
    return [(-w0, yb), (w0, yb), (w0, ys), (w1, ys), (w1, yt - ch), (w1 - 2 * ch, yt), (-w1 + 2 * ch, yt), (-w1, yt - ch), (-w1, ys), (-w0, ys)]

def ifv_running_gear(HG, w0=1.0):
    """what shows behind an IFV's tracks (road wheels at z -2.1 + i * 0.84, y 0.36; idler z -2.7, sprocket z 2.7 at y
    0.62): a trailing arm from its torsion-bar housing to each axle stub, three return rollers under the top run, the
    final drive and the idler's tensioner. It sits in the wheels' shadow, so the arms' round parts are coarse: 8 sides,
    the final drive 12 and unbevelled (10 and 16 bevelled had cost ~440 triangles a vehicle no one saw); the return
    rollers keep 10, where shaft and hub weld into one piece the far level draws as one box (apart, two)"""
    for sx in (-1, 1):
        for i in range(6):
            z = -2.1 + i * 0.84
            HG.append(box((sx * (w0 + 0.05), 0.46, z + 0.18), (0.08, 0.09, 0.44), 0.02, rot=rot_x(-0.5)))
            HG.append(cyl((sx * w0, 0.36, z), (sx * (w0 + 0.12), 0.36, z), 0.075, None, 8))
            HG.append(cyl((sx * (w0 - 0.02), 0.56, z + 0.36), (sx * (w0 + 0.1), 0.56, z + 0.36), 0.082, None, 8))   # (0.082: an octagon's corners on its axes made 0.085 measure past LOD_DROP's far share, and the far level kept all twelve)
        for z in (-1.26, 0.42, 1.68):
            HG.append(cyl((sx * w0, 0.82, z), (sx * (w0 + 0.42), 0.82, z), 0.065, None, 10))
            HG.append(cyl((sx * w0, 0.82, z), (sx * (w0 + 0.06), 0.82, z), 0.09, None, 10))
        HG.append(cyl((sx * w0, 0.62, 2.7), (sx * (w0 + 0.14), 0.62, 2.7), 0.26, 0.22, 12))
        HG.append(cyl((sx * w0, 0.62, -2.7), (sx * (w0 + 0.12), 0.62, -2.7), 0.14, None, 12))
        HG.append(box((sx * (w0 + 0.04), 0.55, -2.42), (0.08, 0.1, 0.5), 0.015, rot=rot_x(-0.25)))

def bolt_row(L, p0, p1, n, r=0.016, axis=(1, 0, 0), h=0.02):
    """n bolt heads from p0 to p1, standing h out along axis"""
    for i in range(n):
        t = i / max(1, n - 1)
        p = Vector(p0).lerp(Vector(p1), t)
        L.append(cyl(tuple(p), tuple(p + Vector(axis) * h), r, None, 6))

def build_apc():
    """IFV-6: a tracked infantry fighting vehicle carrying a squad: tall slab-sided hull with appliqué armour, a long
    glacis with the engine to the right and the driver to the left, a one-man turret with a 30 mm cannon and a twin
    missile box, a big ramp at the back. Hull space: -Z forward, ground at y = 0, tracks centred on x = +-1.35 (road
    wheels z -2.1 + i * 0.84 at y 0.36, 0.62 across; idler z -2.7, sprocket z 2.7, both at y 0.62); turret space: ring
    at y = 0 (hull 0, 1.75, -0.7); gun space: trunnion at the origin (turret 0, 0.35, -0.8), bore along -Z, muzzle at
    z -2.25."""
    box = box1                                   # one-step bevels (see box1)
    H, HG, HL = [], [], []          # paint, dark steel, lenses and glass
    st = [(-3.05, ifv_poly(0.84, 1.12, inset=0.1)), (-2.92, ifv_poly(0.62, 1.17)), (-2.6, ifv_poly(0.44, 1.31)),
          (-1.5, ifv_poly(0.42, 1.75)), (2.85, ifv_poly(0.42, 1.75)), (3.0, ifv_poly(0.48, 1.71, inset=0.03))]
    hull = poly_loft(st, 35, 'apc_hull')
    modifier(hull, 'BEVEL', width=0.025, segments=2, limit_method='ANGLE', angle_limit=math.radians(25)); apply(hull); smooth(hull, 35)
    H.append(hull)
    gl = rot_x(-math.atan(0.4))                                   # the glacis plane
    G4 = gl.to_4x4()
    def glacis(x, z, lift=0.0): return (x, 1.75 - (-1.5 - z) * 0.4 + lift, z)
    def on_glacis(ob, x, z, lift=0.0): return at(ob, Matrix.Translation(glacis(x, z, lift)) @ G4)
    # driver's hatch (left) with three periscopes ahead of it
    H.append(on_glacis(cyl((0, 0, 0), (0, 0.07, 0), 0.31, 0.29, 22, 40, 0.01), -0.68, -1.95))
    HG.append(on_glacis(bent([(-0.12, 0.07, 0.1), (-0.12, 0.11, 0.1), (0.12, 0.11, 0.1), (0.12, 0.07, 0.1)], 0.01, 5, 0.02), -0.68, -1.95))
    HG.append(on_glacis(box((0, 0.05, 0.33), (0.22, 0.08, 0.08), 0.01), -0.68, -1.95))
    for i in range(3):
        x = -0.68 + (i - 1) * 0.2
        H.append(on_glacis(box((0, 0.05, 0), (0.15, 0.1, 0.1), 0.01), x, -2.36 + abs(i - 1) * 0.03))
        HL.append(on_glacis(box((0, 0.06, -0.052), (0.11, 0.05, 0.008), 0.0), x, -2.36 + abs(i - 1) * 0.03))
    # engine access plate (right) with its louvred air intake and bolts round the edge
    H.append(on_glacis(box((0, 0.02, 0), (1.0, 0.04, 0.95), 0.012), 0.62, -2.0))
    for i in range(7): HG.append(on_glacis(box((0, 0.05, -0.33 + i * 0.11), (0.7, 0.02, 0.05), 0.004, rot=rot_x(0.5)), 0.62, -2.0))
    for dz in (-0.42, 0.42): bolt_row(HG, (-0.45, 0.04, dz), (0.45, 0.04, dz), 6, 0.014, (0, 1, 0))
    HG[-12:] = [on_glacis(o, 0.62, -2.0) for o in HG[-12:]]
    # trim vane folded flat across the lower glacis, its hinges, the tow cable along it
    H.append(on_glacis(box((0, 0.03, 0), (2.3, 0.03, 0.34), 0.01), 0, -2.7, 0.04))
    for x in (-0.9, 0.0, 0.9): HG.append(on_glacis(cyl((x - 0.1, 0.0, 0.17), (x + 0.1, 0.0, 0.17), 0.03, None, 8), 0, -2.7, 0.04))
    HG.append(bent([(-1.15, 1.2, -2.86), (-1.25, 1.32, -2.6), (-1.25, 1.58, -1.9), (-1.05, 1.62, -1.75)], 0.02, 6, 0.08))
    for sx in (-1, 1):
        # headlight clusters on the sponson noses, in a bar guard
        H.append(box((sx * 1.3, 1.22, -2.96), (0.32, 0.16, 0.14), 0.02))
        HL.append(cyl((sx * 1.36, 1.22, -3.03), (sx * 1.36, 1.22, -3.045), 0.055, None, 14, 40))
        HL.append(cyl((sx * 1.21, 1.22, -3.03), (sx * 1.21, 1.22, -3.045), 0.04, None, 12, 40))
        HG.append(bent([(sx * 1.12, 1.13, -2.98), (sx * 1.12, 1.36, -3.1), (sx * 1.48, 1.36, -3.1), (sx * 1.48, 1.13, -2.98)], 0.015, 5, 0.04))
        H.append(box((sx * 1.38, 1.0, -3.1), (0.64, 0.03, 0.36), 0.01, rot=rot_x(-0.45)))                       # front mudguards
        HG.append(box((sx * 1.38, 0.84, -3.27), (0.6, 0.2, 0.02), 0.004, rot=rot_x(-0.2)))                     # rubber flap
        HG.append(box((sx * 0.62, 0.66, -2.86), (0.16, 0.18, 0.08), 0.015, rot=rot_x(-0.7)))                   # tow eyes
        HG.append(at(torus((0, 0, 0), 0.06, 0.02, 12, 6), Matrix.Translation((sx * 0.62, 0.62, -2.96)) @ Matrix.Rotation(math.pi / 2, 4, 'Y')))
        # armoured skirts: six panels over the upper run, bolted, the first raked over the idler
        for k in range(6):
            z0 = -2.9 + k * 0.97; z1 = z0 + 0.95
            pts = [(z0, 1.12), (z0 + 0.3, 0.68), (z1 - 0.12, 0.66), (z1, 0.72), (z1, 1.12)] if k == 0 else \
                  [(z0, 1.12), (z0, 0.72), (z0 + 0.12, 0.66), (z1 - 0.12, 0.66), (z1, 0.72), (z1, 1.12)]
            H.append(plate(pts, 'x', sx * 1.625, sx * 1.675, 0.008))
            for dz in (0.2, 0.75): HG.append(cyl((sx * 1.67, 1.05, z0 + dz), (sx * 1.69, 1.05, z0 + dz), 0.018, None, 6))
        H.append(box((sx * 1.645, 1.125, 0.0), (0.09, 0.03, 5.82), 0.008))
        # appliqué tiles over the front half of the hull sides, the firing ports and vision blocks behind them
        for k in range(3):
            z = -2.25 + k * 0.74
            top = lambda zz: min(1.67, glacis(0, zz)[1] - 0.1)          # (under the glacis's line where it runs forward)
            H.append(plate([(z - 0.35, 1.17), (z + 0.35, 1.17), (z + 0.35, top(z + 0.35)), (z - 0.35, top(z - 0.35))], 'x', sx * 1.62, sx * 1.67, 0.01))
            for dy in (-0.18, 0.18):
                for dz in (-0.27, 0.27):
                    if 1.42 + dy < top(z + dz) - 0.05: HG.append(cyl((sx * 1.67, 1.42 + dy, z + dz), (sx * 1.685, 1.42 + dy, z + dz), 0.016, None, 6))
        for z in (0.45, 1.25, 2.05):
            H.append(cyl((sx * 1.6, 1.4, z), (sx * 1.68, 1.4, z), 0.085, 0.08, 14, 40, 0.008))
            HG.append(cyl((sx * 1.68, 1.4, z), (sx * 1.7, 1.4, z), 0.045, None, 10))
            H.append(box((sx * 1.48, 1.79, z), (0.14, 0.09, 0.2), 0.01))
            HL.append(box((sx * 1.555, 1.79, z), (0.008, 0.05, 0.14), 0.0))
        for z in (-0.5, 0.85, 2.45): H.append(at(torus((0, 0, 0), 0.05, 0.015, 10, 5), Matrix.Translation((sx * 1.5, 1.77, z)) @ Matrix.Rotation(math.pi / 2, 4, 'Y')))   # lifting eyes
        # rear: stowage bins on the sponsons either side of the ramp, tail lamps in guards, mud flaps
        H.append(box((sx * 1.27, 1.36, 3.12), (0.6, 0.48, 0.24), 0.02))
        HG.append(box((sx * 1.27, 1.6, 3.13), (0.62, 0.03, 0.26), 0.008))
        for dx in (-0.18, 0.18): HG.append(box((sx * 1.27 + dx, 1.5, 3.245), (0.05, 0.07, 0.02), 0.004))
        HL.append(box((sx * 1.42, 1.67, 3.02), (0.14, 0.07, 0.03), 0.008))
        HL.append(box((sx * 1.22, 1.67, 3.02), (0.08, 0.07, 0.03), 0.008))
        HG.append(bent([(sx * 1.1, 1.62, 3.01), (sx * 1.1, 1.73, 3.08), (sx * 1.54, 1.73, 3.08), (sx * 1.54, 1.62, 3.01)], 0.012, 5, 0.03))
        HG.append(box((sx * 1.38, 0.76, 3.06), (0.58, 0.42, 0.02), 0.004))
        HG.append(bent([(sx * 0.62, 0.62, 3.0), (sx * 0.62, 0.62, 3.14), (sx * 0.78, 0.62, 3.14), (sx * 0.78, 0.62, 3.0)], 0.028, 6, 0.04))
    # exhaust (right side, behind the engine): louvred grille on the hull side, the outlet turned down
    H.append(box((1.65, 1.46, -1.9), (0.05, 0.38, 0.62), 0.01))
    for i in range(5): HG.append(box((1.68, 1.33 + i * 0.065, -1.9), (0.02, 0.025, 0.52), 0.004))
    HG.append(bent([(1.62, 1.28, -1.45), (1.72, 1.28, -1.45), (1.74, 1.16, -1.3)], 0.07, 10, 0.06))
    # roof: turret ring, the troops' periscopes, the rear cargo hatch, aerials and grab rails
    H.append(cyl((0, 1.73, -0.7), (0, 1.78, -0.7), 0.86, 0.84, 36, 40, 0.01))
    H.append(box((0, 1.765, 1.75), (1.15, 0.05, 1.2), 0.03))
    HG.append(box((0, 1.765, 1.75), (1.2, 0.035, 1.25), 0.01))
    for x in (-0.38, 0.0, 0.38): HG.append(cyl((x - 0.12, 1.79, 1.13), (x + 0.12, 1.79, 1.13), 0.035, None, 8))
    HG.append(bent([(-0.15, 1.79, 2.25), (-0.15, 1.83, 2.25), (0.15, 1.83, 2.25), (0.15, 1.79, 2.25)], 0.012, 5, 0.02))
    for x in (-0.3, 0.3):
        H.append(box((x, 1.83, 1.55), (0.16, 0.08, 0.16), 0.01)); HL.append(box((x, 1.84, 1.465), (0.12, 0.04, 0.008), 0.0))
    for sx in (-1, 1):
        HG.append(cyl((sx * 1.3, 1.74, 2.72), (sx * 1.3, 1.86, 2.72), 0.05, 0.035, 8))
        HG.append(bent([(sx * 1.18, 1.75, 2.35), (sx * 1.18, 1.83, 2.42), (sx * 1.18, 1.83, 2.78), (sx * 1.18, 1.75, 2.85)], 0.015, 5, 0.04))
    HG.append(cyl((-0.95, 1.74, -1.0), (-0.95, 1.86, -1.0), 0.07, 0.05, 10))               # NBC filter / ventilator cap
    HG.append(uvsphere((-0.95, 1.88, -1.0), (0.08, 0.04, 0.08), 10, 5))
    # rear: the troop ramp in a heavy frame, a door in it with its own vision block and firing port, hinges and steps
    H.append(box((0, 1.05, 3.03), (1.66, 1.18, 0.06), 0.015))
    H.append(box((0, 1.06, 3.065), (1.5, 1.02, 0.02), 0.006))
    H.append(box((-0.36, 1.08, 3.085), (0.6, 0.92, 0.025), 0.008))
    HG.append(box((-0.62, 1.1, 3.1), (0.04, 0.1, 0.03), 0.006))
    H.append(box((-0.36, 1.48, 3.1), (0.16, 0.09, 0.05), 0.008)); HL.append(box((-0.36, 1.48, 3.128), (0.12, 0.05, 0.008), 0.0))
    H.append(cyl((0.45, 1.25, 3.06), (0.45, 1.25, 3.12), 0.08, 0.075, 14, 40, 0.008)); HG.append(cyl((0.45, 1.25, 3.12), (0.45, 1.25, 3.135), 0.042, None, 10))
    for x in (-0.6, 0.0, 0.6): HG.append(cyl((x - 0.16, 0.5, 3.07), (x + 0.16, 0.5, 3.07), 0.05, None, 10))
    for x in (-0.72, 0.72): HG.append(box((x, 0.68, 3.09), (0.04, 0.3, 0.04), 0.006))
    HG.append(box((0.45, 0.8, 3.11), (0.36, 0.03, 0.08), 0.006))                           # step
    HG.append(cyl((0.72, 1.55, 3.06), (0.72, 1.55, 3.1), 0.03, None, 8))                  # ramp latch
    HG.append(box((1.0, 1.24, 3.04), (0.18, 0.16, 0.08), 0.012))                          # infantry telephone
    ifv_running_gear(HG)
    for name, obs, ao in (('apc_hull', H, (0.5, 0.75)), ('apc_hull_gear', HG, (0.3, 0.6)), ('apc_lamps', HL, None)):
        part(name, *obs)
        if ao: AO[name] = ao

    # ---- turret: one-man, faceted, missile box on the left ----
    T, TG = [], []
    def tp(w, yt, yb=0.02, k=0.14): return [(-w, yb), (w, yb), (w, yb + 0.55 * (yt - yb)), (w - k, yt), (-w + k, yt), (-w, yb + 0.55 * (yt - yb))]
    body = poly_loft([(-0.86, tp(0.5, 0.44, 0.1, 0.1)), (-0.68, tp(0.63, 0.6)), (0.55, tp(0.65, 0.6)), (0.8, tp(0.58, 0.55, 0.06))], 35, 'apc_turret')
    modifier(body, 'BEVEL', width=0.02, segments=2, limit_method='ANGLE', angle_limit=math.radians(25)); apply(body); smooth(body, 35)
    T.append(body)
    T.append(cyl((0, -0.04, 0.0), (0, 0.04, 0.0), 0.8, 0.78, 32, 40, 0.008))              # turret ring skirt
    # missile launcher: a two-tube box on an arm off the left side, its front and rear covers
    T.append(box((-0.87, 0.36, 0.05), (0.32, 0.38, 1.24), 0.02))
    for y in (0.27, 0.45):
        TG.append(cyl((-0.87, y, -0.575), (-0.87, y, -0.595), 0.075, None, 14, 40))
        TG.append(cyl((-0.87, y, 0.675), (-0.87, y, 0.695), 0.075, None, 14, 40))
    for dz in (-0.35, 0.35): T.append(box((-0.86, 0.36, dz), (0.34, 0.4, 0.04), 0.006))
    TG.append(box((-0.69, 0.28, 0.05), (0.12, 0.08, 0.42), 0.012)); TG.append(cyl((-0.72, 0.28, -0.12), (-0.72, 0.28, 0.22), 0.04, None, 10))
    # gunner's sight on the roof's front left, armoured doors open either side of its window
    T.append(box((-0.3, 0.7, -0.42), (0.3, 0.2, 0.38), 0.02))
    TG.append(box((-0.3, 0.71, -0.615), (0.22, 0.12, 0.012), 0.0))
    for dx in (-0.17, 0.17): T.append(box((-0.3 + dx, 0.71, -0.64), (0.025, 0.16, 0.06), 0.006))
    # commander's hatch (right) with periscopes, his viewer ahead of it
    T.append(cyl((0.3, 0.58, 0.25), (0.3, 0.66, 0.25), 0.3, 0.28, 22, 40, 0.01))
    TG.append(bent([(0.2, 0.66, 0.25), (0.2, 0.7, 0.25), (0.4, 0.7, 0.25), (0.4, 0.66, 0.25)], 0.01, 5, 0.02))
    for i in range(5):
        a = -math.pi / 2 + (i - 2) * 0.62
        T.append(box((0.3 + math.cos(a) * 0.3, 0.64, 0.25 + math.sin(a) * 0.3), (0.12, 0.07, 0.08), 0.008, rot=rot_y(-a)))
        TG.append(box((0.3 + math.cos(a) * 0.345, 0.645, 0.25 + math.sin(a) * 0.345), (0.09, 0.04, 0.008), 0.0, rot=rot_y(-a - math.pi / 2)))
    TG.append(cyl((0.3, 0.6, -0.2), (0.3, 0.76, -0.2), 0.05, None, 10))
    T.append(box((0.3, 0.83, -0.2), (0.22, 0.16, 0.24), 0.02)); TG.append(box((0.3, 0.84, -0.325), (0.16, 0.09, 0.012), 0.0))
    # smoke dischargers on the front cheeks, four a side
    for sx in (-1, 1):
        T.append(box((sx * 0.46, 0.6, -0.62), (0.24, 0.05, 0.16), 0.01))
        for i in range(4):
            bx = sx * (0.37 + i * 0.06)
            TG.append(cyl((bx, 0.62, -0.6), (bx + sx * 0.05, 0.72, -0.76), 0.03, None, 8))
        T.append(at(torus((0, 0, 0), 0.045, 0.014, 10, 5), Matrix.Translation((sx * 0.45, 0.6, 0.6)) @ Matrix.Rotation(math.pi / 2, 4, 'Y')))
    # bustle rack behind, aerial bases, a grab rail down the right
    T.append(bent([(-0.5, 0.42, 0.78), (-0.55, 0.42, 1.2), (0.55, 0.42, 1.2), (0.5, 0.42, 0.78)], 0.016, 6, 0.05))
    T.append(bent([(-0.5, 0.12, 0.8), (-0.55, 0.12, 1.2), (0.55, 0.12, 1.2), (0.5, 0.12, 0.8)], 0.016, 6, 0.05))
    TG.append(box((0, 0.11, 1.0), (1.08, 0.02, 0.4), 0.005))
    for x in (-0.55, -0.2, 0.2, 0.55): T.append(cyl((x, 0.12, 1.2), (x, 0.42, 1.2), 0.012, None, 5))
    TG.append(box((-0.2, 0.22, 1.0), (0.5, 0.18, 0.3), 0.06, 3))                          # crew bag
    for x in (-0.4, 0.42): TG.append(cyl((x, 0.55, 0.62), (x, 0.66, 0.62), 0.04, 0.03, 8))
    TG.append(bent([(0.66, 0.4, -0.3), (0.7, 0.45, -0.25), (0.7, 0.45, 0.4), (0.66, 0.4, 0.45)], 0.013, 5, 0.03))
    for name, obs, ao in (('apc_turret', T, (0.35, 0.7)), ('apc_turret_gear', TG, (0.2, 0.6))):
        part(name, *obs); AO[name] = ao

    # ---- gun: mantlet, 30 mm cannon, coaxial machine gun (gun space: trunnion at the origin) ----
    g = [box((0, 0, -0.05), (0.44, 0.32, 0.36), 0.03, 3, fn=lambda x, y, z: (x * (1 - 0.18 * (0.5 - z)), y * (1 - 0.15 * (0.5 - z)), z)),
         cyl((0, 0, -0.2), (0, 0, -0.58), 0.085, 0.075, 16, 40, 0.01),
         cyl((0, 0, -0.5), (0, 0, -2.08), 0.042, 0.036, 14),
         cyl((0, 0, -1.0), (0, 0, -1.06), 0.05, None, 14),
         cyl((0, 0, -2.05), (0, 0, -2.25), 0.056, 0.054, 14, 40, 0.006)]
    for z in (-2.11, -2.17): g.append(cyl((0, 0, z), (0, 0, z - 0.02), 0.064, None, 14))         # muzzle brake baffles
    g.append(box((0.17, -0.04, -0.2), (0.08, 0.08, 0.12), 0.01)); g.append(cyl((0.17, -0.04, -0.25), (0.17, -0.04, -0.46), 0.016, None, 8))
    part('apc_gun', *g); AO['apc_gun'] = (0.12, 0.5)

def build_apc_b():
    """The other side's IFV: a low wedge with a long ribbed glacis, a step up to the turret, the troop compartment's
    roof sloping down to two bulged rear doors, a single long rubber-edged side guard, and a round cast turret with the
    missile on its roof. Same track gauge, turret ring, trunnion and muzzle as the IFV-6."""
    box = box1                                   # one-step bevels (see box1)
    H, HG, HL = [], [], []
    def bp(yb, yt, inset=0.0): return ifv_poly(yb, yt, 1.04, 1.0, 1.6, inset, 0.04)
    st = [(-3.05, bp(0.8, 0.92, 0.16)), (-2.95, bp(0.52, 0.97)), (-1.55, bp(0.42, 1.62)), (-1.47, bp(0.42, 1.75)),
          (1.4, bp(0.42, 1.75)), (2.9, bp(0.44, 1.55)), (3.0, bp(0.5, 1.5, 0.02))]
    hull = poly_loft(st, 35, 'apcb_hull')
    modifier(hull, 'BEVEL', width=0.02, segments=2, limit_method='ANGLE', angle_limit=math.radians(25)); apply(hull); smooth(hull, 35)
    H.append(hull)
    k_ = (1.62 - 0.97) / (2.95 - 1.55)
    gl = rot_x(-math.atan(k_)); G4 = gl.to_4x4()
    def glacis(x, z, lift=0.0): return (x, 1.62 - (-1.55 - z) * k_ + lift, z)
    def on_glacis(ob, x, z, lift=0.0): return at(ob, Matrix.Translation(glacis(x, z, lift)) @ G4)
    kr = 0.2 / 1.5
    rr = rot_x(math.atan(kr)); R4 = rr.to_4x4()
    def on_rear(ob, x, z, lift=0.0): return at(ob, Matrix.Translation((x, 1.75 - (z - 1.4) * kr + lift, z)) @ R4)
    # the washboard: transverse ribs over the upper glacis; the trim vane folded over the lower
    for i in range(8): H.append(on_glacis(box((0, 0.02, 0), (1.9, 0.04, 0.045), 0.006), 0, -2.45 + i * 0.11))
    H.append(on_glacis(box((0, 0.03, 0), (2.0, 0.03, 0.3), 0.01), 0, -2.75, 0.02))
    for x in (-0.8, 0.8): HG.append(on_glacis(cyl((x - 0.1, 0.0, -0.15), (x + 0.1, 0.0, -0.15), 0.025, None, 8), 0, -2.75, 0.02))
    # the step face: the driver's periscopes and hatch at the front left, the squad leader's behind
    H.append(on_glacis(cyl((0, 0, 0), (0, 0.06, 0), 0.28, 0.26, 20, 40, 0.01), -0.62, -1.82))
    HG.append(on_glacis(bent([(-0.1, 0.06, 0.08), (-0.1, 0.1, 0.08), (0.1, 0.1, 0.08), (0.1, 0.06, 0.08)], 0.01, 5, 0.02), -0.62, -1.82))
    for i in range(3):
        x = -0.62 + (i - 1) * 0.17
        H.append(box((x, 1.66, -1.52), (0.13, 0.09, 0.08), 0.008)); HL.append(box((x, 1.665, -1.562), (0.1, 0.05, 0.008), 0.0))
    H.append(cyl((-0.72, 1.74, 0.55), (-0.72, 1.8, 0.55), 0.26, 0.24, 20, 40, 0.01))
    HG.append(bent([(-0.82, 1.8, 0.55), (-0.82, 1.84, 0.55), (-0.62, 1.84, 0.55), (-0.62, 1.8, 0.55)], 0.01, 5, 0.02))
    # headlights high on the glacis's left, an IR searchlight beside them; snorkel folded along the right
    for x in (-1.05, -0.82):
        H.append(on_glacis(cyl((0, 0, 0), (0, 0.1, 0), 0.08, 0.075, 14, 40, 0.008), x, -2.25))
        HL.append(on_glacis(cyl((0, 0.1, 0), (0, 0.105, 0), 0.06, None, 14, 40), x, -2.25))
    H.append(on_glacis(box((0, 0.1, 0), (0.22, 0.16, 0.2), 0.02), -1.3, -2.0)); HL.append(on_glacis(box((0, 0.1, -0.102), (0.17, 0.11, 0.008), 0.0), -1.3, -2.0))
    HG.append(on_glacis(cyl((0, 0.08, -0.8), (0, 0.08, 0.6), 0.07, None, 12), 1.05, -2.15))
    for dz in (-0.5, 0.4): HG.append(on_glacis(box((0, 0.04, dz), (0.2, 0.08, 0.05), 0.006), 1.05, -2.15))
    for sx in (-1, 1):
        HL.append(box((sx * 1.45, 1.0, -3.0), (0.1, 0.06, 0.04), 0.008))                    # marker lamps on the nose
        H.append(box((sx * 1.36, 0.98, -3.04), (0.56, 0.03, 0.34), 0.01, rot=rot_x(-0.35)))
        HG.append(box((sx * 1.36, 0.82, -3.2), (0.54, 0.24, 0.015), 0.004))
        HG.append(bent([(sx * 0.6, 0.72, -2.98), (sx * 0.6, 0.62, -3.12), (sx * 0.45, 0.62, -3.12)], 0.03, 6, 0.05))   # tow hooks
        # one long side guard with a rubber edge, its lower line scalloped between the wheels
        pts = [(-2.95, 1.1), (-2.75, 0.8)]
        for i in range(6):
            z = -2.1 + i * 0.84
            pts += [(z - 0.12, 0.72), (z + 0.12, 0.72)]
            if i < 5: pts.append((z + 0.42, 0.79))
        pts += [(2.75, 0.8), (2.95, 1.1)]
        H.append(plate(pts, 'x', sx * 1.615, sx * 1.65, 0.006))
        HG.append(plate([(z, y - 0.04) for z, y in pts[1:-1]] + [(z, y + 0.01) for z, y in reversed(pts[1:-1])], 'x', sx * 1.612, sx * 1.653, 0.0))
        for i in range(5): H.append(box((sx * 1.655, 0.95, -2.1 + i * 0.84 + 0.42), (0.02, 0.24, 0.05), 0.005))
        H.append(box((sx * 1.635, 1.105, 0.0), (0.07, 0.03, 5.9), 0.006))
        # firing ports with ball mounts, a periscope over each on the roof's edge
        for z in (-0.25, 0.55, 1.35, 2.15):
            y = 1.38
            H.append(cyl((sx * 1.58, y, z), (sx * 1.64, y, z), 0.1, 0.095, 14, 40, 0.008))
            HG.append(uvsphere((sx * 1.645, y, z), (0.05, 0.065, 0.065), 10, 6))
            top = 1.75 if z < 1.4 else 1.75 - (z - 1.4) * kr
            H.append(box((sx * 1.47, top + 0.04, z), (0.12, 0.08, 0.16), 0.008)); HL.append(box((sx * 1.535, top + 0.04, z), (0.008, 0.045, 0.12), 0.0))
        # rear: tail lamps, mud flaps, fender bins
        HL.append(box((sx * 1.45, 1.42, 3.01), (0.12, 0.06, 0.03), 0.008))
        HG.append(box((sx * 1.38, 0.78, 3.04), (0.56, 0.42, 0.02), 0.004))
        H.append(box((sx * 1.33, 1.25, 2.6), (0.5, 0.3, 0.7), 0.02))
        HG.append(box((sx * 1.33, 1.41, 2.6), (0.52, 0.025, 0.72), 0.006))
        HG.append(bent([(sx * 0.68, 0.66, 3.02), (sx * 0.68, 0.66, 3.14), (sx * 0.86, 0.66, 3.14), (sx * 0.86, 0.66, 3.02)], 0.026, 6, 0.04))
    # exhaust slot on the left side
    H.append(box((-1.62, 1.42, -1.2), (0.04, 0.2, 0.5), 0.008))
    for i in range(3): HG.append(box((-1.645, 1.36 + i * 0.06, -1.2), (0.02, 0.02, 0.44), 0.003))
    # roof: turret ring, the sloping rear deck with four troop hatches, aerial
    H.append(cyl((0, 1.73, -0.7), (0, 1.78, -0.7), 0.82, 0.8, 36, 40, 0.01))
    for x in (-0.48, 0.48):
        for z in (1.85, 2.55):
            H.append(on_rear(box((0, 0.015, 0), (0.62, 0.04, 0.6), 0.012), x, z))   # (a bevel of half its thickness closed to zero-area faces)
            HG.append(on_rear(cyl((-0.22, 0.04, -0.3), (0.22, 0.04, -0.3), 0.025, None, 8), x, z))
            HG.append(on_rear(bent([(-0.08, 0.035, 0.18), (-0.08, 0.07, 0.18), (0.08, 0.07, 0.18), (0.08, 0.035, 0.18)], 0.009, 5, 0.02), x, z))
    HG.append(cyl((1.1, 1.74, 0.9), (1.1, 1.86, 0.9), 0.05, 0.035, 8))
    HG.append(cyl((0.9, 1.74, -1.3), (0.9, 1.84, -1.3), 0.08, 0.06, 10))                  # ventilator
    # two rear doors, bulged (they hold fuel), hinged at the sides, each with a vision block and firing port
    for sx in (-1, 1):
        H.append(box((sx * 0.43, 0.98, 3.04), (0.74, 0.88, 0.14), 0.06, 3))
        H.append(box((sx * 0.43, 0.98, 3.005), (0.8, 0.94, 0.03), 0.01))
        for y in (0.68, 1.28): HG.append(cyl((sx * 0.84, y - 0.07, 3.05), (sx * 0.84, y + 0.07, 3.05), 0.03, None, 8))
        H.append(box((sx * 0.43, 1.32, 3.11), (0.14, 0.08, 0.06), 0.008)); HL.append(box((sx * 0.43, 1.32, 3.142), (0.1, 0.045, 0.008), 0.0))
        HG.append(cyl((sx * 0.43, 1.0, 3.11), (sx * 0.43, 1.0, 3.135), 0.04, None, 10))
        HG.append(box((sx * 0.1, 1.0, 3.12), (0.04, 0.1, 0.03), 0.006))
    ifv_running_gear(HG)
    for name, obs, ao in (('apcb_hull', H, (0.5, 0.75)), ('apcb_hull_gear', HG, (0.3, 0.6)), ('apcb_lamps', HL, None)):
        part(name, *obs)
        if ao: AO[name] = ao

    # ---- turret: a low round casting with a bustle, the missile on a roof rail ----
    T, TG = [], []
    rings = [ring((0, y, 0.05), a, a * 0.98, 2.3, 32, 'y') for y, a in ((0.02, 0.68), (0.3, 0.64), (0.5, 0.54), (0.58, 0.44))]
    tur = loft(rings, sharp=40, name='apcb_turret')
    T.append(tur)
    T.append(box((0, 0.22, 0.7), (0.8, 0.38, 0.5), 0.04, fn=lambda x, y, z: (x * (1 - 0.15 * (z + 0.5)), y * (1 - 0.2 * (z + 0.5)), z)))   # bustle
    T.append(cyl((0, -0.04, 0.05), (0, 0.04, 0.05), 0.72, 0.7, 32, 40, 0.008))
    # gunner's sight (left) under an armoured hood; commander's hatch (right) with an IR lamp
    T.append(box((-0.28, 0.62, -0.2), (0.24, 0.16, 0.3), 0.03)); TG.append(box((-0.28, 0.63, -0.355), (0.17, 0.08, 0.012), 0.0))
    T.append(cyl((0.28, 0.54, 0.12), (0.28, 0.62, 0.12), 0.27, 0.25, 22, 40, 0.01))
    TG.append(bent([(0.18, 0.62, 0.12), (0.18, 0.66, 0.12), (0.38, 0.66, 0.12), (0.38, 0.62, 0.12)], 0.01, 5, 0.02))
    T.append(cyl((0.3, 0.72, -0.2), (0.3, 0.72, -0.36), 0.08, 0.085, 14, 40, 0.008)); TG.append(cyl((0.3, 0.72, -0.36), (0.3, 0.72, -0.37), 0.07, None, 14, 40))
    TG.append(box((0.3, 0.64, -0.26), (0.04, 0.1, 0.04), 0.004))
    # the missile tube on a rail over the roof, on two posts
    T.append(cyl((-0.05, 0.86, -0.55), (-0.05, 0.86, 0.75), 0.085, None, 16, 40, 0.01))
    TG.append(cyl((-0.05, 0.86, -0.56), (-0.05, 0.86, -0.575), 0.075, None, 16, 40)); TG.append(cyl((-0.05, 0.86, 0.75), (-0.05, 0.86, 0.77), 0.075, None, 16, 40))
    TG.append(box((-0.05, 0.76, 0.1), (0.06, 0.04, 1.1), 0.006))
    for z in (-0.25, 0.45): TG.append(box((-0.05, 0.66, z), (0.05, 0.2, 0.06), 0.006))
    # smoke dischargers on the rear flanks, three a side; grab rails; aerial
    for sx in (-1, 1):
        T.append(box((sx * 0.6, 0.38, 0.45), (0.1, 0.1, 0.32), 0.01))
        for i in range(3): TG.append(cyl((sx * 0.62, 0.42, 0.34 + i * 0.1), (sx * 0.72, 0.52, 0.2 + i * 0.1), 0.032, None, 8))
        TG.append(bent([(sx * 0.6, 0.3, -0.25), (sx * 0.66, 0.35, -0.2), (sx * 0.66, 0.35, 0.2), (sx * 0.6, 0.3, 0.25)], 0.012, 5, 0.03))
    TG.append(cyl((-0.25, 0.4, 0.85), (-0.25, 0.48, 0.85), 0.04, 0.03, 8))
    for name, obs, ao in (('apcb_turret', T, (0.35, 0.7)), ('apcb_turret_gear', TG, (0.2, 0.6))):
        part(name, *obs); AO[name] = ao
    # ---- gun: round mantlet housing, a thinner cannon with a slotted brake, coaxial gun to the left ----
    g = [cyl((0, 0, 0.18), (0, 0, -0.2), 0.17, 0.16, 20, 40, 0.02), box((0, 0, 0.05), (0.46, 0.28, 0.2), 0.03),
         cyl((0, 0, -0.2), (0, 0, -0.34), 0.09, 0.075, 16, 40, 0.008),
         cyl((0, 0, -0.3), (0, 0, -2.05), 0.038, 0.032, 14), cyl((0, 0, -1.25), (0, 0, -1.3), 0.048, None, 14),
         cyl((0, 0, -2.0), (0, 0, -2.25), 0.048, 0.05, 14, 40, 0.006)]
    for i in range(4):
        a = i / 4 * math.tau + math.pi / 4
        g.append(box((math.cos(a) * 0.05, math.sin(a) * 0.05, -2.14), (0.02, 0.02, 0.1), 0.0, rot=rot_z(a)))
    g.append(cyl((-0.16, -0.05, -0.15), (-0.16, -0.05, -0.4), 0.016, None, 8)); g.append(box((-0.16, -0.05, -0.1), (0.07, 0.07, 0.1), 0.008))
    part('apcb_gun', *g); AO['apcb_gun'] = (0.12, 0.5)

def aa_dish(c, r, depth, N=20, t=0.02):
    """a parabolic dish facing -Z with its rim at c: solid, so it reads from either side"""
    cx, cy, cz = c
    rings = [ring((cx, cy, cz + depth * (1 - k * k)), r * k, r * k, 2.0, N, 'z') for k in (0.12, 0.45, 0.75, 1.0)]
    d = loft(rings, cap0=True, cap1=False, sharp=None)
    return solidify(d, t)

def build_aa():
    """FLAK-2: a mobile anti-aircraft gun on the tank's hull (the game draws tank_hull and its running gear). A boxy
    welded turret with the tracking radar's dish on its front and the search radar's mast at the rear; a 35 mm gun in a
    box on each side, outside the turret walls, elevating together. Turret space: ring at y = 0 (the tank's ring, hull 0,
    1.48, -0.1); gun space: trunnion at the origin (turret 0, 0.6, -0.3), barrels along -Z at x = +-1.15, muzzles at
    z -2.9; the search radar (aa_radar) spins about its own Y axis at turret (0, 1.35, 1.0)."""
    box = box1                                   # one-step bevels (see box1)
    T, TG = [], []
    def sec(w, yt, yb=0.02, k=0.16): return [(-w, yb), (w, yb), (w, yt - k), (w - k, yt), (-w + k, yt), (-w, yt - k)]
    body = poly_loft([(-1.3, sec(0.8, 0.72, 0.12, 0.1)), (-1.05, sec(0.95, 1.1)), (1.15, sec(0.95, 1.1)), (1.3, sec(0.88, 1.04, 0.08))], 35, 'aa_turret')
    modifier(body, 'BEVEL', width=0.025, segments=2, limit_method='ANGLE', angle_limit=math.radians(25)); apply(body); smooth(body, 35)
    T.append(body)
    T.append(cyl((0, -0.04, 0.0), (0, 0.04, 0.0), 1.1, 1.08, 36, 40, 0.01))
    # tracking radar: a housing on the front plate, the dish on it, its feed on three struts
    T.append(box((0, 0.6, -1.42), (0.74, 0.5, 0.26), 0.03))
    T.append(aa_dish((0, 0.62, -1.62), 0.32, 0.08))
    T.append(at(torus((0, 0, 0), 0.325, 0.022, 28, 6), Matrix.Translation((0, 0.62, -1.62))))
    for i in range(3):
        a = i / 3 * math.tau + math.pi / 2
        TG.append(cyl((math.cos(a) * 0.3, 0.62 + math.sin(a) * 0.3, -1.62), (0, 0.62, -1.88), 0.007, None, 4))
    TG.append(cyl((0, 0.62, -1.84), (0, 0.62, -1.93), 0.04, 0.03, 10))
    TG.append(box((0, 0.92, -1.42), (0.3, 0.1, 0.16), 0.01))                              # IFF interrogator
    # trunnion housings where the guns ride on the turret walls; ammunition feed covers aft of them
    for sx in (-1, 1):
        TG.append(cyl((sx * 0.95, 0.6, -0.3), (sx * 1.0, 0.6, -0.3), 0.24, 0.22, 20, 40, 0.01))
        T.append(box((sx * 0.97, 0.36, 0.75), (0.06, 0.5, 0.8), 0.01))
        for dz in (-0.3, 0.3): TG.append(cyl((sx * 0.99, 0.36, 0.75 + dz), (sx * 1.01, 0.36, 0.75 + dz), 0.016, None, 6))
        # side bins behind the guns
        T.append(box((sx * 1.08, 0.42, 1.0), (0.2, 0.46, 0.5), 0.02))
        TG.append(box((sx * 1.18, 0.5, 1.0), (0.02, 0.07, 0.04), 0.004))
        # smoke dischargers on the roof's front corners
        T.append(box((sx * 0.68, 1.11, -0.88), (0.3, 0.05, 0.18), 0.01))
        for i in range(4):
            bx = sx * (0.56 + i * 0.075)
            TG.append(cyl((bx, 1.13, -0.86), (bx + sx * 0.04, 1.22, -1.0), 0.032, None, 8))
        # hatches: commander right, gunner left, periscopes round each
        hx = sx * 0.45
        T.append(cyl((hx, 1.08, 0.1), (hx, 1.16, 0.1), 0.3, 0.28, 22, 40, 0.01))
        TG.append(bent([(hx - 0.1, 1.16, 0.1), (hx - 0.1, 1.2, 0.1), (hx + 0.1, 1.2, 0.1), (hx + 0.1, 1.16, 0.1)], 0.01, 5, 0.02))
        for dx in (-0.13, 0.13):                                                            # periscopes ahead of it
            T.append(box((hx + dx, 1.15, -0.3), (0.16, 0.1, 0.12), 0.01))
            TG.append(box((hx + dx, 1.16, -0.362), (0.12, 0.05, 0.008), 0.0))
        T.append(at(torus((0, 0, 0), 0.05, 0.015, 10, 5), Matrix.Translation((sx * 0.75, 1.1, 1.15)) @ Matrix.Rotation(math.pi / 2, 4, 'Y')))
        TG.append(bent([(sx * 0.93, 0.85, -0.7), (sx * 0.98, 0.9, -0.65), (sx * 0.98, 0.9, 0.0), (sx * 0.93, 0.85, 0.05)], 0.013, 5, 0.03))
    # search radar mast at the rear: a pedestal and its drive housing up to the antenna's joint at (0, 1.35, 1.0)
    T.append(box((0, 1.12, 1.0), (0.5, 0.06, 0.5), 0.015))
    TG.append(cyl((0, 1.14, 1.0), (0, 1.3, 1.0), 0.13, 0.1, 16, 40, 0.01))
    TG.append(cyl((0, 1.3, 1.0), (0, 1.35, 1.0), 0.14, None, 16, 40, 0.008))
    TG.append(tube([(0.12, 1.14, 1.2), (0.2, 1.16, 1.45), (0.2, 1.12, 1.6)], 0.02, 5))      # cable
    # rear: a stowage box and the auxiliary generator's exhaust
    T.append(box((0, 0.6, 1.42), (1.3, 0.5, 0.26), 0.02))
    TG.append(box((0, 0.86, 1.42), (1.32, 0.03, 0.28), 0.008))
    TG.append(bent([(0.55, 0.9, 1.3), (0.55, 1.2, 1.3), (0.55, 1.28, 1.42)], 0.04, 8, 0.05))
    for x in (-0.75, 0.75): TG.append(cyl((x, 1.06, 1.15), (x, 1.16, 1.15), 0.04, 0.03, 8))   # aerial bases
    for name, obs, ao in (('aa_turret', T, (0.4, 0.7)), ('aa_turret_gear', TG, (0.2, 0.6))):
        part(name, *obs); AO[name] = ao
    # ---- guns (gun space): a gun box each side, outside the turret walls, its barrel out of the front ----
    G = []
    for sx in (-1, 1):
        x = sx * 1.16
        G.append(box((x, 0.0, -0.15), (0.3, 0.44, 1.3), 0.03, 2))
        G.append(box((x, 0.24, 0.05), (0.24, 0.06, 0.8), 0.015))
        G.append(box((x + sx * 0.155, 0.0, -0.2), (0.02, 0.3, 0.9), 0.006))
        for dz in (-0.6, -0.1, 0.35): G.append(cyl((x + sx * 0.15, 0.17, dz), (x + sx * 0.17, 0.17, dz), 0.018, None, 6))
        G.append(cyl((sx * 0.96, 0, 0), (sx * 1.02, 0, 0), 0.14, None, 16))                   # trunnion stub
        G.append(cyl((sx * 1.15, 0, -0.78), (sx * 1.15, 0, -1.1), 0.08, 0.065, 14, 40, 0.01))
        G.append(cyl((sx * 1.15, 0, -1.0), (sx * 1.15, 0, -2.72), 0.036, 0.032, 12))
        G.append(cyl((sx * 1.15, 0, -1.7), (sx * 1.15, 0, -1.75), 0.046, None, 12))
        G.append(cyl((sx * 1.15, 0, -2.66), (sx * 1.15, 0, -2.9), 0.05, 0.048, 12, 40, 0.006))   # muzzle brake
        G.append(at(torus((0, 0, 0), 0.085, 0.018, 16, 6), Matrix.Translation((sx * 1.15, 0, -2.74))))   # muzzle velocity sensor
        for i in range(3):
            a = i / 3 * math.tau
            G.append(cyl((sx * 1.15 + math.cos(a) * 0.04, math.sin(a) * 0.04, -2.74), (sx * 1.15 + math.cos(a) * 0.075, math.sin(a) * 0.075, -2.74), 0.008, None, 4))
    part('aa_gun', *G); AO['aa_gun'] = (0.15, 0.5)
    # ---- search radar (its own joint: spins about local Y through the origin) ----
    R = [cyl((0, -0.03, 0), (0, 0.1, 0), 0.12, 0.1, 14, 40, 0.008), box((0, 0.24, 0.04), (0.1, 0.32, 0.1), 0.012)]
    rows = []
    for v in (0.22, 0.42, 0.62):
        rows.append([(u * 0.8, v, -0.05 - 0.16 * u * u + 0.06 * (v - 0.42)) for u in [i / 6 - 1 for i in range(13)]])
    ref = loft(rows, cap0=False, cap1=False, closed=False, sharp=None)
    R.append(solidify(ref, 0.03))
    R.append(box((0, 0.42, 0.0), (1.4, 0.06, 0.05), 0.01))                                # back spar
    for u in (-0.55, 0.55): R.append(cyl((0, 0.3, 0.03), (u, 0.42, -0.03 - 0.16 * (u / 0.8) ** 2), 0.014, None, 5))
    R.append(tube([(0, 0.25, -0.08), (0, 0.32, -0.4), (0, 0.42, -0.58)], 0.016, 6))
    R.append(box((0, 0.42, -0.6), (0.1, 0.08, 0.06), 0.01))
    part('aa_radar', *R); AO['aa_radar'] = (0.1, 0.4)

def build_aa_b():
    """The other side's mobile AA gun: a pointed, wedge-fronted turret with steep sloped flanks, its tracking radar a
    round dish on a pedestal atop the front, the guns in long finned cooling jackets, and an oval lattice-backed search
    dish. Same ring, trunnion, barrel lines, muzzles and radar joint as the FLAK-2."""
    box = box1                                   # one-step bevels (see box1)
    T, TG = [], []
    def sec(w, yt, yb=0.02): m = yb + 0.4 * (yt - yb); return [(-w, yb), (w, yb), (w + 0.04, m), (w - 0.26, yt), (-w + 0.26, yt), (-w - 0.04, m)]
    body = poly_loft([(-1.32, sec(0.5, 0.78, 0.16)), (-0.95, sec(0.9, 1.05)), (0.85, sec(0.92, 1.05)), (1.32, sec(0.72, 0.94, 0.08))], 30, 'aab_turret')
    modifier(body, 'BEVEL', width=0.02, segments=2, limit_method='ANGLE', angle_limit=math.radians(20)); apply(body); smooth(body, 30)
    T.append(body)
    T.append(cyl((0, -0.04, 0.0), (0, 0.04, 0.0), 1.05, 1.03, 36, 40, 0.01))
    # tracking radar: a dish on a turning pedestal over the front of the roof
    TG.append(cyl((0, 1.04, -0.72), (0, 1.22, -0.72), 0.16, 0.13, 16, 40, 0.01))
    T.append(box((0, 1.3, -0.72), (0.3, 0.16, 0.26), 0.03))
    T.append(aa_dish((0, 1.42, -0.98), 0.3, 0.1, 20))
    T.append(box((0, 1.42, -0.86), (0.16, 0.16, 0.16), 0.02))
    TG.append(tube([(0, 1.42, -1.0), (0, 1.42, -1.2)], 0.025, 8)); TG.append(box((0, 1.42, -1.22), (0.07, 0.07, 0.05), 0.008))
    # sloping glacis plate over the front with the driver-gunner's vision blocks
    for x in (-0.2, 0.2):
        T.append(box((x, 0.95, -1.1), (0.18, 0.1, 0.12), 0.01)); TG.append(box((x, 0.96, -1.162), (0.13, 0.05, 0.008), 0.0))
    for sx in (-1, 1):
        TG.append(cyl((sx * 0.92, 0.6, -0.3), (sx * 1.0, 0.6, -0.3), 0.22, 0.2, 18, 40, 0.01))
        # stowage on the flanks behind the guns, louvres over the rear
        T.append(box((sx * 1.0, 0.36, 0.95), (0.14, 0.42, 0.62), 0.02))
        for i in range(5): TG.append(box((sx * 0.58, 1.06, 0.5 + i * 0.12), (0.4, 0.02, 0.05), 0.004, rot=rot_x(0.4)))
        # smoke dischargers: a bank of three on each flank, aimed forward and up
        T.append(box((sx * 0.78, 0.92, -0.5), (0.12, 0.18, 0.3), 0.01))
        for i in range(3): TG.append(cyl((sx * 0.82, 0.96, -0.6 + i * 0.1), (sx * 0.9, 1.06, -0.74 + i * 0.1), 0.032, None, 8))
        # a hatch each side of the radar mast
        hx = sx * 0.42
        T.append(cyl((hx, 1.03, 0.15), (hx, 1.1, 0.15), 0.27, 0.25, 20, 40, 0.01))
        TG.append(bent([(hx - 0.09, 1.1, 0.15), (hx - 0.09, 1.14, 0.15), (hx + 0.09, 1.14, 0.15), (hx + 0.09, 1.1, 0.15)], 0.01, 5, 0.02))
        TG.append(bent([(sx * 0.82, 0.7, -0.75), (sx * 0.88, 0.74, -0.7), (sx * 0.9, 0.74, 0.3), (sx * 0.84, 0.7, 0.35)], 0.013, 5, 0.03))
    # search radar mast: a lattice tower up to the antenna's joint at (0, 1.35, 1.0)
    TG.append(cyl((0, 1.04, 1.0), (0, 1.32, 1.0), 0.08, None, 12))
    for i in range(4):
        a = i / 4 * math.tau + math.pi / 4
        TG.append(cyl((math.cos(a) * 0.24, 1.04, 1.0 + math.sin(a) * 0.24), (math.cos(a) * 0.07, 1.3, 1.0 + math.sin(a) * 0.07), 0.014, None, 5))
    TG.append(cyl((0, 1.3, 1.0), (0, 1.35, 1.0), 0.13, None, 16, 40, 0.008))
    T.append(cyl((0, 1.0, 1.0), (0, 1.05, 1.0), 0.3, 0.28, 18, 40, 0.008))
    TG.append(cyl((-0.6, 1.02, 1.2), (-0.6, 1.12, 1.2), 0.04, 0.03, 8))
    for name, obs, ao in (('aab_turret', T, (0.4, 0.7)), ('aab_turret_gear', TG, (0.2, 0.6))):
        part(name, *obs); AO[name] = ao
    # ---- guns: a short receiver box each side, the barrel in a long finned cooling jacket ----
    G = []
    for sx in (-1, 1):
        x = sx * 1.15
        G.append(box((x + sx * 0.01, 0.0, 0.0), (0.3, 0.4, 0.95), 0.04, 2))
        G.append(box((x + sx * 0.01, 0.23, 0.15), (0.2, 0.06, 0.5), 0.012))
        G.append(cyl((sx * 0.94, 0, 0), (sx * 1.02, 0, 0), 0.13, None, 16))
        G.append(cyl((x, 0, -0.45), (x, 0, -2.05), 0.075, 0.07, 14, 40, 0.008))
        for i in range(7): G.append(cyl((x, 0, -0.6 - i * 0.2), (x, 0, -0.63 - i * 0.2), 0.088, None, 14))
        G.append(cyl((x, 0, -2.0), (x, 0, -2.72), 0.034, 0.03, 12))
        G.append(cyl((x, 0, -2.68), (x, 0, -2.9), 0.04, 0.055, 12, 40, 0.006))               # flash cone
    part('aab_gun', *G); AO['aab_gun'] = (0.15, 0.5)
    # ---- search radar: an oval dish facing forward on a yoke, a lattice of ribs behind ----
    R = [cyl((0, -0.03, 0), (0, 0.1, 0), 0.12, 0.1, 14, 40, 0.008), cyl((0, 0.1, 0), (0, 0.22, 0), 0.05, None, 10)]
    rings = [ring((0, 0.45, -0.02 - 0.16 * (1 - k * k)), 0.66 * k, 0.28 * k, 2.0, 24, 'z') for k in (0.12, 0.5, 0.8, 1.0)]
    R.append(solidify(loft(rings, cap0=True, cap1=False, sharp=None), 0.025))
    R.append(bent([(-0.3, 0.22, 0.02), (-0.3, 0.45, 0.02), (0.3, 0.45, 0.02), (0.3, 0.22, 0.02)], 0.02, 6, 0.06))   # yoke
    R.append(box((0, 0.22, 0.02), (0.64, 0.05, 0.06), 0.01))
    for k in (-0.4, 0.0, 0.4): R.append(box((k, 0.45, 0.02), (0.03, 0.5 * (1 - k * k * 1.2), 0.03), 0.0))
    R.append(box((0, 0.45, 0.02), (1.2, 0.03, 0.03), 0.0))
    R.append(tube([(0, 0.2, -0.12), (0, 0.32, -0.38), (0, 0.45, -0.46)], 0.014, 6)); R.append(box((0, 0.45, -0.48), (0.08, 0.06, 0.05), 0.008))
    part('aab_radar', *R); AO['aab_radar'] = (0.1, 0.4)

# ---- transport helicopter ----
def heli_ring_pt(st, z, t, k=1.0):
    """the point at angle t (radians, 0 = the right side, pi/2 the top) of a fuselage loft's skin at z, scaled k from
    its axis: the bracketing stations' points mixed, as the loft itself is"""
    def at_st(s):
        _, a, b, y, n = s
        c, sn = math.cos(t), math.sin(t)
        return Vector((a * math.copysign(abs(c) ** (2 / n), c) * k, y + b * math.copysign(abs(sn) ** (2 / n), sn) * k, s[0]))
    for s0, s1 in zip(st, st[1:]):
        if s0[0] <= z <= s1[0]:
            f = (z - s0[0]) / (s1[0] - s0[0])
            p = at_st(s0).lerp(at_st(s1), f); p.z = z
            return tuple(p)
    s = st[0] if z < st[0][0] else st[-1]
    p = at_st(s); return (p.x, p.y, z)

def heli_shell(st, doors, thick=0.04, N=32, name='fus'):
    """a fuselage skin lofted through stations (z, half-width, half-height, centre y, superellipse n), its side door
    openings cut (doors = (z0, z1, y0, y1): every face between those, off the centreline) and the skin thickened inward
    so the bay behind shows through"""
    ob = loft([ring((0, y, z), a, b, n, N, 'z') for z, a, b, y, n in st], sharp=None, name=name)
    z0, z1, y0, y1 = doors
    bm = bmesh.new(); bm.from_mesh(ob.data)
    cut = [f for f in bm.faces if z0 < f.calc_center_median().z < z1 and y0 < f.calc_center_median().y < y1 and abs(f.calc_center_median().x) > 0.5]
    bmesh.ops.delete(bm, geom=cut, context='FACES')
    bm.to_mesh(ob.data); bm.free()
    smooth(ob, 50)
    return solidify(ob, thick)

def heli_glass(st, zs, t0, t1, M=18, k=1.008):
    """a glazed band of the skin from angle t0 to t1 (degrees) over the stations zs, a little proud of it, given a
    thickness so it closes"""
    rows = [[heli_ring_pt(st, z, math.radians(t0 + (t1 - t0) * i / (M - 1)), k) for i in range(M)] for z in zs]
    return solidify(loft(rows, cap0=False, cap1=False, closed=False, sharp=None), 0.012)

def heli_bulkhead(st, z, k=0.975, N=32):
    _, a, b, y, n = min(st, key=lambda s: abs(s[0] - z))
    pts = [heli_ring_pt(st, z, i / N * math.tau, k) for i in range(N)]
    return plate([(p[0], p[1]) for p in pts], 'z', z - 0.02, z + 0.02, 0.0)

# The HC-40 HAULER: a tandem-rotor heavy-lift transport (shared/vehicles.js VDEF[7]; models.js THELI). Body space: -Z
# forward, origin on the ground under the middle (the wheels' bottoms at y = 0). Both makes share these points, so the
# game draws either on the same mechanicals: the rotor heads (theli_hub, three theli_blade each; the front one turning
# one way, the rear the other) at HC_HUB_F / HC_HUB_R, the loading ramp (theli_ramp, in its hinge's frame: level at
# rotation 0, extending to +Z) hinged at HC_RAMP, the door guns' pivots at (+-HC_GUN[0], HC_GUN[1], HC_GUN[2]) in the
# crew door (right) and the escape hatch (left) and the ramp gun's on the ramp's post, the cargo hooks under the belly
# at HC_HOOKS, the cabin floor at HC_FLOOR.
HC_HUB_F, HC_HUB_R = (0, 3.75, -4.9), (0, 4.85, 5.2)
HC_RAMP, HC_RAMP_LEN = (0, 1.05, 4.4), 2.2
HC_RAMP_SHUT = math.radians(37)              # (the ramp closed: up at this angle, its sides against the aft skin's edges)
HC_GUN = (1.6, 2.0, -3.95)
HC_HOOKS = (-2.2, 0.0, 2.2)
HC_FLOOR = 1.0
HC_DOOR = (-4.35, -3.55, 1.15, 2.7)          # the crew door and the escape hatch: z0, z1, y0, y1 (both sides)
HC_MID = (-4.8, -4.35, -3.55, -2.0, 0.0, 2.0, 3.6)   # the fuselage's stations along its middle (at the doors' edges, so they cut clean)

def hc_ybot(z):
    """the aft skin's lower edge: the closed ramp's line, up from its hinge"""
    return HC_RAMP[1] + (z - HC_RAMP[2]) * math.tan(HC_RAMP_SHUT)

def hc_shell(st, thick=0.04, N=40, name='fus'):
    """the fuselage forward of the ramp's hinge: a loft through st (heli_shell's stations), closed at the nose and open
    at its aft end, the crew door and escape hatch cut out of both sides, thickened inward"""
    ob = loft([ring((0, y, z), a, b, n, N, 'z') for z, a, b, y, n in st], cap0=True, cap1=False, sharp=None, name=name)
    z0, z1, y0, y1 = HC_DOOR
    bm = bmesh.new(); bm.from_mesh(ob.data)
    cut = [f for f in bm.faces if z0 < f.calc_center_median().z < z1 and y0 < f.calc_center_median().y < y1 and abs(f.calc_center_median().x) > 0.9]
    bmesh.ops.delete(bm, geom=cut, context='FACES')
    bm.to_mesh(ob.data); bm.free()
    smooth(ob, 50)
    return solidify(ob, thick)

def hc_u(z, a, b, yc, n, M=24):
    """the aft skin's section at z: the superellipse from its lower edge on the right (hc_ybot) up over the top and
    down to it on the left"""
    yb = min(hc_ybot(z), yc + b * 0.92)
    d = max(-1.0, min(1.0, (yb - yc) / b))
    t0 = math.asin(math.copysign(abs(d) ** (n / 2), d))      # where the ring is at the edge's height
    pts = []
    for i in range(M):
        t = t0 + (math.pi - 2 * t0) * i / (M - 1)
        c, s = math.cos(t), math.sin(t)
        pts.append((a * math.copysign(abs(c) ** (2 / n), c), yc + b * math.copysign(abs(s) ** (2 / n), s), z))
    return pts

def hc_aft(sts, thick=0.04, name='aft'):
    """the aft fuselage over the ramp: an open U lofted through sts (z, a, b, yc, n), its lower edges along the closed
    ramp's line, and a wall closing its end over the ramp's tip"""
    rows = [hc_u(*s) for s in sts]
    ob = solidify(loft(rows, cap0=False, cap1=False, closed=False, sharp=None, name=name), thick)
    end = rows[-1]
    wall = plate([(p[0], p[1]) for p in end], 'z', end[0][2] - 0.04, end[0][2], 0.0)
    return [ob, wall]

def hc_cap_below(st, z, ycut, k=0.985, N=40):
    """a bulkhead filling the fuselage's section at z under y = ycut (the belly under the floor at the hinge)"""
    pts = [heli_ring_pt(st, z, i / N * math.tau, k) for i in range(N)]
    pts = [(p[0], p[1]) for p in pts if p[1] <= ycut]
    pts.sort(key=lambda p: -p[0])
    if len(pts) < 3: return None
    poly = [(pts[0][0], ycut)] + pts + [(pts[-1][0], ycut)]
    return plate(poly, 'z', z - 0.02, z + 0.02, 0.0)

def hc_pylon(rings_, cap=True):
    """a pylon rising off the roof: horizontal superellipse rings (y, a, b, zc, n) lofted upward"""
    return loft([ring((0, y, zc), a, b, n, 24, 'y') for y, a, b, zc, n in rings_], cap0=False, cap1=cap, sharp=None)

def hc_wheel(G, x, y, z, r, w):
    """a wheel turned along X: tyre and hub (dark fittings)"""
    G.append(cyl((x - w / 2, y, z), (x + w / 2, y, z), r, None, 20, 40, r * 0.25))
    G.append(cyl((x - w / 2 - 0.01, y, z), (x + w / 2 + 0.01, y, z), r * 0.45, None, 12))

def hc_common(P, st, B, G, GL, C):
    """the parts both makes share: the ramp, cabin interior, belly hooks, gun pintles, rotor masts; and the rotors (once)"""
    z0, z1, y0, y1 = HC_DOOR
    for sx in (-1, 1):
        # the crew door's (right) and the escape hatch's (left) frames, the door gun's pintle in each
        for z in (z0, z1):
            B.append(tube([heli_ring_pt(st, z, math.radians(90 - sx * (90 - t)), 1.006) for t in range(-34, 46, 8)], 0.035, 6))
        for t in (-34, 44):
            G.append(tube([heli_ring_pt(st, z, math.radians(90 - sx * (90 - t)), 1.02) for z in (z0 - 0.02, z1 + 0.02)], 0.022, 5))
        gx, gy, gz = sx * HC_GUN[0], HC_GUN[1], HC_GUN[2]
        G.append(box((sx * 1.36, 1.52, gz), (0.3, 0.05, 0.22), 0.008))                   # the pintle's arm off the sill
        G.append(cyl((sx * 1.48, 1.52, gz), (gx, gy - 0.08, gz), 0.03, None, 8))
        G.append(cyl((gx, gy - 0.1, gz), (gx, gy - 0.02, gz), 0.045, 0.04, 10, 40, 0.006))
        # position lights on the sponsons' tips, a step up into the crew door
        G.append(box((sx * 1.86, 1.0, -2.95), (0.05, 0.07, 0.12), 0.006))
    G.append(box((1.5, 0.72, -3.95), (0.3, 0.03, 0.4), 0.008))                            # (the crew door's step)
    for dz in (-0.15, 0.15): G.append(cyl((1.5, 0.72, -3.95 + dz), (1.42, 1.15, -3.95 + dz), 0.015, None, 5))
    # cargo hooks under the belly: a fairing and its hook each
    for hz in HC_HOOKS:
        G.append(box((0, 0.58, hz), (0.34, 0.1, 0.46), 0.02))
        G.append(at(torus((0, 0, 0), 0.07, 0.022, 12, 5), Matrix.Translation((0, 0.44, hz)) @ Matrix.Rotation(math.pi / 2, 4, 'Y')))
        G.append(cyl((0, 0.53, hz), (0, 0.5, hz), 0.03, None, 6))
    # rotor masts: the drive up out of each pylon to its head
    for hx, hy, hz in (HC_HUB_F, HC_HUB_R):
        G.append(cyl((0, hy - 0.22, hz), (0, hy - 0.02, hz), 0.12, 0.1, 14))
        G.append(cyl((0, hy - 0.16, hz), (0, hy - 0.12, hz), 0.26, None, 18, 40))       # swashplate
    # the cabin: floor, benches of red webbing down both walls facing in, the cockpit's seats and panel, its back
    # bulkhead with the way through, the ceiling liner, the belly bulkhead at the hinge
    C.append(box((0, HC_FLOOR - 0.03, -0.2), (2.76, 0.06, 9.2), 0.01))
    for x in (-0.9, 0.0, 0.9): C.append(box((x, HC_FLOOR + 0.002, -0.2), (0.06, 0.012, 9.1), 0.0))   # tie-down rails
    for sx in (-1, 1):
        C.append(box((sx * 1.15, 1.44, 0.3), (0.38, 0.05, 6.6), 0.012))                       # seat pans
        C.append(box((sx * 1.36, 1.86, 0.3), (0.04, 0.72, 6.6), 0.01))                        # webbing backs
        for z in [-2.7 + i * 0.75 for i in range(9)]:
            C.append(cyl((sx * 1.0, HC_FLOOR, z), (sx * 1.0, 1.42, z), 0.016, None, 6))
            C.append(box((sx * 1.36, 1.86, z), (0.05, 0.74, 0.03), 0.0))
        C.append(box((sx * 0.55, 1.42, -5.4), (0.5, 0.08, 0.5), 0.03)); C.append(box((sx * 0.55, 1.82, -5.15), (0.5, 0.75, 0.08), 0.03))   # cockpit seats
        C.append(box((sx * 0.85, HC_FLOOR + 0.9, -4.75), (0.95, 1.8, 0.05), 0.01))            # cockpit bulkhead, each side of its way through
        C.append(box((sx * 1.1, 2.85, 0.0), (0.04, 0.05, 8.0), 0.008))                        # overhead rails
    C.append(box((0, 2.55, -4.75), (0.8, 0.5, 0.05), 0.01))
    C.append(box((0, 1.85, -6.35), (2.0, 0.38, 0.16), 0.02)); C.append(box((0, 2.05, -6.28), (2.0, 0.06, 0.3), 0.01))   # instrument panel and glareshield
    C.append(box((0, 1.4, -5.75), (0.3, 0.6, 0.8), 0.02))                                     # centre console
    C.append(box((0, 3.0, -0.2), (2.4, 0.04, 9.0), 0.01))
    cap = hc_cap_below(st, HC_RAMP[2] - 0.02, HC_FLOOR - 0.06)
    if cap: C.append(cap)
    # the ramp (its hinge's frame: level at rotation 0, out along +Z): the panel with its side lips, ribs inside, a toe
    # plate, the ramp gun's post near its end (the gun's pivot at (0, 0.95, 1.35) in this frame)
    R = [box((0, -0.05, HC_RAMP_LEN / 2), (2.84, 0.1, HC_RAMP_LEN), 0.015)]
    for sx in (-1, 1): R.append(box((sx * 1.38, 0.06, HC_RAMP_LEN / 2), (0.08, 0.14, HC_RAMP_LEN - 0.06), 0.01))
    RG = []
    for i in range(6): RG.append(box((0, 0.012, 0.2 + i * 0.36), (2.6, 0.024, 0.05), 0.004))
    RG.append(box((0, -0.02, HC_RAMP_LEN + 0.12), (2.5, 0.04, 0.26), 0.008, rot=rot_x(-0.25)))   # toe plate
    for sx in (-1, 1): RG.append(cyl((sx * 0.9, 0.0, 0.05), (sx * 0.9, 0.0, -0.05), 0.07, None, 10))   # hinge knuckles
    RG.append(box((0, 0.03, 1.35), (0.24, 0.03, 0.24), 0.006))
    RG.append(cyl((0, 0.04, 1.35), (0, 0.87, 1.35), 0.035, 0.03, 8))
    RG.append(cyl((0, 0.85, 1.35), (0, 0.93, 1.35), 0.045, 0.04, 10, 40, 0.006))
    for sx in (-1, 1): RG.append(cyl((0, 0.1, 1.35), (sx * 0.3, 0.02, 1.1), 0.016, None, 5))   # its braces
    return R, RG

HC_BUILT = {'rotor': False}
def hc_rotor():
    """the rotor heads (both makes): a three-armed hub and the wide-chord blades, one blade along -Z from the hub"""
    if HC_BUILT['rotor']: return
    HC_BUILT['rotor'] = True
    hub = [cyl((0, -0.08, 0), (0, 0.1, 0), 0.26, 0.2, 18, 40, 0.012), uvsphere((0, 0.14, 0), (0.18, 0.07, 0.18), 12, 6)]
    for i in range(3):
        Rm = Matrix.Rotation(i * math.tau / 3, 4, 'Y')
        hub.append(at(box((0, 0.02, -0.45), (0.24, 0.12, 0.46), 0.02), Rm))
        hub.append(at(box((0, 0.02, -0.72), (0.3, 0.07, 0.16), 0.012), Rm))
        hub.append(at(cyl((0.18, -0.2, -0.25), (0.18, 0.02, -0.36), 0.016, None, 5), Rm))
        hub.append(at(cyl((-0.1, 0.03, -0.25), (-0.18, 0.03, -0.6), 0.03, None, 6), Rm))   # damper
    part('theli_hub', *hub); AO['theli_hub'] = (0.15, 0.5)
    L = 6.6
    blade = poly_loft([(z, [(-0.32 * k + sw, -0.03 * k), (0.32 * k + sw, 0.0), (0.29 * k + sw, 0.035 * k), (-0.29 * k + sw, 0.03 * k)])
                       for z, k, sw in ((-0.7, 0.5, 0.0), (-1.0, 1.0, 0.0), (-(L - 0.4), 0.97, 0.0), (-(L - 0.1), 0.75, 0.06), (-L, 0.4, 0.12))], 40, 'blade')
    part('theli_blade', blade)

def hc_finish(P, B, G, GL, C, R, RG):
    part(P + '_body', *B); AO[P + '_body'] = (0.5, 0.7)
    part(P + '_gear', *G); AO[P + '_gear'] = (0.25, 0.6)
    part(P + '_glass', *GL)
    part(P + '_cabin', *C); AO[P + '_cabin'] = (0.4, 0.7)
    part(P + '_ramp', *R); AO[P + '_ramp'] = (0.3, 0.6)
    part(P + '_ramp_gear', *RG); AO[P + '_ramp_gear'] = (0.15, 0.5)

def build_transport():
    """HC-40 HAULER (Vael): a tandem-rotor heavy-lift helicopter after the CH-47. A long box fuselage with rounded
    corners and a glazed nose, the forward rotor's pylon over the cockpit, the tall aft pylon with an engine on each
    side, a dorsal tunnel joining them, fuel sponsons down the lower sides, four-wheel landing gear (twin wheels
    forward, single aft), a row of square windows, the loading ramp under the upswept aft fuselage, the crew door
    forward on the right and the escape hatch opposite it (both with a gun's pintle), three cargo hooks. See HC_* for
    the points the game draws by."""
    hc_rotor()
    B, G, GL, C = [], [], [], []
    n = 5.0
    st = [(-7.05, 0.22, 0.26, 1.92, 2.0), (-6.95, 0.7, 0.72, 1.86, 2.4), (-6.65, 1.06, 1.0, 1.84, 3.0), (-6.2, 1.3, 1.15, 1.83, 3.8),
          (-5.6, 1.42, 1.22, 1.83, 4.6)] + [(z, 1.44, 1.24, 1.84, n) for z in HC_MID] + [(4.4, 1.44, 1.22, 1.86, n)]
    B.append(hc_shell(st, 0.04, name='theli_body'))
    B += hc_aft([(4.4, 1.44, 1.22, 1.86, n), (4.9, 1.43, 1.21, 1.86, n), (5.4, 1.4, 1.2, 1.86, n), (5.8, 1.34, 1.18, 1.87, n), (6.2, 1.24, 1.14, 1.89, 4.2)])
    # cockpit glazing: the windscreen round the nose, side windows, chin windows, and the frames between the panes
    GL.append(heli_glass(st, [-6.86, -6.75, -6.62, -6.47, -6.32, -6.16, -6.0], 12, 168, 34, 1.012))
    for t0, t1 in ((-8, 40), (140, 188)): GL.append(heli_glass(st, [-6.0, -5.8, -5.6, -5.15, -4.85], t0, t1, 12, 1.01))
    GL.append(heli_glass(st, [-6.9, -6.8, -6.7, -6.6, -6.45, -6.2], 240, 300, 14, 1.022))
    fr = 1.016
    for z in (-6.62, -6.0): B.append(tube([heli_ring_pt(st, z, math.radians(t), fr) for t in range(12, 169, 12)], 0.028, 6))
    for t in (12, 52, 90, 128, 168): B.append(tube([heli_ring_pt(st, z, math.radians(t), fr) for z in (-6.86, -6.62, -6.32, -6.0)], 0.028, 6))
    B.append(tube([heli_ring_pt(st, -6.86, math.radians(t), fr) for t in range(12, 169, 12)], 0.028, 6))
    for t0, t1 in ((-8, 40), (140, 188)):
        for z in (-5.6, -4.85): B.append(tube([heli_ring_pt(st, z, math.radians(t), fr) for t in range(t0, t1 + 1, 8)], 0.024, 6))
    for t in (-8, 40, 140, 188): B.append(tube([heli_ring_pt(st, z, math.radians(t), fr) for z in (-6.0, -5.6, -5.15, -4.85)], 0.024, 6))
    # square cabin windows down both sides, each in its frame
    for sx in (-1, 1):
        for z in (-2.6, -1.3, 0.0, 1.3, 2.6):
            GL.append(box((sx * 1.455, 2.2, z), (0.02, 0.34, 0.34), 0.0))
            B.append(box((sx * 1.448, 2.2, z), (0.02, 0.42, 0.42), 0.006))
    # forward pylon over the cockpit, the aft pylon, the dorsal tunnel between them, a walkway on it
    B.append(hc_pylon([(2.95, 0.62, 1.25, -4.7, 3.0), (3.4, 0.48, 0.9, -4.82, 3.0), (3.6, 0.32, 0.55, -4.88, 2.6)]))
    B.append(hc_pylon([(2.98, 0.74, 1.8, 4.95, 3.2), (3.9, 0.56, 1.32, 5.05, 3.0), (4.5, 0.42, 0.84, 5.16, 2.8), (4.68, 0.3, 0.52, 5.2, 2.4)]))
    B.append(box((0, 3.16, -0.3), (0.72, 0.22, 7.6), 0.05, 3))
    G.append(box((0, 3.28, -0.3), (0.5, 0.02, 7.2), 0.004))
    for z in (-3.6, -1.8, 0.0, 1.8): G.append(box((0, 3.27, z), (0.74, 0.04, 0.05), 0.005))
    # the engines: a nacelle each side of the aft pylon, intakes ahead behind screens, exhausts aft
    for sx in (-1, 1):
        ex = sx * 1.12
        B.append(loft([ring((ex, 3.15, z), a, a, 2.4, 20, 'z') for z, a in ((3.0, 0.2), (3.25, 0.34), (5.0, 0.35), (5.55, 0.24))], sharp=None))
        B.append(at(torus((0, 0, 0), 0.33, 0.035, 18, 6), Matrix.Translation((ex, 3.15, 2.98))))
        G.append(uvsphere((ex, 3.15, 3.02), (0.24, 0.24, 0.16), 12, 6))
        G.append(cyl((ex, 3.15, 5.5), (ex, 3.15, 5.85), 0.2, 0.17, 16, 40, 0.01))
        B.append(box((sx * 0.75, 3.15, 4.2), (0.5, 0.16, 1.2), 0.04))                         # its mount to the pylon
        # the sponsons: fuel tanks faired down the lower sides
        sxp = sx * 1.5
        B.append(loft([ring((sxp, 0.98, z), a, b, 3.0, 20, 'z') for z, a, b in ((-3.2, 0.1, 0.12), (-2.85, 0.34, 0.35), (2.7, 0.34, 0.35), (3.15, 0.1, 0.12))], sharp=None))
        # landing gear: twin wheels on an oleo off the sponson's nose, a single wheel on a braced leg aft
        G.append(cyl((sx * 1.45, 0.38, -3.4), (sx * 1.45, 0.92, -3.05), 0.06, None, 10))
        G.append(cyl((sx * 1.3, 0.38, -3.4), (sx * 1.62, 0.38, -3.4), 0.05, None, 8))
        hc_wheel(G, sx * 1.27, 0.38, -3.4, 0.38, 0.22); hc_wheel(G, sx * 1.63, 0.38, -3.4, 0.38, 0.22)
        G.append(cyl((sx * 1.42, 0.38, 3.55), (sx * 1.42, 1.0, 3.3), 0.065, None, 10))
        G.append(cyl((sx * 1.42, 0.7, 3.42), (sx * 1.1, 0.95, 3.0), 0.03, None, 6))
        hc_wheel(G, sx * 1.42, 0.38, 3.55, 0.38, 0.26)
    # nose: pitot tubes, a landing light under the chin, aerials, the anti-collision lamps' bases, the HF wire
    for sx in (-1, 1): G.append(tube([(sx * 0.35, 2.3, -6.75), (sx * 0.38, 2.35, -7.2)], 0.012, 5))
    G.append(cyl((0, 0.66, -5.8), (0, 0.6, -5.86), 0.13, None, 14, 40)); GL.append(cyl((0, 0.6, -5.86), (0, 0.59, -5.87), 0.11, None, 14, 40))
    G.append(plate([(-1.2, 0.6), (-0.9, 0.6), (-1.0, 0.32), (-1.12, 0.32)], 'x', -0.008, 0.008, 0.0))
    for z, y in ((-2.4, 3.27), (1.2, 3.27)): G.append(plate([(z, y), (z + 0.3, y), (z + 0.2, y + 0.3), (z + 0.08, y + 0.3)], 'x', -0.008, 0.008, 0.0))
    G.append(tube([(0, 3.62, -4.6), (0, 3.4, 0.0), (0, 4.4, 4.2)], 0.006, 4))
    R, RG = hc_common('theli', st, B, G, GL, C)
    hc_finish('theli', B, G, GL, C, R, RG)

def build_transport_b():
    """HC-40 HAULER (Kessar): the same mechanicals as the Vael make in a squarer, slab-sided fuselage with a stepped
    cockpit (flat panes over a bulbous chin), round portholes, both engines side by side on the roof ahead of a broad
    aft pylon, and wheels in spats. Rotor heads, ramp, doors, gun pintles and hooks where the Vael make's are."""
    hc_rotor()
    B, G, GL, C = [], [], [], []
    n = 7.0
    st = [(-7.05, 0.55, 0.4, 1.38, 2.4), (-6.9, 1.0, 0.75, 1.5, 3.4), (-6.55, 1.3, 1.02, 1.68, 4.8), (-6.05, 1.42, 1.18, 1.8, 6.0)] + [(z, 1.44, 1.24, 1.84, n) for z in HC_MID] + [(4.4, 1.44, 1.22, 1.86, n)]
    B.append(hc_shell(st, 0.04, name='thelib_body'))
    B += hc_aft([(4.4, 1.44, 1.22, 1.86, n), (4.9, 1.43, 1.21, 1.86, n), (5.4, 1.41, 1.2, 1.86, n), (5.8, 1.37, 1.18, 1.87, n), (6.2, 1.3, 1.14, 1.89, 5.5)])
    # the stepped cockpit: flat panes over the chin, eyebrow windows over them, side blisters
    GL.append(heli_glass(st, [-6.88, -6.75, -6.62, -6.46, -6.3, -6.12, -5.95], 8, 172, 34, 1.014))
    for t0, t1 in ((-4, 36), (144, 184)): GL.append(heli_glass(st, [-5.95, -5.75, -5.55, -5.1], t0, t1, 10, 1.01))
    fr = 1.016
    for z in (-6.88, -6.3, -5.95): B.append(tube([heli_ring_pt(st, z, math.radians(t), fr) for t in range(8, 173, 12)], 0.034, 6))
    for t in (8, 50, 90, 130, 172): B.append(tube([heli_ring_pt(st, z, math.radians(t), fr) for z in (-6.88, -6.62, -6.3, -5.95)], 0.034, 6))
    for t0, t1 in ((-4, 36), (144, 184)):
        B.append(tube([heli_ring_pt(st, z, math.radians(t), fr) for z, t in [(-5.95, t0), (-5.95, t1), (-5.1, t1), (-5.1, t0), (-5.95, t0)]], 0.03, 6))
    B.append(uvsphere((0, 0.95, -6.55), (0.5, 0.32, 0.6), 14, 8))                             # the chin's radome
    # round portholes down both sides
    for sx in (-1, 1):
        for z in (-2.7, -1.6, -0.5, 0.6, 1.7, 2.8):
            GL.append(cyl((sx * 1.44, 2.15, z), (sx * 1.47, 2.15, z), 0.17, None, 16))
            B.append(at(torus((0, 0, 0), 0.19, 0.03, 16, 6), Matrix.Translation((sx * 1.455, 2.15, z)) @ Matrix.Rotation(math.pi / 2, 4, 'Y')))
    # forward pylon, a broad aft pylon, the engines side by side on the roof ahead of it with big screened intakes
    B.append(hc_pylon([(2.95, 0.72, 1.3, -4.7, 4.0), (3.45, 0.52, 0.85, -4.84, 3.4), (3.6, 0.34, 0.5, -4.88, 2.6)]))
    B.append(hc_pylon([(2.98, 0.95, 1.9, 4.95, 4.5), (3.9, 0.72, 1.35, 5.05, 4.0), (4.5, 0.48, 0.82, 5.16, 3.2), (4.68, 0.32, 0.5, 5.2, 2.6)]))
    B.append(box((0, 3.15, -1.6), (0.64, 0.2, 5.6), 0.05, 3))
    for sx in (-1, 1):
        ex = sx * 0.5
        B.append(loft([ring((ex, 3.38, z), a, a, 2.6, 20, 'z') for z, a in ((0.9, 0.22), (1.1, 0.34), (2.9, 0.34), (3.3, 0.26))], sharp=None))
        B.append(at(torus((0, 0, 0), 0.33, 0.04, 18, 6), Matrix.Translation((ex, 3.38, 0.88))))
        G.append(uvsphere((ex, 3.38, 0.92), (0.26, 0.26, 0.16), 12, 6))
        G.append(bent([(ex, 3.38, 3.2), (sx * 0.72, 3.4, 3.6), (sx * 0.98, 3.35, 3.85)], 0.15, 12, 0.15))   # exhausts out to the sides
        for i in range(4): G.append(box((sx * 0.82, 3.36, 1.4 + i * 0.35), (0.02, 0.14, 0.2), 0.004))
        # slab sponsons, square-cut
        B.append(box((sx * 1.55, 0.98, -0.1), (0.62, 0.62, 5.8), 0.1, 3))
        # spatted single wheels: forward under the sponson's nose, aft on a leg
        G.append(cyl((sx * 1.55, 0.42, -2.8), (sx * 1.55, 0.8, -2.8), 0.07, None, 10))
        hc_wheel(G, sx * 1.55, 0.42, -2.8, 0.42, 0.3)
        B.append(uvsphere((sx * 1.55, 0.5, -2.8), (0.22, 0.5, 0.62), 14, 8, fn=lambda x, y, z: (x, max(y, -0.35), z)))
        G.append(cyl((sx * 1.45, 0.42, 3.55), (sx * 1.45, 1.0, 3.3), 0.07, None, 10))
        hc_wheel(G, sx * 1.45, 0.42, 3.55, 0.42, 0.3)
        B.append(uvsphere((sx * 1.45, 0.5, 3.55), (0.22, 0.5, 0.62), 14, 8, fn=lambda x, y, z: (x, max(y, -0.35), z)))
        G.append(box((sx * 1.88, 1.0, -2.95), (0.05, 0.07, 0.12), 0.006))
    for sx in (-1, 1): G.append(tube([(sx * 0.5, 2.0, -6.9), (sx * 0.52, 2.0, -7.35)], 0.014, 5))
    G.append(cyl((0, 3.48, -2.6), (0, 3.95, -2.6), 0.025, 0.012, 6))                          # whip aerial
    R, RG = hc_common('thelib', st, B, G, GL, C)
    hc_finish('thelib', B, G, GL, C, R, RG)

# ---- emplacements ----
def sandbag(L=0.5, D=0.3, H=0.26, N=8):
    """one filled sack lying along X, centred at the origin: square-ish in section, its ends tied and drawn in"""
    st = ((-0.5, 0.5, 0.35), (-0.44, 0.85, 0.8), (0.0, 1.0, 1.0), (0.44, 0.85, 0.8), (0.5, 0.5, 0.35))
    return loft([ring((u * L, 0, 0), H * 0.5 * ky, D * 0.5 * kz, 2.8, N, 'x') for u, ky, kz in st], sharp=None)

def build_emplacements():
    """Static weapons (one design, painted per team by the game). emp_bags: a horseshoe of sandbags 2.6 m across, open to
    the rear (+Z), 0.75 m high, origin at the ground in its middle. emp_hmg_tripod (origin at the ground, the cradle's
    pivot at (0, 1.0, 0)) and emp_hmg_gun (gun space: pivot at the origin, bore along -Z at y 0.08, muzzle z -1.15,
    spade grips at z +0.35). emp_tow_tripod (pivot at (0, 1.05, 0)) and emp_tow (gun space: pivot at the origin, the
    tube along -Z centred at y 0.12 from the muzzle at z -0.9 to its rear at z +0.6, the sight box beside it)."""
    rnd = random.Random(31)
    bags = []
    for k in range(3):
        R = 1.15 - k * 0.04
        n = 11 - (k == 2)
        span = math.radians(270) * (1 - k * 0.03)
        for i in range(n):
            a = -span / 2 + span * (i + 0.5 + (0.5 if k == 1 else 0)) / (n + (1 if k == 1 else 0))
            Mb = Matrix.Translation((R * math.sin(a), 0.13 + k * 0.245, -R * math.cos(a))) @ Matrix.Rotation(-a + rnd.uniform(-0.06, 0.06), 4, 'Y') @ \
                 Matrix.Rotation(rnd.uniform(-0.04, 0.04), 4, 'X') @ Matrix.Diagonal((rnd.uniform(0.94, 1.04), 1, rnd.uniform(0.95, 1.05), 1))
            bags.append(at(sandbag(), Mb))
        # the ends of each course: a bag turned across, closing it off
        for s in (-1, 1):
            a = s * span / 2
            if k == 1: a = s * (span / 2 - 0.02)
            bags.append(at(sandbag(0.46), Matrix.Translation(((R + 0.02) * math.sin(a) + 0.08 * s * math.cos(a), 0.13 + k * 0.245, -(R + 0.02) * math.cos(a) + 0.08 * s * math.sin(a))) @ Matrix.Rotation(-a + math.pi / 2, 4, 'Y')))
    part('emp_bags', *bags); AO['emp_bags'] = (0.3, 0.7)
    # ---- the heavy machine gun's tripod: three splayed legs, a traversing head, the socket the cradle sits in ----
    tp = [cyl((0, 0.86, 0), (0, 0.98, 0), 0.06, 0.055, 14, 40, 0.006), cyl((0, 0.8, 0), (0, 0.87, 0), 0.09, 0.08, 14, 40, 0.006)]
    for p in ((-0.55, 0.0, -0.55), (0.55, 0.0, -0.55), (0.0, 0.0, 0.78)):
        tp.append(cyl((p[0] * 0.08, 0.8, p[2] * 0.08), p, 0.024, 0.02, 8))
        tp.append(box((p[0], 0.015, p[2]), (0.1, 0.03, 0.12), 0.008, rot=rot_y(math.atan2(p[0], p[2]))))
        tp.append(cyl((p[0] * 0.5, 0.42, p[2] * 0.5), (p[0] * 0.5, 0.5, p[2] * 0.5), 0.03, None, 8))   # leg clamps
    tp.append(cyl((-0.275, 0.4, -0.275), (0.275, 0.4, -0.275), 0.014, None, 6))
    tp.append(box((0, 0.6, 0.35), (0.04, 0.04, 0.5), 0.006, rot=rot_x(0.55)))                 # traverse bar to the rear leg
    part('emp_hmg_tripod', *tp); AO['emp_hmg_tripod'] = (0.08, 0.5)
    # ---- the heavy machine gun (gun space) ----
    g = [cyl((0, -0.06, 0), (0, 0.0, 0), 0.05, None, 12), box((0, -0.005, 0.0), (0.14, 0.04, 0.2), 0.006)]
    g.append(box((0, 0.08, 0.02), (0.11, 0.15, 0.56), 0.012))                                # receiver
    g.append(box((0, 0.165, -0.06), (0.12, 0.03, 0.26), 0.006))                              # feed cover
    g.append(box((0, 0.08, 0.31), (0.12, 0.13, 0.03), 0.006))                                # back plate
    for sx in (-1, 1):
        g.append(cyl((sx * 0.055, 0.03, 0.35), (sx * 0.055, 0.14, 0.35), 0.018, None, 8))   # spade grips
        g.append(cyl((sx * 0.03, 0.085, 0.32), (sx * 0.055, 0.085, 0.35), 0.01, None, 5))
    g.append(box((0, 0.085, 0.345), (0.04, 0.03, 0.02), 0.004))                              # butterfly trigger
    g.append(box((0, 0.08, -0.29), (0.09, 0.1, 0.08), 0.008))                                # barrel support
    g.append(cyl((0, 0.08, -0.3), (0, 0.08, -1.08), 0.022, 0.02, 12))
    g.append(cyl((0, 0.08, -0.33), (0, 0.08, -0.5), 0.034, None, 12))                       # barrel jacket
    g.append(cyl((0, 0.08, -1.06), (0, 0.08, -1.15), 0.028, 0.034, 12, 40, 0.004))           # flash hider
    g.append(bent([(0, 0.105, -0.55), (0, 0.17, -0.58), (0, 0.17, -0.72), (0, 0.105, -0.75)], 0.01, 5, 0.03))   # carrying handle
    g.append(box((0, 0.14, -0.98), (0.012, 0.05, 0.012), 0.0)); g.append(box((0, 0.175, 0.17), (0.04, 0.05, 0.02), 0.004))   # sights
    g.append(box((-0.15, 0.03, -0.02), (0.1, 0.2, 0.3), 0.01)); g.append(box((-0.15, 0.135, -0.02), (0.11, 0.015, 0.31), 0.004))   # ammunition can
    g.append(box((-0.08, 0.13, -0.06), (0.06, 0.03, 0.1), 0.004, rot=rot_z(-0.5)))           # belt into the feed
    # a small shield on the cradle, split round the barrel
    for sx in (-1, 1): g.append(plate([(sx * 0.045, -0.07), (sx * 0.21, -0.06), (sx * 0.22, 0.24), (sx * 0.045, 0.25)], 'z', -0.42, -0.4, 0.004))
    g.append(plate([(-0.045, 0.13), (0.045, 0.13), (0.045, 0.25), (-0.045, 0.25)], 'z', -0.42, -0.4, 0.004))
    g.append(plate([(-0.045, -0.07), (0.045, -0.07), (0.045, 0.035), (-0.045, 0.035)], 'z', -0.42, -0.4, 0.004))
    g.append(box((0, -0.04, -0.2), (0.04, 0.03, 0.4), 0.004))                                # shield arm
    part('emp_hmg_gun', *g); AO['emp_hmg_gun'] = (0.06, 0.5)
    # ---- the missile launcher's tripod and traversing unit ----
    tt = [cyl((0, 0.55, 0), (0, 0.92, 0), 0.05, 0.045, 12), cyl((0, 0.92, 0), (0, 1.0, 0), 0.12, 0.11, 16, 40, 0.008),
          box((0, 1.0, 0), (0.16, 0.06, 0.2), 0.01), cyl((0, 0.48, 0), (0, 0.58, 0), 0.08, None, 12)]
    for a in (math.radians(-130), math.radians(130), 0.0):
        p = (math.sin(a) * 0.65, 0.0, -math.cos(a) * 0.65)
        tt.append(cyl((p[0] * 0.1, 0.5, p[2] * 0.1), p, 0.026, 0.022, 8))
        tt.append(box((p[0], 0.015, p[2]), (0.1, 0.03, 0.14), 0.008, rot=rot_y(-a)))
    tt.append(box((0.13, 0.78, 0.04), (0.08, 0.12, 0.08), 0.01))                              # traverse lock
    part('emp_tow_tripod', *tt); AO['emp_tow_tripod'] = (0.08, 0.5)
    # ---- the launcher (gun space): the tube, its cradle, the sight box at the left, grips ----
    w = [cyl((0, 0.12, -0.9), (0, 0.12, 0.6), 0.1, None, 18),
         cyl((0, 0.12, -0.9), (0, 0.12, -0.84), 0.115, None, 18, 40, 0.006), cyl((0, 0.12, 0.54), (0, 0.12, 0.6), 0.12, None, 18, 40, 0.006)]
    for z in (-0.45, 0.15): w.append(cyl((0, 0.12, z), (0, 0.12, z + 0.04), 0.108, None, 18))
    w.append(box((0, 0.0, -0.05), (0.14, 0.06, 0.5), 0.008))                                 # cradle
    w.append(cyl((-0.1, 0, 0), (0.1, 0, 0), 0.045, None, 12))                               # trunnion
    w.append(box((-0.2, 0.06, -0.02), (0.18, 0.22, 0.42), 0.015))                            # sight
    w.append(box((-0.2, 0.06, -0.24), (0.14, 0.16, 0.02), 0.004))
    w.append(cyl((-0.22, 0.1, 0.19), (-0.22, 0.1, 0.32), 0.03, 0.035, 10)); w.append(cyl((-0.22, 0.1, 0.32), (-0.22, 0.1, 0.35), 0.045, None, 10))   # eyepiece and cup
    w.append(box((-0.12, 0.06, -0.02), (0.04, 0.06, 0.2), 0.004))
    for sx in (-1, 1): w.append(bent([(sx * 0.12, -0.02, 0.15), (sx * 0.16, -0.12, 0.2), (sx * 0.16, -0.18, 0.24)], 0.018, 6, 0.04))   # grips
    w.append(box((0, 0.24, -0.1), (0.04, 0.03, 0.3), 0.004))                                 # wire / umbilical cover
    part('emp_tow', *w); AO['emp_tow'] = (0.06, 0.5)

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

    # concertina wire: a stretched helix along X with steel pickets. Its levels are built the same way with fewer points
    # a turn and sides (decimation can't thin a 1.2 cm tube: both came out at half the triangles, more vertices)
    def wire(per, sides, name):
        pts = []
        for i in range(22 * per + 1):
            a = i / per * math.tau
            pts.append((-2.0 + i / (22 * per) * 4.0, 0.45 + math.sin(a) * 0.45, math.cos(a) * 0.45))
        wr = [tube(pts, 0.012, N=sides, cap=False, name='coil')]
        for x in (-1.8, 0.0, 1.8):
            wr.append(box((x, 0.55, 0), (0.04, 1.1, 0.04)))
        part(name, *wr)
    wire(14, 4, 'wire'); wire(7, 4, 'wire_l1'); wire(4, 3, 'wire_l2')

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
    build_furniture()
    build_nature()

def leaf_quad(c, size, rot):
    """a flat, two-sided quad (both windings, so it shows from above and below) of size (x, z) centred on c"""
    bm = bmesh.new()
    hx, hz = size[0] / 2, size[1] / 2
    vs = [bm.verts.new(Vector(c) + rot @ Vector(v)) for v in ((-hx, 0, -hz), (hx, 0, -hz), (hx, 0, hz), (-hx, 0, hz))]
    bm.faces.new(vs)
    vs2 = [bm.verts.new(v.co.copy()) for v in reversed(vs)]
    bm.faces.new(vs2)
    return smooth(obj_from_bm(bm, 'leaf'), 80)

def build_nature():
    """Forest dressing placed by map.js: fern (a clump of arching fronds, ~1.2 m across), log (a fallen trunk along X,
    4 m, ~0.5 m thick, with stubs of branches and a broken end), stump (a sawn-off stump with root flare)."""
    # fern: fronds arching out and down from the centre, each a rachis with leaflets either side that shorten towards
    # the tip
    rnd = random.Random(17)
    fr = []
    NP = 11
    for k in range(10):
        a = k / 10 * math.tau + rnd.random() * 0.4
        L = 0.55 + rnd.random() * 0.3
        rise, droop = 0.35 + rnd.random() * 0.25, 0.25 + rnd.random() * 0.15
        pts = []
        for i in range(NP):
            t = i / (NP - 1)
            pts.append((math.cos(a) * L * t, 0.05 + rise * math.sin(t * math.pi * 0.62) - droop * t * t, math.sin(a) * L * t))
        fr.append(tube(pts, [0.012 * (1 - 0.75 * i / (NP - 1)) for i in range(NP)], N=3, flat=0.5))
        for i in range(1, NP - 1):
            t = i / (NP - 1)
            p0 = Vector(pts[i])
            d = (Vector(pts[i + 1]) - Vector(pts[i - 1])).normalized()
            side = d.cross(Vector((0, 1, 0))).normalized()
            w = 0.24 * (1 - t * 0.75)
            for sd in (-1, 1):
                q = p0 + side * sd * w * 0.5 + Vector((0, -0.015 - 0.04 * w, 0))
                fr.append(leaf_quad(q, (w, 0.05 * (1 - t * 0.5)), Matrix.Rotation(math.atan2(-side.z, side.x), 3, 'Y') @ Matrix.Rotation(-sd * 0.35, 3, 'Z')))
    part('fern', *fr)
    AO['fern'] = (0.15, 0.4)

    # fallen log: a long trunk with bark lumps, branch stubs and a jagged broken end
    rings = []
    for i in range(9):
        x = -2.0 + i * 0.5
        r = 0.27 - i * 0.008
        rings.append(ring((x, 0, 0), r, r * 0.95, 2.0, 14, 'x', wobble=lambda t, i=i: 1 + 0.06 * math.sin(t * 5 + i)))
    lg = [loft(rings, sharp=None, name='log')]
    displace_noise(lg[0], 0.025, 6.0, 41)
    for x, a in ((-0.9, 0.5), (0.6, 2.3), (1.4, 4.0)):
        lg.append(cyl((x, 0.0, 0.0), (x + 0.1, math.sin(a) * 0.45, math.cos(a) * 0.45), 0.07, 0.04, 8, sharp=None))
    lg.append(cyl((2.0, 0, 0), (2.18, 0.04, 0.05), 0.2, 0.06, 10, sharp=None))   # splintered end
    part('log', *[at(o, Matrix.Translation((0, 0.25, 0))) for o in lg])
    AO['log'] = (0.25, 0.5)

    # stump: a short sawn trunk on a flared root base
    st = [cyl((0, -0.1, 0), (0, 0.45, 0), 0.26, 0.22, 16, sharp=None)]
    for k in range(5):
        a = k / 5 * math.tau + 0.3
        st.append(cyl((math.cos(a) * 0.12, 0.12, math.sin(a) * 0.12), (math.cos(a) * 0.48, -0.05, math.sin(a) * 0.48), 0.09, 0.04, 8, sharp=None))
    st.append(cyl((0, 0.45, 0), (0, 0.47, 0), 0.215, 0.2, 16))                        # the cut face
    part('stump', *st)
    AO['stump'] = (0.2, 0.5)

def build_furniture():
    """Room furniture placed by map.js (front = -Z, back against the wall at +Z, origin on the floor at the centre;
    `picture` hangs with its back on the wall at z = 0 and its centre at the origin). Overall sizes, which map.js
    relies on to fit pieces into rooms: stove 0.9 x 0.6, dresser 1.3 x 0.5 (2.0 high), wardrobe 1.1 x 0.6 (2.05 high),
    sofa 1.9 x 0.86, armchair 0.9 x 0.86, rug 2.2 x 1.5, crate 0.62 cube, sacks ~1.0 x 0.7, workbench 1.6 x 0.65."""
    # kitchen range: cast-iron body on short feet, oven and firebox doors, hotplates, a brass towel rail, and the
    # flue rising from the back and turning into the wall
    st = [box((0, 0.5, 0), (0.86, 0.72, 0.56), 0.012)]
    st.append(box((0, 0.885, 0), (0.92, 0.035, 0.6), 0.008))                                  # top plate
    st.append(box((0, 0.92, 0.27), (0.92, 0.05, 0.05), 0.006))                                # back upstand
    for sx in (-1, 1):
        for sz in (-1, 1):
            st.append(cyl((sx * 0.38, 0.0, sz * 0.24), (sx * 0.38, 0.15, sz * 0.24), 0.035, 0.025, 10))
    st.append(box((-0.17, 0.5, -0.29), (0.42, 0.42, 0.025), 0.008))                           # oven door
    st.append(box((0.24, 0.62, -0.29), (0.26, 0.22, 0.025), 0.008))                           # firebox door
    st.append(box((0.24, 0.3, -0.29), (0.26, 0.12, 0.02), 0.006))                             # ash pan
    for x in (-0.2, 0.2):
        st.append(cyl((x, 0.9, -0.02), (x, 0.915, -0.02), 0.13, None, 20))                    # hotplate rings
        st.append(cyl((x, 0.9, -0.02), (x, 0.92, -0.02), 0.07, None, 16))
    st.append(bent([(0.28, 0.93, 0.18), (0.28, 1.85, 0.18), (0.28, 1.85, 0.32)], 0.065, N=12, round_=0.12))   # flue into the wall
    st.append(cyl((0.28, 1.4, 0.18), (0.28, 1.43, 0.18), 0.075, None, 12))                    # damper collar
    part('stove', *st)
    AO['stove'] = (0.25, 0.6)
    br_ = [cyl((-0.42, 0.78, -0.31), (0.42, 0.78, -0.31), 0.012, None, 8)]
    for x in (-0.42, 0.42):
        br_.append(box((x, 0.8, -0.3), (0.02, 0.05, 0.03)))
    for x in (-0.17 + 0.15, 0.24):
        br_.append(cyl((x, 0.55, -0.3), (x, 0.55, -0.33), 0.018, None, 8))                   # door knobs
    part('stove_brass', *br_)

    # kitchen dresser: cupboard base with two panelled doors and drawers, worktop, open plate rack above
    dr = [box((0, 0.44, 0.0), (1.28, 0.8, 0.48), 0.008), box((0, 0.06, 0.0), (1.3, 0.12, 0.5), 0.006)]
    dr.append(box((0, 0.87, -0.01), (1.36, 0.04, 0.54), 0.008))                                # worktop
    for sx in (-1, 1):
        dr.append(box((sx * 0.31, 0.36, -0.245), (0.56, 0.48, 0.02), 0.006))                  # door frame
        dr.append(box((sx * 0.31, 0.36, -0.255), (0.44, 0.36, 0.02), 0.01))                   # raised panel
        dr.append(box((sx * 0.31, 0.72, -0.245), (0.56, 0.16, 0.02), 0.006))                  # drawer
    dr.append(box((0, 1.42, 0.225), (1.26, 1.06, 0.03)))                                      # rack back board
    for sx in (-1, 1):
        dr.append(box((sx * 0.63, 1.42, 0.12), (0.035, 1.08, 0.24), 0.004))                   # rack sides
    for y in (1.2, 1.55):
        dr.append(box((0, y, 0.13), (1.24, 0.025, 0.2)))
        dr.append(box((0, y + 0.05, 0.04), (1.24, 0.012, 0.012)))                              # plate rail
    dr.append(box((0, 1.97, 0.1), (1.38, 0.07, 0.3), 0.01))                                    # cornice
    part('dresser', *dr)
    AO['dresser'] = (0.25, 0.6)
    rnd = random.Random(31)
    wr = []
    for y in (0.89, 1.225, 1.575):
        for k in range(5):
            x = -0.5 + k * 0.25 + (rnd.random() - 0.5) * 0.04
            if y < 1.0:                                                                        # jugs and bowls on the worktop
                if rnd.random() < 0.45:
                    continue
                if rnd.random() < 0.5:
                    wr.append(cyl((x, y, 0.05), (x, y + 0.16, 0.05), 0.06, 0.05, 14, sharp=None))
                    wr.append(cyl((x, y + 0.16, 0.05), (x, y + 0.19, 0.05), 0.05, 0.058, 14, sharp=None))
                else:
                    wr.append(cyl((x, y, 0.05), (x, y + 0.07, 0.05), 0.06, 0.1, 14, sharp=None))
                continue
            r = 0.09 + rnd.random() * 0.025                                                    # plates leaning on the back board
            wr.append(at(cyl((0, 0, -0.006), (0, 0, 0.006), r, None, 18), Matrix.Translation((x, y + r + 0.005, 0.17)) @ Matrix.Rotation(-0.2, 4, 'X')))
    part('dresser_ware', *wr)
    AO['dresser_ware'] = (0.1, 0.4)

    # wardrobe: plinth, carcass, two panelled doors, cornice, brass-less wooden knobs
    wd = [box((0, 0.06, 0), (1.12, 0.12, 0.6), 0.006), box((0, 1.05, 0.01), (1.08, 1.86, 0.56), 0.008)]
    for sx in (-1, 1):
        wd.append(box((sx * 0.268, 1.05, -0.27), (0.52, 1.8, 0.025), 0.006))
        for y, h in ((1.45, 0.82), (0.55, 0.62)):
            wd.append(box((sx * 0.268, y, -0.283), (0.38, h, 0.02), 0.012))                   # raised panels
        wd.append(cyl((sx * 0.04, 1.05, -0.28), (sx * 0.04, 1.05, -0.31), 0.016, None, 8))
    wd.append(box((0, 2.0, 0.0), (1.18, 0.08, 0.64), 0.012))
    wd.append(box((0, 1.97, -0.3), (1.14, 0.03, 0.03), 0.006))                                 # moulding
    part('wardrobe', *wd)
    AO['wardrobe'] = (0.25, 0.6)

    # upholstered sofa and armchair (one cloth mesh each, skirted to the floor): plinth, two seat cushions, back
    # cushions, rolled arms
    def settee(name, W, seats):
        D, ob = 0.86, []
        ob.append(box((0, 0.2, 0.02), (W - 0.06, 0.3, D - 0.08), 0.04, 3))                    # base
        ob.append(box((0, 0.52, 0.31), (W - 0.1, 0.62, 0.22), 0.06, 3))                       # back
        cw = (W - 0.4) / seats
        for k in range(seats):
            x = -W / 2 + 0.2 + cw * (k + 0.5)
            ob.append(box((x, 0.42, -0.05), (cw - 0.02, 0.16, D - 0.3), 0.06, 3))             # seat cushion
            ob.append(box((x, 0.64, 0.15), (cw - 0.04, 0.4, 0.16), 0.07, 3, rot=rot_x(-0.18)))   # back cushion
        for sx in (-1, 1):
            ob.append(box((sx * (W / 2 - 0.1), 0.32, 0.0), (0.2, 0.5, D - 0.04), 0.05, 3))    # arm
            ob.append(cyl((sx * (W / 2 - 0.1), 0.6, -D / 2 + 0.02), (sx * (W / 2 - 0.1), 0.6, D / 2 - 0.02), 0.11, None, 14, sharp=None))
        part(name, *ob)
        AO[name] = (0.25, 0.6)
    settee('sofa', 1.9, 2)
    settee('armchair', 0.9, 1)

    # rug: a field and a border band of another colour on top, with fringes at the ends
    part('rug', box((0, 0.006, 0), (2.2, 0.012, 1.5), 0.003))
    rb = [box((0, 0.0135, sz * 0.62), (2.0, 0.004, 0.1)) for sz in (-1, 1)]
    rb += [box((sx * 0.95, 0.0135, 0), (0.1, 0.004, 1.34)) for sx in (-1, 1)]
    rb.append(box((0, 0.0135, 0), (1.1, 0.004, 0.5), fn=lambda x, y, z: (x * (1 - abs(z) * 1.6), y, z)))   # medallion
    for sx in (-1, 1):
        for k in range(15):
            z = -0.7 + k * 0.1
            rb.append(box((sx * 1.15, 0.004, z), (0.1, 0.006, 0.03)))
    part('rug_border', *rb)

    # plank crate with corner battens and a lid
    cr = [box((0, 0.3, 0), (0.6, 0.56, 0.6), 0.006), box((0, 0.6, 0), (0.62, 0.04, 0.62), 0.006)]
    for sx in (-1, 1):
        for sz in (-1, 1):
            cr.append(box((sx * 0.29, 0.3, sz * 0.29), (0.06, 0.6, 0.06), 0.005))
    for y in (0.15, 0.45):
        for sz in (-1, 1):
            cr.append(box((0, y, sz * 0.305), (0.5, 0.06, 0.02), 0.003))
        for sx in (-1, 1):
            cr.append(box((sx * 0.305, y, 0), (0.02, 0.06, 0.5), 0.003))
    part('crate', *cr)
    AO['crate'] = (0.2, 0.5)

    # grain sacks: two lying side by side, a third on top
    sk = []
    for (x, z, ry, sx_, sy_, sz_) in ((-0.22, 0.0, 0.3, 0.32, 0.17, 0.48), (0.25, 0.08, -0.2, 0.3, 0.16, 0.46), (0.02, 0.0, 0.1, 0.27, 0.16, 0.44)):
        y = 0.16 if x != 0.02 else 0.44
        ob = uvsphere((0, 0, 0), (sx_, sy_, sz_), 16, 10, fn=lambda x_, y_, z_: (x_ * (1 - 0.15 * abs(z_)), y_ * (1 - 0.3 * max(0, -y_)), z_))
        displace_noise(ob, 0.015, 9.0, int(x * 100) + 50)
        sk.append(at(ob, Matrix.Translation((x, y, z)) @ Matrix.Rotation(ry, 4, 'Y')))
    part('sacks', *sk)
    AO['sacks'] = (0.2, 0.6)

    # picture on the wall: a painted canvas (own mesh, so it can be coloured per instance) in a moulded frame
    part('picture', box((0, 0, -0.012), (0.48, 0.36, 0.01)))
    pf = []
    for sy in (-1, 1):
        pf.append(box((0, sy * 0.215, -0.018), (0.62, 0.07, 0.036), 0.008))
    for sx in (-1, 1):
        pf.append(box((sx * 0.275, 0, -0.018), (0.07, 0.5, 0.036), 0.008))
    part('picture_frame', *pf)

    # workbench: thick top, legs with a stretcher shelf, a vice and a few tools
    wb = [box((0, 0.86, 0), (1.6, 0.08, 0.65), 0.006), box((0, 0.2, 0.0), (1.44, 0.03, 0.55))]
    for sx in (-1, 1):
        for sz in (-1, 1):
            wb.append(box((sx * 0.72, 0.41, sz * 0.26), (0.08, 0.82, 0.08), 0.004))
        wb.append(box((sx * 0.72, 0.6, 0), (0.05, 0.08, 0.5)))
    wb.append(box((0, 1.1, 0.31), (1.5, 0.45, 0.025)))                                         # tool board
    part('workbench', *wb)
    AO['workbench'] = (0.25, 0.6)
    wi = [box((-0.6, 0.94, -0.27), (0.18, 0.1, 0.12), 0.01), cyl((-0.6, 0.94, -0.33), (-0.6, 0.94, -0.45), 0.012, None, 8)]
    for k, x in enumerate((-0.4, -0.1, 0.25, 0.5)):
        wi.append(box((x, 1.12 - (k % 2) * 0.06, 0.29), (0.03 if k % 2 else 0.24, 0.26 if k % 2 else 0.03, 0.02)))
    wi.append(box((0.3, 0.92, -0.05), (0.32, 0.04, 0.12), 0.006, rot=rot_y(0.4)))
    part('workbench_iron', *wi)

# ================================================================= OIL FIELD (desert)
# Drawn by the client from map.oil (drawOil in main.js); the colliders are boxes in shared/map.js (buildOil), so the
# sizes here are the generator's: derrick A = 2.6 (base half width), H = 21 (legs from the 0.5 m footing to the crown),
# drill floor 3.6-3.9, doghouse at x 2.4..5.0, z -3.0..-0.4; tank r 4, h 8; pumpjack bearing at (0, 3.35, 0) with the
# horsehead toward +Z and the crank shaft at (0, 0.95, -1.9). Pipe fittings for pipe radius PIPE_R, elbow radius PIPE_B.
PIPE_R, PIPE_B = 0.17, 0.4

def bar(p0, p1, r, N=6):
    return cyl(p0, p1, r, None, N, 40)

def build_oilfield():
    A, H, TOP = 2.6, 21.0, 0.55
    lerp_ = lambda a, b, t: a + (b - a) * t
    hw = lambda y: lerp_(A, TOP, (y - 0.5) / (H - 0.5))
    steel, deck, house = [], [], []
    # derrick: four legs, girts at five lifts, X-bracing on every face, the crown block and gin pole, the travelling
    # block hanging on its lines
    for sx, sz in ((-1, -1), (1, -1), (-1, 1), (1, 1)):
        steel.append(bar((sx * A, 0.5, sz * A), (sx * TOP, H, sz * TOP), 0.14, 6))
    lifts = [0.5 + (H - 0.5) * i / 6 for i in range(7)]
    for i in range(1, 7):
        y, h_ = lifts[i], hw(lifts[i])
        for a, b in (((-1, -1), (1, -1)), ((1, -1), (1, 1)), ((1, 1), (-1, 1)), ((-1, 1), (-1, -1))):
            steel.append(bar((a[0] * h_, y, a[1] * h_), (b[0] * h_, y, b[1] * h_), 0.075, 5))
    for i in range(6):
        y0, y1 = lifts[i], lifts[i + 1]; h0, h1 = hw(y0), hw(y1)
        for a, b in (((-1, -1), (1, -1)), ((1, -1), (1, 1)), ((1, 1), (-1, 1)), ((-1, 1), (-1, -1))):
            steel.append(bar((a[0] * h0, y0, a[1] * h0), (b[0] * h1, y1, b[1] * h1), 0.05, 4))
            steel.append(bar((b[0] * h0, y0, b[1] * h0), (a[0] * h1, y1, a[1] * h1), 0.05, 4))
    steel.append(box((0, H + 0.15, 0), (1.7, 0.3, 1.7), 0.02))                                   # water table
    steel.append(box((0, H + 0.75, 0), (1.1, 0.9, 1.3), 0.03))                                   # crown block
    for x in (-0.3, 0, 0.3): steel.append(cyl((x - 0.06, H + 0.8, 0), (x + 0.06, H + 0.8, 0), 0.45, None, 16))   # sheaves
    for sx in (-1, 1): steel.append(bar((sx * 0.7, H + 0.3, 0.7), (0, H + 2.6, 0.7), 0.06))       # gin pole
    steel.append(bar((0, H + 2.6, 0.7), (0, H + 2.6, -0.4), 0.06))
    steel.append(box((0, 12.0, 0), (0.6, 1.3, 0.45), 0.04))                                     # travelling block
    steel.append(cyl((0, 11.35, 0), (0, 10.6, 0), 0.12, 0.05, 8))                              # hook
    for x in (-0.22, -0.07, 0.07, 0.22): steel.append(bar((x, H + 0.4, 0), (x * 0.6, 12.65, 0), 0.018, 4))   # the lines
    # the drill floor and its substructure, railings, stairs down the side, the V-door catwalk out of the front
    F = A + 0.4
    deck.append(box((0, 3.75, 0), (2 * F, 0.3, 2 * F), 0.02))
    for sx, sz in ((-1, -1), (1, -1), (-1, 1), (1, 1)):
        deck.append(box((sx * (F - 0.2), 2.05, sz * (F - 0.2)), (0.35, 3.1, 0.35), 0.01))
    for sx in (-1, 1):
        deck.append(bar((sx * (F - 0.2), 0.5, -(F - 0.2)), (sx * (F - 0.2), 3.6, F - 0.2), 0.06, 4))
        deck.append(bar((sx * (F - 0.2), 0.5, F - 0.2), (sx * (F - 0.2), 3.6, -(F - 0.2)), 0.06, 4))
        deck.append(bar((-(F - 0.2), 0.5, sx * (F - 0.2)), (F - 0.2, 3.6, sx * (F - 0.2)), 0.06, 4))
    for k in range(9):   # railing posts round three sides (the front left open for the V-door)
        t = -F + k * (2 * F / 8)
        for (x, z) in ((-F, t), (t, -F)):
            deck.append(bar((x, 3.9, z), (x, 4.95, z), 0.03, 4))
    for (a, b) in (((-F, 4.95, -F), (-F, 4.95, F)), ((-F, 4.95, -F), (F, 4.95, -F)), ((-F, 4.45, -F), (-F, 4.45, F)), ((-F, 4.45, -F), (F, 4.45, -F))):
        deck.append(bar(a, b, 0.025, 4))
    # stairs down the -X side, toward +Z
    x0 = -F - 0.55
    for side in (-0.45, 0.45):
        deck.append(bar((x0 + side, 3.9, -0.6), (x0 + side, 0.0, 4.4), 0.05, 4))
    for k in range(10):
        t = (k + 0.5) / 10
        deck.append(box((x0, 3.9 - 3.9 * t, -0.6 + 5.0 * t), (0.9, 0.05, 0.28)))
    deck.append(bar((x0 - 0.5, 4.9, -0.6), (x0 - 0.5, 1.0, 4.4), 0.025, 4))
    # V-door catwalk: a ramp from the front edge of the floor down to the pipe rack
    L = 8.0
    deck.append(box((0, 1.95, F + L / 2), (1.6, 0.12, math.hypot(L, 3.9)), 0.0, rot=rot_x(math.atan2(3.9, L))))
    for sx in (-1, 1): deck.append(bar((sx * 0.8, 3.9, F), (sx * 0.8, 0.0, F + L), 0.06, 4))
    # the doghouse on the floor's corner
    house.append(box((3.7, 5.1, -1.7), (2.6, 2.4, 2.6), 0.03))
    house.append(box((3.7, 6.38, -1.7), (2.9, 0.16, 2.9), 0.02))
    deck.append(box((2.42, 4.95, -1.7), (0.06, 1.9, 0.9)))                                      # its door
    deck.append(box((3.7, 5.5, -3.02), (1.1, 0.7, 0.06)))                                       # a window
    part('derrick', *steel); part('derrick_deck', *deck); part('derrick_house', *house)
    AO['derrick_deck'] = (0.6, 0.4); AO['derrick_house'] = (0.8, 0.35)

    # pumpjack: concrete pad and skid, gearbox, motor and belt guard, wellhead; samson post; walking beam with the
    # horsehead (its face an arc about the bearing, so the bridle hangs straight); crank arm with its counterweight
    pad = [box((0, 0.15, -0.2), (1.7, 0.3, 5.8), 0.02)]                                        # the concrete pad (its own mesh: concrete, not paint)
    base = []
    for sx in (-1, 1): base.append(box((sx * 0.55, 0.42, -0.4), (0.14, 0.24, 4.6), 0.01))
    base.append(box((0, 0.95, -1.9), (0.95, 1.0, 1.0), 0.06))                                  # gearbox
    base.append(cyl((-0.55, 0.95, -1.9), (0.55, 0.95, -1.9), 0.11, None, 12))                   # crank shaft
    base.append(cyl((-0.35, 0.72, -2.95), (0.35, 0.72, -2.95), 0.3, None, 16))                  # motor
    base.append(box((0.62, 0.95, -2.4), (0.12, 0.6, 1.3), 0.03))                                # belt guard
    base.append(cyl((0, 0.3, 2.4), (0, 0.75, 2.4), 0.2, None, 12))                              # wellhead: casing
    base.append(cyl((0, 0.75, 2.4), (0, 0.85, 2.4), 0.3, None, 12))                             # flange
    base.append(cyl((0, 0.85, 2.4), (0, 1.25, 2.4), 0.12, None, 10))                            # stuffing box
    base.append(cyl((0, 0.6, 2.4), (0.55, 0.6, 2.4), 0.07, None, 8))                            # flowline tee
    base.append(cyl((0.35, 0.6, 2.25), (0.35, 0.6, 2.55), 0.11, None, 8))                       # its valve
    post = []
    for sx in (-1, 1):
        post.append(bar((sx * 0.6, 0.5, 0.6), (sx * 0.14, 3.2, 0.0), 0.09, 6))
        post.append(bar((sx * 0.6, 0.5, -0.9), (sx * 0.14, 3.2, 0.0), 0.08, 6))
        post.append(bar((sx * 0.45, 1.6, 0.38), (sx * 0.4, 1.6, -0.62), 0.04, 4))
    post.append(bar((-0.42, 1.6, 0.38), (0.42, 1.6, 0.38), 0.04, 4))
    post.append(box((0, 3.25, 0), (0.45, 0.25, 0.4), 0.03))                                    # saddle bearing
    for k in range(5): post.append(box((0.62, 0.8 + k * 0.5, 0.45 - k * 0.09), (0.05, 0.04, 0.3)))   # ladder rungs
    beam = [box((0, 0, 0.1), (0.24, 0.44, 4.4), 0.01)]
    for y in (-0.21, 0.21): beam.append(box((0, y, 0.1), (0.36, 0.05, 4.4), 0.005))             # flanges
    # the horsehead: a deep curved plate, its face an arc of radius 2.4 about the bearing
    prof = [(2.4 * math.sin(math.radians(a)), 2.4 * math.cos(math.radians(a))) for a in range(-30, 16, 3)]
    prof += [(0.2, 1.95), (-0.25, 1.95)]
    beam.append(loft([[(x, y, z) for y, z in prof] for x in (-0.2, 0.2)], sharp=30, name='horsehead'))
    beam.append(box((0, -0.18, -2.15), (1.4, 0.18, 0.3), 0.01))                                 # equaliser
    beam.append(box((0, 0.12, -2.1), (0.3, 0.25, 0.4), 0.01))
    crank = [box((0, 0, -0.5), (0.14, 0.32, 1.25), 0.02)]
    crank.append(box((0, 0, -1.05), (0.24, 0.8, 0.62), 0.04))                                  # counterweight
    crank.append(cyl((0, 0, -0.85), (0.12, 0, -0.85), 0.07, None, 8))                           # crank pin
    part('pumpjack_pad', *pad); part('pumpjack_base', *base); part('pumpjack_post', *post); part('pumpjack_beam', *beam); part('pumpjack_crank', *crank)
    AO['pumpjack_base'] = (0.5, 0.4)

    # storage tank (r 4, h 8): the shell with its wind girder and top angle, a low cone roof; the trim: a spiral
    # stair up the side, the roof handrail, nozzles and a manway near the foot, a vent on the roof, the foundation ring
    R, Ht = 4.0, 8.0
    shell = [cyl((0, 0, 0), (0, Ht, 0), R, None, 48, 40)]
    shell.append(cyl((0, Ht, 0), (0, Ht + 1.0, 0), R + 0.05, 0.4, 48, 30))                     # roof cone
    for y in (Ht - 0.12, 6.3): shell.append(cyl((0, y - 0.07, 0), (0, y + 0.07, 0), R + 0.08, None, 48, 40))
    trim = [cyl((0, -0.4, 0), (0, 0.12, 0), R + 0.35, None, 48, 40)]                           # foundation ring
    a0, a1, rs = math.radians(-20), math.radians(160), R + 0.55
    n = 26
    for k in range(n):
        t = (k + 0.5) / n; a = a0 + (a1 - a0) * t; y = Ht * t
        trim.append(box((math.cos(a) * rs, y, math.sin(a) * rs), (0.9, 0.05, 0.3), rot=rot_y(-a)))
    helix = lambda rr, dy=0.0: [(math.cos(a0 + (a1 - a0) * i / 24) * rr, Ht * i / 24 + dy, math.sin(a0 + (a1 - a0) * i / 24) * rr) for i in range(25)]
    trim.append(tube(helix(R + 1.0, 1.0), 0.03, N=5))                                         # handrail
    for i in range(0, 25, 3):
        q = helix(R + 1.0)[i]; trim.append(bar(q, (q[0], q[1] + 1.0, q[2]), 0.025, 4))
    trim.append(tube(helix(R + 0.1, -0.05), 0.04, N=5))                                       # inner stringer
    trim.append(tube(helix(R + 1.0, -0.05), 0.04, N=5))                                       # outer stringer
    ring_ = [(math.cos(math.tau * i / 40) * (R - 0.15), Ht + 1.0, math.sin(math.tau * i / 40) * (R - 0.15)) for i in range(41)]
    trim.append(tube(ring_, 0.03, N=5))
    for i in range(0, 40, 2):
        q = ring_[i]; trim.append(bar((q[0], Ht + 0.05, q[2]), q, 0.02, 4))
    for ang in (0.4, 1.9, 3.5):
        trim.append(cyl((math.cos(ang) * (R - 0.1), 0.7, math.sin(ang) * (R - 0.1)), (math.cos(ang) * (R + 0.45), 0.7, math.sin(ang) * (R + 0.45)), 0.18, None, 12))
        trim.append(cyl((math.cos(ang) * (R + 0.4), 0.7, math.sin(ang) * (R + 0.4)), (math.cos(ang) * (R + 0.5), 0.7, math.sin(ang) * (R + 0.5)), 0.3, None, 12))
    trim.append(cyl((math.cos(5.2) * (R - 0.1), 1.0, math.sin(5.2) * (R - 0.1)), (math.cos(5.2) * (R + 0.2), 1.0, math.sin(5.2) * (R + 0.2)), 0.42, None, 16))   # manway
    trim.append(cyl((0.8, Ht + 0.85, 0.5), (0.8, Ht + 1.5, 0.5), 0.2, None, 10))                # vent
    trim.append(cyl((0.8, Ht + 1.5, 0.5), (0.8, Ht + 1.65, 0.5), 0.32, 0.05, 10))
    part('oil_tank', *shell); part('oil_tank_trim', *trim)
    AO['oil_tank_trim'] = (0.5, 0.35)

    # pipe fittings (pipe radius PIPE_R): a long-radius elbow turning from travelling +Z (in at (0, 0, -B)) to +X (out
    # at (B, 0, 0)) about the corner at the origin; a tee (run along Z, branch to +X); a flange; a gate valve with its
    # handwheel up; a pipe support stand 1 m tall (scaled to fit) with a saddle under a pipe along Z
    B, r = PIPE_B, PIPE_R
    arcp = [(B - B * math.cos(t * math.pi / 2 / 12), 0, -B + B * math.sin(t * math.pi / 2 / 12)) for t in range(13)]
    el = [tube(arcp, r, N=14, cap=False)]
    el.append(cyl((0, 0, -B - 0.03), (0, 0, -B + 0.05), r + 0.07, None, 14))
    el.append(cyl((B - 0.05, 0, 0), (B + 0.03, 0, 0), r + 0.07, None, 14))
    part('pipe_elbow', *el)
    tee = [cyl((0, 0, -0.42), (0, 0, 0.42), r + 0.02, None, 14), cyl((0, 0, 0), (0.42, 0, 0), r + 0.01, None, 14)]
    for p0, p1 in (((0, 0, -0.45), (0, 0, -0.37)), ((0, 0, 0.37), (0, 0, 0.45)), ((0.37, 0, 0), (0.45, 0, 0))): tee.append(cyl(p0, p1, r + 0.08, None, 14))
    part('pipe_tee', *tee)
    fl = [cyl((0, 0, -0.045), (0, 0, 0.045), r + 0.08, None, 16)]
    for k in range(8):
        a = math.tau * k / 8; fl.append(cyl((math.cos(a) * (r + 0.05), math.sin(a) * (r + 0.05), -0.07), (math.cos(a) * (r + 0.05), math.sin(a) * (r + 0.05), 0.07), 0.018, None, 6))
    part('pipe_flange', *fl)
    va = [box((0, 0, 0), (0.42, 0.42, 0.5), 0.05)]
    for z in (-0.28, 0.28): va.append(cyl((0, 0, z - 0.04), (0, 0, z + 0.04), r + 0.08, None, 14))
    va.append(box((0, 0.42, 0), (0.24, 0.5, 0.24), 0.03))
    va.append(cyl((0, 0.67, 0), (0, 1.0, 0), 0.025, None, 6))
    va.append(at(torus((0, 0, 0.9), 0.22, 0.025, 20, 6), Matrix.Rotation(-math.pi / 2, 4, 'X')))
    for k in range(4):
        a = math.tau * k / 4; va.append(bar((0, 0.9, 0), (math.cos(a) * 0.22, 0.9, math.sin(a) * 0.22), 0.015, 4))
    part('pipe_valve', *va)
    sp = [box((0, 0.03, 0), (0.9, 0.06, 0.3)), box((0, 0.97, 0), (0.7, 0.06, 0.16))]
    for sx in (-1, 1): sp.append(box((sx * 0.28, 0.5, 0), (0.07, 0.94, 0.12)))
    sp.append(cyl((-0.15, 1.0, 0), (0.15, 1.0, 0), 0.04, None, 6))
    part('pipe_support', *sp)

# ================================================================= RADAR STATION (desert)
# Drawn by drawRadar in main.js from map.radar; colliders in shared/map.js (buildRadar). Origins at the flag's level:
# the tower 5.2 m square, its gallery deck at 11-11.4 (6 m square), the radome (r 4.6) centred 0.85 r above the deck;
# the search radar's lattice mast from its plinth (0.8) to the turning head at 7; aerials 10 m tall (scaled to fit).
def rrect(cx, cz, hx, hz, y, n=4.0, N=32):
    return ring((cx, y, cz), hx, hz, n, N, 'y')

def build_radar():
    A, HT = 2.6, 11.0
    con, trim, dome = [], [], []
    con.append(box((0, 4.0, 0), (2 * A, 14.0, 2 * A), 0.04))                                  # the shaft (into the ground below the flag)
    for sx, sz in ((-1, -1), (1, -1), (-1, 1), (1, 1)): con.append(box((sx * (A - 0.15), 4.0, sz * (A - 0.15)), (0.55, 14.0, 0.55), 0.03))   # corner piers
    for y in (3.4, 7.2): con.append(box((0, y, 0), (2 * A + 0.25, 0.22, 2 * A + 0.25), 0.03))   # string courses
    con.append(box((0, 10.75, 0), (2 * A + 0.4, 0.5, 2 * A + 0.4), 0.04))                       # the cornice under the deck
    trim.append(box((0, 1.1, A + 0.03), (1.15, 2.2, 0.08), 0.01))                               # steel door
    trim.append(box((0, 2.35, A + 0.08), (1.5, 0.12, 0.25), 0.01))                              # its hood
    for y in (5.0, 8.6):
        for sx in (-1, 1): trim.append(box((sx * 1.2, y, A + 0.03), (0.4, 0.9, 0.06)))          # slit windows
    for y in (3.0, 6.0, 9.0): trim.append(box((A + 0.25, y, 1.4), (0.5, 0.7, 0.8), 0.02))       # equipment boxes on the side
    for zc in (-0.25, 0.25): trim.append(bar((-A - 0.25, 0.0, zc), (-A - 0.25, 12.4, zc), 0.035, 5))   # the ladder up the back
    for k in range(40): trim.append(bar((-A - 0.25, 0.3 + k * 0.29, -0.25), (-A - 0.25, 0.3 + k * 0.29, 0.25), 0.018, 4))
    for k in range(9):                                                                         # its safety cage
        y = 3.0 + k * 0.95
        trim.append(tube([(-A, y, -0.45), (-A - 0.75, y, -0.45), (-A - 0.75, y, 0.45), (-A, y, 0.45)], 0.02, N=4, cap=False))
    for x in (-A - 0.75,): trim.append(bar((x, 3.0, 0), (x, 10.6, 0), 0.02, 4))
    D = A + 0.4
    trim.append(box((0, 11.2, 0), (2 * D, 0.4, 2 * D), 0.02))                                  # the gallery deck
    for k in range(13):
        t = -D + k * (2 * D / 12)
        for (x, z) in ((t, -D), (t, D), (-D, t), (D, t)): trim.append(bar((x, 11.4, z), (x, 12.45, z), 0.025, 4))
    for y in (11.95, 12.45):
        trim.append(tube([(-D, y, -D), (D, y, -D), (D, y, D), (-D, y, D), (-D, y, -D)], 0.025, N=4, cap=False))
    trim.append(cyl((0, 11.4, 0), (0, 12.3, 0), 4.2, None, 40, 40))                           # the radome's equipment ring
    # the radome: a geodesic sphere of flat panels with a seam between each
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=3, radius=4.6)
    bmesh.ops.inset_individual(bm, faces=bm.faces[:], thickness=0.035, depth=-0.012)
    bmesh.ops.translate(bm, verts=bm.verts, vec=Vector((0, 11.4 + 0.85 * 4.6, 0)))
    dome.append(smooth(obj_from_bm(bm, 'radome'), 5))
    part('radar_tower', *con); part('radar_trim', *trim); part('radome', *dome)
    AO['radar_tower'] = (1.2, 0.45); AO['radar_trim'] = (0.6, 0.35); AO['radome'] = (0.3, 0.25)

    # the search radar: a four-legged lattice mast with a platform, the turning pedestal, and the antenna - an open
    # curved reflector of slats on rails, its back truss and the feed horn out on a boom - tilted back 0.22 rad
    m = []
    for sx, sz in ((-1, -1), (1, -1), (-1, 1), (1, 1)): m.append(bar((sx * 0.75, 0.8, sz * 0.75), (sx * 0.45, 6.8, sz * 0.45), 0.06, 6))
    lev = [0.8 + 6.0 * i / 4 for i in range(5)]
    hwm = lambda y: 0.75 + (0.45 - 0.75) * (y - 0.8) / 6.0
    for i in range(4):
        y0, y1 = lev[i], lev[i + 1]; h0, h1 = hwm(y0), hwm(y1)
        for a, b in (((-1, -1), (1, -1)), ((1, -1), (1, 1)), ((1, 1), (-1, 1)), ((-1, 1), (-1, -1))):
            m.append(bar((a[0] * h1, y1, a[1] * h1), (b[0] * h1, y1, b[1] * h1), 0.035, 4))
            m.append(bar((a[0] * h0, y0, a[1] * h0), (b[0] * h1, y1, b[1] * h1), 0.025, 4))
    m.append(box((0, 6.9, 0), (2.0, 0.12, 2.0), 0.01))                                        # platform
    for k in range(9):
        t = -1.0 + k * 0.25
        for (x, z) in ((t, -1.0), (t, 1.0), (-1.0, t), (1.0, t)): m.append(bar((x, 6.96, z), (x, 7.9, z), 0.018, 4))
    m.append(tube([(-1, 7.9, -1), (1, 7.9, -1), (1, 7.9, 1), (-1, 7.9, 1), (-1, 7.9, -1)], 0.02, N=4, cap=False))
    part('radar_mast', *m)
    hd = [cyl((0, 0.0, 0), (0, 0.55, 0), 0.6, None, 24), cyl((0, 0.55, 0), (0, 0.7, 0), 0.45, None, 24)]
    hd.append(box((0, 1.1, -0.35), (0.7, 0.8, 0.9), 0.04))                                    # drive housing
    for sx in (-1, 1): hd.append(box((sx * 0.45, 1.35, 0.1), (0.12, 1.0, 0.25), 0.02))        # the yoke
    part('radar_head', *hd)
    ant = []
    T = Matrix.Translation((0, 1.6, 0)) @ Matrix.Rotation(0.22, 4, 'X') @ Matrix.Translation((0, -1.6, 0))
    bow = lambda x: 0.45 + x * x * 0.05
    for i in range(-14, 15):                                                                    # slats
        x = i * 0.21
        ant.append(at(bar((x, 1.0, bow(x)), (x, 2.5, bow(x)), 0.022, 4), T))
    for y in (1.0, 1.5, 2.0, 2.5):                                                               # rails
        ant.append(at(tube([(i * 0.2, y, bow(i * 0.2) + 0.03) for i in range(-15, 16)], 0.03, N=4), T))
    for i in range(-3, 4):                                                                       # back truss
        x = i * 0.9
        ant.append(at(bar((x, 1.0, bow(x) + 0.05), (x * 0.3, 1.6, 0.0), 0.03, 4), T))
        ant.append(at(bar((x, 2.5, bow(x) + 0.05), (x * 0.3, 1.6, 0.0), 0.03, 4), T))
    ant.append(at(cyl((-0.5, 1.6, 0), (0.5, 1.6, 0), 0.09, None, 10), T))                     # the elevation axle
    ant.append(at(bar((0, 1.6, 0.4), (0, 1.75, -2.0), 0.05, 6), T))                           # feed boom
    for sx in (-1, 1): ant.append(at(bar((sx * 1.2, 1.2, bow(1.2)), (0, 1.75, -1.9), 0.02, 4), T))
    ant.append(at(box((0, 1.75, -2.15), (0.5, 0.36, 0.42), 0.03, fn=lambda x, y, z: (x * (1 + z), y * (1 + z), z)), T))   # feed horn
    part('radar_antenna', *ant)
    AO['radar_mast'] = (0.4, 0.3)
    # an aerial: a guyed mast 10 m tall with dipoles near the top (drawn scaled to its height)
    ae = [cyl((0, 0, 0), (0, 10, 0), 0.07, 0.04, 8), box((0, 0.04, 0), (0.5, 0.08, 0.5))]
    for k in range(3):
        a = math.tau * k / 3
        ae.append(bar((0, 8.0, 0), (math.cos(a) * 4.0, 0.0, math.sin(a) * 4.0), 0.008, 3))   # guys
        ae.append(box((math.cos(a) * 4.0, 0.05, math.sin(a) * 4.0), (0.25, 0.1, 0.25)))      # anchors
    for y in (8.6, 9.2, 9.8): ae.append(bar((-0.7, y, 0), (0.7, y, 0), 0.02, 4))
    part('radar_aerial', *ae)

# ================================================================= CABLE CAR (alpine)
# Drawn by main.js from map.cableLines (drawCabin, drawCableCar); colliders in shared/map.js (the cable cars). The
# cabin's origin is the middle of its floor (2.2 x 2.3, 2.5 tall, the haul cable 4.5 above the floor); the hanger
# reaches out along +X (drawn turned about Y for a cabin on the -X cable). A pylon's column is 1 m tall, drawn
# stretched from its footing to the crosshead; the crosshead's origin is the column top, the cables 1.0 above it at
# x = +-1.9 (CABLE.spread); the bull wheel stands on the station's ground, its rim 6.2 up with radius 1.9; the hold-down
# gantry beam's origin is its underside, the cables 0.58 below it.
def build_cablecar():
    HX, HZ = 1.1, 1.15
    body, band, roof, dark, hang = [], [], [], [], []
    def shell(y0, y1, k0, k1, t=0.05):
        ob = loft([rrect(0, 0, HX * k0, HZ * k0, y0, 5.0, 40), rrect(0, 0, HX * k1, HZ * k1, y1, 5.0, 40)], False, False, sharp=40)
        return solidify(ob, t)
    body.append(shell(0.08, 1.02, 0.92, 1.0))                                                   # the lower body, tapering in toward the floor
    body.append(shell(2.1, 2.42, 1.0, 0.97))                                                    # the band over the windows
    for sx, sz in ((-1, -1), (1, -1), (-1, 1), (1, 1)):                                         # corner posts
        body.append(cyl((sx * HX * 0.84, 1.0, sz * HZ * 0.84), (sx * HX * 0.84, 2.12, sz * HZ * 0.84), 0.065, None, 10))   # (inside the rounded corner)
    for sx in (-1, 1): body.append(cyl((sx * (HX - 0.03), 1.0, 0), (sx * (HX - 0.03), 2.12, 0), 0.04, None, 8))   # mullions
    for sz in (-1, 1): body.append(cyl((0, 1.0, sz * (HZ - 0.03)), (0, 2.12, sz * (HZ - 0.03)), 0.04, None, 8))
    band.append(shell(0.96, 1.1, 1.005, 1.005, 0.06))                                            # the yellow band
    band.append(shell(0.08, 0.16, 0.925, 0.93, 0.06))
    rf = loft([rrect(0, 0, HX * 0.99, HZ * 0.99, 2.42, 5.0, 40), rrect(0, 0, HX * 0.93, HZ * 0.93, 2.56, 5.0, 40), rrect(0, 0, HX * 0.6, HZ * 0.6, 2.66, 4.0, 40)], False, True, sharp=40)
    roof.append(rf)
    roof.append(box((0, 2.72, 0), (0.7, 0.12, 0.8), 0.04))                                     # roof unit
    dark.append(box((0, 0.1, 0), (2 * HX * 0.8, 0.06, 2 * HZ * 0.8), 0.01))                    # floor
    for zc in (0.25, -0.7):                                                                     # benches
        dark.append(box((0, 0.42, zc), (1.75, 0.07, 0.42), 0.01)); dark.append(box((0, 0.21, zc - 0.15), (1.7, 0.38, 0.06)))
        dark.append(box((0, 0.75, zc - 0.2), (1.8, 0.6, 0.05), 0.01))
    for sz in (-1, 1): dark.append(box((0, 1.04, sz * HZ * 1.006), (2 * HX * 0.7, 0.03, 0.02)))   # window sill rubbers
    for sx in (-1, 1): dark.append(box((sx * HX * 1.006, 1.04, 0), (0.02, 0.03, 2 * HZ * 0.7)))
    part('gondola_body', *body); part('gondola_band', *band); part('gondola_roof', *roof); part('gondola_dark', *dark)
    AO['gondola_body'] = (0.5, 0.4); AO['gondola_dark'] = (0.5, 0.45)
    # the hanger: off the roof mount, out past the crossheads' ends, up, and in over the cable to the grip carriage
    top = 4.5
    hang.append(bent([(0, 2.7, 0), (0.9, 2.75, 0), (0.9, top + 0.42, 0), (0.12, top + 0.42, 0)], 0.075, N=10, round_=0.35))
    hang.append(box((0, 2.75, 0), (0.5, 0.18, 0.5), 0.03))                                     # the mount
    hang.append(box((0, top + 0.38, 0), (0.3, 0.16, 1.0), 0.03))                               # the carriage over the rope
    for z in (-0.35, 0.35): hang.append(cyl((-0.08, top + 0.15, z), (0.08, top + 0.15, z), 0.13, None, 14))   # its wheels on the rope
    hang.append(box((0.1, top + 0.15, 0), (0.08, 0.3, 0.9), 0.01))                             # the grip jaw
    part('gondola_hanger', *hang)

    # pylon: a tapering steel column with a flange ring at the foot (1 m tall: stretched to fit)
    col = [cyl((0, 0, 0), (0, 1, 0), 0.62, 0.42, 20), cyl((0, 0, 0), (0, 0.02, 0), 0.85, None, 20)]
    for sx in (-1, 1): col.append(cyl((sx * 0.2, 0.0, 0.58), (sx * 0.2, 1.0, 0.4), 0.025, None, 4))   # the ladder's rails
    part('cable_pylon', *col)
    # crosshead: a truss across the line, a catwalk and handrail along it, the sheave trains (rocker beams with four
    # wheels each) the haul cables ride on at +-1.9
    ch = [box((0, 0.05, 0), (5.0, 0.12, 0.5)), box((0, 0.65, 0), (5.0, 0.12, 0.5))]
    for k in range(-5, 6):
        x = k * 0.45; ch.append(bar((x, 0.05, 0), (x + 0.22, 0.65, 0), 0.03, 4))
    ch.append(box((0, 0.3, 0), (1.0, 0.6, 0.8), 0.04))                                         # the head on the column
    ch.append(box((0, 0.0, -0.6), (5.0, 0.04, 0.6)))                                            # catwalk
    for k in range(-5, 6): ch.append(bar((k * 0.5, 0.0, -0.88), (k * 0.5, 1.0, -0.88), 0.02, 4))
    ch.append(bar((-2.5, 1.0, -0.88), (2.5, 1.0, -0.88), 0.025, 4))
    part('cable_crosshead', *ch)
    sh = []
    for sx in (-1.9, 1.9):
        sh.append(box((sx, 0.78, 0), (0.18, 0.14, 1.2), 0.02))
        for z in (-0.45, -0.15, 0.15, 0.45): sh.append(cyl((sx - 0.06, 0.92, z), (sx + 0.06, 0.92, z), 0.1, None, 12))
    part('cable_sheaves', *sh)
    # bull wheel: its column and the canopy roof over the wheel (frame), and the wheel - rim, hub, eight spokes
    bf = [cyl((0, 0, 0), (0, 5.6, 0), 0.45, 0.38, 16), cyl((0, 0, 0), (0, 0.15, 0), 0.8, None, 16)]
    for k in range(4):
        a = math.tau * k / 4 + 0.39; bf.append(bar((math.cos(a) * 0.3, 5.0, math.sin(a) * 0.3), (math.cos(a) * 2.2, 7.15, math.sin(a) * 2.2), 0.05, 6))
    bf.append(cyl((0, 7.1, 0), (0, 7.4, 0), 2.6, 1.2, 28))                                     # canopy
    bf.append(cyl((0, 5.6, 0), (0, 7.2, 0), 0.25, None, 12))                                   # the axle post
    bw = [at(torus((0, 0, 0), 1.9, 0.12, 40, 8), Matrix.Translation((0, 6.2, 0)) @ Matrix.Rotation(math.pi / 2, 4, 'X'))]
    bw.append(cyl((0, 6.0, 0), (0, 6.4, 0), 0.45, None, 16))
    for k in range(8):
        a = math.tau * k / 8; bw.append(bar((math.cos(a) * 0.4, 6.2, math.sin(a) * 0.4), (math.cos(a) * 1.82, 6.2, math.sin(a) * 1.82), 0.05, 5))
    part('cable_bullwheel_frame', *bf); part('cable_bullwheel', *bw)
    # hold-down gantry beam (posts drawn as rods): a box girder across both tracks, a sheave pair pressing each cable
    gb = [box((0, 0.2, 0), (8.0, 0.4, 0.45), 0.02)]
    for sx in (-1.9, 1.9):
        gb.append(box((sx, -0.15, 0), (0.16, 0.35, 0.9)))
        for z in (-0.25, 0.25): gb.append(cyl((sx - 0.05, -0.32, z), (sx + 0.05, -0.32, z), 0.11, None, 12))
    part('cable_gantry', *gb)

# ================================================================= RUINED FORT (desert)
# Drawn by drawFort in main.js from map.fort; colliders in shared/map.js (buildFort). The curtain walls are the
# destructible blocks themselves (adobe shading, MAT.ADOBE); these are the rest. Tower: round and battered, centred
# 3 m in from the fort's corner, its top platform at 4.0 (a step up from the 3.6 m wall walk), merlons round its
# outward quarter (local +X / +Z). Gatehouse: origin mid-opening at the wall's centre line, X along the wall, Z
# inward; the opening 6 m (x +-3), pylons to x +-5, 2.4 deep, 6 m tall, a lintel from 4.8 over an arch. Door leaf:
# hinge at the origin, 3 m along +X, 4.4 tall. Stairs: nine hewn steps up along +Z (run 0.62, rise 0.4), 1.1 wide.
def build_fort():
    rnd = random.Random(11)
    adobe, timber, iron, rock = [], [], [], []
    # tower
    rings = [ring((0, y, 0), r, r, 2.0, 40, 'y', wobble=lambda t, y=y: 1 + 0.015 * math.sin(t * 5 + y)) for y, r in ((-1.5, 3.7), (0.0, 3.55), (2.0, 3.35), (4.0, 3.2))]
    adobe.append(loft(rings, True, True, sharp=None, name='tower'))
    adobe.append(cyl((0, 3.85, 0), (0, 4.05, 0), 3.25, None, 40))                                  # a lip round the top
    for k, th in enumerate((0, 30, 60, 90)):                                                         # merlons on the outward quarter
        a = math.radians(th + 3 * math.sin(k)); x, z = math.cos(a) * 2.95, math.sin(a) * 2.95
        adobe.append(box((x, 4.55, z), (0.9, 1.1, 0.55), 0.05, rot=rot_y(-a + math.pi / 2)))
    for th in (-20, 15, 45, 75, 110):                                                                # arrow slits (dark plates)
        a = math.radians(th); r = 3.42
        timber.append(box((math.cos(a) * r, 1.9, math.sin(a) * r), (0.13, 0.95, 0.04), rot=rot_y(-a + math.pi / 2)))
    for k in range(14):                                                                              # vigas: the roof beams' ends
        a = math.tau * k / 14
        timber.append(cyl((math.cos(a) * 3.0, 3.55, math.sin(a) * 3.0), (math.cos(a) * 3.65, 3.5, math.sin(a) * 3.65), 0.085, None, 6))
    part('fort_tower', *adobe); part('fort_timber', *timber)
    AO['fort_tower'] = (1.0, 0.4)
    # gatehouse: battered pylons with merlons, a lintel over an arch, timber beams, a carved stone sill
    ga, gt = [], []
    for sx in (-1, 1):
        x0, x1 = 3.0 * sx, 5.0 * sx
        cx = (x0 + x1) / 2
        ga.append(box((cx, 2.25, 0), (2.0, 7.5, 2.4), 0.06, fn=lambda x, y, z: (x * (1.0 - (y + 0.5) * 0.08), y, z * (1.0 - (y + 0.5) * 0.08))))
        for dz in (-0.75, 0.75): ga.append(box((cx, 6.4, dz), (1.4, 0.9, 0.5), 0.05))
        gt.append(box((x0 + sx * 0.05, 2.1, 0), (0.12, 4.2, 2.45)))                                # door jamb post
    prof = [(-3.0, 4.2)] + [(-3.0 + 6.0 * i / 16, 4.2 + 0.6 * math.sin(math.pi * i / 16)) for i in range(1, 16)] + [(3.0, 4.2), (3.0, 6.0), (-3.0, 6.0)]
    ga.append(loft([[(x, y, z) for x, y in prof] for z in (-1.2, 1.2)], sharp=30, name='lintel'))
    for k in range(4): ga.append(box((-2.25 + k * 1.5, 6.4, -0.75), (1.0, 0.9, 0.5), 0.05))     # merlons over the gate
    gt.append(box((0, 4.15, 0), (6.4, 0.25, 2.5)))                                                  # the timber lintel beam
    for k in range(7): gt.append(cyl((-3 + k, 5.6, -1.2), (-3 + k, 5.55, -1.7), 0.09, None, 6))   # vigas out of the face
    rock.append(box((0, 0.05, 0), (6.0, 0.15, 2.4), 0.03))                                         # the worn sill
    part('fort_gate', *ga); part('fort_gate_timber', *gt)
    AO['fort_gate'] = (1.0, 0.4)
    # a door leaf: vertical boards with gaps, two battens and a brace behind, strap hinges, stud rows, a ring pull
    dw, dh, nb = 3.0, 4.4, 6
    leaf, ir = [], []
    for k in range(nb):
        w = dw / nb
        leaf.append(box((w * (k + 0.5), dh / 2 + rnd.uniform(-0.02, 0.02), 0), (w - 0.025, dh - rnd.uniform(0.0, 0.06), 0.12), 0.01))
    for y in (0.8, 3.6): leaf.append(box((dw / 2, y, -0.1), (dw - 0.15, 0.22, 0.08), 0.01))     # battens (inner side)
    L = math.hypot(dw - 0.3, 2.6)
    leaf.append(box((dw / 2, 2.2, -0.1), (L, 0.2, 0.08), 0.01, rot=rot_z(math.atan2(2.6, dw - 0.3))))
    for y in (0.8, 2.2, 3.6):
        ir.append(box((1.0, y, 0.075), (2.0, 0.12, 0.025)))                                         # strap hinges
        ir.append(cyl((0.0, y - 0.15, 0.0), (0.0, y + 0.15, 0.0), 0.06, None, 8))                  # hinge pins
    for y in (0.4, 1.5, 2.9, 4.0):
        for k in range(nb): ir.append(cyl((dw / nb * (k + 0.5), y, 0.06), (dw / nb * (k + 0.5), y, 0.1), 0.03, None, 6))   # studs
    ir.append(at(torus((dw - 0.45, 1.5, 0.12), 0.12, 0.018, 16, 6), Matrix.Identity(4)))
    part('fort_door', *leaf); part('fort_door_iron', *ir)
    AO['fort_door'] = (0.3, 0.4)
    # hewn rock stairs: each step two or three stones, a little uneven, worn down at the middle, on a rubble footing.
    # The stones have the one-step hardened bevel (box1: it reads as the rounded edge the two-step one gave, the
    # side course's joints as before, at 44 triangles a stone against 108), and the footing is one stepped block under
    # them all, unbevelled (seen only in the hairline gaps between stones and, should the wall behind fall, as a plain
    # face: nine bevelled boxes there had cost 900 triangles)
    st = []
    core = [(0.0, -0.3)]
    for k in range(9):
        z0, z1, top = k * 0.62, (k + 1) * 0.62, (k + 1) * 0.4
        cuts = [-0.55] + sorted(rnd.uniform(-0.25, 0.25) for _ in range(rnd.choice((1, 2)))) + [0.55]
        for a, b in zip(cuts, cuts[1:]):
            h = top + rnd.uniform(-0.025, 0.02)
            ob = box1(((a + b) / 2, (h - 0.35 + h) / 2 - 0.0, (z0 + z1) / 2 + rnd.uniform(-0.02, 0.02)), (b - a - 0.02, 0.35, z1 - z0 - 0.015), 0.04)
            displace_noise(ob, 0.012, 9.0, seed=k * 7 + int(a * 100))
            st.append(ob)
        core += [(z0, top - 0.35), (z1, top - 0.35)]                                                  # the rubble core under it
    core.append((9 * 0.62, -0.3))
    st.append(plate(core, 'x', -0.53, 0.53))
    for k in range(9):                                                                               # the open side: coursed stones following the steps
        for c in range(k + 1):
            y0 = -0.2 + c * 0.4 if c else -0.2
            ob = box1((0.5 + rnd.uniform(-0.02, 0.03), y0 + 0.2 + (0.1 if c == 0 else 0), k * 0.62 + 0.31 + rnd.uniform(-0.03, 0.03)),
                      (0.14 + rnd.uniform(0.0, 0.05), 0.38 + (0.2 if c == 0 else 0), 0.6 - rnd.uniform(0.0, 0.05)), 0.035)
            displace_noise(ob, 0.012, 8.0, seed=100 + k * 10 + c); st.append(ob)
    part('fort_stairs', *st)
    AO['fort_stairs'] = (0.5, 0.45)
    # far off, their outline: one block stepped to the treads' tops, from the wall out over the side course
    outline = [(0.0, -0.3)] + [p for k in range(9) for p in ((k * 0.62, (k + 1) * 0.4), ((k + 1) * 0.62, (k + 1) * 0.4))] + [(9 * 0.62, -0.3)]
    LOD_BUILT['fort_stairs'] = {2: [plate(outline, 'x', -0.55, 0.58)]}

# ================================================================= CABLE CAR STATION (alpine)
# Its own building (map.cableLines[].stations; colliders in shared/map.js): 9 m square, origin at the middle of its
# ground floor, local +Z toward the line (where the bull wheel stands). A stone plinth, larch-clad walls, windows, a
# low gable roof with its ridge along Z, so the gable faces the line and the bull wheel's canopy clears it; a doorway
# in each gable (the platform side +Z, the street side -Z), a sign board over the platform door.
def build_station():
    S, T, EAVE = 4.5, 0.4, 4.6
    base, wall, roof, trim, glass = [], [], [], [], []
    base.append(box((0, 0.2, 0), (2 * S + 0.15, 1.6, 2 * S + 0.15), 0.04))                         # stone plinth (the lower 1 m)
    base.append(box((0, -0.55, 0), (2 * S + 0.3, 0.6, 2 * S + 0.3), 0.03))
    for sz in (-1, 1): base.append(box((0, 0.1, sz * (S + 0.7)), (2.4, 0.8, 1.4), 0.03))           # the step up to each door (top at 0.5; the floor at 1.0)
    # walls: four boards-clad panels above the plinth with door and window openings (a wall is boxes round its holes)
    def panel(axis, c, holes):   # holes: list of (u0, u1, y0, y1)
        us = sorted({-S, S} | {h[0] for h in holes} | {h[1] for h in holes})
        for u0, u1 in zip(us, us[1:]):
            ys = [1.0, EAVE]
            hs = [h for h in holes if h[0] <= u0 + 1e-6 and h[1] >= u1 - 1e-6]
            for h in hs: ys += [h[2], h[3]]
            ys = sorted(set(ys))
            for y0, y1 in zip(ys, ys[1:]):
                if any(h[2] <= y0 + 1e-6 and h[3] >= y1 - 1e-6 for h in hs): continue
                cu, su = (u0 + u1) / 2, u1 - u0
                wall.append(box((cu, (y0 + y1) / 2, c) if axis == 'x' else (c, (y0 + y1) / 2, cu), (su, y1 - y0, T) if axis == 'x' else (T, y1 - y0, su)))
    door, win = (-0.8, 0.8, 1.0, 3.3), [(-3.4, -1.9, 2.0, 3.4), (1.9, 3.4, 2.0, 3.4)]
    panel('x', S - T / 2, [door] + win)                                                             # the platform gable (+Z)
    panel('x', -S + T / 2, [door] + win)                                                            # the street gable (-Z)
    panel('z', S - T / 2, [(-3.0, -1.2, 2.0, 3.4), (1.2, 3.0, 2.0, 3.4)])                           # the long sides
    panel('z', -S + T / 2, [(-3.0, -1.2, 2.0, 3.4), (1.2, 3.0, 2.0, 3.4)])
    # gable triangles over the eaves, boarded
    for sz in (-1, 1):
        tri = [(-S, EAVE), (S, EAVE), (0, EAVE + S * 0.47)]
        wall.append(loft([[(x, y, sz * (S - T / 2) + d) for x, y in tri] for d in (-T / 2, T / 2)], sharp=30, name='gable'))
    # the roof: two slopes with a deep overhang, a ridge cap; the platform end lower over the bull wheel's side
    O = 1.0
    for sx in (-1, 1):
        roof.append(box((sx * (S + O) / 2, EAVE + (S + O) / 2 * 0.47 - 0.05, 0), (S + O + 0.1, 0.18, 2 * S + 1.2), 0.0, rot=rot_z(-sx * math.atan(0.47))))
    roof.append(box((0, EAVE + S * 0.47 + 0.12, 0), (0.35, 0.18, 2 * S + 1.25), 0.03))
    # trim: corner boards, window frames, doors, a sign board, the rope portal's frame on the platform gable
    for sx in (-1, 1):
        for sz in (-1, 1): trim.append(box((sx * (S - 0.05), (1.0 + EAVE) / 2, sz * (S - 0.05)), (0.22, EAVE - 1.0, 0.22)))
    def frame(axis, c, u0, u1, y0, y1, out):
        for (a, b, ya, yb) in ((u0 - 0.08, u0, y0, y1), (u1, u1 + 0.08, y0, y1), (u0 - 0.08, u1 + 0.08, y0 - 0.1, y0), (u0 - 0.08, u1 + 0.08, y1, y1 + 0.08)):
            cu, su = (a + b) / 2, b - a
            trim.append(box((cu, (ya + yb) / 2, c + out * 0.05) if axis == 'x' else (c + out * 0.05, (ya + yb) / 2, cu), (su, yb - ya, 0.1) if axis == 'x' else (0.1, yb - ya, su)))
        g0 = box(((u0 + u1) / 2, (y0 + y1) / 2, c) if axis == 'x' else (c, (y0 + y1) / 2, (u0 + u1) / 2), (u1 - u0, y1 - y0, 0.04) if axis == 'x' else (0.04, y1 - y0, u1 - u0))
        glass.append(g0)
    for sz in (-1, 1):
        for w in win: frame('x', sz * (S - T / 2), w[0], w[1], w[2], w[3], sz)
    for sx in (-1, 1):
        for w in ((-3.0, -1.2, 2.0, 3.4), (1.2, 3.0, 2.0, 3.4)): frame('z', sx * (S - T / 2), w[0], w[1], w[2], w[3], sx)
    for sz in (-1, 1):
        trim.append(box((0, 2.15, sz * (S - T / 2) + sz * 0.05), (1.9, 0.1, 0.1)))               # door heads
        trim.append(box((0, 3.95, sz * (S + 0.05)), (3.6, 0.55, 0.08)))                           # sign boards
    part('cable_station_base', *base); part('cable_station', *wall); part('cable_station_roof', *roof); part('cable_station_trim', *trim); part('cable_station_glass', *glass)
    AO['cable_station'] = (0.8, 0.4); AO['cable_station_base'] = (0.8, 0.4)

# ================================================================= PATROL BOAT (the archipelago)
def build_boat():
    """PB-8: an 8 m rigid-hulled patrol launch. One mesh per surface: hull (team paint: the deep-V hull from keel to
    the sheer), collar (the dark grey inflatable tube round the gunwale), deck (non-slip dark grey: the deck plate,
    the side benches aft, the bow step), console (team paint: the centre console and the gun pedestal's foot), glass
    (the console's windscreen), kit (steel: the T-top arch with its lamps and aerials, grab rails, the bow rail,
    cleats, the gun pedestal) and motor (one outboard, drawn twice, turned with the helm). The machine gun is the
    jeep's (jeep_mg) on the pedestal. Game coordinates: -Z forward, the waterline y = 0, keel at -0.45, deck at 0.45;
    bow tip z -4, transom z +3.8; the gun's pivot (0, 1.9, -2.95); the helm wheel (0, 1.32, -0.62), the motors' pivots
    (+-0.48, 0.55, 4.0); benches aft at x +-0.72, top 0.8."""
    H, CL, DK, CN, GL, K, MO = [], [], [], [], [], [], []
    # hull: stations (z, keel y, half beam, sheer y); a V that sharpens toward the bow, the sheer sweeping up to it
    ST = [(-4.0, 0.42, 0.04, 0.95), (-3.7, 0.12, 0.42, 0.88), (-3.2, -0.12, 0.78, 0.8), (-2.4, -0.32, 1.04, 0.72), (-1.4, -0.42, 1.16, 0.66),
          (0.0, -0.45, 1.2, 0.62), (2.0, -0.44, 1.2, 0.6), (3.8, -0.4, 1.16, 0.6)]
    def sec(k, hb, top):   # keel, chine, gunwale each side (the chine a deadrise of ~20 deg out from the keel)
        cx, cy = hb * 0.84, k + hb * 0.84 * 0.36
        return [(0.0, k), (cx, cy), (hb, cy + 0.06), (hb, top), (-hb, top), (-hb, cy + 0.06), (-cx, cy)]
    hull = poly_loft([(z, sec(k, hb, top)) for z, k, hb, top in ST], 30, 'hull')
    H.append(hull)
    for sx in (-1, 1):   # spray rails: two strakes along each side of the bottom
        for f in (0.38, 0.62):
            pts = [(sx * hb * 0.84 * f, k + hb * 0.84 * 0.36 * f - 0.015, z) for z, k, hb, top in ST[1:]]
            H.append(tube(pts, 0.025, N=4, flat=0.6))
    # transom: a flat stern plate with a splash well
    H.append(box((0, 0.1, 3.82), (2.3, 0.9, 0.06), 0.01))
    # the collar: a tube round the gunwale from the transom to the bow and back
    path = []
    for z, k, hb, top in ST[::-1]:
        path.append((hb + 0.13, top + 0.08, z + (0.25 if z > 3 else 0)))
    path = path[:-1] + [(0.12, 1.0, -3.95)]
    left = [(-x, y, z) for x, y, z in reversed(path)]
    collar = path + left[1:]
    radii = [0.27 if p[2] > -2.8 else 0.27 - (abs(p[2]) - 2.8) * 0.12 for p in collar]
    CL.append(tube(collar, radii, N=14, cap=True, sharp=60))
    for z in (-1.8, 0.2, 2.2):   # the collar's lifelines and rubbing strake
        for sx in (-1, 1):
            CL.append(box((sx * 1.36, 0.6, z), (0.03, 0.04, 1.5), 0.01))
    # deck: a plate at 0.45 inside the collar, the bow step, side benches aft with a backrest on the collar
    DK.append(poly_loft([(-3.3, [(-0.62, 0.42), (0.62, 0.42), (0.62, 0.47), (-0.62, 0.47)]), (-2.4, [(-0.95, 0.42), (0.95, 0.42), (0.95, 0.47), (-0.95, 0.47)]),
                         (3.7, [(-1.08, 0.42), (1.08, 0.42), (1.08, 0.47), (-1.08, 0.47)])], 30, 'deck'))
    DK.append(box((0, 0.62, -3.2), (1.0, 0.32, 0.9), 0.04))   # the bow step / locker the gunner stands behind
    for sx in (-1, 1):
        DK.append(box((sx * 0.75, 0.62, 1.7), (0.42, 0.3, 2.4), 0.04))
        DK.append(box((sx * 0.75, 0.79, 1.7), (0.46, 0.06, 2.45), 0.03))   # cushion top
    DK.append(box((0, 0.62, 3.35), (1.6, 0.3, 0.55), 0.04))                # the stern bench
    # console: tapered box with a sloped dash, the windscreen on top, a grab rail round it
    cons = poly_loft([(-1.1, [(-0.5, 0.45), (0.5, 0.45), (0.46, 1.08), (-0.46, 1.08)]), (-0.55, [(-0.52, 0.45), (0.52, 0.45), (0.5, 1.22), (-0.5, 1.22)])], 25, 'console')
    modifier(cons, 'BEVEL', width=0.02, segments=2, limit_method='ANGLE', angle_limit=math.radians(30)); apply(cons); smooth(cons, 30)
    CN.append(cons)
    CN.append(box((0, 1.24, -0.62), (0.98, 0.05, 0.22), 0.015))            # the dash top
    GL.append(box((0, 1.47, -0.86), (0.96, 0.46, 0.02), 0.01, rot=rot_x(-0.45)))   # windscreen
    K.append(box((0, 1.72, -0.97), (1.0, 0.03, 0.03), 0.008))              # its frame
    for sx in (-1, 1): K.append(cyl((sx * 0.49, 1.22, -0.72), (sx * 0.49, 1.72, -0.97), 0.015, None, 6))
    # (facing the helmsman, who stands aft (+z): the column rises up and aft out of the dash, the wheel square to it;
    # turned +1.1 it faced forward, away from him. The game's BOAT_WHEEL holds the same -1.1 for his hands)
    K.append(cyl((0, 1.17, -0.7), (0, 1.32, -0.62), 0.03, None, 8))         # the wheel's column
    K.append(at(torus((0, 0, 0), 0.17, 0.016, 20, 6), Matrix.Translation((0, 1.32, -0.62)) @ Matrix.Rotation(-1.1, 4, 'X')))   # the wheel
    K.append(box((0.25, 1.28, -0.66), (0.08, 0.1, 0.06), 0.01))            # throttle
    # T-top arch over the helm: four posts, a frame, a canvas-coloured top plate (in kit), lamps, aerials
    for sx in (-1, 1):
        for z in (-1.15, 0.65):
            K.append(cyl((sx * 0.62, 0.45, z), (sx * 0.62, 2.35, z), 0.028, None, 8))
    K.append(box((0, 2.38, -0.25), (1.4, 0.05, 2.0), 0.02))
    K.append(box((0, 2.44, -0.25), (1.2, 0.05, 1.8), 0.01))
    K.append(cyl((0, 2.42, 0.4), (0, 3.6, 0.4), 0.015, 0.008, 6))           # whip aerial
    K.append(box((0, 2.55, -0.9), (0.5, 0.1, 0.5), 0.03))                    # radar dome base
    K.append(cyl((0, 2.6, -0.9), (0, 2.75, -0.9), 0.28, 0.22, 16))           # radar dome
    K.append(cyl((0.45, 2.42, -1.2), (0.45, 2.55, -1.2), 0.06, None, 10))    # searchlight
    # bow rail and cleats
    for sx in (-1, 1):
        K.append(bent([(sx * 0.12, 1.0, -3.85), (sx * 0.7, 1.15, -3.0), (sx * 0.95, 1.2, -2.2)], 0.022, N=6, round_=0.4))
        K.append(cyl((sx * 0.95, 0.9, -2.2), (sx * 0.95, 1.2, -2.2), 0.02, None, 6))
        for z in (-3.3, 3.5):
            K.append(box((sx * 0.95, 0.9, z), (0.06, 0.05, 0.22), 0.01))
    # the gun pedestal on the bow
    K.append(cyl((0, 0.45, -2.95), (0, 1.72, -2.95), 0.07, 0.06, 10))
    K.append(cyl((0, 1.72, -2.95), (0, 1.82, -2.95), 0.12, None, 12))
    CN.append(cyl((0, 0.45, -2.95), (0, 0.6, -2.95), 0.24, 0.2, 14))        # its foot
    part('boat_hull', *H); part('boat_collar', *CL); part('boat_deck', *DK); part('boat_console', *CN); part('boat_glass', *GL); part('boat_kit', *K)
    AO['boat_hull'] = (0.6, 0.35); AO['boat_deck'] = (0.6, 0.45)
    # the outboard: cowl, leg, cavitation plate, skeg, prop; origin at its pivot on the transom (0, 0.55, 4.0)
    mo = [box((0, 0.42, 0.25), (0.42, 0.55, 0.6), 0.12)]                    # cowl
    mo.append(box((0, 0.1, 0.2), (0.34, 0.12, 0.45), 0.04))
    mo.append(box((0, -0.45, 0.18), (0.13, 1.0, 0.24), 0.03))               # leg
    mo.append(box((0, -0.62, 0.15), (0.4, 0.03, 0.42), 0.01))               # cavitation plate
    mo.append(box((0, -1.02, 0.22), (0.05, 0.16, 0.2), 0.01))               # skeg
    mo.append(cyl((0, -0.86, 0.3), (0, -0.86, 0.42), 0.06, None, 10, sharp=60, name='hub'))
    for k in range(3):
        a = math.tau * k / 3; mo.append(box((math.cos(a) * 0.1, -0.86 + math.sin(a) * 0.1, 0.4), (0.06, 0.12, 0.02), 0.01, rot=rot_z(a)))
    part('boat_motor', *mo)

# ---------------------------------------------------------------- the transport plane (the round start's pass)
PLANE_N = 40          # the fuselage's sides: the ramp and its door are cut along these
PLANE_ST = [          # (z, half-width, half-height, centre y, superellipse n): nose to tail, the belly sweeping up under the tail
    (-15.6, 0.16, 0.16, -0.25, 2.0), (-15.25, 0.95, 0.88, -0.25, 2.2), (-14.5, 1.58, 1.5, -0.1, 2.3), (-13.3, 1.98, 1.92, 0.02, 2.4),
    (-11.6, 2.16, 2.12, 0.08, 2.5), (-8.0, 2.2, 2.2, 0.1, 2.5), (4.2, 2.2, 2.2, 0.1, 2.5), (6.6, 2.08, 1.92, 0.38, 2.4),
    (9.2, 1.72, 1.46, 0.84, 2.3), (11.6, 1.2, 1.0, 1.36, 2.2), (13.6, 0.68, 0.58, 1.82, 2.1), (14.9, 0.26, 0.26, 2.1, 2.0)]
PLANE_RAMP = (4.8, 9.8, 13.0)    # the ramp from its hinge (z 4.8, on the floor) to 9.8; the door over it from there to its hinge at 13.0
PLANE_CUT = (25, 35)             # the ring indices the opening spans (angle i / PLANE_N of a turn from the right side, up over the top: 30 is straight down)
PLANE_OPEN = (0.36, 0.42)        # how far the ramp and door turn about their hinges (X) open: the ramp level, the door up into the tail (as PLANE in models.js)
PLANE_PROPS = [(-10.0, 1.32, -6.7), (-5.0, 1.32, -6.7), (5.0, 1.32, -6.7), (10.0, 1.32, -6.7)]
PLANE_WING = [(0.0, -3.7, 4.6, 1.7, 0.15), (2.4, -3.65, 4.5, 1.74, 0.15), (7.5, -3.3, 3.9, 1.88, 0.135), (13.0, -2.95, 3.2, 2.04, 0.125), (19.4, -2.6, 2.5, 2.22, 0.11), (20.2, -2.5, 2.25, 2.24, 0.06)]   # (x, leading edge z, chord, y, thickness)

def plane_pt(z, i, k=1.0):
    return heli_ring_pt(PLANE_ST, z, math.tau * i / PLANE_N, k)

def airfoil(chord, t, M=9):
    """a symmetric section (NACA 4-digit thickness, its trailing edge closed): (along the chord from the leading edge,
    half thickness) round from the leading edge over the top and back under"""
    def h(u): return 5 * t * chord * (0.2969 * math.sqrt(u) - 0.126 * u - 0.3516 * u * u + 0.2843 * u ** 3 - 0.1036 * u ** 4)
    us = [(1 - math.cos(math.pi * i / M)) / 2 for i in range(M + 1)]
    return [(u * chord, h(u)) for u in us] + [(u * chord, -h(u)) for u in reversed(us[1:-1])]

def build_plane():
    """TC-4: a four-turboprop, high-wing tactical transport (~31 m long, 40 m span) that flies the pass at a round's
    start (shared/flyover.js) - its side's soldiers jump from the ramp under its upswept tail. One mesh per surface:
    body (team paint: the fuselage with the ramp's opening cut, wings, nacelles, tail, gear sponsons), glass (the
    cockpit), gear (dark fittings: exhausts, de-icing leading edges, aerials, the tail's lamps), bay (the hold's dark
    lining and floor, seen through the open ramp), ramp and door (paint; each about its own hinge: the ramp's on the
    floor at (0, y, 4.8), lowered level for the drop; the door's at its aft end (0, y, 13.0), swung up into the tail),
    prop (one propeller and spinner about its hub, turning about Z; drawn at PLANE_PROPS). Game coordinates: -Z
    forward, the fuselage's axis at y ~0, its floor at -1.55; the wing's top ~2.3; the fin's tip y 9.3."""
    B, GL, G, BAY = [], [], [], []
    # the fuselage: rings on PLANE_ST's skin (heli_ring_pt), with stations added where the opening starts and ends
    zs = sorted({s[0] for s in PLANE_ST} | set(PLANE_RAMP) | {-14.9, -14.1, -13.7, 0.0, 2.2})
    rings = [[plane_pt(z, i) for i in range(PLANE_N)] for z in zs]
    fus = loft(rings, sharp=None, name='plane_fus')
    bm = bmesh.new(); bm.from_mesh(fus.data); bm.verts.index_update()
    a0, a1 = PLANE_CUT
    z0, z2 = PLANE_RAMP[0] - 1e-3, PLANE_RAMP[2] + 1e-3
    # (the loft's vertices are ring by ring, PLANE_N a ring: the opening is the quads between ring points a0 .. a1, from
    # the ramp's hinge to the door's)
    gone = [f for f in bm.faces if len(f.verts) == 4 and all(a0 <= v.index % PLANE_N <= a1 and z0 <= v.co.z <= z2 for v in f.verts)]
    bmesh.ops.delete(bm, geom=gone, context='FACES')
    bm.to_mesh(fus.data); bm.free()
    B.append(smooth(fus, 50))
    # the ramp and its door: the belly's skin between those rings, thickened inward, about their hinges
    def skin(z0, z1, n):
        rows = [[plane_pt(z0 + (z1 - z0) * j / n, i, 1.0) for i in range(a0, a1 + 1)] for j in range(n + 1)]
        # (the same edges as the fuselage's: the rings between stations are straight, so points between them lie on its faces)
        return solidify(loft(rows, cap0=False, cap1=False, closed=False, sharp=None), 0.07)
    hr, hd = plane_pt(PLANE_RAMP[0], 30), plane_pt(PLANE_RAMP[2], 30)   # (the bottom's middle at each hinge: ring index 30 of 40 is straight down)
    ramp = skin(PLANE_RAMP[0], PLANE_RAMP[1], 4); at(ramp, Matrix.Translation((0, -hr[1], -PLANE_RAMP[0])))
    door = skin(PLANE_RAMP[1], PLANE_RAMP[2], 3); at(door, Matrix.Translation((0, -hd[1], -PLANE_RAMP[2])))
    part('plane_ramp', ramp); part('plane_door', door)
    # the hold's lining (faces turned inward), its floor and a bulkhead at its front: dark, behind the opening
    # (open along the bottom where the ramp is: round from the opening's one edge over the top to its other)
    inner = loft([[plane_pt(z, i, 0.96) for i in range(a1, a0 + PLANE_N + 1)] for z in (0.0, 2.2, 4.2, 6.6, 9.2, 11.6, 13.2)], cap0=False, cap1=False, closed=False, sharp=None, name='bay')
    # (every face toward the inside: the cap aft, into the hold, the rest toward the axis - the loft's own normals settle
    # either way on a tube open at one end)
    bmi = bmesh.new(); bmi.from_mesh(inner.data); bmi.normal_update()
    def inward(f):
        c, n = f.calc_center_median(), f.normal
        if abs(n.z) > 0.9: return n.z > 0
        return n.x * -c.x + n.y * (0.5 - c.y) > 0
    flip = [f for f in bmi.faces if not inward(f)]
    if flip: bmesh.ops.reverse_faces(bmi, faces=flip)
    bmi.to_mesh(inner.data); bmi.free()
    BAY.append(smooth(inner, 60))
    BAY.append(plate([plane_pt(0.0, i, 0.96)[:2] for i in range(PLANE_N)], 'z', -0.02, 0.0))   # the hold's forward bulkhead
    BAY.append(box((0, -1.9, 2.4), (3.0, 0.08, 4.8), 0.0))   # the floor, up to the ramp's hinge
    for z in (2.0, 4.0, 6.0, 8.0):   # frames round the hold
        BAY.append(tube([plane_pt(z, i, 0.94) for i in range(36, 65)], 0.05, 4))   # (round the sides and top, clear of the opening)
    # the cockpit glazing: a band round the nose's top, its frames
    for (z0, z1, t0, t1) in ((-14.9, -14.1, 52, 128), (-14.1, -13.3, 28, 62), (-14.1, -13.3, 118, 152)):
        rows = [[heli_ring_pt(PLANE_ST, z, math.radians(t0 + (t1 - t0) * k / 8), 1.006) for k in range(9)] for z in (z0, (z0 + z1) / 2, z1)]
        GL.append(solidify(loft(rows, cap0=False, cap1=False, closed=False, sharp=None), 0.02))
    for t in (52, 76, 90, 104, 128):
        G.append(tube([heli_ring_pt(PLANE_ST, z, math.radians(t), 1.012) for z in (-14.95, -14.5, -14.05)], 0.03, 4))
    G.append(tube([heli_ring_pt(PLANE_ST, -14.1, math.radians(t), 1.012) for t in range(26, 155, 8)], 0.03, 4))
    # the wings: a section at each station, the outer ones with a little dihedral; nacelles under them
    for sx in (-1, 1):
        secs = []
        for x, zl, ch, y, t in PLANE_WING:
            secs.append([(sx * x, y + v, zl + u) for u, v in airfoil(ch, t)])
        if sx < 0: secs = [s[::-1] for s in secs]
        B.append(loft(secs, sharp=35, name='wing'))
        G.append(tube([(sx * x, y + 0.02, zl - 0.02) for x, zl, ch, y, t in PLANE_WING[1:-1]], 0.07, 6))   # the de-icing boot along the leading edge
        G.append(uvsphere((sx * 20.15, 2.24, -1.6), (0.09, 0.09, 0.09), 8, 5))   # the navigation lamp's housing
        for nx in (5.0, 10.0):
            x = sx * nx
            st = [(-6.55, 0.36, 0.36, 1.32, 2.0), (-6.3, 0.62, 0.66, 1.3, 2.3), (-5.2, 0.7, 0.82, 1.3, 2.6), (-2.0, 0.66, 0.84, 1.36, 2.6), (1.0, 0.5, 0.56, 1.6, 2.4), (2.6, 0.18, 0.2, 1.84, 2.0)]
            B.append(loft([ring((x, y, z), a, b, n, 16, 'z') for z, a, b, y, n in st], sharp=None, name='nacelle'))
            G.append(loft([ring((x, 0.72, z), 0.3, 0.16, 2.4, 10, 'z') for z in (-6.25, -5.6, -4.2)], sharp=None))   # the oil cooler's scoop under the spinner
            G.append(cyl((x + sx * 0.66, 1.15, -1.9), (x + sx * 0.75, 1.15, -0.4), 0.13, 0.15, 10))   # the exhaust
    # sponsons over the main gear, low on the fuselage's sides
    for sx in (-1, 1):
        st = [(-4.2, 0.2, 0.3), (-3.2, 0.52, 0.66), (2.4, 0.55, 0.7), (3.6, 0.3, 0.42), (4.4, 0.1, 0.16)]
        B.append(loft([ring((sx * 2.0, -1.45, z), a, b, 2.6, 14, 'z') for z, a, b in st], sharp=None, name='sponson'))
    # the fin and the tailplane: sections lofted up the fin and out along the tailplane
    fin = [(1.6, 7.9, 6.8, 0.13), (3.2, 9.4, 5.0, 0.13), (9.3, 11.7, 2.9, 0.12)]
    B.append(loft([[(v, y, zl + u) for u, v in airfoil(ch, t)] for y, zl, ch, t in fin], sharp=35, name='fin'))
    G.append(box((0, 9.45, 13.0), (0.12, 0.3, 2.4), 0.04))   # the fin's cap
    for sx in (-1, 1):
        tp = [(0.0, 10.0, 4.4, 0.12, 2.05), (8.2, 12.3, 2.0, 0.1, 2.2)]
        secs = [[(sx * x, y + v, zl + u) for u, v in airfoil(ch, t)] for x, zl, ch, t, y in tp]
        if sx < 0: secs = [s[::-1] for s in secs]
        B.append(loft(secs, sharp=35, name='tailplane'))
    # aerials, the pitot tubes, the tail's lamp and the top beacon's housing
    G.append(box((0, 2.4, -6.0), (0.06, 0.6, 0.5), 0.02, rot=rot_x(0.4)))
    G.append(box((0, -2.25, -2.0), (0.06, 0.45, 0.4), 0.02, rot=rot_x(-0.4)))
    for sx in (-1, 1): G.append(cyl((sx * 0.9, -0.6, -14.6), (sx * 0.95, -0.6, -15.4), 0.025, 0.02, 6))
    G.append(cyl((0, 2.2, 1.0), (0, 2.42, 1.0), 0.14, 0.12, 10))
    part('plane_body', *B); part('plane_glass', *GL); part('plane_gear', *G); part('plane_bay', *BAY)
    AO['plane_body'] = (2.0, 0.35)
    # the propeller: four blades round a spinner, in the XY plane about its hub; a little pitch on each blade
    P = []
    P.append(loft([ring((0, 0, z), r, r, 2.0, 14, 'z') for z, r in ((-0.85, 0.02), (-0.7, 0.2), (-0.4, 0.34), (0.0, 0.4), (0.15, 0.4))], sharp=None, name='spinner'))
    for k in range(4):
        rows = [ring((0, y, 0), a, b, 2.4, 10, 'y') for y, a, b in ((0.3, 0.13, 0.06), (0.9, 0.19, 0.045), (1.6, 0.16, 0.035), (2.02, 0.07, 0.02))]
        bl = loft(rows, sharp=None, name='blade')
        at(bl, Matrix.Rotation(math.tau * k / 4, 4, 'Z') @ Matrix.Rotation(0.45, 4, 'Y'))
        P.append(bl)
    part('plane_prop', *P)

# ---------------------------------------------------------------- the aircraft carrier (the archipelago's horizon)
CARRIER_DECK = 19.6   # the flight deck's top (shared/carrier.js CARRIER_CAT[1])

def build_carrier():
    """CV-9: a nuclear aircraft carrier (~310 m, flight deck ~78 m across) steaming past the archipelago out at sea
    (shared/carrier.js), never nearer than ~280 m to any camera, so detail goes into the silhouette: the hull's flare and
    bow, the angled deck's overhang, the island with its mast and radars, sponsons, elevators, deck markings. One mesh per
    surface: hull (haze grey paint), boot (the dark band at the waterline), deck (the flight deck's dark non-skid,
    elevators), marks (white lines), island (grey superstructure), gear (dark: hangar openings, catapult tracks, mast
    and radars, guns), glass (the bridge's windows). Game coordinates: -Z the bow, the waterline y 0 amidships, the
    flight deck's top at CARRIER_DECK. And the jet it launches (carrier_jet_*), its origin on its wheels' contact."""
    H, BT, DK, MK, IS, G, GL = [], [], [], [], [], [], []
    # the hull: sections (z, keel y, half-beam at the bilge, at the waterline, at the top 18 m up)
    ST = [(-151, -0.5, 0.2, 0.3, 7), (-146, -4, 1.5, 3, 11), (-138, -8, 4, 7, 15), (-125, -10.5, 8, 11.5, 19), (-105, -11, 12.5, 15.5, 22),
          (-75, -11, 17, 19, 24), (-40, -11, 18.8, 20, 24.5), (60, -11, 18.8, 20, 24.5), (100, -10.8, 17.5, 19.6, 24.3), (128, -9.5, 14.5, 18, 23.8), (146, -6, 10, 15.5, 23)]
    def sec(k, b, w, t):
        right = [(b * 0.55, k), (b, k + 2.6), (w, 0.0), (w + (t - w) * 0.45, 9.0), (t, 18.4)]
        return [(0.0, k)] + right + [(-x, y) for x, y in reversed(right)]
    # (stations eased in between the given ones, so the bow and stern curve rather than facet)
    fine = []
    for (z0, *p0), (z1, *p1) in zip(ST, ST[1:]):
        n = 1 if z1 - z0 > 30 else 3
        for j in range(n):
            f = j / n; e = f * f * (3 - 2 * f) if n > 1 else f
            fine.append((z0 + (z1 - z0) * f, *[a + (b_ - a) * e for a, b_ in zip(p0, p1)]))
    fine.append(ST[-1])
    H.append(poly_loft([(z, sec(k, b, w, t)) for z, k, b, w, t in fine], 50, 'hull'))
    # the boot topping: a dark band round the waterline, a hair proud of the hull
    def band(y0, y1):
        rows = []
        for z, k, b, w, t in ST[1:]:
            def hb(y):   # the hull's half-beam at y (between the bilge, the waterline and the 9 m point)
                if y <= 0: return b + (w - b) * (y - (k + 2.6)) / (-(k + 2.6))
                return w + ((w + (t - w) * 0.45) - w) * y / 9.0
            rows.append([(hb(y0) + 0.06, y0, z), (hb(y1) + 0.06, y1, z), (-hb(y1) - 0.06, y1, z), (-hb(y0) - 0.06, y0, z)])
        return loft(rows, cap0=False, cap1=False, closed=False, sharp=None)
    BT.append(band(-1.2, 1.4))
    # the flight deck: one slab in plan, the angled deck's overhang to port, the island's sponson to starboard
    plan = [(12, -159), (21, -146), (29, -122), (33, -92), (36, -60), (36, 72), (32, 96), (30, 150), (-24, 153), (-36, 128), (-41, 70), (-41, 18),
            (-37, -8), (-31, -48), (-26, -92), (-21, -128), (-15, -150), (-12, -159)]
    DK.append(plate([(x, z) for x, z in plan], 'y', 18.0, CARRIER_DECK, 0.0, 30))
    H.append(plate([(x * 1.004, z * 1.002) for x, z in plan], 'y', 17.2, 18.05, 0.0, 30))   # (the deck's grey edge under the dark top)
    # the deck-edge elevators: platforms out over the side, the hangar's openings behind them
    for (x0, x1, z0, z1) in ((36, 53, -50, -30), (34, 51, 104, 122), (-41, -58, 96, 114)):
        DK.append(box(((x0 + x1) / 2, CARRIER_DECK - 0.7, (z0 + z1) / 2), (abs(x1 - x0), 1.2, z1 - z0), 0.08))
        sx = 1 if x0 > 0 else -1
        G.append(box((sx * 24.2, 12.0, (z0 + z1) / 2), (0.5, 9.0, z1 - z0 - 2)))
    # sponsons under the deck's overhang: the wedges that carry it
    for (x, z0, z1) in ((-32, 20, 120), (31, -55, 70)):
        sx = 1 if x > 0 else -1
        H.append(poly_loft([(z, [(sx * 20.5, 9.0), (x, 17.3), (sx * 20.5, 17.3)]) for z in (z0, z0 + 10, z1 - 10, z1)], 30, 'sponson'))
    # the island: stacked blocks with a bridge band of windows, then the mast with its radars
    for (cx, cy, cz, sx_, sy, sz) in ((30.5, CARRIER_DECK + 5, 24, 9, 10, 36), (30.6, CARRIER_DECK + 13.5, 23, 8.4, 7, 31),
                                     (30.6, CARRIER_DECK + 18, 20, 8.8, 4, 23), (30.8, CARRIER_DECK + 22.5, 23, 7.2, 5, 17)):
        IS.append(box((cx, cy, cz), (sx_, sy, sz), 0.12))
    GL.append(box((30.6, CARRIER_DECK + 18.3, 20), (8.95, 1.6, 23.15), 0.04))           # the bridge's windows, all round
    GL.append(box((30.6, CARRIER_DECK + 14.2, 23), (8.55, 1.0, 31.15), 0.03))           # flight control's
    for z, h in ((17, 4.5), (28, 3.6)):                                                  # the flat radar faces on the island's corners
        for sx in (-1, 1):
            G.append(box((30.6 + sx * 4.25, CARRIER_DECK + 9, z), (0.3, h, 3.6), 0.05))
    G.append(cyl((31, CARRIER_DECK + 25, 22), (31, CARRIER_DECK + 40, 22), 1.0, 0.45, 8))  # the mast
    for y, w in ((32, 9), (37, 6)): G.append(box((31, CARRIER_DECK + y, 22), (0.35, 0.35, w), 0.0))   # its yards
    G.append(cyl((31, CARRIER_DECK + 40, 22), (31, CARRIER_DECK + 46, 22), 0.15, 0.05, 6))   # the whip on top
    G.append(at(box((0, 0, 0), (0.4, 2.2, 6.5), 0.1), Matrix.Translation((31, CARRIER_DECK + 29.5, 25)) @ Matrix.Rotation(0.25, 4, 'Z')))   # the turning search radar's array
    G.append(uvsphere((31, CARRIER_DECK + 34.5, 19.5), (1.3, 1.3, 1.3), 12, 7))          # a radome
    G.append(cyl((30.8, CARRIER_DECK + 25, 31), (30.8, CARRIER_DECK + 28, 31), 1.4, 1.2, 10))   # an aft lattice's base
    G.append(uvsphere((30.8, CARRIER_DECK + 28.6, 31), (1.0, 1.0, 1.0), 10, 6))
    # close-in guns and missile launchers on sponsons round the deck's edge
    for x, z, y in ((31, -100, 16.5), (-25, -112, 16.5), (24, 146, 16.5), (-31, 139, 16.5)):
        sx = 1 if x > 0 else -1
        H.append(box((x + sx * 1.5, y - 0.6, z), (6, 1.2, 6), 0.1))
        G.append(cyl((x + sx * 1.5, y, z), (x + sx * 1.5, y + 1.6, z), 1.2, 1.1, 10))
        G.append(uvsphere((x + sx * 1.5, y + 2.6, z), (1.0, 1.5, 1.0), 10, 6))
        G.append(cyl((x + sx * 1.5, y + 2.0, z - 0.4), (x + sx * 1.5, y + 2.0, z - 2.8), 0.12, 0.1, 6))
    # catapult tracks: two on the bow, two in the angled deck's waist (dark slots)
    for x0, z0, x1, z1 in ((7, -52, 7, -150), (-7, -50, -7, -148), (-18, 20, -30, -60), (-26, 40, -37, -20)):
        G.append(box(((x0 + x1) / 2, CARRIER_DECK + 0.02, (z0 + z1) / 2), (0.7, 0.06, math.hypot(x1 - x0, z1 - z0)), 0.0, rot=rot_y(math.atan2(x1 - x0, z1 - z0))))
    # the deck's white lines: the angled deck's edges and its dashed centreline, the bow's centreline, the deck's edge
    def line(x0, z0, x1, z1, w=0.5, dash=0):
        L = math.hypot(x1 - x0, z1 - z0); a = math.atan2(x1 - x0, z1 - z0)
        n = max(1, int(L / dash)) if dash else 1
        for k in range(n):
            if dash and k % 2: continue
            f0, f1 = k / n, (k + 1) / n
            MK.append(box((x0 + (x1 - x0) * (f0 + f1) / 2, CARRIER_DECK + 0.03, z0 + (z1 - z0) * (f0 + f1) / 2), (w, 0.06, L * (f1 - f0)), 0.0, rot=rot_y(a)))
    ang = math.radians(9)
    for off in (-12, 12):   # the landing area's edges, 9 degrees off the ship's axis
        x0, z0 = -6 + off * math.cos(ang), 145 + off * math.sin(ang)
        line(x0, z0, x0 - math.sin(ang) * 170, z0 - math.cos(ang) * 170, 0.6)
    line(-6, 145, -6 - math.sin(ang) * 175, 145 - math.cos(ang) * 175, 0.9, 6)   # its dashed centreline
    line(0, -150, 0, -60, 0.5, 5)
    line(-10, 150, 28, 150, 0.8)
    for x, z in ((33.5, -58), (33.5, 70)): line(x, z, x, z - 120 if z > 0 else z - 60, 0.4)
    part('carrier_hull', *H); part('carrier_boot', *BT); part('carrier_deck', *DK); part('carrier_marks', *MK)
    part('carrier_island', *IS); part('carrier_gear', *G); part('carrier_glass', *GL)
    AO['carrier_hull'] = (8.0, 0.3); AO['carrier_island'] = (4.0, 0.35)

    # the jet: a twin-finned naval fighter, ~17 m long, 12 m span; origin under it on the deck, nose -z
    JB, JG, JD = [], [], []
    st = [(-8.6, 0.05, 0.05, 1.85, 2.0), (-7.8, 0.38, 0.38, 1.85, 2.0), (-6.2, 0.62, 0.68, 1.95, 2.2), (-4.6, 0.75, 0.8, 2.0, 2.3),
          (-3.0, 1.35, 0.82, 1.95, 2.6), (0.0, 1.45, 0.8, 1.95, 2.8), (4.5, 1.3, 0.72, 2.0, 2.6), (7.6, 1.1, 0.55, 2.0, 2.4)]
    JB.append(loft([ring((0, y, z), a, b, n, 16, 'z') for z, a, b, y, n in st], sharp=None, name='jet'))
    for sx in (-1, 1):
        secs = [[(sx * x, y + v, zl + u) for u, v in airfoil(ch, t, 6)] for x, zl, ch, t, y in ((1.2, -3.2, 7.0, 0.05, 1.95), (6.0, 1.4, 2.4, 0.04, 2.05))]
        if sx < 0: secs = [s[::-1] for s in secs]
        JB.append(loft(secs, sharp=35))
        secs = [[(sx * x, y + v, zl + u) for u, v in airfoil(ch, t, 5)] for x, zl, ch, t, y in ((1.0, 4.6, 3.4, 0.05, 1.85), (3.8, 6.6, 1.4, 0.04, 1.85))]
        if sx < 0: secs = [s[::-1] for s in secs]
        JB.append(loft(secs, sharp=35))
        fin = [[(sx * 1.0 + v + sx * 0.0, y, zl + u) for u, v in airfoil(ch, t, 5)] for y, zl, ch, t in ((2.6, 3.2, 3.6, 0.06), (4.9, 5.8, 1.6, 0.05))]
        fn = loft(fin, sharp=35); at(fn, Matrix.Translation((sx * 1.0, 2.6, 0)) @ Matrix.Rotation(-sx * 0.35, 4, 'Z') @ Matrix.Translation((-sx * 1.0, -2.6, 0)))
        JB.append(fn)
        JD.append(cyl((sx * 0.55, 1.95, 7.4), (sx * 0.55, 1.95, 8.3), 0.5, 0.48, 12))          # the nozzles
        JD.append(box((sx * 1.05, 1.75, -3.0), (0.6, 0.75, 0.15), 0.02))                         # the intakes' mouths
        JD.append(box((sx * 1.5, 0.75, 0.6), (0.12, 1.4, 0.12), 0.0)); JD.append(cyl((sx * 1.5, 0.35, 0.3), (sx * 1.5, 0.35, 0.9), 0.35, None, 10))   # main gear
    JD.append(box((0, 0.8, -5.8), (0.12, 1.4, 0.12), 0.0)); JD.append(cyl((-0.15, 0.3, -5.8), (0.15, 0.3, -5.8), 0.28, None, 10))
    JG.append(uvsphere((0, 2.65, -4.9), (0.55, 0.45, 1.6), 14, 8))                               # the canopy
    part('carrier_jet', *JB); part('carrier_jet_dark', *JD); part('carrier_jet_glass', *JG)

# ---------------------------------------------------------------- the hydro dam (the alpine maps' showpiece)
DAM_DEEP = 130   # how far down a wall section reaches below its crest: the valley's floor and slopes hide the rest

def build_dam():
    """A concrete gravity dam closing an alpine valley past the combat area (shared/dam.js), drawn as sections laid
    along its crest so it fits any valley. Section space: the crest's top at y 0, its upstream face at z 0, downstream
    toward +z (the map), x across the section (-10 .. 10). dam_block: a 20 m section of wall - a 9 m crest, 6 m
    straight down, then the downstream face at 0.75 : 1 with a lift line every 15 m - reaching DAM_DEEP m down (it
    goes into the ground); dam_crest: its parapets and lamp post; dam_road: the crest's asphalt; dam_spill: a spillway
    section (piers, the crest lowered 5 m into a chute, the road over it on a deck, hoist houses); dam_gate: its radial
    gate, part open; dam_flow: the sheet of water down its chute; dam_house: the powerhouse at the foot (origin on the
    ground at its middle, facing +z: downstream), dam_house_dark its windows, tailrace arches and transformers."""
    S, a = 0.75, 6.0   # the downstream face's slope, and how far the crest's face drops straight first
    def face_z(y): return 9.0 + S * max(0.0, -a - y)   # the downstream face at depth -y
    # the wall: a profile in (z, y), extruded across the section; lift lines as 0.2 m steps in the face
    prof = [(0.0, 0.0), (9.0, 0.0), (9.0, -a)]
    y = -a
    while y - 15 > -DAM_DEEP:
        y -= 15; z = face_z(y); prof += [(z, y), (z + 0.2, y)]
    prof += [(face_z(-DAM_DEEP), -DAM_DEEP), (0.0, -DAM_DEEP)]
    # (shift every step's lower point out so the face below continues from it)
    B = [plate([(z, y) for z, y in prof], 'x', -9.95, 9.95, 0.12, 30)]
    part('dam_block', *B); AO['dam_block'] = (6.0, 0.3)
    C = []
    for z0, z1 in ((0.15, 0.6), (8.4, 8.85)): C.append(box((0, 0.6, (z0 + z1) / 2), (20.0, 1.2, z1 - z0), 0.05))   # parapets
    C.append(cyl((0, 1.2, 8.6), (0, 7.5, 8.6), 0.12, 0.09, 8))                                                  # lamp post
    C.append(box((0, 7.45, 7.9), (0.15, 0.12, 1.5), 0.02))                                                      # its arm
    for x in (-9.95, 9.95): C.append(box((x, 0.65, 4.5), (0.12, 0.03, 8.0), 0.0))                              # the joint's cover strip
    part('dam_crest', *C)
    part('dam_road', box((0, 0.02, 4.5), (20.0, 0.05, 7.6), 0.0))
    # the spillway section: two piers, the chute between them 5 m down, a deck over it carrying the road, hoist houses
    P, G, F = [], [], []
    sp = 5.0
    def chute_z(y): return 3.0 + S * max(0.0, -sp - 1.5 - y)   # its floor: a rounded crest, then the face's slope, set back
    ch = [(0.0, -sp - 1.0), (1.0, -sp), (3.0, -sp - 0.6), (3.2, -sp - 1.5)]
    y = -sp - 1.5
    while y - 10 > -DAM_DEEP: y -= 10; ch.append((chute_z(y), y))
    ch += [(chute_z(-DAM_DEEP), -DAM_DEEP), (0.0, -DAM_DEEP)]
    P.append(plate([(z, y) for z, y in ch], 'x', -8.0, 8.0, 0.1, 30))
    for sx in (-1, 1):   # piers: a rounded nose upstream, the wall's profile downstream, standing 4 m over the crest
        pier = [(-2.5, 4.0), (9.0, 4.0), (9.0, -a)]
        y = -a
        while y - 15 > -DAM_DEEP: y -= 15; pier.append((face_z(y), y))
        pier += [(face_z(-DAM_DEEP), -DAM_DEEP), (-2.5, -DAM_DEEP)]
        P.append(plate([(z, y) for z, y in pier], 'x', sx * 8.0, sx * 9.95, 0.15, 30))
        P.append(cyl((sx * 9.0, -DAM_DEEP, -2.5), (sx * 9.0, 4.0, -2.5), 0.98, None, 12))              # the nose
        P.append(box((sx * 9.0, 6.0, 1.5), (2.4, 4.0, 5.0), 0.08))                                      # hoist house
        G.append(box((sx * 9.0, 8.15, 1.5), (2.8, 0.3, 5.4), 0.03))                                     # its roof
    P.append(box((0, -0.4, 4.5), (16.0, 0.8, 7.6), 0.05))                                               # the deck
    for z0, z1 in ((0.15, 0.6), (8.4, 8.85)): P.append(box((0, 0.6, (z0 + z1) / 2), (20.0, 1.2, z1 - z0), 0.05))
    # the radial gate: a curved skin on arms pivoting downstream, raised 1.5 m off the crest
    rows = []
    for t in range(9):
        ang = math.radians(-40 + t * 7.0)
        rows.append([(x, -sp - 1.0 + 1.5 + 6.5 * (math.sin(ang) + math.sin(math.radians(40))), 2.6 - 6.5 * (1 - math.cos(ang)) + 0.6) for x in (-7.8, 7.8)])
    G.append(solidify(loft([[(x, y_, z_) for x, y_, z_ in r] for r in rows], cap0=False, cap1=False, closed=False, sharp=None), 0.12))
    for sx in (-1, 1): G.append(cyl((sx * 7.5, -sp + 2.0, 7.0), (sx * 7.5, -sp + 0.5, 2.6), 0.18, None, 6))   # its arms
    # the water: a sheet from under the gate over the crest and down the chute, a hand's breadth off it
    flow = []
    for z, y in ch[1:-2]: flow.append([(x, y + 0.35, z + 0.15) for x in (-7.8, 7.8)])
    F.append(solidify(loft(flow, cap0=False, cap1=False, closed=False, sharp=None), 0.25))
    part('dam_spill', *P); part('dam_gate', *G); part('dam_flow', *F)
    AO['dam_spill'] = (6.0, 0.3)
    # the powerhouse: a long hall with a band of tall windows, a flat roof with a gantry crane, transformers beside it,
    # the tailrace's arches along its foot (downstream, +z)
    Hh, Hd = [], []
    Hh.append(box((0, 10.0, 0), (46.0, 20.0, 22.0), 0.15))
    Hh.append(box((0, 20.4, 0), (47.0, 0.8, 23.0), 0.1))
    for x in (-15, 0, 15): Hd.append(box((x, 12.5, 11.05), (10.0, 9.0, 0.2), 0.02))                       # windows (glazing bars in dark)
    for x in range(-20, 21, 5): Hh.append(box((x, 12.5, 11.1), (0.5, 9.4, 0.3), 0.0))                     # mullions
    for x in (-15, 0, 15): Hd.append(box((x, 2.5, 11.05), (8.0, 5.0, 0.3), 0.0))                           # tailrace arches
    for sx in (-1, 1): Hh.append(box((sx * 18.0, 22.8, 0), (1.0, 4.0, 23.0), 0.05))                        # the crane's legs
    Hh.append(box((0, 25.2, 0), (37.0, 1.0, 1.6), 0.05))                                                   # its girder
    for x in (-14, -7):   # transformers on the yard to one side
        Hd.append(box((x - 30, 2.2, 4), (4.0, 4.4, 3.0), 0.05))
        for k in (-1, 0, 1): Hd.append(cyl((x - 30 + k * 1.2, 4.4, 4), (x - 30 + k * 1.2, 6.0, 4), 0.18, 0.12, 6))
    Hh.append(box((-40.5, 0.15, 4), (20.0, 0.3, 14.0), 0.0))                                               # the yard's slab
    part('dam_house', *Hh); part('dam_house_dark', *Hd)
    AO['dam_house'] = (4.0, 0.35)

# ---------------------------------------------------------------- the power station (the countryside maps' showpiece)
PLANT_FOOT = 3.0   # each part's origin is its foundation's foot, this far under the lowest ground beneath it (shared/plant.js)

def build_plant():
    """A coal power station out past the combat area on the countryside maps (shared/plant.js PLANT). Each part's
    origin is its foundation's foot (y 0, PLANT_FOOT under the ground's lowest point beneath it), its front (+z) toward
    the map. plant_tower: a hyperbolic cooling tower, 38 m across at its foot, its throat 24 m at 78% of its 110 m, 27 m
    at the rim - the shell (concrete, thickened, its inside seen over the rim) on a ring of raking column pairs over
    the air inlet; plant_tower_dark: the inlet's shadowed water basin and the inside's foot. plant_hall: the turbine hall
    (64 x 30 m, 34 m to the roof) and the boiler house behind it, ribbed walls; plant_hall_dark: its windows and doors.
    plant_chimney: a 150 m chimney (6 m at its foot, 3.6 m at the top), white; plant_bands: its red bands;
    plant_chimney_gear its gallery rings and ladder; plant_hall_gear: the hall's roof vents and the coal conveyor."""
    F = PLANT_FOOT
    T, TD = [], []
    r0, r1, r2, H, tt = 38.0, 24.0, 27.0, 110.0, 0.78
    y0 = F + 9.0                                         # the shell starts over the inlet
    c = (tt * H) / math.sqrt((r0 / r1) ** 2 - 1)         # the hyperbola through the foot and the throat
    def r(y):
        u = y - y0 - tt * (H - 9.0)
        return r1 * math.sqrt(1 + (u / c) ** 2)
    ys = [y0 + (F + H - y0) * k / 16 for k in range(17)]
    shell = loft([ring((0, y, 0), r(y), r(y), 2.0, 40, 'y') for y in ys], cap0=False, cap1=False, sharp=None, name='tower')
    T.append(solidify(shell, 0.45))
    T.append(tube([(math.cos(a / 40 * math.tau) * r(F + H) * 1.01, F + H - 0.2, math.sin(a / 40 * math.tau) * r(F + H) * 1.01) for a in range(41)], 0.35, 6))   # the rim
    for k in range(20):   # raking column pairs round the inlet, from the basin's edge up to the shell's foot
        a0 = k / 20 * math.tau
        for da in (-0.07, 0.07):
            p0 = (math.cos(a0) * r(y0) * 1.0, F, math.sin(a0) * r(y0) * 1.0)
            p1 = (math.cos(a0 + da * 2) * r(y0), y0 + 0.3, math.sin(a0 + da * 2) * r(y0))
            T.append(cyl(p0, p1, 0.45, None, 6))
    T.append(cyl((0, 0, 0), (0, F + 1.2, 0), r(y0) + 2.5, None, 40))   # the basin's wall and foundation
    TD.append(cyl((0, F + 1.0, 0), (0, F + 1.25, 0), r(y0) - 0.3, None, 40))   # its water, in the dark
    TD.append(solidify(loft([ring((0, y, 0), r(y) * 0.985, r(y) * 0.985, 2.0, 40, 'y') for y in (y0 - 0.5, y0 + 6)], cap0=False, cap1=False, sharp=None), 0.1))   # the inside's shadowed foot
    part('plant_tower', *T); part('plant_tower_dark', *TD)
    AO['plant_tower'] = (12.0, 0.3)
    # the turbine hall: 64 x 30, 34 m, a shallow roof; the boiler house behind (-z), taller
    Hl, Hd, G = [], [], []
    Hl.append(box((0, (F + 34) / 2, 0), (64, F + 34, 30), 0.2))
    Hl.append(box((0, F + 34.6, 0), (64.6, 1.2, 30.6), 0.1))
    Hl.append(box((6, (F + 48) / 2, -30), (44, F + 48, 30), 0.2))           # the boiler house
    Hl.append(box((6, F + 48.6, -30), (44.6, 1.2, 30.6), 0.1))
    for x in range(-30, 31, 6): Hl.append(box((x, (F + 34) / 2, 15.25), (0.9, F + 34, 0.7), 0.05))   # pilasters on the front
    for x in (-27, -9, 9, 27): Hd.append(box((x, F + 22, 15.1), (14, 14, 0.3), 0.0))           # window bands
    Hd.append(box((-20, F + 5, 15.1), (8, 10, 0.3), 0.0))                                       # the door for the cranes' loads
    for x in range(-24, 25, 12): G.append(box((x, F + 35.8, 0), (3.0, 1.6, 3.0), 0.05))       # roof vents
    # the coal conveyor: out of the boiler house's back (-z, away from the map and the towers) down to a bunker on the
    # ground beside the coal heap - its gallery on trestles, the bunker's foundation reaching down under it
    c0, c1 = Vector((6, F + 40, -45)), Vector((6, F + 15, -71))
    mid, L = (c0 + c1) / 2, (c1 - c0).length
    G.append(at(box((0, 0, 0), (3.2, 2.6, L), 0.05), Matrix.Translation(mid) @ Matrix.Rotation(math.atan2(c0.y - c1.y, c0.z - c1.z) * -1 + 0.0, 4, 'X')))
    for f in (0.33, 0.66): p = c0.lerp(c1, f); G.append(box((6, p.y / 2, p.z), (2.4, p.y, 1.0), 0.0))   # trestles
    Hl.append(box((6, (F + 17 - 6) / 2, -78), (12, F + 17 + 6, 12), 0.1))     # the bunker, standing 6 m into the ground
    Hd.append(lathe([(0, 0), (16, 0), (5, 7), (0, 8)], 20, name='coal'))        # the coal heap
    at(Hd[-1], Matrix.Translation((32, -0.5, -80)))
    part('plant_hall', *Hl); part('plant_hall_dark', *Hd)
    AO['plant_hall'] = (8.0, 0.3)
    part('plant_hall_gear', *G)
    # the chimney: tapered, its top bands red, galleries and a ladder
    C, Bd, G = [], [], []
    Hc = 150.0
    def rc(y): return 6.0 + (3.6 - 6.0) * min(1.0, y / (F + Hc))
    C.append(cyl((0, 0, 0), (0, F + Hc - 24, 0), rc(0), rc(F + Hc - 24), 24))
    for k in range(3):   # red, white, red, white, red at the top
        ya, yb = F + Hc - 24 + k * 8, F + Hc - 16 + k * 8
        (Bd if k % 2 == 0 else C).append(cyl((0, ya, 0), (0, yb, 0), rc(ya), rc(yb), 24))
    Bd.append(cyl((0, F + Hc - 0.01, 0), (0, F + Hc + 1.2, 0), 3.8, 3.7, 24))
    for y in (F + 60, F + Hc - 26, F + Hc - 2):   # gallery rings
        G.append(cyl((0, y - 0.25, 0), (0, y, 0), rc(y) + 1.4, None, 24))
        G.append(tube([(math.cos(a / 24 * math.tau) * (rc(y) + 1.35), y + 1.1, math.sin(a / 24 * math.tau) * (rc(y) + 1.35)) for a in range(25)], 0.05, 4))
    G.append(box((0, (F + Hc) / 2, rc(F + Hc / 2) + 0.4), (0.7, F + Hc, 0.15), 0.0))   # the ladder's rails, as one strip
    part('plant_chimney', *C); part('plant_bands', *Bd); part('plant_chimney_gear', *G)

# ---------------------------------------------------------------- the oil refinery (the desert maps' showpiece)
REF_FOOT = 2.0   # each part's origin is its foundation's foot, this far under the lowest ground beneath it (shared/refinery.js)

def build_refinery():
    """An oil refinery out past the combat area on the desert maps (shared/refinery.js REFINERY): each part one model,
    its origin its foundation's foot (y 0, REF_FOOT under the ground), drawn at the layout's scale. ref_column: a
    distillation column, 3.5 m by 58 m, on a plinth, its top domed; ref_column_gear: its platforms every 8 m with their
    rails, its ladder and the vapour line down its side. ref_sphere: a gas sphere (8.5 m, its middle 14.5 m up);
    ref_sphere_legs: its eight legs, their bracing and the stair. ref_tank: a storage tank, 16 m by 15 m, its roof
    coned; ref_tank_gear: the stair round it and the wind girder. ref_rack: a 20 m section of pipe rack (two tiers on
    H frames, x along it); ref_pipes: its pipes. ref_heater: the process heater (28 x 12 x 14 m) and its two 34 m
    stacks. ref_flare: the flare stack, 75 m, its tip open; ref_flare_bands: the red bands near its top."""
    F = REF_FOOT
    # the column
    C, CG = [], []
    C.append(cyl((0, 0, 0), (0, F + 1.5, 0), 5.0, None, 16))                     # plinth
    C.append(cyl((0, F + 1.5, 0), (0, F + 4.0, 0), 4.0, 3.5, 20))                # the skirt
    C.append(cyl((0, F + 4.0, 0), (0, F + 56.0, 0), 3.5, None, 20))
    C.append(uvsphere((0, F + 56.0, 0), (3.5, 2.0, 3.5), 20, 6))                 # the domed head
    for y in range(int(F + 10), int(F + 56), 8):
        CG.append(cyl((0, y - 0.15, 0), (0, y, 0), 4.6, None, 20))               # a platform ring
        CG.append(tube([(math.cos(a / 20 * math.tau) * 4.55, y + 1.05, math.sin(a / 20 * math.tau) * 4.55) for a in range(21)], 0.04, 4))   # its rail
    CG.append(box((0, F + 30, 4.0), (0.6, 54, 0.12), 0.0))                       # the ladder, as a strip
    CG.append(tube([(2.6, F + 57.5, 2.6), (4.2, F + 55, 4.2), (4.2, F + 6, 4.2), (4.2, F + 3, 7.5)], 0.45, 8))   # the vapour line down its side
    part('ref_column', *C); part('ref_column_gear', *CG)
    AO['ref_column'] = (3.0, 0.3)
    # the gas sphere on its legs
    Sp, SL = [], []
    Sp.append(uvsphere((0, F + 12.5, 0), (8.5, 8.5, 8.5), 28, 16))
    for k in range(8):
        a = k / 8 * math.tau; x, z = math.cos(a) * 8.0, math.sin(a) * 8.0
        SL.append(cyl((x, 0, z), (x, F + 12.5, z), 0.45, None, 8))
        SL.append(cyl((x, 0, z), (x, F + 1.0, z), 0.9, None, 8))                 # its footing
        b = (k + 1) / 8 * math.tau; x2, z2 = math.cos(b) * 8.0, math.sin(b) * 8.0
        SL.append(cyl((x, F + 1.5, z), (x2, F + 8.5, z2), 0.08, None, 4)); SL.append(cyl((x2, F + 1.5, z2), (x, F + 8.5, z), 0.08, None, 4))   # X bracing
    SL.append(at(box((0, 0, 0), (1.2, 0.1, 26.0), 0.0), Matrix.Translation((9.2, F + 10.5, 0)) @ Matrix.Rotation(0.75, 4, 'X')))   # the stair up to the top
    SL.append(cyl((0, F + 20.8, 0), (0, F + 21.2, 0), 2.6, None, 14))            # the top platform
    part('ref_sphere', *Sp); part('ref_sphere_legs', *SL)
    AO['ref_sphere'] = (4.0, 0.25)
    # the storage tank
    T, TG = [], []
    T.append(cyl((0, 0, 0), (0, F + 0.6, 0), 16.6, None, 32))                    # the ring wall it stands on
    T.append(cyl((0, F + 0.6, 0), (0, F + 15.0, 0), 16.0, None, 32))
    T.append(cyl((0, F + 15.0, 0), (0, F + 17.0, 0), 16.0, 1.0, 32))            # the coned roof
    for k in range(5):                                                           # shell courses (a lip each)
        y = F + 3.0 + k * 2.8; TG.append(cyl((0, y, 0), (0, y + 0.12, 0), 16.12, None, 32))
    TG.append(cyl((0, F + 13.0, 0), (0, F + 13.25, 0), 17.0, None, 32))          # the wind girder
    TG.append(tube([(math.cos(a) * 16.6, F + 0.8 + (a / 1.9) * 14.2, math.sin(a) * 16.6) for a in [k * 0.19 for k in range(11)]], 0.5, 4, flat=0.15))   # the stair winding up
    part('ref_tank', *T); part('ref_tank_gear', *TG)
    AO['ref_tank'] = (4.0, 0.25)
    # a pipe rack section: H frames at either end (x -5, 5), two tiers, pipes along it
    R, Pp = [], []
    for x in (-5.0, 5.0):
        for z in (-3.0, 3.0): R.append(box((x, (F + 9.5) / 2, z), (0.4, F + 9.5, 0.4), 0.0))
        for y in (F + 6.0, F + 9.2): R.append(box((x, y, 0), (0.35, 0.4, 6.8), 0.0))
        R.append(box((x, 0.5, 0), (1.2, 1.0, 7.4), 0.0))                         # footing
    for y in (F + 6.0, F + 9.2): 
        for z in (-3.0, 3.0): R.append(box((0, y - 0.25, z), (20.0, 0.25, 0.25), 0.0))   # stringers along the rack
    for k, (z, r) in enumerate([(-2.4, 0.35), (-1.5, 0.5), (-0.4, 0.3), (0.6, 0.6), (1.9, 0.4), (2.6, 0.25)]):
        y = F + 6.0 + 0.2 + r
        Pp.append(cyl((-10.0, y, z), (10.0, y, z), r, None, 8))
    for k, (z, r) in enumerate([(-2.0, 0.45), (0.0, 0.3), (1.6, 0.55)]):
        y = F + 9.2 + 0.2 + r
        Pp.append(cyl((-10.0, y, z), (10.0, y, z), r, None, 8))
    part('ref_rack', *R); part('ref_pipes', *Pp)
    # the process heater: a tall box on a slab, its two stacks, burner fronts along its foot
    Hh = [box((0, 0.5, 0), (32.0, 1.0, 16.0), 0.0), box((0, F + 7.0, 0), (28.0, 14.0, 12.0), 0.15)]
    for x in (-7.0, 7.0): Hh.append(cyl((x, F + 14.0, 0), (x, F + 34.0, 0), 1.7, 1.4, 14))
    for x in range(-12, 13, 4): Hh.append(box((x, F + 1.2, 6.2), (2.0, 1.4, 0.5), 0.03))
    part('ref_heater', *Hh)
    AO['ref_heater'] = (3.0, 0.3)
    # the flare stack: tapered, platforms, its tip a little wider and open; red bands near the top
    Fl, FB = [], []
    Fl.append(cyl((0, 0, 0), (0, F + 1.0, 0), 2.6, None, 12))
    Fl.append(cyl((0, F + 1.0, 0), (0, F + 62.0, 0), 1.3, 0.95, 14))
    for y in (F + 30, F + 50): Fl.append(cyl((0, y - 0.15, 0), (0, y, 0), 2.2, None, 14))
    FB.append(cyl((0, F + 62.0, 0), (0, F + 66.0, 0), 0.95, 0.92, 14))
    Fl.append(cyl((0, F + 66.0, 0), (0, F + 70.0, 0), 0.92, 0.9, 14))
    FB.append(cyl((0, F + 70.0, 0), (0, F + 73.5, 0), 0.9, 1.25, 14))
    Fl.append(cyl((0, F + 73.5, 0), (0, F + 75.0, 0), 1.25, 1.35, 14))         # the tip
    part('ref_flare', *Fl); part('ref_flare_bands', *FB)

def build_airliner():
    """A crashed airliner inside the combat area (shared/wreck.js WRECK): each piece's origin on the ground at its end
    toward the tail (u 0 = x 0), its length along +X, the fuselage's axis R - sink (1.4 m) up, sunk into its furrow.
    aw_aft: the open aft section (14 m), both ends torn; aw_fwd: the forward section (19 m) torn at its back, its nose
    closed (to 23.5 m); aw_tail: the tail cone (10 m, torn at +X) with its fin and tailplanes; their _dark: the window
    rows, the cockpit's glazing, and the cabin floors; aw_paint: the livery's stripe and the fin.
    aw_wing: a wing torn off at its root (+V toward its root: the origin at its trailing edge's root corner, the span to
    -Z), lying flat; aw_engine: an engine thrown clear (4 m along X, its middle at the origin), aw_engine_dark: its fan."""
    R, AX = 2.0, 1.4                                                               # the fuselage's radius and axis height
    rnd = random.Random(1904)
    def shell(x0, x1, torn0, torn1, n=40, rings=8, r0=R, r1=R, ax1=AX):
        # an open tube along X, its ends torn (jagged), walled 0.14 m (solidify) so its inside shows
        rs = []
        for k in range(rings + 1):
            f = k / rings; x = x0 + (x1 - x0) * f; r = r0 + (r1 - r0) * f; ay = AX + (ax1 - AX) * f
            pts = ring((x, ay, 0), r, r, 2.0, n, 'x')
            if (k == 0 and torn0) or (k == rings and torn1):
                sgn = 1 if k == 0 else -1
                pts = [(px + sgn * rnd.uniform(0.0, 1.3), ay + (py - ay) * rnd.uniform(0.9, 1.0), pz * rnd.uniform(0.9, 1.0)) for px, py, pz in pts]
            rs.append(pts)
        ob = loft(rs, False, False, sharp=None, name='shell')
        me = ob.data
        for poly in me.polygons:                                                   # facing out (an open loft can settle either way)
            c = poly.center; radial = Vector((0, c.y - AX, c.z))
            if poly.normal.dot(radial) < 0: poly.flip()
        me.update()
        return solidify(ob, 0.14)
    def windows(x0, x1, dark, y=AX + 0.45):
        for x in [x0 + 0.9 + 0.55 * k for k in range(int((x1 - x0 - 1.8) / 0.55))]:
            if rnd.random() < 0.12: continue                                        # (a few gone dark with the rest: shutters down)
            for z in (-1, 1): dark.append(box((x, y, z * (R - 0.02)), (0.24, 0.36, 0.06), 0.0))
    def floor(x0, x1, dark): dark.append(box(((x0 + x1) / 2, 0.25, 0), (x1 - x0 - 0.6, 0.2, 2 * R - 0.9), 0.0))
    def stripe(x0, x1, paint, r=R):
        for z in (-1, 1): paint.append(box(((x0 + x1) / 2, AX - 0.35, z * (r + 0.005)), (x1 - x0 - 1.0, 0.32, 0.04), 0.0))
    # the aft section: torn both ends
    A, AD, AP = [shell(0.0, 14.0, True, True)], [], []
    windows(0.0, 14.0, AD); floor(0.0, 14.0, AD); stripe(0.0, 14.0, AP)
    part('aw_aft', *A); part('aw_aft_dark', *AD)
    # the forward section: torn at its back, the nose closed, the cockpit's glazing
    F_, FD, FP = [shell(0.0, 19.0, True, False)], [], []
    F_.append(at(lathe([(R, 0.0), (R * 0.97, 1.6), (R * 0.85, 3.0), (R * 0.55, 4.0), (R * 0.15, 4.45), (0.0, 4.5)], 40, name='nose'), Matrix.Translation((19.0, AX, 0)) @ Matrix.Rotation(-math.pi / 2, 4, 'Z')))   # (the lathe's Y onto +X)
    windows(0.0, 18.0, FD); floor(0.0, 19.0, FD); stripe(0.0, 19.0, FP)
    for z in (-1, 1): FD.append(box((20.6, AX + 0.75, z * 0.8), (1.2, 0.45, 0.9), 0.0, rot=rot_y(z * 0.35)))   # the cockpit's glazing
    part('aw_fwd', *F_); part('aw_fwd_dark', *FD)
    # the tail: the cone narrowing to its tip at x 0, torn at +X; the fin and tailplanes
    T, TD, TP = [shell(10.0, 0.0, True, False, 36, 8, R, 0.55, AX + 0.8)], [], []
    T.append(cyl((0.0, AX + 0.8, 0), (-0.9, AX + 0.9, 0), 0.55, 0.12, 16))                      # its tip
    TP.append(at(box((0, 0, 0), (4.2, 6.8, 0.3), 0.0, fn=lambda x, y, z: (x * (1 - (y + 0.5) * 0.45) + (y + 0.5) * 0.5, y, z)), Matrix.Translation((2.2, AX + 1.2 + 3.4, 0))))   # the fin, swept, in the livery
    for z in (-1, 1): T.append(at(box((0, 0, 0), (2.6, 0.22, 4.2), 0.0, fn=lambda x, y, z_: (x * (1 - abs(z_ * 2 - z) * 0.0) , y, z_)), Matrix.Translation((1.6, AX + 0.9, z * 2.6))))   # the tailplanes
    floor(4.0, 10.0, TD)
    part('aw_tail', *T)
    part('aw_aft_paint', *AP); part('aw_fwd_paint', *FP)
    part('aw_tail_paint', *TP); part('aw_tail_dark', *TD)
    # the wing: tapered from a 7 m root chord to a 2.6 m tip over 14 m of span, its root torn; flaps hanging
    Wg = [at(box((0, 0, 0), (7.0, 0.6, 14.0), 0.0, fn=lambda x, y, z: (x * (1 - (0.5 - z) * 0.63) - (0.5 - z) * 0.3, y * (1 - (0.5 - z) * 0.5), z)), Matrix.Translation((3.5, 0.35, -7.0)))]
    Wg.append(at(box((0, 0, 0), (1.2, 0.12, 5.0), 0.0), Matrix.Translation((-0.4, 0.2, -4.0)) @ Matrix.Rotation(0.4, 4, 'Z')))   # a flap hanging off
    part('aw_wing', *Wg)
    # the engine: its nacelle, the fan behind the intake
    E, ED = [cyl((-2.0, 1.25, 0), (2.0, 1.25, 0), 1.25, 1.0, 28)], []
    E.append(cyl((-2.0, 1.25, 0), (-1.6, 1.25, 0), 1.32, 1.25, 28))
    ED.append(cyl((-1.75, 1.25, 0), (-1.7, 1.25, 0), 1.12, None, 28)); ED.append(cyl((2.0, 1.25, 0), (2.4, 1.25, 0), 0.6, 0.3, 16))
    part('aw_engine', *E); part('aw_engine_dark', *ED)
    for n in ('aw_aft', 'aw_fwd', 'aw_tail'): AO[n] = (2.0, 0.3)

def build_turbines():
    """A wind turbine (shared/turbines.js TURBINES): wt_tower: its tower, 80 m, tapered, from its foot; wt_nacelle: the
    nacelle, its origin the yaw bearing on the tower's top, its front (the hub) toward -Z; wt_hub: the spinner, its
    origin the rotor's centre (1.9 m over the bearing, 4.2 m ahead of it), its nose toward -Z; wt_blade: one blade (36 m
    from the rotor's centre, along +Y; the rotor turns about Z); wt_base: an offshore monopile (its origin the waterline,
    reaching 22 m down) and wt_base_yellow: its transition piece and platform up to the tower's foot, 14 m up."""
    T = [cyl((0, -0.5, 0), (0, 0.6, 0), 3.2, None, 24), cyl((0, 0.6, 0), (0, 80.0, 0), 2.1, 1.3, 24)]
    T.append(box((0, 1.6, -2.05), (1.0, 2.2, 0.12), 0.0))                         # its door
    part('wt_tower', *T)
    N = [box((0, 2.0, 2.2), (3.0, 3.2, 9.0), 0.5), cyl((0, 0, 0), (0, 0.5, 0), 1.4, None, 16)]
    N.append(box((0, 3.75, 4.5), (1.2, 0.3, 2.0), 0.05))                          # the cooler on top
    part('wt_nacelle', *N)
    part('wt_hub', at(lathe([(1.35, 0.0), (1.4, 1.2), (1.2, 2.4), (0.7, 3.2), (0.0, 3.6)], 20, name='spinner'), Matrix.Rotation(-math.pi / 2, 4, 'X') @ Matrix.Translation((0, -0.8, 0))))
    # the blade: chord and thickness along its span, a little twist toward the tip
    rings = []
    for k in range(13):
        f = k / 12; y = 1.0 + f * 35.0
        chord = 0.9 + 2.4 * math.sin(min(1, f / 0.18) * math.pi / 2) * (1 - f * 0.78) if f < 1 else 0.5
        th = max(0.08, (0.9 if f < 0.05 else 0.45 * (1 - f) + 0.08))
        tw = 0.25 * (1 - f)
        pts = []
        for j in range(12):
            a = j / 12 * math.tau
            u, w = math.cos(a) * chord / 2, math.sin(a) * th / 2 * (1.2 if math.cos(a) > 0 else 0.8)
            pts.append((u * math.cos(tw) - w * math.sin(tw), y, u * math.sin(tw) + w * math.cos(tw)))
        rings.append(pts)
    part('wt_blade', loft(rings, True, True, name='blade'))
    part('wt_base', cyl((0, -22.0, 0), (0, 6.0, 0), 2.6, None, 20))
    part('wt_base_yellow', cyl((0, 6.0, 0), (0, 13.6, 0), 2.8, None, 20), cyl((0, 13.6, 0), (0, 14.0, 0), 4.6, None, 20),
         box((3.0, 9.0, 0), (0.4, 9.0, 0.4), 0.0))                                 # (the boat landing's ladder)

def build_telescope():
    """A radio telescope (shared/telescope.js TELESCOPE). rt_base: the pedestal on its pad (origin the pad's top), a
    concrete drum 12 m tall with its rail ring, and the control building beside it; rt_mount: the alidade turning on the
    rail (origin on the azimuth axis at the drum's top), its yoke arms up to the elevation axis 22 m over it, the
    counterweight and the cabin; rt_dish: the 40 m dish (origin on the elevation axis, its bowl ahead of it facing -Z), its back
    truss, the four feed legs and the subreflector at the focus; rt_dark: the drum's door and windows, the cabin's."""
    B, DK = [cyl((0, 0, 0), (0, 12.0, 0), 7.0, 6.4, 32), cyl((0, 11.6, 0), (0, 12.0, 0), 8.2, None, 40)], []
    B.append(box((17.0, 3.0, 4.0), (12.0, 6.0, 8.0), 0.2)); B.append(box((17.0, 6.2, 4.0), (12.6, 0.4, 8.6), 0.0))
    DK.append(box((0, 1.4, -6.75), (1.6, 2.8, 0.2), 0.0, rot=None))
    for x in (13.0, 16.0, 19.0, 22.0): DK.append(box((x, 4.0, -0.02), (1.6, 1.2, 0.1), 0.0))
    part('rt_base', *B)
    M = [box((0, 0.8, 0), (16.0, 1.6, 12.0), 0.1)]
    for x in (-9.0, 9.0):                                                          # the yoke arms: an A of two legs each side
        for z in (-4.5, 4.5): M.append(cyl((x, 1.6, z), (x, 22.0, 0), 0.7, 0.5, 10))
        M.append(box((x, 22.0, 0), (1.8, 2.4, 2.4), 0.1))                         # the bearing
    M.append(box((0, 4.0, 5.2), (6.0, 5.0, 3.0), 0.15))                            # the cabin
    DK.append(box((0, 4.6, 6.75), (4.0, 1.2, 0.1), 0.0))
    part('rt_mount', *M)
    # the dish: a paraboloid (f 16 m) out to 20 m, its vertex 6 m ahead of the axis (clear of the yoke), walled 0.3 m
    f, V = 16.0, -6.0
    prof = [(r, V - r * r / (4 * f)) for r in [0.01, 3, 6, 9, 12, 15, 18, 20]]
    bowl = loft([ring((0, 0, z), r, r, 2.0, 40, 'z') for r, z in prof], False, False, name='bowl')
    bowl = solidify(bowl, 0.3)
    Dd = [bowl, cyl((0, 0, V), (0, 0, V + 4.0), 3.5, 2.0, 16)]                     # the back hub, back to the axis
    for k in range(8):                                                             # the back truss: ribs from the hub to the rim's back
        a = k / 8 * math.tau; c, sn = math.cos(a), math.sin(a)
        Dd.append(cyl((c * 3.0, sn * 3.0, V + 3.0), (c * 19.5, sn * 19.5, V - 20 * 20 / (4 * f) + 0.4), 0.25, None, 6))
    Dd.append(cyl((-8.6, 0, 0), (8.6, 0, 0), 0.6, None, 10))                       # the elevation axle
    for x in (-8.0, 8.0): Dd.append(cyl((x, 0, 0), (x * 0.25, 0, V + 3.0), 0.5, None, 8))   # its arms to the hub
    for k in range(4):                                                             # the feed legs to the focus, the subreflector
        a = k / 4 * math.tau + 0.785; Dd.append(cyl((math.cos(a) * 17.0, math.sin(a) * 17.0, V - 17 * 17 / (4 * f) - 0.2), (0, 0, V - f + 0.6), 0.22, None, 6))
    Dd.append(cyl((0, 0, V - f + 0.8), (0, 0, V - f - 0.6), 1.8, 0.6, 16))
    part('rt_dish', *Dd)
    part('rt_dark', *DK)
    AO['rt_base'] = (2.0, 0.3)

def build_freighter():
    """A freighter run aground (shared/freighter.js FREIGHTER): 130 m long, 20 m in the beam, its origin on its
    waterline amidships, its bow toward -Z. fw_hull: the hull and its deck (keel 8 m under the waterline, the deck 6 m
    over it, the sheer rising to the bow); fw_boot: the antifouling below the waterline; fw_house: the accommodation
    block aft, the bridge and its wings, the funnel; fw_dark: its windows; fw_deck: the hatch covers, three deck cranes
    and the foremast."""
    def hull_rings(grow=0.0, y0=-8.0, y1=6.0):
        rs = []
        for z, a, keel, sheer in [(-69, 0.3, 1.5, 9.4), (-66, 2.0, -2.5, 9.0), (-62, 5.5, -6.0, 8.3), (-58, 8.4, -7.4, 7.6), (-50, 9.8, -8.0, 7.0), (-30, 10.0, -8.0, 6.3),
                                  (0, 10.0, -8.0, 6.0), (30, 10.0, -8.0, 6.1), (50, 9.9, -7.8, 6.4), (60, 9.4, -6.0, 6.8), (65, 8.8, -3.0, 7.0)]:
            lo, hi = max(keel, y0), min(sheer, y1)
            rs.append(ring((0, (lo + hi) / 2, z), a + grow, (hi - lo) / 2 + grow, 5.0, 28, 'z'))
        return rs
    part('fw_hull', loft(hull_rings(), True, True, name='hull'))
    part('fw_boot', loft(hull_rings(0.04, -8.04, -0.6), True, True, name='boot'))
    H, D = [box((0, 12.5, 53.0), (18.0, 13.0, 12.0), 0.15), box((0, 20.0, 49.5), (26.0, 2.6, 5.0), 0.1)], []   # the block, the bridge across it with its wings
    H.append(box((0, 25.0, 59.0), (5.0, 9.0, 5.5), 0.3))                                                  # the funnel
    for y in (8.8, 11.6, 14.4, 17.2):
        for x in range(-7, 8, 2): D.append(box((x, y, 46.95), (1.1, 0.9, 0.1), 0.0))
    D.append(box((0, 20.3, 46.95), (24.0, 1.2, 0.1), 0.0))                                                # the bridge's windows
    D.append(box((0, 28.6, 59.0), (5.1, 1.4, 5.6), 0.0))                                                   # the funnel's black top
    part('fw_house', *H); part('fw_dark', *D)
    K = []
    for z in (-44.0, -26.0, -2.0, 20.0): K.append(box((0, 7.2, z), (14.0, 1.4, 15.0), 0.1))                # the hatch covers
    for z in (-35.0, -14.0, 9.0):                                                                          # the cranes: post, house, jib
        K.append(cyl((0, 6.0, z), (0, 16.0, z), 0.9, 0.8, 12)); K.append(box((0, 17.0, z), (3.0, 2.2, 3.0), 0.1))
        K.append(cyl((1.0, 17.5, z), (9.0, 27.0, z + 10.0), 0.35, 0.2, 8))
    K.append(cyl((0, 8.5, -58.0), (0, 22.0, -58.0), 0.3, 0.2, 8))                                         # the foremast
    part('fw_deck', *K)
    AO['fw_hull'] = (4.0, 0.25)

def build_airship():
    """The airship (shared/airship.js AIRSHIP): 110 m, its origin in the middle of its hull, its nose toward -Z.
    as_envelope: the hull; as_fins: its four tail fins in a cross; as_band: two dark bands round it; as_gondola: the
    control car under its fore part, as_dark: its windows; as_pods: the two engine pods on their outriggers, their
    propellers' hubs at (+-7.5, -10.2, 1.6); as_prop: a propeller (two blades, its hub at the origin, turned about Z)."""
    prof = [(0.4, 0.0), (3.0, 4.0), (6.2, 12.0), (9.2, 25.0), (11.2, 40.0), (12.0, 55.0), (11.8, 70.0), (10.6, 85.0), (8.2, 96.0), (5.0, 104.0), (2.0, 108.6), (0.0, 110.0)]
    rot = Matrix.Rotation(-math.pi / 2, 4, 'X') @ Matrix.Translation((0, -55.0, 0))   # (the lathe's +Y, nose, onto -Z)
    part('as_envelope', at(lathe(prof, 36, name='hull'), rot))
    part('as_band', *[at(lathe([(r0 + 0.05, y0), (r1 + 0.05, y1)], 36, name='band'), rot) for r0, y0, r1, y1 in ((11.84, 68.0, 11.62, 72.0), (6.6, 13.5, 7.4, 16.0))])
    F = []
    for a in range(4):                                                             # fins: top, right, bottom, left
        ang = a * math.pi / 2
        fin = box((0, 0, 0), (0.5, 14.0, 20.0), 0.05, fn=lambda x, y, z: (x, y, z + (y + 0.5) * 0.3))
        F.append(at(fin, Matrix.Rotation(ang, 4, 'Z') @ Matrix.Translation((0, 10.5, 40.0))))
    part('as_fins', *F)
    G, Dk = [box((0, -13.6, -16.0), (4.2, 3.2, 18.0), 0.8), box((0, -12.2, -16.0), (2.6, 1.2, 20.0), 0.3)], []
    for z in range(-23, -8, 2):
        for x in (-1, 1): Dk.append(box((x * 2.11, -13.2, z), (0.06, 0.9, 1.3), 0.0))
    Dk.append(box((0, -13.2, -25.02), (2.8, 1.0, 0.06), 0.0))
    part('as_gondola', *G); part('as_dark', *Dk)
    Pd = []
    for x in (-1, 1):
        Pd.append(cyl((x * 7.5, -10.2, -3.0), (x * 7.5, -10.2, 1.4), 1.1, 0.7, 14))
        Pd.append(cyl((x * 2.0, -11.0, -1.0), (x * 6.8, -10.2, -1.0), 0.25, None, 6))   # its outrigger
        Pd.append(cyl((x * 7.5, -10.2, -3.0), (x * 7.5, -10.2, -3.8), 0.7, 0.2, 10))
    part('as_pods', *Pd)
    part('as_prop', box((0, 1.6, 0), (0.25, 3.2, 0.1), 0.0), box((0, -1.6, 0), (0.25, 3.2, 0.1), 0.0), cyl((0, 0, -0.2), (0, 0, 0.3), 0.3, None, 8))
    AO['as_envelope'] = (4.0, 0.2)

def build_railway():
    """The railway viaduct and its freight train (shared/railway.js RAILWAY). vd_span: one 25 m arch of the viaduct, its
    origin on the rails' top in the middle of the span, along Z: the deck and parapets, the spandrel walls over a
    semicircular arch springing 12 m down from the pier heads at its ends (the piers below them are drawn as boxes down
    to the ground); vd_rail: its two rails and sleepers. The train runs along Z, its origin on the rails' top: tr_loco a
    21 m diesel locomotive (its front toward -Z), tr_loco_dark its bogies, windows and grilles; tr_wagon a 15.5 m box
    wagon, tr_tanker a tank wagon, tr_under a wagon's frame and two bogies."""
    W = 5.6
    def extrude(outline, x0, x1, name):
        bm = bmesh.new()
        a = [bm.verts.new((x0, y, z)) for z, y in outline]; b = [bm.verts.new((x1, y, z)) for z, y in outline]
        n = len(outline)
        for i in range(n):
            j = (i + 1) % n
            bm.faces.new((a[i], a[j], b[j], b[i]))
        bm.faces.new(list(reversed(a))); bm.faces.new(b)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        if bm.calc_volume(signed=True) < 0: bmesh.ops.reverse_faces(bm, faces=bm.faces)
        return smooth(obj_from_bm(bm, name), 30)
    arch = [(10.6 * math.cos(math.pi * k / 16), -12.0 + 9.4 * math.sin(math.pi * k / 16)) for k in range(17)]   # (z, y) from +z round to -z
    out = [(12.5, -0.9), (12.5, -12.0)] + arch + [(-12.5, -12.0), (-12.5, -0.9)]
    S = [extrude(out, -W / 2, W / 2, 'spandrel')]
    S.append(box((0, -0.45, 0), (W + 0.6, 0.9, 25.0), 0.0))                                 # the deck's cornice
    for x in (-1, 1): S.append(box((x * (W / 2 + 0.05), 0.55, 0), (0.5, 1.1, 25.0), 0.0))   # the parapets
    for z in (-12.5, 12.5):                                                                # the pier heads' cutwaters
        for x in (-1, 1): S.append(box((x * (W / 2 + 0.3), -7.0, z), (0.6, 10.0, 3.0), 0.0))
    part('vd_span', *S)
    Rl = []
    for x in (-0.72, 0.72): Rl.append(box((x, 0.08, 0), (0.08, 0.16, 25.0), 0.0))
    for z in range(-12, 13, 1): Rl.append(box((0, -0.06, z + 0.0), (2.4, 0.12, 0.25), 0.0))
    part('vd_rail', *Rl)
    # the locomotive: frame, long hood, cab at the front, bogies
    L, LD = [box((0, 1.5, 0), (3.0, 0.5, 21.0), 0.05)], []
    L.append(box((0, 3.3, 1.6), (2.4, 3.2, 16.0), 0.15))                                   # the hood
    L.append(box((0, 3.4, -7.2), (3.0, 3.6, 4.4), 0.12))                                   # the cab
    L.append(box((0, 5.3, -7.2), (3.1, 0.3, 4.6), 0.05))
    LD.append(box((0, 3.9, -9.42), (2.4, 1.0, 0.06), 0.0))                                  # its windscreen
    for x in (-1, 1): LD.append(box((x * 1.52, 3.9, -7.0), (0.06, 1.0, 2.4), 0.0))
    for z in (-6.0, 6.0):
        LD.append(box((0, 0.65, z), (2.6, 0.7, 4.0), 0.05))                                # a bogie
        for dz in (-1.3, 0, 1.3):
            for x in (-0.72, 0.72): LD.append(cyl((x - 0.05 * (1 if x > 0 else -1), 0.5, z + dz), (x + 0.05 * (1 if x > 0 else -1), 0.5, z + dz), 0.5, None, 12))
    for z in range(-4, 9, 2): LD.append(box((0, 4.95, z), (1.6, 0.1, 1.2), 0.0))            # the radiator grilles on top
    part('tr_loco', *L); part('tr_loco_dark', *LD)
    # the wagons: a box wagon, a tank wagon, and the frame and bogies under either
    part('tr_wagon', box((0, 3.0, 0), (2.9, 3.6, 15.0), 0.08), box((0, 4.85, 0), (2.7, 0.2, 14.8), 0.05))
    part('tr_tanker', cyl((0, 2.9, -6.6), (0, 2.9, 6.6), 1.45, None, 20), cyl((0, 2.9, -6.6), (0, 2.9, -7.2), 1.45, 1.0, 20), cyl((0, 2.9, 6.6), (0, 2.9, 7.2), 1.45, 1.0, 20),
         cyl((0, 4.3, 0), (0, 4.8, 0), 0.5, None, 12))
    U = [box((0, 1.3, 0), (2.6, 0.35, 15.2), 0.03)]
    for z in (-5.2, 5.2):
        U.append(box((0, 0.6, z), (2.4, 0.5, 2.8), 0.03))
        for dz in (-0.9, 0.9):
            for x in (-0.72, 0.72): U.append(cyl((x - 0.04 * (1 if x > 0 else -1), 0.45, z + dz), (x + 0.04 * (1 if x > 0 else -1), 0.45, z + dz), 0.45, None, 10))
    part('tr_under', *U)

def build_armoured_train():
    """The armoured train on the battlefield's railway (shared/train.js; drawn by drawTrainCar in main.js). Each car's
    origin is on the rails under its middle, its front toward -Z, 12 m long and 3 m wide. at_loco: the locomotive's
    armour - a casemate over the engine sloping in to its roof, a taller armoured cab at the back with vision slits, skirts
    over the bogies; at_loco_dark its frame, bogies and wheels, louvres, slits, exhaust, buffers and lamps. at_wagon: an
    armoured wagon's walls round its open deck (inside 1.15 m up to their tops at 2.0, 0.25 thick: trainSolid's), the
    gun's raised ring at z -3.2, skirts; at_wagon_dark its frame, bogies, wheels, buffers, firing slits and the machine
    gun's ring mount (0.6 m round its gunner at z +4.6, WAGON_MG); at_wagon_deck its planking. at_gun / at_gun_dark: the 30 mm in its shield, origin on its
    pivot (2.75 m up over z -3.2), the barrel along -Z; at_mg / at_mg_shield: the machine gun, origin on its pivot (its
    pintle on the ring)."""
    def taper(k):   # the top of a box drawn in: armour sloping inward
        return lambda x, y, z: (x * (1 - k * (y + 0.5)), y, z)
    def bogies(D, z0=4.2):
        for bz in (-z0, z0):
            D.append(box((0, 0.55, bz), (2.2, 0.42, 2.8), 0.04))                                   # the bogie frame
            for x in (-1.12, 1.12): D.append(box((x, 0.5, bz), (0.1, 0.55, 2.4), 0.02))             # its side frames
            for dz in (-0.85, 0.85):
                for x in (-0.75, 0.75): D.append(cyl((x - 0.07 * (1 if x > 0 else -1), 0.42, bz + dz), (x + 0.07 * (1 if x > 0 else -1), 0.42, bz + dz), 0.42, None, 14))
            D.append(cyl((-0.82, 0.42, bz), (0.82, 0.42, bz), 0.09, None, 8))                       # (an axle box beam)
        for z in (-6.05, 6.05):                                                                    # buffers and the coupling
            for x in (-0.85, 0.85): D.append(cyl((x, 1.0, z), (x, 1.0, z + (0.35 if z > 0 else -0.35)), 0.17, None, 10))
            D.append(box((0, 0.95, z + (0.2 if z > 0 else -0.2)), (0.25, 0.2, 0.4), 0.0))
    # the locomotive
    L = [box((0, 1.0, 0), (2.9, 0.28, 12.0), 0.03)]
    L.append(box((0, 2.05, -1.4), (2.6, 1.9, 8.4), 0.05, fn=taper(0.22)))                           # the engine's casemate
    L.append(box((0, 1.65, -5.85), (2.6, 1.1, 0.5), 0.04, rot=Matrix.Rotation(-0.5, 3, 'X')))       # its sloped nose plate
    L.append(box((0, 2.35, 4.1), (3.0, 2.5, 3.4), 0.05, fn=taper(0.12)))                            # the cab
    L.append(box((0, 3.68, 4.1), (2.7, 0.16, 3.2), 0.03))                                           # (its roof)
    L.append(box((0, 4.0, 4.6), (0.9, 0.5, 0.9), 0.04, fn=taper(0.3)))                              # (its cupola)
    for x in (-1, 1): L.append(box((x * 1.46, 0.75, 0), (0.08, 0.6, 11.0), 0.0))                    # the skirts over the wheels
    LD = [box((0, 0.78, 0), (2.2, 0.2, 11.6), 0.0)]
    bogies(LD)
    for z in range(-5, 3): LD.append(box((0, 3.02, z + 0.1), (1.7, 0.06, 0.5), 0.0))                # the louvres on top
    for x in (-1, 1):
        for z in (-4.0, -1.2, 1.6): LD.append(box((x * 1.16, 2.0, z), (0.06, 0.6, 1.6), 0.0))        # side grilles
        LD.append(box((x * 1.45, 2.95, 4.1), (0.06, 0.14, 1.4), 0.0))                               # cab slits
    LD.append(box((0, 2.98, 2.38), (2.2, 0.16, 0.06), 0.0))                                         # its front slit
    LD.append(cyl((0.6, 2.9, -4.6), (0.6, 3.75, -4.6), 0.18, 0.2, 10))                              # the exhaust stack
    for z in (-5.9, 5.9):
        for x in (-0.9, 0.9): LD.append(cyl((x, 1.55, z), (x, 1.55, z + (0.1 if z > 0 else -0.1)), 0.15, None, 10))   # lamp housings
    part('at_loco', *L); part('at_loco_dark', *LD)
    # an armoured wagon
    W = [box((0, 1.0, 0), (2.9, 0.28, 12.0), 0.03)]
    for x in (-1, 1): W.append(box((x * 1.375, 1.575, 0), (0.25, 0.85, 12.0), 0.03))                # the side walls
    for z in (-1, 1): W.append(box((0, 1.575, z * 5.875), (2.5, 0.85, 0.25), 0.03))                 # the end walls
    for x in (-1, 1): W.append(box((x * 1.375, 2.02, 0), (0.33, 0.06, 12.04), 0.02))                # (the walls' capping)
    W.append(cyl((0, 1.15, -3.2), (0, 2.35, -3.2), 1.0, 0.92, 8, sharp=30))                         # the gun's raised ring
    W.append(cyl((0, 2.35, -3.2), (0, 2.45, -3.2), 0.92, 0.85, 8, sharp=30))
    for x in (-1, 1): W.append(box((x * 1.46, 0.75, 0), (0.08, 0.6, 11.0), 0.0))
    WD = [box((0, 0.78, 0), (2.2, 0.2, 11.6), 0.0)]
    bogies(WD)
    for x in (-1, 1):
        for z in (-1.5, 1.0, 3.5): WD.append(box((x * 1.505, 1.8, z), (0.02, 0.12, 0.6), 0.0))      # firing slits
        for z in range(-5, 6, 2): WD.append(box((x * 1.505, 1.3, z), (0.02, 0.05, 0.05), 0.0))     # (rivet heads)
    for k in range(14):                                                                             # the machine gun's ring mount round its gunner
        a0, a1 = 2 * math.pi * k / 14, 2 * math.pi * (k + 1) / 14
        WD.append(cyl((0.6 * math.sin(a0), 2.12, 4.6 + 0.6 * math.cos(a0)), (0.6 * math.sin(a1), 2.12, 4.6 + 0.6 * math.cos(a1)), 0.035, None, 6))
    for a in (0.5, 0.5 + 2 * math.pi / 3, 0.5 + 4 * math.pi / 3):                                   # (its three struts down to the deck)
        WD.append(cyl((0.6 * math.sin(a), 2.12, 4.6 + 0.6 * math.cos(a)), (0.75 * math.sin(a), 1.15, 4.6 + 0.75 * math.cos(a)), 0.03, None, 6))
    # (its planking's top at 1.155, 15 mm over the frame's top at 1.14: level with it, the frame's paint fought the planks)
    WK = [box((0, 1.095, 0), (2.5, 0.12, 11.5), 0.0)]
    for z in range(-11, 12): WK.append(box((0, 1.16, z * 0.5), (2.48, 0.012, 0.02), 0.0))            # (the planks' seams)
    part('at_wagon', *W); part('at_wagon_dark', *WD); part('at_wagon_deck', *WK)
    # the 30 mm in its shield, about its pivot
    G = [cyl((0, -0.38, 0), (0, -0.12, 0), 0.68, 0.62, 12)]                                         # the mount
    G.append(box((0, 0.2, -0.55), (1.5, 1.0, 0.12), 0.02, fn=lambda x, y, z: (x * (1 - 0.15 * (y + 0.5)), y, z + 0.6 * (y + 0.5) * 0.12)))   # the shield
    for x in (-1, 1): G.append(box((x * 0.7, 0.2, -0.1), (0.1, 0.9, 1.0), 0.02, fn=taper(0.0)))     # its cheeks
    G.append(box((0, 0.72, -0.25), (1.3, 0.08, 0.7), 0.02))                                         # (its top)
    GD = [cyl((0, 0.05, -0.3), (0, 0.05, -3.0), 0.065, None, 10)]                                   # the barrel
    GD.append(cyl((0, 0.05, -2.75), (0, 0.05, -3.05), 0.1, 0.09, 10))                                # its muzzle brake
    GD.append(box((0, 0.05, 0.2), (0.32, 0.34, 0.9), 0.03))                                         # the breech and cradle
    GD.append(box((0.24, -0.08, 0.35), (0.22, 0.3, 0.4), 0.02))                                     # (the feed box)
    GD.append(box((0, 0.13, -0.62), (0.18, 0.18, 0.02), 0.0))                                       # (the sight slot)
    part('at_gun', *G); part('at_gun_dark', *GD)
    # the machine gun on its pintle, about its pivot
    M = [box((0, 0, -0.1), (0.12, 0.16, 0.7), 0.01), cyl((0, 0.01, -0.45), (0, 0.01, -1.15), 0.025, None, 8),
         cyl((0, 0.01, -0.45), (0, 0.01, -0.85), 0.045, None, 8), box((0, -0.02, 0.33), (0.24, 0.1, 0.05), 0.0),
         box((0, -0.12, -0.05), (0.06, 0.18, 0.08), 0.0), box((0.11, -0.04, -0.05), (0.12, 0.14, 0.2), 0.01)]
    part('at_mg', *M); part('at_mg_shield', box((0, 0.06, -0.2), (0.34, 0.36, 0.03), 0.0))

def build_port():
    """A ship-to-shore container crane (shared/port.js PORT): its origin on the quay's deck at its face, its boom reaching
    out over the water toward -X; pt_crane: the portal (two legs each side, on bogies, the waterside pair at x -2 and
    the landside at x 28, 16 m apart along the quay), the boom 42 m up from 18 m behind to 56 m out, the A-frame over
    the landside legs and its stays, the machinery house; pt_crane_dark: its bogies, the operator's cab and stairs."""
    C, CD = [], []
    for z in (-8.0, 8.0):
        for x in (-2.0, 28.0):
            C.append(box((x, 21.0, z), (1.6, 42.0, 1.6), 0.0))                        # a leg
            CD.append(box((x, 0.8, z), (3.2, 1.6, 2.4), 0.05))                         # its bogie
        C.append(box((13.0, 39.5, z), (32.0, 1.4, 1.2), 0.0))                         # the portal beam along each side
        C.append(cyl((-2.0, 4.0, z), (28.0, 36.0, z), 0.35, None, 6))                  # its bracing
    for x in (-2.0, 28.0): C.append(box((x, 39.5, 0), (1.4, 1.4, 17.6), 0.0))          # the cross beams
    for z in (-4.5, 4.5): C.append(box((-19.0, 42.5, z), (74.0, 2.6, 1.2), 0.0))       # the boom's two girders
    for x in range(-54, 18, 6): C.append(box((x, 41.4, 0), (0.5, 0.5, 9.6), 0.0))       # its cross ties
    for z in (-6.0, 6.0):                                                              # the A-frame and its stays
        C.append(cyl((22.0, 43.0, z), (26.0, 70.0, z * 0.4), 0.6, 0.5, 8)); C.append(cyl((34.0, 43.0, z), (26.0, 70.0, z * 0.4), 0.6, 0.5, 8))
        C.append(cyl((26.0, 70.0, z * 0.4), (-54.0, 44.0, z * 0.75), 0.18, None, 6)); C.append(cyl((26.0, 70.0, z * 0.4), (-20.0, 44.0, z * 0.75), 0.18, None, 6))
    C.append(box((14.0, 47.0, 0), (10.0, 6.0, 10.0), 0.15))                           # the machinery house
    CD.append(box((-8.0, 38.5, -3.5), (3.0, 3.0, 3.0), 0.1))                          # the operator's cab under the boom
    for k in range(6): CD.append(box((27.0, 4.0 + k * 6.5, -9.2), (2.0, 0.2, 1.2), 0.0, rot=rot_y(0.0)))   # the stair's landings
    part('pt_crane', *C); part('pt_crane_dark', *CD)

def build_skijump():
    """A ski jump (shared/skijump.js SKIJUMP): sj_inrun: the inrun's track (its origin at the top of the run, z down the
    hill) - a deck following inrunProfile, its side walls and rails, the start hut over its top; its legs and the tower
    under the top are drawn as boxes down to the ground; sj_dark: the start hut's windows. sj_judges: the judges' tower
    beside the landing hill (its origin on the ground), sj_judges_dark: its glazing on the hill's side (+X)."""
    import math as _m
    a, t, run, table = _m.radians(35), _m.radians(11), 95.0, 9.0
    z1 = run - table
    prof = [(z1 * i / 8, -z1 * i / 8 * _m.tan(a)) for i in range(9)] + [(z1 + table * i / 3, -z1 * _m.tan(a) - table * i / 3 * _m.tan(t)) for i in range(1, 4)]
    W = 4.6
    def strip(x0, x1, y0, y1):   # a strip along the profile from x0 to x1 wide, y0 to y1 over it
        bm = bmesh.new()
        rows = []
        for z, y in prof:
            rows.append([bm.verts.new((x, y + yy, z)) for x, yy in ((x0, y0), (x1, y0), (x1, y1), (x0, y1))])
        for r0, r1 in zip(rows, rows[1:]):
            for i in range(4):
                j = (i + 1) % 4
                bm.faces.new((r0[i], r0[j], r1[j], r1[i]))
        bm.faces.new(list(reversed(rows[0]))); bm.faces.new(rows[-1])
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        if bm.calc_volume(signed=True) < 0: bmesh.ops.reverse_faces(bm, faces=bm.faces)
        return smooth(obj_from_bm(bm, 'strip'), 30)
    I = [strip(-W / 2, W / 2, -1.2, 0.0), strip(-W / 2 - 0.3, -W / 2, -1.2, 1.1), strip(W / 2, W / 2 + 0.3, -1.2, 1.1)]
    I.append(box((0, 3.0, -3.0), (8.0, 6.0, 7.0), 0.15))                           # the start hut over the top
    I.append(box((0, 6.3, -3.0), (9.0, 0.6, 8.0), 0.05))
    D = [box((x, 3.6, 0.52), (1.2, 1.0, 0.06), 0.0) for x in (-2.4, 0.0, 2.4)]
    J = [box((0, 6.0, 0), (5.0, 12.0, 5.0), 0.1), box((0, 13.6, 0), (7.0, 3.2, 7.0), 0.1), box((0, 15.5, 0), (7.6, 0.5, 7.6), 0.05)]
    JD = [box((3.52, 13.6, 0), (0.06, 2.2, 6.4), 0.0)]                             # the judges' glazing toward the hill
    part('sj_inrun', *I); part('sj_judges', *J); part('sj_dark', *D); part('sj_judges_dark', *JD)

def build_howitzer():
    """A towed howitzer (shared/artillery.js ARTY), its origin on the ground under its axle, its muzzle toward -Z.
    hz_carriage: the axle and wheel hubs, the cradle's saddle, the gun shield and the split trails spread on the ground
    behind it, their spades; hz_barrel: the barrel (6 m, muzzle brake) on its cradle and recuperator, its origin at the
    trunnion (0, 1.55, 0) so it elevates and recoils there, the bore along -Z; hz_dark: the tyres and the breech block."""
    C, B, D = [], [], []
    C.append(cyl((-1.1, 0.62, 0), (1.1, 0.62, 0), 0.12, None, 10))                 # the axle
    C.append(box((0, 1.05, 0.1), (1.0, 0.8, 1.2), 0.08))                         # the saddle under the cradle
    C.append(at(box((0, 0, 0), (2.4, 1.3, 0.06), 0.02), Matrix.Translation((0, 1.45, -0.7)) @ Matrix.Rotation(-0.12, 4, 'X')))   # the shield
    for sx in (-1, 1):
        C.append(cyl((sx * 0.35, 0.75, 0.4), (sx * 1.6, 0.25, 4.6), 0.14, 0.11, 8))   # a trail, spread
        C.append(box((sx * 1.62, 0.2, 4.7), (0.5, 0.45, 0.12), 0.0))                  # its spade
        D.append(cyl((sx * 1.05, 0.62, 0), (sx * 1.35, 0.62, 0), 0.62, None, 18))     # a tyre
        C.append(cyl((sx * 1.0, 0.62, 0), (sx * 1.4, 0.62, 0), 0.3, None, 10))        # its hub
    B.append(cyl((0, 0, 0.9), (0, 0, -5.2), 0.11, 0.09, 12))                       # the barrel
    B.append(cyl((0, 0, -5.1), (0, 0, -5.6), 0.16, None, 10))                      # the muzzle brake
    B.append(box((0, -0.05, 0.1), (0.42, 0.42, 2.2), 0.05))                        # the cradle
    B.append(cyl((0, 0.24, 0.6), (0, 0.24, -1.6), 0.09, None, 8))                  # the recuperator over it
    D.append(box((0, 0, 1.15), (0.36, 0.36, 0.5), 0.03))                           # the breech
    part('hz_carriage', *C); part('hz_barrel', *B); part('hz_dark', *D)

def build_warship():
    """A destroyer (shared/warships.js WARSHIPS): 120 m long, 14.6 m in the beam, its origin on its waterline amidships,
    its bow toward -Z. ws_hull: the hull and its deck (keel 5 m under the waterline, the flared bow's deck 8.8 m over it
    stepping down aft to 5.6), ws_boot: the antifouling below the waterline; ws_super: the bridge block with its mast,
    the funnel, the hangar aft and the launcher cells and boats; ws_dark: the bridge windows, the radar faces, the
    funnel's top, the boot topping; ws_turret: a gun turret (faceted, its origin on the deck at its ring's middle, the
    gun's port toward -Z), ws_barrel: its gun (7 m), its origin at the trunnion (0, 1.5, -1.6 in the turret), the bore
    along -Z. The turrets stand at WS_TURRETS in models.js: forward (0, 7.6, -36), aft (0, 5.6, 47) turned about."""
    def hull_rings(grow=0.0, y0=-5.0, y1=9.0):
        rs = []
        for z, a, keel, sheer in [(-60, 0.25, 4.0, 9.0), (-58, 1.4, 0.5, 8.9), (-54, 3.4, -3.0, 8.7), (-46, 5.6, -4.6, 8.2), (-34, 6.9, -5.0, 7.6),
                                  (-16, 7.3, -5.0, 7.0), (0, 7.3, -5.0, 6.6), (20, 7.2, -5.0, 6.2), (38, 6.9, -4.6, 5.8), (50, 6.4, -3.4, 5.6),
                                  (57, 6.0, -1.6, 5.6), (60, 5.8, -0.6, 5.6)]:
            lo, hi = max(keel, y0), min(sheer, y1)
            rs.append(ring((0, (lo + hi) / 2, z), a + grow, (hi - lo) / 2 + grow, 8.0, 32, 'z'))
        return rs
    part('ws_hull', loft(hull_rings(), True, True, name='hull'))
    part('ws_boot', loft(hull_rings(0.04, -5.04, -0.4), True, True, name='boot'))
    S, D = [], []
    # the bridge block: two tiers, the bridge across the top with its wings, the mast over it
    S.append(box((0, 9.8, -16.0), (11.0, 6.0, 16.0), 0.12))
    S.append(box((0, 14.0, -18.0), (9.0, 3.0, 11.0), 0.1))
    S.append(box((0, 16.6, -20.0), (13.0, 2.4, 5.0), 0.08))
    D.append(box((0, 16.9, -22.52), (12.0, 1.1, 0.08), 0.0))
    for x in (-1, 1): D.append(box((x * 6.52, 16.9, -20.0), (0.08, 1.1, 4.0), 0.0))
    for x in (-1, 1): D.append(at(box((0, 0, 0), (3.6, 3.8, 0.1), 0.0), Matrix.Translation((x * 3.2, 14.4, -23.0)) @ Matrix.Rotation(x * -0.75, 4, 'Y')))   # the radar faces
    S.append(cyl((0, 17.8, -16.0), (0, 30.0, -16.0), 0.6, 0.35, 10))                       # the mast
    S.append(box((0, 26.0, -16.0), (7.0, 0.3, 0.4), 0.0)); S.append(box((0, 22.0, -15.0), (4.5, 0.6, 3.0), 0.05))
    S.append(cyl((0, 30.0, -16.0), (0, 31.6, -16.0), 1.1, 1.1, 14))                       # the radome at its top
    # the funnel, the hangar and the boats
    S.append(box((0, 11.0, 8.0), (6.0, 9.0, 9.0), 0.4, fn=lambda x, y, z: (x * (1 - (y + 4.5) * 0.02), y, z + y * 0.12)))
    D.append(box((0, 15.7, 8.6), (5.2, 0.4, 8.0), 0.0))
    S.append(box((0, 8.6, 27.0), (10.5, 6.0, 15.0), 0.12))                                # the hangar
    D.append(box((0, 8.0, 34.56), (8.0, 4.6, 0.1), 0.0))                                  # its door
    for x in (-1, 1):
        S.append(cyl((x * 5.6, 7.6, -2.0), (x * 5.6, 7.6, 5.0), 1.1, 1.1, 12))              # a boat in its davits
    S.append(box((0, 8.6, -27.5), (6.0, 1.0, 6.0), 0.05))                                 # the launcher cells forward
    for x in (-2, -1, 0, 1, 2):
        for z in (-29.5, -27.5, -25.5): D.append(box((x * 1.1, 9.12, z), (0.9, 0.06, 1.6), 0.0))
    S.append(cyl((0, 11.6, 30.0), (0, 13.0, 30.0), 1.0, 1.0, 12)); S.append(cyl((0, 13.0, 30.0), (0, 13.8, 30.0), 1.0, 0.3, 12))   # the close-in gun on the hangar
    part('ws_super', *S); part('ws_dark', *D)
    # the gun turret: a faceted house, flatter at the front
    def tshape(x, y, z):
        k = 1 - max(0.0, -z - 0.5) * 0.18 - max(0.0, y - 0.5) * 0.08
        return (x * k, y - max(0.0, -z - 1.0) * (y + 1.0) * 0.12, z)
    part('ws_turret', box((0, 1.5, 0.2), (3.8, 3.0, 5.6), 0.15, seg=4, fn=tshape), cyl((0, 0, 0), (0, 0.3, 0), 2.3, 2.3, 18))
    part('ws_barrel', cyl((0, 0, 0.2), (0, 0, -6.8), 0.19, 0.15, 12), cyl((0, 0, -6.6), (0, 0, -7.1), 0.21, 0.2, 12), box((0, 0, 0.1), (0.75, 0.75, 1.0), 0.05))
    AO['ws_hull'] = (4.0, 0.25)

def build_hospital_ship():
    """The archipelago's hospital ship (shared/medevac.js MEDEVAC.sea; writeHospitalShip in models.js): 140 m long,
    20 m in the beam, its origin on its waterline amidships, its bow toward -Z. A hull of its own: a flat deck (sheer
    rising from 7.6 m amidships to 10.6 at the stem, 8.9 at the stern), sides upright over the waterline amidships and
    flaring out at the bow, a rounded bilge, a raked stem, a cruiser stern over a counter. hs_hull: the hull; hs_boot:
    the antifouling under the waterline; hs_band: the green band along its side; hs_deck: the deck's covering; hs_house:
    the stepped superstructure (three tiers, the bridge with its wings, the raked funnel, the mast), the helideck's posts
    and beams; hs_rail: railings along the deck's edges; hs_dark: windows, the funnel's top, davits, hawse pipes,
    bollards, the helideck's safety net and stair; hs_red: the red crosses (on each side twice, on the funnel's sides, on
    the top tier's roof and the aft deck, each on a white field that is the hull or house itself); hs_boats: the
    lifeboats and the helideck's touchdown ring; hs_heli: the helideck's surface (top 10.4 m, its middle at z -46);
    hs_mark: its white H and edge line."""
    ST = [(-72, 0.3, 5.0, 10.6), (-70, 1.6, 1.0, 10.4), (-66, 4.2, -3.5, 10.0), (-60, 7.0, -6.0, 9.4), (-52, 8.8, -7.0, 8.8),
          (-40, 9.8, -7.2, 8.2), (-25, 10.0, -7.2, 7.8), (0, 10.0, -7.2, 7.6), (25, 10.0, -7.2, 7.7), (42, 9.8, -7.0, 8.0),
          (54, 9.0, -5.5, 8.3), (62, 7.8, -2.0, 8.6), (66, 6.8, 0.6, 8.8), (67, 6.4, 1.4, 8.9)]
    def flare(z): return max(0.0, (-30.0 - z) / 40.0) * 0.09          # (the bow's sides lean out over the waterline)
    def section(z, a, k, sh, y0, y1, grow):
        lo, hi = max(k, y0) - grow, min(sh, y1) + grow
        a += grow
        f = flare(z)
        xs = lambda y: a + (f * y if y > 0 else 0.0)
        r = min(2.4, (hi - lo) * 0.42, a * 0.55)
        ym = hi - (hi - (lo + r)) * 0.5
        R = [(0.0, hi), (xs(hi) * 0.5, hi), (xs(hi), hi), (xs(ym), ym)]
        for th in (0, 30, 60, 90):
            t = math.radians(th)
            R.append((a - r + r * math.cos(t), lo + r - r * math.sin(t)))
        R += [((a - r) * 0.5, lo), (0.0, lo)]
        L = [(-x, y) for x, y in reversed(R[1:-1])]
        return [(x, y, z) for x, y in R + L]
    def hull(y0=-99.0, y1=99.0, grow=0.0, zs=None):
        rs = [section(z, a, k, sh, y0, y1, grow) for z, a, k, sh in ST if max(k, y0) < min(sh, y1) and (zs is None or zs[0] <= z <= zs[1])]
        return loft(rs, True, True, sharp=50, name='hull')
    def deck_at(z):   # the deck's height and half-width at z (between stations)
        for (z0, a0, k0, s0), (z1, a1, k1, s1) in zip(ST, ST[1:]):
            if z0 <= z <= z1:
                u = (z - z0) / (z1 - z0); a, sh = a0 + (a1 - a0) * u, s0 + (s1 - s0) * u
                return sh, a + flare(z) * sh
        return ST[-1][3], ST[-1][1]
    part('hs_hull', hull())
    part('hs_boot', hull(y1=-0.6, grow=0.04))
    part('hs_band', hull(1.0, 2.5, 0.03, (-64, 64)))
    # the deck's covering: a thin layer over the hull's deck, a little in from its edge
    rs = []
    for z, a, k, sh in ST[1:-1]:
        h, w = deck_at(z); w -= 0.25
        rs.append([(-w, h + 0.04, z), (w, h + 0.04, z), (w, h - 0.2, z), (-w, h - 0.2, z)])
    part('hs_deck', loft(rs, True, True, sharp=30, name='deck'))
    H, D, Rd, B, Rl = [], [], [], [], []
    # the superstructure: three tiers stepping back, the bridge and its wings, the raked funnel, the mast
    H.append(box((0, 9.0, 2.0), (17.0, 3.6, 56.0), 0.25))
    H.append(box((0, 12.2, 4.0), (15.5, 2.8, 46.0), 0.2))
    H.append(box((0, 15.0, -12.0), (13.0, 2.8, 12.0), 0.15))
    H.append(box((0, 16.3, -16.0), (21.5, 0.3, 3.6), 0.05))                          # the bridge wings' roof
    for x in (-1, 1): H.append(box((x * 8.6, 15.2, -16.0), (4.2, 1.6, 3.0), 0.08))   # the wings
    H.append(box((0, 17.6, 14.0), (4.6, 8.4, 7.0), 1.0, seg=3, fn=lambda x, y, z: (x, y, z + y * 0.35)))
    D.append(box((0, 21.9, 15.55), (4.0, 0.5, 6.4), 0.1))                             # its black top
    H.append(cyl((0, 16.4, -10.0), (0, 28.0, -10.0), 0.35, 0.22, 10))
    H.append(box((0, 24.0, -10.0), (6.0, 0.25, 0.3), 0.0))
    # window bands: the promenade's along each tier, the bridge's all round
    for x in (-1, 1):
        D.append(box((x * 8.52, 9.4, 2.0), (0.06, 1.0, 52.0), 0.0))
        D.append(box((x * 7.77, 12.3, 4.0), (0.06, 0.9, 42.0), 0.0))
        D.append(box((x * 6.52, 15.3, -12.0), (0.06, 1.1, 10.0), 0.0))
    D.append(box((0, 9.4, -26.02), (14.0, 1.0, 0.06), 0.0)); D.append(box((0, 12.3, -19.02), (13.0, 0.9, 0.06), 0.0))
    D.append(box((0, 15.3, -18.02), (12.0, 1.1, 0.06), 0.0)); D.append(box((0, 9.4, 30.02), (14.0, 1.0, 0.06), 0.0))
    # lifeboats in their davits along the lower tier
    for x in (-1, 1):
        for z in (-14.0, -4.0, 6.0, 16.0):
            B.append(uvsphere((x * 9.6, 11.6, z), (1.15, 0.7, 3.6), 14, 8, fn=lambda X, Y, Zz: (X, max(Y, -0.6) if Y < 0 else Y * 0.4, Zz)))
            B.append(uvsphere((x * 9.6, 11.9, z), (1.0, 0.6, 3.2), 14, 8, fn=lambda X, Y, Zz: (X, max(Y, 0.0), Zz)))   # (its canopy)
            for dz in (-2.6, 2.6): D.append(box((x * 9.0, 11.6, z + dz), (1.6, 0.25, 0.25), 0.0)); D.append(box((x * 8.3, 11.0, z + dz), (0.25, 1.6, 0.25), 0.0))
    # the helideck forward: its surface on beams and posts over the fore deck, the safety net round it, a stair up aft
    HZ, HY = -46.0, 10.4
    part('hs_heli', box((0, HY - 0.2, HZ), (20.0, 0.4, 20.0), 0.05))
    for x in (-7.5, 0.0, 7.5): H.append(box((x, HY - 0.7, HZ), (0.5, 0.6, 20.0), 0.0))
    for z in (-8.0, 0.0, 8.0):
        H.append(box((0, HY - 0.7, HZ + z), (20.0, 0.5, 0.4), 0.0))
        for x in (-7.5, 7.5):
            dh, _ = deck_at(HZ + z)
            H.append(box((x, (dh + HY - 0.9) / 2, HZ + z), (0.45, HY - 0.9 - dh + 0.4, 0.45), 0.0))
    for x, z, rx, rz, wx, wz in ((0, -10.8, 0.18, 0, 20.0, 1.6), (0, 10.8, -0.18, 0, 20.0, 1.6), (-10.8, 0, 0, -0.18, 1.6, 20.0), (10.8, 0, 0, 0.18, 1.6, 20.0)):
        D.append(box((x, HY - 0.15, HZ + z), (wx, 0.05, wz), 0.0, rot=Matrix.Rotation(rx, 3, 'X') @ Matrix.Rotation(rz, 3, 'Z')))
    dh, _ = deck_at(HZ + 11)
    D.append(box((-6.0, (dh + HY) / 2, HZ + 12.6), (1.2, 0.15, math.hypot(HY - dh, 3.2)), 0.0, rot=Matrix.Rotation(-math.atan2(HY - dh, 3.2), 3, 'X')))
    for i in range(1, 6):
        u = i / 6
        D.append(box((-6.0, dh + (HY - dh) * u, HZ + 14.2 - 3.2 * u), (1.2, 0.06, 0.35), 0.0))
    M = [box((-2.6, HY + 0.02, HZ), (1.4, 0.03, 7.6), 0.0), box((2.6, HY + 0.02, HZ), (1.4, 0.03, 7.6), 0.0), box((0, HY + 0.02, HZ), (3.8, 0.03, 1.4), 0.0)]
    for x, z, wx, wz in ((0, -9.7, 19.2, 0.3), (0, 9.7, 19.2, 0.3), (-9.7, 0, 0.3, 19.2), (9.7, 0, 0.3, 19.2)): M.append(box((x, HY + 0.02, HZ + z), (wx, 0.03, wz), 0.0))
    part('hs_mark', *M)
    for kk in range(24):   # the touchdown ring
        t = kk / 24 * math.tau
        B.append(box((math.cos(t) * 6.2, HY + 0.02, HZ + math.sin(t) * 6.2), (0.5, 0.03, 1.7), 0.0, rot=Matrix.Rotation(-t, 3, 'Y')))
    # red crosses: on each side twice (the sides stand upright there), the funnel's sides, the top tier's roof, the aft deck
    def cross(c, w, t, axis):
        if axis == 'x': return [box(c, (t, w * 0.3, w), 0.0), box(c, (t, w, w * 0.3), 0.0)]
        return [box(c, (w, t, w * 0.3), 0.0), box(c, (w * 0.3, t, w), 0.0)]
    for x in (-1, 1):
        for z in (-14.0, 34.0): Rd += cross((x * 10.03, 5.0, z), 4.8, 0.06, 'x')
        for z in range(-58, 62, 4):   # portholes along the side, clear of the crosses
            if abs(z + 14) > 5 and abs(z - 34) > 5: D.append(cyl((x * 9.98, 6.4, z), (x * 10.05, 6.4, z), 0.3, 0.3, 8))
        Rd += cross((x * 2.33, 17.4, 14.0 + 17.4 * 0.35 - 17.6 * 0.35), 2.4, 0.06, 'x')
    Rd += cross((0, 13.62, 4.0), 10.0, 0.04, 'y')
    dh, _ = deck_at(52.0)
    Rd += cross((0, dh + 0.06, 52.0), 9.0, 0.04, 'y')
    # bollards and hawse pipes, the anchors
    for x in (-1, 1):
        for z in (-62.0, -56.0, 44.0, 58.0):
            dh, w = deck_at(z)
            D.append(cyl((x * (w - 1.5), dh, z), (x * (w - 1.5), dh + 0.7, z), 0.25, 0.25, 8)); D.append(cyl((x * (w - 1.5), dh, z + 0.8), (x * (w - 1.5), dh + 0.7, z + 0.8), 0.25, 0.25, 8))
        D.append(cyl((x * 3.6, 6.2, -66.2), (x * 3.0, 6.2, -65.0), 0.55, 0.55, 10))
        D.append(box((x * 3.75, 5.0, -66.6), (0.5, 1.8, 0.9), 0.08))
    # railings along the deck's edges: posts every 2.5 m, two rails, from the stem round to the stern
    pts = []
    z = -70.5
    while z <= 66.5:
        dh, w = deck_at(z); pts.append((w - 0.2, dh, z)); z += 2.5
    for x in (-1, 1):
        for (px, py, pz) in pts:
            if -27.5 < pz < 31.0: continue   # (along the superstructure the deck's edge is the lower tier's walkway: rail it too)
            Rl.append(box((x * px, py + 0.55, pz), (0.07, 1.1, 0.07), 0.0))
        for hgt in (0.55, 1.1): Rl.append(tube([(x * px, py + hgt, pz) for px, py, pz in pts], 0.035, N=4, cap=True, sharp=60))
    part('hs_house', *H); part('hs_dark', *D); part('hs_red', *Rd); part('hs_boats', *B); part('hs_rail', *Rl)
    AO['hs_hull'] = (4.0, 0.25)

def build_landing_craft():
    """The landing craft (shared/landing.js; the medevac's boat at sea, shared/medevac.js): an 11 m personnel landing
    craft, its origin on its waterline amidships, its bow toward -Z. lc_hull: the hull (hard chines, a flat bottom
    rising to the bow, the open well cut out of it from z -4.9 to 3.3 over its floor at 0.16), the engine house aft, the
    coxswain's armoured station and the two gun tubs; lc_well: the well's duckboards; lc_dark: the rubbing strakes, the
    machine guns, the exhausts, the ramp's winch and cables, cleats; lc_ramp: the bow ramp in its hinge's frame (the
    hinge at (0, -0.35, -4.85) in the boat: standing up closed, its face toward -Z, ribbed on the outside)."""
    ST = [(-4.85, 1.45, -0.35, 1.34), (-4.3, 1.55, -0.62, 1.3), (-2.8, 1.62, -0.8, 1.26), (2.0, 1.62, -0.86, 1.26), (4.6, 1.6, -0.76, 1.3), (5.45, 1.55, -0.5, 1.32)]
    def sec(z, b, k, g):
        R = [(0.0, g), (b * 0.5, g), (b, g), (b * 1.0, 0.3), (b * 0.95, k + 0.3), (b * 0.5, k + 0.1), (0.0, k)]
        L = [(-x, y) for x, y in reversed(R[1:-1])]
        return [(x, y, z) for x, y in R + L]
    hull = loft([sec(*r) for r in ST], True, True, sharp=30, name='lc_hull')
    cutter = box((0, 1.3, -1.0), (2.94, 2.3, 8.6), 0.0)
    modifier(hull, 'BOOLEAN', operation='DIFFERENCE', object=cutter, solver='EXACT')
    apply(hull); COL.objects.unlink(cutter); smooth(hull, 30)
    Hh = [hull]
    Hh.append(box((0, 1.78, 4.3), (1.6, 0.95, 1.3), 0.06, fn=lambda x, y, z: (x * (1 - (y + 0.5) * 0.12), y, z + (0.5 - z) * (y + 0.5) * 0.25)))   # the coxswain's station, its plates sloped
    for x in (-1, 1):
        tub = cyl((x * 1.05, 1.3, 3.75), (x * 1.05, 1.85, 3.75), 0.48, 0.5, 14)                     # the gun tubs, open on top
        inner = cyl((x * 1.05, 1.45, 3.75), (x * 1.05, 2.0, 3.75), 0.42, 0.44, 14)
        modifier(tub, 'BOOLEAN', operation='DIFFERENCE', object=inner, solver='EXACT'); apply(tub); COL.objects.unlink(inner)
        Hh.append(smooth(tub, 40))
    W = []
    for i in range(9): W.append(box((-1.28 + i * 0.32, 0.2, -0.8), (0.24, 0.05, 8.2), 0.0))      # duckboards
    for z in (-4.0, -0.8, 2.4): W.append(box((0, 0.16, z), (2.9, 0.04, 0.12), 0.0))
    D = []
    for x in (-1, 1):
        D.append(tube([(x * 1.66, 1.16, z) for z in (-4.85, -4.3, -2.8, 2.0, 4.6, 5.45)], 0.07, N=6, sharp=None))
        D.append(tube([(x * 1.64, 0.35, z) for z in (-4.3, -2.8, 2.0, 4.6)], 0.05, N=6, sharp=None))
        D.append(cyl((x * 1.05, 2.0, 3.6), (x * 1.05, 2.05, 2.5), 0.05, 0.04, 8)); D.append(box((x * 1.05, 2.0, 3.75), (0.18, 0.22, 0.6), 0.02))   # the guns
        D.append(cyl((x * 0.9, 1.3, 5.2), (x * 0.9, 1.9, 5.25), 0.07, 0.07, 8))                    # the exhausts
        D.append(cyl((x * 1.4, 1.34, -4.6), (x * 1.4, 1.5, -4.6), 0.06, 0.06, 8))                  # cleats
    D.append(box((0, 1.6, 3.35), (0.9, 0.35, 0.4), 0.04))                                        # the winch
    D.append(cyl((-0.6, 1.6, 3.35), (0.6, 1.6, 3.35), 0.12, 0.12, 10))
    part('lc_hull', *Hh); part('lc_well', *W); part('lc_dark', *D)
    Rp = [box((0, 1.05, 0), (3.1, 2.1, 0.14), 0.03)]
    for x in (-1.0, 0.0, 1.0): Rp.append(box((x, 1.0, -0.13), (0.12, 1.9, 0.12), 0.02))
    Rp.append(box((0, 1.3, -0.13), (2.9, 0.12, 0.12), 0.02))
    Rp.append(cyl((-1.5, 0.05, 0.0), (1.5, 0.05, 0.0), 0.09, 0.09, 10))
    part('lc_ramp', *Rp)
    AO['lc_hull'] = (1.0, 0.4)


def build_bomber():
    """A four-engined heavy bomber (shared/bombers.js BOMBERS; writeBomber in models.js): 31.6 m span, 22.8 m long, its
    origin on the fuselage's axis at the wing's middle, its nose toward -Z. bb_body: the fuselage, wings (low on the
    fuselage, 4.5 degrees of dihedral, tapering to the tips), tailplane, fin with its dorsal fillet, the four nacelles;
    bb_mark: the side's band round the rear fuselage and the fin's tip (each side's colour); bb_glass: the glazed nose,
    the cockpit, the top turret's dome, the tail gunner's glazing, the waist windows; bb_dark: the guns, the ball turret
    under the belly, the cowlings' fronts, the exhausts, the bomb bay's doors' seams; bb_prop: a propeller (three blades
    and a spinner, its hub at the origin, its disc in the XY plane, turned about Z). The props stand at BB_PROPS in
    models.js: (+-4.6, -0.18, -4.85), (+-9.4, 0.19, -4.85)."""
    FU = [(-11.2, 0.12, 0.12, 0.1), (-10.6, 0.85, 0.9, 0.05), (-9.5, 1.22, 1.28, 0.05), (-7.5, 1.4, 1.55, 0.15), (-4.0, 1.45, 1.65, 0.2),
          (0.0, 1.45, 1.65, 0.2), (4.0, 1.27, 1.5, 0.3), (7.0, 0.96, 1.2, 0.45), (9.5, 0.6, 0.82, 0.6), (11.2, 0.34, 0.5, 0.75), (11.6, 0.1, 0.14, 0.8)]
    def fus(lo=0, hi=None, grow=0.0):
        return loft([ring((0, y, z), a + grow, b + grow, 2.3, 20, 'z') for z, a, b, y in FU[lo:hi]], True, True, sharp=None, name='fus')
    B, G, D, M = [fus()], [], [], []
    G.append(fus(0, 3, 0.03))                                                              # the glazed nose
    def wing(span, root, tip, le0, sweep, t0, t1, y0, dih, xs):
        rs = []
        for x in xs:
            u = abs(x) / span
            c = root + (tip - root) * u
            rs.append(ring((x, y0 + abs(x) * math.tan(math.radians(dih)), le0 + sweep * u + c / 2), (t0 + (t1 - t0) * u) / 2, c / 2, 2.0, 16, 'x'))
        return loft(rs, True, True, sharp=None, name='wing')
    B.append(wing(15.8, 5.2, 2.0, -3.1, 0.8, 0.75, 0.22, -0.5, 4.5, (-15.8, -12.5, -9.4, -4.6, 0.0, 4.6, 9.4, 12.5, 15.8)))
    B.append(wing(5.8, 3.0, 1.4, 8.1, 0.7, 0.3, 0.12, 0.9, 0.0, (-5.8, -2.9, 0.0, 2.9, 5.8)))
    fin = [ring((0, y, z), t / 2, c / 2, 2.0, 14, 'y') for y, z, c, t in ((0.7, 9.6, 4.8, 0.34), (3.0, 10.1, 3.6, 0.26), (5.4, 10.7, 2.3, 0.18), (6.0, 10.9, 1.7, 0.12))]
    B.append(loft(fin, True, True, sharp=None, name='fin'))
    B.append(loft([ring((0, y, z), t / 2, c / 2, 2.0, 12, 'y') for y, z, c, t in ((0.9, 7.6, 3.6, 0.3), (1.6, 8.6, 1.8, 0.22), (2.1, 9.3, 0.6, 0.14))], True, True, sharp=None, name='dorsal'))
    M.append(loft([ring((0, y, z), a + 0.03, b + 0.03, 2.3, 20, 'z') for z, a, b, y in ((7.6, 0.9, 1.14, 0.48), (8.6, 0.76, 0.99, 0.54))], True, True, sharp=None, name='band'))
    M.append(loft([ring((0, y, z), t / 2 + 0.02, c / 2 + 0.02, 2.0, 14, 'y') for y, z, c, t in ((5.2, 10.66, 2.42, 0.19), (6.02, 10.9, 1.72, 0.14))], True, True, sharp=None, name='fintip'))
    for x0 in (-15.8, 15.8): M.append(loft([ring((x, -0.5 + abs(x) * math.tan(math.radians(4.5)), -2.3 + 1.0), 0.13, 1.03, 2.0, 16, 'x') for x in (x0 * 0.93, x0 * 1.002)], True, True, sharp=None, name='tip'))
    # the nacelles: under the wing's leading edge, the cowling's front dark, an exhaust under each
    for x in (-9.4, -4.6, 4.6, 9.4):
        y = -0.5 + abs(x) * math.tan(math.radians(4.5)) - 0.05
        B.append(loft([ring((x, y + dy, z), r, r * 0.98, 2.0, 16, 'z') for z, r, dy in ((-4.55, 0.68, 0.0), (-3.9, 0.74, 0.0), (-1.5, 0.7, -0.05), (0.8, 0.5, -0.05), (2.6, 0.12, 0.05))], True, True, sharp=None, name='nac'))
        D.append(cyl((x, y, -4.6), (x, y, -4.52), 0.5, 0.5, 14))
        D.append(cyl((x, y - 0.62, -1.2), (x, y - 0.58, 0.6), 0.12, 0.1, 8))
    # the cockpit and the turrets, the guns
    G.append(uvsphere((0, 1.45, -7.0), (0.95, 0.62, 1.9), 16, 8, fn=lambda X, Y, Z: (X, max(Y, 0.0), Z)))
    G.append(uvsphere((0, 1.75, -4.9), (0.62, 0.55, 0.62), 14, 8, fn=lambda X, Y, Z: (X, max(Y, 0.0), Z)))
    for dx in (-0.16, 0.16): D.append(cyl((dx, 2.05, -5.0), (dx, 2.1, -6.6), 0.04, 0.035, 6))
    G.append(uvsphere((0, 0.78, 11.55), (0.36, 0.42, 0.6), 12, 8))
    for dx in (-0.12, 0.12): D.append(cyl((dx, 0.78, 11.8), (dx, 0.78, 12.8), 0.035, 0.03, 6))
    D.append(uvsphere((0, -1.45, 1.2), (0.62, 0.62, 0.62), 14, 8))
    for dx in (-0.14, 0.14): D.append(cyl((dx, -1.6, 1.0), (dx, -1.75, -0.4), 0.035, 0.03, 6))
    for sx in (-1, 1):
        G.append(box((sx * 1.33, 0.75, 4.3), (0.08, 0.75, 1.4), 0.05))                   # the waist windows
        D.append(cyl((sx * 1.3, 0.75, 4.3), (sx * 2.1, 0.7, 4.0), 0.035, 0.03, 6))
        for z in (-9.0, -8.3): G.append(box((sx * 1.18, 0.55, z), (0.06, 0.38, 0.45), 0.03))   # the nose's cheek windows
    D.append(box((0, -1.62, -1.1), (0.04, 0.02, 4.2), 0.0)); D.append(box((-0.7, -1.55, -1.1), (0.02, 0.02, 4.2), 0.0)); D.append(box((0.7, -1.55, -1.1), (0.02, 0.02, 4.2), 0.0))
    part('bb_body', *B); part('bb_mark', *M); part('bb_glass', *G); part('bb_dark', *D)
    P = [cyl((0, 0, 0.35), (0, 0, -0.35), 0.32, 0.05, 12)]
    for k in range(3):
        a = k * math.tau / 3
        P.append(box((0, 0, 0), (0.24, 1.75, 0.05), 0.0, fn=lambda X, Y, Z: (X * (1.1 - (Y + 0.5) * 0.4), Y + 0.543, Z), rot=Matrix.Rotation(a, 3, 'Z') @ Matrix.Rotation(0.3, 3, 'Y')))   # (out from the hub along +Y, turned about Z)
    part('bb_prop', *P)
    AO['bb_body'] = (2.0, 0.3)


def build_kiteballoon():
    """An observation (kite) balloon (shared/kiteballoon.js KITE; writeKiteBalloon in models.js): a 28 m envelope, 9.6
    m across at its fullest, its origin in its middle, its nose toward -Z; three inflated lobes for its tail fins (one up,
    two down and out at 120 degrees); the observers' basket hanging 11 m under its fore part on its rigging, the winch
    cable's flying point at KB_CABLE (0, -9.2, -2.2). kb_envelope: the envelope; kb_fins: the lobes; kb_band: a band
    round its nose (each side's colour); kb_rig: the rigging lines and the cable's bridle; kb_basket: the basket."""
    prof = [(0.0, 0.0), (2.2, 0.5), (3.6, 1.6), (4.5, 3.6), (4.8, 6.5), (4.7, 10.0), (4.2, 14.5), (3.3, 19.0), (2.2, 23.0), (1.1, 26.2), (0.0, 28.0)]
    rot = Matrix.Rotation(math.pi / 2, 4, 'X') @ Matrix.Translation((0, -14.0, 0))   # (the lathe's foot, the blunt nose, onto -Z)
    part('kb_envelope', at(lathe(prof, 24, name='env'), rot))
    part('kb_band', at(lathe([(4.64, 4.3), (4.8, 5.7)], 24, name='band', cap0=False, cap1=False), rot))
    F = []
    for a in (0.0, 2 * math.pi / 3, -2 * math.pi / 3):
        lobe = uvsphere((0, 0, 0), (1.5, 3.4, 4.2), 14, 8)
        at(lobe, Matrix.Rotation(a, 4, 'Z') @ Matrix.Translation((0, 4.6, 9.8)) @ Matrix.Rotation(0.25, 4, 'X'))
        F.append(lobe)
    part('kb_fins', *F)
    R = []
    bx, by, bz = 0.0, -11.0, -2.0
    for x, z in ((-2.6, -7.0), (2.6, -7.0), (-2.8, 2.0), (2.8, 2.0)):
        R.append(cyl((x, -4.0 if abs(z) > 5 else -4.3, z), (bx + (0.55 if x > 0 else -0.55), by + 1.1, bz + (0.5 if z > 0 else -0.5)), 0.025, 0.025, 4))
    for x, z in ((-3.0, -4.0), (3.0, -4.0), (0.0, 0.5)):
        R.append(cyl((x, -3.9, z), (0, -9.2, -2.2), 0.03, 0.03, 4))
    part('kb_rig', *R)
    part('kb_basket', box((bx, by + 0.55, bz), (1.2, 1.1, 1.2), 0.06), box((bx, by + 1.15, bz), (1.3, 0.1, 1.3), 0.02))
    AO['kb_envelope'] = (3.0, 0.2)


def build_balloon():
    """A hot-air balloon (shared/balloons.js BALLOONS), its origin on the basket's floor. hb_gore_a / hb_gore_b: the
    envelope's sixteen gores, alternate ones (each drawn in one of the balloon's two colours), its mouth 4.5 m up, its
    crown 24 m; hb_basket: the wicker basket; hb_dark: the load ropes from the basket's corners to the mouth and the
    burner's frame."""
    prof = [(4.5, 1.8), (6.0, 3.6), (8.0, 5.9), (11.0, 7.6), (14.5, 8.5), (18.0, 8.2), (20.5, 6.9), (22.4, 4.8), (23.6, 2.4), (24.0, 0.25)]
    NG, SUB = 16, 3
    A, Bm = [], []
    for k in range(NG):
        bm = bmesh.new()
        rows = []
        for y, r in prof:
            row = []
            for j in range(SUB + 1):
                a = (k + j / SUB) / NG * math.tau
                row.append(bm.verts.new((math.cos(a) * r, y, math.sin(a) * r)))
            rows.append(row)
        for r0, r1 in zip(rows, rows[1:]):
            for j in range(SUB):
                bm.faces.new((r0[j], r1[j], r1[j + 1], r0[j + 1]))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        ob = obj_from_bm(bm, 'gore')
        # (normals out: the gore's faces turned away from the balloon's axis)
        me = ob.data
        for f in me.polygons:
            c = f.center
            if f.normal.x * c.x + f.normal.z * c.z < 0: f.flip()
        me.update()
        (A if k % 2 == 0 else Bm).append(smooth(ob, 60))
    K = [box((0, 0.55, 0), (1.4, 1.1, 1.4), 0.08)]
    D = []
    for sx in (-1, 1):
        for sz in (-1, 1):
            D.append(cyl((sx * 0.65, 1.1, sz * 0.65), (sx * 1.6, 4.5, sz * 1.6), 0.03, None, 4))
    D.append(box((0, 2.6, 0), (1.2, 0.12, 1.2), 0.0)); D.append(cyl((0, 2.6, 0), (0, 3.4, 0), 0.25, 0.35, 8))
    part('hb_gore_a', *A); part('hb_gore_b', *Bm); part('hb_basket', *K); part('hb_dark', *D)

def build_yacht():
    """A racing yacht (shared/regatta.js REGATTA): 12 m, its origin on the waterline amidships, its bow toward -Z.
    yt_hull: the hull (lofted, its sheer rising to the bow) and coachroof; yt_gear (grey): the mast (to 17 m), the boom
    and the pulpit; yt_sail: the mainsail and jib (thin: seen from both sides), their origin at the mast's foot
    (0, 0, -1) so they swing out together to leeward; yt_spin: the spinnaker, bellied out ahead of the bow on its pole,
    set going downwind (drawn in the yacht's own colour)."""
    H, G, S, SP = [], [], [], []
    prof = [(-6.0, 0.02, 0.05, 1.05), (-5.2, 0.55, 0.45, 1.0), (-3.8, 1.25, 0.72, 0.95), (-1.5, 1.8, 0.85, 0.9),
            (1.0, 1.95, 0.85, 0.88), (3.5, 1.85, 0.78, 0.9), (5.6, 1.6, 0.6, 0.95), (6.0, 1.5, 0.55, 0.97)]   # (z, half-beam, depth, deck height)
    rings = []
    for z, w, d, top in prof:
        rings.append(ring((0, (top - d) / 2, z), w, (top + d) / 2, 2.6, 24, 'z'))
    hull = loft(rings, True, True, name='hull')
    H.append(smooth(hull, 35))
    H.append(box((0, 1.2, 0.6), (2.2, 0.55, 4.2), 0.15))                         # the coachroof
    G.append(cyl((0, 0.9, -1.0), (0, 17.0, -1.0), 0.09, 0.06, 8))                 # the mast
    G.append(cyl((0, 2.3, -1.0), (0, 2.3, 4.6), 0.07, None, 6))                   # the boom
    G.append(cyl((0, 1.0, -5.6), (0, 1.6, -5.6), 0.03, None, 4))
    # the sails, as triangles solidified thin, in the mast's frame (its foot at the origin)
    def sail(pts):
        bm = bmesh.new()
        vs = [bm.verts.new((x, y, z + 1.0)) for x, y, z in pts]                   # (z+1: the mast's foot at the origin)
        bm.faces.new(vs)
        ob = obj_from_bm(bm, 'sail')
        return solidify(ob, 0.04, 0)
    S.append(sail([(0, 2.4, -0.95), (0, 16.6, -0.95), (0, 2.4, 4.5)]))            # the main
    S.append(sail([(0, 15.2, -1.15), (0, 1.3, -5.7), (0, 1.3, -1.4)]))            # the jib
    SP.append(uvsphere((0, 9.8, -6.6), (2.9, 6.4, 1.1), 20, 12))                  # the spinnaker, bellied out ahead
    G.append(cyl((0, 6.0, -1.0), (0, 5.5, -6.6), 0.05, None, 4))                  # its pole
    part('yt_hull', *H); part('yt_gear', *G); part('yt_sail', *S); part('yt_spin', *SP)

def build_excavator():
    """A bucket-wheel excavator (shared/excavator.js EXCAVATOR), its origin on the ground in the undercarriage's middle.
    bx_base: the crawler frame and turntable (y 0-8); bx_tracks (dark): its three crawlers. bx_body: the superstructure
    on the turntable (slewing about y): the machinery house, the A-frame mast, the wheel boom (a lattice girder out to
    -Z, its tip over the wheel's hub at EXCAVATOR.wheel = (0, 14, -62)), the counterweight boom back to +Z and the
    discharge conveyor's boom; bx_body_dark: the cab's and house's windows, the stays from the mast's top to the booms'
    ends, the conveyor's belt. bx_wheel: the bucket wheel about its hub (origin), its axle along X: rim, spokes and
    fourteen buckets round it."""
    B, T, BD, BK, WH = [], [], [], [], []
    B.append(cyl((0, 2.5, 0), (0, 6.0, 0), 9.0, 8.0, 24))                         # the crawler frame
    B.append(cyl((0, 6.0, 0), (0, 8.0, 0), 7.0, None, 24))                        # the turntable
    for a in (0.0, 2.094, 4.189):                                                 # three crawler units round it
        c, sn = math.cos(a), math.sin(a)
        T.append(at(box((0, 0, 0), (7.0, 4.5, 15.0), 0.6), Matrix.Translation((c * 9.0, 2.25, sn * 9.0)) @ Matrix.Rotation(-a, 4, 'Y')))
    def girder(p0, p1, w, h, n, r=0.6, rd=0.28):                                 # a lattice girder from p0 to p1, w wide, h deep
        out = []
        for sx in (-1, 1):
            for sy in (0, 1):
                out.append(cyl((p0[0] + sx * w, p0[1] + sy * h, p0[2]), (p1[0] + sx * w, p1[1] + sy * h, p1[2]), r, None, 6))
        for k in range(n):
            t0, t1 = k / n, (k + 1) / n
            L = lambda t, sx, sy: (p0[0] + (p1[0] - p0[0]) * t + sx * w, p0[1] + (p1[1] - p0[1]) * t + sy * h, p0[2] + (p1[2] - p0[2]) * t)
            for sx in (-1, 1): out.append(cyl(L(t0, sx, 0), L(t1, sx, 1), rd, None, 4))
            out.append(cyl(L(t1, -1, 0), L(t1, 1, 0), rd, None, 4)); out.append(cyl(L(t1, -1, 1), L(t1, 1, 1), rd, None, 4))
            out.append(cyl(L(t0, -1, 1), L(t1, 1, 1), rd, None, 4))
        return out
    BD.append(box((0, 13.0, 4.0), (16.0, 10.0, 16.0), 0.2))                       # the machinery house
    BD.append(box((0, 18.6, 4.0), (16.6, 0.6, 16.6), 0.0))
    BD.append(box((0, 15.0, -6.0), (4.0, 3.0, 4.0), 0.1))                         # the operator's cab at the boom's root
    BD += girder((0, 12.0, -4.0), (0, 13.5, -55.0), 2.2, 3.0, 10)                  # the wheel boom
    BD.append(box((0, 14.0, -57.0), (5.0, 4.0, 5.0), 0.2))                        # its head, carrying the wheel's axle
    BD.append(cyl((-3.2, 14.0, -62.0), (3.2, 14.0, -62.0), 0.9, None, 12))        # the axle and gearbox
    BD += girder((0, 18.0, 10.0), (0, 22.0, 38.0), 2.0, 2.6, 6)                    # the counterweight boom
    BD.append(box((0, 22.0, 41.0), (10.0, 8.0, 8.0), 0.3))                        # the counterweight
    BD += girder((5.0, 9.0, 8.0), (18.0, 18.0, 50.0), 1.4, 1.8, 8, 0.45, 0.2)     # the discharge conveyor's boom
    BD.append(box((18.5, 19.0, 52.0), (4.0, 3.0, 5.0), 0.2))                      # its discharge head
    for sx in (-1, 1): BD.append(cyl((sx * 6.0, 18.0, 8.0), (0, 48.0, 2.0), 0.7, 0.5, 8))   # the A-frame mast
    BD.append(cyl((0, 18.0, 12.0), (0, 48.0, 2.0), 0.6, 0.45, 8))
    BD.append(box((0, 48.5, 2.0), (3.0, 1.6, 2.0), 0.1))
    for sx in (-0.8, 0.8):                                                        # the stays from the mast's top to the booms' ends
        BK.append(cyl((sx, 48.0, 2.0), (sx, 16.5, -54.0), 0.12, None, 4)); BK.append(cyl((sx, 48.0, 2.0), (sx, 24.0, 38.0), 0.12, None, 4))
    BK.append(cyl((5.0, 10.0, 8.0), (18.0, 19.0, 50.0), 0.5, None, 6))            # the conveyor's belt (a dark band)
    for x in (-5.0, -2.0, 1.0, 4.0): BK.append(box((x, 14.5, -4.02), (1.8, 1.4, 0.1), 0.0))
    BK.append(box((0, 15.4, -8.02), (3.4, 1.4, 0.1), 0.0))
    # the wheel: a rim in the YZ plane, spokes to the hub, buckets round it, its axle along X
    R, N = 10.0, 28
    for k in range(N):
        a0, a1 = k / N * math.tau, (k + 1) / N * math.tau
        for x in (-1.3, 1.3):
            WH.append(cyl((x, math.cos(a0) * R, math.sin(a0) * R), (x, math.cos(a1) * R, math.sin(a1) * R), 0.6, None, 6))
    for k in range(8):
        a = k / 8 * math.tau
        for x in (-1.3, 1.3): WH.append(cyl((x * 0.5, 0, 0), (x, math.cos(a) * R, math.sin(a) * R), 0.45, None, 6))
    WH.append(cyl((-1.8, 0, 0), (1.8, 0, 0), 1.6, None, 14))
    for k in range(14):
        a = k / 14 * math.tau
        WH.append(at(box((0, 0, 0), (3.0, 2.2, 1.8), 0.25), Matrix.Translation((0, math.cos(a) * (R + 0.9), math.sin(a) * (R + 0.9))) @ Matrix.Rotation(-a, 4, 'X')))
    part('bx_base', *B); part('bx_tracks', *T); part('bx_body', *BD); part('bx_body_dark', *BK); part('bx_wheel', *WH)
    AO['bx_body'] = (2.5, 0.3)

def build_oilrig():
    """An offshore oil platform (shared/oilrig.js OILRIG): its origin at sea level in the jacket's middle, local -X out to
    sea (the flare boom), +X toward the map (the accommodation block and helideck). or_jacket (yellow): four battered
    legs from 14 m under the sea up to the decks at 22 m, their braces, the cranes and the helideck's markings;
    or_steel (grey): the two decks, their columns, the process modules and tanks, the flare boom out to its tip
    (-66, 52, 0); or_white: the accommodation block and the drilling derrick; or_orange: the lifeboats; or_heli: the
    helideck's surface; or_dark: windows."""
    J, ST, W, OR, HE, DK = [], [], [], [], [], []
    for sx in (-1, 1):
        for sz in (-1, 1):
            J.append(cyl((sx * 21.0, -14.0, sz * 21.0), (sx * 18.0, 22.0, sz * 18.0), 1.8, 1.6, 16))
    lv = [(-14.0, 21.0), (2.0, 19.67), (12.0, 18.83), (22.0, 18.0)]                # (height, half-width of the jacket there)
    for (y0, h0), (y1, h1) in zip(lv, lv[1:]):
        for a in (-1, 1):                                                         # X bracing on each face
            J.append(cyl((a * h0, y0, -h0), (a * h1, y1, h1), 0.5, None, 8)); J.append(cyl((a * h0, y0, h0), (a * h1, y1, -h1), 0.5, None, 8))
            J.append(cyl((-h0, y0, a * h0), (h1, y1, a * h1), 0.5, None, 8)); J.append(cyl((h0, y0, a * h0), (-h1, y1, a * h1), 0.5, None, 8))
    for y, h in lv[1:]:                                                            # the horizontal ring of braces
        for a in (-1, 1):
            J.append(cyl((-h, y, a * h), (h, y, a * h), 0.6, None, 8)); J.append(cyl((a * h, y, -h), (a * h, y, h), 0.6, None, 8))
    ST.append(box((0, 23.0, 0), (46.0, 2.0, 46.0), 0.0)); ST.append(box((0, 32.0, 0), (46.0, 2.0, 46.0), 0.0))   # the decks
    for x in (-22.0, 0.0, 22.0):
        for z in (-22.0, 22.0): ST.append(box((x, 27.5, z), (1.2, 7.0, 1.2), 0.0))
    for c, sz in (((-10, 27.5, -8), (16, 7, 14)), ((8, 27.5, -10), (12, 7, 12)), ((-6, 27.5, 12), (20, 7, 10)), ((-8, 37.0, 8), (18, 8, 14)), ((6, 36.0, -12), (10, 6, 12))):
        ST.append(box(c, sz, 0.1))                                                 # process modules
    for z in (-4.0, 1.0):                                                          # separator tanks on the upper deck
        ST.append(cyl((-20.0, 35.5, z), (-6.0, 35.5, z), 1.8, None, 16))
    # the flare boom: two chords from the upper deck's edge out to the tip, braced, and the tip itself
    for dz in (-1.3, 1.3):
        ST.append(cyl((-23.0, 33.0, dz), (-65.0, 51.0, dz * 0.4), 0.35, None, 8)); ST.append(cyl((-23.0, 37.0, dz), (-65.0, 52.0, dz * 0.4), 0.3, None, 8))
    for k in range(7):
        t0, t1 = k / 7, (k + 1) / 7
        P = lambda t, top, dz: (-23.0 - 42.0 * t, (37.0 + 15.0 * t) if top else (33.0 + 18.0 * t), dz * (1 - 0.6 * t))
        for dz in (-1.3, 1.3): ST.append(cyl(P(t0, False, dz), P(t1, True, dz), 0.18, None, 6))
    ST.append(cyl((-65.0, 51.0, 0), (-66.5, 53.0, 0), 0.7, 0.5, 10))              # the flare tip
    # the accommodation block on +X, over the deck's edge, four storeys, the helideck on its roof
    W.append(box((24.0, 40.0, 0), (14.0, 14.0, 28.0), 0.1))
    for y in (35.5, 39.0, 42.5, 46.0):
        for z in range(-12, 13, 3): DK.append(box((31.02, y, z), (0.1, 1.2, 1.6), 0.0))
        for x in (19.0, 22.0, 25.0, 28.0):
            for sz in (-1, 1): DK.append(box((x, y, sz * 14.02), (1.6, 1.2, 0.1), 0.0))
    J.append(cyl((26.0, 47.0, 0), (26.0, 48.8, 0), 4.0, 10.0, 16))                 # the helideck's support cone
    W.append(cyl((26.0, 48.6, 0), (26.0, 49.4, 0), 13.5, None, 8))                 # its octagon
    HE.append(cyl((26.0, 49.4, 0), (26.0, 49.45, 0), 12.6, None, 8))
    for c, sz in (((26.0, 49.5, -2.4), (5.5, 0.04, 0.9)), ((26.0, 49.5, 2.4), (5.5, 0.04, 0.9)), ((26.0, 49.5, 0), (0.9, 0.04, 4.0))):
        J.append(box(c, sz, 0.0))                                                  # the H
    # the drilling derrick on the upper deck: four legs tapering, girts and X bracing, the crown block
    bx, bz, H, b0, b1 = -8.0, -10.0, 45.0, 5.0, 1.6
    leg = lambda u, sx, sz: (bx + sx * (b0 + (b1 - b0) * u), 33.0 + H * u, bz + sz * (b0 + (b1 - b0) * u))
    for sx in (-1, 1):
        for sz in (-1, 1): W.append(cyl(leg(0, sx, sz), leg(1, sx, sz), 0.35, 0.25, 8))
    for k in range(7):
        u0, u1 = k / 7, (k + 1) / 7
        for a in (-1, 1):
            W.append(cyl(leg(u0, a, -1), leg(u1, a, 1), 0.12, None, 4)); W.append(cyl(leg(u0, -1, a), leg(u1, 1, a), 0.12, None, 4))
        for a in (-1, 1):
            W.append(cyl(leg(u1, a, -1), leg(u1, a, 1), 0.15, None, 4)); W.append(cyl(leg(u1, -1, a), leg(u1, 1, a), 0.15, None, 4))
    W.append(box((bx, 33.0 + H + 1.2, bz), (4.0, 2.4, 4.0), 0.1))
    # two pedestal cranes, their booms up over the decks
    for (cx, cz, ang) in ((-19.0, 18.0, 0.6), (14.0, -19.0, 2.6)):
        J.append(cyl((cx, 33.0, cz), (cx, 43.0, cz), 1.4, 1.2, 12))
        J.append(box((cx, 44.5, cz), (4.0, 3.0, 4.0), 0.1))
        dx, dz = math.cos(ang), math.sin(ang)
        J.append(cyl((cx + dx * 1.5, 44.0, cz + dz * 1.5), (cx + dx * 26.0, 58.0, cz + dz * 26.0), 0.6, 0.35, 6))
    for z in (-10.0, -4.0, 4.0, 10.0):                                             # lifeboats on the block's sea side
        OR.append(box((16.2, 35.5, z), (2.6, 2.4, 5.2), 0.6))
    part('or_jacket', *J); part('or_steel', *ST); part('or_white', *W); part('or_orange', *OR); part('or_heli', *HE); part('or_dark', *DK)
    AO['or_steel'] = (3.0, 0.3)

def build_castle():
    """A castle on a hill (shared/castle.js CASTLE): its origin the courtyard's level in the middle, the gate toward -Z.
    ca_stone: the curtain wall round a 56 x 40 m court (9 m high, 2.4 m thick, merlons on its walk), round towers at
    the corners, the gatehouse, the keep (13 m square, 26 m) and the chapel and hall's walls; ca_roof: the towers'
    cones, the chapel's and hall's roofs and the bell turret's spire; ca_dark: the gate, windows and arrow slits;
    ca_base: the mound under it all (from the court down CASTLE.base = 30 m, flaring out 41 m; drawn scaled in
    height to reach the lowest ground under the walls), its top the court's paving."""
    S, R, DK = [], [], []
    X, Z, H, T = 28.0, 20.0, 9.0, 2.4
    for z in (-Z, Z): S.append(box((0, H / 2, z), (2 * X, H, T), 0.05))           # the curtain walls
    for x in (-X, X): S.append(box((x, H / 2, 0), (T, H, 2 * Z), 0.05))
    for z in (-Z, Z):                                                              # merlons along the walls' outer edges
        for k in range(-11, 12):
            if abs(k) > 1 or z > 0: S.append(box((k * 2.2, H + 0.6, z - math.copysign(0.75, -z) * 0 + math.copysign(0.75, z)), (1.1, 1.2, 0.8), 0.0))
    for x in (-X, X):
        for k in range(-7, 8): S.append(box((x + math.copysign(0.75, x), H + 0.6, k * 2.2), (0.8, 1.2, 1.1), 0.0))
    for x in (-X, X):                                                              # the corner towers and their cones
        for z in (-Z, Z):
            S.append(cyl((x, -0.5, z), (x, 15.0, z), 4.4, 4.0, 20))
            S.append(cyl((x, 14.5, z), (x, 15.4, z), 4.6, None, 20))
            R.append(cyl((x, 15.4, z), (x, 23.5, z), 4.9, 0.05, 20))
            for a in range(4):                                                     # arrow slits, outward
                ang = math.atan2(z, x) + (a - 1.5) * 0.45
                DK.append(at(box((0, 0, 0), (0.25, 1.6, 0.1), 0.0), Matrix.Translation((x + math.cos(ang) * 4.15, 10.0, z + math.sin(ang) * 4.15)) @ Matrix.Rotation(-ang + math.pi / 2, 4, 'Y')))
    S.append(box((0, 6.5, -Z), (11.0, 13.0, 8.0), 0.05))                           # the gatehouse astride the front wall
    for x in (-4.3, -1.45, 1.45, 4.3): S.append(box((x, 13.6, -Z - 3.6), (1.1, 1.2, 0.8), 0.0))
    DK.append(box((0, 2.6, -Z - 4.02), (4.0, 5.2, 0.1), 0.0))                     # the gate
    DK.append(box((0, 9.5, -Z - 4.02), (1.0, 1.6, 0.1), 0.0))
    S.append(box((11.0, 13.0, 9.0), (13.0, 26.0, 13.0), 0.08))                    # the keep at the back
    for k in range(-2, 3):
        for zz in (2.5, 15.5): S.append(box((11.0 + k * 2.6, 26.7, zz), (1.2, 1.4, 1.0), 0.0))
        for xx in (4.5, 17.5): S.append(box((xx, 26.7, 9.0 + k * 2.6), (1.0, 1.4, 1.2), 0.0))
    S.append(cyl((17.0, 20.0, 15.0), (17.0, 30.0, 15.0), 1.8, None, 12))          # a stair turret at its corner
    R.append(cyl((17.0, 30.0, 15.0), (17.0, 34.5, 15.0), 2.1, 0.05, 12))
    for y in (8.0, 14.0, 20.0):                                                    # its windows, toward the court and out
        for x in (8.0, 14.0): DK.append(box((x, y, 2.48), (1.0, 1.8, 0.1), 0.0))
        DK.append(box((4.48, y, 9.0), (0.1, 1.8, 1.0), 0.0))
    S.append(box((-12.0, 4.0, 8.0), (16.0, 8.0, 8.0), 0.05))                      # the chapel, along the back wall
    R.append(at(box((0, 0, 0), (16.6, 0.4, 5.6), 0.0), Matrix.Translation((-12.0, 10.0, 6.0)) @ Matrix.Rotation(-0.7, 4, 'X')))
    R.append(at(box((0, 0, 0), (16.6, 0.4, 5.6), 0.0), Matrix.Translation((-12.0, 10.0, 10.0)) @ Matrix.Rotation(0.7, 4, 'X')))
    for x in (-20.0, -4.0): S.append(box((x, 9.6, 8.0), (0.4, 3.4, 7.6), 0.0))    # its gables
    S.append(box((-19.0, 13.0, 8.0), (2.6, 4.0, 2.6), 0.0))                        # the bell turret
    R.append(cyl((-19.0, 15.0, 8.0), (-19.0, 20.0, 8.0), 1.9, 0.05, 4))
    for x in (-16.0, -12.0, -8.0): DK.append(box((x, 4.5, 3.98), (1.0, 2.6, 0.1), 0.0))
    S.append(box((-24.0, 3.5, -6.0), (6.0, 7.0, 18.0), 0.05))                     # the hall along the side wall
    R.append(at(box((0, 0, 0), (4.4, 0.4, 18.6), 0.0), Matrix.Translation((-22.4, 8.2, -6.0)) @ Matrix.Rotation(0.75, 4, 'Z')))
    for z in (-12.0, -8.0, -4.0, 0.0): DK.append(box((-20.98, 3.8, z), (0.1, 1.8, 1.0), 0.0))
    # the mound it stands on: from the court (its paving) down 30 m, flaring out 41 m each way (drawn scaled in height)
    bm = bmesh.new()
    top = [bm.verts.new(v) for v in ((-X - 4, -0.05, -Z - 4), (X + 4, -0.05, -Z - 4), (X + 4, -0.05, Z + 4), (-X - 4, -0.05, Z + 4))]
    bot = [bm.verts.new(v) for v in ((-X - 45, -30.0, -Z - 45), (X + 45, -30.0, -Z - 45), (X + 45, -30.0, Z + 45), (-X - 45, -30.0, Z + 45))]
    bm.faces.new(list(reversed(top))); bm.faces.new(bot)
    for i in range(4):
        j = (i + 1) % 4; bm.faces.new((top[i], top[j], bot[j], bot[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if bm.calc_volume(signed=True) < 0: bmesh.ops.reverse_faces(bm, faces=bm.faces)
    part('ca_base', smooth(obj_from_bm(bm, 'base'), 30))
    part('ca_stone', *S); part('ca_roof', *R); part('ca_dark', *DK)
    AO['ca_stone'] = (3.0, 0.35)

def build_solar():
    """A solar power tower (shared/solar.js SOLAR). cs_tower: the concrete shaft (origin its foot, 1 m under the lowest
    ground round it), tapering from 19 to 13 m across up to its collar at 110 m, the gallery and the cap's housing over
    the receiver, a crane on top and the lightning mast, and the steam plant's block at its foot (+X); cs_receiver: the
    receiver round the tower's top (111.5-134.5 m: its middle at SOLAR.H), a drum of tube panels the field's light is
    turned onto - drawn glowing while the sun is up; cs_dark: the doors, the block's windows, the gallery's rails.
    cs_heliostat: a heliostat's pedestal and drive (origin on the ground, the pivot 3.6 m over it); its mirror is a box."""
    T, R, DK = [], [], []
    T.append(cyl((0, 0, 0), (0, 110.0, 0), 9.5, 6.5, 32))                          # the shaft
    T.append(cyl((0, 108.5, 0), (0, 111.5, 0), 9.2, None, 32))                     # the collar under the receiver
    T.append(cyl((0, 111.0, 0), (0, 135.0, 0), 6.0, None, 24))                     # the core behind the panels
    T.append(cyl((0, 134.5, 0), (0, 136.0, 0), 8.6, None, 32))                     # the cap's lip over them
    T.append(cyl((0, 136.0, 0), (0, 142.0, 0), 6.6, 6.0, 24))                      # the housing
    T.append(box((0, 143.0, 0), (5.0, 2.0, 5.0), 0.1))                             # the crane's machinery
    T.append(box((-4.5, 145.0, 0), (16.0, 0.9, 0.9), 0.0))                         # its jib
    T.append(cyl((0, 142.0, 0), (0, 154.0, 0), 0.25, 0.1, 6))                      # the lightning mast
    T.append(box((18.0, 6.0, 0), (22.0, 12.0, 14.0), 0.2))                         # the steam plant's block at the foot
    T.append(box((18.0, 12.3, 0), (22.6, 0.6, 14.6), 0.0))
    T.append(cyl((24.0, 12.0, 4.0), (24.0, 24.0, 4.0), 0.9, None, 12))             # its vent stack
    for k in range(24):                                                            # the receiver: tube panels round the drum
        a = (k + 0.5) / 24 * math.tau; c, sn = math.cos(a), math.sin(a)
        R.append(at(box((0, 0, 0), (1.85, 23.0, 0.5), 0.0), Matrix.Translation((c * 7.0, 123.0, sn * 7.0)) @ Matrix.Rotation(-a + math.pi / 2, 4, 'Y')))
    DK.append(box((0, 1.6, -9.45), (2.4, 3.2, 0.2), 0.0))                          # the tower's door (toward -Z)
    for x in (10.0, 14.0, 18.0, 22.0, 26.0): DK.append(box((x, 8.0, -7.02), (2.2, 1.4, 0.1), 0.0))
    DK.append(box((7.0 + 0.02, 1.8, -3.0), (0.1, 3.6, 3.0), 0.0))
    for k in range(32):                                                            # the gallery's rail posts round the collar
        a = k / 32 * math.tau; DK.append(box((math.cos(a) * 9.0, 112.0, math.sin(a) * 9.0), (0.12, 1.0, 0.12), 0.0))
    part('cs_tower', *T); part('cs_receiver', *R); part('cs_dark', *DK)
    AO['cs_tower'] = (3.0, 0.3)
    H = [cyl((0, 0, 0), (0, 3.0, 0), 0.24, 0.18, 10), cyl((0, -0.4, 0), (0, 0.3, 0), 0.5, None, 10),
         box((0, 3.3, 0), (0.7, 0.6, 0.6), 0.05), cyl((-1.4, 3.6, 0), (1.4, 3.6, 0), 0.09, None, 6)]
    part('cs_heliostat', *H)

LP_FOOT = 2.0   # the launch site's parts' origins: their foundation's foot, this far under the lowest ground beneath (shared/rocket.js)

def build_launchpad():
    """The rocket launch site out past the combat area on the desert maps (shared/rocket.js ROCKET): each part's origin
    its foundation's foot (y 0, LP_FOOT under the ground). lp_pad: a 60 m hardstand, the launch mount on it (two walls
    and a deck 9 m up, an 8 m opening over the flame trench under the rocket) and the trench running out to -Z;
    lp_pad_dark: the scorched trench, its deflector, the hold-down arms and the deck's rails. lp_tower: the service
    tower (7 m square, 82 m, its foot on the hardstand), lattice faces, platforms, the lift shaft and a hammerhead crane;
    lp_arm: a swing arm (its hinge at the origin, reaching 11.5 m toward -X, an umbilical hood at its end). lr_body:
    the rocket's core and upper stage under the fairing (64 m, 3.8 m across; its origin its foot, the nozzles' exit);
    lr_dark: its interstage, roll bands and engine bells; lr_booster: a strap-on booster (its axis at the origin);
    lr_booster_dark: its nozzle and nose tip. lp_mast: a lightning mast (96 m, tapered, from its foundation's foot);
    lp_bunker: the domed blockhouse."""
    F = LP_FOOT
    S = F + 1.0                                                                     # the hardstand's top
    P, PD = [], []
    P.append(box((0, S / 2, 21.0), (60.0, S, 18.0), 0.0))                         # the hardstand round the trench: behind it,
    for x in (-1, 1): P.append(box((x * 17.0, S / 2, -9.0), (26.0, S, 42.0), 0.0))  # either side of it
    P.append(box((0, 0.3, -9.0), (8.0, 0.6, 42.0), 0.0))                           # the trench's footing
    for x in (-1, 1): P.append(box((x * 7.5, S + 4.0, 0), (7.0, 8.0, 22.0), 0.12))   # the mount's walls
    for z in (-1, 1): P.append(box((0, S + 7.25, z * 7.5), (8.0, 1.5, 7.0), 0.08))    # its deck either side of the opening
    PD.append(box((0, F - 1.4, -9.0), (8.0, 0.4, 42.0), 0.0))                      # the trench floor, scorched (2.6 m under the hardstand)
    PD.append(at(box((0, 0, 0), (8.0, 0.6, 11.0), 0.0), Matrix.Translation((0, S + 0.6, -2.0)) @ Matrix.Rotation(-0.6, 4, 'X')))   # the flame deflector
    for k in range(4):                                                              # the hold-down arms bridging the opening
        a = (k + 0.5) / 4 * math.tau; c, sn = math.cos(a), math.sin(a)
        PD.append(at(box((0, 0, 0), (3.2, 1.0, 0.9), 0.04), Matrix.Translation((c * 3.2, S + 8.4, sn * 3.2)) @ Matrix.Rotation(-a, 4, 'Y')))
    for z in (-1, 1): PD.append(box((0, S + 8.6, z * 10.95), (22.0, 1.0, 0.1), 0.0))   # the deck's rails
    for x in (-1, 1): PD.append(box((x * 10.95, S + 8.6, 0), (0.1, 1.0, 22.0), 0.0))
    part('lp_pad', *P); part('lp_pad_dark', *PD)
    AO['lp_pad'] = (4.0, 0.3)
    # the service tower: four columns, girts every 6 m, X bracing on each face, platforms every 12 m, the lift shaft, the crane
    T = []
    H = 82.0
    for x in (-3.5, 3.5):
        for z in (-3.5, 3.5): T.append(box((x, S + H / 2, z), (0.7, H, 0.7), 0.0))
    for y in range(6, int(H), 6):
        yy = S + y
        for x in (-3.5, 3.5): T.append(box((x, yy, 0), (0.4, 0.4, 7.0), 0.0))
        for z in (-3.5, 3.5): T.append(box((0, yy, z), (7.0, 0.4, 0.4), 0.0))
        if y % 12 == 0: T.append(box((-1.5, yy + 0.25, 0), (8.6, 0.12, 8.6), 0.0))   # a platform, out over the rocket's side
        y0 = yy - 6
        for a in (-3.5, 3.5):                                                       # X bracing on each face
            T.append(cyl((a, y0, -3.5), (a, yy, 3.5), 0.1, None, 4)); T.append(cyl((a, y0, 3.5), (a, yy, -3.5), 0.1, None, 4))
            T.append(cyl((-3.5, y0, a), (3.5, yy, a), 0.1, None, 4)); T.append(cyl((3.5, y0, a), (-3.5, yy, a), 0.1, None, 4))
    T.append(box((1.6, S + H / 2, 1.6), (2.4, H, 2.4), 0.0))                         # the lift shaft
    T.append(box((0, S + H + 1.5, 0), (8.0, 3.0, 8.0), 0.0))                         # the top deck and machinery
    T.append(box((-6.0, S + H + 4.0, 0), (30.0, 1.6, 1.4), 0.0))                     # the hammerhead crane's boom
    T.append(box((8.5, S + H + 3.4, 0), (4.0, 3.0, 3.0), 0.0))                       # its counterweight
    T.append(cyl((-20.0, S + H + 3.2, 0), (-20.0, S + H - 8.0, 0), 0.05, None, 4))  # its hook line
    part('lp_tower', *T)
    # a swing arm: a truss box from the hinge out to the rocket, an umbilical hood at its end
    A = [box((-5.6, 0, 0), (11.2, 2.2, 2.2), 0.0)]
    A.append(box((-11.3, 0.0, 0), (1.6, 3.0, 3.6), 0.2))
    for x in range(1, 11, 2):
        A.append(cyl((-x, -1.1, -1.1), (-x - 2, 1.1, -1.1), 0.08, None, 4)); A.append(cyl((-x, -1.1, 1.1), (-x - 2, 1.1, 1.1), 0.08, None, 4))
    part('lp_arm', *A)
    # the rocket: core 3.8 m across, interstage, upper stage, fairing; bands and bells in the dark mesh
    R0, RB, RD = 1.9, [], []
    RB.append(cyl((0, 2.0, 0), (0, 30.0, 0), R0, None, 28))
    RD.append(cyl((0, 30.0, 0), (0, 33.0, 0), R0 + 0.01, None, 28))                # a roll band
    RB.append(cyl((0, 33.0, 0), (0, 44.0, 0), R0, None, 28))
    RD.append(cyl((0, 44.0, 0), (0, 47.0, 0), R0, R0, 28))                           # the interstage
    RB.append(cyl((0, 47.0, 0), (0, 54.0, 0), R0, None, 28))
    RB.append(cyl((0, 54.0, 0), (0, 55.0, 0), R0, 2.3, 28))                          # the fairing's boat-tail
    RB.append(lathe([(2.3, 55.0), (2.3, 58.5), (2.1, 60.5), (1.6, 62.2), (0.9, 63.4), (0.25, 64.0), (0.0, 64.05)], 28, name='fairing'))
    for k in range(5):                                                              # the engine bells
        x, z = (0, 0) if k == 4 else (math.cos(k / 4 * math.tau + 0.785) * 0.95, math.sin(k / 4 * math.tau + 0.785) * 0.95)
        RD.append(cyl((x, 0.0, z), (x, 2.0, z), 0.55, 0.3, 14))
    part('lr_body', *RB); part('lr_dark', *RD)
    AO['lr_body'] = (2.0, 0.25)
    # a strap-on booster: 1.9 m across, its axis at the origin, its nose cone 24-28 m up
    BO, BD = [], []
    BO.append(cyl((0, 1.6, 0), (0, 24.0, 0), 0.95, None, 20))
    BO.append(lathe([(0.95, 24.0), (0.8, 25.8), (0.45, 27.2), (0.12, 27.9), (0.0, 28.0)], 20, name='nose'))
    BD.append(cyl((0, 0.0, 0), (0, 1.6, 0), 0.65, 0.4, 14))
    BD.append(cyl((0, 22.0, 0), (0, 22.6, 0), 0.96, None, 20))                       # its thrust collar (where it bears on the core)
    part('lr_booster', *BO); part('lr_booster_dark', *BD)
    # a lightning mast: a tapered pole on a footing, its finial
    M = [cyl((0, 0, 0), (0, F + 1.0, 0), 1.4, None, 10), cyl((0, F + 1.0, 0), (0, F + 90.0, 0), 0.75, 0.35, 12), cyl((0, F + 90.0, 0), (0, F + 96.0, 0), 0.08, 0.04, 6)]
    for y in (F + 30.0, F + 60.0): M.append(cyl((0, y, 0), (0, y + 0.4, 0), 1.0, None, 10))
    part('lp_mast', *M)
    # the blockhouse: a low ring wall under a dome, its entrance
    BK = [cyl((0, 0, 0), (0, F + 2.0, 0), 9.0, None, 28), uvsphere((0, F + 2.0, 0), (9.0, 4.5, 9.0), 28, 12, fn=lambda x, y, z: (x, max(y, 0.0), z))]
    BK.append(box((0, F + 1.4, 9.5), (4.0, 2.8, 4.0), 0.1)); BK.append(cyl((2.5, F + 5.5, -2.0), (2.5, F + 7.2, -2.0), 0.18, None, 8))
    part('lp_bunker', *BK)
    AO['lp_bunker'] = (3.0, 0.3)


# ---------------------------------------------------------------- signature props (the curated maps' own details)
# Props of every size, a few for each biome's character but usable anywhere: lighthouse, windmill, chapel, water tower,
# ruined arch (large); summit cross, market stall, hay cart, beach hut, rowing boat, wayside shrine (medium); milestone,
# bench, lobster pots, clay jars, firewood stack, stone trough (small). Origin on the ground at the prop's middle, its
# front toward -Z; whatever stands on the ground runs down into it (a slope, a crater). Each part in a material of its
# own is a mesh of its own ('<prop>_<part>', named in PROP_LOOK's `with` in renderer.js). SIG_PREVIEW: each prop's
# meshes and preview colours (--only signature --preview dir renders each prop on its own; --lods beside its levels).
#
# Their levels are built, not decimated: build_signature(q) at q = 0.5 and 0.25 makes the `_l1` and `_l2` meshes with
# fewer sides to everything round, no bevels, and the small pieces dropped (glazing bars, rungs, spokes, quoins, plank
# seams, sail bars) - decimating them tore the lighthouse's bands, the chapel and the trough into shards (SIG_LODS)
SIG_PREVIEW = {}
SIG_LODS = {}   # name -> [the _l1 objects, the _l2 objects]

def lathe(profile, N=20, sharp=None, name='lathe', cap0=True, cap1=True):
    """a turned shape round Y: profile [(r, y), ...] from the bottom up"""
    return loft([ring((0, y, 0), r, r, 2.0, N, 'y') for r, y in profile], cap0, cap1, sharp=sharp, name=name)

def build_signature_levels():
    """every signature prop at full detail, then its two levels into SIG_LODS"""
    global MESHES
    build_signature(1.0)
    full = MESHES
    for q in (0.5, 0.25):
        MESHES = {}
        build_signature(q)
        for name, obs in MESHES.items(): SIG_LODS.setdefault(name, []).append(obs)
    MESHES = full

def build_signature(q=1.0):
    W, R, D_ = (0.92, 0.9, 0.86, 1), (0.6, 0.12, 0.08, 1), (0.16, 0.16, 0.17, 1)
    STONE, TIMBER, WOOD, ROOF = (0.55, 0.52, 0.47, 1), (0.36, 0.26, 0.16, 1), (0.48, 0.36, 0.22, 1), (0.42, 0.2, 0.14, 1)
    full, mid = q >= 1, q >= 0.5                                                   # the full mesh; full or middle level
    n_ = lambda n, lo=6: max(lo, int(round(n * q)))                                # sides round a round thing at this level
    def B(c, s, bevel=0.0, *a, **k): return box(c, s, bevel if full else 0.0, *a, **k)
    def C(p0, p1, r0, r1=None, N=16, *a, **k): return cyl(p0, p1, r0, r1, n_(N, 4 if N < 8 else 6), *a, **k)
    def L(profile, N=20, **k): return lathe(profile, n_(N, 8), **k)
    def T(c, R_, r, N=28, n=8): return torus(c, R_, r, n_(N, 8), max(4, n_(n, 4)))
    def S(c, r, seg=16, rings=10): return uvsphere(c, r, n_(seg, 6), max(3, n_(rings, 3)))
    face = lambda a, r, y, s: B((math.sin(a) * r, y, -math.cos(a) * r), s, rot=rot_y(-a))   # a piece on a round wall, facing out at angle a (0 = -Z)

    # -- lighthouse: a tapered white tower with two red bands, a railed gallery, a glazed lantern under a domed cap (~18 m)
    tower = L([(2.2, -1.2), (2.15, 0.0), (1.95, 4.0), (1.7, 9.0), (1.45, 13.6), (1.5, 13.6), (1.5, 13.9)], 28, name='lh')
    bands = [L([(1.99, 4.4), (1.9, 5.9)], 28), L([(1.72, 9.2), (1.63, 10.7)], 28)]
    gal = [C((0, 13.9, 0), (0, 14.15, 0), 2.1, None, 28, 30)]                                           # gallery floor
    for k in range(16 if mid else 0):
        a = math.tau * k / 16
        gal.append(C((math.cos(a) * 2.0, 14.15, math.sin(a) * 2.0), (math.cos(a) * 2.0, 15.1, math.sin(a) * 2.0), 0.03, None, 6))
    gal.append(at(T((0, 0, 0), 2.0, 0.035, 32, 6), Matrix.Translation((0, 15.1, 0)) @ Matrix.Rotation(math.pi / 2, 4, 'X')))
    gal.append(C((0, 14.15, 0), (0, 14.4, 0), 1.15, None, 20, 30))                                      # lantern base
    gal.append(L([(1.2, 16.6), (1.25, 16.7), (0.9, 17.3), (0.35, 17.75), (0.1, 17.9)], 20, name='lhcap'))
    if mid: gal.append(S((0, 18.0, 0), (0.16, 0.16, 0.16), 10, 6))
    for k in range(8 if mid else 0): gal.append(face(math.tau * (k + 0.5) / 8, 1.02, 15.5, (0.06, 2.2, 0.06)))   # glazing bars
    gal.append(B((0, 1.1, -2.12), (1.0, 2.2, 0.14), 0.02))                                               # door
    if mid: gal += [face(0.0, 1.8, 6.8, (0.45, 0.7, 0.14)), face(math.pi, 1.55, 11.6, (0.45, 0.7, 0.14))]   # windows
    part('lighthouse', tower); part('lighthouse_band', *bands); part('lighthouse_metal', *gal)
    part('lighthouse_glass', C((0, 14.4, 0), (0, 16.6, 0), 1.0, None, 16, 30))
    AO['lighthouse'] = (1.2, 0.5)
    SIG_PREVIEW['lighthouse'] = [('lighthouse', W), ('lighthouse_band', R), ('lighthouse_metal', D_), ('lighthouse_glass', (0.75, 0.7, 0.4, 1))]

    # -- windmill: an octagonal battered stone tower mill, a boat-shaped timber cap, four lattice sails (~20 m)
    tw = loft([ring((0, y, 0), r, r, 2.0, 8, 'y', phase=math.pi / 8) for r, y in ((3.3, -1.2), (3.3, 0.0), (2.55, 10.2))], True, True, sharp=30, name='mill')
    if full: displace_noise(tw, 0.015, 5.0, 41)
    wtrim = [B((0, 1.1, -3.12), (1.1, 2.2, 0.3), 0.02, rot=rot_x(0.07))]                                # door
    for y, a in ((4.5, math.pi / 4), (7.5, -math.pi / 2), (5.8, math.pi)):
        wtrim.append(face(a, (3.3 - 0.0735 * y) * 0.93, y, (0.55, 0.8, 0.2)))                          # windows
    cap = [loft([ring((0, y, z0), a, b, 2.4, n_(20, 8), 'y') for y, a, b, z0 in ((10.1, 2.7, 3.1, 0.15), (10.9, 2.65, 3.05, 0.15), (12.0, 1.7, 2.4, 0.3), (12.7, 0.4, 1.2, 0.3))], True, True, sharp=40, name='cap')]
    cap.append(C((0, 11.4, -2.4), (0, 11.4, -3.6), 0.32, 0.26, 12))                                    # windshaft
    cap.append(C((0, 9.95, 0), (0, 10.15, 0), 2.85, None, 16, 30))                                      # curb
    sails, canvas = [C((0, 11.4, -3.6), (0, 11.4, -3.9), 0.42, None, 12)], []                           # hub
    for k in range(4):
        M = Matrix.Translation((0, 11.4, -3.75)) @ Matrix.Rotation(math.tau * k / 4 + 0.35, 4, 'Z')
        sails.append(at(B((0, 4.3, 0), (0.22, 8.6, 0.18)), M))                                          # stock
        for side in (-1, 1): sails.append(at(B((side * 0.85, 4.9, 0.05), (0.07, 6.6, 0.08)), M))       # frame edges
        nb = 11 if full else 6 if mid else 0
        for j in range(nb): sails.append(at(B((0, 1.8 + j * 6.0 / max(1, nb - 1), 0.05), (1.75, 0.06, 0.06)), M))   # bars
        canvas.append(at(B((0.42, 4.9, 0.1), (0.8, 6.4, 0.02)), M))                                     # half of each sail under canvas
    part('windmill', tw); part('windmill_trim', *wtrim); part('windmill_cap', *cap); part('windmill_sails', *sails); part('windmill_canvas', *canvas)
    AO['windmill'] = (1.2, 0.5)
    SIG_PREVIEW['windmill'] = [('windmill', STONE), ('windmill_trim', D_), ('windmill_cap', TIMBER), ('windmill_sails', WOOD), ('windmill_canvas', (0.82, 0.78, 0.68, 1))]

    # -- chapel: a whitewashed nave under a pitched roof on a stone plinth, quoins and buttresses, a round window, and
    # a bell gable over the door with its bell (6.6 x 10 m, ~10 m to the bell gable's top)
    wl = B((0, 2.25, 0), (6.0, 5.5, 9.6), 0.03)
    gab = [plate([(-3.0, 4.9), (3.0, 4.9), (0.0, 8.0)], 'z', z - 0.15, z + 0.15) for z in (-4.65, 4.65)]
    belg = [B((sx * 0.78, 8.4, -4.75), (0.64, 2.4, 0.4), 0.01) for sx in (-1, 1)]                      # the bell gable: two piers ...
    belg.append(plate([(-1.1, 9.6), (1.1, 9.6), (0.0, 10.4)], 'z', -4.95, -4.55))                        # ... under a pointed cap
    belg.append(B((0, 9.5, -4.75), (2.2, 0.2, 0.4)))
    stone = [B((0, -0.3, 0), (6.4, 1.2, 10.0), 0.03)]                                                     # plinth
    for sx in (-1, 1):
        for sz in (-1, 1):
            for k in range(6 if mid else 0): stone.append(B((sx * 2.98, 0.6 + k * 0.8, sz * 4.78), (0.18, 0.36, 0.3) if k % 2 else (0.3, 0.36, 0.18), 0.01))   # quoins
        stone.append(B((sx * 3.15, 1.6, 0), (0.45, 3.2, 1.0), 0.02))                                    # buttresses
    stone.append(B((0, 1.3, -4.86), (1.6, 2.7, 0.14), 0.02))                                             # door surround
    if mid: stone.append(at(T((0, 0, 0), 0.62, 0.09, 24, 6), Matrix.Translation((0, 6.0, -4.82))))     # round window's rim
    ang = math.atan2(3.1, 3.0)
    roof = [B((sx * 1.55, 6.57, 0), (4.5, 0.2, 10.3), 0.02, rot=rot_z(-sx * ang)) for sx in (-1, 1)]
    dark = [B((0, 1.2, -4.95), (1.2, 2.4, 0.08)), C((0, 6.0, -4.9), (0, 6.0, -4.84), 0.55, None, 20)]   # door, window
    bronze = [at(L([(0.04, 8.1), (0.32, 8.15), (0.26, 8.4), (0.2, 8.75), (0.12, 8.9), (0.03, 8.92)], 14, name='bell'), Matrix.Translation((0, 0, -4.75)))]
    bronze.append(B((0, 9.0, -4.75), (0.92, 0.08, 0.08)))                                                # its beam
    part('chapel', wl, *gab, *belg); part('chapel_stone', *stone); part('chapel_roof', *roof); part('chapel_dark', *dark); part('chapel_bell', *bronze)
    AO['chapel'] = (1.0, 0.5)
    SIG_PREVIEW['chapel'] = [('chapel', W), ('chapel_stone', STONE), ('chapel_roof', ROOF), ('chapel_dark', D_), ('chapel_bell', (0.55, 0.42, 0.2, 1))]

    # -- water tower: a ringed steel tank under a conical roof on four splayed legs, braced, with a ladder (~14 m)
    tank = [L([(0.3, 9.0), (2.5, 9.0), (2.6, 9.3), (2.6, 12.6), (2.7, 12.7), (1.2, 13.6), (0.15, 13.8)], 28, name='tank')]
    for y in ((9.9, 10.9, 11.9) if mid else ()): tank.append(L([(2.64, y - 0.04), (2.64, y + 0.04)], 28))   # rings
    frame = []
    legs = [(sx * 2.0, sz * 2.0) for sx in (-1, 1) for sz in (-1, 1)]
    kk = lambda y: 1.35 - 0.35 * (y + 1) / 10                                                            # a leg's splay at height y
    for x, z in legs:
        frame.append(C((x * 1.35, -1.0, z * 1.35), (x, 9.0, z), 0.13, None, 10))
        frame.append(B((x * kk(0.15), 0.15, z * kk(0.15)), (0.7, 0.5, 0.7), 0.02))                      # footings
    for y0, y1 in ((0.6, 4.7), (4.7, 8.8)):
        for (ax, az), (bx, bz) in zip(legs, [legs[1], legs[3], legs[0], legs[2]]):
            frame.append(C((ax * kk(y0), y0, az * kk(y0)), (bx * kk(y1), y1, bz * kk(y1)), 0.04, None, 6))   # diagonals
            frame.append(C((ax * kk(y1), y1, az * kk(y1)), (bx * kk(y1), y1, bz * kk(y1)), 0.05, None, 6))   # rings
    if mid:   # the ladder (its rungs only at full detail; the far level has none)
        for sx in (-1, 1): frame.append(C((sx * 0.22, -0.3, -2.95), (sx * 0.22, 13.0, -2.66), 0.025, None, 6))
        for k in range(40 if full else 0): frame.append(C((-0.22, 0.3 + k * 0.32, -2.94 + k * 0.007), (0.22, 0.3 + k * 0.32, -2.94 + k * 0.007), 0.018, None, 5))
    part('water_tower', *tank); part('water_tower_frame', *frame)
    AO['water_tower'] = (1.0, 0.5)
    SIG_PREVIEW['water_tower'] = [('water_tower', (0.45, 0.5, 0.48, 1)), ('water_tower_frame', D_)]

    # -- ruined arch: two piers of rough blocks and what's left of the arch springing from them, one side broken (~7 m)
    # (the far level: each pier one block, the arch stones fewer)
    rnd = random.Random(73); blocks = []
    for side, top in ((-1, 4.3), (1, 3.3)):
        y = -1.0
        if not mid: blocks.append(B((side * 2.6, (y + top + 0.6) / 2, 0), (1.35, top + 0.6 - y, 1.55))); continue
        while y < top:
            h = 0.5 + rnd.random() * 0.25
            blocks.append(B((side * 2.6 + (rnd.random() - 0.5) * 0.08, y + h / 2, (rnd.random() - 0.5) * 0.08), (1.4 - rnd.random() * 0.15, h - 0.03, 1.6 - rnd.random() * 0.15), 0.06, rot=rot_y((rnd.random() - 0.5) * 0.06)))
            y += h
    for k in range(0, 9, 1 if mid else 2):                                                               # the arch stones left on the whole side
        a = math.pi - k * math.pi / 14
        blocks.append(B((math.cos(a) * 2.3, 4.4 + math.sin(a) * 2.3, 0), (0.5 if mid else 0.95, 0.8, 1.5), 0.05, rot=rot_z(a - math.pi / 2)))
    for x, y in ((-2.9, 4.75), (-2.95, 5.35), (-2.75, 5.95), (-2.2, 6.55)):                             # the spandrel over the whole pier
        blocks.append(B((x, y, (rnd.random() - 0.5) * 0.08), (0.9 - (y - 4.75) * 0.15, 0.57, 1.5), 0.06, rot=rot_y((rnd.random() - 0.5) * 0.06)))
    rnd = random.Random(74)
    for k in range(5 if mid else 2):                                                                     # fallen ones at its foot
        blocks.append(B((0.6 + rnd.random() * 2.5, 0.15, -1.6 - rnd.random() * 1.6), (0.7, 0.5, 0.6), 0.06, rot=rot_y(rnd.random() * 3) @ rot_x(0.3 * rnd.random())))
    part('ruined_arch', *blocks)
    AO['ruined_arch'] = (0.8, 0.6)
    SIG_PREVIEW['ruined_arch'] = [('ruined_arch', (0.66, 0.55, 0.4, 1))]

    # -- summit cross: a cairn of stones with a timber cross set in it (~5 m; the far level's cairn is one mound)
    rnd = random.Random(17); cairn = []
    if mid:
        for k in range(26):
            lvl = k // 8; a = rnd.random() * math.tau; d = (1.1 - lvl * 0.32) * (0.4 + rnd.random() * 0.6)
            if not full and k % 2: continue
            bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=1, radius=(0.32 - lvl * 0.04) * (1.0 if full else 1.25))
            ob = obj_from_bm(bm, 'stone'); ob.data.transform(Matrix.Translation((math.cos(a) * d, -0.2 + lvl * 0.42, math.sin(a) * d)) @ Matrix.Diagonal((1.3, 0.8, 1.0, 1)))
            cairn.append(smooth(ob, 50))
    else: cairn.append(L([(1.25, -0.4), (1.1, 0.3), (0.6, 0.9), (0.15, 1.15)], 10, name='cairn'))
    cross = [B((0, 2.4, 0), (0.22, 5.2, 0.18), 0.02), B((0, 3.9, 0), (1.9, 0.2, 0.17), 0.02)]
    if full: cross.append(B((0, 5.02, 0), (0.42, 0.05, 0.32), 0.01))
    part('summit_cross', *cross); part('summit_cairn', *cairn)
    SIG_PREVIEW['summit_cross'] = [('summit_cross', TIMBER), ('summit_cairn', STONE)]

    # -- market stall: a timber counter on four posts under a striped awning, baskets of produce, crates in front (~2.5 m)
    st = [B((0, 0.88, -0.05), (2.4, 0.08, 0.9), 0.01), B((0, 0.45, -0.48), (2.4, 0.8, 0.04))]
    if mid: st.append(B((0, 0.12, -0.05), (2.3, 0.05, 0.8)))
    for sx in (-1, 1):
        for sz in (-1, 1): st.append(B((sx * 1.15, 1.2 if sz < 0 else 1.05, sz * 0.5), (0.08, 2.4 if sz < 0 else 2.1, 0.08), 0.01))
    st += [B((sx * 0.85, 0.2, -0.85), (0.6, 0.4, 0.4), 0.01, rot=rot_y(sx * 0.15)) for sx in (-1, 1)]
    awn = [B((0, 2.28, 0.0), (2.6, 0.03, 1.55), rot=rot_x(0.2))]
    if mid: awn += [B((-1.2 + k * 0.3, 2.28, -0.78), (0.15, 0.3, 0.02)) for k in range(9)]              # the valance
    else: awn.append(B((0, 2.28, -0.78), (2.6, 0.3, 0.02)))
    goods = []
    for x, z in ((-0.8, -0.15), (-0.25, 0.0), (0.35, -0.15), (0.85, 0.05)):
        goods.append(at(L([(0.15, 0.92), (0.22, 0.95), (0.26, 1.08), (0.25, 1.16)], 12, cap1=False, name='basket'), Matrix.Translation((x, 0, z))))
        if mid: goods.append(S((x, 1.12, z), (0.21, 0.07, 0.21), 10, 5))                                # heaped produce
    part('market_stall', *st); part('market_stall_awning', *awn); part('market_stall_goods', *goods)
    SIG_PREVIEW['market_stall'] = [('market_stall', WOOD), ('market_stall_awning', (0.7, 0.25, 0.15, 1)), ('market_stall_goods', (0.55, 0.45, 0.2, 1))]

    # -- hay cart: a two-wheeled farm cart with sideboards, its shafts down on the ground, a load of hay (~2.4 m)
    cart = [B((0, 0.95, 0), (1.5, 0.08, 2.8), 0.01)]
    for sx in (-1, 1):
        cart.append(B((sx * 0.74, 1.2, 0), (0.05, 0.5, 2.8)))
        for z in ((-1.3, -0.4, 0.5, 1.3) if mid else (-1.3, 1.3)): cart.append(B((sx * 0.76, 1.35, z), (0.08, 0.8, 0.08)))
        cart.append(at(B((0, 0, 0), (0.08, 0.08, 2.6)), Matrix.Translation((sx * 0.55, 0.55, -2.4)) @ Matrix.Rotation(-0.3, 4, 'X')))   # shafts
        cart.append(C((sx * 0.85, 0.66, 0.2), (sx * 1.0, 0.66, 0.2), 0.14, None, 12))                  # hub
        ns = 10 if full else 5 if mid else 0
        for k in range(ns):                                                                              # spokes (the far wheel is a disc)
            a = math.tau * k / ns
            cart.append(C((sx * 0.92, 0.66, 0.2), (sx * 0.92, 0.66 + math.sin(a) * 0.6, 0.2 + math.cos(a) * 0.6), 0.025, None, 5))
        if not mid: cart.append(C((sx * 0.9, 0.66, 0.2), (sx * 0.94, 0.66, 0.2), 0.6, None, 10))
    iron = [at(T((0, 0, 0), 0.62, 0.05, 28, 6), Matrix.Translation((sx * 0.92, 0.66, 0.2)) @ Matrix.Rotation(math.pi / 2, 4, 'Y')) for sx in (-1, 1)]
    hay = loft([ring((0, y, 0), a, b, 2.6, n_(18, 8), 'y') for y, a, b in ((1.0, 0.72, 1.38), (1.5, 0.82, 1.45), (2.0, 0.7, 1.3), (2.35, 0.3, 0.8))], True, True, sharp=None, name='hayload')
    if full: displace_noise(hay, 0.06, 5.0, 8)
    part('hay_cart', *cart); part('hay_cart_iron', *iron); part('hay_cart_hay', hay)
    SIG_PREVIEW['hay_cart'] = [('hay_cart', WOOD), ('hay_cart_iron', D_), ('hay_cart_hay', (0.75, 0.62, 0.32, 1))]

    # -- beach hut: a painted plank hut on a stilted deck under a pitched roof, a door and a little window (~3.4 m)
    hut = [B((0, 1.475, 0), (2.4, 2.45, 2.4), 0.01)]
    for k in range(12 if full else 0): hut.append(B((-1.1 + k * 0.2, 1.5, -1.215), (0.02, 2.4, 0.02)))   # plank seams
    for z in (-1.2, 1.2): hut.append(plate([(-1.25, 2.7), (1.25, 2.7), (0.0, 3.4)], 'z', z - 0.02, z + 0.02))
    roof = [B((sx * 0.68, 3.08, 0), (1.5, 0.08, 2.8), 0.01, rot=rot_z(-sx * 0.51)) for sx in (-1, 1)]
    trim = [B((0, 0.2, -0.3), (2.8, 0.1, 3.2), 0.01)]                                                     # deck
    for sx in (-1, 1):
        for sz in (-1, 1):
            trim.append(B((sx * 1.3, -0.35, sz * 1.4 - 0.3), (0.15, 1.1, 0.15)))                         # stilts
            if mid: trim.append(B((sx * 1.21, 1.5, sz * 1.21), (0.08, 2.4, 0.08)))                       # corner boards
    trim.append(B((0.35, 1.25, -1.225), (0.75, 1.8, 0.03)))                                               # door
    trim.append(B((-0.65, 1.7, -1.225), (0.45, 0.45, 0.03)))                                              # window
    part('beach_hut', *hut); part('beach_hut_roof', *roof); part('beach_hut_trim', *trim)
    SIG_PREVIEW['beach_hut'] = [('beach_hut', (0.3, 0.55, 0.65, 1)), ('beach_hut_roof', ROOF), ('beach_hut_trim', W)]

    # -- rowing boat: a dinghy drawn up on the shore, listing a little, its oars along the thwarts (~4 m)
    sta = [(-2.0, 0.12, 0.04, 0.45), (-1.5, 0.03, 0.55, 0.55), (-0.5, 0.0, 0.8, 0.58), (0.6, 0.0, 0.8, 0.56), (1.5, 0.04, 0.65, 0.5), (1.95, 0.1, 0.55, 0.42)]
    if not mid: sta = [sta[0], sta[2], sta[3], sta[5]]
    nU = 12 if full else 6 if mid else 4
    U = lambda z, y0, w, h: [(math.cos(math.pi * k / nU) * w, y0 + 0.62 - math.sin(math.pi * k / nU) * h, z) for k in range(nU + 1)]
    hull = loft([U(*s) for s in sta], False, False, sharp=None if mid else 40, name='hull', closed=False)
    solidify(hull, 0.04)
    hull2 = plate([(x, y) for x, y, _ in U(*sta[-1])], 'z', 1.93, 1.99)                                   # the transom
    wood = [B((0, 0.5, z), (1.45 if abs(z) < 1 else 1.1, 0.05, 0.22)) for z in (-0.9, 0.2, 1.1)]
    if mid: wood += [B((sx, 0.6, 0.1), (0.07, 0.05, 2.9), rot=rot_y(sx * 0.2)) for sx in (-0.3, 0.3)]
    for o in [hull, hull2] + wood: o.data.transform(Matrix.Translation((0, -0.05, 0)) @ Matrix.Rotation(0.12, 4, 'Z'))
    part('rowboat', hull, hull2); part('rowboat_wood', *wood)
    SIG_PREVIEW['rowboat'] = [('rowboat', (0.25, 0.42, 0.5, 1)), ('rowboat_wood', WOOD)]

    # -- wayside shrine: a timber post with a roofed niche and its little icon (~2.3 m)
    sh = [B((0, 0.6, 0), (0.18, 2.3, 0.18), 0.01), B((0, 1.6, 0), (0.6, 0.6, 0.38), 0.01)]
    sroof = [B((sx * 0.23, 2.02, 0), (0.5, 0.05, 0.55), 0.01, rot=rot_z(-sx * 0.6)) for sx in (-1, 1)]
    part('shrine', *sh); part('shrine_roof', *sroof); part('shrine_icon', B((0, 1.62, -0.195), (0.42, 0.44, 0.03)))
    SIG_PREVIEW['shrine'] = [('shrine', TIMBER), ('shrine_roof', ROOF), ('shrine_icon', (0.5, 0.35, 0.15, 1))]

    # -- milestone: a weathered stone with a rounded head (~0.9 m)
    part('milestone', plate([(-0.22, -0.5), (0.22, -0.5)] + arc(0, 0.68, 0.22, 0, 180, n_(8, 2)), 'z', -0.12, 0.12, bevel=0.02 if full else 0.0))
    SIG_PREVIEW['milestone'] = [('milestone', STONE)]

    # -- bench: five slats on two cast-iron ends (~0.9 m; the far level's seat and back are a board each)
    if mid:
        bench = [B((0, 0.45, z), (1.8, 0.04, 0.1), 0.005) for z in (-0.16, -0.04, 0.08)]
        bench += [B((0, 0.68 + k * 0.13, 0.2 + k * 0.026), (1.8, 0.09, 0.03), 0.005, rot=rot_x(0.2)) for k in range(2)]
    else: bench = [B((0, 0.45, -0.04), (1.8, 0.04, 0.34)), B((0, 0.745, 0.213), (1.8, 0.3, 0.03), rot=rot_x(0.2))]
    biron = []
    for sx in (-0.8, 0.8):
        biron += [B((sx, 0.18, -0.18), (0.05, 0.56, 0.05)), B((sx, 0.18, 0.15), (0.05, 0.56, 0.05)), B((sx, 0.42, -0.03), (0.05, 0.05, 0.46)),
                  B((sx, 0.68, 0.2), (0.05, 0.55, 0.05), rot=rot_x(0.2))]
    part('bench', *bench); part('bench_iron', *biron)
    SIG_PREVIEW['bench'] = [('bench', WOOD), ('bench_iron', D_)]

    # -- lobster pots: a stack of three slatted creels with their netting, and a float (~1 m)
    pots, nets = [], []
    for x, y, z, a in ((0, 0, 0, 0.1), (0.75, 0, 0.1, -0.2), (0.35, 0.48, 0.05, 0.3)):
        M = Matrix.Translation((x, y, z)) @ Matrix.Rotation(a, 4, 'Y')
        pots.append(at(B((0, 0.03, 0), (0.62, 0.06, 0.46)), M))
        for j in range(5 if mid else 0):
            t = math.pi * j / 4
            pots.append(at(B((math.cos(t) * 0.29, 0.06 + math.sin(t) * 0.36, 0), (0.035, 0.035, 0.46)), M))
        nets.append(at(B((0, 0.21, 0), (0.56, 0.3, 0.42)), M))
    part('lobster_pots', *pots); part('lobster_pots_net', *nets); part('lobster_pots_buoy', S((-0.6, 0.2, 0.3), (0.2, 0.2, 0.2), 12, 8))
    SIG_PREVIEW['lobster_pots'] = [('lobster_pots', WOOD), ('lobster_pots_net', (0.15, 0.17, 0.12, 1)), ('lobster_pots_buoy', (0.85, 0.35, 0.1, 1))]

    # -- clay jars: storage jars, one lying on its side (~1 m)
    jars = []
    prof = [(0.12, 0.0), (0.28, 0.25), (0.3, 0.45), (0.22, 0.72), (0.1, 0.82), (0.09, 0.95), (0.12, 0.98)] if mid else [(0.12, 0.0), (0.3, 0.4), (0.12, 0.85), (0.11, 0.98)]
    for x, z, s, lie in ((0, 0, 1.0, False), (0.55, 0.15, 0.8, False), (-0.45, 0.3, 0.9, False), (0.35, -0.6, 0.85, True)):
        j = L(prof, 16, name='jar')
        j.data.transform(Matrix.Translation((x + (0.5 * s if lie else 0), 0.28 * s if lie else 0, z)) @ (Matrix.Rotation(math.pi / 2, 4, 'Z') if lie else Matrix.Identity(4)) @ Matrix.Diagonal((s, s, s, 1)))
        jars.append(j)
    part('clay_jars', *jars)
    SIG_PREVIEW['clay_jars'] = [('clay_jars', (0.62, 0.36, 0.22, 1))]

    # -- firewood stack: split logs piled between end posts under a board roof (~1.5 m; the far level's pile is a block)
    rnd = random.Random(5)
    if mid: fw = [C((-0.95, 0.09 + row * 0.18, -0.36 + k * 0.18), (0.95, 0.09 + row * 0.18, -0.36 + k * 0.18), 0.075 + rnd.random() * 0.02, None, 5 if (row + k) % 2 else 3, 50) for row in range(7) for k in range(5)]
    else: fw = [B((0, 0.63, 0), (1.9, 1.26, 0.88))]
    posts = [B((sx * 1.05, 0.65, sz * 0.42), (0.1, 1.7, 0.1)) for sx in (-1, 1) for sz in (-1, 1)]
    posts.append(B((0, 1.5, 0), (2.4, 0.04, 1.1), rot=rot_x(0.1)))
    part('firewood', *fw); part('firewood_frame', *posts)
    SIG_PREVIEW['firewood'] = [('firewood', (0.5, 0.36, 0.22, 1)), ('firewood_frame', TIMBER)]

    # -- stone trough: a hewn trough with water standing in it (~0.8 m)
    tr = [B((0, 0.1, 0), (1.8, 0.2, 0.7), 0.03), B((0, -0.35, 0), (1.9, 0.7, 0.8))]
    tr += [B((sx * 0.84, 0.4, 0), (0.12, 0.8, 0.7), 0.02) for sx in (-1, 1)] + [B((0, 0.4, sz * 0.29), (1.8, 0.8, 0.12), 0.02) for sz in (-1, 1)]
    part('trough', *tr); part('trough_water', B((0, 0.62, 0), (1.56, 0.02, 0.46)))
    SIG_PREVIEW['trough'] = [('trough', STONE), ('trough_water', (0.08, 0.12, 0.12, 1))]

# ---------------------------------------------------------------- build everything
# the full build, builder by builder in this order (each adds its meshes to MESHES; none reads another's), so a few can
# run alone: --builders a,b (names) builds those, --keep <regexp> exports only the meshes it matches, levels and all,
# into OUT (tools/blender/model.js then appends them); --index <file> writes which meshes each made (alone: runs them
# all and exports nothing; with --builders: those, besides the export)
BUILDERS = [build_head, build_scarf, build_helmet, build_torso, build_vest, build_limbs, build_boot, build_hands,
            build_rifle, build_launcher, build_small_arms, build_primaries,
            build_tank, build_wheels, build_jeep, build_heli, build_jeep_b, build_tank_b, build_heli_b,
            build_props, build_oilfield, build_radar, build_cablecar, build_station, build_fort, build_boat,
            build_signature_levels,
            build_apc, build_apc_b, build_aa, build_aa_b, build_transport, build_transport_b, build_emplacements, build_plane, build_carrier, build_dam, build_plant, build_refinery, build_launchpad, build_airliner, build_turbines, build_telescope, build_freighter, build_airship, build_railway, build_armoured_train, build_port, build_skijump, build_solar, build_castle, build_oilrig, build_excavator, build_yacht, build_balloon, build_howitzer, build_warship, build_hospital_ship, build_landing_craft, build_bomber, build_kiteballoon]
BUILDERS_ARG = argv[argv.index('--builders') + 1] if '--builders' in argv else None
KEEP = argv[argv.index('--keep') + 1] if '--keep' in argv else None
INDEX = argv[argv.index('--index') + 1] if '--index' in argv else None
ONLY = argv[argv.index('--only') + 1] if '--only' in argv else None      # e.g. --only jeep: build just that (preview only, nothing written; --write: its meshes and levels into OUT, for append-meshes.js --replace)
VAR = 'b' if '--b' in argv else ''      # with --only: preview the second team's variant
if ONLY == 'jeep':
    build_wheels(); (build_jeep_b if VAR else build_jeep)()
elif ONLY == 'tank':
    build_wheels(); build_tank()
    if VAR: build_tank_b()
elif ONLY == 'arms':
    build_rifle(); build_launcher(); build_small_arms(); build_primaries()
elif ONLY == 'wheels':   # the jeep's tyre and rim (and the spare's)
    build_wheels()
elif ONLY == 'soldier':   # the primitive soldier (writeSoldierMesh's meshes)
    build_head(); build_scarf(); build_helmet(); build_torso(); build_vest(); build_limbs(); build_boot(); build_hands()
elif ONLY == 'heli':
    build_heli()
    if VAR: build_heli_b()
elif ONLY == 'furniture':
    build_furniture()
elif ONLY == 'nature':
    build_nature()
elif ONLY == 'oil':
    build_oilfield()
elif ONLY == 'radar':
    build_radar()
elif ONLY == 'cable':
    build_cablecar(); build_station()
elif ONLY == 'fort':
    build_fort()
elif ONLY == 'boat':
    build_boat()
elif ONLY == 'signature':
    build_signature_levels()
elif ONLY == 'apc':      # the IFV (--b: the other side's); the tank's running gear only to preview it on
    (build_apc_b if VAR else build_apc)()
    if PREVIEW: build_tank()
elif ONLY == 'aa':       # the mobile AA gun's turret, guns and radar; the tank's hull only to preview it on
    (build_aa_b if VAR else build_aa)()
    if PREVIEW: build_tank()
elif ONLY == 'transport':   # the HC-40 transport helicopter (--b: the other side's)
    (build_transport_b if VAR else build_transport)()
elif ONLY == 'emplace':
    build_emplacements()
elif ONLY == 'plane':    # the transport plane of the round start's pass
    build_plane()
elif ONLY == 'carrier':  # the aircraft carrier and its jet
    build_carrier()
elif ONLY == 'dam':      # the hydro dam's sections and powerhouse
    build_dam()
elif ONLY == 'plant':    # the power station's towers, hall and chimney
    build_plant()
elif ONLY == 'refinery': # the refinery's columns, spheres, tanks, racks, heater and flare
    build_refinery()
elif ONLY == 'skijump':  # the ski jump's inrun and judges' tower
    build_skijump()
elif ONLY == 'howitzer': # the artillery duel's howitzer
    build_howitzer()
elif ONLY == 'warship':  # the archipelago's destroyers
    build_warship()
elif ONLY == 'hospital': # the archipelago's hospital ship
    build_hospital_ship()
elif ONLY == 'lcraft':   # the landing craft
    build_landing_craft()
elif ONLY == 'bomber':   # the heavy bomber
    build_bomber()
elif ONLY == 'kite':     # the observation balloon
    build_kiteballoon()
elif ONLY == 'balloon':  # the hot-air balloon
    build_balloon()
elif ONLY == 'yacht':    # the regatta's racing yacht
    build_yacht()
elif ONLY == 'excavator': # the bucket-wheel excavator
    build_excavator()
elif ONLY == 'oilrig':   # the offshore oil platform
    build_oilrig()
elif ONLY == 'castle':   # the castle on its crag
    build_castle()
elif ONLY == 'solar':    # the solar power tower and a heliostat
    build_solar()
elif ONLY == 'port':     # the container crane
    build_port()
elif ONLY == 'railway':  # the viaduct and its train
    build_railway()
elif ONLY == 'atrain':   # the armoured train on the battlefield's railway
    build_armoured_train()
elif ONLY == 'airship':  # the airship
    build_airship()
elif ONLY == 'freighter': # the freighter run aground
    build_freighter()
elif ONLY == 'telescope': # the radio telescope: pedestal, mount, dish
    build_telescope()
elif ONLY == 'turbine':  # the wind turbine: tower, nacelle, hub, blade, offshore base
    build_turbines()
elif ONLY == 'airliner': # the crashed airliner's pieces
    build_airliner()
elif ONLY == 'launch':   # the launch pad, its tower and swing arm, the rocket and its boosters, a mast, the blockhouse
    build_launchpad()
elif BUILDERS_ARG or INDEX:   # some builders alone (tools/blender/model.js: one mesh rebuilt), or the index of what each makes
    want = BUILDERS_ARG.split(',') if BUILDERS_ARG else [f.__name__ for f in BUILDERS]
    index = {}
    for f in BUILDERS:
        if f.__name__ not in want: continue
        before, t0 = set(MESHES), time.time()
        f()
        index[f.__name__] = {'secs': round(time.time() - t0, 1), 'meshes': sorted(set(MESHES) - before)}
    if INDEX:   # (with --builders: what those builders made, for model.js to merge into the index)
        with open(INDEX, 'w') as fh: json.dump(index, fh, indent=1)
        print(f'index of {len(index)} builders -> {INDEX}')
    if BUILDERS_ARG or not INDEX:
        keep = re.compile(KEEP) if KEEP else None
        for n in [n for n in MESHES if keep and not keep.search(n)]: del MESHES[n]
        if not MESHES: raise SystemExit(f'no mesh matches {KEEP} in {BUILDERS_ARG}')
        export()
else:
    for f in BUILDERS: f()
    export()
# the sets below are previewed on meshes of other sets (the tank's running gear, the gunship's rotor): --write leaves those out
NEW_SETS = {'apc': ('apc',), 'aa': ('aa',), 'transport': ('theli',), 'emplace': ('emp_',)}
if ONLY and '--write' in argv:
    if ONLY in NEW_SETS:
        for n in [n for n in MESHES if not n.startswith(NEW_SETS[ONLY])]: del MESHES[n]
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
    if ONLY == 'arms':       # each weapon assembled, coloured by finish
        SCENE.display.shading.color_type = 'OBJECT'
        sets = {'rifle': [('rifle', (0.05, 0.05, 0.055, 1), None), ('rifle_steel', (0.3, 0.3, 0.29, 1), None), ('rifle_poly', (0.15, 0.15, 0.14, 1), None),
                          ('mag', (0.36, 0.3, 0.2, 1), Matrix.Translation((0, -0.08, -0.068)) @ Matrix.Rotation(0.2, 4, 'X')), ('mag_round', (0.7, 0.55, 0.2, 1), Matrix.Translation((0, -0.08, -0.068)) @ Matrix.Rotation(0.2, 4, 'X'))],
                'gun_carbine': [('gun_carbine', (0.05, 0.05, 0.055, 1), None), ('gun_carbine_steel', (0.3, 0.3, 0.29, 1), None), ('gun_carbine_poly', (0.15, 0.15, 0.14, 1), None),
                          ('gun_carbine_mag' if 'gun_carbine_mag' in MESHES else 'mag', (0.36, 0.3, 0.2, 1), Matrix.Translation((0, -0.08, -0.068)) @ Matrix.Rotation(0.2 if 'gun_carbine_mag' not in MESHES else 0.05, 4, 'X'))],
                'gun_smg': [('gun_smg', (0.05, 0.05, 0.055, 1), None), ('gun_smg_steel', (0.3, 0.3, 0.29, 1), None), ('gun_smg_poly', (0.15, 0.15, 0.14, 1), None),
                          ('gun_smg_mag' if 'gun_smg_mag' in MESHES else 'mag', (0.36, 0.3, 0.2, 1), Matrix.Translation((0, -0.08, -0.068)) @ Matrix.Rotation(0.2 if 'gun_smg_mag' not in MESHES else 0.05, 4, 'X'))],
                'gun_lmg': [('gun_lmg', (0.05, 0.05, 0.055, 1), None), ('gun_lmg_steel', (0.3, 0.3, 0.29, 1), None), ('gun_lmg_poly', (0.15, 0.15, 0.14, 1), None),
                          ('gun_lmg_mag' if 'gun_lmg_mag' in MESHES else 'mag', (0.36, 0.3, 0.2, 1), Matrix.Translation((0, -0.08, -0.068)) @ Matrix.Rotation(0.2 if 'gun_lmg_mag' not in MESHES else 0.05, 4, 'X'))],
                'gun_dmr': [('gun_dmr', (0.05, 0.05, 0.055, 1), None), ('gun_dmr_steel', (0.3, 0.3, 0.29, 1), None), ('gun_dmr_poly', (0.15, 0.15, 0.14, 1), None), ('gun_dmr_scope', (0.1, 0.1, 0.11, 1), None),
                          ('gun_dmr_mag' if 'gun_dmr_mag' in MESHES else 'mag', (0.36, 0.3, 0.2, 1), Matrix.Translation((0, -0.08, -0.068)) @ Matrix.Rotation(0.2 if 'gun_dmr_mag' not in MESHES else 0.05, 4, 'X'))],
                'gun_shotgun': [('gun_shotgun', (0.05, 0.05, 0.055, 1), None), ('gun_shotgun_steel', (0.3, 0.3, 0.29, 1), None), ('gun_shotgun_poly', (0.15, 0.15, 0.14, 1), None),
                          ('gun_shotgun_shells', (0.42, 0.05, 0.04, 1), None), ('gun_shotgun_brass', (0.55, 0.42, 0.16, 1), None)],
                'gun_pistol': [('gun_pistol', (0.05, 0.05, 0.055, 1), None), ('gun_pistol_steel', (0.3, 0.3, 0.29, 1), None), ('gun_pistol_poly', (0.15, 0.15, 0.14, 1), None),
                          ('gun_pistol_mag', (0.36, 0.3, 0.2, 1), Matrix.Translation((0, -0.04, 0.062)) @ Matrix.Rotation(-0.3, 4, 'X'))],
                'attachments': [('att_holo', (0.05, 0.05, 0.055, 1), Matrix.Translation((0.12, 0, 0))), ('att_reflex', (0.05, 0.05, 0.055, 1), Matrix.Translation((0.06, 0, 0))), ('att_scope3', (0.08, 0.08, 0.085, 1), None),
                          ('att_vgrip', (0.15, 0.15, 0.14, 1), Matrix.Translation((-0.06, 0.06, -0.1))), ('att_agrip', (0.15, 0.15, 0.14, 1), Matrix.Translation((-0.12, 0.06, -0.1))), ('att_supp', (0.05, 0.05, 0.055, 1), Matrix.Translation((0, 0.03, -0.25)))],
                'launcher': [('launcher', (0.24, 0.27, 0.19, 1), None), ('launcher_gear', (0.05, 0.05, 0.055, 1), None), ('rocket', (0.27, 0.3, 0.2, 1), Matrix.Translation((0, 0, -0.3))), ('rocket_tip', (0.12, 0.12, 0.12, 1), Matrix.Translation((0, 0, -0.3)))],
                'small': [('knife_blade', (0.5, 0.5, 0.48, 1), None), ('knife_grip', (0.08, 0.08, 0.075, 1), None), ('grenade', (0.24, 0.28, 0.2, 1), Matrix.Translation((0.12, 0, 0.05))), ('grenade_fuze', (0.4, 0.4, 0.38, 1), Matrix.Translation((0.12, 0, 0.05)))]}
        SCENE.render.resolution_x = 1400; SCENE.render.resolution_y = 800
        for tag, items in sets.items():
            whole = []
            for name, col, M in items:
                for o in MESHES[name]:
                    c_ = bpy.data.objects.new(o.name + '_i', o.data); COL.objects.link(c_); c_.matrix_world = M or Matrix.Identity(4); c_.color = col; whole.append(c_)
            pts = [o.matrix_world @ Vector(c_) for o in whole for c_ in o.bound_box]
            lo = Vector((min(q.x for q in pts), min(q.y for q in pts), min(q.z for q in pts))); hi = Vector((max(q.x for q in pts), max(q.y for q in pts), max(q.z for q in pts)))
            c, r = (lo + hi) / 2, (hi - lo).length / 2
            for view, d in (('right', (1.0, 0.25, -0.35)), ('left', (-1.0, 0.3, 0.3)), ('fp', (-0.3, 0.42, 1.0))):     # fp: from behind, above its left side, as the player sees it
                for o in COL.objects: o.hide_render = o not in whole
                d = Vector(d).normalized(); cam.location = c + d * r * (1.8 if view == 'fp' else 2.3)
                f = (c - cam.location).normalized(); rt = f.cross(Vector((0, 1, 0))).normalized(); up = rt.cross(f)
                m = Matrix((rt, up, -f)).transposed().to_4x4(); m.translation = cam.location
                cam.matrix_world = m; cam.data.clip_start = 0.01; cam.data.clip_end = 20
                SCENE.render.filepath = os.path.join(PREVIEW, f'arms_{tag}_{view}.png')
                bpy.ops.render.render(write_still=True)
            for o in whole: bpy.data.objects.remove(o)
        SCENE.display.shading.color_type = 'SINGLE'; SCENE.render.resolution_x = SCENE.render.resolution_y = 512
        groups = {}
    # assembled, coloured previews of the landmark sets (--only radar / cable / oil)
    SETS = {
        'radar': [('radar_tower', (0.5, 0.48, 0.44, 1), None), ('radar_trim', (0.2, 0.2, 0.2, 1), None), ('radome', (0.85, 0.85, 0.83, 1), None),
                  ('radar_mast', (0.3, 0.31, 0.3, 1), Matrix.Translation((14, 0, 0))), ('radar_head', (0.25, 0.25, 0.25, 1), Matrix.Translation((14, 7, 0))),
                  ('radar_antenna', (0.65, 0.66, 0.63, 1), Matrix.Translation((14, 7, 0))), ('radar_aerial', (0.3, 0.3, 0.3, 1), Matrix.Translation((-9, 0, 6)))],
        'fort': [('fort_tower', (0.66, 0.53, 0.38, 1), Matrix.Translation((-9, 0, -9))), ('fort_timber', (0.2, 0.14, 0.09, 1), Matrix.Translation((-9, 0, -9))),
                 ('fort_gate', (0.66, 0.53, 0.38, 1), None), ('fort_gate_timber', (0.2, 0.14, 0.09, 1), None),
                 ('fort_door', (0.32, 0.22, 0.13, 1), Matrix.Translation((-3, 0, 1.2)) @ Matrix.Rotation(-1.45, 4, 'Y')), ('fort_door_iron', (0.1, 0.1, 0.1, 1), Matrix.Translation((-3, 0, 1.2)) @ Matrix.Rotation(-1.45, 4, 'Y')),
                 ('fort_door', (0.32, 0.22, 0.13, 1), Matrix.Translation((3, 0, 1.2)) @ Matrix.Rotation(-1.69, 4, 'Y')), ('fort_door_iron', (0.1, 0.1, 0.1, 1), Matrix.Translation((3, 0, 1.2)) @ Matrix.Rotation(-1.69, 4, 'Y')),
                 ('fort_stairs', (0.55, 0.5, 0.44, 1), Matrix.Translation((8, 0, 0)))],
        'boat': [('boat_hull', (0.19, 0.21, 0.15, 1), None), ('boat_collar', (0.12, 0.12, 0.13, 1), None), ('boat_deck', (0.3, 0.3, 0.3, 1), None),
                 ('boat_console', (0.19, 0.21, 0.15, 1), None), ('boat_glass', (0.1, 0.13, 0.16, 1), None), ('boat_kit', (0.6, 0.6, 0.58, 1), None),
                 ('boat_motor', (0.08, 0.08, 0.09, 1), Matrix.Translation((0.48, 0.55, 4.0))), ('boat_motor', (0.08, 0.08, 0.09, 1), Matrix.Translation((-0.48, 0.55, 4.0)))],
        'station': [('cable_station_base', (0.45, 0.44, 0.42, 1), None), ('cable_station', (0.46, 0.32, 0.2, 1), None), ('cable_station_roof', (0.22, 0.23, 0.24, 1), None),
                    ('cable_station_trim', (0.85, 0.84, 0.8, 1), None), ('cable_station_glass', (0.1, 0.13, 0.16, 1), None)],
        'cable': [('gondola_body', (0.62, 0.05, 0.04, 1), None), ('gondola_band', (0.85, 0.62, 0.05, 1), None), ('gondola_roof', (0.85, 0.85, 0.82, 1), None),
                  ('gondola_dark', (0.15, 0.15, 0.16, 1), None), ('gondola_hanger', (0.15, 0.15, 0.16, 1), None),
                  ('cable_pylon', (0.7, 0.48, 0.08, 1), Matrix.Translation((6, 0, 0)) @ Matrix.Diagonal((1, 9, 1, 1))), ('cable_crosshead', (0.7, 0.48, 0.08, 1), Matrix.Translation((6, 9, 0))),
                  ('cable_sheaves', (0.5, 0.09, 0.07, 1), Matrix.Translation((6, 9, 0))), ('cable_bullwheel_frame', (0.7, 0.48, 0.08, 1), Matrix.Translation((-6, 0, 0))),
                  ('cable_bullwheel', (0.5, 0.09, 0.07, 1), Matrix.Translation((-6, 0, 0))), ('cable_gantry', (0.7, 0.48, 0.08, 1), Matrix.Translation((0, 6, 6)))],
    }
    SETS['plane'] = [('plane_body', (0.3, 0.34, 0.22, 1), None), ('plane_glass', (0.1, 0.13, 0.16, 1), None), ('plane_gear', (0.07, 0.07, 0.07, 1), None),
                     ('plane_bay', (0.12, 0.12, 0.11, 1), None), ('plane_ramp', (0.3, 0.34, 0.22, 1), Matrix.Translation(plane_pt(PLANE_RAMP[0], 30)) @ Matrix.Rotation(PLANE_OPEN[0], 4, 'X')),
                     ('plane_door', (0.3, 0.34, 0.22, 1), Matrix.Translation(plane_pt(PLANE_RAMP[2], 30)) @ Matrix.Rotation(PLANE_OPEN[1], 4, 'X'))] + [('plane_prop', (0.1, 0.1, 0.1, 1), Matrix.Translation(p)) for p in PLANE_PROPS]
    SETS['carrier'] = [('carrier_hull', (0.42, 0.44, 0.46, 1), None), ('carrier_boot', (0.08, 0.08, 0.08, 1), None), ('carrier_deck', (0.17, 0.17, 0.18, 1), None),
                       ('carrier_marks', (0.9, 0.9, 0.88, 1), None), ('carrier_island', (0.45, 0.47, 0.49, 1), None), ('carrier_gear', (0.08, 0.08, 0.09, 1), None),
                       ('carrier_glass', (0.1, 0.13, 0.16, 1), None)] + [(n, c, Matrix.Translation((x, CARRIER_DECK, z)) @ Matrix.Rotation(a, 4, 'Y')) for x, z, a in ((24, -100, 0.8), (24, -82, 0.8), (-20, 60, -0.6))
                       for n, c in (('carrier_jet', (0.5, 0.52, 0.54, 1)), ('carrier_jet_dark', (0.08, 0.08, 0.08, 1)), ('carrier_jet_glass', (0.3, 0.25, 0.1, 1)))]
    # (the dam: a few wall sections, the spillway between them, the powerhouse at the foot; only the top 70 m of the sections, as above ground)
    SETS['dam'] = [(n, c, Matrix.Translation((x, 0, 0))) for x in (-40, -20, 20, 40) for n, c in (('dam_block', (0.62, 0.6, 0.56, 1)), ('dam_crest', (0.62, 0.6, 0.56, 1)), ('dam_road', (0.12, 0.12, 0.12, 1)))] + \
                  [('dam_spill', (0.62, 0.6, 0.56, 1), None), ('dam_gate', (0.2, 0.22, 0.24, 1), None), ('dam_flow', (0.8, 0.86, 0.9, 1), None),
                   ('dam_house', (0.62, 0.6, 0.56, 1), Matrix.Translation((0, -70, 75))), ('dam_house_dark', (0.1, 0.12, 0.14, 1), Matrix.Translation((0, -70, 75)))]
    SETS['plant'] = [(n, c, Matrix.Translation((x, 0, 0))) for x in (-95, -5) for n, c in (('plant_tower', (0.62, 0.6, 0.56, 1)), ('plant_tower_dark', (0.1, 0.1, 0.1, 1)))] + \
                    [(n, c, Matrix.Translation((78, 0, 0))) for n, c in (('plant_hall', (0.55, 0.5, 0.45, 1)), ('plant_hall_dark', (0.1, 0.12, 0.14, 1)), ('plant_hall_gear', (0.2, 0.2, 0.2, 1)))] + \
                    [(n, c, Matrix.Translation((128, 0, -14))) for n, c in (('plant_chimney', (0.85, 0.84, 0.8, 1)), ('plant_bands', (0.7, 0.12, 0.1, 1)), ('plant_chimney_gear', (0.2, 0.2, 0.2, 1)))]
    _r = lambda n, c, x, z, s=1.0: (n, c, Matrix.Translation((x, 0, z)) @ Matrix.Scale(s, 4))
    SETS['refinery'] = [_r('ref_column', (0.62, 0.63, 0.62, 1), -92, -12), _r('ref_column_gear', (0.15, 0.15, 0.15, 1), -92, -12), _r('ref_column', (0.62, 0.63, 0.62, 1), -74, 12, 0.8), _r('ref_column_gear', (0.15, 0.15, 0.15, 1), -74, 12, 0.8),
                        _r('ref_sphere', (0.86, 0.86, 0.82, 1), -12, 26), _r('ref_sphere_legs', (0.25, 0.25, 0.25, 1), -12, 26), _r('ref_sphere', (0.86, 0.86, 0.82, 1), 10, 26), _r('ref_sphere_legs', (0.25, 0.25, 0.25, 1), 10, 26),
                        _r('ref_tank', (0.8, 0.78, 0.72, 1), 82, -20), _r('ref_tank_gear', (0.25, 0.25, 0.25, 1), 82, -20), _r('ref_tank', (0.8, 0.78, 0.72, 1), 82, 22, 0.75), _r('ref_tank_gear', (0.25, 0.25, 0.25, 1), 82, 22, 0.75)] + \
                       [_r(n, c, x, 0) for x in (-40, -20, 0, 20, 40) for n, c in (('ref_rack', (0.36, 0.25, 0.18, 1)), ('ref_pipes', (0.5, 0.5, 0.48, 1)))] + \
                       [_r('ref_heater', (0.55, 0.52, 0.48, 1), -24, -26), _r('ref_flare', (0.6, 0.6, 0.58, 1), -128, -36), _r('ref_flare_bands', (0.7, 0.12, 0.1, 1), -128, -36)]
    SETS['skijump'] = [('sj_inrun', (0.85, 0.86, 0.88, 1), Matrix.Translation((0, 70, 0))), ('sj_dark', (0.1, 0.1, 0.1, 1), Matrix.Translation((0, 70, 0))), ('sj_judges', (0.7, 0.68, 0.64, 1), Matrix.Translation((30, 0, 120))), ('sj_judges_dark', (0.1, 0.1, 0.1, 1), Matrix.Translation((30, 0, 120)))]
    SETS['howitzer'] = [('hz_carriage', (0.33, 0.36, 0.28, 1), None), ('hz_barrel', (0.33, 0.36, 0.28, 1), Matrix.Translation((0, 1.55, 0)) @ Matrix.Rotation(0.55, 4, 'X')), ('hz_dark', (0.1, 0.1, 0.1, 1), None)]
    SETS['warship'] = [('ws_hull', (0.42, 0.45, 0.48, 1), None), ('ws_boot', (0.35, 0.12, 0.1, 1), None), ('ws_super', (0.5, 0.53, 0.56, 1), None), ('ws_dark', (0.08, 0.09, 0.1, 1), None), ('ws_turret', (0.5, 0.53, 0.56, 1), Matrix.Translation((0, 7.6, -36))), ('ws_barrel', (0.45, 0.48, 0.5, 1), Matrix.Translation((0, 9.1, -37.6)) @ Matrix.Rotation(0.2, 4, 'X')), ('ws_turret', (0.5, 0.53, 0.56, 1), Matrix.Translation((0, 5.6, 47)) @ Matrix.Rotation(math.pi, 4, 'Y'))]
    SETS['hospital'] = [(n, c, None) for n, c in (('hs_hull', (0.88, 0.88, 0.85, 1)), ('hs_boot', (0.45, 0.12, 0.08, 1)), ('hs_band', (0.08, 0.36, 0.2, 1)), ('hs_deck', (0.36, 0.4, 0.38, 1)),
                                                  ('hs_house', (0.9, 0.9, 0.87, 1)), ('hs_rail', (0.9, 0.9, 0.87, 1)), ('hs_dark', (0.08, 0.08, 0.09, 1)), ('hs_red', (0.72, 0.06, 0.05, 1)),
                                                  ('hs_boats', (0.95, 0.5, 0.08, 1)), ('hs_heli', (0.3, 0.32, 0.31, 1)), ('hs_mark', (0.95, 0.95, 0.93, 1)))]
    SETS['bomber'] = [('bb_body', (0.36, 0.42, 0.5, 1), None), ('bb_mark', (0.85, 0.85, 0.3, 1), None), ('bb_glass', (0.12, 0.16, 0.2, 1), None), ('bb_dark', (0.07, 0.07, 0.07, 1), None)] + \
        [('bb_prop', (0.07, 0.07, 0.07, 1), Matrix.Translation(p)) for p in ((-4.6, -0.18, -4.85), (4.6, -0.18, -4.85), (-9.4, 0.19, -4.85), (9.4, 0.19, -4.85))]
    SETS['kite'] = [('kb_envelope', (0.7, 0.68, 0.58, 1), None), ('kb_fins', (0.7, 0.68, 0.58, 1), None), ('kb_band', (0.3, 0.4, 0.6, 1), None), ('kb_rig', (0.1, 0.1, 0.1, 1), None), ('kb_basket', (0.45, 0.32, 0.18, 1), None)]
    SETS['lcraft'] = [('lc_hull', (0.25, 0.3, 0.22, 1), None), ('lc_well', (0.4, 0.3, 0.2, 1), None), ('lc_dark', (0.08, 0.08, 0.08, 1), None), ('lc_ramp', (0.25, 0.3, 0.22, 1), Matrix.Translation((0, -0.35, -4.85)) @ Matrix.Rotation(-(math.pi / 2 + 0.22) * 0.6, 4, 'X'))]
    SETS['balloon'] = [('hb_gore_a', (0.85, 0.12, 0.1, 1), None), ('hb_gore_b', (0.98, 0.85, 0.2, 1), None), ('hb_basket', (0.45, 0.32, 0.18, 1), None), ('hb_dark', (0.12, 0.12, 0.12, 1), None)]
    SETS['yacht'] = [('yt_hull', (0.92, 0.92, 0.9, 1), None), ('yt_gear', (0.4, 0.4, 0.42, 1), None), ('yt_sail', (0.95, 0.95, 0.93, 1), Matrix.Translation((0, 0, -1))), ('yt_spin', (0.85, 0.15, 0.1, 1), None)]
    SETS['excavator'] = [('bx_base', (0.82, 0.55, 0.12, 1), None), ('bx_tracks', (0.12, 0.12, 0.12, 1), None), ('bx_body', (0.82, 0.55, 0.12, 1), None), ('bx_body_dark', (0.1, 0.1, 0.1, 1), None), ('bx_wheel', (0.45, 0.3, 0.2, 1), Matrix.Translation((0, 14, -62)))]
    SETS['oilrig'] = [('or_jacket', (0.8, 0.62, 0.12, 1), None), ('or_steel', (0.55, 0.56, 0.56, 1), None), ('or_white', (0.88, 0.88, 0.86, 1), None), ('or_orange', (0.95, 0.4, 0.05, 1), None), ('or_heli', (0.18, 0.32, 0.2, 1), None), ('or_dark', (0.08, 0.08, 0.08, 1), None)]
    SETS['castle'] = [('ca_stone', (0.62, 0.58, 0.52, 1), None), ('ca_roof', (0.42, 0.2, 0.14, 1), None), ('ca_dark', (0.08, 0.08, 0.08, 1), None), ('ca_base', (0.5, 0.47, 0.42, 1), None)]
    SETS['solar'] = [('cs_tower', (0.78, 0.76, 0.72, 1), None), ('cs_receiver', (0.9, 0.85, 0.7, 1), None), ('cs_dark', (0.1, 0.1, 0.1, 1), None)] + \
                    [('cs_heliostat', (0.5, 0.5, 0.5, 1), Matrix.Translation((x, 0, 30.0))) for x in (-12.0, 0.0, 12.0)]
    SETS['port'] = [('pt_crane', (0.68, 0.18, 0.12, 1), None), ('pt_crane_dark', (0.1, 0.1, 0.1, 1), None)]
    SETS['railway'] = [(n, c, Matrix.Translation((0, 0, z))) for z in (-25, 0, 25) for n, c in (('vd_span', (0.62, 0.57, 0.5, 1)), ('vd_rail', (0.2, 0.18, 0.16, 1)))] + \
                      [('tr_loco', (0.7, 0.2, 0.12, 1), Matrix.Translation((0, 0, -20))), ('tr_loco_dark', (0.08, 0.08, 0.08, 1), Matrix.Translation((0, 0, -20)))] + \
                      [(n, c, Matrix.Translation((0, 0, z))) for z, k in ((-2, 'tr_wagon'), (13.5, 'tr_tanker'), (29, 'tr_wagon')) for n, c in ((k, (0.4, 0.24, 0.16, 1) if k == 'tr_wagon' else (0.12, 0.12, 0.13, 1)), ('tr_under', (0.08, 0.08, 0.08, 1)))]
    SETS['atrain'] = [(n + k, c, Matrix.Translation((0, 0, z)) @ (Matrix.Rotation(math.pi, 4, 'Y') if z > 0 else Matrix.Identity(4))) for z, n in ((-13.5, 'at_wagon'), (0, 'at_loco'), (13.5, 'at_wagon'))
                      for k, c in (('', (0.36, 0.38, 0.3, 1)), ('_dark', (0.1, 0.1, 0.1, 1))) + ((('_deck', (0.3, 0.24, 0.17, 1)),) if n == 'at_wagon' else ())] + \
                     [(n, c, Matrix.Translation((0, 2.75, z)) @ Matrix.Rotation(r, 4, 'Y')) for z, r in ((-13.5 + 3.2, math.pi + 0.5), (13.5 - 3.2, -0.4)) for n, c in (('at_gun', (0.36, 0.38, 0.3, 1)), ('at_gun_dark', (0.1, 0.1, 0.1, 1)))] + \
                     [(n, c, Matrix.Translation((0, 2.35, z)) @ Matrix.Rotation(r, 4, 'Y')) for z, r in ((-13.5 + 4.05, 1.6), (13.5 - 4.05, -1.8)) for n, c in (('at_mg', (0.1, 0.1, 0.1, 1)), ('at_mg_shield', (0.36, 0.38, 0.3, 1)))]
    SETS['airship'] = [(n, c, None) for n, c in (('as_envelope', (0.74, 0.75, 0.77, 1)), ('as_band', (0.2, 0.2, 0.22, 1)), ('as_fins', (0.74, 0.75, 0.77, 1)),
                       ('as_gondola', (0.25, 0.25, 0.26, 1)), ('as_dark', (0.06, 0.06, 0.06, 1)), ('as_pods', (0.3, 0.3, 0.31, 1)))] + \
                      [('as_prop', (0.1, 0.1, 0.1, 1), Matrix.Translation((x, -10.2, 1.6)) @ Matrix.Rotation(0.4, 4, 'Z')) for x in (-7.5, 7.5)]
    SETS['freighter'] = [(n, c, Matrix.Rotation(0.17, 4, 'Z')) for n, c in (('fw_hull', (0.34, 0.2, 0.14, 1)), ('fw_boot', (0.45, 0.12, 0.08, 1)), ('fw_house', (0.85, 0.84, 0.8, 1)),
                                                                               ('fw_dark', (0.08, 0.08, 0.08, 1)), ('fw_deck', (0.4, 0.28, 0.16, 1)))]
    SETS['telescope'] = [('rt_base', (0.66, 0.64, 0.6, 1), Matrix.Identity(4)), ('rt_dark', (0.1, 0.1, 0.1, 1), Matrix.Identity(4)),
                         ('rt_mount', (0.9, 0.9, 0.88, 1), Matrix.Translation((0, 12, 0)) @ Matrix.Rotation(0.6, 4, 'Y')),
                         ('rt_dish', (0.93, 0.93, 0.92, 1), Matrix.Translation((0, 34, 0)) @ Matrix.Rotation(0.6, 4, 'Y') @ Matrix.Rotation(0.6, 4, 'X'))]
    _T = lambda n, c, M: (n, c, M)
    SETS['turbine'] = [_T('wt_tower', (0.9, 0.9, 0.9, 1), Matrix.Translation((0, 14, 0))), _T('wt_nacelle', (0.9, 0.9, 0.9, 1), Matrix.Translation((0, 94, 0))),
                       _T('wt_hub', (0.9, 0.9, 0.9, 1), Matrix.Translation((0, 95.9, -4.2)))] + \
                      [_T('wt_blade', (0.92, 0.92, 0.92, 1), Matrix.Translation((0, 95.9, -4.6)) @ Matrix.Rotation(a, 4, 'Z')) for a in (0.3, 0.3 + 2.094, 0.3 + 4.189)] + \
                      [_T('wt_base', (0.25, 0.25, 0.25, 1), Matrix.Identity(4)), _T('wt_base_yellow', (0.85, 0.7, 0.1, 1), Matrix.Identity(4))]
    W_ = lambda n, c, x, z, yaw=0.0: (n, c, Matrix.Translation((x, -0.6, z)) @ Matrix.Rotation(yaw, 4, 'Y'))
    SETS['airliner'] = [W_(n, c, 0, 1.4) for n, c in (('aw_tail', (0.92, 0.92, 0.9, 1)), ('aw_tail_dark', (0.1, 0.1, 0.1, 1)), ('aw_tail_paint', (0.12, 0.3, 0.55, 1)))] + \
                       [W_(n, c, 12, 0) for n, c in (('aw_aft', (0.92, 0.92, 0.9, 1)), ('aw_aft_dark', (0.1, 0.1, 0.1, 1)), ('aw_aft_paint', (0.12, 0.3, 0.55, 1)))] + \
                       [W_(n, c, 35, -1.2) for n, c in (('aw_fwd', (0.92, 0.92, 0.9, 1)), ('aw_fwd_dark', (0.1, 0.1, 0.1, 1)), ('aw_fwd_paint', (0.12, 0.3, 0.55, 1)))] + \
                       [W_('aw_wing', (0.75, 0.76, 0.78, 1), 26, -3), W_('aw_engine', (0.85, 0.85, 0.84, 1), 45, 8), W_('aw_engine_dark', (0.1, 0.1, 0.1, 1), 45, 8)]
    _L = lambda n, c, x, y, z, M=None: (n, c, Matrix.Translation((x, y, z)) @ (M or Matrix.Identity(4)))
    SETS['launch'] = [_L('lp_pad', (0.66, 0.63, 0.58, 1), 0, 0, 0), _L('lp_pad_dark', (0.15, 0.14, 0.13, 1), 0, 0, 0),
                      _L('lp_tower', (0.62, 0.2, 0.12, 1), 17, 0, 0)] + \
                     [_L('lp_arm', (0.55, 0.55, 0.55, 1), 13.5, LP_FOOT + 1 + y, 0) for y in (55, 38)] + \
                     [_L('lr_body', (0.92, 0.92, 0.9, 1), 0, LP_FOOT + 9, 0), _L('lr_dark', (0.1, 0.1, 0.1, 1), 0, LP_FOOT + 9, 0)] + \
                     [_L(n, c, math.cos(a) * 2.85, LP_FOOT + 10, math.sin(a) * 2.85) for a in (0.785, 2.356, 3.927, 5.498) for n, c in (('lr_booster', (0.92, 0.92, 0.9, 1)), ('lr_booster_dark', (0.1, 0.1, 0.1, 1)))] + \
                     [_L('lp_mast', (0.5, 0.5, 0.5, 1), x, 0, z) for x, z in ((-36, -32), (36, -32), (-36, 32), (36, 32))] + [_L('lp_bunker', (0.66, 0.63, 0.58, 1), 78, 0, 52)]
    if ONLY == 'cable': SETS['cable'] = SETS['cable'] + [(n, c, (M or Matrix.Identity(4)) if False else Matrix.Translation((0, 0, -14)) @ (M or Matrix.Identity(4))) for n, c, M in SETS['station']]
    if ONLY == 'signature':  # each signature prop on its own, coloured by part
        SCENE.display.shading.color_type = 'OBJECT'
        SCENE.render.resolution_x = SCENE.render.resolution_y = 800
        for tag, items in SIG_PREVIEW.items():
            whole = []
            for name, col in items:
                for o in MESHES[name]:
                    c_ = bpy.data.objects.new(o.name + '_i', o.data); COL.objects.link(c_); c_.color = col; whole.append(c_)
            pts = [o.matrix_world @ Vector(c_) for o in whole for c_ in o.bound_box]
            lo = Vector((min(q.x for q in pts), max(0.0, min(q.y for q in pts)), min(q.z for q in pts))); hi = Vector((max(q.x for q in pts), max(q.y for q in pts), max(q.z for q in pts)))
            c, r = (lo + hi) / 2, (hi - lo).length / 2
            if '--lods' in argv:   # the full mesh and its middle and far levels side by side, as export() makes them
                W_ = (hi.x - lo.x) * 1.3
                for k, ratio in enumerate(LOD_RATIO):
                    for name, col in items:
                        obs = MESHES[name]; tris = sum(len(p.vertices) - 2 for o in obs for p in o.data.polygons)
                        src = SIG_LODS[name][k] if tris > 150 else obs
                        for o in src:
                            c_ = bpy.data.objects.new(o.name + '_li', o.data); COL.objects.link(c_); c_.color = col; c_.matrix_world = Matrix.Translation((W_ * (k + 1), 0, 0)); whole.append(c_)
                hi.x += W_ * 2; c, r = (lo + hi) / 2, (hi - lo).length / 2
            for view, d in (('a', (-0.75, 0.35, -1.0)), ('b', (0.9, 0.3, 0.8))):

                for o in COL.objects: o.hide_render = o not in whole
                d = Vector(d).normalized(); cam.location = c + d * r * 2.4
                f = (c - cam.location).normalized(); rt = f.cross(Vector((0, 1, 0))).normalized(); up = rt.cross(f)
                m = Matrix((rt, up, -f)).transposed().to_4x4(); m.translation = cam.location
                cam.matrix_world = m; cam.data.clip_start = 0.02; cam.data.clip_end = 200
                SCENE.render.filepath = os.path.join(PREVIEW, f'sig_{tag}_{view}.png')
                bpy.ops.render.render(write_still=True)
            for o in whole: bpy.data.objects.remove(o)
        SCENE.display.shading.color_type = 'SINGLE'; SCENE.render.resolution_x = SCENE.render.resolution_y = 512
        groups = {}
    if ONLY in SETS:
        SCENE.display.shading.color_type = 'OBJECT'
        whole = []
        for name, col, M in SETS[ONLY]:
            for o in MESHES[name]:
                c_ = bpy.data.objects.new(o.name + '_i', o.data); COL.objects.link(c_); c_.matrix_world = M or Matrix.Identity(4); c_.color = col; whole.append(c_)
        pts = [o.matrix_world @ Vector(c_) for o in whole for c_ in o.bound_box]
        lo = Vector((min(q.x for q in pts), min(q.y for q in pts), min(q.z for q in pts))); hi = Vector((max(q.x for q in pts), max(q.y for q in pts), max(q.z for q in pts)))
        c, r = (lo + hi) / 2, (hi - lo).length / 2
        SCENE.render.resolution_x = SCENE.render.resolution_y = 1100
        views = (('a', (-0.75, 0.4, -1.0), 1.0), ('b', (0.8, 0.3, 0.9), 1.0), ('close', (-0.6, 0.35, -1.0), 0.35))
        if ONLY == 'plane': views = views[:2] + (('under', (0.35, -0.45, 1.0), 0.55),)
        for view, d, k in views:
            for o in COL.objects: o.hide_render = o not in whole
            d = Vector(d).normalized(); cc = Vector((0, -1, 7)) if view == 'under' else c if view != 'close' or ONLY in ('boat', 'lcraft') else Vector((0, 2.2, 0)) if ONLY == 'cable' else Vector((0, 15, 0))
            cam.location = cc + d * r * 2.3 * k
            f = (cc - cam.location).normalized(); rt = f.cross(Vector((0, 1, 0))).normalized(); up = rt.cross(f)
            m = Matrix((rt, up, -f)).transposed().to_4x4(); m.translation = cam.location
            cam.matrix_world = m; cam.data.clip_start = 0.05; cam.data.clip_end = max(300, r * 8)
            SCENE.render.filepath = os.path.join(PREVIEW, f'{ONLY}_set_{view}.png')
            bpy.ops.render.render(write_still=True)
        for o in whole: bpy.data.objects.remove(o)
        SCENE.display.shading.color_type = 'SINGLE'; SCENE.render.resolution_x = SCENE.render.resolution_y = 512
        groups = {}
    if ONLY in NEW_SETS:     # the new vehicles and emplacements assembled, coloured by part, as the game will place them
        SCENE.display.shading.color_type = 'OBJECT'
        paint, dark, glass, lamp, wheel = (0.3, 0.34, 0.22, 1), (0.07, 0.07, 0.07, 1), (0.16, 0.22, 0.27, 1), (0.95, 0.9, 0.7, 1), (0.16, 0.17, 0.13, 1)
        P = VAR and (ONLY + 'b' if ONLY != 'transport' else 'thelib') or ('theli' if ONLY == 'transport' else ONLY)
        items, I4 = [], Matrix.Identity(4)
        def add(n, col, M=None): items.append((n, col, M or I4))
        def tank_gear(x, wheels):   # road wheels (wheels: [(z, y, dia)]), idler, sprocket and straight track runs, as the game lays them
            for sx in (-1, 1):
                flip = Matrix.Rotation(sx * math.pi / 2, 4, 'Y')
                for z, y, dia, nm in wheels:
                    Mw = Matrix.Translation((sx * x, y, z)) @ flip @ Matrix.Diagonal((dia, dia, 0.5, 1))
                    add(nm, wheel if nm != 'tank_sprocket' else (0.16, 0.16, 0.15, 1), Mw)
                    if nm != 'tank_sprocket': add('tank_tyre', dark, Mw)
        if ONLY == 'apc':
            for n, col in (('_hull', paint), ('_hull_gear', dark), ('_lamps', lamp)): add(P + n, col)
            TM = Matrix.Translation((0, 1.75, -0.7)) @ Matrix.Rotation(0.4, 4, 'Y')
            add(P + '_turret', paint, TM); add(P + '_turret_gear', dark, TM); add(P + '_gun', dark, TM @ Matrix.Translation((0, 0.35, -0.8)) @ Matrix.Rotation(0.08, 4, 'X'))
            tank_gear(1.35, [(-2.1 + i * 0.84, 0.36, 0.62, 'tank_wheel') for i in range(6)] + [(-2.7, 0.62, 0.6, 'tank_wheel'), (2.7, 0.62, 0.6, 'tank_sprocket')])
            for sx in (-1, 1):
                for i in range(29): add('tank_link', (0.1, 0.1, 0.09, 1), Matrix.Translation((sx * 1.35, 0.02, -2.2 + i * 0.158)))
                for i in range(35): add('tank_link', (0.1, 0.1, 0.09, 1), Matrix.Translation((sx * 1.35, 0.94, -2.7 + i * 0.158)) @ Matrix.Rotation(math.pi, 4, 'Z'))
            views = (('front', (-0.75, 0.4, -1.0), (0, 1.2, 0), 4.0), ('rear', (0.8, 0.45, 1.0), (0, 1.2, 0), 4.0), ('side', (-1.0, 0.1, 0.02), (0, 1.1, 0), 3.8), ('top', (-0.2, 1.0, 0.35), (0, 1.3, 0.2), 3.8), ('nose', (-0.8, 0.3, -1.0), (0, 1.0, -2.4), 1.5))
        elif ONLY == 'aa':
            for n, col in (('tank_hull', paint), ('tank_hull_gear', dark), ('tank_hull_stow', (0.4, 0.36, 0.25, 1)), ('tank_lamps', lamp)): add(n, col)
            TM = Matrix.Translation((0, 1.48, -0.1)) @ Matrix.Rotation(0.4, 4, 'Y')
            add(P + '_turret', paint, TM); add(P + '_turret_gear', dark, TM); add(P + '_gun', dark, TM @ Matrix.Translation((0, 0.6, -0.3)) @ Matrix.Rotation(0.45, 4, 'X'))
            add(P + '_radar', (0.22, 0.24, 0.2, 1), TM @ Matrix.Translation((0, 1.35, 1.0)) @ Matrix.Rotation(0.8, 4, 'Y'))
            tank_gear(1.45, [(-2.45 + k * 0.82, 0.38, 0.66, 'tank_wheel') for k in range(7)] + [(-3.0, 0.66, 0.6, 'tank_wheel'), (3.0, 0.7, 0.68, 'tank_sprocket')])
            for sx in (-1, 1):
                for i in range(38): add('tank_link', (0.1, 0.1, 0.09, 1), Matrix.Translation((sx * 1.45, 0.02, -2.9 + i * 0.158)))
                for i in range(38): add('tank_link', (0.1, 0.1, 0.09, 1), Matrix.Translation((sx * 1.45, 1.04, -2.9 + i * 0.158)) @ Matrix.Rotation(math.pi, 4, 'Z'))
            views = (('front', (-0.75, 0.4, -1.0), (0, 1.5, 0), 4.4), ('rear', (0.8, 0.45, 1.0), (0, 1.5, 0), 4.4), ('side', (-1.0, 0.1, 0.02), (0, 1.4, 0), 4.2), ('top', (-0.2, 1.0, 0.35), (0, 1.6, 0.2), 4.2),
                     ('turret', (-0.6, 0.45, -1.0), (0, 2.3, -0.4), 2.2))
        elif ONLY == 'transport':
            for n, col in (('_body', paint), ('_gear', dark), ('_glass', glass), ('_cabin', (0.13, 0.13, 0.12, 1))): add(P + n, col)
            RAMP_ANG = float(os.environ.get('HC_RAMP', '0.5'))   # (0.5 down on the ground, 0 level, -0.65 shut)
            RM = Matrix.Translation(HC_RAMP) @ Matrix.Rotation(RAMP_ANG, 4, 'X')
            add(P + '_ramp', paint, RM); add(P + '_ramp_gear', dark, RM)
            for k, H in enumerate((HC_HUB_F, HC_HUB_R)):
                HM = Matrix.Translation(H)
                add('theli_hub', dark, HM)
                for i in range(3): add('theli_blade', dark, HM @ Matrix.Rotation((0.3 if k else 0.82) + i * math.tau / 3, 4, 'Y') @ Matrix.Rotation(0.04, 4, 'X'))
            views = (('front', (-0.75, 0.35, -1.0), (0, 2.0, 0), 9.0), ('rear', (0.8, 0.45, 1.0), (0, 2.0, 0.5), 9.0), ('side', (-1.0, 0.08, 0.02), (0, 2.2, 0.2), 10.0),
                     ('door', (1.0, 0.2, -0.3), (1.2, 1.8, -3.9), 2.6), ('nose', (-0.6, 0.3, -1.0), (0, 1.8, -6.0), 3.0), ('ramp', (0.3, 0.25, 1.0), (0, 1.6, 5.2), 3.6), ('top', (-0.3, 1.0, 0.3), (0, 2.6, 0.3), 9.5))
        else:
            sand = (0.52, 0.46, 0.32, 1)
            add('emp_bags', sand); add('emp_hmg_tripod', dark); add('emp_hmg_gun', (0.12, 0.12, 0.12, 1), Matrix.Translation((0, 1.0, 0)) @ Matrix.Rotation(0.35, 4, 'Y') @ Matrix.Rotation(0.06, 4, 'X'))
            add('emp_tow_tripod', dark, Matrix.Translation((3.2, 0, 0)))
            add('emp_tow', (0.24, 0.27, 0.19, 1), Matrix.Translation((3.2, 1.05, 0)) @ Matrix.Rotation(-0.3, 4, 'Y') @ Matrix.Rotation(0.05, 4, 'X'))
            views = (('front', (-0.75, 0.5, -1.0), (1.6, 0.5, 0), 3.4), ('rear', (0.6, 0.6, 1.0), (1.6, 0.5, 0), 3.4), ('hmg', (-0.8, 0.35, -1.0), (0, 0.9, 0), 0.9), ('tow', (-0.8, 0.35, -0.8), (3.2, 0.9, 0), 0.9))
        whole = []
        for name, col, M in items:
            if name not in MESHES: continue
            for o in MESHES[name]:
                c_ = bpy.data.objects.new(o.name + '_i', o.data); COL.objects.link(c_); c_.matrix_world = M; c_.color = col; whole.append(c_)
        for name in sorted({n for n, _, _ in items if n.startswith(NEW_SETS[ONLY])}):
            print(f'  {name:20s} {sum(len(p.vertices) - 2 for o in MESHES[name] for p in o.data.polygons):6d} tris')
        SCENE.render.resolution_x = SCENE.render.resolution_y = 1100
        for tag, d, c, r in views:
            for o in COL.objects: o.hide_render = o not in whole
            c = Vector(c); d = Vector(d).normalized()
            cam.location = c + d * r * 2.6
            f = (c - cam.location).normalized(); rt = f.cross(Vector((0, 1, 0))).normalized(); up = rt.cross(f)
            m = Matrix((rt, up, -f)).transposed().to_4x4(); m.translation = cam.location
            cam.matrix_world = m; cam.data.clip_start = 0.05; cam.data.clip_end = 200
            SCENE.render.filepath = os.path.join(PREVIEW, f'{P}_whole_{tag}.png')
            bpy.ops.render.render(write_still=True)
        for o in whole: bpy.data.objects.remove(o)
        SCENE.display.shading.color_type = 'SINGLE'; SCENE.render.resolution_x = SCENE.render.resolution_y = 512
        groups = {}
    HV = 'helib' if (ONLY == 'heli' and VAR) else 'heli'
    if ONLY != 'jeep' and ONLY != 'tank' and ONLY not in NEW_SETS and 'heli_gear' in MESHES:       # the whole helicopter, coloured by part
        SCENE.display.shading.color_type = 'OBJECT'
        whole = []
        def hinst(name, M, col):
            for o in MESHES[name]:
                c = bpy.data.objects.new(o.name + '_i', o.data); COL.objects.link(c); c.matrix_world = M; c.color = col; whole.append(c)
        I4 = Matrix.Identity(4); dark = (0.07, 0.07, 0.07, 1)
        hinst(HV + '_body', I4, (0.3, 0.34, 0.22, 1)); hinst(HV + '_gear', I4, dark); hinst(HV + '_glass', I4, (0.16, 0.22, 0.27, 1))
        HM = Matrix.Translation((0, 3.32, 0.2)); hinst(HV + '_hub', HM, dark)
        nb_ = 4 if HV == 'heli' else 5
        for i in range(nb_): hinst('heli_blade', HM @ Matrix.Rotation(0.4 + i * math.tau / nb_, 4, 'Y'), dark)
        hinst(HV + '_trotor', Matrix.Translation((0.25, 3.0, 6.3)) @ Matrix.Rotation(0.5, 4, 'X'), dark)
        hinst(HV + '_gun', Matrix.Translation((0, 0.8, -3.2)) @ Matrix.Rotation(-0.2, 4, 'X'), dark)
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
    TV = 'tankb' if (ONLY == 'tank' and VAR) else 'tank'
    if ONLY != 'jeep' and ONLY != 'heli' and ONLY not in NEW_SETS and 'tank_hull' in MESHES:       # the whole tank, coloured by part, turret trained off to one side
        SCENE.display.shading.color_type = 'OBJECT'
        paint, dark, canvas, can = (0.3, 0.34, 0.22, 1), (0.07, 0.07, 0.07, 1), (0.4, 0.36, 0.25, 1), (0.2, 0.24, 0.15, 1)
        whole = []
        def tinst(name, M, col):
            for o in MESHES[name]:
                c = bpy.data.objects.new(o.name + '_i', o.data); COL.objects.link(c); c.matrix_world = M; c.color = col; whole.append(c)
        I4 = Matrix.Identity(4)
        for n, col in ((TV + '_hull', paint), (TV + '_hull_gear', dark), (TV + '_hull_stow', canvas), (TV + '_lamps', (0.95, 0.9, 0.7, 1)), (TV + '_tail', (0.8, 0.1, 0.08, 1))): tinst(n, I4, col)
        TM = Matrix.Translation((0, 1.48, -0.1)) @ Matrix.Rotation(0.35, 4, 'Y')
        for n, col in ((TV + '_turret', paint), (TV + '_turret_gear', dark), (TV + '_stow', canvas), (TV + '_cans', can)): tinst(n, TM, col)
        GM = TM @ Matrix.Translation((0, 0.4, -1.6))
        tinst(TV + '_mantlet', GM, paint); tinst(TV + '_barrel', GM, paint)
        for sx in (-1, 1):
            flip = Matrix.Rotation(sx * math.pi / 2, 4, 'Y')
            for k in range(7 if TV == 'tank' else 6):
                Mw = Matrix.Translation((sx * 1.45, 0.38, -2.45 + k * 0.82) if TV == 'tank' else (sx * 1.45, 0.42, -2.35 + k * 0.92)) @ flip
                dia = 0.66 if TV == 'tank' else 0.78
                tinst(TV + '_wheel', Mw @ Matrix.Diagonal((dia, dia, 0.5, 1)), (0.16, 0.17, 0.13, 1)); tinst('tank_tyre', Mw @ Matrix.Diagonal((dia, dia, 0.5, 1)), dark)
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
    JV = 'jeepb' if (ONLY == 'jeep' and VAR) else 'jeep'
    if ONLY != 'tank' and ONLY != 'heli' and JV + '_body' in MESHES:       # the whole vehicle, coloured by part, with its wheels on, from several sides
        SCENE.display.shading.color_type = 'OBJECT'
        tint = {JV + '_body': (0.3, 0.34, 0.22, 1), JV + '_chassis': (0.06, 0.06, 0.06, 1), JV + '_seats': (0.4, 0.36, 0.25, 1), JV + '_glass': (0.25, 0.35, 0.42, 1), JV + '_kit': (0.2, 0.24, 0.15, 1),
                JV + '_lamps': (0.95, 0.9, 0.7, 1), JV + '_tail': (0.8, 0.1, 0.08, 1), 'jeep_swheel': (0.05, 0.05, 0.05, 1), JV + '_mg': (0.08, 0.08, 0.09, 1), JV + '_mgbox': (0.2, 0.24, 0.15, 1), 'jeep_mgshield': (0.3, 0.34, 0.22, 1)}
        whole = []
        def inst(name, M):
            for o in MESHES[name]:
                c = bpy.data.objects.new(o.name + '_i', o.data); COL.objects.link(c); c.matrix_world = M; c.color = tint.get(name, (0.07, 0.07, 0.07, 1) if name == 'tyre' else (0.2, 0.22, 0.17, 1)); whole.append(c)
        for n in tint:
            if n in ('jeep_swheel', 'jeep_mgshield') or n.endswith(('_mg', '_mgbox')): continue
            if n not in MESHES: continue
            inst(n, Matrix.Identity(4))
        if 'jeep_swheel' in MESHES: inst('jeep_swheel', Matrix.Translation((-0.45, 1.55, -0.45)) @ Matrix.Rotation(-0.9, 4, 'X'))
        for n in (JV + '_mg', JV + '_mgbox') + (('jeep_mgshield',) if JV == 'jeep' else ()): inst(n, Matrix.Translation((0, 2.3, 0.25)))
        for sx in (-1, 1):
            for z in (-1.38, 1.35):
                Mw = Matrix.Translation((sx * 0.98, 0.43, z)) @ Matrix.Rotation(sx * math.pi / 2, 4, 'Y')
                inst('tyre', Mw @ Matrix.Diagonal((0.86, 0.86, 0.34, 1))); inst('hub', Mw @ Matrix.Diagonal((0.516, 0.516, 0.333, 1)))
        inst('tyre', (Matrix.Translation((0, 1.45, 2.22)) if JV == 'jeep' else Matrix.Translation((0, 1.4, -1.5)) @ Matrix.Rotation(math.pi / 2 - 0.25, 4, 'X')) @ Matrix.Diagonal((0.8, 0.8, 0.28, 1)))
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
