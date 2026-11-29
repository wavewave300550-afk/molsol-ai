"""
Guardian No.002 - NOON SOVEREIGN: model + texture, and the two props its abilities use.

An original design: a sun-king of gilded bronze. Bronze "muscle" body, polished gold mask with
amber eye slits under a radiate crown, a striped headcloth, broad collar, sun-disc pauldrons,
a verdigris kilt and sashes, and a rayed sun halo with a single gnomon behind the shoulders.

The skeleton uses the same bone names as the Midnight Sentinel so the shared animations
(summon, barrage, time-stop cast ...) apply to both; see sovereign_anims.py.
"""
from __future__ import annotations

import math
from typing import Callable

from modelkit import Canvas, FaceCtx, Model, Painter, RGBA, TRANSPARENT, glow, hx, mix, shade, with_alpha
from sentinel_model import (_flip_decal, brass, clear, d_chevrons, d_gem, d_rim, d_seq, d_studs, d_tatter,
                            ghost, glowp, mirror_bone, plate, suit)

# --------------------------------------------------------------------------- palette
GOLD, GOLD_L, GOLD_D = hx("e2b93b"), hx("fff0a6"), hx("8c6414")
BRONZE, BRONZE_L, BRONZE_D = hx("9a6a34"), hx("c9995a"), hx("5a3b1c")
VERD, VERD_L, VERD_D = hx("2f8f78"), hx("5fc7a6"), hx("17503f")
IVORY = hx("efe6c8")
AMBER, AMBER_CORE, AMBER_D = hx("ffb52e"), hx("fff6c9"), hx("c96a12")
STONE, STONE_L, STONE_D = hx("b9a57c"), hx("d9c9a2"), hx("7d6c4c")

HALO_C = (0.0, 31.0, 9.5)
HALO_R = 9.0


# --------------------------------------------------------------------------- painters / decals

def cloth(base: RGBA = VERD, dark: RGBA = VERD_D, light: RGBA = VERD_L, stripe: int = 0) -> Painter:
    """Woven verdigris cloth with vertical folds; `stripe` > 0 adds gold bands every n texels."""
    def p(f: FaceCtx) -> RGBA:
        col = mix(light, base, min(1.0, 0.25 + f.v * 0.9))
        col = mix(col, dark, max(0.0, f.v - 0.6) * 0.9)
        if f.x % 4 == 1:
            col = shade(col, -0.2)
        elif f.x % 4 == 2:
            col = shade(col, 0.08)
        if stripe and f.side and f.y % stripe == stripe - 1:
            col = mix(GOLD, GOLD_D, 0.25 if f.x % 2 else 0.0)
        return shade(col, (f.rng.random() - 0.5) * 0.05)
    return p


def stone() -> Painter:
    def p(f: FaceCtx) -> RGBA:
        col = shade(STONE, 0.08 - 0.2 * f.v + (f.rng.random() - 0.5) * 0.1)
        if f.rng.random() < 0.05:
            col = STONE_D
        if f.face == "up":
            col = shade(col, 0.12)
        if min(f.w, f.h) > 4 and (f.x == 0 or f.y == 0):
            col = shade(col, 0.18)
        if min(f.w, f.h) > 4 and (f.x == f.w - 1 or f.y == f.h - 1):
            col = shade(col, -0.25)
        return col
    return p


def d_mask(cv: Canvas) -> None:
    """The Sovereign's face: a serene gold mask with two slanted amber eye slits."""
    w, h = cv.w, cv.h
    cx = w // 2
    ey = int(h * 0.42)
    for s in (-1, 1):
        for i in range(4):
            x = cx + s * (2 + i) - (1 if s < 0 else 0)
            y = ey - (1 if i >= 2 else 0)
            cv.set(x, y, glow(AMBER))
            cv.set(x, y + 1, glow(AMBER_CORE if i in (1, 2) else AMBER_D))
        cv.hline(cx + s * 2 - (1 if s < 0 else 0), cx + s * 5 - (1 if s < 0 else 0), ey - 2, GOLD_D)   # brow
    cv.vline(cx - 1, ey - 1, int(h * 0.68), GOLD_L)                                                    # nose ridge
    cv.vline(cx, ey - 1, int(h * 0.68), GOLD_D)
    cv.hline(cx - 2, cx + 1, int(h * 0.80), GOLD_D)                                                    # mouth line
    cv.set(cx - 1, int(h * 0.92), VERD)                                                                # chin jewel
    cv.set(cx, int(h * 0.92), VERD_L)


def d_stripes(cv: Canvas) -> None:
    for y in range(cv.h):
        if y % 4 >= 2:
            for x in range(cv.w):
                cv.set(x, y, mix(GOLD, GOLD_D, 0.2 if x % 3 == 0 else 0.0))


def d_sun(cx_f: float = 0.5, cy_f: float = 0.5, r_f: float = 0.34, rays: int = 12) -> Callable[[Canvas], None]:
    """A sun disc with short rays (emissive)."""
    def d(cv: Canvas) -> None:
        cx, cy = cv.w * cx_f, cv.h * cy_f
        r = min(cv.w, cv.h) * r_f
        for k in range(rays):
            a = math.radians(k * 360.0 / rays)
            ln = r * (1.75 if k % 2 == 0 else 1.4)
            cv.line(cx - 0.5 + math.sin(a) * r, cy - 0.5 - math.cos(a) * r,
                    cx - 0.5 + math.sin(a) * ln, cy - 0.5 - math.cos(a) * ln, GOLD_L)
        cv.disc(cx, cy, r, glow(AMBER, 0.95))
        cv.disc(cx, cy, r * 0.55, glow(AMBER_CORE))
    return d


def d_muscle(cv: Canvas) -> None:
    """Chest: pectoral line and sternum on bronze."""
    w, h = cv.w, cv.h
    cv.vline(w // 2 - 1, 1, h - 2, BRONZE_D)
    cv.vline(w // 2, 1, h - 2, shade(BRONZE_L, 0.1))
    for x in range(2, w - 2):
        dx = abs(x - (w - 1) / 2) / (w / 2)
        y = int(h * 0.62 - (dx ** 2) * h * 0.18)
        cv.set(x, y, BRONZE_D)
        cv.set(x, y + 1, shade(BRONZE_L, 0.1))


def d_abs(cv: Canvas) -> None:
    w, h = cv.w, cv.h
    cx = w // 2
    cv.vline(cx - 1, 1, h - 2, BRONZE_D)
    cv.vline(cx, 1, h - 2, BRONZE_D)
    for i in range(1, 3):
        y = int(h * i / 3)
        cv.hline(cx - 6, cx + 5, y, BRONZE_D)
        cv.hline(cx - 6, cx + 5, y + 1, shade(BRONZE_L, 0.12))


def d_glyphs(seed: int) -> Callable[[Canvas], None]:
    """Columns of glowing glyphs for the obelisk faces."""
    def d(cv: Canvas) -> None:
        import random
        rng = random.Random(seed)
        w, h = cv.w, cv.h
        cx = w // 2
        cv.vline(1, 2, h - 3, STONE_D)
        cv.vline(w - 2, 2, h - 3, STONE_D)
        y = 4
        while y < h - 8:
            kind = rng.randrange(5)
            col = glow(AMBER, 0.9)
            if kind == 0:
                cv.ring(cx, y + 3, 1.6, 2.8, col)
            elif kind == 1:
                cv.rect(cx - 3, y + 1, 6, 1, col)
                cv.rect(cx - 1, y + 1, 2, 5, col)
            elif kind == 2:
                for i in range(4):
                    cv.set(cx - 3 + i, y + 5 - i, col)
                    cv.set(cx + 2 - i, y + 5 - i, col)
            elif kind == 3:
                cv.rect(cx - 3, y + 1, 2, 5, col)
                cv.rect(cx + 1, y + 1, 2, 5, col)
            else:
                cv.disc(cx, y + 3, 2.2, col)
            y += 9
    return d


def d_sundial_plane(alpha: int) -> Callable[[Canvas], None]:
    """Large translucent sundial used by the time-stop cast (blend material)."""
    def d(cv: Canvas) -> None:
        w, h = cv.w, cv.h
        cx, cy = w / 2, h / 2
        r = min(w, h) / 2 - 1
        for y in range(h):
            for x in range(w):
                cv.set(x, y, TRANSPARENT)
        cv.disc(cx, cy, r, with_alpha(hx("8a6a10"), max(14, alpha // 5)))
        cv.ring(cx, cy, r - 3.0, r, with_alpha(GOLD, alpha))
        cv.ring(cx, cy, r - 1.2, r, with_alpha(AMBER_CORE, min(255, alpha + 60)))
        cv.ring(cx, cy, r * 0.30, r * 0.30 + 1.4, with_alpha(AMBER, alpha))
        for k in range(24):
            a = math.radians(k * 15)
            major = k % 2 == 0
            r0 = r * (0.36 if major else 0.62)
            col = with_alpha(AMBER_CORE if major else GOLD_L, min(255, alpha + (60 if major else 0)))
            steps = int((r - 4 - r0) * 1.2)
            for i in range(steps):
                rr = r0 + (r - 4 - r0) * i / max(1, steps - 1)
                cv.set(int(cx + math.sin(a) * rr), int(cy - math.cos(a) * rr), col)
        cv.disc(cx, cy, 3.0, with_alpha(AMBER_CORE, min(255, alpha + 80)))
    return d


# --------------------------------------------------------------------------- the guardian

def build() -> Model:
    m = Model("geometry.astral.noon_sovereign", seed=23, ppu=2)
    G = brass(GOLD, GOLD_L, GOLD_D)
    SKIN = suit(BRONZE, BRONZE_L, BRONZE_D)
    C = cloth()
    GL = glowp(AMBER, AMBER_CORE)

    root = m.bone("root", (0, 0, 0))
    root.locator("feet", (0, 0.5, 0))
    body = m.bone("body", (0, 19, 0), parent="root")
    body.locator("core", (0, 26, 0))

    # ------------------------------------------------------------------ hips + kilt
    hips = m.bone("hips", (0, 20, 0), parent="body")
    hips.add((-4.5, 18.4, -2.8), (9.0, 3.4, 5.6), SKIN)
    hips.add((-5.0, 21.0, -3.1), (10.0, 1.8, 6.2), G, decals={f: d_studs(5, GOLD_L) for f in ("north", "south")})
    hips.add((-1.8, 20.0, -3.9), (3.6, 3.6, 0.9), G, decals={"north": d_sun(0.5, 0.5, 0.3, 8)})
    tf = m.bone("tasset_f", (0, 20.6, -3.2), parent="hips", rotation=(-5, 0, 0))
    tf.add((-2.6, 8.0, -3.6), (5.2, 12.6, 0.6), cloth(IVORY, hx("b9ae8c"), hx("fffaf0")),
           decals={"north": d_seq(d_rim(GOLD, GOLD_L, top=False, left=True, right=True), d_sun(0.5, 0.3, 0.2, 8))})
    tf.add((-1.2, 6.4, -3.7), (2.4, 1.8, 0.8), G)
    tb = m.bone("tasset_b", (0, 20.6, 3.2), parent="hips", rotation=(7, 0, 0))
    tb.add((-4.4, 9.0, 2.9), (8.8, 11.6, 0.6), C, decals={"south": d_rim(GOLD, GOLD_L, top=False)})
    tr = m.bone("tasset_r", (-4.9, 21.0, 0), parent="hips", rotation=(0, 0, -7))
    tr.add((-5.9, 10.5, -2.9), (1.0, 10.4, 5.8), C, decals={"east": d_rim(GOLD, GOLD_L, top=False)})
    mirror_bone(m, "tasset_r", "tasset_l", "hips")

    # ------------------------------------------------------------------ legs
    leg = m.bone("leg_r", (-2.8, 19, 0), parent="hips")
    leg.add((-5.3, 10.0, -2.6), (5.0, 9.2, 5.2), SKIN)
    shin = m.bone("shin_r", (-2.8, 10, 0), parent="leg_r")
    shin.add((-5.0, 8.6, -3.3), (4.4, 2.6, 1.4), G, decals={"north": d_gem(AMBER)})
    shin.add((-5.2, 2.6, -2.5), (4.8, 7.6, 5.0), G,
             decals={"north": d_chevrons(GOLD_D, 4), "east": d_rim(VERD, VERD_L), "west": d_rim(VERD, VERD_L)})
    foot = m.bone("foot_r", (-2.8, 2.6, 0), parent="shin_r")
    foot.add((-5.1, 0.0, -4.6), (4.6, 2.6, 7.2), G)
    foot.add((-4.6, 2.2, -3.2), (3.6, 0.8, 2.4), plate(VERD, grad=0.2))
    foot.locator("sole_r", (-2.8, 0.2, -3.0))
    mirror_bone(m, "leg_r", "leg_l", "hips")
    mirror_bone(m, "shin_r", "shin_l", "leg_l")
    mirror_bone(m, "foot_r", "foot_l", "shin_l")

    # ------------------------------------------------------------------ torso
    torso = m.bone("torso", (0, 22, 0), parent="body")
    torso.add((-4.4, 22.4, -2.7), (8.8, 6.0, 5.4), SKIN, decals={"north": d_abs})
    torso.add((-4.7, 22.2, -2.9), (9.4, 1.4, 5.8), cloth(VERD, VERD_D, VERD_L, stripe=3))    # sash

    chest = m.bone("chest", (0, 27, 0), parent="torso")
    chest.add((-6.4, 28.0, -3.4), (12.8, 6.6, 6.8), SKIN, decals={"north": d_muscle})
    chest.add((-7.0, 32.6, -3.8), (14.0, 2.0, 7.6), G, decals={f: d_stripes for f in ("north", "south", "east", "west")})  # broad collar
    chest.add((-5.0, 31.4, -4.1), (10.0, 1.4, 1.0), cloth(VERD, VERD_D, VERD_L, stripe=2))
    chest.add((-2.0, 28.4, -4.3), (4.0, 3.4, 1.0), G, decals={"north": d_sun(0.5, 0.5, 0.33, 8)})   # sun boss
    chest.add((-0.4, 29.2, -5.6), (0.8, 2.2, 1.4), GL)                                               # gnomon
    chest.add((-1.8, 34.4, -1.8), (3.6, 2.0, 3.6), SKIN)                                             # neck
    chest.add((-5.4, 28.6, 3.2), (10.8, 5.6, 0.9), G, decals={"south": d_sun(0.5, 0.5, 0.26, 12)})   # back plate
    chest.locator("chest_core", (0, 30.2, -5.4))
    chest.locator("back", (0, 31, 5))

    # ------------------------------------------------------------------ head: mask, headcloth, radiate crown
    head = m.bone("head", (0, 35.5, 0), parent="chest")
    head.add((-3.4, 36.0, -3.5), (6.8, 7.2, 7.0), G, decals={"north": d_mask})
    head.add((-4.6, 35.4, -2.4), (1.4, 7.4, 6.4), cloth(VERD, VERD_D, VERD_L, stripe=4), decals={"east": d_stripes})   # lappets
    head.add((3.2, 35.4, -2.4), (1.4, 7.4, 6.4), cloth(VERD, VERD_D, VERD_L, stripe=4), decals={"west": d_stripes})
    head.add((-4.0, 36.0, 3.2), (8.0, 7.6, 1.2), cloth(VERD, VERD_D, VERD_L, stripe=4), decals={"south": d_stripes})
    head.add((-4.2, 42.8, -3.9), (8.4, 1.3, 8.0), G, decals={f: d_studs(6, AMBER_CORE) for f in ("north", "south")})   # diadem
    head.add((-0.6, 43.0, -4.6), (1.2, 2.6, 1.2), GL)                                                # brow flame
    for k in range(7):                                                                                # radiate crown
        ang = -66 + k * 22
        ln = 5.6 if k % 2 == 0 else 4.0
        head.add((-0.55, 43.8, 0.4), (1.1, ln, 1.0), G if k % 2 else glowp(GOLD_L, AMBER_CORE, 0.7),
                 pivot=(0, 41.5, 0.9), rotation=(0, 0, ang))
    head.locator("head", (0, 39.5, -3.8))

    # ------------------------------------------------------------------ arms
    arm = m.bone("arm_r", (-8.6, 33.0, 0), parent="chest")
    arm.add((-11.0, 30.4, -2.4), (4.6, 4.0, 4.8), SKIN)
    arm.add((-10.8, 25.8, -2.1), (4.2, 5.0, 4.2), SKIN)
    arm.add((-11.1, 28.6, -2.4), (4.8, 1.0, 4.8), G)
    arm.add((-11.1, 27.2, -2.4), (4.8, 0.7, 4.8), plate(VERD, grad=0.1, bevel=False))
    fore = m.bone("forearm_r", (-8.8, 26.0, 0), parent="arm_r")
    fore.add((-11.3, 19.6, -2.6), (5.0, 6.6, 5.2), G, decals={"east": d_sun(0.5, 0.42, 0.22, 8), "north": d_rim(VERD, VERD_L)})
    fore.add((-11.6, 24.9, -2.9), (5.6, 1.1, 5.8), G)
    hand = m.bone("hand_r", (-8.8, 19.4, 0), parent="forearm_r")
    hand.add((-11.1, 15.4, -2.4), (4.6, 4.0, 4.8), SKIN)
    hand.add((-11.3, 14.8, -2.6), (5.0, 1.0, 5.2), G, decals={"down": d_studs(4, AMBER_CORE, 1)})
    hand.add((-8.3, 15.8, -1.1), (0.9, 2.0, 2.2), SKIN)
    hand.locator("fist_r", (-8.8, 14.5, 0))
    mirror_bone(m, "arm_r", "arm_l", "chest")
    mirror_bone(m, "forearm_r", "forearm_l", "arm_l")
    mirror_bone(m, "hand_r", "hand_l", "forearm_l")

    # sun-disc pauldrons: a tilted gold disc with a ray pointing out
    pa = m.bone("pauldron_r", (-8.0, 34.2, 0), parent="chest", rotation=(0, 0, -16))
    pa.add((-12.8, 34.0, -3.2), (5.6, 1.4, 6.4), G, decals={"up": d_sun(0.5, 0.5, 0.3, 8)})
    pa.add((-12.2, 32.8, -2.6), (4.4, 1.3, 5.2), plate(VERD, grad=0.15))
    pa.add((-14.6, 34.3, -0.5), (2.0, 0.8, 1.0), GL)
    pa.add((-12.9, 34.3, -4.4), (1.0, 0.8, 1.4), G)
    pa.add((-12.9, 34.3, 3.0), (1.0, 0.8, 1.4), G)
    mirror_bone(m, "pauldron_r", "pauldron_l", "chest")

    # ------------------------------------------------------------------ back sashes (three segments each)
    sash = cloth(VERD, VERD_D, VERD_L)
    c1 = m.bone("cape_r1", (-3.4, 33.8, 4.2), parent="chest", rotation=(9, 0, 4))
    c1.add((-5.4, 25.8, 4.0), (3.6, 8.2, 0.5), sash)
    c2 = m.bone("cape_r2", (-3.4, 25.8, 4.2), parent="cape_r1", rotation=(6, 0, 0))
    c2.add((-5.5, 17.8, 4.0), (3.8, 8.0, 0.5), sash)
    c3 = m.bone("cape_r3", (-3.4, 17.8, 4.2), parent="cape_r2", rotation=(5, 0, 0))
    c3.add((-5.6, 10.6, 4.0), (4.0, 7.2, 0.5), sash, decals={"south": d_seq(d_rim(GOLD, GOLD_L, top=False), d_tatter),
                                                            "north": d_tatter})
    c3.add((-4.6, 9.6, 3.9), (2.0, 1.4, 0.7), G)
    mirror_bone(m, "cape_r1", "cape_l1", "chest")
    mirror_bone(m, "cape_r2", "cape_l2", "cape_l1")
    mirror_bone(m, "cape_r3", "cape_l3", "cape_l2")

    # ------------------------------------------------------------------ sun halo
    hc = HALO_C
    halo = m.bone("halo", hc, parent="chest")
    halo.add((-2.2, hc[1] - 2.2, hc[2] - 0.6), (4.4, 4.4, 1.2), GL)
    halo.locator("halo", hc)
    ring = m.bone("halo_ring", hc, parent="halo")
    seg = 2 * math.pi * HALO_R / 12
    for k in range(12):
        ang = k * 30.0
        ln = 5.2 if k % 2 == 0 else 3.2
        ring.add((-0.7 if k % 2 == 0 else -0.5, hc[1] + HALO_R - 0.3, hc[2] - 0.45), (1.4 if k % 2 == 0 else 1.0, ln, 0.9),
                 glowp(GOLD_L, AMBER_CORE, 0.85) if k % 2 == 0 else G, pivot=hc, rotation=(0, 0, ang))
        ring.add((-seg / 2 - 0.1, hc[1] + HALO_R * math.cos(math.radians(15)) - 0.6, hc[2] - 0.5),
                 (seg + 0.2, 1.2, 1.0), G, pivot=hc, rotation=(0, 0, ang + 15))
    hh = m.bone("hand_hour", hc, parent="halo")
    hh.add((-0.5, hc[1] + 2.0, hc[2] + 0.3), (1.0, 2.6, 0.5), GL)
    hm = m.bone("hand_minute", hc, parent="halo")                    # the gnomon's shadow-hand
    hm.add((-0.6, hc[1] + 1.6, hc[2] + 0.8), (1.2, 6.4, 0.5), glowp(AMBER_D, AMBER, 0.8))

    # ------------------------------------------------------------------ FX: after-image arms, time-stop sundial
    for side, sx in (("r", -1), ("l", 1)):
        for i in range(1, 4):
            g = m.bone(f"ghost_{side}{i}", (sx * 8.6, 33.0, 0), parent="chest", material="ghost")
            x0 = -11.1 if sx < 0 else 6.5
            g.add((x0 + 0.2, 19.0, -2.2), (4.2, 12.5, 4.4), ghost(GOLD, AMBER_CORE))
            g.add((x0, 14.8, -2.4), (4.6, 4.2, 4.8), ghost(AMBER, hx("ffffff")))
    ts = m.bone("ts_ring", (0, 21, 0), parent="root", material="ghost")
    ts.add((-20, 20.9, -20), (40, 0.2, 40), clear(), ppu=2, faces=("up", "down"),
           decals={"up": d_sundial_plane(215), "down": d_sundial_plane(215)})
    return m


GHOST_BONES = [f"ghost_{s}{i}" for s in "rl" for i in (1, 2, 3)]
FX_BONES = ["ts_ring"] + GHOST_BONES


# --------------------------------------------------------------------------- props

def build_shard() -> Model:
    """Sun shard: a spinning four-pointed throwing blade."""
    m = Model("geometry.astral.sun_shard", seed=5, ppu=4)
    root = m.bone("root", (0, 0, 0))
    spin = m.bone("spin", (0, 2, 0), parent="root")
    G = brass(GOLD, GOLD_L, GOLD_D)
    edge = glowp(AMBER, AMBER_CORE)
    spin.add((-1.0, 1.4, -1.0), (2.0, 1.2, 2.0), G)                          # hub
    for ang in (0, 90):
        spin.add((-4.5, 1.8, -0.7), (9.0, 0.4, 1.4), G, pivot=(0, 2, 0), rotation=(0, ang, 0))
        spin.add((-5.6, 1.85, -0.35), (1.3, 0.3, 0.7), edge, pivot=(0, 2, 0), rotation=(0, ang, 0))
        spin.add((4.3, 1.85, -0.35), (1.3, 0.3, 0.7), edge, pivot=(0, 2, 0), rotation=(0, ang, 0))
    spin.add((-0.5, 1.2, -0.5), (1.0, 1.6, 1.0), edge)
    return m


def build_obelisk() -> Model:
    """A colossal obelisk with a gilded capstone and glowing glyphs (about 4.5 blocks tall)."""
    m = Model("geometry.astral.obelisk", seed=11, ppu=2)
    m.bone("root", (0, 0, 0)).locator("base", (0, 0.5, 0))
    b = m.bone("stone", (0, 0, 0), parent="root")
    S = stone()
    G = brass(GOLD, GOLD_L, GOLD_D)
    b.add((-9, 0, -9), (18, 4, 18), S)
    b.add((-7.5, 4, -7.5), (15, 3, 15), S)
    y = 7.0
    for i, (wd, ht) in enumerate(((11.0, 20.0), (9.5, 18.0), (8.0, 16.0))):
        b.add((-wd / 2, y, -wd / 2), (wd, ht, wd), S,
              decals={f: d_glyphs(31 * i + j) for j, f in enumerate(("north", "south", "east", "west"))})
        y += ht
    b.add((-3.6, y, -3.6), (7.2, 3.0, 7.2), G)
    b.add((-2.4, y + 3.0, -2.4), (4.8, 3.0, 4.8), G)
    b.add((-1.2, y + 6.0, -1.2), (2.4, 3.0, 2.4), glowp(AMBER, AMBER_CORE))
    return m


if __name__ == "__main__":
    import sys
    from modelkit import contact_sheet, render
    out = sys.argv[1] if len(sys.argv) > 1 else "sovereign_preview.png"
    mdl = build()
    mdl.paint()
    print(mdl.stats())
    hide = lambda n: n in FX_BONES  # noqa: E731
    views = [(0, 8), (35, 14), (180, 8), (215, 14)]
    ims = [render(mdl, yaw=y, pitch=p, size=420, hidden=hide) for y, p in views]
    sh, ob = build_shard(), build_obelisk()
    ims.append(render(sh, yaw=30, pitch=40, size=420))
    ims.append(render(ob, yaw=30, pitch=10, size=420))
    print(sh.stats(), ob.stats())
    contact_sheet(ims, 3, ["front", "3/4", "back", "3/4 back", "sun shard", "obelisk"]).save(out)
