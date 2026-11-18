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
#   4. three LODs (decimated with the face protected), one UV atlas per class (face gets the most texels),
#      Cycles-baked albedo (+ alpha for hair cards) and tangent-space normal maps (skin pores, fabric weave, folds)
#   5. keyframed clips authored on the rig (shared by all classes: same skeleton topology)
#   6. export characters.bin / characters.json and <class>_albedo.webp / <class>_normal.webp
import bpy, bmesh, math, os, sys, json, struct, random
import numpy as np
from mathutils import Vector, Matrix, Quaternion, Euler
from mathutils.bvhtree import BVHTree

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = argv[0] if argv and not argv[0].startswith('--') else 'public/models'
PREVIEW = argv[argv.index('--preview') + 1] if '--preview' in argv else None
ONLY = argv[argv.index('--only') + 1].split(',') if '--only' in argv else None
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
        'macro': {'gender': 1.0, 'age': 0.5, 'muscle': 0.74, 'weight': 0.52, 'proportions': 0.75, 'height': 0.45, 'cupsize': 0.5, 'firmness': 0.5,
                  'race': {'caucasian': 0.82, 'asian': 0.06, 'african': 0.12}},
        'skin': 'young_caucasian_male', 'eyes': 'bluegreen', 'brows': 'eyebrow006', 'lashes': 'eyelashes02', 'hair': 'short02',
        'hair_tint': (0.36, 0.27, 0.18), 'stubble': 0.55, 'beard': 0.0, 'dirt': 1.0, 'bruise': 1.0,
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
        'hair_tint': (0.07, 0.055, 0.045), 'stubble': 0.0, 'beard': 0.0, 'dirt': 0.8, 'bruise': 0.4,
        'face': {'head-oval': 0.5, 'chin-triangle': 0.25, 'nose-scale-horiz-decr': 0.15, 'nose-point-up': 0.2, 'mouth-upperlip-volume-incr': 0.2,
                 'mouth-lowerlip-volume-incr': 0.25, 'l-cheek-bones-incr': 0.4, 'r-cheek-bones-incr': 0.4, 'l-eye-scale-incr': 0.15,
                 'r-eye-scale-incr': 0.15, 'eyebrows-angle-up': 0.2, 'forehead-scale-vert-incr': 0.15},
        'kit': {'sleeves': 'full', 'gloves': 'none', 'head': 'medic_helmet', 'torso': 'chest_rig', 'knees': False, 'back': 'medpack', 'armband': True, 'coat': True, 'scarf': True, 'hipbag': True, 'pouches': 2},
    },
    'engineer': {
        'macro': {'gender': 1.0, 'age': 0.69, 'muscle': 0.6, 'weight': 0.7, 'proportions': 0.6, 'height': 0.42, 'cupsize': 0.5, 'firmness': 0.5,
                  'race': {'caucasian': 0.18, 'asian': 0.02, 'african': 0.8}},
        'skin': 'middleage_african_male', 'eyes': 'brownlight', 'brows': 'eyebrow002', 'lashes': 'eyelashes01', 'hair': 'short04',
        'hair_tint': (0.035, 0.03, 0.028), 'stubble': 0.3, 'beard': 0.85, 'dirt': 1.3, 'bruise': 0.0,
        'face': {'head-round': 0.4, 'nose-flaring-incr': 0.4, 'nose-volume-incr': 0.3, 'nose-scale-horiz-incr': 0.2, 'chin-width-incr': 0.3,
                 'chin-height-decr': 0.2, 'neck-double-incr': 0.25, 'l-eye-bag-incr': 0.5, 'r-eye-bag-incr': 0.5, 'mouth-lowerlip-volume-incr': 0.3,
                 'mouth-laugh-lines-in': 0.4, 'forehead-nubian-incr': 0.3, 'eyebrows-trans-down': 0.2, 'head-fat-incr': 0.25},
        'kit': {'sleeves': 'rolled', 'gloves': 'gauntlet', 'head': 'cap', 'torso': 'utility_vest', 'knees': True, 'back': 'tools', 'hipbag': True, 'pouches': 3},
    },
}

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
    """MakeHuman diffuse + per-vertex masks (beard/stubble, lips, cheeks, eye sockets) + pore bump"""
    m, nt, bsdf = new_mat(name, 'skin')
    tex = image_node(nt, parse_mhmat(mhmat_path)['diffuseTexture'])
    co = obj_coord(nt)
    col = tex.outputs['Color']
    masks = N(nt, 'ShaderNodeVertexColor'); masks.layer_name = 'masks'      # r beard, g lips, b flush, a socket
    sep = N(nt, 'ShaderNodeSeparateColor'); L(nt, masks.outputs['Color'], sep.inputs[0])
    # blotchy tone variation and subsurface warmth
    blot = noise(nt, co, 38.0, 3.0, 0.6)
    col = mix_rgb(nt, math_node(nt, 'MULTIPLY', blot, 0.18), col, (0.62, 0.34, 0.28), 'MULTIPLY')
    col = mix_rgb(nt, math_node(nt, 'MULTIPLY', sep.outputs[2], 0.32), col, (0.7, 0.3, 0.27), 'MULTIPLY')   # flush: nose, cheeks, ears
    col = mix_rgb(nt, math_node(nt, 'MULTIPLY', sep.outputs[1], 0.25), col, (0.55, 0.28, 0.27), 'MULTIPLY')  # lips
    col = mix_rgb(nt, math_node(nt, 'MULTIPLY', masks.outputs['Alpha'], 0.35), col, (0.45, 0.36, 0.34), 'MULTIPLY')  # eye sockets
    # facial hair: dense dark dots (stubble) / longer strands (beard) inside the beard mask
    hair_c = cdef['hair_tint']
    dots = noise(nt, co, 900.0, 1.0, 0.5)
    dots = math_node(nt, 'GREATER_THAN', dots, 0.5)
    strands = noise(nt, co, 260.0, 6.0, 0.7, 1.5)
    stub = math_node(nt, 'MULTIPLY', math_node(nt, 'MULTIPLY', sep.outputs[0], dots), cdef['stubble'] * 0.85)
    beard = math_node(nt, 'MULTIPLY', math_node(nt, 'MULTIPLY', sep.outputs[0], math_node(nt, 'GREATER_THAN', strands, 0.42)), cdef['beard'])
    col = mix_rgb(nt, math_node(nt, 'MAXIMUM', stub, beard), col, hair_c)
    # battlefield wear: dust and dirt smudges, soot, sweat-streaked grime, small cuts and a bruise or two
    smudge = math_node(nt, 'MULTIPLY', smoothmask(nt, noise(nt, co, 9.0, 6.0, 0.7, 0.8), 0.5, 0.72), 0.5 * cdef.get('dirt', 1.0))
    col = mix_rgb(nt, smudge, col, (0.24, 0.19, 0.14), 'MULTIPLY')
    soot = math_node(nt, 'MULTIPLY', smoothmask(nt, noise(nt, co, 4.0, 5.0, 0.6, 1.2), 0.55, 0.75), 0.4 * cdef.get('dirt', 1.0))
    col = mix_rgb(nt, soot, col, (0.12, 0.11, 0.1), 'MULTIPLY')
    dust = math_node(nt, 'MULTIPLY', smoothmask(nt, noise(nt, co, 6.0, 4.0, 0.6), 0.45, 0.7), 0.06 * cdef.get('dirt', 1.0))
    col = mix_rgb(nt, dust, col, (0.5, 0.44, 0.36))
    cutn = noise(nt, co, 30.0, 6.0, 0.7, 2.5)
    cut = math_node(nt, 'MULTIPLY', math_node(nt, 'LESS_THAN', math_node(nt, 'ABSOLUTE', math_node(nt, 'SUBTRACT', cutn, 0.5)), 0.004),
                    math_node(nt, 'GREATER_THAN', noise(nt, co, 5.0, 2.0, 0.5), 0.66))
    col = mix_rgb(nt, cut, col, (0.32, 0.05, 0.04))
    bruise = math_node(nt, 'MULTIPLY', smoothmask(nt, noise(nt, co, 7.0, 3.0, 0.5, 0.3), 0.62, 0.78), 0.35 * cdef.get('bruise', 0.0))
    col = mix_rgb(nt, bruise, col, (0.42, 0.3, 0.36), 'MULTIPLY')
    if DEBUG_MASKS: col = masks.outputs['Color']
    L(nt, col, bsdf.inputs['Base Color'])
    bsdf.inputs['Roughness'].default_value = 0.52
    # pores + fine wrinkles + beard texture as bump
    pores = noise(nt, co, 1400.0, 2.0, 0.5)
    h = math_node(nt, 'ADD', math_node(nt, 'MULTIPLY', pores, 0.6), math_node(nt, 'ADD', math_node(nt, 'MULTIPLY', beard, 1.2), math_node(nt, 'MULTIPLY', cut, -1.5)))
    L(nt, bump(nt, h, 0.22, 0.0006), bsdf.inputs['Normal'])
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
    L(nt, tex.outputs['Color'], bsdf.inputs['Base Color'])
    L(nt, tex.outputs['Alpha'], bsdf.inputs['Alpha'])
    m['alpha_src'] = 'tex'
    bsdf.inputs['Roughness'].default_value = 0.08
    return m

def proc_material(name, mid, color, rough, kind, wear=1.0):
    """procedural surface for uniform & kit; tinted kinds bake as neutral grey detail the game multiplies by team camo"""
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
    if wear > 0 and kind in ('fabric', 'webbing', 'leather', 'helmet', 'boot', 'plain', 'metal'):
        col, h = weather(nt, co, col, h, 'boot' if name.endswith('_boot') else kind, wear)
    L(nt, col, bsdf.inputs['Base Color'])
    nrm = bump(nt, h, {'fabric': 0.32, 'webbing': 0.25, 'leather': 0.28}.get(kind, 0.1), {'fabric': 0.004, 'webbing': 0.002}.get(kind, 0.002))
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
    parts = {}
    for kind, name, atype in (('eyes', 'high-poly', 'Eyes'), ('eyebrows', c['brows'], 'Eyebrows'), ('eyelashes', c['lashes'], 'Eyelashes'), ('hair', c['hair'], 'Hair')):
        parts[kind] = HumanService.add_mhclo_asset(mhclo(kind, name), h, asset_type=atype, subdiv_levels=0, material_type='MAKESKIN')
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
    set_material(parts['eyebrows'], card_material(cls + '_brows', mhmat('eyebrows', c['brows']), c['hair_tint']))
    set_material(parts['eyelashes'], card_material(cls + '_lashes', mhmat('eyelashes', c['lashes']), (0.03, 0.025, 0.02)))
    set_material(parts['hair'], card_material(cls + '_hair', mhmat('hair', c['hair']), c['hair_tint']))
    for o in (h, parts['eyes'], parts['eyebrows'], parts['eyelashes'], parts['hair']): o['keep_uv'] = True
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
        if best:
            b = bones[best]; a, d = b.head_local, b.tail_local - b.head_local
            t = max(0.0, min(1.0, (v.co - a).dot(d) / max(1e-9, d.length_squared)))
        out.append((best, t))
    return out

def head_landmarks(h, rig):
    me = h.data
    lips = [v.co for v in me.vertices if any(h.vertex_groups[g.group].name == 'lips' for g in v.groups)] if 'lips' in h.vertex_groups else []
    lc = sum(lips, Vector()) / len(lips) if lips else Vector((0, -0.1, rig.data.bones['head'].head_local.z + 0.02))
    hb = rig.data.bones['head']
    return {'lips': lc, 'head_base': hb.head_local.copy(), 'head_top': hb.tail_local.copy()}

def paint_skin_masks(h, rig, dom):
    """vertex-colour masks for the skin shader: r beard area, g lips, b flush (nose/cheeks/ears), a eye sockets"""
    lm = head_landmarks(h, rig)
    lips = lm['lips']
    me = h.data
    attr = me.color_attributes.new('masks', 'FLOAT_COLOR', 'POINT')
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
        if bn not in ('head', 'neck_01'):
            attr.data[v.index].color = (0, 0, 0, 0); continue
        dx, dy, dz = p.x - lips.x, p.y - lips.y, p.z - lips.z
        front = ss(0.11, 0.02, dy)                         # y grows toward the back of the head
        # beard: jaw, chin, upper lip and cheeks below the cheekbone line, fading down the neck
        upper = 1.0 - ss(0.012 + abs(dx) * 0.55, 0.035 + abs(dx) * 0.55, dz)
        lower = ss(-0.135, -0.085, dz)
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

def make_boots(cls, body, dom, LM, M):
    """combat boots: the foot's own convex shape (toes smoothed away) welded to a lofted shaft round the ankle and
    calf, voxel-remeshed into one clean shell, plus a separate rubber sole with a raised heel. Returns [boots, soles]."""
    me = bpy.data.meshes.new(cls + '_boots'); bm = bmesh.new()
    soles = bpy.data.meshes.new(cls + '_soles'); sbm = bmesh.new()
    co = [v.co for v in body.data.vertices]
    for side in ('l', 'r'):
        foot = [co[i].copy() for i, (bn, t) in enumerate(dom) if bn in (f'foot_{side}', f'ball_{side}')]
        sub = bmesh.new()
        for p in foot: sub.verts.new(p)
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
        # sole: the foot's footprint, grown a little, 2.5 cm thick, with a 1 cm higher heel block at the back
        fx = [p.x for p in foot]; fy = [p.y for p in foot]
        x0, x1, ya, yb = min(fx) - 0.008, max(fx) + 0.008, min(fy) - 0.012, max(fy) + 0.01
        cxs = (x0 + x1) / 2
        outline = []
        for i in range(20):   # rounded toe and heel: a stadium shape along y
            u = i / 19
            yy = ya + (yb - ya) * u
            w = (x1 - x0) / 2 * (0.78 + 0.22 * math.sin(math.pi * min(1.0, u * 1.25)))   # narrower at the heel
            outline.append((cxs - w, yy)); outline.insert(0, (cxs + w, yy))
        top = 0.025
        vb = [sbm.verts.new((x, y, 0.0)) for x, y in outline]
        vt = [sbm.verts.new((x, y, top + (0.012 if y > ya + (yb - ya) * 0.72 else 0.0))) for x, y in outline]
        n = len(outline)
        sbm.faces.new(vt); sbm.faces.new(list(reversed(vb)))
        for i in range(n): sbm.faces.new((vb[i], vb[(i + 1) % n], vt[(i + 1) % n], vt[i]))
    bm.to_mesh(me); bm.free()
    sbm.to_mesh(soles); sbm.free()
    ob = bpy.data.objects.new(cls + '_boots', me); link(ob)
    r = ob.modifiers.new('remesh', 'REMESH'); r.mode = 'VOXEL'; r.voxel_size = 0.006
    sm = ob.modifiers.new('smooth', 'SMOOTH'); sm.iterations = 6; sm.factor = 0.7
    d = ob.modifiers.new('disp', 'DISPLACE'); d.strength = 0.006; d.mid_level = 0.0
    apply_mods(ob, keep_armature=False)
    bm = bmesh.new(); bm.from_mesh(ob.data)
    for v in bm.verts:   # flatten the underside onto the sole (the foot's hull lifts at the toes)
        if v.co.z < 0.06: v.co.z = 0.02 + (v.co.z - 0.0) * 0.3 if v.co.z > 0.02 else 0.02
    bm.to_mesh(ob.data); bm.free()
    dc = ob.modifiers.new('dec', 'DECIMATE'); dc.ratio = 0.5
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
        'scarf': proc_material(cls + '_scarf', 'matte', (0.3, 0.29, 0.22), 0.95, 'fabric', 1.2),
    }
    parts = []
    # uniform
    GM = garment_masks(cls, dom, [v.co for v in body.data.vertices], LM)
    top = shell(body, GM['shirt'], cls + '_shirt', 0.016 if kit.get('coat') else 0.011, loose=0.012 if kit.get('coat') else 0.006, smooth_iters=8 if kit.get('coat') else 6)
    pants = shell(body, GM['pants'], cls + '_pants', 0.013, loose=0.009, smooth_iters=6)
    boots, soles = make_boots(cls, body, dom, LM, M)
    for o in (top, pants): set_material(o, M['fabric'])
    pants_bottom = None
    parts += [top, pants, boots, soles]
    if kit['gloves'] != 'none':
        gl = shell(body, GM['glove'], cls + '_gloves', 0.004 if kit['gloves'] == 'tactical' else 0.008, smooth_iters=1, smooth_fac=0.3)
        parts.append(set_material(gl, M['glove']))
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
    if kit['torso'] == 'plate_carrier':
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
    elif kit['torso'] == 'chest_rig':
        rigb = band(top, lambda p: TZ(0.2) < p.z < TZ(0.58) and p.y < 0.0 and abs(p.x) < 0.17, cls + '_chestrig', 0.016, 0.02, M['webbing'], 3)
        straps = band(top, lambda p: p.z > TZ(0.5) and 0.07 < abs(p.x) < 0.13, cls + '_hstraps', 0.012, 0.006, M['webbing'], 1)
        parts += [rigb, straps]
        fy = min(v.co.y for v in rigb.data.vertices)
        for i, x in enumerate((-0.11, -0.04, 0.04, 0.11)):
            parts.append(set_material(prim('box', f'{cls}_pouch{i}', (0.06, 0.035, 0.085), (x, fy - 0.01, TZ(0.35)), bevel=0.008), M['webbing']))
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
    if kit['head'] == 'helmet':
        helm = dome(cls + '_helmet', body, dom, lm, 0.03, lz + 0.115, lz + 0.075, lz + 0.05, 0.012, M['helmet'])
        cx, cy, eq, rx, ry, rz = helm['dome']
        nvg = set_material(prim('box', cls + '_nvgmount', (0.045, 0.018, 0.035), (cx, cy - ry - 0.008, lz + 0.155), (0.3, 0, 0), bevel=0.006), M['black'])
        rails = [set_material(prim('box', f'{cls}_rail{s}', (0.008, 0.07, 0.016), (cx + s * (rx + 0.004), cy - 0.01, lz + 0.115), bevel=0.003), M['black']) for s in (-1, 1)]
        parts += [helm, nvg] + rails
        rigid_parts = [helm, nvg] + rails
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
        sc_ = scarf(cls, body, dom, lm, rig, M['scarf']); parts.append(sc_)
        print('SCARF', [round(min((sc_.matrix_world @ Vector(b))[i] for b in sc_.bound_box), 3) for i in range(3)], [round(max((sc_.matrix_world @ Vector(b))[i] for b in sc_.bound_box), 3) for i in range(3)], lz)
    c, pts = ring_at(pants, z_belt)
    n_p = kit.get('pouches', 0)
    angs = {6: (-0.75, -0.45, -0.15, 0.15, 0.45, 0.75), 3: (-0.9, 0.5, 0.85), 2: (-0.6, 0.6)}.get(n_p, ())
    for i, ang in enumerate(angs):
        pp, nn = place_on_ring(c, pts, ang, 0.008)
        parts += pouch(f'{cls}_bp{i}', pp + Vector((0, 0, -0.02)), nn, (0.075, 0.042, 0.085), M['leather'], M['leather_dk'], M['brass'])
    if kit.get('hipbag'):
        pp, nn = place_on_ring(c, pts, -1.75, 0.02)
        bag = set_material(prim('box', cls + '_hipbag', (0.2, 0.09, 0.17), (0, 0, 0), bevel=0.02), M['webbing'] if cls == 'medic' else M['tan'])
        bag.data.transform(Matrix.Translation(pp + nn * 0.045 + Vector((0, 0, -0.1))) @ Matrix.Rotation(math.atan2(nn.x, -nn.y), 4, 'Z'))
        parts.append(bag)
        shoulder = Vector((0.12, 0, LM['tz1'] - 0.01)); hip = Vector((pp.x * 0.9, 0, z_belt - 0.04))
        st = strap_across(top, cls + '_crossstrap', shoulder, hip, 0.04, 0.05 if kit['torso'] != 'utility_vest' else 0.03, 0.006, M['leather'] if cls == 'engineer' else M['webbing'])
        if st: parts.append(st)
    for o in parts:
        if o is None or o.get('weighted'): continue
        if o.parent == rig and any(m.type == 'ARMATURE' for m in o.modifiers) and len(o.vertex_groups) == 1: continue
        transfer_weights(o, body, rig)
    return [p for p in parts if p is not None]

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

def preview(cls, objs, path, suffix=''):
    os.makedirs(path, exist_ok=True)
    sc = SCENE
    setup_render(48)
    sc.render.resolution_x, sc.render.resolution_y = 800, 800
    if not sc.world: sc.world = bpy.data.worlds.new('w')
    sc.world.use_nodes = True
    bg = sc.world.node_tree.nodes['Background']; bg.inputs[0].default_value = (0.42, 0.45, 0.5, 1); bg.inputs[1].default_value = 0.7
    for o in [o for o in bpy.data.objects if o.type in ('CAMERA', 'LIGHT')]: bpy.data.objects.remove(o)
    def light(name, e, size, loc, tgt):
        l = bpy.data.objects.new(name, bpy.data.lights.new(name, 'AREA')); l.data.energy = e; l.data.size = size
        l.location = loc; look_at(l, tgt); link(l)
    light('key', 260, 1.5, (-1.3, -1.7, 2.3), (0, 0, 1.4)); light('rim', 160, 1.0, (1.5, 1.3, 2.0), (0, 0, 1.4)); light('fill', 60, 2.0, (1.6, -1.6, 0.8), (0, 0, 1.0))
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); link(cam); sc.camera = cam
    top = max((o.matrix_world @ Vector(b)).z for o in objs if o.type == 'MESH' and 'body' in o.name for b in o.bound_box)
    shots = [('face', (0.0, -0.66, top - 0.12), (0, 0, top - 0.13), 50), ('face34', (-0.45, -0.52, top - 0.1), (0, 0, top - 0.13), 50),
             ('body', (1.0, -3.4, 1.1), (0, 0, 0.92), 40), ('back', (-1.3, 3.2, 1.2), (0, 0, 0.95), 40)]
    for name, pos, tgt, lens in shots:
        cam.location = pos; look_at(cam, tgt); cam.data.lens = lens
        sc.render.filepath = os.path.join(path, f'{cls}{suffix}_{name}.png')
        bpy.ops.render.render(write_still=True)

# ---------------------------------------------------------------- main
STAGES = argv[argv.index('--stage') + 1].split(',') if '--stage' in argv else ['build', 'export']
TARGET_H = {'rifleman': 1.8, 'medic': 1.72, 'engineer': 1.78}       # top of the head, metres
LOD_TRIS = (36000, 9000, 2400)

def build_class(cls):
    clear_scene()
    body, rig, cards = build_human(cls)
    dom = bone_dominance(body, rig)
    LM = landmarks(rig); LMZ.update({k: v for k, v in LM.items() if not callable(v)})
    paint_skin_masks(body, rig, dom)
    region = body_region(cls, dom, [v.co for v in body.data.vertices])
    kit = build_kit(cls, body, rig, region, dom)
    hide_covered_body(body, region)
    return body, rig, cards, kit

# ---------------------------------------------------------------- 4a. join, atlas UVs
def ensure_atlas_uv(ob):
    me = ob.data
    has = ob.get('keep_uv') and 'UVMap' in me.uv_layers   # MakeHuman parts keep their layout; everything built here is re-projected
    at = me.uv_layers.new(name='atlas')
    if has:
        src = me.uv_layers['UVMap'].data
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
        while len(o.data.uv_layers) > 1 and o.data.uv_layers[-1].name not in ('UVMap',): o.data.uv_layers.remove(o.data.uv_layers[-1])
        if len(o.data.uv_layers) == 1 and o.data.uv_layers[0].name != 'UVMap': o.data.uv_layers[0].name = 'UVMap'
        ensure_atlas_uv(o)
        if 'masks' not in o.data.color_attributes: o.data.color_attributes.new('masks', 'FLOAT_COLOR', 'POINT')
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
    def boost(f):
        m = mats[f.material_index]; mid = m.get('mid', 1) if m else 1
        if mid == MID['skin']: return 2.6 if f.calc_center_median().z > face_z else 1.2
        if mid == MID['eye']: return 2.0
        if mid == MID['hair']: return 1.6 if 'brow' in m.name or 'lash' in m.name else 1.3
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
    bpy.ops.uv.pack_islands(rotate=True, margin=0.002)
    bpy.ops.object.mode_set(mode='OBJECT')

# ---------------------------------------------------------------- 4b. bake
def bake_images(cls, ob, outdir):
    setup_render(1)
    sc = SCENE
    sc.cycles.samples = 4 if QUICK else 16
    sc.render.bake.margin = 6
    sc.render.bake.use_selected_to_active = False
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
    select_only(ob)
    # albedo
    alb = new_img(cls + '_albedo'); target(alb)
    bpy.ops.object.bake(type='DIFFUSE', pass_filter={'COLOR'}, uv_layer='atlas')
    # ambient occlusion (self-shadowing under straps, in folds, armpits)
    ao = new_img(cls + '_ao', alpha=False); target(ao)
    sc.cycles.samples = 16 if QUICK else 64
    bpy.ops.object.bake(type='AO', uv_layer='atlas')
    # tangent-space normals (pores, weave, folds, mud, tears)
    nrm = new_img(cls + '_normal', alpha=False, noncolor=True); target(nrm)
    sc.cycles.samples = 4 if QUICK else 16
    bpy.ops.object.bake(type='NORMAL', normal_space='TANGENT', uv_layer='atlas')
    # coverage alpha (hair & lash cards, eye cornea): emission of each material's alpha
    cov = new_img(cls + '_cov', alpha=False); target(cov)
    saved = []
    for m in mats:
        nt = m.node_tree; out = nt.nodes['Material Output']
        old = out.inputs['Surface'].links[0].from_socket if out.inputs['Surface'].links else None
        em = nt.nodes.new('ShaderNodeEmission'); em.name = 'cov_emit'
        bsdf = next((n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'), None)
        if bsdf and bsdf.inputs['Alpha'].links:
            src = bsdf.inputs['Alpha'].links[0].from_socket
            nt.links.new(src, em.inputs['Color'])
        else:
            em.inputs['Color'].default_value = (1, 1, 1, 1)
        nt.links.new(em.outputs[0], out.inputs['Surface'])
        saved.append((m, old, em))
    bpy.ops.object.bake(type='EMIT', uv_layer='atlas')
    for m, old, em in saved:
        nt = m.node_tree
        if old: nt.links.new(old, nt.nodes['Material Output'].inputs['Surface'])
        nt.nodes.remove(em)
    # combine: albedo * AO, alpha = coverage
    A = np.array(alb.pixels[:], dtype=np.float32).reshape(-1, 4)
    O = np.array(ao.pixels[:], dtype=np.float32).reshape(-1, 4)
    C = np.array(cov.pixels[:], dtype=np.float32).reshape(-1, 4)
    A[:, :3] *= (0.45 + 0.55 * O[:, :1])
    A[:, 3] = C[:, 0]
    alb.pixels = A.ravel().tolist()
    os.makedirs(outdir, exist_ok=True)
    for im, name, q in ((alb, f'{cls}_albedo.webp', 88), (nrm, f'{cls}_normal.webp', 90)):
        im.filepath_raw = os.path.join(outdir, name)
        im.file_format = 'WEBP'
        sc.render.image_settings.file_format = 'WEBP'
        sc.render.image_settings.quality = q
        sc.render.image_settings.color_mode = 'RGBA' if im is alb else 'RGB'
        im.save_render(os.path.join(outdir, name), scene=sc)
    return alb, nrm

# ---------------------------------------------------------------- 4c. LODs
def uv_islands(me):
    """per polygon: atlas UV island id (faces sharing an edge with identical UVs on both corners)"""
    bm = bmesh.new(); bm.from_mesh(me); bm.faces.ensure_lookup_table()
    uvl = bm.loops.layers.uv['atlas']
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

def reproject_uvs(src, dst):
    """decimation smears UVs across island seams: give every LOD face the UVs of the source surface, sampled only
    from the one island its centre lies on"""
    sme, dme = src.data, dst.data
    isl, n = uv_islands(sme)
    suv = sme.uv_layers['atlas'].data
    tris = {}
    sme.calc_loop_triangles()
    for t in sme.loop_triangles: tris.setdefault(isl[t.polygon_index], []).append(t)
    trees = {}
    for k, ts in tris.items():
        verts = [sme.vertices[v].co.copy() for t in ts for v in t.vertices]
        trees[k] = (BVHTree.FromPolygons(verts, [(3 * i, 3 * i + 1, 3 * i + 2) for i in range(len(ts))]), ts)
    allv = [v.co.copy() for v in sme.vertices]
    alltree = BVHTree.FromPolygons(allv, [tuple(t.vertices) for t in sme.loop_triangles])
    alltris = list(sme.loop_triangles)
    duv = dme.uv_layers['atlas'].data
    from mathutils.geometry import barycentric_transform
    for poly in dme.polygons:
        c = poly.center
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
    if level >= 2:      # far: no lashes or brows (sub-pixel alpha cards shimmer)
        kill = [f for f in bm.faces if mats[f.material_index] and ('lash' in mats[f.material_index].name or 'brow' in mats[f.material_index].name)]
        bmesh.ops.delete(bm, geom=kill, context='FACES')
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    bm.to_mesh(me); bm.free()
    cur = sum(len(p.vertices) - 2 for p in me.polygons)
    # face is decimated less: 'decimable' weight 1 everywhere except the face
    g = lod.vertex_groups.get('decimable') or lod.vertex_groups.new(name='decimable')
    face_z = max(v.co.z for v in me.vertices) - 0.3
    for v in me.vertices:
        protect = v.co.z > face_z and v.co.y < 0.0
        g.add([v.index], (0.35 if level == 1 else 1.0) if protect else 1.0, 'REPLACE')
    ratio = min(1.0, tris / max(1, cur))
    if ratio < 0.999:
        d = lod.modifiers.new('dec', 'DECIMATE'); d.ratio = ratio; d.use_collapse_triangulate = True
        d.vertex_group = 'decimable'; d.vertex_group_factor = 1.0
        for _ in range(len(lod.modifiers) - 1): pass
        select_only(lod)
        while lod.modifiers[0].name != 'dec': bpy.ops.object.modifier_move_up(modifier='dec')
        bpy.ops.object.modifier_apply(modifier='dec')
    lod.vertex_groups.remove(lod.vertex_groups['decimable'])
    if ratio < 0.999: reproject_uvs(ob, lod)
    return lod

# ---------------------------------------------------------------- 5. animation clips
# Poses are written as rotations about ARMATURE axes (Blender: +X character's left, +Y back, +Z up), in degrees,
# applied in each bone's parent-relative rest frame: thigh -X swings the leg forward, calf +X bends the knee,
# spine +X leans forward, +Z twists left. 'L:' prefix = bone-local axes (fingers). 'pelvis@' = pelvis offset (m).
FPS = 30
def cyc(t, a, b, ph=0.0): return a + (b - a) * (0.5 - 0.5 * math.cos(2 * math.pi * (t + ph)))
def s(t, ph=0.0): return math.sin(2 * math.pi * (t + ph))

def gait(t, swing, knee, lift, bob, lean, twist, arm=0.0, spread=-6.0):
    """one locomotion cycle sample (t 0..1): legs in antiphase"""
    P = {}
    for side, ph in (('l', 0.0), ('r', 0.5)):
        u = (t + ph) % 1.0
        th = -swing * math.cos(2 * math.pi * u)                       # forward at u = 0, back at 0.5
        if th > 0: th *= 0.55                                           # legs reach forward more than they trail
        kn = knee * max(0.0, math.sin(2 * math.pi * (u - 0.55))) ** 1.2 + lift * max(0.0, math.sin(2 * math.pi * (u - 0.6))) + 6
        ft = -0.45 * th - 0.35 * kn * (1 if u > 0.5 else 0.3) + 8
        sp = (-spread if side == 'l' else spread)   # negative spread brings the feet in under the body (the base mesh stands in an A-pose)
        P[f'thigh_{side}'] = (th - 4, sp, 0); P[f'calf_{side}'] = (kn, 0, 0); P[f'foot_{side}'] = (ft * 0.45, 0, 0)
        P[f'ball_{side}'] = (-max(0.0, -th) * 0.3, 0, 0)
    P['pelvis'] = (lean * 0.3, 0, twist * s(t))
    P['spine_01'] = (lean * 0.35, 0, -twist * 0.6 * s(t)); P['spine_02'] = (lean * 0.35, 0, -twist * 0.5 * s(t)); P['spine_03'] = (lean * 0.3, 0, -twist * 0.4 * s(t))
    P['neck_01'] = (-lean * 0.5, 0, twist * 0.5 * s(t)); P['head'] = (-lean * 0.4, 0, twist * 0.3 * s(t))
    P['pelvis@'] = (0, 0, -bob * (0.5 + 0.5 * math.cos(4 * math.pi * t)))
    return P

def stand(breath=0.0, crouch=0.0):
    P = {'thigh_l': (-2, 3.5, 0), 'thigh_r': (3, -3.5, 0), 'calf_l': (5, 0, 0), 'calf_r': (4, 0, 0), 'foot_l': (-3, 0, 0), 'foot_r': (-4, 0, 0),
         'spine_02': (2 + breath, 0, 0), 'spine_03': (1 + breath * 0.6, 0, 0), 'pelvis@': (0, 0, -0.012 * breath)}
    return P

def crouch_pose(t=None, walk=False):
    """low tactical crouch: weight on the balls of the feet, left foot forward; walk: a ducking stride"""
    if walk:
        P = gait(t, 30, 70, 12, 0.03, 22, 6, spread=-2)
        for side in ('l', 'r'):
            th, sp, _ = P[f'thigh_{side}']; P[f'thigh_{side}'] = (th - 62, sp, 0)
            kn, _, _ = P[f'calf_{side}']; P[f'calf_{side}'] = (kn * 0.6 + 82, 0, 0)
            P[f'foot_{side}'] = (-20 + kn * 0.1, 0, 0)
        P['pelvis@'] = (0, 0.02, -0.42 + P['pelvis@'][2])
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

def jump_pose(f):
    """f 0..1: push-off crouch -> tucked in the air -> legs reaching for the ground"""
    tuck = math.sin(min(1.0, f / 0.7) * math.pi) if f < 0.7 else 0.0
    reach = max(0.0, (f - 0.6) / 0.4)
    push = max(0.0, 1 - f / 0.15)
    return {'thigh_l': (-40 * tuck - 18 * reach - 25 * push, -4, 0), 'calf_l': (70 * tuck + 20 * reach + 40 * push, 0, 0), 'foot_l': (25 * tuck, 0, 0),
            'thigh_r': (-15 * tuck - 30 * reach - 25 * push, 4, 0), 'calf_r': (85 * tuck + 15 * reach + 40 * push, 0, 0), 'foot_r': (30 * tuck, 0, 0),
            'spine_01': (6 * tuck + 10 * push, 0, 0), 'spine_02': (4 * tuck, 0, 0), 'pelvis@': (0, 0, -0.12 * push)}

def death_pose(f):
    """knees buckle, body twists and crumples backwards onto the ground"""
    e = 1 - (1 - min(1.0, f)) ** 2
    k = min(1.0, f * 2.2)
    return {'pelvis': (-82 * e, 0, 25 * e), 'spine_01': (-8 * e, 0, -8 * e), 'spine_02': (-6 * e, 6 * e, 0), 'neck_01': (20 * e, 0, 0), 'head': (15 * e, 0, 30 * e),
            'thigh_l': (-60 * k + 50 * e, -10 * e, 0), 'calf_l': (80 * k - 50 * e, 0, 0), 'thigh_r': (-30 * k + 40 * e, 14 * e, 0), 'calf_r': (90 * k - 70 * e, 0, 0),
            'foot_l': (30 * e, 0, 0), 'foot_r': (20 * e, 0, 0), 'pelvis@': (0, 0.25 * e, -0.82 * e - 0.25 * k * (1 - e))}

def sit_pose():
    return {'thigh_l': (-88, -6, 0), 'thigh_r': (-88, 6, 0), 'calf_l': (85, 0, 0), 'calf_r': (85, 0, 0), 'foot_l': (-5, 0, 0), 'foot_r': (-5, 0, 0),
            'spine_01': (-4, 0, 0), 'spine_02': (4, 0, 0), 'pelvis@': (0, 0.05, -0.38)}

def aim_pose():
    """standing firing stance: left foot forward, right back and turned out, knees soft, torso into the gun"""
    return {'thigh_l': (-14, -6, 8), 'calf_l': (12, 0, 0), 'foot_l': (2, 0, 0), 'thigh_r': (12, 8, 25), 'calf_r': (10, 0, 0), 'foot_r': (-12, 0, 0),
            'pelvis': (3, 0, 22), 'spine_01': (4, 0, -10), 'spine_02': (5, 0, -8), 'spine_03': (3, 0, -4), 'neck_01': (-4, 0, 0), 'head': (-4, 0, 0),
            'pelvis@': (0, 0.0, -0.035)}

GRIP = {f'{f}_0{i}_{s_}': ('L', (55 if f != 'thumb' else 18) + (8 if i > 1 else 0)) for f in ('index', 'middle', 'ring', 'pinky', 'thumb') for i in (1, 2, 3) for s_ in ('l', 'r')}

def build_clips():
    """name -> (frames, loop, natural speed m/s, sampler(t in 0..1) -> pose dict)"""
    return {
        'idle':        (60, True, 0.0, lambda t: stand(1.5 * s(t))),
        'walk':        (34, True, 1.6, lambda t: gait(t, 22, 40, 8, 0.025, 4, 4)),
        'run':         (22, True, 5.0, lambda t: gait(t, 40, 88, 18, 0.05, 11, 7)),
        'sprint':      (18, True, 7.4, lambda t: gait(t, 50, 100, 22, 0.06, 18, 9)),
        'crouch':      (60, True, 0.0, lambda t: {**crouch_pose(), 'spine_02': (7 + 1.2 * s(t), 0, 0)}),
        'crouch_walk': (36, True, 2.6, lambda t: crouch_pose(t, True)),
        'prone':       (60, True, 0.0, lambda t: {**prone_pose(), 'spine_02': (-6 + 1.0 * s(t), 0, 0)}),
        'crawl':       (48, True, 1.15, lambda t: prone_pose(t)),
        'aim':         (60, True, 0.0, lambda t: {**aim_pose(), 'spine_02': (5 + 0.8 * s(t), 0, -8)}),
        'jump':        (24, False, 0.0, jump_pose),
        'death':       (36, False, 0.0, death_pose),
        'sit':         (2, True, 0.0, lambda t: sit_pose()),
        'grip':        (2, True, 0.0, lambda t: dict(GRIP)),
    }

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

def author_actions(rig, clips):
    """keyframe every clip as a Blender action on the rig (inspectable in Blender) and return sampled data"""
    rig.animation_data_create()
    sampled = {}
    for name, (frames, loop, speed, fn) in clips.items():
        act = bpy.data.actions.new(name)
        rig.animation_data.action = act
        for pb in rig.pose.bones: pb.rotation_mode = 'QUATERNION'
        keys = []
        for f in range(frames + (0 if loop else 1)):
            t = f / frames
            basis = pose_to_basis(rig, fn(t))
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
    scale = TARGET_H[cls] / body_top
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
    entry = {'scale': scale, 'height': TARGET_H[cls], 'bones': skel, 'lods': [], 'albedo': f'{cls}_albedo.webp', 'normal': f'{cls}_normal.webp'}
    for i, lod in enumerate(lods):
        verts, index, nv = mesh_arrays(lod, bones, scale)
        while len(blob) % 4: blob.append(0)
        vo = len(blob); blob += verts
        wide = nv > 65535
        while len(blob) % 4: blob.append(0)
        io = len(blob); blob += struct.pack(f'<{len(index)}{"I" if wide else "H"}', *index)
        entry['lods'].append({'vo': vo, 'vc': nv, 'io': io, 'ic': len(index), 'u32': wide})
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

def main():
    blob, manifest = bytearray(), {'format': 'pos f32x3 | normal i8x4 (w=mat) | tangent i8x4 (w=sign) | uv u16x2 | joints u8x4 | weights u8x4; clips f32 loc3 quat4 (wxyz) per bone per frame', 'classes': {}}
    clips_done = False
    for cls in CLASSES:
        if ONLY and cls not in ONLY: continue
        body, rig, cards, kit = build_class(cls)
        objs = [body] + [o for o in cards.values() if o] + kit
        tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in objs)
        print('BUILT', cls, 'parts', len(objs), 'tris', tris, 'height', round(max((body.matrix_world @ Vector(b)).z for b in body.bound_box), 3))
        if PREVIEW and 'preview' in STAGES: preview(cls, objs, PREVIEW)
        if 'export' not in STAGES: continue
        lod0 = join_character(cls, objs, rig)
        pack_atlas(lod0)
        bake_images(cls, lod0, OUT)
        lods = [make_lod(lod0, 0, LOD_TRIS[0])] + [make_lod(lod0, i, LOD_TRIS[i]) for i in (1, 2)]
        if not clips_done:
            clips = author_actions(rig, build_clips())
            export_clips(clips, blob, manifest, [b.name for b in rig.data.bones])
            clips_done = True
        export_class(cls, rig, lods, None, OUT, blob, manifest)
        if PREVIEW and 'lodpreview' in STAGES:
            for i, l in enumerate(lods):
                for o in bpy.data.objects:
                    if o.type == 'MESH': o.hide_render = o is not l
                preview(cls, [l], PREVIEW, f'_lod{i}')
    if 'export' in STAGES:
        os.makedirs(OUT, exist_ok=True)
        name = 'characters'
        with open(os.path.join(OUT, name + '.bin'), 'wb') as f: f.write(blob)
        with open(os.path.join(OUT, name + '.json'), 'w') as f: json.dump(manifest, f, separators=(',', ':'))
        print('WROTE', name, len(blob) // 1024, 'KB')

main()
