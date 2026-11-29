"""
Animations for Guardian No.003 - DAWN MENDER, and for its fragment prop.

The Mender shares its skeleton with the other guardians, so the generic motions (ambient layer,
summon / desummon, jabs, the barrage) are built by the same functions with the Mender's own idle
stance; its signature moves - the mending touch, the kneel that puts things back as they were,
the recall and the keystone clap - are defined here.

Two things differ from the others. The right hand is a mallet and the left an open hand whose
fingers (`fingers_l`) can close, so the shared punches get a closed left fist. And the back
ornament is an hourglass: `halo_ring` turns it about the vertical, `halo` flips it end over end
when time is being put back.

POSES / TIMING mirror src/guardians/dawn_mender/poses.ts (tools/validate.py checks it).
"""
from __future__ import annotations

import math
from typing import Dict, List, Tuple

import sentinel_anims as sa
import sovereign_anims as sva
from animkit import Anim, Track, Vec3

NS = "animation.astral.mender."
ENTITY_ID = "astral:dawn_mender"
GEOMETRY_ID = "geometry.astral.dawn_mender"
TEXTURE_PATH = "textures/entity/astral/dawn_mender"
RENDER_CONTROLLER = "controller.render.astral.mender"
PROP_RENDER_CONTROLLER = "controller.render.astral.prop"
FRAGMENT_ID = "astral:fragment"
FRAGMENT_ANIM = "animation.astral.fragment.spin"

POSES: Dict[int, Tuple[str, str, float]] = {
    0: ("idle", "idle_pose", 0.08),
    1: ("summon", "summon", 0.2),
    2: ("desummon", "desummon", 0.05),
    3: ("attack_r", "attack_r", 0.18),
    4: ("attack_l", "attack_l", 0.18),
    5: ("barrage", "barrage", 0.06),
    6: ("barrage_end", "barrage_end", 0.2),
    7: ("mend", "mend", 0.25),
    8: ("rebuild", "rebuild", 0.3),
    9: ("recall", "recall", 0.2),
    10: ("keystone", "keystone", 0.3),
}
POSE_ID = {v[0]: k for k, v in POSES.items()}

TIMING = {
    "summon": {"length": 0.8},
    "desummon": {"length": 0.5},
    "attack": {"impact": 0.10, "length": 0.4},
    "barrage": {"beat": 0.1, "loop": 0.4},
    "barrage_end": {"impact": 0.20, "length": 0.7},
    "mend": {"impact": 0.40, "length": 1.0},
    "rebuild": {"start": 0.30, "length": 1.5},
    "recall": {"release": 0.30, "length": 0.9},
    "keystone": {"impact": 0.80, "length": 1.5},
}

# Unhurried and attentive: the mallet hangs at its side, the open hand is held up near the chest
# and the head is bowed over it, as if turning a shard over to see where it belongs.
IDLE: Dict[str, Dict[str, Vec3]] = {
    "arm_r": {"rotation": (5, 0, 8)},
    "forearm_r": {"rotation": (-12, 0, 0)},
    "hand_r": {"rotation": (0, 0, 0)},
    "arm_l": {"rotation": (-30, 0, -12)},
    "forearm_l": {"rotation": (-98, 38, 0)},
    "hand_l": {"rotation": (-14, 180, 0)},
    "fingers_l": {"rotation": (26, 0, 0)},
    "chest": {"rotation": (-2, 0, 0)},
    "torso": {"rotation": (0, 0, 0)},
    "head": {"rotation": (13, -12, 0)},
    "leg_r": {"rotation": (-3, 0, 3)},
    "shin_r": {"rotation": (7, 0, 0)},
    "foot_r": {"rotation": (30, 0, 0)},
    "leg_l": {"rotation": (-13, 0, -3)},
    "shin_l": {"rotation": (22, 0, 0)},
    "foot_l": {"rotation": (30, 0, 0)},
}
FIST = (104.0, 0.0, 0.0)          # fingers_l fully curled
OPEN = (4.0, 0.0, 0.0)


class _as_mender:
    """Run the shared animation builders with the Mender's namespace and idle stance."""

    def __enter__(self):
        self._saved = (sa.NS, sa.IDLE)
        sa.NS, sa.IDLE = NS, IDLE
        return self

    def __exit__(self, *exc):
        sa.NS, sa.IDLE = self._saved
        return False


def _fist(a: Anim) -> Anim:
    """The shared punches were written for two fists: close the open hand and square the wrist."""
    for bone in ("hand_l", "fingers_l", "hand_r", "fingers_r"):
        a.tracks.pop(bone, None)
    a.rot("hand_l", 0.0, (0, 0, 0)).rot("fingers_l", 0.0, FIST).rot("hand_r", 0.0, (0, 0, 0))
    return a


def _resettle(a: Anim, t: float) -> Anim:
    """A mirrored animation ends in the mirror image of the idle stance - which, for a guardian whose two arms
    do different things, is a different stance. Drop those closing keys and settle into the real one."""
    for chans in a.tracks.values():
        for tr in chans.values():
            if isinstance(tr, Track):
                tr.keys = [k for k in tr.keys if k[0] < t - 1e-6]
    return sa.settle(a, t)


def _halo(a: Anim, keys) -> Anim:
    """Replace the halo's scale keys of a shared animation: the hourglass is a volume, not a flat ring,
    and swelling it as far as the clock rings go would push it through the head."""
    a.tracks["halo"].pop("scale", None)
    for t, v, ease in keys:
        a.scl("halo", t, v, ease)
    return a


def _hold(a: Anim, t: float) -> Anim:
    """Re-key every keyframed channel at time t so that a following settle() starts from there."""
    for chans in a.tracks.values():
        for tr in chans.values():
            if isinstance(tr, Track) and tr.keys and tr.keys[-1][0] < t:
                tr.add(t, tr.sample(t), "linear")
    return a


def _idle(bone: str) -> Vec3:
    return IDLE[bone]["rotation"]


# --------------------------------------------------------------------------- always-on layers

def ambient() -> Anim:
    """The shared breathing / cloth layer, with the clock-work of the other halos replaced by the hourglass."""
    a = sa.ambient()
    for bone in ("halo_ring", "hand_minute", "hand_hour"):
        a.tracks.pop(bone, None)
    a.expr("halo_ring", "rotation", [0, "q.life_time * 24.0", 0], lambda t, env: (0, t * 24.0, 0))
    a.expr("halo", "position", [0, "math.sin(q.life_time * 90.0 + 60.0) * 0.7", 0],
           lambda t, env: (0, math.sin(math.radians(t * 90.0 + 60.0)) * 0.7, 0))
    return a


def idle_pose() -> Anim:
    a = Anim(NS + "idle_pose", 4.0, True)
    for bone, chans in IDLE.items():
        for ch, v in chans.items():
            a.key(bone, ch, 0.0, v)
    for t, k in ((0.0, 0.0), (2.0, 1.0), (4.0, 0.0)):       # turning the unseen shard over, looking closer
        a.rot("forearm_l", t, (-98 - 5 * k, 38 + 4 * k, 0))
        a.rot("hand_l", t, (-14 + 10 * k, 180 - 16 * k, 0))
        a.rot("fingers_l", t, (26 - 12 * k, 0, 0))
        a.rot("head", t, (13 + 4 * k, -12 - 3 * k, 0))
        a.rot("arm_r", t, (5 - 2 * k, 0, 8 + 1 * k))
        a.rot("leg_l", t, (-13 - 3 * k, 0, -3))
    return a


# --------------------------------------------------------------------------- 2 - Mending Touch

def mend() -> Anim:
    """Mending Touch: a step in and an open hand laid, unhurried, on whoever needs it."""
    a = Anim(NS + "mend", 1.0, "hold_on_last_frame")
    ti = 0.40
    a.pos("body", 0.0, (0, 0, 0)).pos("body", ti, (0, -0.8, -3.6), "out").pos("body", 0.72, (0, -0.8, -3.4))
    a.rot("body", 0.0, (0, 0, 0)).rot("body", ti, (9, 0, 0), "out").rot("body", 0.72, (8, 0, 0))
    a.rot("torso", 0.0, (0, 0, 0)).rot("torso", ti, (2, 20, 0), "out").rot("torso", 0.72, (2, 19, 0))
    a.rot("chest", 0.0, _idle("chest")).rot("chest", ti, (4, 6, 0), "out").rot("chest", 0.72, (4, 6, 0))
    a.rot("arm_l", 0.0, _idle("arm_l")).rot("arm_l", 0.16, (-52, 6, -16), "out").rot("arm_l", ti, (-80, 12, 0), "out").rot("arm_l", 0.72, (-78, 12, 0))
    a.rot("forearm_l", 0.0, _idle("forearm_l")).rot("forearm_l", 0.16, (-74, 16, 0), "out").rot("forearm_l", ti, (-8, 0, 0), "out").rot("forearm_l", 0.72, (-10, 0, 0))
    a.rot("hand_l", 0.0, _idle("hand_l")).rot("hand_l", 0.16, (-30, 60, 0), "out").rot("hand_l", ti, (-34, 0, 0), "out").rot("hand_l", 0.72, (-30, 0, 0))
    a.rot("fingers_l", 0.0, _idle("fingers_l")).rot("fingers_l", ti, OPEN, "out").rot("fingers_l", 0.72, (10, 0, 0))
    a.rot("arm_r", 0.0, _idle("arm_r")).rot("arm_r", ti, (22, 0, 12), "out").rot("arm_r", 0.72, (20, 0, 12))
    a.rot("forearm_r", 0.0, _idle("forearm_r")).rot("forearm_r", ti, (-22, 0, 0), "out")
    a.rot("head", 0.0, _idle("head")).rot("head", ti, (10, 8, 0), "out").rot("head", 0.72, (12, 8, 0))
    a.rot("leg_r", 0.0, _idle("leg_r")).rot("leg_r", ti, (14, 0, 3), "out")
    a.rot("leg_l", 0.0, _idle("leg_l")).rot("leg_l", ti, (-26, 0, -3), "out")
    a.rot("shin_l", 0.0, _idle("shin_l")).rot("shin_l", ti, (34, 0, 0), "out")
    for s in "rl":
        a.rot(f"cape_{s}1", 0.0, (0, 0, 0)).rot(f"cape_{s}1", ti, (16, 0, 0), "out").rot(f"cape_{s}1", 1.0, (0, 0, 0))
    _hold(a, 0.72)
    sa.settle(a, 1.0)
    a.scl("halo", 0.0, 1.0).scl("halo", ti + 0.08, 1.22, "out").scl("halo", 0.9, 1.0)
    a.particle(0.02, "charge", "fist_l").particle(ti - 0.1, "heavy_trail", "fist_l")
    return sa.fill_idle(a)


# --------------------------------------------------------------------------- 3 - As It Was

def rebuild() -> Anim:
    """As It Was: down on one knee, palm flat to the ground; the hourglass turns over while things come back."""
    a = Anim(NS + "rebuild", 1.5, "hold_on_last_frame")
    ts, tu = 0.30, 1.16
    a.pos("body", 0.0, (0, 0, 0)).pos("body", 0.10, (0, 1.5, 0.5), "out").pos("body", ts, (0, -12.0, -1.0), "in").pos("body", tu, (0, -12.0, -1.0), "hold")
    a.rot("body", 0.0, (0, 0, 0)).rot("body", 0.10, (-4, 0, 0), "out").rot("body", ts, (26, 0, 0), "in").rot("body", tu, (26, 0, 0), "hold")
    a.rot("torso", 0.0, (0, 0, 0)).rot("torso", ts, (10, 14, 0), "in")
    a.rot("chest", 0.0, _idle("chest")).rot("chest", ts, (12, 8, 0), "in")
    a.rot("head", 0.0, _idle("head")).rot("head", ts, (-12, -10, 0), "in").rot("head", 0.7, (-2, -14, 0)).rot("head", tu, (-6, -10, 0))
    # the open hand goes down flat, a little ahead of the leading knee
    a.rot("arm_l", 0.0, _idle("arm_l")).rot("arm_l", 0.10, (-70, 0, -30), "out").rot("arm_l", ts, (-40, 6, -6), "in")
    a.rot("forearm_l", 0.0, _idle("forearm_l")).rot("forearm_l", 0.10, (-50, 10, 0), "out").rot("forearm_l", ts, (-6, 0, 0), "in")
    a.rot("hand_l", 0.0, _idle("hand_l")).rot("hand_l", 0.10, (-40, 60, 0), "out").rot("hand_l", ts, (-84, 0, 0), "in")
    a.rot("fingers_l", 0.0, _idle("fingers_l")).rot("fingers_l", ts, (0, 0, 0), "in")
    # the mallet rests across the raised knee
    a.rot("arm_r", 0.0, _idle("arm_r")).rot("arm_r", ts, (-24, -4, 30), "in")
    a.rot("forearm_r", 0.0, _idle("forearm_r")).rot("forearm_r", ts, (-30, 0, -14), "in")
    a.rot("leg_r", 0.0, _idle("leg_r")).rot("leg_r", ts, (-108, 0, 8), "in")
    a.rot("shin_r", 0.0, _idle("shin_r")).rot("shin_r", ts, (106, 0, 0), "in")
    a.rot("foot_r", 0.0, _idle("foot_r")).rot("foot_r", ts, (-24, 0, 0), "in")
    a.rot("leg_l", 0.0, _idle("leg_l")).rot("leg_l", ts, (16, 0, -6), "in")
    a.rot("shin_l", 0.0, _idle("shin_l")).rot("shin_l", ts, (62, 0, 0), "in")
    a.rot("foot_l", 0.0, _idle("foot_l")).rot("foot_l", ts, (50, 0, 0), "in")
    a.rot("tasset_f", 0.0, (0, 0, 0)).rot("tasset_f", ts, (-76, 0, 0), "in")
    a.rot("tasset_b", 0.0, (0, 0, 0)).rot("tasset_b", ts, (24, 0, 0), "in")
    a.rot("pauldron_l", 0.0, (0, 0, 0)).rot("pauldron_l", ts, (-10, 0, -8), "in")
    a.rot("halo", 0.0, (0, 0, 0)).rot("halo", ts, (-46, 0, -16), "in")          # the hourglass stays upright over the bowed back
    a.pos("halo", 0.0, (0, 0, 0)).pos("halo", ts, (0, 5, 8), "in")
    for s in "rl":
        a.rot(f"cape_{s}1", 0.0, (0, 0, 0)).rot(f"cape_{s}1", ts - 0.06, (26, 0, 0), "out").rot(f"cape_{s}1", 0.6, (-9, 0, 0)).rot(f"cape_{s}1", tu, (-9, 0, 0))
        a.rot(f"cape_{s}2", 0.0, (0, 0, 0)).rot(f"cape_{s}2", ts, (18, 0, 0), "out").rot(f"cape_{s}2", 0.7, (-10, 0, 0)).rot(f"cape_{s}2", tu, (-10, 0, 0))
        a.rot(f"cape_{s}3", 0.0, (0, 0, 0)).rot(f"cape_{s}3", ts + 0.05, (20, 0, 0), "out").rot(f"cape_{s}3", 0.8, (-26, 0, 0)).rot(f"cape_{s}3", tu, (-26, 0, 0))
    _hold(a, tu)
    sa.settle(a, 1.5)
    # sand running backwards: one whole slow turn end over end, against the clock
    a.rot("halo_ring", 0.0, (0, 0, 0)).rot("halo_ring", ts - 0.05, (0, 0, 0), "hold").rot("halo_ring", tu + 0.1, (0, 0, 360), "smooth").rot("halo_ring", 1.5, (0, 0, 360), "hold")
    a.scl("halo", 0.0, 1.0).scl("halo", ts + 0.1, 1.3, "out").scl("halo", tu, 1.3).scl("halo", 1.45, 1.0)
    a.particle(0.02, "charge", "fist_l").particle(ts, "summon_ring", "fist_l").particle(ts + 0.45, "summon_ring", "fist_l")
    return sa.fill_idle(a)


# --------------------------------------------------------------------------- 4 - Homecoming

def recall() -> Anim:
    """Homecoming: the open hand thrown out towards something far away - then closed and hauled back."""
    a = Anim(NS + "recall", 0.9, "hold_on_last_frame")
    t0, tr = 0.16, 0.30
    a.pos("body", 0.0, (0, 0, 0)).pos("body", t0, (0, 0.5, -3.0), "out3").pos("body", tr - 0.04, (0, 0.5, -3.2)).pos("body", tr + 0.06, (0, -0.5, 2.4), "out3").pos("body", 0.6, (0, -0.3, 1.8))
    a.rot("body", 0.0, (0, 0, 0)).rot("body", t0, (8, 0, 0), "out3").rot("body", tr - 0.04, (9, 0, 0)).rot("body", tr + 0.06, (-9, 0, 0), "out3").rot("body", 0.6, (-7, 0, 0))
    a.rot("torso", 0.0, (0, 0, 0)).rot("torso", t0, (2, 26, 0), "out3").rot("torso", tr - 0.04, (2, 28, 0)).rot("torso", tr + 0.06, (-4, -18, 0), "out3").rot("torso", 0.6, (-4, -16, 0))
    a.rot("chest", 0.0, _idle("chest")).rot("chest", t0, (4, 8, 0), "out3").rot("chest", tr - 0.04, (4, 8, 0)).rot("chest", tr + 0.06, (-8, -10, 0), "out3").rot("chest", 0.6, (-7, -9, 0))
    a.rot("arm_l", 0.0, _idle("arm_l")).rot("arm_l", t0, (-90, 14, 0), "out3").rot("arm_l", tr - 0.04, (-92, 14, 0)).rot("arm_l", tr + 0.06, (-24, 0, -20), "out3").rot("arm_l", 0.6, (-22, 0, -18))
    a.rot("forearm_l", 0.0, _idle("forearm_l")).rot("forearm_l", t0, (-4, 0, 0), "out3").rot("forearm_l", tr - 0.04, (-2, 0, 0)).rot("forearm_l", tr + 0.06, (-126, 0, 0), "out3").rot("forearm_l", 0.6, (-122, 0, 0))
    a.rot("hand_l", 0.0, _idle("hand_l")).rot("hand_l", t0, (-68, 0, 0), "out3").rot("hand_l", tr - 0.04, (-72, 0, 0)).rot("hand_l", tr + 0.02, (0, 0, 0), "out3")
    a.rot("fingers_l", 0.0, _idle("fingers_l")).rot("fingers_l", t0, (-8, 0, 0), "out3").rot("fingers_l", tr - 0.04, (-8, 0, 0)).rot("fingers_l", tr + 0.01, FIST, "out3")
    a.rot("arm_r", 0.0, _idle("arm_r")).rot("arm_r", t0, (30, 0, 14), "out3").rot("arm_r", tr - 0.04, (32, 0, 14)).rot("arm_r", tr + 0.06, (-6, 0, 20), "out3").rot("arm_r", 0.6, (-4, 0, 18))
    a.rot("forearm_r", 0.0, _idle("forearm_r")).rot("forearm_r", t0, (-26, 0, 0), "out3").rot("forearm_r", tr + 0.06, (-34, 0, 0), "out3")
    a.rot("head", 0.0, _idle("head")).rot("head", t0, (-4, -18, 0), "out3").rot("head", tr - 0.04, (-4, -20, 0)).rot("head", tr + 0.06, (6, 8, 0), "out3").rot("head", 0.6, (5, 8, 0))
    a.rot("leg_r", 0.0, _idle("leg_r")).rot("leg_r", t0, (18, 0, 4), "out3").rot("leg_r", tr + 0.06, (-22, 0, 4), "out3")
    a.rot("shin_r", 0.0, _idle("shin_r")).rot("shin_r", tr + 0.06, (30, 0, 0), "out3")
    a.rot("leg_l", 0.0, _idle("leg_l")).rot("leg_l", t0, (-30, 0, -4), "out3").rot("leg_l", tr + 0.06, (12, 0, -4), "out3")
    a.rot("shin_l", 0.0, _idle("shin_l")).rot("shin_l", t0, (36, 0, 0), "out3").rot("shin_l", tr + 0.06, (14, 0, 0), "out3")
    a.rot("pauldron_l", 0.0, (0, 0, 0)).rot("pauldron_l", t0, (-14, 0, -8), "out3").rot("pauldron_l", tr + 0.06, (8, 0, 4), "out3")
    for s in "rl":
        a.rot(f"cape_{s}1", 0.0, (0, 0, 0)).rot(f"cape_{s}1", t0 + 0.04, (30, 0, 0), "out3").rot(f"cape_{s}1", tr + 0.1, (-12, 0, 0), "out3").rot(f"cape_{s}1", 0.9, (0, 0, 0))
        a.rot(f"cape_{s}2", 0.0, (0, 0, 0)).rot(f"cape_{s}2", t0 + 0.08, (18, 0, 0), "out3").rot(f"cape_{s}2", 0.9, (0, 0, 0))
    _hold(a, 0.6)
    sa.settle(a, 0.9)
    a.scl("halo", 0.0, 1.0).scl("halo", tr + 0.05, 1.28, "out3").scl("halo", 0.8, 1.0)
    a.particle(0.04, "fist_streak", "fist_l").particle(tr - 0.02, "heavy_trail", "fist_l")
    return sa.fill_idle(a)


# --------------------------------------------------------------------------- U - KEYSTONE

def keystone() -> Anim:
    """KEYSTONE: both arms swept wide to gather every loose piece - then the hands driven together, and it holds."""
    a = Anim(NS + "keystone", 1.5, "hold_on_last_frame")
    t1, t2, ti, th = 0.16, 0.56, 0.80, 1.16
    a.pos("body", 0.0, (0, 0, 0)).pos("body", t1, (0, -2.0, 0), "out").pos("body", t2, (0, 4.0, 1.0), "out3").pos("body", ti - 0.1, (0, 4.4, 1.2)).pos("body", ti, (0, 1.0, -1.5), "in3").pos("body", th, (0, 0.8, -1.2))
    a.rot("body", 0.0, (0, 0, 0)).rot("body", t1, (8, 0, 0), "out").rot("body", t2, (-8, 0, 0), "out3").rot("body", ti - 0.1, (-9, 0, 0)).rot("body", ti, (8, 0, 0), "in3").rot("body", th, (7, 0, 0))
    a.rot("chest", 0.0, _idle("chest")).rot("chest", t1, (8, 0, 0), "out").rot("chest", t2, (-16, 0, 0), "out3").rot("chest", ti - 0.1, (-17, 0, 0)).rot("chest", ti, (8, 0, 0), "in3").rot("chest", th, (7, 0, 0))
    a.rot("head", 0.0, _idle("head")).rot("head", t1, (16, 0, 0), "out").rot("head", t2, (-22, 0, 0), "out3").rot("head", ti - 0.1, (-22, 0, 0)).rot("head", ti, (10, 0, 0), "in3").rot("head", th, (8, 0, 0))
    a.rot("arm_r", 0.0, _idle("arm_r")).rot("arm_r", t1, (-30, -20, 10), "out").rot("arm_r", t2, (-10, 0, 112), "out3").rot("arm_r", ti - 0.1, (-4, 0, 116)).rot("arm_r", ti, (-46, 0, 53), "in3").rot("arm_r", th, (-45, 0, 52))
    a.rot("forearm_r", 0.0, _idle("forearm_r")).rot("forearm_r", t1, (-70, -30, 0), "out").rot("forearm_r", t2, (-10, 0, 0), "out3").rot("forearm_r", ti - 0.1, (-14, 0, 0)).rot("forearm_r", ti, (-85, -48, -38), "in3").rot("forearm_r", th, (-85, -48, -38))
    a.rot("arm_l", 0.0, _idle("arm_l")).rot("arm_l", t1, (-30, 20, -10), "out").rot("arm_l", t2, (-10, 0, -112), "out3").rot("arm_l", ti - 0.1, (-4, 0, -116)).rot("arm_l", ti, (-46, 30, 0), "in3").rot("arm_l", th, (-45, 30, 0))
    a.rot("forearm_l", 0.0, _idle("forearm_l")).rot("forearm_l", t1, (-70, 30, 0), "out").rot("forearm_l", t2, (-10, 0, 0), "out3").rot("forearm_l", ti - 0.1, (-14, 0, 0)).rot("forearm_l", ti, (-49, 49, -13), "in3").rot("forearm_l", th, (-49, 49, -13))
    a.rot("hand_l", 0.0, _idle("hand_l")).rot("hand_l", t1, (0, 90, 0), "out").rot("hand_l", t2, (-30, 0, 0), "out3").rot("hand_l", ti - 0.1, (-30, 0, 0)).rot("hand_l", ti, (-120, -14, 32), "in3")
    a.rot("fingers_l", 0.0, _idle("fingers_l")).rot("fingers_l", t2, (-6, 0, 0), "out3").rot("fingers_l", ti - 0.1, (-6, 0, 0)).rot("fingers_l", ti + 0.04, (24, 0, 0), "in3")
    a.rot("leg_r", 0.0, _idle("leg_r")).rot("leg_r", t1, (-30, 0, 3), "out").rot("leg_r", t2, (6, 0, 9), "out3").rot("leg_r", ti, (-16, 0, 6), "in3")
    a.rot("shin_r", 0.0, _idle("shin_r")).rot("shin_r", t1, (56, 0, 0), "out").rot("shin_r", t2, (10, 0, 0), "out3").rot("shin_r", ti, (30, 0, 0), "in3")
    a.rot("leg_l", 0.0, _idle("leg_l")).rot("leg_l", t1, (-36, 0, -3), "out").rot("leg_l", t2, (10, 0, -9), "out3").rot("leg_l", ti, (4, 0, -6), "in3")
    a.rot("shin_l", 0.0, _idle("shin_l")).rot("shin_l", t1, (60, 0, 0), "out").rot("shin_l", t2, (8, 0, 0), "out3").rot("shin_l", ti, (14, 0, 0), "in3")
    a.rot("pauldron_r", 0.0, (0, 0, 0)).rot("pauldron_r", t2, (0, 0, 24), "out3").rot("pauldron_r", ti - 0.1, (0, 0, 24)).rot("pauldron_r", ti, (-14, 0, 6), "in3")
    a.rot("pauldron_l", 0.0, (0, 0, 0)).rot("pauldron_l", t2, (0, 0, -24), "out3").rot("pauldron_l", ti - 0.1, (0, 0, -24)).rot("pauldron_l", ti, (-14, 0, -6), "in3")
    for s in "rl":
        a.rot(f"cape_{s}1", 0.0, (0, 0, 0)).rot(f"cape_{s}1", t1, (-8, 0, 0), "out").rot(f"cape_{s}1", t2 + 0.05, (56, 0, 0), "out3").rot(f"cape_{s}1", ti + 0.08, (20, 0, 0)).rot(f"cape_{s}1", th, (10, 0, 0))
        a.rot(f"cape_{s}2", 0.0, (0, 0, 0)).rot(f"cape_{s}2", t2 + 0.1, (28, 0, 0), "out3").rot(f"cape_{s}2", th, (8, 0, 0))
        a.rot(f"cape_{s}3", 0.0, (0, 0, 0)).rot(f"cape_{s}3", t2 + 0.15, (18, 0, 0), "out3").rot(f"cape_{s}3", th, (6, 0, 0))
    _hold(a, th)
    sa.settle(a, 1.5)
    # the hourglass swells, then turns over in the instant the hands meet
    a.scl("halo", 0.0, 1.0).scl("halo", t1, 0.85, "out").scl("halo", t2, 1.3, "out_back").scl("halo", ti - 0.05, 1.34).scl("halo", ti + 0.06, 1.12, "in3").scl("halo", 1.45, 1.0)
    a.pos("halo", 0.0, (0, 0, 0)).pos("halo", t1, (0, 0, 0)).pos("halo", t2, (0, 3, 5), "out3").pos("halo", ti + 0.06, (0, 2, 3), "in3").pos("halo", 1.45, (0, 0, 0))
    a.rot("halo_ring", 0.0, (0, 0, 0)).rot("halo_ring", ti - 0.12, (0, 0, 0), "hold").rot("halo_ring", ti + 0.08, (0, 0, -180), "in").rot("halo_ring", 1.4, (0, 0, -360), "out").rot("halo_ring", 1.5, (0, 0, -360), "hold")
    # the seal opens on the ground while the arms gather, locks when they close, and sinks away
    a.scl("fx_ring", 0.0, 0.0).scl("fx_ring", t1, 0.0, "hold").scl("fx_ring", t2, 0.92, "out_back").scl("fx_ring", ti - 0.04, 0.84, "smooth")
    a.scl("fx_ring", ti + 0.04, 1.3, "out3").scl("fx_ring", ti + 0.2, 1.15).scl("fx_ring", 1.2, 1.15).scl("fx_ring", 1.46, 0.0, "in")
    a.rot("fx_ring", 0.0, (0, 0, 0)).rot("fx_ring", ti - 0.04, (0, 150, 0), "in").rot("fx_ring", ti + 0.04, (0, 180, 0), "out3").rot("fx_ring", 1.5, (0, 196, 0), "linear")
    a.particle(0.05, "charge", "core").particle(ti - 0.08, "heavy_trail", "fist_r").particle(ti - 0.08, "heavy_trail", "fist_l")
    a.particle(ti, "summon_ring", "chest_core")
    return sa.fill_idle(a)


# --------------------------------------------------------------------------- registry

def build_all() -> Dict[str, Anim]:
    with _as_mender():
        ar = sa.attack_r()
        al = _resettle(sa.mirrored(ar, NS + "attack_l"), ar.length)
        summon = _halo(sa.summon(), ((0.0, 0.0, "smooth"), (0.2, 0.0, "hold"), (0.45, 1.25, "out3"), (0.7, 1.0, "smooth")))
        desummon = _halo(sa.desummon(), ((0.0, 1.0, "smooth"), (0.12, 1.15, "out"), (0.35, 0.0, "in")))
        anims = [ambient(), sa.hidden(), sa.aim(), idle_pose(), sa.move(), summon, desummon, _fist(ar),
                 _fist(al), _fist(sa.barrage()), _fist(sa.barrage_end()), mend(), rebuild(), recall(), keystone()]
    return {a.name[len(NS):]: a for a in anims}


PARTICLE_ALIASES = {
    "aura": "astral:mnd_aura",
    "aura_motes": "astral:mnd_aura_motes",
    "aura_stopped": "astral:mnd_aura_stopped",
    "summon_burst": "astral:mnd_summon_burst",
    "summon_ring": "astral:mnd_summon_ring",
    "desummon_burst": "astral:mnd_desummon_burst",
    "fist_streak": "astral:mnd_fist_streak",
    "heavy_trail": "astral:mnd_heavy_trail",
    "charge": "astral:mnd_charge",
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
        "controller.animation.astral.mender.action": {"initial_state": "boot", "states": states},
        "controller.animation.astral.mender.move": base["controller.animation.astral.sentinel.move"],
        "controller.animation.astral.mender.aura": base["controller.animation.astral.sentinel.aura"],
    }}


def client_entity(anims: Dict[str, Anim]) -> dict:
    animations = {name: a.name for name, a in anims.items()}
    animations.update({"ctrl_action": "controller.animation.astral.mender.action",
                       "ctrl_move": "controller.animation.astral.mender.move",
                       "ctrl_aura": "controller.animation.astral.mender.aura"})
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
    visibility = [{"*": True}] + [{b: pose_is("barrage")} for b in ghost_bones] + [{"fx_ring": pose_is("keystone")}]
    out = {RENDER_CONTROLLER: {"geometry": "Geometry.default",
                               "materials": [{"*": "Material.default"}] + [{b: "Material.ghost"} for b in blended],
                               "textures": ["Texture.default"], "part_visibility": visibility}}
    # The fragment uses the render controller shared by the simple helper entities. The Sovereign's file
    # already defines it; it is only emitted here if that ever stops being the case (no duplicate definitions).
    if PROP_RENDER_CONTROLLER not in sva.render_controllers_file([])["render_controllers"]:
        out[PROP_RENDER_CONTROLLER] = {"geometry": "Geometry.default", "materials": [{"*": "Material.default"}],
                                       "textures": ["Texture.default"]}
    return {"format_version": "1.10.0", "render_controllers": out}


# --------------------------------------------------------------------------- props

def prop_animations() -> List[Anim]:
    """The fragment tumbles on all three axes at unrelated rates, so no two look alike in flight."""
    spin = Anim(FRAGMENT_ANIM, 1.0, True)
    spin.expr("spin", "rotation", ["q.life_time * 540.0", "q.life_time * 760.0", "q.life_time * 310.0"],
              lambda t, env: (t * 540.0, t * 760.0, t * 310.0))
    return [spin]


def prop_client_entity(ident: str = FRAGMENT_ID, geometry: str = "geometry.astral.fragment",
                       texture: str = "textures/entity/astral/fragment", animation: str = FRAGMENT_ANIM,
                       particles: dict = None) -> dict:
    return sva.prop_client_entity(ident, geometry, texture, animation, particles)
