"""Procedural gothic cathedral (pure numpy).

Everything is generated from a handful of architectural parameters:
ashlar masonry walls laid course by course with pointed-arch openings,
compound piers, swept arch mouldings, ribbed groin vaults, window tracery,
flying buttresses, a twin-tower west front with a rose window and spires,
a ruined crossing tower and a timber roof.

Output: assets/cathedral.pkl  {layer_name: (V, F, attrs)} plus a list of
destructible pieces for the debris simulation.

World frame: nave axis along +Y (west facade at y = -66, crossing at y = 0),
floor at z = 0.
"""
import os
import pickle
import math
import numpy as np

OUT = os.path.join(os.path.dirname(__file__), '..', 'assets')
RNG = np.random.default_rng(1234)

# --------------------------------------------------------------- dimensions
NX = 8.0            # nave pier centre line |x|
AX = 16.0           # aisle outer wall centre |x|
BAY = 7.25
Y_WEST = -66.0
N_BAYS = 8          # nave bays west -> crossing
Y_CROSS0, Y_CROSS1 = -8.0, 8.0
Y_CHOIR1 = 30.0
TX = 30.0           # transept end |x|
H_ARC = 10.5        # arcade springing
H_TRIF0, H_TRIF1 = 16.2, 19.6
H_CLER_SILL = 20.4
H_VAULT_SPRING = 27.0
H_VAULT_APEX = 34.0
H_WALL_TOP = 35.0
H_RIDGE = 48.5
H_AISLE_WALL = 15.0
WALL_T = 1.25
DESTROY_BAYS = (4, 5, 6)     # bays the wings tear apart
RUINED_VAULTS = (5, 6)       # bays whose vault had already partly collapsed


# --------------------------------------------------------------- mesh builder
class MB:
    def __init__(self):
        self.V, self.F, self.A = [], [], {}
        self.n = 0

    def add(self, V, F, **attrs):
        V = np.asarray(V, np.float32).reshape(-1, 3)
        F = np.asarray(F, np.int64)
        self.V.append(V)
        self.F.append(F + self.n)
        for k, v in attrs.items():
            v = np.asarray(v, np.float32)
            if v.ndim == 0 or (v.ndim == 1 and len(v) != len(V)):
                v = np.broadcast_to(v, (len(V),) + v.shape[1:] if v.ndim > 0 else (len(V),))
            self.A.setdefault(k, []).append(np.array(v, np.float32))
        self.n += len(V)

    def arrays(self):
        if not self.V:
            return np.zeros((0, 3), np.float32), np.zeros((0, 3), np.int64), {}
        V = np.concatenate(self.V)
        F = np.concatenate([f if f.shape[1] == 4 else np.column_stack([f, f[:, -1]]) for f in self.F]) \
            if any(f.shape[1] == 4 for f in self.F) and any(f.shape[1] == 3 for f in self.F) else np.concatenate(self.F)
        A = {}
        for k, lst in self.A.items():
            if len(lst) == len(self.V):
                A[k] = np.concatenate(lst)
        return V, F, A


def _box_template():
    """24-vertex chamfered unit box: returns signs (24,3), axis (24,), faces."""
    S, T = [], []
    for sx in (-1, 1):
        for sy in (-1, 1):
            for sz in (-1, 1):
                for t in range(3):
                    S.append((sx, sy, sz)); T.append(t)
    S = np.array(S, float); T = np.array(T)
    idx = {(tuple(S[i]), T[i]): i for i in range(24)}
    F = []
    # main faces
    for ax in range(3):
        for sgn in (-1, 1):
            vs = [i for i in range(24) if T[i] == ax and S[i][ax] == sgn]
            o = [a for a in range(3) if a != ax]
            vs.sort(key=lambda i: math.atan2(S[i][o[1]], S[i][o[0]]))
            F.append(vs)
    # edge chamfers
    for ax in range(3):             # edge runs along ax
        o = [a for a in range(3) if a != ax]
        for s1 in (-1, 1):
            for s2 in (-1, 1):
                quad = []
                for se in (-1, 1):
                    c = [0, 0, 0]; c[ax] = se; c[o[0]] = s1; c[o[1]] = s2
                    quad.append(idx[(tuple(float(x) for x in c), o[0])])
                    quad.append(idx[(tuple(float(x) for x in c), o[1])])
                F.append([quad[0], quad[1], quad[3], quad[2]])
    for i in range(0, 24, 3):
        F.append([i, i + 1, i + 2])
    # winding: make normals point outward (positions with b = 0.2)
    P = S * (1 - 0.2 * (1 - np.eye(3)[T]))
    out = []
    for f in F:
        p = P[f]
        n = np.cross(p[1] - p[0], p[2] - p[0])
        if np.dot(n, p.mean(0)) < 0:
            f = f[::-1]
        out.append(f)
    tris = []
    for f in out:
        for k in range(1, len(f) - 1):
            tris.append([f[0], f[k], f[k + 1]])
    return S, T, np.array(tris)


BOX_S, BOX_T, BOX_F = _box_template()
BOX_E = np.eye(3)[BOX_T]
_P8 = np.array([(x, y, z) for x in (-1, 1) for y in (-1, 1) for z in (-1, 1)], float)
_F8 = []
for _ax in range(3):
    for _sg in (-1, 1):
        _vs = [i for i in range(8) if _P8[i][_ax] == _sg]
        _o = [a for a in range(3) if a != _ax]
        _vs.sort(key=lambda i: math.atan2(_P8[i][_o[1]], _P8[i][_o[0]]))
        if np.dot(np.cross(_P8[_vs[1]] - _P8[_vs[0]], _P8[_vs[2]] - _P8[_vs[0]]), _P8[_vs].mean(0)) < 0:
            _vs = _vs[::-1]
        _F8 += [[_vs[0], _vs[1], _vs[2]], [_vs[0], _vs[2], _vs[3]]]
_F8 = np.array(_F8)


def plain_boxes(centers, half, axes=None):
    centers = np.asarray(centers, float); half = np.asarray(half, float)
    N = len(centers)
    loc = _P8[None] * half[:, None, :]
    if axes is not None:
        loc = np.einsum('nij,nkj->nki', axes, loc)
    V = loc + centers[:, None, :]
    F = (_F8[None] + 8 * np.arange(N)[:, None, None]).reshape(-1, 3)
    return V.reshape(-1, 3), F


def boxes(centers, half, axes=None, bevel=0.04):
    """centers (N,3), half sizes (N,3), axes (N,3,3) columns -> V (N*24,3), F."""
    centers = np.asarray(centers, float); half = np.asarray(half, float)
    N = len(centers)
    b = np.minimum(bevel, half.min(1) * 0.45)[:, None, None]
    loc = BOX_S[None] * (half[:, None, :] - b * (1 - BOX_E[None]))
    if axes is not None:
        loc = np.einsum('nij,nkj->nki', axes, loc)
    V = loc + centers[:, None, :]
    F = (BOX_F[None] + 24 * np.arange(N)[:, None, None]).reshape(-1, 3)
    return V.reshape(-1, 3), F


def rot_small(n, deg):
    """random small rotations (N,3,3)."""
    a = np.radians(RNG.normal(0, deg, (n, 3)))
    out = []
    for x, y, z in a:
        cx, sx, cy, sy, cz, sz = np.cos(x), np.sin(x), np.cos(y), np.sin(y), np.cos(z), np.sin(z)
        Rx = np.array([[1, 0, 0], [0, cx, -sx], [0, sx, cx]])
        Ry = np.array([[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]])
        Rz = np.array([[cz, -sz, 0], [sz, cz, 0], [0, 0, 1]])
        out.append(Rz @ Ry @ Rx)
    return np.array(out)


# --------------------------------------------------------------- openings
class Arch:
    """pointed arch opening in a panel's (u, v) coordinates."""

    def __init__(self, uc, w, spring, sill, k=1.0):
        self.uc, self.w, self.s, self.sill, self.R = uc, w, spring, sill, max(k * w, w / 2 + 1e-3)
        self.cl = uc - w / 2 + self.R
        self.cr = uc + w / 2 - self.R
        self.apex = spring + math.sqrt(self.R ** 2 - (self.R - w / 2) ** 2)

    def inside(self, u, v):
        u = np.asarray(u); v = np.asarray(v)
        a = (np.abs(u - self.uc) < self.w / 2) & (v >= self.sill)
        up = v > self.s
        inarc = ((u - self.cl) ** 2 + (v - self.s) ** 2 < self.R ** 2) & ((u - self.cr) ** 2 + (v - self.s) ** 2 < self.R ** 2)
        return a & (~up | inarc)

    def outline(self, n=40, closed=True):
        """polyline (u,v) from left sill up and over to right sill."""
        h = self.apex - self.s
        th0 = math.pi
        tha = math.atan2(h, self.uc - self.cl)
        L = [(self.uc - self.w / 2, self.sill), (self.uc - self.w / 2, self.s)]
        for t in np.linspace(th0, tha, n)[1:]:
            L.append((self.cl + self.R * math.cos(t), self.s + self.R * math.sin(t)))
        thb = math.atan2(h, self.uc - self.cr)
        for t in np.linspace(thb, 0, n)[1:]:
            L.append((self.cr + self.R * math.cos(t), self.s + self.R * math.sin(t)))
        L.append((self.uc + self.w / 2, self.sill))
        return np.array(L)


class Rect:
    def __init__(self, u0, u1, v0, v1):
        self.u0, self.u1, self.v0, self.v1 = u0, u1, v0, v1

    def inside(self, u, v):
        return (u > self.u0) & (u < self.u1) & (v > self.v0) & (v < self.v1)


class Circle:
    def __init__(self, uc, vc, r):
        self.uc, self.vc, self.r = uc, vc, r

    def inside(self, u, v):
        return (u - self.uc) ** 2 + (v - self.vc) ** 2 < self.r ** 2


class Above:
    """everything above a jagged broken line (ruins)"""

    def __init__(self, f):
        self.f = f

    def inside(self, u, v):
        return v > self.f(u)


def ashlar_panel(origin, udir, vdir, width, height, thick, openings, course=0.62, blen=(0.85, 1.55),
                 v0=0.0, keep=None):
    """Lay masonry courses on a planar panel. Returns block params list arrays."""
    origin = np.asarray(origin, float); udir = np.asarray(udir, float); vdir = np.asarray(vdir, float)
    ndir = np.cross(udir, vdir)
    C, Hs, info = [], [], []
    v = v0
    row = 0
    while v < height - 0.05:
        h = min(course * RNG.uniform(0.85, 1.15), height - v)
        u = -RNG.uniform(0, blen[0]) if row % 2 else 0.0
        while u < width - 0.02:
            L = RNG.uniform(*blen)
            ua, ub = max(u, 0.0), min(u + L, width)
            if ub - ua < 0.15:
                u += L
                continue
            # sample block for openings
            us = np.linspace(ua + 0.05, ub - 0.05, 5)
            vs = np.linspace(v + 0.05, v + h - 0.05, 3)
            UU, VV = np.meshgrid(us, vs)
            ins = np.zeros_like(UU, bool)
            for o in openings:
                ins |= o.inside(UU, VV)
            if ins.all():
                u += L
                continue
            if ins.any():
                # split into small pieces and keep the ones outside
                nsub = max(2, int((ub - ua) / 0.32))
                edges = np.linspace(ua, ub, nsub + 1)
                for a, b in zip(edges[:-1], edges[1:]):
                    cu, cv = (a + b) / 2, v + h / 2
                    o_in = False
                    for o in openings:
                        o_in |= bool(o.inside(np.array([cu, a + 0.04, b - 0.04]), np.array([cv, cv, cv])).any())
                    if not o_in:
                        C.append((cu, cv)); Hs.append(((b - a) / 2, h / 2)); info.append(row)
            else:
                C.append(((ua + ub) / 2, v + h / 2)); Hs.append(((ub - ua) / 2, h / 2)); info.append(row)
            u += L
        v += h
        row += 1
    C = np.array(C); Hs = np.array(Hs)
    if len(C) == 0:
        return None
    gap = 0.012
    centers = origin + C[:, 0:1] * udir + C[:, 1:2] * vdir + ndir * RNG.normal(0, 0.015, (len(C), 1))
    half = np.column_stack([Hs[:, 0] - gap, Hs[:, 1] - gap, np.full(len(C), thick / 2) * RNG.uniform(0.96, 1.02, len(C))])
    axes = np.stack([udir, vdir, ndir], 1)[None].repeat(len(C), 0)
    axes = np.einsum('nij,njk->nik', axes, rot_small(len(C), 0.35))
    if keep is not None:
        sel = keep(centers)
        centers, half, axes = centers[sel], half[sel], axes[sel]
    return centers, half, axes


# --------------------------------------------------------------- sweeps
def sweep(path, nrm, bin_, profile, closed_path=False):
    """profile (m,2) in (nrm, bin) coordinates -> quads."""
    path = np.asarray(path, float); n = len(path); m = len(profile)
    V = path[:, None, :] + profile[None, :, 0:1] * nrm[:, None, :] + profile[None, :, 1:2] * bin_[:, None, :]
    V = V.reshape(-1, 3)
    F = []
    rng_n = n if closed_path else n - 1
    for i in range(rng_n):
        i2 = (i + 1) % n
        for j in range(m):
            j2 = (j + 1) % m
            F.append([i * m + j, i * m + j2, i2 * m + j2])
            F.append([i * m + j, i2 * m + j2, i2 * m + j])
    if not closed_path:
        # caps (fan)
        c0 = len(V); c1 = c0 + 1
        V = np.vstack([V, path[0], path[-1]])
        for j in range(m):
            F.append([c0, (j + 1) % m, j])
            F.append([c1, (n - 1) * m + j, (n - 1) * m + (j + 1) % m])
    F = np.array(F)
    # fix winding by checking against path-local centre for the first ring
    return V, F


def frames_2d(poly2, origin, udir, vdir):
    """for a planar polyline in (u,v), return 3D path, in-plane normals (to the left), wall normal."""
    P = origin + poly2[:, 0:1] * udir + poly2[:, 1:2] * vdir
    T = np.gradient(poly2, axis=0)
    T /= np.linalg.norm(T, axis=1, keepdims=True) + 1e-9
    N2 = np.column_stack([-T[:, 1], T[:, 0]])          # left normal in plane
    N = N2[:, 0:1] * udir + N2[:, 1:2] * vdir
    B = np.repeat(np.cross(udir, vdir)[None], len(P), 0)
    return P, N, B


def molding_profile(kind='frame', s=1.0):
    if kind == 'frame':      # chamfered reveal (n>0 = into the wall/away from the opening)
        P = [(-0.06, -0.62), (0.4, -0.62), (0.4, 0.62), (-0.06, 0.62), (-0.26, 0.42), (-0.26, -0.42)]
    elif kind == 'roll':
        a = np.linspace(0, 2 * np.pi, 12, endpoint=False)
        P = list(zip(0.16 * np.cos(a), 0.16 * np.sin(a)))
    elif kind == 'bar':      # tracery bar
        P = [(-0.09, -0.16), (0.09, -0.16), (0.09, 0.16), (-0.09, 0.16)]
    elif kind == 'rib':      # vault rib: pointed section hanging below the vault
        P = [(-0.22, 0.0), (0.22, 0.0), (0.18, -0.25), (0.06, -0.48), (-0.06, -0.48), (-0.18, -0.25)]
    elif kind == 'string':   # string course
        P = [(-0.05, 0.0), (0.0, 0.18), (0.22, 0.12), (0.3, 0.0), (0.22, -0.06), (0.0, -0.08)]
    return np.array(P) * s


# --------------------------------------------------------------- piers
def lathe(profile_rz, nseg=24, center=(0, 0, 0)):
    """profile list of (r, z) from bottom to top -> revolved mesh."""
    pr = np.array(profile_rz, float)
    a = np.linspace(0, 2 * np.pi, nseg, endpoint=False)
    V = np.zeros((len(pr), nseg, 3))
    V[..., 0] = pr[:, 0:1] * np.cos(a)
    V[..., 1] = pr[:, 0:1] * np.sin(a)
    V[..., 2] = pr[:, 1:2]
    V = V.reshape(-1, 3) + np.asarray(center)
    F = []
    for i in range(len(pr) - 1):
        for j in range(nseg):
            j2 = (j + 1) % nseg
            a0, a1, b0, b1 = i * nseg + j, i * nseg + j2, (i + 1) * nseg + j, (i + 1) * nseg + j2
            F += [[a0, a1, b1], [a0, b1, b0]]
    # caps
    c0 = len(V); V = np.vstack([V, [center[0], center[1], center[2] + pr[0, 1]],
                                [center[0], center[1], center[2] + pr[-1, 1]]])
    for j in range(nseg):
        j2 = (j + 1) % nseg
        F.append([c0, j2, j])
        F.append([c0 + 1, (len(pr) - 1) * nseg + j, (len(pr) - 1) * nseg + j2])
    return V, np.array(F)


def compound_pier(mb, x, y, h_cap, h_shaft_top, big=False, nave_side=1.0):
    r = 1.15 if big else 0.95
    core = [(r + 0.45, 0.0), (r + 0.45, 0.55), (r + 0.28, 0.62), (r + 0.28, 1.1), (r + 0.12, 1.25),
            (r, 1.35), (r, h_cap - 0.7), (r + 0.12, h_cap - 0.55), (r + 0.35, h_cap - 0.2),
            (r + 0.5, h_cap - 0.05), (r + 0.5, h_cap + 0.25), (r + 0.3, h_cap + 0.3)]
    V, F = lathe(core, 32, (x, y, 0)); mb.add(V, F, kind=0.0)
    # attached shafts
    for k in range(8):
        a = k * np.pi / 4
        rs = 0.26 if k % 2 == 0 else 0.17
        cx, cy = x + (r + 0.05) * math.cos(a), y + (r + 0.05) * math.sin(a)
        prof = [(rs + 0.14, 1.2), (rs, 1.4), (rs, h_cap - 0.7), (rs + 0.18, h_cap - 0.35), (rs + 0.18, h_cap)]
        V, F = lathe(prof, 12, (cx, cy, 0)); mb.add(V, F, kind=0.0)
    # tall vault shaft on the nave face up to the vault springing
    sx = x - nave_side * (r + 0.1)
    prof = [(0.3, h_cap + 0.25), (0.22, h_cap + 0.5), (0.22, h_shaft_top - 0.9), (0.42, h_shaft_top - 0.4),
            (0.48, h_shaft_top), (0.3, h_shaft_top + 0.1)]
    V, F = lathe(prof, 14, (sx, y, 0)); mb.add(V, F, kind=0.0)
    for dy in (-0.42, 0.42):
        prof = [(0.13, h_cap + 0.3), (0.13, h_shaft_top - 0.6), (0.25, h_shaft_top - 0.2), (0.25, h_shaft_top)]
        V, F = lathe(prof, 10, (sx + nave_side * 0.15, y + dy, 0)); mb.add(V, F, kind=0.0)


# --------------------------------------------------------------- vault
def arch_height(t, span, rise):
    """pointed arch profile: t in [-span/2, span/2] -> height (0 at springing)."""
    a = np.abs(t)
    hs = span / 2
    # equilateral-ish pointed: circle radius R through (hs,0) and (0,rise), centre on the axis z=0
    R = (hs ** 2 + rise ** 2) / (2 * hs) if rise < hs else None
    if R is not None:
        c = hs - R
        return np.sqrt(np.maximum(R ** 2 - (a - c) ** 2, 0))
    # pointed: centre at (hs - R, 0) with R chosen so apex height = rise
    R = (hs ** 2 + rise ** 2) / (2 * hs)
    c = hs - R
    return np.sqrt(np.maximum(R ** 2 - (a - c) ** 2, 0))


def vault_bay(mb_surf, mb_ribs, x0, x1, y0, y1, spring, apex, missing=None, res=0.32, piece_sink=None, bay=-1):
    W, L = x1 - x0, y1 - y0
    rise = apex - spring
    nx = max(8, int(W / res)); ny = max(6, int(L / res))
    xs = np.linspace(x0, x1, nx + 1); ys = np.linspace(y0, y1, ny + 1)
    X, Y = np.meshgrid(xs, ys, indexing='ij')
    zx = arch_height(X - (x0 + x1) / 2, W, rise)
    zy = arch_height(Y - (y0 + y1) / 2, L, rise * 1.0)
    # stilt the narrow cells so their apex matches
    zy = zy * rise / max(zy.max(), 1e-6)
    Z = spring + np.maximum(zx, zy)
    V = np.stack([X, Y, Z], -1)
    # faces, optionally missing cells
    F = []
    keep = np.ones((nx, ny), bool)
    if missing is not None:
        cx = (X[:-1, :-1] + X[1:, 1:]) / 2; cy = (Y[:-1, :-1] + Y[1:, 1:]) / 2
        keep = ~missing(cx, cy)
    if piece_sink is not None:
        # vault becomes destructible fragments (voronoi chunks in plan)
        seeds = np.column_stack([RNG.uniform(x0, x1, 26), RNG.uniform(y0, y1, 26)])
        cx = (X[:-1, :-1] + X[1:, 1:]) / 2; cy = (Y[:-1, :-1] + Y[1:, 1:]) / 2
        d = (cx[..., None] - seeds[:, 0]) ** 2 + (cy[..., None] - seeds[:, 1]) ** 2
        lab = d.argmin(-1)
        for s in range(len(seeds)):
            cells = np.argwhere((lab == s) & keep)
            if len(cells) == 0:
                continue
            pv, pf = shell_from_cells(V, cells, 0.45)
            piece_sink(pv, pf, 'vault', bay)
        return
    vid = lambda i, j: i * (ny + 1) + j
    for i in range(nx):
        for j in range(ny):
            if keep[i, j]:
                F.append([vid(i, j), vid(i + 1, j), vid(i + 1, j + 1), vid(i, j + 1)])
    F = np.array(F)
    if len(F):
        Fv = np.vstack([F[:, [0, 1, 2]], F[:, [0, 2, 3]]])
        # intrados faces downward: flip
        Fv = Fv[:, ::-1]
        # extrados offset 0.45 up
        V2 = V.reshape(-1, 3).copy(); V2[:, 2] += 0.45
        nV = len(V2)
        Fall = np.vstack([Fv, Fv[:, ::-1] + nV])
        mb_surf.add(np.vstack([V.reshape(-1, 3), V2]), Fall, kind=1.0)


def shell_from_cells(V, cells, thick):
    """closed-ish slab for a set of grid cells of the vault surface (top + bottom faces)."""
    nyp = V.shape[1]
    verts = {}
    VV = []; FF = []
    def vid(i, j, top):
        key = (i, j, top)
        if key not in verts:
            p = V[i, j].copy()
            if top:
                p[2] += thick
            verts[key] = len(VV); VV.append(p)
        return verts[key]
    cellset = set(map(tuple, cells))
    for i, j in cells:
        a, b, c, d = (i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)
        FF.append([vid(*d, False), vid(*c, False), vid(*b, False), vid(*a, False)])
        FF.append([vid(*a, True), vid(*b, True), vid(*c, True), vid(*d, True)])
        # side walls where neighbour cell not in the set
        for (di, dj), (p, q) in (((0, -1), (a, b)), ((1, 0), (b, c)), ((0, 1), (c, d)), ((-1, 0), (d, a))):
            if (i + di, j + dj) not in cellset:
                FF.append([vid(*p, False), vid(*q, False), vid(*q, True), vid(*p, True)])
    FF = np.array(FF)
    tris = np.vstack([FF[:, [0, 1, 2]], FF[:, [0, 2, 3]]])
    return np.array(VV), tris


def rib_curves(x0, x1, y0, y1, spring, apex, n=40):
    """diagonal ribs + transverse arch along y0 as 3D polylines."""
    W, L = x1 - x0, y1 - y0
    rise = apex - spring
    xm, ym = (x0 + x1) / 2, (y0 + y1) / 2
    curves = []
    # transverse arch (at y0)
    t = np.linspace(x0, x1, n)
    curves.append(np.column_stack([t, np.full(n, y0), spring + arch_height(t - xm, W, rise)]))
    # diagonals: follow the groin where both barrels meet
    for sgn in (1, -1):
        s = np.linspace(-1, 1, n)
        x = xm + s * W / 2
        y = ym + sgn * s * L / 2
        zx = arch_height(x - xm, W, rise)
        zy = arch_height(y - ym, L, rise)
        zy_full = arch_height(np.linspace(-L / 2, L / 2, 200), L, rise).max()
        zy = zy * rise / zy_full
        curves.append(np.column_stack([x, y, spring + np.maximum(zx, zy) - 0.02]))
    # wall ribs (formerets) along the two side walls
    t = np.linspace(y0, y1, n)
    zy = arch_height(t - ym, L, rise)
    zy = zy * rise / max(zy.max(), 1e-6)
    for xw in (x0, x1):
        curves.append(np.column_stack([np.full(n, xw), t, spring + zy]))
    return curves


def rib_sweep(curve, kind='rib', s=1.0):
    P = curve
    T = np.gradient(P, axis=0); T /= np.linalg.norm(T, axis=1, keepdims=True)
    # binormal: horizontal perpendicular
    up = np.array([0, 0, 1.0])
    B = np.cross(T, up)
    bad = np.linalg.norm(B, axis=1) < 1e-4
    B[bad] = np.array([1.0, 0, 0])
    B /= np.linalg.norm(B, axis=1, keepdims=True)
    N = np.cross(B, T)          # points "up/out" of the curve plane
    prof = molding_profile(kind, s)
    # profile x along B (width), y along N (depth; negative hangs below)
    return sweep(P, B, N, prof)


# --------------------------------------------------------------- the build
class Cathedral:
    def __init__(self):
        self.static = MB()       # ashlar blocks (static)
        self.detail = MB()       # piers, mouldings, tracery, ribs
        self.vault = MB()
        self.roof = MB()
        self.timber = MB()
        self.glass = MB()
        self.rubble = MB()
        self.pieces = []         # destructible pieces: dict(V, F, kind, bay, side, center)

    # ------------------------------------------------------- utilities
    def add_blocks(self, res, mb=None, destructible=None, tag='wall', bay=-1, side=0):
        if res is None:
            return
        centers, half, axes = res
        if destructible is not None:
            for c, h, a in zip(centers, half, axes):
                V, F = boxes(c[None], h[None], a[None], bevel=0.035)
                self.pieces.append(dict(V=V, F=F, kind=tag, bay=bay, side=side, center=c, half=h))
            return
        V, F = plain_boxes(centers, half, axes)
        n = len(centers)
        rnd = np.repeat(RNG.random(n), 8)
        (mb or self.static).add(V, F, blockrand=rnd, kind=np.zeros(len(V)))

    def add_piece(self, V, F, kind, bay, side=0):
        V = np.asarray(V, float)
        self.pieces.append(dict(V=V, F=np.asarray(F), kind=kind, bay=bay, side=side, center=V.mean(0),
                                half=(V.max(0) - V.min(0)) / 2))

    def arch_molding(self, arch, origin, udir, vdir, mb=None, kind='frame', s=1.0, piece=None):
        poly = arch.outline(28)
        P, N, B = frames_2d(poly, np.asarray(origin, float), np.asarray(udir, float), np.asarray(vdir, float))
        # N is the left normal of the outline travelling left->right over the top: points into the opening;
        # mouldings expect n>0 into the wall -> flip
        V, F = sweep(P, -N, B, molding_profile(kind, s))
        if piece is not None:
            # split moulding into voussoir chunks for the debris
            nseg = len(P); m = len(molding_profile(kind, s))
            for a in range(0, nseg - 1, 6):
                b = min(a + 7, nseg)
                Pv, Fv = sweep(P[a:b], -N[a:b], B[a:b], molding_profile(kind, s))
                self.add_piece(Pv, Fv, 'moulding', piece[0], piece[1])
            return
        (mb or self.detail).add(V, F, kind=1.0)

    def tracery(self, arch, origin, udir, vdir, glass=True, piece=None, rose_like=False):
        """two lancets + oculus inside a window arch, plus stained glass panes."""
        origin = np.asarray(origin, float); udir = np.asarray(udir, float); vdir = np.asarray(vdir, float)
        bars = []
        w = arch.w
        sub_w = (w - 0.18) / 2
        a1 = Arch(arch.uc - w / 4 - 0.045, sub_w, arch.s - 0.6, arch.sill, k=1.0)
        a2 = Arch(arch.uc + w / 4 + 0.045, sub_w, arch.s - 0.6, arch.sill, k=1.0)
        bars += [a1.outline(20), a2.outline(20)]
        # mullion between
        bars.append(np.array([(arch.uc, arch.sill), (arch.uc, a1.apex - 0.2)]))
        # oculus
        top = arch.apex
        oc_v = (a1.apex + top) / 2 - 0.05
        oc_r = min((top - a1.apex) * 0.42, w * 0.22)
        t = np.linspace(0, 2 * np.pi, 33)
        bars.append(np.column_stack([arch.uc + oc_r * np.cos(t), oc_v + oc_r * np.sin(t)]))
        # trefoil inside the oculus
        for k in range(3):
            ang = np.pi / 2 + k * 2 * np.pi / 3
            cu, cv = arch.uc + oc_r * 0.42 * np.cos(ang), oc_v + oc_r * 0.42 * np.sin(ang)
            bars.append(np.column_stack([cu + oc_r * 0.4 * np.cos(t), cv + oc_r * 0.4 * np.sin(t)]))
        for poly in bars:
            P, N, B = frames_2d(poly, origin, udir, vdir)
            V, F = sweep(P, N, B, molding_profile('bar', 0.8))
            if piece is not None:
                self.add_piece(V, F, 'tracery', piece[0], piece[1])
            else:
                self.detail.add(V, F, kind=2.0)
        if glass:
            # glass pane: fan triangulation of the arch outline, slightly behind the bars
            poly = arch.outline(24)
            c = np.array([arch.uc, (arch.sill + arch.apex) / 2])
            P2 = np.vstack([c, poly])
            V = origin + P2[:, 0:1] * udir + P2[:, 1:2] * vdir + np.cross(udir, vdir) * 0.05
            F = [[0, i, i + 1] for i in range(1, len(P2) - 1)]
            uv = np.column_stack([(P2[:, 0] - arch.uc) / arch.w, (P2[:, 1] - arch.sill) / (arch.apex - arch.sill)])
            seed = RNG.random()
            if piece is not None:
                self.add_piece(V, F, 'glass', piece[0], piece[1])
            else:
                self.glass.add(V, F, guv=np.column_stack([uv, np.full(len(uv), seed)]))

    # ------------------------------------------------------- nave
    def nave(self):
        for i in range(N_BAYS):
            y0 = Y_WEST + i * BAY
            for side in (-1, 1):
                self.nave_wall_bay(i, y0, side)
                self.aisle_bay(i, y0, side)
            # vault
            x0, x1 = -NX + 0.75, NX - 0.75
            missing = None
            if i in RUINED_VAULTS:
                yc = y0 + BAY / 2
                def missing(cx, cy, yc=yc, i=i):
                    n = np.sin(cx * 0.9 + i) * 1.4 + np.cos(cy * 1.3) * 1.2
                    return (np.abs(cx) < 5.5 + n) & (np.abs(cy - yc) < 3.0 + 0.5 * n)
            if i in DESTROY_BAYS:
                vault_bay(None, None, x0, x1, y0, y0 + BAY, H_VAULT_SPRING, H_VAULT_APEX, missing=missing,
                          piece_sink=lambda V, F, k, b: self.add_piece(V, F, k, b), bay=i)
            else:
                vault_bay(self.vault, None, x0, x1, y0, y0 + BAY, H_VAULT_SPRING, H_VAULT_APEX, missing=missing)
            for c in rib_curves(x0, x1, y0, y0 + BAY, H_VAULT_SPRING, H_VAULT_APEX):
                V, F = rib_sweep(c, 'rib')
                if i in DESTROY_BAYS or i in RUINED_VAULTS:
                    # ribs in ruined bays: keep only the springers (lower thirds)
                    keep_n = len(c) // 3
                    for part in (c[:keep_n], c[-keep_n:]):
                        V, F = rib_sweep(part, 'rib')
                        if i in DESTROY_BAYS:
                            self.add_piece(V, F, 'rib', i)
                        else:
                            self.detail.add(V, F, kind=1.0)
                else:
                    self.detail.add(V, F, kind=1.0)
            # aisle vaults
            for side in (-1, 1):
                ax0, ax1 = sorted((side * (NX + 0.8), side * (AX - 0.7)))
                vault_bay(self.vault, None, ax0, ax1, y0, y0 + BAY, 9.0, 13.6)
                for c in rib_curves(ax0, ax1, y0, y0 + BAY, 9.0, 13.6):
                    V, F = rib_sweep(c, 'rib', 0.8)
                    self.detail.add(V, F, kind=1.0)
        # piers
        for i in range(N_BAYS + 1):
            y = Y_WEST + i * BAY
            for side in (-1, 1):
                compound_pier(self.detail, side * NX, y, H_ARC, H_VAULT_SPRING, big=(i == N_BAYS), nave_side=side)
                # aisle wall responds
                prof = [(0.5, 0.0), (0.5, 0.5), (0.35, 0.6), (0.35, 8.5), (0.55, 9.0), (0.55, 9.3)]
                V, F = lathe(prof, 12, (side * (AX - 0.62), y, 0)); self.detail.add(V, F, kind=0.0)

    def nave_wall_bay(self, i, y0, side):
        """clerestory/triforium/arcade wall between piers i and i+1."""
        x = side * NX
        origin = np.array([x, y0, 0.0])
        udir = np.array([0, 1.0, 0]); vdir = np.array([0, 0, 1.0])
        if side < 0:
            pass
        W = BAY
        pier_r = 1.25 if i < N_BAYS - 1 else 1.25
        arc = Arch(W / 2, W - 2 * pier_r - 0.2, H_ARC, -1.0, k=0.82)
        trif = [Arch(W / 2 + d, 1.05, H_TRIF0 + 1.6, H_TRIF0 + 0.2, k=0.75) for d in (-1.75, 0.0, 1.75)]
        cler = Arch(W / 2, 3.9, 26.4, H_CLER_SILL, k=1.0)
        piers = [Rect(-1, pier_r + 0.05, -1, H_ARC + 0.3), Rect(W - pier_r - 0.05, W + 1, -1, H_ARC + 0.3)]
        openings = [arc, cler] + trif + piers
        dest = i in DESTROY_BAYS
        # split: everything above the arcade apex is destructible in destroyed bays
        res = ashlar_panel(origin + np.array([-WALL_T / 2 * 0, 0, 0]) + np.array([0, 0, 0]), udir, vdir, W, H_WALL_TOP,
                           WALL_T, openings)
        if res is not None:
            # offset wall so it is centred on x
            centers, half, axes = res
            if dest:
                hi = centers[:, 2] > arc.apex + 0.6
                self.add_blocks((centers[~hi], half[~hi], axes[~hi]))
                self.add_blocks((centers[hi], half[hi], axes[hi]), destructible=True, tag='wall', bay=i, side=side)
            else:
                self.add_blocks(res)
        # wall-plane normal for mouldings = udir x vdir = +x ; place mouldings on the wall centre
        o = origin
        self.arch_molding(arc, o, udir, vdir, kind='frame', s=1.05)
        for a in trif:
            self.arch_molding(a, o, udir, vdir, kind='frame', s=0.55, piece=(i, side) if dest else None)
        self.arch_molding(cler, o, udir, vdir, kind='frame', s=0.8, piece=(i, side) if dest else None)
        self.tracery(cler, o, udir, vdir, glass=True, piece=(i, side) if dest else None)
        # string courses
        for zc in (H_TRIF0 - 0.1, H_CLER_SILL - 0.25):
            P = np.array([[x, y0, zc], [x, y0 + BAY, zc]])
            for off in (-1, 1):
                Pp = P + np.array([off * 0.62 * 1.0, 0, 0])
                V, F = sweep(np.linspace(Pp[0], Pp[1], 2), np.repeat([[0, 0, 1.0]], 2, 0),
                             np.repeat([[off * 1.0, 0, 0]], 2, 0), molding_profile('string', 1.0)[:, ::-1] * np.array([1, 1]))
                if dest:
                    self.add_piece(V, F, 'string', i, side)
                else:
                    self.detail.add(V, F, kind=1.0)

    def aisle_bay(self, i, y0, side):
        x = side * AX
        origin = np.array([x, y0, 0.0])
        udir = np.array([0, 1.0, 0]); vdir = np.array([0, 0, 1.0])
        win = Arch(BAY / 2, 3.1, 9.2, 3.4, k=1.0)
        res = ashlar_panel(origin, udir, vdir, BAY, H_AISLE_WALL, 1.4, [win])
        self.add_blocks(res)
        self.arch_molding(win, origin, udir, vdir, kind='frame', s=0.8)
        self.tracery(win, origin, udir, vdir, glass=True)
        # buttress pier + pinnacle
        by = y0
        dest = i in DESTROY_BAYS
        self.buttress(side, by, flyer_piece=(i, side) if dest else None)
        if i == N_BAYS - 1:
            self.buttress(side, y0 + BAY)
        # lean-to aisle roof
        self.aisle_roof(i, y0, side)

    def buttress(self, side, y, flyer_piece=None):
        xb0 = AX + 0.7
        steps = [(0.0, 9.0, 3.4), (9.0, 17.0, 2.8), (17.0, 24.0, 2.2)]
        for z0, z1, d in steps:
            c = np.array([side * (xb0 + d / 2), y, (z0 + z1) / 2])
            half = np.array([d / 2, 1.15, (z1 - z0) / 2])
            res = ashlar_panel(np.array([side * xb0, y - 1.15, z0]), np.array([0, 1.0, 0]), np.array([0, 0, 1.0]),
                               2.3, z1 - z0, d, [], course=0.6)
            if res is not None:
                cc, hh, aa = res
                cc = cc + np.array([side * d / 2, 0, 0])
                self.add_blocks((cc, hh, aa))
            # sloped weathering cap
            V, F = boxes(np.array([[side * (xb0 + d / 2 + 0.1), y, z1 + 0.15]]), np.array([[d / 2 + 0.15, 1.25, 0.18]]))
            self.detail.add(V, F, kind=1.0)
        # pinnacle
        px = side * (xb0 + 1.1)
        V, F = lathe([(0.75, 24.3), (0.75, 26.5), (0.9, 26.7), (0.9, 27.0), (0.55, 27.1), (0.02, 32.5)], 8, (px, y, 0))
        self.detail.add(V, F, kind=1.0)
        for k in range(4):           # crockets
            for zc in (28.2, 29.6, 31.0):
                rr = 0.55 * (32.5 - zc) / 5.4
                a = k * np.pi / 2 + np.pi / 4
                c = np.array([px + rr * np.cos(a), y + rr * np.sin(a), zc])
                V, F = boxes(c[None], np.array([[0.14, 0.14, 0.2]]), bevel=0.05)
                self.detail.add(V, F, kind=1.0)
        # flying buttresses (two flyers)
        for z_wall, z_but in ((28.6, 22.2), (32.2, 25.0)):
            x_wall = side * (NX + WALL_T / 2)
            x_but = side * xb0
            n = 24
            t = np.linspace(0, 1, n)
            # quarter-ellipse arch under the flyer
            xs = x_but + (x_wall - x_but) * t
            zs = z_but + (z_wall - z_but) * t + 2.2 * np.sin(np.pi * t) * 0.6
            P = np.column_stack([xs, np.full(n, y), zs])
            T = np.gradient(P, axis=0); T /= np.linalg.norm(T, axis=1, keepdims=True)
            B = np.repeat([[0, 1.0, 0]], n, 0)
            N = np.cross(B, T) * side
            prof = np.array([(-0.55, -0.42), (0.6, -0.42), (0.75, -0.25), (0.75, 0.25), (0.6, 0.42), (-0.55, 0.42)])
            if flyer_piece is not None and z_wall > 30:
                for a in range(0, n - 1, 4):
                    b = min(a + 5, n)
                    V, F = sweep(P[a:b], N[a:b], B[a:b], prof)
                    self.add_piece(V, F, 'flyer', flyer_piece[0], flyer_piece[1])
            else:
                V, F = sweep(P, N, B, prof)
                self.detail.add(V, F, kind=1.0)

    def aisle_roof(self, i, y0, side):
        x_in, x_out = side * (NX + WALL_T / 2), side * (AX + 0.9)
        z_in, z_out = 20.0, 15.6
        dest = i in DESTROY_BAYS
        n = 12
        for k in range(n):
            ya, yb = y0 + k * BAY / n, y0 + (k + 1) * BAY / n
            # slab tiles strip
            P = np.array([[x_in, ya, z_in], [x_out, ya, z_out], [x_out, yb, z_out], [x_in, yb, z_in]])
            c = P.mean(0)
            d = P[1] - P[0]
            Lx = np.linalg.norm(d)
            axes = np.stack([d / Lx, np.array([0, 1.0, 0]), np.cross(d / Lx, [0, 1.0, 0])], 1)
            if side < 0:
                axes[:, 2] *= -1
            half = np.array([Lx / 2, (yb - ya) / 2 - 0.01, 0.12])
            V, F = boxes(c[None], half[None], axes[None], bevel=0.03)
            self.roof.add(V, F, kind=0.0)

    # ------------------------------------------------------- crossing / transept / choir
    def crossing(self):
        # four big crossing piers already placed at y=-8 (i=N_BAYS); add east pair at y=+8
        for side in (-1, 1):
            compound_pier(self.detail, side * NX, Y_CROSS1, H_ARC, H_VAULT_SPRING, big=True, nave_side=side)
        # ruined crossing tower: walls from 35 to ~58 with a broken top
        for k, (o, u, v) in enumerate(self._square_faces(NX + 0.6, Y_CROSS0 - 0.6, Y_CROSS1 + 0.6)):
            def brk(uu, k=k):
                return 52 + 5 * np.sin(uu * 0.7 + k) + 3 * np.sin(uu * 2.1 + 2 * k) - (8 if k == 1 else 0)
            win = [Arch(8.6 + d, 2.4, 47.0, 40.0, k=1.0) for d in (-4.2, 4.2)]
            res = ashlar_panel(o + np.array([0, 0, 35.0]), u, v, 17.2, 24.0, 1.6,
                               [Above(lambda uu, k=k: brk(uu) - 35.0)] + [Arch(a.uc, a.w, a.s - 35, a.sill - 35, 1.0) for a in win])
            self.add_blocks(res)
        # transept arms
        for side in (-1, 1):
            self.transept(side)
        self.choir()

    def _square_faces(self, hx, y0, y1):
        """origins/udir/vdir for 4 walls of a square tower (outer faces)."""
        return [
            (np.array([-hx, y0, 0]), np.array([1.0, 0, 0]), np.array([0, 0, 1.0])),
            (np.array([hx, y0, 0]), np.array([0, 1.0, 0]), np.array([0, 0, 1.0])),
            (np.array([hx, y1, 0]), np.array([-1.0, 0, 0]), np.array([0, 0, 1.0])),
            (np.array([-hx, y1, 0]), np.array([0, -1.0, 0]), np.array([0, 0, 1.0])),
        ]

    def transept(self, side):
        # side walls at y = -8.6 and +8.6 from x = NX+... to TX; end wall at x = TX
        x0 = NX + 0.7
        L = TX - x0
        for ywall in (Y_CROSS0 - 0.6, Y_CROSS1 + 0.6):
            origin = np.array([side * x0, ywall, 0])
            udir = np.array([side * 1.0, 0, 0]); vdir = np.array([0, 0, 1.0])
            wins = [Arch(L * f, 3.6, 24.5, 17.0, 1.0) for f in (0.3, 0.72)]
            low = [Arch(L * f, 3.0, 8.6, 3.2, 1.0) for f in (0.3, 0.72)]
            res = ashlar_panel(origin, udir, vdir, L, H_WALL_TOP, WALL_T, wins + low)
            self.add_blocks(res)
            for a in wins + low:
                self.arch_molding(a, origin, udir, vdir, kind='frame', s=0.8)
                self.tracery(a, origin, udir, vdir)
        # end wall with rose window and gable
        origin = np.array([side * TX, Y_CROSS0 - 0.6, 0])
        udir = np.array([0, 1.0, 0]); vdir = np.array([0, 0, 1.0])
        W = Y_CROSS1 - Y_CROSS0 + 1.2
        rose = Circle(W / 2, 25.0, 5.2)
        portal = Arch(W / 2, 4.2, 6.5, -1, 1.0)
        gable = Above(lambda u: H_WALL_TOP + (W / 2 - np.abs(u - W / 2)) * 1.4)
        res = ashlar_panel(origin, udir, vdir, W, H_RIDGE + 1, 1.8, [rose, portal, gable])
        self.add_blocks(res)
        self.rose_window(origin, udir, vdir, W / 2, 25.0, 5.2)
        self.arch_molding(portal, origin, udir, vdir, kind='frame', s=1.2)
        self.gable_roof(side * (NX + 0.6), side * TX, Y_CROSS0 - 0.6, Y_CROSS1 + 0.6, axis='x')

    def choir(self):
        for side in (-1, 1):
            for k in range(3):
                y0 = Y_CROSS1 + k * (Y_CHOIR1 - Y_CROSS1) / 3
                L = (Y_CHOIR1 - Y_CROSS1) / 3
                origin = np.array([side * NX, y0, 0])
                udir = np.array([0, 1.0, 0]); vdir = np.array([0, 0, 1.0])
                win = Arch(L / 2, 3.9, 25.6, 14.0, 1.0)
                low = Arch(L / 2, 3.0, 8.0, 3.0, 1.0)
                res = ashlar_panel(origin, udir, vdir, L, H_WALL_TOP, WALL_T, [win, low])
                self.add_blocks(res)
                self.arch_molding(win, origin, udir, vdir, kind='frame', s=0.8)
                self.tracery(win, origin, udir, vdir)
                self.arch_molding(low, origin, udir, vdir, kind='frame', s=0.7)
                self.buttress(side, y0 + L)
                x0, x1 = -NX + 0.75, NX - 0.75
                vault_bay(self.vault, None, x0, x1, y0, y0 + L, H_VAULT_SPRING, H_VAULT_APEX)
                for c in rib_curves(x0, x1, y0, y0 + L, H_VAULT_SPRING, H_VAULT_APEX):
                    V, F = rib_sweep(c, 'rib'); self.detail.add(V, F, kind=1.0)
        # apse: 5 sides of a decagon
        R = NX
        cy = Y_CHOIR1
        angs = np.linspace(0, np.pi, 6)
        for a0, a1 in zip(angs[:-1], angs[1:]):
            p0 = np.array([R * np.cos(a0), cy + R * np.sin(a0), 0])
            p1 = np.array([R * np.cos(a1), cy + R * np.sin(a1), 0])
            u = p1 - p0; L = np.linalg.norm(u); u /= L
            win = Arch(L / 2, 2.4, 26.0, 9.0, 1.1)
            res = ashlar_panel(p0, u, np.array([0, 0, 1.0]), L, H_WALL_TOP, WALL_T, [win])
            self.add_blocks(res)
            self.arch_molding(win, p0, u, np.array([0, 0, 1.0]), kind='frame', s=0.7)
            self.tracery(win, p0, u, np.array([0, 0, 1.0]))
        self.gable_roof(-NX - 0.6, NX + 0.6, Y_CROSS1, Y_CHOIR1, axis='y', hip_end=True)

    def rose_window(self, origin, udir, vdir, uc, vc, r):
        origin = np.asarray(origin, float)
        t = np.linspace(0, 2 * np.pi, 73)
        rings = [r, r * 0.62, r * 0.25]
        for rr in rings:
            poly = np.column_stack([uc + rr * np.cos(t), vc + rr * np.sin(t)])
            P, N, B = frames_2d(poly, origin, udir, vdir)
            V, F = sweep(P, -N, B, molding_profile('bar', 1.4 if rr == r else 0.9))
            self.detail.add(V, F, kind=2.0)
        for k in range(16):
            a = k * 2 * np.pi / 16
            poly = np.array([(uc + r * 0.25 * np.cos(a), vc + r * 0.25 * np.sin(a)),
                             (uc + r * np.cos(a), vc + r * np.sin(a))])
            P, N, B = frames_2d(poly, origin, udir, vdir)
            V, F = sweep(P, N, B, molding_profile('bar', 0.8))
            self.detail.add(V, F, kind=2.0)
            # petal arcs
            a2 = a + np.pi / 16
            cu, cv = uc + r * 0.8 * np.cos(a2), vc + r * 0.8 * np.sin(a2)
            pr = r * 0.17
            poly = np.column_stack([cu + pr * np.cos(t[::3]), cv + pr * np.sin(t[::3])])
            P, N, B = frames_2d(poly, origin, udir, vdir)
            V, F = sweep(P, N, B, molding_profile('bar', 0.6))
            self.detail.add(V, F, kind=2.0)
        # glass disc
        n = 64
        tt = np.linspace(0, 2 * np.pi, n, endpoint=False)
        P2 = np.vstack([[uc, vc], np.column_stack([uc + r * np.cos(tt), vc + r * np.sin(tt)])])
        V = origin + P2[:, 0:1] * udir + P2[:, 1:2] * vdir + np.cross(udir, vdir) * 0.06
        F = [[0, 1 + i, 1 + (i + 1) % n] for i in range(n)]
        uv = np.column_stack([(P2[:, 0] - uc) / r, (P2[:, 1] - vc) / r, np.full(len(P2), 2.0)])
        self.glass.add(V, F, guv=uv)

    # ------------------------------------------------------- west front
    def west_front(self):
        y = Y_WEST
        # central wall between towers with portal, rose and gable
        origin = np.array([-NX + 0.0, y - 0.6, 0]); udir = np.array([1.0, 0, 0]); vdir = np.array([0, 0, 1.0])
        W = 2 * NX
        portal = Arch(W / 2, 5.2, 8.0, -1, 1.0)
        rose = Circle(W / 2, 25.5, 5.6)
        gable = Above(lambda u: H_WALL_TOP + 1 + (W / 2 - np.abs(u - W / 2)) * 1.6)
        res = ashlar_panel(origin, udir, vdir, W, H_RIDGE + 1, 2.0, [portal, rose, gable])
        self.add_blocks(res)
        self.rose_window(origin + np.array([0, -0.4, 0]), udir, vdir, W / 2, 25.5, 5.6)
        for k, s in enumerate((1.6, 1.35, 1.1)):
            a = Arch(W / 2, 5.2 + 0.9 * (2 - k), 8.0, -1, 1.0)
            self.arch_molding(a, origin + np.array([0, -0.9 + 0.4 * k, 0]), udir, vdir, kind='frame', s=s)
        # gallery of kings: small arcade band
        for k in range(9):
            a = Arch(1.0 + k * 1.75, 1.1, 16.5, 14.5, 0.8)
            self.arch_molding(a, origin + np.array([0, -1.05, 0]), udir, vdir, kind='frame', s=0.45)
        # towers
        for side in (-1, 1):
            self.tower(side)

    def tower(self, side):
        x0, x1 = sorted((side * (NX - 0.4), side * (AX + 1.0)))
        y0, y1 = Y_WEST - 8.0, Y_WEST + 0.4
        hx = (x1 - x0) / 2; cx = (x0 + x1) / 2
        H = 62.0
        faces = [
            (np.array([x0, y0, 0]), np.array([1.0, 0, 0]), x1 - x0),
            (np.array([x1, y0, 0]), np.array([0, 1.0, 0]), y1 - y0),
            (np.array([x1, y1, 0]), np.array([-1.0, 0, 0]), x1 - x0),
            (np.array([x0, y1, 0]), np.array([0, -1.0, 0]), y1 - y0),
        ]
        for fi, (o, u, L) in enumerate(faces):
            ops = [Arch(L / 2 - 1.4, 1.7, 54.5, 46.0, 1.2), Arch(L / 2 + 1.4, 1.7, 54.5, 46.0, 1.2),
                   Arch(L / 2, 2.0, 33.0, 26.0, 1.0)]
            if fi == 0:
                ops.append(Arch(L / 2, 3.4, 6.8, -1, 1.0))
            res = ashlar_panel(o, u, np.array([0, 0, 1.0]), L, H, 1.8, ops)
            self.add_blocks(res)
            for a in ops:
                self.arch_molding(a, o, u, np.array([0, 0, 1.0]), kind='frame', s=0.85)
            # corner buttresses (stepped, rising to pinnacles)
        for cxs in (x0, x1):
            for cys in (y0, y1):
                for (z0, z1, hw) in ((0.0, 22.0, 1.45), (22.0, 44.0, 1.2), (44.0, 60.0, 0.95)):
                    res = ashlar_panel(np.array([cxs - hw, cys, z0]), np.array([1.0, 0, 0]), np.array([0, 0, 1.0]),
                                       2 * hw, z1 - z0, 2 * hw, [], course=0.6, blen=(0.7, 1.2))
                    self.add_blocks(res)
                    V, F = boxes(np.array([[cxs, cys, z1 + 0.12]]), np.array([[hw + 0.12, hw + 0.12, 0.14]]), bevel=0.04)
                    self.detail.add(V, F, kind=1.0)
                V, F = lathe([(1.0, 60.0), (1.0, 64.0), (1.15, 64.3), (0.6, 64.6), (0.02, 72.0)], 8, (cxs, cys, 0))
                self.detail.add(V, F, kind=1.0)
        # parapet + spire (one broken)
        V, F = boxes(np.array([[cx, (y0 + y1) / 2, H + 0.6]]), np.array([[hx + 0.5, (y1 - y0) / 2 + 0.5, 0.6]]))
        self.detail.add(V, F, kind=1.0)
        top = 108.0 if side < 0 else 84.0
        r0 = min(hx, (y1 - y0) / 2) - 0.6
        prof = [(r0, H), (r0, H + 1.5)]
        for z in np.linspace(H + 1.5, top, 14):
            f = (z - H - 1.5) / (108.0 - H - 1.5)
            prof.append((max(r0 * (1 - f), 0.05), z))
        V, F = lathe(prof, 8, (cx, (y0 + y1) / 2, 0))
        self.detail.add(V, F, kind=1.0)
        if side > 0:
            # broken stump: jagged ring of blocks at the break
            for k in range(10):
                a = k * 2 * np.pi / 10
                rr = r0 * (1 - (top - H - 1.5) / (108 - H - 1.5))
                c = np.array([cx + rr * np.cos(a), (y0 + y1) / 2 + rr * np.sin(a), top + RNG.uniform(-0.4, 1.4)])
                V, F = boxes(c[None], np.array([[0.5, 0.4, RNG.uniform(0.4, 1.2)]]), rot_small(1, 12))
                self.detail.add(V, F, kind=0.0)
        # spire crockets & lucarnes
        for k in range(8):
            a = k * 2 * np.pi / 8 + np.pi / 8
            for z in np.arange(H + 5, top - 2, 4.5):
                f = (z - H - 1.5) / (108.0 - H - 1.5)
                rr = r0 * (1 - f) * 0.95
                c = np.array([cx + rr * np.cos(a), (y0 + y1) / 2 + rr * np.sin(a), z])
                V, F = boxes(c[None], np.array([[0.22, 0.22, 0.3]]), bevel=0.06)
                self.detail.add(V, F, kind=1.0)

    # ------------------------------------------------------- roofs
    def gable_roof(self, xa, xb, ya, yb, axis='y', hip_end=False, holes=None, dest_bays=None):
        """steep gable roof covering a rectangle, made of slate courses (boxes)."""
        if axis == 'y':
            span = abs(xb - xa); xm = (xa + xb) / 2
            n_c = int((yb - ya) / 0.9)
            for side in (-1, 1):
                for k in range(n_c):
                    ya_, yb_ = ya + k * (yb - ya) / n_c, ya + (k + 1) * (yb - ya) / n_c
                    p0 = np.array([xm + side * (span / 2 + 0.6), (ya_ + yb_) / 2, H_WALL_TOP])
                    p1 = np.array([xm, (ya_ + yb_) / 2, H_RIDGE])
                    self._roof_strip(p0, p1, (yb_ - ya_) / 2, side, holes, dest_bays)
        else:
            span = abs(yb - ya); ym = (ya + yb) / 2
            x0, x1 = sorted((xa, xb))
            n_c = int((x1 - x0) / 0.9)
            for side in (-1, 1):
                for k in range(n_c):
                    xa_, xb_ = x0 + k * (x1 - x0) / n_c, x0 + (k + 1) * (x1 - x0) / n_c
                    p0 = np.array([(xa_ + xb_) / 2, ym + side * (span / 2 + 0.6), H_WALL_TOP])
                    p1 = np.array([(xa_ + xb_) / 2, ym, H_RIDGE])
                    self._roof_strip(p0, p1, (xb_ - xa_) / 2, side, holes, dest_bays, axis='x')

    def _roof_strip(self, p0, p1, halfw, side, holes, dest_bays, axis='y'):
        d = p1 - p0; L = np.linalg.norm(d); du = d / L
        along = np.array([0, 1.0, 0]) if axis == 'y' else np.array([1.0, 0, 0])
        nrm = np.cross(du, along)
        if nrm[2] < 0:
            nrm = -nrm
        # rows of slates along the slope
        nrow = int(L / 1.1)
        for r in range(nrow):
            c = p0 + du * (r + 0.5) * L / nrow + nrm * 0.25
            if holes is not None and holes(c):
                continue
            ax = np.stack([du, along, nrm], 1)
            V, F = boxes(c[None], np.array([[L / nrow / 2 + 0.05, halfw - 0.01, 0.09]]), ax[None], bevel=0.02)
            bay = self._bay_of(c)
            if dest_bays is not None and bay in dest_bays:
                self.add_piece(V, F, 'roof', bay, int(np.sign(c[0])))
            else:
                self.roof.add(V, F, kind=1.0)

    def _bay_of(self, c):
        if c[1] < Y_WEST or c[1] > Y_CROSS0:
            return -1
        return int((c[1] - Y_WEST) // BAY)

    def nave_roof(self):
        def holes(c):
            # long-collapsed roof above bays 5-6 and the crossing
            y = c[1]
            n = np.sin(c[0] * 0.8) * 1.5 + np.sin(c[1] * 0.37) * 2.0
            return (y > Y_WEST + 5 * BAY - 1.0 + n) & (y < Y_CROSS1 + 2.0 + n) & (abs(c[0]) < 7.5 + n)
        self.gable_roof(-NX - 0.6, NX + 0.6, Y_WEST, Y_CROSS0, axis='y', holes=holes, dest_bays=DESTROY_BAYS)
        # timber trusses visible through the holes (some broken)
        for k in range(int((Y_CROSS0 - Y_WEST) / 2.4) + 1):
            y = Y_WEST + 1.2 + k * 2.4
            broken = (Y_WEST + 5 * BAY - 1 < y < Y_CROSS0 + 1)
            for side in (-1, 1):
                p0 = np.array([side * (NX + 0.5), y, H_WALL_TOP])
                p1 = np.array([0.0, y, H_RIDGE - 0.4])
                if broken:
                    f = RNG.uniform(0.25, 0.7)
                    p1 = p0 + (p1 - p0) * f + RNG.normal(0, 0.3, 3)
                d = p1 - p0; L = np.linalg.norm(d)
                ax = np.stack([d / L, np.array([0, 1.0, 0]), np.cross(d / L, [0, 1.0, 0])], 1)
                V, F = boxes(((p0 + p1) / 2)[None], np.array([[L / 2, 0.16, 0.22]]), ax[None], bevel=0.03)
                bay = self._bay_of(p0)
                if bay in DESTROY_BAYS and not broken:
                    self.add_piece(V, F, 'beam', bay, side)
                else:
                    self.timber.add(V, F, kind=0.0)
            # tie beam
            if not (Y_WEST + 5 * BAY - 1 < y < Y_CROSS0 + 1):
                V, F = boxes(np.array([[0, y, H_WALL_TOP + 0.3]]), np.array([[NX + 0.4, 0.17, 0.2]]))
                self.timber.add(V, F, kind=0.0)

    # ------------------------------------------------------- floor clutter
    def rubble_piles(self):
        """old collapse debris on the floor under the roof hole + fallen beams."""
        centers = []
        for _ in range(900):
            # piles mostly near the edges of the nave and aisles below the hole
            y = RNG.uniform(Y_WEST + 4.6 * BAY, Y_CROSS1)
            x = RNG.choice([-1, 1]) * abs(RNG.normal(7.5, 3.0))
            if abs(x) < 4.5 and RNG.random() < 0.8:
                continue
            centers.append((x, y))
        centers = np.array(centers)
        s = RNG.uniform(0.12, 0.6, len(centers))
        z = s * 0.6 + np.maximum(0, 0.9 - 0.25 * np.abs(np.abs(centers[:, 0]) - 7.5)) * RNG.random(len(centers))
        c3 = np.column_stack([centers, z])
        half = np.column_stack([s * RNG.uniform(0.8, 1.6, len(s)), s * RNG.uniform(0.6, 1.3, len(s)), s * RNG.uniform(0.4, 0.9, len(s))])
        V, F = boxes(c3, half, rot_small(len(c3), 25), bevel=0.03)
        self.rubble.add(V, F, blockrand=np.repeat(RNG.random(len(c3)), 24))
        # a fallen column drum line and beams
        for k in range(5):
            c = np.array([RNG.uniform(-12, 12), RNG.uniform(-35, -5), 0.25])
            d = RNG.normal(0, 1, 3); d[2] = 0.1; d /= np.linalg.norm(d)
            L = RNG.uniform(4, 9)
            ax = np.stack([d, np.cross([0, 0, 1.0], d) / np.linalg.norm(np.cross([0, 0, 1.0], d)), np.zeros(3)], 1)
            ax[:, 2] = np.cross(ax[:, 0], ax[:, 1])
            V, F = boxes(c[None], np.array([[L / 2, 0.18, 0.24]]), ax[None])
            self.timber.add(V, F, kind=0.0)

    def build(self):
        self.nave()
        self.crossing()
        self.west_front()
        self.nave_roof()
        # aisle roofs above transept/choir omitted; choir roof built in choir()
        self.rubble_piles()
        return self


def main():
    os.makedirs(OUT, exist_ok=True)
    C = Cathedral().build()
    layers = {}
    for name in ('static', 'detail', 'vault', 'roof', 'timber', 'glass', 'rubble'):
        V, F, A = getattr(C, name).arrays()
        layers[name] = (V, F, A)
        print(name, len(V), 'verts', len(F), 'faces')
    print('pieces', len(C.pieces), sum(len(p['V']) for p in C.pieces), 'verts')
    with open(os.path.join(OUT, 'cathedral.pkl'), 'wb') as f:
        pickle.dump(dict(layers=layers, pieces=C.pieces), f)


if __name__ == '__main__':
    main()
