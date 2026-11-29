"""
Animations for Guardian No.005 - VERNAL WARDEN, and for the three living things it raises.

The Warden shares its skeleton with the other guardians, so the generic motions (ambient layer,
summon / desummon, jabs, the barrage) are built by the same functions with the Warden's own idle
stance: one hand held out palm-up at chest height with a seedling in it, the head bowed over it.
Its own moves are a gardener's: a hand laid on a block, two hands cupped over a wound, a palm
pressed to the ground and slowly lifted - and one open-palmed blow that it holds, trembling,
while far too much life goes into something that did not ask for it.

Bones the others do not have: `fingers_[rl]` (the hands close into fists for the shared punches),
`petal_1`..`petal_12` (the flowers of the floral clock; the ambient layer opens them one after
another round the dial, like a hand going round a clock face) and `seedling` (idle pose only).
`halo` is the floral clock, `halo_ring` its turning dial.

The props (sproutling, bramble, thornbloom) each have a one-shot birth animation and a loop,
joined by a two-state animation controller: see prop_controllers_file().

POSES / TIMING mirror src/guardians/vernal_warden/poses.ts (tools/validate.py checks it).
"""
from __future__ import annotations

import math
from typing import Dict, List, Tuple

import sentinel_anims as sa
import sovereign_anims as sva
from animkit import Anim, Vec3
from mender_anims import _hold, _resettle
from warden_model import PETALS

NS = "animation.astral.warden."
ENTITY_ID = "astral:vernal_warden"
GEOMETRY_ID = "geometry.astral.vernal_warden"
TEXTURE_PATH = "textures/entity/astral/vernal_warden"
RENDER_CONTROLLER = "controller.render.astral.warden"
PROP_RENDER_CONTROLLER = "controller.render.astral.prop"

POSES: Dict[int, Tuple[str, str, float]] = {
    0: ("idle", "idle_pose", 0.08),
    1: ("summon", "summon", 0.2),
    2: ("desummon", "desummon", 0.05),
    3: ("attack_r", "attack_r", 0.18),
    4: ("attack_l", "attack_l", 0.18),
    5: ("barrage", "barrage", 0.06),
    6: ("barrage_end", "barrage_end", 0.2),
    7: ("sow", "sow", 0.22),
    8: ("graft", "graft", 0.25),
    9: ("bloom", "bloom", 0.28),
    10: ("overload", "overload", 0.25),
}
POSE_ID = {v[0]: k for k, v in POSES.items()}

TIMING = {
    "summon": {"length": 0.8},
    "desummon": {"length": 0.5},
    "attack": {"impact": 0.10, "length": 0.4},
    "barrage": {"beat": 0.1, "loop": 0.4},
    "barrage_end": {"impact": 0.20, "length": 0.7},
    "sow": {"impact": 0.25, "length": 0.6},
    "graft": {"impact": 0.40, "length": 0.9},
    "bloom": {"impact": 0.30, "length": 0.7},
    "overload": {"impact": 0.50, "length": 1.0},
}

# Hand positions found with a small solver against the model (palm position / facing / finger direction).
SEED_ARM = {"arm_r": (-18, -2, -47), "forearm_r": (-68, 24, 11), "hand_r": (-15, 138, -49)}        # palm up, at the chest
SOW_ARM = {"arm_r": (-18, -4, -8), "forearm_r": (-61, -9, 0), "hand_r": (-95, 4, 31)}             # palm on a block ahead
GRAFT_ARM = {"arm_r": (-10, -24, -33), "forearm_r": (-83, 0, 0), "hand_r": (-74, -34, 22)}        # (mirrored for the left)
PRESS_ARM = {"arm_l": (-16, 6, 10), "forearm_l": (-21, 40, -14), "hand_l": (-70, -41, -20)}       # palm down, low
LIFT_ARM = {"arm_l": (-23, 6, 2), "forearm_l": (-44, 23, 0), "hand_l": (-21, -15, -19)}           # palm down, waist high
STRIKE_ARM = {"arm_r": (-116, -8, 0), "forearm_r": (-3, 0, 0), "hand_r": (-72, 0, 0)}             # open palm, straight ahead
#   (the arm is raised past the horizontal by as much as the body leans into the blow, so the palm travels level)

# A gardener between tasks: the right hand held out with a seedling on the palm, the head bowed to it,
# the left arm easy at its side.
IDLE: Dict[str, Dict[str, Vec3]] = {
    "arm_r": {"rotation": SEED_ARM["arm_r"]},
    "forearm_r": {"rotation": SEED_ARM["forearm_r"]},
    "hand_r": {"rotation": SEED_ARM["hand_r"]},
    "fingers_r": {"rotation": (-10, 0, 0)},
    "arm_l": {"rotation": (6, 0, -8)},
    "forearm_l": {"rotation": (-12, 0, 0)},
    "hand_l": {"rotation": (0, 0, 0)},
    "fingers_l": {"rotation": (22, 0, 0)},
    "chest": {"rotation": (-2, 0, 0)},
    "torso": {"rotation": (0, 0, 0)},
    "head": {"rotation": (13, 12, 0)},
    "leg_r": {"rotation": (-4, 0, 3)},
    "shin_r": {"rotation": (8, 0, 0)},
    "foot_r": {"rotation": (28, 0, 0)},
    "leg_l": {"rotation": (-11, 0, -3)},
    "shin_l": {"rotation": (19, 0, 0)},
    "foot_l": {"rotation": (28, 0, 0)},
}
FIST = (100.0, 0.0, 0.0)          # fingers fully curled
FLAT = (-6.0, 0.0, 0.0)           # an open hand


def _mirror(v: Vec3) -> Vec3:
    return (v[0], -v[1], -v[2])


def _idle(bone: str) -> Vec3:
    return IDLE[bone]["rotation"]


class _as_warden:
    """Run the shared animation builders with the Warden's namespace and idle stance."""

    def __enter__(self):
        self._saved = (sa.NS, sa.IDLE)
        sa.NS, sa.IDLE = NS, IDLE
        return self

    def __exit__(self, *exc):
        sa.NS, sa.IDLE = self._saved
        return False


def _fist(a: Anim) -> Anim:
    """The shared punches were written for two fists: close both hands and square the wrists."""
    for bone in ("hand_r", "hand_l", "fingers_r", "fingers_l"):
        a.tracks.pop(bone, None)
    a.rot("hand_r", 0.0, (0, 0, 0)).rot("hand_l", 0.0, (0, 0, 0)).rot("fingers_r", 0.0, FIST).rot("fingers_l", 0.0, FIST)
    return a


def _petals(a: Anim, keys, stagger: float = 0.0) -> Anim:
    """Key the scale of all twelve flowers of the clock: keys = [(time, scale, ease), ...]; `stagger` delays each
    flower a little more than the one before it, so that a change runs round the dial."""
    for k, bone in enumerate(PETALS):
        for i, (t, v, ease) in enumerate(keys):
            a.scl(bone, t + (stagger * k if 0 < i < len(keys) - 1 else 0.0), v, ease)
    return a


# --------------------------------------------------------------------------- always-on layers

def ambient() -> Anim:
    """The shared breathing / cloth layer (it stirs the leaves of the mantle); the clock-work of the other halos
    becomes a dial that turns slowly while its flowers open in turn, one every third of a second."""
    a = sa.ambient()
    for bone in ("halo_ring", "hand_minute", "hand_hour"):
        a.tracks.pop(bone, None)
    a.expr("halo_ring", "rotation", [0, 0, "q.life_time * 9.0"], lambda t, env: (0, 0, t * 9.0))
    a.expr("halo", "position", [0, "math.sin(q.life_time * 85.0 + 20.0) * 0.6", 0],
           lambda t, env: (0, math.sin(math.radians(t * 85.0 + 20.0)) * 0.6, 0))
    for k, bone in enumerate(PETALS):
        mol = f"0.84 + math.pow(math.max(0.0, math.cos(q.life_time * 90.0 - {k * 30}.0)), 6.0) * 0.3"
        a.expr(bone, "scale", [mol] * 3,
               lambda t, env, k=k: (0.84 + max(0.0, math.cos(math.radians(t * 90.0 - k * 30))) ** 6 * 0.3,) * 3)
    return a


def idle_pose() -> Anim:
    a = Anim(NS + "idle_pose", 4.0, True)
    for bone, chans in IDLE.items():
        for ch, v in chans.items():
            a.key(bone, ch, 0.0, v)
    ax, ay, az = SEED_ARM["forearm_r"]
    for t, k in ((0.0, 0.0), (2.0, 1.0), (4.0, 0.0)):       # lifting the seedling a little closer, as if to hear it
        a.rot("forearm_r", t, (ax - 5 * k, ay, az))
        a.rot("head", t, (13 + 4 * k, 12 + 2 * k, 0))
        a.rot("chest", t, (-2 - 1.5 * k, 0, 0))
        a.rot("arm_l", t, (6 - 2 * k, 0, -8 - 1 * k))
        a.rot("leg_l", t, (-11 - 3 * k, 0, -3))
        a.scl("seedling", t, 1.0 + 0.12 * k)
    for t, z in ((0.0, 0.0), (1.0, 7.0), (2.0, 0.0), (3.0, -7.0), (4.0, 0.0)):
        a.rot("seedling", t, (0, 0, z))
    return a


# --------------------------------------------------------------------------- 2 - Wild Seed

def sow() -> Anim:
    """Wild Seed: down on one knee, and the hand that held the seedling is laid on the block ahead.
    Every flower of the clock shuts, then opens wide as the life goes in."""
    a = Anim(NS + "sow", 0.6, "hold_on_last_frame")
    ti, t_hold = 0.25, 0.40
    a.pos("body", 0.0, (0, 0, 0)).pos("body", ti, (0, -6.0, -3.0), "out").pos("body", t_hold, (0, -6.0, -3.0))
    a.rot("body", 0.0, (0, 0, 0)).rot("body", ti, (26, 0, 0), "out").rot("body", t_hold, (26, 0, 0))
    a.rot("torso", 0.0, (0, 0, 0)).rot("torso", ti, (8, -14, 0), "out").rot("torso", t_hold, (8, -14, 0))
    a.rot("chest", 0.0, _idle("chest")).rot("chest", ti, (6, -6, 0), "out").rot("chest", t_hold, (6, -6, 0))
    a.rot("head", 0.0, _idle("head")).rot("head", ti, (2, 8, 0), "out").rot("head", t_hold, (4, 8, 0))
    for bone, v in SOW_ARM.items():
        a.rot(bone, 0.0, _idle(bone)).rot(bone, ti, v, "out").rot(bone, t_hold, v)
    a.rot("fingers_r", 0.0, _idle("fingers_r")).rot("fingers_r", ti, FLAT, "out")
    a.rot("arm_l", 0.0, _idle("arm_l")).rot("arm_l", ti, (26, 0, -22), "out").rot("arm_l", t_hold, (26, 0, -22))
    a.rot("forearm_l", 0.0, _idle("forearm_l")).rot("forearm_l", ti, (-34, 0, 0), "out")
    a.rot("leg_l", 0.0, _idle("leg_l")).rot("leg_l", ti, (-74, 0, -5), "out").rot("leg_l", t_hold, (-74, 0, -5))
    a.rot("shin_l", 0.0, _idle("shin_l")).rot("shin_l", ti, (90, 0, 0), "out").rot("shin_l", t_hold, (90, 0, 0))
    a.rot("foot_l", 0.0, _idle("foot_l")).rot("foot_l", ti, (-14, 0, 0), "out")
    a.rot("leg_r", 0.0, _idle("leg_r")).rot("leg_r", ti, (10, 0, 4), "out").rot("leg_r", t_hold, (10, 0, 4))
    a.rot("shin_r", 0.0, _idle("shin_r")).rot("shin_r", ti, (58, 0, 0), "out").rot("shin_r", t_hold, (58, 0, 0))
    a.rot("foot_r", 0.0, _idle("foot_r")).rot("foot_r", ti, (44, 0, 0), "out")
    a.rot("tasset_f", 0.0, (0, 0, 0)).rot("tasset_f", ti, (-58, 0, 0), "out").rot("tasset_f", t_hold, (-58, 0, 0))
    a.rot("tasset_b", 0.0, (0, 0, 0)).rot("tasset_b", ti, (18, 0, 0), "out").rot("tasset_b", t_hold, (18, 0, 0))
    for s in "rl":
        a.rot(f"cape_{s}1", 0.0, (0, 0, 0)).rot(f"cape_{s}1", ti - 0.05, (8, 0, 0), "out").rot(f"cape_{s}1", t_hold, (-10, 0, 0))
        a.rot(f"cape_{s}2", 0.0, (0, 0, 0)).rot(f"cape_{s}2", ti, (4, 0, 0), "out").rot(f"cape_{s}2", t_hold, (-10, 0, 0))
        a.rot(f"cape_{s}3", 0.0, (0, 0, 0)).rot(f"cape_{s}3", t_hold, (-16, 0, 0))
    a.rot("halo", 0.0, (0, 0, 0)).rot("halo", ti, (-34, 0, 0), "out").rot("halo", t_hold, (-34, 0, 0))   # the dial stays upright
    _hold(a, t_hold)
    sa.settle(a, 0.6)
    _petals(a, [(0.0, 1.0, "smooth"), (0.12, 0.5, "out"), (ti + 0.02, 1.42, "out_back"), (0.46, 1.3, "smooth"), (0.6, 1.0, "smooth")], 0.004)
    a.particle(0.03, "charge", "fist_r").particle(ti, "fist_streak", "fist_r")
    return sa.fill_idle(a)


# --------------------------------------------------------------------------- 3 - Graft

def graft() -> Anim:
    """Graft: both hands brought together and laid, cupped, over the wound - then a slow, even pressure."""
    a = Anim(NS + "graft", 0.9, "hold_on_last_frame")
    t_up, ti, t_hold = 0.2, 0.40, 0.66
    a.pos("body", 0.0, (0, 0, 0)).pos("body", t_up, (0, -0.5, -1.5), "out").pos("body", ti, (0, -1.0, -4.0), "smooth").pos("body", t_hold, (0, -1.0, -4.4))
    a.rot("body", 0.0, (0, 0, 0)).rot("body", t_up, (5, 0, 0), "out").rot("body", ti, (12, 0, 0), "smooth").rot("body", t_hold, (13, 0, 0))
    a.rot("chest", 0.0, _idle("chest")).rot("chest", t_up, (2, 0, 0), "out").rot("chest", ti, (5, 0, 0), "smooth").rot("chest", t_hold, (6, 0, 0))
    a.rot("head", 0.0, _idle("head")).rot("head", t_up, (10, 0, 0), "out").rot("head", ti, (14, 0, 0), "smooth").rot("head", t_hold, (15, 0, 0))
    for bone, v in GRAFT_ARM.items():
        for b, g in ((bone, v), (bone.replace("_r", "_l"), _mirror(v))):
            back = (g[0] - 20, g[1], g[2]) if b.startswith("forearm") else g       # drawn back a little before the press
            a.rot(b, 0.0, _idle(b)).rot(b, t_up, back, "out").rot(b, ti, g, "smooth").rot(b, t_hold, g)
    for s in "rl":
        a.rot(f"fingers_{s}", 0.0, _idle(f"fingers_{s}")).rot(f"fingers_{s}", t_up, (30, 0, 0), "out").rot(f"fingers_{s}", ti, (16, 0, 0), "smooth")
        a.rot(f"fingers_{s}", t_hold, (20, 0, 0))
    a.rot("leg_r", 0.0, _idle("leg_r")).rot("leg_r", ti, (12, 0, 3), "smooth")
    a.rot("leg_l", 0.0, _idle("leg_l")).rot("leg_l", ti, (-24, 0, -3), "smooth")
    a.rot("shin_l", 0.0, _idle("shin_l")).rot("shin_l", ti, (30, 0, 0), "smooth")
    for s in "rl":
        a.rot(f"cape_{s}1", 0.0, (0, 0, 0)).rot(f"cape_{s}1", ti, (12, 0, 0), "smooth").rot(f"cape_{s}1", t_hold, (4, 0, 0))
    _hold(a, t_hold)
    sa.settle(a, 0.9)
    _petals(a, [(0.0, 1.0, "smooth"), (ti, 1.22, "smooth"), (t_hold, 1.28, "smooth"), (0.9, 1.0, "smooth")])
    a.scl("halo", 0.0, 1.0).scl("halo", ti + 0.06, 1.15, "smooth").scl("halo", 0.85, 1.0)
    a.particle(0.04, "charge", "chest_core").particle(ti - 0.1, "heavy_trail", "fist_r").particle(ti - 0.1, "heavy_trail", "fist_l")
    return sa.fill_idle(a)


# --------------------------------------------------------------------------- 4 - Thornbloom

def bloom() -> Anim:
    """Thornbloom: a palm pressed down towards the ground - and then raised, slowly, bringing the flower up after it.
    The lift lasts to the end of the animation (the flower is still rising when the pose is released)."""
    a = Anim(NS + "bloom", 0.7, "hold_on_last_frame")
    t_up, ti = 0.12, 0.30
    a.pos("body", 0.0, (0, 0, 0)).pos("body", t_up, (0, 1.0, 0.4), "out").pos("body", ti, (0, -6.0, -1.0), "in").pos("body", 0.7, (0, 0.5, 0), "smooth")
    a.rot("body", 0.0, (0, 0, 0)).rot("body", t_up, (-3, 0, 0), "out").rot("body", ti, (16, 0, 0), "in").rot("body", 0.7, (2, 0, 0), "smooth")
    a.rot("torso", 0.0, (0, 0, 0)).rot("torso", ti, (6, 10, 0), "in").rot("torso", 0.7, (0, 6, 0), "smooth")
    a.rot("chest", 0.0, _idle("chest")).rot("chest", ti, (5, 4, 0), "in").rot("chest", 0.7, (-2, 0, 0), "smooth")
    a.rot("head", 0.0, _idle("head")).rot("head", ti, (16, -14, 0), "in").rot("head", 0.7, (0, -16, 0), "smooth")
    for bone, press in PRESS_ARM.items():
        raised = (-58, 4, -12) if bone == "arm_l" else ((-46, 20, 0) if bone == "forearm_l" else LIFT_ARM[bone])
        a.rot(bone, 0.0, _idle(bone)).rot(bone, t_up, raised, "out").rot(bone, ti, press, "in").rot(bone, 0.7, LIFT_ARM[bone], "smooth")
    a.rot("fingers_l", 0.0, _idle("fingers_l")).rot("fingers_l", t_up, FLAT, "out").rot("fingers_l", ti, (-12, 0, 0), "in").rot("fingers_l", 0.7, (26, 0, 0), "smooth")
    a.rot("arm_r", 0.0, _idle("arm_r")).rot("arm_r", ti, (14, 0, 16), "smooth")              # the other arm out of the way
    a.rot("forearm_r", 0.0, _idle("forearm_r")).rot("forearm_r", ti, (-22, 0, 0), "smooth")
    a.rot("hand_r", 0.0, _idle("hand_r")).rot("hand_r", ti, (0, 0, 0), "smooth")
    a.rot("fingers_r", 0.0, _idle("fingers_r")).rot("fingers_r", ti, (24, 0, 0), "smooth")
    a.rot("leg_r", 0.0, _idle("leg_r")).rot("leg_r", ti, (-46, 0, 5), "in").rot("leg_r", 0.7, (-6, 0, 3), "smooth")
    a.rot("shin_r", 0.0, _idle("shin_r")).rot("shin_r", ti, (70, 0, 0), "in").rot("shin_r", 0.7, (10, 0, 0), "smooth")
    a.rot("leg_l", 0.0, _idle("leg_l")).rot("leg_l", ti, (-30, 0, -6), "in").rot("leg_l", 0.7, (-10, 0, -3), "smooth")
    a.rot("shin_l", 0.0, _idle("shin_l")).rot("shin_l", ti, (62, 0, 0), "in").rot("shin_l", 0.7, (18, 0, 0), "smooth")
    a.rot("tasset_f", 0.0, (0, 0, 0)).rot("tasset_f", ti, (-30, 0, 0), "in").rot("tasset_f", 0.7, (0, 0, 0), "smooth")
    for s in "rl":
        a.rot(f"cape_{s}1", 0.0, (0, 0, 0)).rot(f"cape_{s}1", ti - 0.04, (24, 0, 0), "out").rot(f"cape_{s}1", 0.7, (-4, 0, 0), "smooth")
    _petals(a, [(0.0, 1.0, "smooth"), (ti - 0.06, 0.6, "out"), (ti + 0.04, 1.1, "out"), (0.7, 1.4, "smooth")], 0.006)
    a.scl("halo", 0.0, 1.0).scl("halo", ti, 0.9, "in").scl("halo", 0.7, 1.12, "smooth")
    a.particle(ti - 0.04, "fist_streak", "fist_l").particle(ti + 0.02, "heavy_trail", "fist_l").particle(ti + 0.2, "heavy_trail", "fist_l")
    return sa.fill_idle(a)


# --------------------------------------------------------------------------- U - QUICKENING

def overload() -> Anim:
    """QUICKENING: one hand points while the other arm winds back - then an open, glowing palm is driven into the
    enemy and held there, trembling, to the end of the animation, while the dial behind it races."""
    a = Anim(NS + "overload", 1.0, "hold_on_last_frame")
    tw, ti = 0.36, 0.50
    a.pos("body", 0.0, (0, 0, 0)).pos("body", tw, (0, -1.0, 3.0), "out").pos("body", ti, (0, 0.5, -8.0), "in3")
    a.rot("body", 0.0, (0, 0, 0)).rot("body", tw, (-7, 0, 0), "out").rot("body", ti, (14, 0, 0), "in3")
    a.rot("torso", 0.0, (0, 0, 0)).rot("torso", tw, (-2, 42, 0), "out").rot("torso", ti, (8, -36, 0), "in3")
    a.rot("chest", 0.0, _idle("chest")).rot("chest", tw, (-4, 10, 0), "out").rot("chest", ti, (6, -8, 0), "in3")
    a.rot("head", 0.0, _idle("head")).rot("head", tw, (2, -36, 0), "out").rot("head", ti, (-6, 30, 0), "in3")
    # the striking arm: palm open the whole way
    a.rot("arm_r", 0.0, _idle("arm_r")).rot("arm_r", tw, (34, 24, 34), "out").rot("arm_r", ti, STRIKE_ARM["arm_r"], "in3")
    a.rot("forearm_r", 0.0, _idle("forearm_r")).rot("forearm_r", tw, (-116, 0, 0), "out").rot("forearm_r", ti, STRIKE_ARM["forearm_r"], "in3")
    a.rot("hand_r", 0.0, _idle("hand_r")).rot("hand_r", tw, (-40, 0, 0), "out").rot("hand_r", ti, STRIKE_ARM["hand_r"], "in3")
    a.rot("fingers_r", 0.0, _idle("fingers_r")).rot("fingers_r", tw, (10, 0, 0), "out").rot("fingers_r", ti, (-14, 0, 0), "in3")
    # the other hand marks the target, then is drawn back as a counterweight
    a.rot("arm_l", 0.0, _idle("arm_l")).rot("arm_l", tw, (-86, 10, 0), "out").rot("arm_l", ti, (22, 0, -20), "in3")
    a.rot("forearm_l", 0.0, _idle("forearm_l")).rot("forearm_l", tw, (-5, 0, 0), "out").rot("forearm_l", ti, (-96, 0, 0), "in3")
    a.rot("fingers_l", 0.0, _idle("fingers_l")).rot("fingers_l", tw, (0, 0, 0), "out").rot("fingers_l", ti, FIST, "in3")
    a.rot("leg_r", 0.0, _idle("leg_r")).rot("leg_r", tw, (-30, 0, 6), "out").rot("leg_r", ti, (32, 0, 5), "in3")
    a.rot("shin_r", 0.0, _idle("shin_r")).rot("shin_r", tw, (58, 0, 0), "out").rot("shin_r", ti, (10, 0, 0), "in3")
    a.rot("leg_l", 0.0, _idle("leg_l")).rot("leg_l", tw, (-8, 0, -5), "out").rot("leg_l", ti, (-48, 0, -5), "in3")
    a.rot("shin_l", 0.0, _idle("shin_l")).rot("shin_l", tw, (26, 0, 0), "out").rot("shin_l", ti, (60, 0, 0), "in3")
    a.rot("pauldron_r", 0.0, (0, 0, 0)).rot("pauldron_r", tw, (8, 0, -6), "out").rot("pauldron_r", ti, (-18, 0, 10), "in3")
    for s in "rl":
        a.rot(f"cape_{s}1", 0.0, (0, 0, 0)).rot(f"cape_{s}1", tw, (-10, 0, 0), "out").rot(f"cape_{s}1", ti + 0.06, (40, 0, 0), "out3").rot(f"cape_{s}1", 0.8, (-6, 0, 0)).rot(f"cape_{s}1", 1.0, (-6, 0, 0))
        a.rot(f"cape_{s}2", 0.0, (0, 0, 0)).rot(f"cape_{s}2", ti + 0.1, (24, 0, 0), "out3").rot(f"cape_{s}2", 0.85, (-14, 0, 0)).rot(f"cape_{s}2", 1.0, (-14, 0, 0))
        a.rot(f"cape_{s}3", 0.0, (0, 0, 0)).rot(f"cape_{s}3", ti + 0.14, (16, 0, 0), "out3").rot(f"cape_{s}3", 0.9, (-26, 0, 0)).rot(f"cape_{s}3", 1.0, (-26, 0, 0))
    # held to the end - leaning in, and shaking with the effort of it
    ax, ay, az = STRIKE_ARM["arm_r"]
    hx_, hy, hz = STRIKE_ARM["hand_r"]
    n = 10
    for i in range(1, n + 1):
        t = round(ti + i * 0.05, 4)
        s, k = (1 if i % 2 else -1), i / n
        a.rot("arm_r", t, (ax + s * 1.6, ay + s * 1.2, az), "linear")
        a.rot("hand_r", t, (hx_ - 4 * k, hy, hz + s * 3.5), "linear")
        a.rot("fingers_r", t, (-14 - s * 3, 0, 0), "linear")
        a.pos("body", t, (s * 0.3, 0.5, -8.0 - 1.4 * k), "linear")
        a.rot("body", t, (14 + 4 * k, 0, s * 0.6), "linear")
        a.rot("head", t, (-6 + 3 * k, 30, s * 1.0), "linear")
    # the dial runs away with itself; every flower bursts open and stays, shivering
    a.rot("halo_ring", 0.0, (0, 0, 0)).rot("halo_ring", ti, (0, 0, 360), "in").rot("halo_ring", 1.0, (0, 0, 1260), "linear")
    a.scl("halo", 0.0, 1.0).scl("halo", tw, 0.86, "out").scl("halo", ti + 0.04, 1.3, "out3").scl("halo", 1.0, 1.22)
    for k, bone in enumerate(PETALS):
        a.scl(bone, 0.0, 1.0).scl(bone, tw, 0.55, "out").scl(bone, ti + 0.03, 1.55, "out3")
        for i in range(1, n + 1):
            a.scl(bone, round(ti + 0.03 + i * 0.047, 4), 1.4 + 0.14 * (1 if (i + k) % 2 else -1), "linear")
    # the ring of leaves and runes: grows under it as it winds up, leaps as the blow lands, then beats like a heart
    a.scl("fx_ring", 0.0, 0.0).scl("fx_ring", tw, 0.9, "out_back").scl("fx_ring", ti + 0.03, 1.28, "out3").scl("fx_ring", ti + 0.12, 1.12)
    for t in (0.74, 0.98):
        a.scl("fx_ring", t - 0.06, 1.12, "smooth").scl("fx_ring", t, 1.24, "out3")
    a.scl("fx_ring", 1.0, 1.2)
    a.rot("fx_ring", 0.0, (0, 0, 0)).rot("fx_ring", 1.0, (0, 140, 0), "linear")
    a.particle(0.03, "charge", "fist_r").particle(ti - 0.06, "heavy_trail", "fist_r").particle(ti, "summon_ring", "fist_r")
    a.particle(0.74, "fist_streak", "fist_r").particle(0.98, "fist_streak", "fist_r")
    return sa.fill_idle(a)


# --------------------------------------------------------------------------- registry

def build_all() -> Dict[str, Anim]:
    with _as_warden():
        ar = sa.attack_r()
        al = _resettle(sa.mirrored(ar, NS + "attack_l"), ar.length)     # the idle stance is not symmetrical
        anims = [ambient(), sa.hidden(), sa.aim(), idle_pose(), sa.move(), sa.summon(), sa.desummon(), _fist(ar),
                 _fist(al), _fist(sa.barrage()), _fist(sa.barrage_end()), sow(), graft(), bloom(), overload()]
    return {a.name[len(NS):]: a for a in anims}


PARTICLE_ALIASES = {
    "aura": "astral:vrn_aura",
    "aura_motes": "astral:vrn_aura_motes",
    "aura_stopped": "astral:vrn_aura_stopped",
    "summon_burst": "astral:vrn_summon_burst",
    "summon_ring": "astral:vrn_summon_ring",
    "desummon_burst": "astral:vrn_desummon_burst",
    "fist_streak": "astral:vrn_fist_streak",
    "heavy_trail": "astral:vrn_heavy_trail",
    "charge": "astral:vrn_charge",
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
    return {"format_version": "1.10.0", "animation_controllers": {
        "controller.animation.astral.warden.action": {"initial_state": "boot", "states": states},
        "controller.animation.astral.warden.move": base["controller.animation.astral.sentinel.move"],
        "controller.animation.astral.warden.aura": base["controller.animation.astral.sentinel.aura"],
    }}


def client_entity(anims: Dict[str, Anim]) -> dict:
    animations = {name: a.name for name, a in anims.items()}
    animations.update({"ctrl_action": "controller.animation.astral.warden.action",
                       "ctrl_move": "controller.animation.astral.warden.move",
                       "ctrl_aura": "controller.animation.astral.warden.aura"})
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
    visibility = ([{"*": True}] + [{b: pose_is("barrage")} for b in ghost_bones]
                  + [{"fx_ring": pose_is("overload")}, {"seedling": pose_is("idle")}])
    out = {RENDER_CONTROLLER: {"geometry": "Geometry.default",
                               "materials": [{"*": "Material.default"}] + [{b: "Material.ghost"} for b in blended],
                               "textures": ["Texture.default"], "part_visibility": visibility}}
    # The three props use the render controller shared by the simple helper entities. The Sovereign's file
    # already defines it; it is only emitted here if that ever stops being the case (no duplicate definitions).
    if PROP_RENDER_CONTROLLER not in sva.render_controllers_file([])["render_controllers"]:
        out[PROP_RENDER_CONTROLLER] = {"geometry": "Geometry.default", "materials": [{"*": "Material.default"}],
                                       "textures": ["Texture.default"]}
    return {"format_version": "1.10.0", "render_controllers": out}


# --------------------------------------------------------------------------- props

# name -> (entity id, geometry id, texture, {alias: animation id} (birth first, then the loop))
PROPS = {
    "sproutling": ("astral:sproutling", "geometry.astral.sproutling", "textures/entity/astral/sproutling",
                   {"born": "animation.astral.sproutling.born", "run": "animation.astral.sproutling.run"}),
    "bramble": ("astral:bramble", "geometry.astral.bramble", "textures/entity/astral/bramble",
                {"grow": "animation.astral.bramble.grow", "sway": "animation.astral.bramble.sway"}),
    "thornbloom": ("astral:thornbloom", "geometry.astral.thornbloom", "textures/entity/astral/thornbloom",
                   {"grow": "animation.astral.thornbloom.grow", "pulse": "animation.astral.thornbloom.pulse"}),
}
RUN_PERIOD, PULSE_PERIOD = 0.3, 1.5


def prop_controller_id(name: str) -> str:
    return f"controller.animation.astral.{name}.life"


def _sin(speed: float, amp: float, phase: float = 0.0, offset: float = 0.0):
    """(molang, python twin) for offset + sin(life_time * speed + phase) * amp."""
    mol = f"math.sin(q.life_time * {speed:g} + {phase:g}) * {amp:g}"
    if offset:
        mol = f"{offset:g} + {mol}"
    return mol, (lambda t: offset + math.sin(math.radians(t * speed + phase)) * amp)


def _expr(a: Anim, bone: str, channel: str, parts) -> None:
    mol = [p[0] if isinstance(p, tuple) else p for p in parts]
    fns = [p[1] if isinstance(p, tuple) else (lambda t, c=p: c) for p in parts]
    a.expr(bone, channel, mol, lambda t, env, f=fns: (f[0](t), f[1](t), f[2](t)))


def sproutling_animations() -> List[Anim]:
    # born: a lump of the block it was, a shiver - then legs, a head, and a hop of surprise at having them
    born = Anim(PROPS["sproutling"][3]["born"], 0.5, "hold_on_last_frame")
    born.scl("body", 0.0, 0.6).scl("body", 0.14, 0.62, "linear").scl("body", 0.28, 1.16, "out_back").scl("body", 0.38, 1.0)
    born.scl("body", 0.45, 1.0, "hold").scl("body", 0.47, (1.1, 0.88, 1.1), "out").scl("body", 0.5, 1.0)
    born.rot("body", 0.0, (0, 0, 0)).rot("body", 0.05, (0, 0, 7), "linear").rot("body", 0.1, (0, 0, -7), "linear").rot("body", 0.15, (0, 0, 4), "linear").rot("body", 0.2, (0, 0, 0), "linear")
    born.pos("body", 0.0, (0, -1.6, 0)).pos("body", 0.16, (0, -1.6, 0), "hold").pos("body", 0.32, (0, 2.8, 0), "out").pos("body", 0.45, (0, 0, 0), "in")
    for leg, sgn in (("leg_fr", -1), ("leg_fl", -1), ("leg_br", 1), ("leg_bl", 1)):
        born.scl(leg, 0.0, (1, 0.12, 1)).scl(leg, 0.16, (1, 0.12, 1), "hold").scl(leg, 0.3, (1, 1.15, 1), "out_back").scl(leg, 0.4, (1, 1, 1))
        born.rot(leg, 0.0, (sgn * 60, 0, 0)).rot(leg, 0.16, (sgn * 60, 0, 0), "hold").rot(leg, 0.32, (sgn * -24, 0, 0), "out").rot(leg, 0.46, (0, 0, 0))
    born.pos("head", 0.0, (0, -0.8, 1.9)).pos("head", 0.16, (0, -0.8, 1.9), "hold").pos("head", 0.3, (0, 0, 0), "out_back")
    born.rot("head", 0.0, (34, 0, 0)).rot("head", 0.16, (34, 0, 0), "hold").rot("head", 0.32, (-18, 0, 0), "out").rot("head", 0.46, (0, 0, 0))
    born.scl("tail", 0.0, 0.2).scl("tail", 0.2, 0.2, "hold").scl("tail", 0.36, 1.2, "out_back").scl("tail", 0.46, 1.0)
    born.rot("tail", 0.0, (70, 0, 0)).rot("tail", 0.2, (70, 0, 0), "hold").rot("tail", 0.36, (-26, 0, 0), "out").rot("tail", 0.5, (0, 0, 0))

    # run: a quick scurry - diagonal pairs of legs, the body bobbing twice a stride, the tail going like a dog's
    w = 360.0 / RUN_PERIOD
    run = Anim(PROPS["sproutling"][3]["run"], RUN_PERIOD, True)
    for leg, ph in (("leg_fr", 0), ("leg_bl", 0), ("leg_fl", 180), ("leg_br", 180)):
        _expr(run, leg, "rotation", [_sin(w, 36, ph), 0, 0])
    mol = f"math.abs(math.sin(q.life_time * {w:g})) * 0.55"
    run.expr("body", "position", [0, mol, 0], lambda t, env: (0, abs(math.sin(math.radians(t * w))) * 0.55, 0))
    _expr(run, "body", "rotation", [_sin(w * 2, 2.0, 40), 0, _sin(w, 3.5)])
    _expr(run, "head", "rotation", [_sin(w * 2, 4.0, 180, -4), _sin(w, 5.0, 90), 0])
    _expr(run, "tail", "rotation", [_sin(w * 2, 8.0, 0, -8), _sin(w, 26.0, 60), 0])
    return [born, run]


def bramble_animations() -> List[Anim]:
    # grow: the four stems come up one after another, each unwinding as it comes
    grow = Anim(PROPS["bramble"][3]["grow"], 0.6, "hold_on_last_frame")
    for i in range(4):
        bone, t0 = f"stem{i + 1}", i * 0.1
        grow.scl(bone, 0.0, 0.0)
        if t0 > 0:
            grow.scl(bone, t0, 0.0, "hold")
        grow.scl(bone, t0 + 0.2, (1.1, 1.16, 1.1), "out3").scl(bone, t0 + 0.3, 1.0)
        grow.rot(bone, 0.0, (0, -130, 34))
        if t0 > 0:
            grow.rot(bone, t0, (0, -130, 34), "hold")
        grow.rot(bone, t0 + 0.26, (0, 8, -4), "out3").rot(bone, t0 + 0.3, (0, 0, 0))
    sway = Anim(PROPS["bramble"][3]["sway"], 3.0, True)
    for i in range(4):
        ph = i * 95
        _expr(sway, f"stem{i + 1}", "rotation", [_sin(74, 2.2, ph), _sin(41, 2.0, ph + 30), _sin(58, 2.8, ph + 70)])
    return [grow, sway]


def thornbloom_animations() -> List[Anim]:
    # grow: the stalk comes up out of nothing, the two leaves unfold, and last of all the bud opens
    grow = Anim(PROPS["thornbloom"][3]["grow"], 0.5, "hold_on_last_frame")
    grow.scl("stalk", 0.0, (0.3, 0.0, 0.3)).scl("stalk", 0.26, (1.0, 1.1, 1.0), "out3").scl("stalk", 0.34, 1.0)
    grow.rot("stalk", 0.0, (0, -90, 0)).rot("stalk", 0.3, (0, 0, 0), "out3")
    for leaf, sgn in (("leaf_r", -1), ("leaf_l", 1)):
        grow.scl(leaf, 0.0, 0.0).scl(leaf, 0.14, 0.0, "hold").scl(leaf, 0.34, 1.12, "out_back").scl(leaf, 0.42, 1.0)
        grow.rot(leaf, 0.0, (0, 0, sgn * 58)).rot(leaf, 0.14, (0, 0, sgn * 58), "hold").rot(leaf, 0.36, (0, 0, sgn * -8), "out").rot(leaf, 0.46, (0, 0, 0))
    grow.scl("blossom", 0.0, 0.0).scl("blossom", 0.2, 0.0, "hold").scl("blossom", 0.36, 1.0, "out_back")
    grow.scl("petals", 0.0, (0.22, 1.7, 0.22)).scl("petals", 0.34, (0.22, 1.7, 0.22), "hold").scl("petals", 0.45, (1.12, 0.86, 1.12), "out3").scl("petals", 0.5, 1.0)
    grow.rot("petals", 0.0, (0, -60, 0)).rot("petals", 0.34, (0, -60, 0), "hold").rot("petals", 0.48, (0, 0, 0), "out3")

    # pulse: the open flower breathing
    w = 360.0 / PULSE_PERIOD
    pulse = Anim(PROPS["thornbloom"][3]["pulse"], PULSE_PERIOD, True)
    wide, tall = _sin(w, 0.06, 0, 1.0), _sin(w, -0.08, 0, 1.0)
    _expr(pulse, "petals", "scale", [wide, tall, wide])
    _expr(pulse, "blossom", "rotation", [_sin(w / 2, 2.5), 0, _sin(w / 2, 2.5, 90)])
    _expr(pulse, "blossom", "scale", [_sin(w, 0.03, 180, 1.0)] * 3)
    _expr(pulse, "leaf_r", "rotation", [0, 0, _sin(w / 2, 4.0, 30)])
    _expr(pulse, "leaf_l", "rotation", [0, 0, _sin(w / 2, -4.0, 80)])
    _expr(pulse, "stalk", "rotation", [_sin(w / 2, 1.2, 50), 0, _sin(w / 2, 1.2, 140)])
    return [grow, pulse]


def prop_animations() -> Dict[str, List[Anim]]:
    return {"sproutling": sproutling_animations(), "bramble": bramble_animations(), "thornbloom": thornbloom_animations()}


def prop_controllers_file() -> dict:
    """One small controller per prop: state `born` plays the one-shot (it holds its last frame), and hands over to
    `alive` - the loop - as soon as the one-shot has played through. `q.all_animations_finished` is the usual way
    to say that; the entity's own age is ORed in so that the loop starts even if that query should never fire."""
    out = {}
    for name, (_, _, _, anims) in PROPS.items():
        first, loop = list(anims)
        length = prop_animations()[name][0].length
        out[prop_controller_id(name)] = {"initial_state": "born", "states": {
            "born": {"animations": [first],
                     "transitions": [{"alive": f"q.all_animations_finished || q.life_time > {length + 0.1:g}"}],
                     "blend_transition": 0.1},
            "alive": {"animations": [loop]}}}
    return {"format_version": "1.10.0", "animation_controllers": out}


def prop_client_entity(name: str) -> dict:
    ident, geometry, texture, anims = PROPS[name]
    return {"format_version": "1.10.0", "minecraft:client_entity": {"description": {
        "identifier": ident,
        "materials": {"default": "entity_emissive_alpha"},
        "textures": {"default": texture},
        "geometry": {"default": geometry},
        "animations": {**anims, "life": prop_controller_id(name)},
        "scripts": {"animate": ["life"], "should_update_effects_offscreen": "1.0"},
        "render_controllers": [PROP_RENDER_CONTROLLER],
        # no particle_effects key: Bedrock rejects an empty one ("Node has too few children")
    }}}
