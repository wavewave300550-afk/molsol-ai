"""
Animations for summoned machines. Every machine visibly assembles (unfolds, rises,
snaps into place) and disassembles instead of popping in or out.

Each machine is driven by the synced int property `epf:state`; STATES maps a state
value to the animation(s) the client plays while in it. Durations exported to the
scripts live in TIMING.
"""
from __future__ import annotations

from anim_dsl import Anim, add, pose

T = "query.life_time"
D = "query.modified_distance_moved"
SPD = "math.clamp(query.modified_move_speed, 0, 1)"


def A(entity, name, length, loop=False):
    return Anim(f"animation.epf.{entity}.{name}", length, loop=loop)


ANIMS = {}
STATES = {}
TIMING = {}


def reg(entity, short, anim):
    ANIMS.setdefault(entity, {})[short] = anim
    return anim


# ============================================================================ mechanical lion
L_REST = {}
L_SCATTER = {"leg_fr": (-80, 0, -60), "leg_fl": (-80, 0, 60), "leg_br": (80, 0, -60), "leg_bl": (80, 0, 60),
             "shin_fr": (120, 0, 0), "shin_fl": (120, 0, 0), "shin_br": (-120, 0, 0), "shin_bl": (-120, 0, 0),
             "neck": (60, 0, 0), "head": (40, 0, 0), "tail_1": (-60, 0, 0), "tail_2": (-60, 0, 0),
             "root.p": (0, -9, 0), "body": (0, 0, 0), "mane": (0, 0, 180)}
a = reg("mech_lion", "assemble", A("mech_lion", "assemble", 1.8))
a.key(0, L_SCATTER)
a.key(0.5, pose(L_SCATTER, leg_fr=(0, 0, 0), shin_fr=(0, 0, 0), leg_fl=(0, 0, 0), shin_fl=(0, 0, 0),
                **{"root.p": (0, -5, 0)}), "back")
a.key(0.8, pose(L_SCATTER, leg_fr=(0, 0, 0), shin_fr=(0, 0, 0), leg_fl=(0, 0, 0), shin_fl=(0, 0, 0), leg_br=(0, 0, 0),
                shin_br=(0, 0, 0), leg_bl=(0, 0, 0), shin_bl=(0, 0, 0), **{"root.p": (0, 0, 0)}), "back")
a.key(1.15, {"neck": (-10, 0, 0), "head": (-25, 0, 0), "tail_1": (-30, 0, 0), "tail_2": (-20, 0, 0),
             "mane": (0, 0, 0), "jaw": (30, 0, 0)}, "back")
a.key(1.5, {"head": (-10, 0, 0), "jaw": (35, 0, 0), "tail_1": (-20, 0, 0)}, "lin").key(1.8, L_REST, "smooth")
a.sound(0.1, "assemble").sound(0.5, "click").sound(0.8, "click").sound(1.15, "roar").particle(1.15, "steam", "mouth")
idle = reg("mech_lion", "idle", A("mech_lion", "idle", 2.0, loop=True))
idle.expr("tail_1", "rotation", [f"-20 + math.sin({T} * 80) * 6", f"math.sin({T} * 60) * 12", 0])
idle.expr("tail_2", "rotation", [f"10 + math.sin({T} * 80 - 40) * 8", f"math.sin({T} * 60 - 40) * 16", 0])
idle.expr("tail_3", "rotation", [0, f"{T} * 90", 0])
idle.expr("head", "rotation", ["query.target_x_rotation * 0.5", "query.target_y_rotation * 0.6", 0])
idle.expr("body", "position", [0, f"math.sin({T} * 120) * 0.25", 0])
idle.expr("jaw", "rotation", [f"math.max(0, math.sin({T} * 50)) * 6", 0, 0])
walk = reg("mech_lion", "walk", A("mech_lion", "walk", 1.0, loop=True))
w = f"({D} * 26)"
walk.expr("leg_fr", "rotation", [f"math.cos({w}) * 34 * {SPD}", 0, 0])
walk.expr("leg_bl", "rotation", [f"math.cos({w}) * 34 * {SPD}", 0, 0])
walk.expr("leg_fl", "rotation", [f"-math.cos({w}) * 34 * {SPD}", 0, 0])
walk.expr("leg_br", "rotation", [f"-math.cos({w}) * 34 * {SPD}", 0, 0])
walk.expr("shin_fr", "rotation", [f"math.max(0, math.sin({w})) * 30 * {SPD}", 0, 0])
walk.expr("shin_fl", "rotation", [f"math.max(0, -math.sin({w})) * 30 * {SPD}", 0, 0])
walk.expr("neck", "rotation", [f"math.sin({w} * 2) * 3 * {SPD}", 0, 0])
walk.expr("root", "position", [0, f"math.abs(math.sin({w})) * 0.8 * {SPD}", 0])
crouch = {"root.p": (0, -3.5, 0), "body": (-6, 0, 0), "leg_fr": (-30, 0, 0), "leg_fl": (-30, 0, 0),
          "shin_fr": (50, 0, 0), "shin_fl": (50, 0, 0), "leg_br": (-40, 0, 0), "leg_bl": (-40, 0, 0),
          "shin_br": (70, 0, 0), "shin_bl": (70, 0, 0), "neck": (20, 0, 0), "head": (-20, 0, 0),
          "tail_1": (-40, 0, 0), "jaw": (20, 0, 0)}
a = reg("mech_lion", "pounce_wind", A("mech_lion", "pounce_wind", 0.6))
a.key(0, L_REST).key(0.35, crouch, "smooth")
for i, t in enumerate((0.42, 0.5, 0.6)):
    a.key(t, pose(crouch, body=(-6, 0, 4 if i % 2 == 0 else -4), tail_1=(-40, 20 if i % 2 == 0 else -20, 0)), "lin")
a.sound(0.1, "growl")
leap = {"body": (-20, 0, 0), "leg_fr": (-80, 0, 0), "leg_fl": (-80, 0, 0), "shin_fr": (-10, 0, 0),
        "shin_fl": (-10, 0, 0), "leg_br": (70, 0, 0), "leg_bl": (70, 0, 0), "neck": (-10, 0, 0),
        "head": (-10, 0, 0), "jaw": (45, 0, 0), "tail_1": (10, 0, 0), "root.p": (0, 2, 0)}
a = reg("mech_lion", "pounce", A("mech_lion", "pounce", 0.7))
a.key(0, crouch).key(0.12, leap, "snap").key(0.4, leap, "lin").key(0.5, pose(L_REST, body=(10, 0, 0), jaw=(10, 0, 0)),
                                                                     "snap")
a.key(0.7, L_REST, "smooth")
a.sound(0.05, "roar")
TIMING["lion_pounce_land"] = 0.45
rear = {"body": (-28, 0, 0), "root.p": (0, 2, 3), "leg_fr": (-110, 0, -10), "shin_fr": (-40, 0, 0),
        "leg_fl": (-60, 0, 10), "leg_br": (30, 0, 0), "leg_bl": (30, 0, 0), "jaw": (40, 0, 0), "head": (10, 0, 0)}
swipe = pose(rear, body=(6, 0, 0), **{"root.p": (0, -1, -2)}, leg_fr=(-40, 30, 30), shin_fr=(10, 0, 0),
             leg_fl=(-20, 0, 0))
a = reg("mech_lion", "swipe", A("mech_lion", "swipe", 0.8))
a.key(0, L_REST).key(0.28, rear, "in").key(0.38, swipe, "snap").key(0.55, swipe, "lin").key(0.8, L_REST, "smooth")
a.sound(0.25, "growl")
TIMING["lion_swipe_hit"] = 0.36
roar_p = {"body": (-12, 0, 0), "neck": (-30, 0, 0), "head": (-30, 0, 0), "jaw": (60, 0, 0),
          "chest_r": (0, 70, 0), "chest_l": (0, -70, 0), "tail_1": (-60, 0, 0), "root.p": (0, 1, 0)}
a = reg("mech_lion", "roar", A("mech_lion", "roar", 1.8))
a.key(0, L_REST).key(0.5, pose(roar_p, jaw=(10, 0, 0), head=(10, 0, 0), neck=(10, 0, 0)), "smooth")
a.key(0.75, roar_p, "back").key(1.3, roar_p, "lin").key(1.8, L_REST, "smooth")
a.sound(0.7, "roar").particle(0.75, "petals", "lilies")
TIMING["lion_roar_burst"] = 0.75
a = reg("mech_lion", "disassemble", A("mech_lion", "disassemble", 1.2))
a.key(0, L_REST).key(0.3, {"body": (10, 0, 10), "head": (30, 0, 0), "jaw": (0, 0, 0)}, "smooth")
a.key(1.2, pose(L_SCATTER, mane=(0, 0, 90)), "in")
a.sound(0.2, "clang").particle(0.3, "steam", "body")
STATES["mech_lion"] = {0: ["assemble"], 1: ["idle", "walk"], 2: ["pounce_wind"], 3: ["pounce"], 4: ["swipe"],
                       5: ["roar"], 6: ["disassemble"]}
TIMING["lion_assemble"] = 1.8
TIMING["lion_disassemble"] = 1.2

# ============================================================================ armoured chariot
PET_OPEN = {f"petal_{k}": (-118, 0, 0) for k in range(8)}
CH_HIDE = {"turret.p": (0, -16, 0), "cannons.p": (0, -6, 0), "scythes": (0, 0, 0)}
a = reg("armored_chariot", "assemble", A("armored_chariot", "assemble", 2.0))
start = pose(PET_OPEN, **CH_HIDE, **{"base.p": (0, -5, 0)})
a.key(0, start).key(0.35, pose(PET_OPEN, **CH_HIDE), "out")
mid = dict(pose(PET_OPEN, **CH_HIDE))
for k in range(8):
    nxt = dict(mid)
    nxt[f"petal_{k}"] = (0, 0, 0)
    a.key(0.45 + k * 0.1, nxt, "back")
    mid = nxt
a.key(1.35, pose(mid, **{"turret.p": (0, 0, 0)}), "back").key(1.7, pose(mid, **{"turret.p": (0, 0, 0),
                                                                                    "cannons.p": (0, 0, 0)}), "snap")
a.key(2.0, {}, "out")
a.sound(0.1, "assemble").sound(0.45, "click").sound(0.85, "click").sound(1.25, "click").sound(1.7, "piston")
roll = reg("armored_chariot", "roll", A("armored_chariot", "roll", 1.0, loop=True))
roll.expr("shell", "rotation", [0, "variable.shell_ang", 0])
roll.expr("base", "position", [0, f"math.abs(math.sin({T} * 900)) * 0.4", 0])
a = reg("armored_chariot", "fire", A("armored_chariot", "fire", 0.8))
a.key(0, {}).key(0.06, {"cannons.p": (0, 0.6, 0), "base.p": (0, 0.8, 0), "turret": (8, 0, 0)}, "snap")
a.key(0.8, {}, "out")
TIMING["chariot_fire"] = 0.05
a = reg("armored_chariot", "disassemble", A("armored_chariot", "disassemble", 1.3))
a.key(0, {}).key(0.3, {"cannons.p": (0, -6, 0)}, "smooth").key(0.9, pose(PET_OPEN, **CH_HIDE), "out")
a.key(1.3, pose(PET_OPEN, **CH_HIDE, **{"base.p": (0, -6, 0)}), "in")
a.sound(0.2, "clang")
STATES["armored_chariot"] = {0: ["assemble"], 1: ["roll"], 2: ["roll", "fire"], 3: ["disassemble"]}
TIMING["chariot_assemble"] = 2.0
TIMING["chariot_disassemble"] = 1.3

# ============================================================================ giant crossbow
CB_FOLD = {"bow_r": (0, 80, 0), "bow_l": (0, -80, 0), "carriage.p": (0, -4, 0), "stock": (20, 0, 0)}
a = reg("giant_crossbow", "assemble", A("giant_crossbow", "assemble", 1.4))
a.key(0, CB_FOLD).key(0.5, pose(CB_FOLD, **{"carriage.p": (0, 0, 0)}, stock=(0, 0, 0)), "back")
a.key(1.0, {"bow_r": (0, -8, 0), "bow_l": (0, 8, 0)}, "back").key(1.4, {}, "smooth")
a.sound(0.1, "assemble").sound(0.95, "creak")
aim = reg("giant_crossbow", "aim", A("giant_crossbow", "aim", 2.0, loop=True))
aim.expr("stock", "rotation", [f"query.target_x_rotation * 0.4 + math.sin({T} * 70) * 1.2", 0, 0])
a = reg("giant_crossbow", "fire", A("giant_crossbow", "fire", 1.4))
a.key(0, {}).key(0.05, {"bow_r": (0, -22, 0), "bow_l": (0, 22, 0), "stock": (-6, 0, 0), "bolt.p": (0, 0, -40)}, "snap")
a.key(0.08, {"bow_r": (0, -22, 0), "bow_l": (0, 22, 0), "stock": (-6, 0, 0), "bolt.p": (0, 0, -40)}, "lin")
for i, t in enumerate((0.16, 0.24, 0.32, 0.42)):
    amp = 12 - i * 3
    a.key(t, {"bow_r": (0, amp if i % 2 == 0 else -amp, 0), "bow_l": (0, -amp if i % 2 == 0 else amp, 0),
              "bolt.p": (0, 0, -40)}, "smooth")
a.key(0.8, {"bolt.p": (0, -6, 4)}, "out").key(1.4, {}, "smooth")
a.sound(0.0, "twang").sound(0.85, "creak")
TIMING["crossbow_fire"] = 0.05
a = reg("giant_crossbow", "disassemble", A("giant_crossbow", "disassemble", 1.0))
a.key(0, {}).key(0.6, pose(CB_FOLD), "smooth").key(1.0, pose(CB_FOLD, **{"carriage.p": (0, -10, 0)}), "in")
STATES["giant_crossbow"] = {0: ["assemble"], 1: ["aim"], 2: ["aim", "fire"], 3: ["disassemble"]}
TIMING["crossbow_assemble"] = 1.4
TIMING["crossbow_reload"] = 1.4
TIMING["crossbow_disassemble"] = 1.0

# ============================================================================ organ gun
OG_FOLD = {"carriage.p": (0, -6, 0), "rack.p": (0, -8, 0), "rack": (90, 0, 0)}
a = reg("organ_gun", "assemble", A("organ_gun", "assemble", 1.4))
a.key(0, OG_FOLD).key(0.6, pose(OG_FOLD, **{"carriage.p": (0, 0, 0)}), "back")
a.key(1.1, {"rack": (-20, 0, 0)}, "back").key(1.4, {}, "smooth")
a.sound(0.1, "assemble").sound(1.0, "click")
idle = reg("organ_gun", "idle", A("organ_gun", "idle", 1.0, loop=True))
idle.expr("carriage", "position", [0, f"math.sin({T} * 200) * 0.1", 0])
for idx, (r0, r1) in enumerate(((0, 120), (120, 240), (240, 360))):
    nm = "fire_" + "abc"[idx]
    a = reg("organ_gun", nm, A("organ_gun", nm, 1.2))
    a.key(0, {"rack": (r0, 0, 0)}).key(0.05, {"rack": (r0 - 6, 0, 0), "carriage.p": (0, 0, 1.2)}, "snap")
    a.key(0.35, {"rack": (r0, 0, 0)}, "out").key(0.75, {"rack": (r1, 0, 0)}, "back")
    if r1 == 360:
        a.key(0.755, {"rack": (0, 0, 0)}, "cut").key(1.2, {"rack": (0, 0, 0)}, "lin")
    else:
        a.key(1.2, {"rack": (r1, 0, 0)}, "lin")
    a.sound(0.4, "click")
STATES["organ_gun"] = {0: ["assemble"], 1: ["idle"], 2: ["fire_a"], 3: ["fire_b"], 4: ["fire_c"], 5: ["disassemble"]}
a = reg("organ_gun", "disassemble", A("organ_gun", "disassemble", 1.0))
a.key(0, {}).key(1.0, pose(OG_FOLD, **{"carriage.p": (0, -12, 0)}), "in")
TIMING["organ_assemble"] = 1.4
TIMING["organ_fire"] = 0.05
TIMING["organ_cycle"] = 1.2
TIMING["organ_disassemble"] = 1.0

# ============================================================================ blueprint sheet
a = reg("blueprint", "appear", A("blueprint", "appear", 0.8))
a.key(0, {"sheet_b": (178, 0, 0), "sheet_t": (0, 360, 0), "root.p": (0, -6, 0)})
a.key(0.5, {"sheet_b": (30, 0, 0), "sheet_t": (0, 20, 0)}, "out").key(0.8, {}, "back")
a.sound(0.0, "paper")
flt = reg("blueprint", "float", A("blueprint", "float", 2.0, loop=True))
flt.expr("sheet_t", "rotation", [f"math.sin({T} * 90) * 6", f"math.sin({T} * 50) * 10", f"math.sin({T} * 70) * 4"])
flt.expr("sheet_b", "rotation", [f"math.sin({T} * 120 - 60) * 10", 0, 0])
flt.expr("root", "position", [0, f"math.sin({T} * 80) * 1.2", 0])
a = reg("blueprint", "fold", A("blueprint", "fold", 0.8))
a.key(0, {}).key(0.35, {"sheet_b": (-170, 0, 0)}, "smooth").key(0.8, {"sheet_b": (-170, 0, 0), "sheet_t": (0, 720, 0),
                                                                     "root.p": (0, 4, 0)}, "in")
a.sound(0.0, "paper")
STATES["blueprint"] = {0: ["appear"], 1: ["float"], 2: ["fold"]}
TIMING["blueprint_appear"] = 0.8
TIMING["blueprint_fold"] = 0.8

# ============================================================================ great gear
spin = reg("great_gear", "spin", A("great_gear", "spin", 1.0, loop=True))
spin.expr("gear", "rotation", [f"math.sin({T} * 300) * variable.wobble", f"{T} * 140", 0])
a = reg("great_gear", "impact", A("great_gear", "impact", 1.6))
a.key(0, {}).key(0.08, {"gear.p": (0, -3, 0), "gear": (4, 0, 2)}, "snap").key(0.3, {"gear": (-2, 0, -1)}, "smooth")
a.key(1.0, {"gear.p": (0, -2, 0)}, "smooth").key(1.6, {"gear.p": (0, -40, 0)}, "in")
STATES["great_gear"] = {0: ["spin"], 1: ["impact"]}
TIMING["gear_sink"] = 1.6

# ============================================================================ generator (The Last Light)
GEN_START = {"cabinet.p": (0, -30, 0), "lid.p": (0, 14, 0), "front": (-90, 0, 0), "coil.p": (-8, 0, 0),
             "cables_l": (0, 0, -90), "cables_r": (0, 0, 90), "base.p": (0, -4, 0)}
a = reg("generator", "assemble", A("generator", "assemble", 2.2))
a.key(0, GEN_START).key(0.3, pose(GEN_START, **{"base.p": (0, 0, 0)}), "out")
a.key(1.0, pose(GEN_START, **{"base.p": (0, 0, 0), "cabinet.p": (0, 0, 0)}), "back")
a.key(1.3, pose(GEN_START, **{"cabinet.p": (0, 0, 0)}, front=(0, 0, 0)), "back")
a.key(1.55, {"lid.p": (0, 0, 0), "coil.p": (-8, 0, 0), "cables_l": (0, 0, -90), "cables_r": (0, 0, 90)}, "snap")
a.key(1.9, {"needle_1": (0, 0, 120), "needle_2": (0, 0, 120), "needle_3": (0, 0, 120)}, "back")
a.key(2.2, {"needle_1": (0, 0, 60), "needle_2": (0, 0, 60), "needle_3": (0, 0, 60)}, "smooth")
a.sound(0.1, "assemble").sound(1.0, "clang").sound(1.55, "click").sound(1.9, "hum").particle(1.9, "spark", "coil_top")
ch = reg("generator", "charge", A("generator", "charge", 1.0, loop=True))
for i in range(1, 4):
    ch.expr(f"needle_{i}", "rotation", [0, 0, f"60 - query.property('epf:charge') * 40 + math.sin({T} * {900 + i * 170}) * 6"])
    ch.expr(f"lever_{i}", "rotation", [f"math.sin({T} * 240 + {i * 70}) * 10 * (query.property('epf:charge') > {i - 1})", 0, 0])
ch.expr("coil", "scale", ["1 + (query.property('epf:coils') > 0) * math.sin(query.life_time * 1600) * 0.03"])
ch.expr("cabinet", "position", [f"math.sin({T} * 1500) * 0.08 * query.property('epf:charge')", 0, 0])
a = reg("generator", "discharge", A("generator", "discharge", 1.0))
a.key(0, {}).key(0.05, {"lid.p": (0, 2.5, 0), "front": (-12, 0, 0), "cabinet.p": (0, 1, 0)}, "snap")
a.key(0.3, {"lid.p": (0, 0, 0), "front": (-4, 0, 0)}, "back").key(1.0, {}, "smooth")
a = reg("generator", "disassemble", A("generator", "disassemble", 1.4))
a.key(0, {}).key(0.4, {"front": (-90, 0, 0), "lid.p": (0, 6, 0), "cables_l": (0, 0, -90), "cables_r": (0, 0, 90)},
                 "smooth")
a.key(1.4, pose(GEN_START), "in")
a.sound(0.0, "clang")
STATES["generator"] = {0: ["assemble"], 1: ["charge"], 2: ["charge", "discharge"], 3: ["disassemble"]}
TIMING["generator_assemble"] = 2.2
TIMING["generator_disassemble"] = 1.4

# ============================================================================ electric restraint chair
CH_START = {"base.p": (0, -22, 0), "back": (-90, 0, 0), "clamp_r": (0, 0, -100), "clamp_l": (0, 0, 100),
            "crown_arm": (60, 0, 0), "leg_clamp": (80, 0, 0)}
CH_OPEN = {"clamp_r": (0, 0, -100), "clamp_l": (0, 0, 100), "crown_arm": (40, 0, 0), "leg_clamp": (80, 0, 0)}
a = reg("electric_chair", "assemble", A("electric_chair", "assemble", 1.0))
a.key(0, CH_START).key(0.45, pose(CH_START, **{"base.p": (0, 0, 0)}), "back").key(0.75, CH_OPEN, "back")
a.key(1.0, CH_OPEN, "lin")
a.sound(0.0, "assemble").sound(0.5, "click")
a = reg("electric_chair", "clamp", A("electric_chair", "clamp", 0.35))
a.key(0, CH_OPEN).key(0.2, {"crown_arm": (-4, 0, 0)}, "snap").key(0.35, {}, "smooth")
a.sound(0.0, "clamp")
act = reg("electric_chair", "active", A("electric_chair", "active", 0.5, loop=True))
act.expr("seat", "position", [f"math.sin({T} * 2200) * 0.25", f"math.abs(math.sin({T} * 1700)) * 0.3", 0])
act.expr("crown", "rotation", [0, f"math.sin({T} * 1900) * 6", 0])
act.expr("clamp_r", "rotation", [0, 0, f"math.sin({T} * 2500) * 3"])
act.expr("clamp_l", "rotation", [0, 0, f"-math.sin({T} * 2300) * 3"])
a = reg("electric_chair", "empty", A("electric_chair", "empty", 0.6))
a.key(0, CH_OPEN).key(0.12, {"crown_arm": (-4, 0, 0)}, "snap").key(0.6, {}, "smooth")
a.sound(0.0, "clamp")
a = reg("electric_chair", "release", A("electric_chair", "release", 0.8))
a.key(0, {}).key(0.15, pose(CH_OPEN, crown_arm=(70, 0, 0)), "snap").key(0.8, pose(CH_START), "in")
a = reg("electric_chair", "break", A("electric_chair", "break", 0.8))
a.key(0, {}).key(0.12, {"back": (40, 0, 20), "crown_arm": (80, 0, 0), "clamp_r": (0, 0, -140),
                        "clamp_l": (0, 0, 140), "base.p": (0, 1, 0)}, "snap")
a.key(0.8, pose(CH_START, back=(-120, 0, 30)), "in")
a.sound(0.0, "clang")
STATES["electric_chair"] = {0: ["assemble"], 1: ["clamp", "active"], 2: ["empty"], 3: ["release"], 4: ["break"]}
TIMING["chair_assemble"] = 1.0
TIMING["chair_release"] = 0.8

# ============================================================================ props
pb = reg("prop", "bulb", A("prop", "bulb", 1.0, loop=True))
pb.expr("bulb", "rotation", [f"math.sin({T} * 120) * 10", f"{T} * 60", f"math.cos({T} * 100) * 10"])
pb.expr("bulb", "scale", [f"1 + math.sin({T} * (300 + query.property('epf:charge') * 600)) * 0.05 * "
                          "query.property('epf:charge')"])
pg = reg("prop", "gear", A("prop", "gear", 1.0, loop=True))
pg.expr("gear", "rotation", [f"math.sin({T} * 200) * 20", f"{T} * 720", 0])
pc = reg("prop", "cannonball", A("prop", "cannonball", 1.0, loop=True))
pc.expr("ball", "rotation", [f"{T} * 540", f"{T} * 200", 0])
pbo = reg("prop", "bolt", A("prop", "bolt", 1.0, loop=True))
pbo.expr("bolt", "rotation", ["query.target_x_rotation", 0, f"{T} * 360"])
STATES["prop"] = None   # variant-driven, see build.py

# ============================================================================ Sovereign Coil (Lindwyrm ultimate)
CO_DOWN = {"ring.p": (0, -14, 0)}
a = reg("sovereign_coil", "rise", A("sovereign_coil", "rise", 1.2))
a.key(0, CO_DOWN).key(1.0, {"ring.p": (0, 1.2, 0)}, "back").key(1.2, {}, "smooth")
a.sound(0.0, "rise")
hold = reg("sovereign_coil", "hold", A("sovereign_coil", "hold", 1.0, loop=True))
hold.expr("ring", "position", [0, f"math.sin({T} * 200) * 0.3", 0])
tight = reg("sovereign_coil", "tighten", A("sovereign_coil", "tighten", 1.0, loop=True))
tight.expr("ring", "scale", ["1 - 0.45 * math.clamp(variable.st / 3, 0, 1)", 1, "1 - 0.45 * math.clamp(variable.st / 3, 0, 1)"])
col = reg("sovereign_coil", "collapse", A("sovereign_coil", "collapse", 0.8))
col.expr("ring", "scale", ["0.55 - 0.49 * math.clamp(variable.st / 0.6, 0, 1)", 1,
                           "0.55 - 0.49 * math.clamp(variable.st / 0.6, 0, 1)"])
sink = reg("sovereign_coil", "sink", A("sovereign_coil", "sink", 1.0))
sink.expr("ring", "scale", [0.06, 1, 0.06])
sink.expr("ring", "position", [0, "-math.clamp(variable.st / 0.9, 0, 1) * 14", 0])
turn = reg("sovereign_coil", "turn", A("sovereign_coil", "turn", 1.0, loop=True))
turn.expr("ring", "rotation", [0, f"{T} * 28", 0])
STATES["sovereign_coil"] = {0: ["rise"], 1: ["hold"], 2: ["tighten"], 3: ["collapse"], 4: ["sink"]}
TIMING["coil_rise"] = 1.2
TIMING["coil_tighten"] = 3.0
TIMING["coil_collapse"] = 0.6
TIMING["coil_sink"] = 1.0

# ============================================================================ new props
psp = reg("prop", "spear", A("prop", "spear", 1.0, loop=True))
psp.expr("spear", "rotation", ["query.target_x_rotation", 0, f"{T} * 540"])
pme = reg("prop", "meteor", A("prop", "meteor", 1.0, loop=True))
pme.expr("rock", "rotation", [f"{T} * 400", f"{T} * 250", 0])
pme.expr("core", "scale", [f"1 + math.sin({T} * 900) * 0.06"])
