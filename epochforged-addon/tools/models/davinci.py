"""Boss 001 - Leonardo da Vinci, Fighter / Inventor.

Faithful to the reference sheet: long wavy brown hair in a loose low ponytail,
amber eyes, white open-collar shirt with billowing sleeves, dark brocade vest,
crossed leather straps with gold medallions, burgundy mantle and cape with gold
laurel trim and a compass-rose emblem, burgundy sash over a brown belt, white
tunic tails, dark trousers, knee-high brown boots with gold fleur ornaments,
a brass mechanical LEFT arm (gear ring, pistons, segmented fingers) and a
brass drafting compass in the right hand. Hidden rigs: four Vitruvian arms with
the golden circle-and-square, and the Aerial Screw.
"""
from __future__ import annotations

import math

from .common import (Model, anime_face, circle, hx, line, m_brass, m_brocade, m_cog, m_fabric, m_hair,
                     m_leather, m_skin, m_solid, m_steel, m_trim_cloth, m_wood, mix, noise, shade)

SKIN = "f2d0b4"
HAIR = ("6e4329", "4a2a17", "a7764a")
SHIRT = "f3eee2"
SHIRT_FOLD = "d6cab4"
VEST = ("3b261a", "5d3d27")
LEATHER = "6d4527"
BURG = "7f1f2d"
BURG_D = "561420"
GOLD = "d9ab4a"
TROUSER = "2f2725"
BOOT = "50301d"
BRASS = ("c9953f", "8a5c22", "f2d080")

skin = m_skin(SKIN)
hair = m_hair(*HAIR)
shirt = m_fabric(SHIRT, SHIRT_FOLD, fold_period=3)
trouser = m_fabric(TROUSER, "241d1b", fold_period=4)
boot = m_leather(BOOT, "33200f", "7a5236")
brass = m_brass(*BRASS)
brass_panel = m_brass(*BRASS, panel=3)
steel = m_steel()
burg_cloth = m_fabric(BURG, BURG_D, fold_period=4)
gold = m_brass("e2b552", "9c6d1e", "fff0b0", rivets=False)
wood = m_wood("7a4e2b", "5a3519")
linen = m_fabric("efe3c4", "c9b48c", fold_period=3, horizontal=True)


def mirror_x(origin, size):
    return (-(origin[0] + size[0]), origin[1], origin[2])


# --------------------------------------------------------------------------- bespoke face painters

def chest_front(f):
    """Open white shirt with a skin V, brocade vest panels, burgundy lapels and crossed straps."""
    u, v = f.u, f.v
    du = abs(u - 0.5)
    col = shade(hx(VEST[0]), noise(f, 0.03))
    if (f.x % 5 in (1, 3)) and (f.y % 5 == 2):
        col = hx(VEST[1])
    if du < 0.2:                                            # open vest shows the shirt
        col = shade(hx(SHIRT), -0.06 if f.x % 3 == 0 else 0)
    if du < 0.13 - v * 0.2 and v < 0.62:                   # open collar: skin
        col = hx("ecc3a2")
    if 0.13 - v * 0.2 <= du < 0.16 - v * 0.2 and v < 0.62:
        col = hx(SHIRT_FOLD)
    if u < 0.12 or u > 0.88:                                # burgundy mantle lapels with gold edge
        col = hx(BURG) if not (0.10 <= u < 0.12 or 0.88 < u <= 0.90) else hx(GOLD)
    for a, b in ((0.16, 0.96), (0.84, 0.04)):               # crossed bandolier straps
        t = (u - a) / (b - a) if b != a else 0
        if 0 <= t <= 1 and abs(v - t) < 0.085:
            col = shade(hx(LEATHER), -0.12 if abs(v - t) > 0.05 else 0.04)
    for cx, cy in ((0.30, 0.30), (0.70, 0.30)):              # gold medallions
        d = math.hypot((u - cx) * f.w, (v - cy) * f.h)
        if d < 1.6:
            col = hx("fbe39a") if d < 0.7 else hx(GOLD)
    return col


def chest_back(f):
    col = shade(hx(VEST[0]), noise(f, 0.03))
    if f.v < 0.22:
        col = hx(BURG)
    t = f.u
    if abs(f.v - (0.2 + t * 0.8)) < 0.08 or abs(f.v - (0.2 + (1 - t) * 0.8)) < 0.08:
        col = shade(hx(LEATHER), -0.1)
    return col


def chest_side(f):
    col = shade(hx(SHIRT), -0.05 if f.y % 3 == 0 else 0) if f.v > 0.25 else hx(BURG)
    if 0.35 < f.v < 0.95 and (f.u < 0.35 or f.u > 0.65):
        col = shade(hx(VEST[0]), noise(f, 0.03))
    return col


def abdomen_front(f):
    u = f.u
    col = shade(hx(VEST[0]), noise(f, 0.03))
    if abs(u - 0.5) < 0.2:
        col = shade(hx(SHIRT), -0.05 if f.x % 3 == 0 else 0)
    for a, b in ((0.16, 0.96), (0.84, 0.04)):
        pass
    if u < 0.1 or u > 0.9:
        col = hx(BURG)
    # strap continuation toward the hips
    if abs(u - 0.78) < 0.08 or abs(u - 0.22) < 0.08:
        col = shade(hx(LEATHER), -0.1)
    return col


def hips_painter(f):
    """Brown belt with gold buckle over a burgundy sash, white tunic below."""
    v = f.v
    if v < 0.3:
        col = shade(hx("4a2c17"), noise(f, 0.04))
        if f.face == "north" and abs(f.u - 0.5) < 0.12:
            col = hx("f0d27a") if (abs(f.u - 0.5) > 0.06 or abs(v - 0.15) > 0.08) else hx("8a5c22")
        if f.y == 0:
            col = shade(col, 0.15)
    elif v < 0.68:
        col = hx(BURG) if f.x % 3 else hx(BURG_D)
        col = shade(col, noise(f, 0.03))
    else:
        col = shade(hx(SHIRT), -0.06 if f.x % 3 == 0 else 0)
    return col


def boot_front(f):
    col = boot(f)
    cx = f.w / 2
    # gold fleur-de-lis ornament on the shin and toe line
    x, y = f.x + 0.5 - cx, f.y
    if f.h > 10:
        if y in (5, 6, 7, 8) and abs(x) < 0.6:
            col = hx(GOLD)
        if y == 6 and abs(x) < 1.8:
            col = hx(GOLD)
        if y in (4, 9) and 0.5 < abs(x) < 1.6:
            col = hx("b98a2e")
    return col


def cape_outer(segment, half):
    """Burgundy cape outside with gold trim; the lowest segment carries laurel + compass rose."""
    def p(f):
        col = hx(BURG) if f.x % 4 else hx(BURG_D)
        col = shade(col, noise(f, 0.03))
        if f.face == "north":                               # lining
            return shade(hx("3e0e16"), noise(f, 0.03))
        outer_edge = (f.x <= 1) if half == "r" else (f.x >= f.w - 2)
        if f.face in ("south",) and outer_edge:
            col = hx(GOLD)
        if f.face in ("east", "west"):
            col = hx(GOLD) if f.y % 3 else hx("b98a2e")
        if segment == 3 and f.face == "south":
            if f.y >= f.h - 2:
                col = hx(GOLD)
            elif f.y >= f.h - 4 and (f.x + f.y) % 2 == 0:
                col = mix(col, hx(GOLD), 0.75)
            # laurel sprigs
            if f.h - 9 < f.y < f.h - 4 and (f.x % 4 == 1) and (f.y % 2 == 0):
                col = hx("caa047")
        return col
    return p


def cape_emblem(setp, w, h):
    """Compass-rose / Vitruvian circle embroidered on the lower left cape panel."""
    cx, cy, r = w * 0.5, h * 0.42, min(w, h) * 0.3
    g = hx(GOLD)
    circle(setp, cx, cy, r, g)
    line(setp, cx - r, cy, cx + r, cy, g, 0.8)
    line(setp, cx, cy - r, cx, cy + r, g, 0.8)
    line(setp, cx - r * 0.7, cy - r * 0.7, cx + r * 0.7, cy + r * 0.7, hx("b98a2e"), 0.6)
    line(setp, cx + r * 0.7, cy - r * 0.7, cx - r * 0.7, cy + r * 0.7, hx("b98a2e"), 0.6)


def shoulder_flap(outer_face):
    base = m_trim_cloth(BURG, GOLD, trim_px=2, edges=("bottom",))

    def p(f):
        col = base(f)
        if f.face == outer_face:
            d = math.hypot((f.u - 0.5) * f.w, (f.v - 0.45) * f.h)
            if d < 1.8:
                col = hx("fbe39a") if d < 0.8 else hx(GOLD)
        return col
    return p


def sleeve_cuff(f):
    col = shirt(f)
    if f.v > 0.72:
        col = shade(hx(SHIRT), -0.1 if f.x % 2 else 0.02)
    return col


# --------------------------------------------------------------------------- model

def build() -> Model:
    m = Model("geometry.epf.davinci", seed=1452)
    m.bone("root", (0, 0, 0))
    hips = m.bone("hips", (0, 16, 0), "root", density=2)
    hips.add((-3.2, 15.2, -1.9), (6.4, 3.6, 3.8), hips_painter)
    hips.loc("waist", (0, 16.5, 0))

    torso = m.bone("torso", (0, 18.6, 0), "hips", density=2)
    torso.add((-3.0, 18.4, -1.75), (6.0, 3.0, 3.5), m_solid(VEST[0]),
              face_mats={"north": abdomen_front})
    chest = m.bone("chest", (0, 21.2, 0), "torso", density=2)
    chest.add((-3.6, 21.2, -1.95), (7.2, 5.4, 3.9), m_solid(VEST[0]),
              face_mats={"north": chest_front, "south": chest_back, "east": chest_side, "west": chest_side})
    chest.add((-3.9, 25.4, -2.15), (7.8, 1.3, 4.3), m_trim_cloth(BURG, GOLD, trim_px=1, edges=("bottom",)))
    chest.add((-1.7, 26.2, -1.7), (3.4, 0.9, 3.0), shirt)                       # shirt collar
    chest.loc("chest_front", (0, 23.5, -2.2))
    chest.loc("back", (0, 23.5, 2.4))

    neck = m.bone("neck", (0, 26.4, 0), "chest", density=2)
    neck.add((-0.9, 26.2, -0.9), (1.8, 1.6, 1.8), skin)
    head = m.bone("head", (0, 27.6, 0), "neck", density=3)
    head.add((-3.5, 27.4, -3.6), (7, 7, 7), skin,
             decals={"north": anime_face(SKIN, "c48b2f", "6d3f12", "2b1810", "4a2a17", "smile", brow_tilt=1,
                                         skin_shadow="ddb08f")})
    head.loc("eyes", (0, 30.6, -3.8))
    hairb = m.bone("hair", (0, 33, 0), "head", density=2)
    hairb.add((-3.9, 32.6, -4.0), (7.8, 2.3, 7.9), hair)                         # crown
    hairb.add((-3.7, 31.9, -4.05), (3.1, 1.2, 0.5), hair)                       # bangs right
    hairb.add((0.5, 32.1, -4.05), (3.2, 1.0, 0.5), hair)                        # bangs left
    hairb.add((-0.6, 32.4, -4.08), (1.4, 0.8, 0.5), hair, rotation=(0, 0, 12), pivot=(0, 33, -4))
    hairb.add((-4.05, 29.0, -3.9), (0.9, 4.0, 3.6), hair)                       # temple wisps
    hairb.add((3.15, 29.0, -3.9), (0.9, 4.0, 3.6), hair)
    for s in (-1, 1):
        nm = "lock_r" if s < 0 else "lock_l"
        lk = m.bone(nm, (s * 3.9, 32.0, -1.2), "head", density=2)
        o, sz = (-4.55, 25.0, -2.7), (1.3, 7.6, 3.0)
        lk.add(o if s < 0 else mirror_x(o, sz), sz, hair)
        o2, sz2 = (-4.8, 23.6, -2.3), (1.1, 2.2, 2.2)
        lk.add(o2 if s < 0 else mirror_x(o2, sz2), sz2, hair)
    hb = m.bone("hair_back", (0, 33.0, 3.2), "head", density=2)
    hb.add((-3.95, 27.0, 2.7), (7.9, 6.6, 1.5), hair)
    hb.add((-3.5, 25.2, 2.9), (7.0, 2.2, 1.2), hair)
    t1 = m.bone("tail_1", (0, 26.6, 3.9), "hair_back", density=2)
    t1.add((-0.75, 26.0, 3.0), (1.5, 1.0, 1.7), m_leather(LEATHER))             # tie
    t1.add((-1.3, 20.6, 3.1), (2.6, 5.6, 1.5), hair)
    t2 = m.bone("tail_2", (0, 20.8, 3.8), "tail_1", density=2)
    t2.add((-1.05, 15.8, 3.15), (2.1, 5.2, 1.3), hair)
    t2.add((-0.6, 14.6, 3.3), (1.2, 1.4, 1.0), hair)

    # ---------------------------------------------------------------- right arm (flesh) + compass
    ar = m.bone("arm_r", (-4.6, 25.6, 0), "chest", density=2)
    ar.add((-6.2, 19.6, -1.5), (2.9, 6.6, 3.0), shirt, inflate=0.15)
    ar.add((-6.6, 23.3, -1.8), (3.5, 3.4, 3.6), shoulder_flap("east"))
    fr = m.bone("forearm_r", (-4.75, 19.9, 0), "arm_r", density=2)
    fr.add((-6.05, 13.8, -1.3), (2.6, 6.3, 2.6), sleeve_cuff, inflate=0.1)
    hr = m.bone("hand_r", (-4.75, 14.0, 0), "forearm_r", density=2)
    hr.add((-5.75, 11.0, -1.05), (2.0, 3.0, 2.1), skin)
    hr.loc("hand_r", (-4.75, 11.5, 0))
    cp = m.bone("compass", (-4.75, 11.6, -0.3), "hand_r", density=2)
    cp.add((-5.25, 11.1, -0.8), (1.0, 1.0, 1.0), gold)
    cp.add((-5.0, 13.0, -0.55), (0.5, 0.9, 0.5), gold)                           # finger ring
    for s in (-1, 1):
        cp.add((-4.92 + s * 0.28, 5.4, -0.47), (0.34, 5.8, 0.34), gold,
               rotation=(0, 0, s * 6), pivot=(-4.75, 11.2, -0.3))
    cp.loc("compass_tip", (-4.75, 5.6, -0.3))

    # ---------------------------------------------------------------- left arm (mechanical)
    al = m.bone("arm_l", (4.6, 25.6, 0), "chest", density=2)
    al.add(mirror_x((-6.2, 19.6, -1.5), (2.9, 6.6, 3.0)), (2.9, 6.6, 3.0), shirt, inflate=0.15)
    al.add(mirror_x((-6.6, 23.3, -1.8), (3.5, 3.4, 3.6)), (3.5, 3.4, 3.6), shoulder_flap("west"))
    fl = m.bone("forearm_l", (4.75, 19.9, 0), "arm_l", density=2)
    fl.add((3.55, 18.5, -1.2), (2.4, 2.4, 2.4), steel, inflate=0.1)               # elbow joint
    fl.add((3.1, 14.0, -1.6), (3.3, 4.9, 3.2), brass_panel)                      # gauntlet
    fl.add((2.95, 18.0, -1.75), (3.6, 0.8, 3.5), m_brass("a87528", "6b4512", "d9b260", rivets=False))
    fl.add((3.0, 16.6, -1.7), (3.5, 0.45, 3.4), steel)
    fl.loc("vent", (6.6, 17.5, 0.8))
    plate = m.bone("mech_plate", (6.35, 18.2, 0), "forearm_l", density=2)
    plate.add((6.35, 14.4, -1.4), (0.5, 3.8, 2.8), m_brass("dcb05a", "9a6b22", "fff0b0"))
    gear = m.bone("mech_gear", (6.85, 15.9, 0.0), "forearm_l", density=2)
    gear.add((6.45, 15.3, -0.6), (0.8, 1.2, 1.2), steel)
    for k in range(8):
        gear.add((6.55, 16.9, -0.32), (0.6, 0.75, 0.64), m_cog("c9953f", "6f4614", "f6d88a"),
                 rotation=(k * 45, 0, 0), pivot=(6.85, 15.9, 0.0))
    gear.add((6.5, 15.15, -0.75), (0.7, 1.5, 1.5), m_cog(), rotation=(45, 0, 0), pivot=(6.85, 15.9, 0.0))
    p1 = m.bone("mech_piston", (4.75, 14.2, 0), "forearm_l", density=2)
    p1.add((3.8, 12.2, -0.95), (1.9, 4.6, 1.9), steel)
    p2 = m.bone("mech_piston2", (4.75, 12.4, 0), "mech_piston", density=2)
    p2.add((4.0, 12.0, -0.75), (1.5, 3.6, 1.5), m_steel("8a8d93", "4a4b50"))
    wr = m.bone("mech_wrist", (4.75, 12.2, 0), "mech_piston2", density=2)
    wr.add((3.4, 11.7, -1.35), (2.7, 0.9, 2.7), m_steel("44464b", "26272b"))
    for k in range(8):
        wr.add((4.45, 11.65, -1.95), (0.6, 1.0, 0.7), m_steel("55575c", "2d2e32"),
               rotation=(0, k * 45, 0), pivot=(4.75, 12.2, 0))
    hl = m.bone("hand_l", (4.75, 11.8, 0), "mech_piston2", density=2)
    hl.add((3.75, 9.3, -1.2), (2.1, 2.6, 2.4), brass)
    hl.add((5.2, 9.9, -0.5), (0.6, 1.0, 1.0), m_cog())                           # knuckle gear
    hl.loc("fist", (4.75, 8.0, -0.2))
    fg = m.bone("fingers_l", (4.4, 9.4, 0), "hand_l", density=2)
    for i, z in enumerate((-1.15, -0.55, 0.05, 0.65)):
        ln = 2.7 - abs(i - 1.3) * 0.25
        fg.add((3.95, 9.4 - ln, z), (0.75, ln, 0.5), m_brass("d8a64c", "7d5219", "fbe2a0", rivets=False))
        fg.add((3.9, 9.4 - ln * 0.55, z - 0.02), (0.85, 0.35, 0.54), steel)       # joint line
    th = m.bone("thumb_l", (3.9, 10.6, -1.0), "hand_l", density=2)
    th.add((3.45, 8.7, -1.55), (0.65, 2.0, 0.62), m_brass("d8a64c", "7d5219", "fbe2a0", rivets=False))

    # ---------------------------------------------------------------- legs
    for s, nm in ((-1, "r"), (1, "l")):
        def X(o, sz):
            return o if s < 0 else mirror_x(o, sz)
        leg = m.bone(f"leg_{nm}", (s * 1.7, 16.0, 0), "hips", density=2)
        leg.add(X((-3.1, 8.0, -1.5), (2.8, 8.2, 3.0)), (2.8, 8.2, 3.0), trouser)
        shin = m.bone(f"shin_{nm}", (s * 1.7, 8.2, 0), f"leg_{nm}", density=2)
        shin.add(X((-3.05, 0.0, -1.45), (2.7, 8.3, 2.9)), (2.7, 8.3, 2.9), boot, face_mats={"north": boot_front})
        shin.add(X((-3.3, 6.7, -1.7), (3.2, 1.7, 3.4)), (3.2, 1.7, 3.4),
                 m_leather("5f3a24", "3c2414", "c9a04a"))
        shin.add(X((-2.5, 7.9, -1.95), (1.6, 1.6, 0.5)), (1.6, 1.6, 0.5), m_leather("5f3a24"),
                 rotation=(-12, 0, 0), pivot=(s * 1.7, 8.0, -1.9))
        shin.add(X((-3.0, 0.0, -3.7), (2.6, 1.8, 2.3)), (2.6, 1.8, 2.3), boot)
        shin.add(X((-2.85, 0.0, 1.25), (2.3, 0.9, 0.5)), (2.3, 0.9, 0.5), m_solid("2c1a0e"))
        shin.add(X((-2.4, 1.85, -3.75), (1.4, 0.4, 0.5)), (1.4, 0.4, 0.5), gold)
        shin.loc(f"foot_{nm}", (s * 1.7, 0.2, -1.0))

    # ---------------------------------------------------------------- tunic tails, sash, scroll case
    for s, nm in ((-1, "r"), (1, "l")):
        sk = m.bone(f"skirt_{nm}", (s * 1.7, 15.6, -1.9), "hips", density=2)
        o, sz = (-3.35, 8.3, -2.35), (3.15, 7.3, 0.45)
        sk.add(o if s < 0 else mirror_x(o, sz), sz, m_trim_cloth(SHIRT, "d9c9a8", trim_px=1))
    sb = m.bone("skirt_b", (0, 15.6, 1.95), "hips", density=2)
    sb.add((-3.3, 7.4, 1.95), (6.6, 8.2, 0.45), m_trim_cloth(SHIRT, "d9c9a8", trim_px=1))
    sash = m.bone("sash_tail", (2.0, 16.6, -2.0), "hips", density=2)
    sash.add((1.0, 15.9, -2.6), (2.2, 1.5, 0.6), m_fabric(BURG, BURG_D))         # knot
    sash.add((1.3, 8.2, -2.85), (1.8, 7.9, 0.4), m_trim_cloth(BURG, GOLD, trim_px=2, edges=("bottom",)))
    sc = m.bone("scroll_case", (3.4, 16.0, 0.8), "hips", rotation=(0, 0, 22), density=2)
    sc.add((3.0, 8.4, 0.0), (1.7, 7.2, 1.7), m_leather("4c2d18", "2e1b0d", "8a6040"))
    sc.add((2.85, 14.6, -0.15), (2.0, 0.8, 2.0), gold)
    sc.add((2.85, 10.6, -0.15), (2.0, 0.6, 2.0), gold)
    sc.add((2.85, 8.0, -0.15), (2.0, 0.6, 2.0), gold)

    # ---------------------------------------------------------------- cape (two halves, three segments)
    for half, s in (("r", -1), ("l", 1)):
        prev = "chest"
        tops = (26.0, 20.2, 13.6)
        lens = (5.8, 6.6, 7.6)
        for i in range(3):
            nm = f"cape_{half}{i + 1}"
            y0 = tops[i]
            b = m.bone(nm, (s * 2.0, y0, 2.15), prev, density=2)
            w = 4.3 + i * 0.35
            o = (-w + 0.05, y0 - lens[i], 2.05) if s < 0 else (-0.05, y0 - lens[i], 2.05)
            decals = {}
            if i == 2 and half == "l":
                decals["south"] = cape_emblem
            b.add(o, (w, lens[i] + 0.15, 0.5), cape_outer(i + 1, half), decals=decals)
            prev = nm
        m.get(f"cape_{half}3").loc(f"cape_tip_{half}", (s * 2.6, 6.2, 2.6))

    # ---------------------------------------------------------------- Vitruvian rig (hidden by default)
    m.bone("vit_root", (0, 22.6, 2.6), "chest")
    m.bone("vit_unfold", (0, 22.6, 2.6), "vit_root")
    vit_brass = m_brass("d6a246", "8a5c22", "fbe2a0", rivets=False)
    for i, (sx, up) in enumerate(((-1, 1), (1, 1), (-1, -1), (1, -1))):
        piv = (sx * 1.2, 22.6 + up * 1.2, 2.8)
        ang = (135 if up > 0 else 45) * (-sx)
        a = m.bone(f"vit_arm_{i + 1}", piv, "vit_unfold", rotation=(0, 0, ang))
        a.add((piv[0] - 0.9, piv[1] - 6.0, 2.0), (1.8, 6.0, 1.8), vit_brass)
        a.add((piv[0] - 1.1, piv[1] - 1.0, 1.8), (2.2, 2.0, 2.2), steel)
        f2 = m.bone(f"vit_fore_{i + 1}", (piv[0], piv[1] - 6.0, 2.9), f"vit_arm_{i + 1}")
        f2.add((piv[0] - 0.75, piv[1] - 11.5, 2.15), (1.5, 5.6, 1.5), vit_brass)
        f2.add((piv[0] - 1.15, piv[1] - 13.8, 1.75), (2.3, 2.4, 2.3), m_brass(*BRASS))
        f2.loc(f"vit_fist_{i + 1}", (piv[0], piv[1] - 13.0, 2.9))
    ring = m.bone("vit_ring", (0, 17.5, 5.4), "vit_unfold", material="emissive")
    for k in range(24):
        ring.add((-2.15, 17.5 + 15.6, 5.2), (4.3, 0.7, 0.4), m_solid("ffd76a", 0.05, 0), glow=0.85,
                 rotation=(0, 0, k * 15), pivot=(0, 17.5, 5.4))
    sq = m.bone("vit_square", (0, 17.5, 5.5), "vit_unfold", material="emissive")
    half_side = 15.2
    for (o, sz) in (((-half_side, 17.5 + half_side - 0.6, 5.35), (half_side * 2, 0.6, 0.3)),
                    ((-half_side, 17.5 - half_side, 5.35), (half_side * 2, 0.6, 0.3)),
                    ((-half_side, 17.5 - half_side, 5.35), (0.6, half_side * 2, 0.3)),
                    ((half_side - 0.6, 17.5 - half_side, 5.35), (0.6, half_side * 2, 0.3))):
        sq.add(o, sz, m_solid("ffe08a", 0.04, 0), glow=0.7)

    # ---------------------------------------------------------------- Aerial Screw rig (hidden by default)
    m.bone("screw_root", (0, 25.0, 4.9), "chest")
    su = m.bone("screw_unfold", (0, 25.0, 4.9), "screw_root")
    su.add((-0.5, 24.0, 4.4), (1.0, 21.0, 1.0), wood)                            # mast
    su.add((-4.6, 31.6, 4.45), (9.2, 0.8, 0.9), wood)                            # hand bar
    su.add((-0.9, 24.0, 4.0), (1.8, 1.6, 1.8), gold)
    su.add((-1.2, 44.4, 3.7), (2.4, 1.2, 2.4), gold)
    rot = m.bone("screw_rotor", (0, 36.0, 4.9), "screw_unfold")
    for k in range(14):
        y = 35.4 + k * 0.62
        r_in, r_out = 0.6, 8.2 - abs(k - 6.5) * 0.42
        rot.add((r_in, y, 2.9), (r_out - r_in, 0.3, 4.0), linen, rotation=(0, k * 27, 0), pivot=(0, y, 4.9))
        if k % 2 == 0:
            rot.add((r_out - 0.4, y - 0.15, 2.85), (0.5, 0.6, 4.1), wood, rotation=(0, k * 27, 0),
                    pivot=(0, y, 4.9))
    rot.loc("rotor", (0, 40, 4.9))
    return m


HIDDEN = {"vit_root", "vit_unfold", "vit_ring", "vit_square", "screw_root", "screw_unfold", "screw_rotor",
          "vit_arm_1", "vit_arm_2", "vit_arm_3", "vit_arm_4", "vit_fore_1", "vit_fore_2", "vit_fore_3",
          "vit_fore_4"}
