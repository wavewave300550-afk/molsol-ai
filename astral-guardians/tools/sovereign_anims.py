"""
Animations for Guardian No.002 - NOON SOVEREIGN, and for its two props.

The Sovereign shares its skeleton with the Midnight Sentinel, so the generic motions (ambient
layer, summon / desummon, jabs, the barrage, the time-stop cast) are built by the same functions
with the Sovereign's own idle stance; its signature moves - the kick, the volley and the decree
that calls the obelisk down - are defined here.

POSES / TIMING mirror src/guardians/noon_sovereign/poses.ts (tools/validate.py checks it).
"""
from __future__ import annotations

from typing import Dict, List, Tuple

import sentinel_anims as sa
from animkit import Anim, Vec3

NS = "animation.astral.sovereign."
ENTITY_ID = "astral:noon_sovereign"
GEOMETRY_ID = "geometry.astral.noon_sovereign"
TEXTURE_PATH = "textures/entity/astral/noon_sovereign"
RENDER_CONTROLLER = "controller.render.astral.sovereign"

POSES: Dict[int, Tuple[str, str, float]] = {
    0: ("idle", "idle_pose", 0.08),
    1: ("summon", "summon", 0.2),
    2: ("desummon", "desummon", 0.05),
    3: ("attack_r", "attack_r", 0.18),
    4: ("attack_l", "attack_l", 0.18),
    5: ("barrage", "barrage", 0.06),
    6: ("barrage_end", "barrage_end", 0.2),
    7: ("kick", "kick", 0.22),
    8: ("volley", "volley", 0.2),
    9: ("decree", "decree", 0.25),
    10: ("timestop_cast", "timestop_cast", 0.3),
    11: ("resume", "resume", 0.22),
}
POSE_ID = {v[0]: k for k, v in POSES.items()}

TIMING = {
    "summon": {"length": 0.8},
    "desummon": {"length": 0.5},
    "attack": {"impact": 0.10, "length": 0.4},
    "barrage": {"beat": 0.1, "loop": 0.4},
    "barrage_end": {"impact": 0.20, "length": 0.7},
    "kick": {"impact": 0.30, "length": 0.8},
    "volley": {"release": 0.25, "length": 0.8},
    "decree": {"drop": 0.30, "impact": 0.90, "length": 1.5},
    "timestop_cast": {"impact": 1.0, "length": 1.1},
    "resume": {"length": 0.6},
}
OBELISK_FALL = 0.60          # seconds the obelisk's own animation takes to reach the ground

# Regal and unhurried: fists on the hips, chin up, ankles crossed.
IDLE: Dict[str, Dict[str, Vec3]] = {
    "arm_r": {"rotation": (10, 0, 36)},
    "forearm_r": {"rotation": (-18, 0, -92)},
    "hand_r": {"rotation": (0, 0, 0)},
    "arm_l": {"rotation": (10, 0, -36)},
    "forearm_l": {"rotation": (-18, 0, 92)},
    "hand_l": {"rotation": (0, 0, 0)},
    "chest": {"rotation": (-7, 0, 0)},
    "torso": {"rotation": (0, 0, 0)},
    "head": {"rotation": (-6, 0, 0)},
    "leg_r": {"rotation": (-6, 0, 2)},
    "shin_r": {"rotation": (12, 0, 0)},
    "foot_r": {"rotation": (34, 0, 0)},
    "leg_l": {"rotation": (-15, 0, -2)},
    "shin_l": {"rotation": (27, 0, 0)},
    "foot_l": {"rotation": (34, 0, 0)},
}


class _as_sovereign:
    """Run the shared animation builders with the Sovereign's namespace and idle stance."""

    def __enter__(self):
        self._saved = (sa.NS, sa.IDLE)
        sa.NS, sa.IDLE = NS, IDLE
        return self

    def __exit__(self, *exc):
        sa.NS, sa.IDLE = self._saved
        return False


def idle_pose() -> Anim:
    a = Anim(NS + "idle_pose", 4.0, True)
    for bone, chans in IDLE.items():
        for ch, v in chans.items():
            a.key(bone, ch, 0.0, v)
    for t, k in ((0.0, 0.0), (2.0, 1.0), (4.0, 0.0)):       # a slow, satisfied breath
        a.rot("chest", t, (-7 - 2 * k, 0, 0))
        a.rot("head", t, (-6 + 2 * k, 0, 0))
        a.rot("leg_l", t, (-15 - 3 * k, 0, -2))
    return a


def kick() -> Anim:
    """Zenith Kick: chamber the right leg, then drive the heel straight through the target."""
    a = Anim(NS + "kick", 0.8, "hold_on_last_frame")
    ti = 0.30
    a.rot("body", 0.0, (0, 0, 0)).rot("body", 0.16, (8, 0, 0), "out").rot("body", ti, (-24, 0, 0), "in3").rot("body", 0.5, (-22, 0, 0))
    a.pos("body", 0.0, (0, 0, 0)).pos("body", 0.16, (0, -1.5, 2), "out").pos("body", ti, (0, 1.5, -5.5), "in3").pos("body", 0.5, (0, 1, -5))
    a.rot("torso", 0.0, (0, 0, 0)).rot("torso", 0.16, (0, 18, 0), "out").rot("torso", ti, (0, -22, 0), "in3").rot("torso", 0.5, (0, -20, 0))
    a.rot("leg_r", 0.0, (-6, 0, 2)).rot("leg_r", 0.16, (-74, 0, 4), "out").rot("leg_r", ti, (-96, 0, 0), "in3").rot("leg_r", 0.5, (-92, 0, 0))
    a.rot("shin_r", 0.0, (12, 0, 0)).rot("shin_r", 0.16, (112, 0, 0), "out").rot("shin_r", ti, (4, 0, 0), "in3").rot("shin_r", 0.5, (8, 0, 0))
    a.rot("foot_r", 0.0, (34, 0, 0)).rot("foot_r", ti, (-24, 0, 0), "in3").rot("foot_r", 0.5, (-20, 0, 0))
    a.rot("leg_l", 0.0, (-15, 0, -2)).rot("leg_l", ti, (22, 0, -4), "in3").rot("leg_l", 0.5, (20, 0, -4))
    a.rot("shin_l", 0.0, (27, 0, 0)).rot("shin_l", ti, (10, 0, 0), "in3").rot("shin_l", 0.5, (10, 0, 0))
    a.rot("arm_r", 0.0, (10, 0, 36)).rot("arm_r", 0.16, (-40, 0, 30), "out").rot("arm_r", ti, (30, 0, 62), "in3").rot("arm_r", 0.5, (28, 0, 60))
    a.rot("forearm_r", 0.0, (-18, 0, -92)).rot("forearm_r", 0.16, (-70, 0, -20), "out").rot("forearm_r", ti, (-20, 0, 0), "in3")
    a.rot("arm_l", 0.0, (10, 0, -36)).rot("arm_l", 0.16, (-50, 0, -24), "out").rot("arm_l", ti, (-30, 0, -70), "in3").rot("arm_l", 0.5, (-28, 0, -68))
    a.rot("forearm_l", 0.0, (-18, 0, 92)).rot("forearm_l", 0.16, (-80, 0, 20), "out").rot("forearm_l", ti, (-24, 0, 0), "in3")
    a.rot("head", 0.0, (-6, 0, 0)).rot("head", ti, (20, 14, 0), "in3").rot("head", 0.5, (20, 14, 0))
    a.rot("tasset_f", 0.0, (0, 0, 0)).rot("tasset_f", ti, (-70, 0, 0), "in3").rot("tasset_f", 0.55, (-50, 0, 0)).rot("tasset_f", 0.8, (0, 0, 0))
    for s in "rl":
        a.rot(f"cape_{s}1", 0.0, (0, 0, 0)).rot(f"cape_{s}1", ti + 0.06, (-30, 0, 0), "out3").rot(f"cape_{s}1", 0.8, (0, 0, 0))
    sa.settle(a, 0.8)
    a.particle(ti - 0.06, "heavy_trail", "sole_r")
    return sa.fill_idle(a)


def volley() -> Anim:
    """Gnomon Volley: arms crossed over the chest, then flung wide as the shards leave."""
    a = Anim(NS + "volley", 0.8, "hold_on_last_frame")
    tr = 0.25
    a.rot("torso", 0.0, (0, 0, 0)).rot("torso", 0.14, (10, 0, 0), "out").rot("torso", tr, (-8, 0, 0), "in3").rot("torso", 0.5, (-6, 0, 0))
    a.pos("body", 0.0, (0, 0, 0)).pos("body", 0.14, (0, -1, 1), "out").pos("body", tr, (0, 1.5, -2), "in3").pos("body", 0.5, (0, 1, -1.5))
    a.rot("arm_r", 0.0, (10, 0, 36)).rot("arm_r", 0.14, (-72, -48, 0), "out").rot("arm_r", tr, (-78, 62, 8), "in3").rot("arm_r", 0.5, (-74, 58, 8))
    a.rot("forearm_r", 0.0, (-18, 0, -92)).rot("forearm_r", 0.14, (-60, 0, 0), "out").rot("forearm_r", tr, (-4, 0, 0), "in3").rot("forearm_r", 0.5, (-6, 0, 0))
    a.rot("arm_l", 0.0, (10, 0, -36)).rot("arm_l", 0.14, (-72, 48, 0), "out").rot("arm_l", tr, (-78, -62, -8), "in3").rot("arm_l", 0.5, (-74, -58, -8))
    a.rot("forearm_l", 0.0, (-18, 0, 92)).rot("forearm_l", 0.14, (-60, 0, 0), "out").rot("forearm_l", tr, (-4, 0, 0), "in3").rot("forearm_l", 0.5, (-6, 0, 0))
    a.rot("head", 0.0, (-6, 0, 0)).rot("head", 0.14, (12, 0, 0), "out").rot("head", tr, (-10, 0, 0), "in3")
    a.rot("chest", 0.0, (-7, 0, 0)).rot("chest", 0.14, (8, 0, 0), "out").rot("chest", tr, (-14, 0, 0), "in3").rot("chest", 0.5, (-12, 0, 0))
    a.rot("pauldron_r", 0.0, (0, 0, 0)).rot("pauldron_r", tr, (-10, 0, 10), "in3").rot("pauldron_r", 0.5, (-10, 0, 10))
    a.rot("pauldron_l", 0.0, (0, 0, 0)).rot("pauldron_l", tr, (-10, 0, -10), "in3").rot("pauldron_l", 0.5, (-10, 0, -10))
    a.scl("halo", 0.0, 1.0).scl("halo", tr + 0.03, 1.5, "out3").scl("halo", 0.7, 1.0)
    for s in "rl":
        a.rot(f"cape_{s}1", 0.0, (0, 0, 0)).rot(f"cape_{s}1", tr + 0.08, (40, 0, 0), "out3").rot(f"cape_{s}1", 0.8, (0, 0, 0))
    sa.settle(a, 0.8)
    a.particle(tr - 0.03, "fist_streak", "fist_r").particle(tr - 0.03, "fist_streak", "fist_l")
    return sa.fill_idle(a)


def decree() -> Anim:
    """Obelisk Fall: one finger to the zenith, held while it falls - then the arm comes down with it."""
    a = Anim(NS + "decree", 1.5, "hold_on_last_frame")
    td, ti = 0.30, 0.90
    a.pos("body", 0.0, (0, 0, 0)).pos("body", td, (0, 3.5, 0), "out3").pos("body", ti - 0.1, (0, 4.0, 0)).pos("body", ti, (0, 0.5, -2), "in3").pos("body", 1.2, (0, 0, -1.5))
    a.rot("body", 0.0, (0, 0, 0)).rot("body", td, (-8, 0, 0), "out3").rot("body", ti - 0.1, (-10, 0, 0)).rot("body", ti, (16, 0, 0), "in3").rot("body", 1.2, (14, 0, 0))
    a.rot("arm_r", 0.0, (10, 0, 36)).rot("arm_r", td, (-172, 0, 8), "out3").rot("arm_r", ti - 0.1, (-176, 0, 6)).rot("arm_r", ti, (-62, -8, 0), "in3").rot("arm_r", 1.2, (-58, -8, 0))
    a.rot("forearm_r", 0.0, (-18, 0, -92)).rot("forearm_r", td, (-4, 0, 0), "out3").rot("forearm_r", ti, (0, 0, 0), "in3")
    a.rot("arm_l", 0.0, (10, 0, -36)).rot("arm_l", td, (16, 0, -44), "out3").rot("arm_l", ti, (30, 0, -30), "in3")
    a.rot("forearm_l", 0.0, (-18, 0, 92)).rot("forearm_l", td, (-22, 0, 96), "out3")
    a.rot("head", 0.0, (-6, 0, 0)).rot("head", td, (-30, 0, 0), "out3").rot("head", ti - 0.1, (-32, 0, 0)).rot("head", ti, (14, 0, 0), "in3").rot("head", 1.2, (12, 0, 0))
    a.rot("chest", 0.0, (-7, 0, 0)).rot("chest", td, (-16, 0, 0), "out3").rot("chest", ti, (6, 0, 0), "in3")
    a.rot("leg_r", 0.0, (-6, 0, 2)).rot("leg_r", td, (6, 0, 4), "out3").rot("leg_r", ti, (-30, 0, 4), "in3")
    a.rot("shin_r", 0.0, (12, 0, 0)).rot("shin_r", ti, (50, 0, 0), "in3")
    a.scl("halo", 0.0, 1.0).scl("halo", td, 1.6, "out_back").scl("halo", ti, 1.7).scl("halo", ti + 0.08, 0.9, "in3").scl("halo", 1.3, 1.0)
    a.rot("halo", 0.0, (0, 0, 0)).rot("halo", ti, (0, 0, -540), "in").rot("halo", 1.5, (0, 0, -720), "out")
    for s in "rl":
        a.rot(f"cape_{s}1", 0.0, (0, 0, 0)).rot(f"cape_{s}1", td, (-14, 0, 0), "out3").rot(f"cape_{s}1", ti + 0.06, (46, 0, 0), "out3").rot(f"cape_{s}1", 1.5, (0, 0, 0))
        a.rot(f"cape_{s}2", 0.0, (0, 0, 0)).rot(f"cape_{s}2", ti + 0.1, (24, 0, 0), "out3").rot(f"cape_{s}2", 1.5, (0, 0, 0))
    sa.settle(a, 1.5)
    a.rot("halo", 1.5, (0, 0, -720), "linear")
    a.particle(0.04, "charge", "fist_r").particle(ti - 0.04, "heavy_trail", "fist_r")
    return sa.fill_idle(a)


def build_all() -> Dict[str, Anim]:
    with _as_sovereign():
        ar = sa.attack_r()
        anims = [sa.ambient(), sa.hidden(), sa.aim(), idle_pose(), sa.move(), sa.summon(), sa.desummon(), ar,
                 sa.mirrored(ar, NS + "attack_l"), sa.barrage(), sa.barrage_end(), kick(), volley(), decree(),
                 sa.timestop_cast(), sa.resume()]
    return {a.name[len(NS):]: a for a in anims}


PARTICLE_ALIASES = {
    "aura": "astral:sov_aura",
    "aura_motes": "astral:sov_aura_motes",
    "aura_stopped": "astral:sov_aura_stopped",
    "summon_burst": "astral:sov_summon_burst",
    "summon_ring": "astral:sov_summon_ring",
    "desummon_burst": "astral:sov_desummon_burst",
    "fist_streak": "astral:sov_fist_streak",
    "heavy_trail": "astral:sov_heavy_trail",
    "charge": "astral:sov_charge",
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
        "controller.animation.astral.sovereign.action": {"initial_state": "boot", "states": states},
        "controller.animation.astral.sovereign.move": base["controller.animation.astral.sentinel.move"],
        "controller.animation.astral.sovereign.aura": base["controller.animation.astral.sentinel.aura"],
    }}


def client_entity(anims: Dict[str, Anim]) -> dict:
    animations = {name: a.name for name, a in anims.items()}
    animations.update({"ctrl_action": "controller.animation.astral.sovereign.action",
                       "ctrl_move": "controller.animation.astral.sovereign.move",
                       "ctrl_aura": "controller.animation.astral.sovereign.aura"})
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
    blended = list(ghost_bones) + ["ts_ring"]
    visibility = [{"*": True}] + [{b: pose_is("barrage")} for b in ghost_bones] + [{"ts_ring": pose_is("timestop_cast")}]
    return {"format_version": "1.10.0", "render_controllers": {
        RENDER_CONTROLLER: {"geometry": "Geometry.default",
                            "materials": [{"*": "Material.default"}] + [{b: "Material.ghost"} for b in blended],
                            "textures": ["Texture.default"], "part_visibility": visibility},
        # shared by the simple helper entities (sun shard, obelisk)
        "controller.render.astral.prop": {"geometry": "Geometry.default", "materials": [{"*": "Material.default"}],
                                          "textures": ["Texture.default"]},
    }}


# --------------------------------------------------------------------------- props

def prop_animations() -> List[Anim]:
    spin = Anim("animation.astral.sun_shard.spin", 1.0, True)
    spin.expr("spin", "rotation", [0, "q.life_time * 1440.0", 0], lambda t, env: (0, t * 1440.0, 0))
    # The obelisk arrives from high above, lands after OBELISK_FALL seconds, stands, then sinks away.
    fall = Anim("animation.astral.obelisk.fall", 3.5, "hold_on_last_frame")
    fall.pos("stone", 0.0, (0, 300, 0)).pos("stone", OBELISK_FALL, (0, 0, 0), "in")
    fall.pos("stone", OBELISK_FALL + 0.06, (0, 3, 0), "out").pos("stone", OBELISK_FALL + 0.16, (0, 0, 0), "in")
    fall.pos("stone", 2.6, (0, 0, 0), "hold").pos("stone", 3.4, (0, -75, 0), "in")
    fall.rot("stone", 0.0, (0, 0, 0)).rot("stone", 2.6, (0, 0, 0), "hold").rot("stone", 3.4, (4, 0, -3), "in")
    fall.scl("stone", 0.0, (1, 1.15, 1)).scl("stone", OBELISK_FALL, (1, 1.15, 1), "hold")
    fall.scl("stone", OBELISK_FALL + 0.05, (1.12, 0.9, 1.12), "out").scl("stone", OBELISK_FALL + 0.2, (1, 1, 1))
    fall.particle(OBELISK_FALL, "dust", "base")
    return [spin, fall]


def prop_client_entity(ident: str, geometry: str, texture: str, animation: str, particles: dict = None) -> dict:
    description = {
        "identifier": ident,
        "materials": {"default": "entity_emissive_alpha"},
        "textures": {"default": texture},
        "geometry": {"default": geometry},
        "animations": {"main": animation},
        "scripts": {"animate": ["main"], "should_update_effects_offscreen": "1.0"},
        "render_controllers": ["controller.render.astral.prop"],
    }
    # Bedrock rejects an EMPTY particle_effects object ("Node has too few children"): leave the key out
    if particles:
        description["particle_effects"] = dict(particles)
    return {"format_version": "1.10.0", "minecraft:client_entity": {"description": description}}
