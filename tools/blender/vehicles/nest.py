"""The emplaced weapons at full detail: the originals the game's HMG nest and TOW launcher are baked from, for both sides. The
designs are build_emplacements' in build_models.py: a horseshoe of three courses of sandbags open to the rear round a heavy
machine gun's tripod, and a missile launcher on a tripod of its own. The gun isn't here: each side's jeep gun stands on the
tripod (jp_gun, jpb_gun), on the jeeps' sheet, which every map has. The game's fixed points (writeSheetNest in public/js/models.js,
VDEF[8] and [9] in shared/vehicles.js): -Z forward, the ground y 0, the guns' pivots, the bags' top 0.75, the launcher's
tube from z -0.9 to 0.6 at y 0.12, its grips where the gunner's hands are (0.16, 0.02, 0.4). A small sheet: 1024."""
import math, sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *
from air import L, lay, rod, rrect
import kit, jeep
from jeep import UP, FWD, OUT, AFT, lens

LIT, MAIN = {}, ('nest', 'stand')
MG, TOW = (0, 1.0, 0), (0, 1.05, 0)   # the pivots in writeNewVehicle
JOINTS = {'nest': (0, 0, 0), 'stand': (0, 0, 0), 'tow': TOW}
SETS = [{'nest': (0, 0, 0)}, {'stand': (0, 0, 0), 'tow': TOW}]   # what's seen together (faults.py)
DENS, SETTLE, CAMO, CAPS = {'tow': 1.15, 'burlap': 0.75}, (0.03, 0.05, 0.16), 'vael', 0.05
VIEWS = dict(nest=((2.3, 2.2, 3.0), (0, 0.55, 0), 45), nestf=((-2.2, 1.7, -3.2), (0, 0.55, 0), 45), tow=((2.0, 1.75, -2.4), (0, 0.75, 0), 45), towr=((-1.7, 1.8, 1.8), (0, 0.85, 0), 45))

# ---- the sandbags -----------------------------------------------------------------------------------------------------------------
def bag(l=0.5, w=0.3, h=0.262, seed=0):
    """a filled sack along x about its middle: slumped flat below, its ends sewn and folded"""
    n = 40 if hi() else L(8, 6, 4); X = [math.sin(math.pi * (i / 30 - 0.5)) for i in range(31)] if hi() else L((-1, -0.62, 0.62, 1), (-0.98, 0, 0.98), ()); v, f = [], []
    for x in X:
        e = (1 - min(1.0, abs(x)) ** 5) ** 0.42 if hi() else {1: 0.45, 0.62: 0.98, 0.98: 0.58, 0: 1.04}[abs(x)]
        for j in range(n):
            a = (j + (0 if hi() else 0.5)) / n * math.tau; c, s = math.cos(a), math.sin(a); q = 0.62; z = math.copysign(abs(c) ** q, c) * w / 2 * (0.5 + 0.5 * e); y = math.copysign(abs(s) ** (q if s > 0 else 0.45), s) * h / 2 * (0.16 + 0.84 * e)
            p = Vector((x * l / 2, y, z))
            if hi():
                k = Vector((p.x * 5 + seed * 7.1, p.y * 6, p.z * 6 + seed)); d = noise.noise(k) * 0.026 + noise.noise(k * 2.7) * 0.012 + noise.noise(Vector((k.x * 9, k.y * 3, k.z * 3))) * 0.0035; fold = math.sin(a * 9 + seed + 3 * noise.noise(k)) * 0.011 * max(0.0, abs(x) - 0.45) / 0.55
                p += Vector((0, s, c * 0.8)) * (d + fold); p.y += 0.012 * noise.noise(Vector((p.x * 3, seed, 1)))
            v.append(p[:])
    m = len(X); f = [(i * n + j, (i + 1) * n + j, (i + 1) * n + (j + 1) % n, i * n + (j + 1) % n) for i in range(m - 1) for j in range(n)] + [tuple(range(n)), tuple(range((m - 1) * n, m * n))]
    bm = bmesh.new(); vs = [bm.verts.new(p) for p in v]; [bm.faces.new([vs[i] for i in q]) for q in f]; bmesh.ops.recalc_face_normals(bm, faces=bm.faces); put_bm('burlap', bm)
    if hi():   # the seam along its top and the sewn mouth: a flat ear at one end
        k = lambda x: 0.5 * h * (0.16 + 0.84 * (1 - abs(x) ** 5) ** 0.42)
        sweep('burlap', [(x * l / 2, k(x) + 0.0035 + noise.noise(Vector((x * l / 2 * 5 + seed * 7.1, k(x) * 6, 0.05 + seed))) * 0.02, 0.045 + 0.01 * math.sin(x * 4 + seed)) for x in [i / 14 * 0.92 for i in range(-14, 15)]], [(0.008, -0.004), (0.006, 0.004), (-0.006, 0.004), (-0.008, -0.004)], up=UP)
        E = [(l / 2 - 0.012, 0.03 * math.sin(i * 1.3 + seed) * 0.4, -w * 0.26 + w * 0.52 * i / 14) for i in range(15)]; P = [(x + d, y - d * 0.5 + 0.004 * math.sin(i * 1.9 + d * 60), z) for d in (0.0, 0.02, 0.042) for i, (x, y, z) in enumerate(E)]
        F = [(a * 15 + i, a * 15 + i + 1, (a + 1) * 15 + i + 1, (a + 1) * 15 + i) for a in (0, 1) for i in range(14)]; put('burlap', P + [(x, y - 0.004, z) for x, y, z in P], F + [tuple(q + 45 for q in g[::-1]) for g in F])
        for i in range(7): a, b = E[i * 2], E[i * 2 + 1]; tube('cordage', [(a[0] + 0.016, a[1] + 0.001, a[2]), (b[0] + 0.02, b[1] + 0.002, b[2])], 0.0016, 0.01, 6)
RAD, SPAN = 1.15, math.radians(270)
def wall():
    r = random.Random(31); T, J = [], []
    for k in range(3):
        R_ = RAD - k * 0.04; n = 11 - (k == 2); sp = SPAN * (1 - k * 0.03); y = 0.128 + k * 0.243
        for i in range(n + (1 if k == 1 else 0)):
            m = n + (1 if k == 1 else 0); a = -sp / 2 + sp * (i + 0.5) / m; J.append((k, i % 3, at((R_ * math.sin(a), y, -R_ * math.cos(a)), ry(-a + r.uniform(-0.07, 0.07)) @ rz(r.uniform(-0.03, 0.03)) @ rx(r.uniform(-0.04, 0.04))) @ Matrix.Diagonal((sp * R_ / m / 0.5 * r.uniform(1.0, 1.05), 1, r.uniform(0.96, 1.04), 1)) @ ry(math.pi * (r.random() < 0.5))))
        for s in (-1, 1): a = s * sp / 2; J.append((k, 3, at(((R_ + 0.01) * math.sin(a) + 0.1 * s * math.cos(a), y, -(R_ + 0.01) * math.cos(a) + 0.1 * s * math.sin(a)), ry(-a - s * math.pi / 2 + r.uniform(-0.05, 0.05))) @ Matrix.Diagonal((0.9, 1, 1, 1))))   # (each course closed with a bag laid across)
    if kit.Q == 2:   # far off: the wall in one, a flat to every bag and a half
        for k in range(3):
            R_, y = RAD - k * 0.04, 0.128 + k * 0.243; sp = SPAN * (1 - k * 0.03) + 0.3; N = 9; v = [((R_ + e) * math.sin(a), y + u, -(R_ + e) * math.cos(a)) for a in [-sp / 2 + sp * i / N for i in range(N + 1)] for e, u in ((0.125, -0.12), (0.14, 0.03), (0.09, 0.115), (-0.09, 0.115), (-0.14, 0.03), (-0.125, -0.12))]
            put('burlap', v, [(i * 6 + j + 1, (i + 1) * 6 + j + 1, (i + 1) * 6 + j, i * 6 + j) for i in range(N) for j in range(5)] + [(5, 4, 3, 2, 1, 0), tuple(N * 6 + q for q in range(6))])
        return
    for k, i, M in J: stamp(('bag', k, i), lambda k=k, i=i: bag(seed=k * 5.3 + i * 2.1), M)

# ---- the gun's tripod, its ammunition ------------------------------------------------------------------------------------------------------
def foot(p, a):   # a leg's shoe: a plate with a claw driven into the ground
    with frame(at(p, ry(a))):
        prism('gear', rrect(0.1, 0.13, 0.03), 'y', 0.006, 0.022, 0.004) if hi() else box('gear', (0, 0.012, 0), (0.1, 0.024, 0.13)) if kit.Q == 0 else None
        if hi(): prism('gear', [(-0.02, 0.0), (0.02, 0.0), (0.004, -0.05), (-0.004, -0.05)], 'x', -0.006, 0.006, 0.002, M=at((0, 0.0, 0.05))); cyl('steel', (-0.035, 0.036, 0), (0.035, 0.036, 0), 0.009, None, 16, 0.002); [prism('gear', [(-0.02, 0.02), (0.02, 0.02), (0.012, 0.048), (-0.012, 0.048)], 'x', s * 0.026 - 0.004, s * 0.026 + 0.004, 0.0015) for s in (-1, 1)]
def leg(a, b, r, joint_=0.5):
    """a telescoping leg from the head at a to its foot at b"""
    a, b = Vector(a), Vector(b); m = a.lerp(b, joint_)
    if not hi(): rod('gear', a, b, r * 1.02, L(5, 3, 3)); return
    d = (b - a).normalized(); cyl('gear', a, m, r, None, 22, 0.002); cyl('steel', m - d * 0.03, b, r * 0.74, None, 18, 0.002); lathe('gear', [(r * 1.0, -0.05), (r * 1.3, -0.045), (r * 1.3, 0.0), (r * 0.9, 0.012), (r * 0.76, 0.012)], along(m, d), 26)
    q = m - d * 0.022; x = d.cross(Vector((0, 1, 0))).normalized(); cyl('gear', q, q + x * (r * 2.1), r * 0.36, None, 14, 0.001); bar('gear', [q + x * r * 2.1, q + x * r * 2.1 - d * 0.03, q + x * r * 2.3 - d * 0.075], 0.014, 0.006, 0.01)   # the clamp and its lever
    for i in range(6): p = m + d * (0.05 + i * 0.045); cyl('dark', p - x * r * 0.76, p + x * r * 0.76, 0.0035, None, 8, 0.0)
def tripod():
    lathe('gear', [(0.0, 0.79), (0.06, 0.79), (0.082, 0.8), (0.088, 0.81), (0.088, 0.862), (0.08, 0.872), (0.06, 0.878), (0.054, 0.9), (0.054, 0.918), (0.047, 0.926), (0.033, 0.926), (0.033, 0.86), (0, 0.86)] if hi() else [(0, 0.79), (0.086, 0.8), (0.086, 0.868), (0.054, 0.88), (0.05, 0.93), (0, 0.93)], along((0, 0, 0), UP), 44)
    if hi(): cyl('steel', (0.05, 0.905, 0.0), (0.1, 0.905, 0.0), 0.006, None, 14); ring('steel', (0.112, 0.905, 0), FWD, 0.014, 0.003, 24, 8); [bolt((math.cos(a) * 0.072, 0.874, math.sin(a) * 0.072), UP, 0.006, 'gear') for a in [i / 6 * math.tau for i in range(6)]]   # the pintle's lock
    for p in ((-0.55, 0.0, -0.55), (0.55, 0.0, -0.55), (0.0, 0.0, 0.78)):
        d = Vector((p[0], 0, p[2])).normalized(); leg(d * 0.07 + Vector((0, 0.835, 0)), Vector(p) + Vector((0, 0.03, 0)), 0.0235); foot(p, math.atan2(p[0], p[2]))
        if hi(): [prism('gear', [(-0.03, 0.79), (0.03, 0.79), (0.045, 0.86), (-0.03, 0.868)], 'x', s * 0.026 - 0.0045, s * 0.026 + 0.0045, 0.002, M=along(d * 0.085, d) @ at((0, 0, 0))) for s in (-1, 1)]; cyl('steel', d * 0.09 + d.cross(Vector(UP)) * 0.036 + Vector((0, 0.832, 0)), d * 0.09 - d.cross(Vector(UP)) * 0.036 + Vector((0, 0.832, 0)), 0.0085, None, 14, 0.002)
    q = [Vector((s * 0.07 / 1.414 + (s * 0.55 - s * 0.07 / 1.414) * 0.55, 0.835 - 0.805 * 0.55, -(0.07 / 1.414 + (0.55 - 0.07 / 1.414) * 0.55))) for s in (-1, 1)]; cyl('gear', *q, 0.0135, None, 16) if hi() else rod('gear', *q, 0.015, L(4, 3, 3)) if kit.Q < 2 else None
    if hi(): [lathe('gear', [(0.0265, -0.02), (0.031, -0.018), (0.031, 0.018), (0.0265, 0.02)], along(p, Vector(p) - Vector((0, 0.835, 0))), 24) for p in q]
    for i, x in enumerate((-0.17, 0.0, 0.17)): ammo(at((x, 0.0, -0.76 + 0.03 * (i == 1)), ry((0.08, -0.05, 0.1)[i])), 0.11, 0.19, 0.3, 'olive', '12.7 MM\n100 LINKED')

# ---- the missile launcher: its tripod and traverse, the guidance set beside it ------------------------------------------------------------------------
def stand_():
    lathe('gear', [(0, 0.47), (0.05, 0.47), (0.078, 0.485), (0.082, 0.5), (0.082, 0.57), (0.074, 0.585), (0.052, 0.595), (0.048, 0.62), (0.046, 0.9), (0.07, 0.912), (0.112, 0.922), (0.12, 0.935), (0.12, 0.972), (0.112, 0.982), (0, 0.984)] if hi() else [(0, 0.47), (0.08, 0.49), (0.08, 0.58), (0.047, 0.6), (0.047, 0.9), (0.118, 0.925), (0.118, 0.982), (0, 0.982)], along((0, 0, 0), UP), 52)
    if hi():
        for i in range(40): a = i / 40 * math.tau; box('dark', (math.cos(a) * 0.1195, 0.953, math.sin(a) * 0.1195), (0.003, 0.024, 0.004), 0.0, ry(-a))
        ring('gear', (0, 0.75, 0), UP, 0.049, 0.005, 36, 8); tube('gear', [(0.045, 0.7, 0.0), (0.09, 0.7, 0.0), (0.1, 0.62, 0.0)], 0.0065, 0.02, 12)
    box('gear', (0.118, 0.86, 0.03), (0.075, 0.1, 0.075), 0.01)   # the traverse's lock
    if hi(): cyl('gear', (0.155, 0.86, 0.03), (0.178, 0.86, 0.03), 0.024, None, 28, 0.003); box('gear', (0.186, 0.86, 0.03), (0.012, 0.012, 0.06), 0.004)
    for a in (math.radians(-130), math.radians(130), 0.0):
        d = Vector((math.sin(a), 0, -math.cos(a))); leg(d * 0.07 + Vector((0, 0.53, 0)), d * 0.65 + Vector((0, 0.03, 0)), 0.026, 0.45); foot(d * 0.65, math.atan2(d.x, d.z))
        if hi(): s = d.cross(Vector(UP)); cyl('steel', d * 0.08 + s * 0.036 + Vector((0, 0.53, 0)), d * 0.08 - s * 0.036 + Vector((0, 0.53, 0)), 0.009, None, 14, 0.002)
        rod('gear', d * 0.045 + Vector((0, 0.72, 0)), d * 0.34 + Vector((0, 0.3, 0)), 0.011, 12 if hi() else 3) if hi() or kit.Q == 0 else None   # its stay
    with frame(at((-0.36, 0, -0.26), ry(0.5))):   # the guidance set: a sealed box, its cable up to the head
        box('olive', (0, 0.14, 0), (0.3, 0.24, 0.42), 0.014); box('olive', (0, 0.272, 0), (0.312, 0.035, 0.432), 0.01)
        if hi():
            for s in (-1, 1): [latch((s * 0.15, 0.25, z), (s, 0, 0), (0, -1, 0), 0.9) for z in (-0.13, 0.13)]; handle((s * 0.05, 0.16, 0.212), (s * -0.05, 0.16, 0.212), AFT, 0.03, 0.006, 'gear') if s > 0 else None
            [box('olive', (x, 0.015, 0), (0.03, 0.03, 0.44), 0.006) for x in (-0.11, 0.11)]; text('stencil', 'GUIDANCE SET\nMISSILE  M 41', lay((-0.151, 0.15, 0), AFT, UP), 0.038); lathe('gear', [(0.026, 0), (0.026, 0.016), (0.02, 0.02), (0.02, 0.034), (0, 0.034)], along((0.08, 0.1, -0.21), FWD), 28)
    C = [(-0.41, 0.1, -0.46), (-0.4, 0.09, -0.58), (-0.24, 0.02, -0.52), (-0.12, 0.05, -0.26), (-0.09, 0.4, -0.08), (-0.08, 0.72, -0.03), (-0.07, 0.93, -0.0)]
    tube('rubber', C, 0.0125, 0.1, 14) if hi() else sweep('rubber', [Vector(p) for p in C[2:]], circ(0.0135, 3)) if kit.Q == 0 else None
def solid(mat, c, s):   # a box no level leaves out
    if hi() or kit.Q < 2: box(mat, c, s); return
    put(mat, [(c[0] + s[0] * a / 2, c[1] + s[1] * b / 2, c[2] + s[2] * d / 2) for a in (-1, 1) for b in (-1, 1) for d in (-1, 1)], [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)])
def tow():
    y = 0.12
    # the launch tube ahead, the missile's own container clamped in behind it
    if hi():
        lathe('paint', [(0.0905, -0.9), (0.1, -0.9), (0.113, -0.892), (0.113, -0.856), (0.103, -0.848), (0.0985, -0.84), (0.0985, -0.2), (0.108, -0.194), (0.108, -0.14)], along((0, y, 0), AFT), 64); lathe('dark', [(0.0905, -0.9), (0.0895, -0.86), (0.0895, -0.72), (0, -0.72)], along((0, y, 0), AFT), 48)
        lathe('olive', [(0.108, -0.14), (0.108, -0.09), (0.1, -0.082), (0.0995, 0.5), (0.108, 0.508), (0.119, 0.52), (0.119, 0.592), (0.112, 0.6), (0.099, 0.6), (0.096, 0.57)], along((0, y, 0), AFT), 64); lathe('gear', [(0.0965, 0.572), (0.07, 0.566), (0.06, 0.574), (0.03, 0.578), (0, 0.578)], along((0, y, 0), AFT), 48)
        for z in (-0.66, -0.45, 0.08, 0.3): ring('paint' if z < -0.14 else 'olive', (0, y, z), AFT, 0.0995, 0.0055, 64, 8)
        for i in range(4): a = i / 4 * math.tau + 0.5; bolt((math.cos(a) * 0.116, y + math.sin(a) * 0.116, 0.555), (math.cos(a), math.sin(a), 0), 0.006, 'gear')
        lathe('yellow', [(0.1003, 0.4), (0.1003, 0.43)], along((0, y, 0), AFT), 64); [text('stencil', 'GUIDED MISSILE\nSURFACE ATTACK', at((s * 0.1006, y, 0.2)) @ ry(s * math.pi / 2), 0.036, 0.0004) for s in (-1, 1)]
        for s in (-1, 1): bar('gear', [(s * 0.05, y + 0.09, -0.19), (s * 0.05, y + 0.122, -0.16), (s * 0.05, y + 0.122, -0.06), (s * 0.05, y + 0.088, -0.03)], 0.018, 0.006, 0.02, up=(1, 0, 0))   # the clamp over the joint
        cyl('gear', (-0.06, y + 0.12, -0.11), (0.06, y + 0.12, -0.11), 0.009, None, 16, 0.002)
        handle((0, y + 0.099, 0.2), (0, y + 0.099, 0.36), UP, 0.05, 0.0085, 'olive')
    else:
        n = 14 if kit.Q == 0 else 8 if kit.Q == 1 else 6; T = L([(0, -0.8), (0.09, -0.8), (0.09, -0.9), (0.113, -0.895), (0.113, -0.855), (0.0985, -0.845), (0.0985, -0.19)], [(0, -0.84), (0.09, -0.9), (0.113, -0.9), (0.1, -0.84), (0.1, -0.14)], [(0, -0.88), (0.105, -0.9), (0.1, -0.14)]); kit.lathe_as('paint', T, along((0, y, 0), AFT), n)
        kit.lathe_as('olive', L([(0.0985, -0.19), (0.108, -0.185), (0.108, -0.09), (0.0995, -0.082), (0.0995, 0.505), (0.119, 0.52), (0.119, 0.6), (0.095, 0.6), (0, 0.575)], [(0.1, -0.14), (0.1, 0.5), (0.119, 0.52), (0.119, 0.6), (0, 0.58)], [(0.1, -0.14), (0.112, 0.6), (0, 0.6)]), along((0, y, 0), AFT), n)
    # the cradle on its trunnion, the traversing head's cheeks
    box('gear', (0, 0.006, -0.08), (0.13, 0.05, 0.46), 0.008); cyl('gear', (-0.105, 0, 0), (0.105, 0, 0), 0.042, None, 32, 0.004)
    for s in (-1, 1): prism('gear', jeep.round_poly([(-0.075, -0.066), (0.075, -0.066), (0.05, 0.03), (0.02, 0.055), (-0.02, 0.055), (-0.05, 0.03)], 0.012), 'x', s * 0.088 - 0.009, s * 0.088 + 0.009, 0.003) if hi() or kit.Q < 1 else None
    box('gear', (0, -0.055, 0), (0.2, 0.024, 0.17), 0.005)
    if hi():
        for s in (-1, 1): bolt((s * 0.105, 0, 0), (s, 0, 0), 0.017, 'gear'); [bolt((s * 0.097, -0.045, z), (s, 0, 0), 0.007, 'gear') for z in (-0.05, 0.05)]
        cyl('gear', (0.03, -0.03, 0.05), (0.03, 0.03, 0.16), 0.02, None, 20)
    # the sight: a box at the left with its window ahead and the eyepiece toward the gunner
    box('paint', (-0.215, 0.075, -0.03), (0.17, 0.21, 0.38), 0.014); box('paint', (-0.215, 0.06, 0.18), (0.13, 0.14, 0.05), 0.01); box('gear', (-0.12, 0.05, -0.03), (0.05, 0.07, 0.16), 0.006)
    if hi():
        prism('gear', rrect(0.15, 0.17, 0.016, -0.215, 0.085), 'z', -0.262, -0.216, 0.004, 2, [rrect(0.118, 0.135, 0.012, -0.215, 0.085)]); box('optic', (-0.215, 0.085, -0.222), (0.12, 0.137, 0.004), 0.0); [box('paint', (-0.215, 0.182, -0.14 + i * 0.045), (0.12, 0.006, 0.014), 0.002) for i in range(6)]
        lathe('gear', [(0.03, 0), (0.03, 0.07), (0.034, 0.074), (0.034, 0.09), (0.03, 0.094), (0.024, 0.094)], along((-0.225, 0.09, 0.2), AFT), 36); lathe('rubber', [(0.026, 0.088), (0.034, 0.09), (0.042, 0.108), (0.048, 0.138), (0.045, 0.139), (0.036, 0.112), (0.02, 0.1)], along((-0.225, 0.09, 0.2), AFT), 40); lathe('optic', [(0.022, 0.094), (0, 0.096)], along((-0.225, 0.09, 0.2), AFT), 24)
        for z in (-0.15, 0.09): bolts([(-0.3003, 0.14, z), (-0.3003, 0.0, z)], (-1, 0, 0), 0.0055, 'gear')
        text('stencil', 'CAUTION\nLASER', lay((-0.3005, 0.075, -0.03), (0, 0, 1), UP), 0.028); tube('rubber', [(-0.17, -0.02, 0.1), (-0.16, -0.06, 0.1), (-0.1, -0.06, 0.06)], 0.009, 0.03, 12)
    else:
        if kit.Q == 2: solid('paint', (-0.2, 0.075, -0.02), (0.2, 0.21, 0.42)); solid('gear', (0, 0.0, -0.03), (0.13, 0.12, 0.3))
        if kit.Q < 2: lens('optic', (-0.215, 0.085, -0.224), (0.12, 0.135, 0.008), 0.0, 1); cyl('rubber', (-0.225, 0.09, 0.2), (-0.225, 0.09, 0.335), 0.036, 0.044, 24)
    # the traverse's arms back to the gunner, a grip up at the end of each
    for s in (-1, 1):
        P = [(s * 0.07, -0.05, 0.06), (s * 0.12, -0.062, 0.2), (s * 0.16, -0.062, 0.34), (s * 0.16, -0.052, 0.4)]
        if hi():
            tube('gear', P[:3] + [(s * 0.16, -0.062, 0.4), (s * 0.16, -0.04, 0.4)], 0.0115, 0.03, 16); lathe('grip', [(0.0115, -0.045), (0.017, -0.04), (0.0185, -0.02), (0.0165, 0.005), (0.0185, 0.03), (0.0175, 0.07), (0.012, 0.082), (0, 0.084)], along((s * 0.16, 0.0, 0.4), UP), 28); [ring('grip', (s * 0.16, -0.03 + i * 0.012, 0.4), UP, 0.0172, 0.0016, 24, 6) for i in range(8)]
            if s > 0: box('red', (0.16, 0.088, 0.392), (0.016, 0.012, 0.02), 0.003)
        elif kit.Q < 2: rod('gear', P[0], P[3], 0.0125, L(4, 3, 3)); rod('grip', (s * 0.16, -0.06, 0.4), (s * 0.16, 0.084, 0.4), 0.0175, L(6, 3, 3))

def parts():
    for name, make in (('nest', lambda: (wall(), tripod())), ('stand', stand_), ('tow', tow)):
        with joint(name): make()
def build(): parts(); return kit.finish()

def dress(P, give=None):
    """paint.py's materials, with the sacks' cloth"""
    if not hasattr(P, 'camp'):
        P.camp = P.surface; P.LIFT.update(nest=0.0, stand=0.0, tow=1.6)
        def surface(t, n):
            if n in ('burlap', 'cordage'):
                big, mid = t.noise(3.1, 4, 0.6), t.noise(14, 5, 0.65); f = t.add(t.mul(t.noise(210, 2, 0.8, t.pos((1, 0.1, 0.1))), 0.5), t.mul(t.noise(210, 2, 0.8, t.pos((0.1, 1, 1))), 0.5)); ao = t.ao(0.07); c = t.mix(big, (0.27, 0.225, 0.145), (0.37, 0.325, 0.225)); c = t.mix(t.mul(t.step(mid, 0.5, 0.72), 0.4), c, (0.2, 0.16, 0.1)); c = t.mix(t.mul(t.step(f, 0.4, 0.62), 0.3), c, (0.15, 0.115, 0.068))
                c = t.mix(t.mul(t.step(ao, 0.95, 0.35), 0.8), c, (0.06, 0.046, 0.03)); c = t.mix(t.mul(t.step(t.height(), 0.3, 0.02), 0.5), c, (0.13, 0.1, 0.066)); c = t.mix(t.mul(t.step(t.up(), 0.5, 1.0), 0.25), c, (0.42, 0.37, 0.27)); return c, 0.0, 0.96, 0.0, t.mul(f, 0.9)
            if n == 'yellow': return P.weather(t, (0.5, 0.33, 0.02), None, 0.6, 0.0, 0.0, wear=0.9)
            if n == 'optic': k = t.mul(t.step(t.noise(9, 5, 0.7), 0.55, 0.8), 0.15); return t.mix(k, (0.03, 0.012, 0.05), (0.2, 0.17, 0.13)), 0.0, 0.08, 0.0, 0.0
            return P.camp(t, n)
        P.surface = surface
    P.dress(give)
def assemble(by, B, aim=(0.35, 0.08), wheels=(), spare=None):
    """the nest where it stands, the launcher four metres to its right (B: the game's axes to Blender's)"""
    X = at((4, 0, 0))
    for j, M in (('nest', Matrix.Identity(4)), ('stand', X), ('tow', X @ at(TOW) @ ry(-aim[0]) @ rx(aim[1]))):
        for o in by.get(j, ()): o.matrix_world = B @ M @ B.inverted()
VIEWS.update({k: (tuple(a + b for a, b in zip(VIEWS[k][0], (4, 0, 0))), tuple(a + b for a, b in zip(VIEWS[k][1], (4, 0, 0))), VIEWS[k][2]) for k in ('tow', 'towr')})

if __name__ == '__main__':
    from air import save
    save(build)
