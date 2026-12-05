"""
Rig / geometry / texture-atlas builder for Bedrock entity models.

A Rig is a bone hierarchy whose cubes are assigned to render *layers*
("body", "glow", "aura", ...). Every layer is exported as its own geometry that
repeats the complete bone hierarchy (empty bones where the layer has no cubes),
exactly like vanilla does for the breeze's eyes / wind geometries, so one set of
animations drives every layer.

Faces are packed into a per-layer atlas at a chosen texel density (pixels per
model unit). Painters are numpy functions that receive a FaceInfo describing
every texel of a face (its normalised UV and its rest-pose model-space position)
and return an RGBA float image, which lets patterns flow continuously across
neighbouring cubes (scales running down the dragon's body, veins through rock).

Bedrock conventions used throughout: units are 1/16 block, the model's front
faces -Z, the model's -X side is the creature's right-hand side.
"""
from __future__ import annotations

import math
from dataclasses import dataclass, field
from typing import Callable, Dict, List, Optional, Sequence, Tuple

import numpy as np
from PIL import Image

FACES = ("north", "south", "east", "west", "up", "down")
Vec3 = Tuple[float, float, float]


@dataclass
class FaceInfo:
    face: str
    w: int                 # pixels
    h: int
    U: np.ndarray          # (h, w) 0..1, left -> right as seen from outside
    V: np.ndarray          # (h, w) 0..1, top -> bottom
    X: np.ndarray          # rest-pose model-space position of each texel
    Y: np.ndarray
    Z: np.ndarray
    normal: Vec3           # outward normal in cube space
    size_units: Tuple[float, float]
    cube: "Cube"
    bone: "Bone"
    rng: np.random.Generator
    ppu: float

    @property
    def shape(self):
        return (self.h, self.w)


Painter = Callable[[FaceInfo], np.ndarray]


@dataclass
class Cube:
    origin: Vec3
    size: Vec3
    paint: Painter
    layer: str = "body"
    inflate: float = 0.0
    pivot: Optional[Vec3] = None
    rotation: Optional[Vec3] = None
    faces: Optional[Sequence[str]] = None        # restrict exported faces
    face_paint: Dict[str, Painter] = field(default_factory=dict)
    ppu: Optional[float] = None                  # texel density override
    tag: str = ""
    mirror_u: bool = False                       # mirror texture horizontally


@dataclass
class Bone:
    name: str
    pivot: Vec3
    parent: Optional[str] = None
    rotation: Optional[Vec3] = None
    cubes: List[Cube] = field(default_factory=list)
    locators: Dict[str, Vec3] = field(default_factory=dict)
    tag: str = ""

    def cube(self, origin, size, paint, **kw) -> Cube:
        c = Cube(tuple(float(v) for v in origin), tuple(float(v) for v in size), paint, **kw)
        self.cubes.append(c)
        return c


class Rig:
    def __init__(self, name: str, seed: int = 7):
        self.name = name                    # e.g. "mythos.long"
        self.bones: List[Bone] = []
        self._by: Dict[str, Bone] = {}
        self.seed = seed
        self.layer_ppu: Dict[str, float] = {}
        self.bounds = (8.0, 6.0, (0.0, 1.0, 0.0))     # visible bounds width/height/offset
        self.built: Dict[str, dict] = {}

    # ---------------------------------------------------------------- building
    def bone(self, name, pivot, parent=None, rotation=None, tag="") -> Bone:
        if name in self._by:
            raise ValueError(f"duplicate bone {name}")
        if parent is not None and parent not in self._by:
            raise ValueError(f"bone {name}: unknown parent {parent}")
        b = Bone(name, tuple(float(v) for v in pivot), parent,
                 tuple(float(v) for v in rotation) if rotation else None, tag=tag)
        self.bones.append(b)
        self._by[name] = b
        return b

    def __getitem__(self, name) -> Bone:
        return self._by[name]

    def __contains__(self, name):
        return name in self._by

    def layers(self) -> List[str]:
        out = []
        for b in self.bones:
            for c in b.cubes:
                if c.layer not in out:
                    out.append(c.layer)
        return out

    # ---------------------------------------------------------------- faces
    @staticmethod
    def face_dims(c: Cube, face: str) -> Tuple[float, float]:
        sx, sy, sz = c.size
        if face in ("north", "south"):
            return sx, sy
        if face in ("east", "west"):
            return sz, sy
        return sx, sz

    def _faces(self, c: Cube):
        for face in FACES:
            if c.faces is not None and face not in c.faces:
                continue
            w, h = self.face_dims(c, face)
            if w <= 1e-6 or h <= 1e-6:
                continue
            yield face, w, h

    @staticmethod
    def face_corners(c: Cube, face: str):
        """(top-left, top-right, bottom-left) corners of a face in cube space.

        Orientation follows Blockbench's Bedrock convention, as seen from
        outside the cube; the 'east' face lies on the -X side.
        """
        (ox, oy, oz), (sx, sy, sz), i = c.origin, c.size, c.inflate
        x0, y0, z0 = ox - i, oy - i, oz - i
        x1, y1, z1 = ox + sx + i, oy + sy + i, oz + sz + i
        if face == "north":
            return (x0, y1, z0), (x1, y1, z0), (x0, y0, z0)
        if face == "south":
            return (x1, y1, z1), (x0, y1, z1), (x1, y0, z1)
        if face == "east":
            return (x0, y1, z1), (x0, y1, z0), (x0, y0, z1)
        if face == "west":
            return (x1, y1, z0), (x1, y1, z1), (x1, y0, z0)
        if face == "up":
            return (x1, y1, z0), (x0, y1, z0), (x1, y1, z1)
        # down
        return (x1, y0, z1), (x0, y0, z1), (x1, y0, z0)

    @staticmethod
    def face_normal(face):
        return {"north": (0, 0, -1), "south": (0, 0, 1), "east": (-1, 0, 0), "west": (1, 0, 0),
                "up": (0, 1, 0), "down": (0, -1, 0)}[face]

    # ---------------------------------------------------------------- packing
    def _pack(self, items, max_w=2048):
        items = sorted(items, key=lambda it: (-it[2], -it[1]))
        area = sum(w * h for _, w, h in items)
        for W in (64, 128, 256, 512, 1024, 2048, 4096):
            if W > max_w * 2:
                break
            if W * W * 2 < area * 1.08:
                continue
            placed = {}
            x = y = row_h = 0
            ok = True
            for key, w, h in items:
                if w > W:
                    ok = False
                    break
                if x + w > W:
                    x, y, row_h = 0, y + row_h, 0
                placed[key] = (x, y, w, h)
                x += w
                row_h = max(row_h, h)
            if not ok:
                continue
            total = y + row_h
            H = 16
            while H < total:
                H *= 2
            if H <= W * 2:
                return W, H, placed
        raise RuntimeError(f"{self.name}: cannot pack {len(items)} faces ({area} px)")

    # ---------------------------------------------------------------- layer build
    def build_layer(self, layer: str, ppu: Optional[float] = None) -> dict:
        ppu = ppu or self.layer_ppu.get(layer, 2.0)
        items = []
        for bi, b in enumerate(self.bones):
            for ci, c in enumerate(b.cubes):
                if c.layer != layer:
                    continue
                d = c.ppu or ppu
                for face, w, h in self._faces(c):
                    pw = max(1, int(math.ceil(w * d - 1e-6)))
                    ph = max(1, int(math.ceil(h * d - 1e-6)))
                    items.append(((bi, ci, face), pw, ph))
        if not items:
            raise ValueError(f"layer {layer} has no faces")
        W, H, placed = self._pack(items)
        img = np.zeros((H, W, 4), dtype=np.float32)
        for (bi, ci, face), (u, v, w, h) in placed.items():
            b = self.bones[bi]
            c = b.cubes[ci]
            fi = self._face_info(b, c, face, w, h, bi * 1009 + ci * 31 + FACES.index(face))
            painter = c.face_paint.get(face, c.paint)
            px = painter(fi)
            px = np.asarray(px, dtype=np.float32)
            if px.shape != (h, w, 4):
                raise ValueError(f"painter for {b.name}/{face} returned {px.shape}, expected {(h, w, 4)}")
            if c.mirror_u:
                px = px[:, ::-1]
            img[v:v + h, u:u + w] = px
        img8 = (np.clip(img, 0, 1) * 255 + 0.5).astype(np.uint8)
        tex = Image.fromarray(img8, "RGBA")
        geo = self._geometry_json(layer, W, H, placed)
        out = {"layer": layer, "texture": tex, "geometry": geo, "uv": placed, "size": (W, H), "ppu": ppu}
        self.built[layer] = out
        return out

    def _face_info(self, b: Bone, c: Cube, face: str, w: int, h: int, seed: int) -> FaceInfo:
        tl, tr, bl = (np.array(p, dtype=np.float32) for p in self.face_corners(c, face))
        uu = (np.arange(w, dtype=np.float32) + 0.5) / w
        vv = (np.arange(h, dtype=np.float32) + 0.5) / h
        U, V = np.meshgrid(uu, vv)
        P = tl[None, None, :] + U[..., None] * (tr - tl)[None, None, :] + V[..., None] * (bl - tl)[None, None, :]
        fw, fh = self.face_dims(c, face)
        return FaceInfo(face, w, h, U, V, P[..., 0], P[..., 1], P[..., 2], self.face_normal(face),
                        (fw, fh), c, b, np.random.default_rng(self.seed * 7919 + seed), w / max(fw, 1e-6))

    def _geometry_json(self, layer, W, H, placed) -> dict:
        bones = []
        for bi, b in enumerate(self.bones):
            jb = {"name": b.name, "pivot": [_r(v) for v in b.pivot]}
            if b.parent:
                jb["parent"] = b.parent
            if b.rotation and any(abs(r) > 1e-9 for r in b.rotation):
                jb["rotation"] = [_r(v) for v in b.rotation]
            cubes = []
            for ci, c in enumerate(b.cubes):
                if c.layer != layer:
                    continue
                jc = {"origin": [_r(v) for v in c.origin], "size": [_r(v) for v in c.size]}
                if c.inflate:
                    jc["inflate"] = _r(c.inflate)
                if c.rotation and any(abs(r) > 1e-9 for r in c.rotation):
                    jc["pivot"] = [_r(v) for v in (c.pivot or c.origin)]
                    jc["rotation"] = [_r(v) for v in c.rotation]
                uv = {}
                for face in FACES:
                    key = (bi, ci, face)
                    if key not in placed:
                        continue
                    u, v, w, h = placed[key]
                    if face in ("up", "down"):
                        # Bedrock samples up/down faces mirrored; flip so painters stay WYSIWYG
                        uv[face] = {"uv": [u + w, v + h], "uv_size": [-w, -h]}
                    else:
                        uv[face] = {"uv": [u, v], "uv_size": [w, h]}
                jc["uv"] = uv
                cubes.append(jc)
            if cubes:
                jb["cubes"] = cubes
            if b.locators and layer == "body":
                jb["locators"] = {k: [_r(x) for x in p] for k, p in b.locators.items()}
            bones.append(jb)
        bw, bh, off = self.bounds
        ident = f"geometry.{self.name}" if layer == "body" else f"geometry.{self.name}_{layer}"
        return {
            "format_version": "1.16.0",
            "minecraft:geometry": [{
                "description": {
                    "identifier": ident,
                    "texture_width": W,
                    "texture_height": H,
                    "visible_bounds_width": bw,
                    "visible_bounds_height": bh,
                    "visible_bounds_offset": [_r(v) for v in off],
                },
                "bones": bones,
            }],
        }

    def stats(self) -> dict:
        per = {}
        for b in self.bones:
            for c in b.cubes:
                per[c.layer] = per.get(c.layer, 0) + 1
        return {"bones": len(self.bones), "cubes": per,
                "textures": {k: v["size"] for k, v in self.built.items()}}


def _r(v: float):
    v = float(v)
    if abs(v - round(v)) < 1e-6:
        return int(round(v))
    return round(v, 4)
