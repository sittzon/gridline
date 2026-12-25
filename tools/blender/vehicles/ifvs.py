"""The Vael's infantry fighting vehicle (ifv.py) and flak turret (aa.py) on one sheet, for low.py, bake.py and sheet.py. The
turret rides on the tank's hull or on a pedestal, so its joints stand apart: a_turret, a_gun, a_radar (sheet.py ifv
--second a_ --as flak names its meshes). One sheet a side: about 1.2 MB on a phone for the two."""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kit, ifv, aa
from ifv import *

MAIN, SECOND, CAMO = 'hull', 'a_', ifv.CAMO
DENS = {**getattr(ifv, 'DENS', {}), 'a_gun': 0.95, 'a_radar': 0.8}
SETTLE, CAPS = (0.018, 0.058, 0.14), 0.3
SETS = [ifv.JOINTS, {SECOND + j: p for j, p in aa.JOINTS.items()}]   # what's seen together, and where (faults.py)
def parts(): ifv.parts(); aa.parts(SECOND)
def build(): parts(); return kit.finish()
def dress(P, give=None): P.dress(give)   # (bake.py)

if __name__ == '__main__':
    from air import save
    save(build)
