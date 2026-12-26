"""What a vehicle's original is painted with: a node material for each of the kit's names, worn as a vehicle in the field is
(edges chipped to primer and steel, dirt in the crevices, rain streaks, dust where it settles, rust where water stands).
Each gives what isn't paint as a colour, and `paint`: how much of the vehicle's own paint shows there, times how light it
is (colour = that + paint * the camouflage, which the game lays on itself), a roughness, a metalness and a height for the
fine relief. dress() is the look for pictures, dress('colour' | 'rest') gives them out as light, for the bake (rest: red
the paint / PAINT_MAX, and 2 more where a ray found the original's outside, green the roughness, blue the open air round it)."""
import bpy, math
PAINT_MAX = 1.4
VAEL = ((0.155, 0.165, 0.098), (0.06, 0.072, 0.042), (0.125, 0.085, 0.05))   # the pictures' camouflage: green, dark green, brown
KESSAR = ((0.386, 0.324, 0.195), (0.155, 0.144, 0.083), (0.328, 0.18, 0.105))   # (SHEET_FS' three tones of TEAM_PAINT[1])
TIGER = ((0.386, 0.324, 0.195), (0.21, 0.195, 0.1), (0.062, 0.055, 0.036))   # khaki, olive patches, black-brown strokes: the soldiers' (the skin shader)
LOOK = 'vael'   # which of CAMO the pictures wear
BAKING = False   # (dress: for the sheet)
ROUND = 0.003   # how far an edge's light is rounded off, metres (0: as hard as it's modelled, the weapons')
WIDE = 0.0   # metres: the open air looked for as far as this too (a landmark's rooms: what lies under a roof is known by it - the game lays no snow there)
ROOMY = ()   # the materials a room people fight in is lined with: only the near air counts for them (WIDE has a closed room in the dark)

class Net:
    def __init__(s, m): m.use_nodes = True; s.nt = m.node_tree; s.nt.nodes.clear(); s._c = None
    def n(s, t, **kw):
        x = s.nt.nodes.new('ShaderNode' + t)
        for k, v in kw.items(): setattr(x, k, v)
        return x
    def set(s, sock, v):
        if isinstance(v, bpy.types.NodeSocket): s.nt.links.new(v, sock)
        elif v is not None:
            if sock.type == 'RGBA' and not isinstance(v, (int, float)): v = (*v[:3], 1)
            elif sock.type == 'RGBA': v = (v, v, v, 1)
            elif sock.type == 'VECTOR' and isinstance(v, (int, float)): v = (v, v, v)
            sock.default_value = v
    def m(s, op, a, b=None, c=None, clamp=False):
        x = s.n('Math', operation=op, use_clamp=clamp)
        for i, v in enumerate((a, b, c)): s.set(x.inputs[i], v)
        return x.outputs[0]
    def mul(s, a, b): return s.m('MULTIPLY', a, b)
    def add(s, a, b): return s.m('ADD', a, b)
    def sat(s, a): return s.m('ADD', a, 0.0, clamp=True)
    def inv(s, a): return s.m('SUBTRACT', 1.0, a, clamp=True)
    def step(s, x, a, b, lo=0.0, hi=1.0):   # smooth from lo at a to hi at b
        r = s.n('MapRange', interpolation_type='SMOOTHSTEP'); s.set(r.inputs['Value'], x)
        for k, v in (('From Min', a), ('From Max', b), ('To Min', lo), ('To Max', hi)): r.inputs[k].default_value = v
        return r.outputs['Result']
    def mix(s, f, a, b, mode='MIX'):
        x = s.n('Mix', data_type='RGBA', blend_type=mode); x.clamp_factor = True; s.set(x.inputs[0], f); s.set(x.inputs[6], a); s.set(x.inputs[7], b); return x.outputs[2]
    def lerp(s, f, a, b): return s.add(a, s.mul(f, s.m('SUBTRACT', b, a)))
    def pos(s, sc=(1, 1, 1), off=(0, 0, 0)):
        if s._c is None: s._c = s.n('TexCoord').outputs['Object']
        x = s.n('Mapping'); s.set(x.inputs['Vector'], s._c); x.inputs['Scale'].default_value = sc; x.inputs['Location'].default_value = off; return x.outputs[0]
    def noise(s, scale=5, detail=4, rough=0.55, v=None, warp=0.0):
        x = s.n('TexNoise'); s.set(x.inputs['Vector'], v if v is not None else s.pos()); x.inputs['Scale'].default_value = scale; x.inputs['Detail'].default_value = detail; x.inputs['Roughness'].default_value = rough; x.inputs['Distortion'].default_value = warp; return x.outputs[0]
    def cells(s, scale, v=None, out='Color', rnd=1.0):
        x = s.n('TexVoronoi'); s.set(x.inputs['Vector'], v if v is not None else s.pos()); x.inputs['Scale'].default_value = scale; x.inputs['Randomness'].default_value = rnd; return x.outputs[out]
    def geo(s, k): return s.n('NewGeometry').outputs[k]
    def xyz(s, v): x = s.n('SeparateXYZ'); s.set(x.inputs[0], v); return x.outputs
    def up(s): return s.xyz(s.geo('Normal'))[2]
    def height(s):   # metres over the ground (a joint's own height in `lift`)
        a = s.n('Attribute', attribute_type='OBJECT', attribute_name='lift'); return s.add(s.xyz(s.pos())[2], a.outputs['Fac'])
    def fall(s, wide, long, off=0.0):
        """a frame for what runs down a face: across it (level) and down it, whichever way it leans"""
        c = s.n('VectorMath', operation='CROSS_PRODUCT'); s.set(c.inputs[0], s.geo('True Normal')); c.inputs[1].default_value = (0, 0, 1); q = s.n('VectorMath', operation='NORMALIZE'); s.set(q.inputs[0], c.outputs[0])
        d = s.n('VectorMath', operation='DOT_PRODUCT'); s.set(d.inputs[0], q.outputs[0]); s.set(d.inputs[1], s.pos()); x = s.n('CombineXYZ'); s.set(x.inputs[0], s.add(s.mul(d.outputs['Value'], wide), off)); s.set(x.inputs[1], s.mul(s.xyz(s.pos())[2], long)); s.set(x.inputs[2], s.mul(s.noise(0.8, 1), 2.0)); return x.outputs[0]
    def ao(s, d, samples=8): x = s.n('AmbientOcclusion', samples=samples); x.inputs['Distance'].default_value = d; return x.outputs['AO']
    def edge(s, r):
        """0 on a flat, up to 1 along an edge that stands out (a hollow one has the dark of ao with it)"""
        b = s.n('Bevel', samples=6); b.inputs['Radius'].default_value = r; d = s.n('VectorMath', operation='DOT_PRODUCT'); s.set(d.inputs[0], b.outputs[0]); s.set(d.inputs[1], s.geo('Normal'))
        return s.step(s.m('SUBTRACT', 1.0, d.outputs['Value']), 0.004, 0.09)

DUST, DIRT, RUST, PRIMER, BARE = (0.27, 0.225, 0.16), (0.055, 0.045, 0.033), (0.16, 0.062, 0.024), (0.115, 0.075, 0.055), (0.26, 0.25, 0.235)

def weather(t, col, paint, rough, metal, h, wear=1.0, dust=1.0, streaks=1.0, bare=BARE, primer=PRIMER, rust=1.0, ao_d=0.07):
    """field wear over a base coat (paint None: a material with none)"""
    painted = paint is not None; paint = paint if painted else 0.0
    ao = t.ao(ao_d); big = t.noise(1.7, 5, 0.6); mid = t.noise(9, 5, 0.62); fine = t.noise(70, 4, 0.65); up = t.up(); ht = t.height()
    side = t.step(t.m('ABSOLUTE', up), 0.75, 0.35)
    def over(k, c, r=None, bare_=0.0):   # something lying on it, k of it covered
        nonlocal col, paint, rough, metal
        col = t.mix(k, col, c); metal = t.lerp(k, metal, bare_)
        if painted: paint = t.mul(paint, t.inv(k))
        if r is not None: rough = t.lerp(k, rough, r)
    # rain streaks down the upright faces, dark and pale
    if streaks:
        a = t.noise(1.0, 5, 0.7, t.fall(16, 1.1)); b = t.noise(1.0, 4, 0.65, t.fall(30, 1.6, 7.0))
        over(t.mul(t.mul(t.step(a, 0.53, 0.74), side), 0.36 * streaks), DIRT, 0.7)
        over(t.mul(t.mul(t.mul(t.step(b, 0.58, 0.8), side), t.step(big, 0.42, 0.62)), 0.26 * streaks), (0.33, 0.29, 0.22))
    # dirt in the hollows
    over(t.mul(t.step(t.add(ao, t.mul(t.m('SUBTRACT', mid, 0.5), 0.35)), 0.86, 0.42), 0.74), (0.042, 0.036, 0.027), 0.86)
    # rust weeping from joints
    if rust: over(t.mul(t.mul(t.step(t.noise(1.0, 6, 0.72, t.fall(9, 2.2, 3.0)), 0.6, 0.76), t.step(ao, 0.97, 0.72)), 0.75 * rust), t.mix(fine, RUST, (0.09, 0.04, 0.02)), 0.85)
    # chips and rubbed edges: primer at their rim, steel in the middle
    if wear:
        e = t.edge(0.012); wide = t.edge(0.034); far = t.step(big, 0.32, 0.64, -0.13, 0.07); open_ = t.step(ao, 0.66, 0.88)
        chip = t.add(t.add(t.mul(wide, 0.42 * wear), t.mul(t.m('SUBTRACT', t.noise(30, 7, 0.74, warp=0.5), 0.5), 1.5)), far)
        p = t.mul(t.step(chip, 0.4, 0.43), open_); q = t.mul(t.step(chip, 0.5, 0.53), open_); rub = t.mul(t.mul(t.mul(e, open_), t.step(t.add(mid, far), 0.36, 0.7)), 0.24)
        if painted: paint = t.mul(paint, t.add(1.0, t.mul(rub, 1.6)))
        else: col = t.mix(rub, col, bare)
        h = t.add(h, t.mul(p, -0.35)); over(p, primer, 0.6); over(q, bare, 0.36, 0.9)
    # mud thrown up low down: spatter thinning with height, caked in the corners; dust on what faces up, thicker low down
    if dust:
        sp = t.add(t.noise(17, 7, 0.72), t.add(t.mul(t.m('SUBTRACT', 0.95, ht), 0.3), t.mul(t.step(ao, 0.95, 0.5), 0.16))); g = t.mul(t.step(sp, 0.6, 0.68), min(1.0, 0.85 * dust))
        over(g, t.mix(mid, (0.115, 0.086, 0.056), (0.19, 0.15, 0.102)), 0.92); h = t.add(h, t.mul(g, 0.5))
        low = t.step(ht, 1.6, 0.35); patch = t.step(t.add(big, t.mul(t.m('SUBTRACT', mid, 0.5), 1.1)), 0.3, 0.68, 0.25, 1.0)
        k = t.add(t.mul(t.step(up, 0.3, 0.95), 0.5), t.mul(low, 0.7)); over(t.sat(t.mul(t.mul(t.mul(k, patch), t.step(ao, 1.0, 0.55, 0.75, 1.3)), dust * 0.85)), t.mix(mid, DUST, (0.2, 0.165, 0.118)), 0.93)
    return col, paint, rough, metal, h

def base_paint(t):
    big = t.noise(2.4, 4, 0.6); f = t.noise(130, 3, 0.7); u = t.step(t.up(), 0.2, 1.0)
    k = t.add(t.add(0.84, t.mul(big, 0.2)), t.add(t.mul(t.m('SUBTRACT', f, 0.5), 0.12), t.mul(u, 0.09)))
    return k, t.add(0.6, t.mul(t.m('SUBTRACT', big, 0.5), 0.2)), t.mul(f, 0.12)
def blotches(c):
    def lay(t):
        g = t.noise(0.62, 2, 0.45, warp=0.5); g2 = t.noise(0.7, 2, 0.45, t.pos((1, 1, 1), (9, 4, 2)), 0.5)
        return t.mix(t.step(g2, 0.575, 0.59), t.mix(t.step(g, 0.545, 0.56), c[0], c[1]), c[2])
    return lay
def tiger(t):
    """brush strokes running round the hull, each broken into lengths of a ragged width, over a ground in two tones"""
    x, y, z = t.xyz(t.pos()); b = t.add(t.add(t.mul(y, 4.6), t.mul(z, 2.0)), t.add(t.mul(t.m('SUBTRACT', t.noise(0.85, 2, 0.5), 0.5), 9.0), t.mul(t.m('SUBTRACT', t.noise(3.2, 2, 0.5), 0.5), 1.7)))
    row = t.m('FLOOR', b); st = t.mul(t.m('ABSOLUTE', t.m('SUBTRACT', t.m('FRACT', b), 0.5)), 2.0)
    def along(k, off): v = t.n('CombineXYZ'); t.set(v.inputs[0], t.add(t.mul(t.m('SUBTRACT', x, z), k), t.mul(row, 3.1))); t.set(v.inputs[1], t.add(t.mul(row, 1.7), off)); return v.outputs[0]
    run = t.noise(1.0, 1, 0.5, along(1.5, 0.0)); w = t.add(0.12, t.mul(t.noise(1.0, 2, 0.6, along(4.2, 20.0)), 0.52))
    edge = t.step(t.m('SUBTRACT', w, st), -0.02, 0.05); dark = t.mul(edge, t.step(run, 0.38, 0.44))
    return t.mix(dark, t.mix(t.step(t.noise(1.5, 2, 0.5, t.pos((1, 1, 1), (3, 8, 1)), 0.4), 0.54, 0.57), TIGER[0], TIGER[1]), TIGER[2])
CAMO = {'vael': blotches(VAEL), 'kessar': blotches(KESSAR), 'tiger': tiger}
def camouflage(t): return CAMO[LOOK](t)

def cloth(t, a, b, seed=0.0, crease=0.9):
    big = t.noise(5, 5, 0.6, t.pos((1, 1, 1), (seed, seed, 0))); f = t.noise(240, 2, 0.6); ao = t.ao(0.05); weave = t.mul(t.add(t.m('SINE', t.mul(t.xyz(t.pos())[0], 1500)), t.m('SINE', t.mul(t.xyz(t.pos())[2], 1500))), 0.5)
    col = t.mix(t.step(big, 0.3, 0.7), a, b); col = t.mix(t.mul(t.edge(0.02), 0.45 * crease), col, tuple(min(1, x * 1.8) for x in b)); col = t.mix(t.mul(t.step(ao, 0.95, 0.4), 0.75), col, tuple(x * 0.25 for x in a))
    col = t.mix(t.mul(t.step(t.noise(11, 5, 0.7, t.pos((1, 1, 1), (2, seed, 5))), 0.55, 0.75), 0.4), col, DIRT); d = t.mul(t.step(t.up(), 0.4, 1.0), 0.28); col = t.mix(d, col, DUST)
    return col, 0.0, 0.94, 0.0, t.add(t.mul(f, 0.35), t.mul(weave, 0.0 if BAKING else 0.12))   # (the weave is finer than the sheet's texels: baked, it came out as a grid of dots)

def surface(t, n):
    """(colour, paint, roughness, metal, height) of the kit's material n"""
    if n == 'paint': k, r, h = base_paint(t); return weather(t, (0, 0, 0), k, r, 0.0, h)
    if n == 'grip': k, r, h = base_paint(t); g = t.noise(420, 2, 0.9); return weather(t, (0, 0, 0), t.mul(k, 0.8), 0.95, 0.0, t.add(t.mul(t.step(g, 0.45, 0.65), 1.6), h), wear=0.0, dust=1.25)
    if n == 'stencil':   # lettering, worn through to the paint
        c, r, h = base_paint(t); k = t.step(t.add(t.noise(38, 6, 0.75), t.mul(t.noise(6, 3, 0.6), 0.3)), 0.7, 0.78); return weather(t, t.mix(k, (0.56, 0.55, 0.49), (0, 0, 0)), t.mul(c, k), 0.72, 0.0, 0.0, wear=0.0, dust=0.8)
    if n == 'gear': f = t.noise(60, 4, 0.6); return weather(t, t.mix(f, (0.03, 0.03, 0.029), (0.055, 0.053, 0.048)), None, t.add(0.42, t.mul(f, 0.2)), 0.35, t.mul(f, 0.1), wear=1.1, primer=(0.08, 0.075, 0.07), streaks=0.4, rust=0.8)
    if n == 'steel': f = t.noise(24, 6, 0.7); g = t.noise(120, 3, 0.6); return weather(t, t.mix(f, (0.3, 0.29, 0.275), (0.19, 0.175, 0.155)), None, t.add(0.26, t.mul(g, 0.3)), 0.95, t.mul(g, 0.15), wear=0.0, streaks=0.0, rust=1.4, dust=0.8)
    if n == 'track':
        f = t.noise(45, 6, 0.75); g = t.noise(210, 3, 0.7); c = t.mix(t.step(f, 0.35, 0.65), (0.075, 0.06, 0.047), (0.105, 0.062, 0.036)); c = t.mix(t.step(t.noise(14, 5, 0.7), 0.45, 0.65), c, (0.05, 0.045, 0.04))
        e = t.edge(0.008); ao = t.ao(0.05); c = t.mix(t.mul(t.step(ao, 0.92, 0.5), 0.75), c, (0.12, 0.092, 0.062)); k = t.mul(t.step(t.add(t.mul(e, 0.7), t.mul(f, 0.5)), 0.62, 0.8), t.step(ao, 0.7, 0.9))
        return t.mix(k, c, (0.33, 0.315, 0.29)), 0.0, t.lerp(k, 0.78, 0.34), t.mul(k, 0.95), t.add(t.mul(g, 0.9), t.mul(f, 0.5))
    if n == 'rubber':
        f = t.noise(50, 5, 0.7); ao = t.ao(0.05); c = t.mix(f, (0.018, 0.018, 0.018), (0.034, 0.033, 0.031)); e = t.edge(0.012); low = t.step(t.height(), 1.3, 0.2, 0.2, 1.0)
        c = t.mix(t.mul(t.sat(t.add(t.mul(e, 0.35), t.mul(t.step(ao, 0.95, 0.5), 0.7))), t.mul(low, 0.7)), c, DUST); c = t.mix(t.mul(t.step(t.noise(4, 5, 0.65), 0.45, 0.7), t.mul(low, 0.35)), c, DUST); return c, 0.0, 0.88, 0.0, t.mul(f, 0.6)
    if n == 'glass': k = t.sat(t.add(t.mul(t.step(t.ao(0.03), 0.9, 0.45), 0.5), t.mul(t.step(t.noise(7, 6, 0.7), 0.55, 0.8), 0.22))); return t.mix(k, (0.008, 0.017, 0.024), DUST), 0.0, t.lerp(k, 0.05, 0.8), 0.0, 0.0
    if n in ('lamp', 'redlens'):
        w = t.m('SINE', t.mul(t.xyz(t.pos())[0], 420)); k = t.mul(t.step(t.noise(9, 6, 0.7), 0.5, 0.8), 0.35); return t.mix(k, (0.62, 0.62, 0.58) if n == 'lamp' else (0.36, 0.012, 0.008), DUST), 0.0, t.lerp(k, 0.1, 0.7), 0.0, t.mul(w, 0.6)
    if n == 'canvas': return cloth(t, (0.165, 0.145, 0.085), (0.225, 0.2, 0.125))
    if n == 'tarp': return cloth(t, (0.085, 0.092, 0.052), (0.125, 0.128, 0.076), 3.0)
    if n == 'pack': return cloth(t, (0.12, 0.1, 0.058), (0.17, 0.145, 0.085), 7.0)
    if n == 'strap': return cloth(t, (0.075, 0.07, 0.042), (0.11, 0.1, 0.062), 5.0, 0.4)
    if n == 'net':
        v = t.pos((1, 2.6, 1)); w = t.noise(16, 3, 0.7, v, 1.4); x = t.noise(9, 4, 0.7, t.pos((2.2, 1, 1), (4, 1, 7)), 1.0); c = t.mix(t.step(w, 0.47, 0.53), (0.05, 0.062, 0.026), (0.105, 0.105, 0.05)); c = t.mix(t.step(x, 0.6, 0.64), c, (0.125, 0.082, 0.044))
        d = t.noise(75, 4, 0.8, v, 0.8); c = t.mix(t.step(d, 0.52, 0.4), c, (0.012, 0.014, 0.008)); c = t.mix(t.mul(t.step(t.ao(0.05), 0.95, 0.45), 0.8), c, (0.01, 0.011, 0.007)); return c, 0.0, 0.97, 0.0, t.mul(d, 5.0)
    if n in ('wood', 'bark'):
        P = t.pos((4, 60, 60) if n == 'bark' else (60, 3, 60) if False else (22, 5, 22)); v = t.pos((3.2, 42, 42)) if n == 'bark' else t.pos((90, 5, 90)); g = t.noise(1.0, 6, 0.65, v, 0.6); big = t.noise(3, 5, 0.6); ao = t.ao(0.05)
        a, b, d = ((0.255, 0.175, 0.1), (0.125, 0.08, 0.046), (0.05, 0.034, 0.022)) if n == 'bark' else ((0.33, 0.215, 0.115), (0.2, 0.12, 0.06), (0.07, 0.045, 0.028))
        c = t.mix(t.step(g, 0.35, 0.7), a, b); c = t.mix(t.mul(t.step(big, 0.45, 0.75), 0.55), c, d); c = t.mix(t.mul(t.step(ao, 0.95, 0.5), 0.75), c, (0.03, 0.022, 0.015)); c = t.mix(t.mul(t.step(t.up(), 0.3, 1.0), 0.22), c, DUST); c = t.mix(t.mul(t.edge(0.012), 0.35), c, tuple(x * 1.35 for x in a)); return c, 0.0, 0.8, 0.0, t.mul(g, 1.5 if n == 'bark' else 0.5)
    if n == 'olive': f = t.noise(6, 4, 0.6); return weather(t, t.mix(f, (0.075, 0.092, 0.045), (0.1, 0.115, 0.06)), None, 0.52, 0.0, 0.0, wear=1.15, streaks=0.7)
    if n == 'red': return weather(t, (0.27, 0.018, 0.01), None, 0.38, 0.0, 0.0, wear=0.9)
    if n == 'dark': return (0.005, 0.005, 0.005), 0.0, 0.95, 0.0, 0.0
    raise SystemExit(f'{n}: no such material')

LIFT = {'hull': 0.0, 'turret': 1.48, 'gun': 1.88, 'barrel': 1.88, 'wheel': 0.45, 'sprocket': 0.5, 'link': 0.1, 'a_turret': 1.48, 'a_gun': 2.08, 'a_radar': 2.83}
def dress(give=None, relief=0.0016):
    global BAKING; BAKING = give is not None
    for o in bpy.context.scene.objects:
        if o.type != 'MESH' or 'mat' not in o: continue
        o['lift'] = LIFT.get(o['joint'], 0.0); name = o['mat'] + (f'.{give}' if give else ''); m = bpy.data.materials.get(name)
        if not m:
            m = bpy.data.materials.new(name); t = Net(m); col, paint, rough, metal, h = surface(t, o['mat']); out = t.n('OutputMaterial')
            if give in ('colour', 'rest'):
                e = t.n('Emission'); m.cycles.emission_sampling = 'NONE'   # (light to read off, not to light with: as lamps, every triangle was sorted into Cycles' light tree again for each object baked from)
                if give == 'colour': t.set(e.inputs['Color'], col)
                else: c = t.n('CombineColor'); t.set(c.inputs[0], t.add(t.mul(paint, 1 / PAINT_MAX), t.mul(t.m('SUBTRACT', 1.0, t.geo('Backfacing')), 2.0))); t.set(c.inputs[1], rough); t.set(c.inputs[2], t.mul(t.ao(0.7, 16), t.add(0.42, t.mul(0.58, t.ao(WIDE, 24)))) if WIDE and o['mat'] not in ROOMY else t.ao(0.45 if o['mat'] in ROOMY else 0.7, 16)); t.set(e.inputs['Color'], c.outputs[0])
                t.set(out.inputs[0], e.outputs[0])
            else:
                p = t.n('BsdfPrincipled')
                if o['mat'] in ('paint', 'grip', 'stencil') and give is None: col = t.mix(1.0, col, t.mix(1.0, camouflage(t), paint, 'MULTIPLY'), 'ADD')
                t.set(p.inputs['Base Color'], col); t.set(p.inputs['Roughness'], rough); t.set(p.inputs['Metallic'], metal)
                b = t.n('Bump'); b.inputs['Distance'].default_value = relief; b.inputs['Strength'].default_value = 0.55; t.set(b.inputs['Height'], h); r = t.n('Bevel', samples=6); r.inputs['Radius'].default_value = ROUND; t.set(b.inputs['Normal'], r.outputs[0]); t.set(p.inputs['Normal'], b.outputs[0]); t.set(out.inputs[0], p.outputs[0])
        o.data.materials.clear(); o.data.materials.append(m)
