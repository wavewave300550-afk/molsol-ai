"""
modelkit - procedural Bedrock geometry + texture toolkit with a software renderer.

A model is described in Python as bones made of cubes. Every cube face is
painted by a procedural "painter" (plus optional decals) into an automatically
packed texture atlas (per-face UV, configurable texel density). The kit emits

  * Bedrock geometry JSON (format 1.16.0, per-face UV, locators),
  * the texture atlas PNG,
  * software-rendered previews (z-buffered, textured, optionally posed by an
    animation sampler) so models and animations can be inspected without the game.

Coordinate conventions are those of Bedrock geometry files:
  units are 1/16 block, +Y is up, the model faces -Z (north),
  -X is the entity's right-hand side.
Rotations [rx, ry, rz] are in degrees, Bedrock style. The right-handed
equivalent (the convention Blockbench uses internally) is obtained by mirroring
X: position (-x, y, z), rotation (-rx, -ry, rz), applied in Z*Y*X matrix order.

Texture alpha: bones rendered with the emissive material treat alpha < 255 as
"glow" (alpha 0 = cut out). Bones mapped to the blend material treat alpha as
opacity. The preview renderer follows the same rules.
"""
from __future__ import annotations

import math
import random
from dataclasses import dataclass, field
from typing import Callable, Dict, List, Optional, Sequence, Tuple

import numpy as np
from PIL import Image, ImageDraw

RGBA = Tuple[int, int, int, int]
FACES = ("north", "south", "east", "west", "up", "down")
TRANSPARENT: RGBA = (0, 0, 0, 0)
GLOW_ALPHA = 4          # alpha written for fully emissive texels


# --------------------------------------------------------------------------- colour helpers

def hx(s: str, a: int = 255) -> RGBA:
    s = s.lstrip("#")
    return (int(s[0:2], 16), int(s[2:4], 16), int(s[4:6], 16), a)


def mix(c1: RGBA, c2: RGBA, t: float) -> RGBA:
    t = max(0.0, min(1.0, t))
    return (int(round(c1[0] * (1 - t) + c2[0] * t)), int(round(c1[1] * (1 - t) + c2[1] * t)),
            int(round(c1[2] * (1 - t) + c2[2] * t)), int(round(c1[3] * (1 - t) + c2[3] * t)))


def shade(c: RGBA, f: float) -> RGBA:
    """f > 0 lightens towards white, f < 0 darkens towards black (alpha kept)."""
    if f >= 0:
        r = mix(c, (255, 255, 255, c[3]), f)
    else:
        r = mix(c, (0, 0, 0, c[3]), -f)
    return (r[0], r[1], r[2], c[3])


def glow(c: RGBA, strength: float = 1.0) -> RGBA:
    """Mark a colour as emissive (strength 1 = full bright)."""
    a = int(round(255 - (255 - GLOW_ALPHA) * max(0.0, min(1.0, strength))))
    return (c[0], c[1], c[2], a)


def with_alpha(c: RGBA, a: int) -> RGBA:
    return (c[0], c[1], c[2], a)


# --------------------------------------------------------------------------- painting context

@dataclass
class FaceCtx:
    """Information handed to painters for every texel of a face."""
    face: str
    x: int
    y: int
    w: int
    h: int
    rng: random.Random
    cube_index: int
    ppu: int

    @property
    def u(self) -> float:
        return (self.x + 0.5) / self.w

    @property
    def v(self) -> float:
        return (self.y + 0.5) / self.h

    @property
    def edge(self) -> bool:
        return self.x == 0 or self.y == 0 or self.x == self.w - 1 or self.y == self.h - 1

    @property
    def side(self) -> bool:
        return self.face in ("north", "south", "east", "west")


Painter = Callable[[FaceCtx], RGBA]


class Canvas:
    """Decal drawing surface for one face (pixel coordinates, origin top-left)."""

    def __init__(self, px, u0: int, v0: int, w: int, h: int):
        self._px, self._u, self._v, self.w, self.h = px, u0, v0, w, h

    def get(self, x: int, y: int) -> RGBA:
        if 0 <= x < self.w and 0 <= y < self.h:
            return self._px[self._u + x, self._v + y]
        return TRANSPARENT

    def set(self, x: int, y: int, col: RGBA) -> None:
        x, y = int(x), int(y)
        if 0 <= x < self.w and 0 <= y < self.h:
            self._px[self._u + x, self._v + y] = col

    def rect(self, x: int, y: int, w: int, h: int, col: RGBA) -> None:
        for yy in range(int(y), int(y + h)):
            for xx in range(int(x), int(x + w)):
                self.set(xx, yy, col)

    def frame(self, x: int, y: int, w: int, h: int, col: RGBA) -> None:
        for xx in range(int(x), int(x + w)):
            self.set(xx, y, col)
            self.set(xx, y + h - 1, col)
        for yy in range(int(y), int(y + h)):
            self.set(x, yy, col)
            self.set(x + w - 1, yy, col)

    def hline(self, x0: int, x1: int, y: int, col: RGBA) -> None:
        for xx in range(int(min(x0, x1)), int(max(x0, x1)) + 1):
            self.set(xx, y, col)

    def vline(self, x: int, y0: int, y1: int, col: RGBA) -> None:
        for yy in range(int(min(y0, y1)), int(max(y0, y1)) + 1):
            self.set(x, yy, col)

    def line(self, x0: float, y0: float, x1: float, y1: float, col: RGBA) -> None:
        n = int(max(abs(x1 - x0), abs(y1 - y0))) + 1
        for i in range(n + 1):
            t = i / max(1, n)
            self.set(int(round(x0 + (x1 - x0) * t)), int(round(y0 + (y1 - y0) * t)), col)

    def disc(self, cx: float, cy: float, r: float, col: RGBA) -> None:
        for yy in range(int(cy - r - 1), int(cy + r + 2)):
            for xx in range(int(cx - r - 1), int(cx + r + 2)):
                if (xx + 0.5 - cx) ** 2 + (yy + 0.5 - cy) ** 2 <= r * r:
                    self.set(xx, yy, col)

    def ring(self, cx: float, cy: float, r0: float, r1: float, col: RGBA) -> None:
        for yy in range(int(cy - r1 - 1), int(cy + r1 + 2)):
            for xx in range(int(cx - r1 - 1), int(cx + r1 + 2)):
                d = (xx + 0.5 - cx) ** 2 + (yy + 0.5 - cy) ** 2
                if r0 * r0 <= d <= r1 * r1:
                    self.set(xx, yy, col)

    def tint(self, x: int, y: int, f: float) -> None:
        if 0 <= x < self.w and 0 <= y < self.h:
            self.set(x, y, shade(self.get(x, y), f))


Decal = Callable[[Canvas], None]


# --------------------------------------------------------------------------- model description

@dataclass
class Cube:
    origin: Tuple[float, float, float]
    size: Tuple[float, float, float]
    mat: Painter
    inflate: float = 0.0
    pivot: Optional[Tuple[float, float, float]] = None
    rotation: Optional[Tuple[float, float, float]] = None
    decals: Dict[str, Decal] = field(default_factory=dict)
    faces: Optional[Tuple[str, ...]] = None       # restrict emitted faces
    face_mats: Dict[str, Painter] = field(default_factory=dict)
    ppu: Optional[int] = None                     # texel density override


@dataclass
class Bone:
    name: str
    pivot: Tuple[float, float, float]
    parent: Optional[str] = None
    rotation: Optional[Tuple[float, float, float]] = None
    cubes: List[Cube] = field(default_factory=list)
    locators: Dict[str, Tuple[float, float, float]] = field(default_factory=dict)
    material: str = "main"                        # preview/render-controller material slot

    def add(self, origin, size, mat, **kw) -> Cube:
        c = Cube(tuple(origin), tuple(size), mat, **kw)
        self.cubes.append(c)
        return c

    def locator(self, name: str, pos) -> "Bone":
        self.locators[name] = tuple(pos)
        return self


class Model:
    def __init__(self, identifier: str, seed: int = 1, ppu: int = 2):
        self.identifier = identifier
        self.bones: List[Bone] = []
        self.seed = seed
        self.ppu = ppu
        self.texture: Optional[Image.Image] = None
        self.uv: Dict[Tuple[int, int, str], Tuple[int, int, int, int]] = {}

    # ---------------------------------------------------------------- structure
    def bone(self, name, pivot, parent=None, rotation=None, material="main") -> Bone:
        if any(b.name == name for b in self.bones):
            raise ValueError(f"duplicate bone {name}")
        if parent is not None and not any(b.name == parent for b in self.bones):
            raise ValueError(f"bone {name}: unknown parent {parent}")
        b = Bone(name, tuple(pivot), parent, tuple(rotation) if rotation else None, material=material)
        self.bones.append(b)
        return b

    def get(self, name) -> Bone:
        for b in self.bones:
            if b.name == name:
                return b
        raise KeyError(name)

    def bone_names(self) -> List[str]:
        return [b.name for b in self.bones]

    # ---------------------------------------------------------------- packing
    @staticmethod
    def face_dims(c: Cube, face: str) -> Tuple[float, float]:
        sx, sy, sz = c.size
        if face in ("north", "south"):
            return sx, sy
        if face in ("east", "west"):
            return sz, sy
        return sx, sz

    def _visible_faces(self, c: Cube):
        for face in FACES:
            if c.faces is not None and face not in c.faces:
                continue
            w, h = self.face_dims(c, face)
            if w <= 0 or h <= 0:
                continue
            yield face, w, h

    def pack(self) -> Tuple[int, int]:
        items = []
        for bi, b in enumerate(self.bones):
            for ci, c in enumerate(b.cubes):
                ppu = c.ppu or self.ppu
                for face, w, h in self._visible_faces(c):
                    tw = max(1, int(math.ceil(w * ppu - 1e-6)))
                    th = max(1, int(math.ceil(h * ppu - 1e-6)))
                    items.append(((bi, ci, face), tw, th))
        items.sort(key=lambda it: (-it[2], -it[1]))
        area = sum(w * h for _, w, h in items)
        for W in (64, 128, 256, 512, 1024):
            if W * W < area * 0.55:
                continue
            placed = {}
            x = y = row_h = 0
            ok = True
            for key, w, h in items:
                if w > W:
                    ok = False
                    break
                if x + w > W:
                    x, y = 0, y + row_h
                    row_h = 0
                placed[key] = (x, y, w, h)
                x += w
                row_h = max(row_h, h)
            total_h = y + row_h
            if not ok:
                continue
            H = 16
            while H < total_h:
                H *= 2
            if H <= W:
                self.uv = placed
                return W, H
        raise RuntimeError(f"cannot pack {self.identifier}")

    # ---------------------------------------------------------------- painting
    def paint(self) -> Image.Image:
        W, H = self.pack()
        img = Image.new("RGBA", (W, H), TRANSPARENT)
        px = img.load()
        rng = random.Random(self.seed)
        for (bi, ci, face), (u, v, w, h) in self.uv.items():
            c = self.bones[bi].cubes[ci]
            painter = c.face_mats.get(face, c.mat)
            ppu = c.ppu or self.ppu
            for yy in range(h):
                for xx in range(w):
                    px[u + xx, v + yy] = painter(FaceCtx(face, xx, yy, w, h, rng, bi * 31 + ci, ppu))
            dec = c.decals.get(face)
            if dec:
                dec(Canvas(px, u, v, w, h))
        self.texture = img
        return img

    # ---------------------------------------------------------------- export
    def geometry_json(self, bounds_w: float = 4, bounds_h: float = 4, offset_y: float = 1.25) -> dict:
        if self.texture is None:
            self.paint()
        W, H = self.texture.size
        bones = []
        for bi, b in enumerate(self.bones):
            jb = {"name": b.name, "pivot": [round(v, 4) for v in b.pivot]}
            if b.parent:
                jb["parent"] = b.parent
            if b.rotation:
                jb["rotation"] = list(b.rotation)
            cubes = []
            for ci, c in enumerate(b.cubes):
                jc = {"origin": [round(v, 4) for v in c.origin], "size": [round(v, 4) for v in c.size]}
                if c.inflate:
                    jc["inflate"] = c.inflate
                if c.rotation:
                    jc["pivot"] = [round(v, 4) for v in (c.pivot or c.origin)]
                    jc["rotation"] = list(c.rotation)
                uv = {}
                for face in FACES:
                    key = (bi, ci, face)
                    if key in self.uv:
                        u, v, w, h = self.uv[key]
                        if face == "down":
                            uv[face] = {"uv": [u + w, v + h], "uv_size": [-w, -h]}
                        else:
                            uv[face] = {"uv": [u, v], "uv_size": [w, h]}
                jc["uv"] = uv
                cubes.append(jc)
            if cubes:
                jb["cubes"] = cubes
            if b.locators:
                jb["locators"] = {k: [round(x, 4) for x in v] for k, v in b.locators.items()}
            bones.append(jb)
        return {
            "format_version": "1.16.0",
            "minecraft:geometry": [{
                "description": {
                    "identifier": self.identifier,
                    "texture_width": W,
                    "texture_height": H,
                    "visible_bounds_width": bounds_w,
                    "visible_bounds_height": bounds_h,
                    "visible_bounds_offset": [0, offset_y, 0],
                },
                "bones": bones,
            }],
        }

    def stats(self) -> dict:
        return {"bones": len(self.bones), "cubes": sum(len(b.cubes) for b in self.bones),
                "texture": self.texture.size if self.texture else None}


# --------------------------------------------------------------------------- transforms (right-handed space)

def _euler(rot) -> np.ndarray:
    """Bedrock [rx, ry, rz] degrees -> 3x3 matrix in the mirrored right-handed space."""
    rx, ry, rz = math.radians(-rot[0]), math.radians(-rot[1]), math.radians(rot[2])
    cx, sx, cy, sy, cz, sz = math.cos(rx), math.sin(rx), math.cos(ry), math.sin(ry), math.cos(rz), math.sin(rz)
    Rx = np.array(((1, 0, 0), (0, cx, -sx), (0, sx, cx)))
    Ry = np.array(((cy, 0, sy), (0, 1, 0), (-sy, 0, cy)))
    Rz = np.array(((cz, -sz, 0), (sz, cz, 0), (0, 0, 1)))
    return Rz @ Ry @ Rx


def _affine(R: np.ndarray, pivot, translate=(0, 0, 0), scale=(1, 1, 1)) -> np.ndarray:
    """4x4: p -> pivot + translate + R * S * (p - pivot)   (all right-handed)."""
    M = np.eye(4)
    RS = R @ np.diag(scale)
    M[:3, :3] = RS
    piv = np.array(pivot, dtype=float)
    M[:3, 3] = piv + np.array(translate, dtype=float) - RS @ piv
    return M


def _rh(p):
    return (-p[0], p[1], p[2])


Pose = Dict[str, Dict[str, Sequence[float]]]   # bone -> {"rotation": [..], "position": [..], "scale": [..]}


def bone_matrices(model: Model, pose: Optional[Pose] = None) -> Dict[str, np.ndarray]:
    """World matrix (right-handed space) for every bone, with an optional animation pose applied."""
    pose = pose or {}
    out: Dict[str, np.ndarray] = {}
    byname = {b.name: b for b in model.bones}

    def solve(b: Bone) -> np.ndarray:
        if b.name in out:
            return out[b.name]
        p = pose.get(b.name, {})
        rot = [(b.rotation[i] if b.rotation else 0) + (p.get("rotation", (0, 0, 0))[i]) for i in range(3)]
        pos = p.get("position", (0, 0, 0))
        scl = p.get("scale", (1, 1, 1))
        if isinstance(scl, (int, float)):
            scl = (scl, scl, scl)
        local = _affine(_euler(rot), _rh(b.pivot), (-pos[0], pos[1], pos[2]), scl)
        M = (solve(byname[b.parent]) @ local) if b.parent else local
        out[b.name] = M
        return M

    for b in model.bones:
        solve(b)
    return out


def locator_world(model: Model, name: str, pose: Optional[Pose] = None) -> Tuple[float, float, float]:
    """Position of a locator in Bedrock model space (X un-mirrored) for a given pose."""
    mats = bone_matrices(model, pose)
    for b in model.bones:
        if name in b.locators:
            p = mats[b.name] @ np.array([*_rh(b.locators[name]), 1.0])
            return (-p[0], p[1], p[2])
    raise KeyError(name)


# --------------------------------------------------------------------------- preview renderer

def _face_corners(c: Cube, face: str):
    """Corners (top-left, top-right, bottom-left) in Bedrock model space, matching Bedrock per-face UV."""
    (ox, oy, oz), (sx, sy, sz), i = c.origin, c.size, c.inflate
    x0, y0, z0 = ox - i, oy - i, oz - i
    x1, y1, z1 = ox + sx + i, oy + sy + i, oz + sz + i
    if face == "north":
        return (x0, y1, z0), (x1, y1, z0), (x0, y0, z0)
    if face == "south":
        return (x1, y1, z1), (x0, y1, z1), (x1, y0, z1)
    if face == "east":    # entity's right-hand side (-X in file space)
        return (x0, y1, z1), (x0, y1, z0), (x0, y0, z1)
    if face == "west":
        return (x1, y1, z0), (x1, y1, z1), (x1, y0, z0)
    if face == "up":
        return (x0, y1, z1), (x1, y1, z1), (x0, y1, z0)
    return (x0, y0, z0), (x1, y0, z0), (x0, y0, z1)


_FACE_NORMAL = {"north": (0, 0, -1), "south": (0, 0, 1), "east": (-1, 0, 0), "west": (1, 0, 0),
                "up": (0, 1, 0), "down": (0, -1, 0)}


def render(model: Model, pose: Optional[Pose] = None, yaw: float = 30, pitch: float = 12, size: int = 512,
           bg=(34, 38, 52), hidden: Optional[Callable[[str], bool]] = None, zoom: Optional[float] = None,
           center: Optional[Tuple[float, float]] = None, ss: int = 2, light=(0.35, 0.8, -0.5),
           alpha: bool = False) -> Image.Image:
    """Software-render the model. yaw 0 looks at the model's front; positive yaw orbits to its left side.
    With alpha=True the result is RGBA and everything the model does not cover is transparent."""
    if model.texture is None:
        model.paint()
    tex = np.asarray(model.texture, dtype=np.float32)
    mats = bone_matrices(model, pose)
    byname = {b.name: b for b in model.bones}

    def is_hidden(b: Bone) -> bool:
        while b is not None:
            if hidden and hidden(b.name):
                return True
            b = byname.get(b.parent) if b.parent else None
        return False

    cy_, sy_ = math.cos(math.radians(yaw)), math.sin(math.radians(yaw))
    cp, sp = math.cos(math.radians(pitch)), math.sin(math.radians(pitch))
    # camera basis in right-handed space; camera sits in front (-Z) of the model.
    V = np.array(((cy_, 0, -sy_), (0, 1, 0), (sy_, 0, cy_)))            # yaw about Y
    P = np.array(((1, 0, 0), (0, cp, sp), (0, -sp, cp)))                 # pitch
    VP = P @ V
    L = np.array(light, dtype=float)
    L = L / np.linalg.norm(L)

    quads = []
    for bi, b in enumerate(model.bones):
        if not b.cubes or is_hidden(b):
            continue
        M = mats[b.name]
        for ci, c in enumerate(b.cubes):
            if c.rotation:
                M2 = M @ _affine(_euler(c.rotation), _rh(c.pivot or c.origin))
            else:
                M2 = M
            for face in FACES:
                key = (bi, ci, face)
                if key not in model.uv:
                    continue
                u, v, w, h = model.uv[key]
                tl, tr, bl = (np.array([*_rh(p), 1.0]) for p in _face_corners(c, face))
                tl, tr, bl = (M2 @ tl)[:3], (M2 @ tr)[:3], (M2 @ bl)[:3]
                n = np.cross(tr - tl, bl - tl)
                ln = np.linalg.norm(n)
                if ln < 1e-9:
                    continue
                n = n / ln
                # orient the normal away from the cube centre
                centre = (M2 @ np.array([*_rh((c.origin[0] + c.size[0] / 2, c.origin[1] + c.size[1] / 2,
                                               c.origin[2] + c.size[2] / 2)), 1.0]))[:3]
                if np.dot(n, (tl + tr + bl) / 3 - centre) < 0:
                    n = -n
                n_cam = VP @ n
                if n_cam[2] >= 0:          # facing away from the camera
                    continue
                quads.append((VP @ tl, VP @ tr, VP @ bl, (u, v, w, h), n_cam, b.material, n[1] < -0.5))
    S = size * ss
    img = np.zeros((S, S, 3), dtype=np.float32)
    img[:, :] = bg
    if not quads:
        return Image.fromarray(img.astype(np.uint8))
    pts = np.array([p for q in quads for p in (q[0], q[1], q[2], q[1] + q[2] - q[0])])
    if center is None or zoom is None:
        minx, maxx, miny, maxy = pts[:, 0].min(), pts[:, 0].max(), pts[:, 1].min(), pts[:, 1].max()
        span = max(maxx - minx, maxy - miny) * 1.1 or 1.0
        cxm, cym = (minx + maxx) / 2, (miny + maxy) / 2
        scale = S / span
    if center is not None:
        cxm, cym = center
    if zoom is not None:
        scale = zoom * ss
    zbuf = np.full((S, S), np.inf, dtype=np.float32)
    blend_layers = []

    def raster(q, into_img, into_z, write_z=True, alpha_blend=False):
        tl, tr, bl, (u0, v0, w, h), n, material, is_down = q
        # screen coordinates: camera looks along +Z_cam; screen x to the right is -x_cam (viewer faces the model)
        def scr(p):
            return np.array(((-(p[0] - cxm)) * scale + S / 2, S / 2 - (p[1] - cym) * scale, p[2]))
        a, b_, c_ = scr(tl), scr(tr), scr(bl)
        d = b_ + c_ - a
        xs = [a[0], b_[0], c_[0], d[0]]
        ys = [a[1], b_[1], c_[1], d[1]]
        x0, x1 = max(0, int(math.floor(min(xs)))), min(S - 1, int(math.ceil(max(xs))))
        y0, y1 = max(0, int(math.floor(min(ys)))), min(S - 1, int(math.ceil(max(ys))))
        if x1 < x0 or y1 < y0:
            return
        e1 = b_[:2] - a[:2]
        e2 = c_[:2] - a[:2]
        det = e1[0] * e2[1] - e1[1] * e2[0]
        if abs(det) < 1e-9:
            return
        gx, gy = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
        px_, py_ = gx - a[0], gy - a[1]
        s = (px_ * e2[1] - py_ * e2[0]) / det
        t = (e1[0] * py_ - e1[1] * px_) / det
        inside = (s >= 0) & (s <= 1) & (t >= 0) & (t <= 1)
        if not inside.any():
            return
        z = a[2] + s * (b_[2] - a[2]) + t * (c_[2] - a[2])
        tu = np.clip((u0 + s * w).astype(np.int32), u0, u0 + w - 1)
        tv = np.clip((v0 + t * h).astype(np.int32), v0, v0 + h - 1)
        texel = tex[tv, tu]
        alpha = texel[..., 3]
        lam = 0.55 + 0.45 * max(0.0, float(np.dot(n, L)))
        if is_down:
            lam *= 0.8
        sub_z = into_z[y0:y1 + 1, x0:x1 + 1]
        sub = into_img[y0:y1 + 1, x0:x1 + 1]
        if alpha_blend:
            m = inside & (alpha > 2) & (z < sub_z)
            a_ = (alpha / 255.0)[..., None]
            col = texel[..., :3] * lam
            sub[m] = (sub * (1 - a_) + col * a_)[m]
        else:
            m = inside & (alpha > 0) & (z < sub_z)
            emis = (1.0 - alpha / 255.0)[..., None]            # 1 = fully emissive
            col = texel[..., :3] * (lam * (1 - emis) + emis)
            sub[m] = col[m]
            if write_z:
                sub_z[m] = z[m]

    for q in quads:
        if q[5] == "main":
            raster(q, img, zbuf)
        else:
            blend_layers.append(q)
    # translucent parts: far to near
    blend_layers.sort(key=lambda q: -float((q[0][2] + q[1][2] + q[2][2]) / 3))
    for q in blend_layers:
        raster(q, img, zbuf, write_z=False, alpha_blend=True)
    out = Image.fromarray(np.clip(img, 0, 255).astype(np.uint8))
    if alpha:
        mask = Image.fromarray((np.isfinite(zbuf) * 255).astype(np.uint8))
        out = out.convert("RGBA")
        out.putalpha(mask)
    if ss > 1:
        out = out.resize((size, size), Image.LANCZOS)
    return out


def contact_sheet(images: List[Image.Image], cols: int, labels: Optional[List[str]] = None,
                  bg=(24, 27, 38)) -> Image.Image:
    w, h = images[0].size
    rows = (len(images) + cols - 1) // cols
    sheet = Image.new("RGB", (cols * w, rows * h), bg)
    dr = ImageDraw.Draw(sheet)
    for i, im in enumerate(images):
        x, y = (i % cols) * w, (i // cols) * h
        sheet.paste(im, (x, y))
        if labels and i < len(labels):
            dr.text((x + 6, y + 4), labels[i], fill=(235, 235, 245))
    return sheet
