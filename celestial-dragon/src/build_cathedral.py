"""Create the cathedral objects + materials in Blender -> assets/cathedral.blend"""
import os
import sys
import pickle
import numpy as np
sys.path.insert(0, os.path.dirname(__file__))
import bpy  # noqa
import bl  # noqa

ASSETS = os.path.join(os.path.dirname(__file__), '..', 'assets')


def VL(nb, name):
    return nb.attr(name, 'VIEW_LAYER').outputs['Fac']


def stone_material(name='stone', tint=(1, 1, 1), use_rest=True):
    m, nb, out = bl.new_material(name)
    if use_rest:
        P = nb.attr('rest').outputs['Vector']
    else:
        P = nb.n('ShaderNodeTexCoord').outputs['Object']
    br = nb.attr('blockrand').outputs['Fac']
    geo = nb.n('ShaderNodeNewGeometry')
    nz = nb.n('ShaderNodeSeparateXYZ', geo.outputs['Normal']).outputs[2]
    # base limestone with per-block tint
    n1 = nb.n('ShaderNodeTexNoise', P, inputs={'Scale': 0.9, 'Detail': 2.0, 'Roughness': 0.6})
    n2 = nb.n('ShaderNodeTexNoise', P, inputs={'Scale': 7.0, 'Detail': 3.0, 'Roughness': 0.65})
    base = nb.ramp(nb.math('ADD', nb.math('MULTIPLY', br, 0.5), nb.math('MULTIPLY', n1.outputs['Fac'], 0.5)),
                   [(0.25, (0.105, 0.098, 0.088)), (0.5, (0.19, 0.178, 0.158)), (0.75, (0.25, 0.235, 0.205))])
    col = nb.mix(nb.math('MULTIPLY', n2.outputs['Fac'], 0.4), base.outputs[0], (0.07, 0.066, 0.06, 1))
    # vertical dirt streaks from rain run-off
    sv = nb.vmath('MULTIPLY', P, (2.2, 2.2, 0.12))
    st = nb.n('ShaderNodeTexNoise', sv, inputs={'Scale': 1.3, 'Detail': 1.5})
    streak = nb.smoothstep(0.5, 0.72, st.outputs['Fac'])
    col = nb.mix(nb.math('MULTIPLY', streak, 0.6), col, (0.03, 0.03, 0.03, 1))
    # moss / lichen on up-facing and low surfaces
    mn = nb.n('ShaderNodeTexNoise', P, inputs={'Scale': 1.8, 'Detail': 2.0})
    up = nb.smoothstep(0.55, 0.9, nz)
    sep = nb.n('ShaderNodeSeparateXYZ', P)
    low = nb.smoothstep(3.0, 0.0, sep.outputs[2])
    mossm = nb.math('MULTIPLY', nb.math('MAXIMUM', up, nb.math('MULTIPLY', low, 0.7)), nb.smoothstep(0.45, 0.62, mn.outputs['Fac']))
    col = nb.mix(nb.math('MULTIPLY', mossm, 0.85), col, (0.035, 0.05, 0.022, 1))
    col = nb.mix(1.0, col, tint + (1,), blend='MULTIPLY')
    # wetness: darker + glossier where rain reaches (scene prop 'wet' 0..1, up-facing more)
    WET = VL(nb, 'wet')
    wetm = nb.math('MULTIPLY', WET, nb.math('ADD', 0.45, nb.math('MULTIPLY', up, 0.55)))
    col = nb.mix(nb.math('MULTIPLY', wetm, 0.5), col, (0.0, 0.0, 0.0, 1))
    rough = nb.math('SUBTRACT', nb.maprange(n2.outputs['Fac'], 0.3, 0.7, 0.78, 0.95), nb.math('MULTIPLY', wetm, 0.5))
    hb = n2.outputs['Fac']
    bump = nb.n('ShaderNodeBump', inputs={'Strength': 0.45, 'Distance': 0.04})
    nb.set_in(bump, 'Height', hb)
    p = nb.n('ShaderNodeBsdfPrincipled')
    nb.set_in(p, 'Base Color', col); nb.set_in(p, 'Roughness', rough); nb.set_in(p, 'Normal', bump.outputs[0])
    nb.links.new(p.outputs[0], out.inputs['Surface'])
    return m


def slate_material():
    m, nb, out = bl.new_material('slate')
    P = nb.attr('rest').outputs['Vector']
    n = nb.n('ShaderNodeTexNoise', P, inputs={'Scale': 3.0, 'Detail': 5.0})
    col = nb.ramp(n.outputs['Fac'], [(0.3, (0.018, 0.02, 0.024)), (0.7, (0.05, 0.055, 0.06))])
    lich = nb.n('ShaderNodeTexNoise', P, inputs={'Scale': 1.2, 'Detail': 3.0})
    col2 = nb.mix(nb.smoothstep(0.6, 0.7, lich.outputs['Fac']), col.outputs[0], (0.07, 0.075, 0.05, 1))
    p = nb.n('ShaderNodeBsdfPrincipled')
    nb.set_in(p, 'Base Color', col2)
    nb.set_in(p, 'Roughness', nb.math('SUBTRACT', 0.55, nb.math('MULTIPLY', VL(nb, 'wet'), 0.35)))
    bump = nb.n('ShaderNodeBump', inputs={'Strength': 0.3, 'Distance': 0.02}); nb.set_in(bump, 'Height', n.outputs['Fac'])
    nb.set_in(p, 'Normal', bump.outputs[0])
    nb.links.new(p.outputs[0], out.inputs['Surface'])
    return m


def timber_material():
    m, nb, out = bl.new_material('timber')
    P = nb.attr('rest').outputs['Vector']
    w = nb.n('ShaderNodeTexWave', nb.vmath('MULTIPLY', P, (1.0, 6.0, 6.0)), wave_type='RINGS',
             inputs={'Scale': 1.5, 'Distortion': 6.0, 'Detail': 4.0})
    col = nb.ramp(w.outputs['Fac'], [(0.2, (0.02, 0.012, 0.007)), (0.8, (0.07, 0.045, 0.025))])
    p = nb.n('ShaderNodeBsdfPrincipled')
    nb.set_in(p, 'Base Color', col.outputs[0]); nb.set_in(p, 'Roughness', 0.8)
    nb.links.new(p.outputs[0], out.inputs['Surface'])
    return m


def glass_material():
    """leaded stained glass, partly broken; backlit glow from scene prop 'glassglow'."""
    m, nb, out = bl.new_material('stained_glass')
    uv = nb.attr('guv').outputs['Vector']
    sep = nb.n('ShaderNodeSeparateXYZ', uv)
    q = nb.vmath('MULTIPLY', uv, (5.0, 8.0, 1.0))
    vor = nb.n('ShaderNodeTexVoronoi', q, feature='F1', inputs={'Randomness': 0.75})
    edge = nb.n('ShaderNodeTexVoronoi', q, feature='DISTANCE_TO_EDGE', inputs={'Randomness': 0.75})
    lead = nb.math('SUBTRACT', 1.0, nb.smoothstep(0.03, 0.075, edge.outputs['Distance']))
    cs = nb.n('ShaderNodeSeparateColor', vor.outputs['Color'])
    # mostly deep blue with ruby and gold accents (chartres palette); figure band in the middle
    pal = nb.ramp(cs.outputs[0], [(0.0, (0.01, 0.035, 0.42)), (0.45, (0.02, 0.07, 0.55)), (0.62, (0.55, 0.03, 0.04)),
                                  (0.8, (0.8, 0.5, 0.08)), (0.9, (0.04, 0.25, 0.1)), (1.0, (0.3, 0.04, 0.35))],
                  interp='CONSTANT')
    GG = VL(nb, 'glassglow')
    est = nb.math('MULTIPLY', nb.math('SUBTRACT', 1.0, lead), nb.math('MULTIPLY', GG, nb.maprange(cs.outputs[1], 0, 1, 0.5, 1.4)))
    # broken panes
    bn = nb.n('ShaderNodeTexNoise', nb.vmath('ADD', nb.vmath('MULTIPLY', uv, (3.0, 3.0, 0.0)), (0.0, 0.0, 0.0)),
              inputs={'Scale': 1.7, 'Detail': 3.0})
    seed = sep.outputs[2]
    alpha = nb.math('GREATER_THAN', nb.math('ADD', bn.outputs['Fac'], nb.math('MULTIPLY', nb.math('SUBTRACT', seed, 0.5), 0.5)), 0.5)
    p = nb.n('ShaderNodeBsdfPrincipled')
    nb.set_in(p, 'Base Color', nb.mix(lead, pal.outputs[0], (0.01, 0.01, 0.01, 1)))
    nb.set_in(p, 'Roughness', 0.25)
    nb.set_in(p, 'Emission Color', pal.outputs[0]); nb.set_in(p, 'Emission Strength', est)
    nb.set_in(p, 'Alpha', alpha)
    nb.links.new(p.outputs[0], out.inputs['Surface'])
    m.surface_render_method = 'DITHERED'
    m.use_backface_culling = False
    return m


def floor_material():
    m, nb, out = bl.new_material('floor')
    P = nb.n('ShaderNodeTexCoord').outputs['Object']
    br = nb.n('ShaderNodeTexBrick', P, inputs={'Scale': 0.38, 'Mortar Size': 0.012, 'Bias': 0.0,
                                                'Brick Width': 1.6, 'Row Height': 1.0},
              offset=0.5, squash=1.0)
    nb.set_in(br, 'Color1', (0.16, 0.15, 0.135, 1)); nb.set_in(br, 'Color2', (0.08, 0.075, 0.068, 1))
    nb.set_in(br, 'Mortar', (0.02, 0.02, 0.02, 1))
    n = nb.n('ShaderNodeTexNoise', P, inputs={'Scale': 0.6, 'Detail': 6.0})
    n2 = nb.n('ShaderNodeTexNoise', P, inputs={'Scale': 4.0, 'Detail': 8.0})
    col = nb.mix(nb.math('MULTIPLY', n2.outputs['Fac'], 0.5), br.outputs['Color'], (0.04, 0.04, 0.035, 1))
    # puddles
    pud = nb.smoothstep(0.52, 0.56, n.outputs['Fac'])
    WET = VL(nb, 'wet')
    pud = nb.math('MULTIPLY', pud, nb.math('ADD', 0.3, nb.math('MULTIPLY', WET, 0.7)))
    col = nb.mix(nb.math('MULTIPLY', pud, 0.7), col, (0.005, 0.005, 0.006, 1))
    rough = nb.mix(pud, nb.mix(br.outputs['Fac'], 0.75, 0.95, dtype='FLOAT'), 0.03, dtype='FLOAT')
    hb = nb.math('ADD', nb.math('MULTIPLY', br.outputs['Fac'], -0.6), nb.math('MULTIPLY', n2.outputs['Fac'], 0.4))
    hb = nb.math('MULTIPLY', hb, nb.math('SUBTRACT', 1.0, pud))
    bump = nb.n('ShaderNodeBump', inputs={'Strength': 0.5, 'Distance': 0.03}); nb.set_in(bump, 'Height', hb)
    p = nb.n('ShaderNodeBsdfPrincipled')
    nb.set_in(p, 'Base Color', col); nb.set_in(p, 'Roughness', rough); nb.set_in(p, 'Normal', bump.outputs[0])
    nb.links.new(p.outputs[0], out.inputs['Surface'])
    return m


def main():
    bl.reset()
    with open(os.path.join(ASSETS, 'cathedral.pkl'), 'rb') as f:
        D = pickle.load(f)
    C = bl.coll('Cathedral')
    mats = dict(stone=stone_material(), detail=stone_material('stone_detail', tint=(1.08, 1.06, 1.03)),
                slate=slate_material(), timber=timber_material(), glass=glass_material(), floor=floor_material())
    table = dict(static='stone', detail='detail', vault='detail', roof='slate', timber='timber', glass='glass', rubble='stone')
    for name, (V, F, A) in D['layers'].items():
        if len(V) == 0:
            continue
        ob = bl.mesh_obj('cath_' + name, V, F, C, smooth=name in ('detail',))
        bl.set_attr(ob.data, 'rest', V)
        for k, v in A.items():
            bl.set_attr(ob.data, k, v)
        ob.data.materials.append(mats[table[name]])
        if name == 'detail':
            ob.data.shade_smooth()
            ob.data.set_sharp_from_angle(angle=np.radians(38))
    # floor: interior + plateau paving
    me = bpy.data.meshes.new('floor')
    me.from_pydata([(-140, -160, 0), (140, -160, 0), (140, 120, 0), (-140, 120, 0)], [], [(0, 1, 2, 3)])
    fl = bpy.data.objects.new('cath_floor', me); C.objects.link(fl)
    me.materials.append(mats['floor'])
    # destructible pieces: one mesh, piece id per vertex
    P = D['pieces']
    Vs, Fs, pid = [], [], []
    n = 0
    for i, p in enumerate(P):
        Vs.append(p['V']); Fs.append(np.asarray(p['F']) + n); pid.append(np.full(len(p['V']), i)); n += len(p['V'])
    V = np.concatenate(Vs); F = np.concatenate(Fs)
    ob = bl.mesh_obj('cath_debris', V, F, C, smooth=False)
    bl.set_attr(ob.data, 'rest', V)
    bl.set_attr(ob.data, 'pid', np.concatenate(pid).astype(np.float32))
    br = np.random.default_rng(3).random(len(P))
    bl.set_attr(ob.data, 'blockrand', br[np.concatenate(pid)])
    for k in ('stone', 'slate', 'timber', 'glass'):
        ob.data.materials.append(mats[k])
    kind_mat = {'roof': 1, 'beam': 2, 'glass': 3}
    fpid = np.concatenate([np.full(len(p['F']), i) for i, p in enumerate(P)])
    mi = np.array([kind_mat.get(P[i]['kind'], 0) for i in range(len(P))])[fpid]
    ob.data.polygons.foreach_set('material_index', mi.astype(np.int32))
    gl = np.concatenate([np.full(len(p['V']), p['kind'] == 'glass') for p in P])
    guv = np.zeros((len(V), 3), np.float32)
    guv[:, 0] = (V[:, 1] % 4.0) / 4.0; guv[:, 1] = (V[:, 2] % 9.0) / 9.0; guv[:, 2] = 0.5
    bl.set_attr(ob.data, 'guv', guv)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(os.path.join(ASSETS, 'cathedral.blend')))
    print('saved cathedral.blend', len(P), 'pieces')


if __name__ == '__main__':
    main()
