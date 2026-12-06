"""Rigid-body destruction of the nave (numpy) -> assets/debris.pc2

Pieces (ashlar blocks, tracery, glass panes, vault shells, ribs, roof slabs,
timbers, flying buttresses) are released by
  1. the wings: proximity of every piece to the wing membranes and bones,
     taking the local wing velocity as the initial impulse,
  2. loss of support: blocks above a released block follow in cascade,
     vaults and roof over an opened bay give way,
  3. scheduled events: roof collapse 32.5-34.5 s, the exterior burst at
     35.3 s, the launch at 39.2 s,
and then integrated with gravity, air drag, spin, ground / aisle-roof
contacts (restitution + friction + resting) and collisions with the
dragon's body capsules.
"""
import os
import json
import pickle
import struct
import numpy as np

ASSETS = os.path.join(os.path.dirname(__file__), '..', 'assets')
FPS = 24
F0, F1 = 720, 1000            # simulated frame window (30.0 s - 41.6 s)
SUB = 6
G = np.array([0, 0, -9.81])
RNG = np.random.default_rng(77)
NX, AX = 8.0, 16.0


def ground(x, y):
    ax = np.abs(x)
    inside = (y > -66) & (y < -8)
    z = np.zeros_like(x)
    roof = inside & (ax > 8.6) & (ax < 16.9)
    z = np.where(roof, 20.0 - (ax - 8.6) / (16.9 - 8.6) * 4.4 + 0.1, z)
    return z


def pt_tri_dist(P, A, B, C):
    """distance from points P (n,3) to triangle (A,B,C) (3,) ; returns d (n,), closest point weights"""
    ab = B - A; ac = C - A; ap = P - A
    d1 = ap @ ab; d2 = ap @ ac
    n = np.cross(ab, ac); nn = np.linalg.norm(n) + 1e-9
    # barycentric of projection, clamped (approximate but robust)
    m = np.array([[ab @ ab, ab @ ac], [ab @ ac, ac @ ac]])
    try:
        mi = np.linalg.inv(m)
    except np.linalg.LinAlgError:
        return np.full(len(P), 1e9), np.zeros((len(P), 3))
    uv = np.stack([d1, d2], -1) @ mi.T
    u = np.clip(uv[:, 0], 0, 1); v = np.clip(uv[:, 1], 0, 1)
    s = u + v
    over = s > 1
    u = np.where(over, u / s, u); v = np.where(over, v / s, v)
    Q = A + u[:, None] * ab + v[:, None] * ac
    w = np.stack([1 - u - v, u, v], -1)
    return np.linalg.norm(P - Q, axis=1), w


def seg_dist(P, A, B):
    ab = B - A
    t = np.clip(((P - A) @ ab) / (ab @ ab + 1e-9), 0, 1)
    Q = A + t[:, None] * ab
    return np.linalg.norm(P - Q, axis=1), Q, t


def wing_tris(pts, side):
    g = lambda n, w=1: pts['%s.%s' % (n, side)][w]
    S = pts['humerus.%s' % side][0]
    W = g('wrist', 0)
    tips = [g('f%dc' % i) for i in range(1, 5)]
    knuck = [g('f%da' % i, 0) for i in range(1, 5)]
    H = pts['hips'][0]
    tris = [(W, tips[0], tips[1]), (W, tips[1], tips[2]), (W, tips[2], tips[3]), (S, W, tips[3]), (S, tips[3], H),
            (S, g('radius', 0), W)]
    segs = [(S, g('radius', 0)), (g('radius', 0), W)] + [(knuck[i], tips[i]) for i in range(4)]
    return tris, segs


def body_caps(pts):
    caps = []
    for a, b, r in (('hips', 'chest', 2.6), ('chest', 'neck3', 1.6), ('neck3', 'head', 1.2), ('hips', 'tail6', 1.6)):
        caps.append((pts[a][0], pts[b][0], r))
    return caps


def rotvec_to_mat(w, dt):
    th = np.linalg.norm(w, axis=1) * dt
    k = w / (np.linalg.norm(w, axis=1, keepdims=True) + 1e-12)
    K = np.zeros((len(w), 3, 3))
    K[:, 0, 1] = -k[:, 2]; K[:, 0, 2] = k[:, 1]; K[:, 1, 0] = k[:, 2]
    K[:, 1, 2] = -k[:, 0]; K[:, 2, 0] = -k[:, 1]; K[:, 2, 1] = k[:, 0]
    s = np.sin(th)[:, None, None]; c = np.cos(th)[:, None, None]
    return np.eye(3)[None] + s * K + (1 - c) * (K @ K)


def main():
    with open(os.path.join(ASSETS, 'cathedral.pkl'), 'rb') as f:
        D = pickle.load(f)
    P = D['pieces']
    with open(os.path.join(ASSETS, 'performance.pkl'), 'rb') as f:
        perf = pickle.load(f)
    n = len(P)
    kinds = np.array([p['kind'] for p in P])
    bay = np.array([p['bay'] for p in P]); side = np.array([p['side'] for p in P])
    C0 = np.array([p['V'].mean(0) for p in P])
    half = np.array([p['half'] for p in P])
    rad = np.linalg.norm(half, axis=1)
    side = np.where(side == 0, np.sign(C0[:, 0]), side)
    mass_scale = np.clip(rad, 0.2, 3.0)
    # vertices (one big array) with owner index
    Vall = np.concatenate([p['V'] for p in P])
    owner = np.concatenate([np.full(len(p['V']), i) for i, p in enumerate(P)])
    L = Vall - C0[owner]
    print('pieces', n, 'verts', len(Vall), 'kinds', {k: int((kinds == k).sum()) for k in set(kinds)})

    rel = np.full(n, np.inf)          # release time
    v0 = np.zeros((n, 3)); w0 = np.zeros((n, 3))

    # ---------------------------------------------------- 1. wing proximity
    tprev = None
    for fi in range(F0, F1):
        fr = perf[fi]; t = fr['t']
        if t > 39.0:
            break
        pts = fr['pts']; pts_n = perf[fi + 1]['pts']
        cand = np.where(np.isinf(rel))[0]
        if len(cand) == 0:
            break
        for sd in 'LR':
            tris, segs = wing_tris(pts, sd)
            tris_n, segs_n = wing_tris(pts_n, sd)
            for (A, B, Cc), (An, Bn, Cn) in zip(tris, tris_n):
                d, w = pt_tri_dist(C0[cand], A, B, Cc)
                hit = d < (0.45 + 0.6 * rad[cand])
                if hit.any():
                    idx = cand[hit]
                    vel = (w[hit, 0:1] * (An - A) + w[hit, 1:2] * (Bn - B) + w[hit, 2:3] * (Cn - Cc)) * FPS
                    newh = np.isinf(rel[idx])
                    rel[idx[newh]] = t
                    v0[idx[newh]] = vel[newh] * RNG.uniform(0.7, 1.0, (newh.sum(), 1)) + RNG.normal(0, 1.2, (newh.sum(), 3))
                    w0[idx[newh]] = RNG.normal(0, 2.5, (newh.sum(), 3))
            for (A, B), (An, Bn) in zip(segs, segs_n):
                d, Q, tt = seg_dist(C0[cand], A, B)
                hit = (d < 1.0 + 0.6 * rad[cand]) & np.isinf(rel[cand])
                if hit.any():
                    idx = cand[hit]
                    vel = ((An - A) + tt[hit, None] * ((Bn - B) - (An - A))) * FPS
                    rel[idx] = t
                    v0[idx] = vel * 0.9 + RNG.normal(0, 1.0, (len(idx), 3))
                    w0[idx] = RNG.normal(0, 3.0, (len(idx), 3))
    print('wing releases', np.isfinite(rel).sum())

    # ---------------------------------------------------- 3. scheduled events
    walls = np.isin(kinds, ['wall', 'moulding', 'tracery', 'glass', 'string'])
    def sched(mask, t, vel_fn, spin=2.0):
        idx = np.where(mask & (rel > t))[0]
        rel[idx] = t if np.isscalar(t) else t[idx]
        v0[idx] = vel_fn(idx)
        w0[idx] = RNG.normal(0, spin, (len(idx), 3))
    yc = -26.1
    # roof + timbers over the destroyed bays collapse (from the centre of bay 5 outward)
    rmask = np.isin(kinds, ['roof', 'beam'])
    tr = 32.5 + np.abs(C0[:, 1] - yc) / 11.0 * 1.6 + RNG.uniform(0, 0.35, n) + np.abs(C0[:, 0]) * 0.02
    sched(rmask, tr, lambda i: np.column_stack([RNG.normal(0, 0.6, len(i)), RNG.normal(0, 0.6, len(i)), RNG.uniform(-1.5, 0.5, len(i))]))
    # vaults and ribs give way just before the roof
    vmask = np.isin(kinds, ['vault', 'rib'])
    tv = 32.3 + np.abs(C0[:, 1] - yc) / 11.0 * 1.3 + RNG.uniform(0, 0.4, n)
    sched(vmask, tv, lambda i: np.column_stack([RNG.normal(0, 0.4, len(i)), RNG.normal(0, 0.4, len(i)), RNG.uniform(-1.0, 0.0, len(i))]))
    # exterior burst on the +X side (wing tip punches through the remaining wall & flyers)
    bmask = (side > 0) & (np.isin(kinds, ['wall', 'moulding', 'tracery', 'glass', 'string', 'flyer'])) & (C0[:, 2] > 12)
    tb = 35.3 + np.abs(C0[:, 1] - (-22.0)) * 0.03 + RNG.uniform(0, 0.25, n)
    sched(bmask, tb, lambda i: np.column_stack([RNG.uniform(7, 15, len(i)), RNG.normal(0, 2.5, len(i)), RNG.uniform(2, 7, len(i))]), 4.0)
    # the launch blows away everything left in the destroyed bays
    lmask = np.isin(bay, [4, 5, 6])
    tl = 39.25 + RNG.uniform(0, 0.4, n)
    sched(lmask, tl, lambda i: np.column_stack([np.sign(C0[i, 0]) * RNG.uniform(2, 8, len(i)), RNG.normal(0, 2, len(i)), RNG.uniform(4, 12, len(i))]), 4.0)

    # ---------------------------------------------------- 2. support cascade (iterate)
    for it in range(6):
        changed = 0
        src = np.where(np.isfinite(rel) & walls)[0]
        for i in src:
            m = walls & (bay == bay[i]) & (side == side[i]) & (C0[:, 2] > C0[i, 2]) & \
                (np.abs(C0[:, 1] - C0[i, 1]) < 1.4 + 0.15 * (C0[:, 2] - C0[i, 2]))
            tnew = rel[i] + 0.06 + 0.035 * (C0[:, 2] - C0[i, 2]) + RNG.uniform(0, 0.06, n)
            upd = m & (tnew < rel)
            if upd.any():
                rel[upd] = tnew[upd]
                v0[upd] = v0[i] * 0.5 + RNG.normal(0, 0.8, (upd.sum(), 3))
                w0[upd] = RNG.normal(0, 2.0, (upd.sum(), 3))
                changed += upd.sum()
        if changed == 0:
            break
    print('released total', np.isfinite(rel).sum(), 'of', n)

    # ---------------------------------------------------- integrate
    c = C0.copy(); v = np.zeros((n, 3)); w = np.zeros((n, 3))
    R = np.tile(np.eye(3), (n, 1, 1))
    active = np.zeros(n, bool); asleep = np.zeros(n, bool)
    dt = 1.0 / (FPS * SUB)
    nfr = F1 - F0
    out = np.zeros((nfr, len(Vall), 3), np.float32)
    rest_e = 0.22
    for k in range(nfr):
        f = F0 + k
        for s in range(SUB):
            t = (f + s / SUB) / FPS
            newly = (~active) & (rel <= t)
            if newly.any():
                active[newly] = True
                v[newly] = v0[newly]; w[newly] = w0[newly]
            m = active & ~asleep
            if not m.any():
                continue
            v[m] += G * dt
            v[m] *= (1 - 0.02 * dt / mass_scale[m, None])
            c[m] += v[m] * dt
            R[m] = rotvec_to_mat(w[m], dt) @ R[m]
            # dragon body collisions
            fr = perf[min(f, len(perf) - 2)]
            for a, b, r in body_caps(fr['pts']):
                idx = np.where(m)[0]
                d, Q, tt = seg_dist(c[idx], a, b)
                hit = d < r + rad[idx] * 0.5
                if hit.any():
                    ii = idx[hit]
                    nrm_ = (c[ii] - Q[hit]) / (d[hit, None] + 1e-6)
                    c[ii] = Q[hit] + nrm_ * (r + rad[ii, None] * 0.5)
                    vn = (v[ii] * nrm_).sum(1, keepdims=True)
                    v[ii] -= (1 + 0.3) * np.minimum(vn, 0) * nrm_
            # ground contact using the true lowest vertex of each moving piece
            idx = np.where(m)[0]
            Rz = R[idx, 2, :]                                  # world z row
            ext = np.abs(Rz) @ np.ones(3)                       # placeholder (unused)
            # per-piece lowest offset: use half extents projected (boxes) - robust & cheap
            lz = (np.abs(Rz) * half[idx]).sum(1)
            gz = ground(c[idx, 0], c[idx, 1])
            pen = gz - (c[idx, 2] - lz)
            hit = pen > 0
            if hit.any():
                ii = idx[hit]
                c[ii, 2] += pen[hit]
                vz = v[ii, 2]
                v[ii, 2] = np.where(vz < 0, -vz * rest_e, vz)
                v[ii, 0:2] *= 0.72
                w[ii] *= 0.6
                w[ii] += RNG.normal(0, 0.6, (len(ii), 3)) * (np.abs(vz) > 2)[:, None]
                slow = (np.linalg.norm(v[ii], axis=1) < 0.35)
                asleep[ii[slow]] = True
                v[ii[slow]] = 0; w[ii[slow]] = 0
        out[k] = c[owner] + np.einsum('nij,nj->ni', R[owner], L)
        if k % 40 == 0:
            print('frame', f, 'active', int(active.sum()), 'asleep', int(asleep.sum()), flush=True)
    # write PC2
    path = os.path.join(ASSETS, 'debris.pc2')
    with open(path, 'wb') as fh:
        fh.write(struct.pack('<12siiffi', b'POINTCACHE2\0', 1, len(Vall), float(F0), 1.0, nfr))
        fh.write(out.astype('<f4').tobytes())
    json.dump(dict(frame_start=F0, frames=nfr, points=int(len(Vall))), open(os.path.join(ASSETS, 'debris_meta.json'), 'w'))
    np.save(os.path.join(ASSETS, 'debris_release.npy'), rel)
    print('wrote', path, out.nbytes / 1e6, 'MB')


if __name__ == '__main__':
    main()
