"""The wood's trees and plants in the foliage's own vertices (renderer.js foliageGeometry): <blender's python> trees.py <out dir> [beech_a,fern_a]
wood_foliage.bin: little-endian Float32, ten a vertex - position 3, normal 3, uv 2, part, ao - plain triangles, y up, metres, the trunk's foot at
the origin; wood_foliage.json: {name: {levels: [{offset (floats), vertices}, ...], height, radius}}. Part 0 bark, 1 a card of leaves, 2 of needles or
fronds, 3 birch bark. The bark first, then the cards, six vertices each; everything in sixes, so gl_VertexID / 6 is a card of its own (TREE_VS fades by it).
Bark uv: u whole turns round the limb (a metre of the trunk's girth each, rather finer than coarser: twice round the thick ones), v metres along / 2. Cards: their tile's place in wood_leaves.png."""
import sys, os, math, json, random
import numpy as np
TILES = (('beech1', 'beech2', 'bush1', 'birch1'), ('spruce1', 'spruce2', 'spruce3', 'dead1'), ('fern1', 'fern2', 'bramble1', 'bramble2'), ('sapling1', 'sapling2', 'bush2', 'bare1'))   # (leaves.py's)
V = lambda *a: np.array(a, float)
def unit(v): return v / max(1e-9, float(np.linalg.norm(v)))
def lerp(a, b, t): return a + (b - a) * t
def smooth(x, a, b): t = min(1.0, max(0.0, (x - a) / (b - a))); return t * t * (3 - 2 * t)

class Plant:
    def __init__(s, seed): s.bark, s.cards, s.how, s.trunk, s.R = [], [], [], 0, random.Random(seed)
    def u(s, a, b): return s.R.uniform(a, b)
    def any(s): a, z = s.u(0, math.tau), s.u(-1, 1); r = math.sqrt(1 - z * z); return V(math.cos(a) * r, z, math.sin(a) * r)
    def limb(s, P, rad, k, part=0, turns=1, v0=0.0, ao=lambda p: 1.0, wob=None, turn=0.0, torn=None):
        """a tapering limb through the points P, k sides, its bark running on along it; wob(angle, point): its radius' share there; torn(j): how far its end's corner j sticks out (broken off, and closed)"""
        P = [np.asarray(p, float) for p in P]; n = len(P); T = [unit(P[min(i + 1, n - 1)] - P[max(i - 1, 0)]) for i in range(n)]; x = unit(np.cross(T[0], V(0, 0, 1) if abs(T[0][2]) < 0.9 else V(1, 0, 0))); rows, l = [], 0.0
        for i in range(n):
            x = unit(x - T[i] * x.dot(T[i])); y = np.cross(T[i], x); l += np.linalg.norm(P[i] - P[i - 1]) if i else 0.0; row = []
            slope = (rad[min(i + 1, n - 1)] - rad[max(i - 1, 0)]) / max(1e-6, np.linalg.norm(P[min(i + 1, n - 1)] - P[max(i - 1, 0)]))
            for j in range(k + 1):
                a = turn + (j % k) / k * math.tau; d = x * math.cos(a) + y * math.sin(a); g = wob(a, P[i]) if wob else 1.0; m = d
                if wob: e = 0.05; m = unit(d - np.cross(T[i], d) * ((wob(a + e, P[i]) - wob(a - e, P[i])) / (2 * e) / g))
                row.append((P[i] + d * rad[i] * g, unit(m - T[i] * slope), j / k * turns, v0 + l / 2, part, ao(P[i])))
            rows.append(row)
        if torn:
            m = lambda j: torn(j % k); rows[-1] = [(q[0] + T[-1] * m(j), *q[1:]) for j, q in enumerate(rows[-1])]; c = P[-1] - T[-1] * 0.12
            for j in range(k): a, b = rows[-1][j], rows[-1][j + 1]; n_ = unit(np.cross(b[0] - a[0], c - a[0])); s.bark += [(a[0], n_, *a[2:]), (b[0], n_, *b[2:]), (c, n_, (j + 0.5) / k * turns, a[3], part, 0.5)]
        for a, b in zip(rows, rows[1:]):
            for j in range(k): s.bark += [a[j], a[j + 1], b[j + 1], a[j], b[j + 1], b[j]]   # (its outside anticlockwise)
        s.trunk = s.trunk or len(s.bark); return l
    def card(s, foot, v, u, tile, mid, squash, part=1, up=0.35, ao=None, box=(0, 0, 1, 1), flip=False):
        """a card from its foot along v (its length) and u (its width): the tile's part `box`; its normals point away from the crown's middle"""
        r, c = next((r, row.index(tile)) for r, row in enumerate(TILES) if tile in row); q = []
        for a, b in ((0, 0), (1, 0), (1, 1), (0, 0), (1, 1), (0, 1)):
            p = foot + u * (a - 0.5) + v * b; U, W = lerp(box[0], box[2], 1 - a if flip else a), lerp(box[1], box[3], b); d = p - mid; q.append((p, unit(d + V(0, up, 0)), (c + U) / 4, (r + W) / 4, part, ao(p) if ao else 0.0))
        s.cards.append(q); s.how.append((tile, mid, squash, part, up, ao))
    def rows(s): L = s.bark + [v for c in s.cards for v in c]; assert len(s.bark) % 6 == 0; return np.array([(*p, *n, a, b, c, d) for p, n, a, b, c, d in L], np.float32)

def bend(P, n):   # a smooth way through the points P (Catmull-Rom), n steps
    P = [2 * P[0] - P[1], *P, 2 * P[-1] - P[-2]]; m = len(P) - 3; out = []
    for i in range(n + 1): f = min(m - 1e-9, i / n * m); k = int(f); t = f - k; a, b, c, d = P[k:k + 4]; out.append(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
    return out
def clusters(P, k):   # k of the points far from each other, and who belongs to which
    I = [int(np.argmax(np.linalg.norm(P - P.mean(0), axis=1)))]; d = np.linalg.norm(P - P[I[0]], axis=1)
    while len(I) < k: I.append(int(d.argmax())); d = np.minimum(d, np.linalg.norm(P - P[I[-1]], axis=1))
    C = P[I].copy()
    for _ in range(12): w = np.argmin(np.linalg.norm(P[:, None] - C[None], axis=2), axis=1); C = np.array([P[w == j].mean(0) if (w == j).any() else C[j] for j in range(k)])
    return w, C

def round_(r): return max(1, math.ceil(math.tau * r - 0.2))   # how often the bark goes round a trunk (a metre of girth is once; rather finer than coarser)
def way_(Q, t): x = min(len(Q) - 1 - 1e-6, max(0.0, t * (len(Q) - 1))); k = int(x); return lerp(Q[k], Q[k + 1], x - k), unit(Q[k + 1] - Q[k])
def long_(Q): return sum(float(np.linalg.norm(b - a)) for a, b in zip(Q, Q[1:]))
class Holes:   # a slow noise in space, about -1..1: where a crown has gaps, how its outline bulges
    def __init__(s, seed): R = np.random.default_rng(seed); s.k, s.p = R.normal(size=(24, 3)), R.random(24) * math.tau
    def __call__(s, p, f): return float(np.sin(s.k @ p * f + s.p).sum() / 24 ** 0.5)
def across(v, want):   # a card's normal: `want`, made square to its length
    n = want - v * want.dot(v); l = np.linalg.norm(n); return n / l if l > 0.12 else unit(np.cross(v, V(0.31, 0.2, 0.93)))
def fill(T, made, n, like, first=()):
    """n of the cards made, each next one where there's most room left (like: how much a place is worth); first: those there anyway"""
    C = np.array([m[0] + m[1] * m[3] * 0.6 for m in made]); near = np.full(len(C), 9.0); L = np.array([like(c) for c in C]); take = []
    for i in first: take.append(i); near = np.minimum(near, np.linalg.norm(C - C[i], axis=1))
    while len(take) < n: i = int((near * L).argmax()); take.append(i); near = np.minimum(near, np.linalg.norm(C - C[i], axis=1))
    for i in take: foot, v, nn, z, tile, mid, half, part, up, ao = made[i]; T.card(foot - v * 0.02, v * z, np.cross(v, nn) * z, tile, mid, half, part, up, ao, flip=T.R.random() < 0.5)
def far_(T, seed, bark, most, big, upright=1.4, grow=1.1):
    """the level seen from far off: bark(F) lays its few limbs; one big card, as upright as any of them, where a handful of small ones hang"""
    F = Plant(seed + 1); bark(F); m = (most - len(F.bark) // 3) // 2; C = np.array([(c[0][0] + c[2][0]) / 2 for c in T.cards]); D = np.array([c[5][0] - c[0][0] for c in T.cards]); E = np.array([c[1][0] - c[0][0] for c in T.cards]); who, mean = clusters(C, m)
    z = min(big, grow * math.sqrt(sum(np.linalg.norm(d) * np.linalg.norm(e) for d, e in zip(D, E)) / m)); flat = np.array([abs(unit(np.cross(d, e))[1]) for d, e in zip(D, E)])
    K = np.array([p[0] for c in T.cards for p in c]); top, low, round__ = K[:, 1].max(), K[:, 1].min(), np.hypot(K[:, 0], K[:, 2]).max()
    for j in range(m):
        i = np.flatnonzero(who == j); i = i if len(i) else np.array([int(np.argmin(np.linalg.norm(C - mean[j], axis=1)))]); b = i[np.argmin(np.linalg.norm(C[i] - mean[j], axis=1) + upright * flat[i])]; tile, mid, half, part, up, ao = T.how[b]; v, w = unit(D[b]), unit(E[b]); q = z * min(1.2, max(0.75, math.sqrt(len(i) * m / len(C)))); at = mean[j] + (mid - mean[j]) * 0.08
        for _ in range(12):   # (never outside the near level: it mustn't grow as it comes nearer or goes, nor hide more)
            E_ = np.array([at + v * q * a / 2 + w * q * b / 2 for a, b in ((-1, -1), (-1, 1), (1, 1), (1, -1), (0, 0))]); R_ = np.hypot(E_[:, 0], E_[:, 2]); k = int(R_.argmax()); over, under, wide = E_[:, 1].max() - top, low - E_[:, 1].min(), R_[k] - round__
            if max(over, under, wide) < 1e-3: break
            at = at - V(0, max(0, over) - max(0, under), 0) - V(E_[k, 0], 0, E_[k, 2]) / max(1e-6, R_[k]) * max(0, wide)
            if _ > 5: q *= 0.93
        F.card(at - v * q / 2, v * q, w * q, tile, mid, half, part, up, ao, flip=bool(j % 3 == 0))
    return F
def stubs(T, at, radius, n, y0, y1, part=0, l=(0.14, 0.55)):   # dead stubs, broken off short
    for i in range(n): y = lerp(y0, y1, (i + T.u(0.1, 0.9)) / n); a = T.u(0, 6.28); o = V(math.cos(a), T.u(0.0, 0.45), math.sin(a)); p = at(y) + o * radius(y) * 0.8; L = T.u(*l); q = p + o * L * T.u(0.45, 0.7); T.limb([p, q, q + unit(o + T.any() * 0.7) * L * 0.4], [T.u(0.02, 0.034), 0.016, 0.01], 3, part, v0=y / 2)

def beech(seed, top=14.7, rc=0.235, wide=3.2, fork=None, limbs=9, twigs=13, cards=258, low=5.4, high=7.4, lean=0.0, side=3, tiles=('beech1', 'beech2'), most=1400, far=150, gap=0.1):
    """a beech grown up among others: a tall bare trunk, a few thin boughs low down, limbs that arch out into flat fine sprays with the sky between them.
    fork: the height at which it parts into two; low, high: where the crown begins on its low and on its other side"""
    T = Plant(seed); u = T.u; H = Holes(seed); w0, w1 = u(0, 6.28), u(0, 6.28); aim = V(math.cos(w0), 0, math.sin(w0)); way0 = u(0, 6.28); lo = V(math.cos(way0), 0, math.sin(way0))
    at = lambda y: V(0.07 * (math.sin(y * 0.42 + w0) - math.sin(w0)), y, 0.07 * (math.sin(y * 0.37 + w1) - math.sin(w1))) + aim * (0.024 + lean) * max(0, y - 2.4) ** 1.3 * (1 if y < 9 else (9 / y) ** 0.6)
    radius = lambda y: rc * (1.03 - 0.036 * (y - 1.3)) * (1 if y < 7 else 1 - 0.115 * (y - 7)) * (1 + 0.62 * math.exp(-max(0, y + 0.02) / 0.26))
    ys = [y for y in (-0.3, 0.0, 0.22, 0.55, 1.3, 2.7, 4.6, 6.6, 8.6, 10.6, 12.7) if y < (fork or 99) - 0.9] + ([fork] if fork else [top]); cy = lerp(low, top + 1.4, 0.55); mid, half = at(cy) * V(0.6, 1, 0.6), V(wide, (top + 1.4 - low) / 2, wide)
    deep = lambda p: float(np.linalg.norm((p - mid) / half)); ao = lambda p: min(1.0, max(0.2, 0.24 + 0.76 * smooth(deep(p), 0.18, 0.95) + 0.12 * (p[1] - mid[1]) / half[1])); dim = lambda p: 1.0 if p[1] < low else min(1.0, max(0.35, lerp(1.0, ao(p), smooth(p[1], low, low + 3))))
    foot = lambda a, p: 1 + 0.17 * math.cos(5 * a + w1) * math.exp(-max(0, p[1]) / 0.3) + 0.02 * math.sin(3 * a + p[1])
    T.limb([at(y) for y in ys], [max(0.018, radius(y)) for y in ys], 10, turns=round_(rc), ao=dim, wob=foot, turn=-w1 / 5); lead = []
    if fork:
        o = unit(np.cross(aim, V(0, 1, 0)) + aim * 0.3); p = at(fork)
        for s, l, k in ((1, 1.0, 0.8), (-1, 0.82, 0.66)): h_ = (top - fork) * l; Q = bend([at(fork - 0.55), p + o * s * 0.22 + V(0, 0.45, 0), p + o * s * 0.95 + aim * 0.2 * s + V(0, h_ * 0.52, 0), p + o * s * 1.2 + V(0, h_, 0)], 4); q = radius(fork) * k; T.limb(Q, [q, q * 0.86, q * 0.6, q * 0.34, 0.016], 7, v0=(fork - 0.25) / 2, ao=dim); lead.append((Q, [q, q * 0.86, q * 0.6, q * 0.34, 0.016]))
    else: Y = np.linspace(low - 0.6, top, 9); lead.append(([at(y) for y in Y], [max(0.018, radius(y)) for y in Y]))
    W, main = [], []
    for i in range(limbs):
        Q0, R0 = lead[i % len(lead)]; a = i * 2.39996 + u(-0.4, 0.4) + w0; o = V(math.cos(a), 0, math.sin(a)); t = (i + u(0.1, 0.9)) / limbs; y0 = lerp(high, low, smooth(float(o @ lo), -0.2, 0.9)); y = lerp(y0, top - 1.9, t ** 0.95); k = min(range(len(Q0)), key=lambda j: abs(Q0[j][1] - y)); f = (y - Q0[0][1]) / (Q0[-1][1] - Q0[0][1]); p, _ = way_(Q0, f); r = float(np.interp(max(0, min(1, f)) * (len(R0) - 1), range(len(R0)), R0)) * lerp(0.52, 0.66, t)
        rise = lerp(3.0, 1.7, t) * u(0.55, 1.2); reach = wide * math.sqrt(max(0.1, 1 - ((y + rise - mid[1]) / (half[1] + 0.6)) ** 2)) * u(0.68, 1.06); sd = np.cross(o, V(0, 1, 0)) * u(-0.55, 0.55); Q = bend([p, p + o * reach * 0.3 + V(0, rise * 0.42, 0), p + o * reach * 0.66 + sd + V(0, rise * 0.8, 0), p + o * reach + sd * 1.6 + V(0, rise, 0)], 4); T.limb(Q, [r, r * 0.72, r * 0.46, r * 0.26, 0.007], 3, v0=(y + 0.3) / 2, ao=dim, turn=u(0, 2)); W.append((Q, 0.36)); main.append((Q, r))
    for Q0, _ in lead: e, d = Q0[-1], unit(Q0[-1] - Q0[-2]); W.append(([Q0[-2], e, e + d * 0.6 + V(u(-0.2, 0.2), 0.2, u(-0.2, 0.2))], 0.1))
    for i in range(twigs):   # a limb's own boughs
        Q, r = main[i % limbs]; k = 1 + (i // limbs + i) % 3; p = Q[k]; d = unit(Q[k + 1] - Q[k]); s = 1 if (i // limbs + i) % 2 else -1; l = u(0.9, 2.0) * (1.1 - 0.1 * k); sd = unit(np.cross(d, V(0, 1, 0))) * s; e = p + unit(d * 0.75 + sd * u(0.75, 1.0) + V(0, u(-0.1, 0.3), 0)) * l; B = bend([p, p + (e - p) * 0.5 + V(0, 0.13, 0), e], 2); T.limb(B, [r * lerp(0.42, 0.2, k / 3), r * 0.15, 0.005], 3, v0=p[1] / 2, ao=dim); W.append((B, 0.25))
    made, first = [], []
    def spray(foot, d, out, j, t, z, level=0.32):
        sd = unit(np.cross(d, V(0, 1, 0)) + V(1e-4, 0, 0)) * (1 if j % 2 else -1); v = unit(d * lerp(0.35, 1.0, t) + sd * lerp(1.0, 0.4, t) * u(0.5, 1.3) + out * 0.3 + V(0, u(-0.55, level), 0) + T.any() * 0.45); nn = across(v, V(0, 1, 0) + T.any() * u(0.25, 1.3) if T.R.random() < 0.74 else T.any() + out * 0.4)
        for _ in range(8):   # (kept inside the crown's outline, which bulges and draws in)
            c = foot + v * z; q = (c - mid) / (half - 0.12)
            if np.linalg.norm(q) < (0.92 + 0.17 * H(unit(q), 1.9)) * u(0.94, 1.03) or z < 0.8: break
            v = unit(v - out * 0.24 + V(0, 0.02, 0)); z *= 0.95
        made.append((foot, v, across(v, nn), z, T.R.choice(tiles), mid, half, 1, 0.35, ao))
    for i in range(side):   # the thin boughs under the crown, few sprays on them
        y = lerp(3.9, 5.7, (i + u(0.2, 0.8)) / side) - (0.0 if low > 5 else 0.3); a = way0 + (i - (side - 1) / 2) * 2.2 + u(-0.4, 0.4); o = V(math.cos(a), 0, math.sin(a)); p = at(y) + o * radius(y) * 0.6; l = u(1.25, 2.1); sd = np.cross(o, V(0, 1, 0)) * u(-0.4, 0.4); Q = bend([p, p + o * l * 0.5 + V(0, u(0.2, 0.45), 0), p + o * l + sd + V(0, u(0.15, 0.6), 0)], 3); T.limb(Q, [u(0.026, 0.034), 0.02, 0.012, 0.005], 3, v0=y / 2)
        for j, t in enumerate((0.5, 0.72, 0.9, 1.0)[u(0, 1) < 0.4:]): q, d = way_(Q, t); first.append(len(made)); sd = unit(np.cross(d, V(0, 1, 0))) * (1 if j % 2 else -1); v = unit(d + sd * (0.75 if t < 1 else 0.1) + V(0, u(-0.25, 0.1), 0)); made.append((q, v, across(v, V(0, 1, 0) + T.any() * 0.4), u(0.8, 1.1), T.R.choice(tiles), q - V(0, 0.7, 0), half, 1, 0.35, lambda p: 0.85))
    L = np.array([long_(Q) * (1 - f) for Q, f in W])
    for (Q, f), m in zip(W, np.ceil(L / L.sum() * cards * 10).astype(int)):   # many more sprays than there's room for, but none where a gap is
        for j in range(m): t = f + (1 - f) * T.R.random() ** 0.8 * 0.999; p, d = way_(Q, t); spray(p, d, unit((p - mid) * V(1, 0.55, 1) + V(1e-3, 0, 0)), j, t, u(1.0, 1.36))
    keep = [i for i in range(len(made)) if i in set(first) or H(made[i][0] + made[i][1] * made[i][3] * 0.6, 1.25) > -1.15 + gap * 4]; made = [made[i] for i in keep]; first = [keep.index(i) for i in first]
    fill(T, made, cards, lambda c: (0.55 + 0.55 * min(1.0, deep(c))) * u(0.55, 1.4), first); left = most - len(T.bark) // 3 - 2 * len(T.cards); assert left >= 0, left
    stubs(T, at, radius, min(5, left // 12), 2.3, 6.2)
    def bark(F):
        y_ = (-0.3, 0.5, 6.6, fork or top); F.limb([at(y) for y in y_], [radius(-0.0), radius(0.5), radius(6.6), radius(fork) if fork else 0.03], 4, turns=round_(rc), ao=dim)
        for Q, r in [(q, r_[0]) for q, r_ in lead] * bool(fork) + main[:3 if fork else 4]: F.limb([Q[0], Q[3]], [r, r * 0.25], 3, v0=Q[0][1] / 2, ao=dim)
    return [T, far_(T, seed, bark, far, 2.3)]

def spruce(seed, H=17.0, rc=0.215, crown=4.6, wide=2.0, step=0.62, tiles=('spruce1', 'spruce2', 'spruce3'), thin=0.0, most=1400, far=150):
    """a slender spruce among others: dead twigs up to where the light begins, over that boughs in whorls that hang, turned up at their ends, curtains of twigs under them"""
    T = Plant(seed); u = T.u; N = Holes(seed); w0, w1 = u(0, 6.28), u(0, 6.28); at = lambda y: V(0.05 * (math.sin(y * 0.4 + w0) - math.sin(w0)), y, 0.05 * (math.sin(y * 0.33 + w1) - math.sin(w1))) + V(math.cos(w0), 0, math.sin(w0)) * 0.012 * max(0, y - 2)
    radius = lambda y: max(0.012, rc * (1 - (max(0, y) - 1.3) / (H - 1.2)) ** 0.88 if y > 1.3 else rc * (1 + 0.02 * (1.3 - max(0, y)))) * (1 + 0.5 * math.exp(-max(0, y + 0.02) / 0.22)); shape = lambda y: wide * min(1.0, 0.62 + 0.38 * smooth(y, crown, crown + 2.2)) * max(0.0, 1 - max(0, y - crown - 1.6) / (H - crown - 1.2)) ** 0.8 + 0.12
    ao = lambda p: (lambda c: min(1.0, max(0.2, 0.22 + 0.78 * smooth(math.hypot(p[0] - c[0], p[2] - c[2]) / (shape(p[1]) + 0.1), 0.12, 0.95))))(at(p[1])); dim = lambda p: lerp(1.0, 0.45, smooth(p[1], crown, crown + 1.5))
    ys = (-0.3, 0.0, 0.2, 0.5, 1.4, 3.2, 5.4, 7.8, 10.4, 13.2, H - 0.9); T.limb([at(y) for y in ys], [radius(y) for y in ys], 9, turns=round_(rc), ao=dim, wob=lambda a, p: 1 + 0.12 * math.cos(5 * a + w1) * math.exp(-max(0, p[1]) / 0.26), turn=-w1 / 5); made, boughs, first = [], [], []
    lit = lambda p: at(p[1] - 0.5) + V(0, -0.45, 0)
    y = crown; i = 0
    while y < H - 0.75:
        f = (y - crown) / (H - crown); n = T.R.choice((4, 5)) if f < 0.8 else 4; a0 = u(0, 6.28)
        for k in range(n):
            a = a0 + (k + u(-0.22, 0.22)) / n * math.tau; o = V(math.cos(a), 0, math.sin(a)); yy = y + u(-0.17, 0.17); L = shape(yy) * u(0.68, 1.08) * (1 + 0.16 * N(o * 2 + V(0, yy * 0.6, 0), 1.2))
            if T.R.random() < thin and f < 0.75: continue
            slope = lerp(-0.42, 0.62, f ** 1.25) + u(-0.12, 0.12); p = at(yy) + o * radius(yy) * 0.5; Q = [p, p + o * L * 0.5 + V(0, slope * L * 0.5 - 0.02, 0), p + o * L + V(0, slope * L * 0.86 + 0.07 * L, 0)]; boughs.append((Q, L, f, o)); i += 1
        y += step * lerp(1.0, 0.55, f) * u(0.85, 1.15)
    boughs.sort(key=lambda b: -b[1])
    for Q, L, f, o in boughs[:13]: r = 0.012 + 0.011 * L; T.limb(Q, [r, r * 0.6, 0.004], 3, v0=Q[0][1] / 2, ao=dim)
    for i in range(9):   # dead twigs under the crown: some are only wood on a card
        yy = lerp(1.7, crown + 0.5, (i + u(0.1, 0.9)) / 9); a = i * 2.4 + u(-0.5, 0.5); o = V(math.cos(a), u(-0.35, 0.02), math.sin(a)); z = u(0.55, 1.1); T.card(at(yy) + unit(o) * radius(yy) * 0.8, unit(o) * z, np.cross(unit(o), across(unit(o), T.any())) * z, 'dead1', at(yy), V(1, 1, 1), 1, 0.35, lambda p: 0.9)
    stubs(T, at, radius, 7, 1.5, crown + 0.3, l=(0.2, 0.75))
    def put(p, v, nn, z): made.append((p, v, across(v, nn), z, T.R.choice(tiles), lit(p), V(1, 1, 1), 2, 0.5, ao))
    for Q, L, f, o in boughs:
        s = np.cross(o, V(0, 1, 0)); z = min(1.5, max(0.5, L * 0.88)); q, d = way_(Q, max(0.0, 1 - z / L * 0.86)); first.append(len(made)); put(q, unit(Q[2] - q + V(0, 0.02, 0)), V(0, 1, 0) + s * u(-0.35, 0.35) + o * 0.1, z)   # the bough itself, from above
        for j in range(4 if L > 1.2 else 3 if L > 0.65 else 2):   # what hangs from it
            q, d = way_(Q, lerp(0.1, 0.78, (j + u(0.1, 0.9)) / 3)); e = 1 if j % 2 else -1; v = unit(d * 0.55 + V(0, -lerp(0.95, 0.35, f), 0) + s * e * u(0.15, 0.5)); put(q, v, s * e + V(0, 0.35, 0) + T.any() * 0.3, min(1.15, max(0.45, L * u(0.56, 0.72))))
        if L > 0.9: q, d = way_(Q, u(0.3, 0.55)); e = T.R.choice((-1, 1)); put(q, unit(d * 0.6 + s * e * 0.8 + V(0, -0.12, 0)), V(0, 1, 0) + T.any() * 0.3, L * u(0.5, 0.65))
    for i in range(54):   # twigs close by the trunk, across it: it's only seen in places
        yy = lerp(crown + 0.5, H - 1.7, (i + u(0.1, 0.9)) / 54); f = (yy - crown) / (H - crown); a = i * 2.39996 + u(-0.3, 0.3); o = V(math.cos(a), 0, math.sin(a)); s = np.cross(o, V(0, 1, 0)) * (1 if i % 2 else -1); z = lerp(0.85, 0.5, f) * u(0.85, 1.15); v = unit(s * u(0.6, 1.0) + o * 0.45 + V(0, -u(0.5, 1.0), 0)); first.append(len(made)); put(at(yy) + o * (radius(yy) + 0.12) - s * z * 0.3, v, o + V(0, 0.4, 0) + T.any() * 0.25, z)
    e = at(H - 1.3)
    for k in range(3): a = k * 2.09 + w1; v, o = unit(V(math.cos(a) * 0.05, 1, math.sin(a) * 0.05)), V(math.cos(a), 0, math.sin(a)); T.card(e, v * 1.25, np.cross(v, across(v, o)) * 0.5, 'spruce1', lit(e), V(1, 1, 1), 2, 0.5, lambda p: 1.0)
    n = min((most - len(T.bark) // 3) // 2 - len(T.cards), len(made)); fill(T, made, n, lambda c: u(0.8, 1.2), first[:n])
    return [T, far_(T, seed, lambda F: F.limb([at(y_) for y_ in (-0.3, 0.5, 6.0, H - 1.5)], [radius(0.0), radius(0.5), radius(6.0), 0.03], 4, turns=round_(rc), ao=dim), far, 2.1, 0.9)]

def birch(seed, H=13.7, rc=0.15, wide=2.0, limbs=15, cards=330, most=1400, far=150, tile='birch1'):
    """a slender birch: thin limbs that go up steeply and hang over, their last twigs straight down"""
    T = Plant(seed); u = T.u; N = Holes(seed); w0, w1 = u(0, 6.28), u(0, 6.28); at = lambda y: V(0.08 * (math.sin(y * 0.55 + w0) - math.sin(w0)), y, 0.08 * (math.sin(y * 0.47 + w1) - math.sin(w1))) + V(math.cos(w1), 0, math.sin(w1)) * 0.02 * max(0, y - 2) ** 1.2
    radius = lambda y: max(0.012, rc * (1.0 - 0.07 * (y - 1.3))) * (1 + 0.55 * math.exp(-max(0, y + 0.02) / 0.2)); top = H - 0.7; mid, half = at(9.4) * V(0.8, 1, 0.8), V(wide, 4.7, wide); deep = lambda p: float(np.linalg.norm((p - mid) / half)); ao = lambda p: min(1.0, max(0.2, 0.3 + 0.72 * smooth(deep(p), 0.15, 0.9))); dim = lambda p: lerp(1.0, max(0.45, ao(p)), smooth(p[1], 5, 8))
    ys = (-0.3, 0.0, 0.18, 0.5, 1.4, 2.8, 4.4, 6.0, 7.6, 9.4, 11.4, top); T.limb([at(y) for y in ys], [radius(y) for y in ys], 8, 3, turns=round_(rc), ao=dim, wob=lambda a, p: 1 + 0.12 * math.cos(4 * a + w1) * math.exp(-max(0, p[1]) / 0.24)); W, made, main = [], [], []
    for i in range(limbs):
        t = (i + u(0.1, 0.9)) / limbs; y = lerp(5.6, top - 0.9, t); a = i * 2.39996 + u(-0.4, 0.4); o = V(math.cos(a), 0, math.sin(a)); p = at(y); rise = lerp(2.5, 1.3, t) * u(0.8, 1.15); reach = wide * lerp(0.98, 0.5, t ** 1.4) * u(0.62, 1.05); sd = np.cross(o, V(0, 1, 0)) * u(-0.4, 0.4); Q = bend([p, p + o * reach * 0.38 + V(0, rise * 0.62, 0), p + o * reach * 0.78 + sd * 0.7 + V(0, rise, 0), p + o * reach * 1.08 + sd + V(0, rise * 0.72, 0)], 4); r = radius(y) * lerp(0.42, 0.6, t); T.limb(Q, [r, r * 0.7, r * 0.42, r * 0.22, 0.004], 3, 3, v0=y / 2, ao=dim); W.append((Q, 0.3)); main.append((Q, r))
    W.append(([at(top - 1.6), at(top), at(top) + V(u(-0.2, 0.2), 0.5, u(-0.2, 0.2))], 0.0)); L = np.array([long_(Q) for Q, _ in W])
    for (Q, f), m in zip(W, np.ceil(L / L.sum() * cards * 9).astype(int)):
        for j in range(m):
            t = f + (1 - f) * T.R.random() ** 0.75 * 0.999; p, d = way_(Q, t); out = unit((p - mid) * V(1, 0.1, 1) + V(1e-3, 0, 0)); hang = u(0.35, 1.25) if p[1] < H - 2 else u(-0.6, 0.5); v = unit(d * 0.45 * V(1, 0.3, 1) + out * u(0.1, 0.65) + V(0, -hang, 0) + T.any() * 0.42); z = u(0.8, 1.2); n = across(v, out * u(0.4, 1.0) + T.any())
            if N(p + v * z * 0.6, 1.5) > -0.95 and deep(p + v * z) < 1.05 + 0.15 * N(p, 1.7): made.append((p, v, n, z, tile, mid, half, 1, 0.35, ao))
    fill(T, made, cards, lambda c: u(0.6, 1.35)); left = most - len(T.bark) // 3 - 2 * len(T.cards); assert left >= 0, left; stubs(T, at, radius, min(4, left // 12), 2.2, 5.0, 3, (0.1, 0.35))
    def bark(F):
        F.limb([at(y) for y in (-0.3, 0.5, 6.0, top)], [radius(0.0), radius(0.5), radius(6.0), 0.02], 4, 3, turns=1, ao=dim)
        for Q, r in main[1:8:2]: F.limb([Q[0], Q[2]], [r, r * 0.3], 3, 3, v0=Q[0][1] / 2, ao=dim)
    return [T, far_(T, seed, bark, far, 1.9, 0.6)]

def dead(seed, H=11.0, rc=0.215, most=1400, far=150):
    """a tree dead for years: its top broken off, bare crooked limbs, the finest twigs still on some of them"""
    T = Plant(seed); u = T.u; w0, w1 = u(0, 6.28), u(0, 6.28); at = lambda y: V(0.09 * (math.sin(y * 0.6 + w0) - math.sin(w0)), y, 0.09 * (math.sin(y * 0.5 + w1) - math.sin(w1))) + V(math.cos(w1), 0, math.sin(w1)) * 0.02 * max(0, y - 2) ** 1.2; radius = lambda y: rc * (1.03 - 0.045 * (y - 1.3)) * (1 + 0.6 * math.exp(-max(0, y + 0.02) / 0.26)); one = lambda p: 1.0
    ys = (-0.3, 0.0, 0.22, 0.55, 1.4, 2.8, 4.4, 6.0, 7.6, 9.2, 10.2, H - 0.45); R_ = random.Random(seed); tears = [R_.uniform(0, 0.45) ** 1.4 * 1.5 for _ in range(10)]; T.limb([at(y) for y in ys], [radius(y) * (0.8 if y > 10.5 else 1) for y in ys], 10, turns=round_(rc), ao=one, wob=lambda a, p: 1 + 0.17 * math.cos(5 * a + w1) * math.exp(-max(0, p[1]) / 0.3) + 0.03 * math.sin(3 * a + p[1] * 2), turn=-w1 / 5, torn=lambda j: tears[j]); ends, main = [], []
    def crook(p, d, l, r, n, k, deep, up):
        P = [p]; q = d
        for i in range(n): q = unit(q + T.any() * 0.42 + V(0, up, 0)); P.append(P[-1] + q * l / n * u(0.8, 1.2))
        short = T.R.random() < 0.3; T.limb(P, [r * lerp(1, 0.42 if short else 0.16, i / n) for i in range(n + 1)], k, v0=p[1] / 2, ao=one)
        if not deep or not short: ends.append((P, r))
        for i in range(3 if deep == 2 else int(deep and T.R.random() < 0.5)):
            t = u(0.3, 0.85); a, e = way_(P, t); o = T.any(); o = unit(o - e * o.dot(e)); crook(a, unit(e * 0.7 + o * 0.9), l * u(0.35, 0.6), r * lerp(1, 0.3, t) * 0.62, 3 if deep == 2 else 2, 3, deep - 1, up)
        return P, r
    for i in range(8): y = lerp(3.9, 10.0, (i + u(0.1, 0.9)) / 8); a = i * 2.39996 + u(-0.5, 0.5); o = V(math.cos(a), u(0.25, 0.9), math.sin(a)); main.append(crook(at(y) + unit(o) * radius(y) * 0.4, unit(o), lerp(2.6, 1.4, i / 8) * u(0.55, 1.15), radius(y) * u(0.32, 0.5), 5, 4, 2, 0.04))
    n = min((most - len(T.bark) // 3) // 2, 70); assert n > 20, n; mid = at(7.5)
    for j in range(n): P, r = ends[j % len(ends)]; t = u(0.45, 1.0); p, d = way_(P, t); v = unit(d + T.any() * 0.75); z = u(0.45, 0.95); T.card(p, v * z, np.cross(v, across(v, T.any())) * z, T.R.choice(('bare1', 'dead1')), mid, V(2.4, 3.6, 2.4), 1, 0.35, one, flip=T.R.random() < 0.5)
    def bark(F):
        F.limb([at(y) for y in (-0.3, 0.5, 5.0, H - 0.2)], [radius(0.0), radius(0.5), radius(5), radius(10.4) * 0.6], 5, turns=round_(rc), ao=one)
        for P, r in main: F.limb([P[0], P[2], P[4]], [r, r * 0.6, r * 0.2], 3, v0=P[0][1] / 2, ao=one)
    return [T, far_(T, seed, bark, far, 1.3, 0.3)]

def sapling(seed, H, cards, wide, most=220, far=40):
    """a young beech in the shade of the others: a thin bent stem, level sprays with much air between them"""
    T = Plant(seed); u = T.u; w0 = u(0, 6.28); at = lambda y: V(math.cos(w0), 0, math.sin(w0)) * (0.05 * max(0, y) ** 1.35 * (1 - 0.12 * y)) + V(0.03 * math.sin(y * 2.2), y, 0.03 * math.sin(y * 1.7 + 1)); mid = at(H * 0.62); half = V(wide, H * 0.45, wide); ao = lambda p: min(1.0, 0.55 + 0.45 * smooth(float(np.linalg.norm((p - mid) / half)), 0.1, 0.9))
    ys = (-0.3, 0.1, H * 0.33, H * 0.66, H - 0.35); T.limb([at(y) for y in ys], [0.03 * H / 3.4 * k for k in (1.35, 1.1, 0.8, 0.5, 0.16)], 4); made = []; k = (most - len(T.bark) // 3 - 2 * cards) // 6
    for i in range(k):
        y = lerp(H * 0.24, H * 0.86, (i + u(0.2, 0.8)) / k); a = i * 2.39996 + w0; o = V(math.cos(a), u(0.25, 0.6), math.sin(a)); l = wide * lerp(1.0, 0.45, i / k) * u(0.62, 1.0); p = at(y); e = p + unit(o) * l; T.limb([p, e], [0.011 * H / 3.4, 0.003], 3, v0=y / 2)
        for t in (0.35, 0.55, 0.75, 0.95) * 6: q = lerp(p, e, t + u(-0.1, 0.05)); sd = np.cross(unit(o), V(0, 1, 0)) * T.R.choice((-1, 1)); v = unit(unit(o) * lerp(0.4, 1, t) + sd * lerp(1, 0.2, t) * u(0.3, 1.2) + V(0, u(-0.35, 0.15), 0) + T.any() * 0.25); made.append((q, v, across(v, V(0, 1, 0) + T.any() * 0.6), u(0.5, 0.78) * min(1, H / 3.2), T.R.choice(('sapling1', 'sapling2')), mid, half, 1, 0.35, ao))
    for j in range(5): v = unit(V(0, 1, 0) + T.any() * 0.5); made.append((at(H - 0.6), v, across(v, T.any()), 0.62, 'sapling1', mid, half, 1, 0.35, ao))
    fill(T, made, cards, lambda c: u(0.8, 1.2)); return [T, far_(T, seed, lambda F: F.limb([at(-0.3), at(H * 0.8)], [0.035, 0.008], 3), far, 1.25, 0.4)]

def bush(seed, H=1.5, wide=1.0, stems=5, most=260, far=44, tiles=('bush1', 'bush2')):
    """hazel or elder: many stems from the ground, leaves from top to bottom, no way to see through its middle"""
    T = Plant(seed); u = T.u; N = Holes(seed); mid, half = V(0, 0.62, 0), V(wide, H - 0.62, wide); ao = lambda p: min(1.0, max(0.2, 0.22 + 0.8 * smooth(float(np.linalg.norm((p - mid) / half)), 0.2, 0.95) + 0.1 * (p[1] - 0.6))); W, made = [], []
    for i in range(stems + 4):
        a = i / stems * math.tau + u(-0.4, 0.4) if i < stems else u(0, 6.28); o = V(math.cos(a), 0, math.sin(a)); l = u(0.45, 0.72) if i < stems else u(0.0, 0.5); p = o * u(0.03, 0.14); Q = [p + V(0, -0.15, 0), p + o * l * 0.45 + V(0, H * 0.42, 0), p + o * l + V(0, H * lerp(0.62, 0.86, 1 - l) * u(0.9, 1.05), 0)]; W.append(Q)
        if i < stems: T.limb(Q, [0.017, 0.011, 0.004], 3, ao=lambda p: 0.6)
    for j in range(2600):
        Q = W[j % len(W)]; t = u(0.12, 1.0); p, d = way_(Q, t); a = u(0, 6.28); o = V(math.cos(a), 0, math.sin(a)); out = unit((p - mid) * V(1, 0.6, 1) + o * 0.35); v = unit(d * 0.3 + out * u(0.5, 1.2) + V(0, u(-0.55, 0.6), 0) + T.any() * 0.4); z = u(0.66, 0.92); c = p + v * z; q = (c - mid) / half
        if np.linalg.norm(q) < 0.88 + 0.13 * N(unit(q), 2.0) and c[1] > 0.04: made.append((p, v, across(v, out * u(0.5, 1.4) + T.any()), z, T.R.choice(tiles), mid, half, 1, 0.35, ao))
    fill(T, made, (most - len(T.bark) // 3) // 2, lambda c: u(0.8, 1.2)); return [T, far_(T, seed, lambda F: None, far, 1.3, 0.8, 1.25)]

def bramble(seed, H=0.45, wide=0.75, most=160, far=30, tiles=('bramble1', 'bramble2')):
    """a low thicket: shoots that arch up and over and down again, crossing each other"""
    out = []
    for lod, budget in enumerate((most, far)):
        T = Plant(seed); u = T.u; mid = V(0, -0.25, 0); ao = lambda p: min(1.0, 0.3 + 0.7 * smooth(p[1] / H + 0.35 * math.hypot(p[0], p[2]) / wide, 0.1, 0.9)); seg = 2 if lod == 0 else 1; n = budget // 2 // seg
        for i in range(n):
            a = i * 2.39996 + u(-0.4, 0.4); o = V(math.cos(a), 0, math.sin(a)); back = i % 5 < 2; b = a + (math.pi if back else 0.0) + u(-1.1, 1.1); d = V(math.cos(b), 0, math.sin(b)); r = wide * (u(0.55, 1.0) if back else 0.5 * math.sqrt((i + 0.5) / n) * u(0.3, 1.0)); foot = o * r * 0.7 + V(0, -0.03, 0); L = min(0.95, (wide * 0.95 + r * 0.7) if back else (wide * 0.95 - r * 0.7)) * u(0.8, 1.0); h = H * u(0.62, 0.98) * (1 - (0.1 if back else 0.35) * r / wide); s = np.cross(d, V(0, 1, 0)); roll = u(-0.55, 0.55); tile = tiles[i % 2]; fl = T.R.random() < 0.5; w = L * 0.85 if lod == 0 else 0.75; f = lambda t: foot + d * L * t + V(0, h * (1 - (2.05 * t - 1) ** 2) if seg > 1 else h * t * 1.02, 0); r_, c_ = next((r, row.index(tile)) for r, row in enumerate(TILES) if tile in row); S_ = [f(k / seg) for k in range(seg + 1)]
            def corner(k, x):
                t = unit(S_[min(seg, k + 1)] - S_[max(0, k - 1)]); up = unit(np.cross(s, t)); up = up if up[1] > 0 else -up; q = S_[k] + (s * math.cos(roll) + up * math.sin(roll)) * x * w / 2; q = V(q[0], max(0.0, min(H * 1.02, q[1])), q[2]); U = (x + 1) / 2; U = 1 - U if fl else U; return (q, unit(unit(q - mid) + up * 0.6), (c_ + U) / 4, (r_ + k / seg) / 4, 1, ao(q))
            for k in range(seg): a_, b_, c, e = corner(k, -1), corner(k, 1), corner(k + 1, 1), corner(k + 1, -1); T.cards.append([a_, b_, c, a_, c, e])
        out.append(T)
    return out

def fern(seed, fronds=10, high=0.5, wide=0.55, cuts=4, steep=1.0, tiles=('fern1', 'fern2'), size=(0.27, 0.66)):
    """a male fern: a shuttlecock of fronds, the inner ones steep, all arching over at their tips"""
    out = []
    for lod, (m, n, halves) in enumerate(((fronds, cuts, 2), (7, 2, 1))):
        T = Plant(seed); u = T.u; mid = V(0, -0.12, 0); turn = u(0, 6.28)
        for i in range(m):
            inner = i % 3 == 2; a = turn + i / m * math.tau + u(-0.2, 0.2); o = V(math.cos(a), 0, math.sin(a)); sd = V(-o[2], 0, o[0]); e0, e1 = (1.5, -0.1 + u(-0.2, 0.2)) if inner else (1.36 * steep + u(-0.1, 0.08), -0.75 + u(-0.2, 0.15)); L = 1.0; N = 24; p = V(0, 0, 0); W = [p]
            for k in range(N): e = lerp(e0, e1, ((k + 0.5) / N) ** 1.15); p = p + (o * math.cos(e) + V(0, math.sin(e), 0)) * L / N; W.append(p)
            W = np.array(W); r, y = np.linalg.norm(W[-1] * V(1, 0, 1)), W[:, 1].max(); k = min(high / y, wide / r) * (u(0.86, 0.98) if inner else u(0.92, 0.99)); W *= k; L = k; W = W + o * 0.02 + V(0, -0.02, 0) + sd * (np.linspace(0, 1, N + 1) ** 2)[:, None] * u(-0.07, 0.07); hw = size[0] / 2 * L / size[1]; tile = tiles[(i + lod) % 2]; fl = T.R.random() < 0.5
            f = lambda t: (lambda x: lerp(W[int(x)], W[int(x) + 1], x - int(x)))(min(N - 1e-6, t * N)); S = [f(j / n) for j in range(n + 1)]; ups = []
            for j in range(n + 1): d = unit(S[min(n, j + 1)] - S[max(0, j - 1)]); ups.append(unit(np.cross(d, sd) if np.cross(d, sd)[1] > 0 else -np.cross(d, sd)))
            ao = lambda p: min(1.0, 0.25 + 0.85 * smooth(float(np.linalg.norm(p * V(1, 0.5, 1))), 0.03, 0.42)); r_, c_ = next((r, row.index(tile)) for r, row in enumerate(TILES) if tile in row)
            def corner(j, x):   # x -1..1 across; the leaflets stand up a little from the rib, less toward the tip
                q = S[j] + sd * x * hw * 0.97 + ups[j] * abs(x) * hw * lerp(0.42, 0.12, j / n) * (halves - 1); U = (x + 1) / 2; U = 1 - U if fl else U; return (q, unit(unit(q - mid) + ups[j] * 0.6), (c_ + U) / 4, (r_ + j / n) / 4, 2, ao(q))
            for j in range(n):
                for x0, x1 in ((-1, 0), (0, 1)) if halves == 2 else ((-1, 1),): a_, b_, c, d = corner(j, x0), corner(j, x1), corner(j + 1, x1), corner(j + 1, x0); T.cards.append([a_, b_, c, a_, c, d])
        out.append(T)
    return out
MAKE = {'beech_a': lambda: beech(5), 'beech_b': lambda: beech(27, top=14.0, rc=0.22, wide=3.15, fork=7.6, limbs=10, twigs=11, cards=250, low=6.6, high=8.6, lean=0.006, side=2, gap=0.12), 'spruce_a': lambda: spruce(4), 'spruce_b': lambda: spruce(19, H=16.4, rc=0.205, crown=5.4, wide=2.35, step=0.66, thin=0.08, tiles=('spruce3', 'spruce2', 'spruce1', 'spruce3')),
    'birch_a': lambda: birch(6), 'sapling_a': lambda: sapling(3, 3.7, 66, 1.0), 'sapling_b': lambda: sapling(11, 2.7, 58, 0.85), 'dead_a': lambda: dead(8), 'fern_a': lambda: fern(3), 'fern_b': lambda: fern(14, 13, 0.44, 0.56, 3, 0.8), 'bramble_a': lambda: bramble(5), 'bush_a': lambda: bush(2), 'bush_b': lambda: bush(9, 1.4, 1.05, 6)}

def main():
    out = sys.argv[1]; os.makedirs(out, exist_ok=True); names = sys.argv[2].split(',') if len(sys.argv) > 2 else list(MAKE); blob, man, at = [], {}, 0
    for n in names:
        lv = []
        both = MAKE[n]()
        for q, T in enumerate(both):
            a = T.rows(); assert at % 60 == 0 and len(a) % 6 == 0 and np.isfinite(a).all(); assert np.abs(np.linalg.norm(a[:, 3:6], axis=1) - 1).max() < 1e-3; lv.append(dict(offset=at, vertices=len(a))); blob.append(a); at += a.size
            if q == 0: r0 = a
            k = a[:len(T.bark)].reshape(-1, 3, 10); f = np.cross(k[:, 1, :3] - k[:, 0, :3], k[:, 2, :3] - k[:, 0, :3]); assert ((f * k[:, :, 3:6].mean(1)).sum(1) > 0).all(), 'bark facing inward'
            card = a[len(T.bark):]; uv = card[:, 6:8]; print(f'{n} level {q}: {len(a) // 3} triangles ({len(T.bark) // 3} bark, {len(T.cards)} cards), height {a[:, 1].max():.2f}, radius {np.linalg.norm(a[:, (0, 2)], axis=1).max():.2f}, card uv {uv.min(0).round(3).tolist()}..{uv.max(0).round(3).tolist()}, ao {card[:, 9].min():.2f}..{card[:, 9].max():.2f}', flush=True)
        man[n] = dict(levels=lv, height=round(float(r0[:, 1].max()), 3), radius=round(float(np.linalg.norm(r0[:, (0, 2)], axis=1).max()), 3))
        if n[:5] in ('beech', 'spruc', 'birch', 'dead_'):   # the trunk against its collider: 0.12 m off the axis up to 2.5, 0.45 up to 8
            b = r0[:both[0].trunk]; say = []
            for y in (0.0, 0.3, 1.3, 2.5, 5.0, 8.0):
                k = b.reshape(-1, 3, 10)[:, :, :3]; e = np.concatenate([np.stack([k[:, i], k[:, (i + 1) % 3]], 1) for i in range(3)]); e = e[(e[:, 0, 1] - y) * (e[:, 1, 1] - y) < 0]; t = (y - e[:, 0, 1]) / (e[:, 1, 1] - e[:, 0, 1]); p = e[:, 0] + (e[:, 1] - e[:, 0]) * t[:, None]; p = p[np.hypot(p[:, 0], p[:, 2]) < 0.75]
                if not len(p): say.append(f"y {y}: forked"); continue
                c = (p.min(0) + p.max(0)) / 2; say.append(f'y {y}: off {math.hypot(c[0], c[2]):.2f} r {np.median(np.hypot(p[:, 0] - c[0], p[:, 2] - c[2])):.3f}')
            print('   trunk ' + ', '.join(say), flush=True)
    np.concatenate(blob).astype('<f4').tofile(os.path.join(out, 'wood_foliage.bin')); json.dump(man, open(os.path.join(out, 'wood_foliage.json'), 'w'), indent=1); print(f'{at * 4 / 1e6:.2f} MB')
if __name__ == '__main__': main()
