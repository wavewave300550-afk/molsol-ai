"""
Procedural numpy painters for the atlas builder.

Every painter is a factory returning f(FaceInfo) -> (h, w, 4) float RGBA in 0..1.
Patterns are computed from each texel's rest-pose model position where
continuity matters (scales running down a body, strata through a pillar) and
from face UV where the motif belongs to the face (an eye, a coin's inscription).
"""
from __future__ import annotations

import math
from typing import Callable, Optional, Sequence, Tuple

import numpy as np

from .geo import FaceInfo

Painter = Callable[[FaceInfo], np.ndarray]


# ------------------------------------------------------------------ colour helpers

def C(hexs: str, a: float = 1.0) -> np.ndarray:
    s = hexs.lstrip("#")
    return np.array([int(s[0:2], 16) / 255, int(s[2:4], 16) / 255, int(s[4:6], 16) / 255, a], dtype=np.float32)


def mix(a, b, t):
    t = np.clip(t, 0, 1)
    if np.ndim(t) == 2:
        t = t[..., None]
    return a * (1 - t) + b * t


def ramp(stops: Sequence[Tuple[float, str]], t: np.ndarray) -> np.ndarray:
    """Piecewise-linear colour ramp; t in 0..1 -> (h, w, 4)."""
    t = np.clip(t, 0, 1)
    pos = np.array([p for p, _ in stops], dtype=np.float32)
    cols = np.stack([C(c) for _, c in stops])
    out = np.zeros(t.shape + (4,), dtype=np.float32)
    for k in range(4):
        out[..., k] = np.interp(t, pos, cols[:, k])
    return out


def full(fi: FaceInfo, col) -> np.ndarray:
    return np.broadcast_to(np.asarray(col, dtype=np.float32), fi.shape + (4,)).copy()


def shade(img, f):
    """f>0 lightens, f<0 darkens; f may be an array."""
    f = np.asarray(f, dtype=np.float32)
    if f.ndim == 2:
        f = f[..., None]
    rgb = img[..., :3]
    out = img.copy()
    out[..., :3] = np.where(f >= 0, rgb + (1 - rgb) * f, rgb * (1 + f))
    return out


# ------------------------------------------------------------------ noise

def _hash(ix, iy, iz, seed):
    h = np.sin(ix * 12.9898 + iy * 78.233 + iz * 37.719 + seed * 0.1373) * 43758.5453
    return h - np.floor(h)


def vnoise(X, Y, Z, scale=4.0, seed=0):
    x, y, z = X / scale, Y / scale, Z / scale
    ix, iy, iz = np.floor(x), np.floor(y), np.floor(z)
    fx, fy, fz = x - ix, y - iy, z - iz
    ux, uy, uz = fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy), fz * fz * (3 - 2 * fz)
    n = 0
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                w = (ux if dx else 1 - ux) * (uy if dy else 1 - uy) * (uz if dz else 1 - uz)
                n = n + w * _hash(ix + dx, iy + dy, iz + dz, seed)
    return n


def fbm(X, Y, Z, scale=4.0, octaves=4, seed=0):
    tot, amp, norm = 0, 1.0, 0
    for o in range(octaves):
        tot = tot + amp * vnoise(X, Y, Z, scale / (2 ** o), seed + o * 17)
        norm += amp
        amp *= 0.5
    return tot / norm


def grain(fi: FaceInfo, amount=0.05):
    return (fi.rng.random(fi.shape).astype(np.float32) - 0.5) * 2 * amount


# ------------------------------------------------------------------ dragon materials

def jade_scales(axis_y: float = 8.0, axis_x: float = 0.0, row: float = 2.2, col: float = 2.4,
                top="0f4d3a", mid="1f8a5c", light="5fd39a", rim="f2c94c", rim_dark="7a5a10",
                belly_y: Optional[float] = None, seed=3) -> Painter:
    """Overlapping imperial dragon scales: emerald root, jade body, gold rim.

    The body axis runs along Z at (axis_x, axis_y). Scales point to the tail
    (+Z); anterior rows overlap posterior ones like roof shingles.
    """
    c_top, c_mid, c_light = C(top), C(mid), C(light)
    c_rim, c_rim_dark = C(rim), C(rim_dark)
    deep = C("06261c")

    def p(fi: FaceInfo):
        X, Y, Z = fi.X, fi.Y, fi.Z
        ang = np.arctan2(Y - axis_y, X - axis_x)               # -pi..pi, 0 at +x side
        circ = ang * 5.0                                         # nominal radius 5 units
        rowf = Z / row
        r0 = np.floor(rowf)
        best_v = np.full(fi.shape, -1.0, dtype=np.float32)
        best_u = np.zeros(fi.shape, dtype=np.float32)
        best_k = np.zeros(fi.shape, dtype=np.float32)
        # candidate rows: anterior rows overlap -> test from most posterior to most anterior
        for dr in (0, -1, -2):
            k = r0 + dr
            stagger = (np.mod(k, 2)) * 0.5
            cf = circ / col + stagger
            cc = np.floor(cf) + 0.5
            u = (cf - cc)                       # -0.5..0.5 across the scale
            v = (Z - k * row) / (row * 1.75)     # 0 at root .. 1 at tip
            hw = 0.5 * np.sqrt(np.clip(1 - v * v, 0, 1)) + 0.02
            inside = (v >= 0) & (v <= 1) & (np.abs(u) <= hw)
            best_v = np.where(inside, v, best_v)
            best_u = np.where(inside, u / np.maximum(hw, 1e-3), best_u)
            best_k = np.where(inside, k * 131 + cc, best_k)
        # radial distance to scale edge (1 = on rim)
        edge = np.sqrt(np.clip(best_u ** 2 * 0.85 + best_v ** 2, 0, 4))
        rnd = _hash(best_k, best_k * 0.37, 1.0, seed)
        hgt = np.clip((Y - (axis_y - 6)) / 12.0, 0, 1)          # 0 belly .. 1 top
        body = mix(c_light, c_mid, hgt * 1.1)
        body = mix(body, c_top, np.clip((hgt - 0.6) * 2.2, 0, 1))
        col_ = mix(deep, body, np.clip(best_v * 2.2 + 0.15, 0, 1))          # shadow at the root
        col_ = shade(col_, (rnd - 0.5) * 0.16 + (0.35 - np.abs(best_u)) * 0.18)
        keel = np.exp(-(best_u * 6) ** 2) * np.clip(best_v, 0, 1)
        col_ = shade(col_, keel * 0.12)
        rimt = np.clip((edge - 0.72) / 0.18, 0, 1)
        gold = mix(c_rim, c_rim_dark, np.clip((edge - 0.9) * 8, 0, 1))
        col_ = mix(col_, gold, rimt)
        outline = np.clip((edge - 0.97) * 30, 0, 1)
        col_ = mix(col_, deep, outline * 0.85)
        col_ = np.where((best_v < 0)[..., None], deep, col_)
        col_ = shade(col_, grain(fi, 0.035))
        if belly_y is not None:
            bel = np.clip((belly_y - Y) * 0.6, 0, 1)
            col_ = mix(col_, C("e8c36a"), bel)
        col_[..., 3] = 1
        return col_
    return p


def belly_plates(period=2.2, base="f0cf7a", dark="a8792a", light="fff1b8") -> Painter:
    b, d, l = C(base), C(dark), C(light)

    def p(fi: FaceInfo):
        z = fi.Z / period
        f = z - np.floor(z)
        col_ = mix(l, b, np.clip(f * 1.6, 0, 1))
        col_ = mix(col_, d, np.clip((f - 0.82) * 6, 0, 1))
        side = np.abs(fi.X) / 6.0
        col_ = shade(col_, -np.clip(side - 0.4, 0, 1) * 0.35)
        col_ = shade(col_, grain(fi, 0.03))
        col_[..., 3] = 1
        return col_
    return p


def gold(base="e8b54a", dark="8a5a12", light="fff4c2", ridges: float = 0.0, axis="v", engrave=False) -> Painter:
    b, d, l = C(base), C(dark), C(light)

    def p(fi: FaceInfo):
        t = fi.V if fi.face not in ("up", "down") else fi.U * 0.3 + 0.2
        if fi.face == "up":
            t = t * 0 + 0.15
        if fi.face == "down":
            t = t * 0 + 0.85
        col_ = mix(l, b, np.clip(t * 2.0, 0, 1))
        col_ = mix(col_, d, np.clip((t - 0.55) * 1.8, 0, 1))
        if ridges:
            k = (fi.U if axis == "u" else fi.V) * fi.size_units[0 if axis == "u" else 1] / ridges
            rr = np.abs((k - np.floor(k)) - 0.5) * 2
            col_ = shade(col_, (0.5 - rr) * 0.35)
        streak = np.sin((fi.X + fi.Y * 0.7 + fi.Z * 1.3) * 2.1) * 0.06
        col_ = shade(col_, streak + grain(fi, 0.04))
        if engrave and min(fi.w, fi.h) > 5:
            e = (np.abs(fi.U - 0.5) > 0.38) | (np.abs(fi.V - 0.5) > 0.38)
            col_ = np.where(e[..., None], shade(col_, -0.25), col_)
        spark = fi.rng.random(fi.shape) < 0.015
        col_ = np.where(spark[..., None], mix(col_, C("ffffff"), 0.7), col_)
        col_[..., 3] = 1
        return col_
    return p


def hair(base="f4f7fb", shadow="9fb3cc", tip="ffe9a8", along="v", strand=0.9, ragged=0.22, seed=5,
         tip_at_end=True, tip_mix=0.35) -> Painter:
    """Silky silver-white hair; strands run along U or V with a ragged cut-out tip."""
    b, s, tc = C(base), C(shadow), C(tip)

    def p(fi: FaceInfo):
        a_cross = fi.U if along == "v" else fi.V       # across strands
        a_len = fi.V if along == "v" else fi.U         # along strands (0 root .. 1 tip)
        if not tip_at_end:
            a_len = 1 - a_len
        width_units = fi.size_units[0] if along == "v" else fi.size_units[1]
        k = a_cross * width_units / strand
        sid = np.floor(k)
        sf = k - sid
        rnd = _hash(sid, 3.1, fi.cube.origin[0] + fi.cube.origin[2], seed)
        rnd2 = _hash(sid, 7.7, fi.cube.origin[1], seed + 1)
        strand_shade = (rnd - 0.5) * 0.25 - np.abs(sf - 0.5) * 0.35
        col_ = mix(b, s, np.clip(a_len * 0.15 + 0.25 - strand_shade, 0, 1) * 0.55)
        col_ = mix(col_, tc, np.clip((a_len - 0.65) / 0.35, 0, 1) * tip_mix)
        col_ = shade(col_, strand_shade * 0.5 + grain(fi, 0.03))
        length_cut = 1 - ragged * rnd2 - ragged * 0.6 * np.abs(sf - 0.5)
        alpha = (a_len <= length_cut).astype(np.float32)
        gap = (np.abs(sf - 0.5) > 0.47) & (a_len > 0.55)
        alpha = np.where(gap, 0.0, alpha)
        col_[..., 3] = alpha
        return col_
    return p


def flat(color: str, var=0.04, edge=0.0) -> Painter:
    c = C(color)

    def p(fi: FaceInfo):
        col_ = full(fi, c)
        col_ = shade(col_, grain(fi, var))
        if edge and min(fi.w, fi.h) > 3:
            e = (fi.U < 1.0 / fi.w) | (fi.U > 1 - 1.0 / fi.w) | (fi.V < 1.0 / fi.h) | (fi.V > 1 - 1.0 / fi.h)
            col_ = np.where(e[..., None], shade(col_, -edge), col_)
        col_[..., 3] = 1
        return col_
    return p


def gradient_v(top: str, bottom: str, var=0.03) -> Painter:
    a, b = C(top), C(bottom)

    def p(fi: FaceInfo):
        t = fi.V
        if fi.face == "up":
            t = np.zeros_like(t)
        elif fi.face == "down":
            t = np.ones_like(t)
        col_ = mix(a, b, t)
        col_ = shade(col_, grain(fi, var))
        col_[..., 3] = 1
        return col_
    return p


def teeth() -> Painter:
    def p(fi: FaceInfo):
        col_ = mix(C("fffdf2"), C("d8c9a0"), fi.V)
        col_ = shade(col_, grain(fi, 0.04))
        col_[..., 3] = 1
        return col_
    return p


def mouth() -> Painter:
    def p(fi: FaceInfo):
        col_ = mix(C("8e1b2a"), C("3a0710"), np.abs(fi.U - 0.5) * 2)
        col_ = shade(col_, grain(fi, 0.05))
        col_[..., 3] = 1
        return col_
    return p


def eye(iris="ffcf2e", ring="ff8a00", pupil="1a0a00", glint="ffffff", slit=True) -> Painter:
    """Glowing golden eye: radial iris, vertical slit pupil, specular glint."""
    ci, cr, cp, cg = C(iris), C(ring), C(pupil), C(glint)

    def p(fi: FaceInfo):
        du, dv = (fi.U - 0.5) * 2, (fi.V - 0.5) * 2
        r = np.sqrt(du * du + dv * dv)
        col_ = mix(C("fff6c0"), ci, np.clip(r * 1.3, 0, 1))
        col_ = mix(col_, cr, np.clip((r - 0.7) * 3.5, 0, 1))
        if slit:
            pup = (np.abs(du) < 0.16 * (1 - 0.6 * np.abs(dv))) & (np.abs(dv) < 0.8)
        else:
            pup = r < 0.3
        col_ = np.where(pup[..., None], cp, col_)
        g = ((du + 0.38) ** 2 + (dv + 0.38) ** 2) < 0.06
        col_ = np.where(g[..., None], cg, col_)
        col_[..., 3] = 1
        return col_
    return p


def pearl(seed=11) -> Painter:
    """Luminous Dragon Pearl: white-gold core with drifting iridescent swirls."""
    def p(fi: FaceInfo):
        du, dv = (fi.U - 0.5) * 2, (fi.V - 0.5) * 2
        r = np.sqrt(du * du + dv * dv)
        n = fbm(fi.X * 3, fi.Y * 3, fi.Z * 3, 3.0, 3, seed)
        sw = np.sin((fi.X + fi.Y * 1.3 - fi.Z) * 1.7 + n * 6) * 0.5 + 0.5
        col_ = mix(C("fffdf4"), C("ffe08a"), np.clip(r * 0.8, 0, 1))
        col_ = mix(col_, C("b9f0ff"), sw * 0.28)
        col_ = mix(col_, C("ffb0e0"), np.clip(sw - 0.75, 0, 1) * 0.6)
        col_[..., 3] = 1
        return col_
    return p


def flame(core="fffbe0", mid="ffd34d", outer="ff8c1a", along="v", seed=2) -> Painter:
    """Cut-out flame tongues (Dragon Pearl fire, sacred flame motifs)."""
    c, m, o = C(core), C(mid), C(outer)

    def p(fi: FaceInfo):
        a = fi.V if along == "v" else fi.U      # 0 base .. 1 tip
        x = (fi.U if along == "v" else fi.V) - 0.5
        wob = np.sin(a * 9 + seed) * 0.08
        width = 0.5 * (1 - a) ** 0.8
        inside = np.abs(x + wob * a) < width
        col_ = mix(c, m, np.clip(a * 1.5 + np.abs(x) * 1.2, 0, 1))
        col_ = mix(col_, o, np.clip((a - 0.5) * 2 + np.abs(x) * 1.5, 0, 1))
        col_[..., 3] = inside.astype(np.float32)
        return col_
    return p


def cloud(base="ffffff", shadow="d9dff0", gold_="ffe7a3", density=0.55, soft=0.35, seed=4,
          tile: Optional[float] = None) -> Painter:
    """Soft translucent cloud for alpha-blended layers (puffy fbm with gold-lit rims)."""
    b, s, g = C(base), C(shadow), C(gold_)

    def p(fi: FaceInfo):
        if tile:
            # tileable: depends only on atlas UV so scrolling uv_anim keeps flowing
            X = fi.U * fi.w / tile
            Y = fi.V * fi.h / tile
            n = fbm(X * 8, Y * 8, 0 * X, 3.0, 4, seed)
        else:
            n = fbm(fi.X, fi.Y, fi.Z, 3.0, 4, seed)
        du, dv = (fi.U - 0.5) * 2, (fi.V - 0.5) * 2
        edge = np.clip(1.15 - np.maximum(np.abs(du), np.abs(dv)) ** 3, 0, 1)
        a = np.clip((n - (1 - density)) / soft, 0, 1) * edge
        col_ = mix(s, b, np.clip(n * 1.4 - 0.2 + (1 - fi.V) * 0.3, 0, 1))
        col_ = mix(col_, g, np.clip((n - 0.62) * 3, 0, 1) * 0.55)
        col_[..., 3] = a * 0.92
        return col_
    return p


def xiangyun(color="ffd86b", bg_alpha=0.0, seed=1) -> Painter:
    """Auspicious-cloud (xiangyun) spiral motif painted on a face (cut-out gold lines)."""
    c = C(color)

    def p(fi: FaceInfo):
        du, dv = (fi.U - 0.5) * 2, (fi.V - 0.5) * 2
        r = np.sqrt(du * du + dv * dv) + 1e-6
        th = np.arctan2(dv, du)
        spiral = np.sin(th * 1 + r * 9.0 + seed) > 0.55
        ring = np.abs(r - 0.92) < 0.06
        col_ = full(fi, c)
        col_ = shade(col_, (0.5 - r) * 0.3)
        col_[..., 3] = ((spiral & (r < 0.85)) | ring).astype(np.float32)
        return col_
    return p


def shimmer(color="fff2b0", density=0.08, width=0.07, seed=9) -> Painter:
    """Mostly transparent tileable glints for an additive-looking scrolling overlay."""
    c = C(color)

    def p(fi: FaceInfo):
        x = fi.U * fi.w
        y = fi.V * fi.h
        band = np.sin((x + y) * 0.09) * 0.5 + 0.5
        sp = (fi.rng.random(fi.shape) < density * (0.3 + band)).astype(np.float32)
        col_ = full(fi, c)
        col_[..., 3] = np.clip(sp * (0.55 + band * 0.4), 0, 1)
        return col_
    return p


# ------------------------------------------------------------------ scenery materials

def karst_stone(seed=21, base="8d97a3", dark="4b5560", light="c9d1d8", moss="5f7f3a",
                strata=1.8, moss_top=True) -> Painter:
    """Layered limestone of Chinese karst peaks: strata, rain streaks, moss caps."""
    b, d, l, m = C(base), C(dark), C(light), C(moss)

    def p(fi: FaceInfo):
        X, Y, Z = fi.X, fi.Y, fi.Z
        n = fbm(X, Y * 0.6, Z, 6.0, 4, seed)
        layer = np.sin((Y + n * 6) / strata * math.pi) * 0.5 + 0.5
        col_ = mix(d, b, np.clip(n * 1.2, 0, 1))
        col_ = mix(col_, l, np.clip(layer - 0.6, 0, 1) * 1.3)
        streak = fbm(X * 4, Y * 0.15, Z * 4, 4.0, 2, seed + 3)
        col_ = shade(col_, (streak - 0.5) * 0.35)
        crack = np.abs(fbm(X * 1.3, Y * 1.3, Z * 1.3, 5.0, 3, seed + 9) - 0.5) < 0.015
        col_ = np.where(crack[..., None], shade(col_, -0.45), col_)
        if moss_top:
            mt = np.clip((fbm(X, Y, Z, 3.0, 3, seed + 5) - 0.55) * 4, 0, 1)
            if fi.face == "up":
                col_ = mix(col_, m, np.clip(mt + 0.45, 0, 1))
            else:
                col_ = mix(col_, m, mt * np.clip(1.2 - fi.V * 6, 0, 1))
        col_ = shade(col_, grain(fi, 0.04))
        col_[..., 3] = 1
        return col_
    return p


def gold_veins(seed=21, color="ffd34a", hot="fff6c8", thickness=0.035) -> Painter:
    """Glow-layer companion of karst_stone: only the golden mineral veins are opaque."""
    c, h = C(color), C(hot)

    def p(fi: FaceInfo):
        X, Y, Z = fi.X, fi.Y, fi.Z
        v1 = np.abs(fbm(X * 0.9, Y * 0.7, Z * 0.9, 7.0, 3, seed + 40) - 0.5)
        v2 = np.abs(fbm(X * 1.7, Y * 1.1, Z * 1.7, 5.0, 2, seed + 41) - 0.5)
        vein = (v1 < thickness) | (v2 < thickness * 0.6)
        core = (v1 < thickness * 0.35)
        col_ = full(fi, c)
        col_ = np.where(core[..., None], h, col_)
        col_[..., 3] = vein.astype(np.float32)
        return col_
    return p


def bronze_coin(text_seed=1) -> Painter:
    """Ancient round coin with a square hole and four raised characters (fang kong qian)."""
    def p(fi: FaceInfo):
        du, dv = (fi.U - 0.5) * 2, (fi.V - 0.5) * 2
        r = np.sqrt(du * du + dv * dv)
        col_ = mix(C("ffe58a"), C("c88a1e"), np.clip(r * 0.9 + dv * 0.2, 0, 1))
        rim = (r > 0.82) & (r < 1.0)
        col_ = np.where(rim[..., None], shade(col_, 0.25), col_)
        sq = (np.abs(du) < 0.24) & (np.abs(dv) < 0.24)
        sq_rim = (np.abs(du) < 0.34) & (np.abs(dv) < 0.34) & ~sq
        col_ = np.where(sq_rim[..., None], shade(col_, 0.2), col_)
        # four characters: abstract raised strokes top/bottom/left/right
        rng = np.random.default_rng(text_seed)
        strokes = np.zeros(fi.shape, dtype=bool)
        for cx, cy in ((0, -0.58), (0, 0.58), (-0.58, 0), (0.58, 0)):
            for _ in range(4):
                if rng.random() < 0.5:
                    y0 = cy + rng.uniform(-0.15, 0.15)
                    strokes |= (np.abs(dv - y0) < 0.035) & (np.abs(du - cx) < 0.14)
                else:
                    x0 = cx + rng.uniform(-0.12, 0.12)
                    strokes |= (np.abs(du - x0) < 0.035) & (np.abs(dv - cy) < 0.16)
        col_ = np.where(strokes[..., None], shade(col_, 0.35), col_)
        col_[..., 3] = ((r <= 1.0) & ~sq).astype(np.float32)
        return col_
    return p


def lightning_core(seed=3) -> Painter:
    def p(fi: FaceInfo):
        x = np.abs(fi.U - 0.5) * 2
        col_ = mix(C("ffffff"), C("ffe680"), np.clip(x * 1.4, 0, 1))
        col_ = mix(col_, C("7fd6ff"), np.clip((x - 0.75) * 4, 0, 1))
        col_[..., 3] = 1
        return col_
    return p


def energy_bands(color="ffd760", hot="fffbe8", seed=6) -> Painter:
    """Tileable flowing energy for scrolling (uv_anim) beams and rings."""
    c, h = C(color), C(hot)

    def p(fi: FaceInfo):
        x = fi.U * fi.w
        y = fi.V * fi.h
        n = fbm(x * 0.2, y * 0.2, 0 * x, 4.0, 3, seed)
        b = np.sin(y * 0.35 + n * 8) * 0.5 + 0.5
        col_ = mix(c, h, b ** 3)
        col_[..., 3] = np.clip(0.35 + b * 0.65, 0, 1)
        return col_
    return p


# ------------------------------------------------------------------ cube-local helpers

def local(fi: FaceInfo):
    """Texel position normalised to the cube box (0..1 on each axis, rest pose)."""
    (ox, oy, oz), (sx, sy, sz) = fi.cube.origin, fi.cube.size
    i = fi.cube.inflate
    lx = (fi.X - (ox - i)) / max(sx + 2 * i, 1e-6)
    ly = (fi.Y - (oy - i)) / max(sy + 2 * i, 1e-6)
    lz = (fi.Z - (oz - i)) / max(sz + 2 * i, 1e-6)
    return np.clip(lx, 0, 1), np.clip(ly, 0, 1), np.clip(lz, 0, 1)


def scale_plate(n=3, lateral="x", depth=0.42, rim="f8d66d", rim_dark="9a6b12", hi="8ff0bf", mid="22a06a",
                dark="0b4632", deep="05261b", seed=13, flip_lateral=False) -> Painter:
    """Armour-like jade scale plate whose trailing (+Z) edge is cut into gold-rimmed scallops.

    lateral: the cube axis running across the plate ("x" for top/bottom plates, "y" for flank plates).
    """
    c_rim, c_rimd, c_hi, c_mid, c_dark, c_deep = C(rim), C(rim_dark), C(hi), C(mid), C(dark), C(deep)

    def p(fi: FaceInfo):
        lx, ly, lz = local(fi)
        s = lx if lateral == "x" else ly
        if flip_lateral:
            s = 1 - s
        k = s * n
        j = np.floor(np.minimum(k, n - 1e-4))
        f = k - j
        d = (f - 0.5) * 2
        edge = 1 - depth * (1 - np.sqrt(np.clip(1 - d * d, 0, 1)))
        t = lz
        n1 = fbm(fi.X * 2, fi.Y * 2, fi.Z * 2, 3.0, 3, seed)
        tt = np.clip(t / np.maximum(edge, 1e-3), 0, 1)
        col_ = ramp([(0.0, "0e5a3f"), (0.45, "1f9466"), (0.85, "5fd6a0"), (1.0, "aef5cf")],
                    tt * 0.85 + (n1 - 0.5) * 0.35 + 0.05)
        # inner sub-scales (fine texture inside each scallop)
        sub = np.sin(d * 9.0 + 1.3) * np.sin(tt * 11.0) * 0.5 + 0.5
        col_ = shade(col_, (sub - 0.5) * 0.10)
        keel = np.exp(-(d * 2.6) ** 2) * tt
        col_ = shade(col_, keel * 0.22 - (1 - tt) * 0.25)
        dist = edge - t                      # distance (in plate-length units) from the trailing edge
        rim_w = 0.12
        line = np.clip(1 - np.abs(dist - rim_w - 0.025) / 0.025, 0, 1)
        col_ = mix(col_, c_deep, line * 0.8)
        g = mix(c_rim, c_rimd, np.clip((rim_w - dist) / rim_w, 0, 1) ** 1.5)
        g = shade(g, np.exp(-(d * 1.6) ** 2) * 0.3)
        col_ = mix(col_, g, (dist < rim_w).astype(np.float32))
        col_ = shade(col_, grain(fi, 0.03))
        alpha = (t <= edge).astype(np.float32)
        col_[..., 3] = alpha
        return col_
    return p


def fin_spikes(n=2, lean=0.82, base_h=0.22, spine="ffd75e", spine_dark="b07812", membrane="b3172b",
               membrane_tip="f0a23a", seed=31) -> Painter:
    """Dorsal fin plane (YZ): gold spines leaning back with a crimson-to-amber membrane."""
    c_sp, c_spd, c_m, c_mt = C(spine), C(spine_dark), C(membrane), C(membrane_tip)

    def p(fi: FaceInfo):
        lx, ly, lz = local(fi)
        k = lz * n
        j = np.floor(np.minimum(k, n - 1e-4))
        f = k - j
        up = np.where(f <= lean, base_h + (1 - base_h) * np.clip(f / lean, 0, 1) ** 1.5,
                      1 - (1 - base_h * 1.2) * np.clip((f - lean) / (1 - lean), 0, 1) ** 0.55)
        inside = ly <= up
        # spine ray from (0.1, 0) to (lean, 1)
        fx = 0.08 + (lean - 0.08) * ly
        ray = np.abs(f - fx) < 0.07 + 0.05 * (1 - ly)
        col_ = mix(c_m, c_mt, ly ** 1.2)
        col_ = shade(col_, (np.sin(f * 40) * 0.5 + 0.5) * 0.08 - 0.04)
        sp = mix(c_sp, c_spd, np.clip(np.abs(f - fx) / 0.12, 0, 1))
        col_ = np.where(ray[..., None], sp, col_)
        rimm = inside & (ly > up - 0.07)
        col_ = np.where(rimm[..., None], mix(col_, c_sp, 0.75), col_)
        col_ = shade(col_, grain(fi, 0.03))
        col_[..., 3] = inside.astype(np.float32)
        return col_
    return p


def hair_z(base="f5f8fc", shadow="a9bbd3", tip="ffe7a0", strand=0.75, ragged=0.28, seed=5, tip_mix=0.45,
           cross="y", taper=0.35, root_shadow=0.35) -> Painter:
    """Hair card running along +Z (root at the front, ragged tip at the back).

    cross: the cube axis across the strands. taper narrows the card toward the tip.
    """
    b, s, tc = C(base), C(shadow), C(tip)

    def p(fi: FaceInfo):
        lx, ly, lz = local(fi)
        a_len = lz
        a_cross = ly if cross == "y" else lx
        width_units = (fi.cube.size[1] if cross == "y" else fi.cube.size[0]) or 1
        k = a_cross * width_units / strand
        sid = np.floor(k)
        sf = k - sid
        rnd = _hash(sid, 3.1, fi.cube.origin[0] * 1.7 + fi.cube.origin[2], seed)
        rnd2 = _hash(sid, 7.7, fi.cube.origin[1], seed + 1)
        wave = np.sin(a_len * 6.0 + rnd * 6.0) * 0.04
        strand_shade = (rnd - 0.5) * 0.3 - np.abs(sf - 0.5) * 0.4
        col_ = mix(b, s, np.clip((1 - a_len) * root_shadow + 0.2 - strand_shade, 0, 1) * 0.6)
        col_ = mix(col_, tc, np.clip((a_len - 0.6) / 0.4, 0, 1) * tip_mix)
        col_ = shade(col_, strand_shade * 0.5 + grain(fi, 0.025))
        # taper toward the tip and ragged ends
        half = 0.5 * (1 - taper * a_len ** 1.3)
        within = np.abs(a_cross - 0.5 + wave) <= half
        length_cut = 1 - ragged * rnd2 - ragged * 0.5 * np.abs(sf - 0.5)
        alpha = (within & (a_len <= length_cut)).astype(np.float32)
        gap = (np.abs(sf - 0.5) > 0.46) & (a_len > 0.5)
        alpha = np.where(gap, 0.0, alpha)
        col_[..., 3] = alpha
        return col_
    return p


def whisker(root="fff3cf", tip="f2b83a", seed=8) -> Painter:
    a, b = C(root), C(tip)

    def p(fi: FaceInfo):
        lx, ly, lz = local(fi)
        col_ = mix(a, b, lz * 0.8)
        col_ = shade(col_, np.sin(lz * 30 + seed) * 0.05 + grain(fi, 0.04))
        if fi.face in ("down",):
            col_ = shade(col_, -0.2)
        col_[..., 3] = 1
        return col_
    return p


def ivory_claw(base="fff3d0", tip="e2b04a", dark="7a5212") -> Painter:
    """Polished claw: pale gold at the root deepening to burnished gold at the tip."""
    b, t, d = C(base), C(tip), C(dark)

    def p(fi: FaceInfo):
        lx, ly, lz = local(fi)
        a = 1 - lz           # claws are modelled pointing to -Z
        col_ = mix(b, t, np.clip(a * 1.2, 0, 1))
        col_ = mix(col_, d, np.clip((a - 0.8) * 4, 0, 1))
        col_ = shade(col_, grain(fi, 0.04) + (0.5 - ly) * 0.1)
        col_[..., 3] = 1
        return col_
    return p


def nose_pad(seed=17) -> Painter:
    """Bulbous dragon nose: jade with a golden band and darker nostril shading."""
    def p(fi: FaceInfo):
        lx, ly, lz = local(fi)
        n = fbm(fi.X * 2, fi.Y * 2, fi.Z * 2, 2.5, 3, seed)
        col_ = ramp([(0, "0f5a40"), (0.5, "23a26f"), (1, "79e3b1")], ly * 0.8 + (n - 0.5) * 0.4)
        band = np.abs(ly - 0.82) < 0.07
        col_ = np.where(band[..., None], mix(col_, C("f5cc58"), 0.9), col_)
        col_ = shade(col_, grain(fi, 0.03))
        col_[..., 3] = 1
        return col_
    return p


def jewel(core="fff6d6", mid="ff5a3c", edge="8a0f1e") -> Painter:
    """Faceted ruby/fire jewel (glow layer)."""
    c, m, e = C(core), C(mid), C(edge)

    def p(fi: FaceInfo):
        du, dv = (fi.U - 0.5) * 2, (fi.V - 0.5) * 2
        r = np.maximum(np.abs(du), np.abs(dv))
        col_ = mix(c, m, np.clip(r * 1.4, 0, 1))
        col_ = mix(col_, e, np.clip((r - 0.75) * 4, 0, 1))
        fac = (np.abs(du - dv) < 0.08) | (np.abs(du + dv) < 0.08)
        col_ = np.where(fac[..., None], shade(col_, 0.35), col_)
        col_[..., 3] = 1
        return col_
    return p


def periodic_noise(W, H, cells=8, octaves=4, seed=0):
    """Tileable value-noise fbm on a W x H grid (period = whole image)."""
    tot = np.zeros((H, W), dtype=np.float32)
    norm = 0.0
    amp = 1.0
    rng = np.random.default_rng(seed)
    for o in range(octaves):
        cx, cy = cells * (2 ** o), cells * (2 ** o) * H // W if H != W else cells * (2 ** o)
        cy = max(1, cy)
        lat = rng.random((cy, cx)).astype(np.float32)
        x = np.arange(W) / W * cx
        y = np.arange(H) / H * cy
        X, Y = np.meshgrid(x, y)
        ix, iy = np.floor(X).astype(int), np.floor(Y).astype(int)
        fx, fy = X - ix, Y - iy
        ux, uy = fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy)
        a = lat[iy % cy, ix % cx]
        b = lat[iy % cy, (ix + 1) % cx]
        c = lat[(iy + 1) % cy, ix % cx]
        d = lat[(iy + 1) % cy, (ix + 1) % cx]
        tot += amp * ((a * (1 - ux) + b * ux) * (1 - uy) + (c * (1 - ux) + d * ux) * uy)
        norm += amp
        amp *= 0.55
    return tot / norm


def cloud_tile(P=128, seed=4, base="ffffff", shadow="cfd8ea", gold_="ffe4a0", density=0.5, soft=0.32,
               alpha_max=0.85, streak=0.0) -> np.ndarray:
    """A P x P tileable mist/cloud RGBA tile (float). Tile it 2x2 for uv_anim scrolling."""
    n = periodic_noise(P, P, 4, 5, seed)
    if streak:
        n2 = periodic_noise(P, P, 2, 3, seed + 7)
        n = n * (1 - streak) + n2 * streak
    a = np.clip((n - (1 - density)) / soft, 0, 1) ** 1.3
    t = np.clip((n - 0.3) * 1.6, 0, 1)
    rgb = mix(C(shadow), C(base), t)
    rgb = mix(rgb, C(gold_), np.clip((n - 0.68) * 3.5, 0, 1) * 0.6)
    rgb[..., 3] = a * alpha_max
    return rgb


def dragon_scales(axis=(0.0, 10.0), along="z", row=2.0, col=2.1, nominal_r=5.0, seed=3,
                  root="073323", body="1a9165", edge="86f2c4", rim="f7d266", rim_dark="9c6a16",
                  outline="0b4a34", top="0b5a3f", top_y=None, span=12.0, belly="f1cd76", belly_y=None,
                  rim_w=0.12) -> Painter:
    """Overlapping imperial scales v2: deep emerald root, luminous jade free edge, fine gold rim.

    along="z": scales run down a body lying on Z, axis=(x, y) of the body centre line.
    along="y": scales run down a limb hanging on Y, axis=(x, z) of the limb centre line.
    """
    c_root, c_body, c_edge = C(root), C(body), C(edge)
    c_rim, c_rimd, c_out, c_top = C(rim), C(rim_dark), C(outline), C(top)

    def p(fi: FaceInfo):
        X, Y, Z = fi.X, fi.Y, fi.Z
        if along == "z":
            Lc = Z
            ang = np.arctan2(Y - axis[1], X - axis[0])
            hgt = Y
        else:
            Lc = -Y
            ang = np.arctan2(Z - axis[1], X - axis[0])
            hgt = Y
        circ = ang * nominal_r
        rowf = Lc / row
        r0 = np.floor(rowf)
        best_v = np.full(fi.shape, -1.0, dtype=np.float32)
        best_u = np.zeros(fi.shape, dtype=np.float32)
        best_k = np.zeros(fi.shape, dtype=np.float32)
        for dr in (0, -1, -2):
            k = r0 + dr
            stagger = np.mod(k, 2) * 0.5
            cf = circ / col + stagger
            cc = np.floor(cf) + 0.5
            u = cf - cc
            v = (Lc - k * row) / (row * 1.8)
            hw = 0.5 * np.sqrt(np.clip(1 - v * v, 0, 1)) + 0.03
            inside = (v >= 0) & (v <= 1) & (np.abs(u) <= hw)
            best_v = np.where(inside, v, best_v)
            best_u = np.where(inside, u / np.maximum(hw, 1e-3), best_u)
            best_k = np.where(inside, k * 131 + cc, best_k)
        e = np.sqrt(np.clip(best_u ** 2 * 0.7 + best_v ** 2, 0, 4))
        rnd = _hash(best_k, best_k * 0.37, 1.0, seed)
        col_ = ramp([(0.0, root), (0.35, body), (0.82, edge), (1.0, edge)],
                    np.clip(best_v * 1.05 + (rnd - 0.5) * 0.12, 0, 1))
        # dorsal darkening
        if top_y is not None:
            tdark = np.clip((hgt - top_y) / 3.0, 0, 1)
            col_ = mix(col_, shade(np.broadcast_to(c_top, col_.shape).copy(), (best_v - 0.5) * 0.35), tdark * 0.55)
        # specular crescent near the free edge
        spec = np.exp(-((e - 0.68) / 0.1) ** 2) * np.exp(-(best_u * 1.8) ** 2)
        col_ = shade(col_, spec * 0.3 + (rnd - 0.5) * 0.08)
        g = mix(c_rim, c_rimd, np.clip((e - (1 - rim_w)) / rim_w, 0, 1))
        col_ = mix(col_, g, np.clip((e - (1 - rim_w * 1.6)) / (rim_w * 0.5), 0, 1))
        col_ = mix(col_, c_out, np.clip((e - 0.985) * 40, 0, 1) * 0.7)
        col_ = np.where((best_v < 0)[..., None], c_root, col_)
        if belly_y is not None:
            bel = np.clip((belly_y - hgt) * 0.5, 0, 1)
            col_ = mix(col_, C(belly), bel)
        col_ = shade(col_, grain(fi, 0.025))
        col_[..., 3] = 1
        return col_
    return p


def glow_halo(color="ffe9a8", core="fffdf0", power=1.6, alpha=0.9) -> Painter:
    """Radial soft glow for crossed halo planes (alpha-blended)."""
    c, k = C(color), C(core)

    def p(fi: FaceInfo):
        du, dv = (fi.U - 0.5) * 2, (fi.V - 0.5) * 2
        r = np.sqrt(du * du + dv * dv)
        a = np.clip(1 - r, 0, 1) ** power
        col_ = mix(c, k, np.clip(1 - r * 1.6, 0, 1))
        col_[..., 3] = a * alpha
        return col_
    return p


def hair_locks(base="ffffff", shadow="bccbe0", tip="ffe08f", lock=1.7, seed=5, tip_mix=0.5, cross="y",
               min_len=0.55, curl=0.06, root_shadow=0.4) -> Painter:
    """Flame-like locks of hair on a card running along +Z: separate pointed wisps of uneven length."""
    b, s, tc = C(base), C(shadow), C(tip)

    def p(fi: FaceInfo):
        lx, ly, lz = local(fi)
        a_len = lz
        a_cross = ly if cross == "y" else lx
        width_units = max(fi.cube.size[1] if cross == "y" else fi.cube.size[0], 1e-3)
        nl = max(1, int(round(width_units / lock)))
        alpha = np.zeros(fi.shape, dtype=np.float32)
        col_ = np.zeros(fi.shape + (4,), dtype=np.float32)
        oseed = fi.cube.origin[0] * 1.7 + fi.cube.origin[2] * 0.3 + fi.cube.origin[1]
        for j in range(nl + 1):
            cj = (j + 0.5 * (_hash(j, 1.3, oseed, seed) - 0.5)) / nl
            ln = min_len + (1 - min_len) * _hash(j, 2.9, oseed, seed + 3)
            hw = (0.5 / nl) * (0.72 + 0.4 * _hash(j, 4.1, oseed, seed + 5))
            t = np.clip(a_len / ln, 0, 1.5)
            bend = curl * np.sin(t * 3.2 + j * 1.7) * t
            off = a_cross - cj - bend
            width = hw * (1 - t ** 1.25) + (0.5 / nl) * 0.5 * np.clip(1 - a_len / 0.12, 0, 1)
            m = (np.abs(off) < width) & (t <= 1)
            sf = np.clip(off / np.maximum(width, 1e-3), -1, 1)
            strand = np.sin((a_cross * width_units / 0.35) + j * 2.1) * 0.5 + 0.5
            c = mix(b, s, np.clip(np.abs(sf) ** 1.5 * 0.75 + (1 - t) * root_shadow * 0.6 + strand * 0.15, 0, 1))
            c = mix(c, tc, np.clip((t - 0.55) / 0.45, 0, 1) * tip_mix)
            col_ = np.where(m[..., None], c, col_)
            alpha = np.maximum(alpha, m.astype(np.float32))
        col_ = shade(col_, grain(fi, 0.02))
        col_[..., 3] = alpha
        return col_
    return p


def nose_scales(seed=17) -> Painter:
    """Upturned dragon nose: fine jade scales, golden ridge band and dark nostril pits on the front."""
    sc = dragon_scales(axis=(0.0, 13.0), row=0.9, col=0.9, nominal_r=3.0, seed=seed, top_y=15.5)

    def p(fi: FaceInfo):
        col_ = sc(fi)
        lx, ly, lz = local(fi)
        band = np.abs(ly - 0.86) < 0.06
        col_ = np.where(band[..., None], mix(col_, C("f5cc58"), 0.85), col_)
        if fi.face == "north":
            for cx in (0.27, 0.73):
                d = ((lx - cx) / 0.13) ** 2 + ((ly - 0.66) / 0.12) ** 2
                pit = d < 1
                rim = (d >= 1) & (d < 1.7)
                col_ = np.where(rim[..., None], mix(col_, C("e9b84a"), 0.9), col_)
                col_ = np.where(pit[..., None], C("1a0b06"), col_)
        col_[..., 3] = 1
        return col_
    return p


def dragon_eye(iris="ffd84a", hot="fff8d0", ring="ff8f12", pupil="160600", glint="ffffff") -> Painter:
    """Glowing golden dragon eye: radial-streaked iris, thin vertical slit, hot core and glint."""
    ci, ch, cr, cp, cg = C(iris), C(hot), C(ring), C(pupil), C(glint)

    def p(fi: FaceInfo):
        du, dv = (fi.U - 0.5) * 2, (fi.V - 0.5) * 2
        r = np.sqrt(du * du + dv * dv)
        th = np.arctan2(dv, du)
        streak = np.sin(th * 14) * 0.5 + 0.5
        col_ = mix(ch, ci, np.clip(r * 1.5, 0, 1))
        col_ = shade(col_, (streak - 0.5) * 0.12 * np.clip(r * 2, 0, 1))
        col_ = mix(col_, cr, np.clip((r - 0.72) * 3.0, 0, 1))
        pup = np.abs(du) < 0.09 * np.sqrt(np.clip(1 - dv * dv, 0, 1)) + 0.02
        col_ = np.where((pup & (np.abs(dv) < 0.86))[..., None], cp, col_)
        g = ((du + 0.42) ** 2 + (dv + 0.4) ** 2) < 0.03
        col_ = np.where(g[..., None], cg, col_)
        col_[..., 3] = 1
        return col_
    return p


# ------------------------------------------------------------------ VFX motifs

TRIGRAMS = [(1, 1, 1), (0, 1, 1), (1, 0, 1), (0, 0, 1), (1, 1, 0), (0, 1, 0), (1, 0, 0), (0, 0, 0)]


def sigil(gold="ffd451", hot="fff7d6", deep="d98a12", seed=1) -> Painter:
    """Golden celestial sigil: double rim, the eight trigrams, a ring of auspicious cloud
    scrolls and a flaming pearl at the centre. Black/transparent elsewhere (additive-friendly)."""
    g, h, d = C(gold), C(hot), C(deep)

    def p(fi: FaceInfo):
        du, dv = (fi.U - 0.5) * 2, (fi.V - 0.5) * 2
        r = np.sqrt(du * du + dv * dv) + 1e-6
        th = np.arctan2(dv, du)
        m = np.zeros(fi.shape, dtype=bool)
        hotm = np.zeros(fi.shape, dtype=bool)
        m |= np.abs(r - 0.955) < 0.022
        m |= np.abs(r - 0.885) < 0.008
        m |= np.abs(r - 0.70) < 0.012
        m |= np.abs(r - 0.47) < 0.014
        m |= np.abs(r - 0.43) < 0.006
        # eight trigrams between 0.74 and 0.86
        for k, lines in enumerate(TRIGRAMS):
            a0 = k * math.pi / 4
            da = np.angle(np.exp(1j * (th - a0)))
            ang_w = np.abs(da) * r                      # tangential distance
            for j, solid in enumerate(lines):
                rr = 0.765 + j * 0.04
                band = np.abs(r - rr) < 0.012
                if solid:
                    m |= band & (ang_w < 0.085)
                else:
                    m |= band & (ang_w < 0.085) & (ang_w > 0.022)
        # cloud scrolls: 12 spirals in the middle ring
        n = 12
        seg = np.mod(th, 2 * math.pi / n) / (2 * math.pi / n) - 0.5      # -0.5..0.5
        x = seg * 2 * math.pi / n * 0.585 / 0.11
        y = (r - 0.585) / 0.11
        rr = np.sqrt(x * x + y * y)
        sp = np.arctan2(y, x)
        spiral = np.abs(np.mod(sp + rr * 7.5, 2 * math.pi) - math.pi) < 0.55
        m |= spiral & (rr < 0.95) & (rr > 0.18)
        # rays between the rings
        rays = (np.abs(np.angle(np.exp(1j * th * 24))) < 0.06) & (r > 0.48) & (r < 0.69)
        m |= rays
        # central flaming pearl
        hotm |= r < 0.13
        flame = (r < 0.24 + 0.08 * np.sin(th * 7 + r * 20)) & (r >= 0.13)
        m |= flame & (np.abs(np.sin(th * 7 + r * 25)) > 0.3)
        col_ = full(fi, g)
        col_ = mix(col_, d, np.clip((r - 0.5) * 1.2, 0, 1) * 0.5)
        col_ = np.where(hotm[..., None], h, col_)
        a = (m | hotm).astype(np.float32)
        col_[..., :3] *= a[..., None]
        col_[..., 3] = a
        return col_
    return p


def pine(seed=3, needles="2f5d34", dark="17331d", trunk="5a3a22") -> Painter:
    """Cut-out stylised pine silhouette (tiers of needles) for crossed planes."""
    cn, cd, ct = C(needles), C(dark), C(trunk)

    def p(fi: FaceInfo):
        x = (fi.U - 0.5) * 2
        y = 1 - fi.V                       # 0 bottom .. 1 top
        tiers = 4
        k = y * tiers
        f = k - np.floor(k)
        w = (1 - y) * 0.95 * (0.55 + 0.45 * (1 - f))
        foliage = (np.abs(x) < w) & (y > 0.18)
        trunk_m = (np.abs(x) < 0.07) & (y <= 0.3)
        col_ = np.where(foliage[..., None], mix(cn, cd, np.clip(f * 0.8 + np.abs(x), 0, 1)), ct)
        col_ = shade(col_, grain(fi, 0.06))
        col_[..., 3] = (foliage | trunk_m).astype(np.float32)
        return col_
    return p


def jade_disc(base="3bb37e", dark="14583c", light="a8f0c9") -> Painter:
    def p(fi: FaceInfo):
        du, dv = (fi.U - 0.5) * 2, (fi.V - 0.5) * 2
        r = np.sqrt(du * du + dv * dv)
        n = fbm(fi.X * 3, fi.Y * 3, fi.Z * 3, 2.0, 3, 7)
        col_ = mix(C(dark), C(base), np.clip(n * 1.4 - 0.1, 0, 1))
        col_ = mix(col_, C(light), np.clip(n - 0.62, 0, 1) * 2)
        dots = (np.abs(np.sin(du * 22) * np.sin(dv * 22)) > 0.85) & (r > 0.4) & (r < 0.92)
        col_ = np.where(dots[..., None], shade(col_, 0.25), col_)
        col_[..., 3] = ((r <= 1.0) & (r >= 0.34)).astype(np.float32) if fi.face in ("north", "south") else 1
        return col_
    return p


def porcelain(seed=4) -> Painter:
    """Blue-and-white imperial porcelain with cloud-scroll bands."""
    def p(fi: FaceInfo):
        lx, ly, lz = local(fi)
        col_ = full(fi, C("f4f6fa"))
        band = (np.abs(ly - 0.25) < 0.04) | (np.abs(ly - 0.8) < 0.035)
        th = (lx + lz) * 9
        scroll = (np.abs(np.sin(th * 2 + ly * 14)) > 0.75) & (ly > 0.35) & (ly < 0.7)
        col_ = np.where((band | scroll)[..., None], C("1f4fa8"), col_)
        col_ = shade(col_, grain(fi, 0.03))
        col_[..., 3] = 1
        return col_
    return p


def storm_cloud(seed=8, density=0.55) -> Painter:
    """Dark churning thunderhead with gold-lit edges (alpha-blended)."""
    def p(fi: FaceInfo):
        n = fbm(fi.X * 0.5, fi.Y * 0.5, fi.Z * 0.5, 6.0, 4, seed)
        du, dv = (fi.U - 0.5) * 2, (fi.V - 0.5) * 2
        r = np.sqrt(du * du + dv * dv)
        a = np.clip((n - (1 - density)) / 0.3, 0, 1) * np.clip((1.0 - r) * 3, 0, 1)
        col_ = mix(C("1d2233"), C("5b6380"), np.clip(n * 1.3 - 0.2, 0, 1))
        col_ = mix(col_, C("ffd77a"), np.clip((n - 0.7) * 4, 0, 1) * 0.35)
        col_[..., 3] = a * 0.92
        return col_
    return p


def ring_band(color="ffd760", hot="fffbe8", inner=0.72, soft=0.1) -> Painter:
    """Flat glowing ring for shockwaves (additive)."""
    c, h = C(color), C(hot)

    def p(fi: FaceInfo):
        du, dv = (fi.U - 0.5) * 2, (fi.V - 0.5) * 2
        r = np.sqrt(du * du + dv * dv)
        a = np.clip(1 - np.abs(r - (1 + inner) / 2) / ((1 - inner) / 2 + soft), 0, 1) ** 1.5
        a = a * (r < 1.0)
        col_ = mix(c, h, a ** 2)
        col_[..., :3] *= a[..., None]
        col_[..., 3] = a
        return col_
    return p


def toon_cloud(rim="f3c75a", top="ffffff", bottom="c9d3ea", seed=2) -> Painter:
    """Stylised Chinese auspicious-cloud billow: white body, cool shading, gold outline and a spiral."""
    r, t, b = C(rim), C(top), C(bottom)

    def p(fi: FaceInfo):
        lx, ly, lz = local(fi)
        col_ = mix(b, t, np.clip(ly * 1.4 - 0.1, 0, 1))
        du, dv = (fi.U - 0.5) * 2, (fi.V - 0.5) * 2
        edge = np.maximum(np.abs(du), np.abs(dv))
        col_ = mix(col_, r, np.clip((edge - 0.86) * 14, 0, 1))
        if fi.face in ("north", "south", "east", "west"):
            rr = np.sqrt(du * du + dv * dv) + 1e-6
            th = np.arctan2(dv, du)
            spiral = (np.abs(np.mod(th + rr * 9.0 + seed, 2 * math.pi) - math.pi) < 0.35) & (rr < 0.62) & (rr > 0.1)
            col_ = np.where(spiral[..., None], mix(col_, r, 0.85), col_)
        col_ = shade(col_, grain(fi, 0.015))
        col_[..., 3] = 1
        return col_
    return p
