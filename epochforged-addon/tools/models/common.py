"""Shared painters, palettes and decal helpers for EPOCHFORGED models."""
from __future__ import annotations

import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from modelkit import (TRANSPARENT, FaceCtx, Model, hx, m_gold, m_solid, mix,  # noqa: E402,F401
                      shade)


def noise(f: FaceCtx, amt: float):
    return (f.rng.random() - 0.5) * 2 * amt


# --------------------------------------------------------------------------- generic materials

def m_skin(base="f2d0b4", shadow="d9a988"):
    b, s = hx(base), hx(shadow)

    def p(f):
        col = mix(b, s, max(0.0, f.v - 0.55) * 0.9) if f.face in ("north", "south", "east", "west") else b
        if f.face == "down":
            col = s
        return shade(col, noise(f, 0.025))
    return p


def m_hair(base, dark, light, wave=1.0, highlight_band=True):
    b, d, l = hx(base), hx(dark), hx(light)

    def p(f):
        k = (f.x + int(round(math.sin(f.y * 0.7 + f.cube_index) * wave))) % 4
        col = b if k in (0, 1) else (d if k == 2 else shade(b, 0.08))
        if highlight_band and f.face in ("north", "south", "east", "west") and 0.15 < f.v < 0.32 and k != 2:
            col = mix(col, l, 0.55)
        if f.face == "up":
            col = mix(col, l, 0.25) if (f.x + f.y) % 3 == 0 else col
        if f.face == "down":
            col = shade(d, -0.1)
        return shade(col, noise(f, 0.04))
    return p


def m_fabric(base, fold=None, var=0.035, fold_period=3, horizontal=False):
    b = hx(base)
    fd = hx(fold) if fold else shade(b, -0.13)

    def p(f):
        k = f.y if horizontal else f.x
        col = fd if k % fold_period == 0 and f.face in ("north", "south", "east", "west") else b
        if f.face == "down":
            col = shade(col, -0.18)
        return shade(col, noise(f, var))
    return p


def m_brocade(base, pattern):
    b, pt = hx(base), hx(pattern)

    def p(f):
        x, y = f.x % 6, f.y % 6
        d = abs(x - 2.5) + abs(y - 2.5)
        col = pt if 1.5 < d < 2.6 else b
        if (x, y) in ((2, 2), (3, 3)):
            col = shade(pt, 0.1)
        return shade(col, noise(f, 0.03))
    return p


def m_leather(base, dark=None, stitch=None):
    b = hx(base)
    dk = hx(dark) if dark else shade(b, -0.25)
    st = hx(stitch) if stitch else shade(b, 0.28)

    def p(f):
        col = shade(b, noise(f, 0.06))
        if f.edge and min(f.w, f.h) > 2:
            col = dk
        elif min(f.w, f.h) > 4 and (f.x == 1 or f.x == f.w - 2) and f.y % 2 == 0:
            col = st
        return col
    return p


def m_brass(base="c9953f", dark="8a5c22", light="f2d080", panel=0, rivets=True):
    b, d, l = hx(base), hx(dark), hx(light)

    def p(f):
        t = f.v
        col = mix(l, b, min(1.0, t * 2.4)) if t < 0.42 else mix(b, d, (t - 0.42) / 0.58 * 0.8)
        if f.face == "up":
            col = mix(b, l, 0.5)
        if f.face == "down":
            col = d
        if panel and f.w > panel and f.x % panel == panel - 1:
            col = shade(d, -0.15)
        if f.edge and min(f.w, f.h) > 2:
            col = shade(d, -0.05) if f.y == f.h - 1 else shade(col, 0.12)
        if rivets and min(f.w, f.h) >= 5 and (f.x in (1, f.w - 2)) and (f.y in (1, f.h - 2)):
            col = shade(l, 0.2)
        if f.rng.random() < 0.03:
            col = shade(l, 0.3)
        return col
    return p


def m_steel(base="5e6066", dark="35363b"):
    b, d = hx(base), hx(dark)

    def p(f):
        col = mix(shade(b, 0.15), d, f.v * 0.7)
        if f.edge and min(f.w, f.h) > 2:
            col = shade(col, -0.2)
        return shade(col, noise(f, 0.04))
    return p


def m_wood(base="6b4426", grain="4e2f18", vertical=True, plank=0):
    b, g = hx(base), hx(grain)

    def p(f):
        k = f.x if vertical else f.y
        j = f.y if vertical else f.x
        wave = int(round(math.sin(j * 0.45 + k * 1.7 + f.cube_index) * 0.8))
        col = g if (k + wave) % 4 == 0 else b
        if plank and k % plank == plank - 1:
            col = shade(g, -0.25)
        if f.edge and min(f.w, f.h) > 2:
            col = shade(col, -0.15)
        return shade(col, noise(f, 0.05))
    return p


def m_trim_cloth(base, trim, lining=None, trim_px=2, edges=("bottom",), pattern=True):
    """Cloth with an embroidered gold trim along the listed edges (bottom/left/right/top)."""
    b, tr = hx(base), hx(trim)
    ln = hx(lining) if lining else None

    def p(f):
        if ln is not None and f.face == "north":
            return shade(ln, noise(f, 0.03))
        col = shade(b, -0.1) if f.x % 4 == 0 else b
        dist = 999
        if "bottom" in edges:
            dist = min(dist, f.h - 1 - f.y)
        if "top" in edges:
            dist = min(dist, f.y)
        if "left" in edges:
            dist = min(dist, f.x)
        if "right" in edges:
            dist = min(dist, f.w - 1 - f.x)
        if f.face in ("north", "south", "east", "west") and dist < trim_px:
            col = tr if dist < trim_px - 1 or not pattern else (shade(tr, -0.25) if (f.x + f.y) % 2 else tr)
        elif pattern and dist == trim_px and (f.x + f.y) % 3 == 0:
            col = mix(col, tr, 0.5)
        return shade(col, noise(f, 0.03))
    return p


def m_glass(base="fff4c6", edge="ffd27a"):
    b, e = hx(base), hx(edge)

    def p(f):
        col = mix(b, e, abs(f.u - 0.5) * 1.6)
        if f.x == 1 and f.y < f.h // 2:
            col = (255, 255, 255, 255)
        return col
    return p


def m_cog(base="c9953f", dark="7a4f1a", light="f0cf7a"):
    """Gear tooth / rim material: bright top, dark cut sides."""
    b, d, l = hx(base), hx(dark), hx(light)

    def p(f):
        if f.face in ("up", "north"):
            col = mix(l, b, f.v)
        elif f.face == "down":
            col = d
        else:
            col = mix(b, d, f.v)
        if f.edge and min(f.w, f.h) > 2:
            col = shade(col, -0.12)
        return shade(col, noise(f, 0.03))
    return p


# --------------------------------------------------------------------------- 2D decal helpers

def circle(setp, cx, cy, r, col, fill=None):
    for y in range(int(cy - r - 1), int(cy + r + 2)):
        for x in range(int(cx - r - 1), int(cx + r + 2)):
            d = math.hypot(x + 0.5 - cx, y + 0.5 - cy)
            if fill is not None and d < r - 0.6:
                setp(x, y, fill)
            elif abs(d - r) < 0.55:
                setp(x, y, col)


def line(setp, x0, y0, x1, y1, col, width=1.0):
    n = int(max(abs(x1 - x0), abs(y1 - y0)) * 2) + 1
    for i in range(n + 1):
        t = i / n
        x, y = x0 + (x1 - x0) * t, y0 + (y1 - y0) * t
        r = width / 2
        for yy in range(int(y - r), int(y + r) + 1):
            for xx in range(int(x - r), int(x + r) + 1):
                setp(xx, yy, col)


def anime_face(skin, iris, iris_dark, lash, brow, mouth="smile", blush=None, skin_shadow=None, brow_tilt=0,
               lidded=False, slit=False):
    """Decal for an anime face on a head's north face (designed on a 21 x 21 grid, scaled to the face).

    brow_tilt: 0 = calm, 1 = confident/arched (outer end raised), -1 = soft/worried.
    """
    sk, ir, ird, ls, br = hx(skin), hx(iris), hx(iris_dark), hx(lash), hx(brow)
    sks = hx(skin_shadow) if skin_shadow else shade(sk, -0.14)
    white = hx("fbf7f2")
    lip = shade(sk, -0.34)
    iris_hi = shade(ir, 0.35)

    def dec(setp, w, h):
        s = w / 21.0

        def P(x, y, c):
            x0, y0 = int(round(x * s)), int(round(y * s))
            x1, y1 = int(round((x + 1) * s)), int(round((y + 1) * s))
            for yy in range(y0, max(y0 + 1, y1)):
                for xx in range(x0, max(x0 + 1, x1)):
                    setp(xx, yy, c)
        for ex, mirror in ((4, False), (12, True)):
            def X(i):                    # i = 0 outer .. 4 inner
                return ex + (i if not mirror else 4 - i)
            # brows
            for i in range(5):
                lift = 0
                if brow_tilt > 0:
                    lift = 1 if i <= 1 else 0
                elif brow_tilt < 0:
                    lift = 1 if i >= 3 else 0
                P(X(i), 8 - lift, br)
            # thick upper lash line with an outer flick
            for i in range(5):
                P(X(i), 10, ls)
            P(X(0) + (-1 if not mirror else 1), 10, ls)
            P(X(0) + (-1 if not mirror else 1), 11, shade(ls, 0.15))
            # eye: rows 11..14, columns 0..4 (white at the ends, iris in the middle)
            for row in range(11, 15):
                for i in range(5):
                    col = white
                    if 1 <= i <= 3:
                        col = ird if row == 11 else (ir if row < 14 else iris_hi)
                        if i == 2 and row in (12, 13):
                            col = shade(ird, -0.25)
                    if row == 14 and i in (0, 4):
                        continue
                    P(X(i), row, col)
            if slit:                                             # draconic slit pupil
                P(X(2), 12, shade(ird, -0.45))
                P(X(2), 13, shade(ird, -0.45))
                P(X(1), 12, ir)
            P(X(1), 12, white)                                   # catch-light
            P(X(3), 13, shade(white, -0.1))
            if lidded:                                           # heavy, half-closed lids
                for i in range(5):
                    P(X(i), 11, ls)
                P(X(0) + (-1 if not mirror else 1), 11, ls)
            P(X(4) + (1 if not mirror else -1), 13, shade(sk, -0.08))
        P(10, 16, sks)
        P(10, 15, shade(sks, 0.1))
        if mouth == "smile":
            for x in (9, 10, 11):
                P(x, 18, lip)
            P(8, 17, shade(lip, 0.2))
            P(12, 17, shade(lip, 0.2))
        elif mouth == "grin":                                    # open confident grin with fangs
            for x in range(7, 14):
                P(x, 17, lip)
            P(7, 16, shade(lip, 0.1))
            P(13, 16, shade(lip, 0.1))
            for x in range(8, 13):
                P(x, 18, hx("5a1f1f"))
            P(8, 18, white)
            P(12, 18, white)
            for x in (9, 10, 11):
                P(x, 19, shade(lip, 0.15))
        elif mouth == "smirk":
            for x in (8, 9, 10):
                P(x, 18, lip)
            P(11, 17, lip)
            P(12, 16, shade(lip, 0.15))
        if blush:
            bl = hx(blush)
            for x in (3, 4, 16, 17):
                P(x, 16, mix(sk, bl, 0.3))
        for x in range(21):
            P(x, 20, sks)
    return dec


def mirror_x(origin, size):
    """Mirror a cube authored on the entity's right side (-X) to the left side (+X)."""
    return (-(origin[0] + size[0]), origin[1], origin[2])


def bulb_parts(bone, cx, cy, cz, scale=1.0, glass="fff1c2", base="b8862f"):
    """Incandescent bulb: brass screw base, pear-shaped emissive glass, glowing filament.

    The bulb points down from (cx, cy, cz) along -Y (held by its base)."""
    s = scale
    bone.add((cx - 0.45 * s, cy - 0.7 * s, cz - 0.45 * s), (0.9 * s, 0.7 * s, 0.9 * s),
             m_brass(base, "6b4512", "f2d080", rivets=False), glow=0.15)
    bone.add((cx - 0.75 * s, cy - 1.5 * s, cz - 0.75 * s), (1.5 * s, 0.8 * s, 1.5 * s), m_glass(glass), glow=0.92)
    bone.add((cx - 1.0 * s, cy - 3.0 * s, cz - 1.0 * s), (2.0 * s, 1.5 * s, 2.0 * s), m_glass(glass), glow=0.95)
    bone.add((cx - 0.7 * s, cy - 3.4 * s, cz - 0.7 * s), (1.4 * s, 0.4 * s, 1.4 * s), m_glass(glass), glow=0.95)
    bone.add((cx - 0.25 * s, cy - 2.6 * s, cz - 0.25 * s), (0.5 * s, 1.1 * s, 0.5 * s),
             m_solid("ffb347", 0.05, 0), glow=1.0, inflate=0.02)
