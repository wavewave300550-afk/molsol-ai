"""
Software renderer for previews of Bedrock models (numpy, z-buffered).

Works in Blockbench display space: Bedrock geometry X is mirrored (x_bb = -x),
bone/cube rotations [rx, ry, rz] become (-rx, -ry, rz) applied X, then Y, then Z
(Euler order ZYX), animation positions are mirrored the same way. The model's
front faces -Z.

Each face is rasterised with per-pixel ray/plane intersection, which supports a
perspective camera, and the texel is fetched with the same face orientation the
atlas painter used, so previews show what the packed texture really maps to.

Layers can be rendered 'lit' (alpha-tested, Lambert lighting), 'unlit'
(alpha-tested, full bright: render controllers with ignore_lighting) or 'blend'
(alpha blended after the opaque pass, back faces culled).
"""
from __future__ import annotations

import math
from dataclasses import dataclass, field
from typing import Dict, List, Optional, Sequence, Tuple

import numpy as np
from PIL import Image

from .geo import FACES, Rig


# ------------------------------------------------------------------ matrices

def rot_x(a):
    c, s = math.cos(a), math.sin(a)
    return np.array([[1, 0, 0, 0], [0, c, -s, 0], [0, s, c, 0], [0, 0, 0, 1]], dtype=np.float64)


def rot_y(a):
    c, s = math.cos(a), math.sin(a)
    return np.array([[c, 0, s, 0], [0, 1, 0, 0], [-s, 0, c, 0], [0, 0, 0, 1]], dtype=np.float64)


def rot_z(a):
    c, s = math.cos(a), math.sin(a)
    return np.array([[c, -s, 0, 0], [s, c, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]], dtype=np.float64)


def trans(x, y, z):
    m = np.eye(4)
    m[:3, 3] = (x, y, z)
    return m


def scale_m(sx, sy, sz):
    return np.diag([sx, sy, sz, 1.0])


def bedrock_rot(rx, ry, rz):
    """Bedrock euler (degrees) -> matrix in Blockbench display space."""
    return rot_z(math.radians(rz)) @ rot_y(math.radians(-ry)) @ rot_x(math.radians(-rx))


def mirror(p):
    return (-p[0], p[1], p[2])


# ------------------------------------------------------------------ posing

Pose = Dict[str, Dict[str, Tuple[float, float, float]]]   # bone -> {rotation, position, scale}


def bone_matrices(rig: Rig, pose: Optional[Pose] = None) -> Dict[str, np.ndarray]:
    pose = pose or {}
    out: Dict[str, np.ndarray] = {}
    for b in rig.bones:                       # parents are always declared first
        p = mirror(b.pivot)
        ch = pose.get(b.name, {})
        rest = b.rotation or (0, 0, 0)
        ar = ch.get("rotation", (0, 0, 0))
        ap = ch.get("position", (0, 0, 0))
        sc = ch.get("scale", (1, 1, 1))
        if isinstance(sc, (int, float)):
            sc = (sc, sc, sc)
        local = (trans(p[0] - ap[0], p[1] + ap[1], p[2] + ap[2])
                 @ bedrock_rot(rest[0] + ar[0], rest[1] + ar[1], rest[2] + ar[2])
                 @ scale_m(*sc)
                 @ trans(-p[0], -p[1], -p[2]))
        parent = out.get(b.parent) if b.parent else None
        out[b.name] = local if parent is None else parent @ local
    return out


@dataclass
class Instance:
    rig: Rig
    pose: Optional[Pose] = None
    position: Tuple[float, float, float] = (0, 0, 0)     # blocks, world space (x east, y up, z south)
    yaw: float = 0.0                                     # degrees, like entity yaw (0 = facing south)
    scale: float = 1.0
    layers: Dict[str, str] = field(default_factory=lambda: {"body": "lit"})
    tint: Dict[str, Tuple[float, float, float, float]] = field(default_factory=dict)

    def world_matrix(self):
        # entities face +Z (south) at yaw 0 while models face -Z: rotate 180 + yaw
        return (trans(self.position[0] * 16, self.position[1] * 16, self.position[2] * 16)
                @ rot_y(math.radians(-(self.yaw + 180)))
                @ scale_m(self.scale, self.scale, self.scale))


@dataclass
class Camera:
    target: Tuple[float, float, float] = (0, 1, 0)      # blocks
    yaw: float = 35.0                                    # degrees around Y; 0 = looking from -Z (north) toward +Z
    pitch: float = 20.0                                  # degrees, positive looks down
    distance: float = 12.0                               # blocks
    fov: float = 50.0                                    # degrees; 0 = orthographic
    ortho_span: float = 8.0                              # blocks visible vertically in orthographic mode
    width: int = 640
    height: int = 480


def _camera_basis(cam: Camera):
    yaw, pitch = math.radians(cam.yaw), math.radians(cam.pitch)
    # forward direction (from camera to target)
    fwd = np.array([math.sin(yaw) * math.cos(pitch), -math.sin(pitch), math.cos(yaw) * math.cos(pitch)])
    up_w = np.array([0.0, 1.0, 0.0])
    right = np.cross(fwd, up_w)
    right /= np.linalg.norm(right)
    up = np.cross(right, fwd)
    tgt = np.array(cam.target, dtype=np.float64) * 16
    eye = tgt - fwd * cam.distance * 16
    return eye, fwd, right, up


def render(instances: Sequence[Instance], textures: Dict[Tuple[int, str], Image.Image], cam: Camera,
           bg_top=(24, 30, 48), bg_bottom=(70, 78, 96), light_dir=(0.35, 0.9, -0.45)) -> Image.Image:
    """textures[(id(rig), layer)] -> atlas image for that layer."""
    W, H = cam.width, cam.height
    eye, fwd, right, up = _camera_basis(cam)
    persp = cam.fov > 0
    f = (H / 2) / math.tan(math.radians(cam.fov) / 2) if persp else None
    ortho_scale = H / (cam.ortho_span * 16)

    # background gradient
    t = np.linspace(0, 1, H)[:, None, None]
    color = (np.array(bg_top)[None, None, :] * (1 - t) + np.array(bg_bottom)[None, None, :] * t) / 255.0
    color = np.repeat(color, W, axis=1).astype(np.float32)
    zbuf = np.full((H, W), np.inf, dtype=np.float32)
    L = np.array(light_dir, dtype=np.float64)
    L /= np.linalg.norm(L)

    def project(P):  # P (..., 3) world units -> screen x, y, depth
        d = P - eye
        z = d @ fwd
        x = d @ right
        y = d @ up
        if persp:
            zz = np.maximum(z, 1e-3)
            return W / 2 + x * f / zz, H / 2 - y * f / zz, z
        return W / 2 + x * ortho_scale, H / 2 - y * ortho_scale, z

    blend_faces = []
    for inst in instances:
        mats = bone_matrices(inst.rig, inst.pose)
        wm = inst.world_matrix()
        rig_built = inst.rig.built
        for layer, mode in inst.layers.items():
            if layer not in rig_built:
                continue
            tex = textures.get((id(inst.rig), layer)) or rig_built[layer]["texture"]
            tex_a = np.asarray(tex, dtype=np.float32) / 255.0
            placed = rig_built[layer]["uv"]
            tint = np.array(inst.tint.get(layer, (1, 1, 1, 1)), dtype=np.float32)
            for (bi, ci, face), (u0, v0, uw, vh) in placed.items():
                b = inst.rig.bones[bi]
                c = b.cubes[ci]
                corners = [np.array(mirror(p) + (1.0,)) for p in Rig.face_corners(c, face)]
                cm = np.eye(4)
                if c.rotation and any(c.rotation):
                    cp = mirror(c.pivot or c.origin)
                    cm = trans(*cp) @ bedrock_rot(*c.rotation) @ trans(-cp[0], -cp[1], -cp[2])
                M = wm @ mats[b.name] @ cm
                tl, tr, bl = ((M @ p)[:3] for p in corners)
                e1, e2 = tr - tl, bl - tl
                n = np.cross(e2, e1)      # outward normal for our corner order
                nn = np.linalg.norm(n)
                if nn < 1e-9:
                    continue
                n /= nn
                facing = (eye - tl) @ n if persp else -(fwd @ n)
                if mode == "blend" and facing <= 0:
                    continue
                quad = np.array([tl, tr, tr + e2, bl])
                sx, sy, sz = project(quad)
                if np.any(sz <= 1e-2):
                    continue
                x0, x1 = int(max(0, math.floor(sx.min()))), int(min(W - 1, math.ceil(sx.max())))
                y0, y1 = int(max(0, math.floor(sy.min()))), int(min(H - 1, math.ceil(sy.max())))
                if x0 > x1 or y0 > y1:
                    continue
                entry = (tl, e1, e2, n, x0, x1, y0, y1, tex_a, (u0, v0, uw, vh), mode, tint)
                if mode == "blend":
                    depth = float(((tl + (e1 + e2) / 2) - eye) @ fwd)
                    blend_faces.append((depth, entry))
                else:
                    _raster(entry, color, zbuf, eye, fwd, right, up, persp, f, ortho_scale, W, H, L)
    blend_faces.sort(key=lambda it: -it[0])
    for _, entry in blend_faces:
        _raster(entry, color, zbuf, eye, fwd, right, up, persp, f, ortho_scale, W, H, L)
    img = (np.clip(color, 0, 1) * 255 + 0.5).astype(np.uint8)
    return Image.fromarray(img, "RGB")


def _raster(entry, color, zbuf, eye, fwd, right, up, persp, f, ortho_scale, W, H, L):
    tl, e1, e2, n, x0, x1, y0, y1, tex, (u0, v0, uw, vh), mode, tint = entry
    xs = np.arange(x0, x1 + 1, dtype=np.float64) + 0.5
    ys = np.arange(y0, y1 + 1, dtype=np.float64) + 0.5
    PX, PY = np.meshgrid(xs, ys)
    if persp:
        dirs = (fwd[None, None, :] + ((PX - W / 2) / f)[..., None] * right[None, None, :]
                - ((PY - H / 2) / f)[..., None] * up[None, None, :])
        origin = np.broadcast_to(eye, dirs.shape)
    else:
        dirs = np.broadcast_to(fwd, PX.shape + (3,))
        origin = (eye[None, None, :] + ((PX - W / 2) / ortho_scale)[..., None] * right[None, None, :]
                  - ((PY - H / 2) / ortho_scale)[..., None] * up[None, None, :])
    np.seterr(invalid="ignore", divide="ignore", over="ignore")
    denom = dirs @ n
    ok = np.abs(denom) > 1e-9
    tpar = np.where(ok, ((tl - origin) @ n) / np.where(ok, denom, 1), np.inf)
    P = origin + dirs * tpar[..., None]
    rel = P - tl
    s = (rel @ e1) / (e1 @ e1)
    t = (rel @ e2) / (e2 @ e2)
    inside = ok & (tpar > 0) & (s >= 0) & (s < 1) & (t >= 0) & (t < 1)
    if not inside.any():
        return
    depth = (P - eye) @ fwd
    tx = np.clip((u0 + s * uw).astype(np.int64), u0, u0 + uw - 1)
    ty = np.clip((v0 + t * vh).astype(np.int64), v0, v0 + vh - 1)
    texel = tex[np.clip(ty, 0, tex.shape[0] - 1), np.clip(tx, 0, tex.shape[1] - 1)] * tint
    a = texel[..., 3]
    region_z = zbuf[y0:y1 + 1, x0:x1 + 1]
    region_c = color[y0:y1 + 1, x0:x1 + 1]
    if mode == "blend":
        m = inside & (a > 0.01) & (depth < region_z)
        if not m.any():
            return
        aa = a[m][:, None]
        region_c[m] = region_c[m] * (1 - aa) + texel[m][:, :3] * aa
        return
    m = inside & (a >= 0.5) & (depth < region_z)
    if not m.any():
        return
    rgb = texel[..., :3]
    if mode == "lit":
        # Bedrock entity shader lighting (world-space normal): top 1.0, N/S 0.825, E/W 0.625, bottom 0.45
        shade = 0.45 + 0.55 * (1 + n[1]) * 0.5 - 0.1 * n[0] ** 2 + 0.1 * n[2] ** 2
        rgb = rgb * float(np.clip(shade, 0, 1))
    region_c[m] = rgb[m]
    region_z[m] = depth[m]


def contact_sheet(images: List[Image.Image], cols: int, labels: Optional[List[str]] = None,
                  pad: int = 4, bg=(16, 18, 24)) -> Image.Image:
    from PIL import ImageDraw
    w, h = images[0].size
    rows = (len(images) + cols - 1) // cols
    sheet = Image.new("RGB", (cols * (w + pad) + pad, rows * (h + pad) + pad), bg)
    dr = ImageDraw.Draw(sheet)
    for i, im in enumerate(images):
        x, y = pad + (i % cols) * (w + pad), pad + (i // cols) * (h + pad)
        sheet.paste(im, (x, y))
        if labels:
            dr.text((x + 6, y + 4), labels[i], fill=(240, 230, 200))
    return sheet
