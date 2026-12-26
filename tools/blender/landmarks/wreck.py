"""The crashed airliner at full detail and as the game's levels: its tail, the open aft section, the forward section with its nose, a
wing and an engine thrown clear. The game's fixed points (shared/wreck.js WRECK, writeWreck in public/js/models.js): every piece's
origin on the ground at its end toward the tail, its length along +X; the fuselage 2 m in radius, its axis 1.4 up; the aft section
14 m, the forward one 19 and its nose to 23.5; a cabin floor at 0.35, walls 0.4 thick, a ceiling at 2.9 and nothing to walk into
between them; the wing 7 m deep at its root and 14 m long toward -Z, its trailing edge's root corner the origin; the engine 4 m long
about the origin. Laid out with -Z forward, as the aircraft are, and turned (TURN). Its sheet: sheet.py ... aw --small 768 --ao 0.4
(people fight in the cabins: the baked shade there lifted)."""
import math, sys, os, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from works import *
from air import Skin, strap, slab, bead, foil, foil_at, letters, rrect, decal, hatch
from hc import grid as skin_grid, orient, cut, steps
from bomber import plated, glaze, length
import works, kit

JOINTS = {k: (0, 0, 0) for k in ('tail', 'aft', 'fwd', 'wing', 'engine')}
SETS = [{k: (0, 0, 0)} for k in JOINTS]
LIT, MAIN = {}, tuple(JOINTS)
SETTLE, ROUND, CAPS, MIRROR = (0.02, 0.05, 0.16), 1.0, 0.0, 2
R_, AX, TURN = 2.0, 1.4, Matrix(((0, 0, -1, 0), (0, 1, 0, 0), (1, 0, 0, 0), (0, 0, 0, 1)))
DENS = {'paint': 1.0, 'livery': 0.7, 'primer': 0.55, 'lining': 0.62, 'bin': 0.62, 'carpet': 0.5, 'soil': 0.3, 'dark': 0.2, 'quilt': 0.7, 'wing': 0.72, 'glass': 0.5, 'alu': 0.8, 'wire': 0.4, 'fan': 1.0, 'lip': 0.9}
ROOMS = {k: [((-0.1 + 0.5 * i, 0.2, -2.05), (0.9 + 0.5 * i, 3.45, 2.05)) for i in range(n)] for k, n in (('aft', 28), ('fwd', 38))}   # (a metre at a time, half over the last: what looks along the cabin is seen as well; out to the hull, whose inside is bare in places)
ROOMS['engine'] = [((-0.8, 0.0, -1.3), (1.05, 2.6, 1.3))]   # (its cowl's inside, past the core, through the door that's gone)
def L_(a, *b): return a if hi() else L(*b)
rad = math.radians

# ---- the fuselage's shape: places on it by the angle from the top (right positive, degrees), z and how far off it ----------------
class Body:
    def __init__(s, r, y): s.r, s.y = r, y
    def __call__(s, f, z, o=0.0): r = s.r(z) + o; a = rad(f); return Vector((r * math.sin(a), s.y(z) + r * math.cos(a), z))
    def out(s, p): return Vector((p.x, p.y - s.y(p.z), 0))
TUBE = Body(lambda z: R_, lambda z: AX)
NOSE = [(-23.5, 0.02, 1.27), (-23.485, 0.12, 1.27), (-23.44, 0.24, 1.27), (-23.34, 0.42, 1.275), (-23.15, 0.66, 1.285), (-22.85, 0.93, 1.3), (-22.4, 1.22, 1.32), (-21.7, 1.54, 1.35), (-20.8, 1.8, 1.375), (-19.8, 1.95, 1.395), (-19.0, 2.0, 1.4), (0.0, 2.0, 1.4)]
SF = Skin([(z, r, r, y, 2.0) for z, r, y in NOSE]); SA = Skin([(-14.0, 2.0, 2.0, 1.4, 2.0), (0.0, 2.0, 2.0, 1.4, 2.0)])
ST = Skin([(-10.0, 2.0, 2.0, 1.4, 2.0), (0.0, 0.55, 0.55, 2.2, 2.0), (0.45, 0.42, 0.42, 2.25, 2.0), (0.9, 0.12, 0.12, 2.3, 2.0)])
CONE = Body(lambda z: float(ST.at(z)[0]), lambda z: float(ST.at(z)[2]))   # the tail's, its small end at z 0
U = lambda f: (lambda z: f / 180.0)   # a line along a Skin at that angle
BELT = tuple(math.degrees(math.acos((y - AX) / R_)) for y in (2.11, 1.59))   # the band the windows lie in: 26 cm above and under their middle
LOW = 140.0   # how far down its sides go: under the ground from there
def corners(): return L((0, 13, 26, 39, 53, BELT[0], BELT[1], 98, 111, 125, LOW), (0, 22, 45, BELT[0], 89, 112, LOW), (0, 40, 80, 110, LOW))   # the angles a level's tube has its corners at
def onring(B, f, z, F):   # a place on the edge of the tube's level there, corners at F
    a = abs(f); i = next((i for i in range(len(F) - 1) if a <= F[i + 1] + 1e-6), len(F) - 2); p, q = B(F[i], z), B(F[i + 1], z); c, s_ = math.cos(rad(a)), math.sin(rad(a)); y = B.y(z); u, v = (p.x, p.y - y), (q.x, q.y - y); d = lambda w: w[0] * c - w[1] * s_; k = d(u) / (d(u) - d(v)) if abs(d(u) - d(v)) > 1e-9 else 0.0
    m = p.lerp(q, max(0.0, min(1.0, k))); return Vector((math.copysign(m.x, f) if f else 0.0, m.y, z))
def hoop(mat, B, sec, f0, f1, n):
    """a section [(z, off the skin), ...] carried round the fuselage from f0 to f1"""
    m = len(sec); V = [B(f0 + (f1 - f0) * i / n, z, o)[:] for i in range(n + 1) for z, o in sec]; F = [(i * m + j, i * m + (j + 1) % m, (i + 1) * m + (j + 1) % m, (i + 1) * m + j) for i in range(n) for j in range(m)] + [tuple(range(m)), tuple(range(n * m, n * m + m))]
    bm = bmesh.new(); vs = [bm.verts.new(p) for p in V]; [bm.faces.new([vs[i] for i in q]) for q in F]; bmesh.ops.recalc_face_normals(bm, faces=bm.faces); put_bm(mat, bm)
def rib(B, z, f0, f1, inset=0.012, deep=0.1, w=0.034, mat='primer'):
    """a frame of the fuselage: a channel round the inside of its skin"""
    n = max(1, math.ceil((f1 - f0) / L_(2.0, 16, 30, 50)))
    if hi():
        t = 0.004; hoop(mat, B, [(z, -inset), (z, -inset - deep), (z + w, -inset - deep), (z + w, -inset - deep + t * 3), (z + w - t, -inset - deep + t * 3), (z + w - t, -inset - deep + t), (z + t, -inset - deep + t), (z + t, -inset - t), (z + w, -inset - t), (z + w, -inset)], f0, f1, n)
        for i in range(int((f1 - f0) / 5.5)): f = f0 + 3 + i * 5.5; p = B(f, z, -inset - deep * 0.52); lathe('dark', [(0.026, 0.0), (0.026, 0.0015), (0, 0.0015)], along(p, (0, 0, -1)), 16); lathe(mat, [(0.036, 0.0), (0.034, 0.006), (0.028, 0.006), (0.026, 0.0)], along(p, (0, 0, -1)), 16)
    else: hoop(mat, B, [(z, -inset), (z, -inset - deep), (z + w, -inset - deep), (z + w, -inset)], f0, f1, n)

# ---- a torn end: tongues of skin bent off it and notches between them, the frames and stringers it tore from -----------------------
class Tear:
    """the end at z, the fuselage going on toward way (-1 or 1); whole from W in. Columns round it: (angle, how deep the skin is torn there, how far
    its edge is bent out (or in), over what length)"""
    def __init__(s, B, z, way, W, seed, deep=1.2, bend=0.26, ring=None):
        s.ring = ring or corners
        r = s.rnd = random.Random(seed); s.B, s.z, s.way, s.W, s.seed = B, z, way, W, seed; K = []; f, up = -LOW, r.random() < 0.5
        while f < LOW - 4:
            blunt = r.random() < 0.65; d = r.uniform(0.0, 0.4) if up else r.uniform(0.6, deep); c = (r.choice((1, 1, -1)) * r.uniform(0.07, bend) if up else r.uniform(-0.02, 0.015)); b = r.uniform(0.3, 0.48); K.append((f, d, c, b))
            if blunt: f += r.uniform(5, 11); K.append((f, min(deep, max(0.0, d + r.uniform(-0.2, 0.2))), c * r.uniform(0.4, 1.0), b))
            f += r.uniform(2.0, 9.5); up = not up
        K = [k for k in K if k[0] < LOW - 1.5]; K.append((LOW, K[-1][1], 0.0, 0.4)); s.K = K; s.a = np.array(K)
    def at(s, f): return [float(np.interp(f, s.a[:, 0], s.a[:, k])) for k in (1, 2, 3)]
    def jag(s, f): return 0.028 * (noise.noise((f * 0.9, s.seed * 1.7, 0.3)) + 0.8 * abs(noise.noise((f * 2.3, s.seed, 4.1)))) if hi() else 0.0
    def off(s, f, w):   # how far the skin stands off its place, w in from the end
        d, c, b = s.at(f); m = d + b; return c * 0.22 * (s.W - w) / (s.W - m) if w > m else c * (0.22 + 0.78 * (m - w) / b)
    def p(s, f, w, o=0.0):
        k = noise.noise((f * 0.09, w * 2.6, s.seed)) * 0.013 * max(0.0, 1.0 - max(0.0, w - s.at(f)[0]) / 1.1) if hi() else 0.0; z = s.z + s.way * w; return s.B(f, z, s.off(f, w) + o + k)
    def skin(s):
        fs = [k[0] for k in s.K]
        if kit.Q: fs = [q[0] * 1 / 0.035 for q in kit.rdp([(k[0] * 0.035, k[1], k[2] * 1.5) for k in s.K], (0, 0.13, 0.34)[kit.Q])]
        if hi(): fs = sorted({round(a + (b - a) * i / n, 4) for a, b in zip(fs, fs[1:]) for n in (max(1, math.ceil((b - a) * 0.035 / 0.022)),) for i in range(n + 1)})
        else: fs = sorted({round(a + (b - a) * i / n, 4) for a, b in zip(fs, fs[1:]) for n in (max(1, math.ceil((b - a) / L(15.0, 24.0, 40.0))),) for i in range(n + 1)})
        def col(f):
            d, c, b = s.at(f); d = max(0.0, d + s.jag(f))
            if hi(): return [s.W + (d + b - s.W) * i / 26 for i in range(26)] + [d + b * (1 - i / 16) for i in range(16)] + [d + 0.02, d]
            return [s.W, d + b, d] if kit.Q < 2 else [s.W, d]
        if not hi(): fs = sorted({*fs, *(x for f in s.ring() for x in (f, -f))}); fs = [f for i, f in enumerate(fs) if i in (0, len(fs) - 1) or any(abs(f - k) < 1e-6 for k in s.ring() + tuple(-x for x in s.ring())) or min(abs(f - x) for x in (*s.ring(), *(-x for x in s.ring()))) > (3.0, 5.0, 9.0)[kit.Q]]
        C = [col(f) for f in fs]; m = len(C[0]); at_ = lambda f, w, j, o: s.p(f, w, o) if hi() or j else onring(s.B, f, s.z + s.way * s.W, s.ring()); O = [at_(f, w, j, 0.0)[:] for f, c in zip(fs, C) for j, w in enumerate(c)]; I = [at_(f, w, j, 0.0 if j == m - 1 else -0.004 if hi() else -0.014)[:] for f, c in zip(fs, C) for j, w in enumerate(c)]
        q = lambda a, b: [(i * m + j, (i + 1) * m + j, (i + 1) * m + j + 1, i * m + j + 1) for i in range(len(fs) - 1) for j in range(a, b)]; e = m - 2 if hi() else m - 1
        faces('paint', O, q(0, e), s.B.out); faces('primer', I, q(0, e), lambda c: -s.B.out(c))
        if hi(): faces('alu', O, q(e, m - 1), s.B.out); faces('alu', I, q(e, m - 1), lambda c: -s.B.out(c)); s.rivets()
    def rivets(s):
        for f in np.arange(-136, 137, 12.5):
            d = s.at(f)[0]; w = s.W - 0.05
            while w > d + 0.05: p = s.p(f, w); n = s.B.out(p).normalized(); lathe('paint', [(0.0095, -0.002), (0.0085, 0.003), (0.004, 0.005), (0, 0.005)], along(p, n), 8); w -= 0.1
        for w in s.frames():
            f = -138.0
            while f < 138:
                if s.at(f)[0] < w - 0.04: p = s.p(f, w); lathe('paint', [(0.0095, -0.002), (0.0085, 0.003), (0.004, 0.005), (0, 0.005)], along(p, s.B.out(p)), 8)
                f += 2.9
    def frames(s): return [w for w in np.arange(s.W - 0.55, 0.12, -0.55)]
    def bones(s):
        """its frames, standing bare across the notches, some of them broken off; stringers sticking out of the edge; what hangs out of it"""
        r = random.Random(s.seed + 5)
        for k, w in enumerate(s.frames()):
            if kit.Q == 2 or (kit.Q == 1 and k != 1): r.random(); continue
            f, run, runs = -LOW, None, []; miss = [(a, a + r.uniform(14, 30)) for a in (r.uniform(-120, 90) for _ in range(1 + k))]
            while f <= LOW:
                on = s.at(f)[0] < w + (0.6 if k < 2 else 0.12) and not any(a < f < b for a, b in miss); run = f if on and run is None else run
                if run is not None and (not on or f + 2 > LOW): runs += [(run, f)] if f - run > 9 else []; run = None
                f += 2
            for a, b in runs: rib(s.B, s.z + s.way * w, a, b, 0.014 + max(0.0, -min(s.off(q, w) if s.at(q)[0] < w else 0.0 for q in np.arange(a, b, 3))))
        # the stringers, every 12.5 degrees; those with their ends bare on the first level too
        for i, f in enumerate(np.arange(-127.5, 130, 12.5)):
            d, c, b = s.at(f); ext, droop, sw = r.uniform(-0.1, 0.42), r.uniform(-0.16, 0.05) + min(0, c), r.uniform(-3.5, 3.5); e = min(d - 0.02, max(ext, 0.0)) if d > 0.1 else 0.0
            if hi():
                P = [s.p(f, w, -0.018) for w in np.linspace(s.W, d + 0.02, 14)] + [s.p(f + sw * t, d, -0.018 + droop * t * t) + Vector((0, 0, -s.way * e * t)) for t in np.linspace(0.12, 1, 7) if e > 0.03]
                strap('primer', P, [-s.B.out(p) for p in P], [(-0.028, 0.0), (0.028, 0.0), (0.028, 0.003), (0.014, 0.004), (0.012, 0.027), (-0.012, 0.027), (-0.014, 0.004), (-0.028, 0.003)])
            elif kit.Q == 0 and e > 0.14:
                P = [s.p(f, min(s.W, d + 0.1), -0.02), s.p(f + sw * 0.4, d, -0.02 + droop * 0.2) + Vector((0, 0, -s.way * e * 0.45)), s.p(f + sw, d, -0.02 + droop) + Vector((0, 0, -s.way * e))]
                with stand(): bar4('primer', P, 0.04, 0.026)
def bar4(mat, P, w, h, up=(0, 1, 0)):   # a thin bar a level keeps
    F = kit.frames([Vector(p) for p in P]); V = [(Vector(p) + x * a + y * b)[:] for p, (x, y) in zip(P, F) for a, b in ((-w / 2, -h / 2), (w / 2, -h / 2), (w / 2, h / 2), (-w / 2, h / 2))]; n = len(P)
    bm = bmesh.new(); vs = [bm.verts.new(p) for p in V]; [bm.faces.new([vs[i * 4 + j], vs[i * 4 + (j + 1) % 4], vs[i * 4 + 4 + (j + 1) % 4], vs[i * 4 + 4 + j]]) for i in range(n - 1) for j in range(4)]; bm.faces.new(vs[:4]); bm.faces.new(vs[-4:]); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); put_bm(mat, bm)
def flow(pts, k=9):   # a soft way through the points
    P = [Vector(p) for p in pts]; P = [P[0] * 2 - P[1]] + P + [P[-1] * 2 - P[-2]]; f = lambda a, b, c, d, t: (b * 2 + (c - a) * t + (a * 2 - b * 5 + c * 4 - d) * t * t + (b * 3 - a - c * 3 + d) * t ** 3) / 2
    return [f(*P[i:i + 4], j / k) for i in range(len(P) - 3) for j in range(k)] + [P[-2]]
def wire(pts, r=0.011, mat='wire', far=0):
    """a cable hanging loose"""
    if hi(): return sweep(mat, flow(pts), circ(r, 8 if r < 0.018 else 14), False)
    if kit.Q > far: return
    P = kit.rdp(flow(pts), 0.014 if r < 0.03 else 0.03); F = kit.frames(P); k = 3 if r < 0.03 else 5; V = [(p + (x * math.cos(j / k * math.tau) + y * math.sin(j / k * math.tau)) * r * 1.25)[:] for p, (x, y) in zip(P, F) for j in range(k)]
    faces(mat, V, [(i * k + j, i * k + (j + 1) % k, (i + 1) * k + (j + 1) % k, (i + 1) * k + j) for i in range(len(P) - 1) for j in range(k)], lambda c: c - min((a.lerp(b, max(0, min(1, (c - a).dot(b - a) / max(1e-9, (b - a).length_squared)))) for a, b in zip(P, P[1:])), key=lambda q: (q - c).length))
def drape(mat, P, side_, w, puff=0.022):
    """a blanket of the fuselage's insulation hanging along P, w wide across side_"""
    P = [Vector(p) for p in P]; s_ = Vector(side_).normalized()
    if hi():
        Q = resample(fillet(P, 0.1, 5), 0.02); n = len(Q); m = max(4, round(w / 0.02)); F = [s_.cross((Q[min(n - 1, i + 1)] - Q[max(0, i - 1)])).normalized() for i in range(n)]; V = []
        for g in (1, -1): V += [(Q[i] + s_ * (w * (j / m - 0.5) * (1 + 0.05 * noise.noise((i * 0.13, 1.0, w)))) + F[i] * (g * (0.003 + puff * abs(math.sin(i * 0.02 / 0.16 * math.pi) * math.sin(j / m * w / 0.16 * math.pi)) ** 0.5) + 0.03 * noise.noise((i * 0.06, j * 0.11, w * 9))))[:] for i in range(n) for j in range(m + 1)]
        k = n * (m + 1); f = [(i * (m + 1) + j, (i + 1) * (m + 1) + j, (i + 1) * (m + 1) + j + 1, i * (m + 1) + j + 1) for i in range(n - 1) for j in range(m)]; put(mat, V, f + [tuple(q + k for q in g)[::-1] for g in f]); return
    if kit.Q == 2: return
    P = P if kit.Q == 0 else [P[0], P[-1]]; N = [s_.cross((P[min(len(P) - 1, i + 1)] - P[max(0, i - 1)])).normalized() for i in range(len(P))]
    for g in (1, -1):
        V = [p + s_ * (w / 2 * a) + n * (0.012 * g) for p, n in zip(P, N) for a in (-1, 1)]
        for i in range(len(P) - 1): faces(mat, [v[:] for v in V[i * 2:i * 2 + 4]], [(0, 2, 3, 1)], lambda _: (N[i] + N[i + 1]) * g)

# ---- the cabin: its lining's section, right half, from the floor to the ceiling's middle -------------------------------------------
FLOOR_, WALL = 0.35, [(1.6, 0.35), (1.67, 0.62), (1.79, 1.0), (1.835, 1.45), (1.775, 2.16), (1.72, 2.185)]
TOP = [(1.72, 2.185), (1.47, 2.195), (1.42, 2.27), (1.41, 2.70), (1.32, 2.86), (0.6, 2.93), (0.0, 2.95)]
def over(): return L(TOP, [TOP[0], (1.45, 2.2), *TOP[3:5], TOP[-1]], [TOP[0], (1.43, 2.22), TOP[3], (1.28, 2.87), TOP[-1]])   # the overhead as a level has it
def ang_(p): return math.degrees(math.atan2(p[0], p[1] - AX))
BAY, WIN = 1.1, (0.24, 0.36, 1.85)   # a bay of two windows; a window's size, its middle's height
def onwall(v): a, b = WALL[3], WALL[4]; t = (v - a[1]) / (b[1] - a[1]); return a[0] + (b[0] - a[0]) * t
def pull(mat, prof, zs, mirror=False, keep=None):
    """a profile [(x, y), ...] carried along z, looking in at the cabin"""
    n = len(prof); V = [(x, y, z) for z in zs for x, y in prof]; F = [(i * n + j, i * n + j + 1, (i + 1) * n + j + 1, (i + 1) * n + j) for i in range(len(zs) - 1) for j in range(n - 1) if keep is None or keep(j)]; faces(mat, V, F, lambda c: (-c.x, 1.7 - c.y, 0) if abs(c.x) > 0.02 or c.y > 1.7 else (0, 1, 0))
def octagon(w, h, c): w, h = w / 2, h / 2; return [(w, -h + c), (w, h - c), (w - c, h), (c - w, h), (-w, h - c), (-w, c - h), (c - w, -h), (w - c, -h)]
def cell(mat, u0, u1, v0, v1, um, vm, hole, P, want):
    """a wall's piece round one window: its hole eight-sided"""
    H = [(um + a, vm + b) for a, b in hole]; Q = [(u1, v0), (u1, v1), (u0, v1), (u0, v0)]; V = [P(*q)[:] for q in H + Q]; faces(mat, V, [(8, 9, 1, 0), (9, 2, 1), (9, 10, 3, 2), (10, 4, 3), (10, 11, 5, 4), (11, 6, 5), (11, 8, 7, 6), (8, 0, 7)], want)
def bay_wall(shut):
    """1.1 m of the lining under and round two windows; shut: their blinds down"""
    v0, v1 = WALL[3][1], WALL[4][1]; IN_ = lambda c: (-1, 0.1, 0); P = lambda u, v: Vector((onwall(v), v, u)); q = [(-0.275, 0), (-0.825, 1)]
    if hi():
        pull('lining', [WALL[0], (1.612, 0.4), (1.612, 0.5), WALL[1]], [-0.004, -BAY + 0.004]); pull('lining', [(1.665, 0.62), (1.79, 1.0), WALL[3]], [-0.003, -0.55 + 0.003]); pull('lining', [(1.665, 0.62), (1.79, 1.0), WALL[3]], [-0.553, -BAY + 0.003])
        for i in range(24): z = -0.05 - i * 0.043; box('dark', (1.604, 0.45, z), (0.006, 0.07, 0.02), 0.0)
        box('alu', (1.655, 0.605, -BAY / 2), (0.02, 0.02, BAY), 0.004)
        for z in (0.0, -0.55, -BAY): box('dark', (1.84, 1.3, z), (0.02, 1.4, 0.006), 0.0)
        for zm, k in q:
            grid('lining', [zm - 0.272, zm + 0.272, zm - 0.165, zm + 0.165], [v0, v1, WIN[2] - 0.225, WIN[2] + 0.225], [(zm - 0.165, zm + 0.165, WIN[2] - 0.225, WIN[2] + 0.225)], P, (-1, 0, 0))
            def loop(w, h, r, x): return [Vector((onwall(WIN[2] + b) + x, WIN[2] + b, zm + a)) for a, b in rrect(w, h, r, 0, 0, 7)]
            K = [loop(0.375, 0.495, 0.12, 0.001), loop(0.37, 0.49, 0.118, -0.011), loop(0.335, 0.455, 0.105, -0.014), loop(0.30, 0.42, 0.095, -0.002), loop(0.27, 0.39, 0.085, 0.012)]; n = len(K[0])
            for a, b in zip(K, K[1:]): faces('lining', [p[:] for p in a + b], [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)], lambda c: Vector((c.x - 3.0, (WIN[2] - c.y) * (0.2 if b is K[1] else 8), (zm - c.z) * (0.2 if b is K[1] else 8))))
            if shut: faces('blind', [p[:] for p in loop(0.29, 0.41, 0.09, 0.028)], [tuple(range(n))], IN_); box('lining', (onwall(1.70) + 0.02, 1.70, zm), (0.014, 0.018, 0.09), 0.004)
            else:
                Z = loop(0.24, 0.36, 0.075, 0.022); faces('lining', [p[:] for p in K[-1] + Z], [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)], lambda c: Vector((0, WIN[2] - c.y, zm - c.z))); faces('shade', [p[:] for p in Z], [tuple(range(n))], IN_)   # (its blind down as well, near the lining: the game's own occlusion blackened a pane 11 cm deep, and black panes hid a man's outline)
        return
    pull('lining', WALL[:4] if kit.Q == 0 else [WALL[0], WALL[2], WALL[3]], [0, -BAY]) if kit.Q != 2 else None
    if kit.Q == 2: return pull('lining', [WALL[0], WALL[3], WALL[-1]], [0, -BAY])
    pull('lining', WALL[4:], [0, -BAY])
    if shut or kit.Q: return pull('lining', WALL[3:5], [0, -BAY])
    for zm, k in q:
        cell('lining', zm - 0.275, zm + 0.275, v0, v1, zm, WIN[2], octagon(0.30, 0.42, 0.07), P, IN_)
        A = [Vector((onwall(WIN[2] + b), WIN[2] + b, zm + a)) for a, b in octagon(0.30, 0.42, 0.07)]; C_ = [Vector((onwall(WIN[2] + b) + 0.022, WIN[2] + b, zm + a)) for a, b in octagon(0.24, 0.36, 0.06)]; faces('glass', [p[:] for p in C_], [tuple(range(8))], IN_)
        faces('lining', [p[:] for p in A + C_], [(i, (i + 1) % 8, 8 + (i + 1) % 8, 8 + i) for i in range(8)], lambda c: Vector((0, WIN[2] - c.y, zm - c.z)))
def bay_bare(open_):
    """1.1 m of the wall with its lining gone: the skin's inside, two frames, stringers, what's left of its quilts and wires"""
    fs = [ang_(WALL[0]), 107, 96, 86, 76, L_(53.0, 53.0, 45.0, 40.0)]; IN_ = lambda c: (-c.x, AX - c.y, 0)
    for z in (-0.02, -0.57): rib(TUBE, z - 0.034, ang_(WALL[-1]) - 2, ang_((1.6, 0.35)), 0.012, 0.1, mat='zinc')
    if hi():
        g = steps(fs[-1], fs[0], 1.0); V = [TUBE(f, z, -0.0135)[:] for f in g for z in (0, -BAY)]; faces('zinc', V, [(i * 2, i * 2 + 1, i * 2 + 3, i * 2 + 2) for i in range(len(g) - 1)], IN_)
        for f in np.arange(64, 121, 7.2):
            if abs(f - 77) > 9.5: P = [TUBE(f, z, -0.0145) for z in (0, -0.3, -0.6, -BAY)]; strap('zinc', P, [-TUBE.out(p) for p in P], [(-0.028, 0.0), (0.028, 0.0), (0.028, 0.003), (0.014, 0.004), (0.012, 0.027), (-0.012, 0.027), (-0.014, 0.004), (-0.028, 0.003)])
        for zm in (-0.275, -0.825):
            n = 32; lp = lambda w, h, r, o: [TUBE(math.degrees(math.acos((WIN[2] + b - AX) / R_)), zm + a, o) for a, b in rrect(w, h, r, 0, 0, 7)]; K = [lp(0.36, 0.48, 0.12, -0.0135), lp(0.35, 0.47, 0.115, -0.03), lp(0.28, 0.4, 0.09, -0.03), lp(0.24, 0.36, 0.075, -0.004)]
            for a, b in zip(K, K[1:]): faces('alu', [p[:] for p in a + b], [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)], lambda c: Vector((-3.0, (WIN[2] - c.y) * 6, (zm - c.z) * 6)))
            faces('shade', [p[:] for p in K[-1]], [tuple(range(n))], IN_)
        for z0, w, f0, f1 in ((-0.29, 0.44, 121, 101), (-0.84, 0.42, 121, 97), (-0.3, 0.42, 67, 61)): drape('quilt', [TUBE(f, z0, -0.05) for f in np.linspace(f0, f1, 7)], (0, 0, 1), w)
        for k, (f, o) in enumerate(((112, 0.13), (110.5, 0.135), (109, 0.13), (90, 0.13))): wire([TUBE(f, 0, -o), TUBE(f + 0.6, -0.4, -o - 0.012), TUBE(f - 0.4, -0.8, -o), TUBE(f, -BAY, -o)], 0.011 if k < 3 else 0.019, 'wire')
        wire([TUBE(64, 0, -0.14), TUBE(64, -BAY, -0.14)], 0.03, 'alu'); return
    if kit.Q: fs = [fs[0], 90, fs[-1]]
    o = L(-0.02, -0.04, -0.08)
    V = [TUBE(f, z, o)[:] for f in fs for z in (0, -BAY)]; faces('zinc', V, [(i * 2, i * 2 + 1, i * 2 + 3, i * 2 + 2) for i in range(len(fs) - 1)], IN_)
def bay_bins(gap=0):
    """1.1 m of the overhead: slim lockers, their row of lamps and vents beneath, the ceiling's panel; gap 1: a locker's door gone, 2: no ceiling.
    Nothing solid nearer the middle than 1.40 m from 1.0 to 2.7 m up: a jumping soldier's eye gets to 1.26, and from inside a locker he'd look out
    through the backs of its faces, which aren't drawn. The hull is lined behind them all the same"""
    g = L_(steps(68, 41, 1.0), (68, 54, 41), (68, 41), (68, 41)); H = [TUBE(f, 0) if hi() else onring(TUBE, f, 0, corners()) for f in g]; pull('zinc', [(p.x * 0.987, AX + (p.y - AX) * 0.987) for p in H], [0, -BAY])
    if hi():
        pull('bin', [(1.72, 2.186), (1.605, 2.189)], [0, -BAY]); pull('bin', [(1.595, 2.184), (1.475, 2.19)], [-0.003, -BAY + 0.003]); pull('dark', [(1.722, 2.196), (1.46, 2.202)], [0, -BAY])
        for z in (-0.275, -0.825):   # over every seat: a panel with its lamps, vents and signs
            for x, r in ((1.565, 0.017), (1.53, 0.017), (1.495, 0.017)): M = along((x, 2.186 + (1.595 - x) * 0.05, z), (0.04, -1, 0)); lathe('alu', [(r + 0.006, 0.0), (r + 0.004, 0.005), (r - 0.003, 0.004), (r - 0.004, 0.001), (0, 0.001)], M, 18)
            box('dark', (1.53, 2.187, z - 0.13), (0.1, 0.006, 0.13), 0.002)
        curve = [(1.47, 2.196), (1.442, 2.212), (1.424, 2.25), (1.414, 2.33), (1.41, 2.45), (1.409, 2.57), (1.412, 2.69)]
        if gap != 1:
            pull('bin', curve, [-0.005, -BAY + 0.005]); box('bin', (1.452, 2.2, -BAY / 2), (0.05, 0.014, 0.11), 0.005, rz(-0.5)); [pull('dark', [(x + 0.012, y + 0.002) for x, y in curve], [z, z - 0.0055]) for z in (0.0, -BAY + 0.0055)]
        else:   # open: its shelf and back
            faces('bin', [(x, y, z) for x, y in ((1.475, 2.206), (1.70, 2.236)) for z in (-0.012, -BAY + 0.012)], [(0, 1, 3, 2)], lambda _: UP)
            pull('bin', [(1.70, 2.236), (1.68, 2.40), (1.5, 2.65), (1.415, 2.70)], [-0.012, -BAY + 0.012]); [faces('bin', [(x, y, z) for x, y in curve + [(1.5, 2.65), (1.68, 2.40), (1.70, 2.236)]], [tuple(range(len(curve) + 3))], lambda _: w) for z, w in ((-0.012, (0, 0, -1)), (-BAY + 0.012, (0, 0, 1)))]
            pull('bin', curve[:2], [0, -BAY]); pull('bin', curve[-2:], [0, -BAY])
        if gap != 2:
            pull('lining', [(1.408, 2.706), (1.325, 2.853)], [-0.004, -BAY + 0.004]); pull('lining', [(1.31, 2.862), (0.9, 2.892), (0.62, 2.905)], [-0.004, -BAY + 0.004]); pull('lining', [(0.60, 2.932), (0.3, 2.946), (0.0, 2.95)], [-0.004, -BAY + 0.004]); pull('dark', [(1.415, 2.70), (1.332, 2.868), (0.61, 2.945), (0.0, 2.963)], [0, -BAY]); pull('blind', [(0.612, 2.906), (0.59, 2.932)], [0, -BAY])
        else: crown()
        return
    if gap == 1 and kit.Q == 0:
        pull('bin', TOP[:2], [0, -BAY]); faces('bin', [(x, y, z) for x, y in ((1.47, 2.203), (1.70, 2.235)) for z in (0, -BAY)], [(0, 1, 3, 2)], lambda _: UP); pull('bin', [(1.70, 2.235), (1.5, 2.65), (1.41, 2.70)], [0, -BAY])
        [faces('bin', [(x, y, z) for x, y in ((1.47, 2.203), (1.42, 2.27), (1.41, 2.70), (1.5, 2.65), (1.70, 2.235))], [(0, 1, 2, 3, 4)], lambda _: w) for z, w in ((-0.004, (0, 0, -1)), (-BAY + 0.004, (0, 0, 1)))]
    else: pull('bin', over()[:L(4, 3, 3)], [0, -BAY])
    if gap != 2: pull('lining', over()[L(3, 2, 2):], [0, -BAY])
    else: crown()
def crown():
    """over a ceiling that's gone: the skin's inside, frames, the air duct, wires"""
    faces('zinc', [(-0.004, y, z) for y in (2.945, 3.39) for z in (0, -BAY)], [(0, 1, 3, 2)], lambda _: OUT)   # (the beam along the middle: past it one would look over the other side's ceiling)
    IN_ = lambda c: (-c.x, AX - c.y, 0); f1 = L_(53.0, 53.0, 45.0, 80.0)   # (on behind the bins: it's seen past their upper edge)
    if hi():
        g = steps(0, f1, 1.0); V = [TUBE(f, z, -0.0135)[:] for f in g for z in (0, -BAY)]; faces('zinc', V, [(i * 2, i * 2 + 1, i * 2 + 3, i * 2 + 2) for i in range(len(g) - 1)], IN_); [rib(TUBE, z, 0, f1, mat='zinc') for z in (-0.054, -0.604)]
        for f in (6, 18, 30): P = [TUBE(f, z, -0.0145) for z in (0, -0.55, -BAY)]; strap('zinc', P, [-TUBE.out(p) for p in P], [(-0.028, 0.0), (0.028, 0.0), (0.028, 0.003), (0.014, 0.004), (0.012, 0.027), (-0.012, 0.027), (-0.014, 0.004), (-0.028, 0.003)])
        drape('quilt', [TUBE(f, -0.33, -0.05) for f in np.linspace(3, 33, 7)], (0, 0, 1), 0.44); tube('alu', [(0.62, 3.05, 0), (0.62, 3.05, -BAY)], 0.105, 0.1, 22); [ring('dark', (0.62, 3.05, z), (0, 0, 1), 0.106, 0.004, 24, 6) for z in (-0.2, -0.75)]
        for x, y in ((0.2, 3.12), (0.225, 3.135), (0.25, 3.12), (0.23, 3.105)): wire([(x, y, 0), (x + 0.02, y - 0.03, -0.55), (x, y, -BAY)], 0.013)
        return
    g = L([0, 13, 26, 39, f1], [0, 22, f1], [0, 40, f1]); V = [TUBE(f, z, -0.03)[:] for f in g for z in (0, -BAY)]; faces('zinc', V, [(i * 2, i * 2 + 1, i * 2 + 3, i * 2 + 2) for i in range(len(g) - 1)], IN_)
    if kit.Q == 0: rib(TUBE, -0.604, 0, f1, mat='zinc'); wire([(0.62, 3.05, 0), (0.62, 3.05, -BAY)], 0.09, 'alu')
def cap(z, way, wall=True, top=True):
    """what closes the gap between the lining and the skin where one of them ends, seen along the cabin"""
    if wall: prof = L_(WALL, WALL, [WALL[k] for k in (0, 2, 3, 4, 5)], [WALL[k] for k in (0, 3, 5)]) + ((TOP if hi() else over())[1:] if top else [])
    else: prof = L_(TOP[3:], TOP[3:], over()[2:], over()[2:])
    if not hi():   # out to the tube's own corners
        a, b = ang_(prof[0]), ang_(prof[-1]); G = [a] + [f for f in reversed(corners()) if b + 1 < f < a - 1] + [b]; V = [(x, y, z) for x, y in prof] + [onring(TUBE, f, z, corners())[:] for f in reversed(G)]; faces('primer', V, [tuple(range(len(V)))], lambda _: (0, 0, way)); return
    n = len(prof); V = [(x, y, z) for x, y in prof] + [TUBE(ang_(p), z, -0.012)[:] for p in prof]; faces('primer', V, [(i, i + 1, n + i + 1, n + i) for i in range(n - 1)], lambda _: (0, 0, way))
    if hi():
        F = [p for p in prof]; P = [Vector((x, y, z)) for x, y in F]; strap('lining', P, [Vector((-(p.x), 1.7 - p.y, 0)).normalized() for p in P], [(-0.006, -0.014), (0.006, -0.014), (0.006, 0.001), (-0.006, 0.001)])
        a, b = ang_(prof[0]), ang_(prof[-1]); G = np.linspace(a, b, 40); Q = [TUBE(f, z + way * 0.012, -0.145) for f in G if 0.16 < (R_ - math.hypot(*(lambda p: (p[0], p[1] - AX))(min(prof, key=lambda q: abs(ang_(q) - f)))))]
        if len(Q) > 6: tube('quilt', [q + Vector((0, 0, way * 0.01 * noise.noise((i * 0.7, z, 1)))) for i, q in enumerate(Q)], 0.028, 0.03, 9)
def cabin_floor(z0, z1, seed, torn=(1, 1)):
    """the floor from z0 back to z1 (forward), its torn ends; the seats' rails in it, its carpet; what it stood on"""
    r = random.Random(seed); xs = [-1.62, -1.2, -0.8, -0.35, 0.05, 0.5, 0.85, 1.25, 1.62]; E = [[z - w * (r.uniform(0.02, 0.24) if t else 0.0) for _ in xs] for z, w, t in ((z0, 1, torn[0]), (z1, -1, torn[1]))]
    if kit.Q == 2: xs, E = [xs[0], xs[4], xs[-1]], [[e[0], e[4], e[-1]] for e in E]
    at_ = lambda k, x: float(np.interp(x, xs, E[k])); X = cut(xs, 0.03) if hi() else xs; J = [0.02 * noise.noise((x * 17, seed, 0)) if hi() else 0.0 for x in X]; e0, e1 = [at_(0, x) + j * torn[0] for x, j in zip(X, J)], [at_(1, x) - j * torn[1] for x, j in zip(X, J)]; n = len(X)
    zs = [None, z0 - 0.4, z1 + 0.4, None]; rows = [[(x, FLOOR_, a) for x, a in zip(X, e0)]] + [[(x, FLOOR_, z) for x in X] for z in zs[1:3]] + [[(x, FLOOR_, b) for x, b in zip(X, e1)]]
    faces('carpet', [p for q in rows for p in q], [(i * n + j, i * n + j + 1, (i + 1) * n + j + 1, (i + 1) * n + j) for i in range(3) for j in range(n - 1)], lambda _: UP)
    for k, (e, w) in enumerate(((e0, 1), (e1, -1))):
        if not torn[k]: continue
        z = (z0, z1)[k] - w * 0.3; h = 0.085; faces('alu', [(x, FLOOR_ - y, a) for y in (0, h) for x, a in zip(X, e)], [(j, j + 1, n + j + 1, n + j) for j in range(n - 1)], lambda _: (0, 0, w)); faces('soil', [(-1.72, -0.2, z + w * 0.04), (1.72, -0.2, z + w * 0.04), (1.72, FLOOR_ - h + 0.01, z), (-1.72, FLOOR_ - h + 0.01, z)], [(0, 1, 2, 3)], lambda _: (0, 0, w))
        if hi():
            for x in (-1.45, -0.95, -0.45, 0.1, 0.55, 1.0, 1.5): box('primer', (x, 0.12, z + w * 0.06), (0.05, 0.3, 0.1), 0.004)
            faces('alu', [(x, FLOOR_ - h, a) for x, a in zip(X, e)] + [(x, FLOOR_ - h, z) for x in X], [(j, j + 1, n + j + 1, n + j) for j in range(n - 1)], lambda _: DOWN)
    if hi():
        for x in (-1.5, -1.05, 1.05, 1.5): box('alu', (x, FLOOR_ + 0.002, (z0 + z1) / 2), (0.032, 0.012, abs(z1 - z0) - 0.6), 0.003); box('dark', (x, FLOOR_ + 0.0075, (z0 + z1) / 2), (0.012, 0.003, abs(z1 - z0) - 0.62), 0.0)
        z = z0 - 1.2
        while z > z1 + 0.4: box('dark', (0, FLOOR_ + 0.0005, z), (3.2, 0.003, 0.006), 0.0); z -= 1.65

# ---- what's in the cabin ----------------------------------------------------------------------------------------------------------
# (no seats and no luggage: the wreck is fought through, and nothing without a collider may look like cover. What lies here is under 20 cm)
def slab_():   # a panel of the ceiling, flat on the floor, one edge up on its bent flange
    if hi(): box('lining', (0, 0.034, 0), (0.54, 0.012, 1.04), 0.004, rz(0.07)); box('lining', (0.262, 0.026, 0), (0.012, 0.05, 1.04), 0.003); [box('alu', (x, 0.03, z), (0.05, 0.028, 0.03), 0.004) for x in (-0.2, 0.18) for z in (-0.46, 0.46)]
    elif kit.Q == 0: solid('lining', (0, 0.026, 0), (0.54, 0.052, 1.04), ('y-',))
def lid():   # a bin's door, fallen on its face
    P = [(-0.29, 0.012, 0), (-0.2, 0.075, 0), (-0.02, 0.118, 0), (0.17, 0.085, 0), (0.29, 0.012, 0)]
    if hi(): Q = [Vector(p) for p in resample(fillet(P, 0.12, 6), 0.03)]; strap('bin', Q, [Vector(UP)] * len(Q), [(-0.52, -0.012), (0.52, -0.012), (0.52, 0.0), (-0.52, 0.0)]); box('dark', (0.2, 0.074, 0), (0.05, 0.012, 0.11), 0.004, rz(-0.5))
    elif kit.Q == 0:
        with stand(): strap('bin', [Vector(P[k]) for k in (0, 1, 3, 4)], [Vector(UP)] * 4, [(-0.52, -0.012), (0.52, -0.012), (0.52, 0.0), (-0.52, 0.0)])
def mask():
    """an oxygen mask on its tube, hanging from over a seat"""
    if hi():
        tube('cloth', [(0, 0, 0), (0.01, -0.2, 0.01), (0, -0.42, 0)], 0.005, 0.1, 7); lathe('mask', [(0.012, 0.0), (0.03, 0.01), (0.042, 0.05), (0.046, 0.075), (0.04, 0.075), (0.036, 0.05), (0.0, 0.02)], along((0, -0.42, 0), DOWN), 20); box('cloth', (0.03, -0.33, 0), (0.012, 0.16, 0.08), 0.005); return
    if kit.Q: return
    with stand(): kit.lathe_as('mask', [(0, 0), (0.028, 0.0), (0.046, 0.08), (0, 0.06)], along((0, -0.42, 0), DOWN), 5); bar4('cloth', [(0, 0, 0), (0, -0.42, 0)], 0.012, 0.012)
def panel():   # a ceiling panel come loose along one edge (it hangs no lower than a head gets)
    P = [(0.0, 0.0, 0), (0.3, -0.025, 0), (0.55, -0.075, 0)]
    if hi(): strap('lining', [Vector(p) for p in fillet(P, 0.12, 6)], [Vector((0.55, 0.85, 0))] * len(fillet(P, 0.12, 6)), [(-0.5, 0.0), (0.5, 0.0), (0.5, 0.012), (-0.5, 0.012)])
    elif kit.Q == 0:
        with stand(): strap('lining', [Vector(p) for p in P], [Vector((0.55, 0.85, 0))] * 3, [(-0.5, 0.0), (0.5, 0.0), (0.5, 0.012), (-0.5, 0.012)])

# ---- the outside of a length of tube ----------------------------------------------------------------------------------------------
def hull(sk, z0, z1, wins, plain=()):
    """the skin between two stations, the right side's; wins: [(a window's middle, its blind down)], plain: stretches of the belt without"""
    if hi():
        skin_grid(sk, 'paint', cut([z0, z1], 0.12), [U(f) for f in np.linspace(0, LOW, 57)], -0.011); z = z0; k = 0
        while z < z1 - 0.01:
            e = min(z1, z + 2.2); e = z1 if z1 - e < 0.5 else e; F = ((0, 22, 45, BELT[0], BELT[1], 101, 119, LOW), (0, 26, 49, BELT[0], BELT[1], 106, 124, LOW))[k % 2]
            for a, b in zip(F, F[1:]):
                sk.patch('paint', z, e, U(a), U(b), 0.0, 0.0065, 0.012, 0.004, 0.1); sk.rivets(z, e, U(a), U(b), 0.036, 0.13, 0.0098, make=dot)
                for q in np.arange(z + 0.55, e - 0.2, 0.55): [dot(sk(u, v), sk.n(u, v), 0.0085, 'paint') for u, v in sk.line(q, q, U(a + 1.2), U(b - 1.2), 0.13)] if a not in BELT[:1] else None
            z = e; k += 1
        for zm, shut in wins:
            a, b = (math.degrees(math.acos((WIN[2] + s * WIN[1] / 2 - AX) / R_)) for s in (1, -1)); sk.patch('blind' if shut else 'glass', zm - 0.12, zm + 0.12, U(a), U(b), 0.002, 0.004, 0.006, 0.001, 0.04, 0.075)
            P, N = sk.way(zm - 0.12, zm + 0.12, U(a), U(b), 0.075, 7, 0.04, 0.0, 0.0); strap('alu', P, N, slab(0.03, 0.007, 0.002, -0.004), True)
        return
    skin_grid(sk, 'paint', [z0, z1], [U(f) for f in corners()])   # (its windows are closed at every level: the walls stop a shot, so nobody may see through them)
def dot(p, n, r=0.0095, mat='paint'): stamp('dot', lambda: lathe('m', [(1.0, -0.2), (0.9, 0.3), (0.45, 0.5), (0, 0.5)], None, 8), along(p, n) @ Matrix.Scale(r, 4), {'m': mat})
def outline(sk, z0, z1, y0, y1, r, w, mat, out=0.0015):
    a, b = (lambda z: sk.by(y1, z)), (lambda z: sk.by(y0, z)); P, N = sk.way(z0, z1, a, b, r, 7, 0.05, out); strap(mat, P, N, slab(w, 0.003, 0.001), True)
def door(sk, z0, z1, y0, y1, s=1):
    if not hi(): return
    outline(sk, z0, z1, y0, y1, 0.14, 0.024, 'dark', 0.0); a, b = (lambda z: sk.by(y1 - 0.012, z)), (lambda z: sk.by(y0 + 0.012, z)); sk.patch('paint', z0 + 0.012, z1 - 0.012, a, b, 0.006, 0.0, 0.012, 0.004, 0.08, 0.13); outline(sk, z0 - 0.06, z1 + 0.06, y0 - 0.06, y1 + 0.06, 0.18, 0.05, 'grey_', 0.001)
    zm = (z0 + z1) / 2; sk.patch('glass', zm - 0.1, zm + 0.1, lambda z: sk.by(y1 - 0.32, z), lambda z: sk.by(y1 - 0.55, z), 0.009, 0.0, 0.004, 0.001, 0.04, 0.07); outline(sk, zm - 0.1, zm + 0.1, y1 - 0.55, y1 - 0.32, 0.07, 0.022, 'alu', 0.006)
    u = sk.by((y0 + y1) / 2 - 0.05, zm); p, n = sk(u, zm, 0.007), sk.n(u, zm); box('dark', p, (0.012, 0.1, 0.26), 0.004); tube('alu', [p + n * 0.012 + Vector((0, 0, -0.09)), p + n * 0.016 + Vector((0, 0, 0.09))], 0.012, 0.02, 10)
    for y in (y0 + 0.4, y1 - 0.45): u = sk.by(y, z1); box('alu', sk(u, z1 + 0.02, 0.006), (0.02, 0.16, 0.07), 0.006)

# ---- the pieces ---------------------------------------------------------------------------------------------------------------------
TLOW = math.degrees(math.acos((-0.13 - CONE.y(-8.5)) / CONE.r(-8.5)))
TORN = {'aft0': Tear(TUBE, 0.0, -1, 1.725, 11), 'aft1': Tear(TUBE, -14.0, 1, 2.375, 23, 1.3), 'fwd': Tear(TUBE, 0.0, -1, 1.725, 37), 'tail': Tear(CONE, -10.0, 1, 1.5, 51, 1.05, 0.22, lambda: tuple(TLOW * i / L(9, 6, 4) for i in range(L(9, 6, 4) + 1)))}
def inside(bays, z0):
    """the bays of a cabin from z0 on: for each side its wall (l: lined, s: its blinds down, b: bare, B: bare with the blinds down) and its overhead (b: bins, d: a bin's door gone,
    n: no ceiling, x: nothing left); first laid is one with whole neighbours: the sheet has that one's light"""
    order = sorted(range(len(bays)), key=lambda i: abs(i - len(bays) / 2)); W = {'l': ('w_open', lambda: bay_wall(0)), 's': ('w_shut', lambda: bay_wall(1)), 'b': ('w_bare', lambda: bay_bare(1)), 'B': ('w_bareb', lambda: bay_bare(0))}; T = {'b': ('t_bins', lambda: bay_bins(0)), 'd': ('t_door', lambda: bay_bins(1)), 'n': ('t_open', lambda: bay_bins(2))}
    for i in order:
        for s, (w, t) in zip((1, -1), bays[i]):
            M = at((0, 0, z0 - i * BAY)) @ (Matrix.Identity(4) if s > 0 else MX); stamp(W[w][0], W[w][1], M); stamp(T[t][0], T[t][1], M)
    lined = lambda c: c in 'ls'
    for s in (0, 1):
        for z, w, b in ((z0 - 0.004, -1, bays[0]), (z0 - len(bays) * BAY + 0.004, 1, bays[-1])):
            if b[s][1] == 'n': stamp('over+' if w > 0 else 'over-', lambda: cap(0, w, False, False), at((0, 0, z)) @ (Matrix.Identity(4) if s == 0 else MX))
        for i in range(len(bays) - 1):
            a, b = bays[i][s][0], bays[i + 1][s][0]
            if lined(a) != lined(b) and kit.Q != 2: stamp('cap+' if lined(b) else 'cap-', lambda: cap(0, 1 if lined(b) else -1, True, False), at((0, 0, z0 - (i + 1) * BAY)) @ (Matrix.Identity(4) if s == 0 else MX))
            if (bays[i][s][1] == 'n') != (bays[i + 1][s][1] == 'n'): stamp('over+' if bays[i][s][1] == 'n' else 'over-', lambda: cap(0, 1 if bays[i][s][1] == 'n' else -1, False, False), at((0, 0, z0 - (i + 1) * BAY)) @ (Matrix.Identity(4) if s == 0 else MX))   # (over the ceiling, where a piece of it is gone)
def rubble(slabs, lids, masks, panels):
    for z, x, yaw in slabs: stamp('slab', slab_, at((x, FLOOR_, z)) @ ry(yaw))
    for z, x, yaw in lids: stamp('lid', lid, at((x, FLOOR_, z)) @ ry(yaw))
    for z, x in masks: stamp('mask', mask, at((x, 2.18, z)) @ ry(z * 7.0) @ rz(0.1 * math.sin(z * 9)))
    for z, s in panels: stamp('panel', panel, at((0.05 * s, 2.94, z)) @ (Matrix.Identity(4) if s > 0 else MX) @ ry(0.06))
def end_caps(z, way):   # at a torn end: the whole of the lining's edge
    for M in (Matrix.Identity(4), MX): stamp('end+' if way > 0 else 'end-', lambda: cap(0, way), at((0, 0, z)) @ M)
AFT_WIN = [(2.0 + 0.55 * k, s) for k, s in enumerate((0, 0, 0, 0, 1, 1, 0, 0))] + [(7.5 + 0.55 * k, s) for k, s in enumerate((1, 1, 0, 0, 0, 0, 1, 1))]
def aft():
    hz0, hz1 = -11.625, -1.725
    for s in (-1, 1):
        with side(s):
            hull(SA, hz0, hz1, [(-u, k) for u, k in AFT_WIN])
            if hi():
                for u in (6.36, 7.0): outline(SA, -u - 0.26, -u + 0.26, 1.18, 2.24, 0.1, 0.018, 'dark', 0.0); outline(SA, -u - 0.3, -u + 0.3, 1.14, 2.28, 0.13, 0.035, 'livery', 0.001); SA.patch('glass', -u - 0.12, -u + 0.12, U(BELT[0] + 3.4), U(BELT[1] - 2.6), 0.003, 0.004, 0.006, 0.001, 0.04, 0.075); box('alu', SA(SA.by(2.13, -u), -u, 0.004), (0.012, 0.03, 0.16), 0.004)
                hatch(SA, -10.6, -9.9, U(112), U(124), 0.05, 0.004, 0.12, None); hatch(SA, -4.3, -3.7, U(30), U(40), 0.05, 0.004, 0.12, None)
    if hi():
        for s in (-1, 1): decal(SA, 'QX-417', s, 2.62, -9.55, 0.42, 'ink'); [decal(SA, 'EXIT', s, 1.05, -u, 0.09, 'red_') for u in (6.36, 7.0)]
    for t in ('aft0', 'aft1'): TORN[t].skin(); TORN[t].bones()
    inside([('lb', 'lb'), ('lb', 'bn'), ('sd', 'sb'), ('ln', 'lb'), ('sb', 'sb'), ('sb', 'sd'), ('ln', 'lb'), ('bb', 'lb'), ('sb', 'sb')], hz1)
    cabin_floor(0.0, -14.0, 3); end_caps(hz1, 1); end_caps(hz0, -1)
    rubble([(-9.0, 0.62, 0.5), (-3.5, -0.75, -0.35), (-10.6, 0.3, 1.25)], [(-4.5, 1.16, 0.12), (-7.8, -1.12, -0.2)], [(-4.55, -1.5), (-7.7, 1.5), (-7.25, 1.5), (-11.1, 1.5)], [(-5.6, 1), (-8.95, 1)])
    hanging(TORN['aft0'], 1); hanging(TORN['aft1'], 2)
FWD_BAYS = [('ln', 'lb'), ('lb', 'lb'), ('sd', 'sb'), ('lb', 'bn'), ('lb', 'ld'), ('sb', 'sb'), ('lb', 'lb'), ('lb', 'ln'), ('sb', 'sb'), ('ld', 'lb'), ('lb', 'bn'), ('sb', 'sb'), ('lb', 'lb')]
FWD_WIN = [(2.0 + 0.55 * k, int(FWD_BAYS[k // 2][0][0] in 'sB')) for k in range(26)]   # (a blind that's down is down on both sides of the glass)
PANES = [(-22.42, -21.72, 2.0, 29.0), (-22.32, -21.60, 32.0, 56.0), (-21.52, -20.86, 41.0, 63.0), (-20.78, -20.28, 45.0, 63.0)]
def fwd():
    hz = -1.725; lo = lambda t: (lambda z: (lambda r, y: ((104 + (min(180.0, math.degrees(math.acos(max(-1.0, (-0.13 - y) / r)))) - 104) * t) / 180.0))(*(SF.at(z)[k] for k in (1, 2))))
    for s in (-1, 1):
        with side(s):
            hull(SF, -19.0, hz, [(-u, k) for u, k in FWD_WIN])
            if hi():
                skin_grid(SF, 'paint', cut([-23.5, -23.47, -23.3, -19.0], 0.08), [U(f) for f in np.linspace(0, 104, 40)] + [lo(t) for t in np.linspace(0, 1, 22)[1:]], -0.011)
                for z0, z1, F in ((-20.2, -19.0, (0, 40, 72, 104)), (-21.6, -20.2, (0, 40, 72, 104)), (-22.7, -21.6, (0, 60, 104))):
                    for a, b in zip([U(f) for f in F] + [lo(0.5)], [U(f) for f in F[1:]] + [lo(0.5), lo(1.0)]): SF.patch('paint', z0, z1, a, b, 0.0, 0.0065, 0.012, 0.004, 0.08); SF.rivets(z0, z1, a, b, 0.036, 0.13, 0.0098, make=dot)
                skin_grid(SF, 'dome', cut([-23.5, -23.47, -23.3, -22.7], 0.05), [U(f) for f in np.linspace(0, 104, 40)] + [lo(t) for t in np.linspace(0, 1, 22)[1:]], 0.0)
                for z0, z1, a, b in PANES: glaze(SF, z0, z1, U(a), U(b), 0.07, 0.07, 0.006)
                door(SF, -17.66, -16.74, 0.36, 2.22); hatch(SF, -21.2, -20.7, U(100), U(112), 0.05, 0.004, 0.12, None); hatch(SF, -15.4, -14.5, U(110), U(127), 0.05, 0.004, 0.12, None)
                for z, f in ((-21.9, 78), (-21.75, 84)): p, n = SF(f / 180, z), SF.n(f / 180, z); tube('alu', [p, p + n * 0.09, p + n * 0.1 + Vector((0, 0, -0.2))], 0.014, 0.05, 10)
            else:
                Z = L((-23.5, -23.46, -23.32, -23.05, -22.6, -21.9, -20.9, -19.9, -19.0), (-23.5, -23.4, -23.0, -22.1, -20.6, -19.0), (-23.5, -23.1, -21.6, -19.0)); F = L((0, 13, 26, 39, 53, BELT[0], BELT[1], 104), (0, 22, 45, BELT[0], 89, 104), (0, 40, 80, 104))
                skin_grid(SF, 'paint', Z, [U(f) for f in F] + [lo(t) for t in L((0.33, 0.66, 1.0), (0.5, 1.0), (1.0,))])
    TORN['fwd'].skin(); TORN['fwd'].bones()
    inside(FWD_BAYS, hz)
    z0, z1 = hz - 13 * BAY, -19.0; front(z0, z1); end_caps(z0, 1) if hi() else None; cabin_floor(0.0, z1, 9, (1, 0)); end_caps(hz, 1)
    rubble([(-10.2, 0.45, -0.4), (-2.9, 0.8, 0.7), (-5.5, -0.7, 0.25), (-13.9, -0.35, 1.3)], [(-4.4, 1.12, 0.15), (-7.0, -1.14, -0.1), (-12.2, 1.1, 0.3)], [(-3.6, -1.5), (-6.0, 1.5), (-7.7, -1.5), (-8.15, -1.5), (-11.4, 1.5), (-13.9, 1.5), (-14.3, -1.5)], [(-2.3, 1), (-9.95, -1)]); hanging(TORN['fwd'], 3)
def front(z0, z1):
    """the vestibule by the front doors and the wall before the cockpit"""
    prof = WALL + [(1.55, 2.5), *TOP[3:]]
    if kit.Q: prof = [prof[i] for i in ((0, 2, 3, 4, 6, 8, 10) if kit.Q == 1 else (0, 3, 5, 7, 8, 10))]
    def half(): pull('lining', prof, [z0, z1])
    halves('front', half)
    n = len(prof); V = [(x, y, z1) for x, y in prof] + [(-x, y, z1) for x, y in prof[-2::-1]]; faces('lining', V, [tuple(range(len(V)))], lambda _: AFT)
    for s in (1, -1): faces('bin', [(s * x, y, z0 - 0.002) for x, y in (*TOP[:4], (1.55, 2.5))], [(0, 1, 2, 3, 4)], lambda _: FWD)   # the lockers' ends
    if not hi(): return
    for s in (1, -1):   # the door's inside
        zd = -17.2; pull_ = lambda m, p, a, b: faces(m, [(s * x, y, z) for z in (a, b) for x, y in p], [(i, i + 1, len(p) + i + 1, len(p) + i) for i in range(len(p) - 1)], lambda c: (-c.x, 0.5, 0)); pull_('bin', [(1.59, 0.38), (1.655, 0.62), (1.775, 1.0), (1.82, 1.45), (1.76, 2.15)], zd - 0.43, zd + 0.43); [pull_('dark', [(x - 0.003, y) for x, y in WALL], zd + q * 0.44 - 0.006, zd + q * 0.44 + 0.006) for q in (-1, 1)]; box('alu', (s * 1.73, 1.25, zd), (0.05, 0.09, 0.4), 0.015); box('shade', (s * 1.78, 1.78, zd), (0.05, 0.24, 0.2), 0.03); box('bin', (s * 1.62, 0.7, zd), (0.12, 0.36, 0.7), 0.03)
    w = z1 + 0.012   # the galley's cupboards, the cockpit's door: pale, their joints fine, as a man at the cabin's end is seen against them
    box('front', (0.0, 1.36, w), (0.74, 2.0, 0.03), 0.01); [box('seam', (x, 1.36, w - 0.004), (0.008, 2.02, 0.036), 0.0) for x in (-0.375, 0.375)]; box('seam', (0, 2.365, w - 0.004), (0.758, 0.008, 0.036), 0.0); box('alu', (0.29, 1.32, w + 0.02), (0.04, 0.16, 0.03), 0.008); box('seam', (0, 1.9, w + 0.014), (0.03, 0.03, 0.02), 0.01)
    for x, ys in ((0.72, (0.38, 1.38, 1.44, 1.95, 2.01, 2.55)), (1.22, (0.38, 1.38, 1.44, 1.95, 2.01, 2.4)), (-0.72, (0.38, 1.38, 1.44, 1.95, 2.01, 2.55)), (-1.22, (0.38, 1.38, 1.44, 1.95, 2.01, 2.4))):
        for a, b in zip(ys[::2], ys[1::2]): box('front', (x, (a + b) / 2, w), (0.49, b - a + 0.05, 0.03), 0.01); box('seam', (x, b - 0.07, w + 0.016), (0.12, 0.02, 0.012), 0.006)
    box('seam', (0, 1.41, z1 + 0.004), (2.9, 2.1, 0.006), 0.0)
def hanging(T, k):
    """what hangs out of a torn end: blankets, wires, the air duct"""
    r = random.Random(90 + k); z = T.z + T.way * T.W; w = -T.way
    for x, l, y, k_ in ((-1.0, 0.16, 3.02, 0), (0.35, 0.24, 3.12, 0), (1.55, 0.4, 2.5, 1)): x += r.uniform(-0.12, 0.12) * (0.4 if k_ else 1.0); q = r.uniform(0.15, 0.4); drape('quilt', [(x, y, z), (x * 1.02, y - 0.06, z + w * q), (x * 1.04, y - l * 0.55, z + w * (q + 0.12)), (x * 1.0, y - l, z + w * (q + 0.02))], (0.12, 0, 1) if k_ else (1, 0, 0.15), r.uniform(0.35, 0.55))
    for i in range(7): x = r.uniform(-1.35, 1.35); y = AX + math.sqrt(max(0.1, 1.72 ** 2 - x * x)); l, q = r.uniform(0.25, 0.85), r.uniform(0.2, 0.6); wire([(x, y, z - w * 0.02), (x + r.uniform(-0.05, 0.05), y - 0.03, z + w * q * 0.6), (x + r.uniform(-0.1, 0.1), y - l * 0.55, z + w * (q + 0.03)), (x + r.uniform(-0.18, 0.18), y - l, z + w * (q - r.uniform(0.0, 0.16)))], r.choice((0.009, 0.012, 0.016)))
    s = 1 if k % 2 else -1; P = [(s * 0.62, 3.05, z - w * 0.02), (s * 0.62, 3.05, z + w * 0.35), (s * 0.66, 2.98, z + w * 0.62)]
    if hi():
        Q = resample(fillet(P, 0.2, 8), 0.012); F = kit.frames(Q); m = 24; V = [(p + (x * math.cos(j / m * math.tau) + y * math.sin(j / m * math.tau)) * (0.098 + 0.007 * math.cos(i * 0.012 / 0.035 * math.tau)))[:] for i, (p, (x, y)) in enumerate(zip(Q, F)) for j in range(m)]
        put('duct', V, [(i * m + j, i * m + (j + 1) % m, (i + 1) * m + (j + 1) % m, (i + 1) * m + j) for i in range(len(Q) - 1) for j in range(m)]); a = len(Q) - 1; faces('dark', [V[a * m + j] for j in range(m)], [tuple(range(m))], lambda _: Q[-1] - Q[-2])
    elif kit.Q == 0:
        F = kit.frames([Vector(p) for p in P]); m = 7; V = [(Vector(p) + (x * math.cos(j / m * math.tau) + y * math.sin(j / m * math.tau)) * 0.1)[:] for p, (x, y) in zip(P, F) for j in range(m)]; bm = bmesh.new(); vs = [bm.verts.new(p) for p in V]; [bm.faces.new((vs[i * m + j], vs[i * m + (j + 1) % m], vs[i * m + m + (j + 1) % m], vs[i * m + m + j])) for i in range(2) for j in range(m)]; bm.faces.new(vs[-m:]); bm.faces.new(vs[:m]); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); put_bm('duct', bm)
FIN = [((0, 2.2, -4.5), (0, 2.2, -0.35), 0.5), ((0, 9.1, -2.55), (0, 9.1, -0.3), 0.24)]
FTIP = [FIN[-1], ((0, 9.3, -2.4), (0, 9.3, -0.32), 0.2), ((0, 9.4, -2.05), (0, 9.4, -0.5), 0.08)]
TPL = [((0.0, 2.24, -3.0), (0.0, 2.24, -0.35), 0.3), ((4.55, 2.34, -1.95), (4.55, 2.34, -0.3), 0.16)]
TTIP = [TPL[-1], ((4.66, 2.342, -1.8), (4.66, 2.342, -0.36), 0.1), ((4.7, 2.343, -1.5), (4.7, 2.343, -0.55), 0.04)]
def tail():
    hz = -10.0 + 1.5; lines = lambda F: [U(f) for f in F]; low = lambda z: min(180.0, math.degrees(math.acos(max(-1.0, (-0.13 - ST.at(z)[2]) / ST.at(z)[1])))) / 180.0 if ST.at(z)[1] > 0.02 else 1.0
    F = lambda n: [(lambda t: (lambda z: t * low(z)))(i / n) for i in range(n + 1)]
    for s in (-1, 1):
        with side(s):
            if hi():
                skin_grid(ST, 'paint', cut([hz, 0.0, 0.6, 0.9], 0.08), F(60), -0.011); T = F(6)
                for z0, z1 in ((hz, -7.0), (-7.0, -5.4), (-5.4, -3.7), (-3.7, -2.0), (-2.0, -0.6), (-0.6, 0.45)):
                    for a, b in zip(T, T[1:]): ST.patch('paint', z0, z1, a, b, 0.0, 0.0065, 0.012, 0.004, 0.08); ST.rivets(z0, z1, a, b, 0.036, 0.13, 0.0098, make=dot)
                hatch(ST, -6.6, -6.0, lambda z: ST.by(1.0, z), lambda z: ST.by(0.6, z), 0.05, 0.004, 0.12, None)
                plated(TPL, UP, [0.12, 0.35, 0.58, 0.8, 1.0], [0.12, 0.38, 0.68], [(0.14, 0.99, [(0.2, 0.5, 0.9)])], False); foil('paint', TTIP, UP, 0, 1, 0.0, 30)
            else:
                skin_grid(ST, 'paint', L((hz, -5.0, 0.0, 0.45, 0.8, 0.9), (hz, -5.5, -2.5, 0.0, 0.9), (hz, 0.0, 0.9)), F(L(9, 6, 4))); foil('paint', TPL + TTIP[1:] if kit.Q == 0 else [TPL[0], TTIP[1]], UP, 0.08, 1.0, lv=(8, 6, 4))
    def fin():
        if hi():
            plated(FIN, OUT, [0.02, 0.2, 0.4, 0.6, 0.8, 1.0], [0.12, 0.38, 0.7], [(0.1, 0.99, [(0.15, 0.45, 0.92)])], False); foil('paint', FTIP, OUT, 0, 1, 0.0, 30)
        else: foil('paint', FIN + FTIP[1:] if kit.Q == 0 else [FIN[0], FTIP[1]], OUT, 0.02, 1.0, lv=(8, 6, 4))
    stamp('fin', fin, Matrix.Identity(4), {'paint': 'livery'})
    if hi():   # its badge: three swept bars, on both sides
        for s in (-1, 1):
            for k in range(3): y0 = 4.4 + k * 0.85; q = [(y0, 0.16), (y0, 0.94), (y0 + 0.42, 0.94), (y0 + 0.42, 0.3)]; G = 14; V = []; N_ = []
            for k in range(3):
                y0 = (4.4 + k * 0.85 - 2.2) / 6.9; h = 0.4 / 6.9; V = []
                for i in range(25):
                    c = 0.14 + 0.8 * i / 24
                    for j in range(4): p, n = foil_at(FIN, OUT, min(1.0, y0 + h * (j / 3) + 0.05 * (c - 0.14)), c, s); V.append((p + n * 0.0025)[:])
                faces('white_', V, [(i * 4 + j, i * 4 + j + 1, i * 4 + 5 + j, i * 4 + 4 + j) for i in range(24) for j in range(3)], lambda _: (s, 0, 0))
    TORN['tail'].skin(); TORN['tail'].bones()
    # the pressure bulkhead's dome behind the tear, its ribs
    zb = hz + (0.02 if hi() else 0.0); y = lambda z: CONE.y(z); k = CONE.r(zb) / 2.0; A = [i / 72 * math.tau for i in range(72)] if hi() else [rad(f) for f in (*TORN['tail'].ring(), 180.0, *(-x for x in reversed(TORN['tail'].ring()[1:])))]; n = len(A)
    rr = L_([1.98, 1.9, 1.7, 1.4, 1.05, 0.7, 0.35], [2.0, 1.4, 0.75], [2.0, 0.9], [2.0]); bow = lambda r: zb + 0.5 * (1 - min(1.0, r / 1.98) ** 2)
    V = [(math.sin(a) * r * k, y(zb) + math.cos(a) * r * k, bow(r)) for r in rr for a in A] + [(0, y(zb), bow(0))]; m = len(rr); faces('pale' if hi() else 'primer', V, [(i * n + j, i * n + (j + 1) % n, (i + 1) * n + (j + 1) % n, (i + 1) * n + j) for i in range(m - 1) for j in range(n)] + [((m - 1) * n + j, (m - 1) * n + (j + 1) % n, m * n) for j in range(n)], lambda _: FWD)
    if hi():
        for i in range(18):
            a = i / 18 * math.tau; P = [Vector((math.sin(a) * r * k, y(zb) + math.cos(a) * r * k, zb + 0.5 * (1 - (r / 1.98) ** 2) - 0.002)) for r in np.linspace(1.93, 0.25, 9)]; strap('pale', P, [Vector((0, 0, -1))] * 9, [(-0.03, -0.004), (0.03, -0.004), (0.022, 0.006), (0.009, 0.03), (-0.009, 0.03), (-0.022, 0.006)])
        for x, y_, q in ((0.5, 2.1, 0.12), (-0.7, 1.7, 0.09), (0.3, 0.9, 0.07)): lathe('alu', [(q + 0.03, 0), (q + 0.03, 0.02), (q, 0.025), (q - 0.01, 0.12), (q - 0.03, 0.12), (q - 0.03, 0.01), (0, 0.01)], along((x, y_, zb + 0.5 * (1 - ((x * x + (y_ - y(zb)) ** 2) / 3.9)) - 0.01), FWD), 28)
    for x, y_, q in ((-0.35, 2.55, 0.6), (0.75, 2.6, 0.45), (0.1, 1.6, 0.5), (-0.8, 1.2, 0.4)): wire([(x, y_, zb + 0.3), (x + 0.03, y_ - 0.02, zb - 0.25), (x + 0.1, y_ - q * 0.55, zb - 0.45), (x + 0.03, y_ - q, zb - 0.33)], 0.014)
    drape('quilt', [(0.9, 2.55, zb + 0.05), (0.95, 2.45, zb - 0.4), (1.0, 1.9, zb - 0.5), (0.95, 1.5, zb - 0.45)], (1, 0, 0.1), 0.5); drape('quilt', [(-0.5, 2.95, zb + 0.05), (-0.5, 2.9, zb - 0.35), (-0.55, 2.5, zb - 0.45)], (1, 0, -0.1), 0.45)
WING = [((0.0, 0.43, -7.0), (0.0, 0.36, 0.0), 0.62), ((-4.9, 0.42, -5.4), (-4.9, 0.38, -0.04), 0.5), ((-13.7, 0.4, -2.75), (-13.7, 0.38, -0.1), 0.3)]
WTIP = [WING[-1], ((-13.9, 0.4, -2.55), (-13.9, 0.38, -0.2), 0.2), ((-14.0, 0.4, -2.2), (-14.0, 0.38, -0.5), 0.07)]
def wing():
    r = random.Random(77); cs = [0.0, 0.1, 0.22, 0.34, 0.45, 0.57, 0.68, 0.8, 0.9, 1.0]; J = [r.uniform(0.0, 0.045) for _ in cs]; j_ = lambda c: float(np.interp(c, cs, J)); U0 = 0.055
    face = lambda u, c, w: foil_at(WING, UP, u, c, w)[0]; G = L_(sorted({round(q, 4) for a, b in zip(cs, cs[1:]) for q in np.linspace(a, b, 24)}), cs, cs[::3], [0.0, 0.5, 1.0])
    if hi():
        plated(WING, UP, [U0, 0.16, 0.27, 0.38, 0.5, 0.62, 0.74, 0.87, 1.0], [0.13, 0.32, 0.52, 0.7], [(0.42, 0.62, []), (0.63, 0.97, [(0.7, 0.85, 0.93)])], False, (1,), 0.13); foil('paint', WTIP, UP, 0, 1, 0.0, 30)
        for a, b in ((0.08, 0.3), (0.52, 0.7), (0.71, 0.96)):   # the slats' line; one of them gone, its bay open
            P = [foil_at(WING, UP, u, 0.115) for u in np.linspace(a, b, 40)]; strap('dark', [p for p, _ in P], [n for _, n in P], slab(0.03, 0.003, 0.001))
        V = [(foil_at(WING, UP, u, c)[0] + Vector((0, 0.003, 0)))[:] for u in np.linspace(0.31, 0.51, 30) for c in np.linspace(0.012, 0.115, 8)]; faces('dark', V, [(i * 8 + j, i * 8 + j + 1, i * 8 + 9 + j, i * 8 + 8 + j) for i in range(29) for j in range(7)], lambda _: UP)
        for u in np.linspace(0.32, 0.5, 9): P = [foil_at(WING, UP, u, c) for c in np.linspace(0.015, 0.11, 6)]; strap('primer', [p + n * 0.004 for p, n in P], [n for _, n in P], slab(0.04, 0.012, 0.003))
        for a, b in ((0.1, 0.41),): V = [(foil_at(WING, UP, u, c)[0] + Vector((0, 0.002, 0)))[:] for u in np.linspace(a, b, 30) for c in np.linspace(0.74, 0.985, 8)]; faces('dark', V, [(i * 8 + j, i * 8 + j + 1, i * 8 + 9 + j, i * 8 + 8 + j) for i in range(29) for j in range(7)], lambda _: UP); [strap('primer', [p + n * 0.003 for p, n in P], [n for _, n in P], slab(0.05, 0.02, 0.004)) for u in np.linspace(a + 0.01, b - 0.01, 8) for P in ([foil_at(WING, UP, u, c) for c in np.linspace(0.74, 0.97, 7)],)]
        for u, c in ((0.18, 0.3), (0.34, 0.33), (0.56, 0.36), (0.75, 0.4)): p, n = foil_at(WING, UP, u, c); lathe('alu', [(0.09, 0), (0.09, 0.004), (0.07, 0.006), (0.066, 0.001), (0.03, 0.001), (0.03, 0.006), (0, 0.006)], along(p, n), 28)
        for a, b in (((0.09, 0.6), (0.4, 0.6)), ((0.09, 0.24), (0.4, 0.24)), ((0.4, 0.24), (0.4, 0.6))): P = [foil_at(WING, UP, a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t) for t in np.linspace(0, 1, 40)]; strap('red_', [p + n * 0.0008 for p, n in P], [n for _, n in P], slab(0.035, 0.0012, 0.0004))
    else:
        S = [((lambda q, w: (tuple(q[0]), tuple(q[1]), w))((Vector(WING[0][0]).lerp(Vector(WING[1][0]), U0 * 13.9 / 4.9), Vector(WING[0][1]).lerp(Vector(WING[1][1]), U0 * 13.9 / 4.9)), 0.62 - 0.12 * U0 * 13.9 / 4.9))] + WING[1:]
        foil('paint', S + WTIP[1:] if kit.Q == 0 else [S[0], S[1], WTIP[1]], UP, 0, 1, caps=False, lv=(14, 8, 6)); V = [foil_at(WING, UP, 1.0, c, w)[0][:] for c, w in ()]
    # the torn root: ragged skins, the ribs and spars inside
    n = len(G); jag = (lambda c: 0.004 * noise.noise((c * 60, 3.3, 0.1))) if hi() else (lambda c: 0.0)
    for w, m in ((1, 'paint'), (-1, 'paint')):
        o = [face(max(0.0005, j_(c) + jag(c)), c, w) for c in G]; i_ = [face(U0 + 0.0002, c, w) for c in G]; V = [p[:] for p in o + i_]; f = [(j, j + 1, n + j + 1, n + j) for j in range(n - 1)]; faces(m, V, f, lambda _: (0, w, 0)); faces('primer', [(p - Vector((0, w * (0.004 if hi() else 0.012), 0)))[:] if k >= n else p[:] for k, p in enumerate(o + i_)], f, lambda _: (0, -w, 0))
    a = [face(U0, c, 1) for c in G]; b = [face(U0, c, -1) for c in G]; faces('primer', [p[:] for p in a + b], [(j, j + 1, n + j + 1, n + j) for j in range(n - 1)], lambda _: OUT)
    for c, l in ((0.2, 0.16), (0.63, 0.3)):   # its spars, standing out of it
        p, q = face(U0, c, 1), face(U0, c, -1); h = p.y - q.y - 0.03; m = (p + q) / 2
        if hi(): box('primer', m + Vector((0.42 + l / 2, 0, 0)), (0.84 + l, h - 0.036, 0.012), 0.002); [box('primer', m + Vector((0.42 + l / 2, s * (h / 2 - 0.01), 0)), (0.84 + l, 0.02, 0.13), 0.003) for s in (-1, 1)]; [lathe('primer', [(0.014, 0), (0.012, 0.007), (0, 0.008)], along(m + Vector((x, y_ * h, -0.006)), FWD), 8) for x in np.arange(0.1, 0.8 + l, 0.09) for y_ in (-0.32, 0.32)]
        elif kit.Q < 2: solid('primer', m + Vector((0.42 + l / 2, 0, 0)), (0.84 + l, h - (0.044 if kit.Q == 0 else 0), 0.03 if kit.Q == 0 else 0.08), ('x-',)); [solid('primer', m + Vector((0.42 + l / 2, s * (h / 2 - 0.01), 0)), (0.84 + l, 0.024, 0.13), ('x-',)) for s in (-1, 1) if kit.Q == 0]
    for z, l in ((-1.6, 0.5), (-2.4, 0.35), (-4.9, 0.6), (-5.3, 0.4)): wire([(-0.8, 0.42, z), (-0.3, 0.45, z), (0.02, 0.36, z - 0.05), (l * 0.4, 0.2, z + 0.02), (l * 0.42, 0.03, z + 0.08)], 0.02 if l > 0.45 else 0.014, 'alu' if l > 0.45 else 'wire')
    # a flap hanging off its tracks, the engine's broken pylon
    M = at((-4.0, 0.2, 0.4)) @ rx(0.4); F_ = [((-2.5, 0, -0.6), (-2.5, 0, 0.6), 0.14), ((2.5, 0, -0.6), (2.5, 0, 0.6), 0.16)]
    with frame(M):
        if hi(): plated(F_, UP, [0.0, 0.33, 0.66, 1.0], [0.14, 0.5, 0.97], None, False, (1,), 0.13)
        else: foil('paint', F_, UP, 0, 1, lv=(8, 6, 4))
    q = foil_at(WING, UP, 0.35, 0.05)[0]
    if hi(): box('paint', q + Vector((0, -0.05, -0.45)), (0.34, 0.3, 1.3), 0.06, rx(0.05), None, 4); box('dark', q + Vector((0, -0.05, -1.1)), (0.26, 0.22, 0.04), 0.01); [tube('alu', [q + Vector((x, y_, -1.0)), q + Vector((x * 1.2, y_ + 0.02, -1.2)), q + Vector((x * 1.8, y_ - 0.12, -1.34))], 0.022, 0.06, 10) for x, y_ in ((-0.08, 0.02), (0.07, -0.06))]
    elif kit.Q < 2: solid('paint', q + Vector((0, -0.05, -0.45)), (0.34, 0.3, 1.3), ('z+',))
def spin(key, make, n, c, a0=0.0):   # laid down n times round an axle along z
    for i in range(n): stamp(key, make, at(c) @ rz(a0 + i * math.tau / n))
COWL = Skin([(-2.0, 0.99, 0.99, 1.25, 2.0), (-1.2, 1.12, 1.12, 1.25, 2.0), (-0.2, 1.23, 1.23, 1.25, 2.0), (0.9, 1.28, 1.28, 1.25, 2.0), (1.6, 1.3, 1.3, 1.25, 2.0), (1.85, 1.28, 1.28, 1.25, 2.0), (1.96, 1.24, 1.24, 1.25, 2.0), (2.0, 1.19, 1.19, 1.25, 2.0)])
def engine():
    """the engine, its intake toward the tail (+z here); a door of its cowl torn off on the right, the core showing"""
    A = (0, 1.25, 0); GAP = (-1.0, 0.75, 28.0, 98.0)   # the opening: z from, to, angles
    ax = lambda q: at(A) @ Matrix.Identity(4); lath = lambda m, prof, n: kit.lathe_as(m, prof, at(A), n) if not hi() else lathe(m, prof, at(A), 96)
    inside_ = lambda f, z: GAP[0] < z < GAP[1] and GAP[2] < f < GAP[3]
    if hi():
        n, zs = 180, cut([-2.0, GAP[0], GAP[1], 1.5], 0.05); g = [(i / n) * 360 - 180 for i in range(n + 1)]
        V = [(COWL(f / 180, z))[:] for z in zs for f in g]; m = n + 1; F = [(i * m + j, i * m + j + 1, (i + 1) * m + j + 1, (i + 1) * m + j) for i in range(len(zs) - 1) for j in range(n) if not inside_((g[j] + g[j + 1]) / 2, (zs[i] + zs[i + 1]) / 2)]; faces('cowl', V, F, lambda c: (c.x, c.y - 1.25, 0))
        W = [(COWL(f / 180, z, -0.045))[:] for z in zs for f in g]; faces('primer', W, F, lambda c: (-c.x, 1.25 - c.y, 0))
        for f in GAP[2:4]: V = [COWL(f / 180, z, o)[:] for z in np.linspace(GAP[0], GAP[1], 30) for o in (0, -0.045)]; faces('alu', V, [(i * 2, i * 2 + 1, i * 2 + 3, i * 2 + 2) for i in range(29)], lambda c: Vector((0, 0, 1)).cross(Vector((c.x, c.y - 1.25, 0))) * (1 if f == GAP[3] else -1) * -1)
        for z, w in ((GAP[0], 1), (GAP[1], -1)): V = [COWL(f / 180, z, o)[:] for f in np.linspace(GAP[2], GAP[3], 30) for o in (0, -0.045)]; faces('alu', V, [(i * 2, i * 2 + 1, i * 2 + 3, i * 2 + 2) for i in range(29)], lambda _: (0, 0, w))
        for z in (-1.55, 1.3): P = [COWL(f / 180, z) for f in g[:-1]]; strap('dark', P, [Vector((p.x, p.y - 1.25, 0)) for p in P], slab(0.014, 0.0015, 0.0005), True); [dot(COWL(f / 180, z + s * 0.035), COWL.n(f / 180, z), 0.009, 'cowl') for f in np.arange(-180, 180, 4.5) for s in (-1, 1)]
        for f in (-100, -35, 178): P = [COWL(f / 180, z) for z in np.linspace(-1.55, 1.3, 40)]; strap('dark', P, [COWL.n(f / 180, z) for z in np.linspace(-1.55, 1.3, 40)], slab(0.014, 0.0015, 0.0005)); [latch(COWL((f + 1.5) / 180, z, 0.001), COWL.n(f / 180, z), Vector((0, -1, 0)), 1.2) for z in (-1.0, -0.3, 0.4, 1.0)] if f < 0 else None
        hatch(COWL, -0.6, -0.1, U(-80), U(-62), 0.05, 0.003, 0.09, None, 'cowl')
        for f in np.arange(GAP[2] + 5, GAP[3], 9): box('alu', COWL(f / 180, GAP[1] - 0.05, -0.05), (0.05, 0.05, 0.12), 0.01)
    else:
        Fg = L((-180, -150, -122, -96, -70, -44, -20, 4, GAP[2], 51, 75, GAP[3], 122, 150, 180), (-180, -135, -90, -45, -10, GAP[2], 63, GAP[3], 140, 180), (-180, -120, -60, 0, 60, 120, 180)); zs = L([-2.0, GAP[0], GAP[1], 1.5], [-2.0, GAP[0], GAP[1], 1.5], [-2.0, 0.6, 1.6]); m = len(Fg)
        keep = [(i, j) for i in range(len(zs) - 1) for j in range(m - 1) if kit.Q == 2 or not inside_((Fg[j] + Fg[j + 1]) / 2, (zs[i] + zs[i + 1]) / 2)]; F = [(i * m + j, i * m + j + 1, (i + 1) * m + j + 1, (i + 1) * m + j) for i, j in keep]
        faces('cowl', [COWL(f / 180, z)[:] for z in zs for f in Fg], F, lambda c: (c.x, c.y - 1.25, 0))
        if kit.Q < 2: faces('primer', [COWL(f / 180, z, -0.05)[:] for z in zs for f in Fg], F, lambda c: (-c.x, 1.25 - c.y, 0))
        if kit.Q < 2:   # the opening's edge, between the two
            for f in GAP[2:4]: faces('alu', [COWL(f / 180, z, o)[:] for z in GAP[:2] for o in (0, -0.05)], [(0, 1, 3, 2)], lambda c: Vector((0, 0, 1)).cross(Vector((c.x, c.y - 1.25, 0))) * (1 if f == GAP[3] else -1) * -1)
            G = [f for f in Fg if GAP[2] <= f <= GAP[3]]
            for z, w in ((GAP[0], 1), (GAP[1], -1)): faces('alu', [COWL(f / 180, z, o)[:] for f in G for o in (0, -0.05)], [(i * 2, i * 2 + 1, i * 2 + 3, i * 2 + 2) for i in range(len(G) - 1)], lambda _: (0, 0, w))
    # the lip and the duct behind it, the fan
    z_ = L_(1.5, 1.5, 1.5, 1.6); lip = [(COWL.at(z)[0], z) for z in L_([1.5, 1.58, 1.66, 1.74, 1.81, 1.87, 1.92, 1.96, 1.985, 2.0], [1.5, 1.8, 1.96, 2.0], [1.5, 1.9, 2.0], [1.6, 2.0])] + L_([(1.15, 2.0), (1.11, 1.985), (1.08, 1.95), (1.065, 1.88), (1.06, 1.78)], [(1.13, 1.99), (1.07, 1.9)], [(1.08, 1.93)], [(1.1, 1.95)])
    A_ = [i * math.tau / 180 for i in range(180)] if hi() else [rad(f) for f in Fg[:-1]]; n = len(A_); V = lambda P: [(math.sin(a) * r, 1.25 + math.cos(a) * r, z) for r, z in P if r > 0 for a in A_] + [(0, 1.25, z) for r, z in P if r <= 0]
    Q_ = lambda k, tip=False: [(i * n + j, i * n + (j + 1) % n, (i + 1) * n + (j + 1) % n, (i + 1) * n + j) for i in range(k - 1 - tip) for j in range(n)] + ([((k - 2) * n + j, (k - 2) * n + (j + 1) % n, (k - 1) * n) for j in range(n)] if tip else [])
    faces('lip', V(lip), Q_(len(lip)), lambda c: Vector((c.x, c.y - 1.25, 0)).normalized() * (1 if math.hypot(c.x, c.y - 1.25) > L_(1.12, 1.12, 1.07, 1.0) else -1) + Vector((0, 0, max(0.0, c.z - 1.9) * 25)))
    e = lip[-1]; D = [e, (1.075, 1.6), (1.09, 1.38)] if kit.Q != 2 else [e, (1.08, 1.45)]; faces('grey_', V(D), Q_(len(D)), lambda c: (-c.x, 1.25 - c.y, 0)); faces('dark', V([(1.09, 1.36), (0.0, 1.36)] if hi() else [(1.09, L(1.38, 1.38, 1.45)), (0.0, L(1.38, 1.38, 1.45))]), Q_(2, True), lambda _: AFT)
    def blade():
        R0 = (0.33, 0.55, 0.8, 1.055); tw = (0.55, 0.75, 0.95, 1.12); ch = (0.2, 0.25, 0.29, 0.3)
        if hi():
            V = []
            for r, a, c in zip(np.linspace(0.3, 1.055, 18), np.interp(np.linspace(0.3, 1.055, 18), R0, tw), np.interp(np.linspace(0.3, 1.055, 18), R0, ch)): V += [(math.sin(a) * c * q + 0.02 * math.cos(q * math.pi), r, 1.52 + math.cos(a) * c * q + g) for g in (0.004, -0.004) for q in np.linspace(-0.5, 0.5, 7)]
            F = [(i * 14 + j, i * 14 + j + 1, i * 14 + 15 + j, i * 14 + 14 + j) for i in range(17) for j in list(range(6)) + list(range(7, 13))]; faces('fan', V, F[:0] + [q for q in F if q[0] % 14 < 6], lambda _: AFT); faces('fan', V, [q for q in F if q[0] % 14 > 6], lambda _: FWD)
        elif kit.Q == 0: V = [(math.sin(a) * c * q, r, 1.52 + math.cos(a) * c * q) for r, a, c in ((0.3, 0.55, 0.2), (1.055, 1.12, 0.3)) for q in (-0.5, 0.5)]; faces('fan', V, [(0, 1, 3, 2)], lambda _: AFT)
    if kit.Q in (None, 0): spin('blade', blade, 22, A)
    kit.lathe_as('spinner', [(0.33, 1.5), (0.31, 1.55), (0.22, 1.72), (0.1, 1.83), (0.0, 1.86)] if kit.Q != 2 else [(0.33, 1.45), (0.0, 1.86)], at(A), L_(48, 10, 7, 5))
    # the core in the opening, its pipes; the nozzles
    if kit.Q != 2:
        core = [(0.98, -1.0), (0.72, -0.98), (0.62, -0.6), (0.6, 0.1), (0.7, 0.5), (0.98, 0.74)]; faces('burnt', V(core), Q_(len(core)), lambda c: (c.x, c.y - 1.25, 0))
        for z, w in ((-0.985, 1), (0.735, -1)): faces('primer', V([(0.97, z), (COWL.at(z)[0] - 0.03, z)]), Q_(2), lambda _: (0, 0, w))   # (the walls at its ends, out to the cowl)
        for f in (36, 52, 68, 84):
            r = 0.68; P = [Vector((math.sin(rad(f + q)) * (r + o), 1.25 + math.cos(rad(f + q)) * (r + o), z)) for z, q, o in ((-0.9, 0, 0.06), (-0.4, 4, 0.0), (0.05, -5, 0.01), (0.55, 3, 0.1))]
            if hi(): wire(P, 0.026 if f != 52 else 0.045, 'alu'); [ring('dark', p, (0, 0, 1), 0.03, 0.006, 18, 6) for p in P[1:3]]
            elif kit.Q == 0: wire(P, 0.035 if f != 52 else 0.05, 'alu')
        if hi():
            for z in (-0.75, -0.2, 0.2): faces('steel', V([(0.645, z), (0.69, z), (0.69, z + 0.025), (0.645, z + 0.025)]), Q_(4), lambda c: (c.x, c.y - 1.25, 0)); [nut((math.sin(a) * 0.675, 1.25 + math.cos(a) * 0.675, z - 0.002), FWD, 0.009) for a in np.arange(0.3, 2.0, 0.07)]
            for z, f, s in ((-0.55, 75, (0.24, 0.2, 0.3)), (0.1, 45, (0.2, 0.18, 0.26)), (0.25, 80, (0.16, 0.2, 0.2))): box('grey_', (math.sin(rad(f)) * 0.72, 1.25 + math.cos(rad(f)) * 0.72, z), s, 0.03, rz(-rad(f)), None, 3)
            for i in range(9): f = 32 + i * 7.5; wire([(math.sin(rad(f)) * 0.78, 1.25 + math.cos(rad(f)) * 0.78, -0.8), (math.sin(rad(f + 5)) * 0.8, 1.25 + math.cos(rad(f + 5)) * 0.8, -0.1), (math.sin(rad(f - 3)) * 0.82, 1.25 + math.cos(rad(f - 3)) * 0.82, 0.55)], 0.009)
    N = [(0.99, -2.0), (0.95, -2.0), (0.93, -1.7)] if kit.Q != 2 else [(0.99, -2.0), (0.6, -1.8)]; faces('alu', V(N), Q_(len(N)), lambda c: (-c.x * 0.6, (1.25 - c.y) * 0.6, -1)); faces('dark', V([(0.94, -1.72), (0.5, -1.72)]), Q_(2), lambda _: FWD) if kit.Q != 2 else None
    K = L_([(0.62, -1.7), (0.6, -1.95), (0.52, -2.12), (0.5, -2.12), (0.48, -2.0)], [(0.62, -1.7), (0.52, -2.12), (0.46, -2.0)], [(0.62, -1.7), (0.5, -2.12)], [(0.6, -1.8), (0.4, -2.12)]); faces('burnt', V(K), Q_(len(K)), lambda c: (c.x, c.y - 1.25, 0) if math.hypot(c.x, c.y - 1.25) > 0.495 else (-c.x, 1.25 - c.y, -0.2))
    C_ = L_([(0.47, -2.0), (0.33, -2.02), (0.3, -2.12), (0.2, -2.3), (0.08, -2.4), (0.0, -2.41)], [(0.47, -2.0), (0.32, -2.02), (0.2, -2.3), (0.0, -2.41)], [(0.5, -2.1), (0.0, -2.41)], [(0.4, -2.12), (0.0, -2.41)]); faces('burnt', V(C_), Q_(len(C_), True), lambda c: (c.x * 0.7, (c.y - 1.25) * 0.7, -1))
    # what's left of its pylon on top
    if hi(): box('cowl', (-0.12, 2.5, -0.2), (0.3, 0.16, 1.5), 0.04, rz(0.1), None, 3); box('dark', (-0.12, 2.585, -0.2), (0.22, 0.02, 1.36), 0.004); [box('steel', (-0.12, 2.6, z), (0.18, 0.08, 0.1), 0.01) for z in (-0.7, 0.3)]
    elif kit.Q < 2: solid('cowl', (-0.12, 2.49, -0.2), (0.3, 0.18, 1.5), ('y-',))

MAKE = dict(tail=tail, aft=aft, fwd=fwd, wing=wing, engine=engine)
def parts():
    for n, make in MAKE.items():
        with joint(n), frame(TURN): make()
def build(): parts(); return kit.finish()

# ---- its paint ----------------------------------------------------------------------------------------------------------------------
NAVY, WHITE = (0.03, 0.085, 0.24), (0.72, 0.72, 0.69)
def paints(P):
    works.paints(P, {}); P.ROOMY = ('lining', 'bin', 'blind', 'shade', 'seam', 'pale', 'front', 'carpet', 'cloth', 'mask', 'zinc', 'quilt', 'duct', 'wire')   # (the cabin's light enough to see a man against its walls)
    if hasattr(P, 'wreck'): return
    P.wreck = base_ = P.surface
    def attr(t, k): return t.n('Attribute', attribute_type='OBJECT', attribute_name=k).outputs['Fac']
    def ends(t):   # how near a torn end it is, 0 to 1
        x = t.xyz(t.pos())[0]; a = t.step(x, 3.0, 0.4); b = t.step(t.m('SUBTRACT', attr(t, 'end'), x), 3.0, 0.4); return t.sat(t.add(t.mul(a, attr(t, 'tore')), t.mul(b, attr(t, 'torn'))))
    def soot(t): n = t.noise(1.0, 6, 0.7, t.pos((0.9, 2.2, 2.2))); return t.mul(t.step(t.add(n, t.mul(ends(t), 0.42)), 0.62, 0.95), 0.85)
    def coat_(t, c, rough=0.42, wear=0.55, dust=0.55, streaks=0.8, scorch=True):
        a, b = t.noise(1.1, 5, 0.62), t.noise(150, 3, 0.7); r = t.geo('Random Per Island'); col = t.mix(1.0, c, t.add(0.9, t.add(t.mul(a, 0.12), t.mul(r, 0.05))), 'MULTIPLY')
        scr = t.step(t.noise(1.0, 5, 0.75, t.pos((1.3, 26, 26))), 0.62, 0.72); low = t.step(t.height(), 1.5, 0.3); k = t.mul(scr, t.add(0.12, t.mul(low, t.lerp(attr(t, 'white'), 0.2, 0.65)))); col = t.mix(k, col, (0.4, 0.4, 0.4))   # (scraped along the ground)
        col, paint, rough, metal, h = P.weather(t, col, None, t.add(rough, t.mul(t.m('SUBTRACT', a, 0.5), 0.16)), t.mul(k, 0.5), t.mul(b, 0.06), wear=wear, dust=dust, streaks=streaks, rust=0.0, bare=(0.5, 0.5, 0.5), primer=(0.33, 0.35, 0.15), ao_d=0.04)
        mud = t.mul(t.step(t.add(t.noise(2.2, 7, 0.7, t.pos((0.6, 1.4, 1.4))), t.mul(low, t.lerp(attr(t, 'white'), 0.06, 0.3))), 0.62, 0.78), low); col = t.mix(t.mul(mud, 0.8), col, (0.2, 0.15, 0.1)); rough = t.lerp(mud, rough, 0.92)
        if scorch: q = soot(t); col = t.mix(q, col, (0.022, 0.02, 0.018)); rough = t.lerp(q, rough, 0.88); metal = t.mul(metal, t.inv(q))
        return col, 0.0, rough, metal, h
    def surface(t, n):
        if n == 'paint':   # white over a grey belly, a navy line along the side, by its height; the wing's grey
            y = t.height(); f = attr(t, 'white'); band = lambda a, b: t.mul(t.step(y, a, a + 0.012), t.step(y, b + 0.012, b)); c = t.mix(band(0.89, 1.21), t.mix(t.step(y, 0.62, 0.6), WHITE, (0.36, 0.37, 0.385)), NAVY); c = t.mix(band(0.79, 0.84), c, (0.42, 0.05, 0.035)); return coat_(t, t.mix(f, (0.4, 0.41, 0.42), c))
        if n == 'livery': return coat_(t, NAVY, 0.36, 0.5, 0.2)
        if n == 'cowl': return coat_(t, WHITE, 0.4, 0.7, 0.5, 0.8, False)
        if n == 'dome': return coat_(t, (0.3, 0.31, 0.32), 0.5, 0.4, 0.5, 0.4, False)
        if n in ('primer', 'zinc'): f, g = t.noise(3, 5, 0.65), t.noise(60, 4, 0.7); c = t.mix(f, (0.3, 0.34, 0.13), (0.23, 0.265, 0.11)) if n == 'primer' else t.mix(f, (0.56, 0.6, 0.36), (0.47, 0.51, 0.29)); q = soot(t); col, p, r, m, h = P.weather(t, c, None, 0.62, 0.0, t.mul(g, 0.1), wear=0.35, dust=0.35, streaks=0.4, rust=0.0, bare=(0.5, 0.5, 0.5), primer=(0.36, 0.37, 0.3), ao_d=0.05); return t.mix(q, col, (0.025, 0.022, 0.018)), 0.0, t.lerp(q, r, 0.9), 0.0, h
        if n == 'alu': f, g = t.noise(20, 5, 0.7), t.noise(110, 3, 0.6); return t.mix(t.mul(soot(t), 0.6), t.mix(f, (0.52, 0.52, 0.53), (0.33, 0.33, 0.34)), (0.05, 0.045, 0.04)), 0.0, t.add(0.32, t.mul(g, 0.25)), 0.75, t.mul(f, 0.25)
        if n == 'lip': f, g = t.noise(9, 5, 0.7), t.noise(80, 3, 0.6); return P.weather(t, t.mix(f, (0.6, 0.6, 0.61), (0.44, 0.44, 0.45)), None, t.add(0.2, t.mul(g, 0.2)), 0.85, t.mul(f, 0.1), wear=0.0, dust=0.6, streaks=0.3, rust=0.0)
        if n in ('lining', 'bin'):
            a, b = t.noise(1.9, 6, 0.68), t.noise(70, 4, 0.7); c = (0.9, 0.885, 0.845) if n == 'lining' else (0.9, 0.895, 0.875); c = t.mix(t.mul(t.step(a, 0.45, 0.78), 0.3), c, (0.68, 0.62, 0.52)); ao = t.ao(0.06); c = t.mix(t.mul(t.step(ao, 0.92, 0.45), 0.65), c, (0.1, 0.085, 0.065)); run = t.noise(1.0, 5, 0.7, t.fall(9, 0.9)); c = t.mix(t.mul(t.step(run, 0.56, 0.78), 0.3), c, (0.3, 0.25, 0.18))
            q = t.mul(soot(t), 0.8); low = t.step(t.height(), 0.7, 0.35); c = t.mix(t.mul(low, t.mul(a, 0.7)), c, (0.32, 0.26, 0.18)); return t.mix(q, c, (0.03, 0.027, 0.023)), 0.0, t.add(0.5, t.mul(b, 0.25)), 0.0, t.mul(b, 0.1)
        if n == 'blind': return t.mix(t.noise(6, 4, 0.6), (0.8, 0.78, 0.72), (0.68, 0.65, 0.57)), 0.0, 0.55, 0.0, 0.0
        if n == 'shade': return t.mix(t.noise(6, 4, 0.6), (0.92, 0.9, 0.84), (0.82, 0.79, 0.71)), 0.0, 0.55, 0.0, 0.0
        if n == 'seam': return (0.58, 0.57, 0.54), 0.0, 0.7, 0.0, 0.0
        if n == 'front': f = t.noise(3.0, 5, 0.6); return t.mix(t.mul(t.step(f, 0.5, 0.8), 0.3), (0.95, 0.945, 0.92), (0.86, 0.84, 0.78)), 0.0, 0.6, 0.0, 0.0   # (the wall at the cabin's nose end: near white, as a man there is seen against it in the cabin's deepest shade)
        if n == 'pale': f, g = t.noise(2.2, 6, 0.68), t.noise(60, 4, 0.7); c = t.mix(t.mul(t.step(f, 0.48, 0.78), 0.35), (0.86, 0.88, 0.78), (0.6, 0.6, 0.46)); ao = t.ao(0.06); return t.mix(t.mul(t.step(ao, 0.92, 0.45), 0.5), c, (0.16, 0.16, 0.1)), 0.0, t.add(0.5, t.mul(g, 0.2)), 0.0, t.mul(g, 0.1)   # (a bulkhead's primer; the soldier in the aft cabin's far end stands before it)
        if n == 'glass': f = t.noise(9, 6, 0.75); return t.mix(t.step(f, 0.5, 0.75), (0.018, 0.022, 0.026), (0.09, 0.085, 0.075)), 0.0, t.add(0.14, t.mul(f, 0.4)), 0.0, 0.0
        if n == 'pane': return surface(t, 'glass')
        if n == 'carpet':
            a, b = t.noise(1.5, 6, 0.7), t.noise(140, 4, 0.8); c = t.mix(t.step(b, 0.4, 0.62), (0.38, 0.4, 0.43), (0.5, 0.515, 0.54)); d = t.sat(t.add(t.mul(ends(t), 0.9), t.step(a, 0.5, 0.72))); c = t.mix(t.mul(d, 0.85), c, t.mix(b, (0.62, 0.56, 0.46), (0.5, 0.44, 0.345))); ao = t.ao(0.12); return t.mix(t.mul(t.step(ao, 0.95, 0.45), 0.6), c, (0.2, 0.175, 0.14)), 0.0, 0.95, 0.0, t.mul(b, 0.7)
        if n == 'soil': f, g = t.noise(4, 7, 0.75), t.noise(40, 5, 0.75); return t.mix(f, (0.19, 0.14, 0.09), (0.09, 0.066, 0.043)), 0.0, 0.97, 0.0, t.add(t.mul(f, 3.0), t.mul(g, 1.5))
        if n == 'quilt': f, g = t.noise(7, 5, 0.7), t.noise(60, 4, 0.7); ao = t.ao(0.05); c = t.mix(t.step(f, 0.35, 0.7), (0.62, 0.55, 0.36), (0.44, 0.35, 0.18)); return t.mix(t.mul(t.step(ao, 0.95, 0.4), 0.6), c, (0.1, 0.075, 0.04)), 0.0, 0.5, 0.0, t.mul(g, 0.9)
        if n == 'duct': f = t.noise(9, 5, 0.7); ao = t.ao(0.02); return t.mix(t.step(ao, 0.95, 0.4), t.mix(f, (0.5, 0.5, 0.48), (0.36, 0.34, 0.3)), (0.08, 0.075, 0.065)), 0.0, 0.5, 0.2, t.mul(f, 0.2)
        if n in ('fabric', 'cloth'): f, g = t.noise(5, 5, 0.7), t.noise(170, 3, 0.8); ao = t.ao(0.05); c = t.mix(f, (0.035, 0.07, 0.17), (0.055, 0.085, 0.15)) if n == 'fabric' else t.mix(f, (0.6, 0.59, 0.55), (0.42, 0.38, 0.31)); c = t.mix(t.mul(t.step(t.noise(2.2, 6, 0.7), 0.5, 0.72), 0.55), c, (0.16, 0.13, 0.09)); return t.mix(t.mul(t.step(ao, 0.95, 0.4), 0.7), c, (0.02, 0.018, 0.016)), 0.0, 0.93, 0.0, t.mul(g, 0.6)
        if n == 'wire': r = t.geo('Random Per Island'); pick = lambda a: t.m('GREATER_THAN', r, a); c = t.mix(pick(0.25), (0.42, 0.04, 0.03), (0.5, 0.36, 0.05)); c = t.mix(pick(0.45), c, (0.55, 0.54, 0.5)); c = t.mix(pick(0.62), c, (0.04, 0.1, 0.26)); c = t.mix(pick(0.8), c, (0.03, 0.03, 0.03)); return c, 0.0, 0.55, 0.0, 0.0
        if n == 'mask': return (0.75, 0.42, 0.03), 0.0, 0.45, 0.0, 0.0
        if n == 'fan': f, g = t.noise(6, 5, 0.7), t.noise(90, 4, 0.7); e = t.edge(0.012); ao = t.ao(0.08); c = t.mix(f, (0.17, 0.17, 0.178), (0.105, 0.105, 0.11)); c = t.mix(t.mul(e, 0.6), c, (0.5, 0.5, 0.5)); return t.mix(t.mul(t.step(ao, 0.95, 0.35), 0.7), c, (0.02, 0.02, 0.02)), 0.0, t.add(0.32, t.mul(g, 0.2)), 0.7, t.mul(f, 0.15)
        if n == 'spinner':
            x = t.xyz(t.pos()); y, z = x[1], t.add(x[2], -1.25); r = t.m('SQRT', t.add(t.mul(y, y), t.mul(z, z))); a = t.m('DIVIDE', t.m('ARCTAN2', y, z), math.tau); s = t.m('ABSOLUTE', t.m('SUBTRACT', t.m('FRACT', t.add(t.add(a, 1.0), t.mul(r, 3.6))), 0.5)); return t.mix(t.step(s, 0.075, 0.06), (0.06, 0.062, 0.066), (0.7, 0.7, 0.68)), 0.0, 0.45, 0.0, 0.0
        if n == 'burnt': f, g = t.noise(6, 5, 0.65), t.noise(40, 4, 0.7); return t.mix(t.step(f, 0.35, 0.7), (0.19, 0.165, 0.14), (0.07, 0.062, 0.057)), 0.0, t.add(0.38, t.mul(g, 0.3)), 0.7, t.mul(g, 0.3)
        return base_(t, n)
    P.surface = surface
LOOK_ = {'tail': (1, 0, 1, 10.0), 'aft': (1, 1, 1, 14.0), 'fwd': (1, 1, 0, 0.0), 'wing': (0, 0, 0, 0.0), 'engine': (1, 0, 0, 0.0)}   # its joints: white (or the wing's grey), torn at x 0, at its far end, where that is
def dress(P, give=None):
    paints(P)
    for o in bpy.context.scene.objects:
        if o.get('joint') in LOOK_:
            for k, v in zip(('white', 'tore', 'torn', 'end'), LOOK_[o['joint']]): o[k] = float(v)
    P.dress(give)
    for m in (bpy.data.materials.get(f'{n}.normal') for n in ('front', 'seam')):   # the nose end's wall leans back 30 degrees in the light alone: upright it faces away from every opening, and stayed too dark to see a man against
        if not m or 'leans' in m: continue
        N_ = m.node_tree; b = next(n for n in N_.nodes if n.type == 'BUMP').inputs['Normal']; a, q = (N_.nodes.new('ShaderNodeVectorMath') for _ in 'ab'); a.operation, q.operation = 'ADD', 'NORMALIZE'; a.inputs[1].default_value = (0, 0, math.tan(math.radians(30)))
        N_.links.new(b.links[0].from_socket, a.inputs[0]); N_.links.new(a.outputs[0], q.inputs[0]); N_.links.new(q.outputs[0], b); m['leans'] = 1
PLAIN = dict(works.PLAIN, livery=(*NAVY, 0.4, 0), primer=(0.28, 0.32, 0.13, 0.6, 0), alu=(0.5, 0.5, 0.5, 0.4, 0.5), lip=(0.6, 0.6, 0.6, 0.3, 0.8), lining=(0.86, 0.845, 0.8, 0.6, 0), bin=(0.88, 0.87, 0.85, 0.5, 0), blind=(0.75, 0.73, 0.67, 0.5, 0), shade=(0.87, 0.85, 0.78, 0.5, 0), seam=(0.58, 0.57, 0.54, 0.7, 0), front=(0.93, 0.925, 0.9, 0.6, 0), pale=(0.8, 0.82, 0.7, 0.5, 0), glass=(0.02, 0.025, 0.03, 0.15, 0), carpet=(0.43, 0.445, 0.47, 0.95, 0), zinc=(0.5, 0.54, 0.32, 0.6, 0), soil=(0.15, 0.11, 0.07, 0.95, 0), quilt=(0.55, 0.47, 0.28, 0.5, 0),
    duct=(0.45, 0.44, 0.42, 0.5, 0), fabric=(0.04, 0.075, 0.16, 0.9, 0), cloth=(0.55, 0.53, 0.48, 0.9, 0), wire=(0.3, 0.2, 0.05, 0.6, 0), mask=(0.75, 0.42, 0.03, 0.5, 0), fan=(0.14, 0.14, 0.15, 0.4, 0.6), spinner=(0.06, 0.062, 0.066, 0.4, 0), cowl=(*WHITE, 0.4, 0), dome=(0.3, 0.31, 0.32, 0.5, 0), burnt=(0.13, 0.115, 0.1, 0.5, 0.6), paint=(*WHITE, 0.4, 0))
FLOOR, CAMO = 0.0, 'vael'
APART = 40.0   # (metres between its parts as they're baked: at 20 the tail stood in the front cabin's nose, and shaded its end wall)
PLACE = {'tail': (0, 0, 1.4), 'aft': (12, 0, 0), 'fwd': (35, 0, -1.2), 'wing': (26, 0, -3), 'engine': (45, 0, 8)}   # as wreckColliders has them
VIEWS = dict(all=((14, 9, 34), (27, 1.5, -1), 24), aft=((8.2, 1.9, 5.6), (13.0, 1.4, 0.2), 28), seatsf=((36.6, 1.85, -1.6), (40.2, 1.0, 0.1), 26), front=((49.5, 1.95, -1.2), (54.0, 1.45, -1.2), 22), mouth=((9.3, 1.75, 0.3), (15, 1.5, 0), 26), cabin=((15.4, 1.95, 0.2), (24, 1.5, 0), 20), out=((24.4, 1.95, 0.1), (14, 1.5, 0), 20), fwd=((30.6, 1.9, 2.6), (37.0, 1.5, -1.0), 28), cabinf=((38.0, 1.95, -1.1), (54, 1.4, -1.2), 20), side=((46, 2.6, 13), (46, 1.6, -1.2), 26), nose=((63.5, 2.2, 5.0), (56.0, 1.3, -1.2), 34), tail=((-7, 3.2, 11), (4.0, 4.2, 1.4), 28), bulk=((13.6, 1.8, 4.2), (8.6, 1.5, 1.4), 34), wing=((31.6, 3.6, 2.4), (28.6, 0.3, -7.5), 26), root=((32.5, 1.3, -0.2), (29.4, 0.4, -3.6), 34), engine=((41.6, 1.9, 11.2), (45.0, 1.2, 8.0), 34), core=((47.2, 2.2, 11.6), (45.1, 1.4, 8.4), 40), seats=((41.0, 1.8, -1.9), (43.6, 1.0, 0.3), 30))
def assemble(by, B):
    for j, p in PLACE.items():
        for o in by.get(j, ()): o.matrix_world = B @ at(p) @ B.inverted()

if __name__ == '__main__': works.save(build)
