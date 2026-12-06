"""Turn the numpy sculpt into a rigged Blender asset: assets/dragon.blend

Run:  python3 build_dragon.py   (after dragon_model.py)
"""
import os
import sys
import pickle
import time
import numpy as np

sys.path.insert(0, os.path.dirname(__file__))
import bpy  # noqa
from mathutils import Vector  # noqa
import bl  # noqa
import dragon_model as dm  # noqa
from scipy.spatial import cKDTree  # noqa

ASSETS = os.path.join(os.path.dirname(__file__), '..', 'assets')


def decimate(ob, ratio):
    m = ob.modifiers.new('dec', 'DECIMATE')
    m.ratio = ratio
    m.use_collapse_triangulate = True
    bl.apply_modifiers(ob)


def main(body_ratio=0.32, head_ratio=0.4):
    t0 = time.time()
    bl.reset()
    raw = np.load(os.path.join(ASSETS, 'dragon_raw.npz'))
    with open(os.path.join(ASSETS, 'dragon_parts.pkl'), 'rb') as f:
        parts = pickle.load(f)
    sk = dm.build_skeleton()
    C = bl.coll('Dragon')

    # ------------------------------------------------------------ SDF meshes
    objs = {}
    for key, ratio in (('b', body_ratio), ('h', head_ratio)):
        V, F, R = raw['V' + key], raw['F' + key], raw['R' + key]
        ob = bl.mesh_obj('dragon_body' if key == 'b' else 'dragon_head', V, F, C)
        decimate(ob, ratio)
        V2 = bl.get_verts(ob)
        tree = cKDTree(V)
        _, nn = tree.query(V2)
        reg = R[nn]
        N2 = bl.get_normals(ob)
        idx, val = dm.skin_weights(sk, V2.astype(np.float64), reg)
        bl.set_weights(ob, sk.names, idx, val)
        along, belly = dm.midline_attrs(V2.astype(np.float64), N2.astype(np.float64), reg)
        bl.set_attr(ob.data, 'rest', V2)
        bl.set_attr(ob.data, 'along', along)
        bl.set_attr(ob.data, 'belly', belly)
        # mouth interior mask (flat clip surfaces inside the gape)
        q = dm.to_hl(V2.astype(np.float64))
        ml = dm.mouth_line(q[:, 1])
        mouth = ((q[:, 1] > 0.55) & (np.abs(q[:, 2] - (ml - 0.009)) < 0.022)).astype(np.float32)
        nl = np.stack([N2 @ dm.HEAD_X, N2 @ dm.HEAD_F, N2 @ dm.HEAD_U], -1)
        mouth *= (np.abs(nl[:, 2]) > 0.8)
        bl.set_attr(ob.data, 'mouth', mouth)
        bl.set_attr(ob.data, 'region', reg.astype(np.float32))
        objs[key] = (ob, V2, idx, val, reg)
        print(ob.name, len(V2), 'verts', time.time() - t0, flush=True)

    # weights lookup for hard parts
    allV = np.vstack([objs['b'][1], objs['h'][1]])
    allI = np.vstack([objs['b'][2], objs['h'][2]])
    allW = np.vstack([objs['b'][3], objs['h'][3]])
    tree = cKDTree(allV)
    head_i, jaw_i = sk.idx('head'), sk.idx('jaw')

    # ------------------------------------------------------------ hard parts
    hV, hF, hA, anchors = parts['hard']
    part = hA['part'].astype(int)
    idx = np.zeros((len(hV), 4), np.int16); val = np.zeros((len(hV), 4), np.float32)
    for p, anc in enumerate(anchors):
        sel = part == p
        q = dm.to_hl(anc[None])[0]
        if q[1] > -1.1 and np.linalg.norm(anc - dm.HEAD_O) < 4.5:
            b = head_i if q[2] > dm.mouth_line(q[1]) - 0.01 else jaw_i
            idx[sel] = [b, 0, 0, 0]; val[sel] = [1, 0, 0, 0]
        else:
            _, j = tree.query(anc)
            idx[sel] = allI[j]; val[sel] = allW[j]
    ob = bl.mesh_obj('dragon_hard', hV, hF, C)
    bl.set_weights(ob, sk.names, idx, val)
    bl.set_attr(ob.data, 'kind', hA['kind'])
    bl.set_attr(ob.data, 'glowpart', hA['glow'])
    bl.set_attr(ob.data, 'rest', hV)
    _, j = tree.query(hV)
    bl.set_attr(ob.data, 'along', np.concatenate([
        dm.midline_attrs(allV[j].astype(np.float64), np.zeros_like(allV[j], dtype=np.float64),
                         np.zeros(len(j), int))[0]]))
    objs['hard'] = ob

    # ------------------------------------------------------------ eyes, lids
    eV, eF, eA = parts['eyes']
    ob = bl.mesh_obj('dragon_eyes', eV, eF, C)
    bl.set_weights(ob, sk.names, np.full((len(eV), 1), head_i), np.ones((len(eV), 1)))
    bl.set_attr(ob.data, 'eyeloc', eA['eyeloc'])
    objs['eyes'] = ob
    lV, lF, lA = parts['lids']
    ob = bl.mesh_obj('dragon_lids', lV, lF, C)
    li = np.array([sk.idx('lid_%s.%s' % ('up' if l > 0 else 'lo', 'L' if s > 0 else 'R'))
                   for l, s in zip(lA['lid'], lA['side'])])
    bl.set_weights(ob, sk.names, li[:, None], np.ones((len(lV), 1)))
    bl.set_attr(ob.data, 'rest', lV)
    objs['lids'] = ob

    # ------------------------------------------------------------ wings
    for k, (wV, wF, wA, wW) in enumerate(parts['wings']):
        ob = bl.mesh_obj('dragon_wing_%s' % ('L' if k == 0 else 'R'), wV, wF, C)
        i4, v4 = dm.dense_to_top(wW)
        bl.set_weights(ob, sk.names, i4, v4)
        bl.set_attr(ob.data, 'memb', wA['memb'])
        bl.set_attr(ob.data, 'muv', wA['muv'])
        bl.set_attr(ob.data, 'rest', wV)
        bl.set_attr(ob.data, 'along', np.full(len(wV), 0.3, np.float32))
        objs['wing%d' % k] = ob

    # ------------------------------------------------------------ armature
    arm_data = bpy.data.armatures.new('dragon_rig')
    rig = bpy.data.objects.new('dragon_rig', arm_data)
    C.objects.link(rig)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode='EDIT')
    eb = arm_data.edit_bones
    for n, h, t, r in zip(sk.names, sk.heads, sk.tails, sk.rolls):
        b = eb.new(n)
        b.head = Vector(h); b.tail = Vector(t)
        b.align_roll(Vector(r))
    for n, p, d in zip(sk.names, sk.parents, sk.deform):
        b = eb[n]
        b.use_deform = d
        if p:
            b.parent = eb[p]
            b.use_connect = False
    bpy.ops.object.mode_set(mode='OBJECT')
    arm_data.display_type = 'STICK'
    for p in rig.pose.bones:
        p.rotation_mode = 'QUATERNION'

    for key, o in objs.items():
        ob = o[0] if isinstance(o, tuple) else o
        ob.parent = rig
        m = ob.modifiers.new('rig', 'ARMATURE')
        m.object = rig
        m.use_deform_preserve_volume = key in ('b', 'h')
    # wings get a solidify for membrane thickness
    for k in (0, 1):
        ob = objs['wing%d' % k]
        s = ob.modifiers.new('thick', 'SOLIDIFY')
        s.thickness = 0.05
        s.offset = 0.0
        s.use_even_offset = True
    bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(os.path.join(ASSETS, 'dragon.blend')))
    print('saved dragon.blend', time.time() - t0)


if __name__ == '__main__':
    main()
