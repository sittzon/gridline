"""What's wrong with a vehicle's lighter levels, before its long bake: blender -b --factory-startup --python faults.py -- --module ifvs [--q 1] [--n 400000]
OPEN: parts seen from their back, which the game doesn't draw (an open end, a face turned round), with the line of the script
that made them and how much of it shows from a mean direction. LOOSE: parts touching nothing of their joint, and how far off."""
import bpy, sys, os, math, importlib, random, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree
import kit, low
opt, HERE, t0 = low.opt, os.path.dirname(os.path.abspath(kit.__file__)), time.time()
T = importlib.import_module(opt('--module', 'tank')); kit.ROUND, kit.CAPS = getattr(T, 'ROUND', 1.0), getattr(T, 'CAPS', 0.0); real = kit.put
def put(*a, **k):   # as kit's, noting who asked
    n = len(kit.PARTS); real(*a, **k)
    if len(kit.PARTS) == n: return
    f, way = sys._getframe(1), []
    while f:
        c = f.f_code
        if os.path.basename(c.co_filename) not in ('kit.py', 'low.py', 'faults.py') and c.co_name not in ('parts', '<module>') and not c.co_name.startswith('<'): way.append(f'{os.path.basename(c.co_filename)}:{f.f_lineno}')
        f = f.f_back
    kit.PARTS[-1]['by'] = ' < '.join(way[:2])
for m in list(sys.modules.values()):
    if getattr(m, 'put', None) is real: m.put = put
SETS = getattr(T, 'SETS', None) or [T.JOINTS]; MOVES = {j for s in SETS for j in s}
DIRS = [Vector((math.cos(a) * math.sqrt(1 - y * y), y, math.sin(a) * math.sqrt(1 - y * y))) for i in range(64) for y, a in [(-0.2 + 1.18 * (i + 0.5) / 64, i * 2.39996)]]
def opened(P, places, q):
    V, F, who = [], [], []
    for i, p in enumerate(P):
        if p['joint'] not in places or not p['f']: continue
        o = len(V); d = np.array(places[p['joint']]); V += [tuple(v + d) for v in p['v']]; F += [tuple(k + o for k in f) for f in p['f']]; who += [i] * len(p['f'])
    if not F: return
    A = np.array(V); c = Vector((A.min(0) + A.max(0)) / 2); R = float(np.linalg.norm(A.max(0) - A.min(0))) / 2; T_ = BVHTree.FromPolygons(V, F); n = int(math.sqrt(opt('--n', 400000) / len(DIRS))); cell = (2 * R / n) ** 2; seen = {}; rnd = random.Random(1)
    for d in DIRS:
        x = d.cross(Vector((0, 1, 0))).normalized(); y = d.cross(x)
        for i in range(n):
            for k in range(n):
                o = c + d * (R + 1) + x * ((i + rnd.random()) / n * 2 - 1) * R + y * ((k + rnd.random()) / n * 2 - 1) * R; h = T_.ray_cast(o, -d)
                if h[0] is not None and h[1].dot(d) < -0.02: s = seen.setdefault(who[h[2]], [0, None]); s[0] += 1; s[1] = h[0]
    by = {}
    for i, (k, at) in seen.items(): b = by.setdefault((P[i]['joint'], P[i]['mat'], P[i].get('by')), [0, at]); b[0] += k
    for (j, m, w), (k, at) in sorted(by.items(), key=lambda e: -e[1][0]):
        a = k * cell / len(DIRS) * 1e4
        if a >= (0.6, 2.0, 6.0)[q]: print(f'L{q} OPEN  {j:9s}{m:8s}{a:7.1f} cm2  {w}  at {[round(v, 2) for v in at]}', flush=True)
def loose(P, q):
    tol = (0.006, 0.015, 0.035)[q]
    for j in dict.fromkeys(p['joint'] for p in P):
        I = [p for p in P if p['joint'] == j and p['f']]; T_ = [BVHTree.FromPolygons([tuple(v) for v in p['v']], p['f']) for p in I]; lo, hi = [p['v'].min(0) for p in I], [p['v'].max(0) for p in I]; up = list(range(len(I))); S = []
        for p in I:
            s = [Vector(v) for v in p['v']]
            for f in p['f']: c = [Vector(p['v'][k]) for k in f]; s.append(sum(c, Vector()) / len(c)); s += [a.lerp(b, 0.5) for a, b in zip(c, c[1:] + c[:1])]
            S.append(s)
        def root(k):
            while up[k] != k: k = up[k]
            return k
        def gap(m, n, d):
            for s, t in ((S[m], T_[n]), (S[n], T_[m])):
                for x in s:
                    h = t.find_nearest(x, d)
                    if h[0] is not None: d = min(d, h[3])
            return d
        for m in range(len(I)):
            for n in range(m + 1, len(I)):
                if root(m) != root(n) and not ((lo[m] > hi[n] + tol).any() or (lo[n] > hi[m] + tol).any()) and (T_[m].overlap(T_[n]) or gap(m, n, tol) < tol): up[root(m)] = root(n)
        G = {}
        for k in range(len(I)): G.setdefault(root(k), []).append(k)
        if not G: continue
        size = lambda g: max(float(np.linalg.norm(hi[k] - lo[k])) for k in g); big = max(G, key=lambda r: size(G[r]))
        for r, g in G.items():
            if r == big: continue
            d = min((gap(m, n, 0.6) for m in g for n in range(len(I)) if root(n) != r and not ((lo[m] > hi[n] + 0.6).any() or (lo[n] > hi[m] + 0.6).any())), default=9); c = np.mean([(lo[k] + hi[k]) / 2 for k in g], 0)
            print(f"L{q} LOOSE {j:9s}{I[g[0]]['mat']:8s}{d * 100:7.1f} cm off, {size(g) * 100:.0f} cm big  {sorted({I[k].get('by') for k in g}, key=str)[:3]}  at {c.round(2).tolist()}", flush=True)
for q in ([opt('--q', 0)] if '--q' in low.args else (0, 1, 2)):
    P = low.level(T, q); low.cull(P, q); loose(P, q)
    for s in SETS: opened(P, s, q)
    print(f'L{q} looked through, {time.time() - t0:.0f} s', flush=True)
