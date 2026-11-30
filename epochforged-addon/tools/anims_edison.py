"""
Thomas Edison - animation set. Playful, confident, dangerously fast: deep crouches,
explosive releases, theatrical flourishes and hand-tricks with the bulb.
"""
from __future__ import annotations

from anim_dsl import Action, Anim, add, mirror, pose, ramp

P = "animation.epf.edison."

STANCE = {
    "root.p": (0, -1.0, 0),
    "hips": (0, -16, 0), "torso": (10, 0, 0), "chest": (0, 10, 0), "neck": (0, 2, 0), "head": (-4, 8, 0),
    "arm_r": (-40, 0, -10), "forearm_r": (-95, 0, 0), "hand_r": (-20, 0, 0),
    "arm_l": (-22, 0, 16), "forearm_l": (-58, 0, 0),
    "leg_r": (-18, 0, -6), "shin_r": (26, 0, 0), "leg_l": (20, 0, 8), "shin_l": (22, 0, 0),
}
BOUNCE = add(STANCE, root__p=(0, -0.6, 0), leg_r=(-3, 0, 0), shin_r=(6, 0, 0), shin_l=(6, 0, 0), torso=(2, 0, 0),
             hand_r=(-14, 0, 0))
CROUCH_LOW = pose(STANCE, **{"root.p": (0, -4.2, 0)}, torso=(34, 0, 0), leg_r=(-52, 0, -4), shin_r=(80, 0, 0),
                  leg_l=(24, 0, 6), shin_l=(64, 0, 0), arm_r=(20, 0, -18), forearm_r=(-80, 0, 0),
                  arm_l=(-40, 0, 24), forearm_l=(-40, 0, 0), head=(-26, 10, 0))
KNEEL = {"root.p": (0, -5.2, 0), "torso": (28, 0, 0), "head": (-10, 0, 0),
         "leg_r": (-86, 0, -4), "shin_r": (88, 0, 0), "leg_l": (6, 0, 6), "shin_l": (94, 0, 0)}
SIT = {"root.p": (0, -13, 1.5), "torso": (12, 0, 0), "chest": (0, 10, 0),
       "leg_r": (-88, 0, -8), "shin_r": (88, 0, 0), "leg_l": (-125, 0, 12), "shin_l": (135, 0, 0),
       "arm_l": (-55, 0, -12), "forearm_l": (-55, 0, 0),
       "arm_r": (-168, 0, -12), "forearm_r": (-10, 0, 0), "hand_r": (0, 0, 0), "head": (-28, 8, 0)}
DASH = pose(STANCE, hips=(0, 0, 0), chest=(0, 0, 0), torso=(48, 0, 0), head=(-45, 0, 0),
            leg_r=(-72, 0, -2), shin_r=(34, 0, 0), leg_l=(62, 0, 2), shin_l=(62, 0, 0),
            arm_r=(72, 0, -22), forearm_r=(-30, 0, 0), arm_l=(72, 0, 22), forearm_l=(-30, 0, 0),
            **{"root.p": (0, -2.5, 0)})

ACTIONS = []


def action(name, length, aid, loop=False):
    a = Anim(P + name, length, loop=loop)
    ACTIONS.append(Action(name, aid, a))
    return a


def S(**kw):
    return pose(STANCE, **kw)


# ----------------------------------------------------------------------------- 1 intro
a = action("intro", 3.0, 1)
air = S(hips=(0, 0, 0), leg_r=(-90, 0, -6), shin_r=(120, 0, 0), leg_l=(-60, 0, 6), shin_l=(110, 0, 0),
        arm_r=(-30, 0, -70), arm_l=(-30, 0, 70), forearm_r=(-20, 0, 0), forearm_l=(-20, 0, 0), torso=(20, 0, 0),
        **{"root.p": (0, 6, 0)})
landp = pose(KNEEL, hips=(0, -10, 0), torso=(40, 0, 0), arm_l=(-30, 0, 30), forearm_l=(0, 0, 0), arm_r=(40, 0, -30),
             forearm_r=(-60, 0, 0), head=(-20, 0, 0), **{"root.p": (0, -6, 0)})
riseb = S(hips=(0, 0, 0), torso=(0, 0, 0), arm_r=(-170, 0, -10), forearm_r=(-5, 0, 0), hand_r=(0, 0, 0),
          head=(-22, 0, 0), arm_l=(-10, 0, 20), **{"root.p": (0, 0, 0)})
tap = pose(riseb, arm_l=(-152, 0, -22), forearm_l=(-52, 0, 0))
flick = pose(tap, hand_l=(0, 0, 35))
shrug = S(arm_r=(-60, 0, -40), forearm_r=(-70, 0, 0), arm_l=(-40, 0, 40), forearm_l=(-70, 0, 0), head=(0, 4, 12))
a.key(0, air).key(0.3, landp, "snap").key(0.9, pose(landp, head=(-8, 0, 0)), "lin").key(1.4, riseb, "out")
a.key(1.85, tap, "smooth").key(1.95, flick, "snap").key(2.4, shrug, "smooth").key(3.0, STANCE, "smooth")
a.event("land", 0.3).event("bulb_on", 1.95).sound(1.95, "tink")

# ----------------------------------------------------------------------------- 2 filament jab (basic)
a = action("filament_jab", 0.8, 2)
wind = S(arm_l=(-10, 0, 10), forearm_l=(-110, 0, 0), chest=(0, -8, 0))
jab = S(arm_l=(-90, 0, -5), forearm_l=(0, 0, 0), chest=(0, 34, 0), torso=(14, 6, 0), head=(-6, -18, 0),
        leg_l=(-14, 0, 8), leg_r=(14, 0, -6))
a.key(0, STANCE).key(0.1, wind, "in").key(0.17, jab, "snap").key(0.27, wind, "out")
a.key(0.37, pose(jab, **{"root.p": (0, -1.2, -1.2)}), "snap").key(0.5, wind, "out")
a.key(0.8, S(head=(-2, 8, 10)), "smooth")
a.event("hit1", 0.16).event("hit2", 0.36).sound(0.12, "swish").sound(0.32, "swish")

# ----------------------------------------------------------------------------- 3 spark kick (basic, spinning)
a = action("spark_kick", 0.9, 3)
kw = S(hips=(0, 30, 0), chest=(0, -20, 0), **{"root.p": (0, -2.2, 0)}, leg_r=(-30, 0, -6), shin_r=(50, 0, 0))
kick = S(hips=(0, -200, 0), leg_l=(-88, 0, 42), shin_l=(0, 0, 0), leg_r=(-6, 0, -6), shin_r=(14, 0, 0),
         torso=(4, 0, -22), arm_r=(-30, 0, -70), arm_l=(-20, 0, 60), head=(0, 0, 10), **{"root.p": (0, -0.4, 0)})
a.key(0, STANCE).key(0.18, kw, "in").key(0.42, kick, "snap").key(0.58, pose(kick, hips=(0, -330, 0)), "out")
a.key(0.585, pose(kick, hips=(0, 30, 0)), "cut").key(0.9, STANCE, "out")
a.event("hit", 0.38).sound(0.2, "swish").particle(0.38, "spark", "foot_l")

# ----------------------------------------------------------------------------- 4/5 flicker dodges
for nm, aid, sgn in (("dodge_l", 4, 1), ("dodge_r", 5, -1)):
    a = action(nm, 0.4, aid)
    lean = S(root=(0, 0, -18 * sgn), torso=(20, 0, 0), arm_r=(50, 0, -30), arm_l=(50, 0, 30),
             leg_r=(-30, 0, -14 * sgn), leg_l=(30, 0, -14 * sgn), **{"root.p": (0, -2, 0)})
    a.key(0, STANCE).key(0.06, lean, "snap").key(0.26, lean, "lin").key(0.4, STANCE, "out")
    a.sound(0.0, "zap")

# ----------------------------------------------------------------------------- 6 back flip dodge
a = action("dodge_flip", 0.7, 6)
crouch = pose(CROUCH_LOW, torso=(20, 0, 0))
tuck = S(hips=(-180, 0, 0), leg_r=(-110, 0, 0), shin_r=(120, 0, 0), leg_l=(-110, 0, 0), shin_l=(120, 0, 0),
         arm_r=(-60, 0, -30), arm_l=(-60, 0, 30), **{"root.p": (0, 6, 0)})
a.key(0, STANCE).key(0.1, crouch, "in").key(0.3, tuck, "lin").key(0.48, pose(tuck, hips=(-360, 0, 0)), "out")
a.key(0.485, pose(tuck, hips=(0, 0, 0)), "cut").key(0.7, STANCE, "out")
a.sound(0.1, "swish")

# ----------------------------------------------------------------------------- 7/8 incandescent blade (+ variant)
BW = pose(CROUCH_LOW, chest=(0, -20, 0), arm_r=(30, 0, -20), forearm_r=(-100, 0, 0), hand_r=(-60, 0, 0),
          arm_l=(-60, 0, 20), forearm_l=(-20, 0, 0), head=(-26, 16, 0))
BD = pose(DASH, arm_r=(40, 0, -10), forearm_r=(-90, 0, 0), hand_r=(-60, 0, 0))
STAB = S(arm_r=(-95, 0, 5), forearm_r=(0, 0, 0), hand_r=(-80, 0, 0), chest=(0, -26, 0), torso=(26, 0, 0),
         leg_r=(-56, 0, 0), shin_r=(50, 0, 0), leg_l=(36, 0, 0), shin_l=(20, 0, 0), head=(-14, 14, 0),
         hips=(0, 0, 0), **{"root.p": (0, -3, 0)})
REC = S(arm_r=(-70, 0, -10), forearm_r=(-40, 0, 0), hand_r=(-30, 0, 0))
for nm, aid, first in (("blade_strike", 7, True), ("blade_strike_b", 8, False)):
    a = action(nm, 1.0, aid)
    w = BW if first else pose(BW, hips=(0, 20, 0), chest=(0, -40, 0), leg_r=(30, 0, 6), leg_l=(-50, 0, -4),
                                shin_l=(80, 0, 0), shin_r=(60, 0, 0))
    st = STAB if first else pose(STAB, arm_r=(-60, 0, 30), forearm_r=(-20, 0, 0), hand_r=(-110, 0, 0),
                                   chest=(0, -40, 0))
    a.key(0, STANCE).key(0.32, w, "in").key(0.38, BD, "snap").key(0.52, BD, "lin").key(0.6, st, "snap")
    a.key(0.7, REC, "out")
    for i, t in enumerate((0.76, 0.82, 0.88, 0.94)):
        a.key(t, pose(REC, hand_r=(-30, 0, 28 if i % 2 else -28), forearm_r=(-40 + (8 if i % 2 else -8), 0, 0)), "lin")
    a.key(1.0, S(hand_r=(0, 0, 0)), "out")
    a.event("telegraph", 0.02).event("dash", 0.38).event("hit", 0.59)
    a.particle(0.3, "bulb_glow", "bulb_r").sound(0.3, "hum")

# ----------------------------------------------------------------------------- 9 bulb reload
a = action("bulb_reload", 1.1, 9)
reach = S(arm_r=(10, 0, 36), forearm_r=(-50, 0, 0), chest=(0, -26, 0), head=(22, -22, 0), hand_r=(0, 0, 0))
pull = S(arm_r=(-30, 0, 10), forearm_r=(-90, 0, 0), chest=(0, -10, 0), head=(10, -6, 0))
present = S(arm_r=(-82, 0, -14), forearm_r=(-76, 0, 0), hand_r=(0, 0, 0), head=(-4, 0, 0), arm_l=(-70, 0, -30),
            forearm_l=(-80, 0, 0))
flick = pose(present, hand_l=(0, 0, 40))
a.key(0, S(hand_r=(0, 0, 0))).key(0.25, reach, "smooth").key(0.42, pull, "out").key(0.62, present, "smooth")
a.key(0.72, flick, "snap").key(0.84, pose(present, hand_r=(0, 180, 0)), "out")
a.key(0.96, pose(present, hand_r=(0, 360, 0)), "out").key(0.965, present, "cut").key(1.1, STANCE, "smooth")
a.event("pull", 0.35).event("light", 0.72).sound(0.3, "screw").sound(0.72, "tink").particle(0.74, "bulb_glow",
                                                                                              "bulb_r")

# ----------------------------------------------------------------------------- 10-13 Blackout
a = action("blackout_cast", 1.0, 10)
up = S(arm_r=(-122, 0, -6), forearm_r=(-60, 0, 0), hand_r=(0, 0, 0), head=(-12, 0, 0), hips=(0, 0, 0), chest=(0, 0, 0))
cup = pose(up, arm_l=(-112, 0, -30), forearm_l=(-72, 0, 0))
a.key(0, STANCE).key(0.28, up, "smooth").key(0.48, cup, "smooth").key(0.56, pose(cup, hand_l=(0, 0, -25)), "snap")
a.key(1.0, CROUCH_LOW, "smooth")
a.event("lights_out", 0.55).sound(0.55, "snap")

LUNGE = pose(BW, **{"root.p": (0, -2.5, 0)})
for nm, aid, aerial in (("blackout_strike_a", 11, False), ("blackout_strike_b", 12, True)):
    a = action(nm, 0.5, aid)
    if aerial:
        start = S(hips=(0, 0, 0), leg_r=(-90, 0, 0), shin_r=(120, 0, 0), leg_l=(-60, 0, 0), shin_l=(110, 0, 0),
                  arm_r=(-170, 0, -10), forearm_r=(-20, 0, 0), hand_r=(0, 0, 0), torso=(10, 0, 0),
                  **{"root.p": (0, 4, 0)})
        hit = S(hips=(0, 0, 0), arm_r=(-40, 0, 0), forearm_r=(0, 0, 0), hand_r=(-90, 0, 0), torso=(42, 0, 0),
                leg_r=(-60, 0, 0), shin_r=(90, 0, 0), leg_l=(20, 0, 0), shin_l=(80, 0, 0), **{"root.p": (0, -3, 0)})
    else:
        start, hit = LUNGE, STAB
    a.key(0, start).key(0.1, hit, "snap").key(0.22, hit, "lin").key(0.5, CROUCH_LOW, "out")
    a.event("hit", 0.1)

a = action("blackout_end", 1.2, 13)
upright = S(hips=(0, 0, 0), torso=(0, 0, 0), root=(0, 0, 0), **{"root.p": (0, 0, 0)}, leg_r=(0, 0, -3),
            shin_r=(0, 0, 0), leg_l=(0, 0, 3), shin_l=(0, 0, 0))
bow = pose(upright, torso=(44, 0, 0), arm_r=(-60, 0, 40), forearm_r=(-90, 0, 0), arm_l=(30, 0, 40),
           forearm_l=(-10, 0, 0), head=(28, 0, 0), leg_r=(22, 0, -3), shin_r=(10, 0, 0))
a.key(0, CROUCH_LOW).key(0.3, upright, "out").key(0.75, bow, "smooth").key(1.0, bow, "lin").key(1.2, STANCE, "out")
a.event("lights_on", 0.1).sound(0.1, "tink")

# ----------------------------------------------------------------------------- 14-17 Short Circuit
a = action("sc_ready", 0.45, 14)
setp = pose(STANCE, hips=(0, 0, 0), chest=(0, 0, 0), torso=(45, 0, 0), leg_r=(-60, 0, 0), shin_r=(90, 0, 0),
            leg_l=(40, 0, 0), shin_l=(70, 0, 0), arm_r=(40, 0, -15), forearm_r=(-30, 0, 0), arm_l=(-30, 0, 15),
            forearm_l=(-60, 0, 0), head=(-40, 0, 0), **{"root.p": (0, -4, 0)})
a.key(0, STANCE).key(0.3, setp, "in").key(0.45, setp, "lin")
a.particle(0.1, "spark", "foot_r").particle(0.25, "spark", "foot_l").sound(0.05, "charge")
DASH_B = mirror(DASH)
for nm, aid, p in (("sc_dash_a", 15, DASH), ("sc_dash_b", 16, DASH_B)):
    a = action(nm, 0.3, aid)
    a.key(0, p).key(0.06, add(p, torso=(4, 0, 0)), "snap").key(0.3, p, "lin")
    a.particle(0.0, "spark", "foot_r").particle(0.12, "spark", "foot_l").sound(0.0, "dash")
a = action("sc_end", 0.9, 17)
skid = pose(STANCE, **{"root.p": (0, -6, 0)}, hips=(0, 0, 0), chest=(0, 0, 0), torso=(20, 0, -15),
            leg_r=(-80, 0, -20), shin_r=(100, 0, 0), leg_l=(20, 0, 30), shin_l=(60, 0, 0), arm_l=(0, 0, 60),
            forearm_l=(0, 0, 0), arm_r=(-90, 0, -60), forearm_r=(-60, 0, 0), head=(-20, 0, 0))
snap = S(arm_r=(-152, 0, -20), forearm_r=(-40, 0, 0), hand_r=(0, 0, 0), head=(-12, 6, 0), chest=(0, 0, 0))
a.key(0, DASH).key(0.15, skid, "snap").key(0.38, add(skid, root__p=(0, 1, 0)), "lin").key(0.5, snap, "back")
a.key(0.9, STANCE, "smooth")
a.event("snap", 0.5).sound(0.5, "snap").particle(0.15, "spark", "foot_r")

# ----------------------------------------------------------------------------- 18-20 Electric Chair
a = action("chair_cast", 1.4, 18)
k1 = pose(KNEEL, arm_l=(-62, 0, 10), forearm_l=(0, 0, 0), arm_r=(-40, 0, -20), forearm_r=(-90, 0, 0), hips=(0, 0, 0))
k2 = pose(k1, arm_l=(-20, 0, 0), hand_l=(40, 0, 0), torso=(38, 0, 0))
CRANK = S(hips=(0, 0, 0), chest=(0, 6, 0), arm_l=(-52, 0, -16), forearm_l=(-80, 0, 0), hand_l=(0, 0, 0),
          arm_r=(-56, 0, 16), forearm_r=(-76, 0, 0), hand_r=(0, 0, 0), head=(4, 0, 10))
a.key(0, STANCE).key(0.32, k1, "smooth").key(0.45, k2, "snap").key(0.9, pose(k2, head=(-22, 0, 0)), "lin")
a.key(1.15, pose(KNEEL, arm_l=(-60, 0, 10), forearm_l=(-70, 0, 0), head=(-10, 0, 0)), "smooth")
a.key(1.4, CRANK, "out")
a.event("cables", 0.45).event("box", 1.0).sound(0.45, "clamp").particle(0.45, "spark", "hand_l")

a = action("chair_crank", 0.8, 19, loop=True)
a.key(0, pose(CRANK, switch_lever=(-40, 0, 0))).key(0.4, pose(CRANK, arm_r=(-70, 0, 14), forearm_r=(-60, 0, 0),
                                                              switch_lever=(40, 0, 0), head=(4, 0, 4),
                                                              **{"root.p": (0, -1.4, 0)}), "smooth")
a.key(0.8, pose(CRANK, switch_lever=(-40, 0, 0)), "smooth")
a.sound(0.0, "crank")

a = action("chair_fail", 0.9, 20)
shrug2 = S(arm_r=(-30, 0, -50), forearm_r=(-70, 0, 0), arm_l=(-30, 0, 50), forearm_l=(-70, 0, 0), head=(0, 0, 15),
           hips=(0, 0, 0), chest=(0, 0, 0))
a.key(0, CRANK).key(0.4, shrug2, "back").key(0.6, shrug2, "lin").key(0.9, STANCE, "smooth")

# ----------------------------------------------------------------------------- 21/22 Overload
a = action("overload_cast", 1.4, 21)
gather = S(arm_r=(-30, 0, 30), arm_l=(-30, 0, -30), forearm_r=(-40, 0, 0), forearm_l=(-40, 0, 0), hips=(0, 0, 0),
           chest=(0, 0, 0), torso=(30, 0, 0), head=(-20, 0, 0), **{"root.p": (0, -3, 0)})
fling = S(arm_r=(-170, 0, -35), arm_l=(-170, 0, 35), forearm_r=(0, 0, 0), forearm_l=(0, 0, 0), hips=(0, 0, 0),
          chest=(0, 0, 0), torso=(-15, 0, 0), head=(-25, 0, 0), hand_r=(0, 0, 0), leg_r=(0, 0, -3), shin_r=(0, 0, 0),
          leg_l=(0, 0, 3), shin_l=(0, 0, 0), **{"root.p": (0, 1, 0)})
CONDUCT = S(hips=(0, 0, 0), chest=(0, 0, 0), arm_r=(-140, 0, -30), forearm_r=(-20, 0, 0), hand_r=(0, 0, 0),
            arm_l=(-40, 0, 20), forearm_l=(-60, 0, 0), head=(-20, 0, 0))
a.key(0, STANCE).key(0.3, gather, "smooth").key(0.6, fling, "snap").key(0.9, fling, "lin").key(1.4, CONDUCT, "smooth")
a.event("fling", 0.6).sound(0.6, "swish")

a = action("overload_conduct", 0.6, 22, loop=True)
c2 = S(hips=(0, 0, 0), chest=(0, 0, 0), arm_l=(-140, 0, 30), forearm_l=(-20, 0, 0), arm_r=(-40, 0, -20),
       forearm_r=(-80, 0, 0), head=(-20, 0, 0), **{"root.p": (0, -0.2, 0)})
a.key(0, CONDUCT).key(0.3, c2, "back").key(0.6, CONDUCT, "back")
a.sound(0.0, "snap").sound(0.3, "snap")

# ----------------------------------------------------------------------------- 23-28 Ultimate: The Last Light
a = action("ult_leap", 1.6, 23)
flip = S(hips=(-180, 0, 0), leg_r=(-110, 0, 0), shin_r=(120, 0, 0), leg_l=(-110, 0, 0), shin_l=(120, 0, 0),
         **{"root.p": (0, 8, 0)})
a.key(0, STANCE).key(0.4, CROUCH_LOW, "in").key(0.7, flip, "lin").key(0.95, pose(flip, hips=(-360, 0, 0)), "out")
a.key(0.955, pose(SIT, hips=(0, 0, 0), arm_r=(-60, 0, -30)), "cut").key(1.6, SIT, "smooth")
a.event("jump", 0.45).event("seat", 0.95).sound(0.45, "swish")

a = action("ult_sit", 2.0, 24, loop=True)
a.key(0, SIT).key(1.0, pose(SIT, shin_r=(74, 0, 0), head=(-30, 14, 4), arm_r=(-172, 0, -8)), "smooth")
a.key(2.0, SIT, "smooth")

a = action("ult_release", 1.6, 25)
higher = pose(SIT, arm_r=(-182, 0, 0), forearm_r=(0, 0, 0), head=(-36, 0, 0), chest=(-10, 0, 0))
crush = pose(higher, hand_r=(0, 0, 20), forearm_r=(-12, 0, 0))
recoil = pose(SIT, torso=(-20, 0, 0), arm_r=(-140, 0, -40), forearm_r=(-20, 0, 0), head=(-20, 0, 0))
a.key(0, SIT).key(0.5, higher, "smooth").key(0.78, crush, "snap").key(1.1, recoil, "out").key(1.6, SIT, "smooth")
a.event("discharge", 0.8).sound(0.78, "shatter")

a = action("ult_hop_off", 0.9, 26)
a.key(0, SIT).key(0.2, pose(SIT, torso=(30, 0, 0), arm_r=(-60, 0, -30)), "smooth")
a.key(0.45, pose(flip, hips=(-180, 0, 0), **{"root.p": (0, 4, 0)}), "lin")
a.key(0.62, pose(flip, hips=(-360, 0, 0), **{"root.p": (0, 0, 0)}), "out")
a.key(0.625, pose(CROUCH_LOW, hips=(0, 0, 0)), "cut").key(0.9, STANCE, "out")
a.event("hop", 0.2).event("land", 0.62)

a = action("ult_stunned", 2.4, 27)
jolt = pose(SIT, arm_r=(-90, 0, -80), arm_l=(-90, 0, 80), forearm_r=(0, 0, 0), forearm_l=(0, 0, 0), head=(-30, 0, 0),
            torso=(-10, 0, 0))
ground = {"root.p": (0, -13, 0), "torso": (-12, 0, 0), "leg_r": (-86, 0, -10), "shin_r": (6, 0, 0),
          "leg_l": (-80, 0, 12), "shin_l": (20, 0, 0), "arm_r": (40, 0, -20), "arm_l": (40, 0, 20),
          "head": (10, 0, 0)}
a.key(0, SIT).key(0.3, jolt, "snap").key(0.45, pose(jolt, head=(-20, 0, 10)), "lin").key(0.9, ground, "smooth")
for i, t in enumerate((1.2, 1.5, 1.8)):
    a.key(t, pose(ground, head=(10, 0, 12 if i % 2 == 0 else -12)), "smooth")
a.key(2.1, pose(CROUCH_LOW, hips=(0, 0, 0)), "smooth").key(2.4, STANCE, "out")
a.event("fall", 0.45).particle(0.3, "spark", "bulb_r").sound(0.3, "zap")

# ----------------------------------------------------------------------------- 28 phase shift: "Eureka!"
a = action("phase_shift", 2.0, 28)
j = S(arm_r=(-30, 0, -60), arm_l=(-30, 0, 60), head=(-20, 0, 0), torso=(-6, 0, 0), **{"root.p": (0, 1, 0)})
palm = S(arm_l=(-150, 0, -36), forearm_l=(-90, 0, 0), head=(16, 0, 0), torso=(14, 0, 0), arm_r=(-30, 0, -20))
eureka = S(arm_r=(-176, 0, -10), forearm_r=(0, 0, 0), hand_r=(0, 0, 0), arm_l=(-20, 0, 30), forearm_l=(-30, 0, 0),
           head=(-16, 0, 0), hips=(0, 0, 0), chest=(0, 0, 0), torso=(0, 0, 0), **{"root.p": (0, 1.5, 0)})
a.key(0, STANCE).key(0.2, j, "snap").key(0.55, palm, "smooth").key(0.9, pose(palm, head=(20, 0, 0)), "lin")
a.key(1.05, eureka, "back").key(1.5, eureka, "lin").key(2.0, STANCE, "smooth")
a.event("nova", 1.0).particle(1.05, "bulb_glow", "bulb_r").sound(1.0, "tink")

# ----------------------------------------------------------------------------- 29 defeat
a = action("defeat", 3.6, 29)
stumble = S(torso=(-20, 0, 0), arm_r=(-60, 0, -60), arm_l=(-40, 0, 60), head=(-20, 0, 0), **{"root.p": (0, -0.6, 1.4)})
cross = {"root.p": (0, -13.5, 0), "torso": (16, 0, 0), "leg_r": (-80, 0, -45), "shin_r": (125, 0, 30),
         "leg_l": (-80, 0, 45), "shin_l": (125, 0, -30), "arm_l": (-30, 0, 10), "forearm_l": (-50, 0, 0)}
look = pose(cross, arm_r=(-80, 0, -10), forearm_r=(-90, 0, 0), head=(14, -10, 0))
droop = pose(look, head=(36, 0, 0), arm_r=(-40, 0, -10), forearm_r=(-60, 0, 0), torso=(26, 0, 0))
a.key(0, STANCE).key(0.35, stumble, "snap").key(1.0, cross, "smooth").key(1.4, look, "smooth")
a.key(2.5, pose(look, head=(10, -14, 6)), "lin").key(3.0, droop, "smooth").key(3.6, droop, "lin")
a.event("flicker", 1.5).event("pop", 3.2)

# ----------------------------------------------------------------------------- 30 taunt: bulb toss
a = action("taunt", 1.6, 30)
toss = S(arm_r=(-110, 0, -10), forearm_r=(-30, 0, 0), hand_r=(0, 0, 0), head=(-30, 4, 0))
a.key(0, STANCE).key(0.28, pose(toss, arm_r=(-70, 0, -10)), "in").key(0.36, toss, "snap")
a.key(0.62, pose(toss, **{"bulb_r.p": (0, 14, 0)}, bulb_r=(360, 0, 0)), "out")
a.key(0.9, pose(toss, **{"bulb_r.p": (0, 0, 0)}, bulb_r=(720, 0, 0)), "in")
a.key(0.905, toss, "cut")
gun = S(arm_l=(-90, 0, 0), forearm_l=(0, 0, 0), head=(0, -6, 12), arm_r=(-40, 0, -10))
a.key(1.15, gun, "back").key(1.35, gun, "lin").key(1.6, STANCE, "smooth")
a.sound(0.36, "swish").sound(0.9, "tink")

# ----------------------------------------------------------------------------- 31 stagger (coils broken / punish)
a = action("stagger", 1.4, 31)
st1 = S(torso=(26, 0, 10), head=(22, 0, -10), arm_l=(20, 0, 20), arm_r=(20, 0, -20), forearm_r=(-20, 0, 0),
        leg_r=(-30, 0, -3), shin_r=(50, 0, 0), **{"root.p": (0, -2.6, 1.0)})
a.key(0, STANCE).key(0.15, st1, "snap").key(0.9, add(st1, head=(6, 0, 0)), "lin").key(1.4, STANCE, "smooth")
a.particle(0.15, "spark", "bulb_r")

assert len({x.id for x in ACTIONS}) == len(ACTIONS)

# ----------------------------------------------------------------------------- locomotion
D = "query.modified_distance_moved"
SPD = "math.clamp(query.modified_move_speed, 0, 1)"
T = "query.life_time"


def loco(name, freq, leg_amp, arm_amp, lean, bob, knee, arms_back=0.0, extra=None):
    w = f"({D} * {freq})"
    a = Anim(P + name, 1.0, loop=True)
    b = {
        "root": {"position": [0, f"-0.8 + math.abs(math.sin({w})) * {bob} * {SPD}", 0]},
        "hips": {"rotation": [0, f"math.cos({w}) * 8 * {SPD}", 0]},
        "torso": {"rotation": [lean, 0, 0]},
        "chest": {"rotation": [0, f"-math.cos({w}) * 10 * {SPD}", 0]},
        "head": {"rotation": [-lean * 0.7, f"math.cos({w}) * 5 * {SPD}", 0]},
        "leg_r": {"rotation": [f"math.cos({w}) * {leg_amp} * {SPD} - 4", 0, -2]},
        "leg_l": {"rotation": [f"-math.cos({w}) * {leg_amp} * {SPD} - 4", 0, 2]},
        "shin_r": {"rotation": [f"math.max(0, math.sin({w} - 70)) * {knee} * {SPD} + 8", 0, 0]},
        "shin_l": {"rotation": [f"math.max(0, -math.sin({w} - 70)) * {knee} * {SPD} + 8", 0, 0]},
        "arm_r": {"rotation": [f"-math.cos({w}) * {arm_amp} * {SPD} + {arms_back}", 0, -8]},
        "arm_l": {"rotation": [f"math.cos({w}) * {arm_amp} * {SPD} + {arms_back}", 0, 8]},
        "forearm_r": {"rotation": [-70, 0, 0]},
        "forearm_l": {"rotation": [-30, 0, 0]},
    }
    if extra:
        for k, v in extra.items():
            b.setdefault(k, {}).update(v)
    for bone, chans in b.items():
        for ch, vals in chans.items():
            a.expr(bone, ch, vals)
    return a


IDLE = Anim(P + "idle", 1.0, loop=True)
IDLE.key(0, STANCE).key(0.5, BOUNCE, "smooth").key(1.0, STANCE, "smooth")
WALK = loco("walk", 32, 30, 16, 6, 0.8, 34)
RUN = loco("run", 26, 50, 10, 30, 1.2, 70, arms_back=60,
           extra={"forearm_r": {"rotation": [-20, 0, 0]}, "forearm_l": {"rotation": [-20, 0, 0]}})
STRAFE_L = loco("strafe_l", 34, 6, 8, 10, 1.6, 30, extra={
    "leg_r": {"rotation": [-10, 0, f"-math.max(0, math.cos({D} * 34)) * 26 * {SPD} - 2"]},
    "leg_l": {"rotation": [-10, 0, f"math.max(0, -math.cos({D} * 34)) * 26 * {SPD} + 2"]}})
STRAFE_R = loco("strafe_r", 34, 6, 8, 10, 1.6, 30, extra={
    "leg_r": {"rotation": [-10, 0, f"-math.max(0, -math.cos({D} * 34)) * 26 * {SPD} - 2"]},
    "leg_l": {"rotation": [-10, 0, f"math.max(0, math.cos({D} * 34)) * 26 * {SPD} + 2"]}})
BACK = loco("back", 36, 24, 10, 4, 0.6, 26)
LOCO = {"idle": IDLE, "walk": WALK, "run": RUN, "strafe_l": STRAFE_L, "strafe_r": STRAFE_R, "back": BACK}

# ----------------------------------------------------------------------------- secondary motion
GS = "math.clamp(query.ground_speed, 0, 9)"
FALL = "math.clamp(-query.vertical_speed * 2, -10, 30)"
SEC = Anim(P + "secondary", 1.0, loop=True)
for side, ph in (("r", 0), ("l", 70)):
    s = -1 if side == "r" else 1
    SEC.expr(f"lock_{side}", "rotation", [f"math.sin({T} * 90 + {ph}) * 3 + {GS} * 2.5", 0,
                                          f"{s} * (2 + math.sin({T} * 120 + {ph}) * 3)"])
SEC.expr("hair_back", "rotation", [f"math.sin({T} * 90) * 2 + {GS} * 2.5 + {FALL} * 0.3", 0, 0])
SEC.expr("hair", "rotation", [f"math.sin({T} * 150) * 0.8", 0, f"math.sin({T} * 110) * 0.8"])
SEC.expr("apron", "rotation", [f"math.min(0, -math.abs(math.cos({D} * 32))) * 14 * {SPD} - {GS} * 1.5 + "
                               f"math.sin({T} * 100) * 1.5", 0, f"math.sin({T} * 80) * 1.5"])
SEC.expr("apron_2", "rotation", [f"math.sin({T} * 100 - 40) * 4 - {GS} * 2.5", 0, 0])
SEC.expr("chain", "rotation", [f"math.sin({T} * 160) * 8 + {GS} * 3", 0, f"math.sin({T} * 130) * 10"])
SEC.expr("tools", "rotation", [f"math.sin({D} * 32) * 7 * {SPD}", 0, 0])
SEC.expr("pouch", "rotation", [f"math.sin({D} * 32 + 90) * 7 * {SPD}", 0, 0])
SEC.expr("head", "rotation", ["query.target_x_rotation * 0.5 * (query.property('epf:anim') == 0)", 0, 0])

# ----------------------------------------------------------------------------- rig
A = {x.name: x.id for x in ACTIONS}


def cur(name):
    return f"(variable.cur == {A[name]})"


BULB_R = " + ".join([
    "1",
    f"-{cur('blade_strike')} * {ramp(0.585, 0.6)}", f"-{cur('blade_strike_b')} * {ramp(0.585, 0.6)}",
    f"-{cur('bulb_reload')} * (1 - {ramp(0.33, 0.42)})",
    f"-{cur('chair_cast')} * {ramp(0.25, 0.35)}", f"-{cur('chair_crank')}",
    f"-{cur('chair_fail')} * (1 - {ramp(0.5, 0.62)})",
    f"-{cur('ult_release')} * ({ramp(0.78, 0.8)} - {ramp(1.3, 1.5)})",
    f"-{cur('ult_stunned')} * {ramp(0.25, 0.3)}",
    f"{cur('phase_shift')} * {ramp(0.95, 1.1)} * 0.25",
])
BULB_L = " + ".join([f"{cur('overload_cast')} * ({ramp(0.15, 0.3)} - {ramp(0.58, 0.62)})",
                     f"{cur('taunt')} * 0", f"{cur('intro')} * 0"])
BOX = " + ".join([f"{cur('chair_cast')} * {ramp(0.98, 1.15)}", f"{cur('chair_crank')}",
                  f"{cur('chair_fail')} * (1 - {ramp(0.35, 0.5)})"])
RIG = Anim(P + "rig", 1.0, loop=True)
RIG.expr("bulb_r", "scale", ["variable.bulb_r"])
RIG.expr("bulb_l", "scale", ["variable.bulb_l"])
RIG.expr("switchbox", "scale", ["variable.box"])

PRE_ANIMATION = [
    "variable.cur = query.property('epf:anim');",
    "variable.astart = (variable.cur != variable.prev) ? query.life_time : variable.astart;",
    "variable.prev = variable.cur;",
    "variable.at = query.life_time - variable.astart;",
    f"variable.bulb_r = math.clamp({BULB_R}, 0, 1.3);",
    f"variable.bulb_l = math.clamp({BULB_L}, 0, 1);",
    f"variable.box = math.clamp({BOX}, 0, 1);",
]
INITIALIZE = ["variable.prev = -1;", "variable.astart = 0;", "variable.at = 0;"]
PART_VISIBILITY = {"bulb_r": "variable.bulb_r > 0.01", "bulb_l": "variable.bulb_l > 0.01",
                   "switchbox": "variable.box > 0.01"}
