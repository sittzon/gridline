"""The Kessar's light vehicle at full detail: the original the game's team 1 jeep is baked from, as jeep.py is the Vael's.
The design is build_jeep_b's in build_models.py: an open-topped armoured scout car - slab sides, the plates over the waist
leaning in, a wedge bonnet with a shuttered nose and the spare wheel on it, mudguards the whole length, two visor flaps over a
low strip of glass, sand channels on the flanks, a side exhaust, and a heavy machine gun on a post between the seats.
The wheels, axles, steering wheel, controls and seats are jeep.py's; the gun turns on the same pivot, so the game treats
the two alike (writeJeepMesh in public/js/models.js, VDEF[1] in shared/vehicles.js)."""
import math, sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *
from air import L, lay, rod, tri, rrect
import kit, jeep
from jeep import LIT, MAIN, DENS, SETTLE, UP, FWD, OUT, AFT, MG, WHEEL, JOINTS, WHEELS, arc, round_poly, swage, plate_bolts, cushion, tools

SPARE, CAMO = (0, 1.44, -1.57), 'tiger'
W, YS, YM, YB, YF, ZF, ZT, FA, RA, AR = 0.9, 0.62, 1.1, 1.5, 0.85, -0.95, 2.05, -1.38, 1.35, 0.5   # half width at the waist, sill, waist, top edge, floor, firewall, stern, axles, arch
LEAN = math.atan2(0.14, YB - YM); SLAB = at((W, YM, 0), rz(LEAN))   # the plate over the waist: x out of it, y up it from the waist, z along the hull
TOP = math.hypot(0.14, YB - YM)
def ux(y): return W - 0.14 * (y - YM) / (YB - YM)   # the upper plate's face at a height
def up(z): return TOP - 0.0636 * (z - ZF) / (ZT - ZF)   # how far up the plate goes there: it drops a little toward the stern
def stud(p, n, r=0.0125, mat='paint'):
    """an armour plate's conical bolt head"""
    if hi(): stamp('stud', lambda: lathe('m', [(1.0, -0.2), (1.0, 0.1), (0.72, 0.52), (0.42, 0.6), (0, 0.6)], None, 14), along(p, n) @ Matrix.Scale(r, 4), {'m': mat})

# ---- the hull ------------------------------------------------------------------------------------------------------------------------------
def hull():
    zc = (ZF + ZT) / 2
    with stand(): box('paint', (0, YF - 0.035, zc), (2 * W - 0.06, 0.07, ZT - ZF), 0.006)
    for i in range(9): swage([(-0.55, YF - 0.001, -0.75 + i * 0.16), (0.55, YF - 0.001, -0.75 + i * 0.16)], 0.05, 0.008, up=UP)
    for i in range(5): swage([(-0.7, YF - 0.001, 0.98 + i * 0.2), (0.7, YF - 0.001, 0.98 + i * 0.2)], 0.06, 0.009, up=UP)
    prism('paint', round_poly([(-0.13, YF - 0.01), (0.13, YF - 0.01), (0.1, YF + 0.12), (-0.1, YF + 0.12)], [0, 0, 0.03, 0.03]), 'z', -0.9, 0.6, 0.004)
    if hi():
        for x in (-0.45, 0.45): box('rubber', (x, YF + 0.006, -0.52), (0.4, 0.012, 0.34), 0.004); [box('rubber', (x, YF + 0.0135, -0.52 + (i - 5) * 0.029), (0.37, 0.005, 0.012), 0.002) for i in range(11)]
    for s in (-1, 1):
        with side(s):
            # the lower plate, cut out over the rear wheel, its housing behind; the plate over it, leaning in
            n = 20 if hi() else L(6, 4, 3)
            with stand(): prism('paint', [(ZF, YS), (RA - 0.462, YS)] + arc(RA, 0.43, AR, 158, 22, n) + [(RA + 0.462, YS), (ZT - 0.25, YS), (ZT, YS + 0.3), (ZT, YM), (ZF, YM)], 'x', W - 0.03, W, 0.004, marks=L(((0.52, 0.68, 0.664, 0.696), (0.08, 0.16, 0.874, 0.906)), (), ()) if not hi() else ())
            box('paint', (0.82, 0.9, RA), (0.12, 0.13, 1.06), 0.012)
            with frame(SLAB), stand(): prism('paint', [(ZF, 0), (ZT, 0), (ZT, up(ZT)), (ZF, up(ZF))], 'x', -0.03, 0, 0.004, marks=L(((-0.83, -0.59, 0.115, 0.305),), ((-0.83, -0.59, 0.115, 0.305),), ()) if not hi() else ())   # (its number)
            weld([(W - 0.001, YM, z) for z in (ZF + 0.01, 0.0, ZT - 0.01)], 0.009); weld([(W - 0.03, YM, z) for z in (ZF + 0.01, 0.0, ZT - 0.01)], 0.008)
            # the top edge: a rolled rim, padded beside the seats
            sweep('paint', [(ux(YB) - 0.014, YB - 0.003, ZF + 0.005), (ux(YB - 0.0572) - 0.014, YB - 0.063, ZT - 0.005)], circ(0.019, 16 if hi() else 6))
            if hi():
                p = lambda z: Vector((ux(YB) - 0.014 + 0.02 * (z - ZF) / 3.0, YB - 0.003 - 0.06 * (z - ZF) / 3.0, z)); sweep('canvas', [p(-0.42 + i * 0.05) for i in range(16)], circ(0.031, 16)); [ring('strap', p(z), AFT, 0.031, 0.0035, 24, 6) for z in (-0.36, -0.14, 0.08, 0.27)]
                for k in range(18):
                    z = ZF + 0.1 + k * 0.168
                    if not -0.52 < z < 0.42: stud((W, YM - 0.035, z), OUT); stud(SLAB @ Vector((0, 0.03, z)), SLAB.to_3x3() @ Vector(OUT))
                [stud((W, YS + 0.035, z), OUT) for z in (-0.88, -0.68, 0.5, 0.68)]; [stud((W, y, 1.99), OUT) for y in (0.95, 1.03)]
            door(s)
def door(s):
    """a door each side, in both plates: its own armour laid on, a rubber seal round it, two hinges, a handle, a pistol port"""
    a, b = -0.47, 0.37
    prism('paint', round_poly([(a, 0.7), (b, 0.7), (b, YM + 0.001), (a, YM + 0.001)], [0.03, 0.03, 0, 0]) if hi() else [(a, 0.7), (b, 0.7), (b, YM), (a, YM)], 'x', W - 0.002, W + 0.009, 0.0025)
    with frame(SLAB): prism('paint', [(a, -0.001), (b, -0.001), (b, up(b) - 0.035), (a, up(a) - 0.035)], 'x', -0.002, 0.009, 0.0025)
    if hi():
        n = SLAB.to_3x3() @ Vector(OUT); q = lambda y, z, x=0.001: SLAB @ Vector((x, y, z))
        sweep('rubber', [(W + 0.001, YM, a - 0.006), (W + 0.001, 0.72, a - 0.006), (W + 0.001, 0.694, a + 0.02), (W + 0.001, 0.694, b - 0.02), (W + 0.001, 0.72, b + 0.006), (W + 0.001, YM, b + 0.006)], circ(0.005, 8))
        for z in (a - 0.006, b + 0.006): sweep('rubber', [q(0, z), q(up(z) - 0.03, z)], circ(0.005, 8))
        weld([(W + 0.009, YM + 0.003, z) for z in (a + 0.01, b - 0.01)], 0.008)
        for y in (0.82, 1.03):   # the hinges at its front edge, on the lower plate
            hinge((W + 0.014, y - 0.045, a - 0.006), (W + 0.014, y + 0.045, a - 0.006), OUT, 0.0125, 3); prism('paint', round_poly([(a, y - 0.032), (a + 0.15, y - 0.02), (a + 0.15, y + 0.02), (a, y + 0.032)], [0, 0.015, 0.015, 0]), 'x', W + 0.008, W + 0.016, 0.0025); [stud((W + 0.016, y, a + 0.05 + i * 0.06), OUT, 0.0095) for i in range(2)]
            prism('paint', round_poly([(a - 0.012, y - 0.032), (a - 0.08, y - 0.024), (a - 0.08, y + 0.024), (a - 0.012, y + 0.032)], [0, 0.012, 0.012, 0]), 'x', W - 0.001, W + 0.012, 0.0025); stud((W + 0.012, y, a - 0.05), OUT, 0.0095)
        lathe('gear', [(0.026, 0), (0.026, 0.006), (0.017, 0.011), (0.014, 0.026), (0, 0.026)], along((W + 0.009, 1.02, b - 0.07), OUT), 28); tube('gear', [(W + 0.03, 1.02, b - 0.07), (W + 0.036, 1.02, b - 0.12), (W + 0.034, 1.014, b - 0.19)], 0.0085, 0.02, 12)   # the handle, turned down flat
        with frame(SLAB @ at((0.009, 0.19, 0.16))):   # the pistol port, swung on one bolt
            prism('paint', round_poly([(-0.055, -0.05), (0.055, -0.05), (0.055, 0.05), (-0.055, 0.05)], 0.02), 'x', -0.001, 0.009, 0.003); lathe('gear', [(0.013, 0.008), (0.013, 0.017), (0, 0.019)], along((0, 0.034, 0.036), OUT), 6); box('gear', (0.0125, -0.02, -0.03), (0.008, 0.012, 0.045), 0.003)
        tube('gear', [(W - 0.03, 1.02, b - 0.07), (W - 0.062, 1.02, b - 0.07), (W - 0.066, 1.02, b - 0.17)], 0.0075, 0.015, 10); box('canvas', (W - 0.039, 0.99, -0.12), (0.022, 0.2, 0.3), 0.008); box('strap', (W - 0.052, 1.05, -0.12), (0.006, 0.05, 0.26), 0.002)   # inside: a lever, a map pocket

SHELF = [(-2.2, 0.82), (-1.95, 1.0), (-0.85, 1.0), (-0.7, 0.92), (0.75, 0.92), (0.9, 1.0), (1.95, 1.0), (2.15, 0.84)]
def mudguards():
    """a shelf the whole length of the hull, lifted over each wheel, a skirt round the wheel's top"""
    for s in (-1, 1):
        with side(s):
            P = fillet([(1.04, y, z) for z, y in SHELF], 0.06, 5) if hi() else [Vector((1.04, y, z)) for z, y in SHELF]; Q_ = [(p.z, p.y) for p in P]; t = 0.005 if hi() else 0.02
            def strip(x, z0, z1):
                A = [q for q in Q_ if z0 < q[0] < z1]; y = lambda z: next(a[1] + (b[1] - a[1]) * (z - a[0]) / (b[0] - a[0]) for a, b in zip(Q_, Q_[1:]) if a[0] <= z <= b[0]); A = [(z0, y(z0))] + A + [(z1, y(z1))]
                prism('paint', A + [(z, h - t) for z, h in A[::-1]], 'x', x, 1.04, 0.0015)
            strip(0.6, -2.199, -0.93); strip(W - 0.02, -0.931, 2.149)
            if hi():
                sweep('paint', [Vector((1.04, p.y - 0.004, p.z)) for p in P], circ(0.0105, 12))   # its edge rolled over a wire
                for z, y in (SHELF[0], SHELF[-1]): sweep('paint', [(0.62 if z < 0 else 0.89, y - 0.003, z), (1.036, y - 0.003, z)], circ(0.009, 12))
                sweep('paint', [Vector((W + 0.001, p.y + 0.002, p.z)) for p in P if ZF < p.z < 2.0], [(-0.002, -0.004), (0.02, -0.002), (0.004, 0.018), (-0.002, 0.02)], up=UP)   # the angle it's bolted on
                [bolt((0.935, 1.0005, z), UP, 0.0075) for z in (-0.88, 1.0, 1.25, 1.5, 1.75, 1.92)] + [bolt((0.935, 0.9205, z), UP, 0.0075) for z in (-0.6, -0.35, -0.1, 0.15, 0.4, 0.66)]
                for x in (0.78, 0.94): swage([(x, 0.9995, -1.72), (x, 0.9995, -1.0)], 0.03, 0.006, up=UP)
                prism('rubber', rrect(0.1, 0.8, 0.02, 0.975, 0.02), 'y', 0.9195, 0.926, 0.001); [box('rubber', (0.975, 0.9265, -0.35 + i * 0.03), (0.084, 0.004, 0.013), 0.0015) for i in range(26)]   # where they climb in
            for z in (FA, RA):   # the skirt: down from the shelf to an arch over the tyre
                n = 18 if hi() else L(6, 4, 2); A = arc(z, 0.43, 0.475, 152, 28, n)
                with stand(): prism('paint', [(A[0][0], 0.998), (A[0][0], A[0][1])] + A[1:-1] + [(A[-1][0], A[-1][1]), (A[-1][0], 0.998)], 'x', 1.026, 1.037, 0.002, marks=L(((z - 0.075, z + 0.075, 0.934, 0.976),), (), ()) if not hi() else ())
                if hi(): sweep('paint', [(1.032, y, z_) for z_, y in A], circ(0.0085, 10)); [rivet((1.037, 0.978, z - 0.36 + i * 0.09), OUT, 0.006) for i in range(9)]
            with stand(1): prism('rubber', [(0.9, 0.85), (1.035, 0.85), (1.03, 0.5), (0.905, 0.5)], 'z', 2.146, 2.153, 0.002)
            if hi():
                box('gear', (0.968, 0.843, 2.156), (0.135, 0.03, 0.005), 0.0015); [bolt((x, 0.843, 2.158), AFT, 0.0055, 'gear') for x in (0.92, 1.015)]   # a mud flap
def channels():
    """the sand channels: pressed steel with two rows of flanged holes, on brackets over the flank, strapped down"""
    z0, z1 = 0.46, 1.8
    for s in (-1, 1):
        with side(s):
            with frame(SLAB @ at((0.034, 0.2, 0))):
                H = [(z0 + 0.12 + i * (z1 - z0 - 0.24) / 6, e * 0.066) for i in range(7) for e in (-1, 1)]
                if hi():
                    prism('olive', rrect(z1 - z0, 0.28, 0.02, (z0 + z1) / 2, 0), 'x', 0, 0.004, 0.001, 1, [[(z + math.cos(k / 20 * math.tau) * 0.034, y + math.sin(k / 20 * math.tau) * 0.034) for k in range(20)] for z, y in H])
                    for z, y in H: lathe('olive', [(0.0335, 0.004), (0.036, 0.0045), (0.0365, 0.0015), (0.034, -0.009), (0.0322, -0.0095), (0.0325, 0.001), (0.0335, 0.004)][::-1], along((0, y, z), OUT), 24)
                    for e in (-1, 1): sweep('olive', [(0.002, e * 0.139, z0 + 0.01), (0.002, e * 0.139, z1 - 0.01)], [(-0.004, -0.02), (0.004, -0.02), (0.004, 0.012), (-0.004, 0.012)], up=UP); swage([(0.004, 0, z0 + 0.04), (0.004, 0, z1 - 0.04)], 0.026, 0.008, 'olive')
                    for z in (z0 + 0.22, z1 - 0.22): [box('gear', (-0.02, e * 0.12, z), (0.034, 0.03, 0.05), 0.003) for e in (-1, 1)]; bar('strap', [(-0.03, 0.16, z), (0.008, 0.16, z), (0.017, 0.12, z), (0.017, -0.12, z), (0.008, -0.16, z), (-0.03, -0.16, z)], 0.004, 0.042, 0.012, up=AFT); box('gear', (0.021, 0.05, z), (0.006, 0.05, 0.052), 0.002); box('gear', (0.025, 0.05, z), (0.004, 0.012, 0.056), 0.0015)
                else: box('olive', (0, 0, (z0 + z1) / 2), (0.022, 0.29, z1 - z0)); [box('strap', (0.015, 0, z), (0.01, 0.31, 0.044)) for z in (z0 + 0.22, z1 - 0.22)] if kit.Q == 0 else None

# ---- the bonnet, the nose ---------------------------------------------------------------------------------------------------------------------
B0, B1 = (-2.05, 0.66, 1.16), (ZF, 0.78, 1.44)   # the bonnet's stations behind the nose: z, half width, top
def deck(z): return B0[2] + (z - B0[0]) / (B1[0] - B0[0]) * (B1[2] - B0[2])
def half(z): return B0[1] + (z - B0[0]) / (B1[0] - B0[0]) * (B1[1] - B0[1])
SLOPE = math.atan2(B1[2] - B0[2], B1[0] - B0[0]); DECK = Vector((0, math.cos(SLOPE), -math.sin(SLOPE)))
def bonnet():
    sec = lambda w, yb, yt: [(-w, yb), (w, yb), (w, yt - 0.1), (w - 0.14, yt), (-(w - 0.14), yt), (-w, yt - 0.1)]
    loft('paint', [(-2.22, sec(0.6, 0.7, 1.02)), (B0[0], sec(B0[1], 0.7, B0[2])), (B1[0], sec(B1[1], 0.7, B1[2]))], 0.007 if hi() else 0.0, 3)
    D = lambda x, z, y=0.0: Vector((x, deck(z), z)) + DECK * y; tilt = rx(-SLOPE)
    if hi():
        prism('paint', round_poly([(-0.47, -0.5), (0.47, -0.5), (0.52, 0.5), (-0.52, 0.5)], 0.03), 'y', -0.004, 0.009, 0.003, M=at(D(0, -1.52), tilt))   # the lid, an armour plate laid over the opening
        [stud(D(x, z, 0.0), DECK) for z in (-1.99, -1.0) for x in (-0.5, -0.17, 0.17, 0.5)]
        for e in (-0.3, 0.3): hinge(D(e - 0.09, -1.0, 0.012), D(e + 0.09, -1.0, 0.012), DECK, 0.0115, 5); prism('paint', rrect(0.15, 0.1, 0.01), 'y', 0.007, 0.016, 0.002, M=at(D(e, -1.065), tilt)); [stud(D(e + k * 0.045, -1.065, 0.016), DECK, 0.0095) for k in (-1, 1)]
        for e in (-0.36, 0.36): handle(D(e - 0.06, -1.965, 0.008), D(e + 0.06, -1.965, 0.008), DECK, 0.032, 0.0075, 'gear')
        for s in (-1, 1):   # seams along the chamfers, a hatch in each flank with its louvres, the clips of a tow cable
            weld([(s * (half(z) - 0.14), deck(z) + 0.001, z) for z in (-2.04, -1.5, -0.96)], 0.008); weld([(s * (half(z) + 0.0005), deck(z) - 0.1, z) for z in (-2.04, -1.5, -0.96)], 0.008)
    # louvres in the lid, ahead of the spare and behind it
    for z in (-1.93, -1.875) if hi() else ():
        prism('paint', [(-0.045, 0.0), (0.03, 0.0), (0.03, 0.006), (-0.04, 0.024), (-0.045, 0.02)], 'x', -0.36, 0.36, 0.002, M=at(D(0, z, 0.008), tilt)); box('dark', D(0, z - 0.041, 0.018), (0.68, 0.012, 0.006), 0.0, tilt)
    # the spare's seat: a dished ring on the lid, the stud through the wheel, a three-armed clamp screwed down on it
    c = Vector(SPARE); g = D(0, -1.57); lathe('gear', [(0.2, 0.004), (0.2, 0.02), (0.13, 0.034), (0.1, 0.05), (0.1, 0.1), (0, 0.1)], along(c - DECK * 0.146 - DECK * 0.012, DECK, 0, AFT), 40)
    if hi():
        X = along(c + DECK * 0.066, DECK, 0, AFT); lathe('steel', [(0.012, -0.135), (0.012, 0.074), (0.009, 0.078), (0, 0.078)], X, 18)
        for i in range(3): a = i / 3 * math.tau; bar('gear', [X @ Vector((math.cos(a) * r, math.sin(a) * r, h)) for r, h in ((0.02, 0.062), (0.1, 0.058), (0.16, 0.02))], 0.01, 0.03, 0.02, up=DECK)
        with frame(X): lathe('gear', [(0.0, 0.055), (0.034, 0.055), (0.034, 0.066), (0.02, 0.07), (0.018, 0.084), (0, 0.084)], None, 28); [box('gear', (math.cos(a) * 0.045, math.sin(a) * 0.045, 0.076), (0.06, 0.016, 0.012), 0.004, rz(a)) for a in (0.5, 0.5 + math.pi)]
        for s in (-1, 1): bar('strap', [D(s * 0.33, -1.72, 0.01), D(s * 0.4, -1.70, 0.12), D(s * 0.33, -1.66, 0.306), D(s * 0.2, -1.62, 0.31)], 0.004, 0.036, 0.05, up=FWD); box('gear', D(s * 0.33, -1.72, 0.012), (0.05, 0.012, 0.05), 0.003, tilt)
def nose():
    """the radiator behind six armoured slats, its frame bolted on; the bumper with its push bar; the lamps on the mudguards"""
    N = rx(0.3); F = at((0, 0.895, -2.245), N); prism('paint', rrect(1.12, 0.42, 0.012), 'z', -0.012, 0.03, 0.004, 2, [rrect(0.96, 0.31, 0.01)], M=F)
    with frame(F):
        box('paint', (0, 0, 0.09), (1.1, 0.41, 0.12), 0.004); box('dark', (0, 0, 0.028), (0.97, 0.32, 0.006), 0.0)   # (its cheeks, back into the bonnet)
        for i in range(6 if hi() or kit.Q == 0 else 3):
            y = -0.13 + i * 0.052 if hi() or kit.Q == 0 else -0.1 + i * 0.1; box('paint', (0, y, 0.004), (0.965, 0.044, 0.007), 0.002, rx(-0.75))
        if hi():
            [stud((x, y, -0.012), FWD) for y in (-0.183, 0.183) for x in (-0.5, -0.3, -0.1, 0.1, 0.3, 0.5)]; [stud((e * 0.52, y, -0.012), FWD) for e in (-1, 1) for y in (-0.06, 0.06)]
            box('gear', (0.18, 0, -0.018), (0.014, 0.28, 0.008), 0.002); [box('gear', (0.18, -0.13 + i * 0.052, -0.012), (0.02, 0.012, 0.016), 0.002) for i in range(6)]   # the rod that shuts them
    prism('gear', [(-2.41, 0.585), (-2.3, 0.585), (-2.3, 0.735), (-2.41, 0.735)], 'x', -0.95, 0.95, 0.01, 3)
    for e in (-1, 1):
        box('gear', (e * 0.4, 0.63, -2.25), (0.08, 0.09, 0.14), 0.005)
        bar('gear', [(e * 0.3, 0.6, -2.425), (e * 0.3, 1.09, -2.425)], 0.05, 0.03, 0, up=FWD); box('gear', (e * 0.3, 1.08, -2.4), (0.05, 0.05, 0.05), 0.006)
        if hi(): [bolt((e * 0.3, y, -2.44), FWD, 0.0105, 'gear') for y in (0.63, 0.69)]; [bolt((e * x, 0.66, -2.41), FWD, 0.0125, 'gear') for x in (0.42, 0.88) if e < 0 or x < 0.5]; bar('gear', [(e * 0.3, 1.0, -2.41), (e * 0.3, 0.98, -2.27)], 0.036, 0.012, 0, up=OUT)
    box('gear', (0, 1.08, -2.425), (0.72, 0.055, 0.05), 0.01, None, None, 3)
    if hi():
        box('rubber', (0, 1.08, -2.453), (0.6, 0.044, 0.012), 0.004); [bolt((x, 1.08, -2.459), FWD, 0.007, 'gear') for x in (-0.24, 0, 0.24)]
        prism('stencil', rrect(0.31, 0.085, 0.004, 0.775, 0.66), 'z', -2.4112, -2.41, 0.0); text('dark', 'KB 6318', lay((0.785, 0.66, -2.4112), (-1, 0, 0), UP), 0.058)
        rope('steel', [(-0.7, 1.022, -1.97), (-0.735, 1.03, -1.6), (-0.76, 1.028, -1.3), (-0.8, 1.024, -1.0)], 0.0125, 0.1); [box('gear', (x, 1.03, z), (0.05, 0.05, 0.03), 0.004) for x, z in ((-0.72, -1.75), (-0.775, -1.15))]; ring('steel', (-0.7, 1.028, -2.0), UP, 0.036, 0.0125, 28, 10)   # a tow cable along the bonnet's foot
    for s in (-1, 1):
        with side(s):   # a lamp in its armoured pod, on a foot, a wire guard bent before it
            with frame(at((0.84, 1.12, -1.75), ry(math.pi))):
                if kit.Q == 2: kit.lathe_as('paint', [(0, -0.02), (0.13, 0.08), (0.13, 0.228), (0, 0.228)], None, 4, math.pi / 4)
                lathe('paint', [(0, -0.03), (0.05, -0.028), (0.082, -0.012), (0.1, 0.02), (0.11, 0.22), (0.112, 0.236), (0.108, 0.241), (0.1, 0.236)], None, 44); lathe('steel', [(0.111, 0.224), (0.1, 0.23), (0.098, 0.234), (0.094, 0.236), (0.088, 0.23)], None, 44); kit.lathe_as('lamp', [(0.0905, 0.226), (0.07, 0.234), (0.036, 0.239), (0, 0.2405)] if hi() else [(0.098, 0.232), (0, 0.24)], None, 36 if hi() else L(14, 8, 5))
                if hi(): prism('paint', arc(0, 0, 0.1165, 30, 150, 16) + arc(0, 0, 0.112, 30, 150, 16)[::-1], 'z', 0.2, 0.29, 0.0015); [screw((math.cos(a) * 0.107, math.sin(a) * 0.107, 0.24), AFT, 0.004) for a in (-0.4, math.pi + 0.4, -math.pi / 2)]
            box('paint', (0.84, 1.012, -1.86), (0.09, 0.03, 0.14), 0.006)
            if hi(): [bolt((0.84 + e * 0.034, 1.027, -1.86 + g * 0.055), UP, 0.0065) for e in (-1, 1) for g in (-1, 1)]; tube('rubber', [(0.84, 1.1, -1.725), (0.8, 1.04, -1.69), (0.72, 1.025, -1.68)], 0.0055, 0.03, 8)
            if hi() or kit.Q == 0: (tube if hi() else lambda m, P, r, b, n: [rod(m, a, b_, r, 4) for a, b_ in zip(P, P[1:])])('gear', [(0.72, 0.965, -1.985), (0.72, 1.26, -2.05), (0.96, 1.26, -2.05), (0.96, 0.965, -1.985)], 0.0115, 0.04, 14)

# ---- the scuttle, the glass, the visors ------------------------------------------------------------------------------------------------------------
def scuttle():
    box('paint', (0, 1.225, -0.83), (1.56, 0.45, 0.25), 0.014, None, None, 3); box('paint', (0, 0.93, ZF + 0.015), (1.7, 0.2, 0.04), 0.006); prism('gear', rrect(1.5, 0.24, 0.02, 0, 1.28), 'z', -0.706, -0.69, 0.004)
    for x, y, r in ((-0.62, 1.3, 0.045), (-0.28, 1.3, 0.045), (-0.12, 1.3, 0.045), (-0.2, 1.205, 0.026), (-0.05, 1.205, 0.026)):
        with frame(along((x, y, -0.69), AFT)):
            kit.lathe_as('dark', [(r * 1.14, -0.004), (r * 1.14, 0.006), (r * 1.06, 0.01), (r * 0.98, 0.009), (r * 0.96, 0.003), (0, 0.003)], None, 36 if hi() else L(12, 6, 4))
            if hi():
                for k in range(11): a = (-0.7 + k * 0.14) * math.pi - math.pi / 2; box('stencil', (math.cos(a) * r * 0.8, math.sin(a) * r * 0.8, 0.0034), (r * (0.2 if k % 5 == 0 else 0.12), r * 0.03, 0.0008), 0.0, rz(a))
                box('stencil', (math.cos(2.1) * r * 0.32, math.sin(2.1) * r * 0.32, 0.0045), (r * 0.72, r * 0.05, 0.0008), 0.0, rz(2.1)); lathe('dark', [(r * 0.12, 0.003), (r * 0.12, 0.006), (0, 0.006)], None, 14)
    if hi():
        # the wireless set before the commander: a case in its rack, knobs, a dial, a speaker's slots; its handset on a hook
        box('olive', (0.4, 1.29, -0.655), (0.4, 0.17, 0.09), 0.006, None, None, 3); box('gear', (0.4, 1.198, -0.65), (0.44, 0.012, 0.11), 0.003); [box('gear', (0.4 + e * 0.212, 1.25, -0.655), (0.008, 0.11, 0.1), 0.002) for e in (-1, 1)]
        [lathe('dark', [(0.017, 0), (0.0165, 0.012), (0.013, 0.015), (0, 0.015)], along((0.25 + i * 0.05, 1.245, -0.61), AFT), 18) for i in range(4)]; prism('stencil', rrect(0.12, 0.034, 0.004, 0.285, 1.325), 'z', -0.61, -0.6092, 0.0); box('red', (0.285, 1.325, -0.609), (0.003, 0.03, 0.0015), 0.0); [box('dark', (0.51, 1.26 + i * 0.013, -0.6098), (0.12, 0.005, 0.002), 0.0) for i in range(7)]
        tube('dark', [(0.44, 1.23, -0.612), (0.46, 1.16, -0.59), (0.55, 1.13, -0.6), (0.62, 1.2, -0.64), (0.655, 1.27, -0.655)], 0.005, 0.04, 8); box('dark', (0.66, 1.3, -0.665), (0.04, 0.16, 0.035), 0.01, rz(0.08), None, 3)
        for i, x in enumerate((0.02, 0.06, 0.1)): cyl('steel', (x, 1.21, -0.691), (x, 1.21, -0.674), 0.0045, None, 12, 0.001); lathe('gear', [(0.0085, 0), (0.0085, 0.003), (0.005, 0.0035)], along((x, 1.21, -0.69), AFT), 6)
        lathe('red', [(0.009, 0), (0.008, 0.006), (0, 0.008)], along((-0.45, 1.375, -0.69), AFT), 16); [screw((x, y, -0.69), AFT, 0.005, 'gear') for x in (-0.72, -0.4, 0.14, 0.72) for y in (1.18, 1.38)]
        tube('rubber', [(-0.28, 1.17, -0.7), (-0.32, 1.02, -0.74), (-0.36, 0.95, -0.86)], 0.008, 0.05, 8)
        weld([(x, 1.449, -0.955) for x in (-0.62, 0, 0.62)], 0.009)
    jeep.controls()
def glass():
    """a low strip of armoured glass in a heavy frame; over it the two visor flaps, propped open"""
    if hi():
        prism('gear', rrect(1.6, 0.262, 0.014, 0, 1.61), 'z', -0.872, -0.83, 0.005, 3, [rrect(0.71, 0.176, 0.016, e * 0.39, 1.612) for e in (-1, 1)])
        for e in (-1, 1): sweep('rubber', [(x, y, -0.851) for x, y in rrect(0.71, 0.176, 0.016, e * 0.39, 1.612)], [(-0.005, -0.014), (0.007, -0.014), (0.007, 0.014), (-0.005, 0.014)], True, up=AFT); prism('glass', rrect(0.706, 0.172, 0.014, e * 0.39, 1.612), 'z', -0.86, -0.842, 0.0)
        [bolt((x, y, -0.872), FWD, 0.008, 'gear') for y in (1.495, 1.725) for x in (-0.74, -0.4, 0.0, 0.4, 0.74)] + [bolt((x, y, -0.83), AFT, 0.008, 'gear') for y in (1.495, 1.725) for x in (-0.74, -0.4, 0.0, 0.4, 0.74)]
        for e in (-1, 1): prism('gear', [(-0.83, 1.46), (-0.73, 1.46), (-0.822, 1.6), (-0.83, 1.6)], 'x', e * 0.72 - 0.004, e * 0.72 + 0.004, 0.002)
    else:
        with stand():
            f = 0.075 if kit.Q == 2 else 0.0; [box('gear', c, (max(s[0], f), max(s[1], f), s[2])) for c, s in (((0, 1.5, -0.851), (1.6, 0.046, 0.042)), ((0, 1.72, -0.851), (1.6, 0.046, 0.042)), ((-0.772, 1.61, -0.851), (0.056, 0.174, 0.042)), ((0.772, 1.61, -0.851), (0.056, 0.174, 0.042)), ((0, 1.61, -0.851), (0.07, 0.174, 0.042)))]
            [tri([(e * 0.39 + a * 0.36, 1.61 + b * 0.09, -0.851) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))], [(0, 1, 2, 3)], n, 'glass') for e in (-1, 1) for n in (FWD, AFT)]
    for s in (-1, 1):
        V = at((s * 0.39, 1.9, -1.02), rx(0.5))
        slot = rrect(0.3, 0.026, 0.008, 0, -0.03)
        with stand(): prism('paint', round_poly([(-0.37, -0.215), (0.37, -0.215), (0.37, 0.215), (-0.37, 0.215)], 0.02) if hi() else [(-0.37, -0.215), (0.37, -0.215), (0.37, 0.215), (-0.37, 0.215)], 'y', -0.007, 0.007, 0.003, 2, [slot] if hi() else (), M=V)
        if hi():
            with frame(V):
                prism('paint', rrect(0.4, 0.1, 0.012, 0, -0.03), 'y', 0.006, 0.014, 0.002, 2, [slot]); [stud((x, 0.013, -0.03), UP, 0.0095) for x in (-0.175, 0.175)]; [stud((x, 0.007, z), UP) for z in (-0.18, 0.12) for x in (-0.32, 0, 0.32)]
                prism('canvas', rrect(0.66, 0.05, 0.012, 0, -0.18), 'y', -0.024, -0.006, 0.006, 3)   # the pad along its underside
            for x in (-0.24, 0.24): hinge(Vector((s * 0.39 + x - 0.05, 1.782, -0.818)), Vector((s * 0.39 + x + 0.05, 1.782, -0.818)), UP, 0.0125, 3, 'gear'); box('gear', (s * 0.39 + x, 1.758, -0.835), (0.09, 0.05, 0.012), 0.003); box('gear', V @ Vector((x, 0.009, 0.17)), (0.07, 0.008, 0.1), 0.002, rx(0.5))
        a, b = Vector((s * 0.7, 1.725, -0.868)), V @ Vector((s * 0.31, -0.006, -0.1))   # its prop, a rod in a socket
        cyl('gear', a, b, 0.0095, None, 14, 0.001) if hi() else rod('gear', a, b, L(0.0105, 0.013, 0), L(4, 3, 3)) if kit.Q < 2 else None
        if kit.Q == 0: [prism('gear', [(-0.873, 1.735), (-0.826, 1.735), (-0.808, 1.792), (-0.845, 1.8)], 'x', s * 0.39 + x - 0.05, s * 0.39 + x + 0.05) for x in (-0.24, 0.24)]
        elif kit.Q: prism('gear', [(-0.868, 1.735), (-0.826, 1.735), (-0.808, 1.8), (-0.85, 1.81)], 'x', s * 0.39 - 0.29, s * 0.39 + 0.29)
        if hi(): ball('gear', a, 0.017, 18); lathe('gear', [(0.0165, -0.03), (0.0165, 0.0), (0.0095, 0.004)], along(b, b - a), 18); cyl('gear', a.lerp(b, 0.45), a.lerp(b, 0.62), 0.0135, None, 16, 0.002)

# ---- seats, the gun's post, what it carries, the stern ----------------------------------------------------------------------------------------------------
def seats():
    for s in (-1, 1):   # two pads on bent-tube frames
        x = s * 0.45; cushion((x, 1.18, 0.15), (0.46, 0.12, 0.48), None, True, s * 2.6); cushion((x, 1.5, 0.47), (0.46, 0.09, 0.5), rx(0.16) @ rx(math.pi / 2), True, s * 3.7)
        for e in (-1, 1):
            P = [(x + e * 0.2, YF, 0.36), (x + e * 0.2, 1.115, 0.36), (x + e * 0.2, 1.115, -0.06), (x + e * 0.2, YF, -0.06)]
            if hi(): tube('gear', P, 0.0145, 0.05, 16); tube('gear', [(x + e * 0.19, 1.1, 0.35), (x + e * 0.19, 1.22, 0.482), (x + e * 0.19, 1.71, 0.561)], 0.0135, 0.04, 14); [lathe('gear', [(0.032, 0), (0.032, 0.005), (0.0145, 0.008)], along((x + e * 0.2, YF, z), UP), 20) for z in (0.36, -0.06)]
            elif kit.Q == 0: [rod('gear', a, b, 0.0155, 4) for a, b in zip(P, P[1:])]; rod('gear', (x + e * 0.19, 1.11, 0.365), (x + e * 0.19, 1.71, 0.561), 0.0135, 4)
        if kit.Q: box('gear', (x, 0.985, 0.15), (0.4, 0.29, 0.42))
        if hi():
            [cyl('gear', (x - 0.2, 1.112, z), (x + 0.2, 1.112, z), 0.011, None, 14, 0.001) for z in (0.0, 0.3)]; [cyl('gear', (x - 0.19, y, z), (x + 0.19, y, z), 0.009, None, 12, 0.001) for y, z in ((1.33, 0.497), (1.6, 0.5405))]
            for e in (-1, 1): bar('strap', [(x + e * 0.21, 1.12, 0.36), (x + e * 0.225, 1.235, 0.33), (x + e * 0.15, 1.257, 0.24), (x + e * 0.05, 1.254, 0.2 + e * 0.02)], 0.0035, 0.042, 0.04, up=(0, 0.3, 1)); box('gear', (x + e * 0.05, 1.259, 0.2 + e * 0.02), (0.05, 0.01, 0.055), 0.003)
    box('gear', (0.5, 1.0, 1.3), (0.4, 0.31, 0.44), 0.012); cushion((0.5, 1.2, 1.3), (0.46, 0.1, 0.5), None, True, 5.5); cushion((0.5, 1.46, 1.6), (0.46, 0.09, 0.42), rx(0.14) @ rx(math.pi / 2), True, 6.4)
    if hi(): [tube('gear', [(0.5 + e * 0.18, 1.12, 1.53), (0.5 + e * 0.18, 1.62, 1.662)], 0.0125, 0.02, 12) for e in (-1, 1)]; [bolt((0.3, y, 1.3 + d), (-1, 0, 0), 0.0075, 'gear') for y in (0.94, 1.1) for d in (-0.17, 0.17)]
def post():
    """the gun's post between the seats, braced to the floor"""
    kit.lathe_as('gear', [(0.045, 0.02), (0.045, 0.62), (0.042, 1.28), (0.06, 1.292), (0.06, 1.345), (0.054, 1.352), (0.0, 1.352)] if kit.Q in (None, 0) else [(0.045, 0), (0.05, 1.352), (0, 1.352)], at((0, YF, 0.25), rx(-math.pi / 2)), 40 if hi() else L(8, 5, 4))
    if hi():
        lathe('gear', [(0.16, 0), (0.16, 0.022), (0.153, 0.028), (0.07, 0.03), (0.055, 0.05), (0.045, 0.06)], along((0, YF, 0.25), UP), 48); [bolt((math.cos(a) * 0.125, YF + 0.028, 0.25 + math.sin(a) * 0.125), UP, 0.012, 'gear') for a in [(i + 0.5) / 8 * math.tau for i in range(8)]]
        [box('gear', (math.cos(a) * 0.075, YF + 0.06, 0.25 + math.sin(a) * 0.075), (0.07, 0.07, 0.008), 0.003, ry(-a)) for a in [i / 4 * math.tau for i in range(4)]]; lathe('gear', [(0.044, 0.64), (0.058, 0.642), (0.058, 0.69), (0.044, 0.692)], along((0, YF, 0.25), UP), 40)
        tube('gear', [(0.055, 2.17, 0.25), (0.1, 2.17, 0.25), (0.112, 2.15, 0.25)], 0.0065, 0.012, 10); ball('grip', (0.116, 2.138, 0.25), 0.012, 14)
        for i in range(3): box('olive', (0, 1.13 + i * 0.12, 0.31), (0.09, 0.03, 0.03), 0.004)   # clips for signal cartridges
    for dx, dz in ((-0.3, 0.6), (0.3, 0.6), (0, -0.2)):
        a, b = Vector((dx, YF, 0.25 + dz)), Vector((dx * 0.12, 1.5, 0.25 + dz * 0.12)); cyl('gear', a, b, 0.019, None, 16, 0.001) if hi() else rod('gear', a, b, 0.02, L(4, 3, 3)) if kit.Q < 2 else None
        if hi(): lathe('gear', [(0.05, 0), (0.05, 0.008), (0.026, 0.012), (0.024, 0.03), (0.019, 0.034)], along(a, UP), 28); [bolt((a.x + e * 0.036, YF + 0.008, a.z), UP, 0.0065, 'gear') for e in (-1, 1)]
def crate(c, s, lid=True):
    """a planked chest: battens, rope handles, a hasp"""
    w, h, l = s
    if not hi(): box('olive', c, s); return
    with frame(at(c)):
        for i in range(3): box('olive', (0, -h / 2 + (i + 0.5) * h / 3 * 0.88, 0), (w - 0.012, h / 3 * 0.88 - 0.003, l - 0.012), 0.003)
        for i in range(4): box('olive', (-w / 2 + (i + 0.5) * w / 4, h / 2 - 0.016, 0), (w / 4 - 0.003, 0.03, l), 0.003)
        for z in (-l / 2 + 0.05, l / 2 - 0.05): box('olive', (0, -0.02, z), (w + 0.008, h * 0.86, 0.045), 0.003); box('gear', (0, h / 2 + 0.001, z), (w + 0.012, 0.004, 0.03), 0.001); [screw((x, h / 2 + 0.003, z), UP, 0.005, 'gear') for x in (-w * 0.4, 0, w * 0.4)]
        for e in (-1, 1): rope('strap', [(-0.07, 0.03, e * (l / 2 - 0.004)), (-0.06, -0.04, e * (l / 2 + 0.03)), (0.06, -0.04, e * (l / 2 + 0.03)), (0.07, 0.03, e * (l / 2 - 0.004))], 0.008, 0.03, 3)
        for e in (-1, 1): text('stencil', '14.5 MM\n80 LINKED', at((e * (w / 2 - 0.0055), -0.02, 0), ry(e * math.pi / 2)), 0.05); box('gear', (w / 2 - 0.003, 0.09, -e * 0.17), (0.008, 0.09, 0.03), 0.002)
def stowage():
    crate((-0.5, 1.02, 1.05), (0.4, 0.34, 0.58))
    for i in range(2): jerry(at((-0.5, YF + 0.002, 1.49 + i * 0.185)))
    if hi():
        box('strap', (-0.5, 1.12, 1.582), (0.36, 0.03, 0.375), 0.002)
        lathe('red', [(0.0, 0.0), (0.05, 0.002), (0.056, 0.01), (0.056, 0.27), (0.045, 0.305), (0.02, 0.32), (0.02, 0.34), (0, 0.34)], at((0.76, YF + 0.002, -0.72), rx(-math.pi / 2)), 32); [ring('gear', (0.76, YF + h, -0.72), UP, 0.0575, 0.003, 32, 6) for h in (0.08, 0.22)]; box('gear', (0.76, YF + 0.35, -0.7), (0.02, 0.03, 0.07), 0.004)
        for k in range(4): rope('strap', [(0.02 + math.cos(a) * (0.16 - k % 2 * 0.012), YF + 0.022 + k * 0.022, 1.74 + math.sin(a) * (0.16 - k % 2 * 0.012)) for a in [j / 10 * math.tau * 0.985 + k for j in range(11)]], 0.0125, 0.08)
    # the camouflage net, rolled across the stern in its straps
    soft('net', (-0.74, 1.545, ZT - 0.12), (0.74, 1.545, ZT - 0.12), 0.25, 0.25, 1.0, (0.22, 0.5, 0.78), 0.016, seed=7)
    if hi(): [box('gear', (x, 1.44, ZT - 0.03), (0.05, 0.05, 0.03), 0.004) for x in (-0.414, 0, 0.414)]
    # the aerial's bracket and base on the left
    prism('gear', [(-0.93, 1.44), (-0.75, 1.44), (-0.75, 1.36), (-0.9, 1.425)], 'z', 1.71, 1.79, 0.004); box('gear', (-0.86, 1.475, 1.75), (0.08, 0.07, 0.08), 0.009)
    kit.lathe_as('rubber', [(0.034, 0), (0.034, 0.02), (0.022, 0.032), (0.03, 0.045), (0.02, 0.058), (0.026, 0.07), (0.016, 0.082), (0.014, 0.1)] if hi() else [(0.034, 0), (0.014, 0.1)], along((-0.86, 1.508, 1.75), UP), 28 if hi() else L(6, 4, 3))
    if kit.Q in (None, 0): cyl('gear', (-0.86, 1.6, 1.75), (-0.86, 1.9, 1.75), 0.0135, 0.0095, 16, 0.002)
    else: rod('gear', (-0.86, 1.42, 1.75), (-0.86, 1.9, 1.75), L(0, 0.018, 0.03), 3)
    if hi(): sweep('steel', [(-0.86 + math.cos(t * 9 * math.tau) * 0.0165, 1.608 + t * 0.09, 1.75 + math.sin(t * 9 * math.tau) * 0.0165) for t in [i / 160 for i in range(161)]], circ(0.0032, 7)); tube('rubber', [(-0.84, 1.45, 1.78), (-0.78, 1.47, 1.8), (-0.74, 1.4, 1.8), (-0.76, 1.1, 1.78)], 0.0055, 0.03, 8)
    # a shovel on the right, under the shelf
    if kit.Q != 2:
        with frame(at((0.004, -0.155, 0.0))): jeep.shovel()
        if hi(): tools([(0.775, -0.3), (0.775, 0.18)], W + 0.014)
def stern():
    y1 = YB - 0.06; e_ = ux(y1) - 0.028
    with stand(): prism('paint', [(-(W - 0.03), YS + 0.3), (W - 0.03, YS + 0.3), (W - 0.03, YM), (e_, y1), (-e_, y1), (-(W - 0.03), YM)], 'z', ZT - 0.035, ZT - 0.002, 0.004); prism('paint', [(ZT - 0.25, YS), (ZT - 0.002, YS + 0.3), (ZT - 0.03, YS + 0.31), (ZT - 0.28, YS + 0.01)], 'x', -(W - 0.03), W - 0.03, 0.003)
    z = ZT - 0.002; box('paint', (0, 1.15, z + 0.004), (0.6, 0.5, 0.014), 0.004)   # the hatch
    if hi():
        sweep('rubber', [(x, y, z + 0.002) for x, y in rrect(0.612, 0.512, 0.014, 0, 1.15)], circ(0.0055, 8), True)
        for y in (0.98, 1.32): hinge((-0.306, y - 0.05, z + 0.016), (-0.306, y + 0.05, z + 0.016), AFT, 0.0125, 3); prism('paint', round_poly([(-0.3, y - 0.03), (-0.12, y - 0.018), (-0.12, y + 0.018), (-0.3, y + 0.03)], [0, 0.014, 0.014, 0]), 'z', z + 0.01, z + 0.018, 0.0025); [stud((-0.25 + i * 0.07, y, z + 0.018), AFT, 0.0095) for i in range(2)]; prism('paint', rrect(0.07, 0.06, 0.01, -0.355, y), 'z', z - 0.001, z + 0.012, 0.002); stud((-0.362, y, z + 0.012), AFT, 0.0095)
        lathe('gear', [(0.028, 0), (0.028, 0.006), (0.018, 0.011), (0.015, 0.028), (0, 0.028)], along((0.23, 1.15, z + 0.011), AFT), 28); tube('gear', [(0.23, 1.15, z + 0.036), (0.23, 1.11, z + 0.042), (0.232, 1.04, z + 0.038)], 0.0085, 0.02, 12)
        [stud((s * x, y, z), AFT) for s in (-1, 1) for x, y in ((0.82, 0.96), (0.6, 0.96), (0.4, 0.96), (0.835, 1.08), (0.76, 1.36), (0.6, 1.4), (0.4, 1.4))]; [weld([(s * (W - 0.004), y, z - 0.006) for y in (0.93, 1.09)], 0.009) for s in (-1, 1)]
        [weld([(s * (ux(1.105) - 0.004), 1.105, z - 0.006), (s * (ux(1.43) - 0.004), 1.43, z - 0.006)], 0.009) for s in (-1, 1)]
        for s in (-1, 1): handle((s * 0.48, 1.2, z), (s * 0.48, 1.34, z), AFT, 0.04, 0.0075, 'gear')
    for s in (-1, 1):
        with side(s):
            with frame(along((0.72, 1.2, z), AFT)):
                lathe('gear', [(0.062, 0), (0.066, 0.004), (0.066, 0.02), (0.06, 0.026), (0.054, 0.024)], None, 36); kit.lathe_as('redlens', [(0.057, 0.0245), (0.03, 0.027), (0, 0.029)], None, 30 if hi() else L(10, 6, 4))
                if hi(): prism('gear', arc(0, 0, 0.071, 20, 160, 14) + arc(0, 0, 0.066, 20, 160, 14)[::-1], 'z', 0.004, 0.055, 0.0015); [screw((math.cos(a) * 0.06, math.sin(a) * 0.06, 0.025), AFT, 0.0038, 'gear') for a in (-0.5, math.pi + 0.5)]
    cyl('gear', (0, 0.62, ZT - 0.3), (0, 0.61, ZT + 0.12), 0.03, None, 22, 0.004)
    if kit.Q == 0: box('gear', (0, 0.62, ZT + 0.03), (0.16, 0.13, 0.024)); bar('gear', [(0, 0.605, ZT + 0.1), (0, 0.585, ZT + 0.145), (0, 0.6, ZT + 0.198), (0, 0.66, ZT + 0.2)], 0.036, 0.036, 0, up=OUT); rod('gear', (0, 0.665, ZT + 0.1), (0, 0.665, ZT + 0.205), 0.017, 4); rod('gear', (0, 0.62, ZT + 0.105), (0, 0.67, ZT + 0.105), 0.014, 4)
    if hi():
        box('gear', (0, 0.62, ZT + 0.03), (0.16, 0.13, 0.02), 0.004); [bolt((a * 0.058, 0.62 + b * 0.044, ZT + 0.04), AFT, 0.0085, 'gear') for a in (-1, 1) for b in (-1, 1)]; box('gear', (0, 0.62, ZT - 0.05), (0.3, 0.09, 0.14), 0.006)
        sweep('gear', fillet([(0, 0.61, ZT + 0.1), (0, 0.585, ZT + 0.145), (0, 0.6, ZT + 0.198), (0, 0.655, ZT + 0.2)], 0.03, 6), circ(0.019, 16)); box('gear', (0, 0.665, ZT + 0.155), (0.036, 0.024, 0.1), 0.006); cyl('steel', (-0.03, 0.655, ZT + 0.115), (0.03, 0.655, ZT + 0.115), 0.0075, None, 14, 0.001)
def exhaust():
    """out through the left flank and along it under the shelf, the silencer in a slotted heat shield"""
    X = -(W + 0.066); P = [(-0.3, 0.68, -1.2), (-0.72, 0.795, -0.9), (X, 0.795, -0.6), (X, 0.795, 0.78), (X - 0.03, 0.78, 0.88)]
    tube('burnt', P, 0.032, 0.1, 20 if hi() else 6); lathe('burnt', [(0.032, 0), (0.054, 0.02), (0.058, 0.03), (0.058, 0.7), (0.054, 0.71), (0.032, 0.73)], along((X, 0.795, -0.24), AFT), 36)
    if hi():
        lathe('dark', [(0.0285, 0.002), (0, 0.002)], along(P[-1], Vector(P[-1]) - Vector(P[-2])), 18); lathe('burnt', [(0.0325, -0.02), (0.034, 0.0), (0.0325, 0.003), (0.028, 0.001)], along(P[-1], Vector(P[-1]) - Vector(P[-2])), 24)
        G = [(X + math.cos(a) * 0.076, 0.795 + math.sin(a) * 0.076) for a in [math.radians(100 + i * 10) for i in range(17)]]; g = [(X + math.cos(a) * 0.0735, 0.795 + math.sin(a) * 0.0735) for a in [math.radians(100 + i * 10) for i in range(17)]]   # the shield: half a tube, held off on clips
        [prism('gear', G + g[::-1], 'z', -0.2 + i * 0.062, -0.2 + i * 0.062 + 0.05, 0.001) for i in range(11)]; [sweep('gear', [(X + math.cos(a) * 0.077, 0.795 + math.sin(a) * 0.077, z) for z in (-0.2, 0.47)], flat(0.004, 0.02), up=(math.cos(a), math.sin(a), 0)) for a in (math.radians(102), math.radians(180), math.radians(258))]
        for z in (-0.16, 0.43): lathe('gear', [(0.057, -0.012), (0.075, -0.01), (0.075, 0.01), (0.057, 0.012)], along((X, 0.795, z), AFT), 32); box('gear', (-(W + 0.012), 0.795, z), (0.03, 0.05, 0.03), 0.004)

# ---- the gun -------------------------------------------------------------------------------------------------------------------------------------------
def gun():
    """the 14.5 mm: a finned barrel with a great muzzle brake, a flat receiver, its box on the left; bore along -z at y 0.07"""
    if hi():
        prism('gear', round_poly([(-0.18, -0.012), (0.42, -0.012), (0.42, 0.09), (0.38, 0.115), (-0.18, 0.115)], 0.008), 'x', -0.05, 0.05, 0.004); [prism('gear', round_poly([(-0.12, 0.004), (0.34, 0.004), (0.34, 0.05), (-0.12, 0.05)], 0.01), 'x', s * 0.0525 - 0.004, s * 0.0525 + 0.004, 0.002) for s in (-1, 1)]; [rivet((s * 0.05, y, z), (s, 0, 0), 0.0055, 'gear') for s in (-1, 1) for z in (-0.15, 0.37) for y in (0.012, 0.08)] + [rivet((s * 0.05, 0.085, z), (s, 0, 0), 0.0048, 'gear') for s in (-1, 1) for z in (-0.06, 0.04, 0.14, 0.24)]
        prism('gear', round_poly([(-0.13, 0.112), (0.13, 0.112), (0.13, 0.132), (0.09, 0.142), (-0.09, 0.142), (-0.13, 0.13)], 0.006), 'x', -0.055, 0.055, 0.003); hinge((-0.045, 0.134, -0.134), (0.045, 0.134, -0.134), UP, 0.007, 3, 'gear'); box('gear', (0, 0.146, 0.11), (0.04, 0.01, 0.022), 0.003)
        [box('gear', (-0.03 + i * 0.02, 0.1428, 0.0), (0.007, 0.004, 0.14), 0.0012) for i in range(4)]
        # the barrel in its fins, tapering to the brake
        lathe('gear', [(0, -0.03), (0.04, -0.03), (0.042, -0.02), (0.042, 0.03), (0.03, 0.036)], along((0, 0.07, -0.18), FWD), 40)
        prof = []
        for i in range(26): z = 0.045 + i * 0.026; r = 0.0375 - i * 0.0003; prof += [(0.0225, z), (r - 0.001, z + 0.001), (r, z + 0.003), (r, z + 0.0085), (r - 0.001, z + 0.0105), (0.0225, z + 0.0115)]
        lathe('steel', prof + [(0.0215, 0.74), (0.0195, 0.76), (0.0195, 1.07)], along((0, 0.07, -0.18), FWD), 40)
        lathe('gear', [(0.0195, 0), (0.03, 0.004), (0.033, 0.012), (0.033, 0.03), (0.05, 0.045), (0.05, 0.06), (0.026, 0.07), (0.026, 0.086), (0.046, 0.096), (0.046, 0.11), (0.026, 0.12), (0.026, 0.132), (0.036, 0.142), (0.036, 0.152), (0.03, 0.156), (0.012, 0.156), (0.0085, 0.15), (0.0085, 0.05), (0, 0.05)], along((0, 0.07, -1.243), FWD), 40)
        [box('dark', (s * 0.0262, 0.07, -1.243 - z), (0.0012, 0.026, 0.009), 0.0) for s in (-1, 1) for z in (0.078, 0.126)]
        # the gas tube under it, the sights
        cyl('gear', (0, 0.018, -0.18), (0, 0.018, -0.72), 0.0125, None, 20, 0.002); box('gear', (0, 0.034, -0.73), (0.036, 0.075, 0.035), 0.006, None, None, 3); lathe('gear', [(0.016, 0), (0.016, 0.02), (0, 0.022)], along((0, 0.018, -0.7475), FWD), 6)
        box('gear', (0, 0.1, -1.2), (0.022, 0.026, 0.03), 0.004); box('gear', (0, 0.14, -1.2), (0.0045, 0.075, 0.006), 0.0012); ring('gear', (0, 0.165, -1.2), AFT, 0.021, 0.0022, 30, 8)
        box('gear', (0, 0.121, 0.33), (0.05, 0.02, 0.06), 0.004); [box('gear', (e * 0.0135, 0.156, 0.345), (0.005, 0.066, 0.007), 0.0015) for e in (-1, 1)]; box('gear', (0, 0.165, 0.346), (0.036, 0.013, 0.008), 0.002); box('gear', (0, 0.189, 0.345), (0.032, 0.005, 0.007), 0.0015)
        # cocking handle, back plate, the two upright grips with the trigger bar between them
        box('gear', (0.056, 0.026, 0.09), (0.01, 0.02, 0.24), 0.0025); cyl('gear', (0.054, 0.026, 0.1), (0.13, 0.026, 0.1), 0.0095, None, 18, 0.002); lathe('gear', [(0.0095, 0), (0.0145, 0.005), (0.0145, 0.018), (0, 0.021)], along((0.12, 0.026, 0.1), OUT), 20)
        box('gear', (0, 0.05, 0.426), (0.108, 0.132, 0.014), 0.005)
        for s in (-1, 1):
            tube('gear', [(s * 0.042, 0.092, 0.43), (s * 0.052, 0.092, 0.55)], 0.0075, 0.02, 12); tube('gear', [(s * 0.042, -0.006, 0.43), (s * 0.052, -0.05, 0.55)], 0.0075, 0.02, 12)
            lathe('grip', [(0, -0.074), (0.012, -0.073), (0.0165, -0.066), (0.0175, -0.02), (0.0165, 0.03), (0.0175, 0.066), (0.012, 0.074), (0, 0.075)], at((s * 0.052, 0.021, 0.553), rx(-math.pi / 2)), 24); [ring('grip', (s * 0.052, 0.021 + (i - 4) * 0.012, 0.553), UP, 0.0168, 0.0018, 20, 6) for i in range(9)]
        box('gear', (0, 0.05, 0.5), (0.072, 0.012, 0.02), 0.003); box('gear', (0, 0.05, 0.466), (0.014, 0.014, 0.08), 0.003); [box('gear', (s * 0.03, 0.05, 0.512), (0.022, 0.026, 0.008), 0.003) for s in (-1, 1)]
        # the cradle on the post
        box('gear', (0, -0.03, 0.03), (0.1, 0.034, 0.3), 0.006); [prism('gear', round_poly([(-0.08, 0.04), (0.1, 0.04), (0.055, -0.07), (-0.04, -0.07)], 0.014), 'x', s * 0.063 - 0.006, s * 0.063 + 0.006, 0.0025) for s in (-1, 1)]; [cyl('steel', (-0.082, 0.012, z), (0.082, 0.012, z), 0.0085, None, 18, 0.002) for z in (-0.045, 0.075)]
        box('gear', (0, -0.062, 0.008), (0.132, 0.03, 0.1), 0.006); lathe('gear', [(0, -0.1), (0.034, -0.1), (0.034, -0.082), (0.046, -0.076), (0.046, -0.062), (0, -0.062)], at((0, 0, 0), rx(-math.pi / 2)), 32); bolt((0.082, 0.012, 0.075), OUT, 0.009, 'gear')
    else:
        prism('gear', [(-0.18, -0.012), (0.42, -0.012), (0.42, 0.09), (0.38, 0.115), (-0.18, 0.115)], 'x', -0.05, 0.05) if kit.Q == 0 else box('gear', (0, 0.05, 0.12), (0.1, 0.13, 0.6)); prism('gear', [(-0.13, 0.112), (0.13, 0.112), (0.13, 0.132), (0.09, 0.142), (-0.09, 0.142), (-0.13, 0.13)], 'x', -0.055, 0.055) if kit.Q == 0 else box('gear', (0, 0.128, 0.0), (0.11, 0.026, 0.26)); X = along((0, 0.07, -0.18), FWD)
        if kit.Q < 2: kit.lathe_as('gear', [(0.042, 0), (0.042, 0.03), (0.0372, 0.036), (0.03, 0.7), (0.0205, 0.71), (0.0195, 1.063), (0.033, 1.072), (0.033, 1.093), (0.05, 1.108), (0.05, 1.123), (0.027, 1.132), (0.027, 1.149), (0.046, 1.159), (0.046, 1.173), (0.027, 1.182), (0.036, 1.205), (0.036, 1.215), (0.012, 1.219), (0, 1.16)] if kit.Q == 0 else [(0.034, 0), (0.03, 0.75), (0.02, 1.05), (0.045, 1.09), (0.034, 1.22), (0, 1.22)], X, L(12, 6))
        else: kit.lathe_as('gear', [(0.036, 0), (0.036, 1.22), (0, 1.22)], X, 4)
        if kit.Q == 0:
            box('gear', (0, 0.119, 0.33), (0.05, 0.024, 0.06)); [rod('gear', (s * 0.0135, 0.12, 0.345), (s * 0.0135, 0.19, 0.345), 0.0048, 3) for s in (-1, 1)]; [rod('gear', (-0.018, y, 0.345), (0.018, y, 0.345), 0.0055, 3) for y in (0.165, 0.188)]; box('gear', (0, 0.1, -1.2), (0.022, 0.03, 0.05)); rod('gear', (0, 0.1, -1.2), (0, 0.186, -1.2), 0.006, 3); rod('gear', (0, 0.018, -0.17), (0, 0.018, -0.735), 0.0125, 5); box('gear', (0, 0.034, -0.73), (0.036, 0.075, 0.046)); rod('gear', (0.05, 0.026, 0.1), (0.14, 0.026, 0.1), 0.012, 5)
        if kit.Q < 2: [box('grip', (s * 0.052, 0.021, 0.553), (0.032, 0.148, 0.032)) for s in (-1, 1)]; [rod('gear', (s * 0.042, a, 0.41), (s * 0.052, b, 0.56), 0.0095, 4) for s in (-1, 1) for a, b in ((0.092, 0.092), (-0.006, -0.05))] if kit.Q == 0 else [box('gear', (0, 0.05, 0.485), (0.1, 0.04, 0.13))]; (prism('gear', [(-0.08, 0.04), (0.1, 0.04), (0.055, -0.07), (-0.04, -0.07)], 'x', -0.069, 0.069), box('gear', (0, -0.03, 0.03), (0.1, 0.04, 0.3))) if kit.Q == 0 else box('gear', (0, -0.03, 0.02), (0.13, 0.08, 0.22)); kit.lathe_as('gear', [(0.044, -0.1), (0.044, -0.05)], at((0, 0, 0), rx(-math.pi / 2)), L(10, 5))
        else: rod('gear', (0, 0, 0), (0, -0.11, 0), 0.045, 3)
    # its ammunition: a big box on a bracket at the left, the belt over the lip
    with frame(at((-0.17, -0.112, 0.0))): ammo(Matrix.Identity(4), 0.155, 0.262, 0.33, 'olive', '14.5 MM\n80 LINKED')
    box('gear', (-0.13, -0.119, 0.0), (0.2, 0.014, 0.24), 0.003)
    if hi():
        bar('gear', [(-0.06, -0.05, 0.0), (-0.075, -0.112, 0.0)], 0.1, 0.008, 0, up=OUT); [bolt((-0.17 + e * 0.05, -0.126, 0.08), (0, -1, 0), 0.006, 'gear', False) for e in (-1, 1)]
        for i in range(8):
            t = i / 7; x, y = -0.15 + t * 0.1, 0.146 + math.sin(t * math.pi) * 0.024 - t * 0.055; lathe('steel', [(0, 0), (0.0115, 0.002), (0.0115, 0.1), (0.008, 0.112), (0.0076, 0.122), (0.005, 0.146), (0, 0.155)], along((x, y, 0.06), FWD), 14); lathe('gear', [(0.0125, 0.02), (0.0125, 0.06)], along((x, y, 0.06), FWD), 14)
        prism('gear', [(-0.1, 0.104), (-0.05, 0.088), (-0.05, 0.08), (-0.1, 0.096)], 'z', -0.12, 0.08, 0.0015)
    elif kit.Q == 0: box('steel', (-0.075, 0.115, -0.01), (0.09, 0.03, 0.14), 0.0, rz(-0.45))

# ---- what's written on it ---------------------------------------------------------------------------------------------------------------------------------
def marks():
    if not hi(): return
    for s in (-1, 1):
        a = (0, 0, -s); n = Vector((s * math.cos(LEAN), math.sin(LEAN), 0)); u = Vector((-s * math.sin(LEAN), math.cos(LEAN), 0)); p = lambda y, z: Vector((s * W, YM, z)) + u * y + n * 0.0002
        text('stencil', '63', lay(p(0.21, -0.71), a, u), 0.2, 0.0008); text('stencil', 'TP 2.0', lay((s * 1.037, 0.955, RA), a, UP), 0.034, 0.0008); text('stencil', 'TP 1.8', lay((s * 1.037, 0.955, FA), a, UP), 0.034, 0.0008); text('stencil', 'LIFT HERE', lay((s * W, 0.68, 0.6), a, UP), 0.026, 0.0008)
    text('stencil', '63', lay((-0.55, 1.12, ZT - 0.002), OUT, UP), 0.13, 0.0008); text('stencil', 'KEEP CLEAR', lay((0.0, 1.0, ZT + 0.009), OUT, UP), 0.034, 0.0008); text('red', 'HOT', lay((-W, 0.89, 0.12), AFT, UP), 0.03, 0.0008)

def parts(own=''):
    """own: what goes before its joints' names where it shares a sheet with the Vael's (jeeps.py), whose wheels then serve both"""
    with joint(own + 'body'):
        hull(); mudguards(); channels(); bonnet(); nose(); scuttle(); glass(); seats(); post(); stowage(); stern(); exhaust(); marks()
        jeep.running(True); box('gear', (0.3, 0.64, 1.45), (0.56, 0.2, 0.5), 0.03, None, None, 4)
        if hi(): [bar('gear', [(0.3 - 0.284, 0.74, z), (0.3 - 0.284, 0.537, z), (0.3 + 0.284, 0.537, z), (0.3 + 0.284, 0.74, z)], 0.0035, 0.034, 0.03, up=AFT) for z in (1.32, 1.58)]
    for name, make in (() if own else (('wheel', jeep.wheel), ('swheel', jeep.swheel))) + ((own + 'gun', gun),):
        with joint(name): make()
def build(): parts(); return kit.finish()
def dress(P, give=None): jeep.dress(P, give)
def assemble(by, B, aim=(0.0, 0.0)): jeep.assemble(by, B, aim, WHEELS, at(SPARE) @ rx(-SLOPE) @ rz(math.pi / 2))

if __name__ == '__main__':
    from air import save
    save(build)
