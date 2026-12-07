"""Target-based pose solver for the dragon rig (pure numpy).

A frame is described by a *spec* (see `DragonSpec`): torso Euler offsets,
a neck curve and a tail curve (in the chest / hips frames), a head aim,
IK targets for the four feet, and aim frames for every wing bone.  `solve`
turns the spec into Blender pose-bone basis quaternions.
"""
import math
import numpy as np


# ---------------------------------------------------------------------------
# small linear-algebra helpers
# ---------------------------------------------------------------------------
def nrm(v):
    v = np.asarray(v, float)
    n = np.linalg.norm(v)
    return v / n if n > 1e-12 else v


def euler_xyz(deg):
    x, y, z = [math.radians(a) for a in deg]
    cx, sx, cy, sy, cz, sz = math.cos(x), math.sin(x), math.cos(y), math.sin(y), math.cos(z), math.sin(z)
    Rx = np.array([[1, 0, 0], [0, cx, -sx], [0, sx, cx]])
    Ry = np.array([[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]])
    Rz = np.array([[cz, -sz, 0], [sz, cz, 0], [0, 0, 1]])
    return Rz @ Ry @ Rx


def axis_angle(axis, ang):
    a = nrm(axis)
    x, y, z = a
    c, s = math.cos(ang), math.sin(ang)
    C = 1 - c
    return np.array([[c + x * x * C, x * y * C - z * s, x * z * C + y * s],
                     [y * x * C + z * s, c + y * y * C, y * z * C - x * s],
                     [z * x * C - y * s, z * y * C + x * s, c + z * z * C]])


def mat_to_quat(R):
    """3x3 rotation -> (w, x, y, z)."""
    m = R
    t = m[0, 0] + m[1, 1] + m[2, 2]
    if t > 0:
        s = math.sqrt(t + 1.0) * 2
        w = 0.25 * s
        x = (m[2, 1] - m[1, 2]) / s
        y = (m[0, 2] - m[2, 0]) / s
        z = (m[1, 0] - m[0, 1]) / s
    elif m[0, 0] > m[1, 1] and m[0, 0] > m[2, 2]:
        s = math.sqrt(1.0 + m[0, 0] - m[1, 1] - m[2, 2]) * 2
        w = (m[2, 1] - m[1, 2]) / s
        x = 0.25 * s
        y = (m[0, 1] + m[1, 0]) / s
        z = (m[0, 2] + m[2, 0]) / s
    elif m[1, 1] > m[2, 2]:
        s = math.sqrt(1.0 + m[1, 1] - m[0, 0] - m[2, 2]) * 2
        w = (m[0, 2] - m[2, 0]) / s
        x = (m[0, 1] + m[1, 0]) / s
        y = 0.25 * s
        z = (m[1, 2] + m[2, 1]) / s
    else:
        s = math.sqrt(1.0 + m[2, 2] - m[0, 0] - m[1, 1]) * 2
        w = (m[1, 0] - m[0, 1]) / s
        x = (m[0, 2] + m[2, 0]) / s
        y = (m[1, 2] + m[2, 1]) / s
        z = 0.25 * s
    q = np.array([w, x, y, z])
    return q / np.linalg.norm(q)


def quat_to_mat(q):
    w, x, y, z = q / np.linalg.norm(q)
    return np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
                     [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                     [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])


def frame_from(d, up):
    """columns (x, y=d, z=up') right handed."""
    y = nrm(d)
    z = np.asarray(up, float) - y * (np.dot(up, y))
    if np.linalg.norm(z) < 1e-6:
        z = np.cross(y, [1.0, 0, 0]) if abs(y[0]) < 0.9 else np.cross(y, [0, 1.0, 0])
    z = nrm(z)
    x = np.cross(y, z)
    return np.stack([x, y, z], 1)


def slerp_frames(frames_w):
    """weighted blend of rotation matrices via quaternion nlerp."""
    acc = np.zeros(4); ref = None
    for R, w in frames_w:
        q = mat_to_quat(R)
        if ref is None:
            ref = q
        if q @ ref < 0:
            q = -q
        acc += w * q
    return quat_to_mat(acc / np.linalg.norm(acc))


def resample_polyline(P, n):
    P = np.asarray(P, float)
    seg = np.linalg.norm(np.diff(P, axis=0), axis=1)
    s = np.concatenate([[0], np.cumsum(seg)])
    st = np.linspace(0, s[-1], n)
    return np.stack([np.interp(st, s, P[:, k]) for k in range(3)], -1)


def catmull(points, n=80):
    P = np.asarray(points, float)
    P = np.vstack([2 * P[0] - P[1], P, 2 * P[-1] - P[-2]])
    out = []
    for i in range(1, len(P) - 2):
        p0, p1, p2, p3 = P[i - 1], P[i], P[i + 1], P[i + 2]
        for t in np.linspace(0, 1, 16, endpoint=False):
            t2, t3 = t * t, t * t * t
            out.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
                              (-p0 + 3 * p1 - 3 * p2 + p3) * t3))
    out.append(P[-2])
    return resample_polyline(np.array(out), n)


# ---------------------------------------------------------------------------
# rig description (rest matrices extracted from the .blend)
# ---------------------------------------------------------------------------
class RigRest:
    def __init__(self, data):
        self.names = list(data['names'])
        self.parent = dict(zip(self.names, data['parents']))
        self.M = {n: np.array(m) for n, m in zip(self.names, data['matrices'])}   # 4x4 armature space
        self.length = {n: float(l) for n, l in zip(self.names, data['lengths'])}
        self.R = {n: self.M[n][:3, :3] for n in self.names}
        self.head = {n: self.M[n][:3, 3] for n in self.names}

    @staticmethod
    def from_blender(rig):
        names = [b.name for b in rig.data.bones]
        return RigRest(dict(names=names,
                            parents=[b.parent.name if b.parent else '' for b in rig.data.bones],
                            matrices=[np.array(b.matrix_local) for b in rig.data.bones],
                            lengths=[b.length for b in rig.data.bones]))


class Pose:
    """Accumulates posed armature-space rotations/positions bone by bone."""

    def __init__(self, rest, root_loc=(0, 0, 0)):
        self.rest = rest
        self.Rp = {}      # posed rotation (armature space)
        self.Hp = {}      # posed head position
        self.basis = {}   # local quaternion
        self.root_loc = np.asarray(root_loc, float)

    def head_pos(self, b):
        p = self.rest.parent[b]
        if not p:
            return self.rest.head[b] + self.root_loc if b == 'root' else self.rest.head[b]
        # child head follows the parent's posed transform
        Mp_rest = self.rest.M[p]
        local = np.linalg.inv(Mp_rest) @ np.append(self.rest.head[b], 1.0)
        return self.Hp[p] + self.Rp[p] @ local[:3]

    def set_world(self, b, Rdes):
        """Set bone b's armature-space rotation."""
        p = self.rest.parent[b]
        Rr = self.rest.R[b]
        if p:
            Rbasis = Rr.T @ self.rest.R[p] @ self.Rp[p].T @ Rdes
        else:
            Rbasis = Rr.T @ Rdes
        self.Hp[b] = self.head_pos(b)
        self.Rp[b] = Rdes
        self.basis[b] = mat_to_quat(Rbasis)

    def set_local(self, b, Rlocal):
        p = self.rest.parent[b]
        Rr = self.rest.R[b]
        if p:
            Rdes = self.Rp[p] @ self.rest.R[p].T @ Rr @ Rlocal
        else:
            Rdes = Rr @ Rlocal
        self.set_world(b, Rdes)

    def tail(self, b):
        return self.Hp[b] + self.Rp[b] @ np.array([0, self.rest.length[b], 0])

    def to_local(self, b, v):
        return self.Rp[b].T @ v

    def to_world_dir(self, b, v):
        return self.Rp[b] @ np.asarray(v, float)

    def to_world_pt(self, b, p):
        return self.Hp[b] + self.Rp[b] @ np.asarray(p, float)


# ---------------------------------------------------------------------------
# chain solvers
# ---------------------------------------------------------------------------
# Temporal coherence for solve_curve_chain while baking an animation: maps a chain
# to the arc length at which each bone met the curve on the previous frame.  Where a
# tightly curled curve offers several points at the bone's length, the one nearest
# to last frame's is taken, so the chain cannot flip between branches from one
# frame to the next.  None = off (single poses, first frame of a bake).
COHERENCE = None


def solve_curve_chain(pose, bones, curve, up0, twist=None):
    """Spline IK: place `bones` along polyline `curve` (armature space)."""
    C = resample_polyline(curve, 400)
    S = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(C, axis=0), axis=1))])
    key = tuple(bones)
    prev = COHERENCE.get(key) if COHERENCE is not None else None
    used = []
    up = np.asarray(up0, float)
    j = pose.head_pos(bones[0])
    ci = 0
    exhausted = False
    for k, b in enumerate(bones):
        L = pose.rest.length[b]
        # first curve point at distance >= L from joint, searching forward.  Once the
        # curve has run out, the rest of the chain continues along its end tangent
        # (searching again from the old index would fold the chain back on itself).
        d = np.linalg.norm(C[ci:] - j, axis=1)
        hit = np.where(d >= L)[0] if not exhausted else np.zeros(0, int)
        if len(hit) and prev is not None and prev[k] is not None:
            # every forward crossing of the sphere |p - j| = L; keep the one closest to last frame
            cr = np.where((d[:-1] < L) & (d[1:] >= L))[0] + 1
            cr = np.concatenate([[hit[0]], cr])
            hit = np.array([cr[np.argmin(np.abs(S[ci + cr] - prev[k]))]])
        if len(hit):
            ci = ci + hit[0]
            used.append(S[ci])
            target = C[ci]
            # refine: interpolate between previous point and hit
            if ci > 0:
                a, bpt = C[ci - 1], C[ci]
                da, db = np.linalg.norm(a - j), np.linalg.norm(bpt - j)
                f = (L - da) / max(db - da, 1e-9)
                target = a + (bpt - a) * np.clip(f, 0, 1)
            dvec = target - j
        else:
            used.append(None)
            exhausted = True
            dvec = C[-1] - C[-2] if len(C) > 1 else np.array([0, 1.0, 0])
        dvec = nrm(dvec)
        Rf = frame_from(dvec, up)
        if twist is not None:
            Rf = Rf @ np.array(euler_xyz((0, twist[k], 0)))
        pose.set_world(b, Rf)
        up = Rf[:, 2]
        j = pose.tail(b)
    if COHERENCE is not None:
        COHERENCE[key] = used


def two_bone_ik(pose, b1, b2, target, pole, up_hint=None):
    """Place b1,b2 so that b2's tail reaches target, bending toward pole."""
    A = pose.head_pos(b1)
    L1, L2 = pose.rest.length[b1], pose.rest.length[b2]
    T = np.asarray(target, float)
    dv = T - A
    D = np.linalg.norm(dv)
    D = np.clip(D, abs(L1 - L2) + 1e-3, L1 + L2 - 1e-3)
    dn = nrm(dv)
    # angle at A
    cosA = (L1 * L1 + D * D - L2 * L2) / (2 * L1 * D)
    angA = math.acos(np.clip(cosA, -1, 1))
    pole_dir = np.asarray(pole, float) - dn * np.dot(pole, dn)
    pole_dir = nrm(pole_dir)
    d1 = nrm(dn * math.cos(angA) + pole_dir * math.sin(angA))
    K = A + d1 * L1
    T2 = A + dn * D
    d2 = nrm(T2 - K)
    # bone 'up' (local Z): for legs rolled forward -> use the pole direction
    up1 = pole_dir if up_hint is None else up_hint
    pose.set_world(b1, frame_from(d1, up1 - d1 * np.dot(up1, d1) + 1e-6 * pole_dir))
    pose.set_world(b2, frame_from(d2, up1))
    return K


def aim(pose, b, d, up):
    pose.set_world(b, frame_from(d, up))


def mirror_vec(v):
    v = np.array(v, float)
    v[0] = -v[0]
    return v
