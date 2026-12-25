"""The HB-4, the strike round's heavy bomber, at full detail and as the game's levels: for both sides (the game paints it). The design
is build_bomber's in build_models.py (which the scenery's raids still fly): 31.6 m of wing, 22.8 m long, four radial engines, a glazed
nose, a gun turret on its back and one under its belly, a gunner in the tail. The game's fixed points (writeBomber's BB_PROPS in
public/js/models.js, VDEF[12] in shared/vehicles.js): the origin on the fuselage's axis at the wing's middle, -Z forward, the
propellers' hubs. The turret on its back stands where its gunner's shots start (seat 2), and it and the tail's guns turn with them."""
import math, sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *
from air import *
from hc import Skin, riv, cut, steps
import kit

UP, FWD, AFT, OUT = (0, 1, 0), (0, 0, -1), (0, 0, 1), (1, 0, 0)
Y = lambda y: ('y', y)
DIH = math.tan(math.radians(4.5))
PROPS = [(-9.4, 0.19, -4.85), (-4.6, -0.18, -4.85), (4.6, -0.18, -4.85), (9.4, 0.19, -4.85)]
TOP, TWIN = (0, 1.84, -3.2), (0, 2.16, -3.2)   # the turret on its back: its ring, its guns' pivot
TAIL, BALL = (0, 0.78, 11.3), (0, -1.5, 1.2)   # the guns in the tail and under the belly: their pivots
JOINTS = {'body': (0, 0, 0), 'prop': PROPS[2], 'top': TOP, 'twin': TWIN}
SETTLE, CAMO, ROUND, CAPS, FLOOR = (0.03, 0.06, 0.2), 'vael', 1.0, 0.05, -2.6
LIT = {'mark': 'mark'}   # the side's band, fin tip and wing tips: a mesh of its own, in the side's colour
DENS = {'dark': 0.25, 'glazed': 1.5, 'prop': 1.0, 'top': 1.4, 'twin': 1.2, 'wire': 0.3}
VIEWS = dict(front=((15.5, 6.5, -21.0), (0.6, 0.3, -1.5), 35), rear=((-15.0, 8.5, 22.0), (-0.4, 1.0, 1.0), 35), side=((32, 1.5, 0), (0, 1.6, 0.4), 42), below=((9.0, -11.5, -19.0), (0.4, 0.2, -0.5), 35), top=((0.5, 34, 4.0), (0, 0, 0.6), 42),
    nose=((4.2, 2.0, -14.2), (0, 0.55, -9.2), 42), pit=((4.4, 4.2, -9.6), (0, 1.5, -6.4), 42), engine=((2.0, 0.6, -8.6), (4.6, -0.2, -3.8), 45), back=((3.6, 4.4, -0.2), (0, 1.9, -3.6), 42), tail=((4.4, 2.6, 15.8), (0, 1.5, 10.2), 40), belly=((3.8, -3.6, -3.0), (0.4, -1.0, 0.6), 38), waist=((7.6, 1.6, 6.4), (0.9, 0.6, 5.2), 42), wing=((9.5, 5.0, 3.6), (7.2, 0.0, -0.6), 40))

# ---- the fuselage ---------------------------------------------------------------------------------------------------------
B = Skin([(-11.22, 0.03, 0.03, 0.08, 2.0), (-11.12, 0.24, 0.25, 0.08, 2.0), (-10.9, 0.53, 0.56, 0.07, 2.05), (-10.5, 0.89, 0.95, 0.05, 2.1), (-9.5, 1.22, 1.28, 0.05, 2.2), (-7.5, 1.40, 1.55, 0.15, 2.3), (-4.0, 1.45, 1.65, 0.2, 2.3),
    (0.0, 1.45, 1.65, 0.2, 2.3), (4.0, 1.27, 1.5, 0.3, 2.3), (7.0, 0.96, 1.2, 0.45, 2.2), (9.5, 0.6, 0.82, 0.6, 2.1), (11.05, 0.43, 0.55, 0.74, 2.0)])
C = Skin([(-8.85, 0.30, 0.18, 1.36, 2.2), (-8.55, 0.62, 0.42, 1.38, 2.3), (-8.1, 0.84, 0.66, 1.42, 2.4), (-7.5, 0.93, 0.78, 1.44, 2.5), (-6.6, 0.93, 0.78, 1.46, 2.5), (-5.9, 0.86, 0.66, 1.46, 2.4), (-5.2, 0.62, 0.42, 1.50, 2.3), (-4.7, 0.30, 0.2, 1.55, 2.2)])   # the cockpit's hood
NOSE, BAND, BAY = -9.28, (7.6, 8.6), (-3.25, 1.0)
FR = [NOSE, -8.1, -6.85, -5.6, -4.3, -3.25, -1.15, 1.0, 2.3, 3.4, 5.2, 6.5, 7.6]
RUNS = [(0, 0.15, 0.31, 0.46, 0.62, 0.78, 1.0), (0, 0.2, 0.38, 0.54, 0.70, 0.85, 1.0)]
NO = '27'
def glaze(sk, z0, z1, a, b, w=0.05, r=0.05, out=0.0):
    """a pane in its frame"""
    sk.patch('pane', z0, z1, a, b, out + 0.002, 0.004, 0.006, 0.001, 0.04, r)
    P, N = sk.way(z0, z1, a, b, r, 6, 0.04, out, w * 0.3); strap('paint', P, N, slab(w, 0.016, 0.004, -0.014), True)
    P, N = sk.way(z0, z1, a, b, r, 6, 0.04, out + 0.001, w * 0.85); strap('rubber', P, N, bead(0.008), True)
def fuselage():
    if hi(): B.shell('paint', -0.0085, 0.08, 88, NOSE); B.shell('dark', -0.03, 0.05, 72, None, NOSE + 0.02)
    for s in (-1, 1):
        with side(s):
            if hi():
                for i, (z0, z1) in enumerate(zip(FR, FR[1:])):
                    e = RUNS[i % 2]
                    if (z0, z1) == BAY[:1] + (-1.15,) or z1 == BAY[1]: e = e[:-2]   # (the bomb bay's doors take the rest)
                    for p, q in zip(e, e[1:]): B.patch('paint', z0, z1, p, q, step=0.09); B.rivets(z0, z1, p, q, pitch=0.105)
                    zm = (z0 + z1) / 2
                    for p, q in zip(e, e[1:]): [riv(B(u, z), B.n(u, z), 0.0068) for u, z in B.line(zm, zm, p + 0.02, q - 0.02, 0.12)]
                B.patch('mark', *BAND, 0, 1.0, step=0.09); B.rivets(*BAND, 0, 1.0, pitch=0.105, mat='mark')
                for i, (z0, z1) in enumerate(((8.6, 9.8), (9.8, 11.05))):
                    e = (0, 0.33, 0.66, 1.0)
                    for p, q in zip(e, e[1:]): B.patch('paint', z0, z1, p, q, step=0.07); B.rivets(z0, z1, p, q, pitch=0.1)
            else:
                zs = L((NOSE, -8.1, -6.6, -4.8, -2.5, 0.0, 0.4, 0.85, 2.3, 2.6, 3.2, 4.2, 5.95, 6.35, 7.6), (NOSE, -7.4, -4.4, 0.0, 4.0, 7.6), (NOSE, -5.0, 1.0, 7.6)); us = L([i / 9 for i in range(10)], [i / 6 for i in range(7)], [i / 4 for i in range(5)])
                n = L((NOSE, -9.8, -10.35, -10.75, -11.02, -11.22), (NOSE, -10.2, -10.8, -11.22), (NOSE, -10.5, -11.22))[::-1]
                B.low('glazed', n, us, ends=(1, 0)); B.low('paint', zs, us, marks=L(MARKS, MARKS[:1], ()), ends=(0, 0)); B.low('mark', L((7.6, 8.1, 8.6), BAND, BAND), us, ends=(0, 0)); B.low('paint', L((8.6, 9.8, 11.05), (8.6, 11.05), (8.6, 11.05)), us, ends=(0, 1))
MARKS = ((5.2, 6.6, 0.0, 1.0), (5.97, 6.33, -0.42, -0.28), (0.42, 0.83, 0.97, 1.07), (2.62, 3.18, 1.23, 1.33))   # what's written on it: the number, its name, RESCUE, NO STEP
def nose():
    """the bomb aimer's glazing, in three rings of panes, and the small windows behind it"""
    if hi():
        for s in (-1, 1):
            with side(s):
                for z0, z1, e in ((-11.06, -10.66, (0.0, 0.33, 0.67, 1.0)), (-10.6, -10.02, (0.0, 0.2, 0.4, 0.6, 0.8, 1.0)), (-9.96, NOSE - 0.03, (0.0, 0.2, 0.4, 0.6, 0.8))):
                    for a, b in zip(e, e[1:]): m = 0.028; glaze(B, z0, z1, lambda z, a=a: a + m / B.round(z), lambda z, b=b: b - m / B.round(z), 0.052, 0.035 if z0 < -11 else 0.06)
                B.patch('paint', -9.96, NOSE - 0.0, 0.8, 1.0, 0.0, step=0.05); B.rivets(-9.96, NOSE, 0.8, 1.0, pitch=0.08)
                for z in (-8.98, -8.38): glaze(B, z - 0.24, z + 0.24, Y(0.77), Y(0.36), 0.045, 0.06)
        lathe('paint', [(0.33, -0.01), (0.31, 0.012), (0.24, 0.05), (0.16, 0.085), (0.13, 0.095), (0.12, 0.115), (0.06, 0.135), (0, 0.14)], along((0, 0.08, -11.08), FWD), 48)
        for z0, z1, e in ((-11.08, -10.63, (0.0, 0.33, 0.67, 1.0)), (-10.63, -9.99, (0.0, 0.2, 0.4, 0.6, 0.8, 1.0)), (-9.99, NOSE, (0.0, 0.2, 0.4, 0.6, 0.8))):   # the ribs between the panes
            for q in {s * u for s in (-1, 1) for u in e if u not in (0.0, 1.0)} | {u for u in e if u in (0.0, 1.0)}: P = [(q, z) for z in cut([z0, z1], 0.05)]; strap('paint', [B(*p) for p in P], [B.n(*p) for p in P], slab(0.075, 0.0165, 0.004, -0.012))
        for z in (-11.07, -10.63, -9.99, NOSE - 0.015): P = [B(-1 + i / 36, z) for i in range(72)]; strap('paint', P, [B.n(-1 + i / 36, z) for i in range(72)], slab(0.085, 0.0175, 0.004, -0.012), True)
def hood():
    if hi():
        C.shell('paint', 0.0, 0.05, 72)
        for s in (-1, 1):
            with side(s):
                for z0, z1, a, b in ((-8.62, -8.06, 0.018, 0.16), (-8.62, -8.06, 0.18, 0.36), (-7.98, -7.30, 0.215, 0.40), (-7.22, -6.54, 0.215, 0.40), (-7.98, -7.10, 0.02, 0.185), (-6.46, -5.92, 0.215, 0.36)): glaze(C, z0, z1, a, b, 0.055, 0.05)
                C.rivets(-6.45, -5.9, 0.0, 0.2, pitch=0.08); C.rivets(-5.85, -5.2, 0.0, 0.36, pitch=0.09)
                rod('gear', C(0.13, -8.66, 0.012), C(0.06, -8.28, 0.022), 0.008, 8)   # the wipers
        return
    for s in (-1, 1):
        with side(s): C.low('glazed', L((-8.85, -8.55, -8.1, -7.5, -6.6, -5.9, -5.2, -4.7), (-8.85, -8.4, -7.5, -6.4, -4.7), (-8.85, -8.0, -6.4, -4.7)), L((0, 0.12, 0.24, 0.38, 0.54), (0, 0.22, 0.52), (0, 0.24, 0.52)), ends=(0, 0))
def flank():
    """what's on the fuselage: windows, doors, the waist guns, the bomb bay, aerials, lettering"""
    for s in (-1, 1):
        with side(s):
            if hi():
                glaze(B, 3.62, 4.98, Y(1.14), Y(0.38), 0.06, 0.08); [glaze(B, z - 0.2, z + 0.2, Y(1.02), Y(0.62), 0.045, 0.1) for z in (-4.95, 1.65)]
                box('gear', (1.3, 0.72, 4.28), (0.14, 0.12, 0.22), 0.02)
                hatch(B, 0.2, 0.95, 0.03, 0.17, 0.08, 0.004, 0.12); hatch(B, -5.35, -4.75, 0.55, 0.68, 0.05, 0.004, 0.1, 'f'); hatch(B, 1.3, 2.0, 0.62, 0.74, 0.05, 0.004, 0.11); hatch(B, -7.9, -7.2, 0.66, 0.80, 0.05, 0.004, 0.1, 't', latches=2); hatch(B, 6.7, 7.25, 0.42, 0.62, 0.05, 0.004, 0.1)
                # the bomb bay's doors: two leaves a side, their hinges, the frames across them
                x7 = lambda z: 1 - 0.70 / B.round(z); e = RUNS[0][-3]
                for z0, z1 in ((BAY[0], -1.15), (-1.15, BAY[1])):
                    lo = RUNS[1][-3] if z0 == BAY[0] else RUNS[0][-3]
                    B.patch('paint', z0, z1, lo, x7, 0.0, 0.007, 0.012, step=0.08); B.patch('paint', z0, z1, x7, 0.9985, 0.0, 0.009, 0.014, step=0.08)
                    for z in cut([z0 + 0.2, z1 - 0.2], 0.55): P = [(u, z) for u in np.linspace(lo + 0.02, 0.985, 12)]; strap('paint', [B(*p) for p in P], [B.n(*p) for p in P], slab(0.06, 0.01, 0.003, -0.004))
                for z in cut([BAY[0] + 0.25, BAY[1] - 0.25], 0.5): p = B(x7(z), z); box('paint', p + Vector((0.0, -0.004, 0)), (0.06, 0.03, 0.16), 0.008)
                # the nose wheel's doors
                B.patch('paint', -8.05, -6.9, 0.875, 0.9985, 0.003, 0.009, 0.012, step=0.07); B.rivets(-8.05, -6.9, 0.875, 0.9985, pitch=0.09, out=0.003)
                bar('paint', [B(0.94, -5.1, 0.0), B(0.94, -5.1, 0.07), B(0.94, -4.75, 0.07), B(0.94, -4.75, 0.0)], 0.03, 0.012, 0.02)
            rod('gear', (1.24, 0.75, 4.32), (2.06, 0.70, 4.02), 0.036, 12 if hi() else 5) if hi() or kit.Q < 2 else None
            rod('steel', (2.0, 0.704, 4.04), (2.34, 0.684, 3.915), 0.02, 12 if hi() else 4) if hi() or kit.Q < 1 else None
    if hi():
        decal(B, NO, 1, 0.48, 5.9, 1.05); decal(B, NO, -1, 0.48, 5.9, 1.05); [decal(B, 'HB-4', s, -0.35, 6.15, 0.17) for s in (-1, 1)]; [decal(B, 'RESCUE', s, 1.02, 0.62, 0.11) for s in (-1, 1)]; [decal(B, 'NO STEP', s, 1.28, 2.9, 0.12) for s in (-1, 1)]

    # the aerial's mast and its wire back to the fin, the direction finder's shell under the nose, the static probes
    prism('paint', [(-1.62, 1.78), (-1.34, 1.78), (-1.40, 2.62), (-1.50, 2.62)], 'x', -0.022, 0.022, 0.008) if hi() else prism_stand()
    if hi() or kit.Q == 0:
        if kit.Q is None: rod('wire', (0, 2.60, -1.45), (0, 4.62, 9.32), 0.008, 6)   # (not in the game: from the pilot's camera, 42 m behind, it broke up into dots)

    if hi() or kit.Q < 2: ball('paint', (0, -1.42, -5.55), (0.17, 0.15, 0.46), 28)
    for s in (-1, 1):
        with side(s):
            if hi() or kit.Q == 0:
                with stand(): tube('gear', [(0.52, -1.02, -9.3), (0.56, -1.2, -9.34), (0.56, -1.22, -9.8)], 0.017, 0.05, 10)
def prism_stand():
    if kit.Q == 2: return
    with stand(): prism('paint', [(-1.62, 1.78), (-1.34, 1.78), (-1.40, 2.62), (-1.50, 2.62)], 'x', -0.022, 0.022)

# ---- wings and tail ----------------------------------------------------------------------------------------------------------
def wing_at(x): u = x / 15.8; c = 5.2 - 3.2 * u; z = -3.1 + 0.8 * u; y = -0.5 + x * DIH; return (x, y, z), (x, y, z + c), 0.75 - 0.53 * u
TIP = 14.7
WING = [wing_at(0.0), wing_at(TIP)]
def shrunk(q, a, b, k): (x, y, z), (_, _, w), t = q; return (x, y, z + a), (x, y, w - b), t * k
WTIP = [wing_at(TIP), shrunk(wing_at(15.3), 0.1, 0.14, 0.95), shrunk(wing_at(15.65), 0.38, 0.42, 0.7), shrunk(wing_at(15.83), 0.85, 0.75, 0.25)]
TAILP = [((0, 0.9, 8.1), (0, 0.9, 11.1), 0.32), ((5.2, 0.9, 8.73), (5.2, 0.9, 10.29), 0.15), ((5.62, 0.9, 8.95), (5.62, 0.9, 10.12), 0.10), ((5.8, 0.9, 9.25), (5.8, 0.9, 9.95), 0.05)]
FIN = [((0, 0.75, 7.25), (0, 0.75, 12.0), 0.36), ((0, 3.0, 8.3), (0, 3.0, 11.9), 0.27), ((0, 5.2, 9.45), (0, 5.2, 11.86), 0.2)]
FTIP = [FIN[-1], ((0, 5.7, 9.8), (0, 5.7, 11.8), 0.17), ((0, 5.95, 10.15), (0, 5.95, 11.6), 0.11), ((0, 6.04, 10.5), (0, 6.04, 11.35), 0.05)]
FILLET = [((0, 0.9, 5.8), (0, 0.9, 9.4), 0.32), ((0, 1.6, 7.35), (0, 1.6, 9.5), 0.27), ((0, 2.2, 8.0), (0, 2.2, 9.6), 0.2)]
def length(S): return sum(((a[0][i] + a[1][i]) / 2 - (b[0][i] + b[1][i]) / 2) ** 2 for a, b in zip(S, S[1:]) for i in range(3)) ** 0.5 if len(S) == 2 else sum(((Vector(a[0]) + Vector(a[1])) / 2 - (Vector(b[0]) + Vector(b[1])) / 2).length for a, b in zip(S, S[1:]))
def plated(S, up, us, cs, hinge_=None, boots=True, faces=(1, -1), pitch=0.115):
    """a wing's skin at full detail: panels between the places us along it and cs across, a rubber boot along its leading edge, what's
    hinged behind hinge_ [(from, to, its tabs)] a piece of its own"""
    Lm = length(S); foil('paint', S, up, us[0], us[-1], -0.008); G = 0.007 / Lm
    c_at = lambda u: Vector(S[0][0]).lerp(Vector(S[-1][0]), u), lambda u: Vector(S[0][1]).lerp(Vector(S[-1][1]), u)
    def chord(u):
        l = [0.0]
        for a, b in zip(S, S[1:]): l.append(l[-1] + ((Vector(a[0]) + Vector(a[1])) / 2 - (Vector(b[0]) + Vector(b[1])) / 2).length)
        l = [x / l[-1] for x in l]; k = max(0, min(len(S) - 2, int(np.searchsorted(l, u, 'right')) - 1)); t = (u - l[k]) / (l[k + 1] - l[k]); w = [(Vector(q[1]) - Vector(q[0])).length for q in S]; return w[k] * (1 - t) + w[k + 1] * t
    for a, b in zip(us, us[1:]):
        k = 0.007 / chord((a + b) / 2)
        if boots: foil('rubber', S, up, a + G * 0.4, b - G * 0.4, 0.002, 16, True, 0.0, cs[0] - k)
        else: foil('paint', S, up, a + G, b - G, 0.0, 16, True, 0.0, cs[0] - k)
        for c, d in zip(cs, cs[1:]): foil('paint', S, up, a + G, b - G, 0.0, 14, True, c + k, d - k)
    for w in faces:
        r = lambda u, c: riv(*foil_at(S, up, u, c, w), 0.0076)
        for a, b in zip(us, us[1:]):
            n = max(2, round((b - a) * Lm / pitch)); q = 0.026 / chord((a + b) / 2)
            for i, c in enumerate(cs):
                for o in ((q,) if i == 0 else (-q,) if i == len(cs) - 1 else (-q, q)): [r(a + (b - a) * (j + 0.5) / n, c + o) for j in range(n)]
            for u in (a + 0.026 / Lm, b - 0.026 / Lm, (a + b) / 2): m = round(chord(u) * (cs[-1] - cs[0]) / pitch); [r(u, cs[0] + (cs[-1] - cs[0]) * (j + 0.5) / m) for j in range(m)]
    for a, b, tabs in hinge_ or ():
        k = 0.02 / chord((a + b) / 2); foil('paint', S, up, a + G * 1.6, b - G * 1.6, 0.001, 18, True, cs[-1] + k, 1.0)
        for w in faces:   # ribs under its cloth, its tab's outline
            n = max(3, round((b - a) * Lm / 0.42))
            for j in range(1, n): u = a + (b - a) * j / n; P = [foil_at(S, up, u, c, w) for c in np.linspace(cs[-1] + k * 2, 0.985, 7)]; strap('paint', [p + n_ * 0.001 for p, n_ in P], [n_ for _, n_ in P], slab(0.035, 0.0045, 0.002, -0.003))
        for u, v, c in tabs:
            for w in faces:
                for P in ([(u, c), (v, c)], [(u, c), (u, 0.99)], [(v, c), (v, 0.99)]): q = [foil_at(S, up, *[x + (y - x) * i / 8 for x, y in zip(*P)], w) for i in range(9)]; strap('dark', [p + n_ * 0.0012 for p, n_ in q], [n_ for _, n_ in q], [(-0.008, -0.002), (0.008, -0.002), (0.008, 0.0022), (-0.008, 0.0022)])
def wings():
    for s in (-1, 1):
        with side(s):
            if hi():
                x = lambda *q: [v / TIP for v in q]; plated(WING, UP, x(1.2, 2.5, 3.75, 5.45, 7.0, 8.55, 10.25, 11.7, 13.2, TIP), (0.05, 0.16, 0.30, 0.46, 0.60, 0.70), [(*x(1.5, 3.8), ()), (*x(5.4, 8.7), ()), (*x(9.0, 14.45), [(*x(9.4, 11.2), 0.92)])])
                foil('mark', WTIP, UP)
                glass = at((12.2, -0.5 + 12.2 * DIH, wing_at(12.2)[0][2] + 0.035)); lathe('lens', [(0.0, -0.012), (0.09, 0.004), (0.105, 0.03)], glass, 28); ring('paint', (12.2, -0.5 + 12.2 * DIH, wing_at(12.2)[0][2] + 0.055), (0, 0, 1), 0.112, 0.012, 36, 8)   # the landing light
                [box('gear', foil_at(WING, UP, u / TIP, 0.99)[0] + Vector((0, 0, 0.09)), (0.012, 0.012, 0.24), 0.002) for u in (13.4, 14.0)]   # static wicks
                for u in np.linspace(9.6 / TIP, 14.1 / TIP, 4): p, n = foil_at(WING, UP, u, 0.70, -1); box('paint', p + n * 0.02, (0.05, 0.06, 0.22), 0.015)
                text('stencil', 'NO STEP', lay(foil_at(WING, UP, 2.0 / TIP, 0.63, 1)[0] + Vector((0, 0.003, 0)), (1, DIH, 0), (0, 0.06, -1)), 0.14)
            else:
                foil('paint', [wing_at(1.0), wing_at(TIP)] if kit.Q else [wing_at(1.0), wing_at(4.6), wing_at(9.4), wing_at(TIP)], UP, caps=False, lv=(14, 8, 4)); foil('mark', L(WTIP, WTIP[:1] + WTIP[2:], WTIP[:1] + [shrunk(wing_at(15.8), 0.3, 0.3, 0.3)]), UP, lv=(14, 8, 4))
            if hi() or kit.Q < 2:
                with stand(1): tube('gear', [(11.2, wing_at(11.2)[0][1] - 0.06, -2.3), (11.2, wing_at(11.2)[0][1] - 0.28, -2.36), (11.2, wing_at(11.2)[0][1] - 0.3, -3.1)], 0.02, 0.06, 10)   # the pitot head
def tail():
    for s in (-1, 1):
        with side(s):
            if hi(): plated(TAILP, UP, (0.09, 0.24, 0.42, 0.62, 0.80, 0.955), (0.05, 0.24, 0.42, 0.60), [(0.13, 0.94, [(0.16, 0.42, 0.88)])]); foil('paint', TAILP, UP, 0.955, 1.0)
            else: foil('paint', [((0.4, 0.9, 8.15), (0.4, 0.9, 10.98), 0.31)] + L(TAILP[1:], TAILP[1:2] + TAILP[3:], [((5.8, 0.9, 9.0), (5.8, 0.9, 10.1), 0.08)]), UP, lv=(12, 6, 4))
    if hi(): plated(FIN, OUT, (0.0, 0.2, 0.42, 0.62, 0.82, 1.0), (0.05, 0.22, 0.4, 0.58), [(0.10, 1.0, [(0.16, 0.46, 0.9)])]); foil('mark', FTIP, OUT); foil('paint', FILLET, OUT, 0, 1, 0.0, 26)
    else:
        with own(): foil('paint', L(FIN, FIN, FIN[::2]), OUT, caps=False, lv=(12, 6, 4))
        foil('mark', L(FTIP, FTIP[:1] + FTIP[2:], FTIP[:1] + [((0, 6.02, 10.2), (0, 6.02, 11.55), 0.1)]), OUT, lv=(12, 6, 4)); foil('paint', L(FILLET, FILLET[::2], FILLET[::2]), OUT, lv=(8, 4, 4))
    if hi():
        for s in (-1, 1):   # its number on the fin, read from either side
            y, u = 3.45, 0.62; p, n = foil_at(FIN, OUT, u, 0.32, s); text('stencil', '4' + NO, lay(p + Vector((s * 0.006, 0, 0)), (0, 0, -s), (-0.05 * s, 1, 0)), 0.62)

# ---- an engine: its cowling, what's in it, the nacelle ------------------------------------------------------------------------
COWL = [(0.535, -3.62), (0.535, -4.38), (0.56, -4.50), (0.605, -4.56), (0.655, -4.535), (0.70, -4.42), (0.735, -4.12), (0.746, -3.78), (0.74, -3.43)]
NAC = [(0.70, -3.42), (0.71, -2.6), (0.70, -1.5), (0.63, -0.3), (0.50, 0.8), (0.30, 1.85), (0.14, 2.45), (0.0, 2.68)]
def smooth(P, n):
    f = pchip([p[1] for p in P], [p[0] for p in P]); return [(f(z), z) for z in np.linspace(P[0][1], P[-1][1], n)]
def engine():
    if hi():
        lathe('paint', COWL + [(0.72, -3.42), (0.70, -3.6)], None, 72); lathe('dark', [(0, -3.64), (0.54, -3.64)][::-1], None, 48)
        for z in (-4.2, -3.8, -3.5): [riv((math.cos(a) * r, math.sin(a) * r, z), (math.cos(a), math.sin(a), 0), 0.0075) for r in (pchip([p[1] for p in COWL[4:]], [p[0] for p in COWL[4:]])(z),) for a in np.linspace(0, math.tau, 45)[:-1]]
        ring('paint', (0, 0, -4.0), AFT, 0.739, 0.008, 72, 8)
        for i in range(3): a = 0.5 + i * math.tau / 3; bar('paint', [(math.cos(a) * 0.747, math.sin(a) * 0.747, z) for z in (-4.12, -3.46)], 0.05, 0.01, up=(math.cos(a), math.sin(a), 0)); [latch((math.cos(a) * 0.752, math.sin(a) * 0.752, z), (math.cos(a), math.sin(a), 0), (-math.sin(a), math.cos(a), 0), 1.3) for z in (-4.0, -3.6)]
        n = 18
        for i in range(n):   # the cooling gills round its rear edge
            a = (i + 0.5) / n * math.tau
            with frame(rz(a) @ at((0.748, 0, -3.42))): box('paint', (0.012, 0, 0.115), (0.008, 0.245, 0.24), 0.003, ry(0.12))
        # two rows of nine cylinders
        for k, z in ((0, -4.12), (1, -3.86)):
            for i in range(9):
                with frame(rz((i + k * 0.5) / 9 * math.tau) @ at((0, 0, z)) @ ry(math.pi / 2)):
                    lathe('gear', [(0.07, 0.17)] + [q for j in range(9) for q in ((0.066, 0.2 + j * 0.026), (0.092, 0.204 + j * 0.026), (0.092, 0.212 + j * 0.026), (0.066, 0.216 + j * 0.026))] + [(0.085, 0.44), (0.08, 0.5), (0, 0.52)], None, 20)
                    if not k: [rod('steel', (-0.085, y, 0.17), (-0.07, y * 1.2, 0.46), 0.011, 8) for y in (-0.04, 0.04)]; box('gear', (-0.05, 0, 0.47), (0.09, 0.15, 0.07), 0.015); tube('rubber', [(-0.11, 0.06, 0.24), (-0.13, 0.07, 0.36), (-0.06, 0.05, 0.42)], 0.007, 0.05, 6)
        lathe('paint', [(0.0, -4.5), (0.13, -4.5), (0.17, -4.46), (0.2, -4.36), (0.235, -4.24), (0.24, -4.0), (0.24, -3.7)], None, 40); ring('steel', (0, 0, -4.245), AFT, 0.255, 0.018, 48, 10); [bolt((math.cos(a) * 0.205, math.sin(a) * 0.205, -4.34), (math.cos(a) * 0.4, math.sin(a) * 0.4, -1), 0.012, 'gear') for a in np.linspace(0, math.tau, 13)[:-1]]
        # the nacelle, its panels, the wheel's doors under it
        lathe('paint', [(r - 0.008, z) for r, z in smooth(NAC, 60)], None, 72); N_ = Skin([(z, r, r, 0, 2.0) for r, z in [NAC[0]] + smooth(NAC, 14)[1:-1] + [(0.02, 2.675)]])
        for z0, z1 in ((-3.42, -2.35), (-2.35, -1.3), (-1.3, -0.1), (-0.1, 1.1), (1.1, 2.2)):
            for a, b in ((-1.0, -0.62), (-0.62, -0.25), (-0.25, 0.25), (0.25, 0.62), (0.62, 1.0)): N_.patch('paint', z0, z1, a, b, step=0.07); N_.rivets(z0, z1, a, b, pitch=0.1)
        N_.patch('paint', 2.2, 2.62, -1, 1, step=0.05)
        P = [(0.995, z) for z in cut([-1.25, 1.05], 0.08)]; strap('dark', [N_(*p) for p in P], [N_.n(*p) for p in P], [(-0.008, -0.004), (0.008, -0.004), (0.008, 0.003), (-0.008, 0.003)])
        hatch(N_, -3.1, -2.6, 0.3, 0.5, 0.05, 0.004, 0.1); hatch(N_, -2.1, -1.6, -0.55, -0.35, 0.05, 0.004, 0.1)
        # the air scoop under the cowling, the exhaust
        prism('paint', rrect(0.44, 0.24, 0.09, 0, -0.76), 'z', -3.95, -3.1, 0.02, 3, [rrect(0.38, 0.18, 0.07, 0, -0.76)]); box('dark', (0, -0.76, -3.5), (0.4, 0.2, 0.02), 0.0); prism('gear', [(-0.19, -0.67), (0.19, -0.67), (0.19, -0.85), (-0.19, -0.85)], 'z', -3.84, -3.8, 0.0, 2, [[(-0.19 + 0.02 + i * 0.058, -0.68), (-0.19 + 0.066 + i * 0.058, -0.68), (-0.19 + 0.066 + i * 0.058, -0.84), (-0.19 + 0.02 + i * 0.058, -0.84)] for i in range(6)]); loft('paint', [(-3.12, [(-0.22, -0.64), (0.22, -0.64), (0.2, -0.88), (-0.2, -0.88)]), (-2.1, [(-0.12, -0.62), (0.12, -0.62), (0.1, -0.7), (-0.1, -0.7)])], 0.05)
        duct('burnt', [(0.26, -0.55, -1.75), (0.27, -0.74, -1.35), (0.27, -0.76, 0.12)], 0.115, 0.012, 0.2, 32, 'dark'); [ring('burnt', (0.27, -0.76, z), AFT, 0.118, 0.012, 32, 8) for z in (-1.1, -0.45)]; box('paint', (0.26, -0.62, -0.7), (0.2, 0.16, 0.5), 0.03); [box('steel', (0.27, -0.70, z), (0.27, 0.02, 0.05), 0.004) for z in (-0.95, -0.25)]
        return
    n = L(16, 9, 6)
    if kit.Q < 2: lathe_as_('gear', [(0, -4.22), (0.535, -4.22)], n); kit.lathe_as('paint', L([(0.535, -4.22), (0.56, -4.50), (0.62, -4.56), (0.70, -4.42), (0.745, -3.85), (0.745, -3.3), (0.71, -3.25), (0.70, -1.5), (0.55, 0.45), (0.30, 1.85), (0.0, 2.68)], [(0.535, -4.22), (0.61, -4.55), (0.735, -4.12), (0.74, -3.3), (0.70, -1.5), (0.5, 0.8), (0.0, 2.68)], ()), None, n)
    else: lathe_as_('gear', [(0, -4.5), (0.58, -4.5)], n); kit.lathe_as('paint', [(0.58, -4.5), (0.74, -4.0), (0.70, -1.5), (0.0, 2.68)], None, n)
    if kit.Q < 2: box('paint', (0, -0.76, -3.52), (0.44, 0.24, 0.86)); (box('paint', (0, -0.69, -2.7), (0.34, 0.16, 0.86)) if kit.Q == 0 else None)
    if kit.Q == 0: pipe('burnt', [(0.265, -0.56, -1.7), (0.27, -0.76, -1.3), (0.27, -0.76, 0.12)], 0.115, 0.02, 10); box('paint', (0.26, -0.62, -0.7), (0.2, 0.16, 0.5))
    if kit.Q == 1: rod('burnt', (0.27, -0.72, -1.5), (0.27, -0.76, 0.12), 0.115, 5)
def lathe_as_(mat, P, n):   # a disc looking forward
    r, z = P[1]; v = [(0, 0, z)] + [(math.cos(i / n * math.tau) * r, math.sin(i / n * math.tau) * r, z) for i in range(n)]; tri(v, [(0, i + 1, (i + 1) % n + 1) for i in range(n)], FWD, mat)
def engines(): copies('engine', engine, [at((x, y, 0)) for x, y, _ in PROPS])

def prop():
    n = L_(24, 10, 6, 5)
    lathe('paint', [(0, -0.40), (0.07, -0.385), (0.15, -0.33), (0.22, -0.23), (0.275, -0.08), (0.31, 0.1), (0.32, 0.26), (0.32, 0.33), (0, 0.33)], None, 40) if hi() else kit.lathe_as('paint', L([(0, -0.40), (0.15, -0.33), (0.275, -0.08), (0.32, 0.33), (0, 0.33)], [(0, -0.40), (0.24, -0.18), (0.32, 0.33), (0, 0.33)], [(0, -0.4), (0.32, 0.33), (0, 0.33)]), None, n)
    if hi(): ring('paint', (0, 0, 0.24), AFT, 0.319, 0.006, 40, 8); [screw((math.cos(a) * 0.321, math.sin(a) * 0.321, 0.29), (math.cos(a), math.sin(a), 0), 0.011) for a in np.linspace(0, math.tau, 13)[:-1]]
    def blade():
        def st(r, c, th, t): a = math.radians(th); return (-c / 2 * math.cos(a), r, -c / 2 * math.sin(a)), (c / 2 * math.cos(a), r, c / 2 * math.sin(a)), t
        S = [st(0.24, 0.13, 58, 0.115), st(0.42, 0.17, 52, 0.09), st(0.75, 0.27, 41, 0.055), st(1.15, 0.28, 31, 0.036), st(1.55, 0.24, 24, 0.026), st(1.74, 0.19, 22, 0.02), st(1.82, 0.09, 21, 0.012)]
        if hi(): foil('blade', S, FWD, 0.0, 0.88, 0, 26); foil('yellow', S, FWD, 0.88, 1.0, 0.0002, 26); lathe('steel', [(0.075, 0.0), (0.075, 0.1), (0.068, 0.11)], at((0, 0.22, 0)) @ rx(-math.pi / 2), 24)
        else:
            with stand(): foil('blade', L(S, [S[0], S[2], S[4], S[6]], [st(0.14, 0.13, 58, 0.115), S[3], S[6]]), FWD, lv=(6, 4, 4))
    for k in range(3):
        if hi():
            with frame(rz(k * math.tau / 3)): blade()
        else: stamp('blade', blade, rz(k * math.tau / 3))
def L_(a, *b): return a if hi() else L(*b)

# ---- the guns ---------------------------------------------------------------------------------------------------------------
DOME = [(0.60, 0.0), (0.60, 0.13), (0.585, 0.26), (0.53, 0.39), (0.43, 0.49), (0.28, 0.565), (0.12, 0.595), (0.0, 0.60)]
Z_UP = rx(-math.pi / 2)   # (what's turned round Z stood upright)
def ringmount():   # the turret's ring on the fuselage's back
    with frame(at((TOP[0], TOP[1] - 0.05, TOP[2])) @ Z_UP):
        if hi(): lathe('paint', [(0.60, -0.2), (0.76, -0.2), (0.76, -0.03), (0.72, 0.03), (0.66, 0.05), (0.625, 0.05), (0.62, 0.0)], None, 64); [riv((math.cos(a) * 0.735, math.sin(a) * 0.735, 0.012), (math.cos(a) * 0.6, math.sin(a) * 0.6, 1), 0.009) for a in np.linspace(0, math.tau, 41)[:-1]]
        elif kit.Q < 2: kit.lathe_as('paint', [(0.77, -0.24), (0.72, 0.03), (0.60, 0.05)], None, L(16, 9, 6))
def top():
    """the turret on its back, about its ring's middle, its guns' slots ahead"""
    with frame(Z_UP):
        if hi():
            f = pchip([p[1] for p in DOME[:-1]], [p[0] for p in DOME[:-1]]); lathe('paint', [(0.59, -0.02), (0.605, -0.02), (0.608, 0.10), (0.60, 0.13), (0.57, 0.13)], None, 72); lathe('pane', [(p[0] - 0.004, p[1]) for p in DOME[1:]], None, 72)
            H = lambda a, h, r=0.0: (math.cos(a) * (f(h) + r), math.sin(a) * (f(h) + r), h)
            for i in range(10):
                a = math.pi / 2 + (i + 0.5) / 10 * math.tau; P = [Vector(H(a, h)) for h in np.linspace(0.12, 0.555, 12)]; strap('paint', P, [Vector((math.cos(a), math.sin(a), 0.3 + 1.6 * (p.z / 0.6) ** 2)).normalized() for p in P], slab(0.045, 0.012, 0.003, -0.008))
            for h in (0.135, 0.36, 0.555): ring('paint', (0, 0, h), AFT, f(h) + 0.001, 0.0155, 72, 10)
            lathe('paint', [(0.2, 0.572), (0.12, 0.598), (0.0, 0.606)], None, 32)
            for s in (-1, 1): box('dark', (s * 0.16, 0.56, 0.30), (0.11, 0.12, 0.34), 0.03)   # (Y ahead here: the slots)
            box('paint', (0, 0.562, 0.24), (0.52, 0.03, 0.24), 0.012, rx(0.12)); [screw((x, 0.585, 0.24 + y), (0, 1, 0.15), 0.01) for x in (-0.23, 0.23) for y in (-0.09, 0.09)]
        else: kit.lathe_as('glazed', L([(0.605, -0.04), (0.605, 0.13), (0.565, 0.32), (0.43, 0.49), (0.22, 0.58), (0, 0.605)], [(0.605, -0.04), (0.60, 0.16), (0.43, 0.49), (0, 0.605)], [(0.605, -0.04), (0.56, 0.3), (0, 0.605)]), None, L(18, 10, 7))
def twin():
    """two heavy machine guns on their cradle, 32 cm apart, firing toward -Z"""
    for s in (-1, 1):
        x = s * 0.16
        if hi():
            box('gear', (x, 0, -0.28), (0.10, 0.13, 0.5), 0.012); lathe('gear', [(0.0, 0.5), (0.036, 0.5), (0.036, 0.52), (0.031, 0.525), (0.031, 1.05), (0.036, 1.06), (0.036, 1.1), (0.02, 1.115)], along((x, 0.01, 0), FWD), 28)
            for k in range(7):
                for j in range(6): a = (j + 0.5 * (k % 2)) / 6 * math.tau; lathe('dark', [(0.0095, 0), (0.0, 0.0006)], along((x + math.cos(a) * 0.0312, 0.01 + math.sin(a) * 0.0312, -0.57 - k * 0.075), (math.cos(a), math.sin(a), 0)), 12)
            lathe('steel', [(0.0185, 1.05), (0.0185, 1.62), (0.026, 1.63), (0.026, 1.73), (0.021, 1.74), (0.009, 1.74), (0.009, 1.7), (0, 1.7)], along((x, 0.01, 0), FWD), 24); cyl('steel', (x - 0.06, 0.02, -0.2), (x + 0.075, 0.02, -0.2), 0.012, None, 12)
        elif kit.Q < 2: rod('gear', (x, 0.01, -0.2), (x, 0.01, -1.1), 0.036, L(7, 4, 3)); rod('steel', (x, 0.01, -1.08), (x, 0.01, -1.74), 0.021, L(5, 3, 3))
        else: rod('gear', (x, 0.01, -0.2), (x, 0.01, -1.74), 0.03, 3)
    if hi(): box('paint', (0, -0.03, -0.24), (0.28, 0.04, 0.3), 0.008); cyl('gear', (-0.27, -0.02, 0), (0.27, -0.02, 0), 0.03, None, 20)
def cage(c, r, axis, mat='paint', sc=(1, 1, 1)):
    """a glazed ball in its frame: r across its middle, its rings about axis"""
    ball('pane', c, tuple(r * k for k in sc), 40); M = along(c, axis)
    for h in (-0.45, 0.0, 0.45, 0.82): q = math.sqrt(1 - h * h); ring(mat, M @ Vector((0, 0, h * r)), axis, q * r + 0.001, 0.014, 56, 8)
    for i in range(4):
        x = M.to_3x3() @ Vector((math.cos(i * math.pi / 4), math.sin(i * math.pi / 4), 0)); ring(mat, c, x.cross(Vector(axis)), r + 0.001, 0.013, 64, 8)
def balls():
    r1, r2 = 0.43, 0.62
    if hi():
        cage((0, 0.78, 11.2), r1, AFT); cage((0, -1.45, 1.2), r2, (0, -1, 0)); lathe('paint', [(0.44, -0.06), (0.47, -0.05), (0.475, 0.03), (0.45, 0.06), (0.43, 0.05)], along((0, 0.77, 11.06), AFT), 56); box('dark', (0, 0.78, 11.58), (0.46, 0.13, 0.12), 0.03)
        with frame(at((0, -1.38, 1.2)) @ rx(math.pi / 2)): lathe('paint', [(0.62, -0.1), (0.76, -0.1), (0.75, 0.02), (0.69, 0.06), (0.64, 0.05)], None, 64); [riv((math.cos(a) * 0.72, math.sin(a) * 0.72, 0.04), (math.cos(a) * 0.5, math.sin(a) * 0.5, 1), 0.009) for a in np.linspace(0, math.tau, 37)[:-1]]
        box('dark', (0, -1.52, 0.62), (0.46, 0.15, 0.1), 0.03); return
    ball('glazed', (0, 0.78, 11.2), r1 + 0.008, L(12, 8, 6)); ball('glazed', (0, -1.45, 1.2), r2 + 0.008, L(16, 10, 6))
    if kit.Q < 2:
        with frame(at((0, -1.38, 1.2)) @ rx(math.pi / 2)): kit.lathe_as('paint', [(0.77, -0.14), (0.70, 0.055), (0.60, 0.06)], None, L(16, 9, 6))

def parts():
    with joint('body'): fuselage(); nose(); hood(); flank(); wings(); tail(); engines(); ringmount(); balls()
    with joint('prop'): prop()
    with joint('top'): top()
    with joint('twin'): twin()
def build(): parts(); return kit.finish()

PALE = (0.215, 0.23, 0.24)   # its underside
def paints(P):
    """paint.py's materials as an aircraft wears them (air.py), a pale underside, soot behind the exhausts"""
    if hasattr(P, 'strike'): return
    def soot(t):
        x, y, z = t.xyz(t.pos()); z = t.mul(y, -1.0); ax = t.m('ABSOLUTE', x)   # (Blender's y: ahead)
        d = lambda c: t.step(t.m('ABSOLUTE', t.m('SUBTRACT', ax, c)), 0.42, 0.05)
        s = t.sat(t.add(d(4.87), t.add(d(9.67), t.add(d(4.33), d(9.13))))); body = t.n('Attribute', attribute_type='OBJECT', attribute_name='pale').outputs['Fac']
        return t.mul(t.mul(t.mul(s, t.step(t.up(), 0.1, -0.2)), t.mul(t.step(z, -0.1, 0.5), t.step(z, 2.4, 0.9))), t.mul(body, t.step(t.noise(1.0, 5, 0.7, t.pos((9, 0.9, 9))), 0.3, 0.7, 0.35, 0.95)))
    d = P.dress; P.dress = lambda *a: None; wear(P, None, dict(body=7.0, prop=7.0, top=7.0, twin=7.0), soot); P.dress = d; P.strike = base = P.surface
    def surface(t, n):
        if n == 'mark': return (0.32, 0.36, 0.42), 0.0, 0.55, 0.0, 0.0
        if n == 'lens': return (0.5, 0.5, 0.46), 0.0, 0.08, 0.0, 0.0
        if n == 'wire': return (0.02, 0.02, 0.02), 0.0, 0.7, 0.0, 0.0
        c, p, r, m, h = base(t, n)
        if n in ('paint', 'stencil'):
            k = t.mul(t.n('Attribute', attribute_type='OBJECT', attribute_name='pale').outputs['Fac'], t.step(t.add(t.up(), t.mul(t.m('SUBTRACT', t.noise(0.9, 3, 0.5), 0.5), 0.45)), -0.20, -0.30))
            c = t.mix(1.0, c, t.mix(1.0, PALE, t.mul(k, p), 'MULTIPLY'), 'ADD'); p = t.mul(p, t.add(1.0, t.mul(k, -0.72)))
        return c, p, r, m, h
    P.surface = surface
def dress(P, give=None):
    import bpy
    paints(P)
    for o in bpy.context.scene.objects:
        if 'joint' in o: o['pale'] = 1.0 if o['joint'] == 'body' else 0.0
    P.dress(give)
def assemble(by, B_, aim=(0.5, 0.35)):
    """its parts at their joints, for a picture (B_: the game's axes to Blender's)"""
    import bpy
    def place(j, M, first=True):
        for o in by.get(j, ()):
            c = o if first else o.copy()
            if not first: bpy.context.scene.collection.objects.link(c)
            c.matrix_world = B_ @ M @ B_.inverted()
    for i, p in enumerate(PROPS): place('prop', at(p) @ rz(0.4 + i), i == 0)
    place('top', at(TOP) @ ry(-aim[0])); place('twin', at(TWIN) @ ry(-aim[0]) @ rx(aim[1])); place('twin', at(TAIL) @ ry(math.pi), False); place('twin', at(BALL) @ rx(-0.12), False)

if __name__ == '__main__':
    from air import save
    save(build)
