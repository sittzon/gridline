"""What the two makes of the HC-40 HAULER share, at full detail and as the game's levels: a hollow fuselage with its doorways cut
and its tail open over the ramp, the cabin in it, the ramp, the rotor heads and blades, the belly's hooks. theli.py (the
Vael's) and thelib.py (the Kessar's) give the outline, the panes, the windows and what's bolted on. The design and every
point are build_models.py's (HC_*, build_transport): the game hangs the ramp, the rotors and the guns on them, and
shared/vehicles.js its hitboxes. What both have alike (cabin, ramp, rotors, hooks) takes one place on their sheet."""
import math, sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *
from air import *
import kit

LIT = {'pane': 'glass'}   # (low.py: the windows are a mesh of their own, as the game draws them)
ROUND, CAPS = 1.2, 0.4
HUB_F, HUB_R, BLADES = (0, 3.75, -4.9), (0, 4.85, 5.2), 3
RAMP, RAMP_LEN, SHUT = (0, 1.05, 4.4), 2.2, math.radians(37)   # the ramp's hinge, its length, how far up it closes
GUN, HOOKS, FLOOR = (1.6, 2.0, -3.95), (-2.2, 0.0, 2.2), 1.0
DOOR = (-4.35, -3.55, RAMP[1], 2.70)   # the crew door and the escape hatch opposite it: z0, z1, y0, y1
END, WALL = 6.2, 0.045   # where the tail's inside ends; how thick the skin and its lining are
UP, FWD, AFT, OUT = (0, 1, 0), (0, 0, -1), (0, 0, 1), (1, 0, 0)
BOTH = [Matrix.Identity(4), Matrix.Diagonal((-1, 1, 1, 1))]
Y = lambda y: ('y', y)
def ybot(z): return RAMP[1] + (z - RAMP[2]) * math.tan(SHUT)   # the tail's lower edge: the closed ramp's line

def riv(p, n, r=0.008, mat='paint'):   # a rivet, plainer than the kit's: there are many, and the two makes share a sheet
    if hi(): stamp('riv', lambda: lathe('m', [(1.0, -0.1), (0.84, 0.44), (0, 0.72)], None, 7), along(p, n) @ Matrix.Scale(r, 4), {'m': mat})
class Skin(Skin):
    """air.py's, its seams wide and its rivets few and large enough to be seen on a sheet that carries two aircraft"""
    def patch(s, mat, z0, z1, a, b, out=0.0, gap=0.0042, depth=0.009, lip=0.003, *k, **w): super().patch(mat, z0, z1, a, b, out, gap, depth, lip, *k, **w)
    def rivets(s, z0, z1, a, b, inset=0.022, pitch=0.085, r=0.0078, sides='tbfr', mat='paint', make=None, out=0.0): super().rivets(z0, z1, a, b, inset, pitch, r, sides, mat, make or riv, out)
class Hood(Skin):
    """a fairing on the roof: rounded over, next to flat under (low: how far down it goes)"""
    def __init__(s, st, low, x0=0.0): s.under = low; super().__init__(st, x0)
    def sec(s, z):
        k = round(z, 5)
        if k not in s._c:
            a, b, y, n = s.at(z); si, co = np.sin(TS), np.cos(TS); x = a * np.abs(si) ** (2 / n); v = y + np.where(co > 0, b, min(b, s.under)) * np.sign(co) * np.abs(co) ** (2 / n); x[0] = x[-1] = 0
            l = np.concatenate([[0], np.cumsum(np.hypot(np.diff(x), np.diff(v)))]); s._c[k] = (x, v, l / l[-1], l[-1])
        return s._c[k]

class Hull(Skin):
    """the fuselage. A line along it (run(f)) is named by how far round it lies amidships; past the ramp's hinge those above the
    tail's lower edge draw together over it"""
    def __init__(s, st): super().__init__(st); s.f0 = s.by(RAMP[1], 0.0)
    def bot(s, z): return s.by(ybot(z) if z > RAMP[2] else RAMP[1], z)
    def run(s, f):
        if isinstance(f, tuple): f = s.by(f[1], 0.0)
        def g(z):
            if z <= -4.8: return f
            q = s.bot(z); return f * q / s.f0 if f <= s.f0 else 1 - (1 - f) * (1 - q) / (1 - s.f0)
        return g
    def ang(s, t):   # a line at t degrees round from level (the panes' edges)
        q = math.sin(math.radians(t)); return lambda z: (lambda a, b, y, n: s.by(y + b * math.copysign(abs(q) ** (2 / n), q), z))(*s.at(z))

class above:
    """what's set on the roof (with above(BODY): ...): its underside kept up inside the roof's thickness, so that none of it comes down into the
    cabin. At the far level the cabin is a picture on a wall, and nothing is moved"""
    def __init__(s, B): s.B = B
    def __enter__(s): s.n = len(kit.PARTS); s.k = {k: len(b[0]) for k, b in kit.BINS.items()}
    def __exit__(s, *e):
        if kit.Q == 2: return
        Z, X = np.linspace(-6.4, END + 0.02, 420), np.linspace(0, 1.44, 145); T = np.empty((len(Z), len(X)))
        for i, z in enumerate(Z): x, v, _, _ = s.B.sec(z); k = int(np.argmax(x)) + 1; T[i] = np.interp(X, x[:k], v[:k]) - WALL * 0.45
        def lift(v):
            i = np.where((v[:, 1] > 2.5) & (v[:, 1] < 3.12) & (np.abs(v[:, 0]) < 1.4) & (v[:, 2] > -6.4) & (v[:, 2] < END + 0.02))[0]
            if len(i): a, b = (v[i, 2] - Z[0]) / (Z[1] - Z[0]), np.abs(v[i, 0]) / (X[1] - X[0]); p, q = np.minimum(a.astype(int), len(Z) - 2), np.minimum(b.astype(int), len(X) - 2); a, b = a - p, b - q; v[i, 1] = np.maximum(v[i, 1], (T[p, q] * (1 - b) + T[p, q + 1] * b) * (1 - a) + (T[p + 1, q] * (1 - b) + T[p + 1, q + 1] * b) * a)
        for p in kit.PARTS[s.n:]: lift(p['v'])
        for k, b in kit.BINS.items(): [lift(v) for v in b[0][s.k.get(k, 0):]]

def orient(v, f, want):   # faces turned so that they look the way want(a place on them) points
    out = []
    for q in f:
        a, b, c = (Vector(v[i]) for i in q[:3]); m = sum((Vector(v[i]) for i in q), Vector()) / len(q); k = (b - a).cross(c - a)
        if k.length < 1e-12 and len(q) > 3: k = (c - a).cross(Vector(v[q[3]]) - a)
        out.append(q if k.dot(want(m)) > 0 else q[::-1])
    return out
def grid(sk, mat, zs, fs, out=0.0, inward=False, skip=None, marks=()):
    """the right half of a skin between the lines fs (functions of z) at the places zs, out from it; skip(z, y): what's cut out of it.
    The cells a mark (z0, z1, y0, y1) touches have a place of their own on the sheet, left and right"""
    v, rows = [], []
    for z in zs:
        if sk.at(z)[0] < 0.03: rows.append([len(v)] * len(fs)); v.append((sk.x0, float(sk.at(z)[2]), z)); continue
        rows.append(list(range(len(v), len(v) + len(fs)))); v += [sk(f(z), z, out)[:] for f in fs]
    A, B_ = [], []
    for i in range(len(zs) - 1):
        for j in range(len(fs) - 1):
            q = tuple(dict.fromkeys((rows[i][j], rows[i][j + 1], rows[i + 1][j + 1], rows[i + 1][j]))); y = [v[a][1] for a in q]; m = sum((Vector(v[a]) for a in q), Vector()) / len(q)
            if len(q) < 3 or skip and skip(m.z, m.y): continue
            Q_ = [q]
            if not hi() and len(q) == 4:   # (cut across the way the skin itself is shortest: its lining, off it by a little, is cut the same way and can't come through)
                a, b, c, d = (sk(fs[k](zs[h]), zs[h]) for h, k in ((i, j), (i, j + 1), (i + 1, j + 1), (i + 1, j))); Q_ = [(q[0], q[1], q[2]), (q[0], q[2], q[3])] if (a - c).length <= (b - d).length else [(q[0], q[1], q[3]), (q[1], q[2], q[3])]
            (B_ if any(zs[i] < b and zs[i + 1] > a and min(y) < d and max(y) > c for a, b, c, d in marks) else A).extend(Q_)
    w = -1 if inward else 1; want = lambda m: Vector((m.x - sk.x0, m.y - sk.at(m.z)[2], 0.0)) * w + Vector((0, 0, (-1 if m.z < (sk.z0 + sk.z1) / 2 else 1) * w * 1e-3))
    for f, ctx in ((A, None), (B_, own())):
        if not f: continue
        at_ = {a: k for k, a in enumerate(dict.fromkeys(a for q in f for a in q))}; p = [v[a] for a in at_]; g = orient(p, [tuple(at_[a] for a in q) for q in f], want)
        if ctx:
            with ctx: put(mat, p, g)
        else: put(mat, p, g)
def cutout(sk, mat, zs, fs, z0, z1, a, b, out):
    """a pane on a level: the piece of the skin's own faces (grid's, on the same zs and fs) from z0 to z1 and between the lines a and b,
    lifted off them by out, so that it lies along them and they can't come through"""
    v, f, at_ = [], [], {}
    for i in range(len(zs) - 1):
        if zs[i + 1] <= z0 or zs[i] >= z1: continue
        for j in range(len(fs) - 1):
            q = [(sk(u, z), sk.n(u, z), z, u) for z, u in ((zs[h], fs[k](zs[h])) for h, k in ((i, j), (i, j + 1), (i + 1, j + 1), (i + 1, j)))]
            for t in (((0, 1, 2), (0, 2, 3)) if (q[0][0] - q[2][0]).length <= (q[1][0] - q[3][0]).length else ((0, 1, 3), (1, 2, 3))):
                p = [q[k] for k in t]
                for g in (lambda z, u: z - z0, lambda z, u: z1 - z, lambda z, u: u - a(z), lambda z, u: b(z) - u):
                    new = []
                    for k in range(len(p)):
                        c, d = p[k - 1], p[k]; gc, gd = g(*c[2:]), g(*d[2:])
                        if gc * gd < 0: w = gc / (gc - gd); new.append(tuple(x + (y - x) * w for x, y in zip(c, d)))
                        if gd >= 0: new.append(d)
                    p = new
                    if len(p) < 3: break
                else:
                    r = []
                    for c in p:
                        x = c[0] + c[1].normalized() * out; key = tuple(round(e * 2000) for e in x)
                        if key not in at_: at_[key] = len(v); v.append(x[:])
                        if at_[key] not in r: r.append(at_[key])
                    if len(r) > 2: f.append(tuple(r))
    if f: put(mat, v, orient(v, f, lambda m: Vector((m.x - sk.x0, m.y - sk.at(m.z)[2], 0.0)) + Vector((0, 0, (-1 if m.z < (sk.z0 + sk.z1) / 2 else 1) * 1e-3))))
def doorway(z, y): return DOOR[0] < z < DOOR[1] and DOOR[2] < y < DOOR[3]
def steps(a, b, d): n = max(1, math.ceil((b - a) / d - 1e-6)); return [a + (b - a) * i / n for i in range(n + 1)]
def cut(zs, d): return sorted({round(q, 5) for a, b in zip(zs, zs[1:]) for q in steps(a, b, d)})

# ---- the fuselage ---------------------------------------------------------------------------------------------------------
def rows(B):
    """a level's lines along the fuselage: the skin's down to the ramp's height, those under that, the lining's (what closes the tail
    and the belly's end takes the same ones, so nothing gapes between them)"""
    H = lambda y: B.by(y, 0.0)
    return [[B.run(f) for f in q] for q in (L((0, 0.11, H(3.037), H(2.95), H(2.84), H(2.70), H(1.9), H(1.05)), (0, H(3.0), H(2.86), H(2.70), H(1.9), H(1.05)), (0, H(3.0), H(2.75), H(1.05))),
        L((H(0.86), H(0.74), H(0.645), 0.89, 1), (H(0.78), H(0.65), 1), (H(0.7), 1)), L((0, H(3.037), H(2.95), H(2.84), H(2.70), H(1.9), H(1.05)), (0, H(3.0), H(2.86), H(2.70), H(1.9), H(1.05)), (0, H(3.0), H(2.75), H(1.05))))]
def along_(K): B = K.BODY; return cut(K.ZS, 99) if kit.Q == 0 else L((), (B.z0, -6.86, -6.5, -6.0, -5.3, DOOR[0], DOOR[1], 0.6, RAMP[2], 5.5, END, B.z1), (B.z0, -6.75, -6.1, -4.8, 0.0, RAMP[2], 5.5, END, B.z1))
def fuselage(K):
    """the skin on its panels, the lining inside, the doorways' surrounds, the open tail's edges and its end"""
    B = K.BODY; ln = B.run; H = lambda y: B.by(y, 0.0)
    for s in (-1, 1):
        with side(s):
            if hi():
                zs = cut([B.z0, -7.0, -6.6, DOOR[0], DOOR[1], RAMP[2], END, B.z1], 0.07); fs = [ln(f) for f in cut([0, H(3.0), H(DOOR[3]), H(DOOR[2])], 0.028) + cut([H(DOOR[2]), 1.0], 0.028)[1:]]; k = [i for i, f in enumerate(fs) if abs(f(0.0) - H(DOOR[2])) < 1e-4][0] + 1
                a = [z for z in zs if z <= RAMP[2] + 1e-6]; b = [z for z in zs if z >= RAMP[2] - 1e-6]
                grid(B, 'paint', a, fs, -0.0085, skip=doorway); grid(B, 'paint', b, fs[:k], -0.0085)
                w = [z for z in zs if -4.74 <= z <= END + 1e-6]; grid(B, 'liner', w, fs[:k], -WALL, True, doorway)
                for z0, z1, e in K.BAYS:
                    e = [q if q is None or callable(q) else ln(q) for q in e]
                    for p, q in zip(e, e[1:]):
                        if p is None or q is None: continue
                        B.patch('paint', z0, z1, p, q, step=0.05 if z0 > -6 else 0.022); B.rivets(z0, z1, p, q, sides='r' if z0 < B.z0 + 0.03 else 'tbfr')
                        for zm in K.RIBS:
                            if z0 + 0.12 < zm < z1 - 0.12: [riv(B(u, z), B.n(u, z), 0.0072) for u, z in B.line_(zm, p, q)]
            else:
                zs = along_(K); T, W, I = rows(B)
                a = [z for z in zs if z <= RAMP[2] + 1e-6]; b = [z for z in zs if z >= RAMP[2] - 1e-6]; no = doorway if kit.Q < 2 else None
                grid(B, 'paint', a, T + W, 0, skip=no, marks=L(K.MARKS, K.MARKS[:1], ())); grid(B, 'paint', b, T, 0, marks=L(K.MARKS, (), ()))
                w = [z for z in L((-4.74, DOOR[0], DOOR[1], 0.5, RAMP[2], 5.0, 5.5, 5.85, END), (-4.74, DOOR[0], DOOR[1], RAMP[2], 5.5, END), (RAMP[2], 5.5, END))]
                grid(B, 'liner', w, I, -L(WALL, WALL, 0.06), True, no)
            tail(K)
            if kit.Q != 2: grid(B, 'liner', [z for z in w if z <= RAMP[2] + 1e-6], [ln(B.f0), ln(H(0.985))], -WALL, True)   # (the lining goes on down to the floor)
            # the doorway's surround: a frame on the skin, its edge right through to the lining
            if kit.Q == 2: continue
            z0, z1, y0, y1 = DOOR; P, N = B.way(z0, z1, Y(y1), Y(y0), L_(0.1, 0.1, 0.0) or 0.004, *((6, 0.05) if hi() else (L(2, 1), 9.0)), 0.0); strap('paint', P, N, slab(0.086, 0.013, 0.005, -WALL - 0.006), True)
            if hi():
                P, N = B.way(z0, z1, Y(y1), Y(y0), 0.12, 6, 0.05, 0.013, -0.018); [screw(p, n, 0.0072) for p, n in list(zip(P, N))[::2]]
                P, N = B.way(z0, z1, Y(y1), Y(y0), 0.07, 6, 0.04, -0.012, 0.045); strap('rubber', P, N, bead(0.011), True)
                P, N = B.way(z0, z1, Y(y1), Y(y0), 0.09, 6, 0.05, -WALL - 0.004, 0.03); strap('yellow', P, [-n for n in N], slab(0.03, 0.0012, 0.0004, -0.001), True)
                p = [B(B.by(y1 + 0.085, z), z) for z in np.linspace(z0 - 0.05, z1 + 0.05, 16)]; strap('paint', p, [Vector((0.5, 1, 0))] * 16, [(-0.004, -0.02), (0.004, -0.02), (0.004, 0.03), (-0.004, 0.03)])   # a rain gutter over it
def L_(a, b, c): return a if hi() else L(a, b, c)
def line_(sk, zm, a, b):   # a frame's row of rivets, from line to line
    q0, q1 = a(zm) + 0.05 / sk.round(zm), b(zm) - 0.05 / sk.round(zm); return sk.line_at(zm, q0, q1) if q1 > q0 else []
Hull.line_ = line_; Hull.line_at = lambda s, z, a, b, pitch=0.09: [(float(u), z) for u in np.linspace(a, b, max(2, round((b - a) * s.round(z) / pitch) + 1))]
def rows_at(sk, z, fs, out=0.0): return [sk(f(z), z, out) for f in fs]
def tail(K):
    """inside a side: the tail's lower edge, its rounded end shut from below, the wall inside that, and the belly's end at the hinge"""
    B = K.BODY; T, W, I_ = rows(B) if not hi() else (0, 0, 0); zs = cut([RAMP[2], END], 0.06) if hi() else L((RAMP[2], 5.0, 5.5, 5.85, END), (RAMP[2], 5.5, END), (RAMP[2], 5.5, END)); w = WALL if kit.Q != 2 else 0.06
    P = [B(B.bot(z), z) for z in zs]; I = [B(B.bot(z), z, -w) for z in zs]
    if hi(): strap('paint', P, [B.n(B.bot(z), z) for z in zs], slab(0.07, 0.011, 0.004, -w - 0.004), False); [riv(p + n * 0.011 + Vector((0, 0.02, 0)), n) for p, n in ((B(B.bot(z), z), B.n(B.bot(z), z)) for z in steps(RAMP[2] + 0.05, END - 0.04, 0.09))]; strap('rubber', [(p + q) / 2 for p, q in zip(P, I)], [Vector((0, -0.8, 0.6))] * len(P), bead(0.013))
    else: v = [p[:] for p in P] + [p[:] for p in I]; n = len(P); put('paint', v, orient(v, [(i, i + 1, n + i + 1, n + i) for i in range(n - 1)], lambda m: Vector((0, -1, 0.6))))
    # the end: its underside, its back
    ze = [z for z in (cut([END, B.z1], 0.03) if hi() else L((END, 6.33, 6.41, B.z1), (END, B.z1), (END, B.z1)))]; Q = [B(B.bot(z), z) for z in ze]; v = [p[:] for p in Q] + [(0, p.y, p.z) for p in Q]; n = len(Q); put('paint', v, orient(v, [(i, i + 1, n + i + 1, n + i) for i in range(n - 1)], lambda m: Vector((0, -1, 0.3))))
    fs = [B.run(f) for f in np.linspace(0, B.f0, 16)] if hi() else T; R_ = rows_at(B, B.z1, fs); v = [p[:] for p in R_] + [(0, R_[-1].y, B.z1)]; put('paint', v, orient(v, [(len(R_), i, i + 1) for i in range(len(R_) - 1)], lambda m: Vector(AFT)))
    e = END - (0.004 if hi() else 0); R_ = rows_at(B, e, fs if hi() else I_, -w); v = [p[:] for p in R_] + [(0, R_[-1].y, e)]; put('liner', v, orient(v, [(len(R_), i, i + 1) for i in range(len(R_) - 1)], lambda m: Vector(FWD)))
    # the belly's end at the ramp's hinge
    e = RAMP[2] - (0.002 if hi() else 0); R_ = rows_at(B, e, [B.run(B.f0 + (1 - B.f0) * t) for t in np.linspace(0, 1, 16)] if hi() else [B.run(B.f0)] + W); v = [p[:] for p in R_] + [(0, R_[0].y, e)]; put('paint', v, orient(v, [(len(R_), i, i + 1) for i in range(len(R_) - 1)], lambda m: Vector(AFT)))
    if hi(): [riv(p.lerp(Vector((0, 0.9, RAMP[2])), 0.03) + Vector((0, 0, 0.002)), AFT) for p in resample(R_, 0.09)]; [box('paint', (x, 0.84, RAMP[2]), (0.03, 0.3, 0.012), 0.002) for x in (0.0, 0.34, 0.68, 1.02)]

def glazing(K):
    """the cockpit's panes, each in its frame; the skin runs on under them, so the frames are on the levels' sheet as well"""
    B = K.BODY
    for s in (-1, 1):
        with side(s):
            for z0, z1, a, b in K.PANES:
                a, b = B.edge(a), B.edge(b)
                if hi():
                    B.patch('pane', z0, z1, a, b, 0.0015, 0.004, 0.004, 0.001, 0.03, 0.05)
                    P, N = B.way(z0, z1, a, b, 0.045, 6, 0.03, 0.0, 0.016); strap('paint', P, N, slab(0.034, 0.0125, 0.003, -0.012), True); P, N = B.way(z0, z1, a, b, 0.035, 6, 0.03, 0.001, 0.036); strap('rubber', P, N, bead(0.0085), True)
                    P, N = B.way(z0, z1, a, b, 0.045, 6, 0.03, 0.0125, 0.017); d = 0.0; last = -1.0
                    for i, (p, n) in enumerate(zip(P, N)):
                        d += (p - P[i - 1]).length if i else 0
                        if d - last > 0.075 or not i: screw(p, n, 0.0058); last = d
                else:
                    g = L(0.03, 0.028, 0.012); T, W, _ = rows(B); cutout(B, 'pane', along_(K), T + W, z0 + g, z1 - g, lambda z: a(z) + g / B.round(z), lambda z: b(z) - g / B.round(z), L(0.006, 0.010, 0.02))
            if kit.Q == 0:   # the bars between them stand proud of the glass
                for z0, z1, a, b in K.PANES:
                    a, b = B.edge(a), B.edge(b); C = [(z0, a), (z0, b), (z1, b), (z1, a)]
                    for (za, fa), (zb, fb) in zip(C, C[1:] + C[:1]):
                        q = [(za + (zb - za) * t, fa(za + (zb - za) * t) * (1 - t) + fb(za + (zb - za) * t) * t) for t in np.linspace(0, 1, 9)]; in_ = 0.0165; q = [(z + in_ * ((za == z0) - (za == z1)) * (za == zb), u + (in_ / B.round(z)) * ((fa is a) - (fa is b)) * (fa is fb)) for z, u in q]
                        ribbon('paint', [B(u, z) for z, u in q], [B.n(u, z) for z, u in q], 0.033, 0.0135)

def wiper(B, u0, z0, u1, z1, zb, tb, l=0.5):
    """a windscreen wiper: its boss at (u0, z0), an arm to (u1, z1), the blade along the direction tb there"""
    g = lambda u, z, h: B(u, z) + B.n(u, z) * h; b, n = g(u0, z0, 0), B.n(u0, z0)
    lathe('gear', [(0.026, -0.01), (0.026, 0.014), (0.016, 0.026), (0, 0.026)], along(b, n), 20)
    A = [g(u0 + (u1 - u0) * t, z0 + (z1 - z0) * t, 0.028) for t in np.linspace(0, 1, 8 if hi() else 3)]; D = [g(u1 + tb * (t - 0.5), z1 + zb * (t - 0.5), 0.016) for t in np.linspace(0, 1, 14 if hi() else 3)]
    if hi(): sweep('gear', A, flat(0.014, 0.007), up=n); sweep('rubber', D, flat(0.007, 0.024), up=n); sweep('gear', [p + n * 0.012 for p in D], flat(0.014, 0.006), up=n)
    elif kit.Q == 0: [rod('gear', p, q, 0.0085, 4) for W in (A, D) for p, q in zip(W, W[1:])]

def fairing(sk, bays, zs, us, step=0.05, m=72, back=0.008, marks=()):
    """a cowling or pylon: bays [(z0, z1, [how far round, ...])] of panels on it; its levels on the grid zs, us"""
    if hi():
        sk.shell('paint', -back, 0.05, m)
        for z0, z1, e in bays:
            for a, b in zip(e, e[1:]):
                for w in (-1, 1): sk.patch('paint', z0, z1, *((a, b) if w > 0 else (-b, -a)), step=step); sk.rivets(z0, z1, *((a, b) if w > 0 else (-b, -a)))
        return
    for s in (-1, 1):
        with side(s): sk.low('paint', L(*zs), L(*us), marks=L(marks, marks[:1], ()))
def pod(sk, bays, zs, us, step=0.05, m=64):
    """the same for what stands beside the middle (inside a side): panelled all round"""
    if hi():
        sk.shell('paint', -0.008, 0.05, m)
        for z0, z1, e in bays:
            for a, b in zip(e, e[1:]): sk.patch('paint', z0, z1, a, b, step=step); sk.rivets(z0, z1, a, b)
    else: sk.low('paint', L(*zs), L(*us), True)

# ---- the doors' guns, the belly --------------------------------------------------------------------------------------------
def pintle():   # the door gun's swing arm on the doorway's forward post, its head under the gun
    x, y, z = GUN[0], GUN[1], GUN[2]; a, b = Vector((1.455, 1.50, -4.385)), Vector((x, 1.50, z)); k = L_(0, 0, 1)
    sweep('gear', [a, b], circ(0.03, 24)); sweep('gear', [Vector((1.45, 1.22, -4.385)), a.lerp(b, 0.72)], circ(0.021, 20)); lathe('gear', [(0, 0.0), (0.047, 0.0), (0.05, 0.006), (0.05, 0.08), (0.036, 0.095), (0.036, 0.37), (0.043, 0.378), (0.043, 0.43), (0.034, 0.45), (0, 0.45)] if hi() else [(0, 0), (0.046, 0), (0.036, 0.1), (0.04, 0.44), (0, 0.45)], along((x, 1.455, z), UP), 28)
    if kit.Q == 2: rod('gear', a - Vector((0.10, 0, 0)), b, 0.035, 3); rod('gear', b, b + Vector((0, 0.42, 0)), 0.04, 3); return
    for yy in (1.50, 1.22): box('gear', (1.452, yy, -4.392), (0.035, 0.12, 0.075), 0.006)
    if hi():
        for yy in (1.50, 1.22): bolts([(1.4695, yy + e, -4.392) for e in (-0.042, 0.042)], OUT, 0.0085, 'steel')
        cyl('steel', (x, 1.80, z - 0.05), (x, 1.80, z + 0.05), 0.0095, None, 14, 0.002); lathe('steel', [(0.044, 0), (0.05, 0.002), (0.05, 0.012), (0.044, 0.014)], along((x, 1.86, z), UP), 28); ring('steel', (x, 1.80, z + 0.056), (0, 1, 0), 0.014, 0.0022, 20, 6)
def hook():   # a cargo hook under the belly (its fairing's top at the skin, y 0.6): a frame, the hook in it, its keeper
    box('paint', (0, 0.585, 0), (0.40, 0.075, 0.54), 0.02, None, lambda x, y, z: (x * (0.86 + 0.28 * y), y, z * (0.88 + 0.24 * y)), 3); box('gear', (0, 0.542, 0), (0.20, 0.03, 0.30), 0.006)
    if kit.Q == 2: rod('gear', (0, 0.68, 0), (0, 0.39, 0), 0.05, 4); return
    if kit.Q == 1: rod('gear', (0, 0.60, 0), (0, 0.40, 0), 0.05, 6); return
    for w in (-1, 1): prism('gear', [(-0.07, 0.55), (0.07, 0.55), (0.05, 0.46), (0.02, 0.44), (-0.02, 0.44), (-0.05, 0.46)], 'x', *sorted((w * 0.032, w * 0.048)), 0.004, 2)
    C = [(0, 0.47 - 0.075 * math.cos(t) - 0.018, 0.068 * math.sin(t)) for t in (np.linspace(-0.5, 4.1, 22) if hi() else np.linspace(-0.4, 3.9, 7))]
    if hi(): sweep('steel', C, circ(0.021, 16), scale=lambda i: 1.0 - 0.35 * i / 21); cyl('steel', (-0.058, 0.477, 0), (0.058, 0.477, 0), 0.013, None, 16, 0.002); box('steel', (0, 0.452, -0.052), (0.02, 0.095, 0.012), 0.003, rx(0.35)); bolts([(a * 0.15, 0.5475, b * 0.20) for a in (-1, 1) for b in (-1, 0, 1)], (0, -1, 0), 0.008); rope('rubber', [(0.06, 0.55, 0.12), (0.085, 0.50, 0.09), (0.05, 0.475, 0.03)], 0.006, 0.04, 3, 0.05)
    else: [rod('steel', p, q, 0.019, 4) for p, q in zip(C, C[1:])]
def belly(K):
    B = K.BODY
    copies('hook', hook, [at((0, 0, z)) for z in HOOKS])
    # the step at the crew door, on the right alone
    if kit.Q != 2:
        with stand(1): box('grip', (1.545, 0.72, -3.95), (0.31, 0.026, 0.42), 0.006)
    for z in (-4.11, -3.79):
        p = Vector((1.38, 0.90, z)); q = [p, (1.42, 0.735, z), (1.68, 0.712, z)]
        if hi(): tube('gear', q, 0.0135, 0.04, 14)
        elif kit.Q < 2: rod('gear', p - Vector((0.03, -0.03, 0)), (1.45, 0.712, z), 0.014, 4)
    if hi():
        [bolt((1.545 + a, 0.734, -3.95 + b), UP, 0.0065, 'steel') for a in (-0.11, 0.11) for b in (-0.16, 0.16)]
        for z0, z1 in ((-3.3, -2.7), (-1.6, -0.6), (0.7, 1.6), (2.9, 3.9)): B.patch('paint', z0, z1, 0.93, 1.07, 0.006, 0, 0.014, 0.003, 0.05, 0.05); B.rivets(z0, z1, 0.93, 1.07, out=0.006)
        for x, z in ((0.45, -1.1), (0.45, 1.1), (-0.45, 3.1), (0.6, -2.5)): q = Vector((x, 0.61, z)); tube('gear', [q, q - Vector((0, 0.055, 0)), q - Vector((0, 0.085, -0.045))], 0.011, 0.03, 12)   # drains
    for z, h, w in ((-4.9, 0.20, 0.26), (3.35, 0.22, 0.28)): foil('gear', [((0.0, 0.625, z), (0.0, 0.625, z + w), 0.026), ((0.0, 0.61 - h, z + 0.09), (0.0, 0.61 - h, z + w - 0.05), 0.014)], OUT)   # blade aerials
def lampseat(p, n, r=0.12):   # a landing lamp let into a fairing: its seat, its lens
    X = along(p, n); kit.lathe_as('gear', [(r * 1.2, -0.03), (r * 1.2, 0.018), (r * 1.1, 0.030), (r * 0.98, 0.030), (r * 0.94, 0.010)] if hi() else [(r * 1.2, -0.03), (r * 1.13, 0.028), (r * 0.9, 0.024), (0, 0.022)], X, 44 if hi() else L(12, 7, 5))
    if hi(): lathe('lens', [(r * 0.96, 0.010), (r * 0.6, 0.022), (0, 0.027)], X, 40); [bolt(X @ Vector((math.cos(a) * r * 1.1, math.sin(a) * r * 1.1, 0.026)), n, 0.005, 'steel', False) for a in [i / 10 * math.tau for i in range(10)]]

# ---- the cabin: alike in both, so one place on the sheet for the two ----------------------------------------------------------
def bench():   # 2.2 m of the right wall's seats, folding, red webbing on a tube frame, looking in; about z 0
    n = 4; w = 2.2 / n
    if hi():
        for x, y in ((0.99, 1.415), (1.335, 1.43), (1.355, 2.24)): cyl('gear', (x, y, -1.1), (x, y, 1.1), 0.0145, None, 14, 0.002)
        for i in range(n):
            z = -1.1 + (i + 0.5) * w; G = 9; H_ = 7
            v = [(0.985 + 0.36 * a / G, 1.434 - 0.032 * math.sin(math.pi * a / G) + 0.004 * math.sin(b * 2.1 + i), z + (b / H_ - 0.5) * (w - 0.05)) for a in range(G + 1) for b in range(H_ + 1)]; q = [(a * (H_ + 1) + b, a * (H_ + 1) + b + 1, (a + 1) * (H_ + 1) + b + 1, (a + 1) * (H_ + 1) + b) for a in range(G) for b in range(H_)]
            put('web', v, orient(v, q, lambda m: Vector(UP))); put('web', [(x, y - 0.006, z_) for x, y, z_ in v], orient(v, q, lambda m: Vector((0, -1, 0))))
            for b in (-0.2, -0.07, 0.07, 0.2): bar('web', [(1.352, 1.46, z + b), (1.332, 1.80, z + b), (1.348, 2.24, z + b)], 0.05, 0.004, 0.1, up=(0, 0, 1))
            for y in (1.62, 1.80, 1.98, 2.14): bar('web', [(1.336, y, z - 0.24), (1.330, y, z), (1.336, y, z + 0.24)], 0.045, 0.004, 0.1, up=(0, 1, 0))
            for b in (-0.12, 0.14): bar('strap', [(1.33, 1.455, z + b), (1.18, 1.444, z + b * 1.1), (1.05, 1.434, z + b * 0.4)], 0.04, 0.003, 0.05); box('steel', (1.05, 1.437, z + b * 0.4), (0.05, 0.012, 0.045), 0.003)
    else:
        box('web', (1.165, 1.424, 0), (0.37, 0.034, 2.19))
        if kit.Q == 0: box('web', (1.362, 1.85, 0), (0.05, 0.8, 2.19))
        else: v = [(1.37, 1.45, -1.09), (1.37, 1.45, 1.09), (1.37, 2.25, 1.09), (1.37, 2.25, -1.09)]; put('web', v, orient(v, [(0, 1, 2, 3)], lambda m: Vector((-1, 0, 0))))
    for i in range(n if hi() else 2):
        z = -1.1 + (i + 0.5) * 2.2 / (n if hi() else 2)
        if hi(): cyl('gear', (0.99, FLOOR, z), (0.99, 1.41, z), 0.011, None, 12, 0.001); tube('gear', [(0.99, FLOOR + 0.12, z), (1.33, 1.41, z)], 0.008, 0.01, 10); lathe('gear', [(0.028, 0), (0.028, 0.005), (0.012, 0.010)], along((0.99, FLOOR, z), UP), 16)
        elif kit.Q == 0: rod('gear', (0.99, FLOOR - 0.01, z), (0.99, 1.41, z), 0.014, 3)
def deck():
    """the floor on its rails, the ceiling's duct, the wall between cabin and cockpit, what's behind it"""
    z0, z1 = -4.72, RAMP[2] - 0.05
    box('floor', (0, FLOOR - 0.025, (z0 + z1) / 2), (2.70 if kit.Q is None else 2.78, 0.05, z1 - z0), 0.004); box('gear', (0, 1.022, RAMP[2] - 0.045), (2.70, 0.055, 0.09), 0.006)   # (and the sill the ramp hangs on)
    for x in (-0.86, 0.0, 0.86):
        if hi(): prism('steel', [(x - 0.034, FLOOR - 0.004), (x - 0.034, FLOOR + 0.008), (x - 0.010, FLOOR + 0.011), (x - 0.010, FLOOR + 0.003), (x + 0.010, FLOOR + 0.003), (x + 0.010, FLOOR + 0.011), (x + 0.034, FLOOR + 0.008), (x + 0.034, FLOOR - 0.004)], 'z', z0 + 0.1, z1 - 0.05, 0.001)
    if hi():
        for x in (-0.43, 0.43):
            for z in steps(z0 + 0.4, z1 - 0.3, 0.75): lathe('steel', [(0.042, 0.0), (0.042, 0.004), (0.034, 0.006), (0.030, 0.001), (0, 0.001)], along((x, FLOOR, z), UP), 24); ring('steel', (x, FLOOR + 0.004, z), (0, 1, 0.3), 0.022, 0.0045, 24, 8)   # tie-down rings
        [screw((x, FLOOR, z), UP, 0.007, 'steel') for x in (-1.28, -0.93, -0.79, -0.07, 0.07, 0.79, 0.93, 1.28) for z in steps(z0 + 0.1, z1 - 0.1, 0.22)]; [box('dark', (0, FLOOR + 0.0004, z), (2.6, 0.001, 0.004), 0) for z in (-2.9, -1.1, 0.7, 2.5)]
    # overhead: the heater's duct, a cable run each side, lamps, the static line
    box('liner', (0, 2.9775, -0.15), (0.46, 0.125, 8.7), 0.03, seg=3)
    if hi():
        for z in steps(-4.1, 3.9, 0.8): lathe('gear', [(0.055, 0), (0.055, 0.008), (0.045, 0.011), (0.040, 0.004)], along((0, 2.915, z), (0, -1, 0)), 28); [box('gear', (0, 2.909, z + e), (0.075, 0.003, 0.007), 0.001, rz(0)) for e in (-0.022, 0, 0.022)]
        for x in (-0.55, 0.55): rope('steel', [(x, 2.80, -4.4), (x, 2.79, 0.0), (x, 2.80, 4.2)], 0.006, 0.5, 6, 0.08); [tube('gear', [(x, 2.98, z), (x, 2.80, z)], 0.008, 0.01, 10) for z in (-4.4, -1.5, 1.4, 4.2)]
        for x in (-0.36, 0.36):
            for z in (-3.0, -0.6, 1.8): box('gear', (x, 2.995, z), (0.12, 0.065, 0.34), 0.012); box('lens', (x, 2.961, z), (0.09, 0.012, 0.30), 0.004)
    elif kit.Q == 0:
        for x in (-0.36, 0.36): box('gear', (x, 2.9925, -0.6), (0.12, 0.07, 0.34))
    # the wall behind the cockpit, its way through
    z = -4.745
    if kit.Q == 1: return
    v = [(x, y, z - 0.02) for x, y in ((-1.2, 1.0), (1.2, 1.0), (1.2, 2.8), (-1.2, 2.8))] + [(x, y, -6.42) for x, y in ((-0.8, 1.2), (0.8, 1.2), (0.8, 2.42), (-0.8, 2.42))]; c = Vector((0, 1.85, -5.5)); put('dark', v, orient(v, [(0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7), (4, 5, 6, 7)], lambda m: c - m))   # (round the cockpit, dark)
    box('liner', (0, 2.7425, z), (0.82, 0.595, 0.03), 0.003)
    if hi():
        prism('gear', rrect(0.86, 1.52, 0.09, 0, 1.70), 'z', z + 0.013, z + 0.023, 0.003, 2, [rrect(0.79, 1.44, 0.06, 0, 1.70)])
        for s in (-1, 1): box('gear', (s * 0.88, 2.10, z + 0.055), (0.52, 0.62, 0.085), 0.012); [box('dark', (s * 0.88, 2.10 + (j - 2.5) * 0.095, z + 0.0985), (0.46, 0.004, 0.003), 0) for j in range(6)]; [turnbuckle((s * 0.88 + a * 0.24, 2.10 + b * 0.29, z + 0.098), AFT, 0.009, 'gear') for a in (-1, 1) for b in (-1, 1)]
        with frame(at((0.98, 1.42, z + 0.075))): lathe('red', [(0, -0.16), (0.055, -0.158), (0.062, -0.14), (0.062, 0.12), (0.045, 0.155), (0.018, 0.17), (0, 0.17)], along((0, 0, 0), UP), 32); box('gear', (0, 0.19, 0), (0.035, 0.04, 0.07), 0.006); [strap('strap', [(math.cos(t) * 0.064, y, math.sin(t) * 0.064) for t in np.linspace(0, math.tau, 24, endpoint=False)], [(math.cos(t), 0, math.sin(t)) for t in np.linspace(0, math.tau, 24, endpoint=False)], slab(0.03, 0.002), True) for y in (-0.08, 0.07)]   # an extinguisher
        with frame(at((-0.98, 1.44, z + 0.07))): prism('olive', rrect(0.26, 0.24, 0.03), 'z', -0.05, 0.05, 0.01, 3); prism('white', rrect(0.15, 0.15, 0.01), 'z', 0.05, 0.0505, 0); box('red', (0, 0, 0.051), (0.11, 0.034, 0.001), 0); box('red', (0, 0, 0.051), (0.034, 0.11, 0.001), 0)
    # the pilots' seats, seen through it; the panel under its shade, the console between them
    for s in (-1, 1):
        x = s * 0.55
        if kit.Q == 0: box('gear', (x, 1.20, -5.40), (0.40, 0.40, 0.42)); box('canvas', (x, 1.44, -5.40), (0.50, 0.10, 0.50)); box('canvas', (x, 1.86, -5.13), (0.50, 0.76, 0.10)); box('canvas', (x, 2.32, -5.11), (0.28, 0.20, 0.09))
        elif hi():
            box('gear', (x, 1.20, -5.40), (0.38, 0.40, 0.40), 0.02); box('canvas', (x, 1.44, -5.40), (0.49, 0.10, 0.49), 0.035, seg=4); box('canvas', (x, 1.84, -5.145), (0.47, 0.72, 0.085), 0.03, seg=4); box('canvas', (x, 2.32, -5.12), (0.27, 0.19, 0.08), 0.03, seg=4); box('gear', (x, 1.88, -5.09), (0.52, 0.84, 0.03), 0.012)
            [bar('strap', [(x + e, 2.18, -5.19), (x + e, 1.86, -5.20), (x + e * 0.7, 1.52, -5.24)], 0.042, 0.004, 0.05, up=(0, 0, 1)) for e in (-0.11, 0.11)]
    box('gear', (0, 1.36, -5.72), (0.30, 0.62, 0.78), 0.015); box('gear', (0, 1.84, -6.33), (1.68, 0.40, 0.14), 0.02); box('rubber', (0, 2.06, -6.26), (1.70, 0.045, 0.34), 0.015)
    if hi():
        for x in (-0.78, -0.62, -0.46, -0.30, 0.30, 0.46, 0.62, 0.78):
            for y in (1.92, 1.77): X = along((x, y, -6.259), AFT); lathe('dark', [(0.058, 0.0), (0.058, 0.006), (0.050, 0.008), (0.048, 0.003), (0, 0.003)], X, 28); box('white', X @ Vector((0.006, 0.012, 0.0045)), (0.004, 0.036, 0.001), 0)
        for z in steps(-6.0, -5.45, 0.11): [box('dark', (x, 1.671, z), (0.055, 0.004, 0.07), 0.001) for x in (-0.09, 0, 0.09)]
        for s in (-1, 1): tube('gear', [(s * 0.55, 1.30, -5.80), (s * 0.55, 1.50, -5.84), (s * 0.55, 1.66, -5.76)], 0.013, 0.08, 14); box('rubber', (s * 0.55, 1.70, -5.75), (0.034, 0.11, 0.045), 0.012)
def across(B, z, d):   # a level's wall over the whole of the inside, seen from behind
    R_ = rows_at(B, z, rows(B)[2], -d); v = [p[:] for p in R_[::-1]] + [(-p.x, p.y, p.z) for p in R_[1:]] + [(-1.36, 0.95, z), (1.36, 0.95, z)]; put('liner', v, orient(v, [tuple(range(len(v)))], lambda m: Vector(AFT)))
def wall(K):
    """the two halves of the wall behind the cockpit (deck has what's over the way through), as each body is round: their edge inside the skin's thickness"""
    z = -4.745; X, V, _, _ = K.BODY.sec(z); k = int(np.argmax(X)); wide = lambda y: float(np.interp(-y, -V[:k + 1], X[:k + 1])) - 0.022; top = float(np.interp(0.95, X[:k + 1], V[:k + 1])) - 0.025
    for s in (-1, 1): prism('liner', [(s * 0.40, 1.0), (s * 1.375, 1.0), (s * 1.395, 1.3)] + [(s * wide(y), y) for y in (2.6, 2.76, 2.88, 2.985)] + [(s * 0.95, top), (s * 0.40, 3.04)], 'z', z - 0.015, z + 0.015, 0.003)
def cabin(K):
    if kit.Q == 2: across(K.BODY, RAMP[2] - 0.02, 0.06); return   # (far off: where the ramp hangs, the cabin's picture on it)
    if kit.Q == 1: across(K.BODY, -4.73, WALL)
    if kit.Q != 1: wall(K)
    copies('deck', deck, BOTH[:1]); copies('bench', bench, [M @ at((0, 0, z)) for M in BOTH for z in (-1.9, 0.3, 2.5)])
    if hi():   # the frames that stand in from the lining, stringers between them
        B = K.BODY
        for s in (-1, 1):
            with side(s):
                for z in [z for z in steps(-4.6, 6.0, 0.53) if not DOOR[0] - 0.05 < z < DOOR[1] + 0.05]: U = np.linspace(0.0, B.run(B.f0)(z), 26); strap('liner', [B(u, z, -WALL) for u in U], [-B.n(u, z) for u in U], slab(0.05, 0.035, 0.004, -0.002)); [rivet(B(u, z, -WALL - 0.035), -B.n(u, z), 0.005, 'liner') for u in U[1:-1:2]]
                for f in (B.by(2.9, 0), B.by(2.45, 0), B.by(2.3, 0)): Z = [z for z in np.linspace(-3.4, 4.3, 40)]; strap('liner', [B(B.run(f)(z), z, -WALL) for z in Z], [-B.n(B.run(f)(z), z) for z in Z], slab(0.026, 0.022, 0.003, -0.002))
                tube('gear', [(1.31, 2.30, 3.62), (1.31, 1.62, 4.02)], 0.032, 0.01, 22); tube('steel', [(1.31, 1.66, 4.0), (1.31, 1.12, 4.31)], 0.017, 0.01, 18)   # the ramp's jack
    elif kit.Q == 0:
        for s in (-1, 1):
            with side(s): rod('gear', (1.31, 2.30, 3.62), (1.31, 1.62, 4.02), 0.034, 6); rod('steel', (1.31, 1.66, 4.0), (1.31, 1.06, 4.34), 0.018, 4)

# ---- the ramp: about its hinge, level, out along +z -------------------------------------------------------------------------
def ramp_():
    E = [(1.385, 0.03), (1.385, 1.10), (1.335, 1.72), (1.215, RAMP_LEN)]; poly = E + [(-x, z) for x, z in E[::-1]]
    prism('paint', poly, 'y', -0.10, -0.004, 0.012, 3); In = [(x - 0.075, z) for x, z in E]; top = In + [(-x, z) for x, z in In[::-1]]
    prism('floor', [(x, min(max(z, 0.05), RAMP_LEN - 0.02)) for x, z in top], 'y', -0.02, 0.002, 0.001)
    for s in (-1, 1):
        for (a, b), (c, d) in zip(E, E[1:]):   # the lip down each side
            p, q = Vector((s * (a - 0.036), 0.055, b)), Vector((s * (c - 0.036), 0.055, d))
            if kit.Q != 2: bar('paint', [p, q], 0.066, 0.13, up=UP) if hi() else rail_(p, q, 0.07, 0.13)
        cyl('gear', (s * 0.62, -0.02, 0.0), (s * 1.18, -0.02, 0.0), 0.046, None, 24, 0.005)
        if hi(): [lathe('gear', [(0.046, -0.02), (0.056, -0.018), (0.056, 0.018), (0.046, 0.02)], along((s * x, -0.02, 0), OUT), 24) for x in (0.68, 0.9, 1.12)]
    for i in range(6):   # cleats across it
        z = 0.24 + i * 0.345; w = 2 * (1.30 if z < 1.1 else 1.30 - (z - 1.1) * 0.13)
        if hi(): box('gear', (0, 0.012, z), (w, 0.026, 0.042), 0.006)
        elif kit.Q == 0: box('gear', (0, 0.012, z), (w, 0.026, 0.046))
    # three toe plates over its end, hinged
    for x in (-0.80, 0.0, 0.80): box('floor', (x, -0.045, RAMP_LEN + 0.115), (0.76, 0.024, 0.27), 0.005, rx(0.26)) if kit.Q != 2 else None
    if kit.Q == 2: box('floor', (0, -0.045, RAMP_LEN + 0.115), (2.36, 0.04, 0.27), 0, rx(0.26))
    if hi():
        for x in (-0.80, 0.0, 0.80): hinge((x - 0.34, -0.004, RAMP_LEN - 0.002), (x + 0.34, -0.004, RAMP_LEN - 0.002), UP, 0.0125, 9, 'gear'); [screw((x + a, 0.0 - 0.0335, RAMP_LEN + 0.075), UP, 0.007, 'steel') for a in (-0.3, -0.1, 0.1, 0.3)]
        for x in (-1.0, -0.5, 0.0, 0.5, 1.0): box('paint', (x, -0.106, 1.08), (0.055, 0.022, 1.95), 0.006)   # underneath: stringers, plates between
        for z in (0.35, 1.08, 1.82): box('paint', (0, -0.1035, z), (2.42, 0.016, 0.06), 0.005)
        [riv((x, -0.1175, z), (0, -1, 0)) for x in (-1.0, -0.5, 0.0, 0.5, 1.0) for z in steps(0.16, 2.0, 0.09)]; [riv((s * 1.352, -0.1, z), (0, -1, 0)) for s in (-1, 1) for z in steps(0.1, 1.05, 0.09)]
        for x in (-0.65, 0.65): [ring('steel', (x, 0.006, z), (0, 1, 0.25), 0.026, 0.005, 26, 8) for z in (0.42, 1.12, 1.80)]; [box('yellow', (s * 1.312, 0.0025, 0.55 + i * 0.3), (0.05, 0.0012, 0.15), 0) for s in (-1, 1) for i in range(3)]
        text('yellow', 'MAX 4000 KG', at((0, 0.0027, 0.757)) @ rx(-math.pi / 2), 0.13)
    # the gun's post: a foot, a tube on two braces, the head at (0, 0.95, 1.35)
    z = 1.35; box('gear', (0, 0.022, z), (0.27, 0.030, 0.27), 0.005)
    lathe('gear', [(0, 0.03), (0.052, 0.03), (0.046, 0.055), (0.035, 0.075), (0.032, 0.80), (0.042, 0.81), (0.045, 0.86), (0.043, 0.905), (0.033, 0.925), (0, 0.925)] if hi() else [(0, -0.03), (0.042, -0.03), (0.034, 0.80), (0.043, 0.83), (0.040, 0.915), (0, 0.925)], along((0, 0, z), UP), 28)
    if kit.Q == 2: rod('gear', (0, 0, z), (0, 0.92, z), 0.045, 4); return
    for s in (-1, 1):
        a, b = Vector((0, 0.42, z)), Vector((s * 0.32, 0.01, z - 0.30))
        if hi(): sweep('gear', [a, b], circ(0.0165, 16)); box('gear', (s * 0.32, 0.018, z - 0.30), (0.09, 0.022, 0.09), 0.004); bolts([(s * 0.32 + e, 0.029, z - 0.30) for e in (-0.028, 0.028)], UP, 0.0065, 'steel')
        elif kit.Q == 0: rod('gear', a, b, 0.019, 4)
    if hi(): lathe('gear', [(0.034, -0.016), (0.044, -0.014), (0.044, 0.014), (0.034, 0.016)], along((0, 0.42, z), UP), 26); bolts([(a * 0.105, 0.037, z + b * 0.105) for a in (-1, 1) for b in (-1, 1)], UP, 0.0095, 'steel'); cyl('steel', (-0.06, 0.865, z), (0.06, 0.865, z), 0.0095, None, 14, 0.002)
def rail_(p, q, w, h):   # a bar with upright sides, on the levels
    d = (q - p).normalized(); x = Vector((d.z, 0, -d.x)) * w / 2; u = Vector((0, h / 2, 0)); v = [(a + x * i + u * j)[:] for a in (p, q) for i, j in ((-1, -1), (1, -1), (1, 1), (-1, 1))]; f = [(0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7), (0, 1, 2, 3), (4, 5, 6, 7)]; c = (p + q) / 2; put('paint', v, orient(v, f, lambda m: m - c))
def ramp(own=''):
    with joint(own + 'ramp'): copies('ramp', ramp_, BOTH[:1])

# ---- the rotors ---------------------------------------------------------------------------------------------------------------
def mast():   # under a head, about its joint: the collar on the pylon's top, the swashplate on its jacks (it doesn't turn)
    kit.lathe_as('paint', [(0.40, -0.30), (0.385, -0.20), (0.35, -0.172), (0.30, -0.160), (0.275, -0.158), (0.265, -0.175), (0.13, -0.175)] if hi() else L([(0.40, -0.30), (0.375, -0.185), (0.28, -0.158), (0.11, -0.158)], [(0.42, -0.38), (0.28, -0.158), (0.09, -0.158)], [(0.44, -0.44), (0.26, -0.158), (0, -0.158)]), along((0, 0, 0), UP), 64 if hi() else L(20, 10, 6))
    if kit.Q == 2: rod('steel', (0, -0.2, 0), (0, 0, 0), 0.14, 5); return
    H = along((0, 0, 0), UP); lathe('steel', [(0.115, -0.20), (0.115, -0.06)], H, 44); lathe('gear', [(0.118, -0.142), (0.228, -0.142), (0.25, -0.134), (0.25, -0.112), (0.228, -0.104), (0.118, -0.104)], H, 64)
    if hi():
        [bolt((math.cos(a) * 0.355, -0.1735, math.sin(a) * 0.355), (math.cos(a) * 0.35, 1, math.sin(a) * 0.35), 0.0075) for a in [i / 24 * math.tau for i in range(24)]]; [bolt((math.cos(a) * 0.238, -0.108, math.sin(a) * 0.238), (math.cos(a) * 0.3, 1, math.sin(a) * 0.3), 0.0055, 'steel', False) for a in [i / 18 * math.tau for i in range(18)]]
        for i in range(3): a = i / 3 * math.tau + 0.4; c, q = math.cos(a), math.sin(a); cyl('gear', (c * 0.215, -0.19, q * 0.215), (c * 0.212, -0.14, q * 0.212), 0.021, None, 20, 0.003)
def arm():   # one of a head's three, along -z: the flapping hinge, the long pitch housing, the fork that takes the blade at 0.7
    if kit.Q == 1: box('gear', (0, 0.02, -0.27), (0.24, 0.13, 0.20)); rod('gear', (0, 0.02, -0.34), (0, 0.02, -0.68), 0.078, 6); box('gear', (0, 0.02, -0.74), (0.32, 0.066, 0.17)); rod('gear', (0.23, -0.12, -0.10), (0.085, 0.02, -0.47), 0.018, 3); return
    if hi(): box('gear', (0, 0.02, -0.255), (0.24, 0.135, 0.15), 0.024, None, lambda x, y, z: (x * (1 + 0.2 * z), y, z), 3)
    else: box('gear', (0, 0.02, -0.27), (0.23, 0.13, 0.20))
    for w in (-1, 1): prism('gear', [(-0.46, -0.035), (-0.46, 0.075), (-0.38, 0.088), (-0.315, 0.066), (-0.285, 0.02), (-0.315, -0.028), (-0.38, -0.05)], 'x', *sorted((w * 0.072, w * 0.118)), 0.009, 3)
    lathe('gear', [(0, 0.40), (0.074, 0.40), (0.084, 0.408), (0.084, 0.47), (0.078, 0.478), (0.078, 0.60), (0.084, 0.608), (0.084, 0.64), (0.070, 0.652), (0.070, 0.69), (0, 0.69)] if hi() else [(0, 0.38), (0.080, 0.38), (0.080, 0.68), (0, 0.68)], along((0, 0.02, 0), FWD), 44)
    box('gear', (0, 0.02, -0.745), (0.33, 0.066, 0.17), 0.014, None, lambda x, y, z: (x * (0.9 - 0.2 * z), y, z), 3)
    a, b = Vector((0.225, -0.118, -0.09)), Vector((0.215, 0.012, -0.475))   # the pitch link, its horn; the damper on the other side
    box('gear', (0.145, 0.012, -0.475), (0.18, 0.045, 0.065), 0.012, None, lambda x, y, z: (x, y, z * (1 - 0.35 * (x + 0.5)))); p, q = Vector((-0.20, 0.045, -0.20)), Vector((-0.165, 0.045, -0.68))
    if hi():
        cyl('steel', (-0.142, 0.02, -0.345), (0.142, 0.02, -0.345), 0.032, None, 30, 0.005); [cyl('steel', (w * 0.13, 0.02, -0.345), (w * 0.153, 0.02, -0.345), 0.022, None, 6, 0.002) for w in (-1, 1)]
        for x in (-0.085, 0.085): cyl('steel', (x, -0.036, -0.765), (x, 0.078, -0.765), 0.023, None, 26, 0.003); [lathe('gear', [(0.023, 0), (0.040, 0), (0.040, 0.008), (0.023, 0.013)], along((x, 0.02 + w * 0.033, -0.765), (0, w, 0)), 24) for w in (-1, 1)]
        for w in (a, b): ball('gear', w, 0.026, 18)
        m = a.lerp(b, 0.5); d = (b - a).normalized(); cyl('steel', a, b, 0.0135, None, 16, 0.002); cyl('gear', m - d * 0.07, m + d * 0.07, 0.019, None, 6, 0.002)
        cyl('gear', p.lerp(q, 0.08), p.lerp(q, 0.60), 0.036, None, 28, 0.005); cyl('steel', p.lerp(q, 0.58), q, 0.015, None, 16, 0.002); [ball('gear', w, 0.027, 16) for w in (p, q)]; [lathe('gear', [(0.036, -0.006), (0.041, -0.004), (0.041, 0.004), (0.036, 0.006)], along(p.lerp(q, t), q - p), 28) for t in (0.14, 0.34, 0.54)]; box('gear', (-0.125, 0.045, -0.68), (0.10, 0.028, 0.05), 0.007); box('gear', (-0.15, 0.045, -0.20), (0.12, 0.034, 0.06), 0.008)
        [lathe('steel', [(0.0845, h - 0.005), (0.089, h - 0.002), (0.089, h + 0.002), (0.0845, h + 0.005)], along((0, 0.02, 0), FWD), 44) for h in (0.422, 0.439, 0.456)]; [bolt((math.cos(t) * 0.0835, 0.02 + math.sin(t) * 0.0835, -0.624), (math.cos(t), math.sin(t), 0), 0.006, 'steel', False) for t in [i / 10 * math.tau for i in range(10)]]; tube('rubber', [(0.03, 0.10, -0.24), (0.05, 0.13, -0.33), (0.045, 0.11, -0.44)], 0.0065, 0.05, 8)
    else: rod('steel', a, b, 0.016, 4); rod('gear', (-0.13, 0.045, -0.17), p.lerp(q, 0.62), 0.035, 6); rod('steel', p.lerp(q, 0.6), q + Vector((0.03, -0.005, -0.03)), 0.017, 4)
def hub():
    """a rotor's head, turning about y at its joint: three arms round a forged middle, an oil tank between every two, the cap"""
    with joint('hub'):
        H = along((0, 0, 0), UP)
        if kit.Q == 2: kit.lathe_as('gear', [(0, -0.09), (0.24, -0.06), (0.24, 0.08), (0.15, 0.20), (0, 0.21)], H, 7); [rod('gear', ry(i * math.tau / 3) @ Vector((0, 0.02, -0.18)), ry(i * math.tau / 3) @ Vector((0, 0.02, -0.80)), 0.10, 4) for i in range(3)]; return
        lathe('gear', [(0, -0.095), (0.17, -0.092), (0.225, -0.078), (0.25, -0.05), (0.246, 0.055), (0.215, 0.092), (0.16, 0.108), (0.10, 0.112), (0, 0.112)], H, 64)
        lathe('gear', [(0, 0.10), (0.165, 0.10), (0.175, 0.112), (0.172, 0.150), (0.150, 0.182), (0.105, 0.202), (0.05, 0.209), (0, 0.21)], H, 56)
        copies('hcarm', arm, [ry(i * math.tau / 3) for i in range(3)])
        for i in range(3):   # the oil tanks
            with frame(ry((i + 0.5) * math.tau / 3)): lathe('gear', [(0, 0.0), (0.056, 0.0), (0.062, 0.008), (0.062, 0.10), (0.052, 0.118), (0.02, 0.126), (0, 0.126)], along((0, 0.015, -0.265), UP), 30)
        if hi():
            [bolt((math.cos(a) * 0.135, 0.1865, math.sin(a) * 0.135), (math.cos(a) * 0.45, 1, math.sin(a) * 0.45), 0.0075, 'steel') for a in [i / 9 * math.tau for i in range(9)]]; [bolt((math.cos(a) * 0.198, 0.0985, math.sin(a) * 0.198), (math.cos(a) * 0.35, 1, math.sin(a) * 0.35), 0.0095, 'steel') for a in [i / 12 * math.tau for i in range(12)]]
            for i in range(3):
                with frame(ry((i + 0.5) * math.tau / 3)): lathe('pane_', [(0.0622, 0.05), (0.0636, 0.053), (0.0636, 0.078), (0.0622, 0.081)], along((0, 0.015, -0.265), UP), 30); cyl('steel', (0, 0.139, -0.265), (0, 0.150, -0.265), 0.018, None, 6, 0.002); tube('gear', [(0.03, 0.05, -0.318), (0.10, 0.045, -0.335), (0.16, 0.035, -0.27)], 0.006, 0.03, 8)
BLADE = [((-0.17, 0.02, -0.72), (0.17, 0.02, -0.72), 0.055), ((-0.315, 0.022, -1.12), (0.315, 0.012, -1.12), 0.056), ((-0.31, 0.02, -6.18), (0.31, 0.012, -6.18), 0.042), ((-0.28, 0.02, -6.50), (0.31, 0.014, -6.50), 0.03), ((-0.17, 0.02, -6.60), (0.30, 0.017, -6.60), 0.016)]
def blade():
    """one blade along -z from its joint, the leading edge at -x: broad and straight, its tip cut back, a guard along its nose"""
    with joint('blade'):
        S = BLADE; foil('blade', S, UP)
        if not hi(): return
        foil('steel', S, UP, 0.10, 0.965, 0.0012, 26, True, 0.0, 0.08); foil('yellow', S, UP, 0.93, 0.965, 0.0009, 34, True, 0.0, 1.0)
        for i in range(18): foil('blade', S, UP, 0.10 + i * 0.0458, 0.0993 + (i + 1) * 0.0458, 0.0007, 26, True, 0.13, 1.0)
        for b, c in ((0.085, 0.003), (0.066, 0.006), (0.046, 0.009)): foil('blade', S, UP, 0.006, b, c, 30, True, 0.06, 0.94)
        for u in (0.70, 0.765): p, n = foil_at(S, UP, u, 0.985); box('gear', p + Vector((0.03, -0.002, 0)), (0.07, 0.0022, 0.34), 0.0008); [rivet(p + Vector((0.006, 0.0006, z)), UP, 0.004, 'gear') for z in np.linspace(-0.15, 0.15, 7)]
        for w in (1, -1): [bolt(*foil_at(S, UP, u, c, w), 0.011, 'steel') for u, c in ((0.012, 0.3), (0.012, 0.7), (0.034, 0.3), (0.034, 0.7))]; [rivet(*foil_at(S, UP, u, 0.14, w), 0.004, 'blade') for u in np.linspace(0.105, 0.92, 96)]

# ---- its paint, over the other helicopters' ------------------------------------------------------------------------------------
def dress(P, give, lift, soot):
    """paint.py's materials for the two: quilted lining, red webbing, a cabin floor worn to its metal"""
    if not hasattr(P, 'hauler'):
        put_on, P.dress = P.dress, lambda give: None; wear(P, None, lift, soot); P.dress = put_on
        P.hauler = P.surface
        def surface(t, n):
            if n == 'liner': f = t.noise(9, 4, 0.6); g = t.noise(70, 3, 0.6); return P.weather(t, t.mix(f, (0.205, 0.218, 0.195), (0.16, 0.172, 0.153)), None, t.add(0.72, t.mul(g, 0.12)), 0.0, t.mul(g, 0.12), wear=0.25, streaks=0.5, rust=0.0, dust=0.25)
            if n == 'web': f = t.noise(26, 4, 0.6); return P.weather(t, t.mix(f, (0.19, 0.022, 0.014), (0.12, 0.017, 0.012)), None, 0.85, 0.0, t.mul(t.noise(160, 2, 0.5), 0.25), wear=0.0, streaks=0.0, rust=0.0, dust=0.45)
            if n == 'floor': f = t.noise(7, 6, 0.7); g = t.noise(110, 3, 0.6); return P.weather(t, t.mix(t.step(f, 0.42, 0.68), (0.088, 0.09, 0.083), (0.175, 0.17, 0.155)), None, t.add(0.55, t.mul(g, 0.2)), 0.1, t.mul(g, 0.3), wear=0.9, primer=(0.23, 0.22, 0.2), streaks=0.0, rust=0.0, dust=0.6)
            return P.hauler(t, {'lens': 'lamp', 'pane_': 'glass'}.get(n, n))
        P.surface = surface
    P.dress(give)
