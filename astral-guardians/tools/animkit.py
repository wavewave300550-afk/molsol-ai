"""
animkit - a small authoring layer for Bedrock entity animations.

Animations are written in Python as eased keyframes (or Molang expressions with a
Python twin for previewing). They are baked to linear keyframes on the 20 Hz game
tick grid, simplified, and exported as Bedrock animation JSON. The same data can be
sampled into a pose for modelkit.render(), so every animation can be looked at
without the game.
"""
from __future__ import annotations

import math
from typing import Callable, Dict, List, Optional, Sequence, Tuple, Union

Vec3 = Tuple[float, float, float]
STEP = 0.05          # bake resolution (one game tick)


# --------------------------------------------------------------------------- easing

def _smooth(t):
    return t * t * (3 - 2 * t)


def _out_back(t, s=1.70158):
    t -= 1
    return t * t * ((s + 1) * t + s) + 1


def _in_back(t, s=1.70158):
    return t * t * ((s + 1) * t - s)


EASE: Dict[str, Callable[[float], float]] = {
    "linear": lambda t: t,
    "smooth": _smooth,
    "in": lambda t: t * t,
    "out": lambda t: 1 - (1 - t) * (1 - t),
    "in3": lambda t: t ** 3,
    "out3": lambda t: 1 - (1 - t) ** 3,
    "snap": lambda t: 1 - (1 - t) ** 4,
    "out_back": _out_back,
    "in_back": _in_back,
    "hold": lambda t: 0.0 if t < 1 else 1.0,
}


class Track:
    """Eased keyframes for one channel of one bone."""

    def __init__(self, default: Vec3):
        self.default = default
        self.keys: List[Tuple[float, Vec3, str]] = []

    def add(self, t: float, v: Sequence[float], ease: str = "smooth") -> None:
        if ease not in EASE:
            raise KeyError(ease)
        self.keys.append((float(t), (float(v[0]), float(v[1]), float(v[2])), ease))
        self.keys.sort(key=lambda k: k[0])

    def sample(self, t: float) -> Vec3:
        ks = self.keys
        if not ks:
            return self.default
        if t <= ks[0][0]:
            return ks[0][1]
        if t >= ks[-1][0]:
            return ks[-1][1]
        for i in range(1, len(ks)):
            t0, v0, _ = ks[i - 1]
            t1, v1, ease = ks[i]
            if t <= t1:
                f = EASE[ease]((t - t0) / (t1 - t0)) if t1 > t0 else 1.0
                return (v0[0] + (v1[0] - v0[0]) * f, v0[1] + (v1[1] - v0[1]) * f, v0[2] + (v1[2] - v0[2]) * f)
        return ks[-1][1]


class Expr:
    """A Molang expression triple with a Python twin: fn(t, env) -> (x, y, z)."""

    def __init__(self, molang: Sequence[Union[str, float]], fn: Callable[[float, dict], Vec3]):
        self.molang = list(molang)
        self.fn = fn


_DEFAULTS = {"rotation": (0.0, 0.0, 0.0), "position": (0.0, 0.0, 0.0), "scale": (1.0, 1.0, 1.0)}


class Anim:
    def __init__(self, name: str, length: float, loop: Union[bool, str] = False):
        self.name = name
        self.length = float(length)
        self.loop = loop                      # False | True | "hold_on_last_frame"
        self.tracks: Dict[str, Dict[str, Union[Track, Expr]]] = {}
        self.particles: List[Tuple[float, str, Optional[str]]] = []
        self.sounds: List[Tuple[float, str]] = []

    # ---------------------------------------------------------------- authoring
    def key(self, bone: str, channel: str, t: float, v, ease: str = "smooth") -> "Anim":
        if isinstance(v, (int, float)):
            v = (v, v, v)
        tr = self.tracks.setdefault(bone, {}).setdefault(channel, Track(_DEFAULTS[channel]))
        if not isinstance(tr, Track):
            raise TypeError(f"{bone}.{channel} is an expression")
        tr.add(t, v, ease)
        return self

    def rot(self, bone: str, t: float, v, ease: str = "smooth") -> "Anim":
        return self.key(bone, "rotation", t, v, ease)

    def pos(self, bone: str, t: float, v, ease: str = "smooth") -> "Anim":
        return self.key(bone, "position", t, v, ease)

    def scl(self, bone: str, t: float, v, ease: str = "smooth") -> "Anim":
        return self.key(bone, "scale", t, v, ease)

    def expr(self, bone: str, channel: str, molang: Sequence[Union[str, float]],
             fn: Callable[[float, dict], Vec3]) -> "Anim":
        self.tracks.setdefault(bone, {})[channel] = Expr(molang, fn)
        return self

    def particle(self, t: float, effect: str, locator: Optional[str] = None) -> "Anim":
        self.particles.append((float(t), effect, locator))
        return self

    def sound(self, t: float, effect: str) -> "Anim":
        self.sounds.append((float(t), effect))
        return self

    def bones(self) -> List[str]:
        return list(self.tracks.keys())

    # ---------------------------------------------------------------- sampling
    def sample(self, t: float, env: Optional[dict] = None) -> Dict[str, Dict[str, Vec3]]:
        env = env or {}
        if self.loop is True and self.length > 0:
            tt = t % self.length
        else:
            tt = min(max(t, 0.0), self.length)
        pose: Dict[str, Dict[str, Vec3]] = {}
        for bone, chans in self.tracks.items():
            for ch, tr in chans.items():
                if isinstance(tr, Expr):
                    pose.setdefault(bone, {})[ch] = tuple(tr.fn(env.get("life_time", t), env))
                else:
                    pose.setdefault(bone, {})[ch] = tr.sample(tt)
        return pose

    # ---------------------------------------------------------------- export
    def _bake(self, tr: Track) -> List[Tuple[float, Vec3]]:
        n = int(round(self.length / STEP))
        times = sorted({round(i * STEP, 4) for i in range(n + 1)} | {round(k[0], 4) for k in tr.keys
                                                                    if 0 <= k[0] <= self.length})
        pts = [(t, tr.sample(t)) for t in times]
        return _simplify(pts, 0.12 if tr.default == _DEFAULTS["rotation"] else 0.01)

    def to_json(self) -> dict:
        bones = {}
        for bone, chans in self.tracks.items():
            jb = {}
            for ch in ("rotation", "position", "scale"):
                tr = chans.get(ch)
                if tr is None:
                    continue
                if isinstance(tr, Expr):
                    jb[ch] = tr.molang
                    continue
                pts = self._bake(tr)
                if len(pts) == 1 or all(_close(p[1], pts[0][1]) for p in pts):
                    jb[ch] = [_r(x) for x in pts[0][1]]
                else:
                    jb[ch] = {_tkey(t): [_r(x) for x in v] for t, v in pts}
            if jb:
                bones[bone] = jb
        out: dict = {}
        if self.loop is True:
            out["loop"] = True
        elif self.loop:
            out["loop"] = self.loop
        out["animation_length"] = round(self.length, 4)
        out["bones"] = bones
        if self.particles:
            pe: dict = {}
            for t, eff, loc in sorted(self.particles):
                ent = {"effect": eff}
                if loc:
                    ent["locator"] = loc
                pe.setdefault(_tkey(t), []).append(ent)
            out["particle_effects"] = {k: (v[0] if len(v) == 1 else v) for k, v in pe.items()}
        if self.sounds:
            se: dict = {}
            for t, eff in sorted(self.sounds):
                se.setdefault(_tkey(t), []).append({"effect": eff})
            out["sound_effects"] = {k: (v[0] if len(v) == 1 else v) for k, v in se.items()}
        return out


def _r(x: float) -> float:
    x = round(x, 3)
    return 0.0 if x == 0 else x


def _tkey(t: float) -> str:
    s = f"{t:.4f}".rstrip("0")
    return s + "0" if s.endswith(".") else s


def _close(a: Vec3, b: Vec3, eps: float = 1e-4) -> bool:
    return all(abs(a[i] - b[i]) < eps for i in range(3))


def _simplify(pts: List[Tuple[float, Vec3]], tol: float) -> List[Tuple[float, Vec3]]:
    """Drop keys that linear interpolation between their neighbours already reproduces."""
    if len(pts) <= 2:
        return pts
    keep = [True] * len(pts)

    def rec(a: int, b: int) -> None:
        if b - a < 2:
            return
        ta, va = pts[a]
        tb, vb = pts[b]
        worst, wi = 0.0, -1
        for i in range(a + 1, b):
            f = (pts[i][0] - ta) / (tb - ta)
            err = max(abs(pts[i][1][k] - (va[k] + (vb[k] - va[k]) * f)) for k in range(3))
            if err > worst:
                worst, wi = err, i
        if worst > tol:
            rec(a, wi)
            rec(wi, b)
        else:
            for i in range(a + 1, b):
                keep[i] = False

    rec(0, len(pts) - 1)
    return [p for p, k in zip(pts, keep) if k]


def combine(*poses: Dict[str, Dict[str, Vec3]]) -> Dict[str, Dict[str, Vec3]]:
    """Additively blend poses the way Bedrock layers simultaneous animations."""
    out: Dict[str, Dict[str, Vec3]] = {}
    for p in poses:
        for bone, chans in p.items():
            ob = out.setdefault(bone, {})
            for ch, v in chans.items():
                if ch == "scale":
                    cur = ob.get(ch, (1.0, 1.0, 1.0))
                    ob[ch] = (cur[0] * v[0], cur[1] * v[1], cur[2] * v[2])
                else:
                    cur = ob.get(ch, (0.0, 0.0, 0.0))
                    ob[ch] = (cur[0] + v[0], cur[1] + v[1], cur[2] + v[2])
    return out


def animations_file(anims: List[Anim]) -> dict:
    return {"format_version": "1.10.0", "animations": {a.name: a.to_json() for a in anims}}
