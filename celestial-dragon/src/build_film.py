"""Assemble the whole film into assets/film.blend.

cathedral + dragon + environments + lights + cameras, the baked dragon
performance (every frame solved by choreo.py), scene-property animation that
drives the materials, and the debris point cache (if debris_sim.py has run).

Run:  python3 build_film.py
"""
import os
import sys
import math
import json
import pickle
import numpy as np
sys.path.insert(0, os.path.dirname(__file__))
import bpy  # noqa
from mathutils import Vector, Matrix, Quaternion, Euler  # noqa
import bl  # noqa
import environment as env  # noqa
import materials_dragon as md  # noqa
import choreo  # noqa
import shots as SH  # noqa
import dragon_model as dm  # noqa
from anim_rig import RigRest  # noqa

ASSETS = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', 'assets'))
FPS = choreo.FPS
NF = choreo.NFRAMES
CUTS = [7.0, 11.0, 15.0, 19.5, 24.0, 30.0, 35.0, 38.0, 41.0, 45.0, 52.0, 57.0]


def link_to(ob, C):
    for c in list(ob.users_collection):
        c.objects.unlink(ob)
    C.objects.link(ob)


def key_frames_with_cuts(fn, cuts=CUTS):
    """returns (frames, values) sampling fn(t, branch) at integer frames plus
    paired sub-frame keys around each cut, so motion blur never smears across a cut."""
    frames, vals = [], []
    cut_frames = [round(c * FPS) for c in cuts]
    for f in range(0, NF + 2):
        if f in cut_frames:
            ta = (f - 0.5) / FPS; tb = (f - 0.45) / FPS
            frames.append(f - 0.5); vals.append(fn(ta, (f - 1) / FPS))
            frames.append(f - 0.45); vals.append(fn(tb, f / FPS))
        t = f / FPS
        frames.append(f); vals.append(fn(t, t))
    return np.array(frames, np.float32), np.array(vals, np.float64)


def keyframe_vec(id_data, path, frames, vals, interp='LINEAR'):
    vals = np.atleast_2d(vals.T).T if vals.ndim == 1 else vals
    for i in range(vals.shape[1]):
        bl.keyframe_series(id_data, path, i, frames, vals[:, i].astype(np.float32), interp)


def main():
    bpy.ops.wm.open_mainfile(filepath=os.path.join(ASSETS, 'cathedral.blend'))
    sc = bpy.context.scene
    sc.render.fps = FPS
    sc.frame_start = 0; sc.frame_end = NF - 1
    root = sc.collection
    Ccath = bpy.data.collections['Cathedral']
    fl = bpy.data.objects['cath_floor']
    fl.scale = (40 / 140, 70 / 140, 1); fl.location = (0, -22, 0)

    # ------------------------------------------------------------ dragon
    with bpy.data.libraries.load(os.path.join(ASSETS, 'dragon.blend'), link=False) as (src, dst):
        dst.objects = [n for n in src.objects if n.startswith('dragon')]
    Cdr = bl.coll('Dragon')
    for ob in dst.objects:
        Cdr.objects.link(ob)
    rig = bpy.data.objects['dragon_rig']
    for ob in dst.objects:
        for m in ob.modifiers:
            if m.type == 'ARMATURE':
                m.object = rig
    md.assign()
    for ob in Cdr.objects:
        if ob.type == 'MESH':
            ob.visible_shadow = ob.name in ('dragon_body', 'dragon_head', 'dragon_wing_L', 'dragon_wing_R', 'dragon_hard')

    # ------------------------------------------------------------ environments
    D = env._load()
    Cst = bl.coll('Storm')
    env.build_terrain(Cst, D)
    env.build_ceiling(Cst, D)
    for ts, k, top, gnd, s in SH.STRIKES:
        b = env.build_bolt(Cst, k, top, gnd, 100 + k, radius=1.6 if k != 2 else 2.4)
    # camera rain: streaks close to the lens fade out sooner and a lightning flash lifts them less, so a
    # flash lights the scene instead of turning the rain into a white curtain
    rain_cam = env.build_rain(Cst, 'rain_cam', (-20, -20, -12), (20, 20, 16), 16000, seed=1, speed=12.0,
                              material=env.rain_material('rain_near', flash_gain=0.9, fade=(3.0, 8.0)))
    Cint = bl.coll('Interior')
    rain_hole = env.build_rain(Cint, 'rain_hole', (-6.5, -31, 0), (6.5, -9, 46), 9000, seed=2, speed=12.0)
    env.build_beams(Cint)
    Csky = bl.coll('Sky')
    env.build_cloud_sea(Csky, D)
    env.build_cloud_towers(Csky)
    storm_w = env.storm_world(); cel_w = env.celestial_world()
    storm_w.use_fake_user = True; cel_w.use_fake_user = True
    # depth pass helpers (render.py renders a second, flat pass with this override)
    dm_, nb_, out_ = bl.new_material('depth_override')
    cd = nb_.n('ShaderNodeCameraData')
    em = nb_.n('ShaderNodeEmission', inputs={'Strength': 1.0})
    comb = nb_.n('ShaderNodeCombineColor', cd.outputs['View Z Depth'], cd.outputs['View Z Depth'], cd.outputs['View Z Depth'])
    nb_.links.new(comb.outputs[0], em.inputs['Color'])
    nb_.links.new(em.outputs[0], out_.inputs['Surface'])
    dm_.use_fake_user = True
    dw = bpy.data.worlds.new('depth_world'); dw.use_nodes = True
    dw.node_tree.nodes['Background'].inputs[0].default_value = (60000.0, 60000.0, 60000.0, 1)
    dw.node_tree.nodes['Background'].inputs[1].default_value = 1.0
    dw.use_fake_user = True
    for ob in list(Csky.objects) + [bpy.data.objects['terrain']]:
        ob.visible_shadow = False
    sc.world = storm_w

    # ------------------------------------------------------------ choreography
    rest = RigRest.from_blender(rig)
    print('baking performance ...', flush=True)
    frames = choreo.bake(rest)
    with open(os.path.join(ASSETS, 'performance.pkl'), 'wb') as f:
        pickle.dump(frames, f)
    perf = choreo.Performance(rest)
    for pb in rig.pose.bones:
        pb.rotation_mode = 'QUATERNION'
    cut_frames = [round(c * FPS) for c in (41.0, 45.0)]
    fr = np.arange(len(frames), dtype=np.float32)
    extra = []
    for cf in cut_frames:
        extra += [(cf - 0.5, cf - 1), (cf - 0.45, cf)]
    allf = np.concatenate([fr, np.array([e[0] for e in extra], np.float32)])
    src_idx = np.concatenate([np.arange(len(frames)), np.array([e[1] for e in extra])])
    order = np.argsort(allf)
    allf = allf[order]; src_idx = src_idx[order]
    for pb in rig.pose.bones:
        Q = np.array([frames[i]['basis'].get(pb.name, np.array([1.0, 0, 0, 0])) for i in src_idx])
        # keep quaternion signs continuous
        for i in range(1, len(Q)):
            if np.dot(Q[i], Q[i - 1]) < 0:
                Q[i] = -Q[i]
        for c in range(4):
            bl.keyframe_series(rig, 'pose.bones["%s"].rotation_quaternion' % pb.name, c, allf, Q[:, c].astype(np.float32))
    R = np.array([frames[i]['root'] for i in src_idx])
    for c in range(3):
        bl.keyframe_series(rig, 'pose.bones["root"].location', c, allf, R[:, c].astype(np.float32))
    fk, vals = key_frames_with_cuts(lambda t, br: np.concatenate(choreo.rig_transform(t, br)), cuts=(41.0, 45.0))
    keyframe_vec(rig, 'location', fk, vals[:, 0:3])
    rig.rotation_mode = 'XYZ'
    keyframe_vec(rig, 'rotation_euler', fk, vals[:, 3:6])

    # ------------------------------------------------------------ cameras
    eye_rest = dm.hl(np.array(dm.EYE_C)) + dm.HS * 0.0
    eye_rest = np.asarray(eye_rest, float)
    hr = rest.head['head']; Rr = rest.R['head']

    def eye_fn(t):
        i = int(np.clip(round(t * FPS), 0, len(frames) - 1))
        Hp, Rp = frames[i]['head']
        loc, eul = frames[i]['loc'], frames[i]['eul']
        Rw = choreo.euler_to_mat(eul)
        return loc + Rw @ (Hp + Rp @ Rr.T @ (eye_rest - hr))
    ref = SH.Ref(frames, eye_fn)
    shots = SH.build_shots(ref)
    cam = bpy.data.objects.new('film_cam', bpy.data.cameras.new('film_cam'))
    root.objects.link(cam)
    sc.camera = cam
    cam.data.sensor_width = 36.0
    cam.data.clip_start = 0.1; cam.data.clip_end = 40000
    cam.rotation_mode = 'QUATERNION'

    def cam_eval(t, branch):
        s = SH.shot_at(shots, branch)
        loc, tgt, lens, roll, dof = s.cam(t)
        d = Vector(tgt) - Vector(loc)
        q = d.to_track_quat('-Z', 'Y') @ Quaternion((0, 0, 1), roll)
        fd = (np.linalg.norm(np.asarray(dof[0]) - loc) if dof else 10.0)
        fs = dof[1] if dof else 64.0
        return np.concatenate([loc, [q.w, q.x, q.y, q.z], [lens, fd, fs]])
    fk, vals = key_frames_with_cuts(cam_eval)
    for i in range(1, len(vals)):
        if np.dot(vals[i, 3:7], vals[i - 1, 3:7]) < 0:
            vals[i, 3:7] *= -1
    keyframe_vec(cam, 'location', fk, vals[:, 0:3])
    keyframe_vec(cam, 'rotation_quaternion', fk, vals[:, 3:7])
    bl.keyframe_series(cam.data, 'lens', 0, fk, vals[:, 7].astype(np.float32))
    cam.data.dof.use_dof = True
    bl.keyframe_series(cam.data, 'dof.focus_distance', 0, fk, vals[:, 8].astype(np.float32))
    bl.keyframe_series(cam.data, 'dof.aperture_fstop', 0, fk, vals[:, 9].astype(np.float32))
    # camera rain follows the camera position (world-aligned box)
    keyframe_vec(rain_cam, 'location', fk, vals[:, 0:3])

    # ------------------------------------------------------------ lights
    Cl_st = bl.coll('StormLights')
    Cl_sky = bl.coll('SkyLights')

    def sun(name, C, direction, color, energy, angle=2.0):
        L = bpy.data.lights.new(name, 'SUN')
        L.color = color; L.energy = energy; L.angle = math.radians(angle)
        ob = bpy.data.objects.new(name, L); C.objects.link(ob)
        ob.rotation_mode = 'QUATERNION'
        ob.rotation_quaternion = Vector(-np.asarray(direction, float)).to_track_quat('-Z', 'Y')
        return ob
    moon = sun('moon', Cl_st, (0.32, -0.22, 0.92), (0.55, 0.66, 1.0), 1.0, 1.5)
    moon.data.shadow_maximum_resolution = 0.02
    flash = sun('lightning', Cl_st, (-0.25, 0.55, 0.8), (0.78, 0.83, 1.0), 0.0, 3.0)
    flash.data.shadow_maximum_resolution = 0.05
    ecl = sun('eclipse_sun', Cl_sky, env.ECLIPSE_DIR, (1.0, 0.6, 0.33), 1.6, 3.0)
    sky_fill = sun('sky_fill', Cl_sky, (-0.3, -0.6, 0.75), (0.45, 0.5, 0.85), 0.25, 10.0)
    sky_fill.data.use_shadow = False

    def bone_light(name, bone, offset, color, radius):
        L = bpy.data.lights.new(name, 'POINT')
        L.color = color; L.shadow_soft_size = radius; L.use_shadow = False; L.energy = 0.0
        ob = bpy.data.objects.new(name, L); Cdr.objects.link(ob)
        ob.parent = rig; ob.parent_type = 'BONE'; ob.parent_bone = bone
        ob.location = offset
        return ob
    glow_chest = bone_light('glow_chest', 'chest', (0, -1.0, 3.5), (1.0, 0.66, 0.34), 3.0)
    glow_hips = bone_light('glow_hips', 'spine1', (0, 0.0, 3.0), (1.0, 0.66, 0.34), 3.0)
    glow_head = bone_light('glow_head', 'head', (0, 1.2, 1.4), (1.0, 0.7, 0.36), 1.0)
    mouth = bone_light('mouth_light', 'jaw', (0, 1.6, 0.4), (1.0, 0.55, 0.25), 0.6)

    # ------------------------------------------------------------ scene properties (material drivers)
    md.init_props(sc)
    props = dict(time=lambda t: t)

    def stone(t):
        return 1.05 - 1.1 * choreo.smooth((t - 20.0) / 4.2)

    def crack(t):
        v = 0.0
        v += 0.35 * choreo.smooth((t - 15.9) / 0.15) + 0.35 * choreo.smooth((t - 16.75) / 0.15)
        v += 0.3 * choreo.smooth((t - 19.6) / 0.3)
        for tb in (13.0, 14.2, 15.4):
            v += 0.25 * math.exp(-((t - tb) / 0.12) ** 2)
        return min(v, 1.0) * (1 - choreo.smooth((t - 24.0) / 1.5))

    def energy(t):
        v = 0.0
        for tb in (13.0, 14.2, 15.4):
            v += 0.12 * math.exp(-((t - tb) / 0.15) ** 2)
        v += 1.0 * choreo.smooth((t - 19.7) / 0.5) - 0.45 * choreo.smooth((t - 35.0) / 2.0)
        v += 0.9 * math.exp(-((t - 19.95) / 0.35) ** 2)
        for tb in (26.0, 28.0):
            v += 0.7 * math.exp(-((t - tb) / 0.3) ** 2)
        v += 0.6 * choreo.smooth((t - 32.8) / 0.4) * (1 - choreo.smooth((t - 35.2) / 0.8))
        v += 0.5 * math.exp(-((t - 39.25) / 0.3) ** 2)
        v -= 0.1 * choreo.smooth((t - 45.0) / 2.0)
        return v

    def wave(t):
        return -0.1 + 1.25 * choreo.smooth((t - 19.8) / 2.6) if t < 30 else 1.15 + 0.0 * t

    def eye(t):
        v = choreo.smooth((t - 17.45) / 0.25)
        v *= 0.85 + 0.15 * math.sin(t * 23.0) * (1 - choreo.smooth((t - 18.2) / 0.5))
        v += 0.5 * choreo.smooth((t - 32.8) / 0.3) * (1 - choreo.smooth((t - 35.3) / 0.5))
        return v

    def mouthglow(t):
        return choreo.smooth((t - 32.9) / 0.35) * (1 - choreo.smooth((t - 35.1) / 0.4)) + \
            0.4 * math.exp(-((t - 22.7) / 0.5) ** 2)
    props.update(stone=stone, crack=crack, energy=energy, wave=wave, eye=eye, mouthglow=mouthglow)

    def flashv(t):
        return SH.flash_curve(t)[0]

    def wet(t):
        s = SH.shot_at(shots, t)
        return 0.45 if s.cfg.get('interior') else 0.75
    props.update(flash=flashv, wet=wet, glassglow=lambda t: 0.35 + 6.0 * flashv(t),
                 rainlum=lambda t: 0.05 if not SH.shot_at(shots, t).cfg.get('interior') else 0.08,
                 beam=lambda t: 0.05 + 0.03 * math.sin(t * 0.7),
                 corona=lambda t: 1.0 + 0.35 * choreo.smooth((t - 55.2) / 0.4),
                 diamond=lambda t: choreo.smooth((t - 55.15) / 0.4) * (1 - 0.35 * choreo.smooth((t - 56.0) / 1.5)))
    for k in range(len(SH.STRIKES)):
        props['bolt%d' % k] = (lambda kk: (lambda t: SH.flash_curve(t)[1].get(kk, 0.0)))(k)

    def flash_xy(t, i):
        best, bx = 0.0, (0.0, 0.0)
        for ts, k, top, gnd, s in SH.STRIKES:
            if abs(t - ts) < 1.0:
                bx = (top[0], top[1])
        return bx[i]
    props['flash_x'] = lambda t: flash_xy(t, 0)
    props['flash_y'] = lambda t: flash_xy(t, 1)
    ff = np.arange(0, NF + 2, dtype=np.float32)
    tt = ff / FPS
    pv = {}
    for name, fn in props.items():
        v = np.array([fn(t) for t in tt], np.float32)
        pv[name] = v
        sc[name] = float(v[0])
        bl.keyframe_series(sc, '["%s"]' % name, 0, ff, v)
    # light energies
    E = pv['energy']; EY = pv['eye']; MG = pv['mouthglow']; FL = pv['flash']
    interior = np.array([1.0 if SH.shot_at(shots, t).cfg.get('interior') else 0.0 for t in tt], np.float32)
    bl.keyframe_series(moon.data, 'energy', 0, ff, (0.55 + 1.25 * interior).astype(np.float32))
    bl.keyframe_series(flash.data, 'energy', 0, ff, (FL * (14.0 + 10.0 * interior)).astype(np.float32))
    bl.keyframe_series(glow_chest.data, 'energy', 0, ff, (E * 15000.0).astype(np.float32))
    bl.keyframe_series(glow_hips.data, 'energy', 0, ff, (E * 10000.0).astype(np.float32))
    bl.keyframe_series(glow_head.data, 'energy', 0, ff, (EY * 2500.0 + E * 1200.0).astype(np.float32))
    bl.keyframe_series(mouth.data, 'energy', 0, ff, (MG * 25000.0).astype(np.float32))

    # ------------------------------------------------------------ debris point cache (optional)
    pc2 = os.path.join(ASSETS, 'debris.pc2')
    deb = bpy.data.objects['cath_debris']
    if os.path.exists(pc2):
        meta = json.load(open(os.path.join(ASSETS, 'debris_meta.json')))
        m = deb.modifiers.new('cache', 'MESH_CACHE')
        m.cache_format = 'PC2'; m.filepath = pc2
        m.frame_start = meta['frame_start']; m.frame_scale = 1.0
        m.time_mode = 'FRAME'; m.play_mode = 'SCENE'
        m.forward_axis = 'POS_Y'; m.up_axis = 'POS_Z'
        print('debris cache attached', meta)
    crust_npz = os.path.join(ASSETS, 'crust.npz')
    if os.path.exists(crust_npz):
        Cr = np.load(crust_npz)
        ob = bl.mesh_obj('dragon_crust', Cr['V0'], Cr['F'], Cdr, smooth=False)
        bl.set_attr(ob.data, 'rest', Cr['rest'])
        bl.set_attr(ob.data, 'blockrand', Cr['rand'])
        ob.data.materials.append(bpy.data.materials['stone'])
        m = ob.modifiers.new('cache', 'MESH_CACHE')
        m.cache_format = 'PC2'; m.filepath = os.path.join(ASSETS, 'crust.pc2')
        m.frame_start = int(Cr['frame_start']); m.time_mode = 'FRAME'; m.play_mode = 'SCENE'
        m.forward_axis = 'POS_Y'; m.up_axis = 'POS_Z'

    # ------------------------------------------------------------ render defaults
    ee = sc.eevee
    sc.render.engine = 'BLENDER_EEVEE'
    sc.render.resolution_x = 1920; sc.render.resolution_y = 816
    ee.taa_render_samples = 3
    sc.render.use_motion_blur = False   # deformation blur crashes on this GL; camera blur is done in post
    sc.render.motion_blur_shutter = 0.5
    ee.shadow_resolution_scale = 0.5
    ee.shadow_step_count = 3
    ee.use_fast_gi = True
    ee.fast_gi_resolution = '4'
    ee.volumetric_tile_size = '8'
    ee.volumetric_samples = 48
    ee.volumetric_end = 160.0
    ee.use_volumetric_shadows = True
    sc.view_settings.view_transform = 'Standard'
    sc.view_settings.look = 'None'
    sc.render.film_transparent = False
    sc.view_layers[0].use_pass_z = True
    im = sc.render.image_settings
    im.media_type = 'MULTI_LAYER_IMAGE'
    im.file_format = 'OPEN_EXR_MULTILAYER'
    im.color_depth = '16'
    im.exr_codec = 'ZIP'
    im.color_mode = 'RGB'
    for ob in (rain_cam, rain_hole):
        ob.visible_shadow = False
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ASSETS, 'film.blend'))
    print('saved film.blend')


if __name__ == '__main__':
    main()
