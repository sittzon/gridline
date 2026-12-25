"""Both makes' HC-40s on one sheet: theli.py's (the Vael's) and thelib.py's (the Kessar's), for low.py, bake.py and sheet.py. They
share the cabin, the ramp, the rotors, the masts, the hooks and the door guns' arms. The Kessar's own joints are b_body and b_ramp
(sheet.py --second b_ --as thelib names their meshes); the hub and the blade are the same mesh for both."""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kit, theli, thelib
from hc import LIT, ROUND, CAPS

MAIN, SECOND, CAMO = ('body', 'b_body'), 'b_', 'vael'
DENS = {**theli.DENS}
SETS = [theli.JOINTS, {SECOND + j: p for j, p in theli.JOINTS.items() if j in ('body', 'ramp')}]   # what's seen together, and where (faults.py)
def parts(): theli.parts(); thelib.parts(SECOND)
def build(): parts(); return kit.finish()
def dress(P, give=None): P.LIFT.update(b_body=0.0, b_ramp=theli.LIFT['ramp']); theli.dress(P, give)

if __name__ == '__main__':
    from air import save
    save(build)
