"""Builds the custom 3D geometry for every Earth effect entity.

Models are assembled from many rotated cubes with per-face UVs that sample the
shared 256x256 earth atlas, so a single texture (and a single draw material) is
used by all Earth entities. Conventions (Bedrock):
  * 16 units = 1 block, model front faces -Z.
  * A cube rotated about a pivot keeps its distance to that pivot, which lets us
    scatter chunks/crystals over spheres without caring about axis conventions.
  * Rotations follow Bedrock: +rx tips a part's top toward -Z (front), +rz tips
    it toward +X (see preview.py for the exact matrix).
"""
from __future__ import annotations

import json
import math
import os
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
RP = os.path.join(ROOT, 'packs', 'resource_packs', 'elemental_arts_rp')
REG = json.load(open(os.path.join(HERE, 'build', 'atlas_regions.json')))['entity']
DENSITY = 2.0  # texture pixels per model unit (32 px per block)


def r3(v):
    return [round(float(x), 3) for x in v]


class Bone:
    def __init__(self, geo, name, parent=None, pivot=(0, 0, 0), rotation=None):
        self.geo = geo
        self.d = {'name': name, 'pivot': r3(pivot)}
        if parent:
            self.d['parent'] = parent
        if rotation is not None:
            self.d['rotation'] = r3(rotation)
        self.d['cubes'] = []

    def locator(self, name, pos):
        self.d.setdefault('locators', {})[name] = r3(pos)
        return self

    def cube(self, size, center=None, origin=None, mat='basalt', rot=None, pivot=None, inflate=None):
        size = np.array(size, float)
        if origin is None:
            origin = np.array(center, float) - size / 2
        origin = np.array(origin, float)
        mats = mat if isinstance(mat, dict) else {'*': mat}
        sx, sy, sz = size
        dims = {'north': (sx, sy), 'south': (sx, sy), 'east': (sz, sy), 'west': (sz, sy), 'up': (sx, sz), 'down': (sx, sz)}
        uv = {}
        for face, (fw, fh) in dims.items():
            region = self.geo.regions[mats.get(face, mats.get('side' if face not in ('up', 'down') else '_', mats.get('*', 'basalt')))]
            rx, ry, rw, rh = region
            uw = int(min(rw, max(1, round(fw * DENSITY))))
            uh = int(min(rh, max(1, round(fh * DENSITY))))
            ox = rx + int(self.geo.rnd.integers(0, rw - uw + 1))
            oy = ry + int(self.geo.rnd.integers(0, rh - uh + 1))
            uv[face] = {'uv': [ox, oy], 'uv_size': [uw, uh]}
        c = {'origin': r3(origin), 'size': r3(size), 'uv': uv}
        if rot is not None and any(abs(a) > 1e-6 for a in rot):
            c['rotation'] = r3(rot)
            c['pivot'] = r3(pivot if pivot is not None else origin + size / 2)
        if inflate:
            c['inflate'] = inflate
        self.d['cubes'].append(c)
        return self


class Geo:
    def __init__(self, ident, seed, vb_w, vb_h, vb_off, regions=None, tex=(256, 256)):
        self.ident = ident
        self.rnd = np.random.default_rng(seed)
        self.bones = []
        self.vb = (vb_w, vb_h, vb_off)
        self.regions = regions if regions is not None else REG
        self.tex = tex

    def bone(self, name, parent=None, pivot=(0, 0, 0), rotation=None):
        b = Bone(self, name, parent, pivot, rotation)
        self.bones.append(b)
        return b

    def json(self):
        bones = []
        for b in self.bones:
            d = dict(b.d)
            if not d['cubes']:
                del d['cubes']
            bones.append(d)
        return {
            'format_version': '1.16.0',
            'minecraft:geometry': [{
                'description': {
                    'identifier': self.ident,
                    'texture_width': self.tex[0],
                    'texture_height': self.tex[1],
                    'visible_bounds_width': self.vb[0],
                    'visible_bounds_height': self.vb[1],
                    'visible_bounds_offset': list(self.vb[2]),
                },
                'bones': bones,
            }],
        }

    def save(self, name):
        path = os.path.join(RP, 'models', 'entity', f'{name}.geo.json')
        with open(path, 'w') as f:
            json.dump(self.json(), f, indent=1)
        return path


def rand_rot(rnd, amp=180):
    return [rnd.uniform(-amp, amp) for _ in range(3)]


def shell_on_sphere(bone, rnd, center, radius, size, mat, rot):
    """Places a cube whose centre sits `radius` above `center`, then spins it about
    the centre so it lands somewhere on the sphere surface."""
    c = np.array(center, float)
    s = np.array(size, float)
    origin = c + np.array([0, radius, 0]) - s / 2
    bone.cube(s, origin=origin, mat=mat, rot=rot, pivot=c)


def crystal_on_sphere(bone, rnd, center, r0, rot, scale=1.0):
    c = np.array(center, float)
    y = r0
    for w, h in ((4.2, 6), (3.2, 4.5), (2.2, 3.5), (1.2, 2.5)):
        w *= scale
        h *= scale
        origin = c + np.array([-w / 2, y, -w / 2])
        bone.cube((w, h, w), origin=origin, mat='amber', rot=rot, pivot=c)
        y += h * 0.92


# ----------------------------------------------------------------------------
# Boulder (Boulder Cannon) and Meteor (Continental Collapse)
# ----------------------------------------------------------------------------

def boulder(ident, seed, radius, center_y, hot=False):
    vb = radius * 2.6 / 16
    g = Geo(ident, seed, round(vb + 0.5, 1), round(vb + 0.5, 1), [0, round(center_y / 16, 2), 0])
    C = (0, center_y, 0)
    rnd = g.rnd
    g.bone('root', pivot=C).locator('center', C)
    core = g.bone('core', parent='root', pivot=C)
    s = radius * 1.32
    mats = (['magma_heavy', 'magma', 'basalt_warm', 'magma_heavy', 'basalt', 'magma', 'magma_heavy'] if hot else
            ['basalt', 'basalt_warm', 'magma', 'strata', 'basalt', 'basalt_warm'])
    for i, m in enumerate(mats):
        k = s * rnd.uniform(0.9, 1.05)
        core.cube((k, k * rnd.uniform(0.85, 1.0), k * rnd.uniform(0.9, 1.05)), center=C,
                  mat={'*': m, 'up': 'moss' if (not hot and i == 0) else m}, rot=rand_rot(rnd))
    chunk_mats = ['basalt', 'basalt_warm', 'moss', 'strata', 'magma'] if not hot else ['magma_heavy', 'basalt', 'magma', 'basalt_warm']
    for i in range(14 if not hot else 16):
        k = radius * rnd.uniform(0.38, 0.62)
        shell_on_sphere(core, rnd, C, radius * rnd.uniform(0.66, 0.78), (k, k * rnd.uniform(0.6, 1.0), k),
                        chunk_mats[i % len(chunk_mats)], rand_rot(rnd))
    crystals = g.bone('crystals', parent='core', pivot=C)
    for i in range(3 if not hot else 5):
        crystal_on_sphere(crystals, rnd, C, radius * 0.58, rand_rot(rnd), scale=radius / 13 * rnd.uniform(0.55, 0.75))
    orbit = g.bone('orbit', parent='root', pivot=C)
    for i in range(5):
        a = i / 5 * math.tau
        rr = radius * 1.55
        p = (math.cos(a) * rr, center_y + rnd.uniform(-4, 4), math.sin(a) * rr)
        k = rnd.uniform(2.2, 3.6) * radius / 13
        orbit.cube((k, k, k), center=p, mat='basalt_warm' if i % 2 else 'magma', rot=rand_rot(rnd))
    return g


# ----------------------------------------------------------------------------
# Tectonic Rupture spike cluster
# ----------------------------------------------------------------------------

def spike_column(bone, rnd, base, segs, mats, jitter=1.0, lean=6):
    x, y, z = base
    for i, (w, h, d) in enumerate(segs):
        x += rnd.uniform(-jitter, jitter) * 0.6
        z += rnd.uniform(-jitter, jitter) * 0.6
        origin = (x - w / 2, y, z - d / 2)
        rot = (rnd.uniform(-lean, lean), rnd.uniform(-25, 25), rnd.uniform(-lean, lean))
        bone.cube((w, h + 1.2, d), origin=origin, mat=mats[min(i, len(mats) - 1)], rot=rot, pivot=(x, y, z))
        y += h


def rupture_spike():
    g = Geo('geometry.elemarts.rupture_spike', 202, 4, 5, [0, 1.5, 0])
    rnd = g.rnd
    g.bone('root', pivot=(0, 0, 0)).locator('top', (0, 40, 0)).locator('base', (0, 0, 0))
    rubble = g.bone('rubble', parent='root', pivot=(0, 0, 0))
    for i in range(12):
        a = i / 12 * math.tau + rnd.uniform(-0.2, 0.2)
        rr = rnd.uniform(6, 13)
        k = rnd.uniform(3, 6.5)
        rubble.cube((k, k * 0.7, k * rnd.uniform(0.8, 1.2)), center=(math.cos(a) * rr, k * 0.15, math.sin(a) * rr),
                    mat=['soil', 'basalt', 'crust_top', 'basalt_warm'][i % 4], rot=rand_rot(rnd, 40))
    main = g.bone('spike_main', parent='root', pivot=(0, -8, 0), rotation=(5, 0, -4))
    spike_column(main, rnd, (0, -10, 0),
                 [(12, 13, 11), (10.5, 11, 9.5), (8.5, 10, 8), (7, 9, 6.5), (5.5, 8, 5), (4, 6, 3.6), (2.6, 5, 2.4), (1.4, 4, 1.3)],
                 ['strata', 'strata', 'magma', 'basalt', 'magma', 'basalt_warm', 'basalt', 'basalt'], 1.2, 7)
    # chips growing off the main spike
    for i, (y, a) in enumerate(((10, 0.4), (19, 2.5), (26, 4.4))):
        p = (math.cos(a) * 4.5, y, math.sin(a) * 4.5)
        for j, (w, h) in enumerate(((3, 6), (2, 4.5), (1.1, 3))):
            main.cube((w, h, w), origin=(p[0] - w / 2, p[1] + j * 4.6, p[2] - w / 2), mat='basalt_warm',
                      rot=(-math.sin(a) * 38, 0, math.cos(a) * 38), pivot=p)
    sides = [((8, -4, 4), 'spike_a', [(7.5, 10, 7), (6, 8, 5.5), (4.5, 7, 4), (3, 6, 2.6), (1.6, 4, 1.4)]),
             ((-7, -4, 5), 'spike_b', [(6.5, 9, 6), (5, 7.5, 4.6), (3.6, 6, 3.4), (2.2, 5, 2), (1.1, 3, 1)]),
             ((-3, -4, -8), 'spike_c', [(7, 9, 6.5), (5.5, 8, 5), (4, 7, 3.6), (2.6, 5, 2.2), (1.3, 3.5, 1.1)]),
             ((7, -4, -6), 'spike_d', [(5.5, 8, 5), (4, 6.5, 3.8), (2.8, 5, 2.4), (1.4, 3.5, 1.2)])]
    for (x, y, z), name, segs in sides:
        n = math.hypot(x, z)
        tilt = 22
        # top of the column leans away from the cluster centre
        rot = (-(z / n) * tilt, 0, (x / n) * tilt)
        b = g.bone(name, parent='root', pivot=(x, y, z), rotation=rot)
        spike_column(b, rnd, (x, y, z), segs, ['strata', 'basalt', 'magma', 'basalt_warm', 'basalt'], 0.8, 8)
    shards = g.bone('shards', parent='root', pivot=(0, 0, 0))
    for i in range(6):
        a = i / 6 * math.tau
        k = rnd.uniform(1.5, 2.6)
        shards.cube((k, k, k), center=(math.cos(a) * 5, 6 + i * 2, math.sin(a) * 5), mat='basalt_warm', rot=rand_rot(rnd))
    return g


# ----------------------------------------------------------------------------
# Earthen Grasp: the giant stone hand
# ----------------------------------------------------------------------------

def stone_hand():
    g = Geo('geometry.elemarts.earthen_grasp', 303, 5, 7, [0, 2.2, 0])
    rnd = g.rnd
    g.bone('root', pivot=(0, 0, 0)).locator('base', (0, 0, 0))
    rubble = g.bone('rubble', parent='root', pivot=(0, 0, 0))
    for i in range(14):
        a = i / 14 * math.tau + rnd.uniform(-0.15, 0.15)
        rr = rnd.uniform(9, 16)
        k = rnd.uniform(3.5, 7)
        rubble.cube((k, k * 0.75, k), center=(math.cos(a) * rr, k * 0.2, math.sin(a) * rr),
                    mat=['soil', 'crust_top', 'basalt', 'basalt_warm', 'moss'][i % 5], rot=rand_rot(rnd, 35))
    rubble.cube((15, 18, 15), origin=(-7.5, -18.5, -7.5), mat='soil', rot=(0, 12, 0), pivot=(0, -9, 0))
    arm = g.bone('arm', parent='root', pivot=(0, 0, 0))
    arm.cube((13.5, 10, 13.5), origin=(-6.75, -9, -6.75), mat='granite', rot=(0, 30, 0), pivot=(0, -4, 0))
    arm.cube((13, 15, 13), origin=(-6.5, -1, -6.5), mat={'*': 'granite', 'up': 'moss'}, rot=(0, -8, 0), pivot=(0, 6, 0))
    arm.cube((11.5, 14, 11.5), origin=(-5.75, 13, -5.75), mat='granite', rot=(0, 6, 0), pivot=(0, 20, 0))
    arm.cube((13.2, 5, 13.2), origin=(-6.6, 15.5, -6.6), mat='armor_trim', rot=(0, 6, 0), pivot=(0, 18, 0))
    arm.cube((12.6, 2, 12.6), origin=(-6.3, 9, -6.3), mat='rune', rot=(0, -8, 0), pivot=(0, 10, 0))
    for i in range(7):  # plates and ridges around the forearm
        a = i / 7 * math.tau
        p = (math.cos(a) * 6.2, rnd.uniform(2, 22), math.sin(a) * 6.2)
        arm.cube((4, rnd.uniform(5, 9), 4), center=p, mat=['granite', 'knuckle', 'basalt_warm'][i % 3],
                 rot=(rnd.uniform(-15, 15), math.degrees(-a), rnd.uniform(-15, 15)))
    for i, a in enumerate((0.8, 3.6)):
        cp = (math.cos(a) * 5.5, 8 + i * 9, math.sin(a) * 5.5)
        for j, (w, h) in enumerate(((3.4, 5), (2.4, 4), (1.4, 3))):
            arm.cube((w, h, w), origin=(cp[0] - w / 2, cp[1] + j * 4, cp[2] - w / 2), mat='amber',
                     rot=(-math.sin(a) * 40, 0, math.cos(a) * 40), pivot=cp)
    wrist = g.bone('wrist', parent='arm', pivot=(0, 27, 0))
    wrist.cube((10.5, 5, 10.5), origin=(-5.25, 26, -5.25), mat='granite', rot=(0, 20, 0), pivot=(0, 28, 0))
    palm = g.bone('palm', parent='wrist', pivot=(0, 30, 0))
    palm.locator('grip', (0, 40, 0))
    palm.cube((22, 7, 22), origin=(-11, 30, -11), mat={'*': 'granite', 'up': 'granite', 'down': 'knuckle'})
    palm.cube((15, 0.6, 15), origin=(-7.5, 36.8, -7.5), mat='rune')
    palm.cube((23, 5, 5), origin=(-11.5, 33, -13.5), mat={'*': 'knuckle', 'up': 'moss'})
    palm.cube((8, 6, 6), origin=(-10, 31, 6), mat='granite', rot=(0, 0, 8), pivot=(-6, 34, 9))
    palm.cube((8, 6, 6), origin=(2, 31, 6), mat='granite', rot=(0, 0, -8), pivot=(6, 34, 9))
    palm.cube((6, 3, 18), origin=(-13, 31.5, -9), mat='basalt_warm', rot=(0, 0, 6), pivot=(-11, 33, 0))
    palm.cube((6, 3, 18), origin=(7, 31.5, -9), mat='basalt_warm', rot=(0, 0, -6), pivot=(11, 33, 0))
    fingers = [(-8.25, 0.86, -9), (-2.75, 1.0, -3), (2.75, 0.95, 3), (8.25, 0.78, 9)]
    for fi, (fx, length, splay) in enumerate(fingers, start=1):
        pz = -10.5
        y0 = 36
        segs = [(5.2, 11 * length), (4.6, 9 * length), (4.0, 7.5 * length)]
        parent = 'palm'
        for si, (w, h) in enumerate(segs, start=1):
            name = f'finger{fi}_{si}'
            rot = (0, 0, splay) if si == 1 else None
            b = g.bone(name, parent=parent, pivot=(fx, y0, pz), rotation=rot)
            b.cube((w, h + 0.6, w), origin=(fx - w / 2, y0, pz - w / 2), mat={'*': 'granite', 'up': 'moss', 'north': 'knuckle' if si == 1 else 'granite'})
            b.cube((w + 0.8, 2.2, w + 0.8), origin=(fx - w / 2 - 0.4, y0 - 0.6, pz - w / 2 - 0.4), mat='knuckle')
            if si == 3:
                b.cube((2.6, 3.4, 2.6), origin=(fx - 1.3, y0 + h, pz - 1.3 + 0.6), mat='basalt', rot=(-12, 0, 0),
                       pivot=(fx, y0 + h, pz))
            parent = name
            y0 += h
    # Thumb on the -X side, leaning outwards; curls across the palm.
    t1 = g.bone('thumb_1', parent='palm', pivot=(-11, 34, 3), rotation=(0, 0, -28))
    t1.cube((6.2, 11, 6.2), origin=(-14.1, 34, -0.1), mat={'*': 'granite', 'up': 'moss'})
    t1.cube((7, 2.4, 7), origin=(-14.5, 33.4, -0.5), mat='knuckle')
    t2 = g.bone('thumb_2', parent='thumb_1', pivot=(-11, 45, 3))
    t2.cube((5.2, 9, 5.2), origin=(-13.6, 45, 0.4), mat='granite')
    t2.cube((2.8, 3.4, 2.8), origin=(-12.4, 54, 1.6), mat='basalt')
    return g


# ----------------------------------------------------------------------------
# Lithic Armor (follower shell around the player)
# ----------------------------------------------------------------------------

def lithic_armor():
    g = Geo('geometry.elemarts.lithic_armor', 404, 3, 3.5, [0, 1.1, 0])
    rnd = g.rnd
    g.bone('root', pivot=(0, 0, 0)).locator('chest', (0, 18, -5))
    body = g.bone('body', parent='root', pivot=(0, 12, 0))
    chest = g.bone('chest', parent='body', pivot=(0, 18, -4))
    chest.cube((10.5, 10, 1.8), origin=(-5.25, 13, -5), mat='armor_plate', rot=(-5, 0, 0), pivot=(0, 13, -4))
    chest.cube((9, 2.6, 2.2), origin=(-4.5, 22.6, -4.8), mat='armor_trim')
    chest.cube((4, 4.2, 0.9), origin=(-2, 16.2, -5.9), mat='rune')
    chest.cube((2.2, 2.2, 1.2), origin=(-1.1, 21, -6.1), mat='amber', rot=(0, 0, 45), pivot=(0, 22.1, -5.5))
    for sx in (-1, 1):
        chest.cube((1.6, 8.5, 5.5), origin=(sx * 5.8 - 0.8, 13.5, -3.6), mat='armor_dark', rot=(0, sx * 8, 0), pivot=(sx * 5.8, 17, -1))
    chest.cube((10.5, 10, 1.6), origin=(-5.25, 13, 3.2), mat='armor_plate')
    chest.cube((3, 8, 1.2), origin=(-1.5, 14, 4.6), mat='rune')
    chest.cube((10.6, 2.2, 7.6), origin=(-5.3, 11.2, -3.8), mat='armor_trim')
    for sx, name in ((1, 'pauldron_r'), (-1, 'pauldron_l')):
        p = g.bone(name, parent='body', pivot=(sx * 6, 23, 0))
        for i, (w, h, d, dy, ang, m) in enumerate(((8.5, 2.4, 7.5, 23.5, 14, 'armor_plate'), (7.5, 2.2, 8, 21.2, 28, 'armor_dark'),
                                                   (6, 2, 8.4, 18.8, 42, 'armor_plate'))):
            x0 = sx * (3.5 + i * 1.6) - (0 if sx > 0 else w)
            p.cube((w, h, d), origin=(x0, dy, -d / 2), mat={'*': m, 'side': 'armor_trim' if i == 0 else m},
                   rot=(0, 0, sx * ang), pivot=(sx * 6, dy + 1, 0))
        cp = (sx * 8, 25.5, 0.5)
        for j, (w, h) in enumerate(((2.6, 3.5), (1.8, 3), (1, 2.4))):
            p.cube((w, h, w), origin=(cp[0] - w / 2, cp[1] + j * 3, cp[2] - w / 2), mat='amber',
                   rot=(0, 0, sx * 18), pivot=cp)
    tas = g.bone('tassets', parent='body', pivot=(0, 11, 0))
    tas.cube((8, 5.2, 1.3), origin=(-4, 5.8, -4.6), mat='armor_plate', rot=(-10, 0, 0), pivot=(0, 11, -4))
    for sx in (-1, 1):
        tas.cube((1.3, 5, 5.4), origin=(sx * 5.2 - 0.65, 6, -2.7), mat='armor_plate', rot=(0, 0, -sx * 8), pivot=(sx * 5.2, 11, 0))
    tas.cube((7, 4.6, 1.3), origin=(-3.5, 6.2, 3.6), mat='armor_dark')
    halo = g.bone('halo', parent='root', pivot=(0, 29, 6.6))
    for i in range(8):
        k = 2.6 if i % 2 == 0 else 1.8
        halo.cube((k, k, 1.6), origin=(-k / 2, 29 + 6.8 - k / 2, 6.6 - 0.8), mat='amber' if i % 2 == 0 else 'rune',
                  rot=(0, 0, i * 45), pivot=(0, 29, 6.6))
    orbit = g.bone('orbit', parent='root', pivot=(0, 14, 0))
    for i in range(3):
        w = g.bone(f'ward_{i + 1}', parent='orbit', pivot=(0, 14, 0), rotation=(0, i * 120, 0))
        w.cube((7.5, 10, 1.8), origin=(-3.75, 9, -17.4), mat={'*': 'armor_plate', 'side': 'armor_trim'})
        w.cube((4.4, 5.6, 0.7), origin=(-2.2, 11.2, -18.1), mat='rune')
        w.cube((8.5, 1.6, 2.4), origin=(-4.25, 18.6, -17.7), mat='armor_trim')
        w.cube((2.2, 2.2, 2.2), origin=(-1.1, 7.4, -17.6), mat='amber', rot=(0, 0, 45), pivot=(0, 8.5, -16.5))
    return g


# ----------------------------------------------------------------------------
# Tectonic plate (Continental Collapse)
# ----------------------------------------------------------------------------

def tectonic_plate():
    g = Geo('geometry.elemarts.tectonic_plate', 505, 6, 5, [0, 1.0, 0])
    rnd = g.rnd
    g.bone('root', pivot=(0, 0, 0)).locator('top', (0, 4, 0))
    slab = g.bone('slab', parent='root', pivot=(0, -2, 20))
    slab.locator('rim', (0, 2, -20))
    slab.cube((40, 12, 40), origin=(-20, -12, -20), mat={'*': 'crust_side', 'up': 'crust_top', 'down': 'magma_heavy'})
    slab.cube((36, 5, 36), origin=(-18, -17, -18), mat={'*': 'magma', 'down': 'magma_heavy'})
    for i in range(7):
        w, d = rnd.uniform(8, 15), rnd.uniform(8, 15)
        x, z = rnd.uniform(-14, 14), rnd.uniform(-14, 14)
        slab.cube((w, rnd.uniform(1.5, 3.5), d), center=(x, 0.6, z),
                  mat={'*': 'crust_side', 'up': ['crust_top', 'moss', 'basalt_warm'][i % 3]},
                  rot=(rnd.uniform(-5, 5), rnd.uniform(-40, 40), rnd.uniform(-5, 5)))
    for i in range(16):  # jagged rim
        t = i / 16
        if t < 0.25:
            x, z = -20 + t * 160, -20
        elif t < 0.5:
            x, z = 20, -20 + (t - 0.25) * 160
        elif t < 0.75:
            x, z = 20 - (t - 0.5) * 160, 20
        else:
            x, z = -20, 20 - (t - 0.75) * 160
        k = rnd.uniform(6, 11)
        slab.cube((k, k * rnd.uniform(0.7, 1.2), k), center=(x * 0.95, -5 + rnd.uniform(-2, 3), z * 0.95),
                  mat={'*': 'crust_side', 'up': 'crust_top'}, rot=rand_rot(rnd, 30))
    for i in range(9):  # roots of rock hanging under the crust
        x, z = rnd.uniform(-15, 15), rnd.uniform(-15, 15)
        w = rnd.uniform(4, 7)
        h = rnd.uniform(7, 13)
        slab.cube((w, h, w), origin=(x - w / 2, -17 - h + 2, z - w / 2), mat=['magma_heavy', 'basalt', 'magma'][i % 3],
                  rot=(rnd.uniform(-10, 10), rnd.uniform(0, 90), rnd.uniform(-10, 10)), pivot=(x, -16, z))
        slab.cube((w * 0.5, h * 0.6, w * 0.5), origin=(x - w / 4, -17 - h - h * 0.6 + 3, z - w / 4), mat='magma_heavy',
                  rot=(0, rnd.uniform(0, 90), 0), pivot=(x, -17 - h, z))
    for i, (x, z) in enumerate(((-12, -18), (13, -16), (0, -19))):
        cp = (x, -2, z)
        for j, (w, h) in enumerate(((4.4, 6), (3.2, 5), (2, 4), (1, 3))):
            slab.cube((w, h, w), origin=(cp[0] - w / 2, cp[1] + j * 4.8, cp[2] - w / 2), mat='amber',
                      rot=(25, rnd.uniform(-20, 20), rnd.uniform(-15, 15)), pivot=cp)
    debris = g.bone('debris', parent='root', pivot=(0, 0, 0))
    for i in range(6):
        a = i / 6 * math.tau
        k = rnd.uniform(3, 5)
        debris.cube((k, k, k), center=(math.cos(a) * 26, 10 + rnd.uniform(0, 10), math.sin(a) * 26),
                    mat=['basalt', 'magma', 'crust_side'][i % 3], rot=rand_rot(rnd))
    return g


# ----------------------------------------------------------------------------
# Fissure: a 16-block glowing fault line laid along the entity's facing (-Z)
# ----------------------------------------------------------------------------

def fissure():
    g = Geo('geometry.elemarts.fissure', 606, 34, 3, [0, 0.3, 0])
    rnd = g.rnd
    g.bone('root', pivot=(0, 0, 0))
    x = 0.0
    for i in range(16):
        z0 = -i * 16
        taper = 1.0 - i / 22
        x = float(np.clip(x + rnd.uniform(-1.6, 1.6), -4, 4))
        b = g.bone(f'seg_{i}', parent='root', pivot=(x, 0, z0 - 8))
        w = rnd.uniform(2.6, 4.2) * taper
        b.cube((w, 1.2, 17.5), center=(x, -0.2, z0 - 8), mat={'*': 'magma_heavy', 'up': 'magma_heavy'},
               rot=(0, rnd.uniform(-9, 9), 0))
        b.cube((w * 0.45, 0.6, 15), center=(x, 0.25, z0 - 8), mat='amber', rot=(0, rnd.uniform(-6, 6), 0))
        for side in (-1, 1):
            for k in range(2):
                ew = rnd.uniform(3.0, 5.0) * taper
                ln = rnd.uniform(5, 9)
                cz = z0 - 4 - k * 8 + rnd.uniform(-2, 2)
                cx = x + side * (w / 2 + ew / 2 - 0.4)
                # broken ground lips tilt up and away from the crack
                b.cube((ew, 1.8, ln), center=(cx, 0.55, cz), mat={'*': 'crust_side', 'up': 'crust_top'},
                       rot=(rnd.uniform(-5, 5), rnd.uniform(-18, 18), side * rnd.uniform(10, 22)), pivot=(cx - side * ew / 2, 0, cz))
        if i % 3 == 1:
            k = rnd.uniform(2, 3.5)
            b.cube((k, k, k), center=(x + rnd.uniform(-5, 5), 0.8, z0 - rnd.uniform(4, 12)), mat='basalt_warm', rot=rand_rot(rnd, 40))
    return g


def build():
    out = []
    out.append(boulder('geometry.elemarts.boulder', 101, 13, 14).save('elemarts_boulder'))
    out.append(boulder('geometry.elemarts.meteor', 909, 20, 22, hot=True).save('elemarts_meteor'))
    out.append(rupture_spike().save('elemarts_rupture_spike'))
    out.append(stone_hand().save('elemarts_earthen_grasp'))
    out.append(lithic_armor().save('elemarts_lithic_armor'))
    out.append(tectonic_plate().save('elemarts_tectonic_plate'))
    out.append(fissure().save('elemarts_fissure'))
    for p in out:
        d = json.load(open(p))
        bones = d['minecraft:geometry'][0]['bones']
        print(os.path.basename(p), 'bones:', len(bones), 'cubes:', sum(len(b.get('cubes', [])) for b in bones))


if __name__ == '__main__':
    build()
