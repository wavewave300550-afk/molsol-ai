"""Vectorised gradient noise / fBm for numpy (terrain, clouds, debris jitter)."""
import numpy as np


class Perlin2:
    def __init__(self, seed=0):
        rng = np.random.default_rng(seed)
        self.perm = np.concatenate([rng.permutation(256)] * 2).astype(np.int64)
        ang = rng.uniform(0, 2 * np.pi, 256)
        self.g = np.stack([np.cos(ang), np.sin(ang)], 1)

    def __call__(self, x, y):
        xi = np.floor(x).astype(np.int64); yi = np.floor(y).astype(np.int64)
        xf = x - xi; yf = y - yi
        xi &= 255; yi &= 255
        p = self.perm
        def grad(ix, iy, dx, dy):
            h = p[p[ix] + iy] & 255
            g = self.g[h]
            return g[..., 0] * dx + g[..., 1] * dy
        u = xf * xf * xf * (xf * (xf * 6 - 15) + 10)
        v = yf * yf * yf * (yf * (yf * 6 - 15) + 10)
        n00 = grad(xi, yi, xf, yf)
        n10 = grad(xi + 1, yi, xf - 1, yf)
        n01 = grad(xi, yi + 1, xf, yf - 1)
        n11 = grad(xi + 1, yi + 1, xf - 1, yf - 1)
        a = n00 + u * (n10 - n00)
        b = n01 + u * (n11 - n01)
        return (a + v * (b - a)) * 1.414


class Perlin3:
    def __init__(self, seed=0):
        rng = np.random.default_rng(seed)
        self.perm = np.concatenate([rng.permutation(256)] * 2).astype(np.int64)
        g = rng.normal(size=(256, 3))
        self.g = g / np.linalg.norm(g, axis=1, keepdims=True)

    def __call__(self, x, y, z):
        xi = np.floor(x).astype(np.int64); yi = np.floor(y).astype(np.int64); zi = np.floor(z).astype(np.int64)
        xf = x - xi; yf = y - yi; zf = z - zi
        xi &= 255; yi &= 255; zi &= 255
        p = self.perm
        f = lambda t: t * t * t * (t * (t * 6 - 15) + 10)
        u, v, w = f(xf), f(yf), f(zf)
        def grad(ix, iy, iz, dx, dy, dz):
            h = p[p[p[ix] + iy] + iz] & 255
            g = self.g[h]
            return g[..., 0] * dx + g[..., 1] * dy + g[..., 2] * dz
        out = 0
        c = {}
        for a in (0, 1):
            for b in (0, 1):
                for d in (0, 1):
                    c[a, b, d] = grad(xi + a, yi + b, zi + d, xf - a, yf - b, zf - d)
        x00 = c[0, 0, 0] + u * (c[1, 0, 0] - c[0, 0, 0])
        x10 = c[0, 1, 0] + u * (c[1, 1, 0] - c[0, 1, 0])
        x01 = c[0, 0, 1] + u * (c[1, 0, 1] - c[0, 0, 1])
        x11 = c[0, 1, 1] + u * (c[1, 1, 1] - c[0, 1, 1])
        y0 = x00 + v * (x10 - x00)
        y1 = x01 + v * (x11 - x01)
        return y0 + w * (y1 - y0)


def fbm2(noise, x, y, octaves=6, lac=2.0, gain=0.5):
    s = 0.0; a = 1.0; f = 1.0; norm = 0.0
    for i in range(octaves):
        s = s + a * noise(x * f + 17.3 * i, y * f - 9.1 * i)
        norm += a; a *= gain; f *= lac
    return s / norm


def ridged2(noise, x, y, octaves=7, lac=2.03, gain=0.5, offset=1.0):
    """Musgrave ridged multifractal, 0..~1"""
    s = 0.0; f = 1.0; w = 1.0; a = 1.0; norm = 0.0
    for i in range(octaves):
        n = offset - np.abs(noise(x * f + 31.7 * i, y * f + 7.7 * i))
        n = n * n
        n = n * w
        w = np.clip(n * 2.0, 0, 1)
        s = s + n * a
        norm += a
        a *= gain; f *= lac
    return s / norm
