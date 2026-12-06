"""Procedural dragon materials (Eevee).

All animated looks are driven by scene custom properties read with View
Layer attribute nodes:
  time   seconds (for flicker / flow)
  stone  petrification coverage 1.05 (all stone) -> -0.05 (none); head sheds first
  crack  glow inside the stone cracks
  energy celestial energy in the scale crevices
  wave   position (0 head .. 1 tail) of the travelling energy front
  eye    eye glow, mouthglow throat glow
"""
import bpy
import bl

GOLD = (1.0, 0.64, 0.27, 1)
WHITEGOLD = (1.0, 0.86, 0.62, 1)


def VL(nb, name):
    return nb.attr(name, 'VIEW_LAYER').outputs['Fac']


def stone_layer(nb, rest, along, order_bias=None):
    """returns (mask, stone_color, stone_height, stone_crack_lines, boundary)"""
    STONE = VL(nb, 'stone')
    n1 = nb.n('ShaderNodeTexNoise', rest, inputs={'Scale': 0.42, 'Detail': 4.0, 'Roughness': 0.55})
    inv_along = nb.math('SUBTRACT', 1.0, along)
    order = nb.math('ADD', nb.math('MULTIPLY', n1.outputs['Fac'], 0.6), nb.math('MULTIPLY', inv_along, 0.42))
    lo = nb.math('SUBTRACT', STONE, 0.018)
    hi = nb.math('ADD', STONE, 0.018)
    mr = nb.n('ShaderNodeMapRange', interpolation_type='SMOOTHSTEP')
    nb.set_in(mr, 0, order); nb.set_in(mr, 1, lo); nb.set_in(mr, 2, hi); nb.set_in(mr, 3, 1.0); nb.set_in(mr, 4, 0.0)
    mask = mr.outputs[0]
    # boundary glow band (the edge where stone is about to fall)
    d = nb.math('ABSOLUTE', nb.math('SUBTRACT', order, STONE))
    boundary = nb.math('SUBTRACT', 1.0, nb.smoothstep(0.0, 0.05, d))
    # stone surface
    n2 = nb.n('ShaderNodeTexNoise', rest, inputs={'Scale': 1.6, 'Detail': 8.0, 'Roughness': 0.62})
    n3 = nb.n('ShaderNodeTexNoise', rest, inputs={'Scale': 6.0, 'Detail': 6.0, 'Roughness': 0.6})
    cr = nb.n('ShaderNodeTexVoronoi', rest, feature='DISTANCE_TO_EDGE', inputs={'Scale': 1.15, 'Randomness': 1.0})
    cr2 = nb.n('ShaderNodeTexVoronoi', rest, feature='DISTANCE_TO_EDGE', inputs={'Scale': 3.1, 'Randomness': 1.0})
    lines = nb.math('MAXIMUM', nb.math('SUBTRACT', 1.0, nb.smoothstep(0.0, 0.022, cr.outputs['Distance'])),
                    nb.math('MULTIPLY', nb.math('SUBTRACT', 1.0, nb.smoothstep(0.0, 0.012, cr2.outputs['Distance'])), 0.6))
    col_ramp = nb.ramp(n2.outputs['Fac'], [(0.3, (0.05, 0.048, 0.046)), (0.5, (0.13, 0.124, 0.115)),
                                           (0.7, (0.21, 0.2, 0.185))])
    lich = nb.n('ShaderNodeTexNoise', rest, inputs={'Scale': 2.4, 'Detail': 3.0})
    lichm = nb.smoothstep(0.58, 0.68, lich.outputs['Fac'])
    grime = nb.n('ShaderNodeTexNoise', rest, inputs={'Scale': 0.7, 'Detail': 5.0})
    scol = nb.mix(nb.math('MULTIPLY', nb.smoothstep(0.45, 0.7, grime.outputs['Fac']), 0.75), col_ramp.outputs[0], (0.025, 0.024, 0.022, 1))
    scol = nb.mix(nb.math('MULTIPLY', lichm, 0.7), scol, (0.06, 0.075, 0.035, 1))
    scol = nb.mix(nb.math('MULTIPLY', lines, 0.85), scol, (0.03, 0.028, 0.026, 1))
    sh = nb.math('ADD', nb.math('MULTIPLY', n3.outputs['Fac'], 0.5), nb.math('MULTIPLY', lines, -0.9))
    sh = nb.math('ADD', sh, nb.math('MULTIPLY', n2.outputs['Fac'], 0.6))
    # glowing seams: only the core of the big fractures, broken up so the light pools unevenly
    gl = nb.math('SUBTRACT', 1.0, nb.smoothstep(0.0, 0.009, cr.outputs['Distance']))
    gl2 = nb.math('MULTIPLY', nb.math('SUBTRACT', 1.0, nb.smoothstep(0.0, 0.005, cr2.outputs['Distance'])), 0.45)
    var = nb.n('ShaderNodeTexNoise', rest, inputs={'Scale': 0.9, 'Detail': 2.0})
    varm = nb.smoothstep(0.42, 0.62, var.outputs['Fac'])
    glow = nb.math('MULTIPLY', nb.math('MAXIMUM', gl, gl2), nb.math('ADD', 0.12, nb.math('MULTIPLY', varm, 0.88)))
    return mask, scol, sh, glow, boundary


def skin_core(nb, rest, along, belly, kind='body'):
    """returns dict of skin channels: color, rough, height, crevice"""
    dens = nb.maprange(along, 0.0, 0.11, 9.5, 3.1)
    p = nb.vmath('SCALE', rest, None) if False else None
    sc_node = nb.n('ShaderNodeVectorMath', operation='SCALE')
    nb.set_in(sc_node, 0, rest); nb.set_in(sc_node, 'Scale', dens)
    p = sc_node.outputs[0]
    # slight warp so scales flow
    warp = nb.n('ShaderNodeTexNoise', rest, inputs={'Scale': 0.8, 'Detail': 2.0})
    pw = nb.vmath('ADD', p, nb.vmath('SCALE', warp.outputs['Color'], None) if False else warp.outputs['Color'])
    vor = nb.n('ShaderNodeTexVoronoi', pw, feature='F1', inputs={'Scale': 1.0, 'Randomness': 0.8})
    edge = nb.n('ShaderNodeTexVoronoi', pw, feature='DISTANCE_TO_EDGE', inputs={'Scale': 1.0, 'Randomness': 0.8})
    dome = nb.math('SUBTRACT', 1.0, nb.smoothstep(0.0, 0.72, vor.outputs['Distance']))
    crev = nb.math('SUBTRACT', 1.0, nb.smoothstep(0.0, 0.05, edge.outputs['Distance']))
    eline = nb.math('SUBTRACT', 1.0, nb.smoothstep(0.004, 0.022, edge.outputs['Distance']))
    # belly plates
    bands = nb.math('FRACT', nb.math('MULTIPLY', along, 92.0))
    plate = nb.math('MULTIPLY', nb.smoothstep(0.0, 0.08, bands), nb.smoothstep(1.0, 0.9, bands))
    plate_crev = nb.math('SUBTRACT', 1.0, plate)
    height = nb.mix(belly, nb.math('SUBTRACT', dome, nb.math('MULTIPLY', crev, 0.7)),
                    nb.math('MULTIPLY', plate, 0.9), dtype='FLOAT')
    crevice = nb.mix(belly, crev, plate_crev, dtype='FLOAT')
    micro = nb.n('ShaderNodeTexNoise', rest, inputs={'Scale': 22.0, 'Detail': 3.0})
    height = nb.math('ADD', height, nb.math('MULTIPLY', micro.outputs['Fac'], 0.25))
    # colour: deep obsidian with per-scale variation (indigo / teal), bronze belly
    vc = vor.outputs['Color']
    sep = nb.n('ShaderNodeSeparateColor', vc)
    hue = nb.ramp(sep.outputs[0], [(0.0, (0.018, 0.016, 0.03)), (0.5, (0.012, 0.02, 0.026)),
                                   (1.0, (0.03, 0.022, 0.035))])
    val = nb.maprange(sep.outputs[1], 0, 1, 0.65, 1.35)
    scol = nb.mix(1.0, hue.outputs[0], val, blend='MULTIPLY')
    bcol = nb.ramp(bands, [(0.0, (0.05, 0.03, 0.016)), (0.5, (0.15, 0.095, 0.045)), (1.0, (0.07, 0.045, 0.022))])
    col = nb.mix(belly, scol, bcol.outputs[0])
    col = nb.mix(nb.math('MULTIPLY', crevice, 0.75), col, (0.004, 0.004, 0.006, 1))
    rough = nb.mix(crevice, 0.3, 0.7, dtype='FLOAT')
    eline = nb.mix(belly, eline, nb.math('MULTIPLY', nb.math('SUBTRACT', 1.0, nb.smoothstep(0.0, 0.03, bands)), 1.0), dtype='FLOAT')
    return dict(color=col, rough=rough, height=height, crevice=crevice, eline=eline, scale_rand=sep.outputs[2])


def energy_emission(nb, rest, along, crevice):
    T = VL(nb, 'time'); E = VL(nb, 'energy'); WAVE = VL(nb, 'wave')
    rel = nb.math('SUBTRACT', along, WAVE)
    front = nb.math('SUBTRACT', 1.0, nb.smoothstep(0.0, 0.07, nb.math('ABSOLUTE', rel)))
    behind = nb.smoothstep(0.03, -0.04, rel)
    pulse = nb.math('SINE', nb.math('SUBTRACT', nb.math('MULTIPLY', along, 55.0), nb.math('MULTIPLY', T, 7.0)))
    pulse = nb.math('POWER', nb.math('ADD', nb.math('MULTIPLY', pulse, 0.5), 0.5), 3.0)
    flick = nb.n('ShaderNodeTexNoise', nb.vmath('ADD', rest, nb.n('ShaderNodeCombineXYZ', inputs={'Z': T}).outputs[0]),
                 inputs={'Scale': 0.9, 'Detail': 2.0})
    fl = nb.maprange(flick.outputs['Fac'], 0.35, 0.65, 0.25, 1.0)
    net = nb.n('ShaderNodeTexNoise', nb.vmath('ADD', rest, nb.n('ShaderNodeCombineXYZ', inputs={'Y': nb.math('MULTIPLY', T, -0.4)}).outputs[0]),
               inputs={'Scale': 0.55, 'Detail': 3.0})
    netm = nb.smoothstep(0.47, 0.62, net.outputs['Fac'])
    level = nb.math('ADD', nb.math('MULTIPLY', behind, nb.math('MULTIPLY', nb.math('MULTIPLY', fl, netm), nb.math('ADD', 0.25, nb.math('MULTIPLY', pulse, 1.1)))),
                    nb.math('MULTIPLY', front, 2.2))
    strength = nb.math('MULTIPLY', nb.math('MULTIPLY', crevice, level), nb.math('MULTIPLY', E, 6.0))
    return strength, front


def build_skin(name='dragon_skin'):
    m, nb, out = bl.new_material(name)
    rest = nb.attr('rest').outputs['Vector']
    along = nb.attr('along').outputs['Fac']
    belly = nb.attr('belly').outputs['Fac']
    mouth = nb.attr('mouth').outputs['Fac']
    sk = skin_core(nb, rest, along, belly)
    mask, scol, sh, lines, boundary = stone_layer(nb, rest, along)
    CR = VL(nb, 'crack'); MG = VL(nb, 'mouthglow')
    estr, front = energy_emission(nb, rest, along, sk['eline'])
    # crack glow inside stone + glowing seam at the shedding boundary
    crack_e = nb.math('MULTIPLY', nb.math('MULTIPLY', lines, CR), 5.0)
    seam = nb.math('MULTIPLY', boundary, nb.math('MULTIPLY', VL(nb, 'energy'), 6.0))
    stone_e = nb.math('MULTIPLY', nb.math('ADD', crack_e, seam), mask)
    skin_e = nb.math('MULTIPLY', estr, nb.math('SUBTRACT', 1.0, mask))
    col = nb.mix(mask, sk['color'], scol)
    col = nb.mix(mouth, col, (0.06, 0.006, 0.008, 1))
    rough = nb.mix(mask, sk['rough'], 0.93, dtype='FLOAT')
    hgt = nb.mix(mask, sk['height'], sh, dtype='FLOAT')
    bump = nb.n('ShaderNodeBump', inputs={'Strength': 0.75, 'Distance': 0.035})
    nb.set_in(bump, 'Height', hgt)
    mouth_e = nb.math('MULTIPLY', mouth, nb.math('MULTIPLY', MG, 12.0))
    em_str = nb.math('ADD', nb.math('ADD', stone_e, skin_e), mouth_e)
    p = nb.n('ShaderNodeBsdfPrincipled')
    nb.set_in(p, 'Base Color', col)
    nb.set_in(p, 'Roughness', rough)
    nb.set_in(p, 'Normal', bump.outputs[0])
    nb.set_in(p, 'Coat Weight', nb.mix(mask, 0.35, 0.0, dtype='FLOAT'))
    nb.set_in(p, 'Coat Roughness', 0.2)
    nb.set_in(p, 'Specular IOR Level', 0.55)
    nb.set_in(p, 'Emission Color', nb.mix(front, GOLD, WHITEGOLD))
    nb.set_in(p, 'Emission Strength', em_str)
    # iridescent sheen at grazing angles (living scales only)
    lw = nb.n('ShaderNodeLayerWeight', inputs={'Blend': 0.35})
    nb.set_in(p, 'Sheen Weight', nb.math('MULTIPLY', nb.math('SUBTRACT', 1.0, mask), 0.6))
    nb.set_in(p, 'Sheen Tint', (0.35, 0.28, 0.75, 1))
    nb.set_in(p, 'Sheen Roughness', 0.35)
    nb.links.new(p.outputs[0], out.inputs['Surface'])
    return m


def build_hard(name='dragon_hard'):
    m, nb, out = bl.new_material(name)
    rest = nb.attr('rest').outputs['Vector']
    along = nb.attr('along').outputs['Fac']
    kind = nb.attr('kind').outputs['Fac']
    glowp = nb.attr('glowpart').outputs['Fac']
    T = VL(nb, 'time'); E = VL(nb, 'energy')
    # kind: 0 horn, 1 blade, 2 claw, 3 tooth
    is_tooth = nb.smoothstep(2.5, 2.6, kind)
    is_claw = nb.math('MULTIPLY', nb.smoothstep(1.5, 1.6, kind), nb.math('SUBTRACT', 1.0, is_tooth))
    streak = nb.n('ShaderNodeTexNoise', nb.vmath('MULTIPLY', rest, (14.0, 14.0, 3.0)), inputs={'Scale': 1.0, 'Detail': 5.0})
    horn_col = nb.ramp(streak.outputs['Fac'], [(0.35, (0.012, 0.011, 0.013)), (0.6, (0.05, 0.04, 0.034)),
                                               (0.78, (0.17, 0.14, 0.1))])
    col = nb.mix(is_claw, horn_col.outputs[0], (0.012, 0.01, 0.012, 1))
    col = nb.mix(is_tooth, col, (0.62, 0.56, 0.45, 1))
    mask, scol, sh, lines, boundary = stone_layer(nb, rest, along)
    col = nb.mix(nb.math('MULTIPLY', mask, nb.math('SUBTRACT', 1.0, is_tooth)), col, scol)
    rough = nb.mix(mask, nb.mix(is_claw, 0.48, 0.25, dtype='FLOAT'), 0.9, dtype='FLOAT')
    hgt = nb.mix(mask, streak.outputs['Fac'], sh, dtype='FLOAT')
    bump = nb.n('ShaderNodeBump', inputs={'Strength': 0.4, 'Distance': 0.02})
    nb.set_in(bump, 'Height', hgt)
    # dorsal blades glow with celestial light along their ridges
    ridge = nb.n('ShaderNodeTexWave', rest, wave_type='BANDS', bands_direction='Z',
                 inputs={'Scale': 2.0, 'Distortion': 4.0, 'Detail': 3.0})
    rl = nb.smoothstep(0.75, 1.0, ridge.outputs['Fac'])
    pulse = nb.math('ADD', 0.6, nb.math('MULTIPLY', 0.4, nb.math('SINE', nb.math('SUBTRACT', nb.math('MULTIPLY', along, 40.0), nb.math('MULTIPLY', T, 5.0)))))
    WAVE = VL(nb, 'wave')
    behind = nb.smoothstep(0.03, -0.04, nb.math('SUBTRACT', along, WAVE))
    est = nb.math('MULTIPLY', nb.math('MULTIPLY', nb.math('MULTIPLY', glowp, rl), nb.math('MULTIPLY', pulse, behind)),
                  nb.math('MULTIPLY', E, 6.0))
    est = nb.math('MULTIPLY', est, nb.math('SUBTRACT', 1.0, mask))
    p = nb.n('ShaderNodeBsdfPrincipled')
    nb.set_in(p, 'Base Color', col); nb.set_in(p, 'Roughness', rough); nb.set_in(p, 'Normal', bump.outputs[0])
    nb.set_in(p, 'Emission Color', GOLD); nb.set_in(p, 'Emission Strength', est)
    nb.set_in(p, 'Coat Weight', nb.mix(mask, 0.4, 0.0, dtype='FLOAT'))
    nb.links.new(p.outputs[0], out.inputs['Surface'])
    return m


def build_eye(name='dragon_eye'):
    m, nb, out = bl.new_material(name)
    loc = nb.attr('eyeloc').outputs['Vector']
    sep = nb.n('ShaderNodeSeparateXYZ', loc)
    x, y, z = sep.outputs[0], sep.outputs[1], sep.outputs[2]
    r = nb.math('SQRT', nb.math('ADD', nb.math('MULTIPLY', x, x), nb.math('MULTIPLY', y, y)))
    front = nb.smoothstep(0.0, 0.2, z)
    iris = nb.math('MULTIPLY', nb.math('SUBTRACT', 1.0, nb.smoothstep(0.78, 0.84, r)), front)
    EYE = VL(nb, 'eye')
    slit_w = nb.math('MULTIPLY', nb.math('SUBTRACT', 1.0, nb.math('MULTIPLY', y, y)), nb.maprange(EYE, 0, 1, 0.05, 0.11))
    pupil = nb.math('SUBTRACT', 1.0, nb.smoothstep(0.0, 0.035, nb.math('SUBTRACT', nb.math('ABSOLUTE', x), slit_w)))
    pupil = nb.math('MULTIPLY', pupil, iris)
    ang = nb.math('ARCTAN2', y, x)
    fib = nb.n('ShaderNodeTexNoise', nb.n('ShaderNodeCombineXYZ', inputs={'X': nb.math('MULTIPLY', ang, 6.0), 'Y': nb.math('MULTIPLY', r, 2.0)}).outputs[0],
               inputs={'Scale': 3.0, 'Detail': 6.0})
    irc = nb.ramp(r, [(0.0, (1.0, 0.95, 0.8)), (0.35, (1.0, 0.75, 0.35)), (0.7, (0.95, 0.42, 0.08)), (0.82, (0.25, 0.06, 0.01))])
    icol = nb.mix(fib.outputs['Fac'], irc.outputs[0], (1.0, 0.9, 0.6, 1), blend='OVERLAY')
    est = nb.math('MULTIPLY', nb.math('MULTIPLY', iris, nb.math('SUBTRACT', 1.0, pupil)), nb.math('MULTIPLY', EYE, 2.2))
    est = nb.math('MULTIPLY', est, nb.maprange(fib.outputs['Fac'], 0.3, 0.7, 0.6, 1.3))
    base = nb.mix(iris, (0.01, 0.008, 0.006, 1), nb.mix(EYE, (0.12, 0.09, 0.05, 1), icol))
    base = nb.mix(pupil, base, (0.0, 0.0, 0.0, 1))
    p = nb.n('ShaderNodeBsdfPrincipled')
    nb.set_in(p, 'Base Color', base); nb.set_in(p, 'Roughness', 0.08)
    nb.set_in(p, 'Coat Weight', 1.0); nb.set_in(p, 'Coat Roughness', 0.02)
    nb.set_in(p, 'Emission Color', icol); nb.set_in(p, 'Emission Strength', est)
    nb.links.new(p.outputs[0], out.inputs['Surface'])
    return m


def build_wing(name='dragon_wing'):
    m, nb, out = bl.new_material(name)
    rest = nb.attr('rest').outputs['Vector']
    memb = nb.attr('memb').outputs['Fac']
    muv = nb.attr('muv').outputs['Vector']
    along = nb.attr('along').outputs['Fac']
    T = VL(nb, 'time'); E = VL(nb, 'energy')
    sep = nb.n('ShaderNodeSeparateXYZ', muv)
    s, t, sector = sep.outputs[0], sep.outputs[1], sep.outputs[2]
    # skin for the bones
    sk = skin_core(nb, rest, along, 0.0)
    # membrane veins: branching-ish lines running root->edge
    wn = nb.n('ShaderNodeTexNoise', rest, inputs={'Scale': 0.35, 'Detail': 3.0})
    tw = nb.math('ADD', nb.math('MULTIPLY', t, 9.0), nb.math('MULTIPLY', wn.outputs['Fac'], 2.2))
    v1 = nb.math('ABSOLUTE', nb.math('SUBTRACT', nb.math('FRACT', tw), 0.5))
    vein = nb.math('SUBTRACT', 1.0, nb.smoothstep(0.012, 0.04, v1))
    tw2 = nb.math('ADD', nb.math('MULTIPLY', t, 23.0), nb.math('MULTIPLY', wn.outputs['Fac'], 5.0))
    v2 = nb.math('ABSOLUTE', nb.math('SUBTRACT', nb.math('FRACT', tw2), 0.5))
    vein = nb.math('MAXIMUM', vein, nb.math('MULTIPLY', nb.math('SUBTRACT', 1.0, nb.smoothstep(0.008, 0.025, v2)), 0.5))
    mott = nb.n('ShaderNodeTexNoise', rest, inputs={'Scale': 3.0, 'Detail': 6.0})
    mcol = nb.ramp(mott.outputs['Fac'], [(0.3, (0.012, 0.008, 0.018)), (0.7, (0.04, 0.02, 0.035))])
    edge_dark = nb.smoothstep(0.85, 1.0, s)
    mcol2 = nb.mix(vein, mcol.outputs[0], (0.07, 0.04, 0.05, 1))
    mcol2 = nb.mix(edge_dark, mcol2, (0.005, 0.004, 0.006, 1))
    mask, scol, sh, lines, boundary = stone_layer(nb, rest, along)
    col = nb.mix(memb, sk['color'], mcol2)
    col = nb.mix(mask, col, scol)
    pulse = nb.math('ADD', 0.5, nb.math('MULTIPLY', 0.5, nb.math('SINE', nb.math('SUBTRACT', nb.math('MULTIPLY', s, 18.0), nb.math('MULTIPLY', T, 4.0)))))
    vein_e = nb.math('MULTIPLY', nb.math('MULTIPLY', vein, memb), nb.math('MULTIPLY', pulse, nb.math('MULTIPLY', E, 2.6)))
    bone_e, _ = energy_emission(nb, rest, along, sk['eline'])
    bone_e = nb.math('MULTIPLY', bone_e, nb.math('SUBTRACT', 1.0, memb))
    est = nb.math('MULTIPLY', nb.math('ADD', vein_e, nb.math('MULTIPLY', bone_e, 0.6)), nb.math('SUBTRACT', 1.0, mask))
    est = nb.math('ADD', est, nb.math('MULTIPLY', nb.math('MULTIPLY', lines, VL(nb, 'crack')), nb.math('MULTIPLY', mask, 3.5)))
    hgt = nb.mix(memb, sk['height'], nb.math('MULTIPLY', vein, 0.6), dtype='FLOAT')
    hgt = nb.mix(mask, hgt, sh, dtype='FLOAT')
    bump = nb.n('ShaderNodeBump', inputs={'Strength': 0.5, 'Distance': 0.03})
    nb.set_in(bump, 'Height', hgt)
    p = nb.n('ShaderNodeBsdfPrincipled')
    nb.set_in(p, 'Base Color', col)
    nb.set_in(p, 'Roughness', nb.mix(mask, nb.mix(memb, sk['rough'], 0.5, dtype='FLOAT'), 0.92, dtype='FLOAT'))
    nb.set_in(p, 'Normal', bump.outputs[0])
    nb.set_in(p, 'Emission Color', GOLD); nb.set_in(p, 'Emission Strength', est)
    tr = nb.n('ShaderNodeBsdfTranslucent', inputs={'Color': (0.16, 0.06, 0.3, 1)})
    nb.set_in(tr, 'Normal', bump.outputs[0])
    mx = nb.n('ShaderNodeMixShader')
    nb.set_in(mx, 0, nb.math('MULTIPLY', memb, nb.math('MULTIPLY', nb.math('SUBTRACT', 1.0, mask), 0.35)))
    nb.links.new(p.outputs[0], mx.inputs[1]); nb.links.new(tr.outputs[0], mx.inputs[2])
    nb.links.new(mx.outputs[0], out.inputs['Surface'])
    return m


def assign(objs=None):
    skin = build_skin(); hard = build_hard(); eye = build_eye(); wing = build_wing()
    table = {'dragon_body': skin, 'dragon_head': skin, 'dragon_lids': skin, 'dragon_hard': hard,
             'dragon_eyes': eye, 'dragon_wing_L': wing, 'dragon_wing_R': wing}
    for n, mat in table.items():
        ob = bpy.data.objects.get(n)
        if ob:
            ob.data.materials.clear()
            ob.data.materials.append(mat)
    for m in (skin, hard, eye, wing):
        m.use_backface_culling = False
    return table


def init_props(scene, **kw):
    d = dict(time=0.0, stone=1.05, crack=0.0, energy=0.0, wave=-0.1, eye=0.0, mouthglow=0.0)
    d.update(kw)
    for k, v in d.items():
        scene[k] = float(v)
