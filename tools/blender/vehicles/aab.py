"""The Kessar flak turret at full detail: the original the game's other mobile AA gun is baked from (docs/finish-plan.md 2e). It
sits where the FLAK-2's does (aa.py), so its fixed points are the same: the ring at y 0, -Z forward, the guns about
(0, 0.6, -0.3) with their barrels at x +-1.15 and muzzles 2.9 m ahead, the search radar about (0, 1.35, 1.0). The shape is
the game's (build_aa_b in build_models.py): a wedge ahead, flanks leaning in, the tracking dish up on a post, the guns in
long finned jackets, an oval search dish with a lattice behind it."""
import math, sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *
import kit
from ifv import on, turn, ringweld, louvres, periscope, aerial, UP
from tankb import lay, oct8, band, hoop
from aa import bowl, lv, V3, GUN, RADAR, JOINTS, span_

MAIN, CAMO = 'turret', 'kessar'
WHIPS = [(-0.46, 0.975, 1.15)]

# ---- the turret -----------------------------------------------------------------------------------------------------------
def sec(w, yt, yb=0.02): m = yb + 0.4 * (yt - yb); return [(-w, yb), (w, yb), (w + 0.04, m), (w - 0.26, yt), (-w + 0.26, yt), (-w - 0.04, m)]
def wall(y, z=0.0): return 0.94 + 0.02 * (z + 0.95) / 1.8 - 0.30 * (y - 0.432) / 0.618   # the leaning flank's x at a height
LEAN = V3(0.618, 0.30, 0).normalized()   # the way off it
def W(y, z, out=0.0): return V3(wall(y, z), y, z) + LEAN * out
def shell():
    loft('paint', [(-1.32, sec(0.5, 0.78, 0.16)), (-0.95, sec(0.9, 1.05)), (0.85, sec(0.92, 1.05)), (1.32, sec(0.72, 0.94, 0.08))], 0.024, 4)
    lathe('paint', [(0.98, -0.05), (1.05, -0.04), (1.05, 0.012), (1.035, 0.03), (0.86, 0.034)], along((0, 0, 0), UP), 110)
    for s in (-1, 1):
        with side(s):
            weld([(0.942, 0.434, -0.94), (0.962, 0.434, 0.84), (0.762, 0.426, 1.315)], 0.011); weld([(0.642, 1.052, -0.945), (0.662, 1.052, 0.845), (0.462, 0.942, 1.315)], 0.010)
            weld([(0.642, 1.05, -0.955), (0.942, 0.434, -0.955), (0.902, 0.03, -0.955)], 0.010); weld([(0.242, 0.783, -1.322), (0.542, 0.41, -1.322), (0.502, 0.165, -1.322)], 0.009); weld([(0.252, 0.785, -1.312), (0.642, 1.052, -0.95)], 0.009)
    weld([(-0.63, 1.052, -0.95), (0.63, 1.052, -0.95)], 0.010); weld([(-0.24, 0.783, -1.322), (0.24, 0.783, -1.322)], 0.009)

GL = on((0, 0.915, -1.135), (0, 0.37, -0.27))   # the glacis: y off it, z up along it
def glacis():
    with frame(GL):
        for x in (-0.2, 0.2):
            with frame(at((x, 0.0, 0.0))): periscope(0.17, 0.10, 0.12)
        box('paint', (0, 0.008, 0.155), (0.62, 0.016, 0.07), 0.004); [bolt((x, 0.016, 0.155), UP, 0.0095) for x in (-0.27, -0.09, 0.09, 0.27)]
    # an applied plate over the nose, bolted on; the ring to lift by
    box('paint', (0, 0.46, -1.336), (0.72, 0.42, 0.034), 0.010, seg=3); [bolt((a, 0.46 + b, -1.353), (0, 0, -1), 0.0125) for a in (-0.31, 0, 0.31) for b in (-0.165, 0.165)]
    with own(): text('stencil', '233', at((0, 0.44, -1.3535)) @ ry(math.pi), 0.17)

def tracker():
    """the tracking radar on its post over the front: a drum that turns, a ribbed housing, a dish with its mirror on a stalk"""
    if kit.Q == 2: box('paint', (0, 1.24, -0.76), (0.30, 0.46, 0.26))
    C = along((0, 1.045, -0.72), UP); lathe('paint', [(0.205, -0.01), (0.205, 0.014), (0.175, 0.024), (0.16, 0.03), (0.152, 0.09), (0.14, 0.10)], C, 60); [bolt((c, 1.06, -0.72 + s), UP, 0.0095) for c, s in turn(10, 0.19)]
    lathe('gear', [(0.135, 0.095), (0.148, 0.10), (0.148, 0.125), (0.135, 0.13), (0.125, 0.16), (0.12, 0.19)], C, 56)
    for s in (-1, 1): prism('paint', [(-0.80, 1.20), (-0.62, 1.20), (-0.62, 1.36), (-0.70, 1.50), (-0.82, 1.50), (-0.86, 1.40)], 'x', s * 0.175 - 0.016, s * 0.175 + 0.016, 0.006); lathe('gear', [(0.058, 0), (0.058, 0.012), (0.044, 0.019), (0.02, 0.021), (0, 0.021)], along((s * 0.191, 1.42, -0.76), (s, 0, 0)), 30); [bolt((s * 0.203, 1.42 + c, -0.76 + e), (s, 0, 0), 0.0055) for c, e in turn(5, 0.05)]
    box('paint', (0, 1.225, -0.71), (0.38, 0.04, 0.22), 0.008)
    F = along((0, 1.42, 0), (0, 0, -1)); lathe('paint', [(0, 0.60), (0.11, 0.603), (0.135, 0.62), (0.148, 0.65)] + [(r, 0.665 + 0.017 * i) for i in range(6) for r in ((0.158, 0.146) if i % 2 else (0.146, 0.158))] + [(0.148, 0.80), (0.13, 0.86), (0.12, 0.90)], F, 60)
    n, m = lv(72, 20, 12, 7), lv(12, 3, 2, 1); q = lambda k: (0.30 * k, 0.98 - 0.10 * (1 - k * k))
    bowl('paint', [q(i / m) for i in range(m + 1)], F, n); kit.lathe_as('gear', [(0.30, 0.98), (0.303, 0.968)] + [(q(i / m)[0], q(i / m)[1] - 0.02) for i in range(m - 1, 0, -1)] + [(0, 0.862)], F, n)
    if kit.Q != 2: ring('gear', (0, 1.42, -0.977), (0, 0, 1), 0.30, 0.012, 72, 10)
    if hi():   # ribs down the back of the dish, faint rings in it
        for i in range(12):
            a = i / 12 * math.tau; sweep('gear', [(math.cos(a) * r, 1.42 + math.sin(a) * r, -h + 0.026) for r, h in (q(0.44 + 0.55 * j / 6) for j in range(7))], flat(0.008, 0.02, 0.002))
        [ring('gear', (0, 1.42, -q(k)[1] - 0.0004), (0, 0, 1), 0.30 * k, 0.0014, 72, 6) for k in (0.4, 0.7)]
    lathe('gear', [(0.05, 0.878), (0.05, 0.895), (0.03, 0.905), (0.022, 0.92), (0.018, 1.17)], F, 32)
    with stand(1): lathe('gear', [(0.018, 1.165), (0.045, 1.185), (0.06, 1.192), (0.062, 1.205), (0.03, 1.215), (0, 1.217)], F, 36)
    tube('rubber', [(0.10, 1.36, -0.61), (0.13, 1.30, -0.52), (0.15, 1.12, -0.48), (0.15, 1.048, -0.47)], 0.0125, 0.06, 12); lathe('gear', [(0.03, 0), (0.03, 0.012), (0.018, 0.016)], along((0.15, 1.048, -0.47), UP), 20)
    with own():   # a camera strapped to the housing's side
        box('gear', (0.0, 1.605, -0.78), (0.11, 0.085, 0.2), 0.012, seg=3); lathe('gear', [(0.036, 0), (0.036, 0.03), (0.031, 0.033), (0.028, 0.02)], along((0.0, 1.605, -0.88), (0, 0, -1)), 28); lathe('glass', [(0.029, 0.018), (0, 0.022)], along((0.0, 1.605, -0.88), (0, 0, -1)), 24); box('gear', (0.0, 1.57, -0.76), (0.07, 0.03, 0.10), 0.005); prism('gear', [(-0.94, 1.652), (-0.72, 1.652), (-0.72, 1.658), (-0.94, 1.658)], 'x', -0.062, 0.062, 0.002)

def flank():   # what's alike left and right
    # the gun's carrier through the wall: a drum in a bolted, faired collar
    F = along((0.86, 0.6, -0.3), (1, 0, 0)); lathe('paint', [(0.27, -0.10), (0.265, 0.05), (0.25, 0.075), (0.21, 0.088), (0.20, 0.115), (0.15, 0.122), (0, 0.122)], F, 64); [bolt((0.9405, 0.6 + c, -0.3 + s), (1, 0, 0), 0.0115) for c, s in turn(10, 0.234, 0.15)]
    # the belt's way out to the gun: a chute of overlapping plates
    for i in range(6): t = i / 5; box('gear', (0.97 + 0.05 * t, 0.36 + 0.12 * t, 0.14 - 0.034 * i), (0.13, 0.15, 0.026), 0.006, rx(-0.4 + 0.35 * t))
    # the bin behind it: its front corner cut away, a lid on hinges, two catches, straps' eyes; the outer face for the team's stripe
    prism('paint', [(0.66, 0.15), (1.26, 0.15), (1.26, 0.58), (0.60, 0.58), (0.60, 0.26)], 'x', 0.79, 1.07, 0.012, 3); box('paint', (0.955, 0.588, 0.93), (0.246, 0.022, 0.684), 0.006); hinge((0.845, 0.60, 0.66), (0.845, 0.60, 1.20), UP, 0.0095, 9); [latch((1.071, 0.555, z), (1, 0, 0), (0, -1, 0), 0.9) for z in (0.72, 1.14)]
    box('paint', (1.071, 0.25, 0.96), (0.008, 0.11, 0.50), 0.0035, seg=3); weld([(1.071, 0.158, 0.70), (1.071, 0.158, 1.24)], 0.006)
    # three smoke dischargers on the leaning wall, on a wedge bolted to it
    with frame(on(W(0.93, -0.55), LEAN)): box('paint', (0, 0.012, 0), (0.15, 0.03, 0.40), 0.006); [bolt((a, 0.027, b), UP, 0.009) for a in (-0.055, 0.055) for b in (-0.17, 0.17)]
    d = V3(0.50, 0.62, -0.62).normalized()
    for i in range(3):
        p = W(0.93, -0.68 + i * 0.125, 0.045); D = along(p, d)
        if not hi():
            if kit.Q < 2: kit.lathe_as('gear', [(0, -0.03), (0.036, -0.03), (0.036, 0.175), (0, 0.182)], D, (9, 5)[kit.Q])
            continue
        lathe('gear', [(0, -0.03), (0.031, -0.03), (0.0365, -0.02), (0.0365, 0.018), (0.033, 0.024), (0.033, 0.15), (0.0355, 0.154), (0.0355, 0.172), (0.032, 0.176)], D, 28); lathe('rubber', [(0.0325, 0.171), (0.033, 0.18), (0.028, 0.187), (0.008, 0.188), (0, 0.189)], D, 26); ring('steel', p + d * 0.09, d, 0.034, 0.0022, 28, 6)
    # the rail along the wall, eyes to lift by, a step
    P = [W(0.80, -0.40, -0.004), W(0.80, -0.36, 0.062), W(0.80, 0.44, 0.062), W(0.80, 0.48, -0.004)]; tube('gear', P, 0.0135, 0.05, 14); cyl('gear', W(0.80, 0.04, -0.002), W(0.80, 0.04, 0.062), 0.009, None, 12); [lathe('gear', [(0.028, 0), (0.025, 0.007), (0.014, 0.012)], along(W(0.80, z, 0.0), LEAN), 18) for z in (-0.40, 0.04, 0.48)]
    for z in (-0.84, 0.78): eye(W(0.99, z), LEAN, (0, 0, 1), 0.045, 0.015)
    prism('gear', [(-0.86, 0.13), (-0.62, 0.13), (-0.62, 0.145), (-0.86, 0.145)], 'x', 0.88, 1.0, 0.004); [prism('gear', [(0.90, 0.05), (0.915, 0.05), (0.99, 0.13), (0.90, 0.13)], 'z', z - 0.006, z + 0.006, 0.002) for z in (-0.83, -0.65)]
    # the hatch: a thick rounded lid on a side hinge, blocks to look through low in its ring
    x, z = 0.40, 0.13; C = along((x, 1.05, z), UP)
    if kit.Q == 2: kit.lathe_as('paint', [(0.28, -0.01), (0.255, 0.075), (0.18, 0.105), (0, 0.11)], C, 9)
    else:
        lathe('paint', [(0.285, -0.008), (0.28, 0.014), (0.262, 0.024), (0.256, 0.062), (0.246, 0.07)], C, 72); ringweld((x, 1.054, z), 0.287); lathe('rubber', [(0.247, 0.062), (0.246, 0.074), (0.233, 0.077)], C, 56)
        lathe('paint', [(0.24, 0.06), (0.24, 0.085), (0.226, 0.10), (0.15, 0.112), (0.06, 0.115), (0, 0.1155)], C, 64); handle((x - 0.075, 1.163, z - 0.07), (x + 0.075, 1.163, z - 0.07), UP, 0.036, 0.0078)
        with frame(at((x, 1.09, z + 0.235))): hinge((-0.09, 0.03, 0.02), (0.09, 0.03, 0.02), UP, 0.019, 5); [bar('paint', [(e, 0.04, 0.02), (e, 0.066, -0.06), (e, 0.074, -0.14)], 0.038, 0.014, 0.03) for e in (-0.05, 0.05)]; [prism('paint', [(-0.02, -0.04), (0.055, -0.04), (0.035, 0.03), (0.005, 0.03)], 'x', e - 0.009, e + 0.009, 0.003) for e in (-0.1, 0.1)]
    with frame(at((x, 1.05, z - 0.335))): periscope(0.17, 0.10, 0.11)
    with frame(at((x - 0.235, 1.05, z - 0.25), ry(0.75))): periscope(0.14, 0.09, 0.09)
    # an air grille over the rear of the roof
    with frame(at((0.0, 1.052, 0.0))): louvres(0.36, 0.60, 0.50, 0.82, 6, 0.028)
    # the warning receiver on the back corner
    p = V3(0.70, 0.76, 1.13); n = V3(0.75, 0.25, 0.6).normalized(); lathe('paint', [(0.06, -0.06), (0.06, 0.03), (0.052, 0.04), (0.042, 0.041), (0.040, 0.034), (0, 0.034)], along(p, n), 36); lathe('glass', [(0.043, 0.036), (0.03, 0.046), (0, 0.05)], along(p, n), 28)

def mast():
    """the search radar's stand: a turned foot, a column, four braced legs up to the turning joint"""
    C = along((0, 1.02, 1.0), UP); lathe('paint', [(0.30, -0.06), (0.30, 0.018), (0.285, 0.030), (0.12, 0.034), (0, 0.034)], C, 72); [bolt((c, 1.051, 1.0 + s), UP, 0.0105) for c, s in turn(12, 0.265, 0.13)]
    if hi(): lathe('gear', [(0.085, 0.03), (0.085, 0.05), (0.07, 0.06), (0.066, 0.27), (0.08, 0.275)], C, 40)
    else: kit.lathe_as('gear', [(0.074, 0.02), (0.074, 0.31), (0, 0.31)], C, (14, 8, 5)[kit.Q])
    for i in range(4):
        a = i / 4 * math.tau + math.pi / 4; c, s = math.cos(a), math.sin(a); cyl('gear', (c * 0.225, 1.05, 1.0 + s * 0.225), (c * 0.085, 1.285, 1.0 + s * 0.085), 0.0155, None, 14); box('gear', (c * 0.225, 1.06, 1.0 + s * 0.225), (0.055, 0.02, 0.055), 0.004, ry(-a))
        b = a + math.pi / 2; q = lambda t, u: (math.cos(t) * u, math.sin(t) * u); p0, p1 = q(a, 0.178), q(b, 0.178); cyl('gear', (p0[0], 1.13, 1.0 + p0[1]), (p1[0], 1.13, 1.0 + p1[1]), 0.0085, None, 10)
    lathe('gear', [(0.10, 0.262), (0.14, 0.27), (0.14, 0.30), (0.125, 0.306)], C, 56)
    with own(): tube('rubber', [(0.05, 1.27, 1.04), (0.10, 1.18, 1.10), (0.16, 1.07, 1.18), (0.19, 0.99, 1.26), (0.20, 0.86, 1.33)], 0.0145, 0.06, 14)

def stern():
    with own():
        # the generator's door on the back plate: louvres, two hinges, a handle; its pipe beside it
        box('paint', (-0.28, 0.50, 1.325), (0.60, 0.54, 0.03), 0.010, seg=3)
        with frame(on((-0.28, 0.54, 1.34), (0, 0, 1), UP)): louvres(-0.21, 0.21, -0.16, 0.16, 7, 0.028)
        for y in (0.34, 0.66): hinge((-0.575, y - 0.05, 1.345), (-0.575, y + 0.05, 1.345), (0, 0, 1), 0.012, 5)
        latch((-0.02, 0.30, 1.342), (0, 0, 1), (1, 0, 0), 1.0); [bolt((-0.28 + a, 0.27, 1.341), (0, 0, 1), 0.0095) for a in (-0.22, -0.07, 0.07)]
        P = [(0.10, 0.82, 1.26), (0.10, 0.82, 1.38), (0.17, 0.82, 1.42), (0.34, 0.82, 1.42)]; sweep('gear', fillet(P, 0.05, 8), circ(0.040, 26)); lathe('gear', [(0.065, -0.05), (0.065, 0.012), (0.045, 0.018)], along((0.10, 0.82, 1.315), (0, 0, 1)), 30); lathe('dark', [(0.035, 0.001), (0, 0.001)], along(P[-1], (1, 0, 0)), 20); ring('gear', P[-1], (1, 0, 0), 0.038, 0.005, 28, 8)
        # two cans in a rack
        for x in (0.265, 0.435): jerry(at((x, 0.20, 1.478)) @ Matrix.Diagonal((0.88, 0.88, 0.88, 1)))
        t = 0.011; tube('paint', [(0.155, 0.42, 1.32), (0.155, 0.42, 1.645), (0.545, 0.42, 1.645), (0.545, 0.42, 1.32)], t, 0.04, 12); tube('paint', [(0.155, 0.21, 1.32), (0.155, 0.21, 1.645), (0.545, 0.21, 1.645), (0.545, 0.21, 1.32)], t, 0.04, 12); [cyl('paint', (x, 0.21, 1.645), (x, 0.42, 1.645), 0.008, None, 10) for x in (0.18, 0.35, 0.52)]; box('paint', (0.35, 0.195, 1.480), (0.40, 0.014, 0.33), 0.004)
        # a net rolled up and strapped along the left flank's rail, a number on the wall
        soft('net', tuple(W(0.90, 0.02, 0.078)), tuple(W(0.90, 0.72, 0.078)), 0.17, 0.15, 0.95, (0.2, 0.8), 0.018, up=(0, 1, 0), seed=31)
        for s in (-1, 1):
            n = V3(s * LEAN.x, LEAN.y, 0); y = V3(0, 1, 0); y = (y - n * y.dot(n)).normalized(); p = W(0.665, 0.60, 0.0012); p.x *= s; text('stencil', '233', lay(p, y.cross(n), y), 0.135)
        text('stencil', 'NO STEP', at((0.0, 1.0512, 0.62), rx(-math.pi / 2)), 0.05); prism('grip', [(-0.13, -0.30), (-0.13, 0.52), (0.13, 0.52), (0.13, -0.30)], 'y', 1.049, 1.055, 0.0015)
    for w in WHIPS: aerial(*w)

def turret():
    shell(); glacis(); tracker(); mast(); stern()
    for s in (-1, 1):
        with side(s): flank()

# ---- the guns ----------------------------------------------------------------------------------------------------------------
def one():
    x, F = 1.16, along((1.15, 0, 0), (0, 0, -1)); o = lambda w, a, b, e: [(x + p, q) for p, q in oct8(w, a, b, e)]
    loft('paint', [(-0.52, o(0.10, -0.12, 0.12, 0.05)), (-0.44, o(0.15, -0.2, 0.2, 0.06)), (0.40, o(0.15, -0.2, 0.2, 0.06)), (0.475, o(0.12, -0.16, 0.16, 0.05))], 0.014, 3)
    box('paint', (x, 0.215, 0.10), (0.20, 0.045, 0.52), 0.012, seg=3); [box('paint', (x, 0.24, z), (0.17, 0.010, 0.030), 0.004) for z in (-0.08, 0.02, 0.12, 0.22)]; latch((x + 0.101, 0.225, 0.28), (1, 0, 0), (0, -1, 0), 0.8); hinge((x - 0.105, 0.232, -0.13), (x - 0.105, 0.232, 0.33), UP, 0.009, 9)
    box('paint', (x + 0.153, 0.0, -0.02), (0.012, 0.24, 0.62), 0.005, seg=3); [bolt((x + 0.159, a, -0.02 + b), (1, 0, 0), 0.0095) for a in (-0.09, 0.09) for b in (-0.27, 0.0, 0.27)]; handle((x + 0.158, 0.0, -0.16), (x + 0.158, 0.0, 0.12), (1, 0, 0), 0.034, 0.0075)
    with stand(1): cyl('gear', (0.95, 0, 0), (1.03, 0, 0), 0.135, None, 48, 0.006)
    prism('gear', [(0.02, -0.195), (0.30, -0.195), (0.25, -0.30), (0.07, -0.30)], 'x', x - 0.075, x + 0.075, 0.008); box('dark', (x, -0.301, 0.16), (0.13, 0.004, 0.15), 0.0)
    lathe('gear', [(0.07, 0), (0.07, 0.02), (0.05, 0.03), (0.032, 0.032), (0.03, 0.08), (0, 0.082)], along((x, 0, 0.475), (0, 0, 1)), 32)
    # the jacket: a sleeve in close fins, a band every so often, the pipe that fills it; the barrel, its flared flash hider
    if kit.Q == 2: return kit.lathe_as('gear', [(0.082, 0.48), (0.082, 2.05), (0.034, 2.08), (0.030, 2.68), (0.055, 2.9), (0, 2.86)], F, 6)
    lathe('paint', [(0.105, 0.50), (0.105, 0.53), (0.095, 0.54), (0.078, 0.542)], F, 56); [bolt((1.15 + c, s, -0.541), (0, 0, -1), 0.0075) for c, s in turn(8, 0.0925)] if hi() else None
    if hi():
        pr = [(0.074, 0.53)]
        for i in range(56): h = 0.565 + i * 0.0262; pr += [(0.0735, h), (0.0855, h + 0.002), (0.0855, h + 0.007), (0.0735, h + 0.009)]
        lathe('gear', pr + [(0.0735, 2.05)], F, 56)
    else: kit.lathe_as('gear', [(0.082, 0.53), (0.082, 2.05)], F, (14, 8)[kit.Q])
    for h in (0.93, 1.46): lathe('gear', [(0.074, h - 0.03), (0.093, h - 0.026), (0.093, h + 0.026), (0.074, h + 0.03)], F, 52); box('gear', (1.15, 0.098, -h), (0.03, 0.022, 0.036), 0.004)
    lathe('gear', [(0.074, 2.03), (0.094, 2.036), (0.094, 2.075), (0.082, 2.085), (0.05, 2.10), (0.034, 2.105)], F, 52)
    sweep('gear', fillet([(1.15, 0.075, -2.055), (1.15, 0.115, -2.055), (1.15, 0.115, -0.60), (1.15, 0.10, -0.50)], 0.03, 6), circ(0.0095, 12)) if kit.Q != 1 else None
    lathe('gear', [(0.035, 2.09), (0.0335, 2.30), (0.030, 2.66), (0.030, 2.72)], F, 44); lathe('gear', [(0.030, 2.655), (0.042, 2.662), (0.042, 2.70), (0.036, 2.706), (0.038, 2.75), (0.056, 2.895), (0.0545, 2.9), (0.050, 2.897), (0.032, 2.76), (0.0165, 2.752), (0.0155, 2.70)], F, 48); lathe('dark', [(0.0157, 2.72), (0, 2.72)], F, 22)
    if hi():
        for i in range(8): t = i / 8 * math.tau; q = 0.047; box('dark', (1.15 + math.cos(t) * q, math.sin(t) * q, -2.822), (0.009, 0.010, 0.075), 0.002, rz(t) @ ry(-0.124))
def gun():
    for s in (-1, 1):
        with side(s): one()

# ---- the search radar ----------------------------------------------------------------------------------------------------------------
def face(k, a, out=0.0): return (math.cos(a) * 0.66 * k, 0.45 + math.sin(a) * 0.28 * k, -0.02 - 0.16 * k * k + out)
def radar():
    C = along((0, 0, 0), UP); lathe('gear', [(0.112, -0.035), (0.125, -0.025), (0.125, 0.03), (0.112, 0.045), (0.09, 0.05), (0.085, 0.085), (0.06, 0.095)], C, 56); [bolt((c, 0.048, s), UP, 0.007) for c, s in turn(8, 0.102)]
    if hi(): lathe('paint', [(0.055, 0.08), (0.055, 0.21), (0.045, 0.22)], C, 36)
    else: kit.lathe_as('paint', [(0.12, -0.035), (0.12, 0.04), (0.056, 0.09), (0.056, 0.23), (0, 0.23)] if kit.Q < 2 else [(0.075, -0.05), (0.06, 0.34), (0, 0.34)], C, (14, 8, 5)[kit.Q])
    # the dish: an oval bowl, open side ahead; its rim a pipe
    n, m = lv(72, 20, 12, 8), lv(10, 3, 2, 1); ks = [i / m for i in range(1, m + 1)]
    v = [face(0, 0)] + [face(k, i / n * math.tau) for k in ks for i in range(n)]; f = [(0, 1 + i, 1 + (i + 1) % n) for i in range(n)]
    for j in range(m - 1): f += [(1 + j * n + i, 1 + (j + 1) * n + i, 1 + (j + 1) * n + (i + 1) % n, 1 + j * n + (i + 1) % n) for i in range(n)]
    t = 0.022; k0 = len(v); v2 = v + [(x, y, z + t) for x, y, z in v]; e = [(1 + (m - 1) * n + i, 1 + (m - 1) * n + (i + 1) % n) for i in range(n)]
    bm = bmesh.new(); vs = [bm.verts.new(p) for p in v2]; [bm.faces.new([vs[i] for i in q]) for q in f + [tuple(i + k0 for i in q[::-1]) for q in f] + [(a, a + k0, b + k0, b) for a, b in e]]; bmesh.ops.recalc_face_normals(bm, faces=bm.faces); put_bm('paint', bm)
    if hi():
        sweep('gear', [V3(*face(1, i / 96 * math.tau, 0.010)) for i in range(96)], circ(0.0125, 10), closed=True)
        for k in (0.35, 0.68): sweep('gear', [V3(*face(k, i / 72 * math.tau, -0.002)) for i in range(72)], circ(0.0016, 6), closed=True)
    # the lattice behind: two chords, uprights between them, slanting ties to the rim
    B = lambda x, y: V3(x, y, 0.060)
    if kit.Q in (None, 0):
        for y in (0.36, 0.54): cyl('gear', B(-0.46, y), B(0.46, y), 0.0125, None, 14)
        for x in (-0.44, -0.22, 0.0, 0.22, 0.44): cyl('gear', B(x, 0.36), B(x, 0.54), 0.0105, None, 12)
    if hi():
        for i in range(4): x0 = -0.44 + i * 0.22; cyl('gear', B(x0, 0.36 if i % 2 else 0.54), B(x0 + 0.22, 0.54 if i % 2 else 0.36), 0.0075, None, 10)
        for x in (-0.44, -0.22, 0.0, 0.22, 0.44):
            for y, s in ((0.36, -1), (0.54, 1)):
                a = math.atan2(s * 0.8, x / 0.66 * 1.3); q = V3(*face(0.86, a, 0.024)); cyl('gear', B(x, y), q, 0.0075, None, 10)
        for s in (-1, 1): q = V3(*face(0.93, 0 if s > 0 else math.pi, 0.024)); [cyl('gear', B(s * 0.44, y), q, 0.0085, None, 10) for y in (0.36, 0.54)]
    # the yoke that carries it, tilted by a screw jack
    with stand(1): bar('paint', [(-0.33, 0.44, 0.085), (-0.33, 0.21, 0.055), (0.33, 0.21, 0.055), (0.33, 0.44, 0.085)], 0.055, 0.028, 0.05, up=(0, 0, 1)) if hi() else [box('paint', (0, 0.215, 0.055), (0.68, 0.030, 0.055)), box('paint', (-0.33, 0.33, 0.07), (0.030, 0.24, 0.055)), box('paint', (0.33, 0.33, 0.07), (0.030, 0.24, 0.055))]
    for s in (-1, 1): lathe('gear', [(0.034, 0), (0.034, 0.012), (0.024, 0.018), (0, 0.019)], along((s * 0.344, 0.43, 0.083), (s, 0, 0)), 26); cyl('gear', (s * 0.33, 0.43, 0.083), (s * 0.26, 0.43, 0.060), 0.016, None, 14)
    cyl('gear', (0, 0.215, 0.085), (0, 0.36, 0.075), 0.017, 0.011, 18); box('gear', (0, 0.225, 0.085), (0.07, 0.06, 0.05), 0.008, seg=3)
    # the horn ahead on its arm
    with stand(1): sweep('gear', fillet([(0, 0.19, 0.0), (0, 0.19, -0.14), (0, 0.27, -0.42), (0, 0.41, -0.50)], 0.10, 7) if hi() else [(0, 0.19, 0.0), (0, 0.23, -0.30), (0, 0.41, -0.50)], circ(0.0165, 16 if hi() else 5))
    with stand(1): lathe('gear', [(0, -0.075), (0.026, -0.075), (0.032, -0.06), (0.032, -0.02), (0.05, 0.03), (0.047, 0.034), (0.03, 0.0)], along((0, 0.445, -0.50), (0, 0, 1)), 28)
    lathe('dark', [(0.031, 0.002), (0, 0.002)], along((0, 0.445, -0.50), (0, 0, 1)), 20)

def parts(own=''):
    """own: what goes before its joints' names where it shares a sheet with the IFV"""
    with joint(own + 'turret'): turret()
    with joint(own + 'gun'): gun()
    with joint(own + 'radar'): radar()
def build(): parts(); return kit.finish()

if __name__ == '__main__':
    from air import save
    save(build)
