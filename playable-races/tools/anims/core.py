"""Tiny helpers for writing Bedrock animation JSON with Molang."""
from __future__ import annotations

import re
from typing import Dict, Optional

NS = "plrace"

# Vanilla walk swing (animation.player.move.legs / move.arms) recomputed so race
# limbs can cancel or reshape the human stride.
VSWING = "(math.cos(q.modified_distance_moved * 38.17) * q.modified_move_speed * 57.3)"
WALK = "math.clamp(q.modified_move_speed, 0, 1)"
PHASE = "(q.modified_distance_moved * 38.17)"
T = "q.life_time"


def n(x: float) -> str:
    """Format a number for Molang."""
    return f"{x:.4g}"


# Bedrock's Molang parser is stricter than ours, and vanilla files never write a binary
# operator followed by a negated operand such as `a - -90` (they do write `* -15`,
# `(-this`, `, -40`).  Every generated expression is folded to that proven form:
# `a + -b` -> `a - b`, `a - -b` -> `a + b` (identical values; unary minus binds tighter
# than * and / anyway, so `a + -b * c` == `a - b * c`).
_SIGN = re.compile(r"(?<=[\w)]) ([+-]) -(?=[\w.(])")


def canon(expr):
    """Fold `+ -x` / `- -x` in a Molang string (no-op for anything else)."""
    if not isinstance(expr, str):
        return expr
    prev = None
    while prev != expr:
        prev = expr
        expr = _SIGN.sub(lambda m: " - " if m.group(1) == "+" else " + ", expr)
    return expr


def canon_tree(obj):
    """canon() applied to every string of a JSON tree (identifiers and paths never match)."""
    if isinstance(obj, str):
        return canon(obj)
    if isinstance(obj, list):
        return [canon_tree(x) for x in obj]
    if isinstance(obj, dict):
        return {k: canon_tree(v) for k, v in obj.items()}
    return obj


def osc(freq: float, amp: float, phase: float = 0.0, t: str = T) -> str:
    """amp * sin(t * freq*360 + phase)  (freq in Hz, angles in degrees)."""
    return f"math.sin({t} * {n(freq * 360)} + {n(phase)}) * {n(amp)}"


class Anim:
    def __init__(self, name: str, loop=True, length: Optional[float] = None, override=False,
                 time_update: Optional[str] = None, blend: Optional[str] = None):
        self.name = name
        self.loop = loop
        self.length = length
        self.override = override
        self.time_update = time_update      # e.g. a stride-driven clock for keyframed gait cycles
        self.blend = blend
        self.bones: Dict[str, dict] = {}
        self.particles: Dict[str, list] = {}
        self.sounds: Dict[str, list] = {}

    def bone(self, bone: str, rot=None, pos=None, scale=None):
        b = self.bones.setdefault(bone, {})
        if rot is not None:
            b["rotation"] = _chan(rot)
        if pos is not None:
            b["position"] = _chan(pos)
        if scale is not None:
            b["scale"] = _chan(scale)
        return self

    def particle(self, time: float, effect: str, locator: Optional[str] = None, script: Optional[str] = None):
        e = {"effect": effect}
        if locator:
            e["locator"] = locator
        if script:
            e["pre_effect_script"] = script
        self.particles.setdefault(f"{time:.2f}", []).append(e)
        return self

    def json(self) -> dict:
        out: dict = {}
        if self.loop is True:
            out["loop"] = True
        elif self.loop == "hold":
            out["loop"] = "hold_on_last_frame"
        if self.length is not None:
            out["animation_length"] = self.length
        if self.override:
            out["override_previous_animation"] = True
        if self.time_update:
            out["anim_time_update"] = self.time_update
        if self.blend:
            out["blend_weight"] = self.blend
        if self.bones:   # normalised on the way out, so keys edited after bone() are covered too
            out["bones"] = {bn: {ch: (_safe_keys(v, ch) if isinstance(v, dict) else v) for ch, v in b.items()}
                            for bn, b in self.bones.items()}
        if self.particles:
            out["particle_effects"] = {k: (v[0] if len(v) == 1 else v) for k, v in self.particles.items()}
        return out


def _chan(v):
    """Accept a vector/expr list, a scalar, or a {time: vector} keyframe dict."""
    if isinstance(v, dict):
        return {f"{float(k):.4g}" if not isinstance(k, str) else k: _vec(x) for k, x in sorted(v.items(), key=lambda kv: float(kv[0]))}
    return _vec(v)


# ----------------------------------------------------------------------------- keyframes the game accepts
#
# Found in a real client's Content Log (v1.5.0, iOS):
#   * a keyframe value must be an array or an object - a bare number ("0.5": 1.2) is rejected
#     ("unknown child schema option type. Allowed types: 'array' 'object'");
#   * "lerp_mode": "catmullrom" keys must hold constants - one Molang string anywhere in such a
#     channel rejects the animation ("Precomputed cubic interpolation requires keyframes have
#     constant data").
# So every keyframe channel is normalised here: scalars become [s, s, s], and a smooth channel
# that carries Molang - or any smooth SCALE channel - is re-sampled into dense LINEAR keys along the same Catmull-Rom curve
# (each component is `a + b * <factor>`: the numbers a, b follow the curve, the factor stays).

RESAMPLE_STEP = 0.025


def _has_molang(v) -> bool:
    if isinstance(v, str):
        return True
    if isinstance(v, list):
        return any(isinstance(x, str) for x in v)
    if isinstance(v, dict):
        return any(_has_molang(x) for k, x in v.items() if k != "lerp_mode")
    return False


def _top_level_sum(expr: str) -> bool:
    """True if `expr` has a +, - or ?: outside parentheses (then `b * expr` is not one factor)."""
    depth = 0
    for i, ch in enumerate(expr):
        if ch == "(":
            depth += 1
        elif ch == ")":
            depth -= 1
        elif depth == 0 and ch in "+-?" and i > 0:
            return True
    return False


_AFF = re.compile(r"^\s*(-?\d+(?:\.\d+)?)\s*\*\s*(.+?)\s*$")


def _affine(c):
    """A keyframe component as (a, b, factor): a + b * factor.  None if it has another form."""
    if isinstance(c, (int, float)):
        return float(c), 0.0, None
    m = _AFF.match(c)
    if m and not _top_level_sum(m.group(2)):
        return 0.0, float(m.group(1)), m.group(2)
    return None


def _cr(ts, vals, t):
    """Catmull-Rom through (ts, vals) at t - the same curve as anims.life.catmull."""
    if t <= ts[0]:
        return vals[0]
    if t >= ts[-1]:
        return vals[-1]
    i = max(k for k in range(len(ts)) if ts[k] <= t)
    t0, t1 = ts[i], ts[i + 1]
    u = (t - t0) / (t1 - t0)
    p1, p2 = vals[i], vals[i + 1]
    p0 = vals[i - 1] if i > 0 else p1
    p3 = vals[i + 2] if i + 2 < len(ts) else p2
    return 0.5 * ((2 * p1) + (-p0 + p2) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u * u + (-p0 + 3 * p1 - 3 * p2 + p3) * u ** 3)


def _num(x: float):
    return round(float(x), 3) + 0.0


def _safe_keys(keys: dict, ch: str = "") -> dict:
    # 1. every keyframe value an array (or an object holding arrays)
    def arr(v):
        if isinstance(v, (int, float, str)):
            return [v, v, v]
        return v
    out = {}
    for t, v in keys.items():
        if isinstance(v, dict):
            out[t] = {k: (arr(x) if k in ("pre", "post") else x) for k, x in v.items()}
        else:
            out[t] = arr(v)
    smooth = any(isinstance(v, dict) and v.get("lerp_mode") == "catmullrom" for v in out.values())
    # scale is never written as catmullrom (v1.5.2): a rotation or position that the client evaluates
    # wrongly past a smooth curve's end falls back to 0 = the rest pose, but a scale of 0 is an invisible
    # body - which is what a held smooth scale on the Spaghetti Monster's body bone looked like in game.
    if not (smooth and (ch == "scale" or any(_has_molang(v) for v in out.values()))):
        return out
    # 2. smooth + Molang: re-sample to linear keys along the same curve
    ts = [float(t) for t in out]
    posts = [(v["post"] if isinstance(v, dict) else v) for v in out.values()]
    comps = []
    for i in range(3):
        parts = [_affine(p[i]) for p in posts]
        factors = {f for prt in parts if prt for f in [prt[2]] if f}
        if any(prt is None for prt in parts) or len(factors) > 1:
            comps = None
            break
        comps.append(([prt[0] for prt in parts], [prt[1] for prt in parts], next(iter(factors), None)))
    if comps is None:   # some other form: keep the keys, straight lines between them
        return {t: (v["post"] if isinstance(v, dict) else v) for t, v in out.items()}
    grid = set(ts)
    k = 1
    while ts[0] + k * RESAMPLE_STEP < ts[-1]:
        grid.add(round(ts[0] + k * RESAMPLE_STEP, 4))
        k += 1
    res = {}
    for t in sorted(grid):
        vec = []
        for a_vals, b_vals, factor in comps:
            a, b = _cr(ts, a_vals, t), (_cr(ts, b_vals, t) if factor else 0.0)
            if not factor or abs(b) < 5e-4:
                vec.append(_num(a))
            elif abs(a) < 5e-4:
                vec.append(f"{n(b)} * {factor}")
            else:
                vec.append(f"{n(a)} {'-' if b < 0 else '+'} {n(abs(b))} * {factor}")
        res[f"{t:.4g}"] = vec
    return res


def _vec(v):
    if isinstance(v, (int, float, str)):
        return v if isinstance(v, str) else round(float(v), 4)
    if isinstance(v, dict):  # explicit keyframe object (lerp_mode etc.)
        return v
    return [x if isinstance(x, str) else round(float(x), 4) for x in v]


def file(anims) -> dict:
    return {"format_version": "1.10.0", "animations": {a.name: a.json() for a in anims}}


def controller_file(ctrls: dict) -> dict:
    return {"format_version": "1.10.0", "animation_controllers": ctrls}
