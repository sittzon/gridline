"""The Kessar's attack helicopter at full detail: the original it's baked from, as heli.py is the Vael's. The design is
build_heli_b's in build_models.py: a heavier gunship, two bubble canopies in tandem, round intakes with dust domes, the
exhausts out to the sides, drooping wings with a rocket pod and four launch tubes each, a wheeled undercarriage, a long nose
probe, a five-blade rotor. Its outline and its joints are the game's (writeHeliMesh in public/js/models.js, the hitboxes in
shared/vehicles.js). What hung in the air there stands on something here: the flare dispensers beside the boom."""
import math, sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *
from air import *
import kit

LIT, MAIN, DENS = {'pane': 'glass'}, 'body', {'blade': 0.55, 'trotor': 0.9, 'hub': 0.9, 'gun': 1.1}   # (low.py: the windows are a mesh of their own, as the game draws them)
ROUND = 1.35
HUB, TAIL, GUN, CAMO, BLADES = (0, 3.32, 0.2), (0.25, 3.0, 6.3), (0, 0.8, -3.2), 'tiger', 5
JOINTS = {'body': (0, 0, 0), 'hub': HUB, 'blade': HUB, 'trotor': TAIL, 'gun': GUN}
UP, FWD, OUT = (0, 1, 0), (0, 0, -1), (1, 0, 0)
BODY = Skin([(-3.70, 0.012, 0.012, 1.1, 2.0), (-3.687, 0.05, 0.046, 1.1, 2.0), (-3.645, 0.108, 0.098, 1.098, 2.0), (-3.45, 0.26, 0.232, 1.092, 2.1), (-3.3, 0.34, 0.308, 1.1, 2.25), (-2.9, 0.494, 0.474, 1.13, 2.4), (-2.2, 0.645, 0.67, 1.222, 2.6), (-1.3, 0.76, 0.835, 1.42, 2.8), (-0.4, 0.852, 0.98, 1.59, 3.0), (1.0, 0.855, 1.01, 1.615, 3.0),
             (1.8, 0.655, 0.775, 1.82, 2.6), (2.6, 0.425, 0.46, 2.015, 2.2), (4.0, 0.3, 0.32, 2.095, 2.0), (5.3, 0.235, 0.258, 2.125, 2.0), (6.3, 0.178, 0.205, 2.148, 2.0), (6.385, 0.15, 0.172, 2.15, 2.0), (6.43, 0.095, 0.11, 2.15, 2.0), (6.445, 0.012, 0.012, 2.15, 2.0)])
DECK = Skin([(-0.5, 0.04, 0.03, 2.70, 2.2), (-0.42, 0.15, 0.12, 2.73, 2.6), (-0.25, 0.27, 0.21, 2.745, 2.9), (0.0, 0.33, 0.255, 2.75, 3.0), (0.5, 0.33, 0.255, 2.75, 3.0), (1.2, 0.2, 0.14, 2.73, 2.7), (1.7, 0.07, 0.05, 2.68, 2.2), (1.74, 0.012, 0.012, 2.675, 2.0)])
NAC = Skin([(-0.86, 0.292, 0.292, 2.62, 2.0), (-0.74, 0.335, 0.335, 2.62, 2.05), (-0.55, 0.356, 0.354, 2.62, 2.15), (0.9, 0.358, 0.354, 2.62, 2.15), (1.35, 0.31, 0.312, 2.622, 2.1), (1.75, 0.2, 0.205, 2.62, 2.0), (2.02, 0.105, 0.105, 2.612, 2.0), (2.09, 0.058, 0.058, 2.61, 2.0), (2.112, 0.01, 0.01, 2.61, 2.0)], 0.46)

# ---- the fuselage ---------------------------------------------------------------------------------------------------
Y = lambda y: ('y', y)
BAYS = [(-3.46, -3.02, [0, 0.33, 0.62, 1]), (-3.02, -2.46, [0, 0.4, 0.7, 1]), (-2.46, -1.9, [0, 0.36, 0.56, 0.76, 1]), (-1.9, -1.3, [0, Y(1.61), Y(1.0), 1]), (-1.3, -0.78, [0, Y(2.12), Y(1.5), Y(0.94), 1]), (-0.78, -0.24, [0, Y(2.16), Y(1.5), Y(0.92), 1]), (-0.24, 0.80, [0, Y(2.2), Y(1.02), Y(0.8), 1]),
        (0.80, 1.42, [0, Y(2.2), Y(1.56), Y(1.02), 1]), (1.42, 2.0, [0, 0.36, 0.66, 1]), (2.0, 2.7, [0, 0.36, 0.7, 1]), (2.7, 3.45, [0, 0.4, 0.72, 1]), (3.45, 4.2, [0, 0.4, 0.72, 1]), (4.2, 4.95, [0, 0.4, 0.72, 1]), (4.95, 5.62, [0, 0.4, 0.72, 1]), (5.62, 6.28, [0, 0.5, 1])]
def armour(z0, z1, a, b, n=3):
    """a plate bolted over the cockpit's side, standing off the skin"""
    BODY.patch('paint', z0, z1, a, b, 0.0145, 0, 0.019, 0.004, 0.05, 0.05); P, N = BODY.way(z0, z1, a, b, 0.05, out=0.0145, inset=0.032); L_ = 0.0; last = -1
    for i, (p, n_) in enumerate(zip(P, N)):
        L_ += (p - P[i - 1]).length if i else 0
        if L_ - last > 0.105 or not i: bolt(p, n_, 0.0085); last = L_
def louvres(M, w, h, k):
    """an opening with slanted slats, let into a face: a frame, a dark well"""
    with frame(M):
        box('dark', (0, 0, 0.0015), (w - 0.024, h - 0.024, 0.004), 0.0); prism('paint', rrect(w, h, 0.016), 'z', -0.004, 0.007, 0.0025, 2, [rrect(w - 0.024, h - 0.024, 0.008)])
        for i in range(k): box('paint', (0, (i + 0.5) / k * (h - 0.024) - (h - 0.024) / 2, 0.008), (w - 0.024, (h - 0.02) / k * 1.1, 0.0025), 0.0008, rx(-0.62))
        [screw((a * (w / 2 - 0.006), b * (h / 2 - 0.006), 0.007), (0, 0, 1), 0.0035) for a in (-1, 1) for b in (-1, 1)]
def fuselage():
    BODY.shell('paint', -0.0055)
    with frame(along((0, 1.1, -3.70), FWD)): lathe('gear', [(0.03, -0.006), (0.03, 0.002), (0.024, 0.009), (0.01, 0.012), (0, 0.012)], None, 28)
    for s in (-1, 1):
        with side(s):
            BODY.patch('paint', -3.7, -3.46, 0.0005, 0.9995, step=0.018, gap=0.0014)   # the nose cap, on its ring of screws
            [screw(BODY(u, -3.473), BODY.n(u, -3.473), 0.0062) for u in np.linspace(0.05, 0.95, 12)]
            for z0, z1, e in BAYS:
                for a, b in zip(e, e[1:]):
                    BODY.patch('paint', z0, z1, a, b, step=0.05 if z0 > -3 else 0.022); BODY.rivets(z0, z1, a, b)
                    if z1 - z0 > 0.6 and z0 > -1.35: zm = (z0 + z1) / 2; [rivet(BODY(u, z), BODY.n(u, z), 0.0048) for u, z in BODY.line(zm, zm, lambda z, a=BODY.edge(a): a(z) + 0.05 / BODY.round(z), lambda z, b=BODY.edge(b): b(z) - 0.05 / BODY.round(z), 0.055)]   # (to the frame behind)
            # what's bolted over the two crewmen's sides
            armour(-2.7, -2.26, Y(1.36), Y(0.93)); armour(-2.19, -1.76, Y(1.52), Y(0.98)); armour(-1.7, -1.3, Y(1.66), Y(1.06))
            # doors in the skin: the nose's electronics, batteries, the ammunition's, hydraulics, the radio bay in the boom
            hatch(BODY, -3.38, -3.06, 0.36, 0.55, 0.03, fast=0.1); hatch(BODY, -1.24, -0.84, Y(1.4), Y(1.0), 0.04, hinged='f', latches=2, fast=0); hatch(BODY, 0.9, 1.32, Y(1.48), Y(1.1), 0.05, hinged='t', latches=2, fast=0); hatch(BODY, 1.5, 1.92, 0.42, 0.62, 0.05)
            hatch(BODY, 2.1, 2.6, 0.43, 0.62, 0.05); hatch(BODY, 3.52, 4.1, 0.45, 0.66, 0.05, hinged='t', latches=3, fast=0); hatch(BODY, 5.26, 5.54, 0.45, 0.6, 0.04); hatch(BODY, 0.08, 0.6, 0.83, 0.95, 0.04); hatch(BODY, -0.7, -0.32, 0.83, 0.95, 0.04); hatch(BODY, -2.0, -1.6, 0.8, 0.93, 0.04)
            for z, y in ((2.98, 2.12), (1.7, 2.2)): u = BODY.by(y, z); louvres(lay(BODY(u, z), BODY(u, z - 0.05) - BODY(u, z + 0.05), BODY(u - 0.04, z) - BODY(u + 0.04, z)), 0.24, 0.15, 6)
            # steps let into the side below the cockpits
            for z, y in ((-1.02, 1.62), (-1.02, 1.98)):
                e = (0.07, 0.045); BODY.patch('dark', z - e[0], z + e[0], Y(y + e[1]), Y(y - e[1]), 0.0006, 0, 0.004, 0.0005, 0.03, 0.02); P, N = BODY.way(z - e[0], z + e[0], Y(y + e[1]), Y(y - e[1]), 0.02); strap('paint', P, N, slab(0.012, 0.004), True); box('gear', BODY(BODY.by(y - 0.03, z), z, 0.004), (0.012, 0.01, 0.13), 0.003)
            # a doubler where the wing's spars come out, bolted through
            BODY.patch('paint', -1.04, 0.12, Y(1.53), Y(1.24), 0.0022, 0, 0.004, 0.002, 0.05, 0.05); BODY.rivets(-1.04, 0.12, Y(1.53), Y(1.24), 0.02, 0.05, 0.007, out=0.0022)
            for z in (1.42, 2.0):   # the joint between cabin and boom: a bolted band
                U = np.linspace(0, 1, 40); P = [BODY(u, z, 0) for u in U]; N = [BODY.n(u, z) for u in U]; strap('paint', P, N, slab(0.05, 0.003), False)
                [bolt(p, n, 0.0065, 'paint', False) for p, n in list(zip(P, N))[1:-1:2]] if z > 1.9 else [rivet(p + n * 0.003, n, 0.0055) for p, n in list(zip(P, N))[1:-1]]
            # a conduit along the flank, clipped down, from the cabin to the tail
            ZS = np.linspace(1.5, 5.5, 60); f = lambda z: 0.385 + 0.02 * math.sin((z - 1.5) * 0.7); P = [BODY(f(z), z) for z in ZS]; N = [BODY.n(f(z), z) for z in ZS]; strap('paint', P, N, [(-0.024, -0.003), (0.024, -0.003), (0.021, 0.01), (0.013, 0.0165), (-0.013, 0.0165), (-0.021, 0.01)])
            for z in np.linspace(1.62, 5.4, 15):
                p, n = BODY(f(z), z), BODY.n(f(z), z); t = (BODY(f(z) + 0.02, z) - BODY(f(z) - 0.02, z)).normalized(); strap('gear', [p + t * a + n * h for a, h in ((-0.048, 0.0), (-0.027, 0.001), (-0.022, 0.011), (-0.013, 0.0178), (0.013, 0.0178), (0.022, 0.011), (0.027, 0.001), (0.048, 0.0))], [(n + t * k).normalized() for k in (0, -0.6, -0.8, -0.3, 0.3, 0.8, 0.6, 0)], slab(0.02, 0.0022, 0.0006, -0.001)); [screw(p + t * a + n * 0.002, n, 0.0048, 'gear') for a in (-0.039, 0.039)]
            # fuel and oil fillers, a ground wire's lug, drains
            for z, y, r, m in ((1.12, 2.1, 0.042, 'paint'), (0.92, 0.94, 0.03, 'gear'), (-0.12, 0.98, 0.026, 'red')): u = BODY.by(y, z); X = along(BODY(u, z), BODY.n(u, z)); lathe(m, [(r, -0.004), (r, 0.004), (r * 0.86, 0.0065), (r * 0.8, 0.004), (0, 0.004)], X, 32); box('gear', X @ Vector((0, 0, 0.006)), (r * 1.1, 0.007, 0.004), 0.001, X.to_3x3().to_4x4())

def cabin():
    """the round windows in their rings, the door in its surround, its step"""
    def port(X, glass=True):   # a window's ring on whatever X stands on: 16 screws, the pane bulging out a little
        with frame(X):
            lathe('paint', [(0.2, -0.03), (0.2, 0.014), (0.196, 0.019), (0.17, 0.021), (0.166, 0.018), (0.165, 0.004)] if hi() else [(0.2, -0.05), (0.198, 0.02), (0.166, 0.02), (0.165, 0.005)], None, 56)
            if hi(): lathe('rubber', [(0.17, 0.012), (0.167, 0.0165), (0.161, 0.016), (0.157, 0.008)], None, 56); lathe('pane', [(0.162, 0.008), (0.12, 0.015), (0.06, 0.019), (0, 0.02)], None, 48); [screw((math.cos(a) * 0.184, math.sin(a) * 0.184, 0.0202), (0, 0, 1), 0.0062) for a in [(i + 0.5) / 16 * math.tau for i in range(16)]]
    for s in (-1, 1):
        with side(s):
            for z in (-0.5, 1.1): u = BODY.by(1.85, z); port(along(BODY(u, z), BODY.n(u, z)))
            # the door: two leaves in a raised surround, the upper on hinges at its top, the lower let down as steps
            z0, z1, y0, y1 = -0.2, 0.76, 1.1, 2.1; zc, w = (z0 + z1) / 2, z1 - z0
            prism('paint', rrect(w + 0.16, y1 - y0 + 0.16, 0.12, zc, (y0 + y1) / 2), 'x', 0.72, 0.878, 0.007, 3, [rrect(w + 0.008, y1 - y0 + 0.008, 0.066, zc, (y0 + y1) / 2)] if hi() else ())
            for a, b in ((1.503, y1), (y0, 1.497)): prism('paint', rrect(w, b - a, 0.06, zc, (a + b) / 2), 'x', 0.8, 0.8955, 0.004, 3)
            if hi():
                [rivet((0.878, y, z), OUT, 0.0055) for z, y in ring_pts(rrect(w + 0.085, y1 - y0 + 0.085, 0.09, zc, (y0 + y1) / 2), 0.044)]
                for a, b in ((1.503, y1), (y0, 1.497)): [rivet((0.8955, y, z), OUT, 0.005) for z, y in ring_pts(rrect(w - 0.04, b - a - 0.04, 0.045, zc, (a + b) / 2), 0.045) if not 1.17 < y < 1.33 or not -0.17 < z < 0.77]
                port(along((0.8955, 1.85, zc), OUT)); prism('paint', rrect(0.7, 0.055, 0.02, zc, 1.44), 'x', 0.893, 0.8985, 0.002, 2)
                for z in (-0.02, 0.58): hinge((0.898, y1 + 0.012, z - 0.07), (0.898, y1 + 0.012, z + 0.07), UP, 0.011, 5, 'gear'); box('gear', (0.8975, y1 - 0.035, z), (0.007, 0.075, 0.1), 0.002); [bolt((0.901, y1 - 0.05, z + e), OUT, 0.006, 'gear', False) for e in (-0.03, 0.03)]
                lathe('paint', [(0.055, 0.0), (0.055, 0.003), (0.05, 0.0045), (0.045, 0.002), (0.02, 0.001), (0, 0.001)], along((0.8955, 1.6, 0.64), OUT), 32); box('gear', (0.901, 1.575, 0.64), (0.01, 0.1, 0.02), 0.004); cyl('gear', (0.89, 1.615, 0.64), (0.909, 1.615, 0.64), 0.013, None, 16, 0.002)
                handle((0.8955, 1.55, -0.1), (0.8955, 1.55, 0.06), OUT, 0.036, 0.008, 'gear')
                bar('paint', [(0.868, y1 - 0.03, zc - 0.563), (0.868, y1 + 0.083, zc - 0.49), (0.868, y1 + 0.083, zc + 0.49), (0.868, y1 - 0.03, zc + 0.563)], 0.034, 0.008, 0.06, up=(0, 1, 0))   # a rain gutter over it
            # the step below it on its two brackets
            with stand(1): box('grip', (0.9, 0.775, 0.02), (0.2, 0.022, 0.42), 0.006)
            if hi():
                for z in (-0.13, 0.17): tube('gear', [(0.7, 0.87, z), (0.82, 0.752, z), (0.985, 0.752, z)], 0.012, 0.04, 12); bolts([(0.92, 0.788, z), (0.86, 0.788, z)], UP, 0.0055, 'gear')
                sweep('gear', fillet([(0.8, 0.775, -0.195), (1.0, 0.775, -0.195), (1.0, 0.775, 0.235), (0.8, 0.775, 0.235)], 0.03), circ(0.009, 10))

# ---- the two bubbles ---------------------------------------------------------------------------------------------------
class Dome(Skin):
    """a bubble canopy: an ellipsoid about c, standing out of the fuselage"""
    def __init__(s, c, r):
        s.c, s.r = Vector(c), r; super().__init__([(c[2] + r[2] * q, r[0] * math.sqrt(1 - q * q) + 1e-4, r[1] * math.sqrt(1 - q * q) + 1e-4, c[1], 2.0) for q in (-1, -0.5, 0, 0.5, 1)]); s.zf, s.zr = s.end(-1), s.end(1)
    def at(s, z): k = math.sqrt(max(1e-7, 1 - ((z - s.c.z) / s.r[2]) ** 2)); return [s.r[0] * k, s.r[1] * k, s.c.y, 2.0]
    def nor(s, p): return Vector((p.x / s.r[0] ** 2, (p.y - s.c.y) / s.r[1] ** 2, (p.z - s.c.z) / s.r[2] ** 2)).normalized()
    def n(s, u, z): return s.nor(s._p(u, z))
    def on(s, p): q = p - s.c; return s.c + q / math.sqrt(sum((a / b) ** 2 for a, b in zip(q, s.r)))   # the place on it nearest that way
    def out(s, p): a, b, y, n = BODY.at(p.z); return abs(p.x / a) ** n + abs((p.y - y) / b) ** n - 1
    def end(s, w):   # where its top line goes into the fuselage, ahead (-1) and behind (1)
        a, b = s.c.z, s.c.z + w * s.r[2] * 0.99999
        for _ in range(40): m = (a + b) / 2; a, b = (m, b) if s.out(s._p(0, m)) > 0 else (a, m)
        return a
    def sill(s, z):   # how far round it comes out of the fuselage
        a = 0.0
        while a < 0.98 and s.out(s._p(a, z)) > 0: a += 0.02
        b = a; a = max(0, a - 0.02)
        for _ in range(24): m = (a + b) / 2; a, b = (m, b) if s.out(s._p(m, z)) > 0 else (a, m)
        return a
    def zs(s, n): return [s.zf + (s.zr - s.zf) * (1 - math.cos(math.pi * i / n)) / 2 for i in range(n + 1)]
    def foot(s, n=80):
        """the line it stands on, right half, front to back"""
        P = [s._p(s.sill(z), z) for z in s.zs(n)]; P[0].x = P[-1].x = 0.0; return resample(P, 0.018)
GUNNER, PILOT = Dome((0, 1.47, -2.55), (0.455, 0.53, 0.62)), Dome((0, 1.9, -1.45), (0.495, 0.6, 0.7))
FOOT = 0.05   # how wide the frame at a bubble's foot is
def canopies():
    for d, zh in ((GUNNER, -2.56), (PILOT, -1.5)):
        n, m = 56, 44; Z = d.zs(n); S_ = [min(1.0, d.sill(z) + 0.012) for z in Z]; v = [d._p(u * (2 * j / m - 1), z)[:] for z, u in zip(Z, S_) for j in range(m + 1)]
        tri(v, [(i * (m + 1) + j, i * (m + 1) + j + 1, (i + 1) * (m + 1) + j + 1, (i + 1) * (m + 1) + j) for i in range(1, n - 1) for j in range(m)], (0, 1, 0), 'pane'); [tri(v, [(i * (m + 1) + j, i * (m + 1) + j + 1, (i + 1) * (m + 1) + j + 1, (i + 1) * (m + 1) + j) for j in range(m)], (0, 1, 0.01), 'pane') for i in (0, n - 1)]
        F = d.foot(); P = [Vector((-p.x, p.y, p.z)) for p in F[:0:-1]] + F[:-1]; N = [d.nor(p) for p in P]; k = len(F) + len(F) // 2; k = min(k, len(P) - 2)   # the whole line round it
        t = (P[k + 1] - P[k - 1]).normalized(); x = N[k].cross(t); w = 1 if d.out(P[k] + x * 0.05) > d.out(P[k] - x * 0.05) else -1
        # the frame at its foot, bent over the bubble; a rubber bead where the pane goes in; a moulding down to the skin
        inn = [d.on(p + N[i].cross((P[(i + 1) % len(P)] - P[i - 1]).normalized()) * w * FOOT) for i, p in enumerate(P)]; mid = [(p + q) / 2 for p, q in zip(P, inn)]
        q = len(P); rows = [(0.0, -0.01), (0.0, 0.009), (0.12, 0.0115), (0.88, 0.0115), (1.0, 0.009), (1.0, -0.006)]; v = [(d.on(P[i].lerp(inn[i], a)) + d.nor(P[i].lerp(inn[i], a)) * h)[:] for i in range(q) for a, h in rows]; r = len(rows)
        f = [(i * r + j, i * r + j + 1, ((i + 1) % q) * r + j + 1, ((i + 1) % q) * r + j) for i in range(q) for j in range(r - 1)]; a_, b_, c_ = (Vector(v[g]) for g in f[(k * (r - 1)) + 2][:3]); f = f if (b_ - a_).cross(c_ - a_).dot(N[k]) > 0 else [g[::-1] for g in f]; put('paint', v, f)
        strap('rubber', inn, [d.nor(p) for p in inn], [(a, h) for a, h in bead(0.0075)], True); sweep('paint', P, circ(0.0155, 12), True)
        W = resample([d.on(p) + d.nor(p) * 0.0115 for p in mid], 0.062, True)[:-1]; [screw(p, d.nor(p), 0.0062) for p in W]
        # the hoop over it and the bar along its top, each with a bead down both sides
        us = d.sill(zh); U = np.linspace(-us, us, 49); strap('paint', [d(u, zh) for u in U], [d.n(u, zh) for u in U], slab(0.058, 0.015, 0.004, -0.01)); [screw(d(u, zh) + d.n(u, zh) * 0.015 + Vector((0, 0, e * 0.017)), d.n(u, zh), 0.0055) for u in np.linspace(-us * 0.93, us * 0.93, 19) for e in (-1, 1)]
        for e in (-1, 1): z = zh + e * 0.033; q = d.sill(z) * 0.93; strap('rubber', [d(u, z) for u in np.linspace(-q, q, 41)], [d.n(u, z) for u in np.linspace(-q, q, 41)], bead(0.007))
        ZT = np.linspace(d.zf + 0.004, d.zr - 0.004, 44); P = [d(0, z) for z in ZT]; strap('paint', P, [d.nor(p) for p in P], slab(0.044, 0.013, 0.004, -0.01)); [screw(p + d.nor(p) * 0.013, d.nor(p), 0.005) for p in resample(P, 0.085)[1:-1]]
        for e in (-1, 1): Q = [d.on(p + Vector((e * 0.026, 0, 0))) for p in resample(P, 0.02)[2:-2]]; strap('rubber', Q, [d.nor(p) for p in Q], bead(0.007))
        for s in (-1, 1):
            with side(s):
                # each half's hinges behind the hoop, its lever and hold ahead of it, a sliding pane in its side
                F_ = [p for p in F if abs(p.x) > 0.2]; B_ = [p for p in F_ if p.z > zh + 0.06]
                for t in (0.18, 0.6):
                    p = B_[int(t * (len(B_) - 1))]; g = B_[min(len(B_) - 1, int(t * (len(B_) - 1)) + 2)] - p; o = d.nor(p); hinge(p + o * 0.018 - g.normalized() * 0.05, p + o * 0.018 + g.normalized() * 0.05, o, 0.0105, 5)
                z = zh - 0.12; u = d.sill(z) - (FOOT + 0.012) / d.round(z); p, o = d(u - 0.06, z), d.n(u - 0.06, z); q, o2 = d(u - 0.06, z - 0.13), d.n(u - 0.06, z - 0.13); handle(p, q, (o + o2).normalized(), 0.036, 0.0075, 'gear')
                a, b, z0, z1 = 0.34 * us / 0.6, 0.62 * us / 0.6, zh + 0.09, zh + 0.33; Q, M_ = d.way(z0, z1, a, b, 0.05, out=0.001); strap('paint', Q, M_, slab(0.018, 0.006, 0.0015, -0.002), True); Q, M_ = d.way(z0, z1, a, b, 0.05, out=0.001, inset=0.014); strap('rubber', Q, M_, bead(0.0045), True); lathe('gear', [(0.016, 0), (0.016, 0.009), (0.009, 0.014), (0, 0.014)], along(d((a + b) / 2, z1 - 0.035), d.n((a + b) / 2, z1 - 0.035)), 20)
    # the gunner's wiper: a motor's boss at the foot of his windscreen, a sprung arm, the blade
    d = GUNNER; g = lambda u, z, h: d(u, z) + d.n(u, z) * h; z = -3.02; b = g(0.2, -3.045, 0.0); n = d.nor(b); lathe('gear', [(0.022, -0.01), (0.022, 0.012), (0.014, 0.022), (0, 0.022)], along(b, n), 20)
    A = [g(0.2 + 0.06 * t, -3.045 + 0.2 * t, 0.026 - 0.004 * t) for t in np.linspace(0, 1, 8)]; sweep('gear', A, flat(0.012, 0.006), up=n); B_ = [g(0.235 + 0.075 * (t - 0.5), -2.87 + 0.26 * (t - 0.5), 0.0125) for t in np.linspace(0, 1, 12)]; sweep('rubber', B_, flat(0.006, 0.02), up=n); sweep('gear', [p + n * 0.01 for p in B_], flat(0.012, 0.005), up=n)
    # what lies between the two: a sealed strip over the gunner's rear, and the pilot's hand rail along each side
    for s in (-1, 1):
        with side(s):
            Q = [BODY(BODY.by(1.76 + 0.09 * t, z), z) for t, z in zip(np.linspace(0, 1, 9), np.linspace(-1.86, -1.24, 9))]; N = [BODY.n(BODY.by(p.y, p.z), p.z) for p in Q]; sweep('gear', [Q[0] - N[0] * 0.005] + [p + n * 0.045 for p, n in list(zip(Q, N))[1:-1]] + [Q[-1] - N[-1] * 0.005], circ(0.0095, 12)); p, n = Q[4], N[4]; cyl('gear', p - n * 0.005, p + n * 0.045, 0.008, None, 12, 0.001); [lathe('gear', [(0.024, 0), (0.024, 0.004), (0.012, 0.009)], along(Q[i], N[i]), 16) for i in (0, 4, 8)]

# ---- the nose -----------------------------------------------------------------------------------------------------------
def nose():
    # the air-data probe: a bolted socket, a tapering boom, two pairs of vanes that turn on it, the pitot's mouth
    a, b = Vector((0.18, 1.2, -3.44)), Vector((0.2, 1.2, -4.6)); d = (b - a).normalized(); at_ = lambda z: a.lerp(b, (a.z - z) / (a.z - b.z)); r = lambda z: 0.021 - 0.011 * (a.z - z) / 1.16
    lathe('paint', [(0.062, 0.0), (0.06, 0.02), (0.042, 0.075), (0.032, 0.13), (0.024, 0.14)], along(a, d), 32); sweep('gear', [at_(z) for z in np.linspace(-3.5, -4.57, 12)], circ(0.02, 20), scale=lambda i: r(-3.5 - 1.07 * i / 11) / 0.02)
    lathe('steel', [(0.0115, 0), (0.0115, 0.05), (0.0095, 0.062), (0.0065, 0.064), (0.0062, 0.045)], along(at_(-4.545), d), 24)
    [lathe('gear', [(r(z) - 0.001, -0.02), (r(z) + 0.006, -0.017), (r(z) + 0.006, 0.017), (r(z) - 0.001, 0.02)], along(at_(z), d), 24) for z in (-3.72, -4.0, -4.25, -4.44)]
    for z, w in ((-4.0, 0.16), (-4.25, 0.16)):
        with stand():
            for q in (0, math.pi / 2):
                with frame(at(at_(z), rz(q))): prism('gear', [(-w / 2, -0.012), (-w / 2, 0.024), (-0.014, 0.034), (0.014, 0.034), (w / 2, 0.024), (w / 2, -0.012), (0.012, -0.026), (-0.012, -0.026)], 'y', -0.0028, 0.0028, 0.0012)
    if hi(): rope('rubber', [(0.16, 1.17, -3.4), (0.19, 1.15, -3.55), (0.184, 1.18, -3.7)], 0.0055, 0.06, 3, 0.05)
    # the sight, a pod on the left cheek: its door slid up over the window, a hood, a wiper of its own
    with frame(at((-0.372, 0.925, 0))):
        prism('paint', rrect(0.225, 0.25, 0.055), 'z', -3.49, -3.12, 0.012, 3, M=None); loft('paint', [(-3.121, rrect(0.225, 0.25, 0.055)), (-2.98, rrect(0.2, 0.22, 0.05, 0.02, 0.01)), (-2.76, rrect(0.09, 0.1, 0.03, 0.07, 0.05))], 0.004)
        if hi():
            prism('gear', rrect(0.19, 0.165, 0.03, 0, -0.022), 'z', -3.502, -3.485, 0.003, 2, [rrect(0.158, 0.133, 0.018, 0, -0.022)]); prism('glass', rrect(0.16, 0.135, 0.018, 0, -0.022), 'z', -3.4945, -3.486, 0.0008); prism('paint', rrect(0.2, 0.05, 0.012, 0, 0.09), 'z', -3.51, -3.486, 0.005, 2); [screw((x, y, -3.502), FWD, 0.004, 'gear') for x, y in ring_pts(rrect(0.174, 0.149, 0.024, 0, -0.022), 0.042)]
            cyl('gear', (0.0, -0.022, -3.4935), (0.0, -0.022, -3.499), 0.04, None, 36, 0.001); lathe('glass', [(0.034, 0.0), (0.03, 0.004), (0, 0.006)], along((0, -0.022, -3.499), FWD), 32); [cyl('gear', (x, -0.06, -3.4935), (x, -0.06, -3.498), 0.014, None, 20, 0.001) for x in (-0.055, 0.055)]
            for z in (-3.44, -3.17): strap('paint', [(p[0], p[1], z) for p in rrect(0.225, 0.25, 0.055)], [(p[0] * 0.4, p[1] * 0.4, 0) for p in rrect(0.225, 0.25, 0.055)], slab(0.03, 0.0028), True)
            [rivet((x + (0.002 if x > 0 else -0.002) + 0, y, z), (math.copysign(1, x), 0, 0), 0.0048) for x in (-0.1125, 0.1125) for y in (-0.06, 0, 0.06) for z in (-3.38, -3.31, -3.24)]; hinge((-0.1145, -0.05, -3.36), (-0.1145, -0.05, -3.24), (-1, 0, 0), 0.006, 5)
    for s in (-1, 1):   # the warning receivers' blisters, a landing lamp let into each cheek's underside
        with side(s):
            z = -2.88; u = BODY.by(1.24, z); p, n = BODY(u, z), BODY.n(u, z); X = lay(p, (0, 0, -1), UP)
            with frame(X): lathe('paint', [(1.0, -0.03), (1.0, 0.004), (0.93, 0.012), (0.8, 0.014)], Matrix.Diagonal((0.15, 0.1, 1, 1)), 48); lathe('gear', [(0.84, 0.008), (0.8, 0.03), (0.62, 0.055), (0.34, 0.071), (0, 0.076)], Matrix.Diagonal((0.15, 0.1, 1, 1)), 48); [screw((math.cos(a) * 0.137, math.sin(a) * 0.0905, 0.0135), (0, 0, 1), 0.0045) for a in [i / 12 * math.tau for i in range(12)]]
            p, n = BODY(BODY.by(1.02, -3.52), -3.52), BODY.n(BODY.by(1.02, -3.52), -3.52)
            if s > 0: X = along(p, n); lathe('gear', [(0.044, -0.012), (0.044, 0.004), (0.036, 0.008), (0.034, 0.002)], X, 32); lathe('lamp', [(0.035, 0.002), (0.02, 0.007), (0, 0.009)], X, 28)
    collar()
def under(x, z): a, b, y, n = BODY.at(z); return y - b * (1 - min(1.0, abs(x) / a) ** n) ** (1 / n)   # the fuselage's underside there
BALL = 0.235   # the gun's ball
def rings(mat, R, out):
    """rings of points joined into a surface with one side only, the side that `out` (a direction, seen on that side of the whole) points to:
    for what the gunner sits behind, since a face is drawn from its front alone"""
    n = len(R[0]); f = [(i * n + j, i * n + (j + 1) % n, (i + 1) * n + (j + 1) % n, (i + 1) * n + j) for i in range(len(R) - 1) for j in range(n)]; V = [Vector(p) for r in R for p in r]; o = Vector(out); c = sum(V, Vector()) / len(V); m = max((q for q in f if (V[q[0]] + V[q[2]] - c * 2).dot(o) >= -1e-6), key=lambda q: abs((V[q[1]] - V[q[0]]).cross(V[q[2]] - V[q[0]]).dot(o)))
    put(mat, [tuple(p) for p in V], f if (V[m[1]] - V[m[0]]).cross(V[m[2]] - V[m[0]]).dot(Vector(out)) > 0 else [q[::-1] for q in f])
def collar():
    """the lip the gun's ball sits in and its flange on the skin, following the nose's underside: low, so that nothing the gun
    does goes through it"""
    n = 96 if hi() else (30, 18, 10)[kit.Q]; r = BALL + 0.005; W = r + 0.05
    prof = [(r, -0.026, 0), (r + 0.004, -0.032, 0), (r + 0.01, -0.033, 0), (r + 0.015, -0.028, 0), (r + 0.017, -0.014, 0), (r + 0.021, -0.007, 1), (r + 0.027, -0.0045, 1), (W - 0.002, -0.0045, 1), (W, -0.003, 1), (W, 0.004, 1)] if hi() else [(r, -0.03, 0), (r + 0.016, -0.03, 0), (r + 0.016, 0.014, 0)]
    low = lambda a: (lambda k: 0.12 + 0.88 * k * k * (3 - 2 * k))(min(1.0, max(0.0, (math.sin(a) + 0.35) / 1.0)))   # (how much of it stands proud: all at the back, next to nothing ahead, over which the gunner looks)
    dip = lambda a, q: 0.0 if hi() else 0.2 * max(0.0, r + 0.016 - q) * (1 - low(a))   # (ahead its underside leans back toward the ball: level, the gunner's eye is a centimetre under it, and saw it as a line across the view)
    def P(a, q, h, on): x, z = math.cos(a) * q, -3.2 + math.sin(a) * q; return (x, (under(x, z) if on else under(math.cos(a) * (r + 0.02), -3.2 + math.sin(a) * (r + 0.02))) + (h * low(a) if h < 0 else h) - dip(a, q), z)
    A = [i / n * math.tau for i in range(n)]; k = len(prof) - 2; R = [[P(a, *p) for a in A] for p in prof]
    def web(a): x, y, z = P(a, *prof[0]); q = min(r, math.sqrt(max(0.0, BALL ** 2 - (y - GUN[1]) ** 2)) + 0.005); return (math.cos(a) * q, y - dip(a, q) + dip(a, r), -3.2 + math.sin(a) * q)   # from the lip in to the ball, where that has drawn away from it
    rings('paint', R[k:], (1, 0, 0)); rings('paint', [[web(a) for a in A]] + R[:k + 1], (0, -1, 0))
    if hi(): [bolt((lambda p: (p[0], p[1], p[2]))(P(a, r + 0.037, -0.0045, 1)), (lambda x, z: BODY.n(BODY.by(under(x, z), z) * (1 if x >= 0 else -1), z))(math.cos(a) * (r + 0.037), -3.2 + math.sin(a) * (r + 0.037)), 0.0062) for a in A[::4] if math.sin(a) > 0.1]

GY = -0.078   # the barrels' height, under the gunner's line
def gun():
    """the chin gun, about its pivot, bore along -z: a twin-barrelled cannon in a ball. The gunner's eye is 5 cm over the pivot,
    looking along the bore (vehicleCamera, 'chin'): the ball is open at the top, lowest at the back, over which
    they look when the gun is turned, and has nothing in it; what stands ahead of them is slim and open or closed at its back"""
    with joint('gun'):
        n, m = (72, 28) if hi() else ((20, 7), (12, 5), (8, 3))[kit.Q]; A = [i / n * math.tau for i in range(n)]   # (high at the front, which the nose hides until the gun points down)
        rings('paint', [[(math.sin(e) * math.cos(a) * BALL, -math.cos(e) * BALL, math.sin(e) * math.sin(a) * BALL) for a in A for e in (0.02 + (1.6 + 0.9 * max(0.0, -math.sin(a))) * k / m,)] for k in range(m + 1)], (0, -1, 0))
        if kit.Q == 2: rod('gear', (0, GY, -0.17), (0, GY, -0.67), 0.06, 4); rod('steel', (0, GY, -0.6), (0, GY, -1.08), 0.045, 4); return
        for s in (-1, 1):   # a barrel: its sleeve out of the ball, the tube, a slotted brake
            X = along((s * 0.03, GY, 0), FWD); lathe('gear', [(0, 0.205), (0.0145, 0.206), (0.0165, 0.21), (0.0165, 0.4), (0, 0.4)], X, 28); lathe('steel', [(0, 0.39), (0.017, 0.39), (0.0165, 0.96), (0, 0.96)], X, 26)
            if hi():
                lathe('steel', [(0.0165, 0.945), (0.0255, 0.95), (0.0275, 0.956), (0.0275, 1.066), (0.0255, 1.074), (0.021, 1.08), (0.0125, 1.08), (0.0115, 1.074), (0.0115, 0.98)], X, 32); lathe('dark', [(0.0118, 1.0), (0, 1.0)], X, 18)
                for h in (0.978, 1.004, 1.03, 1.056): [box('dark', X @ Vector((math.cos(a) * 0.026, math.sin(a) * 0.026, h)), (0.018, 0.0045, 0.012), 0.001, X.to_3x3().to_4x4() @ rz(a + math.pi / 2)) for a in (0, math.pi)]
                rings('gear', [[X @ Vector((math.cos(a) * q, math.sin(a) * q, h)) for a in [i / 28 * math.tau for i in range(28)]] for q, h in ((0.0265, 0.212), (0.0265, 0.229), (0.0245, 0.234), (0.0165, 0.236))], X.to_3x3() @ Vector((1, 0, 0)))
                for h in (0.262, 0.292, 0.322, 0.352): lathe('gear', [(0.016, h - 0.006), (0.0195, h - 0.004), (0.0195, h + 0.004), (0.016, h + 0.006)], X, 28)
            else: lathe('steel', [(0, 0.948), (0.0275, 0.95), (0.0275, 1.076), (0, 1.08)], X, 12)
        # the cradle that holds the two, drawn in at both ends; the clamp further out
        S_ = [(-0.375, 0.6), (-0.4, 0.88), (-0.44, 1.0), (-0.6, 1.0), (-0.645, 0.9), (-0.67, 0.62)] if hi() else L([(-0.375, 0.65), (-0.43, 1.0), (-0.6, 1.0), (-0.67, 0.66)], [(-0.375, 0.75), (-0.43, 1.0), (-0.67, 0.8)], [(-0.38, 0.9), (-0.66, 0.9)]); loft('gear', [(z, [(x * k, GY + y * k) for x, y in rrect(0.122, 0.068, 0.025, k=6 if hi() else L(2, 1, 1))]) for z, k in S_], 0.004, 2)
        prism('gear', rrect(0.112, 0.052, 0.024, 0, GY), 'z', -0.83, -0.79, 0.004, 2)
        if hi():
            for s in (-1, 1):
                for z in (-0.47, -0.52, -0.57): prism('dark', rrect(0.034, 0.02, 0.0095, z, GY), 'x', *sorted((s * 0.056, s * 0.0615)), 0.0006)
                bolts([(s * 0.036, GY + 0.0335, z) for z in (-0.455, -0.585)], UP, 0.0065, 'steel', False); bolt((s * 0.056, GY, -0.81), (s, 0, 0), 0.0065, 'steel')
            [rivet((math.sin(e) * math.cos(a) * BALL, -math.cos(e) * BALL, math.sin(e) * math.sin(a) * BALL), (math.sin(e) * math.cos(a), -math.cos(e), math.sin(e) * math.sin(a)), 0.005) for e, k in ((0.62, 18), (0.7, 20)) for a in [i / k * math.tau for i in range(k)]]; lathe('dark', [(math.sin(e) * (BALL + g), -math.cos(e) * (BALL + g)) for e, g in ((0.655, 0.0003), (0.665, 0.0003))], along((0, 0, 0), UP), 64)   # its lower half's seam
            rings('gear', [[(x * k, GY + y * k, z) for x, y in rrect(0.13, 0.062, 0.024)] for k, z in ((1, -0.19), (1, -0.2255), (0.985, -0.228), (0.95, -0.229), (0.02, -0.229))], (rrect(0.13, 0.062, 0.024)[0][0], rrect(0.13, 0.062, 0.024)[0][1], 0))   # the slot's plate the barrels come out of

# ---- the engines and the mast -------------------------------------------------------------------------------------------
MIX = (1.15, 2.6)   # the exhausts' mixer boxes: the middle of one (z, y)
def engines():
    if hi():
        DECK.shell('paint', -0.005, 0.04, 64)
        for z0, z1, b in ((-0.42, -0.02, 0.62), (-0.02, 0.56, 0.62), (0.56, 1.1, 0.62), (1.1, 1.66, 0.7)):
            for a, c in ((-b, 0.0), (0.0, b)): DECK.patch('paint', z0, z1, a, c); DECK.rivets(z0, z1, a, c, 0.014, 0.04)
        [hatch(DECK, 0.68, 1.0, *((0.06, 0.32) if w > 0 else (-0.32, -0.06)), 0.03, fast=0.1) for w in (-1, 1)]
        louvres(lay((0, DECK(0, -0.3).y - 0.045, -0.392), (-1, 0, 0), DECK(0, -0.2) - DECK(0, -0.4)), 0.24, 0.13, 6)   # the gearbox's cooler
    for s in (-1, 1):
        with side(s):
            x, y = 0.46, 2.62
            if hi():
                NAC.shell('paint', -0.005, 0.04, 72, -0.84, 2.11)
                for z0, z1, br in ((-0.84, -0.56, (0, 0.5, 1)), (-0.56, 0.06, (-0.2, 0.2, 0.74, 1.0)), (0.06, 0.7, (-0.2, 0.2, 0.74, 1.0)), (0.7, 1.32, (0, 0.5, 1)), (1.32, 1.8, (0, 0.5, 1)), (1.8, 2.09, (0, 1))):
                    for a, b in zip(br, br[1:]): NAC.patch('paint', z0, z1, a, b, step=0.05 if z1 < 1.9 else 0.025); NAC.rivets(z0, z1, a, b, 0.014, 0.038, 0.0048)
                    if z0 not in (-0.56, 0.06): [NAC.patch('paint', z0, z1, -b, -a) for a, b in zip(br, br[1:])]
                # the cowlings: latches along the lower edge, a hinge along the upper, straps round where they meet
                for z in (-0.44, -0.24, -0.04, 0.18, 0.38, 0.58): u = 0.715; latch(NAC(u, z), NAC.n(u, z), NAC(u + 0.05, z) - NAC(u, z), 0.85)
                for z0, z1 in ((-0.5, -0.28), (-0.2, 0.0), (0.12, 0.34), (0.42, 0.64)): hinge(NAC(0.205, z0, 0.005), NAC(0.205, z1, 0.005), UP, 0.0062, 7)
                for z in (-0.56, 0.06, 0.7): U = np.linspace(-0.2, 0.8, 40); strap('paint', [NAC(u, z) for u in U], [NAC.n(u, z) for u in U], slab(0.036, 0.0032)); [rivet(NAC(u, z, 0.0032), NAC.n(u, z), 0.0048) for u in np.linspace(-0.18, 0.76, 22)]
                for z in (-0.36, -0.13): louvres(lay(NAC(0.46, z), FWD, NAC(0.42, z) - NAC(0.5, z)), 0.17, 0.17, 7)
                p, n = NAC(0.44, 0.24), NAC.n(0.44, 0.24); lathe('red', [(0.026, -0.004), (0.026, 0.004), (0.02, 0.006), (0, 0.006)], along(p, n), 28); [turnbuckle(NAC(u, z), NAC.n(u, z)) for z in (0.4, 0.62) for u in (0.36, 0.62)]
                # the starter's little exhaust, a drain, hand holds up to the rotor
                duct('burnt', [NAC(0.34, 1.52, -0.03), NAC(0.34, 1.52, 0.05), NAC(0.34, 1.6, 0.09)], 0.034, 0.004, 0.04, 28, 'burnt'); lathe('gear', [(0.052, -0.004), (0.05, 0.005), (0.036, 0.008)], along(NAC(0.34, 1.52), NAC.n(0.34, 1.52)), 28)
                p, n = NAC(0.8, 0.8), NAC.n(0.8, 0.8); tube('gear', [p - n * 0.01, p + n * 0.03, p + n * 0.05 + Vector((0, -0.02, 0.05))], 0.007, 0.02, 10)
                [handle(p + Vector((0, 0, -0.07)), p + Vector((0, 0, 0.07)), n, 0.038, 0.0078, 'paint') for u, z in ((0.31, -0.02), (0.31, 0.52)) for p, n in ((NAC(u, z), NAC.n(u, z)),)]
                # the intake: a rolled lip, its bore; ahead of it the dust dome, so that the air goes round the edge
                with frame(along((x, y, -0.86), FWD)):
                    lathe('steel', [(0.29, -0.02), (0.312, 0.004), (0.33, 0.03), (0.335, 0.055), (0.328, 0.082), (0.31, 0.1), (0.288, 0.105), (0.266, 0.097), (0.253, 0.078), (0.248, 0.05), (0.246, -0.03), (0.244, -0.1)], None, 80); lathe('dark', [(0.245, -0.098), (0, -0.098)], None, 44); [rivet((math.cos(a) * 0.319, math.sin(a) * 0.319, 0.014), (math.cos(a), math.sin(a), -0.7), 0.0048, 'steel') for a in [i / 44 * math.tau for i in range(44)]]
                    lathe('gear', [(0, 0.055), (0.1, 0.058), (0.17, 0.076), (0.196, 0.098), (0.203, 0.118)] + [(math.cos(t) * 0.203, 0.125 + math.sin(t) * 0.215) for t in np.linspace(0.03, math.pi / 2 - 0.02, 26)] + [(0, 0.34)], None, 72); lathe('gear', [(0.075, -0.1), (0.075, 0.065)], None, 36)
                    for t in (0.42, 0.86): lathe('gear', [(math.cos(t + e) * (0.203 + g), 0.125 + math.sin(t + e) * (0.215 + g)) for e, g in ((-0.05, -0.001), (-0.035, 0.005), (0.035, 0.005), (0.05, -0.001))], None, 72); [rivet((math.cos(t - 0.1) * 0.203 * math.cos(a), math.cos(t - 0.1) * 0.203 * math.sin(a), 0.125 + math.sin(t - 0.1) * 0.215), (math.cos(t) * math.cos(a), math.cos(t) * math.sin(a), math.sin(t)), 0.0042, 'gear') for a in [i / round(44 * math.cos(t)) * math.tau for i in range(round(44 * math.cos(t)))]]
                    lathe('steel', [(0.034, 0.332), (0.034, 0.342), (0.026, 0.349), (0, 0.35)], None, 24); [bolt((math.cos(a) * 0.055, math.sin(a) * 0.055, 0.334), (0, 0, 1), 0.005, 'gear', False) for a in [i / 6 * math.tau for i in range(6)]]
                    for i in range(6):
                        with frame(rz((i + 0.5) / 6 * math.tau)): box('gear', (0.165, 0, 0.0), (0.18, 0.012, 0.07), 0.004)
                    for i in range(30):
                        with frame(rz(i / 30 * math.tau)): box('steel', (0.165, 0, -0.07), (0.16, 0.004, 0.04), 0.001, rx(0.5))
                # the separator's own little pipe, out of the lip and aft along the cowling
                tube('gear', [NAC(0.6, -0.8, -0.02), NAC(0.6, -0.78, 0.035), NAC(0.6, -0.58, 0.035), NAC(0.6, -0.54, 0.03)], 0.021, 0.05, 20); [strap('gear', [NAC(0.6 + e, -0.66, h) for e, h in ((-0.055, 0.001), (-0.026, 0.02), (-0.018, 0.047), (0.018, 0.047), (0.026, 0.02), (0.055, 0.001))], [NAC.n(0.6, -0.66)] * 6, slab(0.02, 0.002, 0.0006, -0.001))]
            # the exhaust: a pipe out of the cowling's side into a box that mixes the heat away, slats over its mouth
            z, y = MIX; duct('burnt', [(0.62, 2.62, 0.96), (0.8, 2.62, 1.02), (0.925, y + 0.005, z - 0.03)], 0.165, 0.012, 0.12, 48)
            if hi():
                k = Vector((0.18, 0, 0.06)).normalized(); X = along((0.79, 2.62, 1.008), k); lathe('gear', [(0.166, -0.03), (0.186, -0.027), (0.186, 0.0), (0.176, 0.006), (0.165, 0.006)], X, 56); [bolt(X @ Vector((math.cos(a) * 0.186, math.sin(a) * 0.186, -0.014)), X.to_3x3() @ Vector((math.cos(a), math.sin(a), 0)), 0.005, 'gear', False) for a in [i / 14 * math.tau for i in range(14)]]
                prism('paint', rrect(0.6, 0.46, 0.05, z, y), 'x', 0.9, 1.055, 0.009, 3, [rrect(0.53, 0.39, 0.03, z, y)]); prism('burnt', rrect(0.55, 0.41, 0.03, z, y), 'x', 0.912, 0.922, 0.001); prism('burnt', rrect(0.55, 0.41, 0.03, z, y), 'x', 0.92, 1.03, 0.002, 1, [rrect(0.51, 0.37, 0.02, z, y)])
                prism('gear', rrect(0.605, 0.465, 0.05, z, y), 'x', 1.053, 1.062, 0.002, 2, [rrect(0.505, 0.365, 0.02, z, y)]); [bolt((1.062, b, a), OUT, 0.0058, 'gear', False) for a, b in ring_pts(rrect(0.556, 0.416, 0.035, z, y), 0.088)]
                for i in range(6): box('burnt', (1.03, y - 0.155 + i * 0.062, z), (0.062, 0.0055, 0.51), 0.0015, rz(0.62))
                for e in (-0.128, 0.128): box('burnt', (1.028, y, z + e), (0.05, 0.37, 0.006), 0.001)
                [rivet((a, y + w * 0.23, b), (0, w, 0), 0.0048) for w in (-1, 1) for a in (0.918, 1.036) for b in np.linspace(z - 0.24, z + 0.24, 12)]; [rivet((a, b, z + w * 0.3), (0, 0, w), 0.0048) for w in (-1, 1) for a in (0.918, 1.036) for b in np.linspace(y - 0.17, y + 0.17, 9)]
                for w in (-1, 1): tube('gear', [NAC(0.36 if w > 0 else 0.68, 1.36, -0.01), (0.86, y + w * 0.15, 1.38), (0.93, y + w * 0.16, 1.4)], 0.011, 0.03, 12)   # what braces it to the cowling
def mast():
    """what stands under the rotor and doesn't turn: the fairing, the swashplate on its three jacks"""
    H = along((0, 0, 0.2), UP); lathe('paint', [(0.3, 2.955), (0.296, 2.985), (0.255, 3.0), (0.215, 3.018), (0.2, 3.022), (0.12 if hi() else 0.09, 3.022)], H, 64)
    if kit.Q == 2: rod('steel', (0, 2.98, 0.2), (0, 3.27, 0.2), 0.1, 4)
    else: lathe('steel', [(0.092, 2.98), (0.092, 3.26)], H, 40)
    w = 0.105 if hi() else 0.085; lathe('gear', [(w, 3.05), (0.215, 3.05), (0.238, 3.058), (0.238, 3.078), (0.215, 3.088), (w, 3.088)], H, 64)
    if hi():
        [bolt((math.cos(a) * 0.276, 2.993, 0.2 + math.sin(a) * 0.276), (math.cos(a) * 0.36, 1, math.sin(a) * 0.36), 0.0065) for a in [i / 18 * math.tau for i in range(18)]]; lathe('rubber', [(0.13 - 0.012 * (i % 2), 3.02 + i * 0.0036) for i in range(9)], H, 48)
        for i in range(3): a = i / 3 * math.tau + 0.5; c, q = math.cos(a), math.sin(a); cyl('gear', (c * 0.205, 2.98, 0.2 + q * 0.205), (c * 0.2, 3.035, 0.2 + q * 0.2), 0.02, None, 20, 0.003); cyl('steel', (c * 0.2, 3.03, 0.2 + q * 0.2), (c * 0.2, 3.055, 0.2 + q * 0.2), 0.011, None, 16, 0.002)
        [bolt((math.cos(a) * 0.224, 3.084, 0.2 + math.sin(a) * 0.224), (math.cos(a) * 0.3, 1, math.sin(a) * 0.3), 0.0055, 'gear', False) for a in [i / 20 * math.tau for i in range(20)]]

# ---- the rotors -----------------------------------------------------------------------------------------------------------
def hub():
    """the rotor's head, turning about y at its joint: a forged hub, five arms on their hinges with a damper and a link each, an
    oil pot between every two, the slip ring's cap on top"""
    with joint('hub'):
        H = along((0, 0, 0), UP)
        if kit.Q == 2:
            kit.lathe_as('gear', [(0, -0.2), (0.12, -0.2), (0.205, 0.0), (0.09, 0.115), (0.07, 0.27), (0.152, 0.32), (0.08, 0.4), (0, 0.41)], H, 7); [rod('gear', ry(i * math.tau / 5) @ Vector((0, 0.012, -0.15)), ry(i * math.tau / 5) @ Vector((0, 0.012, -0.68)), 0.075, 4) for i in range(5)]; return
        lathe('steel', [(0, -0.23), (0.11, -0.23), (0.118, -0.22), (0.118, -0.19), (0.1, -0.18), (0.1, -0.05), (0, -0.05)], H, 48); lathe('gear', [(0, -0.075), (0.17, -0.072), (0.2, -0.055), (0.21, -0.03), (0.205, 0.05), (0.18, 0.085), (0.14, 0.105), (0.09, 0.118), (0, 0.118)], H, 64)
        lathe('gear', [(0, 0.1), (0.074, 0.1), (0.074, 0.135), (0.066, 0.142), (0.066, 0.262), (0.09, 0.275), (0.142, 0.292), (0.158, 0.318), (0.15, 0.352), (0.118, 0.384), (0.062, 0.404), (0, 0.41)] if hi() else [(0, 0.1), (0.07, 0.1), (0.066, 0.265), (0.15, 0.3), (0.15, 0.352), (0.1, 0.392), (0, 0.41)], H, 52)
        if hi():
            [bolt((math.cos(a) * 0.112, 0.112, math.sin(a) * 0.112), UP, 0.0085, 'steel') for a in [i / 10 * math.tau for i in range(10)]]; lathe('steel', [(0.1575, 0.308), (0.162, 0.312), (0.162, 0.324), (0.1575, 0.328)], H, 52); [rivet((math.cos(a) * 0.128, 0.377, math.sin(a) * 0.128), (math.cos(a) * 0.6, 1, math.sin(a) * 0.6), 0.005, 'gear') for a in [i / 20 * math.tau for i in range(20)]]; tube('gear', [(0.06, 0.12, 0.02), (0.082, 0.16, 0.026), (0.078, 0.24, 0.024), (0.06, 0.268, 0.018)], 0.006, 0.03, 10)
        def arm():   # along -z
            if kit.Q == 1: box('gear', (0, 0.012, -0.25), (0.16, 0.105, 0.19)); box('gear', (0, 0.012, -0.375), (0.18, 0.085, 0.13)); rod('gear', (0, 0.012, -0.4), (0, 0.012, -0.6), 0.06, 6); box('gear', (0, 0.012, -0.63), (0.22, 0.05, 0.13)); rod('gear', (0.19, -0.232, -0.26), (0.178, 0.01, -0.418), 0.018, 3); box('gear', (0.115, 0.004, -0.42), (0.15, 0.04, 0.05)); return
            if hi(): box('gear', (0, 0.012, -0.235), (0.17, 0.115, 0.13), 0.02, None, lambda x, y, z: (x * (1 + 0.16 * z), y, z), 3)   # the lug and its fork, the flapping hinge through them
            else: box('gear', (0, 0.012, -0.25), (0.16, 0.105, 0.19))
            for w in (-1, 1): prism('gear', [(-0.415, -0.03), (-0.415, 0.054), (-0.34, 0.066), (-0.29, 0.052), (-0.262, 0.012), (-0.29, -0.028), (-0.34, -0.042)], 'x', *sorted((w * 0.052, w * 0.09)), 0.008, 3)
            prism('gear', rrect(0.12, 0.075, 0.02, 0, 0.012), 'z', -0.6, -0.36, 0.012, 3); lathe('gear', [(0, 0.38), (0.056, 0.38), (0.062, 0.386), (0.062, 0.49), (0.054, 0.5), (0.054, 0.56), (0, 0.56)], along((0, 0.012, 0), FWD), 36)
            box('gear', (0, 0.012, -0.63), (0.235, 0.052, 0.13), 0.012, None, lambda x, y, z: (x * (0.9 - 0.2 * z), y, z), 3)   # the fork that takes the blade
            if hi():
                cyl('steel', (-0.108, 0.012, -0.315), (0.108, 0.012, -0.315), 0.026, None, 28, 0.004); [cyl('steel', (w * 0.1, 0.012, -0.315), (w * 0.118, 0.012, -0.315), 0.018, None, 6, 0.002) for w in (-1, 1)]
                for x in (-0.062, 0.062): cyl('steel', (x, -0.035, -0.645), (x, 0.062, -0.645), 0.018, None, 24, 0.003); [lathe('gear', [(0.018, 0), (0.031, 0), (0.031, 0.007), (0.018, 0.011)], along((x, 0.012 + w * 0.026, -0.645), (0, w, 0)), 22) for w in (-1, 1)]
                [bolt((x, 0.0495, z), UP, 0.0058, 'steel') for x in (-0.042, 0.042) for z in (-0.52, -0.57)]; [lathe('gear', [(0.0615, h - 0.004), (0.0655, h - 0.002), (0.0655, h + 0.002), (0.0615, h + 0.004)], along((0, 0.012, 0), FWD), 36) for h in (0.405, 0.43, 0.455)]
            # the pitch horn, its link down to the swashplate; the damper on the arm's other side
            box('gear', (0.115, 0.004, -0.42), (0.15, 0.036, 0.055), 0.01, None, lambda x, y, z: (x, y, z * (1 - 0.35 * (x + 0.5)))); a, b = Vector((0.19, -0.232, -0.26)), Vector((0.178, 0.0, -0.418))
            if hi(): cyl('steel', a, b, 0.0112, None, 16, 0.002)
            elif kit.Q < 2: rod('steel', a, b, (0.013, 0.018)[kit.Q], (5, 3)[kit.Q])
            p, q = Vector((-0.165, 0.03, -0.17)), Vector((-0.115, 0.03, -0.56))
            if hi():
                for w in (a, b): ball('gear', w, 0.021, 18); cyl('steel', w - Vector((0.025, 0, 0)), w + Vector((0.025, 0, 0)), 0.0078, None, 12, 0.0015)
                m = a.lerp(b, 0.5); d = (b - a).normalized(); cyl('gear', m - d * 0.05, m + d * 0.05, 0.0155, None, 6, 0.002)
                cyl('gear', p.lerp(q, 0.1), p.lerp(q, 0.6), 0.029, None, 26, 0.004); cyl('steel', p.lerp(q, 0.58), q, 0.012, None, 16, 0.002); [ball('gear', w, 0.022, 16) for w in (p, q)]; [lathe('gear', [(0.029, -0.005), (0.033, -0.003), (0.033, 0.003), (0.029, 0.005)], along(p.lerp(q, t), q - p), 26) for t in (0.16, 0.35, 0.54)]; box('gear', (-0.09, 0.03, -0.56), (0.075, 0.022, 0.04), 0.006); box('gear', (-0.13, 0.03, -0.165), (0.09, 0.026, 0.05), 0.007)
            elif kit.Q == 0: rod('gear', (-0.135, 0.03, -0.135), p.lerp(q, 0.62), 0.028, 6); rod('steel', p.lerp(q, 0.6), q + Vector((0.012, -0.005, -0.03)), 0.014, 4)
        copies('arm', arm, [ry(i * math.tau / 5) for i in range(5)])
        if hi():
            for i in range(5):
                with frame(ry((i + 0.5) * math.tau / 5)): cyl('gear', (0, 0.03, -0.215), (0, 0.13, -0.215), 0.032, None, 26, 0.006); cyl('steel', (0, 0.128, -0.215), (0, 0.14, -0.215), 0.014, None, 6, 0.002); lathe('glass', [(0.0322, 0.06), (0.0335, 0.063), (0.0335, 0.082), (0.0322, 0.085)], along((0, 0.03 - 0.03, -0.215), UP), 26); tube('gear', [(0.0, 0.05, -0.245), (0.03, 0.035, -0.262), (0.07, 0.02, -0.24)], 0.005, 0.015, 8)
def blade():
    """one main blade along -z from its joint, the leading edge at -x: straight and broad, squared off, a balance rod ahead of its
    nose, trim tabs behind, pockets riveted on one by one"""
    with joint('blade'):
        S = [((-0.1, 0.012, -0.6), (0.1, 0.012, -0.6), 0.05), ((-0.182, 0.014, -0.98), (0.182, 0.004, -0.98), 0.05), ((-0.182, 0.012, -5.5), (0.182, 0.004, -5.5), 0.036), ((-0.165, 0.012, -5.74), (0.182, 0.006, -5.74), 0.026), ((-0.105, 0.012, -5.8), (0.182, 0.009, -5.8), 0.014)]; foil('blade', S, UP)
        if hi():
            foil('steel', S, UP, 0.09, 0.955, 0.0012, 26, True, 0.0, 0.1); foil('yellow', S, UP, 0.95, 0.982, 0.0009, 34, True, 0.0, 1.0)
            for i in range(20): foil('blade', S, UP, 0.092 + i * 0.0427, 0.0915 + (i + 1) * 0.0427, 0.0007, 26, True, 0.14, 1.0)
            for b, c in ((0.075, 0.003), (0.058, 0.006), (0.04, 0.009)): foil('blade', S, UP, 0.006, b, c, 30, True, 0.06, 0.94)
            for u in (0.62, 0.68, 0.74, 0.8): p, n = foil_at(S, UP, u, 0.985); box('gear', p + Vector((0.022, -0.002, 0)), (0.05, 0.0022, 0.26), 0.0008); [rivet(p + Vector((0.004, 0.0006, z)), UP, 0.0035, 'gear') for z in np.linspace(-0.11, 0.11, 6)]
            for w in (1, -1): [bolt(*foil_at(S, UP, u, c, w), 0.009, 'steel') for u, c in ((0.014, 0.34), (0.014, 0.66), (0.032, 0.34), (0.032, 0.66))]; [rivet(*foil_at(S, UP, u, 0.155, w), 0.0036, 'blade') for u in np.linspace(0.095, 0.945, 96)]
        with stand(1):   # the rod against flutter, on its clips
            if kit.Q in (None, 0): lathe('steel', [(0, -0.36), (0.006, -0.34), (0.0125, -0.3), (0.0125, 0.3), (0.006, 0.34), (0, 0.36)], along((-0.199 if hi() else -0.194, 0.011, -4.75), FWD), 18)
        if hi(): [box('steel', (-0.188, 0.0115, z), (0.034, 0.016, 0.04), 0.003) for z in (-5.0, -4.75, -4.5)]
def trotor():
    """the tail rotor about its own joint, turning about x: three broad blades"""
    with joint('trotor'):
        X = along((0, 0, 0), OUT)
        if kit.Q == 2: rod('gear', (-0.09, 0, 0), (0.1, 0, 0), 0.09, 4)
        else: lathe('gear', [(0, -0.06), (0.06, -0.06), (0.076, -0.045), (0.076, 0.05), (0.064, 0.064), (0.05, 0.095), (0.03, 0.11), (0, 0.114)], X, 40)
        def arm():
            y = 0.0 if kit.Q == 2 else 0.17; S = [((0.03, y, -0.055), (0.03, y, 0.065), 0.034), ((0.03, 0.26, -0.1), (0.03, 0.26, 0.1), 0.026), ((0.03, 0.79, -0.088), (0.03, 0.79, 0.09), 0.017), ((0.03, 0.83, -0.06), (0.03, 0.83, 0.088), 0.011)]; foil('blade', S, OUT); cyl('gear', (0.03, 0.04, 0), (0.03, 0.21, 0), 0.03, 0.025, 20, 0.004)
            if hi():
                foil('steel', S, OUT, 0.12, 0.95, 0.001, 22, True, 0.0, 0.12); foil('red', S, OUT, 0.82, 0.93, 0.0008); foil('white', S, OUT, 0.66, 0.77, 0.0008); box('gear', (0.03, 0.14, 0), (0.056, 0.075, 0.08), 0.01); bolts([(0.059, 0.122, 0.0), (0.059, 0.16, 0.0)], OUT, 0.0072, 'steel')
                cyl('steel', (0.095, 0.035, 0.06), (0.055, 0.135, 0.066), 0.0065, None, 12, 0.001); box('gear', (0.048, 0.135, 0.05), (0.02, 0.022, 0.055), 0.004); [ball('gear', p, 0.011, 12) for p in ((0.095, 0.035, 0.06), (0.055, 0.135, 0.066))]
        copies('tarm', arm, [rx(i * math.tau / 3) for i in range(3)])
        if hi(): prism('gear', [(math.cos((i + e) / 3 * math.tau) * r, math.sin((i + e) / 3 * math.tau) * r) for i in range(3) for e, r in ((-0.12, 0.085), (0.12, 0.085), (0.5, 0.046))], 'z', 0.088, 0.102, 0.002, M=X @ rz(0.65))

# ---- the wings and what they carry -----------------------------------------------------------------------------------------
WING = [((0.7, 1.405, -0.94), (0.7, 1.392, 0.04), 0.122), ((1.785, 1.287, -0.80), (1.785, 1.277, -0.1), 0.088)]   # (it droops; the lamp the game draws sits on its tip: x 1.8, y 1.27, z -0.45)
PODR, TUBES = 0.187, (1.75, 0.83, 0.078, 0.064)   # the pod's radius; the four launch tubes: their middle, how far each is from it, their radius
def wings():
    for s in (-1, 1):
        with side(s):
            if not hi(): foil('paint', WING, UP)
            else:
                foil('paint', WING, UP, grow=-0.0035)
                for a, b in ((0.14, 0.42), (0.42, 0.7), (0.7, 0.97)):
                    for c, d in ((0.0, 0.16), (0.16, 0.7), (0.7, 1.0)): foil('paint', WING, UP, a + 0.0025, b - 0.0025, 0, 26, True, c + (0.003 if c else 0), d - (0.003 if d < 1 else 0))
                    for w in (1, -1): [rivet(*foil_at(WING, UP, u, c, w), 0.005) for u in (a + 0.018, b - 0.018) for c in np.linspace(0.2, 0.92, 14)]; [rivet(*foil_at(WING, UP, u, c, w), 0.005) for c in (0.185, 0.675, 0.73) for u in np.linspace(a + 0.03, b - 0.03, max(3, round((b - a) * 26)))]
                P = [foil_at(WING, UP, 0.135, c, w) for c, w in [(c, 1) for c in np.linspace(0.98, 0.0, 16)] + [(c, -1) for c in np.linspace(0.03, 0.98, 15)]]; strap('paint', [p for p, n in P], [n for p, n in P], slab(0.055, 0.004), False)   # the root's cuff
                P = [foil_at(WING, UP, 0.985, c, w) for c, w in [(c, 1) for c in np.linspace(0.98, 0.0, 16)] + [(c, -1) for c in np.linspace(0.03, 0.98, 15)]]; strap('paint', [p for p, n in P], [n for p, n in P], slab(0.03, 0.004), False)   # and the tip's
                foil('grip', WING, UP, 0.17, 0.5, 0.0012, 26, True, 0.2, 0.62); lathe('gear', [(0.05, -0.012), (0.05, 0.003), (0.043, 0.006), (0.033, 0.004), (0.031, -0.004)], along((1.785, 1.272, -0.45), OUT) @ Matrix.Diagonal((1.25, 0.8, 1, 1)), 32)   # the lamp's seat
            # the inner pylon: a rocket pod in its sway braces
            x, y = 1.42, 0.98
            with stand(): prism('paint', [(-0.78, 1.32), (-0.12, 1.32), (-0.16, 1.17), (-0.66, 1.155), (-0.74, 1.22)], 'x', x - 0.03, x + 0.03, 0.01, 3)
            if hi():
                for w in (-1, 1): bolts([(x + w * 0.03, 1.24, z) for z in (-0.64, -0.52, -0.4, -0.28)], (w, 0, 0), 0.0065); [(tube('gear', [(x + w * 0.02, 1.215, z), (x + w * 0.08, 1.2, z), (x + w * 0.105, 1.15, z)], 0.011, 0.03, 12), lathe('gear', [(0.022, 0), (0.022, 0.006), (0.01, 0.012)], along((x + w * 0.1035, 1.1385, z), (w * 0.55, 0.83, 0)), 18)) for z in (-0.6, -0.28)]
                rope('gear', [(x, 1.19, -0.17), (x + 0.02, 1.19, -0.06), (x + 0.01, 1.13, 0.05)], 0.006, 0.04, 4, 0.05)
            with frame(along((x, y, 0), FWD)):
                body = [(0.05, -0.54), (0.062, -0.55), (0.075, -0.545), (0.12, -0.46), (0.17, -0.345), (PODR, -0.28), (PODR, 1.03), (0.179, 1.09), (0.158, 1.165), (0.146, 1.2), (0.136, 1.203), (0.132, 1.19)]
                if hi():
                    lathe('paint', body, None, 72); lathe('burnt', [(0.052, -0.545), (0.046, -0.5), (0.0, -0.46)][::-1], None, 32); lathe('gear', [(0.1335, 1.19), (0, 1.19)], None, 48)
                    for h in (-0.27, 0.12, 0.56, 1.02): lathe('paint', [(PODR - 0.0005, h - 0.02), (PODR + 0.0035, h - 0.017), (PODR + 0.0035, h + 0.017), (PODR - 0.0005, h + 0.02)], None, 72); [rivet((math.cos(a) * (PODR + 0.0035), math.sin(a) * (PODR + 0.0035), h), (math.cos(a), math.sin(a), 0), 0.0045) for a in [i / 34 * math.tau for i in range(34)]]
                    lathe('yellow', [(PODR + 0.0005, 0.86), (PODR + 0.0012, 0.862), (PODR + 0.0012, 0.898), (PODR + 0.0005, 0.9)], None, 72); [lathe('gear', [(0.03, -0.005), (0.03, 0.01), (0.012, 0.012), (0.012, 0.03), (0, 0.03)], at((0, PODR - 0.002, z)) @ rx(-math.pi / 2), 20) for z in (0.28, 0.6)]
                    for i in range(19):   # nineteen small rockets
                        r, a = (0, 0) if i == 0 else (0.054, (i - 1) / 6 * math.tau) if i < 7 else (0.105, (i - 7) / 12 * math.tau); X = at((math.cos(a) * r, math.sin(a) * r, 0)); lathe('steel', [(0.0235, 1.189), (0.0235, 1.2), (0.0215, 1.2025), (0.02, 1.2), (0.0195, 1.16)], X, 26); lathe('dark', [(0.0198, 1.162), (0, 1.162)], X, 18); lathe('olive', [(0.0145, 1.16), (0.0145, 1.176), (0.011, 1.192), (0.005, 1.203), (0, 1.205)], X, 18)
                else: lathe('paint', [(0, -0.55), (0.07, -0.545), (0.12, -0.46), (PODR, -0.28), (PODR, 1.03), (0.146, 1.2), (0.132, 1.196), (0, 1.196)], None, 72)
            # the tip: a plate under the wing, on it a rack with four launch tubes in two clamps
            x, y, e, r = TUBES
            with own(), stand(): prism('paint', [(-0.86, 1.2), (-0.8, 1.262), (-0.1, 1.255), (-0.04, 1.2), (-0.1, 0.98), (-0.76, 0.98)], 'x', 1.79, 1.832, 0.009, 3)
            if hi(): [rivet((1.832, b, a), OUT, 0.0052) for a, b in ring_pts([(-0.838, 1.196), (-0.79, 1.236), (-0.112, 1.23), (-0.062, 1.194), (-0.117, 1.002), (-0.748, 1.002)], 0.05)]; prism('paint', rrect(0.3, 0.1, 0.02, -0.45, 1.1), 'x', 1.831, 1.8345, 0.001); [screw((1.8345, b, a), OUT, 0.0048) for a, b in ring_pts(rrect(0.276, 0.076, 0.014, -0.45, 1.1), 0.07)]
            box('gear', (1.775, 0.994, -0.43), (0.075, 0.05, 0.6), 0.008); box('gear', (1.75, y, -0.43), (0.05, 0.36, 0.44), 0.008)
            for z in (-0.72, -0.08):
                with stand(): prism('gear', rrect(0.31, 0.3, 0.06, x, y), 'z', z - 0.028, z + 0.028, 0.006, 2)
                if hi(): bolts([(x + a * 0.155, y + b * 0.03, z) for a in (-1,) for b in (-1, 1)], (-1, 0, 0), 0.0068, 'steel', False); bolts([(x + 0.155, y + b * 0.03, z) for b in (-1, 1)], OUT, 0.0068, 'steel', False)
            def tube_():
                if hi():
                    lathe('olive', [(0.05, -0.2), (0.056, -0.206), (r - 0.002, -0.2), (r, -0.19), (r, 0.94), (r - 0.002, 0.948), (0.057, 0.95), (0.052, 0.944), (0.051, 0.915)], None, 48); lathe('steel', [(0.052, 0.915), (0.04, 0.922), (0.0, 0.926)], None, 36); lathe('burnt', [(0, -0.15), (0.051, -0.198)][::-1], None, 32)
                    for h in (-0.17, 0.33, 0.55, 0.9): lathe('olive', [(r - 0.0005, h - 0.012), (r + 0.004, h - 0.009), (r + 0.004, h + 0.009), (r - 0.0005, h + 0.012)], None, 48)
                    lathe('yellow', [(r + 0.0003, 0.8), (r + 0.001, 0.802), (r + 0.001, 0.826), (r + 0.0003, 0.828)], None, 48); lathe('brown', [(r + 0.0003, 0.02), (r + 0.001, 0.022), (r + 0.001, 0.046), (r + 0.0003, 0.048)], None, 48); [box('steel', (math.cos(a) * 0.046, math.sin(a) * 0.046, 0.921), (0.012, 0.006, 0.005), 0.001, rz(a)) for a in (0, 2.1, 4.2)]
                else: lathe('olive', [(0, -0.203), (r, -0.203), (r, 0.948), (0.05, 0.948), (0.046, 0.925), (0, 0.925)] if kit.Q == 0 else [(0, -0.203), (r, -0.203), (r, 0.948), (0, 0.948)], None, 48)
            if kit.Q == 2: box('olive', (x, y + 0.008, -0.372), (2 * (e + r) * 0.98, 2 * (e + r), 1.151))
            else: copies('tube', tube_, [along((x + a * e, y + b * e, 0), FWD) for a in (-1, 1) for b in (-1, 1)])
            if hi(): [rope('gear', [(1.76, 0.985, 0.0), (1.75, 1.0, 0.1), (x + a * e, y + e + 0.03, 0.17), (x + a * e, y + e + 0.045, 0.12)], 0.0055, 0.05, 3, 0.05) for a in (-1, 1)]

# ---- the wheels ------------------------------------------------------------------------------------------------------------
def wheel(R_, w, hub_):
    """a wheel about the origin, its axle along z, w wide: a ribbed tyre, a split hub with its bolts, on both sides"""
    h = w / 2
    if kit.Q in (1, 2): kit.lathe_as('rubber', L((), [(0, -h * 0.5), (hub_, -h * 0.75), (R_ * 0.86, -h), (R_, -h * 0.4), (R_, h * 0.4), (R_ * 0.86, h), (hub_, h * 0.75), (0, h * 0.5)], [(0, -h * 0.7), (R_, -h * 0.75), (R_, h * 0.75), (0, h * 0.7)]), None, L(0, 12, 8)); return
    T = [(hub_, -h * 0.72), (R_ * 0.72, -h * 0.98), (R_ * 0.86, -h), (R_ * 0.95, -h * 0.82), (R_ * 0.985, -h * 0.55), (R_, -h * 0.3), (R_, h * 0.3), (R_ * 0.985, h * 0.55), (R_ * 0.95, h * 0.82), (R_ * 0.86, h), (R_ * 0.72, h * 0.98), (hub_, h * 0.72)]
    if hi():
        T = [q for q in T if abs(q[1]) > h * 0.4]; k = len(T) // 2; G = []
        for c in (-0.24, 0.0, 0.24): G += [(R_, (c - 0.045) * w), (R_ - 0.007, (c - 0.03) * w), (R_ - 0.007, (c + 0.03) * w), (R_, (c + 0.045) * w)]   # the grooves round it
        T = T[:k] + G + T[k:]
    lathe('rubber', T, None, 64)
    for s in (-1, 1):
        with frame(rx(0) if s > 0 else rx(math.pi)):
            if hi(): lathe('gear', [(0, h * 0.5), (0.028, h * 0.5), (0.034, h * 0.5), (hub_ * 0.55, h * 0.42), (hub_ * 0.8, h * 0.52), (hub_ * 0.92, h * 0.74), (hub_ * 1.02, h * 0.8), (hub_ * 1.04, h * 0.66)][::-1], None, 44)
            else: kit.lathe_as('gear', [(hub_ * 1.02, h * 0.72), (hub_ * 0.92, h * 0.74), (hub_ * 0.75, h * 0.5), (0.032, h * 0.48), (0.028, h * 1.04), (0, h * 1.08)], None, 14)
            if hi():
                [bolt((math.cos(a) * hub_ * 0.68, math.sin(a) * hub_ * 0.68, h * 0.46), (0, 0, 1), 0.0062, 'steel') for a in [i / 8 * math.tau for i in range(8)]]; lathe('gear', [(0.03, h * 0.45), (0.03, h * 0.95), (0.024, h * 1.08), (0, h * 1.08)], None, 28); cyl('steel', (0, 0, h), (0, 0, h * 1.2), 0.011, None, 6, 0.002)
                ring('rubber', (0, 0, h * 0.93), (0, 0, 1), R_ * 0.79, 0.0035, 56, 8); [box('dark', (math.cos(a) * hub_ * 0.86, math.sin(a) * hub_ * 0.86, h * 0.62), (0.018, 0.012, 0.004), 0.001, rz(a)) for a in [(i + 0.5) / 8 * math.tau for i in range(8)]]
def gear():
    """the undercarriage: a braced leg and a wheel each side, twin wheels under the nose between the doors of their well"""
    for s in (-1, 1):
        with side(s):
            a, k, w = Vector((0.66, 0.93, 0.5)), Vector((0.925, 0.5, 0.585)), Vector((0.945, 0.24, 0.6)); d = (k - a).normalized()
            sweep('gear', [a, a.lerp(k, 0.96)], circ(0.05, 28)); sweep('steel', [a.lerp(k, 0.9), k + d * 0.02], circ(0.037, 24)); sweep('gear', fillet([k - d * 0.02, k + d * 0.07, w + Vector((0, 0.02, 0)), w - Vector((0, 0.03, 0))], 0.06), circ(0.042, 24)); cyl('steel', w - Vector((0.05, 0, 0)), w + Vector((0.1, 0, 0)), 0.03, None, 24, 0.004)
            if kit.Q == 2: rod('gear', a, k, 0.05, 3); rod('gear', k, (1.0, 0.24, 0.6), 0.045, 3)
            for p, q in (((0.67, 1.0, 1.1), (0.9, 0.52, 0.62)), ((0.58, 0.72, 0.1), (0.9, 0.47, 0.56))):   # its two braces
                p, q = Vector(p), Vector(q); sweep('gear', [p, q], circ(0.029, 20))
                if hi(): [lathe('gear', [(0.029, -0.012), (0.036, -0.01), (0.036, 0.01), (0.029, 0.012)], along(p.lerp(q, t), q - p), 24) for t in (0.3, 0.55, 0.8)]; ball('gear', q, 0.042, 20); cyl('steel', q - Vector((0.05, 0, 0)), q + Vector((0.045, 0, 0)), 0.014, None, 16, 0.002)
            with frame(at((1.08, 0.24, 0.6)) @ ry(math.pi / 2)): wheel(0.24, 0.2, 0.118)
            if hi():
                lathe('gear', [(0.05, -0.02), (0.057, -0.015), (0.057, 0.015), (0.05, 0.02)], along(a.lerp(k, 0.9), d), 28); lathe('rubber', [(0.05 - 0.008 * (i % 2), i * 0.008) for i in range(11)], along(a.lerp(k, 0.93), d), 28)
                f = (0, 0, 1); [prism('gear', [(x, y) for x, y in ((0.85, 0.56), (0.79, 0.44), (0.815, 0.425), (0.875, 0.545))], 'z', z - 0.006, z + 0.006, 0.003) for z in (0.56, 0.61)]; [prism('gear', [(x, y) for x, y in ((0.79, 0.445), (0.9, 0.3), (0.915, 0.315), (0.813, 0.45))], 'z', z - 0.006, z + 0.006, 0.003) for z in (0.572, 0.598)]; cyl('steel', (0.803, 0.44, 0.545), (0.803, 0.44, 0.625), 0.01, None, 14, 0.002)   # the scissor link
                rope('rubber', [(0.72, 0.84, 0.56), (0.83, 0.67, 0.625), (0.88, 0.52, 0.65), (0.925, 0.33, 0.655), (0.96, 0.27, 0.62)], 0.0065, 0.06, 3, 0.05); lathe('gear', [(0.09, 0), (0.09, 0.022), (0.082, 0.027), (0.05, 0.027)], along((0.985, 0.24, 0.6), (-1, 0, 0)), 36); [bolt((0.958, 0.24 + math.cos(t) * 0.068, 0.6 + math.sin(t) * 0.068), (-1, 0, 0), 0.006, 'steel', False) for t in [i / 8 * math.tau for i in range(8)]]
                for p, n in ((Vector((0.655, 0.94, 0.5)), None), (Vector((0.655, 1.0, 1.1)), None), (Vector((0.575, 0.72, 0.1)), None)): u = BODY.by(p.y, p.z); q, m = BODY(u, p.z), BODY.n(u, p.z); lathe('paint', [(0.092, -0.006), (0.09, 0.006), (0.066, 0.017), (0.056, 0.03)], along(q, m), 32); [bolt(along(q, m) @ Vector((math.cos(t) * 0.078, math.sin(t) * 0.078, 0.009)), m, 0.0062) for t in [i / 8 * math.tau for i in range(8)]]
    a, b, c = Vector((0, 0.95, -2.28)), Vector((0, 0.42, -2.373)), Vector((0, 0.2, -2.42)); d = (c - a).normalized()   # the nose's
    sweep('gear', [a, b], circ(0.05, 28)); sweep('steel', [b - d * 0.03, c + d * -0.05], circ(0.035, 24)); cyl('gear', c - d * 0.09, c + d * 0.035, 0.045, None, 24, 0.006); cyl('steel', c - Vector((0.17, 0, 0)), c + Vector((0.17, 0, 0)), 0.02, None, 20, 0.003); sweep('gear', [(0, 0.46, -2.35), (0, 0.9, -2.03)], circ(0.026, 20))
    if kit.Q in (1, 2): rod('gear', L(0, b, a), c, 0.045, 3)
    for s in (-1, 1):
        with side(s):
            with frame(at((0.1, 0.2, -2.42)) @ ry(math.pi / 2)): wheel(0.2, 0.115, 0.095)
            with stand(1): prism('paint', [(-2.66, 0.62), (-2.14, 0.6), (-2.16, 0.47), (-2.22, 0.435), (-2.58, 0.435), (-2.645, 0.475)], 'x', 0.185, 0.2, 0.004, 2, M=at((0.0, 0, 0)))   # the well's doors
            if hi(): [rivet((0.2, y, z), OUT, 0.0048) for z, y in ring_pts([(-2.635, 0.59), (-2.16, 0.575), (-2.175, 0.48), (-2.225, 0.455), (-2.575, 0.455), (-2.622, 0.485)], 0.045)]; [tube('gear', [(0.186, 0.5, z), (0.12, 0.58, z)], 0.008, 0.01, 10) for z in (-2.56, -2.24)]; hinge((0.198, 0.592, -2.5), (0.198, 0.588, -2.3), OUT, 0.008, 7)
    if hi():
        lathe('gear', [(0.05, -0.02), (0.058, -0.015), (0.058, 0.015), (0.05, 0.02)], along(b, d), 28); [prism('gear', [(z, y) for z, y in ((-2.43, 0.42), (-2.53, 0.33), (-2.51, 0.31), (-2.405, 0.395))], 'x', x - 0.005, x + 0.005, 0.002) for x in (-0.03, 0.03)]; [prism('gear', [(z, y) for z, y in ((-2.53, 0.33), (-2.44, 0.225), (-2.425, 0.24), (-2.505, 0.33))], 'x', x - 0.005, x + 0.005, 0.002) for x in (-0.018, 0.018)]; cyl('steel', (-0.04, 0.327, -2.518), (0.04, 0.327, -2.518), 0.008, None, 14, 0.001)
        with frame(along((0, 0.5, -2.415), (0, -0.12, -1))): lathe('gear', [(0.03, -0.05), (0.046, -0.03), (0.05, 0.02), (0.046, 0.024), (0.043, 0.016)], None, 32); lathe('lamp', [(0.044, 0.016), (0.025, 0.023), (0, 0.025)], None, 28)   # a taxi lamp on the leg

# ---- tail, belly --------------------------------------------------------------------------------------------------------------
def cover_top(z): return BODY(0, z).y
FIN = [((0, 2.2, 5.22), (0, 2.1, 6.1), 0.13), ((0, 3.08, 5.98), (0, 3.02, 6.8), 0.11), ((0, 4.03, 6.7), (0, 4.06, 6.835), 0.05)]
STAB = [((0, 1.95, 5.2), (0, 1.95, 5.8), 0.08), ((1.1, 1.95, 5.27), (1.1, 1.95, 5.86), 0.055)]
def tail():
    # the shaft's covers along the boom's back: flat-topped, each with its hinge and latches
    Z = [2.36, 3.02, 3.82, 4.62, 5.34] if hi() else [2.36, 5.34]; top = lambda z: min(1.0, max(0.3, (z - 2.2) / 0.32)); X_ = ((0.09, -0.05), (0.09, 0.034), (0.074, 0.052), (-0.074, 0.052), (-0.09, 0.034), (-0.09, -0.05))
    for z0, z1 in zip(Z, Z[1:]):
        g = 0.004 if hi() else 0; loft('paint', [(z, [(x, cover_top(z) + (h * top(z) if h > 0 else h)) for x, h in X_]) for z in np.linspace(z0 + g, z1 - g, 9 if hi() else (4, 3, 2)[kit.Q])], 0.004, 2, 25)
        if hi():
            for t in (0.12, 0.5, 0.88): z = z0 + (z1 - z0) * t; latch((0.0905, cover_top(z) + 0.012 * top(z), z), OUT, (0, -1, 0), 0.62); hinge((-0.0935, cover_top(z), z - 0.05), (-0.0935, cover_top(z), z + 0.05), (-1, 0, 0), 0.0055, 5)
            [rivet((w * 0.062, cover_top(z) + 0.052 * top(z), z), UP, 0.0045) for w in (-1, 1) for z in np.linspace(z0 + 0.03, z1 - 0.03, 16)]
    if not hi(): foil('paint', FIN, OUT)
    else:
        foil('paint', FIN, OUT, grow=-0.0035); B_ = [0.0, 0.17, 0.34, 0.5, 0.67, 0.84, 1.0]
        for a, b in zip(B_, B_[1:]):
            for c, d in ((0.0, 0.14), (0.14, 0.68), (0.68, 1.0)): foil('paint', FIN, OUT, a + 0.0016, b - 0.0016, 0, 24, True, c + (0.004 if c else 0), d - (0.004 if d < 1 else 0))
            for w in (1, -1): [rivet(*foil_at(FIN, OUT, u, c, w), 0.005) for u in (a + 0.012, b - 0.012) for c in np.linspace(0.18, 0.93, 13)]; [rivet(*foil_at(FIN, OUT, u, c, w), 0.005) for c in (0.17, 0.64, 0.72) for u in np.linspace(a + 0.02, b - 0.02, max(3, round((b - a) * 44)))]
        for z in (5.55, 5.85): [bolt((w * 0.052, 2.4 + (z - 5.3) * 0.02, z + e), (w, 0.1, 0), 0.0085) for w in (-1, 1) for e in (-0.03, 0.03)]
    for s in (-1, 1):
        with side(s):
            if not hi(): foil('paint', STAB, UP)
            else:   # the tailplane: it turns whole, about a pin in the boom
                foil('paint', STAB, UP, grow=-0.0035)
                for a, b in ((0.21, 0.48), (0.48, 0.75), (0.75, 1.0)):
                    for c, d in ((0.0, 0.62), (0.62, 1.0)): foil('paint', STAB, UP, a + 0.002, b - 0.002, 0, 26, True, c + (0.004 if c else 0), d - (0.004 if d < 1 else 0))
                    for w in (1, -1): [rivet(*foil_at(STAB, UP, u, c, w), 0.0048) for u in (a + 0.014, b - 0.014) for c in np.linspace(0.08, 0.92, 13)]; [rivet(*foil_at(STAB, UP, u, c, w), 0.0048) for c in (0.58, 0.66) for u in np.linspace(a + 0.03, b - 0.03, 8)]
                foil('paint', [((0.225, 1.95, 5.2), (0.225, 1.95, 5.82), 0.1), ((0.24, 1.95, 5.21), (0.24, 1.95, 5.81), 0.094)], UP); [bolt((0.241, 1.95, z), OUT, 0.007) for z in (5.36, 5.5)]; [tube('gear', [(x, 1.95, z), (x, 1.95, z + 0.09)], 0.0022, 0, 6) for x in (0.96, 1.07) for z in (5.84,)]   # its cuff; two static wicks
            # flares: a dispenser each side of the boom, on an arm out of it
            z = 4.6; u = BODY.by(2.12, z); M = lay((0.485, 2.12, z), (0, 0, -1), UP)
            prism('paint', [(4.46, 2.075), (4.46, 2.165), (4.74, 2.165), (4.74, 2.075)], 'x', 0.24, 0.46, 0.012, 3)
            with frame(M):
                box('paint', (0, 0, 0.0), (0.36, 0.19, 0.12), 0.012, None, None, 3)
                if hi():
                    prism('gear', rrect(0.33, 0.162, 0.012), 'z', 0.054, 0.064, 0.002, 1, [rrect(0.304, 0.136, 0.006)]); box('dark', (0, 0, 0.057), (0.306, 0.138, 0.004), 0)
                    for i in range(8): [(lathe('steel', [(0.0145, 0.056), (0.0145, 0.064), (0.0118, 0.064), (0.0118, 0.061)], at((-0.1295 + i * 0.037, -0.05 + j * 0.0335, 0)), 18), lathe('olive', [(0.0119, 0.061), (0, 0.061)], at((-0.1295 + i * 0.037, -0.05 + j * 0.0335, 0)), 14)) for j in range(4)]
                    [bolt((a * 0.172, b * 0.087, 0.06), (0, 0, 1), 0.0045, 'steel', False) for a in (-1, 1) for b in (-1, 1)]; [rivet((a, w * 0.095, b), (0, w, 0), 0.0045) for w in (-1, 1) for a in np.linspace(-0.15, 0.15, 7) for b in (-0.035, 0.03)]
    # below the boom: a strake with a bumper wheel in its fork; the gearbox, lamps, blade aerials
    with stand(): prism('paint', [(5.42, 1.98), (6.42, 2.0), (6.38, 1.66), (6.33, 1.615), (6.03, 1.6), (5.96, 1.64)], 'x', -0.032, 0.032, 0.012, 3)
    for w in (-1, 1):
        with stand(1): prism('gear', [(6.12, 1.68), (6.3, 1.68), (6.285, 1.5), (6.25, 1.47), (6.215, 1.5)], 'x', *sorted((w * 0.034, w * 0.046)), 0.003, 2)
    with frame(at((0, 1.5, 6.25)) @ ry(math.pi / 2)):
        if hi(): lathe('rubber', [(0.05, -0.024), (0.085, -0.03), (0.097, -0.024), (0.1, -0.01), (0.1, 0.01), (0.097, 0.024), (0.085, 0.03), (0.05, 0.024)], None, 44); [lathe('gear', [(0, 0), (0.03, 0), (0.048, -0.006), (0.056, 0.002)][::-1], at((0, 0, w * 0.022)) @ (rx(0) if w > 0 else rx(math.pi)), 28) for w in (-1, 1)]; cyl('steel', (0, 0, -0.055), (0, 0, 0.055), 0.012, None, 18, 0.002)
        else: lathe('rubber', [(0, -0.0345), (0.1, -0.03), (0.1, 0.03), (0, 0.0345)], None, 24)
    if kit.Q == 2: rod('paint', (-0.08, 3.0, 6.3), (0.19, 3.0, 6.3), 0.14, 5)
    else: lathe('paint', [(0, -0.085), (0.1, -0.08), (0.138, -0.055), (0.146, -0.01), (0.144, 0.08), (0.125, 0.12), (0.102, 0.15), (0.098, 0.185), (0.07, 0.19), (0, 0.19)], along((0, 3.0, 6.3), OUT), 56); cyl('steel', (0.18, 3.0, 6.3), (0.25, 3.0, 6.3), 0.036, None, 28, 0.003)
    for z in (3.0, 5.0): y = cover_top(z) + 0.045; foil('gear', [((0, y, z), (0, y, z + 0.3), 0.026), ((0, cover_top(z) + 0.36, z + 0.1), (0, cover_top(z) + 0.36, z + 0.23), 0.014)], OUT)
    if hi():
        [bolt((0.13, 3.0 + math.cos(a) * 0.122, 6.3 + math.sin(a) * 0.122), (0.75, math.cos(a) * 0.6, math.sin(a) * 0.6), 0.0065) for a in [i / 12 * math.tau for i in range(12)]]; [box('gear', (0, cover_top(z) + 0.056, z + 0.15), (0.06, 0.01, 0.34), 0.004) for z in (3.0, 5.0)]
        lathe('gear', [(0.034, -0.03), (0.034, 0.012), (0.028, 0.018)], along((0, 4.05, 6.775), UP), 28); lathe('redlens', [(0.027, 0.018), (0.027, 0.05), (0.019, 0.068), (0, 0.074)], along((0, 4.05, 6.775), UP), 26); lathe('gear', [(0.034, -0.016), (0.034, 0.002), (0.029, 0.006), (0.021, 0.006), (0.021, 0.0)], along((0, 2.15, 6.443), (0, 0, 1)), 28); lathe('lamp', [(0.022, 0.001), (0.019, 0.016), (0.009, 0.027), (0, 0.029)], along((0, 2.15, 6.443), (0, 0, 1)), 22)
    elif kit.Q == 0: kit.lathe_as('redlens', [(0.034, -0.03), (0.03, 0.05), (0, 0.074)], along((0, 4.05, 6.775), UP), 6)
def belly():
    for z, h, w in ((-0.3, 0.24, 0.28), (1.25, 0.2, 0.22)): y = BODY(1.0, z + w / 2).y; foil('gear', [((0, y + 0.02, z), (0, y + 0.02, z + w), 0.024), ((0, y - h, z + 0.09), (0, y - h, z + w - 0.04), 0.013)], OUT)
    if not hi(): return
    y = BODY(1.0, -1.0).y; lathe('gear', [(0.075, 0.03), (0.075, -0.012), (0.066, -0.02), (0.05, -0.02)][::-1], along((0, y, -1.0), UP), 32)   # the beacon's seat (the lamp is the game's)
    z = -1.7; p, n = BODY(1.0, z), BODY.n(1.0, z); X = along(p, n); lathe('gear', [(0.105, -0.02), (0.105, 0.014), (0.098, 0.022), (0.085, 0.022), (0.08, 0.008)], X, 44); lathe('lamp', [(0.082, 0.008), (0.05, 0.017), (0, 0.021)], X, 40); [bolt(X @ Vector((math.cos(a) * 0.092, math.sin(a) * 0.092, 0.02)), n, 0.0042, 'steel', False) for a in [i / 8 * math.tau for i in range(8)]]
    for z0, z1 in ((0.45, 1.0), (-0.86, -0.5)): BODY.patch('paint', z0, z1, 0.92, 1.08, 0.012, 0, 0.018, 0.004, 0.04, 0.03); BODY.rivets(z0, z1, 0.92, 1.08, 0.018, 0.04, out=0.012)
    for w in (-1, 1): tube('gear', [BODY(w * 0.86, -0.9), BODY(w * 0.86, -0.9, 0.055), BODY(w * 0.86, -0.3, 0.055), BODY(w * 0.86, -0.3)], 0.0085, 0.04, 12)   # towel-rail aerials
    for x, z in ((0.12, 1.36), (-0.16, 1.44), (0.2, 1.52)): p = BODY(1 - x, z) if x > 0 else BODY(-1 - x, z); tube('gear', [p + Vector((0, 0.01, 0)), p + Vector((0, -0.05, 0)), p + Vector((0, -0.075, 0.04))], 0.008, 0.03, 10)   # drains
def marks():
    for w in (-1, 1):
        decal(BODY, '52', w, 2.1, 5.0, 0.22); decal(BODY, 'DANGER', w, 2.2, 5.9, 0.08, 'red'); decal(BODY, '', w, 2.1, 5.9, 0, 'red', poly=[(-0.14, -0.012), (0.06, -0.012), (0.06, -0.035), (0.14, 0.0), (0.06, 0.035), (0.06, 0.012), (-0.14, 0.012)] if w < 0 else [(0.14, -0.012), (0.14, 0.012), (-0.06, 0.012), (-0.06, 0.035), (-0.14, 0.0), (-0.06, -0.035), (-0.06, -0.012)])
        decal(BODY, '52', w, 1.31, -1.94, 0.2, out=0.0162); decal(BODY, 'RESCUE', w, 1.58, -1.5, 0.05, 'yellow', out=0.0162); decal(BODY, 'NO STEP', w, 0.86, -0.52, 0.04); decal(BODY, 'FUEL', w, 2.02, 1.12, 0.045); decal(BODY, 'GROUND HERE', w, 1.03, 1.05, 0.03); decal(BODY, 'BATTERY', w, 1.44, -1.15, 0.032)
        with frame(lay((w * 0.8959, 1.607, 0.16), (0, 0, -w), UP)): text('yellow', 'EMERGENCY EXIT', at((0, 0, 0)), 0.045); text('stencil', 'PULL HANDLE TO OPEN', at((0, -0.043, 0)), 0.027)
        with frame(lay((w * 1.8351, 1.1, -0.45), (0, 0, -w), UP)): text('red', 'ARMED', at((0, 0, 0)), 0.045)

# ---- the game's levels: what isn't made by the same calls as the original ------------------------------------------------------
MARKS = [(-2.09, -1.79, 1.2, 1.42), (4.84, 5.16, 1.98, 2.22), (5.72, 6.08, 2.05, 2.25), (-1.65, -1.35, 1.54, 1.62), (-1.29, -1.01, 1.415, 1.465), (1.03, 1.21, 1.99, 2.05)]   # the lettering on the skin
def skin_low():
    # (the near one's lines are where the skin bends: it lies within 9 mm of the original's)
    zs = L((-3.7, -3.675, -3.6, -3.48, -3.365, -3.25, -3.02, -2.86, -2.7, -2.55, -2.4, -2.225, -2.05, -1.885, -1.72, -1.35, -1.0, -0.8, -0.7, -0.6, -0.5, -0.4, -0.2, 0.1, 0.4, 0.7, 1.0, 1.043, 1.087, 1.131, 1.175, 1.263, 1.35, 1.438, 1.525, 1.612, 1.7, 1.775, 1.85, 1.925, 2.0, 2.15, 2.3, 2.45, 2.6, 2.9, 3.2, 3.9, 4.6, 5.3, 5.9, 6.3, 6.4, 6.445),
           (-3.7, -3.6, -3.42, -3.1, -2.7, -2.2, -1.7, -1.2, -0.6, 0.2, 1.0, 1.3, 1.6, 2.0, 2.5, 3.2, 4.6, 5.3, 6.3, 6.445), (-3.7, -3.42, -2.8, -1.9, -0.8, 1.0, 1.7, 2.5, 3.8, 6.3, 6.445))
    us = L((0, 0.1, 0.135, 0.17, 0.22, 0.27, 0.33, 0.41, 0.5, 0.59, 0.67, 0.73, 0.78, 0.83, 0.865, 0.9, 1), (0, 0.15, 0.24, 0.34, 0.5, 0.66, 0.76, 0.86, 1), (0, 0.2, 0.33, 0.67, 0.8, 1))
    for s in (-1, 1):
        with side(s):
            BODY.low('paint', zs, us, marks=L(MARKS, MARKS[:2], ()))
            DECK.low('paint', L((-0.5, -0.42, -0.335, -0.25, -0.125, 0.0, 0.5, 0.588, 0.675, 0.762, 0.85, 1.2, 1.5, 1.6, 1.7, 1.74), (-0.5, -0.4, -0.2, 0.5, 0.9, 1.3, 1.74), (-0.5, -0.2, 0.7, 1.74)), L((0, 0.12, 0.2, 0.28, 0.36, 0.43, 0.5, 0.625, 0.75, 1), (0, 0.2, 0.34, 0.5, 1), (0, 0.28, 1)))
            NAC.low('paint', L((-0.84, -0.7, -0.6, -0.5, 0.2, 0.9, 1.0, 1.1, 1.3, 1.45, 1.6, 1.75, 1.9, 2.02, 2.09, 2.112), (-0.84, -0.6, 0.9, 1.3, 1.7, 2.0, 2.112), (-0.84, -0.5, 1.0, 1.6, 2.112)),
                    L((0, 0.065, 0.13, 0.19, 0.25, 0.31, 0.37, 0.435, 0.5, 0.565, 0.63, 0.69, 0.75, 0.81, 0.87, 0.935), (0, 0.14, 0.25, 0.36, 0.5, 0.64, 0.75, 0.86), (0, 0.17, 0.33, 0.5, 0.67, 0.83)) + (1,), True, ends=(0, 1))
def cabin_low():
    o = L(0.02, 0.022, 0.03); disc = lambda X: kit.lathe_as('pane', [(0.166, L(0.006, 0.018, o)), (0, L(0.018, 0.026, o))], X, L(20, 10, 6))
    for s in (-1, 1):
        with side(s):
            X = [along(BODY(u, z), BODY.n(u, z)) for z in (-0.5, 1.1) for u in (BODY.by(1.85, z),)]; [disc(x) for x in X]
            z0, z1, y0, y1 = -0.2, 0.76, 1.1, 2.1; zc, w = (z0 + z1) / 2, z1 - z0
            if kit.Q < 2: [lathe('paint', [(0.2, -0.05), (0.198, 0.02), (0.166, 0.02), (0.165, 0.005)], x, 56) for x in X]
            prism('paint', rrect(w + 0.16, y1 - y0 + 0.16, 0.12, zc, (y0 + y1) / 2, L(3, 1, 1)), 'x', 0.72, 0.878)
            for a, b in L(((1.503, y1), (y0, 1.497)), ((y0, y1),), ()):   # the leaves: the upper has a place of its own on the sheet for what's written on it
                with own() if b == y1 else stand(): prism('paint', rrect(w, b - a, 0.06, zc, (a + b) / 2, L(2, 1, 1)), 'x', 0.8, 0.8955)
            x = along((L(0.8955, 0.8955, 0.878), 1.85, zc), OUT); disc(x)
            if kit.Q < 2: lathe('paint', [(0.2, -0.05), (0.198, 0.02), (0.166, 0.02), (0.165, 0.005)], x, 56)
            if kit.Q == 0:
                handle((0.8955, 1.55, -0.1), (0.8955, 1.55, 0.06), OUT, 0.036, 0.008, 'gear'); [rod('gear', (0.7, 0.87, z), (0.86, 0.755, z), 0.012, 4) for z in (-0.13, 0.17)]
            x0 = L(0.8, BODY(BODY.by(0.775, 0.02), 0.02).x - 0.04, 0)
            with stand(1): box('grip', ((1.0 + x0) / 2, 0.775, 0.02), (1.0 - x0, 0.022, 0.42))
def canopies_low():
    for d, zh in ((GUNNER, -2.56), (PILOT, -1.5)):
        n, m = L((14, 14), (9, 8), (6, 6)); Z = d.zs(n); S_ = [min(1.0, d.sill(z) + 0.012) for z in Z]; v = [d._p(u * (2 * j / m - 1), z)[:] for z, u in zip(Z, S_) for j in range(m + 1)]
        tri(v, [(i * (m + 1) + j, i * (m + 1) + j + 1, (i + 1) * (m + 1) + j + 1, (i + 1) * (m + 1) + j) for i in range(1, n - 1) for j in range(m)], (0, 1, 0), 'pane'); [tri(v, [(i * (m + 1) + j, i * (m + 1) + j + 1, (i + 1) * (m + 1) + j + 1, (i + 1) * (m + 1) + j) for j in range(m)], (0, 1, 0.01), 'pane') for i in (0, n - 1)]
        us = d.sill(zh); U = np.linspace(-us, us, L(17, 9, 7)); ribbon('paint', [d(u, zh) for u in U], [d.n(u, zh) for u in U], 0.058, L(0.0165, 0.024, 0.04)); P = [d(0, z) for z in np.linspace(d.zf + 0.004, d.zr - 0.004, L(17, 9, 7))]; ribbon('paint', P, [d.nor(p) for p in P], 0.044, L(0.0145, 0.022, 0.038))
        if kit.Q == 2: continue
        # the frame at its foot, a half each side
        F = d.foot(); F = resample(F, L(0.1, 0.17)); T_ = [(F[min(i + 1, len(F) - 1)] - F[max(i - 1, 0)]).normalized() for i in range(len(F))]; T_[0], T_[-1] = Vector((1, 0, 0)), Vector((-1, 0, 0)); N = [d.nor(p) for p in F]
        inn = [d.on(p + (lambda x: x if d.out(p + x * 0.05) > d.out(p - x * 0.05) else -x)(n_.cross(t)) * FOOT) for p, t, n_ in zip(F, T_, N)]; rows = L([(-0.12, -0.012), (0.0, 0.0115), (1.0, 0.0115), (1.0, -0.006)], [(-0.05, -0.01), (0.0, 0.017), (1.0, 0.017)]); r = len(rows)
        for s in (-1, 1):
            with side(s):
                v = [(p.lerp(q, a) + n_ * h)[:] for p, q, n_ in zip(F, inn, N) for a, h in rows]; f = [(i * r + j, i * r + j + 1, (i + 1) * r + j + 1, (i + 1) * r + j) for i in range(len(F) - 1) for j in range(r - 1)]; k = (len(F) // 2) * (r - 1) + 1
                a_, b_, c_ = (Vector(v[g]) for g in f[k][:3]); put('paint', v, f if (b_ - a_).cross(c_ - a_).dot(N[len(F) // 2]) > 0 else [g[::-1] for g in f])
                if kit.Q == 0:   # the lever's hold and the little sliding pane's frame
                    z = zh - 0.12; u = d.sill(z) - (FOOT + 0.012) / d.round(z); handle(d(u - 0.06, z), d(u - 0.06, z - 0.13), (d.n(u - 0.06, z) + d.n(u - 0.06, z - 0.13)).normalized(), 0.036, 0.0075, 'gear')
                    a, b, z0, z1 = 0.34 * us / 0.6, 0.62 * us / 0.6, zh + 0.09, zh + 0.33; e, g = 0.02 / d.round(zh), 0.02; O = [(a, z0), (b, z0), (b, z1), (a, z1)]; I = [(a + e, z0 + g), (b - e, z0 + g), (b - e, z1 - g), (a + e, z1 - g)]; o = [d(u, z, 0.012)[:] for u, z in O + I]; tri(o, [(i, (i + 1) % 4, (i + 1) % 4 + 4, i + 4) for i in range(4)], d.n((a + b) / 2, (z0 + z1) / 2), 'paint')
    if kit.Q == 0:   # the gunner's wiper, the pilot's hand rails
        g = lambda u, z, h: GUNNER(u, z) + GUNNER.n(u, z) * h; rod('gear', g(0.2, -3.045, -0.02), g(0.225, -2.945, 0.026), 0.0075, 4); rod('gear', g(0.225, -2.945, 0.026), g(0.2535, -2.805, 0.018), 0.0075, 4); rod('gear', g(0.198, -3.0, 0.014), g(0.235, -2.87, 0.018), 0.009, 4); rod('gear', g(0.235, -2.87, 0.018), g(0.272, -2.74, 0.014), 0.009, 4)
        for s in (-1, 1):
            with side(s):
                Q = [BODY(BODY.by(1.76 + 0.09 * t, z), z) for t, z in ((0, -1.86), (0.5, -1.55), (1, -1.24))]; N = [BODY.n(BODY.by(p.y, p.z), p.z) for p in Q]; W = [Q[0] - N[0] * 0.01, Q[0].lerp(Q[1], 0.25) + N[0] * 0.045, Q[1] + N[1] * 0.045, Q[1].lerp(Q[2], 0.75) + N[2] * 0.045, Q[2] - N[2] * 0.01]; [rod('gear', p, q, 0.0095, 4) for p, q in zip(W, W[1:])]; rod('gear', Q[1] - N[1] * 0.01, Q[1] + N[1] * 0.045, 0.009, 4)
def nose_low():
    a, b = Vector((0.18, 1.2, -3.44)), Vector((0.2, 1.2, -4.6)); d = (b - a).normalized(); at_ = lambda z: a.lerp(b, (a.z - z) / (a.z - b.z))
    kit.lathe_as('paint', L([(0.062, 0.0), (0.042, 0.075), (0.032, 0.135), (0, 0.14)], [(0.06, 0.0), (0.03, 0.14), (0, 0.14)], [(0.055, 0.0), (0.02, 0.18)]), along(a, d), L(12, 6, 4)); kit.lathe_as('gear', [(L(0.021, 0.022, 0.026), 0.06), (L(0.0105, 0.012, 0.016), 1.169), (0, 1.17)], along(a, d), L(6, 4, 3))
    if kit.Q < 2:
        for z, w in ((-4.0, 0.16), (-4.25, 0.16)):
            for q in (0, math.pi / 2):
                with frame(at(at_(z), rz(q))): P = [(-w / 2, -0.012), (-w / 2, 0.024), (0, 0.036), (w / 2, 0.024), (w / 2, -0.012), (0, -0.026)]; o = L(0.0028, 0.004); [tri([(x, e * o, h) for x, h in P], [tuple(range(6))], (0, e, 0), 'gear') for e in (-1, 1)]
    for z in L((-3.72, -4.0, -4.25, -4.44), (), ()): kit.lathe_as('gear', [(0.012, -0.02), (0.025 - (-3.72 - z) * 0.008, -0.017), (0.025 - (-3.72 - z) * 0.008, 0.017), (0.012, 0.02)], along(at_(z), d), 6)
    with frame(at((-0.372, 0.925, 0))):   # the sight's pod
        k = L(3, 1, 1); st = [(-3.49, rrect(0.225, 0.25, 0.055, k=k)), (-3.12, rrect(0.225, 0.25, 0.055, k=k)), (-2.98, rrect(0.2, 0.22, 0.05, 0.02, 0.01, k)), (-2.76, rrect(0.09, 0.1, 0.03, 0.07, 0.05, k))]; loft('paint', st if kit.Q < 2 else [st[0], st[1], st[3]])
        with stand(0): prism('paint', rrect(0.2, 0.05, 0.012, 0, 0.09, 1), 'z', -3.51, -3.48)
    for s in (-1, 1):
        with side(s): z = -2.88; u = BODY.by(1.24, z); p, n = BODY(u, z), BODY.n(u, z); kit.lathe_as('gear', L([(1.0, -0.03), (1.0, 0.004), (0.84, 0.014), (0.62, 0.055), (0.34, 0.071), (0, 0.076)], [(1.0, -0.03), (0.86, 0.012), (0.55, 0.062), (0, 0.076)], [(0.95, -0.04), (0.5, 0.065), (0, 0.076)]), lay(p, (0, 0, -1), UP) @ Matrix.Diagonal((0.15, 0.1, 1, 1)), L(18, 9, 5))
    collar()
def engines_low():
    for s in (-1, 1):
        with side(s):
            with frame(along((0.46, 2.62, -0.86), FWD)):   # the intake: its lip, how far one sees in; the dome ahead of it
                n = L(26, 14, 9); kit.lathe_as('steel', L([(0.292, -0.03), (0.322, 0.016), (0.335, 0.055), (0.318, 0.095), (0.288, 0.105), (0.258, 0.086), (0.247, 0.03), (0.244, -0.098)], [(0.292, -0.03), (0.335, 0.055), (0.288, 0.105), (0.246, 0.03), (0.244, -0.098)], [(0.29, -0.03), (0.335, 0.055), (0.28, 0.105), (0.24, -0.02)]), None, n); h = L(-0.0975, -0.0975, -0.019); kit.lathe_as('dark', [(0.2445 if kit.Q < 2 else 0.24, h), (0, h)], None, n)
                kit.lathe_as('gear', L([(0, 0.055), (0.17, 0.076), (0.203, 0.118)], [(0, 0.055), (0.2, 0.1)], [(0.12, 0.0), (0.2, 0.1)]) + [(math.cos(t) * 0.203, 0.125 + math.sin(t) * 0.215) for t in L((0.3, 0.6, 0.9, 1.2), (0.45, 0.95), (0.7,))] + [(0, 0.342)], None, L(20, 11, 7))
                if kit.Q < 2: kit.lathe_as('gear', [(0.075, -0.0975), (0.075, 0.06)], None, L(10, 5))
            z, y = MIX   # the exhaust: its pipe, the mixing box, slats in its mouth
            a, b = Vector((0.7, 2.62, 0.985)), Vector((0.915, y + 0.005, z - 0.035))
            if kit.Q < 2: kit.lathe_as('burnt', [(0.165, 0), (0.165, (b - a).length)], along(a, b - a), L(22, 10))
            if kit.Q == 0: kit.lathe_as('gear', [(0.166, -0.03), (0.186, -0.027), (0.186, 0.004), (0.165, 0.006)], along((0.79, 2.62, 1.008), (0.18, 0, 0.06)), 22)
            S_ = lambda w, h, r, x: [(x, b, a) for a, b in rrect(w, h, r, z, y, L(3, 1, 1))]
            if kit.Q == 0:
                rings('paint', [S_(0.02, 0.02, 0.004, 0.9), S_(0.6, 0.46, 0.05, 0.9)], (-1, 0, 0)); rings('paint', [S_(0.6, 0.46, 0.05, 0.9), S_(0.602, 0.462, 0.05, 1.062)], (0, 1, 0)); rings('gear', [S_(0.602, 0.462, 0.05, 1.062), S_(0.506, 0.366, 0.02, 1.062)], OUT); rings('burnt', [S_(0.506, 0.366, 0.02, 1.062), S_(0.506, 0.366, 0.02, 1.0)], (0, -1, 0)); rings('burnt', [S_(0.506, 0.366, 0.02, 1.0), S_(0.02, 0.02, 0.004, 1.0)], OUT)
                with stand(0): copies('slat', lambda: box('burnt', (0, 0, 0), (0.062, 0.0055, 0.51), 0, rz(0.62)), [at((1.03, y - 0.155 + i * 0.062, z)) for i in range(6)]); copies('bar', lambda: box('burnt', (0, 0, 0), (0.05, 0.37, 0.006)), [at((1.028, y, z + e)) for e in (-0.128, 0.128)])
            else: prism('paint', rrect(0.6, 0.46, 0.05, z, y, 1), 'x', L(0.9, 0.9, 0.74), 1.062)
            if kit.Q == 0:
                tube('gear', [NAC(0.6, -0.8, -0.02), NAC(0.6, -0.78, 0.035), NAC(0.6, -0.58, 0.035), NAC(0.6, -0.54, 0.03)], 0.021, 0.05, 20); rod('gear', NAC(0.34, 1.52, -0.03), NAC(0.34, 1.52, 0.03) + Vector((0, 0, 0.05)), 0.034, 7)
                [handle(p - n * 0.006 + Vector((0, 0, -0.07)), p - n * 0.006 + Vector((0, 0, 0.07)), n, 0.044, 0.0078, 'paint') for u, z in ((0.31, -0.02), (0.31, 0.52)) for p, n in ((NAC(u, z), NAC.n(u, z)),)]

def parts():
    with joint('body'):
        if hi(): fuselage(); cabin(); canopies(); nose(); engines(); marks()
        else: skin_low(); cabin_low(); canopies_low(); nose_low(); engines_low()
        mast(); wings(); gear(); tail(); belly()
    gun(); hub(); blade(); trotor()
def build(): parts(); return kit.finish()

# ---- its paint and its pictures ------------------------------------------------------------------------------------------------
LIFT = dict(body=0.0, hub=3.32, blade=3.32, trotor=3.0, gun=0.8)
def soot(t):   # behind the exhausts, out at the sides
    x, y, z = t.xyz(t.pos()); q = t.mul(t.mul(t.step(y, -1.2, -1.7), t.step(y, -4.6, -2.2)), t.mul(t.step(z, 1.9, 2.3), t.step(t.noise(2.2, 5, 0.65, t.pos((1, 0.25, 1))), 0.3, 0.72))); return t.mul(q, 0.62)
def dress(P, give=None): wear(P, give, LIFT, soot)
def assemble(by, B, turn=0.42, aim=-0.12): mount(by, B, (HUB, TAIL, GUN, BLADES), turn, aim)

if __name__ == '__main__': save(build)
