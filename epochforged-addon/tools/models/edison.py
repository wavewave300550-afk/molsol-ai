"""Boss 002 - Thomas Edison, Assassin / Electricity.

Faithful to the reference: messy wavy black hair with a white streak, amber
eyes and a confident smirk, white shirt with sleeves rolled to the elbow,
black inner collar, olive work apron with black leather harness straps, brass
buckles and a hanging chain, olive armbands, long black gloves, brass tool
cylinders at the belt, dark trousers with an olive knee patch and black
lace-up boots. He carries a glowing incandescent bulb (emissive), a spare bulb
for reloads/juggling and a portable brass switch box (both hidden until used).
"""
from __future__ import annotations

import math

from .common import (Model, anime_face, bulb_parts, hx, m_brass, m_fabric, m_hair, m_leather, m_skin, m_solid,
                     m_steel, m_wood, mirror_x, mix, noise, shade)

SKIN = "f3d3ba"
HAIR = ("1f1c22", "0e0c10", "4a4552")
STREAK = "ecebf0"
SHIRT = "efebe2"
SHIRT_FOLD = "d1c9b9"
OLIVE = "5f6b3f"
OLIVE_D = "434d2b"
OLIVE_L = "7c8a55"
STRAP = "1e1916"
GLOVE = "1b191c"
TROUSER = "2c2521"
BOOT = "141213"
BRASS = ("c9953f", "8a5c22", "f2d080")

skin = m_skin(SKIN)
hair = m_hair(*HAIR, wave=1.4)
streak = m_hair(STREAK, "bfbec7", "ffffff", highlight_band=False)
shirt = m_fabric(SHIRT, SHIRT_FOLD, fold_period=3)
olive = m_fabric(OLIVE, OLIVE_D, fold_period=4)
def _glove(f):
    c = hx(GLOVE)
    col = shade(c, 0.10 * (1 - f.v) + noise(f, 0.03))
    if f.face in ("north",) and f.x == 1:
        col = shade(c, 0.22)                                   # leather sheen
    if f.edge and min(f.w, f.h) > 3:
        col = shade(c, -0.3)
    return col


glove = _glove
trouser = m_fabric(TROUSER, "1f1a17", fold_period=4)
brass = m_brass(*BRASS, rivets=False)
strap = m_leather(STRAP, "0a0808", "3a302a")


def chest_front(f):
    u, v = f.u, f.v
    du = abs(u - 0.5)
    col = shade(hx(SHIRT), -0.06 if f.x % 3 == 0 else 0)
    if du < 0.16 - v * 0.15 and v < 0.55:                    # black undershirt collar
        col = hx("1c1a1d")
    if v > 0.42 and du < 0.36:                                # apron bib
        col = shade(hx(OLIVE), noise(f, 0.03))
        if v > 0.42 and (abs(du - 0.36) < 0.05):
            col = hx(OLIVE_D)
    if abs(u - 0.2) < 0.075 or abs(u - 0.8) < 0.075:          # harness straps
        col = shade(hx(STRAP), noise(f, 0.05))
    for cx in (0.2, 0.8):                                     # brass buckles
        if abs(u - cx) < 0.09 and abs(v - 0.62) < 0.08:
            col = hx("f0cf72") if abs(v - 0.62) > 0.03 else hx("8a5c22")
    if abs(v - (0.62 + (u - 0.2) * 0.35)) < 0.05 and 0.2 < u < 0.62:   # chain
        col = hx("d9ab4a") if (f.x % 2 == 0) else hx("8a6a2a")
    return col


def chest_back(f):
    col = shade(hx(SHIRT), -0.06 if f.x % 3 == 0 else 0)
    if abs(f.v - (0.1 + f.u * 0.9)) < 0.08 or abs(f.v - (0.1 + (1 - f.u) * 0.9)) < 0.08:
        col = shade(hx(STRAP), noise(f, 0.05))
    if f.v > 0.88:
        col = hx(OLIVE_D)
    return col


def abdomen_front(f):
    col = shade(hx(OLIVE), noise(f, 0.03))
    if f.x % 4 == 0:
        col = hx(OLIVE_D)
    if abs(f.u - 0.2) < 0.075 or abs(f.u - 0.8) < 0.075:
        col = hx(STRAP)
    if f.u < 0.1 or f.u > 0.9:
        col = shade(hx(SHIRT), -0.08)
    return col


def hips_painter(f):
    v = f.v
    if v < 0.32:
        col = shade(hx(STRAP), noise(f, 0.05))
        if f.face == "north" and abs(f.u - 0.5) < 0.1:
            col = hx("f0cf72") if abs(f.u - 0.5) > 0.05 or abs(v - 0.16) > 0.08 else hx("6b4512")
        return col
    if f.face == "north":
        return shade(hx(OLIVE), noise(f, 0.03))
    return shade(hx(TROUSER), noise(f, 0.03))


def apron_panel(f):
    col = shade(hx(OLIVE), noise(f, 0.035))
    if f.x % 4 == 0:
        col = hx(OLIVE_D)
    if f.face == "north" and 0.25 < f.u < 0.75 and 0.15 < f.v < 0.55:       # lighter pocket
        col = shade(hx(OLIVE_L), noise(f, 0.03))
        if abs(f.v - 0.15) < 0.06 or abs(f.u - 0.25) < 0.04 or abs(f.u - 0.75) < 0.04:
            col = hx(OLIVE_D)
    if f.y >= f.h - 1:
        col = hx(OLIVE_D)
    return col


def thigh_r(f):
    col = trouser(f)
    if f.face == "north" and f.v > 0.62:                      # olive knee patch (right knee)
        col = shade(hx(OLIVE), noise(f, 0.03))
        if f.edge:
            col = hx(OLIVE_D)
    return col


def boot_laced(f):
    col = shade(hx(BOOT), noise(f, 0.04))
    if f.face == "north" and abs(f.u - 0.5) < 0.22 and f.v < 0.85:
        col = hx("3a3436") if (f.y % 2 == 0) else hx("0c0b0c")
        if f.y % 2 == 0 and abs(f.u - 0.5) < 0.08:
            col = hx("d0b070")
    if f.y == 0:
        col = hx("2e2a2c")
    return col


def upper_sleeve(f):
    col = shirt(f)
    if 0.45 < f.v < 0.65:                                     # olive armband
        col = shade(hx(OLIVE), noise(f, 0.03))
    if f.v > 0.86:                                            # rolled cuff
        col = shade(hx(SHIRT), -0.12 if f.x % 2 else 0.03)
    return col


def forearm_mat(f):
    if f.v < 0.25:
        return shade(hx(SHIRT), -0.12 if f.x % 2 else 0.04)
    return glove(f)


def build() -> Model:
    m = Model("geometry.epf.edison", seed=1847)
    m.bone("root", (0, 0, 0))
    hips = m.bone("hips", (0, 16, 0), "root", density=2)
    hips.add((-3.1, 15.2, -1.85), (6.2, 3.6, 3.7), hips_painter)
    hips.loc("waist", (0, 16.5, 0))
    torso = m.bone("torso", (0, 18.6, 0), "hips", density=2)
    torso.add((-2.95, 18.4, -1.7), (5.9, 3.0, 3.4), m_solid(SHIRT), face_mats={"north": abdomen_front})
    chest = m.bone("chest", (0, 21.2, 0), "torso", density=2)
    chest.add((-3.5, 21.2, -1.9), (7.0, 5.3, 3.8), shirt, face_mats={"north": chest_front, "south": chest_back})
    chest.add((-1.6, 26.1, -1.6), (3.2, 0.9, 3.0), m_fabric("1c1a1d", "0c0b0c"))       # black collar
    chest.add((-1.9, 26.0, -1.75), (0.8, 1.0, 0.4), shirt, rotation=(0, 0, -25), pivot=(-1.5, 26.5, -1.6))
    chest.add((1.1, 26.0, -1.75), (0.8, 1.0, 0.4), shirt, rotation=(0, 0, 25), pivot=(1.5, 26.5, -1.6))
    chest.loc("chest_front", (0, 23.5, -2.2))
    chest.loc("back", (0, 23.5, 2.2))
    ch = m.bone("chain", (-1.2, 23.6, -2.0), "chest", density=2)
    for k in range(4):
        ch.add((-1.2 + k * 0.55, 22.2 - math.sin(k / 3 * math.pi) * 0.9, -2.1), (0.5, 0.5, 0.3),
               m_brass("d9ab4a", "7d5a1d", "fbe2a0", rivets=False))

    neck = m.bone("neck", (0, 26.4, 0), "chest", density=2)
    neck.add((-0.9, 26.2, -0.9), (1.8, 1.6, 1.8), skin)
    head = m.bone("head", (0, 27.6, 0), "neck", density=3)
    head.add((-3.5, 27.4, -3.6), (7, 7, 7), skin,
             decals={"north": anime_face(SKIN, "e39532", "7a3d0c", "151215", "1b181c", "smirk", brow_tilt=1,
                                         skin_shadow="e0b597")})
    head.loc("eyes", (0, 30.6, -3.8))
    hb = m.bone("hair", (0, 33, 0), "head", density=2)
    hb.add((-3.95, 32.4, -4.0), (7.9, 2.5, 7.9), hair)
    hb.add((-3.8, 34.7, -3.4), (2.6, 0.9, 3.4), hair, rotation=(0, 0, 18), pivot=(-2.5, 34.8, -1.5))
    hb.add((0.8, 34.7, -2.0), (3.0, 1.0, 3.6), hair, rotation=(-10, 0, -15), pivot=(2.0, 34.8, 0))
    hb.add((-1.4, 34.8, 0.6), (3.2, 0.9, 3.0), hair, rotation=(14, 0, 4), pivot=(0, 34.8, 2))
    # messy bangs: angled tufts, the white streak sweeps across the forehead
    hb.add((-3.9, 31.0, -4.15), (2.4, 2.3, 0.6), hair, rotation=(0, 0, -14), pivot=(-2.6, 33.2, -4))
    hb.add((-2.7, 30.6, -4.25), (1.1, 3.4, 0.55), streak, rotation=(0, 0, -28), pivot=(-1.6, 34.0, -4))
    hb.add((-2.3, 33.6, -4.2), (1.0, 1.6, 4.2), streak, rotation=(0, 0, -10), pivot=(-1.8, 34.2, -2))
    hb.add((-1.6, 31.6, -4.2), (1.7, 2.0, 0.6), hair, rotation=(0, 0, -20), pivot=(-0.8, 33.4, -4))
    hb.add((-0.2, 31.9, -4.15), (2.1, 1.6, 0.6), hair, rotation=(0, 0, 16), pivot=(0.8, 33.4, -4))
    hb.add((1.7, 31.2, -4.1), (2.2, 2.2, 0.6), hair, rotation=(0, 0, 24), pivot=(2.6, 33.2, -4))
    hb.add((-4.1, 28.6, -3.8), (0.9, 4.2, 3.0), hair)
    hb.add((3.2, 28.6, -3.8), (0.9, 4.2, 3.0), hair)
    for s in (-1, 1):
        nm = "lock_r" if s < 0 else "lock_l"
        lk = m.bone(nm, (s * 3.9, 32.0, 0.5), "head", density=2)
        o, sz = (-4.5, 27.0, -0.8), (1.2, 5.4, 3.6)
        lk.add(o if s < 0 else mirror_x(o, sz), sz, hair)
        o2, sz2 = (-4.75, 26.4, 0.0), (1.0, 2.2, 2.6)
        lk.add(o2 if s < 0 else mirror_x(o2, sz2), sz2, hair, rotation=(0, 0, s * -12), pivot=(s * 4.2, 27.5, 1))
    hback = m.bone("hair_back", (0, 33.0, 3.2), "head", density=2)
    hback.add((-3.9, 26.8, 2.7), (7.8, 6.6, 1.4), hair)
    hback.add((-3.0, 25.8, 3.1), (2.4, 1.8, 1.0), hair, rotation=(-14, 0, 10), pivot=(-1.8, 27, 3))
    hback.add((0.7, 25.6, 3.1), (2.4, 2.0, 1.0), hair, rotation=(-12, 0, -12), pivot=(1.8, 27, 3))

    # ---------------------------------------------------------------- arms
    for s, nm in ((-1, "r"), (1, "l")):
        def X(o, sz):
            return o if s < 0 else mirror_x(o, sz)
        a = m.bone(f"arm_{nm}", (s * 4.5, 25.6, 0), "chest", density=2)
        a.add(X((-5.95, 19.8, -1.35), (2.6, 6.4, 2.7)), (2.6, 6.4, 2.7), upper_sleeve, inflate=0.05)
        a.add(X((-6.25, 23.4, -1.55), (0.6, 2.0, 3.1)), (0.6, 2.0, 3.1), strap)             # harness ring
        fa = m.bone(f"forearm_{nm}", (s * 4.65, 20.0, 0), f"arm_{nm}", density=2)
        fa.add(X((-5.85, 13.9, -1.25), (2.4, 6.2, 2.5)), (2.4, 6.2, 2.5), forearm_mat, inflate=0.04)
        hd = m.bone(f"hand_{nm}", (s * 4.65, 14.0, 0), f"forearm_{nm}", density=2)
        hd.add(X((-5.6, 11.0, -1.1), (1.9, 3.1, 2.2)), (1.9, 3.1, 2.2), glove)
        hd.add(X((-5.75, 10.4, -1.15), (0.6, 1.4, 0.7)), (0.6, 1.4, 0.7), glove)              # thumb
        hd.loc(f"hand_{nm}", (s * 4.65, 11.2, 0))
    br = m.bone("bulb_r", (-4.65, 11.4, -0.2), "hand_r", material="emissive", density=4)
    bulb_parts(br, -4.65, 11.6, -0.3, 0.95)
    br.loc("bulb_r", (-4.65, 9.6, -0.3))
    bl = m.bone("bulb_l", (4.65, 11.4, -0.2), "hand_l", material="emissive", density=4)
    bulb_parts(bl, 4.65, 11.6, -0.3, 0.95)
    bl.loc("bulb_l", (4.65, 9.6, -0.3))
    sw = m.bone("switchbox", (4.65, 11.2, -0.6), "hand_l", density=2)
    sw.add((3.4, 8.2, -2.4), (2.6, 2.8, 2.4), m_wood("6b4426", "4e2f18"))
    sw.add((3.3, 10.8, -2.5), (2.8, 0.5, 2.6), brass)
    sw.add((3.7, 8.8, -2.55), (0.8, 0.8, 0.2), m_steel("dcdcdc", "8a8a8a"))                # dial
    lever = m.bone("switch_lever", (4.7, 11.3, -1.2), "switchbox", density=2)
    lever.add((4.45, 11.3, -1.45), (0.5, 2.6, 0.5), m_steel())
    lever.add((4.25, 13.6, -1.65), (0.9, 0.9, 0.9), m_solid("b8322a", 0.06, 0.1))

    # ---------------------------------------------------------------- legs
    for s, nm in ((-1, "r"), (1, "l")):
        def X(o, sz):
            return o if s < 0 else mirror_x(o, sz)
        leg = m.bone(f"leg_{nm}", (s * 1.65, 16.0, 0), "hips", density=2)
        leg.add(X((-3.0, 8.0, -1.45), (2.75, 8.2, 2.9)), (2.75, 8.2, 2.9), thigh_r if s < 0 else trouser)
        shin = m.bone(f"shin_{nm}", (s * 1.65, 8.2, 0), f"leg_{nm}", density=2)
        shin.add(X((-2.95, 4.4, -1.4), (2.6, 3.9, 2.8)), (2.6, 3.9, 2.8), trouser)
        shin.add(X((-3.1, 0.0, -1.55), (2.9, 4.8, 3.1)), (2.9, 4.8, 3.1), boot_laced)
        shin.add(X((-3.1, 0.0, -3.6), (2.9, 1.8, 2.2)), (2.9, 1.8, 2.2), m_leather(BOOT, "000000", "2a2628"))
        shin.add(X((-3.2, 0.0, -3.7), (3.1, 0.45, 5.4)), (3.1, 0.45, 5.4), m_solid("2a2425", 0.05, 0.1))
        shin.loc(f"foot_{nm}", (s * 1.65, 0.2, -1.0))

    # ---------------------------------------------------------------- apron, tools, pouch
    ap = m.bone("apron", (0, 15.4, -1.95), "hips", density=2)
    ap.add((-2.9, 9.4, -2.3), (5.8, 6.2, 0.45), apron_panel)
    ap2 = m.bone("apron_2", (0, 9.5, -2.1), "apron", density=2)
    ap2.add((-2.7, 6.6, -2.25), (5.4, 3.0, 0.4), apron_panel)
    tl = m.bone("tools", (-3.4, 16.0, 0.4), "hips", rotation=(0, 0, -8), density=2)
    for k, (dx, ln) in enumerate(((0.0, 4.4), (0.9, 3.6))):
        tl.add((-4.3 + dx * -1, 11.6, -0.7 + k * 1.3), (1.1, ln, 1.1), m_brass(*BRASS, rivets=False))
        tl.add((-4.4 + dx * -1, 11.6 + ln - 0.4, -0.8 + k * 1.3), (1.3, 0.5, 1.3), m_steel())
    po = m.bone("pouch", (3.4, 15.4, 0.6), "hips", density=2)
    po.add((3.05, 12.4, -0.6), (1.5, 2.8, 2.4), m_leather("2a2320", "120f0e", "6b5a4a"))
    po.add((2.95, 14.6, -0.7), (1.7, 0.7, 2.6), m_leather("2a2320"))
    po.loc("pouch", (4.0, 14.0, 0.6))
    return m


HIDDEN = {"bulb_l", "switchbox", "switch_lever"}
