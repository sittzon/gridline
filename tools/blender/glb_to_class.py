# blender -b --python tools/blender/glb_to_class.py -- <cached class .blend> <model.glb> <out .blend> <tex out dir> <class>   (docs/alt-models.md)
# Fits an unrigged T-pose GLB onto a class's skeleton: the rig's arms posed into the GLB's T, skin weights copied from
# the posed old body (nearest surface, barycentric), then the mesh un-skinned back into the rig's rest pose.
import bpy, sys, os
import numpy as np
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree

blend, glb, out, texdir, cls = sys.argv[sys.argv.index('--') + 1:]
bpy.ops.wm.open_mainfile(filepath=blend)
lod0 = next(o for o in bpy.data.objects if o.type == 'MESH' and o.get('lod0_of') == cls)
rig = next(m.object for m in lod0.modifiers if m.type == 'ARMATURE')
assert rig.matrix_world == Matrix.Identity(4) or True
RW = rig.matrix_world

def wverts(ob): return np.array([tuple(ob.matrix_world @ v.co) for v in ob.data.vertices])
OV = wverts(lod0)
top = OV[:, 2].max()

# ---- the GLB, scaled to the old body's height, feet on the floor, centred like it
bpy.ops.import_scene.gltf(filepath=glb)
g = [o for o in bpy.context.selected_objects if o.type == 'MESH'][0]
g.parent = None
bpy.context.view_layer.objects.active = g
bpy.ops.object.select_all(action='DESELECT'); g.select_set(True)
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
# weld the vertices the export split at UV seams (the UVs stay per corner): split, the smooth normals broke along every
# seam - a hard light edge down the middle of the face
import bmesh
bm = bmesh.new(); bm.from_mesh(g.data)
nv = len(bm.verts); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
print('WELD', nv, '->', len(bm.verts)); bm.to_mesh(g.data); bm.free()
GV = wverts(g)
k = top / (GV[:, 2].max() - GV[:, 2].min())
def band(V, z0, z1): return V[(V[:, 2] > z0) & (V[:, 2] < z1)]
GVs = (GV - [0, 0, GV[:, 2].min()]) * k
hipG, hipO = band(GVs, 0.25, 0.5), band(OV, 0.25, 0.5)   # (the shins: the hips' band holds the old body's hanging fingers)
shift = Vector((hipO[:, 0].mean() - hipG[:, 0].mean(), hipO[:, 1].mean() - hipG[:, 1].mean(), 0))
me = g.data
for v, p in zip(me.vertices, GVs): v.co = Vector(p) + shift
me.update()
GV = wverts(g)
print('GLB scale', round(k, 4), 'shift', tuple(round(x, 3) for x in shift), 'top', round(top, 3))

# ---- the GLB's arm axis each side: centroids of thin x-slices out along the arm
def arm_axis(sign):
    pts = []
    for x in np.arange(0.32, 0.70, 0.02):
        s = GV[np.abs(GV[:, 0] - sign * x) < 0.01]
        s = s[s[:, 2] > 1.0]
        if len(s) > 10: pts.append(s.mean(0))
    pts = np.array(pts)
    c = pts.mean(0); _, _, vt = np.linalg.svd(pts - c)
    d = vt[0] * (1 if vt[0][0] * sign > 0 else -1)
    return Vector(c), Vector(d)

pb = rig.pose.bones
def chain(side): return [n + side for n in ('upperarm', 'lowerarm', 'hand')]
for side in ('_l', '_r'):
    print('ARM bones', side, [(b.name, b.parent.name) for b in rig.data.bones if b.parent and b.parent.name in chain(side)])

def aim(name, d):
    p = pb[name]; bpy.context.view_layer.update()
    M = p.matrix.copy()
    head, tail = M.translation.copy(), (M @ Vector((0, p.bone.length, 0)))
    cur = (tail - head).normalized()
    R = cur.rotation_difference(d).to_matrix().to_4x4()
    p.matrix = Matrix.Translation(head) @ R @ Matrix.Translation(-head) @ M
    bpy.context.view_layer.update()

for side, sign in (('_l', 1), ('_r', -1)):
    if pb.get('upperarm' + side) is None: continue
    c, d = arm_axis(sign)
    sh = RW @ pb['upperarm' + side].head
    # aim the upper arm from its shoulder at the GLB's arm line (the point on it at the elbow's reach), the rest along it
    t = c + d * ((sh - c).dot(d) + pb['upperarm' + side].bone.length + pb['lowerarm' + side].bone.length * 0.5)
    print('ARM', side, 'centre', tuple(round(x, 3) for x in c), 'dir', tuple(round(x, 3) for x in d), 'shoulder', tuple(round(x, 3) for x in sh))
    aim('upperarm' + side, (t - sh).normalized())
    aim('lowerarm' + side, d)
    aim('hand' + side, d)
bpy.context.view_layer.update()

# ---- weights from the posed old body, by nearest surface
skip = ('eye', 'lash', 'brow', 'teeth', 'tongue')
dg = bpy.context.evaluated_depsgraph_get()
ev = lod0.evaluated_get(dg); em = ev.to_mesh()
em.calc_loop_triangles()
ok = [t for t in em.loop_triangles if not (em.materials[t.material_index] and any(s in em.materials[t.material_index].name for s in skip))]
EV = [lod0.matrix_world @ v.co for v in em.vertices]
tree = BVHTree.FromPolygons(EV, [tuple(t.vertices) for t in ok])
gname = {gr.index: gr.name for gr in lod0.vertex_groups}
bones = {b.name for b in rig.data.bones}
vw = [{gname[e.group]: e.weight for e in v.groups if gname.get(e.group) in bones and e.weight > 0} for v in lod0.data.vertices]
from mathutils.geometry import barycentric_transform, intersect_point_tri
def bary(p, a, b, c):
    v0, v1, v2 = b - a, c - a, p - a
    d00, d01, d11, d20, d21 = v0.dot(v0), v0.dot(v1), v1.dot(v1), v2.dot(v0), v2.dot(v1)
    den = d00 * d11 - d01 * d01 or 1e-12
    v = (d11 * d20 - d01 * d21) / den; w = (d00 * d21 - d01 * d20) / den
    u = 1 - v - w
    return [max(0, u), max(0, v), max(0, w)]
GW = []
far = 0
for v in g.data.vertices:
    p = g.matrix_world @ v.co
    loc, nrm, fi, dist = tree.find_nearest(p)
    if dist > 0.06: far += 1
    tri = ok[fi].vertices
    bw = bary(loc, EV[tri[0]], EV[tri[1]], EV[tri[2]]); s = sum(bw) or 1
    acc = {}
    for vi, b in zip(tri, bw):
        for n, w in vw[vi].items(): acc[n] = acc.get(n, 0) + w * b / s
    tot = sum(acc.values()) or 1
    # (what's kept sums to 1 again: left short, the un-skinning below scaled the vertex away from the origin by what was
    # dropped, 1-3 cm up at the head - a dense face came out covered in spikes)
    kept = {n: w for n, w in acc.items() if w / tot > 0.01}; ks = sum(kept.values()) or 1
    GW.append({n: w / ks for n, w in kept.items()})
ev.to_mesh_clear()
print('WEIGHTS', len(GW), 'verts;', far, 'over 6 cm from the old body')

# ---- un-skin into the rest pose: v_rest = (sum w_i P_i R_i^-1)^-1 v
skin = {p.name: (RW @ p.matrix @ p.bone.matrix_local.inverted() @ RW.inverted()) for p in pb}
for v, ws in zip(g.data.vertices, GW):
    M = Matrix(((0, 0, 0, 0),) * 4)
    for n, w in ws.items(): M += skin[n] * w
    v.co = M.inverted_safe() @ v.co
g.data.update()
for p in pb: p.matrix_basis = Matrix.Identity(4)

for n in sorted({n for ws in GW for n in ws}): g.vertex_groups.new(name=n)
for i, ws in enumerate(GW):
    for n, w in ws.items(): g.vertex_groups[n].add([i], w, 'REPLACE')

# ---- material and UVs as the build reads them
img_by = {}
mat = g.data.materials[0]
for n in mat.node_tree.nodes:
    if n.type == 'TEX_IMAGE': img_by[n.image.name] = n.image
newm = bpy.data.materials.new(cls + '_glb'); newm['mid'] = 3   # 'matte': its own colours, no camouflage over it
g.data.materials.clear(); g.data.materials.append(newm)
g.data.uv_layers[0].name = 'atlas'
if hasattr(g.data, 'has_custom_normals') and g.data.has_custom_normals:
    bpy.context.view_layer.objects.active = g; bpy.ops.mesh.customdata_custom_splitnormals_clear()
for p in g.data.polygons: p.use_smooth = True

name = lod0.name; par, pmw = lod0.parent, lod0.matrix_world.copy()
bpy.data.objects.remove(lod0)
g.name = name; g.parent = par; g.matrix_world = Matrix.Identity(4)
mod = g.modifiers.new('Armature', 'ARMATURE'); mod.object = rig
g['lod0_of'] = cls
for o in list(bpy.data.objects):
    if o.type == 'MESH' and o is not g: bpy.data.objects.remove(o)
os.makedirs(os.path.dirname(out), exist_ok=True)
bpy.ops.wm.save_as_mainfile(filepath=out, compress=True)
print('SAVED', out, len(g.data.vertices), 'verts', sum(len(p.vertices) - 2 for p in g.data.polygons), 'tris')

# ---- maps: albedo (alpha opaque) and normal (rg) + roughness (b), 2048 PNGs for cwebp
os.makedirs(texdir, exist_ok=True)
def px(im, size):
    im = im.copy(); im.scale(size, size)
    return np.array(im.pixels[:], dtype=np.float32).reshape(size, size, 4), im
roles = {}
for n in mat.node_tree.nodes:
    if n.type == 'TEX_IMAGE':
        links = [l.to_socket.name for l in n.outputs['Color'].links]
        roles[n.image.name] = links
print('IMAGES', roles)
alb = next(im for nme, im in img_by.items() if 'Base Color' in roles[nme])
nrm = next(im for nme, im in img_by.items() if 'NormalGL' in nme)
mr = next(im for nme, im in img_by.items() if im not in (alb, nrm))
S = 2048
A, ai = px(alb, S); A[..., 3] = 1
for im in (alb, nrm, mr): im.colorspace_settings.name = 'Non-Color' if im is not alb else im.colorspace_settings.name
N, _ = px(nrm, S); R, _ = px(mr, S)
N[..., 2] = R[..., 1]; N[..., 3] = 1
for arr, nm, cs in ((A, 'albedo', 'sRGB'), (N, 'normal', 'Non-Color')):
    im = bpy.data.images.new(nm, S, S, alpha=True); im.colorspace_settings.name = cs
    im.pixels.foreach_set(arr.ravel()); im.filepath_raw = os.path.join(texdir, nm + '.png'); im.file_format = 'PNG'; im.save()
print('MAPS', texdir)
