"""What the aircraft are made of, over kit.py: a skin (stations of rounded sections, anything laid on it by height or by how
far round), its panels with real seams and rivets, straps that follow a surface, wings and blades, lettering bent onto a
skin. In the game's coordinates, as the kit."""
import bpy, bmesh, math
import numpy as np
from kit import *
import kit

def pchip(X, Y):
    """a curve through the points that never overshoots them"""
    X, Y = np.asarray(X, float), np.asarray(Y, float); h = np.diff(X); d = np.diff(Y) / h; m = np.zeros(len(X))
    for i in range(1, len(X) - 1):
        if d[i - 1] * d[i] > 0: a, b = 2 * h[i] + h[i - 1], h[i] + 2 * h[i - 1]; m[i] = (a + b) / (a / d[i - 1] + b / d[i])
    m[0], m[-1] = d[0], d[-1]
    def f(x):
        k = int(np.clip(np.searchsorted(X, x) - 1, 0, len(h) - 1)); t = (x - X[k]) / h[k]; t = min(1.0, max(0.0, t)); a, b = t * t * (3 - 2 * t), t * t * (t - 1)
        return Y[k] * (1 - a) + Y[k + 1] * a + h[k] * (m[k] * t * (1 - t) ** 2 + m[k + 1] * b)
    return f

QUART = (np.linspace(0, 1, 26) ** 2.1) * math.pi / 4
TS = np.concatenate([QUART, math.pi / 2 - QUART[-2::-1]]); TS = np.concatenate([TS, math.pi - TS[-2::-1]])   # (close together where a boxy section turns)
class Skin:
    """a body of rounded sections across z: stations (z, half width, half height, height of its middle, squareness).
    A place on it is (s, z): s 0 along the top, 1 (or -1) along the bottom, positive to the right, even by length"""
    def __init__(s, st, x0=0.0): s.st = st; s.x0 = x0; Z = [q[0] for q in st]; s.f = [pchip(Z, [q[k] for q in st]) for k in (1, 2, 3, 4)]; s.z0, s.z1 = Z[0], Z[-1]; s._c = {}
    def at(s, z): return [f(z) for f in s.f]
    def sec(s, z):
        k = round(z, 5)
        if k not in s._c:
            a, b, y, n = s.at(z); si, co = np.sin(TS), np.cos(TS); x = a * np.abs(si) ** (2 / n); v = y + b * np.sign(co) * np.abs(co) ** (2 / n); x[0] = x[-1] = 0
            l = np.concatenate([[0], np.cumsum(np.hypot(np.diff(x), np.diff(v)))]); s._c[k] = (x, v, l / l[-1], l[-1])
        return s._c[k]
    def round(s, z): return s.sec(z)[3]   # metres from the top to the bottom, round one side
    def _p(s, u, z):
        z = min(s.z1, max(s.z0, z)); x, y, l, _ = s.sec(z); a = abs(u); a = a if a <= 1 else 2 - a; q = np.interp(a, l, x); q = q if (0 <= u <= 1 or u < -1) else -q; return Vector((s.x0 + q, float(np.interp(a, l, y)), z))
    def n(s, u, z):
        e = 0.004; h = 0.004 / s.round(min(s.z1, max(s.z0, z))) * 2; a = s._p(u + h, z) - s._p(u - h, z); b = s._p(u, min(s.z1, z + e)) - s._p(u, max(s.z0, z - e)); n = a.cross(b)
        if n.length < 1e-12: return Vector((0, 0, -1 if z < (s.z0 + s.z1) / 2 else 1))
        n.normalize(); c = Vector((s.x0, s.at(z)[2], z)); return n if n.dot(s._p(u, z) - c) > 0 else -n
    def __call__(s, u, z, out=0.0): p = s._p(u, z); return p + s.n(u, z) * out if out else p
    def by(s, y, z):   # how far round the height y is
        x, v, l, _ = s.sec(min(s.z1, max(s.z0, z))); return float(np.interp(-y, -v, l))
    def edge(s, v): return v if callable(v) else (lambda z: s.by(v[1], z)) if isinstance(v, tuple) else (lambda z: v)   # a panel's edge: how far round, or ('y', a height), or a function of z
    def patch(s, mat, z0, z1, a, b, out=0.0, gap=0.0022, depth=0.006, lip=0.0025, step=0.05, r=0.0, sgn=1):
        """a panel from z0 to z1 and from a round to b, its edges rolled down depth, its corners rounded by r"""
        a, b = s.edge(a), s.edge(b); z0, z1 = z0 + gap, z1 - gap; L = z1 - z0; n = max(2, math.ceil(L / step)); inner = [z0 + lip + (L - 2 * lip) * i / n for i in range(n + 1)]
        if r: inner = sorted({round(q, 6) for q in inner if z0 + r < q < z1 - r} | {round(z0 + lip + (r - lip) * (1 - math.cos(i / 7 * math.pi / 2)), 6) for i in range(8)} | {round(z1 - lip - (r - lip) * (1 - math.cos(i / 7 * math.pi / 2)), 6) for i in range(8)})
        zs = [z0, z0] + inner + [z1, z1]; hz = [-depth, -lip * 0.8] + [0.0] * len(inner) + [-lip * 0.8, -depth]
        w = max(abs(b(z) - a(z)) * s.round(z) for z in (z0, (z0 + z1) / 2, z1)); m = max(2, math.ceil(w / step)); hs = [-depth, -lip * 0.8] + [0.0] * (m + 1) + [-lip * 0.8, -depth]; v = []
        for z, h in zip(zs, hz):
            P = s.round(z); e = min(z - z0, z1 - z); c = r - math.sqrt(max(0.0, r * r - (r - e) ** 2)) if r and e < r else 0.0; u0, u1 = a(z) + (gap + c) / P, b(z) - (gap + c) / P; l = lip / P
            us = [u0, u0] + [u0 + l + (u1 - u0 - 2 * l) * j / m for j in range(m + 1)] + [u1, u1]; v += [s(sgn * u, z, out + min(h, k))[:] for u, k in zip(us, hs)]
        k = len(hs); f = [(i * k + j, i * k + j + 1, (i + 1) * k + j + 1, (i + 1) * k + j) for i in range(len(zs) - 1) for j in range(k - 1)]
        i, j = len(zs) // 2, k // 2; A, B, C = (Vector(v[q]) for q in (i * k + j, i * k + j + 1, (i + 1) * k + j)); zm = zs[i]; um = sgn * (a(zm) + b(zm)) / 2
        put(mat, v, [q[::-1] for q in f] if (B - A).cross(C - A).dot(s.n(um, zm)) < 0 else f)
    def shell(s, mat, out=0.0, step=0.05, m=72, z0=None, z1=None):
        """the whole of it, closed at both ends"""
        z0, z1 = s.z0 if z0 is None else z0, s.z1 if z1 is None else z1; n = max(3, math.ceil((z1 - z0) / step)); zs = [z0 + (z1 - z0) * i / n for i in range(n + 1)]; v = [s(-1 + 2 * j / m, z, out)[:] for z in zs for j in range(m)]
        f = [(i * m + j, (i + 1) * m + j, (i + 1) * m + (j + 1) % m, i * m + (j + 1) % m) for i in range(n) for j in range(m)] + [tuple(range(m)), tuple(range(n * m, n * m + m))]
        bm = bmesh.new(); vs = [bm.verts.new(p) for p in v]; [bm.faces.new([vs[i] for i in q]) for q in f]; bmesh.ops.recalc_face_normals(bm, faces=bm.faces); put_bm(mat, bm)
    def low(s, mat, zs, us, whole=False, marks=(), ends=(1, 1)):
        """a level's skin on one grid, its right half (or all round), its ends closed (ends: ahead, behind). The cells that a mark (z0, z1, y0, y1)
        touches - lettering - have a place of their own on the sheet, left and right"""
        us = list(us); us = [-u for u in us[:0:-1]] + us[:-1] if whole else us; m, e = len(us), len(zs) - 1; v, rows, plain, own_ = [], [], [], []
        for i, z in enumerate(zs):
            if i in (0, e) and s.at(z)[0] < 0.03: rows.append([len(v)] * m); v.append((s.x0, float(s.at(z)[2]), z)); continue
            rows.append(list(range(len(v), len(v) + m))); v += [s(u, z)[:] for u in us]
        def add(q, n, to):
            q = list(dict.fromkeys(q))
            if len(q) > 2: a, b, c = (Vector(v[k]) for k in q[:3]); to.append(tuple(q) if (b - a).cross(c - b).dot(n) > 0 else tuple(q[::-1]))
        for i in range(e):
            for j in range(m if whole else m - 1):
                k = (j + 1) % m; q = [rows[i][j], rows[i][k], rows[i + 1][k], rows[i + 1][j]]; y = [v[a][1] for a in q]; c = sum((Vector(v[a]) for a in q), Vector()) / 4
                on = any(zs[i] < b and zs[i + 1] > a and min(y) < d and max(y) > c_ for a, b, c_, d in marks); add(q, c - Vector((s.x0, s.at((zs[i] + zs[i + 1]) / 2)[2], c.z)), own_ if on else plain)
        for i, w in ((0, -1), (e, 1)):
            if rows[i][0] == rows[i][-1] or not ends[i > 0]: continue
            v.append((s.x0, float(s.at(zs[i])[2]), zs[i])); [add([len(v) - 1, rows[i][j], rows[i][(j + 1) % m]], Vector((0, 0, w)), plain) for j in range(m if whole else m - 1)]
        for f, ctx in ((plain, None), (own_, own())):
            if not f: continue
            at_ = {a: k for k, a in enumerate(dict.fromkeys(a for q in f for a in q))}; g = [tuple(at_[a] for a in q) for q in f]; p = [v[a] for a in at_]
            if ctx:
                with ctx: put(mat, p, g)
            else: put(mat, p, g)
    def line(s, z0, z1, a, b, pitch=0.04):
        """places evenly along a line on the skin from (a, z0) to (b, z1)"""
        a, b = s.edge(a), s.edge(b); P = [((1 - t) * a(z0 + (z1 - z0) * t) + t * b(z0 + (z1 - z0) * t), z0 + (z1 - z0) * t) for t in np.linspace(0, 1, 13)]; Q = [s(*p) for p in P]; L = np.concatenate([[0], np.cumsum([(q - p).length for p, q in zip(Q, Q[1:])])]); n = max(1, round(L[-1] / pitch))
        return [(float(np.interp(l, L, [p[0] for p in P])), float(np.interp(l, L, [p[1] for p in P]))) for l in np.linspace(0, L[-1], n + 1)]
    def rivets(s, z0, z1, a, b, inset=0.015, pitch=0.042, r=0.0052, sides='tbfr', mat='paint', make=None, out=0.0):
        """a row inside each edge of a panel (t, b: along its upper and lower, f, r: down its front and rear)"""
        make = make or rivet; a, b = s.edge(a), s.edge(b); A = lambda z: a(z) + inset / s.round(z); B = lambda z: b(z) - inset / s.round(z); z0, z1 = z0 + inset, z1 - inset; W = []
        if 't' in sides: W += s.line(z0, z1, A, A, pitch)
        if 'b' in sides: W += s.line(z0, z1, B, B, pitch)
        for k, z in (('f', z0), ('r', z1)):
            if k in sides: W += s.line(z, z, A(z), B(z), pitch)[1:-1]
        for u, z in W: make(s(u, z, out), s.n(u, z), r, mat)
    def way(s, z0, z1, a, b, r=0.0, k=6, step=0.05, out=0.0, inset=0.0):
        """round a panel's outline: (places, normals), closed, its corners rounded by r"""
        a, b = s.edge(a), s.edge(b); P = []
        z0, z1 = z0 + inset, z1 - inset; ys = lambda z: (a(z) * s.round(z) + inset, b(z) * s.round(z) - inset); r = max(r - inset, 0.004)
        for zc, up, q in ((z1 - r, 0, 0), (z1 - r, 1, 1), (z0 + r, 1, 2), (z0 + r, 0, 3)):
            for i in range(k + 1):
                t = (q + i / k) * math.pi / 2 - math.pi / 2; P.append((up, r + math.sin(t) * r if not up else math.sin(t) * r - r, zc + math.cos(t) * r))
        out_ = []
        for (k0, o0, za), (k1, o1, zb) in zip(P, P[1:] + P[:1]):   # (along an edge: its own way, by the offset from it)
            u0, u1 = ys(za)[k0] + o0, ys(zb)[k1] + o1; n = max(1, math.ceil(math.hypot(u1 - u0, zb - za) / step))
            for i in range(n): f = i / n; z = za + (zb - za) * f; out_.append((ys(z)[k0] + o0 + (o1 - o0) * f if k0 == k1 else u0 + (u1 - u0) * f, z))
        out_ = [(u / s.round(z), z) for u, z in out_]; return [s(u, z, out) for u, z in out_], [s.n(u, z) for u, z in out_]

def strap(mat, P, N, sec, closed=False, caps=True):
    """a section [(across, off), ...] carried along P on a surface whose normals are N"""
    P = [Vector(p) for p in P]; n = len(P); v, m = [], len(sec)
    if kit.Q is not None: sec = [(min(p[0] for p in sec), min(p[1] for p in sec)), (max(p[0] for p in sec), min(p[1] for p in sec)), (max(p[0] for p in sec), max(p[1] for p in sec)), (min(p[0] for p in sec), max(p[1] for p in sec))]; m = 4
    for i, p in enumerate(P):
        a, b = P[i - 1] if closed or i else p, P[(i + 1) % n] if closed or i < n - 1 else p; d0, d1 = (p - a), (b - p); t = ((d0.normalized() if d0.length > 1e-9 else Vector()) + (d1.normalized() if d1.length > 1e-9 else Vector())).normalized(); k = Vector(N[i]).normalized(); x = k.cross(t).normalized(); k = t.cross(x)
        c = max(0.5, x.cross(k).dot((d1 if d1.length > 1e-9 else d0).normalized())); v += [(p + x * (u / c) + k * h)[:] for u, h in sec]
    f = [(i * m + j, i * m + (j + 1) % m, ((i + 1) % n) * m + (j + 1) % m, ((i + 1) % n) * m + j) for i in range(n if closed else n - 1) for j in range(m)]
    if caps and not closed: f += [tuple(range(m))[::-1], tuple(range((n - 1) * m, n * m))]
    bm = bmesh.new(); vs = [bm.verts.new(p) for p in v]; [bm.faces.new([vs[i] for i in q]) for q in f]; bmesh.ops.recalc_face_normals(bm, faces=bm.faces); put_bm(mat, bm)
def slab(w, h, b=0.002, base=-0.004):   # a strap's section: w across, h proud, its edges rounded
    w /= 2; return [(-w, base), (w, base), (w, h - b), (w - b * 0.3, h - b * 0.3), (w - b, h), (b - w, h), (b * 0.3 - w, h - b * 0.3), (-w, h - b)]
def bead(r, n=9): return [(math.cos(math.pi * i / (n - 1)) * r, math.sin(math.pi * i / (n - 1)) * r) for i in range(n)] + [(-r, -r * 0.5), (r, -r * 0.5)]

def ribbon(mat, P, N, w, h, base=-0.012):
    """a frame's bar on a level: its top, and on the full one its sides, along P over a surface with the normals N"""
    def keep(a, b):
        d = P[b] - P[a]; L = d.length; k, m = 0, -1.0
        for i in range(a + 1, b): o = P[i] - P[a]; e = (o - d * (o.dot(d) / (L * L))).length if L > 1e-9 else o.length; k, m = (i, e) if e > m else (k, m)
        return [a] if m <= TOL[kit.Q] else keep(a, k) + keep(k, b)
    I = keep(0, len(P) - 1) + [len(P) - 1]; P, N = [P[i] for i in I], [N[i] for i in I]; sec = [(w / 2, base), (w / 2, h), (-w / 2, h), (-w / 2, base)] if kit.Q == 0 else [(w / 2, h), (-w / 2, h)]; m, n, v = len(sec), len(P), []
    for i, p in enumerate(P):
        d0, d1 = (p - P[i - 1]).normalized() if i else Vector(), (P[i + 1] - p).normalized() if i < n - 1 else Vector(); t = (d0 + d1).normalized(); x = N[i].cross(t).normalized(); k = t.cross(x); c = max(0.5, t.dot(d1 if i < n - 1 else d0)); v += [(p + x * (a / c) + k * b)[:] for a, b in sec]
    put(mat, v, [(i * m + j, i * m + j + 1, (i + 1) * m + j + 1, (i + 1) * m + j) for i in range(n - 1) for j in range(m - 1)])
def pipe(mat, P, r, t, n):
    """a level's open-ended pipe: its outside, its lip, a length of its bore and what closes that"""
    P = [Vector(p) for p in P]; F = frames(P); rows = [(p, f, r) for p, f in zip(P, F)] + [(P[-1], F[-1], r - t), (P[-2].lerp(P[-1], 0.3), F[-2], r - t)]; bm = bmesh.new()
    R_ = [[bm.verts.new(p + x * math.cos(j / n * math.tau) * q + y * math.sin(j / n * math.tau) * q) for j in range(n)] for p, (x, y), q in rows]
    for a, b in zip(R_, R_[1:]): [bm.faces.new((a[j], a[(j + 1) % n], b[(j + 1) % n], b[j])) for j in range(n)]
    bm.faces.new(R_[0]); bm.faces.new(R_[-1]); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); put_bm(mat, bm)
def rod(mat, a, b, r, n=3): a, b = Vector(a), Vector(b); kit.lathe_as(mat, [(0, 0), (r, 0), (r, (b - a).length), (0, (b - a).length)], along(a, b - a), n)   # something thin a level keeps

def duct(mat, pts, r, t, bend=0.2, n=40, inner=None, k=10):
    """a pipe with its bore: r outside, t thick, both ends open"""
    P = resample(fillet(pts, bend, 12), 0.02) if hi() else fillet(pts, bend, 3); F = frames(P); m = n if hi() else sides(r, n); v = []
    rows = [(p, x, y, r) for p, (x, y) in zip(P, F)] + [(p, x, y, r - t) for p, (x, y) in reversed(list(zip(P, F)))]
    for p, x, y, q in rows: v += [(p + x * math.cos(j / m * math.tau) * q + y * math.sin(j / m * math.tau) * q)[:] for j in range(m)]
    c = len(rows); f = [(i * m + j, i * m + (j + 1) % m, ((i + 1) % c) * m + (j + 1) % m, ((i + 1) % c) * m + j) for i in range(c) for j in range(m)]
    bm = bmesh.new(); vs = [bm.verts.new(p) for p in v]; [bm.faces.new([vs[i] for i in q]) for q in f]; bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.faces.ensure_lookup_table()
    if inner:
        g = len(P); half = [(list(f_), i // m >= g) for i, f_ in enumerate(f)]; keep = [tuple(v_.index for v_ in fa.verts) for fa in bm.faces] if not bm.verts.index_update() else []
        put(mat, v, [q for q, (_, i_) in zip(keep, half) if not i_]); put(inner, v, [q for q, (_, i_) in zip(keep, half) if i_]); bm.free(); return
    put_bm(mat, bm)

def foil(mat, S, up, u0=0.0, u1=1.0, grow=0.0, m=34, caps=True, c0=0.0, c1=1.0, lv=(10, 6, 4)):
    """a wing or a blade: S [(leading edge, trailing edge, thickness), ...] along it, up its thickness' way; from u0 to
    u1 of its length, grown by grow, between c0 and c1 of its chord (lv: the levels' points round it)"""
    up = Vector(up).normalized(); S = [(Vector(a), Vector(b), t) for a, b, t in S]; L = [0.0]
    for p, q in zip(S, S[1:]): L.append(L[-1] + ((p[0] + p[1]) / 2 - (q[0] + q[1]) / 2).length)
    L = [l / L[-1] for l in L]; US = [u0] + [l for l in L if u0 + 1e-6 < l < u1 - 1e-6] + [u1]; th = lambda c: 5 * (0.2969 * math.sqrt(max(c, 0)) - 0.126 * c - 0.3516 * c * c + 0.2843 * c ** 3 - 0.1015 * c ** 4)
    m = m if hi() else lv[kit.Q]; C = [c0 + (c1 - c0) * (1 - math.cos(i / (m // 2) * math.pi)) / 2 for i in range(m // 2 + 1)]; v = []
    if hi(): US = [q for a, b in zip(US, US[1:]) for q in np.linspace(a, b, 6)[:-1]] + [US[-1]]
    whole = c0 == 0.0 and c1 == 1.0
    for u in US:
        k = max(0, min(len(S) - 2, int(np.searchsorted(L, u, 'right')) - 1)); t = (u - L[k]) / (L[k + 1] - L[k]); a, b, h = S[k][0].lerp(S[k + 1][0], t), S[k][1].lerp(S[k + 1][1], t), S[k][2] * (1 - t) + S[k + 1][2] * t; d = (b - a).normalized()
        row = [(c, 1) for c in C] + [(c, -1) for c in (C[-2:0:-1] if whole else C[::-1])]
        v += [(a.lerp(b, c) + up * w * (th(c) * h + (grow if 0 < c < 1 else 0)) + d * grow * (2 * c - 1))[:] for c, w in row]
    n = len(v) // len(US); f = [(i * n + j, i * n + (j + 1) % n, (i + 1) * n + (j + 1) % n, (i + 1) * n + j) for i in range(len(US) - 1) for j in range(n)]
    top = [bool(j < len(C) - 1) for i in range(len(US) - 1) for j in range(n)]
    if not hi() and whole:   # a twisted one's two faces cut into triangles the same way: cut each its own way, a thin blade's came through each other
        g, t_ = [], []
        for (a, b, c, d), u in zip(f, top): g += [(a, b, c), (a, c, d)] if u else [(a, b, d), (b, c, d)]; t_ += [u, u]
        f, top = (g, t_) if any(abs((Vector(v[b]) - Vector(v[a])).cross(Vector(v[d]) - Vector(v[a])).normalized().dot(Vector(v[c]) - Vector(v[a]))) > 0.003 for a, b, c, d in f) else (f, top)
    if caps: f += [tuple(range(n))[::-1], tuple(range((len(US) - 1) * n, len(US) * n))]
    bm = bmesh.new(); vs = [bm.verts.new(p) for p in v]; [bm.faces.new([vs[i] for i in q]) for q in f]; bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.faces.ensure_lookup_table()
    if sum(bm.faces[k].normal.dot(up) * bm.faces[k].calc_area() for k, u in enumerate(top) if u) < 0: bmesh.ops.reverse_faces(bm, faces=bm.faces[:])   # (its up side up: one open at its ends came out either way)
    put_bm(mat, bm)
def foil_at(S, up, u, c, w=1):
    """a place on a foil's face (w 1: the up side) and its normal"""
    up = Vector(up).normalized(); S = [(Vector(a), Vector(b), t) for a, b, t in S]; L = [0.0]
    for p, q in zip(S, S[1:]): L.append(L[-1] + ((p[0] + p[1]) / 2 - (q[0] + q[1]) / 2).length)
    th = lambda c: 5 * (0.2969 * math.sqrt(max(c, 0)) - 0.126 * c - 0.3516 * c * c + 0.2843 * c ** 3 - 0.1015 * c ** 4); u *= L[-1]; k = max(0, min(len(S) - 2, int(np.searchsorted(L, u, 'right')) - 1)); t = (u - L[k]) / (L[k + 1] - L[k]); a, b, h = S[k][0].lerp(S[k + 1][0], t), S[k][1].lerp(S[k + 1][1], t), S[k][2] * (1 - t) + S[k + 1][2] * t
    q = lambda c: a.lerp(b, c) + up * w * th(c) * h; d = (q(min(1, c + 0.01)) - q(max(0, c - 0.01))).normalized(); return q(c), (up * w - d * d.dot(up * w)).normalized()

def letters(s, size, step=0.02):
    """lettering as a flat mesh cut fine enough to bend: (vertices (along, up), faces)"""
    cu = bpy.data.curves.new('t', 'FONT'); cu.body = s; cu.size = size; cu.align_x = 'CENTER'; cu.align_y = 'CENTER'; cu.resolution_u = 3; ob = bpy.data.objects.new('t', cu); me = bpy.data.meshes.new_from_object(ob); bm = bmesh.new(); bm.from_mesh(me)
    for ax in (0, 1):
        lo, up = min((v.co[ax] for v in bm.verts), default=0), max((v.co[ax] for v in bm.verts), default=0); n = Vector((1, 0, 0)) if ax == 0 else Vector((0, 1, 0))
        for i in range(1, math.ceil((up - lo) / step)): bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=n * (lo + i * step), plane_no=n)
    bm.verts.index_update(); r = [(v.co.x, v.co.y) for v in bm.verts], [tuple(v.index for v in f.verts) for f in bm.faces]; bm.free(); bpy.data.objects.remove(ob); bpy.data.curves.remove(cu); bpy.data.meshes.remove(me); return r
def decal(skin, txt, side_, y, z, size, mat='stencil', out=0.0012, lean=0.0, poly=None):
    """lettering (or an outline: poly [(along, up), ...]) on a skin at the height y, read from the side it's on (1 right, -1 left)"""
    if not hi(): return
    if poly:
        bm = bmesh.new(); bm.faces.new([bm.verts.new((*p, 0)) for p in poly]); bmesh.ops.triangulate(bm, faces=bm.faces[:])
        for ax in (0, 1):
            lo, up = min(p[ax] for p in poly), max(p[ax] for p in poly); n = Vector((1, 0, 0)) if ax == 0 else Vector((0, 1, 0))
            for i in range(1, math.ceil((up - lo) / 0.025)): bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=n * (lo + i * 0.025), plane_no=n)
        bm.verts.index_update(); v, f = [(q.co.x, q.co.y) for q in bm.verts], [tuple(q.index for q in g.verts) for g in bm.faces]; bm.free()
    else: v, f = letters(txt, size)
    u0 = skin.by(y, z); P = []
    for a, b in v: zz = z - side_ * a; P.append(skin(side_ * skin.by(y + b + lean * a, zz), zz, out)[:])   # (level, whatever the skin does)
    if f: q = f[0]; A, B, C = (Vector(P[i]) for i in q[:3]); f = f if (B - A).cross(C - A).dot(skin.n(side_ * u0, z)) > 0 else [g[::-1] for g in f]
    put(mat, P, f)

# ---- fittings, and what the scripts share ------------------------------------------------------------------------------
def L(*v): return v[kit.Q]   # (near, middle, far)
def lay(p, x, y):
    """a frame at p: x along, y up it, z off"""
    x, y = Vector(x).normalized(), Vector(y).normalized(); return at(p) @ Matrix((x, y, x.cross(y))).transposed().to_4x4()
def tri(v, f, n, mat, M=None):   # faces turned to look along n
    a, b, c = (Vector(v[i]) for i in f[0][:3]); put(mat, v, f if (b - a).cross(c - a).dot(Vector(n)) > 0 else [q[::-1] for q in f], M)
def turnbuckle(p, n, r=0.0085, mat='paint'):   # a quarter-turn fastener: a dished head with its slot
    def make(): lathe('m', [(1.0, -0.2), (1.0, 0.1), (0.85, 0.22), (0.3, 0.12), (0, 0.1)], None, 16); box('dark', (0, 0, 0.17), (1.1, 0.2, 0.12), 0.0)
    if hi(): stamp('turn', make, along(p, n, R.random() * 6.28) @ Matrix.Scale(r, 4), {'m': mat})
def rrect(w, h, r, x=0.0, y=0.0, k=6): return [(x + sx * (w / 2 - r) + math.cos(a) * r, y + sy * (h / 2 - r) + math.sin(a) * r) for q, (sx, sy) in enumerate(((1, 1), (-1, 1), (-1, -1), (1, -1))) for a in [(q + i / k) * math.pi / 2 for i in range(k + 1)]]
def hatch(sk, z0, z1, a, b, r=0.03, out=0.0018, fast=0.11, hinged=None, mat='paint', latches=0):
    """an access door lying on the skin: its fasteners round it, or a hinge along one edge (t, b, f, r) and latches facing it"""
    sk.patch(mat, z0, z1, a, b, out, 0.0, 0.005, 0.0018, 0.04, r)
    if not hi(): return
    P, N = sk.way(z0, z1, a, b, r, out=out, inset=0.013); a, b = sk.edge(a), sk.edge(b)
    if fast:
        L = 0.0; last = -1.0
        for i, (p, n) in enumerate(zip(P, N)):
            L += (p - P[i - 1]).length if i else 0
            if L - last >= fast * 0.92 or not i: turnbuckle(p, n); last = L
    if hinged:
        z = {'f': z0, 'r': z1}.get(hinged)
        if z is None: q = a if hinged == 't' else b; p0, p1 = sk(q(z0 + r), z0 + r, 0.004), sk(q(z1 - r), z1 - r, 0.004)
        else: p0, p1 = sk(a(z) + r / sk.round(z), z, 0.004), sk(b(z) - r / sk.round(z), z, 0.004)
        hinge(p0, p1, sk.n((a(z0) + b(z0)) / 2, (z0 + z1) / 2), 0.0055, max(5, round((p1 - p0).length / 0.03)))
    for i in range(latches):
        t = (i + 1) / (latches + 1); zz = z0 + (z1 - z0) * t; u, w = (b, 1) if hinged == 't' else (a, -1); u = u(zz) - w * 0.03 / sk.round(zz); p, n = sk(u, zz, out), sk.n(u, zz); d = sk(u + w * 0.02, zz) - sk(u - w * 0.02, zz); latch(p, n, d, 0.8)
def ring_pts(P, pitch):   # evenly round a closed outline
    P = [Vector((*p, 0)) for p in P]; return [(p.x, p.y) for p in resample(P, pitch, True)]
def copies(key, make, places):
    """the same thing at each place: on the levels all of them take the first one's place on the sheet"""
    for M in places:
        if hi():
            with frame(M): make()
        else: stamp(key, make, M)

# ---- its paint, over the tanks' ------------------------------------------------------------------------------------------
def wear(P, give, lift, soot):
    """paint.py's materials for an aircraft: panels each a shade of their own, less mud, no rust, soot where soot(t) says"""
    if not hasattr(P, 'ground'):
        P.ground = P.surface; P.LIFT.update(lift)
        def surface(t, n):
            if n == 'paint':
                k, r, h = P.base_paint(t); k = t.mul(k, t.add(0.95, t.mul(t.geo('Random Per Island'), 0.1))); col, paint, rough, metal, h = P.weather(t, (0, 0, 0), k, t.add(r, -0.04), 0.0, h, wear=0.62, dust=0.34, streaks=0.8, rust=0.0, ao_d=0.03)
                q = soot(t)
                return t.mix(q, col, (0.018, 0.016, 0.014)), t.mul(paint, t.inv(q)), t.lerp(q, rough, 0.85), metal, h
            if n == 'gear': f = t.noise(60, 4, 0.6); return P.weather(t, t.mix(f, (0.034, 0.034, 0.033), (0.055, 0.054, 0.05)), None, t.add(0.44, t.mul(f, 0.16)), 0.25, t.mul(f, 0.08), wear=0.8, primer=(0.08, 0.078, 0.072), streaks=0.2, rust=0.0, dust=0.4, ao_d=0.03)
            if n == 'steel': f = t.noise(24, 6, 0.7); g = t.noise(120, 3, 0.6); return P.weather(t, t.mix(f, (0.36, 0.355, 0.345), (0.25, 0.24, 0.225)), None, t.add(0.24, t.mul(g, 0.22)), 0.95, t.mul(g, 0.1), wear=0.0, streaks=0.0, rust=0.0, dust=0.25, ao_d=0.03)
            if n == 'stencil': c, r, h = P.base_paint(t); k = t.step(t.add(t.noise(38, 6, 0.75), t.mul(t.noise(6, 3, 0.6), 0.3)), 0.82, 0.88); return P.weather(t, t.mix(k, (0.56, 0.55, 0.49), (0, 0, 0)), t.mul(c, k), 0.68, 0.0, 0.0, wear=0.0, dust=0.4)
            if n == 'burnt': f = t.noise(7, 5, 0.65); g = t.noise(40, 4, 0.7); return t.mix(t.step(f, 0.35, 0.7), (0.112, 0.1, 0.09), (0.05, 0.046, 0.044)), 0.0, t.add(0.38, t.mul(g, 0.3)), 0.8, t.mul(g, 0.3)
            if n == 'blade': f = t.noise(30, 5, 0.65); return P.weather(t, t.mix(f, (0.026, 0.027, 0.026), (0.042, 0.042, 0.039)), None, 0.62, 0.0, 0.0, wear=0.5, primer=(0.09, 0.085, 0.075), streaks=0.0, rust=0.0, dust=0.4)
            if n == 'yellow': return P.weather(t, (0.62, 0.38, 0.03), None, 0.55, 0.0, 0.0, wear=0.5, streaks=0.3, rust=0.0, dust=0.3)
            if n == 'white': return P.weather(t, (0.62, 0.62, 0.58), None, 0.5, 0.0, 0.0, wear=0.5, streaks=0.3, rust=0.0, dust=0.3)
            if n == 'brown': return P.weather(t, (0.12, 0.055, 0.025), None, 0.55, 0.0, 0.0, wear=0.4, streaks=0.0, rust=0.0, dust=0.3)
            return P.ground(t, 'glass' if n == 'pane' else n)
        P.surface = surface
    P.dress(give)
def mount(by, B, V, turn, aim):
    """a helicopter's parts at their joints (V: hub, tail rotor, gun, how many blades), for a picture (B: the game's axes to Blender's)"""
    HUB, TAIL, GUN, BLADES = V
    def place(j, M, first):
        for o in by[j]:
            c = o if first else o.copy()
            if not first: bpy.context.scene.collection.objects.link(c)
            c.matrix_world = B @ M @ B.inverted()
    place('hub', at(HUB) @ ry(turn), True); place('trotor', at(TAIL) @ rx(0.4), True); place('gun', at(GUN) @ rx(aim), True)
    for k in range(BLADES): place('blade', at(HUB) @ ry(turn + k / BLADES * math.tau) @ rx(0.03), k == 0)
def save(build):
    """the original, counted and saved: -- <out .blend>"""
    import sys, os, time
    bpy.ops.wm.read_factory_settings(use_empty=True); t = time.time(); obs = build(); tot = {}
    for o in obs: n = sum(len(p.vertices) - 2 for p in o.data.polygons); tot[o['joint']] = tot.get(o['joint'], 0) + n
    print('TRIS', tot, sum(tot.values()), f'{time.time() - t:.1f} s', flush=True)
    out = sys.argv[sys.argv.index('--') + 1]; os.makedirs(os.path.dirname(out), exist_ok=True); bpy.ops.wm.save_as_mainfile(filepath=out)
