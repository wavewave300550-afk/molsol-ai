"""
Animated 3D scenery entities used by The Long's summoning and abilities.

Every effect is a real entity with its own geometry, textures and Molang
animation: golden trigram sigils, karst mountain pillars with pines and glowing
gold veins, erupting spires, floating rocks, ancient coins, gold ingots, imperial
treasures, cloud banks, a storm vortex, lightning bolts, the giant Dragon Pearl,
energy beams and shockwave rings. None of them touch the world's blocks.

Shared client properties (set by the scripts):
  mythos:variant  int    which shape variant to show
  mythos:stage    int    0 emerge/idle, 2 retreat, 3 charge (drawn into the Pearl / pearl charge-up)
  mythos:scale    float  overall scale
  mythos:radius   float  client-side orbit radius about the spawn point (blocks)
  mythos:phase    float  orbit start angle (degrees)
  mythos:spin     float  orbit angular speed (degrees per second)
  mythos:lift     float  height gained while being drawn in during the charge stage (blocks)
Orbiting is animated on the client so it stays smooth at any frame rate.
"""
from __future__ import annotations

import math
import sys
from dataclasses import dataclass, field
from pathlib import Path
from typing import Dict, List, Optional

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))

from mythkit.geo import Rig                                                  # noqa: E402
from mythkit import paint as P                                               # noqa: E402
from mythkit.anim import Anim, KF                                            # noqa: E402
from mythkit.molang import Q, V, P as PR, sin, cos, clamp, mmin, mmax, cond, ease_out, ease_in, ease_io, \
    ease_out_back, Const                                                     # noqa: E402

STAGE = PR("mythos:stage")
SCALE = PR("mythos:scale")
VARIANT = PR("mythos:variant")
RADIUS = PR("mythos:radius")
PHASE = PR("mythos:phase")
SPIN = PR("mythos:spin")
LIFT = PR("mythos:lift")
LT = Q("life_time")
PROPS = ("variant", "stage", "scale", "radius", "phase", "spin", "lift")
ORBIT_BOUNDS = (18, 12, (0, 2, 0))

PRE = [
    ("v.dt", clamp(Q("delta_time"), 0, 0.1)),
    ("v.rt", cond(STAGE.eq(2), V("rt") + V("dt"), 0)),
    # the charge clock freezes (rather than resets) once a charged entity retreats, so absorbed pieces stay absorbed
    ("v.ct", cond(STAGE.eq(3), V("ct") + V("dt"), cond(STAGE.eq(2), V("ct"), 0))),
    ("v.sc", SCALE),
]


@dataclass
class Layer:
    material: str = "entity_alphatest"
    ignore_lighting: bool = False
    uv_anim: Optional[list] = None
    light_mult: Optional[float] = None


@dataclass
class VfxSpec:
    key: str
    name: str
    variants: List[Rig]
    layers: Dict[str, Layer]
    anims: List[Anim]
    life: float = 30.0
    pre: list = field(default_factory=lambda: list(PRE))
    custom_geo: Optional[dict] = None     # layer -> (geometry json, texture image) for hand-built UV layouts

    @property
    def ident(self):
        return f"mythos:vfx_{self.key}"


def _emerge(t_in=0.8, t_out=0.8, back=True):
    """0 -> 1 on spawn (ease-out-back), 1 -> 0 while retreating."""
    grow = ease_out_back(0, 1, LT / t_in) if back else ease_out(0, 1, LT / t_in)
    return grow * (1 - ease_in(0, 1, V("rt") / t_out))


def _rng(seed):
    return np.random.default_rng(seed)


def _orbit(bob_y=0):
    """Root offset orbiting the spawn point; during the charge stage it spirals inward and rises by `lift`."""
    k = ease_in(0, 1, V("ct") / 0.7)
    ang = LT * SPIN + PHASE
    r = RADIUS * 16 * (1 - k)
    return [sin(ang) * r, bob_y + LIFT * 16 * k, cos(ang) * r]


def _absorb():
    """1 -> 0 at the end of the charge stage (swallowed by the Pearl)."""
    return 1 - clamp((V("ct") - 0.45) / 0.3, 0, 1)


# ====================================================================== sigil

def sigil_spec():
    rig = Rig("mythos.vfx_sigil", seed=3)
    rig.layer_ppu = {"add": 1.6}
    rig.bounds = (12, 4, (0, 0.5, 0))
    rig.bone("root", [0, 0, 0])
    a = rig.bone("disc_a", [0, 0, 0], "root")
    a.cube([-72, 0.3, -72], [144, 0, 144], P.sigil(), layer="add", faces=("up",))
    b = rig.bone("disc_b", [0, 0, 0], "root")
    b.cube([-46, 0.5, -46], [92, 0, 92], P.ring_band(inner=0.86, soft=0.02), layer="add", faces=("up",))
    c = rig.bone("disc_c", [0, 0, 0], "root")
    c.cube([-30, 0.7, -30], [60, 0, 60], P.sigil(gold="ffe27a", seed=2), layer="add", faces=("up",))
    an = Anim("animation.mythos.vfx_sigil.main", loop=True)
    s = _emerge(1.0, 0.9) * V("sc")
    an.scl("root", [s, 1, s])
    an.rot("disc_a", [0, LT * 22, 0])
    an.rot("disc_b", [0, LT * -48, 0])
    pul = 1 + sin(LT * 240) * 0.05
    an.scl("disc_b", [pul, 1, pul])
    an.rot("disc_c", [0, LT * -35, 0])
    return VfxSpec("sigil", "Celestial Sigil", [rig], {"add": Layer("entity_beam_additive", True)}, [an], life=40)


# ====================================================================== clouds

def _cloud_rig(name, puffs, seed, ppu=1.5):
    rig = Rig(name, seed=seed)
    rig.layer_ppu = {"aura": ppu}
    rig.bounds = (16, 8, (0, 1, 0))
    rig.bone("root", [0, 0, 0])
    rng = _rng(seed)
    for k, (x, y, z, s) in enumerate(puffs):
        b = rig.bone(f"puff{k}", [x, y, z], "root")
        b.cube([x - s / 2, y - s * 0.32, z - s / 2], [s, s * 0.64, s],
               P.cloud(density=0.6, soft=0.45, seed=seed * 7 + k), layer="aura", pivot=[x, y, z],
               rotation=[0, float(rng.uniform(0, 90)), 0])
    return rig


def cloud_spec():
    bank = []
    rng = _rng(11)
    for k in range(9):
        ang = k / 9 * 2 * math.pi + rng.uniform(-0.3, 0.3)
        rad = rng.uniform(10, 40) if k else 0
        bank.append((math.cos(ang) * rad, rng.uniform(4, 14), math.sin(ang) * rad, rng.uniform(26, 44)))
    puff = [(0, 10, 0, 34), (12, 8, 6, 24), (-10, 12, -6, 26), (4, 16, -10, 20)]
    rigs = [_cloud_rig("mythos.vfx_cloud_0", bank, 5), _cloud_rig("mythos.vfx_cloud_1", puff, 6)]
    rigs[1].bounds = ORBIT_BOUNDS
    an = Anim("animation.mythos.vfx_cloud.main", loop=True)
    s = _emerge(1.4, 1.6, back=False) * V("sc")
    an.scl("root", [s, s, s])
    an.pos("root", _orbit(sin(LT * 40) * 2 - ease_in(0, 1, V("rt") / 1.6) * 10))
    an.rot("root", [0, LT * 6, 0])
    for k in range(9):
        an.rot(f"puff{k}", [0, LT * (8 + k * 3) + k * 40, 0])
        sc = 1 + sin(LT * (30 + k * 7) + k * 60) * 0.08
        an.scl(f"puff{k}", [sc, sc, sc])
    return VfxSpec("cloud", "Auspicious Cloud", rigs, {"aura": Layer("entity_alphablend", False)}, [an], life=40)


def xiangyun_spec():
    """Stylised auspicious cloud: white billows with golden outlines and spiral scroll ends."""
    rig = Rig("mythos.vfx_xiangyun", seed=9)
    rig.layer_ppu = {"body": 1.2, "add": 1.2}
    rig.bounds = ORBIT_BOUNDS
    rig.bone("root", [0, 0, 0])
    body = rig.bone("billow", [0, 16, 0], "root")
    for k, (x, y, s) in enumerate([(0, 18, 24), (-17, 15, 19), (17, 15, 19), (-31, 11, 13), (31, 11, 13),
                                   (-8, 26, 14), (9, 25, 12)]):
        body.cube([x - s / 2, y - s * 0.35, -s * 0.35], [s, s * 0.7, s * 0.7], P.toon_cloud(seed=k),
                  pivot=[x, y, 0], rotation=[0, 0, (k % 3 - 1) * 8])
    for side in (-1, 1):
        sc = rig.bone(f"scroll_{'r' if side < 0 else 'l'}", [side * 40, 12, 0], "root")
        sc.cube([side * 40, 4, -11], [0, 20, 22], P.xiangyun(color="ffd86b"), faces=("east",))
        sc.cube([side * 40 - 9, 4, 0], [18, 20, 0], P.xiangyun(color="ffd86b", seed=2), faces=("north",))
    ring = rig.bone("halo", [0, 16, 0], "root")
    ring.cube([-44, 16, -44], [88, 0, 88], P.ring_band(inner=0.8, soft=0.05), layer="add", faces=("up", "down"))
    an = Anim("animation.mythos.vfx_xiangyun.main", loop=True)
    s = _emerge(0.9, 0.9) * V("sc")
    an.scl("root", [s, s, s])
    an.pos("root", _orbit(sin(LT * 60) * 3))
    an.rot("root", [0, LT * 30, 0])
    an.rot("scroll_r", [0, 0, sin(LT * 90) * 6])
    an.rot("scroll_l", [0, 0, -sin(LT * 90) * 6])
    return VfxSpec("xiangyun", "Xiangyun Cloud", [rig],
                   {"body": Layer("entity_alphatest", False), "add": Layer("entity_beam_additive", True)}, [an], life=40)


# ====================================================================== karst pillars and spires

def _pillar_rig(name, seed, height, base, spiky=False, pines=True):
    rig = Rig(name, seed=seed)
    rig.layer_ppu = {"body": 1.4, "glow": 1.4, "aura": 0.8}
    rig.bounds = (base / 16 * 3 + 4, height / 16 + 4, (0, height / 32, 0))
    rig.bone("root", [0, 0, 0])
    rig.bone("shake", [0, 0, 0], "root")
    rng = _rng(seed)
    stone = P.karst_stone(seed=seed)
    veins = P.gold_veins(seed=seed, thickness=0.012)
    y = -8.0
    w = base
    x = z = 0.0
    k = 0
    tiers = []
    while y < height:
        th = rng.uniform(0.14, 0.24) * height
        ww = w * rng.uniform(0.9, 1.05)
        dd = w * rng.uniform(0.85, 1.1)
        rot = float(rng.uniform(-12, 12))
        tiers.append((x, y, z, ww, th, dd, rot))
        y += th * rng.uniform(0.7, 0.85)
        w *= rng.uniform(0.86, 0.95) if not spiky else rng.uniform(0.66, 0.8)
        x += rng.uniform(-0.14, 0.14) * w
        z += rng.uniform(-0.14, 0.14) * w
        k += 1
    b = rig["shake"]
    for (tx, ty, tz, ww, th, dd, rot) in tiers:
        b.cube([tx - ww / 2, ty, tz - dd / 2], [ww, th, dd], stone, pivot=[tx, ty, tz], rotation=[0, rot, 0])
        b.cube([tx - ww / 2, ty, tz - dd / 2], [ww, th, dd], veins, layer="glow", inflate=0.12,
               pivot=[tx, ty, tz], rotation=[0, rot, 0])
        # side buttresses break the silhouette
        for j in range(2):
            ang = rng.uniform(0, 2 * math.pi)
            bw = ww * rng.uniform(0.3, 0.45)
            bh = th * rng.uniform(0.5, 0.9)
            bx, bz = tx + math.cos(ang) * ww * 0.45, tz + math.sin(ang) * dd * 0.45
            b.cube([bx - bw / 2, ty + rng.uniform(0, th * 0.3), bz - bw / 2], [bw, bh, bw], stone,
                   pivot=[bx, ty, bz], rotation=[0, float(rng.uniform(0, 90)), 0])
    top = tiers[-1]
    tx, ty, tz, ww, th, dd, rot = top
    if spiky:
        # crystalline gold-veined tip
        b.cube([tx - ww * 0.25, ty + th, tz - ww * 0.25], [ww * 0.5, th * 0.9, ww * 0.5], stone,
               pivot=[tx, ty + th, tz], rotation=[0, 45, 0])
        b.cube([tx - ww * 0.25, ty + th, tz - ww * 0.25], [ww * 0.5, th * 0.9, ww * 0.5], veins, layer="glow",
               inflate=0.12, pivot=[tx, ty + th, tz], rotation=[0, 45, 0])
    elif pines:
        pt = rig.bone("pines", [tx, ty + th, tz], "shake")
        for j in range(3):
            px, pz = tx + rng.uniform(-0.3, 0.3) * ww, tz + rng.uniform(-0.3, 0.3) * dd
            ph = rng.uniform(16, 28)
            for ang in (0, 90):
                pt.cube([px - ph * 0.35, ty + th - 1, pz], [ph * 0.7, ph, 0], P.pine(seed=j), pivot=[px, ty + th, pz],
                        rotation=[0, ang + float(rng.uniform(-20, 20)), 0], faces=("north",), ppu=2)
    if not spiky:
        mist = rig.bone("mist", [0, height * 0.35, 0], "root")
        for j in range(3):
            s = base * rng.uniform(1.4, 1.9)
            my = height * rng.uniform(0.2, 0.55)
            mist.cube([-s / 2, my - s * 0.15, -s / 2], [s, s * 0.3, s], P.cloud(density=0.55, soft=0.5, seed=seed + j),
                      layer="aura", pivot=[0, my, 0], rotation=[0, float(rng.uniform(0, 90)), 0])
    return rig


def pillar_spec():
    rigs = [_pillar_rig(f"mythos.vfx_pillar_{k}", 30 + k, h, b) for k, (h, b) in enumerate(((140, 60), (170, 56),
                                                                                              (196, 66)))]
    an = Anim("animation.mythos.vfx_pillar.main", loop=True)
    rise = ease_out(0, 1, LT / 1.4)
    sink = ease_in(0, 1, V("rt") / 1.6)
    H = 240 * V("sc")     # deeper than the tallest variant's peak (235 px) at any scale
    an.pos("root", [0, -H * (1 - rise) - H * sink, 0])
    sh = (1 - rise) * 1.2 + sink * 1.2
    an.pos("shake", [sin(LT * 2400) * sh, 0, cos(LT * 2100) * sh])
    an.scl("root", [V("sc"), V("sc"), V("sc")])
    an.rot("mist", [0, LT * 12, 0])
    m = 1 + sin(LT * 45) * 0.06
    an.scl("mist", [m, 1, m])
    return VfxSpec("pillar", "Celestial Peak", rigs, {"body": Layer(), "glow": Layer(ignore_lighting=True),
                                                      "aura": Layer("entity_alphablend")}, [an], life=60)


def spire_spec():
    rigs = [_pillar_rig(f"mythos.vfx_spire_{k}", 50 + k, h, b, spiky=True, pines=False)
            for k, (h, b) in enumerate(((80, 26), (100, 30), (120, 34)))]
    an = Anim("animation.mythos.vfx_spire.main", loop=True)
    rise = ease_out_back(0, 1, LT / 0.38)
    sink = ease_in(0, 1, V("rt") / 1.0)
    H = 152 * V("sc")     # deeper than the tallest spire's tip (148 px) at any scale
    an.pos("root", [0, -H * (1 - rise) - H * sink, 0])
    sh = clamp(1 - LT / 0.6, 0, 1) * 2.5
    an.pos("shake", [sin(LT * 3000) * sh, 0, cos(LT * 2700) * sh])
    an.scl("root", [V("sc"), V("sc"), V("sc")])
    return VfxSpec("spire", "Ascension Spire", rigs, {"body": Layer(), "glow": Layer(ignore_lighting=True)}, [an],
                   life=30)


# ====================================================================== floating rocks

def rock_spec():
    rigs = []
    for k in range(3):
        rig = Rig(f"mythos.vfx_rock_{k}", seed=70 + k)
        rig.layer_ppu = {"body": 2.0, "glow": 2.0}
        rig.bounds = ORBIT_BOUNDS
        rig.bone("root", [0, 0, 0])
        b = rig.bone("rock", [0, 8, 0], "root")
        rng = _rng(70 + k)
        stone = P.karst_stone(seed=70 + k, moss_top=True)
        veins = P.gold_veins(seed=70 + k, thickness=0.022)
        for j in range(3 + k):
            s = rng.uniform(6, 13)
            o = rng.uniform(-4, 4, 3)
            rot = [float(v) for v in rng.uniform(-30, 30, 3)]
            b.cube([o[0] - s / 2, 8 + o[1] - s / 2, o[2] - s / 2], [s, s * rng.uniform(0.6, 1), s], stone,
                   pivot=[0, 8, 0], rotation=rot)
            b.cube([o[0] - s / 2, 8 + o[1] - s / 2, o[2] - s / 2], [s, s * rng.uniform(0.6, 1), s], veins,
                   layer="glow", inflate=0.1, pivot=[0, 8, 0], rotation=rot)
        rigs.append(rig)
    an = Anim("animation.mythos.vfx_rock.main", loop=True)
    s = _emerge(0.7, 0.7) * V("sc") * _absorb()
    an.scl("root", [s, s, s])
    an.pos("root", _orbit(sin(LT * 70 + PHASE) * 3 + ease_in(0, 1, V("rt") / 0.7) * 20))
    an.rot("rock", [LT * 14 + VARIANT * 30, LT * 23, LT * 9])
    return VfxSpec("rock", "Floating Rock", rigs, {"body": Layer(), "glow": Layer(ignore_lighting=True)}, [an], life=40)


# ====================================================================== wealth

def coin_spec():
    rig = Rig("mythos.vfx_coin", seed=80)
    rig.layer_ppu = {"body": 4.0}
    rig.bounds = ORBIT_BOUNDS
    rig.bone("root", [0, 0, 0])
    b = rig.bone("coin", [0, 8, 0], "root")
    coin = P.bronze_coin(text_seed=3)
    b.cube([-5, 3, 0], [10, 10, 0], coin, faces=("north",))
    b.cube([-5, 3, 0.6], [10, 10, 0], coin, faces=("south",))
    b.cube([-4.2, 3.8, 0.05], [8.4, 8.4, 0.5], P.gold(base="d99a2b"), faces=("east", "west", "up", "down"))
    an = Anim("animation.mythos.vfx_coin.main", loop=True)
    s = _emerge(0.5, 0.5) * V("sc") * _absorb()
    an.scl("root", [s, s, s])
    an.rot("coin", [sin(LT * 80 + PHASE) * 15, LT * 260 + PHASE * 3, 0])
    an.pos("root", _orbit(sin(LT * 120 + PHASE * 2) * 2))
    return VfxSpec("coin", "Ancient Coin", [rig], {"body": Layer(light_mult=1.3)}, [an], life=30)


def ingot_spec():
    rig = Rig("mythos.vfx_ingot", seed=81)
    rig.layer_ppu = {"body": 4.0}
    rig.bounds = ORBIT_BOUNDS
    rig.bone("root", [0, 0, 0])
    b = rig.bone("ingot", [0, 6, 0], "root")
    g = P.gold(base="f0b93a", light="fff6cf")
    b.cube([-5, 2, -3], [10, 3, 6], g)                                        # boat body
    b.cube([-4, 1, -2.4], [8, 1.2, 4.8], g)                                   # keel
    for side in (-1, 1):
        b.cube([side * 4.5 - 1.6, 4, -2.6], [3.2, 3.2, 5.2], g, pivot=[side * 4.5, 4, 0], rotation=[0, 0, side * -25])
    b.cube([-2.4, 4.4, -2.0], [4.8, 3.0, 4.0], P.gold(base="ffd45c", light="ffffff"))          # dome
    an = Anim("animation.mythos.vfx_ingot.main", loop=True)
    s = _emerge(0.5, 0.5) * V("sc") * _absorb()
    an.scl("root", [s, s, s])
    an.rot("ingot", [0, LT * 120 + PHASE * 2, sin(LT * 90) * 10])
    an.pos("root", _orbit(sin(LT * 100 + PHASE * 2) * 2))
    return VfxSpec("ingot", "Gold Ingot", [rig], {"body": Layer(light_mult=1.3)}, [an], life=30)


def treasure_spec():
    rigs = []
    # 0: jade bi disc
    r0 = Rig("mythos.vfx_treasure_0", seed=90)
    r0.layer_ppu = {"body": 3.0}
    r0.bounds = ORBIT_BOUNDS
    r0.bone("root", [0, 0, 0])
    b = r0.bone("item", [0, 10, 0], "root")
    jd = P.jade_disc()
    b.cube([-8, 2, -0.6], [16, 16, 0], jd, faces=("north",))
    b.cube([-8, 2, 0.6], [16, 16, 0], jd, faces=("south",))
    b.cube([-1.5, 17, -0.5], [3, 4, 1], P.flat("c8102e"))                   # red silk tassel knot
    b.cube([-0.4, 20, -0.4], [0.8, 6, 0.8], P.flat("e23b3b"))
    rigs.append(r0)
    # 1: ruyi sceptre
    r1 = Rig("mythos.vfx_treasure_1", seed=91)
    r1.layer_ppu = {"body": 3.0}
    r1.bounds = ORBIT_BOUNDS
    r1.bone("root", [0, 0, 0])
    b = r1.bone("item", [0, 10, 0], "root")
    g = P.gold(base="e9b84a", ridges=1.4)
    b.cube([-0.8, 2, -0.8], [1.6, 16, 1.6], g, pivot=[0, 10, 0], rotation=[0, 0, 12])
    b.cube([-4, 16, -1.2], [8, 5, 2.4], P.jade_disc(), pivot=[0, 18, 0], rotation=[0, 0, 12])
    b.cube([-2, 0, -1], [4, 3, 2], P.jade_disc(), pivot=[0, 2, 0], rotation=[0, 0, 12])
    rigs.append(r1)
    # 2: blue-and-white porcelain vase
    r2 = Rig("mythos.vfx_treasure_2", seed=92)
    r2.layer_ppu = {"body": 3.0}
    r2.bounds = ORBIT_BOUNDS
    r2.bone("root", [0, 0, 0])
    b = r2.bone("item", [0, 10, 0], "root")
    por = P.porcelain()
    b.cube([-4, 2, -4], [8, 3, 8], por)
    b.cube([-5, 5, -5], [10, 7, 10], por)
    b.cube([-3.5, 12, -3.5], [7, 2, 7], por)
    b.cube([-2, 14, -2], [4, 4, 4], por)
    b.cube([-3, 18, -3], [6, 1.2, 6], por)
    rigs.append(r2)
    an = Anim("animation.mythos.vfx_treasure.main", loop=True)
    s = _emerge(0.6, 0.6) * V("sc") * _absorb()
    an.scl("root", [s, s, s])
    an.rot("item", [0, LT * 90 + PHASE, sin(LT * 70) * 8])
    an.pos("root", _orbit(sin(LT * 80 + PHASE * 2) * 3))
    return VfxSpec("treasure", "Imperial Treasure", rigs, {"body": Layer(light_mult=1.25)}, [an], life=30)


# ====================================================================== storm, lightning

def storm_spec():
    rig = Rig("mythos.vfx_storm", seed=100)
    rig.layer_ppu = {"aura": 0.22, "add": 0.25}
    rig.bounds = (48, 16, (0, 0, 0))
    rig.bone("root", [0, 0, 0])
    for k, (r, y, sp) in enumerate(((300, 0, 1), (230, -14, -1), (160, -26, 1), (110, 10, -1))):
        b = rig.bone(f"layer{k}", [0, y, 0], "root")
        b.cube([-r, y, -r], [2 * r, 0, 2 * r], P.storm_cloud(seed=100 + k, density=0.72 - k * 0.04), layer="aura",
               faces=("up", "down"))
    eye = rig.bone("eye", [0, -20, 0], "root")
    eye.cube([-90, -20, -90], [180, 0, 180], P.ring_band(color="ffe28a", inner=0.55, soft=0.25), layer="add",
             faces=("down", "up"))
    an = Anim("animation.mythos.vfx_storm.main", loop=True)
    s = _emerge(2.5, 2.0, back=False) * V("sc")
    an.scl("root", [s, s * 0.8 + 0.2, s])
    for k, spd in enumerate((14, -22, 34, -48)):
        an.rot(f"layer{k}", [0, LT * spd, 0])
    flick = cond(sin(LT * 1700).gt(0.82), 1, 0.35)
    an.scl("eye", [flick, 1, flick])
    an.rot("eye", [0, LT * 60, 0])
    return VfxSpec("storm", "Heavenly Storm", [rig], {"aura": Layer("entity_alphablend"),
                                                       "add": Layer("entity_beam_additive", True)}, [an], life=40)


def _bolt_rig(name, seed):
    rig = Rig(name, seed=seed)
    rig.layer_ppu = {"glow": 1.0, "add": 0.6}
    rig.bounds = (16, 34, (0, 13, 0))
    rig.bone("root", [0, 0, 0])
    b = rig.bone("bolt", [0, 0, 0], "root")
    rng = _rng(seed)
    core = P.lightning_core()
    halo = P.flat("ffe9a0", 0.02)

    def branch(p0, n, step, spread, width, depth):
        p = np.array(p0, dtype=float)
        for i in range(n):
            q = p + np.array([rng.uniform(-spread, spread), -step * rng.uniform(0.7, 1.2), rng.uniform(-spread, spread)])
            d = q - p
            ln = float(np.linalg.norm(d))
            # rotation that maps +Y onto d (geometry space): yaw about Y, then pitch
            yaw = math.degrees(math.atan2(d[0], d[2]))
            pitch = math.degrees(math.acos(max(-1, min(1, -d[1] / ln))))
            mid = p
            rot = [-(180 - pitch), yaw, 0]
            b.cube([mid[0] - width / 2, mid[1], mid[2] - width / 2], [width, ln, width], core, layer="glow",
                   pivot=list(mid), rotation=rot, ppu=1.0)
            b.cube([mid[0] - width * 1.6, mid[1], mid[2] - width * 1.6], [width * 3.2, ln, width * 3.2], halo,
                   layer="add", pivot=list(mid), rotation=rot, ppu=0.5)
            if depth < 1 and rng.random() < 0.28:
                branch(q, int(rng.integers(2, 5)), step * 0.6, spread * 1.3, width * 0.6, depth + 1)
            p = q

    branch([0, 420, 0], 13, 33, 14, 2.2, 0)
    return rig


def lightning_spec():
    rigs = [_bolt_rig(f"mythos.vfx_lightning_{k}", 120 + k) for k in range(4)]
    an = Anim("animation.mythos.vfx_lightning.main", loop=True)
    alive = cond(LT.lt(0.55), 1, 0)
    flick = cond(sin(LT * 2600).gt(-0.4), 1, 0.45)
    w = alive * flick * V("sc")
    an.scl("root", [w, cond(LT.lt(0.55), 1, 0) * V("sc"), w])
    return VfxSpec("lightning", "Heavenly Lightning", rigs, {"glow": Layer(ignore_lighting=True),
                                                              "add": Layer("entity_beam_additive", True)}, [an], life=4)


# ====================================================================== giant pearl, beam, ring

def pearl_spec():
    rig = Rig("mythos.vfx_pearl", seed=140)
    rig.layer_ppu = {"glow": 0.8, "add": 0.5}
    rig.bounds = (16, 16, (0, 3, 0))
    rig.bone("root", [0, 0, 0])
    c = rig.bone("core", [0, 48, 0], "root")
    R = 40
    core = P.pearl(seed=4)
    for (sx, sy, sz) in ((1, 0.72, 0.72), (0.72, 1, 0.72), (0.72, 0.72, 1)):
        c.cube([-R * sx, 48 - R * sy, -R * sz], [2 * R * sx, 2 * R * sy, 2 * R * sz], core, layer="glow")
    for rot in ([0, 45, 0], [45, 0, 0], [0, 0, 45], [45, 45, 0]):
        c.cube([-R * 0.8, 48 - R * 0.8, -R * 0.8], [1.6 * R, 1.6 * R, 1.6 * R], core, layer="glow",
               pivot=[0, 48, 0], rotation=rot)
    fl = rig.bone("flames", [0, 48, 0], "root")
    for k in range(10):
        fl.cube([0, 48 - 10, -16], [0, 110, 32], P.flame(seed=k), layer="glow", pivot=[0, 48, 0],
                rotation=[(k % 2) * 30 - 15, k * 36, 40 + (k % 3) * 20], faces=("east",), ppu=0.5)
    for k, (rx, rz) in enumerate(((70, 0), (0, 70))):
        rb = rig.bone(f"ring{k}", [0, 48, 0], "root", rotation=[rx, 0, rz])
        rb.cube([-72, 48, -72], [144, 0, 144], P.ring_band(inner=0.9, soft=0.03), layer="add", faces=("up", "down"))
    h = rig.bone("halo", [0, 48, 0], "root")
    H = 110
    h.cube([-H, 48 - H, 0], [2 * H, 2 * H, 0], P.glow_halo(), layer="add", faces=("north", "south"))
    h.cube([0, 48 - H, -H], [0, 2 * H, 2 * H], P.glow_halo(), layer="add", faces=("east", "west"))
    an = Anim("animation.mythos.vfx_pearl.main", loop=True)
    charge = clamp(V("ct") / 3.0, 0, 1)
    burst = ease_out(0, 1, V("rt") / 0.6)
    s = _emerge(1.6, 0.6, back=False) * V("sc") * (1 + charge * 0.25 + sin(LT * 400) * 0.03 * (1 + charge * 3)) \
        * (1 + burst * 0.8)
    alive = cond(V("rt").lt(0.6), 1, 0)
    an.scl("root", [s * alive, s * alive, s * alive])
    an.rot("core", [LT * 13, LT * 37, 0])
    an.rot("flames", [0, LT * (90 + charge * 400), 0])
    an.rot("ring0", [0, LT * (120 + charge * 500), 0])
    an.rot("ring1", [0, LT * -(150 + charge * 500), 0])
    hs = 1 + sin(LT * 260) * 0.1 + charge * 0.6
    an.scl("halo", [hs, hs, hs])
    return VfxSpec("pearl", "Radiant Dragon Pearl", [rig], {"glow": Layer(ignore_lighting=True),
                                                            "add": Layer("entity_beam_additive", True)}, [an], life=40)


def ring_spec():
    rigs = []
    for k, (col, hot) in enumerate((("ffd760", "fffbe8"), ("b59a6a", "efe0c0"))):
        rig = Rig(f"mythos.vfx_ring_{k}", seed=150 + k)
        rig.layer_ppu = {"add": 1.0}
        rig.bounds = (40, 4, (0, 0, 0))
        rig.bone("root", [0, 0, 0])
        b = rig.bone("ring", [0, 0, 0], "root")
        b.cube([-64, 0.5, -64], [128, 0, 128], P.ring_band(color=col, hot=hot, inner=0.78, soft=0.08), layer="add",
               faces=("up", "down"))
        rigs.append(rig)
    an = Anim("animation.mythos.vfx_ring.main", loop=True)
    g = ease_out(0.05, 1, LT / 0.9) * V("sc")
    alive = cond(LT.lt(0.95), 1, 0)
    an.scl("root", [g * alive, 1, g * alive])
    an.pos("root", [0, LT * 6, 0])
    return VfxSpec("ring", "Shockwave", rigs, {"add": Layer("entity_beam_additive", True)}, [an], life=4)


def beam_spec():
    """Golden column of light with a scrolling energy texture (hand-built UVs for seamless uv_anim)."""
    rig = Rig("mythos.vfx_beam", seed=160)
    rig.bounds = (8, 48, (0, 20, 0))
    rig.layer_ppu = {"add": 1.0}
    rig.bone("root", [0, 0, 0])
    rig.bone("inner", [0, 0, 0], "root")
    rig.bone("outer", [0, 0, 0], "root")
    # geometry with explicit periodic UVs: every side face shows one period (64 px) of a 32x128 tile
    def cube(origin, size):
        uv = {f: {"uv": [0, 0], "uv_size": [32, 64]} for f in ("north", "south", "east", "west")}
        return {"origin": origin, "size": size, "uv": uv}
    bones = [
        {"name": "root", "pivot": [0, 0, 0]},
        {"name": "inner", "parent": "root", "pivot": [0, 0, 0], "cubes": [cube([-10, 0, -10], [20, 640, 20])]},
        {"name": "outer", "parent": "root", "pivot": [0, 0, 0], "cubes": [cube([-22, 0, -22], [44, 640, 44])]},
    ]
    geo = {"format_version": "1.16.0", "minecraft:geometry": [{
        "description": {"identifier": "geometry.mythos.vfx_beam_add", "texture_width": 32, "texture_height": 128,
                        "visible_bounds_width": 8, "visible_bounds_height": 48, "visible_bounds_offset": [0, 20, 0]},
        "bones": bones}]}
    tile = _beam_tile()
    an = Anim("animation.mythos.vfx_beam.main", loop=True)
    s = _emerge(0.5, 0.5, back=False) * V("sc")
    an.scl("root", [s, 1, s])
    an.rot("inner", [0, LT * 90, 0])
    an.rot("outer", [0, LT * -60, 0])
    pul = 1 + sin(LT * 500) * 0.06
    an.scl("outer", [pul, 1, pul])
    spec = VfxSpec("beam", "Golden Beam", [rig], {"add": Layer("entity_beam_additive", True,
                                                               uv_anim=["0", "math.mod(q.life_time*1.2,0.5)"])},
                   [an], life=20)
    spec.custom_geo = {"add": (geo, tile)}
    return spec


def _beam_tile():
    from PIL import Image
    W, Hh = 32, 64
    n = P.periodic_noise(W, Hh, 2, 3, 7)
    x = np.linspace(-1, 1, W)[None, :]
    edge = np.clip(1 - np.abs(x) ** 2, 0, 1)
    y = np.arange(Hh)[:, None] / Hh
    bands = (np.sin((y * 2 * math.pi * 3) + n * 6) * 0.5 + 0.5) ** 3
    a = np.clip(edge * (0.35 + 0.65 * bands) * (0.6 + 0.4 * n), 0, 1)
    rgb = P.mix(P.C("ffcf4a"), P.C("fffbe8"), bands * edge)
    rgb[..., :3] *= a[..., None]
    rgb[..., 3] = a
    full = np.concatenate([rgb, rgb], axis=0)
    return Image.fromarray((np.clip(full, 0, 1) * 255 + 0.5).astype(np.uint8), "RGBA")


def all_specs() -> List[VfxSpec]:
    return [sigil_spec(), cloud_spec(), xiangyun_spec(), pillar_spec(), spire_spec(), rock_spec(), coin_spec(),
            ingot_spec(), treasure_spec(), storm_spec(), lightning_spec(), pearl_spec(), ring_spec(), beam_spec()]


if __name__ == "__main__":
    for sp in all_specs():
        for rig in sp.variants:
            for layer in rig.layers():
                if sp.custom_geo and layer in sp.custom_geo:
                    continue
                rig.build_layer(layer)
        print(sp.key, [r.stats() for r in sp.variants][:1])
