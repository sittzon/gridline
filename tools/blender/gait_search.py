"""Search a path-solved gait's settings against measured human figures, without a build (docs/polish-plan.md 1c).

    blender -b --python tools/blender/gait_search.py -- --gait run [--tries 4000] [--seed 1] [--top 8] [--show]

Loads build_characters.py's own gait functions (its source up to main(), so the first class's legs, LEG_REST), samples
one cycle of the gait (`stride_gait` for run / sprint, `walk_gait` for walk) for each candidate setting, and measures
what docs/human-motion.md tabulates: the share of the cycle a foot is down with the leg reaching it, the contact time,
the hips' rise and fall, the knee as the foot lands, its bend through the stance and at lift-off, its least bend and its
swing peak. Each candidate is the clip's current setting with a few numbers varied (`VARY`), scored by how far each
measure is from its target (`TARGETS`, with a tolerance each) plus a heavy cost for a stance frame the leg can't reach
(the foot would leave the ground) or a knee locked straight. Prints the current setting's measures, then the best found.
`--show` prints the measures of the current setting alone. Nothing is written: copy a setting into WALK / STRIDE.
"""
import math, random, sys, os

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SRC = os.path.join(ROOT, 'tools', 'blender', 'build_characters.py')

def load():
    src = open(SRC).read()
    cut = src.index('\ndef main():')
    ns = {'__name__': 'gait_search', '__file__': SRC}
    exec(compile(src[:cut], SRC, 'exec'), ns)
    return ns

# what a person does (docs/human-motion.md, sections 1 and 6): (target, tolerance) per measure
TARGETS = {
    'walk':   {'share': (0.60, 0.04), 'rise': (0.045, 0.008), 'strike': (12, 6), 'stance': (26, 8), 'swing': (60, 10), 'least': (6, 5), 'steps': (120, 6)},
    'run':    {'contact': (0.19, 0.015), 'rise': (0.085, 0.012), 'strike': (25, 7), 'stance': (40, 8), 'least': (15, 8), 'swing': (112, 12), 'steps': (175, 6)},
    'sprint': {'contact': (0.14, 0.012), 'rise': (0.06, 0.012), 'strike': (24, 7), 'stance': (38, 8), 'least': (15, 8), 'swing': (125, 12), 'steps': (220, 8)},
}
# the numbers varied: (key, low, high); hips is two numbers (as a foot lands / leaves, lower at mid-stance)
VARY = {
    'walk':   [('R', 0.6, 0.95), ('reach', 0.3, 0.5), ('hips0', -0.07, 0.0), ('hips1', -0.05, 0.01), ('frames', 27, 32), ('off', 35, 70), ('strike', 6, 22)],
    'run':    [('R', 0.75, 1.1), ('reach', 0.25, 0.45), ('hips0', -0.07, 0.0), ('hips1', 0.0, 0.07), ('lift', 0.25, 0.38), ('off', 55, 90), ('frames', 19, 22)],
    'sprint': [('R', 0.75, 1.1), ('reach', 0.28, 0.48), ('hips0', -0.07, 0.0), ('hips1', 0.0, 0.06), ('lift', 0.32, 0.45), ('off', 55, 90), ('frames', 15, 18)],
}

def measure(ns, gait, spec, N=120):
    fn = ns['walk_gait'] if gait == 'walk' else ns['stride_gait']
    knees, oks, zs = [], [], []
    D = None
    for i in range(N):
        t = i / N
        P, D = fn(t, **spec)
        knee, ok = P['_legs']['l']
        knees.append(knee); oks.append(ok); zs.append(P['pelvis@'][2])
    T = spec['frames'] / ns['FPS']
    down = [i for i in range(N) if i / N < D]
    m = {'share': D, 'contact': D * T, 'rise': max(zs) - min(zs), 'strike': knees[0],
         'stance': max(knees[i] for i in down) if down else 0, 'lift': knees[max(down)] if down else 0,
         'least': min(knees), 'swing': max(knees), 'unreached': sum(1 for i in down if not oks[i]),
         'steps': 120 / T}
    return m

def score(gait, m):
    s = 0.0
    for k, (t, tol) in TARGETS[gait].items():
        s += ((m[k] - t) / tol) ** 2
    s += 40 * m['unreached'] + (25 if m['least'] < 2 else 0)
    return s

def setting(base, gait, v):
    spec = dict(base)
    for k, val in v.items():
        if k == 'hips0': spec['hips'] = (val, spec['hips'][1])
        elif k == 'hips1': spec['hips'] = (spec['hips'][0], val)
        elif k == 'frames': spec['frames'] = int(round(val))
        else: spec[k] = val
    return spec

def fmt(m):
    return (f"share {m['share']:.2f} contact {m['contact']:.3f}s rise {m['rise'] * 100:.1f}cm knee: strike {m['strike']:.0f} stance {m['stance']:.0f} "
            f"lift {m['lift']:.0f} least {m['least']:.0f} swing {m['swing']:.0f}  unreached {m['unreached']}  {m['steps']:.0f} steps/min")

def main():
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    arg = lambda k, d: argv[argv.index(k) + 1] if k in argv else d
    gait, tries, top = arg('--gait', 'run'), int(arg('--tries', '3000')), int(arg('--top', '8'))
    random.seed(int(arg('--seed', '1')))
    ns = load()
    base = ns['WALK'] if gait == 'walk' else ns['STRIDE'][gait]
    m0 = measure(ns, gait, base)
    print(f"{gait} as it is: score {score(gait, m0):.1f}\n  {fmt(m0)}\n  {base}", flush=True)
    if '--show' in argv: return
    found = []
    for _ in range(tries):
        v = {k: random.uniform(lo, hi) for k, lo, hi in VARY[gait]}
        spec = setting(base, gait, v)
        try: m = measure(ns, gait, spec, N=60)
        except Exception: continue
        found.append((score(gait, m), v))
    found.sort(key=lambda x: x[0])
    print(f"best of {len(found)}:")
    for sc, v in found[:top]:
        spec = setting(base, gait, v); m = measure(ns, gait, spec)
        print(f"  score {score(gait, m):.1f}  " + ' '.join(f"{k}={val:.3f}" for k, val in v.items()) + f"\n    {fmt(m)}", flush=True)

main()
