"""Procedural landscape meshes (numpy): the cathedral's mountain mesa, the
storm cloud ceiling and the sea of clouds above the storm.

All meshes are radial grids whose ring spacing grows with distance, so that
detail is concentrated where the camera is and the far mountains still reach
the horizon.  Output: assets/terrain.npz
"""
import os
import numpy as np
from noise import Perlin2, fbm2, ridged2

OUT = os.path.join(os.path.dirname(__file__), '..', 'assets')
CENTER = np.array([0.0, -22.0])


def radial_grid(r_max, nseg, ds0, growth, r0=0.0):
    rs = [r0]
    while rs[-1] < r_max:
        rs.append(rs[-1] + ds0 + growth * rs[-1])
    rs = np.array(rs)
    th = np.linspace(0, 2 * np.pi, nseg, endpoint=False)
    R, T = np.meshgrid(rs, th, indexing='ij')
    X = R * np.cos(T); Y = R * np.sin(T)
    nr = len(rs)
    # faces (quads split into tris); ring 0 is a fan if r0 == 0
    i = np.arange(nr - 1)[:, None]; j = np.arange(nseg)[None, :]
    a = i * nseg + j; b = i * nseg + (j + 1) % nseg
    c = (i + 1) * nseg + (j + 1) % nseg; d = (i + 1) * nseg + j
    F = np.concatenate([np.stack([a, b, c], -1).reshape(-1, 3), np.stack([a, c, d], -1).reshape(-1, 3)])
    return X.ravel(), Y.ravel(), F, rs


def mesa_height(x, y):
    """Height field around the cathedral (cathedral floor = 0): a high rocky
    shoulder of a mountain massif, falling away in ridged slopes to deep
    valleys, ringed by peaks."""
    n2 = Perlin2(11); n3 = Perlin2(23); n4 = Perlin2(37); n5 = Perlin2(41)
    px = x - CENTER[0]; py = y - CENTER[1]
    th = np.arctan2(py, px)
    ex, ey = 82.0, 124.0
    edge_n = 1.0 + 0.12 * fbm2(n2, np.cos(th) * 2.2 + 5, np.sin(th) * 2.2 + 5, 4) + 0.04 * np.sin(th * 7 + 1)
    d = np.hypot(px / ex, py / ey) / edge_n           # 1 at the plateau edge
    rr = np.hypot(px, py)
    # plateau surface: gentle undulation, rocky crags toward the rim
    und = fbm2(n3, x / 40.0, y / 40.0, 5) * 1.4
    crag = np.clip(ridged2(n4, x / 16.0, y / 16.0, 5) - 0.5, 0, None) * 16.0
    rim = np.clip((d - 0.75) / 0.25, 0, 1) ** 2
    plateau = und * np.clip((d - 0.55) / 0.2, 0, 1) + crag * rim
    foot = (np.abs(x) < 36) & (y > -86) & (y < 44)
    soft = np.clip(np.maximum((np.abs(x) - 36) / 10, np.maximum((-86 - y) / 10, (y - 44) / 10)), 0, 1)
    plateau = np.where(foot, -0.05, plateau * soft - 0.05 * (1 - soft))
    # slopes: steep near the rim (cliff band), easing into scree and ridged spurs
    t = np.maximum(d - 1.0, 0)
    fall = 420.0 * (1 - np.exp(-t * 1.05)) + 70.0 * t
    spurs = ridged2(n5, x / 140.0, y / 140.0, 6)
    gul = fbm2(n2, x / 60.0, y / 60.0, 5)
    slope = -fall + (spurs - 0.45) * 160.0 * np.clip(t * 2, 0, 1) + gul * 25.0 * np.clip(t * 3, 0, 1)
    cliffband = np.clip(1 - np.abs(t - 0.12) / 0.12, 0, 1)
    slope -= cliffband * 30.0 * (0.5 + 0.5 * fbm2(n3, x / 30.0, y / 30.0, 4))
    h = np.where(d < 1.0, plateau, np.minimum(slope, plateau + 0.0))
    # valley floor and the surrounding range
    valley = -560 + fbm2(n2, x / 500.0, y / 500.0, 5) * 80
    ridge = ridged2(n4, x / 1700.0 + 3.1, y / 1700.0 - 1.7, 8)
    amp = np.clip((rr - 900.0) / 2200.0, 0, 1) ** 1.3 * 1500.0
    mountains = valley + amp * (ridge * 1.25 - 0.2) + fbm2(n3, x / 120, y / 120, 4) * 30 * np.clip((rr - 700) / 600, 0, 1)
    for (cx, cy, hh, w) in ((1100, 2300, 900, 700), (-1500, 2700, 800, 800), (2600, 1100, 700, 700),
                            (-2600, 800, 650, 700), (400, 3600, 1100, 1000), (-700, -3000, 600, 900)):
        mountains = mountains + hh * np.exp(-((x - cx) ** 2 + (y - cy) ** 2) / (2 * w * w)) * (0.7 + 0.6 * ridge)
    h = np.maximum(h, np.minimum(valley, h * 0 + 1e9))
    h = np.maximum(h, mountains * np.clip((rr - 500) / 500, 0, 1) + h * (1 - np.clip((rr - 500) / 500, 0, 1)))
    return h


def cloud_billows(x, y, seed, scale, amp, octaves=6):
    n = Perlin2(seed); m = Perlin2(seed + 1)
    # cauliflower: sharpened abs-noise stacked at decreasing scale
    s = np.zeros_like(x); a = 1.0; f = 1.0 / scale; norm = 0
    for i in range(octaves):
        v = 1.0 - np.abs(n(x * f + i * 13.1, y * f - i * 7.3))
        s += (v ** 1.6) * a
        norm += a; a *= 0.52; f *= 2.1
    big = fbm2(m, x / (scale * 6), y / (scale * 6), 3)
    return (s / norm - 0.45 + 0.6 * big) * amp


def bubbles(x, y, scale, seed, rfac=0.75):
    """cumulus 'cauliflower' tops: max of jittered spherical caps on a grid"""
    rng = np.random.default_rng(seed)
    J = rng.random((256, 256, 3))
    gx = x / scale; gy = y / scale
    ix = np.floor(gx).astype(np.int64); iy = np.floor(gy).astype(np.int64)
    best = np.zeros_like(x)
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            cx = ix + dx; cy = iy + dy
            j = J[cx & 255, cy & 255]
            px = (cx + j[..., 0]) * scale; py = (cy + j[..., 1]) * scale
            r = scale * rfac * (0.6 + 0.6 * j[..., 2])
            d2 = (x - px) ** 2 + (y - py) ** 2
            cap = np.sqrt(np.maximum(r * r - d2, 0)) - r * 0.35 + j[..., 2] * r * 0.4
            best = np.maximum(best, cap)
    return best


def main():
    os.makedirs(OUT, exist_ok=True)
    data = {}
    # ---------------- mesa + mountains
    X, Y, F, rs = radial_grid(9500, 720, 1.0, 0.011)
    X = X + CENTER[0]; Y = Y + CENTER[1]
    Z = mesa_height(X, Y)
    data['terrain_V'] = np.stack([X, Y, Z], 1).astype(np.float32)
    data['terrain_F'] = F.astype(np.int32)
    print('terrain', len(X), 'verts', len(F), 'faces', 'z range', Z.min(), Z.max())
    # ---------------- storm ceiling (seen from below, billows hang down)
    X, Y, F, rs = radial_grid(14000, 360, 6.0, 0.02)
    X = X + 0.0; Y = Y + 0.0
    b = cloud_billows(X, Y, 5, 700.0, 1.0, 4)
    bb = bubbles(X, Y, 260.0, 3) / 260.0
    Z = 540.0 - 150.0 * np.clip(b + 0.15, 0, None) - 90.0 * bb - 0.004 * np.hypot(X, Y)
    b = b + 0.5 * bb
    data['ceil_V'] = np.stack([X, Y, Z], 1).astype(np.float32)
    data['ceil_F'] = F[:, ::-1].astype(np.int32)       # normals facing down
    data['ceil_h'] = b.astype(np.float32)
    print('ceiling', len(X))
    # ---------------- sea of clouds (seen from above; local frame, z = 0 cloud top level)
    X, Y, F, rs = radial_grid(26000, 720, 1.5, 0.012)
    big = cloud_billows(X, Y, 19, 1100.0, 1.0, 3)
    b1 = bubbles(X, Y, 180.0, 1); b2 = bubbles(X + 37, Y - 11, 70.0, 2); b3 = bubbles(X - 5, Y + 3, 24.0, 3)
    Z = 90.0 * big + b1 * 0.45 + b2 * 0.5 + b3 * 0.45
    b = (b1 / 180.0 * 0.5 + b2 / 70.0 * 0.3 + b3 / 24.0 * 0.2)
    data['sea_V'] = np.stack([X, Y, Z], 1).astype(np.float32)
    data['sea_F'] = F.astype(np.int32)
    data['sea_h'] = (b * 1.2 + 0.25 * big - 0.2).astype(np.float32)
    print('cloud sea', len(X))
    np.savez_compressed(os.path.join(OUT, 'terrain.npz'), **data)


if __name__ == '__main__':
    main()
