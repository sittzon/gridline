"""The Vael FLAK-2's turret at full detail: the original the game's mobile AA gun is baked from (docs/finish-plan.md 2e). It
sits on the tank's hull, and on a pedestal in the strike bunkers, so only the turret is here, in its own space: the ring at
y 0, -Z forward. The shape and the joints are the game's (build_aa in build_models.py): the guns pivot about (0, 0.6, -0.3)
with their barrels at x +-1.15 and muzzles 2.9 m ahead; the search radar turns about (0, 1.35, 1.0)."""
import math, sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *
import kit
from ifv import on, turn, ringweld, periscope, aerial

GUN, RADAR = (0, 0.6, -0.3), (0, 1.35, 1.0)
JOINTS = {'turret': (0, 0, 0), 'gun': GUN, 'radar': RADAR}
MAIN, CAMO, UP = 'turret', 'vael', (0, 1, 0)
WHIPS = [(-0.75, 1.1, 1.13), (0.75, 1.1, 1.13)]   # the aerials' feet
V3 = lambda *p: Vector(p)
lv = lambda a, *n: a if hi() else n[min(kit.Q, len(n) - 1)]

# ---- the turret -----------------------------------------------------------------------------------------------------------
def sec(w, yt, yb=0.02, k=0.16): return [(-w, yb), (w, yb), (w, yt - k), (w - k, yt), (-w + k, yt), (-w, yt - k)]
def shell():
    loft('paint', [(-1.3, sec(0.8, 0.72, 0.12, 0.1)), (-1.05, sec(0.95, 1.1)), (1.15, sec(0.95, 1.1)), (1.3, sec(0.88, 1.04, 0.08))], 0.02, 4)
    lathe('paint', [(1.02, -0.05), (1.1, -0.04), (1.1, 0.012), (1.085, 0.03), (0.9, 0.034)], along((0, 0, 0), UP), 110)
    # welds where the plates meet
    for s in (-1, 1):
        weld([(s * 0.952, 0.94, -1.03), (s * 0.952, 0.94, 1.13)], 0.011); weld([(s * 0.79, 1.102, -1.03), (s * 0.79, 1.102, 1.13)], 0.011); weld([(s * 0.952, 0.05, -1.045), (s * 0.952, 0.93, -1.045)], 0.01)
        weld([(s * 0.945, 0.94, -1.055), (s * 0.795, 0.625, -1.302)], 0.009)
    weld([(-0.785, 1.102, -1.052), (0.785, 1.102, -1.052)], 0.011); weld([(-0.7, 0.722, -1.303), (0.7, 0.722, -1.303)], 0.01)

def bowl(mat, prof, M, n):
    """a hollow turned round M's z and seen from that way: prof [(r, h), ...] from its middle out (lathe_as turns such a one's face away)"""
    v, f = [(0, 0, prof[0][1])], []
    for r, h in prof[1:]: v += [(math.cos(i / n * math.tau) * r, math.sin(i / n * math.tau) * r, h) for i in range(n)]
    for k in range(len(prof) - 1):
        a, c = 1 + (k - 1) * n, 1 + k * n
        for i in range(n): j = (i + 1) % n; f.append((0, c + i, c + j) if k == 0 else (a + i, c + i, c + j, a + j))
    put(mat, v, f, M)
def dish(R, d, rim=0.016):
    """a round reflector looking to -z, its rim at z 0, d deep"""
    n, m = lv(72, 22, 13, 8), lv(12, 3, 2, 1); pr = [(R * i / m, d * (1 - (i / m) ** 2)) for i in range(m + 1)]
    kit.lathe_as('gear', [(0, d + 0.02)] + [(R * i / m, d * (1 - (i / m) ** 2) + 0.018) for i in range(1, m)] + [(R + 0.004, 0.012), (R, 0)], None, n)   # its back
    bowl('paint', [(r, -h) for r, h in pr], along((0, 0, 0), (0, 0, -1)), n)
    if kit.Q != 2: ring('gear', (0, 0, 0.004), (0, 0, 1), R, rim, 72, 12)
def tracker():
    """the tracking radar on the front plate: its housing in a yoke, the dish, the horn on three struts; a day and night sight beside it"""
    prism('paint', [(-1.27, 0.33), (-1.42, 0.31), (-1.52, 0.36), (-1.55, 0.44), (-1.55, 0.80), (-1.52, 0.86), (-1.40, 0.88), (-1.12, 0.88)], 'x', -0.36, 0.36, 0.022, 4)
    for s in (-1, 1):
        prism('paint', [(-1.2, 0.36), (-1.5, 0.40), (-1.56, 0.52), (-1.56, 0.72), (-1.48, 0.84), (-1.14, 0.90)], 'x', s * 0.385 - 0.02, s * 0.385 + 0.02, 0.008); lathe('gear', [(0.07, 0), (0.07, 0.014), (0.055, 0.022), (0.03, 0.024), (0.028, 0.04), (0, 0.041)], along((s * 0.405, 0.62, -1.44), (s, 0, 0)), 32); [bolt((s * 0.407, 0.62 + c, -1.44 + e), (s, 0, 0), 0.0075) for c, e in turn(6, 0.056)]
        [bolt((s * 0.405, y, z), (s, 0, 0), 0.011) for y, z in ((0.42, -1.36), (0.80, -1.30), (0.80, -1.46))]
    lathe('gear', [(0.15, -0.02), (0.15, -0.002), (0.10, 0.004)], along((0, 0.62, -1.55), (0, 0, -1)), 40)
    with frame(at((0, 0.62, -1.66))):
        dish(0.32, 0.085); lathe('gear', [(0.082, -0.092), (0.082, -0.072), (0.066, -0.060), (0.03, -0.057), (0, -0.056)], along((0, 0, 0), (0, 0, -1)), 36)
        for i in range(3):   # the horn's legs
            a = i / 3 * math.tau + math.pi / 2; c, s = math.cos(a), math.sin(a)
            if kit.Q in (None, 0): sweep('gear', [(c * 0.3, s * 0.3, -0.002), (c * 0.034, s * 0.034, -0.266)], circ(0.0075, 10))
        if kit.Q in (None, 0): lathe('gear', [(0, 0.18), (0.022, 0.182), (0.027, 0.2), (0.03, 0.25), (0.042, 0.262), (0.044, 0.29), (0.034, 0.306), (0, 0.31)], along((0, 0, 0), (0, 0, -1)), 28); lathe('rubber', [(0.046, 0.262), (0.05, 0.268), (0.05, 0.28), (0.045, 0.286)], along((0, 0, 0), (0, 0, -1)), 28)
        if hi(): [ring('gear', (0, 0, 0.085 * (1 - k * k) - 0.0006), (0, 0, 1), 0.32 * k, 0.0016, 72, 6) for k in (0.35, 0.62, 0.86)]
    # the interrogator's flat aerial on top of the housing, its cable
    box('paint', (0, 0.925, -1.38), (0.34, 0.085, 0.13), 0.014, seg=3); [box('gear', (x, 0.927, -1.448), (0.066, 0.056, 0.008), 0.004) for x in (-0.114, -0.038, 0.038, 0.114)]
    tube('rubber', [(0.12, 0.93, -1.31), (0.14, 0.97, -1.22), (0.16, 1.06, -1.12), (0.18, 1.108, -1.0)], 0.0125, 0.05, 12); cyl('gear', (0.18, 1.1, -1.03), (0.18, 1.115, -0.95), 0.022, None, 18)
    with own():   # the sight: an armoured box on the roof's front edge, left, its two windows, the door over them swung up
        x, z = -0.42, -0.98; box('paint', (x, 1.19, z), (0.26, 0.17, 0.24), 0.018, seg=3); box('paint', (x, 1.115, z), (0.31, 0.03, 0.29), 0.008); [bolt((x + a, 1.13, z + b), UP, 0.0085) for a in (-0.135, 0.135) for b in (-0.12, 0.12)]
        for dx, w in ((-0.052, 0.115), (0.075, 0.072)): box('gear', (x + dx, 1.19, z - 0.121), (w, 0.11, 0.012), 0.005); box('glass', (x + dx, 1.19, z - 0.1275), (w - 0.022, 0.088, 0.004), 0.0015)
        prism('paint', [(-0.128, 1.274), (-0.2, 1.292), (-0.2, 1.302), (-0.12, 1.286)], 'x', x - 0.135, x + 0.135, 0.003, M=at((0, 0, z))); [screw((x + a, 1.277, z + b), UP, 0.006, 'gear') for a in (-0.1, 0.1) for b in (-0.08, 0.08)]

def flank():   # what's alike left and right
    # where the gun rides on the wall: a stepped, bolted collar; the ammunition's way in behind it, under a hinged cover
    F = along((0.95, 0.6, -0.3), (1, 0, 0)); lathe('paint', [(0.265, -0.01), (0.265, 0.016), (0.25, 0.026), (0.215, 0.028), (0.205, 0.046), (0.16, 0.05)], F, 64); [bolt((0.976, 0.6 + c, -0.3 + s), (1, 0, 0), 0.0125) for c, s in turn(12, 0.234, 0.1)]
    box('paint', (0.965, 0.36, 0.42), (0.05, 0.5, 0.34), 0.012, seg=3); [bolt((0.991, 0.36 + a, 0.42 + b), (1, 0, 0), 0.0105) for a in (-0.2, 0, 0.2) for b in (-0.13, 0.13)]; hinge((0.985, 0.13, 0.25), (0.985, 0.59, 0.25), (1, 0, 0), 0.012, 7)
    # the feed chute, a belt of curved plates from the wall to the gun (it bends as the gun is laid)
    for i in range(6): t = i / 5; box('gear', (1.0 + 0.035 * t, 0.38 + 0.10 * t, 0.12 - 0.035 * i), (0.10, 0.165, 0.026), 0.006, rx(-0.35 + 0.3 * t))
    # the bin behind the gun: its lid, two latches, a grab handle; the outer face left smooth for the team's stripe
    box('paint', (1.055, 0.40, 1.0), (0.24, 0.46, 0.52), 0.014, seg=3); box('paint', (1.077, 0.641, 1.0), (0.214, 0.026, 0.536), 0.007); hinge((0.982, 0.652, 0.78), (0.982, 0.652, 1.22), UP, 0.0095, 9); [latch((1.179, 0.6, z), (1, 0, 0), (0, -1, 0), 0.9) for z in (0.83, 1.17)]
    [box('paint', (1.176, 0.27, z), (0.008, 0.16, 0.19), 0.004) for z in (0.875, 1.125)]; weld([(1.177, 0.175, 0.75), (1.177, 0.175, 1.25)], 0.006); handle((1.177, 0.40, 0.735), (1.077, 0.40, 0.735), (0, 0, -1), 0.03, 0.007)
    # four smoke dischargers on the roof's front corner
    with frame(at((0.665, 1.10, -0.86), ry(-0.22))):
        with stand(1): box('paint', (0.0, 0.012, 0.01), (0.31, 0.014, 0.17), 0.004); prism('paint', [(-0.05, 0.015), (0.075, 0.015), (0.075, 0.03), (-0.03, 0.055)], 'x', -0.145, 0.145, 0.004)
        for i in range(4):
            p = V3(-0.112 + i * 0.075, 0.055, 0.0); d = V3(0.05 + i * 0.09, 0.60, -0.80).normalized(); D = along(p, d)
            if not hi():
                if kit.Q < 2: kit.lathe_as('gear', [(0, -0.01), (0.033, -0.01), (0.033, 0.16), (0, 0.166)], D, (9, 5)[kit.Q])
                continue
            lathe('gear', [(0, -0.01), (0.029, -0.01), (0.0335, -0.003), (0.0335, 0.016), (0.0305, 0.021), (0.0305, 0.138), (0.0325, 0.141), (0.0325, 0.157), (0.030, 0.16)], D, 28); lathe('rubber', [(0.0302, 0.156), (0.031, 0.165), (0.027, 0.171), (0.01, 0.172), (0.008, 0.177), (0, 0.178)], D, 28); ring('steel', p + d * 0.075, d, 0.0317, 0.0022, 28, 6)
        [bolt((a, 0.02, 0.075), UP, 0.0085) for a in (-0.13, 0.0, 0.13)]
    # a grab rail along the chamfer, a lifting eye at each end of the roof, the handrail's feet
    tube('paint', [(0.905, 0.985, -0.62), (0.96, 1.04, -0.56), (0.96, 1.04, 0.30), (0.905, 0.985, 0.36)], 0.0135, 0.05, 14); cyl('paint', (0.88, 1.01, -0.13), (0.96, 1.04, -0.13), 0.0085, None, 12)
    for z in (-0.68, 0.92): eye((0.87, 1.02, z), (0.7, 0.7, 0), (0, 0, 1), 0.045, 0.015)
    # the hatch: a coaming, the lid with its pressed ring and handle, a sprung hinge, three periscopes round it
    x, z = 0.44, 0.13; C = along((x, 1.1, z), UP)
    if kit.Q == 2: kit.lathe_as('paint', [(0.31, -0.01), (0.28, 0.07), (0, 0.09)], C, 9)
    else:
        lathe('paint', [(0.315, -0.008), (0.31, 0.014), (0.292, 0.022), (0.288, 0.045), (0.276, 0.052)], C, 72); ringweld((x, 1.104, z), 0.317); lathe('rubber', [(0.278, 0.046), (0.276, 0.06), (0.262, 0.064)], C, 60)
        lathe('paint', [(0.27, 0.045), (0.27, 0.074), (0.257, 0.088), (0.19, 0.096), (0.18, 0.092), (0.13, 0.094), (0.12, 0.099), (0, 0.101)], C, 64); handle((x - 0.08, 1.198, z - 0.05), (x + 0.08, 1.198, z - 0.05), UP, 0.036, 0.0078)
        with frame(at((x, 1.14, z + 0.27))): hinge((-0.1, 0.018, 0.02), (0.1, 0.018, 0.02), UP, 0.019, 5); [bar('paint', [(e, 0.028, 0.02), (e, 0.05, -0.05), (e, 0.054, -0.13)], 0.04, 0.014, 0.03) for e in (-0.05, 0.05)]; [bolt((e, 0.062, -0.1), UP, 0.008) for e in (-0.05, 0.05)]
    for a in (-0.42, 0.42):
        with frame(at((x + math.sin(a) * 0.37, 1.1, z - math.cos(a) * 0.37), ry(-a))): periscope(0.16, 0.1, 0.11)
    # a step on the flank to climb up by
    box('paint', (0.985, 0.12, -0.72), (0.07, 0.03, 0.24), 0.006); prism('grip', [(0.955, -0.83), (1.015, -0.83), (1.015, -0.61), (0.955, -0.61)], 'y', 0.134, 0.139, 0.001); tube('paint', [(0.95, 0.38, -0.84), (0.99, 0.40, -0.84), (0.99, 0.40, -0.62), (0.95, 0.38, -0.62)], 0.009, 0.02, 10)

def roof():
    # the search radar's pedestal: a bolted foot, the drive's drum with cooling ribs, the turning joint's collar
    box('paint', (0, 1.115, 1.0), (0.56, 0.035, 0.5), 0.01, seg=3); [bolt((a, 1.133, 1.0 + b), UP, 0.0115) for a in (-0.245, 0.0, 0.245) for b in (-0.215, 0.215) if (a, b) != (0.0, 0.215)]
    C = along((0, 1.13, 1.0), UP); lathe('paint', [(0.2, 0 if hi() else -0.035), (0.2, 0.012), (0.165, 0.022), (0.155, 0.06), (0.155, 0.1)] + [(r, 0.1 + 0.0125 * i) for i in range(5) for r in ((0.168, 0.155) if i % 2 else (0.155, 0.168))] + [(0.135, 0.172), (0.13, 0.19)], C, 64); [bolt((c, 1.143, 1.0 + s), UP, 0.009) for c, s in turn(8, 0.184, 0.2)]
    lathe('gear', [(0.128, 0.165), (0.145, 0.17), (0.145, 0.205), (0.12, 0.214), (0.1, 0.216)], C, 60)
    with own():
        box('gear', (0.19, 1.19, 1.0), (0.1, 0.1, 0.13), 0.012, seg=3); [screw((0.241, 1.19 + a, 1.0 + b), (1, 0, 0), 0.0045, 'gear') for a in (-0.035, 0.035) for b in (-0.05, 0.05)]; tube('rubber', [(0.21, 1.15, 1.05), (0.24, 1.125, 1.16), (0.25, 1.12, 1.30), (0.25, 1.06, 1.33), (0.25, 0.92, 1.33)], 0.0155, 0.05, 14); [box('gear', (0.245 + (0.003 if z > 1.2 else 0), 1.118, z), (0.055, 0.02, 0.02), 0.004) for z in (1.17, 1.265)]
        # a ventilator's cap on the left, a lamp mast's foot and the crew's searchlight on the right
        V = along((-0.42, 1.1, 0.70), UP); lathe('paint', [(0.125, -0.004), (0.125, 0.014), (0.105, 0.02), (0.085, 0.022), (0.08, 0.05)], V, 48); lathe('paint', [(0.075, 0.048 if hi() else -0.004), (0.125, 0.05), (0.13, 0.064), (0.113, 0.092), (0.06, 0.106), (0, 0.109)], V, 52); [bolt((-0.42 + c, 1.116, 0.70 + s), UP, 0.0085) for c, s in turn(8, 0.108)]
        box('paint', (0.42, 1.112, 0.66), (0.36, 0.022, 0.26), 0.006); [bolt((0.42 + a, 1.123, 0.66 + b), UP, 0.009) for a in (-0.15, 0.15) for b in (-0.1, 0.1)]; prism('grip', [(-0.12, 0.42), (-0.12, 0.80), (0.12, 0.80), (0.12, 0.42)], 'y', 1.101, 1.106, 0.0015); handle((0.34, 1.123, 0.66), (0.5, 1.123, 0.66), UP, 0.035, 0.007)
        # the wind sensor on its post, on the roof's front right
        p = V3(0.30, 1.1, -0.62); lathe('gear', [(0.035, 0), (0.035, 0.012), (0.016, 0.02), (0.013, 0.03), (0.011, 0.20), (0.02, 0.205), (0.024, 0.215), (0.024, 0.26), (0.015, 0.27), (0, 0.272)], along(p, UP), 24); [box('gear', p + V3(math.cos(a) * 0.024, 0.236, math.sin(a) * 0.024), (0.007, 0.03, 0.007), 0.001) for a in (0.4, 2.5, 4.6)]
        # ahead of the hatches: the plate the radar's electronics are lifted out by, its two lugs, the conduit to the sight
        box('paint', (0.0, 1.11, -0.46), (0.62, 0.022, 0.42), 0.007, seg=3); [bolt((a, 1.121, -0.46 + b), UP, 0.0105) for a in (-0.27, -0.09, 0.09, 0.27) for b in (-0.175, 0.175)]; [bolt((a, 1.121, -0.46), UP, 0.0105) for a in (-0.27, 0.27)]; [eye((a, 1.119, -0.46), UP, (0, 0, 1), 0.026, 0.0085) for a in (-0.16, 0.16)]
        tube('gear', [(-0.42, 1.118, -0.85), (-0.42, 1.118, -0.30), (-0.05, 1.118, -0.16), (-0.05, 1.118, 0.74)], 0.0105, 0.08, 10); [box('gear', (x, 1.112, z), (0.05, 0.03, 0.018), 0.004) for x, z in ((-0.42, -0.62), (-0.05, 0.02), (-0.05, 0.5))]
        text('stencil', 'NO STEP', at((0.42, 1.1238, 0.735), rx(-math.pi / 2)), 0.05); text('stencil', 'FLAK 2-14', at((0.955, 0.80, 0.80), ry(math.pi / 2)), 0.105)
    for w in WHIPS: aerial(w[0], w[1], w[2])

def stern():
    """the stowage box across the back, its two lids; the generator's exhaust; what's lashed on"""
    box('paint', (0, 0.585, 1.435), (1.32, 0.46, 0.27), 0.016, seg=3); hinge((-0.62, 0.822, 1.315), (0.62, 0.822, 1.315), UP, 0.0105, 17)
    for s in (-1, 1):
        box('paint', (s * 0.333, 0.826, 1.437), (0.648, 0.026, 0.285), 0.007); [latch((s * 0.333 + e, 0.79, 1.572), (0, 0, 1), (0, -1, 0), 1.05) for e in (-0.19, 0.19)]; [box('paint', (s * 0.333 + e, 0.52, 1.573), (0.25, 0.23, 0.012), 0.006, seg=3) for e in (-0.155, 0.155)]
        prism('paint', [(1.28, 0.36), (1.56, 0.36), (1.28, 0.16)], 'x', s * 0.5 - 0.012, s * 0.5 + 0.012, 0.004); handle((s * 0.665, 0.62, 1.37), (s * 0.665, 0.62, 1.5), (s, 0, 0), 0.035, 0.008)
    with own():
        # the exhaust's box and its pipe, on the roof's back edge right; a jerrycan's bracket left empty; the squad's roll on the lid
        lathe('gear', [(0.07, 0), (0.07, 0.012), (0.052, 0.018)], along((0.57, 1.075, 1.21), UP), 28); P = [(0.57, 1.07, 1.21), (0.57, 1.23, 1.21), (0.57, 1.29, 1.30), (0.57, 1.29, 1.40)]; sweep('gear', fillet(P, 0.06, 8), circ(0.043, 26)); lathe('dark', [(0.038, 0.001), (0, 0.001)], along(P[-1], (0, 0, 1)), 22); ring('gear', P[-1], (0, 0, 1), 0.041, 0.005, 28, 8)
        for i in range(9): box('gear', (0.57 + math.cos(i / 9 * math.tau) * 0.055, 1.15, 1.21 + math.sin(i / 9 * math.tau) * 0.055), (0.012, 0.1, 0.005), 0.001, ry(-i / 9 * math.tau + math.pi / 2))
        soft('tarp', (-0.56, 0.935, 1.44), (0.36, 0.935, 1.44), 0.22, 0.19, 0.92, (0.16, 0.5, 0.84), 0.012, seed=9)
    # the warning receiver's two heads at the back corners
    for s in (-1, 1):
        with side(s): box('paint', (0.80, 0.90, 1.315), (0.10, 0.10, 0.07), 0.012, seg=3); lathe('glass', [(0.03, 0), (0.027, 0.007), (0, 0.01)], along((0.80, 0.90, 1.35), (0, 0, 1)), 24)

def turret():
    shell(); tracker(); roof(); stern()
    for s in (-1, 1):
        with side(s): flank()

# ---- the guns: a 35 mm in a box on each side, outside the walls ----------------------------------------------------------------
def one():
    x, F = 1.16, along((1.15, 0, 0), (0, 0, -1))
    # the box: armoured, its corners cut, a long cover on top, an access plate outside, the case chute under it
    q = lambda k: [(x - 0.15 * k, -0.22 * k), (x + 0.15 * k, -0.22 * k), (x + 0.15 * k, 0.15 * k), (x + 0.08 * k, 0.22 * k), (x - 0.08 * k, 0.22 * k), (x - 0.15 * k, 0.15 * k)]
    loft('paint', [(-0.80, q(0.86)), (-0.70, q(1.0)), (0.50, q(1.0))], 0.014, 3)
    box('paint', (x, 0.232, 0.03), (0.155, 0.03, 0.78), 0.008); hinge((x - 0.085, 0.236, -0.33), (x - 0.085, 0.236, 0.39), UP, 0.0095, 11); [latch((x + 0.075, 0.243, z), UP, (1, 0, 0), 0.8) for z in (-0.25, 0.28)]; handle((x, 0.246, -0.08), (x, 0.246, 0.12), UP, 0.034, 0.0075)
    box('paint', (x + 0.156, -0.02, -0.15), (0.014, 0.27, 0.86), 0.006, seg=3); [bolt((x + 0.1635, -0.02 + a, -0.15 + b), (1, 0, 0), 0.0095) for a in (-0.11, 0.11) for b in (-0.39, -0.13, 0.13, 0.39)]
    prism('gear', [(0.05, -0.215), (0.34, -0.215), (0.31, -0.33), (0.10, -0.33)], 'x', x - 0.085, x + 0.085, 0.008); box('dark', (x, -0.331, 0.205), (0.145, 0.004, 0.19), 0.0)
    for i in range(5): box('dark', (x + 0.1665, 0.04, -0.47 + i * 0.034), (0.003, 0.09, 0.013), 0.0006, rx(0.35))
    with stand(1): cyl('gear', (0.95, 0, 0), (1.03, 0, 0), 0.142, None, 48, 0.006)
    lathe('gear', [(0.09, 0), (0.09, 0.016), (0.07, 0.024), (0, 0.026)], along((x + 0.15, 0, 0), (1, 0, 0)), 40) if hi() else None
    box('gear', (x, 0.02, 0.51), (0.22, 0.3, 0.03), 0.01, seg=3); [bolt((x + a, 0.02 + b, 0.526), (0, 0, 1), 0.0095) for a in (-0.085, 0.085) for b in (-0.12, 0.12)]; cyl('gear', (x, 0.02, 0.52), (x, 0.02, 0.60), 0.035, 0.028, 24)
    # the barrel: its recoil sleeve and spring, flutes, a step, the clamp, the brake's rows of holes, the speed gauge's three rings
    if kit.Q == 2: return kit.lathe_as('gear', [(0.082, 0.78), (0.07, 1.14), (0.040, 1.16), (0.036, 2.64), (0.075, 2.66), (0.075, 2.80), (0.05, 2.82), (0.05, 2.9), (0, 2.9)], F, 6)
    lathe('gear', [(0.105, 0.79), (0.105, 0.815), (0.092, 0.825), (0.082, 0.83), (0.082, 1.06), (0.088, 1.066), (0.088, 1.10), (0.07, 1.112), (0.05, 1.114)] + ([] if hi() else [(0.044, 1.114)]), F, 60); [bolt((1.15 + c, s, -0.817), (0, 0, -1), 0.008) for c, s in turn(8, 0.0955)]
    if hi(): sweep('steel', [(1.15 + math.cos(i / 16 * math.tau) * 0.054, math.sin(i / 16 * math.tau) * 0.054, -1.12 - i * 0.00135) for i in range(16 * 13 + 1)], circ(0.0066, 8))
    lathe('gear', [(0.046, 1.10), (0.045, 1.40), (0.052, 1.405), (0.052, 1.435), (0.043, 1.45), (0.036, 2.66)], F, 48)
    for a in range(8):
        t = a / 8 * math.tau; box('dark', (1.15 + math.cos(t) * 0.0415, math.sin(t) * 0.0415, -1.80), (0.0035, 0.0085, 0.56), 0.0015, rz(t))
    lathe('gear', [(0.036, 2.62), (0.05, 2.63), (0.05, 2.655), (0.046, 2.66), (0.046, 2.84), (0.052, 2.846), (0.052, 2.892), (0.048, 2.9), (0.024, 2.9), (0.0195, 2.893), (0.0185, 2.70)], F, 48); lathe('dark', [(0.0187, 2.74), (0, 2.74)], F, 24)
    for k, h in enumerate((2.862, 2.878)):
        for a in range(8): t = (a + k / 2) / 8 * math.tau; lathe('dark', [(0.0055, 0), (0, 0)], along((1.15 + math.cos(t) * 0.0522, math.sin(t) * 0.0522, -h), (math.cos(t), math.sin(t), 0)), 10) if hi() else None
    if hi(): [ring('gear', (1.15, 0, -h), (0, 0, 1), 0.082, 0.0135, 60, 12) for h in (2.69, 2.745, 2.80)]; [box('steel', (1.15 + math.cos(t) * 0.066, math.sin(t) * 0.066, -2.745), (0.034, 0.009, 0.15), 0.003, rz(t)) for t in (0.5, 0.5 + math.tau / 3, 0.5 + math.tau * 2 / 3)]; tube('rubber', [(1.15 + 0.07, 0.055, -2.66), (1.15 + 0.045, 0.05, -2.50), (1.15 + 0.044, 0.044, -1.46)], 0.0055, 0.05, 8); [ring('steel', (1.15, 0, -h), (0, 0, 1), 0.045, 0.003, 40, 6) for h in (1.75, 2.1, 2.45)]
    else:
        n = (12, 7)[kit.Q]; kit.lathe_as('gear', [(0.047, 2.665), (0.095, 2.672), (0.095, 2.818), (0.047, 2.825)], F, n)
def gun():
    for s in (-1, 1):
        with side(s): one()

# ---- the search radar ----------------------------------------------------------------------------------------------------------------
def panel(rows, t, mat='paint'):
    """a sheet through rows of points seen from -z, t thick behind"""
    n, m = len(rows), len(rows[0]); v = [p for r in rows for p in r] + [(x, y, z + t) for r in rows for x, y, z in r]; k = n * m; q = lambda i, j: i * m + j
    f = [(q(i, j), q(i + 1, j), q(i + 1, j + 1), q(i, j + 1)) for i in range(n - 1) for j in range(m - 1)]; f += [tuple(a + k for a in p[::-1]) for p in f]
    rim = [q(0, j) for j in range(m)] + [q(i, m - 1) for i in range(1, n)] + [q(n - 1, j) for j in range(m - 2, -1, -1)] + [q(i, 0) for i in range(n - 2, 0, -1)]
    f += [(a, b, b + k, a + k) for a, b in zip(rim, rim[1:] + rim[:1])]; bm = bmesh.new(); vs = [bm.verts.new(p) for p in v]; [bm.faces.new([vs[i] for i in p]) for p in f]; bmesh.ops.recalc_face_normals(bm, faces=bm.faces); put_bm(mat, bm)
def face(u, v): return (u * 0.8, v, -0.05 - 0.16 * u * u + 0.10 * (v - 0.42) ** 2 * 4 + 0.05 * (v - 0.42))
def radar():
    C = along((0, 0, 0), UP)
    lathe('gear', [(0.118, -0.03), (0.13, -0.02), (0.13, 0.03), (0.118, 0.045), (0.1, 0.05), (0.095, 0.10), (0.07, 0.11), (0, 0.11)], C, 56); [bolt((c, 0.048, s), UP, 0.0075) for c, s in turn(8, 0.109)]
    if kit.Q == 2: box('paint', (0, 0.10, 0.04), (0.17, 0.62, 0.13))   # (far off: post, drum and foot in one)
    else:
        with stand(): prism('paint', [(-0.02, 0.09), (0.11, 0.09), (0.10, 0.36), (0.06, 0.42), (0.015, 0.42), (0.0, 0.36)], 'x', -0.055, 0.055, 0.01, 3)
    for s in (-1, 1): box('gear', (s * 0.062, 0.24, 0.05), (0.012, 0.2, 0.06), 0.004); [bolt((s * 0.068, y, 0.05), (s, 0, 0), 0.0075) for y in (0.17, 0.31)]
    m, n = lv(49, 9, 6, 3), lv(13, 3, 2, 2)
    panel([[face(j / (m - 1) * 2 - 1, 0.21 + 0.42 * i / (n - 1)) for j in range(m)] for i in range(n)], 0.014)
    if hi():   # slats across its face, a rim all round, ribs down its back
        for i in range(1, 12): y = 0.21 + 0.42 * i / 12; sweep('gear', [V3(*face(u / 20 - 1, y)) - V3(0, 0, 0.003) for u in range(1, 40)], flat(0.007, 0.007, 0.002))
        P = [face(u / 20 - 1, 0.21) for u in range(41)] + [face(1, 0.21 + 0.42 * i / 6) for i in range(1, 7)] + [face(1 - u / 20, 0.63) for u in range(1, 41)] + [face(-1, 0.63 - 0.42 * i / 6) for i in range(1, 6)]; sweep('paint', [V3(*p) + V3(0, 0, 0.006) for p in P], circ(0.0115, 10), closed=True)
        for u in (-0.85, -0.6, -0.35, 0.35, 0.6, 0.85): sweep('paint', [V3(*face(u, 0.22 + 0.40 * i / 8)) + V3(0, 0, 0.024) for i in range(9)], flat(0.012, 0.030, 0.003))
    # the spar behind, the struts out to it
    sweep('gear', [V3(*face(u, 0.42)) + V3(0, 0, 0.040) for u in span_(-0.92, 0.92, lv(25, 9, 6, 3))], flat(0.030, 0.050, 0.006)) if kit.Q != 2 else None
    for s in (-1, 1) if kit.Q in (None, 0) else (): sweep('gear', [(s * 0.045, 0.19, 0.075), tuple(V3(*face(s * 0.66, 0.40)) + V3(0, 0, 0.055))], circ(0.0125, 14)); box('gear', V3(*face(s * 0.66, 0.41)) + V3(0, 0, 0.045), (0.05, 0.06, 0.03), 0.006)
    # the horn on its arm in front, its waveguide; the flat interrogator bar on top
    with stand(1): sweep('gear', fillet([(0, 0.15, 0.0), (0, 0.17, -0.16), (0, 0.25, -0.42), (0, 0.40, -0.55)], 0.12, 7) if hi() else [(0, 0.15, 0.0), (0, 0.22, -0.34), (0, 0.40, -0.55)], flat(0.038, 0.030, 0.006))
    if kit.Q != 2:
        with stand(1): loft('gear', [(-0.60, [(-0.030, 0.40), (0.030, 0.40), (0.030, 0.45), (-0.030, 0.45)]), (-0.545, [(-0.032, 0.395), (0.032, 0.395), (0.032, 0.455), (-0.032, 0.455)]), (-0.49, [(-0.075, 0.375), (0.075, 0.375), (0.075, 0.475), (-0.075, 0.475)])], 0.005, 2)
    box('dark', (0, 0.425, -0.4885), (0.13, 0.085, 0.003), 0.0)
    box('paint', (0, 0.672, 0.0), (0.92, 0.05, 0.05), 0.010, seg=3); [box('gear', (x, 0.672, -0.0265), (0.10, 0.032, 0.004), 0.0015) for x in (-0.38, -0.255, -0.13, 0.0, 0.13, 0.255, 0.38)]; [box('gear', (x, 0.638, 0.005), (0.03, 0.05, 0.03), 0.004) for x in (-0.3, 0.3)]
def span_(a, b, n): return [a + (b - a) * i / (n - 1) for i in range(n)]

def parts(own=''):
    """own: what goes before its joints' names where it shares a sheet with the IFV"""
    with joint(own + 'turret'): turret()
    with joint(own + 'gun'): gun()
    with joint(own + 'radar'): radar()
def build(): parts(); return kit.finish()

if __name__ == '__main__':
    from air import save
    save(build)
