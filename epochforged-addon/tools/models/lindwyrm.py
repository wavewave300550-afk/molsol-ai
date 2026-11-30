"""Boss 004 - Lindwyrm, Fighter / Serpentine Bruiser.

Faithful to the reference: swept-back black hair, long ivory horns, gold earrings with
green gems, heavy-lidded amber eyes and a composed smile, a black high-collar tunic with
gold trim, diamond brooches and tassels, ivory over-sleeves with gold cuffs, a dark green
drape, long black gloves, and an enormous serpentine lower body (no legs): ivory scales
with black and gold bands, ivory belly plates and a gold-tipped dorsal fin ridge.

The trunk telescopes (trunk_hi slides out of trunk_lo) so he can rear up without
stretching the upper body. The tail is a 12-segment chain animated with travelling
waves. Also defines the Sovereign Coil ring summoned by his ultimate.
"""
from __future__ import annotations

import math

from .common import (Model, anime_face, hx, m_brass, m_fabric, m_hair, m_leather, m_skin, m_solid, mirror_x, mix,
                     noise, shade)

SKIN = "f1d6c2"
HAIR = ("1d1b20", "0c0b0e", "45414c")
IVORY = "eee6d4"
BAND = "2b292b"
GOLD = "c9a24a"
TUNIC = "1b1a1c"
ROBE = "ece5d6"
GREEN = "2f3e2e"

skin = m_skin(SKIN)
hair = m_hair(*HAIR, wave=1.2)
gold = m_brass("dcb45a", "8e6420", "fff0b0", rivets=False)
glove = m_leather("161517", "050505", "3a3540")
robe = m_fabric(ROBE, "cfc5b2", fold_period=3)
horn = m_brass("efe6d2", "b9a988", "fffaf0", rivets=False)
green = m_fabric(GREEN, "1f2a1f", fold_period=4)


def serpent(idx=0, scale_px=2):
    """Ivory scales with black diagonal bands edged in gold; belly plates underneath."""
    iv, bd, gd = hx(IVORY), hx(BAND), hx(GOLD)
    belly = hx("f4eddd")

    def p(f):
        if f.face == "down" or (f.face in ("east", "west") and f.v > 0.72):
            col = belly if (f.y + f.x // 4) % 4 else shade(belly, -0.12)
            return shade(col, noise(f, 0.02))
        k = (f.x * 0.8 + f.y * 1.1 + idx * 9) % 16
        if k < 3.2:
            col = bd
        elif k < 4.2 or 15.2 < k:
            col = gd
        else:
            row = f.y // scale_px
            col = iv if (f.x // scale_px + row) % 2 else shade(iv, -0.07)
            if f.y % scale_px == scale_px - 1:
                col = shade(iv, -0.13)
        return shade(col, noise(f, 0.03))
    return p


def fin():
    g, d = hx(GOLD), hx(BAND)

    def p(f):
        return mix(g, d, min(1, f.v * 1.3)) if f.face != "down" else d
    return p


def tunic_front(f):
    u, v = f.u, f.v
    col = shade(hx(TUNIC), noise(f, 0.03))
    if abs(u - 0.62) < 0.035:                                   # offset closure with gold piping
        col = hx(GOLD)
    if v < 0.12:
        col = hx(GOLD) if v < 0.06 else hx(TUNIC)
    for cx, cy in ((0.34, 0.42), (0.7, 0.24)):                  # gold diamond brooch + embroidery
        d = abs(u - cx) * f.w + abs(v - cy) * f.h
        if d < 1.6:
            col = hx("8fd0b8") if d < 0.6 else hx(GOLD)
    if u < 0.12 or u > 0.88:                                    # ivory over-robe edges
        col = shade(hx(ROBE), -0.05 if f.y % 3 == 0 else 0)
    return col


def sash(f):
    col = shade(hx(TUNIC), noise(f, 0.03))
    if f.y == 0 or f.y == f.h - 1:
        col = hx(GOLD)
    if f.face == "north" and abs(f.u - 0.6) < 0.12 and 0.2 < f.v < 0.8:
        col = hx("8fd0b8") if abs(f.u - 0.6) < 0.05 else hx(GOLD)
    return col


def sleeve(f):
    col = robe(f)
    if f.v > 0.84:
        col = hx(GOLD) if f.y % 2 == 0 else shade(hx(GOLD), -0.2)
    return col


def tunic_panel(f):
    if f.face == "north":
        col = shade(hx(TUNIC), noise(f, 0.03))
    else:
        col = shade(hx(GREEN), noise(f, 0.03))
    if f.face in ("north", "south") and (f.x == 0 or f.x == f.w - 1 or f.y == f.h - 1):
        col = hx(GOLD)
    return col


def build() -> Model:
    m = Model("geometry.epf.lindwyrm", seed=404)
    m.bone("root", (0, 0, 0))
    g = m.bone("serp_g", (0, 0, 0), "root", density=1)
    g.add((-4.4, 0.0, -3.4), (8.8, 7.0, 8.8), serpent(0))
    lo = m.bone("trunk_lo", (0, 6, 0), "serp_g", density=1)
    lo.add((-4.0, 5.0, -3.3), (8.0, 7.0, 7.0), serpent(1))
    hi = m.bone("trunk_hi", (0, 11, 0), "trunk_lo", density=1)
    hi.add((-3.6, 3.0, -2.95), (7.2, 13.4, 6.2), serpent(2))
    hi.loc("coil_front", (0, 8, -8))
    hips = m.bone("hips", (0, 16, 0), "trunk_hi", density=2)
    hips.add((-3.4, 14.8, -2.05), (6.8, 3.0, 4.1), sash)
    for k, x in enumerate((-1.6, 1.2)):
        t = m.bone(f"tassel_{k + 1}", (x + 0.3, 15.0, -2.3), "hips", density=2)
        t.add((x, 9.4, -2.5), (0.6, 5.6, 0.6), m_solid(TUNIC, 0.05, 0))
        t.add((x - 0.2, 13.8, -2.7), (1.0, 1.0, 1.0), gold)
        t.add((x - 0.15, 8.4, -2.65), (0.9, 1.4, 0.9), gold)
    tf = m.bone("tunic_f", (0, 15.2, -2.3), "hips", density=2)
    tf.add((-3.0, 6.6, -2.75), (6.0, 8.6, 0.45), tunic_panel)
    tb = m.bone("tunic_b", (0, 15.2, 2.2), "hips", density=2)
    tb.add((-3.2, 7.0, 2.1), (6.4, 8.2, 0.45), tunic_panel)
    torso = m.bone("torso", (0, 18.6, 0), "hips", density=2)
    torso.add((-3.1, 17.8, -1.85), (6.2, 3.6, 3.7), m_solid(TUNIC), face_mats={"north": tunic_front})
    chest = m.bone("chest", (0, 21.2, 0), "torso", density=2)
    chest.add((-3.7, 21.2, -2.0), (7.4, 5.4, 4.0), m_solid(TUNIC), face_mats={"north": tunic_front})
    chest.add((-1.7, 25.9, -1.8), (3.4, 2.0, 3.4), m_leather(TUNIC, "000000", GOLD))      # mandarin collar
    chest.loc("chest_front", (0, 23.5, -2.4))
    dr = m.bone("drape", (3.4, 25.4, 1.2), "chest", density=2)
    dr.add((1.4, 11.0, 1.7), (3.6, 14.6, 0.5), green)
    dr.add((1.2, 23.8, -1.2), (3.8, 1.6, 3.2), green)
    neck = m.bone("neck", (0, 26.4, 0), "chest", density=2)
    neck.add((-0.9, 26.2, -0.9), (1.8, 1.6, 1.8), skin)
    head = m.bone("head", (0, 27.6, 0), "neck", density=3)
    head.add((-3.5, 27.4, -3.6), (7, 7, 7), skin,
             decals={"north": anime_face(SKIN, "e6b23a", "7a5010", "141216", "1d1b20", "smile", brow_tilt=1,
                                         lidded=True, slit=True, skin_shadow="ddb9a2")})
    head.loc("mouth", (0, 29.0, -4.0))
    hb = m.bone("hair", (0, 33, 0), "head", density=2)
    hb.add((-3.95, 32.6, -3.6), (7.9, 2.2, 7.6), hair)
    hb.add((-3.6, 33.8, -3.9), (7.2, 1.4, 6.0), hair, rotation=(-14, 0, 0), pivot=(0, 34, -1))     # swept back
    for x, rz in ((-3.4, -10), (2.0, 14)):
        hb.add((x, 29.6, -4.1), (1.4, 3.6, 0.6), hair, rotation=(0, 0, rz), pivot=(x + 0.7, 33.2, -4))
    hb.add((-4.15, 27.6, -2.4), (0.9, 5.4, 4.6), hair)
    hb.add((3.25, 27.6, -2.4), (0.9, 5.4, 4.6), hair)
    hb.add((-3.8, 25.6, 2.3), (7.6, 7.0, 1.6), hair)
    for x in (-2.8, -0.6, 1.6):
        hb.add((x, 24.2, 3.0), (1.4, 2.4, 0.8), hair, rotation=(-10, 0, 0), pivot=(x, 26, 3))
    for s, nm in ((-1, "r"), (1, "l")):
        h = m.bone(f"horn_{nm}", (s * 2.2, 34.2, 0.4), "head", density=2)
        segs = [((-1.0, 33.6, -0.6), (2.0, 3.0, 2.0), (-40, 0, s * -8)),
                ((-0.85, 35.4, 1.2), (1.7, 3.6, 1.7), (-78, 0, s * -10)),
                ((-0.7, 35.8, 4.2), (1.4, 3.6, 1.4), (-100, 0, s * -12)),
                ((-0.55, 35.2, 7.4), (1.1, 3.4, 1.1), (-70, 0, s * -10)),
                ((-0.4, 37.0, 9.6), (0.8, 3.0, 0.8), (-30, 0, s * -8))]
        for (o, sz, rot) in segs:
            ox = s * 2.2 + o[0]
            h.add((ox, o[1], o[2]), sz, horn, rotation=rot, pivot=(ox + sz[0] / 2, o[1], o[2] + sz[2] / 2))
        er = (-4.15, 27.4, -0.6)
        h.add(er if s < 0 else mirror_x(er, (0.6, 1.2, 0.6)), (0.6, 1.2, 0.6), gold)
        h.add((s * 3.85 - 0.3, 26.4, -0.6), (0.6, 0.9, 0.6), m_solid("4fa88a", 0.05, 0))
    for s, nm in ((-1, "r"), (1, "l")):
        def X(o, sz):
            return o if s < 0 else mirror_x(o, sz)
        a = m.bone(f"arm_{nm}", (s * 4.7, 25.6, 0), "chest", density=2)
        a.add(X((-6.3, 19.6, -1.6), (3.2, 6.8, 3.2)), (3.2, 6.8, 3.2), robe)
        a.add(X((-6.5, 23.0, -1.8), (3.6, 3.0, 3.6)), (3.6, 3.0, 3.6), m_leather(TUNIC, "000000", GOLD))
        fa = m.bone(f"forearm_{nm}", (s * 4.7, 19.8, 0), f"arm_{nm}", density=2)
        fa.add(X((-6.7, 15.8, -2.0), (4.0, 4.2, 4.0)), (4.0, 4.2, 4.0), sleeve)
        fa.add(X((-5.9, 13.8, -1.2), (2.4, 6.0, 2.4)), (2.4, 6.0, 2.4), glove)
        fa.add(X((-6.05, 15.4, -1.35), (2.7, 0.8, 2.7)), (2.7, 0.8, 2.7), gold)
        hd = m.bone(f"hand_{nm}", (s * 4.7, 14.0, 0), f"forearm_{nm}", density=2)
        hd.add(X((-5.7, 10.4, -1.2), (2.0, 3.6, 2.3)), (2.0, 3.6, 2.3), glove)
        hd.add(X((-5.6, 9.6, -1.1), (1.7, 0.9, 2.0)), (1.7, 0.9, 2.0), m_solid("0f0e10", 0.05, 0.1))
        hd.loc(f"hand_{nm}", (s * 4.7, 10.2, 0))

    # serpentine body: 12 segments behind the trunk, tapering, with a fin ridge
    widths = (7.8, 7.4, 7.0, 6.5, 6.0, 5.4, 4.8, 4.2, 3.6, 3.0, 2.4, 1.8)
    prev = "serp_g"
    z = 5.2
    for i, w in enumerate(widths):
        nm = f"serp_{i + 2}"
        ln = 8.0
        h = w * 0.92
        b = m.bone(nm, (0, h / 2, z), prev, density=1 if w > 3 else 2)
        b.add((-w / 2, 0.0, z), (w, h, ln + 0.4), serpent(i + 3))
        for k in (0.25, 0.7):
            b.add((-0.25, h - 0.3, z + ln * k), (0.5, 2.2 + w * 0.12, 1.6), fin(),
                  rotation=(-55, 0, 0), pivot=(0, h, z + ln * k))
        prev = nm
        z += ln
    tip = m.bone("serp_tip", (0, 1.0, z), prev, density=2)
    for k, rz in enumerate((-30, 0, 30)):
        tip.add((-0.3, 0.4, z), (0.6, 0.6, 4.5 - abs(rz) * 0.04), fin(), rotation=(0, rz, 0), pivot=(0, 1.0, z))
    tip.loc("tail_tip", (0, 1.0, z + 3))
    return m


HIDDEN: set = set()

# --------------------------------------------------------------------------- Sovereign Coil (ultimate)

def build_coil() -> Model:
    """A ring of serpent coils (radius 7.5 blocks) that rises around the arena and tightens."""
    m = Model("geometry.epf.sovereign_coil", seed=405)
    m.bone("root", (0, 0, 0))
    ring = m.bone("ring", (0, 0, 0), "root", density=0.5)
    R = 120
    n = 22
    for k in range(n):
        ang = k * 360 / n
        ring.add((-18.5, 0, -R - 5.5), (37, 10, 11), serpent(k, 3), rotation=(0, ang, 0), pivot=(0, 0, 0))
        ring.add((-0.5, 8.6, -R - 2), (1.0, 3.6, 3.0), fin(), rotation=(0, ang, 0), pivot=(0, 0, 0))
    ring.loc("ring", (0, 6, -R))
    return m
