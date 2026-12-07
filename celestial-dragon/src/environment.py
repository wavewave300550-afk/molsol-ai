"""Environment objects, materials and worlds (bpy).

- mountain mesa terrain (rock strata, moss, snow)
- storm world + cloud ceiling lit from within by lightning
- lightning bolts (fractal branching tubes) + flash lights
- rain (geometry nodes, time driven, no simulation)
- celestial world: twilight gradient, star field, nebula band, total solar
  eclipse with corona streamers, chromosphere and diamond ring
- sea of clouds for the finale
"""
import os
import math
import numpy as np
import bpy
from mathutils import Vector
import bl

ASSETS = os.path.join(os.path.dirname(__file__), '..', 'assets')
SKY_Z = 3000.0                       # cloud-top level of the celestial set
ECLIPSE_DIR = np.array([0.0, math.cos(math.radians(11)), math.sin(math.radians(11))])


def VL(nb, name):
    return nb.attr(name, 'VIEW_LAYER').outputs['Fac']


def _load():
    return np.load(os.path.join(ASSETS, 'terrain.npz'))


# ---------------------------------------------------------------------------
# terrain
# ---------------------------------------------------------------------------
def terrain_material():
    m, nb, out = bl.new_material('terrain')
    P = nb.attr('rest').outputs['Vector']
    geo = nb.n('ShaderNodeNewGeometry')
    nz = nb.n('ShaderNodeSeparateXYZ', geo.outputs['Normal']).outputs[2]
    sep = nb.n('ShaderNodeSeparateXYZ', P)
    z = sep.outputs[2]
    nbig = nb.n('ShaderNodeTexNoise', P, inputs={'Scale': 0.004, 'Detail': 3.0}).outputs['Fac']
    nmid = nb.n('ShaderNodeTexNoise', P, inputs={'Scale': 0.08, 'Detail': 3.0}).outputs['Fac']
    nfine = nb.n('ShaderNodeTexNoise', P, inputs={'Scale': 1.1, 'Detail': 2.0}).outputs['Fac']
    # rock strata
    strata = nb.math('SINE', nb.math('ADD', nb.math('ADD', nb.math('MULTIPLY', z, 0.09), nb.math('MULTIPLY', sep.outputs[0], 0.02)), nb.math('MULTIPLY', nbig, 9.0)))
    strata = nb.math('ADD', nb.math('MULTIPLY', strata, 0.5), 0.5)
    rock = nb.ramp(nb.math('ADD', nb.math('MULTIPLY', strata, 0.22), nb.math('MULTIPLY', nmid, 0.8)),
                   [(0.2, (0.028, 0.027, 0.027)), (0.5, (0.06, 0.056, 0.05)), (0.8, (0.1, 0.092, 0.082))])
    col = nb.mix(nb.math('MULTIPLY', nfine, 0.5), rock.outputs[0], (0.02, 0.02, 0.022, 1))
    # moss / grass on flat lower ground
    flat = nb.smoothstep(0.78, 0.94, nb.math('ADD', nz, nb.math('MULTIPLY', nb.math('SUBTRACT', nmid, 0.5), 0.3)))
    low = nb.smoothstep(380.0, 120.0, z)
    grass = nb.math('MULTIPLY', flat, low)
    gcol = nb.mix(nmid, (0.018, 0.024, 0.012, 1), (0.04, 0.045, 0.022, 1))
    col = nb.mix(grass, col, gcol)
    # snow on high flats
    sn = nb.math('MULTIPLY', nb.smoothstep(0.5, 0.78, nb.math('ADD', nz, nb.math('MULTIPLY', nb.math('SUBTRACT', nmid, 0.5), 0.5))),
                 nb.smoothstep(260.0, 520.0, nb.math('ADD', z, nb.math('MULTIPLY', nbig, 300.0))))
    col = nb.mix(sn, col, (0.48, 0.52, 0.58, 1))
    rough = nb.mix(sn, nb.maprange(nfine, 0.3, 0.7, 0.45, 0.8), 0.55, dtype='FLOAT')
    bump = nb.n('ShaderNodeBump', inputs={'Strength': 0.35, 'Distance': 0.6})
    nb.set_in(bump, 'Height', nfine)
    p = nb.n('ShaderNodeBsdfPrincipled')
    nb.set_in(p, 'Base Color', col); nb.set_in(p, 'Roughness', rough); nb.set_in(p, 'Normal', bump.outputs[0])
    nb.links.new(p.outputs[0], out.inputs['Surface'])
    return m


def build_terrain(C, D):
    ob = bl.mesh_obj('terrain', D['terrain_V'], D['terrain_F'], C, smooth=True)
    bl.set_attr(ob.data, 'rest', D['terrain_V'])
    ob.data.materials.append(terrain_material())
    return ob


# ---------------------------------------------------------------------------
# storm
# ---------------------------------------------------------------------------
def storm_world():
    w = bpy.data.worlds.new('storm_world')
    w.use_nodes = True
    nt = w.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    nb = bl.NodeBuilder(nt)
    out = nb.n('ShaderNodeOutputWorld')
    d = nb.n('ShaderNodeTexCoord').outputs['Generated']
    sep = nb.n('ShaderNodeSeparateXYZ', d)
    e = sep.outputs[2]
    col = nb.ramp(nb.maprange(e, -0.1, 0.6, 0, 1), [(0.0, (0.03, 0.035, 0.045)), (0.2, (0.045, 0.05, 0.062)),
                                                     (1.0, (0.012, 0.014, 0.02))])
    n = nb.n('ShaderNodeTexNoise', d, inputs={'Scale': 3.0, 'Detail': 3.0}).outputs['Fac']
    col = nb.mix(nb.math('MULTIPLY', n, 0.5), col.outputs[0], (0.02, 0.022, 0.028, 1))
    fl = nb.value(0.0, 'flash').outputs[0]
    flc = nb.mix(1.0, (0, 0, 0, 1), (0.35, 0.4, 0.55, 1))
    col = nb.mix(nb.math('MULTIPLY', fl, 1.0), col, flc, blend='ADD')
    bg = nb.n('ShaderNodeBackground', col, inputs={'Strength': 1.0})
    nb.links.new(bg.outputs[0], out.inputs['Surface'])
    # interior / valley haze volume (density keyed per shot through scene prop 'fog')
    vol = nb.n('ShaderNodeVolumePrincipled')
    nb.set_in(vol, 'Color', (0.75, 0.8, 0.9, 1))
    nb.set_in(vol, 'Density', nb.value(0.0, 'fog').outputs[0])
    nb.set_in(vol, 'Anisotropy', 0.45)
    nb.links.new(vol.outputs[0], out.inputs['Volume'])
    return w


def ceiling_material():
    m, nb, out = bl.new_material('storm_clouds')
    P = nb.attr('rest').outputs['Vector']
    h = nb.attr('billow').outputs['Fac']
    sep = nb.n('ShaderNodeSeparateXYZ', P)
    n = nb.n('ShaderNodeTexNoise', nb.vmath('MULTIPLY', P, (0.004, 0.004, 0.012)), inputs={'Scale': 1.0, 'Detail': 4.0}).outputs['Fac']
    shade = nb.maprange(h, -0.4, 0.6, 0.35, 1.1)
    base = nb.mix(n, (0.022, 0.024, 0.03, 1), (0.05, 0.053, 0.062, 1))
    col = nb.mix(1.0, base, nb.n('ShaderNodeCombineColor', shade, shade, shade).outputs[0], blend='MULTIPLY')
    # internal lightning glow around (flash_x, flash_y)
    fx = VL(nb, 'flash_x'); fy = VL(nb, 'flash_y'); fl = VL(nb, 'flash')
    fp = nb.n('ShaderNodeCombineXYZ', fx, fy, 0.0).outputs[0]
    pxy = nb.n('ShaderNodeCombineXYZ', sep.outputs[0], sep.outputs[1], 0.0).outputs[0]
    dist = nb.vmath('DISTANCE', pxy, fp, out=1)
    glow = nb.math('EXPONENT', nb.math('MULTIPLY', dist, -1.0 / 700.0))
    gn = nb.n('ShaderNodeTexNoise', nb.vmath('MULTIPLY', P, (0.01, 0.01, 0.03)), inputs={'Scale': 1.0, 'Detail': 3.0}).outputs['Fac']
    glow = nb.math('MULTIPLY', glow, nb.maprange(gn, 0.35, 0.7, 0.15, 1.6))
    glow = nb.math('MULTIPLY', glow, nb.math('MULTIPLY', fl, 6.0))
    glow = nb.math('ADD', glow, nb.math('MULTIPLY', fl, 0.4))
    em = nb.n('ShaderNodeEmission', inputs={'Color': (0.55, 0.62, 0.9, 1)})
    nb.set_in(em, 'Strength', glow)
    amb = nb.n('ShaderNodeEmission', inputs={'Color': (0.03, 0.034, 0.045, 1), 'Strength': 1.0})
    dif = nb.n('ShaderNodeBsdfDiffuse'); nb.set_in(dif, 'Color', col)
    add = nb.n('ShaderNodeAddShader', dif, em)
    add2 = nb.n('ShaderNodeAddShader', add, amb)
    nb.links.new(add2.outputs[0], out.inputs['Surface'])
    m.use_backface_culling = False
    return m


def build_ceiling(C, D):
    ob = bl.mesh_obj('storm_ceiling', D['ceil_V'], D['ceil_F'], C, smooth=True)
    bl.set_attr(ob.data, 'rest', D['ceil_V'])
    bl.set_attr(ob.data, 'billow', D['ceil_h'])
    ob.data.materials.append(ceiling_material())
    ob.visible_shadow = False
    return ob


# ---------------------------------------------------------------------------
# lightning
# ---------------------------------------------------------------------------
def bolt_polylines(p0, p1, rng, depth=0, max_depth=3, jag=0.16):
    """fractal lightning: main channel + branches; returns list of (pts, width)"""
    p0 = np.asarray(p0, float); p1 = np.asarray(p1, float)
    L = np.linalg.norm(p1 - p0)
    n = 2
    pts = np.array([p0, p1])
    disp = L * jag
    while n < 160:
        mids = (pts[:-1] + pts[1:]) / 2
        seg = pts[1:] - pts[:-1]
        sl = np.linalg.norm(seg, axis=1, keepdims=True)
        off = rng.normal(0, 1, mids.shape)
        off -= (off * seg).sum(1, keepdims=True) / (sl ** 2 + 1e-9) * seg
        mids += off * disp * 0.5
        new = np.empty((len(pts) + len(mids), 3))
        new[0::2] = pts; new[1::2] = mids
        pts = new; n = len(pts); disp *= 0.55
    out = [(pts, 1.0 / (1 + depth * 1.6))]
    if depth < max_depth:
        nb = rng.integers(2, 5) if depth == 0 else rng.integers(0, 3)
        for _ in range(nb):
            k = rng.integers(len(pts) // 8, len(pts) * 3 // 4)
            a = pts[k]
            d = p1 - p0
            d = d / np.linalg.norm(d)
            side = rng.normal(0, 1, 3); side -= side @ d * d; side /= np.linalg.norm(side)
            bl_ = L * rng.uniform(0.15, 0.4) / (1 + depth)
            b = a + (d * 0.7 + side * rng.uniform(0.5, 1.0)) * bl_
            out += bolt_polylines(a, b, rng, depth + 1, max_depth, jag * 1.1)
    return out


def tube(pts, radius, nside=5):
    d = np.gradient(pts, axis=0)
    d /= np.linalg.norm(d, axis=1, keepdims=True) + 1e-9
    up = np.where(np.abs(d[:, 2:3]) < 0.9, np.array([[0, 0, 1.0]]), np.array([[1.0, 0, 0]]))
    a = np.cross(d, up); a /= np.linalg.norm(a, axis=1, keepdims=True)
    b = np.cross(d, a)
    t = np.linspace(0, 1, len(pts))
    r = radius * (1.0 - 0.6 * t)[:, None]
    ang = np.linspace(0, 2 * np.pi, nside, endpoint=False)
    V = (pts[:, None, :] + r[:, :, None] * (np.cos(ang)[None, :, None] * a[:, None, :] + np.sin(ang)[None, :, None] * b[:, None, :]))
    V = V.reshape(-1, 3)
    F = []
    n = len(pts)
    for i in range(n - 1):
        for j in range(nside):
            j2 = (j + 1) % nside
            F.append((i * nside + j, i * nside + j2, (i + 1) * nside + j2, (i + 1) * nside + j))
    return V, np.array(F)


def bolt_material(idx):
    m, nb, out = bl.new_material('bolt%d' % idx)
    em = nb.n('ShaderNodeEmission', inputs={'Color': (0.75, 0.82, 1.0, 1)})
    nb.set_in(em, 'Strength', nb.math('MULTIPLY', VL(nb, 'bolt%d' % idx), 400.0))
    nb.links.new(em.outputs[0], out.inputs['Surface'])
    return m


def build_bolt(C, idx, p0, p1, seed, radius=1.2):
    rng = np.random.default_rng(seed)
    Vs, Fs, off = [], [], 0
    for pts, w in bolt_polylines(p0, p1, rng):
        V, F = tube(pts, radius * w)
        Vs.append(V); Fs.append(F + off); off += len(V)
    ob = bl.mesh_obj('bolt%d' % idx, np.concatenate(Vs), np.concatenate(Fs), C, smooth=True)
    ob.data.materials.append(bolt_material(idx))
    ob.visible_shadow = False
    return ob


# ---------------------------------------------------------------------------
# rain (geometry nodes, time based)
# ---------------------------------------------------------------------------
def rain_material(name='rain', flash_gain=2.5, fade=(1.6, 4.5)):
    m, nb, out = bl.new_material(name)
    uv = nb.n('ShaderNodeTexCoord').outputs['UV']
    v = nb.n('ShaderNodeSeparateXYZ', uv).outputs[1]
    a = nb.math('MULTIPLY', nb.math('SINE', nb.math('MULTIPLY', v, math.pi)), 1.0)
    a = nb.math('POWER', a, 1.5)
    s = nb.math('MULTIPLY', a, nb.math('ADD', VL(nb, 'rainlum'), nb.math('MULTIPLY', VL(nb, 'flash'), flash_gain)))
    # streaks that pass right in front of the lens would smear across the frame: fade them out
    cd = nb.n('ShaderNodeCameraData').outputs['View Distance']
    s = nb.math('MULTIPLY', s, nb.smoothstep(fade[0], fade[1], cd))
    em = nb.n('ShaderNodeEmission', inputs={'Color': (0.62, 0.68, 0.78, 1)}); nb.set_in(em, 'Strength', s)
    tr = nb.n('ShaderNodeBsdfTransparent')
    add = nb.n('ShaderNodeAddShader', tr, em)
    nb.links.new(add.outputs[0], out.inputs['Surface'])
    m.surface_render_method = 'BLENDED'
    m.use_backface_culling = False
    return m


def build_rain(C, name, box_min, box_max, count, speed=11.0, length=1.3, width=0.018, seed=0, wind=(1.2, 0.6),
               material=None):
    # streak template
    me = bpy.data.meshes.new(name + '_streak')
    w = width / 2
    me.from_pydata([(-w, 0, 0), (w, 0, 0), (w, 0, length), (-w, 0, length)], [], [(0, 1, 2, 3)])
    uvl = me.uv_layers.new(name='UVMap')
    for i, uv in enumerate([(0, 0), (1, 0), (1, 1), (0, 1)]):
        uvl.data[i].uv = uv
    tmpl = bpy.data.objects.new(name + '_streak', me)
    C.objects.link(tmpl)
    tmpl.hide_render = True; tmpl.hide_viewport = True
    me.materials.append(material or bpy.data.materials.get('rain') or rain_material())
    # carrier object
    cm = bpy.data.meshes.new(name)
    ob = bpy.data.objects.new(name, cm)
    C.objects.link(ob)
    ng = bpy.data.node_groups.new(name + '_gn', 'GeometryNodeTree')
    ng.interface.new_socket('Geometry', in_out='INPUT', socket_type='NodeSocketGeometry')
    ng.interface.new_socket('Geometry', in_out='OUTPUT', socket_type='NodeSocketGeometry')
    N = ng.nodes; Lk = ng.links
    gi = N.new('NodeGroupInput'); go = N.new('NodeGroupOutput')
    pts = N.new('GeometryNodePoints'); pts.inputs['Count'].default_value = count
    rnd = N.new('FunctionNodeRandomValue'); rnd.data_type = 'FLOAT_VECTOR'
    rnd.inputs['Min'].default_value = (0, 0, 0); rnd.inputs['Max'].default_value = (1, 1, 1)
    rnd.inputs['Seed'].default_value = seed
    st = N.new('GeometryNodeInputSceneTime')
    sep = N.new('ShaderNodeSeparateXYZ'); Lk.new(rnd.outputs['Value'], sep.inputs[0])
    H = box_max[2] - box_min[2]
    # z = min_z + wrap(rz*H - t*speed, 0, H)
    m1 = N.new('ShaderNodeMath'); m1.operation = 'MULTIPLY'; Lk.new(sep.outputs[2], m1.inputs[0]); m1.inputs[1].default_value = H
    m2 = N.new('ShaderNodeMath'); m2.operation = 'MULTIPLY'; Lk.new(st.outputs['Seconds'], m2.inputs[0]); m2.inputs[1].default_value = speed
    m3 = N.new('ShaderNodeMath'); m3.operation = 'SUBTRACT'; Lk.new(m1.outputs[0], m3.inputs[0]); Lk.new(m2.outputs[0], m3.inputs[1])
    wr = N.new('ShaderNodeMath'); wr.operation = 'WRAP'; Lk.new(m3.outputs[0], wr.inputs[0]); wr.inputs[1].default_value = H; wr.inputs[2].default_value = 0.0
    zz = N.new('ShaderNodeMath'); zz.operation = 'ADD'; Lk.new(wr.outputs[0], zz.inputs[0]); zz.inputs[1].default_value = box_min[2]
    # x, y with wind drift proportional to fall
    def axis(i, k):
        a = N.new('ShaderNodeMath'); a.operation = 'MULTIPLY_ADD'
        Lk.new(sep.outputs[i], a.inputs[0]); a.inputs[1].default_value = box_max[i] - box_min[i]; a.inputs[2].default_value = box_min[i]
        dr = N.new('ShaderNodeMath'); dr.operation = 'MULTIPLY'; Lk.new(wr.outputs[0], dr.inputs[0]); dr.inputs[1].default_value = -k / speed
        s = N.new('ShaderNodeMath'); s.operation = 'ADD'; Lk.new(a.outputs[0], s.inputs[0]); Lk.new(dr.outputs[0], s.inputs[1])
        return s
    xx = axis(0, wind[0]); yy = axis(1, wind[1])
    comb = N.new('ShaderNodeCombineXYZ')
    Lk.new(xx.outputs[0], comb.inputs[0]); Lk.new(yy.outputs[0], comb.inputs[1]); Lk.new(zz.outputs[0], comb.inputs[2])
    Lk.new(comb.outputs[0], pts.inputs['Position'])
    oi = N.new('GeometryNodeObjectInfo'); oi.inputs['Object'].default_value = tmpl
    inst = N.new('GeometryNodeInstanceOnPoints')
    Lk.new(pts.outputs[0], inst.inputs['Points']); Lk.new(oi.outputs['Geometry'], inst.inputs['Instance'])
    rr = N.new('FunctionNodeRandomValue'); rr.data_type = 'FLOAT_VECTOR'
    tilt = (math.atan2(wind[1], speed), -math.atan2(wind[0], speed))
    rr.inputs['Min'].default_value = (tilt[0], tilt[1], 0); rr.inputs['Max'].default_value = (tilt[0], tilt[1], 6.28)
    rr.inputs['Seed'].default_value = seed + 7
    Lk.new(rr.outputs['Value'], inst.inputs['Rotation'])
    real = N.new('GeometryNodeRealizeInstances')
    Lk.new(inst.outputs[0], real.inputs[0])
    Lk.new(real.outputs[0], go.inputs[0])
    mod = ob.modifiers.new('rain', 'NODES'); mod.node_group = ng
    ob.visible_shadow = False
    return ob


# ---------------------------------------------------------------------------
# celestial world (finale)
# ---------------------------------------------------------------------------
def _basis(s):
    s = s / np.linalg.norm(s)
    u = np.cross(s, [0, 0, 1.0]); u /= np.linalg.norm(u)
    v = np.cross(u, s)
    return u, v


def celestial_world():
    w = bpy.data.worlds.new('celestial_world')
    w.use_nodes = True
    nt = w.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    nb = bl.NodeBuilder(nt)
    out = nb.n('ShaderNodeOutputWorld')
    D = nb.vmath('NORMALIZE', nb.n('ShaderNodeTexCoord').outputs['Generated'])
    S = tuple(ECLIPSE_DIR)
    u, v = _basis(ECLIPSE_DIR)
    sep = nb.n('ShaderNodeSeparateXYZ', D)
    e = sep.outputs[2]
    c = nb.vmath('DOT_PRODUCT', D, S, out=1)
    ang = nb.math('ARCCOSINE', nb.math('MINIMUM', c, 1.0))
    du = nb.vmath('DOT_PRODUCT', D, tuple(u), out=1); dv = nb.vmath('DOT_PRODUCT', D, tuple(v), out=1)
    az = nb.math('ARCTAN2', dv, du)
    R = 0.06
    # -------- sky gradient (eclipse twilight: dark zenith, 360-degree sunset ring)
    sky = nb.ramp(nb.maprange(e, -0.05, 0.9, 0, 1),
                  [(0.0, (0.34, 0.16, 0.07)), (0.05, (0.16, 0.085, 0.07)), (0.14, (0.045, 0.04, 0.075)),
                   (0.35, (0.012, 0.014, 0.045)), (1.0, (0.002, 0.003, 0.012))])
    # warmer, brighter horizon toward the eclipse azimuth
    dh = nb.n('ShaderNodeCombineXYZ', sep.outputs[0], sep.outputs[1], 0.0).outputs[0]
    toward = nb.math('MAXIMUM', nb.vmath('DOT_PRODUCT', nb.vmath('NORMALIZE', dh), (S[0], S[1], 0.0), out=1), 0.0)
    hz = nb.math('EXPONENT', nb.math('MULTIPLY', nb.math('MAXIMUM', e, 0.0), -9.0))
    hglow = nb.math('MULTIPLY', hz, nb.math('MULTIPLY', nb.math('POWER', toward, 3.0), 0.9))
    col = nb.mix(hglow, sky.outputs[0], (1.0, 0.55, 0.22, 1), blend='ADD')
    # -------- nebula band (great circle) with colour variation
    band = nb.vmath('DOT_PRODUCT', D, (0.55, -0.35, 0.76), out=1)
    bandm = nb.math('EXPONENT', nb.math('MULTIPLY', nb.math('MULTIPLY', band, band), -14.0))
    nn = nb.n('ShaderNodeTexNoise', D, inputs={'Scale': 3.5, 'Detail': 6.0, 'Roughness': 0.62})
    neb = nb.math('MULTIPLY', bandm, nb.smoothstep(0.42, 0.75, nn.outputs['Fac']))
    neb = nb.math('MULTIPLY', neb, nb.smoothstep(0.05, 0.35, e))
    nc = nb.ramp(nb.n('ShaderNodeSeparateColor', nn.outputs['Color']).outputs[0],
                 [(0.3, (0.18, 0.05, 0.3)), (0.5, (0.05, 0.12, 0.32)), (0.7, (0.3, 0.12, 0.25))])
    col = nb.mix(nb.math('MULTIPLY', neb, 0.35), col, nc.outputs[0], blend='ADD')
    # -------- stars
    vor = nb.n('ShaderNodeTexVoronoi', D, feature='F1', inputs={'Scale': 240.0, 'Randomness': 1.0})
    vcol = nb.n('ShaderNodeSeparateColor', vor.outputs['Color'])
    bright = nb.math('POWER', vcol.outputs[0], 5.0)
    star = nb.math('MULTIPLY', nb.smoothstep(0.09, 0.0, vor.outputs['Distance']), bright)
    vor2 = nb.n('ShaderNodeTexVoronoi', D, feature='F1', inputs={'Scale': 700.0, 'Randomness': 1.0})
    star2 = nb.math('MULTIPLY', nb.smoothstep(0.12, 0.0, vor2.outputs['Distance']),
                    nb.math('MULTIPLY', nb.math('POWER', nb.n('ShaderNodeSeparateColor', vor2.outputs['Color']).outputs[1], 3.0), 0.3))
    star = nb.math('ADD', star, star2)
    star = nb.math('MULTIPLY', star, nb.smoothstep(0.02, 0.25, e))
    star = nb.math('MULTIPLY', star, nb.math('ADD', 1.0, nb.math('MULTIPLY', neb, 3.0)))
    star = nb.math('MULTIPLY', star, nb.smoothstep(0.12, 0.45, ang))          # hidden by corona glare
    scol = nb.mix(vcol.outputs[1], (0.75, 0.82, 1.0, 1), (1.0, 0.85, 0.7, 1))
    col = nb.mix(nb.math('MULTIPLY', star, 6.0), col, scol, blend='ADD')
    # -------- corona
    rr = nb.math('DIVIDE', nb.math('SUBTRACT', ang, R), R)                      # 0 at the limb
    rrp = nb.math('MAXIMUM', rr, 0.0)
    cosz = nb.math('COSINE', az); sinz = nb.math('SINE', az)
    lr = nb.math('LOGARITHM', nb.math('ADD', rrp, 0.08), 2.718)
    sv = nb.n('ShaderNodeCombineXYZ', nb.math('MULTIPLY', cosz, 4.0), nb.math('MULTIPLY', sinz, 4.0), nb.math('MULTIPLY', lr, 0.45)).outputs[0]
    streak = nb.n('ShaderNodeTexNoise', sv, inputs={'Scale': 1.6, 'Detail': 5.0, 'Roughness': 0.55}).outputs['Fac']
    sv2 = nb.n('ShaderNodeCombineXYZ', nb.math('MULTIPLY', cosz, 15.0), nb.math('MULTIPLY', sinz, 15.0), nb.math('MULTIPLY', lr, 0.3)).outputs[0]
    fine = nb.n('ShaderNodeTexNoise', sv2, inputs={'Scale': 1.0, 'Detail': 3.0}).outputs['Fac']
    st = nb.math('ADD', nb.math('POWER', nb.smoothstep(0.35, 0.78, streak), 1.5), nb.math('MULTIPLY', fine, 0.35))
    # equatorial elongation (corona wider along u)
    elong = nb.math('ADD', 0.6, nb.math('MULTIPLY', nb.math('ABSOLUTE', cosz), 0.7))
    fall1 = nb.math('EXPONENT', nb.math('MULTIPLY', nb.math('DIVIDE', rrp, elong), -4.5))
    fall2 = nb.math('EXPONENT', nb.math('MULTIPLY', nb.math('DIVIDE', rrp, elong), -1.1))
    cor = nb.math('ADD', nb.math('MULTIPLY', fall1, nb.math('ADD', 2.5, nb.math('MULTIPLY', st, 6.0))),
                  nb.math('MULTIPLY', fall2, nb.math('MULTIPLY', st, 1.4)))
    glare = nb.math('MULTIPLY', nb.math('EXPONENT', nb.math('MULTIPLY', rrp, -0.8)), 0.12)
    cor = nb.math('MULTIPLY', nb.math('ADD', cor, glare), nb.value(1.0, 'corona').outputs[0])
    ccol = nb.ramp(nb.math('MINIMUM', rrp, 3.0), [(0.0, (1.0, 0.9, 0.75)), (0.3, (1.0, 0.82, 0.62)), (0.7, (0.85, 0.88, 1.0)),
                                                  (1.0, (0.6, 0.72, 1.0))])
    col = nb.mix(cor, col, ccol.outputs[0], blend='ADD')
    # chromosphere + prominences
    ring = nb.math('EXPONENT', nb.math('MULTIPLY', nb.math('POWER', nb.math('DIVIDE', nb.math('SUBTRACT', ang, R), 0.0016), 2.0), -1.0))
    prom = nb.smoothstep(0.55, 0.75, nb.n('ShaderNodeTexNoise', nb.n('ShaderNodeCombineXYZ', nb.math('MULTIPLY', cosz, 9.0), nb.math('MULTIPLY', sinz, 9.0), 0.0).outputs[0],
                                          inputs={'Scale': 1.0, 'Detail': 2.0}).outputs['Fac'])
    promr = nb.math('MULTIPLY', prom, nb.math('EXPONENT', nb.math('MULTIPLY', nb.math('MAXIMUM', nb.math('SUBTRACT', ang, R), 0.0), -420.0)))
    chrom = nb.math('MULTIPLY', nb.math('ADD', nb.math('MULTIPLY', ring, 6.0), nb.math('MULTIPLY', promr, 9.0)), nt.nodes['corona'].outputs[0])
    col = nb.mix(chrom, col, (1.0, 0.18, 0.25, 1), blend='ADD')
    # diamond ring bead (scene prop 'diamond')
    az0 = math.radians(-40)
    pd = math.cos(R) * ECLIPSE_DIR + math.sin(R) * (math.cos(az0) * u + math.sin(az0) * v)
    dd = nb.vmath('DISTANCE', D, tuple(pd), out=1)
    bead = nb.math('ADD', nb.math('MULTIPLY', nb.math('EXPONENT', nb.math('MULTIPLY', nb.math('POWER', nb.math('DIVIDE', dd, 0.0035), 2.0), -1.0)), 900.0),
                   nb.math('MULTIPLY', nb.math('EXPONENT', nb.math('MULTIPLY', dd, -40.0)), 12.0))
    bead = nb.math('MULTIPLY', bead, nb.value(0.0, 'diamond').outputs[0])
    col = nb.mix(bead, col, (1.0, 0.95, 0.85, 1), blend='ADD')
    # moon disc (black, faint earthshine) -- drawn last so it occludes everything behind it
    moon = nb.smoothstep(R + 0.0006, R - 0.0006, ang)
    col = nb.mix(moon, col, (0.0015, 0.0017, 0.0025, 1))
    bg = nb.n('ShaderNodeBackground', col, inputs={'Strength': 1.0})
    nb.links.new(bg.outputs[0], out.inputs['Surface'])
    return w


def cloud_sea_material(name='cloud_sea'):
    m, nb, out = bl.new_material(name)
    P = nb.attr('rest').outputs['Vector']
    h = nb.attr('billow').outputs['Fac']
    geo = nb.n('ShaderNodeNewGeometry')
    I = geo.outputs['Incoming']
    S = tuple(ECLIPSE_DIR)
    fwd = nb.math('MAXIMUM', nb.vmath('DOT_PRODUCT', I, (-S[0], -S[1], -S[2]), out=1), 0.0)   # looking toward the sun
    lw = nb.n('ShaderNodeLayerWeight', inputs={'Blend': 0.35})
    rim = nb.math('POWER', lw.outputs['Facing'], 2.5)
    ao = nb.smoothstep(-0.35, 0.55, h)
    n = nb.n('ShaderNodeTexNoise', P, inputs={'Scale': 0.02, 'Detail': 4.0}).outputs['Fac']
    base = nb.mix(ao, (0.08, 0.075, 0.14, 1), (0.7, 0.68, 0.76, 1))
    base = nb.mix(nb.math('MULTIPLY', n, 0.25), base, (0.35, 0.32, 0.45, 1))
    dif = nb.n('ShaderNodeBsdfDiffuse'); nb.set_in(dif, 'Color', base)
    trl = nb.n('ShaderNodeBsdfTranslucent'); nb.set_in(trl, 'Color', (1.0, 0.75, 0.5, 1))
    mixs = nb.n('ShaderNodeMixShader', inputs={0: 0.25}); nb.links.new(dif.outputs[0], mixs.inputs[1]); nb.links.new(trl.outputs[0], mixs.inputs[2])
    # silver lining: forward scattering at grazing rims toward the eclipse
    lin = nb.math('MULTIPLY', nb.math('MULTIPLY', rim, nb.math('POWER', fwd, 6.0)), nb.math('ADD', 0.4, ao))
    lin = nb.math('MULTIPLY', lin, nb.math('MULTIPLY', VL(nb, 'corona'), 2.2))
    em = nb.n('ShaderNodeEmission', inputs={'Color': (1.0, 0.68, 0.36, 1)}); nb.set_in(em, 'Strength', lin)
    amb = nb.n('ShaderNodeEmission', inputs={'Color': (0.05, 0.05, 0.1, 1)}); nb.set_in(amb, 'Strength', nb.math('ADD', 0.25, nb.math('MULTIPLY', ao, 0.6)))
    a1 = nb.n('ShaderNodeAddShader', mixs, em)
    a2 = nb.n('ShaderNodeAddShader', a1, amb)
    nb.links.new(a2.outputs[0], out.inputs['Surface'])
    return m


SEA_DROP = 80.0     # cloud tops sit this far below SKY_Z, so the dragon breaks out of them as shot J opens


def build_cloud_sea(C, D):
    V = D['sea_V'].copy(); V[:, 2] += SKY_Z - SEA_DROP
    ob = bl.mesh_obj('cloud_sea', V, D['sea_F'], C, smooth=True)
    bl.set_attr(ob.data, 'rest', D['sea_V'])
    bl.set_attr(ob.data, 'billow', D['sea_h'])
    ob.data.materials.append(cloud_sea_material())
    return ob


def build_cloud_towers(C, seed=4):
    """distant towering cumulus around the eclipse azimuth, made of merged billow blobs"""
    from noise import Perlin3
    rng = np.random.default_rng(seed)
    n3 = Perlin3(seed)
    obs = []
    towers = [(-5200, 9000, 2400, 1500), (6800, 12500, 3200, 2200), (-14000, 16000, 3800, 2600),
              (15000, 7000, 2600, 1700), (10500, 23000, 4600, 3200), (-9000, 5000, 1900, 1300)]
    import sdf
    for k, (cx, cy, H, Wd) in enumerate(towers):
        # signed distance of stacked blobs, meshed coarse
        lo = np.array([cx - Wd * 1.4, cy - Wd * 1.4, -200.0]); hi = np.array([cx + Wd * 1.4, cy + Wd * 1.4, H * 1.15])
        hcell = max(Wd, H) / 60.0
        G = sdf.Grid(lo, hi, hcell, far=1e6)
        def blobs():
            out = []
            for j in range(70):
                t = (j % 35) / 34.0
                z = t * H * 0.95
                r = Wd * (0.45 + 0.4 * math.sin(math.pi * min(1.0, t * 1.2 + 0.1))) * (0.35 + 0.5 * rng.random()) * (0.6 if j >= 35 else 1.0)
                if t > 0.82:
                    r *= 1.3          # anvil spreading
                spread = Wd * (0.28 if j < 35 else 0.45)
                c = np.array([cx + rng.normal(0, spread), cy + rng.normal(0, spread), z])
                out.append((c, r * 0.6))
            return out
        for c, r in blobs():
            G.apply(lambda p, c=c, r=r: np.linalg.norm(p - c, axis=-1) - r, c - r - hcell * 3, c + r + hcell * 3, k=r * 0.5)
        G.apply(lambda p: -(np.abs(n3(p[..., 0] / (Wd * 0.2), p[..., 1] / (Wd * 0.2), p[..., 2] / (Wd * 0.2))) * Wd * 0.14
                            + np.abs(n3(p[..., 0] / (Wd * 0.07), p[..., 1] / (Wd * 0.07), p[..., 2] / (Wd * 0.07))) * Wd * 0.05),
                lo, hi, op='add')
        V, F, _ = G.mesh()
        V[:, 2] += SKY_Z - 250
        ob = bl.mesh_obj('cloud_tower%d' % k, V, F, C, smooth=True)
        rest = V.copy(); rest[:, 2] -= SKY_Z
        bl.set_attr(ob.data, 'rest', rest / 20.0)
        bl.set_attr(ob.data, 'billow', np.clip((V[:, 2] - SKY_Z) / H, 0, 1) * 0.8 - 0.1)
        ob.data.materials.append(bpy.data.materials['cloud_sea'])
        ob.visible_shadow = False
        obs.append(ob)
    return obs


# ---------------------------------------------------------------------------
# stylised light shafts through the broken roof (additive soft prisms)
# ---------------------------------------------------------------------------
def beam_material():
    m, nb, out = bl.new_material('light_beam')
    lw = nb.n('ShaderNodeLayerWeight', inputs={'Blend': 0.5})
    core = nb.math('POWER', nb.math('SUBTRACT', 1.0, lw.outputs['Facing']), 2.2)
    g = nb.attr('beamv').outputs['Fac']                       # 0 top .. 1 bottom
    vfade = nb.math('MULTIPLY', nb.smoothstep(0.0, 0.12, g), nb.smoothstep(1.0, 0.65, g))
    P = nb.n('ShaderNodeTexCoord').outputs['Object']
    T = VL(nb, 'time')
    drift = nb.n('ShaderNodeCombineXYZ', nb.math('MULTIPLY', T, 0.15), 0.0, nb.math('MULTIPLY', T, -0.3)).outputs[0]
    dust = nb.n('ShaderNodeTexNoise', nb.vmath('ADD', P, drift), inputs={'Scale': 0.35, 'Detail': 2.0}).outputs['Fac']
    s = nb.math('MULTIPLY', nb.math('MULTIPLY', core, vfade), nb.maprange(dust, 0.3, 0.7, 0.35, 1.3))
    s = nb.math('MULTIPLY', s, nb.math('ADD', VL(nb, 'beam'), nb.math('MULTIPLY', VL(nb, 'flash'), 1.5)))
    em = nb.n('ShaderNodeEmission', inputs={'Color': (0.55, 0.66, 1.0, 1)}); nb.set_in(em, 'Strength', s)
    tr = nb.n('ShaderNodeBsdfTransparent')
    add = nb.n('ShaderNodeAddShader', tr, em)
    nb.links.new(add.outputs[0], out.inputs['Surface'])
    m.surface_render_method = 'BLENDED'
    m.use_backface_culling = True
    return m


# moonlight used inside the nave: steep enough that the light through the roof hole falls on the dragon
INTERIOR_MOON = (0.10, -0.12, 0.99)


def build_beams(C, light_dir=INTERIOR_MOON):
    rng = np.random.default_rng(12)
    d = -np.asarray(light_dir, float); d /= np.linalg.norm(d)
    mat = beam_material()
    obs = []
    # (x, y) where each shaft enters under the roof, radius; they land ~(-4.4, +5.3) further on the floor
    spots = [(1.5, -29.0, 3.2), (5.0, -25.0, 2.4), (0.5, -21.5, 1.8), (3.5, -33.0, 2.0), (6.0, -31.0, 1.4),
             (2.5, -17.0, 2.6), (-1.0, -26.0, 1.2)]
    for k, (x, y, r) in enumerate(spots):
        top = np.array([x, y, 44.0]) - d * 0.0
        L = 44.0 / abs(d[2])
        n = 16; rings = 12
        a = np.cross(d, [0, 0, 1.0]); a /= np.linalg.norm(a); b = np.cross(d, a)
        V = []; beamv = []
        for i in range(rings + 1):
            u = i / rings
            c = top + d * L * u
            rr = r * (0.85 + 0.35 * u)
            for j in range(n):
                th = 2 * np.pi * j / n
                V.append(c + rr * (np.cos(th) * a + np.sin(th) * b)); beamv.append(u)
        F = []
        for i in range(rings):
            for j in range(n):
                j2 = (j + 1) % n
                F.append((i * n + j, i * n + j2, (i + 1) * n + j2, (i + 1) * n + j))
        ob = bl.mesh_obj('beam%d' % k, np.array(V), np.array(F), C, smooth=True)
        bl.set_attr(ob.data, 'beamv', np.array(beamv))
        ob.data.materials.append(mat)
        ob.visible_shadow = False
        obs.append(ob)
    return obs
