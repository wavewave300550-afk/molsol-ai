"""Procedural pixel-art helpers shared by the Elemental Arts asset generators.

Everything here is deterministic (seeded) so re-running the build reproduces the
exact same textures, which keeps git diffs meaningful.
"""
from __future__ import annotations

import math
import numpy as np
from PIL import Image, ImageDraw


# ----------------------------------------------------------------------------
# Noise
# ----------------------------------------------------------------------------

def rng(seed: int) -> np.random.Generator:
    return np.random.default_rng(seed)


def value_noise(w: int, h: int, cx: int, cy: int, seed: int) -> np.ndarray:
    """Tileable smooth value noise on a (cx, cy) lattice."""
    grid = rng(seed).random((cy, cx))
    xs = np.arange(w) * cx / w
    ys = np.arange(h) * cy / h
    x0 = np.floor(xs).astype(int)
    y0 = np.floor(ys).astype(int)
    fx = xs - x0
    fy = ys - y0
    x1 = (x0 + 1) % cx
    y1 = (y0 + 1) % cy
    sx = fx * fx * (3 - 2 * fx)
    sy = fy * fy * (3 - 2 * fy)
    g00 = grid[np.ix_(y0, x0)]
    g10 = grid[np.ix_(y0, x1)]
    g01 = grid[np.ix_(y1, x0)]
    g11 = grid[np.ix_(y1, x1)]
    a = g00 + (g10 - g00) * sx[None, :]
    b = g01 + (g11 - g01) * sx[None, :]
    return a + (b - a) * sy[:, None]


def fbm(w: int, h: int, base: int, octaves: int, seed: int, persistence: float = 0.5) -> np.ndarray:
    total = np.zeros((h, w))
    amp = 1.0
    norm = 0.0
    for o in range(octaves):
        c = base * (2 ** o)
        total += amp * value_noise(w, h, c, c, seed + o * 101)
        norm += amp
        amp *= persistence
    return total / norm


def voronoi(w: int, h: int, n: int, seed: int, tile: bool = True):
    """Returns (F1, F2, cell index) distance fields for n random feature points."""
    pts = rng(seed).random((n, 2)) * [w, h]
    yy, xx = np.mgrid[0:h, 0:w].astype(float)
    d1 = np.full((h, w), 1e9)
    d2 = np.full((h, w), 1e9)
    idx = np.zeros((h, w), dtype=int)
    offsets = [(ox, oy) for ox in (-w, 0, w) for oy in (-h, 0, h)] if tile else [(0, 0)]
    for i, (px, py) in enumerate(pts):
        for ox, oy in offsets:
            d = np.hypot(xx - (px + ox), yy - (py + oy))
            closer = d < d1
            d2 = np.where(closer, d1, np.minimum(d2, d))
            idx = np.where(closer, i, idx)
            d1 = np.where(closer, d, d1)
    return d1, d2, idx


def smoothstep(e0: float, e1: float, x):
    t = np.clip((x - e0) / (e1 - e0), 0.0, 1.0)
    return t * t * (3 - 2 * t)


# ----------------------------------------------------------------------------
# Colour
# ----------------------------------------------------------------------------

def hexrgb(h: str):
    h = h.lstrip('#')
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def ramp(t: np.ndarray, stops) -> np.ndarray:
    """Map scalar field t (0..1) through colour stops [(pos, '#rrggbb'), ...]."""
    t = np.clip(t, 0.0, 1.0)
    pos = [s[0] for s in stops]
    cols = [hexrgb(s[1]) if isinstance(s[1], str) else s[1] for s in stops]
    out = np.zeros(t.shape + (3,))
    for c in range(3):
        out[..., c] = np.interp(t, pos, [col[c] for col in cols])
    return out


def quantize(t: np.ndarray, levels: int) -> np.ndarray:
    """Posterise a scalar field so ramps produce crisp pixel-art bands."""
    return np.round(np.clip(t, 0, 1) * (levels - 1)) / (levels - 1)


def rgba(rgb: np.ndarray, alpha=None) -> np.ndarray:
    h, w = rgb.shape[:2]
    out = np.zeros((h, w, 4))
    out[..., :3] = rgb
    out[..., 3] = 255 if alpha is None else alpha
    return out


def to_image(arr: np.ndarray) -> Image.Image:
    return Image.fromarray(np.clip(np.round(arr), 0, 255).astype(np.uint8), 'RGBA')


def from_image(img: Image.Image) -> np.ndarray:
    return np.asarray(img.convert('RGBA')).astype(float)


def shade(gx: np.ndarray, gy: np.ndarray, light=(-0.7, -0.7)) -> np.ndarray:
    """Lambert-ish relief shading from a height gradient, light from top-left."""
    lx, ly = light
    n = np.sqrt(gx * gx + gy * gy + 1.0)
    return (-(gx * lx + gy * ly)) / n


def relief(height: np.ndarray, strength: float = 1.0, light=(-0.7, -0.7)) -> np.ndarray:
    gy, gx = np.gradient(height * strength)
    return shade(gx, gy, light)


# ----------------------------------------------------------------------------
# Drawing helpers
# ----------------------------------------------------------------------------

def draw_lines_mask(w: int, h: int, segments, width: int = 1, supersample: int = 4) -> np.ndarray:
    """Antialiased mask (0..1) of polyline segments [(x0,y0,x1,y1), ...]."""
    s = supersample
    img = Image.new('L', (w * s, h * s), 0)
    d = ImageDraw.Draw(img)
    for x0, y0, x1, y1 in segments:
        d.line([(x0 * s, y0 * s), (x1 * s, y1 * s)], fill=255, width=max(1, int(width * s)))
    img = img.resize((w, h), Image.BOX)
    return np.asarray(img).astype(float) / 255.0


def poly_mask(w: int, h: int, polys, supersample: int = 4, ellipse=False) -> np.ndarray:
    s = supersample
    img = Image.new('L', (w * s, h * s), 0)
    d = ImageDraw.Draw(img)
    for p in polys:
        if ellipse:
            x0, y0, x1, y1 = p
            d.ellipse([x0 * s, y0 * s, x1 * s, y1 * s], fill=255)
        else:
            d.polygon([(x * s, y * s) for x, y in p], fill=255)
    img = img.resize((w, h), Image.BOX)
    return np.asarray(img).astype(float) / 255.0


def crack_walk(r: np.random.Generator, w: int, h: int, n: int, length: int, branch: float = 0.25):
    """Random-walk crack polylines; returns list of segments."""
    segs = []
    for _ in range(n):
        x, y = r.random() * w, r.random() * h
        ang = r.random() * math.tau
        stack = [(x, y, ang, length)]
        while stack:
            x, y, ang, ln = stack.pop()
            for _ in range(int(ln)):
                ang += r.normal(0, 0.45)
                nx, ny = x + math.cos(ang) * 1.6, y + math.sin(ang) * 1.6
                segs.append((x, y, nx, ny))
                x, y = nx, ny
                if r.random() < branch * 0.15 and ln > 4:
                    stack.append((x, y, ang + r.choice([-1, 1]) * r.uniform(0.6, 1.2), ln * 0.5))
    return segs


def outline(alpha_mask: np.ndarray) -> np.ndarray:
    """1px outer outline of a binary mask."""
    m = alpha_mask > 0.5
    pad = np.pad(m, 1)
    n = pad[:-2, 1:-1] | pad[2:, 1:-1] | pad[1:-1, :-2] | pad[1:-1, 2:]
    return (n & ~m).astype(float)


def paste(dst: np.ndarray, src: np.ndarray, x: int, y: int):
    h, w = src.shape[:2]
    dst[y:y + h, x:x + w] = src
