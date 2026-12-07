"""The dragon's performance over the 60 s timeline.

Key poses (dragon_pose specs) are converted to a canonical, blendable form,
eased between, and layered with procedural motion: breathing, heartbeat
pulses, tail and neck follow-through, head saccades, asymmetric wing unfurl,
wing-beat cycles (fast downstroke, folded recovery), launch dynamics and the
flight path.  `bake(rest)` solves every frame (pure numpy) and returns bone
quaternions + the armature's world transform + reference points used by the
cameras and the debris simulation.
"""
import math
import numpy as np
import dragon_pose as dp
import anim_rig
from anim_rig import nrm, resample_polyline, axis_angle, euler_xyz, mat_to_quat

FPS = 24
NFRAMES = 60 * FPS
NN, NT = 8, 12
TORSO = ('hips', 'spine1', 'spine2', 'chest')
WB = ('wroot', 'humerus', 'radius', 'wrist', 'f1', 'f2', 'f3', 'f4')
HOME = np.array([0.3, -19.5, 0.0])       # where the dragon sleeps / stands inside the nave
SKY_Z = 3000.0


# ---------------------------------------------------------------------------
# canonical pose representation
# ---------------------------------------------------------------------------
def wing_arr(w):
    a = np.zeros((len(WB), 7))
    for i, b in enumerate(WB):
        v = w[b]
        a[i, 0:3] = nrm(np.asarray(v[0], float)); a[i, 3:6] = nrm(np.asarray(v[1], float))
        a[i, 6] = v[2] if len(v) > 2 else 0.0
    return a


def wing_dict(a):
    out = {}
    for i, b in enumerate(WB):
        if b.startswith('f'):
            out[b] = (a[i, 0:3], a[i, 3:6], a[i, 6])
        else:
            out[b] = (a[i, 0:3], a[i, 3:6])
    return out


def canon(rest, spec):
    P = dp.solve(rest, spec)
    c = {}
    c['root'] = np.array(spec.get('root', (0, 0, 0)), float)
    c['torso'] = np.array([spec.get('torso', {}).get(b, (0, 0, 0)) for b in TORSO], float)
    c['neck'] = resample_polyline(spec['neck'], NN)
    c['tail'] = resample_polyline(spec['tail'], NT)
    R = P.Rp['head']
    c['hf'] = R[:, 1].copy(); c['hu'] = R[:, 2].copy()
    c['jaw'] = np.array(float(spec.get('jaw', 0.0)))
    c['lids'] = np.array(spec.get('lids', (0.0, 0.0)), float)
    legs = spec['legs']
    if spec.get('legs_space', 'arm') == 'body':
        Bc = P.Rp['chest'] @ rest.R['chest'].T
        Bh = P.Rp['hips'] @ rest.R['hips'].T
        oc = P.tail('chest'); oh = P.head_pos('hips')
        W, Pp, pole = [np.asarray(v, float) for v in legs['fl']]
        A, B, poleh = [np.asarray(v, float) for v in legs['hl']]
        fl = (oc + Bc @ W, oc + Bc @ Pp, Bc @ pole)
        hl = (oh + Bh @ A, oh + Bh @ B, Bh @ poleh)
    else:
        fl, hl = legs['fl'], legs['hl']
    c['fl'] = np.array(fl, float); c['hl'] = np.array(hl, float)
    d = spec.get('digits', {})
    c['dig'] = np.array([d.get('fl', np.nan), d.get('hl', np.nan)], float)
    c['wL'] = wing_arr(spec['wings'])
    c['wR'] = wing_arr(spec.get('wings_R', spec['wings']))
    return c


def _nlerp_rows(a, b, t):
    v = a + (b - a) * t
    return v / (np.linalg.norm(v, axis=-1, keepdims=True) + 1e-9)


def blend_w(a, b, t):
    out = a + (b - a) * t
    out[:, 0:3] = _nlerp_rows(a[:, 0:3], b[:, 0:3], t)
    out[:, 3:6] = _nlerp_rows(a[:, 3:6], b[:, 3:6], t)
    return out


def blend(c1, c2, t):
    c = {}
    for k in c1:
        a, b = c1[k], c2[k]
        if k in ('hf', 'hu'):
            c[k] = _nlerp_rows(a, b, t)
        elif k in ('wL', 'wR'):
            c[k] = blend_w(a, b, t)
        elif k == 'dig':
            out = np.where(np.isfinite(a) & np.isfinite(b), a + (b - a) * t, a if t < 0.5 else b)
            c[k] = out
        else:
            c[k] = a + (b - a) * t
    return c


def to_spec(c):
    dig = {}
    if np.isfinite(c['dig'][0]):
        dig['fl'] = float(c['dig'][0])
    if np.isfinite(c['dig'][1]):
        dig['hl'] = float(c['dig'][1])
    return dp.Spec(root=c['root'], torso={b: tuple(c['torso'][i]) for i, b in enumerate(TORSO)},
                   neck=c['neck'], head=(c['hf'], c['hu'], 'arm'), jaw=float(c['jaw']),
                   lids=tuple(c['lids']), tail=c['tail'],
                   legs={'fl': tuple(c['fl']), 'hl': tuple(c['hl'])}, legs_space='arm', digits=dig,
                   wings=wing_dict(c['wL']), wings_R=wing_dict(c['wR']))


# ---------------------------------------------------------------------------
# easing / tracks
# ---------------------------------------------------------------------------
def smooth(u):
    u = min(max(u, 0.0), 1.0)
    return u * u * (3 - 2 * u)


def smoother(u):
    u = min(max(u, 0.0), 1.0)
    return u * u * u * (u * (u * 6 - 15) + 10)


def track(keys, t, mix, ease=smooth):
    """keys: sorted [(time, value)] ; returns eased interpolation"""
    if t <= keys[0][0]:
        return keys[0][1]
    for (t0, a), (t1, b) in zip(keys[:-1], keys[1:]):
        if t <= t1:
            u = (t - t0) / max(t1 - t0, 1e-6)
            return mix(a, b, ease(u))
    return keys[-1][1]


def spline_track(keys, t):
    """Catmull-Rom through (time, vec) keys (non-uniform, clamped)"""
    ts = np.array([k[0] for k in keys]); vs = np.array([np.asarray(k[1], float) for k in keys])
    if t <= ts[0]:
        return vs[0].copy()
    if t >= ts[-1]:
        return vs[-1].copy()
    i = int(np.searchsorted(ts, t) - 1)
    t0, t1 = ts[i], ts[i + 1]
    p1, p2 = vs[i], vs[i + 1]
    m1 = (vs[i + 1] - vs[i - 1]) / (ts[i + 1] - ts[i - 1]) * (t1 - t0) if i > 0 else (p2 - p1)
    m2 = (vs[i + 2] - vs[i]) / (ts[i + 2] - ts[i]) * (t1 - t0) if i + 2 < len(ts) else (p2 - p1)
    if i == 0:
        m1 = np.zeros_like(p1)
    if i + 2 >= len(ts):
        m2 = np.zeros_like(p1)
    u = (t - t0) / (t1 - t0)
    h00 = 2 * u ** 3 - 3 * u ** 2 + 1; h10 = u ** 3 - 2 * u ** 2 + u
    h01 = -2 * u ** 3 + 3 * u ** 2; h11 = u ** 3 - u ** 2
    return h00 * p1 + h10 * m1 + h01 * p2 + h11 * m2


def vnoise(t, seed, freq=1.0):
    """smooth 1D value noise in [-1, 1] (sum of incommensurate sines)"""
    r = np.random.default_rng(seed)
    a = r.uniform(0, 2 * np.pi, 3)
    f = np.array([1.0, 2.13, 3.71]) * freq
    w = np.array([0.6, 0.3, 0.15])
    return float(np.sum(w * np.sin(2 * np.pi * f * t + a)) / 1.05)


# ---------------------------------------------------------------------------
# key poses
# ---------------------------------------------------------------------------
def rot_head(c, pitch=0.0, yaw=0.0):
    c = dict(c)
    R = axis_angle((0, 0, 1), math.radians(yaw)) @ axis_angle(nrm(np.cross(c['hf'], (0, 0, 1))) if abs(c['hf'][2]) < 0.99 else (1, 0, 0), math.radians(pitch))
    c['hf'] = R @ c['hf']; c['hu'] = R @ c['hu']
    return c


def key_poses(rest):
    K = {}
    sleep = dp.sleep_spec()
    sleep['tail'] = [(0, 0, 0), (0.2, -3.0, -0.9), (1.5, -6.5, -1.3), (4.0, -8.3, -1.6), (5.8, -6.5, -1.8),
                     (6.1, -2.5, -1.95), (5.6, 2.0, -2.1), (4.5, 6.0, -2.2), (3.0, 9.0, -2.3)]
    K['sleep'] = canon(rest, sleep)
    up = sleep.copy()
    up.update(root=(0, 0, -4.2), torso={'hips': (0, 0, 3), 'spine1': (0, 0, -2), 'chest': (3, 0, -3)},
              neck=[(0, 0, 0), (-0.25, 1.6, 0.1), (-1.0, 3.1, 0.6), (-1.9, 4.4, 1.5), (-2.5, 5.6, 2.6), (-2.8, 6.6, 3.6)],
              head=((-0.42, 0.82, 0.4), (0.15, -0.38, 0.91), 'arm'), lids=(75, 28))
    K['head_up'] = canon(rest, up)
    half = dp.stand_alert_spec()
    half.update(root=(0, 0, -2.5), torso={'hips': (0, 0, 2), 'spine1': (3, 0, 0), 'chest': (9, 0, 0)},
                neck=[(0, 0, 0), (0, 1.4, 1.1), (-0.3, 2.6, 2.3), (-0.6, 3.6, 3.6), (-0.7, 4.5, 4.8), (-0.6, 5.4, 5.6)],
                head=((-0.15, 0.85, 0.5), (0.05, -0.5, 0.86), 'arm'),
                tail=[(0, 0, 0), (0.2, -3.0, -0.9), (1.4, -6.5, -1.4), (3.2, -9.5, -1.8), (4.0, -13.0, -2.1),
                      (3.4, -16.5, -2.3), (2.0, -19.5, -2.5)],
                legs={'fl': ((2.25, 4.8, 0.95), (2.25, 5.7, 0.33), (0, -1, 0.2)),
                      'hl': ((2.6, -5.2, 0.5), (2.6, -3.7, 0.33), (0.3, 1, 0.2))})
    K['half_up'] = canon(rest, half)
    K['alert'] = canon(rest, dp.stand_alert_spec())
    look = dp.stand_alert_spec()
    look.update(head=((0.35, 0.55, 0.76), (-0.2, -0.78, 0.6), 'body'))
    K['alert_look'] = canon(rest, look)
    K['roar'] = canon(rest, dp.roar_spec())
    glory = dp.roar_spec()
    glory.update(jaw=6, head=((0.0, 0.3, 0.95), (0, -0.95, 0.3), 'body'),
                 neck=[(0, 0, 0), (0, 0.9, 1.8), (0, 1.7, 3.7), (0, 2.5, 5.5), (0, 3.3, 7.1), (0, 4.0, 8.4)],
                 wings=dp.wing_xform(dp.WING_SPREAD, dp.rot_z(6) @ dp.rot_y(40), fan=1.05))
    K['glory'] = canon(rest, glory)
    K['crouch'] = canon(rest, dp.crouch_spec())
    ext = dp.crouch_spec()
    ext.update(root=(0, 0, 1.0), torso={'hips': (-6, 0, 0), 'spine1': (-3, 0, 0), 'chest': (-2, 0, 0)},
               neck=[(0, 0, 0), (0, 1.3, 1.2), (0, 2.6, 2.4), (0, 3.9, 3.5), (0, 5.2, 4.4), (0, 6.4, 5.0)],
               head=((0, 0.75, 0.66), (0, -0.66, 0.75), 'body'), jaw=0,
               legs={'fl': ((2.3, 5.9, 0.9), (2.3, 6.8, 0.33), (0, -1, 0.3)),
                     'hl': ((2.2, -5.6, 1.2), (2.2, -4.5, 0.33), (0, 1, 0.1))})
    K['launch'] = canon(rest, ext)
    fl = dp.flight_spec()
    K['flight'] = canon(rest, fl)
    fl2 = dp.flight_spec()
    fl2.update(head=((0, 0.97, 0.22), (0, -0.22, 0.97), 'body'),
               neck=[(0, 0, 0), (0, 1.6, 0.8), (0, 3.2, 1.5), (0, 4.8, 2.1), (0, 6.3, 2.6), (0, 7.8, 3.0)])
    K['flight_up'] = canon(rest, fl2)
    # wing shapes
    W = {}
    W['fold'] = wing_arr(dp.WING_FOLDED)
    W['high'] = wing_arr(dp.WING_HIGH)
    W['up'] = wing_arr(dp.WING_UP)
    W['spread'] = wing_arr(dp.WING_SPREAD)
    W['down'] = wing_arr(dp.WING_DOWN)
    W['glide'] = wing_arr(dp.WING_GLIDE)
    W['glory'] = K['glory']['wL']
    W['half'] = blend_w(W['fold'], W['high'], 0.5)
    W['recover'] = blend_w(wing_arr(dp.wing_xform(dp.WING_SPREAD, dp.rot_z(-14) @ dp.rot_y(30), fan=0.55)), W['fold'], 0.3)
    W['glide_hi'] = wing_arr(dp.wing_xform(dp.WING_SPREAD, dp.rot_y(16) @ dp.rot_x(4), fan=0.97))
    return K, W


# ---------------------------------------------------------------------------
# timelines
# ---------------------------------------------------------------------------
BEATS_STORM = [40.55, 41.8, 43.0, 44.2]
BEATS_SKY = [46.5, 48.2, 50.0, 53.0]


def pose_keys():
    return [(0.0, 'sleep'), (17.6, 'sleep'), (19.9, 'sleep'), (23.4, 'head_up'), (24.6, 'head_up'),
            (25.9, 'half_up'), (27.6, 'alert'), (29.0, 'alert_look'), (30.3, 'alert'),
            (32.6, 'roar'), (35.2, 'roar'), (36.4, 'glory'), (37.7, 'glory'), (38.6, 'crouch'),
            (39.2, 'crouch'), (39.42, 'launch'), (39.9, 'flight'), (44.8, 'flight_up'), (45.0, 'flight_up'),
            (47.0, 'flight'), (60.0, 'flight')]


def wing_keys(W, side):
    d = 0.0 if side == 'L' else 0.5
    k = [(0.0, W['fold']), (30.3 + d, W['fold']), (30.95 + d, W['half']), (31.35 + d, W['high']),
         (31.85 + d, W['up']), (33.0, W['up']), (35.2, W['up']), (36.4, W['glory']), (37.7, W['glory']),
         (38.5, W['high']), (39.25, W['high']), (40.25, W['high'])]
    beats = BEATS_STORM
    for i, tb in enumerate(beats):
        if i > 0:
            k.append((tb - 0.24, W['up']))
        k.append((tb + 0.18, W['down']))
        k.append((tb + 0.52, W['recover']))
    k.append((44.99, W['up']))
    # sky: emerges from the cloud deck in a glide, beats on the musical cues
    k.append((45.0, W['glide_hi']))
    for tb in BEATS_SKY:
        k.append((tb - 0.32, W['up']))
        k.append((tb + 0.2, W['down']))
        k.append((tb + 0.6, W['recover']))
        k.append((tb + 1.25, W['glide']))
    k.append((60.0, W['glide_hi']))
    k.sort(key=lambda x: x[0])
    # drop keys violating order after the cut at 45.0
    return k


def rig_transform(t, branch=None):
    """armature object world location + euler (XYZ, radians)"""
    b = t if branch is None else branch
    if b < 39.3:
        return HOME.copy(), np.zeros(3)
    if b < 41.0:
        loc = spline_track([(39.3, HOME), (39.6, HOME + (0, 0.5, 6.0)), (40.0, HOME + (0, 1.8, 17.0)),
                            (40.5, HOME + (0, 3.6, 32.0)), (41.0, HOME + (0, 5.8, 47.0))], t)
        pitch = spline_track([(39.3, [0.0]), (39.7, [0.45]), (40.3, [0.62]), (41.0, [0.6])], t)[0]
        return loc, np.array([pitch, 0.0, 0.02 * math.sin(t * 3)])
    if b < 45.0:
        # storm climb (spatial cheat: continuous screen direction, not position)
        loc = spline_track([(41.0, (6.0, 60.0, 150.0)), (42.4, (10.0, 115.0, 220.0)), (43.6, (12.0, 165.0, 285.0)),
                            (45.0, (14.0, 225.0, 365.0))], t)
        pitch = 0.62 + 0.05 * math.sin(t * 2.1)
        roll = 0.08 * vnoise(t, 3, 0.25)
        return loc, np.array([pitch, roll, 0.06 * vnoise(t, 4, 0.2)])
    # above the clouds
    keys = [(45.0, (0.0, -270.0, SKY_Z - 30.0)), (46.5, (0.0, -200.0, SKY_Z + 55.0)), (48.0, (3.0, -125.0, SKY_Z + 110.0)),
            (50.0, (8.0, -35.0, SKY_Z + 135.0)), (53.0, (2.0, 100.0, SKY_Z + 160.0)), (56.0, (-6.0, 236.0, SKY_Z + 200.0)),
            (60.0, (-10.0, 420.0, SKY_Z + 262.0))]
    loc = spline_track(keys, t)
    pitch = spline_track([(45.0, [0.55]), (46.8, [0.3]), (48.5, [0.06]), (60.0, [0.04])], t)[0]
    roll = 0.12 * vnoise(t, 7, 0.12) + 0.05 * math.sin(t * 0.9)
    yaw = 0.05 * vnoise(t, 8, 0.1)
    return loc, np.array([pitch, roll, yaw])


def euler_to_mat(e):
    return euler_xyz(np.degrees(e))


# ---------------------------------------------------------------------------
# per-frame evaluation
# ---------------------------------------------------------------------------
class Performance:
    def __init__(self, rest):
        self.rest = rest
        self.K, self.W = key_poses(rest)
        self.pkeys = [(t, self.K[n]) for t, n in pose_keys()]
        self.wkL = wing_keys(self.W, 'L')
        self.wkR = wing_keys(self.W, 'R')

    def canon_at(self, t):
        c = track(self.pkeys, t, blend, smoother)
        c = {k: (v.copy() if hasattr(v, 'copy') else v) for k, v in c.items()}
        c['wL'] = track(self.wkL, t, blend_w, smooth).copy()
        c['wR'] = track(self.wkR, t, blend_w, smooth).copy()
        self.secondary(c, t)
        return c

    def secondary(self, c, t):
        awake = smooth((t - 19.5) / 4.0)
        flying = smooth((t - 39.3) / 0.8)
        # breathing (slow when asleep, faster when awake) + heartbeat pulses
        br = math.sin(2 * math.pi * t / (4.3 - 1.3 * awake))
        c['torso'][3, 0] += (1.0 + 1.4 * awake) * br * (1 - flying)
        c['root'][2] += 0.05 * br * (1 - flying)
        for tb in (13.0, 14.2, 15.4):
            c['torso'][3, 0] += 0.8 * math.exp(-((t - tb) / 0.07) ** 2)
        # tail follow-through
        n = len(c['tail'])
        amp = 0.12 + 0.9 * awake * (1 - flying) + 0.5 * flying
        for i in range(1, n):
            w = (i / (n - 1)) ** 1.6
            ph = 2 * math.pi * (t / 3.1) - i * 0.45
            c['tail'][i, 0] += amp * w * math.sin(ph)
            c['tail'][i, 2] += 0.35 * flying * w * math.sin(2 * math.pi * t / 1.18 - i * 0.5)
        # neck / head life
        for i in range(2, len(c['neck'])):
            w = i / (len(c['neck']) - 1)
            c['neck'][i, 0] += 0.12 * awake * w * vnoise(t, 11, 0.3)
            c['neck'][i, 2] += 0.10 * awake * w * vnoise(t, 12, 0.35)
        hy = 3.0 * awake * vnoise(t, 21, 0.4) + 1.0 * awake * vnoise(t, 22, 1.7)
        hp = 2.0 * awake * vnoise(t, 23, 0.45)
        # stone cracks make the sleeping head twitch
        for tc in (16.0, 16.8):
            hp += 2.5 * math.exp(-((t - tc) / 0.05) ** 2)
        R = axis_angle((0, 0, 1), math.radians(hy))
        c['hf'] = R @ c['hf']; c['hu'] = R @ c['hu']
        side = nrm(np.cross(c['hf'], c['hu']))
        R = axis_angle(side, math.radians(hp))
        c['hf'] = R @ c['hf']; c['hu'] = R @ c['hu']
        # eyelids: closed, a flutter at 16.9, open at 17.5
        if t < 19.9:
            lu = 75 * smooth((t - 17.35) / 0.35) + 18 * math.exp(-((t - 16.95) / 0.08) ** 2)
            c['lids'] = np.array([lu, 28 * smooth((t - 17.4) / 0.35)])
        blink = 0.0
        for tb in (27.2, 36.9):
            blink = max(blink, math.exp(-((t - tb) / 0.06) ** 2))
        c['lids'] = c['lids'] * (1 - blink)
        # jaw: growl at 22.5, roar 33.0-35.2 with tremble, snarl at launch
        jaw = float(c['jaw'])
        jaw += 9.0 * math.exp(-((t - 22.7) / 0.45) ** 2)
        if 32.8 < t < 35.4:
            jaw += 2.5 * math.sin(t * 47.0) * smooth((t - 32.9) / 0.3) * smooth((35.3 - t) / 0.3)
        jaw += 14.0 * math.exp(-((t - 39.35) / 0.25) ** 2)
        c['jaw'] = np.array(jaw)
        # membrane tremble while roaring
        if 32.9 < t < 35.3:
            for key, sd in (('wL', 31), ('wR', 32)):
                for i in range(4, 8):
                    e = 0.03 * math.sin(t * 31.0 + i * 1.3 + sd)
                    c[key][i, 0:3] = nrm(c[key][i, 0:3] + e * c[key][i, 3:6])

    def legs_override(self, c, t):
        """foot plants with lift arcs while getting up (25.6 front, 26.9 hind)"""
        sleep, alert = self.K['sleep'], self.K['alert']
        for key, t0, t1, src in (('fl', 24.9, 25.6, sleep), ('hl', 26.2, 26.9, self.K['half_up'])):
            if t0 <= t <= t1 + 0.6:
                u = smooth((t - t0) / (t1 - t0))
                a, b = src[key], alert[key]
                tgt = a + (b - a) * u
                lift = 0.9 * math.sin(math.pi * min(max((t - t0) / (t1 - t0), 0), 1))
                tgt = tgt.copy(); tgt[0:2, 2] += lift
                c[key] = tgt

    def at(self, t):
        c = self.canon_at(t)
        self.legs_override(c, t)
        spec = to_spec(c)
        P = dp.solve(self.rest, spec)
        loc, eul = rig_transform(t)
        return P, spec, loc, eul


def world_points(P, loc, eul, names):
    R = euler_to_mat(eul)
    return {n: (loc + R @ P.Hp[n], loc + R @ P.tail(n)) for n in names}


# pose transitions in which the spline-IK tail sweeps too fast: the coiled sleep tail blends into the
# straight trailing tail through curves that are shorter than the tail, which crams the whole sweep into
# a few frames. Inside these windows the tail's local rotations are slerped between the window ends.
TAIL_RETIME = [(588, 626)]


def _qslerp(a, b, u):
    a = np.asarray(a, float); b = np.asarray(b, float)
    d = float(np.dot(a, b))
    if d < 0:
        b = -b; d = -d
    if d > 0.9995:
        q = a + (b - a) * u
    else:
        th = math.acos(d)
        q = (math.sin((1 - u) * th) * a + math.sin(u * th) * b) / math.sin(th)
    return q / np.linalg.norm(q)


def _tail_subtree(rest):
    names = list(rest.names)
    out = []
    for n in names:
        b = n
        while b:
            if b.startswith('tail'):
                out.append(n); break
            b = rest.parent[b]
    return out


def bake(rest, step=1):
    perf = Performance(rest)
    frames = []
    sub = _tail_subtree(rest)
    chain = [n for n in sub if n.startswith('tail')]
    ends = {}
    for a, b in TAIL_RETIME:
        anim_rig.COHERENCE = None
        Pb = perf.at(b / FPS)[0]
        ends[b] = {n: Pb.basis[n].copy() for n in chain}
    starts = {}
    ref_bones = ['head', 'chest', 'hips', 'neck3', 'tail6', 'tail13', 'jaw'] + \
                ['%s.%s' % (b, s) for s in 'LR' for b in ('humerus', 'radius', 'wrist', 'f1a', 'f1b', 'f1c',
                                                          'f2a', 'f2b', 'f2c', 'f3a', 'f3b', 'f3c', 'f4a', 'f4b', 'f4c')]
    anim_rig.COHERENCE = {}          # frame-to-frame continuity of the spline-IK chains
    try:
        for f in range(0, NFRAMES + 2, step):
            t = f / FPS
            P, spec, loc, eul = perf.at(t)
            for a, b in TAIL_RETIME:
                if f == a:
                    starts[a] = {n: P.basis[n].copy() for n in chain}
                elif a < f < b and a in starts:
                    u = smoother((f - a) / (b - a))
                    for n in sub:          # parents first: rest order is hierarchical
                        q = _qslerp(starts[a][n], ends[b][n], u) if n in chain else P.basis[n]
                        P.set_local(n, anim_rig.quat_to_mat(q))
            frames.append(dict(t=t, basis=dict(P.basis), root=np.asarray(spec['root'], float), loc=loc, eul=eul,
                               pts=world_points(P, loc, eul, ref_bones), head=(P.Hp['head'].copy(), P.Rp['head'].copy())))
    finally:
        anim_rig.COHERENCE = None
    return frames
