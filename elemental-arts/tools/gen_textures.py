"""Generates every texture of the Elemental Arts resource pack.

* Earth entity atlas (256x256, 16 material regions of 64x64). Pixels whose alpha
  is below 255 glow: the entities use the `entity_emissive_alpha` material, where
  transparency in the texture means emissive strength, not see-through.
* Earth particle atlas (256x256).
* Item icons (32x32) for the Codex and the five Earth arts.
* UI icons (rank gems, element orbs, menu glyphs) and the pack icons.

Region coordinates are written to tools/build/atlas_regions.json so the model and
particle generators can map faces/UVs to them.
"""
from __future__ import annotations

import json
import math
import os
import numpy as np
from PIL import Image

from artlib import (fbm, voronoi, rng, smoothstep, ramp, quantize, rgba, to_image, relief,
                    draw_lines_mask, poly_mask, crack_walk, outline, paste, hexrgb, value_noise)

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
RP = os.path.join(ROOT, 'packs', 'resource_packs', 'elemental_arts_rp')
BP = os.path.join(ROOT, 'packs', 'behavior_packs', 'elemental_arts_bp')
BUILD = os.path.join(HERE, 'build')
S = 64

# ----------------------------------------------------------------------------
# Material regions (64x64 each)
# ----------------------------------------------------------------------------

BASALT = [(0, '#1b1816'), (0.22, '#2c2724'), (0.42, '#403934'), (0.6, '#554c44'), (0.78, '#6c6156'), (1, '#877a6b')]
BASALT_WARM = [(0, '#211a15'), (0.22, '#352a22'), (0.42, '#4b3c30'), (0.6, '#62503f'), (0.78, '#7b6650'), (1, '#9a8266')]
GRANITE = [(0, '#3f3a35'), (0.2, '#5c554d'), (0.4, '#7a7267'), (0.6, '#958c7f'), (0.8, '#ada395'), (1, '#c8bfae')]
HEAT = [(0, '#2a0f06'), (0.3, '#7a220a'), (0.55, '#d4520f'), (0.75, '#ff9a2e'), (0.9, '#ffd36b'), (1, '#fff3c4')]


def stone_field(seed: int, cells: int = 11, crev: float = 0.45):
    n = fbm(S, S, 4, 4, seed)
    d1, d2, idx = voronoi(S, S, cells, seed + 1)
    r = rng(seed + 2)
    cellv = r.random(idx.max() + 1)[idx]
    edge = smoothstep(0.0, 2.4, d2 - d1)
    dome = relief(-d1, 0.32)
    t = 0.47 + 0.30 * (n - 0.5) + 0.20 * (cellv - 0.5) + 0.25 * dome
    t = t * ((1 - crev) + crev * edge)
    sp = r.random((S, S))
    t += (sp > 0.94) * 0.09 - (sp < 0.04) * 0.08
    return t, edge


def region_basalt(seed=11, stops=BASALT):
    t, _ = stone_field(seed)
    return rgba(ramp(quantize(t, 12), stops))


def region_strata(seed=21):
    y = np.arange(S)[:, None] * np.ones((1, S))
    warp = (fbm(S, S, 2, 3, seed) - 0.5) * 10
    band = (y + warp) / S * 7.0
    cols = ['#7a6248', '#5b4a3a', '#8c7a5c', '#4a4038', '#9b8462', '#6a5a48', '#3e3630']
    bi = np.floor(band).astype(int) % len(cols)
    base = np.array([hexrgb(c) for c in cols], dtype=float)[bi]
    grain = fbm(S, S, 8, 3, seed + 3) - 0.5
    frac = band - np.floor(band)
    lip = (frac < 0.12) * -0.18 + (frac > 0.9) * 0.10   # dark seam + light lip per layer
    mult = 1.0 + quantize(np.clip(grain * 0.7 + lip + 0.5, 0, 1), 8) - 0.5
    return rgba(np.clip(base * mult[..., None], 0, 255))


def region_moss(seed=31):
    stone = region_basalt(seed, BASALT)
    y = np.arange(S)[:, None] / S
    n = fbm(S, S, 4, 4, seed + 5)
    drip = value_noise(S, S, 16, 1, seed + 6) * 0.35
    mask = smoothstep(0.5, 0.58, n * 0.55 + (1 - y) * 0.75 - drip * y * 1.2)
    mt = quantize(fbm(S, S, 8, 3, seed + 7) * 0.8 + relief(n, 3) * 0.3 + 0.2, 7)
    moss = ramp(mt, [(0, '#22381a'), (0.3, '#34552a'), (0.6, '#4f7a36'), (0.85, '#6f9c45'), (1, '#93bd5a')])
    rim = outline(mask) * 0.6
    out = stone.copy()
    out[..., :3] = stone[..., :3] * (1 - mask[..., None]) + moss * mask[..., None]
    out[..., :3] *= (1 - rim[..., None] * 0.45)
    return out


# Glowing pixels keep a small alpha instead of 0: with entity_emissive_alpha the
# glow is proportional to transparency, and fully transparent pixels may be cut.
GLOW_ALPHA = 24


def glow_composite(base: np.ndarray, glow: np.ndarray, lo=0.22, hi=0.62, alpha_floor=GLOW_ALPHA):
    """Blend heat colours into a stone base and write emissive alpha."""
    g = smoothstep(lo, hi, glow)
    heat = ramp(quantize(np.clip(glow, 0, 1), 10), HEAT)
    out = base.copy()
    out[..., :3] = base[..., :3] * (1 - g[..., None]) + heat * g[..., None]
    a = np.full(glow.shape, 255.0)
    a = np.where(glow > lo + 0.1, 150, a)
    a = np.where(glow > hi, alpha_floor, a)
    out[..., 3] = a
    return out


def region_magma(seed=41, density=9, strength=1.0):
    base = rgba(ramp(quantize(stone_field(seed, 12, 0.55)[0] * 0.8, 11), BASALT))
    d1, d2, _ = voronoi(S, S, density, seed + 3)
    crack = 1 - smoothstep(0.0, 1.6 + 0.6 * strength, d2 - d1)
    walk = draw_lines_mask(S, S, crack_walk(rng(seed + 4), S, S, 3, 18), 1)
    n = fbm(S, S, 4, 3, seed + 5)
    glow = np.maximum(crack * (0.55 + 0.6 * n), walk * 0.9) * strength
    # heat bleeding around veins
    glow = np.maximum(glow, smoothstep(0.62, 0.95, n) * 0.45 * strength)
    return glow_composite(base, glow)


def rune_strokes(r, x0, y0, size):
    nodes = [(x0 + i * size / 2, y0 + j * size / 3) for j in range(4) for i in range(3)]
    segs = []
    spine = r.integers(0, 3)
    segs.append((*nodes[spine], *nodes[9 + spine]))
    for _ in range(r.integers(2, 4)):
        a, b = r.choice(12, 2, replace=False)
        if a != b:
            segs.append((*nodes[a], *nodes[b]))
    return segs


def region_rune(seed=51):
    r = rng(seed)
    t = 0.45 + 0.22 * (fbm(S, S, 6, 3, seed) - 0.5)
    yy, xx = np.mgrid[0:S, 0:S]
    border = (np.minimum(np.minimum(xx, yy), np.minimum(S - 1 - xx, S - 1 - yy)))
    t = t + np.where(border < 3, np.where((xx < 3) | (yy < 3), 0.14, -0.16), 0)
    t = t - (border == 3) * 0.12
    base = rgba(ramp(quantize(t, 10), BASALT_WARM))
    segs = []
    for cx in (8, 36):
        for cy in (8, 36):
            segs += rune_strokes(r, cx + 2, cy + 1, 16)
    groove = draw_lines_mask(S, S, segs, 3.2)
    core = draw_lines_mask(S, S, segs, 1.3)
    base[..., :3] *= (1 - 0.65 * groove[..., None])
    return glow_composite(base, core * 1.05 + groove * 0.25, lo=0.3, hi=0.55)


def region_amber(seed=61):
    yy, xx = np.mgrid[0:S, 0:S].astype(float)
    d1, d2, idx = voronoi(S, S, 6, seed, tile=True)
    cellv = rng(seed + 1).random(idx.max() + 1)[idx]
    t = 0.35 + 0.35 * cellv + 0.25 * relief(-d1, 0.25) + 0.12 * (1 - (xx + yy) / (2 * S))
    edge = 1 - smoothstep(0, 1.3, d2 - d1)
    t = np.clip(t + edge * 0.35, 0, 1)
    rgb = ramp(quantize(t, 9), [(0, '#4a1f05'), (0.3, '#91470c'), (0.55, '#d27a1c'), (0.78, '#ffb547'), (1, '#fff0b8')])
    a = np.where(edge > 0.5, GLOW_ALPHA, 90)
    return rgba(rgb, a)


def bevel_plate(t: np.ndarray, width=3, hi=0.2, lo=-0.22):
    yy, xx = np.mgrid[0:S, 0:S]
    left, top = xx, yy
    right, bottom = S - 1 - xx, S - 1 - yy
    m = np.minimum(np.minimum(left, top), np.minimum(right, bottom))
    tl = (np.minimum(left, top) < width) & (np.minimum(left, top) <= np.minimum(right, bottom))
    br = (np.minimum(right, bottom) < width) & ~tl
    t = t + tl * hi + br * lo
    t = np.where(m == 0, 0.05, t)
    return t


def region_armor_plate(seed=71):
    t = 0.55 + 0.16 * (fbm(S, S, 5, 4, seed) - 0.5)
    t = bevel_plate(t, 4)
    # engraved chevrons
    segs = []
    for k, y in enumerate((20, 30, 40)):
        segs += [(10, y, 32, y + 8), (32, y + 8, 54, y)]
    groove = draw_lines_mask(S, S, segs, 1.6)
    lip = draw_lines_mask(S, S, [(a, b + 1.5, c, d + 1.5) for a, b, c, d in segs], 1.0)
    t = t - groove * 0.32 + lip * 0.12
    # studs
    for (cx, cy) in ((8, 8), (55, 8), (8, 55), (55, 55)):
        stud = poly_mask(S, S, [(cx - 2.5, cy - 2.5, cx + 2.5, cy + 2.5)], ellipse=True)
        t = t + stud * 0.28 - outline(stud) * 0.25
    scratches = draw_lines_mask(S, S, crack_walk(rng(seed + 9), S, S, 4, 6, 0), 1) * 0.08
    t = t + scratches
    rgb = ramp(quantize(t, 12), [(0, '#151312'), (0.3, '#3a3530'), (0.5, '#5a534a'), (0.68, '#7a7062'), (0.85, '#9d917e'), (1, '#c2b59d')])
    return rgba(rgb)


def region_armor_trim(seed=81):
    t = 0.32 + 0.15 * (fbm(S, S, 6, 3, seed) - 0.5)
    base = rgba(ramp(quantize(t, 8), BASALT))
    segs = []
    for x in range(0, S + 16, 16):
        segs += [(x - 16, 32, x - 8, 24), (x - 8, 24, x, 32), (x, 32, x - 8, 40), (x - 8, 40, x - 16, 32)]
    groove = draw_lines_mask(S, S, segs + [(0, 14, S, 14), (0, 50, S, 50)], 3.4)
    core = draw_lines_mask(S, S, segs + [(0, 14, S, 14), (0, 50, S, 50)], 1.4)
    base[..., :3] *= (1 - 0.6 * groove[..., None])
    return glow_composite(base, core * 1.0 + groove * 0.3, lo=0.3, hi=0.55)


def region_armor_dark(seed=91):
    t = 0.33 + 0.18 * (fbm(S, S, 5, 4, seed) - 0.5)
    t = bevel_plate(t, 2, 0.1, -0.1)
    for cy in range(10, S, 14):
        for cx in range(10 + (cy // 14 % 2) * 7, S, 14):
            stud = poly_mask(S, S, [(cx - 2.2, cy - 2.2, cx + 2.2, cy + 2.2)], ellipse=True)
            t = t + stud * 0.3 + relief(stud, 1.5) * 0.1
    return rgba(ramp(quantize(t, 10), BASALT_WARM))


def region_soil(seed=101):
    n = fbm(S, S, 6, 4, seed)
    t = quantize(0.25 + 0.55 * n + 0.15 * (rng(seed).random((S, S)) - 0.5), 9)
    rgb = ramp(t, [(0, '#24180f'), (0.35, '#3c2a1c'), (0.6, '#553c28'), (0.85, '#6e5034'), (1, '#8a6a48')])
    r = rng(seed + 1)
    for _ in range(26):
        cx, cy, rr = r.random() * S, r.random() * S, r.uniform(1.0, 2.6)
        m = poly_mask(S, S, [(cx - rr, cy - rr * 0.8, cx + rr, cy + rr * 0.8)], ellipse=True)
        g = r.uniform(85, 140)
        peb = np.stack([np.full((S, S), g), np.full((S, S), g * 0.95), np.full((S, S), g * 0.88)], -1)
        peb *= (1 + 0.35 * relief(m, 2)[..., None])
        rgb = rgb * (1 - m[..., None]) + peb * m[..., None]
    roots = draw_lines_mask(S, S, crack_walk(rng(seed + 2), S, S, 4, 14, 0.5), 1)
    rgb = rgb * (1 - roots[..., None] * 0.55)
    return rgba(rgb)


def region_granite(seed=111):
    t, edge = stone_field(seed, 7, 0.35)
    t = t * 0.85 + 0.12
    rgb = ramp(quantize(t, 12), GRANITE)
    r = rng(seed + 3)
    sp = r.random((S, S))
    rgb = np.where((sp > 0.965)[..., None], np.array(hexrgb('#b98d7a'), float), rgb)
    rgb = np.where((sp < 0.03)[..., None], np.array(hexrgb('#2b2724'), float), rgb)
    rgb = np.where(((sp > 0.5) & (sp < 0.515))[..., None], np.array(hexrgb('#e6dfd0'), float), rgb)
    lichen = smoothstep(0.68, 0.74, fbm(S, S, 5, 3, seed + 4)) * (r.random((S, S)) > 0.25)
    lc = ramp(fbm(S, S, 10, 2, seed + 5), [(0, '#8e9449'), (0.5, '#b2a443'), (1, '#d39a3c')])
    rgb = rgb * (1 - lichen[..., None]) + lc * lichen[..., None]
    cracks = draw_lines_mask(S, S, crack_walk(rng(seed + 6), S, S, 3, 12), 1)
    rgb = rgb * (1 - cracks[..., None] * 0.5)
    return rgba(rgb)


def region_knuckle(seed=121):
    base = region_granite(seed)
    base[..., :3] *= 0.78
    walk = draw_lines_mask(S, S, crack_walk(rng(seed + 7), S, S, 5, 22, 0.6), 1.2)
    d1, d2, _ = voronoi(S, S, 6, seed + 8)
    crack = 1 - smoothstep(0, 1.4, d2 - d1)
    glow = np.maximum(walk, crack * 0.8) * (0.7 + 0.4 * fbm(S, S, 4, 2, seed + 9))
    return glow_composite(base, glow, lo=0.3, hi=0.6)


def region_crust_top(seed=131):
    stone = region_basalt(seed, BASALT_WARM)
    soil = region_soil(seed + 1)
    m = smoothstep(0.45, 0.55, fbm(S, S, 3, 4, seed + 2))
    out = stone * (1 - m[..., None]) + soil * m[..., None]
    r = rng(seed + 3)
    for _ in range(18):
        cx, cy = r.integers(2, S - 2), r.integers(3, S - 1)
        for k in range(r.integers(3, 7)):
            x = int(np.clip(cx + r.integers(-2, 3), 0, S - 1))
            hgt = r.integers(1, 4)
            col = np.array(hexrgb(['#3d6527', '#55862f', '#71a43c', '#8fc04e'][r.integers(0, 4)]), float)
            for yy in range(max(0, cy - hgt), cy + 1):
                out[yy, x, :3] = col * (0.8 + 0.2 * (cy - yy) / max(1, hgt))
    return out


def region_crust_side(seed=141):
    out = region_strata(seed)
    yy = np.arange(S)[:, None] * np.ones((1, S))
    n = fbm(S, S, 6, 3, seed + 1)
    glow = smoothstep(46, 63, yy + (n - 0.5) * 12) * (0.7 + 0.5 * n)
    out[..., :3] *= (1 - smoothstep(40, 52, yy + (n - 0.5) * 10)[..., None] * 0.45)
    return glow_composite(out, glow, lo=0.25, hi=0.6)


REGIONS = [
    ['basalt', 'basalt_warm', 'strata', 'moss'],
    ['magma', 'magma_heavy', 'rune', 'amber'],
    ['armor_plate', 'armor_trim', 'armor_dark', 'soil'],
    ['granite', 'knuckle', 'crust_top', 'crust_side'],
]


def build_entity_atlas():
    makers = {
        'basalt': lambda: region_basalt(11, BASALT),
        'basalt_warm': lambda: region_basalt(17, BASALT_WARM),
        'strata': lambda: region_strata(21),
        'moss': lambda: region_moss(31),
        'magma': lambda: region_magma(41, 9, 1.0),
        'magma_heavy': lambda: region_magma(47, 14, 1.35),
        'rune': lambda: region_rune(51),
        'amber': lambda: region_amber(61),
        'armor_plate': lambda: region_armor_plate(71),
        'armor_trim': lambda: region_armor_trim(81),
        'armor_dark': lambda: region_armor_dark(91),
        'soil': lambda: region_soil(101),
        'granite': lambda: region_granite(111),
        'knuckle': lambda: region_knuckle(121),
        'crust_top': lambda: region_crust_top(131),
        'crust_side': lambda: region_crust_side(141),
    }
    atlas = np.zeros((256, 256, 4))
    regions = {}
    for ry, row in enumerate(REGIONS):
        for rx, name in enumerate(row):
            paste(atlas, makers[name](), rx * S, ry * S)
            regions[name] = [rx * S, ry * S, S, S]
    path = os.path.join(RP, 'textures', 'entity', 'elemarts', 'earth_atlas.png')
    to_image(atlas).save(path)
    return regions


# ----------------------------------------------------------------------------
# Particle atlas
# ----------------------------------------------------------------------------

def soft_blob(size, seed, spread, colors, dissolve=0.0):
    yy, xx = np.mgrid[0:size, 0:size].astype(float)
    c = (size - 1) / 2
    d = np.hypot(xx - c, yy - c) / c
    n = fbm(size, size, 3, 3, seed)
    a = 1 - smoothstep(0.35 * spread, 1.0 * spread, d + (n - 0.5) * 0.55)
    a = a * (1 - dissolve * smoothstep(0.3, 0.7, rng(seed).random((size, size)) * 0.6 + n * 0.6))
    a = quantize(a, 6)
    t = quantize(0.4 + 0.5 * relief(n * 6 - d * 4, 1.0) + 0.2 * n, 6)
    rgb = ramp(t, colors)
    return rgba(rgb, a * 255)


def radial_glow(size, core, edge, power=1.6):
    yy, xx = np.mgrid[0:size, 0:size].astype(float)
    c = (size - 1) / 2
    d = np.clip(np.hypot(xx - c, yy - c) / c, 0, 1)
    a = (1 - d) ** power
    rgb = ramp(1 - d, [(0, edge), (0.6, edge), (1, core)])
    return rgba(rgb, a * 255)


def rock_chunk(size, seed, stops):
    r = rng(seed)
    c = (size - 1) / 2
    k = r.integers(5, 8)
    angs = np.sort(r.random(k) * math.tau)
    pts = [(c + math.cos(a) * c * r.uniform(0.6, 0.98), c + math.sin(a) * c * r.uniform(0.6, 0.98)) for a in angs]
    m = poly_mask(size, size, [pts], supersample=6)
    m = (m > 0.5).astype(float)
    n = fbm(size, size, 2, 2, seed)
    t = quantize(0.45 + 0.4 * relief(m * 3 + n, 1.2) + 0.2 * (n - 0.5), 6)
    rgb = ramp(t, stops)
    o = outline(m)
    rgb = rgb * (1 - o[..., None]) + np.array(hexrgb('#120f0d'), float) * o[..., None]
    return rgba(rgb, np.maximum(m, o) * 255)


def ring(size, inner, outer, colors, seed=0, broken=0.0):
    yy, xx = np.mgrid[0:size, 0:size].astype(float)
    c = (size - 1) / 2
    d = np.hypot(xx - c, yy - c) / c
    mid = (inner + outer) / 2
    half = (outer - inner) / 2
    a = np.clip(1 - np.abs(d - mid) / half, 0, 1) ** 1.3
    if broken:
        ang = np.arctan2(yy - c, xx - c)
        n = value_noise(size, size, 1, 1, seed)
        a *= np.clip(0.55 + 0.6 * np.sin(ang * 9 + n * 6) * broken + 0.4, 0, 1)
    rgb = ramp(a, colors)
    return rgba(rgb, quantize(a, 8) * 255)


def crack_decal(size, seed, glow=False):
    r = rng(seed)
    c = size / 2
    segs = []
    for i in range(r.integers(6, 9)):
        ang = i / 7 * math.tau + r.normal(0, 0.25)
        x, y = c, c
        ln = r.uniform(0.55, 0.95) * c
        steps = int(ln / 2.2)
        width_segs = []
        for s in range(steps):
            ang += r.normal(0, 0.3)
            nx, ny = x + math.cos(ang) * 2.2, y + math.sin(ang) * 2.2
            width_segs.append((x, y, nx, ny))
            if r.random() < 0.12:
                bx, by, ba = nx, ny, ang + r.choice([-1, 1]) * r.uniform(0.5, 1.1)
                for _ in range(r.integers(3, 7)):
                    ba += r.normal(0, 0.3)
                    bnx, bny = bx + math.cos(ba) * 2, by + math.sin(ba) * 2
                    segs.append((bx, by, bnx, bny))
                    bx, by = bnx, bny
            x, y = nx, ny
        segs += width_segs
    if glow:
        core = draw_lines_mask(size, size, segs, 1.2)
        halo = draw_lines_mask(size, size, segs, 3.5) * 0.45
        a = np.maximum(core, halo)
        rgb = ramp(a, [(0, '#7a2a08'), (0.5, '#ff8a24'), (1, '#ffe7a0')])
        return rgba(rgb, quantize(a, 6) * 255)
    core = draw_lines_mask(size, size, segs, 2.0)
    lip = draw_lines_mask(size, size, [(a + 1, b + 1, cc + 1, d + 1) for a, b, cc, d in segs], 1.2) * 0.6
    yy, xx = np.mgrid[0:size, 0:size].astype(float)
    fade = 1 - smoothstep(0.75, 1.0, np.hypot(xx - c, yy - c) / c)
    a = np.maximum(core, lip) * fade
    rgb = np.where((core > lip)[..., None], np.array(hexrgb('#140f0c'), float), np.array(hexrgb('#5b4c3e'), float))
    return rgba(rgb, quantize(a, 5) * 255)


def fissure(w, h, seed):
    """Elongated glowing ground fissure, laid along +X."""
    r = rng(seed)
    segs = []
    x, y = 0.0, h / 2
    while x < w:
        nx = x + r.uniform(2, 4)
        ny = float(np.clip(y + r.normal(0, 1.2), 4, h - 4))
        segs.append((x, y, nx, ny))
        if r.random() < 0.3:
            segs.append((nx, ny, nx + r.uniform(1, 3), ny + r.choice([-1, 1]) * r.uniform(2, 4)))
        x, y = nx, ny
    dark = draw_lines_mask(w, h, segs, 3.4)
    core = draw_lines_mask(w, h, segs, 1.3)
    xx = np.arange(w)[None, :] * np.ones((h, 1))
    fade = smoothstep(0, 6, xx) * smoothstep(0, 6, w - 1 - xx)
    rgb = np.where((core > 0.45)[..., None], np.array(hexrgb('#ffc45a'), float), np.array(hexrgb('#1a120c'), float))
    a = np.maximum(dark * 0.95, core) * fade
    return rgba(rgb, quantize(a, 6) * 255)


def rune_sigil(size=128, seed=7):
    yy, xx = np.mgrid[0:size, 0:size].astype(float)
    c = (size - 1) / 2
    d = np.hypot(xx - c, yy - c)
    ang = np.arctan2(yy - c, xx - c)
    a = np.zeros((size, size))
    for rr, w in ((62, 1.6), (56, 1.0), (40, 1.4), (22, 1.2)):
        a = np.maximum(a, np.clip(1 - np.abs(d - rr) / w, 0, 1))
    # tick marks between the two outer rings
    ticks = (np.abs(np.sin(ang * 24)) > 0.92) & (d > 56) & (d < 62)
    a = np.maximum(a, ticks * 0.9)
    segs = []
    r = rng(seed)
    for i in range(8):  # eight runes, one per rank
        t = i / 8 * math.tau
        cx, cy = c + math.cos(t) * 48 - 5, c + math.sin(t) * 48 - 6
        segs += rune_strokes(r, cx, cy, 10)
    # inner octagram: eight ranks
    pts = [(c + math.cos(i / 8 * math.tau) * 40, c + math.sin(i / 8 * math.tau) * 40) for i in range(8)]
    for i in range(8):
        x0, y0 = pts[i]
        x1, y1 = pts[(i + 3) % 8]
        segs.append((x0, y0, x1, y1))
    a = np.maximum(a, draw_lines_mask(size, size, segs, 1.4))
    rgb = ramp(a, [(0, '#5a1e05'), (0.5, '#ff8f2a'), (1, '#fff0b0')])
    return rgba(rgb, quantize(a, 8) * 255)


def ember(size=8, cross=False):
    yy, xx = np.mgrid[0:size, 0:size].astype(float)
    c = (size - 1) / 2
    d = np.hypot(xx - c, yy - c) / c
    a = np.clip(1 - d, 0, 1) ** 1.2
    if cross:
        a = np.maximum(a, ((np.abs(xx - c) < 0.6) | (np.abs(yy - c) < 0.6)) * (1 - d) * 1.2)
    rgb = ramp(a, [(0, '#ff6a10'), (0.6, '#ffb040'), (1, '#fff4c8')])
    return rgba(rgb, np.clip(a, 0, 1) * 255)


def build_particle_atlas():
    atlas = np.zeros((256, 256, 4))
    reg = {}
    dust_cols = [(0, '#5d5045'), (0.5, '#8a7a68'), (1, '#b8a88f')]
    for i in range(4):
        paste(atlas, soft_blob(32, 300 + i, 1.0 - i * 0.05, dust_cols, dissolve=i * 0.28), i * 32, 0)
    reg['dust'] = [0, 0, 32, 32]
    paste(atlas, radial_glow(32, '#fff6d8', '#ff8a20', 1.8), 128, 0)
    reg['flash'] = [128, 0, 32, 32]
    paste(atlas, radial_glow(32, '#ffd28a', '#c0500c', 2.6), 160, 0)
    reg['glow'] = [160, 0, 32, 32]
    paste(atlas, ember(8), 192, 0)
    paste(atlas, ember(8, True), 200, 0)
    reg['ember'] = [192, 0, 8, 8]
    reg['sparkle'] = [200, 0, 8, 8]
    dark_dust = [(0, '#2d241d'), (0.5, '#4c3f33'), (1, '#6e5e4d')]
    for i in range(4):
        paste(atlas, soft_blob(16, 340 + i, 0.95, dark_dust, dissolve=i * 0.25), 208 + (i % 2) * 16, (i // 2) * 16)
    reg['smoke_small'] = [208, 0, 16, 16]
    rock_stops = [(0, '#231e1a'), (0.4, '#4a4139'), (0.7, '#6e6256'), (1, '#9a8b78')]
    warm_stops = [(0, '#2a1f17'), (0.4, '#55412f'), (0.7, '#7d634a'), (1, '#a48764')]
    for i in range(4):
        paste(atlas, rock_chunk(16, 400 + i, rock_stops if i % 2 == 0 else warm_stops), i * 16, 32)
    reg['chunk'] = [0, 32, 16, 16]
    for i in range(4):
        paste(atlas, rock_chunk(8, 420 + i, rock_stops), 64 + i * 8, 32)
    reg['pebble'] = [64, 32, 8, 8]
    moss_stops = [(0, '#1f3317'), (0.5, '#3f6a2c'), (1, '#7aa64a')]
    paste(atlas, rock_chunk(8, 440, moss_stops), 96, 32)
    paste(atlas, rock_chunk(8, 441, [(0, '#5a2a06'), (0.5, '#d27a1c'), (1, '#ffe0a0')]), 104, 32)
    reg['moss_bit'] = [96, 32, 8, 8]
    reg['amber_bit'] = [104, 32, 8, 8]
    for i in range(4):
        paste(atlas, rock_chunk(16, 460 + i, [(0, '#3a1206'), (0.45, '#a8380c'), (0.75, '#ff8a20'), (1, '#ffe2a0')]), 128 + i * 16, 32)
    reg['magma_chunk'] = [128, 32, 16, 16]
    paste(atlas, ring(64, 0.72, 0.98, [(0, '#7a2a08'), (0.6, '#ff9a30'), (1, '#fff1c0')]), 0, 64)
    reg['shock_ring'] = [0, 64, 64, 64]
    paste(atlas, ring(64, 0.55, 0.98, [(0, '#3a3027'), (0.6, '#7a6a58'), (1, '#b4a48c')], seed=5, broken=0.6), 64, 64)
    reg['dust_ring'] = [64, 64, 64, 64]
    for i, seed in enumerate((500, 501)):
        dark = crack_decal(64, seed)
        hot = crack_decal(64, seed, glow=True)
        core = (hot[..., 3] > 200)[..., None]
        dark[..., :3] = np.where(core, hot[..., :3], dark[..., :3])
        dark[..., 3] = np.maximum(dark[..., 3], hot[..., 3] * 0.55)
        paste(atlas, dark, 128 + i * 64, 64)
    reg['crack'] = [128, 64, 64, 64]
    paste(atlas, crack_decal(64, 500, glow=True), 128, 128)
    paste(atlas, crack_decal(64, 501, glow=True), 192, 128)
    reg['crack_glow'] = [128, 128, 64, 64]
    paste(atlas, fissure(64, 16, 600), 128, 192)
    paste(atlas, fissure(64, 16, 601), 128, 208)
    reg['fissure'] = [128, 192, 64, 16]
    paste(atlas, rune_sigil(128), 0, 128)
    reg['sigil'] = [0, 128, 128, 128]
    # streak (speed line) for the boulder trail
    yy, xx = np.mgrid[0:8, 0:32].astype(float)
    a = np.clip(1 - np.abs(yy - 3.5) / 3.5, 0, 1) * (xx / 31) ** 1.5
    paste(atlas, rgba(ramp(a, [(0, '#8a7a68'), (1, '#e8dcc4')]), quantize(a, 6) * 255), 192, 32)
    reg['streak'] = [192, 32, 32, 8]
    path = os.path.join(RP, 'textures', 'particle', 'elemarts', 'earth_particles.png')
    to_image(atlas).save(path)
    return reg


# ----------------------------------------------------------------------------
# Icons (32x32)
# ----------------------------------------------------------------------------

I = 32


def crisp(mask):
    return (mask > 0.5).astype(float)


def medallion(rim_stops=None, inner='#1e1712', glow='#5a2a0c', gold=False):
    yy, xx = np.mgrid[0:I, 0:I].astype(float)
    c = 15.5
    d = np.hypot(xx - c, yy - c)
    disc = crisp(np.clip(15.6 - d, 0, 1))
    inner_m = crisp(np.clip(12.2 - d, 0, 1))
    n = fbm(I, I, 4, 3, 9)
    rim_t = quantize(0.5 + 0.35 * relief(-d, 0.6) + 0.25 * (n - 0.5), 7)
    rim_stops = rim_stops or ([(0, '#5a4210'), (0.5, '#b88a2a'), (1, '#ffe08a')] if gold else
                              [(0, '#2a2420'), (0.5, '#5e5448'), (1, '#9a8c78')])
    rim = ramp(rim_t, rim_stops)
    core_t = np.clip(1 - d / 12, 0, 1) ** 1.5
    core = ramp(core_t, [(0, inner), (1, glow)])
    rgb = rim * (1 - inner_m[..., None]) + core * inner_m[..., None]
    ring_line = crisp(np.clip(1 - np.abs(d - 12.4) / 0.7, 0, 1))
    rgb = rgb * (1 - ring_line[..., None] * 0.6)
    o = outline(disc)
    rgb = rgb * (1 - o[..., None]) + np.array(hexrgb('#0d0a08'), float) * o[..., None]
    return rgba(rgb, np.maximum(disc, o) * 255)


def stamp(canvas, mask, stops, light_strength=1.2, edge='#120c08', direction='v'):
    m = crisp(mask)
    yy, xx = np.mgrid[0:I, 0:I].astype(float)
    base = (1 - yy / I) if direction == 'v' else (1 - (xx + yy) / (2 * I))
    t = quantize(np.clip(0.35 + 0.45 * base + 0.35 * relief(m * 2, light_strength), 0, 1), 7)
    rgb = ramp(t, stops)
    o = outline(m) * (canvas[..., 3] > 0)
    canvas[..., :3] = canvas[..., :3] * (1 - m[..., None]) + rgb * m[..., None]
    canvas[..., :3] = canvas[..., :3] * (1 - o[..., None]) + np.array(hexrgb(edge), float) * o[..., None]
    canvas[..., 3] = np.maximum(canvas[..., 3], np.maximum(m, o) * 255)


AMBER = [(0, '#7a3208'), (0.45, '#e07a18'), (0.75, '#ffb447'), (1, '#fff0b0')]
ROCK = [(0, '#2a2420'), (0.4, '#4f463d'), (0.7, '#7a6e60'), (1, '#b3a48e')]


def icon_boulder():
    cv = medallion()
    streaks = draw_lines_mask(I, I, [(20, 9, 27, 4), (22, 13, 29, 9), (17, 6, 23, 2.5)], 1.6)
    stamp(cv, streaks, AMBER)
    rock = poly_mask(I, I, [[(6, 15), (9, 9), (15, 7), (21, 10), (23, 16), (21, 22), (15, 25), (9, 23)]])
    stamp(cv, rock, ROCK, 1.6, direction='d')
    cracks = crisp(draw_lines_mask(I, I, [(12, 12, 15, 16), (15, 16, 19, 15), (15, 16, 14, 20)], 1.0)) * crisp(rock)
    cv[..., :3] = cv[..., :3] * (1 - cracks[..., None]) + np.array(hexrgb('#ffb447'), float) * cracks[..., None]
    return cv


def icon_rupture():
    cv = medallion()
    spikes = poly_mask(I, I, [[(6, 23), (8, 15), (9.5, 9), (11, 14), (13.5, 23)], [(11.5, 23), (14, 12), (16.5, 3.5), (18, 11), (20.5, 23)],
                               [(19, 23), (21, 16), (24.5, 10), (25, 17), (27, 23)]])
    stamp(cv, spikes, ROCK, 1.6, direction='d')
    glow = crisp(draw_lines_mask(I, I, [(16, 8, 16, 20), (10, 13, 10, 20), (23, 15, 23, 20)], 1.0)) * crisp(spikes)
    cv[..., :3] = cv[..., :3] * (1 - glow[..., None]) + np.array(hexrgb('#ff9a2e'), float) * glow[..., None]
    ground = crisp(poly_mask(I, I, [[(5, 23), (27, 23), (26, 26), (6, 26)]]))
    stamp(cv, ground, [(0, '#3c2a1c'), (1, '#7a5a3e')])
    crack = crisp(draw_lines_mask(I, I, [(9, 24, 14, 25), (14, 25, 19, 24), (19, 24, 24, 25)], 1.0))
    cv[..., :3] = cv[..., :3] * (1 - crack[..., None]) + np.array(hexrgb('#ffcf6b'), float) * crack[..., None]
    return cv


def icon_armor():
    cv = medallion()
    chest = poly_mask(I, I, [[(8, 8), (13, 7), (16, 9), (19, 7), (24, 8), (25, 14), (22, 24), (16, 27), (10, 24), (7, 14)]])
    stamp(cv, chest, [(0, '#2e2a26'), (0.4, '#5a534a'), (0.7, '#8a7f70'), (1, '#c2b59d')], 1.8, direction='d')
    pauld = poly_mask(I, I, [[(5, 9), (10, 6), (12, 11), (7, 14)], [(27, 9), (22, 6), (20, 11), (25, 14)]])
    stamp(cv, pauld, ROCK, 1.8)
    rune = crisp(draw_lines_mask(I, I, [(16, 11, 16, 22), (12, 14, 16, 17), (20, 14, 16, 17), (13, 21, 19, 21)], 1.1)) * crisp(chest)
    cv[..., :3] = cv[..., :3] * (1 - rune[..., None]) + np.array(hexrgb('#ffb447'), float) * rune[..., None]
    return cv


def icon_grasp():
    cv = medallion()
    fingers = [[(8, 15), (8, 7), (11, 6), (11.5, 15)], [(12, 14), (12.5, 4.5), (15.5, 4.5), (15.5, 14)],
               [(16, 14), (16.5, 5), (19.5, 5.5), (19.5, 14)], [(20, 15), (21, 8), (24, 8.5), (23.5, 16)]]
    palm = [[(8, 14), (24, 14), (24, 20), (21, 24), (12, 24), (8, 20)]]
    thumb = [[(8, 18), (4.5, 14), (6, 11.5), (10, 15)]]
    arm = [[(12, 24), (21, 24), (20, 29), (13, 29)]]
    hand = poly_mask(I, I, fingers + palm + thumb + arm)
    stamp(cv, hand, [(0, '#3f3a35'), (0.4, '#7a7267'), (0.75, '#ada395'), (1, '#d8cfbf')], 1.6, direction='d')
    seams = crisp(draw_lines_mask(I, I, [(9, 10, 11, 10), (13, 9, 15, 9), (17, 9.5, 19, 9.5), (21.5, 12, 23.5, 12),
                                         (13, 25.5, 20, 25.5)], 0.9)) * crisp(hand)
    cv[..., :3] = cv[..., :3] * (1 - seams[..., None]) + np.array(hexrgb('#ff9a2e'), float) * seams[..., None]
    return cv


def icon_collapse():
    cv = medallion(gold=True, glow='#a2400c')
    yy, xx = np.mgrid[0:I, 0:I].astype(float)
    d = np.hypot(xx - 15.5, yy - 15.5)
    globe = crisp(np.clip(10.3 - d, 0, 1))
    stamp(cv, globe, [(0, '#2a1f17'), (0.45, '#55412f'), (0.75, '#8a7058'), (1, '#c8aa84')], 1.4, direction='d')
    segs = [(15.5, 15.5, 8, 7), (15.5, 15.5, 25, 10), (15.5, 15.5, 22, 25), (15.5, 15.5, 7, 21), (15.5, 15.5, 15, 5.5),
            (11, 11, 8.5, 14), (20, 13, 23, 17), (19, 20, 15, 25)]
    fis = crisp(draw_lines_mask(I, I, segs, 1.3)) * globe
    cv[..., :3] = cv[..., :3] * (1 - fis[..., None]) + np.array(hexrgb('#ffcf6b'), float) * fis[..., None]
    core = crisp(np.clip(2.2 - d, 0, 1))
    cv[..., :3] = cv[..., :3] * (1 - core[..., None]) + np.array(hexrgb('#fff3c4'), float) * core[..., None]
    return cv


def icon_codex():
    cv = np.zeros((I, I, 4))
    cover = poly_mask(I, I, [[(5, 4), (25, 3), (27, 27), (7, 29)]])
    stamp(cv, cover, [(0, '#2a1f17'), (0.4, '#4b3c30'), (0.75, '#7b6650'), (1, '#a48764')], 1.3, direction='d')
    pages = poly_mask(I, I, [[(25, 4), (28, 5), (29.5, 27.5), (27, 27)]])
    stamp(cv, pages, [(0, '#8c7a5c'), (1, '#efe4c8')])
    corner = poly_mask(I, I, [[(5, 4), (10, 3.8), (5.4, 9)], [(27, 27), (21.5, 27.6), (26.6, 22)]])
    stamp(cv, corner, [(0, '#5a4210'), (0.5, '#b88a2a'), (1, '#ffe08a')])
    gem = poly_mask(I, I, [[(16, 9), (21, 15), (16.5, 22), (11.5, 15.5)]])
    stamp(cv, gem, AMBER, 2.0, direction='d')
    ring_l = crisp(draw_lines_mask(I, I, [(16, 7, 23, 15), (23, 15, 16.5, 24), (16.5, 24, 9.5, 15.5), (9.5, 15.5, 16, 7)], 0.8))
    ring_l *= (1 - crisp(gem))
    cv[..., :3] = cv[..., :3] * (1 - ring_l[..., None]) + np.array(hexrgb('#d9a646'), float) * ring_l[..., None]
    return cv


def gem_icon(color: str):
    cv = np.zeros((I, I, 4))
    base = np.array(hexrgb(color), float)
    dark = tuple(int(v * 0.35) for v in base)
    mid = tuple(int(v * 0.7) for v in base)
    light = tuple(int(min(255, v * 1.25 + 40)) for v in base)
    gem = poly_mask(I, I, [[(16, 4), (26, 12), (16, 28), (6, 12)]])
    stamp(cv, gem, [(0, dark), (0.45, mid), (0.75, tuple(int(v) for v in base)), (1, light)], 2.2, direction='d')
    facets = crisp(draw_lines_mask(I, I, [(6, 12, 26, 12), (11, 12, 16, 4), (21, 12, 16, 4), (11, 12, 16, 28), (21, 12, 16, 28)], 0.7)) * crisp(gem)
    cv[..., :3] = cv[..., :3] * (1 - facets[..., None] * 0.35) + np.array(light, float) * facets[..., None] * 0.35
    return cv


def orb_icon(color: str, symbol: str, sealed: bool = False):
    cv = np.zeros((I, I, 4))
    yy, xx = np.mgrid[0:I, 0:I].astype(float)
    d = np.hypot(xx - 15.5, yy - 15.5)
    m = crisp(np.clip(13.5 - d, 0, 1))
    base = np.array(hexrgb(color), float)
    if sealed:
        base = base * 0.45 + 40
    stops = [(0, tuple(base * 0.25)), (0.5, tuple(base * 0.7)), (0.85, tuple(base)), (1, tuple(np.minimum(255, base * 1.3 + 50)))]
    stamp(cv, m, stops, 1.0, direction='d')
    sym = {
        'earth': [[(6, 22), (12, 11), (15, 16), (19, 9), (26, 22)]],
        'water': [[(16, 6), (21, 15), (21.5, 19), (19, 23.5), (13, 23.5), (10.5, 19), (11, 15)]],
        'fire': [[(16, 5), (20, 11), (22, 17), (19.5, 24), (12.5, 24), (10, 17), (12, 13), (14, 15)]],
        'plant': [[(9, 23), (10, 14), (16, 8), (24, 7), (22, 16), (15, 22)]],
        'wind': None,
        'sealed': [[(12, 14), (20, 14), (21, 24), (11, 24)]],
    }[symbol]
    light = np.array([255, 250, 235], float) if not sealed else np.array([150, 150, 150], float)
    if symbol == 'wind':
        sm = crisp(draw_lines_mask(I, I, [(7, 11, 20, 11), (20, 11, 23, 8.5), (7, 16, 25, 16), (25, 16, 25, 19.5), (9, 21, 18, 21), (18, 21, 20, 23.5)], 1.6))
    else:
        sm = crisp(poly_mask(I, I, sym))
    if symbol == 'sealed':
        shackle = crisp(draw_lines_mask(I, I, [(13.5, 14, 13.5, 10), (13.5, 10, 16, 8), (16, 8, 18.5, 10), (18.5, 10, 18.5, 14)], 1.4))
        sm = np.maximum(sm, shackle)
    sm *= m
    cv[..., :3] = cv[..., :3] * (1 - sm[..., None] * 0.85) + light * sm[..., None] * 0.85
    return cv


def glyph_icon(kind: str):
    cv = medallion()
    if kind == 'evolve':
        m = poly_mask(I, I, [[(16, 5), (24, 14), (19, 14), (19, 25), (13, 25), (13, 14), (8, 14)]])
        stamp(cv, m, AMBER, 1.6)
    elif kind == 'shop':
        return gem_icon('#5fe6e0')
    elif kind == 'fusion':
        a = crisp(np.clip(6.5 - np.hypot(*(np.mgrid[0:I, 0:I] - np.array([16, 12])[:, None, None])), 0, 1))
        b = crisp(np.clip(6.5 - np.hypot(*(np.mgrid[0:I, 0:I] - np.array([16, 20])[:, None, None])), 0, 1))
        stamp(cv, a, [(0, '#0d4f22'), (0.6, '#3fbf5a'), (1, '#b8ffc4')], 1.4)
        stamp(cv, b, AMBER, 1.4)
    elif kind == 'guide':
        m = poly_mask(I, I, [[(8, 9), (16, 11), (24, 9), (24, 23), (16, 25), (8, 23)]])
        stamp(cv, m, [(0, '#8c7a5c'), (1, '#efe4c8')])
        spine = crisp(draw_lines_mask(I, I, [(16, 11, 16, 25)], 1.0))
        cv[..., :3] = cv[..., :3] * (1 - spine[..., None] * 0.7)
    elif kind == 'settings':
        yy, xx = np.mgrid[0:I, 0:I].astype(float)
        d = np.hypot(xx - 15.5, yy - 15.5)
        ang = np.arctan2(yy - 15.5, xx - 15.5)
        teeth = 8.5 + 2.2 * (np.cos(ang * 8) > 0.2)
        m = crisp(np.clip(teeth - d, 0, 1)) * (1 - crisp(np.clip(3.2 - d, 0, 1)))
        stamp(cv, m, [(0, '#3a3530'), (0.5, '#8a7f70'), (1, '#d8cfbf')], 1.5)
    elif kind == 'arts':
        segs = rune_strokes(rng(5), 10, 7, 12)
        m = draw_lines_mask(I, I, segs, 2.2)
        stamp(cv, m, AMBER, 1.0)
    elif kind == 'codex44':
        yy, xx = np.mgrid[0:I, 0:I].astype(float)
        pts = [(15.5 + math.cos(i / 8 * math.tau - math.pi / 2) * 9, 15.5 + math.sin(i / 8 * math.tau - math.pi / 2) * 9) for i in range(8)]
        segs = [(*pts[i], *pts[(i + 3) % 8]) for i in range(8)]
        m = draw_lines_mask(I, I, segs, 1.4)
        stamp(cv, m, AMBER, 0.8)
    return cv


def save_icon(arr, *parts):
    path = os.path.join(RP, *parts)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    to_image(arr).save(path)


def pack_icon():
    big = 64
    yy, xx = np.mgrid[0:big, 0:big].astype(float)
    c = 31.5
    d = np.hypot(xx - c, yy - c)
    ang = np.arctan2(yy - c, xx - c)
    n = fbm(big, big, 4, 4, 77)
    bg = ramp(quantize(0.25 + 0.4 * n + 0.25 * np.clip(1 - d / 45, 0, 1), 9),
              [(0, '#120d0a'), (0.5, '#2c2018'), (1, '#5a3a20')])
    out = rgba(bg)
    disc = crisp(np.clip(27 - d, 0, 1))
    rim_t = quantize(0.5 + 0.4 * relief(-d, 0.5) + 0.2 * (n - 0.5), 8)
    rim = ramp(rim_t, [(0, '#2a2420'), (0.5, '#6a5e50'), (1, '#b3a48e')])
    out[..., :3] = out[..., :3] * (1 - disc[..., None]) + rim * disc[..., None]
    inner = crisp(np.clip(22 - d, 0, 1))
    core = ramp(np.clip(1 - d / 22, 0, 1) ** 1.4, [(0, '#1e1712'), (0.7, '#6a2a0a'), (1, '#c4541a')])
    out[..., :3] = out[..., :3] * (1 - inner[..., None]) + core * inner[..., None]
    pts = [(c + math.cos(i / 8 * math.tau - math.pi / 2) * 19, c + math.sin(i / 8 * math.tau - math.pi / 2) * 19) for i in range(8)]
    star = draw_lines_mask(big, big, [(*pts[i], *pts[(i + 3) % 8]) for i in range(8)], 1.3)
    star = crisp(star)
    out[..., :3] = out[..., :3] * (1 - star[..., None]) + np.array(hexrgb('#ffb447'), float) * star[..., None]
    mount = crisp(poly_mask(big, big, [[(17, 42), (26, 24), (31, 31), (37, 19), (47, 42)]]))
    mt = quantize(0.4 + 0.4 * (1 - yy / big) + 0.4 * relief(mount * 3, 1.2), 7)
    out[..., :3] = out[..., :3] * (1 - mount[..., None]) + ramp(mt, ROCK) * mount[..., None]
    fis = crisp(draw_lines_mask(big, big, [(26, 26, 28, 33), (28, 33, 32, 36), (32, 36, 31, 42), (37, 22, 36, 30), (36, 30, 40, 36)], 1.2)) * mount
    out[..., :3] = out[..., :3] * (1 - fis[..., None]) + np.array(hexrgb('#ffcf6b'), float) * fis[..., None]
    o = outline(disc)
    out[..., :3] = out[..., :3] * (1 - o[..., None]) + np.array(hexrgb('#0a0706'), float) * o[..., None]
    for i in range(8):  # rank gems around the rim
        t = i / 8 * math.tau - math.pi / 2
        gx, gy = c + math.cos(t) * 24.5, c + math.sin(t) * 24.5
        gm = crisp(np.clip(2.2 - np.hypot(xx - gx, yy - gy), 0, 1))
        col = np.array(hexrgb(RANK_COLORS[i]), float)
        out[..., :3] = out[..., :3] * (1 - gm[..., None]) + col * gm[..., None]
    img = to_image(out).resize((256, 256), Image.NEAREST)
    img.save(os.path.join(RP, 'pack_icon.png'))
    img.save(os.path.join(BP, 'pack_icon.png'))


RANK_COLORS = ['#b0b0b0', '#5fd35f', '#5b8cff', '#55e0e0', '#b05cff', '#ff5555', '#ffb02e', '#ff6bd6']
RANK_NAMES = ['common', 'uncommon', 'rare', 'super', 'epic', 'ultra', 'legendary', 'mystic']


def build_icons():
    items = {
        'codex': icon_codex(),
        'earth_boulder_cannon': icon_boulder(),
        'earth_tectonic_rupture': icon_rupture(),
        'earth_lithic_armor': icon_armor(),
        'earth_earthen_grasp': icon_grasp(),
        'earth_continental_collapse': icon_collapse(),
    }
    for name, arr in items.items():
        save_icon(arr, 'textures', 'items', 'elemarts', f'{name}.png')
    for name, col in zip(RANK_NAMES, RANK_COLORS):
        save_icon(gem_icon(col), 'textures', 'ui', 'elemarts', f'rank_{name}.png')
    for el, col in (('earth', '#b8742a'), ('water', '#3f8ce6'), ('wind', '#8fe0c8'), ('fire', '#ff5a1f'), ('plant', '#4fb83a')):
        save_icon(orb_icon(col, el), 'textures', 'ui', 'elemarts', f'orb_{el}.png')
    save_icon(orb_icon('#7a7a7a', 'sealed', True), 'textures', 'ui', 'elemarts', 'orb_sealed.png')
    for kind in ('evolve', 'shop', 'fusion', 'guide', 'settings', 'arts', 'codex44'):
        save_icon(glyph_icon(kind), 'textures', 'ui', 'elemarts', f'menu_{kind}.png')


def main():
    os.makedirs(BUILD, exist_ok=True)
    regions = build_entity_atlas()
    preg = build_particle_atlas()
    build_icons()
    pack_icon()
    with open(os.path.join(BUILD, 'atlas_regions.json'), 'w') as f:
        json.dump({'entity': regions, 'particle': preg}, f, indent=1)
    print('textures ok:', len(regions), 'entity regions,', len(preg), 'particle regions')


if __name__ == '__main__':
    main()
