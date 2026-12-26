"""What the game loads, out of a vehicle's levels and their bake: blender -b --factory-startup --python sheet.py -- <low .blend> <bake dir> <out dir> <prefix> [--size 2048] [--small 1024: the phones' maps] [--maps | --meshes] [--q 80] [--ao 1: the occlusion to this power, under 1 lifts a room people fight in, its corners still the darkest] [--aq 60: the alphas', most of a file's size] [--unit 0.1: a weapon's, modelled ten times as large (../weapons/gun.py)] [--gear: a weapon's: its meshes named as its joints, its maps wpn_<prefix>_, the metal where a vehicle's have the paint]
Meshes: a models.bin / models.json as build_models.py writes them, for append-meshes.js: <prefix>_<joint> with its _l1 and
_l2, nine floats a vertex (pos3 normal3 ao1 uv2: `s` 9, `sheet` the prefix); the lamps and tail lights seven, as any mesh.
Maps: veh_<prefix>_albedo.webp and _normal.webp, and _1k of each (so named whatever its size). Albedo: what isn't paint in rgb (sRGB), how much of the
vehicle's paint shows in a (/ PAINT_MAX: the game lays its camouflage there, colour = rgb + a * PAINT_MAX * paint).
Normal: the tangent normal in rg, the roughness in b, the occlusion in a. The first row is v = 0."""
import bpy, sys, os, json, subprocess, math, time, zlib, struct
import numpy as np
args = sys.argv[sys.argv.index('--') + 1:]; low, bake, out, pre = os.path.abspath(args[0]), args[1], args[2], args[3]; os.makedirs(out, exist_ok=True); t0 = time.time()
def opt(n, v): return type(v)(args[args.index(n) + 1]) if n in args else v
SIZE, SECOND, AS = opt('--size', 2048), opt('--second', ''), opt('--as', ''); SMALL = opt('--small', SIZE // 2); UNIT, GEAR = opt('--unit', 1.0), '--gear' in args; FILE = ('wpn_' if GEAR else 'veh_') + pre   # (--second b_: the joints so named are the other make's, on the same sheet: <prefix>b_<joint>, or --as <prefix> their own)

def meshes():
    bpy.ops.wm.open_mainfile(filepath=low); blob = bytearray(); man = {}
    for o in sorted((o for o in bpy.data.objects if o.type == 'MESH' and 'q' in o), key=lambda o: o.name):
        me = o.data; n = len(me.polygons); assert all(len(p.vertices) == 3 for p in me.polygons) or 'lit' in o; me.calc_loop_triangles(); L = np.array([t.loops[:] for t in me.loop_triangles]).ravel()
        co = np.empty(len(me.vertices) * 3, np.float32); me.vertices.foreach_get('co', co); vi = np.empty(len(me.loops), np.int32); me.loops.foreach_get('vertex_index', vi); nn = np.array([c.vector[:] for c in me.corner_normals], np.float32)
        P, N = co.reshape(-1, 3)[vi][L], nn[L]; sw = lambda a: np.stack([a[:, 0], a[:, 2], -a[:, 1]], 1); P, N = sw(P), sw(N); cols = [P, N, np.ones((len(P), 1), np.float32)]   # (Blender's axes to the game's)
        sheet = 'joint' in o
        if sheet: uv = np.empty(len(me.loops) * 2, np.float32); me.uv_layers['sheet'].data.foreach_get('uv', uv); cols.append(np.clip(uv.reshape(-1, 2)[L], 0, 1))
        V = np.concatenate(cols, 1).astype(np.float32); key = np.round(V * np.array([20000] * 3 + [500] * 3 + [1] + [65535] * (2 * sheet))).astype(np.int64); _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True); inv = inv.ravel()
        order = np.full(len(first), -1, np.int64); idx = np.empty(len(inv), np.int64); k = 0   # (in the order the triangles use them)
        for i, a in enumerate(inv):
            if order[a] < 0: order[a] = k; k += 1
            idx[i] = order[a]
        vs = np.empty((k, V.shape[1]), np.float32); vs[order] = V[first]; vs[:, :3] *= UNIT; q, j = o.name[1], o.name[3:]; two = SECOND and j.startswith(SECOND); name = (j if GEAR else f"{(AS or pre + 'b') if two else pre}_{j[len(SECOND):] if two else j}") + ('' if q == '0' else f'_l{q}')
        vo = len(blob); blob += vs.tobytes(); io = len(blob); blob += idx.astype(np.uint16).tobytes(); blob += b'\0' * (-len(blob) % 4); assert k < 65536
        man[name] = dict(vo=vo, vc=k, io=io, ic=len(idx), min=[round(float(x), 4) for x in vs[:, :3].min(0)], max=[round(float(x), 4) for x in vs[:, :3].max(0)], cull=1, **(dict(s=9, sheet=pre) if sheet else {}))
    open(os.path.join(out, 'models.bin'), 'wb').write(blob); json.dump(dict(meshes=man, sheets={pre: {**(dict(gear=1) if GEAR else {}), **{k + s: f'{FILE}_{k}{t}.webp' for k in ('albedo', 'normal') for s, t in (('', ''), ('Small', '_1k'))}}}), open(os.path.join(out, 'models.json'), 'w')); print(f'MESHES {len(man)}, {len(blob) / 1e6:.2f} MB', flush=True)

def halve(a, w):   # (the texels a ray found, weighed; the rest left out)
    n = a.shape[0] // 2; f = lambda x: x.reshape(n, 2, n, 2, -1).sum((1, 3)); W = f(w[..., None]); return f(a * w[..., None]) / np.maximum(W, 1e-6), (W[..., 0] > 0).astype(np.float32)
def shrink(a, n):
    """a filled map at n texels a side, each the mean of what it covers (n needn't divide the old size)"""
    N = a.shape[0]
    if N == n * 2: return a.reshape(n, 2, n, 2, -1).mean((1, 3))
    e = np.arange(n + 1) * N / n; lo = np.floor(e[:-1]).astype(int)
    for _ in range(2):   # (down the rows, then the same along them)
        b = 0
        for k in range(int(N / n) + 2):
            i = np.minimum(lo + k, N - 1); part = np.clip(np.minimum(e[1:], lo + k + 1) - np.maximum(e[:-1], lo + k), 0, None) * n / N; b = b + a[i] * part.astype(np.float32)[:, None, None]
        a = b.swapaxes(0, 1)
    return a
def fill(a, w):
    """what no ray found takes its neighbours' (each mip level's gaps from the level below it): no dark seams, at any distance"""
    if a.shape[0] == 1: return a
    b = fill(*halve(a, w)); return np.where(w[..., None] > 0, a, b.repeat(2, 0).repeat(2, 1))
def png(path, px):
    """RGBA bytes as a PNG (cwebp on Windows reads no PAM)"""
    h, w = px.shape[:2]; part = lambda k, d: struct.pack('>I', len(d)) + k + d + struct.pack('>I', zlib.crc32(k + d)); rows = np.concatenate([np.zeros((h, 1), np.uint8), px.reshape(h, w * 4)], 1).tobytes()
    open(path, 'wb').write(b'\x89PNG\r\n\x1a\n' + part(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0)) + part(b'IDAT', zlib.compress(rows, 1)) + part(b'IEND', b''))
def maps():
    L = {k: np.load(os.path.join(bake, k + '.npy')).astype(np.float32) for k in ('colour', 'rest', 'normal')}; r = L['rest']; w = (r[..., 0] > 1.5).astype(np.float32); n = L['normal'] * 2 - 1
    paint = np.clip(r[..., :1] - 2, 0, 1); a = np.concatenate([np.clip(L['colour'], 0, 1), paint, n, r[..., 1:2], np.clip(r[..., 2:3], 0, 1) ** opt('--ao', 1.0)], 2); del L
    while a.shape[0] > SIZE: a, w = halve(a, w)
    full, had = fill(a, w), w.mean()
    for size, tail, q in ((SIZE, '', opt('--q', 80)), (SMALL, '_1k', 86)):
        m = shrink(full, size) if tail else full; N = m[..., 4:7]; l = np.linalg.norm(N, axis=2, keepdims=True); N = N / np.maximum(l, 1e-6)
        rough = np.clip(np.sqrt(m[..., 7:8] ** 2 + np.clip(1 - l, 0, 0.35) * 0.5), 0.04, 1)   # (what's too fine for a texel makes it rougher)
        lin = m[..., :3]; srgb = np.where(lin <= 0.0031308, lin * 12.92, 1.055 * np.power(np.maximum(lin, 1e-8), 1 / 2.4) - 0.055)
        for kind, px, aq in (('albedo', np.concatenate([srgb, m[..., 3:4]], 2), opt('--aq', 60)), ('normal', np.concatenate([N[..., :2] * 0.5 + 0.5, rough, m[..., 8:9]], 2), opt('--aq', 60))):
            f = os.path.join(out, f'{FILE}_{kind}{tail}'); png(f + '.png', np.round(np.clip(px, 0, 1) * 255).astype(np.uint8))
            subprocess.run(['cwebp', '-quiet', '-exact', '-m', '6', '-sharp_yuv', '-q', str(q), '-alpha_q', str(aq), f + '.png', '-o', f + '.webp'], check=True); os.remove(f + '.png'); print(f'{os.path.basename(f)}.webp {os.path.getsize(f + ".webp") / 1e6:.2f} MB', flush=True)
    print(f'MAPS {had * 100:.0f}% of the texels baked, {time.time() - t0:.0f} s', flush=True)
if '--maps' not in args: meshes()
if '--meshes' not in args: maps()
