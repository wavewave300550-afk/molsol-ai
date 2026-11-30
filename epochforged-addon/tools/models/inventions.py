"""Leonardo's inventions: mechanical lion, armoured chariot, giant crossbow, 33-barrelled organ,
floating blueprint sheets and the Great Gear (ultimate finale)."""
from __future__ import annotations

import math

from .common import (Model, circle, hx, line, m_brass, m_cog, m_fabric, m_solid, m_steel, m_wood, mirror_x, mix,
                     noise, shade)

BRASS = ("c9953f", "8a5c22", "f2d080")
brass = m_brass(*BRASS)
brass_nr = m_brass(*BRASS, rivets=False)
gold = m_brass("e2b552", "9c6d1e", "fff0b0", rivets=False)
walnut = m_wood("6e4528", "4b2c16")
oak = m_wood("9a6a3a", "75492a")
steel = m_steel()
iron = m_steel("3f4146", "222327")


def gear_ring(bone, cx, cy, cz, r, teeth, tooth, axis="x", mat=None, phase=0.0):
    """Teeth arranged on a circle around the axis through (cx,cy,cz)."""
    mat = mat or m_cog()
    tw, th, td = tooth
    for k in range(teeth):
        ang = phase + k * 360.0 / teeth
        if axis == "x":
            bone.add((cx - tw / 2, cy + r, cz - td / 2), (tw, th, td), mat, rotation=(ang, 0, 0), pivot=(cx, cy, cz))
        elif axis == "y":
            bone.add((cx - tw / 2, cy - th / 2, cz - r - td), (tw, th, td), mat, rotation=(0, ang, 0),
                     pivot=(cx, cy, cz))
        else:
            bone.add((cx - tw / 2, cy + r, cz - td / 2), (tw, th, td), mat, rotation=(0, 0, ang), pivot=(cx, cy, cz))


# --------------------------------------------------------------------------- mechanical lion

def lion_face(f):
    col = brass(f)
    return col


def build_lion() -> Model:
    m = Model("geometry.epf.mech_lion", seed=1515)
    m.bone("root", (0, 0, 0))
    body = m.bone("body", (0, 15, 0), "root", density=1)
    body.add((-5, 11, -11), (10, 8.5, 21), walnut)
    body.add((-5.4, 18.6, -11.4), (10.8, 1.4, 21.8), brass_nr)                # spine trim
    body.add((-5.3, 10.6, -11.3), (10.6, 1.0, 21.6), brass_nr)                # belly trim
    for z in (-6, 0, 6):
        body.add((-5.5, 11.2, z), (11, 7.8, 0.8), brass_nr)                    # rib bands
    body.loc("body", (0, 15, 0))
    for s, nm in ((-1, "r"), (1, "l")):
        o, sz = (-5.3, 9.6, -13.2), (5.1, 9.2, 1.3)
        cp = m.bone(f"chest_{nm}", (s * 5.2, 13, -12.6), "body", density=2)
        cp.add(o if s < 0 else mirror_x(o, sz), sz, m_brass("d6a246", "8a5c22", "fbe2a0", panel=3))
    lil = m.bone("lilies", (0, 13, -11.5), "body", material="emissive", density=2)
    for k, (dx, h) in enumerate(((-2.2, 4.5), (0, 6.0), (2.2, 4.5))):
        lil.add((dx - 0.4, 10.4, -12.4), (0.8, h, 0.8), m_solid("e8c25a", 0.05, 0), glow=0.6)
        lil.add((dx - 1.4, 10.4 + h - 1.2, -12.6), (2.8, 1.0, 1.0), m_solid("ffe28a", 0.05, 0), glow=0.75)
        lil.add((dx - 0.6, 10.4 + h - 0.4, -12.6), (1.2, 2.2, 1.0), m_solid("fff0b0", 0.05, 0), glow=0.8)
    lil.loc("lilies", (0, 14, -13))
    neck = m.bone("neck", (0, 18, -10), "body", density=1)
    neck.add((-3.4, 15.5, -15.0), (6.8, 6.5, 6.0), walnut)
    head = m.bone("head", (0, 21, -14.5), "neck", density=2)
    head.add((-3.6, 17.6, -21.0), (7.2, 6.8, 6.6), brass)
    head.add((-2.3, 17.6, -23.6), (4.6, 3.4, 2.8), brass_nr)                  # muzzle
    head.add((-0.9, 20.4, -23.8), (1.8, 1.0, 0.6), iron)                      # nose
    head.add((-3.2, 23.6, -19.6), (1.6, 1.6, 1.2), brass_nr)                  # ears
    head.add((1.6, 23.6, -19.6), (1.6, 1.6, 1.2), brass_nr)
    head.loc("mouth", (0, 18.5, -24))
    eyes = m.bone("lion_eyes", (0, 21.5, -21.0), "head", material="emissive", density=4)
    eyes.add((-2.4, 21.6, -21.15), (1.3, 0.8, 0.3), m_solid("ffb21f", 0.05, 0), glow=1.0)
    eyes.add((1.1, 21.6, -21.15), (1.3, 0.8, 0.3), m_solid("ffb21f", 0.05, 0), glow=1.0)
    jaw = m.bone("jaw", (0, 18.2, -17.5), "head", density=2)
    jaw.add((-2.1, 16.4, -23.2), (4.2, 1.4, 5.4), brass_nr)
    for x in (-1.6, 1.0):
        jaw.add((x, 17.8, -23.0), (0.6, 0.7, 0.6), m_solid("f2ead8", 0.04, 0))
    mane = m.bone("mane", (0, 20.5, -16.6), "head", density=1)
    for k in range(14):
        mane.add((-1.4, 20.5 + 4.6, -17.2), (2.8, 5.2, 0.9), gold, rotation=(0, 0, k * 360 / 14),
                 pivot=(0, 20.5, -16.6))
    for k in range(10):
        mane.add((-1.0, 20.5 + 2.6, -16.4), (2.0, 4.2, 0.8), m_brass("b9852f", "7a4f1a", "e8c070", rivets=False),
                 rotation=(0, 0, k * 36 + 18), pivot=(0, 20.5, -16.6))
    for zs, fb in ((-1, "f"), (1, "b")):
        for s, nm in ((-1, "r"), (1, "l")):
            z = zs * 7.5
            leg = m.bone(f"leg_{fb}{nm}", (s * 3.6, 14.5, z), "body", density=1)
            o, sz = (-5.4, 6.8, z - 1.7), (3.4, 8.6, 3.4)
            leg.add(o if s < 0 else mirror_x(o, sz), sz, walnut)
            gx = s * 5.6
            leg.add((gx - 0.4, 12.6, z - 1.2), (0.8, 2.4, 2.4), steel)
            gear_ring(leg, gx, 13.8, z, 1.4, 8, (0.8, 0.8, 0.7), axis="x")
            shin = m.bone(f"shin_{fb}{nm}", (s * 3.6, 7.2, z), f"leg_{fb}{nm}", density=1)
            o2, sz2 = (-5.1, 1.2, z - 1.4), (2.9, 6.4, 2.9)
            shin.add(o2 if s < 0 else mirror_x(o2, sz2), sz2, brass_nr)
            o3, sz3 = (-5.6, 0.0, z - 2.6), (3.9, 1.6, 4.0)
            shin.add(o3 if s < 0 else mirror_x(o3, sz3), sz3, brass)
            for c in range(3):
                cx = (-5.4 + c * 1.3) if s < 0 else (5.4 - c * 1.3 - 0.6)
                shin.add((cx, 0.0, z - 3.3), (0.6, 0.9, 0.8), m_solid("efe6d0", 0.04, 0))
            shin.loc(f"paw_{fb}{nm}", (s * 3.6, 0.2, z - 1))
    t1 = m.bone("tail_1", (0, 17.5, 10), "body", density=1)
    t1.add((-0.7, 16.8, 9.8), (1.4, 1.4, 6.0), brass_nr)
    t2 = m.bone("tail_2", (0, 17.5, 15.6), "tail_1", density=1)
    t2.add((-0.6, 16.9, 15.4), (1.2, 1.2, 5.6), brass_nr)
    t3 = m.bone("tail_3", (0, 17.5, 20.8), "tail_2", density=1)
    for k in range(5):
        t3.add((-0.4, 17.4, 20.6), (0.8, 2.6, 0.8), gold, rotation=(70, 0, k * 72), pivot=(0, 17.5, 20.8))
    return m


# --------------------------------------------------------------------------- armoured chariot

def chariot_panel(f):
    col = shade(hx("6e4a2c"), noise(f, 0.05))
    if f.x % 5 == 0:
        col = hx("4b2f19")
    if f.face == "south" or f.face == "north":
        if f.y % 6 == 0:
            col = hx("c9953f")
        if f.x % 5 == 2 and f.y % 6 == 3:
            col = hx("f2d080")                                 # rivets
    return col


def build_chariot() -> Model:
    m = Model("geometry.epf.armored_chariot", seed=1487)
    m.bone("root", (0, 0, 0))
    base = m.bone("base", (0, 0, 0), "root", density=0.5)
    for k in range(8):
        base.add((-7.4, 0, -18.0), (14.8, 5, 3.4), walnut, rotation=(0, k * 45, 0), pivot=(0, 0, 0))
        base.add((-7.6, 4.6, -18.3), (15.2, 0.8, 3.8), brass_nr, rotation=(0, k * 45, 0), pivot=(0, 0, 0))
    base.add((-12, 0.5, -12), (24, 3, 24), m_solid("2f2216", 0.05, 0.1))
    base.loc("base", (0, 2, 0))
    shell = m.bone("shell", (0, 0, 0), "base", density=0.5)
    for k in range(8):
        yaw = m.bone(f"petal_yaw_{k}", (0, 5, 0), "shell", rotation=(0, k * 45, 0))
        p = m.bone(f"petal_{k}", (0, 5.2, -16.4), f"petal_yaw_{k}", density=0.5)
        p.add((-6.9, 5.2, -16.9), (13.8, 21.0, 1.2), chariot_panel, rotation=(-52, 0, 0), pivot=(0, 5.2, -16.4))
        del yaw
    tur = m.bone("turret", (0, 20, 0), "shell", density=1)
    tur.add((-3.2, 19.2, -3.2), (6.4, 4.4, 6.4), walnut)
    tur.add((-3.6, 23.4, -3.6), (7.2, 1.0, 7.2), brass_nr)
    tur.add((-0.4, 24.4, -0.4), (0.8, 7.0, 0.8), oak)
    tur.add((0.4, 28.0, -0.2), (4.6, 2.8, 0.3), m_solid("8a1f2a", 0.06, 0.1))  # pennant
    tur.loc("turret", (0, 25, 0))
    can = m.bone("cannons", (0, 7, 0), "shell", density=1)
    for k in range(8):
        can.add((-0.95, 6.2, -24.5), (1.9, 1.9, 8.5), iron, rotation=(0, k * 45 + 22.5, 0), pivot=(0, 7, 0))
        can.add((-1.25, 5.9, -24.9), (2.5, 2.5, 1.1), brass_nr, rotation=(0, k * 45 + 22.5, 0), pivot=(0, 7, 0))
    for k in range(8):
        ang = math.radians(k * 45 + 22.5)
        can.loc(f"muzzle_{k}", (round(-math.sin(ang) * 24.6, 3), 7.1, round(-math.cos(ang) * 24.6, 3)))
    sc = m.bone("scythes", (0, 2.5, 0), "shell", density=1)
    for k in range(4):
        sc.add((-0.7, 1.8, -30.0), (1.4, 1.2, 13.0), steel, rotation=(0, k * 90, 0), pivot=(0, 2.5, 0))
        sc.add((0.0, 2.0, -31.0), (7.5, 0.4, 2.6), m_steel("c9ccd2", "6e7178"), rotation=(0, k * 90, 0),
               pivot=(0, 2.5, 0))
        sc.add((-6.5, 2.0, -29.4), (6.5, 0.4, 2.2), m_steel("c9ccd2", "6e7178"), rotation=(0, k * 90, 0),
               pivot=(0, 2.5, 0))
    return m


# --------------------------------------------------------------------------- giant crossbow

def build_crossbow() -> Model:
    m = Model("geometry.epf.giant_crossbow", seed=1488)
    m.bone("root", (0, 0, 0))
    car = m.bone("carriage", (0, 0, 0), "root", density=1)
    for s in (-1, 1):
        car.add((s * 5 - 1.2, 3.4, -13), (2.4, 2.4, 26), oak)
    car.add((-6, 4.2, -2), (12, 1.6, 2), oak)
    car.add((-6, 4.2, 9), (12, 1.6, 2), oak)
    for i, z in enumerate((-10, 0, 10)):
        for s, nm in ((-1, "r"), (1, "l")):
            w = m.bone(f"wheel_{nm}{i}", (s * 7.2, 3.6, z), "carriage", density=1)
            w.add((s * 7.2 - 0.8, 0.0, z - 3.6), (1.6, 7.2, 7.2), walnut)
            w.add((s * 7.2 - 0.7, 0.0, z - 3.6), (1.4, 7.2, 7.2), oak, rotation=(45, 0, 0), pivot=(s * 7.2, 3.6, z))
            w.add((s * 7.2 - 1.0, 2.6, z - 1.0), (2.0, 2.0, 2.0), brass_nr)
    st = m.bone("stock", (0, 8, 0), "carriage", density=1)
    st.add((-1.6, 5.6, -16), (3.2, 3.0, 30), oak)
    st.add((-2.0, 5.4, -15.0), (4.0, 3.4, 1.0), brass_nr)
    st.add((-2.0, 5.4, 4.0), (4.0, 3.4, 1.0), brass_nr)
    st.add((-2.2, 8.4, 6.0), (4.4, 2.0, 3.0), brass)                          # trigger housing
    st.loc("muzzle", (0, 9.6, -17))
    for s, nm in ((-1, "r"), (1, "l")):
        b = m.bone(f"bow_{nm}", (s * 1.6, 8.6, -14.5), "stock", density=1)
        for j in range(4):
            x0 = s * (1.6 + j * 5.2)
            o = (x0, 7.8, -15.4 + j * 0.9) if s > 0 else (x0 - 5.4, 7.8, -15.4 + j * 0.9)
            b.add(o, (5.4, 1.6 - j * 0.2, 1.8), walnut if j % 2 == 0 else oak)
        tip = (s * 22.4, 8.6, -12.2)
        b.add((tip[0] - 0.7, 7.6, tip[2] - 0.7), (1.4, 2.0, 1.4), brass_nr)
        sb = m.bone(f"string_{nm}", tip, f"bow_{nm}", density=1)
        ln = math.hypot(22.4, 9.0)
        ang = math.degrees(math.atan2(9.0, 22.4))
        sb.add((tip[0] - (ln if s > 0 else 0), 8.45, tip[2] - 0.15), (ln, 0.3, 0.3), m_solid("e8ddc0", 0.04, 0),
               rotation=(0, -ang * s * -1 if s > 0 else ang, 0), pivot=tip)
    bolt = m.bone("bolt", (0, 9.6, -4), "stock", density=1)
    bolt.add((-0.5, 9.1, -19.0), (1.0, 1.0, 22.0), oak)
    bolt.add((-1.0, 8.6, -22.6), (2.0, 2.0, 3.6), steel)
    for a in (0, 120, 240):
        bolt.add((-0.15, 9.6, 0.0), (0.3, 1.6, 3.0), m_solid("f1ead8", 0.04, 0), rotation=(0, 0, a),
                 pivot=(0, 9.6, 1.5))
    return m


# --------------------------------------------------------------------------- 33-barrelled organ

def build_organ() -> Model:
    m = Model("geometry.epf.organ_gun", seed=1482)
    m.bone("root", (0, 0, 0))
    car = m.bone("carriage", (0, 0, 0), "root", density=1)
    car.add((-1.4, 3.0, 2.0), (2.8, 2.4, 16.0), oak, rotation=(-14, 0, 0), pivot=(0, 4, 2))  # trail
    car.add((-11.5, 7.0, -1.5), (23, 2.4, 3.0), walnut)                       # axle beam
    for s, nm in ((-1, "r"), (1, "l")):
        car.add((s * 10.5 - 1.0, 7.0, -2.5), (2.0, 9.0, 5.0), oak)             # rack cheeks
        w = m.bone(f"wheel_{nm}", (s * 12.6, 6.2, 0), "carriage", density=1)
        w.add((s * 12.6 - 0.9, 0.0, -6.2), (1.8, 12.4, 12.4), walnut)
        w.add((s * 12.6 - 0.8, 0.0, -6.2), (1.6, 12.4, 12.4), oak, rotation=(45, 0, 0), pivot=(s * 12.6, 6.2, 0))
        w.add((s * 12.6 - 1.1, 5.0, -1.2), (2.2, 2.4, 2.4), brass_nr)
    rack = m.bone("rack", (0, 13.0, 0), "carriage", density=1)
    rack.add((-9.6, 10.4, -6.0), (19.2, 5.2, 12.0), walnut)
    for face in range(3):
        rot = (face * 120, 0, 0)
        rack.add((-10.0, 15.4, -6.4), (20.0, 0.8, 12.8), oak, rotation=rot, pivot=(0, 13, 0))
        for b in range(11):
            x = -9.0 + b * 1.8
            rack.add((x - 0.6, 16.2, -10.0), (1.2, 1.2, 12.0), iron, rotation=rot, pivot=(0, 13, 0))
            rack.add((x - 0.75, 16.05, -10.3), (1.5, 1.5, 0.8), brass_nr, rotation=rot, pivot=(0, 13, 0))
    rack.loc("volley", (0, 16.8, -10.5))
    return m


# --------------------------------------------------------------------------- blueprint sheet

BLUEPRINT_VARIANTS = ("crossbow", "organ", "gear", "lion", "screw")


def blueprint_drawing(kind):
    ink = hx("5b3a1e")
    goldl = hx("ffd56a")

    def dec(setp, w, h):
        cx, cy = w / 2, h / 2
        sx, sy = w / 28.0, h / 36.0

        def L(x0, y0, x1, y1, c=ink, wd=1.0):
            line(setp, x0 * sx, y0 * sy, x1 * sx, y1 * sy, c, wd)

        def C(x, y, r, c=ink):
            circle(setp, x * sx, y * sy, r * min(sx, sy), c)
        for i in range(0, 28, 7):                       # faint grid
            L(i, 2, i, 34, hx("c7b08a"), 0.5)
        if kind == "crossbow":
            L(4, 14, 14, 10); L(24, 14, 14, 10); L(4, 14, 14, 18, goldl); L(24, 14, 14, 18, goldl)
            L(14, 6, 14, 30); C(9, 30, 2.5); C(19, 30, 2.5)
        elif kind == "organ":
            for k in range(7):
                L(5 + k * 3, 8, 5 + k * 3, 24)
            L(4, 24, 24, 24, goldl); C(6, 29, 4); C(22, 29, 4)
        elif kind == "gear":
            C(14, 18, 9, goldl); C(14, 18, 4)
            for k in range(8):
                a = k * math.pi / 4
                L(14 + math.cos(a) * 9, 18 + math.sin(a) * 9, 14 + math.cos(a) * 12, 18 + math.sin(a) * 12)
        elif kind == "lion":
            L(5, 20, 22, 20); L(5, 20, 5, 30); L(22, 20, 22, 30); L(10, 20, 10, 30); L(18, 20, 18, 30)
            C(23, 15, 4, goldl); L(5, 20, 2, 14)
        else:
            L(14, 4, 14, 32)
            for k in range(6):
                L(14, 8 + k * 3, 4 + (k % 2) * 16, 10 + k * 3, goldl)
        # signature mirror-writing flourish
        L(3, 33, 11, 33, ink, 0.6)
        L(17, 33, 25, 33, ink, 0.6)
    return dec


def parchment(f):
    col = mix(hx("e9d7ae"), hx("cdb284"), abs(f.v - 0.5) * 0.8 + abs(f.u - 0.5) * 0.6)
    col = shade(col, noise(f, 0.04))
    if f.edge:
        col = hx("a68650")
    return col


def build_blueprint(kind="crossbow") -> Model:
    m = Model("geometry.epf.blueprint", seed=1500)
    m.bone("root", (0, 0, 0))
    top = m.bone("sheet_t", (0, 18, 0), "root", material="emissive", density=2)
    top.add((-7, 18, -0.15), (14, 9, 0.3), parchment, glow=0.35,
            decals={"north": blueprint_drawing(kind), "south": blueprint_drawing(kind)})
    bot = m.bone("sheet_b", (0, 18, 0), "sheet_t", material="emissive", density=2)
    bot.add((-7, 9, -0.15), (14, 9, 0.3), parchment, glow=0.35)
    top.loc("sheet", (0, 18, 0))
    return m


def blueprint_texture(kind):
    """Same geometry/UV for every variant; returns the painted texture of one variant."""
    m = Model("geometry.epf.blueprint", seed=1500)
    m.bone("root", (0, 0, 0))
    top = m.bone("sheet_t", (0, 18, 0), "root", material="emissive", density=2)
    full = blueprint_drawing(kind)

    def upper(setp, w, h):
        full(lambda x, y, c: setp(x, y, c) if y < h else None, w, h * 2)

    def lower(setp, w, h):
        full(lambda x, y, c: setp(x, y - h, c) if y >= h else None, w, h * 2)
    top.add((-7, 18, -0.15), (14, 9, 0.3), parchment, glow=0.35, decals={"north": upper, "south": upper})
    bot = m.bone("sheet_b", (0, 18, 0), "sheet_t", material="emissive", density=2)
    bot.add((-7, 9, -0.15), (14, 9, 0.3), parchment, glow=0.35, decals={"north": lower, "south": lower})
    top.loc("sheet", (0, 18, 0))
    return m


# --------------------------------------------------------------------------- great gear

def build_great_gear() -> Model:
    m = Model("geometry.epf.great_gear", seed=1519)
    m.bone("root", (0, 0, 0))
    g = m.bone("gear", (0, 3, 0), "root", density=0.25)
    rimmat = m_cog("d9a645", "6f4614", "fbe2a0")
    for k in range(16):
        g.add((-7.4, 0, -37), (14.8, 6, 6), rimmat, rotation=(0, k * 22.5, 0), pivot=(0, 3, 0))
        g.add((-3.2, 0.5, -44), (6.4, 5, 7.4), rimmat, rotation=(0, k * 22.5 + 11.25, 0), pivot=(0, 3, 0))
    for k in range(6):
        g.add((-2.5, 0.8, -32), (5, 4.4, 26), m_brass("b9852f", "6f4614", "f2d080"), rotation=(0, k * 60, 0),
              pivot=(0, 3, 0))
    g.add((-7, -0.5, -7), (14, 7, 14), gold)
    g.add((-3, -1.0, -3), (6, 8, 6), iron)
    g.loc("hub", (0, 0, 0))
    return m
