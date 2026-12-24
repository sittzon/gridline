"""The Vael tank at full detail: the original the game's MBT-4 is baked from (docs/finish-plan.md 2e). The shape, the
seats, the guns' pivots, the wheels and the track's path are the game's (build_tank in build_models.py): hull space has
the ground at y 0 and -Z forward, the turret turns about (0, 1.48, -0.1), the gun about the turret's (0, 0.4, -1.6), the
tracks run at x +-1.45. Every part the game moves is a joint of its own (JOINTS); the running gear is made once, true
size, its axle along x and its outer face toward +x."""
import math, sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *
import kit

TURRET, GUN = (0, 1.48, -0.1), (0, 1.88, -1.7)
JOINTS = {'hull': (0, 0, 0), 'turret': TURRET, 'gun': GUN, 'barrel': GUN}
WHEELS = [(0.38, -2.45 + k * 0.82) for k in range(7)]; IDLER, SPROCKET = (0.66, -3.0), (0.7, 3.0)
WHEEL_D, CAMO = 0.66, 'vael'
PATH = [(-2.45, 0.38, 0.36), (2.47, 0.38, 0.36), (3.0, 0.7, 0.37), (-3.0, 0.66, 0.33)]   # the track's circles, TANKS' in public/js/models.js
UP = (0, 1, 0)

def on(p, n, back=(0, 0, 1)):
    """a plate's own frame at p: y off it (n), z along it toward the back"""
    y = Vector(n).normalized(); z = Vector(back); z = (z - y * z.dot(y)).normalized(); x = y.cross(z)
    return at(p) @ Matrix((x, y, z)).transposed().to_4x4()

# ---- running gear ---------------------------------------------------------------------------------------------------
def link():
    """one double-pin track link, 0.158 m of track along z, the ground side -y (the game lays 182 a side)"""
    if not hi():
        with stand():
            if kit.Q == 2: return box('track', (0, -0.004, 0), (0.64, 0.07, 0.158))
            box('track', (0, -0.001, 0), (0.55, 0.043, 0.128))
            for s in (-1, 1): box('track', (s * 0.297, 0, 0.079), (0.043, 0.045, 0.092))
            for s in (-1, 1): prism('rubber', [(s * 0.15 - 0.108, -0.048), (s * 0.15 + 0.108, -0.048), (s * 0.15 + 0.108, 0.048), (s * 0.15 - 0.108, 0.048)], 'y', -0.042, -0.0215)
            box('track', (0, 0.066, 0), (0.046, 0.1, 0.1), fn=lambda x, y, z: (x, y, z * (1 - 0.62 * (y + 0.5))))
        return
    for s in (-1, 1):
        x0 = s * 0.15
        prism('track', [(-0.062, -0.012), (-0.05, -0.02), (0.05, -0.02), (0.062, -0.012), (0.062, 0.012), (0.045, 0.02), (-0.045, 0.02), (-0.062, 0.012)], 'x', x0 - 0.118, x0 + 0.118, 0.004)
        for z in (-0.045, 0.045): cyl('track', (x0 - 0.124, 0, z), (x0 + 0.124, 0, z), 0.0205, None, 18, 0.003)   # the pins' bushes
        # the wheels' path on top, worn bright, with its two shallow recesses
        for dx in (-0.055, 0.055): box('steel', (x0 + dx, 0.0195, 0), (0.095, 0.006, 0.074), 0.003)
        # the rubber pad under it: two chevron blocks on a backing plate
        box('track', (x0, -0.022, 0), (0.222, 0.008, 0.106), 0.002)
        for dx in (-0.055, 0.055): prism('rubber', [(dx - 0.05, -0.044), (dx + 0.05, -0.052), (dx + 0.05, 0.044), (dx - 0.05, 0.052)] if s < 0 else [(dx - 0.05, -0.052), (dx + 0.05, -0.044), (dx + 0.05, 0.052), (dx - 0.05, 0.044)], 'y', -0.042, -0.024, 0.004, M=at((x0, 0, 0)))
        # the end connector, joining this link's pin to the next's, with its wedge bolt
        prism('track', [(0.034, -0.012), (0.045, -0.0225), (0.113, -0.0225), (0.124, -0.012), (0.124, 0.012), (0.113, 0.0225), (0.045, 0.0225), (0.034, 0.012)], 'x', s * 0.276, s * 0.318, 0.005)
        bolt((s * 0.297, -0.0222, 0.079), (0, -1, 0), 0.0085, 'track', False)
    for z in (-0.045, 0.045): cyl('steel', (-0.32, 0, z), (0.32, 0, z), 0.0125, None, 16, 0.002)
    # the guide horn between the wheels
    prism('track', [(-0.056, -0.022), (0.056, -0.022), (0.05, 0.02), (0.03, 0.104), (0.014, 0.116), (-0.014, 0.116), (-0.03, 0.104), (-0.05, 0.02)], 'x', -0.024, 0.024, 0.008, 3)

def wheel():
    """a road wheel: two dished aluminium discs on one hub, each with its rubber tyre; 0.66 m across, 0.5 wide"""
    M = ry(math.pi / 2)   # (turned round z, laid along x)
    if not hi():
        n = (28, 16, 10)[kit.Q]
        for s in ((1, -1) if kit.Q < 2 else (1,)):
            X = M if s > 0 else M @ Matrix.Diagonal((1, 1, -1, 1)); a = 0.07 if kit.Q < 2 else -0.24
            P = [(0.262, a), (0.33, a), (0.33, 0.23), (0.317, 0.2445), (0.285, 0.249), (0.27, 0.23)] + ([(0.236, 0.2), (0.178, 0.196), (0.158, 0.22), (0.108, 0.222), (0.086, 0.245), (0.077, 0.29), (0, 0.292)] if s > 0 and kit.Q == 0 else [(0.2, 0.2), (0.086, 0.23), (0, 0.29)] if s > 0 and kit.Q == 1 else [(0, 0.22)])
            if kit.Q == 2: P = [(0, a), (0.33, a), (0.33, 0.235), (0, 0.24)]
            with stand(): kit.lathe_as('paint', P, X, n)
        if kit.Q < 2: kit.lathe_as('gear', [(0.12, -0.08), (0.12, 0.08)], M, n // 2)
        return
    for s in (1, -1):
        X = M if s > 0 else M @ Matrix.Diagonal((1, 1, -1, 1))
        # tyre: a slightly crowned band with a worn shoulder and a moulded edge line
        lathe('rubber', [(0.287, 0.07), (0.3, 0.066), (0.322, 0.068), (0.329, 0.078), (0.33, 0.1), (0.3305, 0.155), (0.33, 0.21), (0.329, 0.232), (0.322, 0.243), (0.316, 0.2445), (0.314, 0.2425), (0.3, 0.2445), (0.287, 0.24)], X, 72)
        # the rim, the dish and the hub's face
        lathe('paint', [(0.0, 0.058), (0.14, 0.058), (0.2, 0.068), (0.272, 0.062), (0.288, 0.064), (0.2885, 0.245), (0.284, 0.25), (0.277, 0.25), (0.272, 0.244), (0.268, 0.222), (0.256, 0.208), (0.236, 0.2), (0.2, 0.192), (0.182, 0.196), (0.17, 0.212), (0.158, 0.22), (0.0, 0.22)], X, 72)
    with frame(M):
        for i in range(12):   # the discs' bolts, and the dish's pressed bosses between them
            a = i / 12 * math.tau; c, s = math.cos(a), math.sin(a)
            bolt((c * 0.142, s * 0.142, 0.22), (0, 0, 1), 0.0125, 'gear')
            a += math.pi / 12; lathe('paint', [(0.024, -0.004), (0.02, 0.006), (0.012, 0.009), (0, 0.009)], at((math.cos(a) * 0.219, math.sin(a) * 0.219, 0.1945)), 16)
        # the hub cap: an oil bath with its sight glass, screws and filler plug
        lathe('paint', [(0.108, 0.218), (0.108, 0.232), (0.104, 0.236), (0.092, 0.237), (0.088, 0.241), (0.084, 0.278), (0.077, 0.29), (0.05, 0.293), (0.046, 0.288), (0.042, 0.286)], None, 48)
        lathe('glass', [(0.043, 0.285), (0.03, 0.29), (0, 0.292)], None, 32)
        for i in range(6): a = (i + 0.5) / 6 * math.tau; bolt((math.cos(a) * 0.098, math.sin(a) * 0.098, 0.236), (0, 0, 1), 0.0062, 'gear', False)
        bolt((0.062, 0.02, 0.291), (0, 0, 1), 0.0075, 'steel', False)

def sprocket():
    """the drive sprocket: two toothed rings bolted to a carrier; 0.68 m across the tooth tips"""
    N = 12
    if not hi():
        with stand():
            for s in (-1, 1):
                P = []
                for i in range(N):
                    a = i / N * math.tau
                    for da, r in (((-0.33, 0.276), (-0.1, 0.336), (0.1, 0.336), (0.33, 0.276)) if kit.Q == 0 else ((0, 0.335), (0.5, 0.275))): P.append((math.sin(a + da / N * math.tau) * r, math.cos(a + da / N * math.tau) * r))
                if kit.Q == 2: P = P[::2]
                t = kit.TOL; kit.TOL = (0, 0, 0); prism('steel', P, 'x', s * 0.157 - 0.022, s * 0.157 + 0.022); kit.TOL = t
            kit.lathe_as('paint', [(0.215, -0.19), (0.215, 0.19), (0.17, 0.172), (0.128, 0.182), (0.12, 0.24), (0, 0.262)] if kit.Q == 0 else [(0.215, -0.19), (0.215, 0.19), (0.125, 0.18), (0.11, 0.25), (0, 0.255)], ry(math.pi / 2), (20, 12, 7)[kit.Q])
        return
    for s in (-1, 1):
        P = []
        for i in range(N):   # a tooth's outline: root, flank, a worn tip
            a = i / N * math.tau
            for da, r in ((-0.5, 0.272), (-0.33, 0.276), (-0.2, 0.3), (-0.1, 0.334), (-0.055, 0.34), (0.055, 0.34), (0.1, 0.334), (0.2, 0.3), (0.33, 0.276)): P.append((math.sin(a + da / N * math.tau) * r, math.cos(a + da / N * math.tau) * r))
        hole = [(math.sin(i / 48 * math.tau) * 0.2, math.cos(i / 48 * math.tau) * 0.2) for i in range(48)]
        prism('steel', P, 'x', s * 0.157 - 0.022, s * 0.157 + 0.022, 0.005, 2, [hole])
        for i in range(N): a = (i + 0.5) / N * math.tau; bolt((s * 0.157 + 0.0225, math.sin(a) * 0.236, math.cos(a) * 0.236), (1, 0, 0), 0.013, 'gear')
    M = ry(math.pi / 2)
    lathe('paint', [(0, -0.2), (0.2, -0.2), (0.215, -0.19), (0.215, -0.135), (0.19, -0.125), (0.178, -0.1), (0.178, 0.1), (0.19, 0.125), (0.215, 0.135), (0.215, 0.186), (0.205, 0.196), (0.19, 0.19), (0.172, 0.172), (0.14, 0.17), (0.128, 0.182), (0.122, 0.236), (0.112, 0.25), (0.06, 0.254), (0.054, 0.264), (0, 0.266)], M, 64)
    with frame(M):
        for i in range(10): a = i / 10 * math.tau; bolt((math.cos(a) * 0.095, math.sin(a) * 0.095, 0.2505), (0, 0, 1), 0.011, 'gear')
        for i in range(6):   # mud holes in the drum
            a = i / 6 * math.tau; lathe('gear', [(0.03, 0.004), (0.026, 0.006), (0.022, -0.004), (0.02, -0.02), (0, -0.02)], along((math.cos(a) * 0.1785, math.sin(a) * 0.1785, 0), (math.cos(a), math.sin(a), 0)), 24)

# ---- the hull ---------------------------------------------------------------------------------------------------------
GL = on((0, 1.46, -2.3), (0, 0.62, -0.22)); NOSE = on((0, 1.24, -2.92), (0, 0.38, -0.18))   # the upper glacis and the plate below it

def hull_shell():
    def poly(yb, yt, inset=0.0):
        ys = min(max(1.12, yb + 0.01), yt - 0.04); e = min(0.06, (yt - ys) * 0.5); a, b = 1.15 - inset, 1.84 - inset
        return [(-a, yb), (a, yb), (a, ys), (b, ys), (b, yt - e), (b - 0.16, yt), (-b + 0.16, yt), (-b, yt - e), (-b, ys), (-a, ys)]
    loft('paint', [(-3.42, poly(0.9, 1.0, 0.12)), (-3.3, poly(0.78, 1.06, 0.02)), (-2.92, poly(0.44, 1.24)), (-2.3, poly(0.42, 1.46)), (2.85, poly(0.42, 1.46)), (3.12, poly(0.62, 1.42)), (3.2, poly(0.7, 1.36, 0.04))], 0.014, 3)
    # welds: the glacis to the roof and to the nose, the nose's lip, the sponsons to the belly
    weld([(-1.62, 1.464, -2.302), (1.62, 1.464, -2.302)], 0.011); weld([(-1.62, 1.245, -2.925), (1.62, 1.245, -2.925)], 0.011)
    weld([(-1.64, 1.063, -3.302), (1.64, 1.063, -3.302)], 0.009); weld([(-1.1, 0.782, -3.302), (1.1, 0.782, -3.302)], 0.011)
    for s in (-1, 1): weld([(s * 1.152, 1.118, -2.9), (s * 1.152, 1.118, 2.95)], 0.011)
    # the belly plate's access covers
    for z in (-1.6, 0.2, 1.9):
        box('paint', (0, 0.416, z), (0.62, 0.016, 0.5), 0.005)
        for x in (-0.27, 0, 0.27):
            for dz in (-0.21, 0.21): bolt((x, 0.408, z + dz), (0, -1, 0), 0.012)

def tile():
    """a reactive armour cassette: pressed steel, held down by two bolts in cups"""
    box('paint', (0, 0.045, 0), (0.428, 0.054, 0.272), 0.014, seg=3); box('paint', (0, 0.0735, 0), (0.352, 0.006, 0.2), 0.003)
    for dx in (-0.15, 0.15): lathe('paint', [(0.034, -0.002), (0.034, 0.006), (0.031, 0.0085), (0.02, 0.0085)], along((dx, 0.0765, 0), UP), 20); bolt((dx, 0.079, 0), UP, 0.0125)

def glacis():
    with frame(GL):
        # reactive armour: two rows of seven tiles on rails, each a pressed steel cassette held down by two bolts
        for r in range(2):
            z = -0.17 - r * 0.306
            for dz in (-0.075, 0.075): box('gear', (0, 0.009, z + dz), (3.14, 0.018, 0.034), 0.003)
            for i in range(7):
                x = -1.38 + i * 0.46
                stamp(('tile', (i * 2 + r) % 3), tile, at((x, 0, z)))
                weld([(x - 0.2, 0.02, z - 0.138), (x + 0.2, 0.02, z - 0.138)], 0.006)
        # a cable run over to the right headlamp, in clips
        P = [(1.62, 0.008, 0.02), (1.62, 0.012, -0.3), (1.6, 0.012, -0.62), (1.42, 0.012, -0.665)]; tube('rubber', P, 0.009, 0.06, 10)
        for z in (-0.08, -0.24, -0.4, -0.56): box('gear', (1.62 - max(0, -z - 0.4) * 0.1, 0.016, z), (0.044, 0.006, 0.018), 0.002); screw((1.638 - max(0, -z - 0.4) * 0.1, 0.018, z), UP, 0.005, 'gear')
    with frame(NOSE):
        # spare links lying across the nose, under a bolted bar
        for i in range(6): stamp('link', link_, at((-0.79 + i * 0.316 + 0.0, 0.05, -0.19)) @ ry(math.pi / 2) @ rz(math.pi))
        for z in (-0.02, -0.36): box('gear', (0, 0.012, z), (2.06, 0.024, 0.03), 0.004)
        for x in (-1.0, 1.0): box('gear', (x, 0.045, -0.19), (0.05, 0.085, 0.05), 0.005); lathe('gear', [(0.03, 0), (0.03, 0.006), (0, 0.006)], along((x, 0.11, -0.19), UP), 16); bolt((x, 0.114, -0.19), UP, 0.014)
        box('gear', (0, 0.0985, -0.19), (2.08, 0.016, 0.055), 0.004)
    # the splash guard: a V of plate welded over the glacis, before the driver
    for s in (-1, 1):
        a, b = Vector((s * 0.01, 1.502, -1.6)), Vector((s * 1.27, 1.502, -1.2)); d = (b - a).normalized(); L = (b - a).length
        box('paint', (a + b) / 2, (L, 0.09, 0.022), 0.005, ry(-math.atan2(d.z, d.x)))
        n = d.cross(Vector(UP)).normalized()
        for k in (-1, 1): weld([a + n * 0.0135 * k + Vector((0, -0.039, 0)), b + n * 0.0135 * k + Vector((0, -0.039, 0))], 0.009)
        for t in (0.2, 0.5, 0.8): p = a.lerp(b, t) + n * 0.045 * (1 if n.z > 0 else -1); prism('paint', [(0, 0), (0.07, 0), (0, 0.07)], 'x', -0.006, 0.006, 0.002, M=at(p + Vector((0, -0.042, 0)) - n * 0.034 * (1 if n.z > 0 else -1)) @ ry(0 if n.z > 0 else math.pi))

def fronts():   # what's alike on both sides of the bow
    # mudguard: a pressed sheet with two ribs, hinged at the hull, its rubber flap clamped along the edge
    with frame(at((1.5, 1.095, -3.11), rx(-0.5))):
        with stand(): box('paint', (0, 0, 0), (0.68, 0.012, 0.58), 0.004)
        for x in (-0.18, 0.18): box('paint', (x, 0.009, -0.02), (0.05, 0.014, 0.46), 0.006)
        sweep('paint', [(-0.34, 0.004, 0.27), (-0.34, 0.004, -0.29), (0.34, 0.004, -0.29), (0.34, 0.004, 0.27)], circ(0.009, 10))
        hinge((-0.3, 0.012, 0.285), (0.3, 0.012, 0.285), UP, 0.012, 9)
        for x in (-0.27, -0.09, 0.09, 0.27): bolt((x, 0.006, -0.262), UP, 0.0085)
        handle((-0.07, 0.006, -0.17), (0.07, 0.006, -0.17), UP, 0.035, 0.006)
    with frame(at((1.5, 0.94, -3.365), rx(-0.2))):
        with stand(1): prism('rubber', [(-0.31, 0.105), (0.31, 0.105), (0.31, -0.08), (0.27, -0.125), (-0.27, -0.125), (-0.31, -0.08)], 'z', -0.008, 0.008, 0.003)
        box('gear', (0, 0.085, -0.012), (0.6, 0.036, 0.006), 0.002)
        for x in (-0.26, -0.13, 0, 0.13, 0.26): bolt((x, 0.085, -0.015), (0, 0, -1), 0.008)
        for y in (0.02, -0.03): box('rubber', (0, y, -0.009), (0.5, 0.01, 0.004), 0.0015)
    # headlamps: a cast housing with a main lamp, a blackout lamp and a marker, behind a tube guard
    box('paint', (1.25, 1.28, -3.19), (0.35, 0.2, 0.13), 0.026, seg=4); box('paint', (1.25, 1.17, -3.19), (0.24, 0.05, 0.11), 0.01)
    for x, r in ((1.325, 0.074), (1.155, 0.05)):
        lathe('gear', [(r * 1.18, -0.004), (r * 1.18, 0.012), (r * 1.1, 0.02), (r * 0.99, 0.021), (r * 0.95, 0.014)], along((x, 1.28, -3.255), (0, 0, -1)), 40)
        with stand(): lathe('lamp', [(r * 0.97, 0.012), (r * 0.8, 0.02), (r * 0.45, 0.0255), (0, 0.027)], along((x, 1.28, -3.255), (0, 0, -1)), 40)
        for i in range(3): a = i / 3 * math.tau + 0.5; screw((x + math.cos(a) * r * 1.09, 1.28 + math.sin(a) * r * 1.09, -3.276), (0, 0, -1), 0.005, 'gear')
    lathe('gear', [(0.055, 0.02), (0.052, 0.045), (0.04, 0.05), (0.0, 0.05)], along((1.155, 1.28, -3.255), (0, 0, -1)), 28); box('lamp', (1.155, 1.272, -3.306), (0.05, 0.008, 0.004), 0.001)   # the blackout hood's slot
    box('paint', (1.155, 1.302, -3.315), (0.09, 0.006, 0.05), 0.002)
    for x in (1.09, 1.41): bolt((x, 1.36, -3.255), (0, 0, -1), 0.007)
    tube('gear', [(1.05, 1.15, -3.18), (1.05, 1.43, -3.36), (1.45, 1.43, -3.36), (1.45, 1.15, -3.18)], 0.0145, 0.06, 14)
    tube('gear', [(1.25, 1.16, -3.2), (1.25, 1.27, -3.35), (1.25, 1.43, -3.36)], 0.011, 0.05, 12); tube('gear', [(1.05, 1.285, -3.275), (1.05, 1.285, -3.355), (1.45, 1.285, -3.355), (1.45, 1.285, -3.275)], 0.009, 0.03, 10)
    for x in (1.05, 1.45): lathe('gear', [(0.03, 0), (0.028, 0.008), (0.016, 0.014)], along((x, 1.148, -3.178), (0, 0.8, -0.5)), 20)
    tube('rubber', [(1.25, 1.24, -3.13), (1.25, 1.22, -3.06), (1.36, 1.215, -3.0), (1.42, 1.24, -2.95)], 0.01, 0.04, 10)
    # tow lugs burned from plate and welded on, a shackle in each
    for z, x, d in ((-3.33, 0.75, -1), (3.2, 0.9, 1)):
        for dx in (-0.045, 0.045):
            prism('paint', [(z, 0.69), (z, 0.92), (z + d * 0.06, 0.92), (z + d * 0.135, 0.85), (z + d * 0.135, 0.79), (z + d * 0.06, 0.72)], 'x', x + dx - 0.016, x + dx + 0.016, 0.005)
            for e in (-0.019, 0.019): weld([(x + dx + e, 0.7, z + d * 0.004), (x + dx + e, 0.915, z + d * 0.004)], 0.008)
        shackle((x, 0.82, z + d * 0.092), (0, -0.88, d * 0.42), 0.13, 0.019, 0.15)

def skirts():
    # the fender's edge: a folded plate with a rolled top, stiffeners inside, lashing loops along it
    with stand(): prism('paint', [(-2.98, 1.15), (3.2, 1.15), (3.2, 1.38), (3.12, 1.45), (-2.36, 1.45), (-2.93, 1.24)], 'x', 1.854, 1.866, 0.004)
    if hi(): sweep('paint', fillet([(1.86, 1.236, -2.935), (1.86, 1.45, -2.36), (1.86, 1.45, 3.12), (1.86, 1.385, 3.198)], 0.06, 6), circ(0.011, 12)); box('paint', (1.852, 1.158, 0.11), (0.05, 0.012, 6.18), 0.004)
    for z in (-1.87, -0.84, 0.19, 1.22, 2.25): box('paint', (1.8685, 1.3, z), (0.005, 0.28, 0.05), 0.002); [rivet((1.8705, y, z + dz), (1, 0, 0), 0.0062) for y in (1.19, 1.26, 1.33, 1.4) for dz in (-0.015, 0.015)]
    for z in (-2.12, -1.35, -0.3, 0.7, 1.75, 2.8): tube('paint', [(1.862, 1.39, z - 0.045), (1.895, 1.375, z - 0.045), (1.895, 1.375, z + 0.045), (1.862, 1.39, z + 0.045)], 0.0055, 0.015, 8)
    for z in (-0.95, 1.9):   # foot rungs
        tube('gear', [(1.864, 1.24, z - 0.13), (1.925, 1.225, z - 0.13), (1.925, 1.225, z + 0.13), (1.864, 1.24, z + 0.13)], 0.0095, 0.03, 10); [lathe('gear', [(0.02, 0), (0.018, 0.005), (0.01, 0.009)], along((1.866, 1.24, z + d), (1, 0, 0)), 16) for d in (-0.13, 0.13)]
    # three armoured modules at the front, hung from lugs
    for k in range(3):
        z = -2.75 + k * 0.85; z0, z1 = z - 0.41, z + 0.41
        out = [(z0 + (0.1 if k == 0 else 0), 1.19), (z1, 1.19), (z1, 0.53), (z0 + (0.0 if k else -0.02), 0.53)] if k else [(z0 + 0.12, 1.19), (z1, 1.19), (z1, 0.53), (z0 + 0.03, 0.53), (z0, 0.6)]
        prism('paint', out, 'x', 1.832, 1.95, 0.012, 3)
        for dz in (-0.2, 0.2):   # the hanger straps, bolted through
            box('paint', (1.9565, 0.862, z + dz), (0.014, 0.6, 0.084), 0.004)
            for y in (0.6, 0.78, 0.95, 1.12): bolt((1.9625, y, z + dz), (1, 0, 0), 0.013)
        weld([(1.9505, 1.178, z0 + 0.14), (1.9505, 1.178, z1 - 0.012)], 0.007); weld([(1.9505, 0.542, z0 + 0.06), (1.9505, 0.542, z1 - 0.012)], 0.007)
        for dz in (-0.28, 0.02, 0.3): box('gear', (1.885, 1.2, z + dz), (0.06, 0.05, 0.07), 0.006); cyl('gear', (1.85, 1.212, z + dz), (1.925, 1.212, z + dz), 0.011, None, 12, 0.002)
        handle((1.95, 0.72, z - 0.06), (1.95, 0.72, z + 0.06), (1, 0, 0), 0.035, 0.007)
        for y, dz in ((0.6, 0.0), (1.08, 0.06)): lathe('paint', [(0.02, -0.002), (0.018, 0.004), (0, 0.004)], along((1.95, y, z + dz), (1, 0, 0)), 18)
    # four light plates behind, each a pressed sheet with a rubber skirt along the bottom
    for k in range(3, 7):
        z = -2.75 + k * 0.85; z0, z1 = z - 0.41, z + 0.41
        with stand(): prism('paint', [(z0, 1.19), (z0, 0.77), (z0 + 0.06, 0.74), (z1 - 0.06, 0.74), (z1, 0.77), (z1, 1.19)] if kit.Q is None else [(z0, 1.19), (z0, 0.78), (z1, 0.78), (z1, 1.19)], 'x', 1.842, 1.858, 0.004)
        with stand(): prism('rubber', [(z0, 0.83), (z0, 0.72), (z0 + 0.14, 0.64), (z1 - 0.14, 0.64), (z1, 0.72), (z1, 0.83)], 'x', 1.857, 1.869, 0.003)
        box('paint', (1.8735, 0.815, z), (0.007, 0.034, 0.79), 0.002)
        for i in range(6): bolt((1.8765, 0.815, z - 0.35 + i * 0.14), (1, 0, 0), 0.0085)
        for y in (0.93, 1.05): prism('paint', [(z - 0.35, y), (z - 0.33, y + 0.016), (z + 0.33, y + 0.016), (z + 0.35, y), (z + 0.33, y - 0.016), (z - 0.33, y - 0.016)], 'x', 1.85, 1.867, 0.006, 3)   # pressed swages
        box('gear', (1.8615, 1.15, z), (0.009, 0.042, 0.8), 0.002)
        for i in range(5): bolt((1.866, 1.15, z - 0.34 + i * 0.17), (1, 0, 0), 0.0135)
        for dz in (-0.3, 0.3): hinge((1.858, 1.195, z + dz - 0.05), (1.858, 1.195, z + dz + 0.05), (1, 0, 0), 0.011, 3)

def bin_(x, z, w, ln, h=0.22, y=1.47):
    """a stowage bin on the fender: ribbed sides, a lid with a drip edge on a long hinge, two latches, a hasp"""
    box('paint', (x, y + h / 2 - 0.0225, z), (w, h + 0.045, ln), 0.009); box('paint', (x, y + h + 0.004, z), (w + 0.022, 0.03, ln + 0.022), 0.006, seg=3)
    box('paint', (x, y + h + 0.02, z), (w - 0.09, 0.008, ln - 0.1), 0.004)
    n = max(2, round(ln / 0.26))
    for i in range(n):   # pressed panels
        zc = z - ln / 2 + (i + 0.5) * ln / n; box('paint', (x + w / 2, y + 0.085, zc), (0.012, 0.09, ln / n - 0.07), 0.005, seg=3)
    for e in (-1, 1): box('paint', (x, y + 0.09, z + e * ln / 2), (w - 0.12, 0.1, 0.012), 0.005, seg=3)
    hinge((x - w / 2 - 0.006, y + h - 0.004, z - ln / 2 + 0.03), (x - w / 2 - 0.006, y + h - 0.004, z + ln / 2 - 0.03), (-1, 0, 0), 0.008, max(7, round(ln / 0.07) | 1))
    for dz in (-ln * 0.3, ln * 0.3): latch((x + w / 2 + 0.004, y + h - 0.045, z + dz), (1, 0, 0), (0, -1, 0), 1.25)
    box('gear', (x + w / 2 + 0.012, y + h - 0.02, z), (0.006, 0.06, 0.03), 0.002); ring('gear', (x + w / 2 + 0.018, y + h - 0.042, z), (0, 0, 1), 0.012, 0.003, 18, 8)
    handle((x + 0.02, y + h + 0.022, z - 0.08), (x + 0.02, y + h + 0.022, z + 0.08), UP, 0.034, 0.0075)
    for e in (-1, 1):   # feet and their bolts
        for dx in (-w * 0.36, w * 0.36): box('gear', (x + dx, y + 0.002, z + e * (ln / 2 + 0.02)), (0.05, 0.007, 0.05), 0.002); bolt((x + dx, y + 0.005, z + e * (ln / 2 + 0.028)), UP, 0.008)
    weld([(x + w / 2 + 0.001, y + 0.003, z - ln / 2 + 0.01), (x + w / 2 + 0.001, y + 0.003, z + ln / 2 - 0.01)], 0.006)

def running_mounts():
    """behind the wheels: torsion-bar arms with their dampers and bump stops, return rollers, the final drive"""
    if not hi():   # (seen only between the wheels, in the shade)
        if kit.Q > 1: return
        for y, z in WHEELS: prism('gear', [(-0.06, 0.32), (0.05, 0.31), (0.44, 0.52), (0.4, 0.62), (-0.05, 0.445)], 'x', 1.14, 1.23, M=at((0, 0, z)))
        for z in (-1.6, 0.0, 1.6): kit.lathe_as('rubber', [(0.0855, 1.27), (0.0855, 1.66), (0, 1.66)], at((0, 0.93, z), ry(math.pi / 2)), (10, 6)[kit.Q])
        kit.lathe_as('paint', [(0.32, 1.1), (0.3, 1.2), (0.2, 1.25), (0, 1.25)], at((0, *SPROCKET), ry(math.pi / 2)), (16, 8)[kit.Q]); return
    for k, (y, z) in enumerate(WHEELS):
        with frame(at((1.165, 0.0, z))):
            prism('gear', [(-0.075, 0.38), (-0.05, 0.32), (0.05, 0.31), (0.42, 0.5), (0.45, 0.56), (0.42, 0.62), (0.34, 0.63), (0.02, 0.455), (-0.05, 0.445)], 'x', -0.005, 0.055, 0.012, 3)
            lathe('gear', [(0.1, 0), (0.1, 0.03), (0.092, 0.04), (0.06, 0.042), (0.055, 0.052), (0, 0.054)], along((-0.02, 0.56, 0.36), (1, 0, 0)) @ at((0, 0, 0)), 36)
            for i in range(8): a = i / 8 * math.tau; bolt((0.022, 0.56 + math.sin(a) * 0.078, 0.36 + math.cos(a) * 0.078), (1, 0, 0), 0.0085)
            cyl('steel', (0.04, 0.38, 0), (0.16, 0.38, 0), 0.05, None, 24, 0.004)
            prism('paint', [(0.02, 0.74), (0.16, 0.74), (0.14, 0.82), (0.04, 0.82)], 'x', -0.02, 0.06, 0.006); box('rubber', (0.02, 0.725, 0.09), (0.07, 0.035, 0.1), 0.01)
            if k in (0, 1, 5, 6):   # dampers on the end stations
                cyl('gear', (0.05, 0.47, 0.13), (0.04, 0.72, 0.29), 0.032, None, 20); cyl('steel', (0.045, 0.7, 0.277), (0.035, 0.86, 0.38), 0.017, None, 16); ball('gear', (0.034, 0.87, 0.385), 0.036)
    for z in (-1.6, 0.0, 1.6):   # return rollers, twin, rubber-shod
        lathe('gear', [(0.075, 0), (0.07, 0.03), (0.045, 0.04), (0.035, 0.11)], along((1.15, 0.93, z), (1, 0, 0)), 28)
        for x in (1.27, 1.55):
            lathe('rubber', [(0.064, 0), (0.08, 0), (0.0855, 0.006), (0.0855, 0.104), (0.08, 0.11), (0.064, 0.11)], along((x, 0.93, z), (1, 0, 0)), 40)
            lathe('paint', [(0.065, 0.004), (0.065, 0.106), (0.058, 0.106), (0.05, 0.09), (0.036, 0.09), (0.032, 0.102), (0, 0.104)], along((x, 0.93, z), (1, 0, 0)), 32)
        cyl('gear', (1.2, 0.93, z), (1.58, 0.93, z), 0.03, None, 16)
    with frame(ry(math.pi / 2)):   # final drive housing (z along x here)
        c = (-SPROCKET[1], SPROCKET[0]); lathe('paint', [(0.33, 1.1), (0.33, 1.16), (0.315, 1.185), (0.28, 1.2), (0.25, 1.235), (0.2, 1.25), (0, 1.25)], at((c[0], c[1], 0)), 64)
        for i in range(16): a = i / 16 * math.tau; bolt((c[0] + math.cos(a) * 0.302, c[1] + math.sin(a) * 0.302, 1.19), (0, 0, 1), 0.013)
    lathe('gear', [(0.17, 1.1), (0.17, 1.17), (0.15, 1.19), (0.1, 1.2), (0.09, 1.26), (0, 1.26)], at((0, IDLER[0], IDLER[1])) @ ry(math.pi / 2), 40)   # the idler's tensioner
    prism('gear', [(-3.02, 0.6), (-3.02, 0.72), (-2.72, 0.7), (-2.62, 0.66), (-2.72, 0.61)], 'x', 1.15, 1.21, 0.01); cyl('steel', (1.2, 0.66, -2.7), (1.2, 0.665, -2.4), 0.022, None, 16)

link_ = lambda: link()

def fan(x, z):
    """a cooling fan's outlet: a cast ring, its blades below, a guard of rings and spokes over them"""
    c = (x, 1.54, z)
    if not hi():
        if kit.Q < 2: kit.lathe_as('paint', [(0.36, -0.01), (0.345, 0.05), (0.3, 0.056), (0, 0.056)], along(c, UP), (24, 12)[kit.Q])
        return
    lathe('paint', [(0.365, -0.01), (0.365, 0.012), (0.352, 0.022), (0.34, 0.022), (0.336, 0.052), (0.326, 0.06), (0.306, 0.06), (0.298, 0.052), (0.298, -0.06)], along(c, UP), 72)
    lathe('gear', [(0.3, -0.055), (0, -0.055)], along(c, UP), 48)
    with frame(along(c, UP)):
        lathe('gear', [(0.082, -0.05), (0.082, 0.0), (0.07, 0.014), (0, 0.018)], None, 32)
        for i in range(11):   # the blades, twisted
            a = i / 11 * math.tau; M = rz(a); v = []
            for r, tw, w in ((0.075, 0.9, 0.05), (0.14, 0.72, 0.062), (0.21, 0.55, 0.07), (0.288, 0.42, 0.07)):
                for e in (-1, 1): v.append((r, e * w * math.cos(tw), -0.026 + e * w * 0.42 * math.sin(tw)))
            put('gear', v, [(0, 2, 3, 1), (2, 4, 5, 3), (4, 6, 7, 5)], M); put('gear', [(p[0], p[1], p[2] - 0.003) for p in v], [(1, 3, 2, 0), (3, 5, 4, 2), (5, 7, 6, 4)], M)
        for r in (0.1, 0.14, 0.18, 0.22, 0.26): ring('gear', (0, 0, 0.049), (0, 0, 1), r, 0.0042, 56, 8)
        for i in range(8): a = i / 8 * math.tau; tube('gear', [(math.cos(a) * 0.06, math.sin(a) * 0.06, 0.056), (math.cos(a) * 0.303, math.sin(a) * 0.303, 0.056)], 0.0055, n=8)
        lathe('gear', [(0.066, 0.044), (0.066, 0.06), (0.06, 0.064), (0, 0.064)], None, 28); bolt((0, 0, 0.064), (0, 0, 1), 0.014)
        for i in range(12): a = (i + 0.5) / 12 * math.tau; bolt((math.cos(a) * 0.351, math.sin(a) * 0.351, 0.022), (0, 0, 1), 0.009)

def deck():
    """the engine deck and the hull's roof"""
    # the deck's plates: a frame with three lift-off covers, bolted down
    box('paint', (0, 1.482, 1.85), (1.96, 0.05, 2.06), 0.008)
    for z0, z1 in ((0.86, 2.08), (2.11, 2.86)): box('paint', (0, 1.514, (z0 + z1) / 2), (1.9, 0.026, z1 - z0), 0.006)
    for x in (-0.915, 0.915):
        for z in (0.92, 1.18, 1.44, 1.7, 1.96, 2.2, 2.45, 2.7): bolt((x, 1.526, z), UP, 0.0125)
    for z in (2.16, 2.8):
        for x in (-0.6, -0.3, 0.0, 0.3, 0.6): bolt((x, 1.526, z), UP, 0.0125)
    prism('paint', [(-0.13, 1.525), (-0.1, 1.562), (0.1, 1.562), (0.13, 1.525)], 'z', 0.9, 2.05, 0.008)   # the spine, with its hinges
    for s in (-1, 1):
        for z in (1.1, 1.5, 1.9): hinge((s * 0.128, 1.541, z - 0.05), (s * 0.128, 1.541, z + 0.05), UP, 0.012, 3)
        # the intakes: a framed box, louvres leaning in it, woven mesh under them
        x = s * 0.56; z = 1.5
        for dz in (-0.6, 0.6): box('paint', (x, 1.545, z + dz), (0.86, 0.045, 0.036), 0.006)
        for dx in (-0.412, 0.412): box('paint', (x + dx, 1.545, z), (0.036, 0.045, 1.236), 0.006)
        box('dark', (x, 1.5285, z), (0.8, 0.004, 1.18), 0.0)
        if not hi() and kit.Q < 2: box('gear', (x, 1.5415, z), (0.8, 0.04, 1.18))
        for i in range(13): box('gear', (x, 1.549, z - 0.54 + i * 0.09), (0.792, 0.008, 0.066), 0.0025, rx(0.62))
        for dx in (-0.2, 0.2): box('gear', (x + dx, 1.551, z), (0.014, 0.034, 1.17), 0.003)
        for i in range(26): tube('gear', [(x - 0.395, 1.533, z - 0.58 + i * 0.0464), (x + 0.395, 1.533, z - 0.58 + i * 0.0464)], 0.0016, n=5)
        for dz in (-0.35, 0.35): handle((x - 0.07, 1.565, z + dz * 1.71), (x + 0.07, 1.565, z + dz * 1.71), UP, 0.03, 0.007)
        for dx in (-0.412, 0.412):
            for dz in (-0.52, -0.17, 0.17, 0.52): bolt((x + dx, 1.567, z + dz), UP, 0.0085)
        fan(s * 0.52, 2.5)
        # filler caps, chained
        c = (s * 0.21, 1.527, 0.74); lathe('paint', [(0.085, -0.02), (0.085, 0.012), (0.078, 0.02), (0.066, 0.02)], along(c, UP), 40); lathe('gear', [(0.066, 0.01), (0.066, 0.034), (0.058, 0.044), (0, 0.047)], along(c, UP), 36)
        box('gear', (c[0], 1.58, c[2]), (0.1, 0.018, 0.016), 0.005); ch = [(c[0] + s * 0.07, 1.545, c[2]), (c[0] + s * 0.12, 1.53, c[2] + 0.03), (c[0] + s * 0.17, 1.53, c[2] - 0.02)]
        for i, p in enumerate(resample(fillet(ch, 0.05), 0.011)): ring('steel', p, (0, 1, 0) if i % 2 else (0, 0.2, 1), 0.0062, 0.0016, 12, 6)
        eye((s * 1.05, 1.463, -1.7), UP, (1, 0, 0)); eye((s * 1.05, 1.463, 2.98), UP, (1, 0, 0), 0.04)
    # the turret's ring: a guard round the race, its seal
    lathe('paint', [(1.24, -0.01), (1.24, 0.014), (1.2, 0.046), (1.17, 0.05)], along((0, 1.46, -0.1), UP), 120); lathe('rubber', [(1.18, 0.02), (1.175, 0.052), (1.15, 0.062), (1.12, 0.055)], along((0, 1.46, -0.1), UP), 120)
    prism('paint', [(-0.62, 0.26), (0.62, 0.26), (0.62, 0.62), (-0.62, 0.62)], 'y', 1.46, 1.5, 0.008)
    for i in range(24):
        a = i / 24 * math.tau; bolt((math.cos(a) * 1.222, 1.48, -0.1 + math.sin(a) * 1.222), (math.cos(a) * 0.6, 0.8, math.sin(a) * 0.6), 0.011)
    # anti-slip panels on the fenders where the crew walks
    for s in (-1, 1):
        for z0, z1 in ((-2.2, -1.6), (-0.3, 0.55), (0.6, 1.45), (1.5, 1.98)): prism('grip', [(s * 1.3 - 0.0, z0), (s * 1.3, z1), (s * 1.8, z1), (s * 1.8, z0)] if s > 0 else [(-1.8, z0), (-1.8, z1), (-1.3, z1), (-1.3, z0)], 'y', 1.455, 1.4632, 0.002)

def driver():
    x, z = -0.5, -1.9
    lathe('paint', [(0.42, -0.005), (0.415, 0.02), (0.4, 0.034), (0.385, 0.036)], along((x, 1.46, z), UP), 64); lathe('rubber', [(0.387, 0.03), (0.38, 0.05), (0.366, 0.052)], along((x, 1.46, z), UP), 64)
    lathe('paint', [(0.38, 0.046), (0.38, 0.072), (0.366, 0.092), (0.33, 0.104), (0.24, 0.112), (0, 0.116)], along((x, 1.46, z), UP), 64)
    weld([(x + math.cos(i / 40 * math.tau) * 0.424, 1.464, z + math.sin(i / 40 * math.tau) * 0.424) for i in range(40)], 0.008, closed=True)
    for i in range(3): prism('paint', [(0.05, 0.0), (0.31, 0.0), (0.29, 0.014), (0.07, 0.018)], 'x', -0.014, 0.014, 0.004, M=at((x, 1.568, z)) @ ry(i / 3 * math.tau + 0.4))   # pressed ribs
    handle((x - 0.12, 1.57, z + 0.17), (x + 0.12, 1.57, z + 0.17), UP, 0.045, 0.0085)
    with frame(at((x + 0.38, 1.46, z + 0.24))):   # the lid's swing post
        lathe('paint', [(0.062, 0), (0.062, 0.09), (0.052, 0.104), (0, 0.106)], along((0, 0, 0), UP), 32); bolt((0, 0.106, 0), UP, 0.018); bar('paint', [(0, 0.085, 0), (-0.12, 0.11, -0.07), (-0.24, 0.115, -0.15)], 0.075, 0.022, 0.03)
    # three periscopes under an armoured brow, each with a wiper's worth of glass
    for i in range(3):
        a = (i - 1) * 0.36
        with frame(at((x + math.sin(a) * 0.52, 1.46, z - math.cos(a) * 0.5), ry(-a))):
            prism('paint', [(-0.075, 0), (0.075, 0), (0.075, 0.12), (0.045, 0.145), (-0.055, 0.145), (-0.075, 0.12)], 'x', -0.1, 0.1, 0.009)
            box('gear', (0, 0.088, -0.074), (0.165, 0.082, 0.012), 0.004); box('glass', (0, 0.088, -0.0805), (0.142, 0.06, 0.004), 0.001)
            for dx in (-0.074, 0.074): screw((dx, 0.119, -0.08), (0, 0, -1), 0.0042, 'gear')
    for i in range(2): box('gear', (x - 0.06 + i * 0.12, 1.475, z - 0.68), (0.03, 0.03, 0.05), 0.004)

def tools():
    """the pioneer tools strapped on the left fender, the tow rope on the right, the log across the stern"""
    y = 1.5
    # shovel
    def clamp(x, z, w=0.05):
        box('gear', (x, 1.472, z), (w + 0.05, 0.012, 0.034), 0.002); bar('gear', [(x - w / 2 - 0.004, 1.476, z), (x - w / 2 - 0.004, y + 0.025, z), (x + w / 2 + 0.004, y + 0.025, z), (x + w / 2 + 0.004, 1.476, z)], 0.026, 0.0035, 0.012, up=(0, 0, 1)); bolt((x + w / 2 + 0.018, 1.477, z), UP, 0.0065)
    tube('wood', [(-1.56, y, -0.06), (-1.56, y, 1.32)], 0.0175, n=16); cyl('gear', (-1.56, y, 1.24), (-1.56, y - 0.004, 1.4), 0.021, 0.024, 18)
    prism('steel', [(-0.105, 0.0), (0.105, 0.0), (0.108, 0.16), (0.07, 0.26), (0.0, 0.3), (-0.07, 0.26), (-0.108, 0.16)], 'y', -0.004, 0.004, 0.0015, M=at((-1.56, y - 0.012, 1.38)) @ rx(0.04)); box('steel', (-1.56, y - 0.004, 1.46), (0.016, 0.01, 0.16), 0.004)
    tube('wood', [(-1.655, y, -0.075), (-1.62, y, -0.085), (-1.5, y, -0.085), (-1.465, y, -0.075)], 0.014, 0.02, 12)
    # pick
    tube('wood', [(-1.42, y, 0.12), (-1.42, y, 1.3)], 0.019, n=16); sweep('steel', fillet([(-1.66, y + 0.012, 0.16), (-1.5, y + 0.02, 0.11), (-1.34, y + 0.02, 0.11), (-1.19, y + 0.012, 0.16)], 0.12, 8), flat(0.03, 0.026), scale=lambda i: 1 - 0.55 * abs(i / 17 - 0.5) * 2)
    box('steel', (-1.42, y + 0.018, 0.112), (0.07, 0.046, 0.056), 0.008)
    # crowbar, sledge, axe, bolt cutters
    tube('gear', [(-1.695, y - 0.012, -0.2), (-1.695, y - 0.012, 1.5), (-1.695, y + 0.03, 1.58)], 0.0125, 0.06, 6)
    tube('wood', [(-1.3, y - 0.004, 0.62), (-1.3, y - 0.004, 1.42)], 0.0165, n=14); box('gear', (-1.3, y, 0.62), (0.17, 0.06, 0.06), 0.01, seg=3)
    for z in (0.45, 1.1): clamp(-1.56, z, 0.05); clamp(-1.42, z + 0.02, 0.05); clamp(-1.695, z, 0.034)
    for z in (0.84, 1.28): clamp(-1.3, z, 0.044)
    cyl('red', (-1.62, 1.535, -2.12), (-1.62, 1.535, -1.8), 0.058, None, 28, 0.02); cyl('gear', (-1.62, 1.535, -1.8), (-1.62, 1.535, -1.76), 0.022, None, 16); box('gear', (-1.62, 1.56, -1.745), (0.022, 0.034, 0.07), 0.004)   # the outside extinguisher
    for z in (-2.05, -1.87): bar('gear', [(-1.69, 1.468, z), (-1.69, 1.535, z), (-1.62, 1.6, z), (-1.55, 1.535, z), (-1.55, 1.468, z)], 0.03, 0.003, 0.055, up=(0, 0, 1)); box('gear', (-1.62, 1.471, z), (0.19, 0.01, 0.034), 0.002)
    # the tow rope on the right fender, a spliced eye with its thimble at each end, held in clamps
    P = [(1.24, 1.489, -1.86), (1.32, 1.489, -1.7), (1.3, 1.489, -1.5), (1.285, 1.489, -0.2), (1.29, 1.489, 0.4), (1.27, 1.489, 1.6), (1.2, 1.489, 1.92), (1.24, 1.489, 2.02)]
    rope('steel', P, 0.0185, 0.2)
    for p, d in ((P[0], Vector((-0.35, 0, -0.94))), (P[-1], Vector((-0.25, 0, 0.97)))):
        p = Vector(p); d.normalize(); n = Vector((d.z, 0, -d.x)); cyl('steel', p - d * 0.1, p + d * 0.02, 0.029, None, 20, 0.006)
        Q = [p] + [p + d * (0.115 + 0.075 * -math.cos(t)) + n * math.sin(t) * 0.058 for t in [0.35 + i / 14 * (math.tau - 0.7) for i in range(15)]] + [p]; sweep('gear', Q, circ(0.0165, 10))
    for z, x in ((-1.45, 1.3), (-0.25, 1.285), (0.45, 1.29), (1.5, 1.272)):
        box('gear', (x, 1.468, z), (0.12, 0.012, 0.05), 0.003); bar('gear', [(x - 0.03, 1.47, z), (x - 0.024, 1.51, z), (x + 0.024, 1.51, z), (x + 0.03, 1.47, z)], 0.036, 0.005, 0.014, up=(0, 0, 1)); [bolt((x + e, 1.474, z), UP, 0.008) for e in (-0.046, 0.046)]
    # a wooden jack block and the jack beside the rope
    box('wood', (1.55, 1.5, 0.12), (0.3, 0.07, 0.3), 0.006); [bar('strap', [(1.55 + dx, 1.466, -0.04), (1.55 + dx, 1.537, -0.034), (1.55 + dx, 1.537, 0.274), (1.55 + dx, 1.466, 0.28)], 0.03, 0.003, 0.01, up=(1, 0, 0)) for dx in (-0.08, 0.08)]
    cyl('gear', (1.52, 1.545, 0.7), (1.52, 1.545, 1.05), 0.06, 0.06, 28, 0.01); cyl('steel', (1.52, 1.545, 0.56), (1.52, 1.545, 0.7), 0.036, None, 24); box('gear', (1.52, 1.5, 1.09), (0.17, 0.09, 0.09), 0.01); tube('gear', [(1.62, 1.5, 0.62), (1.62, 1.5, 1.2)], 0.012, n=10)
    for z in (0.76, 0.98): bar('gear', [(1.45, 1.467, z), (1.45, 1.56, z), (1.52, 1.612, z), (1.59, 1.56, z), (1.59, 1.467, z)], 0.028, 0.0035, 0.05, up=(0, 0, 1)); box('gear', (1.52, 1.47, z), (0.2, 0.01, 0.034), 0.002)
    # the unditching log: a peeled trunk, chained on
    lathe('bark', [(0, 0), (0.1, 0.001), (0.108, 0.012)] + [(0.113, h * 0.05) for h in range(1, 50)] + [(0.108, 2.488), (0.1, 2.499), (0, 2.5)], along((-1.25, 0.98, 3.37), (1, 0, 0)), 64, wob=lambda a, r, h: (noise.fractal(Vector((math.cos(a) * 1.6, math.sin(a) * 1.6, h * 1.4)), 1.0, 2.0, 4) * 0.014 + noise.noise(Vector((math.cos(a) * 9, math.sin(a) * 9, h * 1.1))) * 0.0035) * (1 if r > 0.09 else 0.3))
    for x in (-0.9, 0.0, 0.9):
        prism('paint', [(3.19, 0.8), (3.19, 1.12), (3.24, 1.12), (3.262, 0.98), (3.262, 0.87), (3.36, 0.85), (3.46, 0.87), (3.48, 0.84), (3.4, 0.82)], 'x', x - 0.02, x + 0.02, 0.005)
        bar('gear', [(x, 1.13, 3.23), (x, 1.105, 3.33), (x, 1.07, 3.455), (x, 0.97, 3.492), (x, 0.87, 3.475)], 0.045, 0.005, 0.07, up=(1, 0, 0)); box('gear', (x, 1.13, 3.225), (0.07, 0.03, 0.04), 0.004); bolt((x, 1.148, 3.225), UP, 0.011)

def stern():
    for s in (-1, 1):
        with side(s):
            # exhaust: a framed grille of angled slats, soot-black behind
            x = 0.72; box('dark', (x, 1.15, 3.196), (0.6, 0.29, 0.02), 0.0)
            if not hi() and kit.Q < 2: box('gear', (x, 1.15, 3.214), (0.66, 0.33, 0.044))
            for y in (0.985, 1.315): box('paint', (x, y, 3.215), (0.72, 0.034, 0.05), 0.006)
            for dx in (-0.343, 0.343): box('paint', (x + dx, 1.15, 3.215), (0.034, 0.36, 0.05), 0.006)
            for i in range(8): box('gear', (x, 1.02 + i * 0.037, 3.222), (0.655, 0.006, 0.042), 0.002, rx(0.6))
            box('gear', (x, 1.15, 3.236), (0.016, 0.3, 0.012), 0.003)
            for dx in (-0.343, 0.343):
                for y in (1.0, 1.1, 1.2, 1.3): bolt((x + dx, y, 3.24), (0, 0, 1), 0.0095)
            # lamps in a guarded cluster
            box('gear', (1.6, 1.3, 3.196), (0.24, 0.13, 0.02), 0.006); box('gear', (1.6, 1.355, 3.225), (0.24, 0.012, 0.05), 0.004)
            with stand(): box('redlens', (1.645, 1.305, 3.212), (0.105, 0.066, 0.02), 0.007, seg=3); box('lamp', (1.545, 1.305, 3.211), (0.06, 0.06, 0.018), 0.007, seg=3)
            for dx in (-0.105, 0.105): screw((1.6 + dx, 1.255, 3.206), (0, 0, 1), 0.005, 'gear')
            tube('gear', [(1.49, 1.25, 3.2), (1.49, 1.25, 3.262), (1.71, 1.25, 3.262), (1.71, 1.25, 3.2)], 0.007, 0.02, 10)
            # the rear flap, its clamp bar and stays
            with stand(1): prism('rubber', [(1.2, 0.96), (1.8, 0.96), (1.8, 0.56), (1.76, 0.51), (1.24, 0.51), (1.2, 0.56)], 'z', 3.2, 3.213, 0.004); box('gear', (1.5, 0.94, 3.219), (0.6, 0.04, 0.008), 0.002); [bolt((1.25 + i * 0.1, 0.94, 3.223), (0, 0, 1), 0.0085) for i in range(6)]
            box('rubber', (1.5, 0.74, 3.215), (0.46, 0.12, 0.006), 0.003); weld([(1.12, 1.118, 3.205), (1.78, 1.118, 3.205)], 0.008)
    # the infantry telephone, the tow pintle, the convoy marker, a grab rail
    box('paint', (1.05, 1.365, 3.235), (0.19, 0.17, 0.09), 0.012); box('paint', (1.05, 1.37, 3.283), (0.165, 0.14, 0.01), 0.004); hinge((0.96, 1.315, 3.284), (0.96, 1.425, 3.284), (0, 0, 1), 0.007, 3); latch((1.127, 1.37, 3.287), (0, 0, 1), (1, 0, 0), 0.7); tube('rubber', [(1.05, 1.28, 3.24), (1.05, 1.23, 3.25), (1.13, 1.2, 3.215)], 0.009, 0.03, 10)
    lathe('gear', [(0.1, 0), (0.1, 0.02), (0.06, 0.03), (0.05, 0.1), (0.036, 0.11), (0.036, 0.15)], along((0, 0.8, 3.2), (0, 0, 1)), 36); ring('gear', (0, 0.8, 3.4), (0, 1, 0), 0.052, 0.02, 32, 12); [bolt((math.cos(a) * 0.08, 0.8 + math.sin(a) * 0.08, 3.22), (0, 0, 1), 0.011) for a in [i / 6 * math.tau for i in range(6)]]
    box('paint', (0, 1.2, 3.206), (0.26, 0.26, 0.012), 0.004); box('stencil', (0, 1.2, 3.2135), (0.2, 0.05, 0.002), 0.0); box('stencil', (0, 1.2, 3.2135), (0.05, 0.2, 0.002), 0.0)
    tube('gear', [(-1.28, 1.4, 3.17), (-1.28, 1.42, 3.27), (-1.02, 1.42, 3.27), (-1.02, 1.4, 3.17)], 0.01, 0.03, 12)

def hull():
    with joint('hull'):
        hull_shell(); glacis(); deck(); driver(); tools(); stern()
        for s in (-1, 1):
            with side(s):
                fronts(); skirts(); running_mounts()
                bin_(1.56, 2.45, 0.44, 0.8); bin_(1.56, -0.95, 0.44, 1.15)
        text('stencil', 'NO STEP', at((1.56, 1.7202, 2.62)) @ rx(-math.pi / 2), 0.05); text('stencil', 'CES 2', at((-1.56, 1.7202, 2.28)) @ rx(-math.pi / 2) @ rz(math.pi), 0.05)
        text('stencil', 'DIESEL', at((0.21, 1.5275, 0.6)) @ rx(-math.pi / 2), 0.034); text('stencil', 'COOLANT', at((-0.21, 1.5275, 0.6)) @ rx(-math.pi / 2), 0.034)
        text('stencil', 'TOW 60 T', at((1.13, 0.9, 3.2145)), 0.036); text('stencil', 'MLC 70', at((-1.3, 1.18, -3.262)) @ ry(math.pi) @ rx(0.0), 0.04)

# ---- the turret -------------------------------------------------------------------------------------------------------
def turret_shell():
    def tp(w, yt, yb=0.02): return [(-w, yb), (w, yb), (w + 0.1, yb + 0.36 * (yt - yb)), (w - 0.2, yt), (-w + 0.2, yt), (-w - 0.1, yb + 0.36 * (yt - yb))]
    loft('paint', [(-1.35, tp(1.17, 0.74)), (0.2, tp(1.26, 0.8)), (1.3, tp(1.22, 0.78)), (1.55, tp(1.14, 0.76, 0.1)), (2.4, tp(1.04, 0.7, 0.14)), (2.5, tp(0.96, 0.64, 0.18))], 0.016, 3)
    lathe('paint', [(1.16, -0.03), (1.16, 0.03)], along((0, 0, 0), UP), 96)
    # welds: the roof's edges, the joint round the waist, the rear plate
    for s in (-1, 1):
        weld([(s * 0.972, 0.742, -1.33), (s * 1.063, 0.803, 0.2), (s * 1.023, 0.783, 1.3), (s * 0.942, 0.763, 1.55), (s * 0.842, 0.703, 2.38)], 0.011)
        weld([(s * 1.274, 0.28, -1.3), (s * 1.364, 0.302, 0.2), (s * 1.324, 0.295, 1.3), (s * 1.243, 0.339, 1.55), (s * 1.142, 0.343, 2.38)], 0.009)
    weld([(-0.84, 0.702, 2.4), (0.84, 0.702, 2.4)], 0.01)
    # the roof's joints: a cross weld ahead of the hatches, the bolted powerpack-side cover, blow-off panels over the ammunition
    weld([(-1.0, 0.7755, -0.72), (1.0, 0.7755, -0.72)], 0.009)
    roof = lambda x, z: 0.8 - (0.2 - z) * 0.0387 if z < 0.2 else 0.8 - (z - 0.2) * 0.0182 if z < 1.3 else 0.78 - (z - 1.3) * 0.08
    for x in (-0.47, 0.42):
        z = 1.42; box('paint', (x, 0.776, z), (0.78, 0.014, 0.34), 0.005, rx(0.05)); [bolt((x + dx, 0.783 - (dz * 0.05), z + dz), UP, 0.0095) for dx in (-0.35, -0.12, 0.12, 0.35) for dz in (-0.135, 0.135)]
    return roof

def cheek():
    """an arrow-head of spaced armour: the wedge, three bolted modules down its outer face, a cap plate on top"""
    A, B = Vector((1.3, 0, -1.3)), Vector((0.7, 0, -2.3)); d = (B - A).normalized(); n = Vector((-d.z, 0, d.x)); L = (B - A).length
    loft('paint', [(-1.3, [(0.42, 0.04), (1.3, 0.04), (1.24, 0.72), (0.42, 0.74)]), (-2.3, [(0.6, 0.12), (0.7, 0.12), (0.7, 0.56), (0.6, 0.58)])], 0.01, 3)
    lo = lambda s: 0.04 + 0.08 * s / L; hi = lambda s: 0.72 - 0.16 * s / L
    F = Matrix((d, Vector(UP), n)).transposed().to_4x4(); F = at(A) @ F   # x down the face toward the nose, y up, z off it
    lean = lambda y, s: -0.06 * (y - 0.04) / 0.68 * (1 - s / L) * 0.86
    with frame(F):
        s0 = 0.015
        for k, w in enumerate((0.4, 0.37, 0.34)):
            s1 = s0 + w; t = 0.052 - k * 0.006; q = [(s0, lo(s0) + 0.025), (s1, lo(s1) + 0.025), (s1, hi(s1) - 0.03), (s0, hi(s0) - 0.03)]
            tilt = math.atan2(0.05 * (1 - (s0 + s1) / 2 / L), 0.62); M = at((0, 0.05, 0.004)) @ rx(-tilt) @ at((0, -0.05, 0))
            prism('paint', q, 'z', 0.0, t, 0.011, 3, M=M); prism('paint', [(q[0][0] + 0.045, q[0][1] + 0.05), (q[1][0] - 0.045, q[1][1] + 0.05), (q[2][0] - 0.045, q[2][1] - 0.05), (q[3][0] + 0.045, q[3][1] - 0.05)], 'z', t - 0.002, t + 0.006, 0.004, M=M)
            with frame(M):
                for p, e in zip(q, ((1, 1), (-1, 1), (-1, -1), (1, -1))): lathe('paint', [(0.026, 0), (0.024, 0.005), (0.015, 0.006)], at((p[0] + e[0] * 0.026, p[1] + e[1] * 0.026, t - 0.001)), 20); bolt((p[0] + e[0] * 0.026, p[1] + e[1] * 0.026, t + 0.003), (0, 0, 1), 0.012)
                m = ((s0 + s1) / 2, (q[0][1] + q[3][1]) / 2); handle((m[0] - 0.05, m[1] + 0.09, t + 0.006), (m[0] + 0.05, m[1] + 0.09, t + 0.006), (0, 0, 1), 0.032, 0.0065)
            s0 = s1 + 0.016
    # the cap plate on top and its lifting eye; the seam against the turret's face
    y = lambda z: 0.735 + (z + 1.3) * 0.158
    prism('paint', [(0.47, -1.36), (1.18, -1.36), (0.7, -2.18), (0.63, -2.18)], 'y', 0.0, 0.012, 0.004, M=Matrix(((1, 0, 0, 0), (0, 1, 0.158, 0.738 + 1.3 * 0.158), (0, 0, 1, 0), (0, 0, 0, 1))))
    for x, z in ((0.52, -1.41), (0.82, -1.41), (1.1, -1.41), (0.95, -1.66), (0.79, -1.93), (0.56, -1.66), (0.61, -1.93)): bolt((x, y(z) + 0.014, z), (0, 1, -0.158), 0.0105)
    weld([(0.44, 0.745, -1.342), (1.2, 0.73, -1.342)], 0.01)

def smoke():
    """a bank of six smoke dischargers on its bracket"""
    with frame(at((1.3, 0.7, -0.98), ry(-0.35))):
        with stand(1): box('paint', (0, 0.02, 0.02), (0.28, 0.014, 0.36), 0.004)
        if not hi():
            if kit.Q == 0: box('paint', (-0.02, -0.035, -0.02), (0.2, 0.1, 0.16))
            for r in range(2 if kit.Q < 2 else 0):
                for i in range(3): kit.lathe_as('gear', [(0, -0.012), (0.041, -0.012), (0.041, 0.19), (0.033, 0.208), (0, 0.212)], along(Vector((-0.085 + i * 0.09, 0.055 + r * 0.02, -0.07 + r * 0.125)), Vector((0.18 + i * 0.12, 0.72, -0.86))), (11, 6)[kit.Q])
            return
        prism('paint', [(-0.14, -0.1), (-0.14, 0.02), (0.1, 0.02), (-0.1, -0.1)], 'z', 0.05, 0.062, 0.003); prism('paint', [(-0.14, -0.1), (-0.14, 0.02), (0.1, 0.02), (-0.1, -0.1)], 'z', -0.1, -0.088, 0.003)
        for r in range(2):
            for i in range(3):
                p = Vector((-0.085 + i * 0.09, 0.055 + r * 0.02, -0.07 + r * 0.125)); d = Vector((0.18 + i * 0.12, 0.72, -0.86)).normalized()
                lathe('gear', [(0, -0.012), (0.036, -0.012), (0.042, -0.004), (0.042, 0.02), (0.038, 0.026), (0.038, 0.165), (0.0405, 0.169), (0.0405, 0.19), (0.037, 0.194)], along(p, d), 28)
                lathe('rubber', [(0.0375, 0.188), (0.0385, 0.2), (0.033, 0.208), (0.012, 0.209), (0.009, 0.216), (0, 0.217)], along(p, d), 28)
                ring('steel', p + d * 0.09, d, 0.0395, 0.0025, 28, 6); tube('rubber', [p - d * 0.01 + Vector((0, 0, 0.03)), p + Vector((0, -0.02, 0.07)), (p.x, 0.032, 0.13 if r == 0 else 0.17)], 0.0045, 0.02, 8)
        for x in (-0.1, 0.1):
            for z in (-0.13, 0.17): bolt((x, 0.027, z), UP, 0.0095)

def flank():
    """the turret's side: three add-on modules on stand-offs, spare links on a rack behind them, the hand rail"""
    for i in range(3):
        z = -0.75 + i * 0.62
        with own() if i == 1 else stand(-1): box('paint', (1.365, 0.36, z), (0.062, 0.43, 0.58), 0.013, seg=3)
        box('paint', (1.398, 0.36, z), (0.008, 0.3, 0.44), 0.004)
        for dy in (-0.175, 0.175):
            for dz in (-0.245, 0.245): lathe('paint', [(0.025, 0), (0.023, 0.005), (0.014, 0.006)], along((1.396, 0.36 + dy, z + dz), (1, 0, 0)), 20); bolt((1.399, 0.36 + dy, z + dz), (1, 0, 0), 0.0125)
            cyl('gear', (1.2, 0.36 + dy, z), (1.34, 0.36 + dy, z), 0.02, None, 14)
        handle((1.396, 0.5, z - 0.06), (1.396, 0.5, z + 0.06), (1, 0, 0), 0.034, 0.0065)
    for i in range(6): stamp('link', link_, at((1.32, 0.385, 1.24 + i * 0.162)) @ rz(math.pi / 2) @ at((0, 0, 0)))
    for y in (0.235, 0.535): box('gear', (1.27, y, 1.645), (0.024, 0.034, 1.02), 0.004); box('gear', (1.3625, y, 1.645), (0.007, 0.034, 1.0), 0.002); [bolt((1.366, y, z), (1, 0, 0), 0.0095) for z in (1.16, 1.32, 1.645, 1.97, 2.13)]
    for z in (1.16, 2.13):
        for y in (0.235, 0.535): box('gear', (1.24, y, z), (0.24, 0.03, 0.024), 0.004)
    # the rail along the roof's edge, on stand-offs
    tube('gear', [(1.02, 0.79, -0.92), (1.17, 0.875, -0.8), (1.19, 0.885, 1.12), (1.03, 0.785, 1.27)], 0.0145, 0.07, 14)
    for z in (-0.55, 0.1, 0.75): cyl('gear', (1.06, 0.785, z), (1.182, 0.882, z), 0.0095, None, 12); lathe('gear', [(0.024, 0), (0.02, 0.008), (0.012, 0.012)], along((1.06, 0.787, z), (0.4, 1, 0)), 16)
    for z in (-0.92, 1.27): lathe('gear', [(0.03, 0), (0.028, 0.008), (0.016, 0.013)], along((1.025, 0.785, z), (0.4, 1, 0)), 18)
    smoke()
    eye((0.85, 0.752, -1.12), UP, (1, 0, 0), 0.044)
    # laser warning receiver
    lathe('paint', [(0.05, 0), (0.05, 0.02), (0.036, 0.03), (0.034, 0.046)], along((0.9, 0.775, 1.38), UP), 24); box('paint', (0.9, 0.862, 1.38), (0.11, 0.085, 0.11), 0.014, seg=3); [lathe('glass', [(0.02, 0), (0.018, 0.005), (0, 0.007)], along((0.9 + math.cos(a) * 0.055, 0.865, 1.38 + math.sin(a) * 0.055), (math.cos(a), 0, math.sin(a))), 18) for a in (0, math.pi / 2, math.pi, -math.pi / 2)]

def aerial(x, z):
    lathe('paint', [(0.075, 0), (0.075, 0.012), (0.066, 0.02), (0.05, 0.021)], along((x, 0.755, z), UP), 32); [bolt((x + math.cos(a) * 0.06, 0.774, z + math.sin(a) * 0.06), UP, 0.0075) for a in (0.7, 2.27, 3.84, 5.41)]
    lathe('rubber', [(0.048, 0.02), (0.046, 0.05), (0.036, 0.056), (0, 0.057)], along((x, 0.755, z), UP), 28)
    n = 7; sweep('gear', [(x + math.cos(i / 16 * math.tau) * (0.029 - i * 0.00005), 0.81 + i * 0.00075, z + math.sin(i / 16 * math.tau) * (0.029 - i * 0.00005)) for i in range(16 * n + 1)], circ(0.0052, 8)); lathe('gear', [(0.034, 0.128), (0.034, 0.15), (0.02, 0.165), (0.0145, 0.2), (0.012, 0.21)], along((x, 0.76, z), UP), 24)

def cupola():
    x, z = 0.62, 0.7
    if kit.Q == 2: return kit.lathe_as('paint', [(0.42, -0.01), (0.366, 0.185), (0.3, 0.24), (0, 0.256)], along((x, 0.775, z), UP), 10)
    lathe('paint', [(0.42, -0.01), (0.415, 0.014), (0.385, 0.024), (0.375, 0.05), (0.366, 0.185), (0.352, 0.2), (0.33, 0.203)], along((x, 0.775, z), UP), 80)
    weld([(x + math.cos(i / 48 * math.tau) * 0.42, 0.79, z + math.sin(i / 48 * math.tau) * 0.42) for i in range(48)], 0.009, closed=True)
    for i in range(8):   # the vision blocks: hooded, glazed
        a = i / 8 * math.tau
        with frame(at((x, 0.86, z)) @ ry(-a) @ at((0.365, 0.03, 0))):
            prism('paint', [(-0.05, -0.065), (0.022, -0.065), (0.022, 0.034), (0.034, 0.046), (0.034, 0.058), (-0.05, 0.066)], 'z', -0.095, 0.095, 0.007)
            box('gear', (0.0225, -0.012, 0), (0.01, 0.088, 0.162), 0.003); box('glass', (0.0275, -0.012, 0), (0.004, 0.066, 0.138), 0.001); [screw((0.0275, 0.032 * e - 0.012, 0.074 * k), (1, 0, 0), 0.0038, 'gear') for e in (-1, 1) for k in (-1, 1)]
    lathe('rubber', [(0.322, 0.195), (0.322, 0.212), (0.306, 0.216)], along((x, 0.775, z), UP), 64); lathe('paint', [(0.316, 0.19), (0.316, 0.226), (0.3, 0.242), (0.22, 0.254), (0, 0.258)], along((x, 0.775, z), UP), 72)
    lathe('paint', [(0.12, 0.25), (0.115, 0.262), (0, 0.264)], along((x, 0.775, z), UP), 36)
    handle((x - 0.1, 1.036, z - 0.17), (x + 0.1, 1.036, z - 0.17), UP, 0.04, 0.0085)
    with frame(at((x, 0.985, z + 0.31))): hinge((-0.12, 0.02, 0.03), (0.12, 0.02, 0.03), UP, 0.024, 5); bar('paint', [(-0.06, 0.03, 0.03), (-0.06, 0.05, -0.08), (-0.06, 0.052, -0.2)], 0.05, 0.018, 0.04); bar('paint', [(0.06, 0.03, 0.03), (0.06, 0.05, -0.08), (0.06, 0.052, -0.2)], 0.05, 0.018, 0.04); [bolt((e, 0.061, -0.15), UP, 0.01) for e in (-0.06, 0.06)]

def sights():
    # the gunner's sight: an armoured hood, its two doors folded open, the thermal and day windows side by side
    with frame(at((0.62, 0.775, -0.45))):
        prism('paint', [(-0.25, -0.015), (0.25, -0.015), (0.25, 0.13), (0.17, 0.2), (-0.25, 0.2)], 'x', -0.19, 0.19, 0.016, 3)
        weld([(-0.193, 0.004, -0.25), (-0.193, 0.004, 0.25), (0.193, 0.004, 0.25), (0.193, 0.004, -0.25)], 0.009)
        box('gear', (0, 0.1, -0.252), (0.32, 0.155, 0.016), 0.006); box('glass', (-0.075, 0.1, -0.2605), (0.135, 0.115, 0.005), 0.002); box('glass', (0.085, 0.1, -0.2605), (0.115, 0.115, 0.005), 0.002)
        [screw((dx, dy, -0.2602), (0, 0, -1), 0.0048, 'gear') for dx in (-0.151, 0.004, 0.152) for dy in (0.035, 0.166)]
        for s in (-1, 1): box('paint', (s * 0.225, 0.1, -0.325), (0.018, 0.185, 0.16), 0.006, ry(s * 0.18)); hinge((s * 0.198, 0.02, -0.25), (s * 0.198, 0.18, -0.25), (0, 0, -1), 0.01, 3)
        box('paint', (0, 0.205, -0.26), (0.36, 0.012, 0.1), 0.004); [bolt((dx, 0.2, dz), UP, 0.0095) for dx in (-0.15, 0.15) for dz in (-0.15, 0.0, 0.14)]
    # the commander's panoramic sight on its drum
    x, z = 0.05, 1.1
    lathe('paint', [(0.16, -0.01), (0.16, 0.012), (0.15, 0.02), (0.122, 0.022), (0.116, 0.04), (0.112, 0.2), (0.12, 0.21), (0.12, 0.235), (0.112, 0.245)], along((x, 0.785, z), UP), 56); [bolt((x + math.cos(a) * 0.14, 0.805, z + math.sin(a) * 0.14), UP, 0.009) for a in [i / 8 * math.tau for i in range(8)]]
    lathe('gear', [(0.108, 0.24), (0.104, 0.262), (0.12, 0.27)], along((x, 0.785, z), UP), 48)
    with frame(at((x, 1.05, z))):
        prism('paint', [(-0.15, 0.0), (0.12, 0.0), (0.15, 0.03), (0.15, 0.2), (0.1, 0.25), (-0.12, 0.25), (-0.165, 0.225), (-0.165, 0.03)], 'x', -0.15, 0.15, 0.016, 3)
        box('gear', (0, 0.128, -0.166), (0.235, 0.165, 0.014), 0.006); box('glass', (-0.035, 0.128, -0.1735), (0.12, 0.13, 0.004), 0.002); lathe('gear', [(0.036, 0), (0.036, 0.012), (0.03, 0.013), (0.028, 0.006)], along((0.072, 0.155, -0.17), (0, 0, -1)), 28); lathe('glass', [(0.029, 0.007), (0.018, 0.01), (0, 0.011)], along((0.072, 0.155, -0.17), (0, 0, -1)), 28); lathe('glass', [(0.018, 0.003), (0, 0.005)], along((0.072, 0.088, -0.172), (0, 0, -1)), 20)
        prism('paint', [(-0.215, 0.232), (-0.13, 0.252), (-0.13, 0.262), (-0.215, 0.242)], 'x', -0.13, 0.13, 0.003); [bolt((s * 0.15, y, dz), (s, 0, 0), 0.0085) for s in (-1, 1) for y in (0.05, 0.2) for dz in (-0.11, 0.09)]
        for s in (-1, 1): box('paint', (s * 0.152, 0.125, -0.01), (0.008, 0.1, 0.13), 0.003)
        for i in range(6): box('gear', (0, 0.06 + i * 0.026, 0.151), (0.2, 0.012, 0.012), 0.003)   # cooling fins
    # the wind sensor's mast and a satellite aerial's puck
    lathe('gear', [(0.05, 0), (0.048, 0.014), (0.024, 0.02), (0.016, 0.05), (0.011, 0.06), (0.011, 0.5), (0.02, 0.505), (0.02, 0.525), (0, 0.526)], along((-0.25, 0.745, 1.75), UP), 24); lathe('gear', [(0.034, 0.525), (0.04, 0.535), (0.04, 0.56), (0.02, 0.565), (0.018, 0.595), (0.04, 0.6), (0.04, 0.62), (0.028, 0.63), (0, 0.632)], along((-0.25, 0.745, 1.75), UP), 28)
    lathe('paint', [(0.075, 0), (0.075, 0.03), (0.06, 0.055), (0, 0.066)], along((-0.12, 0.772, -0.95), UP), 40)
    # a conduit from the sight back to the panoramic sight, in saddles
    P = [(0.43, 0.782, -0.2), (0.3, 0.79, -0.12), (0.16, 0.812, 0.3), (0.12, 0.806, 0.94)]; tube('gear', P, 0.0105, 0.12, 10); [box('gear', (Vector(P[2]).lerp(Vector(P[3]), t) + Vector((0, 0.0, 0))), (0.05, 0.012, 0.02), 0.003) for t in (0.1, 0.5, 0.9)]

def loader():
    """the loader's hatch, open: the machine gun's skate ring round it, the lid stood up behind, the well inside"""
    x, z = -0.62, 0.4; C = lambda h=0.0: along((x, 0.78 + h, z), UP)
    lathe('paint', [(0.46, -0.012), (0.455, 0.01), (0.42, 0.03), (0.4, 0.062), (0.385, 0.066), (0.34, 0.066), (0.33, 0.06), (0.33, -0.18)], C(), 80); lathe('rubber', [(0.352, 0.064), (0.35, 0.076), (0.335, 0.076), (0.331, 0.062)], C(), 64)
    kit.lathe_as('dark', [(0.332, 0.0235), (0, 0.0235)], C(), (48, 24, 14, 8)[0 if hi() else kit.Q + 1])   # (the roof is one closed shell: the way down is a black disc just over it)
    weld([(x + math.cos(i / 48 * math.tau) * 0.462, 0.785, z + math.sin(i / 48 * math.tau) * 0.462) for i in range(48)], 0.009, closed=True)
    ring('steel', (x, 0.88, z), UP, 0.43, 0.0165, 96, 12); ring('gear', (x, 0.856, z), UP, 0.43, 0.011, 96, 10)
    for i in range(9):
        a = i / 9 * math.tau + 0.3; p = Vector((x + math.cos(a) * 0.43, 0.79, z + math.sin(a) * 0.43)); cyl('gear', p, p + Vector((0, 0.08, 0)), 0.0125, None, 12); lathe('gear', [(0.024, 0), (0.021, 0.008), (0.0125, 0.012)], along(p, UP), 16)
    # the lid, standing: its dished outside to the back, the pad and lock inside
    with frame(at((x, 1.135, z + 0.415), rx(-0.12))):
        lathe('paint', [(0.0, 0.03), (0.2, 0.028), (0.28, 0.018), (0.312, 0.002), (0.318, -0.012), (0.31, -0.02), (0.29, -0.02), (0.28, -0.012), (0, -0.012)], None, 72)
        lathe('canvas', [(0.245, -0.01), (0.245, -0.026), (0.225, -0.038), (0.12, -0.041), (0, -0.0415)], Matrix.Diagonal((1, 1, 1, 1)), 56, wob=lambda a, r, h: noise.noise(Vector((math.cos(a) * r * 14, math.sin(a) * r * 14, 0))) * 0.004)
        for k in range(8): a = (k + 0.5) / 8 * math.tau; screw((math.cos(a) * 0.268, math.sin(a) * 0.268, -0.014), (0, 0, -1), 0.0065, 'gear')
        bar('gear', [(-0.11, 0.1, -0.04), (-0.11, 0.1, -0.075), (0.11, 0.1, -0.075), (0.11, 0.1, -0.04)], 0.018, 0.01, 0.015, up=(0, 1, 0)); handle((-0.07, 0.12, 0.027), (0.07, 0.12, 0.027), (0, 0, 1), 0.035, 0.0075)
    hinge((x - 0.13, 0.845, z + 0.405), (x + 0.13, 0.845, z + 0.405), UP, 0.026, 5); [bar('paint', [(x + e, 0.85, z + 0.41), (x + e, 0.93, z + 0.45), (x + e, 1.03, z + 0.45)], 0.045, 0.018, 0.05, up=(0, 0, 1)) for e in (-0.075, 0.075)]
    cyl('steel', (x + 0.2, 0.84, z + 0.38), (x + 0.24, 0.98, z + 0.42), 0.012, None, 12)   # the hold-open strut

def rack():
    """the bustle rack: a tube frame with a mesh floor and sides, and what the crew has lashed into it"""
    T = 0.0165
    if not hi():
        with stand(): box('paint', (0, 0.717, 2.25), (2.12, 0.012, 1.06))
    if kit.Q == 2:
        box('tarp', (-0.385, 0.87, 2.56), (1.2, 0.3, 0.32)); box('canvas', (-0.35, 0.88, 2.12), (1.2, 0.3, 0.42)); box('olive', (0.77, 0.87, 2.1), (0.5, 0.3, 0.28)); box('olive', (0.7, 0.95, 2.55), (0.55, 0.46, 0.34)); return
    tube('paint', [(-0.98, 0.72, 1.66), (-1.06, 1.02, 1.75), (-1.06, 1.02, 2.78), (1.06, 1.02, 2.78), (1.06, 1.02, 1.75), (0.98, 0.72, 1.66)], T, 0.07, 14); tube('paint', [(-1.06, 0.715, 1.72), (-1.06, 0.715, 2.78), (1.06, 0.715, 2.78), (1.06, 0.715, 1.72)], T, 0.07, 14)
    tube('paint', [(-1.06, 0.87, 1.72), (-1.06, 0.87, 2.785), (1.06, 0.87, 2.785), (1.06, 0.87, 1.72)], 0.009, 0.07, 10)
    for z in (1.85, 2.16, 2.47): tube('paint', [(-1.06, 0.712, z), (1.06, 0.712, z)], 0.012, n=10)
    for i in range(9): x = -0.98 + i * 0.245; tube('paint', [(x, 0.715, 2.782), (x, 1.02, 2.782)], 0.0085, n=10)
    for s in (-1, 1):
        for i in range(4): z = 1.95 + i * 0.25; tube('paint', [(s * 1.06, 0.715, z), (s * 1.06, 1.02, z)], 0.0085, n=10)
        for p, q in (((s * 1.0, 0.5, 2.3), (s * 1.05, 0.712, 2.6)), ((s * 0.7, 0.55, 2.48), (s * 0.7, 0.71, 2.74))): cyl('paint', p, q, 0.0125, None, 12)
    step = 0.052   # expanded metal
    for i in range(int(2.12 / step) + 1 + 20):
        for e in (-1, 1):
            x0 = -1.06 + i * step if e > 0 else 1.06 - i * step; a, b = Vector((x0 - e * 1.0, 0.728, 1.78)), Vector((x0, 0.728, 2.78)); d = b - a
            t0 = max(0.0, max((-1.06 - a.x) / d.x if d.x > 0 else (1.06 - a.x) / d.x, 0)); t1 = min(1.0, (1.06 - a.x) / d.x if d.x > 0 else (-1.06 - a.x) / d.x)
            if t1 - t0 > 0.02: sweep('paint', [a + d * t0, a + d * t1], flat(0.005, 0.003), caps=False)
    # the crew's kit
    soft('tarp', (-0.99, 0.872, 2.58), (0.22, 0.872, 2.58), 0.29, 0.28, 0.92, (0.16, 0.5, 0.84), 0.011, seed=1); soft('net', (-0.93, 1.04, 2.42), (0.02, 1.05, 2.46), 0.2, 0.18, 0.95, (0.25, 0.75), 0.03, seed=2)
    soft('canvas', (-0.96, 0.87, 2.1), (-0.32, 0.87, 2.1), 0.4, 0.28, 0.55, (0.3, 0.7), 0.016, seed=3); soft('canvas', (-0.26, 0.85, 2.12), (0.26, 0.85, 2.12), 0.38, 0.24, 0.55, (0.5,), 0.016, seed=4)
    soft('pack', (-0.7, 1.055, 2.08), (-0.02, 1.045, 2.14), 0.33, 0.17, 0.6, (0.28, 0.72), 0.014, seed=5, sag=0.02); soft('pack', (0.13, 0.99, 1.86), (0.13, 0.99, 2.28), 0.16, 0.13, 0.7, (0.5,), 0.01, seed=8)
    for i in range(3): jerry(at((0.5 + i * 0.195, 0.732, 2.55), ry(0.02 * (i - 1))))
    bar('strap', [(0.38, 1.0, 2.55 - 0.18), (0.38, 1.02, 2.55 - 0.182), (1.0, 1.02, 2.55 - 0.182), (1.0, 1.0, 2.55 - 0.18)], 0.03, 0.003, 0.01, up=(0, 1, 0)); bar('strap', [(0.38, 0.95, 2.728), (1.0, 0.95, 2.728)], 0.03, 0.003)
    ammo(at((0.6, 0.732, 2.1))); ammo(at((0.775, 0.732, 2.09), ry(0.04))); ammo(at((0.945, 0.732, 2.1), ry(-0.05)), label='12.7 MM\n100 CTG'); ammo(at((0.7, 0.945, 2.09), ry(0.12)), label='12.7 MM\n100 CTG'); ammo(at((0.88, 0.945, 2.11), ry(-0.1)))
    lathe('steel', [(0, 0), (0.05, 0), (0.05, 0.16), (0.044, 0.175), (0.02, 0.18), (0.02, 0.2), (0, 0.2)], along((0.45, 0.735, 1.96), UP), 28)   # the coffee flask

def bustle():   # the turret's rear: a stowage door, the crew's number, a cable reel
    with frame(at((0, 0.42, 2.505))):
        box('paint', (-0.42, 0, 0.0), (0.66, 0.34, 0.022), 0.008); hinge((-0.72, -0.13, 0.014), (-0.72, 0.13, 0.014), (0, 0, 1), 0.012, 7); latch((-0.13, 0.08, 0.012), (0, 0, 1), (1, 0, 0), 1.1); latch((-0.13, -0.08, 0.012), (0, 0, 1), (1, 0, 0), 1.1)
        lathe('paint', [(0.17, 0.0), (0.17, 0.022), (0.16, 0.03), (0.07, 0.03)], at((0.45, 0, 0)), 56); [bolt((0.45 + math.cos(a) * 0.15, math.sin(a) * 0.15, 0.029), (0, 0, 1), 0.0105) for a in [i / 10 * math.tau for i in range(10)]]; lathe('gear', [(0.07, 0.028), (0.07, 0.05), (0.06, 0.056), (0, 0.058)], at((0.45, 0, 0)), 32)

def turret():
    with joint('turret'):
        turret_shell(); cupola(); sights(); loader(); rack(); bustle()
        for s in (-1, 1):
            with side(s): cheek(); flank()
        aerial(0.95, 1.45 + 0.14); aerial(-0.95, 1.7)
        eye((0, 0.705, 2.3), UP, (1, 0, 0), 0.04)
        for s in (-1, 1): text('stencil', '214', at((s * 1.4025, 0.35, -0.13)) @ ry(s * math.pi / 2), 0.2)
        for z0, z1, x0, x1 in ((-0.62, 0.0, -0.3, 0.38), (-0.6, -0.12, -1.0, -0.4)): prism('grip', [(x0, z0), (x0, z1), (x1, z1), (x1, z0)], 'y', 0, 0.006, 0.002, M=at((0, 0.8 - 0.2 * 0.0387, 0)) @ rx(-0.0387))
        # the machine gun's cradle arm on the ring: the gun itself pivots at (-0.62, 1.0, -0.3)
        with frame(at((-0.62, 0, -0.3))):
            lathe('gear', [(0.042, 0), (0.042, 0.05), (0.034, 0.058), (0.03, 0.09), (0, 0.091)], along((0, 0.865, 0), UP), 28); bar('gear', [(0, 0.86, 0.27), (0, 0.852, 0.12), (0, 0.876, 0)], 0.085, 0.026, 0.05); [prism('gear', [(0.3, 0.845), (0.3, 0.9), (0.24, 0.9), (0.2, 0.86)], 'x', e - 0.006, e + 0.006, 0.002) for e in (-0.05, 0.05)]; bolt((0, 0.872, 0.19), UP, 0.013)

# ---- the gun ----------------------------------------------------------------------------------------------------------
def gun():
    with joint('gun'):
        fn = lambda x, y, z: (x * (1 - 0.15 * (0.5 - z)), y * (1 - 0.12 * (0.5 - z)), z)
        box('paint', (0, 0, 0.05), (0.95, 0.6, 0.5), 0.034, fn=fn, seg=5)
        for s in (-1, 1): box('paint', (s * 0.27, 0.262, 0.03), (0.26, 0.012, 0.34), 0.004, rx(0.068)); [bolt((s * 0.27 + dx, 0.27 - dz * 0.068, 0.03 + dz), UP, 0.0105) for dx in (-0.1, 0.1) for dz in (-0.13, 0.13)]
        eye((0.0, 0.262, 0.08), UP, (1, 0, 0), 0.036)
        # the collar the barrel comes out of, bolted on, with its canvas boot
        lathe('paint', [(0.245, 0.17), (0.245, 0.2), (0.236, 0.212), (0.205, 0.218), (0.2, 0.24), (0.196, 0.262)], along((0, 0, 0), (0, 0, -1)), 72)
        for i in range(12): a = i / 12 * math.tau; bolt((math.cos(a) * 0.224, math.sin(a) * 0.224, -0.213), (0, 0, -1), 0.0125)
        pr = []
        for i in range(29): h = 0.25 + i * 0.0062; pr.append((0.19 - i * 0.0013 + (0.0075 if i % 4 == 2 else 0.0035 if i % 2 else 0), h))
        pr.append((0.1, 0.421))   # (drawn in round the barrel: its end isn't open)
        lathe('canvas', pr, along((0, 0, 0), (0, 0, -1)), 72, wob=lambda a, r, h: noise.noise(Vector((math.cos(a) * 3, math.sin(a) * 3, h * 30))) * 0.006); [ring('steel', (0, 0, -h), (0, 0, 1), r, 0.004, 64, 8) for h, r in ((0.256, 0.197), (0.42, 0.16))]
        # the coaxial machine gun in its port, the auxiliary sight on the other side
        lathe('paint', [(0.07, 0.15), (0.07, 0.196), (0.06, 0.206), (0.04, 0.208), (0.036, 0.19)], along((0.33, 0.04, 0), (0, 0, -1)), 36); lathe('gear', [(0.036, 0.18), (0.034, 0.21), (0.022, 0.214), (0.0195, 0.22), (0.0195, 0.44), (0.026, 0.445), (0.026, 0.5), (0.021, 0.505), (0.012, 0.505), (0.012, 0.4)], along((0.33, 0.04, 0), (0, 0, -1)), 28)
        for a in range(6): t = a / 6 * math.tau; box('dark', (0.33 + math.cos(t) * 0.026, 0.04 + math.sin(t) * 0.026, -0.472), (0.004, 0.006, 0.03), 0.001, rz(t))
        box('paint', (-0.32, 0.13, -0.17), (0.17, 0.15, 0.14), 0.018, seg=3); box('gear', (-0.32, 0.135, -0.243), (0.112, 0.094, 0.01), 0.004); box('glass', (-0.32, 0.135, -0.2485), (0.09, 0.072, 0.004), 0.0015); box('paint', (-0.32, 0.212, -0.24), (0.16, 0.008, 0.07), 0.003)
        weld([(-0.41, 0.06, -0.176), (-0.41, 0.21, -0.176)], 0.007); [bolt((sx * 0.4, y, -0.182), (0, 0, -1), 0.0125) for sx in (-1, 1) for y in (-0.19, -0.05)]
    with joint('barrel'):
        F = along((0, 0, 0), (0, 0, -1)); r = lambda h: 0.12 + (0.0875 - 0.12) * (h - 0.1) / 4.6
        if kit.Q == 2: return kit.lathe_as('paint', [(0.15, 0.2), (0.115, 0.5), (0.106, 1.38), (0.155, 1.43), (0.155, 2.27), (0.112, 2.31), (0.093, 4.56), (0.106, 4.6), (0.103, 4.8), (0, 4.79)], F, 8)
        # the thermal sleeve: rolled sheet in five lengths, a clamp at each joint, the extractor's drum between
        for a, b in ((0.38, 0.97), (1.03, 1.38), (2.32, 2.57), (2.63, 3.22), (3.28, 3.87), (3.93, 4.58)):
            e = 0.012 if a > 1.2 and b < 4 and a > 2 else 0.004; q = max(0.001, e); lathe('paint', [(r(a) - 0.004, a), (r(a) + q, a + 0.004), (r(b) + q, b - 0.004), (r(b) - 0.004, b)], F, 64)
            box('paint', (0, -(r((a + b) / 2) + q), -(a + b) / 2), (0.032, 0.007, b - a - 0.02), 0.002)   # its seam
        for h in (1.0, 2.6, 3.25, 3.9):
            q = r(h) + (0.015 if h > 2 else 0.007); lathe('gear', [(q - 0.01, h - 0.032), (q + 0.004, h - 0.03), (q + 0.004, h + 0.03), (q - 0.01, h + 0.032)], F, 64); box('gear', (0, q + 0.014, -h), (0.022, 0.026, 0.05), 0.003); [cyl('steel', (-0.022, q + 0.016, -h + e), (0.022, q + 0.016, -h + e), 0.005, None, 10) for e in (-0.014, 0.014)]
        lathe('paint', [(0.116, 1.385), (0.13, 1.39), (0.15, 1.42), (0.1545, 1.45), (0.1555, 1.85), (0.1545, 2.25), (0.15, 2.28), (0.13, 2.31), (0.112, 2.315)], F, 72); [lathe('gear', [(0.138, h - 0.013), (0.1595, h - 0.011), (0.1595, h + 0.011), (0.138, h + 0.013)], F, 72) for h in (1.5, 2.2)]
        [box('gear', (0, 0.166, -h), (0.02, 0.022, 0.03), 0.003) for h in (1.5, 2.2)]
        # the muzzle: its swell, the bore, the reference mirror's collar and housing
        lathe('paint', [(0.088, 4.57), (0.094, 4.585), (0.106, 4.6), (0.106, 4.775), (0.1, 4.796), (0.092, 4.8), (0.068, 4.8), (0.0615, 4.79), (0.06, 4.76)], F, 72); lathe('steel', [(0.06, 4.762), (0.06, 4.3)], F, 56); lathe('dark', [(0.0601, 4.31), (0, 4.31)], F, 32)
        box('gear', (0, 0.122, -4.67), (0.05, 0.036, 0.1), 0.005); box('gear', (0, 0.155, -4.66), (0.042, 0.05, 0.06), 0.008); box('glass', (0, 0.157, -4.6285), (0.026, 0.028, 0.004), 0.001)
        text('stencil', 'KEEP CLEAR OF BORE', at((0.1175, 0.012, -4.25)) @ ry(math.pi / 2), 0.026)

def parts():
    hull(); turret(); gun()
    for name, make in (('wheel', wheel), ('sprocket', sprocket), ('link', link)):
        with joint(name): make()
def build(): parts(); return kit.finish()

if __name__ == '__main__':
    import bpy, time
    bpy.ops.wm.read_factory_settings(use_empty=True); t = time.time(); obs = build(); tot = {}
    for o in obs: n = sum(len(p.vertices) - 2 for p in o.data.polygons); tot[o['joint']] = tot.get(o['joint'], 0) + n
    print('TRIS', tot, sum(tot.values()), f'{time.time() - t:.1f} s', flush=True)
    out = sys.argv[sys.argv.index('--') + 1]; os.makedirs(os.path.dirname(out), exist_ok=True); bpy.ops.wm.save_as_mainfile(filepath=out)
