"""The armoured train at full detail and as the game's levels: a diesel locomotive under a casemate of sloped armour with its cab
behind, an open wagon with a 30 mm on a barbette and a machine gun on a ring, their bogies and wheels, the coupling between two
cars. The game's fixed points (writeTrainCar in public/js/models.js; TRAIN.car in shared/train.js, VDEF[10] and [11], WAGON_MG in
shared/vehicles.js, RAIL_GUNNER in main.js): a car's origin on the rails under its middle, its front toward -Z, 12 m long and 3 m
wide; the wagon's deck 1.15 up inside walls 0.25 thick to 2.0; the 30 mm's pivot GUN, its gunner's step 1.45 up and 1.2 behind it,
going round with it, his grips at (0.22, -0.05, 0.8) of the gun; the machine gun's ring round (0, 4.6), its pivot 2.35 up on the
ring, its grips 0.33 behind that; the locomotive's rider in its cab's doorway at (0.85, 1.3, 3.6)."""
import math, sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *
from air import L, lay, rod, rrect, strap, tri
from hc import riv
from jeep import round_poly, swage
import kit, jeep

UP, DOWN, FWD, AFT, OUT, IN = (0, 1, 0), (0, -1, 0), (0, 0, -1), (0, 0, 1), (1, 0, 0), (-1, 0, 0)
GUN, MG, RINGAT, RINGR = (0, 2.75, -3.2), (0, 2.35, 4.0), (0, 2.12, 4.6), 0.6
BOGIES, AXLES, WHEEL = (-4.2, 4.2), (-0.85, 0.85), 0.42
LINK = (0, 0.95, 6.0)   # the coupling: from this car's end to the next one's, 1.5 m behind it
JOINTS = {'loco': (0, 0, 0), 'wagon': (0, 0, 0), 'bogie': (0, 0, -4.2), 'axle': (0, WHEEL, -5.05), 'mount': GUN, 'gun': GUN, 'pintle': MG, 'mg': MG, 'link': LINK}
SETS = [{k: JOINTS[k] for k in ('loco', 'bogie', 'axle')}, {k: JOINTS[k] for k in ('wagon', 'bogie', 'axle', 'mount', 'gun', 'pintle', 'mg', 'link')}]   # what's seen together (faults.py)
LIT, MAIN = {}, ('loco', 'wagon')
SETTLE, CAMO, ROUND, CAPS = (0.03, 0.05, 0.16), 'vael', 1.2, 0.05
DENS = {'dark': 0.3, 'bogie': 0.75, 'axle': 0.9, 'mount': 1.15, 'gun': 1.3, 'mg': 1.35, 'pintle': 1.0, 'link': 0.7, 'wood': 0.85, 'burnt': 0.7}
FLOOR = -0.02
WAG = 18.0   # (for the pictures: the wagon stands beside the locomotive's line, this far ahead)
VIEWS = dict(front=((7.6, 3.4, -12.5), (0, 1.7, -1.4), 35), rear=((-7.4, 4.6, 12.2), (0, 1.7, 1.2), 35), side=((17, 2.2, 0), (0, 1.8, 0), 40), nose=((2.4, 2.4, -8.6), (0.1, 1.8, -5.2), 42), cab=((4.9, 2.7, 6.6), (0.8, 2.3, 3.9), 40), door=((3.9, 2.4, 3.3), (0.9, 2.1, 3.65), 42), roof=((2.6, 5.4, -1.2), (0, 3.2, 1.6), 40), stack=((2.2, 4.6, -6.6), (0.4, 3.2, -4.0), 45),
    wagon=((8.2, 5.2, 22.5), (0, 1.5, 14.2), 35), inside=((3.6, 5.6, 9.2), (0, 1.7, 14.6), 35), deck=((-3.0, 4.6, 19.0), (0, 1.6, 12.4), 35), gun=((2.4, 3.9, 14.0), (0, 2.6, 16.6), 42), shield=((-2.6, 3.5, 20.2), (0, 2.6, 16.7), 42), mg=((2.1, 3.4, 10.8), (0, 2.1, 8.9), 42), couple=((3.4, 2.2, 8.4), (0.2, 1.0, 6.7), 42), bogie=((3.6, 0.9, 19.4), (1.2, 0.6, 17.6), 45), train=((21, 6.5, -9), (0, 1.0, 6.4), 40))
Y_ = rx(-math.pi / 2)   # (what's turned round Z stood upright)

def skin(mat, rows, ref, b=0.012):
    """a sheet over stations of points, looking away from ref; the original's edges rounded"""
    v = [Vector(p) for r in rows for p in r]; m = len(rows[0]); f = [(i * m + j, i * m + j + 1, i * m + m + j + 1, i * m + m + j) for i in range(len(rows) - 1) for j in range(m - 1)]; ref = Vector(ref); F = []
    for q in f: P = [v[i] for i in q]; n = (P[1] - P[0]).cross(P[2] - P[0]) + (P[2] - P[0]).cross(P[3] - P[0]); c = sum(P, Vector()) / 4; r = Vector((ref.x, ref.y, min(max(c.z, ref.z - 2), ref.z + 2))); F.append(q if n.dot(c - r) > 0 else q[::-1])
    bm = bmesh.new(); vs = [bm.verts.new(p) for p in v]; [bm.faces.new([vs[i] for i in q]) for q in F]
    if hi():
        bm.normal_update(); ed = [e for e in bm.edges if len(e.link_faces) == 2 and e.calc_face_angle(0) > math.radians(12)]; bmesh.ops.bevel(bm, geom=ed, offset=b, segments=3, profile=0.5, affect='EDGES', clamp_overlap=True)
    put_bm(mat, bm)
def solid(mat, c, s, under=None):
    """a box the lighter levels keep, whatever its size (under: its underside's own material)"""
    P = [(c[0] + x * s[0] / 2, c[1] + y * s[1] / 2, c[2] + z * s[2] / 2) for x in (-1, 1) for y in (-1, 1) for z in (-1, 1)]; F = [(0, 1, 3, 2), (4, 6, 7, 5), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]; D = [(0, 4, 5, 1)]
    put(mat, P, F if under else F + D); put(under, P, D) if under else None
def rect(x0, x1, y0, y1): return [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]
def edge_bolts(x0, x1, y0, y1, step, r=0.012, w=0.0, mat='paint'):   # round a plate's edge, in a face's own frame
    if not hi(): return
    nx, ny = max(1, round((x1 - x0) / step)), max(1, round((y1 - y0) / step))
    for i in range(nx + 1): [bolt((x0 + (x1 - x0) * i / nx, y, w), AFT, r, mat) for y in (y0, y1)]
    for i in range(1, ny): [bolt((x, y0 + (y1 - y0) * i / ny, w), AFT, r, mat) for x in (x0, x1)]
def plate(x0, x1, y0, y1, t=0.014, r=0.03, w=0.0, mat='paint', b=0.003): prism(mat, round_poly(rect(x0, x1, y0, y1), r, 4) if hi() else rect(x0, x1, y0, y1), 'z', w, w + t, b)
def grille(x, y, w, h, n=7, out=0.05, lean=-0.62):
    """an armoured louvre in a face's own frame: a bolted frame, slats leaning out"""
    if not hi(): box('slat', (x, y, out / 2), (w, h, out)); return
    prism('paint', round_poly(rect(x - w / 2, x + w / 2, y - h / 2, y + h / 2), 0.02), 'z', 0, out, 0.005, holes=[rect(x - w / 2 + 0.05, x + w / 2 - 0.05, y - h / 2 + 0.05, y + h / 2 - 0.05)])
    box('dark', (x, y, 0.004), (w - 0.08, h - 0.08, 0.006), 0.0); p = (h - 0.1) / n
    for i in range(n): box('slat', (x, y - h / 2 + 0.05 + p * (i + 0.5), out * 0.5), (w - 0.1, p * 1.12, 0.007), 0.002, rx(lean))
    for k in (-1, 0, 1): box('slat', (x + k * (w - 0.1) / 3.2, y, out * 0.42), (0.012, h - 0.1, out * 0.7), 0.002)
    with frame(at((0, 0, out))): edge_bolts(x - w / 2 + 0.025, x + w / 2 - 0.025, y - h / 2 + 0.025, y + h / 2 - 0.025, 0.24, 0.009)
def door_(x, y, w, h, side_=1):
    """a flush access door in a face's own frame: hinges, two latches, a handle"""
    if not hi(): return
    plate(x - w / 2, x + w / 2, y - h / 2, y + h / 2, 0.012, 0.05); [hinge((x - side_ * w / 2, y + k * h * 0.3 - 0.06, 0.014), (x - side_ * w / 2, y + k * h * 0.3 + 0.06, 0.014), AFT, 0.012, 5) for k in (-1, 1)]
    [box('paint', (x - side_ * (w / 2 - 0.07), y + k * h * 0.3, 0.016), (0.13, 0.05, 0.008), 0.002) for k in (-1, 1)]; [latch((x + side_ * (w / 2 - 0.03), y + k * h * 0.28, 0.012), AFT, IN, 1.1) for k in (-1, 1)]
    handle((x + side_ * (w / 2 - 0.12), y - 0.06, 0.012), (x + side_ * (w / 2 - 0.12), y + 0.06, 0.012), AFT, 0.045, 0.007)
def lamp(c, n=FWD, l=0.235):
    """an armoured lamp's housing, its lens a hand's breadth ahead of c; the game draws the light in it"""
    with frame(along(c, n, 0.0)):
        if hi():
            lathe('paint', [(0.0, -0.02), (0.105, -0.02), (0.115, 0.03), (0.148, l * 0.3), (0.148, l - 0.03), (0.158, l - 0.028), (0.158, l), (0.138, l), (0.134, l - 0.022)], None, 48); lathe('glass', [(0.135, l - 0.022), (0.09, l - 0.012), (0.045, l - 0.008), (0, l - 0.007)], None, 40)
            [screw((math.cos(a) * 0.148, math.sin(a) * 0.148, l), AFT, 0.006) for a in (0.5, 2.1, 3.7, 5.3)]
        else: lathe('paint', [(0.0, -0.02), (0.115, -0.02), (0.15, l * 0.3), (0.158, l), (0, l)], None, 32)   # (its glass from the bake: a disc by itself would be left out)
def buffer():   # along +Z from the end beam's face
    box('paint', (0, 0, 0.012), (0.38, 0.38, 0.024), 0.004); [bolt((x, y, 0.024), AFT, 0.019) for x in (-0.145, 0.145) for y in (-0.145, 0.145)]
    if kit.Q == 2: lathe('gear', [(0.12, 0.0), (0.1, 0.38), (0.215, 0.39), (0, 0.43)], None, 8); return
    lathe('paint', [(0.15, 0.02), (0.128, 0.05), (0.118, 0.235), (0.126, 0.24), (0.126, 0.265), (0.085, 0.27)] if hi() else [(0.14, 0.02), (0.12, 0.265), (0.0, 0.27)], None, 48); lathe('steel', [(0.08, 0.2), (0.08, 0.375), (0.2, 0.38), (0.215, 0.39), (0.215, 0.408), (0.17, 0.422), (0.0, 0.43)] if hi() else [(0.08, 0.26), (0.08, 0.38), (0.215, 0.39), (0.19, 0.42), (0, 0.43)], None, 56)
def ends(j):
    """both ends of a frame: buffers, the draw hook with its screw coupling hung up, the brake hoses"""
    for e in (-1, 1):
        with frame(at((0, 0, 0)) if e > 0 else ry(math.pi)):
            for x in (-0.85, 0.85): stamp(j + 'buffer', buffer, at((x, 1.0, 6.0)))
            box('gear', (0, 0.95, 6.015), (0.34, 0.27, 0.03), 0.006); box('gear', (0, 0.95, 6.09), (0.1, 0.1, 0.18), 0.012)
            prism('gear', [(6.1, 0.90), (6.24, 0.885), (6.31, 0.93), (6.32, 1.0), (6.285, 1.045), (6.262, 1.03), (6.272, 0.99), (6.24, 0.965), (6.2, 0.985), (6.185, 1.03), (6.1, 1.0)], 'x', -0.032, 0.032, 0.008)
            [bolt((x, y, 6.03), AFT, 0.017, 'gear') for x in (-0.13, 0.13) for y in (0.86, 1.04)]
            for x in (-0.44, 0.44):
                cyl('gear', (x, 0.86, 6.0), (x, 0.86, 6.1), 0.034, None, 20); box('red', (x, 0.905, 6.07), (0.018, 0.075, 0.03), 0.004) if hi() else None
                tube('rubber', [(x, 0.86, 5.99), (x, 0.84, 6.2), (x * 0.97, 0.56, 6.19), (x * 0.86, 0.5, 6.06)], 0.024, 0.09, 14); lathe('steel', [(0, 0), (0.034, 0), (0.034, 0.05), (0, 0.055)], along((x * 0.86, 0.5, 6.06), (-0.3 * x, -0.4, -0.8)), 18)
def underframe(j):
    """the frame both cars stand on: channel sole bars, end beams, armoured skirts over the wheels"""
    if hi():
        box('gear', (0, 1.0, 0), (2.72, 0.26, 11.86), 0.01)
        for s in (-1, 1):
            with side(s):
                prism('paint', [(1.34, 0.86), (1.45, 0.86), (1.45, 0.89), (1.418, 0.9), (1.418, 1.1), (1.45, 1.11), (1.45, 1.14), (1.34, 1.14)], 'z', -5.95, 5.95, 0.004)
                for i in range(21): box('paint', (1.43, 1.0, -5.7 + i * 0.57), (0.03, 0.205, 0.014), 0.002)
        for e in (-1, 1): box('paint', (0, 1.0, e * 5.93), (2.9, 0.3, 0.14), 0.014); [bolt((x, y, e * 6.0), (0, 0, e), 0.014) for x in (-1.36, -1.12, -0.58, -0.3, 0.3, 0.58, 1.12, 1.36) for y in (0.9, 1.1)]
    else: solid('paint', (0, 1.007, 0), (2.9, 0.294, 12.0), 'dark')   # (its underside small on the sheet: only the ballast sees it)
    for s in (-1, 1):
        with side(s):
            if kit.Q in (None, 0):
                for k in range(4):   # the skirts: four plates hung on hinges, their lower corners cut
                    z = -4.125 + 2.75 * k; a = 1.365; P = [(z - a, 0.56), (z - a + 0.12, 0.45), (z + a - 0.12, 0.45), (z + a, 0.56), (z + a, 1.05), (z - a, 1.05)]; prism('paint', P, 'x', 1.455, 1.495, 0.005)
                    if hi():
                        [hinge((1.5, 1.045, z + q - 0.09), (1.5, 1.045, z + q + 0.09), OUT, 0.016, 5) for q in (-0.95, 0, 0.95)]; [handle((1.495, 0.72, z + q - 0.07), (1.495, 0.72, z + q + 0.07), OUT, 0.05, 0.008) for q in (-0.7, 0.7)]
                        [bolt((1.495, y, z + q), OUT, 0.013) for q in (-1.28, -0.64, 0.0, 0.64, 1.28) for y in (0.62, 0.97)]; swage([(1.495, 0.8, z - 1.15), (1.495, 0.8, z + 1.15)], 0.05, 0.008); weld([(1.495, 0.468, z - 1.2), (1.495, 0.468, z + 1.2)], 0.006)
            else:
                with stand(): box('paint', (1.475, 0.75, 0), (0.04, 0.6, 11.0))
def rungs(x, zs, ys, w=0.42, d=0.09):   # stirrup steps up a side
    for z in zs:
        for y in ys: tube('gear', [(x - 0.02, y, z - w / 2), (x + d, y - 0.01, z - w / 2), (x + d, y - 0.01, z + w / 2), (x - 0.02, y, z + w / 2)], 0.013, 0.03, 10) if kit.Q in (None, 0) else None

# ---- the locomotive ---------------------------------------------------------------------------------------------------
CASE = [(1.32, 1.12), (1.32, 1.55), (1.06, 2.85), (0.88, 3.0), (0.0, 3.02)]; NOSE = [(1.24, 1.12), (1.24, 1.42), (1.16, 1.56), (1.0, 1.62), (0.0, 1.62)]; Z0, Z1, Z2 = -5.78, -4.9, 2.4
CAB = [(1.5, 1.14), (1.3, 3.5), (1.18, 3.62), (0.0, 3.68)]; CZ = (2.4, 5.8); DOOR = (3.2, 4.02, 1.3, 3.15)   # its doorway: from and to along it, floor and head
SP = lay((1.32, 1.55, 0), (0, 0, -1), (-0.26, 1.3, 0)); GL = lay((0, 1.62, Z0), (-1, 0, 0), (0, 1.4, Z1 - Z0)); RF = lay((0, 3.012, 0), (1, 0, 0), (0, 0, -1)); CP = lay((1.5, 1.14, 0), (0, 0, -1), (-0.2, 2.36, 0)); CL = math.hypot(0.2, 2.36)
def wallx(y): return 1.5 - 0.2 * (y - 1.14) / 2.36
def casemate():
    for s in (-1, 1):
        with side(s):
            rows = [[(x, y, z) for x, y in P] for z, P in ((Z0, NOSE), (Z1, CASE), (Z2, CASE))]; skin('paint', rows, (0, 1.9, -1.4)); tri([*rows[0], (0, 1.12, Z0)], [tuple(range(6))], FWD, 'paint')
            with frame(SP):
                for u in (4.0, 1.2, -1.6): grille(u, 0.52, 1.62, 0.66)
                door_(2.6, 0.55, 0.86, 0.92); door_(-0.2, 0.55, 0.86, 0.92, -1)
                if hi():
                    for u in (4.86, 3.12, 2.08, 0.32, -0.72, -2.38): box('paint', (u, 0.655, 0.004), (0.07, 1.27, 0.012), 0.003); [bolt((u, v, 0.01), AFT, 0.011) for v in np.linspace(0.06, 1.25, 8)]
                    weld([(4.88, 0.012, 0.0), (-2.38, 0.012, 0.0)], 0.009); weld([(4.86, 1.318, 0.0), (-2.38, 1.318, 0.0)], 0.009)
                tube('gear', [(4.6, 1.16, 0.0), (4.6, 1.16, 0.085), (-2.2, 1.16, 0.085), (-2.2, 1.16, 0.0)], 0.0145, 0.05, 12); [rod('gear', (u, 1.16, 0.0), (u, 1.16, 0.08), 0.011, 10 if hi() else 3) for u in (3.2, 1.8, 0.4, -1.0)] if kit.Q in (None, 0) else None
            if hi():
                [bolt((1.32, y, z), OUT, 0.013) for z in np.linspace(-4.75, 2.25, 26) for y in (1.2, 1.48)]; weld([(1.324, 1.135, -4.88), (1.324, 1.135, 2.38)], 0.009)
                for z in (-3.4, 0.9): lathe('paint', [(0.0, 0.03), (0.075, 0.03), (0.082, 0.022), (0.082, 0)], along((1.32, 1.34, z), OUT), 28); box('gear', (1.352, 1.34, z), (0.012, 0.022, 0.09), 0.003)   # (the sand boxes' caps)
    # the sloped nose: a bolted plate, a hatch in it, rungs and rails, the lamps under it
    with frame(GL):
        H = math.hypot(1.4, Z1 - Z0)
        if hi():
            for s in (-1, 1): [bolt((s * (0.94 - 0.06 * v / H), v, 0), AFT, 0.014) for v in np.linspace(0.07, H - 0.07, 11)]
            [bolt((u, v, 0), AFT, 0.014) for u in np.linspace(-0.8, 0.8, 9) for v in (0.06, H - 0.06)]; weld([(-1.0, 0.0, 0.0), (1.0, 0.0, 0.0)], 0.011)
        plate(-0.38, 0.38, 0.5, 1.18, 0.03, 0.06, 0.0, 'paint', 0.006)
        with stand(): plate(-0.36, 0.36, 1.26, 1.56, 0.008, 0.03)
        if hi():
            [hinge((k * 0.24 - 0.07, 1.18, 0.03), (k * 0.24 + 0.07, 1.18, 0.03), AFT, 0.017, 5) for k in (-1, 1)]; [box('paint', (k * 0.24, 1.1, 0.034), (0.06, 0.18, 0.012), 0.003) for k in (-1, 1)]; [latch((k * 0.26, 0.53, 0.03), AFT, DOWN, 1.5) for k in (-1, 1)]; handle((-0.1, 0.62, 0.03), (0.1, 0.62, 0.03), AFT, 0.06, 0.01); edge_bolts(-0.33, 0.33, 0.55, 1.13, 0.2, 0.009, 0.03)
        for s in (-1, 1):
            for v in (0.3, 0.68, 1.06): tube('gear', [(s * 0.5, v, -0.01), (s * 0.5, v, 0.07), (s * 0.82, v, 0.07), (s * 0.82, v, -0.01)], 0.013, 0.03, 10) if kit.Q in (None, 0) else None
    for s in (-1, 1):
        with side(s):
            lamp((0.9, 1.55, Z0 + 0.04)); box('paint', (0.9, 1.415, Z0 - 0.07), (0.16, 0.05, 0.14), 0.008); eye((0.62, 1.28, Z0), FWD, OUT, 0.05, 0.016)
            if hi(): prism('paint', [(Z0, 1.735), (Z0 - 0.2, 1.725), (Z0 - 0.2, 1.735), (Z0, 1.75)], 'x', 0.72, 1.08, 0.003); [bolt((x, y, Z0), FWD, 0.014) for x, y in ((1.17, 1.2), (1.17, 1.36), (0.4, 1.2), (0.4, 1.5), (0.8, 1.2))]
    with frame(lay((0, 1.33, Z0), IN, UP)): grille(0, 0, 0.62, 0.28, 4, 0.04)
def fan(z):
    with frame(at((0, 3.02, z)) @ Y_):
        if not hi(): lathe('gear', [(0.67, -0.02), (0.67, 0.12), (0, 0.12)], None, 36); return
        lathe('paint', [(0.70, -0.02), (0.70, 0.012), (0.675, 0.016), (0.67, 0.118), (0.655, 0.128), (0.635, 0.128), (0.625, 0.118), (0.62, -0.02)], None, 88); lathe('dark', [(0.63, 0.004), (0, 0.004)], None, 48); lathe('gear', [(0.13, 0.0), (0.13, 0.085), (0.1, 0.1), (0, 0.105)], None, 36)
        for k in range(9): a = k / 9 * math.tau; box('gear', (math.cos(a) * 0.36, math.sin(a) * 0.36, 0.055), (0.47, 0.15, 0.007), 0.002, rz(a) @ rx(0.5))
        for r in (0.2, 0.28, 0.36, 0.44, 0.52, 0.6): ring('gear', (0, 0, 0.122), AFT, r, 0.0045, 72, 6)
        for k in range(8): a = k / 8 * math.tau; rod('gear', (math.cos(a) * 0.1, math.sin(a) * 0.1, 0.122), (math.cos(a) * 0.645, math.sin(a) * 0.645, 0.122), 0.006, 8)
        [bolt((math.cos(a) * 0.688, math.sin(a) * 0.688, 0.012), AFT, 0.009) for a in np.linspace(0, math.tau, 17)[:-1]]
def roof():
    with frame(RF):
        for y, h in ((3.55, 1.25), (-1.2, 1.75)): grille(0, y, 1.62, h, round(h / 0.105), 0.055)
        if hi(): [bolt((s * 0.84, -z, 0), AFT, 0.011) for s in (-1, 1) for z in np.linspace(-4.75, 2.3, 24)]
    for z in (-2.15, -0.68): fan(z)
    for s in (-1, 1): eye((s * 0.76, 3.0, 0.1), UP, OUT, 0.05, 0.015)
    # the exhaust: a cowl on the roof, the stack out of it, a guard round its foot
    with frame(at((0.6, 3.0, -4.6)) @ Y_):
        box('paint', (0, 0, 0.05), (0.46, 0.46, 0.12), 0.02); lathe('burnt', [(0.17, 0.08), (0.17, 0.62), (0.2, 0.7), (0.2, 0.775), (0.185, 0.775), (0.182, 0.71), (0.152, 0.62), (0.152, 0.3), (0, 0.3)] if hi() else [(0.17, 0.1), (0.17, 0.62), (0.2, 0.7), (0.2, 0.775), (0.15, 0.6), (0, 0.55)], None, 48)
        if hi():
            for k in range(11): a = k / 11 * math.tau; box('gear', (math.cos(a) * 0.205, math.sin(a) * 0.205, 0.3), (0.006, 0.045, 0.36), 0.002, rz(a))
            [ring('gear', (0, 0, h), AFT, 0.207, 0.009, 48, 8) for h in (0.14, 0.3, 0.46)]; edge_bolts(-0.2, 0.2, -0.2, 0.2, 0.2, 0.01, 0.11)
def slit(x, y, w, h=0.24, out=0.07, wiper=False):
    """an armoured vision slit in a face's own frame: a heavy block, thick glass behind the slot, a flap over it"""
    box('paint', (x, y, out / 2), (w, h, out), 0.016)
    if not hi(): return
    box('dark', (x, y - 0.012, out + 0.0005), (w - 0.14, 0.074, 0.003), 0.0); box('glass', (x, y - 0.012, out + 0.002), (w - 0.17, 0.05, 0.004), 0.001); box('paint', (x, y + h * 0.36, out + 0.012), (w - 0.04, 0.05, 0.03), 0.008, rx(0.4))
    [bolt((x + s * (w / 2 - 0.035), y + k * (h / 2 - 0.035), out), AFT, 0.011) for s in (-1, 1) for k in (-1, 1)]
    if wiper: [bar('gear', [(x + q, y + 0.06, out + 0.012), (x + q + 0.13, y - 0.045, out + 0.01)], 0.012, 0.005) for q in (-0.75, 0.1, 0.6)]
def cab():
    a, b, y0, y1 = DOOR
    for s in (-1, 1):
        with side(s):
            with frame(CP):
                v0, v1 = (y0 - 1.14) / 2.36 * CL, (y1 - 1.14) / 2.36 * CL
                if not hi():   # (the levels' sides are sheets: a plate's edges would lie in the end walls' own plane)
                    tri([(*p, 0) for p in ((-CZ[1], 0), (-b, 0), (-b, v0), (-b, v1), (-b, CL), (-CZ[1], CL))], [tuple(range(6))], AFT, 'paint'); tri([(*p, 0) for p in ((-a, 0), (-CZ[0], 0), (-CZ[0], CL), (-a, CL), (-a, v1), (-a, v0))], [tuple(range(6))], AFT, 'paint'); tri([(*p, 0) for p in ((-b, v1), (-a, v1), (-a, CL), (-b, CL))], [(0, 1, 2, 3)], AFT, 'paint'); tri([(*p, 0) for p in ((-b, 0), (-a, 0), (-a, v0), (-b, v0))], [(0, 1, 2, 3)], AFT, 'paint')
                else: prism('paint', [(-CZ[1], 0), (-b, 0), (-b, v1), (-a, v1), (-a, 0), (-CZ[0], 0), (-CZ[0], CL), (-CZ[1], CL)], 'z', -0.05, 0.0, 0.004); prism('paint', [(-b, 0), (-a, 0), (-a, v0), (-b, v0)], 'z', -0.05, 0.0, 0.0) if hi() else None
                with own(), stand(): plate(-5.5, -4.35, 0.3, 1.32, 0.014, 0.04)   # (its number's plate: a place of its own on the sheet, or the left one's would read backwards)
                slit(-4.92, 1.80, 1.16); box('paint', (-3.61, v1 + 0.05, 0.03), (1.0, 0.05, 0.1), 0.008)   # (the rain strip over the doorway)
                if hi():
                    prism('slat', [(-b - 0.045, v0 - 0.02), (-a + 0.045, v0 - 0.02), (-a + 0.045, v1 + 0.045), (-b - 0.045, v1 + 0.045)], 'z', 0.0, 0.014, 0.003, holes=[rect(-b, -a, v0, v1)]); [bolt((u, v, 0.014), AFT, 0.009, 'gear') for u in (-b - 0.024, -a + 0.024) for v in np.linspace(v0 + 0.05, v1, 9)]
                    for u in (-5.72, -2.5): [bolt((u, v, 0), AFT, 0.013) for v in np.linspace(0.08, CL - 0.08, 13)]
                    [bolt((u, v, 0), AFT, 0.013) for u in np.linspace(-5.55, -4.2, 7) for v in (0.08, CL - 0.08)]; weld([(-5.8, 0.0, 0.0), (-b, 0.0, 0.0)], 0.009); weld([(-5.8, CL, 0.0), (-2.4, CL, 0.0)], 0.01)
                    edge_bolts(-5.44, -4.41, 0.36, 1.26, 0.25, 0.011, 0.014)
                    for u in (-b - 0.12, -a + 0.12): handle((u, 0.42, 0.0), (u, 1.75, 0.0), AFT, 0.075, 0.014)
            top = [[(x, y, z) for x, y in CAB[1:]] for z in CZ]; skin('paint', top, (0, 2.4, 4.1), 0.01)
            for z, n in zip(CZ, (FWD, AFT)): z += n[2] * 0.012 if hi() else 0.0; tri([*[(x, y, z) for x, y in CAB], (0, 1.14, z)], [tuple(range(5))], n, 'paint'); strap('paint', [(x, y, z - n[2] * 0.006) for x, y in CAB], [(0.2, 1, 0)] * 2 + [(0.6, 1, 0), UP], [(-0.006, -0.03), (0.006, -0.03), (0.006, 0.004), (-0.006, 0.004)], caps=False) if hi() else None   # (the end walls' plates, lapped over the sides)
            if not hi(): tri([(x, 1.14, z) for x, z in ((1.445, CZ[0]), (1.5, CZ[0]), (1.5, CZ[1]), (1.445, CZ[1]))], [(0, 1, 2, 3)], DOWN, 'dark')   # (its side stands 5 cm out over the deck's edge: seen from below)
            # the doorway's recess, a steel door at its back
            c = 0.40; w0, w1 = (wallx(y) - (0.04 if hi() else 0.0) for y in (y0, y1)); tri([(c, y0, a), (c, y0, b), (c, y1, b), (c, y1, a)], [(0, 1, 2, 3)], OUT, 'paint'); tri([(c, y0, a), (w0, y0, a), (w0, y0, b), (c, y0, b)], [(0, 1, 2, 3)], UP, 'gear'); tri([(c, y1, a), (w1, y1, a), (w1, y1, b), (c, y1, b)], [(0, 1, 2, 3)], DOWN, 'paint')
            for z, n in ((a, AFT), (b, FWD)): tri([(c, y0, z), (w0, y0, z), (w1, y1, z), (c, y1, z)], [(0, 1, 2, 3)], n, 'paint')
            with frame(lay((c, 0, 3.61), (0, 0, -1), UP)):
                plate(-0.31, 0.31, 1.4, 3.02, 0.03, 0.09, 0.0, 'paint', 0.006)
                if hi():
                    ring('steel', (0.0, 2.2, 0.1), AFT, 0.13, 0.013, 48, 12); [rod('steel', (0, 2.2, 0.1), (math.cos(q) * 0.13, 2.2 + math.sin(q) * 0.13, 0.1), 0.009, 10) for q in (0.5, 2.6, 4.7)]; cyl('gear', (0, 2.2, 0.03), (0, 2.2, 0.11), 0.03, None, 20); [hinge((0.31, h - 0.1, 0.03), (0.31, h + 0.1, 0.03), AFT, 0.018, 5) for h in (1.7, 2.7)]
                    plate(-0.12, 0.12, 2.62, 2.78, 0.012, 0.03, 0.03); box('dark', (0, 2.7, 0.043), (0.16, 0.02, 0.003), 0.0); [bar('gear', [(-0.2, h, 0.045), (0.24, h, 0.045)], 0.035, 0.014) for h in (1.75, 2.65)]
                    for i in range(11):
                        for k in range(7): pass
            if hi(): [box('gear', (0.52 + i * 0.105, y0 + 0.002, 3.28 + k * 0.11 + (i % 2) * 0.05), (0.05, 0.004, 0.012), 0.0015, ry(0.8 if i % 2 else -0.8)) for i in range(9) for k in range(7)]   # (the floor's tread)
            for y in (0.58, 0.9): box('gear', (1.56, y, 3.61), (0.14, 0.028, 0.56), 0.006); [box('gear', (1.545, y + 0.04, 3.61 + k * 0.27), (0.11, 0.1, 0.012), 0.003) for k in (-1, 1)] if hi() else None   # its two steps
            with frame(lay((0, 0, CZ[1]), OUT, UP)): slit(0.68, 2.95, 0.62)
            lamp((0.9, 1.55, CZ[1] - 0.05), AFT); box('paint', (0.9, 1.415, CZ[1] + 0.06), (0.16, 0.05, 0.14), 0.008)
            if hi(): [bolt((x, y, CZ[1] + 0.012), AFT, 0.013) for x, y in [(1.41 - 0.18 * q, 1.25 + 2.1 * q) for q in np.linspace(0, 1, 11)] + [(q, 1.24) for q in np.linspace(0.42, 1.25, 5)]]; [bolt((x, y, CZ[0] - 0.012), FWD, 0.013) for x, y in [(1.4 - 0.18 * q, 1.3 + 2.1 * q) for q in np.linspace(0, 1, 11)]]
    with frame(lay((0, 0, CZ[0]), IN, UP)): slit(0, 3.29, 2.24, 0.24, 0.08, True)
    # the ladder up its back, between the slits
    if kit.Q in (None, 0):
        for s in (-1, 1): tube('gear', [(s * 0.2, 1.3, 5.8), (s * 0.2, 1.3, 5.9), (s * 0.2, 3.82, 5.9), (s * 0.2, 3.82, 5.5), (s * 0.2, 3.66, 5.5)], 0.016, 0.06, 12)
        for i in range(8): rod('gear', (-0.2, 1.5 + i * 0.28, 5.9), (0.2, 1.5 + i * 0.28, 5.9), 0.012, 10 if hi() else 3)
    # the roof: the cupola and its hatch, a ventilator, the horns
    with frame(at((0, 3.665, 4.5)) @ Y_):
        lathe_as('paint', [(0.56, -0.03), (0.56, 0.02), (0.5, 0.03), (0.465, 0.27), (0.43, 0.3), (0, 0.32)] if hi() else L([(0.55, -0.02), (0.5, 0.03), (0.465, 0.27), (0, 0.32)], [(0.5, 0), (0.465, 0.27), (0, 0.32)], [(0.5, 0), (0.45, 0.31), (0, 0.32)]), None, 8, math.pi / 8)
        lathe('paint', [(0.37, 0.29), (0.37, 0.345), (0.33, 0.37), (0.15, 0.395), (0, 0.4)] if hi() else [(0.37, 0.3), (0.37, 0.35), (0, 0.4)], None, 56)
        for k in range(8):
            a = k / 8 * math.tau; M = rz(a) @ at((0.444, 0, 0.155)) @ ry(-0.14)
            with frame(M): box('gear', (0.022, 0, 0), (0.05, 0.25, 0.12), 0.008); (box('glass', (0.049, 0, 0.004), (0.003, 0.19, 0.055), 0.0), box('gear', (0.05, 0, 0.055), (0.05, 0.26, 0.008), 0.002)) if hi() else None
        if hi(): hinge((-0.14, -0.385, 0.35), (0.14, -0.385, 0.35), AFT, 0.024, 7); handle((-0.09, 0.2, 0.39), (0.09, 0.2, 0.39), AFT, 0.05, 0.01); [bolt((math.cos(q) * 0.535, math.sin(q) * 0.535, 0.02), AFT, 0.011) for q in np.linspace(0, math.tau, 25)[:-1]]
    with frame(at((-0.72, 3.63, 5.2)) @ Y_): lathe('paint', [(0.13, -0.02), (0.12, 0.09), (0.19, 0.1), (0.2, 0.14), (0.12, 0.18), (0, 0.19)], None, 40)
    for x, l in ((0.62, 0.42), (0.78, 0.34)):
        lathe('gear', [(0.0, -0.02), (0.035, -0.02), (0.035, 0.05), (0.018, 0.06), (0.024, l * 0.6), (0.045, l * 0.9), (0.075, l), (0.068, l), (0.03, l * 0.8), (0, l * 0.7)] if hi() else [(0, -0.02), (0.035, -0.02), (0.02, l * 0.6), (0.075, l), (0, l * 0.75)], along((x, 3.77, 2.95), FWD), 28); box('gear', (x, 3.7, 2.86), (0.03, 0.1, 0.05), 0.004)
    if hi():
        for s in (-1, 1): handle((s * 0.95, 3.64, 3.3), (s * 0.95, 3.64, 4.1), UP, 0.07, 0.012); [bolt((s * x, 3.66 - x * 0.03, z), UP, 0.011) for x in (1.1,) for z in np.linspace(2.5, 5.7, 14)]
def loco_marks():
    if not hi(): return
    with own():
        for s in (-1, 1):
            text('stencil', '02', lay((s * wallx(2.05), 2.12, 4.92), (0, 0, -s), (-0.085 * s, 1, 0)), 0.52, 0.0155)
        with frame(GL): text('stencil', '02', at((0.0, 1.41, 0.008)), 0.24, 0.0012)
def loco():
    underframe('l'); ends('l'); casemate(); roof(); cab(); loco_marks()
    cyl('gear', (0, 0.62, -2.2), (0, 0.62, 2.2), 0.3, None, 40, 0.03)   # the fuel tank between the bogies

# ---- the wagon ----------------------------------------------------------------------------------------------------------------------------------------
PORTS = (-1.5, 1.0, 3.5)
def walls():
    for s in (-1, 1):
        with side(s):
            if not hi():
                box('paint', (1.375, 1.575, 0), (0.25, 0.85, 12.0))
                with own(), stand(), frame(lay((1.482, 1.56, -2.97), (0, 0, -1), UP)): plate(-0.96, 0.96, -0.36, 0.36, 0.022)   # (its number's)
            else:
                box('paint', (1.366, 1.575, 0), (0.232, 0.85, 11.98), 0.006)
                for k in range(6):   # plates bolted on outside, ribs inside
                    z = -4.95 + k * 1.98
                    with frame(lay((1.482, 1.56, z), (0, 0, -1), UP)): plate(-0.96, 0.96, -0.36, 0.36, 0.018, 0.03); edge_bolts(-0.9, 0.9, -0.3, 0.3, 0.3, 0.014, 0.018)
                for k in range(13): z = -5.7 + k * 0.95; box('paint', (1.236, 1.56, z), (0.03, 0.8, 0.055), 0.004); [bolt((1.221, y, z), IN, 0.009) for y in (1.25, 1.55, 1.85)]
                weld([(1.252, 1.165, -5.7), (1.252, 1.165, 5.7)], 0.009); tube('gear', [(1.232, 1.93, -5.6), (1.232, 1.93, 5.6)], 0.012, 0.02, 10)
                for z in (-0.3, 2.2): box('gear', (1.21, 1.72, z), (0.08, 0.22, 0.16), 0.012); lathe('rubber', [(0.03, 0), (0.03, 0.012), (0, 0.014)], along((1.17, 1.77, z), IN), 20)
            box('paint', (1.375, 2.02, 0), (0.33, 0.06, 12.04), 0.018, seg=3)
            for z in PORTS:
                with frame(lay((1.5, 1.8, z), (0, 0, -1), UP)):
                    box('paint', (0, 0, 0.018), (0.74, 0.2, 0.045), 0.01)
                    if hi(): box('dark', (0, -0.015, 0.0415), (0.56, 0.07, 0.003), 0.0); box('paint', (0, 0.055, 0.06), (0.64, 0.012, 0.07), 0.004, rx(0.5)); hinge((-0.3, 0.075, 0.045), (0.3, 0.075, 0.045), AFT, 0.012, 9); [bolt((u, v, 0.04), AFT, 0.01) for u in (-0.34, 0.34) for v in (-0.07, 0.07)]
                if hi(): box('dark', (1.249, 1.785, z), (0.003, 0.07, 0.56), 0.0); [box('gear', (1.238, 1.785 + k * 0.052, z), (0.018, 0.016, 0.72), 0.003) for k in (-1, 1)]; box('gear', (1.236, 1.785, z + 0.31), (0.01, 0.088, 0.16), 0.002); handle((1.231, 1.785, z + 0.27), (1.231, 1.785, z + 0.35), IN, 0.03, 0.006, 'gear', False)
            rungs(1.5, (-0.25, 4.62), (0.62, 0.95, 1.3, 1.62))
    for e in (-1, 1):
        with frame(at((0, 0, 0)) if e > 0 else ry(math.pi)):
            if not hi(): box('paint', (0, 1.575, 5.875), (2.5, 0.85, 0.25))
            else:
                box('paint', (0, 1.575, 5.866), (2.5, 0.85, 0.232), 0.006)
                with frame(lay((0, 1.56, 5.982), OUT, UP)): plate(-1.42, 1.42, -0.36, 0.36, 0.018, 0.03); edge_bolts(-1.36, 1.36, -0.3, 0.3, 0.32, 0.014, 0.018)
                for x in (-0.8, 0, 0.8): box('paint', (x, 1.56, 5.736), (0.055, 0.8, 0.03), 0.004)
            box('paint', (0, 2.02, 5.875), (2.44, 0.06, 0.33), 0.018, seg=3)
            for x in (-0.35, 0.35): tube('gear', [(x, 1.2, 5.98), (x, 1.2, 6.06), (x, 1.92, 6.06), (x, 1.92, 5.98)], 0.013, 0.03, 10) if kit.Q in (None, 0) else None
            for y in (1.28, 1.5, 1.72): rod('gear', (-0.35, y, 6.06), (0.35, y, 6.06), 0.013, 10 if hi() else 3) if kit.Q in (None, 0) else None
    for x in (-0.95, 0.95): lamp((x, 1.75, -5.97), FWD, 0.095)
def deck():
    if not hi(): box('wood', (0, 1.105, 0), (2.5, 0.1, 11.5))
    else:
        n = 46; w = 11.5 / n; box('gear', (0, 1.115, 0), (2.5, 0.05, 11.5), 0.0)
        for i in range(n): z = -5.75 + (i + 0.5) * w; box('wood', (0, 1.14 + R.uniform(-0.002, 0.001), z), (2.496, 0.03, w - 0.011), 0.004, rz(R.uniform(-0.0006, 0.0006))); [screw((x + R.uniform(-0.006, 0.006), 1.1555, z), UP, 0.011, 'steel') for x in (-1.12, -0.4, 0.4, 1.12)]
        for x in (-1.0, 1.0):
            for z in (-0.6, 1.6, 3.4): lathe('steel', [(0.06, 0.0), (0.058, 0.006), (0.04, 0.007), (0, 0.004)], along((x, 1.155, z), UP), 28); ring('steel', (x, 1.166, z), UP, 0.034, 0.007, 28, 8)
def barbette():
    with frame(at((0, 1.15, -3.2)) @ Y_):
        lathe('paint', [(1.06, -0.01), (1.06, 0.018), (1.0, 0.024), (0.925, 1.17), (0.985, 1.18), (0.99, 1.19), (0.99, 1.235), (0.98, 1.245), (0.88, 1.25)] if hi() else L([(1.03, 0), (0.925, 1.17), (0.985, 1.185), (0.985, 1.245), (0.8, 1.25)], [(1.02, 0), (0.925, 1.17), (0.985, 1.24), (0.84, 1.25), (0.84, 1.31)], [(1.02, 0), (0.95, 1.25), (0.0, 1.25)]), None, 96)
        lathe('steel', [(0.88, 1.24), (0.88, 1.282), (0.8, 1.284), (0.8, 1.2)] if hi() else [(0.87, 1.24), (0.87, 1.284), (0.7, 1.284)], None, 96) if kit.Q in (None, 0) else None
        if hi():
            [bolt((math.cos(a) * 0.945, math.sin(a) * 0.945, 1.247), AFT, 0.014) for a in np.linspace(0, math.tau, 37)[:-1]]; [bolt((math.cos(a) * 1.033, math.sin(a) * 1.033, 0.018), AFT, 0.012) for a in np.linspace(0, math.tau, 37)[:-1]]
            for k in range(12): a = (k + 0.5) / 12 * math.tau; prism('paint', [(0.955, 0.02), (1.05, 0.02), (0.935, 0.3)], 'z', -0.007, 0.007, 0.002, M=rz(a) @ rx(math.pi / 2)); weld([(math.cos(a) * (0.998 - 0.0655 * h), math.sin(a) * (0.998 - 0.0655 * h), h) for h in (0.32, 1.16)], 0.008)
    for a in (-0.62, 0.62):   # the ready rounds' lockers let into its back
        with frame(at((0, 1.15, -3.2)) @ ry(a) @ lay((0, 0.56, 0.955), OUT, (0, 1, -0.0655))):
            box('paint', (0, 0, 0.02), (0.46, 0.62, 0.07), 0.012)
            if hi(): hinge((-0.2, 0.29, 0.056), (0.2, 0.29, 0.056), AFT, 0.014, 7); [latch((x, -0.25, 0.055), AFT, DOWN, 1.3) for x in (-0.13, 0.13)]; swage([(-0.16, 0.05, 0.055), (0.16, 0.05, 0.055)], 0.04, 0.007, up=AFT); swage([(-0.16, 0.14, 0.055), (0.16, 0.14, 0.055)], 0.04, 0.007, up=AFT); text('stencil', '30 MM', at((0, -0.08, 0.0555)), 0.075, 0.0006)
def ringmount():
    c = Vector(RINGAT); ring('steel', c, UP, RINGR, 0.033, 72, 14)
    if kit.Q == 2: return
    for k in range(3):
        a = 0.5 + k * math.tau / 3; d = Vector((math.sin(a), 0, math.cos(a))); top, foot = c + d * (RINGR + 0.005), Vector((d.x * 0.76, 1.155, c.z + d.z * 0.76)); tube('gear', [top, foot], 0.028, 0.0, 14)
        lathe('gear', [(0.085, 0), (0.085, 0.012), (0.04, 0.016), (0.03, 0.05)], along(foot, UP), 28); [bolt(foot + Vector((math.cos(q) * 0.066, 0.012, math.sin(q) * 0.066)), UP, 0.009, 'gear') for q in (0.3, 1.87, 3.44, 5.01)] if hi() else None
    for k in (0, 1):   # a brace from leg to leg, open on the side he steps in by
        a = 0.5 + k * math.tau / 3; sweep('gear', [c + Vector((math.sin(a + q) * 0.688, -0.52, math.cos(a + q) * 0.688)) for q in np.linspace(0, math.tau / 3, L(9, 5, 3) if not hi() else 25)], circ(0.0165, 12))
def lockers():
    """what stands along the walls: ready-use lockers behind the barbette, crates and cans by the machine gun, an extinguisher"""
    for s in (-1, 1):
        box('paint', (s * 1.125, 1.4, -1.62), (0.25, 0.49, 0.92), 0.014)
        if hi():
            with frame(lay((s * 1.0, 1.4, -1.62), (0, 0, s), UP)): plate(-0.43, 0.43, -0.21, 0.21, 0.01, 0.03); [latch((u, 0.16, 0.01), AFT, UP, 1.2) for u in (-0.25, 0.25)]; handle((-0.07, -0.02, 0.01), (0.07, -0.02, 0.01), AFT, 0.045, 0.008); text('stencil', 'AMMUNITION', at((0, -0.12, 0.0105)), 0.075, 0.0006)
        for k, (x, z) in enumerate(((0.6, 5.62), (0.82, 5.63), (1.05, 5.6))): ammo(at((s * x, 1.155, z)) @ ry(math.pi / 2 + (0.06, -0.04, 0.1)[k]))
    for k, (y, z, a) in enumerate(((1.155, 2.05, 0.02), (1.155, 2.98, -0.03), (1.385, 2.4, 0.05))):   # wooden crates
        with frame(at((1.1, y, z)) @ ry(a)):
            if not hi(): box('wood', (0, 0.115, 0), (0.27, 0.23, 0.82)); continue
            for q in (0.055, 0.17): [box('wood', (x, q, 0), (0.016, 0.105, 0.80), 0.003) for x in (-0.122, 0.122)]; [box('wood', (0, q, x), (0.23, 0.105, 0.016), 0.003) for x in (-0.392, 0.392)]
            [box('wood', (x, 0.222, 0), (0.084, 0.014, 0.81), 0.003) for x in (-0.088, 0, 0.088)]; [box('wood', (0, 0.234, x), (0.26, 0.014, 0.05), 0.003) for x in (-0.28, 0.28)]; [box('wood', (x * 0.133, 0.115, z_), (0.012, 0.22, 0.05), 0.003) for x in (-1, 1) for z_ in (-0.28, 0.28)]
            [rope('strap', [(x * 0.0, 0.16, x * 0.4), (0.05, 0.14, x * 0.43), (0.05, 0.08, x * 0.43), (0, 0.06, x * 0.4)], 0.007, 0.02) for x in (-1, 1)]; text('stencil', '30 MM  60 RDS', lay((-0.1315, 0.115, 0), (0, 0, 1), UP), 0.05, 0.0006)
    with frame(at((-1.17, 1.3, 3.9)) @ Y_): lathe('red', [(0.0, 0.0), (0.062, 0.0), (0.068, 0.01), (0.068, 0.36), (0.05, 0.405), (0.022, 0.42), (0.022, 0.45), (0, 0.45)], None, 32); box('gear', (0.0, 0.02, 0.47), (0.03, 0.12, 0.03), 0.004) if hi() else None; ring('gear', (0, 0, 0.1), AFT, 0.071, 0.005, 36, 6) if hi() else None
def wagon_marks():
    if not hi(): return
    with own():
        for s in (-1, 1): text('stencil', '02', lay((s * 1.5005, 1.52, -3.0), (0, 0, -s), UP), 0.4, 0.0008)
def wagon():
    underframe('w'); ends('w'); deck(); walls(); barbette(); ringmount(); lockers(); wagon_marks()
    for x in (-0.55, 0.55): cyl('gear', (x, 0.67, -1.4), (x, 0.67, 1.4), 0.21, None, 36, 0.03)   # the brakes' air tanks

# ---- what they run on ---------------------------------------------------------------------------------------------------------------------------------
def bogie():
    """its middle on the rails' level: two cast side frames, the bolster on its springs, axle boxes, brake blocks"""
    for s in (-1, 1):
        with side(s):
            O = [(-1.36, 0.42), (-1.36, 0.62), (-1.22, 0.74), (-0.4, 0.8), (0.4, 0.8), (1.22, 0.74), (1.36, 0.62), (1.36, 0.42), (1.08, 0.40), (0.98, 0.5), (0.5, 0.36), (0.34, 0.2), (-0.34, 0.2), (-0.5, 0.36), (-0.98, 0.5), (-1.08, 0.40)]
            H = [[(-0.30, 0.3), (0.30, 0.3), (0.30, 0.66), (-0.30, 0.66)], [(0.42, 0.66), (0.42, 0.46), (0.86, 0.62)], [(-0.86, 0.62), (-0.42, 0.46), (-0.42, 0.66)]]; prism('gear', O, 'x', 1.0, 1.1, 0.014, 3, holes=H)
            for z in AXLES:   # the axle boxes and their lids
                box('gear', (1.07, WHEEL, z), (0.2, 0.26, 0.26), 0.02); lathe('gear', [(0.105, 0), (0.105, 0.03), (0.085, 0.045), (0, 0.05)], along((1.17, WHEEL, z), OUT), 36); [bolt((1.2, WHEEL + math.sin(q) * 0.082, z + math.cos(q) * 0.082), OUT, 0.012, 'gear') for q in (0.5, 1.55, 2.6, 3.65, 4.7, 5.75)] if hi() else None
            if hi():
                for z in (-0.17, 0.0, 0.17): sweep('steel', [Vector((1.05 + math.cos(q) * 0.055, 0.31 + q / math.tau * 0.048, z + math.sin(q) * 0.055)) for q in np.linspace(0, math.tau * 5.6, 90)], circ(0.0125, 8))
                box('gear', (1.05, 0.62, 0), (0.17, 0.07, 0.56), 0.012); [rivet((1.1, y, z), OUT, 0.013, 'gear') for y, z in ((0.7, -0.6), (0.7, 0.6), (0.56, -1.2), (0.56, 1.2), (0.26, -0.24), (0.26, 0.24))]
            for z in AXLES:
                for d in (-1, 1) if kit.Q in (None, 0) else (): e = z + d * (WHEEL + 0.045); box('gear', (0.75, 0.44, e), (0.11, 0.3, 0.05), 0.012, rx(-d * 0.06)); box('gear', (0.89, 0.53, e), (0.26, 0.06, 0.04), 0.008); bar('gear', [(0.75, 0.58, e + d * 0.03), (0.75, 0.82, e + d * 0.03)], 0.05, 0.02, up=AFT) if hi() else None
    box('gear', (0, 0.62, 0), (2.06, 0.2, 0.42), 0.02); lathe('gear', [(0.26, 0.70), (0.26, 0.86), (0, 0.86)], Y_, 40)
    for z in (-1.28, 1.28): box('gear', (0, 0.52, z), (2.06, 0.1, 0.08), 0.012)
def axle():
    """a pair of wheels on their axle, turning about X"""
    prof = [(0.0, -0.06), (0.1, -0.06), (0.1, -0.05), (0.13, -0.04), (0.33, -0.012), (0.345, -0.055), (0.42, -0.06), (0.423, 0.05), (0.432, 0.055), (0.448, 0.066), (0.448, 0.082), (0.43, 0.09), (0.345, 0.088), (0.33, 0.022), (0.13, 0.03), (0.105, 0.1), (0.075, 0.1)]
    for s in (-1, 1):
        with side(s):
            M = along((0.75, 0, 0), IN)
            lathe('steel', prof if hi() else L([(0, -0.05), (0.33, -0.015), (0.345, -0.058), (0.42, -0.06), (0.425, 0.055), (0.448, 0.085), (0.345, 0.088), (0.075, 0.04)], [(0, -0.03), (0.34, -0.03), (0.42, -0.06), (0.44, 0.085), (0.075, 0.06)], [(0, -0.06), (0.42, -0.06), (0.43, 0.085), (0, 0.085)]), M, 72 if hi() else L(28, 16, 8))
            for k in range(6): a = k / 6 * math.tau; lathe('dark', [(0.052, -0.024 - 0.006), (0, -0.024 - 0.0062)], along((0.75 + 0.0, math.sin(a) * 0.225, math.cos(a) * 0.225), OUT) if False else M @ at((math.cos(a) * 0.225, math.sin(a) * 0.225, 0)), 24) if hi() else None
            for k in range(6): a = k / 6 * math.tau; ring('steel', (0.75 + 0.029, math.sin(a) * 0.225, math.cos(a) * 0.225), OUT, 0.053, 0.007, 28, 8) if hi() else None
            [bolt((0.81, math.sin(q) * 0.07, math.cos(q) * 0.07), OUT, 0.011, 'gear') for q in (0, 1.57, 3.14, 4.71)] if hi() else None
    cyl('gear', (-0.72, 0, 0), (0.72, 0, 0), 0.075, None, 32); cyl('gear', (-1.0, 0, 0), (1.0, 0, 0), 0.055, None, 24)
def chain(a, b, sag, r=0.008, l=0.052):
    """a safety chain hanging from a to b"""
    a, b = Vector(a), Vector(b); P = [a.lerp(b, t) - Vector((0, 4 * sag * t * (1 - t), 0)) for t in np.linspace(0, 1, 40 if hi() else 7)]
    if not hi(): tube('gear', P, 0.014, 0.0); return
    P = resample(P, l * 0.72)
    for i in range(len(P) - 1):
        d = (P[i + 1] - P[i]).normalized(); x = d.cross(Vector((0, 1, 0.01))).normalized(); y = d.cross(x); x = x if i % 2 else y; c = (P[i] + P[i + 1]) / 2; h = l * 0.3
        sweep('gear', [c + d * (math.copysign(l * 0.26, math.cos(q)) + math.cos(q) * h * 0.75) + x * math.sin(q) * h * 0.72 for q in np.linspace(0, math.tau, 19)[:-1]], circ(r, 8), True)
def link():
    """the coupling: a drawbar between two cars' hooks, a chain and a hose either side of it"""
    if kit.Q == 2: box('gear', (0, 0, 0.75), (0.12, 0.12, 1.5)); return
    cyl('gear', (0, 0, 0.3), (0, 0, 1.2), 0.045, None, 28, 0.008); lathe('steel', [(0.0, -0.13), (0.07, -0.13), (0.075, -0.12), (0.075, 0.12), (0.07, 0.13), (0.0, 0.13)], at((0, 0, 0.75)), 6 if hi() else 24)
    for e in (0.0, 1.5):
        q = 1 if e < 1 else -1
        for x in (-0.055, 0.055): box('gear', (x, 0.0, e + q * 0.27), (0.024, 0.13, 0.26), 0.01)
        cyl('steel', (-0.095, 0, e + q * 0.23), (0.095, 0, e + q * 0.23), 0.026, None, 20)
    for s in (-1, 1):
        with side(s):
            chain((0.24, 0.02, -0.01), (0.24, 0.02, 1.51), 0.2); [shackle((0.24, 0.05, z), DOWN, 0.05, 0.008, 0.06) for z in (0.03, 1.47)] if hi() else None
            tube('rubber', [(0.60, -0.04, 0.0), (0.60, -0.05, 0.18), (0.62, -0.36, 0.55), (0.62, -0.36, 0.95), (0.60, -0.05, 1.32), (0.60, -0.04, 1.5)], 0.027, 0.2, 16)
            for z in (0.0, 1.5): cyl('gear', (0.60, -0.04, z), (0.60, -0.04, z + (0.08 if z < 1 else -0.08)), 0.04, None, 24)
            if hi(): lathe('steel', [(0.0, -0.05), (0.04, -0.05), (0.044, -0.04), (0.044, 0.04), (0.04, 0.05), (0.0, 0.05)], at((0.62, -0.36, 0.75)), 24)

# ---- the guns -------------------------------------------------------------------------------------------------------------------------------------------
def mount():
    """what turns with the 30 mm but doesn't tip: the turntable, its brackets, the shield, the gunner's step behind it"""
    with frame(Y_):
        lathe('paint', [(0.84, -0.3), (0.84, -0.262), (0.83, -0.252), (0.4, -0.235), (0.36, -0.2), (0, -0.2)] if hi() else L([(0.84, -0.3), (0.84, -0.255), (0.36, -0.2), (0, -0.2)], [(0.84, -0.3), (0.84, -0.25), (0, -0.21)], [(0.84, -0.3), (0.84, -0.25), (0, -0.21)]), None, 88)
        if hi(): [bolt((math.cos(a) * 0.78, math.sin(a) * 0.78, -0.251), AFT, 0.012) for a in np.linspace(0, math.tau, 29)[:-1]]
    for s in (-1, 1):
        with side(s):
            prism('paint', [(-0.32, -0.25), (0.36, -0.25), (0.15, 0.09), (0.06, 0.125), (-0.06, 0.125), (-0.12, 0.09)], 'x', 0.215, 0.255, 0.006)
            lathe('steel', [(0.0, 0.05), (0.05, 0.05), (0.055, 0.045), (0.055, 0.0)], along((0.255, 0, 0), OUT), 32); lathe('paint', [(0.1, 0), (0.1, 0.022), (0.092, 0.03), (0.055, 0.03)], along((0.255, 0, 0), OUT), 36) if hi() else None
            if hi(): prism('paint', [(-0.2, -0.245), (0.24, -0.245), (0.06, -0.08), (-0.05, -0.08)], 'x', 0.255, 0.27, 0.003); [bolt((0.27, -0.215, z), OUT, 0.011) for z in (-0.15, -0.05, 0.05, 0.15)]; box('paint', (0.3, -0.225, -0.02), (0.1, 0.02, 0.5), 0.005)
            with stand():   # the shield: a front, a wing, a cheek
                F = lay((0, 0, -0.66), IN, UP); W = lay((0.80, 0, -0.34), (-0.34, 0, -0.32), UP); C = lay((0.80, 0, 0), FWD, UP); wl = math.hypot(0.34, 0.32); t = -0.032
                prism('paint', [(-0.46, -0.34), (0, -0.34), (0, -0.12), (-0.13, -0.12), (-0.13, 0.50), (0, 0.50), (0, 0.68), (-0.46, 0.68)], 'z', t, 0, 0.004, M=F); prism('paint', rect(0, wl, -0.34, 0.68), 'z', t, 0, 0.004, M=W)
                prism('paint', [(-0.42, -0.02), (-0.26, -0.3), (0.34, -0.34), (0.34, 0.68), (0.06, 0.68), (-0.42, 0.36)], 'z', t, 0, 0.004, M=C)
                K = np.linspace(-0.235, 1.03, 14 if hi() else L(6, 4, 3)); prism('paint', [(-0.632, -0.15), (-0.632, 0.522)] + [(-math.cos(q) * 0.608, math.sin(q) * 0.608) for q in K[::-1]], 'x', 0.17, 0.185, 0.002)   # (the slot's side walls back to the curved plate that goes with the gun)
            with frame(W): slit(wl / 2, 0.3, 0.36, 0.17, 0.045)
            if hi():
                with frame(F): [bolt((-0.42, v, 0), AFT, 0.011) for v in np.linspace(-0.28, 0.62, 7)]; [bolt((u, v, 0), AFT, 0.011) for u in (-0.32, -0.21) for v in (-0.28, 0.62)]; plate(-0.2, -0.145, -0.1, 0.48, 0.012, 0.01)
                with frame(C): [bolt((u, v, 0), AFT, 0.011) for u, v in ((0.3, -0.28), (0.3, 0.05), (0.3, 0.6), (0.1, 0.6), (-0.1, -0.24), (-0.36, 0.3), (-0.33, 0.02))]; plate(-0.1, 0.22, -0.16, 0.4, 0.012, 0.03); edge_bolts(-0.07, 0.19, -0.13, 0.37, 0.26, 0.009, 0.012)
                weld([(0.46, -0.34, -0.66), (0.46, 0.68, -0.66)], 0.009); weld([(0.80, -0.34, -0.34), (0.80, 0.68, -0.34)], 0.009); bar('gear', [(0.7, -0.24, -0.1), (0.79, 0.1, -0.06)], 0.05, 0.02); handle((0.8, 0.14, 0.18), (0.8, 0.14, 0.32), OUT, 0.05, 0.009)
            # the arms down to the step, the rail behind its gunner
            if kit.Q == 2: solid('gear', (0.38, -0.28, 0.86), (0.06, 0.06, 0.5)); solid('gear', (0.38, -0.82, 1.08), (0.06, 1.08, 0.06))
            tube('gear', [(0.38, -0.262, 0.62), (0.38, -0.262, 1.08), (0.38, -1.3, 1.08)], 0.026, 0.09, 14); tube('gear', [(0.40, -1.31, 1.16), (0.40, -0.50, 1.16), (0.38, -0.42, 1.47), (0.0, -0.42, 1.47)], 0.0185, 0.1, 12)   # (its posts up inside the wagon's wall, back only over it: they'd gone through it with the gun laid to the side)
            if hi(): cyl('gear', (0.33, -1.555, 1.2), (0.39, -1.555, 1.2), 0.04, None, 24); cyl('gear', (0.33, -1.555, 1.31), (0.39, -1.555, 1.31), 0.04, None, 24); box('gear', (0.36, -1.5, 1.25), (0.05, 0.05, 0.24), 0.008)
    with stand(): prism('paint', [(-0.632, 0.522), (-0.3, 0.522), (-0.3, 0.537), (-0.632, 0.537)], 'x', -0.185, 0.185, 0.002)
    with stand(): prism('paint', [(-0.46, -0.66), (0.46, -0.66), (0.80, -0.34), (0.80, -0.06), (-0.80, -0.06), (-0.80, -0.34)], 'y', 0.68, 0.71, 0.006)
    box('gear', (0, -1.315, 1.2075), (0.84, 0.03, 0.355), 0.006); box('gear', (0, -1.42, 1.2075), (0.80, 0.19, 0.315), 0.01)   # (its corners go round inside the wall's outer face, 1.5 m off the gun)
    lathe('rubber', [(0, -0.3), (0.032, -0.3), (0.04, -0.28), (0.04, 0.28), (0.032, 0.3), (0, 0.3)], along((0, -0.42, 1.47), OUT), 24) if kit.Q in (None, 0) else None   # (its pad)
    if hi():
        [box('gear', (-0.36 + i * 0.09, -1.2985, 1.08 + k * 0.075 + (i % 2) * 0.03), (0.045, 0.005, 0.011), 0.0015, ry(0.8 if i % 2 else -0.8)) for i in range(9) for k in range(4)]
        for x, z in ((-0.42, 0.34), (0.42, 0.34)): ring('steel', (x, 0.0, z + 0.06), AFT, 0.105, 0.0095, 44, 10); [rod('steel', (x, 0, z + 0.06), (x + math.cos(q) * 0.105, math.sin(q) * 0.105, z + 0.06), 0.006, 8) for q in (0.3, 2.4, 4.5)]; cyl('gear', (x, 0, z - 0.08), (x, 0, z + 0.07), 0.018, None, 16); cyl('rubber', (x + 0.09, 0.05, z + 0.06), (x + 0.09, 0.05, z + 0.14), 0.013, None, 14); box('gear', (x * 0.86, 0, z - 0.1), (0.16, 0.12, 0.1), 0.012)
def gun():
    """the 30 mm about its trunnions: cradle, breech, belt box, grips, its sight on the left"""
    a = 0.05
    if hi():
        lathe('gear', [(0.0, 0.0), (0.1, 0.0), (0.1, 0.2), (0.09, 0.215), (0.09, 0.62), (0.098, 0.63), (0.098, 0.69), (0.062, 0.7), (0.059, 1.7), (0.053, 2.42), (0.057, 2.43), (0.057, 2.46), (0.075, 2.47), (0.082, 2.49), (0.082, 2.72), (0.075, 2.74), (0.032, 2.74), (0.03, 2.6), (0, 2.6)], along((0, a, -0.31), FWD), 56)
        for k in range(8): b = k / 8 * math.tau; [box('dark', (math.cos(b) * 0.081, a + math.sin(b) * 0.081, z), (0.006, 0.026, 0.07), 0.002, rz(b)) for z in (-2.84, -2.96)]
        sweep('steel', [Vector((math.cos(q) * 0.105, a + math.sin(q) * 0.105, -0.55 - q / math.tau * 0.03)) for q in np.linspace(0, math.tau * 11, 200)], circ(0.0095, 8))
    else: lathe('gear', [(0.1, 0), (0.1, 0.69), (0.06, 0.72), (0.054, 2.44), (0.08, 2.48), (0.08, 2.74), (0, 2.74)], along((0, a, -0.31), FWD), 40)
    # the inner shield that fills the slot at any angle
    A = [q for q in np.linspace(-0.80, 1.16, 30 if hi() else L(9, 6, 4))]
    with stand(): prism('paint', [(-math.cos(q) * 0.602, math.sin(q) * 0.602) for q in A] + [(-math.cos(q) * 0.575, math.sin(q) * 0.575) for q in A[::-1]], 'x', -0.165, 0.165, 0.003)
    box('paint', (0, a - 0.01, -0.1), (0.32, 0.27, 0.82), 0.02); box('gear', (0, a, 0.42), (0.24, 0.25, 0.46), 0.016); box('gear', (0, a + 0.135, 0.36), (0.18, 0.05, 0.36), 0.012)
    box('gear', (0.19, -0.05, 0.08), (0.12, 0.1, 0.26), 0.008); box('paint', (0.33, -0.02, 0.08), (0.24, 0.34, 0.42), 0.016); box('paint', (0.33, 0.16, 0.08), (0.255, 0.025, 0.435), 0.006)   # the belt's box on its right
    if hi():
        for i in range(9): box('gear', (0.205 - i * 0.0, 0.16 - i * 0.0, -0.08 + i * 0.036), (0.13, 0.05, 0.026), 0.006, rz(-0.35))
        [latch((0.452, 0.12, z), OUT, DOWN, 1.1) for z in (-0.04, 0.2)]; text('stencil', '30 MM', lay((0.4505, -0.05, 0.08), FWD, UP), 0.07, 0.0006); [bolt((0.16, y, z), OUT, 0.011) for y in (-0.04, 0.12) for z in (-0.42, -0.3, 0.24)]; [bolt((-0.16, y, z), IN, 0.011) for y in (-0.04, 0.12) for z in (-0.42, -0.14, 0.0, 0.24)]
        cyl('steel', (-0.12, a + 0.03, 0.5), (-0.23, a + 0.03, 0.5), 0.013, None, 16); lathe('rubber', [(0, 0), (0.024, 0.0), (0.028, 0.02), (0.02, 0.05), (0, 0.055)], along((-0.23, a + 0.03, 0.5), IN), 20); box('dark', (-0.121, a + 0.03, 0.4), (0.003, 0.02, 0.24), 0.0); bar('gear', [(-0.13, -0.05, 0.1), (-0.2, -0.16, 0.12), (-0.21, -0.2, 0.12)], 0.12, 0.012)
    # the grips
    for s in (-1, 1):
        with side(s):
            bar('gear', [(0.13, -0.05, 0.5), (0.16, -0.05, 0.56), (0.16, -0.05, 0.71)], 0.03, 0.03, 0.03); lathe('rubber', [(0.0, 0), (0.017, 0.0), (0.021, 0.012), (0.019, 0.04), (0.022, 0.07), (0.02, 0.11), (0.024, 0.135), (0.018, 0.15), (0, 0.152)] if hi() else [(0.02, 0), (0.022, 0.15)], along((0.22, -0.05, 0.722), AFT), 26)
            if hi(): [ring('rubber', (0.22, -0.05, 0.745 + i * 0.011), AFT, 0.0205, 0.0018, 26, 6) for i in range(10)]; bar('steel', [(0.13, -0.05, 0.74), (0.13, 0.0, 0.76), (0.15, 0.03, 0.8)], 0.02, 0.006)
    box('gear', (0, -0.05, 0.71), (0.47, 0.034, 0.03), 0.008)
    with frame(at((-0.27, 0.23, 0.05))):   # the sight
        box('gear', (0, 0, 0), (0.1, 0.12, 0.34), 0.014); box('gear', (0.08, -0.08, 0.02), (0.13, 0.06, 0.17), 0.008); lathe('rubber', [(0.03, 0), (0.03, 0.03), (0.042, 0.075), (0.036, 0.077), (0.024, 0.04)] if hi() else [(0.03, 0), (0.04, 0.075), (0, 0.06)], along((0, 0.01, 0.17), AFT), 28)
        if hi(): lathe('glass', [(0.026, 0.035), (0, 0.038)], along((0, 0.01, 0.17), AFT), 24); box('glass', (0, 0.01, -0.171), (0.07, 0.07, 0.003), 0.0); box('gear', (0, 0.055, -0.2), (0.094, 0.008, 0.07), 0.002); [screw((-0.05, y, z), IN, 0.006) for y in (-0.04, 0.04) for z in (-0.13, 0.13)]
def pintle():
    """the machine gun's carriage on its ring, turning with it: rollers over and under the ring, a post to its trunnion"""
    if kit.Q: solid('gear', (0, -0.13, 0), (0.12, 0.27, 0.14)); return   # (as a box it would be left out there, and the gun hang in the air)
    box('gear', (0, -0.18, 0), (0.17, 0.028, 0.15), 0.006); box('gear', (0, -0.282, 0), (0.17, 0.022, 0.15), 0.006)
    for x in (-0.074, 0.074): box('gear', (x, -0.23, 0.062), (0.022, 0.1, 0.022), 0.003); box('gear', (x, -0.23, -0.062), (0.022, 0.1, 0.022), 0.003)
    lathe('gear', [(0.05, -0.17), (0.034, -0.15), (0.03, -0.1), (0.036, -0.09), (0.036, -0.075), (0, -0.075)], Y_, 28)
    for x in (-0.05, 0.05): prism('gear', [(-0.035, -0.09), (0.035, -0.09), (0.028, 0.012), (0.0, 0.028), (-0.028, 0.012)], 'x', x - 0.009, x + 0.009, 0.002)
    cyl('steel', (-0.075, 0, 0), (0.075, 0, 0), 0.011, None, 16)
    if hi(): [bolt((x, -0.166, z), UP, 0.009, 'gear') for x in (-0.06, 0.06) for z in (-0.05, 0.05)]; cyl('gear', (0.03, -0.12, 0), (0.1, -0.12, 0), 0.01, None, 14); lathe('rubber', [(0, 0), (0.016, 0), (0.018, 0.03), (0, 0.034)], along((0.1, -0.12, 0), OUT), 18)
def mg():
    """the jeep's heavy machine gun, set forward in a cradle so its gunner has room inside the ring"""
    with frame(at((0, 0, -0.17))): jeep.gun()
    box('gear', (0, -0.055, -0.06), (0.076, 0.03, 0.34), 0.006); [box('gear', (x, -0.03, 0.0), (0.012, 0.075, 0.08), 0.003) for x in (-0.037, 0.037)]

MAKE = dict(loco=loco, wagon=wagon, bogie=bogie, axle=axle, mount=mount, gun=gun, pintle=pintle, mg=mg, link=link)
def parts():
    for n, make in MAKE.items():
        with joint(n): make()
def build(): parts(); return kit.finish()
def paints(P):
    """paint.py's materials, with the exhaust's scorched steel; the cars stand clear of the mud"""
    if hasattr(P, 'rail'): return
    P.rail = base_ = P.surface; P.LIFT.update(loco=0.5, wagon=0.5, bogie=0.15, axle=0.5, mount=3.0, gun=3.0, pintle=2.6, mg=2.6, link=1.0)
    def surface(t, n):
        if n == 'burnt': f = t.noise(7, 5, 0.65); g = t.noise(40, 4, 0.7); return t.mix(t.step(f, 0.35, 0.7), (0.112, 0.085, 0.07), (0.05, 0.044, 0.04)), 0.0, t.add(0.5, t.mul(g, 0.3)), 0.6, t.mul(g, 0.3)
        if n == 'slat': f = t.noise(24, 5, 0.6); return P.weather(t, t.mix(f, (0.036, 0.037, 0.033), (0.064, 0.063, 0.055)), None, 0.62, 0.1, 0.0, wear=0.3)
        return base_(t, n)
    P.surface = surface
def dress(P, give=None): paints(P); P.dress(give)
def assemble(by, B, aim=(0.5, 0.2)):
    """for a picture: the locomotive, the wagon coupled ahead of it (its front away from it, as they run)"""
    import bpy
    def put_(j, M, first):
        for o in by.get(j, ()):
            c = o if first else o.copy()
            if not first: bpy.context.scene.collection.objects.link(c)
            c.matrix_world = B @ M @ B.inverted()
    W = at((0, 0, 13.5)) @ ry(math.pi)   # (its rear to the locomotive's)
    put_('loco', Matrix.Identity(4), True); put_('wagon', W, True); n = 0
    for X in (Matrix.Identity(4), W):
        for z in BOGIES:
            put_('bogie', X @ at((0, 0, z)), n == 0)
            for a in AXLES: put_('axle', X @ at((0, WHEEL, z + a)) @ rx(n * 0.7 + a), n == 0); n += 1
    T = W @ at(GUN) @ ry(aim[0]); put_('mount', T, True); put_('gun', T @ rx(aim[1]), True); put_('link', W @ at(LINK), True)
    m = -0.9; Q_ = W @ at((-math.sin(m) * RINGR, 2.35, 4.6 - math.cos(m) * RINGR)) @ ry(m); put_('pintle', Q_, True); put_('mg', Q_ @ rx(0.12), True)

if __name__ == '__main__':
    from air import save
    save(build)
