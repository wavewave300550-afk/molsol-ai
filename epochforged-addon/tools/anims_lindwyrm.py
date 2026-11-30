"""
Lindwyrm - animation set (serpentine bruiser). No legs, no walking: locomotion is a
travelling wave along the 12-segment body (slither, sidewind, reverse). Actions own the
whole body curvature (coils, rushes, rears, sweeps, constriction wraps); the always-on
SEC animation adds a small ripple and cloth motion.

Conventions for serp_* (segments extend +Z, i.e. behind him): X+ lifts the following
segments, Y curls the body sideways. trunk_hi slides up (position) to rear the upper body.
"""
from __future__ import annotations

from anim_dsl import Action, Anim, add, mirror, pose

P = "animation.epf.lindwyrm."
SEG = [f"serp_{k}" for k in range(2, 13)]


def curve(yaws, pitches=None):
    """Body curve: per-segment yaw (and optional pitch) for serp_2..serp_12."""
    out = {}
    for i, s in enumerate(SEG):
        y = yaws[i] if i < len(yaws) else 0
        x = pitches[i] if pitches and i < len(pitches) else 0
        out[s] = (x, y, 0)
    return out


COIL = curve([-30, -38, -40, -40, -40, -38, -30, -12, 0, 10, 20], [0, 0, 0, 0, 0, 0, 6, 18, 22, 16, 10])
TRAIL = curve([12, 8, -6, -12, -6, 6, 12, 8, -4, -8, -4])
S_TIGHT = curve([60, 50, -40, -70, -50, 40, 70, 50, -30, -40, -20])
STRAIGHT = curve([0] * 11)
UPPER = {
    "chest": (0, -8, 0), "head": (-4, 10, 0), "torso": (4, 0, 0),
    "arm_r": (-32, 0, -14), "forearm_r": (-62, 0, 0), "arm_l": (-26, 0, 16), "forearm_l": (-58, 0, 0),
}
STANCE = dict(UPPER, **COIL)
GLOVE = pose(STANCE, arm_l=(-70, 0, -20), forearm_l=(-95, 0, 0), arm_r=(-55, 0, 32), forearm_r=(-80, 0, 0),
             head=(6, 14, 4))
RISE = {"trunk_hi.p": (0, 8, 0), "serp_g": (0, 0, 0)}

ACTIONS = []


def action(name, length, aid, loop=False):
    a = Anim(P + name, length, loop=loop)
    ACTIONS.append(Action(name, aid, a))
    return a


def S(*bases, **kw):
    return pose(STANCE, *bases, **kw)


# ----------------------------------------------------------------------------- 1 intro: uncoil, rise, adjust glove
a = action("intro", 3.6, 1)
low = pose(STANCE, curve([-50, -55, -60, -60, -60, -55, -50, -45, -40, -30, -20]), **{"trunk_hi.p": (0, -6, 0)},
           head=(30, 0, 0), chest=(20, 0, 0), arm_r=(10, 0, -10), arm_l=(10, 0, 10))
a.key(0, low).key(0.6, low, "lin").key(1.4, pose(STANCE, S_TIGHT, **{"trunk_hi.p": (0, -2, 0)}, head=(10, 0, 0)), "smooth")
a.key(2.0, pose(STANCE, RISE, head=(-10, 0, 0)), "back").key(2.4, pose(GLOVE, **{"trunk_hi.p": (0, 3, 0)}), "smooth")
a.key(2.7, pose(GLOVE, forearm_l=(-100, 0, 10), **{"trunk_hi.p": (0, 3, 0)}), "smooth")
a.key(3.0, pose(GLOVE, **{"trunk_hi.p": (0, 2, 0)}), "smooth").key(3.6, STANCE, "smooth")
a.event("hiss", 1.2).event("rise", 1.8).sound(0.5, "scales").sound(1.2, "hiss")

# ----------------------------------------------------------------------------- 2 palm strike (basic)
a = action("palm_strike", 0.9, 2)
w = S(arm_r=(10, 0, -20), forearm_r=(-100, 0, 0), chest=(0, 30, 0), head=(0, -24, 0))
hit = S(TRAIL, arm_r=(-88, 0, -4), forearm_r=(0, 0, 0), hand_r=(-70, 0, 0), chest=(4, -28, 0), torso=(12, 0, 0), head=(0, 20, 0), **{"trunk_hi.p": (0, -1, -2)})
a.key(0, STANCE).key(0.28, w, "in").key(0.38, hit, "snap").key(0.55, hit, "lin").key(0.9, STANCE, "smooth")
a.event("hit", 0.35).sound(0.3, "whoosh")

# ----------------------------------------------------------------------------- 3 tail flick (basic, behind)
a = action("tail_flick", 0.9, 3)
cock = S(curve([20, 30, 30, 20, 10, 0, -10, -20, -30, -30, -20], [0, 0, 0, 0, 0, 0, 10, 20, 30, 20, 10]),
         head=(0, -40, 0), chest=(0, -20, 0))
whip = S(curve([-20, -30, -40, -30, -20, -10, 10, 30, 40, 40, 30]), head=(0, -40, 0), chest=(0, -20, 0))
a.key(0, STANCE).key(0.3, cock, "in").key(0.42, whip, "snap").key(0.9, STANCE, "smooth")
a.event("hit", 0.4).sound(0.35, "whoosh")

# ----------------------------------------------------------------------------- 4/5 sidewinding slips
for nm, aid, sgn in (("dodge_l", 4, 1), ("dodge_r", 5, -1)):
    a = action(nm, 0.6, aid)
    slip = S(curve([v * sgn for v in (40, 40, -30, -50, -30, 30, 40, 30, -20, -30, -10)]), torso=(0, 0, -16 * sgn))
    a.key(0, STANCE).key(0.12, slip, "snap").key(0.4, slip, "lin").key(0.6, STANCE, "smooth")
    a.sound(0.0, "scales")

# ----------------------------------------------------------------------------- 6-8 Coiling Rush
a = action("rush_coil", 0.7, 6)
crouch = pose(UPPER, S_TIGHT, **{"trunk_hi.p": (0, -4, 1)}, torso=(26, 0, 0), chest=(10, 0, 0), head=(-20, 0, 0),
              arm_r=(30, 0, -20), arm_l=(30, 0, 20))
a.key(0, STANCE).key(0.55, crouch, "in").key(0.7, add(crouch, torso=(4, 0, 0)), "lin")
a.sound(0.1, "hiss").sound(0.3, "scales")
a = action("rush_charge", 0.4, 7, loop=True)
charge = pose(UPPER, **{"trunk_hi.p": (0, -3, 0)}, torso=(40, 0, 0), chest=(10, 0, 0), head=(-34, 0, 0),
              arm_r=(60, 0, -20), arm_l=(60, 0, 20), forearm_r=(-20, 0, 0), forearm_l=(-20, 0, 0))
c_a = pose(charge, curve([35, 30, -25, -40, -25, 25, 35, 25, -15, -20, -10]))
c_b = pose(charge, curve([-35, -30, 25, 40, 25, -25, -35, -25, 15, 20, 10]))
a.key(0, c_a).key(0.2, c_b, "smooth").key(0.4, c_a, "smooth")
a.sound(0.0, "scales")
a = action("rush_slam", 1.2, 8)
rear = pose(UPPER, TRAIL, **{"trunk_hi.p": (0, 10, 0)}, torso=(-16, 0, 0), chest=(-10, 0, 0), head=(-20, 0, 0),
            arm_r=(-170, 0, -20), arm_l=(-170, 0, 20), forearm_r=(-20, 0, 0), forearm_l=(-20, 0, 0))
slam = pose(UPPER, TRAIL, **{"trunk_hi.p": (0, -5, -4)}, torso=(48, 0, 0), chest=(14, 0, 0), head=(-20, 0, 0),
            arm_r=(-60, 0, -14), arm_l=(-60, 0, 14), forearm_r=(0, 0, 0), forearm_l=(0, 0, 0))
a.key(0, c_a).key(0.38, rear, "out").key(0.55, slam, "snap").key(0.85, slam, "lin").key(1.2, STANCE, "smooth")
a.event("hit", 0.55).sound(0.55, "slam")

# ----------------------------------------------------------------------------- 9-11 Tail Scythe
EXT = curve([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 4, 6, 6, 4, 2])
for nm, aid, sgn in (("scythe_r", 9, 1), ("scythe_l", 10, -1)):
    a = action(nm, 1.1, aid)
    start = pose(UPPER, EXT, serp_2=(0, 110 * sgn, 0), chest=(0, 30 * sgn, 0), head=(0, -20 * sgn, 0),
                 torso=(10, 0, -8 * sgn))
    end = pose(UPPER, EXT, serp_2=(0, -110 * sgn, 0), chest=(0, -30 * sgn, 0), head=(0, 20 * sgn, 0),
               torso=(10, 0, 8 * sgn), arm_r=(-40, 0, -60), arm_l=(-40, 0, 60))
    a.key(0, STANCE).key(0.32, start, "in").key(0.66, end, "lin").key(0.8, add(end, serp_3=(0, -20 * sgn, 0)), "out")
    a.key(1.1, STANCE, "smooth")
    a.event("sweep", 0.32).event("sweep_end", 0.66).sound(0.3, "whoosh").sound(0.4, "scales")
a = action("scythe_spin", 1.4, 11)
sp0 = pose(UPPER, EXT, chest=(0, 30, 0), arm_r=(-60, 0, -80), arm_l=(-60, 0, 80))
a.key(0, STANCE).key(0.4, sp0, "in").key(0.9, pose(sp0, root=(0, -360, 0)), "lin")
a.key(0.905, sp0, "cut").key(1.4, STANCE, "smooth")
a.event("sweep", 0.4).event("sweep_end", 0.9).sound(0.4, "whoosh").sound(0.6, "whoosh")

# ----------------------------------------------------------------------------- 12-14 Constriction
a = action("constrict_lunge", 0.8, 12)
reach = pose(UPPER, curve([-60, -60, -50, -30, -10, 10, 20, 10, 0, 0, 0]), **{"trunk_hi.p": (0, 2, -3)},
             torso=(30, 0, 0), arm_r=(-90, 0, -30), arm_l=(-90, 0, 30), forearm_r=(-10, 0, 0), forearm_l=(-10, 0, 0),
             head=(-10, 0, 0))
a.key(0, STANCE).key(0.4, add(reach, torso=(-20, 0, 0)), "in").key(0.55, reach, "snap").key(0.8, reach, "lin")
a.event("close", 0.55).sound(0.5, "hiss")
WRAP = curve([-70, -75, -80, -80, -75, -70, -40, -10, 10, 20, 20], [0, 4, 8, 8, 4, 0, 0, 10, 16, 12, 8])
hold = pose(UPPER, WRAP, **{"trunk_hi.p": (0, 4, -2)}, torso=(24, 0, 0), chest=(6, 0, 0), head=(10, 0, 0),
            arm_r=(-70, 0, 20), arm_l=(-70, 0, -20), forearm_r=(-40, 0, 0), forearm_l=(-40, 0, 0))
a = action("constrict_hold", 1.0, 13, loop=True)
a.key(0, hold).key(0.5, add(hold, serp_2=(0, -6, 0), serp_3=(0, -6, 0), serp_4=(0, -6, 0), torso=(4, 0, 0)), "smooth")
a.key(1.0, hold, "smooth")
a.sound(0.0, "squeeze")
a = action("constrict_release", 0.8, 14)
a.key(0, hold).key(0.25, pose(UPPER, S_TIGHT, torso=(-10, 0, 0)), "snap").key(0.8, STANCE, "smooth")
a.sound(0.0, "scales")

# ----------------------------------------------------------------------------- 15/16 Serpent Fang
a = action("fang_lunge", 0.65, 15)
lunge = pose(UPPER, STRAIGHT, **{"trunk_hi.p": (0, -2, -4)}, torso=(44, 0, 0), chest=(10, 0, 0), head=(-36, 0, 0),
             arm_r=(-80, 0, -30), arm_l=(-80, 0, 30), forearm_r=(-30, 0, 0), forearm_l=(-30, 0, 0))
coilb = pose(UPPER, S_TIGHT, **{"trunk_hi.p": (0, -3, 2)}, torso=(-6, 0, 0), head=(-14, 0, 0), arm_r=(20, 0, -30),
             arm_l=(20, 0, 30), forearm_r=(-90, 0, 0), forearm_l=(-90, 0, 0))
a.key(0, STANCE).key(0.32, coilb, "in").key(0.4, lunge, "snap").key(0.65, lunge, "lin")
a.event("dash", 0.35).sound(0.05, "hiss").sound(0.33, "scales")
a = action("fang_combo", 1.3, 16)
cr = pose(lunge, TRAIL, arm_r=(-150, 0, -40), chest=(0, 25, 0), torso=(20, 0, 0), head=(-10, 0, 0))
cr_hit = pose(lunge, TRAIL, arm_r=(-30, 0, 30), chest=(0, -30, 0), torso=(30, 0, 0), head=(-10, 0, 0))
cl = pose(cr_hit, arm_l=(-150, 0, 40))
cl_hit = pose(cr_hit, arm_l=(-30, 0, -30), chest=(0, 30, 0), arm_r=(-60, 0, -20))
bite0 = pose(cl_hit, head=(-40, 0, 0), neck=(-10, 0, 0), torso=(10, 0, 0), **{"trunk_hi.p": (0, 2, 0)})
bite = pose(cl_hit, head=(20, 0, 0), neck=(16, 0, 0), torso=(50, 0, 0), **{"trunk_hi.p": (0, -2, -5)})
a.key(0, lunge).key(0.08, cr, "in").key(0.16, cr_hit, "snap").key(0.45, cl, "smooth").key(0.55, cl_hit, "snap")
a.key(0.85, bite0, "in").key(0.95, bite, "snap").key(1.3, STANCE, "smooth")
a.event("hit1", 0.15).event("hit2", 0.55).event("hit3", 0.95).sound(0.12, "swish").sound(0.5, "swish").sound(0.93, "bite")

# ----------------------------------------------------------------------------- 17-19 Royal Guard Breaker
a = action("guard_palms", 1.2, 17)
p1w = S(arm_r=(10, 0, -20), forearm_r=(-110, 0, 0), chest=(0, 30, 0))
p1 = S(arm_r=(-90, 0, -4), forearm_r=(0, 0, 0), hand_r=(-70, 0, 0), chest=(4, -30, 0), torso=(14, 0, 0),
       **{"trunk_hi.p": (0, -1, -2)})
p2w = pose(p1, arm_l=(10, 0, 20), forearm_l=(-110, 0, 0), chest=(0, -30, 0))
p2 = S(arm_l=(-90, 0, 4), forearm_l=(0, 0, 0), hand_l=(-70, 0, 0), arm_r=(-90, 0, -4), forearm_r=(0, 0, 0),
       chest=(4, 0, 0), torso=(22, 0, 0), **{"trunk_hi.p": (0, -2, -3)})
a.key(0, STANCE).key(0.25, p1w, "in").key(0.35, p1, "snap").key(0.6, p2w, "smooth").key(0.75, p2, "snap")
a.key(1.2, STANCE, "smooth")
a.event("hit1", 0.35).event("hit2", 0.75).sound(0.32, "palm").sound(0.72, "palm")
a = action("guard_slam", 1.0, 18)
up = pose(UPPER, COIL, **{"trunk_hi.p": (0, 9, 0)}, torso=(-12, 0, 0), arm_r=(-160, 0, -30), arm_l=(-160, 0, 30))
down = pose(UPPER, COIL, **{"trunk_hi.p": (0, -6, 0)}, torso=(36, 0, 0), arm_r=(-40, 0, -60), arm_l=(-40, 0, 60))
a.key(0, STANCE).key(0.35, up, "out").key(0.5, down, "snap").key(0.75, down, "lin").key(1.0, STANCE, "smooth")
a.event("hit", 0.5).sound(0.5, "slam")
a = action("guard_tail", 1.0, 19)
lift = S(curve([0, 10, 20, 30, 20, 10, 0, 0, 0, 0, 0], [0, 0, 0, 10, 30, 40, 40, 30, 20, 10, 0]), head=(0, 30, 0))
smack = S(curve([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, -6, -8, -8, -6, -4, 0, 0]), head=(0, 30, 0),
          torso=(-6, 0, 0))
a.key(0, STANCE).key(0.4, lift, "in").key(0.55, smack, "snap").key(0.75, smack, "lin").key(1.0, STANCE, "smooth")
a.event("hit", 0.55).sound(0.5, "slam")

# ----------------------------------------------------------------------------- 20-23 Ultimate: Sovereign Coil
a = action("ult_rise", 2.4, 20)
regal = pose(UPPER, COIL, **{"trunk_hi.p": (0, 12, 0)}, torso=(-8, 0, 0), chest=(-6, 0, 0), head=(-18, 0, 0),
             arm_r=(-40, 0, -85), arm_l=(-40, 0, 85), forearm_r=(-20, 0, 0), forearm_l=(-20, 0, 0))
a.key(0, STANCE).key(0.8, pose(STANCE, **{"trunk_hi.p": (0, -4, 0)}, torso=(20, 0, 0)), "smooth")
a.key(1.6, regal, "out").key(2.4, add(regal, head=(4, 0, 0)), "smooth")
a.event("coil", 1.4).sound(0.8, "hiss").sound(1.4, "scales")
a = action("ult_command", 2.0, 21, loop=True)
cm1 = pose(regal, arm_r=(-110, 0, -40), forearm_r=(-50, 0, 0), head=(-10, 12, 0))
cm2 = pose(regal, arm_l=(-110, 0, 40), forearm_l=(-50, 0, 0), head=(-10, -12, 0))
a.key(0, cm1).key(1.0, cm2, "smooth").key(2.0, cm1, "smooth")
for nm, aid, sgn in (("ult_crush", 22, 1), ("ult_crush_b", 23, -1)):
    a = action(nm, 1.0, aid)
    lean = pose(regal, chest=(0, 20 * sgn, 0), arm_r=(-170, 0, -20), arm_l=(-170, 0, 20))
    sl = pose(UPPER, COIL, **{"trunk_hi.p": (0, -4, -6)}, torso=(50, 0, 0), chest=(0, -10 * sgn, 0),
              arm_r=(-60, 0, -20), arm_l=(-60, 0, 20))
    a.key(0, regal).key(0.35, lean, "in").key(0.5, sl, "snap").key(0.7, sl, "lin").key(1.0, regal, "smooth")
    a.event("hit", 0.5).sound(0.5, "slam")
a = action("ult_final", 2.2, 24)
clench = pose(regal, arm_r=(-60, 0, 30), arm_l=(-60, 0, -30), forearm_r=(-110, 0, 0), forearm_l=(-110, 0, 0),
              head=(10, 0, 0), chest=(10, 0, 0))
spent = pose(STANCE, **{"trunk_hi.p": (0, -5, 0)}, torso=(30, 0, 0), head=(26, 0, 0), arm_r=(0, 0, -10), arm_l=(0, 0, 10))
a.key(0, regal).key(0.6, clench, "smooth").key(0.8, add(clench, chest=(6, 0, 0)), "snap").key(1.3, clench, "lin")
a.key(1.7, spent, "smooth").key(2.2, spent, "lin")
a.event("squeeze", 0.8).sound(0.7, "squeeze")

# ----------------------------------------------------------------------------- 25 phase shift: Unfurl
a = action("phase_shift", 2.0, 25)
hissp = pose(UPPER, TRAIL, **{"trunk_hi.p": (0, 9, 0)}, torso=(-14, 0, 0), head=(-26, 0, 0), arm_r=(-30, 0, -70),
             arm_l=(-30, 0, 70), forearm_r=(-60, 0, 0), forearm_l=(-60, 0, 0))
slamp = pose(UPPER, curve([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 10, 20, 30, 20, 0, -10, -10, -6, 0]),
             **{"trunk_hi.p": (0, 4, 0)}, torso=(10, 0, 0), head=(-10, 0, 0))
a.key(0, STANCE).key(0.6, hissp, "smooth").key(0.85, pose(hissp, curve([0] * 11, [0, 0, 10, 30, 50, 40, 20, 10, 0, 0, 0])),
                                                  "in")
a.key(1.0, slamp, "snap").key(1.4, slamp, "lin").key(2.0, STANCE, "smooth")
a.event("slam", 1.0).sound(0.4, "hiss").sound(1.0, "slam")

# ----------------------------------------------------------------------------- 26 defeat / 27 taunt / 28 stagger
a = action("defeat", 3.6, 26)
sway = S(torso=(-10, 0, 12), head=(-10, 0, 10))
lowd = pose(UPPER, curve([-20, -20, -20, -20, -20, -20, -20, -20, -20, -20, -20]), **{"trunk_hi.p": (0, -6, 0)},
            torso=(34, 0, 0), head=(30, 0, 0), arm_r=(0, 0, -10), arm_l=(0, 0, 10))
bow = pose(lowd, head=(44, 0, 0), torso=(44, 0, 0), **{"trunk_hi.p": (0, -8, 0)})
a.key(0, STANCE).key(0.6, sway, "smooth").key(1.4, lowd, "smooth").key(2.4, add(lowd, head=(-10, 0, 0)), "smooth")
a.key(3.1, bow, "smooth").key(3.6, bow, "lin")
a.event("fade", 3.2).sound(0.4, "hiss")
a = action("taunt", 2.0, 27)
a.key(0, STANCE).key(0.5, GLOVE, "smooth").key(1.1, pose(GLOVE, forearm_l=(-100, 0, 12)), "smooth")
beckon = S(arm_r=(-80, 0, -10), forearm_r=(-40, 0, 0), hand_r=(-40, 0, 0), head=(4, 0, 10))
a.key(1.4, beckon, "smooth").key(1.6, pose(beckon, hand_r=(10, 0, 0)), "snap").key(2.0, STANCE, "smooth")
a.sound(1.5, "hiss")
a = action("stagger", 1.4, 28)
st = pose(STANCE, **{"trunk_hi.p": (0, -4, 1)}, torso=(30, 0, 10), head=(20, 0, -10), arm_r=(10, 0, -30),
          arm_l=(10, 0, 30))
a.key(0, STANCE).key(0.2, st, "snap").key(1.0, add(st, head=(5, 0, 0)), "lin").key(1.4, STANCE, "smooth")

assert len({x.id for x in ACTIONS}) == len(ACTIONS)

# ----------------------------------------------------------------------------- locomotion: travelling waves
D = "query.modified_distance_moved"
SPD = "math.clamp(query.modified_move_speed, 0, 1)"
T = "query.life_time"


def slither(name, freq, amp, lam, lean, reverse=False, side=0):
    a = Anim(P + name, 1.0, loop=True)
    sign = -1 if reverse else 1
    for i, s in enumerate(SEG):
        k = i + 1
        grow = 0.6 + k * 0.08
        a.expr(s, "rotation", [0, f"math.sin(({D} * {freq} + {T} * 30) * {sign} - {k * lam}) * {amp * grow} * "
                                  f"(0.35 + {SPD})", 0])
    a.expr("trunk_lo", "rotation", [0, f"math.sin(({D} * {freq}) * {sign}) * 6 * {SPD}", side * 8])
    a.expr("hips", "rotation", [lean, f"-math.sin(({D} * {freq}) * {sign}) * 6 * {SPD}", -side * 6])
    for b, v in UPPER.items():
        if b == "torso":
            continue
        a.expr(b, "rotation", list(v))
    a.expr("torso", "rotation", [UPPER["torso"][0] + lean * 0.5, 0, 0])
    return a


IDLE = Anim(P + "idle", 3.0, loop=True)
IDLE.key(0, STANCE).key(1.5, add(STANCE, chest=(-2, 0, 0), serp_9=(3, 0, 0), serp_11=(4, 6, 0),
                                 **{"trunk_hi.p": (0, 0.5, 0)}), "smooth").key(3.0, STANCE, "smooth")
WALK = slither("walk", 50, 26, 38, 4)
RUN = slither("run", 64, 34, 42, 14)
STRAFE_L = slither("strafe_l", 56, 40, 55, 2, side=1)
STRAFE_R = slither("strafe_r", 56, 40, 55, 2, side=-1)
BACK = slither("back", 46, 22, 38, -4, reverse=True)
LOCO = {"idle": IDLE, "walk": WALK, "run": RUN, "strafe_l": STRAFE_L, "strafe_r": STRAFE_R, "back": BACK}

# ----------------------------------------------------------------------------- secondary: ripple + cloth
GS = "math.clamp(query.ground_speed, 0, 8)"
SEC = Anim(P + "secondary", 1.0, loop=True)
for i, s in enumerate(SEG):
    k = i + 1
    SEC.expr(s, "rotation", [f"math.sin({T} * 70 - {k * 30}) * {0.5 + k * 0.35}", f"math.sin({T} * 55 - {k * 35}) * "
                                                                              f"{1 + k * 0.45}", 0])
SEC.expr("serp_tip", "rotation", [f"math.sin({T} * 140) * 10", f"math.sin({T} * 110) * 18", 0])
SEC.expr("drape", "rotation", [f"4 + math.sin({T} * 90) * 3 + {GS} * 5", 0, f"math.sin({T} * 70) * 3"])
SEC.expr("tunic_f", "rotation", [f"-2 - {GS} * 3 + math.sin({T} * 100) * 2", 0, 0])
SEC.expr("tunic_b", "rotation", [f"3 + {GS} * 4 + math.sin({T} * 100 + 40) * 2", 0, 0])
for k, ph in ((1, 0), (2, 70)):
    SEC.expr(f"tassel_{k}", "rotation", [f"math.sin({T} * 150 + {ph}) * 8 - {GS} * 4", 0, f"math.sin({T} * 120 + {ph}) * 8"])
SEC.expr("hair", "rotation", [f"math.sin({T} * 80) * 1", 0, 0])
SEC.expr("chest", "rotation", [f"math.sin({T} * 90) * 1.2", 0, 0])
SEC.expr("head", "rotation", ["query.target_x_rotation * 0.5 * (query.property('epf:anim') == 0)", 0, 0])

RIG = None
PRE_ANIMATION = [
    "variable.cur = query.property('epf:anim');",
    "variable.astart = (variable.cur != variable.prev) ? query.life_time : variable.astart;",
    "variable.prev = variable.cur;",
    "variable.at = query.life_time - variable.astart;",
]
INITIALIZE = ["variable.prev = -1;", "variable.astart = 0;", "variable.at = 0;"]
PART_VISIBILITY: dict = {}
