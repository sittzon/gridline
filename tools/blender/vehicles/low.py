"""The game's levels of a vehicle and their one sheet's layout: blender -b --factory-startup --python low.py -- <out .blend> [--module tank] [--size 2048]
The vehicle's own script builds each level (kit.Q); here they're unwrapped - faces that turn less than ANGLE from each
other share an island - and packed together, a level's share of the sheet smaller the further off it's drawn (SCALE), the
left side's parts on the right's place where they're its mirror image. Lamps aren't on the sheet: meshes of their own,
the game lights them. Objects: L<level>.<joint>, faces with the attribute `twin` (1: another's place on the sheet)."""
import bpy, bmesh, sys, os, math, importlib, time
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); sys.path += [os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', d) for d in ('weapons', 'landmarks')]
import kit
from mathutils import Vector
from mathutils.bvhtree import BVHTree
args = sys.argv[sys.argv.index('--') + 1:]
def opt(n, v): return type(v)(args[args.index(n) + 1]) if n in args else v
SIZE, SCALE, ANGLE, PAD = opt('--size', 2048), (1.0, 0.36, 0.14), 50, 2   # (PAD: texels round an island)
LIT = {'lamp': 'lamps', 'redlens': 'tail'}   # what isn't on the sheet, by material: its mesh (a vehicle's own: LIT in its script, as DENS and MAIN)
SMOOTH = 38   # an edge that turns further is a hard one, degrees (SMOOTH in the script: 180 for what has grown)
MAIN = 'hull'   # the joint that stands on the ground (or a tuple of them: two vehicles on one sheet, the second's joints named SECOND + ...)
DENS = {'dark': 0.25, 'wheel': 1.15, 'sprocket': 1.0, 'link': 1.35, 'barrel': 0.85}   # how fine on the sheet, against the rest

def settle(P, far, tol, axis=0):
    """what the lighter parts no longer reach is pushed the last bit to its nearest neighbour, at most `far`; its twin on the other side goes along"""
    mate = {}
    for i, p in enumerate(P):
        if p['twin'] is not None and not p.get('like') and 'same' not in p: mate[i] = p['twin']; mate[p['twin']] = i
    for j in dict.fromkeys(p['joint'] for p in P):
        ix = [i for i, p in enumerate(P) if p['joint'] == j and p['f']]; I = [P[i] for i in ix]; at = {i: k for k, i in enumerate(ix)}; T = [BVHTree.FromPolygons([tuple(v) for v in p['v']], p['f']) for p in I]; lo = [p['v'].min(0) for p in I]; hi = [p['v'].max(0) for p in I]; S = []; up = list(range(len(I)))
        for p in I:
            s = [Vector(v) for v in p['v']]
            for f in p['f']: c = [Vector(p['v'][k]) for k in f]; s.append(sum(c, Vector()) / len(c)); s += [x.lerp(y, t) for x, y in zip(c, c[1:] + c[:1]) for t in (0.25, 0.5, 0.75)]
            S.append(s)
        def root(k):
            while up[k] != k: k = up[k]
            return k
        def gap(m, n, d):   # the shortest way from part m to part n
            w = None
            for s, t, e in ((S[m], T[n], 1), (S[n], T[m], -1)):
                for x in s:
                    h = t.find_nearest(x, d)
                    if h[0] is not None and h[3] < d: d, w = h[3], (h[0] - x) * e
            return d, w
        near = lambda m, n, d: not ((lo[m] > hi[n] + d).any() or (lo[n] > hi[m] + d).any())
        for m in range(len(I)):
            for n in range(m + 1, len(I)):
                if root(m) != root(n) and near(m, n, tol) and (T[m].overlap(T[n]) or gap(m, n, tol)[1] is not None): up[root(m)] = root(n)
        while True:
            G = {}
            for k in range(len(I)): G.setdefault(root(k), []).append(k)
            big = max(G, key=lambda r: sum(len(I[k]['f']) for k in G[r])); best = (far, None, None, None)
            for r, g in G.items():
                if r == big: continue
                for m in g:
                    for n in range(len(I)):
                        if root(n) != r and near(m, n, best[0]): d, w = gap(m, n, best[0]); best = (d, w, r, n) if w is not None else best
            if best[1] is None: break
            d, w, r, n = best; w = np.array(w) * (1 + 0.001 / max(d, 1e-6)); own = {ix[k] for k in G[r]}
            if any(mate.get(i) in own for i in own): w[axis] = 0.0   # (both sides' halves in one lump: not to one side)
            go = {at[mate[ix[k]]]: w * [-1 if a == axis else 1 for a in range(3)] for k in G[r] if mate.get(ix[k]) in at}; go.update({k: w for k in G[r]})
            for k, u in go.items(): I[k]['v'] = I[k]['v'] + u; lo[k] = lo[k] + u; hi[k] = hi[k] + u; S[k] = [x + Vector(u) for x in S[k]]; T[k] = BVHTree.FromPolygons([tuple(v) for v in I[k]['v']], I[k]['f'])
            up[r] = root(n); print(f'SETTLED {j} {I[G[r][0]]["mat"]}: {d * 100:.1f} cm', flush=True)
        for r, g in G.items():
            if r != big: print(f'LOOSE {j} {[I[k]["mat"] for k in g][:5]} at', np.mean([(lo[k] + hi[k]) / 2 for k in g], 0).round(2).tolist(), flush=True)

def level(T, q):
    kit.Q = q; kit.BINS.clear(); kit.PARTS.clear(); kit.SIDES.clear(); kit.ALIKE.clear(); kit._boxes.clear(); kit._tmpl.clear(); T.parts(); P = list(kit.PARTS)
    for i, p in enumerate(P): p['twin'] = None
    left = {}
    for j, sx, a, b in kit.SIDES:   # a left block with the right one made by the same calls
        if sx < 0: left.setdefault(j, []).append((a, b))
        elif left.get(j):
            a0, b0 = left[j].pop(0)
            if b0 - a0 != b - a: raise SystemExit(f'L{q} {j}: the sides differ, {b0 - a0} parts against {b - a}')
            for k in range(b - a):
                if not P[a0 + k]['own']: P[a0 + k]['twin'] = a + k
    first = {}
    for i, p in enumerate(P):
        if p['stamp']: k = first.setdefault(p['stamp'], i); p['twin'] = None if k == i else k; p['like'] = 1
    for key, a, b in kit.ALIKE:   # a block another joint has already: each part takes that one's place, or the place that one takes itself
        a0, b0 = first.setdefault(('alike', key), (a, b))
        if a0 == a: continue
        if [(p['mat'], len(p['f'])) for p in P[a0:b0]] != [(p['mat'], len(p['f'])) for p in P[a:b]]: raise SystemExit(f'L{q} {key}: not alike, {b0 - a0} parts against {b - a}')
        for f, p, i in zip(P[a0:b0], P[a:b], range(a0, b0)):
            if p['stamp']: continue
            p['twin'], p['same'] = (i, 1) if f['twin'] is None else (f['twin'], 0)   # (same: in the very place, not mirrored; a solid's faces needn't come in the same order, so they're found by where they are)
    if hasattr(T, 'SETTLE'): settle(P, T.SETTLE[q], (0.004, 0.012, 0.03)[q], getattr(T, 'MIRROR', 0))
    return P

def mesh(name, P, idx):
    """parts joined into one object (Blender's axes), each face knowing its part"""
    vs, fs, part, base = [], [], [], {}
    n = 0
    for i in idx:
        p = P[i]; base[i] = (n, len(fs)); v = p['v']; vs.append(np.stack([v[:, 0], -v[:, 2], v[:, 1]], 1)); fs += [tuple(k + n for k in f) for f in p['f']]; part += [i] * len(p['f']); n += len(v)
    me = bpy.data.meshes.new(name); me.from_pydata(np.concatenate(vs).tolist(), [], fs); me.update()
    me.attributes.new('part', 'INT', 'FACE').data.foreach_set('value', part); me.attributes.new('twin', 'INT', 'FACE').data.foreach_set('value', [int(P[i]['twin'] is not None) for i in part])
    me.uv_layers.new(name='sheet'); me.shade_smooth(); me.set_sharp_from_angle(angle=math.radians(SMOOTH))
    ob = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(ob); return ob, base

def dirs(n):   # evenly over the sphere
    g = math.pi * (3 - math.sqrt(5)); return [Vector((math.sqrt(1 - z * z) * math.cos(i * g), math.sqrt(1 - z * z) * math.sin(i * g), z)) for i in range(n) for z in (1 - (2 * i + 1) / n,)]
DIRS = dirs(64)
def openness(ob, floor, under=None):
    """each face's share of the open air: how many ways out of it lead away from the joint (and the ground, floor metres under it)"""
    me = ob.data; V_, F_ = [v.co for v in me.vertices], [tuple(p.vertices) for p in me.polygons]; nf = len(F_)
    if floor is None and under is not None: V_ += [Vector((x, y, under)) for x, y in ((-1.8, -3.2), (1.8, -3.2), (1.8, 3.3), (-1.8, 3.3))]; F_ += [tuple(range(len(V_) - 4, len(V_)))]
    T = BVHTree.FromPolygons(V_, F_); out = np.zeros(len(me.polygons), np.float32)
    for p in me.polygons:
        c, n = p.center, p.normal; V = [me.vertices[i].co for i in p.vertices]; ds = [d for d in DIRS if d.dot(n) > 0.12]; tot = got = 0.0
        for q in ([c] + [c.lerp(v, 0.82) for v in V[:4]]):
            q = q + n * 0.0025
            for d in ds:
                w = d.dot(n); tot += w
                h = T.ray_cast(q, d, 12.0)
                if h[2] == nf: got += w * 0.004   # (the turret over the hull: its underside shows only as a wreck's)
                elif h[0] is None: got += w * (0.35 if floor is not None and d.z < -0.05 else 1.0)
            if p.area < 4e-4: break
        out[p.index] = got / tot
    return out

def seen(ob, faces, step=0.03):
    """of these faces, those with a way out of the joint from somewhere on them: a big one is looked for all over, not at
    the few points openness takes (a rack's floor had gone because those lay under the bags on it)"""
    me = ob.data; V_ = [v.co for v in me.vertices]; T = BVHTree.FromPolygons(V_, [tuple(p.vertices) for p in me.polygons]); out = set()
    for k in faces:
        p = me.polygons[k]; n = p.normal; vs = [V_[i] for i in p.vertices]; ds = [d for d in DIRS if d.dot(n) > 0.12]; pts = []
        for a, b in zip(vs[1:], vs[2:]):
            m = max(2, min(60, math.ceil(max((a - vs[0]).length, (b - vs[0]).length, (b - a).length) / step)))
            pts += [vs[0] + (a - vs[0]) * ((i + 0.33) / m) + (b - vs[0]) * ((j + 0.33) / m) for i in range(m) for j in range(m - i)]
        if any(T.ray_cast(q + n * 0.0025, d, 12.0)[0] is None for q in pts for d in ds): out.add(k)
    return out

def cull(P, q, rooms={}, axis=0):
    """the faces no way leads out of go, whole parts with them: they'd only take room on the sheet"""
    gone = 0
    for j in dict.fromkeys(p['joint'] for p in P):
        idx = [i for i, p in enumerate(P) if p['joint'] == j]; ob, base = mesh('_', P, idx); o = openness(ob, 0.0 if j in MAIN else None, -0.03 if j.endswith('turret') else None)
        for k in seen(ob, [k for k in range(len(o)) if o[k] <= 0.0 and ob.data.polygons[k].area > 4e-3]): o[k] = 0.01
        for lo, hi in rooms.get(j, ()):   # a room people walk into (ROOMS in the script: its box, in the game's axes): all that faces into it stays, and is worth a look
            mid = (Vector(lo) + Vector(hi)) / 2
            for p in ob.data.polygons:
                c, n = p.center, p.normal; c, n = Vector((c.x, c.z, -c.y)), Vector((n.x, n.z, -n.y))
                if all(a <= x <= b for a, x, b in zip(lo, c, hi)) and n.dot(mid - c) > 0: o[p.index] = max(o[p.index], 0.28)
        bpy.data.meshes.remove(ob.data)
        for i in idx:
            f0 = base[i][1]; k = [o[f0 + a] for a in range(len(P[i]['f']))]; P[i]['open'] = k
        for i in idx: P[i]['keep'] = [x > 0.0 for x in P[i]['open']]
    def key(p, f, s): return frozenset(tuple(round((s if k == axis else 1) * p['v'][a][k] * 2000) for k in range(3)) for a in f)   # (axis: across which its sides are each other's image; MIRROR in the script, 2 for what lies along x)
    for i, p in enumerate(P):   # a face that takes another's place: which one, and both kept if either is seen
        t = p['twin']; p['src'] = None
        if t is None: continue
        if p.get('like'): p['src'] = list(range(len(p['f'])))
        else:
            at = {key(P[t], f, 1 if p.get('same') else -1): k for k, f in enumerate(P[t]['f'])}; p['src'] = [at.get(key(p, f, 1)) for f in p['f']]
            if None in p['src']: raise SystemExit(f"{p['joint']}: a {p['mat']} part's face has no twin on the right, at {[tuple(round(float(x), 3) for x in p['v'][a]) for a in p['f'][p['src'].index(None)]]}")
    for _ in (0, 1):
        for p in P:
            if p['twin'] is not None:
                T = P[p['twin']]
                for k, m in enumerate(p['src']): T['keep'][m] = T['keep'][m] or p['keep'][k]
        for p in P:
            if p['twin'] is not None and not p.get('like') and not p.get('same'):
                for k, m in enumerate(p['src']): p['keep'][k] = P[p['twin']]['keep'][m]
    for p in P: p['f0'] = list(p['f'])
    for j in (0,):
        idx = range(len(P))
        for i in idx:
            n = len(P[i]['f']); P[i]['was'] = [k for k, y in enumerate(P[i]['keep']) if y]; P[i]['open'] = [o_ for o_, k in zip(P[i]['open'], P[i]['keep']) if k]; P[i]['f'] = [f for f, k in zip(P[i]['f'], P[i]['keep']) if k]; gone += n - len(P[i]['f'])
    return gone

def hull2(p):   # convex hull
    p = sorted(set(map(tuple, np.round(p, 7)))); 
    if len(p) < 3: return np.array(p)
    def half(q):
        o = []
        for a in q:
            while len(o) > 1 and (o[-1][0] - o[-2][0]) * (a[1] - o[-2][1]) - (o[-1][1] - o[-2][1]) * (a[0] - o[-2][0]) <= 0: o.pop()
            o.append(a)
        return o[:-1]
    return np.array(half(p) + half(p[::-1]))
def fit(p):
    """the smallest rectangle round points: (M: the turn and shift into it, width, height), the wider side across"""
    H = hull2(p); best = None
    for i in range(len(H)):
        d = H[(i + 1) % len(H)] - H[i]; l = math.hypot(*d)
        if l < 1e-9: continue
        c, s = d / l; A = np.array([[c, s], [-s, c]]); q = H @ A.T; lo, hi = q.min(0), q.max(0); w, h = hi - lo
        if best is None or w * h < best[0] - 1e-12: best = (w * h, A, lo, w, h)
    if best is None: return np.array([[1, 0, 0], [0, 1, 0.0]]), 1e-5, 1e-5
    _, A, lo, w, h = best
    if h > w: A = np.array([[0, 1], [-1, 0.0]]) @ A; q = H @ A.T; lo = q.min(0); w, h = h, w
    return np.column_stack([A, -lo]), w, h
def split(uv, faces):
    """an island as [(its loops, its rectangle)]: one that fills little of its rectangle (a ring, a frame) in pieces"""
    ls = np.array([l for f in faces for l in f]); M, w, h = fit(uv[ls]); q = lambda f: abs(np.sum(uv[f][:, 0] * np.roll(uv[f][:, 1], -1) - np.roll(uv[f][:, 0], -1) * uv[f][:, 1])) / 2
    if len(faces) < 3 or sum(map(q, faces)) > 0.5 * w * h: return [(ls, (M, w, h))]
    c = np.array([uv[f].mean(0) for f in faces]) @ M[:, :2].T + M[:, 2]; o = np.argsort(c[:, 0], kind='stable') if w > h * 1.3 or np.ptp(c[:, 1]) < 1e-6 else np.argsort(np.arctan2(c[:, 1] - h / 2, c[:, 0] - w / 2), kind='stable'); m = len(o) // 2
    parts = split(uv, [faces[i] for i in o[:m]]) + split(uv, [faces[i] for i in o[m:]])
    return parts if sum(b[1] * b[2] for _, b in parts) < 0.8 * w * h else [(ls, (M, w, h))]
def skyline(R, S):
    """rectangles on a square of S, the tallest first, each as low as it goes: [(x, y, turned)], or None where they don't fit"""
    sky = [[0, 0, S]]; out = [None] * len(R)
    for i in sorted(range(len(R)), key=lambda i: (-min(R[i]), -max(R[i]))):
        best = None
        for turned, (w, h) in enumerate((R[i], R[i][::-1])):
            for a in range(len(sky)):
                x = sky[a][0]
                if x + w > S: break
                y, left, b, lost = 0, w, a, 0
                while left > 0 and b < len(sky): y = max(y, sky[b][1]); left -= sky[b][2]; b += 1
                if y + h > S: continue
                left, b = w, a
                while left > 0 and b < len(sky): u = min(left, sky[b][2]); lost += (y - sky[b][1]) * u; left -= sky[b][2]; b += 1
                s = (y + h, lost, x)
                if best is None or s < best[0]: best = (s, x, y, w, h, turned)
        if best is None: return None
        _, x, y, w, h, turned = best; out[i] = (x, y, turned); new = []
        for sx, sy, sw in sky:
            if sx + sw <= x or sx >= x + w: new.append([sx, sy, sw]); continue
            if sx < x: new.append([sx, sy, x - sx])
            if sx + sw > x + w: new.append([x + w, sy, sx + sw - x - w])
        new.append([x, y + h, w]); new.sort(); sky = [new[0]]
        for t in new[1:]:
            if t[1] == sky[-1][1]: sky[-1][2] += t[2]
            else: sky.append(t)
    return out

def islands(me, uv, faces):
    """the faces (indices) in pieces: those that share an edge on the mesh and on the sheet (the copies left out: linked
    through one, a face with a place of its own was taken for a copy, and stayed where the unwrap had left it)"""
    par = {k: k for k in faces}; seen = {}
    def root(a):
        while par[a] != a: par[a] = par[par[a]]; a = par[a]
        return a
    for k in faces:
        p = me.polygons[k]; c = [(v, round(float(uv[l][0]), 6), round(float(uv[l][1]), 6)) for v, l in zip(p.vertices, p.loop_indices)]
        for a, b in zip(c, c[1:] + c[:1]):
            e = (a, b) if a < b else (b, a)
            if e in seen: par[root(k)] = root(seen[e])
            else: seen[e] = k
    out = {}
    for k in faces: out.setdefault(root(k), []).append(k)
    return list(out.values())
def select(obs):
    bpy.ops.object.select_all(action='DESELECT')
    for o in obs: o.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]

def main():
    global LIT, MAIN, SMOOTH
    T = importlib.import_module(opt('--module', 'tank')); near = getattr(T, 'NEAR', None); LIT, MAIN = getattr(T, 'LIT', LIT), getattr(T, 'MAIN', MAIN); SMOOTH = getattr(T, 'SMOOTH', SMOOTH); MAIN = (MAIN,) if isinstance(MAIN, str) else MAIN; two = getattr(T, 'SECOND', None); DENS.update(getattr(T, 'DENS', {})); kit.ROUND, kit.CAPS = getattr(T, 'ROUND', 1.0), getattr(T, 'CAPS', 0.0); bpy.ops.wm.read_factory_settings(use_empty=True); t0 = time.time(); obs, info, uvs, whole = [], {}, {}, {}
    AXIS = getattr(T, 'MIRROR', 0)
    for q in (0, 1, 2):
        P = level(T, q); gone = cull(P, q, getattr(T, 'ROOMS', {}), AXIS); print(f'L{q}: {gone} faces nobody sees left out', flush=True)
        for j in dict.fromkeys(p['joint'] for p in P):
            idx = [i for i, p in enumerate(P) if p['joint'] == j and p['mat'] not in LIT and p['f']]
            if idx: ob, base = mesh(f'L{q}.{j}', P, idx); ob['q'], ob['joint'] = q, j; info[ob.name] = (P, idx, base); obs.append(ob)
        for m, nm in LIT.items():
            for own in ('', two) if two else ('',):
                idx = [i for i, p in enumerate(P) if p['mat'] == m and p['f'] and (not two or p['joint'].startswith(two) == bool(own))]
                if idx: ob, _ = mesh(f'L{q}.{own}{nm}', P, idx); ob['q'], ob['lit'] = q, 1
    # ---- unwrap what has a place of its own
    for ob in obs:
        me = ob.data; tw = np.empty(len(me.polygons), np.int32); me.attributes['twin'].data.foreach_get('value', tw)
        me.polygons.foreach_set('select', tw == 0); select([ob]); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.uv.smart_project(angle_limit=math.radians(ANGLE), island_margin=0.0, area_weight=0.6, correct_aspect=False, scale_to_bounds=False); bpy.ops.object.mode_set(mode='OBJECT')
        # every face to the same metres a texel, times its share
        uv = np.empty(len(me.loops) * 2, np.float32); L = me.uv_layers['sheet'].data; L.foreach_get('uv', uv); uv = uv.reshape(-1, 2); P, idx, base = info[ob.name]
        area = np.empty(len(me.polygons)); me.polygons.foreach_get('area', area); ls = np.empty(len(me.polygons), np.int32); me.polygons.foreach_get('loop_start', ls); lt = np.empty(len(me.polygons), np.int32); me.polygons.foreach_get('loop_total', lt)
        def ua(k): q = uv[ls[k]:ls[k] + lt[k]]; return abs(np.sum(q[:, 0] * np.roll(q[:, 1], -1) - np.roll(q[:, 0], -1) * q[:, 1])) / 2
        U = np.array([ua(k) if tw[k] == 0 else 0 for k in range(len(tw))]); s = math.sqrt(area[tw == 0].sum() / max(U.sum(), 1e-12)); k0 = s * SCALE[ob['q']] * DENS.get(ob['joint'], 1.0)
        part = np.empty(len(me.polygons), np.int32); me.attributes['part'].data.foreach_get('value', part); op = np.concatenate([P[i]['open'] for i in idx])
        whole[ob.name] = islands(me, uv, np.flatnonzero(tw == 0).tolist())
        for isl in map(np.array, whole[ob.name]):
            w = area[isl]; o = float((op[isl] * w).sum() / max(w.sum(), 1e-9)); d = (1.5 if P[part[isl[0]]]['own'] else DENS.get(P[part[isl[0]]]['mat'], 1.0)) * min(1.0, 0.14 + 1.45 * o)
            if near: c = sum((me.polygons[int(k)].center * area[k] for k in isl), Vector()) / max(w.sum(), 1e-9); d *= near(ob['joint'], (c.x, c.z, -c.y))   # (NEAR in the script: finer where the eye is close, by the place)
            for k in isl: uv[ls[k]:ls[k] + lt[k]] *= k0 * 0.1 * d
        L.foreach_set('uv', uv.ravel()); uvs[ob.name] = uv.astype(np.float64)
    # ---- pack them all on one sheet
    isles = []
    for ob in obs:
        LI = [list(p.loop_indices) for p in ob.data.polygons]
        for isl in whole[ob.name]: isles += [(ob.name, ls, *box) for ls, box in split(uvs[ob.name], [LI[k] for k in isl])]
    W = np.array([(i[3], i[4]) for i in isles]); best = None
    k = math.sqrt(SIZE * SIZE * 0.7 / max((W[:, 0] * W[:, 1]).sum(), 1e-12)); step = 1.25; lo, hi = None, None
    for _ in range(9):
        r = skyline([(math.ceil(w * k) + PAD * 2, math.ceil(h * k) + PAD * 2) for w, h in W], SIZE)
        if r: best, lo = (k, r), k
        else: hi = k
        k = (lo + hi) / 2 if lo and hi else k * step if lo else k / step
    k, place = best
    for (name, ls, M, w, h), (x, y, turned) in zip(isles, place):
        q = (uvs[name][ls] @ M[:, :2].T + M[:, 2]) * k
        if turned: q = np.stack([h * k - q[:, 1], q[:, 0]], 1)
        uvs[name][ls] = (q + (x + PAD, y + PAD)) / SIZE
    # (every face with a place of its own has been given one: a face left where the unwrap had it is baked over others)
    for ob in obs:
        tw = np.empty(len(ob.data.polygons), np.int32); ob.data.attributes['twin'].data.foreach_get('value', tw); lt = np.empty(len(tw), np.int32); ob.data.polygons.foreach_get('loop_total', lt)
        own, got = int(lt[tw == 0].sum()), sum(len(i[1]) for i in isles if i[0] == ob.name)
        if own != got: sys.exit(f'{ob.name}: {own - got} corners of its own faces have no place on the sheet')
    # ---- the copies on their first one's place
    tot = {}
    for ob in obs:
        me = ob.data; P, idx, base = info[ob.name]; uv = uvs[ob.name]
        for i in idx:
            p = P[i]; t = p['twin']
            if t is None: continue
            T = P[t]; tn = f"L{ob['q']}.{T['joint']}"; fj = info[tn][2][t][1]; tm = bpy.data.objects[tn].data; n0 = {m: a for a, m in enumerate(T['was'])}
            for a, m in enumerate(p['was']):
                f = me.polygons[base[i][1] + a]; g = tm.polygons[fj + n0[p['src'][m]]]
                if p.get('like'):   # (the same vertices in the same order, unless a mirror turned it about)
                    own_ = list(P[i]['f0'][m]); th = list(T['f0'][m]); at = dict(zip(th, g.loop_indices))
                    for v, l in zip(own_, f.loop_indices): uv[l] = uvs[tn][at[v]]
                else:
                    kv = lambda q_, s_: tuple(round((s_ if k_ == AXIS else 1) * q_[k_] * 2000) for k_ in range(3)); at = {kv(T['v'][v], 1 if p.get('same') else -1): l for v, l in zip(T['f0'][p['src'][m]], g.loop_indices)}
                    for v, l in zip(p['f0'][m], f.loop_indices): uv[l] = uvs[tn][at[kv(p['v'][v], 1)]]
        tot[ob.name] = sum(len(p.vertices) - 2 for p in me.polygons)
    for ob in obs:   # (in triangles from here on: the bake and the game then see the very same surface)
        ob.data.uv_layers['sheet'].data.foreach_set('uv', uvs[ob.name].astype(np.float32).ravel()); bm = bmesh.new(); bm.from_mesh(ob.data); bmesh.ops.triangulate(bm, faces=bm.faces[:], quad_method='BEAUTY', ngon_method='BEAUTY'); bm.to_mesh(ob.data); bm.free()
    # how much of the sheet is used, and how fine it is
    o = next(o for o in obs if o.name == 'L0.' + MAIN[0]); me = o.data; uv = np.empty(len(me.loops) * 2, np.float32); me.uv_layers['sheet'].data.foreach_get('uv', uv); uv = uv.reshape(-1, 2); a = b = 0
    for p in me.polygons: q = uv[list(p.loop_indices)]; a += p.area; b += abs(np.sum(q[:, 0] * np.roll(q[:, 1], -1) - np.roll(q[:, 0], -1) * q[:, 1])) / 2
    for q in (0, 1, 2): L_ = {k[3:]: v for k, v in tot.items() if k[1] == str(q)}; print(f'L{q}', L_, sum(L_.values()), flush=True)
    used = sum(abs(np.sum(q[:, 0] * np.roll(q[:, 1], -1) - np.roll(q[:, 0], -1) * q[:, 1])) / 2 for ob in obs for uv in [np.array([l.uv for l in ob.data.uv_layers['sheet'].data])] for p, t in zip(ob.data.polygons, ob.data.attributes['twin'].data) if not t.value for q in [uv[list(p.loop_indices)]])
    print(f'SHEET {SIZE}, {used * 100:.0f}% used: {math.sqrt(b / a) * SIZE:.0f} texels a metre on the {MAIN[0]}, {k * 0.1:.0f} in the open, {len(isles)} islands, {time.time() - t0:.1f} s', flush=True)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(args[0]))
if __name__ == '__main__': main()
