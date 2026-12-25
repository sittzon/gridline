"""The Vael's light reconnaissance 4x4 at full detail: the original the game's team 0 jeep is baked from, as tank.py is its
tank's. The design is build_jeep's in build_models.py: an open tub with its doors cut down, flat front wings, a flat bonnet
behind a slotted grille, a fold-down windscreen, a bull bar and winch, a roll cage with the machine gun on an arm at its hoop,
jerry cans and the spare wheel on the tailgate. The wheels, the steering wheel, the gun's pivot and the seats are the game's
(writeJeepMesh in public/js/models.js, VDEF[1] in shared/vehicles.js).
What both makes share (jeepb.py is the Kessar's) is here: the wheel, the axles and springs, the steering wheel, the seats."""
import math, sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *
from air import L, lay, rod, tri, rrect, copies, turnbuckle, ring_pts
import kit

LIT, MAIN = {'lamp': 'lamps', 'redlens': 'tail', 'glass': 'glass'}, 'body'
DENS = {'dark': 0.25, 'wheel': 1.1, 'swheel': 0.9, 'gun': 1.15}
SETTLE = (0.03, 0.05, 0.16)   # how far a lighter part may be pushed at each level to touch what it hangs from (low.py)
UP, FWD, OUT, AFT = (0, 1, 0), (0, 0, -1), (1, 0, 0), (0, 0, 1)
MG, WHEEL = (0, 2.3, 0.25), (-0.45, 1.55, -0.45)   # JEEP_MG and JEEP_WHEEL in public/js/models.js
JOINTS = {'body': (0, 0, 0), 'swheel': WHEEL, 'gun': MG}
WHEELS, SPARE, CAMO = [(s * 0.98, 0.43, z) for z in (-1.38, 1.35) for s in (-1, 1)], (0, 1.45, 2.22), 'vael'
W, T, YS, YB, YF, ZF, ZT, FA, RA, AR = 0.9, 0.04, 0.66, 1.42, 0.85, -0.95, 2.1, -1.38, 1.35, 0.57   # half width, sheet, sill, belt, floor, firewall, tail, axles, arch

def lens(mat, c, s, b, upto=2):
    """a small square glass, lit in the game: too small and thin for box() at the lighter levels, where it's five faces reaching back to what carries it"""
    if hi(): box(mat, c, s, b); return
    if kit.Q > upto: return
    (x, y, z), (w, h, d) = c, (e / 2 for e in s); f = 1 if z > 0 else -1; o, k = z + f * d, z - f * (d + (0.014 if kit.Q else 0.0))
    P = [(x - w * f, y - h, o), (x + w * f, y - h, o), (x + w * f, y + h, o), (x - w * f, y + h, o)]; P += [(a, e, k) for a, e, _ in P]
    kit.put(mat, P, [(0, 1, 2, 3)] + [(4 + i, 4 + (i + 1) % 4, (i + 1) % 4, i) for i in range(1 if kit.Q else 0, 4)])   # (from below: up close alone)

def arc(cz, cy, r, a0, a1, n): return [(cz + r * math.cos(math.radians(a0 + (a1 - a0) * i / n)), cy + r * math.sin(math.radians(a0 + (a1 - a0) * i / n))) for i in range(n + 1)]
def round_poly(P, r, k=5):
    """an outline with its corners rounded (r: one radius, or one for each)"""
    r = [r] * len(P) if isinstance(r, (int, float)) else r; out = []
    for i, p in enumerate(P):
        a, b, c = Vector(P[i - 1]), Vector(p), Vector(P[(i + 1) % len(P)]); u, v = (a - b), (c - b); e = min(r[i], u.length * 0.45, v.length * 0.45)
        if e < 1e-4: out.append(tuple(b)); continue
        s, t = b + u.normalized() * e, b + v.normalized() * e; out += [tuple(s.lerp(b, x).lerp(b.lerp(t, x), x)) for x in [j / k for j in range(k + 1)]]
    return out
def swage(pts, w=0.034, h=0.007, mat='paint', up=OUT):
    """a pressed line standing off a sheet, its ends run out"""
    if hi(): sweep(mat, resample(pts, 0.03), [(math.cos(math.pi * i / 8) * w / 2, math.sin(math.pi * i / 8) * h) for i in range(9)] + [(-w / 2, -0.004), (w / 2, -0.004)], up=up)
def plate_bolts(P, n, r=0.0085, mat='paint'): [bolt(p, n, r, mat) for p in P]

# ---- the wheel: a bias-ply tyre with chevron lugs on a two-piece bolted rim; 0.86 across, 0.3 wide, its axle along x ------------
def wheel():
    M = ry(math.pi / 2)
    if not hi():
        n = L(28, 16, 10)
        kit.lathe_as('rubber', L([(0.232, -0.1), (0.262, -0.128), (0.35, -0.142), (0.404, -0.132), (0.426, -0.1), (0.43, 0.0), (0.426, 0.1), (0.404, 0.132), (0.35, 0.142), (0.262, 0.128), (0.232, 0.1)], [(0.232, -0.12), (0.36, -0.142), (0.428, -0.09), (0.428, 0.09), (0.36, 0.142), (0.232, 0.12)], [(0, -0.12), (0.428, -0.12), (0.428, 0.12), (0, 0.1)]), M, n)
        if kit.Q < 2: kit.lathe_as('paint', L([(0.24, 0.112), (0.224, 0.106), (0.212, 0.05), (0.15, 0.038), (0.112, 0.062), (0.06, 0.07), (0.056, 0.112), (0, 0.118)], [(0.24, 0.112), (0.212, 0.05), (0.1, 0.06), (0.05, 0.11), (0, 0.115)]), M, L(24, 12)); kit.lathe_as('gear', [(0.001, -0.04), (0.2, -0.04), (0.24, -0.112)], M, L(16, 8))
        return
    lathe('rubber', [(0.226, -0.098), (0.228, -0.112), (0.236, -0.1185), (0.25, -0.121), (0.262, -0.128), (0.3, -0.139), (0.34, -0.1425), (0.372, -0.1405), (0.396, -0.133), (0.406, -0.122), (0.411, -0.1), (0.4135, -0.05), (0.414, 0), (0.4135, 0.05), (0.411, 0.1), (0.406, 0.122), (0.396, 0.133), (0.372, 0.1405), (0.34, 0.1425), (0.3, 0.139), (0.262, 0.128), (0.25, 0.121), (0.236, 0.1185), (0.228, 0.112), (0.226, 0.098)], M, 120)
    with frame(M):
        for s in (-1, 1):   # the lugs: slanted bars from near the middle out over the shoulder, one side a half pitch behind the other
            def lug():
                P = [(0.012, 0.0), (0.05, 0.006), (0.1, 0.016), (0.128, 0.02), (0.139, 0.0215)]; v = []
                for z, off in P:   # (z across the tread, off: how far round it has gone)
                    top = 0.4305 if z < 0.105 else 0.4305 - (z - 0.105) * 0.42; base = 0.405 if z < 0.12 else 0.376; hw = 0.0165 if z < 0.105 else 0.0145
                    v += [(math.cos((off * 2.6 + e * (hw + (0.004 if r == base else 0))) / 0.43) * r, math.sin((off * 2.6 + e * (hw + (0.004 if r == base else 0))) / 0.43) * r, z) for e, r in ((-1, base), (-1, top), (1, top), (1, base))]
                bm = bmesh.new(); vs = [bm.verts.new(p) for p in v]; m = len(P)
                for i in range(m - 1): [bm.faces.new([vs[i * 4 + j], vs[i * 4 + (j + 1) % 4], vs[i * 4 + 4 + (j + 1) % 4], vs[i * 4 + 4 + j]]) for j in range(4)]
                bm.faces.new(vs[:4]); bm.faces.new(vs[-4:]); bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
                bmesh.ops.bevel(bm, geom=[e for e in bm.edges if e.calc_face_angle(0) > 0.6], offset=0.0022, segments=2, profile=0.5, affect='EDGES', clamp_overlap=True); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); put_bm('m', bm)
            for i in range(34): stamp('lug', lug, (Matrix.Identity(4) if s > 0 else rx(math.pi)) @ rz((i + (0.5 if s < 0 else 0)) / 34 * math.tau), {'m': 'rubber'})
        for s in (-1, 1):   # the sidewall: a scuff rib, lettering cut from the same rubber, the valve's side bare
            X = Matrix.Identity(4) if s > 0 else rx(math.pi); lathe('rubber', [(0.366, 0.139), (0.364, 0.1445), (0.358, 0.1455), (0.352, 0.1445), (0.35, 0.141)], X, 120); lathe('rubber', [(0.276, 0.13), (0.274, 0.1345), (0.268, 0.1335), (0.266, 0.127)], X, 96)
            for k, word in enumerate(('7.50 - 20', 'MILITARY', '8 PLY')):
                for i, c in enumerate(word): a = k / 3 * math.tau + (i - len(word) / 2) * 0.085; text('rubber', c, X @ rz(-a) @ at((0, 0.318, 0.1418)) @ rx(-0.09), 0.034, 0.0022)
        # the rim: a rolled edge, the well, the dished disc with its hand holes, the ring of bolts that hold the halves together
        lathe('paint', [(0.232, 0.108), (0.24, 0.1155), (0.247, 0.1225), (0.2445, 0.1275), (0.237, 0.1265), (0.23, 0.1185), (0.222, 0.107), (0.217, 0.08), (0.214, 0.048), (0.206, 0.0385), (0.186, 0.036), (0.166, 0.0345), (0.15, 0.0365), (0.136, 0.046), (0.124, 0.0585), (0.114, 0.0625), (0.086, 0.0635), (0.0, 0.0635)], None, 96)
        lathe('gear', [(0.247, -0.1225), (0.24, -0.1155), (0.224, -0.105), (0.216, -0.06), (0.212, -0.03), (0.15, -0.026), (0.0, -0.026)][::-1], rx(0), 72)
        for i in range(12): a = (i + 0.5) / 12 * math.tau; bolt((math.cos(a) * 0.196, math.sin(a) * 0.196, 0.0365), (0, 0, 1), 0.0072, 'gear')
        for i in range(6):   # hand holes: a rolled lip round a dark slot
            a = i / 6 * math.tau; X = rz(a) @ at((0.158, 0, 0.0352)) @ Matrix.Diagonal((0.62, 1, 1, 1)); lathe('paint', [(0.0262, -0.003), (0.0262, 0.0022), (0.0235, 0.0042), (0.0205, 0.0015), (0.02, -0.004)], X, 28); lathe('dark', [(0.0205, 0.0008), (0, 0.0008)], X, 20)
        for i in range(6):   # the nuts on their studs, on conical seats
            a = (i + 0.5) / 6 * math.tau; p = (math.cos(a) * 0.094, math.sin(a) * 0.094, 0.0625); lathe('gear', [(0.021, 0), (0.0195, 0.005), (0.0155, 0.007)], at(p), 20); lathe('gear', [(0.0145, 0.004), (0.0145, 0.0185), (0.0125, 0.0215), (0.0075, 0.0215)], at(p, rz(a)), 6); lathe('steel', [(0.0075, 0.018), (0.0075, 0.0275), (0.0055, 0.029), (0, 0.029)], at(p), 14)
        # the hub: the driving flange, its cap screws, the free-wheel lock turned by hand
        lathe('paint', [(0.071, 0.06), (0.071, 0.078), (0.068, 0.0815), (0.058, 0.082), (0.056, 0.086), (0.0545, 0.112), (0.051, 0.1165), (0.0, 0.1165)], None, 48)
        for i in range(8): a = i / 8 * math.tau; bolt((math.cos(a) * 0.0635, math.sin(a) * 0.0635, 0.081), (0, 0, 1), 0.0048, 'gear', False)
        lathe('gear', [(0.041, 0.1155), (0.041, 0.121), (0.038, 0.1235), (0.022, 0.1235), (0.02, 0.121), (0, 0.121)], None, 36); box('gear', (0, 0, 0.126), (0.052, 0.013, 0.01), 0.003)
        tube('rubber', [(0.213, 0.0, 0.05), (0.206, 0.0, 0.07), (0.212, 0.0, 0.098)], 0.0042, 0.01, 10); cyl('steel', (0.212, 0, 0.096), (0.2135, 0, 0.106), 0.0034, None, 12, 0.0006)   # the valve

MARKS = [(1.36, 1.6, 1.035, 1.215), (0.16, 0.4, 0.895, 1.075), (-0.86, -0.7, 0.884, 0.916), (1.9, 2.02, 1.018, 1.052)]   # what's written on the sides (marks(), z and y): the left number stands elsewhere than the right one
# ---- the tub ---------------------------------------------------------------------------------------------------------------------------
def tub():
    zc = (ZF + ZT) / 2
    with stand(): box('paint', (0, YF - 0.035, zc), (2 * W - 0.02, 0.07, ZT - ZF), 0.006)
    for i in range(9): swage([(-0.55, YF - 0.001, -0.75 + i * 0.16), (0.55, YF - 0.001, -0.75 + i * 0.16)], 0.05, 0.008, up=UP)
    for i in range(6): swage([(-0.62, YF - 0.001, 0.95 + i * 0.19), (0.62, YF - 0.001, 0.95 + i * 0.19)], 0.06, 0.009, up=UP)
    prism('paint', round_poly([(-0.13, YF - 0.01), (0.13, YF - 0.01), (0.1, YF + 0.12), (-0.1, YF + 0.12)], [0, 0, 0.03, 0.03]), 'z', -0.9, 0.6, 0.004)   # over the gearbox
    if hi():
        for s in (-1, 1): [screw((s * 0.16, YF + 0.001, z), UP, 0.007) for z in (-0.8, -0.5, -0.2, 0.1, 0.4)]
        for x, z, w, l in ((-0.45, -0.52, 0.4, 0.34), (0.45, -0.52, 0.4, 0.34)):   # rubber mats, ribbed
            box('rubber', (x, YF + 0.006, z), (w, 0.012, l), 0.004); [box('rubber', (x, YF + 0.0135, z + (i - 5) * 0.029), (w - 0.03, 0.005, 0.012), 0.002) for i in range(11)]
    hole = [(0.52, YB), (0.4, 1.1), (-0.5, 1.1), (-0.62, YB)]
    for s in (-1, 1):
        with side(s):
            out = [(ZF, YS), (RA - 0.52, YS)] + arc(RA, 0.43, AR, 156, 24, 20 if hi() else L(6, 4, 3)) + [(RA + 0.52, YS), (ZT, YS), (ZT, YB)] + (round_poly([(0.7, YB)] + hole + [(-0.8, YB)], [0, 0.03, 0.09, 0.09, 0.03, 0])[1:-1] if hi() else hole) + [(ZF, YB)]
            with stand(): prism('paint', out, 'x', W - T, W, 0.004, marks=L(MARKS, MARKS[:2], ()) if not hi() else ())
            # the arch: a flare riveted on, its edge rolled
            a, b = AR + 0.001, AR + 0.017
            with stand(1): prism('paint', arc(RA, 0.43, b, 160, 20, 28 if hi() else L(8, 5, 3)) + arc(RA, 0.43, a, 160, 20, 28 if hi() else L(8, 5, 3))[::-1], 'x', W - 0.01, W + 0.106, 0.0035)
            if hi():
                sweep('paint', [(W + 0.106, y, z) for z, y in arc(RA, 0.43, AR + 0.008, 160, 20, 44)], circ(0.0125, 12))
                prism('paint', arc(RA, 0.43, AR + 0.062, 158, 22, 28) + arc(RA, 0.43, AR + 0.01, 158, 22, 28)[::-1], 'x', W - 0.004, W + 0.0042, 0.0016)
                for z, y in arc(RA, 0.43, AR + 0.044, 155, 25, 15): rivet((W + 0.0042, y, z), OUT, 0.0072)
                sweep('rubber', [(W + 0.0035, y, z) for z, y in arc(RA, 0.43, AR + 0.0635, 159, 21, 40)], circ(0.004, 8))
            box('paint', (0.69, 0.985, RA), (0.4, 0.3, 1.16), 0.018)   # the wheel's housing in the bed
            if hi(): [swage([(0.4915, 0.9, RA + dz), (0.4915, 1.09, RA + dz)], 0.04, 0.006, up=(-1, 0, 0)) for dz in (-0.42, -0.21, 0, 0.21, 0.42)]
            # pressed lines, the capping along the top, the door's sill
            swage([(W, 1.255, 0.6), (W, 1.255, 1.96)]); swage([(W, 0.79, -0.82), (W, 0.79, 0.72)]); swage([(W, 1.3, -0.9), (W, 1.3, -0.64)], 0.03)
            for z0, z1 in ((0.53, 2.085), (-0.945, -0.63)):
                prism('paint', round_poly([(-0.034, -0.03), (0.034, -0.03), (0.034, 0.018), (-0.034, 0.018)], [0, 0, 0.012, 0.012]), 'z', z0, z1, 0.003, M=at((W - T / 2, YB + 0.008, 0)))
                if hi(): [screw((W - T / 2, YB + 0.026, z), UP, 0.0075) for z in [z0 + 0.05 + i * (z1 - z0 - 0.1) / max(1, round((z1 - z0) / 0.2)) for i in range(max(1, round((z1 - z0) / 0.2)) + 1)]]
            box('paint', (W - T / 2, 1.108, -0.05), (T + 0.03, 0.028, 0.84), 0.008); box('rubber', (W - T / 2, 1.1235, -0.05), (0.036, 0.006, 0.76), 0.002)
            # the strap across the doorway: webbing on two hooks, a buckle to draw it up
            sag = [(W - 0.012, 1.325 - 0.035 * (1 - (t * 2 - 1) ** 2), -0.6 + 1.1 * t) for t in [i / 16 for i in range(17)]]
            with stand(0): bar('strap', sag, 0.005, 0.045, 0, up=UP)
            if hi():
                for z in (-0.61, 0.51): ring('gear', (W - 0.004, 1.327, z), OUT, 0.02, 0.0036, 24, 8); box('gear', (W + 0.004, 1.327, z), (0.01, 0.05, 0.03), 0.003); bolt((W + 0.008, 1.343, z), OUT, 0.005, 'gear', False)
                q = sag[11]; box('gear', (q[0] + 0.004, q[1], q[2]), (0.006, 0.056, 0.044), 0.0018); bar('strap', [(q[0] + 0.007, q[1], q[2] + 0.02), (q[0] + 0.012, q[1] - 0.03, q[2] + 0.026), (q[0] + 0.008, q[1] - 0.12, q[2] + 0.03)], 0.0035, 0.04, 0.02, up=AFT)
                for z in (0.65, 1.255, 1.55, 1.84):   # cleats for the canvas's rope (none where the team's stripe goes, z 0.7 to 1.2)
                    box('gear', (W + 0.003, 1.36, z), (0.006, 0.05, 0.03), 0.002); tube('gear', [(W - 0.004, 1.352, z - 0.028), (W + 0.022, 1.352, z - 0.024), (W + 0.022, 1.352, z + 0.024), (W - 0.004, 1.352, z + 0.028)], 0.0042, 0.012, 10); [rivet((W + 0.006, y, z), OUT, 0.004, 'gear') for y in (1.342, 1.378)]
            # the step along the sill on its two brackets, checkered
            box('gear', (0.985, 0.68, -0.05), (0.15, 0.036, 1.5), 0.008)
            for z in (-0.6, 0.5): prism('gear', [(0.4, 0.6), (0.9, 0.6), (1.04, 0.652), (1.04, 0.664), (0.4, 0.664)], 'z', z - 0.02, z + 0.02, 0.003)
            if hi():
                for i in range(48):
                    for j in range(4): box('gear', (0.93 + j * 0.036, 0.6985, -0.77 + i * 0.0307), (0.024, 0.003, 0.006), 0.0012, ry(0.75 if (i + j) % 2 else -0.75))
                [bolt((x, 0.698, z), UP, 0.0085, 'gear') for z in (-0.6, 0.5) for x in (0.95, 1.02)]

def wings():
    """the flat front wings: the top over the wheel, its nose turned down, a stiffened edge, the marker lamp on it"""
    for s in (-1, 1):
        with side(s):
            P = [(ZF + 0.02, 1.03), (-1.84, 1.03), (-2.1, 0.8), (-2.094, 0.79), (-1.835, 1.018), (ZF + 0.02, 1.018)] if hi() else [(ZF + 0.02, 1.03), (-1.84, 1.03), (-2.1, 0.8), (-2.07, 0.77), (-1.82, 0.99), (ZF + 0.02, 0.99)]
            prism('paint', round_poly(P, [0, 0.09, 0.004, 0.004, 0.08, 0]) if hi() else P, 'x', 0.62, 1.024, 0.002)
            if hi():
                E = fillet([(1.026, 1.02, ZF + 0.03), (1.026, 1.02, -1.838), (1.026, 0.795, -2.095)], 0.09, 8); sweep('paint', E, circ(0.0105, 12))   # its edge rolled over a wire
                sweep('paint', [(0.64, 0.788, -2.098), (1.02, 0.788, -2.098)], circ(0.0095, 12))
                for x in (0.74, 0.9): swage([(x, 1.0295, -1.78), (x, 1.0295, -1.0)], 0.03, 0.006, up=UP)
                [bolt((0.655, 1.031, z), UP, 0.0075) for z in (-1.75, -1.5, -1.25, -1.02)]
                # an anti-slip panel where the crew climb in
                prism('rubber', rrect(0.2, 0.36, 0.02, 0.82, -1.36), 'y', 1.0305, 1.0375, 0.001); [box('rubber', (0.82, 1.0375, -1.36 + (i - 6) * 0.026), (0.176, 0.004, 0.012), 0.0015) for i in range(13)]
            prism('paint', [(ZF + 0.018, 1.022), (ZF + 0.018, YS), (ZF - 0.02, YS), (ZF - 0.02, 1.022)], 'x', 0.625, 1.018, 0.004)
            with stand(0): prism('rubber', [(0.7, 0.665), (1.015, 0.665), (1.01, 0.47), (0.71, 0.47)], 'z', ZF - 0.012, ZF - 0.005, 0.002)   # the mud flap, clamped under it
            if hi():
                [swage([(x, 0.72, ZF - 0.0195), (x, 0.97, ZF - 0.0195)], 0.04, 0.006, up=FWD) for x in (0.72, 0.82, 0.92)]
                box('gear', (0.857, 0.672, ZF - 0.014), (0.3, 0.026, 0.005), 0.0015); [bolt((x, 0.672, ZF - 0.0165), FWD, 0.005, 'gear') for x in (0.74, 0.857, 0.975)]
            # marker lamp: a cast body, a hooded lens
            box('paint', (0.83, 1.052, -1.745), (0.1, 0.054, 0.075), 0.012, None, None, 3); lens('lamp', (0.83, 1.054, -1.7845), (0.07, 0.03, 0.01), 0.003, 0)
            if hi(): prism('paint', [(0.79, 1.073), (0.87, 1.073), (0.87, 1.079), (0.79, 1.079)], 'z', -1.806, -1.76, 0.0015); [screw((0.83 + e * 0.043, 1.054, -1.783), FWD, 0.004) for e in (-1, 1)]; tube('rubber', [(0.83, 1.05, -1.71), (0.83, 1.034, -1.69), (0.7, 1.034, -1.67), (0.64, 1.03, -1.67)], 0.0042, 0.02, 8)

# ---- the front: bonnet, grille, lamps ----------------------------------------------------------------------------------------------------------------
def top(z): return 1.3 + (z + 2.17) / 1.22 * 0.12
def half(z): return 0.63 + (z + 2.17) / 1.22 * 0.11
def edge(z): return 1.078 + (top(z) - 1.3) * 0.5   # its lid's lower edge
def bonnet():
    def sec(z, d=0.0):
        w, yt = half(z) - d, top(z) - d; k = 7 if hi() else L(3, 2, 1)
        r = [(w - 0.075 * (1 - math.sin(t)), yt - 0.075 * (1 - math.cos(t))) for t in [(1 - i / k) * math.pi / 2 for i in range(k + 1)]]   # a quarter round, from the side up to the top
        return r
    def shut(z, d=0.0): R_ = sec(z, d); return [(half(z) - d, edge(z))] + R_ + [(-x, y) for x, y in R_[::-1]] + [(-half(z) + d, edge(z))]
    loft('paint', [(z, [(half(z) - 0.012, 0.72)] + [(x, y) for x, y in sec(z, 0.012)] + [(-x, y) for x, y in sec(z, 0.012)[::-1]] + [(-half(z) + 0.012, 0.72)]) for z in (-2.17, ZF)], 0.0)
    # its lid: a sheet laid over that, shut down on rubber along the sides
    zs = [-2.168, -2.16] + [-2.1 + i * 0.1 for i in range(12)] + [-0.975, -0.967] if hi() else L([-2.168, -0.967], [-2.168, -0.967], [-2.168, -0.967])
    v, f = [], []
    for i, z in enumerate(zs): e = 0.004 if hi() and i in (0, len(zs) - 1) else 0.0; v += [(x, y, z) for x, y in shut(z, e)]
    m = len(shut(zs[0])); f = [(i * m + j, i * m + j + 1, (i + 1) * m + j + 1, (i + 1) * m + j) for i in range(len(zs) - 1) for j in range(m - 1)]; mid = f[(len(zs) - 2) // 2 * (m - 1) + m // 2 - 1]; a, b, c = (Vector(v[k]) for k in mid[:3])
    put('paint', v, f if (b - a).cross(c - a).y > 0 else [q[::-1] for q in f])
    tilt = rx(-math.atan2(0.12, 1.22))
    if hi():
        for s in (-1, 1):
            with side(s):
                sweep('paint', [(half(z) + 0.0005, edge(z), z) for z in (-2.166, -1.56, -0.969)], circ(0.006, 10))
                prism('paint', rrect(0.44, 0.98, 0.05), 'y', -0.012, 0.0085, 0.005, 3, M=at((0.32, top(-1.57), -1.57), tilt))   # a raised panel each side of the hinge
                for i in range(8):   # louvres down its side
                    z = -1.98 + i * 0.105; M = at((half(z) - 0.0005, edge(z) + 0.088, z), ry(-0.09)); prism('paint', round_poly([(-0.036, -0.068), (0.036, -0.068), (0.036, 0.068), (-0.036, 0.068)], 0.012), 'x', -0.004, 0.003, 0.002, M=M)
                    with frame(M): box('paint', (0.011, 0, 0.004), (0.02, 0.112, 0.05), 0.006, ry(-0.38), None, 3); box('dark', (0.006, 0, 0.031), (0.012, 0.1, 0.004), 0.0)
                for z, y in ((-1.08, edge(-1.08) - 0.004), (-2.075, edge(-2.075) - 0.004)):   # the catches: a rubber-sprung toggle on a riveted plate
                    x = half(z); box('gear', (x + 0.003, y - 0.033, z), (0.006, 0.056, 0.044), 0.002); [rivet((x + 0.006, y - 0.033 + e * 0.02, z), OUT, 0.0045, 'gear') for e in (-1, 1)]
                    tube('gear', [(x + 0.008, y - 0.045, z - 0.013), (x + 0.016, y + 0.02, z - 0.013), (x + 0.016, y + 0.02, z + 0.013), (x + 0.008, y - 0.045, z + 0.013)], 0.0034, 0.006, 8); box('gear', (x + 0.007, y + 0.018, z), (0.014, 0.018, 0.04), 0.003); box('gear', (x + 0.0115, y - 0.03, z), (0.008, 0.05, 0.02), 0.002, rz(0.08))
        hinge((0, top(-2.15) + 0.004, -2.15), (0, top(-0.985) + 0.004, -0.985), UP, 0.0075, 21); [screw((e * 0.035, top(z) + 0.0005, z), (0, 1, 0.1), 0.0055) for e in (-1, 1) for z in [-2.1 + i * 0.135 for i in range(9)]]
        for x in (-0.32, 0.32): handle((x - 0.06, top(-2.09) + 0.001, -2.09), (x + 0.06, top(-2.09) + 0.001, -2.09), UP, 0.032, 0.006, 'gear')
        for e in (-0.5, 0.5): lathe('rubber', [(0.019, 0), (0.017, 0.016), (0.009, 0.021), (0, 0.021)], along((e, top(-1.02), -1.02), UP), 18)   # what the screen lies on, folded down
def grille():
    y0, y1, z = 0.72, 1.32, -2.215; slot = lambda x: rrect(0.046, 0.4, 0.0225, x, 1.0, 6); lamp = lambda x: [(x + math.cos(i / 40 * math.tau) * 0.108, 1.08 + math.sin(i / 40 * math.tau) * 0.108) for i in range(40)]
    prism('paint', rrect(1.3, y1 - y0, 0.05, 0, (y0 + y1) / 2, 6 if hi() else L(2, 1, 1)), 'z', z, z + 0.05, 0.007, 3, [slot(-0.27 + i * 0.09) for i in range(7)] + [lamp(e * 0.47) for e in (-1, 1)])
    if hi():
        box('dark', (0, 1.0, z + 0.046), (0.7, 0.44, 0.004), 0.0)
        for i in range(7): sweep('paint', [(x, y, z + 0.001) for x, y in slot(-0.27 + i * 0.09)], circ(0.0045, 8), True)   # each slot's edge turned
        for i in range(24): box('gear', (0, 0.815 + i * 0.0162, z + 0.036), (0.66, 0.0022, 0.012), 0.0)   # the radiator's fins behind
        [cyl('gear', (-0.3 + i * 0.05, 0.8, z + 0.043), (-0.3 + i * 0.05, 1.2, z + 0.043), 0.005, None, 8, 0.0) for i in range(13)]
        [bolt((e * 0.62, y, z), FWD, 0.0085) for e in (-1, 1) for y in (0.78, 0.95, 1.27)]
        prism('paint', rrect(0.19, 0.055, 0.008, 0, 1.262), 'z', z - 0.0035, z + 0.002, 0.0012); text('stencil', 'LRV 4x4', lay((0, 1.262, z - 0.0035), (-1, 0, 0), UP), 0.034)
    box('paint', (0, y1 + 0.008, z + 0.012), (1.3, 0.034, 0.075), 0.01, None, None, 3)
    for s in (-1, 1):
        with side(s):   # the head lamp: its bowl, a chromed ring, ribbed glass, a wire guard; the small lamp under it
            with frame(along((0.47, 1.08, z), FWD)):
                lathe('paint', [(0.116, -0.004), (0.116, 0.02), (0.111, 0.034), (0.104, 0.037), (0.1, 0.035)], None, 48); lathe('steel', [(0.103, 0.026), (0.102, 0.04), (0.096, 0.0445), (0.09, 0.041), (0.0885, 0.034)], None, 48)
                kit.lathe_as('lamp', [(0.0905, 0.034), (0.07, 0.0415), (0.036, 0.0465), (0, 0.048)] if hi() else [(0.09, 0.036), (0, 0.047)], None, 40 if hi() else L(16, 10, 6))
                if hi():
                    for i in range(3): a = (i + 0.25) / 3 * math.tau; screw((math.cos(a) * 0.109, math.sin(a) * 0.109, 0.035), (0, 0, 1), 0.0038)
                    for k in (-1, 0, 1): w = math.sqrt(0.118 ** 2 - (k * 0.05) ** 2); tube('gear', [(-w, k * 0.05, 0.012), (-w * 0.92, k * 0.05, 0.062), (w * 0.92, k * 0.05, 0.062), (w, k * 0.05, 0.012)], 0.0032, 0.03, 8)
                    tube('gear', [(0, -0.118, 0.012), (0, -0.108, 0.066), (0, 0.108, 0.066), (0, 0.118, 0.012)], 0.0032, 0.03, 8)
            with frame(along((0.47, 0.87, z), FWD)):
                lathe('paint', [(0.052, -0.004), (0.052, 0.012), (0.046, 0.018), (0.041, 0.016)], None, 32); kit.lathe_as('lamp', [(0.042, 0.013), (0.02, 0.0215), (0, 0.0235)], None, 28 if hi() else L(10, 6, 5))

# ---- the scuttle, the instrument board and what the driver has before him -----------------------------------------------------------------
def scuttle():
    box('paint', (0, 1.21, -0.83), (2 * W - 0.085, 0.42, 0.25), 0.016, None, None, 3); box('paint', (0, 0.93, ZF + 0.015), (2 * W - 0.09, 0.2, 0.04), 0.006); box('gear', (0, 1.26, -0.7), (1.62, 0.24, 0.02), 0.006)
    # dials: a black bezel, a white face with its marks, a needle, the glass
    for x, y, r in ((-0.6, 1.29, 0.04), (-0.3, 1.29, 0.04), (-0.12, 1.285, 0.056), (0.02, 1.29, 0.04), (-0.21, 1.2, 0.028), (-0.02, 1.2, 0.028)):
        with frame(along((x, y, -0.69), AFT)):
            kit.lathe_as('dark', [(r * 1.14, -0.004), (r * 1.14, 0.006), (r * 1.06, 0.01), (r * 0.98, 0.009), (r * 0.96, 0.003), (0, 0.003)], None, 36 if hi() else L(12, 6, 4))
            if hi():
                for k in range(11): a = (-0.7 + k * 0.14) * math.pi - math.pi / 2; box('stencil', (math.cos(a) * r * 0.8, math.sin(a) * r * 0.8, 0.0034), (r * (0.2 if k % 5 == 0 else 0.12), r * 0.03, 0.0008), 0.0, rz(a))
                box('stencil', (math.cos(2.4) * r * 0.32, math.sin(2.4) * r * 0.32, 0.0045), (r * 0.72, r * 0.05, 0.0008), 0.0, rz(2.4)); lathe('dark', [(r * 0.12, 0.003), (r * 0.12, 0.006), (0, 0.006)], None, 14)
    prism('gear', rrect(0.42, 0.15, 0.015, 0.45, 1.25), 'z', -0.692, -0.68, 0.003)   # the glove box: its lid, hinge and turn-button
    if hi():
        hinge((0.26, 1.176, -0.679), (0.64, 1.176, -0.679), AFT, 0.0045, 9, 'gear'); lathe('steel', [(0.016, 0), (0.014, 0.006), (0, 0.007)], along((0.45, 1.305, -0.68), AFT), 20); box('steel', (0.45, 1.305, -0.671), (0.024, 0.006, 0.006), 0.002)
        prism('stencil', rrect(0.13, 0.07, 0.003, 0.45, 1.24), 'z', -0.68, -0.6792, 0.0); [text('dark', t, lay((0.45, 1.262 - i * 0.012, -0.679), OUT, UP), 0.0085) for i, t in enumerate(('TIRE PRESSURE', 'FRONT 1.6 BAR', 'REAR 2.0 BAR', 'MAX LOAD 550 KG'))]
        for i, x in enumerate((-0.5, -0.46, -0.42, 0.1, 0.14, 0.18)): cyl('steel', (x, 1.2, -0.691), (x, 1.2, -0.674), 0.0045, None, 12, 0.001); box('stencil', (x, 1.178, -0.6895), (0.02, 0.006, 0.0006), 0.0); lathe('gear', [(0.0085, 0), (0.0085, 0.003), (0.005, 0.0035)], along((x, 1.2, -0.69), AFT), 6)
        lathe('red', [(0.009, 0), (0.008, 0.006), (0, 0.008)], along((-0.38, 1.33, -0.69), AFT), 16)
        [screw((x, y, -0.6895), AFT, 0.005, 'gear') for x in (-0.78, -0.45, 0.08, 0.22, 0.78) for y in (1.16, 1.36)]
        tube('rubber', [(-0.3, 1.16, -0.7), (-0.32, 1.02, -0.74), (-0.36, 0.95, -0.86)], 0.008, 0.05, 8); tube('rubber', [(0.05, 1.16, -0.7), (0.06, 1.0, -0.76), (0.03, 0.94, -0.86)], 0.011, 0.05, 8)
    for a, b in (((0.22, 1.35, -0.69), (0.7, 1.35, -0.69)),): tube('gear', [a, (a[0], a[1], -0.605), (b[0], b[1], -0.605), b], 0.0125, 0.035, 14) if hi() else [rod('gear', p, q, 0.0125, 4) for p, q in ((a, (a[0], a[1], -0.605)), ((a[0], a[1], -0.612), (b[0], b[1], -0.612)), (b, (b[0], b[1], -0.605)))] if kit.Q == 0 else None
    if hi(): [lathe('gear', [(0.026, 0), (0.024, 0.005), (0.0125, 0.007)], along((x, 1.35, -0.69), AFT), 20) for x in (0.22, 0.7)]
    controls()
def controls():
    # (both makes') the steering column in its jacket, held under the board; the pedals; the levers, the handbrake
    a, b = Vector((-0.45, 1.27, -0.75)), Vector(WHEEL); d = (b - a).normalized(); cyl('gear', a, a.lerp(b, 0.9), 0.023, None, 20, 0.002); cyl('gear', a.lerp(b, 0.72), a.lerp(b, 0.97), 0.037, 0.034, 24, 0.004)
    if hi():
        q = a.lerp(b, 0.82); tube('gear', [q + Vector((0.02, 0, 0)), q + Vector((0.13, 0.014, 0.0))], 0.0042, 0.01, 8); ball('grip', q + Vector((0.137, 0.015, 0)), 0.01, 14); box('gear', (-0.45, 1.36, -0.68), (0.1, 0.03, 0.05), 0.004, rx(0.6)); [bolt((-0.45 + e * 0.038, 1.3462, -0.6596), (0, -0.565, 0.825), 0.006, 'gear') for e in (-1, 1)]
    for x, w, hgt in ((-0.58, 0.07, 0.07), (-0.45, 0.07, 0.07), (-0.3, 0.055, 0.12)):
        with frame(at((x, 0.935, -0.86), rx(0.5))): box('rubber' if hi() else 'gear', (0, 0, 0.006), (w, hgt, 0.014), 0.004); box('gear', (0, 0, -0.004), (w * 0.9, hgt * 0.94, 0.012), 0.003); [box('rubber', (0, (i - 2) * hgt * 0.18, 0.0145), (w * 0.84, 0.005, 0.005), 0.0015) for i in range(5)] if hi() else None
        if hi(): tube('gear', [(x, 0.95, -0.868), (x, 1.03, -0.9), (x, 1.06, -0.945)], 0.0085, 0.03, 10)
    for x, t, boot in ((0.045, (0.075, 1.235, -0.21), 1), (-0.045, (-0.06, 1.13, -0.12), 1)):
        p = Vector((x, YF + 0.11, -0.3)); t = Vector(t); tube('gear', [p, p.lerp(t, 0.5) + Vector((0, 0, -0.02)), t], 0.0095, 0.1, 12) if hi() else rod('gear', p, t, 0.0095, 4) if kit.Q == 0 else None
        if hi(): ball('grip', t, 0.024, 20); [lathe('rubber', [(0.052 - i * 0.008, 0.012 * i), (0.054 - i * 0.008, 0.006 + 0.012 * i), (0.046 - i * 0.008, 0.012 + 0.012 * i)], along(p, t - p), 24) for i in range(4)]
    if hi(): tube('gear', [(0.12, YF, 0.06), (0.12, 1.05, -0.02), (0.12, 1.12, -0.06)], 0.0095, 0.04, 12); cyl('grip', (0.12, 1.085, -0.04), (0.12, 1.155, -0.08), 0.014, None, 16, 0.004); box('gear', (0.12, YF + 0.02, 0.06), (0.03, 0.06, 0.12), 0.004)

LEAN = rx(0.3)
def ws(x, y, z=0.0): v = LEAN @ Vector((x, y, z)); return Vector((v.x, v.y + 1.44, v.z - 0.79))   # on the screen (from the middle of its foot) -> on the body
def screen():
    """the windscreen, folding down on the bonnet: a pressed frame, two panes in rubber, wipers, mirrors, its hinge posts"""
    X = at(ws(0, 0), LEAN)
    with frame(X):
        ho = [rrect(0.79, 0.53, 0.045, e * 0.4325, 0.322) for e in (-1, 1)]
        if hi():
            prism('paint', rrect(1.79, 0.655, 0.05, 0, 0.3175), 'z', -0.021, 0.021, 0.006, 3, ho)
            for o in ho: sweep('rubber', [(x, y, 0.0) for x, y in o], [(-0.006, -0.012), (0.009, -0.012), (0.009, 0.012), (-0.006, 0.012)], True, up=AFT)
            for e in (-1, 1): prism('glass', rrect(0.785, 0.525, 0.04, e * 0.4325, 0.322), 'z', -0.003, 0.003, 0.0)
            box('rubber', (0, -0.016, 0.0), (1.72, 0.03, 0.03), 0.01); [screw((x, y, 0.021), AFT, 0.005) for x in (-0.86, -0.0, 0.86) for y in (0.05, 0.3, 0.6)]
            [swage([(e * 0.09, 0.617, -0.021), (e * 0.8, 0.617, -0.021)], 0.02, 0.004, up=FWD) for e in (-1, 1)]
        else:
            with stand():
                f = 0.075 if kit.Q == 2 else 0.0; [box('paint', c, (max(s[0], f), max(s[1], f), s[2])) for c, s in (((0, 0.022, 0), (1.79, 0.062, 0.042)), ((0, 0.616, 0), (1.79, 0.058, 0.042)), ((-0.861, 0.32, 0), (0.068, 0.534, 0.042)), ((0.861, 0.32, 0), (0.068, 0.534, 0.042)), ((0, 0.32, 0), (0.076, 0.534, 0.042)))]
                [tri([(e * 0.4325 + a * 0.4, 0.322 + b * 0.27, 0) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))], [(0, 1, 2, 3)], n, 'glass') for e in (-1, 1) for n in (FWD, AFT)]
        for e in (-1, 1):   # wipers: the motor through the frame, an arm, a blade on its two claws
            cyl('gear', (e * 0.43, 0.63, -0.02), (e * 0.43, 0.63, -0.062), 0.024, None, 24, 0.004); cyl('gear', (e * 0.43, 0.63, 0.018), (e * 0.43, 0.63, 0.075), 0.03, None, 24, 0.006)
            if hi():
                tube('gear', [(e * 0.43, 0.63, -0.058), (e * 0.41, 0.57, -0.052), (e * 0.3, 0.3, -0.026)], 0.0045, 0.03, 8); q = Vector((0.13, 0.33, 0)).normalized(); c = Vector((e * 0.3, 0.3, -0.016))
                box('gear', c, (0.007, 0.3, 0.009), 0.002, rz(-e * 0.05)); box('rubber', c + Vector((0, 0, 0.0085)), (0.0035, 0.31, 0.011), 0.001, rz(-e * 0.05)); lathe('steel', [(0.011, 0), (0.011, 0.007), (0.007, 0.011), (0, 0.011)], along((e * 0.43, 0.63, -0.062), FWD), 18)
            elif kit.Q == 0: rod('gear', (e * 0.43, 0.63, -0.056), (e * 0.3, 0.3, -0.03), 0.006, 3); rod('rubber', (e * 0.3 - e * 0.008, 0.45, -0.03), (e * 0.3 + e * 0.008, 0.15, -0.026), 0.0075, 3)
        if hi(): tube('rubber', [(-0.43, 0.63, 0.05), (-0.3, 0.63, 0.03), (0.3, 0.63, 0.03), (0.43, 0.63, 0.05)], 0.0045, 0.04, 8); [box('gear', (x, 0.63, 0.026), (0.012, 0.018, 0.012), 0.002) for x in (-0.2, 0, 0.2)]
    for s in (-1, 1):
        with side(s):
            cyl('gear', ws(0.872, 0.02), (0.872, 1.375, -0.8), 0.022, None, 20, 0.003); lathe('gear', [(0.03, -0.022), (0.03, 0.022)], along(ws(0.872, 0.02), OUT), 24) if hi() else None
            if hi():   # its swing bolt with a wing nut, and the clamp half-way up to the cage's rail
                p = ws(0.905, 0.06); lathe('gear', [(0.02, -0.02), (0.02, 0.004), (0.012, 0.008), (0.012, 0.018), (0, 0.018)], along(p, OUT), 20); [box('gear', p + Vector((0.016, math.cos(a) * 0.02, math.sin(a) * 0.02)), (0.006, 0.024, 0.014), 0.003, rx(a)) for a in (0.6, 0.6 + math.pi)]
                tube('gear', [ws(0.895, 0.4), ws(1.05, 0.43, 0.02), ws(1.06, 0.52, 0.02)], 0.008, 0.03, 12); [bolt(ws(0.897, 0.4 + e * 0.02), OUT, 0.006, 'gear') for e in (-1, 1)]; box('gear', ws(0.899, 0.4), (0.008, 0.075, 0.03), 0.003, LEAN)
            elif kit.Q == 0: rod('gear', ws(0.88, 0.4), ws(1.052, 0.435, 0.02), 0.009, 4); rod('gear', ws(1.05, 0.43, 0.02), ws(1.06, 0.55, 0.02), 0.009, 4)
            with frame(at(ws(1.06, 0.6, 0.02), LEAN @ ry(-0.12))):   # the mirror: a dished back, the glass in a rubber lip
                box('gear', (0, 0, 0), (0.135, 0.175, 0.024), 0.011, None, None, 4)
                if hi(): prism('rubber', rrect(0.122, 0.162, 0.016), 'z', 0.0105, 0.0145, 0.0015, 2, [rrect(0.108, 0.148, 0.012)]); prism('steel', rrect(0.11, 0.15, 0.012), 'z', 0.01, 0.0125, 0.0)

# ---- seats ----------------------------------------------------------------------------------------------------------------------
def cushion(c, s, M=None, piping=True, seed=0, tufts=2):
    """a canvas seat pad of size s about c: crowned, seamed round its edge, stitched across"""
    with frame(at(c, M)):
        w, h, l = s
        if kit.Q == 0:
            ring_ = lambda y, i, c=0.035: [(x, y, z) for x, z in [(a * (w / 2 - i - (0 if k else c)), b * (l / 2 - i - (c if k else 0))) for a, b, o in ((1, 1, 0), (-1, 1, 1), (-1, -1, 0), (1, -1, 1)) for k in ((1, 0) if o == 0 else (0, 1))]]
            v = [p for y, i in ((-h / 2, 0.012), (h * 0.15, 0.0), (h / 2, 0.042)) for p in ring_(y, i)]; bm = bmesh.new(); vs = [bm.verts.new(p) for p in v]; [bm.faces.new([vs[a * 8 + j], vs[a * 8 + (j + 1) % 8], vs[a * 8 + 8 + (j + 1) % 8], vs[a * 8 + 8 + j]]) for a in (0, 1) for j in range(8)]; bm.faces.new(vs[:8]); bm.faces.new(vs[16:]); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); put_bm('canvas', bm); return
        if not hi(): box('canvas', (0, 0, 0), s); return
        nx, nz = 26, 26; v, f = [], []
        for e in (1, -1):
            for i in range(nz + 1):
                for j in range(nx + 1):
                    a, b = j / nx * 2 - 1, i / nz * 2 - 1; r = max(0.0, 1 - max(abs(a), abs(b)) ** 7); k = (1 - abs(a) ** 6) ** 0.5 * (1 - abs(b) ** 6) ** 0.5
                    q = sum(math.exp(-((b - (t + 1) / (tufts + 1) * 2 + 1) * l / 0.022) ** 2) for t in range(tufts)) if e > 0 else 0
                    d = noise.fractal(Vector((a * 2.3 + seed, b * 2.3, e * 3 + seed * 1.7)), 0.9, 2.1, 4) * 0.007 * k
                    x = math.copysign(min(1, abs(a)) ** 1.0, a) * (w / 2 - 0.004 * (1 - k)); v.append((x, e * (h / 2 * (0.42 + 0.58 * k) - 0.012 * q * k) + d, b * (l / 2 - 0.004 * (1 - k))))
        m = (nx + 1) * (nz + 1); f = [(i * (nx + 1) + j, i * (nx + 1) + j + 1, (i + 1) * (nx + 1) + j + 1, (i + 1) * (nx + 1) + j) for i in range(nz) for j in range(nx)]; f += [tuple(q + m for q in g[::-1]) for g in f]
        rim = [j for j in range(nx + 1)] + [i * (nx + 1) + nx for i in range(1, nz + 1)] + [nz * (nx + 1) + j for j in range(nx - 1, -1, -1)] + [i * (nx + 1) for i in range(nz - 1, 0, -1)]; f += [(rim[i], rim[(i + 1) % len(rim)], rim[(i + 1) % len(rim)] + m, rim[i] + m) for i in range(len(rim))]
        bm = bmesh.new(); vs = [bm.verts.new(p) for p in v]
        for q in f: bm.faces.new([vs[i] for i in q])
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces); put_bm('canvas', bm)
        if piping:
            for e in (1, -1): sweep('canvas', [(x, e * h * 0.215, z) for x, z in rrect(w - 0.002, l - 0.002, 0.012)], circ(0.0048, 8), True)
def seats():
    for s in (-1, 1):   # two buckets in front: a pan on a box, the back on a bent-tube frame
        x = s * 0.45; box('gear', (x, 0.985, 0.17), (0.42, 0.272, 0.42), 0.012); cushion((x, 1.185, 0.15), (0.5, 0.13, 0.5), None, True, s * 2.0); cushion((x, 1.53, 0.475), (0.5, 0.11, 0.62), rx(0.2) @ rx(math.pi / 2), True, s * 3.1)
        if hi():
            B = [(x - 0.2, 1.1, 0.4), (x - 0.2, 1.3, 0.485), (x - 0.2, 1.8, 0.592), (x + 0.2, 1.8, 0.592), (x + 0.2, 1.3, 0.485), (x + 0.2, 1.1, 0.4)]; tube('gear', B, 0.0125, 0.07, 14); [cyl('gear', (x - 0.2, y, z), (x + 0.2, y, z), 0.0085, None, 12, 0.001) for y, z in ((1.36, 0.498), (1.6, 0.549))]
            prism('gear', rrect(0.46, 0.46, 0.03, x, 0.15), 'y', 1.108, 1.124, 0.004); [bolt((x + a * 0.21, 1.0, 0.17 + b * 0.14), (a, 0, 0), 0.0075, 'gear') for a in (-1, 1) for b in (-1, 1)]
            louver = [box('gear', (x, 0.93 + i * 0.045, -0.042), (0.28, 0.012, 0.006), 0.002) for i in range(3)]
            for e in (-1, 1):   # the lap belt, lying on the seat
                a = (x + e * 0.24, 1.13, 0.36); bar('strap', [a, (x + e * 0.245, 1.24, 0.33), (x + e * 0.16, 1.266, 0.24), (x + e * 0.05, 1.264, 0.2 + e * 0.02)], 0.0035, 0.042, 0.04, up=(0, 0.3, 1)); box('gear', (x + e * 0.05, 1.27, 0.2 + e * 0.02), (0.05, 0.01, 0.055), 0.003)
        elif kit.Q == 0: [rod('gear', (x + e * 0.2, 1.12, 0.41), (x + e * 0.2, 1.8, 0.592), 0.0125, 4) for e in (-1, 1)]
    box('gear', (0.5, 1.03, 1.3), (0.4, 0.26, 0.44), 0.012); cushion((0.5, 1.2, 1.3), (0.46, 0.1, 0.5), None, True, 5.0); cushion((0.5, 1.5, 1.6), (0.46, 0.09, 0.5), rx(0.16) @ rx(math.pi / 2), True, 6.0)
    for e in (-1, 1):
        if hi() or kit.Q == 0: (tube if hi() else lambda m, P, r, b, n: rod(m, P[0], P[-1], r, 4))('gear', [(0.5 + e * 0.18, 1.16, 1.53), (0.5 + e * 0.18, 1.74, 1.69)], 0.0125, 0.02, 12)

# ---- what it carries, and its tail -------------------------------------------------------------------------------------------------------
def tools(P, x, mat='gear'):
    """a pioneer tool's two clamps: P where they are along the flank (y, z)"""
    for y, z in P: box(mat, (x, y, z), (0.03, 0.05, 0.028), 0.004); box(mat, (x + 0.016, y, z), (0.006, 0.062, 0.034), 0.002); bolt((x + 0.019, y + 0.022, z), OUT, 0.0055, 'gear', False) if hi() else None
def shovel():
    """along a right flank, its handle at y 0.93"""
    x = W + 0.034; cyl('wood', (x, 0.93, -0.5), (x, 0.93, 0.35), 0.016, 0.0185, 18, 0.004)
    if hi():
        tube('wood', [(x, 0.93, -0.5), (x, 0.965, -0.545), (x, 0.965, -0.6), (x, 0.895, -0.6), (x, 0.895, -0.545), (x, 0.93, -0.5)], 0.0095, 0.02, 10); cyl('gear', (x, 0.93, 0.3), (x, 0.93, 0.42), 0.0205, 0.0215, 18, 0.002)
        loft('steel', [(0.4, [(x - 0.006, 0.9), (x + 0.006, 0.9), (x + 0.006, 0.96), (x - 0.006, 0.96)]), (0.44, [(x - 0.004, 0.846), (x + 0.012, 0.85), (x + 0.012, 1.01), (x - 0.004, 1.014)]), (0.6, [(x + 0.0, 0.85), (x + 0.006, 0.853), (x + 0.006, 1.007), (x + 0.0, 1.01)]), (0.68, [(x + 0.002, 0.915), (x + 0.0045, 0.916), (x + 0.0045, 0.944), (x + 0.002, 0.945)])], 0.002, 2)
    else: box('steel', (x, 0.93, 0.505), (0.02, 0.16, 0.33))
def axe():
    x = W + 0.034; cyl('wood', (x, 0.8, -0.48), (x, 0.8, 0.26), 0.0145, 0.017, 16, 0.004)
    if hi(): loft('steel', [(-0.535, [(x - 0.004, 0.735), (x + 0.004, 0.735), (x + 0.004, 0.735 + 0.002), (x - 0.004, 0.737)]), (-0.53, [(x - 0.004, 0.72), (x + 0.004, 0.72), (x + 0.004, 0.79), (x - 0.004, 0.79)]), (-0.48, [(x - 0.019, 0.76), (x + 0.019, 0.76), (x + 0.019, 0.84), (x - 0.019, 0.84)]), (-0.44, [(x - 0.017, 0.765), (x + 0.017, 0.765), (x + 0.017, 0.835), (x - 0.017, 0.835)])], 0.003, 2)
    else: box('steel', (x, 0.79, -0.49), (0.036, 0.13, 0.09))
def stowage():
    for x, z, y, w, l, a in ((-0.52, 0.95, 1.135, 0.27, 0.3, -0.1), (-0.52, 1.28, 1.135, 0.27, 0.3, 0.0), (-0.5, 1.12, 1.333, 0.27, 0.42, 0.1)):   # ammunition, stacked on the wheel's housing
        ammo(at((x, y, z), ry(a)), w, 0.195, l, 'olive', '12.7 MM\n100 LINKED')
    # the canvas top, rolled and strapped along the left rail
    with frame(at((-0.86, 1.52, 0))): soft('tarp', (0, 0, 0.66), (0, 0, 1.6), 0.17, 0.17, 1.0, (0.17, 0.5, 0.83), 0.007, seed=4)
    if hi(): [box('gear', (-0.86, 1.44, 0.66 + 0.94 * t), (0.05, 0.02, 0.05), 0.004) for t in (0.17, 0.5, 0.83)]
    # shovel and axe on the left sill
    with frame(Matrix.Diagonal((-1, 1, 1, 1))):
        shovel(); axe()
        tools([(0.93, -0.3), (0.93, 0.18), (0.8, -0.24), (0.8, 0.15)], W + 0.012)
    if hi():   # a first-aid tin and an extinguisher inside, a coil of rope in the bed, a pack
        lathe('red', [(0.0, 0.0), (0.05, 0.002), (0.056, 0.01), (0.056, 0.27), (0.045, 0.305), (0.02, 0.32), (0.02, 0.34), (0, 0.34)], at((0.79, YF + 0.012, -0.72), rx(-math.pi / 2)), 32); [ring('gear', (0.79, YF + h, -0.72), UP, 0.0575, 0.003, 32, 6) for h in (0.08, 0.22)]; box('gear', (0.79, YF + 0.36, -0.7), (0.02, 0.03, 0.07), 0.004); tube('rubber', [(0.79, YF + 0.34, -0.72), (0.76, YF + 0.32, -0.67), (0.75, YF + 0.12, -0.665)], 0.007, 0.03, 8)
        for k in range(5): rope('strap', [(0.02 + math.cos(a) * (0.17 - k % 2 * 0.012), YF + 0.022 + k * 0.022, 1.72 + math.sin(a) * (0.17 - k % 2 * 0.012)) for a in [j / 10 * math.tau * 0.985 + k for j in range(11)]], 0.0125, 0.08)
    soft('pack', (-0.4, 1.155, 1.72), (-0.72, 1.155, 1.72), 0.24, 0.3, 0.5, (0.3, 0.7), 0.014, seed=9)
def tailgate():
    with stand(): box('paint', (0, (YS + YB) / 2, ZT - 0.022), (2 * W - 0.09, YB - YS, 0.04), 0.005)
    z = ZT - 0.002
    if hi():
        for x in (-0.34, 0.34):   # its two pressed panels, the hinges below, a chain each side
            prism('paint', rrect(0.5, 0.5, 0.05, x, 1.04), 'z', z - 0.004, z + 0.0085, 0.006, 3); prism('paint', rrect(0.4, 0.4, 0.035, x, 1.04), 'z', z + 0.004, z + 0.0045, 0.0, 1)
            [swage([(x - 0.15, 1.04 + d, z + 0.0085), (x + 0.15, 1.04 + d, z + 0.0085)], 0.026, 0.005, up=AFT) for d in (-0.1, 0, 0.1)]
            hinge((x - 0.1, 0.705, z + 0.008), (x + 0.1, 0.705, z + 0.008), AFT, 0.0095, 5); [prism('paint', rrect(0.04, 0.09, 0.008, x + e * 0.07, 0.755), 'z', z, z + 0.005, 0.001) for e in (-1, 1)]; [bolt((x + e * 0.07, 0.775, z + 0.005), AFT, 0.0055) for e in (-1, 1)]
        for s in (-1, 1):
            with side(s): box('gear', (0.845, 1.375, z + 0.012), (0.05, 0.03, 0.024), 0.004); cyl('gear', (0.845, 1.345, z + 0.016), (0.845, 1.405, z + 0.016), 0.0085, None, 14, 0.002)
    else:
        for x in (-0.34, 0.34): box('paint', (x, 1.04, ZT + 0.003), (0.5, 0.5, 0.014))
    # the spare's carrier: a pressed arm, a ribbed cone, the stud plate
    box('gear', (0, 1.17, ZT + 0.018), (0.16, 0.56, 0.032), 0.007); lathe('gear', [(0.13, 0), (0.125, 0.02), (0.098, 0.05), (0.094, 0.094), (0.088, 0.1), (0, 0.1)], along((0, 1.45, ZT - 0.004), AFT), 40)
    if hi(): [bolt((x, y, ZT + 0.034), AFT, 0.009, 'gear') for x in (-0.055, 0.055) for y in (0.93, 1.08, 1.24)]; [box('gear', (math.cos(a) * 0.1, 1.45 + math.sin(a) * 0.1, ZT + 0.03), (0.05, 0.008, 0.06), 0.003, rz(a)) for a in [i / 6 * math.tau for i in range(6)]]
    for s in (-1, 1):
        with side(s):
            jerry(at((0.62, 0.995, ZT + 0.1), ry(math.pi / 2)))   # a can on each corner, in its tray, strapped
            box('gear', (0.62, 0.985, ZT + 0.1), (0.385, 0.016, 0.195), 0.004)
            if hi():
                prism('gear', [(0.42, 0.98), (0.82, 0.98), (0.82, 1.045), (0.42, 1.045)], 'z', ZT + 0.19, ZT + 0.195, 0.0015); [prism('gear', [(ZT, 0.98), (ZT + 0.195, 0.98), (ZT + 0.195, 1.045), (ZT, 1.045)], 'x', x - 0.0025, x + 0.0025, 0.001) for x in (0.43, 0.81)]
                [bar('strap', [(0.62 + d, 1.0, ZT + 0.197), (0.62 + d, 1.3, ZT + 0.19), (0.62 + d, 1.445, ZT + 0.16), (0.62 + d, 1.445, ZT + 0.03), (0.62 + d, 1.36, ZT + 0.002)], 0.0035, 0.032, 0.03, up=OUT) for d in (-0.1, 0.1)]; box('gear', (0.72, 1.21, ZT + 0.196), (0.046, 0.05, 0.007), 0.002); box('gear', (0.52, 1.21, ZT + 0.196), (0.046, 0.05, 0.007), 0.002)
            box('gear', (0.845, 1.27, ZT + 0.006), (0.09, 0.16, 0.022), 0.005); lens('redlens', (0.845, 1.3, ZT + 0.0215), (0.066, 0.07, 0.016), 0.005); box('gear', (0.845, 1.226, ZT + 0.018), (0.066, 0.045, 0.012), 0.004)
            if hi(): [screw((0.845, y, ZT + 0.018), AFT, 0.0042, 'gear') for y in (1.199, 1.343)]; tube('rubber', [(0.845, 1.2, ZT + 0.012), (0.845, 1.12, ZT + 0.008), (0.8, 1.0, ZT + 0.006), (0.8, 0.7, ZT)], 0.0045, 0.04, 8); lathe('red', [(0.022, 0), (0.021, 0.004), (0, 0.006)], along((0.845, 1.12, ZT), AFT), 20)
            box('gear', (0.62, 0.68, ZT + 0.074), (0.3, 0.11, 0.164), 0.016); box('rubber', (0.62, 0.68, ZT + 0.158), (0.24, 0.07, 0.012), 0.004)
    cyl('gear', (0, 0.62, ZT - 0.05), (0, 0.61, ZT + 0.19), 0.03, None, 22, 0.004)
    if not hi():
        if kit.Q < 2: box('gear', (0, 0.62, ZT - 0.012), (0.18, 0.14, 0.044))
        if kit.Q == 0: bar('gear', [(0, 0.605, ZT + 0.17), (0, 0.585, ZT + 0.215), (0, 0.6, ZT + 0.268), (0, 0.66, ZT + 0.27)], 0.036, 0.036, 0, up=OUT); rod('gear', (0, 0.665, ZT + 0.17), (0, 0.665, ZT + 0.275), 0.017, 4); rod('gear', (0, 0.62, ZT + 0.175), (0, 0.67, ZT + 0.175), 0.014, 4)
    else:   # the tow hook: a pintle with its latch and pin, the trailer's socket, chain eyes
        box('gear', (0, 0.62, ZT + 0.0), (0.18, 0.14, 0.02), 0.004); [bolt((a * 0.068, 0.62 + b * 0.05, ZT + 0.01), AFT, 0.0085, 'gear') for a in (-1, 1) for b in (-1, 1)]
        sweep('gear', fillet([(0, 0.61, ZT + 0.17), (0, 0.585, ZT + 0.215), (0, 0.6, ZT + 0.268), (0, 0.655, ZT + 0.27)], 0.03, 6), circ(0.019, 16)); box('gear', (0, 0.665, ZT + 0.225), (0.036, 0.024, 0.1), 0.006); cyl('steel', (-0.03, 0.655, ZT + 0.185), (0.03, 0.655, ZT + 0.185), 0.0075, None, 14, 0.001)
        lathe('gear', [(0.034, 0), (0.034, 0.03), (0.029, 0.034), (0.02, 0.034)], along((-0.2, 0.69, ZT), AFT), 28); lathe('gear', [(0.036, 0.03), (0.036, 0.038), (0, 0.042)], along((-0.2, 0.69, ZT), (0, 0.12, 1)), 28); [ring('gear', (x, 0.665, ZT + 0.02), OUT, 0.026, 0.006, 24, 8) for x in (-0.13, 0.13)]

# ---- the frame, the axles, what turns them ---------------------------------------------------------------------------------------------------------
def spring(x, z, off, leaves=6):
    """a pack of leaves across an axle at z, its eyes in a hanger ahead and a shackle behind"""
    c = lambda t: 0.505 + 0.42 * t * t
    if not hi():
        P = [(x, c(t), z + t) for t in ((-0.52, 0, 0.52) if kit.Q else (-0.52, -0.26, 0, 0.26, 0.52))]
        if kit.Q < 2: bar('gear', P, 0.05, 0.07, 0, up=OUT)
        return
    for k in range(leaves): l = 0.53 - k * 0.075; bar('gear', [(x, c(t) - k * 0.0098, z + t) for t in [(-1 + i / 8) * l for i in range(17)]], 0.0085, 0.068 - k * 0.0006, 0, up=OUT)
    for e in (-1, 1): cyl('gear', (x - 0.036, c(0.53) + 0.004, z + e * 0.535), (x + 0.036, c(0.53) + 0.004, z + e * 0.535), 0.02, None, 20, 0.002); bolt((x + 0.038, c(0.53) + 0.004, z + e * 0.535), OUT, 0.0105, 'gear')
    prism('gear', [(z - 0.572, 0.6), (z - 0.5, 0.6), (z - 0.515, 0.7), (z - 0.56, 0.7)], 'x', x - 0.05, x - 0.037, 0.003); prism('gear', [(z - 0.572, 0.6), (z - 0.5, 0.6), (z - 0.515, 0.7), (z - 0.56, 0.7)], 'x', x + 0.037, x + 0.05, 0.003); [box('gear', (x + e * 0.043, 0.655, z + 0.538), (0.008, 0.11, 0.034), 0.004) for e in (-1, 1)]
    for e in (-1, 1): tube('gear', [(x - 0.042, 0.53, z + e * 0.045), (x - 0.042, 0.375, z + e * 0.045), (x + 0.042, 0.375, z + e * 0.045), (x + 0.042, 0.53, z + e * 0.045)], 0.008, 0.035, 10); [cyl('gear', (x + g * 0.042, 0.523, z + e * 0.045), (x + g * 0.042, 0.545, z + e * 0.045), 0.0125, None, 6, 0.0) for g in (-1, 1)]
    box('gear', (x, 0.521, z), (0.105, 0.012, 0.13), 0.003); [box('gear', (x, c(e * 0.27) - 0.02, z + e * 0.27), (0.078, 0.05, 0.02), 0.003) for e in (-1, 1)]
def running(b=False):
    """the frame and all under it: both makes stand on the same"""
    for s in (-1, 1):
        with side(s):
            bar('gear', [(0.4, 0.6, -2.3), (0.4, 0.6, 2.07)], 0.15, 0.09, 0) if not hi() else [prism('gear', [(0.355, 0.525), (0.445, 0.525), (0.445, 0.54), (0.372, 0.54), (0.372, 0.66), (0.445, 0.66), (0.445, 0.675), (0.355, 0.675)], 'z', -2.298, 2.07, 0.002), [bolt((0.373, y, z), OUT, 0.008, 'gear') for z in (-2.05, -0.9, 0.3, 1.0, 1.95) for y in (0.57, 0.63)]]
            for z in (FA, RA):
                spring(0.56, z, 0); a, q = Vector((0.5, 0.43, z + 0.12)), Vector((0.44, 0.85, z + 0.2)); cyl('gear', a, a.lerp(q, 0.55), 0.03, None, 22, 0.004); cyl('steel', a.lerp(q, 0.5), a.lerp(q, 0.85), 0.012, None, 14, 0.001); cyl('gear', a.lerp(q, 0.52), a.lerp(q, 0.95), 0.0365, None, 24, 0.003)
                if hi(): [ring('gear', p, OUT, 0.02, 0.009, 24, 8) for p in (a, q)]; tube('gear', [(0.62, 0.36, z - 0.02), (0.3, 0.37, z - 0.075), (0.12, 0.42, z - 0.09), (0.0, 0.42, z - 0.09)], 0.0045, 0.04, 8)
                lathe('gear', [(0.05, 0), (0.085, 0.01), (0.105, 0.03), (0.105, 0.075), (0.15, 0.08), (0.155, 0.1), (0.15, 0.115), (0, 0.115)], along((0.745, 0.43, z), OUT), 48)   # the brake's drum and back plate
                if hi() and z == FA: ball('gear', (0.72, 0.43, z), 0.095, 32); [bolt((0.72 + 0.03, 0.43 + math.cos(a) * 0.083, z + math.sin(a) * 0.083), OUT, 0.007, 'gear', False) for a in [i / 8 * math.tau for i in range(8)]]
            tube('gear', [(0.55, 0.7, -2.41), (0.55, 0.7, -2.5), (0.63, 0.7, -2.5), (0.63, 0.7, -2.41)], 0.0165, 0.028, 16) if hi() else None
    for z in (-2.05, -0.9, 0.3, 1.0, 1.95): box('gear', (0, 0.6, z), (0.74, 0.1, 0.08), 0.008)
    for z, x in ((FA, 0.18), (RA, 0.0)):   # the axles, their differentials bolted together, finned below
        cyl('gear', (-0.78, 0.43, z), (0.78, 0.43, z), 0.05, None, 28, 0.003); ball('gear', (x, 0.43, z), (0.155, 0.15, 0.16), 36)
        if hi():
            q = 1 if z == FA else -1; lathe('gear', [(0.152, -0.012), (0.158, -0.01), (0.158, 0.01), (0.152, 0.012)], along((x, 0.43, z), AFT), 48); [bolt((x + math.cos(a) * 0.146, 0.43 + math.sin(a) * 0.146, z - q * 0.012), (0, 0, -q), 0.0065, 'gear', False) for a in [i / 12 * math.tau for i in range(12)]]
            lathe('gear', [(0.07, 0.0), (0.062, 0.16), (0.05, 0.19), (0.05, 0.205), (0, 0.205)], along((x, 0.44, z), (0, 0.12, q)), 32); [cyl('gear', (x + e * 0.14, 0.43, z), (x + e * 0.26, 0.43, z), 0.072, 0.052, 28, 0.004) for e in (-1, 1)]; lathe('steel', [(0.017, 0), (0.017, 0.01), (0, 0.01)], along((x + 0.05, 0.36, z - q * 0.132), (0, -0.3, -q)), 6)
    g = Vector((0.03, 0.62, -0.05))   # the gearbox and transfer case, the shafts out of it
    box('gear', g, (0.3, 0.26, 0.5), 0.035, None, None, 3)
    for a, q in ((Vector((0.18, 0.462, FA + 0.2)), Vector((0.05, 0.6, -0.29))), (Vector((0.0, 0.462, RA - 0.2)), Vector((0.05, 0.6, 0.19)))):
        cyl('gear', a, q, 0.0265, None, 24, 0.003)
        if hi():
            for p, d in ((a, q - a), (q, a - q)): d = d.normalized(); lathe('gear', [(0.05, -0.012), (0.05, 0.0), (0.034, 0.012), (0.034, 0.05), (0.028, 0.06)], along(p, d), 28); [cyl('steel', p + d * 0.03 - w * 0.043, p + d * 0.03 + w * 0.043, 0.013, None, 16, 0.002) for w in (d.cross(Vector(UP)).normalized(),)]
    if hi(): prism('gear', rrect(0.32, 0.52, 0.03, 0.03, -0.05), 'y', 0.485, 0.497, 0.003); [bolt((0.03 + math.cos(a) * 0.14, 0.486, -0.05 + math.sin(a) * 0.24), (0, -1, 0), 0.0065, 'gear', False) for a in [i / 12 * math.tau for i in range(12)]]
    box('gear', (0, 0.66, -1.5), (0.44, 0.28, 0.72), 0.045, None, None, 4); box('gear', (0, 0.55, -1.62), (0.3, 0.14, 0.34), 0.03)   # the engine's block and its sump
    if hi(): [box('gear', (0, 0.52 + 0.001, -1.75 + i * 0.05), (0.28, 0.09, 0.008), 0.002) for i in range(6)]; lathe('steel', [(0.014, 0), (0.014, 0.01), (0, 0.01)], along((0, 0.48, -1.62), (0, -1, 0)), 6)
def exhaust():
    P = [(0.24, 0.68, -1.2), (0.62, 0.58, -0.9), (0.62, 0.56, 1.4), (0.74, 0.545, 1.9), (0.74, 0.545, 2.2)]
    tube('burnt', P, 0.027, 0.1, 18); lathe('burnt', [(0.027, 0), (0.066, 0.02), (0.072, 0.03), (0.072, 0.7), (0.066, 0.71), (0.027, 0.73)], along((0.62, 0.56, 0.2), AFT), 32)
    if hi(): lathe('dark', [(0.0245, 0.0015), (0, 0.0015)], along((0.74, 0.545, 2.2), AFT), 18); lathe('burnt', [(0.0275, -0.02), (0.029, 0.0), (0.0275, 0.003), (0.024, 0.001)], along((0.74, 0.545, 2.2), AFT), 24); [lathe('gear', [(0.0735, -0.012), (0.076, -0.01), (0.076, 0.01), (0.0735, 0.012)], along((0.62, 0.56, z), AFT), 32) for z in (0.36, 0.74)]; [tube('gear', [(0.62, 0.63, z), (0.62, 0.7, z)], 0.006, 0.01, 8) for z in (0.36, 0.74)]
def under():
    running(); exhaust(); box('gear', (-0.28, 0.63, 1.5), (0.58, 0.22, 0.55), 0.03, None, None, 4)   # the tank, slung on two straps; its filler on the flank
    if hi(): [bar('gear', [(-0.28 - 0.294, 0.74, z), (-0.28 - 0.294, 0.517, z), (-0.28 + 0.294, 0.517, z), (-0.28 + 0.294, 0.74, z)], 0.0035, 0.034, 0.03, up=AFT) for z in (1.36, 1.64)]
    with frame(along((-W, 1.12, 1.96), (-1, 0, 0))):
        lathe('paint', [(0.062, -0.002), (0.062, 0.004), (0.056, 0.007), (0.05, 0.006)], None, 36); lathe('gear', [(0.047, 0.0), (0.047, 0.022), (0.043, 0.028), (0.03, 0.03), (0, 0.03)], None, 32)
        if hi(): box('gear', (0, 0, 0.033), (0.066, 0.012, 0.012), 0.004); ring('gear', (0.0, -0.05, 0.012), (0, 0, 1), 0.012, 0.0022, 18, 6)

def prow():
    """the bumper, the winch between its rails, the bull bar, the hooks"""
    prism('gear', [(-2.425, 0.585), (-2.295, 0.585), (-2.295, 0.735), (-2.425, 0.735)], 'x', -0.97, 0.97, 0.01, 3)
    if hi(): [bolt((e * x, 0.66, -2.425), FWD, 0.0125, 'gear') for e in (-1, 1) for x in (0.36, 0.44, 0.9) if e < 0 or x > 0.5]; prism('stencil', rrect(0.31, 0.085, 0.004, 0.375, 0.66), 'z', -2.4262, -2.425, 0.0); text('dark', '21 VK 09', lay((0.375, 0.66, -2.4262), (-1, 0, 0), UP), 0.058)   # (where neither shackle nor bar hides it)
    with frame(at((0, 0.82, -2.33))):   # the winch: a drum of wire between two ends, its motor, the fairlead ahead
        if hi():
            cyl('gear', (-0.172, 0, 0), (0.172, 0, 0), 0.036, None, 24, 0.002)
            for k in range(2): sweep('steel', [(-0.15 + 0.3 * t, math.cos(t * 26 * math.tau) * (0.0405 + k * 0.0105), math.sin(t * 26 * math.tau) * (0.0405 + k * 0.0105)) for t in [i / 520 for i in range(521)]], circ(0.0056, 6))
        else: cyl('steel', (-0.165, 0, 0), (0.165, 0, 0), 0.06, None, 20)
        for e in (-1, 1): lathe('gear', [(0.03, 0), (0.082, 0), (0.086, 0.004), (0.086, 0.012), (0.075, 0.016)] + ([(0.075, 0.09), (0.068, 0.098), (0, 0.098)] if e > 0 else [(0.07, 0.06), (0.05, 0.068), (0, 0.068)]), along((e * 0.16, 0, 0), (e, 0, 0)), 36)
        if hi():
            [bolt((0.26, math.cos(a) * 0.05, math.sin(a) * 0.05), OUT, 0.006, 'gear', False) for a in [i / 6 * math.tau for i in range(6)]]; box('gear', (0, 0.093, 0.0), (0.48, 0.016, 0.05), 0.004); box('gear', (0, -0.086, 0), (0.5, 0.012, 0.13), 0.003)
            for y in (-0.022, 0.022): cyl('steel', (-0.11, y - 0.05, -0.115), (0.11, y - 0.05, -0.115), 0.0125, None, 18, 0.001)
            for e in (-1, 1): cyl('steel', (e * 0.118, -0.12, -0.118), (e * 0.118, 0.02, -0.118), 0.0125, None, 18, 0.001)
            tube('steel', [(0.02, -0.045, -0.06), (0.02, -0.05, -0.13), (0.02, -0.09, -0.15)], 0.006, 0.02, 8); sweep('gear', fillet([(0.02, -0.09, -0.15), (0.02, -0.135, -0.152), (0.02, -0.165, -0.135), (0.02, -0.16, -0.1), (0.02, -0.125, -0.105)], 0.018, 5), circ(0.0085, 10))
        else: box('gear', (0, -0.04, -0.09), (0.28, 0.1, 0.05))
    tube('gear', [(-0.62, 0.7, -2.42), (-0.62, 1.37, -2.4), (0.62, 1.37, -2.4), (0.62, 0.7, -2.42)], 0.033, 0.11, 26) if kit.Q in (None, 0) else [rod('gear', a, b, 0.036, L(0, 4, 3)) for a, b in (((-0.62, 0.7, -2.42), (-0.62, 1.37, -2.4)), ((-0.62, 1.37, -2.4), (0.62, 1.37, -2.4)), ((0.62, 1.37, -2.4), (0.62, 0.7, -2.42)))]
    cyl('gear', (-0.62, 1.02, -2.41), (0.62, 1.02, -2.41), 0.026, None, 20, 0.001)
    for s in (-1, 1):
        with side(s):
            cyl('gear', (0.27, 0.72, -2.42), (0.27, 1.37, -2.4), 0.0215, None, 18, 0.001)
            if hi():
                prism('gear', rrect(0.12, 0.15, 0.012, 0.62, 0.68), 'z', -2.436, -2.425, 0.003); [bolt((0.62 + a * 0.044, 0.68 + b * 0.055, -2.436), FWD, 0.008, 'gear') for a in (-1, 1) for b in (-1, 1)]; [weld([Vector((x, y, -2.41)) + (Vector((math.cos(a), 0, math.sin(a))) if ax else Vector((0, math.cos(a), math.sin(a)))) * r for a in [i / 16 * math.tau for i in range(17)]], 0.006, 'gear') for x, y, r, ax in ((0.27, 1.045, 0.023, 1), (0.27, 1.0, 0.023, 1), (0.59, 1.02, 0.027, 0))]
            rod('gear', (0.62, 1.3, -2.4), (0.62, 1.12, -2.21), 0.013, L(5, 4, 3)) if not hi() and kit.Q == 0 else tube('gear', [(0.62, 1.3, -2.4), (0.62, 1.2, -2.21)], 0.0135, 0.01, 16) if hi() else None
            if kit.Q == 0: bar('gear', [(0.765, 0.7, -2.42), (0.765, 0.682, -2.49), (0.8, 0.675, -2.515), (0.835, 0.682, -2.49), (0.835, 0.7, -2.42)], 0.02, 0.02, 0, up=UP)
            if hi(): shackle((0.8, 0.7, -2.44), (0, -0.25, -1), 0.07, 0.0115, 0.085); [prism('gear', round_poly([(-2.425, 0.665), (-2.47, 0.675), (-2.475, 0.725), (-2.425, 0.735)], 0.012), 'x', 0.8 + e * 0.02 - 0.006, 0.8 + e * 0.02 + 0.006, 0.002) for e in (-1, 1)]

# ---- the cage over it, the gun's arm, the aerial ------------------------------------------------------------------------------------------------------------
def cage():
    r = 0.036; T_ = lambda P, q, b, n: tube('gear', P, q, b, n) if kit.Q in (None, 0) else [rod('gear', a, c, q * 1.05, L(0, 4, 3)) for a, c in zip(P, P[1:])]
    T_([(-0.86, YB, 0.6), (-0.86, 2.12, 0.6), (0.86, 2.12, 0.6), (0.86, YB, 0.6)], r, 0.15, 26)
    for s in (-1, 1):
        with side(s):
            T_([(0.82, 2.11, 0.6), (0.84, 1.9, 1.3), (0.86, YB, 1.98)], r * 0.9, 0.25, 22); T_([(0.82, 2.11, 0.6), ws(0.86, 0.605, 0.03)], r * 0.9, 0.0, 22)
            if hi():
                cyl('gear', (0.86, 1.72, 0.6), (0.851, 1.72, 1.56), 0.0175, None, 16, 0.001)
                for z in (0.6, 1.98): prism('gear', rrect(0.1, 0.13, 0.012, 0.86, z), 'y', YB + 0.024, YB + 0.034, 0.002); [bolt((0.86 + a * 0.036, YB + 0.034, z + b * 0.05), UP, 0.0065, 'gear') for a in (-1, 1) for b in (-1, 1)]; weld([(0.86 + math.cos(a) * r, YB + 0.036, z + math.sin(a) * r) for a in [i / 20 * math.tau for i in range(21)]], 0.007, 'gear')
                p = ws(0.86, 0.597, 0.02); n = LEAN @ Vector(AFT); lathe('gear', [(0, 0), (0.044, 0), (0.044, 0.009), (0.036, 0.016), (0.03, 0.018)], along(p, n), 32)   # the rail's end, in a flange on the screen's frame
                q = ws(0.86, 0.535, 0.02); box('gear', q + n * 0.004, (0.06, 0.05, 0.008), 0.003, LEAN); [bolt(q + n * 0.008 + Vector((e * 0.018, 0, 0)), n, 0.006, 'gear') for e in (-1, 1)]
                for a, b in (((0.85, 2.02, 0.6), (0.74, 2.115, 0.6)),): prism('gear', [(0.845, 2.0), (0.74, 2.105), (0.79, 2.115), (0.84, 2.07)], 'z', 0.594, 0.606, 0.002)
            # the aerial's base on the right-hand stay: an insulator, a spring
    cyl('gear', (-0.86, 1.78, 0.6), (0.86, 1.78, 0.6), 0.0245, None, 20, 0.001)
    for s in (-1, 1):
        with side(s): cyl('gear', (0.3, 2.12, 0.6), (0.02, 2.19, 0.36), 0.0175, None, 14, 0.001)
    T_([(0, 2.12, 0.6), (0, 2.195, 0.42), (0, 2.195, 0.25)], 0.038, 0.06, 26); lathe('gear', [(0, -0.075), (0.05, -0.072), (0.054, -0.066), (0.054, 0.024), (0.05, 0.03), (0.036, 0.033), (0.036, 0.05), (0, 0.05)], along((0, 2.2, 0.25), UP), 36)   # the arm the gun turns on
    if hi():
        [prism('gear', [(0.6, 2.1), (0.42, 2.165), (0.42, 2.18), (0.6, 2.13)], 'x', x - 0.004, x + 0.004, 0.0015) for x in (-0.03, 0.03)]; tube('gear', [(0.05, 2.19, 0.25), (0.085, 2.19, 0.25), (0.095, 2.17, 0.25)], 0.0065, 0.012, 10); ball('grip', (0.1, 2.16, 0.25), 0.012, 14); lathe('steel', [(0.011, 0), (0.011, 0.012), (0, 0.012)], along((0, 2.2, 0.197), FWD), 6)
        weld([(math.cos(a) * 0.04, 2.128 + math.sin(a) * 0.03, 0.565) for a in [i / 18 * math.tau for i in range(19)]], 0.008, 'gear')
    box('gear', (0.86, 1.545, 1.75), (0.085, 0.09, 0.085), 0.01); [box('gear', (0.86, 1.6, 1.79), (0.05, 0.05, 0.04), 0.004)] if hi() else None
    lathe('rubber', [(0.034, 0), (0.034, 0.02), (0.022, 0.032), (0.03, 0.045), (0.02, 0.058), (0.026, 0.07), (0.016, 0.082), (0.014, 0.1)], along((0.86, 1.59, 1.75), UP), 28)
    if kit.Q in (None, 0): cyl('gear', (0.86, 1.68, 1.75), (0.86, 2.02, 1.75), 0.0135, 0.0095, 16, 0.002)
    else: rod('gear', (0.86, 1.4, 1.75), (0.86, 2.02, 1.75), L(0, 0.018, 0.03), 3)
    if hi(): sweep('steel', [(0.86 + math.cos(t * 9 * math.tau) * 0.0165, 1.69 + t * 0.09, 1.75 + math.sin(t * 9 * math.tau) * 0.0165) for t in [i / 160 for i in range(161)]], circ(0.0032, 7)); tube('rubber', [(0.86, 1.52, 1.79), (0.85, 1.46, 1.83), (0.82, 1.38, 1.85), (0.82, 1.2, 1.8)], 0.0055, 0.04, 8)

# ---- the steering wheel, the machine gun ----------------------------------------------------------------------------------------------------------------
def swheel():
    """rim, three sprung spokes, the boss with its horn button; its axis z, the driver's side +z"""
    ring('grip', (0, 0, 0), AFT, 0.185, 0.0155, 72 if hi() else L(20, 12, 8), 14); lathe('gear', [(0, -0.05), (0.036, -0.05), (0.042, -0.03), (0.042, 0.004), (0.036, 0.013), (0.026, 0.016), (0, 0.016)], None, 32)
    for a in (90, 210, 330):
        with frame(rz(math.radians(a))):
            if hi(): [tube('steel', [(0.034, e * 0.008, -0.014), (0.1, e * 0.011, -0.01), (0.176, e * 0.008, 0)], 0.0038, 0.05, 10) for e in (-1, 0, 1)]; box('gear', (0.172, 0, -0.002), (0.022, 0.036, 0.014), 0.004)
            else: rod('gear', (L(0.028, 0.028, 0), 0, -0.01), (0.182, 0, -0.002), 0.011, L(4, 3, 3))
    if hi(): lathe('dark', [(0.019, 0.014), (0.019, 0.02), (0.015, 0.023), (0, 0.024)], None, 28); [ring('grip', (math.cos(a) * 0.185, math.sin(a) * 0.185, 0), (-math.sin(a), math.cos(a), 0), 0.0155, 0.0022, 20, 6) for a in [i / 48 * math.tau for i in range(48)]]
def hmg():
    """the heavy machine gun on its cradle: the pivot at the origin, the bore along -z at y 0.06; with its box and its shield"""
    if hi():
        for s in (-1, 1): prism('gear', [(-0.155, 0.0), (0.355, 0.0), (0.355, 0.1), (-0.155, 0.1)], 'x', s * 0.0425 - 0.0045, s * 0.0425 + 0.0045, 0.0018); [rivet((s * 0.047, y, z), (s, 0, 0), 0.0045, 'gear') for z in (-0.13, -0.05, 0.12, 0.22, 0.32) for y in (0.014, 0.084)]
        box('gear', (0, 0.05, 0.1), (0.08, 0.092, 0.5), 0.003); box('gear', (0, 0.048, -0.165), (0.082, 0.09, 0.03), 0.006, None, None, 3); box('gear', (0, 0.05, 0.36), (0.09, 0.106, 0.014), 0.004)
        prism('gear', round_poly([(-0.13, 0.1), (0.2, 0.1), (0.2, 0.114), (0.05, 0.121), (-0.1, 0.121), (-0.13, 0.112)], 0.006), 'x', -0.049, 0.049, 0.003); hinge((-0.04, 0.115, -0.132), (0.04, 0.115, -0.132), UP, 0.006, 3, 'gear'); lathe('gear', [(0.011, 0), (0.011, 0.006), (0.007, 0.008), (0, 0.008)], along((0.0, 0.114, 0.17), UP), 18)
        [box('gear', (-0.02 + i * 0.02, 0.1222, -0.02), (0.006, 0.0035, 0.16), 0.0012) for i in range(3)]
        lathe('steel', [(0.0125, 0.0), (0.0195, 0.0), (0.0195, 0.52), (0.0165, 0.56), (0.0165, 0.86)], along((0, 0.06, -0.16), FWD), 36)
        # the jacket: a tube in rings with long slots between them
        for i in range(8): z = -0.185 - i * 0.0625; lathe('gear', [(0.0345, 0), (0.037, 0.0015), (0.037, 0.0135), (0.0345, 0.015), (0.03, 0.015), (0.03, 0), (0.0345, 0)], along((0, 0.06, z), FWD), 36)
        for k in range(8): a = (k + 0.5) / 8 * math.tau; box('gear', (math.cos(a) * 0.0325, 0.06 + math.sin(a) * 0.0325, -0.41), (0.0045, 0.0115, 0.46), 0.0012, rz(a))
        lathe('gear', [(0.03, 0), (0.0375, 0.004), (0.0375, 0.03), (0.026, 0.036), (0.0195, 0.036)], along((0, 0.06, -0.625), FWD), 36)
        lathe('gear', [(0.0165, 0), (0.026, 0.004), (0.0275, 0.012), (0.0335, 0.098), (0.0325, 0.102), (0.029, 0.102), (0.018, 0.05), (0.008, 0.04), (0, 0.04)], along((0, 0.06, -1.0), FWD), 32); [box('dark', (math.cos(a) * 0.0285, 0.06 + math.sin(a) * 0.0285, -1.055), (0.0075, 0.007, 0.052), 0.0, rz(a)) for a in [i / 6 * math.tau for i in range(6)]]
        # sights: a leaf with its wheel, a hooded post
        box('gear', (0, 0.104, 0.29), (0.044, 0.024, 0.05), 0.003); [box('gear', (e * 0.013, 0.142, 0.3), (0.0045, 0.062, 0.006), 0.0015) for e in (-1, 1)]; box('gear', (0, 0.15, 0.301), (0.034, 0.012, 0.007), 0.002); lathe('gear', [(0.0095, 0), (0.0095, 0.009), (0, 0.009)], along((0.014, 0.15, 0.3), OUT), 20); box('gear', (0, 0.175, 0.3), (0.03, 0.005, 0.006), 0.0015)
        box('gear', (0, 0.08, -0.978), (0.016, 0.02, 0.022), 0.003); box('gear', (0, 0.104, -0.978), (0.0035, 0.034, 0.0045), 0.001); ring('gear', (0, 0.108, -0.978), AFT, 0.0165, 0.0018, 28, 8)
        # cocking handle and its slide, back plate, spade grips, the butterfly
        box('gear', (0.051, 0.05, 0.05), (0.01, 0.02, 0.24), 0.0025); cyl('gear', (0.05, 0.05, 0.02), (0.098, 0.05, 0.02), 0.0085, None, 16, 0.002); lathe('gear', [(0.0085, 0), (0.0125, 0.004), (0.0125, 0.012), (0, 0.014)], along((0.094, 0.05, 0.02), OUT), 18)
        for s in (-1, 1): tube('gear', [(s * 0.034, 0.088, 0.365), (s * 0.06, 0.088, 0.415), (s * 0.06, -0.032, 0.415), (s * 0.034, -0.01, 0.365)], 0.0065, 0.015, 12); lathe('wood', [(0.0065, 0), (0.0145, 0.006), (0.0165, 0.035), (0.0155, 0.07), (0.0125, 0.092), (0.0065, 0.096)], along((s * 0.06, -0.02, 0.415), UP), 20)
        prism('gear', [(-0.034, 0.03), (0.034, 0.03), (0.026, 0.055), (0.008, 0.05), (0, 0.06), (-0.008, 0.05), (-0.026, 0.055)], 'z', 0.374, 0.381, 0.002); cyl('gear', (0, 0.044, 0.364), (0, 0.044, 0.386), 0.0065, None, 14, 0.001)
        # the cradle: cheeks, the pins through them, the elevating stay
        box('gear', (0, -0.012, 0.03), (0.09, 0.022, 0.32), 0.004); [prism('gear', round_poly([(-0.07, 0.028), (0.09, 0.028), (0.05, -0.066), (-0.035, -0.066)], 0.012), 'x', s * 0.055 - 0.005, s * 0.055 + 0.005, 0.0025) for s in (-1, 1)]; cyl('steel', (-0.074, 0.0, -0.045), (0.074, 0.0, -0.045), 0.0075, None, 16, 0.002); cyl('steel', (-0.074, 0.0, 0.07), (0.074, 0.0, 0.07), 0.0075, None, 16, 0.002)
        box('gear', (0, -0.052, 0.008), (0.11, 0.03, 0.09), 0.006); lathe('gear', [(0.031, -0.145), (0.031, -0.075), (0.042, -0.068), (0.042, -0.055), (0, -0.055)], at((0, 0, 0), rx(-math.pi / 2)), 32); ball('steel', (0.075, 0.0, 0.07), 0.009, 12)
    else:
        box('gear', (0, 0.05, 0.1), (0.09, 0.105, 0.53)); prism('gear', [(-0.13, 0.095), (0.2, 0.095), (0.2, 0.114), (0.05, 0.121), (-0.1, 0.121), (-0.13, 0.11)], 'x', -0.049, 0.049) if kit.Q == 0 else box('gear', (0, 0.11, 0.03), (0.098, 0.022, 0.32)); n = L(14, 7, 4)
        kit.lathe_as('gear', [(0.0375, 0), (0.0375, 0.495), (0.026, 0.503), (0.0175, 0.505), (0.0165, 0.84), (0.0265, 0.846), (0.0335, 0.94), (0.0285, 0.942), (0.008, 0.88), (0, 0.88)] if kit.Q == 0 else [(0.0365, 0), (0.0365, 0.5), (0.0185, 0.51), (0.0185, 0.84), (0.03, 0.85), (0.033, 0.94), (0, 0.92)] if kit.Q < 2 else [(0.033, 0), (0.033, 0.5), (0.024, 0.52), (0.024, 0.94), (0, 0.94)], along((0, 0.06, -0.16), FWD), n)
        if kit.Q == 0: box('gear', (0, 0.102, 0.29), (0.044, 0.028, 0.05)); [rod('gear', (s * 0.013, 0.112, 0.3), (s * 0.013, 0.176, 0.3), 0.0045, 3) for s in (-1, 1)]; [rod('gear', (-0.017, y, 0.3), (0.017, y, 0.3), 0.005, 3) for y in (0.15, 0.174)]; rod('gear', (0, 0.07, -0.978), (0, 0.124, -0.978), 0.0055, 3); [rod('wood', (s * 0.06, -0.025, 0.415), (s * 0.06, 0.09, 0.415), 0.0155, 6) for s in (-1, 1)]; [rod('gear', (s * 0.03, y + 0.004, 0.36), (s * 0.062, y, 0.418), 0.0085, 4) for s in (-1, 1) for y in (-0.024, 0.088)]; rod('gear', (0.045, 0.05, 0.02), (0.107, 0.05, 0.02), 0.011, 5)
        if kit.Q == 0: prism('gear', [(-0.07, 0.028), (0.09, 0.028), (0.05, -0.066), (-0.035, -0.066)], 'x', -0.06, 0.06); box('gear', (0, -0.014, 0.03), (0.09, 0.03, 0.32)); [rod('steel', (-0.074, 0.0, z), (0.074, 0.0, z), 0.0085, 5) for z in (-0.045, 0.07)]
        if kit.Q < 2: box('gear', (0, -0.028, 0.02), (0.12, 0.08, 0.17)) if kit.Q else None; kit.lathe_as('gear', [(0.032, -0.145), (0.032, -0.06)], at((0, 0, 0), rx(-math.pi / 2)), L(10, 5))
        else: rod('gear', (0, 0, 0), (0, -0.16, 0), 0.045, 3)
def feed():
    # the ammunition: a tin on a bracket at the left, the belt over its feed lip
    with frame(at((-0.14, -0.105, -0.02))): ammo(Matrix.Identity(4), 0.11, 0.19, 0.3, 'olive', '12.7 MM\n100 LINKED')
    box('gear', (-0.12, -0.112, -0.02), (0.15, 0.012, 0.22), 0.003)
    if hi():
        for i in range(9):   # rounds in their links, up out of the tin and into the feed
            t = i / 8; x, y = -0.128 + t * 0.088, 0.088 + math.sin(t * math.pi) * 0.022 - t * 0.012; lathe('steel', [(0, 0), (0.0095, 0.002), (0.0095, 0.082), (0.0065, 0.092), (0.0062, 0.1), (0.004, 0.118), (0, 0.126)], along((x, y, 0.03), FWD), 14); lathe('gear', [(0.0105, 0.02), (0.0105, 0.05)], along((x, y, 0.03), FWD), 14)
        prism('gear', [(-0.09, 0.078), (-0.04, 0.08), (-0.04, 0.074), (-0.09, 0.072)], 'z', -0.11, 0.06, 0.0015)
    elif kit.Q == 0: box('steel', (-0.085, 0.092, -0.02), (0.1, 0.022, 0.12))
def gun():
    hmg(); feed()
    # the shield: two bent plates either side of the barrel, a stay to the cradle
    O = [(-0.32, -0.02), (-0.32, 0.3), (-0.2, 0.42), (-0.06, 0.42), (-0.06, 0.2), (0.06, 0.2), (0.06, 0.42), (0.2, 0.42), (0.32, 0.3), (0.32, -0.02), (0.07, -0.02), (0.07, 0.11), (-0.07, 0.11), (-0.07, -0.02)]
    with stand(): prism('paint', round_poly(O, 0.012, 3) if hi() else O, 'z', -0.2, -0.189, 0.002)
    box('gear', (0, 0.0, -0.172), (0.2, 0.03, 0.05), 0.005) if kit.Q in (None, 0) else rod('gear', (0, 0.02, -0.15), (0, 0.02, -0.196), 0.045, 4)
    if hi():
        for s in (-1, 1): swage([(s * 0.265, 0.02, -0.2), (s * 0.265, 0.27, -0.2)], 0.024, 0.005, up=FWD); [bolt((s * 0.084, y, -0.2), FWD, 0.0085) for y in (-0.004, 0.09)]; [bolt((s * x, y, -0.2), FWD, 0.0065) for x, y in ((0.2, 0.0), (0.3, 0.13), (0.12, 0.39))]; prism('gear', [(-0.186, 0.05), (-0.12, 0.016), (-0.12, 0.0), (-0.186, 0.0)], 'x', s * 0.085 - 0.004, s * 0.085 + 0.004, 0.0015); handle((s * 0.24, 0.2, -0.189), (s * 0.24, 0.31, -0.189), AFT, 0.03, 0.006, 'gear')

# ---- what's written on it ------------------------------------------------------------------------------------------------------------
def marks():
    if not hi(): return
    def wrote(t, p, x, y, size, mat='stencil'): text(mat, t, lay(p, x, y), size, 0.0008)
    for s in (-1, 1):
        a = (0, 0, -s); wrote('27', (W, 0.985, 0.28) if s > 0 else (-W, 1.125, 1.5), a, UP, 0.2); wrote('LIFT HERE', (s * W, 0.9, -0.78), a, UP, 0.026)
    wrote('27', (-0.34, 1.33, ZT - 0.002), OUT, UP, 0.12); wrote('NO RIDERS', (0.34, 1.335, ZT - 0.002), OUT, UP, 0.042); wrote('DIESEL', (-W, 1.035, 1.96), AFT, UP, 0.03); wrote('MAX 80 KM/H', (0.45, 1.352, -0.6895), OUT, UP, 0.018)

def parts():
    with joint('body'): tub(); wings(); bonnet(); grille(); scuttle(); screen(); seats(); stowage(); tailgate(); under(); prow(); cage(); marks()
    for name, make in (('wheel', wheel), ('swheel', swheel), ('gun', gun)):
        with joint(name): make()
def build(): parts(); return kit.finish()

def dress(P, give=None):
    """paint.py's materials, with the exhaust's scorched steel"""
    if not hasattr(P, 'ground'):
        P.ground = P.surface; P.LIFT.update(body=0.0, wheel=0.43, swheel=1.55, gun=2.3)
        def surface(t, n):
            if n == 'burnt': f = t.noise(7, 5, 0.65); g = t.noise(40, 4, 0.7); return t.mix(t.step(f, 0.35, 0.7), (0.112, 0.085, 0.07), (0.05, 0.044, 0.04)), 0.0, t.add(0.5, t.mul(g, 0.3)), 0.6, t.mul(g, 0.3)
            return P.ground(t, n)
        P.surface = surface
    P.dress(give)
def assemble(by, B, aim=(0.0, 0.0), wheels=WHEELS, spare=(at(SPARE) @ ry(-math.pi / 2))):
    """its parts at their joints, for a picture (B: the game's axes to Blender's)"""
    import bpy
    def place(j, M, first):
        for o in by.get(j, ()):   # (the far level has no such thing as a steering wheel)
            c = o if first else o.copy()
            if not first: bpy.context.scene.collection.objects.link(c)
            c.matrix_world = B @ M @ B.inverted()
    place('swheel', at(WHEEL) @ rx(-0.9), True); place('gun', at(MG) @ ry(aim[0]) @ rx(aim[1]), True)
    for i, p in enumerate(wheels): place('wheel', at(p) @ (ry(math.pi) if p[0] < 0 else Matrix.Identity(4)) @ rx(i * 0.7), i == 0)
    place('wheel', spare, False)

if __name__ == '__main__':
    from air import save
    save(build)
