"""Shot list: cameras, per-shot render configuration and timed events.

Every camera is a function of time that may follow the dragon through the
baked reference points (`Ref`).  Camera shake = smooth hand-held drift plus
decaying impulses on impacts.
"""
import math
import numpy as np
from choreo import spline_track, vnoise, smooth, FPS, SKY_Z
from environment import ECLIPSE_DIR

IMPACTS = [(16.0, 0.10), (16.8, 0.14), (25.6, 0.18), (26.9, 0.16), (31.6, 0.55), (32.1, 0.55), (32.6, 0.4),
           (33.6, 0.7), (35.3, 0.5), (36.5, 0.15), (39.2, 0.6), (42.6, 0.2)]


class Ref:
    """interpolated dragon reference points from the baked performance"""

    def __init__(self, frames, eye_fn=None):
        self.frames = frames
        self.t = np.array([f['t'] for f in frames])
        self.eye_fn = eye_fn

    def pt(self, name, t, which=0):
        i = int(np.clip(np.searchsorted(self.t, t) - 1, 0, len(self.t) - 2))
        u = np.clip((t - self.t[i]) / (self.t[i + 1] - self.t[i]), 0, 1)
        a = self.frames[i]['pts'][name][which]; b = self.frames[i + 1]['pts'][name][which]
        return a + (b - a) * u

    def loc(self, t):
        i = int(np.clip(np.searchsorted(self.t, t) - 1, 0, len(self.t) - 2))
        u = np.clip((t - self.t[i]) / (self.t[i + 1] - self.t[i]), 0, 1)
        return self.frames[i]['loc'] * (1 - u) + self.frames[i + 1]['loc'] * u

    def eye(self, t):
        return self.eye_fn(t)


def shake(t, amp, seed=0, freq=0.6):
    return np.array([vnoise(t, seed + k, freq) for k in range(3)]) * amp


def impact_shake(t, scale=1.0):
    out = np.zeros(3)
    for ti, s in IMPACTS:
        dt = t - ti
        if 0 <= dt < 1.2:
            env = s * math.exp(-dt * 5.0)
            out += env * np.array([math.sin(dt * 61), math.sin(dt * 53 + 1), math.sin(dt * 47 + 2) * 0.6])
    return out * scale


class Shot:
    def __init__(self, name, t0, t1, cam, **cfg):
        self.name, self.t0, self.t1, self.cam = name, t0, t1, cam
        self.cfg = cfg


def _lerp(a, b, u):
    return np.asarray(a, float) + (np.asarray(b, float) - np.asarray(a, float)) * u


def build_shots(ref):
    S = []

    # A -------------------------------------------------------------- storm vista
    def camA(t):
        u = smooth((t - 0) / 7.0) * 0.6 + (t / 7.0) * 0.4
        loc = spline_track([(0, (245, -600, 128)), (3.5, (200, -480, 104)), (7.0, (150, -355, 82))], t)
        tgt = _lerp((-10, -10, 52), (0, -22, 34), u)
        return loc + shake(t, 1.2, 1, 0.15), tgt, 34.0 - 2 * u, 0.0, None
    S.append(Shot('A_storm_vista', 0.0, 7.0, camA, world='storm', sets=('storm', 'cathedral'), fog=0.0,
                  rain='cam', exposure=1.8, post_fog=(0.0005, (0.06, 0.07, 0.09), 0.25)))

    # B -------------------------------------------------------------- approach the broken roof
    def camB(t):
        u = (t - 7.0) / 4.0
        loc = spline_track([(7.0, (104, -175, 54)), (9.0, (70, -110, 60)), (11.0, (30, -58, 62))], t)
        tgt = _lerp((0, -28, 40), (0, -22, 38), smooth(u))
        return loc + shake(t, 0.4, 2, 0.3), tgt, 30.0, 0.0, None
    S.append(Shot('B_approach', 7.0, 11.0, camB, world='storm', sets=('storm', 'cathedral', 'dragon'), fog=0.0,
                  rain='cam', exposure=3.0, post_fog=(0.0006, (0.06, 0.07, 0.09), 0.25)))

    # C -------------------------------------------------------------- descend through the roof hole
    def camC(t):
        u = (t - 11.0) / 4.0
        loc = spline_track([(11.0, (2.5, -26.5, 54)), (12.6, (0.5, -26.5, 34)), (15.0, (-2.8, -27.0, 13.5))], t)
        head = ref.pt('head', t)
        tgt = _lerp(_lerp((0, -20, 2), head, 0.3), _lerp((0, -19, 1), head, 0.75), smooth(u))
        return loc + shake(t, 0.15, 3, 0.25), tgt, 24.0, 0.0, None
    S.append(Shot('C_descent', 11.0, 15.0, camC, world='storm', sets=('cathedral', 'dragon', 'interior'), fog=0.006,
                  rain=None, exposure=4.6, interior=True, post_fog=(0.011, (0.018, 0.022, 0.032), 0.0), beams=True))

    # D -------------------------------------------------------------- the eye
    def camD(t):
        u = smooth((t - 15.0) / 4.5)
        e = ref.eye(t)
        off = _lerp((-2.9, -1.5, 0.75), (-2.0, -1.0, 0.45), u)
        return e + off + shake(t, 0.015, 4, 0.4), e + np.array([0, 0.25, -0.05]), 55.0, 0.0, (e, 2.8)
    S.append(Shot('D_eye', 15.0, 19.5, camD, world='storm', sets=('cathedral', 'dragon', 'interior'), fog=0.004,
                  rain=None, exposure=lambda t: 3.0 - 0.9 * smooth((t - 17.35) / 0.6), interior=True, post_fog=(0.02, (0.018, 0.022, 0.032), 0.0)))

    # E -------------------------------------------------------------- energy surge, stone falls
    def camE(t):
        u = smooth((t - 19.5) / 4.5)
        # low in the crossing, front-left of the dragon: the head lifts out of frame-bottom
        loc = _lerp((-4.6, 4.2, 1.5), (-3.9, 2.6, 2.6), u)
        head = ref.pt('head', t)
        tgt = _lerp(_lerp((-1.5, -17, 1.6), head, 0.5), _lerp((-1.0, -16, 3.0), head, 0.62), u)
        return loc + shake(t, 0.04, 5, 0.3) + impact_shake(t, 0.3), tgt, 26.0, 0.0, None
    S.append(Shot('E_cracking', 19.5, 24.0, camE, world='storm', sets=('cathedral', 'dragon', 'interior'), fog=0.006,
                  rain='hole', exposure=lambda t: float(np.interp(t, (19.5, 21.2, 21.6, 21.9, 22.2, 22.6, 22.9, 23.3, 23.6, 24.0), (3.3, 3.3, 2.35, 2.0, 1.45, 1.2, 1.25, 1.5, 1.75, 1.85))), interior=True, post_fog=(0.011, (0.018, 0.022, 0.032), 0.0), beams=True))

    # F -------------------------------------------------------------- rising (low angle from the crossing)
    def camF(t):
        u = smooth((t - 24.0) / 6.0)
        loc = _lerp((5.2, -0.5, 1.1), (3.2, -3.2, 1.8), u)
        head = ref.pt('head', t)
        tgt = _lerp(_lerp((0, -14, 5), head, 0.5), _lerp((0, -14, 9), head, 0.7), u)
        return loc + shake(t, 0.04, 6, 0.3) + impact_shake(t, 0.4), tgt, 22.0, 0.0, None
    S.append(Shot('F_rising', 24.0, 30.0, camF, world='storm', sets=('cathedral', 'dragon', 'interior'), fog=0.006,
                  rain='hole', exposure=2.7, interior=True, post_fog=(0.011, (0.018, 0.022, 0.032), 0.0), beams=True))

    # G -------------------------------------------------------------- wings unfurl, walls smashed, roar
    def camG(t):
        u = smooth((t - 30.0) / 5.0)
        loc = _lerp((-2.8, 4.0, 3.2), (-2.2, 1.0, 4.4), u)
        tgt = _lerp((0, -16, 15), (0.2, -13, 17.5), u)
        return loc + shake(t, 0.05, 7, 0.3) + impact_shake(t, 0.9), tgt, 16.0, 0.0, None
    S.append(Shot('G_wings', 30.0, 35.0, camG, world='storm', sets=('cathedral', 'dragon', 'interior', 'debris'),
                  fog=0.007, rain='hole', exposure=lambda t: 2.8 - 1.55 * smooth((t - 32.95) / 0.3), interior=True, post_fog=(0.011, (0.018, 0.022, 0.032), 0.0), beams=True))

    # H -------------------------------------------------------------- exterior: the wall bursts
    def camH(t):
        # low against the south aisle, looking up at the bay the left wing tears out of: the membrane is
        # seen nearly face-on between two flying buttresses, then silhouetted by the strike behind it
        u = smooth((t - 35.0) / 3.0)
        loc = _lerp((40.5, -16.5, 10.5), (36.5, -19.0, 12.5), u)
        tgt = _lerp((14.5, -21.5, 21.0), (15.5, -22.0, 23.5), u)
        return loc + shake(t, 0.25, 8, 0.25) + impact_shake(t, 1.0), tgt, 24.0, 0.0, None
    S.append(Shot('H_exterior_burst', 35.0, 38.0, camH, world='storm', sets=('storm', 'cathedral', 'dragon', 'debris'),
                  fog=0.0, rain='cam', exposure=lambda t: 1.5 / (1.0 + 1.4 * flash_curve(t)[0]), post_fog=(0.004, (0.05, 0.058, 0.075), 0.25)))

    # I1 ------------------------------------------------------------- launch (looking up)
    def camI1(t):
        u = smooth((t - 38.0) / 3.0)
        # in the middle of the nave in front of the crouching dragon (clear of the fallen ribs and piers)
        loc = _lerp((-1.5, -7.5, 3.5), (-0.7, -9.5, 4.3), u)
        chest = ref.pt('chest', t)
        tgt = _lerp((0, -19, 12), chest + np.array([0, 0, 3]), smooth((t - 38.4) / 1.6)) if t > 38.4 else np.array([0, -19, 12.0])
        return loc + shake(t, 0.05, 9, 0.3) + impact_shake(t, 0.8), tgt, 18.0, 0.0, None
    S.append(Shot('I1_launch', 38.0, 41.0, camI1, world='storm', sets=('cathedral', 'dragon', 'interior', 'debris', 'storm'),
                  fog=0.006, rain='hole', exposure=2.2, interior=True, post_fog=(0.011, (0.018, 0.022, 0.032), 0.0), beams=True))

    # I2 ------------------------------------------------------------- climbing into the storm
    def camI2(t):
        # flank tracking shot: the dragon climbs across the mountain range with the wings spread toward the
        # lens; the camera sinks and falls back so the dragon rises away into the cloud base
        d = ref.loc(t)
        off = _lerp((70.0, 10.0, 15.0), (86.0, -4.0, -22.0), smooth((t - 41.0) / 4.0))
        loc = d + off + shake(t, 0.8, 10, 0.3)
        tgt = ref.pt('chest', t)
        return loc, tgt, 30.0, 0.0, None
    S.append(Shot('I2_ascent', 41.0, 45.0, camI2, world='storm', sets=('storm', 'dragon'), fog=0.0, rain='cam',
                  exposure=1.25, post_fog=(0.00035, (0.07, 0.08, 0.1), 0.2), whiteout=(44.15, 45.0)))

    # J -------------------------------------------------------------- above the clouds
    def camJ(t):
        u = (t - 45.0) / 7.0
        d = ref.loc(t)
        off = spline_track([(45.0, (34, 52, 30)), (47.0, (46, 18, 4)), (49.5, (44, -28, 2)), (52.0, (30, -62, 12))], t)
        loc = d + off + shake(t, 0.8, 11, 0.2)
        tgt = ref.pt('chest', t) + _lerp((0, 0, 0), ECLIPSE_DIR * 30, smooth(u))
        return loc, tgt, _lerp(26.0, 32.0, smooth(u)), 0.0, None
    S.append(Shot('J_above_clouds', 45.0, 52.0, camJ, world='celestial', sets=('sky', 'dragon'), fog=0.0, rain=None,
                  exposure=1.0, post_fog=(0.00009, (0.3, 0.24, 0.3), 0.0), whitein=(45.0, 45.9)))

    # K -------------------------------------------------------------- toward the eclipse
    def camK(t):
        u = smooth((t - 52.0) / 5.0)
        d = ref.loc(t)
        off = _lerp((14, -82, -16), (6, -105, -12), u)
        loc = d + off + shake(t, 0.6, 12, 0.2)
        tgt = _lerp(ref.pt('chest', t) + ECLIPSE_DIR * 60, d + ECLIPSE_DIR * 400, u)
        return loc, tgt, 34.0, 0.0, None
    S.append(Shot('K_eclipse', 52.0, 57.0, camK, world='celestial', sets=('sky', 'dragon'), fog=0.0, rain=None,
                  exposure=1.0, post_fog=(0.00009, (0.3, 0.24, 0.3), 0.0)))

    # L -------------------------------------------------------------- end title
    def camL(t):
        u = smooth((t - 57.0) / 3.0)
        loc = np.array([0.0, -215.0, SKY_Z + 150.0]) + np.array([0, -12 * u, 2 * u])
        tgt = loc + ECLIPSE_DIR * 1000 + np.array([0, 0, -10])
        return loc, tgt, 48.0, 0.0, None
    S.append(Shot('L_end_title', 57.0, 60.0 + 1.0 / FPS, camL, world='celestial', sets=('sky', 'dragon'), fog=0.0, rain=None,
                  exposure=1.0, post_fog=(0.00009, (0.3, 0.24, 0.3), 0.0)))
    return S


def shot_at(shots, t):
    for s in shots:
        if s.t0 <= t < s.t1:
            return s
    return shots[-1]


# ---------------------------------------------------------------------------
# lightning strikes: (time, bolt index, top xyz, ground xyz, strength)
# ---------------------------------------------------------------------------
STRIKES = [
    (1.6, 0, (-950, 1500, 470), (-780, 1350, -150), 0.8),
    (4.2, 1, (-260, 950, 480), (-180, 880, -240), 1.0),
    (8.4, 2, (160, 330, 470), (120, 300, -300), 1.3),
    (36.5, 3, (-440, -150, 470), (-400, -120, -200), 1.2),   # behind the wing in shot H
    (42.6, 4, (-320, 170, 520), (-290, 140, -60), 1.1),     # behind the dragon in shot I2
]


def flash_curve(t):
    """returns (flash level, index of active strike or -1, per-bolt visibility dict)"""
    lvl = 0.0; vis = {}
    for ts, k, top, gnd, s in STRIKES:
        dt = t - ts
        v = 0.0
        if -0.05 <= dt < 0.7:
            # leader flicker + main return stroke + 2 re-strikes
            for (o, w, a) in ((0.0, 0.035, 1.0), (0.09, 0.03, 0.7), (0.22, 0.05, 0.85), (0.38, 0.04, 0.4)):
                v = max(v, a * math.exp(-((dt - o) / w) ** 2))
            v = max(v, 0.25 * math.exp(-max(dt, 0) / 0.35) * (dt > 0))
        vis[k] = v * s
        lvl = max(lvl, v * s)
    return lvl, vis
