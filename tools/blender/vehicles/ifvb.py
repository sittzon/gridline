"""The Kessar IFV at full detail: the original the game's team 1 infantry fighting vehicle is baked from (docs/finish-plan.md
2e), as ifv.py is the Vael's. The design is build_apc_b's in build_models.py: a low wedge with a long ribbed glacis and a step
up to the roof, the troops' roof sloping down behind it to four hatches and two bulged doors, one long scalloped side guard,
and a round cast turret with the missile on a rail over it. The turret's ring, the gun's pivot and muzzle, the wheels and the
track's path are the IFV-6's. The running gear is made once, true size, its axle along x and its outer face toward +x."""
import math, sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *
import kit, ifv, tankb
from ifv import on, turn, ringweld, louvres, clamp, periscope, aerial, UP
from tankb import lay, oct8, band, hoop

TURRET, GUN = ifv.TURRET, ifv.GUN
JOINTS = {'hull': (0, 0, 0), 'turret': TURRET, 'gun': GUN, 'barrel': GUN}
WHEELS, IDLER, SPROCKET, PATH = ifv.WHEELS, ifv.IDLER, ifv.SPROCKET, ifv.PATH
WHEEL_D, IDLER_D, TRACK_X, CAMO = 0.62, 0.54, 1.35, 'kessar'
WHIPS = [(-0.25, 0.41, 0.86)]   # the aerial's foot, in the turret's space
LEFT = Matrix.Diagonal((-1, 1, 1, 1))   # what's on the left alone, written as if it were on the right

# ---- running gear ---------------------------------------------------------------------------------------------------
def link():
    """one single-pin cast track link, 0.158 m of track along z, 0.5 wide, the ground side -y"""
    if not hi():
        with stand():
            if kit.Q == 2: return box('track', (0, -0.005, 0), (0.5, 0.06, 0.158))
            box('track', (0, 0.0015, 0), (0.5, 0.033, 0.128)); box('track', (0, 0.0, 0.079), (0.4, 0.034, 0.034))
            prism('track', [(-0.017, -0.014), (-0.011, -0.037), (0.011, -0.037), (0.017, -0.014)], 'x', -0.235, 0.235)
            box('track', (0, 0.058, 0), (0.046, 0.09, 0.09), fn=lambda x, y, z: (x, y, z * (1 - 0.62 * (y + 0.5))))
        return
    win = [[(s * 0.13 - 0.03, -0.026), (s * 0.13 + 0.03, -0.026), (s * 0.13 + 0.03, 0.026), (s * 0.13 - 0.03, 0.026)] for s in (-1, 1)]
    prism('track', [(-0.24, -0.056), (0.24, -0.056), (0.25, -0.045), (0.25, 0.045), (0.24, 0.056), (-0.24, 0.056), (-0.25, 0.045), (-0.25, -0.045)], 'y', -0.0125, 0.0125, 0.0045, 2, win)
    for k in range(5):   # its knuckles, the next link's between them, one pin through both
        x, z = -0.2 + 0.1 * k, (-0.079 if k % 2 == 0 else 0.079); e = -1 if z < 0 else 1
        cyl('track', (x - 0.046, 0, z), (x + 0.046, 0, z), 0.0198, None, 18, 0.0035); box('track', (x, 0, z - e * 0.022), (0.084, 0.026, 0.036), 0.005)
    cyl('steel', (-0.252, 0, -0.079), (0.252, 0, -0.079), 0.0102, None, 14, 0.002)
    for s in (-1, 1):
        lathe('steel', [(0.0165, 0), (0.0165, 0.006), (0.0125, 0.009), (0, 0.009)], along((s * 0.244, 0, -0.079), (s, 0, 0)), 14)
        for x, w in ((0.074, 0.044), (0.193, 0.05)): box('steel', (s * x, 0.013, 0), (w, 0.008, 0.092), 0.003)   # the wheels' path, worn bright
        box('track', (s * 0.235, 0.0125, 0), (0.024, 0.012, 0.096), 0.004)
        for x in (0.036, 0.2): box('track', (s * x, -0.0165, 0), (0.026, 0.024, 0.094), 0.005)
    prism('track', [(-0.017, -0.01), (-0.0105, -0.034), (-0.007, -0.037), (0.007, -0.037), (0.0105, -0.034), (0.017, -0.01)], 'x', -0.24, 0.24, 0.003)   # the grouser
    prism('track', [(-0.05, 0.0), (0.05, 0.0), (0.046, 0.026), (0.026, 0.094), (0.012, 0.104), (-0.012, 0.104), (-0.026, 0.094), (-0.046, 0.026)], 'x', -0.023, 0.023, 0.008, 3)   # the guide horn

def wheel():
    """a road wheel: the tank's spoked one, smaller; 0.62 m across, 0.45 wide"""
    with frame(Matrix.Diagonal((0.9, 0.795, 0.795, 1))): tankb.wheel()

def sprocket():
    """the drive sprocket: two toothed rings with holes between their bolts, on a waisted drum; 0.61 m across the tips"""
    N = 13; M = ry(math.pi / 2)
    if not hi(): return ifv.sprocket()
    for s in (-1, 1):
        P = []
        for i in range(N):
            a = i / N * math.tau
            for da, r in ((-0.5, 0.246), (-0.33, 0.25), (-0.2, 0.272), (-0.1, 0.301), (-0.055, 0.306), (0.055, 0.306), (0.1, 0.301), (0.2, 0.272), (0.33, 0.25)): P.append((math.sin(a + da / N * math.tau) * r, math.cos(a + da / N * math.tau) * r))
        prism('steel', P, 'x', s * 0.13 - 0.02, s * 0.13 + 0.02, 0.005, 2, [turn(48, 0.176)])
        for c, d in turn(12, 0.212, 0.13): bolt((s * 0.13 + 0.0205, d, c), (1, 0, 0), 0.013, 'gear')
    lathe('paint', [(0, -0.172), (0.176, -0.172), (0.19, -0.163), (0.19, -0.11), (0.165, -0.1), (0.148, -0.07), (0.148, 0.07), (0.165, 0.1), (0.19, 0.11), (0.19, 0.155), (0.18, 0.164), (0.166, 0.158), (0.146, 0.146), (0.13, 0.15), (0.124, 0.17), (0.12, 0.204), (0.108, 0.216), (0.05, 0.222), (0.045, 0.232), (0, 0.234)], M, 64)
    with frame(M):
        for i in range(8):   # ribs over the hub, a bolt between each two
            with frame(rz(i / 8 * math.tau)): prism('paint', [(0.052, 0.214), (0.052, 0.232), (0.066, 0.232), (0.118, 0.212), (0.122, 0.196)], 'y', -0.006, 0.006, 0.003)
            c, s = turn(8, 0.088, math.pi / 8)[i]; bolt((c, s, 0.2185), (0, 0, 1), 0.0088, 'gear')
        for i in range(8): box('paint', (math.cos(i / 8 * math.tau) * 0.155, math.sin(i / 8 * math.tau) * 0.155, 0), (0.026, 0.013, 0.19), 0.004, rz(i / 8 * math.tau))

# ---- the hull ---------------------------------------------------------------------------------------------------------
SLOPE = 0.65 / 1.4; GL = on((0, 1.62, -1.55), (0, 1, -SLOPE)); K_ = math.hypot(1, SLOPE)   # the glacis: its frame starts at the foot of the step
FALL = 0.2 / 1.5; RR = on((0, 1.75, 1.4), (0, 1, FALL)); F_ = math.hypot(1, FALL)   # the roof's fall behind the ring, over the troops
def gz(z): return (z + 1.55) * K_   # the hull's z along the glacis
def gy(z): return 1.62 + (z + 1.55) * SLOPE   # the glacis' height there
def rz_(z): return (z - 1.4) * F_
def top(z): return 1.75 if z < 1.4 else 1.75 - (z - 1.4) * FALL

def hull_shell():
    def poly(yb, yt, inset=0.0, ch=0.04):
        ys = min(max(1.04, yb + 0.01), yt - 0.02); a, b = 1.0 - inset, 1.6 - inset
        return [(-a, yb), (a, yb), (a, ys), (b, ys), (b, yt - ch), (b - 2 * ch, yt), (-b + 2 * ch, yt), (-b, yt - ch), (-b, ys), (-a, ys)]
    loft('paint', [(-3.05, poly(0.8, 0.92, 0.16, 0.02)), (-2.95, poly(0.52, 0.97, 0, 0.012)), (-1.55, poly(0.42, 1.62)), (-1.47, poly(0.42, 1.75)), (1.4, poly(0.42, 1.75)), (2.9, poly(0.44, 1.55)), (3.0, poly(0.5, 1.5, 0.02))], 0.012, 3)
    # welds: along the step's foot and head, the nose, the glacis's edges, the roof's break, the belly's corners
    weld([(-1.5, 1.622, -1.553), (1.5, 1.622, -1.553)], 0.0095); weld([(-1.5, 1.753, -1.466), (1.5, 1.753, -1.466)], 0.008); weld([(-0.82, 0.8, -3.052), (0.82, 0.8, -3.052)], 0.009); weld([(-1.4, 0.922, -3.046), (1.4, 0.922, -3.046)], 0.008); weld([(-1.5, 1.752, 1.4), (1.5, 1.752, 1.4)], 0.008)
    for s in (-1, 1):
        weld([(s * 1.002, 1.038, -2.85), (s * 1.002, 1.038, 2.9)], 0.01); weld([(s * 1.602, 1.711, -1.44), (s * 1.602, 1.711, 1.39), (s * 1.602, 1.513, 2.87)], 0.0075); weld([(s * 1.602, 0.965, -2.9), (s * 1.602, 1.578, -1.56)], 0.0075); weld([(s * 1.002, 0.54, -2.95), (s * 0.845, 0.81, -3.045)], 0.008)
    for z in (-1.5, 0.3, 1.9):   # the belly's round access covers
        lathe('paint', [(0.2, -0.004), (0.2, 0.01), (0.19, 0.016), (0, 0.016)], along((0, 0.42, z), (0, -1, 0)), 36); [bolt((c, 0.404, z + s), (0, -1, 0), 0.011) for c, s in turn(8, 0.172)]

RIBS = [-2.45 + i * 0.11 for i in range(8)]; DRIVER = (-0.62, -1.84)
def glacis():
    with frame(GL):
        # the washboard: ribs right across, ending short of the lamps and of the driver
        for i, z in enumerate(RIBS):
            a = -0.76 if i < 2 else -0.17
            with stand(1): prism('paint', [(-0.024, 0.0), (0.024, 0.0), (0.017, 0.036), (0.01, 0.041), (-0.01, 0.041), (-0.017, 0.036)], 'x', a, 0.96, 0.004, M=at((0, 0, gz(z))))
            for e in (-1, 1): weld([(a + 0.01, 0.002, gz(z) + e * 0.026), (0.95, 0.002, gz(z) + e * 0.026)], 0.0065)
        # the trim vane folded over the lower glacis: a board with pressed swages, its hinges ahead, stays and catches behind
        z = gz(-2.75)
        with stand(): box('paint', (0, 0.05, z), (2.04, 0.02, 0.3), 0.006)
        for k in range(5): box('paint', (-0.8 + k * 0.4, 0.063, z + 0.01), (0.3, 0.012, 0.2), 0.006, seg=3)
        sweep('paint', [(-1.02, 0.05, z - 0.15), (1.02, 0.05, z - 0.15), (1.02, 0.05, z + 0.15), (-1.02, 0.05, z + 0.15)], circ(0.0115, 10), True)
        for x in (-0.8, 0.0, 0.8): hinge((x - 0.1, 0.034, z - 0.168), (x + 0.1, 0.034, z - 0.168), UP, 0.018, 5, 'gear'); box('gear', (x, 0.014, z - 0.165), (0.22, 0.028, 0.05), 0.004); [bolt((x + e, 0.028, z - 0.178), UP, 0.0075) for e in (-0.085, 0.085)]
        for s in (-1, 1): latch((s * 0.4, 0.061, z + 0.14), UP, (0, 0, 1), 1.1); bar('gear', [(s * 1.08, 0.01, z - 0.14), (s * 1.08, 0.022, z + 0.16)], 0.024, 0.008); bolt((s * 1.08, 0.02, z - 0.12), UP, 0.0095); eye((s * 1.1, 0.0, gz(-2.52)), UP, (1, 0, 0), 0.038, 0.0125)
        driver()
        # the infra-red searchlight in its square box, on the left
        with frame(at((-1.3, 0.0, gz(-2.02)))):
            box('paint', (0, 0.105, 0), (0.23, 0.165, 0.2), 0.022, seg=4); prism('gear', [(-0.07, 0), (0.07, 0), (0.05, 0.03), (-0.05, 0.03)], 'x', -0.05, 0.05, 0.004); [bolt((s * 0.07, 0.004, 0.02), UP, 0.0095) for s in (-1, 1)]
            box('gear', (0, 0.105, -0.103), (0.205, 0.14, 0.012), 0.008, seg=3)
            with stand(): box('lamp', (0, 0.105, -0.11), (0.172, 0.108, 0.006), 0.002)
            for a in (-0.092, 0.092): [screw((a, 0.105 + b, -0.109), (0, 0, -1), 0.0048, 'gear') for b in (-0.058, 0.058)]
            [box('paint', (0, 0.19, -0.06 + i * 0.03), (0.17, 0.01, 0.009), 0.003) for i in range(5)]
            tube('rubber', [(0.06, 0.09, 0.1), (0.07, 0.085, 0.15), (0.1, 0.012, 0.19), (0.1, 0.012, 0.36)], 0.0085, 0.04, 10)
        # the headlamps, and the tube guard over them
        for x, r in ((-1.15, 0.077), (-0.94, 0.066)):
            with frame(at((x, 0.105, gz(-2.44)), rx(0.434))):   # (level, though the plate leans)
                F = along((0, 0, 0), (0, 0, -1))
                with stand(): lathe('paint', [(0, -0.115), (r * 0.45, -0.112), (r * 0.8, -0.088), (r * 0.98, -0.045), (r, 0.03), (r * 0.94, 0.036)], F, 40)
                lathe('gear', [(r * 1.06, 0.02), (r * 1.06, 0.037), (r * 0.98, 0.044), (r * 0.88, 0.044), (r * 0.85, 0.037)], F, 40)
                if kit.Q == 1: kit.lathe_as('lamp', [(r * 0.98, 0.03), (0, 0.045)], F, 7)
                else:
                    with stand(): lathe('lamp', [(r * 0.87, 0.035), (r * 0.6, 0.044), (r * 0.3, 0.049), (0, 0.0505)], F, 36)
                for c, s in turn(4, r * 0.97, 0.78): screw((c, s, -0.0435), (0, 0, -1), 0.0045, 'gear')
            prism('paint', [(-0.05, 0), (0.06, 0), (0.045, 0.06), (-0.03, 0.06)], 'x', x - 0.028, x + 0.028, 0.005, M=at((0, 0, gz(-2.44)))); [bolt((x + e, 0.004, gz(-2.42)), UP, 0.0085) for e in (-0.048, 0.048)]
        z0, z1 = gz(-2.35), gz(-2.53); tube('gear', [(-1.27, 0, z0), (-1.27, 0.21, z1 + 0.03), (-1.27, 0.2, z1 - 0.02), (-0.83, 0.2, z1 - 0.02), (-0.83, 0.21, z1 + 0.03), (-0.83, 0, z0)], 0.0125, 0.05, 14); tube('gear', [(-1.045, 0.2, z1 - 0.02), (-1.045, 0.1, z1 - 0.03), (-1.045, 0.0, z1 + 0.0)], 0.009, 0.04, 10)
        for x in (-1.27, -0.83): lathe('gear', [(0.027, 0), (0.025, 0.007), (0.015, 0.012)], along((x, 0, z0), UP), 18)
        # the snorkel's tube, folded along the right in two saddles
        C = along((1.2, 0.09, gz(-2.15) - 0.8), (0, 0, 1)); L = 1.4
        lathe('olive', [(0, 0.012), (0.05, 0.01), (0.06, 0.0), (0.072, 0.003), (0.072, 0.024), (0.068, 0.028)] + ([(0.068, 0.66), (0.0735, 0.664), (0.0735, 0.7), (0.068, 0.704)] if hi() else []) + [(0.068, L - 0.028), (0.072, L - 0.024), (0.072, L - 0.003), (0.06, L), (0.05, L - 0.01), (0, L - 0.012)], C, 48)
        for dz in (-0.55, 0.36):
            z = gz(-2.15) + dz; prism('gear', [(1.1, 0), (1.3, 0), (1.29, 0.05), (1.255, 0.045), (1.2, 0.022), (1.145, 0.045), (1.11, 0.05)], 'z', z - 0.022, z + 0.022, 0.004); hoop('gear', (1.2, 0.09, z), (0, 0, 1), 0.0685, 0.034, 0.004, 40); box('gear', (1.2, 0.166, z), (0.05, 0.018, 0.028), 0.004); [bolt((1.2 + e, 0.004, z), UP, 0.009) for e in (-0.115, 0.115)]
        # the tow rope up the right edge, its eye over a peg
        P = [(1.42, 0.03, gz(-2.75)), (1.425, 0.03, gz(-2.3)), (1.42, 0.03, gz(-1.85)), (1.37, 0.03, gz(-1.7))]; rope('steel', P, 0.0165, 0.16)
        p = Vector(P[0]); cyl('steel', p + Vector((0, 0, 0.09)), p - Vector((0, 0, 0.02)), 0.025, None, 18, 0.005); ring('gear', p - Vector((0, -0.004, 0.07)), UP, 0.047, 0.0135, 32, 10); lathe('gear', [(0.03, 0), (0.03, 0.05), (0.036, 0.055), (0.03, 0.066), (0, 0.068)], along((p.x, 0, p.z - 0.075), UP), 22)
        for z in (-2.5, -2.05): clamp(1.42, gz(z), 0.044, 0.054)
        # a crowbar and a shovel on the left edge, behind the searchlight
        tube('steel', [(-1.46, 0.024, gz(-2.75)), (-1.46, 0.024, gz(-1.72))], 0.0125, n=10); [clamp(-1.46, gz(z), 0.034, 0.042) for z in (-2.62, -1.85)]
        for q in ([(-0.14, gz(-1.62)), (-0.14, gz(-1.575)), (0.95, gz(-1.575)), (0.95, gz(-1.62))], [(-1.2, gz(-1.72)), (-1.2, gz(-1.58)), (-0.97, gz(-1.58)), (-0.97, gz(-1.72))]): prism('grip', q, 'y', -0.002, 0.004, 0.0015)

def driver():
    """the hatch on the left of the glacis, three periscopes ahead of it"""
    with frame(at((DRIVER[0], 0, gz(DRIVER[1])))):
        lathe('paint', [(0.335, -0.004), (0.33, 0.016), (0.316, 0.028), (0.302, 0.03)], along((0, 0, 0), UP), 60); lathe('rubber', [(0.304, 0.026), (0.297, 0.042), (0.284, 0.044)], along((0, 0, 0), UP), 56); ringweld((0, 0.003, 0), 0.338)
        lathe('paint', [(0.297, 0.038), (0.297, 0.058), (0.285, 0.074), (0.25, 0.085), (0.15, 0.092), (0, 0.094)], along((0, 0, 0), UP), 60)
        for i in range(3): prism('paint', [(0.07, 0.0), (0.24, -0.008), (0.22, 0.01), (0.09, 0.015)], 'x', -0.011, 0.011, 0.004, M=at((0, 0.09, 0)) @ ry(i / 3 * math.tau + 0.3))
        lathe('paint', [(0.052, 0.09), (0.049, 0.103), (0, 0.105)], along((0, 0, 0), UP), 28); handle((-0.09, 0.088, 0.16), (0.09, 0.088, 0.16), UP, 0.04, 0.0078)
        with frame(at((-0.29, 0, 0.2))): lathe('paint', [(0.05, 0), (0.05, 0.072), (0.041, 0.085), (0, 0.087)], along((0, 0, 0), UP), 28); bolt((0, 0.087, 0), UP, 0.015); bar('paint', [(0, 0.068, 0), (0.09, 0.092, -0.06), (0.17, 0.094, -0.11)], 0.06, 0.018, 0.03)
        for i in range(3):
            a = (i - 1) * 0.4
            with frame(at((math.sin(a) * 0.43, 0, -math.cos(a) * 0.4), ry(-a))): periscope(0.16, 0.115, 0.12)

def fronts():   # what's alike on both sides of the bow
    # the mudguard, bent down over the track, its rolled edges and flap; the marker lamp on it
    o = [(-2.9, 1.004), (-3.02, 0.994), (-3.12, 0.962), (-3.19, 0.905)]; i = [(z + 0.004, y - 0.012) for z, y in o]
    with stand(): prism('paint', o + i[::-1], 'x', 1.09, 1.64, 0.002)
    for x in (1.095, 1.635): sweep('paint', [(x, y - 0.004, z) for z, y in o], circ(0.0085, 10))
    [bolt((x, 1.004, -2.925), UP, 0.0095) for x in (1.16, 1.3, 1.44, 1.58)]; box('paint', (1.27, 0.99, -3.07), (0.05, 0.012, 0.12), 0.004, rx(0.3))
    with frame(at((1.365, 0.9, -3.19), rx(0.16))):
        with stand(1): prism('rubber', [(-0.27, 0.02), (0.27, 0.02), (0.27, -0.18), (0.23, -0.22), (-0.23, -0.22), (-0.27, -0.18)], 'z', -0.0075, 0.0075, 0.003)
        box('gear', (0, 0.0, -0.011), (0.53, 0.032, 0.006), 0.002); [bolt((x, 0.0, -0.0145), (0, 0, -1), 0.0078) for x in (-0.22, -0.11, 0, 0.11, 0.22)]; [box('rubber', (0, y, -0.0085), (0.42, 0.011, 0.004), 0.0015) for y in (-0.08, -0.125)]
    F = along((1.45, 1.045, -3.0), (0, 0, -1)); prism('gear', [(-3.02, 0.985), (-2.95, 0.985), (-2.96, 1.03), (-3.0, 1.03)], 'x', 1.425, 1.475, 0.004)
    with stand(): lathe('gear', [(0, -0.04), (0.03, -0.036), (0.042, -0.02), (0.042, 0.012), (0.036, 0.018)], F, 28); lathe('lamp', [(0.037, 0.014), (0.024, 0.024), (0, 0.028)], F, 26)
    with frame(at((-0.2, 0.03, 0.302))): tankb.hook(0.8, -3.352, -1)

def guard():
    """the long side guard: one pressed plate from bow to stern, its rubber edge scalloped between the wheels"""
    P = [(-2.95, 1.1), (-2.75, 0.8)]
    for i in range(6):
        z = -2.1 + i * 0.84; P += [(z - 0.12, 0.72), (z + 0.12, 0.72)]
        if i < 5: P.append((z + 0.42, 0.79))
    P += [(2.75, 0.8), (2.95, 1.1)]; low = P[1:-1]
    with stand(): prism('paint', P, 'x', 1.622, 1.64, 0.004)
    with stand(1): prism('rubber', [(z, y - 0.075) for z, y in low] + [(z, y + 0.022) for z, y in low[::-1]], 'x', 1.639, 1.652, 0.003)
    if hi():   # the strip that clamps the rubber, following the edge
        for a, b in zip(low, low[1:]):
            A, C = Vector((1.6545, a[1] + 0.004, a[0])), Vector((1.6545, b[1] + 0.004, b[0])); bar('paint', [A, C], 0.006, 0.03, up=(0, 1, 0)); [bolt(A.lerp(C, t), (1, 0, 0), 0.0075) for t in ((0.5,) if (C - A).length < 0.26 else (0.25, 0.75))]
    for i in range(5):   # stiffeners between the wheels, their feet under the rail
        z = -1.68 + i * 0.84; prism('paint', [(z - 0.035, 0.845), (z + 0.035, 0.845), (z + 0.026, 1.075), (z - 0.026, 1.075)], 'x', 1.638, 1.662, 0.007, 3); [bolt((1.6615, y, z), (1, 0, 0), 0.0095) for y in (0.88, 1.045)]
    for i in range(6):   # pressed panels over the wheels
        z = -2.1 + i * 0.84; prism('paint', [(z - 0.26, 0.86), (z + 0.26, 0.86), (z + 0.26, 1.03), (z - 0.26, 1.03)], 'x', 1.636, 1.6475, 0.006, 3)
        if i in (1, 4): box('dark', (1.6485, 0.93, z), (0.004, 0.06, 0.2), 0.001); tube('paint', [(1.647, 0.965, z - 0.1), (1.647, 0.965, z + 0.1), (1.647, 0.895, z + 0.1), (1.647, 0.895, z - 0.1)], 0.0085, 0.03, 10, True)   # a foot hole
    box('paint', (1.632, 1.108, 0.0), (0.07, 0.028, 5.9), 0.006)   # the rail it hangs on
    for i in range(14): bolt((1.668, 1.108, -2.8 + i * 0.431), (1, 0, 0), 0.0095)
    for z in (-0.98, 0.98): weld([(1.6415, 0.75, z), (1.6415, 1.09, z)], 0.007)   # where its three lengths meet

def sides_():
    """the hull's side over the guard: four ball firing ports with their covers, a periscope over each"""
    for z in (-0.25, 0.55, 1.35, 2.15):
        F = along((1.598, 1.38, z), (1, 0, 0)); lathe('paint', [(0.106, 0), (0.106, 0.018), (0.098, 0.026), (0.078, 0.028), (0.068, 0.024), (0.06, 0.01)], F, 44); lathe('gear', [(0.064, 0.006), (0.058, 0.032), (0.042, 0.05), (0.022, 0.058), (0, 0.059)], F, 32); lathe('dark', [(0.014, 0.0585), (0, 0.0595)], F, 14)
        for c, s in turn(5, 0.0905, 0.9): bolt((1.6245, 1.38 + c, z + s), (1, 0, 0), 0.0066)
        with frame(at((1.602, 1.505, z + 0.07), rx(-0.62))):   # the cover, swung up beside it on its pivot
            prism('paint', [(0.0, 0.028), (-0.026, 0.01), (-0.066, -0.04), (-0.066, -0.1), (-0.03, -0.128), (0.03, -0.128), (0.066, -0.1), (0.066, -0.04), (0.026, 0.01)], 'x', 0.002, 0.016, 0.004, M=at((0, 0.0, 0)) @ rx(math.pi * 0.78)); bolt((0.017, 0, 0), (1, 0, 0), 0.0105)
        with frame(at((1.46, top(z) - 0.004, z), ry(-math.pi / 2))): periscope(0.17, 0.085, 0.12)
    for z in (0.15, 0.95, 1.75, 2.6): tube('paint', [(1.602, 1.5, z - 0.055), (1.634, 1.487, z - 0.055), (1.634, 1.487, z + 0.055), (1.602, 1.5, z + 0.055)] if z < 2.5 else [(1.6, 1.42, z - 0.055), (1.632, 1.407, z - 0.055), (1.632, 1.407, z + 0.055), (1.6, 1.42, z + 0.055)], 0.0058, 0.015, 8)   # lashing loops
    for z in (-1.32, 0.95): eye((1.38, 1.75, z), UP, (1, 0, 0), 0.04, 0.0135)
    tube('gear', [(1.6, 1.2, 2.72), (1.655, 1.2, 2.72), (1.655, 1.2, 2.92), (1.6, 1.2, 2.92)], 0.0105, 0.03, 12); tube('gear', [(1.6, 1.42, 2.84), (1.645, 1.42, 2.84), (1.645, 1.2 + 0.42, 2.84)][:2] + [(1.645, 1.3, 2.84), (1.6, 1.3, 2.84)], 0.0085, 0.02, 10)   # a rung and a grab to climb by

def exhaust():
    """on the left alone: the exhaust's slot, a frame of leaning slats with a soot-black way out"""
    x = 1.6; y, z = 1.42, -1.2
    box('paint', (x + 0.008, y, z), (0.04, 0.26, 0.6), 0.008, seg=3); box('dark', (x + 0.0285, y, z), (0.004, 0.16, 0.49), 0.0)
    for dy in (-0.092, 0.092): box('paint', (x + 0.04, y + dy, z), (0.03, 0.022, 0.53), 0.005)
    for dz in (-0.255, 0.255): box('paint', (x + 0.04, y, z + dz), (0.03, 0.2, 0.022), 0.005)
    for i in range(4): box('gear', (x + 0.043, y - 0.057 + i * 0.038, z), (0.034, 0.006, 0.49), 0.002, rz(-0.55))
    box('gear', (x + 0.05, y, z), (0.012, 0.17, 0.014), 0.003); [bolt((x + 0.0285, y + a, z + b), (1, 0, 0), 0.0092) for a in (-0.115, 0.115) for b in (-0.27, -0.09, 0.09, 0.27)]
    prism('paint', [(1.6, 1.565), (1.675, 1.54), (1.675, 1.53), (1.6, 1.553)], 'z', z - 0.32, z + 0.32, 0.002)   # a lip that keeps it off the crew

def links():
    """on the right alone: three spare track links pinned to the hull's side"""
    for i in range(3):
        with frame(at((1.622, 1.4, -1.36 + i * 0.16)) @ rz(-math.pi / 2) @ Matrix.Diagonal((0.86, 1, 0.98, 1))): link()
    for y in (1.225, 1.575): box('gear', (1.612, y, -1.2), (0.03, 0.03, 0.56), 0.005); [bolt((1.628, y, -1.2 + e), (1, 0, 0), 0.0105) for e in (-0.255, 0.255)]

def roof():
    C = along((0, 1.75, -0.7), UP); lathe('paint', [(0.86, -0.01), (0.86, 0.012), (0.83, 0.03), (0.79, 0.032)] + ([] if hi() else [(0.778, 0.026), (0.774, -0.004)]), C, 100); lathe('rubber', [(0.795, 0.018), (0.788, 0.038), (0.765, 0.044), (0.735, 0.04)], C, 100); [bolt((c, 1.766, -0.7 + s), (c * 0.4, 0.8, s * 0.4), 0.0105) for c, s in turn(20, 0.845)]
    # the squad leader's hatch behind the turret on the left, a periscope ahead of it and an infra-red lamp's socket
    x, z = -0.72, 0.55; H = along((x, 1.75, z), UP); lathe('paint', [(0.3, -0.004), (0.295, 0.014), (0.28, 0.024), (0.27, 0.026)], H, 60); lathe('rubber', [(0.272, 0.022), (0.266, 0.038), (0.252, 0.04)], H, 52); lathe('paint', [(0.262, 0.034), (0.262, 0.054), (0.25, 0.068), (0.21, 0.077), (0, 0.082)], H, 60); ringweld((x, 1.753, z), 0.303)
    for i in range(3): prism('paint', [(0.06, 0.0), (0.205, -0.004), (0.19, 0.012), (0.075, 0.015)], 'x', -0.011, 0.011, 0.004, M=at((x, 1.828, z)) @ ry(i / 3 * math.tau))
    handle((x - 0.08, 1.826, z - 0.13), (x + 0.08, 1.826, z - 0.13), UP, 0.038, 0.0078); hinge((x - 0.11, 1.785, z + 0.29), (x + 0.11, 1.785, z + 0.29), UP, 0.02, 5); [bar('paint', [(x + e, 1.79, z + 0.29), (x + e, 1.822, z + 0.2), (x + e, 1.832, z + 0.1)], 0.042, 0.015, 0.035) for e in (-0.055, 0.055)]
    with frame(at((x, 1.75, z - 0.38))): periscope(0.18, 0.1, 0.12)
    # over the engine, ahead of the ring on the right: its grille; the fuel's cap and a bolted cover on the left
    with frame(at((0, 1.75, 0))): louvres(1.06, 1.42, -1.16, -0.52, 9)
    lathe('paint', [(0.085, -0.004), (0.085, 0.014), (0.077, 0.02), (0.066, 0.02)], along((-1.24, 1.75, -1.18), UP), 36); lathe('gear', [(0.066, 0.01), (0.066, 0.03), (0.057, 0.039), (0, 0.042)], along((-1.24, 1.75, -1.18), UP), 32); box('gear', (-1.24, 1.796, -1.18), (0.098, 0.016, 0.015), 0.004)
    box('paint', (-1.24, 1.756, -0.74), (0.32, 0.014, 0.52), 0.005); [bolt((-1.24 + a, 1.763, -0.74 + b), UP, 0.0095) for a in (-0.13, 0.13) for b in (-0.22, 0, 0.22)]
    # the fan's mushroom cap; an aerial's foot
    lathe('paint', [(0.085, -0.01), (0.08, 0.05), (0.112, 0.056), (0.118, 0.066), (0.105, 0.088), (0.055, 0.1), (0, 0.102)], along((1.0, 1.75, -1.34), UP), 44); aerial(1.1, 1.75, 0.9)
    # what the squad has tied down: a tarpaulin on the left, a net on the right
    soft('tarp', (-1.24, 1.862, 0.06), (-1.24, 1.862, 1.24), 0.25, 0.21, 0.92, (0.16, 0.5, 0.84), 0.011, seed=21); soft('net', (1.13, 1.835, 1.24), (1.13, 1.695, 2.52), 0.25, 0.21, 0.92, (0.2, 0.55, 0.86), 0.022, seed=22)
    for q in ([(0.0, 0.32), (0.0, 1.3), (0.86, 1.3), (0.86, 0.32)], [(-0.95, 1.0), (-0.95, 1.32), (-0.08, 1.32), (-0.08, 1.0)]): prism('grip', q, 'y', 1.748, 1.7545, 0.0015)

def troop_roof():   # two of the four hatches, and what's round them, on the sloping roof
    with frame(RR):
        for z in (1.85, 2.55):
            with frame(at((0.48, 0, rz_(z)))):
                box('paint', (0, 0.01, 0), (0.67, 0.022, 0.65), 0.005); weld([(-0.337, 0.003, -0.327), (0.337, 0.003, -0.327), (0.337, 0.003, 0.327), (-0.337, 0.003, 0.327)], 0.0065, closed=True); box('rubber', (0, 0.024, 0), (0.62, 0.014, 0.6), 0.004)
                box('paint', (0, 0.043, 0), (0.62, 0.03, 0.6), 0.011, seg=3)
                for a in (-0.16, 0.16): prism('paint', [(-0.2, 0), (0.2, 0), (0.18, 0.012), (-0.18, 0.012)], 'x', a - 0.022, a + 0.022, 0.004, M=at((0, 0.057, 0.0)))
                hinge((-0.22, 0.05, -0.318), (0.22, 0.05, -0.318), UP, 0.022, 7); [bar('paint', [(e, 0.052, -0.315), (e, 0.066, -0.24), (e, 0.062, -0.17)], 0.05, 0.013, 0.03) for e in (-0.17, 0.17)]; cyl('gear', (-0.27, 0.046, -0.335), (-0.27, 0.046, -0.23), 0.012, None, 14)
                handle((-0.08, 0.058, 0.2), (0.08, 0.058, 0.2), UP, 0.036, 0.0075); latch((0.2, 0.058, 0.285), UP, (0, 0, 1), 1.0); prism('grip', [(-0.12, -0.08), (-0.12, 0.13), (0.12, 0.13), (0.12, -0.08)], 'y', 0.056, 0.061, 0.0015)

def doors():
    """one of the two rear doors: bulged, for the fuel in it, hung at the side"""
    z = 3.0
    box('rubber', (0.43, 0.98, z + 0.006), (0.8, 0.94, 0.03), 0.006); box('paint', (0.43, 0.98, z + 0.018), (0.78, 0.92, 0.03), 0.009); box('paint', (0.43, 0.98, z + 0.06), (0.73, 0.87, 0.12), 0.05, seg=6)
    box('paint', (0.43, 0.8, z + 0.121), (0.46, 0.34, 0.01), 0.0045, seg=3)   # a pressed field
    for y in (0.68, 1.28): cyl('gear', (0.85, y - 0.085, z + 0.05), (0.85, y + 0.085, z + 0.05), 0.029, None, 28, 0.005); [prism('paint', [(0.81, z + 0.02), (0.88, z + 0.02), (0.88, z + 0.055), (0.85, z + 0.082), (0.79, z + 0.082)], 'y', y + e - 0.026, y + e + 0.026, 0.005) for e in (-0.052, 0.0, 0.052)]; [bolt((0.76, y + e, z + 0.112), (0.15, 0, 1), 0.0095) for e in (-0.03, 0.03)]; bar('paint', [(0.84, y, z + 0.08), (0.79, y, z + 0.108), (0.68, y, z + 0.122)], 0.085, 0.012, 0.03, up=(0, 0, 1))
    # the vision block, the firing port under it, the filler, the handle by the middle
    with frame(at((0.43, 1.275, z + 0.108)) @ ry(math.pi)): periscope(0.2, 0.095, 0.085)
    F = along((0.43, 1.06, z + 0.118), (0, 0, 1)); lathe('paint', [(0.088, 0), (0.088, 0.014), (0.08, 0.02), (0.064, 0.021), (0.055, 0.012)], F, 40); lathe('gear', [(0.056, 0.006), (0.05, 0.026), (0.034, 0.041), (0, 0.046)], F, 28); [bolt((0.43 + c, 1.06 + s, z + 0.1375), (0, 0, 1), 0.0058) for c, s in turn(6, 0.0745)]
    lathe('gear', [(0.05, -0.006), (0.05, 0.012), (0.043, 0.018), (0, 0.02)], along((0.68, 1.075, z + 0.116), (0, 0, 1)), 30); box('gear', (0.68, 1.075, z + 0.14), (0.07, 0.013, 0.013), 0.003)
    lathe('gear', [(0.04, 0), (0.04, 0.012), (0.024, 0.018), (0.02, 0.036), (0, 0.037)], along((0.145, 1.02, z + 0.116), (0, 0, 1)), 26); bar('gear', [(0.145, 1.04, z + 0.15), (0.145, 0.95, z + 0.154), (0.145, 0.87, z + 0.16)], 0.026, 0.012, 0.03, up=(0, 0, 1))

def stern():   # what's alike on both sides of the stern
    z = 3.0; doors()
    tube('gear', [(0.3, 0.5, z - 0.07), (0.3, 0.405, z - 0.04), (0.3, 0.385, z + 0.12), (0.78, 0.385, z + 0.12), (0.78, 0.405, z - 0.04), (0.78, 0.5, z - 0.07)], 0.0135, 0.035, 12); [box('gear', (x, 0.387, z + 0.06), (0.012, 0.02, 0.13), 0.003) for x in (0.46, 0.62)]   # a step under the door, off the belly
    # the tail lamp on its bracket, a guard over it
    box('gear', (1.42, 1.385, z + 0.012), (0.26, 0.1, 0.03), 0.006)
    with stand(): lathe('redlens', [(0.038, 0.0), (0.038, 0.012), (0.03, 0.021), (0, 0.025)], along((1.48, 1.385, z + 0.024), (0, 0, 1)), 30); lathe('lamp', [(0.025, 0.0), (0.024, 0.01), (0, 0.015)], along((1.36, 1.385, z + 0.024), (0, 0, 1)), 24)
    lathe('gear', [(0.038, -0.002), (0.045, -0.002), (0.045, 0.01), (0.038, 0.012)], along((1.48, 1.385, z + 0.024), (0, 0, 1)), 30); tube('gear', [(1.28, 1.42, z + 0.01), (1.28, 1.42, z + 0.085), (1.55, 1.42, z + 0.085), (1.55, 1.42, z + 0.01)], 0.0085, 0.025, 12)
    # a box on the stern plate; the mud flap under it
    x = 1.24; box('paint', (x, 1.17, z + 0.075), (0.6, 0.26, 0.16), 0.014, seg=3); box('paint', (x, 1.307, z + 0.078), (0.62, 0.022, 0.18), 0.006); hinge((x - 0.27, 1.313, z + 0.006), (x + 0.27, 1.313, z + 0.006), UP, 0.0085, 9); [latch((x + e, 1.28, z + 0.158), (0, 0, 1), (0, -1, 0), 1.0) for e in (-0.18, 0.18)]; [box('paint', (x + e, 1.15, z + 0.156), (0.24, 0.14, 0.01), 0.0045, seg=3) for e in (-0.14, 0.14)]
    with stand(1): prism('rubber', [(1.1, 1.03), (1.62, 1.03), (1.62, 0.62), (1.58, 0.57), (1.14, 0.57), (1.1, 0.62)], 'z', z + 0.03, z + 0.043, 0.004)
    box('gear', (1.36, 1.012, z + 0.048), (0.52, 0.034, 0.008), 0.002); [bolt((1.14 + i * 0.088, 1.012, z + 0.052), (0, 0, 1), 0.008) for i in range(6)]; [box('rubber', (1.36, y, z + 0.0445), (0.44, 0.012, 0.005), 0.002) for y in (0.9, 0.86)]
    with frame(at((0.145, -0.2, -0.205))): tankb.hook(0.8, 3.205, 1)
    # the log's bracket
    prism('paint', [(z - 0.12, 1.514), (z + 0.004, 1.49), (z + 0.004, 1.42), (z + 0.018, 1.42), (z + 0.06, 1.505), (z + 0.14, 1.57), (z + 0.13, 1.585), (z + 0.03, 1.53), (z - 0.12, 1.53)], 'x', 0.63, 0.67, 0.004); band('gear', [(0.65, 1.53, z - 0.075), (0.65, 1.62, z - 0.068), (0.65, 1.715, z + 0.0), (0.65, 1.715, z + 0.07), (0.65, 1.63, z + 0.135), (0.65, 1.57, z + 0.137)], 0.04, (1, 0, 0), 0.0045, 0.07); box('gear', (0.65, 1.535, z - 0.075), (0.07, 0.03, 0.05), 0.003); bolt((0.65, 1.55, z - 0.085), UP, 0.0095)

def log():
    lathe('bark', [(0, 0), (0.08, 0.001), (0.088, 0.012)] + [(0.092, h * 0.05) for h in range(1, 41)] + [(0.088, 2.048), (0.08, 2.059), (0, 2.06)], along((-1.03, 1.617, 3.034), (1, 0, 0)), 60, wob=lambda a, r, h: (noise.fractal(Vector((math.cos(a) * 1.6 + 9, math.sin(a) * 1.6, h * 1.4)), 1.0, 2.0, 4) * 0.011 + noise.noise(Vector((math.cos(a) * 9, math.sin(a) * 9, h * 2.2))) * 0.004) if r > 0.085 else 0)

def hull():
    with joint('hull'):
        hull_shell(); glacis(); roof(); log()
        for s in (-1, 1):
            with side(s): fronts(); guard(); sides_(); troop_roof(); stern(); ifv.running_mounts()
        with own():
            with frame(LEFT): exhaust()
            links()
        for s in (-1, 1): text('stencil', '418', at((s * 1.6015, 1.365, -0.62)) @ ry(s * math.pi / 2), 0.17)
        with frame(GL): text('stencil', 'NO STEP', at((0.0, 0.0705, gz(-2.74))) @ ry(math.pi) @ rx(-math.pi / 2), 0.045)
        text('stencil', 'K 418', at((-0.43, 0.8, 3.1268)), 0.1); text('stencil', 'DIESEL', at((0.68, 1.15, 3.121)), 0.026); text('stencil', 'DIESEL', at((-0.68, 1.15, 3.121)), 0.026)

# ---- the turret -------------------------------------------------------------------------------------------------------
FOOT, TOP = 0.06, 0.605
def rad(y):
    """the casting's radius at a height: upright low down, drawn in and rounded over"""
    t = min(max((y - FOOT) / (TOP - FOOT), 0.0), 1.0); return 0.685 * (1 - 0.035 * t) * (1 - t ** 3.3) ** (1 / 2.5)
def crown(x, z):   # its height over a place
    r = math.hypot(x, z - 0.05); lo, h = FOOT, TOP
    for _ in range(26): m = (lo + h) / 2; lo, h = (m, h) if rad(m) > r else (lo, m)
    return lo
def dome(az, y, out=0.0):
    """a point on it out metres off, and the way off it there (az 0 ahead, to the right)"""
    q = lambda y_: Vector((math.sin(az) * rad(y_), y_, 0.05 - math.cos(az) * rad(y_))); p = q(y); up = q(min(y + 0.004, TOP - 1e-4)) - q(max(y - 0.004, FOOT)); n = Vector((math.cos(az), 0, math.sin(az))).cross(up).normalized(); n = n if n.dot(p - Vector((0, 0.1, 0.05))) > 0 else -n
    return p + n * out, n

def turret_shell():
    k = 56 if hi() else (6, 4, 3)[kit.Q]; ys = [FOOT + (TOP - FOOT) * math.sin(i / k * math.pi / 2) for i in range(k)]
    P = [(0.62, 0.012), (0.67, 0.02), (0.685, 0.04)] + [(rad(y), y) for y in ys] + [(0, TOP)]
    if not hi(): P = [(0.67, 0.012)] + [(rad(y), y) for y in ys] + [(0, TOP)]
    f = lambda a, r, h: (noise.noise(Vector((math.cos(a) * r, math.sin(a) * r, h)) * 7) * 0.0032 + noise.noise(Vector((math.cos(a) * r, math.sin(a) * r, h)) * 36) * 0.0012) if hi() and r > 0.1 else 0   # (as it came out of the sand)
    with stand(): kit.lathe_as('paint', P, along((0, 0, 0.05), UP), 220 if hi() else (32, 20, 11)[kit.Q], wob=f)
    lathe('paint', [(0.725, -0.03), (0.725, 0.018), (0.71, 0.03), (0.6, 0.032)], along((0, 0, 0.05), UP), 96); [bolt((c, 0.03, 0.05 + s), UP, 0.0085) for c, s in turn(28, 0.7)]
    if hi(): sweep('paint', [dome(i / 200 * math.tau, 0.155, -0.002 + 0.0012 * noise.noise((i * 0.13, 0, 0)))[0] for i in range(200)], circ(0.006, 8), True)   # the mould's line, ground nearly flush
    # the embrasure: the casting drawn out round the gun
    loft('paint', [(-0.735, oct8(0.26, 0.12, 0.575, 0.07)), (-0.66, oct8(0.285, 0.105, 0.585, 0.08)), (-0.4, oct8(0.3, 0.1, 0.575, 0.09)), (-0.2, oct8(0.28, 0.1, 0.54, 0.09))], 0.022, 4)
    for s in (-1, 1): [bolt((s * 0.205, 0.35 + e, -0.7355), (0, 0, -1), 0.0115) for e in (-0.15, 0.15)]
    # the bustle: the missiles' box, its two doors at the back
    loft('paint', [(0.4, oct8(0.42, 0.045, 0.42, 0.03)), (0.9, oct8(0.36, 0.07, 0.385, 0.03)), (0.95, oct8(0.34, 0.09, 0.37, 0.03))], 0.014, 3)
    for s in (-1, 1): box('paint', (s * 0.165, 0.23, 0.956), (0.3, 0.22, 0.02), 0.006, seg=3); hinge((s * 0.318, 0.15, 0.96), (s * 0.318, 0.31, 0.96), (0, 0, 1), 0.0085, 5); latch((s * 0.05, 0.25, 0.966), (0, 0, 1), (s, 0, 0), 0.9)
    weld([(-0.4, 0.421, 0.47), (-0.352, 0.387, 0.89)], 0.0075); weld([(0.4, 0.421, 0.47), (0.352, 0.387, 0.89)], 0.0075); weld([(-0.335, 0.388, 0.9), (0.335, 0.388, 0.9)], 0.007)

def flank():
    """a flat-sided bin on the turret's flank, the smoke dischargers over its rear end"""
    x = 0.645; box('paint', (x, 0.235, 0.2), (0.13, 0.25, 0.52), 0.014, seg=4); box('paint', (x + 0.002, 0.366, 0.2), (0.146, 0.02, 0.536), 0.006, seg=3); hinge((0.582, 0.372, 0.0), (0.582, 0.372, 0.4), UP, 0.0085, 7)
    for z in (0.04, 0.36): latch((0.7115, 0.35, z), (1, 0, 0), (0, -1, 0), 0.95)
    box('paint', (0.7115, 0.2, 0.2), (0.008, 0.12, 0.38), 0.0035, seg=3); [box('gear', (0.62, 0.105, z), (0.12, 0.016, 0.04), 0.004) for z in (0.04, 0.36)]
    with stand(1): box('paint', (0.632, 0.41, 0.42), (0.06, 0.07, 0.36), 0.008, seg=3)
    d = Vector((0.1, 0.1, -0.14)).normalized()
    for i in range(3):
        p = Vector((0.625, 0.44, 0.33 + i * 0.105)); F = along(p, d)
        if not hi():
            if kit.Q < 2: kit.lathe_as('gear', [(0, -0.01), (0.034, -0.01), (0.034, 0.175), (0, 0.182)], F, (9, 5)[kit.Q])
            continue
        lathe('gear', [(0, -0.014), (0.029, -0.014), (0.0345, -0.006), (0.0345, 0.018), (0.031, 0.024), (0.031, 0.15), (0.0335, 0.154), (0.0335, 0.172), (0.03, 0.176)], F, 28); lathe('rubber', [(0.0305, 0.171), (0.031, 0.18), (0.026, 0.187), (0.008, 0.188), (0, 0.189)], F, 26); ring('steel', p + d * 0.09, d, 0.032, 0.0022, 28, 6); tube('rubber', [p - d * 0.008, p + Vector((-0.012, -0.03, 0.03)), (0.606, 0.4, p.z + 0.03)], 0.0045, 0.015, 8)

def flanks():   # what's alike on both sides of the turret
    A = [0.62 + t * 0.62 for t in ((0, 0.25, 0.5, 0.75, 1) if hi() else (0, 0.5, 1))]   # the grab rail round the shoulder
    tube('gear', [dome(A[0], 0.33, -0.004)[0]] + [dome(a, 0.33, 0.062)[0] for a in A] + [dome(A[-1], 0.33, -0.004)[0]], 0.0125, 0.04, 14)
    for a in (A[0], A[-1]): p, n = dome(a, 0.33, -0.002); lathe('gear', [(0.027, 0), (0.024, 0.007), (0.013, 0.012)], along(p, n), 18)
    p, n = dome(A[len(A) // 2], 0.33, 0.0); cyl('gear', p, p + n * 0.06, 0.0085, None, 12)
    p, n = dome(0.95, 0.5, -0.004); eye(p, n, (n.z, 0, -n.x), 0.04, 0.0135); flank()

def missile():
    """the missile in its tube, on a rail over the roof: two posts, the cradle's bands, the cable that arms it"""
    x, y = -0.05, 0.86; C = along((x, y, -0.55), (0, 0, 1)); L = 1.3
    with stand(): lathe('olive', [(0, -0.012), (0.07, -0.01), (0.083, -0.004), (0.094, 0.002), (0.094, 0.05), (0.085, 0.058)] + ([(0.085, 0.3), (0.0895, 0.304), (0.0895, 0.322), (0.085, 0.326), (0.085, 0.9), (0.0895, 0.904), (0.0895, 0.922), (0.085, 0.926)] if hi() else []) + [(0.085, L - 0.058), (0.094, L - 0.05), (0.094, L - 0.002), (0.083, L + 0.004), (0.07, L + 0.012), (0, L + 0.014)], C, 52)
    for h, d in ((-0.0125, -1), (L + 0.0145, 1)):   # its end caps, scored to break
        for i in range(3): box('gear', (x, y, -0.55 + h), (0.13, 0.004, 0.003), 0.001, rz(i / 3 * math.pi))
        for c, s in turn(6, 0.089): bolt((x + c, y + s, -0.55 + h - d * 0.012), (0, 0, d), 0.0055, 'gear', False)
    for z in (-0.32, 0.5): hoop('gear', (x, y, z), (0, 0, 1), 0.0855, 0.05, 0.005, 44); box('gear', (x, y - 0.086, z), (0.075, 0.03, 0.07), 0.005); latch((x + 0.092, y, z), (1, 0, 0), (0, -1, 0), 0.9)
    prism('gear', [(-0.028, 0.735), (0.028, 0.735), (0.028, 0.755), (0.012, 0.76), (0.012, 0.772), (0.034, 0.776), (0.034, 0.787), (-0.034, 0.787), (-0.034, 0.776), (-0.012, 0.772), (-0.012, 0.76), (-0.028, 0.755)], 'z', -0.46, 0.66, 0.003, M=at((x, 0, 0)))   # the rail
    for z in (-0.25, 0.45):
        h = crown(x, z); lathe('gear', [(0.062, h - 0.02), (0.062, h + 0.01), (0.054, h + 0.017), (0.036, h + 0.019)], along((x, 0, z), UP), 30); [bolt((x + c, h + 0.013, z + s), UP, 0.0072) for c, s in turn(5, 0.048)]
        prism('gear', [(z - 0.036, h), (z + 0.036, h), (z + 0.022, 0.74), (z - 0.022, 0.74)], 'x', x - 0.024, x + 0.024, 0.006, 3)
        for s in (-1, 1): prism('gear', [(z - 0.026, 0.71), (z + 0.026, 0.71), (z + 0.02, 0.77), (z - 0.02, 0.77)], 'x', x + s * 0.032 - 0.004, x + s * 0.032 + 0.004, 0.002); bolt((x + s * 0.036, 0.738, z), (s, 0, 0), 0.0095)
    box('gear', (x + 0.02, 0.752, 0.6), (0.08, 0.05, 0.11), 0.007); tube('rubber', [(x + 0.05, 0.75, 0.64), (x + 0.1, 0.72, 0.68), (x + 0.11, 0.56, 0.62), (x + 0.1, crown(x + 0.1, 0.52) - 0.01, 0.52)], 0.0105, 0.06, 12)
    text('stencil', 'KEEP CLEAR\nBACKBLAST', lay((x + 0.0858, y + 0.012, 0.21), (0, 0, -1), UP), 0.033); text('stencil', 'KEEP CLEAR\nBACKBLAST', lay((x - 0.0858, y + 0.012, 0.21), (0, 0, 1), UP), 0.033)

def sights():
    # the gunner's, ahead on the left under its hood
    x, z = -0.28, -0.2; y = crown(x, z)
    with frame(at((x, y, z))):
        prism('paint', [(-0.15, -0.09), (0.16, -0.03), (0.16, 0.07), (0.1, 0.115), (-0.14, 0.115), (-0.16, 0.1)], 'x', -0.125, 0.125, 0.014, 3); box('gear', (0, 0.058, -0.158), (0.2, 0.084, 0.014), 0.005); box('glass', (0.018, 0.058, -0.1655), (0.13, 0.06, 0.004), 0.002); lathe('glass', [(0.02, 0.0), (0.013, 0.004), (0, 0.005)], along((-0.072, 0.058, -0.165), (0, 0, -1)), 20)
        prism('paint', [(-0.215, 0.106), (-0.12, 0.117), (-0.12, 0.125), (-0.215, 0.114)], 'x', -0.115, 0.115, 0.003); [bolt((a, 0.116, b), UP, 0.0085) for a in (-0.09, 0.09) for b in (-0.08, 0.07)]
    # the gunner's own small hatch behind it, and a vision block
    p, n = dome(-1.75, 0.5, 0.0); lathe('paint', [(0.075, -0.012), (0.075, 0.01), (0.066, 0.018), (0, 0.02)], along(p, n), 32); [bolt(p + n * 0.0175 + (n.cross(Vector(UP)).normalized() * c + n.cross(n.cross(Vector(UP))).normalized() * s), n, 0.0065) for c, s in turn(6, 0.055)]

def cupola():
    x, z = 0.29, 0.13; C = along((x, 0, z), UP)
    if kit.Q == 2: return kit.lathe_as('paint', [(0.29, 0.42), (0.255, 0.645), (0.2, 0.685), (0, 0.695)], C, 9)
    lathe('paint', [(0.292, 0.4), (0.288, 0.54), (0.28, 0.555), (0.27, 0.562), (0.262, 0.622), (0.252, 0.632), (0.236, 0.633)], C, 72)
    for i in range(5):   # vision blocks low in its rim
        a = (i - 2) * 0.66 - math.pi / 2
        with frame(at((x, 0.594, z)) @ ry(-a) @ at((0.268, 0, 0))): prism('paint', [(-0.03, -0.034), (0.014, -0.034), (0.018, 0.022), (0.03, 0.03), (0.028, 0.038), (-0.03, 0.04)], 'z', -0.062, 0.062, 0.005); box('gear', (0.0165, -0.006, 0), (0.007, 0.044, 0.104), 0.0025); box('glass', (0.0205, -0.006, 0), (0.004, 0.03, 0.086), 0.001)
    lathe('rubber', [(0.238, 0.628), (0.238, 0.642), (0.224, 0.646)], C, 56); lathe('paint', [(0.232, 0.624), (0.232, 0.652), (0.22, 0.667), (0.15, 0.681), (0.07, 0.685), (0, 0.686)], C, 64)
    with frame(at((x, 0.68, z)) @ ry(-0.35)): [prism('paint', [(-0.15, 0.0), (0.15, 0.0), (0.135, 0.014), (-0.135, 0.014)], 'x', s * 0.08 - 0.009, s * 0.08 + 0.009, 0.003) for s in (-1, 1)]; handle((-0.05, 0.006, -0.1), (0.05, 0.006, -0.1), UP, 0.034, 0.0075); hinge((-0.1, -0.022, 0.245), (0.1, -0.022, 0.245), UP, 0.019, 5); [bar('paint', [(e, -0.012, 0.245), (e, 0.006, 0.16), (e, 0.01, 0.08)], 0.04, 0.014, 0.035) for e in (-0.055, 0.055)]
    # the infra-red lamp on its bracket, ahead of the hatch
    q = 0.3; y = crown(q, -0.24); prism('gear', [(-0.03, y - 0.03), (0.03, y - 0.03), (0.022, 0.66), (-0.022, 0.66)], 'x', q - 0.02, q + 0.02, 0.005, M=at((0, 0, -0.26))); F = along((q, 0.72, -0.2), (0, 0, -1))
    with stand(1): lathe('paint', [(0, -0.05), (0.035, -0.047), (0.066, -0.026), (0.08, 0.01), (0.084, 0.14), (0.09, 0.145), (0.09, 0.162), (0.082, 0.168), (0.074, 0.166)], F, 48)
    with stand(1): lathe('glass', [(0.077, 0.156), (0.05, 0.161), (0, 0.163)], F, 36)
    for i in range(4): lathe('paint', [(0.08, 0.03 + i * 0.018), (0.088, 0.032 + i * 0.018), (0.088, 0.036 + i * 0.018), (0.08, 0.038 + i * 0.018)], F, 44)
    for s in (-1, 1): prism('gear', [(-0.292, 0.655), (-0.252, 0.655), (-0.252, 0.735), (-0.292, 0.735)], 'x', q + s * 0.089 - 0.004, q + s * 0.089 + 0.004, 0.002); bolt((q + s * 0.0935, 0.72, -0.272), (s, 0, 0), 0.0095)
    box('gear', (q, 0.652, -0.272), (0.186, 0.012, 0.04), 0.003); tube('rubber', [(q + 0.02, 0.7, -0.155), (q + 0.05, 0.68, -0.12), (q + 0.07, crown(q + 0.07, -0.1) + 0.0, -0.1)], 0.007, 0.03, 10)

def turret():
    with joint('turret'):
        turret_shell(); missile(); sights(); cupola()
        for s in (-1, 1):
            with side(s): flanks()
        w = WHIPS[0]; aerial(w[0], w[1] - 0.026, w[2])
        soft('tarp', (-0.3, 0.27, 1.075), (0.32, 0.27, 1.075), 0.21, 0.2, 0.9, (0.2, 0.8), 0.011, seed=23)   # rolled behind the bustle
        for x in (-0.24, 0.24): bar('gear', [(x, 0.17, 0.95), (x, 0.155, 1.05), (x, 0.17, 1.17), (x, 0.22, 1.19)], 0.03, 0.006, 0.04, up=(0, 1, 0))

# ---- the gun ----------------------------------------------------------------------------------------------------------
def gun():
    F = along((0, 0, 0), (0, 0, -1))
    with joint('gun'):
        # the mantlet: a round shield turning in the embrasure, the collar the barrel goes through
        lathe('paint', [(0.19, -0.14), (0.208, -0.09), (0.212, -0.03), (0.206, 0.03), (0.188, 0.085), (0.162, 0.128), (0.13, 0.155), (0.115, 0.162)], F, 72); lathe('paint', [(0.118, 0.15), (0.118, 0.178), (0.111, 0.187), (0.09, 0.19), (0.086, 0.205), (0.08, 0.215)], F, 56); [bolt((c, s, -0.1875), (0, 0, -1), 0.0085) for c, s in turn(8, 0.1035)]
        if hi(): sweep('paint', [(math.cos(i / 90 * math.tau) * 0.2105, math.sin(i / 90 * math.tau) * 0.2105, -0.004) for i in range(90)], circ(0.005, 8), True)
        lathe('paint', [(0.088, 0.2), (0.088, 0.3), (0.082, 0.318), (0.072, 0.335), (0.058, 0.342)], F, 52); [hoop('gear', (0, 0, -h), (0, 0, 1), 0.0875, 0.018, 0.004, 48) for h in (0.225, 0.285)]
        eye((0, 0.196, -0.05), (0, 1, -0.3), (1, 0, 0), 0.03, 0.0105)
        # the machine gun in its slot on the left, the gunner's telescope on the right
        G = along((-0.16, -0.05, 0), (0, 0, -1)); box('paint', (-0.155, -0.05, -0.1), (0.085, 0.085, 0.11), 0.018, seg=3); lathe('paint', [(0.034, 0.145), (0.034, 0.162), (0.027, 0.168), (0.021, 0.16)], G, 28)
        lathe('gear', [(0.02, 0.15), (0.0185, 0.175), (0.0125, 0.18), (0.0125, 0.36), (0.017, 0.364), (0.017, 0.41), (0.0135, 0.414), (0.008, 0.414), (0.008, 0.36)], G, 22)
        for i in range(5): t = i / 5 * math.tau; box('dark', (-0.16 + math.cos(t) * 0.0165, -0.05 + math.sin(t) * 0.0165, -0.388), (0.004, 0.005, 0.026), 0.001, rz(t))
        G = along((0.155, 0.045, 0), (0, 0, -1)); lathe('paint', [(0.042, 0.06), (0.042, 0.15), (0.035, 0.158), (0.026, 0.158), (0.024, 0.146)], G, 30); lathe('glass', [(0.025, 0.146), (0, 0.149)], G, 24)
    with joint('barrel'):
        if kit.Q == 2: return kit.lathe_as('gear', [(0, 0.12), (0.05, 0.12), (0.042, 1.2), (0.034, 1.25), (0.031, 2.0), (0.05, 2.02), (0.05, 2.25), (0, 2.25)], F, 6)
        lathe('gear', [(0.046, 0.33), (0.0455, 0.6), (0.041, 0.62), (0.039, 1.24)], F, 48); lathe('gear', [(0.038, 1.22), (0.049, 1.226), (0.049, 1.298), (0.038, 1.304)], F, 44); lathe('gear', [(0.0365, 1.23), (0.0325, 1.96), (0.0325, 2.03)], F, 44)
        for h in (0.42, 0.52): lathe('gear', [(0.045, h - 0.012), (0.051, h - 0.01), (0.051, h + 0.01), (0.045, h + 0.012)], F, 44)
        box('gear', (0, 0.055, -1.262), (0.018, 0.018, 0.044), 0.003); cyl('steel', (-0.018, 0.057, -1.262), (0.018, 0.057, -1.262), 0.0045, None, 10)
        # the brake: a long sleeve with four rows of slots
        lathe('gear', [(0.0325, 1.985), (0.044, 1.995), (0.0495, 2.012), (0.05, 2.23), (0.047, 2.245), (0.043, 2.25), (0.021, 2.25), (0.0165, 2.244), (0.0155, 2.05)], F, 48); lathe('dark', [(0.0157, 2.1), (0, 2.1)], F, 22)
        for i in range(4):
            with frame(rz(i / 4 * math.tau + math.pi / 4)): [box('dark', (0.0492, 0, -h), (0.004, 0.022, 0.05), 0.0015) for h in (2.075, 2.165)]
        for h in (2.03, 2.12, 2.212): lathe('gear', [(0.0485, h - 0.006), (0.0525, h - 0.004), (0.0525, h + 0.004), (0.0485, h + 0.006)], F, 44)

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
