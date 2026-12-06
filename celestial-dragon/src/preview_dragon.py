"""Clay preview renders of the dragon asset (development tool)."""
import os
import sys
import math
import numpy as np
sys.path.insert(0, os.path.dirname(__file__))
import bpy  # noqa
from mathutils import Vector  # noqa
import bl  # noqa

ASSETS = os.path.join(os.path.dirname(__file__), '..', 'assets')
OUTD = sys.argv[sys.argv.index('--out') + 1] if '--out' in sys.argv else '/tmp/claude-0/s/520520120373/scratchpad/prev'
os.makedirs(OUTD, exist_ok=True)


def setup(pose_fn=None):
    bpy.ops.wm.open_mainfile(filepath=os.path.abspath(os.path.join(ASSETS, 'dragon.blend')))
    sc = bpy.context.scene
    clay, nb, out = bl.new_material('clay')
    p = nb.n('ShaderNodeBsdfPrincipled')
    p.inputs['Base Color'].default_value = (0.42, 0.40, 0.38, 1)
    p.inputs['Roughness'].default_value = 0.55
    nb.links.new(p.outputs[0], out.inputs[0])
    for ob in bpy.data.objects:
        if ob.type == 'MESH':
            ob.data.materials.clear()
            ob.data.materials.append(clay)
    bpy.ops.mesh.primitive_plane_add(size=200)
    bpy.context.object.data.materials.append(clay)
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
    sun.data.energy = 4.0
    sun.rotation_euler = (math.radians(50), math.radians(10), math.radians(140))
    sc.collection.objects.link(sun)
    w = bpy.data.worlds.new('w'); sc.world = w
    w.use_nodes = True
    w.node_tree.nodes['Background'].inputs[0].default_value = (0.35, 0.4, 0.5, 1)
    w.node_tree.nodes['Background'].inputs[1].default_value = 0.6
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    sc.collection.objects.link(cam)
    sc.camera = cam
    sc.render.engine = 'BLENDER_EEVEE'
    sc.eevee.taa_render_samples = 4
    sc.render.resolution_x = 960; sc.render.resolution_y = 540
    sc.view_settings.view_transform = 'AgX'
    if pose_fn:
        pose_fn(bpy.data.objects['dragon_rig'])
    return sc, cam


def shoot(sc, cam, name, loc, target, lens=35):
    cam.location = Vector(loc)
    cam.data.lens = lens
    cam.data.clip_start = 0.05; cam.data.clip_end = 2000
    bl.look_at(cam, target)
    sc.render.filepath = os.path.join(OUTD, name + '.png')
    bpy.ops.render.render(write_still=True)


VIEWS = {
    'side': ((48, 0, 9), (0, -4, 6), 35),
    'front34': ((22, 30, 12), (0, 4, 8), 35),
    'rear34': ((-26, -40, 18), (0, -4, 6), 35),
    'top': ((0.1, -5, 70), (0, -5, 0), 35),
    'head': ((4.5, 19.5, 16.2), (0, 15, 15), 40),
    'head_side': ((7.5, 15.0, 15.4), (0, 15.2, 15.0), 40),
    'eye': ((2.4, 15.6, 15.6), (0.6, 14.9, 15.4), 50),
}

if __name__ == '__main__':
    sc, cam = setup()
    which = [a for a in sys.argv if a in VIEWS] or list(VIEWS)
    for k in which:
        shoot(sc, cam, k, *VIEWS[k])
