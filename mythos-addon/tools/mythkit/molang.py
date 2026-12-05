"""
A tiny Molang expression DSL.

Expressions are built with Python operators and helper functions, then either
serialised to Molang text (for the resource pack) or evaluated numerically in
Python (for previews and tests). Keeping one definition for both guarantees the
rendered animation previews show exactly what the game will compute.

    from mythkit.molang import Q, V, P, sin, lerp
    e = V("amp") * sin(Q("life_time") * 120 - 30)
    e.molang()          -> "v.amp*math.sin(q.life_time*120-30)"
    e.eval(env)         -> float

Molang trigonometry works in degrees; so does this module.
"""
from __future__ import annotations

import math
from typing import Dict, Union

Num = Union[int, float, "Expr"]


def _fmt(x: float) -> str:
    if isinstance(x, bool):
        return "1" if x else "0"
    if abs(x - round(x)) < 1e-9:
        return str(int(round(x)))
    s = f"{x:.4f}".rstrip("0").rstrip(".")
    if s.startswith("0."):
        s = s[1:]
    elif s.startswith("-0."):
        s = "-" + s[2:]
    return s


def lift(x: Num) -> "Expr":
    if isinstance(x, Expr):
        return x
    return Const(float(x))


# operator precedence (higher binds tighter)
PREC = {"?": 1, "||": 2, "&&": 3, "==": 4, "!=": 4, "<": 5, ">": 5, "<=": 5, ">=": 5,
        "+": 6, "-": 6, "*": 7, "/": 7}


class Expr:
    prec = 10

    # ------------------------------------------------------------ operators
    def __add__(self, o): return _bin("+", self, o)
    def __radd__(self, o): return _bin("+", o, self)
    def __sub__(self, o): return _bin("-", self, o)
    def __rsub__(self, o): return _bin("-", o, self)
    def __mul__(self, o): return _bin("*", self, o)
    def __rmul__(self, o): return _bin("*", o, self)
    def __truediv__(self, o): return _bin("/", self, o)
    def __rtruediv__(self, o): return _bin("/", o, self)
    def __neg__(self): return _bin("*", -1, self) if not isinstance(self, Const) else Const(-self.v)

    def lt(self, o): return Bin("<", self, lift(o))
    def gt(self, o): return Bin(">", self, lift(o))
    def le(self, o): return Bin("<=", self, lift(o))
    def ge(self, o): return Bin(">=", self, lift(o))
    def eq(self, o): return Bin("==", self, lift(o))
    def ne(self, o): return Bin("!=", self, lift(o))

    # ------------------------------------------------------------ API
    def molang(self) -> str:
        raise NotImplementedError

    def eval(self, env: Dict) -> float:
        raise NotImplementedError

    def __repr__(self):
        return f"<Expr {self.molang()}>"


class Const(Expr):
    def __init__(self, v: float):
        self.v = float(v)

    def molang(self):
        return _fmt(self.v)

    def eval(self, env):
        return self.v

    @property
    def prec(self):  # negative literals need parentheses inside products
        return 10 if self.v >= 0 else 6


class Ref(Expr):
    """q.xxx / v.xxx / t.xxx references."""

    def __init__(self, name: str):
        self.name = name

    def molang(self):
        return self.name

    def eval(self, env):
        if self.name not in env:
            if self.name.startswith("v.") or self.name.startswith("t."):
                return 0.0           # Molang variables default to 0
            raise KeyError(f"molang env lacks {self.name}")
        return float(env[self.name])


class Prop(Expr):
    def __init__(self, name: str):
        self.name = name

    def molang(self):
        return f"q.property('{self.name}')"

    def eval(self, env):
        return float(env.get("props", {}).get(self.name, 0.0))


class Call(Expr):
    def __init__(self, fn: str, *args):
        self.fn = fn
        self.args = [lift(a) for a in args]

    def molang(self):
        return f"{self.fn}({','.join(a.molang() for a in self.args)})"

    def eval(self, env):
        a = [x.eval(env) for x in self.args]
        f = FUNCS[self.fn]
        return float(f(*a))


class Bin(Expr):
    def __init__(self, op: str, a: Expr, b: Expr):
        self.op, self.a, self.b = op, a, b

    @property
    def prec(self):
        return PREC[self.op]

    def molang(self):
        p = self.prec
        sa = self.a.molang()
        if self.a.prec < p:
            sa = f"({sa})"
        sb = self.b.molang()
        # right operand of - and / needs parentheses at equal precedence too
        if self.b.prec < p or (self.b.prec == p and self.op in ("-", "/")):
            sb = f"({sb})"
        return f"{sa}{self.op}{sb}"

    def eval(self, env):
        a, b = self.a.eval(env), self.b.eval(env)
        op = self.op
        if op == "+": return a + b
        if op == "-": return a - b
        if op == "*": return a * b
        if op == "/": return a / b if b != 0 else 0.0
        if op == "<": return 1.0 if a < b else 0.0
        if op == ">": return 1.0 if a > b else 0.0
        if op == "<=": return 1.0 if a <= b else 0.0
        if op == ">=": return 1.0 if a >= b else 0.0
        if op == "==": return 1.0 if abs(a - b) < 1e-9 else 0.0
        if op == "!=": return 0.0 if abs(a - b) < 1e-9 else 1.0
        if op == "&&": return 1.0 if (a and b) else 0.0
        if op == "||": return 1.0 if (a or b) else 0.0
        raise ValueError(op)


class Cond(Expr):
    prec = 1

    def __init__(self, c, a, b):
        self.c, self.a, self.b = lift(c), lift(a), lift(b)

    def molang(self):
        c = self.c.molang()
        if self.c.prec <= 1:
            c = f"({c})"
        a = self.a.molang()
        b = self.b.molang()
        if self.a.prec <= 1:
            a = f"({a})"
        if self.b.prec < 1:
            b = f"({b})"
        return f"{c}?{a}:{b}"

    def eval(self, env):
        return self.a.eval(env) if self.c.eval(env) else self.b.eval(env)


def _bin(op, a, b) -> Expr:
    a, b = lift(a), lift(b)
    # constant folding / identities keep the emitted Molang short
    if isinstance(a, Const) and isinstance(b, Const):
        return Const(Bin(op, a, b).eval({}))
    if op == "*":
        if isinstance(a, Const) and a.v == 0 or isinstance(b, Const) and b.v == 0:
            return Const(0)
        if isinstance(a, Const) and a.v == 1:
            return b
        if isinstance(b, Const) and b.v == 1:
            return a
    if op == "+":
        if isinstance(a, Const) and a.v == 0:
            return b
        if isinstance(b, Const) and b.v == 0:
            return a
    if op == "-" and isinstance(b, Const) and b.v == 0:
        return a
    if op == "/" and isinstance(b, Const) and b.v == 1:
        return a
    return Bin(op, a, b)


def AND(a, b): return Bin("&&", lift(a), lift(b))
def OR(a, b): return Bin("||", lift(a), lift(b))


# ---------------------------------------------------------------- functions

def _ease_in_out_sine(a, b, t):
    t = max(0.0, min(1.0, t))
    return a + (b - a) * (-(math.cos(math.pi * t) - 1) / 2)


def _ease_out_back(a, b, t):
    t = max(0.0, min(1.0, t))
    c1 = 1.70158
    c3 = c1 + 1
    k = 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2
    return a + (b - a) * k


def _ease_out_cubic(a, b, t):
    t = max(0.0, min(1.0, t))
    return a + (b - a) * (1 - (1 - t) ** 3)


def _ease_in_cubic(a, b, t):
    t = max(0.0, min(1.0, t))
    return a + (b - a) * t ** 3


def _ease_in_out_cubic(a, b, t):
    t = max(0.0, min(1.0, t))
    k = 4 * t ** 3 if t < 0.5 else 1 - (-2 * t + 2) ** 3 / 2
    return a + (b - a) * k


FUNCS = {
    "math.sin": lambda x: math.sin(math.radians(x)),
    "math.cos": lambda x: math.cos(math.radians(x)),
    "math.abs": abs,
    "math.min": min,
    "math.max": max,
    "math.clamp": lambda x, a, b: max(a, min(b, x)),
    "math.lerp": lambda a, b, t: a + (b - a) * t,
    "math.pow": lambda a, b: (a ** b) if (a >= 0 or float(b).is_integer()) else 0.0,
    "math.sqrt": lambda x: math.sqrt(max(0.0, x)),
    "math.floor": math.floor,
    "math.mod": lambda a, b: math.fmod(a, b) if b else 0.0,
    "math.exp": math.exp,
    "math.ease_in_out_sine": _ease_in_out_sine,
    "math.ease_out_back": _ease_out_back,
    "math.ease_out_cubic": _ease_out_cubic,
    "math.ease_in_cubic": _ease_in_cubic,
    "math.ease_in_out_cubic": _ease_in_out_cubic,
}


def sin(x): return Call("math.sin", x)
def cos(x): return Call("math.cos", x)
def mabs(x): return Call("math.abs", x)
def mmin(a, b): return Call("math.min", a, b)
def mmax(a, b): return Call("math.max", a, b)
def clamp(x, a, b): return Call("math.clamp", x, a, b)
def lerp(a, b, t): return Call("math.lerp", a, b, t)
def mod(a, b): return Call("math.mod", a, b)
def sqrt(x): return Call("math.sqrt", x)
# Bedrock's easing functions expect a 0..1 progress value; clamp so overshooting time never extrapolates
def _c01(t): return Call("math.clamp", t, 0, 1)
def ease_io(a, b, t): return Call("math.ease_in_out_sine", a, b, _c01(t))
def ease_out_back(a, b, t): return Call("math.ease_out_back", a, b, _c01(t))
def ease_out(a, b, t): return Call("math.ease_out_cubic", a, b, _c01(t))
def ease_in(a, b, t): return Call("math.ease_in_cubic", a, b, _c01(t))
def ease_io3(a, b, t): return Call("math.ease_in_out_cubic", a, b, _c01(t))
def cond(c, a, b): return Cond(c, a, b)


def Q(name: str) -> Ref:
    return Ref("q." + name)


def V(name: str) -> Ref:
    return Ref("v." + name)


def P(name: str) -> Prop:
    return Prop(name)


def to_json_value(x):
    """Numbers stay numbers, expressions become Molang strings."""
    if isinstance(x, Expr):
        if isinstance(x, Const):
            v = x.v
            return int(v) if abs(v - round(v)) < 1e-9 else round(v, 4)
        return x.molang()
    if isinstance(x, float):
        return int(x) if abs(x - round(x)) < 1e-9 else round(x, 4)
    return x


def evaluate(x, env) -> float:
    if isinstance(x, Expr):
        return x.eval(env)
    return float(x)
