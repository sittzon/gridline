"""What the held weapons' originals are made of, on the vehicles' kit (../vehicles/kit.py) and its chain (low.py, bake.py,
sheet.py, shots.py). Everything here is given in gun space (metres: the bore along -Z, x right, y up; build_models.py's
anchors) and built K times as large, since the chain's tolerances are for things metres long; sheet.py --unit 0.1 brings
the meshes back. An edge's bevel is one flat, hard step (the user's call), never rounded: modelled at the full level too
and the middle one where it's KEEP wide or more, baked below that."""
import sys, os, math
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [p for p in (HERE, os.path.join(HERE, '..', 'vehicles')) if p not in sys.path]
import bpy, bmesh, numpy as np
from mathutils import Vector, Matrix
import kit
from kit import joint, side, frame, stand, own, rx, ry, rz, at, along, hi, row

K, KEEP = 10.0, (0.0008, 0.0036, 9.0)
# what a level leaves out (times K): across, thin, a line, off the line (kit.py's own are a vehicle's)
kit.DROP, kit.THIN, kit.LINE, kit.TOL = (0.022, 0.17, 0.5), (0.0075, 0.05, 0.14), (0.0065, 0.017, 0.07), (0.0025, 0.015, 0.05)
def L(*v): return v[kit.Q or 0]
def keep(b): return 0 if kit.Q is not None and b < KEEP[kit.Q] else b
def S(p): return Vector(p) * K
def up(M): return Matrix.Translation(M.to_translation() * (K - 1)) @ M   # a frame given in metres, at the place it has K times as large

def put_bm(mat, bm, M=None): bmesh.ops.recalc_face_normals(bm, faces=bm.faces); kit.put_bm(mat, bm, M)
def step(bm, b, edges=None, angle=28):   # the one flat step along the edges
    if keep(b) <= 0: return
    e = [x for x in (edges or bm.edges) if x.is_valid and len(x.link_faces) == 2 and x.calc_face_angle(0) > math.radians(angle)]
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bmesh.ops.bevel(bm, geom=e, offset=b * K, segments=1, profile=0.5, affect='EDGES', clamp_overlap=True)

def box(mat, c, s, b=0.0, rot=None, fn=None):
    """a box, its edges cut off by b; fn moves the unit cube's corners (x, y, z in -.5..5) first"""
    if kit.small([x * K for x in s]): return
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts: p = v.co if fn is None else fn(*v.co); v.co = (p[0] * s[0] * K, p[1] * s[1] * K, p[2] * s[2] * K)
    step(bm, min(b, min(s) * 0.45)); put_bm(mat, bm, at(S(c), rot))

def p3(axis, p, h): return {'x': (h, p[1], p[0]), 'y': (p[0], h, p[1]), 'z': (p[0], p[1], h)}[axis]
def plate(mat, poly, axis, a0, a1, b=0.0, holes=(), M=None, only=None):
    """an outline (2D points; 'x': (z, y), 'y': (x, z), 'z': (x, y)) pushed from a0 to a1 along the axis, its edges cut off by
    b (only(edge's middle, metres): which of them); holes: outlines too, for the original alone"""
    w, l = (max(p[k] for p in poly) - min(p[k] for p in poly) for k in (0, 1))
    if kit.small((w * K, l * K, abs(a1 - a0) * K)): return
    if kit.Q is not None:
        holes = (); q = kit.rdp([(p[0] * K, p[1] * K, 0) for p in poly] + [(poly[0][0] * K, poly[0][1] * K, 0)], kit.TOL[kit.Q])[:-1]
        if len(q) > 2: poly = [(p[0] / K, p[1] / K) for p in q]
    bm = bmesh.new(); f = lambda p, h: Vector(p3(axis, p, h)) * K
    if holes:
        es = []
        for ring in (poly, *holes): vs = [bm.verts.new(f(p, a0)) for p in ring]; es += [bm.edges.new((vs[i], vs[(i + 1) % len(vs)])) for i in range(len(vs))]
        bmesh.ops.triangle_fill(bm, use_beauty=True, use_dissolve=False, edges=es)
    else: bm.faces.new([bm.verts.new(f(p, a0)) for p in poly])
    geo = bmesh.ops.extrude_face_region(bm, geom=bm.faces[:])['geom']; bmesh.ops.translate(bm, vec=f((0, 0), a1) - f((0, 0), a0), verts=[g for g in geo if isinstance(g, bmesh.types.BMVert)])
    if holes: bmesh.ops.dissolve_limit(bm, angle_limit=0.01, verts=bm.verts, edges=bm.edges)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    step(bm, b, None if only is None else [e for e in bm.edges if only((e.verts[0].co + e.verts[1].co) / 2 / K)]); put_bm(mat, bm, None if M is None else up(M))

def skin(mat, rings, cap0=True, cap1=True, M=None):
    """closed outlines (3D points, as many in each) joined one to the next: a hull whose steps are given as rings"""
    bm = bmesh.new(); R = [[bm.verts.new(S(p)) for p in r] for r in rings]; n = len(R[0])
    for a, b in zip(R, R[1:]):
        for i in range(n):
            q = [a[i], a[(i + 1) % n], b[(i + 1) % n], b[i]]; u = []
            for v in q:
                if all((v.co - w.co).length > 1e-7 for w in u): u.append(v)
            if len(u) > 2: bm.faces.new(u)
    if cap0: bm.faces.new(R[0])
    if cap1: bm.faces.new(R[-1])
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5); put_bm(mat, bm, None if M is None else up(M))
def cut(w, h, c, x=0.0, y=0.0):   # a rectangle with its corners cut off by c
    w, h = w / 2, h / 2; return [(x + a, y + b) for a, b in ((-w + c, -h), (w - c, -h), (w, -h + c), (w, h - c), (w - c, h), (-w + c, h), (-w, h - c), (-w, -h + c))]
def bar(mat, poly, z0, z1, b=0.0):   # a section (x, y) along the bore, its ends stepped in by b
    cx, cy = (sum(p[k] for p in poly) / len(poly) for k in (0, 1)); w = max(abs(p[0] - cx) for p in poly); h = max(abs(p[1] - cy) for p in poly); n = 1 if z1 > z0 else -1
    b = keep(b); ring = lambda z, k: [(cx + (x - cx) * (1 - k / w), cy + (y - cy) * (1 - k / h), z) for x, y in poly]
    skin(mat, [ring(z0, b), ring(z0 + b * n, 0), ring(z1 - b * n, 0), ring(z1, b)] if b else [ring(z0, 0), ring(z1, 0)])

def turn(mat, prof, p=(0, 0, 0), d=(0, 0, 1), n=32, roll=0.0):   # a profile [(r, h), ...] turned round the way d from p
    kit.lathe(mat, [(r * K, h * K) for r, h in prof], along(S(p), d, roll), n)
def cyl(mat, a, b, r0, r1=None, n=28, c=0.0, c1=None, roll=0.0):
    """a turned bar from a to b, its ends cut off by c (c1: the far one)"""
    a, b = Vector(a), Vector(b); l = (b - a).length; r1 = r0 if r1 is None else r1; c1 = c if c1 is None else c1
    c, c1 = keep(c), keep(c1)
    P = [(0, 0), (r0 - c, 0)] + ([(r0, c)] if c else []) + ([(r1, l - c1)] if c1 else []) + [(r1 - c1, l), (0, l)]; turn(mat, P, a, b - a, n, roll)
def tube(mat, a, b, r, bore, deep, n=28, c=0.0006, inside='dark'):   # a turned bar with a hole `deep` into its far end
    a, b = Vector(a), Vector(b); l = (b - a).length
    if kit.Q is not None and (kit.Q > 0 or bore < 0.004): cyl(mat, a, b, r, None, n, c); return
    turn(mat, [(0, 0), (r - c, 0), (r, c), (r, l - c), (r - c, l), (bore + c * 0.6, l), (bore, l - c * 0.6), (bore, l - deep)], a, b - a, n); turn(inside, [(bore, l - deep + 0.0002), (0, l - deep + 0.0002)], a, b - a, n)
def hoop(mat, c, d, r, R, w, b=0.0, n=40):   # a flat band round the way d: r inside, R outside, w long
    b = keep(b); h = w / 2; P = [(r, -h), (R - b, -h)] + ([(R, -h + b), (R, h - b)] if b else []) + [(R - b, h), (r, h), (r, -h)]
    if kit.small((R * 2 * K, R * 2 * K, w * K), w * K): return
    kit.lathe_as(mat, [(x * K, y * K) for x, y in P], along(S(c), d), n if hi() else kit.sides(R * K, n))
def wire(mat, pts, r, bend=0.006, n=12):   # round, along a way
    kit.tube(mat, [S(p) for p in pts], r * K, bend * K, n)
def strip(mat, pts, w, h, bend=0.004, up_=(1, 0, 0)):   # flat, along a way: w across `up_`'s side, h thick
    kit.sweep(mat, kit.fillet([S(p) for p in pts], bend * K, 5) if len(pts) > 2 else [S(p) for p in pts], [(-h / 2 * K, -w / 2 * K), (h / 2 * K, -w / 2 * K), (h / 2 * K, w / 2 * K), (-h / 2 * K, w / 2 * K)], up=up_)

# ---- for the original alone: the levels have them on the sheet
def capscrew(mat, p, d, r=0.0022, h=0.0012, sink=0.0):   # a socket screw's head: h proud of the face, its hexagon
    if not hi(): return
    p, d = Vector(p), Vector(d).normalized(); a = p - d * 0.001; k = h + 0.001
    turn(mat, [(r, 0), (r, k - 0.0003), (r - 0.0003, k), (r * 0.55, k)], a, d, 20); turn(mat, [(r * 0.55, k), (r * 0.55, k - 0.001)], a, d, 6, 0.4); turn('dark', [(r * 0.56, k - 0.001), (0, k - 0.001)], a, d, 6, 0.4)
def slotscrew(mat, p, d, r=0.0022, h=0.0008, roll=0.5):
    if not hi(): return
    cyl(mat, Vector(p) - Vector(d).normalized() * 0.001, Vector(p) + Vector(d).normalized() * h, r, None, 20, 0.0002); M = along(Vector(p) + Vector(d).normalized() * (h + 0.00005), d, roll); kit.put('dark', [(x * r * 0.9 * K, y * r * 0.16 * K, 0) for x, y in ((-1, -1), (1, -1), (1, 1), (-1, 1))], [(0, 1, 2, 3)], up(M))
def knurl(mat, c, axis, r, l, n, w=0.0012, h=0.0006):   # n ribs round an axis through c, each l long
    if not hi(): return
    A = Vector(axis).normalized()
    for k in range(n):
        F = along(c, A, k * math.tau / n); _rib(mat, up(F @ Matrix.Translation((r + h / 2 - 0.0002, 0, 0))), h + 0.0004, w, l)
def _rib(mat, M, h, w, l):   # a rib with sloping flanks: h out along x, w across, l along z
    v = [(x * K, y * K, z * K) for z in (-l / 2, l / 2) for x, y in ((-h / 2, -w / 2), (h / 2, -w * 0.25), (h / 2, w * 0.25), (-h / 2, w / 2))]
    kit.put(mat, v, [(3, 2, 1, 0), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)], M)
def text(mat, s, size, c, face, depth=0.00012):   # a line of lettering on a face ('left': x-, read with the muzzle to the left; 'right'; 'top': read from behind)
    if not hi(): return
    F = {'left': ((0, 0, -1), (0, 1, 0), (1, 0, 0)), 'right': ((0, 0, 1), (0, 1, 0), (-1, 0, 0)), 'top': ((1, 0, 0), (0, 0, 1), (0, -1, 0))}[face]
    kit.text(mat, s, at(S(c), Matrix(F).to_4x4()), size * K, depth * K)

# ---- what they're finished in ----------------------------------------------------------------------------------------------
# (weapons wear no paint of the game's: the sheet's paint channel carries the metal instead, times PAINT_MAX)
def surface(t, n):
    """(colour, metal * PAINT_MAX, roughness, metal, height) of a weapon's material n; lengths are K times a metre's"""
    from paint import PAINT_MAX
    big, mid, fine = t.noise(2.2, 5, 0.6), t.noise(11, 5, 0.62), t.noise(95, 3, 0.6); ao = t.ao(0.05); deep = t.step(ao, 0.8, 0.35); z = t.xyz(t.pos())
    def edges(r, lo, hi_, amount):   # along the edges that stand out, broken up
        return t.mul(t.mul(t.step(t.add(t.mul(t.edge(r), 0.62), t.add(t.mul(t.m('SUBTRACT', t.noise(26, 6, 0.72, warp=0.4), 0.5), 0.9), t.mul(t.m('SUBTRACT', big, 0.5), 0.9))), lo, hi_), t.step(ao, 0.6, 0.85)), amount)
    def out(c, r, m, h): return c, t.mul(m, PAINT_MAX), r, m, h
    if n == 'anod':   # hard-anodised aluminium: near black, satin, faint cutter marks along the bore; the coat rubbed grey, then through, on the edges
        c = t.mix(big, (0.027, 0.027, 0.029), (0.04, 0.04, 0.043)); line = t.noise(1.0, 2, 0.5, t.pos((70, 5, 70))); c = t.mix(t.mul(t.step(mid, 0.5, 0.8), 0.3), c, (0.052, 0.051, 0.05))
        rub, bare = edges(0.02, 0.34, 0.7, 0.4), edges(0.011, 0.56, 0.7, 0.5); r = t.add(0.43, t.add(t.mul(t.m('SUBTRACT', big, 0.5), 0.16), t.mul(t.m('SUBTRACT', fine, 0.5), 0.1)))
        c = t.mix(rub, c, (0.095, 0.095, 0.1)); c = t.mix(bare, c, (0.3, 0.3, 0.31)); r = t.lerp(bare, t.lerp(rub, r, 0.34), 0.3)
        c = t.mix(t.mul(deep, 0.6), c, (0.021, 0.018, 0.014)); r = t.lerp(t.mul(deep, 0.8), r, 0.72); c = t.mix(t.mul(t.mul(t.step(ao, 0.92, 0.6), t.step(mid, 0.45, 0.7)), 0.16), c, (0.15, 0.125, 0.09))
        return out(c, r, t.mul(bare, 0.9), t.add(t.mul(fine, 0.1), t.mul(line, 0.1)))
    if n in ('blade', 'honed'):   # a knife's: bead-blasted steel; its edge ground bright, the strokes across it
        if n == 'honed': g = t.noise(1.0, 3, 0.6, t.pos((3, 3, 160))); return out(t.mix(g, (0.5, 0.495, 0.48), (0.62, 0.615, 0.6)), t.add(0.2, t.mul(g, 0.12)), 1.0, t.mul(g, 0.1))
        c = t.mix(big, (0.27, 0.27, 0.26), (0.33, 0.33, 0.32)); e = edges(0.012, 0.46, 0.66, 0.6); c = t.mix(e, t.mix(t.mul(t.step(mid, 0.5, 0.75), 0.3), c, (0.19, 0.187, 0.18)), (0.52, 0.515, 0.5)); return out(t.mix(t.mul(deep, 0.6), c, (0.05, 0.045, 0.04)), t.lerp(e, t.add(0.4, t.mul(t.m('SUBTRACT', fine, 0.5), 0.2)), 0.24), t.mul(t.inv(t.mul(deep, 0.7)), 0.92), t.mul(fine, 0.1))
    if n in ('steel', 'barrel', 'bore'):   # phosphated steel, worn to a dull shine; the barrel with its turning marks, browned toward the muzzle
        c = t.mix(big, (0.15, 0.148, 0.142), (0.215, 0.213, 0.204)); r = t.add(0.38, t.mul(t.m('SUBTRACT', fine, 0.5), 0.2)); h = t.mul(fine, 0.12)
        if n == 'barrel':
            ring = t.noise(1.0, 2, 0.6, t.pos((1, 140, 1))); c = t.mix(t.mul(ring, 0.35), c, (0.1, 0.098, 0.094)); c = t.mix(t.step(z[1], 4.3, 5.8, 0, 0.55), c, (0.125, 0.105, 0.085)); h = t.add(h, t.mul(ring, 0.12))
        c = t.mix(t.mul(t.step(mid, 0.42, 0.7), 0.4), c, (0.09, 0.087, 0.082)); e = edges(0.012, 0.48, 0.66, 0.5); c = t.mix(e, c, (0.36, 0.355, 0.345)); r = t.lerp(e, r, 0.26)
        c = t.mix(t.mul(deep, 0.6), c, (0.04, 0.034, 0.026)); return out(c, t.lerp(t.mul(deep, 0.8), r, 0.7), t.mul(t.inv(t.mul(deep, 0.7)), 0.85), h)
    if n in ('poly', 'fde', 'polyfine'):   # moulded polymer: flat, a cast grain, paler where it's rubbed
        a, b, s = (((0.105, 0.105, 0.097), (0.135, 0.135, 0.124), (0.24, 0.235, 0.215)) if n != 'fde' else ((0.29, 0.243, 0.172), (0.355, 0.302, 0.217), (0.46, 0.405, 0.31)))
        c = t.mix(big, a, b); g = t.noise(70, 2, 0.5); c = t.mix(t.mul(t.step(mid, 0.55, 0.78), 0.35), c, tuple(x * 0.72 for x in a)); e = edges(0.022, 0.34, 0.66, 0.38); c = t.mix(e, c, s)
        c = t.mix(t.mul(t.step(t.noise(1.0, 5, 0.75, t.pos((30, 4, 9), (3, 1, 2))), 0.68, 0.74), 0.3), c, s)   # (scuffs)
        c = t.mix(t.mul(deep, 0.62), c, tuple(x * 0.28 for x in a)); c = t.mix(t.mul(t.mul(t.step(ao, 0.95, 0.6), t.step(mid, 0.4, 0.7)), 0.2), c, (0.24, 0.2, 0.145))
        return out(c, t.add(0.72, t.mul(t.m('SUBTRACT', big, 0.5), 0.14)), 0.0, t.mul(g, 0.55 if n != 'polyfine' else 0.2))
    if n == 'rubber': c = t.mix(big, (0.02, 0.02, 0.02), (0.034, 0.033, 0.031)); c = t.mix(t.mul(t.edge(0.02), 0.4), c, (0.08, 0.076, 0.07)); c = t.mix(t.mul(t.step(ao, 0.95, 0.5), 0.35), c, (0.17, 0.145, 0.105)); return out(c, 0.88, 0.0, t.mul(fine, 0.4))
    if n == 'mark': k = t.step(t.add(t.noise(30, 5, 0.75), t.mul(big, 0.4)), 0.5, 0.62); return out(t.mix(k, (0.5, 0.485, 0.44), (0.12, 0.115, 0.105)), 0.7, 0.0, 0.0)
    if n in ('olive', 'tube'):   # enamel on steel or a wound tube: olive, dulled by handling, chipped along the edges (tube: down to its grey primer)
        a, b, s = ((0.155, 0.185, 0.12), (0.2, 0.235, 0.155), (0.3, 0.295, 0.28)) if n == 'olive' else ((0.17, 0.19, 0.13), (0.215, 0.235, 0.17), (0.3, 0.29, 0.245))
        c = t.mix(big, a, b); c = t.mix(t.mul(t.step(mid, 0.52, 0.78), 0.3), c, tuple(x * 0.75 for x in a)); e = edges(0.016, 0.44, 0.66, 0.75 if n == 'olive' else 0.5); c = t.mix(e, c, s); c = t.mix(t.mul(t.step(t.noise(1.0, 5, 0.75, t.pos((30, 9, 4), (3, 1, 2))), 0.7, 0.75), 0.35), c, tuple(x * 1.35 for x in b))
        c = t.mix(t.mul(deep, 0.6), c, tuple(x * 0.3 for x in a)); c = t.mix(t.mul(t.mul(t.step(ao, 0.95, 0.6), t.step(mid, 0.4, 0.7)), 0.25), c, (0.24, 0.2, 0.145)); return out(c, t.lerp(e, t.add(0.62, t.mul(t.m('SUBTRACT', big, 0.5), 0.16)), 0.34), t.mul(e, 0.8 if n == 'olive' else 0.0), t.mul(fine, 0.15))
    if n == 'yellow': return out(t.mix(t.mul(t.step(mid, 0.5, 0.8), 0.45), (0.52, 0.36, 0.045), (0.36, 0.25, 0.035)), 0.6, 0.0, 0.0)
    if n == 'red': return out(t.mix(t.mul(t.step(mid, 0.5, 0.8), 0.4), (0.37, 0.026, 0.018), (0.24, 0.016, 0.012)), t.add(0.42, t.mul(mid, 0.18)), 0.0, 0.0)
    if n == 'brass': c = t.mix(mid, (0.43, 0.3, 0.1), (0.55, 0.41, 0.16)); return out(t.mix(t.mul(deep, 0.6), c, (0.1, 0.065, 0.03)), t.add(0.26, t.mul(mid, 0.14)), 1.0, 0.0)
    if n == 'copper': return out(t.mix(mid, (0.42, 0.18, 0.09), (0.52, 0.25, 0.13)), t.add(0.28, t.mul(mid, 0.14)), 1.0, 0.0)
    if n == 'glass': return out(t.mix(t.mul(t.step(t.noise(9, 6, 0.7), 0.55, 0.85), 0.2), (0.012, 0.014, 0.022), (0.12, 0.11, 0.09)), 0.07, 0.0, 0.0)
    if n == 'mirror': return out((0.5, 0.5, 0.48), 0.18, 1.0, 0.0)
    if n == 'dark': return out((0.006, 0.006, 0.006), 0.9, 0.0, 0.0)
    raise SystemExit(f'{n}: no such material')
def dress(P, give=None):   # (paint.py's, with these materials, and the edges as hard as they're modelled)
    P.surface = surface; P.ROUND = 0.0
    P.dress(give, 0.0011)

PLAIN = dict(anod=(0.035, 0.035, 0.037, 0.45, 0), steel=(0.2, 0.2, 0.19, 0.35, 1), barrel=(0.17, 0.17, 0.16, 0.4, 1), poly=(0.13, 0.13, 0.12, 0.75, 0), polyfine=(0.13, 0.13, 0.12, 0.75, 0), fde=(0.33, 0.28, 0.2, 0.7, 0), mark=(0.5, 0.48, 0.44, 0.7, 0), brass=(0.5, 0.37, 0.14, 0.3, 1), copper=(0.5, 0.24, 0.12, 0.3, 1), mirror=(0.5, 0.5, 0.5, 0.2, 1))
def view(e, t, lens): return tuple(x * K for x in e), tuple(x * K for x in t), lens   # a picture's eye and aim, in metres
def assemble(by, places, B):   # every joint at its place (metres), for a picture
    for j, obs in by.items():
        for o in obs: o.matrix_world = B @ (up(places[j]) if j in places else Matrix()) @ B.inverted()
def save(build):
    from air import save as s; s(build)
