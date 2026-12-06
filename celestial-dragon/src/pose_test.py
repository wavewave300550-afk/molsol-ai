import os, sys
sys.path.insert(0, os.path.dirname(__file__))
import bpy
import numpy as np
from mathutils import Quaternion
import preview_dragon as pv
import anim_rig as AR
import dragon_pose as DP

name = sys.argv[sys.argv.index('--pose') + 1]
views = sys.argv[sys.argv.index('--views') + 1].split(',')
res = int(sys.argv[sys.argv.index('--res') + 1]) if '--res' in sys.argv else 640

def do_pose(rig):
    rest = AR.RigRest.from_blender(rig)
    spec = getattr(DP, name + '_spec')()
    P = DP.solve(rest, spec)
    for pb in rig.pose.bones:
        q = P.basis.get(pb.name)
        pb.rotation_quaternion = Quaternion(q) if q is not None else Quaternion()
    rig.pose.bones['root'].location = spec.get('root', (0, 0, 0))

sc, cam = pv.setup(do_pose)
sc.render.resolution_x = res; sc.render.resolution_y = res * 9 // 16
V = {
  'side': ((48, 0, 9), (0, -2, 3), 35),
  'front': ((10, 40, 14), (0, 0, 2), 35),
  'top': ((0.1, -2, 60), (0, -2, 0), 35),
  'rear': ((-20, -36, 16), (0, 0, 3), 35),
  'left': ((-40, 6, 10), (0, 0, 3), 35),
  'headcu': ((-9, 2, 4), (-5, 6, 1), 35),
}
for v in views:
    pv.shoot(sc, cam, name + '_' + v, *V[v])
