"""
Bedrock animations described in Python, exported to JSON and evaluated for previews.

A channel is either a procedural triple of Molang expressions (or numbers) or a
KF keyframe track. Keyframe values may themselves be Molang expressions.
Evaluation follows Bedrock rules: animations stack additively (rotation and
position add, scale multiplies), linear or Catmull-Rom keyframes, values clamp
before the first and after the last keyframe, and looping animations wrap
anim_time at animation_length.
"""
from __future__ import annotations

from typing import Dict, List, Optional, Sequence, Tuple, Union

from .molang import Expr, evaluate, to_json_value

Triple = Sequence[Union[float, Expr]]


class KF:
    def __init__(self, frames: Dict[float, Triple], lerp: str = "linear"):
        self.frames = sorted(((float(t), v) for t, v in frames.items()), key=lambda it: it[0])
        self.lerp = lerp

    def json(self):
        out = {}
        for t, v in self.frames:
            key = f"{t:.4f}".rstrip("0").rstrip(".")
            if "." not in key:
                key += ".0"
            val = [to_json_value(x) for x in v]
            out[key] = {"post": val, "lerp_mode": "catmullrom"} if self.lerp == "catmullrom" else val
        return out

    def eval(self, t: float, env) -> Tuple[float, float, float]:
        fr = self.frames
        vals = [tuple(evaluate(x, env) for x in v) for _, v in fr]
        if t <= fr[0][0]:
            return vals[0]
        if t >= fr[-1][0]:
            return vals[-1]
        for i in range(len(fr) - 1):
            t0, t1 = fr[i][0], fr[i + 1][0]
            if t0 <= t <= t1:
                a = (t - t0) / (t1 - t0) if t1 > t0 else 0.0
                if self.lerp == "catmullrom":
                    p0 = vals[max(0, i - 1)]
                    p1, p2 = vals[i], vals[i + 1]
                    p3 = vals[min(len(vals) - 1, i + 2)]
                    return tuple(_cr(p0[k], p1[k], p2[k], p3[k], a) for k in range(3))
                return tuple(vals[i][k] + (vals[i + 1][k] - vals[i][k]) * a for k in range(3))
        return vals[-1]


def _cr(p0, p1, p2, p3, t):
    t2, t3 = t * t, t * t * t
    return 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3)


class Anim:
    def __init__(self, name: str, length: Optional[float] = None, loop: Union[bool, str] = True,
                 override_previous: bool = False, anim_time_update: Optional[Expr] = None):
        self.name = name
        self.length = length
        self.loop = loop
        self.override_previous = override_previous
        self.anim_time_update = anim_time_update
        self.bones: Dict[str, Dict[str, Union[Triple, KF]]] = {}
        self.particles: List[Tuple[float, str, Optional[str]]] = []
        self.sounds: List[Tuple[float, str]] = []
        self.timeline: Dict[float, List[str]] = {}

    def set(self, bone: str, channel: str, value: Union[Triple, KF]):
        assert channel in ("rotation", "position", "scale"), channel
        self.bones.setdefault(bone, {})[channel] = value
        return self

    def rot(self, bone, value):
        return self.set(bone, "rotation", value)

    def pos(self, bone, value):
        return self.set(bone, "position", value)

    def scl(self, bone, value):
        return self.set(bone, "scale", value)

    def particle(self, t, effect, locator=None):
        self.particles.append((t, effect, locator))

    def sound(self, t, effect):
        self.sounds.append((t, effect))

    # ------------------------------------------------------------ export
    def json(self) -> dict:
        d: dict = {}
        if self.loop is True:
            d["loop"] = True
        elif self.loop == "hold_on_last_frame":
            d["loop"] = "hold_on_last_frame"
        if self.length is not None:
            d["animation_length"] = round(self.length, 4)
        if self.override_previous:
            d["override_previous_animation"] = True
        if self.anim_time_update is not None:
            d["anim_time_update"] = to_json_value(self.anim_time_update)
        if self.bones:
            bones = {}
            for bone, chans in self.bones.items():
                jb = {}
                for ch, v in chans.items():
                    if isinstance(v, KF):
                        jb[ch] = v.json()
                    else:
                        vals = [to_json_value(x) for x in v]
                        jb[ch] = vals
                bones[bone] = jb
            d["bones"] = bones
        if self.particles:
            pe = {}
            for t, eff, loc in self.particles:
                key = _tkey(t)
                item = {"effect": eff}
                if loc:
                    item["locator"] = loc
                pe.setdefault(key, []).append(item)
            d["particle_effects"] = {k: (v[0] if len(v) == 1 else v) for k, v in pe.items()}
        if self.sounds:
            se = {}
            for t, eff in self.sounds:
                se.setdefault(_tkey(t), []).append({"effect": eff})
            d["sound_effects"] = {k: (v[0] if len(v) == 1 else v) for k, v in se.items()}
        if self.timeline:
            d["timeline"] = {_tkey(t): v for t, v in sorted(self.timeline.items())}
        return d

    # ------------------------------------------------------------ evaluation
    def eval(self, t: float, env: dict) -> Dict[str, Dict[str, Tuple[float, float, float]]]:
        if self.loop is True and self.length:
            t = t % self.length
        elif self.length:
            t = min(t, self.length)
        e = dict(env)
        e["q.anim_time"] = t
        out = {}
        for bone, chans in self.bones.items():
            ob = {}
            for ch, v in chans.items():
                if isinstance(v, KF):
                    ob[ch] = v.eval(t, e)
                else:
                    ob[ch] = tuple(evaluate(x, e) for x in v)
            out[bone] = ob
        return out


def _tkey(t):
    key = f"{t:.4f}".rstrip("0").rstrip(".")
    return key + ".0" if "." not in key else key


def combine(parts: List[Tuple[Anim, float, float]], env: dict):
    """parts: (animation, anim_time, weight) -> pose dict with additive stacking."""
    pose: Dict[str, Dict[str, Tuple[float, float, float]]] = {}
    for anim, t, w in parts:
        if w <= 0:
            continue
        for bone, chans in anim.eval(t, env).items():
            pb = pose.setdefault(bone, {})
            for ch, v in chans.items():
                if ch == "scale":
                    cur = pb.get("scale", (1.0, 1.0, 1.0))
                    vv = tuple(1 + (x - 1) * w for x in v)
                    pb["scale"] = tuple(cur[i] * vv[i] for i in range(3))
                else:
                    cur = pb.get(ch, (0.0, 0.0, 0.0))
                    pb[ch] = tuple(cur[i] + v[i] * w for i in range(3))
    return pose


class Controller:
    def __init__(self, name: str, initial: str = "default"):
        self.name = name
        self.initial = initial
        self.states: Dict[str, dict] = {}

    def state(self, name, animations=None, transitions=None, blend=None, particles=None, sounds=None,
              on_entry=None, on_exit=None, blend_via_shortest_path=False):
        st: dict = {}
        if animations:
            st["animations"] = [a if isinstance(a, str) else {k: to_json_value(v) for k, v in a.items()}
                                for a in animations]
        if transitions:
            st["transitions"] = [{k: to_json_value(v)} for k, v in transitions]
        if blend is not None:
            st["blend_transition"] = blend
            if blend_via_shortest_path:
                st["blend_via_shortest_path"] = True
        if particles:
            st["particle_effects"] = particles
        if sounds:
            st["sound_effects"] = [{"effect": s} for s in sounds]
        if on_entry:
            st["on_entry"] = on_entry
        if on_exit:
            st["on_exit"] = on_exit
        self.states[name] = st
        return self

    def json(self):
        return {"initial_state": self.initial, "states": self.states}
