"""Dragon pose specs (curves, IK targets, wing aims) -> pose-bone quaternions.

Coordinates are *dragon space* (armature space, rest pose faces +Y, ground
z = 0).  Neck curves are given in the chest frame (origin = chest tail,
axes = world axes carried by the chest's rotation); tail curves in the hips
frame (origin = hips head).  Leg targets are in dragon space unless
`legs_space == 'body'`.
"""
import copy
import numpy as np
from anim_rig import (Pose, RigRest, nrm, euler_xyz, frame_from, catmull, solve_curve_chain,
                      two_bone_ik, aim, mirror_vec, slerp_frames, axis_angle, quat_to_mat, mat_to_quat)

NECK = ['neck%d' % i for i in range(1, 7)]
TAIL = ['tail%d' % i for i in range(1, 14)]
FINGERS = ['f1', 'f2', 'f3', 'f4']
DIGITS_F = ['d1', 'd2', 'd3', 'd0']
DIGITS_H = ['t1', 't2', 't3', 't0']


def lerp(a, b, t):
    return a + (b - a) * t


class Spec(dict):
    """dict with keys:
    root (3,), torso {bone: euler}, neck [pts], head (fwd, up, space), jaw deg, lids (up_deg, lo_deg),
    tail [pts], legs {'fl.L': (W, P, pole), 'hl.L': (A, B, pole)}, legs_space,
    digits {'fl': curl_deg, 'hl': curl_deg}, wings {'L': {bone: (dir, up)}, 'R': ...},
    fingers_bend {'f1': deg ...}, breathe (scale)
    """

    def copy(self):
        return Spec(copy.deepcopy(dict(self)))


def body_delta(pose, rest, b):
    return pose.Rp[b] @ rest.R[b].T


def solve(rest, spec):
    P = Pose(rest, root_loc=spec.get('root', (0, 0, 0)))
    I3 = np.eye(3)
    P.set_local('root', I3)
    # torso chain (local Euler)
    for b in ('hips', 'spine1', 'spine2', 'chest'):
        P.set_local(b, euler_xyz(spec.get('torso', {}).get(b, (0, 0, 0))))
    Bc = body_delta(P, rest, 'chest')
    Bh = body_delta(P, rest, 'hips')
    # neck
    o = P.tail('chest')
    pts = np.array([o + Bc @ np.asarray(p, float) for p in spec['neck']])
    curve = catmull(pts, 120)
    solve_curve_chain(P, NECK, curve, up0=P.Rp['chest'][:, 2])
    # head
    fwd, up, space = spec['head']
    if space == 'body':
        fwd = Bc @ np.asarray(fwd, float); up = Bc @ np.asarray(up, float)
    aim(P, 'head', fwd, up)
    P.set_local('jaw', euler_xyz((-spec.get('jaw', 0.0), 0, 0)))
    lu, ll = spec.get('lids', (0.0, 0.0))
    for s in 'LR':
        P.set_local('lid_up.' + s, euler_xyz((lu, 0, 0)))
        P.set_local('lid_lo.' + s, euler_xyz((-ll, 0, 0)))
    # tail
    o = P.head_pos('tail1')
    pts = np.array([o + Bh @ np.asarray(p, float) for p in spec['tail']])
    curve = catmull(pts, 160)
    solve_curve_chain(P, TAIL, curve, up0=P.Rp['hips'][:, 2])
    # legs
    legs = spec['legs']
    lsp = spec.get('legs_space', 'arm')
    for side, sx in (('L', 1.0), ('R', -1.0)):
        def tr(v, frame):
            v = np.asarray(v, float)
            if sx < 0:
                v = mirror_vec(v)
            if lsp == 'body':
                B = Bc if frame == 'c' else Bh
                base = P.tail('chest') if frame == 'c' else P.head_pos('hips')
                return base + B @ v
            return v

        def trd(v, frame):
            v = np.asarray(v, float)
            if sx < 0:
                v = mirror_vec(v)
            if lsp == 'body':
                return (Bc if frame == 'c' else Bh) @ v
            return v
        W, Pp, pole = legs['fl']
        W, Pp, pole = tr(W, 'c'), tr(Pp, 'c'), trd(pole, 'c')
        two_bone_ik(P, 'upperarm.' + side, 'forearm.' + side, W, pole, up_hint=-nrm(pole))
        aim(P, 'hand.' + side, Pp - P.head_pos('hand.' + side), trd((0, 0, 1), 'c'))
        A, Bp, pole = legs['hl']
        A, Bp, pole = tr(A, 'h'), tr(Bp, 'h'), trd(pole, 'h')
        two_bone_ik(P, 'thigh.' + side, 'shin.' + side, A, pole)
        aim(P, 'foot.' + side, Bp - P.head_pos('foot.' + side), trd((0, 0, 1), 'h'))
        # digits: rest direction carried by the body yaw, flattened onto the ground (or curled)
        yaw = Bh if lsp == 'body' else spec.get('ground_frame', np.eye(3))
        for dset, parent, key in ((DIGITS_F, 'hand.', 'fl'), (DIGITS_H, 'foot.', 'hl')):
            curl = spec.get('digits', {}).get(key, None)
            for d in dset:
                b = d + '.' + side
                rd = rest.R[b][:, 1]
                if curl is None:
                    dd = yaw @ rd
                    dd = nrm(np.array([dd[0], dd[1], 0.0]) * 1.0 + np.array([0, 0, -0.12]))
                    aim(P, b, dd, np.array([0, 0, 1.0]))
                else:
                    P.set_local(b, euler_xyz((curl, 0, 0)))
    # wings
    for side, sx in (('L', 1.0), ('R', -1.0)):
        wing = spec['wings_R'] if (sx < 0 and 'wings_R' in spec) else spec['wings']
        def wd(v):
            v = np.asarray(v, float)
            return Bc @ (mirror_vec(v) if sx < 0 else v)
        order = ['wroot', 'humerus', 'radius', 'wrist', 'thumb']
        for b in order:
            if b in wing:
                d, u = wing[b]
                aim(P, b + '.' + side, wd(d), wd(u))
            else:
                P.set_local(b + '.' + side, np.eye(3))
        for f in FINGERS:
            d, u, bend = wing[f]
            d = wd(d); u = wd(u)
            aim(P, f + 'a.' + side, d, u)
            bend_r = np.radians(bend) * (1 if sx > 0 else -1)
            for k, seg in enumerate('bc'):
                Rb = axis_angle(u, -bend_r * (k + 1)) @ frame_from(d, u)
                P.set_world(f + seg + '.' + side, Rb)
    return P


# ---------------------------------------------------------------------------
# key poses
# ---------------------------------------------------------------------------
REST_NECK = [(0, 0, 0), (0, 1.15, 1.35), (0, 2.2, 2.7), (0, 3.25, 3.9), (0, 4.3, 4.9), (0, 5.3, 5.5), (0, 6.2, 5.75)]
REST_TAIL = [(0, 0, 0), (0, -3.5, -0.85), (0, -7.0, -1.9), (0, -11, -2.9), (0, -15, -3.6), (0, -19, -4.3), (0, -22.5, -4.9)]

WING_SPREAD = {
    'wroot': ((0.85, -0.34, 0.45), (0, 0, 1)),
    'humerus': ((0.97, -0.22, 0.14), (0, 0, 1)),
    'radius': ((0.94, 0.22, 0.08), (0, 0, 1)),
    'wrist': ((0.97, -0.24, 0.0), (0, 0, 1)),
    'f1': ((0.94, -0.33, -0.04), (0, 0, 1), 4),
    'f2': ((0.7, -0.71, -0.04), (0, 0, 1), 3),
    'f3': ((0.38, -0.92, -0.04), (0, 0, 1), 2),
    'f4': ((0.13, -0.99, -0.04), (0, 0, 1), 1),
}

WING_FOLDED = {
    'wroot': ((0.8, -0.3, 0.3), (0, 0, 1)),
    'humerus': ((0.14, -0.86, -0.49), (0.95, 0.0, 0.3)),
    'radius': ((0.06, 0.97, 0.24), (1, 0, 0.05)),
    'wrist': ((0.03, -0.75, -0.66), (1, 0, 0)),
    'f1': ((-0.02, -0.995, -0.06), (1, 0, 0), 0),
    'f2': ((-0.02, -0.985, -0.17), (1, 0, 0), 0),
    'f3': ((-0.02, -0.96, -0.28), (1, 0, 0), 0),
    'f4': ((-0.02, -0.93, -0.37), (1, 0, 0), 0),
}


def stand_spec():
    return Spec(
        root=(0, 0, 0), torso={},
        neck=REST_NECK, head=((0, 0.99, -0.12), (0, 0.12, 0.99), 'body'), jaw=0, lids=(70, 25),
        tail=REST_TAIL,
        legs={'fl': ((2.15, 4.55, 1.0), (2.15, 5.35, 0.36), (0, -1, 0.2)),
              'hl': ((2.05, -5.05, 1.75), (2.05, -4.3, 0.36), (0, 1, 0.1))},
        legs_space='arm', wings=WING_SPREAD,
    )


def sleep_spec():
    return Spec(
        root=(0, 0, -4.45), torso={'hips': (0, 0, 3), 'spine1': (0, 0, -2), 'chest': (-3, 0, -3)},
        neck=[(0, 0, 0), (-0.3, 1.6, -0.9), (-1.3, 3.0, -2.3), (-3.0, 3.7, -3.0), (-4.8, 3.0, -3.15),
              (-5.9, 1.2, -3.15)],
        head=((-0.42, -0.9, -0.08), (0, 0, 1), 'arm'), jaw=0, lids=(0, 0),
        tail=[(0, 0, 0), (0.2, -3.0, -0.9), (1.5, -6.5, -1.3), (4.5, -8.5, -1.6), (7.5, -7.0, -1.8),
              (8.8, -3.0, -1.95), (8.2, 1.5, -2.1), (6.0, 5.5, -2.2), (3.0, 8.0, -2.3)],
        legs={'fl': ((2.2, 4.6, 0.45), (2.2, 5.6, 0.32), (0.1, -1, -0.5)),
              'hl': ((2.6, -5.2, 0.5), (2.6, -3.7, 0.33), (0.3, 1, 0.2))},
        legs_space='arm', wings=WING_FOLDED,
    )


def wing_xform(base, R, finger_bend=None, fan=1.0):
    """Rotate every aim of a wing pose by R (3x3); optionally scale finger fan."""
    out = {}
    f1 = np.asarray(base['f1'][0], float)
    for k, v in base.items():
        d, u = np.asarray(v[0], float), np.asarray(v[1], float)
        if k in FINGERS and fan != 1.0:
            # fan fingers toward f1 (fan<1 closes the wing)
            ang = np.arccos(np.clip(nrm(d) @ nrm(f1), -1, 1))
            ax = np.cross(f1, d)
            if np.linalg.norm(ax) > 1e-6:
                d = axis_angle(ax, -ang * (1 - fan)) @ d
        d = R @ d; u = R @ u
        if k in FINGERS:
            out[k] = (tuple(d), tuple(u), finger_bend[k] if finger_bend else v[2])
        else:
            out[k] = (tuple(d), tuple(u))
    return out


def rot_y(deg):   # positive raises an L wing (rotation about -Y)
    return axis_angle((0, -1, 0), np.radians(deg))


def rot_z(deg):   # positive sweeps an L wing forward
    return axis_angle((0, 0, 1), np.radians(deg))


def rot_x(deg):
    return axis_angle((1, 0, 0), np.radians(deg))


WING_UP = wing_xform(WING_SPREAD, rot_z(12) @ rot_y(62) @ rot_x(8), fan=1.05)
WING_HIGH = wing_xform(WING_SPREAD, rot_z(4) @ rot_y(78), fan=0.8)
WING_DOWN = wing_xform(WING_SPREAD, rot_z(-6) @ rot_y(-38) @ rot_x(-6), fan=1.0)
WING_GLIDE = wing_xform(WING_SPREAD, rot_y(8) @ rot_x(4), fan=1.0)


def stand_alert_spec():
    s = stand_spec()
    s.update(root=(0, 0, -0.6), torso={'hips': (-3, 0, 0), 'chest': (7, 0, 0)},
             neck=[(0, 0, 0), (0, 1.2, 1.6), (0, 2.0, 3.3), (0, 2.6, 5.0), (0, 3.4, 6.4), (0, 4.4, 7.3)],
             head=((0, 0.62, 0.78), (0, -0.78, 0.62), 'body'), lids=(75, 28),
             tail=[(0, 0, 0), (0, -3.5, -0.6), (0.8, -7, -1.4), (1.8, -11, -2.2), (1.5, -15, -3.0),
                   (0, -19, -3.8), (-1.5, -22.5, -4.3)],
             legs={'fl': ((2.25, 4.8, 0.95), (2.25, 5.7, 0.33), (0, -1, 0.2)),
                   'hl': ((2.1, -5.2, 1.6), (2.1, -4.4, 0.33), (0, 1, 0.1))},
             wings=WING_FOLDED)
    return s


def roar_spec():
    s = stand_alert_spec()
    s.update(torso={'hips': (-4, 0, 0), 'spine1': (2, 0, 0), 'chest': (10, 0, 0)},
             neck=[(0, 0, 0), (0, 1.0, 1.7), (0, 1.9, 3.5), (0, 2.9, 5.1), (0, 4.1, 6.3), (0, 5.4, 7.0)],
             head=((0, 0.55, 0.83), (0, -0.83, 0.55), 'body'), jaw=38, wings=WING_UP)
    return s


def crouch_spec():
    s = stand_alert_spec()
    s.update(root=(0, 0, -2.9), torso={'hips': (6, 0, 0), 'spine1': (-3, 0, 0), 'chest': (-6, 0, 0)},
             neck=[(0, 0, 0), (0, 1.5, 0.8), (0, 2.9, 1.9), (0, 4.0, 3.2), (0, 5.0, 4.4), (0, 5.8, 5.2)],
             head=((0, 0.45, 0.89), (0, -0.89, 0.45), 'body'), jaw=6,
             tail=[(0, 0, 0), (0, -3.5, -1.2), (0.5, -7, -2.4), (1.0, -11, -3.0), (0.6, -15, -3.4),
                   (-0.4, -19, -3.6), (-1.2, -22.5, -3.6)],
             legs={'fl': ((2.3, 5.9, 0.9), (2.3, 6.8, 0.33), (0, -1, 0.3)),
                   'hl': ((2.2, -5.6, 1.2), (2.2, -4.5, 0.33), (0, 1, 0.1))},
             wings=WING_HIGH)
    return s


def flight_spec(wing=None):
    return Spec(
        root=(0, 0, 0), torso={'hips': (2, 0, 0)},
        neck=[(0, 0, 0), (0, 1.6, 0.7), (0, 3.2, 1.3), (0, 4.8, 1.7), (0, 6.4, 2.0), (0, 8.0, 2.1)],
        head=((0, 0.99, -0.12), (0, 0.12, 0.99), 'body'), jaw=0, lids=(75, 28),
        tail=[(0, 0, 0), (0, -4, -0.3), (0, -8, -0.45), (0, -12, -0.4), (0, -16, -0.25), (0, -20, -0.1),
              (0, -23, 0.1)],
        legs={'fl': ((1.7, -1.6, -4.3), (1.6, -0.7, -4.65), (0, -1, -0.2)),
              'hl': ((2.0, -4.6, -3.3), (2.0, -6.0, -3.8), (0, 1, 0))},
        legs_space='body', digits={'fl': 35, 'hl': -25},
        wings=wing or WING_DOWN)


def flight_up_spec():
    return flight_spec(WING_UP)
