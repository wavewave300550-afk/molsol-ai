"""
Guardian No.003 - DAWN MENDER: model + texture, the fragment prop its abilities throw around,
and the texture of the block it leaves behind.

An original design: an artisan-spirit of cracked ivory porcelain, mended with glowing gold seams
(kintsugi). Ivory plates over a core of dark fired clay, a rose head-wrap around a smooth mask
with one gold crack across it, a rose scarf whose tail hangs down the right of the back and a
half-cape over the left, bandage-wrapped forearms, a mason's mallet for a right hand and an open
mending hand on the left, glazed sky-blue tile inlays, and a floating hourglass frame behind the
shoulders whose sand glows.

The skeleton keeps the bone names of the other guardians so the shared animations (summon,
jabs, barrage ...) apply; see mender_anims.py. Extra bones: `fingers_l` (the open hand can close),
`fx_ring` (the seal of gold seams under the ultimate).
"""
from __future__ import annotations

import math
import random
from typing import Callable, Optional

from PIL import Image

from modelkit import Canvas, FaceCtx, Model, Painter, RGBA, TRANSPARENT, glow, hx, mix, shade, with_alpha
from sentinel_model import (_bevel, brass, clear, d_rim, d_seq, d_tatter, ghost, glowp, mirror_bone, suit)

# --------------------------------------------------------------------------- palette
IVORY, IVORY_L, IVORY_D = hx("fbf2e0"), hx("ffffff"), hx("d6c6ad")
CLAY, CLAY_L, CLAY_D = hx("5e4347"), hx("84606a"), hx("38262f")
ROSE, ROSE_L, ROSE_D = hx("ea7b94"), hx("ffb6c0"), hx("b24c6c")
CORAL, CORAL_L, CORAL_D = hx("ff9c7a"), hx("ffcbb0"), hx("d46c52")
RGOLD, RGOLD_L, RGOLD_D = hx("ecab90"), hx("ffe8da"), hx("b47262")
GOLD, GOLD_CORE, GOLD_D = hx("ffcf45"), hx("fff4bd"), hx("d18f1a")
DAWN, DAWN_CORE = hx("ff9f88"), hx("fff0e4")                    # the rose-gold light in its eyes and chest
SKY, SKY_L, SKY_D = hx("a6d6ee"), hx("dcf3fb"), hx("6aa3c6")
STONE, STONE_L, STONE_D = hx("b6ad9c"), hx("d4ccbb"), hx("857c6d")

HG_C = (0.0, 37.0, 16.0)         # centre of the hourglass
HG_H = 13.0                      # half its height
SEAL_R = 20.0                    # radius of the ground seal (units)


# --------------------------------------------------------------------------- painters

def porcelain(base: RGBA = IVORY, light: RGBA = IVORY_L, dark: RGBA = IVORY_D, crazing: float = 0.012,
              bevel: bool = True) -> Painter:
    """Glazed porcelain: soft top-down falloff, a diagonal sheen and the odd hairline in the glaze."""
    def p(f: FaceCtx) -> RGBA:
        t = f.v
        col = mix(light, base, min(1.0, 0.2 + t * 1.8)) if t < 0.45 else mix(base, dark, (t - 0.45) / 0.55 * 0.6)
        k = (f.x + f.y * 0.6 + f.cube_index * 5) % 13
        if 3 <= k < 4.2:
            col = mix(col, hx("ffffff"), 0.45)
        r = f.rng.random()
        col = shade(col, (r - 0.5) * 0.03)
        if f.rng.random() < crazing:
            col = mix(col, dark, 0.55)
        if f.face == "down":
            col = shade(col, -0.2)
        elif f.face == "up":
            col = shade(col, 0.06)
        return _bevel(f, col, 0.2, 0.2) if bevel else col
    return p


def cloth(base: RGBA = ROSE, dark: RGBA = ROSE_D, light: RGBA = ROSE_L, band: int = 0,
          band_col: RGBA = CORAL) -> Painter:
    """Woven cloth with vertical folds; `band` > 0 adds a woven stripe every n texels."""
    def p(f: FaceCtx) -> RGBA:
        col = mix(light, base, min(1.0, 0.2 + f.v * 0.9))
        col = mix(col, dark, max(0.0, f.v - 0.6) * 0.9)
        if f.x % 4 == 1:
            col = shade(col, -0.18)
        elif f.x % 4 == 2:
            col = shade(col, 0.08)
        if band and f.side and f.y % band == band - 1:
            col = mix(band_col, shade(band_col, -0.25), 0.5 if f.x % 2 else 0.0)
        if f.face == "down":
            col = shade(col, -0.2)
        return shade(col, (f.rng.random() - 0.5) * 0.05)
    return p


def wraps(base: RGBA = ROSE, dark: RGBA = ROSE_D, light: RGBA = ROSE_L) -> Painter:
    """Bandage wrapping: overlapping diagonal turns of cloth."""
    def p(f: FaceCtx) -> RGBA:
        k = (f.y + (f.x // 2 if f.side else 0)) % 4
        col = base
        if k == 0:
            col = light
        elif k == 3:
            col = dark
        col = shade(col, 0.06 - 0.16 * f.v + (f.rng.random() - 0.5) * 0.05)
        if f.face == "down":
            col = shade(col, -0.2)
        return col
    return p


def tile(base: RGBA = SKY, light: RGBA = SKY_L, dark: RGBA = SKY_D) -> Painter:
    """A glazed tile: bright top-left, dark bottom-right."""
    def p(f: FaceCtx) -> RGBA:
        col = mix(light, base, min(1.0, (f.u + f.v) * 0.9))
        if f.x == f.w - 1 or f.y == f.h - 1:
            col = dark
        return col
    return p


def glass(sand: Callable[[float, float], bool], stream: bool = False) -> Painter:
    """Hourglass glass. sand(u, v) says where the glowing sand shows through a side face."""
    def p(f: FaceCtx) -> RGBA:
        if f.side:
            if sand(f.u, f.v) or (stream and abs(f.x - (f.w - 1) / 2) < 0.6):
                g = GOLD_CORE if f.rng.random() < 0.3 else GOLD
                return glow(mix(g, GOLD_D, 0.35 if f.rng.random() < 0.15 else 0.0), 0.95)
            col = mix(SKY_L, SKY, f.v * 0.8)
            if f.x == 1 and 0 < f.y < f.h - 1:
                col = hx("ffffff")
            if f.x == f.w - 1:
                col = SKY_D
            return glow(col, 0.25)
        if sand(0.5, 0.0 if f.face == "up" else 1.0):
            return glow(GOLD, 0.9)
        return glow(mix(SKY, SKY_D, 0.4 if f.face == "down" else 0.0), 0.2)
    return p


def chunk(base: RGBA = STONE, light: RGBA = STONE_L, dark: RGBA = STONE_D, rim: float = 0.8) -> Painter:
    """A broken piece: rough stone whose fracture edges still glow with the gold that held it."""
    def p(f: FaceCtx) -> RGBA:
        r = f.rng.random()
        if f.edge and f.rng.random() < rim:
            return glow(GOLD_CORE if r < 0.3 else GOLD, 0.95)
        col = shade(base, 0.1 - 0.22 * f.v + (r - 0.5) * 0.12)
        if r < 0.06:
            col = dark
        elif r > 0.95:
            col = light
        if f.face == "up":
            col = shade(col, 0.1)
        elif f.face == "down":
            col = shade(col, -0.2)
        return col
    return p


# --------------------------------------------------------------------------- decals

def _crack(cv: Canvas, rng: random.Random, x: float, y: float, heading: float, length: float,
           branch: float = 0.35, depth: int = 0) -> None:
    """A jagged gold seam: short straight runs that wander around a main heading, with side branches."""
    while length > 0:
        a = math.radians(heading + rng.uniform(-42, 42))
        for _ in range(rng.randint(2, 4)):
            if not (0 <= round(x) < cv.w and 0 <= round(y) < cv.h):
                return
            cv.set(int(round(x)), int(round(y)), glow(GOLD_CORE if rng.random() < 0.25 else GOLD))
            x += math.cos(a)
            y += math.sin(a)
            length -= 1
        if depth < 1 and rng.random() < branch:
            _crack(cv, rng, x, y, heading + rng.choice((-1, 1)) * rng.uniform(45, 80), length * 0.5, 0.0, depth + 1)


def d_cracks(seed: int, n: int = 1, reach: float = 0.85) -> Callable[[Canvas], None]:
    """n gold seams running in from the edges of the face."""
    def d(cv: Canvas) -> None:
        rng = random.Random(seed)
        w, h = cv.w, cv.h
        for _ in range(n):
            side = rng.randrange(4)
            if side == 0:
                x, y, hd = rng.uniform(1, w - 2), 0, 90
            elif side == 1:
                x, y, hd = rng.uniform(1, w - 2), h - 1, 270
            elif side == 2:
                x, y, hd = 0, rng.uniform(1, h - 2), 0
            else:
                x, y, hd = w - 1, rng.uniform(1, h - 2), 180
            hd += rng.uniform(-30, 30)
            _crack(cv, rng, x, y, hd, max(w, h) * reach)
    return d


def d_burst(seed: int, n: int = 5, cx_f: float = 0.5, cy_f: float = 0.5, r0: float = 2.0) -> Callable[[Canvas], None]:
    """Seams radiating from a point (the chest core, the boss on the back)."""
    def d(cv: Canvas) -> None:
        rng = random.Random(seed)
        cx, cy = cv.w * cx_f, cv.h * cy_f
        start = rng.uniform(0, 360)
        for k in range(n):
            hd = start + k * 360.0 / n + rng.uniform(-18, 18)
            a = math.radians(hd)
            _crack(cv, rng, cx + math.cos(a) * r0, cy + math.sin(a) * r0, hd, max(cv.w, cv.h) * 0.7, 0.25)
    return d


def d_keystone(col: RGBA, core: Optional[RGBA] = None, edge: Optional[RGBA] = None,
               strength: Optional[float] = 1.0) -> Callable[[Canvas], None]:
    """The Mender's emblem: a keystone - the wedge at the top of an arch, wider above than below."""
    def d(cv: Canvas) -> None:
        w, h = cv.w, cv.h
        for y in range(1, h - 1):
            t = (y - 1) / max(1, h - 3)
            half = (w / 2 - 1) * (1.0 - 0.36 * t)
            for x in range(w):
                dx = abs(x + 0.5 - w / 2)
                if dx <= half:
                    c = col
                    if core is not None and dx < half - 1 and 1 < y < h - 2:
                        c = core
                    if edge is not None and (dx > half - 1 or y == 1 or y == h - 2):
                        c = edge
                    cv.set(x, y, glow(c, strength) if strength is not None and c is not edge else c)
    return d


def d_mosaic(seed: int, cell: int = 2, palette=None, rows: Optional[tuple] = None) -> Callable[[Canvas], None]:
    """Little glazed tiles (optionally only the texel rows y0..y1)."""
    palette = palette or (SKY, SKY_L, IVORY, ROSE_L, CORAL, SKY_D, IVORY_L)

    def d(cv: Canvas) -> None:
        rng = random.Random(seed)
        y0, y1 = rows if rows else (0, cv.h)
        for cy in range(y0, y1, cell):
            for cx in range(0, cv.w, cell):
                col = palette[rng.randrange(len(palette))]
                for yy in range(cy, min(cy + cell, y1)):
                    for xx in range(cx, min(cx + cell, cv.w)):
                        c = col
                        if cell > 1 and xx == cx and yy == cy:
                            c = shade(col, 0.3)
                        elif cell > 1 and xx == cx + cell - 1 and yy == cy + cell - 1:
                            c = shade(col, -0.22)
                        cv.set(xx, yy, c)
    return d


def d_mask(cv: Canvas) -> None:
    """The face: a smooth porcelain mask, two calm glowing eyes, one gold seam from brow to jaw."""
    w, h = cv.w, cv.h
    cx = w // 2
    ey = int(h * 0.40)
    for s in (-1, 1):
        xi = cx + (1 if s > 0 else -2)                 # inner eye texel
        for i in range(3):
            x = xi + s * i
            cv.set(x, ey, glow(DAWN_CORE if i == 1 else DAWN))
            cv.set(x, ey + 1, glow(DAWN_CORE if i < 2 else DAWN))
        cv.set(xi + s * 2, ey + 2, shade(IVORY_D, 0.1))  # the lower lid: eyes that smile a little
        cv.set(xi + s * 3, ey + 1, shade(IVORY_D, 0.1))
    cv.set(cx - 1, int(h * 0.82), IVORY_D)             # the faintest closed mouth
    cv.set(cx, int(h * 0.82), IVORY_D)
    # the seam: from the brow, down the bridge of the nose, out across the cheek to the jaw
    for x, y in ((3, 0), (3, 1), (4, 2), (5, 3), (5, 4), (5, 5), (6, 6), (6, 7), (6, 8), (7, 9), (8, 10), (9, 10),
                 (9, 11), (10, 12), (10, 13)):
        cv.set(x - 6 + cx, y, glow(GOLD_CORE if y in (3, 9) else GOLD))
    cv.set(cx - 2, 9, glow(GOLD))                      # a short branch on the other cheek
    cv.set(cx - 1, 8, glow(GOLD))


def d_fingers(cv: Canvas) -> None:
    for i in range(1, 4):
        cv.vline(int(i * cv.w / 4), 1, cv.h - 1, IVORY_D)


def d_palm(cv: Canvas) -> None:
    """The mending hand: a gold seam spirals out of the palm."""
    cx, cy = cv.w // 2, cv.h // 2
    cv.set(cx, cy, glow(GOLD_CORE))
    for x, y in ((cx - 1, cy), (cx - 1, cy - 1), (cx, cy - 1), (cx + 1, cy - 1), (cx + 1, cy), (cx + 1, cy + 1),
                 (cx, cy + 1), (cx - 2, cy + 1), (cx - 3, cy + 1)):
        cv.set(x, y, glow(GOLD))


def d_strike(cv: Canvas) -> None:
    """The mallet's striking face: a mosaic field around the keystone."""
    d_mosaic(77, 2, (SKY, SKY_L, IVORY, IVORY_L, SKY_D))(cv)
    cv.frame(0, 0, cv.w, cv.h, RGOLD_D)
    cv.frame(1, 1, cv.w - 2, cv.h - 2, RGOLD_L)
    cv.rect(3, 3, cv.w - 6, cv.h - 6, RGOLD)
    for y in range(4, cv.h - 4):
        t = (y - 4) / max(1, cv.h - 9)
        half = (cv.w / 2 - 4) * (1.0 - 0.4 * t)
        for x in range(cv.w):
            if abs(x + 0.5 - cv.w / 2) <= half:
                cv.set(x, y, glow(DAWN_CORE if abs(x + 0.5 - cv.w / 2) < half - 1 else DAWN))


def d_seal(alpha: int) -> Callable[[Canvas], None]:
    """The seal under the ultimate: a broken disc rejoined by gold seams around a keystone (blend material)."""
    def d(cv: Canvas) -> None:
        rng = random.Random(1703)
        w, h = cv.w, cv.h
        cx, cy = w / 2, h / 2
        r = min(w, h) / 2 - 1
        for y in range(h):
            for x in range(w):
                cv.set(x, y, TRANSPARENT)
        gold, core, rose = with_alpha(GOLD, alpha), with_alpha(GOLD_CORE, min(255, alpha + 40)), with_alpha(DAWN, alpha)
        cv.disc(cx, cy, r, with_alpha(hx("ffb090"), max(12, alpha // 7)))
        n = 9
        angs = [k * 360.0 / n + rng.uniform(-11, 11) for k in range(n)]
        for k, a0 in enumerate(angs):                   # the pieces: every other one is faintly glazed
            if k % 2 == 0:
                a1 = angs[(k + 1) % n] + (360 if k == n - 1 else 0)
                for y in range(h):
                    for x in range(w):
                        dx, dy = x + 0.5 - cx, y + 0.5 - cy
                        rr = math.hypot(dx, dy)
                        an = math.degrees(math.atan2(dy, dx)) % 360
                        if an < a0:
                            an += 360
                        if r * 0.36 < rr < r - 3 and a0 < an < a1:
                            cv.set(x, y, with_alpha(hx("ffd0b0"), max(20, alpha // 4)))
        for a0 in angs:                                 # the seams between them
            x, y = cx + math.cos(math.radians(a0)) * r * 0.36, cy + math.sin(math.radians(a0)) * r * 0.36
            hd = a0
            while math.hypot(x - cx, y - cy) < r - 2.5:
                a = math.radians(hd + rng.uniform(-38, 38))
                for _ in range(rng.randint(3, 6)):
                    if math.hypot(x - cx, y - cy) >= r - 2.5:
                        break
                    cv.set(int(x), int(y), core)
                    cv.set(int(x + 1), int(y), gold)
                    x += math.cos(a)
                    y += math.sin(a)
                hd = math.degrees(math.atan2(y - cy, x - cx))
        cv.ring(cx, cy, r - 2.6, r, gold)
        cv.ring(cx, cy, r - 1.0, r, core)
        cv.ring(cx, cy, r - 5.4, r - 4.6, rose)
        cv.ring(cx, cy, r * 0.36 - 1.4, r * 0.36, gold)
        for k in range(36):                             # a border of little tiles
            a = math.radians(k * 10 + 5)
            col = with_alpha(SKY_L if k % 3 == 0 else GOLD_CORE, min(255, alpha + 30))
            px, py = cx + math.cos(a) * (r - 3.8), cy + math.sin(a) * (r - 3.8)
            cv.set(int(px), int(py), col)
            if k % 3 == 0:
                cv.set(int(px + 1), int(py), col)
                cv.set(int(px), int(py + 1), col)
        kh = r * 0.42                                    # the keystone in the middle
        for yy in range(int(cy - kh / 2), int(cy + kh / 2) + 1):
            t = (yy - (cy - kh / 2)) / kh
            half = kh * 0.5 * (1.0 - 0.42 * t)
            for xx in range(int(cx - half), int(cx + half) + 1):
                edge = xx in (int(cx - half), int(cx + half)) or yy in (int(cy - kh / 2), int(cy + kh / 2))
                cv.set(xx, yy, core if edge else with_alpha(DAWN_CORE, min(255, alpha + 20)))
    return d


# --------------------------------------------------------------------------- the guardian

def build() -> Model:
    m = Model("geometry.astral.dawn_mender", seed=41, ppu=2)
    P = porcelain()
    PD = porcelain(hx("eee2cb"), hx("fff8ea"), hx("c2b299"))
    RG = brass(RGOLD, RGOLD_L, RGOLD_D)
    CL = suit(CLAY, CLAY_L, CLAY_D, fibre=4)
    C = cloth()
    CO = cloth(CORAL, CORAL_D, CORAL_L)
    W = wraps()
    T = tile()
    GL = glowp(DAWN, DAWN_CORE)
    seam = glowp(GOLD, GOLD_CORE)

    root = m.bone("root", (0, 0, 0))
    root.locator("feet", (0, 0.5, 0))
    body = m.bone("body", (0, 19, 0), parent="root")
    body.locator("core", (0, 26, 0))

    # ------------------------------------------------------------------ hips, mosaic belt, apron
    hips = m.bone("hips", (0, 20, 0), parent="body")
    hips.add((-4.5, 18.4, -2.8), (9.0, 3.4, 5.6), P, decals={"north": d_cracks(3), "south": d_cracks(4)})
    hips.add((-5.0, 20.8, -3.1), (10.0, 1.6, 6.2), RG,
             decals={f: d_mosaic(10 + i, 1, rows=(1, 2)) for i, f in enumerate(("north", "south", "east", "west"))})
    hips.add((-1.5, 19.8, -3.9), (3.0, 3.0, 0.9), RG, decals={"north": d_keystone(SKY, SKY_L, SKY_D, None)})
    hips.add((-1.8, 16.8, -2.9), (3.6, 1.8, 5.4), CL)
    hips.add((4.0, 19.6, -1.6), (1.8, 2.6, 3.2), C)                                           # sash knot (left hip)
    tf = m.bone("tasset_f", (0, 20.6, -3.2), parent="hips", rotation=(-5, 0, 0))
    tf.add((-2.4, 9.6, -3.6), (4.8, 11.0, 0.6), CO,
           decals={"north": d_seq(d_mosaic(21, 2, rows=(16, 20)), d_rim(RGOLD, RGOLD_L, top=False, left=True, right=True))})
    tf.add((-1.0, 8.4, -3.7), (2.0, 1.6, 0.8), RG)
    tb = m.bone("tasset_b", (0, 20.6, 3.2), parent="hips", rotation=(7, 0, 0))
    tb.add((-3.6, 10.6, 2.9), (7.2, 10.0, 0.6), C,
           decals={"south": d_seq(d_rim(RGOLD, RGOLD_L, top=False), d_tatter), "north": d_tatter})
    tr = m.bone("tasset_r", (-4.9, 21.0, 0), parent="hips", rotation=(0, 0, -7))
    tr.add((-5.9, 13.6, -2.7), (1.0, 7.4, 5.4), P, decals={"east": d_seq(d_cracks(31), d_rim(RGOLD, RGOLD_L, top=False))})
    tr.add((-6.1, 16.8, -1.0), (0.5, 2.0, 2.0), T)
    tl = m.bone("tasset_l", (4.9, 21.0, 0), parent="hips", rotation=(0, 0, 7))               # the sash ends
    tl.add((4.9, 11.6, -2.2), (0.8, 9.0, 2.2), C, decals={"west": d_rim(RGOLD, RGOLD_L, top=False)})
    tl.add((5.1, 13.8, 0.2), (0.8, 6.8, 2.2), CO, decals={"west": d_rim(RGOLD, RGOLD_L, top=False)})

    # ------------------------------------------------------------------ legs
    leg = m.bone("leg_r", (-2.8, 19, 0), parent="hips")
    leg.add((-5.2, 10.0, -2.5), (4.8, 9.2, 5.0), CL)
    leg.add((-5.0, 11.4, -3.1), (4.4, 6.4, 0.8), P, decals={"north": d_cracks(41)})
    leg.add((-5.8, 12.2, -1.9), (0.8, 5.6, 3.8), PD)
    shin = m.bone("shin_r", (-2.8, 10, 0), parent="leg_r")
    shin.add((-4.9, 8.6, -3.4), (4.2, 2.6, 1.5), RG, decals={"north": d_keystone(SKY, SKY_L, SKY_D, None)})
    shin.add((-5.2, 2.6, -2.6), (4.8, 7.6, 5.2), P,
             decals={"north": d_cracks(51, 2), "east": d_cracks(52), "west": d_cracks(53), "south": d_cracks(54)})
    shin.add((-5.4, 2.4, -2.8), (5.2, 1.4, 5.6), W)                                           # ankle wrap
    foot = m.bone("foot_r", (-2.8, 2.6, 0), parent="shin_r")
    foot.add((-5.0, 0.0, -4.2), (4.4, 2.4, 6.8), P, decals={"up": d_cracks(61)})
    foot.add((-5.1, 0.0, -5.0), (4.6, 1.7, 1.4), RG)
    foot.locator("sole_r", (-2.8, 0.2, -3.0))
    mirror_bone(m, "leg_r", "leg_l", "hips")
    mirror_bone(m, "shin_r", "shin_l", "leg_l")
    mirror_bone(m, "foot_r", "foot_l", "shin_l")

    # ------------------------------------------------------------------ torso
    torso = m.bone("torso", (0, 22, 0), parent="body")
    torso.add((-4.2, 22.4, -2.6), (8.4, 6.0, 5.2), CL)
    torso.add((-3.6, 24.4, -3.0), (7.2, 3.2, 0.7), PD, decals={"north": d_cracks(71, 2)})    # belly plate
    torso.add((-1.3, 24.2, 2.3), (2.6, 3.6, 0.8), PD)                                        # spine plate
    torso.add((-4.6, 22.0, -2.9), (9.2, 2.2, 5.8), cloth(ROSE, ROSE_D, ROSE_L, band=3))      # waist sash

    chest = m.bone("chest", (0, 27, 0), parent="torso")
    chest.add((-6.2, 28.0, -3.3), (12.4, 6.4, 6.6), P,
              decals={"north": d_burst(81, 6, 0.5, 0.52, 3.5), "east": d_cracks(82), "west": d_cracks(83)})
    chest.add((-6.4, 27.5, -3.5), (12.8, 0.9, 7.0), RG)                                      # lower trim
    chest.add((-2.25, 28.8, -4.1), (4.5, 4.0, 0.9), RG, decals={"north": d_keystone(DAWN, DAWN_CORE)})   # the core
    chest.add((-7.6, 32.2, -2.8), (15.2, 1.8, 5.6), P)                                       # shoulder yoke
    chest.add((-1.8, 34.4, -1.8), (3.6, 2.0, 3.6), CL)                                       # neck
    chest.add((-4.4, 33.6, -3.7), (8.8, 2.0, 7.4), C)                                        # scarf
    chest.add((-2.6, 32.4, -4.2), (5.2, 1.6, 0.8), cloth(ROSE, ROSE_D, ROSE_L))              # scarf fold on the breast
    chest.add((-5.2, 28.6, 3.1), (10.4, 5.2, 0.8), PD, decals={"south": d_burst(84, 7, 0.5, 0.5, 2.0)})  # back plate
    chest.add((-1.2, 30.2, 3.7), (2.4, 2.4, 0.6), RG, decals={"south": d_keystone(SKY, SKY_L, SKY_D, None)})
    chest.add((2.6, 33.0, 3.6), (3.0, 1.8, 1.2), RG)                                         # half-cape clasp
    chest.locator("chest_core", (0, 31.0, -5.2))
    chest.locator("back", (0, 31, 5))

    # ------------------------------------------------------------------ head: mask and head-wrap
    head = m.bone("head", (0, 35.5, 0), parent="chest")
    head.add((-3.4, 36.0, -3.4), (6.8, 7.2, 6.8), P)
    head.add((-3.0, 36.1, -4.0), (6.0, 7.0, 0.7), porcelain(IVORY_L, hx("ffffff"), IVORY, crazing=0.0), decals={"north": d_mask})
    head.add((-3.9, 42.7, -3.7), (7.8, 1.5, 7.7), C)                                         # wrap: crown
    head.add((-3.2, 44.0, -3.0), (6.4, 0.7, 6.3), C)
    head.add((-4.0, 36.8, -2.7), (0.8, 6.2, 6.6), C)                                         # wrap: sides
    head.add((3.2, 36.8, -2.7), (0.8, 6.2, 6.6), C)
    head.add((-3.9, 36.2, 3.2), (7.8, 7.0, 0.9), C)                                          # wrap: back
    head.add((-3.8, 41.9, -4.3), (7.6, 1.0, 0.9), RG)                                        # circlet
    head.add((-0.8, 41.6, -4.6), (1.6, 1.6, 0.5), T)
    head.add((-1.3, 39.4, 4.0), (2.6, 1.8, 1.0), CO)                                         # knot
    head.add((-1.7, 34.6, 4.2), (1.3, 5.0, 0.5), CO, pivot=(-1.0, 39.6, 4.4), rotation=(8, 0, 8))
    head.add((0.4, 33.6, 4.2), (1.3, 6.0, 0.5), C, pivot=(1.0, 39.6, 4.4), rotation=(12, 0, -6))
    head.locator("head", (0, 39.5, -3.8))

    # ------------------------------------------------------------------ arms
    arm = m.bone("arm_r", (-8.6, 33.0, 0), parent="chest")
    arm.add((-11.0, 30.4, -2.4), (4.6, 4.0, 4.8), P, decals={"east": d_cracks(91), "north": d_cracks(92)})
    arm.add((-10.8, 25.8, -2.1), (4.2, 5.0, 4.2), CL)
    arm.add((-11.1, 27.8, -2.4), (4.8, 1.0, 4.8), RG)
    fore = m.bone("forearm_r", (-8.8, 26.0, 0), parent="arm_r")
    fore.add((-11.2, 19.6, -2.5), (4.8, 6.4, 5.0), W)
    fore.add((-11.5, 24.8, -2.8), (5.4, 1.2, 5.6), RG)
    mirror_bone(m, "arm_r", "arm_l", "chest")
    mirror_bone(m, "forearm_r", "forearm_l", "arm_l")
    fore.add((-11.6, 19.2, -2.9), (5.6, 3.0, 5.8), P, decals={"east": d_cracks(93), "north": d_cracks(94)})   # mallet socket
    fore.add((-11.9, 21.8, -1.0), (0.5, 2.0, 2.0), T)

    # right hand: the mallet - a banded porcelain head whose striking face is a mosaic
    hand = m.bone("hand_r", (-8.8, 19.4, 0), parent="forearm_r")
    hand.add((-12.2, 14.4, -3.3), (6.2, 4.8, 6.6), P,
             decals={"east": d_cracks(101, 2), "north": d_cracks(102, 2), "south": d_cracks(103), "west": d_cracks(104),
                     "down": d_strike})
    hand.add((-12.5, 17.6, -3.6), (6.8, 1.1, 7.2), RG)
    hand.add((-12.5, 14.1, -3.6), (6.8, 1.1, 7.2), RG, decals={"down": d_strike})
    hand.locator("fist_r", (-9.1, 13.8, 0))

    # left hand: open. The palm faces backwards in the bind pose; `fingers_l` curls it shut.
    hand_l = m.bone("hand_l", (8.8, 19.4, 0), parent="forearm_l")
    hand_l.add((6.6, 16.8, -1.1), (4.4, 2.6, 2.2), P, decals={"south": d_palm})
    hand_l.add((5.7, 16.2, -0.2), (0.9, 2.4, 1.5), P)                                        # thumb
    hand_l.add((6.4, 18.6, -1.3), (4.8, 0.9, 2.6), W)                                        # wrist wrap
    hand_l.locator("fist_l", (8.8, 14.2, 0))
    fingers = m.bone("fingers_l", (8.8, 16.8, 0.6), parent="hand_l")
    fingers.add((6.6, 13.6, -0.9), (4.4, 3.2, 1.6), P, decals={"north": d_fingers, "south": d_fingers})

    # shoulder plates: two stacked porcelain shells with a tile set in the top
    pa = m.bone("pauldron_r", (-8.0, 34.2, 0), parent="chest", rotation=(0, 0, -16))
    pa.add((-12.8, 33.8, -3.2), (5.8, 1.6, 6.4), P, decals={"up": d_cracks(111, 2), "north": d_cracks(112)})
    pa.add((-12.4, 32.4, -2.8), (4.8, 1.5, 5.6), PD)
    pa.add((-13.3, 33.5, -3.5), (0.8, 1.3, 7.0), RG)
    pa.add((-10.9, 35.3, -1.0), (2.0, 0.5, 2.0), T)
    mirror_bone(m, "pauldron_r", "pauldron_l", "chest")
    # a corner of the right shoulder never quite came back: two chips float where they belong, held by light
    pa.add((-14.6, 35.2, -2.6), (1.6, 1.2, 1.8), P, pivot=(-13.8, 35.8, -1.7), rotation=(0, 20, 24))
    pa.add((-13.4, 36.6, 0.9), (1.1, 0.9, 1.3), P, pivot=(-12.9, 37.0, 1.5), rotation=(28, 0, -18))
    pa.add((-13.7, 34.8, -1.9), (0.5, 0.5, 0.5), seam)
    pa.add((-12.8, 35.9, 1.2), (0.4, 0.8, 0.4), seam)

    # ------------------------------------------------------------------ scarf tail (right) and half-cape (left)
    hem = d_seq(d_mosaic(121, 2, rows=(8, 12)), d_rim(RGOLD, RGOLD_L, top=False), d_tatter)
    c1 = m.bone("cape_r1", (-3.6, 33.8, 4.2), parent="chest", rotation=(9, 0, 4))
    c1.add((-4.8, 26.8, 4.0), (2.4, 7.2, 0.5), C)
    c2 = m.bone("cape_r2", (-3.6, 26.8, 4.2), parent="cape_r1", rotation=(6, 0, 0))
    c2.add((-4.9, 20.6, 4.0), (2.6, 6.2, 0.5), C)
    c3 = m.bone("cape_r3", (-3.6, 20.6, 4.2), parent="cape_r2", rotation=(5, 0, 0))
    c3.add((-5.0, 15.2, 4.0), (2.8, 5.4, 0.5), cloth(ROSE, ROSE_D, ROSE_L, band=4))
    c3.add((-4.4, 14.2, 3.9), (1.6, 1.4, 0.7), RG)
    l1 = m.bone("cape_l1", (4.6, 33.8, 4.2), parent="chest", rotation=(9, 0, -4))
    l1.add((0.8, 25.8, 4.0), (7.6, 8.2, 0.5), C, face_mats={"north": CO})
    l2 = m.bone("cape_l2", (4.6, 25.8, 4.2), parent="cape_l1", rotation=(6, 0, 0))
    l2.add((0.6, 17.8, 4.0), (8.0, 8.0, 0.5), C, face_mats={"north": CO})
    l3 = m.bone("cape_l3", (4.6, 17.8, 4.2), parent="cape_l2", rotation=(5, 0, 0))
    l3.add((0.4, 10.4, 4.0), (8.4, 7.4, 0.5), C, face_mats={"north": CO}, decals={"south": hem, "north": d_tatter})

    # ------------------------------------------------------------------ the hourglass
    hx_, hy, hz = HG_C
    halo = m.bone("halo", HG_C, parent="chest")
    halo.locator("halo", HG_C)
    ring = m.bone("halo_ring", HG_C, parent="halo")
    for s in (-1, 1):                                                                         # frame: caps, knobs, posts
        y0 = hy + (HG_H - 1.4 if s > 0 else -HG_H)
        ring.add((-6.0, y0, hz - 6.0), (12.0, 1.4, 12.0), RG,
                 decals={f: d_mosaic(130 + i, 1, rows=(1, 2)) for i, f in enumerate(("north", "south", "east", "west"))})
        ring.add((-2.0, hy + (HG_H if s > 0 else -HG_H - 0.8), hz - 2.0), (4.0, 0.8, 4.0), P)
    for sx in (-1, 1):
        for sz in (-1, 1):
            ring.add((sx * 5.0 - 0.5, hy - HG_H + 1.4, hz + sz * 5.0 - 0.5), (1.0, 2 * HG_H - 2.8, 1.0), RG)
    full = lambda u, v: True                                                                  # noqa: E731
    none = lambda u, v: False                                                                 # noqa: E731
    ring.add((-4.0, hy + 5.6, hz - 4.0), (8.0, 6.0, 8.0), glass(lambda u, v: v > 0.55 + 0.25 * (1 - abs(2 * u - 1))))
    ring.add((-2.8, hy + 2.4, hz - 2.8), (5.6, 3.2, 5.6), glass(full))
    ring.add((-1.5, hy + 0.6, hz - 1.5), (3.0, 1.8, 3.0), glass(full))
    ring.add((-0.8, hy - 0.6, hz - 0.8), (1.6, 1.2, 1.6), seam)                               # the neck
    ring.add((-1.5, hy - 2.4, hz - 1.5), (3.0, 1.8, 3.0), glass(none, stream=True))
    ring.add((-2.8, hy - 5.6, hz - 2.8), (5.6, 3.2, 5.6), glass(none, stream=True))
    ring.add((-4.0, hy - 11.6, hz - 4.0), (8.0, 6.0, 8.0),
             glass(lambda u, v: v > 0.78 - 0.4 * (1 - abs(2 * u - 1)), stream=True))

    # ------------------------------------------------------------------ FX: after-image arms, ground seal
    for side, sx in (("r", -1), ("l", 1)):
        for i in range(1, 4):
            g = m.bone(f"ghost_{side}{i}", (sx * 8.6, 33.0, 0), parent="chest", material="ghost")
            x0 = -11.1 if sx < 0 else 6.5
            g.add((x0 + 0.2, 19.0, -2.2), (4.2, 12.5, 4.4), ghost(RGOLD, DAWN_CORE))
            g.add((x0 - 0.3, 14.4, -2.7), (5.2, 4.6, 5.4), ghost(DAWN, hx("ffffff")))
    fx = m.bone("fx_ring", (0, 0.6, 0), parent="root", material="ghost")
    fx.add((-SEAL_R, 0.5, -SEAL_R), (2 * SEAL_R, 0.2, 2 * SEAL_R), clear(), ppu=2, faces=("up", "down"),
           decals={"up": d_seal(225), "down": d_seal(225)})
    return m


GHOST_BONES = [f"ghost_{s}{i}" for s in "rl" for i in (1, 2, 3)]
FX_BONES = ["fx_ring"] + GHOST_BONES


# --------------------------------------------------------------------------- props

def build_fragment() -> Model:
    """A tumbling cluster of broken pieces (about half a block across), the gold still glowing on their edges."""
    m = Model("geometry.astral.fragment", seed=19, ppu=4)
    m.bone("root", (0, 0, 0))
    spin = m.bone("spin", (0, 4, 0), parent="root")
    S, SD = chunk(), chunk(STONE_D, STONE, hx("5e574c"))
    PC = chunk(IVORY, IVORY_L, IVORY_D, rim=0.9)
    spin.add((-3.6, 2.6, -2.2), (3.6, 3.2, 3.2), S, pivot=(-1.8, 4.2, -0.6), rotation=(18, 28, 12))
    spin.add((0.4, 4.0, -1.4), (2.8, 2.6, 2.4), PC, pivot=(1.8, 5.3, -0.2), rotation=(-24, 12, 38))
    spin.add((-1.2, 0.6, 0.6), (2.6, 2.0, 2.8), SD, pivot=(0.1, 1.6, 2.0), rotation=(36, -22, 14))
    spin.add((1.4, 1.2, -3.0), (1.8, 1.8, 1.8), S, pivot=(2.3, 2.1, -2.1), rotation=(12, 44, 30))
    spin.add((-2.8, 5.8, 0.8), (1.6, 1.2, 2.0), PC, pivot=(-2.0, 6.4, 1.8), rotation=(-30, 20, -18))
    spin.add((2.6, 5.4, 1.6), (1.0, 1.0, 1.0), SD, pivot=(3.1, 5.9, 2.1), rotation=(40, 40, 0))
    spin.add((-0.5, 3.5, -0.5), (1.0, 1.0, 1.0), glowp(GOLD, GOLD_CORE))                      # the light that binds them
    return m


def block_texture(size: int = 16, seed: int = 9) -> Image.Image:
    """Mended stone: grey-cream stone broken into pieces and rejoined with bright gold seams. Tiles seamlessly."""
    rng = random.Random(seed)
    pts = [(rng.uniform(0, size), rng.uniform(0, size)) for _ in range(7)]
    tones = [rng.uniform(-0.10, 0.10) for _ in pts]
    img = Image.new("RGBA", (size, size))
    px = img.load()

    def cell(x: float, y: float):
        best = []
        for i, (cx, cy) in enumerate(pts):
            dx = min(abs(x - cx), size - abs(x - cx))
            dy = min(abs(y - cy), size - abs(y - cy))
            best.append((math.hypot(dx, dy), i))
        best.sort()
        return best[0][1], best[1][0] - best[0][0]

    for y in range(size):
        for x in range(size):
            i, margin = cell(x + 0.5, y + 0.5)
            right, _ = cell((x + 1.5) % size, y + 0.5)
            below, _ = cell(x + 0.5, (y + 1.5) % size)
            if right != i or below != i:                                   # a seam, one texel wide
                r = rng.random()
                col = GOLD_CORE if r < 0.22 else (GOLD_D if r > 0.9 else GOLD)
            else:
                col = shade(STONE, tones[i] + (rng.random() - 0.5) * 0.09)
                left, _ = cell((x - 0.5) % size, y + 0.5)
                above, _ = cell(x + 0.5, (y - 0.5) % size)
                if left != i or above != i:
                    col = shade(col, -0.2)                                  # the shadow under a seam
                elif rng.random() < 0.07:
                    col = shade(col, -0.16)
                elif rng.random() < 0.07:
                    col = shade(col, 0.12)
            px[x, y] = (col[0], col[1], col[2], 255)
    return img


if __name__ == "__main__":
    import sys
    from modelkit import contact_sheet, render
    out = sys.argv[1] if len(sys.argv) > 1 else "mender_preview.png"
    mdl = build()
    mdl.paint()
    print(mdl.stats())
    hide = lambda n: n in FX_BONES  # noqa: E731
    views = [(0, 8), (35, 14), (90, 8), (180, 8), (215, 14), (-35, 14)]
    ims = [render(mdl, yaw=y, pitch=p, size=420, hidden=hide) for y, p in views]
    contact_sheet(ims, 3, ["front", "3/4 left", "left side", "back", "3/4 back", "3/4 right"]).save(out)
    mdl.texture.save(out.replace(".png", "_atlas.png"))
    fr = build_fragment()
    fr.paint()
    print(fr.stats())
    props = [render(fr, yaw=35, pitch=30, size=420), render(fr, yaw=160, pitch=-10, size=420),
             block_texture().resize((420, 420), Image.NEAREST).convert("RGB")]
    contact_sheet(props, 3, ["fragment", "fragment", "mended stone"]).save(out.replace(".png", "_props.png"))
