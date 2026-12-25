"""The cable cars at full detail and as the game's levels: a cabin, its hanger with the grip on the haul rope, a station of stone and
larch, a pylon in flanged sections with its crosshead and sheaves, the bull wheel, its frame and drive, the hold-down gantry. The
game's fixed points (shared/map.js, the cable cars; drawCabin and drawCableStill in public/js/main.js): the rope's middle 4.5
above the cabin's floor, 1.17 above a pylon's column, 0.58 under a gantry's beam, 6.37 above the ground at the bull wheel, and 1.9
to either side; the station 9 m square, its floor at 1.0, its eaves at 4.6, a doorway 1.6 wide and to 3.3 in each gable, its steps
2.4 x 1.4 and 0.5 high; the column 0.62 thick at the foot and 0.42 at the top, whatever its height (sections 3 m long)."""
import math, sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from works import *
import works, kit

JOINTS = {k: (0, 0, 0) for k in ('cabin', 'hanger', 'station', 'column', 'foot', 'ladder', 'crosshead', 'frame', 'wheel', 'gantry')}
SETS = [{'cabin': (0, 0, 0), 'hanger': (0, 0, 0)}, *({k: (0, 0, 0)} for k in ('station', 'column', 'foot', 'ladder', 'crosshead', 'frame', 'wheel', 'gantry'))]
LIT, MAIN = {'lamp': 'lamps'}, ('station', 'foot', 'frame')
SETTLE, ROUND, CAPS = (0.02, 0.05, 0.16), 1.0, 0.0
DENS = {'cabin': 1.75, 'hanger': 1.1, 'station': 1.0, 'column': 0.9, 'foot': 0.8, 'ladder': 0.8, 'crosshead': 0.8, 'frame': 0.8, 'wheel': 0.9, 'gantry': 0.8, 'dark': 0.3, 'tin': 0.52, 'slab': 0.8, 'pinex': 0.6, 'pinez': 0.56, 'pine': 0.7, 'under': 0.12, 'soffit': 0.45}
STEELS = ('yellow', 'red_', 'white_', 'grey_', 'coal')
SPREAD, ROPE = 1.9, 0.04
SQ = math.sqrt

# ---- the cabin: 2.2 x 2.3, its section a rounded square ------------------------------------------------------------------------
HX, HZ, E_ = 1.1, 1.15, 5.0
_t = np.linspace(0, math.pi / 2, 4001); _x, _z = HX * np.cos(_t) ** (2 / E_), HZ * np.sin(_t) ** (2 / E_); _s = np.concatenate([[0], np.cumsum(np.hypot(np.diff(_x), np.diff(_z)))]); QL = float(_s[-1])
def rim(s, k=1.0, out=0.0):
    """a place on a quarter of the section, s metres round it from the middle of the +x side; k: how wide it is there, out: off it"""
    x, z = (float(np.interp(s, _s, a)) for a in (_x, _z)); a, b = max(0.0, s - 0.01), min(QL, s + 0.01); d = Vector((float(np.interp(b, _s, _z) - np.interp(a, _s, _z)), float(np.interp(a, _s, _x) - np.interp(b, _s, _x)))).normalized()
    return x * k + d.x * out, z * k + d.y * out
def wide(y): return float(np.interp(y, (0.08, 1.02, 2.1, 2.42, 2.45), (0.92, 1.0, 1.0, 0.97, 0.975)))
LINES = L_ = None
def ways(s0, s1):   # the lines a level keeps round a quarter
    if hi(): n = max(1, round((s1 - s0) / 0.03)); return [s0 + (s1 - s0) * i / n for i in range(n + 1)]
    C = {0: (0.0, 0.55, 0.8, 0.94, 1.03, 1.12, 1.21, 1.35, 1.62, QL), 1: (0.0, 0.8, 0.98, 1.12, 1.27, QL), 2: (0.0, 0.93, 1.2, QL)}[kit.Q]
    return [s0] + [c for c in C if s0 + 0.03 < c < s1 - 0.03] + [s1]
def patch(mat, s0, s1, ys, o0, o1, b=0.0, inner=None, rims=True):
    """a piece of the cabin's shell between two places round it, from o0 to o1 off its section, over the heights ys; inner: its inside's own material"""
    S = ways(s0, s1); at_ = lambda s, y, o: (lambda p: (p[0], y, p[1]))(rim(s, wide(y), o)); n, m = len(S), len(ys)
    if hi() and b and len(ys) == 2: ys = [ys[0], ys[0] + b, ys[1] - b, ys[1]]; m = 4; S = [S[0], S[0] + b, *S[1:-1], S[-1] - b, S[-1]] if s1 - s0 > b * 3 else S; n = len(S)
    drop = lambda i, j: b if hi() and b and (i in (0, n - 1) or j in (0, m - 1)) else 0.0
    A = [at_(s, y, o1 - drop(i, j)) for i, s in enumerate(S) for j, y in enumerate(ys)]; B = [at_(s, y, o0) for s in S for y in ys]; Q_ = [(i * m + j, (i + 1) * m + j, (i + 1) * m + j + 1, i * m + j + 1) for i in range(n - 1) for j in range(m - 1)]
    faces(mat, A, Q_, lambda c: (c.x, 0, c.z)); faces(inner or mat, B, Q_, lambda c: (-c.x, 0, -c.z)) if o0 is not None else None
    if rims:
        V = A + B; k = n * m
        for j, w in ((0, DOWN), (m - 1, UP)): faces(mat, V, [(i * m + j, (i + 1) * m + j, (i + 1) * m + j + k, i * m + j + k) for i in range(n - 1)], lambda _: w)
        for i, g in ((0, -1), (n - 1, 1)):
            t = Vector(A[(min(i + 1, n - 1)) * m]) - Vector(A[max(i - 1, 0) * m]); w = tuple(t * g); faces(mat, V, [(i * m + j, i * m + j + 1, i * m + j + 1 + k, i * m + j + k) for j in range(m - 1)], lambda _: w)
SILL, HEAD, T_ = 1.1, 2.1, 0.05
def cabin():
    LEAF = 0.53
    def q():
        # the lower body, the band under the windows, the one over them
        patch('red_', 0.0, QL, [0.13, 0.5, 0.97] if hi() else [0.13, 0.97], -T_, 0.0, 0.0, 'lining', False)
        patch('yellow', 0.0, QL, [0.965, SILL], -T_ - 0.008, 0.012, 0.004)
        patch('yellow', 0.0, QL, [0.075, 0.165], -T_, 0.014, 0.004)
        patch('red_', 0.0, QL, [HEAD, 2.425], -T_, 0.0, 0.0, 'lining')
        patch('red_', 1.073, 1.187, [SILL, HEAD], -T_, 0.0, 0.0)                               # the corner post: slim, riders are shot at and shoot through the windows
        patch('red_', QL - 0.024, QL, [SILL, HEAD], -0.05, -0.006, 0.0) if kit.Q != 2 else None    # half the end's mullion
        # the door's leaf, sliding along the outside: its meeting stile, its outer stile
        if near(): patch('red_', 0.004, LEAF, [0.2, 0.955], 0.0, 0.014, 0.004, None); patch('red_', 0.004, LEAF, [HEAD, 2.2], 0.0, 0.014, 0.004, None)
        if kit.Q != 2: patch('red_', 0.004, 0.032, [SILL, HEAD], -0.026, 0.014, 0.003)
        else: patch('red_', 0.0, 0.05, [SILL, HEAD], -0.04, 0.014)
        if near(): patch('red_', LEAF - 0.018, LEAF, [SILL, HEAD], -0.004, 0.014, 0.003)
        if hi():
            for y in (SILL, HEAD): patch('rubber', 0.045, 1.05, [y - 0.012, y + 0.012], -T_ - 0.012, 0.018, 0.003); patch('rubber', 1.21, QL - 0.028, [y - 0.012, y + 0.012], -T_ - 0.012, 0.018, 0.003)
            patch('galv', 0.0, 1.0, [2.215, 2.255], 0.0, 0.03, 0.003, None); patch('dark', 0.0, 1.0, [2.206, 2.215], 0.0, 0.02, 0.0, None)   # the rail the leaf hangs from, its hangers
            for s in (0.12, 0.42): patch('galv', s - 0.035, s + 0.035, [2.12, 2.215], 0.014, 0.022, 0.002, None); [bolt((*(lambda p: (p[0], y, p[1]))(rim(s, wide(y), 0.022)),), OUT, 0.008, 'galv') for y in (2.14, 2.18)]
            patch('galv', 0.0, 1.0, [0.172, 0.194], 0.0, 0.022, 0.003, None)
            patch('dark', 0.003, LEAF - 0.06, [0.235, 0.2385], 0.0, 0.0155, 0.0, None)
            # pressed panels: a swage round the end's lower body, louvres under its window, the number plate's bare square
            for y in (0.32, 0.78): patch('red_', 1.36, QL, [y - 0.018, y + 0.018], -0.004, 0.009, 0.005, None)
            for k in range(4): y = 0.44 + k * 0.05; patch('red_', QL - 0.3, QL - 0.04, [y, y + 0.03], -0.004, 0.012, 0.006, None); patch('dark', QL - 0.29, QL - 0.05, [y - 0.006, y], -0.004, 0.003, 0.0, None)
            for s in np.linspace(0.6, QL - 0.05, 11): x, z = rim(s, wide(0.12), 0.014); a, b = rim(s, 1, 0), rim(s, 1, 1); screw((x, 0.12, z), (b[0] - a[0], 0, b[1] - a[1]), 0.0075, 'galv')
            for s in np.linspace(0.62, QL - 0.05, 9): x, z = rim(s, wide(2.38), 0.0); a, b = rim(s, 1, 0), rim(s, 1, 1); rivet((x, 2.385, z), (b[0] - a[0], 0, b[1] - a[1]), 0.0075, 'red_')
        # skis stand outside: a rack of tubes on the leaf
        if near():
            x0 = rim(0.3, wide(0.45), 0.014)[0]
            if hi():
                for y in (0.36, 0.64): box('galv', (x0 + 0.05, y, 0.3), (0.1, 0.028, 0.35), 0.004)
                for z in (0.175, 0.258, 0.341, 0.425):
                    lathe('coal', [(0.036, 0.0), (0.036, 0.36), (0.031, 0.36), (0.031, 0.02), (0, 0.02)], at((x0 + 0.056, 0.31, z), Y_), 24)
            else: solid('coal', (x0 + 0.052, 0.49, 0.3), (0.09, 0.35, 0.33), ('x-',))
        # the roof: its lip, the pressed panels, the ribs across it
        R0 = lambda s, k, y: (rim(s, k)[0], y, rim(s, k)[1]); prof = [(0.985, 2.405), (1.005, 2.415), (1.005, 2.452), (0.985, 2.475), (0.93, 2.56), (0.6, 2.655), (0.0, 2.685)] if hi() else L([(1.0, 2.41), (1.005, 2.45), (0.93, 2.56), (0.6, 2.655), (0.0, 2.685)], [(1.0, 2.41), (1.005, 2.45), (0.93, 2.56), (0.0, 2.685)], [(1.0, 2.41), (0.93, 2.56), (0.0, 2.67)])
        S = ways(0, QL); V = [R0(s, k, y) for s in S for k, y in prof]; m = len(prof); faces('white_', V, [q_ for i in range(len(S) - 1) for j in range(m - 1) for q_ in [(i * m + j, (i + 1) * m + j, (i + 1) * m + j + 1, i * m + j + 1) if prof[j + 1][0] > 0 else (i * m + j, (i + 1) * m + j, i * m + j + 1)]], lambda c: (c.x * 0.3, 1.0 if c.y > 2.452 else 0.0, c.z * 0.3) if c.y > 2.42 else (c.x, 0, c.z))
        if hi():
            for z in (0.2, 0.52, 0.84): sweep('white_', [(x, float(np.interp(x, (0.42, 0.66, 1.0), (2.671, 2.655, 2.572))) , z * (1 - 0.0 * x)) for x in np.linspace(0.42, 0.97, 12)], [(math.cos(math.pi * i / 6) * 0.022, math.sin(math.pi * i / 6) * 0.012) for i in range(7)] + [(-0.022, -0.02), (0.022, -0.02)], up=UP)
        # inside: the ceiling
        C = [(rim(s, 0.955)[0], 2.4, rim(s, 0.955)[1]) for s in ways(0, QL)] + [(0, 2.4, 0)]; faces('lining', C, [(i, i + 1, len(C) - 1) for i in range(len(C) - 2)], lambda _: DOWN)
        if hi(): patch('galv', 0.1, 0.95, [2.16, 2.185], -T_ - 0.06, -T_ - 0.035, 0.004); patch('galv', 0.1, 0.13, [2.15, 2.195], -T_ - 0.05, -T_, 0.0); patch('galv', 0.92, 0.95, [2.15, 2.195], -T_ - 0.05, -T_, 0.0)
        # the floor: ribbed rubber on a plate, seen from under too
        F = [(rim(s, 0.92, -T_ + 0.004)[0], rim(s, 0.92, -T_ + 0.004)[1]) for s in ways(0, QL)]; n = len(F)
        for y, mat, w in ((0.13, 'mat', UP), (0.082, 'grey_', DOWN)): faces(mat, [(x, y, z) for x, z in F] + [(0, y, 0)], [(i, i + 1, n) for i in range(n - 1)], lambda _: w)
        if hi(): [box('mat', (w / 2, 0.131, z), (w, 0.006, 0.018), 0.002) for z in np.arange(0.02, 1.0, 0.04) for w in [min(0.9, 0.92 * HX * (1 - ((z + 0.01) / (0.92 * HZ)) ** E_) ** (1 / E_) - 0.09)]]; box('galv', (0.965, 0.135, 0.25), (0.07, 0.012, 0.5), 0.003); [box('grey_', (0.43, 0.07, z), (0.86, 0.03, 0.07), 0.004) for z in (0.25, 0.8)]
    quarters('cabinq', q)
    # the benches: slats on bent steel legs, both facing the same way
    for zc in (0.25, -0.7):
        with frame(at((0, 0, zc))):
            def bench():
                if hi():
                    for k in range(5): box('slat', (0, 0.44, -0.165 + k * 0.083), (1.72, 0.028, 0.07), 0.006)
                    for k in range(5): box('slat', (0, 0.56 + k * 0.105, -0.196 - k * 0.012), (1.74, 0.088, 0.024), 0.006, rx(-0.11))
                    for x in (-0.72, 0.0, 0.72): bar('grey_', [(x, 0.13, 0.13), (x, 0.42, 0.14), (x, 0.42, -0.17), (x, 1.02, -0.262)], 0.036, 0.018, 0.05, up=OUT); bar('grey_', [(x, 0.13, -0.15), (x, 0.42, -0.15)], 0.036, 0.018, up=OUT); [bolt((x, 0.456, -0.165 + k * 0.083), UP, 0.006, 'galv', False) for k in range(5)]
                else:
                    solid('slat', (0, 0.438, 0.0), (1.74, 0.034, 0.41)); box('slat', (0, 0.77, -0.222), (1.74, 0.53, 0.03), 0.0, rx(-0.11)) if kit.Q != 2 else solid('slat', (0, 0.72, -0.22), (1.74, 0.6, 0.04))
                    if kit.Q == 0: [solid('grey_', (x, 0.275, 0.0), (0.03, 0.29, 0.3), ('y+', 'y-')) for x in (-0.72, 0.0, 0.72)]
            stamp('bench', bench, Matrix.Identity(4))
    # on the roof: the pad the hanger stands on, on four rubber blocks; the door's drive; the beacon's foot; the lamp inside
    if hi():
        box('grey_', (0, 2.72, 0), (0.66, 0.045, 0.76), 0.008)
        for x in (-0.25, 0.25):
            for z in (-0.3, 0.3): lathe('rubber', [(0.06, 0), (0.05, 0.02), (0.06, 0.04)], at((x, 2.675, z), Y_), 24); nut((x, 2.742, z), UP, 0.013, 'galv')
        box('white_', (0, 2.752, -0.27), (0.44, 0.075, 0.17), 0.012); [box('dark', (0, 2.745 + k * 0.014, -0.356), (0.3, 0.006, 0.004), 0) for k in range(3)]
        lathe('coal', [(0, 0), (0.075, 0), (0.075, 0.02), (0.05, 0.035), (0, 0.035)], at((0, 2.742, 0.3), Y_), 28)
        box('galv', (0, 2.385, 0), (0.52, 0.03, 0.2), 0.008); box('lens', (0, 2.367, 0), (0.46, 0.012, 0.15), 0.003)
    elif kit.Q == 0: solid('grey_', (0, 2.71, 0), (0.66, 0.064, 0.76), ('y-',)); solid('white_', (0, 2.766, -0.27), (0.44, 0.05, 0.17), ('y-',)); solid('lens', (0, 2.385, 0), (0.5, 0.03, 0.19), ('y+',))
    else: solid('grey_', (0, 2.72, 0), (0.66, 0.08, 0.76), ('y-',))
    if near():
        for M in (Matrix.Identity(4), MX):
            def drive():
                pipe('galv', (0.2, 2.76, 0.05), (0.92, 2.7, 0.05), 0.014); pipe('galv', (0.92, 2.7, 0.05), (1.02, 2.47, 0.05), 0.014)
                if hi(): box('galv', (0.62, 2.69, 0.05), (0.03, 0.07, 0.06), 0.004); ball('steel', (0.92, 2.7, 0.05), 0.022)
            stamp('doordrive', drive, M)

# ---- the hanger -----------------------------------------------------------------------------------------------------------------
TOP = 4.5   # the rope's middle over the floor
def hanger():
    # the saddle on the roof, and the arm: out past the crossheads' ends, up, and in over the rope
    if hi():
        box('coal', (0, 2.752, 0.06), (0.36, 0.024, 0.34), 0.004); [box('coal', (0, 2.81, 0.06 + s * 0.11), (0.3, 0.11, 0.028), 0.006) for s in (-1, 1)]; cyl('steel', (0, 2.82, -0.1), (0, 2.82, 0.22), 0.028, None, 24); [nut((x, 2.764, 0.06 + s * 0.14), UP, 0.015, 'steel') for x in (-0.14, 0.14) for s in (-1, 1)]
    else: solid('coal', (0, 2.8, 0.06), (0.3, 0.13, 0.28), ('y-',))
    A = [(0.0, 2.83, 0.06), (0.9, 2.85, 0.02), (0.9, TOP + 0.44, 0.0), (0.05, TOP + 0.44, 0.0)]
    P = fillet(A, 0.42, L(8, 3, 2) if not hi() else 12); F = []
    ring_ = [(-0.055, -0.08), (0.055, -0.08), (0.055, 0.08), (-0.055, 0.08)] if not hi() else flat(0.11, 0.16, 0.014)
    with stand(): sweep('coal', P, ring_, up=(0, 0, 1))
    if hi():
        for s in (-1, 1):
            for c, a0 in (((0.62, 3.13), -1), ((0.62, 4.66), 1)): pass
        weld([(p[0], p[1], p[2] + 0.056) for p in P[4:-4]], 0.004, 'coal'); weld([(p[0], p[1], p[2] - 0.056) for p in P[4:-4]], 0.004, 'coal')
        for y in (3.3, 3.62, 3.94, 4.26): pipe('galv', (0.9, y, -0.16), (0.9, y, 0.16), 0.013, 12)
        [bolt((0.82, y, z), IN, 0.012, 'coal') for y in (3.42, 3.5) for z in (-0.03, 0.03)]
    elif kit.Q == 0:
        for y in (3.3, 3.62, 3.94, 4.26): pipe('galv', (0.9, y, -0.16), (0.9, y, 0.16), 0.015)
    # the damper that keeps it from swinging
    if near():
        a, b = Vector((0.13, 2.86, -0.09)), Vector((0.85, 3.46, -0.09)); d = (b - a).normalized(); pipe('steel', a, a.lerp(b, 0.55), 0.016, 16); pipe('yellow', a.lerp(b, 0.42), b, 0.03, 20)
        if hi(): [ball('steel', p, 0.034) for p in (a, b)]; cyl('coal', (0.85, 3.46, -0.13), (0.85, 3.46, 0.0), 0.018, None, 16)
    # the carriage on the rope: two sheaves in a frame, the grip between them, its springs and its lever
    if hi():
        for s in (-1, 1): prism('coal', [(-0.52, TOP + 0.3), (-0.45, TOP + 0.4), (0.45, TOP + 0.4), (0.52, TOP + 0.3), (0.52, TOP + 0.1), (0.3, TOP + 0.05), (0.2, TOP + 0.2), (-0.2, TOP + 0.2), (-0.3, TOP + 0.05), (-0.52, TOP + 0.1)], 'x', s * 0.062 - 0.007, s * 0.062 + 0.007, 0.003)
        box('coal', (0, TOP + 0.4, 0), (0.2, 0.03, 0.62), 0.005); [nut((s * 0.07, TOP + 0.415, z), UP, 0.013, 'steel') for s in (-1, 1) for z in (-0.25, 0.25)]
        # the jaws round the rope
        with frame(at((0, 0, 0))):
            for s in (-1, 1): prism('steel', [(s * 0.052, -0.075), (s * 0.03, -0.045), (s * 0.043, 0.0), (s * 0.03, 0.03), (s * 0.012, 0.046), (s * 0.03, 0.16), (s * 0.085, 0.17), (s * 0.095, 0.02)][::s], 'z', -0.14, 0.14, 0.004, M=at((0, TOP, 0)))
        for z in (-0.085, 0.085): spring('yellow', (-0.28, TOP + 0.13, z), (-0.1, TOP + 0.13, z), 0.05, 0.0085, 6); cyl('steel', (-0.31, TOP + 0.13, z), (0.12, TOP + 0.13, z), 0.017, None, 16); nut((0.12, TOP + 0.13, z), OUT, 0.02, 'steel')
        box('coal', (-0.29, TOP + 0.13, 0), (0.02, 0.11, 0.3), 0.004)
        bar('steel', [(-0.24, TOP + 0.21, 0), (-0.3, TOP + 0.42, 0), (-0.22, TOP + 0.56, 0)], 0.035, 0.022, 0.04, up=(0, 0, 1)); cyl('rubber', (-0.22, TOP + 0.56, -0.05), (-0.22, TOP + 0.56, 0.05), 0.045, None, 28, 0.006); box('coal', (-0.16, TOP + 0.22, 0), (0.2, 0.03, 0.08), 0.004)
    else:
        solid('coal', (0, TOP + 0.29, 0), (0.15, 0.24, 1.0))
        if kit.Q == 0: solid('steel', (0, TOP + 0.05, 0), (0.16, 0.24, 0.28), ('y+',)); solid('yellow', (-0.19, TOP + 0.13, 0), (0.22, 0.1, 0.27), ('x+',)); solid('rubber', (-0.22, TOP + 0.52, 0), (0.08, 0.12, 0.09), ('y-',))
    for z in (-0.36, 0.36): sheave((0, TOP + ROPE + 0.1, z), 0.1, 0.145, 0.085, OUT, 'grey_')

# ---- the station ----------------------------------------------------------------------------------------------------------------
S, W, FL, EAVE, K_ = 4.5, 0.4, 1.0, 4.6, 0.47   # half its side, its walls, its floor, where the roof meets the long walls, the roof's slope
DOOR, WX, WZ, WY = 0.8, (1.9, 3.4), (1.2, 3.0), (2.0, 3.4)
HIP, KH = 5.85, 0.75; ZR = S - (EAVE + S * K_ - HIP) / KH   # the gables are hipped from this height (the bull wheel turns in over them): the ridge ends at ZR
OX, OZ = 1.0, 0.6   # how far the roof stands out
def roofy(x): return EAVE + (S - x) * K_
XH = S - (HIP - EAVE) / K_; YE = HIP - OZ * KH; XE = S - (YE - EAVE) / K_   # half the hip's width at the wall and at its own eave
CORNER = 0.17
def quarter():
    out, inn = S, S - W
    gab, lng = [(DOOR, FL, 3.3), None], None
    gh = [(-0.1, DOOR, FL - 0.1, 3.3), (*WX, *WY)]; lh = [(*WZ, *WY)]
    GO, LO = (lambda u, v: (u, v, out)), (lambda u, v: (out, v, u)); GI, LI = (lambda u, v: (u, v, inn)), (lambda u, v: (inn, v, u))
    # ---- outside: larch standing up the walls
    if hi():
        grid('dark', [0, DOOR, *WX, S], [FL, *WY, 3.3, EAVE + 0.2], gh, lambda u, v: (u, v, out - 0.024), AFT); grid('dark', [0, *WZ, S], [FL, *WY, EAVE], lh, lambda u, v: (out - 0.024, v, u), OUT)
        boards('larchy', [0, DOOR, *WX, S - CORNER + 0.01], 0.17, FL + 0.03, EAVE, gh, lambda a, b, c, d, o: box('larchy', ((a + b) / 2, (c + d) / 2, out - 0.011 + o), (b - a, d - c, 0.022), 0.0035))
        boards('larchy', [0, *WZ, S - CORNER + 0.01], 0.17, FL + 0.03, EAVE - 0.05, lh, lambda a, b, c, d, o: box('larchy', (out - 0.011 + o, (c + d) / 2, (a + b) / 2), (0.022, d - c, b - a), 0.0035))
    else:
        grid('larchy', [0, DOOR, *WX, S], [FL, *WY, 3.3, EAVE], gh, GO, AFT); grid('larchy', [0, *WZ, S], [FL, *WY, EAVE], lh, LO, OUT)
    # the gable over the eaves: boards lying across, up to the hip
    Ys = [EAVE + 0.0, HIP + 0.1]
    if hi():
        n = 7
        for i in range(n):
            y0, y1 = EAVE + (HIP + 0.05 - EAVE) * i / n, EAVE + (HIP + 0.05 - EAVE) * (i + 1) / n + 0.02; x1 = min(S, S - ((y0 + y1) / 2 - EAVE) / K_ + 0.05); a = 0.0
            for e in ([x1] if x1 < 2.6 else [x1 * (0.45 if i % 2 else 0.62), x1]): box('larchx', ((a + e) / 2, (y0 + y1) / 2, out - 0.004), (e - a - 0.004, y1 - y0, 0.02), 0.003, rx(0.07)); a = e
        prism('trimw', rect(0, S + 0.02, EAVE - 0.045, EAVE + 0.075), 'z', out, out + 0.038, 0.006)
    else: faces('larchx', [(0, EAVE, out), (S, EAVE, out), (XH, HIP, out), (0, HIP, out)], [(0, 1, 2, 3)], lambda _: AFT)
    if kit.Q == 0: solid('trimw', (S / 2, EAVE + 0.015, out + 0.016), (S, 0.12, 0.04), ('z-', 'x-'))
    # the corner's boards, a foot board all round
    if kit.Q != 2:
        q = CORNER; c = 0.036
        if hi(): box('trimw', (S + c - q / 2 - 0.0, (FL + EAVE) / 2, S + c / 2), (q, EAVE - FL - 0.02, c), 0.005); box('trimw', (S + c / 2, (FL + EAVE) / 2 - 0.02, S - q / 2), (c, EAVE - FL - 0.06, q), 0.005)
        else: solid('trimw', (S - q / 2 + c, (FL + EAVE) / 2, S - q / 2 + c), (q, EAVE - FL, q), ('y+', 'y-', 'x-', 'z-')); faces('trimw', [(S + c - q, FL, S), (S + c - q, EAVE, S), (S + c - q, EAVE, S + c), (S + c - q, FL, S + c), (S, FL, S + c - q), (S, EAVE, S + c - q), (S + c, EAVE, S + c - q), (S + c, FL, S + c - q)], [(0, 1, 2, 3)], lambda _: IN); faces('trimw', [(S, FL, S + c - q), (S, EAVE, S + c - q), (S + c, EAVE, S + c - q), (S + c, FL, S + c - q)], [(0, 1, 2, 3)], lambda _: FWD)
    else: solid('trimw', (S - 0.08 + 0.03, (FL + EAVE) / 2, S - 0.08 + 0.03), (0.17, EAVE - FL, 0.17), ('y+', 'y-'))
    if hi(): box('larchx', ((DOOR + S) / 2 - 0.05, FL + 0.075, out + 0.01), (S - DOOR - 0.28, 0.13, 0.022), 0.005); box('larchz', (out + 0.01, FL + 0.075, S / 2 - 0.05), (0.022, 0.13, S - 0.28), 0.005)
    # ---- the windows and the doorway: linings, casings, sashes, shutters
    def opening(P, u0, u1, v0, v1, door=False, half=False):
        """P(u, v, d): a place on the wall, d in from its outside; half: it reaches over the quarter's edge at u 0"""
        o = 0.0; Z = P(0, 0, 0); n = Vector(P(0, 0, -1)) - Vector(Z); X = Vector(P(1, 0, 0)) - Vector(Z)
        def bx(mat, a, b, c, d, e, f, bev=0.004):   # u, v, depth from e to f (in)
            A, B = Vector(P(a, c, e)), Vector(P(b, d, f)); s = B - A
            if hi(): box(mat, (A + B) / 2, [abs(x) for x in s], bev)
            else: solid(mat, (A + B) / 2, [abs(x) for x in s])
        # the lining through the wall
        for (a, c), (b, d), w in (((u1, v0), (u1, v1), -X), ((u0, v0), (u0, v1), X), ((u0, v1), (u1, v1), Vector(DOWN)), ((u0, v0), (u1, v0), Vector(UP))):
            if half and (a, b) == (u0, u0): continue
            if door and w.y > 0: continue
            faces('trimw', [P(a, c, 0), P(b, d, 0), P(b, d, W), P(a, c, W)], [(0, 1, 2, 3)], lambda _: w)
        if kit.Q == 2 and not door: faces('glass', [P(u0, v0, 0.1), P(u1, v0, 0.1), P(u1, v1, 0.1), P(u0, v1, 0.1)], [(0, 1, 2, 3)], lambda _: n); faces('glass', [P(u0, v0, 0.14), P(u1, v0, 0.14), P(u1, v1, 0.14), P(u0, v1, 0.14)], [(0, 1, 2, 3)], lambda _: -n)
        c = 0.095
        if kit.Q == 2:   # far off: the casing's face, the shutters'
            pl = lambda mat, a, b, e, f, d: faces(mat, [P(a, e, d), P(b, e, d), P(b, f, d), P(a, f, d)], [(0, 1, 2, 3)], lambda _: n)
            pl('trimw', u1, u1 + c, v0, v1, -0.03); pl('trimw', u0 if half else u0 - c, u1 + c, v1, v1 + c + 0.015, -0.034)
            if not half: w = (u1 - u0) / 2; pl('trimw', u0 - c, u0, v0, v1, -0.03); pl('trimw', u0 - c, u1 + c, v0 - 0.055, v0, -0.07); pl('shutter', u1 + c + 0.015, u1 + c + w - 0.005, v0, v1, -0.052); pl('shutter', max(0.02, u0 - c + 0.005 - w), u0 - c - 0.015, v0, v1, -0.052)
            return
        # casings, inside and out
        for e, f in ((-0.03, 0.0), (W, W + 0.02)):
            bx('trimw', u1, u1 + c, v0 - (0 if door else 0.0), v1, e, f); bx('trimw', u0 if half else u0 - c, u1 + c, v1, v1 + c + 0.015, e * 1.15 if e < 0 else e, f)
            if not half: bx('trimw', u0 - c, u0, v0, v1, e, f)
        if door: return
        bx('trimw', u0 - c - 0.03, u1 + c + 0.03, v0 - 0.055, v0, -0.075, 0.09); bx('trimw', u0 - c, u1 + c, v0 - 0.04, v0, W - 0.02, W + 0.05)   # the sills
        m = (u0 + u1) / 2; g = 0.12
        for a, b in ((u0, m), (m, u1)):   # two sashes of two panes
            for q_ in ((a, a + 0.055, v0, v1), (b - 0.055, b, v0, v1), (a + 0.05, b - 0.05, v0, v0 + 0.07), (a + 0.05, b - 0.05, v1 - 0.055, v1), (a + 0.05, b - 0.05, (v0 + v1) / 2 + 0.17, (v0 + v1) / 2 + 0.2)):
                if near(): bx('trimw', *q_, g - 0.022, g + 0.022, 0.005)
        if hi(): [bx('glass', a + 0.05, b - 0.05, v0 + 0.06, v1 - 0.05, g - 0.003, g + 0.003, 0.0) for a, b in ((u0, m), (m, u1))]; [handle(P(m - 0.02, v0 + 0.62, W - 0.28 + g), P(m - 0.02, v0 + 0.72, W - 0.28 + g), -n, 0.03, 0.005, 'galv', False)]
        else: faces('glass', [P(a, b, g - 0.003) for a, b in ((u0, v0), (u1, v0), (u1, v1), (u0, v1))], [(0, 1, 2, 3)], lambda _: n); faces('glass', [P(a, b, g + 0.003) for a, b in ((u0, v0), (u1, v0), (u1, v1), (u0, v1))], [(0, 1, 2, 3)], lambda _: -n)
        # the shutters, folded back on the wall
        w = (u1 - u0) / 2
        for a, b, s in ((u1 + c + 0.015, u1 + c + 0.015 + w - 0.02, 1), (u0 - c - 0.015 - w + 0.02, u0 - c - 0.015, -1)):
            if a < 0.02: a = 0.02
            if hi():
                k = max(2, round((b - a) / 0.15)); [bx('shutter', a + (b - a) * i / k + 0.002, a + (b - a) * (i + 1) / k - 0.002, v0, v1, -0.052 + R.uniform(-0.001, 0.001), -0.028, 0.004) for i in range(k)]
                for v in (v0 + 0.2, v1 - 0.2): bx('shutter', a + 0.03, b - 0.03, v - 0.05, v + 0.05, -0.074, -0.05, 0.006); bx('coal', (a if s > 0 else b - 0.3), (a + 0.3 if s > 0 else b), v - 0.018, v + 0.018, -0.079, -0.072, 0.002); [bolt(P((a + 0.06 + 0.1 * i) if s > 0 else (b - 0.06 - 0.1 * i), v, -0.079), n, 0.008, 'coal', False) for i in range(3)]
                bx('coal', (a + b) / 2 - 0.015, (a + b) / 2 + 0.015, v0 - 0.06, v0 + 0.03, -0.085, -0.075, 0.003)
            else: bx('shutter', a, b, v0, v1, -0.058, 0.0)
    opening(lambda u, v, d: (u, v, out - d), *WX, *WY); opening(lambda u, v, d: (out - d, v, u), *WZ, *WY); opening(lambda u, v, d: (u, v, out - d), 0.0, DOOR, FL, 3.3, True, True)
    if kit.Q == 2: faces('white_', [(0, 3.66, out + 0.06), (1.83, 3.66, out + 0.06), (1.83, 4.24, out + 0.06), (0, 4.24, out + 0.06)], [(0, 1, 2, 3)], lambda _: AFT)
    # over the door: the board with the cable car's own sign, two lamps on swan necks
    if kit.Q != 2:
        if hi():
            box('white_', (0.9, 3.95, out + 0.045), (1.8, 0.52, 0.03), 0.0); [box('coal', q_[:3], q_[3:], 0.006) for q_ in ((0.9, 4.225, out + 0.05, 1.84, 0.035, 0.05), (0.9, 3.675, out + 0.05, 1.84, 0.035, 0.05), (1.81, 3.95, out + 0.05, 0.035, 0.585, 0.05))]; box('coal', (1.3, 3.95, out + 0.015), (0.06, 0.4, 0.04), 0.0)
            z = out + 0.0605; I = lambda poly, m='ink': prism(m, poly, 'z', z, z + 0.0012, 0.0)
            I([(0, 3.985), (0.0, 3.86), (0.012, 3.775), (0.1, 3.765), (0.135, 3.8), (0.15, 3.985)], 'red_'); I([(0, 4.1), (0.0, 3.985), (0.024, 3.985), (0.024, 4.07), (0.128, 4.07), (0.14, 3.985), (0.155, 3.985), (0.145, 4.1)], 'red_'); I([(0, 4.165), (0, 4.1), (0.012, 4.1), (0.012, 4.165)])
            I([(0, 4.177), (0, 4.163), (1.7, 4.105), (1.7, 4.119)]); I([(0.3, 3.75), (0.72, 4.02), (0.86, 3.93), (1.06, 4.07), (1.62, 3.75)]); I([(0.62, 3.957), (0.72, 4.021), (0.86, 3.931), (0.8, 3.94), (0.74, 3.915), (0.69, 3.955)], 'white_'); I([(0.95, 3.995), (1.06, 4.071), (1.21, 3.985), (1.13, 3.99), (1.07, 3.955), (1.01, 4.0)], 'white_')
        else: solid('white_', (0.9175, 3.95, out + 0.035), (1.835, 0.585, 0.07), ('x-', 'z-'))
        if near():
            P = [(1.15, 4.42, out), (1.15, 4.42, out + 0.14), (1.15, 4.5, out + 0.36), (1.15, 4.44, out + 0.44)]
            if hi(): tube('coal', P, 0.014, 0.08, 12); lathe('coal', [(0.05, 0), (0.05, 0.012), (0.02, 0.02)], along((1.15, 4.42, out), AFT), 20)
            else: pipe("coal", P[0], P[3], 0.026)
            with frame(along((1.15, 4.45, out + 0.44), (0, -0.92, -0.4))):
                if hi(): lathe('coal', [(0.022, -0.06), (0.03, 0.0), (0.045, 0.02), (0.105, 0.075), (0.108, 0.085), (0.1, 0.085), (0.042, 0.03), (0.0, 0.03)], None, 32)
                else: kit.lathe_as('coal', [(0.0, -0.05), (0.03, 0.0), (0.107, 0.08), (0.05, 0.05), (0.0, 0.05)], None, 8)
                ball('lamp', (0, 0, 0.055), 0.036, 12) if hi() else kit.lathe_as('lamp', [(0.036, 0.051), (0.03, 0.08), (0, 0.09)], None, 6)
    # ---- inside: boarded walls, a boarded ceiling on beams, stone underfoot
    if hi():
        grid('dark', [0, DOOR, *WX, inn], [FL, *WY, 3.3, EAVE], gh, lambda u, v: (u, v, inn + 0.022), FWD); grid('dark', [0, *WZ, inn], [FL, *WY, EAVE], lh, lambda u, v: (inn + 0.022, v, u), IN)
        rows = [FL + 0.12 + (EAVE - FL - 0.12) * i / 20 for i in range(21)]
        for y0, y1 in zip(rows, rows[1:]):
            m = (y0 + y1) / 2
            for hs, put_ in ((gh, lambda a, b, o: box('pinex', ((a + b) / 2, m, inn + 0.01 + o), (b - a, y1 - y0 - 0.005, 0.02), 0.004)), (lh, lambda a, b, o: box('pinez', (inn + 0.01 + o, m, (a + b) / 2), (0.02, y1 - y0 - 0.005, b - a), 0.004))):
                x = 0.0
                for h in sorted(h for h in hs if h[2] < m < h[3]): put_(x, h[0], R.uniform(-0.001, 0.001)) if h[0] > x else None; x = h[1]
                put_(x, inn, R.uniform(-0.001, 0.001))
        box('trimw', ((DOOR + inn) / 2 + 0.05, FL + 0.06, inn - 0.008), (inn - DOOR - 0.1, 0.12, 0.02), 0.004); box('trimw', (inn - 0.008, FL + 0.06, inn / 2), (0.02, 0.12, inn), 0.004)
        [box('pinez', (0.07 + 0.14 * i, EAVE + 0.011, inn / 2), (0.135, 0.022, inn), 0.004) for i in range(30)]
    else:
        grid('pinex', [0, DOOR, *WX, inn], [FL, *WY, 3.3, EAVE], gh, GI, FWD); grid('pinez', [0, *WZ, inn], [FL, *WY, EAVE], lh, LI, IN)
        faces('pinez', [(0, EAVE, 0), (inn, EAVE, 0), (inn, EAVE, inn), (0, EAVE, inn)], [(0, 1, 2, 3)], lambda _: DOWN)
    if near():
        for z, w in ((0.0, 0.09), (1.4, 0.18), (2.8, 0.18)): (box if hi() else (lambda m_, c, s, *_: solid(m_, c, s, ('y+', 'x-', 'x+'))))('larchx', (inn / 2, EAVE - 0.11, z + (0.045 if w < 0.1 else 0)), (inn, 0.22, w), 0.008)
        # a lamp on its cord
        with frame(at((2.05, 3.62, 2.1))):
            if hi():
                cyl('coal', (0, 0.16, 0), (0, EAVE - 3.62, 0), 0.006, None, 8); lathe('coal', [(0.05, 0.96), (0.05, 0.98)], Y_, 24)
                lathe('shutter', [(0.0, 0.2), (0.03, 0.2), (0.034, 0.13), (0.06, 0.115), (0.2, 0.012), (0.204, 0.0)], Y_, 48); lathe('white_', [(0.204, 0.0), (0.198, 0.004), (0.055, 0.108), (0.0, 0.108)], Y_, 48); ball('lamp', (0, 0.05, 0), 0.045, 14)
            else: solid('coal', (0, (0.16 + EAVE - 3.62) / 2, 0), (0.014, EAVE - 3.78, 0.014), ('y+', 'y-')); kit.lathe_as('shutter', [(0.204, 0.0), (0.05, 0.118), (0.03, 0.2), (0.0, 0.2)], Y_, 10); arc('white_', [(0.0, 0.1), (0.05, 0.1), (0.203, 0.0)], 0, math.tau, 10); kit.lathe_as('lamp', [(0.0, 0.005), (0.04, 0.03), (0.045, 0.06), (0.03, 0.09)], Y_, 6)
    # the frame with the map of the runs, on the long wall between its windows
        if hi(): box('coal', (inn - 0.02, 2.5, 0.43), (0.05, 1.04, 0.86), 0.006); box('white_', (inn - 0.043, 2.5, 0.4), (0.012, 0.96, 0.8), 0.0); prism('ink', [(0.0, 2.1), (0.0, 2.72), (0.14, 2.84), (0.3, 2.6), (0.42, 2.68), (0.72, 2.1)], 'x', inn - 0.0505, inn - 0.049, 0.0); [sweep('red_', resample([(inn - 0.0515, 2.14, a), (inn - 0.0515, 2.4, a + 0.05), (inn - 0.0515, 2.66, a - 0.02)], 0.03), flat(0.012, 0.002), up=IN) for a in (0.12, 0.3)]
        else: solid('white_', (inn - 0.023, 2.5, 0.43), (0.046, 1.04, 0.86), ('x+', 'z-'))
    if hi():
        r = random.Random(3); x = 0.0
        for i in range(6):
            z = 0.0; w = inn / 6
            while z < inn - 0.01: l_ = min(inn - z, r.uniform(0.6, 1.1)); l_ = inn - z if inn - z - l_ < 0.35 else l_; box('slab', (x + w / 2, FL - 0.03 + r.uniform(-0.002, 0.002), z + l_ / 2), (w - 0.008, 0.06, l_ - 0.008), 0.005); z += l_
            x += w
        box('mortar', (inn / 2, FL - 0.035, inn / 2), (inn, 0.055, inn), 0.0); box('slab', (DOOR / 2, FL - 0.03, out - 0.17), (DOOR, 0.06, 0.52), 0.008)
    else: grid('slab', [0, DOOR, inn], [0, inn], [], lambda u, v: (u, FL, v), UP); faces('slab', [(0, FL, inn), (DOOR, FL, inn), (DOOR, FL, S + 0.075), (0, FL, S + 0.075)], [(0, 1, 2, 3)], lambda _: UP)
    # ---- the plinth, the steps
    P0, P1 = S + 0.075, S + 0.15
    if hi():
        box('mortar', (P0 / 2, 0.2, P0 - 0.12), (P0 - 0.02, 1.56, 0.2), 0.0); box('mortar', (P0 - 0.12, 0.2, P0 / 2), (0.2, 1.56, P0 - 0.02), 0.0)
        C = [-0.26, 0.06, 0.36, 0.64, 0.93]; ashlar('stone', P0, C, lambda a, b, c, d, o: box('stone', ((a + b) / 2, (c + d) / 2, P0 - 0.1 + o), (b - a, d - c, 0.2), 0.012, None, None, 2), rnd=random.Random(11)); ashlar('stone', P0, C, lambda a, b, c, d, o: box('stone', (P0 - 0.1 + o, (c + d) / 2, (a + b) / 2), (0.2, d - c, b - a), 0.012, None, None, 2), rnd=random.Random(5))
        ashlar('slab', P0 + 0.02, [0.932, 1.003], lambda a, b, c, d, o: box('slab', ((a + b) / 2, (c + d) / 2, P0 - 0.12), (b - a, d - c, 0.28), 0.01), (0.8, 1.4), 0.008, random.Random(2)); ashlar('slab', P0 + 0.02, [0.932, 1.003], lambda a, b, c, d, o: box('slab', (P0 - 0.12, (c + d) / 2, (a + b) / 2), (0.28, d - c, b - a), 0.01), (0.8, 1.4), 0.008, random.Random(9))
        box('under', (P1 / 2, -0.55, P1 / 2), (P1, 0.6, P1), 0.02)
    else:
        P = P0; g = L(-0.25, -0.25, -0.85)
        faces('stone', [(0, g, P), (P, g, P), (P, FL, P), (0, FL, P)], [(0, 1, 2, 3)], lambda _: AFT); faces('stone', [(P, g, 0), (P, g, P), (P, FL, P), (P, FL, 0)], [(0, 1, 2, 3)], lambda _: OUT)
        faces('slab', [(DOOR, FL, S - 0.01), (P, FL, S - 0.01), (P, FL, P), (DOOR, FL, P)], [(0, 1, 2, 3)], lambda _: UP); faces('slab', [(S - 0.01, FL, 0), (P, FL, 0), (P, FL, S - 0.01), (S - 0.01, FL, S - 0.01)], [(0, 1, 2, 3)], lambda _: UP)
        if kit.Q != 2: faces('under', [(0, -0.85, P1), (P1, -0.85, P1), (P1, -0.25, P1), (0, -0.25, P1)], [(0, 1, 2, 3)], lambda _: AFT); faces('under', [(P1, -0.85, 0), (P1, -0.85, P1), (P1, -0.25, P1), (P1, -0.25, 0)], [(0, 1, 2, 3)], lambda _: OUT); faces('under', [(0, -0.25, P), (P, -0.25, P), (P1, -0.25, P1), (0, -0.25, P1)], [(0, 1, 2, 3)], lambda _: UP); faces('under', [(P, -0.25, 0), (P1, -0.25, 0), (P1, -0.25, P1), (P, -0.25, P)], [(0, 1, 2, 3)], lambda _: UP)
    z1 = S + 1.4
    if hi():
        box('mortar', (0.58, 0.05, (P0 + z1 - 0.05) / 2), (1.16, 0.7, z1 - P0 - 0.02), 0.0)
        for x0, x1 in ((0.0, 0.47), (0.484, 1.2)): box('slab', ((x0 + x1) / 2, 0.45, (P0 + z1) / 2 + 0.005), (x1 - x0, 0.1, z1 - P0 + 0.0), 0.012)
        for y0, y1 in ((-0.3, 0.05), (0.064, 0.392)):
            k = 0.62 if y0 > 0 else 0.4
            for x0, x1 in ((0.0, k), (k + 0.012, 1.18)): box('stone', ((x0 + x1) / 2, (y0 + y1) / 2, z1 - 0.115), (x1 - x0, y1 - y0, 0.2), 0.012)
            box('stone', (1.08, (y0 + y1) / 2, (P0 + z1 - 0.24) / 2), (0.2, y1 - y0, z1 - P0 - 0.24), 0.012)
    else: solid('slab', (0.6, 0.45, (P0 + z1) / 2), (1.2, 0.1, z1 - P0), ('x-', 'z-')) if kit.Q == 0 else None; solid('stone', (0.59, L(0.05, 0.1, 0.1), (P0 + z1) / 2 - 0.007), (1.18, L(0.7, 0.8, 0.8), z1 - P0 - 0.014), ('x-', 'z-', 'y-'))
    roof()
ANG = math.atan(K_); CA = SQ(1 + K_ * K_)
SL = at((0, EAVE + S * K_, 0)) @ Matrix(((0, 1 / CA, K_ / CA, 0), (0, -K_ / CA, 1 / CA, 0), (1, 0, 0, 0), (0, 0, 0, 1)))   # the slope's own frame: x along the ridge, y down it, z off it
CH = SQ(1 + KH * KH); HP = at((0, EAVE + S * K_, ZR)) @ Matrix(((1, 0, 0, 0), (0, -KH / CH, 1 / CH, 0), (0, 1 / CH, KH / CH, 0), (0, 0, 0, 1)))   # the hip's: x across, y down, z off
def roof():
    TH, ze = 0.15, S + OZ; ve, vh = (S + OX) * CA, XE * CA; vh_ = (ze - ZR) * CH   # its thickness; the eaves, and where the hip's corner lies down the slope
    main_ = [(0, 0), (ZR, 0), (ze, vh), (ze, ve), (0, ve)]; hip = [(0, 0), (XE, vh_), (0, vh_)]
    if hi():
        with frame(SL):
            prism('soffit', [(p[0] - 0.02 if p[0] == ze else p[0], p[1] - 0.03 if p[1] == ve else p[1]) for p in main_], 'z', 0.0, 0.05, 0.0); prism('tin', main_, 'z', TH - 0.012, TH, 0.0)
            n = 10; step_ = ze / n   # the folded sheets, their standing seams
            for i in range(n):
                a, b = i * step_, (i + 1) * step_; v = lambda z: max(0.0, (z - ZR) / (ze - ZR) * vh); prism('tin', [(a + 0.004, v(a) + 0.03), (b - 0.004, v(b) + 0.03), (b - 0.004, ve + 0.03), (a + 0.004, ve + 0.03)], 'z', TH - 0.004, TH + 0.006, 0.002)
                if i: box('tin', (a, (v(a) + 0.05 + ve) / 2, TH + 0.02), (0.012, ve - v(a) - 0.02, 0.036), 0.003)
            for v_ in (ve - 0.75,):   # a pipe that holds the snow
                for w in (0.045, 0.1): cyl('galv', (0, v_, TH + w), (ze - 0.12, v_, TH + w), 0.013, None, 14)
                for i in range(1, n): box('galv', (i * step_, v_ + 0.02, TH + 0.06), (0.028, 0.09, 0.13), 0.004)
            for i in range(7): z = 0.36 + i * 0.72; box('larchx', (z, ve - 0.6, -0.065), (0.09, 1.1, 0.13), 0.008) if z < ze else None   # the rafters' tails
            for a, b in ((0, ve), (0, 0)): pass
            box('trimw', (ze / 2, ve + 0.012, 0.055), (ze, 0.028, 0.19), 0.005)
        with frame(at((0, 0, 0))): bargeboard(ze, TH)
        with frame(HP):
            prism('soffit', hip, 'z', 0.0, 0.05, 0.0); prism('tin', hip, 'z', TH - 0.012, TH, 0.0)
            for i in range(6):
                a, b = i * 0.5, (i + 1) * 0.5; v = lambda x: x / XE * vh_
                if a >= XE - 0.05: break
                b = min(b, XE); prism('tin', [(a + 0.004, v(a) + 0.02), (b - 0.004, v(b) + 0.02), (b - 0.004, vh_ + 0.03), (a + 0.004, vh_ + 0.03)] if v(b) < vh_ - 0.01 else [(a + 0.004, v(a) + 0.02), (b - 0.01, vh_ + 0.028), (a + 0.004, vh_ + 0.03)], 'z', TH - 0.004, TH + 0.006, 0.002)
                if i: box('tin', (a, (v(a) + 0.04 + vh_) / 2, TH + 0.02), (0.012, max(0.03, vh_ - v(a) - 0.02), 0.036), 0.003)
            box('trimw', (XE / 2, vh_ + 0.012, 0.055), (XE, 0.028, 0.19), 0.005)
        # the ridge's and the hips' caps; the gutter and its pipe
        y = EAVE + S * K_ + TH * CA; prism('tin', [(0, y + 0.035), (0.2, y + 0.035 - 0.2 * K_), (0.2, y + 0.02 - 0.2 * K_), (0, y + 0.02)], 'z', 0, ZR + 0.06, 0.003)
        a, b = SL @ Vector((ZR, 0, TH + 0.024)), SL @ Vector((ze + 0.02, vh, TH + 0.024)); sweep('tin', [a, b], flat(0.24, 0.014), up=(SL.to_3x3() @ Vector((0, 0, 1)) + HP.to_3x3() @ Vector((0, 0, 1))).normalized())
        gx, gy = S + OX + 0.075, EAVE - OX * K_ + 0.075; sec = [(math.cos(math.pi * (1 + i / 12)) * 0.062, math.sin(math.pi * (1 + i / 12)) * 0.062) for i in range(13)] + [(math.cos(math.pi * (2 - i / 12)) * 0.056, math.sin(math.pi * (2 - i / 12)) * 0.056) for i in range(13)]
        sweep('galv', [(gx, gy, 0), (gx, gy, ze)], sec, up=UP); [bar('galv', [(gx - 0.075, gy + 0.03, z), (gx - 0.066, gy - 0.02, z), (gx, gy - 0.068, z), (gx + 0.066, gy - 0.02, z), (gx + 0.066, gy + 0.012, z)], 0.025, 0.005, 0.04, up=(0, 0, 1)) for z in np.arange(0.36, ze, 0.72)]
        tube('galv', DOWNPIPE(gx, gy), 0.04, 0.12, 20); [ring('galv', (S + 0.085, y_, S - 0.32), UP, 0.043, 0.006, 24, 8) for y_ in (3.6, 2.4, 1.2)]
    else:
        T0 = 0.0
        main3 = [SL @ Vector((x, v, TH)) for x, v in main_]; und3 = [SL @ Vector((x, v, T0)) for x, v in main_]; hip3 = [HP @ Vector((x, v, TH)) for x, v in hip]; hu3 = [HP @ Vector((x, v, T0)) for x, v in hip]
        # (the two tops meet along the hip's line, both pushed off by the same thickness)
        c = EAVE + S * K_; meet = lambda x, z: None
        kx, kz = Vector((K_, 1, 0)).normalized(), Vector((0, 1, KH)).normalized()
        def tops(z, th): y = c + th * CA; x = (KH * (z - ZR) + th * (CH - CA) * -1) / K_; return x, y - K_ * x
        z0 = ZR + TH * (CH - CA) / KH; x1, y1 = tops(ze, TH); A = [(0, c + TH * CA, 0), (0, c + TH * CA, z0), (x1, y1, ze), (S + OX, c + TH * CA - K_ * (S + OX), ze), (S + OX, c + TH * CA - K_ * (S + OX), 0)]
        faces('tin', A, [(0, 1, 2, 3, 4)], lambda _: (K_, 1, 0)); H = [(0, c + TH * CA, z0), (x1, y1, ze), (0, y1, ze)]; faces('tin', H, [(0, 1, 2)], lambda _: (0, 1, KH))
        # under the eaves, their faces
        x0, y0 = XE, YE; B = [(S - 0.01, EAVE + 0.01 * K_, 0), (S - 0.01, EAVE + 0.01 * K_, S - 0.01), (S + OX, EAVE - OX * K_, ze), (S + OX, EAVE - OX * K_, 0)]
        ye = EAVE - OX * K_; yt = A[3][1]
        faces('soffit', [(S - 0.02, EAVE + 0.02 * K_, 0), (S - 0.02, EAVE + 0.02 * K_, S - 0.02), (S + OX, ye, S - 0.02), (S + OX, ye, 0)], [(0, 1, 2, 3)], lambda _: DOWN)
        faces('soffit', [(S + OX, ye, S - 0.02), (S + OX, ye, ze), (XE, YE, ze), (XH, HIP, S - 0.02)], [(0, 1, 2, 3)], lambda _: DOWN); faces('soffit', [(0, HIP + 0.02 * KH, S - 0.02), (XH, HIP, S - 0.02), (XE, YE, ze), (0, YE, ze)], [(0, 1, 2, 3)], lambda _: DOWN)
        faces('trimw', [(S + OX, ye, 0), (S + OX, ye, ze), (S + OX, yt, ze), (S + OX, yt, 0)], [(0, 1, 2, 3)], lambda _: OUT)
        faces('trimw', [(S + OX, ye, ze), (XE, YE, ze), (x1, y1, ze), (S + OX, yt, ze)], [(0, 1, 2, 3)], lambda _: AFT); faces('trimw', [(XE, YE, ze), (0, YE, ze), (0, y1, ze), (x1, y1, ze)], [(0, 1, 2, 3)], lambda _: AFT)
        if kit.Q == 0:
            [box('larchx', SL @ Vector((0.36 + i * 0.72, ve - 0.6, -0.065)), (1.1, 0.13, 0.09), 0.0, rz(-ANG)) for i in range(7)]
            gx, gy = S + OX + 0.07, EAVE - OX * K_ + 0.075; v = [(gx + a, gy + b, z) for z in (0, ze) for a, b in ((-0.06, 0.0), (-0.035, -0.055), (0.035, -0.055), (0.06, 0.0))]; faces('galv', v, [(0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)], lambda c_: (c_.x - gx, c_.y - gy + 0.028, 0)); faces('galv', v, [(4, 5, 6, 7)], lambda _: AFT)
            P = DOWNPIPE(gx, gy); [pipe('galv', a, b, 0.04) for a, b in zip(P, P[1:])]
            with frame(SL): solid('galv', (ze / 2 - 0.06, ve - 0.75, TH + 0.07), (ze - 0.12, 0.028, 0.085), ('x-', 'z-'))
def DOWNPIPE(gx, gy): return [(gx, gy - 0.05, S - 0.32), (gx, gy - 0.16, S - 0.32), (S + 0.085, gy - 0.5, S - 0.32), (S + 0.085, 0.12, S - 0.32), (S + 0.17, 0.0, S - 0.32)]
def bargeboard(ze, TH):   # up the verge, from the eaves to the hip's corner
    a, b = Vector((S + OX + 0.02, EAVE - OX * K_, ze)), Vector((XE, YE, ze)); y1 = TH * CA + 0.02
    prism('trimw', [(a.x, a.y - 0.05), (a.x, a.y + y1), (b.x, b.y + y1), (b.x, b.y - 0.05)], 'z', ze - 0.004, ze + 0.03, 0.006)
def station(): quarters('stationq', quarter)

# ---- the pylon --------------------------------------------------------------------------------------------------------------------
SEC, RT = 3.0, 0.93   # a section's length; its top's width against its foot's (0.5: the game widens each to its place)
def column():
    def q():
        n = 10 if hi() else L(5, 3, 2); a = math.pi / 2
        if hi():
            arc('yellow', [(0.5, 0.0), (0.5 * RT, SEC)], 0, a, n)
            for y, s in ((0.0, 1), (SEC, -1)): r = 0.5 if s > 0 else 0.5 * RT; arc('yellow', [(r, y + s * 0.002), (0.585, y + s * 0.002), (0.588, y + s * 0.008), (0.588, y + s * 0.03), (0.584, y + s * 0.034), (r - 0.01, y + s * 0.034)][::s], 0, a, n)
            for i in range(5):
                t = (i + 0.5) / 5 * a; p = (math.sin(t) * 0.548, math.cos(t) * 0.548); nut((p[0], 0.034, p[1]), UP, 0.017, 'galv', 0.7); nut((p[0], SEC - 0.034, p[1]), DOWN, 0.017, 'galv', 0.7)
                t = (i + 1) / 5 * a; prism('yellow', [(0.49, 0.03), (0.575, 0.034), (0.575, 0.045), (0.49, 0.17)], 'z', -0.006, 0.006, 0.002, M=ry(-t + math.pi / 2) @ Matrix.Identity(4))
            weld([(math.sin(t) * 0.501, 0.037, math.cos(t) * 0.501) for t in np.linspace(0, a, 24)], 0.006, 'yellow'); weld([(math.sin(0.7) * (0.501 - 0.035 * k), SEC * k, math.cos(0.7) * (0.501 - 0.035 * k)) for k in np.linspace(0.02, 0.98, 60)], 0.004, 'yellow')
        else:
            arc('yellow', [(0.5, -0.0), (0.5 * RT, SEC)], 0, a, n)
            if kit.Q != 2: arc('yellow', [(0.49, -0.036), (0.586, -0.036), (0.586, 0.036), (0.49, 0.036)], 0, a, n)
    turns('columnq', q, 4)
def foot():
    def q():
        n = 10 if hi() else L(5, 3, 2); a = math.pi / 2
        if hi():
            arc('yellow', [(0.95, 0.0), (0.95, 0.036), (0.945, 0.041), (0.6, 0.041)], 0, a, n); arc('mortar', [(1.02, -0.03), (1.0, 0.004), (0.9, 0.006)], 0, a, n)
            for i in range(3): t = (i + 0.5) / 3 * a; nut((math.sin(t) * 0.86, 0.041, math.cos(t) * 0.86), UP, 0.034, 'galv', 2.2)
            for i in range(3): t = (i + 1) / 3 * a; prism('yellow', [(0.6, 0.03), (0.93, 0.036), (0.93, 0.08), (0.61, 0.42), (0.6, 0.42)], 'z', -0.009, 0.009, 0.003, M=ry(-t + math.pi / 2)); weld([(math.sin(t) * r + math.cos(t) * 0.012, 0.046, math.cos(t) * r - math.sin(t) * 0.012) for r in np.linspace(0.63, 0.92, 10)], 0.007, 'yellow')
        else:
            arc('yellow', [(0.95, 0.0), (0.95, 0.041), (0.6, 0.041)], 0, a, n)
            if kit.Q == 0:
                for i in range(3): t = (i + 0.5) / 3 * a; nut((math.sin(t) * 0.86, 0.041, math.cos(t) * 0.86), UP, 0.034, 'galv'); t = (i + 1) / 3 * a; prism('yellow', [(0.6, 0.036), (0.93, 0.036), (0.93, 0.08), (0.61, 0.42), (0.6, 0.42)], 'z', -0.009, 0.009, 0.0, M=ry(-t + math.pi / 2)) if True else None
    with stand(): turns('footq', q, 4, -math.pi / 2)   # (its first and last quarters, whose bake all share, clear of the box's shadow)
    if near():   # the box the cables come up into
        if hi(): box('grey_', (0.655, 1.25, 0), (0.17, 0.62, 0.4), 0.012); box('grey_', (0.745, 1.25, 0), (0.014, 0.57, 0.35), 0.005); [hinge((0.75, y - 0.03, -0.17), (0.75, y + 0.03, -0.17), OUT, 0.008, 3, 'grey_') for y in (1.06, 1.44)]; latch((0.752, 1.25, 0.13), OUT, DOWN, 0.9); tube('coal', [(0.68, 0.94, 0.06), (0.68, 0.3, 0.06), (0.74, 0.04, 0.06)], 0.022, 0.08, 14); tube('coal', [(0.68, 0.94, -0.06), (0.68, 0.36, -0.06), (0.78, 0.04, -0.06)], 0.018, 0.08, 14); box('yellow', (0.752, 1.38, 0.0), (0.006, 0.1, 0.1), 0.0)
        else: solid('grey_', (0.66, 1.25, 0), (0.184, 0.62, 0.4), ('x-',)); pipe('coal', (0.7, 0.94, 0), (0.72, 0.03, 0), 0.05)
def ladder():   # 3 m of it, its middle on the origin, the column behind it (-z)
    if kit.Q == 2: return
    def q():
        for s in (-1, 1): rhs('galv', (s * 0.2, 0, 0), (s * 0.2, SEC, 0), 0.026, 0.05, AFT, 0.005) if kit.Q != 1 else solid('galv', (s * 0.2, SEC / 2, 0), (0.03, SEC, 0.05), ('y+', 'y-'))
    q()
    if near():
        for i in range(10): pipe('galv', (-0.2, 0.15 + i * 0.3, 0), (0.2, 0.15 + i * 0.3, 0), 0.014, 12)
    else: solid('galv', (0, SEC / 2, 0), (0.05, SEC, 0.03), ('y+', 'y-'))
    if near(): rhs('galv', (0, 0, 0.025), (0, SEC, 0.025), 0.03, 0.02, AFT, 0.003)
    for y in (0.4, 1.9) if near() else ():
        for s in (-1, 1): solid('galv', (s * 0.2, y, -0.13), (0.012 if hi() else 0.014, 0.05, 0.24), ('z+', 'z-'))
        if hi(): [bolt((s * 0.2, y, 0.026), AFT, 0.008, 'galv') for s in (-1, 1)]

# ---- the crosshead: a latticed beam across the line, a catwalk along it, the sheaves the rope lies on at either end ---------------
RY = 1.17   # the rope's middle over the column
def train(z0=0.0):
    """a rope's four sheaves on their rockers, along z at x 0, y 0 the beam's top"""
    y = RY - ROPE - 0.1   # the sheaves' axles
    if hi():
        for s in (-1, 1): prism('red_', [(-0.6, y - 0.115), (-0.62, y - 0.17), (-0.2, y - 0.31), (0.2, y - 0.31), (0.62, y - 0.17), (0.6, y - 0.115), (0.16, y - 0.18), (-0.16, y - 0.18)], 'x', s * 0.085 - 0.007, s * 0.085 + 0.007, 0.003)
        for z in (-0.3, 0.3):
            for s in (-1, 1): prism('red_', [(z - 0.19, y + 0.03), (z - 0.19, y - 0.035), (z - 0.05, y - 0.15), (z + 0.05, y - 0.15), (z + 0.19, y - 0.035), (z + 0.19, y + 0.03), (z + 0.1, y + 0.03), (z, y - 0.04), (z - 0.1, y + 0.03)], 'x', s * 0.066 - 0.006, s * 0.066 + 0.006, 0.0025)
            cyl('steel', (-0.11, y - 0.12, z), (0.11, y - 0.12, z), 0.02, None, 20); [nut((s * 0.094, y - 0.12, z), (s, 0, 0), 0.02, 'galv', 0.4) for s in (-1, 1)]
        cyl('steel', (-0.13, y - 0.25, 0), (0.13, y - 0.25, 0), 0.032, None, 24); [nut((s * 0.094, y - 0.25, 0), (s, 0, 0), 0.034, 'galv', 0.4) for s in (-1, 1)]
        for z in (-0.66, 0.66): bar('galv', [(0.09, y - 0.12, z * 0.92), (0.14, y + 0.0, z), (0.14, y + 0.3, z), (0.05, y + 0.36, z)], 0.03, 0.012, 0.03, up=(0, 0, 1))   # what catches a rope that jumps
    elif kit.Q == 0:
        for s in (-1, 1): prism('red_', [(-0.6, y - 0.115), (-0.62, y - 0.17), (-0.2, y - 0.31), (0.2, y - 0.31), (0.62, y - 0.17), (0.6, y - 0.115)], 'x', s * 0.085 - 0.009, s * 0.085 + 0.009, 0.0)
        for z in (-0.3, 0.3): solid('red_', (0, y - 0.05, z), (0.145, 0.1, 0.34))
    else: solid('red_', (0, y - 0.1, 0), (0.17, L(0, 0.3, 0.36), 1.2))
    for z in (-0.45, -0.15, 0.15, 0.45): sheave((0, y, z), 0.1, 0.138, 0.095)
def crosshead():
    D, C0, C1, X = 0.2, 0.06, 0.62, 2.5
    if hi():   # the column's head
        lathe('yellow', [(0.43, -0.03), (0.52, -0.03), (0.52, 0.0), (0.43, 0.0)], Y_, 40); lathe('yellow', [(0.42, 0.0), (0.42, 0.03), (0.36, 0.05)], Y_, 40); [nut((math.sin(a) * 0.475, -0.03, math.cos(a) * 0.475), DOWN, 0.016, 'galv', 0.6) for a in np.arange(16) * math.tau / 16]
        box('yellow', (0, 0.34, 0), (0.92, 0.62, 0.56), 0.016); [box('yellow', (x, 0.34, s * 0.3), (0.018, 0.62, 0.06), 0.004) for x in (-0.4, -0.13, 0.13, 0.4) for s in (-1, 1)]; [weld([(x, y, s * 0.283) for x in np.linspace(-0.44, 0.44, 30)], 0.007, 'yellow') for s in (-1, 1) for y in (0.05, 0.63)]
    elif kit.Q != 2: solid('yellow', (0, 0.325, 0), (0.92, 0.65, 0.58)); kit.lathe_as('yellow', [(0.42, -0.034), (0.52, -0.034), (0.52, 0.0), (0.0, 0.0)], Y_, L(12, 8, 6)) if kit.Q == 0 else None
    else: solid('yellow', (0, 0.325, 0), (0.95, 0.65, 0.7))
    def q():
        if kit.Q == 2: solid('yellow', (X / 2, 0.06, 0), (X, 0.12, 0.48), ('x-',)); solid('yellow', (X / 2, 0.63, 0), (X, 0.12, 0.48), ('x-',)); return
        for z in (-D, D):
            for y in (C0, C1): rhs('yellow', (0.44, y, z), (X, y, z), 0.09, 0.09)
            n = 4; p = (X - 0.09 - 0.46) / n
            for i in range(n):
                a = 0.46 + p * i; b, c = (C0, C1) if i % 2 else (C1, C0)
                rhs('yellow', (a + 0.02, b, z), (a + p - 0.02, c, z), 0.055, 0.055, AFT)
                if hi(): prism('yellow', [(a + p - 0.1, (C0 if c == C0 else C1 - 0.13)), (a + p + 0.1, (C0 if c == C0 else C1 - 0.13)), (a + p + 0.05, (C0 + 0.13 if c == C0 else C1)), (a + p - 0.05, (C0 + 0.13 if c == C0 else C1))], 'z', z - 0.006, z + 0.006, 0.0015)
            rhs('yellow', (X - 0.045, C0, z), (X - 0.045, C1, z), 0.09, 0.07, AFT)
        for x in (0.98, 1.5, 2.02, X - 0.045):
            for y in (C0, C1): rhs('yellow', (x, y, -D), (x, y, D), 0.06, 0.06)
        # the saddle under the sheaves' rocker
        if hi(): box('yellow', (SPREAD, 0.68, 0), (0.34, 0.03, 0.56), 0.005); [prism('yellow', [(-0.13, 0.69), (0.13, 0.69), (0.05, 0.86), (-0.05, 0.86)], 'x', SPREAD + s * 0.112 - 0.008, SPREAD + s * 0.112 + 0.008, 0.003) for s in (-1, 1)]; [nut((SPREAD + a, 0.695, b), UP, 0.015, 'galv') for a in (-0.14, 0.14) for b in (-0.23, 0.23)]
        else: solid('yellow', (SPREAD, 0.74, 0), (0.25, 0.15, 0.2), ('y-',))
    with stand(): halves('crossq', q)
    halves('trainq', lambda: None) if False else [stamp('train', train, at((s * SPREAD, 0, 0))) for s in (-1, 1)]
    def walk():   # the catwalk
        z0, z1 = -0.92, -0.3; grating('galv', 0.0, X, z0, z1, 0.03)
        for z in (z0, z1): rhs('yellow', (0, -0.03, z + (0.02 if z < -0.5 else -0.02)), (X, -0.03, z + (0.02 if z < -0.5 else -0.02)), 0.035, 0.07) if near() else None
        for x in (0.5, 1.5, X - 0.04): rhs('yellow', (x, -0.03, z0), (x, C0 - 0.03, -D), 0.05, 0.06) if near() else None
        rail('yellow', (0, 0.03, z0 + 0.02), (X, 0.03, z0 + 0.02), 0.97, 4, mid=near(), ends=(0, 1)); rail('yellow', (X - 0.02, 0.03, z0 + 0.02), (X - 0.02, 0.03, z1), 0.97, 2, ends=(0, 1), mid=near(), toe=0) if kit.Q != 2 else None
    with stand(): halves('walk', walk)

# ---- the bull wheel, its frame and drive -------------------------------------------------------------------------------------------
WY_, RW = 6.37, 1.9   # its plane: the rope's middle; and how far from the axle that lies
def wheel():
    def q():   # an eighth: a spoke, its share of the rim
        a = math.pi / 8; r0 = RW - ROPE; y = WY_
        if hi():
            arc('red_', [(RW + 0.095, y + 0.085), (RW + 0.1, y + 0.08), (RW + 0.1, y + 0.066), (r0 + 0.02, y + 0.034)], -a, a, 12); arc('red_', [(r0 + 0.02, y - 0.034), (RW + 0.1, y - 0.066), (RW + 0.1, y - 0.08), (RW + 0.095, y - 0.085)], -a, a, 12); arc('rubber', [(r0 + 0.022, y - 0.036), (r0 + 0.004, y - 0.022), (r0, y), (r0 + 0.004, y + 0.022), (r0 + 0.022, y + 0.036)][::1], -a, a, 12)
            arc('red_', [(RW + 0.095, y - 0.085), (r0 - 0.03, y - 0.085), (r0 - 0.03, y - 0.014), (r0 - 0.16, y - 0.014), (r0 - 0.16, y - 0.09), (r0 - 0.176, y - 0.09), (r0 - 0.176, y + 0.09), (r0 - 0.16, y + 0.09), (r0 - 0.16, y + 0.014), (r0 - 0.03, y + 0.014), (r0 - 0.03, y + 0.085), (RW + 0.095, y + 0.085)][::-1], -a, a, 12)
            for t in (-a * 0.5, a * 0.5): box('red_', (math.sin(t) * (r0 - 0.095), y, math.cos(t) * (r0 - 0.095)), (0.014, 0.16, 0.13), 0.002, ry(t))
            # the spoke: a tapered box girder with a lightening hole's rim, gussets on the rim, bolted on the hub
            f = lambda x, y_, z: (x * (1.0 - 0.32 * (z + 0.5)), y_ * (1.0 - 0.42 * (z + 0.5)), z); box('red_', (0, y, 1.07), (0.15, 0.24, 1.28), 0.008, None, f); [prism('red_', [(-0.16, r0 - 0.18), (0.16, r0 - 0.18), (0.05, r0 - 0.38), (-0.05, r0 - 0.38)], 'y', y + s * 0.05 - 0.007, y + s * 0.05 + 0.007, 0.002) for s in (-1, 1)]
            arc('red_', [(0.43, y - 0.2), (0.45, y - 0.18), (0.45, y + 0.18), (0.43, y + 0.2), (0.24, y + 0.2)], -a, a, 6); arc('red_', [(0.24, y - 0.2), (0.43, y - 0.2)], -a, a, 6); arc('red_', [(0.36, y + 0.2), (0.36, y + 0.23), (0.352, y + 0.238), (0.2, y + 0.238)], -a, a, 6); [nut((math.sin(t) * 0.31, y + 0.238, math.cos(t) * 0.31), UP, 0.017, 'galv') for t in (-a * 0.5, a * 0.5)]
            box('red_', (0, y, 0.47), (0.24, 0.3, 0.03), 0.004); [bolt((x, y + s * 0.11, 0.485), AFT, 0.016, 'galv') for x in (-0.09, 0.09) for s in (-1, 1)]
        else:
            n = L(5, 3, 2); k = L(0.028, 0.0, 0.0)
            arc('red_', L([(r0 - 0.176, y - 0.09), (RW + 0.1, y - 0.085), (r0, y - 0.024), (r0, y + 0.024), (RW + 0.1, y + 0.085), (r0 - 0.176, y + 0.09)], [(r0 - 0.176, y - 0.09), (RW + 0.1, y - 0.085), (RW + 0.1, y + 0.085), (r0 - 0.176, y + 0.09)], [(r0 - 0.17, y - 0.09), (RW + 0.1, y - 0.09), (RW + 0.1, y + 0.09), (r0 - 0.17, y + 0.09)]), -a, a, n, True)
            v = [(sx * w, y + sy * h, z) for z, w, h in ((0.42, 0.075, 0.12), (r0 - 0.17, 0.051, 0.07)) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))]; faces('red_', v, [(i, (i + 1) % 4, (i + 1) % 4 + 4, i + 4) for i in range(4)], lambda c: (c.x, c.y - y, 0))
            arc('red_', [(0.0 if kit.Q else 0.2, y - 0.2), (0.45, y - 0.2), (0.45, y + 0.2), (0.0 if kit.Q else 0.2, y + 0.2)], -a, a, L(2, 1, 1))
    with stand(): turns('wheelq', q, 8)
def frame_():
    y = WY_
    def q():   # a quarter of the column and its foot
        n, a = (10 if hi() else L(5, 3, 2)), math.pi / 2
        arc('yellow', [(0.45, 0.0), (0.38, 5.55)], 0, a, n); arc('yellow', [(0.8, 0.0), (0.8, 0.045), (0.44, 0.045)], 0, a, n)
        for i in range(2 if kit.Q != 2 else 0):
            t = (i + 0.5) / 2 * a
            if near(): prism('yellow', [(0.42, 0.04), (0.77, 0.04), (0.77, 0.09), (0.45, 0.5), (0.42, 0.5)], 'z', -0.01, 0.01, 0.003, M=ry(-t + math.pi / 2)); nut((math.sin(i * a / 2) * 0.68, 0.045, math.cos(i * a / 2) * 0.68), UP, 0.032, 'galv', 2.2)
        if hi(): [arc('yellow', [(0.45 - 0.0126 * h, h - 0.03), (0.49 - 0.0126 * h, h - 0.025), (0.49 - 0.0126 * h, h + 0.025), (0.45 - 0.0126 * h, h + 0.03)], 0, a, n) for h in (2.2,)]; [bolt((math.sin(t) * 0.463, 2.2, math.cos(t) * 0.463), (math.sin(t), 0, math.cos(t)), 0.013, 'galv') for t in np.linspace(0.2, a - 0.2, 4)]
    with stand(): turns('frameq', q, 4, math.pi)   # (as the foot's)
    def e():   # an eighth: a brace up to the ring under the wheel, the canopy's sheets and the arm they lie on
        a = math.pi / 8; pipe('yellow', (0, 4.35, 0.36), (0, 5.88, 1.14), 0.05, 20) if kit.Q != 2 else kit.lathe_as('yellow', [(0.055, 0), (0.055, 1.7)], along((0, 4.35, 0.36), (0, 1.53, 0.78)), 3)
        if hi(): arc('yellow', [(1.08, 5.88), (1.2, 5.88), (1.2, 5.98), (1.08, 5.98)], -a, a, 8, True); box('yellow', (0, 5.62, 0.98), (0.016, 0.3, 0.2), 0.003, rx(-0.47)); box('yellow', (0, 4.42, 0.4), (0.2, 0.26, 0.02), 0.004, rx(0.0)); cyl('steel', (-0.05, 6.04, 1.14), (0.05, 6.04, 1.14), 0.05, None, 24); [box('yellow', (s * 0.065, 6.0, 1.14), (0.012, 0.1, 0.09), 0.003) for s in (-1, 1)]
        elif kit.Q == 0: arc('yellow', [(1.08, 5.88), (1.2, 5.88), (1.2, 5.98), (1.08, 5.98)], -a, a, 3, True)
        elif kit.Q == 1: arc('yellow', [(1.08, 5.88), (1.2, 5.93), (1.08, 5.98)], -a, a, 2, True)
        else: arc('yellow', [(1.1, 5.885), (1.2, 5.885), (1.2, 5.98)], -a, a, 1)
        # the canopy: a shallow cone of folded sheets on eight arms
        n = 2 if hi() else L(2, 1, 1); R1, R2, ya, yb = 2.6, 0.55, 7.12, 7.4; ka = 1 / math.cos(a / n)
        if hi():
            for i in range(n):
                b0, b1 = -a + 2 * a * i / n, -a + 2 * a * (i + 1) / n; P = lambda t, r, h: (math.sin(t) * r * ka, h, math.cos(t) * r * ka); g = 0.0
                put_v = [P(b0, R1, ya), P(b1, R1, ya), P(b1, R2, yb), P(b0, R2, yb)]; faces('yellow', put_v, [(0, 1, 2, 3)], lambda _: UP); faces('yellow', [(p[0], p[1] - 0.022, p[2]) for p in put_v], [(0, 1, 2, 3)], lambda _: DOWN)
                m = Vector(P(b0, R1, ya + 0.016)), Vector(P(b0, R2, yb + 0.016)); sweep('yellow', m, flat(0.014, 0.045), up=UP); weld([Vector(P(b0, R1 - 0.02, ya - 0.024)).lerp(Vector(P(b1, R1 - 0.02, ya - 0.024)), k) for k in np.linspace(0.02, 0.98, 20)], 0.005, 'yellow')
            arc('yellow', [(R1 * ka - 0.012, ya - 0.1), (R1 * ka + 0.012, ya - 0.1), (R1 * ka + 0.012, ya + 0.02), (R1 * ka - 0.012, ya + 0.02)], -a, a, n, True)
            for t in (0.0,): M = rx(math.atan2(yb - ya, R1 - R2)); rhs('yellow', (0, yb - 0.09, 0.2), (0, ya - 0.055, R1 - 0.02), 0.05, 0.085)
            rhs('yellow', (0, 6.78, 0.2), (0, 7.14, 1.25), 0.05, 0.05); [arc('yellow', [(1.6, 7.2), (1.64, 7.2), (1.64, 7.24), (1.6, 7.24)], -a, a, n, True)]
        else:
            V = [(math.sin(t) * r * ka, h, math.cos(t) * r * ka) for t in [-a + 2 * a * i / n for i in range(n + 1)] for r, h in ((R1, ya - 0.1 if kit.Q == 0 else ya - 0.06), (R1, ya + 0.0), (R2, yb))]
            for i in range(n): b_ = i * 3; faces('yellow', V, [(b_ + 0, b_ + 3, b_ + 4, b_ + 1)], lambda c: (c.x, 0, c.z)); faces('yellow', V, [(b_ + 1, b_ + 4, b_ + 5, b_ + 2)], lambda _: UP)
            U = [(math.sin(t) * r * ka, h, math.cos(t) * r * ka) for t in [-a + 2 * a * i / n for i in range(n + 1)] for r, h in ((R1, ya - 0.022), (0.2, yb - 0.02))]; faces('yellow', U, [(i * 2, i * 2 + 2, i * 2 + 3, i * 2 + 1) for i in range(n)], lambda _: DOWN)
            arc('yellow', [(R2, yb), (0, yb + 0.03)], -a, a, n)
            if kit.Q == 0: rhs('yellow', (0, yb - 0.09, 0.2), (0, ya - 0.055, R1 - 0.05), 0.05, 0.085); rhs('yellow', (0, 6.78, 0.2), (0, 7.14, 1.25), 0.05, 0.05)
        if hi(): arc('yellow', [(R2 + 0.02, yb - 0.03), (R2 + 0.02, yb + 0.03), (R2 - 0.02, yb + 0.05), (0.12, yb + 0.09), (0, yb + 0.09)], -a, a, 4)
    with stand(): turns('frame8', e, 8)
    # the axle through the wheel, the drive over it under the canopy
    n = 40 if hi() else L(12, 8, 5)
    if hi():
        lathe('yellow', [(0.38, 5.5), (0.5, 5.5), (0.5, 5.56), (0.3, 5.56), (0.3, 6.0), (0.4, 6.02), (0.4, 6.12), (0.2, 6.13)], Y_, n); [nut((math.sin(t) * 0.44, 5.56, math.cos(t) * 0.44), UP, 0.017, 'galv') for t in np.arange(12) * math.tau / 12]
        lathe('steel', [(0.2, 6.1), (0.2, 6.68)], Y_, n); lathe('grey_', [(0.0, 6.64), (0.34, 6.64), (0.42, 6.68), (0.42, 6.74), (0.36, 6.77), (0.34, 6.95), (0.26, 7.0), (0.18, 7.0), (0.16, 7.3), (0.0, 7.3)], Y_, n); [nut((math.sin(t) * 0.385, 6.76, math.cos(t) * 0.385), UP, 0.014, 'galv') for t in np.arange(12) * math.tau / 12]
        for t in np.arange(12) * math.tau / 12 + 0.26: box('grey_', (math.sin(t) * 0.35, 6.86, math.cos(t) * 0.35), (0.014, 0.16, 0.05), 0.003, ry(t))
        cyl('grey_', (0.3, 6.86, 0.0), (0.52, 6.86, 0.0), 0.13, None, 32); lathe('coal', [(0.0, 0), (0.15, 0), (0.16, 0.01), (0.16, 0.5), (0.13, 0.53), (0.13, 0.6), (0.0, 0.6)], along((0.5, 6.86, 0), OUT), 32); [box('coal', (0.77, 6.86 + math.sin(t) * 0.17, math.cos(t) * 0.17), (0.44, 0.012, 0.03), 0.002, rx(-t + math.pi)) for t in np.arange(16) * math.tau / 16]; box('coal', (0.72, 7.03, 0.04), (0.16, 0.08, 0.13), 0.008); tube('coal', [(0.72, 7.03, 0.1), (0.7, 7.05, 0.3), (0.3, 7.1, 0.28), (0.1, 7.05, 0.2)], 0.014, 0.1, 10)
        # on the column: the cabinet, the stop, a run of conduit
        box('grey_', (0.0, 1.45, 0.52), (0.52, 0.8, 0.2), 0.014); box('grey_', (0.0, 1.45, 0.625), (0.47, 0.75, 0.014), 0.005); [hinge((-0.235, h - 0.04, 0.632), (-0.235, h + 0.04, 0.632), AFT, 0.009, 3, 'grey_') for h in (1.2, 1.7)]; latch((0.19, 1.45, 0.633), AFT, DOWN, 1.0)
        box('yellow', (0.0, 1.64, 0.634), (0.13, 0.13, 0.008), 0.002); lathe('red_', [(0.02, 0), (0.02, 0.03), (0.04, 0.035), (0.042, 0.05), (0.03, 0.06), (0, 0.062)], along((0.0, 1.64, 0.637), AFT), 28); tube('galv', [(0.12, 1.85, 0.5), (0.12, 3.0, 0.44), (0.12, 5.4, 0.4)], 0.016, 0.1, 12); tube('galv', [(-0.12, 1.85, 0.5), (-0.12, 5.4, 0.4)], 0.016, 0.1, 12); [box('galv', (0.0, h, 0.455 - 0.0126 * (h - 1)), (0.3, 0.03, 0.012), 0.002) for h in (2.6, 3.6, 4.6)]
    else:
        kit.lathe_as('yellow', [(0.38, 5.5), (0.5, 5.5), (0.5, 5.56), (0.3, 5.56), (0.3, 6.02), (0.4, 6.02), (0.4, 6.12), (0.0, 6.12)] if kit.Q == 0 else [(0.38, 5.55), (0.36, 6.12), (0.0, 6.12)], Y_, n)
        kit.lathe_as('grey_', [(0.2, 6.55), (0.42, 6.66), (0.42, 6.75), (0.34, 6.77), (0.3, 7.0), (0.17, 7.0), (0.17, 7.36)] if kit.Q == 0 else [(0.2, 6.5), (0.4, 6.7), (0.17, 7.0), (0.17, 7.36)], Y_, n) if kit.Q != 2 else kit.lathe_as('grey_', [(0.25, 6.4), (0.25, 7.36)], Y_, n)
        if kit.Q == 0: pipe('coal', (0.3, 6.86, 0), (1.1, 6.86, 0), 0.165); solid('coal', (0.72, 7.04, 0.04), (0.16, 0.08, 0.13), ('y-',))
        elif kit.Q == 1: solid('coal', (0.7, 6.86, 0), (0.8, 0.3, 0.3), ('x-',))
        if near(): solid('grey_', (0.0, 1.45, 0.526), (0.52, 0.8, 0.212), ('z-',)); solid('red_', (0, 1.64, 0.665), (0.075, 0.075, 0.06), ('z-',))

# ---- the hold-down gantry: a girder over both ropes, a pair of sheaves pressing each down ------------------------------------------
def gantry():
    X, H, D = 4.0, 0.4, 0.45; yr = -0.58 + ROPE   # (the rope's top)
    def q():
        if hi():
            box('yellow', (X / 2 - 0.01, H / 2, 0), (X - 0.02, H - 0.05, D - 0.09), 0.0); [box('yellow', (X / 2, y, 0), (X, 0.025, D), 0.006) for y in (0.0125, H - 0.0125)]
            for x in np.arange(0.0, X - 0.1, 0.62): [box('yellow', (x + 0.02, H / 2, s * (D / 2 - 0.028)), (0.014, H - 0.05, 0.04), 0.003) for s in (-1, 1)]
            [weld([(x, y, s * (D / 2 - 0.042)) for x in np.linspace(0.02, X - 0.03, 200)], 0.005, 'yellow') for s in (-1, 1) for y in (0.028, H - 0.028)]
            box('yellow', (X - 0.012, H / 2, 0), (0.024, H, D), 0.004); [bolt((X, y, z), OUT, 0.017, 'galv') for y in (0.08, H - 0.08) for z in (-0.15, 0.0, 0.15)]; box('yellow', (3.8, -0.03, 0), (0.5, 0.05, 0.5), 0.006); [nut((3.8 + a, -0.055, b), DOWN, 0.018, 'galv', 0.6) for a in (-0.2, 0.2) for b in (-0.2, 0.2)]
            box('yellow', (SPREAD, -0.012, 0), (0.36, 0.025, 0.5), 0.004); [nut((SPREAD + a, -0.024, b), DOWN, 0.015, 'galv', 0.6) for a in (-0.145, 0.145) for b in (-0.19, 0.19)]
            for s in (-1, 1): prism('red_', [(-0.16, -0.02), (0.16, -0.02), (0.4, yr + 0.13), (0.4, yr + 0.05), (0.31, yr + 0.05), (0.0, yr + 0.19), (-0.31, yr + 0.05), (-0.4, yr + 0.05), (-0.4, yr + 0.13)], 'x', SPREAD + s * 0.082 - 0.008, SPREAD + s * 0.082 + 0.008, 0.003)
            for z in (-0.2, 0.2): box('red_', (SPREAD, -0.2, z * 0.4), (0.15, 0.1, 0.02), 0.003)
        else:
            solid('yellow', (X / 2, H / 2, 0), (X, H, D), ('x-',)); solid('red_', (SPREAD, L(-0.16, -0.2, -0.26), 0), (0.18, L(0.32, 0.4, 0.52), L(0.3, 0.5, 0.7)), ('y+',))
            if kit.Q == 0: solid('red_', (SPREAD, yr + 0.12, 0), (0.18, 0.09, 0.8)); solid('yellow', (3.8, -0.03, 0), (0.5, 0.06, 0.5), ('y+',))
        for z in (-0.34, 0.34): sheave((SPREAD, yr + 0.1, z), 0.1, 0.138, 0.095)
    halves('gantryq', q)

ROOMS = {'station': (((-4.55, 0.9, -4.55), (4.55, 5.0, 4.55)),), 'cabin': (((-1.12, 0.05, -1.16), (1.12, 2.5, 1.16)),)}   # (low.py: what's inside them stays)
MAKE = dict(cabin=cabin, hanger=hanger, station=station, column=column, foot=foot, ladder=ladder, crosshead=crosshead, frame=frame_, wheel=wheel, gantry=gantry)
def parts():
    for n, make in MAKE.items():
        with joint(n): make()
def build(): parts(); return kit.finish()
def paints(P):
    works.paints(P, dict(cabin=1.0, hanger=0.0, station=0.0, column=2.0, foot=0.0, ladder=2.0, crosshead=8.0, frame=0.0, wheel=0.0, gantry=7.0))
    if hasattr(P, 'cable'): return
    P.cable = base_ = P.surface
    def surface(t, n):
        if n == 'lining': return coat(t, P, (0.3, 0.3, 0.29), 0.5, 0.4, 0.05, 0.2, 0.2)
        if n == 'slat': f = t.noise(1.0, 5, 0.7, t.pos((2.5, 60, 60)), 0.5); return P.weather(t, t.mix(f, (0.105, 0.1, 0.092), (0.066, 0.063, 0.06)), None, 0.55, 0.0, t.mul(f, 0.2), wear=0.8, dust=0.0, streaks=0.0, rust=0.0, bare=(0.2, 0.17, 0.13), primer=(0.14, 0.12, 0.1))
        if n == 'mat': f = t.noise(60, 5, 0.7); return P.weather(t, t.mix(f, (0.045, 0.045, 0.046), (0.075, 0.074, 0.072)), None, 0.85, 0.0, t.mul(f, 0.4), wear=0.0, dust=0.45, streaks=0.0, rust=0.0)
        if n == 'soffit': return timber(t, P, 1, weathered=0.2)
        if n == 'under': return base_(t, 'stone')
        return base_(t, n)
    P.surface = surface
def dress(P, give=None): paints(P); P.dress(give)
PLAIN = dict(works.PLAIN, lining=(0.3, 0.3, 0.29, 0.5, 0), slat=(0.09, 0.085, 0.08, 0.6, 0), mat=(0.06, 0.06, 0.06, 0.8, 0), soffit=(0.42, 0.27, 0.15, 0.8, 0), under=(0.3, 0.3, 0.28, 0.9, 0))
FLOOR, CAMO = 0.0, 'vael'   # (none of its paints takes a camouflage)
PH = 9.0   # (the pictures' pylon)
VIEWS = dict(all=((15, 6.5, 27), (0, 4.0, 4.5), 26), station=((11, 3.6, 13.5), (0.4, 3.0, 2.5), 30), street=((-10.5, 3.0, -11.5), (0, 2.9, -1), 30), door=((2.8, 2.3, -9.6), (0.4, 2.5, -4.5), 34), wall=((8.6, 2.6, -2.0), (4.5, 2.5, 1.2), 34), inside=((-3.3, 2.7, -3.3), (2.0, 2.4, 2.4), 22),
    cabin=((5.9, 3.5, 13.2), (1.9, 3.35, 9.4), 40), seats=((4.4, 4.9, 11.9), (1.8, 2.7, 9.3), 40), grip=((3.6, 7.0, 10.9), (2.1, 6.2, 9.4), 45), wheel=((4.6, 5.0, 11.5), (0.0, 6.4, 6.4), 34), drive=((3.4, 6.2, 9.8), (0.2, 6.6, 6.4), 42), gantry=((3.6, 5.6, 15.4), (1.6, 6.6, 12.4), 36), head=((4.8, 11.3, 29.6), (0.6, 9.5, 24), 40), train=((3.7, 10.8, 25.9), (1.9, 9.95, 24), 48), foot=((2.9, 2.2, 27.0), (0.1, 1.0, 24), 36), under=((3.4, 1.2, 12.2), (1.9, 2.6, 9.4), 36), skirt=((3.6, 1.6, 11.6), (2.8, 2.0, 10.4), 60), top=((-9, 12, 9), (0, 5.4, 1), 34))
def assemble(by, B):
    """for the pictures: a station with its wheel, a cabin waiting under the gantry, the first pylon"""
    seen_ = set()
    def put_(j, M):
        for o in by.get(j, ()):
            c = o if j not in seen_ else o.copy()
            if j in seen_: bpy.context.scene.collection.objects.link(c)
            c.matrix_world = B @ M @ B.inverted()
        seen_.add(j)
    put_('station', Matrix.Identity(4)); put_('frame', at((0, 0, 6.4))); put_('wheel', at((0, 0, 6.4)) @ ry(0.2)); put_('gantry', at((0, 6.95, 12.4)))
    C = at((1.9, WY_ - TOP, 9.4)); put_('cabin', C); put_('hanger', C)
    def tower(p, r0, r1, h):
        n = max(1, round(h / SEC)); l = h / n
        for i in range(n): w = r0 + (r1 - r0) * i / n; put_('column', at((p[0], p[1] + l * i, p[2])) @ Matrix.Diagonal((w * 2, l / SEC, w * 2, 1)))
    tower((0, 0.6, 24), 0.62, 0.42, PH - 0.6); put_('foot', at((0, 0.6, 24))); put_('crosshead', at((0, PH, 24)))
    n = round((PH - 0.6) / SEC); l = (PH - 0.6) / n; t = math.atan2(0.2, PH - 0.6)
    for i in range(n): put_('ladder', at((0, 0.6 + l * i, 24 + 0.62 + 0.2 - 0.2 * i / n)) @ rx(-t) @ Matrix.Diagonal((1, l / SEC, 1, 1)))
    for s in (-1, 1): tower((s * 3.8, 0, 12.4), 0.2, 0.2, 6.95); put_('foot', at((s * 3.8, 0, 12.4)) @ Matrix.Scale(0.36, 4))
    me = bpy.data.meshes.new('rope'); ob = bpy.data.objects.new('rope', me); V, F = [], []
    for s in (-1, 1):
        for a, b in (((s * 1.9, WY_, 6.4), (s * 1.9, WY_, 24 - 0.0)), ((s * 1.9, PH + RY, 24), (s * 1.9, PH + RY + 2, 60))):
            if a[2] < 10: b = (s * 1.9, WY_, 12.4)
            for q in (a, b): o_ = len(V); V += [(q[0] + math.cos(k * math.tau / 8) * ROPE, -q[2], q[1] + math.sin(k * math.tau / 8) * ROPE) for k in range(8)]
            F += [(o_ - 8 + k, o_ - 8 + (k + 1) % 8, o_ + (k + 1) % 8, o_ + k) for k in range(8)]
        o_ = len(V); V += [(s * 1.9 + math.cos(k * math.tau / 8) * ROPE, -z, y + math.sin(k * math.tau / 8) * ROPE) for z, y in ((12.4, WY_), (24, PH + RY)) for k in range(8)]; F += [(o_ + k, o_ + (k + 1) % 8, o_ + 8 + (k + 1) % 8, o_ + 8 + k) for k in range(8)]
    me.from_pydata(V, [], F); m = bpy.data.materials.new('rope'); m.use_nodes = True; m.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.05, 0.05, 0.05, 1); me.materials.append(m); bpy.context.scene.collection.objects.link(ob)

if __name__ == '__main__': works.save(build)
