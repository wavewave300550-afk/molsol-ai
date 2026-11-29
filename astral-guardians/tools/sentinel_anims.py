"""
Animations for Guardian No.001 - MIDNIGHT SENTINEL.

Rotation conventions (Bedrock):  arm/leg  -X = swing forward,  +X on body/head = lean/pitch forward,
+Y = turn towards the entity's right,  +Z on the right arm = lift it out sideways (left arm: -Z).

POSES maps the value of the synced entity property `astral:pose` to the animation that the
client-side controller plays. The gameplay script only ever sets that integer - see
src/guardians/midnight_sentinel/poses.ts, which must stay in sync (tools/validate.py checks it).
"""
from __future__ import annotations

import math
from typing import Dict, List, Tuple

from animkit import Anim, Vec3

NS = "animation.astral.sentinel."

# pose id -> (state name, animation short name, blend-out seconds)
POSES: Dict[int, Tuple[str, str, float]] = {
    0: ("idle", "idle_pose", 0.08),
    1: ("summon", "summon", 0.2),
    2: ("desummon", "desummon", 0.05),
    3: ("attack_r", "attack_r", 0.18),
    4: ("attack_l", "attack_l", 0.18),
    5: ("barrage", "barrage", 0.06),
    6: ("barrage_end", "barrage_end", 0.2),
    7: ("lance", "lance", 0.2),
    8: ("heavy", "heavy", 0.22),
    9: ("counter_stance", "counter_stance", 0.05),
    10: ("counter_hit", "counter_hit", 0.22),
    11: ("timestop_cast", "timestop_cast", 0.3),
    12: ("resume", "resume", 0.22),
}
POSE_ID = {v[0]: k for k, v in POSES.items()}

# Timing contract with the gameplay script (seconds from the start of the animation).
TIMING = {
    "summon": {"length": 0.8},
    "desummon": {"length": 0.5},
    "attack": {"impact": 0.10, "length": 0.4},
    "barrage": {"beat": 0.1, "loop": 0.4},
    "barrage_end": {"impact": 0.20, "length": 0.7},
    "lance": {"impact": 0.25, "length": 0.75},
    "heavy": {"impact": 0.50, "length": 1.0},
    "counter_hit": {"impact": 0.10, "length": 0.55},
    "timestop_cast": {"impact": 1.0, "length": 1.1},
    "resume": {"length": 0.6},
}

# --------------------------------------------------------------------------- the idle stance
# Arms folded across the chest, floating with one knee drawn up.
IDLE: Dict[str, Dict[str, Vec3]] = {
    "arm_r": {"rotation": (-30, -16, 6)},
    "forearm_r": {"rotation": (-80, -72, 0)},
    "hand_r": {"rotation": (0, 0, 0)},
    "arm_l": {"rotation": (-38, 16, -6)},
    "forearm_l": {"rotation": (-72, 74, 0)},
    "hand_l": {"rotation": (0, 0, 0)},
    "chest": {"rotation": (-4, 0, 0)},
    "torso": {"rotation": (0, 0, 0)},
    "head": {"rotation": (3, 0, 0)},
    "leg_r": {"rotation": (-24, 0, 3)},
    "shin_r": {"rotation": (40, 0, 0)},
    "foot_r": {"rotation": (24, 0, 0)},
    "leg_l": {"rotation": (7, 0, -3)},
    "shin_l": {"rotation": (10, 0, 0)},
    "foot_l": {"rotation": (32, 0, 0)},
}

_SIDE = {"_r": "_l", "_l": "_r"}


def _mirror_name(b: str) -> str:
    for a, c in (("_r", "_l"), ("_l", "_r")):
        if b.endswith(a):
            return b[:-2] + c
        for i in "123":
            if b.endswith(a + i):
                return b[:-3] + c + i
    return b


def mirrored(src: Anim, name: str) -> Anim:
    """Left/right mirror of an animation (bone names swapped, Y/Z rotation and X position negated)."""
    from animkit import Track
    a = Anim(name, src.length, src.loop)
    for bone, chans in src.tracks.items():
        nb = _mirror_name(bone)
        for ch, tr in chans.items():
            assert isinstance(tr, Track), "mirroring expressions is not supported"
            for t, v, ease in tr.keys:
                if ch == "rotation":
                    v = (v[0], -v[1], -v[2])
                elif ch == "position":
                    v = (-v[0], v[1], v[2])
                a.key(nb, ch, t, v, ease)
    for t, eff, loc in src.particles:
        a.particle(t, eff, _mirror_name(loc) if loc else loc)
    for t, eff in src.sounds:
        a.sound(t, eff)
    return a


def fill_idle(a: Anim) -> Anim:
    """Bones the idle stance poses but this animation leaves alone keep their idle values."""
    for bone, chans in IDLE.items():
        for ch, v in chans.items():
            if bone not in a.tracks or ch not in a.tracks[bone]:
                a.key(bone, ch, 0.0, v)
    return a


def settle(a: Anim, t: float, ease: str = "smooth") -> Anim:
    """Key every animated bone back to the idle stance at time t."""
    for bone, chans in list(a.tracks.items()):
        for ch in list(chans.keys()):
            if bone in ("lance", "shield", "ts_ring") or bone.startswith("ghost"):
                continue
            if ch == "rotation":
                a.rot(bone, t, IDLE.get(bone, {}).get("rotation", (0, 0, 0)), ease)
            elif ch == "position":
                a.pos(bone, t, (0, 0, 0), ease)
            elif ch == "scale":
                a.scl(bone, t, (1, 1, 1), ease)
    return a


def _sin(amp: float, speed: float, phase: float = 0.0, offset: float = 0.0):
    """(molang, python) pair for offset + sin(life_time * speed + phase) * amp  (degrees)."""
    mol = f"math.sin(q.life_time * {speed:g} + {phase:g}) * {amp:g}"
    if offset:
        mol = f"{offset:g} + {mol}"
    return mol, (lambda t: offset + math.sin(math.radians(t * speed + phase)) * amp)


# --------------------------------------------------------------------------- always-on ambient layer

def ambient() -> Anim:
    a = Anim(NS + "ambient", 1.0, True)

    def ex(bone, ch, parts):
        mol = [p[0] if isinstance(p, tuple) else p for p in parts]
        fns = [p[1] if isinstance(p, tuple) else (lambda t, c=p: c) for p in parts]
        a.expr(bone, ch, mol, lambda t, env, f=fns: (f[0](t), f[1](t), f[2](t)))

    ex("body", "position", [0, _sin(0.9, 120), 0])
    ex("body", "rotation", [_sin(1.2, 120, 40), 0, _sin(0.8, 75)])
    ex("chest", "rotation", [_sin(0.8, 120, 90), 0, 0])
    ex("head", "rotation", [_sin(1.5, 90), _sin(4.0, 40), 0])
    ex("pauldron_r", "rotation", [0, 0, _sin(1.0, 120, 90)])
    ex("pauldron_l", "rotation", [0, 0, _sin(-1.0, 120, 90)])
    ex("tasset_f", "rotation", [_sin(-2.0, 120, 20), 0, 0])
    ex("tasset_b", "rotation", [_sin(3.0, 120, 60), 0, 0])
    for side, ph in (("r", 0), ("l", 28)):
        ex(f"cape_{side}1", "rotation", [_sin(3.0, 150, ph, 2), 0, _sin(1.0, 95, ph)])
        ex(f"cape_{side}2", "rotation", [_sin(4.5, 150, ph - 50, 3), 0, 0])
        ex(f"cape_{side}3", "rotation", [_sin(6.0, 150, ph - 100, 4), 0, 0])
    # the clock halo: the rim creeps round, the hands run - and stand at twelve while time is stopped
    a.expr("halo_ring", "rotation", [0, 0, "q.life_time * 14.0"], lambda t, env: (0, 0, t * 14.0))
    a.expr("hand_minute", "rotation", [0, 0, "q.property('astral:ts_active') ? 0.0 : q.life_time * -36.0"],
           lambda t, env: (0, 0, 0.0 if env.get("ts_active") else t * -36.0))
    a.expr("hand_hour", "rotation", [0, 0, "q.property('astral:ts_active') ? 0.0 : q.life_time * -3.0 - 60.0"],
           lambda t, env: (0, 0, 0.0 if env.get("ts_active") else t * -3.0 - 60.0))
    a.expr("halo", "scale", ["1.0 + math.sin(q.life_time * 120.0) * 0.02"] * 3,
           lambda t, env: (1.0 + math.sin(math.radians(t * 120)) * 0.02,) * 3)
    return a


def hidden() -> Anim:
    a = Anim(NS + "hidden", 0.1, True)
    a.scl("root", 0.0, (0, 0, 0))
    return a


def aim() -> Anim:
    """Tilt the whole body with the synced `astral:aim` property so blows follow the owner's line of sight."""
    a = Anim(NS + "aim", 1.0, True)
    a.expr("body", "rotation", ["q.property('astral:aim')", 0, 0], lambda t, env: (env.get("aim", 0.0), 0, 0))
    return a


def idle_pose() -> Anim:
    a = Anim(NS + "idle_pose", 4.0, True)
    for bone, chans in IDLE.items():
        for ch, v in chans.items():
            a.key(bone, ch, 0.0, v)
    # a slow flex of the folded arms so the stance never looks frozen
    for t, k in ((0.0, 0.0), (2.0, 1.0), (4.0, 0.0)):
        a.rot("arm_r", t, (-30 - 2 * k, -16, 6))
        a.rot("arm_l", t, (-38 - 2 * k, 16, -6))
        a.rot("leg_r", t, (-24 - 3 * k, 0, 3))
        a.rot("shin_r", t, (40 + 4 * k, 0, 0))
    return a


def move() -> Anim:
    """Additive lean while the owner is moving."""
    a = Anim(NS + "move", 1.0, True)
    a.rot("body", 0, (17, 0, 0))
    a.pos("body", 0, (0, -1.0, -1.5))
    a.rot("head", 0, (-12, 0, 0))
    a.rot("leg_r", 0, (20, 0, 0))
    a.rot("leg_l", 0, (24, 0, 0))
    a.rot("shin_l", 0, (14, 0, 0))
    a.rot("tasset_f", 0, (16, 0, 0))
    a.rot("tasset_b", 0, (22, 0, 0))
    for s in "rl":
        a.rot(f"cape_{s}1", 0, (20, 0, 0))
        a.rot(f"cape_{s}2", 0, (14, 0, 0))
        a.rot(f"cape_{s}3", 0, (10, 0, 0))
    return a


# --------------------------------------------------------------------------- summon / desummon

def summon() -> Anim:
    a = Anim(NS + "summon", 0.8, "hold_on_last_frame")
    a.scl("root", 0.0, 0.02).scl("root", 0.28, 1.14, "out3").scl("root", 0.42, 1.0, "smooth")
    a.rot("root", 0.0, (0, 230, 0)).rot("root", 0.5, (0, 0, 0), "out3")
    a.pos("body", 0.0, (0, -9, 0)).pos("body", 0.3, (0, 3.5, 0), "out3").pos("body", 0.55, (0, 0, 0))
    # arms burst open, then fold
    a.rot("arm_r", 0.0, (-10, 0, 20)).rot("arm_r", 0.28, (-18, 0, 96), "out3")
    a.rot("arm_l", 0.0, (-10, 0, -20)).rot("arm_l", 0.28, (-18, 0, -96), "out3")
    a.rot("forearm_r", 0.0, (-60, 0, 0)).rot("forearm_r", 0.28, (-12, 0, 0), "out3")
    a.rot("forearm_l", 0.0, (-60, 0, 0)).rot("forearm_l", 0.28, (-12, 0, 0), "out3")
    a.rot("chest", 0.0, (10, 0, 0)).rot("chest", 0.28, (-14, 0, 0), "out3")
    a.rot("head", 0.0, (20, 0, 0)).rot("head", 0.28, (-22, 0, 0), "out3")
    a.rot("leg_r", 0.0, (-50, 0, 0)).rot("leg_r", 0.3, (4, 0, 8), "out3")
    a.rot("shin_r", 0.0, (80, 0, 0)).rot("shin_r", 0.3, (6, 0, 0), "out3")
    a.rot("leg_l", 0.0, (-50, 0, 0)).rot("leg_l", 0.3, (10, 0, -8), "out3")
    a.rot("shin_l", 0.0, (80, 0, 0)).rot("shin_l", 0.3, (6, 0, 0), "out3")
    a.rot("foot_r", 0.0, (30, 0, 0)).rot("foot_l", 0.0, (30, 0, 0))
    a.scl("halo", 0.0, 0.0).scl("halo", 0.2, 0.0, "hold").scl("halo", 0.45, 1.7, "out3").scl("halo", 0.7, 1.0)
    for s in "rl":
        a.rot(f"cape_{s}1", 0.0, (10, 0, 0)).rot(f"cape_{s}1", 0.28, (58, 0, 0), "out3").rot(f"cape_{s}1", 0.75, (0, 0, 0))
        a.rot(f"cape_{s}2", 0.0, (0, 0, 0)).rot(f"cape_{s}2", 0.32, (26, 0, 0), "out3").rot(f"cape_{s}2", 0.78, (0, 0, 0))
        a.rot(f"cape_{s}3", 0.0, (0, 0, 0)).rot(f"cape_{s}3", 0.36, (18, 0, 0), "out3").rot(f"cape_{s}3", 0.8, (0, 0, 0))
    for b in ("arm_r", "arm_l", "forearm_r", "forearm_l", "chest", "head", "leg_r", "leg_l", "shin_r", "shin_l",
              "foot_r", "foot_l"):
        a.rot(b, 0.8, IDLE.get(b, {}).get("rotation", (0, 0, 0)), "smooth")
    a.particle(0.0, "summon_burst", "feet").particle(0.12, "summon_ring", "core")
    return fill_idle(a)


def desummon() -> Anim:
    a = Anim(NS + "desummon", 0.5, "hold_on_last_frame")
    a.scl("root", 0.0, 1.0).scl("root", 0.12, 1.08, "out").scl("root", 0.45, 0.0, "in")
    a.rot("root", 0.0, (0, 0, 0)).rot("root", 0.45, (0, -220, 0), "in")
    a.pos("body", 0.0, (0, 0, 0)).pos("body", 0.14, (0, 3, 0), "out").pos("body", 0.45, (0, -8, 0), "in")
    a.rot("arm_r", 0.0, IDLE["arm_r"]["rotation"]).rot("arm_r", 0.14, (-14, 0, 60), "out").rot("arm_r", 0.45, (-10, 0, 10), "in")
    a.rot("arm_l", 0.0, IDLE["arm_l"]["rotation"]).rot("arm_l", 0.14, (-14, 0, -60), "out").rot("arm_l", 0.45, (-10, 0, -10), "in")
    a.rot("forearm_r", 0.0, IDLE["forearm_r"]["rotation"]).rot("forearm_r", 0.14, (-20, 0, 0), "out")
    a.rot("forearm_l", 0.0, IDLE["forearm_l"]["rotation"]).rot("forearm_l", 0.14, (-20, 0, 0), "out")
    a.rot("head", 0.0, (3, 0, 0)).rot("head", 0.3, (18, 0, 0))
    a.scl("halo", 0.0, 1.0).scl("halo", 0.12, 1.4, "out").scl("halo", 0.35, 0.0, "in")
    a.particle(0.05, "desummon_burst", "core")
    return fill_idle(a)


# --------------------------------------------------------------------------- basic attack (jab)

def attack_r() -> Anim:
    a = Anim(NS + "attack_r", 0.4, "hold_on_last_frame")
    # wind-up (blended in from the idle stance), strike at 0.10 s
    a.rot("torso", 0.0, (0, 16, 0)).rot("torso", 0.10, (5, -24, 0), "out3").rot("torso", 0.22, (5, -22, 0))
    a.pos("body", 0.0, (0, 0, 1)).pos("body", 0.10, (0, 0, -3.5), "out3").pos("body", 0.22, (0, 0, -3))
    a.rot("arm_r", 0.0, (-38, 4, 12)).rot("arm_r", 0.10, (-93, -7, 0), "out3").rot("arm_r", 0.22, (-91, -7, 0))
    a.rot("forearm_r", 0.0, (-112, 0, 0)).rot("forearm_r", 0.10, (-2, 0, 0), "out3").rot("forearm_r", 0.22, (-4, 0, 0))
    a.rot("arm_l", 0.0, (-58, 14, -4)).rot("arm_l", 0.10, (-26, -12, -14), "out3").rot("arm_l", 0.22, (-28, -12, -14))
    a.rot("forearm_l", 0.0, (-112, 26, 0)).rot("forearm_l", 0.10, (-104, 10, 0), "out3").rot("forearm_l", 0.22, (-104, 10, 0))
    a.rot("head", 0.0, (2, -10, 0)).rot("head", 0.10, (0, 14, 0), "out3").rot("head", 0.22, (0, 14, 0))
    a.rot("chest", 0.0, (-2, 6, 0)).rot("chest", 0.10, (6, -8, 0), "out3").rot("chest", 0.22, (6, -8, 0))
    a.rot("leg_r", 0.0, (-10, 0, 3)).rot("leg_r", 0.10, (16, 0, 3), "out3").rot("leg_r", 0.22, (16, 0, 3))
    a.rot("shin_r", 0.0, (30, 0, 0)).rot("shin_r", 0.10, (14, 0, 0), "out3").rot("shin_r", 0.22, (14, 0, 0))
    a.rot("leg_l", 0.0, (-8, 0, -3)).rot("leg_l", 0.10, (-30, 0, -3), "out3").rot("leg_l", 0.22, (-30, 0, -3))
    a.rot("shin_l", 0.0, (20, 0, 0)).rot("shin_l", 0.10, (44, 0, 0), "out3").rot("shin_l", 0.22, (44, 0, 0))
    a.rot("pauldron_r", 0.0, (0, 0, 0)).rot("pauldron_r", 0.10, (-14, 0, 8), "out3").rot("pauldron_r", 0.22, (-14, 0, 8))
    settle(a, 0.4)
    a.particle(0.08, "fist_streak", "fist_r")
    return fill_idle(a)


# --------------------------------------------------------------------------- barrage (loop) + finisher

BARRAGE_GHOSTS = {
    # bone: (beat offset within the 0.2 s arm cycle, pitch, yaw)
    "ghost_r1": (0.05, -78, -14), "ghost_r2": (0.10, -101, 9), "ghost_r3": (0.15, -92, -22),
    "ghost_l1": (0.15, -80, 14), "ghost_l2": (0.00, -103, -9), "ghost_l3": (0.05, -90, 22),
}


def barrage() -> Anim:
    L = 0.4
    a = Anim(NS + "barrage", L, True)
    ext_r, cock_r = (-90, -8, 0), (-34, 2, 14)
    fext, fcock = (-3, 0, 0), (-118, 0, 0)
    # right arm strikes on beats 0.0 / 0.2, left arm on 0.1 / 0.3
    for i in range(5):
        t = i * 0.1
        r_out = i % 2 == 0
        a.rot("arm_r", t, ext_r if r_out else cock_r, "linear")
        a.rot("forearm_r", t, fext if r_out else fcock, "linear")
        a.rot("arm_l", t, (cock_r[0], -cock_r[1], -cock_r[2]) if r_out else (ext_r[0], -ext_r[1], -ext_r[2]), "linear")
        a.rot("forearm_l", t, fcock if r_out else fext, "linear")
        a.rot("torso", t, (4, -15, 0) if r_out else (4, 15, 0), "smooth")
        a.rot("chest", t, (5, -6, 0) if r_out else (5, 6, 0), "smooth")
        a.rot("pauldron_r", t, (-12, 0, 8) if r_out else (0, 0, 0), "linear")
        a.rot("pauldron_l", t, (0, 0, 0) if r_out else (-12, 0, -8), "linear")
        a.pos("body", t, (0.5 if r_out else -0.5, 0, -2.5), "smooth")
    a.rot("body", 0, (13, 0, 0))
    a.rot("head", 0, (-8, 0, 0))
    a.rot("leg_r", 0, (22, 0, 5)).rot("shin_r", 0, (22, 0, 0)).rot("foot_r", 0, (20, 0, 0))
    a.rot("leg_l", 0, (-36, 0, -5)).rot("shin_l", 0, (52, 0, 0)).rot("foot_l", 0, (10, 0, 0))
    for s in "rl":
        a.rot(f"cape_{s}1", 0, (34, 0, 0)).rot(f"cape_{s}2", 0, (22, 0, 0)).rot(f"cape_{s}3", 0, (16, 0, 0))
    a.rot("tasset_b", 0, (30, 0, 0))
    # after-images: straight arms that shoot out on their own beat and shrink back between beats
    for bone, (off, pitch, yaw) in BARRAGE_GHOSTS.items():
        sgn = 1 if "_l" in bone else -1
        for i in range(-1, 4):
            t0 = off + i * 0.2
            for dt, sc, pt in ((0.0, 1.12, pitch), (0.05, 0.8, pitch + 6), (0.10, 0.42, pitch + 26),
                               (0.15, 0.7, pitch + 10)):
                t = round(t0 + dt, 4)
                if 0 <= t <= L:
                    a.scl(bone, t, (1, sc, 1), "linear")
                    a.rot(bone, t, (pt, yaw, sgn * (3 if dt else 0)), "linear")
    a.particle(0.0, "fist_streak", "fist_r").particle(0.2, "fist_streak", "fist_r")
    a.particle(0.1, "fist_streak", "fist_l").particle(0.3, "fist_streak", "fist_l")
    return fill_idle(a)


def barrage_end() -> Anim:
    a = Anim(NS + "barrage_end", 0.7, "hold_on_last_frame")
    a.rot("torso", 0.0, (0, 10, 0)).rot("torso", 0.11, (-4, 40, 0), "out").rot("torso", 0.20, (10, -42, 0), "in3").rot("torso", 0.42, (9, -40, 0))
    a.rot("body", 0.0, (10, 0, 0)).rot("body", 0.11, (-7, 0, 0), "out").rot("body", 0.20, (19, 0, 0), "in3").rot("body", 0.42, (17, 0, 0))
    a.pos("body", 0.0, (0, 0, -2)).pos("body", 0.11, (0, -1, 2.5), "out").pos("body", 0.20, (0, 0.5, -7), "in3").pos("body", 0.42, (0, 0, -6.5))
    a.rot("arm_r", 0.0, (-50, 0, 10)).rot("arm_r", 0.11, (-16, 22, 28), "out").rot("arm_r", 0.20, (-96, -13, 0), "in3").rot("arm_r", 0.42, (-93, -13, 0))
    a.rot("forearm_r", 0.0, (-90, 0, 0)).rot("forearm_r", 0.11, (-128, 0, 0), "out").rot("forearm_r", 0.20, (0, 0, 0), "in3").rot("forearm_r", 0.42, (-3, 0, 0))
    a.rot("arm_l", 0.0, (-60, 0, -8)).rot("arm_l", 0.11, (-78, -14, 0), "out").rot("arm_l", 0.20, (-18, -16, -24), "in3").rot("arm_l", 0.42, (-20, -16, -24))
    a.rot("forearm_l", 0.0, (-80, 0, 0)).rot("forearm_l", 0.11, (-22, 0, 0), "out").rot("forearm_l", 0.20, (-108, 0, 0), "in3").rot("forearm_l", 0.42, (-108, 0, 0))
    a.rot("head", 0.0, (-6, 0, 0)).rot("head", 0.11, (4, -26, 0), "out").rot("head", 0.20, (-10, 26, 0), "in3").rot("head", 0.42, (-10, 26, 0))
    a.rot("leg_r", 0.0, (22, 0, 5)).rot("leg_r", 0.20, (28, 0, 5)).rot("leg_r", 0.42, (28, 0, 5))
    a.rot("shin_r", 0.0, (22, 0, 0)).rot("shin_r", 0.42, (12, 0, 0))
    a.rot("leg_l", 0.0, (-36, 0, -5)).rot("leg_l", 0.20, (-46, 0, -5)).rot("leg_l", 0.42, (-46, 0, -5))
    a.rot("shin_l", 0.0, (52, 0, 0)).rot("shin_l", 0.42, (58, 0, 0))
    a.rot("pauldron_r", 0.0, (0, 0, 0)).rot("pauldron_r", 0.20, (-16, 0, 10), "in3").rot("pauldron_r", 0.42, (-16, 0, 10))
    for s in "rl":
        a.rot(f"cape_{s}1", 0.0, (34, 0, 0)).rot(f"cape_{s}1", 0.25, (56, 0, 0), "out").rot(f"cape_{s}1", 0.7, (0, 0, 0))
        a.rot(f"cape_{s}2", 0.0, (22, 0, 0)).rot(f"cape_{s}2", 0.30, (30, 0, 0), "out").rot(f"cape_{s}2", 0.7, (0, 0, 0))
    settle(a, 0.7)
    a.particle(0.16, "heavy_trail", "fist_r")
    return fill_idle(a)


# --------------------------------------------------------------------------- Long Hand (ranged pierce)

def lance() -> Anim:
    a = Anim(NS + "lance", 0.75, "hold_on_last_frame")
    a.rot("torso", 0.0, (0, 8, 0)).rot("torso", 0.16, (-3, 30, 0), "out").rot("torso", 0.25, (5, -30, 0), "in3").rot("torso", 0.55, (5, -28, 0))
    a.pos("body", 0.0, (0, 0, 0)).pos("body", 0.16, (0, 0, 2), "out").pos("body", 0.25, (0, 0, -4), "in3").pos("body", 0.55, (0, 0, -3.5))
    a.rot("arm_r", 0.0, (-40, 0, 8)).rot("arm_r", 0.16, (-28, 14, 14), "out").rot("arm_r", 0.25, (-90, -5, 0), "in3").rot("arm_r", 0.55, (-90, -5, 0))
    a.rot("forearm_r", 0.0, (-90, 0, 0)).rot("forearm_r", 0.16, (-116, 0, 0), "out").rot("forearm_r", 0.25, (0, 0, 0), "in3").rot("forearm_r", 0.55, (0, 0, 0))
    # the left hand sights along the line, then snaps back as a counterweight
    a.rot("arm_l", 0.0, (-50, 0, -6)).rot("arm_l", 0.16, (-86, -8, 0), "out").rot("arm_l", 0.25, (-30, -8, -22), "in3").rot("arm_l", 0.55, (-30, -8, -22))
    a.rot("forearm_l", 0.0, (-70, 0, 0)).rot("forearm_l", 0.16, (-8, 0, 0), "out").rot("forearm_l", 0.25, (-100, 0, 0), "in3").rot("forearm_l", 0.55, (-100, 0, 0))
    a.rot("head", 0.0, (0, -6, 0)).rot("head", 0.16, (2, -20, 0), "out").rot("head", 0.25, (-2, 20, 0), "in3").rot("head", 0.55, (-2, 20, 0))
    a.rot("leg_r", 0.0, (-10, 0, 3)).rot("leg_r", 0.25, (22, 0, 4), "in3").rot("leg_r", 0.55, (22, 0, 4))
    a.rot("shin_r", 0.0, (30, 0, 0)).rot("shin_r", 0.25, (12, 0, 0), "in3").rot("shin_r", 0.55, (12, 0, 0))
    a.rot("leg_l", 0.0, (-6, 0, -3)).rot("leg_l", 0.25, (-34, 0, -4), "in3").rot("leg_l", 0.55, (-34, 0, -4))
    a.rot("shin_l", 0.0, (16, 0, 0)).rot("shin_l", 0.25, (48, 0, 0), "in3").rot("shin_l", 0.55, (48, 0, 0))
    a.rot("pauldron_r", 0.0, (0, 0, 0)).rot("pauldron_r", 0.25, (-14, 0, 8), "in3").rot("pauldron_r", 0.55, (-14, 0, 8))
    # the blade of light: hidden until the thrust lands, then snaps out to full length and reels back in
    a.scl("lance", 0.0, (1, 0.02, 1)).scl("lance", 0.22, (1, 0.02, 1), "hold")
    a.scl("lance", 0.28, (1.25, 1.0, 1.25), "out3").scl("lance", 0.5, (1.0, 1.0, 1.0)).scl("lance", 0.62, (0.6, 0.02, 0.6), "in")
    settle(a, 0.75)
    a.particle(0.22, "lance_flash", "fist_r")
    return fill_idle(a)


# --------------------------------------------------------------------------- Dead Centre (heavy precise blow)

def heavy() -> Anim:
    a = Anim(NS + "heavy", 1.0, "hold_on_last_frame")
    ti = 0.5
    a.pos("body", 0.0, (0, 0, 0)).pos("body", 0.38, (0, -2.5, 3.5), "out").pos("body", ti, (0, 1, -10), "in3").pos("body", 0.7, (0, 0.5, -9))
    a.rot("body", 0.0, (0, 0, 0)).rot("body", 0.38, (-9, 0, 0), "out").rot("body", ti, (22, 0, 0), "in3").rot("body", 0.7, (20, 0, 0))
    a.rot("torso", 0.0, (0, 0, 0)).rot("torso", 0.38, (-3, 48, 0), "out").rot("torso", ti, (9, -50, 0), "in3").rot("torso", 0.7, (8, -48, 0))
    a.rot("chest", 0.0, (-4, 0, 0)).rot("chest", 0.38, (-6, 10, 0), "out").rot("chest", ti, (6, -10, 0), "in3").rot("chest", 0.7, (6, -10, 0))
    a.rot("forearm_r", 0.0, (-80, -40, 0)).rot("forearm_r", 0.38, (-134, 0, 0), "out").rot("forearm_r", ti, (0, 0, 0), "in3").rot("forearm_r", 0.7, (-3, 0, 0))
    # the cocked fist trembles while it charges
    a.rot("arm_r", 0.0, (-30, -8, 6))
    for i, t in enumerate((0.12, 0.18, 0.24, 0.30, 0.36)):
        a.rot("arm_r", t, (-8 + (2 if i % 2 else -2), 30, 36 + (3 if i % 2 else -3)), "out" if i == 0 else "linear")
    a.rot("arm_r", ti, (-97, -12, 0), "in3").rot("arm_r", 0.7, (-94, -12, 0))
    a.rot("arm_l", 0.0, (-38, 8, -6)).rot("arm_l", 0.38, (-84, -16, 0), "out").rot("arm_l", ti, (-16, -22, -26), "in3").rot("arm_l", 0.7, (-18, -22, -26))
    a.rot("forearm_l", 0.0, (-72, 40, 0)).rot("forearm_l", 0.38, (-14, 0, 0), "out").rot("forearm_l", ti, (-112, 0, 0), "in3").rot("forearm_l", 0.7, (-112, 0, 0))
    a.rot("head", 0.0, (3, 0, 0)).rot("head", 0.38, (8, -34, 0), "out").rot("head", ti, (-14, 32, 0), "in3").rot("head", 0.7, (-13, 32, 0))
    a.rot("leg_r", 0.0, (-24, 0, 3)).rot("leg_r", 0.38, (-40, 0, 6), "out").rot("leg_r", ti, (34, 0, 5), "in3").rot("leg_r", 0.7, (32, 0, 5))
    a.rot("shin_r", 0.0, (40, 0, 0)).rot("shin_r", 0.38, (76, 0, 0), "out").rot("shin_r", ti, (10, 0, 0), "in3").rot("shin_r", 0.7, (10, 0, 0))
    a.rot("leg_l", 0.0, (7, 0, -3)).rot("leg_l", 0.38, (-14, 0, -6), "out").rot("leg_l", ti, (-50, 0, -5), "in3").rot("leg_l", 0.7, (-48, 0, -5))
    a.rot("shin_l", 0.0, (10, 0, 0)).rot("shin_l", 0.38, (44, 0, 0), "out").rot("shin_l", ti, (62, 0, 0), "in3").rot("shin_l", 0.7, (60, 0, 0))
    a.rot("pauldron_r", 0.0, (0, 0, 0)).rot("pauldron_r", 0.38, (8, 0, -6), "out").rot("pauldron_r", ti, (-18, 0, 10), "in3").rot("pauldron_r", 0.7, (-18, 0, 10))
    a.scl("halo", 0.0, 1.0).scl("halo", 0.38, 1.35, "out").scl("halo", ti + 0.04, 0.9, "in3").scl("halo", 0.8, 1.0)
    a.rot("halo", 0.0, (0, 0, 0)).rot("halo", ti, (0, 0, -360), "in")
    for s in "rl":
        a.rot(f"cape_{s}1", 0.0, (0, 0, 0)).rot(f"cape_{s}1", 0.38, (-10, 0, 0), "out").rot(f"cape_{s}1", ti + 0.06, (34, 0, 0), "out3").rot(f"cape_{s}1", 1.0, (0, 0, 0))
        a.rot(f"cape_{s}2", 0.0, (0, 0, 0)).rot(f"cape_{s}2", ti + 0.1, (22, 0, 0), "out3").rot(f"cape_{s}2", 1.0, (0, 0, 0))
    settle(a, 1.0)
    a.rot("halo", 1.0, (0, 0, -360), "linear")
    a.particle(0.04, "charge", "fist_r").particle(ti - 0.04, "heavy_trail", "fist_r")
    return fill_idle(a)


# --------------------------------------------------------------------------- Counter-Clock (guard + riposte)

GUARD = {
    "arm_r": (-66, -30, 0), "forearm_r": (-98, 0, 0), "arm_l": (-74, 30, 0), "forearm_l": (-92, 0, 0),
    "torso": (6, 0, 0), "chest": (2, 0, 0), "head": (10, 0, 0),
    "leg_r": (-34, 0, 8), "shin_r": (58, 0, 0), "leg_l": (12, 0, -8), "shin_l": (30, 0, 0),
}


def counter_stance() -> Anim:
    a = Anim(NS + "counter_stance", 0.3, "hold_on_last_frame")
    for bone, v in GUARD.items():
        a.rot(bone, 0.0, IDLE.get(bone, {}).get("rotation", (0, 0, 0))).rot(bone, 0.14, v, "out3")
    a.pos("body", 0.0, (0, 0, 0)).pos("body", 0.14, (0, -1.5, -1), "out3")
    a.scl("shield", 0.0, 0.0).scl("shield", 0.18, 1.12, "out3").scl("shield", 0.3, 1.0)
    a.rot("shield", 0.0, (0, 0, -90)).rot("shield", 0.3, (0, 0, 0), "out3")
    a.particle(0.05, "guard_spark", "core")
    return fill_idle(a)


def counter_hit() -> Anim:
    a = Anim(NS + "counter_hit", 0.55, "hold_on_last_frame")
    ti = 0.10
    for bone, v in GUARD.items():
        a.rot(bone, 0.0, v)
    a.pos("body", 0.0, (0, -1.5, -1)).pos("body", ti, (0, 0.5, -11), "in3").pos("body", 0.32, (0, 0, -10))
    a.rot("body", 0.0, (0, 0, 0)).rot("body", ti, (20, 0, 0), "in3").rot("body", 0.32, (18, 0, 0))
    a.rot("torso", ti, (8, -46, 0), "in3").rot("torso", 0.32, (8, -44, 0))
    a.rot("arm_r", ti, (-95, -9, 0), "in3").rot("arm_r", 0.32, (-93, -9, 0))
    a.rot("forearm_r", ti, (0, 0, 0), "in3").rot("forearm_r", 0.32, (-3, 0, 0))
    a.rot("arm_l", ti, (-18, -16, -26), "in3").rot("arm_l", 0.32, (-18, -16, -26))
    a.rot("forearm_l", ti, (-110, 0, 0), "in3").rot("forearm_l", 0.32, (-110, 0, 0))
    a.rot("head", ti, (-12, 30, 0), "in3").rot("head", 0.32, (-12, 30, 0))
    a.rot("leg_r", ti, (34, 0, 5), "in3").rot("leg_r", 0.32, (32, 0, 5))
    a.rot("shin_r", ti, (10, 0, 0), "in3").rot("shin_r", 0.32, (10, 0, 0))
    a.rot("leg_l", ti, (-48, 0, -5), "in3").rot("leg_l", 0.32, (-46, 0, -5))
    a.rot("shin_l", ti, (60, 0, 0), "in3").rot("shin_l", 0.32, (58, 0, 0))
    a.rot("pauldron_r", 0.0, (0, 0, 0)).rot("pauldron_r", ti, (-18, 0, 10), "in3").rot("pauldron_r", 0.32, (-18, 0, 10))
    # the barrier bursts as the riposte goes through it
    a.scl("shield", 0.0, 1.0).scl("shield", 0.08, 1.9, "out").scl("shield", 0.14, 0.0, "in")
    a.rot("shield", 0.0, (0, 0, 0)).rot("shield", 0.14, (0, 0, 120), "linear")
    for s in "rl":
        a.rot(f"cape_{s}1", 0.0, (0, 0, 0)).rot(f"cape_{s}1", ti + 0.06, (34, 0, 0), "out3").rot(f"cape_{s}1", 0.55, (0, 0, 0))
        a.rot(f"cape_{s}2", 0.0, (0, 0, 0)).rot(f"cape_{s}2", ti + 0.1, (22, 0, 0), "out3").rot(f"cape_{s}2", 0.55, (0, 0, 0))
    settle(a, 0.55)
    a.particle(0.06, "heavy_trail", "fist_r")
    return fill_idle(a)


# --------------------------------------------------------------------------- ZERO HOUR (time stop)

def timestop_cast() -> Anim:
    a = Anim(NS + "timestop_cast", 1.1, "hold_on_last_frame")
    t1, t2 = 0.36, 0.6
    # gather: curl in, arms crossed low
    a.pos("body", 0.0, (0, 0, 0)).pos("body", t1, (0, -2.5, 0), "out").pos("body", t2, (0, 5.5, 0), "out3").pos("body", 1.1, (0, 4.5, 0))
    a.rot("body", 0.0, (0, 0, 0)).rot("body", t1, (10, 0, 0), "out").rot("body", t2, (-6, 0, 0), "out3")
    a.rot("chest", 0.0, (-4, 0, 0)).rot("chest", t1, (10, 0, 0), "out").rot("chest", t2, (-16, 0, 0), "out3")
    a.rot("head", 0.0, (3, 0, 0)).rot("head", t1, (22, 0, 0), "out").rot("head", t2, (-26, 0, 0), "out3")
    a.rot("arm_r", 0.0, (-30, -16, 6)).rot("arm_r", t1, (-56, -38, 0), "out").rot("arm_r", t2, (-8, 0, 108), "out3").rot("arm_r", 1.1, (-8, 0, 102))
    a.rot("forearm_r", 0.0, (-80, -72, 0)).rot("forearm_r", t1, (-74, -20, 0), "out").rot("forearm_r", t2, (-14, 0, 0), "out3")
    a.rot("arm_l", 0.0, (-38, 16, -6)).rot("arm_l", t1, (-56, 38, 0), "out").rot("arm_l", t2, (-8, 0, -108), "out3").rot("arm_l", 1.1, (-8, 0, -102))
    a.rot("forearm_l", 0.0, (-72, 74, 0)).rot("forearm_l", t1, (-74, 20, 0), "out").rot("forearm_l", t2, (-14, 0, 0), "out3")
    a.rot("hand_r", 0.0, (0, 0, 0)).rot("hand_r", t2, (0, 0, 20), "out3")
    a.rot("hand_l", 0.0, (0, 0, 0)).rot("hand_l", t2, (0, 0, -20), "out3")
    a.rot("leg_r", 0.0, (-24, 0, 3)).rot("leg_r", t1, (-48, 0, 3), "out").rot("leg_r", t2, (-12, 0, 6), "out3")
    a.rot("shin_r", 0.0, (40, 0, 0)).rot("shin_r", t1, (84, 0, 0), "out").rot("shin_r", t2, (26, 0, 0), "out3")
    a.rot("leg_l", 0.0, (7, 0, -3)).rot("leg_l", t1, (-40, 0, -3), "out").rot("leg_l", t2, (10, 0, -6), "out3")
    a.rot("shin_l", 0.0, (10, 0, 0)).rot("shin_l", t1, (76, 0, 0), "out").rot("shin_l", t2, (12, 0, 0), "out3")
    a.rot("pauldron_r", 0.0, (0, 0, 0)).rot("pauldron_r", t2, (0, 0, 22), "out3")
    a.rot("pauldron_l", 0.0, (0, 0, 0)).rot("pauldron_l", t2, (0, 0, -22), "out3")
    for s in "rl":
        a.rot(f"cape_{s}1", 0.0, (0, 0, 0)).rot(f"cape_{s}1", t1, (-8, 0, 0), "out").rot(f"cape_{s}1", t2 + 0.05, (66, 0, 0), "out3").rot(f"cape_{s}1", 1.1, (44, 0, 0))
        a.rot(f"cape_{s}2", 0.0, (0, 0, 0)).rot(f"cape_{s}2", t2 + 0.1, (30, 0, 0), "out3").rot(f"cape_{s}2", 1.1, (20, 0, 0))
        a.rot(f"cape_{s}3", 0.0, (0, 0, 0)).rot(f"cape_{s}3", t2 + 0.15, (20, 0, 0), "out3").rot(f"cape_{s}3", 1.1, (12, 0, 0))
    # the halo swells and the great dial opens under the Sentinel, then races outwards as time stops
    a.scl("halo", 0.0, 1.0).scl("halo", t1, 0.8, "out").scl("halo", t2, 2.0, "out_back").scl("halo", 1.1, 1.9)
    a.rot("halo", 0.0, (0, 0, 0)).rot("halo", 1.0, (0, 0, -720), "in").rot("halo", 1.1, (0, 0, -720), "hold")
    a.scl("ts_ring", 0.0, 0.0).scl("ts_ring", 0.3, 0.0, "hold").scl("ts_ring", 0.62, 1.0, "out_back")
    a.scl("ts_ring", 0.95, 1.05).scl("ts_ring", 1.1, 7.0, "in")
    a.rot("ts_ring", 0.0, (0, 0, 0)).rot("ts_ring", 1.0, (0, 300, 0), "in").rot("ts_ring", 1.1, (0, 360, 0), "linear")
    a.pos("ts_ring", 0.0, (0, -14, 0)).pos("ts_ring", 0.62, (0, -14, 0)).pos("ts_ring", 1.1, (0, -18, 0))
    a.particle(0.05, "charge", "core").particle(t2 - 0.04, "summon_ring", "core")
    return fill_idle(a)


def resume() -> Anim:
    a = Anim(NS + "resume", 0.6, "hold_on_last_frame")
    a.rot("arm_r", 0.0, (-8, 0, 70)).rot("arm_r", 0.3, (-20, 0, 14), "out3")
    a.rot("arm_l", 0.0, (-8, 0, -70)).rot("arm_l", 0.3, (-20, 0, -14), "out3")
    a.rot("forearm_r", 0.0, (-14, 0, 0)).rot("forearm_r", 0.3, (-40, 0, 0), "out3")
    a.rot("forearm_l", 0.0, (-14, 0, 0)).rot("forearm_l", 0.3, (-40, 0, 0), "out3")
    a.rot("head", 0.0, (-10, 0, 0)).rot("head", 0.3, (8, 0, 0), "out3")
    a.pos("body", 0.0, (0, 2, 0)).pos("body", 0.3, (0, -1, 0), "out3")
    a.scl("halo", 0.0, 1.5).scl("halo", 0.45, 1.0, "out3")
    a.rot("halo", 0.0, (0, 0, 0)).rot("halo", 0.5, (0, 0, -360), "out3")
    settle(a, 0.6)
    a.rot("halo", 0.6, (0, 0, -360), "linear")
    return fill_idle(a)


# --------------------------------------------------------------------------- registry

def build_all() -> Dict[str, Anim]:
    ar = attack_r()
    anims = [ambient(), hidden(), aim(), idle_pose(), move(), summon(), desummon(), ar,
             mirrored(ar, NS + "attack_l"), barrage(), barrage_end(), lance(), heavy(),
             counter_stance(), counter_hit(), timestop_cast(), resume()]
    return {a.name[len(NS):]: a for a in anims}


def action_controller() -> dict:
    """State machine driven by the synced `astral:pose` property."""
    def cond(pid: int) -> str:
        return f"q.property('astral:pose') == {pid}"
    states = {"boot": {"animations": ["hidden"],
                       "transitions": [{name: cond(pid)} for pid, (name, _, _) in POSES.items()]}}
    for pid, (name, anim, blend) in POSES.items():
        states[name] = {
            "animations": [anim],
            "transitions": [{n2: cond(p2)} for p2, (n2, _, _) in POSES.items() if p2 != pid],
            "blend_transition": blend,
            "blend_via_shortest_path": True,
        }
    return {"initial_state": "boot", "states": states}


def controllers_file() -> dict:
    return {
        "format_version": "1.10.0",
        "animation_controllers": {
            "controller.animation.astral.sentinel.action": action_controller(),
            "controller.animation.astral.sentinel.move": {
                "initial_state": "still",
                "states": {
                    "still": {"transitions": [{"moving": "q.property('astral:moving')"}], "blend_transition": 0.25},
                    "moving": {"animations": ["move"], "transitions": [{"still": "!q.property('astral:moving')"}],
                               "blend_transition": 0.3},
                },
            },
            "controller.animation.astral.sentinel.aura": {
                "initial_state": "off",
                "states": {
                    "off": {"transitions": [{"stopped": "q.property('astral:pose') != 2 && q.property('astral:ts_active')"},
                                            {"on": "q.property('astral:pose') != 2"}]},
                    "on": {"particle_effects": [{"effect": "aura", "locator": "core"},
                                                {"effect": "aura_motes", "locator": "feet"}],
                           "transitions": [{"off": "q.property('astral:pose') == 2"},
                                           {"stopped": "q.property('astral:ts_active')"}]},
                    "stopped": {"particle_effects": [{"effect": "aura_stopped", "locator": "core"}],
                                "transitions": [{"off": "q.property('astral:pose') == 2"},
                                                {"on": "!q.property('astral:ts_active')"}]},
                },
            },
        },
    }


# --------------------------------------------------------------------------- client entity wiring

ENTITY_ID = "astral:midnight_sentinel"
GEOMETRY_ID = "geometry.astral.midnight_sentinel"
TEXTURE_PATH = "textures/entity/astral/midnight_sentinel"
RENDER_CONTROLLER = "controller.render.astral.sentinel"

# short name used inside the client entity -> particle identifier
PARTICLE_ALIASES = {
    "aura": "astral:aura",
    "aura_motes": "astral:aura_motes",
    "aura_stopped": "astral:aura_stopped",
    "summon_burst": "astral:summon_burst",
    "summon_ring": "astral:summon_ring",
    "desummon_burst": "astral:desummon_burst",
    "fist_streak": "astral:fist_streak",
    "heavy_trail": "astral:heavy_trail",
    "charge": "astral:charge",
    "lance_flash": "astral:lance_flash",
    "guard_spark": "astral:guard_spark",
}


def client_entity(anims: Dict[str, Anim]) -> dict:
    animations = {name: a.name for name, a in anims.items()}
    animations.update({
        "ctrl_action": "controller.animation.astral.sentinel.action",
        "ctrl_move": "controller.animation.astral.sentinel.move",
        "ctrl_aura": "controller.animation.astral.sentinel.aura",
    })
    return {
        "format_version": "1.10.0",
        "minecraft:client_entity": {
            "description": {
                "identifier": ENTITY_ID,
                "materials": {"default": "entity_emissive_alpha", "ghost": "entity_alphablend"},
                "textures": {"default": TEXTURE_PATH},
                "geometry": {"default": GEOMETRY_ID},
                "animations": animations,
                "scripts": {
                    "animate": ["ambient", "aim", "ctrl_action", "ctrl_move", "ctrl_aura"],
                    "should_update_effects_offscreen": "1.0",
                },
                "render_controllers": [RENDER_CONTROLLER],
                "particle_effects": dict(PARTICLE_ALIASES),
                "enable_attachables": False,
                "hide_armor": True,
            },
        },
    }


def render_controllers_file(ghost_bones: List[str]) -> dict:
    """One geometry, two materials (emissive body / blended effect bones); effect bones only show in their pose."""
    def pose_is(*names: str) -> str:
        return " || ".join(f"q.property('astral:pose') == {POSE_ID[n]}" for n in names)
    blended = list(ghost_bones) + ["shield", "ts_ring"]
    visibility = [{"*": True}]
    visibility += [{b: pose_is("barrage")} for b in ghost_bones]
    visibility += [{"lance": pose_is("lance")},
                   {"shield": pose_is("counter_stance", "counter_hit")},
                   {"ts_ring": pose_is("timestop_cast")}]
    return {
        "format_version": "1.10.0",
        "render_controllers": {
            RENDER_CONTROLLER: {
                "geometry": "Geometry.default",
                "materials": [{"*": "Material.default"}] + [{b: "Material.ghost"} for b in blended],
                "textures": ["Texture.default"],
                "part_visibility": visibility,
            },
        },
    }
