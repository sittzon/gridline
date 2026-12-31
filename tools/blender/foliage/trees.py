"""The wood's trees and plants in the foliage's own vertices (renderer.js foliageGeometry): <blender's python> trees.py <out dir> [beech_a,fern_a]
wood_foliage.bin: little-endian Float32, ten a vertex - position 3, normal 3, uv 2, part, ao - plain triangles, y up, metres, the trunk's foot at
the origin; wood_foliage.json: {name: {levels: [{offset (floats), vertices}, ...], height, radius}}. Part 0 bark, 1 a card of leaves, 2 of needles or
fronds, 3 birch bark. The bark first, then the cards, six vertices each; everything in sixes, so gl_VertexID / 6 is a card of its own (TREE_VS fades by it).
Bark uv: u whole turns round the limb (one for each metre of the trunk's girth), v metres along / 2. Cards: their tile's place in wood_leaves.png."""
import sys, os, math, json, random
import numpy as np
TILES = (('beech1', 'beech2', 'bush1', 'birch1'), ('spruce1', 'spruce2', 'spruce3', 'dead1'), ('fern1', 'fern2', 'bramble1', 'bramble2'), ('sapling1', 'sapling2', 'bush2', 'bare1'))   # (leaves.py's)
V = lambda *a: np.array(a, float)
def unit(v): return v / max(1e-9, float(np.linalg.norm(v)))
def lerp(a, b, t): return a + (b - a) * t
def smooth(x, a, b): t = min(1.0, max(0.0, (x - a) / (b - a))); return t * t * (3 - 2 * t)

class Plant:
    def __init__(s, seed): s.bark, s.cards, s.R = [], [], random.Random(seed)
    def u(s, a, b): return s.R.uniform(a, b)
    def any(s): a, z = s.u(0, math.tau), s.u(-1, 1); r = math.sqrt(1 - z * z); return V(math.cos(a) * r, z, math.sin(a) * r)
    def limb(s, P, rad, k, part=0, turns=1, v0=0.0, ao=lambda p: 1.0, wob=None, turn=0.0):
        """a tapering limb through the points P, k sides, its bark running on along it; wob(angle, point): its radius' share there"""
        P = [np.asarray(p, float) for p in P]; n = len(P); T = [unit(P[min(i + 1, n - 1)] - P[max(i - 1, 0)]) for i in range(n)]; x = unit(np.cross(T[0], V(0, 0, 1) if abs(T[0][2]) < 0.9 else V(1, 0, 0))); rows, l = [], 0.0
        for i in range(n):
            x = unit(x - T[i] * x.dot(T[i])); y = np.cross(T[i], x); l += np.linalg.norm(P[i] - P[i - 1]) if i else 0.0; row = []
            slope = (rad[min(i + 1, n - 1)] - rad[max(i - 1, 0)]) / max(1e-6, np.linalg.norm(P[min(i + 1, n - 1)] - P[max(i - 1, 0)]))
            for j in range(k + 1):
                a = turn + (j % k) / k * math.tau; d = x * math.cos(a) + y * math.sin(a); g = wob(a, P[i]) if wob else 1.0; m = d
                if wob: e = 0.05; m = unit(d - np.cross(T[i], d) * ((wob(a + e, P[i]) - wob(a - e, P[i])) / (2 * e) / g))
                row.append((P[i] + d * rad[i] * g, unit(m - T[i] * slope), j / k * turns, v0 + l / 2, part, ao(P[i])))
            rows.append(row)
        for a, b in zip(rows, rows[1:]):
            for j in range(k): s.bark += [a[j], a[j + 1], b[j + 1], a[j], b[j + 1], b[j]]   # (its outside anticlockwise)
        return l
    def card(s, foot, v, u, tile, mid, squash, part=1, up=0.35, ao=None, box=(0, 0, 1, 1), flip=False):
        """a card from its foot along v (its length) and u (its width): the tile's part `box`; its normals point away from the crown's middle"""
        r, c = next((r, row.index(tile)) for r, row in enumerate(TILES) if tile in row); q = []
        for a, b in ((0, 0), (1, 0), (1, 1), (0, 0), (1, 1), (0, 1)):
            p = foot + u * (a - 0.5) + v * b; U, W = lerp(box[0], box[2], 1 - a if flip else a), lerp(box[1], box[3], b); d = p - mid; q.append((p, unit(d + V(0, up, 0)), (c + U) / 4, (r + W) / 4, part, ao(p) if ao else 0.0))
        s.cards.append(q)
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

def beech(seed, H=16.0, bare=6.4, wide=3.2, rc=0.235, tiles=('beech1', 'beech2'), limbs=10, twigs=16, budget=1400, far=150):
    """a beech grown up among others: a tall bare trunk, steep limbs that arch out into flat fine sprays"""
    T = Plant(seed); u = T.u; w0, w1 = u(0, 6.28), u(0, 6.28); at = lambda y: V(0.09 * math.sin(y * 0.42 + w0) - 0.09 * math.sin(w0), y, 0.09 * math.sin(y * 0.37 + w1) - 0.09 * math.sin(w1)) * V(1, 1, 1) + V(math.cos(w0), 0, math.sin(w0)) * 0.026 * max(0, y - 2) ** 1.35 * (1 if y < 9 else (9 / y) ** 0.6)
    ys = [-0.3, 0.0, 0.22, 0.55, 1.3, 2.7, 4.6, 6.6, 8.6, 10.6, 12.7, 14.7]; radius = lambda y: rc * (1.03 - 0.036 * (y - 1.3)) * (1 if y < 7 else 1 - 0.115 * (y - 7)) * (1 + 0.62 * math.exp(-max(0, y + 0.02) / 0.26))
    mid, half = at(11.0) * V(0.6, 0, 0.6) + V(0, 11.0, 0), V(wide, 4.85, wide); deep = lambda p: float(np.linalg.norm((p - mid) / half)); ao = lambda p: min(1.0, max(0.2, 0.2 + 0.8 * smooth(deep(p), 0.22, 0.98) + 0.12 * (p[1] - mid[1]) / half[1])); dim = lambda p: 1.0 if p[1] < 5.5 else min(1.0, max(0.35, lerp(1.0, ao(p), smooth(p[1], 5.5, 8.5))))
    P = [at(y) for y in ys]; T.limb(P, [max(0.018, radius(y)) for y in ys], 10, turns=max(1, round(math.tau * rc)), ao=dim, wob=lambda a, p: 1 + 0.17 * math.cos(5 * a + w1) * math.exp(-max(0, p[1]) / 0.3) + 0.02 * math.sin(3 * a + p[1]), turn=-w1 / 5)
    W, main = [], []   # the ways sprays grow on: (points, from where, how strong); the limbs for the far level
    for i in range(limbs):
        t = (i + u(0.1, 0.9)) / limbs; y = lerp(bare, 12.9, t ** 0.92); a = i * 2.39996 + u(-0.35, 0.35) + w0; o = V(math.cos(a), 0, math.sin(a)); p = at(y); top = y + lerp(3.3, 1.9, t) * u(0.85, 1.1); reach = wide * math.sqrt(max(0.08, 1 - ((top - mid[1]) / (half[1] + 0.5)) ** 2)) * u(0.62, 0.84); side = np.cross(o, V(0, 1, 0)) * u(-0.5, 0.5)
        Q = bend([p, p + o * reach * 0.3 + V(0, (top - y) * 0.42, 0), p + o * reach * 0.66 + side + V(0, (top - y) * 0.8, 0), p + o * reach + side * 1.6 + V(0, top - y, 0)], 4); r = radius(y) * lerp(0.5, 0.62, t); T.limb(Q, [r, r * 0.72, r * 0.46, r * 0.26, 0.007], 3, v0=(y + 0.3) / 2, ao=dim, turn=u(0, 2)); W.append((Q, 0.3, 1.25)); main.append((Q, r))
    lead = [at(y) for y in (12.4, 13.6, 14.7)] + [at(14.7) + V(u(-0.2, 0.2), 0.75, u(-0.2, 0.2))]; W.append((bend(lead, 4), 0.0, 1.5))
    for i in range(twigs):   # a limb's own boughs
        Q, r = main[i % limbs]; k = 1 + (i // limbs + i) % 3; p = Q[k]; d = unit(Q[k + 1] - Q[k]); s = 1 if (i // limbs + i) % 2 else -1; l = u(1.1, 1.9) * (1.1 - 0.1 * k); sd = unit(np.cross(d, V(0, 1, 0))) * s; e = p + unit(d * 0.75 + sd * u(0.75, 1.0) + V(0, u(-0.05, 0.3), 0)) * l; B = bend([p, p + (e - p) * 0.5 + V(0, 0.13, 0), e], 2); T.limb(B, [r * lerp(0.42, 0.2, k / 3), r * 0.15, 0.005], 3, v0=p[1] / 2, ao=dim); W.append((B, 0.2, 0.85))
    for i in range(5):   # dead stubs on the bare trunk
        y = 2.5 + i * 0.78 + u(-0.25, 0.25); a = u(0, 6.28); o = V(math.cos(a), u(0.05, 0.4), math.sin(a)); p = at(y) + o * radius(y) * 0.8; l = u(0.14, 0.55); q = p + o * l * u(0.45, 0.7); T.limb([p, q, q + unit(o + T.any() * 0.7) * l * 0.4], [u(0.024, 0.036), 0.017, 0.011], 3, v0=y / 2)
    n = (budget - len(T.bark) // 3) // 2; L = np.array([k * sum(np.linalg.norm(b - a) for a, b in zip(Q, Q[1:])) * (1 - f) for Q, f, k in W]); made = []
    for (Q, f, _), m in zip(W, np.ceil(L / L.sum() * n * 9).astype(int)):   # many more sprays than there's room for ...
        for j in range(m):
            t = f + (1 - f) * T.R.random() ** 0.8 * 0.999; x = t * (len(Q) - 1); k = int(x); foot = lerp(Q[k], Q[k + 1], x - k); d = unit(Q[k + 1] - Q[k]); out = unit((foot - mid) * V(1, 0.55, 1) + V(1e-3, 0, 0)); sd = unit(np.cross(d, V(0, 1, 0)) + V(1e-4, 0, 0)) * (1 if j % 2 else -1)
            v = unit(d * lerp(0.35, 1.0, t) + sd * lerp(1.0, 0.4, t) * u(0.5, 1.3) + out * 0.3 + V(0, u(-0.55, 0.3), 0) + T.any() * 0.5); nn = V(0, 1, 0) + T.any() * u(0.25, 1.35) if T.R.random() < 0.72 else T.any() + out * 0.4; nn = nn - v * nn.dot(v); nn = unit(nn) if np.linalg.norm(nn) > 0.12 else unit(np.cross(v, V(0.3, 0.2, 0.9))); z = u(1.0, 1.36)
            for _ in range(8):   # (kept inside the crown's outline, but for its ragged edge)
                if np.linalg.norm((foot + v * z - mid) / (half - 0.12)) < u(0.9, 1.0): break
                v = unit(v - out * 0.24 + V(0, 0.02, 0)); z *= 0.95
            made.append((foot, v, unit(nn - v * nn.dot(v)), z))
    C = np.array([f + v * z * 0.6 for f, v, _, z in made]); like = np.array([(0.55 + 0.6 * min(1.0, deep(c))) * u(0.72, 1.3) for c in C]); near = np.full(len(C), 9.0)   # ... of which each next one goes where there's most room left, sooner at the edge than deep inside
    for _ in range(n): i = int((near * like).argmax()); near = np.minimum(near, np.linalg.norm(C - C[i], axis=1)); foot, v, nn, z = made[i]; T.card(foot - v * 0.02, v * z, np.cross(v, nn) * z, T.R.choice(tiles), mid, half, ao=ao, flip=T.R.random() < 0.5)
    # far off: a trunk of four sides on the same line, a few limbs, and one big card where a handful of small ones hang (turned as the most upright of them: it's seen from the side)
    F = Plant(seed + 1); fy = (-0.3, 0.5, 6.6, 14.7); F.limb([at(y) for y in fy], [radius(-0.0), radius(0.5), radius(6.6), 0.03], 4, turns=max(1, round(math.tau * rc)), ao=dim)
    for Q, r in main[:4]: F.limb([Q[0], Q[3]], [r, r * 0.25], 3, v0=Q[0][1] / 2, ao=dim)
    m = (far - len(F.bark) // 3) // 2; C = np.array([(c[0][0] + c[2][0]) / 2 for c in T.cards]); D = np.array([c[5][0] - c[0][0] for c in T.cards]); E = np.array([c[1][0] - c[0][0] for c in T.cards]); who, mean = clusters(C, m)
    for j in range(m):
        i = np.flatnonzero(who == j); side = np.array([abs(unit(np.cross(D[k], E[k]))[1]) for k in i]); b = i[np.argmin(np.linalg.norm(C[i] - mean[j], axis=1) + 1.4 * side)]; z = 1.95 * min(1.2, max(0.8, math.sqrt(len(i) * m / len(C)))); v = unit(D[b]); w = unit(E[b]); c_ = mean[j] + (mid - mean[j]) * 0.12; F.card(c_ - v * z / 2, v * z, w * z, tiles[j % len(tiles)], mid, half, ao=ao, flip=bool(j % 3 == 0))
    return [T, F]

def fern(seed, fronds=10, high=0.5, wide=0.55, tiles=('fern1', 'fern2'), size=(0.27, 0.66)):
    """a male fern: a shuttlecock of fronds, the inner ones steep, all arching over at their tips"""
    out = []
    for lod, (m, n, halves) in enumerate(((fronds, 4, 2), (7, 2, 1))):
        T = Plant(seed); u = T.u; mid = V(0, -0.12, 0); turn = u(0, 6.28)
        for i in range(m):
            inner = i % 3 == 2; a = turn + i / m * math.tau + u(-0.2, 0.2); o = V(math.cos(a), 0, math.sin(a)); sd = V(-o[2], 0, o[0]); e0, e1 = (1.5, -0.1 + u(-0.2, 0.2)) if inner else (1.36 + u(-0.1, 0.08), -0.75 + u(-0.2, 0.15)); L = 1.0; N = 24; p = V(0, 0, 0); W = [p]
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
MAKE = {'beech_a': lambda: beech(5), 'fern_a': lambda: fern(3)}

def main():
    out = sys.argv[1]; os.makedirs(out, exist_ok=True); names = sys.argv[2].split(',') if len(sys.argv) > 2 else list(MAKE); blob, man, at = [], {}, 0
    for n in names:
        lv = []
        for q, T in enumerate(MAKE[n]()):
            a = T.rows(); assert at % 60 == 0 and len(a) % 6 == 0 and np.isfinite(a).all(); assert np.abs(np.linalg.norm(a[:, 3:6], axis=1) - 1).max() < 1e-3; lv.append(dict(offset=at, vertices=len(a))); blob.append(a); at += a.size
            if q == 0: r0 = a
            k = a[:len(T.bark)].reshape(-1, 3, 10); f = np.cross(k[:, 1, :3] - k[:, 0, :3], k[:, 2, :3] - k[:, 0, :3]); assert ((f * k[:, :, 3:6].mean(1)).sum(1) > 0).all(), 'bark facing inward'
            card = a[len(T.bark):]; uv = card[:, 6:8]; print(f'{n} level {q}: {len(a) // 3} triangles ({len(T.bark) // 3} bark, {len(T.cards)} cards), height {a[:, 1].max():.2f}, radius {np.linalg.norm(a[:, (0, 2)], axis=1).max():.2f}, card uv {uv.min(0).round(3).tolist()}..{uv.max(0).round(3).tolist()}, ao {card[:, 9].min():.2f}..{card[:, 9].max():.2f}', flush=True)
        man[n] = dict(levels=lv, height=round(float(r0[:, 1].max()), 3), radius=round(float(np.linalg.norm(r0[:, (0, 2)], axis=1).max()), 3))
        if n[:4] in ('beec', 'spru', 'birc', 'dead'):   # the trunk against its collider
            b = r0[(r0[:, 8] % 3 == 0)]; P = MAKE[n]()[0].bark; k = 60; rings = [np.array([v[0] for v in P[i * k:(i + 1) * k]]) for i in range(11)]; lo = [np.unique(np.round(r[[j for j in range(k) if j % 6 in (0, 1, 3)]], 5), axis=0) for r in rings]; print('   trunk: ' + ', '.join(f'y {r[:, 1].mean():.1f} off {np.hypot(*r[:, (0, 2)].mean(0)):.2f} r {np.linalg.norm(r - r.mean(0), axis=1).mean():.3f}' for r in lo), flush=True)
    np.concatenate(blob).astype('<f4').tofile(os.path.join(out, 'wood_foliage.bin')); json.dump(man, open(os.path.join(out, 'wood_foliage.json'), 'w'), indent=1); print(f'{at * 4 / 1e6:.2f} MB')
if __name__ == '__main__': main()
