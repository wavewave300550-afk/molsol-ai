"""Edison's machines: the generator (The Last Light), the electric restraint chair and the
shared prop entity (floating bulb, gear bomb, cannonball, crossbow bolt)."""
from __future__ import annotations

from .common import (Model, bulb_parts, circle, hx, line, m_brass, m_cog, m_fabric, m_glass, m_solid, m_steel,
                     m_wood, mix, noise, shade)
from .inventions import gear_ring

BRASS = ("c9953f", "8a5c22", "f2d080")
brass = m_brass(*BRASS)
brass_nr = m_brass(*BRASS, rivets=False)
wood = m_wood("5c3a22", "3f2715", plank=4)
dark_wood = m_wood("3d2616", "2a190d")
steel = m_steel()
rubber = m_steel("1c1c1f", "0e0e10")


def gauge_face(f):
    d = ((f.u - 0.5) ** 2 + (f.v - 0.5) ** 2) ** 0.5
    if d > 0.48:
        return hx("8a5c22")
    col = hx("efe8d4")
    if 0.36 < d < 0.44 and (f.x + f.y) % 2 == 0:
        col = hx("3a2a1a")
    if f.v > 0.62 and abs(f.u - 0.7) < 0.12:
        col = hx("c0392b")
    return col


def front_panel(f):
    col = wood(f)
    if f.edge:
        col = hx("c9953f")
    return col


def build_generator() -> Model:
    m = Model("geometry.epf.generator", seed=1879)
    m.bone("root", (0, 0, 0))
    base = m.bone("base", (0, 0, 0), "root", density=1)
    for sx in (-1, 1):
        for sz in (-1, 1):
            base.add((sx * 6.6 - 1.6, 0, sz * 5.2 - 1.6), (3.2, 3.2, 3.2), brass)
    base.add((-8.4, 2.6, -6.8), (16.8, 1.6, 13.6), dark_wood)
    body = m.bone("cabinet", (0, 4, 0), "base", density=1)
    body.add((-7.8, 4.2, -6.2), (15.6, 25.8, 12.4), wood)
    for x in (-8.1, 7.1):
        body.add((x, 4.2, -6.5), (1.0, 25.8, 1.0), brass_nr)
        body.add((x, 4.2, 5.5), (1.0, 25.8, 1.0), brass_nr)
    body.add((-8.2, 16.4, -6.6), (16.4, 0.8, 13.2), brass_nr)
    lid = m.bone("lid", (0, 30, 0), "cabinet", density=1)
    lid.add((-8.6, 30.0, -7.0), (17.2, 1.6, 14.0), dark_wood)
    lid.add((-8.8, 29.6, -7.2), (17.6, 0.6, 14.4), brass_nr)
    lid.loc("seat", (0, 31.6, 0))
    fr = m.bone("front", (0, 4.2, -6.4), "cabinet", density=2)
    fr.add((-7.0, 17.4, -6.9), (14.0, 11.6, 0.6), front_panel)
    fr.add((-7.0, 5.0, -6.9), (14.0, 11.0, 0.6), front_panel)
    fr.add((-4.0, 6.4, -7.1), (8.0, 7.0, 0.3), m_glass("6b5f3f", "3f3825"))        # lower window
    for i, x in enumerate((-4.6, 0, 4.6)):
        fr.add((x - 1.7, 20.6, -7.2), (3.4, 3.4, 0.4), gauge_face)
        nd = m.bone(f"needle_{i + 1}", (x, 22.3, -7.45), "front", density=4)
        nd.add((x - 0.12, 22.3, -7.55), (0.24, 1.5, 0.1), m_solid("1a1a1a", 0.02, 0))
        lv = m.bone(f"lever_{i + 1}", (x, 18.6, -7.2), "front", density=2)
        lv.add((x - 0.6, 17.8, -7.6), (1.2, 1.2, 0.6), brass_nr)
        lv.add((x - 0.3, 18.2, -8.6), (0.6, 0.6, 1.6), steel, rotation=(-30, 0, 0), pivot=(x, 18.4, -7.8))
        lv.add((x - 0.45, 18.0, -10.2), (0.9, 1.0, 1.6), m_solid("8e2a22", 0.05, 0.1), rotation=(-30, 0, 0),
               pivot=(x, 18.4, -7.8))
    fr.add((5.6, 6.0, -7.2), (1.2, 1.2, 0.4), m_solid("b8322a", 0.05, 0))            # red button
    fr.loc("front", (0, 14, -7.6))
    bl = m.bone("bulbs", (0, 30, -4.2), "cabinet", material="emissive", density=3)
    for x in (-4.2, -1.4, 1.4, 4.2):
        bl.add((x - 0.55, 25.6, -7.3), (1.1, 0.8, 1.1), brass_nr, glow=0.1)
        bulb_parts(bl, x, 29.8, -6.8, 0.9)
    bl.loc("bulbs", (0, 27, -7.4))
    lo = m.bone("bulb_low", (0, 10, -5.2), "front", material="emissive", density=3)
    bulb_parts(lo, 0, 12.6, -6.6, 0.9)
    coil = m.bone("coil", (-9.0, 14, 0), "cabinet", density=1)
    coil.add((-11.6, 8.0, -2.2), (3.6, 15.0, 4.4), rubber)
    for y in (8.4, 12.0, 15.6, 19.2, 22.2):
        coil.add((-12.0, y, -2.6), (4.4, 1.0, 5.2), brass_nr)
    coil.loc("coil_top", (-9.8, 23.5, 0))
    for s, nm in ((-1, "l"), (1, "r")):
        cb = m.bone(f"cables_{nm}", (s * 8.0, 22, 2), "cabinet", density=1)
        for k in range(4):
            y = 22 - k * 4.6
            cb.add((s * 8.2 - (1.4 if s < 0 else 0), y - 4.4, 1.0 + (k % 2) * 1.6), (1.4, 4.6, 1.4), rubber,
                   rotation=(0, 0, s * (10 if k % 2 else -10)), pivot=(s * 8.2, y, 2))
        cb.add((s * 8.0 - 1.0, 2.0, 1.0), (2.0, 2.0, 3.0), rubber)
    arc = m.bone("arc_points", (0, 31, 0), "cabinet")
    arc.loc("arc_l", (-8, 31, 0))
    arc.loc("arc_r", (8, 31, 0))
    return m


# --------------------------------------------------------------------------- electric restraint chair

def build_chair() -> Model:
    m = Model("geometry.epf.electric_chair", seed=1880)
    m.bone("root", (0, 0, 0))
    base = m.bone("base", (0, 0, 0), "root", density=1)
    base.add((-8.5, 0, -8.5), (17, 1.6, 17), m_brass("8a5c22", "5a3a12", "c9953f", rivets=True))
    base.add((-7.6, 1.6, -7.6), (15.2, 0.6, 15.2), m_steel("4a4b50", "2a2b2f"))
    for s in (-1, 1):
        base.add((s * 6 - 1, 1.6, -6), (2, 6, 2), dark_wood)
        base.add((s * 6 - 1, 1.6, 4), (2, 6, 2), dark_wood)
    base.loc("base", (0, 1, 0))
    seat = m.bone("seat", (0, 7.6, 0), "base", density=1)
    seat.add((-7.5, 7.6, -7.5), (15, 2.4, 14.5), wood)
    back = m.bone("back", (0, 9.6, 6.5), "seat", density=1)
    back.add((-7.5, 9.6, 5.2), (15, 20, 2.4), wood)
    back.add((-8.0, 28.8, 4.8), (16, 1.4, 3.2), brass_nr)
    back.add((-2.0, 14.0, 4.9), (4, 10, 0.4), m_steel("8a8d93", "4a4b50"))
    for s, nm in ((-1, "r"), (1, "l")):
        arm = m.bone(f"armrest_{nm}", (s * 7.5, 10, 0), "seat", density=1)
        arm.add((s * 7.5 - (2.4 if s < 0 else 0), 10.0, -6.5), (2.4, 5.2, 11), dark_wood)
        cl = m.bone(f"clamp_{nm}", (s * 6.4, 15.6, -2.0), f"armrest_{nm}", density=2)
        cl.add((s * 6.4 - 1.6, 15.2, -3.4), (3.2, 2.2, 3.0), m_brass("d6a246", "8a5c22", "fbe2a0"))
        cl.add((s * 6.4 - 1.7, 16.9, -3.5), (3.4, 0.6, 3.2), steel)
    lc = m.bone("leg_clamp", (0, 4, -7.4), "base", density=2)
    lc.add((-6.0, 3.2, -8.2), (12.0, 2.2, 1.4), m_brass("d6a246", "8a5c22", "fbe2a0"))
    cr_arm = m.bone("crown_arm", (0, 28, 6), "back", density=1)
    cr_arm.add((-0.8, 28.0, 5.2), (1.6, 8.0, 1.6), steel)
    cr_arm.add((-0.8, 34.4, -1.2), (1.6, 1.6, 7.6), steel)
    crown = m.bone("crown", (0, 33.6, -0.6), "crown_arm", density=2)
    crown.add((-3.0, 31.4, -3.4), (6.0, 2.4, 6.0), brass)
    crown.add((-3.4, 30.8, -3.8), (6.8, 0.8, 6.8), steel)
    crown.add((-0.6, 33.6, -1.2), (1.2, 1.2, 1.2), m_solid("2a2a2a", 0.03, 0))
    crown.loc("crown", (0, 31, -0.4))
    cab = m.bone("cables", (0, 30, 7), "back", density=1)
    for k in range(4):
        cab.add((-5 + k * 3, 2, 7.6), (1.0, 27, 1.0), rubber, rotation=(0, 0, (k - 1.5) * 3), pivot=(0, 29, 8))
    return m


# --------------------------------------------------------------------------- props (variant by property)

PROP_VARIANTS = ("bulb", "gear", "cannonball", "bolt", "spear", "meteor")


def build_prop_bulb() -> Model:
    m = Model("geometry.epf.prop_bulb", seed=21)
    m.bone("root", (0, 0, 0))
    b = m.bone("bulb", (0, 6, 0), "root", material="emissive", density=4)
    bulb_parts(b, 0, 9.0, 0, 2.0)
    b.add((-0.7, 9.0, -0.7), (1.4, 1.2, 1.4), m_steel("2a2a2e", "141416"), glow=0.0)
    b.loc("glow", (0, 5, 0))
    return m


def build_prop_gear() -> Model:
    m = Model("geometry.epf.prop_gear", seed=22)
    m.bone("root", (0, 0, 0))
    g = m.bone("gear", (0, 5, 0), "root", density=2)
    g.add((-2.6, 4.0, -2.6), (5.2, 2.0, 5.2), m_brass("d6a246", "8a5c22", "fbe2a0"))
    g.add((-1.0, 3.6, -1.0), (2.0, 2.8, 2.0), steel)
    gear_ring(g, 0, 5, 0, 2.3, 10, (1.4, 1.6, 1.6), axis="y")
    g.loc("gear", (0, 5, 0))
    return m


def build_prop_cannonball() -> Model:
    m = Model("geometry.epf.prop_cannonball", seed=23)
    m.bone("root", (0, 0, 0))
    b = m.bone("ball", (0, 3.5, 0), "root", density=2)
    iron = m_steel("3f4146", "1e1f22")
    b.add((-3, 0.5, -3), (6, 6, 6), iron)
    b.add((-2.2, -0.1, -2.2), (4.4, 7.2, 4.4), iron)
    b.add((-3.6, 1.3, -2.2), (7.2, 4.4, 4.4), iron)
    b.add((-2.2, 1.3, -3.6), (4.4, 4.4, 7.2), iron)
    b.loc("ball", (0, 3.5, 0))
    return m


def build_prop_bolt() -> Model:
    m = Model("geometry.epf.prop_bolt", seed=24)
    m.bone("root", (0, 0, 0))
    b = m.bone("bolt", (0, 1.5, 0), "root", density=1)
    b.add((-0.6, 0.9, -10.0), (1.2, 1.2, 20.0), m_wood("9a6a3a", "75492a"))
    b.add((-1.1, 0.4, -13.6), (2.2, 2.2, 3.8), m_steel("c9ccd2", "6e7178"))
    for a in (0, 120, 240):
        b.add((-0.15, 1.5, 7.0), (0.3, 2.0, 3.2), m_solid("f1ead8", 0.04, 0), rotation=(0, 0, a),
              pivot=(0, 1.5, 8.5))
    b.loc("tail", (0, 1.5, 10))
    return m


def _fire(f):
    t = f.v
    if t < 0.5:
        return mix(hx("fff3b0"), hx("ffa030"), t * 2)
    return mix(hx("ffa030"), hx("d82a14"), (t - 0.5) * 2)


def build_prop_spear() -> Model:
    """Ember Lance: a spear of compressed fire with a white-hot core, pointing along -Z."""
    m = Model("geometry.epf.prop_spear", seed=25)
    m.bone("root", (0, 0, 0))
    b = m.bone("spear", (0, 1.5, 0), "root", material="emissive", density=2)
    b.add((-0.45, 1.05, -12.0), (0.9, 0.9, 22.0), _fire, glow=1.0)
    b.add((-0.9, 0.6, -15.5), (1.8, 1.8, 4.0), m_solid("fff6c8", 0.03, 0), glow=1.0)
    b.add((-0.6, 0.9, -17.5), (1.2, 1.2, 2.2), m_solid("ffd86a", 0.03, 0), glow=1.0)
    for a in (0, 90):
        b.add((-1.3, 1.35, 6.0), (2.6, 0.3, 5.0), _fire, glow=1.0, rotation=(0, 0, a), pivot=(0, 1.5, 8.5))
    b.loc("tail", (0, 1.5, 10))
    return m


def build_prop_meteor() -> Model:
    """Crimson Meteor: a cracked basalt core glowing from within."""
    m = Model("geometry.epf.prop_meteor", seed=26)
    m.bone("root", (0, 0, 0))
    b = m.bone("rock", (0, 4, 0), "root", density=2)
    rock = m_steel("3a2420", "1a0f0c")
    b.add((-3.5, 0.5, -3.5), (7, 7, 7), rock)
    b.add((-2.6, -0.2, -2.6), (5.2, 8.4, 5.2), rock)
    b.add((-4.2, 1.4, -2.6), (8.4, 5.2, 5.2), rock)
    core = m.bone("core", (0, 4, 0), "rock", material="emissive", density=2)
    core.add((-3.6, 2.6, -3.0), (7.2, 0.6, 6.0), _fire, glow=1.0)
    core.add((-0.4, 0.4, -3.6), (0.8, 7.2, 7.2), _fire, glow=1.0)
    core.add((-2.0, 4.6, -3.62), (4.0, 0.5, 0.2), m_solid("ffcf5a", 0.04, 0), glow=1.0)
    b.loc("core", (0, 4, 0))
    return m
