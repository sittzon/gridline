"""Both makes' light vehicles on one sheet: jeep.py's (the Vael's) and jeepb.py's (the Kessar's), for low.py, bake.py and sheet.py.
They share their wheels, steering wheel and cans, and nearly every match has both, so one sheet of 2048 for the two is finer than
one of 1024 for each and is fetched once. The Kessar's own joints are called b_<name> (SECOND: sheet.py --second b_ names its
meshes jpb_<name>, and by that name the game gives them tiger stripe: STRIPED in renderer.js)."""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kit, jeep, jeepb
from jeep import LIT

MAIN, SECOND, CAMO = ('body', 'b_body'), 'b_', 'vael'
DENS = {**jeep.DENS, 'b_gun': jeep.DENS['gun']}; SETTLE = jeep.SETTLE
def parts(): jeep.parts(); jeepb.parts(SECOND)
def build(): parts(); return kit.finish()
def dress(P, give=None): P.LIFT.update(b_body=0.0, b_gun=2.3); jeep.dress(P, give)

if __name__ == '__main__':
    from air import save
    save(build)
