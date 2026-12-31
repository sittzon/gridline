"""A wood's floor at full detail and as the game's levels: what lies between the trees. All on one sheet (`wd`), on the vehicles' chain (low.py, bake.py, sheet.py).
Origins on the ground in the middle; whatever stands in the ground goes on 0.15 m down, open at its foot, so it sits on a slope. Nothing's higher than TOP
over the ground: none of it has a collider, so none may hide a soldier lying down. wd_root: an open ring round a trunk that's there already, from 0.30 m out;
wd_twigs: fallen sticks and bark in a patch 1.5 m across, lying flat (to the levels a stick is a roof of two sides: it's never seen from below);
wd_stone: half-buried stones in a group; wd_branch: a bare forked branch; wd_log: a rotten log along x, bark gone in places, fungus on its sides, _b torn off at one end."""
import math, sys, os, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from works import *
import works, kit
from mathutils import noise, kdtree

NAMES = ('root_a', 'root_b', 'stone_a', 'stone_b', 'stone_c', 'twigs_a', 'twigs_b', 'branch_a', 'branch_b', 'log_a', 'log_b')
JOINTS = {k: (0, 0, 0) for k in NAMES}
SETS = [{k: (0, 0, 0)} for k in JOINTS]
LIT, MAIN, ROUND, CAPS, SMOOTH = {}, NAMES, 1.0, 0.0, 180
DENS = {'twigs_a': 1.15, 'twigs_b': 1.15, 'log_a': 0.85, 'log_b': 0.85}
TRIS = {'root': (900, 250, 60), 'log': (900, 250, 60), 'twigs': (500, 140, 36), 'stone': (500, 140, 36), 'branch': (500, 140, 36)}
TOP, SINK = 0.35, -0.15
def NEAR(j, p): return 0.4 if p[1] < -0.03 else 1.0
V = lambda *a: np.array(a, float)
unit = lambda v: v / max(1e-9, float(np.linalg.norm(v)))
def lerp(a, b, t): return a + (b - a) * t

# ---- shapes grown together out of tubes and lumps, for the bake and for the levels ---------------------------------------------
def tube(P, wide, high, k=14):
    """a closed tube along P, `wide` across and `high` upward (half of each) at every point"""
    P = [np.asarray(p, float) for p in P]; n = len(P); v = []
    for i, p in enumerate(P):
        t = unit(P[min(i + 1, n - 1)] - P[max(i - 1, 0)]); x = unit(np.cross(t, V(0, 1, 0))); y = np.cross(x, t); v += [p + x * math.cos(a) * wide[i] + y * math.sin(a) * high[i] for a in (j / k * math.tau for j in range(k))]
    f = [(i * k + j, i * k + (j + 1) % k, (i + 1) * k + (j + 1) % k, (i + 1) * k + j) for i in range(n - 1) for j in range(k)]; return v, f + [tuple(range(k))[::-1], tuple(range((n - 1) * k, n * k))]
def evaluated(verts, faces, mods):
    me = bpy.data.meshes.new('t'); me.from_pydata([tuple(map(float, v)) for v in verts], [], faces); ob = bpy.data.objects.new('t', me); bpy.context.scene.collection.objects.link(ob)
    for kind, kw in mods:
        m = ob.modifiers.new('m', kind)
        for k, x in kw.items(): setattr(m, k, x)
    d = bpy.context.evaluated_depsgraph_get(); e = ob.evaluated_get(d); g = bpy.data.meshes.new_from_object(e, depsgraph=d); v = np.empty(len(g.vertices) * 3, np.float64); g.vertices.foreach_get('co', v); f = [tuple(p.vertices) for p in g.polygons]; bpy.data.objects.remove(ob); bpy.data.meshes.remove(me); bpy.data.meshes.remove(g); return v.reshape(-1, 3), f
def grow(shapes, voxel, soft):
    """the shapes as one skin, their joins drawn smooth"""
    vs, fs, n = [], [], 0
    for v, f in shapes: vs += list(v); fs += [tuple(i + n for i in q) for q in f]; n += len(v)
    return evaluated(vs, fs, [('REMESH', dict(mode='VOXEL', voxel_size=voxel)), ('SMOOTH', dict(factor=0.5, iterations=soft))])
def normals(v, f):
    q = np.array([(*a, a[2]) if len(a) == 3 else a for a in f]); n = np.cross(v[q[:, 2]] - v[q[:, 0]], v[q[:, 3]] - v[q[:, 1]]); o = np.zeros_like(v); [np.add.at(o, q[:, i], n) for i in range(4)]; return o / np.maximum(np.linalg.norm(o, axis=1, keepdims=True), 1e-9)
def trim(v, f, inner=0.0):
    """without what's under the ground's edge (and inside the trunk)"""
    bm = bmesh.new(); vs = [bm.verts.new(p) for p in v]; [bm.faces.new([vs[i] for i in q]) for q in f]; bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=(0, SINK, 0), plane_no=(0, 1, 0), clear_inner=True)
    if inner:
        bmesh.ops.delete(bm, geom=[q for q in bm.faces if math.hypot(q.calc_center_median().x, q.calc_center_median().z) < inner], context='FACES')
        for p in bm.verts:
            r = math.hypot(p.co.x, p.co.z)
            if p.is_boundary and p.co.y > SINK + 1e-4: p.co.x *= inner / r; p.co.z *= inner / r
    bm.verts.index_update(); o = np.array([p.co[:] for p in bm.verts]), [tuple(p.index for p in q.verts) for q in bm.faces]; bm.free(); return o
def fewer(v, f, most):
    """the skin in at most so many triangles"""
    bm = bmesh.new(); vs = [bm.verts.new(p) for p in v]; [bm.faces.new([vs[i] for i in q]) for q in f]; bmesh.ops.triangulate(bm, faces=bm.faces[:]); bm.verts.index_update(); v, f = np.array([p.co[:] for p in bm.verts]), [tuple(p.index for p in q.verts) for q in bm.faces]; bm.free(); k = most / len(f)
    for _ in range(12):
        w, g = evaluated(v, f, [('DECIMATE', dict(ratio=k, use_collapse_triangulate=True))])
        if len(g) <= most: return w, g
        k *= 0.994 * most / len(g)
    raise SystemExit(f'{len(g)} triangles, not {most}')
def along_of(lines):
    """which way the wood's grain runs at a point: the nearest line's own (kd tree over their points)"""
    pts, way, size = [], [], []
    for P, w, *_ in lines:
        for a, b, r in zip(P, P[1:], w): m = max(1, int(np.linalg.norm(b - a) / 0.02)); pts += [lerp(a, b, i / m) for i in range(m)]; way += [unit(b - a)] * m; size += [r] * m
    T = kdtree.KDTree(len(pts)); [T.insert(p, i) for i, p in enumerate(pts)]; T.balance(); return lambda p: (lambda i: (way[i], size[i]))(T.find(p)[1])
F = lambda p, o=4, h=0.9: noise.fractal(Vector(p), h, 2.1, o)   # about -1..1

# ---- roots ---------------------------------------------------------------------------------------------------------------------
_kept = {}
def roots(seed, n):
    """(the skin, its lines): the roots run out from the trunk's foot, over the ground and into it, some of them forked"""
    if (seed, n) in _kept: return _kept[seed, n]
    R = random.Random(seed); u = R.uniform; lines, shapes = [], []; top = lambda r: 0.325 * math.exp(-max(0, r - 0.27) / 0.3) + 0.012
    def run(a0, r0, L, w0, h0, turn, start=None, depth=0):
        P, W, H = [], [], []; m = 13; ph, ph2 = u(0, 6.28), u(0, 6.28)
        for i in range(m + 1):
            t = i / m; r = lerp(r0, L, t); a = a0 + turn * t * t + (0.085 * math.sin(t * 6.5 + ph) + 0.035 * math.sin(t * 15 + ph2)) * min(1, t * 2.2) / max(0.4, r); w = lerp(w0, 0.02, t ** 0.75) * (1 + 0.16 * math.sin(t * 19 + ph)); h = lerp(h0, 0.017, t ** 0.62); y = min(top(r), start[1] + 0.02 if start else 9) + 0.034 * math.sin(t * 8.5 + ph2) * min(1, t * 3) * (1 - 0.6 * t) - 0.11 * max(0, t - 0.6) / 0.4
            p = V(math.cos(a) * r, y - h, math.sin(a) * r)
            if start is not None and i < 4: p = lerp(start[0], p, i / 4)
            P.append(p); W.append(w); H.append(h)
        shapes.append(tube(P, W, H)); lines.append((P, W, H, depth, a0))
        if depth < 1 and R.random() < 0.9:
            k = R.randint(4, 7); s = R.choice((-1, 1)); q = P[k]; r = math.hypot(q[0], q[2]); a = math.atan2(q[2], q[0]); run(a, r, min(1.3, r + u(0.35, 0.55)), W[k] * 0.72, H[k] * 0.72, s * u(0.45, 0.8) / max(0.6, r), (q, q[1] + H[k]), depth + 1)
    a = u(0, 6.28); gaps = [u(0.75, 1.25) for _ in range(n)]
    for i in range(n): a += gaps[i] / sum(gaps) * math.tau; k = u(0.8, 1.15); run(a, 0.2, u(0.95, 1.28), 0.085 * k, 0.135 * k, u(-0.35, 0.35))
    ring = [(r, y) for r, y in ((0.02, 0.24), (0.27, 0.22), (0.31, 0.12), (0.355, 0.03), (0.42, -0.035), (0.52, -0.09), (0.52, -0.3), (0.02, -0.3))]; k = 40; v = [V(math.cos(j / k * math.tau) * r * (1 + 0.05 * math.sin(3 * j / k * math.tau + seed)), y, math.sin(j / k * math.tau) * r) for r, y in ring for j in range(k)]
    shapes.append((v, [(i * k + j, i * k + (j + 1) % k, (i + 1) * k + (j + 1) % k, (i + 1) * k + j)[::-1] for i in range(len(ring) - 1) for j in range(k)] + [tuple(range(k)), tuple(range((len(ring) - 1) * k, len(ring) * k))[::-1]]))
    v, f = trim(*grow(shapes, 0.011, 9), 0.30); v[:, 1] = np.where(v[:, 1] > TOP - 0.06, TOP - 0.06 + (v[:, 1] - TOP + 0.06) * 0.5, v[:, 1]); _kept[seed, n] = (v, f, lines); return _kept[seed, n]
def bark_on(v, f, lines, deep=0.013, moss=0.3):
    """the skin at four times the faces with bark's furrows along the grain, and cushions of moss where it faces up"""
    v, f = evaluated(v, f, [('SUBSURF', dict(levels=1, render_levels=1, subdivision_type='CATMULL_CLARK'))]); n = normals(v, f); at_ = along_of(lines); out = v.copy()
    for i, (p, m) in enumerate(zip(v, n)):
        t, r = at_(p); q = p - t * p.dot(t) * 0.86; big = F(q * 21 + 3.1); ridge = 1 - 2.2 * abs(F(q * 34 + V(big, 0, big) * 0.35, 3)); k = min(1.0, r / 0.045) * deep; d = k * (0.62 * max(-1.0, ridge) + 0.5 * F(q * 90, 3)) + 0.006 * F(p * 9, 3)
        g = min(1.0, max(0.0, (m[1] - 0.25) / 0.45)) * min(1.0, max(0.0, (F(p * 5.5 + 7.7, 4) + moss - 0.42) / 0.22))
        out[i] = p + m * (lerp(d, 0.55 * d * 0.4 + 0.007 + 0.0055 * F(p * 60, 4), g))
    out[:, 1] = np.minimum(out[:, 1], TOP); return out, f
def far_roots(lines, most):
    """the ring to the far level: a roof of two sides over every root (what's between them at the trunk's foot, the trunk hides)"""
    v, f, main = [], [], [l for l in lines if l[3] == 0]; T = None
    def row(P, W, H, i, k=1.15): x, y, _ = section(P, i); lo = min(P[i][1], 0) - 0.1; b = lambda s: (lambda q: V(q[0], lo, q[2]))(P[i] + x * s * W[i] * k * 1.25); v.extend([b(-1), P[i] + V(0, H[i], 0), b(1)]); return len(v) - 3
    for P, W, H, _, a in main:
        i0 = next(i for i, p in enumerate(P) if math.hypot(p[0], p[2]) >= 0.31); a_, b_, c_ = row(P, W, H, i0), row(P, W, H, 6), len(v); v.append(P[12] + V(0, H[12], 0))
        for m in (0, 1): f += [(a_ + m, a_ + m + 1, b_ + m + 1), (a_ + m, b_ + m + 1, b_ + m), (b_ + m, b_ + m + 1, c_)]
    for P, W, H, *_ in sorted((l for l in lines if l[3]), key=lambda l: -np.linalg.norm(l[0][-1] - l[0][0])):
        if len(f) + 2 > most: break
        a = row(P, W, H, 2); v.append(P[12] + V(0, H[12], 0)); f += [(a, a + 1, len(v) - 1), (a + 1, a + 2, len(v) - 1)]
    out = []
    for t in f: n = np.cross(v[t[1]] - v[t[0]], v[t[2]] - v[t[0]]); out.append(t if n[1] > 0 else t[::-1])
    return v, out
def root(seed, n):
    v, f, lines = roots(seed, n); q = kit.Q; put('root', *(bark_on(v, f, lines) if hi() else fewer(v, f, TRIS['root'][q]) if q < 2 else far_roots(lines, TRIS['root'][2])))

# ---- sticks and bark -----------------------------------------------------------------------------------------------------------
def patch(seed, across=1.5, sticks=38, flakes=30):
    """[(the way, its radii, broken at its thick end)] and [(middle, the way it lies, length, width, curl, inner side up)], the biggest first"""
    R = random.Random(seed); u = R.uniform; S_, K = [], []
    for i in range(sticks):
        L = u(0.16, 0.45) + 0.75 * max(0, 1 - i / 7) * u(0.6, 1.0); a = u(0, 6.28); d = V(math.cos(a), 0, math.sin(a)); s = V(-d[2], 0, d[0]); c, r = i * 2.39996 + u(-0.6, 0.6), max(0.0, across / 2 - L * 0.36) * math.sqrt((i * 0.618 + 0.35) % 1); m = V(math.cos(c) * r, 0, math.sin(c) * r); th = (0.0065 + 0.019 * (L / 1.1) ** 1.1) * u(0.8, 1.25); bend_, y0, y1 = u(-0.12, 0.12) * L, u(-0.2, 0.9) * th, u(-0.2, 0.9) * th + (u(0.0, 0.05) if L > 0.5 else 0); w = u(0, 6.28); k = 7
        P = [m + d * L * (t - 0.5) + s * (bend_ * (1 - (2 * t - 1) ** 2) + 0.018 * L * math.sin(t * 9 + w)) + V(0, lerp(y0, y1, t) + 0.25 * th * math.sin(t * 6 + w), 0) for t in (j / k for j in range(k + 1))]; S_.append((P, [th * lerp(1.0, 0.3, (j / k) ** 1.3) for j in range(k + 1)], 1))
        for j in range(R.choice((1, 2, 2)) if L > 0.5 else (R.random() < 0.35)): q = R.randint(2, 5); e = 1 if j % 2 else -1; b = unit(unit(P[q + 1] - P[q]) + s * e * u(0.6, 1.1)); l = L * u(0.16, 0.34); S_.append(([P[q] + b * l * t + s * e * 0.03 * l * math.sin(t * 5) + V(0, 0.02 * t * u(0.2, 1), 0) for t in (0, 0.35, 0.7, 1.0)], [S_[-1 - j][1][q] * x for x in (0.62, 0.5, 0.38, 0.22)], 0))
    for i in range(flakes):
        c, r, a = u(0, 6.28), across / 2 * 0.95 * math.sqrt(u(0, 1)), u(0, 6.28); L = u(0.05, 0.12) + (u(0.04, 0.13) if i < 9 else 0); K.append((V(math.cos(c) * r, u(0.002, 0.01), math.sin(c) * r), a, L, L * u(0.35, 0.6), u(0.12, 0.3), R.random() < 0.4, u(-0.12, 0.12), i))
    size = lambda s: sum(np.linalg.norm(b - a) for a, b in zip(s[0], s[0][1:])) * s[1][0] ** 0.5; S_.sort(key=lambda s: -size(s)); K.sort(key=lambda k: -k[2] * k[3]); return S_, K
def section(P, i): t = unit(P[min(i + 1, len(P) - 1)] - P[max(i - 1, 0)]); x = unit(np.cross(t, V(0, 1, 0))); return x, np.cross(x, t), t
def stick(P, w, broken, j, mat=None):
    """round, rough, with knots and a torn end"""
    L = sum(np.linalg.norm(b - a) for a, b in zip(P, P[1:])); n = max(6, int(L / 0.009)); k = max(12, int(math.tau * w[0] / 0.007)); f = lambda t: (lambda x: (lambda a, s: 0.5 * (2 * P[a] + (P[min(a + 1, len(P) - 1)] - P[max(a - 1, 0)]) * s + (2 * P[max(a - 1, 0)] - 5 * P[a] + 4 * P[min(a + 1, len(P) - 1)] - P[min(a + 2, len(P) - 1)]) * s * s + (3 * P[a] - P[max(a - 1, 0)] - 3 * P[min(a + 1, len(P) - 1)] + P[min(a + 2, len(P) - 1)]) * s ** 3))(int(x), x - int(x)))(min(len(P) - 1 - 1e-6, t * (len(P) - 1)))
    C = [f(i / n) for i in range(n + 1)]; r = [float(np.interp(i / n * (len(P) - 1), range(len(P)), w)) for i in range(n + 1)]; v = []; q = V(j * 1.7, j * 0.9, 0); knots = [(F(q + i, 1) * 0.5 + 0.5) for i in range(3)]
    for i in range(n + 1):
        x, y, t = section(C, i); s = i / n; swell = 1 + sum(0.22 * math.exp(-((s - g) * L / 0.012) ** 2) for g in knots)
        for m in range(k): a = m / k * math.tau; d = x * math.cos(a) + y * math.sin(a); e = 1 + 0.13 * F(V(math.cos(a) * 1.6, math.sin(a) * 1.6, s * L * 9) + q, 3) + 0.06 * F(V(math.cos(a) * 4, math.sin(a) * 4, s * L * 50) + q, 2); tear = t * r[i] * (1.3 * F(V(math.cos(a) * 2.4, math.sin(a) * 2.4, j)) if i == 0 and broken else 0); v.append(C[i] + d * r[i] * swell * e + tear)
    put(mat or ('stick' if F(q * 3.3, 1) > -0.28 else 'bare'), v, [(i * k + m, i * k + (m + 1) % k, (i + 1) * k + (m + 1) % k, (i + 1) * k + m) for i in range(n) for m in range(k)] + [tuple(range(n * k, n * k + k))]); put('inner', v[:k] + [C[0] + section(C, 0)[2] * r[0] * 0.25], [((m + 1) % k, m, k) for m in range(k)])
def roof(P, w, pts, cap):
    """a stick to the levels: two sides over the points `pts` of its way, running out to a point; (verts, faces)"""
    v, f = [], []
    for i in pts[:-1]: x, y, _ = section(P, i); r = w[i] * 1.06; v += [P[i] - x * r - y * r * 0.45, P[i] + y * r, P[i] + x * r - y * r * 0.45]
    v.append(P[pts[-1]]); m = len(pts) - 1
    for i in range(m - 1): a, b = i * 3, i * 3 + 3; f += [(a, a + 1, b + 1), (a, b + 1, b), (a + 1, a + 2, b + 2), (a + 1, b + 2, b + 1)]
    a = m * 3 - 3; f += [(a, a + 1, m * 3), (a + 1, a + 2, m * 3)] + ([(0, 2, 1)] if cap else []); return v, f
def flake(c, a, L, W, curl, inner, tip, j):
    """a scale of bark, curled across, torn off askew: (place(s, t, lift))"""
    q = random.Random(j * 7 + 3); e0, e1 = [q.uniform(0.0, 0.34), q.uniform(-0.1, 0.12), q.uniform(0.0, 0.34)], [1 - q.uniform(0.0, 0.34), 1 + q.uniform(-0.12, 0.1), 1 - q.uniform(0.0, 0.34)]; end = lambda e, t: lerp(e[0], e[1], 2 * t) if t < 0.5 else lerp(e[1], e[2], 2 * t - 1)
    d, s = V(math.cos(a), tip, math.sin(a)), V(-math.sin(a), 0, math.cos(a)); g = -1 if inner else 1
    return lambda x, t, h=0.0: c + d * L * (lerp(end(e0, t), end(e1, t), x) - 0.5) + s * W * (t - 0.5) * (1 - 0.12 * abs(2 * x - 1)) + V(0, curl * W * (1 - (2 * t - 1) ** 2 if g > 0 else (2 * t - 1) ** 2) + h, 0)
def twigs(seed):
    S_, K = patch(seed)
    if hi():
        for j, (P, w, b) in enumerate(S_): stick(P, w, b, j)
        for k in K:
            at_ = flake(*k); n, m = max(8, int(k[2] / 0.006)), max(6, int(k[3] / 0.006)); v, thick = [], 0.0035 + 0.03 * k[3]; e = k[-1] * 3.7
            for lay in (1, 0):
                for i in range(n + 1):
                    for q in range(m + 1): x, t = i / n, q / m; x = 0.5 + (x - 0.5) * (1 + 0.28 * F(V(t * 3, e, x > 0.5), 3)); t = 0.5 + (t - 0.5) * (1 + 0.25 * F(V(x * 4, e, t > 0.5), 3)); v.append(at_(x, t, (thick + (0.0028 * F(V(x * k[2] * 60, t * k[3] * 190, e), 3)) if lay else -0.001)))
            N = (n + 1) * (m + 1); g = lambda i, q: i * (m + 1) + q; f = [(g(i, q), g(i, q + 1), g(i + 1, q + 1), g(i + 1, q)) for i in range(n) for q in range(m)]; up = [a[::-1] for a in f]; rim = [g(i, 0) for i in range(n + 1)] + [g(n, q) for q in range(1, m + 1)] + [g(i, m) for i in range(n - 1, -1, -1)] + [g(0, q) for q in range(m - 1, 0, -1)]
            flip = lambda F_: F_ if np.cross(v[F_[0][1]] - v[F_[0][0]], v[F_[0][2]] - v[F_[0][0]])[1] > 0 else [a[::-1] for a in F_]; put('inner' if k[5] else 'flake', v, flip(f)); put('inner', v, [(a, b, b + N, a + N) for a, b in zip(rim, rim[1:] + rim[:1])])
        return
    most = TRIS['twigs'][kit.Q]; got, ns, nk = 0, len(S_), len(K); v, f = [], []
    def lay(q): nonlocal got; b = len(v); v.extend(q[0]); f.extend(tuple(i + b for i in x) for x in q[1]); got += len(q[1])
    def bit(k, rows): at_ = flake(*k); a = [at_(x, t, 0.004 + 0.03 * k[3]) for x in rows for t in (0, 0.5, 1)]; g = [(i, i + 1, i + 4, i + 3) for r in range(len(rows) - 1) for i in (r * 3, r * 3 + 1)]; t = [x for q in g for x in ((q[0], q[1], q[2]), (q[0], q[2], q[3]))]; n = np.cross(a[t[0][1]] - a[t[0][0]], a[t[0][2]] - a[t[0][0]])[1]; return a, t if n > 0 else [x[::-1] for x in t]
    share = most * (0.23, 0.36, 0.45)[kit.Q]
    for k in K:   # a share of them bark, the biggest pieces first; the rest sticks
        if got + 4 > share: break
        lay(bit(k, (0.02, 0.98)))
    for P, w, b in S_:
        n = len(P) - 1; pts = ([0, 2, 4, 6, n] if len(P) > 4 and np.linalg.norm(P[-1] - P[0]) > 0.34 else [0, 3, n] if len(P) > 4 else [0, n], [0, 4, n] if len(P) > 4 else [0, n], [0, n])[kit.Q]; q = roof(P, w, pts, b and kit.Q == 0)
        if got + len(q[1]) <= most: lay(q)
    put('stick', v, f)

# ---- stones --------------------------------------------------------------------------------------------------------------------
def ball(n): bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=n, radius=1.0); bm.verts.index_update(); o = np.array([p.co[:] for p in bm.verts]), [tuple(p.index for p in q.verts) for q in bm.faces]; bm.free(); return o
def stones(seed, n, across):
    """[(place(direction), size)], the biggest first: lumps with a few broken faces, half in the ground, leaning on each other"""
    R = random.Random(seed); u = R.uniform; out, spots = [], []; big = across * 0.33
    for i in range(n):
        w = big * (1.0 if i == 0 else lerp(0.72, 0.3, (i - 1) / max(1, n - 2)) * u(0.88, 1.1)); size = V(w, min(0.3, w * u(0.62, 0.8)), w * u(0.68, 0.88)); q = V(u(0, 50), u(0, 50), u(0, 50)); turn = u(0, 6.28); lean = V(u(-0.25, 0.25), 1, u(-0.25, 0.25)); cuts = [(unit(V(u(-1, 1), u(-0.2, 0.9), u(-1, 1))), u(0.66, 0.92)) for _ in range(8)] + [(unit(lean), u(0.72, 0.86))]
        if i == 0: c = V(-across * 0.5 + w, 0, u(-0.05, 0.05)) if n < 5 else V(u(-0.06, 0.06), 0, u(-0.06, 0.06))
        else:
            tries = [(lambda b, a: spots[b][0] + V(math.cos(a), 0, math.sin(a)) * (spots[b][1] + w) * u(0.78, 0.95))(R.randrange(len(spots)), u(0, 6.28)) for _ in range(60)]; c = min(tries, key=lambda t: 3 * max(0, math.hypot(t[0], t[2]) + w - across / 2) + 2 * sum(max(0, (r_ + w) * 0.76 - np.linalg.norm(t - p)) for p, r_ in spots) + u(0, 0.12))
        spots.append((c, w))
        def rad(d, q=q, cuts=cuts):
            x = 1.0 + 0.2 * F(d * 0.9 + q, 3)
            for m, e in cuts:
                g = float(d @ m)
                if g > 0.08: y = e / g; h = min(1.0, max(0.0, 0.5 + 0.5 * (y - x) / 0.06)); x = lerp(y, x, h) - 0.06 * h * (1 - h)
            return x
        ca, sa = math.cos(turn), math.sin(turn); peak = max(rad(unit(V(x, 1, z))) * (unit(V(x, 1, z))[1]) for x in (-0.6, -0.3, 0, 0.3, 0.6) for z in (-0.6, -0.3, 0, 0.3, 0.6)) * size[1]; high = min(0.315, size[1] * u(1.0, 1.25)) if i else 0.315; y = high - peak
        def at_(d, size=size, c=c, y=y, rad=rad, ca=ca, sa=sa): p = d * rad(d) * size; p = V(p[0] * ca - p[2] * sa, p[1] + y, p[0] * sa + p[2] * ca) + c; return p + unit(d) * 0.012 * F(p * 7, 3)
        out.append((at_, w))
    return out
def stone(seed, n, across):
    S_ = stones(seed, n, across)
    if hi():
        for i, (at_, w) in enumerate(S_):
            d, f = ball(7 if w > 0.17 else 6); v = np.array([at_(q) for q in d]); v, f = trim(v, f); m = normals(v, f); o = v.copy()
            for j, (p, e) in enumerate(zip(v, m)):
                crack = max(0.0, 1 - 16 * abs(F(p * 2.3 + i * 5.1, 2))); g = min(1.0, max(0.0, (e[1] - 0.15) / 0.5)) * min(1.0, max(0.0, (F(p * 5.5 + 7.7, 4) - 0.02) / 0.2)); o[j] = p + e * lerp(0.0042 * F(p * 21, 4) + 0.0022 * F(p * 95, 3) - 0.008 * crack, 0.007 + 0.006 * F(p * 60, 4), g)
            o[:, 1] = np.minimum(o[:, 1], TOP); put('stone', o, f)
        return
    most = TRIS['stone'][kit.Q]
    if kit.Q < 2:
        area = [w ** 1.25 for _, w in S_]; left = most
        for i, (at_, w) in enumerate(S_): d, f = ball(5); v, f = fewer(*trim(np.array([at_(q) for q in d]), f), max(9, int(left * area[i] / sum(area[i:])))); left -= len(f); put('stone', v, f)
        return
    v, f = [], []
    for i, (at_, w) in enumerate(S_):   # a cut-off cone, the smaller ones only a point over their foot
        k, mid = ((6, True), (4, True))[i] if i < 2 else (4, False); b = len(v)
        if len(f) + (3 * k if mid else k) > most: break
        ring = lambda y, a0: [at_(unit(V(math.cos(a0 - j / k * math.tau), y, math.sin(a0 - j / k * math.tau)))) for j in range(k)]; v += [V(p[0], SINK, p[2]) for p in ring(-0.12, i)] + (ring(0.75, i) if mid else []) + [at_(V(0, 1, 0))]
        if mid: f += [t for j in range(k) for t in ((b + j, b + (j + 1) % k, b + k + (j + 1) % k), (b + j, b + k + (j + 1) % k, b + k + j))]
        b2 = b + (k if mid else 0); f += [(b2 + j, b2 + (j + 1) % k, len(v) - 1) for j in range(k)]
    put('stone', v, f)

# ---- a fallen branch -----------------------------------------------------------------------------------------------------------
def limbs(seed, L, forks=6, twigs_=15):
    """[(way, radii, rank)]: lying on its forks, its tip a little up, nothing over 0.3 m"""
    R = random.Random(seed); u = R.uniform; w1, w2 = u(0, 6.28), u(0, 6.28); flat = lambda p, r: V(p[0], min(0.3, max(r * 0.55, p[1])), p[2]); n = 10; P = [flat(V(L * (i / n - 0.5), 0.045 + 0.1 * math.sin(math.pi * (i / n) ** 0.8) + 0.02 * math.sin(i * 1.7 + w1), 0.11 * math.sin(i * 0.62 + w2) + 0.035 * math.sin(i * 1.9 + w1)), 0.045 * (1 - 0.8 * i / n)) for i in range(n + 1)]; out = [(P, [0.046 * (1 - 0.84 * (i / n) ** 0.9) for i in range(n + 1)], 0)]
    def side(P0, W0, k, s, l, rank, up):
        q, d = P0[k], unit(P0[min(k + 1, len(P0) - 1)] - P0[k - 1]); x = unit(np.cross(d, V(0, 1, 0))) * s; b = u(0.6, 1.0); r0 = W0[k] * u(0.55, 0.72); m = 6; w = u(0, 6.28); Q = [q]
        for i in range(1, m + 1): t = i / m; e = unit(d * math.cos(b * (1 - 0.35 * t)) + x * math.sin(b * (1 - 0.35 * t)) + V(0, up * (1 - 1.7 * t), 0) + V(u(-1, 1), u(-0.5, 0.5), u(-1, 1)) * 0.16); Q.append(flat(Q[-1] + e * l / m, r0 * (1 - 0.8 * t)))
        out.append((Q, [r0 * (1 - 0.82 * (i / m)) for i in range(m + 1)], rank))
    for i in range(forks): t = (i + u(0.2, 0.8)) / forks; k = 2 + int(t * 7.5); side(*out[0][:2], k, 1 if i % 2 else -1, L * lerp(0.36, 0.18, t) * u(0.75, 1.2), 1, u(-0.1, 0.42))
    for i in range(twigs_): a = out[1 + i % forks] if i % 4 else out[0]; side(a[0], a[1], R.randint(2, len(a[0]) - 3), R.choice((-1, 1)), u(0.16, 0.34), 2, u(-0.3, 0.5))
    return out
def pipe(P, w, pts, k):
    """a limb to the levels: k sides over the points `pts` of its way, running out to a point, its thick end closed"""
    v, m = [], len(pts) - 1
    for i in pts[:-1]: x, y, _ = section(P, i); v += [P[i] + (x * math.cos(a) + y * math.sin(a)) * w[i] * 1.07 for a in ((j + 0.25) / k * math.tau for j in range(k))]
    v.append(P[pts[-1]]); f = [t for i in range(m - 1) for j in range(k) for t in ((i * k + j, i * k + (j + 1) % k, i * k + k + (j + 1) % k), (i * k + j, i * k + k + (j + 1) % k, i * k + k + j))]; f += [((m - 1) * k + j, (m - 1) * k + (j + 1) % k, m * k) for j in range(k)] + [(0, j + 1, j) for j in range(1, k - 1)]; return v, [t[::-1] for t in f]   # (its outside anticlockwise)
def branch(seed, L):
    S_ = limbs(seed, L)
    if hi():
        for j, (P, w, rank) in enumerate(S_): stick(P, w, rank == 0, j, 'limb')
        return
    q = kit.Q; most, v, f = TRIS['branch'][q], [], []; how = ((lambda n: range(n + 1), 7), (lambda n: range(0, n + 1, 2), 5), (lambda n: (0, 3, n), 3)) if q == 0 else ((lambda n: (0, 3, 6, n), 4), (lambda n: (0, 3, n), 3), (lambda n: (0, n), 3)) if q == 1 else ((lambda n: (0, 5, n), 3), (lambda n: (0, n), 3), (lambda n: (0, n), 3))
    for P, w, rank in S_:
        a, g = pipe(P, w, list(how[rank][0](len(P) - 1)), how[rank][1])
        if len(f) + len(g) <= most: f += [tuple(i + len(v) for i in t) for t in g]; v += a
    put('limb', v, f)

# ---- a rotten log --------------------------------------------------------------------------------------------------------------
_logs = {}
def barrel(P, W, H, k=26):
    """a closed tube along P, round above its middle, straight down into the ground below it"""
    n, v = len(P), []
    for i, p in enumerate(P):
        x, y, t = section(P, i); y = V(0, 1, 0)
        for j in range(k): a = j / k * math.tau; h = math.sin(a) * H[i]; v.append(p + x * math.cos(a) * W[i] + y * (h if h > 0 else math.sin(a) * (p[1] + 0.22)))
    return v, [(i * k + j, i * k + (j + 1) % k, (i + 1) * k + (j + 1) % k, (i + 1) * k + j) for i in range(n - 1) for j in range(k)] + [tuple(range(k))[::-1], tuple(range((n - 1) * k, n * k))]
def log_(seed, L, torn):
    """(the skin, its lines, [the fungus: (where, the way out, size, number)], x where the bark ends)"""
    if seed in _logs: return _logs[seed]
    R = random.Random(seed); u = R.uniform; w1, w2 = u(0, 6.28), u(0, 6.28); n = 22; tilt = u(0.02, 0.05); X = lambda t: L * (t - 0.5); P = [V(X(i / n), 0.112 - tilt * (i / n) + 0.008 * math.sin(i * 0.8 + w1), 0.07 * math.sin(i / n * 3.4 + w2) + 0.012 * math.sin(i * 0.9 + w1)) for i in range(n + 1)]; W = [0.178 * (1 - 0.13 * i / n) * (1 + 0.045 * math.sin(i * 0.95 + w2) + 0.03 * math.sin(i * 2.1 + w1)) for i in range(n + 1)]; H = [w * 0.97 for w in W]; end = X(1.0)
    if torn: end = X(1 - 5.2 / n)   # (it ends in slabs and splinters, longest where the last of it held)
    c = n - 3 if torn else n + 1; shapes, lines = [barrel(P[:c], [w * (0.72 if torn and i == c - 1 else 0.93 if torn and i == c - 2 else 1) for i, w in enumerate(W[:c])], [h * (0.6 if torn and i == c - 1 else 0.9 if torn and i == c - 2 else 1) for i, h in enumerate(H[:c])])], [(P, W, H, 0, 0)]
    if torn:
        for j in range(26):
            a = -0.35 + 3.85 * (j * 0.618 % 1); g = u(0.8, 0.88) if j < 17 else u(0.15, 0.6); q = P[n - 6] + V(0, math.sin(a) * H[n - 6] * g, math.cos(a) * W[n - 6] * g); l = 0.34 + 0.5 * max(0.0, math.cos(a - 0.75)) ** 1.5 * u(0.6, 1.0) + u(-0.06, 0.16) if j < 17 else u(0.32, 0.55); m = 8; K = [q + V(l * i / m, -0.02 * math.sin(a) * (i / m) ** 2 - 0.012 * i / m, 0.045 * math.cos(a) * (i / m) ** 2 + 0.012 * math.sin(i * 1.1 + j)) for i in range(m + 1)]; k, d = u(0.036, 0.06), u(0.015, 0.022); z = [1 - 0.88 * (i / m) ** 2.4 for i in range(m + 1)]; shapes.append(tube(K, [max(0.005, (abs(math.sin(a)) * k + abs(math.cos(a)) * d) * x) for x in z], [max(0.005, (abs(math.cos(a)) * k + abs(math.sin(a)) * d) * x) for x in z], 10))
    for j in range(2):   # what's left of two limbs
        i = R.randint(4, 9) if j else R.randint(11, 17); s = 1 if (j + seed) % 2 else -1; a = u(0.05, 0.5); d = unit(V(u(0.2, 0.7), math.sin(a) * 0.6, s * math.cos(a))); q = P[i] + V(0, math.sin(a) * H[i] * 0.5, s * math.cos(a) * W[i] * 0.55); l = u(0.17, 0.3); K = [q + d * l * t for t in (0, 0.4, 0.75, 1.0)]; r0 = u(0.04, 0.055); K = [V(p[0], min(p[1], 0.24), p[2]) for p in K]; shapes.append(tube(K, [r0 * 1.35, r0, r0 * 0.93, r0 * 0.8], [r0 * 1.35, r0, r0 * 0.93, r0 * 0.8])); lines.append((K, [r0] * 4, [r0] * 4, 1, 0))
    v, f = trim(*grow(shapes, 0.0085, 4 if torn else 8)); fungus = []
    for c in range(3):
        i, s = R.choice(((3, 1), (3, -1), (6, 1))) if c == 0 else R.choice(((12, -1), (13, 1), (10, -1))) if c == 1 else R.choice(((15, 1), (14, -1)) if torn else ((18, 1), (17, -1))), 0; i, s = i
        for j in range(3): t = i + u(-0.9, 0.9); a = u(0.05, 0.75) if j else 0.45; k = int(t); p = lerp(P[k], P[k + 1], t - k); z = u(0.05, 0.085) * (1.25 if j == 0 else 1); fungus.append((p + V(0, min(0.3 - p[1], math.sin(a) * H[k] * 0.97), s * math.cos(a) * W[k] * 0.93), V(u(-0.3, 0.3), 0, s), z, len(fungus)))
    fungus.sort(key=lambda g: -g[2]); _logs[seed] = (v, f, lines, fungus, end); return _logs[seed]
def shelf(c, out, z, j, hi_):
    """a bracket: half a plate that grows out of the side, humped, its rim pale and wavy"""
    o = unit(out); s = V(-o[2], 0, o[0]) * 1.25; edge = lambda a: z * (1 + 0.09 * math.sin(a * 3 + j) + 0.05 * math.sin(a * 7 + j * 2)); top = lambda a, t: c - o * 0.02 + (o * math.cos(a) + s * math.sin(a)) * edge(a) * t + V(0, z * (0.34 * (1 - t ** 1.7) - 0.03), 0); low = lambda a, t: c - o * 0.02 + (o * math.cos(a) + s * math.sin(a)) * edge(a) * t - V(0, z * (0.1 + 0.28 * (1 - t)), 0)
    if hi_:
        n, m = 30, 40; g = lambda i, q: i * (m + 1) + q; A = [(q / m - 0.5) * math.pi * 1.05 for q in range(m + 1)]; v = [top(a, i / n) + V(0, 0.0022 * math.sin(i / n * 27 + 0.8 * math.sin(a * 2 + j)) * (i / n) + 0.0016 * F(V(a * 6, i / n * 5, j), 3), 0) for i in range(n + 1) for a in A]; w = [low(a, i / n) for i in range(n + 1) for a in A]; f = [(g(i, q), g(i, q + 1), g(i + 1, q + 1), g(i + 1, q)) for i in range(n) for q in range(m)]
        turn_ = lambda F_, up, V_: F_ if (np.cross(V_[F_[m // 2][1]] - V_[F_[m // 2][0]], V_[F_[m // 2][2]] - V_[F_[m // 2][0]])[1] > 0) == up else [x[::-1] for x in F_]; cut = int(n * 0.84) * m; big = [q for q in turn_(f[m:], True, v)]; put('shelf', v, big[:cut - m]); put('rim', v, big[cut - m:]); put('rim', w, turn_(f[m:], False, w)); e = [(g(n, q), g(n, q + 1), g(n, q + 1) + len(v), g(n, q) + len(v)) for q in range(m)]; k = e[m // 2]; vv = v + w; nn = np.cross(vv[k[1]] - vv[k[0]], vv[k[2]] - vv[k[0]]); put('rim', vv, e if nn @ o > 0 else [x[::-1] for x in e]); return
    k = 5 if kit.Q == 0 else 3; A = [(q / (k - 1) - 0.5) * math.pi * 1.0 for q in range(k)]; v = [top(0, 0)] + [(top(a, 1.0) + low(a, 1.0)) / 2 for a in A] + [low(0, 0)]; f = [(0, i, i + 1) for i in range(1, k)] + [(k + 1, i + 1, i) for i in range(1, k)]; n = np.cross(v[f[0][1]] - v[0], v[f[0][2]] - v[0]); return v, f if n[1] > 0 else [x[::-1] for x in f]
def log(seed, L, torn=False):
    v, f, lines, fungus, end = log_(seed, L, torn)
    if hi():
        v, f = evaluated(v, f, [('SUBSURF', dict(levels=1, render_levels=1, subdivision_type='CATMULL_CLARK'))]); n = normals(v, f); at_ = along_of(lines); o, kind = v.copy(), np.zeros(len(v), int); first = lines[0][0][0][0]
        for i, (p, m) in enumerate(zip(v, n)):
            t, r_ = at_(p); face = abs(m @ t); cut = (p[0] > end - 0.05 + 0.16 * F(V(p[1] * 9, p[2] * 9, 4), 3)) if torn and r_ > 0.06 else face > 0.62; q = V(p[0] * 0.13, p[1], p[2])
            if cut or (face > 0.62 and r_ < 0.06): kind[i] = 2; rr = math.hypot(p[1] - 0.11, p[2]); o[i] = p + m * (0.011 * F(q * 42, 4) + 0.004 * F(q * 130, 2)) - (t * (m @ t) * 0.07 * max(0.0, 1 - rr / 0.11) * (1 + 0.8 * F(p * 14, 3)) if not torn or p[0] < 0 else 0); continue
            gone = F(V(p[0] * 1.3, p[1] * 3.6, p[2] * 3.6) + seed, 4); k = min(1.0, max(0.0, (gone - 0.13) / 0.03)); kind[i] = k > 0.5; g = min(1.0, max(0.0, (m[1] - 0.2) / 0.5)) * min(1.0, max(0.0, (F(p * 4.6 + 2.7, 4) + 0.02) / 0.2)); big = F(q * 17 + 3.1); ridge = 1 - 2.2 * abs(F(q * 27 + V(0, big, big) * 0.35, 3)); bark = 0.006 + 0.009 * max(-1.0, ridge) + 0.005 * F(p * 55, 3); wood = -0.006 + 0.0045 * F(q * 48, 4) + 0.0016 * F(q * 150, 2) - 0.012 * max(0.0, 1 - 12 * abs(F(q * 11 + 9, 2))); o[i] = p + m * lerp(lerp(bark, wood, k), 0.011 + 0.006 * F(p * 55, 4), g * (1 - 0.6 * k))
        o[:, 1] = np.minimum(o[:, 1], TOP); part = [[], [], []]; [part[max(kind[i] for i in q)].append(q) for q in f]
        for name, q in zip(('log', 'rot', 'split'), part): put(name, o, q)
        for g in fungus: shelf(*g, True)
        return
    q = kit.Q; most = TRIS['log'][q]; G = [shelf(*g, False) for g in fungus[:(9, 4, 0)[q]]]; put('log', *fewer(v, f, most - sum(len(g[1]) for g in G))); [put('shelf', *g) for g in G]

def parts():
    for k, make, a in (('root_a', root, (4, 7)), ('root_b', root, (9, 5)), ('stone_a', stone, (3, 5, 1.35)), ('stone_b', stone, (8, 3, 0.95)), ('stone_c', stone, (15, 6, 1.1)), ('twigs_a', twigs, (12,)), ('twigs_b', twigs, (31,)), ('branch_a', branch, (5, 2.8)), ('branch_b', branch, (14, 2.2)), ('log_a', log, (6, 3.3)), ('log_b', log, (11, 3.9, True))):
        with joint(k): make(*a)
def build(): parts(); return kit.finish(smooth=180)

# ---- what they're made of ------------------------------------------------------------------------------------------------------
MOSS = ((0.055, 0.072, 0.034), (0.121, 0.145, 0.068))   # deep, and at its tips
def paints(P):
    works.paints(P)
    if hasattr(P, 'wood_'): return
    P.wood_ = base_ = P.surface
    def grain(t): return t.noise(1.0, 5, 0.68, t.pos((26, 26, 26)), 0.5), t.noise(120, 4, 0.7), t.noise(2.6, 4, 0.6)
    def mossy(t, wide, less=0.0):
        """(where moss grows: in patches, sooner on what faces up; its colour; its tips)"""
        m1, m2, tips = t.noise(4.2, 5, 0.7), t.noise(34, 5, 0.75), t.noise(230, 3, 0.8); k = t.step(t.add(t.add(t.mul(t.m('SUBTRACT', m1, 0.5), 2.6), t.mul(t.m('SUBTRACT', m2, 0.5), 1.0)), t.mul(t.step(t.up(), 0.1, 0.9), 0.62)), 0.56 + less, 0.72 + less); g = t.mix(t.sat(t.add(t.mul(tips, 0.9), t.mul(t.m('SUBTRACT', wide, 0.75), 0.6))), *MOSS); return k, t.mix(t.mul(t.step(m1, 0.55, 0.75), 0.35), g, (0.142, 0.136, 0.078)), tips
    def soil(t, big, c, much=0.75): return t.mix(t.mul(t.step(t.add(t.height(), t.mul(t.m('SUBTRACT', big, 0.5), 0.12)), 0.05, -0.03), much), c, (0.07, 0.052, 0.036))
    def surface(t, n):
        if n == 'stone':
            a, b, f, s_, ao, wide = t.noise(5, 6, 0.7), t.noise(17, 5, 0.7), t.noise(75, 5, 0.75), t.noise(260, 3, 0.8), t.ao(0.02), t.ao(0.09); c = t.mix(t.step(t.add(t.mul(a, 0.6), t.mul(b, 0.4)), 0.36, 0.64), (0.115, 0.11, 0.1), (0.235, 0.228, 0.208)); c = t.mix(1.0, c, t.add(0.72, t.mul(s_, 0.56)), 'MULTIPLY'); c = t.mix(t.mul(t.step(f, 0.55, 0.78), 0.4), c, (0.075, 0.07, 0.062)); c = t.mix(t.mul(t.step(ao, 0.92, 0.45), 0.7), c, (0.045, 0.04, 0.033)); c = t.mix(t.mul(t.edge(0.004), 0.3), c, (0.32, 0.31, 0.285))
            c = t.mix(t.mul(t.step(t.add(t.noise(13, 5, 0.75), t.mul(f, 0.12)), 0.64, 0.69), 0.6), c, (0.34, 0.355, 0.3)); c = t.mix(t.mul(t.step(t.noise(19, 5, 0.75), 0.67, 0.71), 0.55), c, (0.27, 0.2, 0.075)); c = soil(t, a, c, 0.8); k, g, tips = mossy(t, wide, 0.02); return t.mix(k, c, g), 0.0, t.lerp(k, t.add(0.68, t.mul(f, 0.2)), 0.95), 0.0, t.lerp(k, t.add(t.mul(f, 0.7), t.mul(s_, 0.5)), t.mul(tips, 2.6))
        if n in ('log', 'rot', 'split'):
            a, f, big = grain(t); ao, wide = t.ao(0.02), t.ao(0.09); fib = t.noise(1.0, 5, 0.7, t.pos((5, 85, 85)), 0.4)
            if n == 'log': c = t.mix(t.step(a, 0.32, 0.7), (0.075, 0.056, 0.041), (0.165, 0.132, 0.1)); c = t.mix(t.mul(t.step(t.noise(24, 5, 0.75), 0.6, 0.68), 0.5), c, (0.26, 0.28, 0.225))
            else: c = t.mix(t.step(fib, 0.3, 0.7), (0.118, 0.085, 0.057), (0.25, 0.198, 0.145) if n == 'rot' else (0.33, 0.235, 0.145)); c = t.mix(t.mul(t.step(big, 0.45, 0.7), 0.5), c, (0.16, 0.13, 0.1)); c = t.mix(t.mul(t.step(t.noise(8, 5, 0.7), 0.56, 0.7), 0.45), c, (0.085, 0.05, 0.03))
            c = t.mix(t.mul(t.step(f, 0.55, 0.8), 0.35), c, (0.045, 0.034, 0.025)); c = t.mix(t.mul(t.step(ao, 0.92, 0.45), 0.85), c, (0.03, 0.022, 0.016)); c = t.mix(t.mul(t.edge(0.004), 0.3), c, (0.27, 0.22, 0.165)); c = soil(t, big, c); k, g, tips = mossy(t, wide, dict(log=-0.12, rot=0.06, split=0.3)[n]); return t.mix(k, c, g), 0.0, t.lerp(k, 0.88, 0.95), 0.0, t.lerp(k, t.add(t.mul(a if n == 'log' else fib, 1.2), t.mul(f, 0.9)), t.mul(tips, 2.6))
        if n == 'shelf': f, b, r = t.noise(60, 4, 0.7), t.noise(11, 4, 0.6), t.geo('Random Per Island'); c = t.mix(t.step(b, 0.35, 0.65), (0.105, 0.066, 0.04), (0.245, 0.175, 0.11)); c = t.mix(1.0, c, t.add(0.75, t.mul(r, 0.5)), 'MULTIPLY'); c = t.mix(t.mul(t.step(f, 0.55, 0.75), 0.4), c, (0.3, 0.25, 0.18)); return t.mix(t.mul(t.step(t.ao(0.01), 0.9, 0.5), 0.5), c, (0.05, 0.035, 0.025)), 0.0, 0.72, 0.0, t.mul(f, 0.4)
        if n == 'rim': f = t.noise(90, 4, 0.7); return t.mix(f, (0.4, 0.335, 0.235), (0.56, 0.505, 0.4)), 0.0, 0.78, 0.0, t.mul(f, 0.4)
        if n == 'limb':
            a, f, big = grain(t); ao = t.ao(0.012); w = t.mix(t.step(a, 0.3, 0.7), (0.16, 0.14, 0.115), (0.3, 0.275, 0.235)); bark = t.mix(t.step(f, 0.35, 0.7), (0.075, 0.056, 0.042), (0.165, 0.135, 0.105)); k = t.step(t.add(t.noise(6, 5, 0.72), t.mul(f, 0.06)), 0.535, 0.56); c = t.mix(k, w, bark); c = t.mix(t.mul(t.step(ao, 0.9, 0.4), 0.7), c, (0.045, 0.035, 0.027)); c = t.mix(t.mul(t.step(t.noise(26, 4, 0.7), 0.63, 0.69), 0.45), c, (0.3, 0.32, 0.26))
            m, g, tips = mossy(t, ao, 0.2); return t.mix(t.mul(m, 0.85), c, g), 0.0, 0.86, 0.0, t.add(t.add(t.mul(a, 0.7), t.mul(f, 0.7)), t.mul(k, 1.6))
        if n == 'root':
            a, f, big = grain(t); ao, wide = t.ao(0.02), t.ao(0.09); c = t.mix(t.step(a, 0.32, 0.7), (0.115, 0.092, 0.07), (0.205, 0.175, 0.14)); c = t.mix(t.mul(t.step(big, 0.42, 0.7), 0.5), c, (0.15, 0.145, 0.125)); c = t.mix(t.mul(t.step(f, 0.55, 0.8), 0.35), c, (0.06, 0.045, 0.034)); c = t.mix(t.mul(t.step(ao, 0.92, 0.45), 0.8), c, (0.04, 0.03, 0.022)); c = t.mix(t.mul(t.edge(0.004), 0.35), c, (0.27, 0.24, 0.2))
            c = soil(t, big, c)   # (the soil on what lies at the ground)
            k, g, tips = mossy(t, wide)
            return t.mix(k, c, g), 0.0, t.lerp(k, t.add(0.8, t.mul(f, 0.12)), 0.95), 0.0, t.lerp(k, t.add(t.mul(a, 1.2), t.mul(f, 1.1)), t.mul(tips, 2.6))
        if n in ('stick', 'flake'):
            a, f, big = grain(t); r = t.geo('Random Per Island'); ao = t.ao(0.012); c = t.mix(t.step(a, 0.3, 0.7), (0.095, 0.072, 0.053), (0.2, 0.165, 0.13)); c = t.mix(1.0, c, t.add(0.7, t.mul(r, 0.65)), 'MULTIPLY'); c = t.mix(t.mul(t.step(f, 0.52, 0.75), 0.4), c, (0.055, 0.042, 0.032)); c = t.mix(t.mul(t.step(ao, 0.9, 0.4), 0.7), c, (0.035, 0.027, 0.02))
            c = t.mix(t.mul(t.mul(t.step(t.noise(9, 5, 0.75), 0.54, 0.66), t.step(t.up(), 0.0, 0.7)), 0.8 if n == 'stick' else 0.45), c, t.mix(f, *MOSS)); c = t.mix(t.mul(t.step(t.noise(30, 4, 0.7), 0.63, 0.7), 0.5), c, (0.3, 0.32, 0.26)); return c, 0.0, 0.88, 0.0, t.add(t.mul(a, 0.8), t.mul(f, 1.0))   # (a little moss, a little lichen)
        if n == 'bare': a, f, big = grain(t); r = t.geo('Random Per Island'); c = t.mix(t.step(a, 0.3, 0.7), (0.24, 0.205, 0.16), (0.34, 0.305, 0.25)); c = t.mix(1.0, c, t.add(0.7, t.mul(r, 0.45)), 'MULTIPLY'); c = t.mix(t.mul(t.step(f, 0.6, 0.75), 0.5), c, (0.1, 0.08, 0.06)); return c, 0.0, 0.8, 0.0, t.mul(f, 0.5)
        if n == 'inner': f = t.noise(80, 5, 0.7); r = t.geo('Random Per Island'); c = t.mix(1.0, t.mix(f, (0.12, 0.078, 0.048), (0.225, 0.155, 0.1)), t.add(0.75, t.mul(r, 0.4)), 'MULTIPLY'); return t.mix(t.mul(t.step(t.ao(0.01), 0.9, 0.5), 0.6), c, (0.06, 0.04, 0.025)), 0.0, 0.85, 0.0, t.mul(f, 0.7)
        return base_(t, n)
    P.surface = surface
def dress(P, give=None): paints(P); P.WIDE = 0.0; P.dress(give)
PLAIN = dict(works.PLAIN, root=(0.17, 0.15, 0.1, 0.9, 0), stick=(0.15, 0.12, 0.09, 0.9, 0), bare=(0.28, 0.24, 0.19, 0.8, 0), inner=(0.25, 0.16, 0.09, 0.85, 0), flake=(0.15, 0.12, 0.09, 0.9, 0), stone=(0.18, 0.175, 0.16, 0.8, 0), limb=(0.22, 0.19, 0.16, 0.86, 0), log=(0.12, 0.095, 0.07, 0.9, 0), rot=(0.2, 0.145, 0.095, 0.9, 0), split=(0.24, 0.17, 0.1, 0.9, 0), shelf=(0.18, 0.125, 0.08, 0.75, 0), rim=(0.48, 0.42, 0.32, 0.78, 0))
FLOOR, CAMO = 0.0, 'vael'
VIEWS = {k: ((5.0 * i + (0.7 if k[0] in 'bl' else 1.1), 1.35, 2.9 if k[0] in 'bl' else 1.9), (5.0 * i, 0.06, 0), 30 if k[0] in 'bl' else 34) for i, k in enumerate(NAMES)}; VIEWS['log_b_end'] = ((52.6, 0.8, 1.0), (51.5, 0.08, 0), 32); VIEWS['log_a_end'] = ((43.4, 0.6, 1.3), (44.0, 0.08, 0), 34)
def assemble(by, B):
    for i, j in enumerate(NAMES):
        for o in by.get(j, ()): o.matrix_world = B @ at((5.0 * i, 0, 0)) @ B.inverted()
if __name__ == '__main__': works.save(build)
