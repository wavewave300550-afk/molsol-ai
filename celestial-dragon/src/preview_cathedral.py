import os, sys, math, time
sys.path.insert(0, os.path.dirname(__file__))
import bpy
from mathutils import Vector
import bl
OUT = '/tmp/claude-0/s/520520120373/scratchpad/prev/'
bpy.ops.wm.open_mainfile(filepath=os.path.abspath(os.path.join(os.path.dirname(__file__), '..', 'assets', 'cathedral.blend')))
sc = bpy.context.scene
sc['wet'] = 0.4; sc['glassglow'] = 2.0
sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
sun.data.energy = 3.0; sun.data.color = (0.8, 0.85, 1.0); sun.data.angle = math.radians(2)
sun.rotation_euler = (math.radians(40), math.radians(15), math.radians(30)); sc.collection.objects.link(sun)
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
w.node_tree.nodes['Background'].inputs[0].default_value = (0.3, 0.36, 0.45, 1)
w.node_tree.nodes['Background'].inputs[1].default_value = 0.8
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
cam.data.clip_end = 3000
sc.render.engine = 'BLENDER_EEVEE'; sc.eevee.taa_render_samples = 4
sc.render.resolution_x = 960; sc.render.resolution_y = 540
sc.view_settings.view_transform = 'AgX'
def shot(fname, loc, tgt, lens):
    cam.location = Vector(loc); cam.data.lens = lens; bl.look_at(cam, tgt)
    sc.render.filepath = OUT + fname; t = time.time(); bpy.ops.render.render(write_still=True); print('TIME', fname, time.time() - t)
shot('c_ext.png', (110, -150, 70), (0, -20, 22), 35)
shot('c_int.png', (2, -62, 5), (0, -10, 16), 24)
shot('c_fly.png', (34, -45, 30), (8, -20, 30), 28)
shot('c_west.png', (25, -140, 15), (0, -66, 40), 35)
