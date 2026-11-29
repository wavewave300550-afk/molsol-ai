"""
Guardian No.001 - MIDNIGHT SENTINEL: model + texture definition.

An original design: a clockwork knight spirit. Midnight-navy plate over an indigo
"muscle" undersuit, brass trim, a cyan T-visor, half-gear pauldrons, a split
star-field cape and a floating clock halo behind the shoulders whose hands
strike twelve when time stops.

Bones that animations rely on (see sentinel_anims.py):
  root > body > hips > leg_[rl] > shin_[rl] > foot_[rl]
              > torso > chest > head
                              > arm_[rl] > forearm_[rl] > hand_[rl] (> lance on the right hand)
                              > pauldron_[rl], cape_[rl]1..3, halo > halo_ring / hand_hour / hand_minute
                              > ghost_[rl]1..3            (after-image arms, barrage only)
       > shield, ts_ring                                 (counter barrier / time-stop dial)
"""
from __future__ import annotations

import math
from typing import Callable, Dict, Optional

from modelkit import (FACES, Canvas, FaceCtx, Model, Painter, RGBA, TRANSPARENT, glow, hx, mix, shade,
                      with_alpha)

# --------------------------------------------------------------------------- palette
NAVY, NAVY_L, NAVY_D = hx("232a52"), hx("36427e"), hx("141935")
SUIT, SUIT_L, SUIT_D = hx("3a2c6c"), hx("5b48a3"), hx("221a44")
BRASS, BRASS_L, BRASS_D = hx("c8a046"), hx("f8e392"), hx("77561d")
CYAN, CYAN_CORE, CYAN_D = hx("6ff3ff"), hx("eeffff"), hx("2aa7c9")
VIOLET, VIOLET_D, MAGENTA = hx("8f4de6"), hx("4a2585"), hx("d47bff")
CAPE_OUT, CAPE_OUT_L, CAPE_IN, STAR = hx("12163a"), hx("1d2458"), hx("5b2c94"), hx("e3e9ff")
GLOVE = hx("1b1f3d")

GHOST_ALPHA = 150       # opacity of the after-image arms (blend material)


# --------------------------------------------------------------------------- painters

def _bevel(f: FaceCtx, col: RGBA, hi: float = 0.22, lo: float = 0.3) -> RGBA:
    if min(f.w, f.h) < 4:
        return col
    if f.y == 0:
        return shade(col, hi)
    if f.y == f.h - 1:
        return shade(col, -lo)
    if f.x == 0:
        return shade(col, hi * 0.55)
    if f.x == f.w - 1:
        return shade(col, -lo * 0.6)
    return col


def plate(base: RGBA = NAVY, grad: float = 0.22, noise: float = 0.035, line_every: int = 0,
          bevel: bool = True) -> Painter:
    """Armour plate: vertical light falloff, bevelled edges, optional horizontal panel seams."""
    def p(f: FaceCtx) -> RGBA:
        col = shade(base, 0.10 - grad * f.v)
        col = shade(col, (f.rng.random() - 0.5) * 2 * noise)
        if f.face == "up":
            col = shade(col, 0.10)
        elif f.face == "down":
            col = shade(col, -0.22)
        if line_every and f.side and f.y % line_every == line_every - 1 and 0 < f.y < f.h - 1:
            col = shade(col, -0.32)
        elif line_every and f.side and f.y % line_every == 0 and 1 < f.y < f.h - 1:
            col = shade(col, 0.12)
        return _bevel(f, col) if bevel else col
    return p


def brass(base: RGBA = BRASS, light: RGBA = BRASS_L, dark: RGBA = BRASS_D, bevel: bool = True) -> Painter:
    """Polished brass with a diagonal specular streak."""
    def p(f: FaceCtx) -> RGBA:
        t = f.v
        col = mix(light, base, min(1.0, t * 2.4)) if t < 0.42 else mix(base, dark, (t - 0.42) / 0.58 * 0.85)
        k = (f.x - f.y * 0.5 + f.cube_index * 3) % 11
        if 4 <= k < 5.5:
            col = mix(col, light, 0.55)
        col = shade(col, (f.rng.random() - 0.5) * 0.05)
        if f.face == "down":
            col = shade(col, -0.25)
        return _bevel(f, col, 0.3, 0.38) if bevel else col
    return p


def suit(base: RGBA = SUIT, light: RGBA = SUIT_L, dark: RGBA = SUIT_D, fibre: int = 3) -> Painter:
    """Indigo undersuit: rounded shading across the face plus horizontal muscle-fibre banding."""
    def p(f: FaceCtx) -> RGBA:
        edge = abs(2 * f.u - 1) ** 1.6
        col = mix(light, base, 0.45 + 0.55 * edge) if edge < 0.55 else mix(base, dark, (edge - 0.55) / 0.45 * 0.8)
        col = shade(col, 0.06 - 0.14 * f.v)
        if fibre and f.side and f.y % fibre == fibre - 1:
            col = shade(col, -0.13)
        col = shade(col, (f.rng.random() - 0.5) * 0.05)
        if f.face == "down":
            col = shade(col, -0.25)
        elif f.face == "up":
            col = shade(col, 0.08)
        return col
    return p


def glowp(col: RGBA = CYAN, core: Optional[RGBA] = CYAN_CORE, strength: float = 1.0) -> Painter:
    """Emissive surface, brighter along the centre line."""
    def p(f: FaceCtx) -> RGBA:
        c = col
        if core is not None:
            d = min(abs(2 * f.u - 1), abs(2 * f.v - 1)) if min(f.w, f.h) > 2 else 0.0
            c = mix(core, col, min(1.0, d * 1.4 + 0.15))
        return glow(c, strength)
    return p


def cloth_out() -> Painter:
    """Outside of the cape: a night sky with a few faintly glowing stars and a brass hem."""
    def p(f: FaceCtx) -> RGBA:
        col = mix(CAPE_OUT_L, CAPE_OUT, min(1.0, f.v * 1.1 + 0.1))
        if f.x % 5 == 2:
            col = shade(col, -0.18)             # fold shadow
        elif f.x % 5 == 3:
            col = shade(col, 0.07)
        r = f.rng.random()
        if r < 0.022 and 0 < f.x < f.w - 1 and 0 < f.y < f.h - 1:
            return glow(STAR, 0.75)
        if r < 0.05:
            col = mix(col, VIOLET_D, 0.5)
        return col
    return p


def cloth_in() -> Painter:
    def p(f: FaceCtx) -> RGBA:
        col = mix(CAPE_IN, VIOLET_D, f.v * 0.8)
        if f.x % 5 == 2:
            col = shade(col, -0.2)
        return shade(col, (f.rng.random() - 0.5) * 0.06)
    return p


def ghost(base: RGBA = VIOLET, light: RGBA = MAGENTA) -> Painter:
    """Translucent after-image (blend material: alpha = opacity)."""
    def p(f: FaceCtx) -> RGBA:
        col = mix(light, base, abs(2 * f.u - 1))
        a = int(GHOST_ALPHA * (1.0 - 0.55 * f.v)) if f.side else int(GHOST_ALPHA * 0.8)
        return with_alpha(col, a)
    return p


def clear() -> Painter:
    return lambda f: TRANSPARENT


# --------------------------------------------------------------------------- decals

def d_seq(*decals: Callable[[Canvas], None]) -> Callable[[Canvas], None]:
    def d(cv: Canvas) -> None:
        for dd in decals:
            dd(cv)
    return d


def d_visor(cv: Canvas) -> None:
    """Cyan T-visor on the helm face."""
    w, h = cv.w, cv.h
    cx = w // 2
    y = int(h * 0.36)
    cv.rect(1, y - 1, w - 2, 4, NAVY_D)                              # recess
    cv.rect(2, y, w - 4, 2, glow(CYAN))
    cv.rect(3, y, w - 6, 1, glow(CYAN_CORE))
    cv.rect(cx - 2, y + 2, 4, h - y - 4, NAVY_D)
    cv.rect(cx - 1, y + 2, 2, h - y - 5, glow(CYAN))
    cv.rect(cx - 1, y + 2, 1, h - y - 6, glow(CYAN_CORE))
    for i in range(3):                                               # breath vents
        cv.rect(2, y + 5 + i * 2, 2, 1, NAVY_D)
        cv.rect(w - 4, y + 5 + i * 2, 2, 1, NAVY_D)


def d_helm_side(cv: Canvas) -> None:
    w, h = cv.w, cv.h
    y = int(h * 0.36)
    cv.rect(w - 5, y, 4, 2, glow(CYAN_D, 0.8))                       # visor wraps round the temple
    cv.rect(2, int(h * 0.62), 3, 1, NAVY_D)
    cv.rect(2, int(h * 0.62) + 2, 3, 1, NAVY_D)
    cv.disc(w * 0.38, h * 0.3, 1.6, BRASS)
    cv.set(int(w * 0.38), int(h * 0.3), BRASS_L)


def d_helm_back(cv: Canvas) -> None:
    w, h = cv.w, cv.h
    cv.vline(w // 2 - 1, 1, h - 2, NAVY_D)
    cv.vline(w // 2, 1, h - 2, shade(NAVY_L, 0.1))
    for y in range(3, h - 2, 3):
        cv.hline(2, w - 3, y, shade(NAVY, -0.25))


def d_studs(n: int, col: RGBA = BRASS_L, glow_every: int = 0) -> Callable[[Canvas], None]:
    def d(cv: Canvas) -> None:
        for i in range(n):
            x = int((i + 0.5) * cv.w / n)
            c = glow(CYAN, 0.9) if glow_every and i % glow_every == 0 else col
            cv.set(x, cv.h // 2, c)
            cv.set(x, cv.h // 2 - 1, shade(c, 0.2) if c[3] == 255 else c)
    return d


def d_clock(cx_f: float = 0.5, cy_f: float = 0.5, r_f: float = 0.42, hands=(0, 0), face: bool = True,
            numerals: bool = True, alpha: Optional[int] = None) -> Callable[[Canvas], None]:
    """A clock dial. hands = (hour_angle, minute_angle) in degrees clockwise from 12."""
    def d(cv: Canvas) -> None:
        cx, cy = cv.w * cx_f, cv.h * cy_f
        r = min(cv.w, cv.h) * r_f
        ring = BRASS if alpha is None else with_alpha(CYAN, alpha)
        ring_l = BRASS_L if alpha is None else with_alpha(CYAN_CORE, min(255, alpha + 50))
        if face:
            cv.disc(cx, cy, r, NAVY_D if alpha is None else with_alpha(hx("10204a"), max(18, alpha // 4)))
        cv.ring(cx, cy, r - 1.3, r, ring)
        cv.ring(cx, cy, r - 0.6, r, ring_l)
        if numerals:
            for k in range(12):
                a = math.radians(k * 30)
                rr = r - 2.6
                col = glow(CYAN) if alpha is None else with_alpha(CYAN_CORE, min(255, alpha + 70))
                if k % 3:
                    col = BRASS_L if alpha is None else with_alpha(CYAN, alpha)
                cv.set(int(cx + math.sin(a) * rr), int(cy - math.cos(a) * rr), col)
                if k % 3 == 0 and r > 9:
                    cv.set(int(cx + math.sin(a) * (rr - 1)), int(cy - math.cos(a) * (rr - 1)), col)
        hcol = glow(CYAN) if alpha is None else with_alpha(CYAN_CORE, min(255, alpha + 80))
        for ang, ln in ((hands[0], r * 0.5), (hands[1], r * 0.78)):
            a = math.radians(ang)
            cv.line(cx - 0.5, cy - 0.5, cx - 0.5 + math.sin(a) * ln, cy - 0.5 - math.cos(a) * ln, hcol)
        cv.set(int(cx - 0.5), int(cy - 0.5), BRASS_L if alpha is None else hcol)
    return d


def d_pecs(cv: Canvas) -> None:
    """Chest plate: sternum seam, lower pec curve and glowing channels running to the core."""
    w, h = cv.w, cv.h
    cv.vline(w // 2 - 1, 0, h - 1, NAVY_D)
    cv.vline(w // 2, 0, h - 1, NAVY_D)
    for x in range(2, w - 2):
        dx = abs(x - (w - 1) / 2) / (w / 2)
        y = int(h * 0.74 - (dx ** 2) * h * 0.16)
        cv.set(x, y, shade(NAVY, -0.42))
        cv.set(x, y + 1, shade(NAVY_L, 0.12))
    for s in (-1, 1):                                                # energy channels
        x0 = (w - 1) / 2 + s * 3
        x1 = (w - 1) / 2 + s * (w * 0.36)
        cv.line(x0, h * 0.42, x1, h * 0.16, glow(CYAN_D, 0.85))


def d_abs(cv: Canvas) -> None:
    """Six-pack definition on the undersuit plus side seams."""
    w, h = cv.w, cv.h
    cx = w // 2
    cv.vline(cx - 1, 1, h - 2, SUIT_D)
    cv.vline(cx, 1, h - 2, SUIT_D)
    for i in range(1, 3):
        y = int(h * i / 3)
        cv.hline(cx - 6, cx + 5, y, SUIT_D)
        cv.hline(cx - 6, cx + 5, y + 1, shade(SUIT_L, 0.15))
    for i in range(3):
        y = int(h * i / 3) + 2
        for s in (-1, 1):
            xa = cx + (1 if s > 0 else -5)
            cv.rect(xa, y, 4, 1, shade(SUIT_L, 0.22))
    cv.vline(1, 1, h - 2, glow(CYAN_D, 0.6))
    cv.vline(w - 2, 1, h - 2, glow(CYAN_D, 0.6))


def d_back(cv: Canvas) -> None:
    w, h = cv.w, cv.h
    cx = w // 2
    for y in range(1, h - 1):
        cv.set(cx - 1, y, NAVY_D)
        cv.set(cx, y, glow(CYAN_D, 0.7) if y % 4 < 2 else NAVY_D)
    for s in (-1, 1):
        for i in range(3):
            y = 2 + i * 4
            cv.line(cx + s * 2, y + 2, cx + s * (w // 2 - 3), y, shade(NAVY, -0.35))


def d_belt(cv: Canvas) -> None:
    w, h = cv.w, cv.h
    for x in range(1, w - 1, 4):
        cv.set(x, h // 2, BRASS_D)
        cv.set(x + 1, h // 2, BRASS_L)


def d_gem(col: RGBA = MAGENTA) -> Callable[[Canvas], None]:
    def d(cv: Canvas) -> None:
        w, h = cv.w, cv.h
        cv.disc(w / 2, h / 2, min(w, h) * 0.32, glow(col, 0.9))
        cv.set(w // 2 - 1, h // 2 - 1, glow(hx("ffffff")))
    return d


def d_gauntlet(cv: Canvas) -> None:
    """Forearm plate: a glowing seam with rungs, like a wound mainspring gauge."""
    w, h = cv.w, cv.h
    cx = w // 2
    cv.rect(cx - 2, 3, 4, h - 6, NAVY_D)
    cv.rect(cx - 1, 4, 2, h - 8, glow(CYAN, 0.95))
    for y in range(5, h - 4, 3):
        cv.hline(cx - 1, cx, y, NAVY_D)


def d_rim(col: RGBA = BRASS, light: RGBA = BRASS_L, top: bool = True, bottom: bool = True,
          left: bool = False, right: bool = False) -> Callable[[Canvas], None]:
    def d(cv: Canvas) -> None:
        w, h = cv.w, cv.h
        if top:
            cv.hline(0, w - 1, 0, light)
            cv.hline(0, w - 1, 1, col)
        if bottom:
            cv.hline(0, w - 1, h - 2, col)
            cv.hline(0, w - 1, h - 1, shade(col, -0.35))
        if left:
            cv.vline(0, 0, h - 1, light)
            cv.vline(1, 0, h - 1, col)
        if right:
            cv.vline(w - 2, 0, h - 1, col)
            cv.vline(w - 1, 0, h - 1, shade(col, -0.35))
    return d


def d_chevrons(col: RGBA = BRASS, step: int = 4) -> Callable[[Canvas], None]:
    def d(cv: Canvas) -> None:
        w, h = cv.w, cv.h
        cx = (w - 1) / 2
        for y0 in range(3, h - 3, step):
            for x in range(1, w - 1):
                y = y0 + int(abs(x - cx) * 0.6)
                if y < h - 2:
                    cv.set(x, y, col)
    return d


def d_knuckles(cv: Canvas) -> None:
    w, h = cv.w, cv.h
    for i in range(4):
        x = 1 + int(i * (w - 3) / 3)
        cv.rect(x, h // 2 - 1, 2, 2, glow(CYAN, 0.9))


def d_tabard(cv: Canvas) -> None:
    """Front waist cloth: brass border and a small midnight dial."""
    w, h = cv.w, cv.h
    cv.vline(0, 0, h - 1, BRASS)
    cv.vline(w - 1, 0, h - 1, BRASS_D)
    cv.hline(0, w - 1, h - 2, BRASS)
    cv.hline(0, w - 1, h - 1, BRASS_D)
    d_clock(0.5, 0.36, 0.34, hands=(0, 0))(cv)
    for y in range(int(h * 0.62), h - 3, 2):
        cv.set(w // 2 - 1, y, BRASS_L)
        cv.set(w // 2, y, BRASS_L)


def d_tatter(cv: Canvas) -> None:
    """Ragged lower hem (alpha cut-outs)."""
    w, h = cv.w, cv.h
    depth = [3, 1, 2, 4, 2, 1, 3, 5, 2, 1, 4, 2, 3, 1, 2, 4]
    for x in range(w):
        for k in range(depth[x % len(depth)]):
            cv.set(x, h - 1 - k, TRANSPARENT)


def d_hem(cv: Canvas) -> None:
    w, h = cv.w, cv.h
    for x in range(w):
        cv.set(x, 0, BRASS_D)


def d_dial_plane(alpha: int, hands=(0, 0), spokes: bool = True) -> Callable[[Canvas], None]:
    """Large translucent dial used by the counter barrier and the time-stop ring (blend material)."""
    def d(cv: Canvas) -> None:
        w, h = cv.w, cv.h
        cx, cy = w / 2, h / 2
        r = min(w, h) / 2 - 1
        for y in range(h):
            for x in range(w):
                cv.set(x, y, TRANSPARENT)
        cv.disc(cx, cy, r, with_alpha(hx("3a1d8a"), max(14, alpha // 5)))
        cv.ring(cx, cy, r - 3.2, r, with_alpha(VIOLET, alpha))
        cv.ring(cx, cy, r - 1.2, r, with_alpha(CYAN_CORE, min(255, alpha + 60)))
        cv.ring(cx, cy, r * 0.62, r * 0.62 + 1.2, with_alpha(CYAN, int(alpha * 0.7)))
        for k in range(60):
            a = math.radians(k * 6)
            major = k % 5 == 0
            r0 = r - (9 if major else 5.5)
            col = with_alpha(CYAN_CORE if major else CYAN, min(255, alpha + (70 if major else 0)))
            steps = 10 if major else 5
            for i in range(steps):
                rr = r0 + (r - 3.6 - r0) * i / (steps - 1)
                cv.set(int(cx + math.sin(a) * rr), int(cy - math.cos(a) * rr), col)
                if major:
                    cv.set(int(cx + math.sin(a) * rr + math.cos(a)), int(cy - math.cos(a) * rr + math.sin(a)), col)
        if spokes:
            hc = with_alpha(CYAN_CORE, min(255, alpha + 80))
            for ang, ln, wd in ((hands[0], r * 0.42, 1.4), (hands[1], r * 0.66, 0.9)):
                a = math.radians(ang)
                for i in range(int(ln * 2)):
                    t = i / 2
                    for o in (-wd, 0, wd):
                        cv.set(int(cx + math.sin(a) * t + math.cos(a) * o * 0.5),
                               int(cy - math.cos(a) * t + math.sin(a) * o * 0.5), hc)
            cv.disc(cx, cy, 2.2, hc)
    return d


# --------------------------------------------------------------------------- mirroring helpers

class _FlipCtx(FaceCtx):
    pass


def _flip_painter(p: Painter) -> Painter:
    def q(f: FaceCtx) -> RGBA:
        return p(FaceCtx(f.face, f.w - 1 - f.x, f.y, f.w, f.h, f.rng, f.cube_index, f.ppu))
    return q


class _FlipCanvas(Canvas):
    def __init__(self, cv: Canvas):
        self._cv, self.w, self.h = cv, cv.w, cv.h

    def get(self, x, y):
        return self._cv.get(self.w - 1 - int(x), int(y))

    def set(self, x, y, col):
        self._cv.set(self.w - 1 - int(x), int(y), col)


def _flip_decal(d):
    return lambda cv: d(_FlipCanvas(cv))


_SWAP = {"east": "west", "west": "east"}


def mirror_bone(m: Model, src: str, dst: str, parent: str, material: Optional[str] = None):
    """Create bone `dst` as the X-mirror of bone `src` (geometry, painters, decals and locators)."""
    s = m.get(src)
    rot = (s.rotation[0], -s.rotation[1], -s.rotation[2]) if s.rotation else None
    b = m.bone(dst, (-s.pivot[0], s.pivot[1], s.pivot[2]), parent=parent, rotation=rot,
               material=material or s.material)
    for c in s.cubes:
        kw = dict(inflate=c.inflate, ppu=c.ppu)
        if c.rotation:
            piv = c.pivot or c.origin
            kw["pivot"] = (-piv[0], piv[1], piv[2])
            kw["rotation"] = (c.rotation[0], -c.rotation[1], -c.rotation[2])
        if c.faces is not None:
            kw["faces"] = tuple(_SWAP.get(f, f) for f in c.faces)
        kw["face_mats"] = {_SWAP.get(f, f): _flip_painter(p) for f, p in c.face_mats.items()}
        kw["decals"] = {_SWAP.get(f, f): _flip_decal(d) for f, d in c.decals.items()}
        b.add((-(c.origin[0] + c.size[0]), c.origin[1], c.origin[2]), c.size, _flip_painter(c.mat), **kw)
    for k, v in s.locators.items():
        b.locator(k.replace("_r", "_l"), (-v[0], v[1], v[2]))
    return b


# --------------------------------------------------------------------------- the model

HALO_C = (0.0, 31.0, 9.5)        # centre of the clock halo
HALO_R = 10.5
LANCE_LEN = 48.0                 # units (3 blocks)


def build() -> Model:
    m = Model("geometry.astral.midnight_sentinel", seed=7, ppu=2)
    P, B, S = plate(), brass(), suit()
    PL = plate(NAVY_L)
    PD = plate(NAVY_D, grad=0.12)

    root = m.bone("root", (0, 0, 0))
    root.locator("feet", (0, 0.5, 0))
    body = m.bone("body", (0, 19, 0), parent="root")
    body.locator("core", (0, 26, 0))

    # ------------------------------------------------------------------ hips
    hips = m.bone("hips", (0, 20, 0), parent="body")
    hips.add((-4.7, 18.2, -2.9), (9.4, 3.6, 5.8), P, decals={"north": d_chevrons(NAVY_D, 3)})
    hips.add((-5.1, 21.2, -3.2), (10.2, 1.6, 6.4), B, decals={f: d_belt for f in ("north", "south", "east", "west")})
    hips.add((-1.5, 20.4, -3.9), (3, 3, 0.9), B, decals={"north": d_gem()})
    # codpiece / groin plate
    hips.add((-1.9, 16.6, -3.1), (3.8, 2.2, 5.6), PD)

    tf = m.bone("tasset_f", (0, 20.4, -3.3), parent="hips", rotation=(-6, 0, 0))
    tf.add((-2.4, 11.6, -3.6), (4.8, 8.8, 0.6), plate(VIOLET_D, grad=0.3, bevel=False),
           decals={"north": d_tabard, "south": d_hem})
    tb = m.bone("tasset_b", (0, 20.4, 3.3), parent="hips", rotation=(8, 0, 0))
    tb.add((-2.9, 10.6, 3.0), (5.8, 9.8, 0.6), plate(VIOLET_D, grad=0.3, bevel=False),
           decals={"south": d_seq(d_rim(BRASS, BRASS_L, top=False, left=True, right=True), d_tatter),
                   "north": d_tatter})
    tr = m.bone("tasset_r", (-5.0, 21.0, 0), parent="hips", rotation=(0, 0, -9))
    tr.add((-6.4, 14.6, -2.6), (1.3, 6.6, 5.2), P, decals={"east": d_seq(d_rim(), d_chevrons(BRASS_D, 5))})
    tr.add((-6.7, 13.4, -1.6), (1.1, 2.2, 3.2), B)
    mirror_bone(m, "tasset_r", "tasset_l", "hips")

    # ------------------------------------------------------------------ legs
    leg = m.bone("leg_r", (-2.9, 19, 0), parent="hips")
    leg.add((-5.7, 10.0, -2.8), (5.4, 9.2, 5.6), S)
    leg.add((-5.5, 11.2, -3.4), (5.0, 6.6, 0.9), P, decals={"north": d_seq(d_rim(bottom=False), d_chevrons(NAVY_D, 4))})
    leg.add((-6.3, 11.8, -2.0), (0.9, 6.0, 4.0), PL, decals={"east": d_rim(top=True, bottom=False)})
    shin = m.bone("shin_r", (-2.9, 10, 0), parent="leg_r")
    shin.add((-5.3, 8.4, -3.9), (4.8, 3.2, 1.9), B, decals={"north": d_gem(CYAN)})          # knee cop
    shin.add((-5.4, 2.4, -2.6), (5.0, 8.0, 5.2), P,
             decals={"north": d_seq(d_rim(), d_gauntlet), "east": d_rim(), "west": d_rim(), "south": d_rim()})
    shin.add((-3.4, 4.2, 2.4), (1.0, 4.6, 1.5), B)                                           # calf fin
    foot = m.bone("foot_r", (-2.9, 2.4, 0), parent="shin_r")
    foot.add((-5.5, 0.0, -3.4), (5.2, 2.6, 6.2), P, decals={"east": d_rim(top=False), "west": d_rim(top=False)})
    foot.add((-5.3, 0.0, -5.2), (4.8, 2.0, 1.9), B)                                          # sabaton toe
    foot.add((-4.3, 1.6, -4.6), (2.8, 1.2, 1.4), B)
    foot.locator("sole_r", (-2.9, 0, 0))
    mirror_bone(m, "leg_r", "leg_l", "hips")
    mirror_bone(m, "shin_r", "shin_l", "leg_l")
    mirror_bone(m, "foot_r", "foot_l", "shin_l")

    # ------------------------------------------------------------------ torso (abdomen)
    torso = m.bone("torso", (0, 22, 0), parent="body")
    torso.add((-4.6, 22.4, -2.8), (9.2, 6.0, 5.6), S, decals={"north": d_abs})
    torso.add((-5.3, 23.0, -2.3), (1.0, 4.8, 4.6), PL)
    torso.add((4.3, 23.0, -2.3), (1.0, 4.8, 4.6), PL)
    torso.add((-1.2, 22.6, 2.6), (2.4, 5.6, 0.9), PD)                                        # spine guard

    # ------------------------------------------------------------------ chest
    chest = m.bone("chest", (0, 27, 0), parent="torso")
    chest.add((-6.6, 28.0, -3.6), (13.2, 6.8, 7.2), P,
              decals={"south": d_back, "east": d_rim(bottom=True, top=False), "west": d_rim(bottom=True, top=False)})
    chest.add((-6.3, 29.6, -4.6), (12.6, 4.6, 1.1), PL, decals={"north": d_pecs})            # pectoral plate
    chest.add((-2.3, 28.6, -5.1), (4.6, 4.6, 0.9), B, decals={"north": d_clock(0.5, 0.5, 0.46, hands=(0, 0))})
    chest.add((-4.2, 34.0, -3.3), (8.4, 1.5, 6.6), B, decals={f: d_studs(6) for f in ("north", "south")})  # gorget
    chest.add((-1.9, 34.4, -1.9), (3.8, 2.0, 3.8), S)                                        # neck
    chest.add((-8.2, 32.4, -2.9), (16.4, 2.2, 5.8), P)                                       # shoulder yoke
    chest.add((-5.6, 28.8, 3.4), (11.2, 5.4, 1.0), PL, decals={"south": d_back})             # back plate
    chest.add((-6.2, 33.4, 3.6), (12.4, 1.6, 1.3), B, decals={"south": d_studs(7, BRASS_L, 3)})  # cape clasp bar
    chest.locator("chest_core", (0, 30.9, -5.4))
    chest.locator("back", (0, 31, 5))

    # ------------------------------------------------------------------ head
    head = m.bone("head", (0, 35.5, 0), parent="chest")
    head.add((-3.6, 36.0, -3.6), (7.2, 7.0, 7.2), P,
             decals={"north": d_visor, "east": d_helm_side, "west": _flip_decal(d_helm_side), "south": d_helm_back})
    head.add((-3.9, 40.9, -4.1), (7.8, 1.3, 1.2), B)                                         # brow ridge
    head.add((-4.1, 36.0, -3.9), (1.3, 3.6, 3.2), PL)                                        # cheek guards
    head.add((2.8, 36.0, -3.9), (1.3, 3.6, 3.2), PL)
    head.add((-1.9, 35.5, -4.1), (3.8, 1.5, 1.4), PD)                                        # chin guard
    head.add((-3.9, 42.0, -3.9), (7.8, 1.1, 7.8), B,
             decals={f: d_studs(6, BRASS_L, 3) for f in ("north", "south", "east", "west")})  # crown band
    head.add((-0.7, 43.0, -3.9), (1.4, 2.2, 7.8), B)                                         # crest fin
    head.add((-0.5, 45.0, -1.6), (1.0, 1.9, 3.0), B)
    head.add((-0.4, 46.7, -0.6), (0.8, 1.5, 1.2), glowp())                                   # the "twelve" spire
    for s in (-1, 1):                                                                         # clock-hand horns
        x = -5.3 if s < 0 else 4.1
        head.add((x, 40.0, -1.2), (1.2, 1.2, 2.4), B)
        xb = -5.5 if s < 0 else 4.7
        head.add((xb, 41.0, -0.7), (0.8, 3.4, 1.4), B)
        head.add((xb + 0.1, 44.2, -0.5), (0.6, 1.2, 1.0), glowp())
    head.locator("head", (0, 39.5, -3.8))

    # ------------------------------------------------------------------ arms
    arm = m.bone("arm_r", (-8.8, 33.0, 0), parent="chest")
    arm.add((-11.4, 30.6, -2.5), (4.8, 4.0, 5.0), S)                                         # deltoid
    arm.add((-11.1, 25.8, -2.2), (4.2, 5.2, 4.4), S)                                         # biceps
    arm.add((-11.4, 27.9, -2.5), (4.8, 1.1, 5.0), B, decals={"east": d_studs(3, BRASS_L, 2)})  # arm band
    fore = m.bone("forearm_r", (-9.0, 26.0, 0), parent="arm_r")
    fore.add((-11.7, 19.4, -2.7), (5.4, 6.8, 5.4), P,
             decals={"east": d_gauntlet, "north": d_rim(), "south": d_rim(), "west": d_rim()})
    fore.add((-12.0, 24.6, -3.0), (6.0, 1.3, 6.0), B)                                        # elbow cuff
    fore.add((-11.9, 19.0, -2.9), (5.8, 1.0, 5.8), B)                                        # wrist cuff
    fore.add((-9.5, 21.4, 2.5), (1.0, 4.2, 2.0), B)                                          # elbow fin
    hand = m.bone("hand_r", (-9.0, 19.2, 0), parent="forearm_r")
    hand.add((-11.4, 15.2, -2.5), (4.8, 4.0, 5.0), plate(GLOVE, grad=0.15))
    hand.add((-11.6, 14.5, -2.7), (5.2, 1.1, 5.4), B, decals={"down": d_knuckles, "north": d_studs(4, BRASS_L)})
    hand.add((-8.4, 15.6, -1.2), (0.9, 2.2, 2.4), plate(GLOVE, grad=0.1))                    # thumb
    hand.locator("fist_r", (-9.0, 14.3, 0))
    mirror_bone(m, "arm_r", "arm_l", "chest")
    mirror_bone(m, "forearm_r", "forearm_l", "arm_l")
    mirror_bone(m, "hand_r", "hand_l", "forearm_l")

    # pauldrons: layered half-gears
    pa = m.bone("pauldron_r", (-8.2, 34.2, 0), parent="chest", rotation=(0, 0, -13))
    pa.add((-13.2, 33.2, -3.6), (6.2, 2.5, 7.2), P, decals={"north": d_rim(bottom=False), "south": d_rim(bottom=False)})
    pa.add((-13.5, 35.5, -3.9), (6.8, 1.0, 7.8), B)                                          # gear rim
    for i in range(4):                                                                        # gear teeth
        pa.add((-14.4, 33.9, -3.5 + i * 1.95), (1.1, 2.0, 1.15), B)
    pa.add((-13.4, 31.5, -3.2), (3.6, 1.9, 6.4), PL, decals={"east": d_rim(top=False)})      # lower lame
    pa.add((-10.6, 36.4, -1.0), (2.0, 0.9, 2.0), B, decals={"up": d_gem(CYAN)})              # rivet boss
    mirror_bone(m, "pauldron_r", "pauldron_l", "chest")

    # ------------------------------------------------------------------ cape (two tails, three segments each)
    co, ci = cloth_out(), cloth_in()
    c1 = m.bone("cape_r1", (-3.3, 33.8, 4.6), parent="chest", rotation=(7, 0, 0))
    c1.add((-6.6, 25.6, 4.4), (6.4, 8.4, 0.6), co, face_mats={"north": ci})
    c2 = m.bone("cape_r2", (-3.3, 25.6, 4.7), parent="cape_r1", rotation=(5, 0, 0))
    c2.add((-6.9, 17.4, 4.4), (6.8, 8.2, 0.6), co, face_mats={"north": ci})
    c3 = m.bone("cape_r3", (-3.3, 17.4, 4.7), parent="cape_r2", rotation=(4, 0, 0))
    c3.add((-7.2, 9.6, 4.4), (7.2, 7.8, 0.6), co, face_mats={"north": ci},
           decals={"south": d_tatter, "north": d_tatter})
    mirror_bone(m, "cape_r1", "cape_l1", "chest")
    mirror_bone(m, "cape_r2", "cape_l2", "cape_l1")
    mirror_bone(m, "cape_r3", "cape_l3", "cape_l2")

    # ------------------------------------------------------------------ clock halo
    hc = HALO_C
    halo = m.bone("halo", hc, parent="chest")
    halo.add((-1.4, hc[1] - 1.4, hc[2] - 0.7), (2.8, 2.8, 1.4), B, decals={"south": d_gem(CYAN), "north": d_gem(CYAN)})
    halo.locator("halo", hc)
    ring = m.bone("halo_ring", hc, parent="halo")
    seg = 2 * math.pi * HALO_R / 12
    for k in range(12):
        ang = k * 30.0
        # hour tick (a tooth pointing outwards)
        tick = glowp() if k % 3 == 0 else B
        tl = 3.0 if k % 3 == 0 else 2.0
        ring.add((-0.6, hc[1] + HALO_R - 0.8, hc[2] - 0.5), (1.2, tl, 1.0), tick,
                 pivot=hc, rotation=(0, 0, ang))
        # rim segment between this tick and the next
        ring.add((-seg / 2 - 0.1, hc[1] + HALO_R * math.cos(math.radians(15)) - 0.45, hc[2] - 0.4),
                 (seg + 0.2, 0.9, 0.8), B, pivot=hc, rotation=(0, 0, ang + 15), ppu=2)
    hh = m.bone("hand_hour", hc, parent="halo")
    hh.add((-0.8, hc[1] - 0.6, hc[2] + 0.2), (1.6, 6.2, 0.5), glowp())
    hh.add((-0.4, hc[1] + 5.6, hc[2] + 0.2), (0.8, 1.2, 0.5), glowp())
    hm = m.bone("hand_minute", hc, parent="halo")
    hm.add((-0.5, hc[1] - 0.8, hc[2] + 0.75), (1.0, 8.6, 0.5), glowp())
    hm.add((-0.25, hc[1] + 7.8, hc[2] + 0.75), (0.5, 1.4, 0.5), glowp())

    # ------------------------------------------------------------------ FX: the "Long Hand" lance (right hand)
    lance = m.bone("lance", (-9.0, 14.4, 0), parent="hand_r")
    y = 14.4
    for ln, wd in ((14.0, 2.2), (14.0, 1.6), (12.0, 1.1), (LANCE_LEN - 40.0, 0.6)):
        lance.add((-9.0 - wd / 2, y - ln, -wd / 2), (wd, ln, wd), glowp(CYAN, CYAN_CORE))
        y -= ln
    lance.add((-11.6, 12.9, -0.6), (5.2, 1.0, 1.2), glowp(BRASS_L, hx("ffffff"), 0.8))       # cross-guard
    lance.add((-9.6, 12.9, -2.6), (1.2, 1.0, 5.2), glowp(BRASS_L, hx("ffffff"), 0.8))
    lance.locator("lance_tip", (-9.0, 14.4 - LANCE_LEN, 0))

    # ------------------------------------------------------------------ FX: after-image arms for the barrage
    for side, sx in (("r", -1), ("l", 1)):
        for i in range(1, 4):
            g = m.bone(f"ghost_{side}{i}", (sx * 8.8, 33.0, 0), parent="chest", material="ghost")
            x0 = -11.4 if sx < 0 else 6.6
            g.add((x0 + 0.2, 19.0, -2.3), (4.4, 12.5, 4.6), ghost())
            g.add((x0, 14.6, -2.5), (4.8, 4.4, 5.0), ghost(MAGENTA, hx("ffffff")))

    # ------------------------------------------------------------------ FX: counter barrier + time-stop dial
    sh = m.bone("shield", (0, 25, -13), parent="root", material="ghost")
    sh.add((-10, 15, -13.1), (20, 20, 0.2), clear(), ppu=4, faces=("north", "south"),
           decals={"north": d_dial_plane(190, hands=(0, 0)), "south": d_dial_plane(120, hands=(0, 0))})
    ts = m.bone("ts_ring", (0, 21, 0), parent="root", material="ghost")
    ts.add((-20, 20.9, -20), (40, 0.2, 40), clear(), ppu=2, faces=("up", "down"),
           decals={"up": d_dial_plane(210, hands=(0, 0)), "down": d_dial_plane(210, hands=(0, 0))})
    return m


GHOST_BONES = [f"ghost_{s}{i}" for s in "rl" for i in (1, 2, 3)]
FX_BONES = ["lance", "shield", "ts_ring"] + GHOST_BONES


if __name__ == "__main__":
    import sys
    from modelkit import contact_sheet, render
    out = sys.argv[1] if len(sys.argv) > 1 else "sentinel_preview.png"
    mdl = build()
    mdl.paint()
    print(mdl.stats())
    hide = lambda n: n in FX_BONES
    views = [(0, 8), (35, 14), (90, 8), (180, 8), (215, 14), (-35, 14)]
    ims = [render(mdl, yaw=y, pitch=p, size=420, hidden=hide) for y, p in views]
    contact_sheet(ims, 3, ["front", "3/4 left", "left side", "back", "3/4 back", "3/4 right"]).save(out)
    mdl.texture.save(out.replace(".png", "_atlas.png"))
