"""The Vael's HC-40 HAULER at full detail: the original it's baked from, as heli.py is the AH-9's; hc.py has what it shares with
the Kessar's. The design is build_transport's in build_models.py: a long box fuselage with rounded corners and a glazed nose,
the forward rotor's pylon over the cockpit, the tall one aft with an engine each side, a tunnel for the shaft between them,
fuel sponsons, four legs (twin wheels forward), five square windows a side. Its outline and its joints are the game's
(writeNewVehicle, type 7, in public/js/models.js; the hitboxes in shared/vehicles.js)."""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from hc import *
from helib import wheel, louvres
import kit

MAIN, CAMO, DENS = 'body', 'vael', {'blade': 0.5, 'hub': 0.9, 'liner': 0.42, 'floor': 0.6, 'web': 0.6}
JOINTS = {'body': (0, 0, 0), 'ramp': RAMP, 'hub': HUB_F, 'blade': HUB_F}

class K: pass
B = K.BODY = Hull([(-7.09, 0.012, 0.012, 1.93, 2.0), (-7.082, 0.13, 0.14, 1.93, 2.0), (-7.05, 0.33, 0.35, 1.92, 2.05), (-6.98, 0.56, 0.58, 1.89, 2.2), (-6.88, 0.79, 0.77, 1.86, 2.5), (-6.65, 1.06, 1.0, 1.84, 3.0), (-6.2, 1.3, 1.15, 1.83, 3.8), (-5.6, 1.42, 1.22, 1.83, 4.6), (-4.8, 1.44, 1.24, 1.84, 5.0), (3.6, 1.44, 1.24, 1.84, 5.0), (4.4, 1.44, 1.22, 1.86, 5.0),
                   (4.9, 1.43, 1.21, 1.86, 5.0), (5.4, 1.4, 1.2, 1.86, 5.0), (5.8, 1.34, 1.18, 1.87, 5.0), (6.2, 1.24, 1.14, 1.89, 4.4), (6.33, 1.13, 1.05, 1.92, 3.8), (6.41, 0.96, 0.9, 1.96, 3.4), (6.44, 0.8, 0.76, 1.99, 3.2)])
W12, W52, S40, S8, C60 = B.ang(12), B.ang(52), B.ang(40), B.ang(-8), B.ang(-58)
K.PANES = [(-6.86, -6.6, 0.0, W52), (-6.86, -6.6, W52, W12), (-6.6, -6.02, 0.0, W52), (-6.6, -6.02, W52, W12), (-5.98, -5.56, S40, S8), (-5.56, -4.88, S40, S8), (-6.82, -6.24, C60, 0.975)]
E_ = [0.0, 0.155, Y(2.70), Y(1.72), Y(1.05), 0.86, 1.0]
K.BAYS = [(-7.0885, -7.045, [0.0, 1.0]), (-7.045, -6.86, [0.0, W12]), (-7.045, -6.43, [W12, 0.6, 0.78, 1.0]), (-6.43, -6.0, [W12, 0.6, 0.76, 1.0]), (-6.0, -5.44, [0.0, 0.14, S40]), (-5.44, -4.85, [0.0, 0.14, S40]), (-6.0, -5.44, [S8, 0.76, 1.0]), (-5.44, -4.85, [S8, 0.76, 1.0]), (-4.85, -4.35, E_), (-4.35, -3.55, [0.0, 0.155, Y(2.70), None, Y(1.05), 0.86, 1.0]),
          (-3.55, -3.25, E_), (-3.25, -1.95, E_), (-1.95, -0.65, E_), (-0.65, 0.65, E_), (0.65, 1.95, E_), (1.95, 3.25, E_), (3.25, 4.4, E_), (4.4, 5.05, [0.0, 0.155, Y(2.70), Y(1.72), B.f0]), (5.05, 5.65, [0.0, 0.155, Y(2.70), B.f0]), (5.65, 6.2, [0.0, 0.155, B.f0]), (6.2, 6.435, [0.0, B.f0])]
K.RIBS = [-2.82, -2.38, -1.52, -1.08, -0.22, 0.22, 1.08, 1.52, 2.38, 2.82, 3.65, 4.02, 5.35, 5.92]
K.ZS = (-7.09, -7.075, -7.03, -6.96, -6.86, -6.74, -6.6, -6.4, -6.2, -6.0, -5.72, -5.44, -5.12, -4.8, -4.35, -3.55, -1.95, 0.0, 1.95, 3.6, 4.4, 5.0, 5.5, 5.85, 6.2, 6.33, 6.41, 6.44)
K.MARKS = [(-5.8, -5.0, 0.93, 1.23), (-4.8, -4.4, 1.5, 1.72), (4.45, 4.98, 2.0, 2.5)]
WIN = (-2.6, -1.3, 0.0, 1.3, 2.6)   # the windows' places, their middle at y 2.2

FP = Hood([(-6.0, 0.012, 0.012, 2.96, 2.0), (-5.985, 0.10, 0.07, 2.96, 2.0), (-5.92, 0.25, 0.19, 2.96, 2.0), (-5.75, 0.41, 0.37, 2.96, 2.05), (-5.45, 0.54, 0.54, 2.96, 2.1), (-5.1, 0.61, 0.635, 2.96, 2.15), (-4.7, 0.62, 0.64, 2.96, 2.15), (-4.3, 0.57, 0.55, 2.96, 2.15), (-3.9, 0.47, 0.42, 2.96, 2.3), (-3.55, 0.385, 0.325, 2.96, 2.8), (-3.4, 0.37, 0.305, 2.96, 3.2)], 0.2)
TUN = Hood([(-3.44, 0.35, 0.29, 2.96, 3.6), (3.3, 0.35, 0.29, 2.96, 3.6), (3.6, 0.35, 0.29, 2.96, 3.6)], 0.15)
AP = Hood([(3.1, 0.012, 0.012, 3.0, 2.0), (3.115, 0.12, 0.10, 3.0, 2.0), (3.2, 0.29, 0.30, 3.0, 2.0), (3.4, 0.44, 0.58, 3.0, 2.05), (3.75, 0.58, 0.96, 3.0, 2.1), (4.2, 0.69, 1.38, 3.0, 2.15), (4.65, 0.735, 1.63, 3.0, 2.2), (5.2, 0.74, 1.70, 3.0, 2.2), (5.7, 0.735, 1.61, 3.0, 2.2), (6.1, 0.68, 1.33, 3.0, 2.15), (6.42, 0.56, 0.92, 3.0, 2.1), (6.62, 0.42, 0.54, 3.0, 2.05), (6.73, 0.25, 0.25, 3.0, 2.0), (6.765, 0.10, 0.09, 3.0, 2.0), (6.77, 0.012, 0.012, 3.0, 2.0)], 0.26)
NAC = Skin([(2.98, 0.335, 0.335, 3.15, 2.05), (3.06, 0.352, 0.352, 3.15, 2.1), (3.3, 0.362, 0.36, 3.15, 2.2), (4.9, 0.36, 0.358, 3.15, 2.2), (5.25, 0.315, 0.315, 3.15, 2.1), (5.5, 0.245, 0.245, 3.15, 2.0), (5.56, 0.226, 0.226, 3.15, 2.0)], 1.12)
SPON = Skin([(-3.24, 0.012, 0.012, 0.97, 2.0), (-3.23, 0.07, 0.07, 0.97, 2.0), (-3.18, 0.15, 0.16, 0.97, 2.2), (-3.05, 0.26, 0.275, 0.975, 2.5), (-2.8, 0.335, 0.345, 0.98, 3.0), (-2.4, 0.345, 0.355, 0.98, 3.2), (2.35, 0.345, 0.355, 0.98, 3.2), (2.75, 0.33, 0.34, 0.98, 3.0), (3.02, 0.25, 0.26, 0.985, 2.6), (3.15, 0.14, 0.15, 0.99, 2.2), (3.195, 0.06, 0.06, 0.99, 2.0), (3.2, 0.012, 0.012, 0.99, 2.0)], 1.5)

def windows():
    for s in (-1, 1):
        with side(s):
            for z in WIN:
                u = B.by(2.2, z); p = B(u, z); X = lay(p, FWD, UP)
                with frame(X):
                    if hi():
                        prism('paint', rrect(0.43, 0.43, 0.07), 'z', -0.012, 0.0145, 0.005, 3, [rrect(0.325, 0.325, 0.045)]); prism('pane', rrect(0.335, 0.335, 0.05), 'z', -0.006, 0.003, 0.0)
                        q = [(x, y, 0.004) for x, y in rrect(0.318, 0.318, 0.042)]; strap('rubber', q, [(0, 0, 1)] * len(q), bead(0.0085), True); [screw((x, y, 0.0148), (0, 0, 1), 0.0062) for x, y in ring_pts(rrect(0.38, 0.38, 0.055), 0.068)]; [rivet((x, y, 0.002), (0, 0, 1), 0.0052) for x, y in ring_pts(rrect(0.47, 0.47, 0.08), 0.05)]
                    else:
                        if kit.Q == 0: prism('paint', rrect(0.43, 0.43, 0.07, k=1), 'z', -0.01, 0.0145)
                        P = rrect(0.33, 0.33, 0.045, k=L(2, 1, 1)); o = L(0.0215, 0.012, -0.03); tri([(x, y, o) for x, y in P], [tuple(range(len(P)))], (0, 0, 1), 'pane')

def details():
    """what's fixed to the fuselage: hatches, steps, handles, wipers, probes, aerials, lamps"""
    for s in (-1, 1):
        with side(s):
            wiper(B, 0.10, -6.99, 0.22, -6.80, 0.02, 0.17)   # (and the pitot tubes under it)
            P = [B(0.42, -6.95, -0.02), B(0.42, -6.95, 0.05), B(0.42, -6.95, 0.05) + Vector((0, 0.01, -0.24))]
            if hi(): tube('gear', P, 0.013, 0.04, 16); lathe('steel', [(0.0135, 0), (0.0115, 0.06), (0.008, 0.066), (0.0075, 0.04)], along(P[2], P[2] - P[1]), 18); lathe('gear', [(0.034, -0.004), (0.034, 0.005), (0.018, 0.012)], along(B(0.42, -6.95), B.n(0.42, -6.95)), 22)
            elif kit.Q < 2: rod('gear', B(0.42, -6.95, -0.09), P[1], 0.014, 4); rod('gear', P[1], P[2] + Vector((0, 0.003, -0.05)), 0.0135, 4)
            for z, w in ((-4.7, 0.16), (-4.56, 0.16)):   # steps let into the side, a grab handle over them
                for y in (1.32, 1.92): 
                    if hi() and z == -4.7: e = (0.075, 0.05); B.patch('dark', z - e[0], z + e[0], Y(y + e[1]), Y(y - e[1]), 0.0006, 0, 0.004, 0.0005, 0.03, 0.02); q, m = B.way(z - e[0], z + e[0], Y(y + e[1]), Y(y - e[1]), 0.02); strap('paint', q, m, slab(0.013, 0.005), True)
            a = B(B.by(2.34, -4.62), -4.62); handle(a, B(B.by(2.02, -4.62), -4.62), OUT, 0.055, 0.0105, 'gear')
            for z in (-3.44,): handle(B(B.by(2.45, z), z), B(B.by(1.85, z), z), OUT, 0.055, 0.0105, 'gear')
            if not hi(): continue
            hatch(B, -6.72, -6.3, 0.62, 0.72, 0.03, fast=0.09); hatch(B, -5.86, -5.5, 0.79, 0.9, 0.03, hinged='t', latches=2, fast=0); hatch(B, -5.3, -4.95, 0.79, 0.9, 0.03, fast=0.1); hatch(B, -3.1, -2.75, 0.17, 0.235, 0.03, fast=0.1)
            for z in (-1.7, 0.9): hatch(B, z, z + 0.7, 0.04, 0.135, 0.04, fast=0.13)
            hatch(B, 3.5, 4.1, Y(1.62), Y(1.18), 0.05, hinged='t', latches=3, fast=0); hatch(B, 4.55, 4.95, 0.045, 0.14, 0.04, fast=0.11); hatch(B, -4.78, -4.44, 0.87, 0.97, 0.03, fast=0.1)
            louvres(lay(B(B.by(1.16, -3.42), -3.42), FWD, UP), 0.15, 0.17, 6)
            for y, z in ((2.62, -2.0), (2.62, 1.0), (2.62, 3.8), (1.5, 3.45)): u = B.by(y, z); p, n = B(u, z), B.n(u, z); lathe('gear', [(0.03, -0.002), (0.03, 0.006), (0.022, 0.010)], along(p, n), 24); lathe('lens', [(0.023, 0.008), (0.012, 0.015), (0, 0.017)], along(p, n), 20)   # formation lamps
            for z in (-3.0, 3.35): u = B.by(0.72, z); p, n = B(u, z), B.n(u, z); lathe('gear', [(0.05, -0.004), (0.05, 0.006), (0.036, 0.012), (0.018, 0.012), (0.018, -0.004)], along(p, n), 28); eye(p, n, FWD, 0.03, 0.009, 'gear')   # tie-down points
            for y in (1.62, 1.86): lathe('steel', [(0.034, -0.002), (0.034, 0.003), (0.028, 0.0045), (0.006, 0.0045), (0.005, -0.002)], along(B(B.by(y, -6.1), -6.1), B.n(B.by(y, -6.1), -6.1)), 26)   # static ports
    lampseat(B(1.0, -5.75), (0, -1, -0.12), 0.11)
    # a long wire's rail down the left flank
    with own():
        P = [Vector((-1.40, 2.56, -2.95)), Vector((-1.56, 2.56, -2.95)), Vector((-1.56, 2.56, 3.05)), Vector((-1.40, 2.56, 3.05))]
        if hi(): tube('gear', P, 0.0115, 0.06, 16); [(tube('gear', [(-1.42, 2.56, z), (-1.548, 2.56, z)], 0.008, 0.01, 10), lathe('gear', [(0.03, 0), (0.03, 0.005), (0.012, 0.012)], along((-1.43, 2.56, z), (-1, 0, 0)), 20)) for z in (-1.45, 0.05, 1.55)]
        elif kit.Q == 0: [rod('gear', p, q, 0.0125, 4) for p, q in zip(P, P[1:])]; [rod('gear', (-1.42, 2.56, z), (-1.56, 2.56, z), 0.010, 3) for z in (-1.45, 0.05, 1.55)]

def pylons():
    fairing(FP, [(-5.985, -5.6, [0, 0.5, 1]), (-5.6, -4.98, [0, 0.42, 0.95]), (-4.98, -4.3, [0, 0.42, 0.95]), (-4.3, -3.41, [0, 0.42, 0.95])], ((-6.0, -5.95, -5.84, -5.66, -5.4, -5.1, -4.75, -4.4, -4.05, -3.7, -3.4), (-6.0, -5.85, -5.45, -4.9, -4.2, -3.4), (-6.0, -5.55, -4.6, -3.4)), ((0, 0.12, 0.24, 0.36, 0.48, 0.6, 0.72, 0.84), (0, 0.22, 0.45, 0.68, 0.86), (0, 0.4, 0.85)))
    fairing(TUN, [(-3.42, -2.3, [0, 0.36, 0.94]), (-2.3, -1.2, [0, 0.36, 0.94]), (-1.2, -0.1, [0, 0.36, 0.94]), (-0.1, 1.0, [0, 0.36, 0.94]), (1.0, 2.1, [0, 0.36, 0.94]), (2.1, 3.3, [0, 0.36, 0.94])], ((-3.44, 0.0, 3.6), (-3.44, 3.6), (-3.44, 3.6)), ((0, 0.27, 0.37, 0.47, 0.62, 0.88), (0, 0.33, 0.45, 0.88), (0, 0.4, 0.88)))
    fairing(AP, [(3.12, 3.6, [0, 0.45, 0.96]), (3.6, 4.15, [0, 0.38, 0.68, 0.96]), (4.15, 4.75, [0, 0.24, 0.5, 0.76, 0.96]), (4.75, 5.4, [0, 0.24, 0.5, 0.76, 0.96]), (5.4, 6.0, [0, 0.24, 0.5, 0.76, 0.96]), (6.0, 6.42, [0, 0.35, 0.68, 1.0]), (6.42, 6.76, [0, 0.5, 1.0])],
            ((3.1, 3.14, 3.25, 3.45, 3.75, 4.15, 4.6, 5.2, 5.7, 6.1, 6.215, 6.42, 6.62, 6.73, 6.77), (3.1, 3.22, 3.6, 4.2, 5.2, 6.05, 6.215, 6.5, 6.77), (3.1, 3.5, 4.5, 5.7, 6.45, 6.77)), ((0, 0.08, 0.18, 0.3, 0.42, 0.54, 0.66, 0.78, 0.88, 0.94, 1), (0, 0.13, 0.32, 0.54, 0.76, 0.9, 1), (0, 0.3, 0.72, 1)), marks=[(4.7, 5.75, 3.5, 3.95)])
    # the walkway on the tunnel; the masts
    prism('grip', rrect(0.44, 6.5, 0.05, 0, -0.06, 2), 'y', 3.246 if hi() else 3.2, 3.2545, 0.001)
    copies('mast', mast, [at(HUB_F), at(HUB_R)])
    for z, h, w in ((-2.55, 0.34, 0.30), (1.15, 0.34, 0.30)):   # blade aerials on it
        with stand(1): foil('gear', [((0, 3.24, z), (0, 3.24, z + w), 0.028), ((0, 3.25 + h, z + 0.13), (0, 3.25 + h, z + w - 0.04), 0.014)], OUT)
    # the wire from pylon to pylon, on its posts
    P = [Vector((0.12, 3.40, -3.55)), Vector((0.12, 3.52, 0.0)), Vector((0.12, 3.62, 3.62))]
    if hi(): sweep('gear', [P[0].lerp(P[1], t) for t in np.linspace(0, 1, 6)][:-1] + [P[1].lerp(P[2], t) for t in np.linspace(0, 1, 6)], circ(0.0062, 10)); [lathe('gear', [(0.022, -0.02), (0.022, 0.0), (0.012, 0.012), (0.012, 0.034), (0.017, 0.038), (0.012, 0.042), (0, 0.044)], along(p, d), 16) for p, d in ((P[0] - Vector((0, 0.05, 0)), UP), (P[2], (0, 0.3, -1)))]; cyl('gear', (0.12, 3.24, 0), (0.12, 3.53, 0), 0.010, None, 12, 0.002)
    elif kit.Q == 0: rod('gear', P[0] - Vector((0, 0.03, 0.03)), P[1], 0.008, 3); rod('gear', P[1], P[2] + Vector((0, 0.01, 0.1)), 0.008, 3); rod('gear', (0.12, 3.24, 0), (0.12, 3.53, 0), 0.011, 3)
    for s in (-1, 1):
        with side(s):
            # work platforms let down from the aft pylon's side (shut), the steps up to them, the hot air's way out
            if not hi(): continue
            hatch(AP, 4.22, 4.7, 0.53, 0.72, 0.05, hinged='b', latches=3, fast=0); hatch(AP, 4.84, 5.32, 0.53, 0.72, 0.05, hinged='b', latches=3, fast=0); hatch(AP, 5.46, 5.92, 0.53, 0.72, 0.05, fast=0.12); hatch(FP, -4.9, -4.42, 0.47, 0.8, 0.05, hinged='b', latches=3, fast=0); hatch(FP, -5.52, -5.08, 0.47, 0.8, 0.05, fast=0.11)
            for z, u in ((4.4, 0.37), (5.7, 0.37)): louvres(lay(AP(u, z), FWD, AP(u - 0.02, z) - AP(u + 0.02, z)), 0.30, 0.20, 7)
            for z0 in (-3.36, -2.24, -1.14, -0.04, 1.06, 2.16): [hinge(TUN(0.365, z0 + a, 0.004), TUN(0.365, z0 + a + 0.16, 0.004), (0.6, 1, 0), 0.0065, 5) for a in (0.12, 0.72)]; [latch(TUN(0.80, z0 + a), OUT, (0, -1, 0), 0.9) for a in (0.2, 0.8)]
            u = np.linspace(0, 0.9, 30); [strap('paint', [sk(q, z) for q in u], [sk.n(q, z) for q in u], slab(0.06, 0.004)) for sk, z in ((FP, -3.43), (AP, 4.75))]
    if hi():   # the tail lamp and the auxiliary engine's pipe under it
        X = along(AP(0.0, 6.66), AP.n(0.0, 6.66)); lathe('gear', [(0.055, -0.01), (0.055, 0.02), (0.046, 0.026), (0.042, 0.02)], X, 30); lathe('redlens', [(0.043, 0.02), (0.036, 0.045), (0.018, 0.058), (0, 0.06)], X, 28)
    duct('burnt', [(0.30, 3.30, 6.2), (0.36, 3.30, 6.62), (0.42, 3.28, 6.78)], 0.075, 0.006, 0.12, 30) if hi() else kit.lathe_as('burnt', L([(0.074, 0), (0.074, 0.42), (0.066, 0.42), (0.066, 0.30), (0, 0.30)], [(0.075, 0), (0.075, 0.42), (0, 0.42)], [(0.075, 0), (0, 0.42)]), along((0.33, 3.30, 6.38), (0.2, -0.05, 1)), L(12, 6, 4))

def engines():
    for s in (-1, 1):
        with side(s):
            x, y = 1.12, 3.15
            pod(NAC, [(3.0, 3.42, (0, 0.5, 1.0, 1.5, 2.0)), (3.42, 4.12, (-0.2, 0.2, 0.74, 1.8)), (4.12, 4.84, (-0.2, 0.2, 0.74, 1.8)), (4.84, 5.26, (0, 0.5, 1.0, 1.5, 2.0)), (5.26, 5.55, (0, 1.0, 2.0))],
                ((2.98, 3.06, 3.3, 4.9, 5.1, 5.25, 5.4, 5.5, 5.56), (2.98, 3.2, 4.9, 5.3, 5.56), (2.98, 4.9, 5.56)), ((0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875, 1), (0, 0.25, 0.5, 0.75, 1), (0, 0.34, 0.67, 1)))
            # its mount on the pylon's side, the shaft's housing ahead of that
            foil('paint', [((0.50, 3.15, 3.62), (0.50, 3.15, 4.95), 0.20), ((0.86, 3.15, 3.66), (0.86, 3.15, 4.9), 0.18)], UP); kit.lathe_as('paint', [(0.115, 0), (0.115, 0.56)], along((0.30, 3.17, 3.42), OUT), 40 if hi() else L(10, 5, 4))
            if hi():
                [lathe('gear', [(0.115, h - 0.016), (0.133, h - 0.013), (0.133, h + 0.013), (0.115, h + 0.016)], along((0.30, 3.17, 3.42), OUT), 40) for h in (0.16, 0.42)]; [riv((a, 3.15 + w * (0.10 - 0.02 * (a - 0.5)), z), (0, w, 0)) for w in (-1, 1) for a in (0.62, 0.80) for z in steps(3.95, 4.55, 0.09)]
                for z in (3.52, 3.76, 4.0, 4.24, 4.48, 4.72): latch(NAC(0.715, z), NAC.n(0.715, z), NAC(0.765, z) - NAC(0.715, z), 0.9)
                for z0, z1 in ((3.48, 3.72), (3.82, 4.06), (4.2, 4.42), (4.54, 4.78)): hinge(NAC(0.205, z0, 0.005), NAC(0.205, z1, 0.005), UP, 0.0066, 7)
                for z in (3.42, 4.12, 4.84): U = np.linspace(-0.2, 0.9, 42); strap('paint', [NAC(u, z) for u in U], [NAC.n(u, z) for u in U], slab(0.04, 0.0035)); [rivet(NAC(u, z, 0.0035), NAC.n(u, z), 0.005) for u in np.linspace(-0.18, 0.88, 26)]
                for z in (4.32, 4.6): louvres(lay(NAC(0.46, z), FWD, NAC(0.42, z) - NAC(0.5, z)), 0.19, 0.17, 7)
                p, n = NAC(0.44, 3.62), NAC.n(0.44, 3.62); lathe('red', [(0.028, -0.004), (0.028, 0.004), (0.021, 0.006), (0, 0.006)], along(p, n), 28); [turnbuckle(NAC(u, z), NAC.n(u, z)) for z in (3.85, 4.0) for u in (0.36, 0.62)]
                p, n = NAC(1.0, 4.9), NAC.n(1.0, 4.9); tube('gear', [p - n * 0.01, p + n * 0.05, p + n * 0.06 + Vector((0, 0, 0.06))], 0.008, 0.02, 10)
            # the intake: a rolled lip and its bore; round its mouth the screen, a drum of slats with a domed end
            with frame(along((x, y, 2.98), FWD)):
                n = 72 if hi() else L(22, 12, 8); kit.lathe_as('steel', [(0.330, -0.02), (0.350, 0.006), (0.362, 0.034), (0.360, 0.058), (0.345, 0.075), (0.318, 0.078), (0.296, 0.066), (0.288, 0.04), (0.286, -0.06)] if hi() else L([(0.330, -0.02), (0.360, 0.034), (0.342, 0.076), (0.30, 0.06), (0.30, -0.02)], [(0.330, -0.02), (0.360, 0.045), (0.29, 0.07)], [(0.330, -0.02), (0.352, 0.06), (0.26, 0.07)]), None, n)
                if hi():
                    lathe('dark', [(0.287, -0.055), (0, -0.055)], None, 44); [rivet((math.cos(a) * 0.353, math.sin(a) * 0.353, 0.012), (math.cos(a), math.sin(a), -0.5), 0.0048, 'steel') for a in [i / 48 * math.tau for i in range(48)]]
                    for i in range(40):   # the slats
                        with frame(rz(i / 40 * math.tau)): box('gear', (0.272, 0, 0.17), (0.022, 0.005, 0.24), 0.001, rz(0.5))
                    for h in (0.06, 0.13, 0.20, 0.285): lathe('gear', [(0.262, h - 0.008), (0.288, h - 0.008), (0.288, h + 0.008), (0.262, h + 0.008), (0.262, h - 0.008)], None, 60)
                    lathe('dark', [(0.255, 0.04), (0.255, 0.285)], None, 40); lathe('gear', [(0.284, 0.285), (0.276, 0.310), (0.235, 0.345), (0.16, 0.368), (0.07, 0.377), (0.05, 0.384), (0, 0.385)], None, 60); [rivet((math.cos(a) * 0.256, math.sin(a) * 0.256, 0.329), (math.cos(a) * 0.8, math.sin(a) * 0.8, 0.9), 0.0052, 'gear') for a in [i / 30 * math.tau for i in range(30)]]; [box('gear', (math.cos(a) * 0.14, math.sin(a) * 0.14, 0.372), (0.20, 0.018, 0.008), 0.002, rz(a) @ ry(0.13)) for a in [i / 6 * math.tau for i in range(6)]]
                else: kit.lathe_as('gear', L([(0.286, 0.055), (0.286, 0.29), (0.245, 0.342), (0.16, 0.368), (0, 0.384)], [(0.29, 0.06), (0.286, 0.29), (0.18, 0.365), (0, 0.384)], [(0.28, 0.06), (0.26, 0.31), (0, 0.38)]), None, L(20, 10, 6))
            # the exhaust, turned a little out
            if hi(): duct('burnt', [(x, y, 5.44), (x + 0.015, y, 5.66), (x + 0.05, y + 0.012, 5.90)], 0.205, 0.008, 0.2, 60); lathe('gear', [(0.236, -0.01), (0.244, 0.0), (0.244, 0.022), (0.212, 0.028)], along((x, y, 5.545), AFT), 60); lathe('burnt', [(0, 0.0), (0.07, 0.0), (0.095, 0.05), (0.075, 0.16), (0.03, 0.26), (0, 0.28)], along((x, y, 5.5), AFT), 36); [box('burnt', (x + math.cos(a) * 0.14, y + math.sin(a) * 0.14, 5.60), (0.14, 0.006, 0.09), 0.001, rz(a)) for a in [i / 4 * math.tau + 0.4 for i in range(4)]]
            else: kit.lathe_as('burnt', L([(0.206, 0), (0.206, 0.36), (0.196, 0.36), (0.19, 0.12), (0, 0.11)], [(0.206, 0), (0.206, 0.36), (0.18, 0.36), (0, 0.16)], [(0.206, 0), (0.206, 0.36), (0, 0.34)]), along((x + 0.012, y, 5.54), (0.1, 0.03, 1)), L(18, 10, 6)); kit.lathe_as('gear', [(0.225, -0.02), (0.242, 0.012), (0.20, 0.026)], along((x, y, 5.555), AFT), L(18, 10, 6)) if kit.Q == 0 else None

def sponsons():
    for s in (-1, 1):
        with side(s):
            if hi():
                SPON.shell('paint', -0.008, 0.05, 64)
                for z0, z1 in ((-3.235, -2.75), (-2.75, -1.75), (-1.75, -0.7), (-0.7, 0.35), (0.35, 1.4), (1.4, 2.45), (2.45, 3.195)):
                    for a, b in ((0.0, 0.36), (0.36, 0.7), (0.7, 1.0)): SPON.patch('paint', z0, z1, a, b, step=0.05 if -2.8 < z0 < 2.4 else 0.03); SPON.rivets(z0, z1, a, b)
                for z in (-1.75, 0.35, 1.4): U = np.linspace(0, 1, 36); strap('paint', [SPON(u, z) for u in U], [SPON.n(u, z) for u in U], slab(0.07, 0.005)); [bolt(SPON(u, z, 0.005), SPON.n(u, z), 0.0085) for u in np.linspace(0.08, 0.95, 14)]   # the tanks' bands
                for z in (-2.25, -0.2, 1.9):   # fuel caps
                    u = 0.29; p, n = SPON(u, z), SPON.n(u, z); X = along(p, n); lathe('paint', [(0.105, -0.004), (0.105, 0.005), (0.092, 0.008), (0.086, 0.003), (0.07, 0.003)], X, 40); lathe('red', [(0.066, 0.0), (0.066, 0.012), (0.056, 0.016), (0, 0.016)], X, 32); box('gear', X @ Vector((0, 0, 0.018)), (0.088, 0.014, 0.008), 0.002, X.to_3x3().to_4x4()); [bolt(X @ Vector((math.cos(a) * 0.094, math.sin(a) * 0.094, 0.006)), n, 0.0052, 'paint', False) for a in [i / 10 * math.tau for i in range(10)]]
                hatch(SPON, -1.35, -0.95, 0.42, 0.64, 0.04, fast=0.1); hatch(SPON, 0.62, 1.12, 0.42, 0.64, 0.04, hinged='t', latches=2, fast=0); hatch(SPON, 2.0, 2.35, 0.42, 0.64, 0.04, fast=0.1)
                for z in (-2.3, 0.1, 2.0): q = SPON(0.99, z); tube('gear', [q + Vector((0, 0.01, 0)), q - Vector((0, 0.05, 0)), q - Vector((0, 0.07, -0.04))], 0.010, 0.02, 10)
                B_ = [B(B.by(1.34, z), z) for z in np.linspace(-2.9, 2.85, 40)]; strap('rubber', B_, [Vector((0.6, 1, 0))] * 40, bead(0.016))
            else: SPON.low('paint', L((-3.24, -3.2, -3.1, -2.92, -2.6, -2.34, -2.16, 2.3, 2.75, 3.0, 3.13, 3.2), (-3.24, -3.1, -2.65, 2.45, 3.0, 3.2), (-3.24, -2.8, 2.6, 3.2)), L((0, 0.13, 0.22, 0.29, 0.36, 0.5, 0.64, 0.71, 0.78, 0.87, 1), (0, 0.22, 0.36, 0.64, 0.78, 1), (0, 0.29, 0.71, 1)), True, marks=L(((-2.34, -2.16, 0.96, 1.04),), (), ()))
            # the walkway on top, the position lamp at its nose
            with stand(1): box('grip', (1.60, SPON(0.12, 0.0).y - 0.002, 0.0), (0.26, 0.014, 4.3), 0.002)
            z = -2.95; p, n = SPON(0.5, z), SPON.n(0.5, z); X = along(p, n); kit.lathe_as('gear', [(0.055, -0.01), (0.055, 0.012), (0.045, 0.018), (0.04, 0.01)] if hi() else [(0.055, -0.05), (0.05, 0.016), (0.03, 0.048), (0, 0.055)], X, 30 if hi() else L(8, 5, 3)) if kit.Q != 2 else None
            if hi(): lathe('redlens', [(0.041, 0.012), (0.034, 0.04), (0.018, 0.053), (0, 0.056)], X, 26)

def undercarriage():
    """twin wheels on an oleo out of the sponson's nose, one on a braced leg aft; 0.38 m, their bottoms on the ground"""
    for s in (-1, 1):
        with side(s):
            a, c = Vector((1.45, 1.0, -3.02)), Vector((1.45, 0.38, -3.4)); d = (c - a).normalized(); m = a.lerp(c, 0.62)
            sweep('gear', [a, m], circ(0.066, 30)); sweep('steel', [m - d * 0.03, c], circ(0.047, 26)); cyl('gear', c - Vector((0.10, 0, 0)), c + Vector((0.10, 0, 0)), 0.062, None, 28, 0.008); cyl('steel', (1.17, 0.38, -3.4), (1.73, 0.38, -3.4), 0.034, None, 24, 0.004)
            sweep('gear', [(1.45, 0.88, -2.72), (1.45, 0.52, -3.28)], circ(0.034, 22))
            if kit.Q in (1, 2): rod('gear', a, c, 0.055, 3)
            copies('hcwheel', lambda: wheel(0.38, 0.22, 0.175), [at((x, 0.38, -3.4)) @ ry(math.pi / 2) for x in (1.63, 1.27)])
            if hi():
                X = along(m, d); lathe('gear', [(0.066, -0.03), (0.077, -0.024), (0.077, 0.018), (0.066, 0.024), (0.05, 0.024)], X, 32); lathe('rubber', [(0.063 - 0.009 * (i % 2), 0.024 + i * 0.010) for i in range(9)], X, 30)
                for x in (1.41, 1.49): [prism('gear', q, 'x', x - 0.006, x + 0.006, 0.003) for q in ([(-3.27, 0.70), (-3.47, 0.62), (-3.475, 0.585), (-3.26, 0.665)], [(-3.475, 0.625), (-3.445, 0.44), (-3.42, 0.445), (-3.45, 0.62)])]
                cyl('steel', (1.40, 0.603, -3.468), (1.50, 0.603, -3.468), 0.011, None, 14, 0.002); rope('rubber', [(1.52, 0.95, -3.0), (1.55, 0.72, -3.14), (1.52, 0.50, -3.27), (1.50, 0.41, -3.34)], 0.0075, 0.08, 3, 0.05)
                p = Vector((1.45, 0.88, -3.09)); lathe('gear', [(0.11, 0), (0.105, 0.02), (0.075, 0.035), (0.068, 0.05)], along(p, d), 36)
            # aft
            a, c = Vector((1.36, 1.02, 3.32)), Vector((1.44, 0.38, 3.55)); d = (c - a).normalized(); m = a.lerp(c, 0.58)
            sweep('gear', [a, m], circ(0.066, 30)); sweep('steel', [m - d * 0.03, c + d * 0.02], circ(0.047, 26)); cyl('steel', (1.40, 0.38, 3.55), (1.76, 0.38, 3.55), 0.036, None, 24, 0.004); cyl('gear', (1.36, 0.38, 3.55), (1.49, 0.38, 3.55), 0.068, None, 28, 0.008)
            for q in ((1.12, 0.66, 3.02), (1.12, 0.68, 3.95)): sweep('gear', [Vector(q), a.lerp(c, 0.72)], circ(0.034, 22))
            if kit.Q in (1, 2): rod('gear', a, c, 0.055, 3)
            with frame(at((1.625, 0.38, 3.55)) @ ry(math.pi / 2)): copies('hcwheel', lambda: wheel(0.38, 0.22, 0.175), [Matrix.Identity(4)])
            if hi():
                X = along(m, d); lathe('gear', [(0.066, -0.03), (0.077, -0.024), (0.077, 0.018), (0.066, 0.024), (0.05, 0.024)], X, 32); lathe('rubber', [(0.063 - 0.009 * (i % 2), 0.024 + i * 0.010) for i in range(8)], X, 30); p, n = B(B.by(0.98, 3.33), 3.33), B.n(B.by(0.98, 3.33), 3.33); lathe('paint', [(0.13, -0.006), (0.125, 0.012), (0.085, 0.028), (0.075, 0.04)], along(p, n), 36); [bolt(along(p, n) @ Vector((math.cos(t) * 0.11, math.sin(t) * 0.11, 0.016)), n, 0.008) for t in [i / 8 * math.tau for i in range(8)]]
                rope('rubber', [(1.42, 0.92, 3.42), (1.47, 0.70, 3.52), (1.46, 0.48, 3.60)], 0.0075, 0.08, 3, 0.05); lathe('gear', [(0.13, 0), (0.13, 0.024), (0.12, 0.03), (0.07, 0.03)], along((1.525, 0.38, 3.55), (-1, 0, 0)), 40)

def marks():
    for w in (-1, 1):
        decal(B, '207', w, 1.10, -5.145, 0.25); decal(B, 'RESCUE', w, 1.65, -4.6, 0.055, 'yellow'); decal(B, 'EXIT', w, 1.57, -4.6, 0.055, 'yellow'); decal(AP, 'HC-40', w, 3.86, 5.05, 0.21); decal(B, 'STAND CLEAR', w, 2.34, 4.72, 0.062, 'yellow'); decal(B, 'OF RAMP', w, 2.24, 4.72, 0.062, 'yellow')
        with frame(lay((w * SPON(0.5, 0.0).x + w * 0.0006, 1.0, -2.25), (0, 0, -w), UP)): text('stencil', 'FUEL', at((0, 0, 0)), 0.07)

def body():
    fuselage(K); glazing(K); windows(); details()
    with above(B): pylons(); engines()
    sponsons(); undercarriage(); belly(K); cabin(K); copies('pintle', pintle, BOTH)
    if hi(): marks()
def parts():
    with joint('body'): body()
    ramp(); hub(); blade()
def build(): parts(); return kit.finish()

# ---- its paint and its pictures --------------------------------------------------------------------------------------------------
LIFT = dict(body=0.0, ramp=1.05, hub=3.75, blade=3.75)
def soot(t):   # behind the exhausts and on the pylon beside them
    x, y, z = t.xyz(t.pos()); return t.mul(t.mul(t.mul(t.step(y, -5.0, -5.6), t.step(z, 2.5, 3.0)), t.step(t.noise(2.2, 5, 0.65, t.pos((1, 0.25, 1))), 0.3, 0.72)), 0.5)
def dress(P, give=None): import hc; hc.dress(P, give, LIFT, soot)
def assemble(by, B_, turn=0.35, tilt=0.45, names=('body', 'ramp', 'hub', 'blade')):
    """the joints in place for a picture (B_: the game's axes to Blender's): the ramp let down by tilt, both rotors on"""
    def place(j, M, first):
        for o in by.get(j, ()):
            c = o if first else o.copy()
            if not first: bpy.context.scene.collection.objects.link(c)
            c.matrix_world = B_ @ M @ B_.inverted()
    b, r, h, l = names; place(b, Matrix.Identity(4), True); place(r, at(RAMP) @ rx(tilt), True)
    for k, H in enumerate((HUB_F, HUB_R)):
        a = turn if not k else -turn + math.pi / 3; place(h, at(H) @ ry(a), not k)
        for i in range(BLADES): place(l, at(H) @ ry(a + i / BLADES * math.tau) @ rx(-0.02), not k and not i)

if __name__ == '__main__': save(build)
