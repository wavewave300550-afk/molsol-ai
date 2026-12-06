"""dev: preview the storm exterior + celestial set"""
import os, sys, math, time
sys.path.insert(0, os.path.dirname(__file__))
import bpy
from mathutils import Vector
import bl, environment as env
OUT = '/tmp/claude-0/s/520520120373/scratchpad/prev/'
which = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else 'storm'
bpy.ops.wm.open_mainfile(filepath=os.path.abspath(os.path.join(os.path.dirname(__file__), '..', 'assets', 'cathedral.blend')))
sc = bpy.context.scene
for k, v in dict(wet=0.6, glassglow=1.5, flash=0.0, flash_x=600, flash_y=900, fog=0.0, rainlum=0.06, corona=1.0, diamond=0.0, bolt0=0.0).items():
    sc[k] = float(v)
D = env._load()
C = bl.coll('Env')
fl = bpy.data.objects['cath_floor']
fl.scale = (38 / 140, 68 / 140, 1); fl.location = (0, -22 + 0, 0)
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
cam.data.clip_end = 30000; cam.data.clip_start = 0.5
sc.render.engine = 'BLENDER_EEVEE'; sc.eevee.taa_render_samples = 2
sc.render.resolution_x = 960; sc.render.resolution_y = 408
sc.view_settings.view_transform = 'AgX'
sc.eevee.shadow_resolution_scale = 0.5
def shot(fname, loc, tgt, lens):
    cam.location = Vector(loc); cam.data.lens = lens; bl.look_at(cam, tgt)
    sc.render.filepath = OUT + fname; t = time.time(); bpy.ops.render.render(write_still=True); print('TIME', fname, time.time() - t, flush=True)
if which == 'storm':
    env.build_terrain(C, D); env.build_ceiling(C, D)
    sc.world = env.storm_world()
    env.build_bolt(C, 0, (900, 1400, 470), (700, 1300, -300), 3, radius=2.0)
    if '--norain' not in sys.argv: env.build_rain(C, 'rain_a', (-60, -260, 0), (60, -140, 60), 30000, seed=1)
    moon = bpy.data.objects.new('moon', bpy.data.lights.new('moon', 'SUN'))
    moon.data.energy = 0.5; moon.data.color = (0.6, 0.7, 1.0); moon.data.angle = math.radians(3)
    moon.rotation_euler = (math.radians(50), 0, math.radians(200)); sc.collection.objects.link(moon)
    shot('e_a1.png', (190, -560, 95), (0, -20, 35), 35)
    shot('e_a2.png', (75, -230, 40), (0, -20, 30), 30)
    sc['flash'] = 1.0; sc['bolt0'] = 1.0; sc.world.node_tree.nodes['flash'].outputs[0].default_value = 1.0
    shot('e_a3.png', (-120, -380, 30), (0, 400, 150), 24)
else:
    for o in list(bpy.data.objects):
        if o.name.startswith('cath'):
            bpy.data.objects.remove(o)
    sc.world = env.celestial_world()
    env.build_cloud_sea(C, D)
    env.build_cloud_towers(C)
    sun = bpy.data.objects.new('ecl', bpy.data.lights.new('ecl', 'SUN'))
    sun.data.energy = 1.2; sun.data.color = (1.0, 0.7, 0.45)
    sun.rotation_euler = Vector(-env.ECLIPSE_DIR).to_track_quat('-Z', 'Y').to_euler(); sc.collection.objects.link(sun)
    shot('e_j1.png', (0, -200, env.SKY_Z + 60), (0, 2000, env.SKY_Z + 380), 28)
    sc['diamond'] = 1.0
    shot('e_j2.png', (60, -100, env.SKY_Z + 120), (0, 3000, env.SKY_Z + 600), 50)
    shot('e_j3.png', (400, -900, env.SKY_Z + 400), (0, 1500, env.SKY_Z), 24)
