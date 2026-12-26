# Gridline character builder: realistic rigged soldiers for the three classes (rifleman, medic, engineer).
# Dev-time only; the game ships the baked output and has no dependencies.
#
#   blender -b --python tools/blender/build_characters.py -- public/models [--preview dir] [--only rifleman,medic] [--quick]
#
# Needs the MPFB add-on (MakeHuman for Blender) and its CC0 "makehuman_system_assets" pack installed in Blender's
# user extensions; NOT --factory-startup, which would disable the add-on. Everything MPFB produces is CC0.
#
# Pipeline per class:
#   1. MPFB base human from macro sliders + hand-picked face targets; skin, eyes, brows, lashes, hair
#   2. uniform, boots and gloves grown from the body surface (so they skin exactly like it), class kit modelled on top
#   3. game_engine rig (53 bones); every part weighted to it
#   4. three LODs (the near two decimated with the face protected, the far one a remeshed proxy; the mid and far
#      skinned to the body bones alone, the grip baked into the fingers: bake_body), one UV atlas per class (face gets the most texels),
#      Cycles-baked albedo (+ alpha for hair cards) and tangent-space normal maps (skin pores, fabric weave, folds)
#   5. keyframed clips authored on the rig (shared by all classes: same skeleton topology)
#   6. export characters.bin / characters.json and <class>_albedo.webp / <class>_normal.webp
import bpy, bmesh, math, os, re, sys, json, struct, random, time, copy
import numpy as np
from mathutils import Vector, Matrix, Quaternion, Euler
from mathutils.bvhtree import BVHTree
from mathutils import noise as mnoise

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = argv[0] if argv and not argv[0].startswith('--') else 'public/models'
PREVIEW = argv[argv.index('--preview') + 1] if '--preview' in argv else None
ONLY = argv[argv.index('--only') + 1].split(',') if '--only' in argv else None
# --part <dir>: one piece of a parallel build (tools/blender/build-characters.js): the classes in --only, their
# characters.{bin,json} into <dir> for the merge (textures still into OUT), the first class's clips shared and every
# other's as its own tracks whichever classes the piece has; flush layers and gait paces left to the merge
PART = argv[argv.index('--part') + 1] if '--part' in argv else None
QUICK = '--quick' in argv            # small bake textures, fewer samples (iteration)
TEX = 1024 if QUICK else 2048
PREVIEW_TINT = True
DEBUG_MASKS = '--debug-masks' in argv
LMZ = {'knee': 0.5, 'waist': 1.0, 'grime': 1.0}   # per class landmark heights for weathering masks

from bl_ext.user_default.mpfb.services.humanservice import HumanService
from bl_ext.user_default.mpfb.services.targetservice import TargetService
from bl_ext.user_default.mpfb.services.locationservice import LocationService

ASSETS = LocationService.get_user_data()
def asset(*p): return os.path.join(ASSETS, *p)
SCENE = bpy.context.scene
random.seed(11)

def clear_scene():
    for o in list(bpy.data.objects): bpy.data.objects.remove(o, do_unlink=True)
    for coll in (bpy.data.meshes, bpy.data.armatures, bpy.data.materials, bpy.data.images, bpy.data.actions,
                 bpy.data.cameras, bpy.data.lights, bpy.data.node_groups):
        for d in list(coll):
            if d.users == 0: coll.remove(d)

def link(ob):
    if ob.name not in SCENE.collection.objects: SCENE.collection.objects.link(ob)
    return ob

def select_only(*obs):
    for o in bpy.context.view_layer.objects: o.select_set(False)
    for o in obs: o.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]

# ---------------------------------------------------------------- runtime material ids (vertex attribute)
# 0 skin, 1 camo fabric (team-tinted), 2 webbing/nylon (team-tinted), 3 untinted matte (leather, rubber, patches),
# 4 metal, 5 eye, 6 hair & cards (alpha tested), 7 team colour band, 8 untinted glossy (plastic, goggles lens)
MID = {'skin': 0, 'fabric': 1, 'webbing': 2, 'matte': 3, 'metal': 4, 'eye': 5, 'hair': 6, 'team': 7, 'gloss': 8}

# ---------------------------------------------------------------- class definitions
# macro: MPFB sliders (age 0.5 = 25 years, 1.0 = 90). face: MakeHuman detail targets -> weight.
# kit: which uniform pieces and gear the class wears (silhouettes must read apart at 50 m)
CLASSES = {
    'rifleman': {
        'macro': {'gender': 1.0, 'age': 0.56, 'muscle': 0.74, 'weight': 0.5, 'proportions': 0.75, 'height': 0.45, 'cupsize': 0.5, 'firmness': 0.5,
                  'race': {'caucasian': 0.82, 'asian': 0.06, 'african': 0.12}},
        'skin': 'middleage_caucasian_male', 'eyes': 'grey', 'brows': 'eyebrow008', 'lashes': 'eyelashes02', 'hair': None,   # buzz cut: painted scalp
        'hair_tint': (0.2, 0.15, 0.1), 'crop': 0.9, 'stubble': 0.7, 'beard': 0.0, 'dirt': 0.55, 'bruise': 0.3, 'detail': 2,
        'face': {'head-square': 0.55, 'chin-width-incr': 0.45, 'chin-prominent-incr': 0.35, 'chin-cleft-incr': 0.4, 'nose-hump-incr': 0.35,
                 'nose-greek-incr': 0.2, 'l-cheek-bones-incr': 0.35, 'r-cheek-bones-incr': 0.35, 'eyebrows-trans-down': 0.35,
                 'mouth-upperlip-volume-decr': 0.25, 'neck-scale-horiz-incr': 0.35, 'forehead-temple-incr': 0.2,
                 'l-eye-eyefold-down': 0.25, 'r-eye-eyefold-down': 0.25},
        'kit': {'sleeves': 'full', 'gloves': 'tactical', 'head': 'helmet', 'torso': 'plate_carrier', 'knees': True, 'back': None, 'scarf': True, 'pouches': 6},
    },
    'medic': {
        'macro': {'gender': 0.0, 'age': 0.55, 'muscle': 0.6, 'weight': 0.45, 'proportions': 0.7, 'height': 0.45, 'cupsize': 0.4, 'firmness': 0.6,
                  'race': {'caucasian': 0.22, 'asian': 0.72, 'african': 0.06}},
        'skin': 'young_asian_female', 'eyes': 'brown', 'brows': 'eyebrow010', 'lashes': 'eyelashes03', 'hair': 'ponytail01',
        'hair_tint': (0.07, 0.055, 0.045), 'stubble': 0.0, 'beard': 0.0, 'dirt': 0.8, 'bruise': 0.4, 'detail': 2,
        'face': {'head-oval': 0.5, 'chin-triangle': 0.25, 'nose-scale-horiz-decr': 0.15, 'nose-point-up': 0.2, 'mouth-upperlip-volume-incr': 0.2,
                 'mouth-lowerlip-volume-incr': 0.25, 'l-cheek-bones-incr': 0.4, 'r-cheek-bones-incr': 0.4, 'l-eye-scale-incr': 0.15,
                 'r-eye-scale-incr': 0.15, 'eyebrows-angle-up': 0.2, 'forehead-scale-vert-incr': 0.15},
        'kit': {'sleeves': 'full', 'gloves': 'none', 'head': 'medic_helmet', 'torso': 'chest_rig', 'knees': False, 'back': 'medpack', 'armband': True, 'coat': True, 'scarf': True, 'hipbag': True, 'pouches': 2},
    },
    'engineer': {
        'macro': {'gender': 1.0, 'age': 0.69, 'muscle': 0.6, 'weight': 0.7, 'proportions': 0.6, 'height': 0.42, 'cupsize': 0.5, 'firmness': 0.5,
                  'race': {'caucasian': 0.18, 'asian': 0.02, 'african': 0.8}},
        'skin': 'middleage_african_male', 'eyes': 'brownlight', 'brows': 'eyebrow002', 'lashes': 'eyelashes01', 'hair': 'short04',
        'hair_tint': (0.035, 0.03, 0.028), 'stubble': 0.3, 'beard': 0.85, 'dirt': 1.3, 'bruise': 0.0, 'detail': 2,
        'face': {'head-round': 0.4, 'nose-flaring-incr': 0.4, 'nose-volume-incr': 0.3, 'nose-scale-horiz-incr': 0.2, 'chin-width-incr': 0.3,
                 'chin-height-decr': 0.2, 'neck-double-incr': 0.25, 'l-eye-bag-incr': 0.5, 'r-eye-bag-incr': 0.5, 'mouth-lowerlip-volume-incr': 0.3,
                 'mouth-laugh-lines-in': 0.4, 'forehead-nubian-incr': 0.3, 'eyebrows-trans-down': 0.2, 'head-fat-incr': 0.25},
        'kit': {'sleeves': 'rolled', 'gloves': 'gauntlet', 'head': 'cap', 'torso': 'utility_vest', 'knees': True, 'back': 'tools', 'hipbag': True, 'pouches': 3},
    },
}

# The two armies (FACTIONS in shared/constants.js): the Vael Federation (team 0) wears the kit above; the Kessar
# Republic (team 1) the same soldiers in an older army's kit - a rounded steel helmet under a cloth cover, chest rigs
# and belt webbing rather than plate carriers, a boonie hat for its medics - and its own look (a short beard, darker
# hair). Each is a class of its own, <class>_k, built beside the others; base(cls) is the class it's made from.
# (Its camouflage is the game's: the skin shader's tiger stripe for team 1.)
KESSAR = {
    'rifleman': {'kit': {'head': 'steel_helmet', 'torso': 'chest_rig', 'pouches': 4, 'gloves': 'none'}, 'beard': 0.45, 'stubble': 0.9, 'hair_tint': (0.06, 0.045, 0.035)},
    'medic': {'kit': {'head': 'boonie'}, 'hair_tint': (0.04, 0.03, 0.025)},
    'engineer': {'kit': {'head': 'steel_helmet', 'torso': 'webbing', 'hipbag': False, 'pouches': 4}},
}
for _b, _o in KESSAR.items():
    _c = copy.deepcopy(CLASSES[_b])
    _c['kit'].update(_o.get('kit', {}))
    for _k, _v in _o.items():
        if _k != 'kit': _c[_k] = _v
    _c['base'] = _b; _c['faction'] = 1
    CLASSES[_b + '_k'] = _c
def base(cls): return CLASSES[cls].get('base', cls)

def parse_mhmat(path):
    d = {}
    for line in open(path, encoding='utf-8', errors='ignore'):
        p = line.strip().split(None, 1)
        if len(p) == 2 and p[0].endswith('Texture'): d[p[0]] = os.path.join(os.path.dirname(path), p[1].strip())
    return d

# ---------------------------------------------------------------- materials (Cycles, used for baking & previews)
def new_mat(name, mid, tint=False):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    m['mid'] = MID[mid]
    nt = m.node_tree
    for n in list(nt.nodes):
        if n.type != 'OUTPUT_MATERIAL': nt.nodes.remove(n)
    bsdf = nt.nodes.new('ShaderNodeBsdfPrincipled')
    nt.links.new(bsdf.outputs[0], nt.nodes['Material Output'].inputs[0])
    return m, nt, bsdf

def N(nt, kind, **inputs):
    n = nt.nodes.new(kind)
    for k, v in inputs.items():
        if k.startswith('_'): setattr(n, k[1:], v)
        else: n.inputs[k].default_value = v
    return n

def L(nt, a, b): nt.links.new(a, b)

def obj_coord(nt):
    tc = N(nt, 'ShaderNodeTexCoord')
    return tc.outputs['Object']

def noise(nt, vec, scale, detail=4.0, rough=0.5, dist=0.0):
    n = N(nt, 'ShaderNodeTexNoise', Scale=scale, Detail=detail, Roughness=rough, Distortion=dist)
    L(nt, vec, n.inputs['Vector'])
    return n.outputs['Fac']

def math_node(nt, op, a, b=None, clamp=False):
    n = N(nt, 'ShaderNodeMath', _operation=op, _use_clamp=clamp)
    for i, v in enumerate((a, b)):
        if v is None: continue
        if isinstance(v, (int, float)): n.inputs[i].default_value = v
        else: L(nt, v, n.inputs[i])
    return n.outputs[0]

def mix_rgb(nt, fac, a, b, blend='MIX'):
    n = N(nt, 'ShaderNodeMix', _data_type='RGBA', _blend_type=blend)
    for sock, v in ((0, fac), (6, a), (7, b)):
        if isinstance(v, (int, float)): n.inputs[sock].default_value = v
        elif isinstance(v, tuple): n.inputs[sock].default_value = (*v, 1.0) if len(v) == 3 else v
        else: L(nt, v, n.inputs[sock])
    return n.outputs[2]

def bump(nt, height, strength, dist=0.002, normal=None):
    b = N(nt, 'ShaderNodeBump', Strength=strength, Distance=dist)
    L(nt, height, b.inputs['Height'])
    if normal is not None: L(nt, normal, b.inputs['Normal'])
    return b.outputs[0]

def image_node(nt, path, uv='UVMap', alpha=False):
    img = bpy.data.images.load(path, check_existing=True)
    if not alpha: img.alpha_mode = 'NONE'
    t = N(nt, 'ShaderNodeTexImage'); t.image = img
    if uv:
        u = N(nt, 'ShaderNodeUVMap'); u.uv_map = uv
        L(nt, u.outputs[0], t.inputs['Vector'])
    return t

def voronoi(nt, vec, scale, feature='F1', out='Distance'):
    v = N(nt, 'ShaderNodeTexVoronoi', Scale=scale, _feature=feature); L(nt, vec, v.inputs['Vector'])
    return v.outputs[out]

def weather(nt, co, col, h, kind, amount=1.0):
    """war-worn overlays: dust, sweat/grime, caked mud low down, blood flecks, tears, patches. Returns (col, height).
    Coloured dirt is saturated on purpose: the game re-tints only the neutral grey cloth with team camo."""
    sep = N(nt, 'ShaderNodeSeparateXYZ'); L(nt, co, sep.inputs[0]); z = sep.outputs['Z']
    knee = LMZ['knee']
    low = math_node(nt, 'DIVIDE', math_node(nt, 'SUBTRACT', knee * 1.05, z), knee * 0.9)
    low = math_node(nt, 'MINIMUM', math_node(nt, 'MAXIMUM', low, 0.0), 1.0)
    splot = noise(nt, co, 5.5, 6.0, 0.7, 0.6)
    fine = noise(nt, co, 48.0, 3.0, 0.6)
    # caked mud: thick low on the legs and boots, splashed patches higher up
    mudk = math_node(nt, 'MULTIPLY', math_node(nt, 'GREATER_THAN', math_node(nt, 'ADD', splot, math_node(nt, 'MULTIPLY', low, 0.55 if kind != 'boot' else 0.9)), 0.78), amount)
    mud_c = mix_rgb(nt, fine, (0.13, 0.1, 0.07), (0.24, 0.19, 0.13))
    # dust: pale, patchy, settles on everything (more on gear and boots)
    dustk = math_node(nt, 'MULTIPLY', smoothmask(nt, noise(nt, co, 2.5, 5.0, 0.65, 0.4), 0.45, 0.75), (0.3 if kind in ('webbing', 'boot', 'helmet') else 0.2) * amount)
    col = mix_rgb(nt, dustk, col, (0.46, 0.42, 0.35))
    # sweat & grime: dark blotches, heavier around the torso middle and collar
    grime = math_node(nt, 'MULTIPLY', smoothmask(nt, noise(nt, co, 3.2, 4.0, 0.6, 1.0), 0.5, 0.68), 0.45 * amount)
    col = mix_rgb(nt, grime, col, (0.3, 0.27, 0.22), 'MULTIPLY')
    col = mix_rgb(nt, mudk, col, mud_c)
    h = math_node(nt, 'ADD', h, math_node(nt, 'MULTIPLY', mudk, math_node(nt, 'ADD', 1.5, math_node(nt, 'MULTIPLY', fine, 2.5))))
    if kind in ('fabric', 'webbing', 'helmet'):
        # tears & frays: thin dark ragged lines that dip into the surface
        rag = noise(nt, co, 9.0, 8.0, 0.7, 2.2)
        tear = math_node(nt, 'LESS_THAN', math_node(nt, 'ABSOLUTE', math_node(nt, 'SUBTRACT', rag, 0.5)), 0.006 * amount)
        tear = math_node(nt, 'MULTIPLY', tear, math_node(nt, 'GREATER_THAN', noise(nt, co, 3.0, 2.0, 0.5), 0.58))
        col = mix_rgb(nt, tear, col, (0.08, 0.07, 0.06))
        h = math_node(nt, 'SUBTRACT', h, math_node(nt, 'MULTIPLY', tear, 1.5))
        # dried blood: rare dark-red flecks and smears
        blood = math_node(nt, 'MULTIPLY', math_node(nt, 'GREATER_THAN', math_node(nt, 'ADD', noise(nt, co, 14.0, 4.0, 0.65, 0.5), math_node(nt, 'MULTIPLY', fine, 0.15)), 0.83), amount)
        col = mix_rgb(nt, blood, col, (0.2, 0.035, 0.025))
    if kind == 'fabric':
        # field repairs: a few rectangular-ish patches with stitched outlines, faded abrasion at knees and seat
        cell = N(nt, 'ShaderNodeTexVoronoi', Scale=7.0, _feature='F1', _distance='CHEBYCHEV'); L(nt, co, cell.inputs['Vector'])
        pick = math_node(nt, 'GREATER_THAN', N_sep_r(nt, cell.outputs['Color']), 0.9)
        inner = math_node(nt, 'LESS_THAN', cell.outputs['Distance'], 0.26)
        patch = math_node(nt, 'MULTIPLY', pick, inner)
        col = mix_rgb(nt, math_node(nt, 'MULTIPLY', patch, 0.6), col, (0.62, 0.62, 0.6), 'MULTIPLY')
        stitch = math_node(nt, 'MULTIPLY', math_node(nt, 'MULTIPLY', pick, math_node(nt, 'LESS_THAN', math_node(nt, 'ABSOLUTE', math_node(nt, 'SUBTRACT', cell.outputs['Distance'], 0.24)), 0.012)),
                           math_node(nt, 'GREATER_THAN', N(nt, 'ShaderNodeTexWave', Scale=260.0).outputs['Fac'], 0.5))
        col = mix_rgb(nt, stitch, col, (0.3, 0.28, 0.22))
        h = math_node(nt, 'ADD', h, math_node(nt, 'MULTIPLY', patch, 0.6))
        fade = math_node(nt, 'MULTIPLY', smoothmask(nt, noise(nt, co, 4.0, 3.0, 0.5, 1.5), 0.58, 0.72), 0.14 * amount)
        col = mix_rgb(nt, fade, col, (0.72, 0.7, 0.64), 'SCREEN')                       # sun-bleached, scrubbed thin
    return col, h

def smoothmask(nt, x, a, b):
    mr = N(nt, 'ShaderNodeMapRange', _interpolation_type='SMOOTHSTEP'); mr.inputs['From Min'].default_value = a; mr.inputs['From Max'].default_value = b
    L(nt, x, mr.inputs['Value']); return mr.outputs[0]

def N_sep_r(nt, color):
    sp = N(nt, 'ShaderNodeSeparateColor'); L(nt, color, sp.inputs[0]); return sp.outputs[0]

def skin_material(name, cdef, mhmat_path):
    """MakeHuman diffuse + per-vertex masks (beard, lips, flush, eye sockets | forehead, eye wrinkles, scalp) and the
    close-up detail the 2K source lacks: pores, stubble hairs, lip creases, expression lines, moles, sweat & grime.
    Roughness is authored too: it is baked into the gloss map (oily T-zone, wet lips, matte stubble and dirt)."""
    m, nt, bsdf = new_mat(name, 'skin')
    tex = image_node(nt, parse_mhmat(mhmat_path)['diffuseTexture'])
    co = obj_coord(nt)
    col = tex.outputs['Color']
    masks = N(nt, 'ShaderNodeVertexColor'); masks.layer_name = 'masks'      # r beard, g lips, b flush, a socket
    sep = N(nt, 'ShaderNodeSeparateColor'); L(nt, masks.outputs['Color'], sep.inputs[0])
    zones = N(nt, 'ShaderNodeVertexColor'); zones.layer_name = 'zones'      # r forehead, g eye wrinkles, b scalp, a face (0 on the body)
    zs = N(nt, 'ShaderNodeSeparateColor'); L(nt, zones.outputs['Color'], zs.inputs[0])
    beard_m, lips_m, flush_m, sock_m = sep.outputs[0], sep.outputs[1], sep.outputs[2], masks.outputs['Alpha']
    brow_m, crow_m, scalp_m, face_m = zs.outputs[0], zs.outputs[1], zs.outputs[2], zones.outputs['Alpha']
    folds = N(nt, 'ShaderNodeVertexColor'); folds.layer_name = 'folds'      # r nasolabial, g under the lower lip, b mouth corners
    fs_ = N(nt, 'ShaderNodeSeparateColor'); L(nt, folds.outputs['Color'], fs_.inputs[0])
    naso_m, sub_m, corner_m = fs_.outputs[0], fs_.outputs[1], fs_.outputs[2]
    mul = lambda a, b: math_node(nt, 'MULTIPLY', a, b)
    add = lambda a, b: math_node(nt, 'ADD', a, b)
    # --- tone: blotchy variation, blood near the surface (nose, cheeks, ears), darker sockets, fuller lips
    blot = noise(nt, co, 38.0, 3.0, 0.6)
    col = mix_rgb(nt, mul(blot, 0.16), col, (0.62, 0.34, 0.28), 'MULTIPLY')
    col = mix_rgb(nt, mul(noise(nt, co, 240.0, 2.0, 0.5), 0.1), col, (0.75, 0.55, 0.5), 'MULTIPLY')        # fine mottling
    col = mix_rgb(nt, mul(flush_m, 0.34), col, (0.72, 0.3, 0.26), 'MULTIPLY')
    col = mix_rgb(nt, mul(lips_m, 0.3), col, (0.6, 0.3, 0.29), 'MULTIPLY')
    col = mix_rgb(nt, mul(sock_m, 0.4), col, (0.5, 0.36, 0.36), 'MULTIPLY')
    # --- pores: small pits, a touch darker, coarser on the nose and cheeks
    pore_d = voronoi(nt, co, 1500.0)
    pore = math_node(nt, 'SUBTRACT', 1.0, smoothmask(nt, pore_d, 0.0, 0.42))
    pore = mul(pore, add(0.55, mul(flush_m, 0.6)))
    col = mix_rgb(nt, mul(mul(pore, face_m), 0.22), col, (0.5, 0.33, 0.28), 'MULTIPLY')
    # --- expression lines: forehead furrows, crow's feet and under-eye creases (sharp valleys)
    wv = N(nt, 'ShaderNodeTexWave', Scale=48.0, Distortion=5.0, Detail=3.0, _bands_direction='Z'); L(nt, co, wv.inputs['Vector'])
    furrow = mul(mul(smoothmask(nt, wv.outputs['Fac'], 0.9, 1.0), brow_m), smoothmask(nt, noise(nt, co, 30.0, 2.0, 0.5), 0.35, 0.6))
    wc = N(nt, 'ShaderNodeTexWave', Scale=150.0, Distortion=3.5, Detail=2.0, _bands_direction='Z'); L(nt, co, wc.inputs['Vector'])
    crow = mul(smoothmask(nt, wc.outputs['Fac'], 0.8, 1.0), crow_m)
    lines = math_node(nt, 'MAXIMUM', mul(furrow, 0.5), mul(crow, 0.8))
    col = mix_rgb(nt, mul(lines, 0.28), col, (0.5, 0.32, 0.28), 'MULTIPLY')
    # --- the folds (painted: paint_skin_masks): soft shadowed valleys, a little broken up along their length
    fold = math_node(nt, 'MAXIMUM', math_node(nt, 'MAXIMUM', mul(naso_m, 0.9), mul(sub_m, 0.7)), mul(corner_m, 0.6))
    fold = mul(fold, add(0.7, mul(noise(nt, co, 90.0, 2.0, 0.5), 0.6)))
    col = mix_rgb(nt, mul(fold, 0.32), col, (0.55, 0.36, 0.31), 'MULTIPLY')
    # --- lips: vertical creases, chapped flakes
    wl = N(nt, 'ShaderNodeTexWave', Scale=330.0, Distortion=4.0, Detail=2.0, _bands_direction='X'); L(nt, co, wl.inputs['Vector'])
    crease = mul(smoothmask(nt, wl.outputs['Fac'], 0.7, 1.0), lips_m)
    col = mix_rgb(nt, mul(crease, 0.3), col, (0.45, 0.22, 0.22), 'MULTIPLY')
    chap = mul(mul(math_node(nt, 'GREATER_THAN', noise(nt, co, 420.0, 3.0, 0.7), 0.62), lips_m), 0.25)
    col = mix_rgb(nt, chap, col, (0.72, 0.52, 0.48))
    # --- moles & freckles: sparse small brown spots
    spot_v = N(nt, 'ShaderNodeTexVoronoi', Scale=70.0, Randomness=1.0); L(nt, co, spot_v.inputs['Vector'])
    spot = mul(math_node(nt, 'GREATER_THAN', N_sep_r(nt, spot_v.outputs['Color']), 0.9), math_node(nt, 'SUBTRACT', 1.0, smoothmask(nt, spot_v.outputs['Distance'], 0.04, 0.11)))
    col = mix_rgb(nt, mul(spot, 0.45), col, (0.36, 0.2, 0.14), 'MULTIPLY')
    # --- facial hair: a blue-grey shadow under the skin, then individual hairs (stubble) or strands (beard); cropped scalp
    hair_c = cdef['hair_tint']
    dens = smoothmask(nt, noise(nt, co, 55.0, 2.0, 0.5), 0.25, 0.6)
    col = mix_rgb(nt, mul(beard_m, min(1.0, 0.48 * cdef['stubble'])), col, (0.62, 0.62, 0.66), 'MULTIPLY')   # (lighter: it had read as a dirty band)
    hair_d = voronoi(nt, co, 760.0)
    hairs = math_node(nt, 'SUBTRACT', 1.0, smoothmask(nt, hair_d, 0.16, 0.36))
    stub = mul(mul(mul(beard_m, hairs), dens), min(1.0, cdef['stubble'] * 1.25))
    strands = noise(nt, co, 260.0, 6.0, 0.7, 1.5)
    col = mix_rgb(nt, mul(beard_m, 0.6 * cdef['beard']), col, hair_c)                    # a full beard hides the skin under it
    beard = mul(mul(beard_m, math_node(nt, 'GREATER_THAN', strands, 0.42)), cdef['beard'])
    crop = mul(mul(scalp_m, math_node(nt, 'SUBTRACT', 1.0, smoothmask(nt, voronoi(nt, co, 900.0), 0.2, 0.45))), cdef.get('crop', 0.0))
    hairk = math_node(nt, 'MAXIMUM', math_node(nt, 'MAXIMUM', stub, beard), crop)
    col = mix_rgb(nt, mul(hairk, 0.85), col, hair_c)
    # --- the field: dust in the creases, dirt smudges, soot, sweat streaks, small cuts, a fading bruise
    dirt = cdef.get('dirt', 1.0) * WEAR_K
    dirt_face = math_node(nt, 'SUBTRACT', 1.0, mul(face_m, 0.65))   # (the face mostly clean: the game adds grime per soldier)
    smudge = mul(mul(smoothmask(nt, noise(nt, co, 9.0, 6.0, 0.7, 0.8), 0.52, 0.74), 0.5 * dirt), dirt_face)
    col = mix_rgb(nt, smudge, col, (0.3, 0.24, 0.18), 'MULTIPLY')
    soot = mul(mul(smoothmask(nt, noise(nt, co, 4.0, 5.0, 0.6, 1.2), 0.58, 0.78), 0.4 * dirt), dirt_face)
    col = mix_rgb(nt, soot, col, (0.16, 0.15, 0.14), 'MULTIPLY')
    dust = mul(smoothmask(nt, noise(nt, co, 6.0, 4.0, 0.6), 0.45, 0.7), 0.08 * dirt)
    col = mix_rgb(nt, dust, col, (0.5, 0.44, 0.36))
    cutn = noise(nt, co, 30.0, 6.0, 0.7, 2.5)
    cut = mul(math_node(nt, 'LESS_THAN', math_node(nt, 'ABSOLUTE', math_node(nt, 'SUBTRACT', cutn, 0.5)), 0.004),
              math_node(nt, 'GREATER_THAN', noise(nt, co, 5.0, 2.0, 0.5), 0.68))
    col = mix_rgb(nt, cut, col, (0.32, 0.05, 0.04))
    bruise = mul(smoothmask(nt, noise(nt, co, 7.0, 3.0, 0.5, 0.3), 0.62, 0.78), 0.35 * cdef.get('bruise', 0.0) * WEAR_K)
    col = mix_rgb(nt, bruise, col, (0.42, 0.3, 0.36), 'MULTIPLY')
    if DEBUG_MASKS: col = masks.outputs['Color']
    L(nt, col, bsdf.inputs['Base Color'])
    # --- roughness: oily nose / forehead / cheeks, wet lips, matte where hairy or dirty
    r = math_node(nt, 'SUBTRACT', 0.56, mul(flush_m, 0.16))
    r = math_node(nt, 'SUBTRACT', r, mul(brow_m, 0.1))
    r = math_node(nt, 'SUBTRACT', r, mul(lips_m, 0.24))
    r = add(r, mul(crease, 0.15))
    r = add(r, mul(math_node(nt, 'MAXIMUM', hairk, math_node(nt, 'MAXIMUM', smudge, soot)), 0.3))
    r = add(r, mul(math_node(nt, 'SUBTRACT', noise(nt, co, 120.0, 2.0, 0.5), 0.5), 0.12))
    r = math_node(nt, 'MINIMUM', math_node(nt, 'MAXIMUM', r, 0.18), 0.95)
    L(nt, r, bsdf.inputs['Roughness'])
    # --- relief for the normal map
    fine = noise(nt, co, 700.0, 2.0, 0.6)
    h = add(mul(pore, -0.9), mul(fine, 0.35))
    h = add(h, mul(lines, -2.2))
    h = add(h, mul(crease, -1.6))
    h = add(h, mul(fold, -2.6))
    h = add(h, add(mul(hairk, 1.3), mul(cut, -1.5)))
    L(nt, bump(nt, h, 0.3, 0.0006), bsdf.inputs['Normal'])
    return m

def card_material(name, mhmat_path, tint=None, mid='hair'):
    """hair / brows / lashes: textured alpha cards; tint overrides the texture's own colour (keeps its luminance)"""
    m, nt, bsdf = new_mat(name, mid)
    d = parse_mhmat(mhmat_path)
    tex = image_node(nt, d['diffuseTexture'], alpha=True)
    col = tex.outputs['Color']
    if tint:
        bw = N(nt, 'ShaderNodeRGBToBW'); L(nt, col, bw.inputs[0])
        col = mix_rgb(nt, 1.0, (*tint,), math_node(nt, 'MULTIPLY', bw.outputs[0], 1.6), 'MULTIPLY')
    L(nt, col, bsdf.inputs['Base Color'])
    L(nt, tex.outputs['Alpha'], bsdf.inputs['Alpha'])
    m['alpha_src'] = 'tex'
    bsdf.inputs['Roughness'].default_value = 0.45
    if 'normalmapTexture' in d:
        nm = image_node(nt, d['normalmapTexture']); nm.image.colorspace_settings.name = 'Non-Color'
        nmap = N(nt, 'ShaderNodeNormalMap', Strength=0.7); L(nt, nm.outputs['Color'], nmap.inputs['Color'])
        L(nt, nmap.outputs[0], bsdf.inputs['Normal'])
    m.blend_method = 'HASHED' if hasattr(m, 'blend_method') else None
    return m

def eye_material(name, mhmat_path):
    m, nt, bsdf = new_mat(name, 'eye')
    tex = image_node(nt, parse_mhmat(mhmat_path)['diffuseTexture'], alpha=True)
    L(nt, mix_rgb(nt, 1.0, tex.outputs['Color'], (0.8, 0.74, 0.7), 'MULTIPLY'), bsdf.inputs['Base Color'])   # no pure-white sclera
    L(nt, tex.outputs['Alpha'], bsdf.inputs['Alpha'])
    m['alpha_src'] = 'tex'
    bsdf.inputs['Roughness'].default_value = 0.08
    return m

def mouth_material(name, mhmat_path, rough):
    m, nt, bsdf = new_mat(name, 'matte')
    tex = image_node(nt, parse_mhmat(mhmat_path)['diffuseTexture'])
    L(nt, mix_rgb(nt, 1.0, tex.outputs['Color'], (0.8, 0.74, 0.66), 'MULTIPLY'), bsdf.inputs['Base Color'])   # not toothpaste white
    bsdf.inputs['Roughness'].default_value = rough
    return m

WEAR_K = 1.0    # how weathered the materials are (skin dirt and bruises, the kit's dust, grime, mud, tears): the first-person
                # arms' build turns it down (FP_WEAR) - at a hand's length and twice the texels the soldier's grime read as spots
def proc_material(name, mid, color, rough, kind, wear=1.0):
    """procedural surface for uniform & kit; tinted kinds bake as neutral grey detail the game multiplies by team camo"""
    wear *= WEAR_K
    m, nt, bsdf = new_mat(name, mid)
    co = obj_coord(nt)
    base = (0.5, 0.5, 0.5) if mid in ('fabric', 'webbing') else color
    if kind == 'fabric' and mid == 'matte': base = color
    var = noise(nt, co, 9.0, 4.0, 0.55)
    col = mix_rgb(nt, math_node(nt, 'MULTIPLY', var, 0.35 if kind in ('fabric', 'webbing') else 0.15), base, (0.35, 0.33, 0.3), 'MULTIPLY')
    if kind in ('fabric', 'helmet'):
        # twill weave (two fine wave bands) + soft folds + grime
        w1 = N(nt, 'ShaderNodeTexWave', Scale=420.0, Distortion=1.0); L(nt, co, w1.inputs['Vector'])
        w2 = N(nt, 'ShaderNodeTexWave', Scale=420.0, Distortion=1.0, _bands_direction='Y'); L(nt, co, w2.inputs['Vector'])
        weave = math_node(nt, 'MULTIPLY', w1.outputs['Fac'], w2.outputs['Fac'])
        folds = noise(nt, co, 7.0, 3.0, 0.45, 0.8)
        creases = noise(nt, co, 22.0, 2.0, 0.6, 2.0)
        h = math_node(nt, 'ADD', math_node(nt, 'MULTIPLY', weave, 0.25), math_node(nt, 'ADD', math_node(nt, 'MULTIPLY', folds, 3.0), math_node(nt, 'MULTIPLY', creases, 0.8)))
    elif kind == 'webbing':
        w = N(nt, 'ShaderNodeTexWave', Scale=180.0, Distortion=0.5); L(nt, co, w.inputs['Vector'])
        h = math_node(nt, 'ADD', math_node(nt, 'MULTIPLY', w.outputs['Fac'], 0.4), noise(nt, co, 30.0, 2.0, 0.5))
    elif kind == 'molle':
        # rows of 25 mm webbing every 50 mm, bar-tacked every 38 mm, over a cordura weave
        row = N(nt, 'ShaderNodeTexWave', Scale=6.283, _bands_direction='Z'); L(nt, co, row.inputs['Vector'])
        tack = N(nt, 'ShaderNodeTexWave', Scale=8.27, _bands_direction='X'); L(nt, co, tack.inputs['Vector'])
        strip = smoothmask(nt, row.outputs['Fac'], 0.46, 0.54)
        stitch = math_node(nt, 'MULTIPLY', strip, math_node(nt, 'GREATER_THAN', tack.outputs['Fac'], 0.965))
        w = N(nt, 'ShaderNodeTexWave', Scale=260.0, Distortion=0.6); L(nt, co, w.inputs['Vector'])
        h = math_node(nt, 'ADD', math_node(nt, 'MULTIPLY', strip, 2.6), math_node(nt, 'ADD', math_node(nt, 'MULTIPLY', w.outputs['Fac'], 0.3), math_node(nt, 'MULTIPLY', stitch, -2.0)))
        col = mix_rgb(nt, math_node(nt, 'MULTIPLY', math_node(nt, 'SUBTRACT', 1.0, strip), 0.3), col, (0.4, 0.4, 0.4), 'MULTIPLY')
        col = mix_rgb(nt, math_node(nt, 'MULTIPLY', stitch, 0.6), col, (0.25, 0.25, 0.25), 'MULTIPLY')
    elif kind == 'leather':
        h = noise(nt, co, 160.0, 3.0, 0.6)
        crease = noise(nt, co, 14.0, 2.0, 0.5, 2.5)
        h = math_node(nt, 'ADD', h, math_node(nt, 'MULTIPLY', crease, 2.0))
        scuff = math_node(nt, 'GREATER_THAN', noise(nt, co, 25.0, 3.0, 0.6), 0.6)
        col = mix_rgb(nt, math_node(nt, 'MULTIPLY', scuff, 0.12), col, (0.3, 0.26, 0.2), 'SCREEN')   # scuffed through to raw leather
    elif kind == 'metal':
        h = noise(nt, co, 220.0, 2.0, 0.5)
        rust = math_node(nt, 'GREATER_THAN', noise(nt, co, 18.0, 5.0, 0.7), 0.6)
        col = mix_rgb(nt, math_node(nt, 'MULTIPLY', rust, 0.8), col, (0.3, 0.14, 0.06))
        bsdf.inputs['Metallic'].default_value = 0.8
    else:  # plain
        h = noise(nt, co, 60.0, 2.0, 0.5)
    if mid in ('fabric', 'webbing', 'team'):      # preview only: team colour (off while baking; the game tints)
        tn = N(nt, 'ShaderNodeMix', _data_type='RGBA', _blend_type='MULTIPLY'); tn.name = 'teamtint'
        tn.inputs[0].default_value = 1.0 if PREVIEW_TINT else 0.0
        tn.inputs[7].default_value = (0.36, 0.4, 0.28, 1) if mid == 'fabric' else (0.3, 0.33, 0.22, 1) if mid == 'webbing' else (0.25, 0.45, 0.9, 1)
        L(nt, col, tn.inputs[6]); col = tn.outputs[2]
    if wear > 0 and kind in ('fabric', 'webbing', 'molle', 'leather', 'helmet', 'boot', 'plain', 'metal'):
        col, h = weather(nt, co, col, h, 'boot' if name.endswith('_boot') else 'webbing' if kind == 'molle' else kind, wear)
    L(nt, col, bsdf.inputs['Base Color'])
    nrm = bump(nt, h, {'fabric': 0.32, 'webbing': 0.25, 'molle': 0.5, 'leather': 0.28}.get(kind, 0.1), {'fabric': 0.004, 'webbing': 0.002, 'molle': 0.003}.get(kind, 0.002))
    L(nt, nrm, bsdf.inputs['Normal'])
    bsdf.inputs['Roughness'].default_value = rough
    return m

def set_material(ob, mat):
    ob.data.materials.clear()
    ob.data.materials.append(mat)
    for p in ob.data.polygons: p.material_index = 0
    return ob

# ---------------------------------------------------------------- 1. base human
def mhclo(kind, name): return os.path.join(asset(kind, name), name + '.mhclo')
def mhmat(kind, name, sub=None): return os.path.join(asset(kind, sub) if sub else asset(kind, name), name + '.mhmat')

# face bones grafted onto the game_engine skeleton (all children of 'head'): name -> bones of MakeHuman's full
# 'default' rig whose weights it takes (the first one gives the pivot). The game animates them procedurally
# (blink, gaze, jaw, brows, snarl), so their rest orientation does not matter.
TONGUE = ['tongue00', 'tongue01', 'tongue02', 'tongue03', 'tongue04', 'tongue05.L', 'tongue05.R', 'tongue06.L', 'tongue06.R', 'tongue07.L', 'tongue07.R']
FACE_RIG = [
    ('jaw', ['jaw', 'special04', 'oris01', 'oris02', 'oris06.L', 'oris06.R', 'oris07.L', 'oris07.R'] + TONGUE),
    ('lip_up', ['oris05', 'oris03.L', 'oris03.R']),
    ('mouth_l', ['levator05.L']), ('mouth_r', ['levator05.R']),
    ('cheek_l', ['risorius03.L']), ('cheek_r', ['risorius03.R']),
    ('eye_l', ['eye.L']), ('eye_r', ['eye.R']),
    ('lid_up_l', ['orbicularis03.L']), ('lid_up_r', ['orbicularis03.R']),
    ('lid_lo_l', ['orbicularis04.L']), ('lid_lo_r', ['orbicularis04.R']),
    ('brow_l', ['oculi01.L']), ('brow_r', ['oculi01.R']),
]

FACE_NAMES = {n for n, _ in FACE_RIG}

def add_face_bones(h, rig):
    base = os.path.join(LocationService.get_mpfb_data('rigs'), 'standard')
    spec = json.load(open(os.path.join(base, 'rig.default.json')))
    W = json.load(open(os.path.join(base, 'weights.default.json')))['weights']
    me = h.data
    def joint(js):
        if js['strategy'] == 'CUBE' and js['cube_name'] in h.vertex_groups:
            gi = h.vertex_groups[js['cube_name']].index
            pts = [v.co for v in me.vertices if any(g.group == gi for g in v.groups)]
            if pts: return sum(pts, Vector()) / len(pts)
        if js['strategy'] == 'VERTEX': return me.vertices[js['vertex_index']].co.copy()
        if js['strategy'] == 'MEAN': return sum((me.vertices[i].co for i in js['vertex_indices']), Vector()) / len(js['vertex_indices'])
        return Vector(js['default_position'])
    piv = {name: joint(spec[src[0]]['head']) for name, src in FACE_RIG}
    select_only(rig); bpy.ops.object.mode_set(mode='EDIT')
    eb = rig.data.edit_bones
    for name, _ in FACE_RIG:
        b = eb.new(name); b.head = piv[name]; b.tail = piv[name] + Vector((0, 0, 0.02)); b.roll = 0.0
        b.parent = eb['head']; b.use_connect = False; b.use_deform = True
    bpy.ops.object.mode_set(mode='OBJECT')
    acc = {}
    for name, srcs in FACE_RIG:
        for s_ in srcs:
            for vi, w in W.get(s_, ()):
                d = acc.setdefault(vi, {}); d[name] = d.get(name, 0.0) + w
    bone_groups = {g.index for g in h.vertex_groups if g.name in rig.data.bones}
    groups = {name: h.vertex_groups.new(name=name) for name, _ in FACE_RIG}
    for vi, d in acc.items():
        if vi >= len(me.vertices): continue
        tot = sum(d.values())
        if tot <= 1e-4: continue
        k = min(1.0, 1.0 / tot)
        for g in me.vertices[vi].groups:
            if g.group in bone_groups: g.weight *= max(0.0, 1.0 - tot)
        for name, w in d.items(): groups[name].add([vi], w * k, 'REPLACE')
    return piv

def build_human(cls):
    c = CLASSES[cls]
    h = HumanService.create_human(macro_detail_dict=c['macro'])
    h.name = cls + '_body'
    for tname, w in c['face'].items():
        path = TargetService.target_full_path(tname)
        if path: TargetService.load_target(h, path, weight=w)
        else: print('missing target', tname)
    TargetService.bake_targets(h)
    rig = HumanService.add_builtin_rig(h, 'game_engine')
    rig = h.parent
    add_face_bones(h, rig)
    parts = {}
    for kind, name, atype in (('eyes', 'high-poly', 'Eyes'), ('eyebrows', c['brows'], 'Eyebrows'), ('eyelashes', c['lashes'], 'Eyelashes'), ('hair', c['hair'], 'Hair'),
                              ('teeth', 'teeth_base', 'Teeth'), ('tongue', 'tongue01', 'Tongue')):
        if not name: continue
        parts[kind] = HumanService.add_mhclo_asset(mhclo(kind, name), h, asset_type=atype, subdiv_levels=0, material_type='MAKESKIN')
    # (the inside of a mouth that is shut but for a callout: the teeth had kept 3.9k triangles and the tongue 450 through
    # every level - a tenth of the full soldier)
    dc = parts['teeth'].modifiers.new('dec', 'DECIMATE'); dc.ratio = 0.16
    apply_mods(parts['teeth'], keep_armature=True)
    dc = parts['tongue'].modifiers.new('dec', 'DECIMATE'); dc.ratio = 0.35
    apply_mods(parts['tongue'], keep_armature=True)
    for k, o in parts.items(): print('ASSET', k, len(o.data.vertices), sorted(g.name for g in o.vertex_groups if g.name in rig.data.bones)[:8])
    # drop helper geometry (joint cubes, clothing helpers) now that everything is fitted
    bm = bmesh.new(); bm.from_mesh(h.data)
    dl = bm.verts.layers.deform.active
    gi = h.vertex_groups['body'].index
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if gi not in v[dl] or v[dl][gi] < 0.5], context='VERTS')
    bm.to_mesh(h.data); bm.free()
    for mname in [m.name for m in h.modifiers if m.type == 'MASK']: h.modifiers.remove(h.modifiers[mname])
    for g in [g for g in h.vertex_groups if g.name not in rig.data.bones]: h.vertex_groups.remove(g) if g.name not in ('lips', 'ears', 'scalp', 'fingernails', 'toenails') else None
    # own materials
    set_material(h, skin_material(cls + '_skin', c, mhmat('skins', c['skin'])))
    set_material(parts['eyes'], eye_material(cls + '_eye', mhmat('eyes', c['eyes'], 'materials')))
    set_material(parts['eyebrows'], card_material(cls + '_brows', mhmat('eyebrows', c['brows']), tuple(min(1.0, x * 1.7 + 0.03) for x in c['hair_tint'])))
    set_material(parts['eyelashes'], card_material(cls + '_lashes', mhmat('eyelashes', c['lashes']), (0.03, 0.025, 0.02)))
    if 'hair' in parts: set_material(parts['hair'], card_material(cls + '_hair', mhmat('hair', c['hair']), c['hair_tint']))
    set_material(parts['teeth'], mouth_material(cls + '_teeth', os.path.join(asset('teeth', 'teeth_base'), 'teeth.mhmat'), 0.22))
    set_material(parts['tongue'], mouth_material(cls + '_tongue', mhmat('tongue', 'tongue01'), 0.3))
    for o in [h] + list(parts.values()): o['keep_uv'] = True
    return h, rig, parts

# ---------------------------------------------------------------- skeleton helpers
def bone_dominance(ob, rig):
    """per vertex: (dominant bone name, t along that bone 0..1)"""
    names = {g.index: g.name for g in ob.vertex_groups}
    bones = rig.data.bones
    out = []
    for v in ob.data.vertices:
        best, bw = None, 0.0
        for g in v.groups:
            n = names.get(g.group)
            if n in bones and g.weight > bw: best, bw = n, g.weight
        t = 0.0
        if best in FACE_NAMES: best = 'head'          # face bones count as the head for garments and masks
        if best:
            b = bones[best]; a, d = b.head_local, b.tail_local - b.head_local
            t = max(0.0, min(1.0, (v.co - a).dot(d) / max(1e-9, d.length_squared)))
        out.append((best, t))
    return out

HEAD_BONES = ('head', 'neck_01')

def head_landmarks(h, rig):
    me = h.data
    lips = [v.co for v in me.vertices if any(h.vertex_groups[g.group].name == 'lips' for g in v.groups)] if 'lips' in h.vertex_groups else []
    lc = sum(lips, Vector()) / len(lips) if lips else Vector((0, -0.1, rig.data.bones['head'].head_local.z + 0.02))
    hb = rig.data.bones['head']
    return {'lips': lc, 'head_base': hb.head_local.copy(), 'head_top': hb.tail_local.copy()}

def face_region_uv(h, rig):
    """the face proper (brow to chin, in front of the ears) gets its own conformal UV island, so the atlas can give it
    several times the texel density of the scalp and neck it shares MakeHuman's head island with"""
    me = h.data; lm = head_landmarks(h, rig); lips = lm['lips']
    isl, _ = uv_islands(me, 'UVMap')
    nose = min((p_ for p_ in me.polygons if abs(p_.center.x) < 0.01 and lips.z + 0.015 < p_.center.z < lips.z + 0.06), key=lambda p_: p_.center.y)
    reg = me.attributes.new('facereg', 'INT', 'FACE')
    sel = [isl[p_.index] == isl[nose.index] and p_.center.y < lips.y + 0.098 and lips.z - 0.09 < p_.center.z < lips.z + 0.165 for p_ in me.polygons]
    for p_, k in zip(me.polygons, sel): reg.data[p_.index].value = 1 if k else 0; p_.select = k
    fu = me.uv_layers.new(name='faceuv')
    for i, d in enumerate(fu.data): d.uv = me.uv_layers['UVMap'].data[i].uv
    me.uv_layers.active = fu
    for e in me.edges: e.select = False
    for v in me.vertices: v.select = False
    for p_, k in zip(me.polygons, sel): p_.select = k
    select_only(h); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_mode(type='FACE')
    bpy.ops.uv.unwrap(method='ANGLE_BASED', margin=0.001)
    bpy.ops.object.mode_set(mode='OBJECT')
    me.uv_layers.active = me.uv_layers['UVMap']
    print('FACEREG', sum(sel), 'faces')

def paint_skin_masks(h, rig, dom):
    """vertex-colour masks for the skin shader: r beard area, g lips, b flush (nose/cheeks/ears), a eye sockets"""
    lm = head_landmarks(h, rig)
    lips = lm['lips']
    me = h.data
    attr = me.color_attributes.new('masks', 'FLOAT_COLOR', 'POINT')
    zattr = me.color_attributes.new('zones', 'FLOAT_COLOR', 'POINT')
    fattr = me.color_attributes.new('folds', 'FLOAT_COLOR', 'POINT')   # r nasolabial, g under the lower lip, b mouth corners
    sgi = h.vertex_groups['scalp'].index if 'scalp' in h.vertex_groups else -1
    eyes_z = lips.z + 0.075
    lip_set = set()
    if 'lips' in h.vertex_groups:
        gi = h.vertex_groups['lips'].index
        lip_set = {v.index for v in me.vertices if any(g.group == gi and g.weight > 0.3 for g in v.groups)}
    def ss(a, b, x):
        t = max(0.0, min(1.0, (x - a) / (b - a))) if b != a else 0.0
        return t * t * (3 - 2 * t)
    for v in me.vertices:
        p = v.co
        bn = dom[v.index][0]
        if bn not in HEAD_BONES:
            attr.data[v.index].color = (0, 0, 0, 0); zattr.data[v.index].color = (0, 0, 0, 0); fattr.data[v.index].color = (0, 0, 0, 0); continue
        dx, dy, dz = p.x - lips.x, p.y - lips.y, p.z - lips.z
        front = ss(0.11, 0.02, dy)                         # y grows toward the back of the head
        # beard: jaw, chin, upper lip and cheeks below the cheekbone line, fading down the neck
        upper = 1.0 - ss(0.012 + abs(dx) * 0.55, 0.035 + abs(dx) * 0.55, dz)
        lower = ss(-0.115, -0.07, dz)
        side = 1.0 - ss(0.075, 0.095, abs(dx)) * ss(0.0, 0.06, dy)
        beard = upper * lower * side * (0.4 + 0.6 * front)
        if v.index in lip_set: beard = 0.0
        if abs(dx) < 0.03 and -0.012 < dz < 0.012 and dy < 0.02: beard *= 0.2    # mouth corners clean
        lipm = 1.0 if v.index in lip_set else 0.0
        nose = (1 - ss(0.0, 0.03, abs(dx))) * (1 - ss(0.02, 0.06, abs(dz - 0.04))) * front
        cheek = (1 - ss(0.02, 0.05, abs(abs(dx) - 0.05))) * (1 - ss(0.0, 0.03, abs(dz - 0.03))) * front
        ear = 1.0 if abs(dx) > 0.07 and dy > 0.04 and abs(dz - 0.05) < 0.04 else 0.0
        flush = min(1.0, nose * 0.8 + cheek * 0.6 + ear * 0.5)
        sock = (1 - ss(0.015, 0.03, abs(abs(dx) - 0.033))) * (1 - ss(0.0, 0.02, abs(p.z - eyes_z))) * front
        attr.data[v.index].color = (beard, lipm, flush, sock)
        scalp = max((g.weight for g in v.groups if g.group == sgi), default=0.0)
        ez = p.z - eyes_z
        fore = ss(0.022, 0.034, ez) * (1 - ss(0.075, 0.095, ez)) * (1 - ss(0.045, 0.07, abs(dx))) * front * (1 - scalp)
        glab = (1 - ss(0.006, 0.014, abs(dx))) * (1 - ss(0.0, 0.02, abs(ez - 0.018))) * front            # frown lines between the brows
        crow = (1 - ss(0.0, 0.014, abs(abs(dx) - 0.058))) * (1 - ss(0.0, 0.016, abs(ez + 0.004))) * ss(-0.01, 0.02, 0.1 - dy)
        under = (1 - ss(0.0, 0.016, abs(abs(dx) - 0.032))) * (1 - ss(0.0, 0.008, abs(ez + 0.02))) * front
        zattr.data[v.index].color = (min(1.0, fore + glab), min(1.0, crow + under * 0.7), scalp, 1.0 if bn != 'neck_01' else 0.6)
        # the folds that give a face its age and set: from the nose's wing down past the mouth's corner (nasolabial),
        # the dip under the lower lip, short lines out from the corners of the mouth
        ax_, az_, bx_, bz_ = 0.021, 0.03, 0.036, -0.008           # (|x|, z from the lips' middle: nose wing -> beside the corner)
        ex_, ez_ = bx_ - ax_, bz_ - az_
        t_ = max(0.0, min(1.0, ((abs(dx) - ax_) * ex_ + (dz - az_) * ez_) / (ex_ * ex_ + ez_ * ez_)))
        dl_ = math.hypot(abs(dx) - (ax_ + ex_ * t_), dz - (az_ + ez_ * t_))
        naso = (1 - ss(0.0015, 0.0045, dl_)) * (1 - ss(0.8, 1.0, t_)) * ss(0.0, 0.15, t_) * front
        sub = (1 - ss(0.0015, 0.004, abs(dz + 0.024))) * (1 - ss(0.012, 0.022, abs(dx))) * front
        corner = (1 - ss(0.001, 0.003, abs(dz + 0.006 + (abs(dx) - 0.03) * 0.6))) * ss(0.028, 0.032, abs(dx)) * (1 - ss(0.036, 0.042, abs(dx))) * front
        fattr.data[v.index].color = (naso, sub, corner, 0.0)

# ---------------------------------------------------------------- 2. uniform shells grown from the body
def landmarks(rig):
    B = rig.data.bones
    knee = B['calf_l'].head_local.z
    lm = {'waist': B['spine_01'].head_local.z + 0.02, 'knee': knee, 'boot': knee * 0.62,
          'tz0': B['spine_01'].head_local.z + 0.05, 'tz1': B['clavicle_l'].head_local.z + 0.08}
    lm['torso'] = lambda f: lm['tz0'] + (lm['tz1'] - lm['tz0']) * f
    return lm

def along(rig, bone, co):
    """(t along the bone 0..1, radial distance) of a point"""
    b = rig.data.bones[bone]; a, d = b.head_local, b.tail_local - b.head_local
    t = (co - a).dot(d) / d.length_squared
    return t, (co - (a + d * t)).length

def garment_masks(cls, dom, co, LM):
    """per garment, which body vertices it covers; neighbouring garments overlap a little so no gap opens between them"""
    kit = CLASSES[cls]['kit']
    sleeve = 0.93 if kit['sleeves'] == 'full' else 0.42
    m = {'shirt': [], 'pants': [], 'boot': [], 'glove': []}
    for (bn, t), p in zip(dom, co):
        bn = bn or ''
        arm_lo = bn.startswith('lowerarm'); hand = bn.startswith(('hand', 'index', 'middle', 'ring', 'pinky', 'thumb')); calf = bn.startswith('calf')
        m['shirt'].append(bn in ('spine_01', 'spine_02', 'spine_03', 'clavicle_l', 'clavicle_r') or bn.startswith('upperarm')
                          or (bn == 'pelvis' and p.z > LM['waist'] - 0.05) or (arm_lo and t < sleeve))
        m['pants'].append((bn in ('pelvis', 'spine_01') and p.z < LM['waist'] + 0.03) or bn.startswith('thigh') or (calf and p.z > LM['boot'] - 0.06))
        m['boot'].append(bn.startswith(('foot', 'ball')) or (calf and p.z < LM['boot'] + 0.02))
        m['glove'].append(kit['gloves'] != 'none' and (hand or (arm_lo and t > (0.82 if kit['gloves'] == 'tactical' else 0.6))))
    return m

def body_region(cls, dom, co):
    """which garment covers each body vertex: None (skin), 'shirt', 'pants', 'boot', 'glove'"""
    kit = CLASSES[cls]['kit']
    out = []
    for (bn, t), p in zip(dom, co):
        r = None
        if bn is None: pass
        elif bn in ('spine_01', 'spine_02', 'spine_03', 'clavicle_l', 'clavicle_r'): r = 'pants' if bn == 'spine_01' and p.z < LMZ['waist'] else 'shirt'
        elif bn == 'pelvis': r = 'shirt' if p.z > LMZ['waist'] else 'pants'
        elif bn.startswith('upperarm'): r = 'shirt'
        elif bn.startswith('lowerarm'): r = 'shirt' if t < (0.93 if kit['sleeves'] == 'full' else 0.42) else None
        elif bn.startswith('thigh'): r = 'pants'
        elif bn.startswith('calf'): r = 'pants' if p.z > LMZ['boot'] else 'boot'
        elif bn.startswith(('foot', 'ball')): r = 'boot'
        elif bn.startswith(('hand', 'index', 'middle', 'ring', 'pinky', 'thumb')): r = None if kit['gloves'] == 'none' else 'glove'
        elif bn == 'neck_01': r = None
        if kit['gloves'] == 'gauntlet' and bn.startswith('lowerarm') and t > 0.72: r = 'glove'
        out.append(r)
    return out

def mesh_copy(src, name):
    me = src.data.copy(); ob = bpy.data.objects.new(name, me); link(ob)
    ob.parent = src.parent
    for m in src.modifiers:
        if m.type == 'ARMATURE':
            a = ob.modifiers.new('Armature', 'ARMATURE'); a.object = m.object
    return ob

def relax_boundary(bm, iters=6, fac=0.5):
    """smooth the stair-stepped outline of a cut-out surface along its own boundary loop"""
    bverts = [v for v in bm.verts if v.is_boundary]
    for _ in range(iters):
        new = {}
        for v in bverts:
            nb = [e.other_vert(v) for e in v.link_edges if e.is_boundary]
            if len(nb) == 2: new[v] = v.co.lerp((nb[0].co + nb[1].co) * 0.5, fac)
        for v, c in new.items(): v.co = c

def shell(body, mask, name, offset, loose=0.0, smooth_iters=0, smooth_fac=0.5, hem=0.006, flatten_sole=False):
    """garment surface: body faces fully inside `keep`, smoothed (drops anatomy), pushed out to >= offset, hemmed edges"""
    ob = mesh_copy(body, name)
    bvh = BVHTree.FromObject(body, bpy.context.evaluated_depsgraph_get())
    bm = bmesh.new(); bm.from_mesh(ob.data)
    bm.verts.ensure_lookup_table()
    inside = mask
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if not all(inside[v.index] for v in f.verts)], context='FACES')
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    relax_boundary(bm, 8)
    inner = [v for v in bm.verts if not v.is_boundary]
    for _ in range(smooth_iters):
        bmesh.ops.smooth_vert(bm, verts=inner, factor=smooth_fac, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    bm.normal_update()
    for v in bm.verts:
        v.co += v.normal * loose
        loc, nrm, _, _ = bvh.find_nearest(v.co)
        if loc is None: continue
        s = (v.co - loc).dot(nrm)
        if s < offset: v.co += nrm * (offset - s)
    if flatten_sole:
        for v in bm.verts:
            if v.co.z < 0.03: v.co.z = 0.0 if v.co.z < 0.015 else v.co.z
    if hem > 0:
        bm.normal_update()
        edges = [e for e in bm.edges if e.is_boundary]
        nrms = {v: v.normal.copy() for e in edges for v in e.verts}
        ret = bmesh.ops.extrude_edge_only(bm, edges=edges)
        newv = [g for g in ret['geom'] if isinstance(g, bmesh.types.BMVert)]
        for v in newv:
            src = min(nrms.keys(), key=lambda s: (s.co - v.co).length_squared) if len(nrms) < 50 else None
            n = nrms[src] if src else None
            if n is None:
                loc, nrm, _, _ = bvh.find_nearest(v.co); n = nrm
            v.co -= n * hem
    bm.to_mesh(ob.data); bm.free()
    ob.data.shade_smooth()
    return ob

def band(src, pred, name, offset, thick, mat, smooth_iters=2, flat=None):
    """strap/plate/belt cut from an existing surface: faces whose vertices satisfy pred(co), offset outward, solidified"""
    ob = mesh_copy(src, name)
    bvh = BVHTree.FromObject(src, bpy.context.evaluated_depsgraph_get())
    bm = bmesh.new(); bm.from_mesh(ob.data)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if not all(pred(v.co) for v in f.verts)], context='FACES')
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    if not bm.verts:
        bm.free(); bpy.data.objects.remove(ob); return None
    relax_boundary(bm, 10)
    inner = [v for v in bm.verts if not v.is_boundary]
    for _ in range(smooth_iters): bmesh.ops.smooth_vert(bm, verts=inner, factor=0.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    for v in bm.verts:
        loc, nrm, _, _ = bvh.find_nearest(v.co)
        if loc is not None: v.co = loc + nrm * offset
    relax_boundary(bm, 12, 0.6)
    if flat: flat(bm)
    bm.to_mesh(ob.data); bm.free()
    s = ob.modifiers.new('solid', 'SOLIDIFY'); s.thickness = thick; s.offset = 1.0; s.use_rim = True
    bv = ob.modifiers.new('bevel', 'BEVEL'); bv.width = min(0.004, thick * 0.4); bv.segments = 2; bv.limit_method = 'ANGLE'
    apply_mods(ob, keep_armature=True)
    ob.data.shade_smooth()
    set_material(ob, mat)
    return ob

def apply_mods(ob, keep_armature=True):
    arm = [m for m in ob.modifiers if m.type == 'ARMATURE']
    saved = [(m.name, m.object) for m in arm]
    for m in arm: ob.modifiers.remove(m)
    if ob.modifiers:
        dg = bpy.context.evaluated_depsgraph_get()
        ev = ob.evaluated_get(dg)
        me = bpy.data.meshes.new_from_object(ev, preserve_all_data_layers=True, depsgraph=dg)
        ob.modifiers.clear(); ob.data = me
    if keep_armature:
        for n, o in saved:
            a = ob.modifiers.new(n, 'ARMATURE'); a.object = o
    return ob

# ---------------------------------------------------------------- modelled kit pieces
# Detail baked, never drawn (2b): seams, binding, stitching, buckles, laces, tread... modelled at full density in the
# rest pose beside the kit, never joined into the character, and baked into its maps where they lie within a few
# millimetres of its surface (bake_images' detail pass: their colour, normal and roughness, nothing else), so the
# triangle counts and levels don't move. build_class empties it; every generator below appends to it.
HIGH = []
def high(ob):
    if ob is not None: HIGH.append(ob)
    return ob

def prim(kind, name, size, loc, rot=(0, 0, 0), bevel=0.0, segs=2, verts=24):
    bm = bmesh.new()
    if kind == 'box':
        bmesh.ops.create_cube(bm, size=1.0)
        for v in bm.verts: v.co = Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2]))
    elif kind == 'cyl':     # along Z
        bmesh.ops.create_cone(bm, cap_ends=True, segments=verts, radius1=size[0], radius2=size[1], depth=size[2])
    elif kind == 'sphere':
        bmesh.ops.create_uvsphere(bm, u_segments=verts, v_segments=verts // 2, radius=1.0)
        for v in bm.verts: v.co = Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2]))
    elif kind == 'torus':
        bmesh.ops.create_circle(bm, segments=verts, radius=size[0])
    R = Euler(rot).to_matrix().to_4x4()
    bmesh.ops.transform(bm, matrix=Matrix.Translation(Vector(loc)) @ R, verts=bm.verts)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new(name, me); link(ob)
    ob['frame'] = [x for row in (Matrix.Translation(Vector(loc)) @ R) for x in row]; ob['size'] = list(size)   # (its own frame: box_detail)
    if bevel > 0:
        b = ob.modifiers.new('bevel', 'BEVEL'); b.width = bevel; b.segments = segs; b.limit_method = 'ANGLE'
        apply_mods(ob, keep_armature=False)
    ob.data.shade_smooth()
    try: ob.data.set_sharp_from_angle(angle=math.radians(40))
    except Exception: pass
    return ob

def rigid(ob, rig, bone):
    """parent a modelled part to one bone (weight 1)"""
    ob.vertex_groups.clear()
    g = ob.vertex_groups.new(name=bone)
    g.add(range(len(ob.data.vertices)), 1.0, 'REPLACE')
    ob.parent = rig
    a = ob.modifiers.new('Armature', 'ARMATURE'); a.object = rig
    return ob

def transfer_weights(ob, body, rig):
    """soft gear follows the body: copy interpolated weights from the nearest body surface"""
    ob.vertex_groups.clear()
    for g in body.vertex_groups:
        if g.name in rig.data.bones: ob.vertex_groups.new(name=g.name)
    dt = ob.modifiers.new('dt', 'DATA_TRANSFER'); dt.object = body
    dt.use_vert_data = True; dt.data_types_verts = {'VGROUP_WEIGHTS'}; dt.vert_mapping = 'POLYINTERP_NEAREST'
    dt.layers_vgroup_select_src = 'ALL'; dt.layers_vgroup_select_dst = 'NAME'
    dg = bpy.context.evaluated_depsgraph_get()
    select_only(ob)
    bpy.ops.object.modifier_apply(modifier=dt.name)
    ob.parent = rig
    if not any(m.type == 'ARMATURE' for m in ob.modifiers):
        a = ob.modifiers.new('Armature', 'ARMATURE'); a.object = rig
    return ob

def dome(name, body, dom, lm, off, cut_front, cut_side, cut_back, thick, mat, flat_top=None, segs=40):
    """helmet / hat crown: an ellipsoid shell fitted around the skull, trimmed along a front-side-back cut line"""
    pts = [v.co for v, (bn, _) in zip(body.data.vertices, dom) if bn == 'head' and v.co.z > lm['lips'].z + 0.06]
    x0, x1 = min(p.x for p in pts), max(p.x for p in pts); y0, y1 = min(p.y for p in pts), max(p.y for p in pts)
    zt = max(p.z for p in pts); eq = lm['lips'].z + 0.075
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2 + 0.006
    rx, ry, rz = (x1 - x0) / 2 + off, (y1 - y0) / 2 + off, zt - eq + off
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=segs // 2, radius=1.0)
    for v in bm.verts: v.co = Vector((cx + v.co.x * rx, cy + v.co.y * ry, eq + v.co.z * rz))
    def cut(p):
        d = Vector((p.x - cx, p.y - cy)).normalized() if (p.x - cx) or (p.y - cy) else Vector((0, -1))
        f = -d.y
        return cut_side + (cut_front - cut_side) * max(0.0, f) ** 2 + (cut_back - cut_side) * max(0.0, -f) ** 2
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if any(v.co.z < cut(v.co) for v in f.verts)], context='FACES')
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    relax_boundary(bm, 6)
    bvh = BVHTree.FromObject(body, bpy.context.evaluated_depsgraph_get())
    for v in bm.verts:
        loc, nrm, _, _ = bvh.find_nearest(v.co)
        if loc is not None and (v.co - loc).dot(nrm) < off * 0.7: v.co = loc + nrm * off * 0.7
        if flat_top is not None and v.co.z > flat_top: v.co.z = flat_top
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new(name, me); link(ob)
    s = ob.modifiers.new('solid', 'SOLIDIFY'); s.thickness = thick; s.offset = -1.0; s.use_rim = True
    b = ob.modifiers.new('bevel', 'BEVEL'); b.width = thick * 0.45; b.segments = 2; b.limit_method = 'ANGLE'
    apply_mods(ob, keep_armature=False)
    ob.data.shade_smooth()
    ob['dome'] = (cx, cy, eq, rx, ry, rz)
    return set_material(ob, mat)


# ---------------------------------------------------------------- detailed kit: paths, straps, tailoring
def tube(name, pts, radius, mat, cyclic=False, res=1):
    """round cable / cord / rim along a polyline"""
    cu = bpy.data.curves.new(name, 'CURVE'); cu.dimensions = '3D'
    sp = cu.splines.new('POLY'); sp.points.add(len(pts) - 1)
    for q, p_ in zip(sp.points, pts): q.co = (p_[0], p_[1], p_[2], 1.0)
    sp.use_cyclic_u = cyclic; cu.bevel_depth = radius; cu.bevel_resolution = res; cu.use_fill_caps = True
    tmp = bpy.data.objects.new(name + '_cu', cu); link(tmp)
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(tmp.evaluated_get(dg), depsgraph=dg)
    bpy.data.objects.remove(tmp); bpy.data.curves.remove(cu)
    ob = bpy.data.objects.new(name, me); link(ob); me.shade_smooth()
    return set_material(ob, mat)

def chaikin(pts, n=2, cyclic=False):
    pts = [Vector(p_) for p_ in pts]
    for _ in range(n):
        out = [] if cyclic else [pts[0]]
        rng = range(len(pts)) if cyclic else range(len(pts) - 1)
        for i in rng:
            a, b = pts[i], pts[(i + 1) % len(pts)]
            out += [a.lerp(b, 0.25), a.lerp(b, 0.75)]
        if not cyclic: out.append(pts[-1])
        pts = out
    return pts

def resample(pts, k):
    out = []
    for a, b in zip(pts, pts[1:]):
        out += [Vector(a).lerp(Vector(b), i / k) for i in range(k)]
    return out + [Vector(pts[-1])]

def snap(bvh, pts, off, reach=0.05):
    """lay a path on a surface: (points lifted off by `off`, surface normals)"""
    P, Nn = [], []
    for p_ in pts:
        loc, nrm, _, d = bvh.find_nearest(p_)
        if loc is not None and d < reach: P.append(loc + nrm * off); Nn.append(nrm.copy())
        else: P.append(Vector(p_)); Nn.append(Nn[-1].copy() if Nn else Vector((0, -1, 0)))
    return P, Nn

def ribbon(name, pts, nrms, width, thick, mat, cyclic=False):
    """flat strap along a path, lying on the surface whose normals are given"""
    bm = bmesh.new(); rows = []; n = len(pts)
    for i in range(n):
        a = pts[(i - 1) % n] if (cyclic or i > 0) else pts[i]
        b = pts[(i + 1) % n] if (cyclic or i < n - 1) else pts[i]
        t = (b - a).normalized()
        bi = t.cross(nrms[i]); bi = bi.normalized() if bi.length > 1e-6 else Vector((1, 0, 0))
        up = bi.cross(t).normalized()
        w = width(i / max(1, n - 1)) if callable(width) else width
        a0, a1 = pts[i] - bi * w / 2, pts[i] + bi * w / 2
        rows.append([bm.verts.new(a0), bm.verts.new(a1), bm.verts.new(a1 + up * thick), bm.verts.new(a0 + up * thick)])
    for i in range(n if cyclic else n - 1):
        r0, r1 = rows[i], rows[(i + 1) % n]
        for k in range(4): bm.faces.new((r0[k], r0[(k + 1) % 4], r1[(k + 1) % 4], r1[k]))
    if not cyclic: bm.faces.new(list(reversed(rows[0]))); bm.faces.new(rows[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new(name, me); link(ob); me.shade_smooth()
    try: me.set_sharp_from_angle(angle=math.radians(50))
    except Exception: pass
    return set_material(ob, mat)

def place(ob, pos, nrm, spin=0.0):
    """move a part modelled at the origin (its -Y face is the outside) onto a surface point with outward normal nrm"""
    nrm = Vector(nrm).normalized()
    R = nrm.to_track_quat('-Y', 'Z').to_matrix().to_4x4() @ Matrix.Rotation(spin, 4, 'Y')
    ob.data.transform(Matrix.Translation(Vector(pos)) @ R)
    if 'frame' in ob: ob['frame'] = [x for row in (Matrix.Translation(Vector(pos)) @ R @ frame_of(ob)) for x in row]
    return ob

def frame_of(ob):
    f = list(ob['frame']); return Matrix([f[0:4], f[4:8], f[8:12], f[12:16]])

def box(name, size, mat, bevel=0.004, loc=(0, 0, 0), rot=(0, 0, 0)):
    return set_material(prim('box', name, size, loc, rot, bevel=bevel), mat)

def rigid2(ob, rig, weights):
    """bind a stiff part to a fixed blend of bones (a plate rides between two spine joints)"""
    ob.vertex_groups.clear()
    idx = list(range(len(ob.data.vertices)))
    for bone, w in weights.items(): ob.vertex_groups.new(name=bone).add(idx, w, 'REPLACE')
    ob.parent = rig
    for m in [m for m in ob.modifiers if m.type == 'ARMATURE']: ob.modifiers.remove(m)
    a = ob.modifiers.new('Armature', 'ARMATURE'); a.object = rig
    ob['weighted'] = True
    return ob

def bvh_of(ob): return BVHTree.FromObject(ob, bpy.context.evaluated_depsgraph_get())

def tailor(ob, rig, LM, amount=1.0):
    """cloth instead of body paint: one subdivision, then folds pushed along the normals - compression rings at the
    elbows, knees and cuffs, twist folds down the sleeves, drape on the thighs, whiskers at the crotch, and the
    trouser leg bloused over the boot top"""
    sub = ob.modifiers.new('sub', 'SUBSURF'); sub.levels = 1
    apply_mods(ob, keep_armature=True)
    dom = bone_dominance(ob, rig)
    B = rig.data.bones; me = ob.data
    Y = Vector((0, 1, 0))
    def ss(a, b, x):
        t = max(0.0, min(1.0, (x - a) / (b - a))); return t * t * (3 - 2 * t)
    zb = LM['boot']
    for v, (bn, t) in zip(me.vertices, dom):
        if not bn: continue
        b = B[bn]; ax = (b.tail_local - b.head_local).normalized()
        rel = v.co - b.head_local; rad = rel - ax * rel.dot(ax)
        e1 = ax.cross(Y); e1 = e1.normalized() if e1.length > 1e-4 else Vector((1, 0, 0))
        th = math.atan2(rad.dot(e1.cross(ax)), rad.dot(e1))
        n1 = mnoise.noise(v.co * 16.0); n2 = mnoise.noise(v.co * 6.0 + Vector((3.1, 0, 0)))
        d = 0.0025 * n2
        if bn.startswith('upperarm'):
            d += 0.0045 * math.sin(t * 30 + th * 1.5 + n1 * 2.5) * ss(0.2, 0.5, t)
            d += 0.006 * math.sin(t * 62 + n1 * 3) * ss(0.72, 1.0, t)
        elif bn.startswith('lowerarm'):
            d += 0.006 * math.sin(t * 58 + n1 * 3) * (1 - ss(0.0, 0.3, t))
            d += 0.0045 * math.sin(t * 80 + th + n1 * 2) * ss(0.62, 0.9, t)
            d += 0.003 * math.sin(t * 24 + th * 2 + n1 * 2)
        elif bn.startswith('thigh'):
            d += 0.004 * math.sin(th * 3 + t * 10 + n1 * 3)
            d += 0.0065 * math.sin(t * 50 + n1 * 3) * ss(0.74, 1.0, t)
            d += 0.006 * math.sin(th * 4 + t * 26 + n1 * 2) * (1 - ss(0.0, 0.28, t))
        elif bn.startswith('calf'):
            d += 0.0065 * math.sin(t * 46 + n1 * 3) * (1 - ss(0.0, 0.22, t))
            d += 0.004 * math.sin(th * 3 + t * 14 + n1 * 3)
            f = (v.co.z - zb) / 0.1
            if -0.4 < f < 1.0:
                d += 0.016 * math.sin(math.pi * max(0.0, f)) ** 0.7 + 0.005 * math.sin(th * 8 + n1 * 4) * (1 - abs(f - 0.3))
        elif bn.startswith(('spine', 'pelvis', 'clavicle')):
            d += 0.0035 * math.sin(v.co.z * 64 + n1 * 3 + v.co.x * 9) + 0.003 * math.sin(v.co.x * 40 + n1 * 3) * ss(LM['tz1'] - 0.2, LM['tz1'], v.co.z)
        v.co += v.normal * d * amount
    dc = ob.modifiers.new('dec', 'DECIMATE'); dc.ratio = 0.42      # keep the folds, drop the flat spans
    apply_mods(ob, keep_armature=True)
    ob.data.shade_smooth()
    return ob

def torso_only(src, rig):
    """predicate: is this point a vertex of `src` that follows the trunk (not an arm passing at the same height)"""
    keep = {(round(v.co.x, 4), round(v.co.y, 4), round(v.co.z, 4)) for v, (bn, _) in zip(src.data.vertices, bone_dominance(src, rig))
            if bn and bn.startswith(('spine', 'pelvis', 'clavicle'))}
    return lambda p: (round(p.x, 4), round(p.y, 4), round(p.z, 4)) in keep

def limb_patch(src, rig, bone, t0, t1, side, half, name, offset, thick, mat, smooth_iters=1):
    """pocket / pad cut from a garment on one face of a limb: side is the direction (armature axes) it faces"""
    b = rig.data.bones[bone]; a, dvec = b.head_local, b.tail_local - b.head_local
    side = Vector(side).normalized()
    def pred(p):
        t = (p - a).dot(dvec) / dvec.length_squared
        if not t0 < t < t1: return False
        rad = p - (a + dvec * t)
        if rad.length > 0.2 or rad.length < 1e-5: return False
        return rad.normalized().dot(side) > math.cos(half)
    return band(src, pred, name, offset, thick, mat, smooth_iters)

def limb_ring(src, rig, bone, t0, t1, name, offset, thick, mat):
    b = rig.data.bones[bone]; a, dvec = b.head_local, b.tail_local - b.head_local
    def pred(p):
        t = (p - a).dot(dvec) / dvec.length_squared
        return t0 < t < t1 and (p - (a + dvec * t)).length < 0.16
    return band(src, pred, name, offset, thick, mat, 0)

def torso_plate(name, bvh, sign, z0, z1, halfw, T, mat, cut=0.065, curv=1.0):
    """armour plate bag: flat top to bottom, wrapped a little round the chest, standing clear of the body. sign -1 is
    the front (-Y). Returns the object and face(x, z) -> (point on its outer face, outward normal)"""
    rows, cols = 12, 12
    def depth(z):
        best = None
        for i in range(7):
            x = -0.09 + 0.03 * i
            hit = bvh.ray_cast(Vector((x, sign * 1.0, z)), Vector((0, -sign, 0)))
            if hit[0] is not None:
                dd = sign * hit[0].y + curv * x * x
                best = dd if best is None else max(best, dd)
        return best or 0.1
    zs = [z0 + (z1 - z0) * i / rows for i in range(rows + 1)]
    ds = [depth(z) for z in zs]
    line = lambda i: ds[0] + (ds[-1] - ds[0]) * i / rows
    lift = max(ds[i] - line(i) for i in range(rows + 1))
    def D(x, z):
        f = (z - z0) / (z1 - z0)
        return ds[0] + (ds[-1] - ds[0]) * f + lift + 0.004 + T - curv * x * x
    def hw(z):
        if z > z1 - cut: return halfw - (halfw - 0.075) * (z - (z1 - cut)) / cut
        if z < z0 + 0.03: return halfw * (0.9 + 0.1 * (z - z0) / 0.03)
        return halfw
    bm = bmesh.new()
    grid = [[bm.verts.new(((u := -1 + 2 * j / cols) * hw(z), sign * D(u * hw(z), z), z)) for j in range(cols + 1)] for z in zs]
    for i in range(rows):
        for j in range(cols): bm.faces.new((grid[i][j], grid[i][j + 1], grid[i + 1][j + 1], grid[i + 1][j]))
    bm.normal_update()
    if sum(f.normal.y for f in bm.faces) * sign < 0: bmesh.ops.reverse_faces(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new(name, me); link(ob)
    so = ob.modifiers.new('solid', 'SOLIDIFY'); so.thickness = T; so.offset = -1.0; so.use_rim = True
    bv = ob.modifiers.new('bevel', 'BEVEL'); bv.width = 0.007; bv.segments = 3; bv.limit_method = 'ANGLE'
    apply_mods(ob, keep_armature=False)
    me = ob.data; me.shade_smooth()
    set_material(ob, mat)
    def face(x, z):
        return Vector((x, sign * D(x, z), z)), Vector((2 * curv * x, sign, 0)).normalized()
    return ob, face

def plate_carrier(cls, body, top, rig, LM, lm, M):
    """plate carrier: front and back plate bags with webbing, magazine pouches with the magazines showing, an admin
    pouch with the team patch, cummerbund with a radio, padded shoulder straps, hydration carrier and drag handle"""
    tz0, tz1, TZ = LM['tz0'], LM['tz1'], LM['torso']
    bvh = bvh_of(top)
    stiff = {'spine_03': 0.6, 'spine_02': 0.4}
    soft, hard = [], []
    z0, z1 = TZ(0.2), tz1 - 0.1
    front, F = torso_plate(cls + '_plate_f', bvh, -1, z0, z1, 0.135, 0.03, M['molle'])
    back, Bk = torso_plate(cls + '_plate_b', bvh, 1, z0 + 0.02, z1 + 0.035, 0.135, 0.03, M['molle'], cut=0.05)
    hard += [front, back]
    # cummerbund and shoulder straps wrap the body, so they skin with it
    trunk = torso_only(top, rig)
    soft.append(band(top, lambda p: z0 - 0.005 < p.z < z0 + 0.15 and abs(p.x) > 0.06 and trunk(p), cls + '_cummerbund', 0.012, 0.012, M['molle'], 2))
    soft.append(band(top, lambda p: p.z > z1 - 0.07 and 0.055 < abs(p.x) < 0.118 and trunk(p), cls + '_straps', 0.012, 0.012, M['webbing'], 2))
    def on(face, x, z, part, spin=0.0, out=0.0):
        pos, n = face(x, z); return place(part, pos + n * out, n, spin)
    # three magazine pouches, each with a magazine and a pull tab
    mz = z0 + 0.075
    for i, x in enumerate((-0.082, 0.0, 0.082)):
        hard.append(on(F, x, mz, box(f'{cls}_magp{i}', (0.07, 0.03, 0.115), M['webbing'], 0.006, (0, -0.015, 0))))
        hard.append(on(F, x, mz + 0.075, box(f'{cls}_mag{i}', (0.058, 0.02, 0.06), M['black'], 0.003, (0, -0.015, 0), (0.0, 0, 0.06 * (i - 1)))))
        hard.append(on(F, x, mz + 0.05, box(f'{cls}_magtab{i}', (0.014, 0.004, 0.07), M['black'], 0.0015, (0, -0.033, 0))))
        hard.append(on(F, x, mz - 0.02, box(f'{cls}_magstrap{i}', (0.072, 0.003, 0.022), M['webbing'], 0.001, (0, -0.031, 0))))
    # admin pouch high on the chest, team patch and a flashlight / pen row
    az = z1 - 0.06
    hard.append(on(F, 0.0, az, box(cls + '_admin', (0.17, 0.016, 0.08), M['webbing'], 0.005, (0, -0.008, 0))))
    hard.append(on(F, -0.03, az + 0.004, box(cls + '_teampatch', (0.085, 0.003, 0.05), M['team'], 0.001, (0, -0.0175, 0))))
    hard.append(on(F, 0.05, az + 0.004, box(cls + '_flagpatch', (0.045, 0.003, 0.03), M['tan'], 0.001, (0, -0.0175, 0))))
    hard.append(on(F, 0.105, az - 0.075, box(cls + '_tq', (0.035, 0.022, 0.11), M['black'], 0.008, (0, -0.011, 0), (0, 0.5, 0))))   # tourniquet
    # radio on the left of the cummerbund, whip antenna, lead up to the headset
    rp = Vector((0.172, -0.03, z0 + 0.1))
    radio = box(cls + '_radio', (0.05, 0.075, 0.16), M['webbing'], 0.008, tuple(rp)); hard.append(radio)
    hard.append(box(cls + '_radiotop', (0.04, 0.06, 0.02), M['black'], 0.004, (rp.x, rp.y, rp.z + 0.088)))
    hard.append(tube(cls + '_antenna', chaikin([rp + Vector((0.008, 0.02, 0.09)), rp + Vector((0.012, 0.03, 0.25)), rp + Vector((0.006, 0.06, 0.4))], 2), 0.0035, M['black']))
    hard.append(box(cls + '_sidepouch', (0.045, 0.1, 0.12), M['webbing'], 0.01, (-0.172, -0.02, z0 + 0.08)))
    # back: hydration carrier with its hose over the right shoulder, drag handle, a rolled poncho under it
    hz = z0 + 0.02 + (z1 + 0.035 - z0 - 0.02) * 0.56
    hard.append(on(Bk, 0.0, hz, box(cls + '_hydro', (0.2, 0.04, 0.27), M['webbing'], 0.018, (0, -0.02, 0))))
    hard.append(on(Bk, 0.0, hz + 0.05, box(cls + '_hydrostrap1', (0.205, 0.004, 0.02), M['black'], 0.001, (0, -0.041, 0))))
    hard.append(on(Bk, 0.0, hz - 0.06, box(cls + '_hydrostrap2', (0.205, 0.004, 0.02), M['black'], 0.001, (0, -0.041, 0))))
    hard.append(on(Bk, 0.0, z0 + 0.065, box(cls + '_roll', (0.24, 0.07, 0.075), M['fabric'], 0.03, (0, -0.035, 0))))
    for i, x in enumerate((-0.08, 0.08)):
        hard.append(on(Bk, x, z0 + 0.065, box(f'{cls}_rollstrap{i}', (0.02, 0.076, 0.081), M['black'], 0.004, (0, -0.035, 0))))
    top_b, nb_ = Bk(0.0, z1 + 0.03)
    hard.append(tube(cls + '_drag', chaikin([top_b + Vector((-0.045, 0.0, -0.01)), top_b + Vector((-0.03, 0.02, 0.022)), top_b + Vector((0.03, 0.02, 0.022)), top_b + Vector((0.045, 0.0, -0.01))], 2), 0.006, M['webbing']))
    hp, _ = Bk(-0.06, hz + 0.12)
    sh = Vector((-0.095, 0.0, tz1 - 0.012)); fr, _ = F(-0.1, z1 - 0.02)
    soft.append(tube(cls + '_hose', chaikin([hp + Vector((0, 0.045, 0)), Vector((-0.092, 0.105, tz1 - 0.035)), sh + Vector((0, 0, 0.03)), Vector((-0.1, -0.085, tz1 - 0.045)), fr + Vector((0, -0.014, -0.03))], 3), 0.005, M['black']))
    for o in hard:
        if o: rigid2(o, rig, stiff)
    return [o for o in soft + hard if o]

def chest_rig(cls, top, rig, LM, M):
    """a medic's chest rig: a panel across the stomach on an H-harness, two open-topped magazine pouches, a medical
    pouch with a red cross on a white square, a tourniquet"""
    tz0, tz1, TZ = LM['tz0'], LM['tz1'], LM['torso']
    bvh = bvh_of(top); trunk = torso_only(top, rig)
    z0, z1 = TZ(0.2), TZ(0.5)
    panel, F = torso_plate(cls + '_rig', bvh, -1, z0, z1, 0.15, 0.014, M['molle'], cut=0.0)
    hard = [panel]; soft = []
    soft.append(band(top, lambda p: p.z > z1 - 0.03 and 0.06 < abs(p.x) < 0.11 and trunk(p), cls + '_harness', 0.008, 0.006, M['webbing'], 1))
    soft.append(band(top, lambda p: z0 + 0.012 < p.z < z0 + 0.045 and p.y > -0.03 and trunk(p), cls + '_rigstrap', 0.006, 0.005, M['webbing'], 1))
    def on(x, z, part):
        pos, n = F(x, z); return place(part, pos, n)
    mz = z0 + 0.07
    for i, x in enumerate((-0.098, -0.034)):
        hard.append(on(x, mz, box(f'{cls}_magp{i}', (0.058, 0.03, 0.11), M['webbing'], 0.006, (0, -0.015, 0))))
        hard.append(on(x, mz + 0.072, box(f'{cls}_mag{i}', (0.048, 0.02, 0.055), M['black'], 0.003, (0, -0.015, 0))))
        hard.append(on(x, mz + 0.05, box(f'{cls}_magtab{i}', (0.013, 0.004, 0.065), M['black'], 0.0015, (0, -0.033, 0))))
    hard.append(on(0.06, mz + 0.005, box(cls + '_medpouch', (0.1, 0.04, 0.12), M['webbing'], 0.009, (0, -0.02, 0))))
    for nm, sz_, m_, y_ in (('medw', (0.05, 0.003, 0.05), 'white', -0.0415), ('medc1', (0.034, 0.003, 0.01), 'red', -0.0435), ('medc2', (0.01, 0.003, 0.034), 'red', -0.0435)):
        hard.append(on(0.06, mz + 0.015, box(f'{cls}_{nm}', sz_, M[m_], 0.0006, (0, y_, 0))))
    hard.append(on(0.13, mz + 0.035, box(cls + '_tq', (0.03, 0.022, 0.1), M['black'], 0.008, (0, -0.011, 0))))
    for o in hard: rigid2(o, rig, {'spine_02': 0.7, 'spine_03': 0.3})
    return [o for o in soft + hard if o]

def kessar_rig(cls, top, rig, LM, M):
    """Kessar's rifleman's chest rig, an older army's pattern: a canvas panel across the chest on an H-harness, three
    tall magazine pouches under flaps closed by toggles, a smaller grenade pouch each side, a tie strap round the back"""
    TZ = LM['torso']
    bvh = bvh_of(top); trunk = torso_only(top, rig)
    z0, z1 = TZ(0.24), TZ(0.54)
    panel, F = torso_plate(cls + '_rig', bvh, -1, z0, z1, 0.17, 0.012, M['webbing'], cut=0.0)
    hard = [panel]; soft = []
    soft.append(band(top, lambda p: p.z > z1 - 0.03 and 0.06 < abs(p.x) < 0.11 and trunk(p), cls + '_harness', 0.008, 0.006, M['webbing'], 1))
    soft.append(band(top, lambda p: z0 + 0.01 < p.z < z0 + 0.04 and p.y > -0.03 and trunk(p), cls + '_rigstrap', 0.006, 0.005, M['webbing'], 1))
    def on(x, z, part):
        pos, n = F(x, z); return place(part, pos, n)
    mz = z0 + 0.078
    for i, x in enumerate((-0.062, 0.0, 0.062)):
        hard.append(on(x, mz, box(f'{cls}_kmag{i}', (0.056, 0.034, 0.13), M['webbing'], 0.007, (0, -0.017, 0))))
        hard.append(on(x, mz + 0.017, box(f'{cls}_toggle{i}', (0.008, 0.006, 0.016), M['leather_dk'], 0.002, (0, -0.037, 0))))
    for i, x in enumerate((-0.133, 0.133)):
        hard.append(on(x, mz - 0.012, box(f'{cls}_gren{i}', (0.05, 0.04, 0.075), M['webbing'], 0.009, (0, -0.02, 0))))
    for o in hard: rigid2(o, rig, {'spine_02': 0.6, 'spine_03': 0.4})
    return [o for o in soft + hard if o]

def kessar_webbing(cls, top, rig, LM, M, z_belt):
    """Kessar's engineer's belt webbing: suspenders over the shoulders crossing at the back, their steel slides, a
    flapped pouch on the left strap"""
    TZ = LM['torso']
    # (laid as straps along paths over the shirt: a band picked off the detailed shirt by a test on its points tore
    # into strips and missed the shoulders)
    tb = bvh_of(top); tz1 = LM['tz1']; straps = []
    for s_ in (-1, 1):
        cs, ds = [], []
        for k in range(10):    # up the front
            cs.append(Vector((s_ * 0.085, 0.0, z_belt + 0.02 + (tz1 - 0.06 - z_belt - 0.02) * k / 9))); ds.append((0, -1, 0))
        for k in range(1, 10):   # over the shoulder
            a_ = math.pi * k / 10
            cs.append(Vector((s_ * 0.09, 0.0, tz1 - 0.14))); ds.append((0, -math.cos(a_), math.sin(a_)))
        for k in range(10):    # down the back, crossing to the other side
            f = k / 9
            cs.append(Vector((s_ * (0.09 - 0.17 * f), 0.0, tz1 - 0.06 - (tz1 - 0.06 - z_belt - 0.02) * f))); ds.append((0, 1, 0))
        P, Nn = surface_path(tb, cs, ds, 0.6)
        if len(P) > 6:
            P = [p + n * 0.004 for p, n in zip(P, Nn)]
            straps.append(ribbon(f'{cls}_suspenders{s_}', chaikin(P, 2), [n.normalized() for n in chaikin(Nn, 2)], 0.034, 0.005, M['webbing']))
    straps = [o for o in straps if o]
    if not straps: return []
    out = list(straps); sbs = [bvh_of(o) for o in straps]
    def on(x, z, part):
        hits = [h for h in (b_.ray_cast(Vector((x, -0.6, z)), Vector((0, 1, 0))) for b_ in sbs) if h[0] is not None]
        hit = min(hits, key=lambda h: h[3]) if hits else (None,)
        if hit[0] is None: bpy.data.objects.remove(part); return None
        return place(part, hit[0], hit[1])
    out.append(on(0.085, TZ(0.62), box(cls + '_chestpouch', (0.066, 0.032, 0.085), M['webbing'], 0.007, (0, -0.016, 0))))
    for s_ in (-1, 1):
        out.append(on(s_ * 0.085, TZ(0.4), box(f'{cls}_slide{s_}', (0.046, 0.006, 0.022), M['metal'], 0.002, (0, -0.003, 0))))
    for o in out[len(straps):]:
        if o: rigid2(o, rig, {'spine_03': 0.6, 'spine_02': 0.4})
    return [o for o in out if o]

def utility_vest(cls, top, rig, LM, M):
    """an engineer's utility vest: open down the front, zipped pockets low and on the chest, a pen, a radio pouch on
    the left breast (its cable runs up to the headset: the cap's)"""
    tz0, tz1, TZ = LM['tz0'], LM['tz1'], LM['torso']
    vest = band(top, lambda p: tz0 < p.z < tz1 - 0.02 and not (abs(p.x) < 0.05 and p.y < 0), cls + '_vest', 0.013, 0.008, M['webbing'], 3)
    out = [vest]
    vb = bvh_of(vest)
    def on(x, z, part, dy=0.0):
        hit = vb.ray_cast(Vector((x, -0.6, z)), Vector((0, 1, 0)))
        if hit[0] is None: bpy.data.objects.remove(part); return None
        return place(part, hit[0], hit[1])
    for i, (x, z, sz) in enumerate(((-0.1, TZ(0.2), (0.085, 0.03, 0.09)), (0.1, TZ(0.2), (0.085, 0.03, 0.09)), (-0.1, TZ(0.56), (0.075, 0.026, 0.085)))):
        out.append(on(x, z, box(f'{cls}_vpocket{i}', sz, M['webbing'], 0.007, (0, -sz[1] / 2, 0))))
    out.append(on(0.11, TZ(0.6), box(cls + '_radiopouch', (0.06, 0.04, 0.11), M['webbing'], 0.008, (0, -0.02, 0))))
    out.append(on(0.11, TZ(0.6) + 0.07, box(cls + '_radio', (0.045, 0.03, 0.04), M['black'], 0.005, (0, -0.02, 0))))
    out.append(on(-0.1, TZ(0.78), set_material(prim('cyl', cls + '_pen', (0.005, 0.005, 0.12), (0, -0.006, 0)), M['metal'])))
    for o in out[1:]:
        if o: rigid2(o, rig, {'spine_03': 0.6, 'spine_02': 0.4})
    return [o for o in out if o]

def on_dome(dome_, az, el, out=0.0):
    """point and outward normal on the helmet ellipsoid: az 0 = front, positive toward the character's left"""
    cx, cy, eq, rx, ry, rz = dome_
    d = Vector((math.sin(az) * math.cos(el), -math.cos(az) * math.cos(el), math.sin(el)))
    n = Vector((d.x / rx, d.y / ry, d.z / rz)).normalized()
    return Vector((cx + d.x * rx, cy + d.y * ry, eq + d.z * rz)) + n * out, n

def combat_helmet(cls, body, dom, lm, rig, M):
    """high-cut ballistic helmet: lofted shell with a brim line that rises over the ears, rubber rim, fabric cover with
    a band and patches, night-vision shroud, side rails with a headset and boom microphone, chin strap with a cup"""
    lz = lm['lips'].z
    co = [v.co for v in body.data.vertices]
    pts = [p for p, (bn, _) in zip(co, dom) if bn == 'head' and p.z > lz + 0.06]
    x0, x1 = min(p.x for p in pts), max(p.x for p in pts); y0, y1 = min(p.y for p in pts), max(p.y for p in pts)
    zt = max(p.z for p in pts); eq = lz + 0.082; off = 0.027
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2 + 0.004
    rx, ry, rz = (x1 - x0) / 2 + off, (y1 - y0) / 2 + off, zt - eq + off
    D = (cx, cy, eq, rx, ry, rz)
    def cutz(az):          # brim height round the head: low brow line, high over the ears, low at the nape
        f = math.cos(az)   # 1 front, -1 back
        side = abs(math.sin(az)) ** 3
        base = lz + (0.128 if f > 0 else 0.062) * abs(f) ** 1.5 + (1 - abs(f) ** 1.5) * 0.085
        return base + 0.03 * side
    S, K = 56, 14
    bm = bmesh.new(); rings = []
    topv = bm.verts.new((cx, cy, eq + rz))
    for k in range(1, K + 1):
        ring = []
        for i in range(S):
            az = 2 * math.pi * i / S
            zc = cutz(az); f = k / K
            z = eq + rz - (eq + rz - zc) * (1 - math.cos(f * math.pi / 2)) if k < K else zc
            u = (z - eq) / rz
            r = math.sqrt(max(0.0, 1 - u * u)) if u > 0 else 1.0 + 0.25 * (-u) ** 2
            ring.append(bm.verts.new((cx + math.sin(az) * rx * r, cy - math.cos(az) * ry * r, z)))
        rings.append(ring)
    for i in range(S): bm.faces.new((topv, rings[0][(i + 1) % S], rings[0][i]))
    for k in range(K - 1):
        for i in range(S): bm.faces.new((rings[k][i], rings[k][(i + 1) % S], rings[k + 1][(i + 1) % S], rings[k + 1][i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    rim_pts = [v.co.copy() for v in rings[-1]]
    me = bpy.data.meshes.new(cls + '_helmet'); bm.to_mesh(me); bm.free()
    helm = bpy.data.objects.new(cls + '_helmet', me); link(helm)
    so = helm.modifiers.new('solid', 'SOLIDIFY'); so.thickness = 0.011; so.offset = -1.0; so.use_rim = True
    apply_mods(helm, keep_armature=False); helm.data.shade_smooth(); set_material(helm, M['helmet'])
    helm['dome'] = D
    P = [helm]
    P.append(tube(cls + '_helmrim', [p + Vector((0, 0, -0.001)) + (p - Vector((cx, cy, p.z))).normalized() * -0.0045 for p in rim_pts], 0.0065, M['black'], cyclic=True))
    # cover band with a team marker at the back, velcro panels on the crown and sides
    ring_pts = [on_dome(D, 2 * math.pi * i / 48, 0.36, 0.001) for i in range(48)]
    P.append(ribbon(cls + '_helmband', [a for a, _ in ring_pts], [n for _, n in ring_pts], 0.02, 0.003, M['webbing'], cyclic=True))
    for az in (math.pi - 0.3, math.pi + 0.3):
        pos, n = on_dome(D, az, 0.36, 0.004); P.append(place(box(f'{cls}_cateye{az:.1f}', (0.026, 0.003, 0.016), M['team'], 0.001), pos, n))
    for k, (az, el, sz) in enumerate(((0.0, 1.25, (0.07, 0.003, 0.05)), (math.pi / 2, 0.75, (0.06, 0.003, 0.04)), (-math.pi / 2, 0.75, (0.06, 0.003, 0.04)), (math.pi, 0.95, (0.07, 0.003, 0.045)))):
        pos, n = on_dome(D, az, el, 0.0015); P.append(place(box(f'{cls}_velcro{k}', sz, M['velcro'], 0.001), pos, n))
    # night-vision shroud and a folded mount
    pos, n = on_dome(D, 0.0, 0.62, 0.001); P.append(place(box(cls + '_shroud', (0.05, 0.008, 0.052), M['black'], 0.003), pos, n))
    pos, n = on_dome(D, 0.0, 0.52, 0.008); P.append(place(box(cls + '_nvgmount', (0.03, 0.016, 0.024), M['black'], 0.004), pos, n))
    # side rails, headset under them
    ears = {}
    if 'ears' in body.vertex_groups:
        gi = body.vertex_groups['ears'].index
        for s_ in (1, -1):
            ev = [v.co for v in body.data.vertices if v.co.x * s_ > 0.03 and any(g.group == gi and g.weight > 0.4 for g in v.groups)]
            if ev: ears[s_] = sum(ev, Vector()) / len(ev)
    for s_ in (1, -1):
        pos, n = on_dome(D, s_ * math.pi / 2, 0.12, 0.002)
        P.append(place(box(f'{cls}_rail{s_}', (0.095, 0.009, 0.02), M['black'], 0.003), pos + Vector((0, -0.008, 0)), n))
        for j in range(4):
            P.append(place(box(f'{cls}_railslot{s_}{j}', (0.012, 0.004, 0.012), M['metal'], 0.001), pos + Vector((0, -0.04 + j * 0.022, 0)) + n * 0.005, n))
        e = ears.get(s_, Vector((s_ * (rx - 0.02), cy + 0.01, lz + 0.055)))
        cup = set_material(prim('cyl', f'{cls}_cup{s_}', (0.034, 0.03, 0.03), (0, 0, 0), (0, math.pi / 2, 0), bevel=0.008, verts=20), M['headset'])
        cup.data.transform(Matrix.Translation(Vector((e.x + s_ * 0.02, e.y + 0.004, e.z))) @ Matrix.Scale(1.25, 4, Vector((0, 0, 1))))
        P.append(cup)
        P.append(box(f'{cls}_cuparm{s_}', (0.008, 0.014, 0.05), M['black'], 0.003, (e.x + s_ * 0.03, e.y + 0.004, e.z + 0.05)))
        if s_ == 1:      # boom microphone on the left
            mouth = Vector((0.03, lm['lips'].y - 0.03, lz - 0.006))
            path = chaikin([Vector((e.x + 0.026, e.y - 0.02, e.z - 0.02)), Vector((e.x + 0.012, e.y - 0.07, e.z - 0.04)), Vector((0.055, lm['lips'].y - 0.012, lz - 0.012)), mouth], 2)
            P.append(tube(cls + '_boom', path, 0.0028, M['black']))
            P.append(set_material(prim('sphere', cls + '_mic', (0.009, 0.011, 0.009), tuple(mouth), verts=12), M['headset']))
    # chin strap: front and rear legs meet under each ear, then run to a cup on the chin
    bvh = bvh_of(body)
    chin = min((p for p, (bn, _) in zip(co, dom) if bn == 'head' and abs(p.x) < 0.012 and p.y < lm['lips'].y + 0.03), key=lambda p: p.z)
    cup_c = Vector((0.0, chin.y + 0.004, chin.z + 0.012))
    for s_ in (1, -1):
        yj = Vector((s_ * 0.064, lm['lips'].y + 0.062, lz - 0.02))
        for tag, az in (('f', 0.95), ('r', 2.25)):
            a, _ = on_dome(D, s_ * az, 0.0, -0.008); a.z = cutz(az) + 0.004
            pp, nn = snap(bvh, resample([a, yj], 7), 0.0035, 0.03)
            P.append(ribbon(f'{cls}_chin{tag}{s_}', pp, nn, 0.016, 0.0025, M['strap']))
        pp, nn = snap(bvh, resample([yj, Vector((s_ * 0.045, lm['lips'].y + 0.03, chin.z + 0.03)), Vector((s_ * 0.02, cup_c.y, cup_c.z))], 5), 0.0035, 0.03)
        P.append(ribbon(f'{cls}_chinl{s_}', pp, nn, 0.016, 0.0025, M['strap']))
        P.append(box(f'{cls}_buckle{s_}', (0.006, 0.02, 0.014), M['black'], 0.002, tuple(snap(bvh, [yj], 0.005)[0][0])))
    pp, nn = snap(bvh, [Vector((x, cup_c.y - 0.012, cup_c.z)) for x in (-0.03, -0.018, -0.006, 0.006, 0.018, 0.03)], 0.004, 0.04)
    P.append(ribbon(cls + '_chincup', pp, nn, 0.036, 0.005, M['strap']))
    # scrim: strips of hessian tucked under the cover's band, hanging and curling off the back and sides (drawn: they
    # break up the helmet's round outline, as they're there to)
    rng = random.Random(7)
    for k, az in enumerate((2.4, 2.7, 2.98, 3.3, 3.58, 3.88)):   # (the back only: the rails and cups are at the sides)
        a_, n_ = on_dome(D, az, 0.36, 0.003)
        L_ = 0.05 + 0.04 * rng.random(); w_ = 0.01 + 0.007 * rng.random()
        down = Vector((0, 0, -1)); out_ = Vector((n_.x, n_.y, 0)).normalized(); tw = Vector((-out_.y, out_.x, 0)) * rng.uniform(-0.012, 0.012)
        rim, _ = on_dome(D, az, 0.04, 0.006)                    # (down over the shell first, then hanging free off the rim)
        path = chaikin([a_, rim, rim + out_ * 0.008 + down * L_ * 0.45 + tw, rim + out_ * 0.014 + down * L_ + tw * 1.8], 2)
        P.append(ribbon(f'{cls}_scrim{k}', path, [out_] * len(path), lambda t, w_=w_: w_ * (1.0 - 0.7 * t), 0.001, M['scrim']))
    return P, helm

def shemagh(cls, body, dom, lm, rig, mat):
    """a scarf wound twice round the neck and tucked into the collar: deep irregular folds, thicker at the front"""
    lz = lm['lips'].z
    def off(f, a):
        front = max(0.0, -math.sin(a)) ** 2
        wrap = 0.018 * math.sin(f * math.pi) ** 0.8 + 0.01 * math.sin(f * math.pi * 2 + a * 1.0) * 0.5
        folds = 0.006 * math.sin(a * 3 + f * 9) + 0.004 * math.sin(a * 7 - f * 13) + 0.006 * mnoise.noise(Vector((math.cos(a) * 2.2, math.sin(a) * 2.2, f * 3.0)))
        return 0.012 + wrap + folds + 0.012 * front * math.sin(f * math.pi) + 0.028 * (1 - f) ** 2
    ob = loft(cls + '_scarf', body, dom, ('neck_01',), lz - 0.135, lz - 0.05, 14, 56, off)
    so = ob.modifiers.new('solid', 'SOLIDIFY'); so.thickness = 0.006; so.offset = -1.0
    apply_mods(ob, keep_armature=False)
    ob.data.shade_smooth()
    return set_material(ob, mat)

def boot_details(cls, boots, rig, M):
    """laces up the front of each boot, eyelets, a pull loop at the back"""
    out = []
    bvh = bvh_of(boots)
    for side in ('l', 'r'):
        first = len(out)   # (this side's pieces: counting back from the end took two of the left boot's - its top lace and pull loop - onto the right calf)
        fb = rig.data.bones['foot_' + side]; cb = rig.data.bones['calf_' + side]
        ax = fb.head_local.x; ank = fb.head_local
        zs = [v.co.z for v in boots.data.vertices if abs(v.co.x - ax) < 0.07]
        ztop = max(zs)
        rows = []
        for k in range(7):
            f = k / 6
            z = ank.z + 0.005 + (ztop - 0.03 - ank.z) * f
            hit = bvh.ray_cast(Vector((ax, ank.y - 0.4, z)), Vector((0, 1, 0)))
            if hit[0] is None: continue
            c = hit[0]; n = hit[1]
            rows.append((c, n))
        prev = None
        for k, (c, n) in enumerate(rows):
            w = 0.017 + 0.004 * k / 6
            a, b = c + Vector((-w, 0, 0)), c + Vector((w, 0, 0))
            pa, _ = snap(bvh, [a, c, b], 0.003, 0.03)
            out.append(tube(f'{cls}_lace{side}{k}', pa, 0.0022, M['lace']))
            if prev is not None:
                out.append(tube(f'{cls}_lacex{side}{k}', [prev[0], pa[1], prev[2]], 0.002, M['lace']))
                out.append(tube(f'{cls}_lacey{side}{k}', [pa[0], (prev[1] + pa[1]) / 2, pa[2]], 0.002, M['lace']))
            prev = pa
        hitb = bvh.ray_cast(Vector((ax, ank.y + 0.4, ztop - 0.02)), Vector((0, -1, 0)))
        if hitb[0] is not None:
            c = hitb[0]
            out.append(tube(f'{cls}_pull{side}', chaikin([c + Vector((-0.01, 0, -0.01)), c + Vector((-0.008, 0.012, 0.012)), c + Vector((0.008, 0.012, 0.012)), c + Vector((0.01, 0, -0.01))], 2), 0.003, M['strap']))
        for o in out[first:]: rigid2(o, rig, {'calf_' + side: 1.0}) if o.data.vertices[0].co.z > ank.z + 0.05 else rigid2(o, rig, {'foot_' + side: 0.6, 'calf_' + side: 0.4})
    return out

# ---------------------------------------------------------------- baked detail (2b): never drawn, baked into the maps
def cord(name, pts, r, sink, nrms, mat):
    """a rounded ridge along a path on a surface: a cord of radius r, its axis sunk `sink` under it (so it stands
    r - sink proud, 2 sqrt(r^2 - sink^2) wide), into HIGH"""
    if len(pts) < 2: return None
    return high(tube(name, [p - n * sink for p, n in zip(pts, nrms)], r, mat, res=2))

def surface_path(bvh, centres, dirs, reach=0.3, inset=0.0, keep=None):
    """points on a surface met by rays coming in from outside, toward each centre along -dir: (points, normals);
    a ray that misses (or whose hit keep(point) refuses) drops its point"""
    P, Nn = [], []
    for c, d in zip(centres, dirs):
        d = Vector(d).normalized()
        hit = bvh.ray_cast(c + d * reach, -d)
        if hit[0] is not None and (keep is None or keep(hit[0])): P.append(hit[0] - d * inset); Nn.append(hit[1].copy())
    return P, Nn

def limb_seam(bvh, rig, bones, t0, t1, world_dir, n=18):
    """a seam down one side of a limb (bones in order, t along the chain): where rays from world_dir, square to
    each bone, meet the garment"""
    cs, ds = [], []
    for k in range(n + 1):
        t = t0 + (t1 - t0) * k / n
        bi = min(int(t), len(bones) - 1); f = t - bi
        b = rig.data.bones[bones[bi]]; a, ax = b.head_local, (b.tail_local - b.head_local)
        u = ax.normalized(); d = Vector(world_dir); d = (d - u * d.dot(u)).normalized()
        cs.append(a + ax * f); ds.append(d)
    P, Nn = [], []
    for c, d in zip(cs, ds):   # (rays from 20 cm, hits within 12 cm of the limb's axis: an inseam's rays pass the other leg)
        hit = bvh.ray_cast(c + d * 0.2, -d)
        if hit[0] is not None and (hit[0] - c).length < 0.12: P.append(hit[0]); Nn.append(hit[1].copy())
    return P, Nn

def seam_on(name, bvh, rig, bones, t0, t1, world_dir, mat, double=True):
    """a felled seam: two rounded ridges ~4 mm apart (or one), down a limb"""
    P, Nn = limb_seam(bvh, rig, bones, t0, t1, world_dir)
    if len(P) < 3: return
    P = chaikin(P, 1); Nn = [n.normalized() for n in chaikin(Nn, 1)]
    if not double: cord(name, P, 0.0026, 0.0014, Nn, mat); return
    for k, s_ in enumerate((-1, 1)):
        side = []
        for i in range(len(P)):
            t = (P[min(i + 1, len(P) - 1)] - P[max(i - 1, 0)]).normalized()
            side.append(P[i] + t.cross(Nn[i]).normalized() * 0.002 * s_)
        cord(f'{name}{k}', side, 0.0022, 0.0012, Nn, mat)

def ring_path(bvh, centre, z, n=48, reach=0.4, ang0=0.0, ang1=2 * math.pi, keep=None):
    """a loop (or arc) round a body part at height z: rays in toward the centre's vertical line"""
    cs, ds = [], []
    for k in range(n + (0 if ang1 - ang0 >= 2 * math.pi - 1e-6 else 1)):
        a = ang0 + (ang1 - ang0) * k / n
        d = Vector((math.sin(a), -math.cos(a), 0)); cs.append(Vector((centre.x, centre.y, z))); ds.append(d)
    return surface_path(bvh, cs, ds, reach, keep=keep)

def box_detail(ob, mat, edge_mat=None, flap=None, tab=None, top_bind=True, zip_=None):
    """a pouch's construction from its box (size and frame from prim/place, -Y its outside): the front face's edge
    bound with tape, its top edge too, a flap's seam across the front and down the sides, a pull tab under it, a zip
    round the front panel"""
    if ob is None or 'frame' not in ob: return
    F = frame_of(ob); sx, sy, sz = (v / 2 for v in ob['size']); em = edge_mat or mat
    bvh = bvh_of(ob)
    def line(name, pts, r, sink, m):   # (on the pouch as it is: its bevel rounds off the corners a box has)
        P, Nn = snap(bvh, [F @ Vector(p) for p in pts], 0.0, 0.04)
        cord(name, P, r, sink, Nn, m)
    ins = 0.003
    rect = [(-sx + ins, -sy, -sz + ins), (sx - ins, -sy, -sz + ins), (sx - ins, -sy, sz - ins), (-sx + ins, -sy, sz - ins)]
    line(ob.name + '_bind', resample(rect + [rect[0]], 6), 0.0028, 0.0012, em)
    if top_bind:
        rt = [(-sx + ins, -sy + ins, sz), (sx - ins, -sy + ins, sz), (sx - ins, sy - ins, sz), (-sx + ins, sy - ins, sz)]
        line(ob.name + '_tbind', resample(rt + [rt[0]], 5), 0.0024, 0.0012, em)
    if flap:   # the lid's edge: across the front at flap (a share of the height down from the top) and up the sides
        zf = sz - 2 * sz * flap
        line(ob.name + '_flap', resample([(-sx - 0.0005, -sy, zf), (sx + 0.0005, -sy, zf)], 10), 0.0034, 0.0016, mat)
        for s_ in (-1, 1):
            line(f'{ob.name}_flaps{s_}', resample([(s_ * sx, -sy, zf), (s_ * sx, -sy + 2 * sy * 0.6, sz - 0.002)], 5), 0.0026, 0.0014, mat)
    if tab:   # a pull tab under the flap's edge, its tip proud of the face
        zf = sz - 2 * sz * (flap or 0.25)
        t_ = prim('box', ob.name + '_tab', (0.018, 0.004, 0.028), (0, -sy - 0.0008, zf - 0.012), bevel=0.0015)
        t_.data.transform(F); set_material(t_, tab); high(t_)
    if zip_:   # a zip round the front panel: a band of teeth and a puller
        zr = [(-sx + 0.012, -sy, -sz + 0.012), (sx - 0.012, -sy, -sz + 0.012), (sx - 0.012, -sy, sz - 0.012), (-sx + 0.012, -sy, sz - 0.012)]
        line(ob.name + '_zip', resample(zr + [zr[0]], 12), 0.0022, 0.0012, zip_)
        pl = prim('box', ob.name + '_puller', (0.008, 0.004, 0.022), (sx - 0.012, -sy - 0.001, sz - 0.03), bevel=0.0012)
        pl.data.transform(F); set_material(pl, zip_); high(pl)

def patch_outline(name, src, rig, bone, t0, t1, side, half, mat, inset_t=0.03, inset_a=0.08):
    """topstitching round a pocket or pad cut by limb_patch: its outline, a few millimetres in from its edge, on its
    own outer face"""
    if src is None: return
    bvh = bvh_of(src)
    b = rig.data.bones[bone]; a, dv = b.head_local, b.tail_local - b.head_local; u = dv.normalized()
    side = Vector(side); side = (side - u * side.dot(u)).normalized(); w = u.cross(side)
    ta, tb = t0 + inset_t, t1 - inset_t; ha = half - inset_a
    pts = []
    for k in range(9): pts.append((ta + (tb - ta) * k / 8, -ha))
    for k in range(1, 9): pts.append((tb, -ha + 2 * ha * k / 8))
    for k in range(1, 9): pts.append((tb - (tb - ta) * k / 8, ha))
    for k in range(1, 9): pts.append((ta, ha - 2 * ha * k / 8))
    cs = [a + dv * t for t, _ in pts]; ds = [side * math.cos(th) + w * math.sin(th) for _, th in pts]
    P, Nn = surface_path(bvh, cs, ds)
    if len(P) > 4: cord(name, P, 0.0022, 0.0012, Nn, mat)

def boot_seams(cls, boots, rig, M):
    """a boot's construction: the welt stitched round its foot over the sole, the toe cap's seam, the heel counter's"""
    bvh = bvh_of(boots)
    for side in ('l', 'r'):
        fb = rig.data.bones['foot_' + side]; ank = fb.head_local; toe = fb.tail_local
        zs = [v.co.z for v in boots.data.vertices if abs(v.co.x - ank.x) < 0.07]
        zb = min(zs)
        c = Vector((ank.x, (ank.y + toe.y) / 2, 0))
        own = lambda p, x=ank.x: abs(p.x - x) < 0.075   # (not the other boot, beside it)
        P, Nn = ring_path(bvh, c, zb + 0.022, 72, reach=0.2, keep=own)
        if len(P) > 8: cord(f'{cls}_welt{side}', P + P[:1], 0.0026, 0.0013, Nn + Nn[:1], M['boot'])
        P, Nn = ring_path(bvh, c, zb + 0.03, 72, reach=0.2, keep=own)
        if len(P) > 8: cord(f'{cls}_weltst{side}', P + P[:1], 0.0016, 0.0009, Nn + Nn[:1], M['lace'] if 'lace' in M else M['boot'])
        # the toe cap: an arc over the toe; the heel counter: an arc round the back
        tc = Vector((ank.x, toe.y + 0.035, zb))
        P, Nn = surface_path(bvh, [tc] * 13, [Vector((math.sin(a), -math.cos(a) * 0.6, 0.8)) for a in [(-1.2 + 2.4 * k / 12) for k in range(13)]], 0.2, keep=own)
        if len(P) > 4: cord(f'{cls}_toecap{side}', P, 0.0026, 0.0013, Nn, M['boot'])
        hc = Vector((ank.x, ank.y - 0.02, zb))
        P, Nn = surface_path(bvh, [hc] * 13, [Vector((math.sin(a), -math.cos(a) * -0.7, 0.75)) for a in [(-1.3 + 2.6 * k / 12) for k in range(13)]], 0.2, keep=own)
        if len(P) > 4: cord(f'{cls}_heelc{side}', P, 0.0026, 0.0013, Nn, M['boot'])

def helmet_seams(cls, helm, M):
    """the cover's (or cap's) panels sewn together along the crown's meridians, laid on its own surface"""
    if helm is None or 'dome' not in helm: return
    D = helm['dome']; bvh = bvh_of(helm); mat = helm.data.materials[0]
    for k, az in enumerate((0.0, math.pi, 0.95, -0.95, 2.25, -2.25)):
        P, Nn = snap(bvh, [on_dome(D, az, el, 0.004)[0] for el in [0.25 + (1.45 - 0.25) * i / 14 for i in range(15)]], 0.0, 0.03)
        cord(f'{cls}_hcseam{k}', P, 0.0024, 0.0013, Nn, mat)

def helmet_net(cls, helm, M):
    """an elastic net over the helmet's cover: two families of cords spiralling over the crown, crossing in diamonds"""
    D = helm['dome']; bvh = bvh_of(helm)
    for fam in (-1, 1):
        for k in range(14):
            az0 = 2 * math.pi * k / 14
            pts = [on_dome(D, az0 + fam * 0.9 * (el - 0.3), el, 0.004)[0] for el in [0.3 + 1.1 * i / 18 for i in range(19)]]
            P, Nn = snap(bvh, pts, 0.0, 0.03)
            cord(f'{cls}_net{fam}{k}', P, 0.0013, 0.0004, Nn, M['strap'] if 'strap' in M else M['black'])

def sole_tread(cls, soles, rig):
    """the soles' lugs: chevrons in rows under each foot, half sunk into its underside; a rib round its side"""
    bvh = bvh_of(soles); mat = soles.data.materials[0]
    for side in ('l', 'r'):
        fb = rig.data.bones['foot_' + side]; ax_ = fb.head_local.x
        vs = [v.co for v in soles.data.vertices if abs(v.co.x - ax_) < 0.08]
        if not vs: continue
        x0, x1 = min(p.x for p in vs), max(p.x for p in vs); y0, y1 = min(p.y for p in vs), max(p.y for p in vs); zb = min(p.z for p in vs)
        bm = bmesh.new(); row = 0
        y = y0 + 0.012
        while y < y1 - 0.01:
            x = x0 + 0.01
            while x < x1 - 0.008:
                hit = bvh.ray_cast(Vector((x, y, zb - 0.05)), Vector((0, 0, 1)), 0.08)
                if hit[0] is not None and hit[1].z < -0.6:
                    ang = 0.5 if (x < (x0 + x1) / 2) == (row % 2 == 0) else -0.5
                    g = bmesh.ops.create_cube(bm, size=1.0)['verts']
                    M_ = Matrix.Translation(hit[0]) @ Matrix.Rotation(ang, 4, 'Z') @ Matrix.Diagonal((0.016, 0.007, 0.006, 1.0))
                    bmesh.ops.transform(bm, matrix=M_, verts=g)
                x += 0.02
            y += 0.016; row += 1
        me = bpy.data.meshes.new(f'{cls}_tread{side}'); bm.to_mesh(me); bm.free()
        ob = bpy.data.objects.new(f'{cls}_tread{side}', me); link(ob); set_material(ob, mat); high(ob)
        c = Vector((ax_, (y0 + y1) / 2, 0))
        P, Nn = ring_path(bvh, c, zb + 0.012, 64, reach=0.2, keep=lambda p, x=ax_: abs(p.x - x) < 0.08)
        if len(P) > 8: cord(f'{cls}_solerib{side}', P + P[:1], 0.0018, 0.0008, Nn + Nn[:1], mat)

def glove_seams(cls, gl, rig, M, kind):
    """a glove's seams: down both sides of each finger (found from inside it: from outside a ray meets the next
    finger), and a work glove's gauntlet stitched round its top with a strap"""
    bvh = bvh_of(gl); B = rig.data.bones; mat = gl.data.materials[0]
    for sd in ('l', 'r'):
        h, f, across, dorsal = hand_frame(rig, sd)
        for fn in ('index', 'middle', 'ring', 'pinky'):
            chain = [B[f'{fn}_0{i}_{sd}'] for i in (1, 2, 3) if f'{fn}_0{i}_{sd}' in B]
            if not chain: continue
            line = [chain[0].head_local] + [b_.tail_local for b_ in chain]
            for s_ in (-1, 1):
                P, Nn = [], []
                for q in resample(line, 4):
                    hit = inner_hit(bvh, q, across * s_, 0.02)
                    if hit: P.append(hit[0]); Nn.append(hit[1])
                if len(P) > 3: cord(f'{cls}_gseam{fn}{sd}{s_}', P, 0.0011, 0.0006, Nn, M['strap'] if 'strap' in M else mat)
        if kind == 'gauntlet':
            lb = B['lowerarm_' + sd]; a, dvec = lb.head_local, lb.tail_local - lb.head_local; ax = dvec.normalized()
            out = (dorsal - ax * dorsal.dot(ax)).normalized(); side = ax.cross(out).normalized()
            for t, r_, nm in ((0.62, 0.0012, 'gstitch'), (0.665, 0.004, 'gstrap')):
                P, Nn = [], []
                for k in range(40):
                    ang = k / 40 * math.tau; d = out * math.cos(ang) + side * math.sin(ang)
                    hit = outer_hit(bvh, a + dvec * t, d)
                    if hit: P.append(hit[0]); Nn.append(hit[1])
                if len(P) > 8: cord(f'{cls}_{nm}{sd}', P + P[:1], r_, r_ * 0.55, Nn + Nn[:1], M['tan'] if nm == 'gstitch' else M['leather_dk'])

def make_boots(cls, body, dom, LM, M):
    """combat boots: the foot's own convex shape (toes smoothed away) welded to a lofted shaft round the ankle and
    calf, voxel-remeshed into one clean shell, plus a separate rubber sole with a raised heel. Returns [boots, soles].
    The toes are given a toe box (the bare foot is 2-3 cm tall there: flattened, it had become a flap lying on a sole
    that ran on past the boot's toe), and the sole is cut to the finished boot's footprint, a welt's width proud."""
    me = bpy.data.meshes.new(cls + '_boots'); bm = bmesh.new()
    soles = bpy.data.meshes.new(cls + '_soles'); sbm = bmesh.new()
    co = [v.co for v in body.data.vertices]; sides = {}
    for side in ('l', 'r'):
        foot = [co[i].copy() for i, (bn, t) in enumerate(dom) if bn in (f'foot_{side}', f'ball_{side}')]
        sub = bmesh.new()
        fz0 = min(p.z for p in foot); fy0, fy1 = min(p.y for p in foot), max(p.y for p in foot)
        for p in foot:
            sub.verts.new(p)
            u = (p.y - fy0) / (fy1 - fy0)    # 0 at the toe's tip, 1 at the heel
            box_h = fz0 + 0.055 + 0.03 * min(1.0, u / 0.4)   # a toe box ~5.5 cm tall at the tip, rising toward the instep
            if p.z < box_h: sub.verts.new((p.x, p.y, box_h))
        bmesh.ops.convex_hull(sub, input=sub.verts)
        # shaft: rings around the lower leg from the ankle to the boot top, a little looser toward the top
        calf = [co[i] for i, (bn, t) in enumerate(dom) if bn == f'calf_{side}']
        ank = min(p.z for p in foot) + 0.06
        z0, z1, S = ank, LM['boot'] + 0.02, 18
        rings = []
        for k in range(6):
            z = z0 + (z1 - z0) * k / 5
            pts = [p for p in calf if abs(p.z - z) < 0.02] or [p for p in foot if abs(p.z - z) < 0.03] or [p for p in calf if abs(p.z - z) < 0.06]
            if not pts: continue
            cx = sum(p.x for p in pts) / len(pts); cy = sum(p.y for p in pts) / len(pts)
            r = [0.0] * S
            for p in pts:
                a_ = math.atan2(p.y - cy, p.x - cx); i_ = int(((a_ + math.pi) / (2 * math.pi)) * S) % S
                r[i_] = max(r[i_], math.hypot(p.x - cx, p.y - cy))
            for _ in range(3): r = [max(r[i], (r[i - 1] + r[(i + 1) % S]) * 0.5) for i in range(S)]
            rings.append([sub.verts.new((cx + math.cos(-math.pi + (i + 0.5) * 2 * math.pi / S) * (r[i] + 0.012 + 0.008 * k / 5),
                                         cy + math.sin(-math.pi + (i + 0.5) * 2 * math.pi / S) * (r[i] + 0.012 + 0.008 * k / 5), z)) for i in range(S)])
        for k in range(len(rings) - 1):
            for i in range(S): sub.faces.new((rings[k][i], rings[k][(i + 1) % S], rings[k + 1][(i + 1) % S], rings[k + 1][i]))
        if len(rings) >= 2:   # closed ends: the voxel remesher needs a solid
            sub.faces.new(list(reversed(rings[0]))); sub.faces.new(rings[-1])
        tmp = bpy.data.meshes.new('tmp'); sub.to_mesh(tmp); sub.free()
        bm.from_mesh(tmp); bpy.data.meshes.remove(tmp)
        sides[side] = (sum(p.x for p in foot) / len(foot), fy0, fy1)
    bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new(cls + '_boots', me); link(ob)
    r = ob.modifiers.new('remesh', 'REMESH'); r.mode = 'VOXEL'; r.voxel_size = 0.006
    sm = ob.modifiers.new('smooth', 'SMOOTH'); sm.iterations = 6; sm.factor = 0.7
    d = ob.modifiers.new('disp', 'DISPLACE'); d.strength = 0.006; d.mid_level = 0.0
    apply_mods(ob, keep_armature=False)
    def spring(x, y):
        """toe spring: the sole curving up over the front 22% of the foot, 1 cm at the tip (flat to its tip, the far
        level's toe dug in as a running foot rolled onto its ball, and the ground solver lifted the stride's planted
        foot off its marks)"""
        _, y0, y1 = min(sides.values(), key=lambda s_: abs(s_[0] - x))
        u = (y - y0) / (y1 - y0)
        return 0.0 if u >= 0.22 else 0.01 * (1 - max(0.0, u) / 0.22) ** 2
    bm = bmesh.new(); bm.from_mesh(ob.data)
    for v in bm.verts:   # flatten the underside onto the sole (the foot's hull lifts at the toes), sprung at the toe
        if v.co.z < 0.06: v.co.z = (0.02 + (v.co.z - 0.0) * 0.3 if v.co.z > 0.02 else 0.02) + spring(v.co.x, v.co.y) * (1 - v.co.z / 0.06)
    bm.to_mesh(ob.data); bm.free()
    for side, (sx, _, _) in sides.items():
        # sole: the boot's own outline at its foot (polar, round its middle), 4 mm proud all round, 2.5 cm thick, with a
        # 1 cm higher heel block at the back (a stadium's square toe had stood out past the boot's round one)
        low = [v.co for v in ob.data.vertices if abs(v.co.x - sx) < 0.09 and v.co.z < 0.045]
        ya, yb = min(p.y for p in low), max(p.y for p in low)
        cen = Vector((sum(p.x for p in low) / len(low), (ya + yb) / 2, 0))
        NS = 48; rad = [0.0] * NS
        for p in low:
            a_ = math.atan2(p.y - cen.y, p.x - cen.x); i_ = int((a_ + math.pi) / (2 * math.pi) * NS) % NS
            rad[i_] = max(rad[i_], math.hypot(p.x - cen.x, p.y - cen.y))
        for _ in range(2): rad = [max(rad[i], (rad[i - 1] + rad[(i + 1) % NS]) * 0.5) for i in range(NS)]
        outline = [(cen.x + math.cos(-math.pi + (i + 0.5) * 2 * math.pi / NS) * (rad[i] + 0.004),
                    cen.y + math.sin(-math.pi + (i + 0.5) * 2 * math.pi / NS) * (rad[i] + 0.004)) for i in range(NS)]
        ya, yb = ya - 0.004, yb + 0.004
        top = 0.025
        vb = [sbm.verts.new((x, y, spring(x, y))) for x, y in outline]
        vt = [sbm.verts.new((x, y, top + spring(x, y) + (0.012 if y > ya + (yb - ya) * 0.72 else 0.0))) for x, y in outline]
        n = len(outline)
        sbm.faces.new(vt); sbm.faces.new(list(reversed(vb)))
        for i in range(n): sbm.faces.new((vb[i], vb[(i + 1) % n], vt[(i + 1) % n], vt[i]))
    bmesh.ops.recalc_face_normals(sbm, faces=sbm.faces)
    sbm.to_mesh(soles); sbm.free()
    dc = ob.modifiers.new('dec', 'DECIMATE'); dc.ratio = 0.3
    apply_mods(ob, keep_armature=False)
    ob.data.shade_smooth()
    so = bpy.data.objects.new(cls + '_soles', soles); link(so)
    bv = so.modifiers.new('bevel', 'BEVEL'); bv.width = 0.004; bv.segments = 2
    apply_mods(so, keep_armature=False)
    so.data.shade_smooth()
    for o in (ob, so): o.parent = body.parent
    set_material(ob, M['boot']); set_material(so, M['black'])
    return [ob, so]

def loft(name, body, dom, bones, z0, z1, K, S, offset, smooth=3):
    """tube lofted around the body between two heights: per ring, the outline of the chosen bones' vertices
    (polar max radius around the ring centre, smoothed), pushed out by offset(f, angle)"""
    co = [v.co for v in body.data.vertices]
    sel = [i for i, (bn, t) in enumerate(dom) if bn in bones]
    rings = []
    for k in range(K + 1):
        f = k / K; z = z0 + (z1 - z0) * f
        pts = [co[i] for i in sel if abs(co[i].z - z) < 0.02] or [co[i] for i in sel if abs(co[i].z - z) < 0.06]
        cx = sum(p.x for p in pts) / len(pts); cy = sum(p.y for p in pts) / len(pts)
        r = [0.0] * S
        for p in pts:
            a = math.atan2(p.y - cy, p.x - cx); b = int(((a + math.pi) / (2 * math.pi)) * S) % S
            r[b] = max(r[b], math.hypot(p.x - cx, p.y - cy))
        for _ in range(smooth):
            r = [max(r[i], (r[i - 1] + r[(i + 1) % S]) * 0.5) for i in range(S)]
        r = [(r[i - 1] + 2 * r[i] + r[(i + 1) % S]) / 4 for i in range(S)]
        ring = []
        for i in range(S):
            ang = -math.pi + (i + 0.5) * 2 * math.pi / S
            rr = r[i] + offset(f, ang)
            ring.append((cx + math.cos(ang) * rr, cy + math.sin(ang) * rr, z))
        rings.append(ring)
    bm = bmesh.new()
    vs = [[bm.verts.new(p) for p in ring] for ring in rings]
    for k in range(K):
        for i in range(S): bm.faces.new((vs[k][i], vs[k][(i + 1) % S], vs[k + 1][(i + 1) % S], vs[k + 1][i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new(name, me); link(ob)
    return ob

def coat_skirt(cls, body, dom, LM, rig, mat):
    """greatcoat skirt from the waist to below the knee, gently flared; weights blend pelvis -> thighs going down
    so the hem swings with the stride"""
    z0, z1 = LM['waist'] - 0.02, LM['knee'] - 0.16
    ob = loft(cls + '_coat', body, dom, ('pelvis', 'thigh_l', 'thigh_r', 'calf_l', 'calf_r'), z0, z1, 14, 40,
              lambda f, a: 0.026 + 0.06 * f ** 1.5 + 0.004 * math.sin(a * 7 + f * 4) * f)
    so = ob.modifiers.new('solid', 'SOLIDIFY'); so.thickness = 0.008; so.offset = -1.0
    apply_mods(ob, keep_armature=False)
    ob.data.shade_smooth()
    for name in ('pelvis', 'thigh_l', 'thigh_r'): ob.vertex_groups.new(name=name)
    for v in ob.data.vertices:
        f = max(0.0, min(1.0, (z0 - v.co.z) / (z0 - z1)))
        wp = (1 - f) ** 1.6
        wl = max(0.0, min(1.0, 0.5 + v.co.x / 0.14))
        ob.vertex_groups['pelvis'].add([v.index], wp, 'REPLACE')
        ob.vertex_groups['thigh_l'].add([v.index], (1 - wp) * wl, 'REPLACE')
        ob.vertex_groups['thigh_r'].add([v.index], (1 - wp) * (1 - wl), 'REPLACE')
    ob.parent = rig; a = ob.modifiers.new('Armature', 'ARMATURE'); a.object = rig
    ob['weighted'] = True
    return set_material(ob, mat)

def scarf(cls, body, dom, lm, rig, mat):
    """wool scarf wound round the neck: thick in the middle of the wrap, loose folds, a knot at the front"""
    lz = lm['lips'].z
    def off(f, a):
        front = max(0.0, -math.sin(a)) ** 3                   # a = -pi/2 faces -y (front)
        return 0.012 + 0.02 * math.sin(f * math.pi) + 0.006 * math.sin(a * 5 + f * 6) + 0.012 * front * math.sin(f * math.pi)
    ob = loft(cls + '_scarf', body, dom, ('neck_01',), lz - 0.125, lz - 0.055, 6, 32, lambda f, a: off(f, a) + 0.03 * (1 - f) ** 2)
    sub = ob.modifiers.new('sub', 'SUBSURF'); sub.levels = 1
    so = ob.modifiers.new('solid', 'SOLIDIFY'); so.thickness = 0.006; so.offset = -1.0
    apply_mods(ob, keep_armature=False)
    ob.data.shade_smooth()
    set_material(ob, mat)
    return ob

def ring_at(ob, z, tol=0.02):
    """centre and points of a horizontal slice through a mesh (for placing kit around the belt)"""
    pts = [v.co for v in ob.data.vertices if abs(v.co.z - z) < tol]
    c = sum(pts, Vector()) / len(pts)
    return c, pts

def place_on_ring(c, pts, ang, out=0.0):
    """point on a slice at heading ang (0 = front, -y) and its outward normal"""
    d = Vector((math.sin(ang), -math.cos(ang), 0))
    best = max(pts, key=lambda p: (p - c).to_2d().normalized().dot(d.to_2d()) if (p - c).length > 1e-6 else -1)
    n = Vector(((best - c).x, (best - c).y, 0)).normalized()
    return best + n * out, n

def pouch(name, p, n, size, mat, flap_mat, metal):
    """leather/canvas ammo pouch on a belt: body, overhanging flap, brass stud"""
    a = math.atan2(n.x, -n.y)
    parts = []
    body = prim('box', name, size, (0, 0, 0), bevel=0.007)
    flap = prim('box', name + '_flap', (size[0] + 0.006, size[1] * 0.35, size[2] * 0.45), (0, -size[1] * 0.38, size[2] * 0.3), bevel=0.004)
    stud = prim('cyl', name + '_stud', (0.006, 0.006, 0.006), (0, -size[1] * 0.58, size[2] * 0.12), (math.pi / 2, 0, 0), verts=10)
    for o, m in ((body, mat), (flap, flap_mat), (stud, metal)):
        set_material(o, m)
        o.data.transform(Matrix.Translation(p + n * (size[1] * 0.5)) @ Matrix.Rotation(a, 4, 'Z'))
        parts.append(o)
    return parts

def strap_across(src, name, a, b, width, offset, thick, mat):
    """diagonal strap over a surface: faces close to the plane through points a and b (front & back), plane spans depth"""
    d = Vector((b.x - a.x, b.z - a.z)).normalized()
    nrm = Vector((-d.y, d.x))
    def pred(p): return abs(Vector((p.x - a.x, p.z - a.z)).dot(nrm)) < width / 2 and min(a.z, b.z) - 0.05 < p.z < max(a.z, b.z) + 0.04
    return band(src, pred, name, offset, thick, mat, 1)

# the detailed classes' belts: (heading round the belt from the front, size, material, name, drop, bevel). The medic's
# and engineer's hip bags hang at -1.75, the engineer's tool pouches at the sides
BELT_KIT = {
    'rifleman': [(0.75, (0.075, 0.04, 0.1), 'webbing', 'utilL', 0.03, 0.012), (-0.75, (0.06, 0.035, 0.09), 'webbing', 'utilR', 0.03, 0.012),
                 (2.0, (0.13, 0.05, 0.15), 'webbing', 'dump', 0.05, 0.02), (3.14159, (0.2, 0.075, 0.11), 'webbing', 'buttpack', 0.02, 0.02),
                 (-2.2, (0.085, 0.07, 0.15), 'tan', 'canteen', 0.05, 0.03)],
    'medic': [(0.75, (0.12, 0.055, 0.11), 'webbing', 'ifak', 0.03, 0.014), (-0.7, (0.045, 0.03, 0.1), 'black', 'shears', 0.04, 0.008),
              (2.1, (0.085, 0.07, 0.15), 'tan', 'canteen', 0.05, 0.03), (3.14159, (0.2, 0.075, 0.11), 'webbing', 'buttpack', 0.02, 0.02)],
    'engineer': [(0.7, (0.075, 0.04, 0.1), 'webbing', 'utilL', 0.03, 0.012), (3.14159, (0.2, 0.075, 0.11), 'webbing', 'buttpack', 0.02, 0.02)],
    # Kessar's (by class; the medic's is Vael's): canvas ammunition pouches either side of the buckle, an entrenching tool
    'rifleman_k': [(0.6, (0.085, 0.045, 0.1), 'tan', 'ammoL', 0.03, 0.012), (-0.6, (0.085, 0.045, 0.1), 'tan', 'ammoR', 0.03, 0.012),
                   (2.1, (0.085, 0.07, 0.15), 'tan', 'canteen', 0.05, 0.03), (3.14159, (0.2, 0.075, 0.11), 'webbing', 'buttpack', 0.02, 0.02),
                   (-2.25, (0.1, 0.035, 0.17), 'webbing', 'etool', 0.06, 0.012)],
    'engineer_k': [(0.6, (0.085, 0.045, 0.1), 'tan', 'ammoL', 0.03, 0.012), (-0.6, (0.085, 0.045, 0.1), 'tan', 'ammoR', 0.03, 0.012),
                   (3.14159, (0.2, 0.075, 0.11), 'webbing', 'buttpack', 0.02, 0.02)],
}

def build_kit(cls, body, rig, region, dom):
    c = CLASSES[cls]; kit = c['kit']
    lm = head_landmarks(body, rig)
    LM = landmarks(rig)
    B = rig.data.bones
    hb, ht = B['head'].head_local, B['head'].tail_local
    M = {
        'fabric': proc_material(cls + '_fabric', 'fabric', None, 0.85, 'fabric'),
        'webbing': proc_material(cls + '_webbing', 'webbing', None, 0.75, 'webbing'),
        'boot': proc_material(cls + '_boot', 'matte', (0.05, 0.04, 0.032), 0.6, 'leather', 0.55),
        'glove': proc_material(cls + '_glove', 'matte', (0.06, 0.058, 0.055) if kit['gloves'] == 'tactical' else (0.28, 0.2, 0.12), 0.7, 'leather'),
        'black': proc_material(cls + '_black', 'matte', (0.03, 0.03, 0.03), 0.5, 'plain'),
        'white': proc_material(cls + '_white', 'matte', (0.72, 0.7, 0.64), 0.8, 'fabric', 1.0),
        'red': proc_material(cls + '_red', 'matte', (0.55, 0.04, 0.04), 0.7, 'plain'),
        'metal': proc_material(cls + '_metal', 'metal', (0.32, 0.32, 0.31), 0.45, 'metal'),
        'helmet': proc_material(cls + '_helmetcover', 'fabric', None, 0.85, 'helmet'),
        'lens': proc_material(cls + '_lens', 'gloss', (0.05, 0.06, 0.07), 0.1, 'plain', 0.5),
        'team': proc_material(cls + '_team', 'team', (0.5, 0.5, 0.5), 0.8, 'plain'),
        'tan': proc_material(cls + '_tan', 'matte', (0.36, 0.3, 0.22), 0.7, 'leather'),
        'leather': proc_material(cls + '_leather', 'matte', (0.2, 0.11, 0.06), 0.55, 'leather'),
        'leather_dk': proc_material(cls + '_leatherdk', 'matte', (0.13, 0.075, 0.045), 0.5, 'leather'),
        'brass': proc_material(cls + '_brass', 'metal', (0.42, 0.32, 0.14), 0.4, 'metal'),
        'scrim': proc_material(cls + '_scrim', 'matte', (0.27, 0.24, 0.16), 0.95, 'fabric', 1.3),
        'scarf': proc_material(cls + '_scarf', 'matte', (0.3, 0.29, 0.22) if not c.get('detail') else (0.2, 0.185, 0.13), 0.95, 'fabric', 1.2 if not c.get('detail') else 0.5),
    }
    if c.get('detail'):
        M.update({
            'molle': proc_material(cls + '_molle', 'webbing', None, 0.78, 'molle'),
            'velcro': proc_material(cls + '_velcro', 'matte', (0.1, 0.105, 0.085), 0.95, 'plain', 0.6),
            'strap': proc_material(cls + '_strap', 'matte', (0.075, 0.075, 0.062), 0.8, 'webbing', 0.5),
            'headset': proc_material(cls + '_headset', 'matte', (0.085, 0.09, 0.075), 0.55, 'plain', 0.6),
            'lace': proc_material(cls + '_lace', 'matte', (0.1, 0.085, 0.06), 0.85, 'plain', 0.4),
            'pistol': proc_material(cls + '_pistol', 'metal', (0.05, 0.05, 0.052), 0.4, 'plain', 0.3),
        })
    detail = bool(c.get('detail'))
    parts = []
    # uniform
    GM = garment_masks(cls, dom, [v.co for v in body.data.vertices], LM)
    top = shell(body, GM['shirt'], cls + '_shirt', 0.016 if kit.get('coat') else 0.011, loose=0.012 if kit.get('coat') else 0.011 if detail else 0.006, smooth_iters=8 if kit.get('coat') else 6)
    pants = shell(body, GM['pants'], cls + '_pants', 0.013, loose=0.022 if detail else 0.009, smooth_iters=9 if detail else 6)
    if detail: tailor(top, rig, LM); tailor(pants, rig, LM)
    boots, soles = make_boots(cls, body, dom, LM, M)
    for o in (top, pants): set_material(o, M['fabric'])
    if detail:
        parts += boot_details(cls, boots, rig, M)
        for sd, sx in (('l', 1), ('r', -1)):
            # cargo pockets with flaps, sleeve pockets, elbow pads, knee-pad straps, glove cuffs
            parts.append(limb_patch(pants, rig, 'thigh_' + sd, 0.4, 0.78, (sx, -0.25, 0), 0.75, f'{cls}_cargo{sd}', 0.005, 0.016, M['fabric'], 2))
            parts.append(limb_patch(pants, rig, 'thigh_' + sd, 0.38, 0.5, (sx, -0.25, 0), 0.8, f'{cls}_cargoflap{sd}', 0.022, 0.005, M['fabric'], 1))
            parts.append(limb_patch(top, rig, 'upperarm_' + sd, 0.34, 0.66, (0, -0.3, 1), 0.7, f'{cls}_armpocket{sd}', 0.004, 0.008, M['fabric'], 1))
            parts.append(limb_patch(top, rig, 'upperarm_' + sd, 0.86, 1.2, (0, 1, -0.2), 1.0, f'{cls}_elbowa{sd}', 0.005, 0.012, M['black'], 1))
            parts.append(limb_patch(top, rig, 'lowerarm_' + sd, -0.2, 0.2, (0, 1, -0.2), 1.0, f'{cls}_elbowb{sd}', 0.005, 0.012, M['black'], 1))
            parts.append(limb_ring(pants, rig, 'thigh_' + sd, 0.9, 0.95, f'{cls}_kneestrapa{sd}', 0.004, 0.003, M['strap']))
            parts.append(limb_ring(pants, rig, 'calf_' + sd, 0.1, 0.15, f'{cls}_kneestrapb{sd}', 0.004, 0.003, M['strap']))
    pants_bottom = None
    parts += [top, pants, boots, soles]
    if kit['gloves'] != 'none':
        gl = shell(body, GM['glove'], cls + '_gloves', 0.004 if kit['gloves'] == 'tactical' else 0.008, smooth_iters=1, smooth_fac=0.3)
        parts.append(set_material(gl, M['glove']))
        if detail:
            for sd in ('l', 'r'):
                parts.append(limb_ring(gl, rig, 'lowerarm_' + sd, 0.86, 0.93, f'{cls}_cuff{sd}', 0.003, 0.004, M['strap']))
                parts.append(limb_patch(gl, rig, 'hand_' + sd, 0.55, 1.05, (0, -0.2, 1), 0.9, f'{cls}_knuckle{sd}', 0.003, 0.006, M['black'], 1))
    # belt + collar
    z_belt = LM['waist']
    parts.append(band(pants, lambda p: abs(p.z - z_belt) < 0.025, cls + '_belt', 0.006, 0.006, M['webbing'], 1))
    if kit['sleeves'] == 'rolled':
        parts.append(band(top, lambda p: abs(p.x) > 0.3 and (p.z < 1.14 + 0.0), cls + '_cuffs', 0.008, 0.012, M['fabric'], 1))
    # shoulder team tape (both sleeves)
    parts.append(band(top, lambda p: any(0.14 < along(rig, b, p)[0] < 0.3 and (p.x - rig.data.bones[b].head_local.x) * (1 if b.endswith('_l') else -1) > 0 for b in ('upperarm_l', 'upperarm_r')), cls + '_teamtape', 0.003, 0.002, M['team'], 0))
    if kit['knees']:
        kz = B['calf_l'].head_local.z
        parts.append(band(pants, lambda p: abs(p.z - kz) < 0.065 and p.y < B['calf_l'].head_local.y - 0.02, cls + '_kneepads', 0.006, 0.014, M['black'], 1))
    # torso kit
    tz0, tz1, TZ = LM['tz0'], LM['tz1'], LM['torso']
    if kit['torso'] == 'plate_carrier' and detail:
        parts += plate_carrier(cls, body, top, rig, LM, lm, M)
    elif kit['torso'] == 'plate_carrier':
        front = band(top, lambda p: tz0 + 0.06 < p.z < tz1 - 0.05 and p.y < -0.02 and abs(p.x) < 0.16, cls + '_plate_f', 0.02, 0.035, M['webbing'], 4)
        back = band(top, lambda p: tz0 + 0.08 < p.z < tz1 - 0.04 and p.y > 0.02 and abs(p.x) < 0.16, cls + '_plate_b', 0.02, 0.035, M['webbing'], 4)
        cumm = band(top, lambda p: tz0 + 0.05 < p.z < tz0 + 0.21, cls + '_cummerbund', 0.014, 0.01, M['webbing'], 2)
        straps = band(top, lambda p: p.z > tz1 - 0.07 and 0.07 < abs(p.x) < 0.14, cls + '_straps', 0.012, 0.008, M['webbing'], 1)
        parts += [front, back, cumm, straps]
        fy = min(v.co.y for v in front.data.vertices)
        for i, x in enumerate((-0.085, 0.0, 0.085)):      # rifle magazine pouches
            parts.append(set_material(prim('box', f'{cls}_mag{i}', (0.07, 0.035, 0.11), (x, fy - 0.012, TZ(0.3)), bevel=0.008), M['webbing']))
        parts.append(set_material(prim('box', cls + '_radio', (0.06, 0.05, 0.13), (0.15, 0.06, TZ(0.55)), bevel=0.01), M['webbing']))
        parts.append(set_material(prim('cyl', cls + '_antenna', (0.004, 0.002, 0.3), (0.16, 0.07, TZ(0.55) + 0.2)), M['black']))
    elif kit['torso'] == 'chest_rig' and detail and base(cls) == 'medic':
        parts += chest_rig(cls, top, rig, LM, M)
    elif kit['torso'] == 'chest_rig' and detail:   # Kessar's rifleman
        parts += kessar_rig(cls, top, rig, LM, M)
    elif kit['torso'] == 'webbing' and detail:     # Kessar's engineer
        parts += kessar_webbing(cls, top, rig, LM, M, z_belt)
    elif kit['torso'] == 'utility_vest' and detail:
        parts += utility_vest(cls, top, rig, LM, M)
    elif kit['torso'] == 'chest_rig':
        rigb = band(top, lambda p: TZ(0.2) < p.z < TZ(0.58) and p.y < 0.0 and abs(p.x) < 0.17, cls + '_chestrig', 0.016, 0.02, M['webbing'], 3)
        straps = band(top, lambda p: p.z > TZ(0.5) and 0.07 < abs(p.x) < 0.13, cls + '_hstraps', 0.012, 0.006, M['webbing'], 1)
        parts += [rigb, straps]
        fy = min(v.co.y for v in rigb.data.vertices)
        for i, x in enumerate((-0.11, -0.04, 0.04, 0.11)):
            parts.append(set_material(prim('box', f'{cls}_pouch{i}', (0.06, 0.035, 0.085), (x, fy - 0.01, TZ(0.35)), bevel=0.008), M['webbing']))
    elif kit['torso'] == 'webbing':
        # belt kit: suspenders over the shoulders crossing at the back, a small chest pouch on the left strap
        susp = band(top, lambda p: p.z > z_belt + 0.02 and (0.065 < abs(p.x) < 0.105 if p.y < 0 else abs(abs(p.x) - max(0.0, (p.z - z_belt) * 0.25)) < 0.02), cls + '_suspenders', 0.008, 0.005, M['webbing'], 1)
        parts.append(susp)
        if susp:
            fy = min(v.co.y for v in susp.data.vertices if v.co.z > TZ(0.4))
            parts.append(set_material(prim('box', cls + '_chestpouch', (0.06, 0.03, 0.08), (0.085, fy - 0.01, TZ(0.62)), bevel=0.008), M['webbing']))
    elif kit['torso'] == 'utility_vest':
        vest = band(top, lambda p: tz0 < p.z < tz1 - 0.02 and not (abs(p.x) < 0.05 and p.y < 0), cls + '_vest', 0.013, 0.008, M['webbing'], 3)
        parts.append(vest)
        fy = min(v.co.y for v in vest.data.vertices)
        for i, (x, z) in enumerate(((-0.1, TZ(0.2)), (0.1, TZ(0.2)), (-0.1, TZ(0.58)), (0.11, TZ(0.6)))):
            parts.append(set_material(prim('box', f'{cls}_vpocket{i}', (0.08, 0.03, 0.09), (x, fy - 0.006, z), bevel=0.006), M['webbing']))
        parts.append(set_material(prim('cyl', cls + '_pen', (0.005, 0.005, 0.12), (-0.1, fy - 0.03, TZ(0.75))), M['metal']))
    # head kit
    hz = hb.z
    lz = lm['lips'].z
    if kit['head'] == 'helmet' and detail:
        rigid_parts, helm = combat_helmet(cls, body, dom, lm, rig, M)
        parts += rigid_parts
    elif kit['head'] == 'helmet':
        helm = dome(cls + '_helmet', body, dom, lm, 0.03, lz + 0.115, lz + 0.075, lz + 0.05, 0.012, M['helmet'])
        cx, cy, eq, rx, ry, rz = helm['dome']
        nvg = set_material(prim('box', cls + '_nvgmount', (0.045, 0.018, 0.035), (cx, cy - ry - 0.008, lz + 0.155), (0.3, 0, 0), bevel=0.006), M['black'])
        rails = [set_material(prim('box', f'{cls}_rail{s}', (0.008, 0.07, 0.016), (cx + s * (rx + 0.004), cy - 0.01, lz + 0.115), bevel=0.003), M['black']) for s in (-1, 1)]
        parts += [helm, nvg] + rails
        rigid_parts = [helm, nvg] + rails
    elif kit['head'] == 'steel_helmet':
        # an older army's rounded steel helmet: deep at the sides and back, a rolled brim all round, a cloth cover
        # with a band of netting, a chin strap
        helm = dome(cls + '_helmet', body, dom, lm, 0.03, lz + 0.1, lz + 0.055, lz + 0.03, 0.012, M['helmet'])
        cx, cy, eq, rx, ry, rz = helm['dome']
        tilt = math.atan2(0.1 - 0.03, 2 * ry)
        brim = set_material(prim('cyl', cls + '_brim', (rx + 0.008, ry + 0.01, 0.007), (cx, cy, lz + 0.064), (-tilt, 0, 0), bevel=0.003, verts=40), M['helmet'])
        netz = eq + rz * 0.42
        net = band(helm, lambda p: abs(p.z - netz) < 0.016, cls + '_helmnet', 0.004, 0.004, M['webbing'], 0)
        rigid_parts = [helm, brim] + ([net] if net else [])
        parts += rigid_parts
    elif kit['head'] == 'boonie':
        # a soft bush hat: a crown over the head and a wide brim drooping a little all round, a band round the crown
        hat = dome(cls + '_boonie', body, dom, lm, 0.016, lz + 0.115, lz + 0.1, lz + 0.085, 0.006, M['fabric'], flat_top=ht.z + 0.04)
        cx, cy, eq, rx, ry, rz = hat['dome']
        bz = lz + 0.098
        brim = set_material(prim('cyl', cls + '_hatbrim', (rx + 0.055, ry + 0.06, 0.005), (cx, cy, bz), (-0.06, 0, 0), bevel=0.002, verts=40), M['fabric'])
        hband = band(hat, lambda p: abs(p.z - (bz + 0.025)) < 0.012, cls + '_hatband', 0.003, 0.003, M['webbing'], 0)
        rigid_parts = [hat, brim] + ([hband] if hband else [])
        parts += rigid_parts
    elif kit['head'] == 'medic_helmet':
        # rounded steel helmet, low at the back, with white roundels and red crosses front and sides
        helm = dome(cls + '_helmet', body, dom, lm, 0.026, lz + 0.11, lz + 0.07, lz + 0.035, 0.01, M['helmet'])
        cx, cy, eq, rx, ry, rz = helm['dome']
        rigid_parts = [helm]
        for k, ang in enumerate((0.0, math.pi / 2, -math.pi / 2)):     # 0 front (-y), +/-90 sides
            el = 0.55
            d = Vector((math.sin(ang) * math.cos(el), -math.cos(ang) * math.cos(el), math.sin(el)))
            pos = Vector((cx + d.x * (rx + 0.001), cy + d.y * (ry + 0.001), eq + d.z * (rz + 0.001)))
            nrm = Vector((d.x / rx, d.y / ry, d.z / rz)).normalized()
            R = nrm.to_track_quat('Y', 'Z').to_matrix().to_4x4()
            disc = prim('cyl', f'{cls}_roundel{k}', (0.027, 0.027, 0.003), (0, 0, 0), (math.pi / 2, 0, 0), verts=24)
            c1 = prim('box', f'{cls}_rc{k}a', (0.034, 0.003, 0.01), (0, -0.002, 0))
            c2 = prim('box', f'{cls}_rc{k}b', (0.01, 0.003, 0.034), (0, -0.002, 0))
            for o, m in ((disc, M['white']), (c1, M['red']), (c2, M['red'])):
                o.data.transform(Matrix.Translation(pos) @ R @ Matrix.Rotation(math.pi, 4, 'Z'))
                set_material(o, m); rigid_parts.append(o)
        strap = band(body, lambda p: lz - 0.07 < p.z < lz + 0.07 and abs(p.x - cx) > rx - 0.035 and abs(p.y - cy) < 0.02, cls + '_chinstrap', 0.003, 0.003, M['leather'], 0)
        if strap: bpy.data.objects.remove(strap)
        parts += rigid_parts
    else:  # patrol cap + ear defenders, goggles on the cap
        cap = dome(cls + '_cap', body, dom, lm, 0.012, lz + 0.11, lz + 0.1, lz + 0.085, 0.006, M['fabric'], flat_top=ht.z + 0.03)
        cx, cy, eq, rx, ry, rz = cap['dome']
        cz = lz + 0.11
        visor = set_material(prim('box', cls + '_visor', (0.16, 0.075, 0.007), (cx, cy - ry - 0.025, cz + 0.004), (0.22, 0, 0), bevel=0.003), M['fabric'])
        ear_z = lz + 0.055
        ex = rx - 0.01
        cups = [set_material(prim('cyl', f'{cls}_cup{s}', (0.04, 0.038, 0.032), (cx + s * ex, cy + 0.005, ear_z), (0, math.pi / 2, 0), bevel=0.008, verts=24), M['black']) for s in (-1, 1)]
        ph = 0.42
        gog = set_material(prim('box', cls + '_goggles', (0.13, 0.016, 0.026), (cx, cy - (ry + 0.01) * math.cos(ph), eq + (rz + 0.012) * math.sin(ph)), (-ph, 0, 0), bevel=0.009), M['lens'])
        gstrap = band(cap, lambda p: abs(p.z - (eq + (rz + 0.012) * math.sin(ph))) < 0.012, cls + '_gogstrap', 0.004, 0.004, M['black'], 0)
        extra = [gstrap] if gstrap else []
        parts += [cap, visor, gog] + cups + extra
        rigid_parts = [cap, visor, gog] + cups + extra
        radio = next((o for o in parts if o and o.name == cls + '_radio'), None)
        if detail and radio is not None:   # the radio's lead up over the shoulder to the left cup
            r_ = max((radio.matrix_world @ v.co for v in radio.data.vertices), key=lambda q: q.z)
            cup = Vector((cx + ex, cy + 0.005, ear_z - 0.03))
            lead = chaikin([r_ + Vector((0, 0, 0.01)), Vector((0.12, 0.03, LM['tz1'] + 0.02)), Vector((0.1, 0.03, lz - 0.05)), cup], 2)
            parts.append(tube(cls + '_lead', lead, 0.0028, M['black']))
    for o in rigid_parts: rigid(o, rig, 'head')
    lz = lm['lips'].z
    # back / sides
    if kit['back'] == 'medpack':
        by = max(v.co.y for v in top.data.vertices if abs(v.co.z - TZ(0.5)) < 0.02) + 0.09
        pack = set_material(prim('box', cls + '_pack', (0.3, 0.16, 0.4), (0, by, TZ(0.45)), bevel=0.03), M['webbing'])
        patch = set_material(prim('box', cls + '_patch', (0.13, 0.004, 0.13), (0, by + 0.081, TZ(0.55)), bevel=0.0), M['white'])
        cross1 = set_material(prim('box', cls + '_cross1', (0.09, 0.004, 0.028), (0, by + 0.084, TZ(0.55))), M['red'])
        cross2 = set_material(prim('box', cls + '_cross2', (0.028, 0.004, 0.09), (0, by + 0.084, TZ(0.55))), M['red'])
        for o in (pack, patch, cross1, cross2): rigid(o, rig, 'spine_03')
        parts += [pack, patch, cross1, cross2]
    if kit.get('armband'):
        ab = band(top, lambda p: p.x > 0 and 0.3 < along(rig, 'upperarm_l', p)[0] < 0.45 and along(rig, 'upperarm_l', p)[1] < 0.12, cls + '_armband', 0.004, 0.003, M['white'], 1)
        if ab:
            parts.append(ab)
            bb = [v.co for v in ab.data.vertices]
            cx = max(p.x for p in bb) + 0.002; cyc = sum((p.y for p in bb)) / len(bb); czc = sum((p.z for p in bb)) / len(bb)
            for i, s in enumerate(((0.004, 0.03, 0.01), (0.004, 0.01, 0.03))):
                cr = set_material(prim('box', f'{cls}_acr{i}', s, (cx, cyc, czc)), M['red']); rigid(cr, rig, 'upperarm_l'); parts.append(cr)
    if kit['back'] == 'tools':
        bz = z_belt - 0.01
        side = [v.co for v in pants.data.vertices if abs(v.co.z - bz) < 0.02]
        rx = max(p.x for p in side); lx = min(p.x for p in side)
        parts.append(set_material(prim('box', cls + '_toolpouch', (0.05, 0.12, 0.14), (lx - 0.03, 0.0, bz - 0.06), bevel=0.01), M['tan']))
        parts.append(set_material(prim('box', cls + '_toolpouch2', (0.05, 0.1, 0.11), (rx + 0.03, 0.02, bz - 0.05), bevel=0.01), M['tan']))
        hammer_h = set_material(prim('cyl', cls + '_hammer', (0.013, 0.012, 0.3), (lx - 0.06, -0.03, bz - 0.1)), M['tan'])
        hammer_k = set_material(prim('box', cls + '_hammerhead', (0.03, 0.11, 0.03), (lx - 0.06, -0.03, bz + 0.05), bevel=0.004), M['metal'])
        by = max(v.co.y for v in top.data.vertices if abs(v.co.z - TZ(0.5)) < 0.02) + 0.03
        wrench = set_material(prim('box', cls + '_wrench', (0.03, 0.012, 0.36), (0.07, by, TZ(0.5)), (0, 0.5, 0), bevel=0.006), M['metal'])
        parts += [hammer_h, hammer_k, wrench]
        rigid(wrench, rig, 'spine_03')
    lz = lm['lips'].z
    if kit.get('coat'):
        parts.append(coat_skirt(cls, body, dom, LM, rig, M['fabric']))
    if kit.get('scarf'):
        sc_ = (shemagh if detail else scarf)(cls, body, dom, lm, rig, M['scarf']); parts.append(sc_)
        print('SCARF', [round(min((sc_.matrix_world @ Vector(b))[i] for b in sc_.bound_box), 3) for i in range(3)], [round(max((sc_.matrix_world @ Vector(b))[i] for b in sc_.bound_box), 3) for i in range(3)], lz)
    c, pts = ring_at(pants, z_belt)
    n_p = kit.get('pouches', 0)
    angs = {6: (-0.75, -0.45, -0.15, 0.15, 0.45, 0.75), 4: (-0.55, -0.22, 0.22, 0.55), 3: (-0.9, 0.5, 0.85), 2: (-0.6, 0.6)}.get(n_p, ())
    if detail:
        angs = ()
        belt_bvh = bvh_of(pants)
        def hip(ang, size, mat, name, drop=0.03, bevel=0.012):
            pp, nn = place_on_ring(c, pts, ang, 0.006)
            ob = box(f'{cls}_{name}', size, mat, bevel)
            T_ = Matrix.Translation(pp + nn * (size[1] * 0.5) + Vector((0, 0, -drop))) @ Matrix.Rotation(math.atan2(nn.x, -nn.y), 4, 'Z')
            ob.data.transform(T_); ob['frame'] = [x for row in (T_ @ frame_of(ob)) for x in row]
            parts.append(ob); return pp, nn
        parts.append(set_material(prim('box', cls + '_buckle', (0.05, 0.012, 0.042), tuple(place_on_ring(c, pts, 0.0, 0.008)[0]), bevel=0.004), M['black']))
        for ang, size, mat, name, drop, bev in BELT_KIT.get(cls, BELT_KIT[base(cls)]): hip(ang, size, M[mat], name, drop, bev)
        if base(cls) == 'medic':   # the aid pouch's red cross on a white square
            ob = next(o for o in parts if o and o.name == cls + '_ifak'); F_ = frame_of(ob); sy_ = ob['size'][1] / 2
            for nm, sz_, m_, y_ in (('ifakw', (0.045, 0.003, 0.045), 'white', -sy_ - 0.0015), ('ifakc1', (0.03, 0.003, 0.009), 'red', -sy_ - 0.0035), ('ifakc2', (0.009, 0.003, 0.03), 'red', -sy_ - 0.0035)):
                o_ = box(f'{cls}_{nm}', sz_, M[m_], 0.0006, (0, y_, 0.012)); o_.data.transform(F_); parts.append(o_)
        # drop-leg holster on the right thigh (not the engineer's: his tool pouch hangs there)
        tb = rig.data.bones['thigh_r']; ta, td = tb.head_local, tb.tail_local - tb.head_local
        hpos = ta + td * 0.36
        hit = belt_bvh.ray_cast(Vector((hpos.x - 0.4, hpos.y - 0.01, hpos.z)), Vector((1, 0, 0)))
        if hit[0] is not None and base(cls) != 'engineer':
            hp_, hn = hit[0], Vector((-1, 0, 0))
            hol = []
            hol.append(place(box(cls + '_holplate', (0.11, 0.008, 0.15), M['black'], 0.006), hp_ + hn * 0.006, hn))
            hol.append(place(box(cls + '_holster', (0.05, 0.036, 0.15), M['black'], 0.008, (0.0, -0.022, -0.01), (0.0, 0.0, 0.0)), hp_ + hn * 0.008, hn, 0.18))
            hol.append(place(box(cls + '_pistolgrip', (0.034, 0.028, 0.085), M['pistol'], 0.007, (0.012, -0.022, 0.1), (0, 0.3, 0)), hp_ + hn * 0.008, hn, 0.18))
            hol.append(place(box(cls + '_pistolslide', (0.06, 0.026, 0.03), M['pistol'], 0.004, (-0.004, -0.022, 0.072)), hp_ + hn * 0.008, hn, 0.18))
            hip_p, hip_n = place_on_ring(c, pts, -1.5, 0.004)
            hol.append(ribbon(cls + '_holdrop', resample([hip_p + Vector((0, 0, -0.01)), hp_ + hn * 0.008 + Vector((0, 0, 0.07))], 4), [hn] * 5, 0.035, 0.004, M['strap']))
            for o in hol: rigid2(o, rig, {'thigh_r': 1.0})
            parts += hol
            parts.append(limb_ring(pants, rig, 'thigh_r', 0.26, 0.31, cls + '_holstrap1', 0.005, 0.003, M['strap']))
            parts.append(limb_ring(pants, rig, 'thigh_r', 0.42, 0.47, cls + '_holstrap2', 0.005, 0.003, M['strap']))
    for i, ang in enumerate(angs):
        pp, nn = place_on_ring(c, pts, ang, 0.008)
        parts += pouch(f'{cls}_bp{i}', pp + Vector((0, 0, -0.02)), nn, (0.075, 0.042, 0.085), M['leather'], M['leather_dk'], M['brass'])
    if kit.get('hipbag'):
        pp, nn = place_on_ring(c, pts, -1.75, 0.02)
        bag = set_material(prim('box', cls + '_hipbag', (0.2, 0.09, 0.17), (0, 0, 0), bevel=0.02), M['webbing'] if base(cls) == 'medic' else M['tan'])
        T_ = Matrix.Translation(pp + nn * 0.045 + Vector((0, 0, -0.1))) @ Matrix.Rotation(math.atan2(nn.x, -nn.y), 4, 'Z')
        bag.data.transform(T_); bag['frame'] = [x for row in (T_ @ frame_of(bag)) for x in row]
        parts.append(bag)
        shoulder = Vector((0.12, 0, LM['tz1'] - 0.01)); hip = Vector((pp.x * 0.9, 0, z_belt - 0.04))
        st = strap_across(top, cls + '_crossstrap', shoulder, hip, 0.04, 0.05 if kit['torso'] != 'utility_vest' else 0.03, 0.006, M['leather'] if base(cls) == 'engineer' else M['webbing'])
        if st: parts.append(st)
    crown = next((o for o in parts if o and 'dome' in o and o.name.endswith(('_helmet', '_cap', '_boonie'))), None)
    if detail: kit_detail(cls, rig, LM, M, top, pants, boots, crown, parts, z_belt)
    for o in parts:
        if o is None or o.get('weighted'): continue
        if o.parent == rig and any(m.type == 'ARMATURE' for m in o.modifiers) and len(o.vertex_groups) == 1: continue
        transfer_weights(o, body, rig)
    return [p for p in parts if p is not None]

def kit_detail(cls, rig, LM, M, top, pants, boots, helm, parts, z_belt):
    """the detailed classes' baked detail (HIGH): the uniform's seams, the pockets' topstitching, the pouches' binding,
    flaps, tabs and zips, the belt's edges, the boots' welts and caps, the helmet cover's seams"""
    named = {o.name: o for o in parts if o is not None}
    pb, tb = bvh_of(pants), bvh_of(top)
    for sd, sx in (('l', 1), ('r', -1)):
        seam_on(f'{cls}_outseam{sd}', pb, rig, ['thigh_' + sd, 'calf_' + sd], 0.05, 1.75, (sx, 0, 0), M['fabric'])
        seam_on(f'{cls}_inseam{sd}', pb, rig, ['thigh_' + sd, 'calf_' + sd], 0.3, 1.75, (-sx, 0, 0), M['fabric'])
        seam_on(f'{cls}_sleeve{sd}', tb, rig, ['upperarm_' + sd, 'lowerarm_' + sd], 0.12, 1.82, (0, 0.3, -1), M['fabric'])
        P, Nn = surface_path(tb, [Vector((sx * (0.075 + 0.13 * k / 10), 0.0, LM['tz1'] - 0.25)) for k in range(11)], [(0, 0, 1)] * 11, 0.6)
        if len(P) > 4: cord(f'{cls}_shoulder{sd}', P, 0.0024, 0.0013, Nn, M['fabric'])
        patch_outline(f'{cls}_cargost{sd}', named.get(f'{cls}_cargo{sd}'), rig, 'thigh_' + sd, 0.4, 0.78, (sx, -0.25, 0), 0.75, M['fabric'])
        patch_outline(f'{cls}_flapst{sd}', named.get(f'{cls}_cargoflap{sd}'), rig, 'thigh_' + sd, 0.38, 0.5, (sx, -0.25, 0), 0.8, M['fabric'], 0.015, 0.06)
        patch_outline(f'{cls}_armpst{sd}', named.get(f'{cls}_armpocket{sd}'), rig, 'upperarm_' + sd, 0.34, 0.66, (0, -0.3, 1), 0.7, M['fabric'])
    # the pouches and panels: mag pouches open at the top, the admin pouch and hydration carrier zipped, the rest lidded
    W, K = M['webbing'], M['black']
    for name, o in named.items():
        tail = name[len(cls) + 1:]
        if tail.startswith('magp'): box_detail(o, W)
        elif tail == 'admin': box_detail(o, W, zip_=K, top_bind=False)
        elif tail == 'hydro': box_detail(o, W, zip_=K)
        elif tail in ('sidepouch', 'utilL', 'utilR', 'dump', 'buttpack'): box_detail(o, W, flap=0.3, tab=K)
        elif tail == 'canteen': box_detail(o, M['tan'], flap=0.25, tab=K)
        elif tail.startswith(('pouch', 'vpocket')): box_detail(o, W, flap=0.3, tab=K)
        elif tail in ('radiopouch', 'hipbag'): box_detail(o, o.data.materials[0], flap=0.28, tab=K)
        elif tail in ('medpouch', 'ifak'): box_detail(o, W, flap=0.22)    # (no tab: it would bake through onto the cross's patch over it)
        elif tail == 'pack': box_detail(o, W, zip_=K)
        elif tail == 'shears': box_detail(o, K)
        elif tail.startswith('toolpouch'): box_detail(o, M['tan'])
        elif tail.startswith('kmag'): box_detail(o, W, flap=0.32)       # (its toggle drawn: no tab)
        elif tail.startswith(('gren', 'chestpouch')): box_detail(o, W, flap=0.35, tab=K)
        elif tail in ('ammoL', 'ammoR'): box_detail(o, M['tan'], flap=0.3, tab=K)
        elif tail == 'etool': box_detail(o, W, flap=0.22, tab=K)
    vest = named.get(cls + '_vest')
    if vest is not None:   # the vest's front edges zipped (open, so a zip each side)
        vb = bvh_of(vest)
        for s_ in (-1, 1):
            P, Nn = surface_path(vb, [Vector((s_ * 0.065, 0.0, LM['tz0'] + 0.03 + (LM['tz1'] - 0.08 - LM['tz0']) * k / 16)) for k in range(17)], [(0, -1, 0)] * 17, 0.5)
            if len(P) > 4: cord(f'{cls}_vzip{s_}', P, 0.0024, 0.0012, Nn, K)
    # the belt: its edges stitched down
    belt = named.get(cls + '_belt')
    if belt is not None:
        bb = bvh_of(belt); c, _ = ring_at(pants, z_belt)
        for k, dz in enumerate((-0.017, 0.017)):
            P, Nn = ring_path(bb, c, z_belt + dz, 72)
            if len(P) > 8: cord(f'{cls}_beltst{k}', P, 0.0016, 0.0009, Nn, W)
    boot_seams(cls, boots, rig, M)
    helmet_seams(cls, helm, M)
    if helm is not None and helm.name.endswith('_helmet') and CLASSES[cls]['kit']['head'] in ('helmet', 'steel_helmet'): helmet_net(cls, helm, M)
    brim = named.get(cls + '_hatbrim')
    if helm is not None and brim is not None:   # a boonie's brim stitched round in rings
        cx, cy, eq, rx, ry, rz = helm["dome"]
        bb = bvh_of(brim); zs = [v.co.z for v in brim.data.vertices]; zm = (min(zs) + max(zs)) / 2
        for k, r in enumerate((0.01, 0.022, 0.034)):
            pts = [Vector((cx + math.sin(a) * (rx + 0.055 - r), cy - math.cos(a) * (ry + 0.06 - r), 0.0)) for a in [2 * math.pi * i / 56 for i in range(56)]]
            pts = [p + Vector((0, 0, zm + 0.01 - 0.06 * (p.y - cy))) for p in pts]
            P, Nn = snap(bb, pts, 0.0, 0.03)
            if len(P) > 8: cord(f'{cls}_brimst{k}', P + P[:1], 0.0018, 0.001, Nn + Nn[:1], brim.data.materials[0])
    soles = named.get(cls + '_soles')
    if soles is not None: sole_tread(cls, soles, rig)
    gloves = named.get(cls + '_gloves')
    if gloves is not None: glove_seams(cls, gloves, rig, M, CLASSES[cls]['kit']['gloves'])
    print('HIGH', cls, len(HIGH), 'detail objects')

def hide_covered_body(body, region):
    """delete skin faces fully under the uniform (keeps one ring under every hem so no gaps open up when bending)"""
    bm = bmesh.new(); bm.from_mesh(body.data); bm.verts.ensure_lookup_table()
    cov = [region[i] is not None for i in range(len(bm.verts))]
    keep = set()
    for v in bm.verts:
        if cov[v.index] and any(not cov[e.other_vert(v).index] for e in v.link_edges):
            keep.add(v.index)
            for e in v.link_edges: keep.add(e.other_vert(v).index)
    kill = [f for f in bm.faces if all(cov[v.index] and v.index not in keep for v in f.verts)]
    bmesh.ops.delete(bm, geom=kill, context='FACES')
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    bm.to_mesh(body.data); bm.free()

# ---------------------------------------------------------------- previews
def look_at(ob, target):
    ob.rotation_euler = (Vector(target) - ob.location).to_track_quat('-Z', 'Y').to_euler()

def setup_render(samples=48):
    sc = SCENE
    sc.render.engine = 'CYCLES'
    sc.cycles.samples = samples
    sc.cycles.use_denoising = True
    try:
        prefs = bpy.context.preferences.addons['cycles'].preferences
        prefs.compute_device_type = 'METAL'; prefs.get_devices()
        for d in prefs.devices: d.use = True
        sc.cycles.device = 'GPU'
    except Exception as e:
        print('GPU unavailable', e)

def preview(cls, objs, path, suffix='', shots=None):
    os.makedirs(path, exist_ok=True)
    sc = SCENE
    setup_render(48)
    sc.render.image_settings.file_format = 'PNG'; sc.render.image_settings.color_mode = 'RGB'
    try: sc.view_settings.view_transform = 'AgX'
    except Exception: pass
    sc.render.resolution_x, sc.render.resolution_y = 800, 800
    if not sc.world: sc.world = bpy.data.worlds.new('w')
    sc.world.use_nodes = True
    bg = sc.world.node_tree.nodes['Background']; bg.inputs[0].default_value = (0.42, 0.45, 0.5, 1); bg.inputs[1].default_value = 0.5
    for o in [o for o in bpy.data.objects if o.type in ('CAMERA', 'LIGHT')]: bpy.data.objects.remove(o)
    def light(name, e, size, loc, tgt):
        l = bpy.data.objects.new(name, bpy.data.lights.new(name, 'AREA')); l.data.energy = e; l.data.size = size
        l.location = loc; look_at(l, tgt); link(l)
    light('key', 150, 1.5, (-1.3, -1.7, 2.3), (0, 0, 1.4)); light('rim', 110, 1.0, (1.5, 1.3, 2.0), (0, 0, 1.4)); light('fill', 30, 2.0, (1.6, -1.6, 0.8), (0, 0, 1.0))
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); link(cam); sc.camera = cam
    top = max((o.matrix_world @ Vector(b)).z for o in objs if o.type == 'MESH' and 'body' in o.name for b in o.bound_box)
    fz = top - 0.125
    custom = shots is not None
    shots = shots or [('face', (0.0, -0.62, fz + 0.01), (0, -0.05, fz), 70), ('face34', (-0.4, -0.5, fz + 0.02), (0, -0.05, fz), 70), ('profile', (-0.66, -0.06, fz), (0, -0.06, fz), 70),
             ('bust', (0.35, -1.25, 1.5), (0, 0, 1.38), 50), ('body', (0.9, -2.6, 1.1), (0, 0, 0.9), 40), ('back', (-1.1, 2.5, 1.2), (0, 0, 0.92), 40), ('side', (-2.7, -0.4, 1.1), (0, 0, 0.9), 40),
             ('chest', (0.3, -0.95, 1.3), (0, 0, 1.22), 55), ('legs', (0.45, -1.3, 0.62), (0, 0, 0.55), 50), ('boots', (0.35, -0.85, 0.25), (0, 0, 0.1), 50)]   # (kit close-ups: --shots chest,legs,boots)
    only = argv[argv.index('--shots') + 1].split(',') if '--shots' in argv and not custom else None
    for name, pos, tgt, lens in shots:
        if only and name not in only: continue
        cam.location = pos; look_at(cam, tgt); cam.data.lens = lens
        sc.render.resolution_x, sc.render.resolution_y = (1000, 1000) if name.startswith(('face', 'profile')) else (900, 900)
        sc.render.filepath = os.path.join(path, f'{cls}{suffix}_{name}.png')
        bpy.ops.render.render(write_still=True)
    rig = next((o for o in bpy.data.objects if o.type == 'ARMATURE'), None)
    sc.cycles.samples = 12 if custom else 48
    if '--facetest' in argv and rig and not custom:      # check the face bones: jaw dropped, lids half shut, eyes right, brows down
        def rot(bone, axis, deg):
            pb = rig.pose.bones[bone]; pb.rotation_mode = 'QUATERNION'
            R = rig.data.bones[bone].matrix_local.to_quaternion()
            pb.rotation_quaternion = R.inverted() @ Quaternion(axis, math.radians(deg)) @ R
        def move(bone, d):
            rig.pose.bones[bone].location = rig.data.bones[bone].matrix_local.to_quaternion().inverted() @ Vector(d)
        rot('jaw', (1, 0, 0), 14)
        for s_ in 'lr':
            rot('lid_up_' + s_, (1, 0, 0), 16); rot('eye_' + s_, (0, 0, 1), 18); move('brow_' + s_, (0, 0, -0.004)); move('mouth_' + s_, (0, 0, 0.004))
        move('lip_up', (0, 0, 0.003))
        bpy.context.view_layer.update()
        for name, pos, tgt, lens in shots[:2]:
            cam.location = pos; look_at(cam, tgt); cam.data.lens = lens
            sc.render.resolution_x, sc.render.resolution_y = 1000, 1000
            sc.render.filepath = os.path.join(path, f'{cls}{suffix}_{name}_pose.png')
            bpy.ops.render.render(write_still=True)
        for pb in rig.pose.bones: pb.location = (0, 0, 0); pb.rotation_quaternion = (1, 0, 0, 0)

# ---------------------------------------------------------------- main
STAGES = argv[argv.index('--stage') + 1].split(',') if '--stage' in argv else ['build', 'export']
TARGET_H = {'rifleman': 1.8, 'medic': 1.72, 'engineer': 1.78}       # top of the head, metres
# (the budgets are for what shows: cull_hidden takes the unseen ~30-40% out first. Before it, the full levels held
# ~22-33k triangles that showed of 36k / 46k, the middle ~5.7-7.4k of 9k / 10k: these keep at least that much)
LOD_TRIS = (26000, 6800, 2400)
LOD_TRIS_DETAIL = (36000, 8000, 2600)      # classes built with 'detail': denser kit, face kept nearly intact up close

def build_class(cls):
    clear_scene(); HIGH.clear()
    body, rig, cards = build_human(cls)
    dom = bone_dominance(body, rig)
    LM = landmarks(rig); LMZ.update({k: v for k, v in LM.items() if not callable(v)})
    paint_skin_masks(body, rig, dom)
    region = body_region(cls, dom, [v.co for v in body.data.vertices])
    kit = build_kit(cls, body, rig, region, dom)
    hide_covered_body(body, region)
    face_region_uv(body, rig)
    return body, rig, cards, kit

# ---------------------------------------------------------------- 4a. join, atlas UVs
def ensure_atlas_uv(ob):
    me = ob.data
    has = ob.get('keep_uv') and 'UVMap' in me.uv_layers   # MakeHuman parts keep their layout; everything built here is re-projected
    at = me.uv_layers.new(name='atlas')
    if has:
        src = me.uv_layers['faceuv' if 'faceuv' in me.uv_layers else 'UVMap'].data
        for i, d in enumerate(at.data): d.uv = src[i].uv
    else:
        if 'UVMap' not in me.uv_layers: me.uv_layers.new(name='UVMap')
        me.uv_layers.active = at
        select_only(ob); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
        bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.01)
        bpy.ops.object.mode_set(mode='OBJECT')

def join_character(cls, objs, rig):
    keep = []
    for o in objs:
        if o is None or o.type != 'MESH' or len(o.data.polygons) == 0: continue
        for m in list(o.modifiers):
            if m.type != 'ARMATURE': o.modifiers.remove(m)
        if not any(m.type == 'ARMATURE' for m in o.modifiers):
            a = o.modifiers.new('Armature', 'ARMATURE'); a.object = rig
        for m in o.modifiers:
            if m.type == 'ARMATURE': m.object = rig
        if 'UVMap' in o.data.uv_layers and o.data.uv_layers[0].name != 'UVMap': pass
        for ul in [u.name for u in o.data.uv_layers if u.name not in ('UVMap', 'faceuv')]: o.data.uv_layers.remove(o.data.uv_layers[ul])
        if len(o.data.uv_layers) == 1 and o.data.uv_layers[0].name != 'UVMap': o.data.uv_layers[0].name = 'UVMap'
        ensure_atlas_uv(o)
        for an in ('masks', 'zones', 'folds'):
            if an not in o.data.color_attributes: o.data.color_attributes.new(an, 'FLOAT_COLOR', 'POINT')
        keep.append(o)
    select_only(*keep)
    bpy.context.view_layer.objects.active = keep[0]
    bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    ob.name = cls + '_LOD0'
    ob.data.uv_layers.active = ob.data.uv_layers['atlas']
    return ob

def fix_degenerate_uvs(ob):
    """faces whose atlas UVs have (almost) no area - solidify rims, hems, collapsed copies - would be blown up to
    huge islands by average_islands_scale and wreck the packing: give them a fresh projection"""
    me = ob.data
    bm = bmesh.new(); bm.from_mesh(me)
    uvl = bm.loops.layers.uv['atlas']
    bad = 0
    for f in bm.faces:
        uv = [l[uvl].uv for l in f.loops]
        a = 0.0
        for i in range(1, len(uv) - 1):
            a += abs((uv[i].x - uv[0].x) * (uv[i + 1].y - uv[0].y) - (uv[i + 1].x - uv[0].x) * (uv[i].y - uv[0].y)) * 0.5
        sel = f.calc_area() > 1e-8 and a < 1e-9 * max(1e-6, f.calc_area()) * 1e4
        f.select = sel; bad += sel
    bm.to_mesh(me); bm.free()
    if bad:
        select_only(ob); bpy.ops.object.mode_set(mode='EDIT')
        me.uv_layers.active = me.uv_layers['atlas']
        bpy.ops.mesh.select_mode(type='FACE')
        bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.01)
        bpy.ops.object.mode_set(mode='OBJECT')
    print('UVFIX', ob.name, bad)

# ---------------------------------------------------------------- 4b. what no camera sees
# A soldier is drawn two-sided, and ~30-40% of the joined character was never seen: the shirt under the vest and
# pouches, trousers under pads and belt, feet in the boots, straps' backs on the body. Each triangle is tried from
# both sides (tools/model-lab/hidden.js: rays from points on it, does any get out?) in the bind pose and then in
# CULL_POSES - the gaits at full stride, crouched, prone, crawling, the deaths, seated, driving, the moves, and the
# arms bent and raised as the game's arm IK has them - and only what stays hidden in every one goes. The face's
# insides (teeth, tongue: the jaw opens), the eyes and the alpha cards (hair, brows, lashes) are never taken, and the
# cards don't block (they're seen through). Done before the atlas is packed and the levels decimated: the texels and
# the middle level's triangles go to what shows.
CULL_ARMS = {'bent': {'upperarm_l': (-40, 22, -18), 'lowerarm_l': (0, 0, -115), 'upperarm_r': (-40, -22, 18), 'lowerarm_r': (0, 0, 115)},
             'raised': {'upperarm_l': (-70, -50, 0), 'lowerarm_l': (0, 0, -60), 'upperarm_r': (-70, 50, 0), 'lowerarm_r': (0, 0, 60)}}
# (in the order that rules out most first, as measured: each pose then has fewer candidates to try)
CULL_POSES = [('idle', 0.0), ('sprint', 0.3), ('prone', 0.0), ('death_fwd', 1.0), ('walk', 0.25), ('crouch', 0.0), ('bent', 0.0),
              ('drive', 0.0), ('sit', 0.0), ('death_side', 1.0), ('death_prone', 1.0), ('raised', 0.0), ('sprint', 0.8), ('aim', 0.0),
              ('death_blast', 1.0), ('crouch_walk', 0.3), ('crawl', 0.3), ('slide', 0.5), ('vault', 0.45), ('jump', 0.4), ('mantle', 0.6),
              ('strafe_l', 0.0), ('strafe_l_run', 0.15), ('strafe_r_run', 0.15), ('crouch_strafe_l', 0.2)]   # (the legs spread and crossed: the inner thighs in view)
HIDDEN_JS = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'model-lab', 'hidden.js')
# What the build keeps between runs (gitignored): each class's hidden-triangle answer (cull_hidden: three quarters of a
# full build, and the same answer whenever the joined soldier and its poses are the same) and its finished full-detail
# mesh (<class>.blend: --stage lods remakes the detail levels from it in minutes). --no-cache: neither read nor written
CACHE = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'cache', 'chars')

def cull_answer(name_, poses, idx, flags, tmp, hidden):
    """the poses cast in turn (tools/model-lab/hidden.js --raw), each testing the triangles still hidden"""
    import subprocess
    hidden = hidden.copy(); n = len(flags)
    for name, u, co in poses:
        test = bytes(int(h) | (f & 2) for h, f in zip(hidden, flags))
        with open(os.path.join(tmp, 'in.bin'), 'wb') as f:
            # the bind pose gets the full test (dense: hairline slits along seams, which no pose changes); the others the
            # quick one - they're for gaps opening at bends, wide enough for it, and the dense pass on every still-hidden
            # triangle in every pose was ~30 of the build's ~36 minutes
            # (and 64 directions, not 192: a still-hidden triangle never gets out early, so it costs every ray in every pose -
            # the quick test alone still took ~35 s a pose, ~30 of the build's 37 minutes; gaps at bends are wide)
            f.write(struct.pack('<3I2f', len(co) // 3, n, 1 | (0 if name is None else 2), 192.0 if name is None else 64.0, 0.004)); f.write(co.tobytes()); f.write(idx.tobytes()); f.write(test)
        t0 = time.time()
        subprocess.run(['node', HIDDEN_JS, '--raw', os.path.join(tmp, 'in.bin'), os.path.join(tmp, 'out.bin')], check=True)
        res = np.frombuffer(open(os.path.join(tmp, 'out.bin'), 'rb').read(), dtype=np.uint8)
        hidden &= (res > 0).astype(np.uint8)
        print('CULL', name_, name or 'bind', u, 'still hidden', int(hidden.sum()), 'of', n, f'({time.time() - t0:.1f} s)', flush=True)
    return hidden

def cull_hidden(ob, rig):
    import subprocess, tempfile
    me = ob.data; me.calc_loop_triangles()
    tris = list(me.loop_triangles)
    mats = me.materials
    def never(m): return m is None or m.get('mid') in (MID['eye'], MID['hair']) or any(k in m.name for k in ('teeth', 'tongue', 'lash', 'brow', 'hair', 'eye'))
    def card(m): return m is not None and (m.get('mid') == MID['hair'] or any(k in m.name for k in ('lash', 'brow', 'hair')))
    flags = bytes((0 if never(mats[t.material_index]) else 1) | (0 if card(mats[t.material_index]) else 2) for t in tris)
    idx = np.array([v for t in tris for v in t.vertices], dtype=np.uint32)
    hidden = np.array([f & 1 for f in flags], dtype=np.uint8)   # still a candidate: hidden in every pose so far
    clips = build_clips()
    for pb in rig.pose.bones: pb.rotation_mode = 'QUATERNION'
    tmp = tempfile.mkdtemp()
    # every pose's vertices first (quick), and a hash of everything the answer depends on: the triangles, what may be
    # taken, the soldier in each pose (to a hundredth of a millimetre) and the tester itself. The same hash, the same
    # answer: read back instead of cast again (~7 of a class's ~9 minutes)
    import hashlib
    poses = []
    for name, u in [(None, 0.0)] + CULL_POSES:
        pose = {} if name is None else CULL_ARMS[name] if name in CULL_ARMS else clips[name][3](u)
        basis = pose_to_basis(rig, pose)
        for pb in rig.pose.bones:
            loc, q = basis.get(pb.name, (Vector(), Quaternion())); pb.location = loc; pb.rotation_quaternion = q
        bpy.context.view_layer.update()
        dg = bpy.context.evaluated_depsgraph_get(); ev = ob.evaluated_get(dg); em = ev.to_mesh()
        co = np.empty(len(em.vertices) * 3, dtype=np.float32); em.vertices.foreach_get('co', co); ev.to_mesh_clear()
        poses.append((name, u, co))
    hh = hashlib.sha256(); hh.update(idx.tobytes()); hh.update(flags); hh.update(open(HIDDEN_JS, 'rb').read()); hh.update(b'v1 192 64 0.004')
    for _, _, co in poses: hh.update(np.round(co * 1e5).astype(np.int32).tobytes())
    cache = os.path.join(CACHE, f'{ob.name}-{hh.hexdigest()[:24]}.hidden')
    cached = None
    if '--no-cache' not in argv and os.path.exists(cache):
        cached = np.frombuffer(open(cache, 'rb').read(), dtype=np.uint8)
        if len(cached) != len(tris): cached = None
    if cached is not None:
        hidden = cached.copy(); poses = []
        print('CULL', ob.name, 'as kept from an earlier build:', int(hidden.sum()), 'of', len(tris), 'hidden', flush=True)
    hidden = cull_answer(ob.name, poses, idx, flags, tmp, hidden)
    if cached is None and '--no-cache' not in argv:
        os.makedirs(CACHE, exist_ok=True)
        with open(cache, 'wb') as f: f.write(hidden.astype(np.uint8).tobytes())
    for pb in rig.pose.bones: pb.location = (0, 0, 0); pb.rotation_quaternion = (1, 0, 0, 0)
    bpy.context.view_layer.update()
    # a polygon goes when all its triangles are hidden
    keep = set(t.polygon_index for t, h in zip(tris, hidden) if not h)
    bm = bmesh.new(); bm.from_mesh(me); bm.faces.ensure_lookup_table()
    gone = [f for f in bm.faces if f.index not in keep]
    bmesh.ops.delete(bm, geom=gone, context='FACES')
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    bm.to_mesh(me); bm.free()
    print('CULLED', ob.name, len(gone), 'faces;', len(me.polygons), 'left', flush=True)

FACE_BOOST = 7.0

def pack_atlas(ob):
    me = ob.data
    fix_degenerate_uvs(ob)
    bm = bmesh.new(); bm.from_mesh(me)
    uvl = bm.loops.layers.uv['atlas']
    mats = me.materials
    # 1. texel density proportional to surface area, then favour what the camera looks at (face, hands, gear)
    select_only(ob); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    me.uv_layers.active = me.uv_layers['atlas']
    bpy.ops.uv.select_all(action='SELECT')
    bpy.ops.uv.average_islands_scale()
    bpy.ops.object.mode_set(mode='OBJECT')
    bm = bmesh.new(); bm.from_mesh(me); uvl = bm.loops.layers.uv['atlas']
    face_z = max(v.co.z for v in bm.verts) - 0.3
    fr = bm.faces.layers.int.get('facereg')
    def boost(f):
        m = mats[f.material_index]; mid = m.get('mid', 1) if m else 1
        if mid == MID['skin']: return FACE_BOOST if (fr and f[fr]) else 1.9 if f.calc_center_median().z > face_z else 1.2
        if mid == MID['eye']: return FACE_BOOST * 0.6
        if mid == MID['hair']: return FACE_BOOST if 'brow' in m.name or 'lash' in m.name else 1.3
        if 'teeth' in m.name or 'tongue' in m.name: return 1.6
        return 1.0
    groups = {}
    for f in bm.faces: groups.setdefault(boost(f), []).append(f)
    for k, faces in groups.items():
        if k == 1.0: continue
        for f in faces:
            for l in f.loops: l[uvl].uv *= k
    bm.to_mesh(me); bm.free()
    select_only(ob); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.select_all(action='SELECT')
    # a gap of a fixed share of the atlas (3 px at 2048): the margin scaled by each island's size had left wide gaps
    # round the big ones - 41% of the atlas used, 52% now, every texel ~12% finer (the rifleman's kit 2.12 -> 1.87 mm)
    bpy.ops.uv.pack_islands(rotate=True, margin=0.0015, margin_method='FRACTION', shape_method='CONCAVE')
    bpy.ops.object.mode_set(mode='OBJECT')
    fra = me.attributes.get('facereg')
    us = [(l.uv.x, l.uv.y) for p_ in me.polygons if fra and fra.data[p_.index].value for l in (me.uv_layers['atlas'].data[i] for i in p_.loop_indices)]
    if us: print('ATLAS face spans %d x %d px of %d' % ((max(u for u, _ in us) - min(u for u, _ in us)) * TEX, (max(v for _, v in us) - min(v for _, v in us)) * TEX, TEX))

# ---------------------------------------------------------------- 4b. bake
def bake_images(cls, ob, outdir, size=None, stem=None, high=None, detail=()):
    """(size, stem: the first-person arms' own maps, <cls>_fp_albedo.webp at FP_TEX; high: a detailed version to bake
    from onto ob - its colour, occlusion, normals, roughness and coverage - selected to active; detail: HIGH's objects,
    baked over the texels they lie on and nowhere else)"""
    TEX = size or globals()['TEX']; stem = stem or cls
    detail = [o for o in detail if o and o.type == 'MESH' and o.data.polygons]
    for o in detail: o.hide_render = True   # (out of the character's own passes: its occlusion rays would strike them)
    setup_render(1)
    sc = SCENE
    sc.cycles.samples = 4 if QUICK else 16
    sc.render.bake.margin = 6
    if not sc.world: sc.world = bpy.data.worlds.new('w')
    sc.world.light_settings.distance = 0.045          # contact shadows, not a strap darkening half a cheek
    sc.render.bake.use_selected_to_active = high is not None
    if high is not None: sc.render.bake.cage_extrusion = 0.004; sc.render.bake.max_ray_distance = 0.012   # (rays from 4 mm out, as far in: the smoothed hands sit a few mm off the low ones)
    def sel():   # the low one active, the high selected too
        if high is not None: select_only(ob, high)
        else: select_only(ob)
    def new_img(name, alpha=True, noncolor=False):
        im = bpy.data.images.new(name, TEX, TEX, alpha=alpha, float_buffer=False)
        if noncolor: im.colorspace_settings.name = 'Non-Color'
        return im
    mats = [m for m in ob.data.materials if m]
    for m in mats:
        tn = m.node_tree.nodes.get('teamtint')
        if tn: tn.inputs[0].default_value = 0.0
    def target(img):
        for m in mats:
            nt = m.node_tree
            n = nt.nodes.get('bake_target') or nt.nodes.new('ShaderNodeTexImage')
            n.name = 'bake_target'; n.image = img
            for x in nt.nodes: x.select = False
            n.select = True; nt.nodes.active = n
    sel()
    # albedo
    alb = new_img(stem + '_albedo'); target(alb)
    bpy.ops.object.bake(type='DIFFUSE', pass_filter={'COLOR'}, uv_layer='atlas')
    # ambient occlusion (self-shadowing under straps, in folds, armpits). Baking the first-person arms (high given), from
    # them alone: their occlusion rays had struck the soldier's own body and kit they were cut from, lying on them in
    # the scene, and the high version a millimetre over or under them - black blotches all over the hands
    hidden = []
    if high is not None:
        hidden = [o for o in sc.objects if o is not ob and o.type == 'MESH' and not o.hide_render]
        for o in hidden: o.hide_render = True
        sc.render.bake.use_selected_to_active = False; select_only(ob)
    ao = new_img(stem + '_ao', alpha=False); target(ao)
    sc.cycles.samples = 16 if QUICK else 64
    bpy.ops.object.bake(type='AO', uv_layer='atlas')
    # the skin's occlusion from the skin alone (a copy with only its faces): on the face the kit's share is cut back
    # below to a quarter, so a chin strap or headset darkens little more than what it touches, not a band of cheek
    ao_self = new_img(stem + '_aoself', alpha=False)
    ao_self.pixels = [1.0, 0.0, 0.0, 1.0] * (TEX * TEX)          # (red: not skin - an AO bake writes grey)
    target(ao_self)
    skin_only = ob.copy(); skin_only.data = ob.data.copy(); sc.collection.objects.link(skin_only)
    bm_ = bmesh.new(); bm_.from_mesh(skin_only.data)
    keep_m = {i for i, m in enumerate(skin_only.data.materials) if m and m.get('mid') == MID['skin']}
    bmesh.ops.delete(bm_, geom=[f for f in bm_.faces if f.material_index not in keep_m], context='FACES')
    bm_.to_mesh(skin_only.data); bm_.free()
    margin_, clear_ = sc.render.bake.margin, sc.render.bake.use_clear
    sc.render.bake.margin = 0; sc.render.bake.use_clear = False   # (no bleed onto the kit's texels next door; keep the red)
    select_only(skin_only); sc.render.bake.use_selected_to_active = False
    if high is not None: ob.hide_render = True                      # (the skin alone: not the arms lying on it)
    if skin_only.data.polygons: bpy.ops.object.bake(type='AO', uv_layer='atlas')   # (none: a gloved, sleeved pair of arms)
    if high is not None: ob.hide_render = False
    for o in hidden: o.hide_render = False
    sc.render.bake.margin = margin_; sc.render.bake.use_clear = clear_; sc.render.bake.use_selected_to_active = high is not None
    bpy.data.objects.remove(skin_only); sel()
    # tangent-space normals (pores, weave, folds, mud, tears)
    nrm = new_img(stem + '_normal', alpha=False, noncolor=True); target(nrm)
    sc.cycles.samples = 4 if QUICK else 16
    bpy.ops.object.bake(type='NORMAL', normal_space='TANGENT', uv_layer='atlas')
    # roughness -> the normal map's blue channel (the shader rebuilds normal z)
    rgh = new_img(stem + '_rough', alpha=False, noncolor=True); target(rgh)
    bpy.ops.object.bake(type='ROUGHNESS', uv_layer='atlas')
    # coverage alpha (hair & lash cards, eye cornea): emission of each material's alpha
    cov = new_img(stem + '_cov', alpha=False); target(cov)
    saved = []
    for m in mats:
        nt = m.node_tree; out = nt.nodes['Material Output']
        old = out.inputs['Surface'].links[0].from_socket if out.inputs['Surface'].links else None
        em = nt.nodes.new('ShaderNodeEmission'); em.name = 'cov_emit'
        bsdf = next((n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'), None)
        # red: coverage. green: how much of the baked occlusion to ignore (cards and eyes sit right on the skin and
        # would bake almost black)
        cc = nt.nodes.new('ShaderNodeCombineColor'); cc.name = 'cov_cc'
        cc.inputs[0].default_value = 1.0
        cc.inputs[1].default_value = 1.0 if m.get('mid') == MID['hair'] else 0.65 if m.get('mid') == MID['eye'] else 0.6 if ('teeth' in m.name or 'tongue' in m.name) else 0.0
        if bsdf and bsdf.inputs['Alpha'].links:
            src = bsdf.inputs['Alpha'].links[0].from_socket
            if m.get('mid') == MID['hair']:      # fine hair cards must survive the alpha test and its mips; the clear cornea must not
                src = math_node(nt, 'MULTIPLY', src, 0.6 if 'lash' in m.name else 1.25, clamp=True)
            nt.links.new(src, cc.inputs[0])
        nt.links.new(cc.outputs[0], em.inputs['Color'])
        nt.links.new(em.outputs[0], out.inputs['Surface'])
        saved.append((m, old, em))
    bpy.ops.object.bake(type='EMIT', uv_layer='atlas')
    for m, old, em in saved:
        nt = m.node_tree
        if old: nt.links.new(old, nt.nodes['Material Output'].inputs['Surface'])
        nt.nodes.remove(em); nt.nodes.remove(nt.nodes['cov_cc'])
    A = np.array(alb.pixels[:], dtype=np.float32).reshape(-1, 4)
    Nm = np.array(nrm.pixels[:], dtype=np.float32).reshape(-1, 4)
    R = np.array(rgh.pixels[:], dtype=np.float32).reshape(-1, 4)
    if detail: bake_detail(ob, detail, new_img, target, A, Nm, R)
    # combine: albedo * AO, alpha = coverage
    O = np.array(ao.pixels[:], dtype=np.float32).reshape(-1, 4)
    Sx = np.array(ao_self.pixels[:], dtype=np.float32).reshape(-1, 4)
    skin_px = np.abs(Sx[:, 0] - Sx[:, 1]) < 0.02                     # (baked grey: a skin texel)
    kit_occ = np.clip(O[:, 0] / np.maximum(Sx[:, 0], 1e-3), 0.0, 1.0)  # what the kit adds to the skin's own occlusion
    O[skin_px, 0] = (Sx[:, 0] * (1.0 - 0.25 * (1.0 - kit_occ)))[skin_px]
    print('AOSELF', int(skin_px.sum()), 'skin texels')
    C = np.array(cov.pixels[:], dtype=np.float32).reshape(-1, 4)
    occ = O[:, :1] + (1.0 - O[:, :1]) * np.clip(C[:, 1:2], 0.0, 1.0)
    A[:, :3] *= (0.45 + 0.55 * occ)
    A[:, 3] = C[:, 0] if high is None else 1.0   # (baked from a high version: where a ray found none of it the coverage is 0, and the arms have no cards to cut out)
    alb.pixels = A.ravel().tolist()
    Nm[:, 2] = R[:, 0]
    nrm.pixels = Nm.ravel().tolist()
    sc.view_settings.view_transform = 'Standard'; sc.view_settings.look = 'None'
    os.makedirs(outdir, exist_ok=True)
    for im, name, q in ((alb, f'{stem}_albedo.webp', 90), (nrm, f'{stem}_normal.webp', 93)):
        im.filepath_raw = os.path.join(outdir, name)
        im.file_format = 'WEBP'
        sc.render.image_settings.file_format = 'WEBP'
        sc.render.image_settings.quality = q
        sc.render.image_settings.color_mode = 'RGBA' if im is alb else 'RGB'
        im.save_render(os.path.join(outdir, name), scene=sc)
    return alb, nrm

DETAIL_CAGE = 0.003   # the detail pass's rays: from 3 mm out over the surface to 3 mm under it

def bake_detail(ob, detail, new_img, target, A, Nm, R):
    """HIGH's objects baked selected-to-active onto ob, only where a ray from it meets one of them: first a mask (each
    detail object emitting white over a black map), then their colour, tangent normals and roughness, blended into
    A / Nm / R (the character's own bake) by the mask. Rays reach DETAIL_CAGE either side of ob's surface, so a seam
    or buckle lying on a part marks that part alone, not one a few centimetres under it."""
    sc = SCENE; TEX = int(round(math.sqrt(A.shape[0])))
    for o in detail: o.hide_render = False
    bk = sc.render.bake
    old = (bk.use_selected_to_active, bk.cage_extrusion, bk.max_ray_distance, bk.use_clear, bk.margin)
    bk.use_selected_to_active = True; bk.cage_extrusion = DETAIL_CAGE; bk.max_ray_distance = DETAIL_CAGE * 2
    select_only(ob, *detail)
    # the mask: white emission on every detail object, over a map cleared to black (rays meeting nothing leave it)
    em = bpy.data.materials.new('detail_mask'); em.use_nodes = True; nt = em.node_tree
    for n in list(nt.nodes):
        if n.type != 'OUTPUT_MATERIAL': nt.nodes.remove(n)
    e = nt.nodes.new('ShaderNodeEmission'); e.inputs[0].default_value = (1, 1, 1, 1)
    nt.links.new(e.outputs[0], nt.nodes['Material Output'].inputs['Surface'])
    saved = [(o, [m for m in o.data.materials]) for o in detail]
    for o in detail:
        o.data.materials.clear(); o.data.materials.append(em)
    mask = new_img('detail_mask', alpha=False); target(mask)
    mask.pixels = [0.0, 0.0, 0.0, 1.0] * (TEX * TEX)
    bk.use_clear = False; bk.margin = 0
    bpy.ops.object.bake(type='EMIT', uv_layer='atlas')
    for o, ms in saved:
        o.data.materials.clear()
        for m in ms: o.data.materials.append(m)
    bk.use_clear = True; bk.margin = 2
    da = new_img('detail_albedo'); target(da); bpy.ops.object.bake(type='DIFFUSE', pass_filter={'COLOR'}, uv_layer='atlas')
    dn = new_img('detail_normal', alpha=False, noncolor=True); target(dn); bpy.ops.object.bake(type='NORMAL', normal_space='TANGENT', uv_layer='atlas')
    dr = new_img('detail_rough', alpha=False, noncolor=True); target(dr); bpy.ops.object.bake(type='ROUGHNESS', uv_layer='atlas')
    M = np.clip(np.array(mask.pixels[:], dtype=np.float32).reshape(-1, 4)[:, :1], 0.0, 1.0)
    DA = np.array(da.pixels[:], dtype=np.float32).reshape(-1, 4)
    DN = np.array(dn.pixels[:], dtype=np.float32).reshape(-1, 4)
    DR = np.array(dr.pixels[:], dtype=np.float32).reshape(-1, 4)
    A[:, :3] = A[:, :3] * (1 - M) + DA[:, :3] * M
    Nm[:, :2] = Nm[:, :2] * (1 - M) + DN[:, :2] * M
    R[:, :1] = R[:, :1] * (1 - M) + DR[:, :1] * M
    print('DETAIL', len(detail), 'objects over', int((M[:, 0] > 0.5).sum()), 'texels')
    bk.use_selected_to_active, bk.cage_extrusion, bk.max_ray_distance, bk.use_clear, bk.margin = old
    for o in detail: o.hide_render = True
    select_only(ob)
    bpy.data.materials.remove(em)

SMALL_TEX = 1024   # the phones' and tablets' copy of each class's maps (loadCharacters' small)

def write_small(cls, outdir, stem=None, size=None):
    """<cls>_albedo_1k.webp / _normal_1k.webp: the baked maps at half size, for phones and tablets. At their render
    sizes (a phone draws ~680x310) a soldier is never more than ~300 px tall, so the 2048 maps were only ever read
    through their smaller mips; at 1024 they take a quarter of the memory (~32 MB for the six with mips, against
    ~128) and of the upload at load, and a third of the download. Scaled by cwebp (libwebp's tools, `brew install
    webp`) with -exact: the albedo's alpha is data, not coverage, and 27% of it is 0 over colour that is still read -
    an encoder without -exact (ffmpeg's, Blender's) drops that colour (20 dB against the original; 41 with it)."""
    import subprocess
    out = {}; stem = stem or cls; size = size or SMALL_TEX
    for kind, q in (('albedo', 90), ('normal', 93)):
        src = os.path.join(outdir, f'{stem}_{kind}.webp'); name = f'{stem}_{kind}_1k.webp'
        subprocess.run(['cwebp', '-quiet', '-exact', '-resize', str(size), str(size), '-q', str(q), '-alpha_q', '100', src, '-o', os.path.join(outdir, name)], check=True)
        out[kind + 'Small'] = name
    # each as ETC2 + EAC blocks with their mips too (<name>.etc2, tools/blender/etc2-maps.js): what phones and tablets
    # load, compressed - a quarter of the memory, nothing encoded on the phone
    subprocess.run(['node', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'etc2-maps.js')] + [os.path.join(outdir, out[k]) for k in ('albedoSmall', 'normalSmall')], check=True)
    return out

# ---------------------------------------------------------------- 4c. LODs
def uv_islands(me, layer='atlas'):
    """per polygon: UV island id (faces sharing an edge with identical UVs on both corners)"""
    bm = bmesh.new(); bm.from_mesh(me); bm.faces.ensure_lookup_table()
    uvl = bm.loops.layers.uv[layer]
    isl = [-1] * len(bm.faces); n = 0
    for f0 in bm.faces:
        if isl[f0.index] >= 0: continue
        stack = [f0]; isl[f0.index] = n
        while stack:
            f = stack.pop()
            for l in f.loops:
                e = l.edge
                for l2 in e.link_loops:
                    g = l2.face
                    if isl[g.index] >= 0 or g.material_index != f.material_index: continue
                    # shared edge: same UVs on both ends (in either winding)
                    a0, a1 = l[uvl].uv, l.link_loop_next[uvl].uv
                    b0, b1 = l2[uvl].uv, l2.link_loop_next[uvl].uv
                    if ((a0 - b1).length < 1e-5 and (a1 - b0).length < 1e-5) or ((a0 - b0).length < 1e-5 and (a1 - b1).length < 1e-5):
                        isl[g.index] = n; stack.append(g)
        n += 1
    bm.free()
    return isl, n

def reproject_uvs(src, dst, skip=()):
    """decimation smears UVs across island seams: give every LOD face the UVs of the source surface, sampled only
    from the one island its centre lies on. skip: source materials (by index) never sampled from"""
    sme, dme = src.data, dst.data
    isl, n = uv_islands(sme)
    suv = sme.uv_layers['atlas'].data
    tris = {}
    sme.calc_loop_triangles()
    for t in sme.loop_triangles:
        if t.material_index not in skip: tris.setdefault(isl[t.polygon_index], []).append(t)
    trees = {}
    for k, ts in tris.items():
        verts = [sme.vertices[v].co.copy() for t in ts for v in t.vertices]
        trees[k] = (BVHTree.FromPolygons(verts, [(3 * i, 3 * i + 1, 3 * i + 2) for i in range(len(ts))]), ts)
    allv = [v.co.copy() for v in sme.vertices]
    alltris = [t for t in sme.loop_triangles if t.material_index not in skip]
    alltree = BVHTree.FromPolygons(allv, [tuple(t.vertices) for t in alltris])
    # and by material: a face takes its UVs from the source's faces of its own material where it has any (a brow card
    # lying on the skin had taken the skin's, and drawn as a dark wedge with the card's alpha over the wrong texels)
    bym = {}
    for t in alltris: bym.setdefault(t.material_index, []).append(t)
    mtrees = {k: (BVHTree.FromPolygons(allv, [tuple(t.vertices) for t in ts]), ts) for k, ts in bym.items()}
    same = len(dme.materials) == len(sme.materials) and all(a == b for a, b in zip(dme.materials, sme.materials))
    duv = dme.uv_layers['atlas'].data
    from mathutils.geometry import barycentric_transform
    for poly in dme.polygons:
        c = poly.center
        mt = mtrees.get(poly.material_index) if same else None
        if mt:
            _, _, ti, _ = mt[0].find_nearest(c)
            if ti is None: continue
            k = isl[mt[1][ti].polygon_index]
        else:
            _, _, ti, _ = alltree.find_nearest(c)
            if ti is None: continue
            k = isl[alltris[ti].polygon_index]
        tree, ts = trees[k]
        for li in poly.loop_indices:
            co = dme.vertices[dme.loops[li].vertex_index].co
            loc, _, j, _ = tree.find_nearest(co)
            if j is None: continue
            t = ts[j]
            a, b, cc = (sme.vertices[v].co for v in t.vertices)
            ua, ub, uc = (suv[l].uv for l in t.loops)
            uv = barycentric_transform(loc, a, b, cc, ua.to_3d(), ub.to_3d(), uc.to_3d())
            duv[li].uv = uv.to_2d()

def make_lod(ob, level, tris):
    me = ob.data.copy(); lod = bpy.data.objects.new(ob.name.replace('LOD0', f'LOD{level}'), me); link(lod)
    lod.parent = ob.parent
    for m in ob.modifiers:
        if m.type == 'ARMATURE': a = lod.modifiers.new('Armature', 'ARMATURE'); a.object = m.object
    bm = bmesh.new(); bm.from_mesh(me)
    mats = me.materials
    if level >= 1:      # no lashes from the middle level on (under a pixel past 7 m: decimated, their cards tore into black shards across the eyes), no brows on the far one
        kill = [f for f in bm.faces if mats[f.material_index] and ('lash' in mats[f.material_index].name or (level >= 2 and 'brow' in mats[f.material_index].name))]
        bmesh.ops.delete(bm, geom=kill, context='FACES')
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    bm.to_mesh(me); bm.free()
    cur = sum(len(p.vertices) - 2 for p in me.polygons)
    # The face is decimated less: 'decimable' weight 1 everywhere but the face's own skin and the eyes. (It had been
    # everything in the front of the top 30 cm - helmet, headset, straps and scarf with the face - at 0.12: thinned
    # to its budget, the full soldier kept 58% of its triangles on the head and neck, 13% of its surface, and the
    # middle level, the one seen from 7 to 34 m, 48%; the torso and its kit, 41% of the surface, got 13%. The budget
    # now goes where the surface is)
    g = lod.vertex_groups.get('decimable') or lod.vertex_groups.new(name='decimable')
    face_z = max(v.co.z for v in me.vertices) - 0.3
    keep = set(); whole = set()   # (whole: the eyes and brows, barely thinned - collapsed with the rest, the eyeballs and the brows' cards went to shards)
    for p in me.polygons:
        m = mats[p.material_index]; mid = m.get('mid') if m else None
        if mid == MID['eye'] or (mid == MID['skin'] and not any(k in m.name for k in ('teeth', 'tongue'))): keep.update(p.vertices)
        if mid == MID['eye'] or (m and 'brow' in m.name): whole.update(p.vertices)
    # (up close the face keeps its shape; on the middle level, never nearer than 7 m, it barely does, and there the body
    # below the head is the part held back: the limbs' roundness and the kit's outline are what reads at that range)
    W = {0: (0.3, 0.5, 0.8), 1: (0.25, 0.45, 0.65)}.get(level, (1.0, 1.0, 1.0))   # (the full level's head gear at 1.0, as the body, had gone faceted - the helmet's dome in big flat triangles - and it's the level the killcam shows)   # (the face, the rest of the head and its gear, the body. The middle level at (0.8, 1, 0.6) left the head 7% of its triangles for 11% of its surface, and at (0.45, 0.8, 0.6) its brows and the helmet's straps still tore into black spikes: the face and its gear need about the protection they had before the re-spread, 0.3)
    for v in me.vertices:
        head = v.co.z > face_z
        g.add([v.index], 0.05 if v.index in whole and level <= 1 else W[0] if head and v.index in keep and v.co.y < 0.02 else W[1] if head else W[2], 'REPLACE')
    # The eyeballs are thinned on their own from the middle level on, a sphere to a coarser sphere: collapsed with
    # the face round them they went to dark shards reaching out to the temples. Split off, the rest thinned, then
    # joined back
    eye_ob = None
    if level >= 1:
        eye_mats = {i for i, m in enumerate(mats) if m and m.get('mid') == MID['eye']}
        brow_eye = eye_mats | {i for i, m in enumerate(mats) if m and 'brow' in m.name}
        if eye_mats and any(p.material_index in eye_mats for p in me.polygons):
            eye_ob = bpy.data.objects.new(lod.name + '_eyes', me.copy()); link(eye_ob); eye_ob.parent = lod.parent; eye_ob.matrix_world = lod.matrix_world.copy()
            for vg in lod.vertex_groups:
                if vg.name not in eye_ob.vertex_groups: eye_ob.vertex_groups.new(name=vg.name)
            for src_, keep_eyes in ((eye_ob, True), (lod, False)):
                bm = bmesh.new(); bm.from_mesh(src_.data)
                bmesh.ops.delete(bm, geom=[f for f in bm.faces if (f.material_index in brow_eye) != keep_eyes], context='FACES')
                bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
                bm.to_mesh(src_.data); bm.free()
            # (the eyeballs down to a coarser sphere; the brows' cards, in the same piece, kept whole - thinned, their
            # few triangles stretched into dark wedges over the eyes)
            ebm = bmesh.new(); ebm.from_mesh(eye_ob.data)
            et = sum(len(f.verts) - 2 for f in ebm.faces if f.material_index in eye_mats); ebm.free()
            g2 = eye_ob.vertex_groups.get('decimable')
            if g2:
                bw = {v for p in eye_ob.data.polygons if p.material_index not in eye_mats for v in p.vertices}
                for v in eye_ob.data.vertices: g2.add([v.index], 0.0 if v.index in bw else 1.0, 'REPLACE')
            ed = eye_ob.modifiers.new('dec', 'DECIMATE'); ed.ratio = min(1.0, ((160 if level == 1 else 60) + sum(len(p.vertices) - 2 for p in eye_ob.data.polygons) - et) / max(1, sum(len(p.vertices) - 2 for p in eye_ob.data.polygons))); ed.use_collapse_triangulate = True
            if g2: ed.vertex_group = 'decimable'; ed.vertex_group_factor = 1.0
            select_only(eye_ob); bpy.ops.object.modifier_apply(modifier='dec')
            cur = sum(len(p.vertices) - 2 for p in me.polygons); tris -= sum(len(p.vertices) - 2 for p in eye_ob.data.polygons)
    ratio = min(1.0, tris / max(1, cur))
    if ratio < 0.999:
        d = lod.modifiers.new('dec', 'DECIMATE'); d.ratio = ratio; d.use_collapse_triangulate = True
        d.vertex_group = 'decimable'; d.vertex_group_factor = 1.0
        for _ in range(len(lod.modifiers) - 1): pass
        select_only(lod)
        while lod.modifiers[0].name != 'dec': bpy.ops.object.modifier_move_up(modifier='dec')
        bpy.ops.object.modifier_apply(modifier='dec')
    if eye_ob:   # (the eyes back in: the join keeps their materials, weights and UVs)
        if 'decimable' in eye_ob.vertex_groups: eye_ob.vertex_groups.remove(eye_ob.vertex_groups['decimable'])
        select_only(lod, eye_ob); bpy.context.view_layer.objects.active = lod
        bpy.ops.object.join()
    lod.vertex_groups.remove(lod.vertex_groups['decimable'])
    if ratio < 0.999: reproject_uvs(ob, lod)
    return lod

PROXY_VOXEL = 0.01      # the far LOD's remesh: 1 cm voxels (keeps the legs, arms and fingers apart in the bind pose)

def proxy_shape(cls, lod0):
    """the joined soldier as it is before cull_hidden, kept (hidden, in the kept .blend too) for make_proxy's remesh"""
    sh = bpy.data.objects.new(cls + '_proxyshape', lod0.data.copy()); link(sh)
    sh.matrix_world = lod0.matrix_world.copy(); sh.hide_render = True; sh.hide_viewport = True; sh['proxy_of'] = cls
    return sh

def make_proxy(ob, level, tris, shape=None):
    """The far LOD: the character's outer surface as one closed mesh, decimated; skin weights, materials and UVs from
    the full mesh. Collapse decimation of the joined character can't remove any of its ~300 loose pieces (pouches,
    straps, buckles, laces), so at 2400 triangles they kept a few each and the body, skin and boots collapsed to
    shards (40% of the surface left, skin and gloves none). A voxel remesh makes one surface of what shows (the
    body under the clothes goes), which decimates cleanly. It's remeshed from `shape`, the soldier before cull_hidden
    took what's hidden (proxy_shape): culled, a gap anywhere opened the inside to the remesher, which made every layer
    a sheet a voxel thick and broke it up - the medic's far level came out in 194 pieces and decimated to shards."""
    me = (shape or ob).data.copy(); lod = bpy.data.objects.new(ob.name.replace('LOD0', f'LOD{level}'), me); link(lod)
    lod.parent = ob.parent; lod.matrix_world = ob.matrix_world.copy()
    bm = bmesh.new(); bm.from_mesh(me)
    mats = me.materials
    # sub-pixel alpha cards shimmer, and the mouth's insides would be remeshed into the face
    kill = [f for f in bm.faces if mats[f.material_index] and any(k in mats[f.material_index].name for k in ('lash', 'brow', 'teeth', 'tongue'))]
    bmesh.ops.delete(bm, geom=kill, context='FACES')
    bm.to_mesh(me); bm.free()
    lod.vertex_groups.clear()
    r = lod.modifiers.new('remesh', 'REMESH'); r.mode = 'VOXEL'; r.voxel_size = PROXY_VOXEL; r.adaptivity = 0
    select_only(lod)
    bpy.ops.object.modifier_apply(modifier='remesh')
    cur = sum(len(p.vertices) - 2 for p in me.polygons)
    d = lod.modifiers.new('dec', 'DECIMATE'); d.ratio = min(1.0, tris / max(1, cur)); d.use_collapse_triangulate = True
    bpy.ops.object.modifier_apply(modifier='dec')
    # materials: the nearest source face's
    sme = ob.data; sme.calc_loop_triangles()
    stris = list(sme.loop_triangles)
    # (never the eyes' or the brows' and lashes': remeshed at 1 cm the eyeballs merge with the lids into one band, and that band shaded as
    # eyeballs - sclera and iris by the eye centres - showed as a pale, hollow strip across the face. The skin round
    # them takes it, and the skin shader shades the sockets)
    eyes = {i for i, m in enumerate(sme.materials) if m and (m.get('mid') == MID['eye'] or any(k in m.name for k in ('lash', 'brow', 'teeth', 'tongue')))}   # (and no brow's or lashes' card: a brow's or lashes' material on a remeshed face cut it out, and the head's dark inside showed through round one eye)
    stris = [t for t in stris if t.material_index not in eyes]
    tree = BVHTree.FromPolygons([v.co.copy() for v in sme.vertices], [tuple(t.vertices) for t in stris])
    me.materials.clear()
    for m in sme.materials: me.materials.append(m)
    for p in me.polygons:
        _, _, ti, _ = tree.find_nearest(p.center)
        if ti is not None: p.material_index = stris[ti].material_index
        p.use_smooth = True
    # skin weights: interpolated from the nearest source face
    for vg in ob.vertex_groups: lod.vertex_groups.new(name=vg.name)
    dt = lod.modifiers.new('weights', 'DATA_TRANSFER'); dt.object = ob; dt.use_vert_data = True
    dt.data_types_verts = {'VGROUP_WEIGHTS'}; dt.vert_mapping = 'POLYINTERP_NEAREST'
    dt.layers_vgroup_select_src = 'ALL'; dt.layers_vgroup_select_dst = 'NAME'
    select_only(lod); bpy.ops.object.modifier_apply(modifier='weights')
    # UVs: the atlas, sampled from the source surface (one island per face, as for the decimated levels)
    if 'atlas' not in me.uv_layers: me.uv_layers.new(name='atlas')
    reproject_uvs(ob, lod, eyes)
    for m in ob.modifiers:
        if m.type == 'ARMATURE': a = lod.modifiers.new('Armature', 'ARMATURE'); a.object = m.object
    return lod

FINGER_BONE = re.compile(r'^(index|middle|ring|pinky|thumb)_0\d_([lr])$')
FACE_BONE_NAMES = {'jaw', 'lip_up', 'mouth_l', 'mouth_r', 'cheek_l', 'cheek_r', 'eye_l', 'eye_r', 'lid_up_l', 'lid_up_r', 'lid_lo_l', 'lid_lo_r', 'brow_l', 'brow_r'}

def bake_body(lod):
    """A mid or far LOD skinned to the body bones alone: the fingers take the grip every soldier holds (the 'grip' clip,
    which the game lays over every pose) for good, their weights go to the hand and the face's to the head. The game
    then animates such a soldier on 21 bones of 67 (characters.js Rig.body; manifest 'body'). Past 7 m the fingers
    were never anything but gripping, and the face's moves (blinks, gaze, breath) are under a pixel."""
    rig = next(m.object for m in lod.modifiers if m.type == 'ARMATURE')
    for pb in rig.pose.bones: pb.rotation_mode = 'QUATERNION'; pb.location = (0, 0, 0); pb.rotation_quaternion = (1, 0, 0, 0)
    for name, (loc, q) in pose_to_basis(rig, GRIP).items():
        pb = rig.pose.bones[name]; pb.location = loc; pb.rotation_quaternion = q
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    ev = lod.evaluated_get(dg); em = ev.to_mesh()
    assert len(em.vertices) == len(lod.data.vertices), 'bake_body: the LOD has modifiers besides its armature'
    for v, e in zip(lod.data.vertices, em.vertices): v.co = e.co
    ev.to_mesh_clear()
    for pb in rig.pose.bones: pb.location = (0, 0, 0); pb.rotation_quaternion = (1, 0, 0, 0)
    bpy.context.view_layer.update()
    # weights: each finger's to its hand, the face's to the head
    names = {g.index: g.name for g in lod.vertex_groups}
    target = {}
    for i, n in names.items():
        m = FINGER_BONE.match(n)
        if m: target[i] = 'hand_' + m.group(2)
        elif n in FACE_BONE_NAMES: target[i] = 'head'
    dst = {n: (lod.vertex_groups.get(n) or lod.vertex_groups.new(name=n)) for n in set(target.values())}
    for v in lod.data.vertices:
        add = {}
        for g in v.groups:
            if g.group in target and g.weight > 0: add[target[g.group]] = add.get(target[g.group], 0) + g.weight
        for n, w in add.items():
            cur = next((g.weight for g in v.groups if g.group == dst[n].index), 0.0)
            dst[n].add([v.index], cur + w, 'REPLACE')
    for i in sorted(target, reverse=True): lod.vertex_groups.remove(lod.vertex_groups[names[i]])
    lod['body'] = True
    return lod

# ---------------------------------------------------------------- 4d. the first-person arms
# The arms the player sees of himself, all the time and from a hand's length: a mesh of their own per class
# (manifest classes[c].fp; loadCharacters draws it in place of the body's arms cut out of its full level, and falls
# back to that cut until its maps are in). Built from the same body and kit as the soldier - so the sleeves, gloves and
# camouflage are his - cut to what hangs off the arm bones, the hands, gloves and sleeves smoothed a subdivision level,
# with detail that only a first-person view sees: a moulded knuckle guard and finger pads on tactical gloves, a
# velcro tab on the glove's wrist strap, seams down the fingers, a cuff and tab on a full sleeve, stitching and a
# strap round a work glove's gauntlet, a field watch on the left wrist; its own UVs and maps (FP_TEX: the hands get
# the most of them). `--stage fparms` builds them (and only them: every other byte of characters.bin is kept).
FP_TEX = 1024 if QUICK else 2048
FP_WEAR = 0.15                  # WEAR_K while the arms are built (at 0.35 the skin's smudges still read as spots)
FP_HAND_BOOST = 2.2             # the hands' share of the maps against the sleeves' (they fill the view)
FP_WATCH_AT = {}                # cls -> the watch's middle (fp_watch), for pack_fp
FP_WATCH_BOOST = 4.0            # the watch's share of the maps against the hands'
FP_WATCH_TURN = 60              # degrees the watch sits round from the back of the wrist toward the thumb (edge-on to the eye on a front grip: the user liked it so, 2026-12-15)
ARMISH = ('upperarm', 'lowerarm', 'hand', 'index', 'middle', 'ring', 'pinky', 'thumb')
HANDISH = ('hand', 'index', 'middle', 'ring', 'pinky', 'thumb')

def arm_cut(ob, rig, name):
    """a copy of ob with only the faces whose every vertex hangs off an arm bone (as the game's old cut), or None"""
    d = bone_dominance(ob, rig)
    keep = [bool(bn) and bn.startswith(ARMISH) for bn, _ in d]
    c = mesh_copy(ob, name)
    for g in ob.vertex_groups:
        if g.name not in c.vertex_groups: c.vertex_groups.new(name=g.name)
    bm = bmesh.new(); bm.from_mesh(c.data); bm.verts.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if not all(keep[v.index] for v in f.verts)], context='FACES')
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    n = len(bm.faces); bm.to_mesh(c.data); bm.free()
    if not n: bpy.data.objects.remove(c); return None
    c.data.materials.clear()
    for m in ob.data.materials: c.data.materials.append(m)
    if ob.get('keep_uv'): c['keep_uv'] = ob['keep_uv']
    return c

def subdivide(ob, levels=1):
    """one Catmull-Clark level, its weights and UVs interpolated (the hands and sleeves' silhouettes, a hand away)"""
    m = ob.modifiers.new('fp_sub', 'SUBSURF'); m.levels = levels; m.render_levels = levels; m.uv_smooth = 'PRESERVE_BOUNDARIES'
    # (applied under the armature: apply_mods takes the armature off, evaluates, puts it back)
    return apply_mods(ob, keep_armature=True)

def hand_frame(rig, sd):
    """(wrist, fingers' way, across the knuckles index -> pinky, back of the hand) in the rest pose"""
    B = rig.data.bones
    h = B['hand_' + sd].head_local
    f = (B['middle_01_' + sd].head_local - h).normalized()
    across = B['pinky_01_' + sd].head_local - B['index_01_' + sd].head_local
    across = (across - f * across.dot(f)).normalized()
    n = f.cross(across).normalized()
    t = B['thumb_02_' + sd].head_local - h
    palm = n if n.dot(t) > 0 else -n            # (the thumb stands out on the palm's side)
    return h, f, across, -palm

def outer_hit(bvh, centre, d, reach=0.12):
    """the outermost surface of an arm along the ray from `centre` out along d: (point, normal) or None"""
    hit = bvh.ray_cast(centre + d * reach, -d, reach)
    return (hit[0], hit[1]) if hit and hit[0] is not None else None

def inner_hit(bvh, centre, d, reach=0.02):
    """a limb's own surface out from a point inside it along d (a finger's side, not the next finger's): (point, out)"""
    hit = bvh.ray_cast(centre, d, reach)
    return (hit[0], (hit[0] - centre).normalized()) if hit and hit[0] is not None else None

def weights_at(src, rig, co):
    """a rigid piece's bone blend: the weights of the source surface's vertex nearest co"""
    v = min(src.data.vertices, key=lambda v: (v.co - co).length_squared)
    names = {g.index: g.name for g in src.vertex_groups}
    w = {names[g.group]: g.weight for g in v.groups if names.get(g.group) in rig.data.bones and g.weight > 0.01}
    tot = sum(w.values()) or 1.0
    return {k: x / tot for k, x in w.items()} or {'lowerarm_l': 1.0}

def frame_at(pos, out, up):
    """a part modelled at the origin with its face toward -Y and its top toward +Z, set at pos facing out, top to up"""
    y = -Vector(out).normalized(); z = (Vector(up) - Vector(out).normalized() * Vector(up).dot(Vector(out).normalized())).normalized(); x = y.cross(z)
    return Matrix.Translation(Vector(pos)) @ Matrix((x, y, z)).transposed().to_4x4()

def fp_watch(cls, rig, src, bvh, M, low=False):
    """a field watch on the left wrist, over whatever is outermost there (sleeve, gauntlet or skin): a ribbon strap
    round the wrist and a steel case with a notched bezel round a dark dial with its markers and hands (no crystal:
    the skin shader draws no glass, and an opaque one hid the dial), its crown and lugs - set on the back of the
    wrist, 12 o'clock toward the hand. low: what's drawn - strap, case, dial disc, bezel ring, crown, lugs, plain and
    few-sided; the markers, hands, notches and bevels are the high version's, baked into its maps"""
    B = rig.data.bones; b = B['lowerarm_l']; a, dvec = b.head_local, b.tail_local - b.head_local
    t = 0.74; c = a + dvec * t; ax = dvec.normalized()
    _, _, _, dorsal = hand_frame(rig, 'l')
    out = (dorsal - ax * dorsal.dot(ax)).normalized()
    # turned from the back of the wrist toward the thumb's side by FP_WATCH_TURN: holding a front grip, the back of
    # the wrist faces out and away from the eye, and only the strap had shown in first person
    th = B['thumb_01_l'].head_local - c; rad = th - ax * th.dot(ax); rad = (rad - out * rad.dot(out)).normalized()
    out = (out * math.cos(math.radians(FP_WATCH_TURN)) + rad * math.sin(math.radians(FP_WATCH_TURN))).normalized()
    side = ax.cross(out).normalized()
    parts = []
    # the strap: a ring round the wrist, 2 mm off whatever is outermost there
    pts, nrms = [], []
    nk = 20 if low else 36
    for k in range(nk):
        ang = k / nk * math.tau; d = out * math.cos(ang) + side * math.sin(ang)
        h = outer_hit(bvh, c, d)
        if not h: continue
        pts.append(h[0] + h[1] * 0.0012); nrms.append(h[1])
    strap = ribbon(cls + '_fp_strap', pts, nrms, 0.02, 0.0022, M['strap'], cyclic=True)
    transfer_weights(strap, src, rig); parts.append(strap)
    top = outer_hit(bvh, c, out)
    base = top[0] + top[1] * 0.0035 if top else c + out * 0.04
    n = top[1] if top else out
    W = weights_at(src, rig, top[0] if top else c)
    FP_WATCH_AT[cls] = base.copy()   # (pack_fp gives the watch's faces a bigger share of the maps: its dial's markers are a millimetre wide)
    def piece(ob, mat):
        ob.data.transform(frame_at(base, n, ax)); set_material(ob, mat); rigid2(ob, rig, W); parts.append(ob); return ob
    # (modelled at the origin, the face toward -Y)
    if low:
        piece(prim('cyl', cls + '_fp_case', (0.0195, 0.0185, 0.0095), (0, 0.0005, 0), rot=(math.pi / 2, 0, 0), verts=20), M['metal'])
        # (the dial just above the high one's markers and hands: baked from the nearest surface, a low dial lying
        # on the high one had taken its plain black and none of the markers)
        piece(prim('cyl', cls + '_fp_dial', (0.0162, 0.0162, 0.0004), (0, -0.006, 0), rot=(math.pi / 2, 0, 0), verts=20), M['black'])
        ring_ = [Vector((math.sin(k / 20 * math.tau) * 0.0181, -0.0062, math.cos(k / 20 * math.tau) * 0.0181)) for k in range(20)]
        piece(tube(cls + '_fp_bezel', ring_, 0.0024, M['black'], cyclic=True, res=0), M['black'])
        piece(prim('cyl', cls + '_fp_crown', (0.0028, 0.0028, 0.0042), (0.0215, 0.0, 0.0), rot=(0, math.pi / 2, 0), verts=8), M['metal'])
        for sx in (-1, 1):
            for sz in (-1, 1):
                piece(prim('box', f'{cls}_fp_lug', (0.0038, 0.0055, 0.0055), (sx * 0.0085, 0.0005, sz * 0.0192)), M['metal'])
        return parts
    piece(prim('cyl', cls + '_fp_case', (0.0195, 0.0185, 0.0095), (0, 0.0005, 0), rot=(math.pi / 2, 0, 0), bevel=0.0014, segs=2, verts=40), M['metal'])   # (its face at y -0.00425)
    piece(prim('cyl', cls + '_fp_dial', (0.0162, 0.0162, 0.0004), (0, -0.0045, 0), rot=(math.pi / 2, 0, 0), verts=40), M['black'])
    for k in range(12):   # hour markers, the 12 a double bar
        ang = k / 12 * math.tau; r = 0.0128; L_ = 0.0034 if k % 3 == 0 else 0.0022
        for o in ((-0.0007, 0.0007) if k == 0 else (0.0,)):
            mk = prim('box', f'{cls}_fp_mark{k}{o}', (0.0009, 0.0004, L_), (math.sin(ang) * r + o * math.cos(ang), -0.0049, math.cos(ang) * r - o * math.sin(ang)), rot=(0, ang, 0))
            piece(mk, M['white'])
    piece(prim('box', cls + '_fp_hour', (0.0013, 0.0004, 0.0082), (-0.0028, -0.0053, 0.0028), rot=(0, math.radians(-45), 0)), M['white'])     # ~10 past 10
    piece(prim('box', cls + '_fp_minute', (0.001, 0.0004, 0.0118), (0.0041, -0.0056, 0.0040), rot=(0, math.radians(45), 0)), M['white'])
    piece(prim('cyl', cls + '_fp_pin', (0.0012, 0.0012, 0.0008), (0, -0.0058, 0), rot=(math.pi / 2, 0, 0), verts=12), M['metal'])
    ring_ = [Vector((math.sin(k / 64 * math.tau) * 0.0181, -0.0062, math.cos(k / 64 * math.tau) * 0.0181)) for k in range(64)]
    piece(tube(cls + '_fp_bezel', ring_, 0.0022, M['black'], cyclic=True, res=2), M['black'])   # the bezel: a ring round the crystal
    for k in range(24):   # its grip notches
        ang = k / 24 * math.tau
        piece(prim('box', f'{cls}_fp_notch{k}', (0.0016, 0.0036, 0.0012), (math.sin(ang) * 0.0201, -0.0062, math.cos(ang) * 0.0201), rot=(0, ang, 0)), M['black'])
    piece(prim('cyl', cls + '_fp_crown', (0.0028, 0.0028, 0.0042), (0.0215, 0.0, 0.0), rot=(0, math.pi / 2, 0), bevel=0.0005, verts=16), M['metal'])
    for sx in (-1, 1):
        for sz in (-1, 1):
            piece(prim('box', f'{cls}_fp_lug', (0.0038, 0.0055, 0.0055), (sx * 0.0085, 0.0005, sz * 0.0192), bevel=0.0011), M['metal'])
    return parts

def fp_glove_detail(cls, rig, gl, M, low=False):
    """a tactical glove's first-person detail: a moulded rubber panel across the knuckles (the glove's own surface
    there, raised and solid, so it follows the hand's shape), seams down the fingers' sides"""
    parts = []
    bvh = bvh_of(gl)
    B = rig.data.bones
    for sd in ('l', 'r'):
        h, f, across, dorsal = hand_frame(rig, sd)
        # the knuckle panel: one moulded piece across the four knuckles - the glove's own surface there, raised and
        # solid and smoothed well, so it follows the hand's shape (pads a knuckle each had read as lumps)
        K = [B[fn + '_01_' + sd].head_local for fn in ('index', 'middle', 'ring', 'pinky')]
        k0, k1 = K[0], K[-1]; kl = (k1 - k0).length; ka = (k1 - k0) / kl
        def kpred(p, k0=k0, ka=ka, kl=kl, f=f, dorsal=dorsal):
            s_ = (p - k0).dot(ka); q = k0 + ka * max(0.0, min(kl, s_)); d_ = p - q
            return -0.008 < s_ < kl + 0.008 and -0.016 < d_.dot(f) < 0.007 and d_.dot(dorsal) > 0.0
        g = band(gl, kpred, f'{cls}_fp_knuckles{sd}', 0.0012, 0.0028, M['black'], 4)
        if g: parts.append(decimate(g, 0.4) if low else g)
        for fn in (() if low else ('index', 'middle', 'ring', 'pinky')):   # (the seams: baked from the high version)
            # seams down both sides of the finger, its three joints
            chain = [B[f'{fn}_0{i}_{sd}'] for i in (1, 2, 3) if f'{fn}_0{i}_{sd}' in B]
            line = [chain[0].head_local] + [b_.tail_local for b_ in chain]
            for s_ in (-1, 1):
                pts = []
                for q in resample(line, 4):
                    hit = inner_hit(bvh, q, across * s_, 0.02)
                    if hit: pts.append(hit[0] + hit[1] * 0.0004)
                if len(pts) > 3:
                    sm_ = tube(f'{cls}_fp_seam{fn}{sd}{s_}', pts, 0.00055, M['strap'])
                    transfer_weights(sm_, gl, rig); parts.append(sm_)
    return parts

def fp_gauntlet_detail(cls, rig, gl, M, low=False):
    """a work glove's: stitching round the gauntlet's top, a strap and buckle round it"""
    parts = []; bvh = bvh_of(gl); B = rig.data.bones
    for sd in ('l', 'r'):
        h, f, across, dorsal = hand_frame(rig, sd)
        lb = B['lowerarm_' + sd]; a, dvec = lb.head_local, lb.tail_local - lb.head_local; ax = dvec.normalized()
        out = (dorsal - ax * dorsal.dot(ax)).normalized(); side = ax.cross(out).normalized()
        for t, name, off in ((0.665, 'gstrap', 0.0015),) if low else ((0.62, 'stitch', 0.0005), (0.665, 'gstrap', 0.0015)):   # (the stitching: baked; the strap clear of the watch's at 0.74)
            pts, nrms = [], []
            nk = 20 if low else 40
            for k in range(nk):
                ang = k / nk * math.tau; d = out * math.cos(ang) + side * math.sin(ang)
                hit = outer_hit(bvh, a + dvec * t, d)
                if hit: pts.append(hit[0] + hit[1] * off); nrms.append(hit[1])
            if len(pts) < 8: continue
            if name == 'stitch': ob = tube(f'{cls}_fp_{name}{sd}', pts + pts[:1], 0.0007, M['tan'])
            else: ob = ribbon(f'{cls}_fp_{name}{sd}', pts, nrms, 0.016, 0.002, M['leatherdk'], cyclic=True)
            transfer_weights(ob, gl, rig); parts.append(ob)
        hit = outer_hit(bvh, a + dvec * 0.665, -side)
        if hit:
            bk = prim('box', f'{cls}_fp_buckle{sd}', (0.022, 0.003, 0.02), (0, 0, 0), bevel=0.0 if low else 0.001)
            bk.data.transform(frame_at(hit[0] + hit[1] * 0.0035, hit[1], ax)); set_material(bk, M['brass'])
            rigid2(bk, rig, weights_at(gl, rig, hit[0])); parts.append(bk)
    return parts

def fp_arms(cls, body, rig, kit_objs):
    """the class's first-person arms, joined, on their own UVs (see 4d)"""
    c = CLASSES[cls]; kit = c['kit']
    M = {m.name[len(cls) + 1:]: m for m in bpy.data.materials if m.name.startswith(cls + '_')}
    M.setdefault('strap', M.get('webbing')); M.setdefault('velcro', M.get('black'))
    M['metal'] = proc_material(cls + '_fpsteel', 'metal', (0.16, 0.16, 0.17), 0.35, 'plain', 0.0)   # (the watch's: the kit's metal rusts in spots, wear or not)
    for k in ('metal', 'black', 'white', 'lens', 'tan', 'leatherdk', 'brass', 'fabric', 'strap'): assert M.get(k), k
    named = {o.name: o for o in kit_objs if o and o.type == 'MESH'}
    pieces = []
    for o in [body] + list(named.values()):
        if o.name.startswith(cls + '_teamtape'): continue          # (at the shoulder: never in a first-person view)
        cut = arm_cut(o, rig, o.name + '_fpcut')
        if cut: pieces.append(cut)
    # no skin where a glove or a full sleeve covers it (smoothed, a glove shrinks a little, and the ring of skin kept
    # under every hem for the soldier's bending showed through between sleeve and glove)
    sk = next((o for o in pieces if o.name.startswith(cls + '_body')), None)
    if sk:
        g0 = {'tactical': 0.8, 'gauntlet': 0.58}.get(kit['gloves'])
        def covered(bn, t):
            if not bn: return False
            if bn.startswith(HANDISH): return g0 is not None
            if bn.startswith('lowerarm'): return (g0 is not None and t > g0 + (0.1 if kit['gloves'] == 'gauntlet' else 0.0)) or (kit['sleeves'] == 'full' and t < 0.86) or (kit['sleeves'] != 'full' and t < 0.36)   # (skin kept under a gauntlet's open top: without it, its turned-in hem showed through as a flap)
            return bn.startswith('upperarm')
        cov = [covered(bn, t) for bn, t in bone_dominance(sk, rig)]
        bm = bmesh.new(); bm.from_mesh(sk.data); bm.verts.ensure_lookup_table()
        bmesh.ops.delete(bm, geom=[f for f in bm.faces if all(cov[v.index] for v in f.verts)], context='FACES')
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
        bm.to_mesh(sk.data); bm.free()
        if not sk.data.polygons: pieces.remove(sk); bpy.data.objects.remove(sk); sk = None
    # two versions: the high one (skin and gloves smoothed a level, the seams, stitching, the watch's dial and bezel) is
    # only baked from; the low one (the cuts as they are, the kit thinned, the knuckle panel and the watch plain) is
    # what's drawn - the first had been drawn as it was, 47k triangles where the low one is ~12k
    high = []
    for o in pieces:
        h_ = o.copy(); h_.data = o.data.copy(); h_.name = o.name + '_hi'; link(h_); high.append(h_)
        mn = o.data.materials[0].name if o.data.materials and o.data.materials[0] else ''
        if mn.endswith(('_skin', '_glove')): subdivide(h_)
        elif not mn.endswith('_fabric'): decimate(o, 0.35)         # (elbow pads, cuff straps: their bevels live in the maps)
    def find(lst, pre): return next((o for o in lst if o.name.startswith(cls + pre)), None)
    lo_top, lo_gl, hi_gl = find(pieces, '_shirt'), find(pieces, '_gloves'), find(high, '_gloves')
    if kit['gloves'] == 'tactical' and hi_gl: high += fp_glove_detail(cls, rig, hi_gl, M); pieces += fp_glove_detail(cls, rig, lo_gl, M, low=True)
    if kit['gloves'] == 'gauntlet' and hi_gl: high += fp_gauntlet_detail(cls, rig, hi_gl, M); pieces += fp_gauntlet_detail(cls, rig, lo_gl, M, low=True)
    # the watch over whatever is outermost on the left wrist (found on the high version, so both lie the same)
    allsurf = bpy.data.objects.new(cls + '_fp_all', bpy.data.meshes.new(cls + '_fp_all'))
    bm = bmesh.new()
    for o in high: bm.from_mesh(o.data)
    bm.to_mesh(allsurf.data); bm.free(); link(allsurf)
    wsrc = lo_gl if kit['gloves'] == 'gauntlet' else lo_top if kit['sleeves'] == 'full' and lo_top else (sk or body)
    wb = bvh_of(allsurf)
    high += fp_watch(cls, rig, wsrc, wb, M); pieces += fp_watch(cls, rig, wsrc, wb, M, low=True)
    bpy.data.objects.remove(allsurf)
    hi = join_character(cls, high, rig); hi.name = cls + '_FPhi'
    ob = join_character(cls, pieces, rig); ob.name = cls + '_FP'
    bm = bmesh.new(); bm.from_mesh(ob.data)
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])   # (the caps' n-gons: tangents want triangles or quads)
    bm.to_mesh(ob.data); bm.free()
    pack_fp(ob, rig)
    print('FP', cls, 'drawn', sum(len(p.vertices) - 2 for p in ob.data.polygons), 'tris; baked from', sum(len(p.vertices) - 2 for p in hi.data.polygons), flush=True)
    return ob, hi

def decimate(o, ratio):
    """thinned (collapse) to `ratio` of its triangles, its weights kept"""
    m = o.modifiers.new('fp_dec', 'DECIMATE'); m.ratio = ratio
    return apply_mods(o, keep_armature=True)

def pack_fp(ob, rig):
    """the arms' own atlas: islands at an even density, the hands' (and the watch's) FP_HAND_BOOST times that"""
    me = ob.data
    fix_degenerate_uvs(ob)
    select_only(ob); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    me.uv_layers.active = me.uv_layers['atlas']
    bpy.ops.uv.select_all(action='SELECT'); bpy.ops.uv.average_islands_scale()
    bpy.ops.object.mode_set(mode='OBJECT')
    dom = bone_dominance(ob, rig)
    hand = [bool(bn) and (bn.startswith(HANDISH) or (bn.startswith('lowerarm') and t > 0.66)) for bn, t in dom]
    wat = next((v for k, v in FP_WATCH_AT.items() if ob.name.startswith(k + '_')), None)
    bm = bmesh.new(); bm.from_mesh(me); uvl = bm.loops.layers.uv['atlas']
    for f in bm.faces:
        k = FP_HAND_BOOST * FP_WATCH_BOOST if wat is not None and (f.calc_center_median() - wat).length < 0.026 else FP_HAND_BOOST if sum(hand[v.index] for v in f.verts) * 2 >= len(f.verts) else 1.0
        if k != 1.0:
            for l in f.loops: l[uvl].uv *= k
    bm.to_mesh(me); bm.free()
    select_only(ob); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.select_all(action='SELECT'); bpy.ops.uv.pack_islands(rotate=True, margin=0.003)
    bpy.ops.object.mode_set(mode='OBJECT')

def write_fp_only():
    """--stage fparms: each class's first-person arms (4d) built, baked and appended; every other byte of
    characters.bin (levels, clips) copied as it is. A class left out by --only keeps the arms it has."""
    path = os.path.join(OUT, 'characters')
    old = open(path + '.bin', 'rb').read(); man = json.load(open(path + '.json'))
    blob = bytearray(); nb = len(man['boneNames'])
    def keep(e, ref):   # one mesh's bytes onto the new blob
        vb, ib = old[e['vo']:e['vo'] + e['vc'] * 32], old[e['io']:e['io'] + e['ic'] * (4 if e['u32'] else 2)]
        while len(blob) % 4: blob.append(0)
        e['vo'] = len(blob); blob.extend(vb)
        while len(blob) % 4: blob.append(0)
        e['io'] = len(blob); blob.extend(ib)
    man['clips'] = {n: copy_clip(old, c, nb, blob) for n, c in man['clips'].items()}
    for cls, entry in man['classes'].items():
        for lod in entry['lods']: keep(lod, old)
        if 'clips' in entry: entry['clips'] = {n: copy_clip(old, c, len(c['bones']), blob) for n, c in entry['clips'].items()}
        if (ONLY and cls not in ONLY) or cls not in CLASSES:
            if 'fp' in entry and 'file' not in entry['fp']: keep(entry['fp'], old)   # (from before its own file)
            continue
        t0 = time.time()
        global WEAR_K; WEAR_K = FP_WEAR
        body, rig, cards, kit = build_class(cls)
        ob, hi = fp_arms(cls, body, rig, kit)
        bake_images(cls, ob, OUT, FP_TEX, cls + '_fp', high=hi)
        verts, index, nv = mesh_arrays(ob, [b['name'] for b in entry['bones']], entry['scale'])
        wide = nv > 65535
        # a file of its own, fetched with the maps the first time the class is drawn in first person (in
        # characters.bin, every player had downloaded every class's: ~2 MB); the bones it's weighted to in the
        # manifest, so the arms' animation is set up without it
        fb = bytearray(verts)
        while len(fb) % 4: fb.append(0)
        io = len(fb); fb += struct.pack(f'<{len(index)}{"I" if wide else "H"}', *index)
        with open(os.path.join(OUT, f'{cls}_fp.bin'), 'wb') as f_: f_.write(fb)
        used = sorted({verts[o + 24 + k] for o in range(0, len(verts), 32) for k in range(4) if verts[o + 28 + k] > 0})
        entry['fp'] = {'file': f'{cls}_fp.bin', 'vc': nv, 'io': io, 'ic': len(index), 'u32': wide, 'bones': used,
                       'albedo': f'{cls}_fp_albedo.webp', 'normal': f'{cls}_fp_normal.webp', **write_small(cls, OUT, cls + '_fp', FP_TEX // 2)}
        print('FPARMS', cls, 'verts', nv, 'tris', len(index) // 3, f'({time.time() - t0:.0f} s)', flush=True)
    with open(path + '.bin', 'wb') as f_: f_.write(blob)
    with open(path + '.json', 'w') as f_: json.dump(man, f_, separators=(',', ':'))
    print('WROTE fparms', len(blob) // 1024, 'KB', flush=True)

# ---------------------------------------------------------------- 5. animation clips
# Poses are written as rotations about ARMATURE axes (Blender: +X character's left, +Y back, +Z up), in degrees,
# applied in each bone's parent-relative rest frame: thigh -X swings the leg forward, calf +X bends the knee,
# spine +X leans forward, +Z twists left. 'L:' prefix = bone-local axes (fingers). 'pelvis@' = pelvis offset (m).
FPS = 30
def cyc(t, a, b, ph=0.0): return a + (b - a) * (0.5 - 0.5 * math.cos(2 * math.pi * (t + ph)))
def s(t, ph=0.0): return math.sin(2 * math.pi * (t + ph))

def smooth01(a, b, x):
    x = min(1.0, max(0.0, (x - a) / (b - a))); return x * x * (3 - 2 * x)

def pulse(u, c, w):
    d = ((u - c + 0.5) % 1.0) - 0.5
    return math.exp(-(d / w) ** 2)

def curve(u, keys):
    """periodic piecewise-smooth curve through (u, value) keys (u ascending in 0..1, first and last value equal)"""
    u %= 1.0
    for (u0, v0), (u1, v1) in zip(keys, keys[1:]):
        if u0 <= u <= u1:
            f = (u - u0) / (u1 - u0) if u1 > u0 else 0.0
            f = f * f * (3 - 2 * f)
            return v0 + (v1 - v0) * f
    return keys[-1][1]

def add(P, name, v):
    o = P.get(name, (0, 0, 0)); P[name] = (o[0] + v[0], o[1] + v[1], o[2] + v[2]); return P

def gait(t, fwd, back, knee, load, bob, lean, twist, sway=0.012, lst=3.0, spread=-6.0, toe=40.0, strike=12.0, flex=0.0):
    """one locomotion cycle (t 0..1, left heel strikes at 0, right at 0.5). Each leg: hip swings from `fwd` degrees of
    flexion at heel strike to `back` of extension at toe-off; the knee gives a little under load, then folds for the
    swing; the foot lands heel first, lies flat through stance, rolls onto the ball and toes off. The pelvis shifts
    over the standing leg, drops on the swinging side and turns with the stride; the spine and shoulders turn back
    against it so the head and the weapon stay on line."""
    P = {}
    pel = lean * 0.3
    for side, ph in (('l', 0.0), ('r', 0.5)):
        u = (t + ph) % 1.0
        hip = (fwd - back) / 2 + (fwd + back) / 2 * math.cos(2 * math.pi * u) + 0.1 * (fwd + back) / 2 * math.cos(4 * math.pi * u - 0.9)
        th = -hip
        kn = 4 + flex + load * pulse(u, 0.1, 0.09) + knee * pulse(u, 0.71, 0.15)   # (flex: knees kept soft through the stance)
        fa = curve(u, [(0, -strike), (0.1, 0), (0.34, 0), (0.54, toe), (0.67, toe * 0.4), (0.86, -strike * 0.3), (1.0, -strike)])   # foot against the ground
        sp = (-spread if side == 'l' else spread)   # negative spread brings the feet in under the body (the base mesh stands in an A-pose)
        P[f'thigh_{side}'] = (th - 2, sp, 0); P[f'calf_{side}'] = (kn, 0, 0)
        P[f'foot_{side}'] = (fa - (pel + th - 2 + kn), 0, 0)
        # the toes stay on the ground while the heel rises, then ease straight over the first part of the swing
        # (switched off at once at 0.64, they flicked 21-33 degrees in a frame at every toe-off)
        P[f'ball_{side}'] = (-max(0.0, fa) * 0.9 * smooth01(0.3, 0.36, u) * (1 - smooth01(0.6, 0.76, u)), 0, 0)
    c, sn = math.cos(2 * math.pi * t), s(t)
    P['pelvis'] = (pel, -lst * sn, -twist * c)
    # (the spine turns back exactly as far as the pelvis turned - its shares had added up to 1.15, the shoulders over-turned)
    P['spine_01'] = (lean * 0.35, lst * 0.6 * sn, twist * 0.3 * c); P['spine_02'] = (lean * 0.35, lst * 0.3 * sn, twist * 0.37 * c); P['spine_03'] = (lean * 0.3, 0, twist * 0.33 * c)
    P['neck_01'] = (-lean * 0.5, 0, -twist * 0.1 * c); P['head'] = (-lean * 0.4 + 0.8 * math.cos(4 * math.pi * t + 0.6), 0, -twist * 0.05 * c)
    P['clavicle_l'] = (0, -1.2 * pulse(t, 0.1, 0.12), 0); P['clavicle_r'] = (0, 1.2 * pulse(t, 0.6, 0.12), 0)
    P['pelvis@'] = (sway * sn, 0, -bob * (0.5 + 0.5 * math.cos(4 * math.pi * t)))
    return P

def loop_spline(u, keys):
    """periodic smooth curve through (u, value) keys (u ascending in 0..1, the curve wrapping from the last to the
    first): cubic Hermite with monotone tangents - no overshoot past a key, a key between a rise and a fall is the
    turning point (zero slope), and velocity carries smoothly through every other key (curve() eases to a stop at
    each key, which reads as a hitch mid-stride)"""
    n = len(keys)
    U = [keys[i % n][0] + (i // n) for i in range(-1, 2 * n + 1)]   # (the keys laid out over three periods: U[j + 1] is key j)
    V = [keys[i % n][1] for i in range(-1, 2 * n + 1)]
    u = keys[0][0] + (u - keys[0][0]) % 1.0
    j = next(j for j in range(1, 2 * n + 1) if U[j] <= u < U[j + 1])
    def slope(j):
        d0 = (V[j] - V[j - 1]) / max(1e-6, U[j] - U[j - 1]); d1 = (V[j + 1] - V[j]) / max(1e-6, U[j + 1] - U[j])
        return 0.0 if d0 * d1 <= 0 else 2 * d0 * d1 / (d0 + d1)   # (harmonic mean: monotone, Fritsch-Carlson)
    h = U[j + 1] - U[j]; f = (u - U[j]) / h; m0, m1 = slope(j), slope(j + 1)
    return ((2 * f ** 3 - 3 * f * f + 1) * V[j] + (f ** 3 - 2 * f * f + f) * h * m0
            + (-2 * f ** 3 + 3 * f * f) * V[j + 1] + (f ** 3 - f * f) * h * m1)


KNEE_REST = 6.5   # (the legs at rest are not straight: the knee bent 6.5 degrees)

# Euler(..., 'ZYX') is Rx @ Ry @ Rz: the leg's own turn (Z) first, then out to the side (Y), then forward (X) - and a
# bone's turn in the world is its parent's times its own (pose_to_basis), so the IK below is exact on this skeleton.
LEG_REST = {'pelvis': (0.0, -0.0063, 0.9291), 'hip': (0.1098, 0.0041, 0.9198), 'knee': (0.1482, -0.0294, 0.5114),
            'ankle': (0.1942, -0.0153, 0.0712), 'ball': (0.1972, -0.1423, 0.0082)}

# The gaits solved to a foot's path (path_gait, stride_gait) are keyed for each class on its own legs: author_actions
# calls use_legs with the class's rig first, which puts that class's joints in LEG_REST and its leg length against
# the first class's in LEG_K[0]; every length a gait is given (stride, reach, lift, the hips' drop) is in the first
# class's metres and scaled by it. Solved on the first class's legs for all, a planted foot held still only on the
# first class: the medic's, 11% shorter in the armature, crept and lunged through each stance (its pace anywhere
# between 3.4 and 5.5 m/s in one contact of the run)
LEG_REF = dict(LEG_REST); LEG_K = [1.0]
def _leg_len(R): return (Vector(R['knee']) - Vector(R['hip'])).length + (Vector(R['ankle']) - Vector(R['knee'])).length
def use_legs(rig):
    B = rig.data.bones
    for key, bone in (('pelvis', 'pelvis'), ('hip', 'thigh_l'), ('knee', 'calf_l'), ('ankle', 'foot_l'), ('ball', 'ball_l')):
        h = B[bone].head_local; LEG_REST[key] = (abs(h.x) if key != 'pelvis' else h.x, h.y, h.z)
    LEG_K[0] = _leg_len(LEG_REST) / _leg_len(LEG_REF)
    if abs(LEG_K[0] - 1) < 0.002 and all((Vector(LEG_REST[k_]) - Vector(LEG_REF[k_])).length < 2e-4 for k_ in LEG_REF):   # (the first class itself: the reference's own rounded numbers, so its clips stay as they were to the byte)
        LEG_REST.update(LEG_REF); LEG_K[0] = 1.0
    print('LEGS', ' '.join(f'{k} ({v[0]:.4f}, {v[1]:.4f}, {v[2]:.4f})' for k, v in LEG_REST.items()), f'k {LEG_K[0]:.4f}', flush=True)

def _rest(name, side):
    x, y, z = LEG_REST[name]; return Vector((x if side == 'l' else -x, y, z))

def _eul(v): return Euler(tuple(math.radians(a) for a in v), 'ZYX').to_matrix()

def _deg(M):
    e = M.to_euler('ZYX'); return (math.degrees(e.x), math.degrees(e.y), math.degrees(e.z))

def leg_ik(side, ankle, pelvis_rot, pelvis_off, leg_yaw, foot_rot):
    """the thigh, calf and foot turns (pose dict entries, degrees) that put this side's ankle at `ankle` (armature
    space) with the leg turned `leg_yaw` degrees about the vertical (the knee pointing that way: + to the left) and
    the foot's turn in the world `foot_rot` (a 3x3: its yaw and heel lift) - given the pelvis's own turn and offset.
    Returns (pose entries, knee bend in degrees, reached: whether the leg could get there)"""
    Dp = _eul(pelvis_rot)
    P0 = Vector(LEG_REST['pelvis'])
    hip = P0 + Vector(pelvis_off) + Dp @ (_rest('hip', side) - P0)
    a = Dp.inverted() @ (Vector(ankle) - hip)
    t0 = _rest('knee', side) - _rest('hip', side); s0 = _rest('ankle', side) - _rest('knee', side)
    def leg(kn): return t0 + Matrix.Rotation(math.radians(kn), 3, 'X') @ s0
    lo, hi = -6.0, 150.0   # (the knee as far as it straightens: -6 from rest is straight)
    reached = leg(lo).length >= a.length >= leg(hi).length
    for _ in range(40):
        mid = (lo + hi) / 2
        if leg(mid).length > a.length: lo = mid
        else: hi = mid
    kn = (lo + hi) / 2
    L1 = Matrix.Rotation(math.radians(leg_yaw), 3, 'Z') @ leg(kn)
    rho, phi = math.hypot(L1.x, L1.z), math.atan2(L1.z, L1.x)
    c = max(-1.0, min(1.0, a.x / rho)); d = math.acos(c)
    b = min((phi + d, phi - d), key=lambda v: abs(math.remainder(v, 2 * math.pi)))
    b = math.remainder(b, 2 * math.pi)
    M = Matrix.Rotation(b, 3, 'Y') @ L1
    ax = math.atan2(a.z, a.y) - math.atan2(M.z, M.y)
    thigh = Matrix.Rotation(ax, 3, 'X') @ Matrix.Rotation(b, 3, 'Y') @ Matrix.Rotation(math.radians(leg_yaw), 3, 'Z')
    Dc = Dp @ thigh @ Matrix.Rotation(math.radians(kn), 3, 'X')
    out = {f'thigh_{side}': _deg(thigh), f'calf_{side}': (kn, 0.0, 0.0), f'foot_{side}': _deg(Dc.inverted() @ foot_rot)}
    return out, kn + KNEE_REST, reached

def path_gait(t, way, frames, D, feet, lift, drop, bob, lean, tilt, yaw=0.0, roll=0.0, sway=0.0, ease=0.25, low_at=0.5, turn=0.0):
    """a cycle of travel `way` degrees to the soldier's left of straight ahead (90: to the left, +X; 180: backward,
    +Y; 45: ahead and to the left; 'left' and 'back' name those two), the left foot down at t = 0
    and the right at 0.5, each on the ground for D of the cycle. A planted foot moves at exactly the travel speed
    under the hips (so it stays where it was put when the clip plays at its speed, which this returns as well); in the
    air it's carried back to where it lands, lifted `lift` (m) and eased (`ease`: its speed at lift-off and landing as
    a share of the stance's). feet[side]: { 'at': (x, y) of the ball where it lands, armature m from the middle; 'R':
    the stance's length (m, along the travel); 'yaw': the foot turned, degrees (+ left); 'land': heel lift at landing,
    'off': at lift-off (degrees: landing on the ball, rolling down flat, rising on it to push off) }. The hips `drop`
    (m) down, lowest (`bob` lower) at `low_at` of each stance; the trunk `lean` forward, `tilt` of it in the pelvis;
    the pelvis turning `yaw` degrees each way with the stride (the spine turns it back: the shoulders stay square) and
    rolling `roll` (down on the side in the air), and turned `turn` degrees all the while (+ left; the spine turns that
    back too); `sway` (m) across with the steps. Returns (pose, speed m/s)"""
    T = frames / FPS
    a = math.radians({'left': 90.0, 'back': 180.0}.get(way, way))
    dirv = Vector((math.sin(a), -math.cos(a), 0.0))
    speed = feet['l']['R'] / (D * T)                              # (the first class's: every length below is the class's own, by LEG_K)
    k = LEG_K[0]; lift, drop, bob, sway = lift * k, drop * k, bob * k, sway * k
    st_c = math.cos(4 * math.pi * (t - low_at * D))               # (+1 at each stance's lowest point)
    side_ph = math.cos(2 * math.pi * (t - 0.5 * D))               # (+1 with the left foot down mid-stance)
    rot_ph = math.sin(2 * math.pi * (t - 0.5 * D))
    pel_rot = (tilt, roll * side_ph, yaw * rot_ph + turn)
    pel_off = (sway * side_ph, 0.0, -drop - bob * (0.5 + 0.5 * st_c))
    P = {'pelvis': pel_rot}
    fa = {}
    for side, ph in (('l', 0.0), ('r', 0.5)):
        F = feet[side]; u = (t + ph) % 1.0
        land = Vector((F['at'][0] * k, F['at'][1] * k, 0.0)); R = F['R'] * k
        off = land - dirv * R                                     # (where it lifts off)
        if u < D:                                                 # on the ground: the ball planted, moving with the ground
            f = u / D; ball = land + (off - land) * f; h = 0.0
            pitch = F['land'] * (1 - smooth01(0.0, 0.3, f)) + F['off'] * smooth01(0.55, 1.0, f)
        else:                                                     # in the air: back to where it lands next
            f = (u - D) / (1 - D)
            m = -ease * R / D * (1 - D)                           # (the ball's speed at each end, along the travel, per swing)
            h00, h10, h01, h11 = 2 * f ** 3 - 3 * f * f + 1, f ** 3 - 2 * f * f + f, -2 * f ** 3 + 3 * f * f, f ** 3 - f * f
            along = h00 * 0.0 + h10 * m + h01 * R + h11 * m       # (0 at lift-off, R at landing, travelling against the ground at both ends)
            ball = off + dirv * along
            h = lift * math.sin(math.pi * f) ** 1.3
            pitch = F['off'] * (1 - smooth01(0.0, 0.45, f)) + F['land'] * smooth01(0.6, 1.0, f)
        yawm = Matrix.Rotation(math.radians(F['yaw']), 3, 'Z')
        Rf = yawm @ Matrix.Rotation(math.radians(max(0.0, pitch)), 3, 'X')
        ball_w = Vector((ball.x, ball.y, LEG_REST['ball'][2] + h))
        ankle = ball_w + Rf @ (_rest('ankle', side) - _rest('ball', side))
        ent, knee, ok = leg_ik(side, ankle, pel_rot, pel_off, F['yaw'], Rf)
        P.update(ent)
        # (the toes kept flat on the ground as the heel rises, eased straight in the air and flat again to land on)
        P[f'ball_{side}'] = (-0.9 * max(0.0, pitch) * (1 if u < D else 1 - smooth01(0.0, 0.4, f) * (1 - smooth01(0.6, 1.0, f))), 0, 0)
        fa[side] = (knee, ok)
    trunk = lean - tilt
    tw = yaw * rot_ph + turn
    P['spine_01'] = (trunk * 0.35, -roll * 0.5 * side_ph, -tw * 0.35)
    P['spine_02'] = (trunk * 0.35, -roll * 0.3 * side_ph, -tw * 0.35)
    P['spine_03'] = (trunk * 0.3, -roll * 0.2 * side_ph, -tw * 0.3)
    P['neck_01'] = (-lean * 0.5, 0, 0); P['head'] = (-lean * 0.45 + 0.6 * st_c, 0, 0)
    P['pelvis@'] = pel_off
    P['_legs'] = fa
    return P, speed

def stride_gait(t, frames, speed, R, reach, width, toe, land, off, kick, lift, hips, lean, tilt, yaw, roll, sway, impact, ease=0.7, ease_off=0.3, strike=0.0, flat_at=0.2):
    """a running cycle straight ahead with the feet on a path (the left foot down at t = 0, the right at 0.5): each
    is on the ground while the body travels R (m) over it - so for D = R / (speed x the cycle's time) of the cycle,
    a runner's short contact - and while it's down its ball moves back under the hips at exactly `speed`, the legs
    solved to it (leg_ik). run_gait keyed the same cycle in joint angles: its thigh swung 28 degrees ahead to 15
    behind, which carried the foot 0.6 m while the body went 1.3, and the foot slid the rest. The ball lands `reach`
    ahead of the hips, `width` out from the middle, toed out `toe` degrees, the heel `land` degrees up (a
    forefoot strike), rolls flat, and the heel rises to `off` by lift-off. In the air the heel folds up toward the
    seat first (the ball `lift` m up a third of the way through, the foot pitched `kick` degrees: toes down and
    back), then the knee drives through and the foot reaches for the ground, travelling back at `ease` of the pace
    as it lands (it claws back: no braking scuff; `ease_off`: its share as it leaves the ground - the heel whips up,
    it doesn't trail on behind an overstretched leg). hips: (their height against standing as a foot lands and
    leaves, how much lower at mid-stance), m - a runner sits lower than he stands, since both ends of the stance
    are reached with the leg at a slant. The trunk leans `lean` (of it `tilt` in the pelvis), the pelvis
    turns `yaw` with the stride and drops `roll` on the swing side, the spine turning both back so the shoulders and
    the rifle stay square; each landing folds the trunk `impact` degrees, the neck taking it out. Returns (pose, D)"""
    T = frames / FPS; D = R / (speed * T)
    k = LEG_K[0]; R, reach, width, lift, sway = R * k, reach * k, width * k, lift * k, sway * k   # (the class's own legs: use_legs)
    # the hips' height: h0 as each foot lands and leaves, `dip` lower at mid-stance (a spring taking the weight and
    # giving it back), and on a body's own arc through the flight between - as high over h0 as leaving the ground at
    # the stance's own speed takes it, so the two curves meet without a corner. A runner's whole rise and fall is the
    # two together: ~8.5 cm at 5 m/s, ~6 cm sprinting (docs/human-motion.md). (A cosine from one height to another had
    # tied the top of the flight to what the landing leg can reach: 5 cm, and the body looked weightless)
    h0, dip = hips[0] * k, hips[1] * k
    rise = dip * math.pi * (0.5 - D) / (4 * D)
    uu = t % 0.5
    hz = h0 - dip * math.sin(math.pi * uu / D) if uu < D else h0 + rise * 4 * ((uu - D) / (0.5 - D)) * (1 - (uu - D) / (0.5 - D))
    st_c = math.cos(4 * math.pi * (t - 0.5 * D))                  # (+1 at each mid-stance)
    side_ph = math.cos(2 * math.pi * (t - 0.5 * D))               # (+1 with the left foot down mid-stance)
    rot_ph = math.sin(2 * math.pi * (t - 0.5 * D))
    load = impact * (0.5 + 0.5 * st_c) ** 2
    pel_rot = (tilt + 0.3 * load, roll * side_ph, yaw * rot_ph)
    pel_off = (sway * side_ph, 0.0, hz)
    P = {'pelvis': pel_rot}
    fa = {}
    for side, ph, sg in (('l', 0.0, 1.0), ('r', 0.5, -1.0)):
        u = (t + ph) % 1.0
        land_p = Vector((width * sg, -reach, 0.0)); off_p = land_p + Vector((0.0, R, 0.0))   # (the ball's place on the ground as the foot lands and as it leaves; ahead is -Y)
        yawm = Matrix.Rotation(math.radians(toe * sg), 3, 'Z')
        a_b = _rest('ankle', side) - _rest('ball', side)           # (the ball to the ankle, and to the heel's point of contact, as walk_gait)
        h_b = Vector((a_b.x, a_b.y * 1.36, 0.0)); a_h = a_b - h_b
        z0 = LEG_REST['ball'][2]
        # strike > 0: heel first, the toes that many degrees up, the foot lowered flat about the heel over the first
        # `flat_at` of the stance - a booted soldier under a load, not a track runner up on his toes
        ball_strike = land_p + yawm @ h_b + yawm @ Matrix.Rotation(math.radians(-strike), 3, 'X') @ (-h_b) if strike > 0 else land_p
        if u < D:
            f = u / D; spot = land_p + (off_p - land_p) * f
            if strike > 0 and f < flat_at:
                pitch = -strike * (1 - smooth01(0.0, flat_at, f) ** 0.8)
                Rf = yawm @ Matrix.Rotation(math.radians(pitch), 3, 'X')
                ankle = Vector((spot.x, spot.y, z0)) + yawm @ h_b + Rf @ a_h
            else:
                pitch = (land * (1 - smooth01(0.0, 0.28, f)) if strike <= 0 else 0.0) + off * smooth01(0.3, 1.0, f) ** 1.25   # (the heel coming up from a third of the way through: later and sharper, the toes bent 33 degrees in one frame)
                Rf = yawm @ Matrix.Rotation(math.radians(max(0.0, pitch)), 3, 'X')
                ankle = Vector((spot.x, spot.y, z0)) + Rf @ a_b
        else:
            f = (u - D) / (1 - D)
            Lf = off_p.y - ball_strike.y                           # (how far the ball is carried forward against the hips)
            m0, m1 = -ease_off * R / D * (1 - D), -ease * R / D * (1 - D)   # (the ball's speed over the swing at each end: back, against the ground)
            h10, h01, h11 = f ** 3 - 2 * f * f + f, -2 * f ** 3 + 3 * f * f, f ** 3 - f * f
            y = off_p.y - (h10 * m0 + h01 * Lf + h11 * m1)
            h = max(0.0, loop_spline(f, [(0.0, 0.0), (0.16, 0.6 * lift), (0.34, lift), (0.58, 0.5 * lift), (0.82, 0.16 * lift)]))
            h += max(0.0, hz - h0) * smooth01(0.55, 0.75, f)   # (coming down to land, the foot comes down with the body: the hips are still over their landing height, and a foot already at the ground would be out of the leg's reach)
            h += ball_strike.z * smooth01(0.7, 1.0, f)          # (and the toes are up as the heel comes down)
            pitch = key_spline(f, [(0.0, off), (0.2, kick), (0.42, 0.8 * kick), (0.68, 0.3 * kick), (0.9, land + 3.0 if strike <= 0 else -0.6 * strike), (1.0, land if strike <= 0 else -strike)])
            Rf = yawm @ Matrix.Rotation(math.radians(pitch if strike > 0 else max(0.0, pitch)), 3, 'X')
            ankle = Vector((land_p.x, y, z0 + h)) + Rf @ a_b
        ent, knee, ok = leg_ik(side, ankle, pel_rot, pel_off, toe * sg, Rf)
        P.update(ent)
        # (the toes flat on the ground as the heel rises, straight again in the air)
        P[f'ball_{side}'] = (-0.9 * min(55.0, max(0.0, pitch)) * (1 if u < D else 1 - smooth01(0.0, 0.3, f)), 0, 0)
        fa[side] = (knee, ok)
    trunk = lean - tilt
    tw = yaw * rot_ph
    P['spine_01'] = (trunk * 0.3 + 0.25 * load, -roll * 0.5 * side_ph, -tw * 0.35)
    P['spine_02'] = (trunk * 0.35 + 0.3 * load, -roll * 0.3 * side_ph, -tw * 0.35)
    P['spine_03'] = (trunk * 0.35 + 0.15 * load, -roll * 0.2 * side_ph, -tw * 0.3)
    P['neck_01'] = (-lean * 0.45 - 0.5 * load, 0, 0); P['head'] = (-lean * 0.4 - 0.5 * load, 0, 0)
    P['clavicle_l'] = (0, -1.2 * load / max(1e-6, impact), 0); P['clavicle_r'] = (0, 1.2 * load / max(1e-6, impact), 0)
    P['pelvis@'] = pel_off
    P['_legs'] = fa
    return P, D

def key_spline(x, keys):
    """a smooth curve through (x, value) keys (x ascending), held at its ends: cubic Hermite with monotone tangents
    (no overshoot past a key, a key between a rise and a fall a turning point) - loop_spline without the wrap"""
    if x <= keys[0][0]: return keys[0][1]
    if x >= keys[-1][0]: return keys[-1][1]
    j = next(j for j in range(len(keys) - 1) if keys[j][0] <= x < keys[j + 1][0])
    def sec(i): return (keys[i + 1][1] - keys[i][1]) / max(1e-6, keys[i + 1][0] - keys[i][0])
    def slope(i):
        if i == 0: return sec(0)
        if i == len(keys) - 1: return sec(i - 1)
        d0, d1 = sec(i - 1), sec(i)
        return 0.0 if d0 * d1 <= 0 else 2 * d0 * d1 / (d0 + d1)
    h = keys[j + 1][0] - keys[j][0]; f = (x - keys[j][0]) / h; m0, m1 = slope(j), slope(j + 1)
    return ((2 * f ** 3 - 3 * f * f + 1) * keys[j][1] + (f ** 3 - 2 * f * f + f) * h * m0
            + (-2 * f ** 3 + 3 * f * f) * keys[j + 1][1] + (f ** 3 - f * f) * h * m1)

def walk_gait(t, frames, speed, R, reach, width, toe, strike, off, lift, hips, lean, tilt, yaw, roll, sway, flat_at=0.16, ease=0.5):
    """a walking cycle straight ahead with the feet on a path, and a foot that works as one: the heel comes down
    first, `strike` degrees of toes-up, and the foot is lowered flat about it over the first `flat_at` of the stance;
    then it stands flat while the body passes over; then the heel rises about the ball, to `off` degrees by the time
    the toes leave. Heel and ball both stay where they're put while they carry the weight, moving back under the hips
    at exactly `speed`: the stance lasts while the body travels R (m) over it. `reach`: how far ahead of the hips the
    ball's place on the ground is as the heel strikes. In the air the foot is carried through low (`lift` m at the
    ball) and the toes come up to land on the heel again. A walker vaults over the standing leg: the hips are highest
    at mid-stance and lowest with both feet down (hips: those two heights against standing, m), swaying `sway` over
    the standing foot, the pelvis dropping `roll` on the swing side and turning `yaw` with the stride, the spine
    turning both back. gait() keyed the walk in joint angles, and its feet never held one pace. Returns (pose, D)"""
    T = frames / FPS; D = R / (speed * T)
    k = LEG_K[0]; R, reach, width, lift, sway = R * k, reach * k, width * k, lift * k, sway * k   # (the class's own legs: use_legs)
    low, high = hips[0] * k, hips[1] * k
    up_c = math.cos(4 * math.pi * (t - 0.5 * D))                  # (+1 at each mid-stance: the top of the vault)
    side_ph = math.cos(2 * math.pi * (t - 0.5 * D))               # (+1 with the left foot down mid-stance)
    rot_ph = math.sin(2 * math.pi * (t - 0.5 * D))
    pel_rot = (tilt, roll * side_ph, yaw * rot_ph)
    pel_off = (sway * side_ph, 0.0, low + (high - low) * (0.5 + 0.5 * up_c))
    P = {'pelvis': pel_rot}
    fa = {}
    for side, ph, sg in (('l', 0.0, 1.0), ('r', 0.5, -1.0)):
        u = (t + ph) % 1.0
        yawm = Matrix.Rotation(math.radians(toe * sg), 3, 'Z')
        a_b = _rest('ankle', side) - _rest('ball', side)           # (the ball to the ankle, and to the heel's point of contact: under the ankle's back edge, at the ball's height)
        h_b = Vector((a_b.x, a_b.y * 1.36, 0.0)); a_h = a_b - h_b
        land_p = Vector((width * sg, -reach, 0.0)); off_p = land_p + Vector((0.0, R, 0.0))   # (the ball's place on the ground at heel strike and at toe-off; ahead is -Y)
        z0 = LEG_REST['ball'][2]
        down = Matrix.Rotation(math.radians(-strike), 3, 'X')
        ball_strike = land_p + yawm @ h_b + yawm @ down @ (-h_b)   # (where the ball is as the heel strikes: toes up, about the heel)
        if u < D:
            f = u / D; spot = land_p + (off_p - land_p) * f
            if f < flat_at:                                       # on the heel, the foot coming down flat
                pitch = -strike * (1 - smooth01(0.0, flat_at, f) ** 0.8)
                Rf = yawm @ Matrix.Rotation(math.radians(pitch), 3, 'X')
                ankle = Vector((spot.x, spot.y, z0)) + yawm @ h_b + Rf @ a_h
            else:                                                 # flat, then up onto the ball
                pitch = off * smooth01(0.5, 1.0, f) ** 1.4
                Rf = yawm @ Matrix.Rotation(math.radians(pitch), 3, 'X')
                ankle = Vector((spot.x, spot.y, z0)) + Rf @ a_b
        else:
            f = (u - D) / (1 - D)
            L = off_p.y - ball_strike.y                           # (how far the ball is carried forward against the hips)
            m0, m1 = -0.3 * R / D * (1 - D), -ease * R / D * (1 - D)
            h10, h01, h11 = f ** 3 - 2 * f * f + f, -2 * f ** 3 + 3 * f * f, f ** 3 - f * f
            y = off_p.y - (h10 * m0 + h01 * L + h11 * m1)
            h = key_spline(f, [(0.0, 0.0), (0.22, 0.7 * lift), (0.45, lift), (0.72, 0.55 * lift), (1.0, ball_strike.z)])
            pitch = key_spline(f, [(0.0, off), (0.25, 0.75 * off), (0.55, 0.12 * off), (0.8, -0.6 * strike), (1.0, -strike)])
            Rf = yawm @ Matrix.Rotation(math.radians(pitch), 3, 'X')
            ankle = Vector((off_p.x + (ball_strike.x - off_p.x) * f, y, z0 + h)) + Rf @ a_b
        ent, knee, ok = leg_ik(side, ankle, pel_rot, pel_off, toe * sg, Rf)
        P.update(ent)
        P[f'ball_{side}'] = (-0.9 * min(45.0, max(0.0, pitch)) * (1 if u < D else 1 - smooth01(0.0, 0.3, f)), 0, 0)
        fa[side] = (knee, ok)
    trunk = lean - tilt
    tw = yaw * rot_ph
    P['spine_01'] = (trunk * 0.35, -roll * 0.5 * side_ph, -tw * 0.35)
    P['spine_02'] = (trunk * 0.35, -roll * 0.3 * side_ph, -tw * 0.35)
    P['spine_03'] = (trunk * 0.3, -roll * 0.2 * side_ph, -tw * 0.3)
    P['neck_01'] = (-lean * 0.5, 0, 0); P['head'] = (-lean * 0.45, 0, 0)
    P['pelvis@'] = pel_off
    P['_legs'] = fa
    return P, D

# the patrol walk (walk_gait): 1.6 m/s at 129 steps a minute, each foot down for 0.5 s, the hips rising and falling 4.6 cm
WALK = dict(frames=28, speed=1.6, R=0.80, reach=0.42, width=0.085, toe=7, strike=14, off=50, lift=0.07, hips=(-0.05, -0.004),
            lean=5, tilt=3, yaw=5, roll=4, sway=0.02, ease=0.2)

def walk_clip():
    """the walk's clip entry, its left foot's stance centred where the walking band's other gaits have theirs"""
    frames = WALK['frames']; D = walk_gait(0.0, **WALK)[1]; off = GAIT_MID['walk'] - D / 2
    def fn(t):
        P, _ = walk_gait((t - off) % 1.0, **WALK)
        return {k: v for k, v in P.items() if k != '_legs'}
    return (frames, True, WALK['speed'], fn)

# the forward run and sprint (stride_gait): contacts of 0.18 s and 0.12 s, as a runner's at those paces
STRIDE = {
    'run': dict(frames=21, speed=5.0, R=0.82, reach=0.36, width=0.075, toe=6, land=0, off=72, kick=95, lift=0.32, hips=(-0.045, 0.04), lean=12, tilt=8, yaw=7, roll=4, sway=0.012, impact=3.0, ease=0.25, ease_off=0.1, strike=9),
    'sprint': dict(frames=16, speed=7.4, R=0.84, reach=0.37, width=0.06, toe=4, land=1, off=72, kick=110, lift=0.40, hips=(-0.052, 0.03), lean=20, tilt=12, yaw=8, roll=4, sway=0.008, impact=3.5, ease=0.25, ease_off=0.1),
}

def stride_clip(name, band='run'):
    """a clip entry (frames, loop, speed, sampler) for stride_gait, its left foot's stance centred where the band's
    other gaits have theirs (GAIT_MID): the game blends them at one phase"""
    spec = STRIDE[name]; frames = spec['frames']
    D = stride_gait(0.0, **spec)[1]
    off = GAIT_MID[band] - D / 2
    def fn(t):
        P, _ = stride_gait((t - off) % 1.0, **spec)
        return {k: v for k, v in P.items() if k != '_legs'}
    return (frames, True, spec['speed'], fn)

def strafe_feet(lead_at, trail_at, R, lead_y, trail_y, lead_yaw, trail_yaw, land, off):
    """moving left: the left foot leads, landing `lead_at` out (m from the middle, + left) and the right trails,
    landing at `trail_at`; both with `R` of stance; their y (+ behind), yaws and heel lifts"""
    return {'l': {'at': (lead_at, lead_y), 'R': R, 'yaw': lead_yaw, 'land': land, 'off': off},
            'r': {'at': (trail_at, trail_y), 'R': R, 'yaw': trail_yaw, 'land': land, 'off': off}}

def diag_feet(way, R, reach, w, legs, land, off):
    """travelling `way` degrees off ahead: each foot on a line along the travel, the left one `w` to the left of the
    middle and the right one `w` to the right (straight across, so neither line runs further back than the other, and
    they never cross), landing `reach` along it and lifting off R further back; both legs turned `legs` degrees (+ left)
    by the hips' own rotation"""
    a = math.radians(way); d = Vector((math.sin(a), -math.cos(a)))
    return {side: {'at': (d.x * reach + w * sg, d.y * reach), 'R': R, 'yaw': legs, 'land': land, 'off': off} for side, sg in (('l', 1), ('r', -1))}

# the diagonals (to the left; mirrored to the right): each foot keeps to its own line along the travel, the legs
# turned toward it at the hips (ahead) or away from it (backing off, so the backpedal runs along them), the pelvis a
# few degrees with them and the spine turning that back - blending the straight and sideways gaits instead had
# shortened the legs between their two reaches and the feet hung in the air
DIAG = {
    'walk_f': dict(way=45, frames=24, D=0.55, feet=diag_feet(45, 0.56, 0.24, 0.10, 18, 4, 18), lift=0.08, drop=0.07, bob=0.015,
                   lean=6, tilt=4, yaw=3, roll=2.0, turn=6),
    'walk_b': dict(way=135, frames=24, D=0.58, feet=diag_feet(135, 0.48, 0.20, 0.12, -12, 14, 6), lift=0.07, drop=0.07, bob=0.012,
                   lean=8, tilt=3, roll=2.0, turn=-6),
    'run_f': dict(way=45, frames=18, D=0.30, feet=diag_feet(45, 0.70, 0.29, 0.11, 22, 10, 26), lift=0.15, drop=0.11, bob=0.035,
                  lean=11, tilt=7, yaw=4, roll=2.5, ease=0.15, turn=6),
    'run_b': dict(way=135, frames=18, D=0.30, feet=diag_feet(135, 0.70, 0.30, 0.12, -12, 22, 12), lift=0.13, drop=0.10, bob=0.03,
                  lean=13, tilt=3, roll=2.0, ease=0.15, turn=-8),
    'crouch_f': dict(way=45, frames=20, D=0.50, feet=diag_feet(45, 0.60, 0.27, 0.15, 10, 6, 22), lift=0.11, drop=0.30, bob=0.02,
                     lean=36, tilt=15, yaw=3, roll=1.5, ease=0.15, turn=6),
    'crouch_b': dict(way=135, frames=20, D=0.50, feet=diag_feet(135, 0.50, 0.22, 0.155, -8, 14, 10), lift=0.09, drop=0.32, bob=0.015,
                     lean=34, tilt=12, roll=1.5, ease=0.15, turn=-6),
}

# the side-steps (moving left; strafe_r mirrors them, half a cycle on, so the left foot is down at the same point in every gait):
# walk - the lead foot reaches out (~25 degrees of abduction), the trail closes to it without crossing (the ankles
#   ~15 cm apart at the closest), the trail a little ahead of the lead (a staggered stance: they never meet);
# run - a crossover: the trail leg crosses in front of the lead each step, the lead passing behind it, the feet
#   turned a little toward the travel by the hips (not the spine); short contacts, a flight between, the hips low
STRAFE = {
    'walk': dict(frames=20, D=0.48, feet=strafe_feet(0.41, -0.07, 0.33, 0.06, -0.08, 14, 6, 6, 14), lift=0.09, drop=0.065, bob=0.015,
                 lean=6, tilt=4, yaw=2, roll=2.0),
    'run': dict(frames=18, D=0.27, feet=strafe_feet(0.46, 0.17, 0.63, 0.10, -0.12, 20, 4, 12, 26), lift=0.16, drop=0.075, bob=0.035,
                lean=10, tilt=6, yaw=4, roll=2.5, ease=0.15),
}
# the backpedal: short quick steps on the balls of the feet, the hips low, leaning a little into it (the run reversed
# drove its knees up high in front, and the walk reversed lifted its toes as each foot left the ground)
BACK = {
    'walk': dict(frames=24, D=0.58, feet={'l': {'at': (0.13, 0.10), 'R': 0.42, 'yaw': 6, 'land': 16, 'off': 4},
                                          'r': {'at': (-0.13, 0.10), 'R': 0.42, 'yaw': -6, 'land': 16, 'off': 4}},
                 lift=0.07, drop=0.05, bob=0.012, lean=8, tilt=3, roll=2.0),
    'run': dict(frames=18, D=0.27, feet={'l': {'at': (0.12, 0.20), 'R': 0.70, 'yaw': 5, 'land': 22, 'off': 12},
                                         'r': {'at': (-0.12, 0.20), 'R': 0.70, 'yaw': -5, 'land': 22, 'off': 12}},
                lift=0.13, drop=0.07, bob=0.03, lean=14, tilt=3, roll=2.0, ease=0.15),
}
# crouched (the game's crouch moves at 2.6 m/s, too fast for a side-step that never crosses): low over bent knees, the
# trunk hunched forward, the trail leg crossing in front as in the run; the crouched backpedal short-stepped under it
CROUCH_SIDE = dict(frames=20, D=0.42, feet=strafe_feet(0.34, 0.03, 0.40, 0.10, -0.14, 8, 0, 8, 22), lift=0.11, drop=0.29, bob=0.02,
                   lean=34, tilt=14, yaw=3, roll=1.5, ease=0.15)
# the crouched advance, straight ahead: as the crouched diagonals, the feet on their own lines (crouch_gait keyed its legs
# to a path by the first class's lengths alone, and its feet kept no one pace: 2.9 m/s under a clip played at 2.6)
CROUCH_FWD = dict(way=0, frames=20, D=0.42, feet=diag_feet(0, 0.72, 0.36, 0.14, 0, 6, 22), lift=0.12, drop=0.28, bob=0.04,
                  lean=38, tilt=16, yaw=4, roll=2.5, ease=0.15)
CROUCH_BACK = dict(frames=20, D=0.5, feet={'l': {'at': (0.15, 0.10), 'R': 0.48, 'yaw': 6, 'land': 14, 'off': 10},
                                          'r': {'at': (-0.15, 0.10), 'R': 0.48, 'yaw': -6, 'land': 14, 'off': 10}},
                   lift=0.09, drop=0.33, bob=0.015, lean=34, tilt=12, roll=1.5, ease=0.15)

# where in the cycle each band's forward gait has its left foot planted, the middle of it (measured on its frames: the
# ball within 2.5 cm of its lowest): the strafes and backpedals are laid on the cycle so theirs is there too, since
# the game blends them at one phase toward a diagonal - a foot planted in one and in the air in the other floats
GAIT_MID = {'walk': 0.235, 'run': 0.205, 'crouch': 0.30}

def side_clip(way, spec, band, mirror=False):
    """a clip entry (frames, loop, speed, sampler) for path_gait, its left foot's stance centred on GAIT_MID[band];
    mirror: to the right (the right foot leads, half a cycle on)"""
    sp = {k: v for k, v in spec.items() if k not in ('frames', 'way')}; frames = spec['frames']; way = spec.get('way', way)
    off = GAIT_MID[band] - spec['D'] / 2
    def fn(t):
        P, _ = path_gait((t - off + (0.5 if mirror else 0.0)) % 1.0, way, frames, **sp)
        P = {k: v for k, v in P.items() if k != '_legs'}
        return mirror_pose(P) if mirror else P
    return (frames, True, path_gait(0.0, way, frames, **sp)[1], fn)

def stand(breath=0.0, crouch=0.0):
    P = {'thigh_l': (-2, 3.5, 0), 'thigh_r': (3, -3.5, 0), 'calf_l': (5, 0, 0), 'calf_r': (4, 0, 0), 'foot_l': (-3, 0, 0), 'foot_r': (-4, 0, 0),
         'spine_02': (2 + breath, 0, 0), 'spine_03': (1 + breath * 0.6, 0, 0), 'pelvis@': (0, 0, -0.012 * breath)}
    return P

def alive(P, t, breath=1.5, sway=1.0, look=1.0):
    """what a still body still does over an 8 s loop: breathe (two breaths), shift its weight, look around"""
    br = s(t * 2); sw = s(t) * sway; lk = (s(t, 0.13) + 0.5 * s(t * 2, 0.4)) * look
    add(P, 'spine_02', (breath * br, 0, 0)); add(P, 'spine_03', (breath * 0.6 * br, 0, 0))
    add(P, 'clavicle_l', (0, -0.9 * br, 0)); add(P, 'clavicle_r', (0, 0.9 * br, 0))
    add(P, 'pelvis', (0, -1.4 * sw, 1.2 * s(t, 0.2) * sway)); add(P, 'spine_01', (0, 1.0 * sw, 0))
    add(P, 'thigh_l', (0, 0.8 * sw, 0)); add(P, 'thigh_r', (0, 0.8 * sw, 0))
    add(P, 'neck_01', (0, 0, 2.5 * lk)); add(P, 'head', (0.8 * s(t * 2, 0.3), 0, 4.0 * lk))
    o = P.get('pelvis@', (0, 0, 0)); P['pelvis@'] = (o[0] + 0.012 * sw, o[1], o[2] - 0.004 * breath * br - 0.003 * abs(sw))
    return P

def crouch_pose(t=None, walk=False):
    """low tactical crouch: weight on the balls of the feet, left foot forward; walk: a ducking stride"""
    if walk:
        P = gait(t, 26, 8, 60, 6, 0.03, 22, 6, sway=0.012, lst=2.0, spread=-2, toe=20, strike=2)
        for side in ('l', 'r'):
            th, sp, _ = P[f'thigh_{side}']; P[f'thigh_{side}'] = (th - 62, sp, 0)
            kn, _, _ = P[f'calf_{side}']; P[f'calf_{side}'] = (kn * 0.6 + 82, 0, 0)
            P[f'foot_{side}'] = (-20 + kn * 0.1, 0, 0); P[f'ball_{side}'] = (0, 0, 0)
        P['pelvis@'] = (P['pelvis@'][0], 0.02, -0.42 + P['pelvis@'][2])
        return P
    return {'thigh_l': (-78, -8, 0), 'calf_l': (95, 0, 0), 'foot_l': (-18, 0, 0),
            'thigh_r': (-38, 6, 0), 'calf_r': (118, 0, 0), 'foot_r': (-52, 0, 0), 'ball_r': (-40, 0, 0),
            'pelvis': (8, 0, 0), 'spine_01': (8, 0, 0), 'spine_02': (7, 0, 0), 'spine_03': (4, 0, 0), 'neck_01': (-10, 0, 0), 'head': (-8, 0, 0),
            'pelvis@': (0, 0.05, -0.44)}

def prone_pose(t=None):
    """lying on the belly along -Y: body pitched forward 90 deg about the pelvis, head raised; crawl: knees drawn up
    alternately, hips shimmy"""
    P = {'pelvis': (88, 0, 0), 'spine_01': (-4, 0, 0), 'spine_02': (-6, 0, 0), 'spine_03': (-8, 0, 0), 'neck_01': (-38, 0, 0), 'head': (-28, 0, 0),
         'thigh_l': (2, -12, 0), 'thigh_r': (2, 12, 0), 'calf_l': (8, 0, 0), 'calf_r': (8, 0, 0), 'foot_l': (55, 0, 0), 'foot_r': (55, 0, 0),
         'pelvis@': (0, 0.0, -0.78)}
    if t is not None:
        for side, ph in (('l', 0.0), ('r', 0.5)):
            u = 0.5 + 0.5 * s(t, ph)
            P[f'thigh_{side}'] = (2 - 32 * u, (-12 - 26 * u) if side == 'l' else (12 + 26 * u), 0)
            P[f'calf_{side}'] = (8 + 70 * u, 0, 0)
        P['pelvis'] = (88, 0, 6 * s(t)); P['spine_02'] = (-6, 0, -5 * s(t))
    return P

def pose_spline(f, keys):
    """a pose from (f, pose) keys (f ascending): every bone's every axis on a smooth curve through its values
    (key_spline: velocity carried through the keys, no stop at each as blend_pose between neighbours makes)"""
    names = set().union(*(P for _, P in keys))
    return {n: tuple(key_spline(f, [(u, P.get(n, (0, 0, 0))[a]) for u, P in keys]) for a in range(3)) for n in names}

def to_prone_pose(f):
    """going to ground from a crouch (and, played backwards, getting up): forward onto the knees with the trunk coming
    down over them, the legs shot out behind and the hips lowered, the chest set down last. The game plays it a frame
    for each share of the way down the soldier is (characters.js animate: proneT), in place of cross-fading the crouch
    with the lying pose - halfway between those the thighs hung straight down from hips a foot off the ground, and
    the feet went 36 cm into it. Put on the ground like any lying clip (GROUND: lie)"""
    knees = {'pelvis': (52, 0, 0), 'spine_01': (2, 0, 0), 'spine_02': (0, 0, 0), 'spine_03': (-2, 0, 0), 'neck_01': (-24, 0, 0), 'head': (-18, 0, 0),
             'thigh_l': (-66, -9, 0), 'thigh_r': (-58, 9, 0), 'calf_l': (96, 0, 0), 'calf_r': (100, 0, 0), 'foot_l': (38, 0, 0), 'foot_r': (42, 0, 0),
             'pelvis@': (0, -0.16, -0.55)}                        # (on both knees, the shins along the ground behind, the trunk half down)
    out = {'pelvis': (78, 0, 0), 'spine_01': (-2, 0, 0), 'spine_02': (-5, 0, 0), 'spine_03': (-7, 0, 0), 'neck_01': (-34, 0, 0), 'head': (-24, 0, 0),
           'thigh_l': (6, -12, 0), 'thigh_r': (-10, 12, 0), 'calf_l': (14, 0, 0), 'calf_r': (30, 0, 0), 'foot_l': (52, 0, 0), 'foot_r': (50, 0, 0),
           'pelvis@': (0, -0.06, -0.70)}                          # (the legs out behind, one a beat after the other; the hips a hand off the ground)
    return pose_spline(f, [(0.0, crouch_pose()), (0.4, knees), (0.74, out), (1.0, prone_pose())])

def jump_pose(f):
    """f 0..1 of the flight (the game picks it from the vertical speed: ~0.2 rising off the ground, 0.45 the top,
    ~0.9 coming down fast): a stride jump - off the ground the left knee drives up and the right leg trails long from
    the push, toes pointed; both fold up under the body over the top; then they reach down for the ground, the left
    a little ahead, knees soft to take the landing; the trunk leans into the take-off and squares up in the air"""
    def k(keys): return curve(min(0.99999, max(0.0, f)), keys)   # (curve wraps 1 back to 0: the last frame had snapped to the first key)
    # (keys are the hip's flexion - the thigh forward - and the knee's bend; each shin kept within ~35 degrees of
    # hanging straight down, so the legs never fold back under him as if kneeling in the air: written as extension
    # by mistake, the thighs had swung 65-77 degrees behind him and a foot rose to 1.2 m)
    return {'thigh_l': (-k([(0, 45), (0.2, 55), (0.45, 62), (0.7, 40), (1, 24)]), -2, 0),
            'calf_l': (k([(0, 60), (0.2, 70), (0.45, 80), (0.7, 50), (1, 24)]), 0, 0),
            'foot_l': (k([(0, 10), (0.45, 10), (0.8, -4), (1, -8)]), 0, 0),
            'thigh_r': (-k([(0, -5), (0.2, 8), (0.45, 48), (0.7, 28), (1, 12)]), 2, 0),
            'calf_r': (k([(0, 30), (0.2, 45), (0.45, 72), (0.7, 45), (1, 20)]), 0, 0),
            'foot_r': (k([(0, 40), (0.2, 30), (0.45, 15), (0.8, 0), (1, -5)]), 0, 0),
            'ball_r': (k([(0, -10), (0.3, 0), (1, 0)]), 0, 0),
            'pelvis': (k([(0, 8), (0.45, 4), (1, 6)]), 0, k([(0, -6), (0.45, 0), (1, 0)])),
            'spine_01': (k([(0, 6), (0.45, 2), (1, 4)]), 0, k([(0, 3), (0.45, 0), (1, 0)])), 'spine_02': (k([(0, 6), (0.45, 3), (1, 5)]), 0, k([(0, 3), (0.45, 0), (1, 0)])),
            'neck_01': (-k([(0, 7), (0.45, 3), (1, 6)]), 0, 0), 'head': (-k([(0, 5), (0.45, 2), (1, 5)]), 0, 0)}

def settle(f, hit=0.62):
    """collapse timing: e takes the body to the ground by `hit` the way a fall does - slow while the knees give, then
    faster and faster, landing at full speed (it had eased in and slowed into the ground, which looked soft); then a
    sharp jolt back off the ground and still within a quarter of the rest. k = knees giving way"""
    u = min(1.0, f / hit)
    e = u * u * (0.35 + 0.65 * u)          # (slope 0 at the start, the steepest at the landing)
    b = max(0.0, (f - hit) / (1 - hit))
    bounce = 0.11 * math.sin(min(1.0, b * 4) * math.pi) * (1 - min(1.0, b * 4)) if f > hit else 0.0
    return e, smooth01(0.0, 1 / 2.6, f), bounce   # (the knees' give eased in over a few frames: at full speed from the first, it bent them 25-50 degrees in one frame once the feet were kept on the ground)

# Every death opens on the hit (death_layer): the game cuts into it (a 0.15 s blend, main.js), and the first pose
# comes within two frames with no wind-up - the chest and hips knocked along the shot, the head whipping a beat after
# it - then the knees give and the body goes down as before (settle). The arms leave the rifle where they held it,
# fly with the hit and fall limp after the body, landing on the ground beside it: at rest the elbows are bent forward,
# and lying on the back that had left both forearms standing up off the ground.
HOLD_ARMS = (((-30, 60, -30), (30, 0, 15)), ((10, 60, 20), (-30, 0, -45)))   # (left, right: (upper arm, forearm)) where the rifle held them: the left hand on the handguard, the right at the grip
DEATH_ARMS = {   # kind: (fling, end) for each arm, armature degrees (upper arm: -x forward, -y out from the side; forearm: +x +z straighten the elbow)
    'front': (((-50, -25, -10), (15, 0, 10)), ((-30, 15, 15), (-5, 0, -5)),               # flung forward as the chest is knocked back from under them (the left up, the right less),
              ((12, -38, 8), (38, 0, 36)), ((32, -30, 8), (38, 0, 36))),                   # lying out on the ground either side, elbows soft
    'back':  (((38, -35, 18), (5, 0, 30)), ((30, -25, 12), (10, 0, 22)),                   # thrown back behind the body,
              ((-20, -15, 0), (40, 0, 40)), ((-28, -25, 0), (40, 0, 40))),                 # face down: along the sides, a little out, on the ground
    'side':  (((-50, 15, -25), (-10, 0, -10)), ((-25, -70, 5), (10, 0, 10)),           # struck on the right: the left arm swung across, the right thrown up and out,
              ((-15, 72, 0), (8, 0, 8)), ((-30, 66, 0), (22, 0, 22))),                     # on the left side: the under arm along the ground ahead of the chest, the upper draped over in front
    # (on the side the under arm's 'out' is down: raised from the side it went half a metre into the ground)
}

def hit_curve(f, rise=0.05, fade=0.38, at=0.0):
    """the hit: up to full within `rise` (fast first, eased into it: no wind-up), held a moment, gone by `fade`"""
    if f <= at: return 0.0
    u = min(1.0, (f - at) / rise)
    return (1 - (1 - u) ** 2) * (1 - smooth01(at + rise, fade, f))

def death_layer(P, f, kind, knock=(0.0, 0.07, 0.0), arch=-12.0, lean=0.0, whip=-18.0, arms=None):
    """the hit and the arms over a death's own body (P): knock = the hips' shove (armature metres: x to the left, y
    back), arch = the chest's pitch from it (- back), lean = its sideways bend, whip = the head's snap a beat later
    (it overshoots the chest and comes back). The arms: from the hold, flung, then limp onto the ground after the
    body (eased in over 0.28..0.9: they land last, as loose limbs do)"""
    i = hit_curve(f); h = hit_curve(f, 0.06, 0.48, at=0.035)
    o = P.get('pelvis@', (0, 0, 0)); P['pelvis@'] = (o[0] + knock[0] * i, o[1] + knock[1] * i, o[2] + knock[2] * i)
    add(P, 'spine_02', (arch * 0.55 * i, lean * 0.5 * i, 0)); add(P, 'spine_03', (arch * 0.45 * i, lean * 0.5 * i, 0))
    add(P, 'neck_01', (whip * 0.4 * h, -lean * 0.3 * h, 0)); add(P, 'head', (whip * 0.6 * h, -lean * 0.4 * h, 0))
    add(P, 'clavicle_l', (0, -7 * i, 0)); add(P, 'clavicle_r', (0, 7 * i, 0))   # (the shoulders jerk up with it)
    fl_l, fl_r, end_l, end_r = arms or DEATH_ARMS[kind]
    fl = smooth01(0.01, 0.2, f); ea = smooth01(0.28, 0.9, f)   # (loose: flung a beat after the trunk is hit, over ~8 frames - over two they snapped 60-80 degrees a frame)
    for (hold, fling, end, side) in ((HOLD_ARMS[0], fl_l, end_l, 'l'), (HOLD_ARMS[1], fl_r, end_r, 'r')):
        if side == 'r': hold, fling, end = (tuple(mirror_rot(v) for v in x) for x in (hold, fling, end))   # (all given as a left arm)
        for j, bone in enumerate(('upperarm_', 'lowerarm_')):
            a = tuple(x + (y - x) * fl for x, y in zip(hold[j], fling[j]))
            P[bone + side] = tuple(x + (y - x) * ea for x, y in zip(a, end[j]))
    return P

def death_pose(f):
    """shot from in front: knocked back, a half step back on the right foot, the knees buckle and the body goes over
    backwards onto the ground, rolling a little onto its side, the head lolling over"""
    e, k, bn = settle(f)
    stp = math.sin(math.pi * smooth01(0.06, 0.34, f)) * (1 - e)          # (the right foot thrown back to catch him - too late)
    P = {'pelvis': (-82 * e + 40 * bn, 0, 12 * e), 'spine_01': (-8 * e, 0, -4 * e), 'spine_02': (-6 * e, 4 * e, 0), 'neck_01': (20 * e - 60 * bn, 0, 14 * e), 'head': (15 * e, 0, 22 * e),
            'thigh_l': (-60 * k + 50 * e, -10 * e, 0), 'calf_l': (80 * k - 50 * e, 0, 0), 'thigh_r': (-30 * k + 40 * e + 16 * stp, 14 * e, 0), 'calf_r': (90 * k - 70 * e + 28 * stp, 0, 0),
            'foot_l': (30 * e, 0, 0), 'foot_r': (20 * e, 0, 0),
            'pelvis@': (0, 0.25 * e, -0.82 * e - 0.25 * k * (1 - e) + 0.5 * bn * 0.1)}
    return death_layer(P, f, 'front')

def death_fwd_pose(f):
    """shot from behind: drops to the knees, pitches onto the face, arms caught under and beside the body"""
    e, k, bn = settle(f, 0.68)
    kneel = math.sin(min(1.0, f / 0.5) * math.pi) if f < 0.5 else 0.0      # on the knees half-way down (** 0.8 had started it infinitely fast: 50 degrees in a frame)
    P = {'pelvis': (84 * e - 30 * bn, 6 * e, -12 * e), 'spine_01': (6 * kneel - 4 * e, 0, 6 * e), 'spine_02': (10 * kneel - 5 * e, 0, 5 * e), 'spine_03': (-6 * e, 0, 0),
            'neck_01': (-12 * e + 30 * bn, 0, 20 * e), 'head': (-10 * e, 0, 38 * e),
            'thigh_l': (-70 * kneel - 4 * e, -3 * e, 0), 'calf_l': (105 * kneel + 14 * e, 0, 0), 'thigh_r': (-55 * kneel + 3 * e, 5 * e, 3 * e), 'calf_r': (100 * kneel + 30 * e, 0, 0),
            'foot_l': (50 * e, 0, 0), 'foot_r': (45 * e, 0, 0),
            'pelvis@': (0, -0.3 * e, -0.84 * e - 0.3 * kneel * (1 - e))}
    # (shoved from behind: the hips driven forward and the back arched, the head thrown back; the arms along the sides
    # at the end - the left swung under the chest had propped the body 11 cm up)
    return death_layer(P, f, 'back', knock=(0.0, -0.08, 0.0), arch=-14.0, whip=-16.0)

def death_drop_pose(f):
    """shot in the head standing (main.js deathFall): no shove, no arch - the legs go at once and he drops where he
    stands onto his knees, folds forward and goes down onto his face, the head lolling, the arms falling limp from the
    rifle rather than flung. death_fwd's fall to the same end, the knees going sooner and nearly in place"""
    e, k, bn = settle(f, 0.62)
    kneel = math.sin(min(1.0, f / 0.42) * math.pi) if f < 0.42 else 0.0   # (on the knees by 0.21, out from under him by 0.42: death_fwd's by 0.25 / 0.5)
    P = {'pelvis': (84 * e - 30 * bn, 6 * e, -12 * e), 'spine_01': (8 * kneel - 4 * e, 0, 6 * e), 'spine_02': (12 * kneel - 5 * e, 0, 5 * e), 'spine_03': (-6 * e, 0, 0),
         'neck_01': (14 * kneel - 12 * e + 30 * bn, 0, 20 * e), 'head': (10 * kneel - 10 * e, 0, 38 * e),
         'thigh_l': (-70 * kneel - 4 * e, -3 * e, 0), 'calf_l': (105 * kneel + 14 * e, 0, 0), 'thigh_r': (-55 * kneel + 3 * e, 5 * e, 3 * e), 'calf_r': (100 * kneel + 30 * e, 0, 0),
         'foot_l': (50 * e, 0, 0), 'foot_r': (45 * e, 0, 0),
         'pelvis@': (0, -0.16 * e, -0.84 * e - 0.34 * kneel * (1 - e))}
    # (the arms from the rifle's hold straight to lying along his sides: no fling, a dead man's arms just fall)
    return death_layer(P, f, 'back', knock=(0.0, 0.0, 0.0), arch=0.0, whip=6.0, arms=(HOLD_ARMS[0], HOLD_ARMS[1], DEATH_ARMS['back'][2], DEATH_ARMS['back'][3]))

def death_side_pose(f):
    """spun by the hit: staggers, sinks at the knees, then topples onto the left side - the tip-over comes late and
    fast (sinking first keeps the feet on the ground; tipping from standing height had swung them up), landing hard,
    knees drawn up"""
    _, _, bn = settle(f, 0.66)
    stag = math.sin(min(1.0, f / 0.4) * math.pi) if f < 0.4 else 0.0
    sink = 1 - (1 - min(1.0, f / 0.42)) ** 2                        # down at the knees
    u = max(0.0, (f - 0.2) / 0.46); u = min(1.0, u)
    e = u * u * (0.35 + 0.65 * u)                                     # the topple, gathering speed to the ground at 0.66
    bend = sink * (1 - e)
    # (on the side squarely, the knees less drawn up: rolled 82 with them folded, the knees went under the body and
    # propped it 20 cm up. The spine's turn had been left inside this comment, so the trunk never bent as it fell)
    P = {'pelvis': (-10 * stag + 6 * e, 90 * e - 25 * bn, 22 * e + 10 * stag), 'spine_01': (10 * e + 8 * bend, -8 * e, -6 * e), 'spine_02': (12 * e + 10 * stag, -6 * e, -5 * e), 'spine_03': (8 * e, 0, 0),
            'neck_01': (6 * e, -16 * e + 24 * bn, 0), 'head': (8 * e, -14 * e, 12 * e),
            'thigh_l': (-22 * e - 50 * bend, 0, 0), 'calf_l': (42 * e + 95 * bend, 0, 0), 'thigh_r': (-12 * e - 40 * bend, 8 * e, 0), 'calf_r': (30 * e + 85 * bend, 0, 0),
            'foot_l': (30 * e - 25 * bend, 0, 0), 'foot_r': (28 * e - 25 * bend, 0, 0),
            'pelvis@': (0.28 * e, 0.05 * e, -0.8 * e - 0.4 * bend)}
    # (struck on the right: the hips knocked to the left, the trunk bent back over them, the head snapping after)
    return death_layer(P, f, 'side', knock=(0.07, 0.02, 0.0), arch=-4.0, lean=-12.0, whip=-10.0)

def mirror_pose(P):
    """the pose mirrored left to right (across the armature's X = 0 plane): _l and _r bones swap, rotations about Y
    and Z change sign, the pelvis moves to the other side"""
    out = {}
    for n, v in P.items():
        if n == 'pelvis@': out[n] = (-v[0], v[1], v[2]); continue
        m = n[:-2] + '_r' if n.endswith('_l') else n[:-2] + '_l' if n.endswith('_r') else n
        out[m] = v if v[0] == 'L' else (v[0], -v[1], -v[2])
    return out

def blend_pose(A, B, w):
    """A eased toward B by w (per bone, per axis; a bone in one only counts as rest in the other)"""
    out = {}
    for n in set(A) | set(B):
        a, b = A.get(n, (0, 0, 0)), B.get(n, (0, 0, 0))
        if a[0] == 'L' or b[0] == 'L': out[n] = b if w >= 0.5 else a; continue
        out[n] = tuple(x + (y - x) * w for x, y in zip(a, b))
    return out

def death_side_r_pose(f):
    """spun the other way: down on the right side (death_side mirrored)"""
    return mirror_pose(death_side_pose(f))

def death_blast_pose(f):
    """a blast in front: lifted off the feet and thrown back about a metre, arms and legs flung forward of the body as
    it goes, landing on the back at ~0.45 and settling sprawled"""
    e, k, bn = settle(f, 0.45)
    air = math.sin(math.pi * min(1.0, f / 0.45)) if f < 0.45 else 0.0      # 0 -> 1 -> 0 while airborne
    back = 1 - (1 - min(1.0, f / 0.5)) ** 2                                   # how far back it has been thrown
    lift = 0.6 * air
    P = {'pelvis': (-84 * e - 22 * air + 40 * bn, 0, 14 * e), 'spine_01': (-14 * air - 6 * e, 0, -6 * e), 'spine_02': (-10 * air - 4 * e, 5 * e, 0),
            'spine_03': (-6 * air, 0, 0), 'neck_01': (34 * air + 14 * e - 50 * bn, 0, 0), 'head': (18 * air + 10 * e, 0, -26 * e),
            'thigh_l': (-55 * air - 14 * e, -16 * e - 8 * air, 0), 'calf_l': (70 * air + 24 * e, 0, 0),
            'thigh_r': (-38 * air - 4 * e, 20 * e + 8 * air, 0), 'calf_r': (55 * air + 12 * e, 0, 0),
            'foot_l': (25 * e, 0, 0), 'foot_r': (30 * e, 0, 0),
            'pelvis@': (0.06 * e, 1.15 * back, -0.82 * e + lift + 0.05 * bn)}
    # (the arms flung forward of the body by the air rushing past, then sprawled out either side)
    return death_layer(P, f, 'front', knock=(0.0, 0.0, 0.0), arch=-16.0, whip=-24.0,
                       arms=(((-60, -40, -30), (-35, 0, -15)), ((-45, -30, -25), (-30, 0, -10)), ((10, -55, 6), (36, 0, 34)), ((18, -40, 14), (26, 0, 28))))

def death_crouch_pose(f):
    """shot while crouched: the knees stay bent, the body folds forward and tips over onto the left shoulder"""
    e, k, bn = settle(f, 0.58)
    end = {**death_fwd_pose(1.0), 'thigh_l': (-70, -10, 10), 'calf_l': (110, 0, 0), 'thigh_r': (-50, 14, 18), 'calf_r': (115, 0, 0)}
    end['pelvis'] = (15, 90, 8); end['thigh_l'] = (-45, -10, 10); end['thigh_r'] = (-35, 14, 18); end['calf_l'] = (80, 0, 0); end['calf_r'] = (70, 0, 0); end['pelvis@'] = (0.18, -0.2, -0.82)   # (rolled onto the left side, as death_side: at 26 degrees the folded legs went through the floor, and lifting them swung the shins up)
    P = blend_pose(crouch_pose(), end, e)
    P['neck_01'] = (P['neck_01'][0] + 20 * bn, P['neck_01'][1], P['neck_01'][2])
    return death_layer(P, f, 'side', knock=(0.0, 0.05, 0.0), arch=-10.0, whip=-14.0)

def death_prone_pose(f):
    """shot lying down: a jolt through the back, then the head drops and turns to the side, the body rolls a little
    onto one hip and the legs go slack"""
    e, k, bn = settle(f, 0.5)
    jolt = math.sin(math.pi * min(1.0, f / 0.24)) ** 2 if f < 0.24 else 0.0   # (squared: it eases out, no pop as it ends)
    end = {'pelvis': (88, 6, 0), 'spine_01': (2, 0, 0), 'spine_02': (2, 0, 4), 'spine_03': (0, 0, 0), 'neck_01': (4, 0, 0), 'head': (14, 0, 38),
           'thigh_l': (2, -12, 0), 'thigh_r': (4, 12, 0), 'calf_l': (22, 0, 0), 'calf_r': (12, 0, 0), 'foot_l': (66, 0, 0), 'foot_r': (62, 0, 0),   # (rolled 6 and spread 12, not 14 and 16-18: a knee went under and propped the body 17 cm)
           'upperarm_l': (-10, -25, -6), 'lowerarm_l': (26, 0, 26), 'upperarm_r': (-14, 30, 4), 'lowerarm_r': (24, 0, -24),   # (along the sides, a little out, not under the chest; elbows eased straight)
           'pelvis@': (0.04, 0.0, -0.82)}
    P = blend_pose(prone_pose(), end, e)
    P['spine_02'] = (P['spine_02'][0] - 14 * jolt, P['spine_02'][1], P['spine_02'][2])
    P['neck_01'] = (P['neck_01'][0] - 12 * jolt, 0, 0)
    return P

def ramp(f, a, b):
    return max(0.0, min(1.0, (f - a) / (b - a)))

def ease_bump(f, a, b):
    """0 -> 1 -> 0 over a..b, at rest at both ends (sin squared): sin alone left at full speed, and the hips dropped
    8 cm in a move's first frame"""
    return math.sin(math.pi * ramp(f, a, b)) ** 2

def vault_pose(f):
    """over a low wall as a hurdler goes over (shared/sim.js plays the path: the feet up level with the top by 0.45 of
    the move, down to the landing, on at a jog; the hands stay on the rifle, so nothing is planted on the wall): the
    left knee drives up and the trunk attacks the wall, the left leg reaches over the top as the right folds up and
    out to the side, knee out, clear of it; the left reaches down for the landing while the right pulls through in
    front, and he lands running on the left with a dip at the knee"""
    def k(keys): return curve(min(0.99999, max(0.0, f)), keys)   # (curve wraps 1 back to 0: the last frame had snapped to the first key)
    lean = k([(0, 6), (0.18, 22), (0.45, 26), (0.75, 14), (1, 10)])
    return {'thigh_l': (-k([(0, 20), (0.15, 85), (0.4, 92), (0.6, 70), (0.82, 30), (1, 12)]), -4, 0),
            'calf_l': (k([(0, 30), (0.15, 105), (0.4, 50), (0.6, 30), (0.82, 22), (0.9, 42), (1, 30)]), 0, 0),
            'foot_l': (k([(0, 20), (0.15, 10), (0.45, -6), (0.82, -8), (1, 0)]), 0, 0),
            'thigh_r': (-k([(0, -12), (0.15, -10), (0.4, 52), (0.6, 64), (0.82, 72), (1, 48)]), k([(0, 0), (0.18, 0), (0.42, 40), (0.65, 26), (0.85, 6), (1, 0)]), k([(0, 0), (0.2, 0), (0.42, 26), (0.7, 10), (1, 0)])),
            'calf_r': (k([(0, 30), (0.15, 40), (0.4, 104), (0.6, 100), (0.82, 90), (1, 72)]), 0, 0),   # (the trail knee folded within its range: 118 had bent it to 140)
            'foot_r': (k([(0, 30), (0.15, 40), (0.4, 20), (0.8, 10), (1, 12)]), 0, 0),
            'pelvis': (lean * 0.45, k([(0, 0), (0.3, 0), (0.45, -8), (0.7, -4), (1, 0)]), k([(0, 0), (0.25, 0), (0.45, 12), (0.75, 4), (1, 0)])),
            'spine_01': (lean * 0.2, 0, -k([(0, 0), (0.25, 0), (0.45, 5), (0.75, 2), (1, 0)])), 'spine_02': (lean * 0.2, k([(0, 0), (0.45, 5), (1, 0)]), -k([(0, 0), (0.25, 0), (0.45, 4), (0.75, 1), (1, 0)])),
            'spine_03': (lean * 0.15, 0, -k([(0, 0), (0.25, 0), (0.45, 3), (0.75, 1), (1, 0)])),
            'neck_01': (-lean * 0.5, 0, 0), 'head': (-lean * 0.4, 0, 0),
            'pelvis@': (0, 0.02, -k([(0, 0.06), (0.12, 0.02), (0.3, 0.16), (0.45, 0.32), (0.62, 0.22), (0.85, 0.1), (0.92, 0.16), (1, 0.08)]))}

def brake_pose(f):
    """stopping from a run (f 0..1 of ~0.45 s; played in place while the sim slows him, animate's one-shot): the lead
    (left) leg plants out ahead, heel first, the knee bending to take his way as the body passes over it, the trunk
    tipped back against it and coming up; the trail leg comes through and sets down beside it, and he stands, knees
    soft. In place, so the planted foot moves back under him as he goes on over it"""
    def k(keys): return curve(min(0.99999, max(0.0, f)), keys)
    lean = k([(0, 6), (0.2, -6), (0.5, -11), (0.8, -3), (1, 2)])   # (+ forward: back against the stop, then up)
    return {'thigh_l': (-k([(0, 32), (0.2, 36), (0.55, 16), (0.85, 6), (1, 4)]), -3, 0),
            'calf_l': (k([(0, 12), (0.2, 18), (0.5, 36), (0.8, 18), (1, 8)]), 0, 0),
            'foot_l': (k([(0, -14), (0.22, -6), (0.5, 6), (1, 2)]), 0, 0),
            'thigh_r': (-k([(0, -22), (0.25, -12), (0.55, 22), (0.8, 10), (1, 3)]), 3, 0),
            'calf_r': (k([(0, 55), (0.25, 72), (0.55, 58), (0.8, 22), (1, 8)]), 0, 0),
            'foot_r': (k([(0, 22), (0.45, 12), (0.8, 2), (1, 2)]), 0, 0),
            'pelvis': (lean * 0.45, 0, 0), 'spine_01': (lean * 0.2, 0, 0), 'spine_02': (lean * 0.2, 0, 0), 'spine_03': (lean * 0.15, 0, 0),
            'neck_01': (-lean * 0.5, 0, 0), 'head': (-lean * 0.4, 0, 0),
            'pelvis@': (0, 0.0, -k([(0, 0.05), (0.22, 0.07), (0.5, 0.11), (0.8, 0.05), (1, 0.025)]))}

def push_pose(f):
    """a standing start (f 0..1 of ~0.4 s, animate's one-shot): a small load - knees in, the trunk tipping forward -
    then the drive: the left leg straightening behind him and pushing off the ball, the right knee driving through
    and up, the trunk leaning into the pace and easing off as the run takes over"""
    def k(keys): return curve(min(0.99999, max(0.0, f)), keys)
    lean = k([(0, 4), (0.2, 14), (0.5, 18), (1, 10)])
    return {'thigh_l': (-k([(0, 4), (0.2, 10), (0.55, -18), (1, -14)]), -2, 0),
            'calf_l': (k([(0, 10), (0.2, 22), (0.55, 10), (0.85, 30), (1, 40)]), 0, 0),
            'foot_l': (k([(0, 2), (0.2, -4), (0.55, 28), (1, 20)]), 0, 0),
            'thigh_r': (-k([(0, 4), (0.2, 12), (0.55, 52), (0.85, 46), (1, 38)]), 2, 0),
            'calf_r': (k([(0, 10), (0.2, 24), (0.55, 85), (0.85, 60), (1, 40)]), 0, 0),
            'foot_r': (k([(0, 2), (0.3, 6), (0.55, 18), (1, 10)]), 0, 0),
            'pelvis': (lean * 0.45, 0, 0), 'spine_01': (lean * 0.2, 0, 0), 'spine_02': (lean * 0.2, 0, 0), 'spine_03': (lean * 0.15, 0, 0),
            'neck_01': (-lean * 0.5, 0, 0), 'head': (-lean * 0.4, 0, 0),
            'pelvis@': (0, 0.0, -k([(0, 0.025), (0.2, 0.07), (0.55, 0.03), (1, 0.05)]))}

def mantle_pose(f):
    """up onto a ledge (the sim lifts him over 0..0.7 and moves him on over 0.4..1; the hands stay on the rifle): a
    deep crouch and an explosive push, the legs running up the wall as he's driven up, the trunk thrown forward over
    the top, the right knee up onto it, the left leg swung up under him, and standing tall on it at the end"""
    def k(keys): return curve(min(0.99999, max(0.0, f)), keys)   # (curve wraps 1 back to 0: the last frame had snapped to the first key)
    lean = k([(0, 10), (0.12, 28), (0.4, 18), (0.65, 34), (0.85, 20), (1, 4)])
    # (the left leg hangs, or pushes on the wall in front, until it swings up under him at the end: folded up
    # behind him it had looked like kneeling in the air)
    return {'thigh_l': (-k([(0, 70), (0.12, 75), (0.25, 20), (0.38, 45), (0.55, 25), (0.7, 15), (0.82, 45), (0.92, 30), (1, 6)]), -2, 0),
            'calf_l': (k([(0, 95), (0.12, 105), (0.25, 40), (0.38, 70), (0.55, 45), (0.7, 35), (0.82, 85), (0.92, 55), (1, 8)]), 0, 0),
            'foot_l': (k([(0, -10), (0.25, 30), (0.4, 0), (0.6, 25), (0.9, 0), (1, 0)]), 0, 0),
            'thigh_r': (-k([(0, 45), (0.12, 50), (0.25, 70), (0.38, 15), (0.55, 85), (0.75, 95), (0.9, 60), (1, 4)]), 4, 0),
            'calf_r': (k([(0, 90), (0.12, 100), (0.25, 100), (0.38, 35), (0.55, 112), (0.75, 118), (0.9, 70), (1, 8)]), 0, 0),
            'foot_r': (k([(0, -20), (0.25, 0), (0.38, 30), (0.55, -5), (0.9, 0), (1, 0)]), 0, 0),
            'pelvis': (lean * 0.45, 0, 0), 'spine_01': (lean * 0.2, 0, 0), 'spine_02': (lean * 0.2, 0, 0), 'spine_03': (lean * 0.15, 0, 0),
            'neck_01': (-lean * 0.5, 0, 0), 'head': (-lean * 0.4, 0, 0),
            'pelvis@': (0, 0.04 * ease_bump(f, 0.5, 1.0), -k([(0, 0.32), (0.12, 0.38), (0.25, 0.1), (0.4, 0.16), (0.6, 0.3), (0.78, 0.4), (0.9, 0.2), (1, 0.0)]))}

def slide_pose(f):
    """sliding on (f 0..1 of the slide): dropped onto the left hip out of the sprint, the left leg out in front nearly
    straight with the heel skimming, the right folded under it, the trunk leaning back with the head up and the rifle
    level; in hard over the first tenth (a dip as he drops), out over the last fifth, up onto the right foot"""
    k = smooth01(0.0, 0.16, f) * (1 - smooth01(0.8, 1.0, f))
    drop = ease_bump(f, 0.04, 0.2)                                        # (the drop onto the hip: a jolt through the trunk)
    up = ease_bump(f, 0.78, 1.0)                                          # (getting up: the right foot planted, weight forward over it)
    tuck = math.sin(math.pi * f / 0.3) if f < 0.3 else 0.0                # (the lead knee comes up as he drops, then reaches out: swung out straight it went
                                                                          # through the floor, and lifting it flipped the knee 122 degrees in a frame)
    return {'pelvis': (-34 * k + 8 * up, 8 * k, 12 * k), 'spine_01': (12 * k + 4 * drop + 8 * up, 0, -4 * k), 'spine_02': (12 * k + 5 * drop + 8 * up, 0, -5 * k), 'spine_03': (8 * k + 3 * drop, 0, -3 * k),
            'neck_01': (6 * k - 4 * drop, 0, -2 * k), 'head': (6 * k - 3 * drop, 0, -2 * k),
            'thigh_l': (-46 * k - 10 * up - 50 * tuck, -8 * k, 0), 'calf_l': (10 * k + 30 * up + 80 * tuck, 0, 0), 'foot_l': (-14 * k, 0, 0),   # (the lead leg sloping down to the heel on the ground: at 66 it stuck out level, the heel 30 cm up)
            'thigh_r': (-4 * k - 40 * up, 14 * k, 8 * k), 'calf_r': (108 * k - 20 * up, 0, 0), 'foot_r': (30 * k - 20 * up, 0, 0),
            'pelvis@': (0, 0.12 * k, -0.62 * k - 0.04 * drop + 0.1 * up)}

# arms (left side; the right mirrored): a rider's hang by the sides with the hands on the thighs; a driver's reach
# forward to the rim at ten to two (the game's IK puts the hands on the wheel; these are the fallback and the lab's)
SIT_ARM = [(0, 34, -14), (0, 0, -40)]
DRIVE_ARM = [(-40, 22, -18), (0, 0, -32)]
def mirror_rot(v):
    return (v[0], -v[1], -v[2])

def sit_pose(t=0.0):
    """riding in a vehicle: knees apart, feet braced flat on the floor, slouched a little into the seat back, the
    body rocking with the ride"""
    rock = s(t * 2); swy = s(t, 0.3)
    P = {'thigh_l': (-86, -13, 0), 'thigh_r': (-84, 11, 0), 'calf_l': (80, 0, 0), 'calf_r': (74, 0, 0), 'foot_l': (12, 0, 0), 'foot_r': (16, 0, 0),
         'pelvis': (-8, 1.2 * swy, 0), 'spine_01': (5, -0.8 * swy, 0), 'spine_02': (5 + 0.8 * rock, -0.6 * swy, 0), 'spine_03': (2 + 0.5 * rock, 0, 0),
         'neck_01': (-2, 0.6 * swy, 2.5 * s(t, 0.6)), 'head': (-1 + 0.8 * rock, 0.5 * swy, 5 * s(t, 0.55)),
         'upperarm_l': SIT_ARM[0], 'lowerarm_l': SIT_ARM[1], 'upperarm_r': mirror_rot(SIT_ARM[0]), 'lowerarm_r': mirror_rot(SIT_ARM[1]),
         'pelvis@': (0, 0.05, -0.38 - 0.004 * rock)}
    return P

def drive_pose(t=0.0):
    """at the wheel: upright, leaning in, right foot forward on the pedal, arms out to the rim (the game puts the
    hands on the wheel by IK; these arm angles are the fallback and the first-person view)"""
    rock = s(t * 2); swy = s(t, 0.3)
    return {'thigh_l': (-80, -15, 0), 'thigh_r': (-74, 9, 0), 'calf_l': (86, 0, 0), 'calf_r': (52, 0, 0), 'foot_l': (6, 0, 0), 'foot_r': (30, 0, 0),
            'pelvis': (-3, 1.0 * swy, 0), 'spine_01': (4, -0.7 * swy, 0), 'spine_02': (5 + 0.7 * rock, -0.5 * swy, 0), 'spine_03': (3, 0, 0),
            'neck_01': (-5, 0, 2 * s(t, 0.6)), 'head': (-4 + 0.6 * rock, 0, 3 * s(t, 0.55)),
            'upperarm_l': DRIVE_ARM[0], 'lowerarm_l': DRIVE_ARM[1], 'upperarm_r': mirror_rot(DRIVE_ARM[0]), 'lowerarm_r': mirror_rot(DRIVE_ARM[1]),
            'pelvis@': (0, 0.05, -0.38 - 0.004 * rock)}

AIM = {'hips': -28.0, 'off': (0.0, -0.045, -0.055), 'lean': 9.0, 'side': 8.0,                  # the hips turned (- to his right), moved and tipped
       'l': ((0.11, -0.27), -6.0, 18.0), 'r': ((-0.15, 0.26), -46.0, -16.0),             # each ankle (armature x, y), its foot's way (degrees, - to his right) and its knee's (from the hips')
       'spine': ((3, 0, 0), (4, 0, 0), (3, 0, 0)), 'neck': (-5, 0, 11), 'head': (-7, 0, 17)}
def aim_pose():
    """standing to fire, right-handed (the user's reference, pose 4): the left foot ahead, pointing at the target, its knee
    driven over it; the right back and turned out; the hips turned to his right so the left shoulder leads and the
    right has the stock, the trunk leaning into the gun, the head turned back to the sights. (The hips had been turned
    the other way, 22 degrees to his left, the feet side by side 70 cm apart and both pointing off to the left.)
    The game turns the shoulders further (main.js A.blade)"""
    k = LEG_K[0]; A = AIM; pel = (A['lean'], A['side'], A['hips']); off = tuple(v * k for v in A['off'])
    P = {'pelvis': pel, 'pelvis@': off, 'neck_01': A['neck'], 'head': A['head']}
    for n, v in zip(('spine_01', 'spine_02', 'spine_03'), A['spine']): P[n] = v
    for side in ('l', 'r'):
        (x, y), toe, knee = A[side]
        ent, _, ok = leg_ik(side, (x * k, LEG_REST['ankle'][1] + y * k, LEG_REST['ankle'][2]), pel, off, knee, Matrix.Rotation(math.radians(toe), 3, 'Z'))
        P.update(ent)
    return P

# ---- actions as clips of their own (docs/polish-plan.md 1e): the game plays each over the stance from the action's own
# timing (characters.js animate: p.act / p.actU, p.working / p.toolK); the hands stay the IK's (the knife, the thing set
# down, the wrench), so these key the legs, hips, trunk and head
# down on the right knee, the left foot forward flat with its shin upright, the trunk bowed over the ground ahead and the
# head down to it (the right shin along the ground behind, its toes tucked)
KNEEL = {'thigh_l': (-84, -6, 0), 'calf_l': (86, 0, 0), 'foot_l': (-6, 0, 0),
         'thigh_r': (6, 8, 0), 'calf_r': (108, 0, 0), 'foot_r': (-48, 0, 0), 'ball_r': (-42, 0, 0),
         'pelvis': (12, 0, 0), 'spine_01': (9, 0, 0), 'spine_02': (9, 0, 0), 'spine_03': (6, 0, 0), 'neck_01': (8, 0, 0), 'head': (8, 0, 0),
         'pelvis@': (0, -0.05, -0.47)}

def place_pose(f):
    """setting a mine or a beacon down, or kneeling at a casualty (f 0..1 of PLACE_SECS / REVIVE_SECS): a step ahead with
    the left foot and down onto the right knee, bowed lower over the spot as the hand reaches it, and back up"""
    reach = {**KNEEL, 'spine_01': (13, 0, 0), 'spine_02': (13, 0, 0), 'spine_03': (9, 0, 0), 'neck_01': (12, 0, 0), 'head': (10, 0, 0),
             'pelvis': (18, 0, 0), 'pelvis@': (0, -0.07, -0.49)}
    return pose_spline(f, [(0.0, stand()), (0.3, KNEEL), (0.55, reach), (0.75, KNEEL), (1.0, stand())])

def stab_pose(f):
    """the knife's stab (f 0..1 of its ~0.4 s): from a ready crouch, a lunge - the left foot driven forward, the right leg
    long behind on its toes, the hips dropped and carried ahead, the right shoulder turned through into it - then back"""
    ready = {**stand(), 'thigh_l': (-14, 4, 0), 'calf_l': (22, 0, 0), 'thigh_r': (-6, -4, 0), 'calf_r': (20, 0, 0), 'foot_l': (-8, 0, 0), 'foot_r': (-10, 0, 0),
             'spine_01': (5, 0, 0), 'spine_02': (5, 0, 0), 'pelvis@': (0, 0.0, -0.05)}
    lunge = {'thigh_l': (-40, 2, 0), 'calf_l': (38, 0, 0), 'foot_l': (2, 0, 0),
             'thigh_r': (20, -4, 0), 'calf_r': (16, 0, 0), 'foot_r': (-18, 0, 0), 'ball_r': (-28, 0, 0),
             'pelvis': (6, 0, 10), 'spine_01': (6, 0, 6), 'spine_02': (7, 0, 9), 'spine_03': (5, 0, 8), 'neck_01': (-6, 0, -10), 'head': (-4, 0, -8),
             'pelvis@': (0, -0.16, -0.09)}
    return pose_spline(f, [(0.0, ready), (0.32, lunge), (0.55, lunge), (1.0, ready)])

def repair_pose(t):
    """an engineer at a hull (one wrench stroke, t 0..1: the game plays it at the stroke's own phase, p.toolK): down on
    the right knee as KNEEL but upright enough to reach the hull, the trunk leaning in and the hips shifting into each
    pull and easing back"""
    sw = math.sin(2 * math.pi * t); pull = max(0.0, sw)
    return {**KNEEL, 'pelvis': (6 + 3 * pull, 0, 2 * sw), 'spine_01': (4 + 2 * pull, 0, 2 * sw), 'spine_02': (3 + 3 * pull, 0, 3 * sw), 'spine_03': (2 + 2 * pull, 0, 2 * sw),
            'neck_01': (-6, 0, -2 * sw), 'head': (-6, 0, -2 * sw), 'pelvis@': (0, -0.05 - 0.02 * pull, -0.44)}

GRIP = {f'{f}_0{i}_{s_}': ('L', (55 if f != 'thumb' else 18) + (8 if i > 1 else 0)) for f in ('index', 'middle', 'ring', 'pinky', 'thumb') for i in (1, 2, 3) for s_ in ('l', 'r')}

def build_clips():
    """name -> (frames, loop, natural speed m/s, sampler(t in 0..1) -> pose dict)"""
    return {
        'idle':        (240, True, 0.0, lambda t: alive(stand(0.0), t)),
        'walk':        walk_clip(),              # (heel first, the feet on a path at the pace: walk_gait)
        'run':         stride_clip('run'),       # (the feet on a path at the pace: stride_gait)
        'sprint':      stride_clip('sprint'),
        'crouch':      (240, True, 0.0, lambda t: alive(crouch_pose(), t, 1.2, 0.35, 0.7)),
        'crouch_walk': side_clip(0, CROUCH_FWD, 'crouch'),
        'prone':       (240, True, 0.0, lambda t: {**prone_pose(), 'spine_02': (-6 + 1.0 * s(t * 2), 0, 0), 'head': (-28 + 0.8 * s(t * 2, 0.3), 0, 5 * s(t, 0.13))}),
        'crawl':       (48, True, 1.15, lambda t: prone_pose(t)),
        'to_prone':    (16, False, 0.0, to_prone_pose),
        'aim':         (240, True, 0.0, lambda t: alive(aim_pose(), t, 0.8, 0.3, 0.0)),
        'jump':        (24, False, 0.0, jump_pose),
        'death':       (40, False, 0.0, death_pose),
        'death_fwd':   (40, False, 0.0, death_fwd_pose),
        'death_side':  (40, False, 0.0, death_side_pose),
        'death_side_r': (40, False, 0.0, death_side_r_pose),
        'death_blast': (48, False, 0.0, death_blast_pose),
        'death_crouch': (40, False, 0.0, death_crouch_pose),
        'death_drop':  (40, False, 0.0, death_drop_pose),   # (a headshot standing: main.js deathFall)
        'death_prone': (36, False, 0.0, death_prone_pose),
        'vault':       (24, False, 0.0, vault_pose),
        'mantle':      (30, False, 0.0, mantle_pose),
        'slide':       (30, False, 0.0, slide_pose),
        'brake':       (14, False, 0.0, brake_pose),   # (one-shots animate plays at a hard stop and a standing start)
        'push':        (12, False, 0.0, push_pose),
        'place':       (27, False, 0.0, place_pose),   # (actions: animate plays them from the act's own timing)
        'stab':        (12, False, 0.0, stab_pose),
        'repair':      (22, True, 0.0, repair_pose),
        'sit':         (120, True, 0.0, sit_pose),
        'drive':       (120, True, 0.0, drive_pose),
        'grip':        (2, True, 0.0, lambda t: dict(GRIP)),
        # travel to the side and backward, the hips and shoulders square to the aim (animate blends them by the travel's
        # direction; their speeds are what their stances cover, so a planted foot stays planted)
        'strafe_l':     side_clip('left', STRAFE['walk'], 'walk'),
        'strafe_r':     side_clip('left', STRAFE['walk'], 'walk', mirror=True),
        'strafe_l_run': side_clip('left', STRAFE['run'], 'run'),
        'strafe_r_run': side_clip('left', STRAFE['run'], 'run', mirror=True),
        'back':         side_clip('back', BACK['walk'], 'walk'),
        'back_run':     side_clip('back', BACK['run'], 'run'),
        'crouch_strafe_l': side_clip('left', CROUCH_SIDE, 'crouch'),
        'crouch_strafe_r': side_clip('left', CROUCH_SIDE, 'crouch', mirror=True),
        'crouch_back':  side_clip('back', CROUCH_BACK, 'crouch'),
        # the diagonals: _fl ahead and to the left, _br back and to the right
        **{f'{pre}diag_{fb}{lr}': side_clip(None, DIAG[f'{band}_{fb}'], band, mirror=(lr == 'r'))
           for band, pre in (('walk', ''), ('run', 'run_'), ('crouch', 'crouch_')) for fb in ('f', 'b') for lr in ('l', 'r')},
    }

# ---------------------------------------------------------------- 5a. motion-captured clips
# Clips captured with tools/mocap and exported from the model lab (a take cut to its frames, put on the first class's
# skeleton by tools/mocap/retarget.js) live in tools/blender/mocap/<name>.json: { name, loop, speed, ground, bones,
# data: per frame, per bone [x, y, z, w, qx, qy, qz] } - the bones' offsets from rest as the game plays them, which are
# Blender's pose basis. Each replaces the built clip of its name or adds one, and is put on the ground per class as the
# others are (its file's `ground`: plant, lift, lie or dead; 'none' leaves it off the ground solver; missing, a clip it
# replaces keeps its mode and a new one lifts).
MOCAP_DIR = argv[argv.index('--mocap-dir') + 1] if '--mocap-dir' in argv else os.path.join(os.path.dirname(os.path.abspath(__file__)), 'mocap')   # (--mocap-dir: another folder of them, to try)
def mocap_clips():
    out = {}
    if '--no-mocap' in argv or not os.path.isdir(MOCAP_DIR): return out
    for fn in sorted(os.listdir(MOCAP_DIR)):
        if not fn.endswith('.json'): continue
        c = json.load(open(os.path.join(MOCAP_DIR, fn)))
        name, loop, data = c['name'], bool(c.get('loop')), c['data']
        bases = [{b: [Vector(v[0:3]), Quaternion(v[3:7])] for b, v in zip(c['bones'], fr)} for fr in data]
        out[name] = (len(data) if loop else len(data) - 1, loop, float(c.get('speed') or 0), None, bases)
        g = c.get('ground')
        if g == 'none': GROUND.pop(name, None)
        elif g: GROUND[name] = g
        elif name not in GROUND: GROUND[name] = 'lift'
        print(f'MOCAP {name:13s} {len(data)} frames{" loop" if loop else ""}, ground {GROUND.get(name, "none")} ({fn})', flush=True)
    return out
def all_clips():
    """the clips the build authors and exports: build_clips' with the motion-captured ones over them"""
    return {**build_clips(), **mocap_clips()}

def pose_to_basis(rig, pose):
    """armature-axis degrees -> per-bone (location, quaternion) basis in bone-local space"""
    out = {}
    for name, v in pose.items():
        if name == 'pelvis@': continue
        b = rig.data.bones.get(name)
        if not b: continue
        R = b.matrix_local.to_quaternion()
        if v[0] == 'L':
            q = Quaternion((1, 0, 0), math.radians(v[1]))
        else:
            qa = Euler((math.radians(v[0]), math.radians(v[1]), math.radians(v[2])), 'ZYX').to_quaternion()
            q = R.inverted() @ qa @ R
        out[name] = [Vector(), q]
    if 'pelvis@' in pose:
        b = rig.data.bones['pelvis']
        d = Vector(pose['pelvis@'])
        out.setdefault('pelvis', [Vector(), Quaternion()])[0] = b.matrix_local.to_quaternion().inverted() @ d
    return out

# ---------------------------------------------------------------- 5b. the ground
# Each clip frame is put in contact with the ground before it's keyed (Ground; the model lab's notes: feet through the
# floor crouched, crouch-walking, vaulting and in every death - the pelvis dropped further than the legs folded, up
# to 42 cm - lying bodies 4-13 cm under it, the idle's feet sliding 4.6 cm as the hips swayed, the aim's right heel
# 4 cm up). Contact points are the far level's vertices (the whole outer surface, ~3.7k), each riding its main
# bone. Per clip (GROUND):
#   plant  each foot pinned where it stands on average, its sole on the ground - levelled where the pose means it
#          flat (heel and toe within GROUND_FLAT), else on its toes - by two-bone IK (thigh, calf; the foot keeps
#          its own turn in the world)
#   lift   a foot or knee under the ground is raised to it (IK; the hip turns the leg for a knee); nothing else
#   lie    the trunk raised to rest on the ground if it's under it, then the legs lifted as above
#   dead   as lie, and the arms too (a living soldier's arms are on the rifle by IK in the game)
# The clips are solved on the first class's skeleton and shared, as before.
GROUND = {'idle': 'plant', 'aim': 'plant', 'crouch': 'plant', 'to_prone': 'lie',
          'walk': 'lift', 'run': 'lift', 'sprint': 'lift', 'crouch_walk': 'lift', 'jump': 'lift', 'vault': 'lift', 'mantle': 'lift', 'slide': 'lift', 'brake': 'lift', 'push': 'lift', 'place': 'lift', 'stab': 'lift', 'repair': 'plant',
          'strafe_l': 'lift', 'strafe_r': 'lift', 'strafe_l_run': 'lift', 'strafe_r_run': 'lift', 'back': 'lift', 'back_run': 'lift',
          'crouch_strafe_l': 'lift', 'crouch_strafe_r': 'lift', 'crouch_back': 'lift',
          **{f'{pre}diag_{fb}{lr}': 'lift' for pre in ('', 'run_', 'crouch_') for fb in ('f', 'b') for lr in ('l', 'r')},
          'prone': 'lie', 'crawl': 'lie',
          'death': 'dead', 'death_fwd': 'dead', 'death_side': 'dead', 'death_side_r': 'dead', 'death_blast': 'dead', 'death_crouch': 'dead', 'death_drop': 'dead', 'death_prone': 'dead'}
GROUND_FLAT = 0.06
Z = Vector((0, 0, 1))

class Ground:
    def __init__(self, rig, proxy):
        bones = rig.data.bones
        self.order = [b.name for b in bones]   # (parents first)
        self.parent = {b.name: (b.parent.name if b.parent else None) for b in bones}
        self.ml = {b.name: b.matrix_local.copy() for b in bones}
        self.rel = {b.name: (b.parent.matrix_local.inverted() @ b.matrix_local if b.parent else b.matrix_local.copy()) for b in bones}
        Mp = rig.matrix_world.inverted() @ proxy.matrix_world
        gname = {g.index: g.name for g in proxy.vertex_groups}
        pts = {}
        for v in proxy.data.vertices:
            ws = [(g.weight, gname.get(g.group)) for g in v.groups if gname.get(g.group) in self.ml]
            if not ws: continue
            bn = max(ws)[1]
            q = self.ml[bn].inverted() @ (Mp @ v.co)
            pts.setdefault(bn, []).append((q.x, q.y, q.z, 1.0))
        self.pts = {k: np.array(v) for k, v in pts.items()}
        self.sets = {}
        for sd in ('l', 'r'):
            self.sets['sole_' + sd] = [n for n in (f'foot_{sd}', f'ball_{sd}') if n in self.pts]
            self.sets['leg_' + sd] = [n for n in (f'thigh_{sd}', f'calf_{sd}') if n in self.pts]
            self.sets['arm_' + sd] = [n for n in (f'upperarm_{sd}', f'lowerarm_{sd}', f'hand_{sd}') if n in self.pts]
        self.sets['trunk'] = [n for n in ('pelvis', 'spine_01', 'spine_02', 'spine_03', 'neck_01', 'head', 'clavicle_l', 'clavicle_r') if n in self.pts]
        self.prev = {}
        # which way each knee points: the thigh's own Z axis, signed so that at rest it faces forward (-Y) - for a
        # straight leg the bend has no side of its own, and the world's forward means nothing to a body lying down
        self.knee_z = {sd: (1.0 if (self.ml[f'thigh_{sd}'].to_3x3() @ Vector((0, 0, 1))).dot(Vector((0, -1, 0))) > 0 else -1.0) for sd in ('l', 'r')}

    def fk(self, basis):
        W = {}
        for n in self.order:
            loc, q = basis.get(n, (Vector(), Quaternion()))
            B = Matrix.Translation(loc) @ q.to_matrix().to_4x4()
            p = self.parent[n]
            W[n] = (W[p] @ self.rel[n] if p else self.rel[n]) @ B
        return W

    def world_pts(self, W, names):
        return np.concatenate([self.pts[n] @ np.array(W[n]).T for n in names])[:, :3] if names else np.zeros((0, 3))

    def lowest(self, W, names):
        P = self.world_pts(W, names)
        if not len(P): return 9.0, None
        i = int(np.argmin(P[:, 2])); return float(P[i, 2]), Vector(P[i])

    def set_world_rot(self, basis, W, n, R):
        p = self.parent[n]
        P3 = (W[p] @ self.rel[n] if p else self.rel[n]).to_3x3()
        loc = basis.get(n, (Vector(), Quaternion()))[0]
        basis[n] = [loc, (P3.inverted() @ R).to_quaternion()]

    def turn(self, basis, W, n, Rd):
        self.set_world_rot(basis, W, n, Rd @ W[n].to_3x3())

    def shift(self, basis, W, dz):
        P3 = (W[self.parent['pelvis']] @ self.rel['pelvis']).to_3x3()
        loc, q = basis.get('pelvis', (Vector(), Quaternion()))
        basis['pelvis'] = [loc + P3.inverted() @ Vector((0, 0, dz)), q]

    def raise_chain(self, basis, W, root, names, end):
        """turn the chain at its root bone, about the level axis across it (root to `end`'s head), just far enough that
        its lowest point is on the ground (a knee, a flung arm). The axis and the angle both follow the pose smoothly:
        aiming at whichever point was lowest had the axis jump when that point moved from the hand to the elbow (a
        60 degree pop in a frame)"""
        z0, _ = self.lowest(W, names)
        if z0 >= -0.002: return W
        H = W[root].translation; d = W[end].translation - H
        a = Vector((d.y, -d.x, 0))   # (level, across the chain: turning about it lifts the chain's far end one way or the other)
        if a.length < 1e-4: return W
        a.normalize()
        R0 = W[root].to_3x3().copy()
        # both ways can lift a limb hanging nearly straight down, and which lifts more flips with the slightest change
        # (a thigh swung 110 degrees from one frame to the next): each way is solved, and the one nearest the previous
        # frame's answer kept (frames are solved in order; prev reset per clip)
        best = None
        for ax in (a, -a):
            lo, hi = 0.0, math.radians(100)
            self.set_world_rot(basis, W, root, Matrix.Rotation(hi, 3, ax) @ R0)
            if self.lowest(self.fk(basis), names)[0] < 0: continue   # (the low point by the root itself: no turn lifts it; the body is raised for it in solve)
            for _ in range(18):
                mid = (lo + hi) / 2
                self.set_world_rot(basis, W, root, Matrix.Rotation(mid, 3, ax) @ R0)
                if self.lowest(self.fk(basis), names)[0] < 0: lo = mid
                else: hi = mid
            R = Matrix.Rotation(hi, 3, ax) @ R0
            prev = self.prev.get(root)
            cost = math.degrees(R.to_quaternion().rotation_difference(prev).angle) if prev is not None else math.degrees(hi)
            if best is None or cost < best[0]: best = (cost, R)
        self.set_world_rot(basis, W, root, best[1] if best else R0)
        W = self.fk(basis)
        if best: self.prev[root] = best[1].to_quaternion()
        return W

    def leg_ik(self, basis, W, sd, A2, F2=None):
        """thigh and calf so the ankle (foot head) goes to A2, the knee kept in its plane; the foot then turned to F2 in
        the world (default: as it was)"""
        th, ca, fo = f'thigh_{sd}', f'calf_{sd}', f'foot_{sd}'
        F = F2 if F2 is not None else W[fo].to_3x3()
        H, K, A = W[th].translation, W[ca].translation, W[fo].translation
        l1, l2 = (K - H).length, (A - K).length
        d = max(abs(l1 - l2) + 1e-4, min(l1 + l2 - 1e-4, (A2 - H).length))
        u = (A2 - H).normalized()
        # the knee's way: square to the knee's hinge (the thigh's X axis) and to the hip-ankle line, on the side the
        # knee is bent to (forward, for a straight leg) - taken from the bend alone, a straightening leg's knee could
        # flip (a 29-63 degree pop in a frame)
        # (the authored bend plane while the knee is bent - so a lift of nothing changes nothing - eased into the hinge's
        # as the leg straightens)
        fwd = W[th].to_3x3() @ Vector((0, 0, self.knee_z[sd]))
        hinge = fwd - u * fwd.dot(u)
        if hinge.length < 1e-4: hinge = u.cross(W[th].to_3x3() @ Vector((1, 0, 0)))
        hinge.normalize()
        off = (K - H) - u * (K - H).dot(u)
        k = smooth01(0.005, 0.03, off.length)
        w = (off.normalized() * k + hinge * (1 - k)) if off.length > 1e-6 else hinge
        w.normalize()
        ca_ = max(-1, min(1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d)))
        K2 = H + u * (l1 * ca_) + w * (l1 * math.sqrt(1 - ca_ * ca_))
        self.turn(basis, W, th, (K - H).rotation_difference(K2 - H).to_matrix()); W = self.fk(basis)
        K, A = W[ca].translation, W[fo].translation
        self.turn(basis, W, ca, (A - K).rotation_difference(H + u * d - K).to_matrix()); W = self.fk(basis)
        self.set_world_rot(basis, W, fo, F)
        return self.fk(basis)

    def sole(self, W, sd):
        """the sole's points relative to the ankle, in the world; heel (behind the ankle) and toe lows"""
        A = W[f'foot_{sd}'].translation
        P = self.world_pts(W, self.sets['sole_' + sd]) - np.array(A)
        return P

    def flat_turn(self, W, sd):
        """the turn that levels the sole (heel to toe), or None for a foot standing on its toes"""
        P = self.sole(W, sd)
        lowP = P[P[:, 2] < P[:, 2].min() + 0.03]
        fwd = np.array(W[f'foot_{sd}'].to_3x3() @ Vector((0, 1, 0)))   # (along the foot: the bone runs ankle to toe)
        fwd[2] = 0; fwd /= max(1e-6, np.linalg.norm(fwd))
        along = P @ fwd
        heel = P[along < np.percentile(along, 20)]; toe = P[along > np.percentile(along, 80)]
        hz, tz = heel[:, 2].min(), toe[:, 2].min()
        k = 1 - smooth01(GROUND_FLAT * 0.66, GROUND_FLAT, abs(hz - tz))   # (levelled fully under 4 cm, not at all over 6: switched at 6 the aim's heel, ~4-6 cm up, flicked its knee)
        if k <= 0: return None
        ht = Vector(toe[np.argmin(toe[:, 2])]) - Vector(heel[np.argmin(heel[:, 2])])
        if ht.length < 1e-4 or Vector((ht.x, ht.y, 0)).length < 1e-4: return None
        return Matrix.Rotation(-k * math.asin(max(-1, min(1, ht.z / ht.length))), 3, ht.cross(Z).normalized())

    def solve(self, basis, mode, plant=None, depth=0):
        W = self.fk(basis)
        if mode in ('lie', 'dead'):
            z, _ = self.lowest(W, self.sets['trunk'])
            if z < 0: self.shift(basis, W, -z); W = self.fk(basis)
        for sd in ('l', 'r'):
            fo = f'foot_{sd}'; A = W[fo].translation
            if mode == 'plant':
                Rd = self.flat_turn(W, sd)
                F2 = (Rd @ W[fo].to_3x3()) if Rd is not None else W[fo].to_3x3()
                P = self.sole(W, sd)
                if Rd is not None: P = P @ np.array(Rd).T
                tx, ty = plant[sd] if plant else (A.x, A.y)
                W = self.leg_ik(basis, W, sd, Vector((tx, ty, -float(P[:, 2].min()))), F2)
            else:
                z = float(self.sole(W, sd)[:, 2].min()) + A.z
                if z < -0.002: W = self.leg_ik(basis, W, sd, A + Vector((0, 0, -z)))
        # what the legs' IK doesn't lift - a knee, the trunk, a dead soldier's arm - raises the whole body by it: one
        # number, so it follows the pose smoothly (turning a limb up at its root had to pick a way to turn, and the
        # pick flipped between frames: thighs swinging 100-200 degrees in a frame)
        names = self.sets['leg_l'] + self.sets['leg_r'] + self.sets['sole_l'] + self.sets['sole_r'] + (self.sets['trunk'] if mode in ('lie', 'dead') else []) + (self.sets['arm_l'] + self.sets['arm_r'] if mode == 'dead' else [])
        z, _ = self.lowest(W, names)
        if z < -0.002:
            self.shift(basis, W, -z); W = self.fk(basis)
            if mode == 'plant' and depth < 4: return self.solve(basis, mode, plant, depth + 1)   # (a knee through the floor: the body up, the feet planted again - it settles kneeling a little deeper, feet down)
        return basis

    def report(self, bases):
        """the lowest each of legs, trunk and arms go over the frames (cm), and how far the feet travel (cm)"""
        lo = [9.0, 9.0, 9.0]; feet = {'l': [], 'r': []}
        for b in bases:
            W = self.fk(b)
            for k, names in enumerate((self.sets['sole_l'] + self.sets['sole_r'] + self.sets['leg_l'] + self.sets['leg_r'], self.sets['trunk'], self.sets['arm_l'] + self.sets['arm_r'])):
                lo[k] = min(lo[k], self.lowest(W, names)[0])
            for sd in feet: a = W[f'foot_{sd}'].translation; feet[sd].append((a.x, a.y))
        slide = max(max(math.hypot(p[0] - q[0], p[1] - q[1]) for p in v for q in v) for v in feet.values())
        return '/'.join(f'{x * 100:.0f}' for x in lo) + f' slide {slide * 100:.1f}'

    def settle_limbs(self, rig, fn):
        """a death clip's end pose: the smallest turn of each arm at the shoulder and each leg at the hip that lets the
        body lie on the ground rather than on a limb authored under it (the cost: how high the trunk rests once the
        frame is solved, plus a little for the size of the turn). Returns {bone: (x, y, z) degrees}, armature axes, to
        add to the pose - eased in over the fall by the caller"""
        end = fn(1.0)
        def cost(off):
            P = dict(end)
            for n, d in off.items():
                v = P.get(n, (0, 0, 0)); P[n] = (v[0] + d[0], v[1] + d[1], v[2] + d[2])
            b = self.solve(pose_to_basis(rig, P), 'dead'); W = self.fk(b)
            return self.lowest(W, self.sets['trunk'])[0] + 0.0004 * sum(abs(x) for d in off.values() for x in d)
        off = {}
        grid = {'upperarm': [(0, y, z) for y in range(-75, 76, 15) for z in range(-75, 76, 15)],
                'thigh': [(x, y, 0) for x in range(-45, 46, 15) for y in range(-30, 31, 10)]}
        best = cost(off)
        # (both arms, or both legs, mirrored, first: a body lying on both arms doesn't come down while one is moved alone)
        for bone in ('upperarm', 'thigh'):
            for d in grid[bone]:
                trial = {**off, bone + '_l': d, bone + '_r': (d[0], -d[1], -d[2])}; c = cost(trial)
                if c < best - 1e-4: best, off = c, trial
        for _ in range(2):
            for bone in ('upperarm_l', 'upperarm_r', 'thigh_l', 'thigh_r'):
                for d in grid[bone[:-2]]:
                    trial = {**off, bone: d}; c = cost(trial)
                    if c < best - 1e-4: best, off = c, trial
        return off

    def plant_targets(self, bases):
        """where each foot stands on average over a still clip (its ankle, in plan)"""
        acc = {'l': [], 'r': []}
        for b in bases:
            W = self.fk(b)
            for sd in acc: a = W[f'foot_{sd}'].translation; acc[sd].append((a.x, a.y))
        return {sd: (sum(p[0] for p in v) / len(v), sum(p[1] for p in v) / len(v)) for sd, v in acc.items()}

def author_actions(rig, clips, ground=None):
    """keyframe every clip as a Blender action on the rig (inspectable in Blender) and return sampled data; ground (a
    Ground): each frame put in contact with the ground first (GROUND)"""
    rig.animation_data_create()
    use_legs(rig)
    sampled = {}
    for name, spec in clips.items():
        frames, loop, speed, fn = spec[:4]
        given = spec[4] if len(spec) > 4 else None   # (a motion-captured clip: its bases as they are, mocap_clips)
        act = bpy.data.actions.new(name)
        rig.animation_data.action = act
        for pb in rig.pose.bones: pb.rotation_mode = 'QUATERNION'
        keys = []
        nf = frames + (0 if loop else 1)
        mode = GROUND.get(name) if ground else None
        if mode == 'dead' and fn:   # limbs that end up under the body: turned clear, eased in over the fall (Ground.settle_limbs)
            off = ground.settle_limbs(rig, fn)
            if off:
                print(f'SETTLE {name:13s}', {k: v for k, v in off.items()}, flush=True)
                base_fn = fn
                def fn(t, base_fn=base_fn, off=off):
                    P = dict(base_fn(t)); w = smooth01(0.25, 0.7, t)
                    for n, d in off.items():
                        v = P.get(n, (0, 0, 0)); P[n] = (v[0] + d[0] * w, v[1] + d[1] * w, v[2] + d[2] * w)
                    return P
        bases = [{k: [v[0].copy(), v[1].copy()] for k, v in b.items()} for b in given[:nf]] if given else [pose_to_basis(rig, fn(f / frames)) for f in range(nf)]
        if mode:
            before = ground.report(bases); before_b = [{k: list(v) for k, v in b.items()} for b in bases]
            plant = ground.plant_targets(bases) if mode == 'plant' else None
            ground.prev = {}
            bases = [ground.solve(b, mode, plant) for b in bases]
            pops = []
            for bb in (before_b, bases):
                worst = (0.0, '')
                for f in range(1, len(bb)):
                    for n in CLASS_TRACKS:
                        if n in bb[f] or n in bb[f - 1]:
                            q0 = bb[f - 1].get(n, (Vector(), Quaternion()))[1]; q1 = bb[f].get(n, (Vector(), Quaternion()))[1]
                            worst = max(worst, (math.degrees(q0.rotation_difference(q1).angle), f'{n}@{f}'))
                pops.append(worst)
            Wl = ground.fk(bases[-1]); endz = '/'.join(f'{ground.lowest(Wl, ground.sets[k] if k == "trunk" else ground.sets[k + "_l"] + ground.sets[k + "_r"])[0] * 100:.0f}' for k in ('leg', 'sole', 'trunk', 'arm'))
            print(f'GROUND {name:13s} {mode:5s} end knees/soles/trunk/arms {endz}; lowest legs/trunk/arms (cm) {before} -> {ground.report(bases)}; biggest step {pops[0][0]:.0f} ({pops[0][1]}) -> {pops[1][0]:.0f} ({pops[1][1]}) deg', flush=True)
        for f in range(nf):
            basis = bases[f]
            frame = []
            for pb in rig.pose.bones:
                loc, q = basis.get(pb.name, (Vector(), Quaternion()))
                pb.location = loc; pb.rotation_quaternion = q
                pb.keyframe_insert('location', frame=f + 1); pb.keyframe_insert('rotation_quaternion', frame=f + 1)
                frame.append((tuple(loc), tuple(q)))
            keys.append(frame)
        sampled[name] = {'frames': len(keys), 'loop': loop, 'speed': speed, 'keys': keys}
    rig.animation_data.action = None
    for pb in rig.pose.bones: pb.location = (0, 0, 0); pb.rotation_quaternion = (1, 0, 0, 0)
    return sampled

# ---------------------------------------------------------------- 6. export
C4 = Matrix(((-1, 0, 0, 0), (0, 0, 1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))   # Blender (x, y, z) -> game (-x, z, y)

def mesh_arrays(ob, bones, scale):
    """deduplicated vertex stream: pos f32x3, normal i8x4 (w = material id), tangent i8x4 (w = bitangent sign),
    uv u16x2, joints u8x4, weights u8x4  -> 32 bytes per vertex"""
    for m in ob.modifiers:
        if m.type == 'ARMATURE': m.show_viewport = False
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
    for m in ob.modifiers: m.show_viewport = True
    me.uv_layers.active = me.uv_layers['atlas']
    me.calc_loop_triangles()
    me.calc_tangents(uvmap='atlas')
    bidx = {n: i for i, n in enumerate(bones)}
    gname = {g.index: g.name for g in ob.vertex_groups}
    vw = []
    for v in me.vertices:
        ws = sorted(((g.weight, bidx[gname[g.group]]) for g in v.groups if gname.get(g.group) in bidx and g.weight > 0.002), reverse=True)[:4]
        tot = sum(w for w, _ in ws) or 1.0
        ws = [(w / tot, j) for w, j in ws] or [(1.0, bidx['head'])]
        q = [int(round(w * 255)) for w, _ in ws]
        q[0] += 255 - sum(q)
        js = [j for _, j in ws]
        while len(q) < 4: q.append(0); js.append(0)
        vw.append((tuple(js), tuple(q)))
    mats = me.materials
    uv = me.uv_layers['atlas'].data
    verts, index, lut = bytearray(), [], {}
    def i8(x): return max(-127, min(127, int(round(x * 127))))
    for tri in me.loop_triangles:
        mid = mats[tri.material_index].get('mid', 1) if mats[tri.material_index] else 1
        for li in tri.loops:
            l = me.loops[li]; v = me.vertices[l.vertex_index]
            p = C4 @ (v.co * scale)
            n = (C4.to_3x3() @ l.normal).normalized(); t = (C4.to_3x3() @ l.tangent).normalized()
            u = uv[li].uv
            key = (l.vertex_index, round(n.x, 2), round(n.y, 2), round(n.z, 2), round(u.x, 5), round(u.y, 5), mid)
            k = lut.get(key)
            if k is None:
                k = lut[key] = len(lut)
                js, ws = vw[l.vertex_index]
                verts += struct.pack('<3f4b4b2H4B4B', p.x, p.y, p.z, i8(n.x), i8(n.y), i8(n.z), mid, i8(t.x), i8(t.y), i8(t.z), 127 if l.bitangent_sign > 0 else -127,
                                     int(max(0, min(1, u.x)) * 65535), int(max(0, min(1, 1 - u.y)) * 65535), *js, *ws)
            index.append(k)
    bpy.data.meshes.remove(me)
    return verts, index, len(lut)

def export_class(cls, rig, lods, clips, outdir, blob, manifest):
    body_top = max((lods[0].matrix_world @ v.co).z for v in lods[0].data.vertices if v.co.y < 0.2)
    scale = TARGET_H[base(cls)] / body_top
    bones = [b.name for b in rig.data.bones]
    K = Matrix.Scale(scale, 4)
    skel = []
    for b in rig.data.bones:
        M = K @ C4 @ b.matrix_local if b.parent is None else None
        if b.parent is None: Lm = M
        else: Lm = b.parent.matrix_local.inverted() @ b.matrix_local
        inv = (K @ C4 @ b.matrix_local).inverted()
        skel.append({'name': b.name, 'parent': bones.index(b.parent.name) if b.parent else -1,
                     'local': [x for col in Lm.transposed() for x in col], 'invBind': [x for col in inv.transposed() for x in col]})
    entry = {'scale': scale, 'height': TARGET_H[base(cls)], **({'faction': CLASSES[cls]['faction'], 'base': base(cls)} if CLASSES[cls].get('faction') else {}), 'bones': skel, 'lods': [], 'albedo': f'{cls}_albedo.webp', 'normal': f'{cls}_normal.webp', **write_small(cls, outdir)}
    for i, lod in enumerate(lods):
        verts, index, nv = mesh_arrays(lod, bones, scale)
        while len(blob) % 4: blob.append(0)
        vo = len(blob); blob += verts
        wide = nv > 65535
        while len(blob) % 4: blob.append(0)
        io = len(blob); blob += struct.pack(f'<{len(index)}{"I" if wide else "H"}', *index)
        entry['lods'].append({'vo': vo, 'vc': nv, 'io': io, 'ic': len(index), 'u32': wide, **({'body': True} if lod.get('body') else {})})
        print('LOD', cls, i, 'verts', nv, 'tris', len(index) // 3)
    manifest['classes'][cls] = entry

def export_clips(clips, blob, manifest, bones):
    """clips: per frame per bone (loc xyz, quat wxyz) as f32"""
    out = {}
    for name, c in clips.items():
        while len(blob) % 4: blob.append(0)
        off = len(blob)
        for frame in c['keys']:
            for loc, q in frame: blob += struct.pack('<7f', *loc, *q)
        out[name] = {'off': off, 'frames': c['frames'], 'loop': c['loop'], 'speed': c['speed'], 'fps': FPS}
    manifest['clips'] = out
    manifest['boneNames'] = bones

# Each class's own clip tracks: the clips are authored once, on the first class's skeleton, and shared - but the hips'
# offsets are metres on that skeleton, so on a shorter one every drop went deeper (the medic's raw body is 1.52 m
# against the rifleman's 1.71: crouched his feet went 15 cm into the ground, the blast death 48 cm). The other classes
# get the clips put on the ground on their own skeletons, and keep the bones the ground solver moves (CLASS_TRACKS: 13
# of 67, ~0.6 MB a class rather than 2.8 for whole copies) as tracks of their own; loadCharacters lays them over the
# shared clip. Manifest: classes[c].clips[name] = { off, frames, bones: [bone indices] }, f32 loc3 quat4 per frame per bone.
CLASS_TRACKS = ('pelvis', 'thigh_l', 'thigh_r', 'calf_l', 'calf_r', 'foot_l', 'foot_r', 'ball_l', 'ball_r', 'upperarm_l', 'upperarm_r', 'lowerarm_l', 'lowerarm_r')

def export_class_clips(cls, own, blob, manifest, bones):
    idx = [bones.index(n) for n in CLASS_TRACKS if n in bones]
    out = {}
    for name, c in own.items():
        if name not in GROUND: continue
        while len(blob) % 4: blob.append(0)
        off = len(blob)
        for frame in c['keys']:
            for i in idx: loc, q = frame[i]; blob += struct.pack('<7f', *loc, *q)
        out[name] = {'off': off, 'frames': c['frames'], 'bones': idx}
    manifest['classes'][cls]['clips'] = out

def far_from_bin(old, entry, rig):
    """the far level as it was written (mesh_arrays: game axes, scaled; joints and weights per vertex) back in Blender's
    armature space with a vertex group per bone: the contact points a full build solves the clips on"""
    lod = entry['lods'][2]; scale = entry['scale']; bones = [b.name for b in rig.data.bones]   # (not the last: a level for tiny soldiers may follow it, tiny_levels.py)
    v = np.frombuffer(old, dtype=np.uint8, count=lod['vc'] * 32, offset=lod['vo']).reshape(-1, 32)
    pos = v[:, :12].copy().view('<f4').reshape(-1, 3); jo = v[:, 24:28]; we = v[:, 28:32]
    me = bpy.data.meshes.new('far_contact')
    me.from_pydata([(-p[0] / scale, p[2] / scale, p[1] / scale) for p in pos], [], [])
    ob = bpy.data.objects.new('far_contact', me); link(ob)
    ob.matrix_world = rig.matrix_world.copy()   # (so Ground's proxy-to-armature matrix is the identity)
    groups = {}
    for i in range(len(pos)):
        for j, w in zip(jo[i], we[i]):
            if w: (groups.get(j) or groups.setdefault(j, ob.vertex_groups.new(name=bones[j]))).add([i], w / 255, 'REPLACE')
    return ob

def copy_clip(old, c, n, blob):
    """a clip's bytes from the old bin onto the end of the new one: its entry with the new offset"""
    while len(blob) % 4: blob.append(0)
    seg = old[c['off']:c['off'] + c['frames'] * n * 28]
    c = dict(c); c['off'] = len(blob); blob += seg
    return c

def gait_paces():
    """each class's own pace for each gait into the manifest (tools/model-lab/gait.js --write): measured on the
    class's skeleton from the files just written - the pace at which the clip's feet stay where they're put"""
    import subprocess
    subprocess.run(['node', os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'model-lab', 'gait.js'), '--write', '--dir', OUT], check=True)

def write_clips_only():
    """--stage clips: the clips authored and put on the ground again, the meshes in OUT kept to the byte (~20 s a class
    against ~7 min for a full build). Each class is built for its skeleton, and its clips are solved on its far level
    read back from the bin (far_from_bin); the bin is laid out again: the shared clips, then every class's levels copied
    as they are, then each class's own tracks. With --only, the classes left out keep the tracks they had.
    Solved this way a clip isn't always what the full build made of it: the far level read back is a hair off the one
    the full build solved on, and the plant solver's call on whether a foot stands flat can flip on it (rebuilt so, the
    medic's left foot tipped ~10 degrees heel-down in idle, crouch and aim). So --stage mocap authors only the clips in
    tools/blender/mocap/ (mocap_clips), and --clip a,b only those named; every other clip, shared or a class's own
    tracks, is copied from the bin as it was, to the byte"""
    path = os.path.join(OUT, 'characters'); man = json.load(open(path + '.json')); old = open(path + '.bin', 'rb').read()
    blob, own, first = bytearray(), {}, list(CLASSES)[0]
    if ONLY and first not in ONLY: raise SystemExit(f'--stage clips: the shared clips are solved on {first}; include it in --only')
    every = all_clips()
    pick = set(mocap_clips()) if STAGES == ['mocap'] else set(argv[argv.index('--clip') + 1].split(',')) if '--clip' in argv else None
    if pick is not None:
        if not pick: raise SystemExit(f'--stage mocap: no clips in {MOCAP_DIR}')
        if pick - set(every): raise SystemExit(f'no such clip: {", ".join(sorted(pick - set(every)))}')
        print('AUTHORING only', ', '.join(sorted(pick)), '- every other clip copied as it is', flush=True)
    clips = every if pick is None else {n: c for n, c in every.items() if n in pick}
    for cls in CLASSES:
        if ONLY and cls not in ONLY: continue
        if man['classes'][cls].get('skeleton'): continue   # (on another class's skeleton: it plays that one's clips, install_levels.py --skeleton)
        _, rig, _, _ = build_class(cls)
        sampled = author_actions(rig, clips, Ground(rig, far_from_bin(old, man['classes'][cls], rig)))
        bones = [b.name for b in rig.data.bones]
        if pick is not None and man['boneNames'] != bones: raise SystemExit('the skeleton has changed since the bin was built: author every clip (--stage clips, no --clip)')
        if cls == first:
            if pick is None: export_clips(sampled, blob, man, bones)
            else:   # the others copied first, then the ones authored
                kept = {n: copy_clip(old, c, len(bones), blob) for n, c in man['clips'].items() if n not in pick}
                export_clips(sampled, blob, man, bones)
                man['clips'] = {**kept, **man['clips']}
        else: own[cls] = (sampled, bones)
    for cls, entry in man['classes'].items():   # the meshes, copied
        for lod in entry['lods']:
            vb, ib = old[lod['vo']:lod['vo'] + lod['vc'] * 32], old[lod['io']:lod['io'] + lod['ic'] * (4 if lod['u32'] else 2)]
            while len(blob) % 4: blob.append(0)
            lod['vo'] = len(blob); blob += vb
            while len(blob) % 4: blob.append(0)
            lod['io'] = len(blob); blob += ib
        if cls in own and pick is not None:   # (only some authored: this class's other tracks copied, then those)
            kept = {n: copy_clip(old, c, len(c['bones']), blob) for n, c in entry.get('clips', {}).items() if n not in pick}
            export_class_clips(cls, own[cls][0], blob, man, own[cls][1])
            entry['clips'] = {**kept, **entry['clips']}
        elif cls in own: export_class_clips(cls, own[cls][0], blob, man, own[cls][1])
        elif 'clips' in entry:   # (a class left out: its old tracks, copied)
            for name, c in entry['clips'].items():
                n = c['frames'] * len(c['bones']) * 28
                while len(blob) % 4: blob.append(0)
                seg = old[c['off']:c['off'] + n]; c['off'] = len(blob); blob += seg
    with open(path + '.bin', 'wb') as f: f.write(blob)
    with open(path + '.json', 'w') as f: json.dump(man, f, separators=(',', ':'))
    print('WROTE clips', len(blob) // 1024, 'KB', flush=True)
    gait_paces()

def write_lods_only():
    """--stage lods: the three detail levels made again from each class's kept full-detail mesh (CACHE/<class>.blend,
    saved by the last full build), everything else as it is - the body, kit, hidden-triangle cull, atlas and textures
    aren't touched, and every clip is copied to the byte. For work on how a level is thinned (make_lod's weights,
    LOD_TRIS, the proxy): a few minutes against most of an hour. A class with no kept mesh, or left out by --only,
    keeps its levels as they are. (The clips were put on the ground against the far level as it was: remake them,
    --stage clips, if the far level's shape changes much.)"""
    import subprocess
    path = os.path.join(OUT, 'characters')
    old = open(path + '.bin', 'rb').read(); man = json.load(open(path + '.json'))
    blob = bytearray(); nb = len(man['boneNames'])
    man['clips'] = {n: copy_clip(old, c, nb, blob) for n, c in man['clips'].items()}
    for cls, entry in man['classes'].items():
        f = os.path.join(CACHE, cls + '.blend')
        if (ONLY and cls not in ONLY) or entry.get('made') or not os.path.exists(f):   # ('made': levels made by hand, install_levels.py's)
            if not (ONLY and cls not in ONLY): print('LODS', cls, 'has levels made by hand' if entry.get('made') else 'has no kept mesh (run a full build once)', '- left as it is', flush=True)
            for lod in entry['lods']:
                vb, ib = old[lod['vo']:lod['vo'] + lod['vc'] * 32], old[lod['io']:lod['io'] + lod['ic'] * (4 if lod['u32'] else 2)]
                while len(blob) % 4: blob.append(0)
                lod['vo'] = len(blob); blob += vb
                while len(blob) % 4: blob.append(0)
                lod['io'] = len(blob); blob += ib
        else:
            t0 = time.time()
            bpy.ops.wm.open_mainfile(filepath=f)
            global SCENE; SCENE = bpy.context.scene   # (the opened file's: the one the build started with is gone)
            lod0 = next(o for o in bpy.data.objects if o.type == 'MESH' and o.get('lod0_of') == cls)
            rig = next(m.object for m in lod0.modifiers if m.type == 'ARMATURE')
            LT = LOD_TRIS_DETAIL if CLASSES[cls].get('detail') else LOD_TRIS
            shape = next((o for o in bpy.data.objects if o.get('proxy_of') == cls), None)   # (a kept mesh from before it: the culled one)
            lods = [make_lod(lod0, 0, LT[0]), bake_body(make_lod(lod0, 1, LT[1])), bake_body(make_proxy(lod0, 2, LT[2], shape))]
            tmp = {'classes': {}}
            export_class(cls, rig, lods, None, OUT, blob, tmp)
            entry.update({k: v for k, v in tmp['classes'][cls].items() if k in ('scale', 'height', 'bones', 'lods')})
            print('LODS', cls, [l['ic'] // 3 for l in entry['lods']], f'({time.time() - t0:.0f} s)', flush=True)
        if 'clips' in entry: entry['clips'] = {n: copy_clip(old, c, len(c['bones']), blob) for n, c in entry['clips'].items()}
    with open(path + '.bin', 'wb') as f_: f_.write(blob)
    with open(path + '.json', 'w') as f_: json.dump(man, f_, separators=(',', ':'))
    print('WROTE lods', len(blob) // 1024, 'KB', flush=True)
    subprocess.run(['node', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'flush-layers.js'), OUT], check=True)
    gait_paces()

def main():
    if STAGES == ['small']:   # --stage small: only the half-size maps of the classes already in OUT (write_small), into its manifest
        path = os.path.join(OUT, 'characters.json'); man = json.load(open(path))
        for cls, entry in man['classes'].items():
            if not ONLY or cls in ONLY: entry.update(write_small(cls, OUT))
        with open(path, 'w') as f: json.dump(man, f, separators=(',', ':'))
        print('WROTE small maps', list(man['classes'])); return
    if STAGES == ['clips'] or STAGES == ['mocap']: return write_clips_only()
    if STAGES == ['lods']: return write_lods_only()
    if STAGES == ['fparms']: return write_fp_only()
    blob, manifest = bytearray(), {'version': 2, 'format': 'normal map: rg = tangent normal xy, b = roughness; pos f32x3 | normal i8x4 (w=mat) | tangent i8x4 (w=sign) | uv u16x2 | joints u8x4 | weights u8x4; clips f32 loc3 quat4 (wxyz) per bone per frame', 'classes': {}}
    clips_done = False
    for cls in CLASSES:
        if ONLY and cls not in ONLY: continue
        body, rig, cards, kit = build_class(cls)
        if '--ground-test' in argv:   # (dev: the clips put on the ground on this class's joined mesh, the numbers printed; nothing written)
            j0 = join_character(cls, [body] + [o for o in cards.values() if o] + kit, rig)
            sm = author_actions(rig, all_clips(), Ground(rig, j0))
            if '--dump' in argv:   # --dump dir --clips death:0.5,...: the posed mesh as OBJ (game axes) per frame asked
                d_ = argv[argv.index('--dump') + 1]; os.makedirs(d_, exist_ok=True)
                for spec_ in argv[argv.index('--clips') + 1].split(','):
                    cn, ct = spec_.split(':'); c_ = sm[cn]; key = c_['keys'][min(c_['frames'] - 1, round(float(ct) * (c_['frames'] - 1)))]
                    for pb, (loc, q) in zip(rig.pose.bones, key): pb.location = loc; pb.rotation_quaternion = q
                    bpy.context.view_layer.update()
                    ev = j0.evaluated_get(bpy.context.evaluated_depsgraph_get()); em = ev.to_mesh()
                    with open(os.path.join(d_, f'{cn}_{ct}.obj'), 'w') as f_:
                        for v in em.vertices: f_.write(f'v {-v.co.x} {v.co.z} {v.co.y}\n')
                        for poly in em.polygons: f_.write('f ' + ' '.join(str(i + 1) for i in poly.vertices) + '\n')
                    ev.to_mesh_clear()
            return
        objs = [body] + [o for o in cards.values() if o] + kit
        tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in objs)
        if '--tris' in argv:
            for n_, o in sorted(((sum(len(p.vertices) - 2 for p in o.data.polygons), o.name) for o in objs), reverse=True)[:40]: print('TRIS', n_, o)
        print('BUILT', cls, 'parts', len(objs), 'tris', tris, 'height', round(max((body.matrix_world @ Vector(b)).z for b in body.bound_box), 3))
        if PREVIEW and 'preview' in STAGES: preview(cls, objs, PREVIEW)
        if PREVIEW and '--clips' in argv:      # --clips walk:0,walk:0.25,sit:0  -> side and front renders of those poses
            CL = build_clips()
            for pb in rig.pose.bones: pb.rotation_mode = 'QUATERNION'
            for spec_ in argv[argv.index('--clips') + 1].split(','):
                cn, ct = spec_.split(':')
                basis = pose_to_basis(rig, CL[cn][3](float(ct)))
                for pb in rig.pose.bones:
                    loc, q = basis.get(pb.name, (Vector(), Quaternion()))
                    pb.location = loc; pb.rotation_quaternion = q
                bpy.context.view_layer.update()
                preview(cls, objs, PREVIEW, f'_{cn}{ct}', shots=[('side', (-3.2, -0.3, 0.9), (0, -0.1, 0.85), 40), ('front', (0.6, -3.2, 1.0), (0, 0, 0.85), 40)])
            for pb in rig.pose.bones: pb.location = (0, 0, 0); pb.rotation_quaternion = (1, 0, 0, 0)
        if 'export' not in STAGES: continue
        lod0 = join_character(cls, objs, rig)
        shape = proxy_shape(cls, lod0)
        if '--no-cull' not in argv: cull_hidden(lod0, rig)
        if '--cull-only' in argv: continue   # (dev: the cull alone, to time it)
        pack_atlas(lod0)
        bake_images(cls, lod0, OUT, detail=HIGH)
        if '--save-lod0' in argv or '--no-cache' not in argv:   # the joined, culled, atlased character before its levels: <dir>/<cls>.blend (--stage lods starts from it)
            d_ = argv[argv.index('--save-lod0') + 1] if '--save-lod0' in argv else CACHE; os.makedirs(d_, exist_ok=True)
            lod0['lod0_of'] = cls
            bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(os.path.join(d_, cls + '.blend')), copy=True, compress=True)
        LT = LOD_TRIS_DETAIL if CLASSES[cls].get('detail') else LOD_TRIS
        lods = [make_lod(lod0, 0, LT[0]), bake_body(make_lod(lod0, 1, LT[1])), bake_body(make_proxy(lod0, 2, LT[2], shape))]   # (the far one remeshed: make_proxy; the mid and far on the body bones: bake_body)
        sampled = author_actions(rig, all_clips(), Ground(rig, lods[2]))   # (on this class's own skeleton: CLASS_TRACKS)
        if (cls == list(CLASSES)[0]) if PART else not clips_done:
            export_clips(sampled, blob, manifest, [b.name for b in rig.data.bones])
            clips_done = True; sampled = None
        export_class(cls, rig, lods, None, OUT, blob, manifest)
        if sampled: export_class_clips(cls, sampled, blob, manifest, [b.name for b in rig.data.bones])
        if PREVIEW and 'lodpreview' in STAGES:
            for i, l in enumerate(lods):
                for o in bpy.data.objects:
                    if o.type == 'MESH': o.hide_render = o is not l
                preview(cls, [l], PREVIEW, f'_lod{i}')
    if 'export' in STAGES:
        dst = PART or OUT; os.makedirs(dst, exist_ok=True)
        name = 'characters'
        with open(os.path.join(dst, name + '.bin'), 'wb') as f: f.write(blob)
        with open(os.path.join(dst, name + '.json'), 'w') as f: json.dump(manifest, f, separators=(',', ':'))
        print('WROTE', name, len(blob) // 1024, 'KB')
        if PART: return
        # parts lying flush on another (a strap on a pouch, more of them on the decimated middle level) flicker in the
        # depth buffer: the smaller of each pair is grown a fraction of a millimetre (tools/blender/flush-layers.js)
        import subprocess
        subprocess.run(['node', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'flush-layers.js'), OUT], check=True)
        gait_paces()

main()
