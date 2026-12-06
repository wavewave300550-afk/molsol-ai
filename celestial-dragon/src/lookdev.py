"""Look-development renders of the dragon materials (dev tool)."""
import os, sys, math
sys.path.insert(0, os.path.dirname(__file__))
import bpy
from mathutils import Vector, Quaternion
import bl, anim_rig as AR, dragon_pose as DP, materials_dragon as MD

OUT = '/tmp/claude-0/s/520520120373/scratchpad/prev/'
bpy.ops.wm.open_mainfile(filepath=os.path.abspath(os.path.join(os.path.dirname(__file__), '..', 'assets', 'dragon.blend')))
sc = bpy.context.scene
rig = bpy.data.objects['dragon_rig']
rest = AR.RigRest.from_blender(rig)
MD.assign()

def pose(name):
    spec = getattr(DP, name + '_spec')()
    P = DP.solve(rest, spec)
    for pb in rig.pose.bones:
        q = P.basis.get(pb.name)
        pb.rotation_quaternion = Quaternion(q) if q is not None else Quaternion()
    rig.pose.bones['root'].location = spec.get('root', (0, 0, 0))

floor, nb, out = bl.new_material('floor')
p = nb.n('ShaderNodeBsdfPrincipled', inputs={'Base Color': (0.05, 0.05, 0.055, 1), 'Roughness': 0.35})
nb.links.new(p.outputs[0], out.inputs[0])
bpy.ops.mesh.primitive_plane_add(size=300); bpy.context.object.data.materials.append(floor)
sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
sun.data.energy = 2.0; sun.data.color = (0.62, 0.72, 1.0); sun.data.angle = math.radians(3)
sun.rotation_euler = (math.radians(35), math.radians(-25), math.radians(200)); sc.collection.objects.link(sun)
rim = bpy.data.objects.new('rim', bpy.data.lights.new('rim', 'AREA'))
rim.data.energy = 60000; rim.data.size = 12; rim.data.color = (0.75, 0.82, 1.0)
rim.location = (-18, -10, 22); sc.collection.objects.link(rim); bl.look_at(rim, (0, 2, 2))
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
w.node_tree.nodes['Background'].inputs[0].default_value = (0.02, 0.025, 0.04, 1)
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
sc.render.engine = 'BLENDER_EEVEE'; sc.eevee.taa_render_samples = 8
sc.render.resolution_x = 960; sc.render.resolution_y = 540
sc.view_settings.view_transform = 'AgX'; sc.view_settings.look = 'AgX - Punchy'
sc.eevee.use_raytracing = True

def shot(fname, loc, tgt, lens):
    cam.location = Vector(loc); cam.data.lens = lens; bl.look_at(cam, tgt)
    sc.render.filepath = OUT + fname; bpy.ops.render.render(write_still=True)

pose('sleep')
MD.init_props(sc, stone=1.05, crack=0.0)
shot('ld_sleep_stone.png', (-16, 22, 9), (-2, 3, 1.5), 35)
MD.init_props(sc, stone=0.62, crack=0.9, energy=0.7, wave=0.45, eye=1.0, time=3.0)
shot('ld_sleep_crack.png', (-16, 22, 9), (-2, 3, 1.5), 35)
pose('stand_alert')
MD.init_props(sc, stone=-0.05, energy=1.0, wave=1.3, eye=1.0, time=5.0)
shot('ld_awake.png', (-20, 26, 10), (0, 3, 7), 32)
shot('ld_awake_head.png', (-5.5, 15.5, 17.5), (0, 10.2, 16.2), 45)
