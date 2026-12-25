"""The strike round's two own weapons on one sheet: bomber.py's HB-4 and hflak.py's heavy flak, for low.py, bake.py and sheet.py. The
flak's joints are h_... (sheet.py --second h_ --as hf names their meshes). Both sides fly and man the same ones: the game paints them."""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kit, bomber, hflak
from kit import at

LIT = {'mark': 'mark'}
MAIN, SECOND, CAMO, FLOOR = ('h_base',), 'h_', 'vael', -2.6   # (the bomber stands on nothing: its belly is seen from the ground)
SETTLE, ROUND, CAPS = (0.03, 0.06, 0.2), 1.0, 0.05
DENS = {**bomber.DENS, 'race': 0.6, **{'h_' + k: v * 1.9 for k, v in dict(base=0.8, turret=1.0, gun=1.0, barrel=0.9, post=0.5, scope=0.8).items()}}
SETS = [bomber.JOINTS, {'h_' + j: p if j != 'gun' and j != 'barrel' else tuple(a + b for a, b in zip(hflak.TURRET, hflak.GUN)) for j, p in hflak.JOINTS.items()}]   # what's seen together, and where (faults.py)
def parts():
    r = kit.ROUND; bomber.parts(); kit.ROUND = hflak.ROUND; hflak.parts('h_'); kit.ROUND = r
def build(): parts(); return kit.finish()
def dress(P, give=None):
    import bpy
    hflak.paints(P); bomber.paints(P)
    for o in bpy.context.scene.objects:
        if 'joint' in o: o['pale'] = 1.0 if o['joint'] == 'body' else 0.0
    P.dress(give)
VIEWS = {**bomber.VIEWS, **{'h' + k: (tuple(a + b for a, b in zip(e, (30, -2.6, 0))), tuple(a + b for a, b in zip(t, (30, -2.6, 0))), l) for k, (e, t, l) in hflak.VIEWS.items()}}
def assemble(by, B, aim=(0.5, 0.35)): bomber.assemble(by, B, aim); hflak.assemble(by, B, (0.3, 0.55), 'h_', at((30, -2.6, 0)))

if __name__ == '__main__':
    from air import save
    save(build)
