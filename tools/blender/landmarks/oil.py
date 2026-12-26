"""The desert's oil field at full detail and as the game's levels: a drilling derrick, a storage tank, a pumpjack and its moving parts,
the pipe fittings. The game's fixed points (shared/map.js buildOil; drawOil, drawPipes in public/js/main.js):
the derrick's legs from 2.6 m out at 0.5 to 0.55 at 21.0, girts at each of six lifts, on a footing the game draws (6.4 m square, its top at
0.5); the drilling floor 6 m square, its top at 3.9; ten treads down the -X side, half a metre apart; the V-door's ramp from the
floor's front edge to the ground 8 m out; the doghouse 2.6 x 2.4 x 2.6 m about (3.7, 5.1, -1.7). The tank's shell r 4.0 and 8.0 high,
its roof up to 9.0, 26 treads round it from -20 to 160 degrees (x = cos, z = sin), its nozzles at 0.4, 1.9 and 3.5 rad, 0.7 up. The
pumpjack: the cranks turn at (+-0.62, 0.95, -1.9), their pins 0.85 out and 0.06 to +x; the beam rocks at (0, 3.35, 0), its pins at (+-0.62,
-0.18, -2.15) from there; the pitman arms 2.2 m, along +z from the crank's pin; the head's face an arc of 2.4 about the bearing; the well at
z 2.4, its stuffing box's top at 1.25. Pipes: radius 0.17, bends 0.4 (PIPE); an elbow in at (0, 0, -0.4), out at (0.4, 0, 0); a tee along z, its
branch to +x; a support 1 m tall, stretched to its height. All origins on the ground, the moving parts' and the fittings' on their middle."""
import math, sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from works import *
import works, kit

JOINTS = {k: (0, 0, 0) for k in ('derrick', 'tank', 'pump', 'beam', 'crank', 'pitman', 'elbow', 'tee', 'flange', 'valve', 'support')}
SETS = [{k: (0, 0, 0)} for k in JOINTS]
LIT, MAIN = {}, ('derrick', 'tank', 'pump', 'support')
SETTLE, ROUND, CAPS = (0.02, 0.05, 0.16), 1.0, 0.0
DENS = {'derrick': 1.0, 'tank': 1.0, 'pump': 1.25, 'beam': 1.25, 'crank': 1.25, 'pitman': 1.1, 'elbow': 1.5, 'tee': 1.5, 'flange': 1.5, 'valve': 1.6, 'support': 1.1,
    'under': 0.4, 'dark': 0.4, 'wire': 0.4, 'sand': 0.45, 'shell': 0.95, 'conc': 0.8, 'clad': 1.1, 'buried': 0.3}

def NEAR(j, p):   # (how fine by place: finer where the eye comes close, coarser high up)
    if j == 'derrick': return 1.3 if p[1] < 8.0 else 0.62
    if j == 'tank': return 1.2 if p[1] < 5.0 else 0.95
    return 1.0

def three(mat, a, b, r, n=3):
    """a bar of n sides open at its ends (they stand in something), for the levels"""
    a, b = Vector(a), Vector(b); l = (b - a).length; M = along(a, b - a)
    if n > 4: kit.lathe_as(mat, [(r, 0), (r, l)], M, n); return
    s, c = math.sin(math.pi / n) * r, math.cos(math.pi / n) * r   # (its sides all on one place of the sheet, and those of every bar like it)
    for k in range(n): stamp(('bar', mat, n, round(r, 4), round(l, 3)), lambda: put(mat, [(c, -s, 0), (c, s, 0), (c, s, l), (c, -s, l)], [(0, 1, 2, 3)]), M @ rz(k * math.tau / n))
def four(mat, a, b, w, h, up=UP, ends=False, c=0.006):
    """a hollow section from a to b: on the levels its four sides (and its ends)"""
    a, b = Vector(a), Vector(b)
    if hi(): rhs(mat, a, b, w, h, up, c); return
    l = (b - a).length
    M, x, y = along(a, b - a, 0, up), w / 2, h / 2
    def half(): put(mat, [(x, -y, 0), (x, y, 0), (x, y, l), (x, -y, l)], [(0, 1, 2, 3)]); put(mat, [(x, y, 0), (-x, y, 0), (-x, y, l), (x, y, l)], [(0, 1, 2, 3)])
    for k in (0, 1): stamp(('beam', mat, round(w, 4), round(h, 4), round(l, 3)), half, M @ rz(k * math.pi))
    if ends:
        with frame(M): solid(mat, (0, 0, l / 2), (w, h, l), ('x-', 'x+', 'y-', 'y+'))
def strip(mat, a, b, w, n):
    """a flat bar seen from both sides, for the far level"""
    a, b, n = Vector(a), Vector(b), Vector(n).normalized(); x = (b - a).cross(n).normalized() * w / 2
    for s in (-1, 1): faces(mat, [p + n * 0.012 * s for p in (a - x, b - x, b + x, a + x)], [(0, 1, 2, 3)], lambda _: n * s)
def bar_(mat, a, b, w, n, up=UP):   # a brace by level: four sides, three, flat
    if near(): four(mat, a, b, w, w, up)
    elif kit.Q == 1: three(mat, a, b, w * 0.62)
    else: strip(mat, a, b, w * 1.15, n)
def bars(key, mat, l, w, Ms):
    """braces all alike, l long along +z from each of Ms: one place on the sheet for them all, and for a bar's two halves"""
    def half():
        x, y = (w / 2, w / 2) if near() else (w * 0.575, 0.012)
        if near(): put(mat, [(x, -y, 0), (x, y, 0), (x, y, l), (x, -y, l)], [(0, 1, 2, 3)]); put(mat, [(x, y, 0), (-x, y, 0), (-x, y, l), (x, y, l)], [(0, 1, 2, 3)])
        else: put(mat, [(x, y, 0), (-x, y, 0), (-x, y, l), (x, y, l)], [(0, 1, 2, 3)])
    for M in Ms:
        if hi(): stamp(key, lambda: rhs(mat, (0, 0, 0), (0, 0, l), w, w), M)
        elif kit.Q == 1: stamp(key, lambda: three(mat, (0, 0, 0), (0, 0, l), w * 0.62), M)
        else: stamp(key, half, M); stamp(key, half, M @ rz(math.pi))
def rod_(mat, a, b, r, n=14, far=True):   # a round bar by level
    if hi(): cyl(mat, a, b, r, None, n, 0.001)
    elif near(): three(mat, a, b, r * 1.12)
    elif kit.Q == 1: three(mat, a, b, r * 1.3)
    elif far: three(mat, a, b, r * 1.6)
def wire(mat, P, r, n=3, turn=0.0):
    """a bar carried along the points P: round in full, n sides on the levels"""
    if hi(): sweep(mat, P, circ(r, 12)); return
    P = [Vector(p) for p in P]; F_ = kit.frames(P, False, UP if abs((P[1] - P[0]).normalized().y) < 0.95 else None); V = [(p + x * math.cos(k / n * math.tau + turn) * r + y * math.sin(k / n * math.tau + turn) * r)[:] for p, (x, y) in zip(P, F_) for k in range(n)]
    put(mat, V, [(i * n + k, i * n + (k + 1) % n, (i + 1) * n + (k + 1) % n, (i + 1) * n + k) for i in range(len(P) - 1) for k in range(n)])
def disc(mat, M, r, z0, z1, r0=0.0, n=12, back=True):
    """a flange on the levels: its rim, its face, its back (open from r0 in)"""
    p = ([(r0, z0)] if back else []) + [(r, z0), (r, z1), (r0, z1)]; kit.lathe_as(mat, p, M, n)
def blob(c, n, r, seed, mat='crude', e=0.0015, wide=1.0, turn=0.0):
    """spilt oil: an uneven patch lying on a face (the original's alone: it's on the sheet)"""
    if not hi(): return
    q = random.Random(seed); ph = [(k, q.uniform(0, 6.28), q.uniform(0.05, 0.22) / k ** 0.6) for k in (1, 2, 3, 5, 7, 11)]; M = along(c, n, turn)
    P = [M @ Vector((math.cos(a) * r * wide * (1 + sum(m * math.sin(k * a + f) for k, f, m in ph)), math.sin(a) * r * (1 + sum(m * math.sin(k * a + f) for k, f, m in ph)), e)) for a in (i / 64 * math.tau for i in range(64))]
    faces(mat, P, [tuple(range(64))], lambda _: n)
def drip(p, n, w, l, mat='crude', e=0.0015):   # what has run down a face from p
    if not hi(): return
    n = Vector(n).normalized(); x = Vector(UP).cross(n).normalized(); d = (x.cross(n) if x.cross(n).y < 0 else -x.cross(n)).normalized(); p = Vector(p) + n * e
    q = random.Random(round(p.x * 977 + p.y * 331 + p.z * 613 + l * 97)); m = max(2, round(w / 0.022))
    for i in range(m):
        c = w * ((i + 0.5) / m - 0.5 + q.uniform(-0.2, 0.2) / m); b, k = w / m * q.uniform(0.35, 0.75), l * q.uniform(0.35, 1.0) ** 1.4; e1, e2 = q.uniform(-0.3, 0.3) * b, q.uniform(-0.5, 0.5) * b
        P = [p + x * (c + s * b * g + (e1 if t > 0.5 else 0) + (e2 if t > 0.85 else 0)) + d * k * t + n * 0.0002 * i for s, T in ((-1, ((0.8, 0.0), (0.5, 0.12), (0.36, 0.5), (0.24, 0.9), (0.12, 1.0))), (1, ((0.12, 1.0), (0.24, 0.9), (0.36, 0.5), (0.5, 0.12), (0.8, 0.0)))) for g, t in T]; faces(mat, P, [tuple(range(len(P)))], lambda _: n)
def dune(mat, rows):   # drifted sand: rows of points across it, from its crest to its foot
    m = len(rows[0]); V = [p for r_ in rows for p in r_]; faces(mat, V, [(i * m + j, (i + 1) * m + j, (i + 1) * m + j + 1, i * m + j + 1) for i in range(len(rows) - 1) for j in range(m - 1)], lambda _: UP)

# ---- the derrick -------------------------------------------------------------------------------------------------------------------------
A, H, TP, F = 2.6, 21.0, 0.55, 3.0
LEAN, SL = math.atan((A - TP) / (H - 0.5)), math.hypot(1, (A - TP) / (H - 0.5))
def hw(y): return A + (TP - A) * (y - 0.5) / (H - 0.5)
LIFT = [0.5 + (H - 0.5) * i / 6 for i in range(7)]
FACE = at((0, 0.5, A), rx(-LEAN))   # one side's own axes: across it, up along it, out of it
def lattice():
    """a side of the tower, the leg on its right with it: four of them stand round"""
    four('rig', (A, 0.5, A), (TP, H, TP), 0.2, 0.2, FWD)
    if hi():
        box('rig', (A, 0.525, A), (0.46, 0.03, 0.46), 0.004); [nut((A + s * 0.17, 0.54, A + q * 0.17), UP, 0.02, 'galv') for s in (-1, 1) for q in (-1, 1)]
        for y in (6.1, 11.6, 16.4):   # where the leg's lengths are joined
            h = hw(y)
            with frame(at((h, y, h))): box('rig', (0, 0, 0), (0.226, 0.42, 0.226), 0.004); [bolt((s * 0.055, q * 0.075 * k, 0.113), AFT, 0.012, 'galv') for s in (-1, 1) for q in (-1, 1) for k in (1, 2)]; [bolt((0.113, q * 0.075 * k, s * 0.055), OUT, 0.012, 'galv') for s in (-1, 1) for q in (-1, 1) for k in (1, 2)]
    with frame(FACE):
        for i in range(6):
            v0, v1 = (LIFT[i] - 0.5) * SL, (LIFT[i + 1] - 0.5) * SL; h0, h1 = hw(LIFT[i]), hw(LIFT[i + 1]); vc = v0 + (v1 - v0) * h0 / (h0 + h1)
            if hi():
                box('rig', (0, vc - 0.02, 0.104), (0.3, 0.3, 0.012), 0.003, rz(0.785)); [bolt((x, vc - 0.02 + y, 0.11), AFT, 0.012, 'galv') for x, y in ((-0.1, -0.1), (0.1, 0.1), (-0.1, 0.1), (0.1, -0.1))]
            elif near(): [faces('rig', [(x, vc - 0.02 + y, n) for x, y in ((0, -0.21), (0.21, 0), (0, 0.21), (-0.21, 0))], [(0, 1, 2, 3)], lambda _: (0, 0, d)) for n, d in ((0.11, 1), (0.099, -1))]
            if i > 1:
                for s in (-1, 1):
                    P = [(s * (h0 + 0.12), v0 - 0.36), (s * (h0 + 0.07), v0 + 0.3), (s * (h0 - 0.12), v0 + 0.32), (s * (h0 - 0.46), v0 + 0.04), (s * (h0 - 0.46), v0 - 0.15), (s * (h0 - 0.1), v0 - 0.38)]
                    if hi():
                        prism('rig', P[::s], 'z', 0.1, 0.112, 0.003)
                        for x, y in ((0.0, -0.27), (0.0, -0.1), (0.0, 0.08), (0.0, 0.22), (-0.18, 0.1), (-0.26, 0.04), (-0.2, -0.07), (-0.34, -0.07), (-0.17, -0.2)): bolt((s * (h0 + x - y * 0.07), v0 + y, 0.112), AFT, 0.012, 'galv')
                    elif near():
                        for n, d in ((0.112, 1), (0.098, -1)): faces('rig', [(*P[k], n) for k in (0, 1, 3, 4)], [(0, 1, 2, 3)], lambda _: (0, 0, d))
def braces():
    T = [ry(k * math.pi / 2) @ FACE for k in range(4)]
    for i in range(6):
        v0, v1 = (LIFT[i] - 0.5) * SL, (LIFT[i + 1] - 0.5) * SL; h0, h1 = hw(LIFT[i]), hw(LIFT[i + 1]); a, b = Vector((-h0 + 0.06, v0 + 0.04, 0)), Vector((h1 - 0.06, v1 - 0.1, 0))
        bars(f'brace{i}', 'rig', (b - a).length, 0.085 if i < 3 else 0.075, [M @ at((0, 0, n)) @ Matrix.Diagonal((s, 1, 1, 1)) @ along(a, b - a, 0, AFT) for M in T for s, n in ((1, 0.057), (-1, -0.03))])
        if i > 1: bars(f'girt{i}', 'rig', 2 * h0, 0.12, [M @ along((-h0, v0 - 0.06, 0.03), OUT, 0, AFT) for M in T])
def crown():
    # the water table, the crown block's sheaves between their beams, a rail round them, the gin pole over it
    if hi():
        for s in (-1, 1): box('rig', (s * 0.79, H + 0.15, 0), (0.12, 0.3, 1.7), 0.008); box('rig', (0, H + 0.15, s * 0.788), (1.47, 0.29, 0.12), 0.008); box('rig', (s * 0.44, H + 0.42, 0), (0.12, 0.5, 1.5), 0.01); [box('rig', (s * 0.44, H + 0.42, z), (0.18, 0.46, 0.014), 0.002) for z in (-0.6, -0.3, 0.3, 0.6)]; box('mach', (s * 0.44, H + 0.8, 0), (0.17, 0.26, 0.34), 0.03)
        box('trim', (0, H + 0.285, 0), (1.62, 0.02, 1.62), 0.0); box('under', (0, H + 0.03, 0), (1.5, 0.02, 1.5), 0.0); cyl('steel', (-0.6, H + 0.82, 0), (0.6, H + 0.82, 0), 0.05, None, 20)
        for k in range(5): sheave(((k - 2) * 0.15, H + 0.82, 0), 0.38, 0.45, 0.12, OUT, 'mach', False)
    else:
        solid('rig', (0, H + 0.15, 0), (1.7, 0.3, 1.7))
        if kit.Q != 2:
            for s in (-1, 1): solid('rig', (s * 0.44, H + 0.48, 0), (L(0.15, 0.2, 0), 0.4, 1.5), ('y-',))
        if near(): [kit.lathe_as('mach', [(0, -0.06), (0.45, -0.06), (0.45, 0.06), (0, 0.06)], along(((k - 2) * 0.15, H + 0.82, 0), OUT), 9) for k in (0, 2, 4)]
        else: solid('mach', (0, H + 0.76, 0), (0.72, 0.92, 0.8), ('y-',))
    if kit.Q != 2:
        def side_():
            if hi(): rail('trim', (-0.83, H + 0.3, 0.83), (0.83, H + 0.3, 0.83), 0.95, 3, 0.02, True, 0.09, None, (1, 0))
            else: three('trim', (-0.83, H + 1.25, 0.83), (0.83, H + 1.25, 0.83), L(0.024, 0.03, 0)); three('trim', (-0.83, H + 0.3, 0.83), (-0.83, H + 1.25, 0.83), L(0.024, 0.03, 0)); three('trim', (-0.83, H + 0.78, 0.83), (0.83, H + 0.78, 0.83), 0.019) if near() else None
        turns('crownrail', side_, 4)
    for s in (-1, 1): bar_('rig', (s * 0.7, H + 0.3, 0.7), (s * 0.03, H + 2.6, 0.7), 0.09, AFT, AFT)
    bar_('rig', (0, H + 2.6, 0.78), (0, H + 2.6, -0.45), 0.1, OUT)
    if near(): four('rig', (0, H + 2.52, -0.38), (0, H + 1.3, 0.72), 0.05, 0.05)
    if hi(): sheave((0, H + 2.46, -0.36), 0.08, 0.11, 0.05, OUT, 'mach', False); cyl('wire', (0, H + 2.38, -0.36), (0, H + 1.4, -0.1), 0.006, None, 6)
def block():
    # the travelling block on its lines, the hook, the swivel that hangs on it with its hose over to the standpipe
    P = [(-0.1, 12.66), (0.1, 12.66), (0.24, 12.4), (0.24, 11.75), (0.13, 11.42), (-0.13, 11.42), (-0.24, 11.75), (-0.24, 12.4)]
    if hi():
        for s in (-1, 1):
            prism('jack', P, 'x', s * 0.25 - 0.03, s * 0.25 + 0.03, 0.008); lathe('jack', [(0.09, 0), (0.09, 0.02), (0.05, 0.03), (0, 0.03)], along((s * 0.28, 12.07, 0), (s, 0, 0)), 24)
            for k in range(3): prism('ink', [(-0.232, 11.8 + k * 0.24), (0.232, 11.93 + k * 0.24), (0.232, 12.03 + k * 0.24), (-0.232, 11.9 + k * 0.24)], 'x', s * 0.2801 - 0.0005, s * 0.2801 + 0.0009, 0.0)
        box('dark', (0, 12.04, 0), (0.46, 1.1, 0.3), 0.0); [lathe('mach', [(0, 0), (0.27, 0), (0.27, 0.02), (0.23, 0.05), (0.27, 0.08), (0.27, 0.1), (0, 0.1)], along((x - 0.05, 12.07, 0), OUT), 40) for x in (-0.13, 0.0, 0.13)]
        cyl('mach', (0, 11.45, 0), (0, 11.2, 0), 0.1, 0.085, 24, 0.01); prism('mach', [(0.045, 11.25), (0.07, 11.12), (0.17, 11.0), (0.2, 10.86), (0.13, 10.72), (0, 10.67), (-0.13, 10.72), (-0.2, 10.85), (-0.16, 10.98), (-0.11, 10.96), (-0.12, 10.86), (-0.07, 10.79), (0, 10.77), (0.08, 10.8), (0.1, 10.88), (0.06, 10.98), (-0.04, 11.1), (-0.045, 11.25)][::-1], 'x', -0.05, 0.05, 0.02)
        lathe('mach', [(0.05, 9.4), (0.09, 9.42), (0.09, 9.62), (0.17, 9.7), (0.19, 9.76), (0.19, 10.12), (0.13, 10.24), (0.05, 10.28), (0.05, 10.4)], Y_, 32); tube('mach', [(-0.16, 10.0, 0), (-0.19, 10.5, 0), (-0.05, 10.78, 0), (0.05, 10.78, 0), (0.19, 10.5, 0), (0.16, 10.0, 0)], 0.028, 0.1, 12); tube('mach', [(0, 10.35, 0), (0, 10.52, -0.02), (0, 10.5, -0.3), (0, 10.3, -0.36)], 0.05, 0.1, 16)
    else:
        prism('jack', P if near() else [P[k] for k in (0, 2, 4, 6)] if kit.Q == 1 else [(-0.2, 12.6), (0.2, 12.6), (0.2, 11.45), (-0.2, 11.45)], 'x', -0.28, 0.28, 0.0)
        if near(): prism('mach', [(0.07, 11.42), (0.19, 10.95), (0.14, 10.72), (-0.14, 10.72), (-0.19, 10.95), (-0.07, 11.42)][::-1], 'x', -0.06, 0.06, 0.0)
        elif kit.Q == 1: three('mach', (0, 11.42, 0), (0, 10.2, 0), 0.09)
        kit.lathe_as('mach', L([(0, 9.4), (0.09, 9.42), (0.09, 9.62), (0.19, 9.74), (0.19, 10.12), (0.05, 10.3), (0.05, 10.72)], [(0, 9.4), (0.19, 9.75), (0.19, 10.12), (0.05, 10.3)], [(0, 9.4), (0.17, 9.8), (0, 11.4)]), Y_, L(7, 5, 3))
    lines = ((-0.18, 0.12), (-0.06, 0.12), (0.06, 0.12), (0.18, 0.12), (-0.12, -0.12), (0.0, -0.12), (0.12, -0.12), (0.18, -0.12))
    for x, z in lines[::L(1, 2, 4)] if not hi() else lines: (cyl('wire', (x, H + 0.5, z * 2.4), (x * 0.8, 12.5, z), 0.012, None, 8) if hi() else three('wire', (x, H + 0.5, z * 2.4), (x * 0.8, 12.5, z), L(0.013, 0.018, 0.026)))
    # the standpipe up the left leg at the back, the hose hanging between
    top = Vector((-1.5, 10.2, -1.32)); foot = Vector((-hw(3.9) + 0.24, 3.9, -hw(3.9) + 0.3))
    Q_ = [Vector((0, 10.34, -0.36)), Vector((-0.06, 9.4, -0.42)), Vector((-0.28, 8.35, -0.56)), Vector((-0.62, 7.8, -0.78)), Vector((-0.98, 7.95, -1.0)), Vector((-1.26, 8.7, -1.18)), top + Vector((0.17, -0.2, 0.09))]
    if hi():
        cyl('pipe', foot, top, 0.055, None, 24); tube('pipe', [top - Vector((0, 0.05, 0)), top + Vector((0.0, 0.2, 0.0)), top + Vector((0.15, 0.2, 0.08)), top + Vector((0.17, -0.2, 0.09))], 0.055, 0.1, 20); P = fillet(Q_, 0.5, 8); sweep('rubber', P, circ(0.055, 16)); [lathe('steel', [(0.07, 0), (0.07, 0.24), (0.058, 0.25)], along(a, b - a), 20) for a, b in ((P[0], P[2]), (P[-1], P[-3]))]
        for y in (5.2, 6.8, 8.4): p = foot.lerp(top, (y - 3.9) / 6.3); box('rig', p + Vector((-0.1, 0, -0.1)), (0.22, 0.06, 0.05), 0.004, ry(-0.785))
        lathe('vred', [(0.11, 0), (0.11, 0.24)], along(foot + Vector((0.02, 0.5, 0.02)), top - foot), 20); blob(foot + Vector((0.1, 0.0, 0.16)), UP, 0.3, 3)
    elif kit.Q != 2:
        three('pipe', foot, top + Vector((0.05, 0.2, 0)), L(0.062, 0.07, 0), L(4, 3, 3)); wire('rubber', [top + Vector((0.05, 0.2, 0.03)), *Q_[::-1]] if near() else [top + Vector((0.05, 0.2, 0.03)), Q_[5], Q_[3], Q_[1], Q_[0]], L(0.062, 0.07, 0), L(4, 3, 3))
def board_():
    # the derrickman's board four lifts up: its floor, the fingers the pipe is racked between, a windbreak of old sheets round it
    y = LIFT[4] + 0.06; h = hw(y)
    if hi():
        for i in range(5): box('plank', (0, y - 0.03, -h + 0.13 + i * 0.125), (2 * h - 0.1, 0.045, 0.118), 0.004)
        for i in range(8): box('trim', (-0.96 + i * 0.274, y - 0.03, -0.2), (0.05, 0.06, 0.74), 0.004) if abs(-0.96 + i * 0.274) > 0.3 else None
        for s in (-1, 1): box('rig', (s * (h - 0.06), y - 0.1, -h / 2 + 0.1), (0.08, 0.12, h), 0.004)
    else:
        solid('plank', (0, y - 0.03, -h + 0.38), (2 * h - 0.1, 0.06, 0.62), () if near() else ('z-',))
        if near(): [solid('trim', (-0.96 + i * 0.274, y - 0.03, -0.2), (0.05, 0.06, 0.74), ('z-',)) for i in (0, 1, 2, 5, 6, 7)]
    if kit.Q == 2: return
    def sheet_(w, seed):   # upright sheets on two rails, w wide, the face's middle at x 0
        if hi():
            q = random.Random(seed); n = max(1, round(w / 0.62))
            for k in range(n):
                x0 = -w / 2 + w * k / n; e = q.uniform(-0.05, 0.05); V, m = [], 40
                for j in range(m + 1): x = x0 + (w / n + 0.03) * j / m; z = 0.012 * math.cos(j / m * math.tau * 8) + (0.006 if k % 2 else 0.0); V += [(x, e, z), (x, 1.75 + e + q.uniform(-0.004, 0.004), z)]
                fs = [(2 * j, 2 * j + 2, 2 * j + 3, 2 * j + 1) for j in range(m)]; faces('tinr', V, fs, lambda _: AFT); faces('tinr', [(a, b, c - 0.003) for a, b, c in V], fs, lambda _: FWD)
            for v in (0.3, 1.45): box('rig', (0, v, -0.045), (w, 0.05, 0.05), 0.003)
        else: [faces('tinr', [(-w / 2, 0, z), (w / 2, 0, z), (w / 2, 1.75, z), (-w / 2, 1.75, z)], [(0, 1, 2, 3)], lambda _: (0, 0, d)) for z, d in ((0.014, 1), (-0.03, -1))]
    with stand():
        with frame(at((0, y + 0.02, -h + 0.0), ry(math.pi) @ rx(-LEAN)) @ at((0, 0, 0.13))): sheet_(2.0, 5)
        for s in (-1, 1):
            with frame(at((s * h, y + 0.02, -h + 0.62), ry(s * math.pi / 2) @ rx(-LEAN)) @ at((0, 0, 0.13))): sheet_(1.05, 6 + s)
def climb():
    # a ladder up the left side, from the lift over the floor to the board (its lowest length drawn up)
    with frame(ry(-math.pi / 2) @ FACE @ at((0.35, 0, 0.17))):
        v0, v1 = (7.0 - 0.5) * SL, (LIFT[4] + 0.9 - 0.5) * SL
        for s in (-1, 1): (box('trim', (s * 0.2, (v0 + v1) / 2, 0), (0.014, v1 - v0, 0.055), 0.002) if hi() else four('trim', (s * 0.2, v0, 0), (s * 0.2, v1, 0), L(0.03, 0.05, 0), 0.055, AFT) if near() else three('trim', (s * 0.2, v0, 0), (s * 0.2, v1, 0), 0.032) if kit.Q == 1 else None)
        if near():
            for i in range(24): v = v0 + 0.15 + i * (v1 - v0 - 0.3) / 23; cyl('trim', (-0.2, v, 0), (0.2, v, 0), 0.0125, None, 10) if hi() else three('trim', (-0.2, v, 0), (0.2, v, 0), 0.0155)
        if hi(): [box('rig', (s * 0.2, (LIFT[k] - 0.5) * SL - 0.06, -0.05), (0.03, 0.05, 0.12), 0.003) for s in (-1, 1) for k in (2, 3, 4)]
def railing(a, b, posts, toe=True):
    a, b = Vector(a), Vector(b); u = Vector((0, 1.05, 0)); n = (b - a).cross(u).normalized()
    if hi(): rail('trim', a, b, 1.05, posts, 0.023, True, 0.12); return
    three('trim', a + u, b + u, L(0.027, 0.034, 0.045))
    if kit.Q != 2: three('trim', a + u * 0.52, b + u * 0.52, L(0.022, 0.03, 0))
    for i in range(0, posts, L(1, 2, posts - 1)): p = a.lerp(b, i / (posts - 1)); three('trim', p, p + u, L(0.025, 0.032, 0.045))
    if near() and toe: [faces('trim', [a + n * 0.006 * d, b + n * 0.006 * d, b + n * 0.006 * d + Vector((0, 0.12, 0)), a + n * 0.006 * d + Vector((0, 0.12, 0))], [(0, 1, 2, 3)], lambda _: n * d) for d in (-1, 1)]
def floor_():
    # the footing's face over the game's block, stained; the posts, their braces
    f = 3.215
    if hi():
        box('conc', (0, 0.0575, 0), (2 * f, 0.915, 2 * f), 0.02, None, None, 3); box('trim', (0, 0.52, 0), (1.9, 0.03, 1.9), 0.004); [box('dark', (x, 0.533, 0), (0.012, 0.006, 1.8), 0.0) for x in np.linspace(-0.88, 0.88, 23)]
        lathe('pipe', [(0.3, 0.52), (0.3, 0.56), (0, 0.56)], Y_, 32); [bolt((math.sin(a) * 0.26, 0.56, math.cos(a) * 0.26), UP, 0.014, 'galv') for a in np.arange(12) * math.tau / 12]
        for x, z, r_, s, m in ((0.9, 1.25, 0.55, 11, 'stain'), (0.72, 1.15, 0.34, 12, 'crude'), (-1.5, -0.6, 0.6, 13, 'stain'), (-1.3, -0.7, 0.22, 14, 'crude'), (1.9, -1.8, 0.4, 15, 'stain'), (-2.2, 2.0, 0.3, 16, 'stain')): blob((x, 0.515, z), UP, r_, s, m, 0.0015 if m == 'crude' else 0.0008)
        for x, w, l in ((-1.7, 0.09, 0.5), (0.4, 0.05, 0.36), (0.62, 0.11, 0.6), (2.0, 0.05, 0.3)): [drip((s * (x if s > 0 else x * 0.7), 0.495, s * f), (0, 0, s), w, l, 'stain' if w < 0.08 else 'crude') for s in (-1, 1)]
    else:
        def side_():   # (one half, laid down twice)
            faces('conc', [(-f, 0.515, 0), (f, 0.515, 0), (f, 0.515, f), (-f, 0.515, f)], [(0, 1, 2, 3)], lambda _: UP); faces('conc', [(-f, -0.25, f), (f, -0.25, f), (f, 0.515, f), (-f, 0.515, f)], [(0, 1, 2, 3)], lambda _: AFT)
            for s in (-1, 1): faces('conc', [(s * f, -0.25, 0), (s * f, -0.25, f), (s * f, 0.515, f), (s * f, 0.515, 0)], [(0, 1, 2, 3)], lambda _: (s, 0, 0))
        turns('foot', side_, 2)
    c = F - 0.2
    def post():
        if hi():
            box('trim', (c, 2.06, c), (0.35, 3.09, 0.35), 0.008); box('trim', (c, 0.535, c), (0.56, 0.04, 0.56), 0.004); [nut((c + s * 0.22, 0.555, c + q * 0.22), UP, 0.022, 'galv') for s in (-1, 1) for q in (-1, 1)]
            for y in (0.85, 3.3): box('trim', (c, y, c), (0.39, 0.02, 0.39), 0.002)
        else: solid('trim', (c, 2.05, c), (0.35, 3.1, 0.35), ('y-', 'y+'))
    quarters('post', post)
    for s in (-1, 1):
        d = Vector((0, 2.95, 2 * c)); bars('sub', 'trim', d.length, 0.1, [Matrix.Diagonal((s, 1, q, 1)) @ along((c + 0.03 * q, 0.6, -c), d, 0, OUT) for q in (-1, 1)] + [Matrix.Diagonal((1, 1, s, 1)) @ ry(math.pi / 2) @ along((-c, 0.6, -c), d, 0, OUT)])
    # the floor: its edge beams, steel plates round the planked middle, the rotary table, what's been spilt
    if hi():
        for s in (-1, 1):
            for M in (Matrix.Identity(4), ry(math.pi / 2)):
                with frame(M): e = 0.0 if M[0][0] > 0.5 else 0.084; box('trim', (0, 3.75, s * (F - 0.02)), (2 * F - e, 0.27, 0.04), 0.004); [box('trim', (0, y - e * 0.01, s * (F - 0.06)), (2 * F - 3 * e, 0.028, 0.12), 0.004) for y in (3.614, 3.886)]; [box('trim', (x, 3.75, s * (F - 0.006)), (0.02, 0.25, 0.012), 0.002) for x in np.linspace(-2.6, 2.6, 7)]
        box('under', (0, 3.68, 0), (5.9, 0.04, 5.9), 0.0); [box('trim', (x, 3.63, 0), (0.12, 0.06, 5.86), 0.004) for x in np.linspace(-2.4, 2.4, 7)]; box('dark', (0, 3.86, 0), (5.9, 0.04, 5.9), 0.0)
        q = random.Random(2)
        for i in range(4):
            for j in range(4):
                if not (0 < i < 3 and 0 < j < 3): box('plate', (-2.22 + i * 1.48, 3.89 + q.uniform(-0.002, 0.001), -2.22 + j * 1.48), (1.473, 0.02, 1.473), 0.003); [bolt((-2.22 + i * 1.48 + a * 0.68, 3.9, -2.22 + j * 1.48 + b * 0.68), UP, 0.009, 'galv', False) for a in (-1, 1) for b in (-1, 1)]
        for k in range(12): box('plankx', (0, 3.888 + q.uniform(-0.004, 0.002), -1.355 + k * 0.2464), (2.95, 0.026, 0.238), 0.006)
        lathe('mach', [(0.62, 3.9), (0.62, 3.955), (0.6, 3.965), (0.47, 3.967), (0.46, 3.955), (0.3, 3.955), (0.29, 3.967), (0.16, 3.967), (0.14, 3.93), (0, 3.93)], Y_, 56); [bolt((math.sin(a) * 0.54, 3.967, math.cos(a) * 0.54), UP, 0.014, 'steel') for a in np.arange(8) * math.tau / 8]; [box('mach', (math.sin(a) * 0.38, 3.96, math.cos(a) * 0.38), (0.05, 0.016, 0.1), 0.003, ry(a)) for a in np.arange(4) * math.tau / 4 + 0.4]
        lathe('pipe', [(0.13, 3.9), (0.13, 3.925), (0.1, 3.925), (0.09, 3.9)], at((0.0, 0, 1.18), Y_), 28)
        for x, z, r_, s, m in ((0.35, 0.75, 0.6, 21, 'stain'), (0.55, 0.62, 0.26, 22, 'crude'), (-0.8, -0.35, 0.42, 23, 'stain'), (-1.7, 1.9, 0.3, 24, 'stain'), (0.1, 2.3, 0.5, 25, 'stain'), (0.2, 2.45, 0.16, 26, 'crude')): blob((x, 3.9035, z), UP, r_, s, m, 0.0016 if m == 'crude' else 0.0008)
        for k in range(8): prism('yellow' if k % 2 else 'ink', [(-0.8 + k * 0.2, F - 0.12), (-0.6 + k * 0.2, F - 0.12), (-0.56 + k * 0.2, F - 0.01), (-0.76 + k * 0.2, F - 0.01)], 'y', 3.9, 3.9012, 0.0)
        [drip((x, 3.88, F), AFT, w, l, 'stain') for x, w, l in ((0.95, 0.08, 0.26), (-1.3, 0.05, 0.2), (1.9, 0.06, 0.24))]
    else:
        solid('trim', (0, 3.75, 0), (2 * F, 0.3, 2 * F), ('y-', 'y+')); solid('plate', (0, 3.75, 0), (2 * F, 0.3, 2 * F), ('y-', 'x-', 'x+', 'z-', 'z+')); solid('under', (0, 3.75, 0), (2 * F, 0.3, 2 * F), ('y+', 'x-', 'x+', 'z-', 'z+'))
        if near(): kit.lathe_as('mach', [(0.62, 3.89), (0.62, 3.962), (0, 3.962)], Y_, 12)
    with stand():
        railing((-F + 0.03, 3.9, -F + 0.03), (-F + 0.03, 3.9, -0.7), 3); railing((-F + 0.03, 3.9, 0.02), (-F + 0.03, 3.9, F - 0.03), 4); railing((-F + 0.03, 3.9, -F + 0.03), (2.34, 3.9, -F + 0.03), 6)
        # the stairs down the side: a tread wherever the game has its step
        x0 = -F - 0.55; a, b = Vector((x0, 3.9, -0.6)), Vector((x0, 0.0, 4.4)); d = b - a
        for k in range(10):
            p = a.lerp(b, (k + 0.5) / 10)
            def tread():
                if hi(): grating('galv', -0.43, 0.43, -0.14, 0.14, 0.025, 0.03, 0.04); box('galv', (0, 0.005, 0.142), (0.86, 0.045, 0.01), 0.002); [box('trim', (s * 0.432, 0.0, 0), (0.008, 0.09, 0.26), 0.001) for s in (-1, 1)]
                else: solid('galv', (0, 0, 0), (0.9, 0.05, 0.29), L(('x-', 'x+'), ('x-', 'x+', 'z-'), ('x-', 'x+', 'z-', 'y-')))
            stamp('tread', tread, at(p))
        for s in (-1, 1):
            e = Vector((s * 0.462, 0, 0))
            if hi(): four('trim', a + e - d * 0.02, b + e + d * 0.05, 0.03, 0.24); [four('trim', a + e + Vector((0, q * 0.12, 0)) - d * 0.02, b + e + Vector((0, q * 0.12, 0)) + d * 0.05, 0.06, 0.014) for q in (-1, 1)]
            elif kit.Q != 2: four('trim', a + e - d * 0.02, b + e + d * 0.05, 0.05, 0.25)
            else: strip('trim', a + e, b + e + d * 0.04, 0.24, OUT)
        e, u = Vector((-0.48, 0, 0)), Vector((0, 1.0, 0)); rod_('trim', a + e + u, b + e + u, 0.022)
        if kit.Q != 2: rod_('trim', a + e + u * 0.52, b + e + u * 0.52, 0.018)
        for k in range(L(5, 3, 2)): p = a.lerp(b, k / (L(5, 3, 2) - 1)) + e; rod_('trim', p, p + u, 0.021)
def ramp():
    # the V-door's ramp: a plate with cleats across it between two channels, worn where the pipe's been dragged; two trestles
    ph = math.atan2(3.9, 8.0); l = math.hypot(3.9, 8.0)
    with frame(at((0, 3.96, F), rx(ph))):
        if hi():
            box('plate', (0, -0.02, l / 2), (1.5, 0.03, l), 0.003); [box('trim', (0, 0.0, 0.28 + k * 0.42), (1.48, 0.024, 0.045), 0.004) for k in range(21)]
            for s in (-1, 1): box('trim', (s * 0.77, -0.05, l / 2), (0.05, 0.22, l), 0.004); [box('trim', (s * 0.785, y, l / 2), (0.09, 0.016, l), 0.003) for y in (0.06, -0.16)]; box('steel', (s * 0.33, 0.008, l / 2), (0.09, 0.016, l - 0.3), 0.004)
            [box('trim', (0, -0.09, 0.6 + k * 1.1), (1.5, 0.11, 0.06), 0.004) for k in range(8)]; blob((0.1, 0.0, 1.4), UP, 0.34, 31, 'stain', 0.013, 1.0); blob((0.05, 0.0, 1.2), UP, 0.14, 32, 'crude', 0.0135)
        else:
            def half(): faces('plate', [(0, 0, 0), (0.75, 0, 0), (0.75, 0, l), (0, 0, l)], [(0, 1, 2, 3)], lambda _: UP); solid('trim', (0.785, -0.05, l / 2), (0.09, 0.23, l), ('y-',) if kit.Q != 2 else ('z-', 'y-', 'z+'))
            halves('ramp', half); faces('under', [(-0.8, -0.1, 0), (0.8, -0.1, 0), (0.8, -0.1, l), (-0.8, -0.1, l)], [(0, 1, 2, 3)], lambda _: DOWN)
    for z in (6.0, 8.6) if kit.Q != 2 else ():
        y = 3.96 - (z - F) * 3.9 / 8.0 - 0.2
        for s in (-1, 1): bar_('trim', (s * 0.62, y, z), (s * 0.82, -0.5, z), 0.1, AFT, AFT)
        bar_('trim', (-0.7, y * 0.5, z), (0.7, y * 0.5, z), 0.08, AFT, AFT)
        if near() and y > 1.5: four('trim', (-0.76, 0.1, z), (0.68, y * 0.5 - 0.02, z), 0.05, 0.05)
def doghouse():
    X0, X1, Y0, Y1, Z0, Z1 = 2.4, 5.0, 3.9, 6.3, -3.0, -0.4; cx, cz = 3.7, -1.7
    # what carries it past the floor's edge
    if hi(): [box('trim', (4.0, 3.79, z), (2.05, 0.2, 0.09), 0.005) for z in (-2.94, -1.7, -0.46)]; box('trim', (4.96, 3.79, cz), (0.08, 0.2, 2.6), 0.005); box('under', (4.0, 3.87, cz), (2.0, 0.04, 2.5), 0.0)
    else: solid('trim', (4.0, 3.79, cz), (2.0, 0.2, 2.6), ('x-', 'y+', 'y-')); solid('under', (4.0, 3.79, cz), (2.0, 0.2, 2.6), ('x-', 'x+', 'z-', 'z+', 'y+'))
    bars('strut', 'trim', math.hypot(1.8, 2.0), 0.1, [along((4.75, 3.7, z), (-1.8, -2.0, 0), 0, AFT) for z in (-2.7, -0.7)])
    if hi():
        box('dark', (cx, 5.1, cz), (2.52, 2.36, 2.52), 0.0)
        def wall(w, holes, k):   # upright box-ribbed sheets, a trim along its foot
            q = random.Random(k); us = [-w / 2] + [-w / 2 + w * i / 4 for i in range(1, 4)] + [w / 2]; vs = [0.0, 2.4]
            for h in holes: us += [h[0], h[1]]; vs += [h[2], h[3]]
            grid('clad', us, vs, holes, lambda u, v: (u, v, -0.012), AFT); n = round(w / 0.13)
            for i in range(n):
                u = -w / 2 + w * (i + 0.5) / n; ys = [0.03]
                for h in sorted((h for h in holes if h[0] - 0.05 < u < h[1] + 0.05), key=lambda h: h[2]): ys += [h[2] - 0.05, h[3] + 0.05]
                ys.append(2.38)
                for y0, y1 in zip(ys[::2], ys[1::2]):
                    if y1 - y0 > 0.05: prism('clad', [(u - 0.036, -0.013), (u - 0.024, 0.006), (u + 0.024, 0.006), (u + 0.036, -0.013)][::-1], 'y', y0, y1, 0.0, M=Matrix.Identity(4))
            box('trim', (0, 0.05, -0.002), (w, 0.1, 0.024), 0.003); [box('clad', (s * (w / 2 - 0.035), 1.2, -0.0), (0.07, 2.4, 0.024), 0.003) for s in (-1, 1)]
            [screw((-w / 2 + 0.12 + i * 0.26, v, -0.011), AFT, 0.007, 'galv') for i in range(int((w - 0.2) / 0.26) + 1) for v in (0.2, 1.3, 2.3) if not any(h[0] - 0.08 < -w / 2 + 0.12 + i * 0.26 < h[1] + 0.08 and h[2] - 0.08 < v < h[3] + 0.08 for h in holes)]
        def window(u0, u1, v0, v1):
            box('glass', ((u0 + u1) / 2, (v0 + v1) / 2, -0.035), (u1 - u0, v1 - v0, 0.01), 0.0); [box('trim', c_, s_, 0.004) for c_, s_ in (((u0, (v0 + v1) / 2, 0), (0.06, v1 - v0 + 0.06, 0.05)), ((u1, (v0 + v1) / 2, 0), (0.06, v1 - v0 + 0.06, 0.05)), (((u0 + u1) / 2, v0, 0.01), (u1 - u0 + 0.1, 0.05, 0.08)), (((u0 + u1) / 2, v1, 0), (u1 - u0 + 0.06, 0.06, 0.05)), (((u0 + u1) / 2, (v0 + v1) / 2, -0.01), (0.03, v1 - v0, 0.03)))]
            for s in (-1, 1): drip(((u0 + u1) / 2 + s * (u1 - u0) * 0.5, v0 - 0.02, 0.008), AFT, 0.06, 0.55, 'rusty', 0.001)
        # (the door's side, looking at the drilling floor; the front; the back; the far side)
        with frame(at((X0, Y0, cz), ry(-math.pi / 2))):
            D = (-0.5, 0.4, 0.06, 1.98); wall(2.6, [D, (0.68, 1.12, 1.05, 1.7)], 1); window(0.68, 1.12, 1.05, 1.7)
            for c_, s_ in (((D[0], 1.02, 0), (0.07, 1.96, 0.05)), ((D[1], 1.02, 0), (0.07, 1.96, 0.05)), ((-0.05, 2.0, 0), (0.97, 0.07, 0.05))): box('trim', c_, s_, 0.004)
            box('trim', (-0.05, 1.02, -0.012), (0.86, 1.9, 0.03), 0.004); [box('trim', (-0.05, v, 0.005), (0.66, h_, 0.012), 0.004) for v, h_ in ((0.45, 0.6),)]; box('glass', (-0.05, 1.45, 0.004), (0.4, 0.44, 0.004), 0.0); [box('trim', c_, s_, 0.002) for c_, s_ in (((-0.26, 1.45, 0.008), (0.03, 0.5, 0.012)), ((0.16, 1.45, 0.008), (0.03, 0.5, 0.012)), ((-0.05, 1.23, 0.008), (0.45, 0.03, 0.012)), ((-0.05, 1.67, 0.008), (0.45, 0.03, 0.012)))]
            handle((0.28, 0.92, 0.0), (0.28, 1.08, 0.0), AFT, 0.05, 0.009, 'steel'); [hinge((-0.49, v, 0.012), (-0.49, v + 0.12, 0.012), AFT, 0.014, 3, 'steel') for v in (0.3, 1.0, 1.65)]
            prism('yellow', [(-1.08, 1.3), (-0.72, 1.3), (-0.9, 1.6)], 'z', 0.008, 0.012, 0.002); prism('ink', [(-0.925, 1.39), (-0.885, 1.39), (-0.875, 1.5), (-0.935, 1.5)], 'z', 0.012, 0.0126, 0.0); lathe('ink', [(0.018, 0), (0.018, 0.0006), (0, 0.0006)], along((-0.905, 1.355, 0.012), AFT), 16)
            cyl('vred', (-0.9, 0.42, 0.03), (-0.9, 0.84, 0.03), 0.055, None, 20, 0.015); box('dark', (-0.9, 0.89, 0.03), (0.05, 0.08, 0.05), 0.006); box('steel', (-0.9, 0.62, 0.02), (0.13, 0.03, 0.05), 0.003)
        with frame(at((cx, Y0, Z1))): W = (-0.75, 0.75, 1.0, 1.75); wall(2.6, [W], 2); window(*W)
        with frame(at((cx, Y0, Z0), ry(math.pi))): W = (-0.6, 0.6, 1.05, 1.75); wall(2.6, [W], 3); window(*W)
        with frame(at((X1, Y0, cz), ry(math.pi / 2))): wall(2.6, [], 4)
        # the roof, its edges rusting, the sheets' laps across it
        box('clad', (cx, Y1 + 0.07, cz), (2.88, 0.12, 2.88), 0.008); [box('clad', (cx - 1.42 + i * 0.355, Y1 + 0.135, cz), (0.05, 0.02, 2.86), 0.004) for i in range(9)]; box('trim', (cx, Y1 - 0.0, cz), (2.72, 0.05, 2.72), 0.004); blob((cx + 0.6, Y1 + 0.131, cz + 0.5), UP, 0.7, 41, 'sand', 0.0008); blob((cx - 0.7, Y1 + 0.131, cz - 0.7), UP, 0.5, 42, 'sand', 0.0008)
    else:
        solid('clad', (cx, 5.1, cz), (2.6, 2.4, 2.6), ('y-', 'y+')); solid('clad', (cx, Y1 + 0.07, cz), (2.9, 0.16, 2.9), ('y-',)); solid('under', (cx, Y1 + 0.07, cz), (2.9, 0.16, 2.9), ('x-', 'x+', 'z-', 'z+', 'y+'))
    # the cooler on its far wall, the stove pipe, a whip aerial
    if hi():
        box('white_', (5.17, 5.0, -2.2), (0.34, 0.5, 0.7), 0.014); box('dark', (5.341, 5.0, -2.28), (0.006, 0.4, 0.42), 0.0); [box('white_', (5.346, 4.83 + k * 0.042, -2.28), (0.01, 0.014, 0.42), 0.002) for k in range(9)]; [box('dark', (5.343, 4.9 + k * 0.05, -1.95), (0.004, 0.016, 0.12), 0.0) for k in range(4)]; [box('trim', (5.17, 4.73, z), (0.36, 0.04, 0.04), 0.003) for z in (-2.45, -1.95)]
        cyl('tinr', (4.6, 6.35, -0.8), (4.6, 7.15, -0.8), 0.075, None, 28); lathe('tinr', [(0.15, 0.0), (0.02, 0.09), (0, 0.09)], at((4.6, 7.2, -0.8), Y_), 28); lathe('trim', [(0.14, 0), (0.09, 0.05), (0.076, 0.05)], at((4.6, 6.44, -0.8), Y_), 28); cyl('coal', (2.75, 6.4, -2.75), (2.75, 8.6, -2.75), 0.011, 0.005, 10); box('coal', (2.75, 6.5, -2.75), (0.08, 0.14, 0.08), 0.008)
    elif kit.Q != 2:
        solid('white_', (5.17, 5.0, -2.2), (0.34, 0.5, 0.7), ('x-',)); kit.lathe_as('tinr', [(0.08, 6.44), (0.08, 7.18), (0.15, 7.2), (0, 7.29)] if near() else [(0.09, 6.44), (0.1, 7.2), (0, 7.29)], at((4.6, 0, -0.8), Y_), L(7, 4, 3))
        if near(): three('coal', (2.75, 6.45, -2.75), (2.75, 8.6, -2.75), 0.012)
def derrick():
    with stand(): turns('lattice', lattice, 4); braces(); crown(); block(); board_(); climb()
    floor_()
    with stand(): ramp()
    doghouse()
    # floodlights on the second lift, over the floor
    if near():
        for s in (-1, 1):
            M = at((s * 1.2, LIFT[2] - 0.25, hw(LIFT[2]) - 0.12)) @ rx(math.pi * 0.72) @ rz(0)
            with frame(M): (box('mach', (0, 0, 0), (0.34, 0.26, 0.14), 0.014), box('glass', (0, 0, 0.071), (0.29, 0.21, 0.004), 0.0), box('mach', (0, 0, -0.1), (0.3, 0.04, 0.08), 0.004)) if hi() else solid('mach', (0, 0, 0), (0.34, 0.26, 0.145))
    # sand blown up against the footing, on two sides
    if kit.Q != 2:
        q = random.Random(9); n = L(9, 5, 0) if not hi() else 60
        def ridge(M, x0, x1, top, out, seed):
            f = lambda x: math.sin(math.pi * min(1, max(0, (x - x0) / (x1 - x0)))) ** 0.7 * (0.8 + 0.2 * math.sin(x * 2.3 + seed)); rows = []
            for i in range(n + 1): x = x0 + (x1 - x0) * i / n; k = f(x); rows.append([(x, top * k - 0.02, 3.2), (x, top * k * 0.45 - 0.02, 3.2 + out * k * 0.45), (x, -0.12, 3.24 + out * (0.15 + k))])
            with frame(M): dune('sand', rows)
        ridge(ry(math.pi), -3.1, 2.2, 0.2, 0.75, 1.0); ridge(ry(math.pi / 2), 0.12, 3.1, 0.17, 0.6, 2.0)   # (both against the footing's second half: the first gives both their texture)

# ---- the tank -------------------------------------------------------------------------------------------------------------------------------
def pa(a, r, y): return Vector((math.cos(a) * r, y, math.sin(a) * r))
def shell():
    """a third of it (120 degrees about +z): the plates of its five courses, the stiffener, the curb, the roof's plates, the ring it stands on"""
    a = math.pi / 3
    if hi():
        n = 40; arc('dark', [(3.982, 0.1), (3.982, 7.95)], -a, a, n)
        for k in range(5):
            y0, y1 = 0.12 + (7.9 - 0.12) * k / 5, 0.12 + (7.9 - 0.12) * (k + 1) / 5; r = 4.0 - k * 0.0012; E = [-a, 0, a] if k % 2 else [-a, -a / 2, a / 2, a]
            for e0, e1 in zip(E, E[1:]): arc('shell', [(r - 0.014, y0 + 0.002), (r, y0 + 0.002), (r, y1 - 0.002), (r - 0.014, y1 - 0.002)], e0 + 0.0004, e1 - 0.0004, max(8, round(n * (e1 - e0) / (2 * a)))) ; arc('shell', [(r - 0.004, y0), (r + 0.0045, y0), (r + 0.0045, y1), (r - 0.004, y1)], e0 - 0.0014, e0 + 0.0014, 1)
            if k: arc('shell', [(r - 0.003, y0 - 0.009), (r + 0.006, y0 - 0.004), (r + 0.006, y0 + 0.004), (r - 0.003, y0 + 0.009)], -a, a, n)
        arc('shell', [(3.99, 0.12), (4.075, 0.12), (4.075, 0.134), (4.004, 0.142)], -a, a, n)
        arc('shell', [(3.99, 6.24), (4.09, 6.24), (4.09, 6.36), (4.08, 6.36), (4.08, 6.252), (3.99, 6.25)], -a, a, n, True); [arc('shell', [(3.99, 6.25), (4.075, 6.25), (4.075, 6.35), (3.99, 6.37)], t - 0.0015, t + 0.0015, 1) for t in np.linspace(-a, a, 9)[:-1]]; arc('shell', [(4.08, 6.355), (3.99, 6.375)], -a, a, n)
        arc('shell', [(3.99, 7.79), (4.0, 7.79), (4.01, 7.86), (4.08, 7.87), (4.08, 7.985), (4.0, 7.99)], -a, a, n)
        for k in range(4):
            e0, e1 = -a + 2 * a * k / 4, -a + 2 * a * (k + 1) / 4; o = 0.006 * (k % 2); arc('roofp', [(4.085, 7.98 + o), (4.085, 7.992 + o), (0.3, 9.03 + o)], e0, e1, n // 4); arc('roofp', [(4.08, 8.0 + o), (0.3, 9.038 + o)], e0 - 0.0035, e0 + 0.0035, 1)
        for r in (1.6, 2.9): y = 7.992 + (4.085 - r) * 0.2742; arc('roofp', [(r + 0.02, y - 0.002), (r + 0.01, y + 0.007), (r - 0.01, y + 0.01), (r - 0.02, y + 0.008)], -a, a, n)
        arc('conc', [(4.35, -0.55), (4.35, 0.1), (4.33, 0.12), (3.96, 0.12)], -a, a, n)
    else:
        n = L(14, 8, 6); prof = L([(4.0, 0.12), (4.0, 6.2), (4.092, 6.34), (4.0, 6.38), (4.0, 7.78), (4.085, 7.86), (4.085, 7.99)], [(4.0, 0.12), (4.0, 6.2), (4.092, 6.34), (4.0, 6.38), (4.0, 7.8), (4.085, 7.99)], [(4.0, 0.1), (4.0, 7.85), (4.07, 7.99)])
        arc('shell', prof, -a, a, n); arc('roofp', [(prof[-1][0], 7.99), (0, L(9.09, 9.09, 9.06))], -a, a, n)
        arc('conc', [(4.35, -0.55), (4.35, 0.12), (3.98, 0.12)], -a, a, L(10, 6, 5)) if kit.Q != 2 else arc('conc', [(4.35, -0.3), (4.35, 0.12), (3.95, 0.12)], -a, a, 5)
def nozzle():
    """an outlet, its axis along +x from the tank's middle: the plate round it, the gate valve with its wheel, the flange, the tray that catches its drips"""
    y = 0.7
    if hi():
        arc('shell', [(3.99, 0.15), (4.012, 0.15), (4.012, 1.42), (3.99, 1.42)], math.pi / 2 - 0.155, math.pi / 2 + 0.155, 12); arc('shell', [(4.0, 0.14), (4.018, 0.15), (4.018, 0.17), (4.0, 0.18)], math.pi / 2 - 0.157, math.pi / 2 + 0.157, 12)
        ring('shell', (4.016, y, 0), OUT, 0.19, 0.012, 40, 8); cyl('pipe', (3.98, y, 0), (4.47, y, 0), 0.17, None, 40)
        for x in (4.13, 4.33): lathe('pipe', [(0.17, 0), (0.262, 0.0), (0.262, 0.032), (0.17, 0.034)], along((x, y, 0), OUT), 40); [bolt((x + 0.033, y + math.sin(t) * 0.225, math.cos(t) * 0.225), OUT, 0.012, 'galv') for t in np.arange(8) * math.tau / 8 + 0.2]
        box('vred', (4.248, y, 0), (0.21, 0.45, 0.45), 0.04); box('vred', (4.248, y + 0.33, 0), (0.15, 0.3, 0.26), 0.02); box('vred', (4.248, y + 0.3, 0), (0.18, 0.04, 0.34), 0.006)
        for s in (-1, 1): box('vred', (4.248, y + 0.52, s * 0.07), (0.05, 0.22, 0.03), 0.006)
        box('vred', (4.248, y + 0.52, 0), (0.13, 0.2, 0.2), 0.02)
        cyl('steel', (4.248, y + 0.45, 0), (4.248, y + 0.76, 0), 0.016, None, 14); ring('vred', (4.248, y + 0.68, 0), UP, 0.2, 0.016, 40, 10); [cyl('vred', (4.248, y + 0.68, 0), (4.248 + math.sin(t) * 0.2, y + 0.68, math.cos(t) * 0.2), 0.011, None, 8) for t in np.arange(4) * math.tau / 4 + 0.3]; cyl('vred', (4.248, y + 0.66, 0), (4.248, y + 0.7, 0), 0.036, None, 18)
        lathe('pipe', [(0.17, 0), (0.3, 0.0), (0.3, 0.05), (0.2, 0.054), (0, 0.054)], along((4.44, y, 0), OUT), 44); [bolt((4.494, y + math.sin(t) * 0.252, math.cos(t) * 0.252), OUT, 0.015, 'galv') for t in np.arange(10) * math.tau / 10]
        for t, w, l, m_ in ((0.0, 0.5, 0.4, 'stain'), (-0.02, 0.22, 0.5, 'crude'), (0.045, 0.1, 0.36, 'crude'), (-0.075, 0.12, 0.3, 'rusty'), (0.085, 0.1, 0.34, 'rusty')): drip(pa(t, 4.0125, 0.62), pa(t, 1, 0), w, l, m_, 0.0008 if m_ == 'stain' else 0.0016)
        blob(pa(0.01, 4.0123, 0.62), OUT, 0.25, 81, 'stain', 0.0004, 1.25); blob((4.2, 0.12, 0.05), UP, 0.13, 82, 'crude', 0.0012, 1.7, math.pi / 2)
        # the tray, half full
        for z in (-0.36, 0.36): box('trim', (4.76, 0.05, z), (0.8, 0.18, 0.012), 0.002)
        for x in (4.36, 5.16): box('trim', (x, 0.05, 0), (0.012, 0.18, 0.73), 0.002)
        box('crude', (4.76, 0.05, 0), (0.79, 0.12, 0.71), 0.0); drip((4.5, y - 0.27, 0.0), OUT, 0.07, 0.03)
    else:
        if kit.Q != 2: arc('shell', [(4.015, 0.13), (4.015, 1.42)], math.pi / 2 - 0.155, math.pi / 2 + 0.155, L(3, 2, 0))
        if near():
            kit.lathe_as('pipe', [(0.17, 0), (0.17, 0.47)], along((3.99, y, 0), OUT), 8); solid('vred', (4.248, y, 0), (0.24, 0.48, 0.48), ()); four('vred', (4.248, y + 0.22, 0), (4.248, y + 0.6, 0), 0.15, 0.24, OUT); three('steel', (4.248, y + 0.58, 0), (4.248, y + 0.76, 0), 0.02)
            n = 8; V = [(4.248 + math.sin(t) * r_, y + 0.68 + h, math.cos(t) * r_) for t in np.arange(n) * math.tau / n for r_, h in ((0.216, 0.0), (0.186, 0.014), (0.186, -0.014))]; o = [(i * 3 + k, i * 3 + (k + 1) % 3, ((i + 1) % n) * 3 + (k + 1) % 3, ((i + 1) % n) * 3 + k) for i in range(n) for k in (0, 2)]
            put('vred', V, [q[::-1] for q in o]); disc('pipe', along((4.44, y, 0), OUT), 0.3, 0.0, 0.054, 0.0, 11, False); faces('pipe', [(4.44, y + math.sin(t) * 0.3, math.cos(t) * 0.3) for t in np.arange(6) * math.tau / 6], [tuple(range(6))], lambda _: IN)
            solid('trim', (4.76, 0.05, 0), (0.812, 0.18, 0.732), ('y-',))
        elif kit.Q == 1: kit.lathe_as('pipe', [(0.17, 0), (0.17, 0.45)], along((3.99, y, 0), OUT), 5); solid('vred', (4.25, y + 0.12, 0), (0.24, 0.72, 0.46), ('x-',)); disc('pipe', along((4.44, y, 0), OUT), 0.3, 0.0, 0.054, 0.0, 7, False); solid('trim', (4.76, 0.05, 0), (0.812, 0.18, 0.732), ('y-', 'x-'))
        else: solid('pipe', (4.25, y, 0), (0.5, 0.5, 0.5), ('x-', 'y-'))
S0, S1, RS = math.radians(-20), math.radians(160), 4.55
def helix(r, dy, n, t0=0.0, t1=1.0): return [pa(S0 + (S1 - S0) * t, r, 8.0 * t + dy) for t in (t0 + (t1 - t0) * i / n for i in range(n + 1))]
def spiral():
    """the stair round it: a tread wherever the game has its step, its strings, its rail"""
    def tread():
        if hi(): grating('galv', -0.44, 0.44, -0.145, 0.145, 0.025, 0.031, 0.04); box('galv', (0, 0.002, -0.147), (0.88, 0.045, 0.008), 0.001); [box('trim', (s * 0.443, -0.005, 0), (0.008, 0.08, 0.27), 0.001) for s in (-1, 1)]
        else: solid('galv', (0, 0, 0), (0.9, 0.05, 0.3), L(('x-', 'x+'), ('x-', 'x+', 'z+'), ('x-', 'x+', 'z+', 'y-')))
    for k in range(26): t = (k + 0.5) / 26; a = S0 + (S1 - S0) * t; stamp('spiral', tread, at(pa(a, RS, 8.0 * t), ry(-a)))
    if hi():
        for r, w in ((4.105, 0.02), (5.005, 0.014)): sweep('trim', helix(r, -0.03, 90), flat(w, 0.22), up=UP)
        for k in range(8): p = pa(S0 + (S1 - S0) * (k + 0.5) / 8, 4.0, 8.0 * (k + 0.5) / 8 - 0.03); box('trim', p + p * 0.012, (0.1, 0.14, 0.1), 0.004, ry(-(S0 + (S1 - S0) * (k + 0.5) / 8)))
        for dy, r_ in ((1.0, 0.022), (0.52, 0.018)): sweep('trim', helix(5.0, dy, 90), circ(r_, 12))
        for k in range(14): t = k / 13; p = pa(S0 + (S1 - S0) * t, 5.0, 8.0 * t); box('trim', p + Vector((0, 0.46, 0)), (0.014, 1.12, 0.05), 0.003, ry(-(S0 + (S1 - S0) * t)))
        return
    n = L(24, 13, 8)
    for r, both in ((5.0, True), (4.105, False)) if kit.Q != 2 else ((5.0, True),):
        for d in (1, -1) if both else (1,): lo_, up_ = helix(r + 0.007 * d, -0.14, n), helix(r + 0.007 * d, 0.08, n); faces('trim', lo_ + up_, [(i, i + 1, n + 2 + i, n + 1 + i) for i in range(n)], lambda c_: (c_.x * d, 0, c_.z * d))
    wire('trim', helix(5.0, 1.0, L(20, 12, 7)), L(0.026, 0.034, 0.05))
    if kit.Q != 2: wire('trim', helix(5.0, 0.52, L(16, 9, 0)), L(0.021, 0.03, 0))
    for k in range(0, 14, L(1, 2, 4)): t = k / 13; p = pa(S0 + (S1 - S0) * t, 5.0, 8.0 * t); three('trim', p, p + Vector((0, 1.0, 0)), L(0.026, 0.034, 0.05))
def tank():
    b0 = math.pi / 2 - math.radians(274.5)   # (the first third where nothing at all hangs on it, 214.5 to 334.5 degrees: its bake is every third's, and what's on it would be on them all)
    turns('shell', shell, 3, b0)
    if hi(): lathe('roofp', [(0.36, 8.995), (0.36, 9.016), (0.34, 9.022), (0, 9.085)], Y_, 40)
    for a in (3.5, 0.4, 1.9): stamp('nozzle', nozzle, ry(-a))
    with stand():
        spiral()
        # the roof's rail: a length each 24 degrees, one left out where the stair comes up
        def length():
            q = [pa(math.radians(d), 3.85, 0) for d in L((0, 12, 24), (0, 24), (0, 24))] if not hi() else [pa(math.radians(d), 3.85, 0) for d in range(0, 25, 2)]; up = lambda h: [p + Vector((0, h, 0)) for p in q]
            if hi(): sweep('trim', up(9.0), circ(0.022, 12), caps=False); sweep('trim', up(8.54), circ(0.018, 12), caps=False); sweep('trim', up(8.13), flat(0.008, 0.11), up=UP, caps=False); box('trim', q[0] + Vector((0, 8.52, 0)), (0.05, 0.96, 0.014), 0.003); box('trim', q[0] + Vector((0, 8.068, 0)), (0.12, 0.014, 0.1), 0.002)
            else:
                wire('trim', up(9.0), L(0.026, 0.034, 0.05)); wire('trim', up(8.54), L(0.021, 0.03, 0)) if kit.Q != 2 else None
                three('trim', q[0] + Vector((0, 8.04, 0)), q[0] + Vector((0, 9.0, 0)), L(0.026, 0.034, 0.05))
        for k in range(14): stamp('raillen', length, ry(-math.radians(168 + 24 * k)))
        p = pa(math.radians(144), 3.85, 8.04); rod_('trim', p, p + Vector((0, 0.98, 0)), 0.022)
    # the manway near its foot, the cover on its davit
    with frame(ry(-math.radians(140))):
        if hi():
            arc('shell', [(3.99, 0.42), (4.012, 0.42), (4.012, 1.58), (3.99, 1.58)], math.pi / 2 - 0.15, math.pi / 2 + 0.15, 12); lathe('shell', [(0.36, 0), (0.36, 0.13), (0.45, 0.132), (0.45, 0.158), (0.36, 0.16)], along((4.0, 1.0, 0), OUT), 48); lathe('shell', [(0.36, 0.164), (0.45, 0.164), (0.45, 0.19), (0.3, 0.194), (0, 0.2)], along((4.0, 1.0, 0), OUT), 48)
            [nut((4.19, 1.0 + math.sin(t) * 0.41, math.cos(t) * 0.41), OUT, 0.013, 'galv') for t in np.arange(16) * math.tau / 16]; handle((4.198, 0.9, 0.12), (4.198, 1.1, 0.12), OUT, 0.06, 0.01, 'trim'); tube('trim', [(4.1, 0.72, -0.52), (4.1, 1.6, -0.52), (4.26, 1.64, -0.3), (4.27, 1.64, 0.0), (4.27, 1.42, 0.0)], 0.022, 0.08, 12); [box('trim', (4.05, y, -0.52), (0.1, 0.05, 0.08), 0.004) for y in (0.8, 1.35)]
            drip((4.0125, 0.62, 0.0), OUT, 0.1, 0.18, 'stain')
        else:
            if kit.Q != 2: disc('shell', along((3.98, 1.0, 0), OUT), 0.45, 0.02, 0.2, 0.0, L(13, 8, 0), False)
            if near(): wire('trim', [(4.1, 0.72, -0.52), (4.1, 1.6, -0.52), (4.27, 1.64, -0.1), (4.27, 1.42, 0.0)], 0.026)
    # the vent on its roof, the gauging hatch, the level board, two foam lines
    x, z = 0.8, 0.5; y = 7.99 + (4.085 - math.hypot(x, z)) * 0.27
    if hi():
        lathe('roofp', [(0.34, y - 0.08), (0.34, y + 0.0), (0.2, y + 0.02), (0.2, 9.5), (0.24, 9.5), (0.24, 9.53), (0.2, 9.54)], at((x, 0, z), Y_), 36); lathe('roofp', [(0.3, 9.56), (0.32, 9.56), (0.32, 9.6), (0.05, 9.7), (0, 9.7)], at((x, 0, z), Y_), 36); lathe('dark', [(0.17, 9.5), (0.17, 9.64)], at((x, 0, z), Y_), 24)
        [box('roofp', (x + math.sin(t) * 0.21, 9.56, z + math.cos(t) * 0.21), (0.02, 0.1, 0.02), 0.0, ry(t)) for t in np.arange(6) * math.tau / 6]
    else: kit.lathe_as('roofp', L([(0.2, 8.7), (0.2, 9.5), (0.32, 9.54), (0.32, 9.6), (0, 9.7)], [(0.2, 8.7), (0.22, 9.52), (0.32, 9.56), (0, 9.7)], [(0.22, 8.7), (0.3, 9.62), (0, 9.7)]), at((x, 0, z), Y_), L(9, 6, 4))
    if kit.Q != 2:
        p = pa(math.radians(138), 3.1, 8.26)
        with frame(at(p, ry(-math.radians(138)))): (lathe('roofp', [(0.2, -0.1), (0.2, 0.16), (0.23, 0.165), (0.23, 0.2), (0.1, 0.225), (0, 0.225)], Y_, 32), handle((-0.06, 0.225, 0), (0.06, 0.225, 0), UP, 0.05, 0.01, 'trim')) if hi() else kit.lathe_as('roofp', [(0.21, -0.1), (0.23, 0.18), (0, 0.23)], Y_, L(8, 5, 0))
        with frame(ry(-math.radians(187.5))):
            if hi():
                box('white_', (4.07, 4.2, 0), (0.02, 6.5, 0.24), 0.003); [box('ink', (4.0805, 1.05 + k * 0.21, -0.03 if k % 5 else -0.0), (0.0012, 0.022, 0.1 if k % 5 else 0.2), 0.0) for k in range(31)]; [box('trim', (4.03, y_, 0), (0.07, 0.05, 0.28), 0.003) for y_ in (1.1, 2.7, 4.3, 5.9, 7.3)]; prism('vred', [(-0.14, 5.36), (0.0, 5.42), (-0.14, 5.48)], 'x', 4.081, 4.086, 0.0); cyl('wire', (4.09, 5.45, -0.1), (4.09, 7.7, -0.1), 0.004, None, 6); sheave((4.09, 7.72, -0.06), 0.05, 0.07, 0.03, OUT, 'trim', False)
            else: solid('white_', (4.045, 4.2, 0), (0.07, 6.5, 0.24), ('x-', 'y-'))
        for a in (212.3, 336.6):
            def foam():
                if hi(): cyl('vred', (4.13, 0.1, 0), (4.13, 7.3, 0), 0.045, None, 20); box('vred', (4.13, 7.5, 0), (0.2, 0.42, 0.22), 0.03); box('vred', (4.05, 7.62, 0), (0.12, 0.12, 0.12), 0.01); [box('trim', (4.07, y_, 0), (0.14, 0.05, 0.14), 0.004) for y_ in (1.0, 2.9, 4.8, 6.0)]; lathe('vred', [(0.045, 0), (0.085, 0), (0.085, 0.03), (0.045, 0.03)], at((4.13, 3.2, 0), Y_), 24); lathe('steel', [(0.05, 0), (0.05, 0.05), (0, 0.05)], along((4.13, 0.55, 0.04), AFT), 18)
                else: three('vred', (4.13, 0.05, 0), (4.13, 7.3, 0), L(0.052, 0.062, 0), L(4, 3, 3)); solid('vred', (4.11, 7.5, 0), (0.24, 0.42, 0.22), ('x-',))
            stamp('foam', foam, ry(-math.radians(a)))
        with frame(ry(-math.radians(173)) @ at((4.03, 2.1, 0), ry(math.pi / 2) @ rz(math.pi / 4))):   # what burns: a flame on a red square stood on its corner
            if hi():
                box('white_', (0, 0, 0.0), (0.56, 0.56, 0.012), 0.004); box('vred', (0, 0, 0.0065), (0.52, 0.52, 0.001), 0.0)
                with frame(rz(-math.pi / 4)): prism('white_', [(-0.13, -0.1), (-0.15, 0.0), (-0.1, 0.1), (-0.08, 0.04), (-0.03, 0.2), (0.03, 0.1), (0.05, 0.15), (0.1, 0.06), (0.13, 0.08), (0.14, -0.03), (0.1, -0.11), (0, -0.14)][::-1], 'z', 0.007, 0.0078, 0.0)
            elif near(): faces('white_', [(a_ * 0.28, b_ * 0.28, 0.008) for a_, b_ in ((-1, -1), (1, -1), (1, 1), (-1, 1))], [(0, 1, 2, 3)], lambda _: AFT)

# ---- the pumpjack --------------------------------------------------------------------------------------------------------------------------
GZ, GY = -1.9, 0.95   # where its cranks turn
def pump():
    # the footing: broad under the post and the well, narrow where the cranks swing past it
    z0, zm, z1 = -3.35, -0.74, 2.8
    if hi():
        box('conc', (0, -0.45, (zm + z1) / 2), (1.7, 1.5, z1 - zm), 0.018, None, None, 3); box('conc', (0, -0.451, (z0 + zm) / 2 + 0.05), (0.84, 1.498, zm - z0 + 0.1), 0.018, None, None, 3)
        for x, z, r_, s, m in ((0.12, 2.2, 0.72, 51, 'stain'), (0.1, 2.25, 0.46, 52, 'crude'), (-0.55, 1.2, 0.2, 53, 'stain'), (0.6, 0.9, 0.16, 54, 'stain')): blob((x, 0.3, z), UP, min(r_, 0.5) if m == 'crude' else r_, s, m, 0.0016 if m == 'crude' else 0.0008, 0.95)
        for x, w, l in ((0.2, 0.2, 0.5), (0.42, 0.08, 0.7), (-0.25, 0.1, 0.4), (-0.02, 0.06, 0.6)): drip((x, 0.285, z1), AFT, w, l, 'crude' if w > 0.07 else 'stain')
        for z, w, l in ((2.3, 0.18, 0.45), (2.05, 0.07, 0.6)): [drip((s * 0.85, 0.285, z), (s, 0, 0), w, l, 'crude' if s > 0 else 'stain') for s in (-1, 1)]
    else:
        solid('conc', (0, 0.1, (zm + z1) / 2), (1.7, 0.4, z1 - zm), ('y-',)); solid('conc', (0, 0.1, (z0 + zm) / 2), (0.84, 0.4, zm - z0), ('y-', 'z+'))
        if kit.Q != 2: solid('buried', (0, -0.65, (zm + z1) / 2), (1.7, 1.1, z1 - zm), ('y-', 'y+')); solid('buried', (0, -0.65, (z0 + zm) / 2), (0.84, 1.1, zm - z0), ('y-', 'y+', 'z+'))
    # its frame of rolled beams
    for s in (-1, 1):
        if hi(): box('mach', (s * 0.33, 0.42, -1.15), (0.022, 0.22, 4.2), 0.002); [box('mach', (s * 0.33, y, -1.15), (0.14, 0.02, 4.2), 0.003) for y in (0.31, 0.53)]; [box('mach', (s * 0.33, 0.42, z), (0.13, 0.2, 0.012), 0.001) for z in np.arange(-3.0, 0.9, 0.55)]
        else: solid('mach', (s * 0.33, 0.42, -1.15), (0.14, 0.24, 4.2), ('y-',))
    for z in (0.6, -0.72): (box('mach', (0, 0.4, z), (1.46, 0.2, 0.18), 0.008), [nut((s * 0.68, 0.5, z), UP, 0.018, 'galv') for s in (-1, 1)]) if hi() else solid('mach', (0, 0.4, z), (1.46, 0.2, 0.18), ('y-',)) if kit.Q != 2 else None
    # the gearbox, its shaft, the belt under its guard, the motor
    G = [(-2.5, 0.54), (-1.36, 0.54), (-1.3, 0.95), (-1.42, 1.28), (-1.72, 1.45), (-2.08, 1.45), (-2.44, 1.22), (-2.56, 0.85)]
    if hi():
        prism('mach', G, 'x', -0.27, 0.27, 0.03, 3); box('mach', (0, 0.96, -1.92), (0.586, 0.05, 1.34), 0.006); [bolt((s * 0.281, 0.985, z), UP, 0.012, 'galv') for s in (-1, 1) for z in np.linspace(-2.5, -1.34, 8)]
        for s in (-1, 1): lathe('mach', [(0.2, 0), (0.2, 0.04), (0.17, 0.06), (0.1, 0.06)], along((s * 0.27, GY, GZ), (s, 0, 0)), 36); [bolt((s * 0.31, GY + math.sin(t) * 0.17, GZ + math.cos(t) * 0.17), (s, 0, 0), 0.01, 'galv') for t in np.arange(6) * math.tau / 6 + 0.3]; [box('mach', (s * 0.275, 0.72, z), (0.03, 0.34, 0.02), 0.004) for z in (-2.3, -1.55)]; box('mach', (s * 0.33, 0.565, GZ), (0.2, 0.04, 1.3), 0.004)
        cyl('steel', (-0.67, GY, GZ), (0.61, GY, GZ), 0.075, None, 28); box('mach', (0, 1.455, -1.9), (0.3, 0.03, 0.3), 0.006); cyl('mach', (0.1, 1.45, -1.72), (0.1, 1.6, -1.72), 0.025, None, 14); blob((-0.2, 1.4515, -1.75), UP, 0.08, 61); drip((-0.271, 0.86, -1.8), IN, 0.07, 0.28)
    else:
        prism('mach', G if near() else [G[k] for k in (0, 1, 3, 4, 5, 6)] if kit.Q == 1 else [G[k] for k in (0, 1, 4, 5)], 'x', -0.3, 0.3, 0.0); kit.lathe_as('steel', [(0.08, 0), (0.08, 1.28)], along((-0.67, GY, GZ), OUT), L(8, 4, 3))
    n = 16 if hi() else L(5, 3, 0); g0, g1 = (-2.98, 0.76, 0.16), (-2.22, 1.12, 0.34); d = math.atan2(g1[1] - g0[1], g1[0] - g0[0]); k = math.acos((g0[2] - g1[2]) / math.hypot(g1[0] - g0[0], g1[1] - g0[1]))
    if kit.Q != 2:
        W = [(g0[0] + math.cos(t) * g0[2], g0[1] + math.sin(t) * g0[2]) for t in np.linspace(d + k, d + math.tau - k, n)] + [(g1[0] + math.cos(t) * g1[2], g1[1] + math.sin(t) * g1[2]) for t in np.linspace(d - k, d + k, n + (0 if hi() else 1))]
        if hi():
            prism('jack', W, 'x', 0.335, 0.435, 0.012); c_ = Vector((0.4355, (g0[1] + g1[1]) / 2, (g0[0] + g1[0]) / 2)); q = (Vector((0, g1[1], g1[0])) - Vector((0, g0[1], g0[0])))
            for i in range(11):
                p = Vector((0.4365, g0[1], g0[0])) + q * (0.0 + i / 10); r = g0[2] + (g1[2] - g0[2]) * i / 10; u = q.normalized().cross(Vector(OUT)); box('dark', p, (0.002, (r - 0.05) * 2, 0.03), 0.0, rx(-math.atan2(u.z, u.y) + math.pi if False else math.atan2(u.z, u.y)))
        else: prism('jack', W, 'x', 0.335, 0.435, 0.0)
        # the motor
        if hi():
            c = (0, 0.76, -2.98); cyl('motor', (-0.28, *c[1:]), (0.25, *c[1:]), 0.17, None, 36); [box('motor', (0, c[1] + math.sin(t) * 0.18, c[2] + math.cos(t) * 0.18), (0.38, 0.012, 0.05), 0.002, rx(-t)) for t in np.arange(24) * math.tau / 24]
            for x in (-0.24, 0.2): cyl('motor', (x - 0.03, *c[1:]), (x + 0.03, *c[1:]), 0.205, None, 36)
            cyl('motor', (-0.36, *c[1:]), (-0.27, *c[1:]), 0.18, None, 36, 0.02); [box('dark', (-0.361, c[1] - 0.1 + i * 0.033, c[2]), (0.003, 0.014, 0.2), 0.0) for i in range(7)]; box('motor', (0, 0.555, -2.98), (0.44, 0.03, 0.36), 0.004); box('motor', (0.0, 0.96, -3.05), (0.18, 0.12, 0.14), 0.01); tube('coal', [(-0.08, 0.95, -3.06), (-0.3, 0.95, -3.1), (-0.33, 0.6, -3.1), (-0.33, 0.56, -1.2)], 0.014, 0.06, 8)
        else: kit.lathe_as('motor', [(0, 0), (0.205, 0), (0.205, 0.61), (0, 0.61)], along((-0.36, 0.76, -2.98), OUT), L(9, 5, 3)); solid('motor', (0, 0.6, -2.98), (0.44, 0.12, 0.36), ('y-', 'y+')) if near() else None; solid('motor', (0, 0.96, -3.05), (0.18, 0.12, 0.14), ('y-',)) if near() else None
    # the samson post: four legs up to the bearing, its braces, the ladder on its front
    top = 2.98
    for s in (-1, 1):
        for z, w in ((0.6, 0.15), (-0.72, 0.13)):
            a, b = Vector((s * 0.6, 0.5, z)), Vector((s * 0.15, top, 0.0 + (0.05 if z > 0 else -0.05))); four('jack', a, b, w, w, AFT)
            if hi(): box('jack', a + Vector((0, 0.01, 0)), (0.26, 0.024, 0.2), 0.004); [nut(a + Vector((e * 0.1, 0.022, 0.06 if z < 0 else -0.06)), UP, 0.013, 'galv') for e in (-1, 1)]
        for t in (0.4, 0.72) if kit.Q != 2 else (0.4,):
            a, b = Vector((s * 0.6, 0.5, 0.6)).lerp(Vector((s * 0.15, top, 0.05)), t), Vector((s * 0.6, 0.5, -0.72)).lerp(Vector((s * 0.15, top, -0.05)), t); bar_('jack', a, b, 0.075, OUT)
        if near(): four('jack', Vector((s * 0.6, 0.5, 0.6)).lerp(Vector((s * 0.15, top, 0.05)), 0.06), Vector((s * 0.6, 0.5, -0.72)).lerp(Vector((s * 0.15, top, -0.05)), 0.39), 0.06, 0.06)
    for z, e in ((0.6, 0.05), (-0.72, -0.05)) if kit.Q != 2 else ():
        a, b = [Vector((s * 0.6, 0.5, z)).lerp(Vector((s * 0.15, top, e)), 0.4) for s in (-1, 1)]; bar_('jack', a, b, 0.075, AFT)
    if near():
        a, b = Vector((0, 0.5, 0.72)), Vector((0, 3.0, 0.17)); m = 9
        for s in (-1, 1): e = Vector((s * 0.16, 0, 0)); (cyl('jack', a + e, b + e, 0.018, None, 12) if hi() else three('jack', a + e, b + e, 0.021))
        for i in range(m): p = a.lerp(b, (i + 0.7) / m); (cyl('jack', p - Vector((0.16, 0, 0)), p + Vector((0.16, 0, 0)), 0.012, None, 10) if hi() else three('jack', p - Vector((0.16, 0, 0)), p + Vector((0.16, 0, 0)), 0.015))
    if hi():
        box('jack', (0, top, 0), (0.62, 0.05, 0.46), 0.006); [prism('jack', [(-0.17, 3.0), (0.17, 3.0), (0.14, 3.3), (0.08, 3.46), (-0.08, 3.46), (-0.14, 3.3)], 'x', s * 0.23 - 0.04, s * 0.23 + 0.04, 0.012) for s in (-1, 1)]; [bolt((s * 0.27, 3.28 + a, b), (s, 0, 0), 0.013, 'galv') for s in (-1, 1) for a, b in ((-0.18, -0.12), (-0.18, 0.12))]; [lathe('steel', [(0.075, 0), (0.075, 0.03), (0.03, 0.04), (0, 0.04)], along((s * 0.27, 3.35, 0), (s, 0, 0)), 24) for s in (-1, 1)]; drip((0.271, 3.3, 0.02), OUT, 0.05, 0.24)
    else:
        solid('jack', (0, top, 0), (0.62, 0.05, 0.46), ()) if kit.Q != 2 else None
        for s in (-1, 1) if kit.Q != 2 else (): prism('jack', [(-0.17, 3.0), (0.17, 3.0), (0.12, 3.4), (0.0, 3.47), (-0.12, 3.4)] if near() else [(-0.17, 3.0), (0.17, 3.0), (0.0, 3.46)], 'x', s * 0.23 - 0.04, s * 0.23 + 0.04, 0.0)
        if kit.Q == 2: solid('jack', (0, 3.15, 0), (0.55, 0.4, 0.3), ('y-',))
    # the switch box between its legs, a rail beside each crank
    if hi(): box('white_', (-0.56, 0.98, -0.1), (0.2, 0.62, 0.44), 0.012); box('white_', (-0.664, 0.98, -0.1), (0.012, 0.56, 0.38), 0.004); latch((-0.671, 0.98, 0.05), IN, DOWN, 0.7); prism('yellow', [(-0.19, 1.02), (-0.01, 1.02), (-0.1, 1.17)], 'x', -0.6716, -0.6706, 0.0); prism('ink', [(-0.112, 1.05), (-0.088, 1.09), (-0.1, 1.092), (-0.09, 1.135), (-0.114, 1.085), (-0.102, 1.082)], 'x', -0.6722, -0.6716, 0.0); [box('mach', (-0.56, 0.58, z), (0.05, 0.18, 0.05), 0.003) for z in (-0.26, 0.06)]; tube('coal', [(-0.5, 0.68, -0.1), (-0.5, 0.56, -0.1), (-0.36, 0.55, -0.3), (-0.33, 0.55, -1.2)], 0.014, 0.05, 8)
    elif near(): solid('white_', (-0.565, 0.98, -0.1), (0.212, 0.62, 0.44), ('y-',)); [solid('mach', (-0.56, 0.58, z), (0.05, 0.2, 0.05), ('y-', 'y+')) for z in (-0.26, 0.06)]
    elif kit.Q == 1: solid('white_', (-0.565, 0.98, -0.1), (0.212, 0.62, 0.44), ('y-',))
    if kit.Q != 2:
        for s in (-1, 1):
            x = s * 0.96
            for z in (-3.05, -1.95, -0.85) if kit.Q != 1 else (-3.05, -0.85): rod_('galv', (x, -0.6, z), (x, 1.1, z), 0.024)
            rod_('galv', (x, 1.1, -3.05), (x, 1.1, -0.85), 0.024)
            if near(): rod_('galv', (x, 0.6, -3.05), (x, 0.6, -0.85), 0.02)
            if hi(): [ball('galv', (x, 1.1, z), 0.034, 14) for z in (-3.05, -0.85)]; [cyl('galv', (x, 1.04, z), (x, 1.07, z), 0.033, None, 16) for z in (-1.95,)]
    # the well: casing head, flange, stuffing box, the flowline with its valve, a gauge
    if hi():
        lathe('pipe', [(0.26, 0.3), (0.26, 0.34), (0.2, 0.35), (0.2, 0.72), (0.3, 0.735), (0.3, 0.785), (0.296, 0.79), (0.296, 0.8), (0.3, 0.805), (0.3, 0.855), (0.14, 0.87), (0.14, 1.0), (0.17, 1.01), (0.17, 1.06), (0.12, 1.075), (0.12, 1.2), (0.1, 1.24), (0.03, 1.25), (0.03, 1.2)], at((0, 0, 2.4), Y_), 40)
        [nut((math.sin(t) * 0.262, 0.855, 2.4 + math.cos(t) * 0.262), UP, 0.015, 'galv') for t in np.arange(10) * math.tau / 10]; cyl('pipe', (0, 0.6, 2.4), (0.56, 0.6, 2.4), 0.07, None, 28); [lathe('pipe', [(0.07, 0), (0.12, 0), (0.12, 0.024), (0.07, 0.026)], along((x, 0.6, 2.4), OUT), 28) for x in (0.24, 0.45, 0.54)]
        box('vred', (0.355, 0.6, 2.4), (0.18, 0.2, 0.2), 0.02); cyl('vred', (0.355, 0.66, 2.4), (0.355, 0.8, 2.4), 0.045, None, 18); cyl('steel', (0.355, 0.8, 2.4), (0.355, 0.92, 2.4), 0.02, None, 14); ring('vred', (0.355, 0.88, 2.4), UP, 0.09, 0.009, 28, 8); [cyl('vred', (0.355 + s * 0.09, 0.88, 2.4), (0.355, 0.88, 2.4 + (0.09 if s > 0 else -0.09)), 0.006, None, 6) for s in (-1, 1)]
        cyl('pipe', (0, 1.03, 2.4), (-0.26, 1.03, 2.4), 0.03, None, 16); cyl('steel', (-0.24, 1.03, 2.4), (-0.24, 1.09, 2.4), 0.012, None, 10); lathe('mach', [(0, 0), (0.056, 0), (0.056, 0.035), (0.048, 0.037), (0.046, 0.034), (0, 0.034)], along((-0.24, 1.13, 2.38), AFT), 24); disc('white_', along((-0.24, 1.13, 2.4145), AFT), 0.045, 0.0, 0.001, 0.0, 24, False); box('ink', (-0.232, 1.138, 2.4157), (0.005, 0.05, 0.0006), 0.0, rz(-0.8)); [drip((math.sin(t) * 0.2, 0.7, 2.4 + math.cos(t) * 0.2), (math.sin(t), 0, math.cos(t)), 0.08, 0.32) for t in (0.0, 0.5, 1.1, 2.6, 4.0, 5.2)]; [drip((math.sin(t) * 0.14, 0.99, 2.4 + math.cos(t) * 0.14), (math.sin(t), 0, math.cos(t)), 0.07, 0.12) for t in (0.2, 1.4, 3.0, 4.6)]
    else:
        kit.lathe_as('pipe', L([(0.2, 0.28), (0.2, 0.735), (0.3, 0.74), (0.3, 0.858), (0.14, 0.87), (0.14, 1.06), (0.11, 1.22), (0, 1.25)], [(0.22, 0.28), (0.22, 0.74), (0.3, 0.76), (0.3, 0.86), (0.13, 0.9), (0.11, 1.25)], [(0.24, 0.28), (0.24, 0.86), (0.1, 1.25)]), at((0, 0, 2.4), Y_), L(11, 7, 4))
        if kit.Q != 2: kit.lathe_as('pipe', [(0.075, 0), (0.075, 0.56)], along((0, 0.6, 2.4), OUT), L(6, 4, 3)); solid('vred', (0.355, 0.6, 2.4), (0.19, 0.21, 0.21), ())
        if near():
            four('vred', (0.355, 0.7, 2.4), (0.355, 0.9, 2.4), 0.055, 0.055); faces('vred', [(0.355 + math.sin(t) * 0.1, 0.885, 2.4 + math.cos(t) * 0.1) for t in np.arange(7) * math.tau / 7], [tuple(range(7))], lambda _: UP); faces('vred', [(0.355 + math.sin(t) * 0.1, 0.875, 2.4 + math.cos(t) * 0.1) for t in np.arange(7) * math.tau / 7], [tuple(range(7))], lambda _: DOWN)
            kit.lathe_as('mach', [(0, 0), (0.057, 0), (0.057, 0.037), (0, 0.037)], along((-0.24, 1.13, 2.38), AFT), 8); three('pipe', (0, 1.03, 2.4), (-0.27, 1.05, 2.4), 0.034)
def beam():
    """the walking beam, about its bearing: the horsehead in front, the equaliser that the pitman arms pull at the back"""
    z0, z1 = -2.12, 2.05
    if hi():
        box('jack', (0, 0, (z0 + z1) / 2), (0.03, 0.4, z1 - z0), 0.002); [box('jack', (0, y, (z0 + z1) / 2), (0.3, 0.03, z1 - z0), 0.004) for y in (-0.205, 0.205)]
        for z in (-1.7, -1.1, -0.5, -0.14, 0.14, 0.6, 1.2, 1.75): box('jack', (0, 0, z), (0.27, 0.38, 0.014), 0.002)
        box('jack', (0, -0.235, 0), (0.3, 0.03, 0.44), 0.004); [bolt((s * 0.11, 0.22, z), UP, 0.013, 'galv') for s in (-1, 1) for z in (-2.0, -1.85, 1.72, 1.9)]; cyl('steel', (-0.2, 0, 0), (0.2, 0, 0), 0.07, None, 28); [lathe('jack', [(0.15, 0), (0.15, 0.07), (0.1, 0.09), (0.07, 0.09)], along((s * 0.03, 0, 0), (s, 0, 0)), 32) for s in (-1, 1)]
        drip((0.017, 0.16, 0.9), OUT, 0.05, 0.3, 'rusty'); drip((0.017, 0.16, -0.8), OUT, 0.07, 0.34, 'rusty'); drip((-0.017, 0.16, 0.35), IN, 0.05, 0.3, 'rusty')
    elif near(): [solid('jack', (0, y, (z0 + z1) / 2), (0.3, 0.032, z1 - z0), ()) for y in (-0.205, 0.205)]; solid('jack', (0, 0, (z0 + z1) / 2), (0.034, 0.38, z1 - z0), ('y-', 'y+', 'z+', 'z-')); kit.lathe_as('steel', [(0.08, 0), (0.08, 0.38)], along((-0.19, 0, 0), OUT), 6)
    else: solid('jack', (0, 0, (z0 + z1) / 2), (L(0, 0.27, 0.26), 0.44, z1 - z0), ('z+',))
    arc_ = [(2.4 * math.cos(math.radians(a)), 2.4 * math.sin(math.radians(a))) for a in np.linspace(-30, 15, 40 if hi() else L(8, 4, 3))]; back = [(1.94, 0.44), (1.86, 0.2), (1.86, -0.26), (1.9, -1.1)] if kit.Q != 2 else [(1.88, 0.36), (1.9, -1.05)]
    if hi():
        r = [(p[0] * 2.382 / 2.4, p[1] * 2.382 / 2.4) for p in arc_]; [prism('jack', r + back, 'x', s * 0.155 - 0.011, s * 0.155 + 0.011, 0.003) for s in (-1, 1)]; box('dark', (0, -0.3, 2.05), (0.29, 0.8, 0.3), 0.0)
        V = [(x, p[1], p[0]) for p in r for x in (-0.18, 0.18)]; faces('jack', V, [(2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2) for i in range(len(r) - 1)], lambda c_: (0, c_.y, c_.z)); faces('jack', [(x, y, z) for z, y in back for x in (-0.17, 0.17)], [(2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2) for i in range(len(back) - 1)], lambda _: FWD); faces('jack', [(x, y, z) for z, y in (r[-1], back[0]) for x in (-0.17, 0.17)], [(0, 1, 3, 2)], lambda _: UP); faces('jack', [(x, y, z) for z, y in (r[0], back[-1]) for x in (-0.17, 0.17)], [(0, 1, 3, 2)], lambda _: DOWN)
        for s in (-1, 1): sweep('wire', [(s * 0.055, p[1] * 1.0, p[0] * 1.0) for p in r[4:-2]], circ(0.017, 10)); box('jack', (s * 0.13, r[-1][1] + 0.0, r[-1][0] - 0.05), (0.05, 0.06, 0.06), 0.006); sweep('jack', [(s * 0.17, p[1], p[0]) for p in r], flat(0.03, 0.02), up=OUT)
        for s in (-1, 1): lathe('dark', [(0.09, 0), (0.09, 0.0007), (0, 0.0007)], along((s * 0.166, -0.52, 2.06), (s, 0, 0)), 28); lathe('dark', [(0.065, 0), (0.065, 0.0007), (0, 0.0007)], along((s * 0.166, -0.8, 2.02), (s, 0, 0)), 28); [bolt((s * 0.166, y, z), (s, 0, 0), 0.013, 'galv') for y in (-0.14, 0.14) for z in (1.93, 2.05)]
    else: prism('jack', arc_ + back, 'x', -0.17, 0.17, 0.0)
    if hi():
        box('jack', (0, -0.18, -2.15), (1.16, 0.17, 0.2), 0.012); cyl('steel', (-0.72, -0.18, -2.15), (0.72, -0.18, -2.15), 0.055, None, 24); box('jack', (0, -0.12, -2.13), (0.26, 0.3, 0.32), 0.03); [bolt((s * 0.09, 0.03, -2.24), UP, 0.014, 'galv') for s in (-1, 1)]; [box('jack', (s * 0.54, -0.18, -2.15), (0.03, 0.21, 0.24), 0.004) for s in (-1, 1)]
    else:
        solid('jack', (0, -0.18, -2.15), (1.16, 0.18, 0.21), ()); solid('jack', (0, -0.1, -2.14), (0.26, 0.3, 0.33), ('z+',)) if kit.Q != 2 else None
        if near(): [kit.lathe_as('steel', [(0.06, 0), (0.06, 0.15), (0, 0.15)], along((s * 0.57, -0.18, -2.15), (s, 0, 0)), 5) for s in (-1, 1)]
def crank():
    """a crank about its shaft, along -z: the arm, the counterweight bolted to its inner side, the pin"""
    a = 0.93; ARM = [(0.19, -0.1), (0.19, 0.1), (0.1, 0.18), (-0.1, 0.19), (-0.8, 0.12), (-0.93, 0.07), (-0.93, -0.07), (-0.8, -0.12), (-0.1, -0.19), (0.1, -0.18)]
    W = [(-0.4, 0.15), (-0.45, 0.36), (-0.6, 0.6), (-0.76, 0.52), (-0.88, 0.32), (-0.93, 0.1), (-0.93, -0.1), (-0.88, -0.32), (-0.76, -0.52), (-0.6, -0.6), (-0.45, -0.36), (-0.4, -0.15)]
    if hi():
        prism('vred', ARM, 'x', -0.055, 0.0, 0.008); prism('vred', W, 'x', -0.145, -0.052, 0.018, 3); lathe('steel', [(0.11, 0), (0.11, 0.03), (0.08, 0.04), (0, 0.04)], along((-0.002, 0, 0), OUT), 32); lathe('steel', [(0.11, 0), (0.11, 0.03), (0.08, 0.04), (0, 0.04)], along((-0.055, 0, 0), IN), 32)
        for s in (-1, 1): [bolt((-0.145, s * y, z), IN, 0.022, 'galv') for y, z in ((0.3, -0.58), (0.36, -0.74))]; [nut((-0.001, s * 0.03 * k, -0.5 - k * 0.0), OUT, 0.018, 'galv') for k in (1,)]; prism('vred', [(-0.5, s * 0.22), (-0.62, s * 0.44), (-0.72, s * 0.4), (-0.6, s * 0.2)][::s], 'x', -0.1475, -0.144, 0.001)
        cyl('steel', (0, 0, -0.85), (0.115, 0, -0.85), 0.05, None, 24)
        for k in range(3): lathe('dark', [(0.05, 0), (0.05, 0.0008), (0, 0.0008)], along((0.0, 0, -0.32 - k * 0.14), OUT), 24)
        box('yellow', (-0.1, 0, -0.9305), (0.08, 0.17, 0.0008), 0.0)
    else:
        prism('vred', [ARM[k] for k in L((0, 1, 2, 3, 5, 6, 8, 9), (0, 1, 3, 5, 6, 8), (1, 5, 6, 0))], 'x', -0.055, 0.0, 0.0); prism('vred', [W[k] for k in L((0, 2, 3, 4, 5, 6, 7, 8, 9, 11), (0, 2, 4, 7, 9, 11), (0, 2, 4, 7, 9, 11))], 'x', -0.145, -0.052, 0.0)
        if near(): kit.lathe_as('steel', [(0.11, 0), (0.11, 0.035), (0, 0.04)], at((0, 0, 0), ry(math.pi / 2)), 7); kit.lathe_as('steel', [(0.055, 0), (0.055, 0.115), (0, 0.115)], along((0, 0, -0.85), OUT), 6)
def pitman():
    """an arm from the crank's pin (here) to the equaliser's, 2.2 m along +z"""
    l = 2.2
    if hi():
        box('mach', (0, 0, l / 2), (0.022, 0.1, l - 0.2), 0.003); [box('mach', (0, y, l / 2), (0.075, 0.018, l - 0.2), 0.003) for y in (-0.055, 0.055)]
        for z in (0, l):
            lathe('mach', [(0.05, -0.045), (0.118, -0.045), (0.125, -0.038), (0.125, 0.038), (0.118, 0.045), (0.05, 0.045)], at((0, 0, z), ry(math.pi / 2)), 32); [lathe('steel', [(0.055, 0.0), (0.055, 0.012), (0, 0.014)], along((s * 0.044, 0, z), (s, 0, 0)), 20) for s in (-1, 1)]; [bolt((0.04, math.sin(t) * 0.09, z + math.cos(t) * 0.09), OUT, 0.008, 'galv', False) for t in np.arange(4) * math.tau / 4 + 0.785]
    else:
        four('mach', (0, 0, 0.05), (0, 0, l - 0.05), L(0.07, 0.08, 0.1), L(0.125, 0.125, 0.14), UP, kit.Q == 2)
        for z in (0, l) if kit.Q != 2 else (): kit.lathe_as('mach', [(0, -0.05), (0.127, -0.05), (0.127, 0.05), (0, 0.05)], at((0, 0, z), ry(math.pi / 2)), L(8, 5, 0))

# ---- the pipes' fittings ---------------------------------------------------------------------------------------------------------------------
PR, PB = 0.17, 0.4
def flange_(M, r=0.255, z0=-0.03, z1=0.05, n=8, both=False, sides_=(12, 8, 5), back=True, mat='pipe'):
    """a weld-neck flange about z, its neck to +z"""
    if hi():
        lathe(mat, [(PR, z0), (r - 0.004, z0), (r, z0 + 0.004), (r, z1 - 0.03), (r - 0.004, z1 - 0.026), (PR + 0.028, z1 - 0.024), (PR + 0.004, z1)], M, 44)
        for t in np.arange(n) * math.tau / n + math.pi / n: p = Vector((math.cos(t) * (PR + 0.058), math.sin(t) * (PR + 0.058), 0)); bolt(M @ (p + Vector((0, 0, z1 - 0.026))), M.to_3x3() @ Vector((0, 0, 1)), 0.014, 'galv'); bolt(M @ (p + Vector((0, 0, z0))), M.to_3x3() @ Vector((0, 0, -1)), 0.014, 'galv') if both else None
    else: kit.lathe_as(mat, ([(PR, z0)] if back else []) + [(r, z0), (r, z1 - 0.02)] + ([(PR, z1 - 0.02 + L(0.012, 0.0, 0.0))] if kit.Q != 2 else []), M, sides_[kit.Q])
def elbow():
    n = 28 if hi() else L(6, 4, 2); P = [(PB - PB * math.cos(t), 0, -PB + PB * math.sin(t)) for t in np.linspace(0, math.pi / 2, n + 1)]
    if hi(): sweep('pipe', P, circ(PR + 0.003, 40), caps=False, up=UP); [ring('pipe', c_, a_, PR + 0.003, 0.007, 44, 8) for c_, a_ in (((0, 0, -PB + 0.052), AFT), ((PB - 0.052, 0, 0), OUT))]
    else: wire('pipe', P, PR + 0.004, L(10, 7, 4), 0.0)
    if kit.Q != 2: flange_(at((0, 0, -PB))); flange_(along((PB, 0, 0), IN))
def tee():
    if hi():
        lathe('pipe', [(PR, -0.42), (PR + 0.02, -0.36), (PR + 0.022, -0.2), (PR + 0.022, 0.2), (PR + 0.02, 0.36), (PR, 0.42)], None, 44); lathe('pipe', [(PR + 0.075, 0.1), (PR + 0.04, 0.17), (PR + 0.022, 0.215), (PR + 0.016, 0.34), (PR, 0.42)], along((0, 0, 0), OUT), 44)
        [ring('pipe', (0, 0, s * 0.365), AFT, PR + 0.006, 0.007, 44, 8) for s in (-1, 1)]
    else: kit.lathe_as('pipe', [(PR + 0.022, -0.42), (PR + 0.022, 0.42)], None, L(8, 6, 4)); kit.lathe_as('pipe', [(PR + 0.02, L(0.08, 0.08, 0.05)), (PR + 0.012, 0.42)], along((0, 0, 0), OUT), L(8, 6, 4))
    flange_(at((0, 0, -0.42)), sides_=(9, 6, 5), back=kit.Q in (None, 0)); flange_(at((0, 0, 0.42), ry(math.pi)), sides_=(9, 6, 5), back=kit.Q in (None, 0)); flange_(along((0.42, 0, 0), IN), sides_=(9, 6, 5), back=kit.Q in (None, 0))
def flange():
    if hi():
        for M in (at((0, 0, 0.006)), at((0, 0, -0.006), ry(math.pi))): flange_(M, 0.255, 0.0, 0.066)
        lathe('coal', [(0.2, -0.007), (0.2, 0.007)], None, 40)
    else:
        kit.lathe_as('pipe', [(PR, -0.052), (0.255, -0.044), (0.255, 0.044), (PR, 0.052)], None, L(14, 9, 6))
        if near(): [three('galv', (math.cos(t) * (PR + 0.058), math.sin(t) * (PR + 0.058), -0.068), (math.cos(t) * (PR + 0.058), math.sin(t) * (PR + 0.058), 0.068), 0.017) for t in np.arange(8) * math.tau / 8 + math.pi / 8]
def valve():
    """a gate valve in the line along z, its wheel up"""
    if hi():
        lathe('vred', [(PR, -0.32), (PR + 0.02, -0.28), (PR + 0.05, -0.16), (PR + 0.055, 0.0), (PR + 0.05, 0.16), (PR + 0.02, 0.28), (PR, 0.32)], None, 44); box('vred', (0, 0.02, 0), (0.44, 0.4, 0.2), 0.05, None, None, 4)
        flange_(at((0, 0, -0.3)), 0.255, -0.02, 0.05, mat='vred'); flange_(at((0, 0, 0.3), ry(math.pi)), 0.255, -0.02, 0.05, mat='vred')
        box('vred', (0, 0.3, 0), (0.34, 0.2, 0.18), 0.03, None, None, 3); [box('vred', (0, y, 0), (0.42, 0.035, 0.26), 0.008) for y in (0.38, 0.418)]; [bolt((s * 0.17, 0.436, q * 0.09), UP, 0.013, 'galv') for s in (-1, 0, 1) for q in (-1, 1)]
        box('vred', (0, 0.5, 0), (0.2, 0.14, 0.15), 0.03, None, None, 3); [box('vred', (s * 0.075, 0.68, 0), (0.03, 0.26, 0.06), 0.006) for s in (-1, 1)]; box('vred', (0, 0.815, 0), (0.18, 0.05, 0.09), 0.012); cyl('steel', (0, 0.55, 0), (0, 1.02, 0), 0.019, None, 16)
        ring('vred', (0, 0.9, 0), UP, 0.22, 0.02, 48, 12); [cyl('vred', (0, 0.88, 0), (math.cos(t) * 0.22, 0.9, math.sin(t) * 0.22), 0.012, None, 10) for t in np.arange(5) * math.tau / 5]; cyl('vred', (0, 0.86, 0), (0, 0.925, 0), 0.042, None, 20); drip((0.1, 0.36, 0.131), AFT, 0.04, 0.1, 'crude'); drip((0.2215, 0.16, 0.0), OUT, 0.07, 0.2, 'crude'); drip((-0.2215, 0.12, 0.03), IN, 0.05, 0.18, 'stain')
    else:
        kit.lathe_as('vred', L([(PR + 0.004, -0.3), (PR + 0.055, -0.12), (PR + 0.055, 0.12), (PR + 0.004, 0.3)], [(PR + 0.02, -0.3), (PR + 0.02, 0.3)], [(PR + 0.05, -0.3), (PR + 0.05, 0.3)]), None, L(9, 6, 4)); solid('vred', (0, 0.02, 0), (0.44, 0.4, 0.2), () if near() else ('y-',)) if kit.Q != 2 else None
        if kit.Q != 2: [flange_(M, 0.255, -0.02, 0.05, sides_=(11, 7, 0), back=True, mat='vred') for M in (at((0, 0, -0.3)), at((0, 0, 0.3), ry(math.pi)))]
        four('vred', (0, 0.18, 0), (0, L(0.38, 0.56, 0.86), 0), L(0.34, 0.3, 0.2), L(0.18, 0.18, 0.2), AFT, kit.Q != 0)
        if near(): solid('vred', (0, 0.4, 0), (0.42, 0.075, 0.26), ()); four('vred', (0, 0.43, 0), (0, 0.57, 0), 0.2, 0.15, AFT, True); [four('vred', (s * 0.075, 0.56, 0), (s * 0.075, 0.82, 0), 0.03, 0.06, AFT) for s in (-1, 1)]; solid('vred', (0, 0.815, 0), (0.18, 0.05, 0.09), ()); three('steel', (0, 0.56, 0), (0, 1.02, 0), 0.023)
        elif kit.Q == 1: three('vred', (0, 0.55, 0), (0, 0.98, 0), 0.05)
        n = L(11, 7, 5)
        if near():
            ring_ = [(math.cos(t) * (0.22 + math.cos(k) * 0.022), 0.9 + math.sin(k) * 0.022, math.sin(t) * (0.22 + math.cos(k) * 0.022)) for t in np.arange(n) * math.tau / n for k in (0, math.tau / 4, math.tau / 2, -math.tau / 4)]; faces_ = [(i * 4 + k, i * 4 + (k + 1) % 4, ((i + 1) % n) * 4 + (k + 1) % 4, ((i + 1) % n) * 4 + k) for i in range(n) for k in range(4)]; put('vred', ring_, faces_)
            [three('vred', (0, 0.88, 0), (math.cos(t) * 0.22, 0.9, math.sin(t) * 0.22), 0.015) for t in np.arange(5) * math.tau / 5]
        else: V = [(math.cos(t) * r, 0.9, math.sin(t) * r) for r in (0.245, 0.185) for t in np.arange(n) * math.tau / n]; [faces('vred', [(a, b + 0.008 * d, c) for a, b, c in V], [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)], lambda _: (0, d, 0)) for d in (-1, 1)]
def support():
    """a stand 1 m tall, a saddle under a pipe along z"""
    if hi():
        box('trim', (0, 0.03, 0), (0.9, 0.06, 0.3), 0.004); [bolt((s * 0.38, 0.06, q * 0.09), UP, 0.012, 'galv', False) for s in (-1, 1) for q in (-1, 1)]; [box('trim', (s * 0.28, 0.5, 0), (0.07, 0.9, 0.12), 0.006) for s in (-1, 1)]; box('trim', (0, 0.955, 0), (0.7, 0.05, 0.16), 0.004); box('trim', (0, 0.5, 0), (0.52, 0.06, 0.05), 0.004)
        for s in (-1, 1): prism('trim', [(s * 0.2, 0.97), (s * 0.2, 1.07), (s * 0.135, 1.055), (s * 0.05, 0.99), (s * 0.03, 0.97)][::s], 'z', -0.07, 0.07, 0.004)
    else:
        solid('trim', (0, 0.03, 0), (0.9, 0.06, 0.3), ('y-',)) if kit.Q != 2 else None
        for s in (-1, 1): four('trim', (s * 0.28, 0.0, 0), (s * 0.28, 0.94, 0), L(0.07, 0.08, 0.1), 0.12, AFT) if kit.Q != 2 else strip('trim', (s * 0.28, 0, 0), (s * 0.28, 1.0, 0), 0.11, AFT)
        solid('trim', (0, L(0.965, 0.965, 0.96), 0), (0.7, 0.07, 0.16), () if kit.Q != 2 else ('y-', 'y+', 'x-', 'x+'))
        if near(): solid('trim', (0, 0.5, 0), (0.5, 0.06, 0.05), ('x-', 'x+')); [solid('trim', (s * 0.165, 1.02, 0), (0.07, 0.09, 0.14), ('y-', 'z-', 'z+') if False else ('y-',)) for s in (-1, 1)] if False else None

MAKE = dict(derrick=derrick, tank=tank, pump=pump, beam=beam, crank=crank, pitman=pitman, elbow=elbow, tee=tee, flange=flange, valve=valve, support=support)
def parts():
    for n, make in MAKE.items():
        with joint(n): make()
def build(): parts(); return kit.finish()

# ---- its materials -----------------------------------------------------------------------------------------------------------------------------
PAINTED = dict(rig=((0.5, 0.185, 0.105), dict(rough=0.6, wear=0.75, dust=0.22, streaks=0.5, rust=0.9)), trim=((0.29, 0.285, 0.27), dict(rough=0.55, wear=0.7, dust=0.35, streaks=0.5, rust=1.0)), clad=((0.68, 0.645, 0.545), dict(rough=0.55, wear=0.45, dust=0.3, streaks=0.8, rust=1.0)),
    jack=((0.72, 0.535, 0.125), dict(rough=0.55, wear=0.8, dust=0.22, streaks=0.7, rust=0.9)), mach=((0.5, 0.495, 0.445), dict(rough=0.5, wear=0.7, dust=0.3, streaks=0.6, rust=0.7)), motor=((0.36, 0.45, 0.43), dict(rough=0.5, wear=0.6, dust=0.35, streaks=0.4, rust=0.5)), pipe=((0.42, 0.4, 0.355), dict(rough=0.55, wear=0.55, dust=0.12, streaks=0.4, rust=1.0)),
    vred=((0.47, 0.115, 0.07), dict(rough=0.5, wear=0.8, dust=0.15, streaks=0.5, rust=0.7)), plate=((0.185, 0.18, 0.168), dict(rough=0.5, wear=1.1, dust=0.06, streaks=0.0, rust=0.8)))   # (what faces up is painted as if swept: the game lays the desert's dust on it)
def paints(P):
    works.paints(P, dict(derrick=0.0, tank=0.0, pump=0.0, beam=3.35, crank=1.4, pitman=1.8, elbow=0.9, tee=0.9, flange=0.9, valve=0.9, support=0.0))
    if hasattr(P, 'oil'): return
    P.oil = base_ = P.surface
    def bleach(t, c, k=0.4):   # the sun's taken the colour out of what faces it
        g = t.mul(t.step(t.up(), 0.1, 0.95), t.step(t.noise(0.8, 4, 0.6), 0.3, 0.7, 0.35, 1.0)); return t.mix(t.mul(g, k), c, tuple(min(1.0, x * 0.55 + 0.33) for x in c[:3]) if isinstance(c, tuple) else (0.6, 0.55, 0.47))
    def surface(t, n):
        if n in PAINTED:
            c, k = PAINTED[n]; col, p, r, m, h = coat(t, P, c, **k); col = bleach(t, col, {'rig': 0.36, 'jack': 0.34, 'vred': 0.3, 'plate': 0.0}.get(n, 0.14))
            # where the paint has given up: rust in patches, a paler rim of blistered paint round them, runs below
            w = {'rig': 0.03, 'trim': 0.02, 'jack': 0.0, 'clad': -0.045, 'pipe': 0.0, 'plate': 0.03}.get(n, -0.03); a, b, f = t.noise(1.15, 6, 0.72), t.noise(6.5, 6, 0.74), t.noise(60, 4, 0.7); s = t.add(t.add(t.mul(a, 0.62), t.mul(b, 0.42)), w)
            col = t.mix(t.mul(t.step(s, 0.545, 0.6), 0.4), col, tuple(min(1.0, x * 0.6 + 0.2) for x in c)); q = t.step(s, 0.6, 0.625); col = t.mix(t.mul(q, 0.88), col, t.mix(f, (0.225, 0.1, 0.052), (0.12, 0.062, 0.04)))
            run = t.mul(t.mul(t.step(t.noise(1.0, 5, 0.7, t.fall(17, 0.45)), 0.54, 0.74), t.step(t.m('ABSOLUTE', t.up()), 0.75, 0.35)), t.step(a, 0.42, 0.62)); col = t.mix(t.mul(run, 0.5), col, (0.27, 0.125, 0.06))
            return col, p, t.lerp(q, r, 0.85), m, t.add(h, t.mul(q, t.mul(f, 0.3)))
        if n in ('shell', 'roofp'):
            # white once: each plate its own shade, dust blown on low down, rust run from the welds and the roof's edge
            q = t.geo('Random Per Island'); c = t.mix(1.0, (0.755, 0.83, 0.875) if n == 'shell' else (0.66, 0.635, 0.56), t.add(0.93, t.mul(q, 0.1)), 'MULTIPLY'); a, b = t.noise(0.55, 5, 0.62), t.noise(3.4, 6, 0.68); wall = n == 'shell'; c = t.mix(t.mul(t.step(a, 0.42, 0.72), 0.20 if wall else 0.24), c, (0.66, 0.68, 0.66) if wall else (0.68, 0.61, 0.49)); c = t.mix(t.mul(t.step(b, 0.55, 0.8), 0.14), c, (0.45, 0.47, 0.47) if wall else (0.5, 0.45, 0.36))
            if n == 'roofp': c = t.mix(t.mul(t.step(t.noise(1.3, 6, 0.7), 0.4, 0.62), 0.62), c, (0.27, 0.225, 0.17)); c = t.mix(t.mul(t.step(t.noise(4.2, 6, 0.74), 0.58, 0.66), 0.7), c, (0.27, 0.125, 0.06))
            else:
                run = t.noise(1.0, 6, 0.7, t.fall(5.0, 0.16)); thin = t.noise(1.0, 5, 0.72, t.fall(21, 0.3, 5.0)); hy = t.height(); hang = t.add(t.step(hy, 4.6, 7.9), t.mul(t.mul(t.step(hy, 3.4, 6.2), t.step(hy, 6.45, 6.2)), 0.7))
                k = t.mul(t.mul(t.step(run, 0.44, 0.64), t.step(thin, 0.4, 0.62)), t.sat(t.add(0.2, hang))); c = t.mix(t.mul(k, 0.85), c, t.mix(thin, (0.42, 0.225, 0.105), (0.29, 0.135, 0.06))); c = t.mix(t.mul(t.step(thin, 0.52, 0.76), 0.3), c, (0.36, 0.31, 0.23))
                low = t.step(t.add(hy, t.mul(b, 0.9)), 1.0, 0.2); c = t.mix(t.mul(low, 0.34), c, (0.6, 0.49, 0.32))   # (the wall itself stays cool, with little sand on it: a soldier in sand colours stands in front of it)
            ao = t.ao(0.05); c = t.mix(t.mul(t.step(ao, 0.95, 0.55), 0.5), c, (0.26, 0.16, 0.09)); chip = t.step(t.add(t.noise(24, 7, 0.75, warp=0.4), t.add(t.mul(t.edge(0.02), 0.16), t.mul(a, 0.16))), 0.735, 0.755); c = t.mix(t.mul(chip, 0.85), c, t.mix(t.noise(60, 3, 0.6), (0.2, 0.085, 0.04), (0.115, 0.06, 0.035)))
            return c, 0.0, t.add(0.5, t.mul(b, 0.2)), 0.0, t.add(t.mul(a, 0.7), t.mul(chip, -0.3))
        if n in ('conc', 'buried'):
            q = t.geo('Random Per Island'); n1, n2, n3 = t.noise(1.7, 6, 0.66), t.noise(26, 6, 0.72), t.noise(120, 3, 0.8); c = t.mix(t.step(n1, 0.3, 0.72), (0.6, 0.555, 0.475), (0.46, 0.415, 0.345)); c = t.mix(t.mul(t.step(n2, 0.56, 0.75), 0.4), c, (0.36, 0.32, 0.26)); c = t.mix(t.mul(t.step(n3, 0.66, 0.8), 0.4), c, (0.24, 0.215, 0.18))
            ao = t.ao(0.12); c = t.mix(t.mul(t.step(ao, 0.95, 0.5), 0.5), c, (0.27, 0.22, 0.16)); low = t.step(t.add(t.height(), t.mul(n1, 0.2)), 0.42, 0.02); c = t.mix(t.mul(low, 0.75), c, (0.53, 0.415, 0.25)); drift = t.mul(t.step(t.up(), 0.6, 0.95), t.step(t.noise(2.1, 6, 0.7), 0.47, 0.62)); c = t.mix(t.mul(t.step(t.up(), 0.6, 0.95), 0.35), c, (0.2, 0.175, 0.14)); c = t.mix(t.mul(drift, 0.25), c, (0.56, 0.45, 0.285)); c = t.mix(t.mul(t.edge(0.02), 0.3), c, (0.68, 0.63, 0.54)); return c, 0.0, 0.9, 0.0, t.add(t.mul(n2, 0.8), t.mul(t.step(n3, 0.62, 0.75), -0.6))
        if n in ('plank', 'plankx'): c = timber(t, P, 0, (0.24, 0.185, 0.12), (0.135, 0.1, 0.064), (0.23, 0.2, 0.155), 0.9); return c
        if n == 'tinr':   # old galvanised sheets, rusting
            a, b, f = t.noise(1.9, 6, 0.7), t.noise(9, 6, 0.7), t.noise(70, 4, 0.7); q = t.geo('Random Per Island'); c = t.mix(1.0, (0.47, 0.46, 0.43), t.add(0.82, t.mul(q, 0.3)), 'MULTIPLY'); k = t.step(t.add(t.mul(a, 0.7), t.mul(b, 0.35)), 0.5, 0.62); return t.mix(t.mul(k, 0.85), c, t.mix(f, (0.3, 0.135, 0.06), (0.17, 0.08, 0.042))), 0.0, t.add(0.55, t.mul(f, 0.25)), 0.0, t.mul(f, 0.2)
        if n == 'crude': f = t.noise(9, 5, 0.65); return t.mix(t.step(f, 0.45, 0.75), (0.018, 0.0145, 0.011), (0.05, 0.036, 0.022)), 0.0, 0.32, 0.0, t.mul(f, 0.1)
        if n == 'stain': f = t.noise(7, 6, 0.72); return t.mix(t.step(f, 0.35, 0.7), (0.075, 0.056, 0.036), (0.16, 0.125, 0.085)), 0.0, 0.8, 0.0, t.mul(f, 0.2)
        if n == 'rusty': f = t.noise(16, 5, 0.7); return t.mix(f, (0.4, 0.2, 0.09), (0.26, 0.12, 0.055)), 0.0, 0.8, 0.0, 0.0
        if n == 'sand': a, f = t.noise(2.3, 5, 0.6), t.noise(1.0, 4, 0.6, t.pos((3.0, 16.0, 6.0)), 0.6); return t.mix(1.0, t.mix(a, (0.62, 0.475, 0.265), (0.5, 0.375, 0.2)), t.add(0.88, t.mul(f, 0.22)), 'MULTIPLY'), 0.0, 0.95, 0.0, t.mul(f, 1.6)
        if n == 'wire': return (0.1, 0.095, 0.085), 0.0, 0.5, 0.2, 0.0
        if n == 'under': return (0.17, 0.155, 0.13), 0.0, 0.9, 0.0, 0.0
        return base_(t, n)
    P.surface = surface
def dress(P, give=None): paints(P); P.dress(give)
PLAIN = dict(works.PLAIN, **{k: (*c, 0.55, 0) for k, (c, _) in PAINTED.items()}, shell=(0.68, 0.73, 0.76, 0.5, 0), roofp=(0.7, 0.65, 0.55, 0.6, 0), conc=(0.55, 0.5, 0.43, 0.9, 0), plank=(0.38, 0.32, 0.24, 0.8, 0), plankx=(0.38, 0.32, 0.24, 0.8, 0), tinr=(0.4, 0.33, 0.27, 0.6, 0), crude=(0.02, 0.016, 0.012, 0.3, 0), stain=(0.2, 0.16, 0.11, 0.8, 0), rusty=(0.33, 0.16, 0.07, 0.8, 0), sand=(0.56, 0.43, 0.24, 0.95, 0), wire=(0.1, 0.095, 0.085, 0.5, 0), under=(0.17, 0.155, 0.13, 0.9, 0))
FLOOR, CAMO = 0.0, 'vael'
VIEWS = dict(all=((9, 4.5, 38), (-2.5, 7.5, 0), 26), derrick=((-13, 3.0, 17), (0.6, 8.5, 1.5), 24), deck=((-6.4, 6.6, 7.4), (0.8, 4.6, -0.6), 28), floor=((-2.0, 5.6, 2.4), (1.6, 4.4, -1.4), 18), house=((8.6, 3.4, 5.4), (3.2, 4.6, -1.2), 30), top=((-7.5, 15.5, 9.0), (0, 18.4, 0), 26), block=((-5.2, 9.2, 6.6), (-0.3, 11.2, -0.4), 28), under=((-6.4, 1.5, -6.0), (0.4, 2.3, 0.4), 26),
    tank=((-24.5, 2.4, 13), (-15, 4.2, 0), 24), stair=((-8.0, 2.0, 9.5), (-13.4, 3.6, 2.0), 26), roof=((-22.5, 14.2, 9.0), (-15, 8.0, 0), 28), nozzle=((-8.4, 1.5, 4.0), (-10.6, 0.7, 1.7), 34), back=((-22.0, 2.0, -9.0), (-16.5, 3.4, -1.5), 26), pump=((16.6, 2.2, 13.6), (11.0, 1.9, 6.0), 26), gear=((7.4, 1.9, 1.9), (10.7, 0.95, 4.4), 32), well=((13.4, 1.6, 10.6), (11, 0.9, 8.2), 32), head=((14.2, 4.2, 10.2), (11, 3.4, 7.4), 34), fits=((5.6, 1.9, 14.6), (5.4, 0.55, 11.4), 30))
def assemble(by, B):
    keep = {}
    def lay(j, *Ms):
        for o in by.get(j, ()):
            for k, M in enumerate(Ms): c = o if k == 0 else o.copy(); (bpy.context.scene.collection.objects.link(c) if k else None); c.matrix_world = B @ M @ B.inverted()
    X = at((11, 0, 6)); ang = 2.3; piv = Vector((0, 3.35, 0)); pin = Vector((0.68, GY, GZ)) + rx(ang).to_3x3() @ Vector((0, 0, -0.85)); lo_, up_ = -0.55, 0.55
    f = lambda th: (piv + rx(th).to_3x3() @ Vector((0.62, -0.18, -2.15)) - (Vector((0.62, GY, GZ)) + rx(ang).to_3x3() @ Vector((0.06, 0, -0.85)))).length - 2.2
    for _ in range(24): m = (lo_ + up_) / 2; lo_, up_ = (lo_, m) if f(lo_) * f(m) <= 0 else (m, up_)
    arms = []
    for s in (-1, 1): a = Vector((s * 0.62, GY, GZ)) + rx(ang).to_3x3() @ Vector((0.06, 0, -0.85)); e = piv + rx(m).to_3x3() @ Vector((s * 0.62, -0.18, -2.15)); z = (e - a).normalized(); x = (Vector(OUT) - z * z.x).normalized(); y = z.cross(x); arms.append(X @ Matrix.Translation(a) @ Matrix((x, y, z)).transposed().to_4x4())
    lay('derrick', Matrix.Identity(4)); lay('tank', at((-15, 0, 0))); lay('pump', X); lay('beam', X @ at(piv, rx(m))); lay('crank', *(X @ at((s * 0.62, GY, GZ), rx(ang)) for s in (-1, 1))); lay('pitman', *arms)
    lay('valve', at((5.4, 0.6, 11.4), ry(math.pi / 2))); lay('flange', at((4.4, 0.6, 11.4), ry(math.pi / 2))); lay('tee', at((6.6, 0.6, 11.4), ry(-math.pi / 2))); lay('elbow', at((3.4, 0.6, 11.4), ry(0.4))); lay('support', at((7.6, 0, 11.4)), at((4.9, 0, 11.4), ry(math.pi / 2) @ Matrix.Diagonal((1, 0.43, 1, 1))))
    me = bpy.data.meshes.new('foot'); ob = bpy.data.objects.new('foot', me); s = 3.2; me.from_pydata([(x * s, -z * s, y) for x in (-1, 1) for y in (-0.4, 0.5) for z in (-1, 1)], [], [(0, 1, 3, 2), (4, 6, 7, 5), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]); bpy.context.scene.collection.objects.link(ob)

if __name__ == '__main__': works.save(build)
