"""
Red Dragon - animation set (aerial fire mage).

Layering: the always-on SEC animation owns the wings' and tail's base pose plus a
time-driven flap (intensity `variable.flap`, chosen per action in pre_animation) and the
tail's travelling sway. Action animations add relative wing/tail motion on top
(beats, folds, lashes) and own the body pose completely.

Wing conventions: right wing extends to -X (raise = Z-, sweep back = Y-), left wing
mirrors it. Tail segments extend +Z (droop = X-).
"""
from __future__ import annotations

from anim_dsl import Action, Anim, add, mirror, pose, ramp

P = "animation.epf.red_dragon."

STANCE = {
    "hips": (0, 10, 0), "torso": (6, 0, 0), "chest": (0, -8, 0), "head": (-4, 6, 0),
    "arm_r": (-72, 0, -18), "forearm_r": (-70, 0, 0), "hand_r": (-20, 0, 0),
    "arm_l": (-12, 0, 42), "forearm_l": (-22, 0, 0),
    "leg_r": (-58, 0, -6), "shin_r": (88, 0, 0), "leg_l": (14, 0, 8), "shin_l": (34, 0, 0),
}
BREATHE = add(STANCE, chest=(-2, 0, 0), head=(-2, 0, 0), arm_l=(0, 0, 4), root__p=(0, 0.4, 0))
CROUCH = pose(STANCE, **{"root.p": (0, -4, 0)}, torso=(30, 0, 0), leg_r=(-80, 0, -4), shin_r=(110, 0, 0),
              leg_l=(-30, 0, 6), shin_l=(90, 0, 0), arm_r=(-30, 0, -40), arm_l=(-30, 0, 40), head=(-20, 0, 0))
KNEEL = {"root.p": (0, -5.2, 0), "torso": (24, 0, 0), "head": (-6, 0, 0),
         "leg_r": (-86, 0, -4), "shin_r": (88, 0, 0), "leg_l": (6, 0, 6), "shin_l": (94, 0, 0)}
# wing offsets added on top of the SEC base pose
WINGS_UP = {"wing_r": (0, 10, -45), "wing_l": (0, -10, 45), "wing_r2": (0, -10, -25), "wing_l2": (0, 10, 25)}
WINGS_FWD = {"wing_r": (0, 70, 20), "wing_l": (0, -70, -20), "wing_r2": (0, 40, 30), "wing_l2": (0, -40, -30)}
WINGS_WIDE = {"wing_r": (0, 30, -10), "wing_l": (0, -30, 10), "wing_r2": (0, -25, 0), "wing_l2": (0, 25, 0),
              "wing_r3": (0, 0, -30), "wing_l3": (0, 0, 30)}
WINGS_FOLD = {"wing_r": (0, -40, 30), "wing_l": (0, 40, -30), "wing_r2": (0, 60, 40), "wing_l2": (0, -60, -40)}

ACTIONS = []


def action(name, length, aid, loop=False):
    a = Anim(P + name, length, loop=loop)
    ACTIONS.append(Action(name, aid, a))
    return a


def S(*bases, **kw):
    return pose(STANCE, *bases, **kw)


# ----------------------------------------------------------------------------- 1 intro: descend, land, ignite
a = action("intro", 3.6, 1)
sky = pose(STANCE, WINGS_UP, **{"root.p": (0, 40, 0)}, leg_r=(-20, 0, -4), shin_r=(40, 0, 0), arm_r=(-20, 0, -50), arm_l=(-20, 0, 50))
land = pose(CROUCH, WINGS_WIDE)
ignite = S(arm_r=(-95, 0, -8), forearm_r=(-80, 0, 0), hand_r=(-30, 0, 0), head=(4, 10, 0), chest=(0, 10, 0))
flex = S(WINGS_WIDE, arm_l=(-40, 0, 70), forearm_l=(-60, 0, 0), head=(-10, -6, 0), chest=(-6, -10, 0))
a.key(0, sky).key(0.5, pose(sky, WINGS_FWD, **{"root.p": (0, 22, 0)}), "smooth")
a.key(0.9, pose(sky, **{"root.p": (0, 6, 0)}), "in").key(1.2, land, "snap").key(1.8, S(), "out")
a.key(2.2, ignite, "back").key(2.6, flex, "smooth").key(3.1, flex, "lin").key(3.6, STANCE, "smooth")
a.event("land", 1.2).event("ignite", 2.2).event("roar", 2.6)
a.sound(0.0, "wing").sound(0.5, "wing").sound(1.2, "land").sound(2.2, "ignite").sound(2.6, "roar")
a.particle(2.2, "flame", "palm")

# ----------------------------------------------------------------------------- 2 claw rake (basic)
a = action("claw_rake", 0.9, 2)
w1 = S(arm_r=(-150, 0, -40), forearm_r=(-20, 0, 0), chest=(0, 25, 0), head=(0, -20, 0))
h1 = S(arm_r=(-40, 0, 30), forearm_r=(-10, 0, 0), chest=(6, -30, 0), torso=(14, 0, 0), head=(4, 22, 0),
       **{"root.p": (0, -0.6, -1.2)})
w2 = pose(h1, arm_l=(-150, 0, 40), forearm_l=(-20, 0, 0))
h2 = S(arm_l=(-40, 0, -30), forearm_l=(-10, 0, 0), arm_r=(-20, 0, 20), chest=(6, 30, 0), torso=(16, 0, 0),
       head=(4, -22, 0), **{"root.p": (0, -0.8, -1.6)})
a.key(0, STANCE).key(0.22, w1, "in").key(0.32, h1, "snap").key(0.46, w2, "smooth").key(0.56, h2, "snap")
a.key(0.9, STANCE, "out")
a.event("hit1", 0.3).event("hit2", 0.55).sound(0.25, "swish").sound(0.5, "swish")

# ----------------------------------------------------------------------------- 3 tail lash (basic, all-around)
a = action("tail_lash", 1.0, 3)
wind = S(hips=(0, 50, 0), chest=(0, -30, 0), tail_2=(0, -30, 0), tail_3=(0, -30, 0))
spin = S(WINGS_WIDE, hips=(0, -300, 0), tail_1=(25, 0, 0), tail_2=(20, 30, 0), tail_3=(10, 30, 0), tail_4=(0, 30, 0), chest=(0, 30, 0))
a.key(0, STANCE).key(0.25, wind, "in").key(0.55, spin, "snap").key(0.555, pose(spin, hips=(0, 60, 0)), "cut")
a.key(1.0, STANCE, "out")
a.event("hit", 0.45).sound(0.3, "whoosh")

# ----------------------------------------------------------------------------- 4/5 wing dash dodges
for nm, aid, sgn in (("dodge_l", 4, 1), ("dodge_r", 5, -1)):
    a = action(nm, 0.5, aid)
    lean = S(WINGS_FOLD, root=(0, 0, -25 * sgn), torso=(20, 0, 0), leg_r=(-30, 0, 0), leg_l=(-10, 0, 0))
    a.key(0, STANCE).key(0.08, lean, "snap").key(0.3, lean, "lin").key(0.5, STANCE, "out")
    a.sound(0.0, "wing")

# ----------------------------------------------------------------------------- 6-9 Ember Lance
a = action("lance_conjure", 0.9, 6)
up = S(WINGS_WIDE, arm_r=(-160, 0, -30), arm_l=(-160, 0, 30), forearm_r=(-20, 0, 0), forearm_l=(-20, 0, 0), head=(-14, 0, 0), chest=(-8, 0, 0))
a.key(0, STANCE).key(0.35, pose(STANCE, arm_r=(-40, 0, -60), arm_l=(-40, 0, 60)), "smooth").key(0.6, up, "back")
a.key(0.9, up, "lin")
a.event("spawn", 0.5).sound(0.3, "ignite").particle(0.5, "flame", "palm")
for nm, aid, side in (("lance_throw_r", 7, "r"), ("lance_throw_l", 8, "l")):
    a = action(nm, 0.45, aid)
    if side == "r":
        cock = pose(up, arm_r=(-170, 0, -50), forearm_r=(-60, 0, 0), chest=(0, 25, 0))
        thr = pose(up, arm_r=(-85, 0, 0), forearm_r=(0, 0, 0), hand_r=(-10, 0, 0), chest=(4, -25, 0), torso=(10, 0, 0),
                   head=(0, 18, 0))
    else:
        cock = pose(up, arm_l=(-170, 0, 50), forearm_l=(-60, 0, 0), chest=(0, -25, 0))
        thr = pose(up, arm_l=(-85, 0, 0), forearm_l=(0, 0, 0), chest=(4, 25, 0), torso=(10, 0, 0), head=(0, -18, 0))
    a.key(0, up).key(0.12, cock, "in").key(0.2, thr, "snap").key(0.45, up, "out")
    a.event("release", 0.18).sound(0.16, "whoosh")
a = action("lance_end", 0.6, 9)
a.key(0, up).key(0.6, STANCE, "smooth")

# ----------------------------------------------------------------------------- 10-12 Infernal Wingbeat
a = action("wingbeat_charge", 0.9, 10)
arch = S(torso=(-10, 0, 0), chest=(-14, 0, 0), head=(-24, 0, 0), arm_r=(-20, 0, -70), arm_l=(-20, 0, 70),
         wing_r=(0, -20, -60), wing_l=(0, 20, 60), wing_r2=(0, -40, -40), wing_l2=(0, 40, 40), wing_r3=(0, 0, -20),
         wing_l3=(0, 0, 20), **{"root.p": (0, 2, 2)})
a.key(0, STANCE).key(0.6, arch, "smooth").key(0.9, add(arch, chest=(-4, 0, 0)), "lin")
a.event("flare", 0.6).particle(0.6, "flame", "wingtip_r").particle(0.6, "flame", "wingtip_l").sound(0.2, "charge")
for nm, aid, rev in (("wingbeat_strike", 11, False), ("wingbeat_strike2", 12, True)):
    a = action(nm, 0.8, aid)
    beat = S(torso=(30, 0, 0), chest=(10, 0, 0), head=(10, 0, 0), arm_r=(-60, 0, -30), arm_l=(-60, 0, 30),
             wing_r=(0, 95, 40), wing_l=(0, -95, -40), wing_r2=(0, 50, 30), wing_l2=(0, -50, -30),
             **{"root.p": (0, -1, -2)})
    if rev:
        beat = pose(beat, hips=(0, -30, 0), chest=(10, 25, 0))
    start = arch if not rev else pose(arch, hips=(0, 30, 0))
    a.key(0, start).key(0.12, beat, "snap").key(0.35, beat, "lin").key(0.8, STANCE, "out")
    a.event("hit", 0.12).sound(0.08, "wingbeat")

# ----------------------------------------------------------------------------- 13-15 Crimson Meteor
a = action("meteor_rise", 1.0, 13)
a.key(0, STANCE).key(0.3, pose(CROUCH, WINGS_UP), "smooth").key(0.5, S(WINGS_FWD, head=(-30, 0, 0)), "snap")
a.key(1.0, S(head=(-20, 0, 0), arm_r=(-120, 0, -40), arm_l=(-120, 0, 40)), "smooth")
a.event("lift", 0.35).sound(0.35, "wingbeat").sound(0.7, "wing")
a = action("meteor_call", 1.0, 14, loop=True)
call1 = S(arm_r=(-170, 0, -25), arm_l=(-150, 0, 45), forearm_r=(-10, 0, 0), forearm_l=(-30, 0, 0), head=(-26, 0, 0),
          chest=(-10, 0, 0), leg_r=(-30, 0, -10), leg_l=(10, 0, 10), shin_r=(50, 0, 0))
call2 = pose(call1, arm_r=(-150, 0, -45), arm_l=(-170, 0, 25), forearm_r=(-30, 0, 0), forearm_l=(-10, 0, 0))
a.key(0, call1).key(0.5, call2, "smooth").key(1.0, call1, "smooth")
a.particle(0.0, "flame", "hand_r").particle(0.5, "flame", "hand_l")
a = action("meteor_dive", 0.9, 15)
dive = S(WINGS_FOLD, torso=(50, 0, 0), head=(-30, 0, 0), arm_r=(30, 0, -20), arm_l=(30, 0, 20), leg_r=(20, 0, 0), leg_l=(30, 0, 0), shin_r=(20, 0, 0))
a.key(0, call1).key(0.25, dive, "smooth").key(0.55, dive, "lin").key(0.62, pose(CROUCH, WINGS_WIDE), "snap")
a.key(0.9, STANCE, "out")
a.event("land", 0.6).sound(0.0, "wing").sound(0.6, "land")

# ----------------------------------------------------------------------------- 16 Blazing Circle
a = action("circle_cast", 1.4, 16)
raise_ = S(WINGS_WIDE, arm_r=(-175, 0, -15), arm_l=(-175, 0, 15), forearm_r=(-10, 0, 0), forearm_l=(-10, 0, 0), head=(-20, 0, 0))
slam = pose(KNEEL, WINGS_WIDE, arm_r=(-60, 0, -10), arm_l=(-60, 0, 10), forearm_r=(-10, 0, 0), forearm_l=(-10, 0, 0), torso=(40, 0, 0), head=(-14, 0, 0))
a.key(0, STANCE).key(0.45, raise_, "smooth").key(0.7, slam, "snap").key(1.05, slam, "lin").key(1.4, STANCE, "smooth")
a.event("slam", 0.7).sound(0.4, "charge").sound(0.7, "boom")
a.particle(0.45, "flame", "hand_r").particle(0.45, "flame", "hand_l")

# ----------------------------------------------------------------------------- 17-19 Dragon's Breath
a = action("breath_charge", 1.2, 17)
rear = S(WINGS_WIDE, torso=(-16, 0, 0), chest=(-22, 0, 0), neck=(-10, 0, 0), head=(-30, 0, 0), arm_r=(10, 0, -50), arm_l=(10, 0, 50), forearm_r=(-40, 0, 0), forearm_l=(-40, 0, 0), **{"root.p": (0, 1, 2)})
a.key(0, STANCE).key(0.8, rear, "smooth").key(1.1, add(rear, chest=(-4, 0, 0), head=(-6, 0, 0)), "lin")
a.key(1.2, add(rear, chest=(-6, 0, 0)), "lin")
for t in (0.2, 0.45, 0.7, 0.95):
    a.particle(t, "flame", "mouth")
a.event("charged", 1.1).sound(0.1, "charge")
a = action("breath_loop", 0.5, 18, loop=True)
blow = S(WINGS_WIDE, torso=(20, 0, 0), chest=(8, 0, 0), neck=(6, 0, 0), head=(16, 0, 0), arm_r=(20, 0, -40), arm_l=(20, 0, 40), forearm_r=(-30, 0, 0), forearm_l=(-30, 0, 0), **{"root.p": (0, 0, 1)})
a.key(0, blow).key(0.25, add(blow, head=(2, 0, 0), chest=(1, 0, 0), root__p=(0, 0, 0.4)), "smooth").key(0.5, blow, "smooth")
a = action("breath_recoil", 0.9, 19)
rec = S(WINGS_UP, torso=(-14, 0, 0), head=(-36, 0, 0), chest=(-10, 0, 0), arm_r=(-20, 0, -60), arm_l=(-20, 0, 60), **{"root.p": (0, 1, 3)})
a.key(0, blow).key(0.15, rec, "snap").key(0.45, pose(rec, head=(10, 0, 0)), "smooth").key(0.9, STANCE, "smooth")
a.particle(0.2, "smoke", "mouth").sound(0.1, "cough")

# ----------------------------------------------------------------------------- 20-22 Ultimate: Scarlet Cataclysm
a = action("ult_ascend", 2.2, 20)
cross = S(WINGS_WIDE, arm_r=(0, 0, -95), arm_l=(0, 0, 95), forearm_r=(0, 0, 0), forearm_l=(0, 0, 0), head=(-36, 0, 0), chest=(-12, 0, 0), torso=(-6, 0, 0), leg_r=(0, 0, -8), leg_l=(0, 0, 8), shin_r=(10, 0, 0), shin_l=(10, 0, 0))
a.key(0, STANCE).key(0.4, pose(CROUCH, WINGS_UP), "smooth").key(0.6, pose(cross, head=(0, 0, 0)), "snap")
a.key(1.6, cross, "smooth").key(2.2, add(cross, head=(6, 0, 0)), "smooth")
a.event("burst", 0.6).event("roar", 1.6).sound(0.6, "wingbeat").sound(1.6, "roar")
a = action("ult_cast", 2.0, 21, loop=True)
c1 = pose(cross, arm_r=(-120, 0, -50), forearm_r=(-30, 0, 0), arm_l=(-40, 0, 80), head=(-10, 10, 0))
c2 = pose(cross, arm_l=(-120, 0, 50), forearm_l=(-30, 0, 0), arm_r=(-40, 0, -80), head=(-10, -10, 0))
a.key(0, c1).key(1.0, c2, "smooth").key(2.0, c1, "smooth")
a.particle(0.0, "flame", "hand_r").particle(1.0, "flame", "hand_l")
a = action("ult_dive", 2.0, 22)
over = pose(cross, arm_r=(-178, 0, -5), arm_l=(-178, 0, 5), forearm_r=(0, 0, 0), forearm_l=(0, 0, 0), head=(-30, 0, 0))
smash = pose(KNEEL, WINGS_WIDE, arm_r=(-50, 0, -20), arm_l=(-50, 0, 20), torso=(44, 0, 0), head=(-10, 0, 0))
a.key(0, cross).key(0.55, over, "smooth").key(0.95, pose(dive, arm_r=(-178, 0, -5), arm_l=(-178, 0, 5)), "in")
a.key(1.02, smash, "snap").key(1.6, smash, "lin").key(2.0, STANCE, "smooth")
a.event("dive", 0.6).event("impact", 1.0).sound(0.55, "charge").sound(1.0, "boom")

# ----------------------------------------------------------------------------- 23 phase shift: Kindled
a = action("phase_shift", 2.0, 23)
roar = S(WINGS_WIDE, head=(-34, 0, 0), chest=(-16, 0, 0), arm_r=(-30, 0, -80), arm_l=(-30, 0, 80), forearm_r=(-40, 0, 0), forearm_l=(-40, 0, 0), **{"root.p": (0, 2, 0)})
a.key(0, STANCE).key(0.5, pose(CROUCH, WINGS_FOLD), "smooth").key(0.9, roar, "snap").key(1.5, roar, "lin")
a.key(2.0, STANCE, "smooth")
a.event("nova", 0.9).sound(0.9, "roar")

# ----------------------------------------------------------------------------- 24 defeat
a = action("defeat", 3.6, 24)
fall = S(WINGS_UP, torso=(-20, 0, 0), head=(-30, 0, 0), arm_r=(-30, 0, -60), arm_l=(-30, 0, 60))
kneel_d = pose(KNEEL, WINGS_FOLD, torso=(26, 0, 0), head=(18, 0, 0), arm_r=(-10, 0, -10), arm_l=(-10, 0, 10))
look = pose(kneel_d, head=(-14, 8, 6), torso=(14, 0, 0), arm_r=(-70, 0, -10), forearm_r=(-90, 0, 0))
slump = pose(kneel_d, head=(34, 0, 0), torso=(34, 0, 0), wing_r=(0, -50, 50), wing_l=(0, 50, -50))
a.key(0, STANCE).key(0.4, fall, "snap").key(0.8, kneel_d, "in").key(1.6, look, "smooth").key(2.4, look, "lin")
a.key(3.1, slump, "smooth").key(3.6, slump, "lin")
a.event("land", 0.8).event("ash", 3.2).sound(0.8, "land")

# ----------------------------------------------------------------------------- 25 taunt / 26 stagger
a = action("taunt", 1.8, 25)
t1 = S(arm_r=(-110, 0, -10), forearm_r=(-50, 0, 0), arm_l=(-110, 0, 10), forearm_l=(-50, 0, 0), head=(6, 0, 10))
a.key(0, STANCE).key(0.4, t1, "smooth").key(0.7, pose(t1, arm_r=(-80, 0, -30)), "smooth")
a.key(1.0, pose(t1, arm_l=(-80, 0, 30), arm_r=(-110, 0, -10)), "smooth").key(1.3, S(head=(-10, -8, -6)), "back")
a.key(1.8, STANCE, "smooth")
a.sound(1.2, "laugh")
a = action("stagger", 1.4, 26)
st = pose(KNEEL, WINGS_FOLD, torso=(30, 0, 8), head=(20, 0, -10), arm_r=(0, 0, -20), arm_l=(0, 0, 20))
a.key(0, STANCE).key(0.2, st, "snap").key(1.0, add(st, head=(4, 0, 0)), "lin").key(1.4, STANCE, "smooth")

assert len({x.id for x in ACTIONS}) == len(ACTIONS)

# ----------------------------------------------------------------------------- locomotion (hover flight)
T = "query.life_time"


def flyloco(name, lean, arms, legs, wings, sway):
    a = Anim(P + name, 1.0, loop=True)
    a.key(0, pose(STANCE, torso=(lean, 0, sway), arm_r=arms[0], arm_l=arms[1], leg_r=legs[0], leg_l=legs[1], **wings))
    return a


IDLE = Anim(P + "idle", 2.0, loop=True)
IDLE.key(0, STANCE).key(1.0, BREATHE, "smooth").key(2.0, STANCE, "smooth")
WALK = flyloco("walk", 18, ((-60, 0, -20), (-10, 0, 40)), ((-40, 0, -4), (20, 0, 6)), {}, 0)
RUN = flyloco("run", 42, ((30, 0, -30), (30, 0, 30)), ((10, 0, -4), (30, 0, 6)),
              {"wing_r": (0, -25, 10), "wing_l": (0, 25, -10)}, 0)
STRAFE_L = flyloco("strafe_l", 8, ((-50, 0, -30), (-10, 0, 50)), ((-50, 0, -10), (10, 0, 0)), {}, 14)
STRAFE_R = flyloco("strafe_r", 8, ((-50, 0, -30), (-10, 0, 50)), ((-50, 0, -10), (10, 0, 0)), {}, -14)
BACK = flyloco("back", -10, ((-30, 0, -40), (-20, 0, 40)), ((-70, 0, -4), (-30, 0, 6)), {"wing_r": (0, 20, -10),
                                                                                         "wing_l": (0, -20, 10)}, 0)
LOCO = {"idle": IDLE, "walk": WALK, "run": RUN, "strafe_l": STRAFE_L, "strafe_r": STRAFE_R, "back": BACK}

# ----------------------------------------------------------------------------- secondary: wings, tail, cloth
F = "variable.flap"
W = f"({T} * 600)"
SEC = Anim(P + "secondary", 1.0, loop=True)
SEC.expr("wing_r", "rotation", [0, f"-35 + math.sin({W} - 30) * 10 * {F}", f"-22 + math.sin({W}) * 30 * {F}"])
SEC.expr("wing_l", "rotation", [0, f"35 - math.sin({W} - 30) * 10 * {F}", f"22 - math.sin({W}) * 30 * {F}"])
SEC.expr("wing_r2", "rotation", [0, f"30 + math.sin({W} - 60) * 8 * {F}", f"-35 + math.sin({W} - 50) * 22 * {F}"])
SEC.expr("wing_l2", "rotation", [0, f"-30 - math.sin({W} - 60) * 8 * {F}", f"35 - math.sin({W} - 50) * 22 * {F}"])
SEC.expr("wing_r3", "rotation", [0, 10, f"40 + math.sin({W} - 100) * 16 * {F}"])
SEC.expr("wing_l3", "rotation", [0, -10, f"-40 - math.sin({W} - 100) * 16 * {F}"])
SEC.expr("root", "position", [0, f"math.sin({W} + 90) * 0.7 * {F}", 0])
GS = "math.clamp(query.ground_speed, 0, 8)"
for k in range(1, 8):
    droop = (-30, -10, 0, 8, 12, 12, 10)[k - 1]
    SEC.expr(f"tail_{k}", "rotation", [f"{droop} + math.sin({T} * 110 - {k * 35}) * 4 + {GS} * {1.5 if k < 3 else 0.6}",
                                       f"math.sin({T} * 85 - {k * 40}) * {3 + k * 2.2}", 0])
for nm, ph in (("coat_r", 0), ("coat_l", 40), ("coat_fl", 80), ("coat_br", 120), ("coat_bl", 160)):
    SEC.expr(nm, "rotation", [f"math.sin({T} * 140 + {ph}) * 5 + {GS} * 4", 0, f"math.sin({T} * 100 + {ph}) * 3"])
SEC.expr("hair", "rotation", [f"math.sin({T} * 160) * 1", 0, f"math.sin({T} * 120) * 1"])
SEC.expr("head", "rotation", ["query.target_x_rotation * 0.5 * (query.property('epf:anim') == 0)", 0, 0])

# ----------------------------------------------------------------------------- rig
A = {x.name: x.id for x in ACTIONS}


def cur(name):
    return f"(variable.cur == {A[name]})"


HIDE_FIRE = ["breath_charge", "breath_loop", "breath_recoil", "circle_cast", "meteor_call", "ult_cast", "ult_dive",
             "wingbeat_charge", "wingbeat_strike", "wingbeat_strike2", "stagger"]
PALM = " - ".join(["1", f"{cur('intro')} * (1 - {ramp(2.1, 2.3)})", f"{cur('defeat')} * {ramp(1.0, 2.6)}"] +
                  [cur(n) for n in HIDE_FIRE])
AURA = " + ".join([f"{cur('ult_ascend')} * {ramp(1.0, 1.7)}", cur("ult_cast"), f"{cur('ult_dive')} * (1 - {ramp(1.0, 1.4)})",
                   f"{cur('phase_shift')} * ({ramp(0.8, 1.0)} - {ramp(1.4, 1.8)}) * 0.6"])
FLAP = {"intro": f"(variable.at < 1.2 ? 1.6 : (variable.at < 1.8 ? 0.3 : 1))",
        "circle_cast": "(variable.at < 0.55 ? 1 : 0.12)", "defeat": "(variable.at < 0.8 ? 1.2 : 0)",
        "meteor_rise": "1.8", "meteor_call": "1.3", "meteor_dive": "0.4", "ult_ascend": "1.6", "ult_cast": "1.2",
        "ult_dive": "(variable.at < 1.0 ? 0.5 : 0.1)", "wingbeat_charge": "0.1", "wingbeat_strike": "0",
        "wingbeat_strike2": "0", "breath_loop": "0.6", "stagger": "0.1", "phase_shift": "0.4", "tail_lash": "0.6"}
flap_expr = "1"
for nm, e in FLAP.items():
    flap_expr = f"({cur(nm)} ? {e} : {flap_expr})"
RIG = Anim(P + "rig", 1.0, loop=True)
RIG.expr("palm_fire", "scale", ["variable.palm"])
RIG.expr("aura_r", "scale", ["variable.aura"])
RIG.expr("aura_l", "scale", ["variable.aura"])

PRE_ANIMATION = [
    "variable.cur = query.property('epf:anim');",
    "variable.astart = (variable.cur != variable.prev) ? query.life_time : variable.astart;",
    "variable.prev = variable.cur;",
    "variable.at = query.life_time - variable.astart;",
    f"variable.palm = math.clamp({PALM}, 0, 1);",
    f"variable.aura = math.clamp({AURA}, 0, 1.2);",
    f"variable.flap = {flap_expr};",
]
INITIALIZE = ["variable.prev = -1;", "variable.astart = 0;", "variable.at = 0;", "variable.flap = 1;"]
PART_VISIBILITY = {"palm_fire": "variable.palm > 0.01", "aura_r": "variable.aura > 0.01", "aura_l": "variable.aura > 0.01"}

# base pose of the SEC layer (used only by the offline pose previewer)
PREVIEW_BASE = {"wing_r": (0, -35, -22), "wing_l": (0, 35, 22), "wing_r2": (0, 30, -35), "wing_l2": (0, -30, 35),
                "wing_r3": (0, 10, 40), "wing_l3": (0, -10, -40),
                **{f"tail_{k}": ((-30, -10, 0, 8, 12, 12, 10)[k - 1], 0, 0) for k in range(1, 8)}}
