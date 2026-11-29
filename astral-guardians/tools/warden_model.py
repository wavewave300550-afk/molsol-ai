"""
Guardian No.005 - VERNAL WARDEN: model + texture, and the three living things its abilities raise.

An original design: a calm, strong keeper of living wood. A body of pale birch with plates of
darker bark, the grain showing; joints bound in vine; thin veins of gold leaf running through
the panels like sap; a mantle of layered leaves and moss over the shoulders and down the left
of the back; a smooth carved mask with two warm gold slits for eyes, crowned with young
branches that carry a few blossoms; bare wooden hands with gold-leaf fingertips. Behind its
right shoulder floats a floral clock: twelve different flowers on a wreath around a gold hub.

The skeleton keeps the bone names of the other guardians so the shared animations apply; see
warden_anims.py. Extra bones: `fingers_[rl]` (the hands close), `petal_1`..`petal_12` (each
flower of the clock opens and closes on its own), `seedling` (the sprout it holds in its palm
while idle) and `fx_ring` (the ring of leaves and runes under the ultimate).
"""
from __future__ import annotations

import math
import random
from typing import Callable, Optional, Tuple

from modelkit import Canvas, FaceCtx, Model, Painter, RGBA, TRANSPARENT, glow, hx, mix, shade, with_alpha
from sentinel_model import clear, d_seq, ghost, glowp, mirror_bone

# --------------------------------------------------------------------------- palette
BIRCH, BIRCH_L, BIRCH_D = hx("f2dfb0"), hx("fff6d8"), hx("c4a470")
BARK, BARK_L, BARK_D = hx("624a33"), hx("86694a"), hx("3c2b1d")
VINE, VINE_L, VINE_D = hx("4f8f3a"), hx("83c65c"), hx("2e5c26")
LEAF, LEAF_L, LEAF_D = hx("6cc04a"), hx("aee472"), hx("3c8734")
MOSS, MOSS_L, MOSS_D = hx("5f9440"), hx("88b454"), hx("3d6a2c")
GOLD, GOLD_CORE, GOLD_D = hx("ffd24a"), hx("fff5bc"), hx("c68f1a")
PETAL_W, PETAL_P, PETAL_R = hx("fff7f2"), hx("ffc6d6"), hx("f08aa6")
STONE, STONE_L, STONE_D = hx("8f8f88"), hx("b4b4aa"), hx("5f5f5a")
THORN = hx("d9c49a")

CLOCK_C = (-5.0, 34.5, 9.5)       # the floral clock: centre of the dial
CLOCK_R = 7.2                     # radius at which its twelve flowers sit
SEAL_R = 20.0                     # radius of the ring of leaves and runes (units)
PETALS = [f"petal_{k}" for k in range(1, 13)]


# --------------------------------------------------------------------------- painters

def wood(base: RGBA = BIRCH, light: RGBA = BIRCH_L, dark: RGBA = BIRCH_D, lenticels: bool = True) -> Painter:
    """Pale living wood: round in section, the grain running along the limb; birch marks; rings on a cut end."""
    def p(f: FaceCtx) -> RGBA:
        if f.side:
            edge = abs(2 * f.u - 1) ** 1.8
            col = mix(light, base, 0.35 + 0.65 * edge) if edge < 0.6 else mix(base, dark, (edge - 0.6) / 0.4 * 0.7)
            col = shade(col, 0.05 - 0.12 * f.v)
            g = (f.x * 7 + f.cube_index * 3) % 5
            if g == 0:
                col = shade(col, -0.09)
            elif g == 3:
                col = shade(col, 0.06)
            if lenticels and f.w > 4 and (f.x * 3 + f.y * 5 + f.cube_index) % 23 < 2 and 0 < f.x < f.w - 1:
                col = mix(col, BARK_L, 0.45)                 # the dashes on birch bark
        else:
            r = math.hypot(f.x - (f.w - 1) / 2, f.y - (f.h - 1) / 2)
            col = shade(base, -0.1 if int(r) % 2 else 0.05)
            if f.face == "down":
                col = shade(col, -0.22)
        return shade(col, (f.rng.random() - 0.5) * 0.04)
    return p


def bark(base: RGBA = BARK, light: RGBA = BARK_L, dark: RGBA = BARK_D, moss: int = 0) -> Painter:
    """Plates of dark bark, furrowed; `moss` > 0 grows that many texels of moss down from the top edge."""
    def p(f: FaceCtx) -> RGBA:
        r = f.rng.random()
        if moss and (f.face == "up" or (f.side and f.y < moss - (f.x * 5 + f.cube_index) % 2)):
            return shade(MOSS_L if r < 0.3 else (MOSS_D if r > 0.78 else MOSS), (f.rng.random() - 0.5) * 0.1)
        col = shade(base, 0.08 - 0.2 * f.v)
        if f.side:
            k = (f.x + (f.y + f.cube_index) // 3) % 3
            if k == 0:
                col = mix(col, dark, 0.75)
            elif k == 1:
                col = mix(col, light, 0.35)
            if f.y == 0 and f.h > 3:
                col = mix(col, light, 0.5)
        elif f.face == "up":
            col = mix(col, light, 0.3)
        else:
            col = dark
        return shade(col, (r - 0.5) * 0.07)
    return p


def vine(base: RGBA = VINE, light: RGBA = VINE_L, dark: RGBA = VINE_D) -> Painter:
    """Turns of vine bound round a joint."""
    def p(f: FaceCtx) -> RGBA:
        k = (f.y * 2 + (f.x if f.side else f.x + f.y)) % 4
        col = (light, base, dark, base)[k]
        if (f.x * 5 + f.y * 3 + f.cube_index) % 13 == 0:
            col = LEAF_L
        if f.face == "down":
            col = shade(col, -0.25)
        return shade(col, (f.rng.random() - 0.5) * 0.06)
    return p


def leaves(palette: Tuple[RGBA, ...] = (LEAF, LEAF_L, MOSS, LEAF_D, LEAF, MOSS_L), row: int = 4) -> Painter:
    """Layered leaves: rows of small pointed leaves, each row overlapping the one below."""
    def p(f: FaceCtx) -> RGBA:
        r = f.rng.random()
        if not f.side:
            return shade(palette[(f.x + f.y) % len(palette)], -0.15 + (r - 0.5) * 0.08)
        rw = f.y // row
        xs = f.x + (rw % 2) * 2
        lx, ly = xs % 4, f.y % row
        col = palette[(xs // 4 * 3 + rw * 5 + f.cube_index) % len(palette)]
        if ly == row - 1 and lx in (0, 3):
            col = shade(LEAF_D, -0.4)                     # the gap between two leaf tips
        elif ly == 0:
            col = shade(col, -0.2)                         # shadow of the row above
        elif lx == 1:
            col = shade(col, 0.16)                         # midrib
        return shade(col, (r - 0.5) * 0.06)
    return p


def moss() -> Painter:
    def p(f: FaceCtx) -> RGBA:
        r = f.rng.random()
        col = MOSS_L if r < 0.3 else (MOSS_D if r > 0.78 else MOSS)
        return shade(col, (f.rng.random() - 0.5) * 0.1 - (0.2 if f.face == "down" else 0.0))
    return p


def rock() -> Painter:
    """What a sproutling is made of: the block it woke from."""
    def p(f: FaceCtx) -> RGBA:
        r = f.rng.random()
        col = shade(STONE, 0.1 - 0.22 * f.v + (r - 0.5) * 0.12)
        if r < 0.07:
            col = STONE_D
        elif r > 0.94:
            col = STONE_L
        if f.face == "up":
            col = shade(col, 0.12)
        elif f.face == "down":
            col = shade(col, -0.25)
        if min(f.w, f.h) > 4 and (f.x == 0 or f.y == 0):
            col = shade(col, 0.15)
        return col
    return p


def stem(base: RGBA = hx("3f6a2e"), light: RGBA = hx("5f9440"), dark: RGBA = hx("2a4720")) -> Painter:
    def p(f: FaceCtx) -> RGBA:
        col = light if f.x == 0 else (dark if f.x == f.w - 1 else base)
        if f.side and f.y % 5 == 3:
            col = shade(col, -0.18)
        return shade(col, (f.rng.random() - 0.5) * 0.08)
    return p


def leaf_blade(base: RGBA = LEAF, light: RGBA = LEAF_L, dark: RGBA = LEAF_D, along: str = "x") -> Painter:
    """One flat leaf: a lighter midrib along its length, darker towards the edge."""
    def p(f: FaceCtx) -> RGBA:
        if f.face in ("up", "down"):
            across = f.v if along == "x" else f.u
            col = light if abs(across - 0.5) < 0.5 / max(2, (f.h if along == "x" else f.w)) + 0.08 else base
            if f.edge:
                col = dark
            return shade(col, -0.2 if f.face == "down" else 0.0)
        return dark
    return p


# --------------------------------------------------------------------------- decals

def _vein(cv: Canvas, rng: random.Random, x: float, y: float, heading: float, length: float,
          branch: float = 0.16, depth: int = 0) -> None:
    """A vein of gold leaf: it wanders like sap finding its way, and forks."""
    while length > 0:
        if not (0 <= round(x) < cv.w and 0 <= round(y) < cv.h):
            return
        cv.set(int(round(x)), int(round(y)), glow(GOLD_CORE if rng.random() < 0.2 else GOLD, 0.95))
        heading += rng.uniform(-22, 22)
        x += math.cos(math.radians(heading))
        y += math.sin(math.radians(heading))
        length -= 1
        if depth < 2 and rng.random() < branch:
            _vein(cv, rng, x, y, heading + rng.choice((-1, 1)) * rng.uniform(28, 55), length * 0.6, branch, depth + 1)


def d_veins(seed: int, n: int = 1, origin: str = "bottom", reach: float = 0.8) -> Callable[[Canvas], None]:
    """n sap lines rising from the bottom edge (or falling from the top, or spreading from the centre)."""
    def d(cv: Canvas) -> None:
        rng = random.Random(seed)
        w, h = cv.w, cv.h
        for k in range(n):
            if origin == "centre":
                hd = k * 360.0 / n + rng.uniform(-20, 20)
                _vein(cv, rng, w / 2 + math.cos(math.radians(hd)) * 2.5, h / 2 + math.sin(math.radians(hd)) * 2.5, hd, max(w, h) * reach * 0.6)
            else:
                x = (k + 0.5 + rng.uniform(-0.3, 0.3)) * w / n
                if origin == "bottom":
                    _vein(cv, rng, x, h - 1, 270 + rng.uniform(-15, 15), h * reach)
                else:
                    _vein(cv, rng, x, 0, 90 + rng.uniform(-15, 15), h * reach)
    return d


def d_mask(cv: Canvas) -> None:
    """The face: a smooth carved mask. Two warm gold slits, the line of a brow and nose, a gold-leaf bud on the forehead."""
    w, h = cv.w, cv.h
    cx = w // 2
    ey = int(h * 0.46)
    for s in (-1, 1):
        xi = cx + (1 if s > 0 else -2)                    # inner end of the slit
        for i in range(3):
            cv.set(xi + s * i, ey + (1 if i == 2 else 0), glow(GOLD_CORE if i == 1 else GOLD))
        cv.set(xi, ey + 1, glow(GOLD_D, 0.7))
        for i in range(4):                                # the carved brow, falling away to the temple
            cv.set(xi + s * i, ey - 2 + (1 if i == 3 else 0), BIRCH_D)
    cv.vline(cx - 1, ey - 1, int(h * 0.72), BIRCH_L)
    cv.vline(cx, ey - 1, int(h * 0.72), BIRCH_D)
    cv.hline(cx - 1, cx, int(h * 0.84), BIRCH_D)
    for x, y in ((cx - 1, 2), (cx, 2), (cx - 1, 1), (cx, 1), (cx, 0)):   # the bud
        cv.set(x, y, glow(GOLD if (x + y) % 2 else GOLD_CORE))
    cv.set(cx - 1, 3, BIRCH_D)
    cv.set(cx, 3, BIRCH_D)
    cv.vline(0, 1, h - 2, shade(BIRCH, -0.12))
    cv.vline(w - 1, 1, h - 2, shade(BIRCH_D, -0.05))


def d_leaf_emblem(col: RGBA = GOLD, core: RGBA = GOLD_CORE) -> Callable[[Canvas], None]:
    """A single leaf of gold: the Warden's mark."""
    def d(cv: Canvas) -> None:
        w, h = cv.w, cv.h
        for y in range(1, h - 1):
            t = (y - 1) / max(1, h - 3)
            half = (w / 2 - 1) * math.sin(math.pi * min(1.0, 0.12 + t * 0.88)) ** 0.75
            for x in range(w):
                dx = abs(x + 0.5 - w / 2)
                if dx <= half:
                    cv.set(x, y, glow(GOLD_D if dx < 0.6 else (core if dx < half - 1 else col), 0.95))
        cv.set(w // 2, h - 1, glow(GOLD_D, 0.9))
    return d


def d_blossom(col: RGBA = PETAL_W, tip: RGBA = PETAL_P) -> Callable[[Canvas], None]:
    def d(cv: Canvas) -> None:
        w, h = cv.w, cv.h
        for y in range(h):
            for x in range(w):
                edge = x in (0, w - 1) or y in (0, h - 1)
                cv.set(x, y, tip if edge else col)
        cv.set((w - 1) // 2, (h - 1) // 2, glow(GOLD))
        if w > 2 and h > 2:
            cv.set(w // 2, h // 2, glow(GOLD_CORE))
    return d


def d_fingers(cv: Canvas) -> None:
    """Bare wooden fingers, their tips dipped in gold leaf."""
    for i in range(1, 4):
        cv.vline(int(i * cv.w / 4), 0, cv.h - 1, BIRCH_D)
    for x in range(cv.w):
        if x % max(1, cv.w // 4) != 0 or x == 0:
            cv.set(x, cv.h - 1, glow(GOLD_CORE))
            cv.set(x, cv.h - 2, glow(GOLD, 0.95))


def d_palm(cv: Canvas) -> None:
    """The palm that gives life: a gold leaf pressed into it."""
    cx, cy = cv.w // 2, cv.h // 2
    for x, y in ((cx, cy - 2), (cx - 1, cy - 1), (cx, cy - 1), (cx + 1, cy - 1), (cx - 1, cy), (cx, cy), (cx + 1, cy),
                 (cx, cy + 1), (cx, cy + 2)):
        cv.set(x, y, glow(GOLD_CORE if x == cx else GOLD))


def d_leaf_hem(cv: Canvas) -> None:
    """Cut the lower edge into leaf tips (alpha cut-outs)."""
    for x in range(cv.w):
        for k in range((3, 1, 0, 2)[x % 4]):
            cv.set(x, cv.h - 1 - k, TRANSPARENT)


def d_flower(n: int, amp: float, col: RGBA, tip: RGBA, centre: RGBA = GOLD, power: float = 1.0,
             lit: bool = False) -> Callable[[Canvas], None]:
    """A flower seen face on: n petals (0 = a round, many-layered rose) and a gold eye; all else cut out."""
    def d(cv: Canvas) -> None:
        w, h = cv.w, cv.h
        cx, cy = w / 2, h / 2
        R = min(w, h) / 2 - 0.2
        for y in range(h):
            for x in range(w):
                dx, dy = x + 0.5 - cx, y + 0.5 - cy
                r, th = math.hypot(dx, dy), math.atan2(dy, dx)
                lobe = abs(math.cos(n * th / 2 + 0.3)) ** power if n else 1.0
                rr = R * ((1 - amp) + amp * lobe)
                if r > rr:
                    cv.set(x, y, TRANSPARENT)
                    continue
                c = mix(col, tip, (r / max(0.1, rr)) ** 1.5)
                if n == 0 and int(r * 1.1 + th * 0.5) % 2:
                    c = shade(c, -0.14)
                elif n and lobe < 0.35:
                    c = shade(c, -0.16)
                cv.set(x, y, glow(c, 0.6) if lit else c)
        cv.disc(cx, cy, 1.7, glow(centre))
        cv.set(int(cx - 0.5), int(cy - 0.5), glow(GOLD_CORE))
    return d


FLOWERS = (                                               # one for every hour, twelve o'clock first
    (6, 0.45, GOLD_CORE, GOLD, hx("fff8d8"), 1.0, True),            # the gold flower at the top of the dial
    (5, 0.42, PETAL_W, PETAL_P, GOLD, 1.0, False),                  # cherry
    (4, 0.38, hx("9fd4f2"), hx("5fa6dc"), GOLD_CORE, 1.0, False),   # forget-me-not
    (8, 0.5, hx("ffd0e0"), hx("f07aa8"), GOLD, 1.6, False),         # cosmos
    (3, 0.5, hx("c9a2f2"), hx("8a5fd0"), GOLD, 0.8, False),         # trillium
    (5, 0.45, hx("ffc09a"), hx("f2784e"), GOLD_CORE, 1.0, False),   # coral
    (0, 0.0, hx("f58ea4"), hx("c8496e"), GOLD, 1.0, False),         # a rose
    (6, 0.42, hx("e6c8ff"), hx("b48ae6"), GOLD, 1.0, False),        # lilac
    (4, 0.34, PETAL_W, hx("e2efd0"), hx("a8e06a"), 0.7, False),     # dogwood
    (5, 0.6, hx("ff9ad0"), hx("d84a9a"), GOLD_CORE, 2.0, False),    # a magenta star
    (12, 0.55, hx("fff2a0"), hx("ffc630"), hx("b4741c"), 1.6, False),   # a little sun
    (3, 0.3, hx("fff6dc"), hx("ffe08a"), GOLD, 0.6, False),         # a cream bell
)


def d_wreath(cv: Canvas) -> None:
    """The rim of the floral clock: two twisted withies with small leaves; everything else is cut out."""
    w, h = cv.w, cv.h
    cx, cy = w / 2, h / 2
    r0 = CLOCK_R * 2                                       # texels (the plane is 2 px per unit)
    for y in range(h):
        for x in range(w):
            dx, dy = x + 0.5 - cx, y + 0.5 - cy
            r, th = math.hypot(dx, dy), math.degrees(math.atan2(dy, dx)) % 360
            wob = math.sin(math.radians(th * 6)) * 0.9
            col = TRANSPARENT
            if abs(r - r0 - wob) < 1.0:
                col = BARK_L if int(th / 7) % 2 else BARK
            elif abs(r - r0 + wob) < 1.0:
                col = VINE_L if int(th / 9) % 2 else VINE
            elif abs(r - r0) < 3.2 and int(th + 4) % 15 in (5, 6, 7, 8, 9) and abs(abs(r - r0) - 2.1) < 1.1:
                col = LEAF_L if r > r0 else LEAF
            cv.set(x, y, col)


def d_grove(alpha: int) -> Callable[[Canvas], None]:
    """The ring under the ultimate: a wreath of leaves around a circle of gold runes (blend material)."""
    def d(cv: Canvas) -> None:
        rng = random.Random(505)
        w, h = cv.w, cv.h
        cx, cy = w / 2, h / 2
        r = min(w, h) / 2 - 1
        for y in range(h):
            for x in range(w):
                cv.set(x, y, TRANSPARENT)
        gold, core = with_alpha(GOLD, alpha), with_alpha(GOLD_CORE, min(255, alpha + 30))
        cv.disc(cx, cy, r, with_alpha(hx("8fd45a"), max(12, alpha // 8)))
        n = 22                                             # the wreath: leaves laid nose to tail round the rim
        for k in range(n):
            a0 = k * 360.0 / n
            col = with_alpha((LEAF, LEAF_L, MOSS_L, LEAF)[k % 4], alpha)
            rib = with_alpha(LEAF_D, alpha)
            for i in range(-7, 8):
                t = i / 7.0
                half = 2.3 * (1 - t * t) ** 0.8
                for j in range(-3, 4):
                    if abs(j) <= half:
                        aa = math.radians(a0 + t * 6.6)
                        rr = r - 3.4 + j * 0.9 + t * 1.2
                        cv.set(int(cx + math.sin(aa) * rr), int(cy - math.cos(aa) * rr), rib if j == 0 else col)
        cv.ring(cx, cy, r - 8.6, r - 7.8, gold)
        cv.ring(cx, cy, r - 14.6, r - 14.0, gold)
        for k in range(24):                                # runes: each a few strokes between the two gold circles
            a0 = k * 15.0
            for _ in range(rng.randint(2, 3)):
                da, dr = rng.uniform(-3.5, 3.5), rng.uniform(-2.0, 2.0)
                da2, dr2 = da + rng.choice((0.0, rng.uniform(-3, 3))), dr + rng.choice((rng.uniform(-3, 3), 0.0))
                for i in range(8):
                    t = i / 7
                    aa = math.radians(a0 + da + (da2 - da) * t)
                    rr = max(r - 13.4, min(r - 9.4, r - 11.4 + dr + (dr2 - dr) * t))
                    cv.set(int(cx + math.sin(aa) * rr), int(cy - math.cos(aa) * rr), core if k % 6 == 0 else gold)
        for k in range(12):                                # twelve petals around the middle, one for each hour
            a = math.radians(k * 30)
            for i in range(5, 12):
                half = 1.6 * math.sin(math.pi * (i - 5) / 7)
                for j in range(-2, 3):
                    if abs(j) <= half:
                        px = cx + math.sin(a) * i + math.cos(a) * j
                        py = cy - math.cos(a) * i + math.sin(a) * j
                        cv.set(int(px), int(py), with_alpha(PETAL_P if k % 2 else PETAL_W, alpha))
        cv.disc(cx, cy, 3.2, core)
        cv.disc(cx, cy, 1.6, gold)
    return d


# --------------------------------------------------------------------------- the guardian

def _twig(bone, start, length: float, thick: float, rx: float, rz: float, mat: Painter):
    """A straight piece of branch from `start`, leaning rx (positive = forwards) and rz (positive = to its left).
    Returns the far end, so that pieces can be chained."""
    x, y, z = start
    bone.add((x - thick / 2, y, z - thick / 2), (thick, length, thick), mat, pivot=(x, y, z), rotation=(rx, 0, rz))
    crx, srx = math.cos(math.radians(rx)), math.sin(math.radians(rx))
    return (x + length * crx * math.sin(math.radians(rz)), y + length * crx * math.cos(math.radians(rz)), z - length * srx)


def build() -> Model:
    m = Model("geometry.astral.vernal_warden", seed=83, ppu=2)
    W = wood()
    WD = wood(hx("e2cb98"), hx("f6e8c0"), hx("b0915e"))
    BK = bark()
    BM = bark(moss=2)
    V = vine()
    LV = leaves()
    LV2 = leaves((LEAF_L, LEAF, MOSS_L, LEAF, LEAF_L, MOSS))
    MS = moss()
    GL = glowp(GOLD, GOLD_CORE)

    root = m.bone("root", (0, 0, 0))
    root.locator("feet", (0, 0.5, 0))
    body = m.bone("body", (0, 19, 0), parent="root")
    body.locator("core", (0, 26, 0))

    # ------------------------------------------------------------------ hips, vine belt, skirts of leaves
    hips = m.bone("hips", (0, 20, 0), parent="body")
    hips.add((-4.5, 18.4, -2.8), (9.0, 3.4, 5.6), BK)
    hips.add((-5.0, 20.8, -3.1), (10.0, 1.4, 6.2), V)
    hips.add((-1.1, 20.3, -3.9), (2.2, 2.2, 0.9), wood(PETAL_W, hx("ffffff"), PETAL_P, lenticels=False), decals={"north": d_blossom()})
    hips.add((-1.8, 16.8, -2.9), (3.6, 1.8, 5.4), WD)
    tf = m.bone("tasset_f", (0, 20.6, -3.2), parent="hips", rotation=(-5, 0, 0))
    tf.add((-2.6, 10.6, -3.6), (5.2, 10.0, 0.6), LV, decals={"north": d_leaf_hem, "south": d_leaf_hem})
    tf.add((-2.0, 14.8, -4.0), (4.0, 5.8, 0.5), LV2, decals={"north": d_leaf_hem, "south": d_leaf_hem})
    tb = m.bone("tasset_b", (0, 20.6, 3.2), parent="hips", rotation=(7, 0, 0))
    tb.add((-3.4, 11.4, 2.9), (6.8, 9.2, 0.6), LV, decals={"north": d_leaf_hem, "south": d_leaf_hem})
    tr = m.bone("tasset_r", (-4.9, 21.0, 0), parent="hips", rotation=(0, 0, -7))
    tr.add((-5.9, 13.8, -2.7), (1.0, 7.2, 5.4), BM, decals={"east": d_veins(11, 2)})
    tr.add((-6.2, 13.0, -1.4), (0.8, 1.6, 2.8), WD)
    mirror_bone(m, "tasset_r", "tasset_l", "hips")

    # ------------------------------------------------------------------ legs: birch thighs, bark greaves, root feet
    leg = m.bone("leg_r", (-2.8, 19, 0), parent="hips")
    leg.add((-5.2, 10.0, -2.5), (4.8, 9.2, 5.0), W, decals={"east": d_veins(21, 1)})
    leg.add((-5.0, 12.0, -3.1), (4.4, 5.6, 0.8), BK, decals={"north": d_veins(22, 1)})
    shin = m.bone("shin_r", (-2.8, 10, 0), parent="leg_r")
    shin.add((-5.4, 8.6, -2.8), (5.2, 1.8, 5.6), V)                                            # the knee, bound
    shin.add((-4.4, 8.2, -3.6), (3.2, 2.6, 1.2), BK)
    shin.add((-5.2, 3.4, -2.6), (4.8, 5.4, 5.2), W, decals={"east": d_veins(32, 1), "west": d_veins(33, 1), "south": d_veins(34, 2)})
    shin.add((-4.8, 3.2, -3.2), (4.0, 5.2, 0.8), BK, decals={"north": d_veins(31, 2)})           # shin-guard of bark
    shin.add((-5.4, 2.4, -2.8), (5.2, 1.3, 5.6), V)                                            # the ankle
    foot = m.bone("foot_r", (-2.8, 2.6, 0), parent="shin_r")
    foot.add((-5.0, 0.0, -4.0), (4.4, 2.4, 6.6), W)
    foot.add((-5.1, 0.0, -5.6), (1.9, 1.5, 1.8), BK)                                           # root toes
    foot.add((-2.7, 0.0, -5.3), (1.9, 1.3, 1.5), BK)
    foot.add((-3.7, 0.0, 2.4), (1.8, 1.3, 1.3), BK)
    foot.locator("sole_r", (-2.8, 0.2, -3.0))
    mirror_bone(m, "leg_r", "leg_l", "hips")
    mirror_bone(m, "shin_r", "shin_l", "leg_l")
    mirror_bone(m, "foot_r", "foot_l", "shin_l")

    # ------------------------------------------------------------------ torso and chest
    torso = m.bone("torso", (0, 22, 0), parent="body")
    torso.add((-4.3, 22.4, -2.7), (8.6, 6.0, 5.4), W, decals={"north": d_veins(41, 3), "south": d_veins(42, 2)})
    torso.add((-4.6, 24.8, -3.0), (9.2, 1.1, 6.0), V)
    torso.add((-4.6, 22.1, -3.0), (9.2, 1.2, 6.0), V)

    chest = m.bone("chest", (0, 27, 0), parent="torso")
    chest.add((-6.2, 28.0, -3.3), (12.4, 6.4, 6.6), W,
              decals={"north": d_veins(51, 6, "centre"), "east": d_veins(52, 2), "west": d_veins(53, 2)})
    chest.add((-6.4, 27.6, -3.6), (12.8, 1.6, 7.2), BK)                                        # lower ribs of bark
    chest.add((-1.9, 29.4, -4.1), (3.8, 4.2, 0.9), BK, decals={"north": d_leaf_emblem()})      # the gold leaf
    chest.add((-1.8, 34.4, -1.8), (3.6, 2.0, 3.6), WD)                                         # neck
    chest.add((-7.2, 32.4, -3.7), (14.4, 2.4, 7.6), LV)                                        # the mantle over the shoulders
    chest.add((-5.4, 31.2, -4.1), (10.8, 2.0, 0.6), LV2, decals={"north": d_leaf_hem, "south": d_leaf_hem})
    chest.add((-4.6, 34.6, -3.2), (9.2, 1.0, 6.6), MS)                                         # a collar of moss
    chest.add((-5.2, 28.6, 3.1), (10.4, 5.2, 0.8), BM, decals={"south": d_veins(54, 4)})       # back plate
    chest.locator("chest_core", (0, 31.4, -5.2))
    chest.locator("back", (0, 31, 5))

    # ------------------------------------------------------------------ head: carved mask, bark cowl, a crown of young branches
    head = m.bone("head", (0, 35.5, 0), parent="chest")
    head.add((-3.4, 36.0, -3.4), (6.8, 7.0, 6.8), WD)
    head.add((-3.0, 36.1, -4.0), (6.0, 7.0, 0.7), wood(BIRCH, BIRCH_L, BIRCH_D, lenticels=False), decals={"north": d_mask})
    head.add((-3.8, 42.4, -4.0), (7.6, 1.3, 7.7), BM)                                          # the brow of the cowl
    head.add((-3.7, 36.4, 3.2), (7.4, 6.2, 0.9), LV, decals={"south": d_leaf_hem, "north": d_leaf_hem})   # leaves down the nape
    head.add((-4.0, 38.4, -2.4), (0.7, 3.8, 5.8), BK)                                          # cheek plates
    head.add((3.3, 38.4, -2.4), (0.7, 3.8, 5.8), BK)
    blossom = wood(PETAL_W, hx("ffffff"), PETAL_P, lenticels=False)
    bl = {f: d_blossom() for f in ("north", "south", "east", "west", "up")}
    bl_pink = {f: d_blossom(PETAL_P, PETAL_R) for f in ("north", "south", "east", "west", "up")}
    # right branch: a beam, a fork back towards the middle, a tine forwards
    e = _twig(head, (-2.5, 43.4, 0.2), 4.6, 0.9, -6, -26, WD)
    e2 = _twig(head, e, 3.4, 0.7, -4, 10, WD)
    _twig(head, e, 2.2, 0.6, 6, -58, WD)
    f1 = _twig(head, (-3.6, 45.6, 0.0), 2.6, 0.6, 52, -18, WD)
    head.add((e2[0] - 0.7, e2[1] - 0.2, e2[2] - 0.7), (1.4, 1.4, 1.4), blossom, decals=bl)
    head.add((f1[0] - 0.6, f1[1] - 0.3, f1[2] - 0.7), (1.2, 1.2, 1.2), blossom, decals=bl_pink)
    head.add((e[0] - 2.4, e[1] + 0.9, e[2] - 0.5), (1.6, 0.3, 1.0), leaf_blade())
    # left branch: taller, forked twice - they did not grow as a pair
    e = _twig(head, (2.5, 43.4, 0.4), 5.4, 0.9, -10, 20, WD)
    e2 = _twig(head, e, 2.8, 0.7, 0, 44, WD)
    e3 = _twig(head, e, 3.0, 0.6, -8, -14, WD)
    _twig(head, (3.3, 45.4, 0.2), 2.2, 0.6, 46, 26, WD)
    head.add((e3[0] - 0.7, e3[1] - 0.2, e3[2] - 0.7), (1.4, 1.4, 1.4), blossom, decals=bl_pink)
    head.add((e2[0] - 0.2, e2[1] - 0.1, e2[2] - 0.5), (1.6, 0.3, 1.0), leaf_blade())
    head.add((e[0] + 0.3, e[1] - 1.4, e[2] + 0.2), (1.5, 0.3, 1.0), leaf_blade(LEAF_L, hx("d2f29a"), LEAF))
    head.locator("head", (0, 39.5, -3.8))

    # ------------------------------------------------------------------ arms: bark shoulder, birch arm, vine at elbow and wrist
    arm = m.bone("arm_r", (-8.6, 33.0, 0), parent="chest")
    arm.add((-11.0, 30.2, -2.4), (4.6, 4.0, 4.8), BM)
    arm.add((-10.8, 25.8, -2.1), (4.2, 4.8, 4.2), W, decals={"east": d_veins(61, 1)})
    fore = m.bone("forearm_r", (-8.8, 26.0, 0), parent="arm_r")
    fore.add((-11.3, 24.6, -2.6), (5.0, 1.6, 5.2), V)
    fore.add((-11.2, 20.6, -2.5), (4.8, 4.0, 5.0), BK, decals={"east": d_veins(62, 2), "north": d_veins(63, 1), "south": d_veins(64, 1)})
    fore.add((-11.0, 19.3, -2.3), (4.4, 1.3, 4.6), V)
    hand = m.bone("hand_r", (-8.8, 19.4, 0), parent="forearm_r")
    hand.add((-11.0, 16.6, -1.2), (4.4, 2.8, 2.4), W, decals={"south": d_palm})
    hand.add((-6.6, 16.0, -0.2), (0.9, 2.6, 1.5), W, decals={f: (lambda cv: cv.rect(0, cv.h - 2, cv.w, 2, glow(GOLD))) for f in ("north", "south", "west")})
    hand.locator("fist_r", (-8.8, 14.0, 0))
    fingers = m.bone("fingers_r", (-8.8, 16.6, 0.5), parent="hand_r")
    fingers.add((-11.0, 13.4, -1.0), (4.4, 3.2, 1.7), W, decals={"north": d_fingers, "south": d_fingers})
    mirror_bone(m, "arm_r", "arm_l", "chest")
    mirror_bone(m, "forearm_r", "forearm_l", "arm_l")
    mirror_bone(m, "hand_r", "hand_l", "forearm_l")
    mirror_bone(m, "fingers_r", "fingers_l", "hand_l")
    fore.add((-11.9, 21.6, -0.8), (0.4, 2.4, 1.6), leaf_blade(along="y"))                       # a leaf has taken on the right bracer

    # the seedling it holds while idle: it grows out of the palm (which faces backwards in the bind pose)
    sd = m.bone("seedling", (-8.8, 17.9, 1.2), parent="hand_r")
    sd.add((-9.8, 16.9, 1.1), (2.0, 2.0, 0.5), MS)
    sd.add((-9.05, 17.65, 1.5), (0.5, 0.5, 3.0), stem())
    young = leaf_blade(LEAF_L, hx("d2f29a"), LEAF)
    sd.add((-10.9, 17.75, 3.9), (2.0, 0.3, 1.3), young, pivot=(-8.9, 17.9, 4.5), rotation=(0, -22, 0))
    sd.add((-8.7, 17.75, 3.9), (2.0, 0.3, 1.3), young, pivot=(-8.7, 17.9, 4.5), rotation=(0, 22, 0))
    sd.add((-9.15, 17.55, 4.4), (0.7, 0.7, 0.7), GL)                                             # the bud, already lit

    pa = m.bone("pauldron_r", (-8.0, 34.2, 0), parent="chest", rotation=(0, 0, -16))
    pa.add((-12.8, 33.8, -3.2), (5.8, 1.6, 6.4), BM, decals={"north": d_veins(71, 1, "top")})
    pa.add((-12.4, 32.4, -2.8), (4.8, 1.5, 5.6), BK)
    pa.add((-13.4, 33.4, -3.5), (0.8, 1.2, 7.0), WD)
    pa.add((-11.6, 35.3, -0.4), (1.8, 0.3, 1.1), leaf_blade(), pivot=(-10.6, 35.4, 0.1), rotation=(0, 0, 28))   # a sprig
    mirror_bone(m, "pauldron_r", "pauldron_l", "chest")

    # ------------------------------------------------------------------ the mantle: a trailer of vine (right), a half-cape of leaves (left)
    c1 = m.bone("cape_r1", (-3.6, 33.8, 4.2), parent="chest", rotation=(9, 0, 4))
    c1.add((-4.8, 26.8, 4.0), (2.4, 7.2, 0.5), V)
    c2 = m.bone("cape_r2", (-3.6, 26.8, 4.2), parent="cape_r1", rotation=(6, 0, 0))
    c2.add((-4.9, 20.6, 4.0), (2.6, 6.2, 0.5), V)
    c3 = m.bone("cape_r3", (-3.6, 20.6, 4.2), parent="cape_r2", rotation=(5, 0, 0))
    c3.add((-5.1, 15.4, 4.0), (3.0, 5.2, 0.5), LV2, decals={"south": d_leaf_hem, "north": d_leaf_hem})
    l1 = m.bone("cape_l1", (4.6, 33.8, 4.2), parent="chest", rotation=(9, 0, -4))
    l1.add((0.8, 25.8, 4.0), (7.6, 8.2, 0.5), LV)
    l1.add((0.4, 28.6, 4.5), (8.4, 5.6, 0.5), LV2, decals={"south": d_leaf_hem, "north": d_leaf_hem})   # an upper layer
    l2 = m.bone("cape_l2", (4.6, 25.8, 4.2), parent="cape_l1", rotation=(6, 0, 0))
    l2.add((0.6, 17.8, 4.0), (8.0, 8.0, 0.5), LV)
    l3 = m.bone("cape_l3", (4.6, 17.8, 4.2), parent="cape_l2", rotation=(5, 0, 0))
    l3.add((0.4, 10.6, 4.0), (8.4, 7.2, 0.5), LV, decals={"south": d_leaf_hem, "north": d_leaf_hem})

    # ------------------------------------------------------------------ the floral clock
    cx, cy, cz = CLOCK_C
    halo = m.bone("halo", CLOCK_C, parent="chest")
    halo.locator("halo", CLOCK_C)
    hub = d_flower(8, 0.3, GOLD_CORE, GOLD, hx("fffbe0"), lit=True)
    halo.add((cx - 2.25, cy - 2.25, cz - 0.5), (4.5, 4.5, 1.0), clear(), ppu=4, faces=("north", "south"), decals={"north": hub, "south": hub})
    halo.add((cx - 0.7, cy - 0.7, cz - 0.8), (1.4, 1.4, 1.6), GL)                               # the hub
    hand = d_seq(lambda cv: cv.rect(0, 0, cv.w, cv.h, TRANSPARENT), d_leaf_emblem())
    halo.add((cx - 1.0, cy + 1.6, cz - 0.75), (2.0, 4.0, 1.5), clear(), ppu=4, faces=("north", "south"),
             decals={"north": hand, "south": hand})                                              # one hand: a gold leaf, standing at twelve
    ring = m.bone("halo_ring", CLOCK_C, parent="halo")
    half = CLOCK_R + 1.6
    ring.add((cx - half, cy - half, cz - 0.1), (2 * half, 2 * half, 0.2), clear(), faces=("north", "south"),
             decals={"north": d_wreath, "south": d_wreath})
    for k, spec in enumerate(FLOWERS):
        a = math.radians(k * 30)
        px, py = cx + math.sin(a) * CLOCK_R, cy + math.cos(a) * CLOCK_R
        pb = m.bone(PETALS[k], (px, py, cz), parent="halo_ring")
        dec = d_flower(*spec[:5], power=spec[5], lit=spec[6])
        pb.add((px - 2.125, py - 2.125, cz - 0.35), (4.25, 4.25, 0.7), clear(), ppu=4, faces=("north", "south"),
               decals={"north": dec, "south": dec})

    # ------------------------------------------------------------------ FX: after-image arms, ring of leaves and runes
    for side, sx in (("r", -1), ("l", 1)):
        for i in range(1, 4):
            g = m.bone(f"ghost_{side}{i}", (sx * 8.6, 33.0, 0), parent="chest", material="ghost")
            x0 = -11.1 if sx < 0 else 6.5
            g.add((x0 + 0.2, 19.0, -2.2), (4.2, 12.5, 4.4), ghost(hx("a8d84a"), GOLD_CORE))
            g.add((x0, 13.6, -2.4), (4.6, 5.4, 4.8), ghost(GOLD, hx("ffffff")))
    fx = m.bone("fx_ring", (0, 0.6, 0), parent="root", material="ghost")
    fx.add((-SEAL_R, 0.5, -SEAL_R), (2 * SEAL_R, 0.2, 2 * SEAL_R), clear(), ppu=2, faces=("up", "down"),
           decals={"up": d_grove(225), "down": d_grove(225)})
    return m


GHOST_BONES = [f"ghost_{s}{i}" for s in "rl" for i in (1, 2, 3)]
FX_BONES = ["fx_ring"] + GHOST_BONES + ["seedling"]      # `seedling` only shows in the idle pose


# --------------------------------------------------------------------------- props

def build_sproutling() -> Model:
    """Sproutling: a small four-legged thing, visibly made of the block it woke from - stone bound in roots,
    moss on its back, root legs, a leaf for a tail, two gold eyes. About 0.6 block long and 0.45 tall."""
    m = Model("geometry.astral.sproutling", seed=29, ppu=4)
    m.bone("root", (0, 0, 0))
    R, RT, MS = rock(), bark(hx("7a5c3c"), hx("9c7a52"), hx("4a3524")), moss()
    body = m.bone("body", (0, 3.4, 0), parent="root")
    body.add((-2.6, 2.4, -2.6), (5.2, 3.4, 5.8), R)
    body.add((-2.8, 5.6, -2.8), (5.6, 0.9, 6.2), MS)                                           # the mossy back
    body.add((-2.0, 6.4, -1.4), (2.6, 0.5, 3.0), MS)
    body.add((-2.9, 3.6, -1.6), (0.5, 0.8, 4.6), RT)                                           # roots holding it together
    body.add((2.4, 3.0, -2.2), (0.5, 0.8, 4.0), RT)
    body.add((-0.4, 2.1, -2.4), (0.8, 0.5, 5.4), RT)
    head = m.bone("head", (0, 4.4, -2.6), parent="body")
    eyes = lambda cv: (cv.rect(2, cv.h // 2 - 1, 2, 2, glow(GOLD)), cv.rect(cv.w - 4, cv.h // 2 - 1, 2, 2, glow(GOLD)),  # noqa: E731
                       cv.set(2, cv.h // 2 - 1, glow(GOLD_CORE)), cv.set(cv.w - 4, cv.h // 2 - 1, glow(GOLD_CORE)))
    head.add((-1.8, 3.2, -4.8), (3.6, 2.8, 2.4), R, decals={"north": eyes})
    head.add((-1.9, 5.8, -4.6), (3.8, 0.5, 2.2), MS)
    head.add((-0.2, 6.2, -3.8), (0.4, 1.3, 0.4), stem())                                       # a sprout on its head
    head.add((-1.3, 7.3, -4.1), (1.3, 0.3, 0.9), leaf_blade(LEAF_L, hx("d2f29a"), LEAF), pivot=(-0.1, 7.4, -3.6), rotation=(0, 0, -22))
    head.add((0.0, 7.3, -4.1), (1.3, 0.3, 0.9), leaf_blade(LEAF_L, hx("d2f29a"), LEAF), pivot=(0.1, 7.4, -3.6), rotation=(0, 0, 22))
    for name, sx, sz in (("leg_fr", -1, -1), ("leg_fl", 1, -1), ("leg_br", -1, 1), ("leg_bl", 1, 1)):
        x, z = sx * 1.9, (-1.7 if sz < 0 else 2.2)
        lg = m.bone(name, (x, 2.6, z), parent="body")
        lg.add((x - 0.7, 0.0, z - 0.7), (1.4, 2.6, 1.4), RT)
        lg.add((x - 0.9, 0.0, z - 1.1), (1.8, 0.6, 1.0), RT)                                    # a root toe
    tail = m.bone("tail", (0, 5.0, 3.2), parent="body")
    tail.add((-0.2, 4.8, 3.0), (0.4, 0.4, 1.2), stem())
    tail.add((-1.1, 4.85, 3.9), (2.2, 0.3, 2.8), leaf_blade(along="z"), pivot=(0, 5.0, 4.0), rotation=(-28, 0, 0))
    return m


def _curl(bone, base, segments, thick: float, seed: int, leaf_at=(), thorn_every: int = 1):
    """A stem that curls over in the bone's own X-Y plane: `segments` = [(length, lean in degrees), ...].
    Thorns stick out of it alternately on either side; leaves grow at the joints listed in `leaf_at`."""
    rng = random.Random(seed)
    x, y, z = base
    S, TH = stem(), wood(THORN, hx("f2e6c4"), hx("a88e62"), lenticels=False)
    for i, (ln, lean) in enumerate(segments):
        t = max(0.5, thick * (1 - 0.14 * i))
        bone.add((x - t / 2, y, z - t / 2), (t, ln + 0.3, t), S, pivot=(x, y, z), rotation=(0, 0, lean))
        dx, dy = math.sin(math.radians(lean)), math.cos(math.radians(lean))
        if i % thorn_every == 0:
            for j, f in enumerate((0.3, 0.75)):
                side = 1 if (i + j) % 2 else -1
                tx, ty = x + dx * ln * f, y + dy * ln * f
                bone.add((tx - 0.25, ty, z - 0.25), (0.5, 1.5, 0.5), TH, pivot=(tx, ty, z), rotation=(rng.choice((-40, 0, 40)), 0, lean + side * 72))
        x, y = x + dx * ln, y + dy * ln
        if i in leaf_at:
            bone.add((x - 0.2, y - 0.15, z - 1.3), (3.6, 0.3, 2.6), leaf_blade(), pivot=(x, y, z), rotation=(rng.uniform(-25, 25), 0, lean - 70))
    return (x, y, z)


def build_bramble() -> Model:
    """Bramble: a thicket of four curling, thorned stems rising from the ground - about 1.6 blocks wide, 1.2 tall."""
    m = Model("geometry.astral.bramble", seed=37, ppu=2)
    m.bone("root", (0, 0, 0))
    plan = (  # name, base (x, z), yaw, thickness, main stem, joints with a leaf, side shoot
        ("stem1", (1.6, 0.6), 18, 2.2, [(6.5, 8), (5.5, 30), (4.5, 62), (3.6, 100), (2.8, 140)], (1, 3), [(4.0, -30), (3.4, -64), (2.6, -104)]),
        ("stem2", (-1.4, 1.4), 112, 2.0, [(5.5, 14), (5.0, 40), (4.0, 78), (3.2, 118)], (2,), [(3.6, -18), (3.0, -52)]),
        ("stem3", (-0.8, -1.8), 205, 2.4, [(7.5, 4), (6.0, 24), (5.0, 52), (4.0, 88), (3.0, 128), (2.2, 165)], (0, 2, 4), [(4.4, -34), (3.6, -70), (2.6, -112)]),
        ("stem4", (1.2, -1.0), 298, 1.9, [(4.5, 20), (4.5, 48), (3.6, 84), (2.8, 124)], (1,), [(3.4, -24), (2.8, -60)]),
    )
    for i, (name, (bx, bz), yaw, thick, segs, leaf_at, shoot) in enumerate(plan):
        b = m.bone(name, (bx, 0, bz), parent="root", rotation=(0, yaw, 0))
        _curl(b, (bx, 0.0, bz), segs, thick, 40 + i, leaf_at)
        ln, lean = segs[0]                                   # the side shoot leaves the main stem at its first joint, the other way
        joint = (bx + math.sin(math.radians(lean)) * ln, math.cos(math.radians(lean)) * ln, bz)
        _curl(b, joint, shoot, thick * 0.62, 60 + i, (len(shoot) - 1,), thorn_every=2)
        b.add((bx - thick * 0.8, 0.0, bz - thick * 0.8), (thick * 1.6, 0.8, thick * 1.6), moss())   # where it broke the ground
    return m


def build_thornbloom() -> Model:
    """Thornbloom: one large flower about 0.9 block tall - a thorny stalk, two leaves, a wide blossom of rose and
    white petals around a glowing gold heart. `petals` is built open; squeezing it (scale) closes the bud."""
    m = Model("geometry.astral.thornbloom", seed=43, ppu=2)
    m.bone("root", (0, 0, 0))
    st = m.bone("stalk", (0, 0, 0), parent="root")
    S, TH = stem(), wood(THORN, hx("f2e6c4"), hx("a88e62"), lenticels=False)
    st.add((-0.8, 0.0, -0.8), (1.6, 9.6, 1.6), S)
    st.add((-1.4, 0.0, -1.4), (2.8, 0.7, 2.8), moss())
    for y, rz, rx in ((2.0, 70, 0), (3.6, -70, 20), (5.6, 60, -30), (7.2, -65, 0), (4.6, 0, 70), (6.4, 0, -70)):
        st.add((-0.25, y, -0.25), (0.5, 1.7, 0.5), TH, pivot=(0, y, 0), rotation=(rx, 0, rz))
    for name, sx in (("leaf_r", -1), ("leaf_l", 1)):
        lf = m.bone(name, (sx * 0.6, 3.4 if sx < 0 else 4.6, 0), parent="stalk", rotation=(0, 0, sx * 28))
        y = 3.4 if sx < 0 else 4.6
        x0 = -5.6 if sx < 0 else 0.6
        lf.add((x0, y - 0.2, -1.3), (5.0, 0.4, 2.6), leaf_blade())
        lf.add((x0 + (0.0 if sx < 0 else 3.8), y - 0.15, -0.7), (1.2, 0.3, 1.4), leaf_blade(LEAF_L, hx("d2f29a"), LEAF))
    bl = m.bone("blossom", (0, 9.6, 0), parent="stalk")
    bl.add((-1.7, 9.4, -1.7), (3.4, 1.2, 3.4), stem(hx("4f8f3a"), hx("83c65c"), hx("2e5c26")))    # calyx
    bl.add((-1.3, 10.4, -1.3), (2.6, 1.3, 2.6), glowp(GOLD, GOLD_CORE))                          # the gold heart
    bl.add((-0.5, 11.6, -0.5), (1.0, 0.6, 1.0), glowp(GOLD_CORE, hx("ffffff")))
    pt = m.bone("petals", (0, 10.4, 0), parent="blossom")

    def petal(base: RGBA, tip: RGBA) -> Painter:
        def p(f: FaceCtx) -> RGBA:
            if f.face in ("up", "down"):
                col = mix(tip, base, f.v ** 0.8)            # v = 0 at the far end of the petal
                if abs(f.u - 0.5) < 0.12:
                    col = shade(col, -0.1)
                if f.edge and f.y < f.h - 1:
                    col = mix(col, tip, 0.5)
                return shade(col, -0.12 if f.face == "down" else 0.0)
            return tip
        return p
    for k in range(8):                                                                           # eight petals: four wide, four between
        big = k % 2 == 0
        wd, ln, tilt = (3.0, 5.0, -24) if big else (2.2, 4.0, -40)
        mat = petal(PETAL_W, PETAL_P) if big else petal(PETAL_P, PETAL_R)
        pt.add((-wd / 2, 10.5 if big else 10.8, -ln - 0.6), (wd, 0.4, ln), mat, pivot=(0, 10.6, 0), rotation=(tilt, k * 45, 0))
    return m


if __name__ == "__main__":
    import sys
    from modelkit import contact_sheet, render
    out = sys.argv[1] if len(sys.argv) > 1 else "warden_preview.png"
    mdl = build()
    mdl.paint()
    print(mdl.stats())
    hide = lambda n: n in FX_BONES  # noqa: E731
    views = [(0, 8), (35, 14), (90, 8), (180, 8), (215, 14), (-35, 14)]
    ims = [render(mdl, yaw=y, pitch=p, size=420, hidden=hide) for y, p in views]
    contact_sheet(ims, 3, ["front", "3/4 left", "left side", "back", "3/4 back", "3/4 right"]).save(out)
    mdl.texture.save(out.replace(".png", "_atlas.png"))
    props = []
    for build_prop in (build_sproutling, build_bramble, build_thornbloom):
        pm = build_prop()
        pm.paint()
        print(pm.identifier, pm.stats())
        props += [render(pm, yaw=35, pitch=22, size=420), render(pm, yaw=140, pitch=10, size=420)]
    contact_sheet(props, 6).save(out.replace(".png", "_props.png"))
