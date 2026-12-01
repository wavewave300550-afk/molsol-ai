"""Tiny software renderer for Bedrock geometry, used to review models and posed
animation frames without the game.

Bedrock rotation convention (matches Blockbench's Bedrock codec): a bone/cube
rotation [rx, ry, rz] in model space is R = Rz(-rz) * Ry(ry) * Rx(-rx), applied
about the pivot. Consequences used throughout the generators:
  +rx tips a bone's top toward -Z (the model front), +rz tips it toward +X,
  +ry turns the front toward -X.
"""
from __future__ import annotations

import json
import math
import sys
import numpy as np
from PIL import Image


def rx(a):
    c, s = math.cos(a), math.sin(a)
    return np.array([[1, 0, 0], [0, c, -s], [0, s, c]])


def ry(a):
    c, s = math.cos(a), math.sin(a)
    return np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]])


def rz(a):
    c, s = math.cos(a), math.sin(a)
    return np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]])


def bedrock_rot(r):
    x, y, z = (math.radians(v) for v in r)
    return rz(-z) @ ry(y) @ rx(-x)


def affine(R=None, t=None):
    M = np.eye(4)
    if R is not None:
        M[:3, :3] = R
    if t is not None:
        M[:3, 3] = t
    return M


def about(pivot, R):
    p = np.array(pivot, float)
    return affine(t=p) @ affine(R) @ affine(t=-p)


FACES = {
    # face: (corner indices as (x,y,z) bits for TL, TR, BR, BL when viewed from outside)
    'north': [(1, 1, 0), (0, 1, 0), (0, 0, 0), (1, 0, 0)],
    'south': [(0, 1, 1), (1, 1, 1), (1, 0, 1), (0, 0, 1)],
    'east': [(0, 1, 0), (0, 1, 1), (0, 0, 1), (0, 0, 0)],
    'west': [(1, 1, 1), (1, 1, 0), (1, 0, 0), (1, 0, 1)],
    'up': [(1, 1, 1), (0, 1, 1), (0, 1, 0), (1, 1, 0)],
    'down': [(1, 0, 0), (0, 0, 0), (0, 0, 1), (1, 0, 1)],
}


def bone_matrices(bones, pose):
    by = {b['name']: b for b in bones}
    cache = {}

    def get(name):
        if name in cache:
            return cache[name]
        b = by[name]
        P = get(b['parent']) if b.get('parent') in by else np.eye(4)
        p = pose.get(name, {})
        rot = np.array(b.get('rotation', [0, 0, 0]), float) + np.array(p.get('rot', [0, 0, 0]), float)
        pos = np.array(p.get('pos', [0, 0, 0]), float)
        sc = p.get('scale', 1.0)
        S = about(b['pivot'], np.eye(3) * sc)
        M = P @ affine(t=pos) @ about(b['pivot'], bedrock_rot(rot)) @ S
        cache[name] = M
        return M

    for b in bones:
        get(b['name'])
    return cache


def render(geo_path, atlas_path, out_path, pose=None, yaw=145, pitch=24, size=520, zoom=1.0, bg=(52, 56, 64), extra=None,
           translucent=False):
    geo = json.load(open(geo_path))['minecraft:geometry'][0]
    atlas = np.asarray(Image.open(atlas_path).convert('RGBA')).astype(float)
    bones = geo['bones']
    mats = bone_matrices(bones, pose or {})
    quads = []
    for b in bones:
        M = mats[b['name']]
        for c in b.get('cubes', []):
            o = np.array(c['origin'], float)
            s = np.array(c['size'], float)
            inf = c.get('inflate', 0)
            o = o - inf
            s = s + 2 * inf
            C = M
            if 'rotation' in c:
                C = M @ about(c.get('pivot', o + s / 2), bedrock_rot(c['rotation']))
            for face, corners in FACES.items():
                if face not in c['uv']:
                    continue
                pts = []
                for bx, by_, bz in corners:
                    p = o + s * np.array([bx, by_, bz])
                    pts.append((C @ np.append(p, 1))[:3])
                uvd = c['uv'][face]
                quads.append((np.array(pts), uvd['uv'], uvd['uv_size']))
    if extra:
        quads += extra
    # world -> Blockbench (mirror X) -> camera
    Mx = np.diag([-1, 1, 1])
    V = rx(math.radians(pitch)) @ ry(math.radians(yaw)) @ Mx
    allp = np.concatenate([q[0] for q in quads]) @ V.T
    lo, hi = allp.min(0), allp.max(0)
    span = max(hi[0] - lo[0], hi[1] - lo[1]) * 1.12 / zoom
    cx, cy = (lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2
    img = np.zeros((size, size, 3))
    img[:] = bg
    zbuf = np.full((size, size), -1e9)
    light = np.array([0.45, 0.8, -0.4])
    light /= np.linalg.norm(light)
    if translucent:  # painter's algorithm, far to near, real alpha blending
        quads = sorted(quads, key=lambda q: float(np.mean((q[0] @ V.T)[:, 2])))
    for pts, uv, uvs in quads:
        P = pts @ V.T
        sx = (P[:, 0] - cx) / span * size + size / 2
        sy = size / 2 - (P[:, 1] - cy) / span * size
        sz = P[:, 2]
        n = np.cross(pts[1] - pts[0], pts[3] - pts[0])
        nn = np.linalg.norm(n)
        if nn < 1e-9:
            continue
        n = (Mx @ n) / nn
        lit = 0.5 + 0.5 * max(0.0, float(n @ light))
        u0, v0 = uv
        uw, vh = uvs
        tuv = [(u0, v0), (u0 + uw, v0), (u0 + uw, v0 + vh), (u0, v0 + vh)]
        for tri in ((0, 1, 2), (0, 2, 3)):
            xs = sx[list(tri)]
            ys = sy[list(tri)]
            zs = sz[list(tri)]
            x0, x1 = int(max(0, math.floor(xs.min()))), int(min(size - 1, math.ceil(xs.max())))
            y0, y1 = int(max(0, math.floor(ys.min()))), int(min(size - 1, math.ceil(ys.max())))
            if x1 < x0 or y1 < y0:
                continue
            gx, gy = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
            d = (ys[1] - ys[2]) * (xs[0] - xs[2]) + (xs[2] - xs[1]) * (ys[0] - ys[2])
            if abs(d) < 1e-9:
                continue
            w0 = ((ys[1] - ys[2]) * (gx - xs[2]) + (xs[2] - xs[1]) * (gy - ys[2])) / d
            w1 = ((ys[2] - ys[0]) * (gx - xs[2]) + (xs[0] - xs[2]) * (gy - ys[2])) / d
            w2 = 1 - w0 - w1
            inside = (w0 >= -1e-6) & (w1 >= -1e-6) & (w2 >= -1e-6)
            if not inside.any():
                continue
            z = w0 * zs[0] + w1 * zs[1] + w2 * zs[2]
            tu = w0 * tuv[tri[0]][0] + w1 * tuv[tri[1]][0] + w2 * tuv[tri[2]][0]
            tv = w0 * tuv[tri[0]][1] + w1 * tuv[tri[1]][1] + w2 * tuv[tri[2]][1]
            tu = np.clip(np.floor(tu - (np.sign(uw) < 0) * 1e-3), 0, atlas.shape[1] - 1).astype(int)
            tv = np.clip(np.floor(tv), 0, atlas.shape[0] - 1).astype(int)
            sub = zbuf[y0:y1 + 1, x0:x1 + 1]
            m = inside & (z > sub)
            col = atlas[tv, tu]
            region = img[y0:y1 + 1, x0:x1 + 1]
            if translucent:
                a = (col[..., 3] / 255.0)[..., None]
                rgb = col[..., :3] * (0.65 + 0.35 * lit)
                blended = region * (1 - a) + rgb * a
                region[inside] = blended[inside]
                continue
            emiss = (255 - col[..., 3]) / 255.0
            rgb = col[..., :3] * (lit * (1 - emiss) + 1.15 * emiss)[..., None]
            region[m] = rgb[m]
            sub[m] = z[m]
    Image.fromarray(np.clip(img, 0, 255).astype(np.uint8)).save(out_path)


if __name__ == '__main__':
    render(sys.argv[1], sys.argv[2], sys.argv[3])
