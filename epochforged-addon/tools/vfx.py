"""
EPOCHFORGED particle atlas + particle effect definitions.

All sprites live in one 128x128 atlas (textures/particle/epf_atlas.png). Effects are
deliberately cheap: instant emitters, short lifetimes, low counts. Telegraph decals
lie flat on the ground (emitter_transform_xz) and electric arcs are single stretched
quads aligned to their segment (lookat_direction), so a whole bolt costs a handful
of particles.

Script-spawned effects read Molang variables set through MolangVariableMap:
    variable.color (setColorRGB)  -> tint
    variable.radius / variable.life / variable.size
    variable.dir   (setVector3)   -> segment direction * length for arcs
"""
from __future__ import annotations

import math
import random

from PIL import Image, ImageDraw, ImageFilter

ATLAS = 128
CELLS = {  # name -> (u, v, w, h)
    "spark": (0, 0, 16, 16), "star": (16, 0, 16, 16), "ring16": (32, 0, 16, 16), "glow": (48, 0, 16, 16),
    "shard1": (64, 0, 16, 16), "shard2": (80, 0, 16, 16), "shard3": (96, 0, 16, 16), "gear": (112, 0, 16, 16),
    "paper": (0, 16, 16, 16), "ink": (16, 16, 16, 16), "smoke": (32, 16, 16, 16), "petal": (48, 16, 16, 16),
    "bolt": (64, 16, 16, 16), "streak": (80, 16, 16, 16), "dot": (96, 16, 16, 16), "chevron": (112, 16, 16, 16),
    "ember": (0, 32, 16, 16), "lily": (16, 32, 16, 16), "cross": (32, 32, 16, 16), "dust": (48, 32, 16, 16),
    "ring": (0, 64, 64, 64), "disc": (64, 64, 64, 64),
}


def _soft(d, r):
    return max(0.0, 1.0 - d / r)


def atlas() -> Image.Image:
    img = Image.new("RGBA", (ATLAS, ATLAS), (0, 0, 0, 0))
    px = img.load()
    rng = random.Random(7)

    def cell(name):
        u, v, w, h = CELLS[name]
        return u, v, w, h

    def put(name, fn):
        u, v, w, h = cell(name)
        for y in range(h):
            for x in range(w):
                c = fn(x + 0.5, y + 0.5, w, h)
                if c:
                    px[u + x, v + y] = c

    put("spark", lambda x, y, w, h: (255, 255, 255, int(255 * _soft(math.hypot(x - 8, y - 8), 7.5) ** 1.6)))

    def star(x, y, w, h):
        dx, dy = abs(x - 8), abs(y - 8)
        a = max(_soft(dx, 1.4) * _soft(dy, 7.5), _soft(dy, 1.4) * _soft(dx, 7.5), _soft(math.hypot(dx, dy), 3.2))
        return (255, 255, 255, int(255 * min(1, a * 1.3)))
    put("star", star)
    put("ring16", lambda x, y, w, h: (255, 255, 255, int(255 * _soft(abs(math.hypot(x - 8, y - 8) - 6.2), 1.4))))
    put("glow", lambda x, y, w, h: (255, 255, 255, int(255 * _soft(math.hypot(x - 8, y - 8), 8) ** 2.2)))
    for i, nm in enumerate(("shard1", "shard2", "shard3")):
        pts = [[(3, 2), (13, 6), (7, 14)], [(8, 1), (12, 13), (4, 10)], [(2, 8), (14, 3), (10, 13)]][i]
        u, v, w, h = cell(nm)
        sub = Image.new("RGBA", (16, 16), (0, 0, 0, 0))
        d = ImageDraw.Draw(sub)
        d.polygon(pts, fill=(235, 248, 255, 200), outline=(255, 255, 255, 255))
        img.paste(sub, (u, v), sub)
    # gear
    u, v, w, h = cell("gear")
    for y in range(16):
        for x in range(16):
            dx, dy = x + 0.5 - 8, y + 0.5 - 8
            r = math.hypot(dx, dy)
            ang = math.atan2(dy, dx)
            outer = 6.4 + (1.4 if math.cos(ang * 8) > 0.2 else 0)
            if 2.0 < r < outer:
                px[u + x, v + y] = (255, 255, 255, 255)
    # paper fragment with ink lines
    u, v, w, h = cell("paper")
    for y in range(3, 13):
        for x in range(2, 14):
            c = (240, 226, 190, 255)
            if y in (5, 8, 11) and 4 <= x <= 12:
                c = (120, 84, 46, 255)
            px[u + x, v + y] = c
    put("ink", lambda x, y, w, h: (255, 255, 255, int(255 * min(1, _soft(math.hypot(x - 8, y - 8), 6.5 + math.sin(
        math.atan2(y - 8, x - 8) * 5) * 1.2) * 2.5))))
    put("smoke", lambda x, y, w, h: (255, 255, 255, int(200 * _soft(math.hypot(x - 8, y - 8), 7.8) ** 1.3)))

    def petal(x, y, w, h):
        dx, dy = (x - 8) / 3.2, (y - 8) / 6.5
        return (255, 255, 255, 255) if dx * dx + dy * dy < 1 else None
    put("petal", petal)
    # jagged bolt segment (vertical), bright core with soft halo
    u, v, w, h = cell("bolt")
    xs = [8 + rng.uniform(-2.5, 2.5) for _ in range(17)]
    for y in range(16):
        cx = xs[y] + (xs[y + 1] - xs[y]) * 0.5
        for x in range(16):
            dd = abs(x + 0.5 - cx)
            a = 1.0 if dd < 0.9 else _soft(dd - 0.9, 3.2) * 0.55
            if a > 0.02:
                px[u + x, v + y] = (255, 255, 255, int(255 * a))
    put("streak", lambda x, y, w, h: (255, 255, 255, int(255 * _soft(abs(x - 8), 3) * (1 - abs(y - 8) / 8) ** 0.5)))
    put("dot", lambda x, y, w, h: (255, 255, 255, 255) if math.hypot(x - 8, y - 8) < 5 else None)

    def chevron(x, y, w, h):
        d = abs((y - 4) - abs(x - 8) * 0.9)
        return (255, 255, 255, int(255 * _soft(d, 2.0))) if 2 < y < 14 else None
    put("chevron", chevron)
    put("ember", lambda x, y, w, h: (255, 255, 255, int(255 * _soft(math.hypot(x - 8, (y - 8) * 0.7), 4.5))))

    def lily(x, y, w, h):
        dx, dy = x - 8, y - 8
        if abs(dx) < 1.4 and -6 < dy < 6:
            return (255, 255, 255, 255)
        for sx in (-1, 1):
            ex, ey = (dx - sx * 3.5) / 2.2, (dy + 1.5) / 4.0
            if ex * ex + ey * ey < 1:
                return (255, 255, 255, 255)
        if abs(dy - 2) < 1 and abs(dx) < 5:
            return (255, 255, 255, 255)
        return None
    put("lily", lily)
    put("cross", lambda x, y, w, h: (255, 255, 255, 255) if (abs(x - 8) < 1.5 or abs(y - 8) < 1.5) and math.hypot(
        x - 8, y - 8) < 7 else None)
    put("dust", lambda x, y, w, h: (255, 255, 255, int(255 * _soft(math.hypot(x - 8, y - 8), 6.5))) if rng.random() < 0.8
        else None)
    # big ring + soft disc for telegraphs (crisp at large sizes)
    u, v, w, h = cell("ring")
    for y in range(64):
        for x in range(64):
            r = math.hypot(x + 0.5 - 32, y + 0.5 - 32)
            a = _soft(abs(r - 30.0), 1.8)
            inner = _soft(abs(r - 26.0), 0.9) * 0.45 if int(math.degrees(math.atan2(y - 32, x - 32)) // 15) % 2 == 0 else 0
            a = max(a, inner)
            if a > 0.02:
                px[u + x, v + y] = (255, 255, 255, int(255 * a))
    u, v, w, h = cell("disc")
    for y in range(64):
        for x in range(64):
            r = math.hypot(x + 0.5 - 32, y + 0.5 - 32) / 31.0
            if r <= 1:
                a = 0.35 + 0.65 * r ** 3
                px[u + x, v + y] = (255, 255, 255, int(255 * a * (1 if r < 0.97 else (1 - r) / 0.03)))
    return img


def uv(name, flip_random=None):
    u, v, w, h = CELLS[name]
    return {"texture_width": ATLAS, "texture_height": ATLAS, "uv": [u, v], "uv_size": [w, h]}


def effect(ident, comps, material="particles_add"):
    return {
        "format_version": "1.10.0",
        "particle_effect": {
            "description": {"identifier": ident,
                            "basic_render_parameters": {"material": material, "texture": "textures/particle/epf_atlas"}},
            "components": comps,
        },
    }


AGE = "variable.particle_age / variable.particle_lifetime"
COL = ["variable.color.r", "variable.color.g", "variable.color.b"]


def instant(n):
    return {"minecraft:emitter_rate_instant": {"num_particles": n},
            "minecraft:emitter_lifetime_once": {"active_time": 0.05}}


def life(expr):
    return {"minecraft:particle_lifetime_expression": {"max_lifetime": expr}}


def billboard(size, sprite, mode="lookat_xyz", direction=None, extra=None):
    b = {"size": size, "facing_camera_mode": mode, "uv": uv(sprite)}
    if direction is not None:
        b["direction"] = direction
    if extra:
        b.update(extra)
    return {"minecraft:particle_appearance_billboard": b}


def tint(rgba):
    return {"minecraft:particle_appearance_tinting": {"color": rgba}}


def motion(acc=(0, 0, 0), drag=0.0):
    return {"minecraft:particle_motion_dynamic": {"linear_acceleration": list(acc), "linear_drag_coefficient": drag}}


def merge(*ds):
    out = {}
    for d in ds:
        out.update(d)
    return out


def effects() -> dict:
    E = {}
    # ------------------------------------------------------------- telegraphs (ground decals)
    E["epf:tg_ring"] = effect("epf:tg_ring", merge(
        instant(1), {"minecraft:emitter_shape_point": {}}, life("variable.life"),
        {"minecraft:particle_initial_speed": 0},
        billboard(["variable.radius", "variable.radius"], "ring", "emitter_transform_xz"),
        tint(COL + [f"(0.55 + math.sin(variable.particle_age * 900) * 0.25) * math.min(1, (1 - {AGE}) * 6)"])),
        "particles_blend")
    E["epf:tg_fill"] = effect("epf:tg_fill", merge(
        instant(1), {"minecraft:emitter_shape_point": {}}, life("variable.life"),
        {"minecraft:particle_initial_speed": 0},
        billboard([f"variable.radius * math.min(1, {AGE} * 1.02)", f"variable.radius * math.min(1, {AGE} * 1.02)"],
                  "disc", "emitter_transform_xz"),
        tint(COL + [f"0.18 + {AGE} * 0.32"])), "particles_blend")
    E["epf:tg_dot"] = effect("epf:tg_dot", merge(
        instant(1), {"minecraft:emitter_shape_point": {}}, life("variable.life"),
        {"minecraft:particle_initial_speed": 0},
        billboard(["variable.size", "variable.size"], "dot", "emitter_transform_xz"),
        tint(COL + [f"(0.6 + math.sin(variable.particle_age * 1100) * 0.3) * math.min(1, (1 - {AGE}) * 5)"])),
        "particles_blend")
    E["epf:shockwave"] = effect("epf:shockwave", merge(
        instant(1), {"minecraft:emitter_shape_point": {}}, life("variable.life"),
        {"minecraft:particle_initial_speed": 0},
        billboard([f"variable.radius * {AGE}", f"variable.radius * {AGE}"], "ring", "emitter_transform_xz"),
        tint(COL + [f"1 - {AGE}"])))
    # ------------------------------------------------------------- electric arc segment (one quad per segment)
    E["epf:arc"] = effect("epf:arc", merge(
        instant(1), {"minecraft:emitter_shape_point": {}}, life("variable.life"),
        {"minecraft:particle_initial_speed": 0},
        billboard(["variable.size", "variable.len * 0.5"], "bolt", "lookat_direction",
                  {"mode": "custom", "custom_direction": ["variable.dir.x", "variable.dir.y", "variable.dir.z"]}),
        tint(COL + [f"1 - {AGE} * 0.7"])))
    E["epf:beam"] = effect("epf:beam", merge(
        instant(1), {"minecraft:emitter_shape_point": {}}, life("variable.life"),
        {"minecraft:particle_initial_speed": 0},
        billboard([f"variable.size * (1 - {AGE} * 0.6)", "variable.len * 0.5"], "streak", "lookat_direction",
                  {"mode": "custom", "custom_direction": [0, 1, 0]}),
        tint(COL + [f"1 - {AGE}"])))
    # ------------------------------------------------------------- bursts
    E["epf:sparks"] = effect("epf:sparks", merge(
        instant("variable.count"), {"minecraft:emitter_shape_sphere": {"radius": 0.15, "direction": "outwards"}},
        life("0.25 + variable.particle_random_1 * 0.3"),
        {"minecraft:particle_initial_speed": "variable.speed * (0.6 + variable.particle_random_2 * 0.6)"},
        motion((0, -9, 0), 2.2),
        {"minecraft:particle_motion_collision": {"coefficient_of_restitution": 0.4, "collision_radius": 0.05,
                                                 "collision_drag": 4}},
        billboard(["0.06", "0.06 + math.min(0.25, variable.particle_speed * 0.03)"], "streak", "lookat_direction",
                  {"mode": "derive_from_velocity"}),
        tint(COL + [f"1 - {AGE} * 0.5"])))
    E["epf:glass"] = effect("epf:glass", merge(
        instant(14), {"minecraft:emitter_shape_sphere": {"radius": 0.25, "direction": "outwards"}},
        life("0.6 + variable.particle_random_1 * 0.5"),
        {"minecraft:particle_initial_speed": "2.5 + variable.particle_random_2 * 3"},
        {"minecraft:particle_initial_spin": {"rotation": "variable.particle_random_3 * 360",
                                             "rotation_rate": "(variable.particle_random_4 - 0.5) * 1400"}},
        motion((0, -14, 0), 1.0),
        {"minecraft:particle_motion_collision": {"coefficient_of_restitution": 0.25, "collision_radius": 0.05,
                                                 "collision_drag": 6}},
        {"minecraft:particle_appearance_billboard": {
            "size": ["0.07 + variable.particle_random_1 * 0.06", "0.07 + variable.particle_random_1 * 0.06"],
            "facing_camera_mode": "rotate_xyz",
            "uv": {"texture_width": ATLAS, "texture_height": ATLAS,
                   "uv": ["64 + math.floor(variable.particle_random_2 * 2.99) * 16", 0], "uv_size": [16, 16]}}},
        tint([0.9, 0.97, 1.0, f"1 - {AGE} * 0.6"])), "particles_blend")
    E["epf:flash"] = effect("epf:flash", merge(
        instant(1), {"minecraft:emitter_shape_point": {}}, life("variable.life"),
        {"minecraft:particle_initial_speed": 0},
        billboard([f"variable.size * (0.6 + {AGE} * 0.6)", f"variable.size * (0.6 + {AGE} * 0.6)"], "glow"),
        tint(COL + [f"1 - {AGE}"])))
    E["epf:gears"] = effect("epf:gears", merge(
        instant(8), {"minecraft:emitter_shape_sphere": {"radius": 0.3, "direction": "outwards"}},
        life("0.9 + variable.particle_random_1 * 0.6"),
        {"minecraft:particle_initial_speed": "2 + variable.particle_random_2 * 3"},
        {"minecraft:particle_initial_spin": {"rotation": "variable.particle_random_3 * 360",
                                             "rotation_rate": "(variable.particle_random_4 - 0.5) * 900"}},
        motion((0, -11, 0), 0.6),
        {"minecraft:particle_motion_collision": {"coefficient_of_restitution": 0.35, "collision_radius": 0.08,
                                                 "collision_drag": 5}},
        billboard(["0.09 + variable.particle_random_1 * 0.08", "0.09 + variable.particle_random_1 * 0.08"], "gear",
                  "rotate_xyz"),
        tint([0.95, 0.75, 0.35, 1.0])), "particles_alpha")
    E["epf:dust"] = effect("epf:dust", merge(
        instant(18), {"minecraft:emitter_shape_disc": {"radius": "variable.radius * 0.3", "direction": "outwards",
                                                       "plane_normal": "y"}},
        life("0.6 + variable.particle_random_1 * 0.5"),
        {"minecraft:particle_initial_speed": "3 + variable.particle_random_2 * 4"},
        motion((0, 1.5, 0), 4.0),
        billboard([f"0.18 + {AGE} * 0.3", f"0.18 + {AGE} * 0.3"], "smoke"),
        tint([0.55, 0.47, 0.38, f"0.8 * (1 - {AGE})"])), "particles_alpha")
    # ------------------------------------------------------------- ambience / mechanics
    E["epf:steam"] = effect("epf:steam", merge(
        instant(6), {"minecraft:emitter_shape_sphere": {"radius": 0.1, "direction": "outwards"}},
        life("0.6 + variable.particle_random_1 * 0.4"),
        {"minecraft:particle_initial_speed": "1.2 + variable.particle_random_2"},
        motion((0, 2.2, 0), 2.6),
        billboard([f"0.08 + {AGE} * 0.32", f"0.08 + {AGE} * 0.32"], "smoke"),
        tint([0.95, 0.95, 0.95, f"0.7 * (1 - {AGE})"])), "particles_alpha")
    E["epf:ink"] = effect("epf:ink", merge(
        instant(4), {"minecraft:emitter_shape_sphere": {"radius": 0.12, "direction": "outwards"}},
        life("0.7 + variable.particle_random_1 * 0.4"),
        {"minecraft:particle_initial_speed": 0.4}, motion((0, -0.4, 0), 2),
        billboard([f"0.06 + {AGE} * 0.05", f"0.06 + {AGE} * 0.05"], "ink"),
        tint([1.0, 0.82, 0.32, f"1 - {AGE}"])))
    E["epf:paper"] = effect("epf:paper", merge(
        instant("variable.count"), {"minecraft:emitter_shape_sphere": {"radius": "variable.radius",
                                                                       "direction": "outwards"}},
        life("1.4 + variable.particle_random_1 * 1.0"),
        {"minecraft:particle_initial_speed": "1 + variable.particle_random_2 * 1.5"},
        {"minecraft:particle_initial_spin": {"rotation": "variable.particle_random_3 * 360",
                                             "rotation_rate": "(variable.particle_random_4 - 0.5) * 400"}},
        {"minecraft:particle_motion_dynamic": {
            "linear_acceleration": ["math.sin(variable.particle_age * 300 + variable.particle_random_1 * 360) * 3",
                                    "variable.rise", "math.cos(variable.particle_age * 260) * 3"],
            "linear_drag_coefficient": 1.8}},
        billboard(["0.16", "0.16"], "paper", "rotate_xyz"),
        tint([1, 1, 1, f"math.min(1, (1 - {AGE}) * 3)"])), "particles_alpha")
    E["epf:gold"] = effect("epf:gold", merge(
        instant("variable.count"), {"minecraft:emitter_shape_sphere": {"radius": "variable.radius",
                                                                       "direction": "outwards"}},
        life("0.6 + variable.particle_random_1 * 0.8"),
        {"minecraft:particle_initial_speed": "0.3 + variable.particle_random_2"}, motion((0, 0.8, 0), 1.5),
        billboard([f"0.06 * (1 - {AGE} * 0.5)", f"0.06 * (1 - {AGE} * 0.5)"], "star"),
        tint([1.0, 0.85, 0.35, f"1 - {AGE}"])))
    E["epf:ember"] = effect("epf:ember", merge(
        instant("variable.count"), {"minecraft:emitter_shape_sphere": {"radius": "variable.radius",
                                                                       "direction": "outwards"}},
        life("0.8 + variable.particle_random_1 * 0.8"),
        {"minecraft:particle_initial_speed": "0.5 + variable.particle_random_2"}, motion((0, 2.4, 0), 1.2),
        billboard([f"0.05 * (1 - {AGE} * 0.6)", f"0.05 * (1 - {AGE} * 0.6)"], "ember"),
        tint([1.0, f"0.75 - {AGE} * 0.4", 0.25, f"1 - {AGE}"])))
    E["epf:petals"] = effect("epf:petals", merge(
        instant(22), {"minecraft:emitter_shape_sphere": {"radius": 0.4, "direction": "outwards"}},
        life("1.2 + variable.particle_random_1 * 0.8"),
        {"minecraft:particle_initial_speed": "3 + variable.particle_random_2 * 3"},
        {"minecraft:particle_initial_spin": {"rotation": "variable.particle_random_3 * 360",
                                             "rotation_rate": "(variable.particle_random_4 - 0.5) * 500"}},
        motion((0, -1.2, 0), 2.0),
        {"minecraft:particle_appearance_billboard": {
            "size": [0.12, 0.12], "facing_camera_mode": "rotate_xyz",
            "uv": {"texture_width": ATLAS, "texture_height": ATLAS,
                   "uv": ["48 - math.floor(variable.particle_random_2 * 1.99) * 32",
                          "16 + math.floor(variable.particle_random_2 * 1.99) * 16"], "uv_size": [16, 16]}}},
        tint([1.0, 0.86, 0.38, f"1 - {AGE} * 0.8"])), "particles_alpha")
    E["epf:smoke"] = effect("epf:smoke", merge(
        instant("variable.count"), {"minecraft:emitter_shape_sphere": {"radius": "variable.radius",
                                                                       "direction": "outwards"}},
        life("0.9 + variable.particle_random_1 * 0.6"),
        {"minecraft:particle_initial_speed": "0.6 + variable.particle_random_2"}, motion((0, 1.4, 0), 1.8),
        billboard([f"0.25 + {AGE} * 0.5", f"0.25 + {AGE} * 0.5"], "smoke"),
        tint([0.18, 0.17, 0.17, f"0.75 * (1 - {AGE})"])), "particles_alpha")
    E["epf:wind"] = effect("epf:wind", merge(
        instant(10), {"minecraft:emitter_shape_disc": {"radius": 0.6, "direction": "outwards", "plane_normal": "y"}},
        life("0.45 + variable.particle_random_1 * 0.3"),
        {"minecraft:particle_initial_speed": "6 + variable.particle_random_2 * 4"}, motion((0, 0.5, 0), 3.0),
        billboard(["0.04", "0.3"], "streak", "lookat_direction", {"mode": "derive_from_velocity"}),
        tint([1, 1, 1, f"0.6 * (1 - {AGE})"])))
    E["epf:crackle"] = effect("epf:crackle", merge(
        instant(3), {"minecraft:emitter_shape_sphere": {"radius": 0.25}}, life("0.1 + variable.particle_random_1 * 0.12"),
        {"minecraft:particle_initial_speed": 0},
        billboard(["0.05 + variable.particle_random_2 * 0.08", "0.05 + variable.particle_random_2 * 0.08"], "star"),
        tint(COL + [1.0])))
    E["epf:afterimage"] = effect("epf:afterimage", merge(
        instant(1), {"minecraft:emitter_shape_point": {}}, life("0.35"), {"minecraft:particle_initial_speed": 0},
        billboard([f"0.5 * (1 - {AGE} * 0.4)", "1.05"], "streak", "lookat_y"),
        tint(COL + [f"0.55 * (1 - {AGE})"])))
    # ------------------------------------------------------------- fixed-colour effects used by client animations
    E["epf:anim_steam"] = effect("epf:anim_steam", E["epf:steam"]["particle_effect"]["components"], "particles_alpha")
    E["epf:anim_spark"] = effect("epf:anim_spark", merge(
        instant(6), {"minecraft:emitter_shape_sphere": {"radius": 0.1, "direction": "outwards"}},
        life("0.15 + variable.particle_random_1 * 0.2"),
        {"minecraft:particle_initial_speed": "3 + variable.particle_random_2 * 3"}, motion((0, -8, 0), 2),
        billboard(["0.04", "0.04 + math.min(0.2, variable.particle_speed * 0.03)"], "streak", "lookat_direction",
                  {"mode": "derive_from_velocity"}),
        tint([0.65, 0.92, 1.0, f"1 - {AGE} * 0.5"])))
    E["epf:anim_glow"] = effect("epf:anim_glow", merge(
        instant(1), {"minecraft:emitter_shape_point": {}}, life("0.35"), {"minecraft:particle_initial_speed": 0},
        billboard([f"0.35 + {AGE} * 0.3", f"0.35 + {AGE} * 0.3"], "glow"),
        tint([1.0, 0.86, 0.5, f"1 - {AGE}"])))
    for k in ("epf:anim_steam",):
        E[k]["particle_effect"]["description"]["identifier"] = k
    return E


# short names used inside client animations -> particle identifiers
ANIM_PARTICLES = {"steam": "epf:anim_steam", "ink": "epf:ink", "spark": "epf:anim_spark", "bulb_glow": "epf:anim_glow",
                  "petals": "epf:petals"}
