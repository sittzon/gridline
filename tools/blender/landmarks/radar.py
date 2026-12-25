"""The desert's radar station at full detail and as the game's levels: the radome on its concrete tower, the search radar's mast
and the head that turns on it, an aerial. The game's fixed points (shared/map.js buildRadar; drawRadar in public/js/main.js): the
tower 5.2 m square and 11.0 high, its deck's top at 11.4, the dome's radius 4.6 and its middle 3.91 over the deck (the beacon the
game draws stands on its top, 19.91 up); the mast on a plinth 0.8 high, its top 7.0 up, where the head turns about the upright
axis; an aerial 10 m tall, stretched to its own height, its guys' anchors 4 m out. All origins on the ground, the head's on its mast's top."""
import math, sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from works import *
import works, kit

JOINTS = {'tower': (0, 0, 0), 'mast': (0, 0, 0), 'head': (0, 7.0, 0), 'aerial': (0, 0, 0)}
SETS = [{'tower': (0, 0, 0)}, {'mast': (0, 0, 0), 'head': (0, 7.0, 0)}, {'aerial': (0, 0, 0)}]
LIT, MAIN = {'lamp': 'lamps'}, ('tower', 'aerial')
SETTLE, ROUND, CAPS = (0.02, 0.05, 0.16), 1.0, 0.0
DENS = {'tower': 1.0, 'mast': 1.1, 'head': 1.3, 'aerial': 0.9, 'gel': 0.95, 'under': 0.12, 'dark': 0.4}
STEELS = ('slate', 'grey_', 'pale', 'white_', 'red_', 'yellow', 'coal')

A, YT, DK = 2.6, 11.0, 11.4   # half the shaft's width, its top, the deck's top
RD, YD = 4.6, 11.4 + 0.85 * 4.6   # the dome: its radius, its middle
RG = 4.2   # the gallery round its foot
def stick(mat, a, b, r, n=4): a, b = Vector(a), Vector(b); l = (b - a).length; kit.lathe_as(mat, [(0, 0), (r, 0), (r, l), (0, l)], along(a, b - a), n)
def band(mat, out, inn, y0, y1, b=0.006, c=0.012):
    """half of a course running round the shaft, mitred at its corner: four faces of it, mirrored, go all the way round"""
    prism(mat, [(0, inn), (0, out), (out - c, out), (out - c * 0.5, out - c * 0.5), (inn, inn)] if hi() else [(0, inn), (0, out), (out, out), (inn, inn)], 'y', y0, y1, b if hi() else 0.0)
def ladder(y0, y1, pitch=0.29, w=0.25, m='galv'):
    """up the z = 0 plane, its climber at +z"""
    for s in (-1, 1): solid(m, (s * w, (y0 + y1) / 2, 0), (0.014 if hi() else 0.03, y1 - y0, 0.055), ('y-',)) if near() else None
    if near():
        n = int((y1 - y0 - 0.2) / pitch)
        for i in range(n): y = y0 + 0.3 + i * pitch; pipe(m, (-w, y, 0), (w, y, 0), 0.0135, 12) if hi() else stick(m, (-w, y, 0), (w, y, 0), 0.016, 3)
    elif kit.Q == 1: [solid(m, (s * w, (y0 + y1) / 2, 0), (0.045, y1 - y0, 0.05), ('y-', 'y+')) for s in (-1, 1)]

# ---- the tower ----------------------------------------------------------------------------------------------------------------------
COURSES = (3.4, 7.2)
def half():
    """half of one of the shaft's four faces (x > 0, looking +z), the gallery's brackets over it"""
    P0 = 2.175   # where the corner's pier begins
    if hi():
        box('under', (A / 2, -1.6, A - 0.2), (A, 2.4, 0.4), 0.0); faces('mortar', [(0, -0.5, A - 0.007), (P0 + 0.05, -0.5, A - 0.007), (P0 + 0.05, YT, A - 0.007), (0, YT, A - 0.007)], [(0, 1, 2, 3)], lambda _: AFT)
        ys = [-0.5, 0.92, 2.1, 3.29, 3.51, 4.74, 5.94, 7.09, 7.31, 8.4, 9.5, 10.55]
        for y0, y1 in zip(ys, ys[1:]):   # as it was cast: a lift at a time, two shuttering panels to a lift, the ties' holes filled
            if y1 - y0 < 0.3: continue
            for x0, x1 in ((-0.0, 1.09), (1.09, P0 + 0.02)):
                o = R.uniform(-0.0016, 0.0016); box('conc', ((x0 + x1) / 2, (y0 + y1) / 2, A - 0.05 + o), (x1 - x0 - 0.007, y1 - y0 - 0.007, 0.1), 0.0035, None, None, 1)
                for a in (0.24, 0.85):
                    for b in (0.26, y1 - y0 - 0.26): lathe('mortar', [(0.026, 0.0), (0.025, 0.0012), (0.014, 0.0022), (0, 0.0022)], along((x0 + a if x0 > 0.5 else x0 + a - 0.0, y0 + b, A + o), AFT), 18)
    else:
        g = L(-0.5, -0.5, -3.0); faces('conc', [(0, g, A), (P0, g, A), (P0, YT - 0.4, A), (0, YT - 0.4, A)], [(0, 1, 2, 3)], lambda _: AFT)
        if kit.Q != 2: faces('under', [(0, -3.0, A + 0.02), (A + 0.02, -3.0, A + 0.02), (A + 0.02, -0.4, A + 0.02), (0, -0.4, A + 0.02)], [(0, 1, 2, 3)], lambda _: AFT)
    # the corner's pier
    c, O = 0.025, A + 0.125; pier = [(P0, A - 0.05), (P0, O), (O - c, O), (O - c / 2, O - c / 2), (A - 0.05, A - 0.05)] if hi() else [(P0, A - 0.02), (P0, O), (O, O), (A - 0.02, A - 0.02)]
    if hi(): [prism('conc', pier, 'y', y0 + 0.003, y1 - 0.003, 0.003) for y0, y1 in zip((-0.5, 0.92, 2.1, 3.3, 4.74, 5.94, 7.1, 8.4, 9.5), (0.92, 2.1, 3.3, 4.74, 5.94, 7.1, 8.4, 9.5, 10.6))]
    else: prism('conc', pier, 'y', L(-0.5, -0.5, -3.0), YT - 0.4, 0.0)
    # the courses, the cornice under the deck
    for y in COURSES:
        if hi(): prism('conc', [(0, A - 0.1), (0, A + 0.15), (A + 0.15 - 0.01, A + 0.15), (A + 0.145, A + 0.145), (A - 0.1, A - 0.1)], 'y', y - 0.11, y + 0.11, 0.012)
        elif kit.Q != 2: band('conc', A + 0.15, A - 0.02, y - 0.11, y + 0.11)
    band('conc', A + 0.2, A - 0.1, YT - 0.5, YT, 0.012)
    # the brackets that carry the gallery
    for x in (0.68, 1.98):
        ze = math.sqrt((RG - 0.05) ** 2 - x * x); rhs('slate', (x, YT + 0.12, A), (x, YT + 0.12, ze), 0.08, 0.14, UP) if kit.Q != 2 else None
        a, b = Vector((x, YT - 1.35, A + 0.03)), Vector((x, YT + 0.05, ze - 0.22))
        if kit.Q != 2: rhs('slate', a, b, 0.07, 0.07, UP)
        if hi():
            box('slate', (x, YT - 1.35, A + 0.012), (0.2, 0.34, 0.02), 0.004); [nut((x + s * 0.07, YT - 1.35 + q * 0.125, A + 0.022), AFT, 0.014, 'galv') for s in (-1, 1) for q in (-1, 1)]
            prism('slate', [(ze - 0.42, YT + 0.05), (ze - 0.05, YT + 0.05), (ze - 0.14, YT - 0.1), (ze - 0.36, YT - 0.16)], 'x', x - 0.007, x + 0.007, 0.002); weld([a.lerp(b, k) + Vector((0.036, 0.037, 0)) for k in (0.0, 0.03, 0.06)], 0.006, 'slate')
def gallery():   # a sixteenth of it: sixteen straight sides, a post at each corner
    a = math.pi / 16; n = 1; edge = lambda t: math.cos(a) / math.cos(t)   # (how far in the straight side lies)
    if hi():
        arc('dark', [(RG, DK - 0.028), (2.7, DK - 0.028)], -a, a, n); arc('slate', [(2.7, DK - 0.05), (RG, DK - 0.05)], -a, a, n)
        for i in range(30): t = -a + 2 * a * (i + 0.5) / 30; e_ = RG * edge(t) - 0.03; box('slate', (math.sin(t) * (e_ + 2.86) / 2, DK - 0.014, math.cos(t) * (e_ + 2.86) / 2), (0.006, 0.028, e_ - 2.86), 0.0, ry(t))
        for i in range(12): r = 2.94 + 0.105 * i; arc('slate', [(r - 0.004, DK - 0.004), (r + 0.004, DK - 0.004)][::-1], -a, a, n)
        arc('slate', [(RG - 0.05, DK - 0.23), (RG, DK - 0.23), (RG, DK - 0.222), (RG - 0.008, DK - 0.222), (RG - 0.008, DK - 0.008), (RG, DK - 0.008), (RG, DK + 0.0), (RG - 0.05, DK + 0.0)], -a, a, n, True)
        arc('slate', [(RG - 0.045, DK), (RG - 0.035, DK), (RG - 0.035, DK + 0.12), (RG - 0.045, DK + 0.12)], -a, a, n, True)
    else:
        arc('slate', [(2.8, DK - 0.05), (RG, L(DK - 0.23, DK - 0.23, DK - 0.23)), (RG, L(DK + 0.12, DK + 0.12, DK)), (2.8, DK)], -a, a, n)
        if kit.Q != 2: pass
    r = RG - 0.05; p = (math.sin(a) * r, math.cos(a) * r)
    if kit.Q != 2:
        for h, w in ((1.05, 0.024), (0.55, 0.019)):
            if hi(): cyl('slate', (-p[0], DK + h, p[1]), (p[0], DK + h, p[1]), w, None, 14)
            else: stick('slate', (math.sin(-a) * r, DK + h, math.cos(a) * r), (math.sin(a) * r, DK + h, math.cos(a) * r), w * L(1.0, 1.4, 1), L(4, 3, 3)) if h > 1 or kit.Q == 0 else None
        (pipe('slate', (p[0], DK, p[1]), (p[0], DK + 1.05, p[1]), 0.023, 14) if hi() else stick('slate', (p[0], DK + 0.1, p[1]), (p[0], DK + 1.05, p[1]), L(0.023, 0.03, 0), L(4, 3, 3)))
        if hi():
            ball('slate', (p[0], DK + 1.05, p[1]), 0.026, 14)
            with frame(ry(a)): box('slate', (0, DK + 0.05, r + 0.0), (0.09, 0.1, 0.06), 0.004); [bolt((s * 0.028, DK + 0.05, r + 0.03), AFT, 0.008, 'galv') for s in (-1, 1)]
            [bolt((math.sin(t) * RG * edge(t), DK - 0.115, math.cos(t) * RG * edge(t)), AFT, 0.012, 'galv') for t in (-a * 0.85, a * 0.85)]
    # the ring the dome is bolted down on
    if hi():
        arc('slate', [(3.06, DK), (3.06, DK + 0.02), (2.99, DK + 0.022), (2.99, DK + 0.3), (3.05, DK + 0.302), (3.05, DK + 0.32), (2.86, DK + 0.335)], -a, a, n)
        for t in (-a * 0.5, a * 0.5): nut((math.sin(t) * 3.025, DK + 0.02, math.cos(t) * 3.025), UP, 0.014, 'galv'); box('slate', (math.sin(t * 2) * 3.02, DK + 0.16, math.cos(t * 2) * 3.02), (0.012, 0.28, 0.05), 0.002, ry(t * 2)) if t > 0 else None
    elif kit.Q != 2: arc('slate', [(3.02, DK - 0.01), (3.02, DK + 0.32), (2.85, DK + 0.335)], -a, a, n)
_g = (1 + math.sqrt(5)) / 2
ICO = [Vector(p).normalized() for p in ((-1, _g, 0), (1, _g, 0), (-1, -_g, 0), (1, -_g, 0), (0, -1, _g), (0, 1, _g), (0, -1, -_g), (0, 1, -_g), (_g, 0, -1), (_g, 0, 1), (-_g, 0, -1), (-_g, 0, 1))]
IF = [(0, 11, 5), (0, 5, 1), (0, 1, 7), (0, 7, 10), (0, 10, 11), (1, 5, 9), (5, 11, 4), (11, 10, 2), (10, 7, 6), (7, 1, 8), (3, 9, 4), (3, 4, 2), (3, 2, 6), (3, 6, 8), (3, 8, 9), (4, 9, 5), (2, 4, 11), (6, 2, 10), (8, 6, 7), (9, 8, 1)]
def dome():
    """a sphere of three-cornered panels: a twentieth of it, laid round. Each panel is a flat moulding with a flange, bolted to its neighbours'"""
    F0 = [ICO[i] for i in IF[0]]; N = 4
    def p(i, j): return (F0[0] * (N - i - j) + F0[1] * i + F0[2] * j).normalized() * RD
    T = [(p(i, j), p(i + 1, j), p(i, j + 1)) for i in range(N) for j in range(N - i)] + [(p(i + 1, j), p(i + 1, j + 1), p(i, j + 1)) for i in range(N) for j in range(N - i - 1)]
    def make():
        for t in T:
            c = sum(t, Vector()) / 3; n = (t[1] - t[0]).cross(t[2] - t[0]).normalized(); n = n if n.dot(c) > 0 else -n
            if not hi(): faces('gel', t, [(0, 1, 2)], lambda _: n); continue
            def inset(d, h):   # the triangle d in from its edges, h out
                r = 2 * (t[1] - t[0]).cross(t[2] - t[0]).length / 2 / sum((t[k] - t[k - 1]).length for k in range(3)); return [c + (q - c) * (1 - d / r) + n * h for q in t]
            rings = [inset(0.0, -0.012), inset(0.003, -0.002), inset(0.005, 0.0), inset(0.052, 0.0), inset(0.062, -0.011)]; V = [q for r_ in rings for q in r_]
            faces('gel', V, [(k * 3 + i, k * 3 + (i + 1) % 3, k * 3 + 3 + (i + 1) % 3, k * 3 + 3 + i) for k in range(4) for i in range(3)] + [(12, 13, 14)], lambda _: n)
            for i in range(3):
                a, b = inset(0.028, 0.0)[i], inset(0.028, 0.0)[(i + 1) % 3]
                for k in range(6): rivet(a.lerp(b, (k + 0.5) / 6), n, 0.0085, 'galv')
    B = Matrix((F0[0], F0[1], F0[2])).transposed().inverted()
    for f in IF:
        M = (Matrix([ICO[i] for i in f]).transposed() @ B).to_4x4(); stamp('panels', make, at((0, YD, 0)) @ M)
    # on its top the beacon's foot, the lightning rods
    if hi(): lathe('slate', [(0.2, -0.05), (0.2, 0.0), (0.19, 0.012), (0, 0.012)], at((0, YD + RD, 0), Y_), 28); tube('galv', [(0.16, YD + RD - 0.01, 0), (0.7, YD + RD - 0.045, 0), (1.6, YD + RD * math.cos(1.6 / RD) + 0.012, 0)], 0.01, 0.2, 8)
    elif kit.Q == 0: kit.lathe_as('slate', [(0.2, -0.05), (0.2, 0.012), (0, 0.012)], at((0, YD + RD, 0), Y_), 7)
def cooler(y):   # an air conditioner on the wall: its casing, the fan behind its guard, two brackets
    def make():
        if hi():
            box('white_', (0.29, 0, 0), (0.42, 0.7, 0.8), 0.014); box('dark', (0.497, 0.0, -0.09), (0.012, 0.56, 0.56), 0.0); lathe('white_', [(0.3, 0), (0.3, 0.012), (0.268, 0.016), (0.262, 0.0)], along((0.498, 0, -0.09), OUT), 48)
            for r in (0.06, 0.1, 0.14, 0.18, 0.22, 0.255): ring('white_', (0.512, 0, -0.09), OUT, r, 0.0032, 48, 6)
            for i in range(6): a = i * math.pi / 6; cyl('white_', (0.51, math.sin(a) * 0.265, -0.09 + math.cos(a) * 0.265), (0.51, -math.sin(a) * 0.265, -0.09 - math.cos(a) * 0.265), 0.0035, None, 6)
            for i in range(4): a = i * math.pi / 2 + 0.3; prism('grey_', [(0.03, -0.03), (0.24, -0.075), (0.245, 0.04), (0.03, 0.025)], 'z', -0.002, 0.002, 0.0, M=along((0.5, 0, -0.09), OUT) @ rz(a) @ rx(0.35))
            for i in range(9): box('white_', (0.505, -0.25 + i * 0.0625, 0.29), (0.012, 0.03, 0.16), 0.002, rz(0.4)); box('dark', (0.5, -0.22 + i * 0.0625, 0.29), (0.004, 0.014, 0.15), 0.0)
            for s in (-1, 1): box('slate', (0.24, -0.385, s * 0.27), (0.5, 0.045, 0.045), 0.004); prism('slate', [(-0.64, 0.0), (-0.4, 0.42), (-0.4, 0.3), (-0.54, 0.0)], 'z', s * 0.27 - 0.006, s * 0.27 + 0.006, 0.002)
            for z in (0.2, 0.28): tube('coal' if z < 0.25 else 'galv', [(0.2, -0.33, z), (0.2, -0.5, z), (0.03, -0.5, z), (-0.05, -0.5, z)], 0.016, 0.05, 10)
            [screw((0.501, s * 0.32, -0.37 + 0.74 * q), OUT, 0.007, 'galv') for s in (-1, 1) for q in (0, 1)]
        else:
            solid('white_', (0.25, 0, 0), (0.5, 0.7, 0.8), ('x-',))
            if kit.Q == 0: [solid('slate', (0.24, -0.385, s * 0.27), (0.5, 0.07, 0.045), ('x-', 'y+')) for s in (-1, 1)]
    stamp('cooler', make, at((A, y, 1.4)))
def tower():
    for i in (2, 0, 1, 3):   # (the back first: its bake is every wall's, and nothing stands there to shade it)
        for M in (Matrix.Identity(4), MX): stamp('half', half, ry(i * math.pi / 2) @ M)
    with stand(): turns('gallery', gallery, 16)
    dome()
    # the slab under it all, seen from below between the brackets
    if hi(): box('conc', (0, YT + 0.15, 0), (5.7, 0.3, 5.7), 0.01)
    else: solid('conc', (0, YT + 0.15, 0), (5.7, 0.3, 5.7), ('y+', 'y-'))
    # ---- in front: the door under its hood, the slit windows
    z = A
    if hi():
        for x, y, w, h in ((-0.59, 1.1, 0.07, 2.26), (0.59, 1.1, 0.07, 2.26), (0, 2.2, 1.25, 0.07)): box('slate', (x, y, z + 0.045), (w, h, 0.13), 0.005)
        box('slate', (0, 1.08, z + 0.03), (1.1, 2.14, 0.05), 0.004); box('slab', (0, 0.0, z + 0.32), (1.7, 0.12, 0.66), 0.012); box('galv', (0, 0.075, z + 0.09), (1.12, 0.03, 0.06), 0.004)
        for y0, y1 in ((0.12, 0.56), (1.24, 2.06)): box('slate', (0, (y0 + y1) / 2, z + 0.057), (0.92, y1 - y0, 0.01), 0.004)
        for k in range(8): box('slate', (0, 0.66 + k * 0.06, z + 0.064), (0.6, 0.042, 0.012), 0.002, rx(0.5)); box('dark', (0, 0.632 + k * 0.06, z + 0.0565), (0.58, 0.022, 0.003), 0.0)
        for y in (0.35, 1.15, 1.9): hinge((-0.55, y - 0.07, z + 0.075), (-0.55, y + 0.07, z + 0.075), AFT, 0.014, 3, 'slate')
        box('galv', (0.42, 1.16, z + 0.064), (0.07, 0.24, 0.014), 0.004); handle((0.42, 1.1, z + 0.07), (0.42, 1.24, z + 0.07), AFT, 0.06, 0.01, 'galv'); lathe('coal', [(0.013, 0), (0.013, 0.006), (0, 0.006)], along((0.42, 1.06, z + 0.071), AFT), 16)
        prism('slate', [(0.0, 2.36), (0.0, 2.45), (0.62, 2.33), (0.62, 2.27), (0.6, 2.27), (0.6, 2.31)], 'x', -0.8, 0.8, 0.003, M=at((0, 0, z))); [prism('slate', [(0.0, 2.1), (0.0, 2.38), (0.5, 2.3)], 'x', x - 0.006, x + 0.006, 0.002, M=at((0, 0, z))) for x in (-0.74, 0.74)]
    else:
        if near(): solid('slab', (0, -0.05, z + 0.32), (1.7, 0.22, 0.66), ('z-', 'y-'))
        solid('slate', (0, 1.11, z + L(0.055, 0.055, 0.03)), (1.25, 2.26, L(0.11, 0.11, 0.06)), ('z-', 'y-'))
        if near(): prism('slate', [(0.0, 2.36), (0.0, 2.45), (0.62, 2.33), (0.62, 2.27)], 'x', -0.8, 0.8, 0.0, M=at((0, 0, z)))
        elif kit.Q == 1: solid('slate', (0, 2.36, z + 0.3), (1.6, 0.1, 0.6), ('z-',))
    if near():   # a lamp over the hood
        if hi(): box('coal', (0, 2.66, z + 0.03), (0.16, 0.22, 0.06), 0.012); prism('coal', [(0.03, 2.62), (0.03, 2.8), (0.17, 2.76), (0.2, 2.72), (0.19, 2.712), (0.1, 2.74)], 'x', -0.1, 0.1, 0.004, M=at((0, 0, z))); ball('lamp', (0, 2.66, z + 0.1), 0.055, 16); [ring('coal', (0, 2.66, z + 0.1), n_, 0.062, 0.004, 28, 6) for n_ in (UP, OUT)]
        else: solid('coal', (0, 2.72, z + 0.09), (0.2, 0.14, 0.18), ('z-',)); solid('lamp', (0, 2.61, z + 0.09), (0.11, 0.08, 0.11), ('y+',))
        if hi():
            box('grey_', (1.0, 1.4, z + 0.05), (0.3, 0.42, 0.1), 0.01); box('grey_', (1.0, 1.4, z + 0.103), (0.26, 0.38, 0.01), 0.003); latch((1.09, 1.4, z + 0.109), AFT, DOWN, 0.6); prism('yellow', [(0.94, 1.46), (1.06, 1.46), (1.0, 1.565)], 'z', z + 0.1085, z + 0.1095, 0.0); prism('ink', [(0.993, 1.485), (1.009, 1.51), (1.001, 1.512), (1.008, 1.54), (0.992, 1.508), (1.0, 1.506)], 'z', z + 0.1095, z + 0.1102, 0.0)
            tube('galv', [(1.0, 1.6, z + 0.03), (1.0, 2.66, z + 0.03), (0.06, 2.66, z + 0.02)], 0.014, 0.08, 12); tube('galv', [(1.06, 1.6, z + 0.03), (1.06, 3.2, z + 0.03)], 0.014, 0.08, 12); [box('galv', (1.03, y, z + 0.022), (0.14, 0.022, 0.03), 0.003) for y in (1.9, 2.45)]
        else: solid('grey_', (1.0, 1.4, z + 0.054), (0.3, 0.42, 0.108), ('z-',))
    for y in (5.0, 8.6):
        for s in (-1, 1):
            def slit():
                if hi():
                    for x_, y_, w, h in ((-0.215, 0, 0.05, 0.98), (0.215, 0, 0.05, 0.98), (0, 0.465, 0.46, 0.05), (0, 0.0, 0.42, 0.03)): box('slate', (x_, y_, 0.03), (w, h, 0.07), 0.004)
                    box('glass', (0, 0, 0.012), (0.4, 0.92, 0.008), 0.0); prism('slab', [(0.0, -0.56), (0.0, -0.47), (0.13, -0.5), (0.13, -0.56)], 'x', -0.31, 0.31, 0.006); [cyl('slate', (x_, -0.46, 0.05), (x_, 0.46, 0.05), 0.008, None, 10) for x_ in (-0.1, 0.0, 0.1)]
                elif kit.Q != 2: solid('glass', (0, 0, 0.02), (0.48, 0.98, 0.085), ('z-',)); solid('slab', (0, -0.52, 0.06), (0.62, 0.08, 0.14), ('z-',)) if near() else None
                else: faces('glass', [(-0.24, -0.49, 0.06), (0.24, -0.49, 0.06), (0.24, 0.49, 0.06), (-0.24, 0.49, 0.06)], [(0, 1, 2, 3)], lambda _: AFT)
            stamp('slit', slit, at((s * 1.2, y, z)))
    # ---- on its right: the coolers, a ladder of cables from the cabinet at its foot up to the dome
    for y in (3.0 - 0.75, 6.0 - 0.4, 9.0): cooler(y)
    x = A; zc = -0.95
    if hi():
        for s in (-1, 1): box('galv', (x + 0.07, 6.2, zc + s * 0.2), (0.07, 9.4, 0.012), 0.002)
        for i in range(31): box('galv', (x + 0.05, 1.65 + i * 0.3, zc), (0.02, 0.035, 0.4), 0.002)
        for i, (r, m) in enumerate(((0.026, 'coal'), (0.026, 'coal'), (0.018, 'coal'), (0.032, 'rubber'), (0.018, 'coal'), (0.022, 'coal'))): cyl(m, (x + 0.06 + r, 1.4, zc - 0.15 + i * 0.058), (x + 0.06 + r, 11.05, zc - 0.15 + i * 0.058), r, None, 14)
        for i in range(10): box('galv', (x + 0.118, 1.95 + i * 0.95, zc - 0.005), (0.006, 0.03, 0.36), 0.002)
        for y in np.arange(1.9, 10.9, 1.5): box('galv', (x + 0.02, y, zc), (0.05, 0.05, 0.52), 0.004)
        box('grey_', (x + 0.17, 0.92, zc), (0.34, 1.1, 0.86), 0.014); box('slab', (x + 0.2, 0.15, zc), (0.5, 0.5, 1.0), 0.012)
        for s in (-1, 1): box('grey_', (x + 0.345, 0.92, zc + s * 0.208), (0.012, 1.02, 0.4), 0.004); [box('dark', (x + 0.3525, 0.62 + k * 0.03, zc + s * 0.208), (0.003, 0.012, 0.24), 0.0) for k in range(5)]
        latch((x + 0.352, 0.95, zc + 0.06), OUT, DOWN, 0.8); prism('yellow', [(1.22, zc - 0.27), (1.22, zc - 0.15), (1.325, zc - 0.21)], 'x', x + 0.3515, x + 0.3525, 0.0)
    else:
        if kit.Q != 2: solid('coal', (x + 0.055, 6.2, zc), (0.11, 9.4, 0.42), ('x-', 'y+')); solid('grey_', (x + 0.175, 0.72, zc), (0.35, 1.5, 0.86), ('x-', 'y-'))
        else: faces('coal', [(x + 0.09, 1.5, zc - 0.21), (x + 0.09, 10.6, zc - 0.21), (x + 0.09, 10.6, zc + 0.21), (x + 0.09, 1.5, zc + 0.21)], [(0, 1, 2, 3)], lambda _: OUT)
    # ---- on its left: the ladder in its cage, up to a hatch in the gallery
    with frame(at((-A - 0.25, 0, 0), ry(-math.pi / 2))):
        with stand(1): ladder(0.05, DK - 0.02)
        ys = [3.0 + 0.95 * k for k in range(9)]
        if kit.Q != 2:
            for y in np.arange(0.9, 11.0, 1.9) if near() else ():
                for s in (-1, 1): solid('galv', (s * 0.25, y, -0.125), (0.012 if hi() else 0.02, 0.05, 0.25), ('z-', 'z+') if not hi() else ())
            hoop = [(-0.25, 0.0)] + [(-math.cos(a) * 0.4, 0.33 + math.sin(a) * 0.4) for a in np.linspace(-0.15, math.pi + 0.15, 17 if hi() else L(6, 4, 0))] + [(0.25, 0.0)]
            for y in ys[::L(1, 4, 1)]: sweep('galv', [(px, y, pz) for px, pz in hoop], [(-0.004, -0.03), (0.004, -0.03), (0.004, 0.03), (-0.004, 0.03)] if hi() else [(-0.006, -0.03), (0.006, 0.0), (-0.006, 0.03)], up=UP)
        if kit.Q != 2:
            for a in np.linspace(0.12, math.pi - 0.12, 5) if near() else (0.5, math.pi - 0.5): p = (-math.cos(a) * 0.4, 0.33 + math.sin(a) * 0.4); solid('galv', (p[0], 6.8, p[1]), (0.034, 7.66, 0.008 if hi() else 0.02), ('y+', 'y-') if not hi() else ()) if abs(p[0]) < 0.2 else solid('galv', (p[0], 6.8, p[1]), (0.008 if hi() else 0.02, 7.66, 0.034), ('y+', 'y-') if not hi() else ())
        if hi(): box('slate', (0, DK + 0.012, 0.32), (0.72, 0.022, 0.8), 0.004); [hinge((s * 0.22 - 0.05, DK + 0.03, -0.06), (s * 0.22 + 0.05, DK + 0.03, -0.06), UP, 0.011, 3, 'galv') for s in (-1, 1)]; handle((-0.06, DK + 0.022, 0.62), (0.06, DK + 0.022, 0.62), UP, 0.04, 0.008, 'galv')

# ---- the search radar: the mast ------------------------------------------------------------------------------------------------------
Y0, Y1, B0, B1 = 0.8, 6.8, 0.75, 0.45
def leg(y): return B0 + (B1 - B0) * (y - Y0) / (Y1 - Y0)
LV = [Y0 + (Y1 - Y0) * i / 4 for i in range(5)]
def mastq():   # one leg, the side to its left
    w = L(0.09, 0.09, 0.11) if not hi() else 0.09
    a, b = Vector((B0, Y0, B0)), Vector((B1, Y1, B1))
    if hi():
        d = b - a; M = along(a, d, 0, (0, 0, 1)); sweep('grey_', [a, b], [(-0.05, -0.05), (0.05, -0.05), (0.05, -0.04), (-0.04, -0.04), (-0.04, 0.05), (-0.05, 0.05)][::1], up=(1, 0, 1)) if False else None
        prof = lambda y: [(leg(y) + 0.045, leg(y) + 0.045), (leg(y) - 0.055, leg(y) + 0.045), (leg(y) - 0.055, leg(y) + 0.035), (leg(y) + 0.035, leg(y) + 0.035), (leg(y) + 0.035, leg(y) - 0.055), (leg(y) + 0.045, leg(y) - 0.055)]
        V = [(x, y, z) for y in (Y0 + 0.02, Y1) for x, z in prof(y)]; bm = bmesh.new(); vs = [bm.verts.new(v) for v in V]; [bm.faces.new((vs[i], vs[(i + 1) % 6], vs[(i + 1) % 6 + 6], vs[i + 6])) for i in range(6)]; bm.faces.new(vs[:6]); bm.faces.new(vs[6:]); put_bm('grey_', bm)   # an angle iron, its heel outward
        box('grey_', (B0, Y0 + 0.01, B0), (0.3, 0.02, 0.3), 0.003); [nut((B0 + s * 0.105, Y0 + 0.02, B0 + q * 0.105), UP, 0.017, 'galv') for s in (-1, 1) for q in (-1, 1)]; [box('grey_', (B0 + 0.0, Y0 + 0.08, B0 - 0.09), (0.01, 0.14, 0.12), 0.002), box('grey_', (B0 - 0.09, Y0 + 0.08, B0), (0.12, 0.14, 0.01), 0.002)]
    else: rhs('grey_', a, b, w, w, (1, 0, 1)) if kit.Q == 2 else rhs('grey_', a, b, w, w, FWD)
    if near() and not hi(): solid('grey_', (B0, Y0 + 0.012, B0), (0.3, 0.024, 0.3), ('y-',))
    for i in range(4):
        y0, y1 = LV[i], LV[i + 1]; h0, h1 = leg(y0), leg(y1)
        if hi():
            box('grey_', (0, y1, h1 + 0.03), (h1 * 2, 0.06, 0.008), 0.0015); box('grey_', (0, y1 + 0.026, h1 + 0.008), (h1 * 2, 0.008, 0.05), 0.0015)
            for s, o in ((1, 0.052), (-1, 0.038)): bar('grey_', [(-s * (h0 - 0.02), y0 + 0.07, h0 + o), (s * (h1 - 0.02), y1 - 0.07, h1 + o)], 0.045, 0.007, up=AFT)
            for s in (-1, 1):
                g = 0.16; prism('grey_', [(s * (h1 + 0.03), y1 - g), (s * (h1 + 0.03), y1 + g * 0.6), (s * (h1 - g), y1 + 0.04), (s * (h1 - g), y1 - 0.05)][::s], 'z', h1 + 0.028, h1 + 0.036, 0.0015); [bolt((s * (h1 - k), y1 + q, h1 + 0.036), AFT, 0.009, 'galv') for k, q in ((0.02, -0.09), (0.02, 0.03), (0.09, 0.0), (0.075, -0.045))]
        elif kit.Q == 0: stick('grey_', (-h1, y1, h1), (h1, y1, h1), 0.034, 4); [stick('grey_', (-s * h0, y0, h0), (s * h1, y1, h1), 0.024, 3) for s in (-1, 1)]
        elif kit.Q == 1: stick('grey_', (-h0, y0, h0), (h1, y1, h1), 0.034, 3)
        elif i % 2 == 0: h2 = leg(LV[i + 2]); s = 1 if i else -1; stick('grey_', (-s * h0, y0, h0), (s * h2, LV[i + 2], h2), 0.045, 3)
def mast():
    turns('mastq', mastq, 4)
    with stand():
        # the platform and its rail
        if hi(): grating('galv', -1.0, 1.0, -1.0, 1.0, 6.96, 0.036, 0.03); [box('grey_', (0, 6.88, z), (2.0, 0.1, 0.05), 0.004) for z in (-0.97, -0.45, 0.45, 0.97)]; [box('grey_', (x, 6.88, 0), (0.05, 0.1, 2.0), 0.004) for x in (-0.97, 0.97)]
        else: solid('galv', (0, 6.895, 0), (2.0, 0.13, 2.0))
        def side_():
            if hi(): rail('grey_', (-0.98, 6.96, 0.98), (0.98, 6.96, 0.98), 0.94, 5, 0.019, True, 0.09, None, (1, 0))
            elif near(): stick('grey_', (-0.98, 7.9, 0.98), (0.98, 7.9, 0.98), 0.021, 4); stick('grey_', (-0.98, 7.45, 0.98), (0.98, 7.45, 0.98), 0.017, 3); [stick('grey_', (x, 6.96, 0.98), (x, 7.9, 0.98), 0.02, 3) for x in (-0.98, -0.33, 0.33)]
            elif kit.Q == 1: stick('grey_', (-0.98, 7.9, 0.98), (0.98, 7.9, 0.98), 0.03, 3); stick('grey_', (-0.98, 6.96, 0.98), (-0.98, 7.9, 0.98), 0.03, 3)
        turns('mastrail', side_, 4)
        # the bearing the head turns on
        if hi(): lathe('coal', [(0.66, 6.9), (0.66, 6.975), (0.62, 6.985), (0.3, 6.985)], Y_, 48)
        with frame(at((0.0, 0, 1.09))): ladder(0.8, 7.0, 0.3, 0.2)
    if near():
        for y in (1.6, 3.4, 5.2, 6.7):
            for s in (-1, 1): z0 = leg(y); (box if hi() else (lambda m, c, s_, *_: solid(m, c, s_, ('z-', 'z+'))))('galv', (s * 0.2, y, (1.09 + z0) / 2), (0.012, 0.045, 1.09 - z0), 0.002)
        # the waveguide and the cables up its middle, a cabinet at its foot
        if hi(): box('white_', (0.0, 3.85, 0.0), (0.085, 6.1, 0.05), 0.004); [box('white_', (0.0, y, 0.0), (0.12, 0.02, 0.085), 0.002) for y in np.arange(1.2, 6.9, 1.4)]; [cyl('coal', (x, 0.8, 0.08), (x, 6.9, 0.08), 0.018, None, 12) for x in (-0.05, 0.0, 0.05)]; [box('grey_', (0, y, 0.03), (leg(y) * 2, 0.05, 0.03), 0.003) for y in LV[1:]]
        else: solid('white_', (0.0, 3.85, 0.03), (0.12, 6.1, 0.12), ('y+', 'y-'))
        if hi(): box('grey_', (-0.25, 1.3, -1.02), (0.8, 1.0, 0.4), 0.014); [box('grey_', (-0.25 + s * 0.195, 1.3, -1.226), (0.37, 0.92, 0.012), 0.004) for s in (-1, 1)]; latch((-0.2, 1.32, -1.233), FWD, DOWN, 0.8); [box('dark', (-0.25 + s * 0.195, 1.0 + k * 0.03, -1.2335), (0.22, 0.012, 0.003), 0.0) for s in (-1, 1) for k in range(5)]; box('coal', (-0.25, 0.815, -1.02), (0.74, 0.03, 0.34), 0.0); tube('coal', [(0.05, 1.75, -0.95), (0.05, 1.95, -0.8), (0.0, 2.1, 0.0)], 0.02, 0.1, 10)
        else: solid('grey_', (-0.25, 1.305, -1.025), (0.8, 1.01, 0.41), ('y-',))

# ---- the head that turns: its drive, the yoke, the reflector tilted back a little, the horn that lights it -----------------------------
TILT = at((0, 1.6, 0)) @ rx(0.22) @ at((0, -1.6, 0))
def bow(x): return 0.45 + x * x * 0.05
def head():
    if hi():
        lathe('grey_', [(0.0, 0.0), (0.6, 0.0), (0.61, 0.01), (0.61, 0.09), (0.6, 0.1), (0.53, 0.11), (0.53, 0.42), (0.57, 0.43), (0.57, 0.5), (0.56, 0.51), (0.46, 0.55), (0.46, 0.7), (0.0, 0.7)], Y_, 56); [bolt((math.sin(a) * 0.57, 0.1, math.cos(a) * 0.57), UP, 0.013, 'galv') for a in np.arange(20) * math.tau / 20]
        for a in np.arange(10) * math.tau / 10: box('grey_', (math.sin(a) * 0.545, 0.27, math.cos(a) * 0.545), (0.014, 0.32, 0.04), 0.003, ry(a))
        box('grey_', (0, 1.08, -0.35), (0.68, 0.76, 0.88), 0.022); box('grey_', (0, 1.08, -0.797), (0.56, 0.62, 0.012), 0.005); [bolt((sx * 0.25, 1.08 + sy * 0.27, -0.803), FWD, 0.009, 'galv', False) for sx in (-1, 1) for sy in (-1, 0, 1)]; [box('dark', (s * 0.3415, 0.95 + k * 0.045, -0.35), (0.003, 0.02, 0.4), 0.0) for s in (-1, 1) for k in range(6)]
        cyl('coal', (0.34, 0.8, -0.05), (0.72, 0.8, -0.05), 0.11, None, 32, 0.008); [box('coal', (0.55, 0.8 + math.sin(t) * 0.118, -0.05 + math.cos(t) * 0.118), (0.26, 0.01, 0.022), 0.002, rx(-t + math.pi)) for t in np.arange(12) * math.tau / 12]
        for s in (-1, 1):
            prism('grey_', [(-0.16, 0.6), (0.24, 0.6), (0.24, 0.8), (0.11, 1.42), (0.12, 1.6), (0.07, 1.72), (-0.07, 1.72), (-0.12, 1.6), (-0.1, 1.42), (-0.16, 0.9)], 'x', s * 0.45 - 0.05, s * 0.45 + 0.05, 0.008); lathe('coal', [(0.12, 0), (0.12, 0.02), (0.09, 0.032), (0.05, 0.034), (0.0, 0.034)], along((s * 0.5, 1.6, 0), (s, 0, 0)), 32); [bolt((s * 0.522, 1.6 + math.sin(a) * 0.098, math.cos(a) * 0.098), (s, 0, 0), 0.008, 'galv', False) for a in np.arange(6) * math.tau / 6]
    else:
        n = L(12, 8, 5); kit.lathe_as('grey_', L([(0.0, 0.0), (0.61, 0.0), (0.61, 0.1), (0.53, 0.11), (0.54, 0.5), (0.46, 0.55), (0.46, 0.7), (0.0, 0.7)], [(0.0, 0.0), (0.58, 0.0), (0.56, 0.5), (0.46, 0.7), (0.0, 0.7)], [(0.58, 0.0), (0.5, 0.7), (0.0, 0.7)]), Y_, n)
        solid('grey_', (0, 1.08, -0.355), (0.68, 0.78, 0.89), ('y-',)); pipe('coal', (0.34, 0.8, -0.05), (0.72, 0.8, -0.05), 0.115) if near() else None
        for s in (-1, 1): prism('grey_', [(-0.16, 0.6), (0.24, 0.6), (0.24, 0.8), (0.11, 1.42), (0.1, 1.72), (-0.1, 1.72), (-0.16, 0.9)] if near() else [(-0.16, 0.6), (0.24, 0.6), (0.1, 1.72), (-0.1, 1.72)], 'x', s * 0.45 - 0.05, s * 0.45 + L(0.07, 0.05, 0.05) if s > 0 else s * 0.45 + 0.05, 0.0)
    with frame(TILT):
        X, m = 3.0, 'pale'; T_ = L(3, 3, 3)
        if hi(): lathe(m, [(0.09, 0), (0.09, 1.0)], along((-0.5, 1.6, 0), OUT), 32); box(m, (0, 1.6, 0.13), (0.5, 0.34, 0.2), 0.012)
        else: stick(m, (-0.42, 1.6, 0), (0.42, 1.6, 0), 0.1, L(7, 5, 4))
        # the rails, bent to the reflector's curve; the bars between them
        for y, r in ((1.0, 0.03), (2.5, 0.03), (1.5, 0.02), (2.0, 0.02)) if near() else ((1.0, 0.04), (2.5, 0.04)):
            k = 60 if hi() else L(10, 6, 4); P = [(x, y, bow(x) + 0.03) for x in np.linspace(-X, X, k + 1)]
            if hi(): sweep(m, P, circ(r, 14))
            elif kit.Q == 2: [stick(m, a, b, r, 3) for a, b in zip(P, P[1:])]
            else: sweep(m, P, [(math.cos(a) * r, math.sin(a) * r) for a in (np.arange(3) * math.tau / 3 + 0.5)], up=UP)
        nb, rb = (29, 0.022) if near() else L((0, 0), (17, 0.032), (9, 0.045))
        for x in np.linspace(-14 * 0.21, 14 * 0.21, nb): (cyl(m, (x, 1.0, bow(x)), (x, 2.5, bow(x)), rb, None, 12) if hi() else stick(m, (x, 1.0, bow(x) + L(0.0, 0.015, 0.03)), (x, 2.5, bow(x) + L(0.0, 0.015, 0.03)), rb, 3))
        if hi(): [box(m, (s * X, 1.75, bow(X) + 0.03), (0.05, 1.56, 0.05), 0.004) for s in (-1, 1)]; [ball(m, (s * X, y, bow(X) + 0.03), 0.042, 14) for s in (-1, 1) for y in (1.0, 2.5)]
        # the ribs behind, the struts to the axle
        if near():
            for i in range(-3, 4):
                x = i * 0.9; z = bow(x) + 0.075
                if hi(): prism(m, [(z - 0.02, 1.0), (z - 0.02, 2.5), (z + 0.02, 2.5), (z + 0.09, 2.0), (z + 0.09, 1.5), (z + 0.02, 1.0)], 'x', x - 0.012, x + 0.012, 0.003); [lathe('dark', [(0.026, 0), (0.026, 0.0006), (0, 0.0006)], along((x + s * 0.0121, y, z + 0.035), (s, 0, 0)), 16) for s in (-1, 1) for y in (1.55, 1.75, 1.95)]
                else: prism(m, [(z - 0.02, 1.0), (z - 0.02, 2.5), (z + 0.09, 2.0), (z + 0.09, 1.5)], 'x', x - 0.014, x + 0.014, 0.0)
                for y in (1.0, 2.5): a, b = (x, y, bow(x) + 0.05), (x * 0.14, 1.6 + (0.1 if y > 2 else -0.1), 0.06); (cyl(m, a, b, 0.024, None, 14) if hi() else stick(m, a, b, 0.026, 3))
        elif kit.Q == 1:
            for x in (-1.8, 0, 1.8): [stick(m, (x, y, bow(x) + 0.05), (x * 0.14, 1.6, 0.05), 0.035, 3) for y in (1.0, 2.5)]
        # the boom and the horn at its end, looking back into the reflector
        if hi():
            for s in (-1, 1): cyl(m, (s * 0.09, 1.56, 0.1), (s * 0.05, 1.68, -1.95), 0.026, None, 16); cyl(m, (s * 1.2, 1.2, bow(1.2)), (s * 0.06, 1.72, -1.9), 0.018, None, 12)
            cyl(m, (0, 1.86, 0.05), (0, 1.8, -1.95), 0.02, None, 14); P = [(0, 1.84, -0.1 - 0.3 * i) for i in range(7)]; [cyl(m, (0, 1.85 - 0.01 * i, -0.1 - 0.3 * i), (s * (0.085 - 0.006 * i), 1.565 + 0.018 * i, -0.25 - 0.3 * i), 0.01, None, 8) for i in range(6) for s in (-1, 1)]
            tube('white_', [(0.0, 1.5, 0.05), (0.0, 1.45, -0.2), (0.0, 1.6, -2.0)], 0.028, 0.1, 4); box(m, (0, 1.74, -1.98), (0.22, 0.26, 0.05), 0.005)
            f = lambda z: (0.1 + (z + 2.36) * 0.0, 0.0); a0, a1 = (0.12, 0.09, -2.38), (0.27, 0.19, -1.94)   # its throat, its mouth (half sizes, where)
            for q in range(4): c, s_ = ((1, 0), (0, 1), (-1, 0), (0, -1))[q]; V = []; 
            V = [(sx * w, 1.75 + sy * h, z) for w, h, z in (a0, a1) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))]; W = [(v[0] * 0.95, 1.75 + (v[1] - 1.75) * 0.93, v[2] + (0.02 if i < 4 else 0)) for i, v in enumerate(V)]
            faces(m, V, [(i, (i + 1) % 4, (i + 1) % 4 + 4, i + 4) for i in range(4)] + [(0, 1, 2, 3)], lambda c_: (c_.x, c_.y - 1.75, 0) if c_.z > -2.37 else FWD); faces('dark', W, [(i, (i + 1) % 4, (i + 1) % 4 + 4, i + 4) for i in range(4)] + [(0, 1, 2, 3)], lambda c_: (-c_.x, 1.75 - c_.y, 0) if c_.z > -2.35 else AFT); faces(m, V[4:] + W[4:], [(i, (i + 1) % 4, (i + 1) % 4 + 4, i + 4) for i in range(4)], lambda _: AFT)
            box('grey_', (0, 1.75, -2.47), (0.2, 0.17, 0.2), 0.01)
        else:
            if near(): [stick(m, (s * 0.09, 1.56, 0.1), (s * 0.05, 1.68, -1.95), 0.028, 3) for s in (-1, 1)]; stick(m, (0, 1.86, 0.05), (0, 1.8, -1.95), 0.024, 3); [stick(m, (s * 1.2, 1.2, bow(1.2)), (s * 0.06, 1.72, -1.9), 0.02, 3) for s in (-1, 1)]; stick('white_', (0.0, 1.46, -0.1), (0.0, 1.6, -2.0), 0.03, 3)
            else: stick(m, (0, 1.65, 0.1), (0, 1.75, -2.3), 0.07, 3)
            V = [(sx * w, 1.75 + sy * h, z) for w, h, z in ((0.12, 0.09, -2.38), (0.27, 0.19, -1.94)) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))]; W = [(0, 1.75, -2.2)]
            faces(m, V, [(i, (i + 1) % 4, (i + 1) % 4 + 4, i + 4) for i in range(4)], lambda c_: (c_.x, c_.y - 1.75, 0)); faces('dark', V[4:] + W, [(i, (i + 1) % 4, 4) for i in range(4)], lambda _: AFT)
            solid('grey_', (0, 1.75, -2.46), (0.21, 0.18, 0.22)) if kit.Q != 2 else faces(m, V[:4], [(0, 1, 2, 3)], lambda _: FWD)

# ---- an aerial -------------------------------------------------------------------------------------------------------------------------
def aerial():
    SEC = ((0.0, 4.2, 0.07), (4.2, 7.4, 0.055), (7.4, 10.0, 0.04)); n = 28 if hi() else L(6, 4, 3)
    if kit.Q == 2: kit.lathe_as('grey_', [(0.075, 0), (0.045, 10.0)], Y_, 3)
    else:
        for y0, y1, r in SEC:
            if hi(): lathe('grey_', [(r, y0), (r, y1)], Y_, n); lathe('grey_', [(r, y0 + 0.0), (r + 0.045, y0), (r + 0.045, y0 + 0.03), (r, y0 + 0.032)], Y_, n) if y0 else None; [nut((math.sin(a) * (r + 0.026), y0 + 0.03, math.cos(a) * (r + 0.026)), UP, 0.009, 'galv', 0.6) for a in np.arange(6) * math.tau / 6] if y0 else None
            else: kit.lathe_as('grey_', [(r, y0), (r, y1), (0, y1)], Y_, n)
    if hi():
        box('slab', (0, 0.03, 0), (0.56, 0.1, 0.56), 0.012); box('grey_', (0, 0.09, 0), (0.3, 0.02, 0.3), 0.003); [nut((s * 0.11, 0.1, q * 0.11), UP, 0.013, 'galv') for s in (-1, 1) for q in (-1, 1)]; [box('grey_', (0, 0.17, 0), (0.24, 0.14, 0.01), 0.002, ry(a)) for a in (0.785, -0.785)]
        for i in range(28): y = 0.7 + i * 0.3; s = 1 if i % 2 else -1; cyl('galv', (0, y, 0), (s * 0.19, y, 0), 0.008, None, 8); ball('galv', (s * 0.19, y, 0), 0.012, 8)
        box('grey_', (0, 1.35, 0.11), (0.2, 0.3, 0.12), 0.01); tube('coal', [(0.03, 1.5, 0.1), (0.03, 1.8, 0.078), (0.02, 4.1, 0.082), (0.02, 4.4, 0.066), (0.02, 8.5, 0.052)], 0.009, 0.05, 8); tube('coal', [(-0.03, 1.2, 0.1), (-0.03, 0.4, 0.08), (-0.1, 0.05, 0.3)], 0.012, 0.05, 8)
    elif kit.Q == 0:
        solid('slab', (0, 0.03, 0), (0.56, 0.1, 0.56), ('y-',)); solid('grey_', (0, 1.35, 0.11), (0.2, 0.3, 0.12))
        for i in range(14): y = 0.7 + i * 0.6; stick('galv', (-0.19, y, 0), (0.19, y, 0), 0.01, 3)
    def guy():
        w = L(0.006, 0.012, 0.02) if not hi() else 0.005
        for y in ((8.0, 4.15) if kit.Q != 2 else (8.0,)):
            a, b = Vector((0, y, 0.05)), Vector((0, 0.12, 4.0))
            if hi(): cyl('coal', a, b, w, None, 6); d = (b - a).normalized(); cyl('galv', b - d * 0.5, b - d * 0.24, 0.014, None, 10); [ball('rubber', a + d * k, 0.022, 10) for k in (0.6, 1.4)]; ring('galv', a + d * 0.02, OUT, 0.02, 0.006, 18, 6)
            else: stick('coal', a, b, w, 3)
        if kit.Q != 2: (box if hi() else (lambda m, c, s, *_: solid(m, c, s, ('y-',))))('slab', (0, 0.03, 4.0), (0.3, 0.16, 0.3), 0.012)
        if hi(): ring('galv', (0, 0.13, 4.0), OUT, 0.03, 0.009, 24, 8)
    turns('guy', guy, 3, math.pi / 2)
    for y in (8.6, 9.2, 9.8):
        def dip():
            if hi():
                tube('pale', [(-0.68, 0.03, 0), (0.68, 0.03, 0), (0.7, 0.0, 0), (0.68, -0.03, 0), (-0.68, -0.03, 0), (-0.7, 0.0, 0)], 0.011, 0.012, 10, True); box('coal', (0, 0, 0.0), (0.11, 0.1, 0.11), 0.01)
            else: solid('pale', (0, 0, 0), (1.4, L(0.05, 0.05, 0.06), L(0.02, 0.03, 0.05)), () if kit.Q != 2 else ('x-', 'x+'))
        stamp('dip', dip, at((0, y, 0)))

MAKE = dict(tower=tower, mast=mast, head=head, aerial=aerial)
def parts():
    for n, make in MAKE.items():
        with joint(n): make()
def build(): parts(); return kit.finish()
def paints(P):
    works.paints(P, dict(tower=0.0, mast=0.0, head=6.0, aerial=0.0))
    if hasattr(P, 'radar'): return
    P.radar = base_ = P.surface
    def surface(t, n):
        if n == 'slate': return coat(t, P, (0.2, 0.202, 0.195), 0.5, 0.7, 0.3, 0.5, 0.8)
        if n == 'pale': return coat(t, P, (0.6, 0.61, 0.58), 0.48, 0.6, 0.25, 0.5, 0.6)
        if n == 'conc':
            r = t.geo('Random Per Island'); n1, n2, n3 = t.noise(1.7, 6, 0.66), t.noise(26, 6, 0.72), t.noise(170, 3, 0.8); lines = t.noise(1.0, 3, 0.6, t.pos((3.0, 3.0, 52.0)))
            c = t.mix(t.step(n1, 0.3, 0.72), (0.66, 0.61, 0.53), (0.5, 0.455, 0.385)); c = t.mix(1.0, c, t.add(0.92, t.mul(r, 0.12)), 'MULTIPLY'); c = t.mix(t.mul(t.step(n2, 0.56, 0.75), 0.35), c, (0.4, 0.36, 0.3)); c = t.mix(t.mul(t.step(n3, 0.66, 0.8), 0.45), c, (0.24, 0.215, 0.18)); c = t.mix(t.mul(t.step(lines, 0.55, 0.7), 0.16), c, (0.42, 0.38, 0.32))
            ao = t.ao(0.07); c = t.mix(t.mul(t.step(ao, 0.92, 0.45), 0.6), c, (0.2, 0.17, 0.13)); run = t.noise(1.0, 5, 0.7, t.fall(8, 0.7)); wall = t.step(t.m('ABSOLUTE', t.up()), 0.6, 0.3); c = t.mix(t.mul(t.mul(t.step(run, 0.5, 0.76), wall), 0.42), c, (0.29, 0.25, 0.2))
            low = t.step(t.height(), 1.1, 0.0); c = t.mix(t.mul(low, t.add(0.25, t.mul(n1, 0.4))), c, (0.52, 0.41, 0.27)); c = t.mix(t.mul(t.edge(0.012), 0.35), c, (0.72, 0.68, 0.6)); return c, 0.0, 0.88, 0.0, t.add(t.mul(n2, 0.7), t.add(t.mul(lines, 0.5), t.mul(t.step(n3, 0.62, 0.75), -0.6)))
        if n == 'gel':
            r = t.geo('Random Per Island'); a, f = t.noise(0.9, 5, 0.62), t.noise(90, 4, 0.7); c = t.mix(1.0, (0.8, 0.795, 0.765), t.add(0.9, t.mul(r, 0.13)), 'MULTIPLY'); c = t.mix(t.mul(t.step(a, 0.45, 0.75), 0.18), c, (0.66, 0.6, 0.5)); run = t.noise(1.0, 5, 0.7, t.fall(6, 0.5)); c = t.mix(t.mul(t.step(run, 0.52, 0.78), 0.3), c, (0.52, 0.45, 0.35))
            ao = t.ao(0.05); c = t.mix(t.mul(t.step(ao, 0.97, 0.7), 0.55), c, (0.3, 0.26, 0.2)); return c, 0.0, t.add(0.42, t.mul(a, 0.2)), 0.0, t.mul(f, 0.08)
        if n == 'under': return base_(t, 'mortar')
        return base_(t, n)
    P.surface = surface
def dress(P, give=None): paints(P); P.dress(give)
PLAIN = dict(works.PLAIN, slate=(0.2, 0.2, 0.195, 0.5, 0), pale=(0.6, 0.61, 0.58, 0.5, 0), conc=(0.6, 0.56, 0.49, 0.9, 0), gel=(0.8, 0.8, 0.77, 0.45, 0), under=(0.4, 0.36, 0.3, 0.9, 0))
FLOOR, CAMO = 0.0, 'vael'
VIEWS = dict(all=((15.5, 3.2, 21), (2.5, 9.0, 0), 24), tower=((9.5, 1.8, 12.5), (0, 8.6, 0), 22), door=((2.6, 1.7, 7.4), (0.2, 1.9, 2.6), 38), gallery=((7.2, 9.4, 8.6), (0.6, 11.6, 1.6), 34), side=((9.6, 4.6, 4.0), (2.6, 5.2, 0.2), 34), ladder=((-7.0, 2.2, 5.0), (-2.6, 5.6, 0.2), 30), dome=((8.5, 15, 9.5), (0, 15.6, 0), 40),
    mast=((13.8, 1.7, 9.0), (9.0, 5.2, 2.0), 30), head=((13.4, 8.6, -1.4), (9.1, 8.5, 1.6), 36), back=((6.0, 9.6, 7.0), (9.0, 8.4, 2.2), 40), aerial=((-2.0, 1.7, 10.5), (-6.6, 4.6, 6.0), 30), foot=((-4.6, 1.2, 8.4), (-6.8, 0.8, 6.2), 40))
def assemble(by, B):
    M = {'tower': Matrix.Identity(4), 'mast': at((9, 0, 2)), 'head': at((9, 7, 2)) @ ry(0.5), 'aerial': at((-7, 0, 6))}
    for j, m in M.items():
        for o in by.get(j, ()): o.matrix_world = B @ m @ B.inverted()
    me = bpy.data.meshes.new('plinth'); ob = bpy.data.objects.new('plinth', me); me.from_pydata([(9 + x * 1.6, -(2 + z * 1.6), y) for x in (-1, 1) for y in (-0.3, 0.8) for z in (-1, 1)], [], [(0, 1, 3, 2), (4, 6, 7, 5), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]); bpy.context.scene.collection.objects.link(ob)

if __name__ == '__main__': works.save(build)
