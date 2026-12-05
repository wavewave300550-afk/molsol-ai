"""
Particle atlas and particle effects for The Long.

Particles complement the 3D scenery entities: drifting gold motes, flowing mist,
dust and debris, rain, lightning flashes, converging energy and coin glints.
"""
from __future__ import annotations

import math

import numpy as np
from PIL import Image

ATLAS = "textures/particle/mythos_particles"
AW = AH = 128

# sprite name -> (u, v, w, h) in the atlas
SPRITES = {
    "glow": (0, 0, 16, 16), "star": (16, 0, 16, 16), "spark": (32, 0, 8, 8), "coin": (48, 0, 16, 16),
    "streak": (64, 0, 4, 16), "flame": (72, 0, 16, 16), "ring": (96, 0, 32, 32),
    "mist": (0, 16, 32, 32), "mist2": (32, 16, 32, 32), "dust": (64, 32, 32, 32),
    "debris": (40, 0, 8, 8), "flash": (0, 64, 64, 64), "leaf": (88, 0, 8, 8),
}


def _radial(w, h, power=2.0):
    y, x = np.mgrid[0:h, 0:w]
    du = (x + 0.5) / w * 2 - 1
    dv = (y + 0.5) / h * 2 - 1
    return np.sqrt(du * du + dv * dv), du, dv


def build_atlas() -> Image.Image:
    img = np.zeros((AH, AW, 4), dtype=np.float32)
    rng = np.random.default_rng(5)

    def put(name, rgba):
        u, v, w, h = SPRITES[name]
        img[v:v + h, u:u + w] = rgba

    r, du, dv = _radial(16, 16)
    a = np.clip(1 - r, 0, 1) ** 1.6
    put("glow", np.dstack([np.ones_like(a), np.ones_like(a), np.ones_like(a), a]))
    star = np.clip(1 - np.minimum(np.abs(du) * 6 + np.abs(dv), np.abs(dv) * 6 + np.abs(du)), 0, 1) ** 1.2
    star = np.maximum(star, np.clip(1 - r * 2.2, 0, 1))
    put("star", np.dstack([np.ones_like(a)] * 3 + [star]))
    r8, du8, dv8 = _radial(8, 8)
    put("spark", np.dstack([np.ones((8, 8))] * 3 + [np.clip(1 - r8, 0, 1) ** 0.8]))
    # coin: gold disc with a square hole
    coin = ((r <= 1.0) & ~((np.abs(du) < 0.25) & (np.abs(dv) < 0.25))).astype(np.float32)
    shade = np.clip(1 - r * 0.4 + dv * -0.2, 0.4, 1)
    put("coin", np.dstack([1.0 * shade, 0.82 * shade, 0.32 * shade, coin]))
    # rain streak
    ys = np.linspace(0, 1, 16)[:, None]
    streak = np.repeat(np.clip(np.sin(ys * math.pi), 0, 1) ** 0.7, 4, axis=1) * np.array([0.3, 1, 1, 0.3])[None, :]
    put("streak", np.dstack([np.full((16, 4), 0.8), np.full((16, 4), 0.88), np.ones((16, 4)), streak * 0.85]))
    # flame wisp
    fy = (np.arange(16)[:, None] + 0.5) / 16
    fx = (np.arange(16)[None, :] + 0.5) / 16 - 0.5
    flame = (np.abs(fx) < 0.42 * (fy ** 0.8)) * np.clip(fy * 1.4, 0, 1)
    fyy = np.broadcast_to(fy, (16, 16))
    put("flame", np.dstack([np.ones((16, 16)), 0.85 - 0.4 * (1 - fyy), 0.45 * fyy ** 2, flame]))
    # ring
    r32, _, _ = _radial(32, 32)
    ring = np.clip(1 - np.abs(r32 - 0.82) / 0.14, 0, 1) ** 1.5
    put("ring", np.dstack([np.ones_like(ring)] * 3 + [ring]))
    # mist puffs: soft overlapping gaussian billows
    for name, seed in (("mist", 1), ("mist2", 2)):
        k = np.random.default_rng(seed)
        yy, xx = np.mgrid[0:32, 0:32]
        u = (xx + 0.5) / 32 * 2 - 1
        v = (yy + 0.5) / 32 * 2 - 1
        dens = np.zeros((32, 32))
        for _ in range(7):
            cx, cy = k.uniform(-0.35, 0.35), k.uniform(-0.3, 0.3)
            rad = k.uniform(0.22, 0.38)
            dens += np.exp(-((u - cx) ** 2 + (v - cy) ** 2) / (2 * rad * rad))
        dens *= np.clip(1 - np.sqrt(u * u + v * v), 0, 1) ** 0.6
        a = np.clip(dens / dens.max(), 0, 1) ** 1.3
        n = k.random((32, 32)) * 0.05
        put(name, np.dstack([1 - n, 1 - n, np.ones_like(a), a * 0.9]))
    rr, ddu, ddv = _radial(32, 32)
    a = np.clip((0.8 - rr) / 0.5, 0, 1) ** 1.2 * (0.8 + rng.random((32, 32)) * 0.2)
    put("dust", np.dstack([np.full_like(a, 0.78), np.full_like(a, 0.68), np.full_like(a, 0.52), a]))
    deb = rng.random((8, 8))
    dmask = (_radial(8, 8)[0] < 0.95).astype(np.float32)
    gold = (deb > 0.82).astype(np.float32)
    put("debris", np.dstack([0.45 + 0.55 * gold, 0.45 + 0.35 * gold, 0.48 - 0.2 * gold, dmask]))
    r64, _, _ = _radial(64, 64)
    put("flash", np.dstack([np.ones_like(r64)] * 3 + [np.clip(1 - r64, 0, 1) ** 2.2]))
    put("leaf", np.dstack([np.full((8, 8), 1.0), np.full((8, 8), 0.75), np.full((8, 8), 0.2),
                           (_radial(8, 8)[0] < 0.9).astype(np.float32)]))
    return Image.fromarray((np.clip(img, 0, 1) * 255 + 0.5).astype(np.uint8), "RGBA")


# ----------------------------------------------------------------------------- helpers

def _uv(name, flipbook=None):
    u, v, w, h = SPRITES[name]
    return {"texture_width": AW, "texture_height": AH, "uv": [u, v], "uv_size": [w, h]}


def _effect(ident, material, comps):
    return {
        "format_version": "1.10.0",
        "particle_effect": {
            "description": {"identifier": ident,
                            "basic_render_parameters": {"material": material, "texture": ATLAS}},
            "components": comps,
        },
    }


def _fade(c0, c1, mid=None):
    g = {"0.0": c0, "1.0": c1}
    if mid:
        g["0.5"] = mid
    return {"color": {"gradient": g, "interpolant": "v.particle_age / v.particle_lifetime"}}


def _bill(sprite, size, mode="rotate_xyz", extra=None):
    d = {"size": size, "facing_camera_mode": mode, "uv": _uv(sprite)}
    if extra:
        d.update(extra)
    return d


SHRINK = "(1-v.particle_age/v.particle_lifetime)"


def effects():
    E = {}
    # gentle gold motes drifting off the dragon (looping, world-space trail)
    E["mythos:long_gold_mote"] = _effect("mythos:long_gold_mote", "particles_add", {
        "minecraft:emitter_rate_steady": {"spawn_rate": 9, "max_particles": 50},
        "minecraft:emitter_lifetime_looping": {"active_time": 1},
        "minecraft:emitter_shape_sphere": {"radius": 0.7, "surface_only": True, "direction": "outwards"},
        "minecraft:particle_lifetime_expression": {"max_lifetime": "1.0 + v.particle_random_1 * 1.2"},
        "minecraft:particle_initial_speed": 0.25,
        "minecraft:particle_motion_dynamic": {"linear_acceleration": [0, 0.35, 0], "linear_drag_coefficient": 1.2},
        "minecraft:particle_appearance_billboard": _bill("star", [f"0.11*{SHRINK}+0.02", f"0.11*{SHRINK}+0.02"]),
        "minecraft:particle_appearance_tinting": _fade("#FFFFF6C8", "#00FFB020", "#FFFFD25A"),
    })
    # flowing mist trail (looping)
    E["mythos:long_mist_trail"] = _effect("mythos:long_mist_trail", "particles_blend", {
        "minecraft:emitter_rate_steady": {"spawn_rate": 5, "max_particles": 30},
        "minecraft:emitter_lifetime_looping": {"active_time": 1},
        "minecraft:emitter_shape_sphere": {"radius": 0.8, "direction": "outwards"},
        "minecraft:particle_lifetime_expression": {"max_lifetime": "1.6 + v.particle_random_2"},
        "minecraft:particle_initial_speed": 0.15,
        "minecraft:particle_initial_spin": {"rotation": "v.particle_random_3*360", "rotation_rate": 20},
        "minecraft:particle_motion_dynamic": {"linear_drag_coefficient": 0.8},
        "minecraft:particle_appearance_billboard": _bill("mist", ["0.6+v.particle_age*0.9", "0.6+v.particle_age*0.9"]),
        "minecraft:particle_appearance_tinting": _fade("#00FFFFFF", "#00FFFFFF", "#88F4F7FF"),
    })
    # burst of mist (summon emergence, mount)
    E["mythos:long_mist_burst"] = _effect("mythos:long_mist_burst", "particles_blend", {
        "minecraft:emitter_rate_instant": {"num_particles": 46},
        "minecraft:emitter_lifetime_once": {"active_time": 0.1},
        "minecraft:emitter_shape_sphere": {"radius": 1.6, "direction": "outwards"},
        "minecraft:particle_lifetime_expression": {"max_lifetime": "2.2 + v.particle_random_1 * 1.4"},
        "minecraft:particle_initial_speed": "3 + v.particle_random_2 * 3",
        "minecraft:particle_initial_spin": {"rotation": "v.particle_random_3*360", "rotation_rate": 30},
        "minecraft:particle_motion_dynamic": {"linear_acceleration": [0, 0.3, 0], "linear_drag_coefficient": 2.2},
        "minecraft:particle_appearance_billboard": _bill("mist2", ["1.2+v.particle_age*1.3", "1.2+v.particle_age*1.3"]),
        "minecraft:particle_appearance_tinting": _fade("#E6FFFFFF", "#00FFF2D0", "#AAF2F4FF"),
    })
    # golden breath and sparks at the roar
    E["mythos:long_roar_breath"] = _effect("mythos:long_roar_breath", "particles_add", {
        "minecraft:emitter_rate_instant": {"num_particles": 60},
        "minecraft:emitter_lifetime_once": {"active_time": 0.1},
        "minecraft:emitter_shape_point": {"direction": ["math.random(-0.4,0.4)", "math.random(-0.1,0.5)", "-1"]},
        "minecraft:emitter_local_space": {"position": False, "rotation": False},
        "minecraft:particle_lifetime_expression": {"max_lifetime": "0.6 + v.particle_random_1 * 0.8"},
        "minecraft:particle_initial_speed": "5 + v.particle_random_2 * 7",
        "minecraft:particle_motion_dynamic": {"linear_drag_coefficient": 2.8},
        "minecraft:particle_appearance_billboard": _bill("glow", [f"0.25*{SHRINK}+0.05", f"0.25*{SHRINK}+0.05"]),
        "minecraft:particle_appearance_tinting": _fade("#FFFFFFFF", "#00FF9A1A", "#FFFFD54A"),
    })
    # dismissal: gold sparkles spiralling up and fading
    E["mythos:long_vanish"] = _effect("mythos:long_vanish", "particles_add", {
        "minecraft:emitter_rate_instant": {"num_particles": 140},
        "minecraft:emitter_lifetime_once": {"active_time": 0.1},
        "minecraft:emitter_shape_sphere": {"radius": 2.5, "direction": "outwards"},
        "minecraft:particle_lifetime_expression": {"max_lifetime": "1.2 + v.particle_random_1 * 1.5"},
        "minecraft:particle_initial_speed": "1 + v.particle_random_2 * 2.5",
        "minecraft:particle_motion_dynamic": {"linear_acceleration": [0, 2.0, 0], "linear_drag_coefficient": 1.5},
        "minecraft:particle_appearance_billboard": _bill("star", [f"0.16*{SHRINK}+0.03", f"0.16*{SHRINK}+0.03"]),
        "minecraft:particle_appearance_tinting": _fade("#FFFFFFFF", "#00FFC040", "#FFFFE07A"),
    })
    # slam dust and debris
    E["mythos:long_impact_dust"] = _effect("mythos:long_impact_dust", "particles_blend", {
        "minecraft:emitter_rate_instant": {"num_particles": 36},
        "minecraft:emitter_lifetime_once": {"active_time": 0.1},
        "minecraft:emitter_shape_disc": {"radius": 1.2, "direction": "outwards", "plane_normal": "y"},
        "minecraft:particle_lifetime_expression": {"max_lifetime": "1.4 + v.particle_random_1"},
        "minecraft:particle_initial_speed": "4 + v.particle_random_2 * 4",
        "minecraft:particle_initial_spin": {"rotation": "v.particle_random_3*360", "rotation_rate": 40},
        "minecraft:particle_motion_dynamic": {"linear_acceleration": [0, 0.6, 0], "linear_drag_coefficient": 2.4},
        "minecraft:particle_appearance_billboard": _bill("dust", ["0.9+v.particle_age*1.2", "0.9+v.particle_age*1.2"]),
        "minecraft:particle_appearance_tinting": _fade("#E0C8B494", "#00A89878"),
        "minecraft:particle_appearance_lighting": {},
    })
    # wealth burst: coins and stars exploding out of the Pearl
    E["mythos:long_gold_burst"] = _effect("mythos:long_gold_burst", "particles_add", {
        "minecraft:emitter_rate_instant": {"num_particles": 160},
        "minecraft:emitter_lifetime_once": {"active_time": 0.1},
        "minecraft:emitter_shape_sphere": {"radius": 0.6, "direction": "outwards"},
        "minecraft:particle_lifetime_expression": {"max_lifetime": "1.0 + v.particle_random_1 * 1.4"},
        "minecraft:particle_initial_speed": "6 + v.particle_random_2 * 8",
        "minecraft:particle_motion_dynamic": {"linear_acceleration": [0, -6, 0], "linear_drag_coefficient": 1.6},
        "minecraft:particle_appearance_billboard": _bill("star", [f"0.22*{SHRINK}+0.04", f"0.22*{SHRINK}+0.04"]),
        "minecraft:particle_appearance_tinting": _fade("#FFFFFFFF", "#00FFB000", "#FFFFD860"),
    })
    # Pearl aura sparkles (looping, bound)
    E["mythos:long_pearl_glow"] = _effect("mythos:long_pearl_glow", "particles_add", {
        "minecraft:emitter_rate_steady": {"spawn_rate": 16, "max_particles": 40},
        "minecraft:emitter_lifetime_looping": {"active_time": 1},
        "minecraft:emitter_shape_sphere": {"radius": 0.45, "surface_only": True, "direction": "outwards"},
        "minecraft:particle_lifetime_expression": {"max_lifetime": "0.5 + v.particle_random_1 * 0.5"},
        "minecraft:particle_initial_speed": 0.6,
        "minecraft:particle_motion_dynamic": {"linear_drag_coefficient": 2},
        "minecraft:particle_appearance_billboard": _bill("glow", [f"0.12*{SHRINK}", f"0.12*{SHRINK}"]),
        "minecraft:particle_appearance_tinting": _fade("#FFFFFFFF", "#00FFD27A"),
    })
    # ground mist spreading outward in a ring (summon)
    E["mythos:mist_ring"] = _effect("mythos:mist_ring", "particles_blend", {
        "minecraft:emitter_rate_instant": {"num_particles": 70},
        "minecraft:emitter_lifetime_once": {"active_time": 0.1},
        "minecraft:emitter_shape_disc": {"radius": 1.0, "direction": "outwards", "plane_normal": "y"},
        "minecraft:particle_lifetime_expression": {"max_lifetime": "3.0 + v.particle_random_1 * 2"},
        "minecraft:particle_initial_speed": "4 + v.particle_random_2 * 3",
        "minecraft:particle_initial_spin": {"rotation": "v.particle_random_3*360", "rotation_rate": 12},
        "minecraft:particle_motion_dynamic": {"linear_acceleration": [0, 0.08, 0], "linear_drag_coefficient": 0.9},
        "minecraft:particle_appearance_billboard": _bill("mist", ["1.5+v.particle_age*0.9", "1.0+v.particle_age*0.6"]),
        "minecraft:particle_appearance_tinting": _fade("#00FFFFFF", "#00EEF2FF", "#B0F7F8FF"),
    })
    # golden auspicious wind swirling around the master (summon / ritual)
    E["mythos:summon_vortex"] = _effect("mythos:summon_vortex", "particles_add", {
        "minecraft:emitter_rate_steady": {"spawn_rate": 70, "max_particles": 220},
        "minecraft:emitter_lifetime_once": {"active_time": 2.5},
        "minecraft:emitter_shape_disc": {"radius": 3.2, "surface_only": True, "plane_normal": "y",
                                         "direction": "inwards"},
        "minecraft:particle_lifetime_expression": {"max_lifetime": "1.6 + v.particle_random_1"},
        "minecraft:particle_initial_speed": 0.0,
        "minecraft:particle_motion_parametric": {
            "relative_position": ["math.cos(v.particle_age*240 + v.particle_random_2*360)*(3.2-v.particle_age*1.4)",
                                  "v.particle_age*2.6",
                                  "math.sin(v.particle_age*240 + v.particle_random_2*360)*(3.2-v.particle_age*1.4)"]},
        "minecraft:particle_appearance_billboard": _bill("star", [f"0.14*{SHRINK}+0.03", f"0.14*{SHRINK}+0.03"]),
        "minecraft:particle_appearance_tinting": _fade("#FFFFF6C8", "#00FFB040", "#FFFFD56A"),
    })
    # dust rising around an erupting pillar
    E["mythos:dust_column"] = _effect("mythos:dust_column", "particles_blend", {
        "minecraft:emitter_rate_instant": {"num_particles": 40},
        "minecraft:emitter_lifetime_once": {"active_time": 0.1},
        "minecraft:emitter_shape_disc": {"radius": "1.8*v.scale", "direction": "outwards", "plane_normal": "y"},
        "minecraft:particle_lifetime_expression": {"max_lifetime": "1.8 + v.particle_random_1 * 1.2"},
        "minecraft:particle_initial_speed": "2.5 + v.particle_random_2 * 3",
        "minecraft:particle_initial_spin": {"rotation": "v.particle_random_3*360", "rotation_rate": 25},
        "minecraft:particle_motion_dynamic": {"linear_acceleration": [0, 1.4, 0], "linear_drag_coefficient": 1.6},
        "minecraft:particle_appearance_billboard": _bill("dust", ["1.0+v.particle_age", "1.0+v.particle_age"]),
        "minecraft:particle_appearance_tinting": _fade("#D8C2AC8E", "#00A08868"),
        "minecraft:particle_appearance_lighting": {},
    })
    # rock debris flung upward (spires)
    E["mythos:debris"] = _effect("mythos:debris", "particles_alpha", {
        "minecraft:emitter_rate_instant": {"num_particles": 34},
        "minecraft:emitter_lifetime_once": {"active_time": 0.1},
        "minecraft:emitter_shape_disc": {"radius": 1.2, "direction": ["math.random(-0.5,0.5)", "1",
                                                                      "math.random(-0.5,0.5)"], "plane_normal": "y"},
        "minecraft:particle_lifetime_expression": {"max_lifetime": "1.6 + v.particle_random_1"},
        "minecraft:particle_initial_speed": "8 + v.particle_random_2 * 8",
        "minecraft:particle_initial_spin": {"rotation": "v.particle_random_3*360", "rotation_rate": 300},
        "minecraft:particle_motion_dynamic": {"linear_acceleration": [0, -22, 0], "linear_drag_coefficient": 0.3},
        "minecraft:particle_motion_collision": {"coefficient_of_restitution": 0.3, "collision_radius": 0.1,
                                                "collision_drag": 4},
        "minecraft:particle_appearance_billboard": _bill("debris", ["0.14+v.particle_random_4*0.18",
                                                                     "0.14+v.particle_random_4*0.18"]),
        "minecraft:particle_appearance_lighting": {},
    })
    # rain over the storm area (spawned per tick by the script at random points)
    E["mythos:rain"] = _effect("mythos:rain", "particles_blend", {
        "minecraft:emitter_rate_instant": {"num_particles": 14},
        "minecraft:emitter_lifetime_once": {"active_time": 0.1},
        "minecraft:emitter_shape_box": {"half_dimensions": [5, 0.5, 5], "direction": [0.05, -1, 0.02]},
        "minecraft:particle_lifetime_expression": {"max_lifetime": 0.9,
                                                   "expiration_expression": "v.particle_age > 0.1 && "
                                                                            "q.is_colliding"},
        "minecraft:particle_initial_speed": 26,
        "minecraft:particle_motion_collision": {"collision_radius": 0.05, "expire_on_contact": True},
        "minecraft:particle_appearance_billboard": _bill("streak", [0.035, 0.55], "lookat_direction"),
        "minecraft:particle_appearance_tinting": {"color": "#B3D8E8FF"},
    })
    # lightning impact flash with sparks
    E["mythos:lightning_flash"] = _effect("mythos:lightning_flash", "particles_add", {
        "minecraft:emitter_rate_instant": {"num_particles": 50},
        "minecraft:emitter_lifetime_once": {"active_time": 0.1},
        "minecraft:emitter_shape_sphere": {"radius": 0.4, "direction": "outwards"},
        "minecraft:particle_lifetime_expression": {"max_lifetime": "0.35 + v.particle_random_1 * 0.5"},
        "minecraft:particle_initial_speed": "6 + v.particle_random_2 * 10",
        "minecraft:particle_motion_dynamic": {"linear_acceleration": [0, -10, 0], "linear_drag_coefficient": 2.5},
        "minecraft:particle_appearance_billboard": _bill("spark", [f"0.12*{SHRINK}+0.03", f"0.12*{SHRINK}+0.03"]),
        "minecraft:particle_appearance_tinting": _fade("#FFFFFFFF", "#00FFE080", "#FFE8F6FF"),
    })
    E["mythos:flash_glow"] = _effect("mythos:flash_glow", "particles_add", {
        "minecraft:emitter_rate_instant": {"num_particles": 1},
        "minecraft:emitter_lifetime_once": {"active_time": 0.1},
        "minecraft:emitter_shape_point": {},
        "minecraft:particle_lifetime_expression": {"max_lifetime": 0.45},
        "minecraft:particle_appearance_billboard": _bill("flash", [f"7*v.scale*{SHRINK}", f"7*v.scale*{SHRINK}"]),
        "minecraft:particle_appearance_tinting": _fade("#FFFFFFFF", "#00FFE6A0"),
    })
    # energy converging into a point (charge-ups)
    E["mythos:energy_converge"] = _effect("mythos:energy_converge", "particles_add", {
        "minecraft:emitter_rate_steady": {"spawn_rate": 90, "max_particles": 200},
        "minecraft:emitter_lifetime_once": {"active_time": "v.duration"},
        "minecraft:emitter_shape_sphere": {"radius": "6*v.scale", "surface_only": True, "direction": "inwards"},
        "minecraft:particle_lifetime_expression": {"max_lifetime": 0.9},
        "minecraft:particle_initial_speed": "6.6*v.scale",
        "minecraft:particle_motion_dynamic": {"linear_drag_coefficient": 0},
        "minecraft:particle_appearance_billboard": _bill("star", ["0.18", "0.18"]),
        "minecraft:particle_appearance_tinting": _fade("#00FFD24A", "#FFFFFFFF", "#FFFFE08A"),
    })
    # coin glints hovering over treasure
    E["mythos:coin_sparkle"] = _effect("mythos:coin_sparkle", "particles_add", {
        "minecraft:emitter_rate_instant": {"num_particles": 12},
        "minecraft:emitter_lifetime_once": {"active_time": 0.1},
        "minecraft:emitter_shape_sphere": {"radius": 0.6, "direction": "outwards"},
        "minecraft:particle_lifetime_expression": {"max_lifetime": "0.4 + v.particle_random_1 * 0.6"},
        "minecraft:particle_initial_speed": 0.8,
        "minecraft:particle_appearance_billboard": _bill("star", [f"0.15*{SHRINK}", f"0.15*{SHRINK}"]),
        "minecraft:particle_appearance_tinting": _fade("#FFFFFFFF", "#00FFD050"),
    })
    # falling coin sprites (decorative layer above the real item shower)
    E["mythos:coin_rain"] = _effect("mythos:coin_rain", "particles_alpha", {
        "minecraft:emitter_rate_instant": {"num_particles": 24},
        "minecraft:emitter_lifetime_once": {"active_time": 0.1},
        "minecraft:emitter_shape_disc": {"radius": "5*v.scale", "plane_normal": "y", "direction": [0, -1, 0]},
        "minecraft:particle_lifetime_expression": {"max_lifetime": 2.4},
        "minecraft:particle_initial_speed": 2,
        "minecraft:particle_initial_spin": {"rotation": "v.particle_random_3*360", "rotation_rate": 260},
        "minecraft:particle_motion_dynamic": {"linear_acceleration": [0, -9, 0], "linear_drag_coefficient": 0.6},
        "minecraft:particle_motion_collision": {"coefficient_of_restitution": 0.25, "collision_radius": 0.08,
                                                "collision_drag": 6},
        "minecraft:particle_appearance_billboard": _bill("coin", [0.16, 0.16]),
        "minecraft:particle_appearance_lighting": {},
    })
    # dark storm wisps
    E["mythos:storm_mist"] = _effect("mythos:storm_mist", "particles_blend", {
        "minecraft:emitter_rate_instant": {"num_particles": 10},
        "minecraft:emitter_lifetime_once": {"active_time": 0.1},
        "minecraft:emitter_shape_box": {"half_dimensions": [8, 1.5, 8], "direction": "outwards"},
        "minecraft:particle_lifetime_expression": {"max_lifetime": "3 + v.particle_random_1 * 2"},
        "minecraft:particle_initial_speed": 0.8,
        "minecraft:particle_initial_spin": {"rotation": "v.particle_random_3*360", "rotation_rate": 15},
        "minecraft:particle_appearance_billboard": _bill("mist2", ["3+v.particle_age", "2.4+v.particle_age"]),
        "minecraft:particle_appearance_tinting": _fade("#00303648", "#00303648", "#B0384058"),
    })
    # flight trail streaming from the dragon while ridden
    E["mythos:long_flight_trail"] = _effect("mythos:long_flight_trail", "particles_add", {
        "minecraft:emitter_rate_steady": {"spawn_rate": 30, "max_particles": 120},
        "minecraft:emitter_lifetime_looping": {"active_time": 1},
        "minecraft:emitter_shape_sphere": {"radius": 0.5},
        "minecraft:particle_lifetime_expression": {"max_lifetime": "0.8 + v.particle_random_1 * 0.8"},
        "minecraft:particle_initial_speed": 0.1,
        "minecraft:particle_appearance_billboard": _bill("glow", [f"0.2*{SHRINK}", f"0.2*{SHRINK}"]),
        "minecraft:particle_appearance_tinting": _fade("#FFFFF0B0", "#00FFB030"),
    })
    # radiant shockwave sparks along a ring (finale)
    E["mythos:finale_sparks"] = _effect("mythos:finale_sparks", "particles_add", {
        "minecraft:emitter_rate_instant": {"num_particles": 220},
        "minecraft:emitter_lifetime_once": {"active_time": 0.1},
        "minecraft:emitter_shape_disc": {"radius": 1.0, "plane_normal": "y", "direction": "outwards"},
        "minecraft:particle_lifetime_expression": {"max_lifetime": "1.2 + v.particle_random_1"},
        "minecraft:particle_initial_speed": "14 + v.particle_random_2 * 10",
        "minecraft:particle_motion_dynamic": {"linear_acceleration": [0, 1.5, 0], "linear_drag_coefficient": 1.8},
        "minecraft:particle_appearance_billboard": _bill("star", [f"0.3*{SHRINK}+0.05", f"0.3*{SHRINK}+0.05"]),
        "minecraft:particle_appearance_tinting": _fade("#FFFFFFFF", "#00FFA020", "#FFFFD860"),
    })
    return E


if __name__ == "__main__":
    build_atlas().save("/tmp/claude-0/s/367061066821/scratchpad/particles_atlas.png")
    print(len(effects()), "effects")
