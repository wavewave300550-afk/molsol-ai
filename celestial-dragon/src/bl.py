"""Small bpy helper library shared by all build scripts."""
import bpy
import bmesh
import numpy as np
from mathutils import Vector, Matrix, Quaternion, Euler


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def coll(name, parent=None):
    c = bpy.data.collections.get(name)
    if c is None:
        c = bpy.data.collections.new(name)
        (parent or bpy.context.scene.collection).children.link(c)
    return c


def mesh_obj(name, V, F, collection=None, smooth=True):
    me = bpy.data.meshes.new(name)
    V = np.asarray(V, np.float32)
    F = [list(map(int, f)) for f in F] if not isinstance(F, np.ndarray) else F
    if isinstance(F, np.ndarray) and F.ndim == 2:
        nv = len(V); nf = len(F); k = F.shape[1]
        me.vertices.add(nv)
        me.vertices.foreach_set('co', V.ravel())
        me.loops.add(nf * k)
        me.loops.foreach_set('vertex_index', F.astype(np.int32).ravel())
        me.polygons.add(nf)
        me.polygons.foreach_set('loop_start', (np.arange(nf) * k).astype(np.int32))
        me.update(calc_edges=True)
    else:
        me.from_pydata(V.tolist(), [], F)
        me.update()
    if smooth:
        me.shade_smooth()
    ob = bpy.data.objects.new(name, me)
    (collection or bpy.context.scene.collection).objects.link(ob)
    return ob


def set_attr(me, name, arr, domain='POINT'):
    arr = np.asarray(arr, np.float32)
    if arr.ndim == 1:
        a = me.attributes.get(name) or me.attributes.new(name, 'FLOAT', domain)
        a.data.foreach_set('value', arr)
    elif arr.shape[1] == 2:
        a = me.attributes.get(name) or me.attributes.new(name, 'FLOAT2', domain)
        a.data.foreach_set('vector', arr.ravel())
    else:
        a = me.attributes.get(name) or me.attributes.new(name, 'FLOAT_VECTOR', domain)
        a.data.foreach_set('vector', arr[:, :3].ravel())


def get_verts(ob):
    me = ob.data
    V = np.zeros(len(me.vertices) * 3, np.float32)
    me.vertices.foreach_get('co', V)
    return V.reshape(-1, 3)


def get_faces(ob):
    me = ob.data
    n = len(me.polygons)
    tot = np.zeros(n, np.int32); me.polygons.foreach_get('loop_total', tot)
    lv = np.zeros(len(me.loops), np.int32); me.loops.foreach_get('vertex_index', lv)
    if np.all(tot == 3):
        return lv.reshape(-1, 3)
    st = np.zeros(n, np.int32); me.polygons.foreach_get('loop_start', st)
    return [lv[s:s + t] for s, t in zip(st, tot)]


def get_normals(ob):
    me = ob.data
    N = np.zeros(len(me.vertices) * 3, np.float32)
    me.vertices.foreach_get('normal', N)
    return N.reshape(-1, 3)


def apply_modifiers(ob):
    dg = bpy.context.evaluated_depsgraph_get()
    ev = ob.evaluated_get(dg)
    me = bpy.data.meshes.new_from_object(ev)
    old = ob.data
    ob.modifiers.clear()
    ob.data = me
    bpy.data.meshes.remove(old)
    return ob


def set_weights(ob, names, idx, val, min_w=0.003):
    """idx/val: (N, k) bone indices into `names` and weights."""
    groups = {}
    for n in names:
        groups[n] = ob.vertex_groups.get(n) or ob.vertex_groups.new(name=n)
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    dl = bm.verts.layers.deform.verify()
    gi = [groups[n].index for n in names]
    bm.verts.ensure_lookup_table()
    idx = np.asarray(idx); val = np.asarray(val)
    for v in bm.verts:
        d = v[dl]
        row_i = idx[v.index]; row_w = val[v.index]
        for b, w in zip(row_i, row_w):
            if w > min_w:
                d[gi[int(b)]] = float(w)
    bm.to_mesh(ob.data)
    bm.free()


def look_at(ob, target, roll=0.0):
    d = Vector(target) - ob.location
    q = d.to_track_quat('-Z', 'Y')
    ob.rotation_mode = 'QUATERNION'
    ob.rotation_quaternion = q @ Quaternion((0, 0, 1), roll)


# ---------------------------------------------------------------------------
# node helpers
# ---------------------------------------------------------------------------
class NodeBuilder:
    """Terse node-graph construction: nb.n('ShaderNodeMath', operation='MULTIPLY', inputs...)."""

    def __init__(self, tree):
        self.t = tree
        self.nodes = tree.nodes
        self.links = tree.links
        self.x = 0

    def n(self, typ, *ins, **kw):
        node = self.nodes.new(typ)
        node.location = (self.x, 0)
        self.x += 30
        inputs = kw.pop('inputs', {})
        for k, v in kw.items():
            setattr(node, k, v)
        for i, v in enumerate(ins):
            if v is None:
                continue
            self.set_in(node, i, v)
        for k, v in inputs.items():
            self.set_in(node, k, v)
        return node

    def set_in(self, node, key, v):
        sock = node.inputs[key]
        if hasattr(v, 'is_output') or isinstance(v, bpy.types.NodeSocket):
            self.links.new(v, sock)
        elif isinstance(v, bpy.types.Node):
            self.links.new(v.outputs[0], sock)
        else:
            try:
                sock.default_value = v
            except Exception:
                sock.default_value = tuple(v) if hasattr(v, '__len__') else v

    # common math shorthands -------------------------------------------------
    def math(self, op, a, b=None, c=None, clamp=False):
        node = self.n('ShaderNodeMath', operation=op, use_clamp=clamp)
        self.set_in(node, 0, a)
        if b is not None:
            self.set_in(node, 1, b)
        if c is not None:
            self.set_in(node, 2, c)
        return node.outputs[0]

    def vmath(self, op, a, b=None, out=0):
        node = self.n('ShaderNodeVectorMath', operation=op)
        self.set_in(node, 0, a)
        if b is not None:
            self.set_in(node, 1, b)
        return node.outputs[out]

    def mix(self, fac, a, b, blend='MIX', dtype='RGBA'):
        node = self.n('ShaderNodeMix', data_type=dtype, blend_type=blend)
        if dtype == 'RGBA':
            self.set_in(node, 0, fac); self.set_in(node, 6, a); self.set_in(node, 7, b)
            return node.outputs[2]
        elif dtype == 'FLOAT':
            self.set_in(node, 0, fac); self.set_in(node, 2, a); self.set_in(node, 3, b)
            return node.outputs[0]
        else:  # VECTOR
            self.set_in(node, 0, fac); self.set_in(node, 4, a); self.set_in(node, 5, b)
            return node.outputs[1]

    def ramp(self, fac, stops, interp='LINEAR'):
        node = self.n('ShaderNodeValToRGB')
        cr = node.color_ramp
        cr.interpolation = interp
        while len(cr.elements) > len(stops):
            cr.elements.remove(cr.elements[-1])
        while len(cr.elements) < len(stops):
            cr.elements.new(0.5)
        for el, (p, c) in zip(cr.elements, stops):
            el.position = p
            el.color = c if len(c) == 4 else (c[0], c[1], c[2], 1.0)
        self.set_in(node, 0, fac)
        return node

    def attr(self, name, kind='GEOMETRY'):
        node = self.n('ShaderNodeAttribute', attribute_name=name, attribute_type=kind)
        return node

    def value(self, v, label=None):
        node = self.n('ShaderNodeValue')
        node.outputs[0].default_value = v
        if label:
            node.label = label
            node.name = label
        return node

    def smoothstep(self, e0, e1, x):
        node = self.n('ShaderNodeMapRange', interpolation_type='SMOOTHSTEP')
        self.set_in(node, 0, x)
        self.set_in(node, 1, e0)
        self.set_in(node, 2, e1)
        self.set_in(node, 3, 0.0)
        self.set_in(node, 4, 1.0)
        return node.outputs[0]

    def maprange(self, x, a, b, c, d, clamp=True):
        node = self.n('ShaderNodeMapRange', clamp=clamp)
        self.set_in(node, 0, x)
        self.set_in(node, 1, a); self.set_in(node, 2, b)
        self.set_in(node, 3, c); self.set_in(node, 4, d)
        return node.outputs[0]


def new_material(name):
    m = bpy.data.materials.get(name)
    if m:
        bpy.data.materials.remove(m)
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    return m, NodeBuilder(nt), out


def keyframe_series(id_data, path, index, frames, values, interp='LINEAR'):
    """Fast bulk keyframing of a single fcurve."""
    ad = id_data.animation_data or id_data.animation_data_create()
    if ad.action is None:
        ad.action = bpy.data.actions.new(id_data.name + 'Action')
    act = ad.action
    fc = act.fcurve_ensure_for_datablock(id_data, path, index=index)
    fc.keyframe_points.clear()
    n = len(frames)
    fc.keyframe_points.add(n)
    co = np.empty(2 * n, np.float32)
    co[0::2] = frames; co[1::2] = values
    fc.keyframe_points.foreach_set('co', co)
    ip = {'LINEAR': 1, 'CONSTANT': 0, 'BEZIER': 2}[interp]
    fc.keyframe_points.foreach_set('interpolation', np.full(n, ip, np.int32))
    fc.update()
    return fc


