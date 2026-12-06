"""Vectorised signed-distance-field toolkit (numpy) used to sculpt the dragon.

Every primitive is evaluated only inside its own (padded) bounding box on the
voxel grid, so a sculpt made of hundreds of smooth-blended primitives stays
cheap.  The grid keeps, per voxel, the distance value and the id of the
"region" (body part) that owns the nearest surface; regions later drive the
skinning weights and the material masks.
"""
import numpy as np


def normalize(v):
    v = np.asarray(v, dtype=np.float64)
    return v / np.linalg.norm(v, axis=-1, keepdims=True)


# ----------------------------------------------------------------------------
# primitive distance functions (p: (...,3) float32 array)
# ----------------------------------------------------------------------------
def sd_round_cone(p, a, b, r1, r2):
    """Inigo Quilez' exact round-cone (capsule with two radii)."""
    a = np.asarray(a, np.float32); b = np.asarray(b, np.float32)
    ba = b - a
    l2 = float(ba @ ba)
    rr = r1 - r2
    a2 = l2 - rr * rr
    il2 = 1.0 / l2
    pa = p - a
    y = pa @ ba
    z = y - l2
    q = pa * l2 - y[..., None] * ba
    x2 = np.einsum('...i,...i->...', q, q)
    y2 = y * y * l2
    z2 = z * z * l2
    k = np.sign(rr) * rr * rr * x2
    d3 = (np.sqrt(np.maximum(x2 * a2 * il2, 0)) + y * rr) * il2 - r1
    d1 = np.sqrt(x2 + z2) * il2 - r2
    d2 = np.sqrt(x2 + y2) * il2 - r1
    out = np.where(np.sign(y) * a2 * y2 < k, d2, d3)
    out = np.where(np.sign(z) * a2 * z2 > k, d1, out)
    return out


def sd_ellipsoid(p, c, r, rot=None):
    q = p - np.asarray(c, np.float32)
    if rot is not None:
        q = q @ np.asarray(rot, np.float32)   # rot columns = local axes
    r = np.asarray(r, np.float32)
    k0 = np.linalg.norm(q / r, axis=-1)
    k1 = np.linalg.norm(q / (r * r), axis=-1)
    return k0 * (k0 - 1.0) / np.maximum(k1, 1e-6)


def smin(a, b, k):
    if k <= 0:
        return np.minimum(a, b)
    h = np.maximum(k - np.abs(a - b), 0.0) / k
    return np.minimum(a, b) - h * h * k * 0.25


def smax(a, b, k):
    return -smin(-a, -b, k)


# ----------------------------------------------------------------------------
# grid
# ----------------------------------------------------------------------------
class Grid:
    def __init__(self, lo, hi, h, far=1.0):
        self.lo = np.asarray(lo, np.float64)
        self.h = h
        self.shape = tuple(int(np.ceil((hi[i] - lo[i]) / h)) + 1 for i in range(3))
        self.D = np.full(self.shape, far, np.float32)
        self.R = np.zeros(self.shape, np.int16)
        self.far = far

    def _slices(self, bmin, bmax):
        i0 = np.floor((np.asarray(bmin) - self.lo) / self.h).astype(int)
        i1 = np.ceil((np.asarray(bmax) - self.lo) / self.h).astype(int) + 1
        i0 = np.clip(i0, 0, np.array(self.shape))
        i1 = np.clip(i1, 0, np.array(self.shape))
        if np.any(i1 <= i0):
            return None
        return tuple(slice(i0[k], i1[k]) for k in range(3))

    def points(self, sl):
        xs = (self.lo[0] + self.h * np.arange(sl[0].start, sl[0].stop)).astype(np.float32)
        ys = (self.lo[1] + self.h * np.arange(sl[1].start, sl[1].stop)).astype(np.float32)
        zs = (self.lo[2] + self.h * np.arange(sl[2].start, sl[2].stop)).astype(np.float32)
        X, Y, Z = np.meshgrid(xs, ys, zs, indexing='ij')
        return np.stack([X, Y, Z], -1)

    def apply(self, fn, bmin, bmax, k=0.0, op='union', region=None, pad=None):
        """Combine the primitive `fn(points)` into the grid."""
        pad = (k + 3 * self.h) if pad is None else pad
        sl = self._slices(np.asarray(bmin) - pad, np.asarray(bmax) + pad)
        if sl is None:
            return
        # process in slabs along x to bound memory
        nx = sl[0].stop - sl[0].start
        step = max(1, int(4e6 // max(1, (sl[1].stop - sl[1].start) * (sl[2].stop - sl[2].start))))
        for x0 in range(sl[0].start, sl[0].stop, step):
            s = (slice(x0, min(x0 + step, sl[0].stop)), sl[1], sl[2])
            P = self.points(s)
            d = fn(P).astype(np.float32)
            D = self.D[s]
            if op == 'union':
                if region is not None:
                    self.R[s] = np.where(d < D, region, self.R[s])
                self.D[s] = smin(D, d, k)
            elif op == 'subtract':
                self.D[s] = smax(D, -d, k)
            elif op == 'intersect':
                self.D[s] = smax(D, d, k)
            elif op == 'add':          # signed offset (displacement)
                self.D[s] = D + d

    def mesh(self, step_size=1):
        from skimage import measure
        v, f, n, _ = measure.marching_cubes(self.D, level=0.0, spacing=(self.h,) * 3,
                                            step_size=step_size, allow_degenerate=False)
        v = v + self.lo
        # region per vertex: nearest voxel
        idx = np.clip(np.round((v - self.lo) / self.h).astype(int), 0, np.array(self.shape) - 1)
        reg = self.R[idx[:, 0], idx[:, 1], idx[:, 2]]
        # marching_cubes returns faces with outward = gradient direction; flip to CCW outward
        f = f[:, ::-1]
        return v.astype(np.float32), f.astype(np.int32), reg


def bbox_cone(a, b, r1, r2):
    a = np.asarray(a); b = np.asarray(b)
    r = max(r1, r2)
    return np.minimum(a, b) - r, np.maximum(a, b) + r


def bbox_ell(c, r):
    c = np.asarray(c); rm = max(r)
    return c - rm, c + rm
