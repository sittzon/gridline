"""The TC-4, the transport plane that flies the pass at a round's start, at full detail and as the game's levels: for both sides (the
game paints it). The design is build_plane's in build_models.py: four turboprops, a high wing of 40 m, 31 m long, a ramp under its
upswept tail. The game's fixed points (PLANE in public/js/models.js, PASS in shared/constants.js): the origin on the fuselage's axis,
-Z forward, the propellers' hubs, the ramp's hinge on the belly and the door's in the tail, how far each turns open. The hold is a
joint of its own: it's drawn while the ramp is open, for those who jump."""
import math, sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *
from air import *
import hc
from hc import grid, orient, steps, cut, pod, riv, L_, BOTH
from bomber import plated, length, glaze
import kit

UP, FWD, AFT, OUT, DOWN = (0, 1, 0), (0, 0, -1), (0, 0, 1), (1, 0, 0), (0, -1, 0)
Y = lambda y: ('y', y)
PROPS = [(-10.0, 1.32, -6.7), (-5.0, 1.32, -6.7), (5.0, 1.32, -6.7), (10.0, 1.32, -6.7)]
RAMP, DOOR, OPEN = (0, -1.96, 4.8), (0, 0.976, 13.0), (0.36, 0.42)   # the hinges; how far they turn open
Z0, Z1, Z2 = 4.8, 9.8, 13.0   # the opening: the ramp from its hinge to where the door over it begins, that to its hinge
FLOOR_, WALL, FRONT = -1.55, 0.10, -9.0   # the hold's floor, how thick its walls are, the wall behind the crew
JOINTS = {'body': (0, 0, 0), 'hold': (0, 0, 0), 'ramp': RAMP, 'door': DOOR, 'prop': PROPS[2]}
MAIN, CAMO, ROUND, CAPS, FLOOR = 'body', 'vael', 1.0, 0.05, -45.0
LIT = {'mark': 'mark', 'holdlamp': 'lamps', 'jump': 'jump'}   # the side's flash on the fin, the hold's lamps, the jump lights: meshes of their own
ROOMS = {'hold': [((-2.2, -1.62, FRONT - 0.1), (2.2, 2.3, Z2 + 0.1))]}
SETTLE = (0.05, 0.12, 0.4)
DENS = {'dark': 0.25, 'glazed': 1.5, 'liner': 0.42, 'floor': 0.55, 'web': 0.5, 'net': 0.4, 'hold': 0.8, 'prop': 1.1, 'nac': 1.15}
VIEWS = dict(front=((19, 5.0, -29), (0.4, 0.8, -1.5), 35), rear=((-17, 5.5, 31.0), (-0.4, 1.4, 1.5), 35), side=((42, 2.5, 0), (0, 2.4, 0), 40), below=((13.0, -17.0, -24.0), (0.2, 0.6, -0.5), 35), top=((0.5, 45, 5.0), (0, 0, 0.2), 40),
    nose=((4.8, 2.0, -19.6), (0, -0.1, -13.6), 42), engine=((9.0, 0.4, -10.6), (5.2, 1.3, -4.6), 45), flank=((9.0, -0.6, 3.0), (1.6, -0.5, 1.4), 40), tail=((8.0, 6.4, 21.0), (0, 4.2, 11.6), 40), jump=((1.2, -1.2, 19.0), (0, -0.2, 7.0), 40),
    hold=((0.5, 0.0, 7.6), (0, -0.35, -4.0), 26), ramp=((3.2, 1.0, 13.8), (0, -1.6, 7.0), 40), inside=((-1.0, 0.1, -6.8), (0.2, -0.3, 6.0), 26), root=((6.5, 6.0, -8.0), (1.6, 1.9, -1.0), 42), belly=((5.4, -5.6, -3.5), (1.0, -1.7, 0.5), 38), tip=((23.0, 4.2, -6.4), (17.8, 2.2, -1.4), 42))

class Skin(Skin):
    """air.py's, for a big machine whose sheet has a texel a centimetre: wide seams, few rivets"""
    def patch(s, mat, z0, z1, a, b, out=0.0, gap=0.0075, depth=0.012, lip=0.004, step=0.1, *k, **w): super().patch(mat, z0, z1, a, b, out, gap, depth, lip, step, *k, **w)
    def rivets(s, z0, z1, a, b, inset=0.036, pitch=0.13, r=0.0098, sides='tbfr', mat='paint', make=None, out=0.0): super().rivets(z0, z1, a, b, inset, pitch, r, sides, mat, make or riv, out)
    def ang(s, t):   # a line at t degrees round from level: 90 the top, -90 straight down
        q = math.sin(math.radians(t)); return lambda z: 0.0 if t >= 90 else 1.0 if t <= -90 else (lambda a, b, y, n: s.by(y + b * math.copysign(abs(q) ** (2 / n), q), z))(*s.at(min(s.z1, max(s.z0, z))))
    def run(s, z0, z1, ts, pitch=0.13, **k):   # a bay of panels between the lines at these angles
        for a, b in zip(ts, ts[1:]): s.patch('paint', z0, z1, s.ang(a), s.ang(b), **k); s.rivets(z0, z1, s.ang(a), s.ang(b), pitch=pitch)
B = Skin([(-15.6, 0.012, 0.012, -0.25, 2.0), (-15.59, 0.16, 0.15, -0.25, 2.0), (-15.55, 0.36, 0.335, -0.25, 2.0), (-15.48, 0.555, 0.515, -0.25, 2.05), (-15.38, 0.755, 0.70, -0.25, 2.1), (-15.25, 0.95, 0.88, -0.25, 2.2), (-14.5, 1.58, 1.5, -0.1, 2.3), (-13.3, 1.98, 1.92, 0.02, 2.4),
    (-11.6, 2.16, 2.12, 0.08, 2.5), (-8.0, 2.2, 2.2, 0.1, 2.5), (4.2, 2.2, 2.2, 0.1, 2.5), (6.6, 2.08, 1.92, 0.38, 2.4), (9.2, 1.72, 1.46, 0.84, 2.3), (11.6, 1.2, 1.0, 1.36, 2.2), (13.6, 0.68, 0.58, 1.82, 2.1), (14.6, 0.355, 0.33, 2.04, 2.0), (14.82, 0.25, 0.25, 2.09, 2.0), (14.89, 0.14, 0.14, 2.1, 2.0), (14.905, 0.012, 0.012, 2.1, 2.0)])
DOME = -15.02
EDGE = B.ang(-45)   # the opening's edge
def edge(z, out=0.0): return B(EDGE(z), z, out)

# ---- the fuselage ---------------------------------------------------------------------------------------------------------
FR = [DOME, -14.15, -13.25, -12.4, -11.35, -10.0, -8.65, -7.3, -5.95, -4.6, -3.25, -1.9, -0.55, 0.8, 2.15, 2.85, 3.9, Z0]
MARKS = ((5.2, 7.35, 0.55, 1.45), (-10.95, -9.85, -0.35, 0.1), (-12.4, -11.35, 0.62, 0.86), (-8.4, -5.8, 0.92, 1.05))   # what's written on it
def lines(): return [B.ang(t) for t in L((90, 76, 61, 46, 32, 18, 4, -10, -24, -36, -45), (90, 66, 42, 18, -8, -30, -45), (90, 48, 6, -45))], [B.ang(t) for t in L((-45, -58, -73, -90), (-45, -66, -90), (-45, -90))]
def fuselage():
    for s in (-1, 1):
        with side(s):
            if hi():
                all_ = [B.ang(t) for t in np.linspace(90, -90, 49)]; up = [B.ang(t) for t in np.linspace(90, -45, 37)]
                grid(B, 'dome', cut([-15.6, -15.57, -15.5, DOME], 0.04), all_, 0.0); grid(B, 'paint', cut([DOME - 0.02, -13.3, Z0], 0.09), all_, -0.011); grid(B, 'paint', cut([Z0, Z2], 0.09), up, -0.011); grid(B, 'paint', cut([Z2, 14.7], 0.06), all_, -0.011); grid(B, 'paint', cut([14.7, 14.9, 14.905], 0.015), all_, 0.0)
                e = ((90, 66, 40, 14, -12, -34, -58, -90), (90, 71, 47, 20, -6, -30, -62, -90))
                for i, (z0, z1) in enumerate(zip(FR, FR[1:])):
                    B.run(z0, z1, e[i % 2], step=0.07 if z0 < -13 else 0.12); zm = (z0 + z1) / 2
                    if z1 - z0 > 1.0: [riv(B(u, z), B.n(u, z), 0.0085) for u, z in B.line(zm, zm, B.ang(87), B.ang(-87)(zm), 0.15)]
                for i, (z0, z1) in enumerate(((Z0, 6.1), (6.1, 7.4), (7.4, 8.7), (8.7, Z1), (Z1, 11.3), (11.3, Z2))): B.run(z0, z1, ((90, 62, 34, 6, -20, -45), (90, 68, 42, 14, -14, -45))[i % 2])
                for z0, z1 in ((Z2, 13.85), (13.85, 14.68)): B.run(z0, z1, (90, 30, -30, -90), 0.1, step=0.06)
                # a doubler along the opening's edge
                zs = cut([Z0, Z2], 0.08); n = 0.06
                strap('paint', [B(EDGE(z) - n / B.round(z), z) for z in zs], [B.n(EDGE(z), z) for z in zs], slab(0.13, 0.012, 0.004, -0.012), False); [riv(B(EDGE(z) - d / B.round(z), z, 0.012), B.n(EDGE(z), z), 0.0095) for z in steps(Z0 + 0.06, Z2 - 0.06, 0.1) for d in (0.03, 0.095)]
            else:
                T, W = lines(); zs = L((DOME, -14.75, -14.4, -13.95, -13.3, -12.45, -11.3, -10.0, -8.0, 4.2, Z0), (DOME, -14.3, -13.3, -11.4, -8.0, 4.2, Z0), (-15.1, -14.0, -11.6, 4.2, Z0)); k = L(5, 3, 1)
                n = L((-15.6, -15.585, -15.53, -15.42, -15.25, DOME), (-15.6, -15.56, -15.35, DOME), (-15.6, -15.45, -15.1)); at_ = [z for z in L((Z0, 5.7, 6.6, 7.9, Z1, 10.7, 11.6, 12.3, Z2), (Z0, 6.6, Z1, 11.6, Z2), (Z0, 7.6, Z1, Z2))]
                grid(B, 'glazed', n, T + W[1:]); grid(B, 'glazed', zs[:k], T + W[1:]); grid(B, 'paint', zs[k - 1:], T + W[1:], marks=L(MARKS, MARKS[:1], ())); grid(B, 'paint', at_, T, marks=L(MARKS, MARKS[:1], ())); grid(B, 'paint', L((Z2, 13.6, 14.2, 14.72, 14.86, 14.905), (Z2, 13.9, 14.7, 14.905), (Z2, 14.905)), T + W[1:])
PANES = [(-14.95, -14.24, 89.0, 71.5), (-14.95, -14.24, 70.0, 52.5), (-14.74, -14.20, 50.5, 32.0), (-14.08, -13.40, 84.0, 66.0), (-14.08, -13.40, 63.0, 45.5), (-14.08, -13.40, 43.5, 26.0), (-14.70, -14.12, 21.0, 2.0)]
def port(z, y, r=0.17):
    """a round window in the side"""
    u = B.by(y, z); X = along(B(u, z), B.n(u, z)); lathe('paint', [(r + 0.055, -0.01), (r + 0.055, 0.011), (r + 0.045, 0.017), (r + 0.004, 0.017), (r - 0.004, 0.008), (r - 0.004, -0.012)], X, 48); lathe('pane', [(r, 0.003), (r * 0.6, 0.006), (0, 0.007)], X, 40); ring('rubber', X @ Vector((0, 0, 0.006)), X.to_3x3() @ Vector((0, 0, 1)), r - 0.005, 0.009, 44, 8)
    [screw(X @ Vector((math.cos(a) * (r + 0.028), math.sin(a) * (r + 0.028), 0.017)), X.to_3x3() @ Vector((0, 0, 1)), 0.0095) for a in [i / 14 * math.tau for i in range(14)]]
def door_(z0, z1, y0, y1, w):
    """a door in the side: its panel in a deep seam, its frame, hinges, handle, window"""
    P, N = B.way(z0 - 0.03, z1 + 0.03, Y(y1 + 0.03), Y(y0 - 0.03), 0.17, 6, 0.05); strap('paint', P, N, slab(0.085, 0.012, 0.004, -0.012), True); P, N = B.way(z0, z1, Y(y1), Y(y0), 0.14, 6, 0.05, 0.0); strap('dark', P, N, slab(0.03, 0.0035, 0.001), True)
    B.patch('paint', z0, z1, Y(y1), Y(y0), 0.007, 0.014, 0.014, 0.004, 0.08, 0.13); B.rivets(z0, z1, Y(y1), Y(y0), 0.07, 0.11, out=0.007); P, N = B.way(z0, z1, Y(y1), Y(y0), 0.17, 6, 0.05, 0.012, -0.045); [riv(p, n) for p, n in list(zip(P, N))[::2]]
    port((z0 + z1) / 2, y1 - 0.36, 0.13); z = z1 - 0.17; u = B.by((y0 + y1) / 2, z); p, n = B(u, z, 0.008), B.n(u, z); lathe('dark', [(0.075, 0), (0.07, 0.002), (0, 0.002)], along(p, n), 28); handle(p + Vector((0, 0.08, 0)), p - Vector((0, 0.08, 0)), n, 0.03, 0.011, 'steel')
    for y in (y1 - 0.2, (y0 + y1) / 2, y0 + 0.25): u = B.by(y, z0); hinge(B(u, z0, 0.012) + Vector((0, 0.08, 0)), B(u, z0, 0.012) - Vector((0, 0.08, 0)), B.n(u, z0), 0.014, 5)
def flank():
    """what's in and on the sides: the cockpit's panes, doors, windows, hatches, the propellers' line, lettering"""
    if not hi(): return
    for s in (-1, 1):
        with side(s):
            for z0, z1, a, b in PANES: glaze(B, z0, z1, B.ang(a), B.ang(b), 0.062, 0.06, 0.008)
            hc.wiper(B, 0.045, -14.99, 0.10, -14.72, 0.05, 0.13, 0.5)
            door_(-12.28, -11.47, -1.45, 0.42, 1); door_(2.93, 3.82, -1.48, 0.50, 1); [port(z, 0.62) for z in (-10.55, -9.3, -7.95, -5.3, 1.45)]
            z = -7.95; P, N = B.way(z - 0.36, z + 0.36, Y(1.02), Y(0.18), 0.12, 6, 0.05); strap('yellow', P, N, slab(0.03, 0.0022, 0.0006), True)   # the way out over it
            B.patch('red', -6.79, -6.61, B.ang(74), B.ang(-62), 0.0018, 0.0, 0.004, 0.001, 0.1)   # where the propellers turn
            for q in ((-13.05, -12.55, -14, -30, 't'), (-9.8, -9.2, -16, -32, 't'), (-8.4, -7.6, -15, -31, 'f'), (-5.7, -4.9, 26, 12, 't'), (4.95, 5.9, -2, -16, 't'), (6.3, 7.1, -20, -34, 'f'), (8.9, 9.6, 30, 12, 't'), (11.5, 12.3, 24, 0, 't'), (-10.9, -10.2, 62, 48, 't')): hatch(B, q[0], q[1], B.ang(q[2]), B.ang(q[3]), 0.07, 0.005, 0.13, q[4], latches=2)
            for z, t in ((-13.0, 8), (-12.7, 8), (-4.2, 40), (0.2, 44), (5.0, 30)): X = along(B(B.ang(t)(z), z), B.n(B.ang(t)(z), z)); lathe('gear', [(0.05, 0), (0.05, 0.006), (0.035, 0.009), (0.028, 0.002), (0, 0.002)], X, 26)
            for i in range(7): z = 1.0 + i * 0.075; P = [(u, z) for u in np.linspace(B.ang(38)(z), B.ang(27)(z), 8)]; strap('dark', [B(*p) for p in P], [B.n(*p) for p in P], slab(0.034, 0.003, 0.001)); strap('paint', [B(u, z + 0.026, 0.004) for u, z in P], [B.n(*p) for p in P], slab(0.03, 0.012, 0.004))   # the cooling air's louvres
            # the nose wheel's doors, the belly's aerials
            B.patch('paint', -13.1, -11.5, B.ang(-76), 0.9985, 0.006, 0.014, 0.014, step=0.08); B.rivets(-13.1, -11.5, B.ang(-76), 0.9985, pitch=0.11, out=0.006); [box('paint', B(B.ang(-75.5)(z), z, 0.0), (0.05, 0.04, 0.16), 0.008) for z in (-12.8, -12.3, -11.8)]
            B.patch('dome', -7.2, -6.0, 0.9, 0.9985, 0.008, 0, 0.02, 0.006, 0.08, 0.08)
    for s in (-1, 1):   # (each side read its own way: not inside side())
        decal(B, 'TC-4', s, -0.12, -10.4, 0.36); decal(B, 'RESCUE', s, 0.74, -11.87, 0.13); decal(B, '417', s, 1.0, 6.3, 0.86); [decal(B, t, s, 0.98, z, 0.09, 'red') for t, z in (('PROPELLER', -6.2), ('CUT HERE', -7.95))]
def fittings():
    """what stands out of the skin: aerials, probes, the beacons' feet"""
    for y, h, z, w in ((2.27, 0.5, -6.0, 0.55), (-2.06, -0.42, -2.0, 0.5), (2.27, 0.3, 3.4, 0.4)):
        if kit.Q == 2: break
        with stand(1): foil('gear', [((0, y, z - w / 2), (0, y, z + w / 2), 0.07), ((0, y + h, z - w / 2 + 0.2 * w + 0.12), (0, y + h, z + w / 2 + 0.06), 0.035)], OUT, lv=(6, 4, 4))
    if kit.Q != 2: lathe('gear', [(0.15, -0.08), (0.15, 0.02), (0.13, 0.1), (0.1, 0.115), (0, 0.115)] if hi() else [(0.15, -0.08), (0.13, 0.1), (0, 0.115)], along((0, 2.3, 1.0), UP), 28); lathe('gear', [(0.15, -0.08), (0.15, 0.02), (0.13, 0.05), (0, 0.05)] if hi() else [(0.15, -0.08), (0.13, 0.05), (0, 0.05)], along((0, -2.1, 1.0), DOWN), 28)
    for s in (-1, 1):
        with side(s):
            if hi() or kit.Q == 0:
                with stand(): tube('gear', [B(B.by(-0.6, -14.6), -14.6, -0.05), B(B.by(-0.6, -14.6), -14.6, 0.16), B(B.by(-0.6, -14.6), -14.6, 0.17) + Vector((0, 0, -0.62))], 0.024, 0.06, 10)
            if hi(): lathe('steel', [(0.0245, 0), (0.018, 0.1), (0.012, 0.11), (0.01, 0.06)], along(B(B.by(-0.6, -14.6), -14.6, 0.17) + Vector((0, 0, -0.6)), FWD), 18)

# ---- the sponsons over the main wheels -------------------------------------------------------------------------------------------
SP = Skin([(-4.2, 0.012, 0.012, -1.45, 2.0), (-4.19, 0.10, 0.13, -1.45, 2.0), (-4.1, 0.22, 0.31, -1.45, 2.2), (-3.8, 0.38, 0.5, -1.45, 2.4), (-3.2, 0.52, 0.66, -1.45, 2.6), (-0.4, 0.55, 0.7, -1.45, 2.7), (2.4, 0.55, 0.7, -1.45, 2.6), (3.6, 0.3, 0.42, -1.45, 2.6), (4.25, 0.12, 0.17, -1.45, 2.3), (4.39, 0.04, 0.05, -1.45, 2.0), (4.4, 0.012, 0.012, -1.45, 2.0)], 2.0)
def outside(sk, mat, zs, us, out=0.0):   # the part of a pod between us[0] and us[-1] round it
    v = [sk(u, z, out)[:] for z in zs for u in us]; n = len(us); f = [(i * n + j, i * n + j + 1, (i + 1) * n + j + 1, (i + 1) * n + j) for i in range(len(zs) - 1) for j in range(n - 1)]
    put(mat, v, orient(v, f, lambda m: Vector((m.x - sk.x0, m.y - sk.at(m.z)[2], (-1 if m.z < (sk.z0 + sk.z1) / 2 else 1) * 1e-3))))
def sponson():
    for s in (-1, 1):
        with side(s):
            if hi():   # (its outside alone: what's within the fuselage would stand in the hold)
                e = (0.0, 0.24, 0.5, 0.76, 1.0, 1.42); outside(SP, 'paint', cut([-4.2, -4.17, -4.0, 4.3, 4.4], 0.08), np.linspace(0, 1.42, 56), -0.011)
                for z0, z1 in ((-4.15, -3.3), (-3.3, -2.0), (-2.0, -0.6), (-0.6, 0.9), (0.9, 2.3), (2.3, 3.3), (3.3, 4.3)):
                    for a, b in zip(e, e[1:]): SP.patch('paint', z0, z1, a, b, step=0.09); SP.rivets(z0, z1, a, b)
            else: outside(SP, 'paint', L((-4.2, -4.17, -4.0, -3.7, -3.2, 2.4, 3.0, 3.6, 4.1, 4.4), (-4.2, -3.95, -3.2, 2.4, 3.6, 4.4), (-4.2, -3.2, 2.4, 4.4)), L((0, 0.14, 0.28, 0.42, 0.56, 0.7, 0.85, 1.0, 1.15, 1.28, 1.42), (0, 0.25, 0.5, 0.75, 1.0, 1.2, 1.42), (0, 0.4, 0.8, 1.15, 1.42)))
            if not hi(): continue
            for z0, z1 in ((-2.9, -0.5), (-0.44, 1.96)):   # the wheels' doors
                SP.patch('paint', z0, z1, 0.55, 0.985, 0.008, 0.016, 0.018, 0.005, 0.08, 0.08); SP.rivets(z0, z1, 0.55, 0.985, 0.06, 0.12, out=0.008); [box('paint', SP(0.545, z, 0.004), (0.03, 0.08, 0.2), 0.01) for z in np.linspace(z0 + 0.3, z1 - 0.3, 4)]
            hatch(SP, -3.75, -3.35, 0.36, 0.6, 0.05, 0.005, 0.1, 'f'); hatch(SP, 2.5, 3.1, 0.3, 0.55, 0.05, 0.005, 0.1, 't', latches=2)
            for i in range(6): z = 2.05 + i * 0.05; P = [(u, z) for u in np.linspace(0.22, 0.4, 8)]; strap('dark', [SP(*p) for p in P], [SP.n(*p) for p in P], slab(0.026, 0.003, 0.001))

# ---- wings and tail ----------------------------------------------------------------------------------------------------------
TABLE = [(0.0, -3.7, 4.6, 1.7, 0.15), (2.4, -3.65, 4.5, 1.74, 0.15), (7.5, -3.3, 3.9, 1.88, 0.135), (13.0, -2.95, 3.2, 2.04, 0.125), (19.4, -2.6, 2.5, 2.22, 0.11)]
def sec(x, z, c, y, t): return (x, y, z), (x, y, z + c), c * t
WING = [sec(*q) for q in TABLE]
WTIP = [WING[-1], sec(19.8, -2.54, 2.36, 2.23, 0.095), sec(20.07, -2.38, 2.05, 2.237, 0.07), sec(20.2, -2.1, 1.55, 2.24, 0.035)]
def ux(x):   # how far along it the place x lies
    m = [(Vector(a) + Vector(b)) / 2 for a, b, _ in WING]; l = [0.0]
    for p, q in zip(m, m[1:]): l.append(l[-1] + (q - p).length)
    return float(np.interp(x, [q.x for q in m], l)) / l[-1]
def wing_at(x): z, c, y, t = (float(np.interp(x, [q[0] for q in TABLE], [q[k] for q in TABLE])) for k in (1, 2, 3, 4)); return sec(x, z, c, y, t)
ROOT = [sec(0.7, -4.35, 5.9, 1.70, 0.145), sec(1.5, -4.25, 5.75, 1.715, 0.17), sec(2.3, -4.0, 5.2, 1.735, 0.162), sec(3.15, -3.62, 4.42, 1.765, 0.1495)]   # the fairing where it meets the fuselage
FIN = [((0, y, z), (0, y, z + c), c * t) for y, z, c, t in ((1.6, 7.9, 6.8, 0.13), (3.2, 9.4, 5.0, 0.13), (9.3, 11.7, 2.9, 0.12))]
FTIP = [FIN[-1], ((0, 9.48, 11.9), (0, 9.48, 14.54), 0.29), ((0, 9.58, 12.2), (0, 9.58, 14.36), 0.18), ((0, 9.62, 12.6), (0, 9.62, 14.1), 0.07)]
TAILP = [((0, 2.05, 10.0), (0, 2.05, 14.4), 0.528), ((7.8, 2.193, 12.188), (7.8, 2.193, 14.305), 0.215)]
TTIP = [TAILP[-1], ((8.02, 2.197, 12.4), (8.02, 2.197, 14.2), 0.15), ((8.16, 2.199, 12.7), (8.16, 2.199, 14.02), 0.09), ((8.2, 2.2, 12.95), (8.2, 2.2, 13.85), 0.04)]
FLASH = (6.15, 7.05)   # the side's band across the fin
def fin_at(y): a, b, h = (np.interp(y, [q[0][1] for q in FIN], [f(q) for q in FIN]) for f in (lambda q: q[0][2], lambda q: q[1][2], lambda q: q[2])); return (0, y, float(a)), (0, y, float(b)), float(h)
def ray(S, up, us, cs, w, mat, o=0.0015, sq=0.02):   # a line painted on a wing along the places (us, cs)
    q = [foil_at(S, up, u, c, w) for u, c in zip(us, cs)]; strap(mat, [p + n * o for p, n in q], [n for _, n in q], slab(sq, 0.0012, 0.0004))
def wings():
    for s in (-1, 1):
        with side(s):
            if hi():
                x = lambda *q: [ux(v) for v in q]
                plated(WING, UP, x(1.0, 2.6, 4.4, 5.6, 7.5, 9.4, 10.6, 12.0, 13.6, 15.4, 17.4, 19.4), (0.06, 0.17, 0.31, 0.46, 0.60, 0.69), [(*x(3.0, 4.42), ()), (*x(5.58, 9.42), ()), (*x(10.58, 13.0), ()), (*x(13.2, 19.2), [(*x(13.6, 15.6), 0.92)])], pitch=0.17); foil('paint', WTIP, UP)
                foil('paint', ROOT, UP, m=44); [riv(*foil_at(ROOT, UP, 0.965, c, w), 0.0095) for w in (1, -1) for c in np.linspace(0.04, 0.96, 34)]
                for w in (1, -1):   # tanks' covers and fillers, the vortex blades' row ahead of the ailerons
                    for v in (3.7, 6.6, 8.4, 11.6, 14.4, 16.4): p, n = foil_at(WING, UP, ux(v), 0.38, w); X = along(p, n); lathe('paint', [(0.15, -0.01), (0.15, 0.003), (0.145, 0.0055), (0, 0.0055)], X, 40); [screw(X @ Vector((math.cos(a) * 0.128, math.sin(a) * 0.128, 0.0055)), n, 0.0085) for a in [i / 12 * math.tau for i in range(12)]]
                for v in np.linspace(13.6, 19.0, 19): p, n = foil_at(WING, UP, ux(v), 0.27, 1); box('paint', p + n * 0.018, (0.008, 0.045, 0.09), 0.002, ry(0.25))
                for v in (3.6, 6.4, 8.6, 11.4, 12.6): p, n = foil_at(WING, UP, ux(v), 0.72, -1); prism('paint', [(-0.34, 0.03), (0.42, 0.03), (0.5, -0.03), (0.3, -0.12), (-0.1, -0.13), (-0.34, -0.04)], 'x', -0.045, 0.045, 0.02, 3, M=at(p))   # the flaps' tracks
                [box('gear', foil_at(WING, UP, ux(v), 0.99)[0] + Vector((0, 0, 0.11)), (0.014, 0.014, 0.26), 0.002) for v in (16.8, 17.6, 18.4, 19.2)]; ray(WING, UP, x(*np.linspace(2.9, 13.0, 40)), [0.665] * 40, 1, 'red')
                lamp = wing_at(12.0); X = at((12.0, lamp[0][1], lamp[0][2] + 0.03)); lathe('lens', [(0.0, -0.014), (0.1, 0.004), (0.12, 0.034)], X, 28); ring('paint', (12.0, lamp[0][1], lamp[0][2] + 0.06), (0, 0, 1), 0.128, 0.014, 36, 8)
            else:
                foil('paint', L([wing_at(2.9)] + WING[2:], [wing_at(2.9), WING[3], WING[-1]], [wing_at(0.8), WING[-1]]), UP, caps=False, lv=(14, 8, 4)); foil('paint', L(WTIP, [WTIP[0], WTIP[2]], [WTIP[0], sec(20.15, -2.35, 1.95, 2.24, 0.05)]), UP, lv=(14, 8, 4))
                if kit.Q != 2: foil('paint', L(ROOT, ROOT[::3] if False else [ROOT[0], ROOT[1], ROOT[3]], ()), UP, lv=(14, 8, 4))
                if kit.Q == 0:
                    for v in (3.6, 6.4, 8.6, 11.4, 12.6): p, n = foil_at(WING, UP, ux(v), 0.72, -1); prism('paint', [(-0.34, 0.05), (0.46, 0.05), (0.42, -0.08), (-0.05, -0.13)], 'x', -0.045, 0.045, M=at(p))
def tail():
    for s in (-1, 1):
        with side(s):
            if hi(): plated(TAILP, UP, (0.06, 0.2, 0.36, 0.52, 0.68, 0.84, 1.0), (0.06, 0.24, 0.42, 0.60), [(0.13, 0.97, [(0.16, 0.42, 0.89)])], pitch=0.16); foil('paint', TTIP, UP); [box('gear', foil_at(TAILP, UP, u, 0.99)[0] + Vector((0, 0, 0.1)), (0.014, 0.014, 0.24), 0.002) for u in (0.8, 0.9, 0.98)]
            else: foil('paint', L([((0.35, 2.056, 10.1), (0.35, 2.056, 14.395), 0.51)] + TTIP, [((0.4, 2.058, 10.11), (0.4, 2.058, 14.395), 0.51), TTIP[0], TTIP[2]], [((0.3, 2.056, 10.09), (0.3, 2.056, 14.395), 0.51), TTIP[1]]), UP, lv=(12, 6, 4))
    if hi():
        plated(FIN, OUT, (0.0, 0.08, 0.2, 0.36, 0.52, 0.68, 0.84, 1.0), (0.05, 0.2, 0.36, 0.5, 0.62), [(0.2, 0.99, [(0.24, 0.5, 0.9)])], pitch=0.16); foil('paint', FTIP, OUT)
        for s in (-1, 1): text('stencil', '417', lay(Vector(foil_at(FIN, OUT, 0.56, 0.36, s)[0]) + Vector((s * 0.008, 0, 0)), (0, 0, -s), (-0.03 * s, 1, 0)), 0.8)
        return
    with own(): foil('paint', FIN, OUT, caps=False, lv=(12, 6, 4))
    foil('paint', L(FTIP, [FTIP[0], FTIP[2]], [FTIP[0], FTIP[3]]), OUT, lv=(12, 6, 4)); foil('mark', [fin_at(y) for y in FLASH], OUT, grow=L(0.012, 0.02, 0.05), lv=(12, 6, 4))

# ---- an engine: the nacelle, what's under its spinner, its exhaust; and the propeller ---------------------------------------------------
N_ = Skin([(-6.56, 0.345, 0.345, 1.32, 2.0), (-6.52, 0.44, 0.44, 1.318, 2.05), (-6.3, 0.62, 0.66, 1.3, 2.3), (-5.2, 0.7, 0.82, 1.3, 2.6), (-2.0, 0.66, 0.84, 1.36, 2.6), (1.0, 0.5, 0.56, 1.6, 2.4), (2.2, 0.27, 0.3, 1.78, 2.1), (2.55, 0.1, 0.11, 1.84, 2.0), (2.6, 0.012, 0.012, 1.845, 2.0)])
SC = Skin([(-6.3, 0.30, 0.15, 0.70, 2.8), (-6.2, 0.33, 0.18, 0.70, 2.8), (-5.4, 0.33, 0.19, 0.69, 2.8), (-4.6, 0.25, 0.14, 0.70, 2.6), (-4.0, 0.1, 0.07, 0.72, 2.2), (-3.9, 0.012, 0.012, 0.73, 2.0)])   # the oil cooler's scoop
def engine():
    e = [0.0, 0.17, 0.34, 0.52, 0.70, 0.86, 1.0]
    if hi():
        N_.shell('paint', -0.011, 0.07, 88)
        for z0, z1 in ((-6.5, -5.75), (-5.75, -4.7), (-4.7, -3.6), (-3.6, -2.4), (-2.4, -1.0), (-1.0, 0.4), (0.4, 1.6), (1.6, 2.4)):
            for s in (-1, 1):
                for a, b in zip(e, e[1:]): N_.patch('paint', z0, z1, *((a, b) if s > 0 else (-b, -a)), step=0.07); N_.rivets(z0, z1, *((a, b) if s > 0 else (-b, -a)), pitch=0.11)
        lathe('gear', [(0.40, -6.50), (0.375, -6.565), (0.30, -6.565), (0.30, -6.5)], at((0, 1.32, 0)), 56); lathe('dark', [(0.0, -6.52), (0.33, -6.52)][::-1], at((0, 1.32, 0)), 40)
        for z in (-5.72, -4.72, -3.62):   # the cowling's latches, its joint
            for s in (-1, 1): [latch(N_(s * u, z, 0.004), N_.n(s * u, z), (0, 0, 1), 1.4) for u in (0.26, 0.6)]
        for s in (-1, 1): hatch(N_, -5.45, -5.0, *((0.38, 0.5) if s > 0 else (-0.5, -0.38)), 0.05, 0.005, 0.1); hatch(N_, -3.3, -2.7, *((0.55, 0.68) if s > 0 else (-0.68, -0.55)), 0.05, 0.005, 0.1)
        # the engine's air: a wide mouth over the spinner's foot, the oil cooler's under it
        SC.shell('paint', 0.0, 0.04, 64); [SC.rivets(z0, z1, a, b, pitch=0.09) for z0, z1 in ((-6.1, -5.3), (-5.3, -4.5)) for a, b in ((0.1, 0.5), (0.5, 0.9), (-0.5, -0.1), (-0.9, -0.5))]
        prism('dark', rrect(0.50, 0.21, 0.08, 0, 0.70), 'z', -6.302, -6.298, 0.0); P = [(x, y, -6.30) for x, y in rrect(0.54, 0.25, 0.1, 0, 0.70)]; sweep('steel', [Vector(p) for p in P], circ(0.024, 10), closed=True); [box('gear', (x, 0.70, -6.304), (0.01, 0.2, 0.004), 0) for x in (-0.15, 0, 0.15)]
        P = [N_(u, -6.38, 0.006) for u in np.linspace(-0.2, 0.2, 24)]; Q = [N_.n(u, -6.38) for u in np.linspace(-0.2, 0.2, 24)]; strap('dark', P, Q, slab(0.1, 0.004, 0.001)); strap('paint', [N_(u, -6.31, 0.0) for u in np.linspace(-0.22, 0.22, 24)], [N_.n(u, -6.31) for u in np.linspace(-0.22, 0.22, 24)], slab(0.05, 0.035, 0.014))
        duct('burnt', [(0.52, 1.13, -2.35), (0.69, 1.14, -1.85), (0.735, 1.15, -0.35)], 0.155, 0.014, 0.2, 36, 'dark'); [ring('burnt', (x, y, z), (0.05, 0, 1), 0.158, 0.013, 36, 8) for x, y, z in ((0.70, 1.142, -1.5), (0.722, 1.146, -0.8))]
        P = [N_(0.44 + math.cos(a) * 0.12, -2.05 + math.sin(a) * 0.36, 0.003) for a in np.linspace(0, math.tau, 40, endpoint=False)]; Q = [N_.n(0.44 + math.cos(a) * 0.12, -2.05 + math.sin(a) * 0.36) for a in np.linspace(0, math.tau, 40, endpoint=False)]; strap('steel', P, Q, slab(0.05, 0.008, 0.003), True)
        return
    N_.low('paint', L((-6.56, -6.5, -6.3, -5.8, -5.2, -2.0, -0.4, 1.0, 1.8, 2.35, 2.6), (-6.56, -6.3, -5.2, -2.0, 1.0, 2.6), (-6.56, -5.2, -2.0, 2.6)), L([i / 7 for i in range(8)], [i / 4 for i in range(5)], (0, 0.33, 0.67, 1)), True)
    if kit.Q < 2: SC.low('paint', L((-6.3, -6.18, -5.4, -4.6, -4.0, -3.9), (-6.3, -5.4, -3.9), ()), L((0, 0.2, 0.4, 0.6, 0.8, 1), (0, 0.3, 0.7, 1), ()), True)
    if kit.Q == 0: pipe('burnt', [(0.50, 1.13, -2.35), (0.69, 1.14, -1.85), (0.735, 1.15, -0.35)], 0.155, 0.02, 9)
    if kit.Q == 1: rod('burnt', (0.62, 1.14, -2.0), (0.735, 1.15, -0.35), 0.155, 5)
def engines(): copies('engine', engine, [at((10, 0, 0)), at((5, 0, 0)), BOTH[1] @ at((5, 0, 0)), BOTH[1] @ at((10, 0, 0))])
def prop():
    if hi():
        lathe('paint', [(0, -0.86), (0.07, -0.845), (0.15, -0.785), (0.235, -0.66), (0.31, -0.48), (0.365, -0.25), (0.392, -0.05), (0.40, 0.1), (0.40, 0.13), (0, 0.13)], None, 56); ring('paint', (0, 0, -0.32), AFT, 0.351, 0.006, 52, 8); ring('steel', (0, 0, 0.11), AFT, 0.40, 0.007, 56, 8); [screw((math.cos(a) * 0.398, math.sin(a) * 0.398, 0.04), (math.cos(a), math.sin(a), 0), 0.012) for a in np.linspace(0, math.tau, 17)[:-1]]
    else: kit.lathe_as('paint', L([(0, -0.86), (0.15, -0.785), (0.31, -0.48), (0.392, -0.05), (0.40, 0.13), (0, 0.13)], [(0, -0.86), (0.25, -0.63), (0.40, 0.0), (0.40, 0.13), (0, 0.13)], [(0, -0.86), (0.40, 0.0), (0, 0.13)]), None, L(14, 8, 5))
    def blade():
        def st(r, c, th, t): a = math.radians(th); return (-c / 2 * math.cos(a), r, -c / 2 * math.sin(a)), (c / 2 * math.cos(a), r, c / 2 * math.sin(a)), t
        S = [st(0.30, 0.17, 62, 0.15), st(0.50, 0.22, 56, 0.11), st(0.85, 0.34, 46, 0.065), st(1.25, 0.39, 37, 0.042), st(1.65, 0.37, 30, 0.03), st(1.90, 0.32, 27, 0.022), st(2.02, 0.2, 26, 0.014)]
        if hi():
            foil('blade', S, FWD, 0.0, 0.9, 0, 26); foil('yellow', S, FWD, 0.9, 1.0, 0.0002, 26); foil('rubber', S, FWD, 0.10, 0.48, 0.002, 26, True, 0.0, 0.2); lathe('steel', [(0.10, 0.0), (0.10, 0.1), (0.09, 0.115)], at((0, 0.28, -0.0)) @ rx(-math.pi / 2), 28)
        else:
            with stand(): foil('blade', L(S, [S[0], S[2], S[4], S[6]], [st(0.2, 0.2, 58, 0.12), S[3], S[6]]), FWD, lv=(6, 4, 4))
    for k in range(4):
        if hi():
            with frame(rz(k * math.pi / 2)): blade()
        else: stamp('blade', blade, rz(k * math.pi / 2))

# ---- the hold ------------------------------------------------------------------------------------------------------------------
IN = lambda t, z, o=0.0: B(B.ang(t)(z), z, -WALL - o)   # a place on its wall
def fan(mat, R_, c, want): v = [p[:] for p in R_] + [tuple(c)]; put(mat, v, orient(v, [(len(R_), i, i + 1) for i in range(len(R_) - 1)], lambda m: Vector(want)))
def shell_():
    """the walls and the ceiling, the wall behind the crew, the tail's end, the opening's edges"""
    ts = np.linspace(90, -45, 31) if hi() else L((90, 66, 42, 18, -8, -30, -45), (90, 48, 4, -45), (90, 20, -45)); zs = cut([FRONT, Z0, Z2], 0.12) if hi() else L((FRONT, 4.2, Z0, 6.6, 8.2, Z1, 11.6, Z2), (FRONT, 4.2, 6.6, Z1, Z2), (0.0, 4.2, Z1, Z2)); lo = np.linspace(-45, -90, 12) if hi() else L((-45, -58, -73, -90), (-45, -66, -90), (-45, -90))
    for s in (-1, 1):
        with side(s):
            grid(B, 'liner', zs, [B.ang(t) for t in ts], -WALL, True)
            fan('liner', [IN(t, zs[0]) for t in ts], (0, IN(-45, zs[0]).y, zs[0]), AFT); fan('liner', [IN(t, Z2) for t in ts], (0, IN(-45, Z2).y, Z2), FWD)
            ze = [z for z in zs if z >= Z0]; P, I = [edge(z) for z in ze], [IN(-45, z) for z in ze]; v = [p[:] for p in P] + [p[:] for p in I]; n = len(P); put('paint', v, orient(v, [(i, i + 1, n + i + 1, n + i) for i in range(n - 1)], lambda m: Vector((-0.4, -1, 0.3))))
            if kit.Q == 2: continue
            for z, w, o in ((Z0, AFT, -0.002), (Z2, FWD, 0.002)): fan('paint', [B(B.ang(t)(z), z) for t in lo] + [Vector((0, B(1.0, z).y, z))], (0, edge(z).y + 0.05, z), w)
def fit_out():
    y = FLOOR_; z0, z1 = FRONT, Z0 + (0.0 if hi() else 0.0)
    if kit.Q == 2: box('floor', (0, y - 0.03, (0.0 + z1) / 2), (3.3, 0.06, z1)); return
    box('floor', (0, y - 0.03, (z0 + z1) / 2), (3.3, 0.06, z1 - z0), 0.004); box('floor', (0, y + 0.004, Z0 + 0.1), (3.1, 0.012, 0.3), 0.003)   # (and the plate over the hinge)
    P = [IN(t, 0.0, -0.012) for t in ((90, 78, 66, 54, 42, 34) if hi() or kit.Q == 0 else (90, 60, 34))]; lo = 1.16; P = [(p.x, p.y) for p in P if p.y > lo + 0.03] + [(1.90, lo + 0.06), (1.86, lo)]; prism('liner', P + [(-x, v) for x, v in P[::-1] if x > 1e-6], 'z', -3.95, 1.1, 0.02)   # the wing's box across the ceiling
    copies('bench', hc.bench, [M @ at((0.5, FLOOR_ - hc.FLOOR, z)) for M in BOTH for z in (3.3, 1.1, -1.1, -3.3, -5.5, -7.7)])
    for x in (-0.78, 0.78):
        if hi(): rope('steel', [(x, 1.02, -8.6), (x, 1.0, -3.0), (x, 1.0, 3.4), (x, 1.03, 8.8)], 0.009, 0.6, 6, 0.1); [tube('gear', [(x, 1.02, z), (x, 1.16 if -4 < z < 1.2 else 1.75, z)], 0.012, 0.01, 10) for z in (-8.5, -6.2, -3.7, -1.4, 0.95, 3.4, 5.6)]
        elif kit.Q == 0: rod('steel', (x, 1.02, FRONT), (x, 1.02, 9.0), 0.012, 3)
    # a load lashed down ahead: crates under a net
    with frame(at((0, FLOOR_, -7.3))):
        box('gear', (0, 0.05, 0), (2.2, 0.1, 2.0), 0.01); box('net', (0, 0.72, 0), (2.02, 1.24, 1.8), 0.09 if hi() else 0.0, None, (lambda x, y, z: (x * (1 - 0.08 * (y + 0.5)), y + 0.03 * math.sin(x * 9) * math.cos(z * 7), z * (1 - 0.08 * (y + 0.5)))) if hi() else (lambda x, y, z: (x * (1 - 0.08 * (y + 0.5)), y, z * (1 - 0.08 * (y + 0.5)))))
        if hi(): [bar('strap', [(x, 0.1, 1.0), (x * 0.96, 1.33, 0.86), (x * 0.96, 1.35, -0.86), (x, 0.1, -1.0)], 0.05, 0.006, 0.06, up=(1, 0, 0)) for x in (-0.7, 0.0, 0.7)]
    for s in (-1, 1):
        with side(s):
            for z in (-7.4, -5.0, 2.4, 4.6): box('holdlamp', (0.62, L_(1.0, 1.0, 1.0) and (IN(72, z).y - 0.09), z), (0.12, 0.05, 0.5)) if not hi() else None
            for z in (-3.0, 0.2): box('holdlamp', (0.62, 1.135, z), (0.12, 0.05, 0.5)) if not hi() else None
            p = IN(14, 5.35, 0.05); box('gear', p, (0.1, 0.34, 0.2), 0.012); box('jump', p + Vector((-0.055, 0.075, 0)), (0.02, 0.11, 0.11)) if not hi() else None
            if not hi(): continue
            lathe('red', [(0.06, 0), (0.05, 0.02), (0, 0.03)], along(p + Vector((-0.05, -0.08, 0)), (-1, 0, 0)), 24); lathe('dark', [(0.07, 0), (0.07, 0.03), (0.06, 0.03)], along(p + Vector((-0.045, 0.075, 0)), (-1, 0, 0)), 24)
            for z in (-7.4, -5.0, 2.4, 4.6): box('gear', (0.62, IN(72, z).y - 0.055, z), (0.17, 0.08, 0.58), 0.012)
            for z in (-3.0, 0.2): box('gear', (0.62, 1.155, z), (0.17, 0.05, 0.58), 0.012)
            # frames and stringers over the quilted wall, pipes and a cable run along it
            for z in [z for z in steps(FRONT + 0.3, Z2 - 0.2, 0.56)]: U = np.linspace(89.5, -44, 34); strap('liner', [IN(t, z) for t in U], [-B.n(B.ang(t)(z), z) for t in U], slab(0.07, 0.06, 0.006, -0.002)); [riv(IN(t, z, 0.06), -B.n(B.ang(t)(z), z), 0.007, 'liner') for t in U[1:-1:2]]
            for t in (74, 52, 30, 9, -22): Z = cut([FRONT + 0.05, 4.2, Z2 - 0.1], 0.2); strap('liner', [IN(t, z) for z in Z], [-B.n(B.ang(t)(z), z) for z in Z], slab(0.04, 0.034, 0.004, -0.002))
            for t, r, m in ((36, 0.022, 'gear'), (39.5, 0.016, 'olive'), (42.5, 0.012, 'steel')): sweep(m, [IN(t, z, 0.075) for z in cut([FRONT + 0.05, 4.2, Z1], 0.25)], circ(r, 12))
            for z in (-8.2, -2.2, 4.75): p = IN(0, z, 0.12); lathe('red', [(0, -0.2), (0.06, -0.19), (0.068, -0.17), (0.068, 0.14), (0.04, 0.18), (0, 0.19)], along(p, UP), 28); box('gear', p + Vector((0, 0.21, 0)), (0.05, 0.05, 0.09), 0.008)
            zd = Z0 + 1.2; q0, q1 = IN(-6, Z0 + 0.35, 0.09), IN(-36, zd + 0.7, 0.06); cyl('gear', q0, q0.lerp(q1, 0.62), 0.055, None, 26, 0.006); cyl('steel', q0.lerp(q1, 0.6), q1, 0.03, None, 20, 0.003)   # the ramp's ram
    if not hi(): return
    # rollers between rails, lashing rings, the wall's door
    for x in (-1.12, -0.42, 0.42, 1.12):
        for e in (-0.09, 0.09): box('gear', (x + e, y + 0.012, (z0 + z1) / 2), (0.02, 0.03, z1 - z0 - 0.3), 0.003)
        for z in steps(z0 + 0.25, z1 - 0.25, 0.24): cyl('steel', (x - 0.078, y + 0.012, z), (x + 0.078, y + 0.012, z), 0.024, None, 14, 0.003)
    for x in (-0.77, 0.0, 0.77):
        for z in steps(z0 + 0.5, z1 - 0.4, 0.95): lathe('steel', [(0.07, 0), (0.07, 0.005), (0.055, 0.008), (0.05, 0.001), (0, 0.001)], along((x, y, z), UP), 28); ring('steel', (x, y + 0.006, z), (0, 1, 0.3), 0.037, 0.008, 26, 8)
    [box('dark', (0, y + 0.0005, z), (3.2, 0.001, 0.008), 0) for z in steps(z0 + 1.35, z1 - 1.2, 1.35)]; [box('yellow', (x, y + 0.0012, (z0 + z1) / 2), (0.05, 0.002, z1 - z0 - 0.1), 0) for x in (-1.33, 1.33)]
    z = FRONT; prism('gear', rrect(0.92, 1.86, 0.1, 0, -0.55), 'z', z, z + 0.025, 0.004, 2, [rrect(0.82, 1.76, 0.07, 0, -0.55)]); prism('liner', rrect(0.80, 1.74, 0.06, 0, -0.55), 'z', z, z + 0.02, 0.006); handle((0.3, -0.45, z + 0.02), (0.3, -0.65, z + 0.02), AFT, 0.05, 0.011, 'steel')
    for s in (-1, 1): box('gear', (s * 1.15, 0.35, z + 0.08), (0.7, 0.9, 0.16), 0.02); [box('dark', (s * 1.15, 0.35 + (j - 3) * 0.12, z + 0.161), (0.6, 0.006, 0.004), 0) for j in range(7)]; box('olive', (s * 1.1, -0.7, z + 0.1), (0.5, 0.36, 0.2), 0.02)
def hold():
    k = len(kit.PARTS); shell_()
    if kit.Q == 0:   # its walls' straight foot reaches the floor (a line of sky showed between them)
        for p in kit.PARTS[k:]: v = p['v']; v[(v[:, 2] < 4.85) & (v[:, 1] > -1.5) & (v[:, 1] < -1.44) & ((np.abs(np.abs(v[:, 0]) - 1.58) < 0.03) | (v[:, 2] < -8.98)), 1] = -1.56
    fit_out()

# ---- the ramp and the door over it: each about its hinge, shut -------------------------------------------------------------------------
def ramp():
    ts = np.linspace(-45, -90, 14) if hi() else L((-45, -58, -73, -90), (-45, -66, -90), (-45, -90)); zs = cut([Z0, Z1], 0.09) if hi() else L((Z0, 5.7, 6.6, 7.9, Z1), (Z0, 6.6, Z1), (Z0, 7.6, Z1)); f = [B.ang(t) for t in ts]
    for s in (-1, 1):
        with side(s):
            with frame(at(-Vector(RAMP))):
                grid(B, 'paint', zs, f, -0.011 if hi() else 0.0)
                E = [edge(z, -0.004) for z in zs]; v = [p[:] for p in E] + [(0, p.y, p.z) for p in E]; n = len(E); put('floor', v, orient(v, [(i, i + 1, n + i + 1, n + i) for i in range(n - 1)], lambda m: Vector(UP)))   # its deck
                fan('paint', [B(g(Z1), Z1) for g in f], (0, edge(Z1).y, Z1), AFT); fan('paint', [B(g(Z0), Z0) for g in f], (0, edge(Z0).y, Z0), FWD)
                if hi():
                    for z0, z1 in ((Z0, 6.05), (6.05, 7.3), (7.3, 8.55), (8.55, Z1)): B.run(z0, z1, (-45, -66, -90))
                    P = [edge(z, -0.02) + Vector((-0.045, 0.05, 0)) for z in cut([Z0 + 0.3, Z1 - 0.05], 0.2)]; sweep('paint', P, flat(0.07, 0.13))
                    [riv(p + Vector((-0.036, 0.0, 0.0)), (-1, 0, 0), 0.009) for p in P]
                elif kit.Q == 0: a, b, c = (edge(z, -0.02) + Vector((-0.045, 0.045, 0)) for z in (Z0 + 0.3, 7.3, Z1 - 0.05)); hc.rail_(a, b, 0.08, 0.14); hc.rail_(b, c, 0.08, 0.14)
    d = lambda x, z, o=0.0: Vector((x, edge(z, -0.004).y + o, z)) - Vector(RAMP); lean = lambda z: -math.atan2(edge(z + 0.1).y - edge(z - 0.1).y, 0.2)
    if kit.Q == 2: return
    for x in (-0.76, 0.0, 0.76): box('floor', d(x, Z1, -0.03) + Vector((0, 0.05, 0.14)), (0.72, 0.03, 0.34), 0.006, rx(lean(9.6) + 0.12))   # three toe plates at its end
    if kit.Q == 0:
        for z in (6.0, 7.2, 8.4, 9.4): box('gear', d(0, z, 0.012), (2.0, 0.035, 0.06), 0, rx(lean(z)))
    if not hi(): return
    for x in (-1.02, -0.38, 0.38, 1.02):
        for e in (-0.09, 0.09): sweep('gear', [d(x + e, z, 0.014) for z in cut([Z0 + 0.3, Z1 - 0.1], 0.3)], flat(0.02, 0.03))
        for z in steps(Z0 + 0.4, Z1 - 0.2, 0.24): cyl('steel', d(x - 0.078, z, 0.014), d(x + 0.078, z, 0.014), 0.024, None, 14, 0.003)
    for z in (6.0, 7.2, 8.4, 9.4): box('gear', d(0, z, 0.010), (2.0, 0.03, 0.055), 0.006, rx(lean(z)))
    for x in (-0.7, 0.0, 0.7):
        for z in (5.6, 6.6, 7.8, 8.9): lathe('steel', [(0.07, 0), (0.07, 0.005), (0.055, 0.008), (0.05, 0.001), (0, 0.001)], along(d(x, z), (0, 1, math.tan(lean(z)))), 28); ring('steel', d(x, z, 0.008), (0, 1, 0.1), 0.037, 0.008, 26, 8)
    for s in (-1, 1):
        for z in steps(5.3, 9.3, 0.5): box('yellow', d(s * (edge(z).x - 0.16), z, 0.003), (0.06, 0.003, 0.25), 0, rx(lean(z)))
    [screw(d(x, z, 0.001), UP, 0.009, 'steel') for x in (-1.2, -0.55, 0.2, 0.55, 1.2) for z in steps(5.1, 9.6, 0.3) if abs(x) < edge(z).x - 0.12]
    for x in (-1.0, -0.5, 0.0, 0.5, 1.0): cyl('gear', d(x - 0.14, Z0) * 1.0 + Vector((0, -0.35 + 0.05 * abs(x), 0.0)), d(x + 0.14, Z0) + Vector((0, -0.35 + 0.05 * abs(x), 0.0)), 0.035, None, 20, 0.004)   # its hinges
    for x in (-0.76, 0.0, 0.76): hinge(d(x - 0.34, Z1 - 0.02, 0.006), d(x + 0.34, Z1 - 0.02, 0.006), UP, 0.016, 9, 'gear')
def door():
    ts = np.linspace(-45, -90, 14) if hi() else L((-45, -58, -73, -90), (-45, -66, -90), (-45, -90)); zs = cut([Z1, Z2], 0.09) if hi() else L((Z1, 10.7, 11.6, 12.3, Z2), (Z1, 11.6, Z2), (Z1, Z2)); f = [B.ang(t) for t in ts]; w = 0.09
    for s in (-1, 1):
        with side(s):
            with frame(at(-Vector(DOOR))):
                grid(B, 'paint', zs, f, -0.011 if hi() else 0.0); grid(B, 'liner', zs, f, -w, True)
                for P, I, wn in (([edge(z) for z in zs], [edge(z, -w) for z in zs], (1, 0.6, 0)), ([B(g(Z1), Z1) for g in f], [B(g(Z1), Z1, -w) for g in f], FWD)): v = [p[:] for p in P] + [p[:] for p in I]; n = len(P); put('paint', v, orient(v, [(i, i + 1, n + i + 1, n + i) for i in range(n - 1)], lambda m, wn=wn: Vector(wn)))
                if not hi(): continue
                for z0, z1 in ((Z1, 10.9), (10.9, 12.0), (12.0, Z2)): B.run(z0, z1, (-45, -67, -90))
                for z in steps(Z1 + 0.12, Z2 - 0.12, 0.42): U = np.linspace(-46, -89.5, 16); strap('liner', [B(B.ang(t)(z), z, -w) for t in U], [-B.n(B.ang(t)(z), z) for t in U], slab(0.07, 0.07, 0.006, -0.002)); [riv(B(B.ang(t)(z), z, -w - 0.07), -B.n(B.ang(t)(z), z), 0.007, 'liner') for t in U[1:-1:2]]
                Z = cut([Z1 + 0.05, Z2 - 0.05], 0.2); strap('liner', [B(B.ang(-67)(z), z, -w) for z in Z], [-B.n(B.ang(-67)(z), z) for z in Z], slab(0.05, 0.05, 0.005, -0.002))
                P = [B(g(Z1), Z1 - 0.004, -w / 2) for g in f]; strap('rubber', P, [Vector(FWD)] * len(P), bead(0.02))

def parts():
    with joint('body'): fuselage(); flank(); fittings(); sponson(); wings(); tail(); engines()
    with joint('hold'): hold()
    with joint('ramp'): ramp()
    with joint('door'): door()
    with joint('prop'): prop()
def build(): parts(); return kit.finish()

PLAIN = dict(dome=(0.03, 0.03, 0.032, 0.5, 0), liner=(0.19, 0.2, 0.18, 0.8, 0), floor=(0.13, 0.13, 0.12, 0.6, 0.1), web=(0.2, 0.02, 0.015, 0.9, 0), pane=(0.02, 0.03, 0.045, 0.06, 0), glazed=(0.16, 0.175, 0.115, 0.55, 0), mark=(0.3, 0.36, 0.44, 0.6, 0), burnt=(0.09, 0.08, 0.07, 0.5, 0.6), blade=(0.03, 0.03, 0.03, 0.6, 0), yellow=(0.6, 0.37, 0.03, 0.6, 0), white=(0.6, 0.6, 0.57, 0.5, 0), lens=(0.6, 0.6, 0.55, 0.1, 0), holdlamp=(0.8, 0.8, 0.7, 0.2, 0), jump=(0.1, 0.7, 0.2, 0.2, 0))
def dress(P, give=None):
    """the cargo helicopter's materials (its quilt, webbing and floor), the bomber's soot behind its exhausts, a black radome"""
    if not hasattr(P, 'transport'):
        def soot(t):
            x, y, z = t.xyz(t.pos()); h, z = z, t.mul(y, -1.0); ax = t.m('ABSOLUTE', x); d = lambda c: t.step(t.m('ABSOLUTE', t.m('SUBTRACT', ax, c)), 0.62, 0.05)
            body = t.n('Attribute', attribute_type='OBJECT', attribute_name='sooty').outputs['Fac']
            return t.mul(t.mul(t.mul(t.sat(t.add(d(5.72), d(10.72))), body), t.mul(t.step(z, -0.9, 0.0), t.step(z, 3.0, 0.9))), t.mul(t.step(h, 2.05, 1.7), t.step(t.noise(1.0, 5, 0.7, t.pos((7, 0.8, 7))), 0.3, 0.7, 0.3, 0.92)))
        d = P.dress; P.dress = lambda *a: None; hc.dress(P, None, dict(body=7.0, hold=7.0, ramp=7.0, door=7.0, prop=7.0), soot); P.dress = d; P.transport = base = P.surface
        def surface(t, n):
            if n == 'dome': f = t.noise(5, 5, 0.6); return P.weather(t, t.mix(f, (0.026, 0.027, 0.028), (0.042, 0.042, 0.042)), None, t.add(0.42, t.mul(f, 0.16)), 0.0, 0.0, wear=0.35, primer=(0.12, 0.12, 0.11), streaks=0.7, rust=0.0, dust=0.3)
            if n in ('mark', 'holdlamp', 'jump'): return (0.32, 0.36, 0.42), 0.0, 0.55, 0.0, 0.0
            return base(t, n)
        P.surface = surface
    import bpy
    for o in bpy.context.scene.objects:
        if 'joint' in o: o['sooty'] = 1.0 if o['joint'] == 'body' else 0.0
    P.dress(give)
def assemble(by, B_, open_=1.0):
    """its parts at their joints, the ramp down, for a picture (B_: the game's axes to Blender's)"""
    import bpy
    def place(j, M, first=True):
        for o in by.get(j, ()):
            c = o if first else o.copy()
            if not first: bpy.context.scene.collection.objects.link(c)
            c.matrix_world = B_ @ M @ B_.inverted()
    for i, p in enumerate(PROPS): place('prop', at(p) @ rz((1 if p[0] > 0 else -1) * 0.4 + i), i == 0)
    place('ramp', at(RAMP) @ rx(OPEN[0] * open_)); place('door', at(DOOR) @ rx(OPEN[1] * open_))

if __name__ == '__main__':
    from air import save
    save(build)
