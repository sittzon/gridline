"""What the landmarks (cable.py, ...) are made of, on the vehicles' kit (../vehicles/kit.py) and its chain (low.py, bake.py, sheet.py,
shots.py): rolled steel, gratings and handrails, boards, dressed stone, and the materials they're painted with. Metres, in the
game's axes. A landmark has no camouflage: all its colour is on the sheet (`paint` None)."""
import sys, os, math
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [p for p in (HERE, os.path.join(HERE, '..', 'vehicles')) if p not in sys.path]
import bpy, bmesh, numpy as np
from mathutils import Vector, Matrix
import kit
from kit import *

UP, DOWN, FWD, AFT, OUT, IN = (0, 1, 0), (0, -1, 0), (0, 0, -1), (0, 0, 1), (1, 0, 0), (-1, 0, 0)
Y_ = rx(-math.pi / 2)   # what's turned round Z stood upright
MX, MZ = Matrix.Diagonal((-1, 1, 1, 1)), Matrix.Diagonal((1, 1, -1, 1))
def L(*v): return v[kit.Q or 0]   # a value by level
def near(): return kit.Q in (None, 0)
def rect(x0, x1, y0, y1): return [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]
def quarters(key, make):   # a quarter (x > 0, z > 0) laid down four times, mirrored
    for M in (Matrix.Identity(4), MX, MZ, MX @ MZ): stamp(key, make, M)
def halves(key, make):
    for M in (Matrix.Identity(4), MX): stamp(key, make, M)
def turns(key, make, n, a0=0.0):   # a sector laid down n times round the upright axis
    for i in range(n): stamp(key, make, ry(a0 + i * math.tau / n))

def faces(mat, v, f, want):
    """faces turned so that they look the way want(a place on them) points"""
    o = []
    for q in f:
        P = [Vector(v[i]) for i in q]; n = sum(((P[i] - P[0]).cross(P[i + 1] - P[0]) for i in range(1, len(P) - 1)), Vector())
        if n.length > 1e-12: o.append(q if n.dot(Vector(want(sum(P, Vector()) / len(P)))) > 0 else q[::-1])
    put(mat, v, o)
def solid(mat, c, s, skip=()):
    """a box the lighter levels keep whatever its size; skip: sides left out ('x-', 'x+', 'y-', ...)"""
    P = [(c[0] + x * s[0] / 2, c[1] + y * s[1] / 2, c[2] + z * s[2] / 2) for x in (-1, 1) for y in (-1, 1) for z in (-1, 1)]
    F = {'x-': (0, 1, 3, 2), 'x+': (4, 6, 7, 5), 'y+': (2, 3, 7, 6), 'z-': (0, 2, 6, 4), 'z+': (1, 5, 7, 3), 'y-': (0, 4, 5, 1)}; put(mat, P, [f for k, f in F.items() if k not in skip])
def grid(mat, us, vs, holes, P, n):
    """a flat wall of cells between the lines us and vs, but for the holes (u0, u1, v0, v1): no corner of one meets another's edge"""
    us, vs = sorted(set(round(u, 5) for u in us)), sorted(set(round(v, 5) for v in vs)); V = [P(u, v) for u in us for v in vs]; m = len(vs); F = []
    for i, (a, b) in enumerate(zip(us, us[1:])):
        for j, (c, d) in enumerate(zip(vs, vs[1:])):
            u, v = (a + b) / 2, (c + d) / 2
            if not any(h[0] < u < h[1] and h[2] < v < h[3] for h in holes): F.append((i * m + j, (i + 1) * m + j, (i + 1) * m + j + 1, i * m + j + 1))
    faces(mat, V, F, lambda _: n)
def arc(mat, prof, a0, a1, n, close=False):
    """a profile [(r, y), ...] turned round the upright axis from a0 to a1 in n steps (0 along +z, positive to +x), its outside on the profile's right
    going up it; close: the profile runs round"""
    m = len(prof); V = [(math.sin(a) * r, y, math.cos(a) * r) for a in [a0 + (a1 - a0) * i / n for i in range(n + 1)] for r, y in prof]; F = []
    for i in range(n):
        for j in range(m if close else m - 1): k = (j + 1) % m; F.append((i * m + j, (i + 1) * m + j, (i + 1) * m + k, i * m + k))
    bm = bmesh.new(); vs = [bm.verts.new(p) for p in V]
    for f in F:
        q = []
        for i in f:
            if all((vs[i].co - w.co).length > 1e-7 for w in q): q.append(vs[i])
        if len(q) > 2: bm.faces.new(q)
    put_bm(mat, bm)

# ---- steel ---------------------------------------------------------------------------------------------------------------------
def rhs(mat, a, b, w, h, up=UP, c=0.008):
    """a hollow section (w across, h along up) from a to b"""
    a, b = Vector(a), Vector(b); l = (b - a).length
    if kit.Q is not None and max(w, h) < LINE_[kit.Q]: return
    M = along(a, b - a, 0, up)
    with frame(M @ Matrix.Translation((0, 0, l / 2))):
        if hi(): box(mat, (0, 0, 0), (w, h, l), c, None, None, 2)
        else: solid(mat, (0, 0, 0), (w, h, l))
LINE_ = (0.0, 0.055, 0.16)
def pipe(mat, a, b, r, n=14):   # a plain round bar, thin or not, down to the level its LINE_ says
    a, b = Vector(a), Vector(b)
    if kit.Q is not None and r * 2 < LINE_[kit.Q]: return
    m = n if hi() else L(max(4, min(8, round(3 + r * 60))), 4, 3); kit.lathe_as(mat, [(0, 0), (r, 0), (r, (b - a).length), (0, (b - a).length)], along(a, b - a), m)
def fillet_weld(pts, w=0.008, mat='yellow'): weld(pts, w, mat)
def nut(p, n, r=0.02, mat='steel', stud=1.6):
    """a stud with its nut and washer, standing on a plate"""
    if kit.Q is not None:
        if kit.Q == 0 and r >= 0.018: stamp('nut0', lambda: kit.lathe_as('m', [(1.0, 0.0), (1.0, 1.1), (0, 1.4)], None, 6), along(p, n) @ Matrix.Scale(r, 4), {'m': mat})
        return
    def make():
        lathe('m', [(1.55, -0.1), (1.55, 0.18), (1.45, 0.26), (0.9, 0.26)], None, 20); lathe('m', [(1.0, 0.2), (1.0, 1.08), (0.88, 1.22), (0.5, 1.22)], None, 6)
        lathe('m', [(0.52, 0.9), (0.52, 1.2 + stud * 0.5), (0.44, 1.3 + stud * 0.5), (0, 1.3 + stud * 0.5)], None, 12)
    stamp(('nut', stud), make, along(p, n, R.random() * 6.28) @ Matrix.Scale(r, 4), {'m': mat})
def grating(mat, x0, x1, z0, z1, y, bars=0.034, h=0.03):
    """an open floor grating: bearing bars across, a frame round it. The levels have a slab, its bars baked"""
    if not hi():
        with stand(): solid(mat, ((x0 + x1) / 2, y - h / 2, (z0 + z1) / 2), (x1 - x0, h, z1 - z0))
        return
    box('dark', ((x0 + x1) / 2, y - h * 0.75, (z0 + z1) / 2), (x1 - x0 - 0.01, h * 0.3, z1 - z0 - 0.01), 0.0)
    for z in (z0 + 0.008, z1 - 0.008): box(mat, ((x0 + x1) / 2, y - h / 2, z), (x1 - x0, h, 0.012), 0.002)
    n = max(2, round((x1 - x0) / bars)); [box(mat, (x0 + (x1 - x0) * i / n, y - h / 2, (z0 + z1) / 2), (0.006, h, z1 - z0 - 0.01), 0.0) for i in range(n + 1)]
    m = max(2, round((z1 - z0) / 0.1)); [box(mat, ((x0 + x1) / 2, y - 0.006, z0 + (z1 - z0) * (i + 0.5) / m), (x1 - x0, 0.008, 0.007), 0.0) for i in range(m)]
def rail(mat, a, b, h=1.0, posts=5, r=0.021, mid=True, toe=0.1, n=None, ends=(1, 1)):
    """a handrail along a catwalk's edge from a to b (at the deck): stanchions, two rails, a toe board"""
    a, b = Vector(a), Vector(b); u = Vector((0, h, 0))
    for i in range(posts):
        if (i == 0 and not ends[0]) or (i == posts - 1 and not ends[1]): continue
        p = a.lerp(b, i / (posts - 1)); pipe(mat, p, p + u, r * 0.95)
        if hi(): box(mat, p + Vector((0, 0.03, 0)), (0.07, 0.06, 0.05), 0.004)
    pipe(mat, a + u, b + u, r * 1.1)
    if mid: pipe(mat, a + u * 0.52, b + u * 0.52, r * 0.8)
    if toe: rhs(mat, a + Vector((0, toe / 2, 0)), b + Vector((0, toe / 2, 0)), 0.006 if hi() else 0.012, toe)
def sheave(p, root, rim, w, axis=OUT, mat='red_', liner=True):
    """a rope sheave on its axle: a grooved rim with a rubber liner, a spoked or dished web; root: the groove's bottom"""
    M = along(Vector(p) - Vector(axis).normalized() * w / 2, axis)
    def make():
        if hi():
            lathe('m', [(0.03, 0.1 * w), (root * 0.42, 0.1 * w), (root * 0.5, 0.3 * w), (root * 0.8, 0.3 * w), (root * 0.86, 0.06 * w), (rim - 0.004, 0.0), (rim, 0.03 * w), (rim, 0.13 * w), (root + 0.012, 0.3 * w)], None, 48)
            lathe('m', [(root + 0.012, 0.7 * w), (rim, 0.87 * w), (rim, 0.97 * w), (rim - 0.004, w), (root * 0.86, 0.94 * w), (root * 0.8, 0.7 * w), (root * 0.5, 0.7 * w), (root * 0.42, 0.9 * w), (0.03, 0.9 * w)], None, 48)
            lathe('rubber' if liner else 'steel', [(root + 0.014, 0.28 * w), (root + 0.003, 0.4 * w), (root, 0.5 * w), (root + 0.003, 0.6 * w), (root + 0.014, 0.72 * w)], None, 48)
            lathe('steel', [(0, -0.12 * w), (0.026, -0.12 * w), (0.026, 1.12 * w), (0, 1.12 * w)], None, 20); [lathe('m', [(0.0, 1.32 * w), (0.016, 1.32 * w), (0.018, 1.1 * w), (0.018, -0.1 * w), (0.016, -0.32 * w), (0.0, -0.32 * w)][::-1], None, 6)]
        elif kit.Q == 0:
            kit.lathe_as('m', [(0, 0.0), (rim, 0.0), (rim, 0.13 * w), (root, 0.36 * w), (root, 0.64 * w), (rim, 0.87 * w), (rim, w), (0, w)], None, 14)
        else: kit.lathe_as('m', [(0, 0), (rim, 0), (rim, w), (0, w)], None, 8)
    if kit.Q != 2: stamp(('sheave', root, rim, w), make, M, {'m': mat})
def spring(mat, a, b, r, w, coils=7, k=12):   # a coil spring; a plain rod to the levels
    a, b = Vector(a), Vector(b)
    if not hi(): return pipe(mat, a, b, r) if kit.Q == 0 else None
    M = along(a, b - a); l = (b - a).length; sweep(mat, [M @ Vector((math.cos(i / k * math.tau) * (r - w), math.sin(i / k * math.tau) * (r - w), l * i / (coils * k))) for i in range(coils * k + 1)], circ(w, 8))

# ---- wood and stone ------------------------------------------------------------------------------------------------------------
def boards(mat, us, pitch, v0, v1, holes, put_, t=0.022, gap=0.006, jit=0.0012):
    """boards standing side by side between the lines us (each stretch shared out evenly), stopping at the holes; put_(u0, u1, v0, v1, off): lays one"""
    for a, b in zip(us, us[1:]):
        n = max(1, round((b - a) / pitch))
        for i in range(n):
            u0, u1 = a + (b - a) * i / n, a + (b - a) * (i + 1) / n; m = (u0 + u1) / 2; ys = [v0(m) if callable(v0) else v0]
            for h in sorted((h for h in holes if h[0] < m < h[1]), key=lambda h: h[2]): ys += [h[2], h[3]]
            ys.append(v1(m) if callable(v1) else v1)
            for y0, y1 in zip(ys[::2], ys[1::2]):
                if y1 - y0 > 0.01: put_(u0 + gap / 2, u1 - gap / 2, y0, y1, R.uniform(-jit, jit))
def ashlar(mat, u1, courses, put_, long=(0.42, 0.86), joint_=0.014, rnd=None):
    """courses of dressed stone from u 0 to u1, their joints out of line; put_(u0, u1, v0, v1, off)"""
    r = rnd or random.Random(7); last = []
    for c0, c1 in zip(courses, courses[1:]):
        for _ in range(60):
            x, J = 0.0, []
            while x < u1 - long[0] * 0.8: x += r.uniform(*long); J.append(x)
            if u1 - (J[-2] if len(J) > 1 else 0) > long[1] * 1.35: continue
            J[-1] = u1
            if all(abs(a - b) > 0.09 for a in J[:-1] for b in last): break
        last = J[:-1]; x = 0.0
        for e in J: put_(x + (joint_ / 2 if x else 0), e - (joint_ / 2 if e < u1 else 0), c0 + joint_ / 2, c1 - joint_ / 2, r.uniform(-0.006, 0.006)); x = e

# ---- the materials -------------------------------------------------------------------------------------------------------------
STEEL_PAINT = dict(yellow=(0.68, 0.43, 0.055), red_=(0.44, 0.058, 0.042), white_=(0.7, 0.7, 0.67), grey_=(0.3, 0.31, 0.31), coal=(0.095, 0.097, 0.104))
PLAIN = dict(yellow=(0.68, 0.43, 0.055, 0.5, 0), red_=(0.44, 0.058, 0.042, 0.5, 0), white_=(0.7, 0.7, 0.67, 0.5, 0), grey_=(0.3, 0.31, 0.31, 0.5, 0), coal=(0.095, 0.097, 0.104, 0.5, 0), galv=(0.4, 0.41, 0.41, 0.45, 0.3), larchy=(0.42, 0.27, 0.15, 0.8, 0), larchx=(0.42, 0.27, 0.15, 0.8, 0), larchz=(0.42, 0.27, 0.15, 0.8, 0),
    pine=(0.5, 0.39, 0.25, 0.7, 0), pinex=(0.5, 0.39, 0.25, 0.7, 0), pinez=(0.5, 0.39, 0.25, 0.7, 0), trimw=(0.72, 0.71, 0.66, 0.6, 0), stone=(0.36, 0.35, 0.33, 0.85, 0), mortar=(0.26, 0.25, 0.23, 0.95, 0), slab=(0.3, 0.29, 0.275, 0.7, 0), tin=(0.13, 0.137, 0.145, 0.45, 0.3), lens=(0.75, 0.74, 0.68, 0.2, 0), ink=(0.04, 0.05, 0.065, 0.6, 0), shutter=(0.36, 0.045, 0.034, 0.6, 0))
def coat(t, P, c, rough=0.42, wear=0.75, dust=0.12, streaks=0.55, rust=0.8, **k):
    """paint on steel, some years out in the weather"""
    a, b = t.noise(1.3, 4, 0.6), t.noise(150, 3, 0.7); m = t.add(0.86, t.add(t.mul(a, 0.2), t.mul(t.m('SUBTRACT', b, 0.5), 0.09)))
    col = t.mix(1.0, c, m, 'MULTIPLY'); col = t.mix(t.mul(t.step(a, 0.5, 0.78), 0.22), col, tuple(min(1.0, x * 0.72 + 0.12) for x in c))   # (the sun's bleached it in places)
    return P.weather(t, col, None, t.add(rough, t.mul(t.m('SUBTRACT', a, 0.5), 0.2)), 0.0, t.mul(b, 0.12), wear=wear, dust=dust, streaks=streaks, rust=rust, **k)
def timber(t, P, axis, a=(0.47, 0.285, 0.145), b=(0.25, 0.135, 0.062), grey=(0.3, 0.255, 0.205), weathered=0.55):
    """sawn boards, the grain along `axis` (Blender's), each its own shade and a little greyed"""
    s = [46.0, 46.0, 46.0]; s[axis] = 1.7; r = t.geo('Random Per Island'); off = t.n('CombineXYZ'); [t.set(off.inputs[i], t.mul(r, k)) for i, k in enumerate((37.0, 61.0, 23.0))]
    def shifted(sc): v = t.n('VectorMath', operation='ADD'); t.set(v.inputs[0], t.pos(sc)); t.set(v.inputs[1], off.outputs[0]); return v.outputs[0]
    g = t.noise(1.0, 6, 0.66, shifted(tuple(s)), 0.7); f = t.noise(1.0, 3, 0.7, shifted(tuple(k * 3.2 for k in s))); big = t.noise(1.2, 4, 0.6); k_ = [7.5, 7.5, 7.5]; k_[axis] = 2.6
    c = t.mix(t.step(g, 0.34, 0.68), a, b); c = t.mix(t.mul(t.step(f, 0.55, 0.8), 0.35), c, tuple(x * 0.6 for x in b))
    kn = t.cells(1.0, shifted(tuple(k_)), 'Distance'); c = t.mix(t.mul(t.step(kn, 0.13, 0.05), 0.8), c, tuple(x * 0.45 for x in b))   # knots
    c = t.mix(1.0, c, t.add(0.72, t.mul(r, 0.5)), 'MULTIPLY'); c = t.mix(t.mul(t.mul(t.step(big, 0.35, 0.72), t.add(0.5, t.mul(r, 0.6))), weathered), c, t.mix(g, grey, tuple(x * 0.7 for x in grey)))
    ao = t.ao(0.06); c = t.mix(t.mul(t.step(ao, 0.9, 0.42), 0.72), c, (0.028, 0.021, 0.015))
    if weathered: run = t.noise(1.0, 5, 0.7, t.fall(13, 0.9)); c = t.mix(t.mul(t.mul(t.step(run, 0.52, 0.76), t.step(t.m('ABSOLUTE', t.up()), 0.6, 0.3)), 0.34 * weathered), c, (0.07, 0.052, 0.036))
    c = t.mix(t.mul(t.edge(0.008), 0.3), c, tuple(min(1.0, x * 1.3) for x in a)); return c, 0.0, t.add(0.68, t.mul(f, 0.2)), 0.0, t.add(t.mul(g, 0.7), t.mul(f, 0.25))
def masonry(t, P, a=(0.36, 0.345, 0.315), b=(0.235, 0.23, 0.215), moss=0.35, h=2.6):
    r = t.geo('Random Per Island'); n1 = t.noise(5.5, 6, 0.68); n2 = t.noise(38, 6, 0.75); n3 = t.noise(150, 3, 0.8); up = t.up()
    c = t.mix(t.step(n1, 0.32, 0.7), a, b); c = t.mix(1.0, c, t.add(0.74, t.mul(r, 0.5)), 'MULTIPLY'); c = t.mix(t.mul(t.step(n2, 0.56, 0.74), 0.4), c, tuple(x * 1.5 for x in b)); c = t.mix(t.mul(t.step(n3, 0.62, 0.8), 0.5), c, tuple(x * 0.5 for x in b))
    ao = t.ao(0.05); c = t.mix(t.mul(t.step(ao, 0.92, 0.45), 0.7), c, (0.045, 0.04, 0.032)); run = t.noise(1.0, 5, 0.7, t.fall(9, 0.9)); c = t.mix(t.mul(t.mul(t.step(run, 0.52, 0.75), t.step(t.m('ABSOLUTE', up), 0.6, 0.3)), 0.4), c, (0.1, 0.092, 0.076))
    if moss: k = t.mul(t.mul(t.step(t.add(t.noise(3.1, 6, 0.7), t.mul(t.m('SUBTRACT', 0.9, t.height()), 0.16)), 0.56, 0.72), t.step(n2, 0.38, 0.6)), moss * 1.6); c = t.mix(k, c, (0.075, 0.085, 0.035))
    return c, 0.0, 0.9, 0.0, t.add(t.mul(n1, h * 0.8), t.mul(n2, h))
def paints(P, lift={}):
    """paint.py's materials with the landmarks' own"""
    P.LIFT.update(lift); P.WIDE = 9.0
    if hasattr(P, 'works'): return
    P.works = base_ = P.surface
    def surface(t, n):
        if n in STEEL_PAINT: return coat(t, P, STEEL_PAINT[n], **EXTRA.get(n, {}))
        if n == 'galv': f = t.noise(26, 4, 0.7); g = t.cells(34, out='Color'); return P.weather(t, t.mix(t.mul(g, 0.6), (0.36, 0.37, 0.37), (0.27, 0.28, 0.285)), None, t.add(0.4, t.mul(f, 0.2)), 0.2, t.mul(f, 0.1), wear=0.0, dust=0.1, streaks=0.7, rust=0.6)
        if n in ('larchy', 'larchx', 'larchz'): return timber(t, P, {'larchx': 0, 'larchz': 1, 'larchy': 2}[n])
        if n in ('pine', 'pinex', 'pinez'): return timber(t, P, {'pinex': 0, 'pinez': 1, 'pine': 2}[n], (0.68, 0.515, 0.32), (0.52, 0.355, 0.2), (0.46, 0.385, 0.285), 0.2)
        if n == 'trimw': f = t.noise(1.0, 5, 0.7, t.pos((40, 40, 2.2)), 0.5); return P.weather(t, t.mix(t.mul(f, 0.25), (0.74, 0.73, 0.69), (0.6, 0.58, 0.52)), None, 0.55, 0.0, t.mul(f, 0.35), wear=0.5, dust=0.0, streaks=0.5, rust=0.2, bare=(0.3, 0.21, 0.13), primer=(0.42, 0.36, 0.28))
        if n == 'shutter': f = t.noise(1.0, 5, 0.7, t.pos((40, 40, 2.2)), 0.5); return P.weather(t, t.mix(t.mul(f, 0.5), (0.34, 0.04, 0.03), (0.24, 0.03, 0.024)), None, 0.6, 0.0, t.mul(f, 0.4), wear=0.5, dust=0.0, streaks=0.5, rust=0.0, bare=(0.27, 0.19, 0.12), primer=(0.28, 0.08, 0.055))
        if n == 'stone': return masonry(t, P)
        if n == 'slab': return masonry(t, P, (0.33, 0.32, 0.3), (0.25, 0.245, 0.235), 0.0, 0.9)
        if n == 'mortar': f = t.noise(90, 5, 0.75); return t.mix(f, (0.27, 0.255, 0.23), (0.16, 0.15, 0.135)), 0.0, 0.95, 0.0, t.mul(f, 1.2)
        if n == 'tin':   # the roofs' folded sheets, painted dark
            a, f = t.noise(2.1, 5, 0.65), t.noise(120, 3, 0.7); r = t.geo('Random Per Island'); c = t.mix(1.0, t.mix(t.step(a, 0.35, 0.7), (0.118, 0.126, 0.135), (0.165, 0.17, 0.174)), t.add(0.86, t.mul(r, 0.26)), 'MULTIPLY')
            return P.weather(t, c, None, t.add(0.4, t.mul(a, 0.2)), 0.0, t.add(t.mul(a, 0.8), t.mul(f, 0.08)), wear=0.35, dust=0.0, streaks=0.9, rust=0.45)
        if n == 'lens': return (0.75, 0.74, 0.68), 0.0, 0.3, 0.0, 0.0
        if n == 'ink': f = t.noise(60, 5, 0.7); return t.mix(t.step(f, 0.62, 0.8), (0.03, 0.045, 0.07), (0.12, 0.13, 0.15)), 0.0, 0.55, 0.0, 0.0
        return base_(t, n)
    P.surface = surface
EXTRA = dict(white_=dict(wear=0.45, streaks=0.8, rust=0.5), coal=dict(wear=0.6, streaks=0.5), grey_=dict(wear=0.5))
def save(build):
    from air import save as s
    s(build)
