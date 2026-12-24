"""The AH-9 at full detail: the original the Vael's attack helicopter is baked from, as tank.py is their tank's. The design
is build_heli's in build_models.py: a gunship with a troop cabin, a stepped cockpit under a faceted canopy, twin engines
over the cabin, stub wings with a rocket pod and two missiles each, skids. Its outline and its joints are the game's
(writeHeliMesh in public/js/models.js, the hitboxes in shared/vehicles.js). What hung in the air there stands on
something here: the flare dispensers on the boom, the infra-red jammer on the engine deck."""
import math, sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *
from air import *
import kit

LIT, MAIN, DENS = {'pane': 'glass'}, 'body', {'blade': 0.55, 'trotor': 0.9, 'hub': 0.9, 'gun': 1.1}   # (low.py: the windows are a mesh of their own, as the game draws them)
ROUND = 1.35
HUB, TAIL, GUN, CAMO, BLADES = (0, 3.32, 0.2), (0.25, 3.0, 6.3), (0, 0.8, -3.2), 'vael', 4
JOINTS = {'body': (0, 0, 0), 'hub': HUB, 'blade': HUB, 'trotor': TAIL, 'gun': GUN}
UP, FWD = (0, 1, 0), (0, 0, -1)
BODY = Skin([(-3.715, 0.012, 0.012, 1.05, 2.0), (-3.70, 0.062, 0.058, 1.05, 2.0), (-3.655, 0.13, 0.12, 1.05, 2.0), (-3.5, 0.25, 0.22, 1.05, 2.15), (-3.0, 0.475, 0.415, 1.08, 2.5), (-2.4, 0.635, 0.575, 1.14, 2.85), (-1.6, 0.795, 0.75, 1.28, 3.2), (-0.6, 0.915, 0.94, 1.55, 3.6), (0.9, 0.915, 0.97, 1.6, 3.6),
             (1.6, 0.73, 0.79, 1.78, 2.9), (2.2, 0.455, 0.505, 1.99, 2.4), (3.2, 0.3, 0.32, 2.08, 2.0), (5.2, 0.22, 0.23, 2.12, 2.0), (6.48, 0.15, 0.17, 2.15, 2.0), (6.53, 0.128, 0.146, 2.15, 2.0), (6.56, 0.075, 0.085, 2.15, 2.0), (6.568, 0.012, 0.012, 2.15, 2.0)])
DECK = Skin([(-0.86, 0.06, 0.03, 2.60, 2.4), (-0.75, 0.2, 0.12, 2.62, 2.8), (-0.5, 0.42, 0.3, 2.62, 3.0), (1.0, 0.44, 0.32, 2.62, 3.0), (1.5, 0.3, 0.22, 2.62, 2.8), (2.0, 0.13, 0.1, 2.6, 2.4), (2.14, 0.04, 0.03, 2.58, 2.0)])
NAC = Skin([(-0.36, 0.232, 0.232, 2.5, 2.05), (-0.2, 0.298, 0.288, 2.5, 2.5), (1.0, 0.308, 0.3, 2.5, 2.6), (1.5, 0.24, 0.24, 2.5, 2.3), (1.62, 0.212, 0.212, 2.505, 2.0)], 0.52)

def lay(p, x, y):
    """a frame at p: x along, y up it, z off"""
    x, y = Vector(x).normalized(), Vector(y).normalized(); return at(p) @ Matrix((x, y, x.cross(y))).transposed().to_4x4()
def tri(v, f, n, mat, M=None):   # faces turned to look along n
    a, b, c = (Vector(v[i]) for i in f[0][:3]); put(mat, v, f if (b - a).cross(c - a).dot(Vector(n)) > 0 else [q[::-1] for q in f], M)
def turnbuckle(p, n, r=0.0085, mat='paint'):   # a quarter-turn fastener: a dished head with its slot
    def make(): lathe('m', [(1.0, -0.2), (1.0, 0.1), (0.85, 0.22), (0.3, 0.12), (0, 0.1)], None, 16); box('dark', (0, 0, 0.17), (1.1, 0.2, 0.12), 0.0)
    if hi(): stamp('turn', make, along(p, n, R.random() * 6.28) @ Matrix.Scale(r, 4), {'m': mat})
def rrect(w, h, r, x=0.0, y=0.0, k=6): return [(x + sx * (w / 2 - r) + math.cos(a) * r, y + sy * (h / 2 - r) + math.sin(a) * r) for q, (sx, sy) in enumerate(((1, 1), (-1, 1), (-1, -1), (1, -1))) for a in [(q + i / k) * math.pi / 2 for i in range(k + 1)]]
def hatch(sk, z0, z1, a, b, r=0.03, out=0.0018, fast=0.11, hinged=None, mat='paint', latches=0):
    """an access door lying on the skin: its fasteners round it, or a hinge along one edge (t, b, f, r) and latches facing it"""
    sk.patch(mat, z0, z1, a, b, out, 0.0, 0.005, 0.0018, 0.04, r)
    if not hi(): return
    P, N = sk.way(z0, z1, a, b, r, out=out, inset=0.013); a, b = sk.edge(a), sk.edge(b)
    if fast:
        L = 0.0; last = -1.0
        for i, (p, n) in enumerate(zip(P, N)):
            L += (p - P[i - 1]).length if i else 0
            if L - last >= fast * 0.92 or not i: turnbuckle(p, n); last = L
    if hinged:
        z = {'f': z0, 'r': z1}.get(hinged)
        if z is None: q = a if hinged == 't' else b; p0, p1 = sk(q(z0 + r), z0 + r, 0.004), sk(q(z1 - r), z1 - r, 0.004)
        else: p0, p1 = sk(a(z) + r / sk.round(z), z, 0.004), sk(b(z) - r / sk.round(z), z, 0.004)
        hinge(p0, p1, sk.n((a(z0) + b(z0)) / 2, (z0 + z1) / 2), 0.0055, max(5, round((p1 - p0).length / 0.03)))
    for i in range(latches):
        t = (i + 1) / (latches + 1); zz = z0 + (z1 - z0) * t; u, w = (b, 1) if hinged == 't' else (a, -1); u = u(zz) - w * 0.03 / sk.round(zz); p, n = sk(u, zz, out), sk.n(u, zz); d = sk(u + w * 0.02, zz) - sk(u - w * 0.02, zz); latch(p, n, d, 0.8)

# ---- the fuselage ---------------------------------------------------------------------------------------------------
Y = lambda y: ('y', y)
BAYS = [(-3.5, -3.02, [0, 0.33, 0.62, 1]), (-3.02, -2.4, [0, 0.42, 0.68, 1]), (-2.4, -1.72, [0, 0.36, 0.55, 0.74, 1]), (-1.72, -1.02, [0, 0.34, Y(1.36), Y(0.92), 1]), (-1.02, -0.42, [0, Y(2.2), Y(1.36), Y(0.92), 1]), (-0.42, 1.06, [0, Y(2.2), Y(1.045), Y(0.84), 1]),
        (1.06, 1.62, [0, Y(2.2), Y(1.6), 0.7, 1]), (1.62, 2.25, [0, 0.36, 0.66, 1]), (2.25, 3.0, [0, 0.36, 0.7, 1]), (3.0, 3.75, [0, 0.4, 0.72, 1]), (3.75, 4.5, [0, 0.4, 0.72, 1]), (4.5, 5.25, [0, 0.4, 0.72, 1]), (5.25, 5.92, [0, 0.5, 1]), (5.92, 6.48, [0, 0.5, 1])]
def fuselage():
    BODY.shell('paint', -0.0055)
    for s in (-1, 1):
        with side(s):
            for z0, z1, e in BAYS:
                for a, b in zip(e, e[1:]):
                    BODY.patch('paint', z0, z1, a, b, step=0.05 if z0 > -3 else 0.022); BODY.rivets(z0, z1, a, b)
                    if z1 - z0 > 0.6 and z0 > -1.1: zm = (z0 + z1) / 2; [rivet(BODY(u, z), BODY.n(u, z), 0.0048) for u, z in BODY.line(zm, zm, lambda z, a=BODY.edge(a): a(z) + 0.05 / BODY.round(z), lambda z, b=BODY.edge(b): b(z) - 0.05 / BODY.round(z), 0.055)]   # (to the frame behind)
            # doors in the skin: the avionics bay in the nose, the ammunition's, batteries, hydraulics, the boom's baggage
            hatch(BODY, -2.94, -2.5, Y(1.27), Y(0.98), 0.04, hinged='t', latches=2, fast=0); hatch(BODY, -2.3, -1.86, Y(1.2), Y(0.86), 0.04); hatch(BODY, -1.6, -1.16, Y(1.24), Y(0.98), 0.04, hinged='f', fast=0.12)
            hatch(BODY, 1.14, 1.54, Y(2.1), Y(1.72), 0.05, hinged='t', latches=2, fast=0); hatch(BODY, 1.72, 2.14, 0.4, 0.6, 0.04); hatch(BODY, 2.4, 2.84, 0.4, 0.62, 0.05); hatch(BODY, 4.54, 4.78, 0.44, 0.62, 0.04); hatch(BODY, 0.1, 0.62, 0.8, 0.94, 0.04); hatch(BODY, -0.95, -0.5, 0.8, 0.94, 0.04)
            # steps let into the side below the cockpits
            for z, y in ((-2.06, 1.42), (-1.36, 1.46), (-0.72, 1.24)):
                if z > -1: continue
                e = (0.065, 0.045); BODY.patch('dark', z - e[0], z + e[0], Y(y + e[1]), Y(y - e[1]), 0.0006, 0, 0.004, 0.0005, 0.03, 0.02); P, N = BODY.way(z - e[0], z + e[0], Y(y + e[1]), Y(y - e[1]), 0.02); strap('paint', P, N, slab(0.012, 0.004), True); p = BODY(BODY.by(y - 0.03, z), z, 0.004); box('gear', p, (0.012, 0.01, 0.12), 0.003)
            # a doubler where the wing's spars come out, bolted through
            BODY.patch('paint', -0.98, 0.08, Y(1.46), Y(1.2), 0.0022, 0, 0.004, 0.002, 0.05, 0.05); BODY.rivets(-0.98, 0.08, Y(1.46), Y(1.2), 0.02, 0.05, 0.007, out=0.0022)
            # the seam between cabin and boom: a bolted band
            for z in (1.62, 2.25):
                P = [BODY(u, z, 0) for u in np.linspace(0, 1, 40)]; N = [BODY.n(u, z) for u in np.linspace(0, 1, 40)]; strap('paint', P, N, slab(0.05, 0.003), False)
                [bolt(p, n, 0.0065, 'paint', False) for p, n in list(zip(P, N))[1:-1:2]] if z > 2 else [rivet(p + n * 0.003, n, 0.0055) for p, n in list(zip(P, N))[1:-1]]

def windows():
    """the cabin's sliding doors in their rails, the fixed window ahead of them"""
    for s in (-1, 1):
        with side(s):
            z0, z1, y0, y1 = -0.945, -0.495, 1.68, 2.04
            BODY.patch('pane', z0, z1, Y(y1), Y(y0), 0.004, 0, 0.006, 0.002, 0.05, 0.07);
            if hi():
                P, N = BODY.way(z0, z1, Y(y1), Y(y0), 0.07); strap('rubber', P, N, [(u + 0.004, h) for u, h in bead(0.011)], True); P, N = BODY.way(z0 - 0.03, z1 + 0.03, Y(y1 + 0.03), Y(y0 - 0.03), 0.1); strap('paint', P, N, slab(0.044, 0.0035), True); [screw(p + n * 0.0035, n, 0.0055) for p, n in list(zip(P, N))[::1]]
            with frame(at((0.93, 1.62, 0.3))):   # the door: 1.3 long, 1.02 high, its face at x 0.9475
                prism('paint', rrect(1.3, 1.02, 0.09), 'x', -0.03, 0.0175, 0.006, 3, [rrect(0.8, 0.42, 0.075, 0.0, 0.24)] if hi() else ())
                if hi():
                    prism('pane', rrect(0.82, 0.44, 0.08, 0.0, 0.24), 'x', 0.002, 0.012, 0.001)
                    strap('rubber', [(0.0165, y, z) for z, y in rrect(0.795, 0.415, 0.073, 0.0, 0.24)], [(1, 0, 0)] * 28, bead(0.0105), True)
                    prism('paint', rrect(0.895, 0.515, 0.115, 0.0, 0.24), 'x', 0.0165, 0.0195, 0.0012, 1, [rrect(0.822, 0.442, 0.084, 0.0, 0.24)])
                    [screw((0.0195, y, z), (1, 0, 0), 0.0055) for z, y in ring_pts(rrect(0.858, 0.478, 0.1, 0, 0.24), 0.062)]
                    [rivet((0.0175, y, z), (1, 0, 0), 0.0052) for z, y in ring_pts(rrect(1.262, 0.982, 0.075), 0.045)]
                    # the door's lock: a dished plate, its lever, the emergency release
                    lathe('paint', [(0.062, 0.0), (0.062, 0.003), (0.057, 0.0045), (0.052, 0.002), (0.02, 0.001), (0, 0.001)], along((0.0175, -0.02, -0.545), (1, 0, 0)), 32); box('gear', (0.024, -0.045, -0.545), (0.012, 0.105, 0.022), 0.004); cyl('gear', (0.012, -0.0, -0.545), (0.031, -0.0, -0.545), 0.014, None, 16, 0.002)
                    handle((0.0175, 0.06, 0.5), (0.0175, 0.2, 0.5), (1, 0, 0), 0.035, 0.008, 'gear')
                    for z in (-0.56, 0.56):   # the rollers' arms, up into the rail and down
                        for y, w in ((0.51, 1), (-0.51, -1)): box('gear', (0.02, y - w * 0.012, z), (0.018, 0.075, 0.07), 0.004); bolts([(0.029, y - w * 0.03, z - 0.02), (0.029, y - w * 0.03, z + 0.02)], (1, 0, 0), 0.0065, 'gear', False)
            for y, w in ((2.165, 1), (1.085, -1)):   # its rails: a channel, open toward the door, on a bolted foot
                if hi():
                    box('gear', (0.95, y, 0.52), (0.012, 0.05, 1.94), 0.002); box('gear', (0.962, y + w * 0.021, 0.52), (0.03, 0.007, 1.94), 0.002); box('gear', (0.975, y + w * 0.012, 0.52), (0.005, 0.022, 1.94), 0.0015)
                    [bolt((0.956, y - w * 0.008, z), (1, 0, 0), 0.0055, 'gear', False) for z in np.linspace(-0.4, 1.44, 24)]; [box('gear', (0.958, y, z), (0.03, 0.045, 0.02), 0.004) for z in (-0.45, 1.49)]
                else: box('gear', (0.955, y, 0.5), (0.02, 0.03, 1.9))
            box('grip', (0.985, 0.775, 0.3), (0.2, 0.022, 0.5), 0.006)   # the boarding step on its two brackets
            if hi():
                for z in (0.12, 0.48): tube('gear', [(0.80, 0.86, z), (0.92, 0.752, z), (1.07, 0.752, z)], 0.012, 0.04, 12); bolts([(1.0, 0.788, z), (0.94, 0.788, z)], UP, 0.0055, 'gear')
                sweep('gear', fillet([(0.89, 0.775, 0.05), (1.086, 0.775, 0.05), (1.086, 0.775, 0.55), (0.89, 0.775, 0.55)], 0.03), circ(0.009, 10))
def ring_pts(P, pitch):   # evenly round a closed outline
    P = [Vector((*p, 0)) for p in P]; return [(p.x, p.y) for p in resample(P, pitch, True)]

# ---- the cockpits' canopy ---------------------------------------------------------------------------------------------
CST = [(-3.08, 0.3, 0.1, 1.32, 1.42), (-2.55, 0.54, 0.3, 1.3, 1.96), (-1.8, 0.62, 0.36, 1.4, 2.08), (-1.72, 0.64, 0.38, 1.42, 2.27), (-0.95, 0.7, 0.42, 1.55, 2.44), (-0.45, 0.66, 0.38, 1.7, 2.42)]
def can(q, z):
    """a place on the canopy: q 0 its foot, 1 the ridge down its side, 2 the roof's edge, 3 the middle of the roof"""
    k = max(0, min(len(CST) - 2, sum(z >= c[0] for c in CST) - 1)); a, b = CST[k], CST[k + 1]; t = (z - a[0]) / (b[0] - a[0]); wb, wt, yb, yt = (a[i] * (1 - t) + b[i] * t for i in (1, 2, 3, 4)); P = [(wb, yb), (wb * 1.04, yb + 0.45 * (yt - yb)), (wt, yt), (0, yt)]
    i = min(2, int(q)); t = q - i; return Vector((P[i][0] * (1 - t) + P[i + 1][0] * t, P[i][1] * (1 - t) + P[i + 1][1] * t, z))
def pane(k, i):   # between two stations: 0 the lower side, 1 the upper, 2 the roof (right half): its corners and normal
    z0, z1 = CST[k][0], CST[k + 1][0]; e = 1e-6; A, B_, C, D = can(i, z0), can(i + 1, z0), can(i + 1, z1 - e), can(i, z1 - e); n = (C - A).cross(D - B_).normalized(); n = n if n.x + n.y > 0 or (i == 2 and n.y > 0) else -n; return [A, B_, C, D], n
def sill_line():
    """where the canopy comes out of the fuselage, right half, front to back (traced on a grid)"""
    f = lambda p: abs(p.x / BODY.at(p.z)[0]) ** BODY.at(p.z)[3] + abs((p.y - BODY.at(p.z)[2]) / BODY.at(p.z)[1]) ** BODY.at(p.z)[3] - 1
    QS, ZS = np.linspace(0, 3, 91), np.linspace(-3.079, -0.451, 264); G = [[(can(q, z), f(can(q, z))) for z in ZS] for q in QS]; seg = []
    cut = lambda a, b: a[0].lerp(b[0], a[1] / (a[1] - b[1]))
    for i in range(len(QS) - 1):
        for j in range(len(ZS) - 1):
            c = [G[i][j], G[i + 1][j], G[i + 1][j + 1], G[i][j + 1]]; h = [cut(a, b) for a, b in zip(c, c[1:] + c[:1]) if (a[1] > 0) != (b[1] > 0)]
            if len(h) >= 2: seg.append((h[0], h[1]))
    p = max((s for s in seg), key=lambda s: -s[0].z)[0]; way = [p]; left = seg[:]
    while left:
        b = min(left, key=lambda s: min((s[0] - way[-1]).length, (s[1] - way[-1]).length)); d0, d1 = (b[0] - way[-1]).length, (b[1] - way[-1]).length
        if min(d0, d1) > 0.05: break
        way += [b[1]] if d0 < d1 else [b[0]]; left.remove(b)
    way = [q for i, q in enumerate(way) if not i or (q - way[i - 1]).length > 1e-4]; return [Vector(q) for q in resample(way, 0.02)]
def sill_runs():
    """the sill between its corners"""
    S = sill_line(); C_ = [0] + [i for i in range(2, len(S) - 2) if (S[i + 1] - S[i]).angle(S[i] - S[i - 1]) > 0.7] + [len(S) - 1]; runs = []
    for i, j in zip(C_, C_[1:]):
        W = S[i:j + 1]
        for _ in range(2): W = [W[0]] + [(a + b * 2 + c) / 4 for a, b, c in zip(W, W[1:], W[2:])] + [W[-1]]
        if len(W) > 2: runs.append(W)
    return runs
def canopy():
    n_ = {(k, i): pane(k, i)[1] for k in range(5) for i in range(3)}; mir = lambda v: Vector((-v.x, v.y, v.z))
    for s in (-1, 1):
        with side(s):
            for k in range(5):
                for i in range(3):
                    P, n = pane(k, i); m = 14 if hi() else 1; z0, z1 = CST[k][0], CST[k + 1][0] - 1e-6   # (a pane is a little twisted: cut fine it's the shape the sill was traced from)
                    tri([can(i + a / m if a < m else i + 1 - 1e-9, z0 + (z1 - z0) * c / m)[:] for c in range(m + 1) for a in range(m + 1)], [(c * (m + 1) + a, c * (m + 1) + a + 1, (c + 1) * (m + 1) + a + 1, (c + 1) * (m + 1) + a) for c in range(m) for a in range(m)], n, 'pane')
    runs = sill_runs()
    for s in (-1, 1):
        with side(s):
            for k in range(4):   # a rubber bead round every pane, inside its frame
                for i in range(3):
                    P, n = pane(k, i); P = P if i < 2 else [P[0], mir(P[0]), mir(P[3]), P[3]]
                    if i == 2 and (s < 0 or k == 2): continue
                    c = sum(P, Vector()) / 4; Q = []
                    for a in range(4):
                        p, u, w = P[a], (P[a - 1] - P[a]).normalized(), (P[(a + 1) % 4] - P[a]).normalized(); Q.append(p + (u + w) * (0.034 / max(0.35, u.cross(w).length)))
                    if min((Q[a] - Q[a - 1]).length for a in range(4)) < 0.05: continue
                    W = fillet(Q, 0.018, 4, True); W = [q for a, q in enumerate(W) if (q - W[a - 1]).length > 1e-4]; strap('rubber', W, [n] * len(W), bead(0.008), True)
            # the frame's rails along the ridge and the roof's edge
            for q, a, b in ((1, 0, 1), (2, 1, 2)):
                P, N = [], []
                for k in range(5):
                    for t in np.linspace(0, 1, 7)[:None if k == 4 else -1]:
                        z = CST[k][0] + (CST[k + 1][0] - CST[k][0]) * t; m = n_[k, a] + n_[k, b]; m = m if 0 < t < 1 or k == 0 or t > 0 else m + n_[k - 1, a] + n_[k - 1, b]; P.append(can(q, min(z, -0.4501))); N.append(m.normalized())
                [strap('paint', p, n, slab(0.05, 0.015, 0.004, -0.02)) for p, n in clear_runs(P, N)]; W = resample([p + n * 0.015 for p, n in zip(P, N)], 0.062); [screw(p + Vector((0, 0, 0)), min(zip(P, N), key=lambda x: (x[0] - p).length)[1], 0.0052) for p in W if BODY_out(p)]
            # the sill it stands on
            for run in runs: sweep('paint', run, circ(0.017, 14))   # a moulding along it, a knob in each corner
            [ball('paint', p, 0.0205, 18) for p in {tuple(q[:]) for run in runs for q in (run[0], run[-1])} if abs(p[0]) > 0.01]
            # hand holds, the doors' levers and hinges
            for z, q in ((-1.36, 0.62), (-2.18, 0.72)):
                k = 3 if z > -1.72 else 1; n = n_[k, 0]; p = can(q + 0.23, z); handle(p + n * 0.012 + Vector((0, 0, -0.075)), p + n * 0.012 + Vector((0, 0, 0.075)), n, 0.034, 0.0075, 'gear')
            for z0, z1 in ((-2.44, -1.92), (-1.6, -1.08)):
                k = 1 if z0 < -1.8 else 3; n = (n_[k, 1] + n_[k, 2]).normalized()
                for t in (0.2, 0.8): z = z0 + (z1 - z0) * t; p = can(2, z) + n * 0.017; hinge(p + Vector((0, 0, -0.05)), p + Vector((0, 0, 0.05)), n, 0.009, 5)
            # wipers: a motor's boss, a sprung arm, the blade
            n = n_[0, 2]; b, p, e = Vector((0.13, 0, -2.98)), Vector((0.085, 0, -2.83)), Vector((0.17, 0, -2.64)); on = lambda v, h: Vector((v.x, can(3, v.z).y, v.z)) + n * h
            lathe('gear', [(0.018, -0.02), (0.018, 0.012), (0.012, 0.02), (0, 0.02)], along(on(b, 0.012), n), 16); sweep('gear', [on(b, 0.026), on(b.lerp(p, 0.5), 0.034), on(p.lerp(e, 0.45), 0.022)], flat(0.012, 0.006), up=n); sweep('rubber', [on(p, 0.01), on(p.lerp(e, 0.5), 0.0095), on(e, 0.01)], flat(0.007, 0.018), up=n); sweep('gear', [on(p, 0.02), on(e, 0.02)], flat(0.012, 0.005), up=n)
    for k in range(1, 5):   # the hoops across it
        z = CST[k][0]; H = [(q, 1) for q in np.linspace(0, 2, 13)] + [(q, 1) for q in np.linspace(2, 3, 5)[1:]]; H += [(q, -1) for q, _ in H[-2::-1]]; P, N = [], []
        for q, w in H:
            i = [0] if q < 1 else [0, 1] if q == 1 else [1] if q < 2 else [1, 2] if q == 2 else [2]; n = sum((n_[k - 1, j] + (n_[k, j] if k < 5 else Vector()) for j in i), Vector()) if k not in (2, 3) else sum((n_[1 if k == 2 else 3, j] for j in i), Vector()); p = can(q, z); P.append(p if w > 0 else mir(p)); N.append((n if w > 0 else mir(n)).normalized())
        [strap('paint', p, n, slab(0.056, 0.018, 0.004, -0.02)) for p, n in clear_runs(P, N)]; W = resample([p + n * 0.018 for p, n in zip(P, N)], 0.06); [screw(p, min(zip(P, N), key=lambda x: (x[0] - p).length)[1], 0.0052) for p in W if BODY_out(p)]
    P = [can(3, z) for z in np.linspace(-1.42, -0.47, 14)]; N = [n_[3 if p.z < -0.95 else 4, 2] for p in P]; strap('paint', P, N, slab(0.05, 0.014, 0.004, -0.01)); [screw(p + n * 0.014 + Vector((w * 0.016, 0, 0)), n, 0.0048) for p, n in list(zip(P, N))[::2] for w in (-1, 1)]   # what the wire cutter stands on
    n = n_[0, 2]; P = [Vector((0, can(3, z).y, z)) for z in np.linspace(-3.075, -2.56, 9)]; strap('paint', P, [n] * 9, slab(0.034, 0.014, 0.004, -0.01)); [screw(p + n * 0.014, n, 0.0048) for p in P[1:-1]]   # the windscreen's middle post
def clear_runs(P, N):   # a bar's stretches outside the hull
    out, run = [], []
    for i, (p, q) in enumerate(zip(P, P[1:] + [None])):
        m = max(1, round((q - p).length / 0.015)) if q else 1
        for j in range(m):
            c = p.lerp(q, j / m) if q else p; a, b, y, k = BODY.at(c.z)
            if abs(c.x / a) ** k + abs((c.y - y) / b) ** k > 1.0:
                if j == 0 or not run or q is None: run.append((c, N[i]))
                last = (c, N[i])
            elif run: out.append(run + [last]); run = []
    if run: out.append(run)
    out = [[r[0]] + [b for a, b in zip(r, r[1:]) if (b[0] - a[0]).length > 1e-4] for r in out]; return [([p for p, n in r], [n for p, n in r]) for r in out if len(r) > 1]
def BODY_out(p): a, b, y, n = BODY.at(p.z); return abs(p.x / a) ** n + abs((p.y - y) / b) ** n > 1.02

# ---- the nose -----------------------------------------------------------------------------------------------------------
TUN = Skin([(-3.02, 0.12, 0.05, 0.68, 2.6), (-2.92, 0.17, 0.075, 0.645, 3.0), (-2.3, 0.18, 0.08, 0.64, 3.0), (-2.12, 0.1, 0.05, 0.68, 2.6)])
NOSE = Skin([(-3.62, 0.2, 0.2, 1.24, 2.0), (-3.36, 0.212, 0.2, 1.25, 2.1), (-3.05, 0.16, 0.14, 1.34, 2.1), (-2.82, 0.05, 0.05, 1.42, 2.0)])
def clear(p, n, r, mat):   # a rivet, unless it would stand in the crease with the hull
    a, b, y, k = BODY.at(p.z)
    if abs(p.x / a) ** k + abs((p.y - y) / b) ** k > 1.12: rivet(p, n, r, mat)
def nose():
    if hi():
        NOSE.shell('paint', -0.0045, 0.03, 60); [NOSE.patch('paint', z0, z1, a, b, step=0.022) for z0, z1, a, b in ((-3.62, -3.36, -0.999, 0.0), (-3.62, -3.36, 0.0, 0.999), (-3.36, -2.9, -0.8, 0.0), (-3.36, -2.9, 0.0, 0.8))]
        for a in (-1, 1): NOSE.rivets(-3.62, -3.36, 0.0 if a > 0 else -0.999, 0.999 if a > 0 else 0.0, 0.014, 0.036, make=clear); NOSE.rivets(-3.36, -2.98, 0.0 if a > 0 else -0.62, 0.62 if a > 0 else 0.0, 0.014, 0.036, sides='tf', make=clear)
        with frame(along((0, 1.24, -3.62), FWD)):   # the sight: a ball in its ring, three windows
            lathe('gear', [(0.2, -0.004), (0.2, 0.012), (0.192, 0.02), (0.178, 0.02), (0.172, 0.008), (0.172, -0.03)], None, 64); [bolt((math.cos(a) * 0.186, math.sin(a) * 0.186, 0.02), (0, 0, 1), 0.0055, 'gear', False) for a in [i / 16 * math.tau for i in range(16)]]
            lathe('gear', [(math.sin(t) * 0.166, math.cos(t) * 0.166) for t in np.linspace(math.pi * 0.62, 0.0, 26)], None, 64); lathe('steel', [(0.1665, -0.006), (0.168, 0.0), (0.1665, 0.006)], rx(math.pi / 2), 64)
            for d, r in (((-0.32, 0.1, 1), 0.066), ((0.42, 0.28, 1), 0.04), ((0.42, -0.3, 1), 0.031), ((-0.1, -0.6, 1), 0.02)):
                d = Vector(d).normalized(); h = math.sqrt(0.166 ** 2 - r * r); X = along((0, 0, 0), d); lathe('gear', [(r + 0.013, h - 0.014), (r + 0.012, 0.167), (r + 0.01, 0.17), (r, 0.171), (r - 0.003, 0.166)], X, 48); lathe('glass', [(r - 0.001, 0.1665), (r * 0.6, 0.1685), (0, 0.1695)], X, 40); [screw(X @ Vector((math.cos(a) * (r + 0.005), math.sin(a) * (r + 0.005), 0.1705)), d, 0.0032, 'gear') for a in [i / 8 * math.tau for i in range(8)]]
        for s in (-1, 1):   # pitot heads on their masts, a yaw vane, formation light strips
            with side(s):
                p, n = BODY(BODY.by(1.0, -3.36), -3.36), BODY.n(BODY.by(1.0, -3.36), -3.36); lathe('paint', [(0.034, -0.01), (0.032, 0.004), (0.016, 0.016), (0.012, 0.05)], along(p, n), 24); q = p + n * 0.055
                tube('gear', [p + n * 0.02, q, q + Vector((0.004, 0, -0.42))], 0.0095, 0.03, 14); lathe('steel', [(0.0095, 0), (0.0095, 0.06), (0.007, 0.075), (0.0045, 0.078), (0.0045, 0.05)], along(q + Vector((0.004, 0, -0.42)), FWD), 18)
        # wire cutters, over the cockpit and under the chin: a toothed blade between two plates
        for P, y0 in (([(-1.36, 2.33), (-0.95, 2.42), (-0.95, 2.45), (-1.08, 2.70), (-1.15, 2.73), (-1.17, 2.66), (-1.33, 2.38)], 2.44), ([(-2.76, 0.70), (-2.28, 0.64), (-2.3, 0.58), (-2.56, 0.31), (-2.63, 0.28), (-2.64, 0.35), (-2.74, 0.62)], 0.62)):
            prism('gear', P, 'x', -0.004, 0.004, 0.0015); [prism('gear', [(z * 0.72 + (-1.13 if y0 > 1 else -2.52) * 0.28, y * 0.72 + (2.5 if y0 > 1 else 0.53) * 0.28) for z, y in P], 'x', x - 0.003, x + 0.003, 0.0015) for x in (-0.009, 0.009)]; [bolt((sx * 0.012, y, z), (sx, 0, 0), 0.0058, 'gear', False) for sx in (-1, 1) for z, y in (((-1.06, 2.46), (-1.13, 2.57), (-1.22, 2.44)) if y0 > 1 else ((-2.45, 0.6), (-2.55, 0.5), (-2.62, 0.59)))]
    # the chin: the fairing the gun's turret turns in, the ammunition's tunnel behind it
    # (its profile from the inside round to the outside: the other way it's inside out, and the gunner, who looks out from in there, sees its wall)
    lathe('paint', [(0.205, 0.1), (0.205, 0.05), (0.215, 0.04), (0.25, 0.045), (0.262, 0.06), (0.268, 0.1), (0.262, 0.2425)], along((0, 0.585, -3.2), UP), 64)
    if hi(): [bolt((math.cos(a) * 0.262, 0.69, -3.2 + math.sin(a) * 0.262), (math.cos(a), 0, math.sin(a)), 0.0055, 'paint', False) for a in [i / 24 * math.tau for i in range(24)]]; lathe('dark', [(0, 0.1), (0.205, 0.1)], along((0, 0.585, -3.2), UP), 40)
    if hi():
        TUN.shell('paint', -0.004, 0.03, 48)
        for a, b in ((-0.999, -0.42), (0.42, 0.999)): TUN.patch('paint', -2.94, -2.62, a, b); TUN.patch('paint', -2.62, -2.28, a, b); TUN.rivets(-2.94, -2.62, a, b, 0.012, 0.034, 0.0046); TUN.rivets(-2.62, -2.28, a, b, 0.012, 0.034, 0.0046)

def gun():
    """the chin gun, about its pivot, bore along -z: a ball turret and a three-barrelled cannon in its jacket. The gunner's eye is
    5 cm over the pivot, looking along the bore (vehicleCamera, 'chin'): the ball is cut off at the eye's height and has nothing
    in it, the jacket is open at its back, so that all he sees is the jacket ahead of him"""
    with joint('gun'):
        ball_ = [(math.sin(t) * 0.2, -math.cos(t) * 0.2) for t in np.linspace(0, 1.85, 5 if kit.Q == 2 else 19)]; kit.lathe_as('paint', ball_, along((0, 0, 0), UP), 7) if kit.Q == 2 else lathe('paint', ball_, along((0, 0, 0), UP), 56)   # the ball under it
        if kit.Q == 2: rod('gear', (0, -0.05, -0.17), (0, -0.05, -0.57), 0.085, 4); rod('steel', (0, -0.05, -0.5), (0, -0.05, -1.03), 0.052, 4); return
        lathe('gear', [(0.066, 0.0), (0.066, 0.13), (0.072, 0.136), (0.066, 0.404), (0.06, 0.41), (0, 0.41)], along((0, -0.05, -0.16), FWD), 40)
        if hi():
            lathe('paint', [(0.2015, -0.05), (0.2045, -0.044), (0.2045, -0.036), (0.2015, -0.03)], along((0, 0, 0), UP), 56); [rivet((math.cos(a) * 0.186, -0.075, math.sin(a) * 0.186), (math.cos(a), -0.4, math.sin(a)), 0.005) for a in [i / 26 * math.tau for i in range(26)]]
            for s in (-1, 1): tube('gear', [(s * 0.05, -0.095, -0.17), (s * 0.055, -0.108, -0.28), (s * 0.05, -0.1, -0.44)], 0.007, 0.05, 10)
            for h in (-0.33, -0.38, -0.43, -0.48): lathe('gear', [(0.069, -0.007), (0.077, -0.004), (0.077, 0.004), (0.069, 0.007)], along((0, -0.05, h), FWD), 40)
        for i in range(3):
            a = i / 3 * math.tau + math.pi / 2; x, y = math.cos(a) * 0.033, -0.05 + math.sin(a) * 0.033; X = along((x, y, -0.5), FWD)
            if hi(): lathe('steel', [(0.0185, 0), (0.0185, 0.12), (0.0165, 0.135), (0.0155, 0.44), (0.0165, 0.45), (0.0165, 0.52), (0.014, 0.525), (0.0095, 0.525), (0.009, 0.5), (0.009, 0.42)], X, 26); lathe('dark', [(0.0092, 0.43), (0, 0.43)], X, 16)
            else: lathe('steel', [(0.0175, 0), (0.0165, 0.53), (0, 0.53)], X, 6)
        for z0, z1, r in ((-0.72, -0.755, 0.06), (-0.975, -1.01, 0.058)): lathe('gear', [(0.02, 0), (r - 0.003, 0), (r, 0.003), (r, z0 - z1 - 0.003), (r - 0.003, z0 - z1), (0.02, z0 - z1)], along((0, -0.05, z0), FWD), 40)

# ---- the engines and the mast -------------------------------------------------------------------------------------------
def engines():
    if hi():
        DECK.shell('paint', -0.005, 0.04, 64)
        for z0, z1, b in ((-0.72, -0.2, 0.5), (-0.2, 0.55, 0.4), (0.55, 1.05, 0.4), (1.05, 1.5, 0.45), (1.5, 1.98, 0.5)):
            for a, c in ((-b, 0.0), (0.0, b)): DECK.patch('paint', z0, z1, a, c); DECK.rivets(z0, z1, a, c, 0.014, 0.04)
        for z0, z1 in ((0.62, 0.98), (-0.62, -0.32)):   # the deck's screens over the gearbox's cooler
            for w in (-1, 1): hatch(DECK, z0, z1, 0.07 if w > 0 else -0.26, 0.26 if w > 0 else -0.07, 0.03, fast=0.1)
    for s in (-1, 1):
        with side(s):
            x, y = 0.52, 2.5
            if hi():
                NAC.shell('paint', -0.005, 0.04, 72, -0.33, 1.6)
                for z0, z1, br in ((-0.33, -0.14, (0, 0.5, 1)), (-0.14, 0.72, (-0.18, 0.18, 0.78, 1.0)), (0.72, 1.16, (-0.18, 0.24, 0.76, 1.0)), (1.16, 1.6, (0, 0.5, 1))):
                    for a, b in zip(br, br[1:]): NAC.patch('paint', z0, z1, a, b); NAC.rivets(z0, z1, a, b, 0.014, 0.038, 0.0048)
                    if z0 not in (-0.14, 0.72): [NAC.patch('paint', z0, z1, -b, -a) for a, b in zip(br, br[1:])]
                # the cowling's latches along its lower edge, the hinge along its upper
                for z in (0.0, 0.2, 0.4, 0.6, 0.82, 1.04): u = 0.755; latch(NAC(u, z), NAC.n(u, z), NAC(u + 0.05, z) - NAC(u, z), 0.85)
                for z0, z1 in ((-0.08, 0.12), (0.24, 0.44), (0.52, 0.68), (0.78, 1.1)): hinge(NAC(0.185, z0, 0.005), NAC(0.185, z1, 0.005), UP, 0.0062, 7)
                # louvres let into the side: a frame, a dark well, slanted slats
                for i in range(4):
                    z = 0.0 + i * 0.165; p, n = NAC(0.5, z), NAC.n(0.5, z); M = lay(p, (0, 0, -1), UP)
                    with frame(M):
                        box('dark', (0, 0, 0.0015), (0.112, 0.196, 0.004), 0.0); prism('paint', rrect(0.136, 0.22, 0.016), 'z', -0.004, 0.007, 0.0025, 2, [rrect(0.112, 0.196, 0.008)])
                        for k in range(9): box('paint', (0, -0.086 + k * 0.0215, 0.008), (0.112, 0.024, 0.0025), 0.0008, rx(-0.62))
                # the intake: a rolled lip, the bore, guide vanes, a bullet on three struts
                with frame(along((x, y, -0.36), FWD)):
                    lathe('steel', [(0.236, -0.02), (0.25, 0.0), (0.253, 0.014), (0.248, 0.028), (0.236, 0.037), (0.22, 0.038), (0.206, 0.03), (0.198, 0.014), (0.194, -0.02), (0.184, -0.09), (0.18, -0.16)], None, 72)
                    lathe('gear', [(0.075, -0.17), (0.088, -0.1), (0.09, -0.02), (0.082, 0.05), (0.06, 0.105), (0.03, 0.135), (0, 0.142)], None, 44); lathe('dark', [(0.19, -0.16), (0, -0.16)], None, 40)
                    for i in range(22):
                        with frame(rz(i / 22 * math.tau)): box('steel', (0.132, 0, -0.11), (0.1, 0.004, 0.045), 0.001, rx(0.5))
                    for i in range(3):
                        with frame(rz(i / 3 * math.tau + math.pi / 2)): box('gear', (0.142, 0, 0.0), (0.115, 0.012, 0.06), 0.005)
                    [rivet((math.cos(a) * 0.2505, math.sin(a) * 0.2505, 0.002), (math.cos(a), math.sin(a), 0), 0.0045, 'steel') for a in [i / 40 * math.tau for i in range(40)]]
                # drains, a grounding lug, a fire bottle's port
                for z, a in ((0.9, 0.93), (1.0, 0.9)): p, n = NAC(a, z), NAC.n(a, z); tube('gear', [p - n * 0.01, p + n * 0.03, p + n * 0.05 + Vector((0, -0.02, 0.05))], 0.007, 0.02, 10)
                p, n = NAC(0.42, 0.93), NAC.n(0.42, 0.93); lathe('red', [(0.026, -0.004), (0.026, 0.004), (0.02, 0.006), (0, 0.006)], along(p, n), 28)
            # the exhaust: a jacket, the hot pipe out of it turned up and outward
            W = [(x, y, 1.45), (x + 0.08, 2.55, 1.85), (x + 0.34, 2.82, 2.15)]; duct('burnt', W, 0.182, 0.012, 0.2, 48, 'burnt')
            if hi():
                P = resample(fillet(W, 0.2, 12), 0.02); F = frames(P); q = P[-1]; d = (P[-1] - P[-2]).normalized(); lathe('burnt', [(0.176, -0.012), (0.19, -0.01), (0.194, 0.0), (0.19, 0.008), (0.176, 0.008)], along(q, d), 48)
                duct('paint', [P[0], P[4], P[8], P[13]], 0.212, 0.008, 0.02, 56); k = P[13]; e = (P[14] - P[12]).normalized(); lathe('gear', [(0.21, -0.03), (0.217, -0.028), (0.217, -0.004), (0.205, 0.0), (0.186, 0.0)], along(k, e), 56); X = along(k, e); [bolt(X @ Vector((math.cos(a) * 0.217, math.sin(a) * 0.217, -0.016)), X.to_3x3() @ Vector((math.cos(a), math.sin(a), 0)), 0.005, 'gear', False) for a in [i / 16 * math.tau for i in range(16)]]
                for i in (19, 27, 34):
                    if i < len(P) - 1: lathe('burnt', [(0.18, -0.009), (0.1875, -0.006), (0.1875, 0.006), (0.18, 0.009)], along(P[i], P[i + 1] - P[i - 1]), 48)   # welded rings
                m = P[len(P) // 2]; lathe('dark', [(0.172, 0), (0, 0)], along(m, P[len(P) // 2 + 1] - m), 32)
            # a flush walkway and hand holds up to the rotor
            if hi(): [handle(p + Vector((0, 0, -0.07)), p + Vector((0, 0, 0.07)), n, 0.038, 0.0078, 'paint') for u, z in ((0.3, 0.3), (0.3, 0.92)) for p, n in ((NAC(u, z), NAC.n(u, z)),)]
    # the jammer, on a post out of the deck's tail
    if hi():
        y0 = DECK(0, 1.7).y; lathe('paint', [(0.135, -0.03), (0.13, 0.004), (0.095, 0.02), (0.085, 0.06), (0.085, 0.19), (0.1, 0.205)], along((0, y0, 1.7), UP), 40); [bolt((math.cos(a) * 0.112, y0 + 0.012, 1.7 + math.sin(a) * 0.112), UP, 0.0055) for a in [i / 10 * math.tau for i in range(10)]]
        lathe('gear', [(0.108, 0.2), (0.118, 0.205), (0.12, 0.215), (0.116, 0.225), (0.104, 0.23), (0.104, 0.365), (0.114, 0.372), (0.112, 0.392), (0.08, 0.418), (0, 0.426)], along((0, y0, 1.7), UP), 48)
        for i in range(16):
            a = i / 16 * math.tau; [box('glass', (math.cos(a) * 0.106, y0 + 0.264 + 0.066 * j, 1.7 + math.sin(a) * 0.106), (0.006, 0.054, 0.032), 0.0015, ry(-a)) for j in range(2)]
    else: y0 = DECK(0, 1.7).y; kit.lathe_as('gear', [(0.09, -0.03), (0.115, 0.2), (0.115, 0.38), (0, 0.42)], along((0, y0, 1.7), UP), (12, 7, 4)[kit.Q])

def mast():
    """what stands under the rotor and doesn't turn: the fairing, the swashplate on its three jacks"""
    H = along((0, 0, 0.2), UP)
    lathe('paint', [(0.335, 2.9), (0.33, 2.925), (0.29, 2.94), (0.262, 2.99), (0.25, 3.0), (0.12 if hi() else 0.07, 3.0)], H, 64)
    if kit.Q == 2: rod('steel', (0, 2.98, 0.2), (0, 3.27, 0.2), 0.085, 4)
    else: lathe('steel', [(0.075, 2.98), (0.075, 3.26)], H, 40)
    w = 0.09 if hi() else 0.068; lathe('gear', [(w, 3.045), (0.2, 3.045), (0.222, 3.055), (0.222, 3.072), (0.2, 3.08), (w, 3.08)], H, 64)
    if hi():
        [bolt((math.cos(a) * 0.31, 2.934, 0.2 + math.sin(a) * 0.31), (math.cos(a) * 0.3, 1, math.sin(a) * 0.3), 0.0065) for a in [i / 20 * math.tau for i in range(20)]]; lathe('rubber', [(0.115 - 0.012 * (i % 2), 3.0 + i * 0.0048) for i in range(10)], H, 48)
        for i in range(3): a = i / 3 * math.tau + 0.5; c, q = math.cos(a), math.sin(a); cyl('gear', (c * 0.2, 2.96, 0.2 + q * 0.2), (c * 0.19, 3.02, 0.2 + q * 0.19), 0.02, None, 20, 0.003); cyl('steel', (c * 0.19, 3.01, 0.2 + q * 0.19), (c * 0.188, 3.05, 0.2 + q * 0.188), 0.011, None, 16, 0.002)
        [bolt((math.cos(a) * 0.206, 3.078, 0.2 + math.sin(a) * 0.206), UP, 0.0055, 'gear', False) for a in [i / 18 * math.tau for i in range(18)]]

def copies(key, make, places):
    """the same thing at each place: on the levels all of them take the first one's place on the sheet"""
    for M in places:
        if hi():
            with frame(M): make()
        else: stamp(key, make, M)
# ---- the rotors -----------------------------------------------------------------------------------------------------------
def hub():
    """the rotor's head, turning about y at its joint: two star plates, the blades' grips on their bearings, pitch links, dampers"""
    with joint('hub'):
        H = along((0, 0, 0), UP); lathe('steel', [(0.1, -0.23), (0.108, -0.22), (0.108, -0.19), (0.092, -0.18), (0.092, -0.06)], H, 48); lathe('gear', [(0.09, -0.075), (0.15, -0.07), (0.16, -0.06), (0.16, 0.075), (0.15, 0.085), (0.09, 0.09)], H, 56)
        lathe('gear', [(0.13, 0.08), (0.132, 0.1), (0.125, 0.13), (0.1, 0.165), (0.06, 0.187), (0, 0.194)], H, 48)
        if hi():
            lathe('gear', [(0.133, 0.088), (0.146, 0.09), (0.146, 0.1), (0.133, 0.102)], H, 48); [bolt((math.cos(a) * 0.14, 0.099, math.sin(a) * 0.14), UP, 0.005, 'steel', False) for a in [i / 16 * math.tau for i in range(16)]]; cyl('steel', (0, 0.19, 0), (0, 0.205, 0), 0.022, None, 6, 0.002)
            star = []
            for i in range(4):
                a = i * math.pi / 2; star += [(math.cos(a + d) * r, math.sin(a + d) * r) for d, r in ((-0.3, 0.27), (-0.22, 0.31), (0.22, 0.31), (0.3, 0.27), (0.5, 0.17), (math.pi / 2 - 0.5, 0.17))]
            for y in (-0.05, 0.062): prism('steel', star, 'y', y - 0.012, y + 0.012, 0.004)
        else:
            star = [(math.cos(i * math.pi / 2 + d) * r, math.sin(i * math.pi / 2 + d) * r) for i in range(4) for d, r in ((-0.25, 0.3), (0.25, 0.3), (math.pi / 4, 0.18))]
            if kit.Q == 0: [prism('steel', star, 'y', y - 0.012, y + 0.012) for y in (-0.05, 0.062)]
            elif kit.Q == 1: prism('steel', star, 'y', -0.062, 0.074)
            else:   # (its arms and all in one, the shaft with the links round it)
                prism('gear', [(math.cos(i * math.pi / 2) * a - math.sin(i * math.pi / 2) * b, math.sin(i * math.pi / 2) * a + math.cos(i * math.pi / 2) * b) for i in range(4) for a, b in ((0.62, -0.07), (0.62, 0.07), (0.13, 0.13))], 'y', -0.045, 0.074)
                kit.lathe_as('steel', [(0.1, -0.235), (0.17, -0.05), (0.13, 0.08), (0.1, 0.165), (0, 0.194)], H, 5)
        def arm():
            if True:   # along -z: a bearing between the plates, the grip, two pins through the blade's root
                box('gear', (0, 0.012, -0.44), (0.15, 0.085, 0.36), 0.018, None, lambda x, y, z: (x * (1 + 0.5 * (0.5 - z)) * 0.85, y * (1 - 0.25 * (0.5 - z)), z), 3)
                if hi():
                    lathe('rubber', [(0.052 + 0.005 * (k % 2), -0.036 + k * 0.0085) for k in range(10)], along((0, 0.006, -0.265), UP), 32); cyl('steel', (0, -0.075, -0.265), (0, 0.088, -0.265), 0.022, None, 6, 0.003)
                    for z in (-0.55, -0.64):
                        cyl('steel', (0, -0.05, z), (0, 0.07, z), 0.022, None, 24, 0.003); [lathe('gear', [(0.022, 0), (0.036, 0), (0.036, 0.008), (0.022, 0.012)], along((0, y, z), (0, w, 0)), 24) for y, w in ((0.045, 1), (-0.025, -1))]
                    [bolt((x, 0.048, z), UP, 0.0062, 'steel') for x in (-0.05, 0.05) for z in (-0.4, -0.47)]
                # its horn and the link down to the swashplate; the damper to the next arm
                box('gear', (0.13, 0.0, -0.33), (0.15, 0.036, 0.05), 0.01, None, lambda x, y, z: (x, y, z * (1 - 0.35 * (x + 0.5))))
                a, b = Vector((0.2, -0.235, -0.18)), Vector((0.195, -0.005, -0.325))
                if hi(): cyl('steel', a, b, 0.0105, None, 16, 0.002)
                elif kit.Q < 2: rod('steel', a, b, (0.0125, 0.017)[kit.Q], (5, 3)[kit.Q])
                if kit.Q == 0: rod('gear', (-0.127, 0.03, -0.22), (-0.105, 0.03, -0.41), 0.026, 6); rod('steel', (-0.105, 0.03, -0.4), (-0.095, 0.03, -0.5), 0.013, 4)
                if hi():
                    for p in (a, b): ball('gear', p, 0.02, 18); cyl('steel', p - Vector((0.024, 0, 0)), p + Vector((0.024, 0, 0)), 0.0075, None, 12, 0.0015)
                    m = a.lerp(b, 0.5); d = (b - a).normalized(); cyl('gear', m - d * 0.045, m + d * 0.045, 0.0145, None, 6, 0.002)
                    p, q = Vector((-0.13, 0.03, -0.2)), Vector((-0.095, 0.03, -0.5)); cyl('gear', p.lerp(q, 0.12), p.lerp(q, 0.62), 0.026, None, 24, 0.004); cyl('steel', p.lerp(q, 0.6), q, 0.011, None, 16, 0.002); [ball('gear', w, 0.02, 16) for w in (p, q)]; [lathe('gear', [(0.026, -0.005), (0.03, -0.003), (0.03, 0.003), (0.026, 0.005)], along(p.lerp(q, t), q - p), 24) for t in (0.2, 0.38, 0.56)]
        copies('arm', arm, [ry(i * math.pi / 2) for i in range(4)])
def blade():
    """one main blade along -z from its joint, the leading edge at -x: a steel nose, a built-up root, trim tabs, a swept tip"""
    with joint('blade'):
        S = [((-0.1, 0.012, -0.5), (0.1, 0.012, -0.5), 0.05), ((-0.18, 0.012, -0.78), (0.18, 0.004, -0.78), 0.05), ((-0.172, 0.012, -5.35), (0.172, 0.004, -5.35), 0.036), ((-0.03, 0.012, -5.72), (0.226, 0.008, -5.72), 0.022), ((0.09, 0.012, -5.8), (0.226, 0.01, -5.8), 0.012)]
        foil('blade', S, UP)
        if hi():
            foil('steel', S, UP, 0.075, 0.915, 0.0012, 26, True, 0.0, 0.11); foil('yellow', S, UP, 0.945, 0.972, 0.0009, 34, True, 0.0, 1.0)
            for a, b, c in ((0.02, 0.085, 0.004), (0.02, 0.07, 0.007), (0.02, 0.055, 0.01)): foil('blade', S, UP, a, b, c * 0.8, 30, True, 0.06, 0.92)
            for u in (0.6, 0.66, 0.72): p, n = foil_at(S, UP, u, 0.985); box('gear', p + Vector((0.022, -0.002, 0)), (0.05, 0.0022, 0.24), 0.0008); [rivet(p + Vector((0.004, 0.0006, z)), UP, 0.0035, 'gear') for z in np.linspace(-0.1, 0.1, 6)]
            for w in (1, -1): [bolt(*foil_at(S, UP, u, c, w), 0.009, 'steel') for u, c in ((0.012, 0.35), (0.012, 0.62), (0.03, 0.35), (0.03, 0.62))]; [rivet(*foil_at(S, UP, u, 0.125, w), 0.0036, 'blade') for u in np.linspace(0.09, 0.9, 90)]
def trotor():
    """the tail rotor about its own joint, turning about x"""
    with joint('trotor'):
        X = along((0, 0, 0), (1, 0, 0))
        if kit.Q == 2: rod('gear', (-0.09, 0, 0), (0.1, 0, 0), 0.09, 4)
        else: lathe('gear', [(0.06, -0.06), (0.072, -0.045), (0.072, 0.045), (0.06, 0.06), (0.05, 0.095), (0.03, 0.108), (0, 0.112)], X, 40)
        def arm():
            if True:
                y = 0.0 if kit.Q == 2 else 0.17; S = [((0.03, y, -0.05), (0.03, y, 0.06), 0.03), ((0.03, 0.24, -0.075), (0.03, 0.24, 0.075), 0.024), ((0.03, 0.72, -0.06), (0.03, 0.72, 0.066), 0.017), ((0.03, 0.75, -0.035), (0.03, 0.75, 0.062), 0.012)]; foil('blade', S, (1, 0, 0)); cyl('gear', (0.03, 0.04, 0), (0.03, 0.2, 0), 0.026, 0.022, 20, 0.004)
                if hi():
                    foil('steel', S, (1, 0, 0), 0.12, 0.93, 0.001, 22, True, 0.0, 0.13); foil('white', S, (1, 0, 0), 0.62, 0.74, 0.0008); foil('red', S, (1, 0, 0), 0.8, 0.92, 0.0008); box('gear', (0.03, 0.13, 0), (0.05, 0.07, 0.07), 0.01); bolts([(0.056, 0.115, 0.0), (0.056, 0.15, 0.0)], (1, 0, 0), 0.007, 'steel')
                    cyl('steel', (0.095, 0.03, 0.055), (0.05, 0.125, 0.06), 0.0062, None, 12, 0.001); box('gear', (0.045, 0.125, 0.045), (0.018, 0.02, 0.05), 0.004)
        copies('tarm', arm, [rx(i * math.pi / 2) for i in range(4)])
        if hi(): prism('gear', [(math.cos(i / 8 * math.tau) * (0.085 if i % 2 == 0 else 0.045), math.sin(i / 8 * math.tau) * (0.085 if i % 2 == 0 else 0.045)) for i in range(8)], 'z', 0.088, 0.1, 0.002, M=X @ rz(0.55))

# ---- the wings and what they carry -----------------------------------------------------------------------------------------
WING = [((0.8, 1.32, -0.85), (0.8, 1.31, -0.05), 0.105), ((1.755, 1.262, -0.71), (1.755, 1.255, -0.19), 0.075)]
def wings():
    for s in (-1, 1):
        with side(s):
            if not hi(): foil('paint', WING, UP)
            else:
                foil('paint', WING, UP, grow=-0.0035)
                for a, b in ((0.12, 0.5), (0.5, 0.78), (0.78, 1.0)):
                    for c, d in ((0.0, 0.16), (0.16, 0.7), (0.7, 1.0)):
                        foil('paint', WING, UP, a + 0.0025, b - 0.0025, 0, 26, True, c + (0.003 if c else 0), d - (0.003 if d < 1 else 0))
                    for w in (1, -1): [rivet(*foil_at(WING, UP, u, c, w), 0.005) for u in (a + 0.018, b - 0.018) for c in np.linspace(0.2, 0.92, 13)]; [rivet(*foil_at(WING, UP, u, c, w), 0.005) for c in (0.185, 0.675, 0.73) for u in np.linspace(a + 0.03, b - 0.03, max(3, round((b - a) * 24)))]
                P = [foil_at(WING, UP, 0.115, c, w) for c, w in [(c, 1) for c in np.linspace(0.98, 0.0, 16)] + [(c, -1) for c in np.linspace(0.03, 0.98, 15)]]; strap('paint', [p for p, n in P], [n for p, n in P], slab(0.05, 0.004), False)   # the root's cuff
                foil('grip', WING, UP, 0.16, 0.46, 0.0012, 26, True, 0.2, 0.62)
            # the pylon, the pod in its sway braces
            x = 1.42
            with stand(): prism('paint', [(-0.76, 1.29), (-0.14, 1.29), (-0.2, 1.205), (-0.66, 1.205), (-0.72, 1.24)], 'x', x - 0.032, x + 0.032, 0.01, 3)
            if hi():
                for w in (-1, 1): bolts([(x + w * 0.032, 1.25, z) for z in (-0.62, -0.5, -0.38, -0.26)], (w, 0, 0), 0.0065); [(tube('gear', [(x + w * 0.02, 1.235, z), (x + w * 0.085, 1.225, z), (x + w * 0.115, 1.185, z)], 0.011, 0.03, 12), lathe('gear', [(0.022, 0), (0.022, 0.006), (0.01, 0.012)], along((x + w * 0.113, 1.178, z), (w * 0.55, 0.83, 0)), 18)) for z in (-0.6, -0.28)]
                text('red', 'ARM', lay((x + 0.0325, 1.262, -0.68), (0, 0, -1), UP), 0.03); rope('gear', [(x, 1.21, -0.18), (x + 0.02, 1.2, -0.08), (x + 0.01, 1.16, 0.02)], 0.006, 0.04, 4, 0.05)
            with frame(along((x, 1.0, 0), FWD)):
                if not hi(): lathe('paint', [(0.0, -0.52), (0.085, -0.5), (0.196, -0.27), (0.21, -0.23), (0.21, 1.09), (0.186, 1.098), (0.184, 1.084), (0, 1.084)], None, 72)
                if kit.Q == 0:
                    for i in range(7): a = i / 6 * math.tau; r = 0.0 if i == 6 else 0.118; X = at((math.cos(a) * r, math.sin(a) * r, 0)); kit.lathe_as('steel', [(0.052, 1.082), (0.051, 1.103), (0.0445, 1.103), (0.0445, 1.0835)], X, 10); kit.lathe_as('olive', [(0.033, 1.0835), (0.03, 1.092), (0.012, 1.128), (0, 1.141)], X, 7)
                else: lathe('paint', [(0.0, -0.52), (0.055, -0.515), (0.085, -0.5), (0.15, -0.38), (0.196, -0.27), (0.21, -0.23), (0.21, 1.085), (0.207, 1.095), (0.198, 1.1), (0.186, 1.098), (0.184, 1.082)], None, 72)
                if hi(): lathe('gear', [(0.186, 1.084), (0, 1.084)], None, 48)
                if hi():
                    for h in (-0.2, 0.2, 0.66, 1.03): lathe('paint', [(0.2095, h - 0.02), (0.2135, h - 0.017), (0.2135, h + 0.017), (0.2095, h + 0.02)], None, 72); [rivet((math.cos(a) * 0.2135, math.sin(a) * 0.2135, h), (math.cos(a), math.sin(a), 0), 0.0045) for a in [i / 36 * math.tau for i in range(36)]]
                    lathe('yellow', [(0.2105, 0.86), (0.2112, 0.862), (0.2112, 0.898), (0.2105, 0.9)], None, 72)
                    for i in range(7):
                        a = i / 6 * math.tau; r = 0.0 if i == 6 else 0.118; X = at((math.cos(a) * r, math.sin(a) * r, 0)); lathe('steel', [(0.052, 1.082), (0.052, 1.1), (0.049, 1.104), (0.0455, 1.1), (0.0445, 1.04)], X, 36); lathe('dark', [(0.045, 1.045), (0, 1.045)], X, 28)
                        lathe('olive', [(0.034, 1.04), (0.034, 1.062), (0.03, 1.085), (0.022, 1.11), (0.012, 1.13), (0.005, 1.138), (0, 1.139)], X, 28); lathe('steel', [(0.0125, 1.128), (0.006, 1.14), (0, 1.142)], X, 18)
                    [lathe('gear', [(0.03, -0.005), (0.03, 0.01), (0.012, 0.012), (0.012, 0.03), (0, 0.03)], at((0, 0.208, z)) @ rx(-math.pi / 2), 20) for z in (0.28, 0.6)]
            # the tip: a plate with the two missiles' rails
            with stand(): prism('paint', [(-0.88, 1.09), (-0.8, 1.05), (-0.08, 1.05), (0.0, 1.09), (0.0, 1.31), (-0.08, 1.35), (-0.8, 1.35), (-0.88, 1.31)], 'x', 1.755, 1.803, 0.008, 2)
            if hi(): [rivet((1.803, y, z), (1, 0, 0), 0.0052) for z, y in ring_pts([(-0.862, 1.095), (-0.79, 1.068), (-0.09, 1.068), (-0.018, 1.095), (-0.018, 1.305), (-0.09, 1.332), (-0.79, 1.332), (-0.862, 1.305)], 0.05)]
            for dy in (-0.14, 0.14):
                y = 1.2 + dy; box('gear', (1.8, y, -0.36), (0.034, 0.05, 0.86), 0.006)
                if hi(): [box('steel', (1.808, y, z), (0.02, 0.028, 0.05), 0.004) for z in (-0.68, -0.05)]; tube('gear', [(1.8, y - 0.02, 0.05), (1.8, y - 0.03, 0.12), (1.77, 1.2, 0.02)], 0.006, 0.05, 8)
                def missile():
                    lathe('olive', [(0, -0.2), (0.038, -0.2), (0.045, -0.19), (0.05, -0.17), (0.05, 1.0), (0.047, 1.02), (0.04, 1.045)] + ([] if hi() else [(0.028, 1.105), (0, 1.132)]), None, 40)
                    if hi(): lathe('glass', [(0.04, 1.045), (0.037, 1.075), (0.028, 1.105), (0.014, 1.126), (0, 1.132)], None, 36)
                    if hi():
                        for h, m in ((0.2, 'gear'), (0.62, 'gear'), (0.985, 'gear')): lathe(m, [(0.0495, h - 0.008), (0.0522, h - 0.006), (0.0522, h + 0.006), (0.0495, h + 0.008)], None, 40)
                        for h, m in ((0.5, 'yellow'), (0.08, 'brown')): lathe(m, [(0.0502, h - 0.02), (0.0507, h - 0.018), (0.0507, h + 0.018), (0.0502, h + 0.02)], None, 40)
                        lathe('dark', [(0.028, -0.201), (0, -0.201)], None, 24)
                    for k in range(4):
                        with frame(rz(k * math.pi / 2 + math.pi / 4)):
                            with stand(1): prism('gear', [(-0.045, 0.045), (-0.19, 0.045), (-0.19, 0.105), (-0.12, 0.105)], 'x', -0.0025, 0.0025, 0.0012)
                            if kit.Q in (None, 0):
                                with stand(): prism('gear', [(0.92, 0.045), (0.82, 0.045), (0.83, 0.082), (0.85, 0.085)], 'x', -0.002, 0.002, 0.001)
                            if hi(): cyl('gear', (0, 0.046, 0.86), (0, 0.054, 0.86), 0.009, None, 14, 0.001)

                copies('missile', missile, [along((1.86, y, 0), FWD)])
# ---- skids, tail, belly ------------------------------------------------------------------------------------------------------
def skids():
    for s in (-1, 1):
        with side(s):
            W = [(1.05, 0.36, -2.62), (1.05, 0.085, -2.2), (1.05, 0.085, 1.5)]; sweep('gear', fillet(W, 0.32, 10), circ(0.052, 28))
            if hi():
                [lathe('gear', [(0.0, -0.03), (0.02, -0.028), (0.038, -0.021), (0.05, -0.008), (0.056, 0.01), (0.056, 0.05), (0.052, 0.054)], along(p, d), 32) for p, d in ((W[0], (0, -0.55, 0.84)), ((1.05, 0.085, 1.5), FWD))]
                for z0, z1 in ((-2.0, -1.45), (-1.15, 0.45), (0.76, 1.42)):   # wear plates bolted under it
                    P = [(1.05, 0.085, z) for z in (z0, z1)]; sweep('steel', P, [(math.cos(a) * 0.0565, math.sin(a) * 0.0565) for a in np.linspace(math.pi * 1.12, math.pi * 1.88, 12)] + [(math.cos(a) * 0.0515, math.sin(a) * 0.0515) for a in np.linspace(math.pi * 1.88, math.pi * 1.12, 12)], up=UP)
                    [bolt((1.05 + w * 0.0525, 0.066, z), (w, -0.35, 0), 0.0065, 'steel', False) for w in (-1, 1) for z in np.linspace(z0 + 0.06, z1 - 0.06, max(2, round((z1 - z0) / 0.24)))]
                for z in (-0.95, 0.3): ring('gear', (1.05, 0.158, z), (1, 0, 0), 0.024, 0.0075, 28, 10); box('gear', (1.05, 0.14, z), (0.03, 0.02, 0.06), 0.005)   # for the ground wheels
                box('grip', (1.05, 0.142, -0.42), (0.085, 0.012, 0.6), 0.004); [box('gear', (1.05, 0.132, z), (0.06, 0.014, 0.03), 0.003) for z in (-0.68, -0.42, -0.16)]
        # the bowed cross tubes in their saddles
            for z in (-1.3, 0.6):
                sweep('gear', fillet([(1.05, 0.1, z), (0.93, 0.47, z), (0.6, 0.72 if z < 0 else 0.7, z), (0, 0.76 if z < 0 else 0.72, z)], 0.24, 10), [(a * 1.35, b) for a, b in circ(0.038, 24)] if kit.Q != 2 else circ(0.05), up=(0, 0, 1))
                if hi():
                    lathe('gear', [(0.047, 0), (0.05, 0.004), (0.05, 0.075), (0.044, 0.085)], along((1.05, 0.10, z), (-0.31, 0.95, 0)), 28); box('gear', (1.05, 0.118, z), (0.098, 0.05, 0.17), 0.012, None, None, 3); [bolt((1.05 + w * 0.05, 0.11, z + e), (w, 0, 0), 0.0085, 'steel') for w in (-1, 1) for e in (-0.058, 0.058)]
                    p = Vector((0.52, 0.715 if z < 0 else 0.7, z)); box('paint', p + Vector((0, 0.04, 0)), (0.13, 0.12, 0.15), 0.014, None, None, 3); bolts([p + Vector((w * 0.04, -0.0215, e)) for w in (-1, 1) for e in (-0.055, 0.055)], (0, -1, 0), 0.0085, 'steel')
def cover_top(z): return BODY(0, z).y
FIN = [((0, 2.2, 5.38), (0, 2.0, 6.22), 0.12), ((0, 3.0, 6.1), (0, 2.98, 6.77), 0.105), ((0, 3.93, 6.68), (0, 3.93, 6.86), 0.055)]
STAB = [((0, 2.15, 5.44), (0, 2.15, 5.96), 0.07), ((1.135, 2.15, 5.5), (1.135, 2.15, 6.02), 0.055)]
def stab_low():
    for s in (-1, 1):
        with side(s): foil('paint', STAB, UP)
def tail():
    # the shaft's covers along the boom's back, each hinged on the left and latched on the right
    Z = [2.18, 2.98, 3.78, 4.58, 5.3] if hi() else [2.18, 2.5, 3.78, 5.3]
    if not hi():
        X_ = ((0.092, -0.05), (0.09, 0.018), (0.076, 0.044), (0, 0.061), (-0.076, 0.044), (-0.09, 0.018), (-0.092, -0.05)) if kit.Q == 0 else ((0.092, -0.05), (0.085, 0.035), (0, 0.061), (-0.085, 0.035), (-0.092, -0.05))
        loft('paint', [(z, [(x, cover_top(z) + h * min(1.0, max(0.25, (z - 2.05) / 0.3))) for x, h in X_]) for z in Z[:4 - kit.Q // 2]] + ([(5.3, [(x, cover_top(5.3) + h) for x, h in X_])] if kit.Q == 2 else [])); Z = []
    for z0, z1 in zip(Z, Z[1:]):
        rows = []
        for z in np.linspace(z0 + 0.004, z1 - 0.004, 9): y = cover_top(z); k = min(1.0, max(0.25, (z - 2.05) / 0.3)); rows.append((z, [(x, y + h * k) for x, h in ((0.092, -0.05), (0.09, 0.018), (0.076, 0.044), (0.045, 0.057), (0, 0.061), (-0.045, 0.057), (-0.076, 0.044), (-0.09, 0.018), (-0.092, -0.05))]))
        loft('paint', rows, 0.003, 2, 40)
        if hi():
            for t in (0.12, 0.5, 0.88): z = z0 + (z1 - z0) * t; latch((0.0915, cover_top(z) + 0.004, z), (1, 0, 0), (0, -1, 0), 0.62); hinge((-0.094, cover_top(z) - 0.004, z - 0.05), (-0.094, cover_top(z) - 0.004, z + 0.05), (-1, 0, 0), 0.0055, 5)
            [rivet((w * 0.084, cover_top(z) + 0.034, z), (w * 0.85, 0.5, 0), 0.0045) for w in (-1, 1) for z in np.linspace(z0 + 0.03, z1 - 0.03, 16)]
    up = (1, 0, 0)
    if not hi(): foil('paint', FIN, up); stab_low()
    else:
        foil('paint', FIN, up, grow=-0.0035); B_ = [0.0, 0.18, 0.36, 0.54, 0.72, 0.88, 1.0]
        for a, b in zip(B_, B_[1:]):
            for c, d in ((0.0, 0.14), (0.14, 0.66), (0.66, 1.0)): foil('paint', FIN, up, a + 0.0016, b - 0.0016, 0, 24, True, c + (0.004 if c else 0), d - (0.004 if d < 1 else 0))
            for w in (1, -1): [rivet(*foil_at(FIN, up, u, c, w), 0.005) for u in (a + 0.012, b - 0.012) for c in np.linspace(0.18, 0.93, 12)]; [rivet(*foil_at(FIN, up, u, c, w), 0.005) for c in (0.17, 0.62, 0.7) for u in np.linspace(a + 0.02, b - 0.02, max(3, round((b - a) * 44)))]
        for s in (-1, 1):
            with side(s):
                foil('paint', STAB, UP, grow=-0.0035)
                for a, b in ((0.13, 0.42), (0.42, 0.72), (0.72, 1.0)):
                    for c, d in ((0.0, 0.62), (0.62, 1.0)): foil('paint', STAB, UP, a + 0.002, b - 0.002, 0, 26, True, c + (0.004 if c else 0), d - (0.004 if d < 1 else 0))
                    for w in (1, -1): [rivet(*foil_at(STAB, UP, u, c, w), 0.0048) for u in (a + 0.014, b - 0.014) for c in np.linspace(0.08, 0.92, 12)]; [rivet(*foil_at(STAB, UP, u, c, w), 0.0048) for c in (0.58, 0.66) for u in np.linspace(a + 0.03, b - 0.03, 8)]
    for s in (-1, 1):
        with side(s):   # the stabiliser's end plates
            with stand(): prism('paint', [(5.72, 1.88), (5.76, 1.85), (6.22, 1.915), (6.255, 1.95), (6.3, 2.46), (6.27, 2.5), (5.98, 2.485), (5.94, 2.46)], 'x', 1.13, 1.17, 0.008, 3)
            if hi(): [rivet((1.17, y, z), (1, 0, 0), 0.0048) for z, y in ring_pts([(5.75, 1.885), (6.225, 1.945), (6.27, 2.47), (5.965, 2.455)], 0.042)]; [rivet((1.17, 2.15 + d, z), (1, 0, 0), 0.0048) for d in (-0.02, 0.02) for z in np.linspace(5.9, 6.2, 8)]
            # flares, in a dispenser on a pad on the boom's flank
            z = 3.9; u = BODY.by(2.1, z); n = BODY.n(u, z); M = lay(BODY(u, z), (0, 0, -1), UP)
            with frame(M):
                box('paint', (0, 0, 0.045), (0.36, 0.2, 0.11), 0.012, None, None, 3)
                if hi():
                    prism('gear', rrect(0.318, 0.158, 0.012), 'z', 0.098, 0.108, 0.002, 1, [rrect(0.292, 0.132, 0.006)]); box('dark', (0, 0, 0.1), (0.294, 0.134, 0.006), 0)
                    for i in range(10): [(lathe('steel', [(0.0118, 0.1), (0.0118, 0.107), (0.0095, 0.107), (0.0095, 0.1045)], at((-0.1305 + i * 0.029, -0.0435 + j * 0.029, 0)), 16), lathe('olive', [(0.0096, 0.1045), (0, 0.1045)], at((-0.1305 + i * 0.029, -0.0435 + j * 0.029, 0)), 14)) for j in range(4)]
                    [bolt((a * 0.168, b * 0.088, 0.1), (0, 0, 1), 0.0045, 'steel', False) for a in (-1, 1) for b in (-1, 1)]
    # the fin's foot below the boom, the skid that guards the rotor, the gearbox, lamps and aerials
    with stand(): prism('paint', [(5.6, 1.98), (6.5, 2.0), (6.36, 1.64), (6.31, 1.615), (6.02, 1.68)], 'x', -0.03, 0.03, 0.012, 3)
    if kit.Q == 2: rod('gear', (0, 1.68, 6.13), (0, 1.5, 6.45), 0.03)
    else: tube('gear', [(0, 1.72, 6.1), (0, 1.5, 6.35), (0, 1.53, 6.58)], 0.022, 0.12, 18)
    if kit.Q == 2: rod('paint', (-0.08, 3.0, 6.3), (0.19, 3.0, 6.3), 0.14, 5)
    else: lathe('paint', [(0, -0.075), (0.1, -0.072), (0.135, -0.05), (0.142, -0.01), (0.14, 0.08), (0.122, 0.12), (0.1, 0.15), (0.096, 0.185), (0.07, 0.19)] + ([] if hi() else [(0, 0.19)]), along((0, 3.0, 6.3), (1, 0, 0)), 56); cyl('steel', (0.18, 3.0, 6.3), (0.25, 3.0, 6.3), 0.034, None, 28, 0.003)
    for z in (2.62, 4.62): y = cover_top(z) + (0.055 if hi() else 0.045); foil('gear', [((0, y, z), (0, y, z + 0.3), 0.026), ((0, cover_top(z) + 0.365, z + 0.1), (0, cover_top(z) + 0.365, z + 0.24), 0.014)], (1, 0, 0))   # blade aerials
    if kit.Q == 0:   # the fin's lamp and the wire aerial on its posts: they stand free
        kit.lathe_as('redlens', [(0.034, -0.01), (0.03, 0.06), (0, 0.084)], along((0, 3.925, 6.77), UP), 6); W = [Vector((-0.2, 2.42, 2.75)), Vector((-0.2, 2.39, 5.35)), Vector((-0.045, 3.12, 6.2))]; [rod('gear', a, b, 0.005) for a, b in zip(W, W[1:])]; [rod('gear', BODY(-0.2, p.z), p, 0.008) for p in W[:2]]
    if hi():
        [bolt((0.128, 3.0 + math.cos(a) * 0.118, 6.3 + math.sin(a) * 0.118), (0.75, math.cos(a) * 0.6, math.sin(a) * 0.6), 0.0065) for a in [i / 12 * math.tau for i in range(12)]]; lathe('glass', [(0.018, 0), (0.018, 0.004), (0, 0.006)], along((-0.066, 2.94, 6.36), (-1, -0.2, 0)), 20)
        prism('paint', rrect(0.36, 0.13, 0.04, 6.3, 2.93), 'x', -0.066, 0.066, 0.01, 2)
        ball('gear', (0, 1.532, 6.585), 0.03, 20); lathe('gear', [(0.05, 0), (0.046, 0.01), (0.03, 0.016), (0.026, 0.05)], along((0, 1.68, 6.13), (0, -1, 1.05)), 24)
        lathe('gear', [(0.034, -0.01), (0.034, 0.02), (0.028, 0.026)], along((0, 3.925, 6.77), UP), 28); lathe('redlens', [(0.027, 0.026), (0.027, 0.06), (0.019, 0.078), (0, 0.084)], along((0, 3.925, 6.77), UP), 26); lathe('lamp', [(0.018, 0), (0.017, 0.016), (0.009, 0.026), (0, 0.028)], along((0, 2.16, 6.562), (0, 0, 1)), 22)
        for z in (2.62, 4.62):   # the aerials' feet
            box('gear', (0, cover_top(z) + 0.055, z + 0.15), (0.06, 0.01, 0.33), 0.004)
        W = [Vector((-0.2, 2.42, 2.75)), Vector((-0.2, 2.39, 5.35)), Vector((-0.045, 3.12, 6.2))]; sweep('gear', [W[0], W[0].lerp(W[1], 0.5) + Vector((0, -0.015, 0)), W[1], W[2]], circ(0.0032, 8))
        for p in W[:2] + [W[0].lerp(W[1], 0.5) + Vector((0, -0.015, 0))]: q = BODY(-0.2, p.z); cyl('gear', q, p, 0.007, None, 12, 0.001); lathe('white', [(0.012, -0.018), (0.015, -0.01), (0.012, 0), (0.015, 0.01), (0.012, 0.018)], along(p, (0, 0, 1)), 16)
def belly():
    for z, h, w in ((-0.12, 0.27, 0.3), (1.25, 0.2, 0.22)):
        y = BODY(1.0, z + w / 2).y; foil('gear', [((0, y + 0.02, z), (0, y + 0.02, z + w), 0.024), ((0, y - h, z + 0.09), (0, y - h, z + w - 0.04), 0.013)], (1, 0, 0))
    if kit.Q == 0:
        kit.lathe_as('gear', [(0.075, 0.05), (0.075, 0.03), (0.055, 0.016), (0, 0.016)], along((0, 0.555, -1.0), UP), 10); p = BODY(1.0, 0.32); box('gear', p - Vector((0, 0.03, 0)), (0.1, 0.07, 0.14)); sweep('steel', [p + Vector((0, -0.05, 0)), p + Vector((0, -0.13, -0.045)), p + Vector((0, -0.19, 0)), p + Vector((0, -0.13, 0.05))], circ(0.014))
        for w in (-1, 1): tube('gear', [BODY(w * 0.86, -0.5, -0.02), BODY(w * 0.86, -0.5, 0.055), BODY(w * 0.86, 0.05, 0.055), BODY(w * 0.86, 0.05, -0.02)], 0.0085, 0.0)
    if not hi(): return
    y = 0.565; lathe('gear', [(0.075, 0.05), (0.075, 0.03), (0.062, 0.018), (0.05, 0.016)], along((0, y - 0.01, -1.0), UP), 32)   # the beacon's seat (the lamp is the game's)
    z = -1.95; p, n = BODY(1.0, z), BODY.n(1.0, z); X = along(p, n); lathe('gear', [(0.105, -0.02), (0.105, 0.014), (0.098, 0.022), (0.085, 0.022), (0.08, 0.008)], X, 44); lathe('lamp', [(0.082, 0.008), (0.05, 0.017), (0, 0.021)], X, 40); [bolt(X @ Vector((math.cos(a) * 0.092, math.sin(a) * 0.092, 0.02)), n, 0.0042, 'steel', False) for a in [i / 8 * math.tau for i in range(8)]]
    for z0, z1 in ((0.7, 1.02), (-1.62, -1.3)): BODY.patch('paint', z0, z1, 0.93, 1.07, 0.012, 0, 0.018, 0.004, 0.04, 0.03); BODY.rivets(z0, z1, 0.93, 1.07, 0.018, 0.04, out=0.012)
    z = 0.32; p, n = BODY(1.0, z), BODY.n(1.0, z); box('gear', p + n * 0.03, (0.1, 0.07, 0.14), 0.012); sweep('steel', fillet([p + n * 0.05, p + n * 0.13 + Vector((0, 0, -0.045)), p + n * 0.19, p + n * 0.15 + Vector((0, 0, 0.05)), p + n * 0.115 + Vector((0, 0, 0.035))], 0.03, 6), circ(0.014, 14))   # the cargo hook
    for w in (-1, 1): tube('gear', [BODY(w * 0.86, -0.5) - Vector((0, 0.0, 0)), BODY(w * 0.86, -0.5, 0.055), BODY(w * 0.86, 0.05, 0.055), BODY(w * 0.86, 0.05)], 0.0085, 0.04, 12)   # towel-rail aerials
def marks():
    for w in (-1, 1):
        decal(BODY, '214', w, 2.1, 5.03, 0.24); decal(BODY, 'AH-9', w, 2.13, 2.62, 0.1); decal(BODY, 'DANGER', w, 2.21, 6.21, 0.085, 'red'); decal(BODY, '', w, 2.1, 6.21, 0, 'red', poly=[(-0.14, -0.012), (0.06, -0.012), (0.06, -0.035), (0.14, 0.0), (0.06, 0.035), (0.06, 0.012), (-0.14, 0.012)] if w < 0 else [(0.14, -0.012), (0.14, 0.012), (-0.06, 0.012), (-0.06, 0.035), (-0.14, 0.0), (-0.06, -0.035), (-0.06, -0.012)])
        decal(BODY, '214', w, 1.115, -2.72, 0.17, out=0.0032); decal(BODY, 'RESCUE', w, 1.295, -1.36, 0.055, 'yellow'); decal(BODY, 'NO STEP', w, 0.98, -0.72, 0.04); decal(BODY, 'FUEL', w, 1.92, 1.34, 0.05); decal(BODY, 'GROUND HERE', w, 1.52, 1.34, 0.03)
        with frame(lay((w * 0.9479, 1.47, 0.42), (0, 0, -w), UP)): text('yellow', 'EMERGENCY EXIT', at((0, 0, 0)), 0.05); text('stencil', 'PULL HANDLE TO OPEN', at((0, -0.055, 0)), 0.03)

# ---- the game's levels: what the kit can't thin out by itself -----------------------------------------------------------------
def L(*v): return v[kit.Q]   # (near, middle, far)
MARKS = [(-2.9, -2.54, 1.0, 1.23), (4.8, 5.26, 1.96, 2.24), (-1.52, -1.2, 1.255, 1.335), (5.98, 6.44, 2.05, 2.28)]   # the lettering on the skin
def skin_low():
    # (the near one's lines are where the skin bends: it lies within 9 mm of the original's. Further off, the bake's rays started beyond the door's rail and painted that on the hull)
    zs = L((-3.715, -3.69, -3.62, -3.5, -3.375, -3.25, -3.02, -2.86, -2.7, -2.4, -2.05, -1.72, -1.535, -1.35, -1.02, -0.81, -0.705, -0.6, -0.2, 0.4, 0.9, 0.988, 1.075, 1.163, 1.25, 1.435, 1.62, 1.695, 1.77, 1.845, 1.92, 2.085, 2.167, 2.25, 2.475, 2.7, 2.95, 3.2, 3.9, 4.6, 5.3, 5.95, 6.215, 6.48, 6.54, 6.568),
           (-3.715, -3.62, -3.3, -2.92, -2.5, -1.72, -1.02, -0.5, 0.9, 1.5, 1.92, 2.4, 3.2, 4.6, 5.3, 6.48, 6.568), (-3.715, -3.45, -2.6, -1.5, -0.6, 0.9, 1.7, 2.4, 3.6, 6.5, 6.568))
    us = L((0, 0.1, 0.135, 0.17, 0.195, 0.22, 0.245, 0.27, 0.3, 0.33, 0.37, 0.41, 0.5, 0.59, 0.63, 0.67, 0.7, 0.73, 0.755, 0.78, 0.805, 0.83, 0.865, 0.9, 1), (0, 0.16, 0.25, 0.34, 0.5, 0.66, 0.75, 0.84, 1), (0, 0.2, 0.33, 0.67, 0.8, 1))
    for s in (-1, 1):
        with side(s):
            BODY.low('paint', zs, us, marks=L(MARKS, MARKS[:2], ()))
            NOSE.low('paint', L((-3.62, -3.36, -3.28, -3.205, -3.05, -2.86), (-3.62, -3.3, -2.9), (-3.62, -2.9)), L((0, 0.15, 0.3, 0.375, 0.45, 0.525, 0.6, 0.7, 0.8, 0.9, 1), (0, 0.25, 0.5, 0.75, 1), (0, 0.33, 0.66, 1)))
            TUN.low('paint', L((-3.02, -2.92, -2.3, -2.12), (-3.02, -2.92, -2.3, -2.12), (-3.0, -2.2)), L((0, 0.3, 0.45, 0.6, 0.75, 1), (0, 0.45, 0.7, 1), (0, 0.55, 1)))
            DECK.low('paint', L((-0.86, -0.75, -0.6, -0.56, -0.525, -0.45, -0.075, 0.3, 1.0, 1.15, 1.3, 1.6, 1.75, 1.9, 2.14), (-0.86, -0.7, -0.5, 1.0, 1.5, 2.14), (-0.8, -0.5, 1.0, 2.1)), L((0, 0.12, 0.2, 0.28, 0.32, 0.36, 0.43, 0.5, 0.562, 0.625, 0.7, 0.8, 1), (0, 0.18, 0.32, 0.5, 1), (0, 0.28, 1)))
            NAC.low('paint', L((-0.33, -0.2, 0.4, 1.0, 1.15, 1.3, 1.6), (-0.33, -0.2, 1.0, 1.6), (-0.33, 1.0, 1.6)), L((0, 0.13, 0.19, 0.25, 0.31, 0.37, 0.435, 0.5, 0.565, 0.63, 0.69, 0.75, 0.81, 0.87, 1), (0, 0.25, 0.5, 0.75, 1), (0, 0.33, 0.67, 1)), True)
def windows_low():
    for s in (-1, 1):
        with side(s):
            z0, z1, y0, y1, o = -0.945, -0.495, 1.68, 2.04, L(0.007, 0.02, 0.05); rows = L(((z0, 0.05), (z0 + 0.05, 0), (-0.6, 0), (z1 - 0.05, 0), (z1, 0.05)), ((z0, 0), (z1, 0)), ((z0, 0), (z1, 0))); m = L(3, 2, 2)   # the fixed one: a grid on the skin, its corners cut
            v = [BODY(BODY.by(y0 + c + (y1 - y0 - 2 * c) * j / (m - 1), z), z, o)[:] for z, c in rows for j in range(m)]; tri(v, [(i * m + j, i * m + j + 1, (i + 1) * m + j + 1, (i + 1) * m + j) for i in range(len(rows) - 1) for j in range(m - 1)], (1, 0, 0), 'pane')
            with frame(at((0.93, 1.62, 0.3))):   # the door: its own place on each side for what's written on it
                with own(), stand(): prism('paint', rrect(1.3, 1.02, 0.09, k=L(3, 1, 1)), 'x', -0.03, 0.0175)
                P = rrect(0.8, 0.42, 0.075, 0.0, 0.24, L(2, 1, 1)); tri([(L(0.02, 0.026, 0.04), y, z) for z, y in P], [tuple(range(len(P)))], (1, 0, 0), 'pane')
            if kit.Q == 0:
                box('gear', (0.904, 2.165, 0.52), (0.15, 0.05, 1.98)); box('gear', (0.961, 1.085, 0.52), (0.036, 0.05, 1.98))
                for z in (0.12, 0.48): rod('gear', (0.80, 0.86, z), (0.92, 0.76, z), 0.012, 4)
                handle((0.9475, 1.68, 0.8), (0.9475, 1.82, 0.8), (1, 0, 0), 0.035, 0.008, 'gear'); box('gear', (0.95, 1.575, -0.245), (0.024, 0.105, 0.03))
            with stand(1): box('grip', (L(0.985, 0.902, 0.902), 0.775, 0.3), (L(0.2, 0.366, 0.366), 0.022, 0.5))
def canopy_low():
    n_ = {(k, i): pane(k, i)[1] for k in range(5) for i in range(3)}; runs = sill_runs() if kit.Q < 2 else []
    for s in (-1, 1):
        with side(s):
            for k in range(5):
                for i in range(3):
                    m = L(4, 1, 1) if k == 0 else 1; z0, z1 = CST[k][0], CST[k + 1][0] - 1e-6; tri([can(i + a / m if a < m else i + 1 - 1e-9, z0 + (z1 - z0) * c / m)[:] for c in range(m + 1) for a in range(m + 1)], [(c * (m + 1) + a, c * (m + 1) + a + 1, (c + 1) * (m + 1) + a + 1, (c + 1) * (m + 1) + a) for c in range(m) for a in range(m)], pane(k, i)[1], 'pane')
            for q, a, b in ((1, 0, 1), (2, 1, 2)):   # the rails along the ridge and the roof's edge, the hoops' right halves
                P = [can(q, min(c[0], -0.4501)) for c in CST]; N = [sum((n_[j, c] for j in {max(0, k - 1), min(4, k)} for c in (a, b)), Vector()).normalized() for k in range(6)]
                for p, n in clear_runs(P, N): ribbon('paint', p, n, 0.05, 0.015)
            for k in range(1, 5):
                f = lambda *i: sum((n_[j, c] for j in ((1,) if k == 2 else (3,) if k == 3 else (k - 1, k)) for c in i), Vector()).normalized(); P = [can(q, CST[k][0]) for q in (0, 1, 2, 2.9999)]; P[3].x = 0.0
                for p, n in clear_runs(P, [f(0), f(0, 1), f(1, 2), f(2)]): ribbon('paint', p, n, 0.056, 0.018)
            for run in runs: sweep('paint', run, circ(0.017, 14))
            if kit.Q == 0:
                for z, q in ((-1.36, 0.62), (-2.18, 0.72)): n = n_[3 if z > -1.72 else 1, 0]; p = can(q + 0.23, z) - n * 0.012; handle(p + Vector((0, 0, -0.075)), p + Vector((0, 0, 0.075)), n, 0.058, 0.0075, 'gear')
                n = n_[0, 2]; b, p, e = Vector((0.13, 0, -2.98)), Vector((0.085, 0, -2.83)), Vector((0.17, 0, -2.64)); up = lambda v, h: Vector((v.x, can(3, v.z).y, v.z)) + n * h; [rod('gear', up(a, h0), up(c, h1), r, 4) for a, h0, c, h1, r in ((b, 0.022, b.lerp(p, 0.6), 0.032, 0.007), (b.lerp(p, 0.6), 0.032, p.lerp(e, 0.45), 0.024, 0.007), (p, 0.014, e, 0.014, 0.0095))]
    P = [can(3, z) for z in (-1.42, -0.95, -0.47)]; ribbon('paint', P, [n_[3, 2], (n_[3, 2] + n_[4, 2]).normalized(), n_[4, 2]], 0.05, 0.014); P = [Vector((0, can(3, z).y, z)) for z in (-3.075, -2.56)]; ribbon('paint', P, [n_[0, 2]] * 2, 0.034, 0.014)
def nose_low():
    with frame(along((0, 1.24, -3.62), FWD)):
        lathe('gear', [(0.2, -0.004), (0.2, 0.012), (0.192, 0.02), (0.178, 0.02), (0.172, -0.03)] if kit.Q == 0 else [(0.2, -0.05), (0.2, 0.02), (0.165, 0.02)], None, 64); lathe('gear', [(math.sin(t) * 0.166, math.cos(t) * 0.166) for t in np.linspace(math.pi * 0.62, 0.0, 26)], None, 64)
        for d, r in L((((-0.32, 0.1, 1), 0.066), ((0.42, 0.28, 1), 0.04), ((0.42, -0.3, 1), 0.031)), (), ()): kit.lathe_as('gear', [(r + 0.013, 0.14), (r + 0.011, 0.17), (0, 0.17)], along((0, 0, 0), d), 12)
    for s in (-1, 1):
        with side(s):
            if kit.Q < 2: u = BODY.by(1.0, -3.36); p, n = BODY(u, -3.36), BODY.n(u, -3.36); q = p + n * 0.055; r = L(0.0095, 0.013); rod('gear', p - n * 0.03, q + Vector((0, 0, 0.005)), r * 1.5, (5, 3)[kit.Q]); rod('gear', q, q + Vector((0.004, 0, -0.498)), r, (5, 3)[kit.Q])
    with stand(): [prism('gear', P, 'x', -0.012, 0.012) for P in ([(L(-1.36, -1.36, -1.39), 2.33), (-0.95, 2.42), (-0.95, 2.45), (-1.08, 2.70), (-1.15, 2.73), (-1.33, 2.38)], [(-2.76, 0.70), (-2.28, 0.64), (-2.3, 0.58), (-2.56, 0.31), (-2.63, 0.28), (-2.74, 0.62)])]   # the wire cutters
    lathe('paint', [(0.205, 0.1), (0.21, 0.042), (0.25, 0.045), (0.268, 0.1), (0.262, 0.2425)], along((0, 0.585, -3.2), UP), 64); kit.lathe_as('dark', [(0, 0.1), (0.206, 0.1)], along((0, 0.585, -3.2), UP), L(16, 9, 6))
def engines_low():
    for s in (-1, 1):
        with side(s):
            with frame(along((0.52, 2.5, -0.36), FWD)):   # the intake: its lip, how far one sees in, the bullet
                if kit.Q == 2: kit.lathe_as('steel', [(0.25, -0.03), (0.235, 0.035), (0.17, 0.0), (0, 0.0)], None, 8)
                else:
                    kit.lathe_as('steel', L([(0.236, -0.03), (0.253, 0.012), (0.236, 0.036), (0.206, 0.03), (0.192, -0.02), (0.182, -0.14)], [(0.236, -0.03), (0.252, 0.015), (0.2, 0.03), (0.184, -0.1)]), None, L(20, 11)); kit.lathe_as('dark', [(0.186, L(-0.139, -0.099)), (0, L(-0.139, -0.099))], None, L(20, 11))
                    kit.lathe_as('gear', L([(0.08, -0.15), (0.09, -0.02), (0.075, 0.07), (0.035, 0.13), (0, 0.142)], [(0.08, -0.11), (0.085, 0.03), (0, 0.142)]), None, L(12, 6))
            pipe('burnt', L(fillet([(0.52, 2.5, 1.45), (0.6, 2.55, 1.85), (0.86, 2.82, 2.15)], 0.2, 4), fillet([(0.52, 2.5, 1.45), (0.6, 2.55, 1.85), (0.86, 2.82, 2.15)], 0.2, 2), [(0.52, 2.5, 1.45), (0.61, 2.57, 1.84), (0.86, 2.82, 2.15)]), 0.186, 0.014, L(18, 10, 6))
            [handle(p - n * 0.012 + Vector((0, 0, -0.07)), p - n * 0.012 + Vector((0, 0, 0.07)), n, 0.05, 0.0078, 'paint') for u, z in ((0.3, 0.3), (0.3, 0.92)) for p, n in ((NAC(u, z), NAC.n(u, z)),)]
    y0 = DECK(0, 1.7).y; kit.lathe_as('gear', L([(0.135, -0.04), (0.13, 0.004), (0.09, 0.03), (0.085, 0.195), (0.118, 0.205), (0.104, 0.235), (0.106, 0.37), (0.112, 0.392), (0.08, 0.418), (0, 0.426)], [(0.12, -0.03), (0.085, 0.04), (0.085, 0.19), (0.115, 0.205), (0.112, 0.395), (0, 0.426)], [(0.09, -0.03), (0.115, 0.2), (0.115, 0.38), (0, 0.42)]), along((0, y0, 1.7), UP), L(14, 8, 5))   # the jammer
def parts():
    with joint('body'):
        if hi(): fuselage(); windows(); canopy(); nose(); engines(); marks()
        else: skin_low(); windows_low(); canopy_low(); nose_low(); engines_low()
        mast(); wings(); skids(); tail(); belly()
    gun(); hub(); blade(); trotor()
def build(): parts(); return kit.finish()

# ---- its paint, over the tanks' ------------------------------------------------------------------------------------------------
def dress(P, give=None):
    """paint.py's materials for an aircraft: panels each a shade of their own, less mud, no rust, soot behind the exhausts"""
    if not hasattr(P, 'ground'):
        P.ground = P.surface; P.LIFT.update(body=0.0, hub=3.32, blade=3.32, trotor=3.0, gun=0.8)
        def surface(t, n):
            if n == 'paint':
                k, r, h = P.base_paint(t); k = t.mul(k, t.add(0.95, t.mul(t.geo('Random Per Island'), 0.1))); col, paint, rough, metal, h = P.weather(t, (0, 0, 0), k, t.add(r, -0.04), 0.0, h, wear=0.62, dust=0.34, streaks=0.8, rust=0.0, ao_d=0.03)
                x, y, z = t.xyz(t.pos()); q = t.mul(t.mul(t.step(y, -1.7, -2.6), t.step(y, -5.6, -3.0)), t.mul(t.step(z, 1.95, 2.35), t.step(t.noise(2.2, 5, 0.65, t.pos((1, 0.25, 1))), 0.3, 0.72))); q = t.mul(q, 0.62)
                return t.mix(q, col, (0.018, 0.016, 0.014)), t.mul(paint, t.inv(q)), t.lerp(q, rough, 0.85), metal, h
            if n == 'gear': f = t.noise(60, 4, 0.6); return P.weather(t, t.mix(f, (0.034, 0.034, 0.033), (0.055, 0.054, 0.05)), None, t.add(0.44, t.mul(f, 0.16)), 0.25, t.mul(f, 0.08), wear=0.8, primer=(0.08, 0.078, 0.072), streaks=0.2, rust=0.0, dust=0.4, ao_d=0.03)
            if n == 'steel': f = t.noise(24, 6, 0.7); g = t.noise(120, 3, 0.6); return P.weather(t, t.mix(f, (0.36, 0.355, 0.345), (0.25, 0.24, 0.225)), None, t.add(0.24, t.mul(g, 0.22)), 0.95, t.mul(g, 0.1), wear=0.0, streaks=0.0, rust=0.0, dust=0.25, ao_d=0.03)
            if n == 'stencil': c, r, h = P.base_paint(t); k = t.step(t.add(t.noise(38, 6, 0.75), t.mul(t.noise(6, 3, 0.6), 0.3)), 0.82, 0.88); return P.weather(t, t.mix(k, (0.56, 0.55, 0.49), (0, 0, 0)), t.mul(c, k), 0.68, 0.0, 0.0, wear=0.0, dust=0.4)
            if n == 'burnt': f = t.noise(7, 5, 0.65); g = t.noise(40, 4, 0.7); return t.mix(t.step(f, 0.35, 0.7), (0.112, 0.1, 0.09), (0.05, 0.046, 0.044)), 0.0, t.add(0.38, t.mul(g, 0.3)), 0.8, t.mul(g, 0.3)
            if n == 'blade': f = t.noise(30, 5, 0.65); return P.weather(t, t.mix(f, (0.026, 0.027, 0.026), (0.042, 0.042, 0.039)), None, 0.62, 0.0, 0.0, wear=0.5, primer=(0.09, 0.085, 0.075), streaks=0.0, rust=0.0, dust=0.4)
            if n == 'yellow': return P.weather(t, (0.62, 0.38, 0.03), None, 0.55, 0.0, 0.0, wear=0.5, streaks=0.3, rust=0.0, dust=0.3)
            if n == 'white': return P.weather(t, (0.62, 0.62, 0.58), None, 0.5, 0.0, 0.0, wear=0.5, streaks=0.3, rust=0.0, dust=0.3)
            if n == 'brown': return P.weather(t, (0.12, 0.055, 0.025), None, 0.55, 0.0, 0.0, wear=0.4, streaks=0.0, rust=0.0, dust=0.3)
            return P.ground(t, 'glass' if n == 'pane' else n)
        P.surface = surface
    P.dress(give)
def assemble(by, B, turn=0.42, aim=-0.12):
    """the parts at their joints, for a picture (B: the game's axes to Blender's)"""
    import bpy
    def place(j, M, first):
        for o in by[j]:
            c = o if first else o.copy()
            if not first: bpy.context.scene.collection.objects.link(c)
            c.matrix_world = B @ M @ B.inverted()
    place('hub', at(HUB) @ ry(turn), True); place('trotor', at(TAIL) @ rx(0.4), True); place('gun', at(GUN) @ rx(aim), True)
    for k in range(BLADES): place('blade', at(HUB) @ ry(turn + k / BLADES * math.tau) @ rx(0.03), k == 0)

if __name__ == '__main__':
    import bpy, time
    bpy.ops.wm.read_factory_settings(use_empty=True); t = time.time(); obs = build(); tot = {}
    for o in obs: n = sum(len(p.vertices) - 2 for p in o.data.polygons); tot[o['joint']] = tot.get(o['joint'], 0) + n
    print('TRIS', tot, sum(tot.values()), f'{time.time() - t:.1f} s', flush=True)
    out = sys.argv[sys.argv.index('--') + 1]; os.makedirs(os.path.dirname(out), exist_ok=True); bpy.ops.wm.save_as_mainfile(filepath=out)
