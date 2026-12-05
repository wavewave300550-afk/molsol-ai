"""
THE LONG (龍) - geometry and textures of the Chinese imperial dragon.

The rest pose is a straight dragon lying along +Z (head toward -Z); every curve
of its serpentine posture comes from animation, which keeps the scale pattern
continuous along the body and the procedural motion simple.

Layers (all share one bone hierarchy):
  body  - opaque cut-out (entity_alphatest, lit)
  glow  - full-bright cut-out (eyes, jewel, Dragon Pearl and its flames)
  aura  - translucent clouds and halos (entity_alphablend)

Rotation sign reminders (geometry space, Bedrock euler):
  ry > 0 turns +Z toward +X (creature's left), rz > 0 tips +Y toward +X,
  rx > 0 tips +Y toward -Z (forward) and +Z toward +Y.
"""
from __future__ import annotations

import math
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))

from mythkit.geo import Rig                                     # noqa: E402
from mythkit import paint as P                                  # noqa: E402

NAME = "mythos.long"
SEG = 5.5             # body segment length (units)
NSEG = 18             # body segments b0..b17
TAIL = 3              # tail segments t0..t2
AXIS_Y = 10.0         # body axis height in the rest pose
NECK = 3
HEAD_Z = -NECK * 5.0  # -15: neck/head joint
ORBIT_R = 24.0        # coil/orbit radius (units) used by the summon and dismiss choreography

BODY_BONES = [f"b{i}" for i in range(NSEG)] + [f"t{i}" for i in range(TAIL)]
NECK_BONES = [f"n{i}" for i in range(NECK)]
LEGS = ("fr", "fl", "hr", "hl")
LEG_SEG = {"f": 1, "h": 11}
WHISKER_LEN = 5


def radius(i: float) -> float:
    """Half-width of the body at segment index i (negative = neck, past NSEG = tail)."""
    pts = [(-3, 3.9), (0, 4.6), (2, 5.2), (5, 5.45), (9, 5.05), (12, 4.35), (15, 3.45), (17, 2.85),
           (18, 2.35), (19, 1.85), (20, 1.4), (21, 1.0)]
    xs, ys = zip(*pts)
    return float(np.interp(i, xs, ys))


# ---------------------------------------------------------------- rotation helpers (geometry space)

def _rx(a):
    c, s = math.cos(a), math.sin(a)
    return np.array([[1, 0, 0], [0, c, -s], [0, s, c]])


def _ry(a):
    c, s = math.cos(a), math.sin(a)
    return np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]])


def _rz(a):
    c, s = math.cos(a), math.sin(a)
    return np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]])


_M = np.diag([-1.0, 1.0, 1.0])


def brot(rot):
    """Bedrock euler rotation (degrees) as a matrix acting on geometry-space vectors."""
    rx, ry, rz = (math.radians(v) for v in rot)
    rd = _rz(rz) @ _ry(-ry) @ _rx(-rx)
    return _M @ rd @ _M


def along(rot, vec):
    return brot(rot) @ np.asarray(vec, dtype=float)


# ---------------------------------------------------------------- painters

def scales(axis_y=AXIS_Y, row=2.0, col=2.1, r=5.0, seed=3, top_y=None, **kw):
    return P.dragon_scales(axis=(0.0, axis_y), row=row, col=col, nominal_r=r, seed=seed,
                           top_y=top_y if top_y is not None else axis_y + 2.5, **kw)


GOLD = P.gold()
GOLD_RIDGED = P.gold(ridges=1.1, axis="v")
SOCKET = P.flat("140a05", 0.02)
CREAM = P.belly_plates(period=1.9)
HAIR = dict(base="ffffff", shadow="c3d0e4", tip="ffe08f")


def hair(seed, lock=1.7, min_len=0.55, tip_mix=0.5, **_):
    return P.hair_locks(seed=seed, lock=lock, min_len=min_len, tip_mix=tip_mix, **HAIR)


def build() -> Rig:
    rig = Rig(NAME, seed=17)
    rig.layer_ppu = {"body": 4.0, "glow": 5.0, "aura": 2.0}
    rig.bounds = (48.0, 32.0, (0.0, 4.0, 0.0))

    rig.bone("root", [0, 0, 0])
    # world: carries the whole-body size so the orbit pivot, coil radius and choreography scale together
    rig.bone("world", [0, 0, 0], "root")
    # orbit: rotating this bone swings the dragon around a point ORBIT_R*size units to its left (+X)
    rig.bone("orbit", [ORBIT_R, 0, 0], "world")
    rig.bone("spine", [0, AXIS_Y, 0], "orbit")
    rig["spine"].locators["chest"] = (0, AXIS_Y, 4.0)

    # ------------------------------------------------------------ body chain
    parent = "spine"
    for i, name in enumerate(BODY_BONES):
        z0 = i * SEG
        b = rig.bone(name, [0, AXIS_Y, z0], parent)
        parent = name
        r = radius(i + 0.5)
        rh = r * 0.9
        infl = 0.04 if i % 2 else 0.0
        b.cube([-r, AXIS_Y - rh, z0 - 0.7], [2 * r, 2 * rh, SEG + 1.4], scales(r=r + 0.5, seed=3), inflate=infl)
        b.cube([-r * 0.72, AXIS_Y - rh - 0.55, z0 - 0.35], [r * 1.44, 1.3, SEG + 0.7], CREAM, inflate=infl * 0.5)
        if i < len(BODY_BONES) - 1:
            plate_len = SEG * 1.34
            b.cube([-r * 0.66, AXIS_Y + rh - 0.3, z0 - 0.6], [r * 1.32, 0.6, plate_len],
                   P.scale_plate(n=3, lateral="x", seed=40 + i, depth=0.45), pivot=[0, AXIS_Y + rh, z0 - 0.6],
                   rotation=[-5, 0, 0], faces=("up", "down", "east", "west"))
            for side in (-1, 1):
                x_out = side * (r - 0.05)
                b.cube([x_out - 0.3, AXIS_Y - rh * 0.4, z0 - 0.6], [0.6, rh * 1.3, plate_len],
                       P.scale_plate(n=2, lateral="y", seed=60 + i * 2 + (side > 0), depth=0.5),
                       pivot=[x_out, AXIS_Y, z0 - 0.6], rotation=[0, side * 7, -side * 5],
                       faces=("east", "west", "up", "down"))
        fin_h = max(1.8, 5.2 - i * 0.18) if i < NSEG + 1 else 0
        if fin_h:
            b.cube([0, AXIS_Y + rh - 0.6, z0 - 0.3], [0, fin_h, SEG + 0.6], P.fin_spikes(n=2, seed=31 + i),
                   faces=("east",), ppu=5)
        if i in (4, 9, 14):
            b.locators[f"body_{i}"] = (0, AXIS_Y, z0 + SEG / 2)

    # ------------------------------------------------------------ tail plume
    tail_end = len(BODY_BONES) * SEG
    tt = rig.bone("tail_tuft", [0, AXIS_Y, tail_end], BODY_BONES[-1])
    for k, roll in enumerate((-62, -34, -10, 12, 36, 62)):
        ln = 18 - abs(k - 2.5) * 2.2
        hgt = 8.0 - abs(k - 2.5) * 0.9
        tt.cube([0, AXIS_Y - hgt / 2, tail_end - 1.5], [0, hgt, ln],
                hair(90 + k, lock=1.6, min_len=0.6, tip_mix=0.65), pivot=[0, AXIS_Y, tail_end],
                rotation=[0, 0, roll], faces=("east",), ppu=4)
    for side in (-1, 1):
        tt.cube([side * 0.5, AXIS_Y - 0.5, tail_end - 3.5], [0, 5.0, 8.0], P.fin_spikes(n=3, seed=77),
                pivot=[0, AXIS_Y, tail_end - 3.5], rotation=[0, side * 12, -side * 72], faces=("east",), ppu=5)
    tt2 = rig.bone("tail_tuft2", [0, AXIS_Y, tail_end + 7], "tail_tuft")
    for k, roll in enumerate((-75, -25, 20, 70)):
        tt2.cube([0, AXIS_Y - 3.2, tail_end + 5], [0, 6.4, 14],
                 hair(110 + k, lock=1.4, min_len=0.5, tip_mix=0.75), pivot=[0, AXIS_Y, tail_end + 7],
                 rotation=[0, 0, roll], faces=("east",), ppu=4)
    tt2.locators["tail_tip"] = (0, AXIS_Y, tail_end + 16)

    # ------------------------------------------------------------ neck
    parent = "spine"
    for k, name in enumerate(NECK_BONES):
        z1 = -k * 5.0
        nb = rig.bone(name, [0, AXIS_Y, z1], parent)
        parent = name
        r = radius(-0.5 - k)
        rh = r * 0.92
        infl = 0.04 if k % 2 == 0 else 0.0
        nb.cube([-r, AXIS_Y - rh, z1 - 5.6], [2 * r, 2 * rh, 6.2], scales(r=r + 0.5, seed=5), inflate=infl)
        nb.cube([-r * 0.7, AXIS_Y - rh - 0.5, z1 - 5.3], [r * 1.4, 1.2, 5.6], CREAM)
        for side in (-1, 1):
            x_out = side * (r - 0.05)
            nb.cube([x_out - 0.3, AXIS_Y - rh * 0.35, z1 - 5.8], [0.6, rh * 1.25, 7.0],
                    P.scale_plate(n=2, lateral="y", seed=150 + k * 2 + (side > 0), depth=0.5),
                    pivot=[x_out, AXIS_Y, z1 - 5.8], rotation=[0, side * 7, -side * 5],
                    faces=("east", "west", "up", "down"))
        nb.cube([0, AXIS_Y + rh - 0.6, z1 - 5.4], [0, 4.6, 5.6], P.fin_spikes(n=2, seed=131 + k), faces=("east",),
                ppu=5)

    _head(rig)
    _legs(rig)
    _pearl(rig)
    _mane(rig)
    _aura(rig)
    return rig


# ---------------------------------------------------------------- head

def _head(rig: Rig):
    Y = AXIS_Y
    hz = HEAD_Z
    h = rig.bone("head", [0, Y, hz], NECK_BONES[-1])
    skull = scales(axis_y=12.0, row=1.3, col=1.35, r=5.0, seed=9, top_y=15.0)
    snout = scales(axis_y=11.0, row=1.05, col=1.1, r=3.5, seed=19, top_y=13.0)
    plate = lambda n, seed, depth=0.45, lat="x": P.scale_plate(n=n, lateral=lat, seed=seed, depth=depth)  # noqa

    # cranium, crown and forehead bump
    h.cube([-4.6, 7.0, -27.0], [9.2, 9.5, 13.4], skull)
    h.cube([-3.4, 16.4, -25.4], [6.8, 1.4, 10.6], skull)
    h.cube([-1.9, 17.6, -24.2], [3.8, 1.3, 4.6], P.gold(engrave=True))                 # jewel setting
    # eye sockets (dark), heavy angry brow ridges with gold rims
    for side in (-1, 1):
        h.cube([min(side * 4.35, side * 5.25), 11.7, -27.6], [0.9, 3.7, 5.0], SOCKET)
        bx0, bx1 = side * 1.2, side * 5.8
        h.cube([min(bx0, bx1), 15.6, -29.0], [abs(bx1 - bx0), 1.3, 7.4], plate(2, 21 + side, 0.4),
               pivot=[bx0, 16.0, -29.0], rotation=[10, 0, -side * 16], faces=("up", "down", "east", "west", "north"))
        # cheek puff and the gold-rimmed cheek frill sweeping back
        h.cube([min(side * 3.9, side * 5.5), 7.8, -30.5], [1.6, 4.0, 7.5], skull)
        h.cube([side * 5.2 - 0.3, 6.8, -27.0], [0.6, 5.5, 8.0], plate(3, 31 + side, 0.5, "y"),
               pivot=[side * 5.2, 9.5, -27.0], rotation=[6, side * 30, -side * 8], faces=("east", "west"))
        # leaf ears beneath the antlers
        h.cube([side * 4.6, 14.2, -21.0], [0, 3.0, 6.0], plate(1, 41 + side, 0.6, "y"),
               pivot=[side * 4.6, 15.6, -21.0], rotation=[-14, side * 38, 0], faces=("east",))
    # upper snout in two tapering blocks, nasal bridge rising to the brow
    h.cube([-3.9, 9.0, -33.0], [7.8, 4.8, 7.0], snout)
    h.cube([-3.4, 9.0, -38.6], [6.8, 4.3, 6.0], snout)
    h.cube([-2.3, 13.3, -37.0], [4.6, 1.5, 10.5], snout, pivot=[0, 13.3, -26.5], rotation=[-5, 0, 0])
    # bulbous, upturned nose with flared nostrils
    nose = P.nose_scales()
    h.cube([-4.2, 11.0, -42.4], [8.4, 4.2, 4.8], nose, pivot=[0, 11.0, -38.0], rotation=[12, 0, 0])
    h.cube([-3.4, 15.0, -41.8], [6.8, 1.0, 4.0], nose, pivot=[0, 11.0, -38.0], rotation=[12, 0, 0])
    h.cube([-3.6, 10.2, -42.0], [7.2, 0.9, 4.2], nose, pivot=[0, 11.0, -38.0], rotation=[12, 0, 0])
    for side in (-1, 1):
        # upper lip curling up at the front corners
        h.cube([min(side * 3.4, side * 4.6), 8.8, -42.0], [1.2, 3.4, 3.0], P.gold(base="d9a43a"),
               pivot=[side * 4.0, 8.8, -40.5], rotation=[0, -side * 18, -side * 18])
    # golden upper lip band, upper teeth and the great fangs hanging outside the lower jaw
    h.cube([-4.0, 8.4, -40.5], [8.0, 1.0, 14.5], P.gold(base="dcaa40"))
    h.cube([-3.1, 7.7, -39.8], [6.2, 0.8, 13.0], P.teeth(), faces=("north", "east", "west", "down"))
    for side in (-1, 1):
        fx = side * 3.35
        h.cube([fx - 0.6, 5.0, -39.6], [1.2, 3.6, 1.2], P.teeth(), pivot=[fx, 8.4, -39.0],
               rotation=[-6, 0, side * 5])
    # glow: eyes and forehead jewel
    for side in (-1, 1):
        h.cube([min(side * 4.5, side * 5.45), 12.0, -27.3], [0.95, 3.1, 4.4], P.dragon_eye(),
               layer="glow", ppu=6)
    h.cube([-1.1, 18.5, -23.1], [2.2, 1.6, 2.2], P.jewel(), layer="glow", ppu=6)
    h.locators["head"] = (0, 12.0, -28.0)
    h.locators["brow"] = (0, 19.5, -22.0)

    # lower jaw
    jaw = rig.bone("jaw", [0, 9.0, -25.0], "head")
    jaw.cube([-3.3, 5.9, -39.0], [6.6, 3.0, 15.0], snout)
    jaw.cube([-2.8, 5.0, -40.6], [5.6, 2.6, 4.6], snout)                                  # chin
    jaw.cube([-2.8, 5.4, -36.0], [5.6, 0.8, 11.0], CREAM, faces=("down",))                 # throat plates
    jaw.cube([-3.0, 8.3, -38.2], [6.0, 0.5, 13.0], P.mouth(), faces=("up",))
    jaw.cube([-1.0, 8.5, -39.6], [2.0, 0.45, 11.5], P.flat("cf3346", 0.05), faces=("up", "north"))   # tongue
    jaw.cube([-2.7, 8.3, -38.6], [5.4, 0.7, 11.0], P.teeth(), faces=("north", "east", "west", "up"))
    for side in (-1, 1):
        fx = side * 3.25
        jaw.cube([fx - 0.5, 8.4, -36.0], [1.0, 3.0, 1.0], P.teeth(), pivot=[fx, 8.4, -35.5],
                 rotation=[12, 0, -side * 6])
    jaw.locators["mouth"] = (0, 9.0, -41.0)

    beard = rig.bone("beard", [0, 5.2, -36.0], "jaw")
    for k, (roll, yaw) in enumerate(((0, 0), (-24, -14), (24, 14), (-8, -4))):
        beard.cube([0, 5.2 - 0.5, -36.5], [0, 6.0 - k * 0.6, 9.0 - k * 0.8],
                   hair(200 + k, taper=0.35, ragged=0.3, tip_mix=0.5), pivot=[0, 5.2, -36.0],
                   rotation=[62, yaw, roll], faces=("east",))

    # whiskers (barbels): five-bone chains streaming back from beside the nose
    for side, nm in ((-1, "r"), (1, "l")):
        par = "head"
        px, py, pz = side * 4.2, 11.0, -39.0
        for k in range(WHISKER_LEN):
            wb = rig.bone(f"whisker_{nm}{k}", [px, py, pz], par,
                          rotation=[6, side * 64, 0] if k == 0 else None)
            th = 0.7 - k * 0.07
            ln = 6.0 if k < WHISKER_LEN - 1 else 7.0
            wb.cube([px - th / 2, py - th / 2, pz], [th, th, ln], P.whisker(seed=k), ppu=5)
            par = wb.name
            pz += ln
        rig[par].locators[f"whisker_tip_{nm}"] = (px, py, pz)
        # brow whiskers
        bw = rig.bone(f"brow_whisker_{nm}", [side * 3.8, 16.6, -27.5], "head", rotation=[-28, side * 42, 0])
        bw.cube([side * 3.8 - 0.25, 16.35, -27.5], [0.5, 0.5, 10.0], P.whisker(root="fff7dd", tip="ffd36a"), ppu=5)

    # antlers: two-bone golden beams with tines
    for side, nm in ((-1, "r"), (1, "l")):
        ax, ay, az = side * 2.4, 17.2, -20.5
        a1 = rig.bone(f"antler_{nm}", [ax, ay, az], "head", rotation=[-30, 0, side * 18])
        a1.cube([ax - 0.8, ay - 0.6, az - 0.8], [1.6, 9.5, 1.6], GOLD_RIDGED)
        a1.cube([ax - 1.05, ay - 0.7, az - 1.05], [2.1, 1.4, 2.1], P.gold(base="c79232"))      # burr
        a1.cube([ax - 0.5, ay + 2.5, az - 0.5], [1.0, 5.5, 1.0], GOLD, pivot=[ax, ay + 2.5, az],
                rotation=[60, 0, side * 22])                                                  # brow tine
        a1.cube([ax - 0.45, ay + 6.0, az - 0.45], [0.9, 4.2, 0.9], GOLD, pivot=[ax, ay + 6.0, az],
                rotation=[-35, 0, side * 40])
        a2 = rig.bone(f"antler_{nm}2", [ax, ay + 9.0, az], f"antler_{nm}", rotation=[-26, 0, side * 8])
        a2.cube([ax - 0.6, ay + 8.8, az - 0.6], [1.2, 8.5, 1.2], GOLD_RIDGED)
        a2.cube([ax - 0.45, ay + 11.0, az - 0.45], [0.9, 4.6, 0.9], GOLD, pivot=[ax, ay + 11.0, az],
                rotation=[48, 0, side * 30])
        a2.cube([ax - 0.4, ay + 13.6, az - 0.4], [0.8, 4.2, 0.8], GOLD, pivot=[ax, ay + 13.6, az],
                rotation=[-32, 0, -side * 26])
        a2.cube([ax - 0.4, ay + 16.4, az - 0.4], [0.8, 3.6, 0.8], GOLD, pivot=[ax, ay + 16.4, az],
                rotation=[24, 0, side * 24])
        a2.locators[f"antler_tip_{nm}"] = (ax, ay + 17.3, az)


# ---------------------------------------------------------------- legs

def _foot(ft, fx, fy, fz, side, s):
    toe = P.dragon_scales(axis=(fx, fz), along="y", row=0.8, col=0.8, nominal_r=1.0, seed=29)
    ft.cube([fx - 1.9 * s, fy - 0.2, fz - 2.0 * s], [3.8 * s, 1.9 * s, 4.2 * s],
            P.dragon_scales(axis=(fx, fz), along="y", row=1.0, col=1.0, nominal_r=2.0, seed=28))
    yaws = (-44, -16, 12, 40)
    for yv in yaws:
        yv = yv * -side                       # mirror the asymmetric spread per side
        rot = [0, yv, 0]
        base = np.array([fx, fy, fz - 1.8 * s])
        tl = 2.8 * s
        ft.cube([fx - 0.55 * s, fy - 0.1, fz - 1.8 * s - tl], [1.1 * s, 1.1 * s, tl], toe,
                pivot=list(base), rotation=rot)
        tip = base + along(rot, [0, 0, -tl])
        c1 = 1.7 * s
        ft.cube([tip[0] - 0.45 * s, tip[1] - 0.1, tip[2] - c1], [0.9 * s, 0.9 * s, c1], P.ivory_claw(base="fff1c8"),
                pivot=list(tip), rotation=[-22, yv, 0])
        tip2 = tip + along([-22, yv, 0], [0, 0, -c1])
        c2 = 1.5 * s
        ft.cube([tip2[0] - 0.3 * s, tip2[1] - 0.1, tip2[2] - c2], [0.6 * s, 0.6 * s, c2], P.ivory_claw(),
                pivot=list(tip2), rotation=[-62, yv, 0])
    # dew-claw thumb pointing back and inward
    tb = np.array([fx - side * 1.0 * s, fy + 0.2, fz + 1.6 * s])
    trot = [0, side * 30, 0]
    ft.cube([tb[0] - 0.5 * s, tb[1], tb[2]], [1.0 * s, 1.0 * s, 2.0 * s], toe, pivot=list(tb), rotation=trot)
    tt = tb + along(trot, [0, 0, 2.0 * s])
    ft.cube([tt[0] - 0.4 * s, tt[1] - 0.1, tt[2]], [0.8 * s, 0.8 * s, 1.8 * s], P.ivory_claw(base="fff1c8"),
            pivot=list(tt), rotation=[40, side * 30, 0])


def _legs(rig: Rig):
    for key in LEGS:
        front = key[0] == "f"
        side = -1 if key[1] == "r" else 1
        seg = LEG_SEG[key[0]]
        r = radius(seg + 0.5)
        s = 1.0 if front else 1.12
        px, py, pz = side * (r - 1.2), AXIS_Y - r * 0.35, seg * SEG + SEG * 0.5
        sc_u = P.dragon_scales(axis=(px, pz), along="y", row=1.3, col=1.3, nominal_r=2.0, seed=27)
        up = rig.bone(f"leg_{key}_u", [px, py, pz], f"b{seg}")
        ul = 7.2 * s
        up.cube([px - 1.9 * s, py - ul, pz - 1.9 * s], [3.8 * s, ul + 1.6, 3.8 * s], sc_u)
        up.cube([px - 1.5 * s, py - ul + 1.0, pz - 2.3 * s], [3.0 * s, ul - 2.0, 0.8], CREAM, faces=("north",))
        up.cube([px + side * 0.6 - 0.3, py - 4.2, pz - 3.4], [0.6, 6.0, 7.6],
                P.scale_plate(n=2, lateral="y", seed=300 + seg + side, depth=0.5), pivot=[px + side * 0.6, py, pz - 3.4],
                rotation=[0, side * 10, -side * 10], faces=("east", "west"))
        lo = rig.bone(f"leg_{key}_l", [px, py - ul + 0.8, pz], up.name)
        ly0 = py - ul + 0.8
        ll = 6.6 * s
        sc_l = P.dragon_scales(axis=(px, pz), along="y", row=1.1, col=1.1, nominal_r=1.6, seed=26)
        lo.cube([px - 1.45 * s, ly0 - ll, pz - 1.45 * s], [2.9 * s, ll + 1.0, 2.9 * s], sc_l)
        lo.cube([px - 1.1 * s, ly0 - ll + 0.5, pz - 1.75 * s], [2.2 * s, ll - 0.8, 0.7], CREAM, faces=("north",))
        for k, yaw in enumerate((-14, 14, 0)):
            lo.cube([px, ly0 - 5.2, pz + 0.8], [0, 6.0 - k, 9.0 - k * 1.5],
                    hair(320 + k + seg + (side > 0) * 7, taper=0.6, ragged=0.35, tip_mix=0.6),
                    pivot=[px, ly0, pz + 0.8], rotation=[-28 + k * 10, yaw * -side, 0], faces=("east",))
        ft = rig.bone(f"leg_{key}_f", [px, ly0 - ll + 0.6, pz], lo.name)
        fy = ly0 - ll + 0.6
        _foot(ft, px, fy - 1.9, pz, side, s)
        ft.locators[f"foot_{key}"] = (px, fy - 2.0, pz)


# ---------------------------------------------------------------- pearl

PEARL_C = (0.0, AXIS_Y + 6.0, -50.0)


def _pearl(rig: Rig):
    cx, cy, cz = PEARL_C
    pb = rig.bone("pearl", [cx, cy, cz], "root")
    core = P.pearl()
    R = 2.8
    pb.cube([cx - R, cy - R * 0.72, cz - R * 0.72], [2 * R, 1.44 * R, 1.44 * R], core, layer="glow", ppu=6)
    pb.cube([cx - R * 0.72, cy - R, cz - R * 0.72], [1.44 * R, 2 * R, 1.44 * R], core, layer="glow", ppu=6)
    pb.cube([cx - R * 0.72, cy - R * 0.72, cz - R], [1.44 * R, 1.44 * R, 2 * R], core, layer="glow", ppu=6)
    fl = rig.bone("pearl_flames", [cx, cy, cz], "pearl")
    for k in range(8):
        ang = k * 45
        tilt = 20 if k % 2 else -15
        fl.cube([cx, cy - 1.2, cz - 1.4], [0, 7.5 - (k % 2) * 2, 2.8], P.flame(seed=k), pivot=[cx, cy, cz],
                rotation=[tilt, ang, 35 + (k % 3) * 25], layer="glow", faces=("east",), ppu=5)
    halo = rig.bone("pearl_halo", [cx, cy, cz], "pearl")
    H = 7.0
    halo.cube([cx - H, cy - H, cz], [2 * H, 2 * H, 0], P.glow_halo(), layer="aura", faces=("north", "south"), ppu=2)
    halo.cube([cx, cy - H, cz - H], [0, 2 * H, 2 * H], P.glow_halo(), layer="aura", faces=("east", "west"), ppu=2)
    halo.cube([cx - H, cy, cz - H], [2 * H, 0, 2 * H], P.glow_halo(alpha=0.7), layer="aura", faces=("up", "down"),
              ppu=2)
    pb.locators["pearl"] = (cx, cy, cz)


# ---------------------------------------------------------------- mane

def _mane(rig: Rig):
    Y = AXIS_Y
    specs = [
        # bone, parent, pivot, cards [(x, pitch, yaw, roll, len, height)]
        ("mane_crown", "head", (0, 17.4, -19.5), [(0, -14, 0, 0, 17, 9), (-2.0, -12, -9, -30, 15, 8),
                                                  (2.0, -12, 9, 30, 15, 8), (0, -30, 0, 0, 13, 7)]),
        ("mane_cheek_r", "head", (-4.9, 9.0, -20.0), [(-4.9, -6, -24, -58, 12, 6), (-4.9, 6, -18, -84, 10, 5),
                                                      (-4.9, -18, -30, -34, 9, 4.5)]),
        ("mane_cheek_l", "head", (4.9, 9.0, -20.0), [(4.9, -6, 24, 58, 12, 6), (4.9, 6, 18, 84, 10, 5),
                                                     (4.9, -18, 30, 34, 9, 4.5)]),
        ("mane_brow_r", "head", (-3.6, 16.6, -26.0), [(-3.6, -45, -16, -20, 7, 3.5), (-4.6, -30, -26, -40, 6, 3)]),
        ("mane_brow_l", "head", (3.6, 16.6, -26.0), [(3.6, -45, 16, 20, 7, 3.5), (4.6, -30, 26, 40, 6, 3)]),
        ("mane_n2", "n2", (0, Y + 3.5, -14.5), [(0, -12, 0, 0, 13, 8), (-1.8, -10, -7, -34, 12, 7),
                                                (1.8, -10, 7, 34, 12, 7)]),
        ("mane_n1", "n1", (0, Y + 3.6, -9.5), [(0, -12, 0, 0, 12, 7.5), (-1.8, -10, -7, -36, 11, 6.5),
                                               (1.8, -10, 7, 36, 11, 6.5)]),
        ("mane_n0", "n0", (0, Y + 3.7, -4.5), [(0, -12, 0, 0, 12, 7), (-1.8, -10, -7, -38, 10, 6),
                                               (1.8, -10, 7, 38, 10, 6)]),
        ("mane_b0", "b0", (0, Y + 4.2, 1.0), [(0, -12, 0, 0, 11, 6), (-1.6, -10, -7, -40, 9, 5),
                                              (1.6, -10, 7, 40, 9, 5)]),
    ]
    for k, (name, parent, piv, cards) in enumerate(specs):
        mb = rig.bone(name, piv, parent)
        for j, (x, pitch, yaw, roll, ln, hg) in enumerate(cards):
            mb.cube([x, piv[1] - 1.0, piv[2] - 1.0], [0, hg, ln],
                    hair(400 + k * 7 + j, taper=0.5, ragged=0.3, tip_mix=0.45),
                    pivot=[x, piv[1], piv[2]], rotation=[pitch, yaw, roll], faces=("east",), ppu=4)


# ---------------------------------------------------------------- aura clouds

def _aura(rig: Rig):
    """Soft auspicious clouds that cling to the feet and belly (animated by their bones)."""
    places = [("cloud_fr", "leg_fr_f"), ("cloud_fl", "leg_fl_f"), ("cloud_hr", "leg_hr_f"), ("cloud_hl", "leg_hl_f"),
              ("cloud_b6", "b6"), ("cloud_b15", "b15")]
    for k, (name, parent) in enumerate(places):
        pb = rig[parent]
        if parent.startswith("leg"):
            px, py, pz = pb.pivot[0], pb.pivot[1] - 2.5, pb.pivot[2]
            sz = 7.0
        else:
            px, py, pz = 0.0, AXIS_Y - 6.5, pb.pivot[2] + SEG / 2
            sz = 9.0
        cb = rig.bone(name, [px, py, pz], parent)
        rng = np.random.default_rng(500 + k)
        for j in range(3):
            s = sz * (1.0 - 0.2 * j)
            ox, oy, oz = rng.uniform(-2.2, 2.2), rng.uniform(-1.0, 1.0), rng.uniform(-2.5, 2.5)
            cb.cube([px + ox - s / 2, py + oy - s * 0.3, pz + oz - s / 2], [s, s * 0.6, s],
                    P.cloud(density=0.6, soft=0.45, seed=600 + k * 5 + j), layer="aura",
                    pivot=[px, py, pz], rotation=[0, rng.uniform(0, 90), 0], ppu=2)


if __name__ == "__main__":
    rig = build()
    for layer in rig.layers():
        rig.build_layer(layer)
    print(rig.stats())
