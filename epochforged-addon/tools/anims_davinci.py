"""
Leonardo da Vinci - animation set.

Every action animation starts and ends in STANCE so actions chain seamlessly.
Attachment visibility/unfolding (Vitruvian rig, Aerial Screw, fist growth) is owned
by the always-on rig animation (see RIG below) and driven by the current action and
the time since it started (variable.at), so action animations never touch scale.
"""
from __future__ import annotations

from anim_dsl import Action, Anim, add, back_ramp, mirror, pose, ramp

P = "animation.epf.davinci."

# ----------------------------------------------------------------------------- poses
STANCE = {
    "root.p": (0, -0.4, 0),
    "hips": (0, 12, 0), "torso": (4, 0, 0), "chest": (2, -8, 0), "neck": (0, -2, 0), "head": (-2, -4, 0),
    "arm_r": (-6, 0, -12), "forearm_r": (-25, 0, 0), "compass": (-35, 0, 0),
    "arm_l": (-28, -10, 8), "forearm_l": (-58, 0, 0), "fingers_l": (0, 0, -35), "thumb_l": (0, 0, -20),
    "leg_r": (-12, 0, -3), "shin_r": (14, 0, 0), "leg_l": (10, 0, 4), "shin_l": (10, 0, 0),
}
BREATH = add(STANCE, chest=(-2, 0, 0), head=(-1.5, 0, 0), arm_r=(0, 0, -3), arm_l=(-3, 0, 2), root__p=(0, -0.25, 0))
FIST = {"fingers_l": (0, 0, -105), "thumb_l": (0, 0, -45)}
OPEN_HAND = {"fingers_l": (0, 0, 0), "thumb_l": (0, 0, 10)}
KNEEL = {
    "root.p": (0, -5.2, 0), "hips": (0, 5, 0), "torso": (28, 0, 0), "chest": (6, 0, 0), "head": (26, 0, 0),
    "leg_r": (-86, 0, -4), "shin_r": (88, 0, 0), "leg_l": (6, 0, 6), "shin_l": (94, 0, 0),
    "arm_r": (-18, 0, -12), "forearm_r": (-20, 0, 0), "compass": (-20, 0, 0),
    "arm_l": (-12, 0, 10), "forearm_l": (-25, 0, 0), "fingers_l": (0, 0, -20),
    "cape_r1": (-8, 0, 0), "cape_l1": (-8, 0, 0),
}
VIT = {
    "root.p": (0, 2.5, 0), "head": (-8, 0, 0), "chest": (-3, 0, 0),
    "arm_r": (0, 0, -88), "forearm_r": (0, 0, 0), "compass": (-90, 0, 0),
    "arm_l": (0, 0, 88), "forearm_l": (0, 0, 0), "fingers_l": (0, 0, -10),
    "leg_r": (0, 0, -15), "shin_r": (0, 0, 0), "leg_l": (0, 0, 15), "shin_l": (0, 0, 0),
    "cape_r1": (18, 0, -14), "cape_l1": (18, 0, 14), "cape_r2": (8, 0, -6), "cape_l2": (8, 0, 6),
}
VIT_FOLD = {"vit_arm_1": (70, 0, 60), "vit_arm_2": (70, 0, -60), "vit_arm_3": (70, 0, -60), "vit_arm_4": (70, 0, 60),
            "vit_fore_1": (0, 0, 90), "vit_fore_2": (0, 0, -90), "vit_fore_3": (0, 0, -90), "vit_fore_4": (0, 0, 90)}
HANG = {
    "arm_r": (-192, 0, -8), "forearm_r": (-12, 0, 0), "compass": (-10, 0, 0),
    "arm_l": (-192, 0, 8), "forearm_l": (-12, 0, 0), "fingers_l": (0, 0, -95), "thumb_l": (0, 0, -40),
    "head": (-12, 0, 0), "torso": (-4, 0, 0),
    "leg_r": (-12, 0, -2), "shin_r": (24, 0, 0), "leg_l": (6, 0, 3), "shin_l": (34, 0, 0),
    "cape_r1": (28, 0, -4), "cape_l1": (28, 0, 4), "cape_r2": (14, 0, 0), "cape_l2": (14, 0, 0),
}
FLOAT = pose(VIT, **{"root.p": (0, 4, 0), "arm_r": (-30, 0, -70), "arm_l": (-30, 0, 70), "forearm_r": (-20, 0, 0),
                     "forearm_l": (-20, 0, 0), "leg_r": (-6, 0, -6), "leg_l": (10, 0, 6), "shin_l": (20, 0, 0)})

ACTIONS = []


def action(name, length, aid):
    a = Anim(P + name, length)
    ACTIONS.append(Action(name, aid, a))
    return a


def S(**kw):
    return pose(STANCE, **kw)


# ----------------------------------------------------------------------------- 1 intro
a = action("intro", 4.2, 1)
a.key(0.0, KNEEL).key(0.9, pose(KNEEL, head=(4, 0, 0)), "smooth")
a.key(1.6, S(head=(-6, 0, 0), cape_r1=(30, 0, -6), cape_l1=(30, 0, 6), cape_r2=(16, 0, 0), cape_l2=(16, 0, 0)), "out")
look = S(arm_l=(-100, 0, -25), forearm_l=(-92, 0, 0), head=(8, 26, 0), chest=(0, 12, 0), **OPEN_HAND)
a.key(2.2, look, "back")
for i, z in enumerate((-30, -58, -82, -105)):
    a.key(2.4 + i * 0.18, pose(look, fingers_l=(0, 0, z), thumb_l=(0, 0, z * 0.4)), "snap")
bow = S(arm_r=(-52, 0, 38), forearm_r=(-100, 0, 0), compass=(-70, 0, 0), torso=(30, 0, 0), head=(20, 0, 0),
        chest=(4, 0, 0), arm_l=(28, 0, 10), forearm_l=(-55, 0, 0), leg_r=(-6, 0, -3), leg_l=(16, 0, 4), **FIST)
a.key(3.3, bow, "smooth").key(3.75, bow, "lin").key(4.2, STANCE, "out")
a.event("pages", 0.0).event("rise", 0.9).event("gears", 2.2).event("bow", 3.3)
a.particle(2.4, "steam", "vent").sound(2.4, "click").sound(2.58, "click").sound(2.76, "click").sound(2.94, "click")

# ----------------------------------------------------------------------------- 2 compass slash (basic, 2 hits)
a = action("compass_slash", 1.1, 2)
wind = S(chest=(0, 28, 0), torso=(0, 10, 0), arm_r=(-150, 0, -40), forearm_r=(-40, 0, 0), compass=(-80, 0, 0),
         head=(0, -22, 0), arm_l=(-35, -20, 20), leg_r=(-8, 0, -6), leg_l=(14, 0, 6))
slash = S(chest=(8, -35, 0), torso=(6, -12, 0), arm_r=(-40, 0, 25), forearm_r=(-10, 0, 0), compass=(-90, 0, 0),
          head=(4, 25, 0), leg_r=(-25, 0, -4), shin_r=(25, 0, 0), leg_l=(20, 0, 4), **{"root.p": (0, -1.2, -1)})
follow = add(slash, arm_r=(10, 0, 18), chest=(0, -10, 0))
thrust_w = S(arm_r=(12, 0, -20), forearm_r=(-95, 0, 0), compass=(-90, 0, 0), chest=(0, 22, 0), head=(0, -18, 0))
thrust = S(arm_r=(-88, 0, -4), forearm_r=(0, 0, 0), compass=(-90, 0, 0), chest=(4, -25, 0), torso=(8, -8, 0),
           leg_r=(-35, 0, -4), shin_r=(30, 0, 0), leg_l=(25, 0, 4), shin_l=(5, 0, 0), head=(6, 20, 0),
           **{"root.p": (0, -1.8, -2)})
a.key(0, STANCE).key(0.24, wind, "in").key(0.34, slash, "snap").key(0.46, follow, "out")
a.key(0.6, thrust_w, "smooth").key(0.7, thrust, "snap").key(0.82, thrust, "lin").key(1.1, STANCE, "out")
a.event("hit1", 0.31).event("hit2", 0.69).sound(0.26, "swish").sound(0.64, "swish")

# ----------------------------------------------------------------------------- 3 gear backhand (basic)
a = action("gear_backhand", 1.0, 3)
wind = S(chest=(0, 32, 0), torso=(0, 8, 0), arm_l=(-80, 0, -62), forearm_l=(-45, 0, 0), head=(0, -26, 0),
         mech_plate=(0, 0, 25), **FIST)
swing = S(chest=(0, -36, 0), torso=(0, -12, 0), arm_l=(-85, 0, 72), forearm_l=(-10, 0, 0), head=(0, 26, 0),
          leg_l=(-15, 0, 10), leg_r=(15, 0, -5), mech_plate=(0, 0, 40), **FIST, **{"root.p": (0, -1, -0.6)})
a.key(0, STANCE).key(0.34, wind, "in").key(0.46, swing, "snap").key(0.6, add(swing, arm_l=(0, 0, 14), chest=(0, -10, 0)),
                                                                     "out")
a.key(1.0, STANCE, "out")
a.event("hit", 0.43).sound(0.3, "gear_tick").particle(0.46, "steam", "vent")

# ----------------------------------------------------------------------------- 4/5 dodges (pirouette left / right)
for nm, aid, sgn in (("dodge_l", 4, 1), ("dodge_r", 5, -1)):
    a = action(nm, 0.6, aid)
    crouch = S(**{"root.p": (0, -2.2, 0)}, leg_r=(-30, 0, -3), shin_r=(50, 0, 0), leg_l=(-8, 0, 4), shin_l=(42, 0, 0),
               torso=(14, 0, 0))
    spin = S(hips=(0, 12 + 360 * sgn, 0), arm_r=(-10, 0, -65), arm_l=(-10, 0, 65), forearm_l=(-20, 0, 0),
             cape_r1=(42, 0, -20), cape_l1=(42, 0, 20), cape_r2=(20, 0, 0), cape_l2=(20, 0, 0),
             leg_r=(-6, 0, -10), leg_l=(4, 0, 10), **{"root.p": (0, 0.6, 0)})
    a.key(0, STANCE).key(0.08, crouch, "out").key(0.42, spin, "smooth").key(0.425, pose(spin, hips=(0, 12, 0)), "cut")
    a.key(0.6, STANCE, "out")
    a.sound(0.08, "swish")

# ----------------------------------------------------------------------------- 6 mechanical fist I (jab)
a = action("mech_fist_1", 0.9, 6)
wind = S(arm_l=(30, -10, 10), forearm_l=(-92, 0, 0), chest=(0, -26, 0), torso=(6, -6, 0), head=(0, 22, 0),
         mech_plate=(0, 0, 35), leg_l=(-6, 0, 4), leg_r=(14, 0, -4), **FIST)
jab = S(arm_l=(-92, 0, -4), forearm_l=(-4, 0, 0), chest=(2, 28, 0), torso=(8, 8, 0), head=(0, -24, 0),
        mech_plate=(0, 0, 50), leg_l=(-28, 0, 4), shin_l=(26, 0, 0), leg_r=(24, 0, -4),
        **FIST, **{"mech_piston.p": (0, -2.6, 0), "mech_piston2.p": (0, -2.2, 0), "root.p": (0, -1.2, -1.6)})
a.key(0, STANCE).key(0.35, wind, "in").key(0.45, jab, "snap").key(0.6, jab, "lin")
a.key(0.9, pose(STANCE, **FIST), "out")
a.event("telegraph", 0.05).event("hit", 0.42)
a.particle(0.47, "steam", "vent").sound(0.12, "gear_spin")

# ----------------------------------------------------------------------------- 7 mechanical fist II (hook)
a = action("mech_fist_2", 0.8, 7)
wind = S(arm_l=(-20, 0, 52), forearm_l=(-70, 0, 0), chest=(0, -36, 0), head=(0, 30, 0), mech_plate=(0, 0, 40), **FIST)
hook = S(arm_l=(-84, 0, -24), forearm_l=(-62, 0, 0), chest=(4, 42, 0), torso=(6, 10, 0), head=(0, -30, 0),
         mech_plate=(0, 0, 55), leg_l=(-24, 0, 6), leg_r=(20, 0, -4), **FIST,
         **{"mech_piston.p": (0, -1.6, 0), "root.p": (0, -1, -1.2)})
a.key(0, pose(STANCE, **FIST)).key(0.2, wind, "in").key(0.32, hook, "snap").key(0.42, add(hook, chest=(0, 10, 0)), "out")
a.key(0.8, pose(STANCE, **FIST), "out")
a.event("hit", 0.28).sound(0.18, "swish")

# ----------------------------------------------------------------------------- 8 mechanical fist III (telescoping slam)
a = action("mech_fist_3", 1.4, 8)
raise_ = S(arm_l=(-172, 0, 12), forearm_l=(-10, 0, 0), torso=(-12, 0, 0), chest=(-6, 10, 0), head=(-10, -10, 0),
           arm_r=(-40, 0, -50), forearm_r=(-20, 0, 0), mech_plate=(0, 0, 70), leg_l=(-14, 0, 8), leg_r=(10, 0, -6),
           **FIST, **{"mech_piston.p": (0, -1.5, 0), "root.p": (0, 0.6, 0)})
slam = S(arm_l=(-52, 0, 4), forearm_l=(0, 0, 0), torso=(32, 0, 0), chest=(8, 6, 0), head=(-14, -6, 0),
         arm_r=(10, 0, -40), mech_plate=(0, 0, 80), leg_l=(-40, 0, 6), shin_l=(50, 0, 0), leg_r=(28, 0, -6),
         shin_r=(30, 0, 0), **FIST,
         **{"mech_piston.p": (0, -4.4, 0), "mech_piston2.p": (0, -3.4, 0), "root.p": (0, -3.2, -1.5)})
a.key(0, pose(STANCE, **FIST)).key(0.55, raise_, "in").key(0.68, slam, "snap").key(1.0, slam, "lin")
a.key(1.4, pose(STANCE, **FIST), "out")
a.event("telegraph", 0.05).event("hit", 0.65)
a.particle(0.7, "steam", "vent").particle(0.95, "steam", "vent").sound(0.2, "gear_spin")

# ----------------------------------------------------------------------------- 9 telescoping long strike
a = action("mech_fist_long", 1.2, 9)
cock = S(arm_l=(-80, 0, 30), forearm_l=(-110, 0, 0), chest=(0, -40, 0), torso=(4, -10, 0), head=(0, 34, 0),
         mech_plate=(0, 0, 60), leg_l=(10, 0, 8), leg_r=(-18, 0, -4), shin_r=(20, 0, 0), **FIST,
         **{"root.p": (0, -1.5, 0.6)})
shot = S(arm_l=(-90, 0, -2), forearm_l=(0, 0, 0), chest=(0, 30, 0), torso=(10, 10, 0), head=(0, -26, 0),
         mech_plate=(0, 0, 80), leg_l=(-34, 0, 6), shin_l=(30, 0, 0), leg_r=(26, 0, -4), **FIST,
         **{"mech_piston.p": (0, -6.5, 0), "mech_piston2.p": (0, -5.8, 0), "root.p": (0, -1.6, -1.8)})
a.key(0, pose(STANCE, **FIST)).key(0.45, cock, "in").key(0.55, shot, "snap").key(0.85, shot, "lin")
a.key(1.2, pose(STANCE, **FIST), "out")
a.event("telegraph", 0.05).event("hit", 0.52).particle(0.58, "steam", "vent").sound(0.1, "gear_spin")

# ----------------------------------------------------------------------------- 10-13 Vitruvian Assault
a = action("vit_open", 1.0, 10)
a.key(0, pose(STANCE, **VIT_FOLD)).key(0.55, pose(VIT, **VIT_FOLD), "smooth")
staged = dict(VIT)
for i in range(1, 5):
    staged[f"vit_arm_{i}"] = (0, 0, 0)
    staged[f"vit_fore_{i}"] = (0, 0, 0)
a.key(1.0, staged, "back")
a.event("telegraph", 0.35).sound(0.15, "unfold").sound(0.55, "ring_hum")

for nm, aid, order in (("vit_wave_a", 11, (1, 4, 2, 3)), ("vit_wave_b", 12, (2, 3, 1, 4))):
    a = action(nm, 0.8, aid)
    base = dict(staged)
    a.key(0, pose(base, vit_ring=(0, 0, 0), vit_square=(0, 0, 0)))
    tense = add(base, chest=(-4, 0, 0), arm_r=(0, 0, -6), arm_l=(0, 0, 6))
    a.key(0.22, pose(tense, vit_ring=(0, 0, 12), vit_square=(0, 0, -20)), "in")
    hit = dict(tense)
    for k, i in enumerate(order):
        hit[f"vit_fore_{i}.p"] = (0, -5.5 if k < 2 else -4.0, 0)
        hit[f"vit_arm_{i}"] = (0, 0, (8 if i in (1, 4) else -8))
    a.key(0.34, pose(hit, vit_ring=(0, 0, 32), vit_square=(0, 0, -64)), "snap")
    a.key(0.5, pose(hit, vit_ring=(0, 0, 40), vit_square=(0, 0, -80)), "lin")
    a.key(0.8, pose(base, vit_ring=(0, 0, 45), vit_square=(0, 0, -90)), "out")
    a.event("hit", 0.32).sound(0.3, "piston")

a = action("vit_close", 0.8, 13)
a.key(0, staged).key(0.12, add(staged, chest=(-6, 0, 0), head=(-6, 0, 0)), "out")
a.key(0.55, pose(STANCE, **VIT_FOLD), "smooth").key(0.8, STANCE, "out")
a.event("shockwave", 0.12).sound(0.1, "ring_hum")

# ----------------------------------------------------------------------------- 14-17 Aerial Screw
a = action("screw_assemble", 0.9, 14)
crouch = S(**{"root.p": (0, -2.4, 0)}, leg_r=(-30, 0, -3), shin_r=(50, 0, 0), leg_l=(-6, 0, 4), shin_l=(42, 0, 0),
           arm_r=(-120, 0, -20), arm_l=(-120, 0, 20), forearm_r=(-40, 0, 0), forearm_l=(-40, 0, 0), head=(-20, 0, 0))
a.key(0, STANCE).key(0.35, crouch, "smooth").key(0.75, HANG, "back").key(0.9, HANG, "lin")
a.event("lift", 0.7).sound(0.05, "unfold").sound(0.45, "rotor")

a = Anim(P + "screw_fly", 1.0, loop=True)
ACTIONS.append(Action("screw_fly", 15, a))
a.key(0, HANG).key(0.5, add(HANG, leg_r=(10, 0, 0), leg_l=(-10, 0, 0), shin_r=(-8, 0, 0), shin_l=(10, 0, 0),
                            torso=(2, 0, 4), head=(0, 6, 0)), "smooth").key(1.0, HANG, "smooth")

a = action("screw_dive", 0.8, 16)
dive = S(hips=(120, 0, 0), arm_l=(-178, 0, 2), forearm_l=(0, 0, 0), arm_r=(10, 0, -30), forearm_r=(-20, 0, 0),
         leg_r=(10, 0, -4), shin_r=(20, 0, 0), leg_l=(18, 0, 4), shin_l=(30, 0, 0), head=(-30, 0, 0),
         cape_r1=(70, 0, -10), cape_l1=(70, 0, 10), cape_r2=(30, 0, 0), cape_l2=(30, 0, 0), **FIST,
         **{"mech_piston.p": (0, -2.4, 0), "root.p": (0, 6, 0)})
a.key(0, HANG).key(0.12, pose(HANG, head=(10, 0, 0)), "out").key(0.32, dive, "smooth").key(0.55, dive, "lin")
land = pose(KNEEL, arm_l=(-38, 0, 8), forearm_l=(-6, 0, 0), torso=(36, 0, 0), head=(-6, 0, 0), arm_r=(10, 0, -50),
            cape_r1=(30, 0, -8), cape_l1=(30, 0, 8), **FIST, **{"mech_piston.p": (0, -2.4, 0)})
a.key(0.58, land, "snap").key(0.8, land, "lin")
a.event("release", 0.12).event("land", 0.56).sound(0.12, "dive")

a = action("screw_land", 1.0, 17)
a.key(0, land).key(0.45, pose(land, cape_r1=(-6, 0, 0), cape_l1=(-6, 0, 0)), "out").key(1.0, STANCE, "smooth")
a.particle(0.1, "steam", "vent")

# ----------------------------------------------------------------------------- 18 Mechanical Lion (draw + slam)
a = action("lion_draw", 1.6, 18)
d1 = S(arm_r=(-110, 0, -30), forearm_r=(-20, 0, 0), compass=(-90, 0, 0), head=(6, 10, 0), chest=(0, -15, 0))
d2 = add(d1, arm_r=(15, 0, 40))
d3 = add(d1, arm_r=(-20, 0, 20))
d4 = add(d1, arm_r=(25, 0, -5))
swind = pose(d4, arm_l=(-160, 0, 20), forearm_l=(-10, 0, 0), head=(-10, -10, 0), **OPEN_HAND,
             **{"root.p": (0, -0.8, 0)})
slamp = pose(KNEEL, arm_l=(-35, 0, 5), forearm_l=(0, 0, 0), torso=(35, 0, 0), head=(-10, 0, 0), arm_r=(-20, 0, -40),
             compass=(-60, 0, 0), **OPEN_HAND)
a.key(0, STANCE).key(0.25, d1, "out").key(0.45, d2, "smooth").key(0.65, d3, "smooth").key(0.85, d4, "smooth")
a.key(1.05, swind, "in").key(1.22, slamp, "snap").key(1.6, STANCE, "smooth")
for t in (0.25, 0.4, 0.55, 0.7, 0.85):
    a.particle(t, "ink", "compass_tip")
a.event("draw", 0.25).event("spawn", 1.22).sound(0.25, "quill").sound(0.6, "quill")

# ----------------------------------------------------------------------------- 19 Armoured Chariot (conduct + stomp)
a = action("chariot_call", 1.8, 19)
up = S(arm_r=(-175, 0, -10), forearm_r=(-5, 0, 0), compass=(-60, 0, 0), head=(-16, 0, 0), chest=(-6, 0, 0),
       arm_l=(-40, 0, 40), forearm_l=(-20, 0, 0), **OPEN_HAND)
down = S(arm_r=(-70, 0, 10), forearm_r=(0, 0, 0), compass=(-100, 0, 0), chest=(10, -10, 0), head=(4, 8, 0),
         arm_l=(-20, 0, 30), **OPEN_HAND)
stw = pose(down, leg_r=(-62, 0, -3), shin_r=(70, 0, 0), torso=(-4, 0, 0))
st = pose(down, leg_r=(-8, 0, -3), shin_r=(8, 0, 0), torso=(12, 0, 0), **{"root.p": (0, -1.2, 0)})
a.key(0, STANCE).key(0.35, up, "out").key(0.6, add(up, arm_r=(-4, 0, 0)), "lin").key(0.78, down, "snap")
a.key(1.0, stw, "smooth").key(1.12, st, "snap").key(1.8, STANCE, "smooth")
a.event("spawn", 0.8).event("stomp", 1.12).sound(0.35, "chime")

# ----------------------------------------------------------------------------- 20-22 Ultimate: The Renaissance
a = action("ult_rise", 2.2, 20)
a.key(0, STANCE).key(0.35, pose(KNEEL, **{"root.p": (0, -3, 0)}), "smooth").key(1.0, pose(VIT, **{"root.p": (0, 4, 0)}),
                                                                               "out")
a.key(1.6, pose(FLOAT, head=(-20, 0, 0)), "smooth").key(2.2, FLOAT, "smooth")
a.event("blueprints", 1.2).sound(0.9, "chime")

a = Anim(P + "ult_conduct", 2.0, loop=True)
ACTIONS.append(Action("ult_conduct", 21, a))
c1 = pose(FLOAT, arm_r=(-120, 0, -40), forearm_r=(-30, 0, 0), compass=(-70, 0, 0), arm_l=(-70, 0, 50))
c2 = pose(FLOAT, arm_r=(-80, 0, 10), forearm_r=(-10, 0, 0), compass=(-100, 0, 0), arm_l=(-110, 0, 30), head=(-6, 10, 0))
a.key(0, c1).key(0.5, c2, "smooth").key(1.0, pose(c1, **{"root.p": (0, 4.6, 0)}), "smooth").key(1.5, c2, "smooth")
a.key(2.0, c1, "smooth")
a.sound(0.0, "ring_hum")

a = action("ult_finale", 2.4, 22)
over = pose(FLOAT, arm_r=(-178, 0, -6), arm_l=(-178, 0, 6), forearm_r=(0, 0, 0), forearm_l=(0, 0, 0), head=(-24, 0, 0),
            compass=(-30, 0, 0), **FIST, **{"root.p": (0, 5, 0)})
smash = pose(KNEEL, arm_r=(-60, 0, -10), arm_l=(-60, 0, 10), torso=(40, 0, 0), head=(-10, 0, 0), **FIST)
a.key(0, FLOAT).key(0.8, over, "smooth").key(1.3, add(over, arm_r=(-8, 0, 0), arm_l=(-8, 0, 0)), "lin")
a.key(1.5, smash, "snap").key(1.9, smash, "lin").key(2.4, STANCE, "smooth")
a.event("gear", 0.8).event("impact", 1.5).sound(0.8, "gear_spin")

# ----------------------------------------------------------------------------- 23 phase shift
a = action("phase_shift", 2.4, 23)
stag = S(torso=(-16, 0, 0), head=(-22, 0, 0), arm_r=(-30, 0, -50), arm_l=(-30, 0, 50), **{"root.p": (0, -0.4, 1.4)})
clutch = S(arm_r=(-62, 0, 42), forearm_r=(-70, 0, 0), arm_l=(-70, 0, -12), forearm_l=(-92, 0, 0), torso=(22, 0, 0),
           head=(16, 0, 0), mech_plate=(0, 0, 70), **FIST)
burst = S(arm_l=(-22, 0, 100), forearm_l=(0, 0, 0), chest=(0, -22, 0), head=(-14, 22, 0), arm_r=(-20, 0, -60),
          mech_plate=(0, 0, 85), cape_r1=(40, 0, -16), cape_l1=(40, 0, 16), **OPEN_HAND)
a.key(0, STANCE).key(0.25, stag, "snap").key(0.8, clutch, "smooth").key(1.3, add(clutch, torso=(6, 0, 0)), "lin")
a.key(1.5, burst, "snap").key(1.9, burst, "lin").key(2.4, STANCE, "smooth")
a.event("burst", 1.5).particle(1.0, "steam", "vent").particle(1.5, "steam", "vent").sound(0.9, "gear_spin")

# ----------------------------------------------------------------------------- 24 defeat
a = action("defeat", 4.0, 24)
stag2 = S(torso=(-20, 0, 0), head=(-26, 0, 0), arm_r=(-10, 0, -30), arm_l=(-10, 0, 30), forearm_l=(-10, 0, 0),
          **{"root.p": (0, -0.4, 1.0)})
kneel_d = pose(KNEEL, torso=(20, 0, 0), head=(18, 0, 0), arm_l=(-8, 0, 6), forearm_l=(-6, 0, 0),
               mech_plate=(0, 0, 0), fingers_l=(0, 0, 10))
lookh = pose(kneel_d, arm_l=(-80, 0, -20), forearm_l=(-72, 0, 0), head=(8, 30, 0), torso=(14, 0, 0),
             mech_plate=(0, 0, 95))
smile = pose(lookh, head=(4, 22, 12))
fin = pose(kneel_d, head=(32, 0, 0), torso=(26, 0, 0), arm_l=(-4, 0, 4))
a.key(0, STANCE).key(0.4, stag2, "snap").key(1.1, kneel_d, "smooth").key(1.5, pose(kneel_d, mech_plate=(0, 0, 95)),
                                                                          "out")
a.key(2.1, lookh, "smooth").key(2.8, smile, "smooth").key(3.4, fin, "smooth").key(4.0, fin, "lin")
a.event("plate", 1.5).event("dissolve", 3.6).particle(1.5, "steam", "vent").sound(1.5, "clang")

# ----------------------------------------------------------------------------- 25 idle flourish: ponder
a = action("ponder", 2.2, 25)
chin = S(arm_r=(-118, 0, 32), forearm_r=(-128, 0, 0), compass=(-10, 0, 0), head=(10, -12, 8))
a.key(0, STANCE).key(0.4, chin, "smooth")
for i, t in enumerate((0.6, 0.75, 0.9, 1.05, 1.2)):
    a.key(t, pose(chin, fingers_l=(0, 0, -15 if i % 2 else -50)), "snap")
pt = S(arm_r=(-88, 0, -6), forearm_r=(0, 0, 0), compass=(-90, 0, 0), head=(0, 0, 0), chest=(0, -10, 0))
a.key(1.6, pt, "back").key(1.85, pt, "lin").key(2.2, STANCE, "smooth")
a.sound(0.6, "gear_tick")

# ----------------------------------------------------------------------------- 26 ultimate fizzle / punish stagger
a = action("stagger", 1.4, 26)
st1 = S(torso=(24, 0, 8), head=(20, 0, -8), arm_l=(10, 0, 20), forearm_l=(-10, 0, 0), arm_r=(20, 0, -20),
        leg_r=(-30, 0, -3), shin_r=(50, 0, 0), **{"root.p": (0, -2.4, 0.8)})
a.key(0, STANCE).key(0.15, st1, "snap").key(0.9, add(st1, head=(6, 0, 0)), "lin").key(1.4, STANCE, "smooth")

assert len({x.id for x in ACTIONS}) == len(ACTIONS)


# ----------------------------------------------------------------------------- locomotion (procedural)
D = "query.modified_distance_moved"
SPD = "math.clamp(query.modified_move_speed, 0, 1)"


def loco(name, freq, leg_amp, arm_amp, lean, bob, knee, extra=None):
    w = f"({D} * {freq})"
    a = Anim(P + name, 1.0, loop=True)
    b = {
        "root": {"position": [0, f"-0.4 + math.abs(math.sin({w})) * {bob} * {SPD}", 0]},
        "hips": {"rotation": [0, f"math.cos({w}) * 6 * {SPD}", 0]},
        "torso": {"rotation": [lean, 0, 0]},
        "chest": {"rotation": [0, f"-math.cos({w}) * 9 * {SPD}", 0]},
        "head": {"rotation": [-lean * 0.6, f"math.cos({w}) * 4 * {SPD}", 0]},
        "leg_r": {"rotation": [f"math.cos({w}) * {leg_amp} * {SPD}", 0, -2]},
        "leg_l": {"rotation": [f"-math.cos({w}) * {leg_amp} * {SPD}", 0, 2]},
        "shin_r": {"rotation": [f"math.max(0, math.sin({w} - 70)) * {knee} * {SPD} + 4", 0, 0]},
        "shin_l": {"rotation": [f"math.max(0, -math.sin({w} - 70)) * {knee} * {SPD} + 4", 0, 0]},
        "arm_r": {"rotation": [f"-math.cos({w}) * {arm_amp} * {SPD} - 4", 0, -8]},
        "forearm_r": {"rotation": [-22, 0, 0]},
        "compass": {"rotation": [-35, 0, 0]},
        "arm_l": {"rotation": [f"math.cos({w}) * {arm_amp * 0.55} * {SPD} - 22", -8, 8]},
        "forearm_l": {"rotation": [-55, 0, 0]},
        "fingers_l": {"rotation": [0, 0, -40]},
    }
    if extra:
        for k, v in extra.items():
            b.setdefault(k, {}).update(v)
    for bone, chans in b.items():
        for ch, vals in chans.items():
            a.expr(bone, ch, vals)
    return a


T = "query.life_time"
IDLE = Anim(P + "idle", 3.0, loop=True)
IDLE.key(0, STANCE).key(1.5, BREATH, "smooth").key(3.0, STANCE, "smooth")
WALK = loco("walk", 30, 30, 18, 3, 0.6, 30)
RUN = loco("run", 24, 46, 34, 14, 1.0, 55, {"forearm_r": {"rotation": [-60, 0, 0]}, "forearm_l": {"rotation": [-80, 0, 0]}})
STRAFE_L = loco("strafe_l", 30, 4, 6, 2, 0.5, 20, {
    "leg_r": {"rotation": [0, 0, f"-math.max(0, math.cos({D} * 30)) * 22 * {SPD} - 2"]},
    "leg_l": {"rotation": [0, 0, f"math.max(0, -math.cos({D} * 30)) * 22 * {SPD} + 2"]},
    "torso": {"rotation": [2, 0, f"6 * {SPD}"]}})
STRAFE_R = loco("strafe_r", 30, 4, 6, 2, 0.5, 20, {
    "leg_r": {"rotation": [0, 0, f"-math.max(0, -math.cos({D} * 30)) * 22 * {SPD} - 2"]},
    "leg_l": {"rotation": [0, 0, f"math.max(0, math.cos({D} * 30)) * 22 * {SPD} + 2"]},
    "torso": {"rotation": [2, 0, f"-6 * {SPD}"]}})
BACK = loco("back", 34, 22, 10, -4, 0.4, 24)
LOCO = {"idle": IDLE, "walk": WALK, "run": RUN, "strafe_l": STRAFE_L, "strafe_r": STRAFE_R, "back": BACK}

# ----------------------------------------------------------------------------- secondary motion (always on, additive)
GS = "math.clamp(query.ground_speed, 0, 8)"
FALL = "math.clamp(-query.vertical_speed * 2, -10, 30)"
SEC = Anim(P + "secondary", 1.0, loop=True)
for side, ph in (("r", 0), ("l", 60)):
    s = -1 if side == "r" else 1
    SEC.expr(f"cape_{side}1", "rotation", [f"4 + math.sin({T} * 95 + {ph}) * 2.5 + {GS} * 5 + {FALL}",
                                           0, f"math.sin({T} * 140 + {ph}) * (1.5 + {GS} * 0.6) + {s} * {GS} * 0.8"])
    SEC.expr(f"cape_{side}2", "rotation", [f"math.sin({T} * 95 + {ph} - 45) * 4 + {GS} * 3.5 + {FALL} * 0.5",
                                           0, f"math.sin({T} * 140 + {ph} - 45) * (2 + {GS} * 0.6)"])
    SEC.expr(f"cape_{side}3", "rotation", [f"math.sin({T} * 95 + {ph} - 90) * 6 + {GS} * 3 + {FALL} * 0.4",
                                           0, f"math.sin({T} * 140 + {ph} - 90) * (3 + {GS} * 0.8)"])
    SEC.expr(f"lock_{side}", "rotation", [f"math.sin({T} * 80 + {ph}) * 2 + {GS} * 2", 0,
                                          f"{s} * (1.5 + math.sin({T} * 110 + {ph}) * 2)"])
    SEC.expr(f"skirt_{side}", "rotation", [f"math.min(0, {s} * math.cos({D} * 30)) * 18 * {SPD} + {GS} * 1.2", 0, 0])
SEC.expr("tail_1", "rotation", [f"5 + math.sin({T} * 85) * 3 + {GS} * 5 + {FALL} * 0.5", 0, f"math.sin({T} * 60) * 4"])
SEC.expr("tail_2", "rotation", [f"math.sin({T} * 85 - 50) * 6 + {GS} * 3", 0, f"math.sin({T} * 60 - 40) * 6"])
SEC.expr("hair_back", "rotation", [f"math.sin({T} * 85) * 1.5 + {GS} * 1.5", 0, 0])
SEC.expr("skirt_b", "rotation", [f"3 + {GS} * 4 + math.sin({T} * 90) * 2", 0, 0])
SEC.expr("sash_tail", "rotation", [f"math.sin({T} * 100) * 4 - {GS} * 3", 0, f"math.sin({T} * 75) * 5"])
SEC.expr("scroll_case", "rotation", [f"math.sin({D} * 30) * 6 * {SPD}", 0, 0])
SEC.expr("mech_gear", "rotation", ["variable.gear_angle", 0, 0])
SEC.expr("mech_wrist", "rotation", [0, "variable.gear_angle * 0.5", 0])
SEC.expr("screw_rotor", "rotation", [0, f"{T} * 1080", 0])
SEC.expr("head", "rotation", ["query.target_x_rotation * 0.5 * (query.property('epf:anim') == 0)", 0, 0])

# ----------------------------------------------------------------------------- rig: attachment unfolding (always on)
A = {x.name: x.id for x in ACTIONS}


def cur(name):
    return f"(variable.cur == {A[name]})"


VIT_ON = " + ".join([
    f"{cur('vit_open')} * {back_ramp(0.15, 0.75)}", f"{cur('vit_wave_a')}", f"{cur('vit_wave_b')}",
    f"{cur('vit_close')} * (1 - {ramp(0.15, 0.55)})", f"{cur('ult_rise')} * {back_ramp(0.8, 1.5)}",
    f"{cur('ult_conduct')}", f"{cur('ult_finale')} * (1 - {ramp(1.6, 2.2)})"])
SCREW_ON = " + ".join([
    f"{cur('screw_assemble')} * {back_ramp(0.05, 0.55)}", f"{cur('screw_fly')}",
    f"{cur('screw_dive')} * (1 - {ramp(0.1, 0.35)})"])
FIST_SCALE = " + ".join([
    "1", f"{cur('mech_fist_3')} * ({ramp(0.2, 0.5)} * 0.8 - {ramp(1.0, 1.3)} * 0.8)",
    f"{cur('mech_fist_long')} * ({ramp(0.3, 0.5)} * 0.5 - {ramp(0.85, 1.1)} * 0.5)",
    f"{cur('screw_dive')} * ({ramp(0.15, 0.4)} * 0.6)", f"{cur('screw_land')} * (0.6 - {ramp(0.2, 0.7)} * 0.6)",
    f"{cur('ult_finale')} * ({ramp(0.4, 1.2)} * 0.7 - {ramp(1.8, 2.3)} * 0.7)"])
PLATE_SCALE = f"1 - {cur('defeat')} * {ramp(1.5, 1.7)}"
GEAR_SPEED = (f"90 + (query.property('epf:phase') > 1) * 180 + 900 * ({cur('mech_fist_1')} + {cur('mech_fist_2')} + "
              f"{cur('mech_fist_3')} + {cur('mech_fist_long')} + {cur('gear_backhand')} + {cur('phase_shift')})"
              f" + 400 * {cur('intro')} * {ramp(2.1, 2.3)}")

RIG = Anim(P + "rig", 1.0, loop=True)
RIG.expr("vit_unfold", "scale", ["variable.vit_on"])
RIG.expr("screw_unfold", "scale", ["variable.screw_on"])
RIG.expr("hand_l", "scale", [FIST_SCALE])
RIG.expr("mech_plate", "scale", [PLATE_SCALE])
for i in range(1, 5):
    d = (i - 1) * 0.08
    RIG.expr(f"vit_arm_{i}", "scale", [f"{cur('vit_open')} * {back_ramp(0.2 + d, 0.6 + d)} + (1 - {cur('vit_open')})"])

PRE_ANIMATION = [
    "variable.cur = query.property('epf:anim');",
    "variable.astart = (variable.cur != variable.prev) ? query.life_time : variable.astart;",
    "variable.prev = variable.cur;",
    "variable.at = query.life_time - variable.astart;",
    f"variable.vit_on = math.clamp({VIT_ON}, 0, 1.2);",
    f"variable.screw_on = math.clamp({SCREW_ON}, 0, 1.2);",
    f"variable.gear_angle = variable.gear_angle + query.delta_time * ({GEAR_SPEED});",
]
INITIALIZE = ["variable.prev = -1;", "variable.astart = 0;", "variable.gear_angle = 0;", "variable.at = 0;"]
PART_VISIBILITY = {"vit_root": "variable.vit_on > 0.01", "screw_root": "variable.screw_on > 0.01"}
LOCATORS_FOR_PARTICLES = {"vent", "compass_tip"}
