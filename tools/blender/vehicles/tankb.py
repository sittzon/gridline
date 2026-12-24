"""The Kessar tank at full detail: the original the game's team 1 tank is baked from (docs/finish-plan.md 2e), as tank.py
is the Vael's. The design is build_tank_b's in build_models.py: a low hull with a long shallow glacis, a rounded cast
turret with handrails and armour bricks, six big spoked road wheels a side, gill-plate skirts, fuel cells and boxes on
the fenders, fuel drums and a log across the stern. The turret's joint, the gun's, the wheels and the track's path are the
game's. What build_tank_b let run into each other stands clear here: the dome is undercut over the fenders, the bow is
narrow between the tracks with mudguards over them, the drums and the log hang behind the stern plate.
The running gear is made once, true size, its axle along x and its outer face toward +x."""
import math, sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *
import kit
from tank import on, UP

TURRET, GUN = (0, 1.48, -0.1), (0, 1.88, -1.7)
JOINTS = {'hull': (0, 0, 0), 'turret': TURRET, 'gun': GUN, 'barrel': GUN}
WHEELS = [(0.42, -2.35 + k * 0.92) for k in range(6)]; IDLER, SPROCKET = (0.72, -3.0), (0.74, 3.0)
WHEEL_D, CAMO = 0.78, 'kessar'
PATH = [(-2.35, 0.42, 0.42), (2.25, 0.42, 0.42), (3.0, 0.74, 0.37), (-3.0, 0.72, 0.33)]   # the track's circles, TANKS' in public/js/models.js

def lay(p, x, y):
    """a frame for lettering at p: x along the line, y up it"""
    x, y = Vector(x).normalized(), Vector(y).normalized(); return at(p) @ Matrix((x, y, x.cross(y))).transposed().to_4x4()
def oct8(w, yb, yt, e): return [(-w + e, yb), (w - e, yb), (w, yb + e), (w, yt - e), (w - e, yt), (-w + e, yt), (-w, yt - e), (-w, yb + e)]
def band(mat, pts, w, axis, h=0.004, bend=0.02): bar(mat, pts, h, w, bend, up=axis)   # a flat strap, w wide along the axis it's bent round
def hoop(mat, c, axis, r, w, h=0.005, n=48): lathe(mat, [(r - 0.004, -w / 2), (r + h, -w / 2), (r + h, w / 2), (r - 0.004, w / 2)], along(c, axis), n)   # a band round something turned

# ---- running gear ---------------------------------------------------------------------------------------------------
def link():
    """one single-pin cast track link, 0.158 m of track along z, the ground side -y (the game lays 91 a side)"""
    if not hi():
        with stand():
            if kit.Q == 2: return box('track', (0, -0.006, 0), (0.62, 0.062, 0.158))
            box('track', (0, 0.0015, 0), (0.62, 0.035, 0.128)); box('track', (0, 0.0, 0.079), (0.5, 0.036, 0.034))
            prism('track', [(-0.017, -0.014), (-0.011, -0.039), (0.011, -0.039), (0.017, -0.014)], 'x', -0.29, 0.29)
            box('track', (0, 0.064, 0), (0.05, 0.1, 0.1), fn=lambda x, y, z: (x, y, z * (1 - 0.62 * (y + 0.5))))
        return
    # the plate, with the two windows the sprocket's teeth come through
    win = [[(s * 0.157 - 0.034, -0.026), (s * 0.157 + 0.034, -0.026), (s * 0.157 + 0.034, 0.026), (s * 0.157 - 0.034, 0.026)] for s in (-1, 1)]
    prism('track', [(-0.298, -0.056), (0.298, -0.056), (0.31, -0.044), (0.31, 0.044), (0.298, 0.056), (-0.298, 0.056), (-0.31, 0.044), (-0.31, -0.044)], 'y', -0.013, 0.013, 0.0045, 2, win)
    # its knuckles, those of the next link between them, and the pin through both
    for k in range(7):
        x, z = -0.252 + 0.084 * k, (-0.079 if k % 2 == 0 else 0.079); e = -1 if z < 0 else 1
        cyl('track', (x - 0.0385, 0, z), (x + 0.0385, 0, z), 0.0205, None, 18, 0.0035); box('track', (x, 0, z - e * 0.022), (0.07, 0.027, 0.036), 0.005)
    cyl('steel', (-0.312, 0, -0.079), (0.312, 0, -0.079), 0.0105, None, 14, 0.002)
    for s in (-1, 1): lathe('steel', [(0.017, 0), (0.017, 0.006), (0.013, 0.009), (0, 0.009)], along((s * 0.296, 0, -0.079), (s, 0, 0)), 14)
    # the wheels' path, worn bright; the raised rims beside it
    for s in (-1, 1):
        for x, w in ((0.094, 0.05), (0.222, 0.054)): box('steel', (s * x, 0.0135, 0), (w, 0.008, 0.094), 0.003)
        box('track', (s * 0.291, 0.013, 0), (0.034, 0.013, 0.1), 0.004)
        # the ground side: a grouser right across, short ribs joining it to the knuckles
        for x in (0.045, 0.24): box('track', (s * x, -0.017, 0), (0.028, 0.026, 0.096), 0.005)
    prism('track', [(-0.017, -0.01), (-0.0105, -0.036), (-0.007, -0.039), (0.007, -0.039), (0.0105, -0.036), (0.017, -0.01)], 'x', -0.295, 0.295, 0.003)
    # the guide horn between the wheels' discs
    prism('track', [(-0.054, 0.0), (0.054, 0.0), (0.05, 0.03), (0.028, 0.102), (0.013, 0.114), (-0.013, 0.114), (-0.028, 0.102), (-0.05, 0.03)], 'x', -0.026, 0.026, 0.009, 3)
    prism('track', [(-0.02, 0.012), (0.02, 0.012), (0.012, 0.07), (-0.012, 0.07)], 'x', -0.031, 0.031, 0.006)

SPOKE = lambda x, y, z: (x, y * (1.0 - 0.95 * (x + 0.5) * 0.62), z - 0.12 * (x + 0.5) * (z + 0.5))   # (broad at the hub, narrow and lower at the rim)
def wheel():
    """a road wheel: two pressed discs, six spokes raised on each, in rubber tyres; 0.78 m across, 0.5 wide"""
    M = ry(math.pi / 2)   # (turned round z, laid along x)
    if not hi():
        n = (30, 18, 10)[kit.Q]
        for s in ((1, -1) if kit.Q < 2 else (1,)):
            X = M if s > 0 else M @ Matrix.Diagonal((1, 1, -1, 1)); a = 0.07 if kit.Q < 2 else -0.24
            P = [(0.12, a), (0.39, a), (0.39, 0.232), (0.376, 0.2455), (0.32, 0.25), (0.3, 0.222)] + ([(0.2, 0.192), (0.118, 0.216), (0.1, 0.24), (0.08, 0.25), (0.074, 0.295), (0, 0.302)] if s > 0 and kit.Q == 0 else [(0.2, 0.217), (0.1, 0.236), (0, 0.3)] if s > 0 and kit.Q == 1 else [(0, 0.222)])
            if kit.Q == 2: P = [(0, a), (0.39, a), (0.39, 0.236), (0, 0.245)]
            with stand(): kit.lathe_as('paint', P, X, n)
            if s > 0 and kit.Q == 0:   # (the spokes stand too proud of the disc to be baked onto it)
                for i in range(6):
                    with frame(X @ rz(i / 6 * math.tau)), stand(): box('paint', (0.206, 0, 0.196), (0.196, 0.086, 0.05), 0, None, SPOKE)
        if kit.Q < 2: kit.lathe_as('gear', [(0.13, -0.08), (0.13, 0.08)], M, n // 2)
        return
    for s in (1, -1):
        X = M if s > 0 else M @ Matrix.Diagonal((1, 1, -1, 1))
        lathe('rubber', [(0.326, 0.07), (0.34, 0.066), (0.38, 0.068), (0.388, 0.078), (0.39, 0.1), (0.3905, 0.155), (0.39, 0.21), (0.388, 0.232), (0.38, 0.2435), (0.368, 0.2455), (0.364, 0.243), (0.345, 0.2455), (0.326, 0.241)], X, 80)
        lathe('paint', [(0, 0.055), (0.15, 0.055), (0.24, 0.066), (0.312, 0.062), (0.327, 0.066), (0.3275, 0.244), (0.322, 0.2505), (0.313, 0.2505), (0.307, 0.244), (0.302, 0.222), (0.288, 0.203), (0.262, 0.193), (0.2, 0.186), (0.15, 0.188), (0.128, 0.2), (0.116, 0.216), (0, 0.218)], X, 80)
        with frame(X):
            for i in range(6):   # the spokes: broad at the hub, running out into the rim
                with frame(rz(i / 6 * math.tau)):
                    box('paint', (0.206, 0, 0.196), (0.196, 0.086, 0.05), 0.012, None, SPOKE, 3)
                    if s > 0: box('paint', (0.2, 0, 0.2195), (0.15, 0.02, 0.006), 0.0025)
    with frame(M):
        for i in range(6):   # drain holes between the spokes, and the rim's bolts
            a = (i + 0.5) / 6 * math.tau; c, s = math.cos(a), math.sin(a)
            lathe('paint', [(0.031, -0.006), (0.031, 0.004), (0.026, 0.007), (0.022, 0.004), (0.021, -0.004)], at((c * 0.222, s * 0.222, 0.189)), 24); lathe('dark', [(0.0215, 0.0), (0, 0.0)], at((c * 0.222, s * 0.222, 0.189)), 18)
            for e in (-0.17, 0.17): a_ = a + e; bolt((math.cos(a_) * 0.283, math.sin(a_) * 0.283, 0.2005), (0.3 * math.cos(a_), 0.3 * math.sin(a_), 1), 0.0085)
        # the hub: a bolted flange, the oil-filled cap and its plug
        lathe('paint', [(0.108, 0.214), (0.108, 0.234), (0.103, 0.24), (0.084, 0.241), (0.08, 0.247), (0.076, 0.288), (0.068, 0.298), (0.034, 0.301), (0.03, 0.297), (0, 0.297)], None, 56)
        for i in range(10): a = i / 10 * math.tau; bolt((math.cos(a) * 0.094, math.sin(a) * 0.094, 0.24), (0, 0, 1), 0.0082, 'gear', False)
        lathe('gear', [(0.024, 0.296), (0.024, 0.302), (0.02, 0.305), (0.012, 0.305), (0.012, 0.299), (0, 0.299)], None, 6)
        for i in range(3): a = (i + 0.25) / 3 * math.tau; bolt((math.cos(a) * 0.052, math.sin(a) * 0.052, 0.299), (0, 0, 1), 0.006, 'gear', False)

def sprocket():
    """the drive sprocket: two toothed rings bolted to a ribbed drum; 0.68 m across the tooth tips"""
    N = 15
    if not hi():
        with stand():
            for s in (-1, 1):
                P = []
                for i in range(N if kit.Q < 2 else 8):
                    a = i / (N if kit.Q < 2 else 8) * math.tau; w = math.tau / N
                    for da, r in (((-0.33, 0.276), (-0.1, 0.336), (0.1, 0.336), (0.33, 0.276)) if kit.Q == 0 else ((0, 0.335), (0.5, 0.275)) if kit.Q == 1 else ((0, 0.31),)): P.append((math.sin(a + da * w) * r, math.cos(a + da * w) * r))
                t = kit.TOL; kit.TOL = (0, 0, 0); prism('steel', P, 'x', s * 0.157 - 0.02, s * 0.157 + 0.02); kit.TOL = t
            kit.lathe_as('paint', [(0, -0.2), (0.21, -0.19), (0.21, 0.186), (0.16, 0.176), (0.14, 0.19), (0.128, 0.25), (0, 0.262)] if kit.Q == 0 else [(0, -0.2), (0.21, -0.19), (0.21, 0.186), (0.14, 0.2), (0, 0.258)], ry(math.pi / 2), (20, 12, 7)[kit.Q])
        return
    for s in (-1, 1):
        P = []
        for i in range(N):   # a tooth's outline: root, flank, a worn tip
            a = i / N * math.tau
            for da, r in ((-0.5, 0.274), (-0.33, 0.279), (-0.21, 0.302), (-0.11, 0.333), (-0.06, 0.34), (0.06, 0.34), (0.11, 0.333), (0.21, 0.302), (0.33, 0.279)): P.append((math.sin(a + da / N * math.tau) * r, math.cos(a + da / N * math.tau) * r))
        hole = [(math.sin(i / 48 * math.tau) * 0.196, math.cos(i / 48 * math.tau) * 0.196) for i in range(48)]
        prism('steel', P, 'x', s * 0.157 - 0.02, s * 0.157 + 0.02, 0.005, 2, [hole])
        for i in range(10): a = (i + 0.5) / 10 * math.tau; bolt((s * 0.157 + 0.0205, math.sin(a) * 0.236, math.cos(a) * 0.236), (1, 0, 0), 0.0145, 'gear')
    M = ry(math.pi / 2)
    lathe('paint', [(0, -0.2), (0.196, -0.2), (0.21, -0.19), (0.21, -0.137), (0.186, -0.126), (0.172, -0.1), (0.172, 0.1), (0.186, 0.126), (0.21, 0.137), (0.21, 0.18), (0.202, 0.19), (0.18, 0.184), (0.162, 0.174), (0.15, 0.176), (0.144, 0.19), (0.14, 0.232), (0.126, 0.25), (0.07, 0.256), (0.064, 0.264), (0, 0.266)], M, 64)
    with frame(M):
        for i in range(12): a = i / 12 * math.tau; bolt((math.cos(a) * 0.108, math.sin(a) * 0.108, 0.2515), (0, 0, 1), 0.0095, 'gear')
        for i in range(10):   # the drum's ribs
            with frame(rz(i / 10 * math.tau)): box('paint', (0.18, 0, 0), (0.03, 0.014, 0.21), 0.004)
        for i in range(5): a = (i + 0.5) / 5 * math.tau; lathe('dark', [(0.02, 0.0), (0, 0.0)], along((math.cos(a) * 0.1725, math.sin(a) * 0.1725, 0), (math.cos(a), math.sin(a), 0)), 18)

# ---- the hull ---------------------------------------------------------------------------------------------------------
SLOPE = 0.25; GL = on((0, 1.42, -1.55), (0, 1, -SLOPE)); K_ = math.hypot(1, SLOPE)   # the glacis: its frame starts at the roof's edge
def gz(z): return (z + 1.55) * K_   # the hull's z as the glacis frame's
def gy(z): return 1.42 + (z + 1.55) * SLOPE   # the glacis' height there

def hull_shell():
    a, b = 1.12, 1.8
    def wide(yb, ys, yt, e): return [(-a, yb), (a, yb), (a, ys), (b, ys), (b, yt - e), (b - e, yt), (-b + e, yt), (-b, yt - e), (-b, ys), (-a, ys)]
    def bow(w, yb, yt): return [(-w, yb), (w, yb), (w, yt), (-w, yt)]
    loft('paint', [(-2.62, wide(0.456, 1.128, gy(-2.62), 0.008)), (-1.55, wide(0.44, 1.165, 1.42, 0.045)), (2.75, wide(0.44, 1.165, 1.42, 0.045)), (3.1, wide(0.56, 1.19, 1.36, 0.045)), (3.2, wide(0.72, 1.205, 1.27, 0.02))], 0.012, 3)
    loft('paint', [(-3.4, bow(1.07, 0.875, 0.945)), (-3.3, bow(a, 0.7, gy(-3.3))), (-2.9, bow(a, 0.46, gy(-2.9))), (-2.62, bow(a, 0.456, gy(-2.62)))], 0.012, 3)   # the bow, narrow between the tracks
    # welds: glacis to roof, the bow's joint, its lip, the belly's corners, the stern plate
    weld([(-1.755, 1.418, -1.553), (1.755, 1.418, -1.553)], 0.0075); weld([(-1.115, gy(-2.62) - 0.002, -2.62), (1.115, gy(-2.62) - 0.002, -2.62)], 0.0075)
    weld([(-1.06, 0.947, -3.39), (1.06, 0.947, -3.39)], 0.0075); weld([(-1.1, 0.7, -3.298), (1.1, 0.7, -3.298)], 0.0085); weld([(-1.6, 1.271, 3.197), (1.6, 1.271, 3.197)], 0.007)
    for s in (-1, 1): weld([(s * 1.122, 1.163, -2.5), (s * 1.122, 1.163, 2.9)], 0.01); weld([(s * 1.118, 0.47, -2.88), (s * 1.118, 0.72, -3.29), (s * 1.09, 0.86, -3.38)], 0.009)
    for z in (-1.7, 0.1, 1.9):   # the belly plate's access covers
        lathe('paint', [(0.21, -0.004), (0.21, 0.01), (0.2, 0.016), (0, 0.016)], along((0, 0.44, z), (0, -1, 0)), 36)
        for i in range(8): t = i / 8 * math.tau; bolt((math.cos(t) * 0.18, 0.424, z + math.sin(t) * 0.18), (0, -1, 0), 0.011)

def brick(w=0.32, d=0.2, h=0.066):
    """an armour brick: two pressed boxes one on the other in a frame, held by two bolts (y off the plate)"""
    box('gear', (0, 0.006, 0), (w - 0.05, 0.012, d - 0.04), 0.002)
    if hi(): box('paint', (0, 0.008 + h * 0.27, 0), (w, h * 0.5, d), 0.009, seg=3); box('paint', (0, 0.008 + h * 0.77, 0), (w - 0.008, h * 0.46, d - 0.008), 0.011, seg=3)
    else: box('paint', (0, 0.004 + h * 0.5, 0), (w - 0.003, h + 0.008, d - 0.003))   # (one block: a 4 mm lip between the two was too narrow for low.py to find, and left a slit)
    box('paint', (0, h + 0.0085, 0), (w - 0.1, 0.005, d - 0.07), 0.002)
    for s in (-1, 1): lathe('paint', [(0.024, -0.002), (0.024, 0.005), (0.02, 0.008), (0.014, 0.008)], along((s * (w / 2 - 0.032), h + 0.007, 0), UP), 18); bolt((s * (w / 2 - 0.032), h + 0.009, 0), UP, 0.0118)

def glacis():
    with frame(GL):
        # armour bricks: a row of eight either side of the periscope, five below it
        for x in (0.39, 0.74, 1.09, 1.44): [stamp('brick', brick, at((s * x, 0, gz(-2.5)))) for s in (-1, 1)]
        for x in (-0.7, -0.35, 0, 0.35, 0.7): stamp('brick', brick, at((x, 0, gz(-2.76))))
        for z in (-2.5, -2.76):
            w = 1.62 if z > -2.6 else 0.88
            for e in (-0.06, 0.06): box('gear', (0, 0.004, gz(z) + e), (w * 2, 0.01, 0.028), 0.002)
        # the splash boards, running out from behind the driver
        for s in (-1, 1):
            a, b = Vector((s * 0.015, 0.05, gz(-1.83))), Vector((s * 1.46, 0.05, gz(-2.33))); d = (b - a).normalized(); L = (b - a).length; n = d.cross(Vector(UP)).normalized(); n = n if n.z < 0 else -n
            box('paint', (a + b) / 2, (L, 0.115, 0.02), 0.005, ry(-math.atan2(d.z, d.x)))
            for k in (-1, 1): weld([a + n * 0.012 * k + Vector((0, -0.046, 0)), b + n * 0.012 * k + Vector((0, -0.046, 0))], 0.008)
            for t in (0.18, 0.5, 0.82): p = a.lerp(b, t) - n * 0.01; prism('paint', [(0, 0), (0.075, 0), (0.012, 0.085), (0, 0.085)], 'x', -0.005, 0.005, 0.002, M=at(p + Vector((0, -0.05, 0))) @ Matrix((d if s > 0 else -d, Vector(UP), -n)).transposed().to_4x4())
        # the headlamps' cable, from the hull's gland out to each lamp, in clips
        for s in (-1, 1):
            tube('rubber', [(s * 0.2, 0.01, gz(-2.95)), (s * 0.5, 0.01, gz(-2.93)), (s * 0.84, 0.01, gz(-2.93)), (s * 0.93, 0.03, gz(-2.8))], 0.008, 0.05, 8)
            for x in (0.34, 0.6, 0.78): box('gear', (s * x, 0.014, gz(-2.935)), (0.02, 0.006, 0.042), 0.002)
        lathe('gear', [(0.05, 0), (0.05, 0.012), (0.036, 0.02), (0.03, 0.034), (0, 0.036)], along((0, 0, gz(-2.95)), UP), 28); [tube('rubber', [(s * 0.02, 0.018, gz(-2.95)), (s * 0.12, 0.018, gz(-2.95)), (s * 0.2, 0.01, gz(-2.95))], 0.008, 0.03, 8) for s in (-1, 1)]
    driver()

def driver():
    """the hatch on the centre line, a single wide periscope before it"""
    z = gz(-2.22)
    with frame(GL @ at((0, 0, z))):
        lathe('paint', [(0.385, -0.004), (0.38, 0.022), (0.366, 0.034), (0.35, 0.036)], along((0, 0, 0), UP), 64); lathe('rubber', [(0.352, 0.03), (0.345, 0.048), (0.33, 0.05)], along((0, 0, 0), UP), 56)
        lathe('paint', [(0.343, 0.044), (0.343, 0.066), (0.33, 0.082), (0.29, 0.092), (0.17, 0.098), (0, 0.1)], along((0, 0, 0), UP), 64)
        weld([(math.cos(i / 40 * math.tau) * 0.388, 0.004, math.sin(i / 40 * math.tau) * 0.388) for i in range(40)], 0.008, closed=True)
        for i in range(4):
            with frame(ry(i / 4 * math.tau + 0.4)): prism('paint', [(0.06, 0.0), (0.29, 0.0), (0.27, 0.012), (0.08, 0.016)], 'x', -0.012, 0.012, 0.004, M=at((0, 0.09, 0)))
        lathe('paint', [(0.05, 0.096), (0.048, 0.108), (0, 0.11)], along((0, 0, 0), UP), 28); handle((-0.12, 0.092, 0.16), (0.12, 0.092, 0.16), UP, 0.045, 0.0085)
        with frame(at((0.36, 0, 0.2))):   # the lid's lifting post
            lathe('paint', [(0.056, 0), (0.056, 0.084), (0.046, 0.098), (0, 0.1)], along((0, 0, 0), UP), 28); bolt((0, 0.1, 0), UP, 0.017); bar('paint', [(0, 0.078, 0), (-0.1, 0.105, -0.06), (-0.2, 0.105, -0.11)], 0.066, 0.02, 0.03)
    with frame(GL @ at((0, 0, gz(-2.55)))):   # the periscope's armoured hood, its pane with a wiper and a washer pipe
        prism('paint', [(-0.075, -0.006), (0.075, -0.006), (0.07, 0.078), (0.045, 0.108), (-0.07, 0.108), (-0.075, 0.09)], 'x', -0.17, 0.17, 0.011, 3)
        weld([(-0.172, 0.003, 0.074), (-0.172, 0.003, -0.074), (0.172, 0.003, -0.074), (0.172, 0.003, 0.074)], 0.007)
        box('gear', (0, 0.054, -0.0765), (0.3, 0.074, 0.01), 0.004); box('glass', (0, 0.054, -0.0825), (0.272, 0.05, 0.004), 0.0015)
        for x in (-0.142, 0.142): [screw((x, y, -0.0815), (0, 0, -1), 0.0042, 'gear') for y in (0.028, 0.08)]
        box('paint', (0, 0.111, -0.074), (0.33, 0.007, 0.05), 0.002); tube('gear', [(0.03, 0.094, -0.086), (0.03, 0.09, -0.092), (-0.07, 0.038, -0.09)], 0.0032, 0.008, 8); box('rubber', (-0.055, 0.045, -0.0865), (0.09, 0.007, 0.005), 0.001, rz(0.45))

def hook(x, z, d):
    """a tow hook on its welded pad, with a sprung keeper (d: which way it stands out)"""
    P = [(0.0, 0.9), (0.045, 0.9), (0.055, 0.82), (0.08, 0.795), (0.115, 0.8), (0.125, 0.85), (0.15, 0.86), (0.17, 0.8), (0.15, 0.745), (0.09, 0.72), (0.01, 0.73)]
    prism('gear', [(z + d * a, b) for a, b in P], 'x', x - 0.026, x + 0.026, 0.008, 3); box('paint', (x, 0.815, z), (0.13, 0.2, 0.03), 0.006)
    for dx in (-0.045, 0.045): [bolt((x + dx, y, z + d * 0.0155), (0, 0, d), 0.012) for y in (0.745, 0.885)]
    band('steel', [(x, 0.886, z + d * 0.046), (x, 0.88, z + d * 0.09), (x, 0.862, z + d * 0.132)], 0.03, (1, 0, 0), 0.003, 0.03)

def guard_arc(c, a0, a1, r, d, k):   # a mudguard's section: round the circle c = (y, z), from a0 to a1 off the top, toward d
    return [(c[1] + d * math.sin(a0 + (a1 - a0) * i / k) * r, c[0] + math.cos(a0 + (a1 - a0) * i / k) * r) for i in range(k + 1)]

def fronts():   # what's alike on both sides of the bow
    k = 14 if hi() else (6, 4, 2)[kit.Q]; o = [(-2.58, 1.162)] + guard_arc(IDLER, 0.0, 1.04, 0.44, -1, k); i = [(-2.58, 1.15)] + guard_arc(IDLER, 0.0, 1.04, 0.428, -1, k)
    t = kit.TOL; kit.TOL = (0, 0, 0)
    with stand(): prism('paint', o + i[::-1], 'x', 1.126, 1.8, 0.003)
    kit.TOL = t
    way = [(z, y) for z, y in o]
    for x in (1.3, 1.62): box('paint', (x, 1.166, -2.8), (0.05, 0.01, 0.2), 0.004)
    for x in (1.13, 1.796): sweep('paint', [(x, y, z) for z, y in way], circ(0.0085, 10))   # its rolled edges
    hinge((1.16, 1.166, -2.62), (1.77, 1.166, -2.62), UP, 0.012, 9); [bolt((x, 1.164, -2.67), UP, 0.0095) for x in (1.2, 1.38, 1.56, 1.74)]
    for a in (0.32, 0.72):   # pressed ribs across it
        n = Vector((0, math.cos(a), -math.sin(a))); p = Vector((1.463, IDLER[0], IDLER[1])) + n * 0.442; box('paint', p, (0.54, 0.012, 0.036), 0.005, Matrix((Vector((1, 0, 0)), n, Vector((1, 0, 0)).cross(n))).transposed().to_4x4())
    handle((1.4, 1.163, -2.93), (1.53, 1.163, -2.93), UP, 0.035, 0.0065)
    # its rubber flap, clamped along the lip
    e = way[-1]
    with frame(at((1.463, e[1], e[0] + 0.004), rx(0.26))):
        with stand(1): prism('rubber', [(-0.32, 0.02), (0.32, 0.02), (0.32, -0.2), (0.28, -0.24), (-0.28, -0.24), (-0.32, -0.2)], 'z', -0.007, 0.007, 0.003)
        box('gear', (0, 0.002, -0.011), (0.63, 0.034, 0.006), 0.002); [bolt((x, 0.002, -0.0145), (0, 0, -1), 0.0085) for x in (-0.28, -0.14, 0, 0.14, 0.28)]
        for y in (-0.08, -0.13): box('rubber', (0, y, -0.0075), (0.5, 0.012, 0.005), 0.002)
    # the headlamp on its bracket, a tube guard over it, the marker lamp beside it
    x, y, z = 1.0, 1.215, -2.86
    with stand(): lathe('paint', [(0, -0.17), (0.045, -0.168), (0.082, -0.14), (0.098, -0.09), (0.101, -0.015), (0.101, 0.0), (0.094, 0.004)], along((x, y, z), (0, 0, -1)), 44)
    lathe('gear', [(0.106, -0.012), (0.106, 0.006), (0.1, 0.013), (0.09, 0.013), (0.086, 0.006)], along((x, y, z), (0, 0, -1)), 44)
    if kit.Q == 2: kit.lathe_as('lamp', [(0.088, 0.004), (0, 0.012)], along((x, y, z), (0, 0, -1)), 8)
    else:
        with stand(): lathe('lamp', [(0.088, 0.003), (0.07, 0.012), (0.04, 0.0175), (0, 0.019)], along((x, y, z), (0, 0, -1)), 40)
    for i in range(4): a = i / 4 * math.tau + 0.78; screw((x + math.cos(a) * 0.099, y + math.sin(a) * 0.099, z - 0.0125), (0, 0, -1), 0.005, 'gear')
    box('paint', (x, 1.118, z + 0.06), (0.07, 0.06, 0.1), 0.008); [bolt((x + e_, gy(z + 0.09) + 0.004, z + 0.09), UP, 0.009) for e_ in (-0.055, 0.055)]
    g = gy(-2.72)
    tube('gear', [(0.885, g, -2.72), (0.885, 1.35, -2.925), (1.115, 1.35, -2.925), (1.115, g, -2.72)], 0.0135, 0.05, 14); tube('gear', [(1.0, 1.35, -2.925), (1.0, 1.3, -2.945), (1.0, 1.11, -2.945), (1.0, gy(-2.93), -2.92)], 0.0095, 0.03, 10)
    for x_ in (0.885, 1.115): lathe('gear', [(0.028, 0), (0.026, 0.007), (0.015, 0.012)], along((x_, g, -2.72), (0, 1, -SLOPE)), 18)
    lathe('gear', [(0, 0.0), (0.03, 0.004), (0.036, 0.03), (0.036, 0.06), (0.03, 0.064)], along((0.8, 1.115, -2.905), (0, 0, -1)), 24)
    with stand(): lathe('lamp', [(0.032, 0.061), (0.02, 0.068), (0, 0.07)], along((0.8, 1.115, -2.905), (0, 0, -1)), 24)
    hook(0.8, -3.345, -1); hook(0.8, 3.2, 1)

def skirts():
    # the fender's side plate: a folded sheet with a rolled top, stiffeners, lashing loops along it
    with stand(): prism('paint', [(-2.92, 1.12), (3.14, 1.12), (3.14, 1.32), (3.05, 1.4), (-2.24, 1.4), (-2.88, 1.19)], 'x', 1.802, 1.816, 0.004)
    if hi(): sweep('paint', fillet([(1.809, 1.186, -2.89), (1.809, 1.4, -2.24), (1.809, 1.4, 3.05), (1.809, 1.325, 3.138)], 0.06, 6), circ(0.0115, 12))
    for z in (-1.9, -0.98, -0.06, 0.86, 1.78, 2.7): box('paint', (1.8185, 1.262, z), (0.006, 0.26, 0.044), 0.002); [rivet((1.8215, y, z + dz), (1, 0, 0), 0.006) for y in (1.16, 1.23, 1.3, 1.36) for dz in (-0.013, 0.013)]
    for z in (-1.45, -0.5, 0.4, 1.32, 2.85): tube('paint', [(1.812, 1.345, z - 0.045), (1.848, 1.33, z - 0.045), (1.848, 1.33, z + 0.045), (1.812, 1.345, z + 0.045)], 0.0055, 0.015, 8)
    # gill plates, hung by their rear edge and sprung outward
    for k in range(4):
        z = -2.55 + k * 0.6
        with frame(at((1.9, 0.95, z), ry(-0.45))):
            with stand(): prism('paint', [(-0.28, -0.21), (-0.24, -0.25), (0.28, -0.25), (0.28, 0.25), (-0.24, 0.25), (-0.28, 0.21)], 'x', -0.011, 0.011, 0.005, 3)
            prism('paint', [(-0.2, -0.14), (-0.18, -0.16), (0.17, -0.16), (0.19, -0.14), (0.19, 0.14), (0.17, 0.16), (-0.18, 0.16), (-0.2, 0.14)], 'x', 0.009, 0.018, 0.006, 3)   # its pressed panel
            box('gear', (0.013, -0.215, 0.0), (0.006, 0.04, 0.5), 0.002); [bolt((0.0165, -0.215, -0.2 + i * 0.1), (1, 0, 0), 0.0085) for i in range(5)]
            [bolt((0.0115, y, z_), (1, 0, 0), 0.0115) for y in (-0.12, 0.0, 0.12, 0.2) for z_ in (0.235,)]; [bolt((0.0115, 0.2, z_), (1, 0, 0), 0.0095) for z_ in (-0.2, -0.06, 0.08)]
        for y in (0.88, 1.14): hinge((1.803, y - 0.05, z + 0.256), (1.803, y + 0.05, z + 0.256), (1, 0, 0), 0.013, 3)
        cyl('gear', (1.8, 1.16, z + 0.22), (1.845, 1.16, z + 0.22), 0.02, None, 16); tube('steel', [(1.83, 1.13, z + 0.1), (1.88, 1.12, z + 0.0), (1.945, 1.1, z - 0.1)], 0.0075, 0.03, 10)   # the arm that holds it out
    # rubber behind: five panels under a clamp strip
    for k in range(5):
        z0, z1 = -0.2 + k * 0.62 + 0.006, -0.2 + (k + 1) * 0.62 - 0.006
        with stand(): prism('rubber', [(z0, 1.17), (z0, 0.9), (z0 + 0.05, 0.855), (z1 - 0.05, 0.855), (z1, 0.9), (z1, 1.17)] if hi() else [(z0, 1.17), (z0, 0.86), (z1, 0.86), (z1, 1.17)], 'x', 1.818, 1.83, 0.003)
        for dz in (0.16, 0.31, 0.46): box('rubber', (1.832, 1.0, z0 + dz), (0.007, 0.2, 0.026), 0.003)
        box('gear', (1.8335, 1.145, (z0 + z1) / 2), (0.007, 0.036, 0.59), 0.002); [bolt((1.8375, 1.145, z0 + 0.06 + i * 0.122), (1, 0, 0), 0.0098) for i in range(5)]

def running_mounts():
    """behind the wheels: trailing arms with their bump stops and dampers, return rollers, the final drive, the idler's crank"""
    if not hi():   # (seen only between the wheels, in the shade)
        if kit.Q > 1: return
        for y, z in WHEELS: prism('gear', [(-0.06, 0.35), (0.05, 0.35), (0.46, 0.55), (0.42, 0.66), (-0.05, 0.48)], 'x', 1.13, 1.21, M=at((0, 0, z)))
        for z in (-1.42, 0.42, 1.8): kit.lathe_as('rubber', [(0, 1.27), (0.086, 1.27), (0.086, 1.38), (0, 1.38)], at((0, 0.97 + z * 0.01, z), ry(math.pi / 2)), (10, 6)[kit.Q])
        kit.lathe_as('paint', [(0, 1.1), (0.338, 1.1), (0.3, 1.18), (0.2, 1.24), (0, 1.24)], at((0, *SPROCKET), ry(math.pi / 2)), (16, 8)[kit.Q]); return
    for k, (y, z) in enumerate(WHEELS):
        with frame(at((1.155, 0.0, z))):
            prism('gear', [(-0.075, 0.42), (-0.055, 0.36), (0.05, 0.345), (0.44, 0.53), (0.475, 0.6), (0.44, 0.665), (0.36, 0.67), (0.02, 0.495), (-0.05, 0.485)], 'x', -0.01, 0.05, 0.012, 3)
            lathe('gear', [(0.105, 0), (0.105, 0.03), (0.096, 0.042), (0.062, 0.044), (0.056, 0.054), (0, 0.056)], along((-0.022, 0.6, 0.385), (1, 0, 0)), 36); [bolt((0.022, 0.6 + math.sin(a) * 0.08, 0.385 + math.cos(a) * 0.08), (1, 0, 0), 0.0085) for a in [i / 8 * math.tau for i in range(8)]]
            cyl('steel', (0.03, 0.42, 0), (0.15, 0.42, 0), 0.052, None, 24, 0.004); prism('paint', [(0.02, 0.8), (0.16, 0.8), (0.14, 0.88), (0.04, 0.88)], 'x', -0.02, 0.06, 0.006); box('rubber', (0.02, 0.785, 0.09), (0.07, 0.035, 0.1), 0.01)
            if k in (0, 1, 5): cyl('gear', (0.05, 0.51, 0.13), (0.04, 0.76, 0.28), 0.034, None, 20); cyl('steel', (0.045, 0.74, 0.268), (0.035, 0.9, 0.36), 0.018, None, 16); ball('gear', (0.034, 0.91, 0.366), 0.036)
    for z in (-1.42, 0.42, 1.8):   # return rollers under the links' inner edge, clear of their horns
        y = 0.97 + z * 0.01; lathe('gear', [(0.075, 0), (0.07, 0.03), (0.045, 0.04), (0.035, 0.11)], along((1.12, y, z), (1, 0, 0)), 28)
        for x in (1.27,):
            lathe('rubber', [(0.064, 0), (0.08, 0), (0.0855, 0.006), (0.0855, 0.104), (0.08, 0.11), (0.064, 0.11)], along((x, y, z), (1, 0, 0)), 40)
            lathe('paint', [(0.065, 0.004), (0.065, 0.106), (0.058, 0.106), (0.05, 0.09), (0.036, 0.09), (0.032, 0.102), (0, 0.104)], along((x, y, z), (1, 0, 0)), 32)
        cyl('gear', (1.2, y, z), (1.385, y, z), 0.03, None, 16)
    with frame(ry(math.pi / 2)):   # final drive housing (z along x here)
        c = (-SPROCKET[1], SPROCKET[0]); lathe('paint', [(0, 1.1), (0.34, 1.1), (0.34, 1.15), (0.322, 1.17), (0.285, 1.185), (0.25, 1.22), (0.2, 1.24), (0, 1.24)], at((c[0], c[1], 0)), 64)
        for i in range(18): a = i / 18 * math.tau; bolt((c[0] + math.cos(a) * 0.306, c[1] + math.sin(a) * 0.306, 1.177), (0, 0, 1), 0.013)
    lathe('gear', [(0.17, 1.1), (0.17, 1.16), (0.15, 1.18), (0.1, 1.19), (0.09, 1.24), (0, 1.24)], at((0, IDLER[0], IDLER[1])) @ ry(math.pi / 2), 40)
    prism('gear', [(-3.04, 0.66), (-3.02, 0.78), (-2.76, 0.74), (-2.66, 0.7), (-2.74, 0.64)], 'x', 1.14, 1.2, 0.01); lathe('gear', [(0.09, 0), (0.09, 0.03), (0.07, 0.045), (0, 0.047)], along((1.12, 0.69, -2.74), (1, 0, 0)), 28)

def grille(x, z, w, l, y=1.47):
    """an air grille in the deck: a bolted frame, slats leaning in it, a wire mesh over them"""
    for e in (-1, 1): box('paint', (x, y + 0.014, z + e * (l / 2 - 0.017)), (w, 0.036, 0.034), 0.006); box('paint', (x + e * (w / 2 - 0.017), y + 0.014, z), (0.034, 0.036, l - 0.066), 0.006)
    box('dark', (x, y + 0.002, z), (w - 0.05, 0.004, l - 0.05), 0.0)
    if not hi() and kit.Q < 2: box('gear', (x, y + 0.012, z), (w - 0.06, 0.02, l - 0.06))
    n = max(4, round((l - 0.068) / 0.06))
    for i in range(n): box('gear', (x, y + 0.013, z - l / 2 + 0.034 + (i + 0.5) * (l - 0.068) / n), (w - 0.066, 0.005, 0.046), 0.0015, rx(0.62))
    for i in range(int((w - 0.068) / 0.026) + 1): p = x - w / 2 + 0.034 + i * 0.026; tube('gear', [(p, y + 0.0335, z - l / 2 + 0.03), (p, y + 0.0335, z + l / 2 - 0.03)], 0.0018, n=5)
    for i in range(int((l - 0.068) / 0.026) + 1): p = z - l / 2 + 0.034 + i * 0.026; tube('gear', [(x - w / 2 + 0.03, y + 0.03, p), (x + w / 2 - 0.03, y + 0.03, p)], 0.0018, n=5)
    for i in range(1, round(w / 0.28)): box('gear', (x - w / 2 + i * w / round(w / 0.28), y + 0.024, z), (0.014, 0.02, l - 0.06), 0.003)
    for e in (-1, 1):
        [bolt((x + dx, y + 0.032, z + e * (l / 2 - 0.017)), UP, 0.0085) for dx in [w * (i / 5 - 0.5) * 0.92 for i in range(6)]]
        handle((x - 0.06, y + 0.03, z + e * (l / 2 - 0.075)), (x + 0.06, y + 0.03, z + e * (l / 2 - 0.075)), UP, 0.028, 0.0068)

def deck():
    """the engine deck, the turret's ring, fillers and eyes"""
    box('paint', (0, 1.44, 1.985), (2.04, 0.06, 1.54), 0.009)
    for x in (-0.985, 0.985): [bolt((x, 1.471, z), UP, 0.0125) for z in (1.27, 1.52, 1.77, 2.02, 2.27, 2.52, 2.7)]
    for z in (1.245, 2.055, 2.725): [bolt((x, 1.471, z), UP, 0.011) for x in (-0.8, -0.5, -0.2, 0.2, 0.5, 0.8)]
    for x in (-0.47, 0.47): grille(x, 1.65, 0.86, 0.74)
    grille(0, 2.39, 1.74, 0.56)
    for x in (-0.6, 0.0, 0.6): hinge((x - 0.07, 1.478, 2.09), (x + 0.07, 1.478, 2.09), UP, 0.013, 5)
    box('paint', (0, 1.478, 1.65), (0.05, 0.016, 0.74), 0.004); [bolt((0, 1.486, z), UP, 0.0095) for z in (1.36, 1.65, 1.94)]
    lathe('paint', [(1.235, -0.006), (1.235, 0.016), (1.2, 0.044), (1.17, 0.048)], along((0, 1.42, -0.1), UP), 120); lathe('rubber', [(1.19, 0.03), (1.186, 0.058), (1.16, 0.07), (1.12, 0.062)], along((0, 1.42, -0.1), UP), 120)
    for i in range(28): a = i / 28 * math.tau; bolt((math.cos(a) * 1.219, 1.436, -0.1 + math.sin(a) * 1.219), (math.cos(a) * 0.6, 0.8, math.sin(a) * 0.6), 0.0108)
    for s in (-1, 1):
        eye((s * 0.98, 1.421, -1.36), UP, (1, 0, 0), 0.042); eye((s * 1.1, 1.421, 2.66), UP, (1, 0, 0), 0.04)
        lathe('paint', [(0.08, -0.01), (0.08, 0.014), (0.073, 0.022), (0.062, 0.022)], along((s * 1.12, 1.421, 1.36), UP), 36); lathe('gear', [(0.062, 0.012), (0.062, 0.032), (0.054, 0.042), (0, 0.045)], along((s * 1.12, 1.421, 1.36), UP), 32); box('gear', (s * 1.12, 1.47, 1.36), (0.09, 0.016, 0.015), 0.004)

def cell(z, L=1.05):
    """a flat fuel cell on the right fender: a pressed tank under two straps, its filler and the pipe to the next"""
    x = 1.5; y0, y1 = 1.424 if hi() else 1.41, 1.548
    box('paint', (x, (y0 + y1) / 2, z), (0.5, y1 - y0, L), 0.032, seg=4); box('paint', (x, y1 + 0.001, z), (0.34, 0.012, L - 0.16), 0.005)
    for dz in (-0.3, 0.02, 0.34): box('paint', (x + 0.02, y1 + 0.006, z + dz), (0.24, 0.012, 0.05), 0.0055, seg=3)
    weld([(x + 0.252, 1.493, z - L / 2 + 0.05), (x + 0.252, 1.493, z + L / 2 - 0.05)], 0.0055)   # the seam its halves are joined at
    for dz in (-0.42, 0.42):
        band('gear', [(x - 0.254, 1.424, z + dz), (x - 0.254, y1 + 0.004, z + dz), (x + 0.254, y1 + 0.004, z + dz), (x + 0.254, 1.424, z + dz)], 0.036, (0, 0, 1), 0.0035, 0.032)
        box('gear', (x + 0.262, 1.445, z + dz), (0.022, 0.036, 0.03), 0.004); bolt((x + 0.274, 1.452, z + dz), (1, 0, 0), 0.0085); box('gear', (x + 0.275, 1.425, z + dz), (0.05, 0.008, 0.05), 0.002)
    c = (x, y1, z - 0.3); lathe('paint', [(0.066, -0.004), (0.066, 0.012), (0.058, 0.018)], along(c, UP), 32); lathe('gear', [(0.054, 0.0), (0.054, 0.023), (0.047, 0.029), (0, 0.031)], along(c, UP), 28); box('gear', (c[0], y1 + 0.033, c[2]), (0.078, 0.013, 0.013), 0.004)

def crate(z, L):
    """a stowage box on the left fender: a lid with a drip edge on a long hinge, two latches, pressed panels"""
    x = -1.5; y0, y1 = 1.424 if hi() else 1.41, 1.548
    box('paint', (x, (y0 + y1) / 2, z), (0.49, y1 - y0, L), 0.008); box('paint', (x, y1 + 0.008, z), (0.515, 0.026, L + 0.022), 0.006, seg=3); box('paint', (x, y1 + 0.0215, z), (0.4, 0.007, L - 0.12), 0.003)
    n = max(2, round(L / 0.3)); [box('paint', (x - 0.247, 1.488, z - L / 2 + (i + 0.5) * L / n), (0.012, 0.075, L / n - 0.08), 0.005, seg=3) for i in range(n)]
    hinge((x + 0.262, y1, z - L / 2 + 0.03), (x + 0.262, y1, z + L / 2 - 0.03), (1, 0, 0), 0.0085, max(7, round(L / 0.08) | 1))
    for dz in (-L * 0.3, L * 0.3): latch((x - 0.249, y1 - 0.034, z + dz), (-1, 0, 0), (0, -1, 0), 1.2)
    box('gear', (x - 0.258, y1 - 0.012, z), (0.006, 0.05, 0.028), 0.002); ring('gear', (x - 0.264, y1 - 0.03, z), (0, 0, 1), 0.011, 0.003, 18, 8)
    for e in (-1, 1): box('paint', (x, 1.49, z + e * L / 2), (0.34, 0.08, 0.012), 0.005, seg=3); [(box('gear', (x + dx, 1.426, z + e * (L / 2 + 0.018)), (0.05, 0.007, 0.044), 0.002), bolt((x + dx, 1.429, z + e * (L / 2 + 0.024)), UP, 0.008)) for dx in (-0.18, 0.18)]

def fenders():
    for i in range(3): cell(-0.9 + i * 1.15)
    for i in range(2):   # the pipes from cell to cell
        z = -0.9 + i * 1.15; tube('gear', [(1.5, 1.5, z + 0.5), (1.5, 1.5, z + 0.545), (1.6, 1.51, z + 0.575), (1.5, 1.5, z + 0.605), (1.5, 1.5, z + 0.65)], 0.0125, 0.03, 10); [cyl('gear', (1.5, 1.5, z + a), (1.5, 1.5, z + a + 0.018), 0.022, None, 6, 0.002) for a in (0.524, 0.608)]
    for z, L in ((-0.7, 1.2), (0.8, 1.0), (2.1, 0.9)): crate(z, L)
    # the shovel along the boxes' lids, in clamps
    x, y = -1.63, 1.5865
    cyl('wood', (x, y, -0.05), (x, y, 1.26), 0.0165, None, 16, 0.004); cyl('gear', (x, y, 1.2), (x, y, 1.34), 0.0195, 0.021, 18); lathe('wood', [(0, 0), (0.02, 0.004), (0.024, 0.018), (0.02, 0.036), (0.0165, 0.05)], along((x, y, -0.1), (0, 0, 1)), 18)
    prism('steel', [(-0.1, 0.0), (0.1, 0.0), (0.104, 0.15), (0.068, 0.25), (0.0, 0.29), (-0.068, 0.25), (-0.104, 0.15)], 'y', -0.0035, 0.0035, 0.0015, M=at((x + 0.02, y - 0.006, 1.32)) @ rx(0.03)); box('steel', (x + 0.02, y + 0.002, 1.4), (0.016, 0.01, 0.15), 0.004)
    for z in (0.42, 1.14): band('gear', [(x - 0.03, 1.572, z), (x - 0.022, y + 0.018, z), (x + 0.022, y + 0.018, z), (x + 0.03, 1.572, z)], 0.026, (0, 0, 1), 0.0035, 0.014)
    # spare links behind the cells, two deep under a bar
    for i in range(3): stamp('spare', link, at((1.5, 1.445, 2.2 + i * 0.17)))
    box('gear', (1.47, 1.476, 2.37), (0.04, 0.012, 0.56), 0.003); [bolt((1.47, 1.482, z), UP, 0.0125) for z in (2.11, 2.63)]
    # the engine's exhaust, out through the left fender: a finned box, black with soot
    with frame(at((-1.816, 1.225, 2.2), rz(math.pi))):   # (x out of the side here)
        box('gear', (0.03, 0, 0), (0.07, 0.17, 0.54), 0.012, seg=3); box('dark', (0.0665, 0, 0), (0.006, 0.12, 0.47), 0.0)
        for y in (-0.072, 0.072): box('gear', (0.075, y, 0), (0.03, 0.018, 0.52), 0.004)
        for i in range(9): box('gear', (0.077, 0, -0.24 + i * 0.06), (0.028, 0.14, 0.007), 0.002, ry(0.35))
        for z in (-0.285, 0.285): box('gear', (0.012, 0, z), (0.024, 0.16, 0.05), 0.004); [bolt((0.025, y, z), (1, 0, 0), 0.0105) for y in (-0.055, 0.055)]
    box('paint', (-1.865, 1.335, 2.2), (0.1, 0.008, 0.58), 0.003, rz(0.18))   # the shield over it

def stern():
    for s in (-1, 1):
        with side(s):
            # a fuel drum on two cradles, held by hoops
            y, z, r, x0, x1 = 1.5, 3.3, 0.235, 0.25, 1.35; C = along((x0, y, z), (1, 0, 0)); L = x1 - x0
            lathe('paint', [(0, 0.022), (0.1, 0.02), (0.2, 0.014), (0.213, 0.0), (0.228, 0.0), (r, 0.01)] + ([(r, 0.33), (r + 0.007, 0.345), (r + 0.007, 0.36), (r, 0.375), (r, L - 0.375), (r + 0.007, L - 0.36), (r + 0.007, L - 0.345), (r, L - 0.33)] if hi() else []) + [(r, L - 0.01), (0.228, L), (0.213, L), (0.2, L - 0.014), (0.1, L - 0.02), (0, L - 0.022)], C, 72)
            for x in (0.47, 1.06):
                hoop('gear', (x, y, z), (1, 0, 0), r, 0.046, 0.005, 56); box('gear', (x, y - 0.03, z + r + 0.012), (0.056, 0.07, 0.02), 0.004); cyl('steel', (x, y - 0.1, z + r + 0.014), (x, y + 0.05, z + r + 0.014), 0.0075, None, 10); bolt((x, y + 0.045, z + r + 0.014), UP, 0.012, 'gear')
                with stand(0): prism('gear', [(3.17, 1.0), (3.17, 1.3), (3.12, 1.38), (3.12, 1.44), (3.14, 1.44), (3.19, 1.33), (3.27, 1.263), (3.36, 1.268), (3.45, 1.318), (3.47, 1.3), (3.39, 1.232), (3.3, 1.2)], 'x', x - 0.018, x + 0.018, 0.004)
                box('gear', (x, 1.06, 3.206), (0.1, 0.13, 0.014), 0.004); [bolt((x + dx, 1.06 + dy, 3.213), (0, 0, 1), 0.0115) for dx in (-0.034, 0.034) for dy in (-0.04, 0.04)]
            lathe('paint', [(0.05, 0), (0.05, 0.014), (0.043, 0.018)], along((0.8, y + r - 0.006, z), UP), 28); lathe('gear', [(0.041, 0), (0.041, 0.03), (0.034, 0.036), (0, 0.038)], along((0.8, y + r - 0.006, z), UP), 24)
            for a in range(8): t = a / 8 * math.tau; bolt((x1 - 0.016, y + math.sin(t) * 0.15, z + math.cos(t) * 0.15), (1, 0, 0), 0.0085)
            tube('rubber', [(0.36, 1.27, 3.27), (0.36, 1.21, 3.245), (0.3, 1.16, 3.235), (0.22, 1.13, 3.2)], 0.012, 0.03, 10); lathe('gear', [(0.024, 0), (0.024, 0.02), (0.016, 0.028)], along((0.22, 1.13, 3.198), (0, 0, 1)), 18)
            # the rear mudguard over the sprocket, its flap; the tail lamp in a guard
            k = 9 if hi() else (4, 3, 1)[kit.Q]; o = guard_arc(SPROCKET, 0.28, 1.08, 0.446, 1, k); i = guard_arc(SPROCKET, 0.28, 1.08, 0.434, 1, k); t = kit.TOL; kit.TOL = (0, 0, 0)
            with stand(): prism('paint', o + i[::-1], 'x', 1.126, 1.8, 0.003)
            kit.TOL = t; [sweep('paint', [(x, b, a) for a, b in o], circ(0.0085, 10)) for x in (1.13, 1.796)]
            with frame(at((1.463, o[-1][1], o[-1][0] - 0.004), rx(-0.3))):
                with stand(1): prism('rubber', [(-0.32, 0.02), (0.32, 0.02), (0.32, -0.21), (0.28, -0.25), (-0.28, -0.25), (-0.32, -0.21)], 'z', -0.007, 0.007, 0.003)
                box('gear', (0, 0.0, 0.011), (0.63, 0.034, 0.006), 0.002); [bolt((x, 0.0, 0.0145), (0, 0, 1), 0.0085) for x in (-0.28, -0.14, 0, 0.14, 0.28)]
            box('paint', (1.6, 1.305, 3.185), (0.2, 0.115, 0.06), 0.012, seg=3)
            with stand(): lathe('redlens', [(0.041, 0.0), (0.041, 0.006), (0.03, 0.013), (0, 0.016)], along((1.56, 1.305, 3.214), (0, 0, 1)), 32); lathe('lamp', [(0.022, 0.0), (0.02, 0.006), (0, 0.009)], along((1.655, 1.305, 3.214), (0, 0, 1)), 24)
            lathe('gear', [(0.041, -0.002), (0.048, -0.002), (0.048, 0.008), (0.041, 0.01)], along((1.56, 1.305, 3.214), (0, 0, 1)), 32); tube('gear', [(1.49, 1.35, 3.2), (1.49, 1.35, 3.262), (1.71, 1.35, 3.262), (1.71, 1.35, 3.2)], 0.0065, 0.02, 10)
    # the unditching log under the drums, in three brackets
    lathe('bark', [(0, 0), (0.092, 0.001), (0.1, 0.012)] + [(0.105, h * 0.05) for h in range(1, 43)] + [(0.1, 2.148), (0.092, 2.159), (0, 2.16)], along((-1.08, 1.02, 3.345), (1, 0, 0)), 64, wob=lambda a, r, h: (noise.fractal(Vector((math.cos(a) * 1.6 + 5, math.sin(a) * 1.6, h * 1.4)), 1.0, 2.0, 4) * 0.012 + noise.noise(Vector((math.cos(a) * 9, math.sin(a) * 9 + 3, h * 1.1))) * 0.0032) * (1 if r > 0.08 else 0.3))
    for x in (-0.8, 0.0, 0.8):
        prism('paint', [(3.19, 0.88), (3.19, 1.1), (3.216, 1.1), (3.23, 1.02), (3.25, 0.94), (3.31, 0.9), (3.39, 0.902), (3.44, 0.93), (3.452, 0.915), (3.4, 0.875), (3.3, 0.868)], 'x', x - 0.02, x + 0.02, 0.004)
        band('gear', [(x, 1.13, 3.206), (x, 1.135, 3.3), (x, 1.12, 3.4), (x, 1.05, 3.462), (x, 0.92, 3.452)], 0.044, (1, 0, 0), 0.0045, 0.07); box('gear', (x, 1.115, 3.208), (0.07, 0.05, 0.014), 0.003); [bolt((x + e, 1.115, 3.2155), (0, 0, 1), 0.009) for e in (-0.024, 0.024)]
    # the tow rope slung under it from hook to hook
    P = [(-1.0, 0.82, 3.24), (-0.93, 0.7, 3.25), (-0.6, 0.64, 3.25), (0.6, 0.64, 3.25), (0.93, 0.7, 3.25), (1.0, 0.82, 3.24)]; rope('steel', P, 0.017, 0.12)
    for s in (-1, 1): p = Vector((s * 1.0, 0.83, 3.24)); cyl('steel', p - Vector((0, 0.06, 0)), p + Vector((0, 0.03, 0)), 0.026, None, 18, 0.005); ring('gear', p + Vector((0, 0.085, 0)), (0, 0, 1), 0.05, 0.0145, 32, 10); lathe('gear', [(0.05, 0), (0.05, 0.02), (0.03, 0.03), (0.026, 0.07), (0.036, 0.075), (0.036, 0.09), (0, 0.092)], along((s * 1.0, 0.915, 3.19), (0, 0, 1)), 24)
    for x in (-0.45, 0.45): band('gear', [(x, 0.6, 3.2), (x, 0.6, 3.262), (x, 0.68, 3.276), (x, 0.69, 3.2)], 0.03, (1, 0, 0), 0.004, 0.03)
    # the gearbox's cover plate and the tow pintle, the convoy disc
    box('paint', (0, 0.79, 3.204), (0.5, 0.13, 0.016), 0.004); [bolt((x, y, 3.212), (0, 0, 1), 0.0105) for x in (-0.22, -0.11, 0.0, 0.11, 0.22) for y in (0.742, 0.838)]
    box('gear', (0, 1.215, 3.206), (0.3, 0.085, 0.01), 0.003); [bolt((x, 1.215, 3.211), (0, 0, 1), 0.007) for x in (-0.135, 0.135)]

def hull():
    with joint('hull'):
        hull_shell(); glacis(); deck(); fenders(); stern()
        for s in (-1, 1):
            with side(s): fronts(); skirts(); running_mounts()
        with frame(GL):
            for s in (-1, 1): text('stencil', '307', lay((s * 0.78, 0.0012, gz(-3.12)), (-1, 0, 0), (0, 0, 1)), 0.19)
        text('stencil', 'DIESEL', lay((1.4, 1.5708, -0.86), (0, 0, -1), (-1, 0, 0)), 0.04); text('stencil', 'NO STEP', lay((-1.46, 1.5745, 2.1), (0, 0, 1), (1, 0, 0)), 0.05)
        text('stencil', 'K 307', lay((0, 1.2145, 3.2125), (1, 0, 0), (0, 1, 0)), 0.075); text('stencil', 'TOW 45 T', lay((0.62, 0.945, 3.2062), (1, 0, 0), (0, 1, 0)), 0.036)

# ---- the turret: a cast dome, wider than long, undercut over the fenders, flattened on top -----------------------------------
PROF = [(0.225, 1.5, 1.7, 0.12), (0.35, 1.45, 1.645, 0.135), (0.485, 1.225, 1.41, 0.175), (0.6, 0.87, 1.01, 0.22), (0.66, 0.5, 0.6, 0.25), (0.683, 0.0, 0.0, 0.26)]   # height, half width, half length, centre z
UNDER = [(-0.03, 1.18, 1.18, 0.0), (0.135, 1.2, 1.2, 0.0), (0.146, 1.32, 1.42, 0.07), (0.16, 1.435, 1.61, 0.11), (0.183, 1.485, 1.68, 0.12)]
def spline(k):   # the profile rounded through its points: upright at the widest, level at the top
    a, z = PROF[1], PROF[-2]; P = [(2 * PROF[0][0] - a[0], *a[1:])] + PROF + [(z[0], -z[1], -z[2], z[3])]; out = []
    for p0, p1, p2, p3 in zip(P, P[1:], P[2:], P[3:]):
        for i in range(k): t = i / k; out.append(tuple(0.5 * (2 * b + (c - a_) * t + (2 * a_ - 5 * b + 4 * c - d) * t * t + (3 * b - a_ - 3 * c + d) * t ** 3) for a_, b, c, d in zip(p0, p1, p2, p3)))
    return out + [PROF[-1]]
FINE = spline(40)
def round_(az, st):   # az 0: the front, positive to the right
    y, a, b, c = st; s, k = math.sin(az), math.cos(az); e = 2 / 2.2; return Vector((math.copysign(abs(s) ** e, s) * a, y, c - math.copysign(abs(k) ** e, k) * b))
def dome(az, y, out=0.0):
    """a point on the dome out metres off it, and the way off it there"""
    def st(y):
        for p, q in zip(FINE, FINE[1:]):
            if p[0] <= y <= q[0]: t = (y - p[0]) / max(q[0] - p[0], 1e-9); return tuple(u + (v - u) * t for u, v in zip(p, q))
        return FINE[0] if y < FINE[0][0] else FINE[-1]
    p = round_(az, st(y)); n = (round_(az + 0.01, st(y)) - round_(az - 0.01, st(y))).cross(round_(az, st(min(y + 0.006, 0.682))) - round_(az, st(max(y - 0.006, 0.226)))).normalized()
    if n.dot(p - Vector((0, 0.1, 0.15))) < 0: n = -n
    return p + n * out, n
def roof(x, z):   # the dome's height over a place
    lo, hi_ = 0.225, 0.683
    for _ in range(24):
        y = (lo + hi_) / 2; t = min(range(len(FINE)), key=lambda i: abs(FINE[i][0] - y)); _, a, b, c = FINE[t]
        if a > 1e-6 and (abs(x) / a) ** 2.2 + (abs(z - c) / b) ** 2.2 < 1: lo = y
        else: hi_ = y
    return lo

def turret_shell():
    if hi(): R_, n = UNDER + spline(20), 420
    else: R_, n = ([UNDER[i] for i in (0, 1, 3)] + spline(2), [UNDER[i] for i in (1, 3)] + PROF, [UNDER[3]] + [PROF[i] for i in (0, 2, 3, 5)])[kit.Q], (36, 22, 12)[kit.Q]
    v, f = [], []
    for k, st in enumerate(R_[:-1]):
        for i in range(n):
            p = round_(i / n * math.tau, st)
            if hi() and k > 2: q = (p - Vector((0, 0.1, 0.15))).normalized(); p = p + q * (noise.noise(p * 6.5) * 0.0034 + noise.noise(p * 34) * 0.0013)   # (as it came out of the sand)
            v.append(p[:])
    v.append((0, R_[-1][0], R_[-1][3])); top = len(v) - 1; m = len(R_) - 1
    for k in range(m - 1): f += [(k * n + i, k * n + (i + 1) % n, (k + 1) * n + (i + 1) % n, (k + 1) * n + i) for i in range(n)]
    f += [((m - 1) * n + i, (m - 1) * n + (i + 1) % n, top) for i in range(n)] + [tuple(range(n))[::-1]]
    bm = bmesh.new(); vs = [bm.verts.new(p) for p in v]; [bm.faces.new([vs[i] for i in q]) for q in f]; bmesh.ops.recalc_face_normals(bm, faces=bm.faces); put_bm('paint', bm)
    # the basket under it, down in the hull: seen only on a wreck, whose turret lies askew (tankTurretAt), where without it the sky showed under the high side; at the lighter levels it's the race too
    with stand(): lathe('gear', [(0, -0.5), (0.7, -0.5), (1.1, -0.06), (1.1, 0.17)], along((0, 0, 0), UP), 72)
    # the casting's flash line round the widest part, ground nearly flush, and its foundry marks
    if hi(): sweep('paint', [dome(i / 260 * math.tau, 0.235, -0.002 + 0.0012 * noise.noise((i * 0.13, 0, 0)))[0] for i in range(260)], circ(0.0065, 8), True)
    # the embrasure: the casting drawn out round the gun
    loft('paint', [(-1.52, oct8(0.4, 0.18, 0.7, 0.07)), (-1.42, oct8(0.43, 0.168, 0.725, 0.08)), (-1.05, oct8(0.46, 0.168, 0.69, 0.09)), (-0.62, oct8(0.44, 0.168, 0.58, 0.1))], 0.026, 4)
    prism('paint', [(-0.27, -1.4), (0.27, -1.4), (0.27, -1.0), (-0.27, -1.0)], 'y', 0.0, 0.016, 0.005, M=at((0, 0.7255, 0)) @ Matrix(((1, 0, 0, 0), (0, 1, -0.095, -0.133), (0, 0, 1, 0), (0, 0, 0, 1))))   # the plate the gun is lifted out through
    for x in (-0.23, 0.0, 0.23): [bolt((x, 0.7255 - 0.133 - z * 0.095 + 0.0165, z), UP, 0.0125) for z in (-1.36, -1.04)]

def armour():   # what's alike on both sides of the turret's front
    def t_brick(): brick(0.3, 0.19, 0.084)
    lift = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))   # (the brick's y to the frame's z)
    for i in range(2, 6):
        for tier, y in enumerate((0.272, 0.445)):
            if tier and i == 2: continue   # (the searchlight stands there on the right)
            p, n = dome(i * 0.2, y, 0.006); stamp('t_brick', t_brick, along(p, n) @ lift)
    for y in (0.23, 0.35, 0.5):   # the rails they're hung on
        if hi(): sweep('gear', [dome(0.32 + k * 0.03, y, 0.004)[0] for k in range(27)], flat(0.012, 0.026), up=(0, 1, 0))
    # smoke dischargers, four in a bank on a bent bracket
    d = Vector((0.08, 0.2, -0.16)).normalized(); c = [dome(0.64 + i * 0.1, 0.572, 0.05)[0] for i in range(4)]
    with stand(1): sweep('paint', [dome(0.56 + k * 0.05, 0.572, 0.02)[0] for k in range(11 if hi() else 3)] if hi() else [dome(0.56 + k * 0.25, 0.572, 0.02)[0] for k in range(3)], flat(0.05, 0.05), up=(0, 1, 0))
    for p in c:
        if not hi():
            if kit.Q < 2: kit.lathe_as('gear', [(0, -0.01), (0.045, -0.01), (0.045, 0.232), (0.034, 0.25), (0, 0.254)], along(p, d), (10, 6)[kit.Q])
            continue
        lathe('gear', [(0, -0.014), (0.036, -0.014), (0.044, -0.004), (0.044, 0.03), (0.04, 0.038), (0.04, 0.206), (0.0435, 0.212), (0.0435, 0.236), (0.039, 0.24)], along(p, d), 30); lathe('rubber', [(0.0395, 0.234), (0.04, 0.244), (0.033, 0.252), (0.01, 0.254), (0, 0.255)], along(p, d), 28)
        ring('steel', p + d * 0.12, d, 0.0415, 0.0026, 28, 6); box('gear', p + d * 0.1 + Vector((0, -0.01, 0.045)), (0.03, 0.06, 0.02), 0.004)
    # handrails round the flank and the rear
    for a0 in (1.15, 1.75, 2.35):
        A = [a0 + t * 0.45 for t in ((0, 0.25, 0.5, 0.75, 1) if hi() else (0, 0.5, 1))]; P = [dome(a, 0.41, 0.075)[0] for a in A]
        tube('gear', [dome(a0, 0.41, -0.004)[0]] + P + [dome(a0 + 0.45, 0.41, -0.004)[0]], 0.0145, 0.045, 14)
        for a in (a0, a0 + 0.45): p, n = dome(a, 0.41, -0.002); lathe('gear', [(0.031, 0), (0.028, 0.008), (0.015, 0.014)], along(p, n), 18)
        p, n = dome(a0 + 0.225, 0.41, 0.0); cyl('gear', p, p + n * 0.07, 0.0095, None, 12)
    for a, y in ((1.0, 0.585), (2.3, 0.56)): p, n = dome(a, y, -0.004); eye(p, n, (n.z, 0, -n.x), 0.044, 0.015)
    # an aerial's mount, its rod drawn by the game from the top of it
    x, z = 0.8, 1.3; y = roof(x, z); lathe('paint', [(0.095, -0.05), (0.09, 0.02), (0.07, 0.035), (0.066, 0.13), (0.056, 0.14)], along((x, y, z), UP), 32); [bolt((x + math.cos(a) * 0.062, y + 0.132, z + math.sin(a) * 0.062), UP, 0.0068) for a in (0.7, 2.27, 3.84, 5.41)]
    lathe('rubber', [(0.054, 0.134), (0.05, 0.166), (0.036, 0.176), (0, 0.177)], along((x, y, z), UP), 28); n = 6
    if hi(): sweep('gear', [(x + math.cos(i / 16 * math.tau) * 0.027, y + 0.182 + i * 0.0008, z + math.sin(i / 16 * math.tau) * 0.027) for i in range(16 * n + 1)], circ(0.005, 8))
    elif kit.Q < 2: h = (0.262, 0.3)[kit.Q]; kit.lathe_as('gear', [(0.0285, 0.15), (0.0285, h), (0, h)], along((x, y, z), UP), (8, 5)[kit.Q])   # (a plain post for the spring, or the rod stands on nothing)
    lathe('gear', [(0.03, 0.258), (0.03, 0.278), (0.018, 0.29), (0.013, 0.32), (0, 0.322)], along((x, y, z), UP), 24)

def searchlight():
    """the infra-red searchlight beside the gun"""
    x, y, z = 0.64, 0.545, -1.3; F = along((x, y, z), (0, 0, -1))
    lathe('paint', [(0, -0.075), (0.06, -0.072), (0.12, -0.045), (0.158, 0.0), (0.17, 0.05), (0.176, 0.17), (0.184, 0.176), (0.184, 0.2), (0.176, 0.206), (0.164, 0.206), (0.16, 0.19)], F, 64)
    with stand(): lathe('glass', [(0.163, 0.193), (0.1, 0.199), (0, 0.201)], F, 48)
    for i in range(8): a = i / 8 * math.tau + 0.2; box('gear', (x + math.cos(a) * 0.181, y + math.sin(a) * 0.181, z - 0.188), (0.016, 0.02, 0.03), 0.003, rz(a))
    for i in range(5): lathe('paint', [(0.168, 0.066 + i * 0.02), (0.179, 0.068 + i * 0.02), (0.179, 0.073 + i * 0.02), (0.168, 0.075 + i * 0.02)], F, 56)   # cooling ribs
    q = dome(0.45, 0.4)[0]; box('gear', (x, 0.335, z - 0.03), (0.09, 0.11, 0.12), 0.012); [box('gear', (x + e, 0.44, z - 0.06), (0.014, 0.2, 0.07), 0.004) for e in (-0.186, 0.186)]; box('gear', (x, 0.352, z - 0.06), (0.386, 0.018, 0.07), 0.004); [bolt((x + e, y - 0.02, z - 0.06), (1 if e > 0 else -1, 0, 0), 0.0145) for e in (-0.193, 0.193)]
    tube('rubber', [(x, y - 0.03, z + 0.07), (x, y - 0.05, z + 0.14), (x + 0.02, 0.53, z + 0.24), (x + 0.03, 0.5, z + 0.34)], 0.0115, 0.05, 10)
    p, n = dome(-0.4, 0.445, 0.006); stamp('t_brick', lambda: brick(0.3, 0.19, 0.084), along(p, n) @ Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1))))   # (the brick that has its place on the left)

def cupola():
    x, z = 0.62, 0.55; C = along((x, 0.0, z), UP)
    if kit.Q == 2: return kit.lathe_as('paint', [(0.39, 0.46), (0.335, 0.8), (0.27, 0.86), (0, 0.87)], C, 10)
    lathe('paint', [(0.4, 0.53), (0.385, 0.62), (0.368, 0.64), (0.36, 0.66), (0.338, 0.79), (0.326, 0.804), (0.3, 0.806)], C, 80); [bolt((x + math.cos(a) * 0.374, roof(x + math.cos(a) * 0.374, z + math.sin(a) * 0.374) + 0.012, z + math.sin(a) * 0.374), UP, 0.011) for a in [i / 14 * math.tau for i in range(14)]]
    for i in range(7):   # vision blocks in armoured hoods, the widest looking ahead
        a = i / 7 * math.tau - math.pi / 2
        with frame(at((x, 0.725, z)) @ ry(-a) @ at((0.342, 0, 0))):
            prism('paint', [(-0.05, -0.05), (0.018, -0.05), (0.022, 0.026), (0.036, 0.036), (0.034, 0.046), (-0.05, 0.05)], 'z', -0.082, 0.082, 0.007); box('gear', (0.0205, -0.012, 0), (0.008, 0.062, 0.138), 0.003); box('glass', (0.0255, -0.012, 0), (0.004, 0.042, 0.114), 0.001)
    # the hatch, a searchlight's stub on its front edge
    lathe('rubber', [(0.302, 0.8), (0.302, 0.816), (0.286, 0.82)], C, 60); lathe('paint', [(0.296, 0.796), (0.296, 0.826), (0.282, 0.842), (0.2, 0.858), (0.09, 0.864), (0, 0.865)], C, 72)
    with frame(at((x, 0.846, z)) @ ry(0.5)):
        for s in (-1, 1): prism('paint', [(-0.2, 0.0), (0.2, 0.0), (0.18, 0.018), (-0.18, 0.018)], 'x', s * 0.1 - 0.01, s * 0.1 + 0.01, 0.004)
        handle((-0.06, 0.012, -0.12), (0.06, 0.012, -0.12), UP, 0.036, 0.008); hinge((-0.12, -0.02, 0.31), (0.12, -0.02, 0.31), UP, 0.022, 5); [bar('paint', [(e, -0.01, 0.31), (e, 0.018, 0.2), (e, 0.02, 0.1)], 0.045, 0.016, 0.04) for e in (-0.07, 0.07)]
    with frame(at((x, 0.835, z - 0.31))): box('gear', (0, 0.0, 0), (0.1, 0.05, 0.05), 0.008); lathe('gear', [(0, -0.055), (0.045, -0.05), (0.06, -0.02), (0.062, 0.03), (0.055, 0.034)], along((0, 0.075, -0.02), (0, 0, -1)), 30)
    with frame(at((x, 0.835, z - 0.31))), stand(): lathe('glass', [(0.057, 0.028), (0.03, 0.033), (0, 0.034)] if hi() else [(0.06, 0.026), (0, 0.036)], along((0, 0.075, -0.02), (0, 0, -1)), 28)

def sights():
    # the commander's sight on its post, turned forward
    x, z = 0.2, 0.95; y = roof(x, z)
    lathe('paint', [(0.15, y - 0.03), (0.15, y + 0.012), (0.14, y + 0.02), (0.1, y + 0.024), (0.092, y + 0.04), (0.09, 0.88), (0.1, 0.888), (0.1, 0.9), (0, 0.9)], along((x, 0, z), UP), 44); [bolt((x + math.cos(a) * 0.122, y + 0.02, z + math.sin(a) * 0.122), UP, 0.0095) for a in [i / 6 * math.tau for i in range(6)]]
    with frame(at((x, 0.895, z))):
        prism('paint', [(-0.12, 0.0), (0.1, 0.0), (0.125, 0.025), (0.125, 0.145), (0.095, 0.18), (-0.1, 0.18), (-0.125, 0.165), (-0.12, 0.03)], 'x', -0.12, 0.12, 0.014, 3); box('gear', (0, 0.09, -0.127), (0.176, 0.116, 0.012), 0.005); box('glass', (0.018, 0.09, -0.134), (0.105, 0.09, 0.004), 0.002); lathe('glass', [(0.019, 0.0), (0.012, 0.004), (0, 0.005)], along((-0.062, 0.105, -0.133), (0, 0, -1)), 20)
        prism('paint', [(-0.175, 0.166), (-0.1, 0.183), (-0.1, 0.191), (-0.175, 0.174)], 'x', -0.11, 0.11, 0.003); [bolt((s * 0.12, y_, dz), (s, 0, 0), 0.0085) for s in (-1, 1) for y_ in (0.035, 0.145) for dz in (-0.08, 0.07)]; [box('gear', (0, 0.045 + i * 0.022, 0.126), (0.17, 0.01, 0.01), 0.003) for i in range(5)]
    # the gunner's day sight in its armoured hood
    x, z = 0.33, -0.42; y = roof(x, z)
    with frame(at((x, y - 0.03, z))):
        e = 0.0 if hi() else -0.05   # (the levels' dome is flatter: down to it)
        prism('paint', [(-0.16, e), (0.16, e), (0.16, 0.11), (0.1, 0.165), (-0.15, 0.165), (-0.17, 0.15)], 'x', -0.12, 0.12, 0.014, 3); box('gear', (0, 0.1, -0.166), (0.19, 0.086, 0.014), 0.005); box('glass', (0, 0.1, -0.1735), (0.164, 0.062, 0.004), 0.002); box('paint', (0, 0.169, -0.17), (0.23, 0.009, 0.07), 0.003); [bolt((dx, 0.166, dz), UP, 0.009) for dx in (-0.09, 0.09) for dz in (-0.09, 0.07)]
        weld([(-0.123, 0.03, -0.16), (-0.123, 0.03, 0.16), (0.123, 0.03, 0.16), (0.123, 0.03, -0.16)], 0.008)
    # the fan's mushroom cap, the wind sensor's mast
    lathe('paint', [(0.085, -0.02), (0.08, 0.034), (0.118, 0.04), (0.124, 0.05), (0.11, 0.07), (0.06, 0.082), (0, 0.084)], along((0.02, roof(0.02, 0.18), 0.18), UP), 44)
    y = roof(-0.12, 1.2); lathe('gear', [(0.05, -0.01), (0.048, 0.014), (0.024, 0.02), (0.015, 0.05), (0.0105, 0.06), (0.0105, 0.36), (0.02, 0.365), (0.036, 0.375), (0.036, 0.4), (0.018, 0.405), (0.016, 0.43), (0.036, 0.435), (0.036, 0.455), (0.02, 0.465), (0, 0.466)], along((-0.12, y, 1.2), UP), 26)

def loader():
    """the loader's hatch, open: the machine gun's ring standing round it, the lid up behind, the way down inside"""
    x, z = -0.62, 0.45; C = lambda h=0.0: along((x, h, z), UP)
    lathe('paint', [(0.43, 0.52), (0.415, 0.6), (0.402, 0.625), (0.395, 0.65), (0.378, 0.79), (0.366, 0.802), (0.325, 0.803), (0.315, 0.795), (0.312, 0.69)], C(), 80); lathe('rubber', [(0.352, 0.8), (0.35, 0.812), (0.335, 0.813), (0.331, 0.8)], C(), 64)
    kit.lathe_as('dark', [(0.318, 0.694), (0, 0.694)], C(), (48, 24, 14, 8)[0 if hi() else kit.Q + 1])   # (the dome is one closed shell: the way down is a black disc just over it)
    ring('steel', (x, 0.862, z), UP, 0.43, 0.0165, 96, 12); ring('gear', (x, 0.838, z), UP, 0.43, 0.011, 96, 10)
    for i in range(9):
        a = i / 9 * math.tau + 0.3; p = Vector((x + math.cos(a) * 0.43, 0, z + math.sin(a) * 0.43)); q = Vector((x + math.cos(a) * 0.385, 0.735, z + math.sin(a) * 0.385)); tube('gear', [q, (p.x, 0.75, p.z), (p.x, 0.84, p.z)], 0.012, 0.03, 12); lathe('gear', [(0.024, 0), (0.021, 0.008), (0.012, 0.012)], along(q, (math.cos(a), 0.15, math.sin(a))), 16)
    with frame(at((x, 1.115, z + 0.425), rx(-0.14))):   # the lid: its dished outside to the back, the pad and lock inside
        with stand(): lathe('paint', [(0.0, 0.034), (0.16, 0.031), (0.26, 0.02), (0.3, 0.004), (0.308, -0.01), (0.3, -0.02), (0.28, -0.02), (0.27, -0.012), (0, -0.012)], None, 72)
        lathe('canvas', [(0.236, -0.01), (0.236, -0.026), (0.216, -0.038), (0.11, -0.041), (0, -0.0415)], None, 56, wob=lambda a, r, h: noise.noise(Vector((math.cos(a) * r * 14, math.sin(a) * r * 14, 3))) * 0.004)
        for k in range(8): a = (k + 0.5) / 8 * math.tau; screw((math.cos(a) * 0.257, math.sin(a) * 0.257, -0.014), (0, 0, -1), 0.0065, 'gear')
        bar('gear', [(-0.1, 0.1, -0.04), (-0.1, 0.1, -0.075), (0.1, 0.1, -0.075), (0.1, 0.1, -0.04)], 0.018, 0.01, 0.015, up=(0, 1, 0)); handle((-0.07, 0.12, 0.031), (0.07, 0.12, 0.031), (0, 0, 1), 0.035, 0.0075); lathe('paint', [(0.215, 0.018), (0.21, 0.031), (0.2, 0.034), (0.19, 0.031)], None, 60)
    hinge((x - 0.13, 0.822, z + 0.4), (x + 0.13, 0.822, z + 0.4), UP, 0.025, 5); [bar('paint', [(x + e, 0.826, z + 0.41), (x + e, 0.91, z + 0.455), (x + e, 1.01, z + 0.462)], 0.045, 0.018, 0.05, up=(0, 0, 1)) for e in (-0.075, 0.075)]
    cyl('steel', (x + 0.2, 0.815, z + 0.37), (x + 0.24, 0.97, z + 0.43), 0.012, None, 12)
    # the machine gun's arm, out from the ring to the pivot: the gun itself, the game's own, turns about (-0.62, 1.0, -0.3)
    with frame(at((x, 0, -0.3))):
        lathe('gear', [(0, 0.79), (0.03, 0.792), (0.044, 0.81), (0.046, 0.86), (0.038, 0.87), (0.034, 0.9), (0, 0.901)], along((0, 0, 0), UP), 28); bar('gear', [(0, 0.862, 0.34), (0, 0.85, 0.2), (0, 0.832, 0.09), (0, 0.832, 0)], 0.08, 0.026, 0.06); [prism('gear', [(0.35, 0.825), (0.35, 0.886), (0.28, 0.886), (0.24, 0.846)], 'x', e - 0.006, e + 0.006, 0.002) for e in (-0.047, 0.047)]; bolt((0, 0.872, 0.24), UP, 0.013)

def stow_bin():
    """a bin on the turret's rear (its outside toward -z here)"""
    box('paint', (0, 0, 0.0), (0.43, 0.32, 0.36), 0.022, seg=4); box('paint', (0, 0.164, -0.004), (0.446, 0.024, 0.374), 0.007, seg=3); box('paint', (0, 0.178, 0), (0.32, 0.008, 0.25), 0.0035)
    box('paint', (0, -0.02, -0.18), (0.34, 0.2, 0.012), 0.005, seg=3); hinge((-0.19, 0.166, 0.186), (0.19, 0.166, 0.186), UP, 0.0095, 7)
    for x in (-0.12, 0.12): latch((x, 0.13, -0.182), (0, 0, -1), (0, -1, 0), 1.15)
    for s in (-1, 1): box('paint', (s * 0.216, -0.02, 0), (0.01, 0.19, 0.22), 0.004, seg=3)

def bins():
    P = [dome(math.pi - i * 0.3, 0.33, 0.0)[0] for i in range(3)]
    def M(i): a = math.pi - i * 0.3; p = Vector((P[i].x, 0.345, P[i].z)) + Vector((math.sin(a), 0, -math.cos(a))) * 0.17; return at(p, ry(-a))
    stamp('stow_bin', stow_bin, M(0))
    for s in (-1, 1):
        with side(s):
            stamp('stow_bin', stow_bin, M(1))
            with own(), frame(M(2)): stow_bin()   # (the tank's number on it)
    for s in (-1, 1):
        a = math.pi - s * 0.6; n = Vector((math.sin(a), 0, -math.cos(a))); text('stencil', '307', lay(Vector((s * P[2].x, 0.327, P[2].z)) + n * 0.3575, Vector(UP).cross(n), UP), 0.15)

def stowage():
    """the snorkel tube lashed over the bins, a rolled tarpaulin behind it, a helmet and packs the crew hung there"""
    y, z = 0.665, 1.83; C = along((-1.0, y, z), (1, 0, 0)); r = 0.128
    lathe('olive', [(0, 0.016), (0.09, 0.012), (0.11, 0.0), (r, 0.004), (r, 0.02)] + ([(r, 0.96), (r + 0.007, 0.966), (r + 0.007, 1.034), (r, 1.04)] if hi() else []) + [(r, 1.98), (r, 1.996), (0.11, 2.0), (0.09, 1.988), (0, 1.984)], C, 56)
    for x in (-0.7, 0.7):
        hoop('gear', (x, y, z), (1, 0, 0), r, 0.04, 0.0045, 48); box('gear', (x, y - 0.142, z), (0.06, 0.036, 0.17), 0.006); box('gear', (x, y + 0.02, z + r + 0.012), (0.048, 0.06, 0.02), 0.004); bolt((x, y + 0.055, z + r + 0.012), UP, 0.0095)
    for x in (-0.96, 0.96): handle((x, y + r, z - 0.05), (x, y + r, z + 0.05), UP, 0.034, 0.007)
    soft('tarp', (-0.72, 0.635, 2.09), (0.5, 0.635, 2.09), 0.24, 0.22, 0.92, (0.14, 0.5, 0.86), 0.011, seed=11)
    soft('canvas', (0.6, 0.6, 1.99), (0.93, 0.6, 1.87), 0.24, 0.16, 0.6, (0.5,), 0.012, seed=12)

def turret():
    with joint('turret'):
        turret_shell(); searchlight(); cupola(); sights(); loader(); bins(); stowage()
        for s in (-1, 1):
            with side(s): armour()

# ---- the gun ----------------------------------------------------------------------------------------------------------
def gun():
    with joint('gun'):
        F = along((0, 0, 0), (0, 0, -1))
        loft('paint', [(-0.25, oct8(0.25, -0.215, 0.25, 0.07)), (-0.2, oct8(0.305, -0.235, 0.305, 0.08)), (0.16, oct8(0.31, -0.235, 0.31, 0.08)), (0.25, oct8(0.27, -0.22, 0.27, 0.08))], 0.022, 4)
        for s in (-1, 1): eye((s * 0.17, 0.306, -0.02), UP, (1, 0, 0), 0.034, 0.012)
        lathe('paint', [(0.236, 0.235), (0.236, 0.262), (0.23, 0.272), (0.212, 0.274), (0.206, 0.29)], F, 72); [bolt((math.cos(a) * 0.2235, math.sin(a) * 0.2235, -0.2725), (0, 0, -1), 0.0102) for a in [(i + 0.5) / 14 * math.tau for i in range(14)]]
        # the canvas boot, pleated, drawn in round the barrel
        if hi():
            pr = [(0.21, 0.276)]
            for i in range(61): t = i / 60; pr.append((0.215 - 0.045 * t + 0.0125 * math.cos(t * 5 * math.tau) * (1 - 0.25 * t), 0.284 + 0.326 * t))
            pr.append((0.1, 0.618)); lathe('canvas', pr, F, 80, wob=lambda a, r, h: (noise.noise(Vector((math.cos(a) * 3, math.sin(a) * 3, h * 22))) * 0.0075 + noise.noise(Vector((math.cos(a) * 11, math.sin(a) * 11, h * 9))) * 0.0022) if r > 0.12 else 0)
        else: kit.lathe_as('canvas', [(0.228, 0.262), (0.172, 0.612), (0.1, 0.616)], F, (18, 12, 7)[kit.Q])
        for h, r in ((0.288, 0.224), (0.598, 0.182)): hoop('gear', (0, 0, -h), (0, 0, 1), r, 0.016, 0.004, 64); box('gear', (0, r + 0.008, -h), (0.034, 0.016, 0.02), 0.003)
        # the coaxial machine gun in its port
        x, y = 0.34, 0.06; G = along((x, y, 0), (0, 0, -1)); box('paint', (0.32, y, -0.05), (0.1, 0.15, 0.2), 0.02, seg=3)
        lathe('paint', [(0.056, 0.13), (0.056, 0.17), (0.046, 0.178), (0.032, 0.18), (0.028, 0.16)], G, 32); lathe('gear', [(0.029, 0.15), (0.027, 0.19), (0.0185, 0.196), (0.0185, 0.4), (0.024, 0.406), (0.024, 0.47), (0.02, 0.476)] + ([(0.011, 0.476), (0.011, 0.4), (0, 0.4)] if hi() else [(0, 0.476)]), G, 26)
        for i in range(6): t = i / 6 * math.tau; box('dark', (x + math.cos(t) * 0.0235, y + math.sin(t) * 0.0235, -0.438), (0.004, 0.006, 0.034), 0.001, rz(t))
    with joint('barrel'):
        F = along((0, 0, 0), (0, 0, -1)); r = lambda h: 0.115 - 0.035 * (h - 0.1) / 4.6; q = lambda h: 0.125 - 0.007 * (h - 0.7) / 3.8
        if kit.Q == 2: return kit.lathe_as('paint', [(0.13, 0.2), (0.124, 2.95), (0.15, 3.0), (0.15, 3.75), (0.12, 3.8), (0.118, 4.5), (0.1, 4.55), (0.098, 4.8), (0, 4.79)], F, 8)
        # the tube, under a thermal sleeve of rolled sheet in four lengths with a clamp at each joint
        lathe('paint', [(r(0.2), 0.2), (r(0.74), 0.74)], F, 64); [lathe('paint', [(r(u), u), (r(w), w)], F, 64) for u, w in ((2.86, 2.985), (3.765, 3.89), (4.46, 4.66))]
        for a, b in ((0.72, 1.625), (1.675, 2.875), (3.875, 4.475)):
            lathe('paint', [(r(a) - 0.004, a), (q(a), a + 0.004), (q(b), b - 0.004), (r(b) - 0.004, b)], F, 64); box('paint', (0, -q((a + b) / 2) - 0.001, -(a + b) / 2), (0.034, 0.007, b - a - 0.02), 0.002)
            for h in [a + (b - a) * (i + 1) / (3 if b - a > 0.8 else 2) for i in range(2 if b - a > 0.8 else 1)]: lathe('paint', [(q(h) - 0.003, h - 0.014), (q(h) + 0.0035, h - 0.006), (q(h) + 0.0035, h + 0.006), (q(h) - 0.003, h + 0.014)], F, 56)   # pressed beads
        for h in (0.7, 1.65, 2.9, 3.85, 4.5):
            c = q(h) + 0.009; lathe('gear', [(c - 0.028, h - 0.027), (c, h - 0.025), (c, h + 0.025), (c - 0.012, h + 0.027), (c - 0.014, h + 0.012), (r(h) - 0.003, h + 0.01)] if h in (2.9, 4.5) else [(c - 0.028, h - 0.027), (c, h - 0.025), (c, h + 0.025), (c - 0.028, h + 0.027)], F, 64); box('gear', (0, c + 0.01, -h), (0.024, 0.026, 0.044), 0.003); [cyl('steel', (-0.023, c + 0.012, -h + e), (0.023, c + 0.012, -h + e), 0.005, None, 10) for e in (-0.012, 0.012)]
        # the fume extractor
        lathe('paint', [(0.11, 2.965), (0.128, 2.97), (0.143, 2.99), (0.1495, 3.02), (0.1505, 3.375), (0.1495, 3.73), (0.143, 3.76), (0.128, 3.78), (0.108, 3.785)], F, 72); [lathe('gear', [(0.136, h - 0.013), (0.1545, h - 0.011), (0.1545, h + 0.011), (0.136, h + 0.013)], F, 72) for h in (3.08, 3.67)]; [bolt((0, 0.1505, -h), UP, 0.0115) for h in (3.25, 3.5)]
        # the muzzle: a plain swell, the bore
        lathe('paint', [(0.082, 4.6), (0.092, 4.615), (0.1, 4.63), (0.1, 4.77), (0.095, 4.794), (0.087, 4.8), (0.066, 4.8), (0.06, 4.79), (0.0585, 4.76)], F, 72); lathe('steel', [(0.0585, 4.762), (0.0585, 4.3)], F, 56); lathe('dark', [(0.0586, 4.31), (0, 4.31)], F, 32)
        lathe('gear', [(0.099, 4.655), (0.1035, 4.658), (0.1035, 4.68), (0.099, 4.683)], F, 56)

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
