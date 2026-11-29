"""
Animations for Guardian No.004 - DUSK LAMPLIGHTER, and for its two props.

The Lamplighter shares its skeleton with the other guardians, so the generic motions (ambient
layer, summon / desummon, jabs, the barrage) are built by the same functions with the
Lamplighter's own idle stance: bolt upright, hands clasped behind its back. Its own moves are
small and exact - a touch, a pinch of thumb and forefinger beside the lantern, two cupped hands
opening, a breath across an open palm - until the last one, in which it bows and pours itself
into whatever stands in front of it.

Bones the others do not have: `flame` (the lantern flame: flickers in the ambient layer, flares
on the pinch, leans on the breath), `candle_flame`, `fingers_[rl]` (forefinger) and `thumb_[rl]`.
`halo` is the candle-clock, `halo_ring` its hour rings.

POSES / TIMING mirror src/guardians/dusk_lamplighter/poses.ts (tools/validate.py checks it).
"""
from __future__ import annotations

import math
from typing import Dict, List, Tuple

import sentinel_anims as sa
import sovereign_anims as sva
from animkit import Anim, Vec3
from mender_anims import _hold

NS = "animation.astral.lamplighter."
ENTITY_ID = "astral:dusk_lamplighter"
GEOMETRY_ID = "geometry.astral.dusk_lamplighter"
TEXTURE_PATH = "textures/entity/astral/dusk_lamplighter"
RENDER_CONTROLLER = "controller.render.astral.lamplighter"
PROP_RENDER_CONTROLLER = "controller.render.astral.prop"
MOTH_RENDER_CONTROLLER = "controller.render.astral.moth"
MOTH_ID, MOTH_ANIM = "astral:cinder_moth", "animation.astral.cinder_moth.flap"
BUBBLE_ID, BUBBLE_ANIM = "astral:haze_bubble", "animation.astral.haze_bubble.wobble"

POSES: Dict[int, Tuple[str, str, float]] = {
    0: ("idle", "idle_pose", 0.08),
    1: ("summon", "summon", 0.2),
    2: ("desummon", "desummon", 0.05),
    3: ("attack_r", "attack_r", 0.18),
    4: ("attack_l", "attack_l", 0.18),
    5: ("barrage", "barrage", 0.06),
    6: ("barrage_end", "barrage_end", 0.2),
    7: ("plant", "plant", 0.18),
    8: ("pinch", "pinch", 0.2),
    9: ("release", "release", 0.22),
    10: ("breath", "breath", 0.22),
    11: ("hide", "hide", 0.05),
    12: ("hidden", "hidden", 0.15),      # the guardian is inside a host: the whole model is scale 0 (looping)
}
POSE_ID = {v[0]: k for k, v in POSES.items()}

TIMING = {
    "summon": {"length": 0.8},
    "desummon": {"length": 0.5},
    "attack": {"impact": 0.10, "length": 0.4},
    "barrage": {"beat": 0.1, "loop": 0.4},
    "barrage_end": {"impact": 0.20, "length": 0.7},
    "plant": {"impact": 0.20, "length": 0.5},
    "pinch": {"impact": 0.15, "length": 0.6},
    "release": {"impact": 0.30, "length": 0.8},
    "breath": {"impact": 0.25, "length": 0.7},
    "hide": {"impact": 0.60, "length": 0.8},
    "hidden": {"loop": 0.1},
}
HIDE_REACH = 24.0            # units the body has streamed forward by the hide's impact (1.5 blocks)

# Bolt upright, hands clasped behind its back. The upper arms hang straight and are turned (the 236 degrees)
# so the elbows bend backwards and inwards; written the long way round so that, from here, an arm coming to the
# front swings out past the side of the coat rather than through it.
IDLE: Dict[str, Dict[str, Vec3]] = {
    "arm_r": {"rotation": (3, 236, 9)},
    "forearm_r": {"rotation": (-67, 0, 0)},
    "hand_r": {"rotation": (0, 0, 0)},
    "fingers_r": {"rotation": (14, 0, 0)},
    "thumb_r": {"rotation": (0, 0, 0)},
    "arm_l": {"rotation": (3, -236, -9)},
    "forearm_l": {"rotation": (-67, 0, 0)},
    "hand_l": {"rotation": (0, 0, 0)},
    "fingers_l": {"rotation": (14, 0, 0)},
    "thumb_l": {"rotation": (0, 0, 0)},
    "chest": {"rotation": (-3, 0, 0)},
    "torso": {"rotation": (0, 0, 0)},
    "head": {"rotation": (0, 0, 0)},
    "leg_r": {"rotation": (0, 0, 1)},
    "shin_r": {"rotation": (3, 0, 0)},
    "foot_r": {"rotation": (24, 0, 0)},
    "leg_l": {"rotation": (0, 0, -1)},
    "shin_l": {"rotation": (3, 0, 0)},
    "foot_l": {"rotation": (24, 0, 0)},
}

# Hand positions found with a small solver against the model (palm position / facing / finger direction).
PINCH_ARM = {"arm_l": (-52, -48, -49), "forearm_l": (-117, -33, -24), "hand_l": (-69, -135, 68)}
PINCH_OPEN = {"fingers_l": (-10, 0, 0), "thumb_l": (-16, 0, 20)}
PINCH_SHUT = {"fingers_l": (63, 0, 0), "thumb_l": (49, 7, -17)}
BREATH_ARM = {"arm_l": (-59, 21, 5), "forearm_l": (-99, 20, 0), "hand_l": (-68, 155, -4)}
CUP_ARM = {"arm_l": (-51, 35, -48), "forearm_l": (-100, 21, 0), "hand_l": (-45, -148, -42)}
OPEN_ARM = {"arm_l": (-71, 0, -10), "forearm_l": (-57, 0, 8), "hand_l": (-35, -170, -21)}
CHEST_ARM = {"arm_r": (-30, -14, -3), "forearm_r": (-84, -49, -10), "hand_r": (29, 118, 9)}
PLANT_ARM = {"arm_r": (-86, -19, 27), "forearm_r": (0, 0, 0), "hand_r": (-86, 26, 16)}


def _mirror(v: Vec3) -> Vec3:
    return (v[0], -v[1], -v[2])


def _idle(bone: str) -> Vec3:
    return IDLE[bone]["rotation"]


class _as_lamplighter:
    """Run the shared animation builders with the Lamplighter's namespace and idle stance."""

    def __enter__(self):
        self._saved = (sa.NS, sa.IDLE)
        sa.NS, sa.IDLE = NS, IDLE
        return self

    def __exit__(self, *exc):
        sa.NS, sa.IDLE = self._saved
        return False


def _flicker(speed: float, phase: float, amp: float = 1.0):
    """(molang triple, python twin) for a flame's scale: two unrelated sines, taller when thinner."""
    def mol(a, s, p):
        return f"math.sin(q.life_time * {s:g} + {p:g}) * {a:g}"
    y = f"1.0 + {mol(0.09 * amp, speed, phase)} + {mol(0.06 * amp, speed * 2.3, phase + 50)}"
    x = f"1.0 - {mol(0.05 * amp, speed, phase)}"

    def fn(t, env):
        s1 = math.sin(math.radians(t * speed + phase))
        s2 = math.sin(math.radians(t * speed * 2.3 + phase + 50))
        return (1.0 - 0.05 * amp * s1, 1.0 + 0.09 * amp * s1 + 0.06 * amp * s2, 1.0 - 0.05 * amp * s1)
    return [x, y, x], fn


# --------------------------------------------------------------------------- always-on layers

def ambient() -> Anim:
    """The shared breathing / cloth layer; the clock-work of the other halos becomes a candle-clock and two flames."""
    a = sa.ambient()
    for bone in ("halo_ring", "hand_minute", "hand_hour"):
        a.tracks.pop(bone, None)
    a.expr("halo_ring", "rotation", [0, "q.life_time * -30.0", 0], lambda t, env: (0, t * -30.0, 0))
    a.expr("halo", "position", [0, "math.sin(q.life_time * 80.0 + 30.0) * 0.8", 0],
           lambda t, env: (0, math.sin(math.radians(t * 80.0 + 30.0)) * 0.8, 0))
    for bone, speed, phase in (("flame", 970.0, 0.0), ("candle_flame", 1130.0, 140.0)):
        mol, fn = _flicker(speed, phase)
        a.expr(bone, "scale", mol, fn)
        a.expr(bone, "rotation", [f"math.sin(q.life_time * 410.0 + {phase:g}) * 4.0", 0,
                                  f"math.sin(q.life_time * 530.0 + {phase + 70:g}) * 5.0"],
               lambda t, env, p=phase: (math.sin(math.radians(t * 410.0 + p)) * 4.0, 0,
                                        math.sin(math.radians(t * 530.0 + p + 70)) * 5.0))
    return a


def idle_pose() -> Anim:
    a = Anim(NS + "idle_pose", 4.0, True)
    for bone, chans in IDLE.items():
        for ch, v in chans.items():
            a.key(bone, ch, 0.0, v)
    # the lantern turns a little, one way and then the other, as if counting the lamps in the street
    for t, yaw, k in ((0.0, 0, 0.0), (1.0, 7, 1.0), (2.0, 0, 0.0), (3.0, -7, 1.0), (4.0, 0, 0.0)):
        a.rot("head", t, (-1 * k, yaw, 0))
        a.rot("chest", t, (-3 - 1.5 * k, yaw * 0.25, 0))
        a.rot("foot_r", t, (24 + 3 * k, 0, 0))
        a.rot("foot_l", t, (24 + 3 * k, 0, 0))
    return a


# --------------------------------------------------------------------------- 2 - Slow Match: the touch ...

def plant() -> Anim:
    """Slow Match (touch): one step in and two fingers laid, lightly, on whatever is to be primed."""
    a = Anim(NS + "plant", 0.5, "hold_on_last_frame")
    ti = 0.20
    a.pos("body", 0.0, (0, 0, 0)).pos("body", ti, (0, -0.5, -4.0), "out3").pos("body", 0.3, (0, -0.5, -3.8))
    a.rot("body", 0.0, (0, 0, 0)).rot("body", ti, (7, 0, 0), "out3").rot("body", 0.3, (6, 0, 0))
    a.rot("torso", 0.0, (0, 0, 0)).rot("torso", ti, (0, -16, 0), "out3").rot("torso", 0.3, (0, -15, 0))
    a.rot("head", 0.0, _idle("head")).rot("head", ti, (6, 10, 0), "out3").rot("head", 0.3, (6, 10, 0))
    for bone, v in PLANT_ARM.items():
        a.rot(bone, 0.0, _idle(bone)).rot(bone, ti, v, "out3").rot(bone, 0.3, v)
    a.rot("fingers_r", 0.0, _idle("fingers_r")).rot("fingers_r", ti, (0, 0, 0), "out3")
    a.rot("leg_r", 0.0, _idle("leg_r")).rot("leg_r", ti, (-20, 0, 1), "out3")
    a.rot("shin_r", 0.0, _idle("shin_r")).rot("shin_r", ti, (14, 0, 0), "out3")
    a.rot("leg_l", 0.0, _idle("leg_l")).rot("leg_l", ti, (12, 0, -1), "out3")
    a.rot("tasset_f", 0.0, (0, 0, 0)).rot("tasset_f", ti, (-12, 0, 0), "out3")
    for s in "rl":
        a.rot(f"cape_{s}1", 0.0, (0, 0, 0)).rot(f"cape_{s}1", ti + 0.04, (22, 0, 0), "out3").rot(f"cape_{s}1", 0.5, (0, 0, 0))
    _hold(a, 0.3)
    sa.settle(a, 0.5)
    a.particle(ti - 0.02, "fist_streak", "fist_r")
    return sa.fill_idle(a)


# --------------------------------------------------------------------------- ... and the pinch

def pinch() -> Anim:
    """Slow Match (pinch): a hand raised beside the lantern, thumb and forefinger closed on nothing - and
    somewhere else, something goes out. The flame flares in the instant the fingers meet."""
    a = Anim(NS + "pinch", 0.6, "hold_on_last_frame")
    t_up, ti, t_hold = 0.10, 0.15, 0.34
    for bone, v in PINCH_ARM.items():
        a.rot(bone, 0.0, _idle(bone)).rot(bone, t_up, v, "out3").rot(bone, t_hold, v)
    for bone in ("fingers_l", "thumb_l"):                 # held apart, then snapped shut
        a.rot(bone, 0.0, _idle(bone)).rot(bone, t_up - 0.04, PINCH_OPEN[bone], "out").rot(bone, ti - 0.04, PINCH_OPEN[bone])
        a.rot(bone, ti, PINCH_SHUT[bone], "in3").rot(bone, t_hold, PINCH_SHUT[bone])
    a.rot("head", 0.0, _idle("head")).rot("head", t_up, (0, -9, -5), "out3").rot("head", ti + 0.03, (-5, -11, -6), "out3").rot("head", t_hold, (-2, -9, -5))
    a.rot("chest", 0.0, _idle("chest")).rot("chest", t_up, (-5, 0, 0), "out3").rot("chest", t_hold, (-5, 0, 0))
    a.pos("body", 0.0, (0, 0, 0)).pos("body", ti, (0, 0.8, 0), "out3").pos("body", t_hold, (0, 0.6, 0))
    a.rot("pauldron_l", 0.0, (0, 0, 0)).rot("pauldron_l", t_up, (0, 0, -14), "out3").rot("pauldron_l", t_hold, (0, 0, -14))
    _hold(a, t_hold)
    sa.settle(a, 0.6)
    for bone, top, wide in (("flame", 1.3, 1.7), ("candle_flame", 1.8, 1.4)):
        a.scl(bone, 0.0, 1.0).scl(bone, ti - 0.02, 1.0, "hold").scl(bone, ti + 0.03, (wide, top, wide), "out3").scl(bone, 0.45, 1.0)
    a.particle(ti, "fist_streak", "fist_l")
    return sa.fill_idle(a)


# --------------------------------------------------------------------------- 3 - Cinder Moth

def release() -> Anim:
    """Cinder Moth: both hands cupped at the chest around something small and warm, then opened to let it go."""
    a = Anim(NS + "release", 0.8, "hold_on_last_frame")
    t_cup, t_go, ti, t_hold = 0.16, 0.24, 0.30, 0.52
    for bone, cup in CUP_ARM.items():
        opened = OPEN_ARM[bone]
        for b, c, o in ((bone, cup, opened), (bone.replace("_l", "_r"), _mirror(cup), _mirror(opened))):
            a.rot(b, 0.0, _idle(b)).rot(b, t_cup, c, "out3").rot(b, t_go, c).rot(b, ti, o, "out3").rot(b, t_hold, o)
    for s in "rl":
        a.rot(f"fingers_{s}", 0.0, _idle(f"fingers_{s}")).rot(f"fingers_{s}", t_cup, (38, 0, 0), "out3").rot(f"fingers_{s}", t_go, (38, 0, 0))
        a.rot(f"fingers_{s}", ti, (-6, 0, 0), "out3").rot(f"fingers_{s}", t_hold, (-6, 0, 0))
        a.rot(f"cape_{s}1", 0.0, (0, 0, 0)).rot(f"cape_{s}1", ti + 0.06, (20, 0, 0), "out3").rot(f"cape_{s}1", 0.8, (0, 0, 0))
    a.rot("chest", 0.0, _idle("chest")).rot("chest", t_cup, (6, 0, 0), "out3").rot("chest", t_go, (7, 0, 0)).rot("chest", ti, (-8, 0, 0), "out3").rot("chest", t_hold, (-7, 0, 0))
    a.rot("head", 0.0, _idle("head")).rot("head", t_cup, (14, 0, 0), "out3").rot("head", t_go, (15, 0, 0)).rot("head", ti + 0.06, (-14, 0, 0), "out3").rot("head", t_hold, (-16, 0, 0))
    a.pos("body", 0.0, (0, 0, 0)).pos("body", t_go, (0, -0.6, 0.5), "out").pos("body", ti, (0, 0.8, -1.5), "out3").pos("body", t_hold, (0, 0.6, -1.3))
    _hold(a, t_hold)
    sa.settle(a, 0.8)
    a.scl("flame", 0.0, 1.0).scl("flame", t_go, 0.85).scl("flame", ti + 0.04, 1.35, "out3").scl("flame", 0.6, 1.0)
    a.particle(ti - 0.02, "fist_streak", "fist_l").particle(ti - 0.02, "fist_streak", "fist_r")
    return sa.fill_idle(a)


# --------------------------------------------------------------------------- 4 - Haze

def breath() -> Anim:
    """Haze: an open palm held up before the lantern, and a breath across it - the flame leans with it."""
    a = Anim(NS + "breath", 0.7, "hold_on_last_frame")
    t_up, t_in, ti, t_hold = 0.14, 0.19, 0.25, 0.44
    for bone, v in BREATH_ARM.items():
        a.rot(bone, 0.0, _idle(bone)).rot(bone, t_up, v, "out3").rot(bone, t_hold, v)
    a.rot("fingers_l", 0.0, _idle("fingers_l")).rot("fingers_l", t_up, (-4, 0, 0), "out3")
    a.rot("thumb_l", 0.0, _idle("thumb_l")).rot("thumb_l", t_up, (-10, 0, 14), "out3")
    a.rot("head", 0.0, _idle("head")).rot("head", t_in, (-9, -4, 0), "out").rot("head", ti, (21, -4, 0), "in").rot("head", ti + 0.1, (15, -4, 0), "out").rot("head", t_hold, (10, -4, 0))
    a.rot("chest", 0.0, _idle("chest")).rot("chest", t_in, (-7, 0, 0), "out").rot("chest", ti, (7, 0, 0), "in").rot("chest", t_hold, (4, 0, 0))
    a.pos("body", 0.0, (0, 0, 0)).pos("body", t_in, (0, 0.5, 0.8), "out").pos("body", ti, (0, 0, -1.6), "in").pos("body", t_hold, (0, 0, -1.0))
    _hold(a, t_hold)
    sa.settle(a, 0.7)
    # the flame is drawn back with the in-breath, then blown flat and forward
    a.rot("flame", 0.0, (0, 0, 0)).rot("flame", t_in, (-16, 0, 0), "out").rot("flame", ti, (46, 0, 0), "in").rot("flame", ti + 0.12, (-10, 0, 0)).rot("flame", 0.55, (0, 0, 0))
    a.scl("flame", 0.0, 1.0).scl("flame", t_in, (1.1, 1.15, 1.1), "out").scl("flame", ti, (0.85, 1.5, 0.85), "in").scl("flame", ti + 0.14, (1.0, 0.8, 1.0)).scl("flame", 0.55, 1.0)
    a.particle(ti, "fist_streak", "fist_l")
    return sa.fill_idle(a)


# --------------------------------------------------------------------------- U - LAST LIGHT

def hide() -> Anim:
    """LAST LIGHT (cast): a bow, a hand on its chest - then the whole figure thins, pours forward and is gone.
    By the impact it is scale 0 and HIDE_REACH units ahead; `hidden` takes over from there."""
    a = Anim(NS + "hide", 0.8, "hold_on_last_frame")
    t_bow, t_go, ti = 0.22, 0.30, 0.60
    for bone, v in CHEST_ARM.items():
        a.rot(bone, 0.0, _idle(bone)).rot(bone, t_bow, v, "out3")
    a.rot("fingers_r", 0.0, _idle("fingers_r")).rot("fingers_r", t_bow, (4, 0, 0), "out3")
    a.rot("torso", 0.0, (0, 0, 0)).rot("torso", t_bow, (14, 0, 0), "out").rot("torso", t_go, (16, 0, 0))
    a.rot("chest", 0.0, _idle("chest")).rot("chest", t_bow, (12, 0, 0), "out").rot("chest", t_go, (13, 0, 0))
    a.rot("head", 0.0, _idle("head")).rot("head", t_bow, (16, 0, 0), "out").rot("head", t_go, (18, 0, 0)).rot("head", ti, (-20, 0, 0), "in")
    a.rot("leg_r", 0.0, _idle("leg_r")).rot("leg_r", t_bow, (14, 0, 1), "out").rot("leg_r", ti, (30, 0, 1), "in")
    a.rot("shin_r", 0.0, _idle("shin_r")).rot("shin_r", t_bow, (16, 0, 0), "out")
    a.rot("leg_l", 0.0, _idle("leg_l")).rot("leg_l", ti, (22, 0, -1), "in")
    a.rot("body", 0.0, (0, 0, 0)).rot("body", t_bow, (9, 0, 0), "out").rot("body", t_go, (10, 0, 0)).rot("body", ti, (64, 0, 0), "in")
    a.pos("body", 0.0, (0, 0, 0)).pos("body", t_bow, (0, -0.8, -0.5), "out").pos("body", t_go, (0, -0.8, -0.8))
    a.pos("body", ti, (0, 3.0, -HIDE_REACH), "in").pos("body", 0.8, (0, 3.0, -HIDE_REACH), "hold")
    a.scl("body", 0.0, 1.0).scl("body", t_go, 1.0, "hold").scl("body", 0.45, (0.6, 0.72, 1.45), "out").scl("body", ti, (0.0, 0.0, 0.0), "in")
    a.scl("body", 0.8, (0.0, 0.0, 0.0), "hold")
    for s in "rl":
        a.rot(f"cape_{s}1", 0.0, (0, 0, 0)).rot(f"cape_{s}1", t_bow, (-10, 0, 0), "out").rot(f"cape_{s}1", ti, (60, 0, 0), "in")
        a.rot(f"cape_{s}2", 0.0, (0, 0, 0)).rot(f"cape_{s}2", ti, (30, 0, 0), "in")
    a.rot("tasset_f", 0.0, (0, 0, 0)).rot("tasset_f", t_bow, (10, 0, 0), "out")
    a.scl("flame", 0.0, 1.0).scl("flame", t_bow, 0.8).scl("flame", t_go + 0.04, (1.5, 2.1, 1.5), "out3")
    # the ring of script: written out under its feet as it bows, flaring as it goes, then guttering
    a.scl("fx_ring", 0.0, 0.0).scl("fx_ring", t_bow, 1.0, "out_back").scl("fx_ring", t_go, 0.96)
    a.scl("fx_ring", t_go + 0.08, 1.18, "out3").scl("fx_ring", ti, 1.1).scl("fx_ring", 0.78, 0.0, "in")
    a.rot("fx_ring", 0.0, (0, 0, 0)).rot("fx_ring", 0.8, (0, -120, 0), "linear")
    a.particle(0.04, "charge", "core").particle(t_go + 0.02, "heavy_trail", "core").particle(t_go + 0.18, "heavy_trail", "core")
    return sa.fill_idle(a)


# --------------------------------------------------------------------------- registry

def build_all() -> Dict[str, Anim]:
    with _as_lamplighter():
        ar = sa.attack_r()
        anims = [ambient(), sa.hidden(), sa.aim(), idle_pose(), sa.move(), sa.summon(), sa.desummon(), ar,
                 sa.mirrored(ar, NS + "attack_l"), sa.barrage(), sa.barrage_end(), plant(), pinch(), release(),
                 breath(), hide()]
    return {a.name[len(NS):]: a for a in anims}


PARTICLE_ALIASES = {
    "aura": "astral:lmp_aura",
    "aura_motes": "astral:lmp_aura_motes",
    "aura_stopped": "astral:lmp_aura_stopped",
    "summon_burst": "astral:lmp_summon_burst",
    "summon_ring": "astral:lmp_summon_ring",
    "desummon_burst": "astral:lmp_desummon_burst",
    "fist_streak": "astral:lmp_fist_streak",
    "heavy_trail": "astral:lmp_heavy_trail",
    "charge": "astral:lmp_charge",
}


def controllers_file() -> dict:
    def cond(pid: int) -> str:
        return f"q.property('astral:pose') == {pid}"
    states = {"boot": {"animations": ["hidden"], "transitions": [{name: cond(pid)} for pid, (name, _, _) in POSES.items()]}}
    for pid, (name, anim, blend) in POSES.items():
        states[name] = {"animations": [anim],
                        "transitions": [{n2: cond(p2)} for p2, (n2, _, _) in POSES.items() if p2 != pid],
                        "blend_transition": blend, "blend_via_shortest_path": True}
    base = sa.controllers_file()["animation_controllers"]
    # no aura while it is being dismissed, pouring itself into a host, or inside one
    gone = [POSE_ID["desummon"], POSE_ID["hide"], POSE_ID["hidden"]]
    seen = " && ".join(f"q.property('astral:pose') != {p}" for p in gone)
    unseen = " || ".join(f"q.property('astral:pose') == {p}" for p in gone)
    aura = {"initial_state": "off", "states": {
        "off": {"transitions": [{"on": seen}]},
        "on": {"particle_effects": [{"effect": "aura", "locator": "core"}, {"effect": "aura_motes", "locator": "feet"}],
               "transitions": [{"off": unseen}]}}}
    return {"format_version": "1.10.0", "animation_controllers": {
        "controller.animation.astral.lamplighter.action": {"initial_state": "boot", "states": states},
        "controller.animation.astral.lamplighter.move": base["controller.animation.astral.sentinel.move"],
        "controller.animation.astral.lamplighter.aura": aura,
    }}


def client_entity(anims: Dict[str, Anim]) -> dict:
    animations = {name: a.name for name, a in anims.items()}
    animations.update({"ctrl_action": "controller.animation.astral.lamplighter.action",
                       "ctrl_move": "controller.animation.astral.lamplighter.move",
                       "ctrl_aura": "controller.animation.astral.lamplighter.aura"})
    return {"format_version": "1.10.0", "minecraft:client_entity": {"description": {
        "identifier": ENTITY_ID,
        "materials": {"default": "entity_emissive_alpha", "ghost": "entity_alphablend"},
        "textures": {"default": TEXTURE_PATH},
        "geometry": {"default": GEOMETRY_ID},
        "animations": animations,
        "scripts": {"animate": ["ambient", "aim", "ctrl_action", "ctrl_move", "ctrl_aura"],
                    "should_update_effects_offscreen": "1.0"},
        "render_controllers": [RENDER_CONTROLLER],
        "particle_effects": dict(PARTICLE_ALIASES),
        "enable_attachables": False,
        "hide_armor": True,
    }}}


def render_controllers_file(ghost_bones: List[str]) -> dict:
    def pose_is(name: str) -> str:
        return f"q.property('astral:pose') == {POSE_ID[name]}"
    blended = list(ghost_bones) + ["fx_ring"]
    visibility = [{"*": True}] + [{b: pose_is("barrage")} for b in ghost_bones] + [{"fx_ring": pose_is("hide")}]
    out = {RENDER_CONTROLLER: {"geometry": "Geometry.default",
                               "materials": [{"*": "Material.default"}] + [{b: "Material.ghost"} for b in blended],
                               "textures": ["Texture.default"], "part_visibility": visibility},
           # the cinder moth: an emissive body with wings of translucent glass
           MOTH_RENDER_CONTROLLER: {"geometry": "Geometry.default",
                                    "materials": [{"*": "Material.default"}, {"wing_r": "Material.ghost"},
                                                  {"wing_l": "Material.ghost"}],
                                    "textures": ["Texture.default"]}}
    # The haze bubble uses the render controller shared by the simple helper entities. The Sovereign's file
    # already defines it; it is only emitted here if that ever stops being the case (no duplicate definitions).
    if PROP_RENDER_CONTROLLER not in sva.render_controllers_file([])["render_controllers"]:
        out[PROP_RENDER_CONTROLLER] = {"geometry": "Geometry.default", "materials": [{"*": "Material.default"}],
                                       "textures": ["Texture.default"]}
    return {"format_version": "1.10.0", "render_controllers": out}


# --------------------------------------------------------------------------- props

FLAP_PERIOD = 0.15
WOBBLE_PERIOD = 1.2


def prop_animations() -> List[Anim]:
    w = 360.0 / FLAP_PERIOD                     # degrees of phase per second
    flap = Anim(MOTH_ANIM, FLAP_PERIOD, True)
    flap.expr("wing_r", "rotation", [0, 0, f"8.0 + math.sin(q.life_time * {w:g}) * 38.0"],
              lambda t, env: (0, 0, 8.0 + math.sin(math.radians(t * w)) * 38.0))
    flap.expr("wing_l", "rotation", [0, 0, f"-8.0 - math.sin(q.life_time * {w:g}) * 38.0"],
              lambda t, env: (0, 0, -8.0 - math.sin(math.radians(t * w)) * 38.0))
    # the body rises on the down-stroke, and the whole moth drifts up and down more slowly, as moths do
    flap.expr("body", "position", [0, f"math.sin(q.life_time * {w:g} + 180.0) * 0.2 + math.sin(q.life_time * 330.0) * 0.5", 0],
              lambda t, env: (0, math.sin(math.radians(t * w + 180.0)) * 0.2 + math.sin(math.radians(t * 330.0)) * 0.5, 0))
    flap.expr("body", "rotation", ["-10.0 + math.sin(q.life_time * 330.0 + 60.0) * 6.0", 0, "math.sin(q.life_time * 210.0) * 7.0"],
              lambda t, env: (-10.0 + math.sin(math.radians(t * 330.0 + 60.0)) * 6.0, 0, math.sin(math.radians(t * 210.0)) * 7.0))

    v = 360.0 / WOBBLE_PERIOD
    wob = Anim(BUBBLE_ANIM, WOBBLE_PERIOD, True)
    wob.expr("wobble", "scale", [f"1.0 + math.sin(q.life_time * {v:g}) * 0.07", f"1.0 - math.sin(q.life_time * {v:g}) * 0.09",
                                 f"1.0 + math.sin(q.life_time * {v:g} + 120.0) * 0.07"],
             lambda t, env: (1.0 + math.sin(math.radians(t * v)) * 0.07, 1.0 - math.sin(math.radians(t * v)) * 0.09,
                             1.0 + math.sin(math.radians(t * v + 120.0)) * 0.07))
    wob.expr("wobble", "rotation", [0, "q.life_time * 24.0", f"math.sin(q.life_time * {v / 2:g}) * 5.0"],
             lambda t, env: (0, t * 24.0, math.sin(math.radians(t * v / 2)) * 5.0))
    wob.expr("wobble", "position", [0, f"math.sin(q.life_time * {v / 2:g} + 40.0) * 0.4", 0],
             lambda t, env: (0, math.sin(math.radians(t * v / 2 + 40.0)) * 0.4, 0))
    return [flap, wob]


def moth_client_entity() -> dict:
    ce = sva.prop_client_entity(MOTH_ID, "geometry.astral.cinder_moth", "textures/entity/astral/cinder_moth", MOTH_ANIM)
    desc = ce["minecraft:client_entity"]["description"]
    desc["materials"] = {"default": "entity_emissive_alpha", "ghost": "entity_alphablend"}
    desc["render_controllers"] = [MOTH_RENDER_CONTROLLER]
    return ce


def bubble_client_entity() -> dict:
    ce = sva.prop_client_entity(BUBBLE_ID, "geometry.astral.haze_bubble", "textures/entity/astral/haze_bubble", BUBBLE_ANIM)
    ce["minecraft:client_entity"]["description"]["materials"] = {"default": "entity_alphablend"}   # see-through
    return ce
