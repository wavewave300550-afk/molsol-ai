"""Geometry for the Water effect entities.

All water models sample water_atlas.png (128x128, four vertically tileable
columns) and are drawn with a translucent material whose texture scrolls, so
every surface flows. Long shapes that should flow along their length (the jet,
the geyser) are modelled along +Y because side faces map texture V to Y.
"""
from __future__ import annotations

import json
import math
import os

from gen_models import Geo, rand_rot

HERE = os.path.dirname(os.path.abspath(__file__))
WREG = json.load(open(os.path.join(HERE, 'build', 'water_regions.json')))['entity']


def wgeo(ident, seed, vbw, vbh, vbo):
    return Geo(ident, seed, vbw, vbh, vbo, regions=WREG, tex=(128, 128))


def ring_cube(bone, center, radius, angle, size, mat, tilt=0.0):
    """Cube sitting `radius` in front (-Z) of `center`, swung around Y by `angle`."""
    cx, cy, cz = center
    w, h, d = size
    bone.cube(size, origin=(cx - w / 2, cy - h / 2, cz - radius - d / 2), mat=mat, rot=(tilt, angle, 0), pivot=center)


# ----------------------------------------------------------------------------
# Water Jet: 16 one-block segments along +Y (the root is pitched forward)
# ----------------------------------------------------------------------------

def water_jet():
    g = wgeo('geometry.elemarts.water_jet', 707, 34, 34, [0, 0, 0])
    rnd = g.rnd
    g.bone('root', pivot=(0, 0, 0))
    nozzle = g.bone('nozzle', parent='root', pivot=(0, 0, 0))
    nozzle.locator('nozzle', (0, 2, 0))
    for k in range(8):
        ring_cube(nozzle, (0, 2, 0), 3.6, k * 45, (2.2, 5, 1.6), 'foam' if k % 2 else 'surface', tilt=-20)
    nozzle.cube((7, 3, 7), center=(0, 1.5, 0), mat='surface', rot=(0, 45, 0))
    for i in range(16):
        y0 = i * 16
        taper = 1 + i * 0.035
        seg = g.bone(f'seg_{i}', parent='root', pivot=(0, y0, 0))
        seg.cube((4.6 * taper, 16.6, 4.6 * taper), center=(0, y0 + 8, 0), mat='surface')
        seg.cube((8.2 * taper, 16.6, 8.2 * taper), center=(0, y0 + 8, 0), mat='deep', rot=(0, 45, 0))
        for k in range(3):
            a = i * 40 + k * 120
            r = 4.6 * taper
            cx, cz = r * math.cos(math.radians(a)), r * math.sin(math.radians(a))
            seg.cube((1.8, 12, 1.8), center=(cx, y0 + 8, cz), mat='foam', rot=(0, -a, 18))
        if i % 2 == 1:
            for k in range(2):
                a = rnd.uniform(0, 360)
                r = 6.4 * taper
                seg.cube((1.3, 1.3, 1.3), center=(r * math.cos(math.radians(a)), y0 + rnd.uniform(2, 14), r * math.sin(math.radians(a))),
                         mat='spray', rot=rand_rot(rnd))
    tip = g.bone('tip', parent='root', pivot=(0, 0, 0))
    tip.locator('tip', (0, 1, 0))
    for k in range(10):
        ring_cube(tip, (0, 0, 0), 4.5, k * 36, (2.6, 7, 1.2), 'foam' if k % 2 else 'spray', tilt=48)
    tip.cube((9, 2, 9), center=(0, 0, 0), mat='foam', rot=(0, 22, 0))
    return g


# ----------------------------------------------------------------------------
# Tidal wave: ten columns across X, each a breaking wave profile facing -Z
# ----------------------------------------------------------------------------

def polyline_slabs(bone, xc, width, pts, thick, mats):
    """Slabs along a (y, z) polyline in the YZ plane, centred on x = xc. A cube
    long in Y is pitched so its +Y follows each segment (+rx tips +Y toward -Z)."""
    for k in range(len(pts) - 1):
        (y0, z0), (y1, z1) = pts[k], pts[k + 1]
        dy, dz = y1 - y0, z1 - z0
        ln = math.hypot(dy, dz) + 1.2
        theta = math.degrees(math.atan2(-dz, dy))
        mat = mats[min(k, len(mats) - 1)]
        bone.cube((width, ln, thick), center=(xc, (y0 + y1) / 2, (z0 + z1) / 2), mat=mat, rot=(theta, 0, 0))


# Breaking-wave cross-section (y, z) for a full-height column; -Z is the front.
WAVE_BACK = [(0, 22), (10, 16), (20, 10), (28, 4), (34, -1)]
WAVE_LIP = [(34, -1), (36.5, -5.5), (35, -10.5), (30, -14), (24, -15)]
WAVE_FACE = [(0, -3), (9, -5), (18, -6.2), (25, -6.5)]
WAVE_COLS = 8


def tidal_wave(ident='geometry.elemarts.tidal_wave'):
    g = wgeo(ident, 708, 7, 5, [0, 1.4, 0])
    rnd = g.rnd
    g.bone('root', pivot=(0, 0, 0)).locator('crest', (0, 33, -6)).locator('base', (0, 1, -12))
    for i in range(WAVE_COLS):
        xc = -(WAVE_COLS - 1) * 4 + i * 8
        h = 0.55 + 0.45 * math.sin(math.pi * (i + 0.5) / WAVE_COLS)
        sy = lambda pts: [(y * h, z) for y, z in pts]  # noqa: E731
        col = g.bone(f'col_{i}', parent='root', pivot=(xc, 0, 0))
        polyline_slabs(col, xc, 8.7, sy(WAVE_BACK), 6, ['deep', 'deep', 'deep', 'surface'])
        polyline_slabs(col, xc, 8.5, sy(WAVE_FACE), 3.5, ['surface'])
        col.cube((8.4, 16 * h, 14), center=(xc, 8 * h, 7), mat='deep')
        col.cube((9.6, 5, 9), center=(xc, 2.2, -10), mat='foam', rot=(0, rnd.uniform(-12, 12), 0))
        col.cube((7, 2.5, 6), center=(xc + rnd.uniform(-1.5, 1.5), 1.2, -17), mat='spray', rot=(0, rnd.uniform(-25, 25), 0))
        ty, tz = WAVE_LIP[0][0] * h, WAVE_LIP[0][1]
        lip = g.bone(f'lip_{i}', parent=f'col_{i}', pivot=(xc, ty, tz))
        polyline_slabs(lip, xc, 8.6, sy(WAVE_LIP), 3.4, ['foam', 'surface', 'surface', 'spray'])
        for k in range(3):
            lip.cube((2.0, 2.0, 2.0), center=(xc + rnd.uniform(-3.5, 3.5), ty + rnd.uniform(1.5, 5), tz - rnd.uniform(0, 9)),
                     mat='spray', rot=rand_rot(rnd))
    return g


# ----------------------------------------------------------------------------
# Riptide: the current left behind by Flow Step (8 blocks along -Z)
# ----------------------------------------------------------------------------

def riptide():
    g = wgeo('geometry.elemarts.riptide', 709, 20, 3, [0, 0.5, 0])
    rnd = g.rnd
    g.bone('root', pivot=(0, 0, 0))
    for i in range(8):
        zc = -i * 16 - 8
        w = 11 - i * 0.5
        seg = g.bone(f'seg_{i}', parent='root', pivot=(0, 9, zc))
        seg.cube((w, 1.2, 16.6), center=(0, 0.6, zc), mat={'*': 'deep', 'up': 'surface'}, rot=(0, rnd.uniform(-6, 6), 0))
        seg.cube((8.5, 8.5, 16.8), center=(0, 9, zc), mat='deep', rot=(0, 0, 45))
        seg.cube((4.6, 4.6, 16.8), center=(0, 9, zc), mat='surface', rot=(0, 0, 22))
        for k in range(3):
            a = i * 55 + k * 120
            cx = 6.2 * math.cos(math.radians(a))
            cy = 9 + 5.8 * math.sin(math.radians(a))
            seg.cube((2.8, 2.2, 16.2), center=(cx, cy, zc), mat='foam' if k == 0 else 'surface', rot=(0, 0, a))
        if i % 2 == 0:
            for s in (-1, 1):
                seg.cube((3, 2.5, 6), center=(s * (w / 2 + 1), 1.2, zc + rnd.uniform(-4, 4)), mat='foam', rot=(0, rnd.uniform(-25, 25), s * 20))
    crest = g.bone('crest', parent='root', pivot=(0, 0, -128))
    crest.locator('crest', (0, 3, -128))
    for k in range(9):
        ring_cube(crest, (0, 2, -128), 6, -80 + k * 20, (3.4, 6, 1.6), 'foam' if k % 2 else 'spray', tilt=40)
    return g


# ----------------------------------------------------------------------------
# Aqua Prison: a wobbling translucent sphere wrapped in spinning currents
# ----------------------------------------------------------------------------

def aqua_prison():
    C = (0, 22, 0)
    g = wgeo('geometry.elemarts.aqua_prison', 710, 4.5, 4.5, [0, 1.4, 0])
    rnd = g.rnd
    g.bone('root', pivot=C).locator('center', C)
    core = g.bone('core', parent='root', pivot=C)
    for rot in ((0, 0, 0), (45, 45, 0), (0, 45, 45)):
        core.cube((29, 29, 29), center=C, mat='deep', rot=rot)
    core.cube((15, 15, 15), center=C, mat='surface', rot=(20, 30, 10))
    for k, tilt in enumerate(((0, 0, 0), (62, 0, 0), (0, 0, 62))):
        g.bone(f'band_{k}', parent='root', pivot=C, rotation=tilt)
        spin = g.bone(f'spin_{k}', parent=f'band_{k}', pivot=C)
        n = 14
        for j in range(n):
            ring_cube(spin, C, 24.5, j * 360 / n, (11.8, 2.4 - k * 0.3, 2.4), 'foam' if j % 3 == 0 else 'surface')
    drops = g.bone('drops', parent='root', pivot=C)
    for j in range(9):
        ring_cube(drops, (0, C[1] + rnd.uniform(-10, 10), 0), 29, j * 40 + rnd.uniform(-8, 8), (1.8, 1.8, 1.8), 'spray')
    return g


# ----------------------------------------------------------------------------
# Maelstrom: a whirlpool basin, faster towards the eye (Ocean Dominion)
# ----------------------------------------------------------------------------

MAELSTROM_RINGS = [20, 38, 56, 76, 98, 118]


def maelstrom():
    g = wgeo('geometry.elemarts.maelstrom', 711, 18, 3, [0, 0.4, 0])
    rnd = g.rnd
    g.bone('root', pivot=(0, 0, 0)).locator('center', (0, 2, 0))
    eye = g.bone('eye', parent='root', pivot=(0, 0, 0))
    eye.cube((11, 14, 11), center=(0, 7, 0), mat='surface', rot=(0, 45, 0))
    eye.cube((6, 22, 6), center=(0, 11, 0), mat='foam')
    for k in range(6):
        ring_cube(eye, (0, 3, 0), 9, k * 60, (6, 3, 3), 'foam', tilt=-25)
    for k, r in enumerate(MAELSTROM_RINGS):
        ring = g.bone(f'ring_{k}', parent='root', pivot=(0, 0, 0))
        y = 0.8 + k * 1.8
        n = max(6, int(2 * math.pi * r / 20))
        w = 17 + k * 1.5
        for j in range(n):
            mat = 'surface' if j % 3 == 0 else 'deep'
            ring_cube(ring, (0, y, 0), r, j * 360 / n + rnd.uniform(-2, 2), (2 * math.pi * r / n + 2.5, 1.6 + k * 0.5, w), mat)
        for arm in range(4):
            a = arm * 90 + k * 34
            ring_cube(ring, (0, y + 1.0, 0), r, a, (14 + k * 4, 2.2 + k * 0.4, 5), 'foam', tilt=0)
            ring_cube(ring, (0, y + 0.8, 0), r - w * 0.3, a + 9, (9 + k * 2, 1.8 + k * 0.4, 3), 'spray', tilt=0)
    return g


# ----------------------------------------------------------------------------
# Geyser: an eight-block spout with a flaring crown
# ----------------------------------------------------------------------------

def geyser():
    g = wgeo('geometry.elemarts.geyser', 712, 7, 11, [0, 4.5, 0])
    rnd = g.rnd
    base = g.bone('base', pivot=(0, 0, 0))
    base.locator('base', (0, 1, 0))
    g.bone('root', pivot=(0, 0, 0))
    for k in range(12):
        ring_cube(base, (0, 1.5, 0), 17, k * 30 + rnd.uniform(-6, 6), (11, 3, 7), 'foam' if k % 2 else 'surface')
    for i in range(8):
        y0 = i * 16
        w = 22 - i * 1.3
        seg = g.bone(f'seg_{i}', parent='root', pivot=(0, y0, 0))
        seg.cube((w, 16.6, w), center=(0, y0 + 8, 0), mat='deep')
        seg.cube((w * 0.78, 16.6, w * 0.78), center=(0, y0 + 8, 0), mat='surface', rot=(0, 45, 0))
        for k in range(2):
            a = i * 45 + k * 180
            r = w * 0.56
            seg.cube((2.6, 14, 2.6), center=(r * math.cos(math.radians(a)), y0 + 8, r * math.sin(math.radians(a))), mat='foam', rot=(0, -a, 20))
    crown = g.bone('crown', parent='root', pivot=(0, 128, 0))
    crown.locator('crown', (0, 134, 0))
    for k in range(12):
        ring_cube(crown, (0, 132, 0), 6, k * 30, (3.4, 14, 1.8), 'foam' if k % 2 else 'spray', tilt=72)
    crown.cube((14, 8, 14), center=(0, 132, 0), mat='surface', rot=(0, 20, 0))
    return g


def build():
    out = [
        water_jet().save('elemarts_water_jet'),
        tidal_wave().save('elemarts_tidal_wave'),
        riptide().save('elemarts_riptide'),
        aqua_prison().save('elemarts_aqua_prison'),
        maelstrom().save('elemarts_maelstrom'),
        geyser().save('elemarts_geyser'),
    ]
    for p in out:
        d = json.load(open(p))
        bones = d['minecraft:geometry'][0]['bones']
        print(os.path.basename(p), 'bones:', len(bones), 'cubes:', sum(len(b.get('cubes', [])) for b in bones))


if __name__ == '__main__':
    build()
