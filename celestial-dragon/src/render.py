"""Render frames of assets/film.blend to multilayer EXR (linear RGB + depth).

Per frame the shot table decides which sets are visible, the world, the
volumetric fog, depth of field and render quality.

  python3 render.py --start 0 --end 1440 [--step 1] [--scale 1.0] [--samples 3] [--out ../render/exr]
"""
import os
import sys
import time
import argparse
sys.path.insert(0, os.path.dirname(__file__))
import bpy  # noqa
import shots as SH  # noqa
import choreo  # noqa
from mathutils import Vector  # noqa
from environment import INTERIOR_MOON  # noqa

EXTERIOR_MOON = (0.32, -0.22, 0.92)

ASSETS = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', 'assets'))
SETS = {'cathedral': ['Cathedral'], 'dragon': ['Dragon'], 'storm': ['Storm', 'StormLights'],
        'interior': ['Interior', 'StormLights'], 'sky': ['Sky', 'SkyLights'], 'debris': []}
ALL = ['Cathedral', 'Dragon', 'Storm', 'StormLights', 'Interior', 'Sky', 'SkyLights']


def parse():
    a = argparse.ArgumentParser()
    a.add_argument('--start', type=int, default=0)
    a.add_argument('--end', type=int, default=choreo.NFRAMES)
    a.add_argument('--step', type=int, default=1)
    a.add_argument('--frames', type=str, default='')
    a.add_argument('--scale', type=float, default=1.0)
    a.add_argument('--samples', type=int, default=3)
    a.add_argument('--out', type=str, default=os.path.abspath(os.path.join(os.path.dirname(__file__), '..', 'render', 'exr')))
    a.add_argument('--skip-existing', action='store_true')
    a.add_argument('--claim', action='store_true', help='work queue: several processes can share one frame range')
    a.add_argument('--max-frames', type=int, default=0, help='exit after rendering this many frames (0 = no limit)')
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
    return a.parse_args(argv)


def set_world_volume(w, on):
    nt = w.node_tree
    out = [n for n in nt.nodes if n.type == 'OUTPUT_WORLD'][0]
    vol = [n for n in nt.nodes if n.type == 'PRINCIPLED_VOLUME']
    if not vol:
        return
    linked = out.inputs['Volume'].is_linked
    if on and not linked:
        nt.links.new(vol[0].outputs[0], out.inputs['Volume'])
    if not on and linked:
        for l in list(out.inputs['Volume'].links):
            nt.links.remove(l)


def configure(sc, s, t):
    vis = set()
    for k in s.cfg['sets']:
        vis.update(SETS[k])
    for name in ALL:
        c = bpy.data.collections.get(name)
        if c:
            c.hide_render = name not in vis
    storm_w = bpy.data.worlds['storm_world']; cel_w = bpy.data.worlds['celestial_world']
    w = cel_w if s.cfg['world'] == 'celestial' else storm_w
    sc.world = w
    fog = s.cfg.get('fog', 0.0)
    if w is storm_w:
        set_world_volume(w, False)
        w.node_tree.nodes['fog'].outputs[0].default_value = fog
        w.node_tree.nodes['flash'].outputs[0].default_value = float(sc.get('flash', 0.0))
    else:
        w.node_tree.nodes['corona'].outputs[0].default_value = float(sc.get('corona', 1.0))
        w.node_tree.nodes['diamond'].outputs[0].default_value = float(sc.get('diamond', 0.0))
    rain = s.cfg.get('rain')
    bpy.data.objects['rain_cam'].hide_render = rain != 'cam'
    bpy.data.objects['rain_hole'].hide_render = rain != 'hole'
    for ob in bpy.data.collections['Interior'].objects:
        if ob.name.startswith('beam'):
            ob.hide_render = not s.cfg.get('beams', False)
    # bolts exist only while they strike (an idle bolt would render as a dark silhouette)
    for ob in bpy.data.objects:
        if ob.name.startswith('bolt') and ob.type == 'MESH':
            key = 'bolt' + ''.join(ch for ch in ob.name[4:] if ch.isdigit())
            ob.hide_render = float(sc.get(key, 0.0)) < 0.01
    interior = bool(s.cfg.get('interior'))
    moon = bpy.data.objects['moon']
    mdir = INTERIOR_MOON if interior else EXTERIOR_MOON
    moon.rotation_mode = 'QUATERNION'
    moon.rotation_quaternion = Vector([-c for c in mdir]).normalized().to_track_quat('-Z', 'Y')
    moon.data.use_shadow = interior
    bpy.data.objects['lightning'].data.use_shadow = interior and float(sc.get('flash', 0.0)) > 0.02
    cam = sc.camera
    cam.data.dof.use_dof = s.name.startswith('D_')
    ee = sc.eevee
    ee.volumetric_end = 160.0 if s.cfg.get('interior') else 400.0


def depth_pass(sc, path):
    """second, cheap render: camera-space depth written as emission (EXR R channel)"""
    vl = sc.view_layers[0]
    saved = (sc.world, sc.eevee.taa_render_samples, sc.eevee.use_shadows)
    hidden = []
    for ob in bpy.data.objects:
        if (ob.name.startswith('rain') or ob.name.startswith('bolt') or ob.name.startswith('beam')) and not ob.hide_render:
            ob.hide_render = True; hidden.append(ob)
    vl.material_override = bpy.data.materials['depth_override']
    sc.world = bpy.data.worlds['depth_world']
    sc.eevee.taa_render_samples = 1
    sc.eevee.use_shadows = False
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)
    vl.material_override = None
    sc.world, sc.eevee.taa_render_samples, sc.eevee.use_shadows = saved
    for ob in hidden:
        ob.hide_render = False


def main():
    args = parse()
    bpy.ops.wm.open_mainfile(filepath=os.path.join(ASSETS, 'film.blend'))
    sc = bpy.context.scene
    sc.render.resolution_x = int(round(1920 * args.scale / 2) * 2)
    sc.render.resolution_y = int(round(816 * args.scale / 2) * 2)
    sc.render.resolution_percentage = 100
    sc.eevee.taa_render_samples = args.samples
    sc.render.use_motion_blur = False
    os.makedirs(args.out, exist_ok=True)
    shots = SH.build_shots(None)
    frames = [int(x) for x in args.frames.split(',')] if args.frames else range(args.start, args.end, args.step)
    done = 0
    for f in frames:
        if args.max_frames and done >= args.max_frames:
            break
        path = os.path.join(args.out, 'f%04d.exr' % f)
        if args.skip_existing and os.path.exists(path):
            continue
        if args.claim:
            try:
                fd = os.open(path + '.claim', os.O_CREAT | os.O_EXCL | os.O_WRONLY)
            except FileExistsError:
                continue
            os.write(fd, str(os.getpid()).encode())
            os.close(fd)
        t0 = time.time()
        sc.frame_set(f)
        t = f / choreo.FPS
        s = SH.shot_at(shots, t)
        configure(sc, s, t)
        sc.render.filepath = path
        bpy.ops.render.render(write_still=True)
        depth_pass(sc, os.path.join(args.out, 'z%04d.exr' % f))
        if args.claim:
            os.remove(path + '.claim')
        done += 1
        print('FRAME %d %s %.1fs' % (f, s.name, time.time() - t0), flush=True)


if __name__ == '__main__':
    main()
