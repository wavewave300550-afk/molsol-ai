"""Procedural sculpt of the Celestial Dragon (pure numpy, no Blender).

Produces assets/dragon_geo.npz containing
  * the skeleton (bone heads/tails/parents/roll vectors) used for the rig,
  * the body mesh and the high resolution head mesh (SDF -> marching cubes),
  * hard parts (horns, dorsal blades, claws, teeth, tail fin),
  * eyelid shells and eyeballs,
  * the two wings (bone tubes + Coons-patch membranes),
  * per-vertex skinning weights (top-4) and shading attributes.

Rest pose: dragon stands on all fours facing +Y, ground at z = 0, wings
spread horizontally.  Units are metres; nose to tail tip is ~44 m and the
wingspan is ~51 m.
"""
import os
import sys
import time
import numpy as np

sys.path.insert(0, os.path.dirname(__file__))
from sdf import Grid, sd_round_cone, sd_ellipsoid, smin, smax, bbox_cone, bbox_ell, normalize  # noqa

OUT = os.path.join(os.path.dirname(__file__), '..', 'assets')
RNG = np.random.default_rng(7)


# ----------------------------------------------------------------------------
# curve helpers
# ----------------------------------------------------------------------------
def catmull(points, n):
    """Centripetal-ish Catmull-Rom through points, resampled by arc length."""
    P = np.asarray(points, np.float64)
    P = np.vstack([2 * P[0] - P[1], P, 2 * P[-1] - P[-2]])
    dense = []
    for i in range(1, len(P) - 2):
        p0, p1, p2, p3 = P[i - 1], P[i], P[i + 1], P[i + 2]
        for t in np.linspace(0, 1, 40, endpoint=False):
            t2, t3 = t * t, t * t * t
            dense.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
                                (-p0 + 3 * p1 - 3 * p2 + p3) * t3))
    dense.append(P[-2])
    dense = np.array(dense)
    seg = np.linalg.norm(np.diff(dense[:, :3], axis=0), axis=1)
    s = np.concatenate([[0], np.cumsum(seg)])
    st = np.linspace(0, s[-1], n)
    out = np.stack([np.interp(st, s, dense[:, k]) for k in range(dense.shape[1])], -1)
    return out


def frames_along(points, up=(0, 0, 1)):
    """Parallel-transport-ish frames (tangent, lateral, normal)."""
    T = np.gradient(points, axis=0)
    T = T / np.linalg.norm(T, axis=1, keepdims=True)
    up = np.asarray(up, np.float64)
    L = np.cross(T, up)
    bad = np.linalg.norm(L, axis=1) < 1e-4
    L[bad] = np.array([1.0, 0, 0])
    L = L / np.linalg.norm(L, axis=1, keepdims=True)
    N = np.cross(L, T)
    return T, L, N


# ----------------------------------------------------------------------------
# skeleton
# ----------------------------------------------------------------------------
# midline (y, z, rx, rz) from tail tip to the front of the head junction
MID_CTRL = np.array([
    (-27.5, 2.0, 0.07, 0.07),
    (-24.0, 2.55, 0.24, 0.26),
    (-20.0, 3.3, 0.42, 0.46),
    (-16.0, 4.1, 0.60, 0.66),
    (-12.0, 5.0, 0.80, 0.88),
    (-8.5, 5.95, 1.08, 1.18),
    (-5.4, 6.7, 1.45, 1.55),
    (-2.8, 7.05, 1.52, 1.72),
    (0.2, 7.1, 1.58, 1.92),
    (2.6, 7.0, 1.82, 2.2),
    (4.7, 7.45, 1.66, 1.95),
    (6.3, 8.6, 1.3, 1.42),
    (7.4, 9.95, 1.12, 1.2),
    (8.4, 11.3, 1.0, 1.05),
    (9.4, 12.5, 0.92, 0.96),
    (10.5, 13.5, 0.86, 0.88),
    (11.5, 14.1, 0.8, 0.82),
    (12.4, 14.3, 0.76, 0.78),
    (13.3, 14.25, 0.72, 0.74),
])
MID = catmull(np.column_stack([np.zeros(len(MID_CTRL)), MID_CTRL]), 260)   # x,y,z,rx,rz
MID_S = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(MID[:, :3], axis=0), axis=1))])


def mid_at_y(y):
    i = np.argmin(np.abs(MID[:, 1] - y))
    return MID[i]


HEAD_O = np.array([0.0, 12.4, 14.3])
HS = 1.2                                   # head scale (local sculpt units -> metres)
HEAD_F = normalize(np.array([0.0, 3.6, -0.42]))
HEAD_U = normalize(np.cross(np.array([1.0, 0, 0]), HEAD_F))
HEAD_X = np.array([1.0, 0, 0])


def hl(p):
    """head-local -> world"""
    p = np.asarray(p, np.float64)
    return HEAD_O + HS * (p[..., 0:1] * HEAD_X + p[..., 1:2] * HEAD_F + p[..., 2:3] * HEAD_U)


def to_hl(P):
    Q = P - HEAD_O
    return np.stack([Q @ HEAD_X, Q @ HEAD_F, Q @ HEAD_U], -1) / HS


class Skeleton:
    def __init__(self):
        self.names, self.heads, self.tails, self.parents, self.rolls, self.radius = [], [], [], [], [], []
        self.deform = []

    def add(self, name, head, tail, parent, roll_up=(0, 0, 1), radius=(0.5, 0.5), deform=True):
        self.names.append(name)
        self.heads.append(np.asarray(head, float))
        self.tails.append(np.asarray(tail, float))
        self.parents.append(parent or '')
        self.rolls.append(np.asarray(roll_up, float))
        self.radius.append(radius)
        self.deform.append(deform)

    def idx(self, name):
        return self.names.index(name)


def mid_point_at_y(y):
    r = mid_at_y(y)
    return np.array([0.0, r[1], r[2]])


def build_skeleton():
    sk = Skeleton()
    sk.add('root', (0, 0, 0), (0, 2.0, 0), None, deform=False)
    torso_y = [-5.0, -2.0, 1.0, 3.8, 6.2]
    tnames = ['hips', 'spine1', 'spine2', 'chest']
    prev = 'root'
    for i, n in enumerate(tnames):
        a, b = mid_at_y(torso_y[i]), mid_at_y(torso_y[i + 1])
        sk.add(n, (0, a[1], a[2]), (0, b[1], b[2]), prev, radius=((a[3] + a[4]) / 2, (b[3] + b[4]) / 2))
        prev = n
    # neck: from chest end to head origin along the midline, 6 bones
    s0 = MID_S[np.argmin(np.abs(MID[:, 1] - 6.2))]
    s1 = MID_S[np.argmin(np.abs(MID[:, 1] - HEAD_O[1]))]
    ss = np.linspace(s0, s1, 7)
    pts = [np.array([0, np.interp(s, MID_S, MID[:, 1]), np.interp(s, MID_S, MID[:, 2])]) for s in ss]
    rr = [(np.interp(s, MID_S, MID[:, 3]) + np.interp(s, MID_S, MID[:, 4])) / 2 for s in ss]
    for i in range(6):
        sk.add('neck%d' % (i + 1), pts[i], pts[i + 1], prev, radius=(rr[i], rr[i + 1]))
        prev = 'neck%d' % (i + 1)
    sk.add('head', HEAD_O, hl((0, 3.5, 0)), 'neck6', roll_up=HEAD_U, radius=(0.72, 0.42))
    sk.add('jaw', hl((0, 0.25, -0.45)), hl((0, 3.0, -0.55)), 'head', roll_up=HEAD_U, radius=(0.5, 0.27))
    # tail: 13 bones from hips head backwards
    s_h = MID_S[np.argmin(np.abs(MID[:, 1] + 5.0))]
    ss = np.linspace(s_h, 0.0, 14)
    pts = [np.array([0, np.interp(s, MID_S, MID[:, 1]), np.interp(s, MID_S, MID[:, 2])]) for s in ss]
    rr = [(np.interp(s, MID_S, MID[:, 3]) + np.interp(s, MID_S, MID[:, 4])) / 2 for s in ss]
    prev = 'hips'
    for i in range(13):
        sk.add('tail%d' % (i + 1), pts[i], pts[i + 1], prev, radius=(rr[i], rr[i + 1]))
        prev = 'tail%d' % (i + 1)
    # legs + wings + eyes, both sides
    for side, sx in (('L', 1.0), ('R', -1.0)):
        m = np.array([sx, 1, 1])
        for nm, (a, b, par, r) in FRONT_LEG.items():
            sk.add('%s.%s' % (nm, side), np.array(a) * m, np.array(b) * m,
                   (par + '.' + side) if par not in ('chest', 'hips') else par,
                   roll_up=(0, 0, 1) if nm.startswith('d') else (0, 1, 0), radius=r)
        for nm, (a, b, par, r) in HIND_LEG.items():
            sk.add('%s.%s' % (nm, side), np.array(a) * m, np.array(b) * m,
                   (par + '.' + side) if par not in ('chest', 'hips') else par,
                   roll_up=(0, 0, 1) if nm.startswith('t') else (0, 1, 0), radius=r)
        for nm, (a, b, par) in WING_BONES.items():
            sk.add('%s.%s' % (nm, side), np.array(a) * m, np.array(b) * m,
                   (par + '.' + side) if par != 'chest' else par, roll_up=(0, 0, 1), radius=(0.3, 0.2))
        ec = hl(np.array(EYE_C) * m)
        en = normalize(np.array(EYE_N) * m) @ np.stack([HEAD_X, HEAD_F, HEAD_U])
        sk.add('lid_up.%s' % side, ec, ec + en * 0.3, 'head', roll_up=HEAD_U, radius=(0.1, 0.1))
        sk.add('lid_lo.%s' % side, ec, ec + en * 0.3, 'head', roll_up=HEAD_U, radius=(0.1, 0.1))
    return sk


FRONT_LEG = {  # name: (head, tail, parent, (r_head, r_tail))
    'upperarm': ((1.85, 4.75, 6.15), (2.25, 3.55, 3.45), 'chest', (0.92, 0.62)),
    'forearm': ((2.25, 3.55, 3.45), (2.15, 4.55, 1.0), 'upperarm', (0.62, 0.4)),
    'hand': ((2.15, 4.55, 1.0), (2.15, 5.35, 0.36), 'forearm', (0.4, 0.32)),
    'd1': ((2.05, 5.4, 0.36), (1.62, 6.55, 0.13), 'hand', (0.19, 0.09)),
    'd2': ((2.15, 5.45, 0.36), (2.2, 6.8, 0.13), 'hand', (0.2, 0.09)),
    'd3': ((2.25, 5.4, 0.36), (2.72, 6.45, 0.13), 'hand', (0.19, 0.09)),
    'd0': ((2.35, 4.9, 0.75), (2.62, 5.25, 0.38), 'hand', (0.12, 0.07)),
}
HIND_LEG = {
    'thigh': ((1.65, -4.55, 5.75), (2.2, -2.35, 3.75), 'hips', (1.1, 0.72)),
    'shin': ((2.2, -2.35, 3.75), (2.05, -5.05, 1.75), 'thigh', (0.72, 0.44)),
    'foot': ((2.05, -5.05, 1.75), (2.05, -4.3, 0.36), 'shin', (0.44, 0.33)),
    't1': ((1.95, -4.25, 0.36), (1.5, -2.85, 0.13), 'foot', (0.2, 0.09)),
    't2': ((2.05, -4.2, 0.36), (2.08, -2.6, 0.13), 'foot', (0.21, 0.09)),
    't3': ((2.15, -4.25, 0.36), (2.62, -2.95, 0.13), 'foot', (0.2, 0.09)),
    't0': ((2.2, -4.9, 0.9), (2.35, -5.6, 0.45), 'foot', (0.13, 0.07)),
}
WING_S = np.array([1.9, 4.3, 9.3])
WING_E = np.array([6.4, 3.3, 9.95])
WING_W = np.array([12.2, 4.7, 10.45])
WING_K = np.array([13.0, 4.5, 10.45])
FINGERS = {
    'f1': [WING_K, (18.5, 3.7, 10.35), (22.5, 2.3, 10.2), (25.7, 0.6, 10.0)],
    'f2': [WING_K, (17.4, 1.1, 10.3), (20.6, -2.4, 10.1), (23.0, -5.7, 9.9)],
    'f3': [WING_K, (16.2, -1.7, 10.2), (18.0, -6.2, 10.0), (19.0, -10.7, 9.8)],
    'f4': [WING_K, (14.8, -2.9, 10.15), (15.4, -7.4, 10.0), (15.2, -12.7, 9.75)],
}
WING_BONES = {
    'wroot': ((1.15, 4.6, 8.9), tuple(WING_S), 'chest'),
    'humerus': (tuple(WING_S), tuple(WING_E), 'wroot'),
    'radius': (tuple(WING_E), tuple(WING_W), 'humerus'),
    'wrist': (tuple(WING_W), tuple(WING_K), 'radius'),
    'thumb': (tuple(WING_W), (12.75, 5.9, 10.6), 'radius'),
}
for _f, _p in FINGERS.items():
    WING_BONES[_f + 'a'] = (tuple(_p[0]), tuple(_p[1]), 'wrist')
    WING_BONES[_f + 'b'] = (tuple(_p[1]), tuple(_p[2]), _f + 'a')
    WING_BONES[_f + 'c'] = (tuple(_p[2]), tuple(_p[3]), _f + 'b')
WING_HIP = np.array([1.95, -4.9, 7.75])
WING_NECK = np.array([1.05, 6.6, 9.45])

EYE_C = (0.6, 1.62, 0.27)        # head-local eyeball centre (left)
EYE_N = (0.86, 0.47, 0.12)       # head-local gaze (left)
EYE_R = 0.165 * HS


# ----------------------------------------------------------------------------
# SDF sculpt
# ----------------------------------------------------------------------------
REG = dict(torso=1, tail=2, neck=3, head=4, jaw=5, flL=6, flR=7, hlL=8, hlR=9)


def ell_cone(g, a, b, ra, rb, sxa, sxb, lateral, k, region, op='union'):
    """Round cone with an elliptical cross-section (lateral scale sx)."""
    a = np.asarray(a, float); b = np.asarray(b, float)
    t = normalize(b - a)
    u = np.asarray(lateral, float)
    u = normalize(u - t * (u @ t))
    v = np.cross(u, t)
    sx = 0.5 * (sxa + sxb)
    L = np.linalg.norm(b - a)

    def fn(P):
        Q = P - a.astype(np.float32)
        q = np.stack([(Q @ u.astype(np.float32)) / sx, Q @ t.astype(np.float32), Q @ v.astype(np.float32)], -1)
        return sd_round_cone(q, (0, 0, 0), (0, L, 0), ra, rb) * min(sx, 1.0)
    r = max(ra, rb) * max(sx, 1.0)
    g.apply(fn, np.minimum(a, b) - r, np.maximum(a, b) + r, k=k, op=op, region=region)


def cone(g, a, b, ra, rb, k, region=None, op='union'):
    lo, hi = bbox_cone(a, b, ra, rb)
    g.apply(lambda P: sd_round_cone(P, a, b, ra, rb), lo, hi, k=k, op=op, region=region)


def ell(g, c, r, k, region=None, op='union', rot=None):
    lo, hi = bbox_ell(c, r)
    g.apply(lambda P: sd_ellipsoid(P, c, r, rot), lo, hi, k=k, op=op, region=region)


def rot_from_axis(axis, up=(0, 0, 1)):
    """Rotation whose columns are (x, y=axis, z) local axes."""
    yv = normalize(np.asarray(axis, float))
    xv = np.cross(yv, np.asarray(up, float))
    if np.linalg.norm(xv) < 1e-4:
        xv = np.array([1.0, 0, 0])
    xv = normalize(xv)
    zv = np.cross(xv, yv)
    return np.stack([xv, yv, zv], 1)


def sculpt_midline(g, s_from, s_to, k=0.35):
    idx = np.where((MID_S >= s_from) & (MID_S <= s_to))[0]
    idx = idx[::2] if len(idx) > 4 else idx
    for i0, i1 in zip(idx[:-1], idx[1:]):
        a, b = MID[i0], MID[i1]
        y = a[1]
        region = REG['tail'] if y < -5.2 else (REG['neck'] if y > 6.3 else REG['torso'])
        ell_cone(g, a[:3], b[:3], a[4], b[4], a[3] / a[4], b[3] / b[4], (1, 0, 0), k, region)


def sculpt_limbs(g):
    for side, sx in (('L', 1.0), ('R', -1.0)):
        m = np.array([sx, 1, 1])
        rf = REG['fl' + side]; rh = REG['hl' + side]
        # front leg
        for nm in ('upperarm', 'forearm', 'hand'):
            a, b, _, r = FRONT_LEG[nm]
            cone(g, np.array(a) * m, np.array(b) * m, r[0], r[1], 0.25, rf)
        for nm in ('d1', 'd2', 'd3', 'd0'):
            a, b, _, r = FRONT_LEG[nm]
            cone(g, np.array(a) * m, np.array(b) * m, r[0], r[1], 0.12, rf)
        ell(g, np.array((1.9, 4.55, 5.75)) * m, (0.72, 0.95, 1.2), 0.7, rf,
            rot=rot_from_axis(np.array((0.0, -0.35, -1.0)), up=(0, 1, 0)))                        # deltoid
        ell(g, np.array((2.1, 4.05, 4.65)) * m, (0.5, 0.6, 1.1), 0.5, rf,
            rot=rot_from_axis(np.array((0.0, -0.4, -1.0)), up=(0, 1, 0)))                         # biceps
        ell(g, np.array((2.2, 3.85, 2.65)) * m, (0.5, 0.55, 0.9), 0.3, rf,
            rot=rot_from_axis(np.array((0.0, 0.5, -1.0)), up=(0, 1, 0)))                          # forearm muscle
        # hind leg
        for nm in ('thigh', 'shin', 'foot'):
            a, b, _, r = HIND_LEG[nm]
            cone(g, np.array(a) * m, np.array(b) * m, r[0], r[1], 0.25, rh)
        for nm in ('t1', 't2', 't3', 't0'):
            a, b, _, r = HIND_LEG[nm]
            cone(g, np.array(a) * m, np.array(b) * m, r[0], r[1], 0.12, rh)
        ell(g, np.array((1.55, -3.9, 5.25)) * m, (1.0, 2.25, 1.6), 0.75, rh,
            rot=rot_from_axis(np.array((0.0, 0.75, -1.0)), up=(1, 0, 0)))                         # haunch
        ell(g, np.array((2.2, -3.4, 3.0)) * m, (0.58, 0.85, 1.05), 0.35, rh,
            rot=rot_from_axis(np.array((0.0, -1.0, -0.8)), up=(1, 0, 0)))                         # calf


def sculpt_torso_muscles(g):
    ell(g, (0, 2.1, 6.75), (1.98, 3.9, 2.18), 0.55, REG['torso'])        # rib cage
    ell(g, (0, -1.3, 6.55), (1.55, 3.2, 1.7), 0.5, REG['torso'])        # belly
    for sx in (1, -1):
        ell(g, (0.85 * sx, 5.0, 5.95), (0.85, 1.1, 1.0), 0.45, REG['torso'])     # pectorals
        ell(g, (1.0 * sx, 3.7, 8.45), (0.85, 2.1, 0.75), 0.45, REG['torso'])     # flight muscles
        ell(g, (1.12 * sx, -4.9, 7.45), (0.5, 1.15, 0.45), 0.35, REG['torso'])   # hip bones
        ell(g, (1.2 * sx, 4.45, 8.65), (0.4, 0.8, 0.38), 0.25, REG['torso'])     # wing root


def mouth_line(yl):
    return -0.335 - 0.022 * (yl - 0.55)


def head_prims(g):
    """Head sculpt in head-local coordinates (x lateral, y forward, z up)."""
    H = REG['head']; J = REG['jaw']
    X = HEAD_X.astype(np.float32); F = HEAD_F.astype(np.float32); U = HEAD_U.astype(np.float32)
    O = HEAD_O.astype(np.float32)

    def local(P):
        Q = P - O
        return np.stack([Q @ X, Q @ F, Q @ U], -1) / HS

    def W(p):
        return hl(np.asarray(p, float))

    def corner_w(q):  # 1 in front of the mouth corner, 0 behind it
        return np.clip((q[..., 1] - 0.42) / 0.3, 0, 1)

    upper = []
    upper.append(('ell', (0, 0.42, 0.1), (0.78, 1.25, 0.64), 0.0))         # cranium
    upper.append(('cone', (0, 1.0, 0.04), (0, 3.45, -0.18), 0.6, 0.3, 0.93, 0.64))
    upper.append(('ell', (0, 3.4, -0.15), (0.3, 0.3, 0.2), 0.0))         # nose pad
    for s in (1, -1):
        upper.append(('ell', (0.52 * s, 1.42, 0.47), (0.27, 0.78, 0.16), 0.0))     # brow ridge
        upper.append(('ell', (0.5 * s, 1.6, 0.22), (0.26, 0.4, 0.26), 0.0))       # orbit
        upper.append(('cone2', (0.55 * s, 1.55, -0.1), (0.88 * s, -0.05, 0.1), 0.18, 0.29))   # cheekbone
        upper.append(('ell', (0.27 * s, 3.2, 0.0), (0.15, 0.45, 0.12), 0.0))      # nostril ridge
        upper.append(('cone2', (0.56 * s, 0.9, -0.27), (0.3 * s, 3.3, -0.3), 0.06, 0.04))   # lip ridge
    upper.append(('cone2', (0, 1.7, 0.5), (0, 3.0, 0.17), 0.09, 0.06))           # nasal crest
    upper.append(('cone2', (0, -0.3, 0.42), (0, 1.0, 0.68), 0.27, 0.2))          # occipital crest
    upper.append(('cone2', (0, -0.95, -0.05), (0, 0.25, 0.05), 0.64, 0.62))      # neck junction

    lower = []
    lower.append(('cone', (0, 0.3, -0.6), (0, 3.15, -0.5), 0.5, 0.24, 0.88, 0.58))
    for s in (1, -1):
        lower.append(('cone2', (0.58 * s, 0.2, -0.42), (0.2 * s, 2.9, -0.56), 0.23, 0.12))   # jaw rami
    lower.append(('ell', (0, 3.08, -0.56), (0.2, 0.25, 0.15), 0.0))                         # chin
    lower.append(('ell', (0, 1.1, -0.8), (0.32, 1.2, 0.2), 0.0))                            # throat pouch

    def prim_d(q, pr):
        if pr[0] == 'ell':
            return sd_ellipsoid(q, pr[1], pr[2])
        if pr[0] == 'cone2':
            return sd_round_cone(q, pr[1], pr[2], pr[3], pr[4])
        if pr[0] == 'cone':
            a = np.array(pr[1], np.float32); b = np.array(pr[2], np.float32)
            sx, sz = pr[5], pr[6]
            q2 = q.copy()
            mid = (a + b) / 2
            q2[..., 0] = q[..., 0] / sx
            q2[..., 2] = mid[2] + (q[..., 2] - mid[2]) / sz
            a2 = a.copy(); b2 = b.copy()
            a2[2] = mid[2] + (a[2] - mid[2]) / sz
            b2[2] = mid[2] + (b[2] - mid[2]) / sz
            return sd_round_cone(q2, a2, b2, pr[3], pr[4]) * min(sx, sz)

    def upper_fn(P):
        q = local(P)
        d = None
        for i, pr in enumerate(upper):
            di = prim_d(q, pr)
            k = 0.22 if i < 3 else 0.12
            d = di if d is None else smin(d, di, k)
        # eye sockets
        for s in (1, -1):
            de = np.linalg.norm(q - np.array((0.64 * s, 1.62, 0.27), np.float32), axis=-1) - 0.205
            d = smax(d, -de, 0.05)
            dn = sd_ellipsoid(q, (0.16 * s, 3.46, 0.04), (0.07, 0.12, 0.06))
            d = smax(d, -dn, 0.03)
        # clip along the mouth line in front of the corner
        cw = corner_w(q)
        clip = (mouth_line(q[..., 1]) - q[..., 2]) - (1 - cw) * 5.0
        d = smax(d, clip, 0.015)
        return d * HS

    def lower_fn(P):
        q = local(P)
        d = None
        for pr in lower:
            di = prim_d(q, pr)
            d = di if d is None else smin(d, di, 0.16)
        cw = corner_w(q)
        clip = (q[..., 2] - (mouth_line(q[..., 1]) - 0.018)) - (1 - cw) * 5.0
        d = smax(d, clip, 0.015)
        return d * HS

    lo = W((-1.2, -1.4, -1.3)); hi = W((1.2, 3.9, 1.2))
    blo = np.minimum(lo, hi) - 0.3; bhi = np.maximum(lo, hi) + 0.3
    g.apply(upper_fn, blo, bhi, k=0.25, region=H)
    # jaw: hard union in front, smooth behind the corner (masseter)
    g.apply(lower_fn, blo, bhi, k=0.0, region=J)
    for s in (1, -1):
        c = W((0.62 * s, 0.25, -0.28))
        ell(g, c, (0.26 * HS, 0.42 * HS, 0.32 * HS), 0.12, H)   # masseter joins the corners


def build_body_sdf(h):
    g = Grid((-3.4, -28.0, -0.15), (3.4, 14.6, 16.0), h)
    t = time.time()
    s_head = MID_S[np.argmin(np.abs(MID[:, 1] - 12.6))]
    sculpt_midline(g, 0, s_head + 0.6)
    sculpt_torso_muscles(g)
    sculpt_limbs(g)
    print('body sdf', time.time() - t, g.shape, flush=True)
    return g


def build_head_sdf(h):
    lo = hl((-1.25, -1.6, -1.35)); hi = hl((1.25, 3.95, 1.25))
    g = Grid(np.minimum(lo, hi) - 0.1, np.maximum(lo, hi) + 0.1, h)
    s_from = MID_S[np.argmin(np.abs(MID[:, 1] - 11.4))]
    sculpt_midline(g, s_from, MID_S[-1])
    head_prims(g)
    return g


NECK_CUT_P = hl((0, -1.05, 0))       # plane where the head mesh begins
NECK_CUT_N = normalize(HEAD_F + np.array([0, 0.0, 0.0]))


def cut_plane(g, p0, n, keep_front, offset=0.0, shrink=0.0):
    """keep_front: keep side where (P-p0).n > 0 (head side)."""
    p0 = np.asarray(p0, np.float32); n = np.asarray(n, np.float32)

    def fn(P):
        s = (P - p0) @ n
        return (-(s - offset)) if keep_front else (s - offset)
    g.apply(fn, np.array(g.lo), np.array(g.lo) + np.array(g.shape) * g.h, k=0.0, op='intersect', pad=0)
    if shrink > 0:
        def fn2(P):
            s = (P - p0) @ n
            return np.clip(s / 0.06, 0, 1).astype(np.float32) * shrink
        g.apply(fn2, np.array(g.lo), np.array(g.lo) + np.array(g.shape) * g.h, op='add', pad=0)


# ----------------------------------------------------------------------------
# tube / hard-part mesh helpers
# ----------------------------------------------------------------------------
def tube(path, radii, ring=12, cap_tip=True, cap_base=False, flatten=1.0, up=(0, 0, 1), twist=0.0):
    path = np.asarray(path, float)
    n = len(path)
    T = np.gradient(path, axis=0)
    T /= np.linalg.norm(T, axis=1, keepdims=True)
    # parallel transport
    upv = np.asarray(up, float)
    L0 = np.cross(T[0], upv)
    if np.linalg.norm(L0) < 1e-5:
        L0 = np.cross(T[0], np.array([0, 1.0, 0]))
    L = [normalize(L0)]
    for i in range(1, n):
        l = L[-1] - T[i] * (L[-1] @ T[i])
        L.append(normalize(l))
    L = np.array(L)
    N = np.cross(L, T)
    ang = np.linspace(0, 2 * np.pi, ring, endpoint=False)
    verts = []
    for i in range(n):
        a = ang + twist * i / max(1, n - 1)
        r = radii[i]
        verts.append(path[i] + r * (np.cos(a)[:, None] * L[i] * flatten + np.sin(a)[:, None] * N[i]))
    V = np.concatenate(verts)
    F = []
    for i in range(n - 1):
        for j in range(ring):
            a0 = i * ring + j; a1 = i * ring + (j + 1) % ring
            b0 = a0 + ring; b1 = a1 + ring
            F.append((a0, a1, b1, b0))
    F = [list(f) for f in F]
    if cap_tip:
        tip = len(V)
        V = np.vstack([V, path[-1] + T[-1] * radii[-1] * 0.5])
        for j in range(ring):
            F.append([(n - 1) * ring + j, (n - 1) * ring + (j + 1) % ring, tip])
    if cap_base:
        base = len(V)
        V = np.vstack([V, path[0] - T[0] * radii[0] * 0.3])
        for j in range(ring):
            F.append([(j + 1) % ring, j, base])
    return V, F


class MeshAcc:
    def __init__(self):
        self.V = []; self.F = []; self.n = 0; self.attrs = {}; self.bone_of = []

    def add(self, V, F, **attrs):
        V = np.asarray(V, float)
        self.V.append(V)
        self.F.extend([[i + self.n for i in f] for f in F])
        for k, v in attrs.items():
            self.attrs.setdefault(k, []).append(np.broadcast_to(np.asarray(v, float), (len(V),) + np.shape(v)[1:] if np.ndim(v) > 1 else (len(V),)).copy())
        self.n += len(V)

    def arrays(self):
        V = np.concatenate(self.V)
        attrs = {k: np.concatenate(v) for k, v in self.attrs.items()}
        return V, self.F, attrs


def horn_path(ctrl_local, n=24):
    return catmull(hl(np.asarray(ctrl_local, float)), n)


def build_hard_parts(sk):
    """Horns, dorsal blades, claws, teeth, tail fin. Attr 'kind': 0 horn,1 blade,2 claw,3 tooth."""
    acc = MeshAcc()
    anchor = []        # per-part anchor point (for weights)

    def add_part(V, F, kind, anc, glow=0.0):
        acc.add(V, F, kind=float(kind), glow=float(glow), part=float(len(anchor)))
        anchor.append(np.asarray(anc, float))

    for s in (1, -1):
        # main horns: sweep back, up and out with a slight curl
        ctrl = [(0.42 * s, -0.02, 0.52), (0.62 * s, -0.75, 0.98), (0.88 * s, -1.75, 1.22),
                (1.08 * s, -2.7, 1.08), (1.16 * s, -3.35, 0.72), (1.12 * s, -3.65, 0.42)]
        P = horn_path(ctrl, 34)
        rr = np.linspace(0.27, 0.012, len(P)) * HS
        rr = rr * (1 + 0.06 * np.sin(np.linspace(0, 26 * np.pi, len(P))) * np.linspace(1, 0.2, len(P)))
        V, F = tube(P, rr, ring=16, flatten=0.85)
        add_part(V, F, 0, P[0])
        # secondary cheek horns
        ctrl = [(0.74 * s, 0.12, 0.02), (1.02 * s, -0.55, -0.02), (1.22 * s, -1.3, -0.16), (1.3 * s, -1.85, -0.36)]
        P = horn_path(ctrl, 22)
        V, F = tube(P, np.linspace(0.15, 0.01, len(P)) * HS, ring=12, flatten=0.8)
        add_part(V, F, 0, P[0])
        # brow spikes (small, swept back)
        for i, y in enumerate((1.25, 0.95, 0.65)):
            base = (0.5 * s, y, 0.6 - 0.03 * i)
            ctrl = [base, (0.58 * s, y - 0.3, 0.72), (0.66 * s, y - 0.6, 0.76)]
            P = horn_path(ctrl, 10)
            V, F = tube(P, np.linspace(0.06, 0.006, len(P)) * HS, ring=8)
            add_part(V, F, 0, P[0])
        # jaw-line spikes pointing back/down
        for i, y in enumerate((0.15, 0.55, 0.95, 1.35)):
            base = (0.6 * s - 0.08 * s * i, y, -0.55 - 0.02 * i)
            ctrl = [base, ((0.72 - 0.08 * i) * s, y - 0.35, -0.72), ((0.8 - 0.08 * i) * s, y - 0.7, -0.82)]
            P = horn_path(ctrl, 10)
            V, F = tube(P, np.linspace(0.07 - 0.01 * i, 0.006, len(P)) * HS, ring=8)
            add_part(V, F, 0, P[0])
        # teeth: upper (outside lower jaw), lower (inside upper)
        ys = np.linspace(0.95, 3.25, 11)
        for i, y in enumerate(ys):
            frac = (y - 0.95) / 2.3
            half = 0.6 * (1 - frac) + 0.29 * frac
            ml = mouth_line(y)
            fang = 1.0 + 1.3 * np.exp(-((y - 2.95) / 0.14) ** 2) + 0.6 * np.exp(-((y - 1.6) / 0.12) ** 2)
            L = (0.07 + 0.03 * RNG.random()) * fang
            base = np.array((half * s, y, ml + 0.03))
            tipp = base + np.array((0.01 * s, 0.02, -L - 0.03))
            P = catmull(hl(np.array([base, (base + tipp) / 2 + np.array((0.012 * s, 0.0, 0)), tipp])), 6)
            V, F = tube(P, np.linspace(0.028 * fang ** 0.5, 0.003, 6) * HS, ring=7)
            add_part(V, F, 3, P[0])
            if i < 10:
                yb = y + 0.11
                frac = (yb - 0.95) / 2.3
                halfb = (0.6 * (1 - frac) + 0.29 * frac) * 0.83
                mlb = mouth_line(yb) - 0.018
                Lb = (0.06 + 0.03 * RNG.random()) * (1.0 + 1.1 * np.exp(-((yb - 2.75) / 0.15) ** 2))
                base = np.array((halfb * s, yb, mlb - 0.03))
                tipp = base + np.array((-0.01 * s, 0.015, Lb + 0.03))
                P = catmull(hl(np.array([base, (base + tipp) / 2, tipp])), 6)
                V, F = tube(P, np.linspace(0.024, 0.003, 6) * HS, ring=7)
                add_part(V, F, 3, P[0])
    # nasal horn
    P = horn_path([(0, 2.75, 0.24), (0, 2.65, 0.45), (0, 2.45, 0.58)], 12)
    V, F = tube(P, np.linspace(0.08, 0.006, len(P)) * HS, ring=10, flatten=0.6)
    add_part(V, F, 0, P[0])

    # dorsal blades along the midline (head crest -> tail)
    s_end = MID_S[-1]
    s_positions = []
    s = MID_S[np.argmin(np.abs(MID[:, 1] - (HEAD_O[1] - 0.3)))]
    while s > 0.8:
        s_positions.append(s)
        y = np.interp(s, MID_S, MID[:, 1])
        step = 0.55 if y > 6 else (0.8 if y > -5 else 0.62)
        s -= step
    for s in s_positions:
        i = np.argmin(np.abs(MID_S - s))
        c = MID[i]
        y = c[1]
        T = normalize(MID[min(i + 1, len(MID) - 1), :3] - MID[max(i - 1, 0), :3])
        up = normalize(np.cross(np.array([1.0, 0, 0]), T))
        if 6.0 > y > -5.4:
            top = 0.92 * c[4]       # back: muscles raise the surface, embed less
        else:
            top = 0.9 * c[4]
        # height profile
        if y > 6.5:
            hgt = np.interp(y, [6.5, 9.0, 12.2], [1.05, 0.8, 0.5])
        elif y > -5.4:
            hgt = np.interp(y, [-5.4, -1, 3, 6.5], [0.95, 1.2, 1.45, 1.1])
        else:
            hgt = np.interp(y, [-27, -20, -12, -5.4], [0.2, 0.38, 0.65, 0.95])
        base = c[:3] + up * top
        back = -T
        tipp = base + up * hgt + back * hgt * 0.55
        ctrl = np.array([base - up * 0.15, base + up * hgt * 0.45 + back * hgt * 0.1, tipp])
        P = catmull(ctrl, 10)
        w = 0.32 * hgt + 0.06
        rr = np.linspace(w, 0.008, len(P))
        V, F = tube(P, rr, ring=10, flatten=0.22, up=np.array([1.0, 0, 0]))
        add_part(V, F, 1, base, glow=1.0)
    # tail fin: two leaf blades at the tip, spread sideways + one vertical
    tip_i = np.argmin(np.abs(MID[:, 1] + 25.3))
    c = MID[tip_i][:3]
    T = normalize(MID[tip_i - 3, :3] - MID[tip_i + 3, :3])
    for sdir in (np.array([1.0, 0, 0]), np.array([-1.0, 0, 0])):
        for j, (spread, ln) in enumerate(((0.55, 2.6), (0.85, 1.9), (0.25, 3.0))):
            d = normalize(-T * (1 - spread) + sdir * spread + np.array([0, 0, 0.12]))
            P = catmull(np.array([c, c + d * ln * 0.5 + sdir * 0.15, c + d * ln]), 12)
            rr = 0.32 * np.sin(np.linspace(0.15, np.pi, len(P))) * (ln / 3.0) + 0.01
            V, F = tube(P, rr, ring=10, flatten=0.16, up=np.array([0, 0, 1.0]))
            add_part(V, F, 1, c, glow=1.0)
    # claws on every digit
    for side, sx in (('L', 1.0), ('R', -1.0)):
        m = np.array([sx, 1, 1])
        for nm, tbl in (('d1', FRONT_LEG), ('d2', FRONT_LEG), ('d3', FRONT_LEG), ('d0', FRONT_LEG),
                        ('t1', HIND_LEG), ('t2', HIND_LEG), ('t3', HIND_LEG), ('t0', HIND_LEG)):
            a, b, _, r = tbl[nm]
            a = np.array(a) * m; b = np.array(b) * m
            d = normalize(b - a)
            big = 0.62 if nm[1] != '0' else 0.35
            base = b - d * 0.05
            ctrl = np.array([base, base + d * big * 0.55 + np.array([0, 0, 0.04]),
                             base + d * big * 0.95 + np.array([0, 0, -0.16]) * big / 0.62])
            P = catmull(ctrl, 12)
            V, F = tube(P, np.linspace(r[1] * 1.05, 0.006, len(P)), ring=10, flatten=0.7)
            add_part(V, F, 2, base)
        # wing thumb claw
        w = WING_W * m
        d = normalize(np.array([0.25 * sx, 1.0, 0.1]))
        P = catmull(np.array([w, w + d * 0.55, w + d * 0.95 + np.array([0, 0, -0.25])]), 12)
        V, F = tube(P, np.linspace(0.16, 0.006, len(P)), ring=10, flatten=0.7)
        add_part(V, F, 2, w)
        # small claw at finger tips f1
        tp = np.array(FINGERS['f1'][3]) * m
        d = normalize(tp - np.array(FINGERS['f1'][2]) * m)
        P = catmull(np.array([tp - d * 0.1, tp + d * 0.35, tp + d * 0.55 + np.array([0, -0.1, -0.12])]), 8)
        V, F = tube(P, np.linspace(0.06, 0.004, len(P)), ring=8)
        add_part(V, F, 2, tp)
    V, F, attrs = acc.arrays()
    return V, F, attrs, np.array(anchor)


# ----------------------------------------------------------------------------
# eyes + lids
# ----------------------------------------------------------------------------
def eye_frame(sx):
    m = np.array([sx, 1, 1])
    c = hl(np.array(EYE_C) * m)
    n = normalize(np.array(EYE_N) * m) @ np.stack([HEAD_X, HEAD_F, HEAD_U])
    up = normalize(HEAD_U - n * (HEAD_U @ n))
    x = np.cross(up, n)
    return c, n, up, x


def sphere(c, r, nu=48, nv=32, frame=None):
    u = np.linspace(0, 2 * np.pi, nu, endpoint=False)
    v = np.linspace(0, np.pi, nv)
    V = []
    for vv in v:
        for uu in u:
            V.append((np.sin(vv) * np.cos(uu), np.sin(vv) * np.sin(uu), np.cos(vv)))
    V = np.array(V)
    if frame is not None:
        x, y, z = frame
        V = V[:, 0:1] * x + V[:, 1:2] * y + V[:, 2:3] * z
    V = c + r * V
    F = []
    for i in range(nv - 1):
        for j in range(nu):
            a = i * nu + j; b = i * nu + (j + 1) % nu
            F.append([a, b, b + nu, a + nu])
    return V, F


def build_eyes():
    acc = MeshAcc(); lids = MeshAcc()
    for side, sx in (('L', 1.0), ('R', -1.0)):
        c, n, up, x = eye_frame(sx)
        # eyeball: local z = gaze; store local coords for the iris shader
        V, F = sphere(c, EYE_R, 64, 40, frame=(x, up, n))
        loc = np.stack([(V - c) @ x, (V - c) @ up, (V - c) @ n], -1) / EYE_R
        acc.add(V, F, eyeloc=loc, side=sx)
        # lids: spherical caps, upper covers elevation > 0 of the front hemisphere
        for lid, sgn in (('up', 1.0), ('lo', -1.0)):
            R1 = EYE_R * 1.07
            th = np.linspace(0.0, np.pi * 0.5 + 0.05, 22)        # polar from the lid edge (0) to back
            ph = np.linspace(-np.pi * 0.62, np.pi * 0.62, 30)   # around horizontally
            V = []
            for t in th:
                for p in ph:
                    # direction: start at the horizontal plane (elevation 0) and rotate toward +/- up
                    el = t * sgn
                    d = np.cos(el) * (np.cos(p) * n + np.sin(p) * x) + np.sin(el) * up
                    V.append(c + R1 * d)
            V = np.array(V)
            F = []
            nph = len(ph)
            for i in range(len(th) - 1):
                for j in range(nph - 1):
                    a = i * nph + j
                    f = [a, a + 1, a + 1 + nph, a + nph]
                    F.append(f if sgn > 0 else f[::-1])
            lids.add(V, F, lid=1.0 if lid == 'up' else -1.0, side=sx)
    return acc.arrays(), lids.arrays()


# ----------------------------------------------------------------------------
# wings
# ----------------------------------------------------------------------------
def polyline_sample(pts, n):
    pts = np.asarray(pts, float)
    seg = np.linalg.norm(np.diff(pts, axis=0), axis=1)
    s = np.concatenate([[0], np.cumsum(seg)]) / seg.sum()
    st = np.linspace(0, 1, n)
    return np.stack([np.interp(st, s, pts[:, k]) for k in range(3)], -1), st, s


def coons(C0, C1, D0, D1):
    """C0(s), C1(s) bottom/top curves (ns,*), D0(t), D1(t) left/right (nt,*)."""
    ns, nt = len(C0), len(D0)
    s = np.linspace(0, 1, ns)[:, None, None]
    t = np.linspace(0, 1, nt)[None, :, None]
    P = (1 - t) * C0[:, None] + t * C1[:, None] + (1 - s) * D0[None, :] + s * D1[None, :] \
        - ((1 - s) * (1 - t) * C0[0] + s * (1 - t) * C0[-1] + (1 - s) * t * C1[0] + s * t * C1[-1])
    return P


def grid_faces(ns, nt, off):
    F = []
    for i in range(ns - 1):
        for j in range(nt - 1):
            a = off + i * nt + j
            F.append([a, a + nt, a + nt + 1, a + 1])
    return F


def build_wing(sk, sx):
    """Returns verts, faces, attrs, weights(dense over sk bones) for one wing."""
    side = 'L' if sx > 0 else 'R'
    m = np.array([sx, 1, 1])
    nb = len(sk.names)
    bi = lambda n: sk.idx(n + '.' + side) if (n + '.' + side) in sk.names else sk.idx(n)

    def wvec(pairs):
        w = np.zeros(nb)
        for n, v in pairs:
            w[bi(n)] += v
        return w

    def chain_weights(names, n):
        """weights along a chain of k bones sampled at n points (smooth at joints)."""
        k = len(names)
        out = []
        for u in np.linspace(0, 1, n):
            x = u * k - 0.5
            i0 = int(np.clip(np.floor(x), 0, k - 1)); i1 = min(i0 + 1, k - 1)
            f = np.clip(x - np.floor(x), 0, 1) if 0 <= x <= k - 1 else (0.0 if x < 0 else 1.0)
            f = f * f * (3 - 2 * f)
            if x < 0:
                i0 = i1 = 0
            out.append(wvec([(names[i0], 1 - f), (names[i1], f)]))
        return np.array(out)

    verts, faces, A_memb, A_uv, W = [], [], [], [], []
    off = 0
    K = WING_K * m
    tips = {f: np.array(FINGERS[f][3]) * m for f in FINGERS}
    fpaths = {f: catmull(np.array(FINGERS[f]) * m, 60) for f in FINGERS}
    NS, NT = 44, 26

    def idw(P, spars, p=2.0):
        """membrane weights: inverse-distance blend of the bounding spars' weights."""
        Q = P.reshape(-1, 3)
        num = np.zeros((len(Q), nb)); den = np.zeros(len(Q))
        for pts, wts in spars:
            d = np.linalg.norm(Q[:, None, :] - pts[None, :, :], axis=2)
            j = d.argmin(1)
            dm = d[np.arange(len(Q)), j] + 0.05
            k = 1.0 / dm ** p
            num += k[:, None] * wts[j]
            den += k
        return (num / den[:, None]).reshape(P.shape[:2] + (nb,))

    def add_patch(P, Wt, sector, billow):
        nonlocal off
        ns, nt = P.shape[:2]
        s = np.linspace(0, 1, ns)[:, None]; t = np.linspace(0, 1, nt)[None, :]
        bil = (np.sin(np.pi * t) * np.sin(np.pi * np.clip(s * 1.1, 0, 1)) ** 0.7)
        P = P.copy()
        P[..., 2] -= billow * bil           # slight downward camber at rest
        verts.append(P.reshape(-1, 3))
        uv = np.stack([np.broadcast_to(s, (ns, nt)), np.broadcast_to(t, (ns, nt)),
                       np.full((ns, nt), sector)], -1).reshape(-1, 3)
        A_uv.append(uv)
        A_memb.append(np.ones(ns * nt))
        W.append(Wt.reshape(-1, nb))
        faces.extend(grid_faces(ns, nt, off))
        off += ns * nt

    def scallop(a, b, inward_to, depth, n):
        t = np.linspace(0, 1, n)[:, None]
        L = (1 - t) * a + t * b
        d = normalize(inward_to - (a + b) / 2)
        return L + d * depth * np.sin(np.pi * t) ** 1.2

    order = ['f1', 'f2', 'f3', 'f4']
    for i in range(3):
        fa, fb = order[i], order[i + 1]
        A, _, _ = polyline_sample(fpaths[fa], NS)
        B, _, _ = polyline_sample(fpaths[fb], NS)
        ta, tb = tips[fa], tips[fb]
        Sc = scallop(ta, tb, K, 0.2 * np.linalg.norm(ta - tb), NT)
        Dk = np.repeat(K[None], NT, 0)
        P = coons(A, B, Dk, Sc)
        WA = chain_weights([fa + 'a', fa + 'b', fa + 'c'], NS)
        WB = chain_weights([fb + 'a', fb + 'b', fb + 'c'], NS)
        Wt = idw(P, [(A, WA), (B, WB)])
        add_patch(P, Wt, i + 1, 0.25 * np.linalg.norm(ta - tb) * 0.12)

    # plagiopatagium: corners shoulder, knuckle, f4 tip, hip
    S = WING_S * m; E = WING_E * m; Wr = WING_W * m; H = WING_HIP * m
    arm, _, _ = polyline_sample(catmull(np.array([S, E, Wr, K]), 60), NS)
    f4, _, _ = polyline_sample(fpaths['f4'], 30)
    flank, _, _ = polyline_sample(catmull(np.array([S, np.array((2.05, 2.5, 8.85)) * m,
                                                    np.array((2.1, -1.2, 8.3)) * m, H]), 40), 30)
    trail = scallop(H, tips['f4'], Wr, 0.16 * np.linalg.norm(H - tips['f4']), NS)
    P = coons(arm, trail, flank, f4)
    Warm = chain_weights(['humerus', 'radius', 'wrist'], NS)
    Wf4 = chain_weights(['f4a', 'f4b', 'f4c'], 30)
    tt = np.linspace(0, 1, 30)[:, None]
    Wflank = np.array([wvec([('chest', max(0, 1 - 2 * u)), ('spine2', 1 - abs(2 * u - 1) * 1.0),
                             ('hips', max(0, 2 * u - 1))]) for u in np.linspace(0, 1, 30)])
    Wflank[0] = wvec([('wroot', 0.5), ('humerus', 0.5)])
    ss = np.linspace(0, 1, NS)[:, None]
    Wtrail = (1 - ss) * wvec([('hips', 1)]) + ss * wvec([('f4c', 1)])
    Wt = idw(P, [(arm, Warm), (flank, Wflank), (f4, Wf4)])
    add_patch(P, Wt, 4, 0.5)

    # propatagium: corners shoulder, wrist, neck point
    Nk = WING_NECK * m
    arm2, _, _ = polyline_sample(catmull(np.array([S, E, Wr]), 40), 30)
    front, _, _ = polyline_sample(catmull(np.array([Nk, np.array((4.2, 5.9, 10.2)) * m,
                                                    np.array((8.4, 5.9, 10.55)) * m, Wr]), 40), 30)
    side_l, _, _ = polyline_sample(np.array([S, Nk]), 10)
    P = coons(arm2, front, side_l, np.repeat(Wr[None], 10, 0))
    Warm2 = chain_weights(['humerus', 'radius'], 30)
    Wfront = np.array([wvec([('neck1', max(0, 1 - 4 * u)), ('humerus', min(1, 4 * u) * (1 - u)),
                             ('radius', min(1, 4 * u) * u)]) for u in np.linspace(0, 1, 30)])
    Wside = np.array([(1 - u) * wvec([('humerus', 1)]) + u * wvec([('neck1', 1)]) for u in np.linspace(0, 1, 10)])
    Wt = idw(P, [(arm2, Warm2), (side_l, Wside)])
    add_patch(P, Wt, 0, 0.12)

    # bone tubes: arm with muscle, fingers with knuckles
    bones_V, bones_F, bones_W = [], [], []
    armp = catmull(np.array([np.array((1.3, 4.5, 8.95)) * m, S, E, Wr, K]), 70)
    u = np.linspace(0, 1, len(armp))
    rr = 0.42 * np.ones_like(u)
    rr = np.interp(u, [0, 0.12, 0.3, 0.45, 0.55, 0.9, 1.0], [0.7, 0.78, 0.55, 0.42, 0.36, 0.3, 0.3])
    V, F = tube(armp, rr, ring=18, cap_base=True, cap_tip=True)
    Wc = chain_weights(['wroot', 'humerus', 'radius', 'wrist'], len(armp))
    Wv = np.vstack([np.repeat(Wc, 18, 0), Wc[-1:], Wc[:1]])
    bones_V.append(V); bones_F.append(F); bones_W.append(Wv)
    for f in order:
        p = fpaths[f]
        u = np.linspace(0, 1, len(p))
        rr = 0.2 * (1 - u) ** 0.8 + 0.035
        for kn in (1 / 3, 2 / 3):
            rr = rr * (1 + 0.35 * np.exp(-((u - kn) / 0.025) ** 2))
        rr = rr * (1 + 0.45 * np.exp(-(u / 0.05) ** 2))
        V, F = tube(p, rr, ring=12, cap_tip=True)
        Wc = chain_weights([f + 'a', f + 'b', f + 'c'], len(p))
        Wv = np.vstack([np.repeat(Wc, 12, 0), Wc[-1:]])
        bones_V.append(V); bones_F.append(F); bones_W.append(Wv)
    # thumb
    tp = np.array(WING_BONES['thumb'][1]) * m
    V, F = tube(np.array([Wr, (Wr + tp) / 2, tp]), np.array([0.26, 0.2, 0.15]), ring=12, cap_tip=True)
    bones_V.append(V); bones_F.append(F)
    bones_W.append(np.repeat(wvec([('thumb', 1)])[None], len(V), 0))

    for V, F, Wv in zip(bones_V, bones_F, bones_W):
        verts.append(V)
        faces.extend([[i + off for i in f] for f in F])
        A_memb.append(np.zeros(len(V)))
        A_uv.append(np.zeros((len(V), 3)))
        W.append(Wv)
        off += len(V)
    V = np.concatenate(verts); W = np.concatenate(W)
    W = np.clip(W, 0, None)
    W /= W.sum(1, keepdims=True) + 1e-9
    return V, faces, {'memb': np.concatenate(A_memb), 'muv': np.concatenate(A_uv)}, W


# ----------------------------------------------------------------------------
# skin weights for SDF meshes
# ----------------------------------------------------------------------------
def seg_dist(P, a, b, ra, rb):
    ab = b - a
    t = np.clip(((P - a) @ ab) / (ab @ ab), 0, 1)
    q = a + t[:, None] * ab
    return np.linalg.norm(P - q, axis=1) - (ra + (rb - ra) * t), t


def skin_weights(sk, V, region, tau_scale=0.55, top=4):
    names = sk.names
    nb = len(names)
    usable = [i for i, n in enumerate(names) if sk.deform[i] and not any(
        n.startswith(w) for w in ('wroot', 'humerus', 'radius', 'wrist', 'thumb', 'f1', 'f2', 'f3', 'f4', 'lid'))]
    D = np.full((len(V), nb), 1e3, np.float32)
    R = np.zeros((len(V), nb), np.float32)
    for i in usable:
        r0, r1 = sk.radius[i]
        d, t = seg_dist(V, sk.heads[i], sk.tails[i], r0, r1)
        D[:, i] = d
        R[:, i] = r0 + (r1 - r0) * t
    # region constraints
    jaw = sk.idx('jaw'); head = sk.idx('head'); n6 = sk.idx('neck6')
    isjaw = region == REG['jaw']
    D[isjaw] += 1e3
    D[isjaw, jaw] = 0.0
    D[isjaw, head] = 0.18
    D[~isjaw, jaw] += 1e3
    for side in 'LR':
        # keep legs from grabbing the other leg / torso from grabbing toes wrongly
        for nm in list(FRONT_LEG) + list(HIND_LEG):
            j = sk.idx('%s.%s' % (nm, side))
            other = REG['fl' + ('R' if side == 'L' else 'L')], REG['hl' + ('R' if side == 'L' else 'L')]
            D[np.isin(region, other), j] += 1e3
    dmin = D.min(1, keepdims=True)
    rloc = np.take_along_axis(R, D.argmin(1)[:, None], 1)
    tau = np.maximum(tau_scale * rloc, 0.04)
    Wt = np.exp(-(D - dmin) / tau)
    idx = np.argsort(-Wt, axis=1)[:, :top]
    val = np.take_along_axis(Wt, idx, 1)
    val /= val.sum(1, keepdims=True)
    return idx.astype(np.int16), val.astype(np.float32)


def dense_to_top(W, top=4):
    idx = np.argsort(-W, axis=1)[:, :top]
    val = np.take_along_axis(W, idx, 1)
    val /= val.sum(1, keepdims=True) + 1e-9
    return idx.astype(np.int16), val.astype(np.float32)


def midline_attrs(V, N, region):
    """along (0 head .. 1 tail tip), belly mask, and scale size."""
    from scipy.spatial import cKDTree
    tree = cKDTree(MID[:, :3])
    _, i = tree.query(V)
    along = 1.0 - MID_S[i] / MID_S[-1]
    # local up of midline
    T = np.gradient(MID[:, :3], axis=0); T /= np.linalg.norm(T, axis=1, keepdims=True)
    up = np.cross(np.array([1.0, 0, 0]), T); up /= np.linalg.norm(up, axis=1, keepdims=True)
    belly = np.clip((-(N * up[i]).sum(1) - 0.45) / 0.3, 0, 1)
    onmid = np.isin(region, [REG['torso'], REG['tail'], REG['neck'], REG['jaw']])
    # limit to bodies close to the midline (not legs)
    lat = np.abs(V[:, 0])
    belly = belly * onmid * np.clip((MID[i, 3] * 1.05 - lat + 0.4) / 0.4, 0, 1)
    return along.astype(np.float32), belly.astype(np.float32)


def vertex_normals(V, F):
    F = np.asarray(F)
    N = np.zeros_like(V)
    fn = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]])
    for k in range(3):
        np.add.at(N, F[:, k], fn)
    return N / (np.linalg.norm(N, axis=1, keepdims=True) + 1e-12)


def main(h_body=0.04, h_head=0.012):
    os.makedirs(OUT, exist_ok=True)
    t0 = time.time()
    sk = build_skeleton()
    # --- body
    g = build_body_sdf(h_body)
    cut_plane(g, NECK_CUT_P, NECK_CUT_N, keep_front=False, offset=0.12, shrink=0.012)
    Vb, Fb, Rb = g.mesh()
    del g
    print('body mesh', len(Vb), len(Fb), time.time() - t0, flush=True)
    # --- head
    g = build_head_sdf(h_head)
    cut_plane(g, NECK_CUT_P, NECK_CUT_N, keep_front=True, offset=0.0)
    Vh, Fh, Rh = g.mesh()
    del g
    print('head mesh', len(Vh), len(Fh), time.time() - t0, flush=True)
    hard_V, hard_F, hard_A, anchors = build_hard_parts(sk)
    (eye_V, eye_F, eye_A), (lid_V, lid_F, lid_A) = build_eyes()
    wings = [build_wing(sk, 1.0), build_wing(sk, -1.0)]
    np.savez_compressed(os.path.join(OUT, 'dragon_raw.npz'),
                        Vb=Vb, Fb=Fb, Rb=Rb, Vh=Vh, Fh=Fh, Rh=Rh)
    import pickle
    with open(os.path.join(OUT, 'dragon_parts.pkl'), 'wb') as f:
        pickle.dump(dict(sk=sk.__dict__, hard=(hard_V, hard_F, hard_A, anchors),
                         eyes=(eye_V, eye_F, eye_A), lids=(lid_V, lid_F, lid_A),
                         wings=wings, MID=MID, MID_S=MID_S,
                         head_frame=(HEAD_O, HEAD_X, HEAD_F, HEAD_U)), f)
    print('done', time.time() - t0)


if __name__ == '__main__':
    main()
