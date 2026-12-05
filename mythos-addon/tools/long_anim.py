"""
Animations of THE LONG: procedural serpentine motion plus choreographed poses.

Layering (all additive, Bedrock style):
  long.swim       body/neck/head traveling waves, curl, helix, size, pearl, jaw   (always on)
  long.limbs      legs paddling between hover and flight poses                   (always on)
  long.flow       whiskers, mane, beard, tail plume, brow whiskers, clouds       (always on)
  long.<pose>     keyframed choreography for summon, dismiss, flight and every ability

The script (server) chooses the pose with the int property mythos:pose and the
base size with mythos:size; the client smooths every parameter in pre_animation
so transitions are always fluid. Pose animations steer the smoothed parameters
through timeline events (v.t_* targets) and add keyframed bone motion on top.
"""
from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from mythkit.anim import Anim, KF, Controller, combine                    # noqa: E402
from mythkit.molang import (Q, V, P, sin, cos, clamp, mmin, mmax, lerp, mod,  # noqa: E402
                            evaluate, Const)
import long_model as LM                                                   # noqa: E402

NS = "mythos"
ANIM = "animation.mythos.long."
PROP_POSE = f"{NS}:pose"
PROP_SIZE = f"{NS}:size"
PROP_CURL = f"{NS}:curl"

# pose ids (shared with the TypeScript side through the generated constants)
POSES = {
    "follow": 0, "summon": 1, "dismiss": 2, "mount": 3, "ride": 4,
    "mountain": 5, "mandate": 6, "prosperity": 7, "empire": 8,
}
# durations (seconds) of the choreographed poses; the scripts time their effects to these
DUR = {"summon": 7.0, "dismiss": 3.6, "mount": 1.8, "mountain": 3.6, "mandate": 9.0,
       "prosperity": 8.0, "empire": 14.0}

# ---------------------------------------------------------------- variables

INIT = {
    "v.ph": 0, "v.size": 0, "v.t_sizem": 1, "v.curl": 0, "v.t_curl": 0, "v.helix": 0, "v.t_helix": 0,
    "v.amp": 1, "v.t_amp": 1, "v.fly": 0.2, "v.t_fly": 0.2, "v.pearl": 0, "v.t_pearl": 1, "v.jaw": 4,
    "v.t_jaw": 4, "v.freq": 0.32, "v.t_freq": 0.32, "v.turn": 0, "v.vs": 0, "v.spd": 0, "v.glow": 1,
    "v.t_glow": 1, "v.pearl_far": 0, "v.t_pearl_far": 0,
}


def _smooth(var, target, rate):
    return (f"v.{var}", V(var) + (target - V(var)) * mmin(1, V("dt") * rate))


def pre_animation():
    """Ordered (variable, expression) assignments evaluated every frame on the client."""
    return [
        ("v.dt", clamp(Q("delta_time"), 0, 0.1)),
        _smooth("freq", V("t_freq"), 1.5),
        ("v.ph", mod(V("ph") + V("dt") * 360 * V("freq"), 36000)),
        _smooth("size", mmax(P(PROP_SIZE), 0) * V("t_sizem"), 2.4),
        _smooth("curl", V("t_curl") + P(PROP_CURL), 1.4),
        _smooth("helix", V("t_helix"), 1.4),
        _smooth("amp", V("t_amp"), 1.2),
        _smooth("fly", V("t_fly"), 1.6),
        _smooth("pearl", V("t_pearl"), 2.5),
        _smooth("pearl_far", V("t_pearl_far"), 1.8),
        _smooth("glow", V("t_glow"), 2.0),
        _smooth("jaw", V("t_jaw"), 7.0),
        _smooth("turn", clamp(Q("yaw_speed") * -0.02, -6, 6), 2.0),
        _smooth("vs", clamp(Q("vertical_speed"), -14, 14), 2.0),
        _smooth("spd", clamp(Q("ground_speed"), 0, 30), 2.0),
    ]


def molang_block(assigns):
    return "".join(f"{k}={v.molang() if hasattr(v, 'molang') else v};" for k, v in assigns)


def assign(**kv):
    """Timeline/on_entry helper: assign(t_size=1) -> [('v.t_size', 1)]."""
    return [(f"v.{k}", Const(float(v))) for k, v in kv.items()]


FOLLOW_ENTRY = assign(t_sizem=1, t_curl=0, t_helix=0, t_amp=1, t_fly=0.25, t_pearl=1, t_jaw=4, t_freq=0.32,
                      t_glow=1, t_pearl_far=0)

# ---------------------------------------------------------------- procedural layers

NB = len(LM.BODY_BONES)
KY, KP = 24.0, 21.0


def swim() -> Anim:
    a = Anim(ANIM + "swim", loop=True)
    ph, amp, size = V("ph"), V("amp"), V("size")
    # whole-body scale about the entity origin (orbit pivot and coil radius scale with it)
    a.scl("world", [size, size, size])
    a.pos("spine", [0, sin(ph * 0.5) * 1.4 * amp, 0])
    a.rot("spine", [clamp(V("vs") * -2.6, -32, 32) + sin(ph * 0.5 + 40) * 3 * amp,
                    sin(ph * 0.5) * 4 * amp,
                    clamp(V("turn") * 2.2, -18, 18)])
    for i, b in enumerate(LM.BODY_BONES):
        env = 0.4 + 0.6 * (i / (NB - 1))
        tw = 0.35 + 0.65 * (i / (NB - 1))
        ry = amp * (12.5 * env) * sin(ph - i * KY) + V("curl") + V("turn") * tw
        arch = 12.0 * sin(i * 26 + 105) * (1 - V("fly") * 0.6) * mmin(1, amp)
        rx = amp * (17.0 * env) * sin(ph * 1.0 - i * KP + 70) * (1 - V("fly") * 0.35) + V("helix") + arch
        rz = amp * (3.0 * env) * sin(ph - i * KY + 120)
        a.rot(b, [rx, ry, rz])
    # neck S-curve rising to a level head; gentle counter-sway keeps the gaze steady
    neck_rest = [(-26, 0), (-10, 0), (18, 0)]
    for k, (pitch, _) in enumerate(neck_rest):
        fly_pitch = [10, 4, -8][k]
        a.rot(f"n{k}", [pitch + V("fly") * fly_pitch + sin(ph * 1.0 + 110 + k * 25) * 4 * amp,
                        sin(ph * 1.0 + 160 + k * 30) * 5 * amp - V("turn") * 0.6,
                        sin(ph + 200 + k * 20) * 2 * amp])
    a.rot("head", [14 + V("fly") * -4 + sin(ph * 1.0 + 200) * 3 * amp, sin(ph + 250) * 4 * amp - V("turn") * 0.8,
                   sin(ph * 0.5 + 30) * 3 * amp])
    a.rot("jaw", [V("jaw") + sin(ph * 0.35) * 2.0, 0, 0])
    # Dragon Pearl: dances ahead of the head; v.pearl scales it, v.pearl_far lifts it high above (rituals)
    s = mmax(size, 1)
    pearl_rest = LM.PEARL_C
    a.pos("pearl", [sin(ph * 0.4) * 6 * s + pearl_rest[0] * (s - 1),
                    sin(ph * 0.7 + 30) * 3 * s + pearl_rest[1] * (s - 1) + (s - 1) * 6 + V("pearl_far") * 40,
                    cos(ph * 0.4) * 4 * s + pearl_rest[2] * (s - 1) + V("pearl_far") * 50])
    ps = V("pearl") * s
    a.scl("pearl", [ps, ps, ps])
    a.rot("pearl", [0, Q("life_time") * 50, 0])
    a.rot("pearl_flames", [sin(Q("life_time") * 140) * 8, Q("life_time") * 160, 0])
    hs = 1 + sin(Q("life_time") * 300) * 0.12
    a.scl("pearl_halo", [hs, hs, hs])
    return a


def limbs() -> Anim:
    a = Anim(ANIM + "limbs", loop=True)
    ph, fly, amp = V("ph"), V("fly"), V("amp")
    for key in LM.LEGS:
        front = key[0] == "f"
        side = -1 if key[1] == "r" else 1
        off = (0 if front else 140) + (0 if side < 0 else 180)
        cyc = sin(ph * 0.5 + off)
        cyc2 = sin(ph * 0.5 + off + 60)
        if front:
            u = [lerp(-30, -62, fly) + cyc * 16 * amp, side * -4, lerp(-side * 20, -side * 10, fly)]
            l = [lerp(55, 80, fly) + cyc2 * 14 * amp, 0, 0]
            f = [lerp(22, 10, fly) + sin(ph * 0.5 + off + 120) * 16 * amp, 0, 0]
        else:
            u = [lerp(18, 72, fly) + cyc * 14 * amp, side * 4, lerp(-side * 18, -side * 8, fly)]
            l = [lerp(-40, -18, fly) + cyc2 * 12 * amp, 0, 0]
            f = [lerp(25, 55, fly) + sin(ph * 0.5 + off + 120) * 14 * amp, 0, 0]
        a.rot(f"leg_{key}_u", u)
        a.rot(f"leg_{key}_l", l)
        a.rot(f"leg_{key}_f", f)
    return a


def flow() -> Anim:
    a = Anim(ANIM + "flow", loop=True)
    ph, fly, amp = V("ph"), V("fly"), V("amp")
    lt = Q("life_time")
    for side, nm in ((-1, "r"), (1, "l")):
        for k in range(LM.WHISKER_LEN):
            bend = -side * (15 + fly * 6)
            a.rot(f"whisker_{nm}{k}", [sin(lt * 95 - k * 48 + side * 40) * (6 + k * 2.5) - (fly * 4 if k == 0 else 0),
                                       bend + sin(lt * 70 - k * 55 + side * 90) * (7 + k * 3),
                                       0])
        a.rot(f"brow_whisker_{nm}", [sin(lt * 80 + side * 50) * 6 - fly * 10, sin(lt * 60 + side * 20) * 8, 0])
    manes = ["mane_crown", "mane_cheek_r", "mane_cheek_l", "mane_brow_r", "mane_brow_l",
             "mane_n2", "mane_n1", "mane_n0", "mane_b0"]
    for k, m in enumerate(manes):
        d = k * 35
        a.rot(m, [sin(lt * 110 - d) * 7 - fly * 12, sin(lt * 75 - d + 40) * 6, sin(lt * 90 - d + 80) * 5])
    a.rot("beard", [sin(lt * 120) * 8 + fly * 30, sin(lt * 80 + 30) * 8, 0])
    tail_ph = ph - NB * KY
    a.rot("tail_tuft", [sin(tail_ph + 30) * 14 * amp, sin(tail_ph - 20) * 22 * amp + V("curl") * 0.8,
                        sin(lt * 90) * 6])
    a.rot("tail_tuft2", [sin(tail_ph - 20) * 16 * amp, sin(tail_ph - 70) * 26 * amp, sin(lt * 120 + 40) * 8])
    for k, c in enumerate(["cloud_fr", "cloud_fl", "cloud_hr", "cloud_hl", "cloud_b6", "cloud_b15"]):
        a.rot(c, [0, lt * (22 + k * 5) + k * 60, 0])
        a.pos(c, [0, sin(lt * 70 + k * 50) * 0.8, 0])
        sc = (1 + sin(lt * 50 + k * 70) * 0.1) * (1 - fly * 0.25)
        a.scl(c, [sc, sc, sc])
    return a


# ---------------------------------------------------------------- choreographed poses

def _tl(a: Anim, t: float, **kv):
    a.timeline.setdefault(t, []).append(molang_block(assign(**kv)))


def summon() -> Anim:
    """Pearl first; the dragon spirals up out of the clouds, circles its master twice, settles and roars."""
    L = DUR["summon"]
    a = Anim(ANIM + "summon", L, loop="hold_on_last_frame")
    _tl(a, 0.0, t_sizem=0.02, t_curl=13.2, t_helix=-1.6, t_pearl=0, t_amp=0.55, t_fly=0.9, t_freq=0.6,
        t_jaw=6, t_pearl_far=0)
    a.timeline[0.0].append("v.size=0.0;v.pearl=0.0;v.curl=13.2;v.helix=-1.6;")
    _tl(a, 0.25, t_pearl=1.6)
    _tl(a, 1.3, t_sizem=1)
    _tl(a, 4.4, t_curl=0, t_helix=0, t_freq=0.45)
    _tl(a, 5.2, t_pearl=1, t_amp=1, t_fly=0.3)
    _tl(a, 5.6, t_jaw=34)
    _tl(a, 6.5, t_jaw=4, t_freq=0.32)
    a.rot("orbit", KF({0.0: [0, 0, 0], 1.2: [0, 0, 0], 3.0: [0, -300, 0], 4.6: [0, -620, 0],
                       5.6: [0, -720, 0], 7.0: [0, -720, 0]}, "catmullrom"))
    a.pos("orbit", KF({0.0: [0, -40, 0], 1.3: [0, -36, 0], 2.6: [0, -6, 0], 3.6: [0, 4, 0],
                       5.4: [0, 2, 0], 7.0: [0, 0, 0]}, "catmullrom"))
    # pearl hovers above the master's head at the coil centre, then returns ahead of the dragon
    a.pos("pearl", KF({0.0: [24, 22, 50], 4.6: [24, 18, 50], 5.6: [0, 0, 0], 7.0: [0, 0, 0]}, "catmullrom"))
    # final roar: rear the head back, then thrust
    a.rot("n0", KF({0.0: [0, 0, 0], 5.3: [0, 0, 0], 5.8: [-22, 0, 0], 6.4: [-10, 0, 0], 7.0: [0, 0, 0]}, "catmullrom"))
    a.rot("n1", KF({0.0: [0, 0, 0], 5.3: [0, 0, 0], 5.8: [-14, 0, 0], 6.4: [6, 0, 0], 7.0: [0, 0, 0]}, "catmullrom"))
    a.rot("head", KF({0.0: [0, 0, 0], 5.3: [0, 0, 0], 5.8: [-18, 0, 0], 6.3: [8, 0, 0], 7.0: [0, 0, 0]},
                     "catmullrom"))
    a.sound(0.1, "pearl"), a.sound(1.3, "emerge"), a.sound(5.6, "roar"), a.sound(3.0, "whoosh")
    a.particle(1.4, "mist_burst", "chest")
    a.particle(5.7, "roar_breath", "mouth")
    return a


def dismiss() -> Anim:
    L = DUR["dismiss"]
    a = Anim(ANIM + "dismiss", L, loop="hold_on_last_frame")
    _tl(a, 0.0, t_jaw=20, t_amp=0.7, t_freq=0.5)
    _tl(a, 0.6, t_jaw=4, t_curl=13.2, t_helix=-2.2, t_fly=0.9)
    _tl(a, 1.9, t_sizem=0.01, t_pearl=1.8)
    _tl(a, 2.9, t_pearl=0)
    a.rot("n0", KF({0.0: [0, 0, 0], 0.5: [-24, 0, 0], 1.0: [-8, 0, 0], 3.6: [-8, 0, 0]}, "catmullrom"))
    a.rot("head", KF({0.0: [0, 0, 0], 0.5: [-20, 0, 0], 1.0: [10, 0, 0], 3.6: [10, 0, 0]}, "catmullrom"))
    a.rot("orbit", KF({0.0: [0, 0, 0], 0.8: [0, 0, 0], 3.6: [0, -480, 0]}, "catmullrom"))
    a.pos("orbit", KF({0.0: [0, 0, 0], 0.8: [0, 2, 0], 3.6: [0, 70, 0]}, "catmullrom"))
    a.pos("pearl", KF({0.0: [0, 0, 0], 1.6: [24, 30, 50], 3.6: [24, 70, 50]}, "catmullrom"))
    a.sound(0.1, "farewell"), a.sound(2.0, "vanish")
    a.particle(2.6, "vanish", "chest")
    return a


def mount() -> Anim:
    """Celestial Flight transform: swoop under the master, grow and present the back."""
    a = Anim(ANIM + "mount", DUR["mount"], loop="hold_on_last_frame")
    _tl(a, 0.0, t_fly=1, t_amp=0.6, t_freq=0.55, t_jaw=24, t_curl=0)
    _tl(a, 0.7, t_jaw=4)
    a.rot("spine", KF({0.0: [0, 0, 0], 0.6: [24, 0, -18], 1.2: [-10, 0, 8], 1.8: [0, 0, 0]}, "catmullrom"))
    a.rot("n0", KF({0.0: [0, 0, 0], 0.5: [-26, 0, 0], 1.8: [0, 0, 0]}, "catmullrom"))
    a.sound(0.0, "roar_short"), a.sound(0.4, "whoosh")
    a.particle(0.2, "mist_burst", "chest")
    return a


def ride() -> Anim:
    a = Anim(ANIM + "ride", loop=True)
    _tl(a, 0.0, t_fly=1, t_amp=0.55, t_freq=0.5, t_jaw=4)
    spd = clamp(V("spd") / 14, 0, 1)
    a.rot("n0", [spd * 8, 0, 0])
    a.rot("head", [spd * -6, 0, 0])
    return a


def mountain() -> Anim:
    """Mountain Ascension: rear up (anticipation), dive and slam (execution), spires erupt (impact), recover."""
    a = Anim(ANIM + "mountain", DUR["mountain"], loop="hold_on_last_frame")
    _tl(a, 0.0, t_amp=0.35, t_freq=0.25, t_jaw=10, t_fly=0.4)
    _tl(a, 0.5, t_jaw=36)
    _tl(a, 1.2, t_jaw=14, t_amp=0.2)
    _tl(a, 2.4, t_amp=1, t_freq=0.32, t_jaw=4)
    a.rot("spine", KF({0.0: [0, 0, 0], 0.9: [-48, 0, 0], 1.1: [-52, 0, 0], 1.45: [34, 0, 0], 1.9: [26, 0, 0],
                       2.6: [6, 0, 0], 3.6: [0, 0, 0]}, "catmullrom"))
    a.pos("spine", KF({0.0: [0, 0, 0], 1.0: [0, 14, 6], 1.45: [0, -6, -10], 2.0: [0, -4, -8], 3.6: [0, 0, 0]},
                      "catmullrom"))
    a.rot("n0", KF({0.0: [0, 0, 0], 0.9: [-20, 0, 0], 1.45: [26, 0, 0], 2.4: [10, 0, 0], 3.6: [0, 0, 0]}, "catmullrom"))
    a.rot("head", KF({0.0: [0, 0, 0], 0.9: [-24, 0, 0], 1.45: [18, 0, 0], 3.6: [0, 0, 0]}, "catmullrom"))
    for key in ("fr", "fl"):
        a.rot(f"leg_{key}_u", KF({0.0: [0, 0, 0], 0.9: [-60, 0, 0], 1.3: [-80, 0, 0], 1.5: [10, 0, 0],
                                  2.6: [0, 0, 0], 3.6: [0, 0, 0]}, "catmullrom"))
        a.rot(f"leg_{key}_l", KF({0.0: [0, 0, 0], 0.9: [30, 0, 0], 1.5: [-30, 0, 0], 2.6: [0, 0, 0]}, "catmullrom"))
        a.rot(f"leg_{key}_f", KF({0.0: [0, 0, 0], 1.3: [-30, 0, 0], 1.5: [40, 0, 0], 2.6: [0, 0, 0]}, "catmullrom"))
    for b in LM.BODY_BONES[:10]:
        a.rot(b, KF({0.0: [0, 0, 0], 1.0: [5, 0, 0], 1.45: [-4, 0, 0], 2.6: [0, 0, 0]}, "catmullrom"))
    a.sound(0.4, "roar"), a.sound(1.4, "slam")
    a.particle(1.45, "impact_dust", "foot_fr")
    a.particle(1.45, "impact_dust", "foot_fl")
    return a


def mandate() -> Anim:
    """Mandate of Heaven: soar skyward and call the storm, circle it while lightning falls, descend."""
    a = Anim(ANIM + "mandate", DUR["mandate"], loop="hold_on_last_frame")
    _tl(a, 0.0, t_fly=1, t_amp=0.7, t_freq=0.55, t_jaw=8)
    _tl(a, 1.0, t_jaw=40)
    _tl(a, 1.8, t_jaw=10, t_amp=0.9)
    for t in (2.6, 3.8, 5.0, 6.2):
        _tl(a, t, t_jaw=30)
        _tl(a, t + 0.4, t_jaw=8)
    _tl(a, 7.4, t_fly=0.3, t_amp=1, t_freq=0.32, t_jaw=4)
    a.rot("spine", KF({0.0: [0, 0, 0], 0.8: [-55, 0, 0], 1.6: [-30, 0, 0], 2.2: [0, 0, 24], 7.0: [0, 0, 24],
                       7.6: [16, 0, 0], 9.0: [0, 0, 0]}, "catmullrom"))
    a.rot("n0", KF({0.0: [0, 0, 0], 1.0: [-30, 0, 0], 1.8: [0, 0, 0], 9.0: [0, 0, 0]}, "catmullrom"))
    a.rot("head", KF({0.0: [0, 0, 0], 1.0: [-30, 0, 0], 1.8: [10, 0, 0], 2.6: [18, -10, 0], 9.0: [0, 0, 0]},
                     "catmullrom"))
    a.sound(0.9, "roar"), a.sound(0.2, "whoosh")
    a.particle(1.0, "roar_breath", "mouth")
    return a


def prosperity() -> Anim:
    """Infinite Prosperity: coil around the raised Pearl, spin the ritual, burst into a shower of wealth."""
    a = Anim(ANIM + "prosperity", DUR["prosperity"], loop="hold_on_last_frame")
    _tl(a, 0.0, t_amp=0.5, t_freq=0.45, t_fly=0.6, t_jaw=6)
    _tl(a, 0.6, t_curl=13.2, t_helix=-2.0, t_pearl=2.6, t_pearl_far=0.0)
    _tl(a, 4.5, t_pearl=4.0, t_jaw=34)
    _tl(a, 5.0, t_pearl=1.2, t_jaw=8)
    _tl(a, 5.6, t_curl=0, t_helix=0, t_amp=1, t_freq=0.32, t_fly=0.25, t_pearl=1, t_jaw=4)
    a.rot("orbit", KF({0.0: [0, 0, 0], 0.6: [0, 0, 0], 2.0: [0, -200, 0], 4.6: [0, -620, 0], 5.6: [0, -720, 0],
                       8.0: [0, -720, 0]}, "catmullrom"))
    a.pos("orbit", KF({0.0: [0, 0, 0], 1.4: [0, 6, 0], 4.6: [0, 12, 0], 6.0: [0, 2, 0], 8.0: [0, 0, 0]},
                      "catmullrom"))
    a.pos("pearl", KF({0.0: [0, 0, 0], 1.2: [24, 40, 50], 4.4: [24, 46, 50], 4.8: [24, 50, 50], 5.6: [24, 40, 50],
                       7.2: [0, 0, 0], 8.0: [0, 0, 0]}, "catmullrom"))
    a.rot("n0", KF({0.0: [0, 0, 0], 1.0: [-30, 0, 0], 4.6: [-26, 0, 0], 5.0: [-40, 0, 0], 6.0: [0, 0, 0]},
                   "catmullrom"))
    a.rot("head", KF({0.0: [0, 0, 0], 1.0: [-20, 0, 0], 4.6: [-25, 0, 0], 5.0: [-35, 0, 0], 6.0: [0, 0, 0]},
                     "catmullrom"))
    a.sound(0.2, "ritual"), a.sound(4.6, "roar_short")
    a.particle(4.7, "gold_burst", "pearl")
    return a


def empire() -> Anim:
    """Celestial Empire: colossal transformation, coil about the giant Pearl, charge, unleash, finale."""
    a = Anim(ANIM + "empire", DUR["empire"], loop="hold_on_last_frame")
    _tl(a, 0.0, t_amp=0.6, t_freq=0.4, t_fly=1, t_jaw=8, t_glow=2)
    _tl(a, 0.8, t_jaw=44)
    _tl(a, 2.4, t_jaw=8)
    _tl(a, 3.2, t_curl=13.2, t_helix=-1.2, t_pearl=0, t_amp=0.4)
    _tl(a, 6.5, t_amp=0.25, t_freq=0.8)
    _tl(a, 9.6, t_jaw=50)
    _tl(a, 11.4, t_jaw=10, t_curl=0, t_helix=0, t_amp=0.8, t_freq=0.4)
    _tl(a, 12.6, t_pearl=1, t_jaw=4, t_amp=1, t_fly=0.3, t_glow=1)
    a.rot("spine", KF({0.0: [0, 0, 0], 0.8: [-50, 0, 0], 2.4: [-20, 0, 0], 3.2: [0, 0, 0], 9.4: [0, 0, 0],
                       10.0: [-26, 0, 0], 10.5: [30, 0, 0], 11.4: [10, 0, 0], 14.0: [0, 0, 0]}, "catmullrom"))
    a.rot("orbit", KF({0.0: [0, 0, 0], 3.2: [0, 0, 0], 6.5: [0, -300, 0], 9.4: [0, -560, 0], 10.4: [0, -620, 0],
                       11.6: [0, -700, 0], 12.6: [0, -720, 0], 14.0: [0, -720, 0]}, "catmullrom"))
    a.rot("n0", KF({0.0: [0, 0, 0], 0.8: [-30, 0, 0], 2.4: [0, 0, 0], 9.6: [-20, 0, 0], 10.4: [30, 0, 0],
                    11.6: [0, 0, 0]}, "catmullrom"))
    a.rot("head", KF({0.0: [0, 0, 0], 0.8: [-28, 0, 0], 2.4: [0, 0, 0], 9.6: [-25, 0, 0], 10.4: [35, 0, 0],
                      11.6: [0, 0, 0]}, "catmullrom"))
    a.sound(0.7, "roar"), a.sound(9.7, "roar")
    a.particle(0.9, "roar_breath", "mouth")
    a.particle(10.2, "roar_breath", "mouth")
    return a


def all_anims():
    return [swim(), limbs(), flow(), summon(), dismiss(), mount(), ride(), mountain(), mandate(), prosperity(),
            empire()]


# ---------------------------------------------------------------- controller

STATE_ANIMS = {
    "follow": [], "summon": ["summon"], "dismiss": ["dismiss"], "mount": ["mount"], "ride": ["ride"],
    "mountain": ["mountain"], "mandate": ["mandate"], "prosperity": ["prosperity"], "empire": ["empire"],
}


def controller() -> Controller:
    c = Controller("controller.animation.mythos.long.pose", "follow")
    pose = P(PROP_POSE)
    for name, pid in POSES.items():
        trans = [(other, pose.eq(oid)) for other, oid in POSES.items() if other != name]
        entry = [molang_block(FOLLOW_ENTRY)] if name == "follow" else None
        c.state(name, animations=STATE_ANIMS[name], transitions=trans, blend=0.6 if name != "dismiss" else 0.3,
                on_entry=entry)
    return c


# ---------------------------------------------------------------- client-side simulation (previews/tests)

class Sim:
    """Steps pre_animation, timelines and on_entry like the client to preview choreography."""

    def __init__(self, props=None):
        self.env = dict(INIT)
        self.env["props"] = {PROP_SIZE: 1.0, PROP_CURL: 0.0, PROP_POSE: 0}
        if props:
            self.env["props"].update(props)
        self.env.update({"q.delta_time": 0.05, "q.life_time": 0.0, "q.yaw_speed": 0.0, "q.vertical_speed": 0.0,
                         "q.ground_speed": 0.0})
        self.anims = {a.name.split(".")[-1]: a for a in all_anims()}
        self.pre = pre_animation()
        self.state = None
        self.state_t = 0.0
        self.fired = set()

    def _exec(self, block: str):
        for stmt in block.split(";"):
            if "=" in stmt:
                k, v = stmt.split("=", 1)
                self.env[k.strip()] = float(v)

    def step(self, dt=0.05):
        pose_id = int(self.env["props"][PROP_POSE])
        name = [n for n, i in POSES.items() if i == pose_id][0]
        if name != self.state:
            self.state, self.state_t, self.fired = name, 0.0, set()
            if name == "follow":
                for k, v in FOLLOW_ENTRY:
                    self.env[k] = v.v
        for an in STATE_ANIMS[name]:
            a = self.anims[an]
            for t, blocks in a.timeline.items():
                if t <= self.state_t + 1e-6 and (an, t) not in self.fired:
                    self.fired.add((an, t))
                    for b in blocks:
                        self._exec(b)
        self.env["q.delta_time"] = dt
        for k, e in self.pre:
            self.env[k] = evaluate(e, self.env)
        self.env["q.life_time"] += dt
        self.state_t += dt

    def pose(self):
        parts = [(self.anims[n], self.env["q.life_time"], 1.0) for n in ("swim", "limbs", "flow")]
        for an in STATE_ANIMS[self.state]:
            parts.append((self.anims[an], self.state_t, 1.0))
        return combine(parts, self.env)
