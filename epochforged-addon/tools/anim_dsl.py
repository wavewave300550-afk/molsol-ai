"""
Pose-based animation authoring for Bedrock.

An animation is a list of keys (time, pose, ease). A pose maps channels to values:
    "arm_l"      -> rotation (x, y, z) in degrees (Bedrock convention)
    "arm_l.p"    -> position offset (x, y, z) in model units
Channels missing from a pose fall back to neutral (0). Easing between keys is baked
into a few intermediate linear keyframes, giving anticipation (ease-in), snappy
strikes (snap), settle (out) and overshoot (back) without relying on engine
interpolation modes. Constant Molang channels (spinning gears, flutter) can be
layered with `expr`. Event times (hits, spawns) are exported to the scripts so
gameplay timing matches the visuals.

Conventions (verified with the preview renderer):
    X-: limbs swing forward/up, head looks up, torso leans back.  X+: the opposite.
    Y+: twist toward the entity's right.
    Z+: parts hanging below their pivot swing toward the entity's LEFT (+X);
        so right-arm abduction is Z-, left-arm abduction is Z+.
"""
from __future__ import annotations

import math
from dataclasses import dataclass, field
from typing import Dict, List, Optional, Tuple, Union

Vec = Tuple[float, float, float]
Value = Union[Vec, float]


def _ease(kind: str, t: float) -> float:
    t = max(0.0, min(1.0, t))
    if kind == "lin":
        return t
    if kind == "in":                      # slow start (anticipation)
        return t * t * t
    if kind == "out":                     # fast start, gentle settle
        return 1 - (1 - t) ** 3
    if kind == "snap":                    # explosive release
        return 1 - (1 - t) ** 5
    if kind == "back":                    # overshoot then settle
        c1, c3 = 1.9, 2.9
        return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2
    if kind == "hold":
        return 0.0 if t < 1 else 1.0
    # smooth (default): ease in-out
    return 4 * t * t * t if t < 0.5 else 1 - (-2 * t + 2) ** 3 / 2


SAMPLES = {"lin": (), "in": (0.4, 0.7, 0.88), "out": (0.12, 0.3, 0.6), "snap": (0.08, 0.2, 0.45),
           "back": (0.2, 0.45, 0.7, 0.85), "smooth": (0.25, 0.5, 0.75), "hold": ()}


def pose(*bases: Dict[str, Value], **over) -> Dict[str, Value]:
    """Merge base poses; keyword overrides use '__p' for position channels (arm_l__p)."""
    out: Dict[str, Value] = {}
    for b in bases:
        out.update(b)
    for k, v in over.items():
        out[k.replace("__p", ".p")] = v
    return out


def mirror(p: Dict[str, Value]) -> Dict[str, Value]:
    """Mirror a pose left/right: swap _r/_l bones, negate Y/Z rotations and X positions."""
    out = {}
    for k, v in p.items():
        base, _, ch = k.partition(".")
        if base.endswith("_r"):
            nb = base[:-2] + "_l"
        elif base.endswith("_l"):
            nb = base[:-2] + "_r"
        else:
            nb = base
        nk = nb + ("." + ch if ch else "")
        if ch == "p":
            out[nk] = (-v[0], v[1], v[2])
        else:
            out[nk] = (v[0], -v[1], -v[2])
    return out


def add(p: Dict[str, Value], **delta) -> Dict[str, Value]:
    """Add rotation/position deltas to a pose."""
    out = dict(p)
    for k, d in delta.items():
        k = k.replace("__p", ".p")
        cur = out.get(k, (0, 0, 0))
        out[k] = tuple(cur[i] + d[i] for i in range(3))
    return out


def _prune(frames: Dict[str, list]) -> Dict[str, list]:
    """Drop interior keyframes that lie on the straight line between their neighbours."""
    items = sorted(frames.items(), key=lambda kv: float(kv[0]))
    if len(items) <= 2:
        return dict(items)
    keep = [items[0]]
    for i in range(1, len(items) - 1):
        (t0, a), (t1, b), (t2, c) = keep[-1], items[i], items[i + 1]
        if any(not isinstance(v, list) for v in (a, b, c)):
            keep.append(items[i])
            continue
        f0, f1, f2 = float(t0), float(t1), float(t2)
        k = (f1 - f0) / (f2 - f0) if f2 > f0 else 0
        if all(abs(a[j] + (c[j] - a[j]) * k - b[j]) < 0.05 for j in range(3)):
            continue
        keep.append(items[i])
    keep.append(items[-1])
    return dict(keep)


@dataclass
class Anim:
    name: str
    length: float
    loop: Union[bool, str] = False
    keys: List[Tuple[float, Dict[str, Value], str]] = field(default_factory=list)
    exprs: Dict[str, Dict[str, list]] = field(default_factory=dict)
    particles: Dict[float, list] = field(default_factory=dict)
    sounds: Dict[float, list] = field(default_factory=dict)
    events: Dict[str, float] = field(default_factory=dict)
    blend_weight: Optional[str] = None
    override: bool = False

    def key(self, t: float, p: Dict[str, Value], ease: str = "smooth") -> "Anim":
        self.keys.append((round(t, 4), p, ease))
        return self

    def expr(self, bone: str, channel: str, values: list) -> "Anim":
        self.exprs.setdefault(bone, {})[channel] = values
        return self

    def particle(self, t: float, effect: str, locator: str) -> "Anim":
        self.particles.setdefault(round(t, 3), []).append({"effect": effect, "locator": locator})
        return self

    def sound(self, t: float, effect: str) -> "Anim":
        self.sounds.setdefault(round(t, 3), []).append({"effect": effect})
        return self

    def event(self, name: str, t: float) -> "Anim":
        self.events[name] = t
        return self

    # ------------------------------------------------------------------ baking
    def channels(self):
        chans = set()
        for _, p, _ in self.keys:
            chans |= set(p.keys())
        return sorted(chans)

    def to_json(self) -> dict:
        keys = sorted(self.keys, key=lambda k: k[0])
        bones: Dict[str, dict] = {}
        for ch in self.channels():
            bone, _, kind = ch.partition(".")
            channel = {"p": "position", "s": "scale"}.get(kind, "rotation")
            default = (0.0, 0.0, 0.0)
            frames: Dict[str, list] = {}

            def val(p):
                v = p.get(ch, default)
                return tuple(float(x) for x in v)
            prev = None
            for i, (t, p, ease) in enumerate(keys):
                v = val(p)
                if prev is not None and ease == "cut":
                    frames[f"{t:.3f}"] = {"pre": [round(x, 2) for x in prev[1]], "post": [round(x, 2) for x in v]}
                    prev = (t, v)
                    continue
                if prev is not None:
                    pt, pv = prev
                    if ease == "hold":
                        frames[f"{max(pt, t - 0.01):.3f}"] = [round(x, 2) for x in pv]
                    elif any(abs(v[j] - pv[j]) > 1e-6 for j in range(3)):
                        for s in SAMPLES.get(ease, SAMPLES["smooth"]):
                            tt = pt + (t - pt) * s
                            e = _ease(ease, s)
                            frames[f"{tt:.3f}"] = [round(pv[j] + (v[j] - pv[j]) * e, 2) for j in range(3)]
                frames[f"{t:.3f}"] = [round(x, 2) for x in v]
                prev = (t, v)
            frames = _prune(frames)
            flat = [x for f in frames.values() for x in (f if isinstance(f, list) else f["pre"] + f["post"])]
            if all(abs(x) < 1e-6 for x in flat):
                continue
            # collapse constant channels
            uniq = {tuple(f) if isinstance(f, list) else ("cut",) for f in frames.values()}
            bones.setdefault(bone, {})[channel] = list(uniq.pop()) if len(uniq) == 1 else dict(
                sorted(frames.items(), key=lambda kv: float(kv[0])))
        for bone, chans in self.exprs.items():
            for channel, vals in chans.items():
                if channel in bones.get(bone, {}):
                    # combine keyframed channel with an additive expression via a sibling bone is not
                    # possible; expressions win only when no keyframes exist for that channel.
                    raise ValueError(f"{self.name}: {bone}.{channel} has both keys and an expression")
                if channel == "scale" and isinstance(vals, list) and len(vals) == 1:
                    vals = vals[0]          # uniform scale: Bedrock expects a scalar, not a 1-element array
                bones.setdefault(bone, {})[channel] = vals
        out = {"loop": self.loop, "animation_length": round(self.length, 3), "bones": bones}
        if self.override:
            out["override_previous_animation"] = True
        if self.blend_weight:
            out["blend_weight"] = self.blend_weight
        if self.particles:
            out["particle_effects"] = {f"{t:.3f}": (v if len(v) > 1 else v[0]) for t, v in sorted(self.particles.items())}
        if self.sounds:
            out["sound_effects"] = {f"{t:.3f}": (v if len(v) > 1 else v[0]) for t, v in sorted(self.sounds.items())}
        if not self.loop:
            pass
        return out

    def sample(self, t: float) -> Dict[str, Vec]:
        """Evaluate the pose at time t (used for preview renders)."""
        keys = sorted(self.keys, key=lambda k: k[0])
        out = {}
        for ch in self.channels():
            vals = [(kt, p.get(ch, (0, 0, 0)), e) for kt, p, e in keys]
            if t <= vals[0][0]:
                out[ch] = vals[0][1]
                continue
            res = vals[-1][1]
            for (t0, v0, _), (t1, v1, e1) in zip(vals, vals[1:]):
                if t0 <= t <= t1:
                    s = (t - t0) / (t1 - t0) if t1 > t0 else 1
                    k = _ease("lin" if e1 == "cut" else e1, s) if e1 != "cut" else (1.0 if t >= t1 else 0.0)
                    res = tuple(v0[j] + (v1[j] - v0[j]) * k for j in range(3))
                    break
            out[ch] = res
        return out


@dataclass
class Action:
    """A gameplay action: client animation + event timing shared with the scripts."""
    name: str
    id: int
    anim: Anim

    @property
    def ticks(self) -> int:
        return int(round(self.anim.length * 20))

    def ev_ticks(self) -> Dict[str, int]:
        return {k: int(round(v * 20)) for k, v in self.anim.events.items()}


def molang_round(x: float) -> str:
    return f"{x:.3f}".rstrip("0").rstrip(".")


def ramp(t0: float, t1: float, a: float = 0.0, b: float = 1.0, var: str = "variable.at") -> str:
    """Molang: smoothstep from a to b while var goes t0 -> t1."""
    s = f"math.clamp(({var} - {molang_round(t0)}) / {molang_round(max(1e-3, t1 - t0))}, 0, 1)"
    sm = f"({s} * {s} * (3 - 2 * {s}))"
    if a == 0 and b == 1:
        return sm
    return f"({molang_round(a)} + {molang_round(b - a)} * {sm})"


def back_ramp(t0: float, t1: float, var: str = "variable.at") -> str:
    """Molang: 0 -> 1 with a small overshoot (mechanical snap into place)."""
    s = f"math.clamp(({var} - {molang_round(t0)}) / {molang_round(max(1e-3, t1 - t0))}, 0, 1)"
    d = f"({s} - 1)"
    return f"(1 + 2.4 * {d} * {d} * {d} + 1.4 * {d} * {d})"
