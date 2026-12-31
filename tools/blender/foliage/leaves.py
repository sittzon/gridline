"""The wood's leaf atlas: blender -b --factory-startup --python leaves.py -- <out dir> [--size 2048] [--only beech1,fern1]
Sprays modelled leaf by leaf, in metres, and seen straight on: wood_leaves.png, 4 x 4 tiles (TILES), each with a margin of 1/64, the twig's
foot in the middle of its v = 0 edge. No colour: r a random number a leaf, g its own light and dark (veins, folds, the shade of the leaf over
it; 0.55 the middle), b 1 on wood, a coverage. rgb straight (not times a), spread out under what's empty. The first row is v = 0.
FIT: a tile's metres across and up (a frond's tile is drawn out to its full width; the cards give it back: trees.py)."""
import bpy, sys, os, math, time, random
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path[:0] = [HERE, os.path.join(HERE, '..', 'vehicles')]
from mathutils import Vector, Matrix, noise
TILES = (('beech1', 'beech2', 'bush1', 'birch1'), ('spruce1', 'spruce2', 'spruce3', 'dead1'), ('fern1', 'fern2', 'bramble1', 'bramble2'), ('sapling1', 'sapling2', 'bush2', 'bare1'))   # (row, column)
FIT = {'fern1': (0.27, 0.66), 'fern2': (0.29, 0.66)}
MARGIN = 1 / 64
R = random.Random(1)
u = lambda a, b: R.uniform(a, b)

class Sheet:
    def __init__(s): s.v, s.f, s.a, s.n = [], [], [], 0
    def add(s, v, f, a): s.v.append(np.asarray(v, float)); s.f += [tuple(i + s.n for i in q) for q in f]; s.a.append(np.asarray(a, float)); s.n += len(v)
S = Sheet()
def way(p, ang, L, n, bend, zig=0.0, dz=0.0):
    """a line from p setting out at ang (0 up the tile), turning by bend on its way: [(place, heading)]"""
    out = [(Vector(p), ang)]; a = ang; p = Vector(p); k = R.choice((-1, 1))
    for i in range(n): a += bend / n; b = a + zig * k * (1 if i % 2 else -1); p = p + Vector((math.sin(b), math.cos(b), dz)) * (L / n); out.append((p.copy(), a))
    return out
def on(W, t): f = min(len(W) - 1.0001, max(0.0, t * (len(W) - 1))); i = int(f); return W[i][0].lerp(W[i + 1][0], f - i), W[i][1] + (W[i + 1][1] - W[i][1]) * (f - i)
def twig(W, r0, r1, wood=1.0, tint=0.5, k=5):
    P = [w[0] for w in W]; v, a = [], []
    for i, p in enumerate(P):
        d = (P[min(i + 1, len(P) - 1)] - P[max(i - 1, 0)]).normalized(); x = Vector((d.y, -d.x, 0)).normalized(); y = d.cross(x); r = r0 + (r1 - r0) * i / (len(P) - 1); r *= 1 + 0.16 * noise.noise(p * 60)
        v += [p + (x * math.cos(j / k * math.tau) + y * math.sin(j / k * math.tau)) * r for j in range(k)]; a += [(tint, wood, 0, 0)] * k
    S.add(v, [(i * k + j, i * k + (j + 1) % k, (i + 1) * k + (j + 1) % k, (i + 1) * k + j) for i in range(len(P) - 1) for j in range(k)] + [tuple(range((len(P) - 1) * k, len(P) * k))], a)
SHAPE = {   # half the width along a leaf (0 its foot, 1 its tip), 1 at the widest; its teeth
    'beech': (lambda s: math.sin(math.pi * s ** 0.9) ** 0.82 * (1 - 0.35 * s ** 6), 0.03, 7), 'birch': (lambda s: min(1, (s / 0.24) ** 0.7) * (1 - max(0, s - 0.24) / 0.76) ** 0.85 * 1.04, 0.09, 9),
    'hazel': (lambda s: math.sin(math.pi * s ** 1.25) ** 0.62 * (1 - 0.5 * max(0, s - 0.86) / 0.14), 0.07, 9), 'bramble': (lambda s: math.sin(math.pi * s ** 0.82) ** 0.75 * (1 - 0.3 * s ** 5), 0.1, 8), 'lobe': (lambda s: (1 - s ** 3) ** 0.5 * min(1, 0.55 + s * 3), 0.0, 1)}
def leaf(p, ang, L, W, kind='beech', tilt=0.5, tint=None, n=13, lift=0.0, curl=None, wood=0.0):
    """a leaf's blade from p the way ang, L long and W wide; tilt: how far it may be turned from facing us"""
    fn, tooth, k = SHAPE[kind]; f = Vector((math.sin(ang), math.cos(ang), u(-0.35, 0.2) * tilt)).normalized(); x = Vector((math.cos(ang), -math.sin(ang), 0)); ro = max(-1.25, min(1.25, R.gauss(0, tilt))); x = (Matrix.Rotation(ro, 3, f) @ x).normalized(); up = x.cross(f); up = up if up.z > 0 else -up
    fold, bow, sway = u(0.08, 0.34), (u(-0.25, 0.3) if curl is None else curl), u(-0.13, 0.13); wave = u(0, 6.28); tint = R.random() if tint is None else tint; v, a = [], []; T = (-1, -0.5, 0, 0.5, 1)
    for i in range(n + 1):
        s = i / n; w = fn(min(0.999, max(0.001, s))) * W / 2 * (1 + tooth * (1 if i % 2 else -1)); c = p + f * (L * s) + x * (sway * L * s * s) - up * (bow * L * s * s)
        for t in T: v.append(c + x * (t * w) + up * (abs(t) * w * fold + 0.035 * L * math.sin(s * k * 2.2 + wave) * t * t * (1 if t > 0 else -1)) + Vector((0, 0, lift))); a.append((tint, wood, s, t))
    m = len(T); S.add(v, [(i * m + j, i * m + j + 1, (i + 1) * m + j + 1, (i + 1) * m + j) for i in range(n) for j in range(m - 1)], a)
def stalked(p, ang, st, L, W, kind, tilt, **k):
    if st: q = p + Vector((math.sin(ang), math.cos(ang), u(-0.1, 0.3))) * st; twig([(p, ang), (q, ang)], 0.0011, 0.0009, 0.55, k=3); p = q
    leaf(p, ang, L, W, kind, tilt, **k)

def spray(kind, L, ratio, side, reach, per, tilt, span=(0.1, 0.86), lean=0.12, fan=(0.95, 0.62), st=0.008, every=1.0, height=0.93, own=6, curve=0.35, hang=0.0, main=(0.0052, 0.0016)):
    """a shoot with side shoots left and right in turn, all in one plane, a leaf now left, now right along each and one at every tip"""
    W = way((0, 0, 0), u(-lean, lean), height, 14, u(-0.3, 0.3), 0.09); twig(W, *main); sgn = R.choice((-1, 1)); l_ = lambda: u(*L)
    def leaves(B, n, a0, k0, size=1.0):
        for j in range(n):
            if R.random() > every: continue
            t = 0.14 + 0.8 * (j + 0.4 + u(-0.18, 0.18)) / n; p, a = on(B, t); s = k0 * (1 if j % 2 else -1); q = l_() * size * (0.72 + 0.28 * math.sin(math.pi * min(1, 0.25 + t))); stalked(p, a + s * u(0.62, 1.12) + hang * u(0.2, 1) * -math.sin(a), st, q, q * ratio * u(0.9, 1.1), kind, tilt, lift=u(-0.012, 0.012))
        p, a = on(B, 1.0); q = l_() * size; stalked(p, a + u(-0.25, 0.25), st * 0.6, q, q * ratio, kind, tilt)
    for i in range(side):
        t = span[0] + (span[1] - span[0]) * (i + u(0.2, 0.8)) / side; s = sgn * (1 if i % 2 else -1); p, a = on(W, t); l = reach * (math.sin(math.pi * min(1, 0.3 + 0.62 * t)) ** 0.9) * u(0.72, 1.12); B = way(p, a + s * (fan[0] + (fan[1] - fan[0]) * t) * u(0.85, 1.15), l, 7, -s * curve * u(0.6, 1.4), 0.1, u(-0.05, 0.05)); twig(B, 0.0027, 0.0011); n = max(2, round(per * l / reach)); leaves(B, n, a, s)
        for w_ in ((0.3, 1), (0.56, -1)) if l > reach * 0.55 else ((0.45, 1),): q, b = on(B, w_[0] + u(-0.06, 0.06)); C = way(q, b + s * w_[1] * u(0.6, 0.95), l * u(0.3, 0.48), 4, 0.0, 0.1); twig(C, 0.0017, 0.0009); leaves(C, max(2, round(per * 0.45)), b, s, 0.92)
    leaves(W, own, 0, sgn)
def bare(L, side, reach, dead=False):
    W = way((0, 0, 0), u(-0.1, 0.1), L, 14, u(-0.5, 0.5), 0.16 if dead else 0.1); twig(W, 0.0075 if dead else 0.0055, 0.0018); sgn = 1
    def off(W, n, l0, r, deep):
        for i in range(n):
            t = 0.12 + 0.84 * (i + u(0.1, 0.9)) / n; s = 1 if (i % 2) ^ (R.random() < 0.15) else -1; p, a = on(W, t); l = l0 * (1.05 - 0.55 * t) * u(0.45, 1.2)
            if dead and R.random() < 0.35: l *= 0.3
            B = way(p, a + s * u(0.55, 1.05), l, 6, -s * u(-0.2, 0.6), 0.16 if dead else 0.1, u(-0.1, 0.1)); twig(B, r, r * 0.38)
            if deep: off(B, max(2, round(l / 0.055)), l * 0.42, r * 0.55, deep - 1)
            elif not dead:
                for t in (0.3, 0.55, 0.8, 1.0): q, b = on(B, t); leaf(q, b + u(-0.8, 0.8), 0.011, 0.005, 'lobe', 0.2, 0.5, 3, wood=1.0)   # buds
    off(W, side, reach, 0.0032, 1)
def frond(L, width, pairs, seed):
    """a male fern's frond: some thirty pairs of leaflets, each cut into lobes nearly to its rib"""
    W = way((0, 0, 0), u(-0.03, 0.03), L, 24, u(-0.12, 0.12)); twig(W, 0.0026, 0.0007, 0.7)
    for i in range(pairs):
        t = 0.13 + 0.86 * ((i + 0.5) / pairs) ** 0.94; wide = width / 2 * min(1, (0.5 + (t - 0.1) * 2.6)) * max(0.004, 1 - max(0, t - 0.3) / 0.7) ** 0.95; small = min(1, 0.3 + (1 - t) * 3.2)
        for s in (-1, 1):
            p, a = on(W, t + s * 0.004); l = max(0.006, wide * u(0.9, 1.08)); B = way(p, a + s * (1.36 - 0.42 * t) + u(-0.06, 0.06), l, 6, -s * u(0.1, 0.4), 0, u(-0.12, 0.05)); twig(B, 0.0009, 0.0004, 0.35, k=3); n = max(2, round(l / (0.0072 * small))); tint = R.random(); gap = L * 0.86 / pairs
            for j in range(n):
                q, b = on(B, (j + 0.6) / n); size = gap * 0.62 * (1 - 0.72 * ((j + 0.5) / n) ** 1.4)
                for k in (-1, 1): leaf(q, b + k * (1.22 - 0.2 * j / n), size * u(0.9, 1.1), 0.0078 * small * u(0.85, 1.05), 'lobe', 0.16, min(1, max(0, tint + u(-0.12, 0.12))), 4)
            leaf(on(B, 0.97)[0], B[-1][1], 0.007 * small, 0.005 * small, 'lobe', 0.1, tint, 4)
def needles(W, L=0.017, step=0.0041, t0=0.0, tint=None, fresh=0.0):
    """a spruce's twig: needles all round it, the sides' longest, leaning forward, a pointed tuft at its end"""
    n = max(3, int(sum((b[0] - a[0]).length for a, b in zip(W, W[1:])) / step)); tint = R.random() if tint is None else tint; v, a, f = [], [], []
    for i in range(n):
        t = t0 + (1 - t0) * (i + R.random()) / n; p, h = on(W, t)
        for side in (-1, 1):
            for _ in range(2 if t > 0.88 else 1):
                l = L * u(0.7, 1.12) * (1 - 0.35 * max(0, t - 0.8) / 0.2); b = h + side * (u(0.62, 1.12) * (1 - 0.6 * max(0, t - 0.86) / 0.14)); d = Vector((math.sin(b), math.cos(b), u(-0.25, 0.7))).normalized(); w = Vector((math.cos(b), -math.sin(b), u(-1.1, 1.1))) * 0.0013 * u(0.85, 1.15); k = len(v); g = min(1, max(0, tint + u(-0.2, 0.2) + fresh * t)); q = u(0.3, 0.75)
                v += [p - w * 0.7, p + d * l * 0.55 - w, p + d * l, p + d * l * 0.55 + w, p + w * 0.7]; a += [(g, 0.0, q, 0.08)] * 5; f.append((k, k + 1, k + 2, k + 3, k + 4))
    S.add(v, f, a)
def fir(L, side, reach, seed_droop=0.0, gaps=0.0, fan=(1.05, 0.7), own=0.86):
    """a spruce's bough seen from above (or hanging, as a curtain): twigs close together to both sides, each with short ones of its own, needles on them all"""
    W = way((0, 0, 0), u(-0.05, 0.05), L, 16, u(-0.16, 0.16), 0.03); twig(W, 0.0058, 0.0014); base = R.random(); needles(W, 0.0175, 0.0044, 0.1, base)
    for i in range(side):
        for s in (-1, 1):
            if R.random() < gaps: continue
            t = 0.035 + 0.92 * (i + u(0.1, 0.9)) / side; p, a = on(W, t); l = reach * (min(1, 0.55 + t * 2.1) * (1 - max(0, t - 0.34) / 0.7) ** 0.8) * u(0.62, 1.12)
            if l < 0.03: continue
            B = way(p, a + s * lerp_(fan, t) * u(0.9, 1.1), l, 7, -s * (0.35 + seed_droop) * u(0.5, 1.4), 0.03, u(-0.05, 0.05)); twig(B, 0.0021, 0.0008, k=4); g = min(1, max(0, base * 0.4 + R.random() * 0.6)); needles(B, 0.0165, 0.0042, 0.06, g, 0.1); m = int(l / 0.038)
            for j in range(m):
                q, b = on(B, 0.16 + 0.76 * (j + u(0.2, 0.8)) / m); e = 1 if j % 2 else -1; k = min(0.1, l * 0.4) * (1 - 0.6 * j / m) * u(0.7, 1.15)
                if k > 0.022: C = way(q, b + e * u(0.6, 0.85), k, 3, -e * 0.2); twig(C, 0.0011, 0.0007, k=3); needles(C, 0.0135, 0.0042, 0.1, min(1, max(0, g + u(-0.12, 0.16))), 0.15)
def lerp_(f, t): return f[0] + (f[1] - f[0]) * t
def brambles(L, leaves, seed_lean):
    """an arching bramble shoot: leaves of three or five toothed leaflets on long stalks, thorns"""
    W = way((0, 0, 0), seed_lean, L, 16, -seed_lean * 2.2, 0.05); twig(W, 0.0046, 0.0017, 0.8); sgn = R.choice((-1, 1))
    for i in range(70): p, a = on(W, u(0.02, 0.95)); s = R.choice((-1, 1)); b = a + s * 1.9; q = p + Vector((math.sin(b), math.cos(b), 0)) * 0.0085; w = Vector((math.sin(a), math.cos(a), 0)) * 0.0021; S.add([p - w, q, p + w], [(0, 1, 2)], [(0.8, 0.6, 0.5, 0.6)] * 3)
    def branch(W, n, t0, size):
        for i in range(n):
            t = t0 + (1 - t0) * (i + u(0.25, 0.75)) / n; p, a = on(W, min(1, t)); s = (1 if i % 2 else -1) * sgn; b = a + s * u(0.75, 1.2) * (1 - 0.5 * t); st = u(0.045, 0.085) * size; B = way(p, b, st, 3, -s * 0.3); twig(B, 0.0015, 0.0011, 0.6, k=4); p, b = B[-1]; five = R.random() < 0.4; tint = R.random(); z = u(0.055, 0.075) * size * (1 - 0.35 * max(0, t - 0.7) / 0.3)
            for k in ((0, 1.0), (-1.15, 0.86), (1.15, 0.86)) + (((-2.0, 0.66), (2.0, 0.66)) if five else ()):
                st = 0.02 if k[0] == 0 else 0.004; q = p + Vector((math.sin(b + k[0]), math.cos(b + k[0]), 0)) * st; twig([(p, b), (q, b)], 0.0009, 0.0008, 0.6, k=3); l = z * k[1] * u(0.92, 1.08); leaf(q, b + k[0] + u(-0.12, 0.12), l, l * u(0.66, 0.76), 'bramble', 0.42, min(1, max(0, tint + u(-0.15, 0.15))), 17, lift=u(0, 0.02))
    branch(W, leaves, 0.1, 1.0)
    for i in range(6): p, a = on(W, 0.1 + 0.15 * i + u(-0.04, 0.04)); s = 1 if i % 2 else -1; B = way(p, a + s * u(0.95, 1.2), u(0.3, 0.43) * (1 - 0.07 * i), 6, -s * 0.5, 0.05); twig(B, 0.0028, 0.0013, 0.8); branch(B, 5, 0.3, 0.92)
MAKE = {
    'beech1': (11, lambda: spray('beech', (0.058, 0.08), 0.62, 13, 0.45, 9, 0.5, span=(0.03, 0.86), fan=(1.2, 0.7), own=12)), 'beech2': (24, lambda: spray('beech', (0.056, 0.078), 0.62, 13, 0.5, 10, 0.52, span=(0.05, 0.86), lean=0.1, fan=(1.15, 0.65), own=12)),
    'fern1': (5, lambda: frond(0.64, 0.25, 30, 5)), 'fern2': (8, lambda: frond(0.64, 0.27, 27, 8)), 'dead1': (33, lambda: bare(0.93, 14, 0.5, True)), 'bare1': (38, lambda: bare(0.93, 15, 0.46)),
    'birch1': (41, lambda: spray('birch', (0.04, 0.054), 0.84, 17, 0.42, 13, 0.5, span=(0.03, 0.9), st=0.013, fan=(1.0, 0.55), curve=0.2, own=16)), 'sapling1': (43, lambda: spray('beech', (0.055, 0.075), 0.6, 9, 0.46, 5, 0.55, span=(0.08, 0.86), fan=(1.15, 0.7), every=0.72, own=5)), 'sapling2': (47, lambda: spray('beech', (0.05, 0.07), 0.6, 8, 0.48, 5, 0.6, span=(0.06, 0.84), fan=(1.1, 0.65), every=0.72, own=5, lean=0.1)),
    'bush1': (53, lambda: spray('hazel', (0.048, 0.068), 0.8, 15, 0.45, 10, 0.46, span=(0.02, 0.88), fan=(1.25, 0.7), st=0.011, own=13)), 'bush2': (59, lambda: spray('hazel', (0.046, 0.066), 0.8, 15, 0.47, 11, 0.48, span=(0.02, 0.88), fan=(1.2, 0.65), st=0.011, lean=0.1, own=13)),
    'spruce1': (61, lambda: fir(0.93, 18, 0.58, 0.05, 0.0, (1.3, 0.72))), 'spruce2': (67, lambda: fir(0.95, 18, 0.6, 0.75, 0.05, (1.5, 0.75))), 'spruce3': (71, lambda: fir(0.92, 18, 0.6, 0.2, 0.15, (1.3, 0.7))), 'bramble1': (73, lambda: brambles(0.92, 11, 0.12)), 'bramble2': (79, lambda: brambles(0.92, 10, -0.2))}

def tile(name, col, row):
    """a spray in its tile: shrunk evenly where it's too big for it"""
    global S
    seed, make = MAKE[name]; R.seed(seed); S = Sheet(); make(); v = np.concatenate(S.v); a = np.concatenate(S.a); W, H = FIT.get(name, (1.0, 1.0)); v[:, 0] /= W; v[:, 1] /= H; m = MARGIN * 1.1
    k = min(1.0, (0.5 - m) / np.abs(v[:, 0]).max(), (1 - 2 * m) / v[:, 1].max()); v[:, :2] *= k; low = v[:, 1] < 0; v[low, 1] = 0; v[:, 0] += col + 0.5; v[:, 1] += row + m
    me = bpy.data.meshes.new(name); me.from_pydata(v.tolist(), [], S.f); me.update(); me.shade_smooth()
    for i, n in enumerate(('tint', 'wood', 'ls', 'lt')): me.attributes.new(n, 'FLOAT', 'POINT').data.foreach_set('value', a[:, i].astype(np.float32))
    ob = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(ob); ob.data.materials.append(bpy.data.materials['spray']); print(f'{name}: {len(S.f)} faces, scale {k:.2f}', flush=True)
def material():
    import paint; m = bpy.data.materials.new('spray'); t = paint.Net(m); at = lambda n: t.n('Attribute', attribute_name=n).outputs['Fac']; tint, wood, s, x = (at(n) for n in ('tint', 'wood', 'ls', 'lt')); ax = t.m('ABSOLUTE', x)
    rib = t.step(ax, 0.13, 0.04); v = t.m('FRACT', t.m('SUBTRACT', t.mul(s, 8.5), t.mul(ax, 1.15))); vein = t.mul(t.step(t.m('ABSOLUTE', t.m('SUBTRACT', v, 0.5)), 0.16, 0.03), t.step(ax, 0.98, 0.75)); quilt = t.mul(t.m('SUBTRACT', t.m('ABSOLUTE', t.m('SUBTRACT', v, 0.5)), 0.25), 0.16)
    d = t.n('VectorMath', operation='DOT_PRODUCT'); t.set(d.inputs[0], t.geo('Normal')); d.inputs[1].default_value = Vector((-0.42, 0.5, 0.76)).normalized(); lit = t.mul(t.m('SUBTRACT', t.m('ABSOLUTE', d.outputs['Value']), 0.72), 0.42); ao = t.mul(t.m('SUBTRACT', t.ao(0.045, 16), 1.0), 0.42); spot = t.mul(t.m('SUBTRACT', t.noise(38, 4, 0.7), 0.5), 0.14)
    g = t.add(t.add(t.add(0.58, t.mul(rib, 0.15)), t.add(t.mul(vein, 0.065), quilt)), t.add(t.add(lit, ao), spot)); gw = t.add(t.add(0.5, lit), t.add(ao, t.mul(t.m('SUBTRACT', t.noise(160, 4, 0.7), 0.5), 0.5))); g = t.sat(t.lerp(wood, g, gw))
    c = t.n('CombineColor'); [t.set(c.inputs[i], q) for i, q in enumerate((tint, g, wood))]; e = t.n('Emission'); t.set(e.inputs['Color'], c.outputs[0]); m.cycles.emission_sampling = 'NONE'; t.set(t.n('OutputMaterial').inputs[0], e.outputs[0])
def halve(a, w): n = a.shape[0] // 2; f = lambda x: x.reshape(n, 2, n, 2, -1).sum((1, 3)); W = f(w[..., None]); return f(a * w[..., None]) / np.maximum(W, 1e-6), W[..., 0] / 4
def fill(a, w):   # (sheet.py's: what's empty takes its neighbours')
    if a.shape[0] == 1: return a
    b = fill(*halve(a, w)); return np.where(w[..., None] > 0.02, a, b.repeat(2, 0).repeat(2, 1))
def main():
    from bark import png
    import kit
    args = sys.argv[sys.argv.index('--') + 1:]; opt = lambda n, v: type(v)(args[args.index(n) + 1]) if n in args else v; out, N, t0 = args[0], opt('--size', 2048), time.time(); only = [k for k in opt('--only', '').split(',') if k]; os.makedirs(out, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True); material(); SC = bpy.context.scene; done = []
    for r, names in enumerate(TILES):
        for c, n in enumerate(names):
            if n in MAKE and (not only or n in only): tile(n, c, r); done.append((n, c, r))
    cam = bpy.data.cameras.new('c'); cam.type = 'ORTHO'; cam.ortho_scale = 4.0; cam.clip_end = 20; o = bpy.data.objects.new('c', cam); o.location = (2, 2, 5); SC.collection.objects.link(o); SC.camera = o
    SC.render.engine = 'CYCLES'; print('ON', kit.gpu(SC), flush=True); cy = SC.cycles; cy.samples = 24; cy.use_adaptive_sampling = False; cy.use_denoising = False; cy.max_bounces = 0; cy.filter_width = 1.0; SC.render.film_transparent = True; SC.render.resolution_x = SC.render.resolution_y = N * 2; SC.view_settings.view_transform = 'Raw'
    if SC.world is None: SC.world = bpy.data.worlds.new('w')
    SC.render.image_settings.file_format = 'OPEN_EXR'; SC.render.image_settings.color_mode = 'RGBA'; SC.render.image_settings.color_depth = '16'; f = os.path.join(out, '_leaves.exr'); SC.render.filepath = f; bpy.ops.render.render(write_still=True)
    img = bpy.data.images.load(f); img.colorspace_settings.name = 'Non-Color'; img.alpha_mode = 'CHANNEL_PACKED'; a = np.empty(N * N * 16, np.float32); img.pixels.foreach_get(a); a = a.reshape(N * 2, N * 2, 4); os.remove(f)   # (Blender's rows start at the bottom: v = 0 first)
    w = a[..., 3]; rgb, w = halve(np.where(w[..., None] > 1e-3, a[..., :3] / np.maximum(w[..., None], 1e-3), 0), w); rgb = np.clip(fill(rgb, w), 0, 1); png(os.path.join(out, 'wood_leaves.png'), np.round(np.concatenate([rgb, w[..., None]], -1) * 255).astype(np.uint8)); T = N // 4
    for n, c, r in done:
        q, z = w[r * T:(r + 1) * T, c * T:(c + 1) * T], rgb[r * T:(r + 1) * T, c * T:(c + 1) * T]; m = q > 0.5; ys, xs = np.nonzero(m); L, H = np.array([xs[ys == y].min() if (ys == y).any() else T for y in range(T)]), np.array([xs[ys == y].max() if (ys == y).any() else 0 for y in range(T)])
        lo = np.array([L[max(0, y - 20):y + 21].min() for y in range(T)]); hi = np.array([H[max(0, y - 20):y + 21].max() for y in range(T)]); area = np.maximum(0, hi - lo).sum(); e = max(1, T // 64); edge = max(q[:e - 1].max(), q[T - e + 1:].max(), q[:, :e - 1].max(), q[:, T - e + 1:].max())
        print(f'{n}: covers {m.mean() * 100:.0f}% of its tile, {m.sum() / max(area, 1) * 100:.0f}% inside its outline; shade {z[..., 1][m].mean():.2f} ({np.percentile(z[..., 1][m], 5):.2f}..{np.percentile(z[..., 1][m], 95):.2f}); margin {"clear" if edge < 0.02 else "NOT CLEAR"}', flush=True)
    print(f'ATLAS {N}, {time.time() - t0:.0f} s', flush=True)
if __name__ == '__main__': main()
