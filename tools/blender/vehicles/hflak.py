"""The hill bunkers' heavy flak at full detail and as the game's levels, for both sides: an armoured drum under a shallow dome on a
concrete collar on the pillbox's roof, a long 88 mm gun, and its gunner's post in the room below. The game's fixed points (writeVehicle's
type 14 in public/js/models.js, VDEF[14] in shared/vehicles.js): the roof y 0, the turret's foot TURRET, the gun's pivot GUN in it,
the periscope's head SCOPE (its grips where main.js puts the gunner's hands). The gun swings from level to 83 degrees up through a slot in
the drum and the dome; a round shield about its pivot goes with it and fills the slot at any angle. The barrel runs back in its cradle."""
import math, sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *
from air import L, lay, rod, rrect, strap, slab, tri
from hc import riv
import kit

UP, FWD, AFT, OUT = (0, 1, 0), (0, 0, -1), (0, 0, 1), (1, 0, 0)
TURRET, GUN, SCOPE = (0, 0.38, 0), (0, 0.92, -0.25), (1.6, -1.93, 0)
JOINTS = {'base': (0, 0, 0), 'turret': TURRET, 'gun': GUN, 'barrel': GUN, 'post': (1.6, -3.25, 0), 'scope': SCOPE}
LIT, MAIN = {'mark': 'mark'}, 'base'   # the side's stripe on the drum: a mesh of its own, in its colour
SETTLE, CAMO, ROUND, CAPS = (0.03, 0.05, 0.16), 'vael', 1.4, 0.05
DENS = {'dark': 0.3, 'base': 0.8, 'post': 0.55, 'scope': 0.8, 'barrel': 0.9, 'race': 0.6}
FLOOR = 0.0
VIEWS = dict(front=((6.2, 3.2, -8.8), (0, 1.0, -1.6), 35), rear=((-4.2, 3.2, 5.4), (0, 1.05, 0), 38), side=((11.5, 1.8, -2.0), (0, 1.0, -2.0), 38), slot=((1.9, 2.6, -3.4), (0, 1.25, -0.8), 45), roof=((1.9, 4.2, 2.6), (0.1, 1.6, 0), 42), muzzle=((1.4, 2.0, -7.2), (0, 1.5, -5.4), 45), foot=((2.7, 0.9, 2.4), (0.6, 0.45, 0.7), 45), chin=((1.7, 0.75, -2.7), (0.4, 0.35, -1.3), 50), post=((0.4, -1.5, -1.9), (1.6, -2.1, 0), 40), high=((1.6, 3.4, 2.4), (0, 1.5, -0.4), 40))
WALL = [(1.375, 0.0), (1.375, 1.07), (1.355, 1.105), (1.31, 1.125)]
DOME = [(1.31, 1.125), (1.2, 1.235), (1.02, 1.345), (0.78, 1.445), (0.5, 1.51), (0.25, 1.54), (0.0, 1.55)]
W, ZB, YB, SH = 0.31, 0.16, 0.40, 0.575   # the slot: half as wide, how far back, its sill; the shield's radius
Y_ = rx(-math.pi / 2)   # (what's turned round Z stood upright)

def slotted(mat, prof, n, w=W, zb=ZB, yb=YB, out=0.0):
    """a profile turned about the upright, without what lies in the slot"""
    bm = bmesh.new(); rows = []
    for r, h in prof:
        if r < 1e-6: rows.append([bm.verts.new((0, h, 0))]); continue
        rows.append([bm.verts.new((math.sin(i / n * math.tau) * (r + out), h, math.cos(i / n * math.tau) * (r + out))) for i in range(n)])
    for a, c in zip(rows, rows[1:]):
        for i in range(n):
            j = (i + 1) % n; bm.faces.new((a[i], a[j], c[j], c[i]) if len(c) > 1 else (a[i], a[j], c[0]))
    def cut_(p, no, keep):
        fs = [f for f in bm.faces if keep(f.calc_center_median(), f)]; ge = set(fs)
        for f in fs: ge.update(f.edges); ge.update(f.verts)
        bmesh.ops.bisect_plane(bm, geom=list(ge), dist=1e-5, plane_co=p, plane_no=no)
    lo = lambda f, k: min(v.co[k] for v in f.verts); hi_ = lambda f, k: max(v.co[k] for v in f.verts)
    near = lambda c, f: lo(f, 2) < zb and hi_(f, 1) > yb and lo(f, 0) < w and hi_(f, 0) > -w
    for s in (-1, 1): cut_((s * w, 0, 0), (1, 0, 0), near)
    inx = lambda f: lo(f, 0) > -w - 1e-4 and hi_(f, 0) < w + 1e-4
    cut_((0, 0, zb), (0, 0, 1), lambda c, f: inx(f) and hi_(f, 1) > yb); cut_((0, yb, 0), (0, 1, 0), lambda c, f: inx(f) and lo(f, 2) < zb)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if inx(f) and hi_(f, 2) < zb + 1e-4 and lo(f, 1) > yb - 1e-4], context='FACES')
    put_bm(mat, bm)
def over(x, prof=WALL + DOME[1:], k=1.0):
    """the slot's edge: from its sill up the front and over the dome, at x across (k: how much of the radius a shell of few sides has at its flats)"""
    prof = [(r * k, h) for r, h in prof]; P = [(x, h, -math.sqrt(r * r - x * x)) for r, h in prof if h > YB and r > abs(x)]
    P = [(x, YB, -math.sqrt(prof[0][0] ** 2 - x * x))] + P; f = lambda z: next(b[1] + (a[1] - b[1]) * (math.hypot(x, z) - b[0]) / (a[0] - b[0]) for a, b in zip(prof[1:], prof[2:]) if b[0] <= math.hypot(x, z) <= a[0] and a[0] > b[0])
    return [p for p in P if p[2] < -0.02] + [(x, f(0.0), 0.0), (x, f(ZB), ZB)]
def turret():
    n = 96 if hi() else L(28, 16, 9); prof = WALL + DOME[1:] if hi() else L(WALL[:2] + [DOME[0], DOME[1], DOME[3], DOME[4], DOME[6]], [(1.375, 0), (1.375, 1.07), DOME[1], DOME[3], (0, 1.55)], [(1.375, 0), (1.375, 1.09), (0.78, 1.445), (0, 1.55)])
    slotted('paint', prof, n); k = 1.0 if hi() else math.cos(math.pi / n)
    for s in (-1, 1):   # the slot's walls, its back and sill
        P = over(s * W, prof, k); v = P + [(s * W, 0.30, ZB)]; tri(v, [tuple(range(len(v)))], (-s, 0, 0), 'race')
    a, b = over(-W, prof, k), over(W, prof, k); top = [over(x, prof, k)[-1] for x in np.linspace(-W, W, 9 if hi() else L(9, 5, 5))]; tri([*top, (W, 0.3, ZB), (-W, 0.3, ZB)], [tuple(range(len(top) + 2))], FWD, 'race')   # (its top as the dome runs over it)
    tri([a[0], b[0], (W, 0.3, ZB), (-W, 0.3, ZB)], [(0, 1, 2, 3)], UP, 'race')
    for s in (-1, 1):
        with side(s):
            # the coaming along the slot, a raised lip of armour
            if hi():
                P = resample([Vector(p) for p in over(W + 0.045)], 0.03); N = []
                for i, p in enumerate(P): t = (P[min(i + 1, len(P) - 1)] - P[max(i - 1, 0)]).normalized(); N.append(Vector((1, 0, 0)).cross(t).normalized()); N[-1] *= 1 if N[-1].dot(p - Vector((0, 0.6, 0))) > 0 else -1
                strap('paint', P, N, slab(0.09, 0.035, 0.008, -0.02)); [bolt(P[i] + N[i] * 0.036, N[i], 0.0125) for i in range(9, len(P) - 1, 5)]
            # the mantlet: a block of armour each side of the slot
            q = [(-1.02, 0.235), (-1.47, 0.235), (-1.51, 0.28), (-1.51, 1.02), (-1.38, 1.2), (-1.0, 1.225)]; prism('paint', q, 'x', W, 0.58, 0.02, 4)
            if hi():
                [bolt((0.581, y, z), OUT, 0.017) for y, z in ((0.32, -1.42), (0.32, -1.24), (0.95, -1.43), (1.08, -1.3), (0.63, -1.43))]; [bolt((x, y, -1.511), FWD, 0.015) for x in (0.37, 0.52) for y in (0.34, 0.65, 0.95)]
                with frame(at((0.445, 1.21, -1.18))): eye((0, -0.005, 0), UP, OUT, 0.042, 0.013)
            # the sighting ports beside it: a hooded slit
            a = 0.62; M = at((0, 0, 0)) @ ry(-a)
            with frame(M):
                box('paint', (0, 0.82, -1.375), (0.27, 0.17, 0.06), 0.014, seg=3); box('dark', (0, 0.82, -1.402), (0.18, 0.05, 0.012), 0.004); prism('paint', [(-1.36, 0.905), (-1.36, 0.925), (-1.47, 0.895), (-1.465, 0.88)], 'x', -0.14, 0.14, 0.004)
                if hi(): [bolt((x, y, -1.406), FWD, 0.009) for x in (-0.115, 0.115) for y in (0.76, 0.88)]
    if hi():   # the lip across its back
        y = over(0.0)[-1][1]; strap('paint', [Vector((x, y + (over(abs(x) if abs(x) > 1e-3 else 0.0)[-1][1] - y), ZB + 0.03)) for x in np.linspace(-0.40, 0.40, 9)], [Vector((x * 0.1, 1, 0.08)).normalized() for x in np.linspace(-0.40, 0.40, 9)], slab(0.075, 0.035, 0.008, -0.03))
    # the block under the slot, joining the two
    prism('paint', [(-1.2, 0.06), (-1.47, 0.09), (-1.51, 0.14), (-1.51, 0.34), (-1.2, 0.39)], 'x', -0.572, 0.572, 0.018, 3)
    if hi(): [bolt((x, 0.17, -1.511), FWD, 0.015) for x in (-0.5, -0.25, 0, 0.25, 0.5)]
    # the drum's foot: a flange with its bolts; the plates' seams
    with frame(Y_):
        if hi(): lathe('paint', [(1.37, -0.005), (1.425, 0.0), (1.425, 0.07), (1.42, 0.085), (1.37, 0.09)], None, 96)
        elif kit.Q < 1: kit.lathe_as('paint', [(1.425, 0.0), (1.425, 0.07), (1.36, 0.09)], None, n)
    if hi():
        for i in range(24): a = (i + 0.5) / 24 * math.tau; bolt((math.sin(a) * 1.399, 0.088, math.cos(a) * 1.399), UP, 0.0125)
        for a in (0.98, 1.62, 2.3, math.pi, -2.3, -1.62, -0.98):   # (from ahead, round either way)
            f = lambda r, h: (math.sin(a) * r, h, -math.cos(a) * r); weld([f(1.377, 0.09), f(1.377, 1.06)], 0.011); weld([f(r + 0.003, h + 0.003) for r, h in DOME[:5]], 0.010)
        weld([(math.sin(a) * 1.335, 1.122, -math.cos(a) * 1.335) for a in np.linspace(0.5, math.tau - 0.5, 90)], 0.013)
    # the stripe in the side's colour, on both flanks
    for s in (-1, 1):
        with side(s):
            m = 16 if hi() else L(5, 3, 1); A = np.linspace(-0.48, 0.16, m + 1); r = 1.375 + (0.004 if hi() else L(0.006, 0.012, 0.0)); r = r if hi() or kit.Q < 2 else 1.40
            v = [(math.cos(a) * r, y, -math.sin(a) * r) for a in A for y in (0.70, 0.88)]; tri(v, [(2 * i, 2 * i + 2, 2 * i + 3, 2 * i + 1) for i in range(m)], OUT, 'mark')
            # a grab rail above it, rungs up the drum's side at the back
            if hi() or kit.Q == 0:
                with stand(0): tube('paint', [(math.cos(a) * rr, 0.99, -math.sin(a) * rr) for a, rr in ((0.12, 1.37), (0.12, 1.43), (-0.02, 1.435), (-0.16, 1.435), (-0.3, 1.435), (-0.3, 1.37))], 0.0125, 0.03, 12)
    # the crew's door at the back, its hinges, handle and drip rail; the rungs beside it
    with own():
        with frame(at((0, 0, 0)) @ ry(-0.28)):
            box('paint', (0, 0.56, 1.366), (0.56, 0.78, 0.07), 0.03, seg=4); box('paint', (0, 0.975, 1.375), (0.66, 0.03, 0.09), 0.01)
            if hi():
                for y in (0.3, 0.82): cyl('gear', (-0.3, y - 0.07, 1.405), (-0.3, y + 0.07, 1.405), 0.019, None, 20); box('paint', (-0.22, y, 1.405), (0.15, 0.06, 0.018), 0.005); [bolt((-0.18 + d, y, 1.413), AFT, 0.009) for d in (-0.02, 0.03)]
                lathe('gear', [(0.045, 0), (0.045, 0.012), (0.03, 0.02), (0.018, 0.022), (0.018, 0.05), (0, 0.052)], along((0.19, 0.56, 1.4), AFT), 28); bar('gear', [(0.19, 0.56, 1.44), (0.10, 0.50, 1.445)], 0.026, 0.014, up=(0, 0, 1)); lathe('glass', [(0.045, 0), (0.045, 0.008), (0, 0.01)], along((-0.02, 0.76, 1.402), AFT), 28); ring('paint', (-0.02, 0.76, 1.404), AFT, 0.052, 0.009, 32, 8)
                text('stencil', '88 MM', lay((0.0, 0.33, 1.4025), OUT, UP), 0.07)
        for i, y in enumerate((0.22, 0.48, 0.74, 1.0)):
            with frame(ry(0.42)):
                if hi() or kit.Q == 0:
                    with stand(0): tube('gear', [(-0.15, y, 1.36), (-0.15, y, 1.44), (0.15, y, 1.44), (0.15, y, 1.36)], 0.0135, 0.03, 12)
        # the cupola: a ring of blocks under its hatch, the periscope behind it
        with frame(at((0.55, 1.36, 0.5)) @ Y_):
            lathe('paint', [(0.33, 0.0), (0.33, 0.12), (0.305, 0.14), (0.30, 0.255), (0.315, 0.262), (0.315, 0.29), (0.29, 0.305), (0, 0.32)] if hi() else L([(0.33, -0.02), (0.31, 0.27), (0, 0.32)], [(0.33, -0.05), (0.31, 0.28), (0, 0.32)], [(0.33, -0.05), (0.3, 0.31), (0, 0.32)]), None, 56) if hi() or kit.Q < 2 else kit.lathe_as('paint', [(0.32, -0.05), (0.3, 0.31), (0, 0.32)], None, 5)
            if hi():
                for i in range(7): a = (i + 0.5) / 7 * math.tau; M = rz(a) @ at((0.306, 0, 0.197)); box('gear', (M @ Vector((0, 0, 0)))[:], (0.02, 0.16, 0.085), 0.005, rz(a)); box('glass', (M @ Vector((0.010, 0, 0)))[:], (0.006, 0.13, 0.056), 0.002, rz(a))
                hinge((-0.12, -0.3, 0.30), (0.12, -0.3, 0.30), (0, 0, 1), 0.018, 5); handle((-0.08, 0.16, 0.315), (0.08, 0.16, 0.315), (0, 0, 1), 0.045, 0.009); [bolt((math.cos(a) * 0.318, math.sin(a) * 0.318, 0.128), (0, 0, 1), 0.010) for a in np.linspace(0, math.tau, 17)[:-1]]
        box('gear', (0.55, 1.78, 0.5), (0.2, 0.24, 0.24), 0.02, seg=3); box('glass', (0.55, 1.82, 0.376), (0.15, 0.09, 0.012), 0.003)
        if hi(): prism('gear', [(0.36, 1.90), (0.36, 1.912), (0.63, 1.912), (0.63, 1.90)], 'x', 0.44, 0.66, 0.003); [bolt((0.55 + x, 1.68, 0.5 + z), UP, 0.009, 'gear') for x in (-0.12, 0.12) for z in (-0.13, 0.13)]
        # the ventilator's cap and a lifting eye each side of the dome, the case ejector behind on the left
        with frame(at((-0.6, 1.40, 0.42)) @ Y_): lathe('paint', [(0.12, -0.02), (0.12, 0.05), (0.19, 0.055), (0.195, 0.08), (0.17, 0.115), (0.09, 0.14), (0, 0.145)] if hi() else [(0.12, -0.03), (0.12, 0.05), (0.195, 0.06), (0.17, 0.115), (0, 0.145)], None, 44)
        with frame(ry(1.05)): box('paint', (0, 0.42, 1.37), (0.36, 0.30, 0.08), 0.02, seg=3); box('dark', (0, 0.40, 1.405), (0.24, 0.17, 0.02), 0.006); prism('paint', [(1.38, 0.53), (1.38, 0.555), (1.52, 0.47), (1.51, 0.452)], 'x', -0.15, 0.15, 0.004)
        for x, z in ((-0.95, -0.5), (0.95, -0.5), (-0.15, 1.05)):
            r = math.hypot(x, z); h = next(b[1] + (a[1] - b[1]) * (r - b[0]) / (a[0] - b[0]) for a, b in zip(DOME, DOME[1:]) if b[0] <= r <= a[0]); eye((x, h - 0.005, z), Vector((x * 0.45, 1, z * 0.45)), (z, 0, -x), 0.055, 0.017)

def gun():
    """about its pivot: the round shield that fills the slot, the cradle, the recoil gear over it"""
    M = along((-0.297, 0, 0), OUT); n = 72 if hi() else L(20, 12, 8)
    kit.lathe_as('paint', [(0, 0), (SH - 0.006, 0), (SH, 0.006), (SH, 0.588), (SH - 0.006, 0.594), (0, 0.594)] if hi() else L([(0.2, 0), (SH, 0), (SH, 0.594), (0.2, 0.594)], [(SH, 0), (SH, 0.594)], [(SH, 0), (SH, 0.594)]), M, n, math.pi / n)
    if hi():
        for x in (-0.245, 0.245): [riv((x, math.sin(a) * SH, math.cos(a) * SH), (0, math.sin(a), math.cos(a)), 0.011) for a in np.linspace(0, math.tau, 41)[:-1]]
        for x in (-0.292, 0.292): ring('rubber', (x, 0, 0), OUT, SH - 0.002, 0.009, 72, 8)
    # the collar on the shield, the cradle's sleeve with its ribs
    lathe('paint', [(0.285, 0.50), (0.285, 0.605), (0.27, 0.62), (0.235, 0.625), (0.225, 0.64), (0.22, 1.28), (0.235, 1.285), (0.235, 1.345), (0.215, 1.36), (0.142, 1.36)] if hi() else L([(0.285, 0.50), (0.285, 0.61), (0.22, 0.635), (0.22, 1.36), (0.142, 1.36)], [(0.27, 0.5), (0.22, 0.635), (0.22, 1.36), (0.10, 1.36)], [(0.22, 0.5), (0.22, 1.36), (0.05, 1.36)]), along((0, 0, 0), FWD), 48)
    if hi():
        [bolt((math.cos(a) * 0.255, math.sin(a) * 0.255, -0.622), FWD, 0.0125) for a in np.linspace(0, math.tau, 13)[:-1]]; [ring('paint', (0, 0, -z), FWD, 0.2235, 0.008, 48, 8) for z in (0.8, 0.98, 1.16)]; [bolt((math.cos(a) * 0.19, math.sin(a) * 0.19, -1.36), FWD, 0.01, 'gear') for a in np.linspace(0, math.tau, 11)[:-1]]; text('stencil', 'MAX +83', lay((0.2265, 0.0, -0.98), FWD, UP), 0.05)
    lathe('gear', [(0, 0.35), (0.082, 0.35), (0.082, 0.52), (0.092, 0.53), (0.092, 0.57), (0.082, 0.58), (0.082, 1.42), (0.09, 1.43), (0.09, 1.50), (0.075, 1.515), (0.062, 1.515), (0.062, 1.82), (0.05, 1.85), (0, 1.852)] if hi() else L([(0.082, 0.45), (0.082, 1.50), (0.06, 1.515), (0.06, 1.85), (0, 1.85)], [(0.08, 0.45), (0.075, 1.85), (0, 1.85)], [(0.08, 0.45), (0.07, 1.85), (0, 1.85)]), along((0, 0.29, 0), FWD), 32)
    for z in (-0.78, -1.22): prism('paint', [(-0.075, 0.18), (0.075, 0.18), (0.098, 0.30), (0.07, 0.375), (-0.07, 0.375), (-0.098, 0.30)], 'z', z - 0.028, z + 0.028, 0.008) if hi() or kit.Q < 1 else None
    if hi():
        for s in (-1, 1): tube('gear', [(s * 0.10, 0.33, -0.62), (s * 0.13, 0.30, -0.7), (s * 0.13, 0.22, -1.1), (s * 0.10, 0.19, -1.3)], 0.0085, 0.04, 10)
    # an elevation arc's guard under the sleeve
    prism('paint', [(-0.56, -0.19), (-1.0, -0.19), (-0.94, -0.27), (-0.6, -0.40), (-0.5, -0.40)], 'x', -0.06, 0.06, 0.01) if hi() or kit.Q < 2 else None
def barrel():
    """the long 88: the jacket, the tube's steps, its muzzle brake with two rows of ports"""
    lathe('gear', [(0.128, 1.0), (0.138, 1.0), (0.138, 2.28), (0.132, 2.30), (0.118, 2.32), (0.116, 3.1), (0.122, 3.105), (0.122, 3.17), (0.108, 3.19), (0.094, 5.10), (0.104, 5.11), (0.104, 5.19), (0.094, 5.20)] if hi() else L([(0.138, 1.2), (0.138, 2.29), (0.116, 2.32), (0.115, 3.13), (0.106, 3.2), (0.094, 5.15)], [(0.138, 1.2), (0.13, 2.3), (0.094, 5.15)], [(0.125, 1.25), (0.09, 5.3)]), along((0, 0, 0), FWD), 48)
    P = [(0.094, 5.10), (0.112, 5.115), (0.118, 5.20), (0.148, 5.235), (0.15, 5.26), (0.15, 5.60), (0.142, 5.625), (0.06, 5.63), (0.052, 5.62), (0.044, 5.55), (0.044, 5.2), (0, 5.2)]
    lathe('gear', P if hi() else L([(0.10, 5.10), (0.115, 5.19), (0.15, 5.245), (0.15, 5.62), (0.05, 5.63), (0, 5.45)], [(0.094, 5.12), (0.15, 5.245), (0.15, 5.63), (0, 5.63)], [(0.09, 5.2), (0.15, 5.25), (0.14, 5.63), (0, 5.63)]), along((0, 0, 0), FWD), 48)
    if hi():
        for s in (-1, 1):   # the brake's ports: two slots each side, dark inside
            for z in (-5.34, -5.49): box('dark', (s * 0.148, 0, z), (0.03, 0.15, 0.075), 0.012)
        [screw((math.cos(a) * 0.119, math.sin(a) * 0.119, -5.17), (math.cos(a), math.sin(a), 0), 0.011, 'gear') for a in np.linspace(0, math.tau, 7)[:-1]]
        lathe('white', [(0.0945, 4.86), (0.0962, 4.86), (0.0962, 4.90), (0.0945, 4.90)], along((0, 0, 0), FWD), 40); lathe('white', [(0.0947, 4.78), (0.0964, 4.78), (0.0964, 4.82), (0.0947, 4.82)], along((0, 0, 0), FWD), 40)
def base():
    """the concrete collar on the roof, cast in rings, and the steel race the turret turns on"""
    with frame(Y_):
        lathe('concrete', [(1.62, -0.02), (1.58, 0.03), (1.555, 0.05), (1.55, 0.21), (1.535, 0.24), (1.50, 0.258), (1.30, 0.262)], None, 96) if hi() else kit.lathe_as('concrete', L([(1.58, -0.02), (1.55, 0.05), (1.55, 0.22), (1.50, 0.26), (1.30, 0.26)], [(1.57, -0.02), (1.54, 0.25), (1.30, 0.26)], [(1.56, -0.02), (1.54, 0.26), (1.30, 0.26)]), None, L(26, 16, 9))
        lathe('race', [(1.46, 0.26), (1.46, 0.285), (1.445, 0.295), (1.40, 0.297), (1.395, 0.31), (1.395, 0.35), (1.375, 0.36), (1.375, 0.392)], None, 96) if hi() else kit.lathe_as('race', L([(1.46, 0.255), (1.46, 0.295), (1.395, 0.30), (1.39, 0.39)], [(1.44, 0.255), (1.38, 0.39)], [(1.40, 0.255), (1.36, 0.42)]), None, L(26, 16, 9))
    if hi():
        [bolt((math.sin(a) * 1.427, 0.296, math.cos(a) * 1.427), UP, 0.014, 'race') for a in np.linspace(0, math.tau, 33)[:-1]]
        for a in (0.4, 2.5, 4.6): M = ry(a); box('gear', (M @ Vector((0, 0.30, 1.5)))[:], (0.12, 0.05, 0.10), 0.01, M)
def post():
    """the gunner's place in the room under it, from its floor: a column up to the roof, the shaft beside the periscope's tube"""
    with frame(Y_):
        lathe('gear', [(0.19, 0.0), (0.19, 0.018), (0.18, 0.024), (0.075, 0.026), (0.07, 0.05), (0.066, 0.07), (0.066, 1.02), (0.078, 1.025), (0.078, 1.09), (0.06, 1.1)] if hi() else L([(0.19, 0), (0.19, 0.022), (0.066, 0.03), (0.066, 1.1)], [(0.17, 0), (0.066, 0.02), (0.066, 1.1)], [(0.066, 0), (0.066, 1.1)]), None, 36)
        lathe('gear', [(0.055, 1.06), (0.055, 2.38), (0.075, 2.39), (0.075, 2.43), (0.15, 2.435), (0.155, 2.46), (0.155, 2.5)] if hi() else L([(0.055, 1.06), (0.055, 2.38), (0.15, 2.43), (0.15, 2.5)], [(0.055, 1.06), (0.055, 2.5)], [(0.06, 1.0), (0.06, 2.5)]), None, 32)
    if hi():
        for i in range(4): a = i * math.pi / 2 + 0.4; prism('gear', [(0.06, 0.02), (0.17, 0.024), (0.06, 0.16)], 'z', -0.006, 0.006, 0.002, M=ry(a)); [bolt((math.sin(b) * 0.155, 0.024, math.cos(b) * 0.155), UP, 0.012, 'gear') for b in (a + 0.8,)]
        tube('rubber', [(0.09, 2.44, 0.03), (0.09, 1.9, 0.04), (0.075, 1.62, 0.03)], 0.011, 0.06, 10)
def scope():
    """the periscope's head on the column, eyepieces and grips toward the gunner (-Z of the head)"""
    drop, kit.DROP = kit.DROP, (*kit.DROP[:2], 0.3); box('paint', (0, 0, 0.02), (0.29, 0.33, 0.30), 0.03, seg=4); kit.DROP = drop   # (the far level keeps its head)
    box('gear', (0, 0.155, 0.02), (0.22, 0.05, 0.22), 0.012); box('gear', (0, -0.165, 0.02), (0.2, 0.04, 0.2), 0.012); box('gear', (0, 0.05, -0.145), (0.24, 0.13, 0.05), 0.014)
    with frame(Y_): lathe('gear', [(0.09, -0.25), (0.09, -0.16), (0.0, -0.16)] if hi() else [(0.08, -0.24), (0.08, -0.16)], None, 32)
    for s in (-1, 1):
        with side(s):
            lathe('rubber', [(0.028, 0), (0.028, 0.03), (0.034, 0.045), (0.038, 0.062), (0.034, 0.064), (0.026, 0.045), (0.022, 0.03)] if hi() else [(0.03, 0), (0.037, 0.062), (0, 0.05)], along((0.07, 0.05, -0.168), FWD), 32); lathe('glass', [(0.024, 0.034), (0, 0.036)], along((0.07, 0.05, -0.168), FWD), 24) if hi() else None
            bar('gear', [(0.14, -0.02, -0.02), (0.20, -0.02, -0.06), (0.20, -0.02, -0.17)], 0.032, 0.022, 0.03) if hi() else (box('gear', (0.178, -0.02, -0.11), (0.08, 0.03, 0.13)) if kit.Q < 2 else None)
            lathe('rubber', [(0.012, -0.005), (0.0195, 0.0), (0.0205, 0.02), (0.018, 0.05), (0.0205, 0.08), (0.019, 0.13), (0.024, 0.15), (0.02, 0.16), (0, 0.161)], along((0.2, -0.02, -0.16), FWD), 28) if hi() else (rod('rubber', (0.2, -0.02, -0.16), (0.2, -0.02, -0.32), 0.02, L(6, 4, 3)) if kit.Q < 2 else None)
            if hi(): [ring('rubber', (0.2, -0.02, -0.18 - i * 0.011), FWD, 0.0195, 0.0018, 24, 6) for i in range(10)]; lathe('gear', [(0.05, 0), (0.05, 0.015), (0.035, 0.022), (0, 0.024)], along((0.145, 0.07, 0.05), OUT), 28); [screw((0.145, y, z), OUT, 0.007) for y in (-0.13, 0.13) for z in (-0.09, 0.13)]
    if hi(): bar('rubber', [(-0.09, 0.145, -0.17), (0, 0.15, -0.195), (0.09, 0.145, -0.17)], 0.035, 0.03, 0.04); box('stencil', (0, -0.09, -0.1312), (0.11, 0.035, 0.0015), 0.0)

def parts(pre=''):
    for n, make in (('base', base), ('turret', turret), ('gun', gun), ('barrel', barrel), ('post', post), ('scope', scope)):
        with joint(pre + n): make()
def build(): parts(); return kit.finish()
def paints(P):
    """paint.py's materials, with the collar's concrete, the race's worn steel, the barrel's white rings"""
    if hasattr(P, 'roof'): return
    P.roof = base_ = P.surface; P.LIFT.update({p + k: v for p in ('', 'h_') for k, v in dict(base=1.6, turret=2.0, gun=2.9, barrel=2.9, post=2.0, scope=3.0).items()})   # (up on a bunker's roof: dust, no mud thrown up)
    def surface(t, n):
        if n == 'concrete':
            big, mid, f = t.noise(1.4, 5, 0.6), t.noise(11, 6, 0.7), t.noise(150, 3, 0.75); ao = t.ao(0.08); c = t.mix(big, (0.30, 0.29, 0.265), (0.42, 0.41, 0.375)); c = t.mix(t.mul(t.step(mid, 0.5, 0.75), 0.4), c, (0.24, 0.23, 0.2)); c = t.mix(t.mul(t.step(t.noise(1.0, 5, 0.7, t.fall(13, 1.0)), 0.52, 0.76), 0.45), c, (0.14, 0.125, 0.1))
            pit = t.step(t.cells(42, None, 'Distance'), 0.16, 0.08); c = t.mix(t.mul(pit, 0.6), c, (0.12, 0.115, 0.1)); c = t.mix(t.mul(t.step(ao, 0.95, 0.4), 0.75), c, (0.07, 0.062, 0.05)); moss = t.mul(t.step(t.add(t.noise(3.4, 5, 0.65), t.mul(t.inv(ao), 0.25)), 0.6, 0.72), 0.35); return t.mix(moss, c, (0.10, 0.11, 0.06)), 0.0, 0.93, 0.0, t.add(t.mul(f, 0.7), t.mul(pit, -1.2))
        if n == 'race': return base_(t, 'gear')
        if n == 'white': c, p, r, m, h = base_(t, 'stencil'); return t.mix(0.8, c, (0.5, 0.49, 0.44)), 0.0, 0.6, 0.0, 0.0
        if n == 'mark': return (0.32, 0.36, 0.42), 0.0, 0.55, 0.0, 0.0
        return base_(t, n)
    P.surface = surface
def dress(P, give=None): paints(P); P.dress(give)
def assemble(by, B, aim=(0.3, 0.55), pre='', X=None):
    X = X or Matrix.Identity(4); Tm = X @ at(TURRET) @ ry(aim[0]); G = Tm @ at(GUN) @ rx(aim[1])
    for j, M in (('base', X), ('turret', Tm), ('gun', G), ('barrel', G), ('post', X @ at((1.6, -3.25, 0))), ('scope', X @ at(SCOPE) @ ry(aim[0]))):
        for o in by.get(pre + j, ()): o.matrix_world = B @ M @ B.inverted()

if __name__ == '__main__':
    from air import save
    save(build)
