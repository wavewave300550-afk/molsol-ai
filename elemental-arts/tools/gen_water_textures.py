"""Water textures.

* water_atlas.png (128x128): four 32 px columns, each tileable vertically so the
  render controller can scroll it forever (uv_anim) and make every water surface
  flow. Alpha is real transparency here (material entity_alphablend):
    deep     translucent body with caustic light lines
    surface  bright water with specular streaks
    foam     churning white foam with bubble holes
    spray    white streaks for crests and spray
* water_particles.png (128x128): droplets, bubbles, sparkles, spray streaks,
  foam flipbook, mist, splash crown, ripple ring and whirl spiral.
* Item icons for the five Water arts.
"""
from __future__ import annotations

import json
import math
import os
import numpy as np

from artlib import (draw_lines_mask, hexrgb, outline, paste, poly_mask, quantize, ramp, rgba, rng, smoothstep, to_image,
                    value_noise, voronoi)
import gen_textures as gt

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
RP = os.path.join(ROOT, 'packs', 'resource_packs', 'elemental_arts_rp')
BUILD = os.path.join(HERE, 'build')
W, H = 32, 128


def fbm2(w, h, bx, by, octaves, seed, persistence=0.5):
    total = np.zeros((h, w))
    amp, norm = 1.0, 0.0
    for o in range(octaves):
        total += amp * value_noise(w, h, bx * 2 ** o, by * 2 ** o, seed + o * 37)
        norm += amp
        amp *= persistence
    return total / norm


def col_deep(seed=1):
    n = fbm2(W, H, 2, 6, 3, seed)
    d1, d2, _ = voronoi(W, H, 14, seed + 1)
    caustic = 1 - smoothstep(0.0, 1.6, d2 - d1)
    caustic *= 0.6 + 0.4 * fbm2(W, H, 1, 4, 2, seed + 2)
    rgb = ramp(quantize(n, 8), [(0, '#06284a'), (0.4, '#0d4a7c'), (0.75, '#1a6aa6'), (1, '#2d8ccc')])
    rgb = rgb * (1 - caustic[..., None] * 0.75) + np.array(hexrgb('#8fd8ff'), float) * caustic[..., None] * 0.75
    a = 135 + 25 * n + 75 * caustic
    return rgba(rgb, quantize(np.clip(a, 0, 255) / 255, 10) * 255)


def col_surface(seed=11):
    n = fbm2(W, H, 2, 4, 3, seed)
    streak = fbm2(W, H, 8, 3, 2, seed + 1)
    spec = smoothstep(0.68, 0.78, streak) * smoothstep(0.35, 0.6, n)
    rgb = ramp(quantize(n, 8), [(0, '#1f78b8'), (0.5, '#3fa3df'), (0.85, '#5ec2f2'), (1, '#a6e4ff')])
    rgb = rgb * (1 - spec[..., None]) + np.array(hexrgb('#f2fbff'), float) * spec[..., None]
    a = 110 + 40 * n + 110 * spec
    return rgba(rgb, quantize(np.clip(a, 0, 255) / 255, 10) * 255)


def col_foam(seed=21):
    n = fbm2(W, H, 3, 8, 4, seed)
    foam = smoothstep(0.48, 0.56, n)
    r = rng(seed + 1)
    holes = np.zeros((H, W))
    for _ in range(70):
        cx, cy, rr = r.random() * W, r.random() * H, r.uniform(0.8, 2.2)
        holes = np.maximum(holes, poly_mask(W, H, [(cx - rr, cy - rr, cx + rr, cy + rr)], ellipse=True))
    foam = foam * (1 - holes * 0.85)
    shade = quantize(fbm2(W, H, 4, 10, 2, seed + 2), 5)
    foam_rgb = ramp(shade, [(0, '#a9d8ee'), (0.6, '#dff4ff'), (1, '#ffffff')])
    water_rgb = ramp(n, [(0, '#2f8fd0'), (1, '#6cc8f2')])
    rgb = water_rgb * (1 - foam[..., None]) + foam_rgb * foam[..., None]
    rim = outline(foam > 0.5) * 0.35
    rgb = rgb * (1 - rim[..., None]) + np.array(hexrgb('#8fd0ee'), float) * rim[..., None]
    a = 70 + 165 * foam
    return rgba(rgb, quantize(np.clip(a, 0, 255) / 255, 8) * 255)


def col_spray(seed=31):
    r = rng(seed)
    segs = []
    for _ in range(26):
        x = r.random() * W
        y = r.random() * H
        ln = r.uniform(10, 40)
        segs.append((x, y, x + r.uniform(-1.2, 1.2), y + ln))
        segs.append((x, y - H, x, y - H + ln))  # wrap so the column tiles
    lines = draw_lines_mask(W, H, segs, 1.3)
    n = fbm2(W, H, 2, 6, 2, seed + 1)
    rgb = ramp(lines, [(0, '#5fb8ea'), (0.5, '#cdeeff'), (1, '#ffffff')])
    a = 45 + 25 * n + 185 * lines
    return rgba(rgb, quantize(np.clip(a, 0, 255) / 255, 8) * 255)


def build_water_atlas():
    atlas = np.zeros((H, 128, 4))
    regions = {}
    for i, (name, fn) in enumerate((('deep', col_deep), ('surface', col_surface), ('foam', col_foam), ('spray', col_spray))):
        paste(atlas, fn(), i * W, 0)
        regions[name] = [i * W, 0, W, H]
    to_image(atlas).save(os.path.join(RP, 'textures', 'entity', 'elemarts', 'water_atlas.png'))
    return regions


# ----------------------------------------------------------------------------
# Particles
# ----------------------------------------------------------------------------

def droplet(size, seed):
    r = rng(seed)
    c = (size - 1) / 2
    tip = r.uniform(0.0, 1.2)
    body = poly_mask(size, size, [(c - 2.6, c - 1.4 + tip * 0.3, c + 2.6, c + 3.4)], ellipse=True)
    cone = poly_mask(size, size, [[(c - 1.9, c + 0.6), (c, c - 3.4 + tip), (c + 1.9, c + 0.6)]])
    m = (np.maximum(body, cone) > 0.45).astype(float)
    yy, xx = np.mgrid[0:size, 0:size]
    t = quantize(np.clip(0.4 + 0.5 * (1 - yy / size) + 0.2 * (1 - xx / size), 0, 1), 5)
    rgb = ramp(t, [(0, '#1d6fb0'), (0.6, '#5fc0f0'), (1, '#e6f8ff')])
    hl = ((xx == int(c) - 1) & (yy == int(c))) * m
    rgb = rgb * (1 - hl[..., None]) + 255 * hl[..., None]
    return rgba(rgb, m * 220)


def bubble(size=8):
    yy, xx = np.mgrid[0:size, 0:size].astype(float)
    c = (size - 1) / 2
    d = np.hypot(xx - c, yy - c)
    ringm = np.clip(1 - np.abs(d - 2.9) / 0.9, 0, 1)
    hl = ((xx - c + 1.3) ** 2 + (yy - c + 1.3) ** 2 < 1.1).astype(float)
    a = np.maximum(ringm * 0.9, hl)
    rgb = ramp(a, [(0, '#7fd0ff'), (1, '#ffffff')])
    return rgba(rgb, a * 255)


def sparkle(size=8):
    yy, xx = np.mgrid[0:size, 0:size].astype(float)
    c = (size - 1) / 2
    d = np.hypot(xx - c, yy - c) / c
    cross = ((np.abs(xx - c) < 0.6) | (np.abs(yy - c) < 0.6)) * np.clip(1 - d, 0, 1)
    a = np.clip(np.maximum(cross * 1.3, (1 - d) ** 3), 0, 1)
    return rgba(ramp(a, [(0, '#8fd8ff'), (1, '#ffffff')]), a * 255)


def foam_puff(size, seed, dissolve):
    yy, xx = np.mgrid[0:size, 0:size].astype(float)
    c = (size - 1) / 2
    r = rng(seed)
    m = np.zeros((size, size))
    for _ in range(9):
        cx, cy, rr = c + r.normal(0, 2.2), c + r.normal(0, 2.2), r.uniform(1.8, 3.6) * (1 - dissolve * 0.35)
        m = np.maximum(m, ((xx - cx) ** 2 + (yy - cy) ** 2 < rr * rr).astype(float))
    holes = r.random((size, size)) < dissolve * 0.55
    m = m * (1 - holes)
    shade = quantize(np.clip(0.5 + 0.5 * (1 - (xx + yy) / (2 * size)) + r.random((size, size)) * 0.15, 0, 1), 4)
    rgb = ramp(shade, [(0, '#9fd4ec'), (0.6, '#e4f6ff'), (1, '#ffffff')])
    o = outline(m) * 0.6
    return rgba(rgb, np.maximum(m, o) * 235)


def mist(size=32, seed=5):
    yy, xx = np.mgrid[0:size, 0:size].astype(float)
    c = (size - 1) / 2
    d = np.hypot(xx - c, yy - c) / c
    n = value_noise(size, size, 4, 4, seed)
    a = np.clip(1 - smoothstep(0.2, 1.0, d + (n - 0.5) * 0.5), 0, 1) ** 1.4
    return rgba(ramp(n, [(0, '#bfe6f8'), (1, '#ffffff')]), quantize(a, 6) * 200)


def splash_crown(size=32, seed=9):
    r = rng(seed)
    c = size / 2
    polys = []
    for k in range(9):
        ang = math.pi * (0.1 + 0.8 * k / 8)
        ln = r.uniform(9, 15)
        bx = c + math.cos(ang) * 3
        tx, ty = c + math.cos(ang) * ln, size - 4 - math.sin(ang) * ln
        polys.append([(bx - 1.6, size - 4), (tx, ty), (bx + 1.6, size - 4)])
    m = (poly_mask(size, size, polys) > 0.4).astype(float)
    base = poly_mask(size, size, [(c - 10, size - 7, c + 10, size - 1)], ellipse=True)
    m = np.maximum(m, (base > 0.4).astype(float))
    yy = np.mgrid[0:size, 0:size][0]
    rgb = ramp(quantize(1 - yy / size, 5), [(0, '#4fb0e6'), (0.6, '#cdefff'), (1, '#ffffff')])
    return rgba(rgb, m * 230)


def ripple(size=64):
    yy, xx = np.mgrid[0:size, 0:size].astype(float)
    c = (size - 1) / 2
    d = np.hypot(xx - c, yy - c) / c
    ang = np.arctan2(yy - c, xx - c)
    ringm = np.clip(1 - np.abs(d - 0.85) / 0.12, 0, 1)
    inner = np.clip(1 - np.abs(d - 0.62) / 0.06, 0, 1) * 0.5
    bubbles = (np.sin(ang * 23) > 0.6) * np.clip(1 - np.abs(d - 0.96) / 0.04, 0, 1)
    a = np.clip(ringm + inner + bubbles, 0, 1)
    return rgba(ramp(a, [(0, '#6cc6f0'), (1, '#ffffff')]), quantize(a, 6) * 230)


def whirl(size=64):
    yy, xx = np.mgrid[0:size, 0:size].astype(float)
    c = (size - 1) / 2
    d = np.hypot(xx - c, yy - c) / c
    ang = np.arctan2(yy - c, xx - c)
    arms = 0.5 + 0.5 * np.sin(ang * 4 + d * 9)
    a = smoothstep(0.55, 0.9, arms) * np.clip(1 - d, 0, 1) ** 0.6 * (d > 0.08)
    return rgba(ramp(a, [(0, '#3fa0dc'), (1, '#e8f8ff')]), quantize(a, 6) * 220)


def spray_streak():
    yy, xx = np.mgrid[0:8, 0:32].astype(float)
    a = np.clip(1 - np.abs(yy - 3.5) / 3.5, 0, 1) * (xx / 31) ** 1.2
    return rgba(ramp(a, [(0, '#7fd0ff'), (1, '#ffffff')]), quantize(a, 6) * 255)


def build_water_particles():
    atlas = np.zeros((128, 128, 4))
    reg = {}
    for i in range(4):
        paste(atlas, droplet(8, 700 + i), i * 8, 0)
    reg['droplet'] = [0, 0, 8, 8]
    paste(atlas, bubble(), 32, 0)
    reg['bubble'] = [32, 0, 8, 8]
    paste(atlas, sparkle(), 40, 0)
    reg['sparkle'] = [40, 0, 8, 8]
    paste(atlas, spray_streak(), 48, 0)
    reg['spray'] = [48, 0, 32, 8]
    for i in range(4):
        paste(atlas, foam_puff(16, 720 + i, i / 3), i * 16, 16)
    reg['foam'] = [0, 16, 16, 16]
    paste(atlas, mist(), 64, 16)
    reg['mist'] = [64, 16, 32, 32]
    paste(atlas, splash_crown(), 96, 16)
    reg['crown'] = [96, 16, 32, 32]
    paste(atlas, ripple(), 0, 64)
    reg['ripple'] = [0, 64, 64, 64]
    paste(atlas, whirl(), 64, 64)
    reg['whirl'] = [64, 64, 64, 64]
    to_image(atlas).save(os.path.join(RP, 'textures', 'particle', 'elemarts', 'water_particles.png'))
    return reg


# ----------------------------------------------------------------------------
# Icons
# ----------------------------------------------------------------------------

I = 32
WATER = [(0, '#0d3f6e'), (0.45, '#2a86c8'), (0.8, '#6fcaf3'), (1, '#eaf9ff')]
FOAM = [(0, '#8fc8e2'), (1, '#ffffff')]
PEARL_RIM = [(0, '#1b3550'), (0.5, '#4f86b0'), (1, '#b8def5')]


def wmedallion(gold=False):
    return gt.medallion(rim_stops=None if gold else PEARL_RIM, inner='#061626', glow='#16507e', gold=gold)


def crisp(m):
    return (m > 0.5).astype(float)


def icon_jet():
    cv = wmedallion()
    stream = poly_mask(I, I, [[(5, 25), (8, 22), (25, 8), (27, 10), (11, 26), (7, 27)]])
    gt.stamp(cv, stream, WATER, 1.6, direction='d')
    core = crisp(draw_lines_mask(I, I, [(8, 25, 24, 10)], 1.0)) * crisp(stream)
    cv[..., :3] = cv[..., :3] * (1 - core[..., None]) + 255 * core[..., None]
    drops = poly_mask(I, I, [(25, 5, 28, 8), (27.5, 11, 29.5, 13), (21, 4, 23, 6)], ellipse=True)
    gt.stamp(cv, drops, FOAM)
    ring = crisp(draw_lines_mask(I, I, [(5, 21, 10, 26), (4, 24, 7, 28)], 0.9))
    cv[..., :3] = cv[..., :3] * (1 - ring[..., None]) + np.array(hexrgb('#bfe9ff'), float) * ring[..., None]
    return cv


def icon_wave():
    cv = wmedallion()
    body = poly_mask(I, I, [[(4, 25), (8, 18), (13, 11), (19, 7), (25, 7), (28, 10), (27, 14), (23, 12), (20, 14), (19, 19),
                             (22, 22), (27, 25)]])
    gt.stamp(cv, body, WATER, 1.6, direction='d')
    crest = crisp(draw_lines_mask(I, I, [(13, 11, 19, 7), (19, 7, 25, 7), (25, 7, 28, 10), (28, 10, 27, 14)], 1.3)) * crisp(body)
    cv[..., :3] = cv[..., :3] * (1 - crest[..., None]) + 245 * crest[..., None]
    foam = poly_mask(I, I, [(5, 23, 12, 27), (14, 23, 21, 27), (20, 22, 27, 26)], ellipse=True)
    gt.stamp(cv, foam, FOAM)
    return cv


def icon_flow():
    cv = wmedallion()
    for k, (y0, x0) in enumerate(((10, 6), (16, 4), (22, 7))):
        arc = draw_lines_mask(I, I, [(x0, y0 + 2, x0 + 8, y0 - 1), (x0 + 8, y0 - 1, x0 + 18, y0), (x0 + 18, y0, x0 + 22, y0 + 3)], 2.0)
        gt.stamp(cv, arc, WATER if k != 1 else [(0, '#2a86c8'), (1, '#eaf9ff')], 1.0)
    drops = poly_mask(I, I, [(24, 6, 27, 9), (27, 13, 29, 15), (25, 24, 28, 27)], ellipse=True)
    gt.stamp(cv, drops, FOAM)
    return cv


def icon_prison():
    cv = wmedallion()
    yy, xx = np.mgrid[0:I, 0:I].astype(float)
    d = np.hypot(xx - 15.5, yy - 15.5)
    sphere = crisp(np.clip(10.5 - d, 0, 1))
    t = quantize(np.clip(0.3 + 0.6 * (1 - d / 11) + 0.3 * (1 - (xx + yy) / 64), 0, 1), 6)
    rgb = ramp(t, WATER)
    cv[..., :3] = cv[..., :3] * (1 - sphere[..., None] * 0.85) + rgb * sphere[..., None] * 0.85
    fig = crisp(poly_mask(I, I, [(13.5, 9.5, 17.5, 13.5)], ellipse=True)) + crisp(poly_mask(I, I, [[(12.5, 14), (18.5, 14), (18, 21), (13, 21)]]))
    fig = np.clip(fig, 0, 1) * sphere
    cv[..., :3] = cv[..., :3] * (1 - fig[..., None] * 0.75) + np.array(hexrgb('#0a2a45'), float) * fig[..., None] * 0.75
    swirl = crisp(draw_lines_mask(I, I, [(7, 13, 12, 7), (12, 7, 20, 6), (24, 19, 19, 25), (19, 25, 11, 25.5), (6, 18, 9, 22)], 1.1)) * sphere
    cv[..., :3] = cv[..., :3] * (1 - swirl[..., None]) + 250 * swirl[..., None]
    o = outline(sphere) * (cv[..., 3] > 0)
    cv[..., :3] = cv[..., :3] * (1 - o[..., None]) + np.array(hexrgb('#cdefff'), float) * o[..., None]
    return cv


def icon_dominion():
    cv = wmedallion(gold=True)
    yy, xx = np.mgrid[0:I, 0:I].astype(float)
    d = np.hypot(xx - 15.5, yy - 15.5)
    ang = np.arctan2(yy - 15.5, xx - 15.5)
    disc = crisp(np.clip(11 - d, 0, 1))
    arms = smoothstep(0.45, 0.75, 0.5 + 0.5 * np.sin(ang * 3 + d * 0.75)) * disc
    base = ramp(quantize(np.clip(1 - d / 11, 0, 1), 6), [(0, '#0d3f6e'), (1, '#1f6fb0')])
    cv[..., :3] = cv[..., :3] * (1 - disc[..., None]) + base * disc[..., None]
    arm_rgb = ramp(np.clip(1 - d / 11, 0, 1), [(0, '#5fc0f0'), (1, '#ffffff')])
    cv[..., :3] = cv[..., :3] * (1 - arms[..., None]) + arm_rgb * arms[..., None]
    eye = crisp(np.clip(2 - d, 0, 1))
    cv[..., :3] = cv[..., :3] * (1 - eye[..., None]) + np.array(hexrgb('#041222'), float) * eye[..., None]
    return cv


def build_water_icons():
    for name, fn in (('water_jet', icon_jet), ('water_tidal_push', icon_wave), ('water_flow_step', icon_flow),
                     ('water_aqua_prison', icon_prison), ('water_ocean_dominion', icon_dominion)):
        gt.save_icon(fn(), 'textures', 'items', 'elemarts', f'{name}.png')


def main():
    os.makedirs(BUILD, exist_ok=True)
    regions = build_water_atlas()
    preg = build_water_particles()
    build_water_icons()
    with open(os.path.join(BUILD, 'water_regions.json'), 'w') as f:
        json.dump({'entity': regions, 'particle': preg}, f, indent=1)
    print('water textures ok:', len(regions), 'atlas columns,', len(preg), 'particle regions, 5 icons')


if __name__ == '__main__':
    main()
