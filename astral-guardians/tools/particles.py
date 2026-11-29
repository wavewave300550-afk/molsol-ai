"""
Particle effects, their sprite sheets and the time-stop fog for Astral Guardians.

Everything is generated: `build(rp_dir)` writes
    particles/astral_*.particle.json
    textures/particle/astral_sprites.png      (4x4 sheet of 32 px sprites, white + alpha, tinted per effect)
    textures/particle/astral_dial.png         (256 px clock dial used by the time-stop shock rings)
    textures/particle/astral_mender.png       (two 16 px debris chips in colour, for the Dawn Mender's fragments)
    fogs/astral_timestop.fog.json
and returns the list of particle identifiers (used by validation and by the script's FX table).
"""
from __future__ import annotations

import json
import math
import os
from typing import Dict, List

from PIL import Image

CELL = 32
SHEET = 128
SPRITES = {"glow": (0, 0), "spark": (1, 0), "ring": (2, 0), "flash": (3, 0),
           "streak": (0, 1), "wisp": (1, 1), "clock": (2, 1), "shard": (3, 1), "mote": (0, 2)}
SPRITE_TEX = "textures/particle/astral_sprites"
DIAL_TEX = "textures/particle/astral_dial"
MENDER_TEX = "textures/particle/astral_mender"
CHIP = 16                 # cell size of the debris-chip sheet
AGE = "(v.particle_age / v.particle_lifetime)"


# --------------------------------------------------------------------------- sprite sheet

def _put(img, cx, cy, fn):
    px = img.load()
    for y in range(CELL):
        for x in range(CELL):
            a = fn((x + 0.5 - CELL / 2) / (CELL / 2), (y + 0.5 - CELL / 2) / (CELL / 2))
            a = max(0.0, min(1.0, a))
            px[cx * CELL + x, cy * CELL + y] = (255, 255, 255, int(round(a * 255)))


def sprite_sheet() -> Image.Image:
    img = Image.new("RGBA", (SHEET, SHEET), (255, 255, 255, 0))

    def glow(x, y):
        r = math.hypot(x, y)
        return (1 - r) ** 2 if r < 1 else 0

    def spark(x, y):
        r = math.hypot(x, y)
        core = max(0.0, 1 - r * 3.2)
        arm = max(0.0, 1 - abs(x) * 9) * max(0.0, 1 - abs(y) * 1.15) + max(0.0, 1 - abs(y) * 9) * max(0.0, 1 - abs(x) * 1.15)
        return core + arm * 0.85

    def ring(x, y):
        r = math.hypot(x, y)
        return max(0.0, 1 - abs(r - 0.82) * 9)

    def flash(x, y):
        r = math.hypot(x, y)
        ang = math.atan2(y, x)
        rays = (0.5 + 0.5 * math.cos(ang * 8)) ** 6
        return max(0.0, 1 - r * 2.4) + rays * max(0.0, 1 - r * 1.05) * 0.9

    def streak(x, y):
        return max(0.0, 1 - abs(y) * 5.5) * max(0.0, 1 - abs(x) * 1.02) ** 1.4

    def wisp(x, y):
        # teardrop: wide at the bottom, tapering upwards
        t = (y + 1) / 2
        half = 0.12 + 0.55 * t ** 1.3
        return max(0.0, 1 - abs(x) / half) * max(0.0, min(1.0, t * 1.4)) * max(0.0, 1 - max(0.0, y - 0.6) * 2.5)

    def clock(x, y):
        r = math.hypot(x, y)
        a = 1.0 if 0.70 <= r <= 0.9 else 0.0
        if abs(x) < 0.09 and -0.6 < y < 0.06:
            a = 1.0                       # minute hand at twelve
        if abs(y) < 0.09 and -0.06 < x < 0.42:
            a = 1.0                       # hour hand at three
        if r < 0.13:
            a = 1.0
        return a

    def shard(x, y):
        return 1.0 if abs(x) * 1.7 + abs(y) < 0.9 else 0.0

    def mote(x, y):
        r = math.hypot(x, y)
        return max(0.0, 1 - r * 4) + max(0.0, 1 - r) ** 3 * 0.45

    for name, fn in (("glow", glow), ("spark", spark), ("ring", ring), ("flash", flash), ("streak", streak),
                     ("wisp", wisp), ("clock", clock), ("shard", shard), ("mote", mote)):
        _put(img, *SPRITES[name], fn)
    return img


def dial_texture(size: int = 256) -> Image.Image:
    """A clock dial ring (white + alpha): outer rim, sixty ticks, twelve bold marks, inner ring."""
    img = Image.new("RGBA", (size, size), (255, 255, 255, 0))
    px = img.load()
    c = size / 2
    for y in range(size):
        for x in range(size):
            dx, dy = (x + 0.5 - c) / c, (y + 0.5 - c) / c
            r = math.hypot(dx, dy)
            if r > 1:
                continue
            ang = math.degrees(math.atan2(dx, -dy)) % 360
            a = 0.0
            a = max(a, 1 - abs(r - 0.955) * 28)                     # rim
            a = max(a, (1 - abs(r - 0.90) * 60) * 0.7)              # hairline
            a = max(a, (1 - abs(r - 0.60) * 45) * 0.55)             # inner ring
            d6 = min(ang % 6, 6 - ang % 6)
            d30 = min(ang % 30, 30 - ang % 30)
            if 0.80 < r < 0.90 and d6 * r * c * math.pi / 180 < 1.3:
                a = max(a, 0.8)
            if 0.70 < r < 0.90 and d30 * r * c * math.pi / 180 < 3.0:
                a = max(a, 1.0)
            if r < 0.9:
                a = max(a, 0.07 + 0.05 * (1 - r))                   # faint filled face
            px[x, y] = (255, 255, 255, int(max(0.0, min(1.0, a)) * 255))
    return img


# --------------------------------------------------------------------------- component helpers

def _uv(sprite: str) -> dict:
    cx, cy = SPRITES[sprite]
    return {"texture_width": SHEET, "texture_height": SHEET, "uv": [cx * CELL, cy * CELL], "uv_size": [CELL, CELL]}


def _billboard(size, sprite: str = "glow", facing: str = "lookat_xyz", uv: dict = None) -> dict:
    if not isinstance(size, (list, tuple)):
        size = [size, size]
    return {"size": list(size), "facing_camera_mode": facing, "uv": uv or _uv(sprite)}


def _tint(stops: Dict[float, List[float]], interpolant: str = AGE) -> dict:
    return {"color": {"interpolant": interpolant, "gradient": {f"{k:.2f}": v for k, v in stops.items()}}}


def _effect(ident: str, comps: dict, texture: str = SPRITE_TEX, material: str = "particles_blend") -> dict:
    return {"format_version": "1.10.0",
            "particle_effect": {"description": {"identifier": ident,
                                                "basic_render_parameters": {"material": material, "texture": texture}},
                                "components": comps}}


def _burst(n, radius=0.1, direction="outwards", offset=(0, 0, 0), surface=False) -> dict:
    return {"minecraft:emitter_rate_instant": {"num_particles": n},
            "minecraft:emitter_lifetime_once": {"active_time": 0.1},
            "minecraft:emitter_shape_sphere": {"offset": list(offset), "radius": radius, "surface_only": surface,
                                               "direction": direction}}


def _single(offset=(0, 0, 0)) -> dict:
    return {"minecraft:emitter_rate_instant": {"num_particles": 1},
            "minecraft:emitter_lifetime_once": {"active_time": 0.1},
            "minecraft:emitter_shape_point": {"offset": list(offset)}}


VIOLET = [0.62, 0.30, 1.0]
VIOLET_D = [0.36, 0.12, 0.82]
LILAC = [0.86, 0.66, 1.0]
CYAN = [0.44, 0.95, 1.0]
WHITE = [1.0, 1.0, 1.0]


def _c(rgb, a):
    return [rgb[0], rgb[1], rgb[2], a]


# --------------------------------------------------------------------------- the effects

def effects() -> Dict[str, dict]:
    fx: Dict[str, dict] = {}

    # --- the purple aura that wraps the guardian (bound to the entity by its animation controller)
    fx["astral:aura"] = _effect("astral:aura", {
        "minecraft:emitter_rate_steady": {"spawn_rate": 18, "max_particles": 40},
        "minecraft:emitter_lifetime_looping": {"active_time": 1},
        "minecraft:emitter_shape_box": {"offset": [0, 0, 0], "half_dimensions": [0.55, 1.15, 0.4],
                                        "direction": ["Math.random(-0.3, 0.3)", 1, "Math.random(-0.3, 0.3)"]},
        "minecraft:particle_initial_speed": "Math.random(0.3, 0.9)",
        "minecraft:particle_lifetime_expression": {"max_lifetime": "Math.random(0.5, 0.95)"},
        "minecraft:particle_motion_dynamic": {"linear_acceleration": [0, 0.9, 0], "linear_drag_coefficient": 0.6},
        "minecraft:particle_appearance_billboard": _billboard(
            [f"(0.11 + v.particle_random_1 * 0.10) * (1 - {AGE} * 0.8)",
             f"(0.16 + v.particle_random_1 * 0.14) * (1 - {AGE} * 0.6)"], "wisp", "rotate_xyz"),
        "minecraft:particle_appearance_tinting": _tint({0.0: _c(LILAC, 0.0), 0.15: _c(LILAC, 0.85),
                                                        0.6: _c(VIOLET, 0.6), 1.0: _c(VIOLET_D, 0.0)}),
    })
    fx["astral:aura_motes"] = _effect("astral:aura_motes", {
        "minecraft:emitter_rate_steady": {"spawn_rate": 5, "max_particles": 12},
        "minecraft:emitter_lifetime_looping": {"active_time": 1},
        "minecraft:emitter_shape_disc": {"offset": [0, 0.1, 0], "radius": 0.7, "plane_normal": [0, 1, 0],
                                         "direction": [0, 1, 0]},
        "minecraft:particle_initial_speed": "Math.random(0.8, 1.5)",
        "minecraft:particle_initial_spin": {"rotation": "Math.random(0, 360)", "rotation_rate": 120},
        "minecraft:particle_lifetime_expression": {"max_lifetime": "Math.random(0.9, 1.4)"},
        "minecraft:particle_motion_dynamic": {"linear_drag_coefficient": 0.4},
        "minecraft:particle_appearance_billboard": _billboard(
            f"(0.05 + v.particle_random_1 * 0.05) * (0.6 + 0.4 * Math.sin({AGE} * 720))", "spark"),
        "minecraft:particle_appearance_tinting": _tint({0.0: _c(WHITE, 0.0), 0.2: _c(CYAN, 0.95),
                                                        0.7: _c(LILAC, 0.8), 1.0: _c(VIOLET, 0.0)}),
    })
    fx["astral:aura_stopped"] = _effect("astral:aura_stopped", {
        "minecraft:emitter_rate_steady": {"spawn_rate": 26, "max_particles": 60},
        "minecraft:emitter_lifetime_looping": {"active_time": 1},
        "minecraft:emitter_shape_box": {"offset": [0, 0, 0], "half_dimensions": [0.7, 1.25, 0.5],
                                        "direction": ["Math.random(-0.2, 0.2)", 1, "Math.random(-0.2, 0.2)"]},
        "minecraft:particle_initial_speed": "Math.random(0.15, 0.5)",
        "minecraft:particle_lifetime_expression": {"max_lifetime": "Math.random(0.7, 1.2)"},
        "minecraft:particle_motion_dynamic": {"linear_acceleration": [0, 0.3, 0], "linear_drag_coefficient": 0.3},
        "minecraft:particle_appearance_billboard": _billboard(
            [f"(0.13 + v.particle_random_1 * 0.12) * (1 - {AGE} * 0.7)",
             f"(0.2 + v.particle_random_1 * 0.16) * (1 - {AGE} * 0.5)"], "wisp", "rotate_xyz"),
        "minecraft:particle_appearance_tinting": _tint({0.0: _c(WHITE, 0.0), 0.15: _c(CYAN, 0.9),
                                                        0.55: _c(LILAC, 0.7), 1.0: _c(VIOLET, 0.0)}),
    })
    fx["astral:owner_aura"] = _effect("astral:owner_aura", {
        "minecraft:emitter_rate_instant": {"num_particles": 2},
        "minecraft:emitter_lifetime_once": {"active_time": 0.1},
        "minecraft:emitter_shape_disc": {"offset": [0, 0.05, 0], "radius": 0.45, "plane_normal": [0, 1, 0],
                                         "direction": [0, 1, 0]},
        "minecraft:particle_initial_speed": "Math.random(0.5, 0.9)",
        "minecraft:particle_lifetime_expression": {"max_lifetime": "Math.random(0.7, 1.0)"},
        "minecraft:particle_motion_dynamic": {"linear_drag_coefficient": 0.5},
        "minecraft:particle_appearance_billboard": _billboard(f"(0.05 + v.particle_random_1 * 0.04) * (1 - {AGE} * 0.6)", "glow"),
        "minecraft:particle_appearance_tinting": _tint({0.0: _c(LILAC, 0.0), 0.2: _c(VIOLET, 0.75), 1.0: _c(VIOLET_D, 0.0)}),
    })

    # --- summon / desummon
    comps = _burst(36, 0.3, "outwards", (0, 1.2, 0))
    comps.update({
        "minecraft:particle_initial_speed": "Math.random(3, 7)",
        "minecraft:particle_initial_spin": {"rotation": "Math.random(0, 360)", "rotation_rate": 200},
        "minecraft:particle_lifetime_expression": {"max_lifetime": "Math.random(0.35, 0.65)"},
        "minecraft:particle_motion_dynamic": {"linear_acceleration": [0, 1.5, 0], "linear_drag_coefficient": 5},
        "minecraft:particle_appearance_billboard": _billboard(f"(0.09 + v.particle_random_1 * 0.08) * (1 - {AGE})", "spark"),
        "minecraft:particle_appearance_tinting": _tint({0.0: _c(WHITE, 1.0), 0.3: _c(LILAC, 1.0), 1.0: _c(VIOLET, 0.0)}),
    })
    fx["astral:summon_burst"] = _effect("astral:summon_burst", comps)

    def ring_fx(ident, start, grow, life, col0, col1):
        comps = _single()
        comps.update({
            "minecraft:particle_lifetime_expression": {"max_lifetime": life},
            "minecraft:particle_appearance_billboard": _billboard(f"{start} + (1 - Math.pow(1 - {AGE}, 3)) * {grow}", "ring"),
            "minecraft:particle_appearance_tinting": _tint({0.0: _c(col0, 0.95), 0.5: _c(col1, 0.7), 1.0: _c(col1, 0.0)}),
        })
        return _effect(ident, comps)

    fx["astral:summon_ring"] = ring_fx("astral:summon_ring", 0.3, 3.2, 0.45, LILAC, VIOLET)
    fx["astral:guard_spark"] = ring_fx("astral:guard_spark", 0.5, 2.0, 0.3, WHITE, CYAN)
    fx["astral:shock_ring"] = ring_fx("astral:shock_ring", 0.4, 4.6, 0.36, WHITE, VIOLET)

    comps = _burst(28, 1.5, "inwards", (0, 0, 0), surface=True)
    comps.update({
        "minecraft:particle_initial_speed": 4.2,
        "minecraft:particle_lifetime_expression": {"max_lifetime": 0.3},
        "minecraft:particle_appearance_billboard": _billboard(f"0.11 * (1 - {AGE} * 0.7)", "glow"),
        "minecraft:particle_appearance_tinting": _tint({0.0: _c(VIOLET, 0.0), 0.3: _c(LILAC, 0.9), 1.0: _c(WHITE, 0.0)}),
    })
    fx["astral:desummon_burst"] = _effect("astral:desummon_burst", comps)

    # --- punches
    comps = _burst(5, 0.05)
    comps.update({
        "minecraft:particle_initial_speed": "Math.random(1, 2.5)",
        "minecraft:particle_lifetime_expression": {"max_lifetime": "Math.random(0.12, 0.22)"},
        "minecraft:particle_appearance_billboard": _billboard(f"0.16 * (1 - {AGE})", "spark"),
        "minecraft:particle_appearance_tinting": _tint({0.0: _c(WHITE, 1.0), 0.5: _c(CYAN, 0.9), 1.0: _c(VIOLET, 0.0)}),
    })
    fx["astral:fist_streak"] = _effect("astral:fist_streak", comps)

    def sparks(ident, n, v0, v1, size, life0, life1, col_mid):
        comps = _burst(n, 0.08)
        comps.update({
            "minecraft:particle_initial_speed": f"Math.random({v0}, {v1})",
            "minecraft:particle_initial_spin": {"rotation": "Math.random(0, 360)", "rotation_rate": 300},
            "minecraft:particle_lifetime_expression": {"max_lifetime": f"Math.random({life0}, {life1})"},
            "minecraft:particle_motion_dynamic": {"linear_acceleration": [0, -4, 0], "linear_drag_coefficient": 6},
            "minecraft:particle_appearance_billboard": _billboard(
                f"({size} + v.particle_random_1 * {size * 0.6:.3f}) * (1 - {AGE} * 0.8)", "spark"),
            "minecraft:particle_appearance_tinting": _tint({0.0: _c(WHITE, 1.0), 0.35: _c(col_mid, 1.0), 1.0: _c(VIOLET, 0.0)}),
        })
        return _effect(ident, comps)

    fx["astral:hit_spark"] = sparks("astral:hit_spark", 10, 4, 8, 0.09, 0.18, 0.32, CYAN)
    fx["astral:impact_sparks"] = sparks("astral:impact_sparks", 26, 7, 13, 0.13, 0.3, 0.5, LILAC)

    def flash_fx(ident, s0, s1, life, col0, col1, hold=False):
        comps = _single()
        size = f"{s0} + {AGE} * {s1 - s0}"
        comps.update({
            "minecraft:particle_initial_spin": {"rotation": "Math.random(0, 360)", "rotation_rate": 0 if hold else 90},
            "minecraft:particle_lifetime_expression": {"max_lifetime": life},
            "minecraft:particle_appearance_billboard": _billboard(size, "flash"),
            "minecraft:particle_appearance_tinting": _tint({0.0: _c(col0, 1.0), 0.6: _c(col1, 0.85 if hold else 0.6),
                                                            1.0: _c(col1, 0.0)}),
        })
        return _effect(ident, comps)

    fx["astral:hit_flash"] = flash_fx("astral:hit_flash", 0.35, 1.0, 0.12, WHITE, CYAN)
    fx["astral:lance_flash"] = flash_fx("astral:lance_flash", 0.5, 1.6, 0.15, WHITE, CYAN)
    fx["astral:counter_flash"] = flash_fx("astral:counter_flash", 1.0, 3.4, 0.22, WHITE, CYAN)
    fx["astral:frozen_hit"] = flash_fx("astral:frozen_hit", 0.32, 0.4, 0.6, WHITE, LILAC, hold=True)

    fx["astral:heavy_trail"] = _effect("astral:heavy_trail", {
        "minecraft:emitter_rate_steady": {"spawn_rate": 90, "max_particles": 24},
        "minecraft:emitter_lifetime_once": {"active_time": 0.16},
        "minecraft:emitter_shape_point": {},
        "minecraft:particle_initial_speed": 0.2,
        "minecraft:particle_lifetime_expression": {"max_lifetime": 0.26},
        "minecraft:particle_appearance_billboard": _billboard(f"0.3 * (1 - {AGE})", "glow"),
        "minecraft:particle_appearance_tinting": _tint({0.0: _c(WHITE, 1.0), 0.4: _c(CYAN, 0.8), 1.0: _c(VIOLET, 0.0)}),
    })
    fx["astral:charge"] = _effect("astral:charge", {
        "minecraft:emitter_rate_steady": {"spawn_rate": 55, "max_particles": 30},
        "minecraft:emitter_lifetime_once": {"active_time": 0.4},
        "minecraft:emitter_shape_sphere": {"radius": 1.3, "surface_only": True, "direction": "inwards"},
        "minecraft:particle_initial_speed": 3.3,
        "minecraft:particle_lifetime_expression": {"max_lifetime": 0.38},
        "minecraft:particle_appearance_billboard": _billboard(f"0.10 - {AGE} * 0.06", "glow"),
        "minecraft:particle_appearance_tinting": _tint({0.0: _c(VIOLET, 0.0), 0.3: _c(CYAN, 0.9), 1.0: _c(WHITE, 1.0)}),
    })

    # --- Long Hand: points of light laid along the line by the script
    comps = _single()
    comps.update({
        "minecraft:particle_lifetime_expression": {"max_lifetime": "0.25 + v.emitter_random_1 * 0.2"},
        "minecraft:particle_appearance_billboard": _billboard(f"0.3 * (1 - {AGE})", "glow"),
        "minecraft:particle_appearance_tinting": _tint({0.0: _c(WHITE, 1.0), 0.4: _c(CYAN, 0.9), 1.0: _c(VIOLET, 0.0)}),
    })
    fx["astral:lance_point"] = _effect("astral:lance_point", comps)

    # --- ZERO HOUR. variable.radius / variable.life are supplied by the script (defaults below as a net).
    init = {"minecraft:emitter_initialization": {
        "creation_expression": "variable.radius = variable.radius ?? 16.0; variable.life = variable.life ?? 5.0;"}}
    dial_uv = {"texture_width": 256, "texture_height": 256, "uv": [0, 0], "uv_size": [256, 256]}

    comps = dict(init)
    comps.update(_single((0, 0.1, 0)))
    comps.update({
        "minecraft:particle_lifetime_expression": {"max_lifetime": 0.7},
        "minecraft:particle_appearance_billboard": _billboard(
            f"v.radius * (1 - Math.pow(1 - {AGE}, 3))", facing="emitter_transform_xz", uv=dial_uv),
        "minecraft:particle_appearance_tinting": _tint({0.0: _c(WHITE, 1.0), 0.5: _c(LILAC, 0.9), 1.0: _c(VIOLET, 0.0)}),
    })
    fx["astral:timestop_wave"] = _effect("astral:timestop_wave", comps, texture=DIAL_TEX)

    comps = dict(init)
    comps.update(_single((0, 0.1, 0)))
    comps.update({
        "minecraft:particle_lifetime_expression": {"max_lifetime": 0.45},
        "minecraft:particle_appearance_billboard": _billboard(
            f"v.radius * Math.pow(1 - {AGE}, 2)", facing="emitter_transform_xz", uv=dial_uv),
        "minecraft:particle_appearance_tinting": _tint({0.0: _c(VIOLET, 0.0), 0.3: _c(LILAC, 0.9), 1.0: _c(WHITE, 1.0)}),
    })
    fx["astral:timestop_resume"] = _effect("astral:timestop_resume", comps, texture=DIAL_TEX)

    comps = dict(init)
    comps.update({
        "minecraft:emitter_rate_instant": {"num_particles": 70},
        "minecraft:emitter_lifetime_once": {"active_time": 0.1},
        "minecraft:emitter_shape_sphere": {"offset": [0, 1.0, 0], "radius": "v.radius * 0.85", "surface_only": False,
                                           "direction": "outwards"},
        "minecraft:particle_initial_speed": 0,
        "minecraft:particle_lifetime_expression": {"max_lifetime": "v.life"},
        "minecraft:particle_appearance_billboard": _billboard(
            f"(0.05 + v.particle_random_1 * 0.05) * (0.8 + 0.2 * Math.sin(v.particle_age * 300 + v.particle_random_2 * 360))",
            "mote"),
        "minecraft:particle_appearance_tinting": _tint({0.0: _c(WHITE, 0.0), 0.06: _c(CYAN, 0.9), 0.9: _c(LILAC, 0.8),
                                                        1.0: _c(VIOLET, 0.0)}),
    })
    fx["astral:timestop_motes"] = _effect("astral:timestop_motes", comps)

    comps = _single()
    comps.update({
        "minecraft:particle_lifetime_expression": {"max_lifetime": 1.05},
        "minecraft:particle_appearance_billboard": _billboard(0.2, "clock"),
        "minecraft:particle_appearance_tinting": _tint({0.0: _c(WHITE, 0.0), 0.1: _c(CYAN, 0.95), 0.85: _c(LILAC, 0.85),
                                                        1.0: _c(LILAC, 0.0)}),
    })
    fx["astral:frozen_mark"] = _effect("astral:frozen_mark", comps)
    return fx


def fog() -> dict:
    """Pushed onto every player inside stopped time: the far world sinks into a violet dusk."""
    layer = {"fog_start": 5.0, "fog_end": 46.0, "fog_color": "#241640", "render_distance_type": "fixed"}
    return {"format_version": "1.16.100",
            "minecraft:fog_settings": {"description": {"identifier": "astral:timestop_fog"},
                                       "distance": {"air": dict(layer), "weather": dict(layer),
                                                    "water": {"fog_start": 0.0, "fog_end": 18.0,
                                                              "fog_color": "#1a1238", "render_distance_type": "fixed"}}}}


GOLD_PALETTE = {"VIOLET": [1.0, 0.78, 0.2], "VIOLET_D": [0.85, 0.45, 0.05], "LILAC": [1.0, 0.93, 0.6],
                "CYAN": [1.0, 0.9, 0.45]}


def recoloured(prefix: str, palette: Dict[str, List[float]]) -> Dict[str, dict]:
    """The whole effect set again in another colour scheme, as astral:<prefix>_<name>."""
    saved = {k: globals()[k] for k in palette}
    globals().update(palette)
    try:
        base = effects()
    finally:
        globals().update(saved)
    out: Dict[str, dict] = {}
    for ident, data in base.items():
        new_id = f"astral:{prefix}_{ident.split(':')[1]}"
        data["particle_effect"]["description"]["identifier"] = new_id
        out[new_id] = data
    return out


# The Dawn Mender's light: rose-gold. The aura runs pale pink-gold -> rose-gold -> deep rose, with gold motes.
ROSE_PALETTE = {"VIOLET": [1.0, 0.66, 0.56], "VIOLET_D": [0.90, 0.42, 0.46], "LILAC": [1.0, 0.86, 0.74],
                "CYAN": [1.0, 0.82, 0.42]}
SEAM_GOLD = [1.0, 0.81, 0.27]
SEAM_CORE = [1.0, 0.96, 0.74]
ROSE_GOLD = ROSE_PALETTE["VIOLET"]
DUST = [0.93, 0.89, 0.80]


def chip_texture() -> Image.Image:
    """Two debris chips side by side (in colour, hard-edged): broken stone with a glint of the gold seam."""
    import random
    rng = random.Random(4)
    img = Image.new("RGBA", (CHIP * 2, CHIP), (0, 0, 0, 0))
    px = img.load()
    stone, gold, core = (182, 173, 156), (255, 207, 69), (255, 244, 189)
    shapes = (lambda x, y: 3 <= x <= 12 and 3 <= y <= 12 and not (x + y < 8) and not (x - y > 7),
              lambda x, y: 2 <= x <= 13 and 4 <= y <= 11 and not (x + (15 - y) < 8) and not (x + y > 22))
    seams = (lambda x, y: abs((x - 4) - (y - 3) * 0.9) < 0.8, lambda x, y: abs((y - 5) - (x - 3) * 0.35) < 0.7)
    for i, (inside, seam) in enumerate(zip(shapes, seams)):
        for y in range(CHIP):
            for x in range(CHIP):
                if not inside(x, y):
                    continue
                edge = not all(inside(x + dx, y + dy) for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)))
                f = 0.86 + rng.random() * 0.22 - (y - 8) * 0.012
                col = tuple(int(min(255, c * f)) for c in stone)
                if edge:
                    col = tuple(int(c * 0.66) for c in col)
                if seam(x, y):
                    col = core if rng.random() < 0.35 else gold
                px[i * CHIP + x, y] = (*col, 255)
    return img


def mender_effects() -> Dict[str, dict]:
    """Effects only the Dawn Mender uses (on top of its recoloured copy of the common set)."""
    fx: Dict[str, dict] = {}

    # --- a flying piece of debris. The script aims every one of them:
    #     variable.dx / dy / dz (unit direction, plain floats), variable.speed (blocks / s), variable.life (seconds).
    fx["astral:mnd_fragment"] = _effect("astral:mnd_fragment", {
        "minecraft:emitter_initialization": {
            "creation_expression": "variable.speed = variable.speed ?? 6.0; variable.life = variable.life ?? 1.0;"
                                   "variable.dx = variable.dx ?? 0.0; variable.dy = variable.dy ?? 1.0;"
                                   "variable.dz = variable.dz ?? 0.0;"},
        "minecraft:emitter_rate_instant": {"num_particles": 1},
        "minecraft:emitter_lifetime_once": {"active_time": 0.1},
        "minecraft:emitter_shape_point": {"offset": [0, 0, 0], "direction": ["v.dx", "v.dy", "v.dz"]},
        "minecraft:particle_initial_speed": "v.speed",
        "minecraft:particle_initial_spin": {"rotation": "Math.random(0, 360)", "rotation_rate": "Math.random(-240, 240)"},
        "minecraft:particle_lifetime_expression": {"max_lifetime": "v.life"},
        "minecraft:particle_motion_dynamic": {"linear_acceleration": [0, 0, 0], "linear_drag_coefficient": 0},
        "minecraft:particle_appearance_billboard": {
            "size": [f"(0.085 + v.particle_random_1 * 0.05) * (1 - Math.pow({AGE}, 8))",
                     f"(0.085 + v.particle_random_1 * 0.05) * (1 - Math.pow({AGE}, 8))"],
            "facing_camera_mode": "lookat_xyz",
            "uv": {"texture_width": CHIP * 2, "texture_height": CHIP,
                   "uv": [f"Math.floor(v.particle_random_2 * 1.999) * {CHIP}", 0], "uv_size": [CHIP, CHIP]}},
        "minecraft:particle_appearance_tinting": {"color": [1, 1, 1, 1]},
    }, texture=MENDER_TEX, material="particles_alpha")

    # --- Mending Touch: soft motes rising around whoever was healed (spawn at the middle of the body)
    fx["astral:mnd_mend"] = _effect("astral:mnd_mend", {
        "minecraft:emitter_rate_steady": {"spawn_rate": 34, "max_particles": 24},
        "minecraft:emitter_lifetime_once": {"active_time": 0.5},
        "minecraft:emitter_shape_box": {"offset": [0, -0.1, 0], "half_dimensions": [0.45, 0.65, 0.45],
                                        "direction": ["Math.random(-0.15, 0.15)", 1, "Math.random(-0.15, 0.15)"]},
        "minecraft:particle_initial_speed": "Math.random(0.5, 1.1)",
        "minecraft:particle_lifetime_expression": {"max_lifetime": "Math.random(0.45, 0.7)"},
        "minecraft:particle_motion_dynamic": {"linear_acceleration": [0, 0.5, 0], "linear_drag_coefficient": 0.9},
        "minecraft:particle_appearance_billboard": _billboard(
            f"(0.06 + v.particle_random_1 * 0.07) * (0.75 + 0.25 * Math.sin(v.particle_age * 540 + v.particle_random_2 * 360))"
            f" * (1 - {AGE} * 0.5)", "mote"),
        "minecraft:particle_appearance_tinting": _tint({0.0: _c(WHITE, 0.0), 0.15: _c(SEAM_CORE, 0.95),
                                                        0.55: _c(ROSE_GOLD, 0.85), 1.0: _c(ROSE_PALETTE["VIOLET_D"], 0.0)}),
    })

    # --- a block snapping back into place: its seams flash gold, one block across
    comps = {
        "minecraft:emitter_rate_instant": {"num_particles": 9},
        "minecraft:emitter_lifetime_once": {"active_time": 0.1},
        "minecraft:emitter_shape_box": {"offset": [0, 0, 0], "half_dimensions": [0.5, 0.5, 0.5], "surface_only": True,
                                        "direction": "outwards"},
        "minecraft:particle_initial_speed": "Math.random(0.2, 0.9)",
        "minecraft:particle_initial_spin": {"rotation": "Math.random(0, 360)", "rotation_rate": 160},
        "minecraft:particle_lifetime_expression": {"max_lifetime": "Math.random(0.16, 0.32)"},
        "minecraft:particle_motion_dynamic": {"linear_drag_coefficient": 3},
        "minecraft:particle_appearance_billboard": _billboard(
            f"(0.16 + v.particle_random_1 * 0.16) * (1 - {AGE} * {AGE})", "spark"),
        "minecraft:particle_appearance_tinting": _tint({0.0: _c(WHITE, 1.0), 0.3: _c(SEAM_CORE, 1.0),
                                                        0.7: _c(SEAM_GOLD, 0.9), 1.0: _c(SEAM_GOLD, 0.0)}),
    }
    fx["astral:mnd_seam"] = _effect("astral:mnd_seam", comps)

    # --- the cage letting go: a small puff of pale dust
    comps = _burst(7, 0.3)
    comps.update({
        "minecraft:particle_initial_speed": "Math.random(0.4, 1.3)",
        "minecraft:particle_lifetime_expression": {"max_lifetime": "Math.random(0.45, 0.85)"},
        "minecraft:particle_motion_dynamic": {"linear_acceleration": [0, 0.4, 0], "linear_drag_coefficient": 2.5},
        "minecraft:particle_appearance_billboard": _billboard(
            f"(0.22 + v.particle_random_1 * 0.2) * (0.5 + {AGE} * 0.9)", "glow"),
        "minecraft:particle_appearance_tinting": _tint({0.0: _c(DUST, 0.0), 0.15: _c(DUST, 0.6),
                                                        1.0: [0.78, 0.73, 0.66, 0.0]}),
    })
    fx["astral:mnd_dust"] = _effect("astral:mnd_dust", comps)
    return fx


# The Dusk Lamplighter's light: ember by day's end. The aura runs pale amber -> ember orange -> dusk violet.
EMBER_PALETTE = {"VIOLET": [1.0, 0.48, 0.12], "VIOLET_D": [0.50, 0.22, 0.62], "LILAC": [1.0, 0.84, 0.56],
                 "CYAN": [1.0, 0.72, 0.24]}
EMBER = EMBER_PALETTE["VIOLET"]
AMBER = EMBER_PALETTE["CYAN"]
PALE_AMBER = [1.0, 0.93, 0.72]
SOOT = [0.17, 0.15, 0.17]


def _sprite_px(sprite: str):
    cx, cy = SPRITES[sprite]
    return cx * CELL, cy * CELL


def lamplighter_effects() -> Dict[str, dict]:
    """Effects only the Dusk Lamplighter uses (on top of its recoloured copy of the common set).
    Script variables are plain floats: variable.radius (blocks) and, for the rewind, variable.life (seconds)."""
    fx: Dict[str, dict] = {}
    sheet = {"texture_width": SHEET, "texture_height": SHEET}

    # --- a charge going off: a white-amber flash, a ball of fire swelling to variable.radius, sparks thrown clear.
    #     Roughly a quarter of the particles are sparks, a tenth are the star-shaped flash, the rest fire.
    spark, flash = "v.particle_random_2 > 0.74", "v.particle_random_2 < 0.1"
    fx["astral:lmp_blast"] = _effect("astral:lmp_blast", {
        "minecraft:emitter_initialization": {"creation_expression": "variable.radius = variable.radius ?? 3.0;"},
        "minecraft:emitter_rate_instant": {"num_particles": 46},
        "minecraft:emitter_lifetime_once": {"active_time": 0.1},
        "minecraft:emitter_shape_sphere": {"offset": [0, 0, 0], "radius": "v.radius * 0.12", "surface_only": False,
                                           "direction": "outwards"},
        # with this drag a particle comes to rest v0 / 5.5 from the centre: the ball fills out to about the radius
        "minecraft:particle_initial_speed": "v.radius * Math.random(1.2, 6.0)",
        "minecraft:particle_initial_spin": {"rotation": "Math.random(0, 360)", "rotation_rate": "Math.random(-120, 120)"},
        "minecraft:particle_lifetime_expression": {"max_lifetime": "Math.random(0.42, 0.62)"},
        "minecraft:particle_motion_dynamic": {"linear_acceleration": [0, 1.0, 0], "linear_drag_coefficient": 5.5},
        "minecraft:particle_appearance_billboard": {
            "size": [f"{spark} ? (0.07 + v.particle_random_1 * 0.07) * (1 - {AGE} * 0.7) : "
                     f"v.radius * (0.14 + v.particle_random_1 * 0.16) * (0.55 + 0.75 * Math.sqrt({AGE}))"] * 2,
            "facing_camera_mode": "lookat_xyz",
            "uv": {**sheet, "uv": [f"{spark} ? {_sprite_px('spark')[0]} : ({flash} ? {_sprite_px('flash')[0]} : {_sprite_px('glow')[0]})", 0],
                   "uv_size": [CELL, CELL]}},
        "minecraft:particle_appearance_tinting": _tint({0.0: _c(WHITE, 1.0), 0.18: _c(PALE_AMBER, 1.0), 0.45: _c(AMBER, 0.85),
                                                        0.75: _c(EMBER, 0.5), 1.0: [0.45, 0.1, 0.05, 0.0]}),
    }, material="particles_add")

    # --- what a blast leaves behind: a few dark puffs, rising
    fx["astral:lmp_smoke"] = _effect("astral:lmp_smoke", {
        "minecraft:emitter_rate_instant": {"num_particles": 7},
        "minecraft:emitter_lifetime_once": {"active_time": 0.1},
        "minecraft:emitter_shape_sphere": {"offset": [0, 0.3, 0], "radius": 0.5, "surface_only": False,
                                           "direction": ["Math.random(-0.35, 0.35)", 1, "Math.random(-0.35, 0.35)"]},
        "minecraft:particle_initial_speed": "Math.random(0.5, 1.3)",
        "minecraft:particle_initial_spin": {"rotation": "Math.random(0, 360)", "rotation_rate": "Math.random(-40, 40)"},
        "minecraft:particle_lifetime_expression": {"max_lifetime": "Math.random(0.9, 1.25)"},
        "minecraft:particle_motion_dynamic": {"linear_acceleration": [0, 0.5, 0], "linear_drag_coefficient": 1.2},
        "minecraft:particle_appearance_billboard": _billboard(
            f"(0.32 + v.particle_random_1 * 0.34) * (0.5 + {AGE} * 0.9)", "glow"),
        "minecraft:particle_appearance_tinting": _tint({0.0: _c(SOOT, 0.0), 0.15: _c(SOOT, 0.55), 0.6: [0.24, 0.22, 0.25, 0.35],
                                                        1.0: [0.32, 0.3, 0.33, 0.0]}),
    })

    # --- an armed charge: one or two small ember glints. Spawned twice a second, so it stays small.
    comps = _burst(2, 0.18)
    comps.update({
        "minecraft:particle_initial_speed": "Math.random(0.1, 0.35)",
        "minecraft:particle_lifetime_expression": {"max_lifetime": "Math.random(0.35, 0.5)"},
        "minecraft:particle_motion_dynamic": {"linear_acceleration": [0, 0.6, 0], "linear_drag_coefficient": 1},
        "minecraft:particle_appearance_billboard": _billboard(
            f"(0.035 + v.particle_random_1 * 0.03) * (0.6 + 0.4 * Math.sin(v.particle_age * 900 + v.particle_random_2 * 360))", "spark"),
        "minecraft:particle_appearance_tinting": _tint({0.0: _c(PALE_AMBER, 0.0), 0.2: _c(AMBER, 0.9), 0.7: _c(EMBER, 0.7),
                                                        1.0: _c(EMBER, 0.0)}),
    })
    fx["astral:lmp_mark"] = _effect("astral:lmp_mark", comps)

    # --- where a haze bubble is: a shimmer of warm air you could talk yourself out of having seen
    fx["astral:lmp_haze"] = _effect("astral:lmp_haze", {
        "minecraft:emitter_rate_instant": {"num_particles": 2},
        "minecraft:emitter_lifetime_once": {"active_time": 0.1},
        "minecraft:emitter_shape_sphere": {"offset": [0, 0.3, 0], "radius": 0.22, "surface_only": False, "direction": [0, 1, 0]},
        "minecraft:particle_initial_speed": "Math.random(0.15, 0.35)",
        "minecraft:particle_lifetime_expression": {"max_lifetime": "Math.random(0.5, 0.65)"},
        "minecraft:particle_motion_dynamic": {"linear_drag_coefficient": 0.5},
        "minecraft:particle_appearance_billboard": _billboard(
            [f"(0.2 + v.particle_random_1 * 0.14) * (0.7 + {AGE} * 0.5)", f"(0.28 + v.particle_random_1 * 0.18) * (0.7 + {AGE} * 0.5)"],
            "wisp", "rotate_xyz"),
        "minecraft:particle_appearance_tinting": _tint({0.0: [1.0, 0.96, 0.9, 0.0], 0.3: [1.0, 0.96, 0.9, 0.10], 1.0: [1.0, 0.92, 0.82, 0.0]}),
    })

    # --- behind a cinder moth: two or three embers, falling
    fx["astral:lmp_moth_trail"] = _effect("astral:lmp_moth_trail", {
        "minecraft:emitter_rate_instant": {"num_particles": 3},
        "minecraft:emitter_lifetime_once": {"active_time": 0.1},
        "minecraft:emitter_shape_sphere": {"offset": [0, 0.15, 0], "radius": 0.1, "surface_only": False,
                                           "direction": ["Math.random(-0.4, 0.4)", -1, "Math.random(-0.4, 0.4)"]},
        "minecraft:particle_initial_speed": "Math.random(0.2, 0.6)",
        "minecraft:particle_lifetime_expression": {"max_lifetime": "Math.random(0.35, 0.5)"},
        "minecraft:particle_motion_dynamic": {"linear_acceleration": [0, -3.5, 0], "linear_drag_coefficient": 1},
        "minecraft:particle_appearance_billboard": _billboard(
            f"(0.03 + v.particle_random_1 * 0.03) * (1 - {AGE} * 0.7)", "glow"),
        "minecraft:particle_appearance_tinting": _tint({0.0: _c(PALE_AMBER, 1.0), 0.3: _c(AMBER, 0.95), 0.8: _c(EMBER, 0.6),
                                                        1.0: [0.5, 0.12, 0.05, 0.0]}),
    })

    # --- LAST LIGHT, the rewind: a ring of pale motes at variable.radius that winds itself back in to the centre
    #     over variable.life seconds, turning against the clock. One in eight is a little clock face and a third
    #     are tick-mark dashes; every sprite also spins backwards, so the hands on the faces run the wrong way.
    clock, dash = "v.particle_random_2 < 0.12", "v.particle_random_2 < 0.42"
    r = f"v.radius * (1 - Math.pow({AGE}, 2)) * (0.86 + v.particle_random_3 * 0.14)"
    ang = f"(v.particle_random_1 * 360 - {AGE} * 420)"
    fx["astral:lmp_rewind"] = _effect("astral:lmp_rewind", {
        "minecraft:emitter_initialization": {
            "creation_expression": "variable.radius = variable.radius ?? 6.0; variable.life = variable.life ?? 0.8;"},
        "minecraft:emitter_rate_instant": {"num_particles": 40},
        "minecraft:emitter_lifetime_once": {"active_time": 0.1},
        "minecraft:emitter_shape_point": {"offset": [0, 0, 0]},
        "minecraft:particle_lifetime_expression": {"max_lifetime": "v.life"},
        "minecraft:particle_motion_parametric": {
            "relative_position": [f"Math.cos({ang}) * {r}", f"(v.particle_random_4 - 0.5) * 1.6 * (1 - {AGE})", f"Math.sin({ang}) * {r}"],
            "rotation": "v.particle_random_1 * 360 - v.particle_age * 720"},
        "minecraft:particle_appearance_billboard": {
            "size": [f"({clock} ? 0.2 : ({dash} ? 0.15 : 0.06 + v.particle_random_3 * 0.05)) * Math.min(1, {AGE} * 8) * (1 - Math.pow({AGE}, 6))"] * 2,
            "facing_camera_mode": "lookat_xyz",
            "uv": {**sheet, "uv": [f"{clock} ? {_sprite_px('clock')[0]} : {_sprite_px('streak')[0]}",
                                   f"{dash} ? {_sprite_px('streak')[1]} : {_sprite_px('mote')[1]}"],
                   "uv_size": [CELL, CELL]}},
        "minecraft:particle_appearance_tinting": _tint({0.0: _c(PALE_AMBER, 0.0), 0.12: _c(PALE_AMBER, 0.9), 0.7: _c(AMBER, 0.9),
                                                        0.95: _c(WHITE, 1.0), 1.0: _c(WHITE, 0.0)}),
    })

    # --- a creature snapped back to where it was: a pale column, two blocks tall, there and gone (spawn at its feet)
    fx["astral:lmp_rewind_mark"] = _effect("astral:lmp_rewind_mark", {
        "minecraft:emitter_rate_instant": {"num_particles": 2},
        "minecraft:emitter_lifetime_once": {"active_time": 0.1},
        "minecraft:emitter_shape_point": {"offset": [0, 1.0, 0]},
        "minecraft:particle_lifetime_expression": {"max_lifetime": "0.3 + v.particle_random_1 * 0.1"},
        "minecraft:particle_appearance_billboard": _billboard(
            [f"(0.44 - v.particle_random_1 * 0.16) * (1 - {AGE} * 0.85)", f"1.0 + {AGE} * 0.15"], "glow", "lookat_y"),
        "minecraft:particle_appearance_tinting": _tint({0.0: [1.0, 0.98, 0.9, 0.9], 0.4: _c(PALE_AMBER, 0.55), 1.0: _c(AMBER, 0.0)}),
    })
    return fx


# The Vernal Warden's light: spring. The aura runs pale gold -> bright gold-green pollen -> leaf green.
SPRING_PALETTE = {"VIOLET": [0.80, 0.95, 0.30], "VIOLET_D": [0.34, 0.70, 0.24], "LILAC": [1.0, 0.96, 0.62],
                  "CYAN": [1.0, 0.85, 0.28]}
POLLEN = SPRING_PALETTE["CYAN"]
LEAF_GREEN = SPRING_PALETTE["VIOLET_D"]


def warden_effects() -> Dict[str, dict]:
    """Effects only the Vernal Warden uses (on top of its recoloured copy of the common set). None of them takes
    script variables. Leaves and thorns are the diamond `shard` sprite; where one effect mixes two kinds of
    particle, each particle picks its kind (sprite, size, colour) from v.particle_random_2."""
    fx: Dict[str, dict] = {}
    sheet = {"texture_width": SHEET, "texture_height": SHEET}
    shard, mote, glow, spark = (_sprite_px(n) for n in ("shard", "mote", "glow", "spark"))

    def pick(cond: str, a, b) -> str:
        return f"({cond} ? {a} : {b})"

    # --- something coming alive: leaves and gold pollen thrown up and out from a point, then falling
    leaf = "v.particle_random_2 < 0.6"
    fx["astral:vrn_life"] = _effect("astral:vrn_life", {
        "minecraft:emitter_rate_instant": {"num_particles": 24},
        "minecraft:emitter_lifetime_once": {"active_time": 0.1},
        "minecraft:emitter_shape_sphere": {"offset": [0, 0.1, 0], "radius": 0.3, "surface_only": False,
                                           "direction": ["Math.random(-1, 1)", "Math.random(0.7, 1.8)", "Math.random(-1, 1)"]},
        "minecraft:particle_initial_speed": "Math.random(2.2, 4.6)",
        "minecraft:particle_initial_spin": {"rotation": "Math.random(0, 360)", "rotation_rate": "Math.random(-420, 420)"},
        "minecraft:particle_lifetime_expression": {"max_lifetime": "Math.random(0.55, 0.8)"},
        "minecraft:particle_motion_dynamic": {"linear_acceleration": [0, -5.5, 0], "linear_drag_coefficient": 2.2},
        "minecraft:particle_appearance_billboard": {
            "size": [pick(leaf, "0.07 + v.particle_random_1 * 0.05",
                          "(0.035 + v.particle_random_1 * 0.03) * (0.7 + 0.3 * Math.sin(v.particle_age * 900))")] * 2,
            "facing_camera_mode": "lookat_xyz",
            "uv": {**sheet, "uv": [pick(leaf, shard[0], mote[0]), pick(leaf, shard[1], mote[1])], "uv_size": [CELL, CELL]}},
        "minecraft:particle_appearance_tinting": {"color": [
            pick(leaf, "0.36 + v.particle_random_3 * 0.3", POLLEN[0]), pick(leaf, "0.68 + v.particle_random_3 * 0.22", POLLEN[1]),
            pick(leaf, 0.22, POLLEN[2]), f"1 - Math.pow({AGE}, 3)"]},
    })

    # --- a sproutling turning back into its block: dust drawn sharply inwards, a few leaves left to fall
    leaf = "v.particle_random_2 > 0.72"
    fx["astral:vrn_revert"] = _effect("astral:vrn_revert", {
        "minecraft:emitter_rate_instant": {"num_particles": 14},
        "minecraft:emitter_lifetime_once": {"active_time": 0.1},
        "minecraft:emitter_shape_sphere": {"offset": [0, 0, 0], "radius": 0.75, "surface_only": True, "direction": "inwards"},
        "minecraft:particle_initial_speed": "Math.random(1.6, 2.6)",
        "minecraft:particle_initial_spin": {"rotation": "Math.random(0, 360)", "rotation_rate": "Math.random(-300, 300)"},
        "minecraft:particle_lifetime_expression": {"max_lifetime": "Math.random(0.35, 0.5)"},
        "minecraft:particle_motion_dynamic": {"linear_acceleration": [0, -2.5, 0], "linear_drag_coefficient": 2},
        "minecraft:particle_appearance_billboard": {
            "size": [pick(leaf, "0.06 + v.particle_random_1 * 0.04", f"(0.16 + v.particle_random_1 * 0.12) * (0.6 + {AGE} * 0.6)")] * 2,
            "facing_camera_mode": "lookat_xyz",
            "uv": {**sheet, "uv": [pick(leaf, shard[0], glow[0]), pick(leaf, shard[1], glow[1])], "uv_size": [CELL, CELL]}},
        "minecraft:particle_appearance_tinting": {"color": [
            pick(leaf, 0.45, 0.76), pick(leaf, 0.76, 0.73), pick(leaf, 0.28, 0.66),
            pick(leaf, f"1 - Math.pow({AGE}, 3)", f"0.55 * (1 - {AGE})")]},
    })

    # --- Graft: soft green-gold motes rising around the patient (spawn at the middle of the body)
    gold = "v.particle_random_2 < 0.45"
    fx["astral:vrn_heal"] = _effect("astral:vrn_heal", {
        "minecraft:emitter_rate_steady": {"spawn_rate": 34, "max_particles": 24},
        "minecraft:emitter_lifetime_once": {"active_time": 0.5},
        "minecraft:emitter_shape_box": {"offset": [0, -0.1, 0], "half_dimensions": [0.45, 0.7, 0.45],
                                        "direction": ["Math.random(-0.15, 0.15)", 1, "Math.random(-0.15, 0.15)"]},
        "minecraft:particle_initial_speed": "Math.random(0.5, 1.1)",
        "minecraft:particle_lifetime_expression": {"max_lifetime": "Math.random(0.45, 0.7)"},
        "minecraft:particle_motion_dynamic": {"linear_acceleration": [0, 0.5, 0], "linear_drag_coefficient": 0.9},
        "minecraft:particle_appearance_billboard": _billboard(
            f"(0.06 + v.particle_random_1 * 0.07) * (0.75 + 0.25 * Math.sin(v.particle_age * 540 + v.particle_random_3 * 360))", "mote"),
        "minecraft:particle_appearance_tinting": {"color": [
            pick(gold, POLLEN[0], 0.62), pick(gold, POLLEN[1], 0.95), pick(gold, POLLEN[2], 0.36),
            f"0.9 * (1 - Math.pow(2 * {AGE} - 1, 4))"]},
    })

    # --- a bramble holding something: thorn and leaf flecks kicked up low around its feet
    thorn = "v.particle_random_2 < 0.5"
    fx["astral:vrn_snare"] = _effect("astral:vrn_snare", {
        "minecraft:emitter_rate_instant": {"num_particles": 6},
        "minecraft:emitter_lifetime_once": {"active_time": 0.1},
        "minecraft:emitter_shape_disc": {"offset": [0, 0.08, 0], "radius": 0.55, "plane_normal": [0, 1, 0],
                                         "direction": ["Math.random(-1, 1)", "Math.random(0.3, 1.0)", "Math.random(-1, 1)"]},
        "minecraft:particle_initial_speed": "Math.random(0.5, 1.1)",
        "minecraft:particle_initial_spin": {"rotation": "Math.random(0, 360)", "rotation_rate": "Math.random(-360, 360)"},
        "minecraft:particle_lifetime_expression": {"max_lifetime": "Math.random(0.28, 0.4)"},
        "minecraft:particle_motion_dynamic": {"linear_acceleration": [0, -3, 0], "linear_drag_coefficient": 1},
        "minecraft:particle_appearance_billboard": _billboard("0.045 + v.particle_random_1 * 0.03", "shard"),
        "minecraft:particle_appearance_tinting": {"color": [
            pick(thorn, 0.66, 0.3), pick(thorn, 0.54, 0.56), pick(thorn, 0.34, 0.22), f"1 - Math.pow({AGE}, 2)"]},
    })

    # --- a thornbloom turning a blow back: one sharp glint; the script lays them along the line to the attacker
    comps = _single()
    comps.update({
        "minecraft:particle_initial_spin": {"rotation": "Math.random(0, 360)", "rotation_rate": 0},
        "minecraft:particle_lifetime_expression": {"max_lifetime": 0.25},
        "minecraft:particle_appearance_billboard": _billboard(f"0.13 * (1 - {AGE} * {AGE})", "spark"),
        "minecraft:particle_appearance_tinting": _tint({0.0: _c(WHITE, 1.0), 0.35: _c(POLLEN, 1.0), 1.0: _c(LEAF_GREEN, 0.0)}),
    })
    fx["astral:vrn_reflect"] = _effect("astral:vrn_reflect", comps)

    # --- QUICKENING, once per heartbeat: a ring of light round the body that swells and is gone - a throb, not a
    #     blast. The ring is twenty soft dots on a level circle pushed outwards against heavy drag (they stop about
    #     0.8 of a block out); about a quarter of them are bright sparks instead.
    bright = "v.particle_random_2 > 0.74"
    fx["astral:vrn_overload"] = _effect("astral:vrn_overload", {
        "minecraft:emitter_rate_instant": {"num_particles": 20},
        "minecraft:emitter_lifetime_once": {"active_time": 0.1},
        "minecraft:emitter_shape_disc": {"offset": [0, 0, 0], "radius": 0.35, "plane_normal": [0, 1, 0], "surface_only": True,
                                         "direction": "outwards"},
        "minecraft:particle_initial_speed": "Math.random(2.7, 3.1)",
        "minecraft:particle_initial_spin": {"rotation": "Math.random(0, 360)", "rotation_rate": 120},
        "minecraft:particle_lifetime_expression": {"max_lifetime": "Math.random(0.32, 0.4)"},
        "minecraft:particle_motion_dynamic": {"linear_acceleration": [0, 0.3, 0], "linear_drag_coefficient": 6.5},
        "minecraft:particle_appearance_billboard": {
            "size": [f"{pick(bright, '0.09 + v.particle_random_1 * 0.05', '0.08 + v.particle_random_1 * 0.03')} * (0.55 + 0.45 * Math.sin({AGE} * 180))"] * 2,
            "facing_camera_mode": "lookat_xyz",
            "uv": {**sheet, "uv": [pick(bright, spark[0], glow[0]), pick(bright, spark[1], glow[1])], "uv_size": [CELL, CELL]}},
        "minecraft:particle_appearance_tinting": _tint({0.0: _c(WHITE, 0.9), 0.25: _c(POLLEN, 0.95), 0.7: _c(SPRING_PALETTE["VIOLET"], 0.6),
                                                        1.0: _c(LEAF_GREEN, 0.0)}),
    })
    return fx


def obelisk_dust() -> dict:
    """Ring of stone dust thrown out when the obelisk lands."""
    return _effect("astral:obelisk_dust", {
        "minecraft:emitter_rate_instant": {"num_particles": 44},
        "minecraft:emitter_lifetime_once": {"active_time": 0.1},
        "minecraft:emitter_shape_disc": {"offset": [0, 0.2, 0], "radius": 1.0, "plane_normal": [0, 1, 0],
                                         "surface_only": True, "direction": "outwards"},
        "minecraft:particle_initial_speed": "Math.random(3, 8)",
        "minecraft:particle_lifetime_expression": {"max_lifetime": "Math.random(0.6, 1.2)"},
        "minecraft:particle_motion_dynamic": {"linear_acceleration": [0, 1.2, 0], "linear_drag_coefficient": 3},
        "minecraft:particle_appearance_billboard": _billboard(
            f"(0.3 + v.particle_random_1 * 0.35) * (0.5 + {AGE})", "glow"),
        "minecraft:particle_appearance_tinting": _tint({0.0: [0.85, 0.78, 0.6, 0.0], 0.15: [0.8, 0.72, 0.55, 0.75],
                                                        1.0: [0.6, 0.55, 0.45, 0.0]}),
    })


def noon_fog() -> dict:
    """High Noon: the world bleaches into a hard golden glare."""
    layer = {"fog_start": 3.0, "fog_end": 40.0, "fog_color": "#e9cf85", "render_distance_type": "fixed"}
    return {"format_version": "1.16.100",
            "minecraft:fog_settings": {"description": {"identifier": "astral:noon_fog"},
                                       "distance": {"air": dict(layer), "weather": dict(layer),
                                                    "water": {"fog_start": 0.0, "fog_end": 18.0,
                                                              "fog_color": "#c9a94f", "render_distance_type": "fixed"}}}}


def build(rp_dir: str) -> List[str]:
    fx = effects()
    fx.update(recoloured("sov", GOLD_PALETTE))
    fx["astral:obelisk_dust"] = obelisk_dust()
    fx.update(recoloured("mnd", ROSE_PALETTE))
    fx.update(mender_effects())
    fx.update(recoloured("lmp", EMBER_PALETTE))
    fx.update(lamplighter_effects())
    fx.update(recoloured("vrn", SPRING_PALETTE))
    fx.update(warden_effects())
    os.makedirs(os.path.join(rp_dir, "particles"), exist_ok=True)
    os.makedirs(os.path.join(rp_dir, "textures", "particle"), exist_ok=True)
    os.makedirs(os.path.join(rp_dir, "fogs"), exist_ok=True)
    for ident, data in fx.items():
        name = ident.split(":")[1]
        with open(os.path.join(rp_dir, "particles", f"astral_{name}.particle.json"), "w", encoding="utf-8") as f:
            json.dump(data, f, indent=2)
            f.write("\n")
    sprite_sheet().save(os.path.join(rp_dir, SPRITE_TEX + ".png"))
    dial_texture().save(os.path.join(rp_dir, DIAL_TEX + ".png"))
    chip_texture().save(os.path.join(rp_dir, MENDER_TEX + ".png"))
    with open(os.path.join(rp_dir, "fogs", "astral_timestop.fog.json"), "w", encoding="utf-8") as f:
        json.dump(fog(), f, indent=2)
        f.write("\n")
    with open(os.path.join(rp_dir, "fogs", "astral_noon.fog.json"), "w", encoding="utf-8") as f:
        json.dump(noon_fog(), f, indent=2)
        f.write("\n")
    return sorted(fx.keys())


if __name__ == "__main__":
    import sys
    print(build(sys.argv[1]))
