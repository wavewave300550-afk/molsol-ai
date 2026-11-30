"""Boss 003 - Red Dragon, Mage / Fire.

Faithful to the reference: spiky crimson hair, dark-red horns sweeping back with gold
bands, pointed ears with gold earrings, amber slit eyes and a fanged grin, a black
sleeveless open vest with gold trim and high collar over bare abs, a black strap across
the chest, red scales on shoulders/forearms/shins, black fingerless gloves with gold cuffs,
a red sash with gold buckle and tassel, long red coat panels with gold patterns and orange
lining, baggy black trousers with gold ankle ties, clawed draconic feet, a long segmented
red tail with an ivory underside and spikes, and articulated crimson membrane wings.
Hidden rigs: palm flame and the enormous emissive flame wings of Scarlet Cataclysm.
"""
from __future__ import annotations

import math

from .common import (Model, anime_face, hx, m_brass, m_fabric, m_hair, m_leather, m_skin, m_solid, mirror_x, mix,
                     noise, shade)

SKIN = "f3d3bd"
HAIR = ("c42b1f", "96201a", "f2643a")
SCALE = ("b8261c", "6f120d", "e2553a")
VEST = "1c1517"
GOLD = "d9ab4a"
PANTS = "241a24"
RED = "a3201c"
ORANGE = "f08a2a"
IVORY = "f1dcc4"
CLAW = "1d1616"

skin = m_skin(SKIN)
hair = m_hair(*HAIR, wave=1.6)
pants = m_fabric(PANTS, "160f17", fold_period=3)
gold = m_brass("e2b552", "9c6d1e", "fff0b0", rivets=False)
glove = m_leather("181314", "0a0808", "3b2f30")
horn_mat = m_brass("8a2a1c", "4a120c", "c8583a", rivets=False)
claw = m_solid(CLAW, 0.06, 0.1)


def scales(base=SCALE[0], dark=SCALE[1], light=SCALE[2], belly=None):
    b, d, l = hx(base), hx(dark), hx(light)
    bel = hx(belly) if belly else None

    def p(f):
        if bel is not None and f.face == "down":
            return shade(bel, -0.06 if f.y % 3 == 0 else 0)
        row = f.y // 2
        sx = (f.x + row) % 3
        col = b
        if f.y % 2 == 0 and sx == 0:
            col = l
        elif f.y % 2 == 1 and sx == 2:
            col = shade(b, -0.22)
        return shade(col, noise(f, 0.03))
    return p


def scaled_skin(top_scale=0.45):
    """Skin with a band of red scales on the upper part (shoulders / shins)."""
    sk, sc = skin, scales()

    def p(f):
        if f.face in ("north", "south", "east", "west") and f.v < top_scale + math.sin(f.x * 1.3) * 0.08:
            return sc(f)
        if f.face == "up":
            return sc(f)
        return sk(f)
    return p


def chest_front(f):
    u, v = f.u, f.v
    col = skin(f)
    if abs(u - 0.5) < 0.04 and v > 0.25:                       # sternum shadow
        col = shade(hx(SKIN), -0.12)
    if 0.42 < v < 0.48 and 0.15 < u < 0.85 and abs(u - 0.5) > 0.06:   # pectoral line
        col = shade(hx(SKIN), -0.14)
    if u < 0.2 or u > 0.8:                                     # open vest panels
        col = shade(hx(VEST), noise(f, 0.04))
        if 0.17 <= u < 0.2 or 0.8 < u <= 0.83:
            col = hx(GOLD)
    if v > 0.82:                                               # strap across the ribs
        col = shade(hx("2a1c1c"), noise(f, 0.04))
        if abs(u - 0.5) < 0.06:
            col = hx(GOLD)
    return col


def chest_side(f):
    col = shade(hx(VEST), noise(f, 0.04))
    if f.v < 0.15:
        col = hx(GOLD)
    return col


def abs_front(f):
    u, v = f.u, f.v
    col = skin(f)
    if abs(u - 0.5) < 0.04:
        col = shade(hx(SKIN), -0.13)
    if (abs(v - 0.33) < 0.05 or abs(v - 0.66) < 0.05) and 0.25 < u < 0.75:
        col = shade(hx(SKIN), -0.11)
    if u < 0.14 or u > 0.86:                                   # scales creeping up the flanks
        col = scales()(f)
    return col


def hips_mat(f):
    if f.v < 0.42:
        col = hx(RED) if f.x % 3 else shade(hx(RED), -0.2)
        if f.face == "north" and abs(f.u - 0.5) < 0.1:
            col = hx("f2cf72") if abs(f.u - 0.5) > 0.05 or abs(f.v - 0.2) > 0.1 else hx("8a5c22")
        return shade(col, noise(f, 0.03))
    return pants(f)


def coat_panel(lining="north"):
    def p(f):
        return _coat(f, lining)
    return p


def _coat(f, lining):
    if f.face == lining:
        return shade(hx(ORANGE), noise(f, 0.03))              # orange lining toward the body
    col = hx(RED) if f.x % 4 else shade(hx(RED), -0.15)
    if f.face in ("south", "east", "west"):
        if f.edge:
            col = hx(GOLD)
        elif f.y % 6 in (2, 3) and (f.x + f.y) % 3 == 0:
            col = mix(col, hx(GOLD), 0.8)                      # gold geometric pattern
    if f.y >= f.h - 1:
        col = hx(GOLD)
    return shade(col, noise(f, 0.03))


def membrane(front=ORANGE, back="b3261c", vein="7a1410", depth=0.82, scallops=3, taper=0.0, outer_low=True):
    fr, bk, vn = hx(front), hx(back), hx(vein)

    def p(f):
        # scalloped, tapered trailing edge: transparent below a wavy line
        k = f.u if outer_low else 1 - f.u
        edge = depth - taper * k - 0.14 * abs(math.sin(f.u * math.pi * scallops))
        if f.face in ("north", "south") and f.v > edge:
            return (0, 0, 0, 0)
        base = fr if f.face == "north" else bk
        col = mix(base, shade(base, -0.25), f.v * 0.6)
        if f.x % 7 == 0:
            col = vn
        return shade(col, noise(f, 0.03))
    return p


def flame_plate(f):
    t = f.v
    col = mix(hx("fff1a8"), hx("ff9a2a"), min(1, t * 1.6)) if t < 0.6 else mix(hx("ff9a2a"), hx("d8261a"), (t - 0.6) / 0.4)
    return col


def build() -> Model:
    m = Model("geometry.epf.red_dragon", seed=903)
    m.bone("root", (0, 0, 0))
    hips = m.bone("hips", (0, 16, 0), "root", density=2)
    hips.add((-3.2, 15.2, -1.9), (6.4, 3.6, 3.8), hips_mat)
    hips.add((-0.9, 13.6, -2.4), (1.8, 2.4, 0.6), gold)                       # buckle drop
    hips.loc("waist", (0, 16.5, 0))
    torso = m.bone("torso", (0, 18.6, 0), "hips", density=2)
    torso.add((-3.0, 18.4, -1.75), (6.0, 3.0, 3.5), skin, face_mats={"north": abs_front})
    chest = m.bone("chest", (0, 21.2, 0), "torso", density=2)
    chest.add((-3.6, 21.2, -1.95), (7.2, 5.4, 3.9), m_solid(VEST),
              face_mats={"north": chest_front, "east": chest_side, "west": chest_side, "south": chest_side})
    for s in (-1, 1):
        o, sz = (-2.9, 25.8, -2.3), (1.4, 2.4, 0.5)                           # high collar wings
        chest.add(o if s < 0 else mirror_x(o, sz), sz, m_leather(VEST, "000000", GOLD), rotation=(0, 0, s * 12),
                  pivot=(s * 2.2, 26, -2))
    chest.add((-2.8, 25.8, 1.4), (5.6, 2.2, 0.6), m_leather(VEST, "000000", GOLD))
    chest.loc("mouth_fx", (0, 30.2, -4.4))
    chest.loc("back", (0, 23.5, 2.4))
    neck = m.bone("neck", (0, 26.4, 0), "chest", density=2)
    neck.add((-0.9, 26.2, -0.9), (1.8, 1.6, 1.8), skin)
    head = m.bone("head", (0, 27.6, 0), "neck", density=3)
    head.add((-3.5, 27.4, -3.6), (7, 7, 7), skin,
             decals={"north": anime_face(SKIN, "f2b233", "8a4c08", "3a0c08", "7e1410", "grin", brow_tilt=1,
                                         slit=True, skin_shadow="e2b39a")})
    head.loc("mouth", (0, 29.0, -4.0))
    hb = m.bone("hair", (0, 33, 0), "head", density=2)
    hb.add((-3.95, 32.4, -4.0), (7.9, 2.6, 7.9), hair)
    spikes = [(-3.2, 34.6, -2.6, 20, 0, 30), (-0.8, 34.9, -3.2, 25, 0, -8), (1.6, 34.6, -2.2, 18, 0, -32),
              (-2.0, 34.8, 0.6, -24, 0, 20), (0.8, 34.8, 1.2, -30, 0, -18), (-0.4, 34.4, 2.8, -48, 0, 4)]
    for (x, y, z, rx, ry, rz) in spikes:
        hb.add((x, y, z), (1.6, 2.8, 1.6), hair, rotation=(rx, ry, rz), pivot=(x + 0.8, y, z + 0.8))
    for x, rz in ((-3.6, -18), (-1.8, -6), (0.2, 8), (2.0, 20)):              # bangs
        hb.add((x, 30.6, -4.2), (1.6, 2.8, 0.6), hair, rotation=(0, 0, rz), pivot=(x + 0.8, 33.2, -4))
    hb.add((-4.15, 28.4, -2.8), (0.9, 4.6, 3.2), hair)
    hb.add((3.25, 28.4, -2.8), (0.9, 4.6, 3.2), hair)
    hb.add((-3.6, 26.4, 2.6), (7.2, 6.0, 1.4), hair)                          # nape
    for s, nm in ((-1, "r"), (1, "l")):
        hr = m.bone(f"horn_{nm}", (s * 2.4, 33.6, 0.2), "head", density=2)
        segs = [((-1.0, 33.4, -1.6), (2.0, 3.0, 2.0), (-20, 0, s * -14)),
                ((-0.85, 35.8, -0.4), (1.7, 3.0, 1.7), (-62, 0, s * -18)),
                ((-0.7, 36.6, 2.0), (1.4, 3.0, 1.4), (-112, 0, s * -22)),
                ((-0.5, 35.8, 4.4), (1.0, 2.6, 1.0), (-155, 0, s * -24)),
                ((-0.35, 34.0, 5.4), (0.7, 2.0, 0.7), (-200, 0, s * -22))]
        for (o, sz, rot) in segs:
            ox = s * 2.4 + o[0]
            hr.add((ox, o[1], o[2]), sz, horn_mat, rotation=rot, pivot=(ox + sz[0] / 2, o[1], o[2] + sz[2] / 2))
        hr.add((s * 2.4 - 1.0, 33.4, -0.8), (2.0, 0.8, 2.0), gold)
        ear = (-4.4, 30.6, -0.8)
        hr.add(ear if s < 0 else mirror_x(ear, (0.8, 2.2, 1.2)), (0.8, 2.2, 1.2), skin, rotation=(-20, 0, s * 25),
               pivot=(s * 3.6, 30.6, -0.2))
        er = (-4.2, 28.6, -0.6)
        hr.add(er if s < 0 else mirror_x(er, (0.5, 1.4, 0.5)), (0.5, 1.4, 0.5), gold)

    for s, nm in ((-1, "r"), (1, "l")):
        def X(o, sz):
            return o if s < 0 else mirror_x(o, sz)
        a = m.bone(f"arm_{nm}", (s * 4.6, 25.6, 0), "chest", density=2)
        a.add(X((-6.0, 19.8, -1.3), (2.7, 6.5, 2.7)), (2.7, 6.5, 2.7), scaled_skin(0.5))
        a.add(X((-6.2, 21.2, -1.45), (3.0, 0.7, 3.0)), (3.0, 0.7, 3.0), m_leather("2a1c1c", "000000", GOLD))
        fa = m.bone(f"forearm_{nm}", (s * 4.65, 20.0, 0), f"arm_{nm}", density=2)
        fa.add(X((-5.9, 13.9, -1.25), (2.5, 6.2, 2.5)), (2.5, 6.2, 2.5), glove, inflate=0.05)
        fa.add(X((-6.05, 13.8, -1.4), (2.8, 0.9, 2.8)), (2.8, 0.9, 2.8), gold)
        fa.add(X((-6.05, 18.9, -1.4), (2.8, 0.7, 2.8)), (2.8, 0.7, 2.8), gold)
        hd = m.bone(f"hand_{nm}", (s * 4.65, 14.0, 0), f"forearm_{nm}", density=2)
        hd.add(X((-5.6, 11.6, -1.1), (1.9, 2.5, 2.2)), (1.9, 2.5, 2.2), glove)
        hd.add(X((-5.5, 10.6, -1.0), (1.7, 1.1, 2.0)), (1.7, 1.1, 2.0), skin)
        hd.add(X((-5.4, 10.1, -1.0), (1.5, 0.5, 2.0)), (1.5, 0.5, 2.0), claw)
        hd.loc(f"hand_{nm}", (s * 4.65, 10.6, 0))
    pf = m.bone("palm_fire", (-4.65, 10.2, -0.2), "hand_r", material="emissive", density=4)
    pf.add((-5.4, 7.0, -0.95), (1.5, 2.6, 1.5), flame_plate, glow=1.0)
    pf.add((-5.1, 5.4, -0.65), (0.9, 1.8, 0.9), flame_plate, glow=1.0)
    pf.add((-5.65, 7.6, -1.2), (2.0, 1.2, 2.0), m_solid("ff7a1a", 0.05, 0), glow=0.9)
    pf.loc("palm", (-4.65, 7.5, -0.2))

    for s, nm in ((-1, "r"), (1, "l")):
        def X(o, sz):
            return o if s < 0 else mirror_x(o, sz)
        leg = m.bone(f"leg_{nm}", (s * 1.7, 16.0, 0), "hips", density=2)
        leg.add(X((-3.4, 8.0, -1.8), (3.4, 8.2, 3.6)), (3.4, 8.2, 3.6), pants, inflate=0.15)
        shin = m.bone(f"shin_{nm}", (s * 1.7, 8.2, 0), f"leg_{nm}", density=2)
        shin.add(X((-3.4, 3.6, -1.8), (3.4, 4.8, 3.6)), (3.4, 4.8, 3.6), pants, inflate=0.2)
        shin.add(X((-3.0, 1.6, -1.35), (2.6, 2.4, 2.7)), (2.6, 2.4, 2.7), scales())
        shin.add(X((-3.2, 3.2, -1.55), (3.0, 0.7, 3.1)), (3.0, 0.7, 3.1), gold)
        shin.add(X((-3.1, 0.0, -3.4), (2.8, 1.8, 4.2)), (2.8, 1.8, 4.2), scales(belly=IVORY))
        for k, x in enumerate((-3.0, -2.1, -1.2)):
            o = (x, 0.0, -4.6)
            shin.add(X(o, (0.7, 1.0, 1.4)), (0.7, 1.0, 1.4), claw, rotation=(14, 0, 0), pivot=(s * 1.7, 0.5, -3.4))
        shin.add(X((-2.2, 0.0, 0.7), (0.8, 0.9, 1.3)), (0.8, 0.9, 1.3), claw)
        shin.loc(f"foot_{nm}", (s * 1.7, 0.2, -1.0))

    for nm, o, sz, piv, lining in (("coat_r", (-3.65, 4.6, -1.0), (0.45, 11.4, 3.2), (-3.4, 16.0, 0.6), "west"),
                                   ("coat_l", (3.2, 4.0, -1.4), (0.45, 12.0, 3.4), (3.4, 16.0, 0.3), "east"),
                                   ("coat_fl", (0.6, 6.0, -2.4), (2.4, 10.0, 0.45), (1.8, 16.0, -2.1), "south"),
                                   ("coat_br", (-3.2, 5.0, 1.95), (2.2, 11.0, 0.45), (-2.1, 16.0, 2.0), "north"),
                                   ("coat_bl", (1.0, 5.0, 1.95), (2.2, 11.0, 0.45), (2.1, 16.0, 2.0), "north")):
        c = m.bone(nm, piv, "hips", density=2)
        c.add(o, sz, coat_panel(lining))

    prev = "hips"
    z = 1.8
    widths = (3.6, 3.2, 2.8, 2.4, 2.0, 1.6, 1.2)
    for i, w in enumerate(widths):
        nm = f"tail_{i + 1}"
        ln = 6.0 if i < 5 else 5.0
        t = m.bone(nm, (0, 15.4, z), prev, density=2)
        t.add((-w / 2, 15.4 - w / 2, z), (w, w, ln), scales(belly=IVORY))
        for s in (-1, 1):
            sp = (-w / 2 - 0.9, 15.2, z + ln * 0.4) if s < 0 else (w / 2 + 0.1, 15.2, z + ln * 0.4)
            t.add(sp, (0.8, 0.5, 2.2), m_brass("c4321f", "6f120d", "f2b233", rivets=False),
                  rotation=(0, s * -35, 0), pivot=(s * w / 2, 15.4, z + ln * 0.4))
        t.add((-0.3, 15.4 + w / 2 - 0.1, z + 1.5), (0.6, 1.4, 2.4), m_brass("c4321f", "6f120d", "f2b233", rivets=False),
              rotation=(-20, 0, 0), pivot=(0, 15.4 + w / 2, z + 1.5))
        prev = nm
        z += ln
    m.get("tail_7").loc("tail_tip", (0, 15.4, z))

    # wings: shoulder (wing_x), forearm (wing_x2), finger + claw (wing_x3); membranes hang below the spars
    spar = m_brass("7a1a14", "3e0a07", "b23a22", rivets=False)
    for s, nm in ((-1, "r"), (1, "l")):
        def X(o, sz):
            return o if s < 0 else mirror_x(o, sz)
        w1 = m.bone(f"wing_{nm}", (s * 1.4, 24.6, 2.2), "chest", density=1)
        w1.add(X((-11.0, 24.0, 2.0), (9.6, 1.3, 1.3)), (9.6, 1.3, 1.3), spar)
        w1.add(X((-11.0, 13.6, 2.45), (9.6, 10.6, 0.4)), (9.6, 10.6, 0.4), membrane(depth=0.95, scallops=2, taper=0.35,
                                                                                         outer_low=s > 0))
        w2 = m.bone(f"wing_{nm}2", (s * 11.0, 24.6, 2.6), f"wing_{nm}", density=1)
        w2.add(X((-21.4, 24.1, 2.05), (10.4, 1.1, 1.1)), (10.4, 1.1, 1.1), spar)
        w2.add(X((-21.4, 11.4, 2.45), (10.4, 12.8, 0.4)), (10.4, 12.8, 0.4), membrane(depth=0.95, scallops=3, taper=0.3,
                                                                                           outer_low=s > 0))
        w3 = m.bone(f"wing_{nm}3", (s * 21.4, 24.6, 2.6), f"wing_{nm}2", density=1)
        w3.add(X((-22.6, 24.4, 2.1), (1.4, 3.0, 1.0)), (1.4, 3.0, 1.0), gold, rotation=(0, 0, s * -20),
               pivot=(s * 21.6, 24.6, 2.6))
        w3.add(X((-27.0, 12.6, 2.45), (5.6, 11.8, 0.4)), (5.6, 11.8, 0.4), membrane(depth=0.95, scallops=1, taper=0.75,
                                                                                         outer_low=s < 0))
        w3.add(X((-27.4, 23.2, 2.1), (6.0, 0.9, 0.9)), (6.0, 0.9, 0.9), spar, rotation=(0, 0, s * 18),
               pivot=(s * 21.4, 24.0, 2.6))
        w3.loc(f"wingtip_{nm}", (s * 27.0, 24.0, 2.6))
        aura = m.bone(f"aura_{nm}", (s * 1.4, 24.6, 2.6), f"wing_{nm}", material="emissive", density=0.5)
        for k in range(6):
            ln = 22 + k * 3.2
            ang = -10 + k * 14
            o = (-1.4 - ln, 24.0, 3.2)
            aura.add(o if s < 0 else (1.4, 24.0, 3.2), (ln, 3.4, 0.3), flame_plate, glow=1.0,
                     rotation=(0, 0, s * -ang), pivot=(s * 1.4, 24.6, 3.3))
    return m


HIDDEN = {"palm_fire", "aura_r", "aura_l"}
