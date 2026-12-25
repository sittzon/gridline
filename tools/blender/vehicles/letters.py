"""Lettering that would read wrong in the game, before a vehicle's bake: blender -b --factory-startup --python letters.py -- --module jeeps [--all]
The bake takes what's written off the original, onto the parts that have a place of their own on the sheet (low.py). A part
on the left that takes the right one's place shows the right one's lettering, mirrored. BACKWARDS: the lettering lies on a
part whose place another takes mirrored. LOST: it lies on a part that takes another's place, so it isn't baked at all.
The cure is with own(): round the part, or round a piece of it as large as the lettering; the lines that made it are named. --all: list what's right as well."""
import sys, os, importlib
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); sys.path.append(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'weapons'))
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
import kit, low, air
T = importlib.import_module(low.opt('--module', 'tank')); kit.ROUND, kit.CAPS = getattr(T, 'ROUND', 1.0), getattr(T, 'CAPS', 0.0); SAID, NOW = [], []
real = {'put': kit.put, 'text': kit.text, 'decal': air.decal, 'stamp': kit.stamp}
def put(mat, v, f, M=None):
    if NOW and kit.Q is None:
        X = np.array(kit.XF[-1] if M is None else kit.XF[-1] @ M); w = np.asarray(v, np.float64).reshape(-1, 3) @ X[:3, :3].T + X[:3, 3]
        if len(f): a, b, c = (w[i] for i in f[0][:3]); n = np.cross(b - a, c - a) * (-1 if np.linalg.det(X[:3, :3]) < 0 else 1); SAID.append((NOW[-1], kit.JOINT[-1], mat, w, n / max(np.linalg.norm(n), 1e-12), np.linalg.det(X[:3, :3]) < 0))
    k = len(kit.PARTS); real['put'](mat, v, f, M)
    if len(kit.PARTS) > k:   # which lines of the script made it
        f, way = sys._getframe(1), []
        while f:
            c = f.f_code
            if os.path.basename(c.co_filename) not in ('kit.py', 'low.py', 'letters.py') and c.co_name not in ('parts', '<module>') and not c.co_name.startswith('<'): way.append(f'{os.path.basename(c.co_filename)}:{f.f_lineno}')
            f = f.f_back
        kit.PARTS[-1]['by'] = ' < '.join(way[:2])
def said(make, at):
    def f(*a, **k):
        NOW.append(str(a[at] if len(a) > at else '').replace('\n', ' / '))
        try: return make(*a, **k)
        finally: NOW.pop()
    return f
new = {'put': put, 'text': said(kit.text, 1), 'decal': said(air.decal, 1)}
for m in list(sys.modules.values()):
    for k, f in new.items():
        if getattr(m, k, None) is real[k]: setattr(m, k, f)
kit.Q = None; T.parts(); P = low.level(T, 0); n = dict(BACKWARDS=0, LOST=0, MADE_SO=0, right=0)
def flips(p, t):   # whether p is t mirrored
    if not p.get('like'): return True
    a, b = p['v'] - p['v'].mean(0), t['v'] - t['v'].mean(0)
    return np.linalg.det(a.T @ b) < 0 if len(a) > 3 else False
used = {}
for i, p in enumerate(P):
    if p['twin'] is not None and flips(p, P[p['twin']]): used.setdefault(p['twin'], []).append(i)
trees = {}
for j in {s[1] for s in SAID}:
    V, F, who = [], [], []
    for i, p in enumerate(P):
        if p['joint'] == j: o = len(V); V += [tuple(v) for v in p['v']]; F += [tuple(k + o for k in f) for f in p['f']]; who += [i] * len(p['f'])
    if F: trees[j] = BVHTree.FromPolygons(V, F), who
for s, j, mat, w, nn, mirrored in SAID:
    size, c, on = np.ptp(w, 0), w.mean(0), {}
    if j not in trees: continue
    t, who = trees[j]
    for v in w[::max(1, len(w) // 60)]:
        h = t.ray_cast(Vector(v + nn * 0.04), Vector(-nn), 0.12)
        if h[0] is not None: i = who[h[2]]; on[i] = on.get(i, 0) + 1
    tot = max(1, sum(on.values())); bad = sum(k for i, k in on.items() if i in used) / tot; lost = sum(k for i, k in on.items() if P[i]['twin'] is not None and (not P[i].get('like') or flips(P[i], P[P[i]['twin']]))) / tot
    what = 'MADE_SO' if mirrored else 'BACKWARDS' if bad > 0.2 else 'LOST' if lost > 0.2 else 'right'; n[what] += 1
    if what != 'right' or '--all' in low.args: print(f"{what:10s}{j:9s}'{s}' {max(bad, lost) * 100:.0f}% "
              f"{max(size) * 100:.0f} x {min(size[1], max(size)) * 100:.0f} cm at {c.round(2).tolist()}, on {', '.join(f'{P[i][chr(98) + chr(121)]} ({k})' for i, k in sorted(on.items(), key=lambda e: -e[1]))}", flush=True)
print('LETTERS', low.opt('--module', 'tank'), n, flush=True)
