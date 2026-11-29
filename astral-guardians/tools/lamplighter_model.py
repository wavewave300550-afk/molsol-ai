"""
Guardian No.004 - DUSK LAMPLIGHTER: model + texture, and the two props its abilities use.

An original design: a tall, lean, unhurried spirit that walks the streets at dusk. A long
charcoal-indigo greatcoat with a high collar, brass buttons and split tails lined in dusk violet
(ember seams glow in the lining), soot-black gloves and boots, a bandolier of little lantern-vials -
and, where a head would be, a brass street-lantern: four posts, glass, a roof with a chimney cap,
and an amber flame with two brighter slits in it. Behind its right shoulder floats a candle-clock:
a marked candle in a brass holder, ringed by turning hour-rings.

The skeleton keeps the bone names of the other guardians so the shared animations apply; see
lamplighter_anims.py. Extra bones: `flame` (the lantern flame flickers, flares and leans),
`candle_flame`, `fingers_[rl]` (the forefinger) and `thumb_[rl]` (so a hand can pinch), and
`fx_ring` (the ring of ember script under the ultimate).
"""
from __future__ import annotations

import math
import random
from typing import Callable

from modelkit import Canvas, FaceCtx, Model, Painter, RGBA, TRANSPARENT, glow, hx, mix, shade, with_alpha
from sentinel_model import brass, clear, d_seq, ghost, glowp, mirror_bone

# --------------------------------------------------------------------------- palette
COAT, COAT_L, COAT_D = hx("363a5c"), hx("50558a"), hx("1d1f36")
LINING, LINING_L, LINING_D = hx("6d4aa3"), hx("9470cf"), hx("44296e")
BRASS, BRASS_L, BRASS_D = hx("c99c3e"), hx("f5df94"), hx("70501c")
SOOT, SOOT_L, SOOT_D = hx("22222c"), hx("3a3a48"), hx("0e0e14")
TROUSER, TROUSER_L, TROUSER_D = hx("2a2b3c"), hx("3c3e56"), hx("15161f")
EMBER, EMBER_CORE, EMBER_D = hx("ff7a1e"), hx("ffe0a0"), hx("c2400c")
AMBER, AMBER_CORE = hx("ffb52e"), hx("fff6cf")
WAX, WAX_L, WAX_D = hx("efe2c0"), hx("fff8e4"), hx("b9a67c")

CANDLE_C = (-7.5, 34.0, 9.5)      # the candle-clock: centre of its hour rings
SEAL_R = 20.0                    # radius of the ring of ember script (units)


# --------------------------------------------------------------------------- painters

def cloth(base: RGBA = COAT, light: RGBA = COAT_L, dark: RGBA = COAT_D, fold: int = 5) -> Painter:
    """Heavy wool: light from above, soft folds, a lighter edge so the dark coat keeps its outline."""
    def p(f: FaceCtx) -> RGBA:
        col = mix(light, base, min(1.0, 0.15 + f.v * 1.5)) if f.v < 0.5 else mix(base, dark, (f.v - 0.5) * 0.9)
        if fold and f.side and f.h > 6:
            if f.x % fold == 2:
                col = shade(col, -0.16)
            elif f.x % fold == 3:
                col = shade(col, 0.07)
        col = shade(col, (f.rng.random() - 0.5) * 0.05)
        if f.face == "up":
            col = shade(col, 0.1)
        elif f.face == "down":
            col = shade(col, -0.25)
        if min(f.w, f.h) >= 4 and f.side and (f.x == 0 or f.y == 0):
            col = shade(col, 0.12)
        return col
    return p


def lining() -> Painter:
    """The inside of the coat: dusk-violet silk, quilted, with ember light running along the seams."""
    def p(f: FaceCtx) -> RGBA:
        col = mix(LINING_L, LINING, min(1.0, 0.2 + f.v))
        col = mix(col, LINING_D, max(0.0, f.v - 0.55))
        if (f.x + f.y) % 4 == 0:
            col = shade(col, -0.14)
        if f.side and f.w >= 6 and f.x % 6 == 3 and 0 < f.y < f.h - 1:
            return glow(EMBER if f.y % 3 else EMBER_CORE, 0.85)
        return shade(col, (f.rng.random() - 0.5) * 0.05)
    return p


def leather(base: RGBA = SOOT, light: RGBA = SOOT_L, dark: RGBA = SOOT_D) -> Painter:
    def p(f: FaceCtx) -> RGBA:
        col = shade(base, 0.12 - 0.2 * f.v + (f.rng.random() - 0.5) * 0.06)
        if f.face == "up":
            col = mix(col, light, 0.5)
        elif f.face == "down":
            col = dark
        if min(f.w, f.h) >= 4 and (f.x == 0 or f.y == 0):
            col = mix(col, light, 0.55)
        return col
    return p


def flame(strength: float = 1.0) -> Painter:
    """Fire, hottest at the top of the wick: ember at the base, amber, then nearly white."""
    def p(f: FaceCtx) -> RGBA:
        if f.face == "up":
            return glow(AMBER_CORE, strength)
        if f.face == "down":
            return glow(EMBER_D, strength)
        v = f.v + (f.rng.random() - 0.5) * 0.15
        col = mix(AMBER_CORE, AMBER, v / 0.45) if v < 0.45 else mix(AMBER, EMBER, (v - 0.45) / 0.4)
        if abs(2 * f.u - 1) > 0.6:
            col = mix(col, EMBER, 0.45)
        return glow(col, strength)
    return p


def pane() -> Painter:
    """Lantern glass: nothing at all, except the sheen that says a pane is there."""
    def p(f: FaceCtx) -> RGBA:
        if f.y == 0 or f.y == f.h - 1:
            return BRASS_D
        if f.face in ("north", "west") and f.x + f.y == 4 and 1 <= f.x <= 3:
            return glow(hx("fff3cf"), 0.7)                           # one short glint near a top corner
        return TRANSPARENT
    return p


def vial() -> Painter:
    """A lantern-vial on the bandolier: brass cap, a drop of ember light."""
    def p(f: FaceCtx) -> RGBA:
        if f.side and f.y == 0:
            return BRASS_L if f.x == 0 else BRASS
        if f.face == "up":
            return BRASS
        return glow(EMBER_CORE if (f.side and f.y == 1 and f.x == 0) else EMBER, 0.95)
    return p


def wax() -> Painter:
    """The candle of the candle-clock: pale wax ringed with hour marks."""
    def p(f: FaceCtx) -> RGBA:
        col = shade(WAX, 0.08 - 0.25 * abs(2 * f.u - 1) ** 2 + (f.rng.random() - 0.5) * 0.04)
        if f.side:
            if f.y < 2:
                return glow(mix(AMBER, WAX_L, 0.5), 0.6)          # the wax glows under its flame
            if f.y % 4 == 3:
                col = mix(BRASS_D, EMBER_D, 0.3) if f.y % 8 == 7 else WAX_D
            if f.y % 8 == 5 and f.x == f.w // 2:
                col = BRASS_D                                        # a numeral, more or less
        return col
    return p


def haze(rim: int = 36, body: int = 10, glint: int = 46) -> Painter:
    """The haze bubble (blend material: alpha = opacity): next to nothing, a little more at its edges."""
    def p(f: FaceCtx) -> RGBA:
        a = rim if f.edge else body
        if f.face in ("north", "up", "west") and 0.18 < f.u < 0.42 and 0.16 < f.v < 0.3:
            a = glint
        if f.face in ("north", "west") and abs(f.u - 0.2) < 0.06 and 0.3 <= f.v < 0.5:
            a = glint - 12
        return with_alpha(hx("fff1dc") if a > body else hx("f3ecff"), a)
    return p


# --------------------------------------------------------------------------- decals

def d_buttons(cols=(0.3, 0.7), step: int = 4, y0: int = 2, col: RGBA = BRASS) -> Callable[[Canvas], None]:
    def d(cv: Canvas) -> None:
        for cf in cols:
            x = int(cv.w * cf)
            for y in range(y0, cv.h - 1, step):
                cv.set(x, y, BRASS_L)
                cv.set(x, y + 1, shade(col, -0.2))
    return d


def d_breast(cv: Canvas) -> None:
    """Coat front: lapels folded back to show the lining, the closing seam, two rows of buttons."""
    w, h = cv.w, cv.h
    cx = w // 2
    for y in range(0, int(h * 0.6)):
        half = int((1 - y / (h * 0.6)) * 4) + 1
        for x in range(cx - half, cx + half):
            edge = x in (cx - half, cx + half - 1)
            cv.set(x, y, BRASS if edge else (SOOT if abs(x - cx + 0.5) < 1.2 else LINING))
    cv.vline(cx, int(h * 0.6), h - 1, COAT_D)
    cv.vline(cx - 1, int(h * 0.6), h - 1, shade(COAT_L, 0.1))
    d_buttons((0.22, 0.78), 4, 3)(cv)


def d_waist(cv: Canvas) -> None:
    w, h = cv.w, cv.h
    cx = w // 2
    cv.vline(cx, 0, h - 1, COAT_D)
    cv.vline(cx - 1, 0, h - 1, shade(COAT_L, 0.1))
    d_buttons((0.25, 0.75), 4, 1)(cv)


def d_back_seam(cv: Canvas) -> None:
    w, h = cv.w, cv.h
    cx = w // 2
    cv.vline(cx, 1, h - 1, COAT_D)
    cv.vline(cx - 1, 1, h - 1, shade(COAT_L, 0.05))
    cv.hline(1, w - 2, int(h * 0.35), COAT_D)


def d_hem(ember: bool = True, inner: str = "") -> Callable[[Canvas], None]:
    """Brass piping down the open edge of a coat panel and an ember-lit hem."""
    def d(cv: Canvas) -> None:
        w, h = cv.w, cv.h
        if inner == "left":
            cv.vline(0, 0, h - 1, BRASS)
        elif inner == "right":
            cv.vline(w - 1, 0, h - 1, BRASS)
        if ember:
            for x in range(w):
                cv.set(x, h - 2, glow(EMBER if x % 3 else EMBER_CORE, 0.85))
            cv.hline(0, w - 1, h - 1, COAT_D)
    return d


def d_cuff(cv: Canvas) -> None:
    w, h = cv.w, cv.h
    for x in range(w):
        cv.set(x, 0, glow(EMBER if x % 2 else EMBER_CORE, 0.9))
    cv.hline(0, w - 1, h - 1, BRASS)
    cv.set(w // 2, h // 2, BRASS_L)


def d_tip(cv: Canvas) -> None:
    """A lamplighter's thimbles: forefinger and thumb are capped in brass, and the very tips still glow."""
    if cv.h <= 3:                                          # the end face
        cv.rect(0, 0, cv.w, cv.h, glow(EMBER_CORE))
        return
    for x in range(cv.w):
        cv.set(x, cv.h - 1, glow(EMBER_CORE, 1.0))
        cv.set(x, cv.h - 2, glow(EMBER, 0.95))
        cv.set(x, cv.h - 3, BRASS_L)
        cv.set(x, cv.h - 4, BRASS)


def d_fingers(cv: Canvas) -> None:
    for i in range(1, 3):
        cv.vline(int(round(i * cv.w / 3)), 1, cv.h - 1, SOOT_D)
    cv.hline(0, cv.w - 1, cv.h - 1, SOOT_L)


def d_slits(cv: Canvas) -> None:
    """The nearest thing it has to a gaze: two white-hot slits in the flame."""
    w, h = cv.w, cv.h
    for x in (1, w - 2):
        cv.vline(x, int(h * 0.3), int(h * 0.62), glow(hx("ffffff")))


def d_boot(cv: Canvas) -> None:
    w, h = cv.w, cv.h
    y = int(h * 0.3)
    cv.hline(0, w - 1, y, SOOT_L)
    cv.hline(0, w - 1, y + 1, SOOT_D)
    cv.rect(w // 2 - 1, y - 1, 3, 3, BRASS)
    cv.set(w // 2, y, BRASS_D)


def d_side_seam(cv: Canvas) -> None:
    for y in range(2, cv.h - 1):
        cv.set(cv.w // 2, y, glow(EMBER_D if y % 3 else EMBER, 0.7))


def d_epaulette(cv: Canvas) -> None:
    cv.frame(0, 0, cv.w, cv.h, BRASS_D)
    for y in range(1, cv.h - 1, 2):
        cv.hline(1, cv.w - 2, y, BRASS_L)
    cv.set(cv.w // 2, cv.h // 2, glow(EMBER, 0.9))


def d_hour_ring(lit: bool = False) -> Callable[[Canvas], None]:
    """An hour ring seen from above: a brass annulus with twelve marks; the hole in the middle is cut out."""
    def d(cv: Canvas) -> None:
        w, h = cv.w, cv.h
        cx, cy = w / 2, h / 2
        r = min(w, h) / 2
        for y in range(h):
            for x in range(w):
                d2 = math.hypot(x + 0.5 - cx, y + 0.5 - cy)
                if d2 > r or d2 < r - 2.2:
                    cv.set(x, y, TRANSPARENT)
                else:
                    cv.set(x, y, glow(EMBER, 0.9) if lit else (BRASS_L if d2 > r - 1.1 else BRASS))
        for k in range(12):
            a = math.radians(k * 30)
            col = glow(EMBER_CORE, 1.0) if (lit or k % 3 == 0) else BRASS_D
            cv.set(int(cx + math.sin(a) * (r - 1.2)), int(cy - math.cos(a) * (r - 1.2)), col)
    return d


def d_loop(cv: Canvas) -> None:
    for y in range(1, cv.h - 1):
        for x in range(1, cv.w - 1):
            cv.set(x, y, TRANSPARENT)


def d_script(alpha: int) -> Callable[[Canvas], None]:
    """The ring under the ultimate: two circles of ember with a line of script between them (blend material)."""
    def d(cv: Canvas) -> None:
        rng = random.Random(404)
        w, h = cv.w, cv.h
        cx, cy = w / 2, h / 2
        r = min(w, h) / 2 - 1
        for y in range(h):
            for x in range(w):
                cv.set(x, y, TRANSPARENT)
        ember, core = with_alpha(EMBER, alpha), with_alpha(EMBER_CORE, min(255, alpha + 40))
        amber = with_alpha(AMBER, alpha)
        cv.disc(cx, cy, r, with_alpha(hx("5a2a70"), max(12, alpha // 6)))
        cv.ring(cx, cy, r - 2.4, r, ember)
        cv.ring(cx, cy, r - 1.0, r, core)
        cv.ring(cx, cy, r - 10.6, r - 9.6, amber)
        cv.ring(cx, cy, r * 0.30, r * 0.30 + 1.2, ember)
        n = 30                                             # the script: one invented glyph every 12 degrees
        for k in range(n):
            a0 = k * 360.0 / n
            rm = r - 6.2
            strokes = rng.randint(2, 4)
            for _ in range(strokes):
                da, dr = rng.uniform(-3.2, 3.2), rng.uniform(-2.6, 2.6)
                da2, dr2 = da + rng.choice((0, 0, rng.uniform(-3, 3))), dr + rng.choice((rng.uniform(-3.5, 3.5), 0))
                for i in range(9):
                    t = i / 8
                    aa = math.radians(a0 + da + (da2 - da) * t)
                    rr = max(r - 9.0, min(r - 3.4, rm + dr + (dr2 - dr) * t))
                    cv.set(int(cx + math.sin(aa) * rr), int(cy - math.cos(aa) * rr), core if k % 5 == 0 else amber)
        for k in range(12):                                # twelve hour strokes running in to the middle ring
            a = math.radians(k * 30)
            for i in range(int(r * 0.30) + 3, int(r - 11)):
                if k % 3 == 0 or i % 3:
                    cv.set(int(cx + math.sin(a) * i), int(cy - math.cos(a) * i), ember if k % 3 else core)
        fl = r * 0.2                                        # a flame in the centre
        for yy in range(int(cy - fl), int(cy + fl) + 1):
            t = (yy - (cy - fl)) / (2 * fl)
            half = fl * 0.62 * max(0.0, math.sin(math.pi * min(1.0, t * 1.15))) ** 0.8 * (0.35 + 0.65 * t)
            for xx in range(int(cx - half), int(cx + half) + 1):
                cv.set(xx, yy, core if abs(xx - cx) < half * 0.45 and t > 0.4 else amber)
    return d


# --------------------------------------------------------------------------- the guardian

def build() -> Model:
    m = Model("geometry.astral.dusk_lamplighter", seed=57, ppu=2)
    C = cloth()
    CL = cloth(hx("454a74"), hx("6066a0"), hx("272a46"))
    LN = lining()
    B = brass(BRASS, BRASS_L, BRASS_D)
    S = leather()
    TR = cloth(TROUSER, TROUSER_L, TROUSER_D, fold=3)
    FL = flame()

    root = m.bone("root", (0, 0, 0))
    root.locator("feet", (0, 0.5, 0))
    body = m.bone("body", (0, 19, 0), parent="root")
    body.locator("core", (0, 26, 0))

    # ------------------------------------------------------------------ hips, belt, the skirts of the coat
    hips = m.bone("hips", (0, 20, 0), parent="body")
    hips.add((-3.9, 17.6, -2.2), (7.8, 3.6, 4.4), TR)
    hips.add((-4.5, 20.2, -2.9), (9.0, 1.7, 5.8), leather(hx("3b2c24"), hx("5a4436"), hx("1e1510")),
             decals={f: d_buttons((0.12, 0.3, 0.7, 0.88), 9, 1) for f in ("north", "south")})
    hips.add((-1.3, 19.9, -3.4), (2.6, 2.3, 0.6), B, decals={"north": lambda cv: cv.rect(1, 1, cv.w - 2, cv.h - 2, glow(EMBER, 0.9))})
    hips.add((-5.6, 16.4, -1.0), (1.0, 3.6, 1.6), B)                                          # snuffer cone at the right hip
    hips.add((-5.4, 20.0, -0.5), (0.6, 0.6, 0.6), B)
    hips.add((4.6, 17.6, -1.2), (0.8, 2.6, 2.2), leather(hx("3b2c24"), hx("5a4436"), hx("1e1510")))   # pouch
    tf = m.bone("tasset_f", (0, 20.4, -2.9), parent="hips", rotation=(-4, 0, 0))
    tf.add((-4.5, 8.4, -3.3), (3.9, 12.0, 0.6), C, face_mats={"south": LN}, decals={"north": d_hem(inner="right")})
    tf.add((0.6, 8.4, -3.3), (3.9, 12.0, 0.6), C, face_mats={"south": LN}, decals={"north": d_hem(inner="left")})
    tb = m.bone("tasset_b", (0, 20.4, 2.9), parent="hips", rotation=(5, 0, 0))
    tb.add((-3.0, 18.6, 2.8), (6.0, 1.7, 0.7), CL, decals={"south": d_buttons((0.15, 0.85), 9, 1)})   # half-belt
    tr = m.bone("tasset_r", (-4.5, 20.6, 0), parent="hips", rotation=(0, 0, -5))
    tr.add((-5.1, 8.6, -2.9), (0.6, 12.0, 5.8), C, face_mats={"west": LN}, decals={"east": d_hem()})
    tr.add((-5.4, 15.4, -1.6), (0.5, 1.2, 3.2), CL, decals={"east": d_buttons((0.5,), 9, 0)})   # pocket flap
    mirror_bone(m, "tasset_r", "tasset_l", "hips")

    # the two tails of the coat (three segments each), lined in violet
    c1 = m.bone("cape_r1", (-2.4, 20.6, 3.0), parent="hips", rotation=(6, 0, 2))
    c1.add((-4.8, 14.6, 2.8), (4.6, 6.0, 0.6), C, face_mats={"north": LN})
    c2 = m.bone("cape_r2", (-2.4, 14.6, 3.0), parent="cape_r1", rotation=(4, 0, 0))
    c2.add((-4.9, 9.0, 2.8), (4.7, 5.6, 0.6), C, face_mats={"north": LN})
    c3 = m.bone("cape_r3", (-2.4, 9.0, 3.0), parent="cape_r2", rotation=(4, 0, 0))
    c3.add((-5.0, 3.4, 2.8), (4.8, 5.6, 0.6), C, face_mats={"north": LN}, decals={"south": d_hem(inner="right")})
    c3.add((-5.0, 2.2, 2.8), (2.6, 1.2, 0.6), C, face_mats={"north": LN})                       # the swallow-tail point
    mirror_bone(m, "cape_r1", "cape_l1", "hips")
    mirror_bone(m, "cape_r2", "cape_l2", "cape_l1")
    mirror_bone(m, "cape_r3", "cape_l3", "cape_l2")

    # ------------------------------------------------------------------ legs: slim trousers, tall boots
    leg = m.bone("leg_r", (-2.2, 19, 0), parent="hips")
    leg.add((-4.0, 10.0, -1.9), (3.6, 9.2, 3.8), TR)
    shin = m.bone("shin_r", (-2.2, 10, 0), parent="leg_r")
    shin.add((-4.2, 2.4, -2.1), (4.0, 7.4, 4.2), S, decals={"north": d_boot, "east": d_side_seam})
    shin.add((-4.4, 8.8, -2.3), (4.4, 1.3, 4.6), leather(SOOT_L, hx("55556a"), SOOT))             # boot cuff
    shin.add((-4.5, 5.6, -0.6), (0.4, 1.2, 1.2), B)                                             # buckle
    foot = m.bone("foot_r", (-2.2, 2.4, 0), parent="shin_r")
    foot.add((-4.1, 0.0, -3.9), (3.8, 2.4, 6.1), S)
    foot.add((-4.0, 0.0, -4.5), (3.6, 1.3, 0.9), B)
    foot.locator("sole_r", (-2.2, 0.2, -2.6))
    mirror_bone(m, "leg_r", "leg_l", "hips")
    mirror_bone(m, "shin_r", "shin_l", "leg_l")
    mirror_bone(m, "foot_r", "foot_l", "shin_l")

    # ------------------------------------------------------------------ torso and chest: the greatcoat
    torso = m.bone("torso", (0, 22, 0), parent="body")
    torso.add((-4.0, 21.8, -2.6), (8.0, 6.4, 5.2), C, decals={"north": d_waist, "south": d_back_seam})

    chest = m.bone("chest", (0, 27, 0), parent="torso")
    chest.add((-5.2, 28.0, -3.0), (10.4, 6.0, 6.0), C, decals={"north": d_breast, "south": d_back_seam})
    chest.add((-6.2, 32.4, -2.6), (12.4, 1.8, 5.2), CL)                                         # shoulders
    chest.add((-2.9, 30.0, -3.4), (2.2, 4.0, 0.5), CL, face_mats={"north": LN},
              pivot=(-1.8, 34.0, -3.2), rotation=(0, 0, -14))                                   # lapels, lining side out
    chest.add((0.7, 30.0, -3.4), (2.2, 4.0, 0.5), CL, face_mats={"north": LN},
              pivot=(1.8, 34.0, -3.2), rotation=(0, 0, 14))
    chest.add((-1.2, 33.6, -1.2), (2.4, 2.4, 2.4), B)                                           # the lamp-post of a neck
    chest.add((-4.0, 33.6, 2.2), (8.0, 4.8, 0.8), C, face_mats={"north": LN})                   # high collar: back
    chest.add((-4.0, 33.6, -1.4), (0.8, 4.2, 3.6), C, face_mats={"west": LN})                   # sides
    chest.add((3.2, 33.6, -1.4), (0.8, 4.2, 3.6), C, face_mats={"east": LN})
    chest.add((-4.0, 33.6, -2.6), (2.0, 2.8, 1.2), C, face_mats={"west": LN, "south": LN})      # front points
    chest.add((2.0, 33.6, -2.6), (2.0, 2.8, 1.2), C, face_mats={"east": LN, "south": LN})
    chest.add((-0.9, 32.0, -3.7), (1.8, 1.8, 0.7), B,
              decals={"north": lambda cv: cv.rect(1, 1, cv.w - 2, cv.h - 2, glow(EMBER_CORE))})  # throat brooch
    strap = leather(hx("3b2c24"), hx("5a4436"), hx("1e1510"))
    piv_f, piv_b = (0, 30.6, -3.3), (0, 30.6, 3.3)
    chest.add((-6.6, 30.0, -3.5), (13.2, 1.2, 0.5), strap, pivot=piv_f, rotation=(0, 0, 26))    # bandolier
    chest.add((-6.6, 30.0, 3.0), (13.2, 1.2, 0.5), strap, pivot=piv_b, rotation=(0, 0, -26))
    for x in (-4.6, -2.3, 1.4, 3.7):                                                            # lantern-vials
        chest.add((x, 29.7, -4.2), (0.9, 1.7, 0.8), vial(), pivot=piv_f, rotation=(0, 0, 26))
    chest.locator("chest_core", (0, 31.0, -4.6))
    chest.locator("back", (0, 31, 4.4))

    # ------------------------------------------------------------------ head: a street-lantern
    head = m.bone("head", (0, 35.6, 0), parent="chest")
    head.add((-1.9, 35.6, -1.9), (3.8, 0.8, 3.8), B)
    head.add((-3.0, 36.4, -3.0), (6.0, 0.8, 6.0), B)
    for sx in (-1, 1):
        for sz in (-1, 1):
            head.add((sx * 2.55 - 0.35, 37.2, sz * 2.55 - 0.35), (0.7, 6.4, 0.7), B)
    head.add((-2.2, 37.2, -2.75), (4.4, 6.4, 0.2), pane(), faces=("north", "south"))
    head.add((-2.2, 37.2, 2.55), (4.4, 6.4, 0.2), pane(), faces=("north", "south"))
    head.add((-2.75, 37.2, -2.2), (0.2, 6.4, 4.4), pane(), faces=("east", "west"))
    head.add((2.55, 37.2, -2.2), (0.2, 6.4, 4.4), pane(), faces=("east", "west"))
    head.add((-1.0, 37.2, -1.0), (2.0, 0.5, 2.0), B)                                            # burner
    head.add((-3.5, 43.6, -3.5), (7.0, 0.9, 7.0), B)                                            # roof
    head.add((-2.6, 44.5, -2.6), (5.2, 0.9, 5.2), B)
    head.add((-1.7, 45.4, -1.7), (3.4, 0.8, 3.4), B)
    head.add((-0.9, 46.2, -0.9), (1.8, 1.3, 1.8), leather(),
             decals={f: (lambda cv: cv.hline(1, cv.w - 2, 1, glow(EMBER, 0.8))) for f in ("north", "south", "east", "west")})
    head.add((-1.3, 47.5, -1.3), (2.6, 0.5, 2.6), B)                                            # chimney cap
    head.add((-0.2, 48.0, -1.0), (0.4, 1.8, 2.0), B, decals={"east": d_loop, "west": d_loop})   # carrying loop
    head.locator("head", (0, 40.2, -3.2))
    fl = m.bone("flame", (0, 37.6, 0), parent="head")
    fl.add((-1.4, 37.7, -1.4), (2.8, 3.6, 2.8), FL, decals={"north": d_slits})
    fl.add((-0.9, 41.3, -0.9), (1.8, 1.2, 1.8), glowp(AMBER, AMBER_CORE))
    fl.add((-0.45, 42.5, -0.45), (0.9, 0.8, 0.9), glowp(AMBER_CORE, hx("ffffff")))

    # ------------------------------------------------------------------ arms: slim sleeves, ember cuffs, gloves
    arm = m.bone("arm_r", (-7.4, 33.0, 0), parent="chest")
    arm.add((-9.2, 25.8, -1.8), (3.4, 7.8, 3.6), C)
    fore = m.bone("forearm_r", (-7.5, 26.0, 0), parent="arm_r")
    fore.add((-9.1, 21.0, -1.7), (3.2, 5.2, 3.4), C)
    fore.add((-9.4, 19.4, -2.0), (3.8, 2.0, 4.0), CL, decals={f: d_cuff for f in ("north", "south", "east", "west")})
    hand = m.bone("hand_r", (-7.5, 19.4, 0), parent="forearm_r")
    hand.add((-9.0, 17.0, -0.8), (3.0, 2.4, 1.6), S)
    hand.add((-9.0, 13.6, -0.6), (2.1, 3.4, 1.2), S, decals={"north": d_fingers, "south": d_fingers})   # long fingers
    hand.locator("fist_r", (-7.5, 13.8, 0))
    tips = {f: d_tip for f in ("north", "south", "east", "west", "down")}
    finger = m.bone("fingers_r", (-6.45, 17.0, 0), parent="hand_r")                              # the forefinger
    finger.add((-6.9, 13.4, -0.6), (0.9, 3.6, 1.2), S, decals=tips)
    thumb = m.bone("thumb_r", (-5.6, 17.6, 0.3), parent="hand_r")
    thumb.add((-6.0, 14.5, -0.2), (0.9, 3.2, 1.1), S, decals=tips)
    mirror_bone(m, "arm_r", "arm_l", "chest")
    mirror_bone(m, "forearm_r", "forearm_l", "arm_l")
    mirror_bone(m, "hand_r", "hand_l", "forearm_l")
    mirror_bone(m, "fingers_r", "fingers_l", "hand_l")
    mirror_bone(m, "thumb_r", "thumb_l", "hand_l")

    pa = m.bone("pauldron_r", (-6.8, 34.0, 0), parent="chest", rotation=(0, 0, -10))
    pa.add((-9.9, 32.2, -2.4), (4.6, 2.2, 4.8), CL)                                             # shoulder cape
    pa.add((-10.1, 34.4, -2.2), (4.2, 0.6, 4.4), B, decals={"up": d_epaulette})                 # epaulette
    pa.add((-10.5, 33.6, -1.8), (0.5, 1.0, 3.6), B)                                             # fringe
    mirror_bone(m, "pauldron_r", "pauldron_l", "chest")

    # ------------------------------------------------------------------ the candle-clock
    cx, cy, cz = CANDLE_C
    halo = m.bone("halo", CANDLE_C, parent="chest")
    halo.locator("halo", CANDLE_C)
    halo.add((cx - 1.0, cy - 9.2, cz - 1.0), (2.0, 1.4, 2.0), B)                                # holder: foot
    halo.add((cx - 3.0, cy - 7.8, cz - 3.0), (6.0, 0.8, 6.0), B)                                # dish
    halo.add((cx - 1.8, cy - 7.0, cz - 1.8), (3.6, 0.9, 3.6), B)                                # socket
    halo.add((cx - 4.6, cy - 8.2, cz - 0.3), (1.6, 1.6, 0.6), B, decals={"north": d_loop, "south": d_loop})   # finger loop
    halo.add((cx - 1.3, cy - 6.1, cz - 1.3), (2.6, 12.4, 2.6), wax())                           # the candle
    halo.add((cx - 1.5, cy + 5.7, cz - 1.5), (3.0, 0.6, 3.0), porcelain_rim())                  # the melted lip
    halo.add((cx - 1.5, cy + 3.3, cz + 0.9), (0.7, 2.4, 0.7), porcelain_rim())                  # a run of wax
    halo.add((cx - 0.2, cy + 6.3, cz - 0.2), (0.4, 0.7, 0.4), leather())                        # wick
    cf = m.bone("candle_flame", (cx, cy + 6.8, cz), parent="halo")
    cf.add((cx - 0.7, cy + 6.8, cz - 0.7), (1.4, 2.0, 1.4), FL)
    cf.add((cx - 0.35, cy + 8.8, cz - 0.35), (0.7, 0.9, 0.7), glowp(AMBER_CORE, hx("ffffff")))
    ring = m.bone("halo_ring", CANDLE_C, parent="halo")
    for i, (dy, half) in enumerate(((-3.6, 3.0), (0.0, 2.7), (3.4, 2.4))):
        lit = i == 2
        ring.add((cx - half, cy + dy, cz - half), (2 * half, 0.5, 2 * half), glowp(EMBER, EMBER_CORE, 0.9) if lit else B,
                 decals={"up": d_hour_ring(lit), "down": d_hour_ring(lit)})

    # ------------------------------------------------------------------ FX: after-image arms, ring of ember script
    for side, sx in (("r", -1), ("l", 1)):
        for i in range(1, 4):
            g = m.bone(f"ghost_{side}{i}", (sx * 7.4, 33.0, 0), parent="chest", material="ghost")
            x0 = -9.2 if sx < 0 else 5.8
            g.add((x0, 19.2, -1.8), (3.4, 14.0, 3.6), ghost(EMBER, AMBER_CORE))
            g.add((x0 + 0.2, 14.0, -1.0), (3.0, 5.2, 2.0), ghost(AMBER, hx("ffffff")))
    fx = m.bone("fx_ring", (0, 0.6, 0), parent="root", material="ghost")
    fx.add((-SEAL_R, 0.5, -SEAL_R), (2 * SEAL_R, 0.2, 2 * SEAL_R), clear(), ppu=2, faces=("up", "down"),
           decals={"up": d_script(225), "down": d_script(225)})
    return m


def porcelain_rim() -> Painter:
    def p(f: FaceCtx) -> RGBA:
        return glow(mix(WAX_L, AMBER, 0.25), 0.45) if f.face == "up" else shade(WAX_L, -0.06 * f.v)
    return p


GHOST_BONES = [f"ghost_{s}{i}" for s in "rl" for i in (1, 2, 3)]
FX_BONES = ["fx_ring"] + GHOST_BONES


# --------------------------------------------------------------------------- props

def build_moth() -> Model:
    """Cinder moth: a clockwork moth about half a block across - brass body, ember abdomen, wings of amber glass."""
    m = Model("geometry.astral.cinder_moth", seed=13, ppu=4)
    m.bone("root", (0, 0, 0))
    body = m.bone("body", (0, 3.0, 0), parent="root")
    B = brass(BRASS, BRASS_L, BRASS_D)
    body.add((-0.7, 2.4, -1.4), (1.4, 1.3, 2.0), B)                                             # thorax
    body.add((-0.5, 2.5, -2.2), (1.0, 1.0, 0.8), leather())                                     # head
    body.add((-0.6, 3.3, -2.5), (0.2, 0.9, 0.2), B, pivot=(-0.5, 3.3, -2.4), rotation=(-35, 0, -20))   # antennae
    body.add((0.4, 3.3, -2.5), (0.2, 0.9, 0.2), B, pivot=(0.5, 3.3, -2.4), rotation=(-35, 0, 20))
    body.add((-0.6, 2.3, 0.6), (1.2, 1.2, 1.6), glowp(EMBER, EMBER_CORE))                       # ember abdomen
    body.add((-0.4, 2.45, 2.2), (0.8, 0.9, 1.0), glowp(EMBER_D, EMBER, 0.9))
    body.add((-0.1, 3.7, -0.7), (0.2, 0.9, 0.8), B, decals={"east": d_loop, "west": d_loop})    # the winding key

    def glass(f: FaceCtx) -> RGBA:
        """Amber glass (blend material: alpha = opacity): a brass rim, one rib along the wing, a few cross veins."""
        if f.face in ("up", "down"):
            if f.edge:
                return with_alpha(BRASS, 235)
            mid = f.h // 2
            if f.y == mid or (f.x - abs(f.y - mid)) % 5 == 1:          # the rib, and veins raking back from it
                return with_alpha(AMBER_CORE, 240)
            return with_alpha(mix(AMBER, EMBER, abs(2 * f.u - 1) * 0.6), 140)
        return with_alpha(BRASS_L, 235)

    wr = m.bone("wing_r", (-0.7, 3.4, -0.4), parent="body", material="ghost")
    wr.add((-4.0, 3.3, -2.0), (3.3, 0.2, 2.4), glass, pivot=(-0.7, 3.4, -0.8), rotation=(0, -14, 0))    # fore wing
    wr.add((-3.2, 3.2, 0.2), (2.5, 0.2, 2.0), glass, pivot=(-0.7, 3.3, 0.6), rotation=(0, 16, 0))       # hind wing
    mirror_bone(m, "wing_r", "wing_l", "body")
    return m


def build_bubble() -> Model:
    """Haze bubble: about 0.6 block across and very nearly not there (alpha-blend material)."""
    m = Model("geometry.astral.haze_bubble", seed=3, ppu=2)
    m.bone("root", (0, 0, 0))
    w = m.bone("wobble", (0, 4.8, 0), parent="root", material="ghost")
    H, H2 = haze(), haze(rim=26, body=8, glint=40)
    w.add((-4.8, 2.2, -2.6), (9.6, 5.2, 5.2), H)             # three bars along the axes ...
    w.add((-2.6, 0.0, -2.6), (5.2, 9.6, 5.2), H)
    w.add((-2.6, 2.2, -4.8), (5.2, 5.2, 9.6), H)
    w.add((-4.1, 0.7, -1.8), (8.2, 8.2, 3.6), H2)            # ... and three slabs that round off the corners between them
    w.add((-4.1, 3.0, -4.1), (8.2, 3.6, 8.2), H2)
    w.add((-1.8, 0.7, -4.1), (3.6, 8.2, 8.2), H2)
    return m


if __name__ == "__main__":
    import sys
    from modelkit import contact_sheet, render
    out = sys.argv[1] if len(sys.argv) > 1 else "lamplighter_preview.png"
    mdl = build()
    mdl.paint()
    print(mdl.stats())
    hide = lambda n: n in FX_BONES  # noqa: E731
    views = [(0, 8), (35, 14), (90, 8), (180, 8), (215, 14), (-35, 14)]
    ims = [render(mdl, yaw=y, pitch=p, size=420, hidden=hide) for y, p in views]
    contact_sheet(ims, 3, ["front", "3/4 left", "left side", "back", "3/4 back", "3/4 right"]).save(out)
    mdl.texture.save(out.replace(".png", "_atlas.png"))
    mo, bu = build_moth(), build_bubble()
    mo.paint()
    bu.paint()
    print(mo.stats(), bu.stats())
    props = [render(mo, yaw=35, pitch=50, size=420), render(mo, yaw=120, pitch=10, size=420),
             render(bu, yaw=30, pitch=20, size=420, bg=(128, 128, 128)), render(bu, yaw=30, pitch=20, size=420)]
    contact_sheet(props, 4, ["moth", "moth", "bubble (grey)", "bubble (dark)"]).save(out.replace(".png", "_props.png"))
