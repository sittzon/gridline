"""The vehicles' modelling kit: what the full-detail originals (tank.py) are made of - bevelled plates, turned and swept
parts, bolts, welds, hinges, straps, canvas. Everything is given in the game's coordinates (x right, y up, z back: -Z is
forward, metres) and gathered by moving part ("joint") and material; finish() makes one Blender object of each (Blender's
own axes: x, -z, y), so what the game moves apart stays apart."""
import bpy, bmesh, math, random
import numpy as np
from mathutils import Vector, Matrix, noise, geometry

BINS, JOINT = {}, ['hull']
R = random.Random(4)

# ---- the game's levels --------------------------------------------------------------------------------------------------
# Q None: the original, everything modelled. Q 0, 1, 2: the same calls give the game's full, middle and far mesh - round
# things with fewer sides, ways with fewer bends, no rounded edges, and nothing at all of what's small (DROP: metres
# across) or lies thin on another part (THIN: metres thick): that is baked into the sheet from the original. low.py
# unwraps them; each call is a part of its own (PARTS), so the left side can take the right's place on the sheet
Q = None
DROP, THIN, LINE, TOL = (0.045, 0.15, 0.42), (0.0165, 0.036, 0.09), (0.0055, 0.0125, 0.045), (0.0035, 0.011, 0.03)
PARTS, SIDES, STAND, OWN, STAMP, ALIKE = [], [], [0], [0], [None], []
class stand:   # with stand(): thin plates standing free, kept at every level (stand(1): but the far one)
    def __init__(s, upto=2): s.q = upto
    def __enter__(s): STAND.append(1 if Q is not None and Q <= s.q else STAND[-1])
    def __exit__(s, *a): STAND.pop()
class own:   # with own(): what's made inside differs left and right (lettering): a place of its own on the sheet for each side
    def __enter__(s): OWN.append(1)
    def __exit__(s, *a): OWN.pop()
def hi(): return Q is None   # detail for the bake alone
def small(size, thick=None):
    """whether a level leaves out a part of these measures"""
    if Q is None: return False
    e = sorted(abs(x) for x in size)
    return e[-1] < DROP[Q] or e[1] < LINE[Q] * 1.6 or (not STAND[-1] and (e[0] if thick is None else thick) < THIN[Q])
ROUND = 1.0   # the full level's sides, times this (a vehicle's own: ROUND in its script)
CAPS = 0.0   # what's turned is closed at the lighter levels where it ends open, up to this radius: what filled it may be left out there (CAPS in the script; not inside stand())
def sides(r, n):
    if Q is None: return n
    return max((5, 4, 3)[Q], min(n, round((9 + r * 56, 6 + r * 30, 4 + r * 14)[Q] * (ROUND if Q == 0 else 1.0))))
def rdp(P, tol):   # a line with the points it can do without taken out
    if len(P) < 3: return list(P)
    a, b = Vector(P[0]), Vector(P[-1]); d = b - a; L = d.length; k, m = 0, -1.0
    for i in range(1, len(P) - 1):
        v = Vector(P[i]) - a; h = (v - d * (v.dot(d) / (L * L))).length if L > 1e-9 else v.length
        if h > m: k, m = i, h
    return [P[0], P[-1]] if m <= tol else rdp(P[:k + 1], tol)[:-1] + rdp(P[k:], tol)

class joint:   # with joint('turret'): ...
    def __init__(s, name): s.name = name
    def __enter__(s): JOINT.append(s.name)
    def __exit__(s, *a): JOINT.pop()

XF = [Matrix.Identity(4)]
class frame:   # with frame(M): what's made inside is given in M's own axes
    def __init__(s, M): s.M = M
    def __enter__(s): XF.append(XF[-1] @ s.M)
    def __exit__(s, *a): XF.pop()
class side(frame):   # the right side's parts (x > 0), laid on the left as their mirror image for sx -1
    def __init__(s, sx): super().__init__(Matrix.Diagonal((sx, 1, 1, 1))); s.sx = sx
    def __enter__(s): super().__enter__(); s.at = len(PARTS)
    def __exit__(s, *a): super().__exit__(); SIDES.append((JOINT[-1], s.sx, s.at, len(PARTS)))

class alike:   # with alike('receiver'): what several joints have in just the same way and place (two guns' receivers): on the levels it's on the sheet once, where the first has it
    def __init__(s, key): s.key = key
    def __enter__(s): s.at = len(PARTS)
    def __exit__(s, *a): ALIKE.append((s.key, s.at, len(PARTS)))

def put(mat, verts, faces, M=None):
    v = np.asarray(verts, np.float64).reshape(-1, 3); X = XF[-1] if M is None else XF[-1] @ M
    m = np.array(X); v = v @ m[:3, :3].T + m[:3, 3]
    if np.linalg.det(m[:3, :3]) < 0: faces = [tuple(f)[::-1] for f in faces]
    if Q is not None:
        PARTS.append(dict(joint=JOINT[-1], mat=mat, v=v, f=[tuple(f) for f in faces], own=OWN[-1], stamp=STAMP[-1] and (*STAMP[-1], mat, len(faces)), M=X)); return
    b = BINS.setdefault((JOINT[-1], mat), [[], [], 0])
    b[0].append(v); o = b[2]
    b[1].extend([tuple(i + o for i in f) for f in faces]); b[2] += len(v)

def put_bm(mat, bm, M=None, free=True):
    bm.verts.ensure_lookup_table(); bm.verts.index_update()
    put(mat, [v.co[:] for v in bm.verts], [tuple(v.index for v in f.verts) for f in bm.faces], M)
    if free: bm.free()

def rx(a): return Matrix.Rotation(a, 4, 'X')
def ry(a): return Matrix.Rotation(a, 4, 'Y')
def rz(a): return Matrix.Rotation(a, 4, 'Z')
def at(p, rot=None): return Matrix.Translation(Vector(p)) @ (rot if rot is not None else Matrix.Identity(4))
def along(p, n, roll=0.0, up=(0, 1, 0)):
    """a frame at p whose Z runs along n"""
    n = Vector(n).normalized(); u = Vector(up)
    if abs(n.dot(u)) > 0.95: u = Vector((0, 0, 1)) if abs(n.z) < 0.9 else Vector((1, 0, 0))
    x = u.cross(n).normalized(); y = n.cross(x)
    return Matrix.Translation(Vector(p)) @ Matrix((x, y, n)).transposed().to_4x4() @ rz(roll)

# ---- solids -----------------------------------------------------------------------------------------------------
_boxes = {}
def box(mat, c, s, b=0.006, rot=None, fn=None, seg=2):
    """a box, its edges rounded by b; fn moves the unit cube's corners (x, y, z in -.5..5) first"""
    if small(s): return
    if Q is not None: b = 0.0
    b = min(b, min(s) * 0.45); key = (tuple(round(x, 5) for x in s), round(b, 5), seg)
    if fn is None and key in _boxes: v, f = _boxes[key]
    else:
        bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0)
        for vv in bm.verts:
            p = vv.co if fn is None else Vector(fn(*vv.co)); vv.co = (p[0] * s[0], p[1] * s[1], p[2] * s[2])
        if b > 1e-5: bmesh.ops.bevel(bm, geom=bm.edges[:], offset=b, segments=seg, profile=0.5, affect='EDGES', clamp_overlap=True)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.verts.index_update()
        v, f = [x.co[:] for x in bm.verts], [tuple(x.index for x in q.verts) for q in bm.faces]; bm.free()
        if fn is None: _boxes[key] = (v, f)
    put(mat, v, f, at(c, rot))

def prism(mat, poly, axis, a0, a1, b=0.004, seg=2, holes=(), M=None, marks=()):
    """an outline (2D points; 'x': (z, y), 'y': (x, z), 'z': (x, y)) pushed from a0 to a1 along the axis; holes are outlines too.
    marks: rectangles (u0, u1, v0, v1) of its face at a1, where lettering lies: on the levels each is a piece of its own, left and right (own)"""
    if Q is not None:
        w = max(p[0] for p in poly) - min(p[0] for p in poly); l = max(p[1] for p in poly) - min(p[1] for p in poly)
        if small((w, l, a1 - a0)): return
        b, holes = 0.0, (); q = rdp([(*p, 0) for p in poly] + [(*poly[0], 0)], TOL[Q])[:-1]; poly = [p[:2] for p in q] if len(q) > 2 else poly
    def p3(p, h): return {'x': (h, p[1], p[0]), 'y': (p[0], h, p[1]), 'z': (p[0], p[1], h)}[axis]
    bm = bmesh.new()
    if not holes:
        bm.faces.new([bm.verts.new(p3(p, a0)) for p in poly])
    else:
        es = []
        for ring in (poly, *holes):
            vs = [bm.verts.new(p3(p, a0)) for p in ring]; es += [bm.edges.new((vs[i], vs[(i + 1) % len(vs)])) for i in range(len(vs))]
        bmesh.ops.triangle_fill(bm, use_beauty=True, use_dissolve=False, edges=es)
    rim = [e for e in bm.edges if len(e.link_faces) == 1]
    d = Vector(p3((0, 0), a1 - a0)) - Vector(p3((0, 0), 0))
    geo = bmesh.ops.extrude_face_region(bm, geom=bm.faces[:])['geom']
    bmesh.ops.translate(bm, vec=d, verts=[g for g in geo if isinstance(g, bmesh.types.BMVert)])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if b > 1e-5:
        ed = [e for e in bm.edges if len(e.link_faces) == 2 and e.calc_face_angle(0) > math.radians(28)]
        bmesh.ops.bevel(bm, geom=ed, offset=b, segments=seg, profile=0.5, affect='EDGES', clamp_overlap=True)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if Q is not None and marks: return marked(mat, bm, 'xyz'.index(axis), a1, [[p3(p, a1) for p in ((a, c), (b_, c), (b_, d), (a, d))] for a, b_, c, d in marks], M)
    put_bm(mat, bm, M)
def marked(mat, bm, k, h, R, M):
    """a level's plate with rectangles R cut out of its flat face at h along the axis k, each put as a piece of its own"""
    bm.verts.ensure_lookup_table(); bm.verts.index_update(); v = [x.co.copy() for x in bm.verts]; cap = [f for f in bm.faces if all(abs(x.co[k] - h) < 1e-6 for x in f.verts)]
    if len(cap) != 1: raise SystemExit(f'{mat} plate: {len(cap)} faces to cut its marks from')
    n = cap[0].normal.copy(); fs = [tuple(x.index for x in f.verts) for f in bm.faces if f is not cap[0]]; loop = [x.index for x in cap[0].verts]; bm.free()
    turn = lambda q: q if (v[q[1]] - v[q[0]]).cross(v[q[2]] - v[q[0]]).dot(n) > 0 else q[::-1]
    at_ = [list(range(len(v) + 4 * i, len(v) + 4 * i + 4)) for i in range(len(R))]; v += [Vector(p) for r in R for p in r]; flat = [i for l in (loop, *at_) for i in l]
    T = [turn(tuple(flat[i] for i in t)) for t in geometry.tessellate_polygon([[v[i] for i in l] for l in (loop, *at_)])]; d2 = lambda i: Vector([c for a, c in enumerate(v[i]) if a != k]); E = lambda l: list(zip(l, l[1:] + l[:1]))
    if any(geometry.intersect_line_line_2d(d2(a), d2(b), d2(c), d2(d)) for l, q in ((l, q) for i, q in enumerate(at_) for l in (loop, *at_[:i])) for a, b in E(l) for c, d in E(q)): raise SystemExit(f'{mat} plate at {h:.2f}: a mark reaches over its edge or another one')
    put(mat, [p[:] for p in v[:len(v) - 4 * len(R)]] + [p[:] for r in R for p in r], fs + T, M)
    for q in at_:
        with own(): put(mat, [v[i][:] for i in q], [tuple(q.index(i) for i in turn(tuple(q)))], M)

def loft(mat, st, b=0.012, seg=3, angle=22, M=None):
    """a hull of stations [(z, [(x, y), ...]), ...], every edge sharper than angle rounded"""
    if Q is not None: b = 0.0
    bm = bmesh.new(); rows = [[bm.verts.new((x, y, z)) for x, y in poly] for z, poly in st]; n = len(rows[0])
    for a, c in zip(rows, rows[1:]):
        for i in range(n): bm.faces.new((a[i], a[(i + 1) % n], c[(i + 1) % n], c[i]))
    bm.faces.new(rows[0]); bm.faces.new(rows[-1])
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.dissolve_limit(bm, angle_limit=math.radians(1.5), verts=bm.verts, edges=bm.edges)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if b > 1e-5:
        ed = [e for e in bm.edges if len(e.link_faces) == 2 and e.calc_face_angle(0) > math.radians(angle)]
        bmesh.ops.bevel(bm, geom=ed, offset=b, segments=seg, profile=0.5, affect='EDGES', clamp_overlap=True)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    put_bm(mat, bm, M)

def lathe(mat, prof, M=None, n=32, turn=0.0, wob=None):
    """a profile [(r, h), ...] turned round Z (r 0 closes an end; otherwise it's left open there)"""
    if Q is not None:
        rm = max(r for r, h in prof); hs = [h for r, h in prof]
        if small((rm * 2, rm * 2, max(hs) - min(hs)), max(hs) - min(hs)): return
        q = rdp([(r, h, 0) for r, h in prof], TOL[Q]); prof = [p[:2] for p in q]; n = sides(rm, n)
        if CAPS and not STAND[-1]: prof = ([(0, prof[0][1])] if 1e-6 < prof[0][0] <= CAPS else []) + prof + ([(0, prof[-1][1])] if 1e-6 < prof[-1][0] <= CAPS else [])
    lathe_as(mat, prof, M, n, turn, wob)
def lathe_as(mat, prof, M=None, n=32, turn=0.0, wob=None):   # (the profile and the sides as they're given, at any level)
    v, f, rows = [], [], []
    for r, h in prof:
        if r < 1e-6: rows.append([len(v)]); v.append((0, 0, h)); continue
        rows.append(list(range(len(v), len(v) + n)))
        for i in range(n):
            a = turn + i / n * math.tau; k = r if wob is None else r + wob(a, r, h)
            v.append((math.cos(a) * k, math.sin(a) * k, h))
    for a, c in zip(rows, rows[1:]):
        if len(a) == 1 and len(c) == 1: continue
        for i in range(n):
            j = (i + 1) % n
            if len(a) == 1: f.append((a[0], c[j], c[i]))
            elif len(c) == 1: f.append((a[i], a[j], c[0]))
            else: f.append((a[i], a[j], c[j], c[i]))
    if (prof[0][0] < 1e-6) != (prof[-1][0] < 1e-6) and prof[-1][1] < prof[0][1] - 1e-6: f = [q[::-1] for q in f]   # (a cap laid toward -Z: its outside still out)
    bm = bmesh.new(); vs = [bm.verts.new(p) for p in v]
    for q in f: bm.faces.new([vs[i] for i in q])
    if len(rows[0]) == 1 and len(rows[-1]) == 1: bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    put_bm(mat, bm, M)

def cyl(mat, p0, p1, r0, r1=None, n=24, b=0.004):
    p0, p1 = Vector(p0), Vector(p1); L = (p1 - p0).length; r1 = r0 if r1 is None else r1; b = min(b, L * 0.4, min(r0, r1) * 0.6)
    k = b * 0.293
    lathe(mat, [(0, 0), (r0 - b, 0), (r0 - k, k), (r0, b), (r1, L - b), (r1 - k, L - k), (r1 - b, L), (0, L)], along(p0, p1 - p0), n)

def ring(mat, c, n, R_, r, a=40, b=10):   # a torus round the way n
    if Q is not None:
        if r < LINE[Q] or R_ * 2 < DROP[Q]: return
        a, b = sides(R_, a), (4, 3, 3)[Q]
    v = [((R_ + r * math.cos(j / b * math.tau)) * math.cos(i / a * math.tau), (R_ + r * math.cos(j / b * math.tau)) * math.sin(i / a * math.tau), r * math.sin(j / b * math.tau)) for i in range(a) for j in range(b)]
    put(mat, v, [(i * b + j, ((i + 1) % a) * b + j, ((i + 1) % a) * b + (j + 1) % b, i * b + (j + 1) % b) for i in range(a) for j in range(b)], along(c, n))

def ball(mat, c, r, n=16):
    r = (r, r, r) if isinstance(r, (int, float)) else r
    lathe(mat, [(math.sin(i / (n // 2) * math.pi), -math.cos(i / (n // 2) * math.pi)) for i in range(n // 2 + 1)], Matrix.Translation(Vector(c)) @ Matrix.Diagonal((*r, 1)), n)

# ---- things swept along a way -------------------------------------------------------------------------------------
def fillet(pts, r, k=5, closed=False):
    """a way through the points with its corners rounded by r"""
    P = [Vector(p) for p in pts]; out = []; n = len(P)
    for i, p in enumerate(P):
        if not closed and i in (0, n - 1): out.append(p); continue
        a, c = P[i - 1] - p, P[(i + 1) % n] - p; la, lc = a.length, c.length; a.normalize(); c.normalize()
        ang = a.angle(c); d = min(r / max(math.tan(ang / 2), 1e-3), la * 0.49, lc * 0.49)
        if ang > math.pi - 0.02: out.append(p); continue
        for j in range(k + 1):
            t = j / k; out.append((p + a * d) * (1 - t) ** 2 + p * 2 * t * (1 - t) + (p + c * d) * t * t)
    return out

def resample(P, step, closed=False):
    P = [Vector(p) for p in P] + ([Vector(P[0])] if closed else []); L = [0.0]
    for a, b in zip(P, P[1:]): L.append(L[-1] + (b - a).length)
    n = max(2, round(L[-1] / step)); out, k = [], 0
    for i in range(n + (0 if closed else 1)):
        s = L[-1] * i / n
        while k < len(P) - 2 and L[k + 1] < s: k += 1
        t = (s - L[k]) / max(L[k + 1] - L[k], 1e-9); out.append(P[k].lerp(P[k + 1], min(1, t)))
    return out

def frames(P, closed=False, up=None):
    n = len(P); T = [((P[(i + 1) % n] if closed or i < n - 1 else P[i]) - (P[i - 1] if closed or i > 0 else P[i])).normalized() for i in range(n)]
    u = Vector(up) if up is not None else (Vector((0, 1, 0)) if abs(T[0].y) < 0.9 else Vector((1, 0, 0))); out = []
    for i, t in enumerate(T):
        if up is not None: u = Vector(up)
        x = u.cross(t)
        x = x.normalized() if x.length > 1e-5 else out[-1][0]
        y = t.cross(x).normalized(); out.append((x, y)); u = y
    return out

def sweep(mat, P, sec, closed=False, caps=True, up=None, scale=None, M=None):
    """a section [(x, y), ...] carried along P; scale(i) its size there"""
    if Q is not None:
        w = max(p[0] for p in sec) - min(p[0] for p in sec); h = max(p[1] for p in sec) - min(p[1] for p in sec); L = sum((Vector(b) - Vector(a)).length for a, b in zip(P, P[1:]))
        if min(w, h) < LINE[Q] * 2 or L < DROP[Q] * 1.4: return
        n = (6 if w > 0.05 else 5 if w > 0.024 else 4, 4 if w > 0.05 else 3, 3)[Q]; scale = None
        sec = circ(w / 2, n) if abs(w - h) < 0.2 * w else [(-w / 2, -h / 2), (w / 2, -h / 2), (w / 2, h / 2), (-w / 2, h / 2)]
        P = rdp([Vector(p) for p in P], TOL[Q]) if not closed else P
    P = [Vector(p) for p in P]; F = frames(P, closed, up); m = len(sec); v, f = [], []
    for i, (p, (x, y)) in enumerate(zip(P, F)):
        k = scale(i) if scale else 1.0
        v += [(p + x * a * k + y * b * k)[:] for a, b in sec]
    n = len(P)
    for i in range(n if closed else n - 1):
        a, c = i * m, ((i + 1) % n) * m; f += [(a + j, a + (j + 1) % m, c + (j + 1) % m, c + j) for j in range(m)]
    if caps and not closed: f += [tuple(range(m))[::-1], tuple(range((n - 1) * m, n * m))]
    bm = bmesh.new(); vs = [bm.verts.new(p) for p in v]
    for q in f: bm.faces.new([vs[i] for i in q])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); put_bm(mat, bm, M)

def circ(r, n=12, ry_=None): return [(math.cos(i / n * math.tau) * r, math.sin(i / n * math.tau) * (ry_ or r)) for i in range(n)]
def flat(w, h, b=None):   # a strap's or bar's section
    b = min(w, h) * 0.3 if b is None else b; w, h = w / 2, h / 2
    return [(w - b, -h), (w, -h + b), (w, h - b), (w - b, h), (b - w, h), (-w, h - b), (-w, b - h), (b - w, -h)]
def tube(mat, pts, r, bend=0.04, n=12, closed=False): sweep(mat, fillet(pts, bend, 6, closed) if len(pts) > 2 else pts, circ(r, n), closed)
def bar(mat, pts, w, h, bend=0.02, up=(0, 1, 0), closed=False): sweep(mat, fillet(pts, bend, 5, closed) if len(pts) > 2 else pts, flat(w, h), closed, up=up)

def rope(mat, pts, r, bend=0.12, strands=6, lay=0.16, n=6):
    """a steel wire rope: strands laid round a core"""
    if Q is not None: return tube('steel' if mat is None else mat, pts, r, bend)
    P = resample(fillet(pts, bend, 8), 0.011); F = frames(P); rs = r * 0.42; ro = r - rs
    for k in range(strands):
        W = []
        for i, (p, (x, y)) in enumerate(zip(P, F)):
            a = k / strands * math.tau + i * 0.011 / lay * math.tau; W.append(p + x * math.cos(a) * ro + y * math.sin(a) * ro)
        sweep(mat, W, circ(rs, n))
    sweep(mat, P[::3] + [P[-1]], circ(ro, 8))

def weld(pts, w=0.009, mat='paint', closed=False):
    """a weld bead: a run of overlapping scales, never quite even"""
    if Q is not None: return
    P = resample(pts, 0.0065, closed); s = R.random() * 50
    J = [p + Vector((noise.noise((s, i * 0.21, 0)), noise.noise((s, i * 0.21, 5)), noise.noise((s, i * 0.21, 9)))) * w * 0.28 for i, p in enumerate(P)]
    sweep(mat, J, circ(w, 7), closed, scale=lambda i: 0.82 + 0.22 * abs(math.sin(i * math.pi / 2.0 + 0.5)) + 0.16 * noise.noise((s, i * 0.35, 3)))

# ---- fittings -------------------------------------------------------------------------------------------------------
_tmpl = {}
def _t(key, make):
    if key not in _tmpl:
        if Q is not None:
            keep = PARTS[:]; PARTS.clear(); XF.append(Matrix.Identity(4)); make(); XF.pop(); _tmpl[key] = [(p['mat'], p['v'], p['f']) for p in PARTS]; PARTS[:] = keep; return _tmpl[key]
        keep = dict(BINS); BINS.clear(); XF.append(Matrix.Identity(4)); make(); XF.pop(); _tmpl[key] = [(m, np.concatenate(b[0]), list(b[1])) for (_, m), b in BINS.items()]; BINS.clear(); BINS.update(keep)
    return _tmpl[key]
def stamp(key, make, M, swap=None):   # a part made once and put down many times
    for i, (m, v, f) in enumerate(_t(key, make)): STAMP.append((key, i)); put((swap or {}).get(m, m), v, f, M); STAMP.pop()   # (on the levels every one of them takes the first one's place on the sheet)

def bolt(p, n, r=0.013, mat='paint', washer=True):
    """a hexagon bolt's head on its washer, turned anyhow"""
    if Q is not None:   # (the full level keeps the big ones: a head of six sides)
        if Q == 0 and r >= 0.0115: stamp('bolt0', lambda: lathe_as('m', [(1.0, 0.0), (1.0, 1.14), (0, 1.2)], None, 6), along(p, n, R.random() * 6.28) @ Matrix.Scale(r, 4), {'m': mat})
        return
    def make():
        if washer: lathe('m', [(1.5, -0.1), (1.5, 0.2), (1.42, 0.28), (0.9, 0.28)], None, 16)
        lathe('m', [(1.0, 0.1), (1.0, 1.0), (0.88, 1.18), (0, 1.2)], None, 6)
    stamp(('bolt', washer), make, along(p, n, R.random() * 6.28) @ Matrix.Scale(r, 4), {'m': mat})
def bolts(pts, n, r=0.013, mat='paint', washer=True):
    for p in pts: bolt(p, n, r, mat, washer)
def row(a, b, n): a, b = Vector(a), Vector(b); return [a.lerp(b, i / (n - 1)) if n > 1 else a.lerp(b, 0.5) for i in range(n)]
def screw(p, n, r=0.01, mat='paint'):   # a countersunk socket screw
    if Q is not None: return
    def make(): lathe('m', [(1.0, -0.2), (1.0, 0.12), (0.86, 0.24), (0.52, 0.24)], None, 14); lathe('m', [(0.52, 0.24), (0.52, -0.2), (0, -0.2)], None, 6)
    stamp('screw', make, along(p, n, R.random() * 6.28) @ Matrix.Scale(r, 4), {'m': mat})
def rivet(p, n, r=0.008, mat='paint'):
    if Q is not None: return
    def make(): lathe('m', [(1.0, -0.1), (0.92, 0.3), (0.6, 0.6), (0, 0.72)], None, 10)
    stamp('rivet', make, along(p, n) @ Matrix.Scale(r, 4), {'m': mat})
def handle(a, b, n, h=0.05, r=0.008, mat='paint', feet=True):
    """a bent-rod grab handle from a to b standing h off along n, on welded feet"""
    if Q is not None and (Q > 0 or r < 0.0072): return
    a, b, n = Vector(a), Vector(b), Vector(n).normalized(); tube(mat, [a, a + n * h, b + n * h, b], r, h * 0.45, 10)
    if feet:
        for p in (a, b): lathe(mat, [(r * 2.1, 0), (r * 1.7, r * 0.7), (r, r * 1.1)], along(p, n), 12)
def hinge(a, b, n, r=0.012, k=5, mat='paint'):
    """a hinge's barrel from a to b in k knuckles, with its pin's ends"""
    if Q is not None:
        if Q == 0 and r > 0.0115 and (Vector(b) - Vector(a)).length > 0.2: cyl(mat, a, b, r, None, 6)
        return
    a, b = Vector(a), Vector(b); d = (b - a) / k; g = d.normalized() * 0.0012
    for i in range(k): cyl(mat, a + d * i + g, a + d * (i + 1) - g, r, None, 14, 0.0015)
    cyl('gear', a - d.normalized() * 0.006, b + d.normalized() * 0.006, r * 0.5, None, 10, 0.001)
def latch(p, n, down, s=1.0):
    """a toggle latch: base, lever, bail and its hook; n off the face, down the way it's pulled"""
    if Q is not None: return
    M = Matrix.Translation(Vector(p)) @ Matrix((Vector(down).cross(Vector(n)).normalized(), -Vector(down).normalized(), Vector(n).normalized())).transposed().to_4x4() @ Matrix.Scale(s, 4)
    def make():
        box('paint', (0, -0.02, 0.003), (0.036, 0.05, 0.006), 0.0015); box('paint', (0, -0.018, 0.014), (0.026, 0.056, 0.005), 0.002, rx(-0.08))
        box('paint', (0, -0.05, 0.02), (0.026, 0.016, 0.004), 0.0015, rx(0.5)); tube('gear', [(-0.011, -0.012, 0.012), (-0.011, 0.026, 0.012), (0.011, 0.026, 0.012), (0.011, -0.012, 0.012)], 0.0022, 0.005, 6)
        box('paint', (0, 0.032, 0.005), (0.03, 0.022, 0.01), 0.002)
        for x in (-0.012, 0.012): cyl('gear', (x, -0.036, 0.005), (x, -0.036, 0.009), 0.003, None, 8, 0.0008)
    stamp('latch', make, M)
def eye(p, n, side, R_=0.045, r=0.014, mat='paint'):
    """a lifting eye: a forged ring standing on a welded pad"""
    p, n, side = Vector(p), Vector(n).normalized(), Vector(side).normalized()
    ring(mat, p + n * R_ * 0.9, side, R_, r, 28, 10); lathe(mat, [(R_ * 1.15, 0), (R_ * 1.05, 0.008), (R_ * 0.5, 0.013), (0, 0.013)], along(p, n), 20)
def shackle(p, d, w=0.12, r=0.018, L=0.13):
    """a D-shackle on its pin: hanging the way d from p, the pin along x"""
    if Q == 2: return
    p, d = Vector(p), Vector(d).normalized(); x = Vector((w / 2, 0, 0))
    A = [p - x] + [p + d * (L - w / 2) + Vector((-math.cos(t) * w / 2, 0, 0)) + d * math.sin(t) * w / 2 for t in [i / 12 * math.pi for i in range(13)]] + [p + x]
    sweep('gear', A, circ(r, 12))
    for s in (-1, 1): ball('gear', p + x * s, (r * 1.15, r * 1.75, r * 1.75), 14)
    cyl('steel', p - x * 1.42, p + x * 1.5, r * 0.8, None, 14); bolt(p + x * 1.36, (1, 0, 0), r * 0.95); lathe('steel', [(0, 0), (r * 1.3, 0), (r * 1.3, r * 0.6), (0, r * 0.6)], along(p - x * 1.42, (-1, 0, 0)), 14)
def text(mat, s, M, size=0.1, depth=0.0006, font=None):
    """stencilled lettering laid on a face: M's X along the line, Y up it, Z off it"""
    if Q is not None: return
    cu = bpy.data.curves.new('t', 'FONT'); cu.body = s; cu.size = size; cu.align_x = 'CENTER'; cu.align_y = 'CENTER'; cu.resolution_u = 3
    if font: cu.font = font
    ob = bpy.data.objects.new('t', cu); me = bpy.data.meshes.new_from_object(ob)
    put(mat, [(v.co.x, v.co.y, depth) for v in me.vertices], [tuple(p.vertices) for p in me.polygons], M); bpy.data.objects.remove(ob); bpy.data.curves.remove(cu); bpy.data.meshes.remove(me)

# ---- canvas -----------------------------------------------------------------------------------------------------------
def soft(mat, a, b, w, h, e=0.45, straps=(), wr=0.012, up=(0, 1, 0), seed=0, ends=0.18, strap_mat='strap', n=40, sag=0.0, buckle=True):
    """something stuffed or rolled in canvas from a to b, w across and h high: a rounded section (e 1 a circle's, less a
    box's), creased, drawn in where the straps ([0..1 along it]) go round it"""
    a, b = Vector(a), Vector(b); L = (b - a).length; m = max(10, round(L / 0.012)); lv = Q or 0
    if Q is not None: n, m = (12, 8, 5)[Q], max((5, 3, 2)[Q], round(L / (0.09, 0.2, 0.5)[Q])); wr *= (0.8, 0.4, 0.0)[Q]
    t = (b - a).normalized(); u = Vector(up); x = u.cross(t).normalized(); y = t.cross(x)
    def sec(s, k, grow=0.0):
        c, q = math.cos(k), math.sin(k); X = math.copysign(abs(c) ** e, c); Y = math.copysign(abs(q) ** e, q)
        end = 1 - (1 - min(1, min(s, 1 - s) * L / (ends * min(w, h) + 1e-6))) ** 2.6 * 0.55
        cin = 1.0
        for p in straps: cin -= 0.1 * math.exp(-((s - p) * L / 0.035) ** 2)
        P = a + t * (s * L) + x * X * w / 2 * end * cin + y * Y * h / 2 * end * cin - y * sag * 4 * s * (1 - s)
        N = (x * X / w + y * Y / h).normalized()
        q3 = Vector((s * L * 9 + seed * 7.3, X * w * 8, Y * h * 8))
        d = noise.fractal(q3, 0.9, 2.1, 4) * wr
        for p in straps: d += wr * 0.7 * math.sin(k * 13 + seed + p * 9) * math.exp(-((s - p) * L / 0.07) ** 2)   # (gathered at the strap)
        return P + N * (d + grow)
    v, f = [], []
    for i in range(m + 1): v += [sec(i / m, j / n * math.tau)[:] for j in range(n)]
    for i in range(m): f += [(i * n + j, i * n + (j + 1) % n, (i + 1) * n + (j + 1) % n, (i + 1) * n + j) for j in range(n)]
    for s_, base in ((0, 0), (1, m * n)):   # the ends, puckered in
        c = a if s_ == 0 else b; o = len(v)
        for k in ((0.66, 0.3) if Q is None else (0.55,)): v += [(Vector(v[base + j]).lerp(c, 1 - k) + (t if s_ else -t) * (1 - k) * min(w, h) * 0.13 + t * noise.noise((j * 0.6, k * 5, seed)) * wr)[:] for j in range(n)]
        v.append((c + (t if s_ else -t) * min(w, h) * 0.1)[:]); top = len(v) - 1
        for r0, r1 in (((base, o), (o, o + n)) if Q is None else ((base, o),)): f += [(r0 + j, r0 + (j + 1) % n, r1 + (j + 1) % n, r1 + j) for j in range(n)]
        l_ = o + n if Q is None else o; f += [(l_ + j, l_ + (j + 1) % n, top) for j in range(n)]
    bm = bmesh.new(); vs = [bm.verts.new(p) for p in v]
    for q in f: bm.faces.new([vs[i] for i in q])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); put_bm(mat, bm)
    for p in (straps if Q is None else ()):
        P = [sec(p, k / 48 * math.tau, 0.0025) for k in range(48)]; N = [(q - (a + t * (p * L) - y * sag * 4 * p * (1 - p))).normalized() for q in P]; hw = 0.014
        v = [];
        for q, k in zip(P, N): v += [(q - t * hw)[:], (q - t * hw + k * 0.003)[:], (q + t * hw + k * 0.003)[:], (q + t * hw)[:]]
        put(strap_mat, v, [(i * 4 + j, ((i + 1) % 48) * 4 + j, ((i + 1) % 48) * 4 + j + 1, i * 4 + j + 1) for i in range(48) for j in range(3)])
        if buckle:
            k = 9; box('gear', P[k] + N[k] * 0.005, (0.04, 0.034, 0.005), 0.0015, along((0, 0, 0), N[k], 0, t))

def jerry(M, mat='olive'):
    """a 20 l fuel can: pressed sides, three handles, its cap clamped down (0.165 x 0.47 x 0.345, standing on y 0)"""
    def make():
        if Q is not None:
            box('m', (0, 0.215, 0), (0.165, 0.43, 0.345))
            if Q == 0: box('m', (0, 0.448, 0.02), (0.112, 0.04, 0.13)); cyl('m', (0, 0.42, -0.115), (0, 0.468, -0.135), 0.032, None, 8)
            return
        box('m', (0, 0.215, 0), (0.165, 0.43, 0.345), 0.028, None, None, 4)
        for sx in (-1, 1):
            for s in (-1, 1): bar('m', [(sx * 0.083, 0.07, -0.12 * s), (sx * 0.0845, 0.2, -0.03 * s), (sx * 0.0845, 0.25, 0.03 * s), (sx * 0.083, 0.38, 0.12 * s)], 0.026, 0.008, 0.03, up=(1, 0, 0))
        sweep('m', fillet([(0, 0.02, -0.17), (0, 0.42, -0.17), (0, 0.436, -0.13), (0, 0.436, 0.13), (0, 0.42, 0.17), (0, 0.02, 0.17)], 0.03, 5), flat(0.008, 0.016), up=(1, 0, 0))   # the welded seam
        for x in (-0.05, 0, 0.05): tube('m', [(x, 0.428, -0.04), (x, 0.468, -0.03), (x, 0.468, 0.075), (x, 0.428, 0.09)], 0.008, 0.02, 10)
        cyl('m', (0, 0.42, -0.115), (0, 0.462, -0.135), 0.032, None, 20, 0.005); bar('gear', [(0, 0.43, -0.16), (0, 0.472, -0.15), (0, 0.47, -0.1), (0, 0.436, -0.085)], 0.022, 0.005, 0.01, up=(1, 0, 0))
    stamp('jerry', make, M, {'m': mat})
def ammo(M, w=0.155, h=0.19, l=0.28, mat='olive', label='7.62 MM\n200 CTG'):
    """a steel ammunition box standing on y 0: lid, clasp, folding handle, pressed panel"""
    f = bpy.data.fonts[0] if bpy.data.fonts else None
    def make():
        box('m', (0, h * 0.43, 0), (w, h * 0.86, l), 0.005); box('m', (0, h * 0.91, 0), (w + 0.01, h * 0.15, l + 0.008), 0.006)
        for sx in (-1, 1): box('m', (sx * w / 2, h * 0.42, 0), (0.006, h * 0.6, l * 0.8), 0.0028)
        box('gear', (0, h * 0.72, -l / 2 - 0.006), (0.045, h * 0.42, 0.006), 0.002); cyl('gear', (-0.03, h * 0.9, -l / 2 - 0.009), (0.03, h * 0.9, -l / 2 - 0.009), 0.005, None, 10, 0.001)
        tube('gear', [(-0.045, h * 0.995, 0), (-0.045, h + 0.012, 0.008), (0.045, h + 0.012, 0.008), (0.045, h * 0.995, 0)], 0.004, 0.01, 8)
        for sx in (-1, 1): text('stencil', label, Matrix.Translation((sx * (w / 2 + 0.0035), h * 0.42, 0)) @ ry(sx * math.pi / 2), 0.036)
    stamp(('ammo', w, h, l, label), make, M, {'m': mat})

def gpu(scene):
    """Cycles on whatever graphics card there is (Metal on a Mac, CUDA on an NVIDIA one, ...), or on the processor: what it found"""
    p = bpy.context.preferences.addons['cycles'].preferences
    for t in ('METAL', 'CUDA', 'HIP', 'ONEAPI'):
        try: p.compute_device_type = t
        except TypeError: continue   # (a kind this Blender wasn't built with)
        p.get_devices()
        if not any(d.type == t for d in p.devices): continue
        for d in p.devices: d.use = d.type == t
        scene.cycles.device = 'GPU'; return t
    scene.cycles.device = 'CPU'; return 'CPU'

def finish(coll=None, smooth=32):
    """every joint's materials as objects, in Blender's axes, each about its joint's own origin"""
    out = []; coll = coll or bpy.context.scene.collection
    for (j, m), (vs, fs, n) in BINS.items():
        v = np.concatenate(vs); v = np.stack([v[:, 0], -v[:, 2], v[:, 1]], 1)
        me = bpy.data.meshes.new(f'{j}.{m}'); me.from_pydata(v.tolist(), [], fs); me.update()
        me.shade_smooth(); me.set_sharp_from_angle(angle=math.radians(smooth))
        ob = bpy.data.objects.new(f'{j}.{m}', me); ob['joint'] = j; ob['mat'] = m; coll.objects.link(ob); out.append(ob)
    BINS.clear(); return out
