# blender -b --python tools/blender/glb_head_paint.py -- <rigged .blend (glb_to_class.py's)> <albedo.png in> <albedo.png out> [normal.png in] [normal.png out]
# Repaints a generated model's head from its geometry: its texture had the face, hairline and ears painted where the
# mesh doesn't have them (eyes ~5 cm high, skin over the lower half of the sculpted quiff, the ears' pink off the ears).
# Hair above HAIRLINE (by the angle round the head), skin below it, both shaded by baked ambient occlusion so the
# sculpted ears, nose and sockets read; then eyes (solid black) and brows painted where the face is
# (FACE, measured on the mesh). The neck below NECK keeps its paint. Numbers for the modern rifleman GLB (2026-12-16).
import bpy, sys, os, math
import numpy as np

args = sys.argv[sys.argv.index('--') + 1:]
blend, src, dst = args[:3]
HEAD = dict(cx=0.0024, cy=-0.1118)          # the axis the hairline's angle is measured round
NECK = (1.470, 1.565)                      # triangles over the first are the head's; under the second only what's painted as skin is repainted (the chin, the neck - not the collar)
# |angle| (0 = facing -y, 90 = the side) -> hairline height: the quiff, temples, a sideburn ahead of the ear, over the
# ear (87-113 degrees, 1.554-1.616 m) and down behind it to the nape
HAIRLINE = ([0, 30, 55, 70, 76, 86, 92, 104, 116, 128, 145, 165, 180],
            [1.672, 1.670, 1.662, 1.648, 1.600, 1.598, 1.626, 1.630, 1.624, 1.600, 1.578, 1.565, 1.562])
FACE = dict(x=0.0030, eye_dx=0.034, eye_z=1.5966, eye_w=0.0090, eye_h=0.0052, iris=0.0063,
            brow_z=1.6125)
EAR = dict(th=(84, 116), z=(1.550, 1.620))

bpy.ops.wm.open_mainfile(filepath=blend)
g = next(o for o in bpy.data.objects if o.type == 'MESH' and o.get('lod0_of'))
me = g.data; me.calc_loop_triangles()
P = np.array([tuple(g.matrix_world @ v.co) for v in me.vertices])
NV = np.array([tuple((g.matrix_world.to_3x3() @ v.normal).normalized()) for v in me.vertices])
UV = np.array([tuple(d.uv) for d in me.uv_layers['atlas'].data])
tris = [(t.vertices[:], t.loops[:]) for t in me.loop_triangles]

im = bpy.data.images.load(src); S = im.size[0]
A = np.array(im.pixels[:], dtype=np.float32).reshape(S, S, 4)   # rows bottom-up: row = v * S

# ---- ambient occlusion baked into the atlas (Cycles)
def bake_ao():
    sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.samples = 24; sc.cycles.device = 'CPU'
    ao = bpy.data.images.new('ao', S, S, alpha=False, float_buffer=True)
    m = me.materials[0]; m.use_nodes = True
    n = m.node_tree.nodes.new('ShaderNodeTexImage'); n.image = ao
    for x in m.node_tree.nodes: x.select = False
    n.select = True; m.node_tree.nodes.active = n
    for mod in g.modifiers: mod.show_render = False
    bpy.context.view_layer.objects.active = g
    for o in bpy.data.objects: o.select_set(o is g)
    me.uv_layers.active = me.uv_layers['atlas']
    sc.render.bake.margin = 6
    bpy.ops.object.bake(type='AO')
    return np.array(ao.pixels[:], dtype=np.float32).reshape(S, S, 4)[..., 0]
AO = bake_ao()
print('AO baked', round(float(AO.mean()), 3))

# ---- every head texel: its place, normal
def raster(pts, cb, B):
    (x0, y0), (x1, y1), (x2, y2) = pts
    xa, xb = int(max(0, np.floor(min(x0, x1, x2)))), int(min(B - 1, np.ceil(max(x0, x1, x2))))
    ya, yb = int(max(0, np.floor(min(y0, y1, y2)))), int(min(B - 1, np.ceil(max(y0, y1, y2))))
    if xa > xb or ya > yb: return
    X, Y = np.meshgrid(np.arange(xa, xb + 1) + 0.5, np.arange(ya, yb + 1) + 0.5)
    d = (y1 - y2) * (x0 - x2) + (x2 - x1) * (y0 - y2)
    if abs(d) < 1e-14: return
    w0 = ((y1 - y2) * (X - x2) + (x2 - x1) * (Y - y2)) / d
    w1 = ((y2 - y0) * (X - x2) + (x0 - x2) * (Y - y2)) / d
    w2 = 1 - w0 - w1
    m = (w0 >= -1e-6) & (w1 >= -1e-6) & (w2 >= -1e-6)
    if m.any(): cb(X[m].astype(int), Y[m].astype(int), w0[m], w1[m], w2[m])

owner = np.zeros((S, S), bool); head = np.zeros((S, S), bool)
pos = np.zeros((S, S, 3), np.float32); nrm = np.zeros((S, S, 3), np.float32)
for vs, ls in tris:
    p, nv = P[list(vs)], NV[list(vs)]
    isHead = p[:, 2].mean() > NECK[0]
    u = UV[list(ls)]
    def put(ix, iy, w0, w1, w2, p=p, nv=nv, isHead=isHead):
        owner[iy, ix] = True
        if not isHead: return
        head[iy, ix] = True
        W = np.stack([w0, w1, w2], 1)
        pos[iy, ix] = W @ p; nn = W @ nv; nrm[iy, ix] = nn / np.linalg.norm(nn, axis=1, keepdims=True)
    raster([(uu[0] * S, uu[1] * S) for uu in u], put, S)
iy, ix = np.nonzero(head)
X, Nn = pos[iy, ix], nrm[iy, ix]
x, y, z = X[:, 0], X[:, 1], X[:, 2]
old = A[iy, ix, :3].copy()
print('head texels', len(ix))

# ---- value noise (positions in metres)
def hash3(i, j, k): return ((np.sin(i * 127.1 + j * 311.7 + k * 74.7) * 43758.5453) % 1.0)
def vnoise(q):
    f = np.floor(q); t = q - f; t = t * t * (3 - 2 * t)
    i, j, k = f[:, 0], f[:, 1], f[:, 2]; out = 0
    for a in (0, 1):
        for b in (0, 1):
            for c in (0, 1):
                w = (t[:, 0] if a else 1 - t[:, 0]) * (t[:, 1] if b else 1 - t[:, 1]) * (t[:, 2] if c else 1 - t[:, 2])
                out = out + w * hash3(i + a, j + b, k + c)
    return out
def fbm(q, o=3): return sum(vnoise(q * (2 ** n)) / (2 ** n) for n in range(o)) / sum(1 / 2 ** n for n in range(o))
def smooth(e0, e1, v): t = np.clip((v - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t)

# ---- the colours the texture means: skin from the cheeks, hair from the crown
th = np.degrees(np.arctan2(x - HEAD['cx'], -(y - HEAD['cy'])))
ath = np.abs(th)
def hue_skin(c): return (c[:, 0] - c[:, 2] > 0.25) & (c[:, 0] > 0.5)
cheek = (ath < 50) & (z > 1.555) & (z < 1.585) & (np.abs(x - FACE['x']) > 0.02) & hue_skin(old)
crown = (z > 1.71) & ~hue_skin(old)
skin = np.median(old[cheek], 0); hair = np.median(old[crown], 0)
lum = lambda c: c @ np.array([0.3, 0.55, 0.15])
skin = lum(skin) + (skin - lum(skin)) * 0.72          # a little less orange than the generator painted it
hair = hair * 0.82
print('skin', skin.round(3), 'hair', hair.round(3), 'from', int(cheek.sum()), int(crown.sum()), 'texels')

ao = AO[iy, ix]
# skin: AO, warmer and redder on the cheeks, nose and ears, a faint shadow of stubble round the jaw and upper lip
fx = x - FACE['x']
red = np.zeros_like(z)
red += 0.6 * np.exp(-(((np.abs(fx) - 0.035) / 0.016) ** 2 + ((z - 1.565) / 0.014) ** 2)) * (ath < 60)
red += 0.5 * np.exp(-((fx / 0.008) ** 2 + ((z - 1.567) / 0.012) ** 2)) * (ath < 40)
ear = smooth(EAR['th'][0] - 6, EAR['th'][0] + 4, ath) * smooth(EAR['th'][1] + 6, EAR['th'][1] - 4, ath) * smooth(EAR['z'][0] - 0.006, EAR['z'][0] + 0.006, z) * smooth(EAR['z'][1] + 0.006, EAR['z'][1] - 0.006, z)
red += 0.8 * ear
# stubble: a faint shadow over the jaw and upper lip, fading out every way (a band with a straight edge read as paint)
stub = 0.7 * np.exp(-(((z - 1.522) / 0.022) ** 2)) * smooth(85, 55, ath) + 0.5 * np.exp(-((fx / 0.02) ** 2 + ((z - 1.546) / 0.004) ** 2))
stub *= (1 - np.exp(-((fx / 0.024) ** 2 + ((z - 1.532) / 0.008) ** 2)) * 0.7)   # (not on the lips)
grain = fbm(X * 900.0, 2)
S_col = skin[None] * (0.94 + 0.12 * grain[:, None])
S_col = S_col * (1 + red[:, None] * np.array([0.06, -0.08, -0.08]))
S_col = S_col * (1 - np.clip(stub, 0, 1)[:, None] * 0.09 * np.array([1.0, 1.05, 1.0]))
S_col *= (0.62 + 0.38 * np.maximum(ao, 0.5))[:, None]   # (floored: two dents in the mesh's face read as scratches)

# hair: strands (noise stretched along the way it's combed: back over the top, down the sides), clumps, AO
comb = np.where((z > 1.68)[:, None], np.array([4.0, 0.6, 4.0]), np.array([4.0, 4.0, 0.7]))
strand = fbm(X * 600.0 * comb, 3); clump = fbm(X * 90.0, 2)
H_col = hair[None] * (0.7 + 0.45 * strand[:, None]) * (0.85 + 0.3 * clump[:, None])
H_col *= (0.35 + 0.65 * ao)[:, None]
zh = np.interp(ath, *HAIRLINE) + (fbm(X * 300.0, 2) - 0.5) * 0.004
edge = smooth(zh - 0.002, zh + 0.0035, z)                       # a soft hairline
col = S_col * (1 - edge[:, None]) + H_col * edge[:, None]
# short hair thinning into the skin just under the line: a darker band of growth
band = smooth(zh - 0.009, zh - 0.001, z) * (1 - edge)
col = col * (1 - band[:, None] * 0.25) + hair[None] * band[:, None] * 0.12

# ---- the face's features, on the front of the face
front = (Nn[:, 1] < -0.15) & (ath < 75)
def paint(mask, c, a):
    a = (np.clip(a, 0, 1) * mask)[:, None]
    c = np.asarray(c); c = c[None] if c.ndim == 1 else c
    col[:] = col * (1 - a) + c * a

for side in (-1, 1):
    ex = FACE['x'] + side * FACE['eye_dx']; ez = FACE['eye_z']
    dx = (x - ex) / FACE['eye_w']; dzv = z - ez
    s = np.clip(1 - dx ** 2, 0, 1)
    tilt = 0.0008 * dx * side                                  # outer corners a touch higher
    up = FACE['eye_h'] * s ** 0.75 + tilt; lo = -FACE['eye_h'] * 0.72 * s ** 0.9 + tilt
    inside = (np.abs(dx) < 1) & (dzv < up) & (dzv > lo)
    soft = smooth(0, 0.0006, up - dzv) * smooth(0, 0.0005, dzv - lo) * (np.abs(dx) < 1)
    # crease and socket shading round it
    ring = np.exp(-((dx / 1.25) ** 2 + ((dzv - 0.002) / 0.0075) ** 2)) * (1 - soft)
    col *= (1 - 0.18 * ring * front)[:, None]
    # the eye: solid black, as the texture painted it (whites and an iris read worse on this face), its almond the
    # old painted eye's size
    paint(front, np.array([0.025, 0.022, 0.02]), soft)

    # the brow: an arch over the ridge, thick at the inner end, tapering out, in strokes
    bx = (x - FACE['x']) * side                                # out from the middle
    t = (bx - 0.010) / 0.042                                   # 0 inner end .. 1 outer
    bz = FACE['brow_z'] + 0.0042 * np.sin(np.clip(t, 0, 1) * math.pi * 0.8) - 0.0018 * t - 0.0008
    thick = 0.0068 * (1 - t) + 0.0026 * t
    strokes = fbm(np.stack([(z - bz) * 1500.0 + bx * 900.0, bx * 300.0, y * 300.0], 1), 2)   # (hairs slanting up and out)
    bm = smooth(-0.05, 0.04, t) * smooth(1.05, 0.9, t) * smooth(thick * 0.62, thick * 0.12, np.abs(z - bz)) * (bx > 0)
    paint(front, np.array([0.17, 0.13, 0.10]) * (0.7 + 0.6 * strokes[:, None]), bm * (0.6 + 0.5 * strokes))

# (no mouth painted: the sculpt's lips carry it)

# ---- written back: blended into the neck's paint; the gutter round the head's islands grown from it
skinness = smooth(0.12, 0.25, old[:, 0] - old[:, 2]) * smooth(0.35, 0.5, old[:, 0])   # (the generator's orange skin; the collar is grey)
chin = smooth(-0.160, -0.175, y) * smooth(1.480, 1.492, z) * (ath < 60)   # (the chin, ahead of the collar: the generator painted the collar up onto it)
rn = np.hypot(x - HEAD['cx'], y - HEAD['cy'] - 0.002)
neck = smooth(1.508, 1.518, z) * (1 - (ath > 60) * (rn > 0.085) * (z < 1.53))   # (the neck down to the collar's lip, ~1.515 m: the collar stands out 9-10 cm from its axis, the neck 6-7)
jaw = smooth(-0.15, -0.4, Nn[:, 2]) * smooth(1.470, 1.480, z) * (ath < 110)   # (the jaw's underside, facing down: no collar faces that way)
k = np.maximum(np.maximum(np.maximum(neck, skinness), chin), jaw)
new = old * (1 - k[:, None]) + col * k[:, None]
out = A.copy(); out[iy, ix, :3] = np.clip(new, 0, 1)
done = head.copy()
for _ in range(6):
    nb = np.zeros((S, S, 4), np.float32); nc = np.zeros((S, S), np.float32)
    for dy, dx_ in ((0, 1), (0, -1), (1, 0), (-1, 0)):
        sd = np.roll(done, (dy, dx_), (0, 1)); nb += np.roll(out, (dy, dx_), (0, 1)) * sd[..., None]; nc += sd
    grow = (~done) & (~owner) & (nc > 0)
    out[grow] = nb[grow] / nc[grow][:, None]; done |= grow
out[..., 3] = 1
im2 = bpy.data.images.new('head', S, S, alpha=True); im2.colorspace_settings.name = im.colorspace_settings.name
im2.pixels.foreach_set(out.ravel()); im2.filepath_raw = dst; im2.file_format = 'PNG'; im2.save()
print('HEAD painted ->', dst)
if len(args) >= 5:   # the head's normal map flattened (roughness kept): it was baked against the split vertices and faceted the welded face
    nim = bpy.data.images.load(args[3]); nim.colorspace_settings.name = 'Non-Color'
    Nm = np.array(nim.pixels[:], dtype=np.float32).reshape(S, S, 4)
    kk = np.zeros((S, S), np.float32); kk[iy, ix] = k; kk[done & ~head] = 1   # (where the paint was redone, and its gutter)
    Nm[..., 0] = Nm[..., 0] * (1 - kk) + 0.5 * kk; Nm[..., 1] = Nm[..., 1] * (1 - kk) + 0.5 * kk
    n2 = bpy.data.images.new('nrm', S, S, alpha=True); n2.colorspace_settings.name = 'Non-Color'
    n2.pixels.foreach_set(Nm.ravel()); n2.filepath_raw = args[4]; n2.file_format = 'PNG'; n2.save()
    print('NORMAL flattened ->', args[4])
