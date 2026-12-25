# The soldiers' smallest level, for one a few pixels tall and for its shadow: a class's far level (LOD2, read back from
# characters.bin) thinned to 560 triangles, fitted to it again, on the same bones and the same sheet.
#   blender -b --factory-startup --python tools/blender/tiny_levels.py -- <out .blend> [--only a,b] [--tris 560] [--models public/models]
#   then, a class at a time: install_levels.py -- --tiny <out .blend> <class>
# At that size a soldier is his outline, so the mesh is moved to where the far level's surface lies on the whole (FULL
# metres outside it: at 0 his outline comes out as large as before, on average), and more corners are kept where a
# limb folds (JOINT). A triangle can't show what's painted under it, so it has one colour: the mean of what the far level
# shows there from as far away, found again as a spot of the class's own sheet that is that colour (and flat, and as
# rough) - its three corners share that place, so the sheet's seams don't matter. Neighbours of about one colour (ALIKE)
# share theirs, and with it their vertices. The normals are fitted to the far level's too.
# One object a class in the .blend, named after it: vertex groups by bone, 'atlas' UVs, materials with the runtime's 'mid'.
import bpy, heapq, json, os, sys
import numpy as np
from mathutils.bvhtree import BVHTree

HERE = os.path.dirname(os.path.abspath(__file__)); args = sys.argv[sys.argv.index('--') + 1:]
def opt(n, v): return type(v)(args[args.index(n) + 1]) if n in args else v
OUT = os.path.abspath(args[0]); TRIS = opt('--tris', 560); MODELS = os.path.abspath(opt('--models', os.path.join(HERE, '..', '..', 'public', 'models')))
FULL, ALIKE, CELL, JOINT = opt('--full', 0.0), opt('--alike', 0.05), 16, opt('--joint', 0.9)   # (JOINT: how much less is taken where a limb folds, or it is drawn straight across the back of a bent knee)
LIFT = {'rifleman': 1.03, 'medic': 0.96, 'rifleman_k': 1.12, 'medic_k': 1.04, 'engineer_k': 1.10}   # paler than the far level's mean by this much: his kit's bright edges lie where they're seen and lit, and an even mean came out that much darker in the game
rng = np.random.default_rng(5)

def far_level(blob, entry):
    """LOD2 as it's written: corners welded by place, and what each corner shows"""
    l = entry['lods'][2]; v = np.frombuffer(blob, np.uint8, l['vc'] * 32, l['vo']).reshape(-1, 32); P = v[:, :12].copy().view('<f4').reshape(-1, 3).astype(float)
    I = np.frombuffer(blob, '<u4' if l['u32'] else '<u2', l['ic'], l['io']).reshape(-1, 3).astype(int); at = {}; ids = np.array([at.setdefault(tuple(np.round(p, 5)), len(at)) for p in P])
    return dict(P=P, I=I, ids=ids, U=np.array(list(at)), T=ids[I], uv=v[:, 20:24].copy().view('<u2').astype(float) / 65535, mid=v[:, 15].view(np.int8).astype(int), N=v[:, 12:15].view(np.int8) / 127.0, J=v[:, 24:28].astype(int), W=v[:, 28:32] / 255.0)
def tree(V, F): return BVHTree.FromPolygons([tuple(p) for p in V], [tuple(int(i) for i in t) for t in F])
def spread(V, F, n):
    """n places spread evenly over a mesh: their faces, their weights on its corners"""
    a = np.linalg.norm(np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]]), axis=1); f = np.sort(rng.choice(len(F), n, p=a / a.sum())); r = np.sort(rng.random((n, 2)), axis=1); return f, np.stack([r[:, 0], r[:, 1] - r[:, 0], 1 - r[:, 1]], 1)
def normals(V, F):
    n = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]]); return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)
def bary(p, a, b, c):
    u, v, q = b - a, c - a, p - a; uu, uv, vv, uq, vq = u @ u, u @ v, v @ v, u @ q, v @ q; d = max(uu * vv - uv * uv, 1e-18); w = np.clip([(vv * uq - uv * vq) / d, (uu * vq - uv * uq) / d], 0, 1); s = max(1.0, w.sum()); return np.array([1 - w.sum() / s, w[0] / s, w[1] / s])

def bends(L, names):
    """how much each corner of the far level sits at a joint that folds (knee, elbow, hip, ankle, shoulder): shared by its two bones"""
    fold = [(names.index(a + k), names.index(b + k)) for k in ('_l', '_r') for a, b in (('thigh', 'calf'), ('upperarm', 'lowerarm'), ('calf', 'foot'))]; m = np.zeros(len(L['U'])); at = np.zeros((len(L['P']), len(names))); np.add.at(at, (np.arange(len(at))[:, None], L['J']), L['W'])
    v = np.zeros(len(at))
    for a, b in fold: v = np.maximum(v, np.minimum(at[:, a], at[:, b]) * 2)
    np.maximum.at(m, L['ids'], v); return m
def thin(L, names):
    me = bpy.data.meshes.new('t'); me.from_pydata(L['U'].tolist(), [], L['T'].tolist()); o = bpy.data.objects.new('t', me); bpy.context.collection.objects.link(o)
    d = o.modifiers.new('d', 'DECIMATE'); d.ratio = TRIS / len(L['T']); d.use_collapse_triangulate = True; g = o.vertex_groups.new(name='thin'); [g.add([i], 1 - JOINT * min(1.0, x * 1.6), 'REPLACE') for i, x in enumerate(bends(L, names))]; d.vertex_group = 'thin'; d.vertex_group_factor = 1.0
    ev = o.evaluated_get(bpy.context.evaluated_depsgraph_get()); m = ev.to_mesh(); m.calc_loop_triangles(); V = np.array([v.co[:] for v in m.vertices], float); F = np.array([t.vertices[:] for t in m.loop_triangles], int); ev.to_mesh_clear(); bpy.data.objects.remove(o); return V, F
def fit(L, V, F, rounds=8, hold=0.06):
    """the corners moved so the thin mesh's faces lie, on the whole, on the far level's surface, FULL outside it: points of
    both, each with the nearest place of the other, along the normals there; every corner held a little to where it was"""
    n = len(V); fn = normals(L['U'], L['T']); T2 = tree(L['U'], L['T']); fa, wa = spread(L['U'], L['T'], 9000); A = (L['U'][L['T'][fa]] * wa[..., None]).sum(1)
    for _ in range(rounds):
        nn = normals(V, F); T1 = tree(V, F); f, w = spread(V, F, 9000); S = (V[F[f]] * w[..., None]).sum(1); face, wt, to, nr = [], [], [], []
        for i in range(len(S)):
            h = T2.find_nearest(tuple(S[i])); q = fn[h[2]]
            if np.dot(q, nn[f[i]]) > 0.35: face.append(f[i]); wt.append(w[i]); to.append(np.array(h[0]) + q * FULL); nr.append(q)
        for p, k in zip(A, fa):
            h = T1.find_nearest(tuple(p)); q = fn[k]
            if np.dot(q, nn[h[2]]) > 0.35: face.append(h[2]); wt.append(bary(np.array(h[0]), *V[F[h[2]]])); to.append(p + q * FULL); nr.append(q)
        nr, wt = np.array(nr), np.array(wt); col = (F[np.array(face)][:, :, None] * 3 + np.arange(3)).reshape(len(nr), 9); row = (wt[:, :, None] * nr[:, None]).reshape(len(nr), 9); rhs = (np.array(to) * nr).sum(1)
        ATA, ATb = np.zeros((n * 3, n * 3)), np.zeros(n * 3); np.add.at(ATA, (col[:, :, None], col[:, None, :]), row[:, :, None] * row[:, None, :]); np.add.at(ATb, col, row * rhs[:, None])
        k = hold * np.trace(ATA) / (n * 3); V = np.linalg.solve(ATA + np.eye(n * 3) * k, ATb + V.ravel() * k).reshape(-1, 3)
        for i, p in enumerate(V):   # (no corner far off the surface: a fingertip's had run 7 cm out)
            h = T2.find_nearest(tuple(p)); V[i] = np.array(h[0]) + (p - np.array(h[0])) * min(1.0, 0.025 / max(h[3], 1e-9))
    return V

def light(L, V, F):
    """a normal for each corner, so the faces between them take the light as the far level's do there (their own, smoothed, leaned down: he came out a tenth darker)"""
    f, w = spread(L['U'], L['T'], 20000); N = (L['N'][L['I'][f]] * w[..., None]).sum(1); N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9); p = (L['U'][L['T'][f]] * w[..., None]).sum(1); T1 = tree(V, F); fn = normals(V, F); n = len(V); A, b = np.eye(n) * 0.5, np.zeros((n, 3))
    own = np.zeros((n, 3)); [np.add.at(own, F[:, k], fn) for k in range(3)]; b += 0.5 * own / np.maximum(np.linalg.norm(own, axis=1, keepdims=True), 1e-9)
    for q, m in zip(p, N):
        h = T1.find_nearest(tuple(q)); t = F[h[2]]
        if fn[h[2]] @ m > 0: x = bary(np.array(h[0]), *V[t]); A[np.ix_(t, t)] += np.outer(x, x); b[t] += np.outer(x, m)
    r = np.linalg.solve(A, b); return r / np.maximum(np.linalg.norm(r, axis=1, keepdims=True), 1e-9)
def sheet(path):
    im = bpy.data.images.load(path); im.colorspace_settings.name = 'Non-Color'; im.alpha_mode = 'CHANNEL_PACKED'; w, h = im.size; a = np.empty(w * h * 4, np.float32); im.pixels.foreach_get(a); bpy.data.images.remove(im); return a.reshape(h, w, 4)[::-1]   # (row 0 on top, as the game's v)
lin = lambda c: np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4); srgb = lambda c: np.where(c <= 0.0031308, c * 12.92, 1.055 * np.maximum(c, 1e-9) ** (1 / 2.4) - 0.055)
def look(a, uv): h, w = a.shape[:2]; return a[np.clip((uv[:, 1] * h).astype(int), 0, h - 1), np.clip((uv[:, 0] * w).astype(int), 0, w - 1)]
def far_off(L, a, uv, tall=13):
    """the sheet as the far level reads it when he's that many pixels tall: from its smaller copies (mips), where a good part is what lies beside his patches"""
    area = lambda p: np.linalg.norm(np.cross(np.pad(p[L['I'][:, 1]] - p[L['I'][:, 0]], ((0, 0), (0, 3 - p.shape[1]))), np.pad(p[L['I'][:, 2]] - p[L['I'][:, 0]], ((0, 0), (0, 3 - p.shape[1])))), axis=1).sum()
    size = a.shape[0]; m = max(0.0, np.log2(np.sqrt(area(L['uv']) / area(L['P'])) * size / (tall / 1.8))); out = 0
    for k, w in ((int(m), 1 - m % 1), (int(m) + 1, m % 1)):
        n = size >> k; q = a.reshape(n, 1 << k, n, 1 << k, -1).mean((1, 3)); x, y = uv[:, 0] * n - 0.5, uv[:, 1] * n - 0.5; i, j = np.floor(x).astype(int), np.floor(y).astype(int); fx, fy = (x - i)[:, None], (y - j)[:, None]; g = lambda b, c: q[np.clip(c, 0, n - 1), np.clip(b, 0, n - 1)]
        out = out + w * ((g(i, j) * (1 - fx) + g(i + 1, j) * fx) * (1 - fy) + (g(i, j + 1) * (1 - fx) + g(i + 1, j + 1) * fx) * fy)
    return out
def cells(alb, nrm):
    """the sheet in squares: the mean colour, how far from even, how flat and how rough each is"""
    n = alb.shape[0] // CELL; sq = lambda a: a.reshape(n, CELL, n, CELL, -1).transpose(0, 2, 1, 3, 4).reshape(n * n, CELL * CELL, -1); m = nrm.shape[0] // n; q = nrm.reshape(n, m, n, m, 4).transpose(0, 2, 1, 3, 4).reshape(n * n, m * m, 4)
    a = sq(alb); c = lin(a[..., :3]); return n, srgb(c.mean(1)), a[..., :3].std(1).max(1), a[..., 3].min(1) > 0.9, np.abs(q[..., :2] * 2 - 1).mean((1, 2)), q[..., 2].mean(1)

def paint(L, V, F, alb, nrm, lift=1.0):
    """a colour, a roughness and a material for every face, then a place of the sheet for each"""
    f, w = spread(L['U'], L['T'], 60000); t = L['I'][f]; p = (L['P'][t] * w[..., None]).sum(1); uv = (L['uv'][t] * w[..., None]).sum(1); mid = L['mid'][t[:, 0]]; c, r = far_off(L, lin(alb[..., :3]), uv), far_off(L, nrm[..., 2:3], uv)[:, 0]
    T1 = tree(V, F); on = np.array([T1.find_nearest(tuple(q))[2] for q in p]); nf = len(F); C, R, M = np.zeros((nf, 3)), np.zeros(nf), np.zeros(nf, int); T2 = tree(L['U'], L['T'])
    for i in range(nf):
        k = np.flatnonzero(on == i)
        if len(k) < 3: g = V[F[i]].mean(0); k = np.argsort(((p - g) ** 2).sum(1))[:12]
        M[i] = np.bincount(mid[k]).argmax(); j = k[mid[k] == M[i]]; C[i] = srgb(np.minimum(1, c[k].mean(0) * lift)); R[i] = r[j].mean()
    edge = {}; [edge.setdefault(tuple(sorted((int(a), int(b)))), []).append(i) for i, x in enumerate(F) for a, b in zip(x, np.roll(x, -1))]; area = np.linalg.norm(np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]]), axis=1)
    lab = list(range(nf)); grp = {i: (C[i] * area[i], R[i] * area[i], area[i]) for i in range(nf)}   # neighbours alike put together, the likest first
    def of(i):
        while lab[i] != i: lab[i] = lab[lab[i]]; i = lab[i]
        return i
    near = lambda a, b: float(np.abs(grp[a][0] / grp[a][2] - grp[b][0] / grp[b][2]).max()); pair = [q for q in edge.values() if len(q) == 2 and M[q[0]] == M[q[1]]]; heap = [(near(*q), *q) for q in pair]; heapq.heapify(heap); by = {}
    for a, b in pair: by.setdefault(a, set()).add(b); by.setdefault(b, set()).add(a)
    while heap:
        d, a, b = heapq.heappop(heap)
        if a not in grp or b not in grp: continue
        if abs(d - near(a, b)) > 1e-9: continue   # (one of them has grown since: it's in there again as it is now)
        if d >= ALIKE: break
        lab[b] = a; grp[a] = tuple(x + y for x, y in zip(grp[a], grp.pop(b))); by[a] |= by.pop(b); by[a] -= {a, b}
        for c in by[a]: by[c].discard(b); by[c].add(a); heapq.heappush(heap, (near(a, c), a, c))
    n, cc, dev, solid, bump, rough = cells(alb, nrm); UV = np.zeros((nf, 2)); worst = 0.0
    for g, (sc, sr, s) in grp.items():
        col, ro = sc / s, sr / s; e = np.abs(cc - col).max(1) + dev * 0.4 + bump * 0.25 + np.abs(rough - ro) * 0.12 + (~solid) * 9.0; best = None
        for k in np.argsort(e)[:60]:   # in the likeliest squares, the texel nearest the colour, away from the edges (the phones' map has half of them)
            y, x = divmod(int(k), n); sq = alb[y * CELL + 3:y * CELL + CELL - 3, x * CELL + 3:x * CELL + CELL - 3, :3]; b = np.stack([sq[:-1, :-1], sq[1:, :-1], sq[:-1, 1:], sq[1:, 1:]]).mean(0); q = np.abs(b - col).max(2); j = np.unravel_index(q.argmin(), q.shape); d = float(q[j]) + float(e[k]) * 0.3
            if best is None or d < best[0]: best = (d, (x * CELL + 4 + j[1]) / alb.shape[0], (y * CELL + 4 + j[0]) / alb.shape[0])
        _, u, v = best
        z = np.pi / 7 / 2048; u, v = round(u / z) * z, round(v / z) * z   # (where the shader's weave crosses nothing: it is drawn from the UV, SKIN_FS)
        worst = max(worst, float(np.abs(look(alb, np.array([[u, v]]))[0, :3] - col).max()))
        for i in range(nf):
            if of(i) == g: UV[i] = u, v
    return UV, M, len(grp), worst

def bones_of(L, V, names):
    """each corner on the bones of the far level where it lies: the four that carry the most there"""
    T2 = tree(L['U'], L['T']); out = []
    for p in V:
        h = T2.find_nearest(tuple(p)); t = L['I'][h[2]]; b = bary(np.array(h[0]), *L['P'][t]); w = {}
        for i, q in zip(t, b):
            for j, x in zip(L['J'][i], L['W'][i]):
                if x > 0: w[j] = w.get(j, 0) + q * x
        k = sorted(w.items(), key=lambda a: -a[1])[:4]; s = sum(x for _, x in k); out.append([(names[j], x / s) for j, x in k if x / s > 0.01])
    return out

man = json.load(open(os.path.join(MODELS, 'characters.json'))); blob = open(os.path.join(MODELS, 'characters.bin'), 'rb').read()
bpy.ops.wm.read_factory_settings(use_empty=True)
for cls in opt('--only', ','.join(man['classes'])).split(','):
    e = man['classes'][cls]; L = far_level(blob, e); names = [b['name'] for b in e['bones']]; V, F = thin(L, names); V = fit(L, V, F); UV, M, spots, worst = paint(L, V, F, sheet(os.path.join(MODELS, e['albedo'])), sheet(os.path.join(MODELS, e['normal'])), LIFT.get(cls, 1.0))
    V[:, 1] = np.maximum(V[:, 1], L['U'][:, 1].min()); s = e['scale']; me = bpy.data.meshes.new(cls); me.from_pydata([(-p[0] / s, p[2] / s, p[1] / s) for p in V], [], F.tolist())   # (Blender's axes, unscaled: as build_characters.py far_from_bin)
    o = bpy.data.objects.new(cls, me); bpy.context.collection.objects.link(o); o['body'] = True; mids = sorted(set(M.tolist()))
    for k in mids: m = bpy.data.materials.new(f'{cls}.{k}'); m['mid'] = k; me.materials.append(m)
    uv = me.uv_layers.new(name='atlas').data
    for p in me.polygons:
        p.material_index = mids.index(int(M[p.index])); p.use_smooth = True
        for i in p.loop_indices: uv[i].uv = (UV[p.index][0], 1 - UV[p.index][1])
    me.normals_split_custom_set_from_vertices([(-q[0], q[2], q[1]) for q in light(L, V, F)]); g = {}
    for i, w in enumerate(bones_of(L, V, names)):
        for b, x in w: g.setdefault(b, o.vertex_groups.new(name=b) if b not in g else g[b]).add([i], x, 'REPLACE')
    T = tree(V, F); d = [T.find_nearest(tuple(p))[3] for p in L['U']]; print(f'TINY {cls} {len(F)} triangles, {len(V)} corners, {spots} colours (off by {worst * 255:.0f} of 255 at most), {np.mean(d) * 1e3:.1f} mm from the far level, 95% within {np.quantile(d, .95) * 1e3:.0f}', flush=True)
bpy.ops.wm.save_as_mainfile(filepath=OUT)
