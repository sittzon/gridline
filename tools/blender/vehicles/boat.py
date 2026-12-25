"""The PB-8 patrol launch at full detail: the original the game's boat is baked from, for both sides (the game paints it).
The design is build_boat's in build_models.py: an 8 m rigid-hulled inflatable - a deep-V hull inside a grey collar, a centre
console under a T-top with its radar, benches aft, two outboards, the jeep's heavy machine gun on a pedestal at the bow.
The game's fixed points (writeBoat in public/js/models.js, VDEF[4] and BOAT_DECK in shared/vehicles.js): -Z forward, the
waterline y 0, the deck 0.47, the gun's pivot, the helm's wheel, the outboards' pivots, the benches' top 0.8."""
import math, sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *
from air import L, lay, rod, rrect, pchip, Skin, strap, slab
import kit, jeep
from jeep import UP, FWD, OUT, AFT, cushion, lens, tri

LIT, MAIN = {'lamp': 'lamps', 'glass': 'glass'}, 'body'
MG, WHEEL, MOTOR = (0, 1.9, -2.95), (0, 1.32, -0.62), (0.48, 0.55, 4.0)   # BOAT_MG, BOAT_WHEEL and the outboards' pivots in public/js/models.js
JOINTS = {'body': (0, 0, 0), 'motor': MOTOR, 'swheel': WHEEL, 'gun': MG}
DENS = {'dark': 0.25, 'motor': 1.0, 'swheel': 0.9, 'gun': 1.15}
SETTLE, CAMO, ROUND, CAPS = (0.03, 0.05, 0.16), 'vael', 1.0, 0.05
DECK, ZT = 0.47, 3.8   # the deck's top, the transom
FLOOR = -0.58
VIEWS = dict(front=((5.4, 3.3, -8.6), (0, 0.75, -0.5), 35), rear=((-5.6, 3.8, 8.8), (0, 0.85, 0.5), 35), side=((12.5, 2.2, 0), (0, 0.95, 0), 40), low=((-6.0, 0.7, -7.6), (0, 0.7, -0.4), 35), helm=((-1.7, 2.5, 2.3), (0.1, 1.25, -0.7), 42), bow=((2.9, 2.6, -5.6), (0.1, 1.0, -2.7), 45),
    stern=((2.6, 2.4, 6.6), (0, 0.6, 3.4), 45), roof=((2.6, 4.2, -3.0), (0, 2.45, -0.4), 45), benches=((-0.5, 2.15, 0.2), (0.35, 0.6, 2.6), 28), gun=((-1.5, 2.6, -1.5), (0, 1.7, -3.0), 45), keel=((4.5, -0.35, -4.5), (0, 0.1, -0.6), 40))

# ---- the hull: a V that sharpens toward the bow, its sheer sweeping up to it ---------------------------------------------------------
ST = [(-4.0, 0.86, 0.0, 0.95), (-3.7, 0.2, 0.42, 0.88), (-3.2, -0.12, 0.78, 0.8), (-2.4, -0.32, 1.04, 0.72), (-1.4, -0.42, 1.16, 0.66), (0.0, -0.45, 1.2, 0.62), (2.0, -0.44, 1.2, 0.6), (3.8, -0.4, 1.16, 0.6)]
KEEL, BEAM, SHEER = (pchip([s[0] for s in Q_], [s[k] for s in Q_]) for k, Q_ in ((1, [(-4.0, 0.86), (-3.93, 0.6), (-3.8, 0.33), (-3.55, 0.07)] + ST[2:]), (2, ST), (3, ST)))   # (the stem: raked, the keel running up into it)
def chine(z): b = BEAM(z); return b * 0.84, KEEL(z) + b * 0.3
def under(z, f): x, y = chine(z); return x * f, KEEL(z) + (y - KEEL(z)) * f   # a place on the bottom, f of the way out to the chine
def side_at(z, t):   # on the topside: from the chine's outer edge up to the sheer
    x, y = chine(z); b = BEAM(z); return b * (1 - 0.0 * t), y + 0.035 + (SHEER(z) - y - 0.035) * t
def grid(mat, zs, sec, flip=False):
    """a skin over stations: sec(z) its section's points"""
    rows = [[(x, y, z) for x, y in sec(z)] for z in zs]; n = len(rows[0]); v = [p for r in rows for p in r]; f = []
    for i in range(len(rows) - 1):
        for j in range(n - 1):
            q = [i * n + j, i * n + j + 1, (i + 1) * n + j + 1, (i + 1) * n + j]; w = []
            for k in q:
                if all((Vector(v[k]) - Vector(v[m])).length > 1e-6 for m in w): w.append(k)
            if len(w) > 2: f.append(tuple(w[::-1] if flip else w))
    put(mat, v, f)
def zs(a, b, step): n = max(1, round((b - a) / step)); return [a + (b - a) * i / n for i in range(n + 1)]
def hull():
    S = zs(-4.0, ZT, 0.08) if hi() else L([-4, -3.85, -3.6, -3.2, -2.75, -2.2, -1.5, -0.6, 0.6, 2.2, ZT], [-4, -3.7, -3.2, -2.2, -0.6, 1.6, ZT], [-4, -3.5, -2.2, 0, ZT])
    N1, N2 = -2.2, -0.6   # (the topside between them carries the number: each side its own place on the sheet)
    for sx in (-1, 1):
        with side(sx):
            fs = [i / 12 for i in range(13)] if hi() else L((0, 0.5, 1), (0, 1), (0, 1)); grid('paint', S, lambda z: [under(z, f) for f in fs])
            if hi() or kit.Q < 2: grid('paint', S, lambda z: [chine(z), side_at(z, 0)])
            t0 = 0.0
            for a, b, mine in ((-4.0, N1, 0), (N1, N2, 1), (N2, ZT, 0)):
                Z = zs(a, b, 0.08) if hi() else [z for z in S if a - 1e-6 <= z <= b + 1e-6]; Z = sorted({a, b, *Z}); sec = lambda z: [side_at(z, t) if t > 0 or hi() or kit.Q < 2 else chine(z) for t in ((0, 0.5, 1.0) if hi() else (0, 1.0))]
                if mine:
                    with own(): grid('paint', Z, sec)
                else: grid('paint', Z, sec)
            for f in (0.36, 0.66):   # spray rails: a sharp-edged strip along each side of the bottom
                Z = zs(-3.35, 3.55, 0.1) if hi() else L((-3.35, -2.4, -1.4, 0.4, 3.55), (-3.3, -1.6, 3.55), ())
                if hi() or kit.Q < 1:
                    def rail(z, f=f): x, y = under(z, f); k = min(1.0, (z + 3.4) * 1.6, (3.6 - z) * 6); return [(x - 0.012, y + 0.004), (x + 0.034 * k, y - 0.012 * k + 0.012), (x + 0.036 * k, y + 0.014 + 0.004), (x + 0.036, y + 0.03)]
                    grid('paint', Z, rail)
            if hi():   # the chine's lip and the topside's rub line, welds where the plates meet
                weld([(*chine(z), z) for z in zs(-3.7, 3.75, 0.1)], 0.008); weld([(*side_at(z, 0.0), z) for z in zs(-3.7, 3.75, 0.1)], 0.006)
                for z in (-2.35, -0.45, 1.6): weld([(*side_at(z, t / 6), z) for t in range(7)], 0.007); weld([(*under(z, t / 9), z) for t in range(10)], 0.007)
                for z in (2.9, 3.2):   # skin fittings over the waterline: the scuppers and the bilge pump's outlet
                    x, y = side_at(z, 0.55); lathe('gear', [(0.045, -0.01), (0.045, 0.006), (0.036, 0.012), (0.026, 0.008), (0.024, -0.01)], along((x, y, z), OUT), 28); lathe('dark', [(0.026, 0.001), (0, 0.001)], along((x, y, z), OUT), 18)
                    for k in range(3): a = k / 3 * math.tau; screw((x + 0.008, y + math.cos(a) * 0.036, z + math.sin(a) * 0.036), OUT, 0.005, 'gear')
                eye((0.012, 0.42, -3.85), (0.0, -0.45, -1), (1, 0, 0), 0.034, 0.011, 'steel')
    # the keel's bar: worn to the metal where it has been run up on beaches
    if hi(): sweep('steel', [(0, KEEL(z) + 0.004, z) for z in zs(-3.96, 3.7, 0.08)], flat(0.05, 0.018, 0.006), up=UP)
    transom()

def transom():
    b, t = BEAM(ZT), SHEER(ZT); x, y = chine(ZT); O = [(0, KEEL(ZT)), (x, y), (b, y + 0.035), (b, t), (0.86, t), (0.8, 0.52), (-0.8, 0.52), (-0.86, t), (-b, t), (-b, y + 0.035), (-x, y)]
    with stand(): prism('paint', O if hi() or kit.Q < 2 else [O[0], O[1], O[3], O[-3], O[-1]], 'z', ZT - 0.06, ZT + 0.012, 0.006)
    if not hi() and kit.Q: [box('gear', (s * MOTOR[0], 0.4, 3.88), (0.22, 0.52, 0.16)) for s in (-1, 1)]; return
    for sx in (-1, 1):
        with side(sx):
            # the outboard's bracket: two clamp plates over the transom, the swivel's tube between them
            mx = MOTOR[0]
            for e in (-1, 1): prism('gear', [(3.8, 0.06), (3.86, 0.04), (3.93, 0.22), (4.0, 0.5), (4.0, 0.66), (3.92, 0.68), (3.74, 0.62), (3.74, 0.5), (3.8, 0.5)], 'x', mx + e * 0.105 - 0.013, mx + e * 0.105 + 0.013, 0.004)
            cyl('gear', (mx - 0.13, 0.6, 3.965), (mx + 0.13, 0.6, 3.965), 0.022, None, 20); box('gear', (mx, 0.3, 3.835), (0.2, 0.36, 0.05), 0.008)
            if hi():
                for e in (-1, 1): [bolt((mx + e * 0.075, yy, 3.862), AFT, 0.012, 'steel') for yy in (0.16, 0.42)]
                cyl('steel', (mx - 0.03, 0.18, 3.87), (mx - 0.03, 0.5, 3.95), 0.018, None, 18); cyl('gear', (mx - 0.03, 0.14, 3.86), (mx - 0.03, 0.34, 3.91), 0.03, None, 20)   # the trim ram
            # trim tab: a plate on its hinge low on the transom, with its ram
            if hi() or kit.Q == 0:
                prism('steel', [(0.66, 3.8), (1.02, 3.8), (1.0, 4.04), (0.68, 4.04)], 'y', chine(ZT)[1] - 0.11, chine(ZT)[1] - 0.102, 0.002); rod('steel', (0.84, 0.18, 3.82), (0.84, chine(ZT)[1] - 0.1, 3.98), 0.012, L(4, 3, 3) if not hi() else 14)
            if hi(): hinge((0.66, chine(ZT)[1] - 0.1, 3.812), (1.02, chine(ZT)[1] - 0.1, 3.812), AFT, 0.007, 7, 'steel')
            # the towing eye, the drain, the hose from the stern bench to the engine
            eye((0.98, 0.36, 3.812), AFT, (1, 0, 0), 0.036, 0.011, 'steel') if hi() else rod('steel', (0.98, 0.33, 3.8), (0.98, 0.38, 3.88), 0.018, 4) if kit.Q == 0 else None
            H = [(mx - 0.02, 0.5, 3.55), (mx - 0.02, 0.68, 3.66), (mx, 0.8, 3.82), (mx, 0.82, 3.96)]
            if hi(): tube('rubber', H, 0.03, 0.09, 18); [ring('rubber', p, Vector(b_) - Vector(a_), 0.03, 0.0035, 22, 6) for a_, b_ in zip(resample(fillet(H, 0.09, 6), 0.02), resample(fillet(H, 0.09, 6), 0.02)[1:]) for p in (a_,)]
            elif kit.Q == 0: rod('rubber', H[1], H[3], 0.032, 5)
    if hi():
        lathe('steel', [(0.026, 0), (0.026, 0.006), (0.014, 0.01), (0, 0.01)], along((0, -0.27, ZT + 0.012), AFT), 24); bar('steel', [(-0.012, -0.27, ZT + 0.03), (0.012, -0.27, ZT + 0.03)], 0.012, 0.02)
        for s in (-1, 1): weld([(s * chine(ZT)[0], chine(ZT)[1], ZT + 0.012), (0, KEEL(ZT), ZT + 0.012)], 0.008)

# ---- the collar: an air tube round the gunwale, both halves meeting at the bow ---------------------------------------------------------
WAY = [(0.0, 1.03, -3.96), (0.13, 1.026, -3.945), (0.3, 1.01, -3.87), (0.52, 0.975, -3.68), (0.9, 0.885, -3.2), (1.17, 0.8, -2.4), (1.29, 0.74, -1.4), (1.33, 0.7, 0.0), (1.33, 0.68, 2.0), (1.3, 0.68, 3.85)]
_l = [0.0]
for _a, _b in zip(WAY, WAY[1:]): _l.append(_l[-1] + (Vector(_b) - Vector(_a)).length)
WX, WY, WZ = (pchip(_l, [p[k] for p in WAY]) for k in range(3)); LEN = _l[-1]
def way(s): return Vector((WX(s), WY(s), WZ(s)))
def wide(s): z = WZ(s); return 0.27 if z > -2.6 else 0.27 - (-2.6 - z) * 0.082
def across(s):   # out of the boat, and up, at a place on the tube
    e = 0.01; t = (way(min(LEN, s + e)) - way(max(0.0, s - e))).normalized(); t = Vector((1, 0, 0)) if s < 0.02 else t; o = t.cross(Vector((0, 1, 0))).normalized(); o = -o if o.z > 0 and s < 0.6 or s >= 0.6 and o.x < 0 else o; return o, o.cross(t).normalized() * (1 if o.cross(t).y > 0 else -1)
def on(s, a, out=0.0): o, u = across(s); r = wide(s) + out; return way(s) + o * math.cos(a) * r + u * math.sin(a) * r   # (a: 0 outboard, 90 deg on top)
def off(s, a): o, u = across(s); return (o * math.cos(a) + u * math.sin(a)).normalized()
def shell(mat, S, A, out=0.0, close=False):
    v = [on(s, a, out(s, a) if callable(out) else out)[:] for s in S for a in A]; n = len(A); m = n if close else n - 1
    f = [(i * n + j, i * n + (j + 1) % n, (i + 1) * n + (j + 1) % n, (i + 1) * n + j) for i in range(len(S) - 1) for j in range(m)]
    c = sum((Vector(v[k]) for k in f[0]), Vector()) / 4; q = [Vector(v[k]) for k in f[0]]
    if (q[1] - q[0]).cross(q[2] - q[1]).dot(c - way((S[0] + S[1]) / 2)) < 0: f = [g[::-1] for g in f]
    put(mat, v, f)
def band(s, w, a0, a1, h=0.0028, mat='hypalon'):   # a strip glued round the tube
    shell(mat, [s - w / 2, s - w / 2 + 0.002, s + w / 2 - 0.002, s + w / 2], [a0 + (a1 - a0) * i / 40 for i in range(41)], lambda q, a: h if abs(q - s) < w / 2 - 0.001 else -0.001)
SEAMS = (0.62, 1.75, 3.0, 4.3, 5.6, 6.9)
def collar():
    D = math.radians
    for sx in (-1, 1):
        with side(sx):
            n = 48 if hi() else L(14, 9, 6); A = [i / n * math.tau + (0 if hi() else math.pi / n) for i in range(n)]
            S = [LEN * i / 150 for i in range(151)] if hi() else [0, *[_l[k] for k in L((1, 2, 3, 4, 5, 6, 7), (2, 4, 5, 7), (3, 4, 6))], LEN]
            shell('hypalon', S, A, (lambda s, a: 0.0016 * noise.noise((s * 1.3, a * 2.0, 3)) - sum(0.0035 * math.exp(-((s - q) / 0.02) ** 2) for q in SEAMS)) if hi() else 0.0, True)
            # its stern end: a cone, closed with a cap
            c, o = way(LEN), across(LEN); C = [(0.27, 0.0), (0.262, 0.06), (0.235, 0.15), (0.19, 0.24), (0.13, 0.3), (0.085, 0.315), (0, 0.32)]; kit.lathe_as('hypalon', C if hi() else L([C[0], C[2], C[4], C[6]], [C[0], C[3], C[6]], [C[0], (0, 0.24)]), along(c, way(LEN) - way(LEN - 0.02)), n, math.pi / n if not hi() else 0)
            # the rubbing strake along its widest line
            R0, R1 = 0.0, LEN - 0.05; S2 = [R0 + (R1 - R0) * i / 110 for i in range(111)] if hi() else [0, *[_l[k] for k in L((1, 2, 3, 4, 5, 6, 7), (2, 4, 5, 7), ())], R1 - 0.2, R1]; run = lambda s, h: h * min(1.0, max(0.0, (R1 - s) / 0.2)) - 0.006 * (s > R1 - 0.01)   # (run out aft)
            if hi():
                shell('rubber', S2, [D(q) for q in (-13, -11, -7, -5, -3.4, 0, 3.4, 5, 7, 11, 13)], lambda s, a: run(s, {13: -0.002, 11: 0.012, 7: 0.02, 5: 0.034, 3: 0.041, 0: 0.043}[int(abs(round(math.degrees(a), 1)))]))
            elif kit.Q < 2: shell('rubber', S2, [D(-13), D(-6), D(6), D(13)], lambda s, a: run(s, 0.03) if abs(a) < 0.15 else -0.004)
            if hi():
                for s in SEAMS: band(s, 0.07, D(-70), D(250))
                for s in (1.2, 3.65, 6.2): shell('hypalon', [s - 0.3, s - 0.296, s + 0.296, s + 0.3], [D(52 + 76 * i / 24) for i in range(25)], lambda q, a, s=s: 0.0045 if abs(q - s) < 0.298 else -0.001); [strap('hypalon', [on(s + (-0.26 + 0.052 * i), D(q), 0.0045) for q in range(56, 126, 3)], [off(s, D(q)) for q in range(56, 126, 3)], slab(0.016, 0.0035, 0.0012)) for i in range(11)]   # treads where men step over
                # the grab line: rope through patches along the shoulder, hanging a little between them
                P = [0.75 + i * 0.52 for i in range(13)]
                for s in P:
                    shell('hypalon', [s - 0.05, s - 0.046, s + 0.046, s + 0.05], [D(20 + 24 * i / 10) for i in range(11)], lambda q, a, s=s: 0.0045 if abs(q - s) < 0.048 else -0.001); ring('gear', on(s, D(32), 0.012), (way(s + 0.01) - way(s - 0.01)), 0.0135, 0.0042, 20, 8)
                Q_ = []
                for a_, b_ in zip(P, P[1:]): Q_ += [on(a_ + (b_ - a_) * t / 8, D(32 - 9 * math.sin(math.pi * t / 8)), 0.012) for t in range(8)]
                rope('cord', Q_ + [on(P[-1], D(32), 0.012)], 0.0075, 0.02, 3, 0.05, 6)
                for s in (2.4, 5.0, 6.6):   # carrying handles
                    shell('hypalon', [s - 0.13, s - 0.126, s + 0.126, s + 0.13], [D(100 + 26 * i / 12) for i in range(13)], lambda q, a, s=s: 0.0045 if abs(q - s) < 0.128 else -0.001); tube('rubber', [on(s - 0.1, D(113), 0.002), on(s - 0.08, D(113), 0.034), on(s + 0.08, D(113), 0.034), on(s + 0.1, D(113), 0.002)], 0.0125, 0.02, 14)
                for s in (1.45, 4.0, 6.45):   # valves
                    p, q = on(s, D(140), -0.002), off(s, D(140)); lathe('gear', [(0.04, 0), (0.04, 0.006), (0.033, 0.0095), (0.026, 0.0095), (0.0245, 0.014), (0.012, 0.0155), (0, 0.0155)], along(p, q), 32); [box('gear', p + q * 0.014 + across(s)[0] * 0, (0.036, 0.006, 0.008), 0.002, along((0, 0, 0), q)) for _ in (0,)]

# ---- inside: the deck, its lining up to the collar, the fore peak and the gunner's step -------------------------------------------------------
def inner(z): return BEAM(z) - 0.035
def deck():
    inner = (lambda z: BEAM(z) - 0.035) if hi() or kit.Q < 2 else (lambda z: BEAM(z) * 0.94 - 0.035)   # (far off the side leans in to its chine)
    Z = zs(-3.6, ZT - 0.06, 0.12) if hi() else L((-3.6, -3.1, -2.4, -1.4, 0.2, ZT - 0.06), (-3.6, -2.4, 0.2, ZT - 0.06), (-3.5, -2.2, -0.6, ZT - 0.06)); s = 1
    for sx in (-1, 1):
        with side(sx):
            grid('grip', Z, lambda z: [(0, DECK), (inner(z), DECK)], True); Z2 = [z for z in Z if z < (-0.2 if hi() or kit.Q < 2 else -1)] + ([ZT - 0.06] if not hi() else [z for z in Z if z >= -0.2])
            grid('paint', Z2, lambda z: [(inner(z), DECK), (BEAM(z) - (0.001 if kit.Q else 0.035), max(DECK + 0.02, SHEER(z) + 0.02))], True)   # (the lighter levels: closed against the side's edge)
            if hi():   # seams between the deck's plates, screwed down; drains; lashing rings
                for z in (-1.75, 0.15, 1.45, 3.05): box('gear', (inner(z) / 2, DECK + 0.0005, z), (inner(z), 0.003, 0.012), 0.001); [screw((x, DECK + 0.001, z + e * 0.03), UP, 0.0065, 'steel') for x in [0.06 + 0.12 * k for k in range(int(inner(z) / 0.12))] for e in (-1, 1)]
                for z in (-0.35, 0.95):
                    x = inner(z) - 0.12; box('steel', (x, DECK + 0.002, z), (0.075, 0.005, 0.055), 0.002); ring('steel', (x, DECK + 0.012, z + 0.012), (0.2, 1, 0.15), 0.026, 0.005, 26, 8)
                box('dark', (inner(3.6) - 0.09, DECK + 0.0012, 3.62), (0.09, 0.003, 0.05), 0.001); [box('steel', (inner(3.6) - 0.125 + 0.014 * i, DECK + 0.003, 3.62), (0.004, 0.004, 0.06), 0.001) for i in range(6)]
    # the fore deck: a little plate between the tubes at the bow, with its bitt
    F = [(0, -3.98), (0.2, -3.86), (0.4, -3.66), (0.5, -3.5), (0.5, -3.42), (-0.5, -3.42), (-0.5, -3.5), (-0.4, -3.66), (-0.2, -3.86)]
    prism('grip', F if hi() or kit.Q < 1 else [F[0], F[2], F[4], F[5], F[7]], 'y', 0.9, 0.945, 0.006)
    with stand(): box('paint', (0, 0.68, -3.44), (0.98, 0.46, 0.03), 0.004)
    cyl('steel', (0, 0.94, -3.62), (0, 1.12, -3.62), 0.03, None, 24, 0.004); cyl('steel', (-0.1, 1.05, -3.62), (0.1, 1.05, -3.62), 0.014, None, 18, 0.004)
    if hi():
        lathe('steel', [(0.075, 0), (0.075, 0.006), (0.036, 0.012), (0.03, 0.03)], along((0, 0.945, -3.62), UP), 32); bolts([(math.cos(a) * 0.056, 0.95, -3.62 + math.sin(a) * 0.056) for a in [k / 4 * math.tau + 0.78 for k in range(4)]], UP, 0.007, 'steel')
        for k in range(3): ring('cord', (0, 0.975 + k * 0.022, -3.62), UP, 0.042, 0.0105, 40, 10)   # the painter, turned round it
        tube('cord', [(0.04, 1.02, -3.62), (0.13, 0.99, -3.58), (0.2, 0.957, -3.5), (0.1, 0.957, -3.46), (-0.12, 0.957, -3.49), (-0.24, 0.957, -3.55), (-0.17, 0.957, -3.64)], 0.0105, 0.05, 10)
    # the locker the gun stands on: its step, its lid, the doors toward the gunner
    B = [(-0.4, -3.43), (0.4, -3.43), (0.5, -3.1), (0.5, -2.72), (-0.5, -2.72), (-0.5, -3.1)]
    prism('paint', B, 'y', DECK, 0.75, 0.008); prism('grip', [(x * 1.02, z + (0.01 if z > -3 else -0.0)) for x, z in B], 'y', 0.75, 0.782, 0.006)
    if hi():
        for sx in (-1, 1):
            prism('paint', rrect(0.42, 0.2, 0.018, sx * 0.235, 0.608), 'z', -2.722, -2.708, 0.004); hinge((sx * 0.452, 0.53, -2.712), (sx * 0.452, 0.69, -2.712), AFT, 0.006, 5, 'steel'); latch((sx * 0.07, 0.61, -2.708), AFT, (-sx, 0, 0), 0.9)
            for i in range(4): box('dark', (sx * 0.28, 0.56 + i * 0.026, -2.7075), (0.15, 0.008, 0.002), 0.0)
        text('stencil', 'AMMUNITION  12.7 MM', lay((-0.235, 0.67, -2.707), OUT, UP), 0.024)

def pedestal():
    x, y, z = MG
    lathe('paint', [(0.2, 0.0), (0.2, 0.014), (0.19, 0.02), (0.085, 0.024), (0.076, 0.05), (0.07, 0.12), (0.0605, 0.9), (0.066, 0.918), (0.098, 0.93), (0.104, 0.945), (0.104, 0.985), (0.096, 1.0), (0.06, 1.004), (0.056, 1.04), (0.034, 1.045), (0.034, 0.98), (0, 0.98)] if hi() else [(0.2, 0), (0.2, 0.02), (0.08, 0.03), (0.0605, 0.9), (0.1, 0.935), (0.1, 0.99), (0.05, 1.04), (0, 1.04)], along((x, 0.782, z), UP), 40)
    if hi() or kit.Q == 0:
        for k in range(4):
            with frame(at((x, 0, z), ry(k * math.pi / 2 + math.pi / 4))): prism('paint', [(0.05, 0.8), (0.18, 0.8), (0.18, 0.822), (0.062, 1.0), (0.05, 1.0)], 'z', -0.0065, 0.0065, 0.0025) if hi() else None
    if hi():
        bolts([(x + math.cos(a) * 0.17, 0.802, z + math.sin(a) * 0.17) for a in [k / 8 * math.tau for k in range(8)]], UP, 0.0095, 'steel')
        lathe('gear', [(0.112, 0), (0.112, 0.012), (0.105, 0.015)], along((x, 1.735, z), UP), 48); cyl('steel', (x + 0.09, 1.747, z), (x + 0.16, 1.747, z), 0.007, None, 14); tube('steel', [(x + 0.16, 1.747, z), (x + 0.19, 1.747, z), (x + 0.19, 1.69, z)], 0.007, 0.015, 12); ball('gear', (x + 0.19, 1.68, z), 0.013)   # the traverse lock
        ring('gear', (x, 1.45, z), UP, 0.066, 0.005, 36, 8)
    for s in (-1, 1): ammo(at((s * 0.33, 0.782, -3.1), ry(s * 0.12)), 0.13, 0.19, 0.3, 'olive', '12.7 MM\n100 LINKED')

# ---- the console: a pod with its dash toward the helmsman, the screen leaning forward over it ----------------------------------------------------
PROF = [(-1.12, DECK), (-1.1, 1.02), (-1.02, 1.12), (-0.8, 1.235), (-0.75, 1.255), (-0.5, 1.125), (-0.47, 1.07), (-0.47, 0.98), (-0.52, 0.9), (-0.52, DECK)]
DASH = lay((0, 1.19, -0.625), OUT, (0, 0.461, -0.887))   # on the dash: x to the right, y up it, z out of it
def console():
    prism('paint', PROF if hi() or kit.Q == 0 else [PROF[0], PROF[2], PROF[4], PROF[6], PROF[9]], 'x', -0.5, 0.5, 0.016, 3)
    # the screen in its frame
    A, B = Vector((0, 1.235, -0.755)), Vector((0, 1.72, -0.975)); d = (B - A).normalized(); 
    with frame(Matrix.Translation(A) @ Matrix((Vector((1, 0, 0)), d, Vector((1, 0, 0)).cross(d))).transposed().to_4x4()):   # (x right, y up the screen, z aft out of it)
        H = (B - A).length
        if hi(): box('glass', (0, H / 2, 0), (0.95, H - 0.02, 0.012), 0.0)
        else: [tri([(a * 0.475, H / 2 + b * (H / 2 - 0.01), 0) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))], [(0, 1, 2, 3)], n, 'glass') for n in (FWD, AFT)]
        for s in (-1, 1): bar('gear', [(s * 0.485, -0.02, 0), (s * 0.485, H + 0.012, 0)], 0.03, 0.032, 0.02, up=(0, 0, 1)) if hi() else rod('gear', (s * 0.485, -0.02, 0), (s * 0.485, H + 0.012, 0), 0.018, L(4, 3, 3)) if kit.Q < 2 else None
        for y in (0.0, H): bar('gear', [(-0.5, y, 0), (0.5, y, 0)], 0.032, 0.03, 0.02, up=(0, 0, 1)) if hi() else rod('gear', (-0.5, y, 0), (0.5, y, 0), 0.018, L(4, 3, 3)) if kit.Q < 2 else None
        if hi():
            for s in (-1, 1): [screw((s * 0.485, y, 0.016), AFT, 0.005, 'steel') for y in (0.05, H / 2, H - 0.05)]
            bar('gear', [(0.2, 0.03, 0.012), (0.12, 0.3, 0.012)], 0.012, 0.005, up=(0, 0, 1)); box('rubber', (0.13, 0.3, 0.011), (0.012, 0.3, 0.008), 0.002, rz(0.25)); lathe('gear', [(0.02, 0), (0.02, 0.018), (0, 0.022)], at((0.2, 0.03, 0.006)), 24)   # the wiper
    if hi() or kit.Q == 0:   # side rails down from the screen
        for s in (-1, 1): (tube('steel', [(s * 0.485, 1.7, -0.95), (s * 0.53, 1.66, -0.9), (s * 0.53, 1.12, -0.5), (s * 0.5, 1.06, -0.52)], 0.0125, 0.06, 16) if hi() else rod('steel', (s * 0.51, 1.68, -0.93), (s * 0.51, 1.1, -0.5), 0.014, 4))
    # the dash: the plotter, dials, switches, twin levers, the wheel's boss
    with frame(DASH):
        cyl('gear', (0, 0, -0.01), (0, 0, 0.085), 0.034, 0.03, 28); box('gear', (-0.3, 0.012, 0.008), (0.26, 0.2, 0.022), 0.008); box('gear', (0.33, 0.0, 0.03), (0.09, 0.17, 0.07), 0.012)
        if hi():
            box('screen', (-0.3, 0.02, 0.0195), (0.215, 0.145, 0.003), 0.001); [cyl('grip', (-0.39 + 0.036 * i, -0.072, 0.016), (-0.39 + 0.036 * i, -0.072, 0.0225), 0.0075, None, 14, 0.001) for i in range(6)]
            for i, r in ((0, 0.036), (1, 0.036), (2, 0.026)):
                p = ((-0.105, 0.075, 0), (0.105, 0.075, 0), (0.0, 0.1, 0))[i]; lathe('steel', [(r + 0.006, 0), (r + 0.005, 0.008), (r, 0.01), (r, 0.004)], at(p), 40); lathe('dark', [(r, 0.004), (0, 0.004)], at(p), 30)
                for k in range(11): a = math.radians(225 - 27 * k); box('stencil', (p[0] + math.cos(a) * r * 0.82, p[1] + math.sin(a) * r * 0.82, 0.0047), (r * 0.2, 0.0016, 0.0008), 0.0, rz(a))
                box('red', (p[0] - r * 0.2, p[1] + r * 0.2, 0.0055), (r * 0.8, 0.0022, 0.001), 0.0, rz(math.radians(135)))
            for i in range(5): q = -0.11 + i * 0.055; box('gear', (q, -0.09, 0.004), (0.026, 0.04, 0.008), 0.002); box('gear', (q, -0.082, 0.012), (0.012, 0.018, 0.012), 0.003, rx(0.5))
            lathe('steel', [(0.013, 0), (0.013, 0.006), (0.008, 0.008), (0, 0.008)], at((0.18, -0.085, 0)), 20); box('gear', (0.18, -0.085, 0.018), (0.004, 0.018, 0.024), 0.0015)   # the key
            for e in (-1, 1):   # the levers
                bar('steel', [(0.33 + e * 0.03, 0.0, 0.05), (0.33 + e * 0.034, 0.05, 0.16)], 0.014, 0.008, up=(1, 0, 0)); cyl('grip', (0.33 + e * 0.012, 0.052, 0.166), (0.33 + e * 0.058, 0.052, 0.166), 0.015, None, 20, 0.005)
            text('stencil', 'MAX 5 MEN  -  NO WAKE IN HARBOUR', at((0.0, -0.125, 0.001)), 0.0115)
        elif kit.Q == 0: rod('steel', (0.33, 0, 0.05), (0.33, 0.055, 0.17), 0.013, 4)
    if hi():
        # its sides: a door each, louvres; the radio; ahead of it a locker's lid, the horn, a fire bottle
        for s in (-1, 1):
            X = lay((s * 0.5, 0.6, -0.8), (0, 0, -s), UP); prism('paint', rrect(0.44, 0.22, 0.02), 'z', 0.0, 0.009, 0.003, M=X); [screw(X @ Vector((a * 0.2, b * 0.09, 0.009)), (s, 0, 0), 0.006, 'steel') for a in (-1, 0, 1) for b in (-1, 1)]
            for i in range(4): box('dark', X @ Vector((0, -0.045 + i * 0.03, 0.0095)), (0.0016, 0.01, 0.3), 0.0)
        prism('paint', rrect(0.66, 0.4, 0.03, 0, 0.77), 'z', -1.13, -1.112, 0.005); hinge((-0.27, 0.985, -1.128), (0.27, 0.985, -1.128), FWD, 0.007, 9, 'steel'); latch((0, 0.6, -1.13), FWD, (0, -1, 0)); text('stencil', 'PB-8', lay((0, 0.8, -1.1305), (-1, 0, 0), UP), 0.11)
        cyl('red', (0.4, 0.52, -1.2), (0.4, 0.86, -1.2), 0.052, None, 32, 0.02); cyl('gear', (0.4, 0.86, -1.2), (0.4, 0.92, -1.2), 0.018, None, 16); box('gear', (0.4, 0.93, -1.215), (0.02, 0.014, 0.09), 0.004); [ring('gear', (0.4, y, -1.2), UP, 0.055, 0.005, 40, 8) for y in (0.6, 0.78)]
        tube('rubber', [(0.41, 0.9, -1.22), (0.44, 0.87, -1.25), (0.455, 0.72, -1.24), (0.44, 0.62, -1.22)], 0.008, 0.03, 12)
        box('gear', (-0.36, 1.05, -0.49), (0.05, 0.1, 0.045), 0.01); tube('rubber', [(-0.36, 1.0, -0.48), (-0.38, 0.86, -0.45), (-0.33, 0.8, -0.47), (-0.3, 0.92, -0.5)], 0.0045, 0.04, 10)   # the handset
        weld([(x / 10 - 0.5, DECK + 0.004, -0.518) for x in range(11)], 0.008); lathe('gear', [(0.04, 0), (0.04, 0.012), (0.034, 0.02), (0.03, 0.04), (0.02, 0.052), (0, 0.056)], along((0, 1.248, -0.78), (0, 1, 0)), 32)   # the compass under its dome
    elif kit.Q == 0: cyl('red', (0.4, 0.52, -1.165), (0.4, 0.88, -1.165), 0.052, None, 32, 0.02)

# ---- the T-top: four posts, a hard roof, what stands on it ------------------------------------------------------------------------------------
PX, PZ, TY = 0.62, (-1.15, 0.65), 2.36
def ttop():
    for sx in (-1, 1):
        with side(sx):
            for z in PZ:
                cyl('gear', (PX, DECK, z), (PX, TY, z), 0.028, None, 20) if hi() else rod('gear', (PX, DECK, z), (PX, TY, z), 0.03, L(6, 4, 3))
                if hi(): lathe('gear', [(0.07, 0), (0.07, 0.008), (0.036, 0.014), (0.032, 0.03)], along((PX, DECK, z), UP), 28); bolts([(PX + math.cos(a) * 0.052, DECK + 0.006, z + math.sin(a) * 0.052) for a in [k / 4 * math.tau + 0.78 for k in range(4)]], UP, 0.007, 'steel'); weld([(PX + math.cos(a) * 0.03, DECK + 0.016, z + math.sin(a) * 0.03) for a in [k / 16 * math.tau for k in range(16)]], 0.007, 'gear', True)
            for y, r in ((2.3, 0.02), (1.32, 0.017)): cyl('gear', (PX, y, PZ[0]), (PX, y, PZ[1]), r, None, 18) if hi() else rod('gear', (PX, y, PZ[0]), (PX, y, PZ[1]), r + 0.002, L(4, 3, 3)) if kit.Q < 2 else None
            for a, b in (((PX, 2.0, PZ[0]), (PX, 2.3, PZ[0] + 0.34)), ((PX, 2.0, PZ[1]), (PX, 2.3, PZ[1] - 0.34))): cyl('gear', a, b, 0.015, None, 16) if hi() else rod('gear', a, b, 0.017, 3) if kit.Q == 0 else None
            if hi():   # the lifebelt's place: a grab loop and a coiled line hung on the after post
                for k in range(5): ring('cord', (PX + 0.045, 1.02 - 0.006 * k, 0.62 + 0.013 * (k - 2)), (0.9, 0, 0.3 + 0.08 * k), 0.13 + 0.004 * k, 0.0075, 48, 8)
                box('strap', (PX + 0.035, 1.15, 0.63), (0.05, 0.03, 0.09), 0.006)
    for z in PZ: cyl('gear', (-PX, 2.3, z), (PX, 2.3, z), 0.02, None, 18) if hi() else rod('gear', (-PX, 2.3, z), (PX, 2.3, z), 0.022, L(4, 3, 3)) if kit.Q < 2 else None
    # the backrest the helmsman leans on, between the after posts
    cushion((0, 1.12, 0.62), (1.14, 0.075, 0.2), rx(math.pi / 2), True, 4.0, 1); cyl('gear', (-PX, 1.12, 0.68), (PX, 1.12, 0.68), 0.017, None, 16) if hi() else rod('gear', (-PX, 1.12, 0.67), (PX, 1.12, 0.67), 0.018, 3) if kit.Q == 0 else None
    # the roof: moulded, its edge turned down, a little crowned
    def crown(x, y, z): return (x, y + (0.0 if y < 0 else (0.25 - x * x) * 0.35 + (0.25 - z * z) * 0.25), z)
    if not hi():
        with stand(): prism('paint', rrect(1.34, 2.0, 0.09, 0, -0.25)[::4] if kit.Q == 0 else [(-0.67, -1.25), (0.67, -1.25), (0.67, 0.75), (-0.67, 0.75)], 'y', TY - 0.01, TY + 0.0725)
    else: prism('paint', rrect(1.34, 2.0, 0.09, 0, -0.25), 'y', TY - 0.01, TY + 0.068, 0.014, 3)
    prism('paint', rrect(1.12, 1.76, 0.07, 0, -0.25), 'y', TY + 0.066, TY + 0.085, 0.007, 3) if hi() else None
    top = TY + 0.0725 if not hi() else TY + 0.085
    if hi():
        for x in (-0.36, 0.36): prism('paint', rrect(0.05, 1.5, 0.02, x, -0.25), 'y', TY + 0.083, TY + 0.097, 0.005)
        for s in (-1, 1): [screw((s * 0.61, TY + 0.068, -1.1 + 0.17 * k), UP, 0.007, 'steel') for k in range(11)]; tube('steel', [(s * 0.61, TY + 0.06, 0.1), (s * 0.63, TY + 0.13, 0.13), (s * 0.63, TY + 0.13, 0.5), (s * 0.61, TY + 0.06, 0.53)], 0.0105, 0.04, 14)
        box('gear', (0, TY - 0.03, -0.75), (0.5, 0.05, 0.3), 0.012); text('stencil', 'VHF', lay((0, TY - 0.03, -0.599), OUT, UP), 0.02); lens('lampoff', (0.3, TY - 0.014, 0.1), (0.1, 0.01, 0.1), 0.003)   # the set in the roof over the helm
    # the radar: a dome on its raised foot
    box('gear', (0, 2.49, -0.9), (0.34, 0.1, 0.34), 0.02); D = [(0.24, 0.0), (0.29, 0.012), (0.3, 0.05), (0.292, 0.1), (0.26, 0.15), (0.19, 0.182), (0.1, 0.197), (0, 0.2)]
    lathe('dome', [(0, 0)] + D if hi() else L([(0, 0), D[1], D[3], D[4], D[5], D[7]], [(0, -0.1), (0.2, -0.1), (0.2, 0), D[1], D[3], D[5], D[7]], [(0, -0.1), (0.2, -0.1), D[2], D[4], D[7]]), along((0, 2.54, -0.9), UP), 56)
    if hi(): ring('gear', (0, 2.592, -0.9), UP, 0.3005, 0.004, 72, 8); tube('rubber', [(0, 2.47, -0.72), (0, 2.462, -0.6), (0.08, 2.458, -0.45), (0.08, 2.452, -0.3)], 0.011, 0.04, 12); lathe('gear', [(0.03, 0), (0.03, 0.02), (0.016, 0.028)], along((0.08, 2.445, -0.28), UP), 20)
    # the searchlight in its fork, the hailer across from it
    X, Y, Z = 0.42, 2.58, -1.02; lathe('gear', [(0.05, -0.0), (0.05, 0.02), (0.02, 0.026), (0.018, 0.06)], along((X, 2.44, Z), UP), 24) if hi() else rod('gear', (X, 2.42, Z), (X, 2.52, Z), 0.025, L(5, 3, 3)) if kit.Q < 2 else None
    lathe('gear', [(0, -0.075), (0.045, -0.07), (0.078, -0.035), (0.088, 0.03), (0.093, 0.07), (0.093, 0.082), (0.084, 0.082), (0.08, 0.066)] if hi() else [(0, -0.07), (0.09, 0.0), (0.093, 0.078), (0, 0.078)], along((X, Y, Z), FWD), 36)
    if hi() or kit.Q < 2: lathe('lamp', [(0.08, 0.07), (0.05, 0.078), (0, 0.08)], along((X, Y, Z), FWD), 32) if hi() else kit.lathe_as('lamp', [(0.076, 0.079), (0, 0.0795)], along((X, Y, Z), FWD), L(12, 7))
    if hi():
        for e in (-1, 1): bar('gear', [(X + e * 0.03, 2.5, Z), (X + e * 0.103, 2.505, Z), (X + e * 0.103, 2.6, Z)], 0.024, 0.006, 0.02, up=(0, 0, 1)); lathe('gear', [(0.016, 0), (0.016, 0.014), (0, 0.016)], along((X + e * 0.104, Y, Z), (e, 0, 0)), 18)
    hx = -0.42; box('gear', (hx, 2.48, -1.0), (0.09, 0.07, 0.12), 0.012); lathe('gear', [(0.02, 0.0), (0.03, 0.05), (0.052, 0.12), (0.088, 0.17), (0.094, 0.178), (0.09, 0.18), (0.05, 0.125), (0.02, 0.06), (0, 0.06)] if hi() else [(0, 0), (0.035, 0.04), (0.09, 0.178), (0, 0.15)], along((hx, 2.54, -0.96), FWD), 36)
    # lamps' housings at its corners (their light is the game's), the stern lamp's post, two pale aerial caps, the whip's foot
    for sx in (-1, 1):
        with side(sx):
            box('gear', (0.675, 2.42, -1.165), (0.045, 0.075, 0.06), 0.008); box('gear', (0.655, 2.42, -1.205), (0.012, 0.075, 0.09), 0.003) if hi() else None
            if hi() or kit.Q == 0: lathe('dome', [(0.05, 0), (0.05, 0.012), (0.043, 0.03), (0.02, 0.042), (0, 0.044)], along((0.4, top, 0.42), UP), 28)
    cyl('gear', (0, top - 0.01, 0.69), (0, 2.478, 0.69), 0.022, None, 18, 0.003)
    lathe('gear', [(0.04, 0), (0.04, 0.01), (0.024, 0.016), (0.02, 0.05), (0.024, 0.06), (0.024, 0.09), (0.012, 0.1), (0, 0.1)], along((0, top, 0.4), UP), 24)

# ---- aft: the benches, the engines' box, what's lashed on it; the rails ---------------------------------------------------------------------------
def benches():
    for sx in (-1, 1):
        with side(sx):
            x0, x1 = 0.54, 0.99; prism('paint', [(x0 + 0.03, DECK), (x1, DECK), (x1, 0.75), (x0, 0.75), (x0, 0.58)], 'z', 0.52, 2.88, 0.008)
            for k in range(4): cushion(((x0 + x1) / 2 - 0.005, 0.785, 0.82 + k * 0.588), (0.46, 0.075, 0.578), None, True, k * 1.7 + 0.4, 1) if hi() else None
            if not hi():
                if kit.Q == 0: cushion(((x0 + x1) / 2 - 0.005, 0.785, 1.7), (0.46, 0.075, 2.34))
                else: box('canvas', ((x0 + x1) / 2, 0.785, 1.7), (0.46, 0.075, 2.34)) if kit.Q == 1 else lens('canvas', ((x0 + x1) / 2, 0.785, 1.7), (0.46, 0.075, 2.34), 0)
            if hi():
                for k in range(3):   # lockers under them
                    z = 0.92 + k * 0.78; prism('paint', rrect(0.66, 0.15, 0.018, z, 0.66), 'x', x0 - 0.009, x0 + 0.004, 0.003); latch((x0 - 0.009, 0.66, z - 0.24), (-1, 0, 0), (0, -1, 0), 0.8); hinge((x0 - 0.006, 0.592, z - 0.2), (x0 - 0.006, 0.592, z + 0.2), (-1, 0, 0), 0.005, 7, 'steel')
                    text('stencil', ('LIFE JACKETS', 'FIRST AID', 'FLARES')[k], lay((x0 - 0.0095, 0.66, z + 0.06), (0, 0, 1), UP), 0.036)
                tube('steel', [(x1 - 0.03, 0.74, 0.62), (x1 - 0.03, 1.02, 0.66), (x1 - 0.03, 1.02, 2.74), (x1 - 0.03, 0.74, 2.78)], 0.0125, 0.08, 16); [cyl('steel', (x1 - 0.03, 0.74, z), (x1 - 0.03, 1.02, z), 0.0105, None, 14) for z in (1.35, 2.05)]
            elif kit.Q == 0: rod('steel', (x1 - 0.03, 1.02, 0.64), (x1 - 0.03, 1.02, 2.76), 0.014, 4); [rod('steel', (x1 - 0.03, 0.74, z), (x1 - 0.03, 1.02, z), 0.013, 4) for z in (0.64, 1.7, 2.76)]
            elif kit.Q == 1: sweep('steel', [Vector((x1 - 0.03, y, z)) for y, z in ((0.74, 0.64), (1.02, 0.64), (1.02, 2.76), (0.74, 2.76))], circ(0.016, 3))
    # the stern box over the batteries and the tanks' fillers
    prism('paint', [(3.08, DECK), (3.62, DECK), (3.62, 0.74), (3.08, 0.74)], 'x', -0.8, 0.8, 0.01); prism('grip', rrect(1.64, 0.58, 0.03, 0, 3.35), 'y', 0.74, 0.782, 0.007)
    if hi():
        hinge((-0.5, 0.762, 3.644), (0.5, 0.762, 3.644), AFT, 0.007, 11, 'steel'); [latch((s * 0.5, 0.74, 3.055), FWD, (0, -1, 0)) for s in (-1, 1)]; text('stencil', 'BATTERIES    FUEL 2 x 190 L PETROL', lay((0, 0.62, 3.0785), (-1, 0, 0), UP), 0.036)
        for s in (-1, 1): lathe('steel', [(0.045, 0), (0.045, 0.006), (0.034, 0.012), (0, 0.012)], along((s * 0.72, 0.782, 3.18), UP), 36); box('gear', (s * 0.72, 0.796, 3.18), (0.05, 0.006, 0.008), 0.002)
    for i, x in enumerate((-0.62, -0.43)): jerry(at((x, 0.782, 3.35), ry(0.03 * (1 - 2 * i))))
    soft('tarp', (0.2, 0.895, 3.34), (0.74, 0.895, 3.36), 0.25, 0.22, 0.6, (0.22, 0.78), 0.008, seed=3)
    if hi():
        bar('strap', [(-0.75, 0.785, 3.35), (-0.72, 1.0, 3.35), (-0.71, 1.21, 3.34), (-0.34, 1.21, 3.34), (-0.335, 1.0, 3.35), (-0.3, 0.785, 3.35)], 0.036, 0.004, 0.02, up=(0, 0, 1)); box('gear', (-0.733, 1.02, 3.35), (0.008, 0.05, 0.045), 0.002)
    # the bow's rail
    for sx in (-1, 1):
        with side(sx):
            P = [(0.13, 1.08, -3.78), (0.24, 1.33, -3.66), (0.5, 1.33, -3.42), (0.76, 1.31, -3.0), (0.93, 1.27, -2.4), (0.96, 1.2, -2.1), (0.97, 0.76, -2.04)]
            if hi(): tube('steel', P, 0.0145, 0.09, 18)
            else: sweep('steel', [Vector(p) for p in (P if kit.Q == 0 else [P[0], P[1], P[3], P[5], P[6]])], circ(L(0.0165, 0.0185, 0.021), L(5, 4, 3)))
            for (x, z), y in zip(((0.5, -3.42), (0.76, -3.0)), (0.93, 0.9)): (cyl('steel', (x, y, z), (x, 1.325, z), 0.0115, None, 14) if hi() else rod('steel', (x, y - 0.03, z), (x, 1.325, z), 0.0125, 4) if kit.Q == 0 else None)
            if hi():   # cleats inside the tube, aft
                for z in (3.45,):
                    x = inner(z) - 0.05; box('steel', (x, 0.625, z), (0.05, 0.012, 0.12), 0.004); cyl('steel', (x, 0.63, z - 0.03), (x, 0.665, z - 0.03), 0.009, None, 14); cyl('steel', (x, 0.63, z + 0.03), (x, 0.665, z + 0.03), 0.009, None, 14); bar('steel', [(x, 0.672, z - 0.11), (x, 0.668, z), (x, 0.672, z + 0.11)], 0.016, 0.016, 0.04)

# ---- an outboard, about its pivot on the transom ------------------------------------------------------------------------------------------------
COWL = [(-0.075, 0.08, 0.11, 0.4, 2.6), (-0.055, 0.135, 0.18, 0.405, 2.8), (0.0, 0.178, 0.232, 0.412, 3.0), (0.14, 0.205, 0.268, 0.42, 3.2), (0.34, 0.205, 0.262, 0.418, 3.2), (0.47, 0.185, 0.225, 0.41, 3.0), (0.54, 0.15, 0.175, 0.405, 2.8), (0.565, 0.09, 0.11, 0.4, 2.6)]
def column(mat, st, n=20):
    """a limb down through sections (y, half width, leading z, trailing z), each a leaf shape"""
    def sec(w, a, b): return [((1 if t < math.pi else -1) * w * abs(math.sin(t)) ** 0.8, a + (b - a) * (1 - math.cos(t if t < math.pi else math.tau - t)) / 2) for t in [i / n * math.tau for i in range(n)]]
    rows = [[(x, y, z) for x, z in sec(w, a, b)] for y, w, a, b in st]; v = [p for r in rows for p in r]; f = [(i * n + j, i * n + (j + 1) % n, (i + 1) * n + (j + 1) % n, (i + 1) * n + j) for i in range(len(rows) - 1) for j in range(n)] + [tuple(range(n)), tuple(range((len(rows) - 1) * n, len(rows) * n))]
    bm = bmesh.new(); vs = [bm.verts.new(p) for p in v]; [bm.faces.new([vs[i] for i in q]) for q in f]; bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); put_bm(mat, bm)
def motor():
    C = Skin(COWL)
    if hi():
        C.shell('cowl', 0.0, 0.012, 96)
        for a, b in ((0.0, 0.5),): P = [C(u, z, 0.0) for u, z in [(C.by(0.27, z), z) for z in np.linspace(-0.05, 0.54, 40)]]; N = [C.n(C.by(0.27, z), z) for z in np.linspace(-0.05, 0.54, 40)]; strap('rubber', P, N, slab(0.012, 0.0035, 0.001)); strap('rubber', [(-p[0], p[1], p[2]) for p in P], [(-q[0], q[1], q[2]) for q in N], slab(0.012, 0.0035, 0.001))   # where its two halves meet
        for s in (-1, 1):
            C.patch('cowlband', 0.05, 0.45, ('y', 0.52), ('y', 0.42), 0.0015, 0.0, 0.0025, 0.0008, 0.03, 0.02, sgn=s); M = lambda z, y: lay(C(s * C.by(y, z), z, 0.003), (0, 0, -s), UP)
            text('stencil', '200', M(0.3, 0.47), 0.075, 0.001); text('stencil', 'FOUR STROKE', M(0.2, 0.355), 0.024, 0.001)
            box('gear', C(s * C.by(0.27, 0.3), 0.3, 0.006), (0.014, 0.05, 0.03), 0.004)
        for s in (-1, 1): [C.patch('dark', 0.4 + 0.028 * i, 0.414 + 0.028 * i, ('y', 0.64), ('y', 0.575), 0.0008, 0.0, 0.002, 0.0004, 0.02, 0.0, sgn=s) for i in range(3)]   # the air's way in
    else: C.low('cowl', L([-0.075, -0.055, 0.0, 0.14, 0.34, 0.47, 0.54, 0.565], [-0.07, 0.0, 0.42, 0.56], [-0.065, 0.03, 0.42, 0.56]), L([0, 0.13, 0.19, 0.27, 0.5, 0.73, 0.81, 0.87, 1], [0, 0.17, 0.26, 0.74, 0.83, 1], [0, 0.22, 0.78, 1]), True)   # (where its section's round corners are)
    # the pan under it, the leg, the plate, the gear's bullet and its fin
    column('cowl', [(0.22, 0.17, -0.045, 0.5), (0.15, 0.165, -0.04, 0.47), (0.08, 0.13, -0.02, 0.4), (0.02, 0.085, 0.02, 0.33)] if hi() or kit.Q == 0 else [(0.22, 0.165, -0.04, 0.48), (0.02, 0.09, 0.02, 0.33)], 28 if hi() else L(10, 6, 4))
    column('cowl', [(0.04, 0.075, 0.03, 0.32), (-0.3, 0.06, 0.05, 0.3), (-0.55, 0.052, 0.05, 0.3), (-0.63, 0.046, 0.04, 0.31), (-0.8, 0.034, 0.06, 0.27), (-0.88, 0.03, 0.06, 0.26)] if hi() or kit.Q == 0 else [(0.04, 0.072, 0.04, 0.32), (-0.86, 0.04, 0.06, 0.28)], 26 if hi() else L(8, 5, 4))
    PL = [(-0.03, 0.0), (0.03, 0.0), (0.085, 0.1), (0.15, 0.25), (0.16, 0.4), (0.12, 0.44), (-0.12, 0.44), (-0.16, 0.4), (-0.15, 0.25), (-0.085, 0.1)]
    if hi() or kit.Q < 2: prism('cowl', PL if hi() or kit.Q < 1 else [PL[0], PL[1], PL[4], PL[7]], 'y', -0.632, -0.612, 0.004); prism('cowl', [(0.07, -0.88), (0.3, -0.88), (0.27, -1.0), (0.22, -1.08), (0.17, -1.08)], 'x', -0.007, 0.007, 0.003) if hi() else box('cowl', (0, -0.975, 0.2), (0.03, 0.21, 0.17), fn=lambda x, y, z: (x, y, z * (1.2 + y) ))
    lathe('cowl', [(0, -0.16), (0.018, -0.152), (0.036, -0.12), (0.051, -0.06), (0.056, 0.02), (0.055, 0.14), (0.05, 0.19), (0.046, 0.2), (0, 0.2)] if hi() else [(0, -0.16), (0.052, -0.05), (0.052, 0.2), (0, 0.2)], along((0, -0.86, 0.13), AFT), 36)
    # the screw: three blades with their pitch on a hub
    if hi() or kit.Q < 2:
        lathe('steel', [(0, 0), (0.044, 0), (0.046, 0.01), (0.04, 0.1), (0.028, 0.115), (0.014, 0.12), (0, 0.12)], along((0, -0.86, 0.33), AFT), 32)
        for k in range(3):
            with frame(at((0, -0.86, 0.38), rz(k / 3 * math.tau + 0.4))):
                if hi():
                    v, f, nu, nv = [], [], 12, 14
                    for e in (1, -1):
                        for i in range(nu + 1):
                            r = 0.036 + (0.172 - 0.036) * i / nu; t = i / nu; c = 0.062 * (0.75 + 1.35 * t - 1.35 * t ** 2.6) if t < 0.999 else 0.012; pitch = math.atan2(0.055, r)
                            for j in range(nv + 1): u = (j / nv - 0.5) * 2; h = 0.0035 * (1 - u * u) * (1.2 - t) + 0.0006; a = u * c * math.cos(pitch) / r + 0.12 * t; zz = -u * c * math.sin(pitch) + e * h * math.cos(pitch); v.append((math.sin(a) * r, math.cos(a) * r, zz))
                    m = (nv + 1) * (nu + 1); f = [(i * (nv + 1) + j, i * (nv + 1) + j + 1, (i + 1) * (nv + 1) + j + 1, (i + 1) * (nv + 1) + j) for i in range(nu) for j in range(nv)]; f += [tuple(q + m for q in g[::-1]) for g in f]
                    bm = bmesh.new(); vs = [bm.verts.new(p) for p in v]; [bm.faces.new([vs[i] for i in q]) for q in f]; bmesh.ops.recalc_face_normals(bm, faces=bm.faces); put_bm('steel', bm)
                else: box('steel', (0, 0.108, 0), (0.125, 0.14, 0.017), 0.0, ry(-0.55), lambda x, y, z: (x * (0.7 if y < 0 else 0.95), y, z))
    if hi():
        for i in range(5): [box('dark', (s * (0.045 - 0.001 * i), -0.7 - 0.018 * i, 0.13), (0.012, 0.006, 0.05), 0.001) for s in (-1, 1)]   # the cooling water's way in
        box('steel', (0, -0.655, 0.34), (0.045, 0.04, 0.07), 0.008); [bolt((s * 0.062, -0.35, z), (s, 0, 0), 0.008, 'steel') for s in (-1, 1) for z in (0.1, 0.24)]
        for s in (-1, 1): bar('gear', [(s * 0.05, 0.02, -0.03), (s * 0.05, 0.03, 0.05)], 0.02, 0.05, up=(1, 0, 0))
    cyl('gear', (0, -0.32, 0.0), (0, 0.13, 0.0), 0.036, None, 22)   # the pipe it swings on

def swheel():   # the helm: a steel ring on three spokes with its spinner's knob
    ring('steel', (0, 0, 0), AFT, 0.17, 0.0125, 72 if hi() else L(18, 11, 8), 12); lathe('steel', [(0, -0.05), (0.032, -0.05), (0.036, -0.03), (0.036, 0.004), (0.028, 0.012), (0, 0.016)], None, 28)
    for a in (90, 210, 330):
        with frame(rz(math.radians(a))): bar('steel', [(0.03, 0, -0.012), (0.1, 0, -0.01), (0.165, 0, 0)], 0.026, 0.007, 0.04, up=(0, 0, 1)) if hi() else rod('steel', (0.02, 0, -0.01), (0.165, 0, 0), 0.011, L(4, 3, 3))
    if hi(): lathe('gear', [(0.008, 0), (0.008, 0.018), (0.02, 0.026), (0.022, 0.044), (0.014, 0.056), (0, 0.058)], at((0.13, 0.11, 0.01)), 24)
def gun(): jeep.hmg(); jeep.feed()

# ---- what's written on it -----------------------------------------------------------------------------------------------------------------------
def marks():
    if not hi(): return
    for s in (-1, 1):
        z = -1.4; x, y = side_at(z, 0.42); a, b = Vector((x, y, z)), Vector((*side_at(z + 0.1, 0.42), z + 0.1)); w = (b - a).normalized(); w = Vector((s * w.x, w.y, w.z)) * (-1 if s > 0 else 1)
        text('stencil', 'P 812', lay((s * (x + 0.001), y, z), w, UP), 0.26, 0.0012)
    text('stencil', 'NO STEP', lay((0, TY + 0.0862, 0.16), (1, 0, 0), (0, 0, -1)), 0.05)

def parts():
    with joint('body'): hull(); collar(); deck(); pedestal(); console(); ttop(); benches(); marks()
    for name, make in (('motor', motor), ('swheel', swheel), ('gun', gun)):
        with joint(name): make()
def build(): parts(); return kit.finish()

def dress(P, give=None):
    """paint.py's materials, with the collar's coated cloth, the cowls' gloss, rope, the radar's shell"""
    if not hasattr(P, 'shore'):
        P.shore = P.surface; P.LIFT.update(body=0.6, motor=1.15, swheel=1.9, gun=2.5)   # (its height over the waterline, and a little: no mud is thrown up a boat)
        def salt(t, c, k): return t.mix(t.mul(t.step(t.add(t.noise(6, 6, 0.7), t.mul(t.noise(34, 4, 0.7), 0.35)), 0.6, 0.86), k), c, (0.4, 0.39, 0.36))
        def surface(t, n):
            if n == 'hypalon':
                f = t.noise(170, 3, 0.7); big = t.noise(2.2, 5, 0.6); ao = t.ao(0.05); c = t.mix(big, (0.078, 0.08, 0.086), (0.094, 0.096, 0.102)); c = t.mix(t.mul(t.step(t.up(), 0.2, 1.0), 0.35), c, (0.15, 0.15, 0.152)); c = t.mix(t.mul(t.step(ao, 0.95, 0.5), 0.6), c, (0.03, 0.029, 0.027))
                c = t.mix(t.mul(t.step(t.noise(23, 6, 0.75), 0.62, 0.72), 0.22), c, (0.05, 0.05, 0.051)); return salt(t, c, 0.07), 0.0, t.add(0.72, t.mul(t.m('SUBTRACT', big, 0.5), 0.2)), 0.0, t.mul(f, 0.22)
            if n in ('cowl', 'cowlband'):
                f = t.noise(5, 5, 0.6); e = t.edge(0.01); c = (0.028, 0.029, 0.031) if n == 'cowl' else (0.2, 0.2, 0.19); c = t.mix(t.mul(e, 0.35), c, (0.12, 0.12, 0.118)); c = t.mix(t.mul(t.step(t.noise(55, 6, 0.75), 0.68, 0.72), 0.3), c, (0.09, 0.09, 0.088)); return salt(t, c, 0.035), 0.0, t.add(0.3, t.mul(f, 0.25)), 0.0, 0.0
            if n == 'dome': f = t.noise(4, 5, 0.6); c = t.mix(f, (0.46, 0.46, 0.43), (0.56, 0.555, 0.52)); c = t.mix(t.mul(t.step(t.noise(1.0, 5, 0.7, t.fall(14, 1.3)), 0.55, 0.75), 0.3), c, (0.2, 0.18, 0.14)); return t.mix(t.mul(t.step(t.ao(0.05), 0.95, 0.5), 0.6), c, (0.1, 0.09, 0.075)), 0.0, 0.42, 0.0, 0.0
            if n == 'cord': f = t.noise(90, 4, 0.7); c = t.mix(f, (0.2, 0.185, 0.14), (0.3, 0.285, 0.225)); return t.mix(t.mul(t.step(t.ao(0.02), 0.9, 0.4), 0.7), c, (0.05, 0.045, 0.035)), 0.0, 0.9, 0.0, t.mul(f, 0.5)
            if n == 'screen': g = t.cells(60, None, 'Distance'); return t.mix(t.step(g, 0.3, 0.5), (0.012, 0.045, 0.05), (0.02, 0.075, 0.07)), 0.0, 0.12, 0.0, 0.0
            if n == 'lampoff': return (0.4, 0.4, 0.37), 0.0, 0.25, 0.0, 0.0
            if n in ('paint', 'stencil', 'grip'):   # salt dried on the paint, and weed and a brown line where it lies in the water
                c, p, r, m, h = P.shore(t, n); y = t.m('SUBTRACT', t.height(), 0.6); w = t.add(y, t.mul(t.m('SUBTRACT', t.noise(7, 5, 0.7), 0.5), 0.09)); k = t.mul(t.step(w, 0.07, -0.03), 0.62); c = t.mix(k, c, (0.052, 0.05, 0.034)); p = t.mul(p, t.inv(k)); k = t.mul(t.step(t.m('ABSOLUTE', t.m('SUBTRACT', w, 0.07)), 0.035, 0.0), 0.4)
                c = t.mix(k, c, (0.3, 0.28, 0.23)); p = t.mul(p, t.inv(k)); return c, p, r, m, h
            return P.shore(t, n)
        P.surface = surface
    P.dress(give)
def assemble(by, B, aim=(0.0, 0.0), wheels=(), spare=None):
    """its parts at their joints, for a picture (B: the game's axes to Blender's)"""
    import bpy
    def place(j, M, first=True):
        for o in by.get(j, ()):
            c = o if first else o.copy()
            if not first: bpy.context.scene.collection.objects.link(c)
            c.matrix_world = B @ M @ B.inverted()
    place('swheel', at(WHEEL) @ rx(-1.1)); place('gun', at(MG) @ ry(aim[0]) @ rx(aim[1])); place('motor', at(MOTOR)); place('motor', at((-MOTOR[0], *MOTOR[1:])), False)

if __name__ == '__main__':
    from air import save
    save(build)
