"""Stone crust fragments that break off the awakening dragon -> assets/crust.pc2

Samples the dragon's skin, gives every sample the same shedding order the
skin shader uses (head first, noisy front travelling to the tail), follows
the deforming surface until its release time, then lets the slab fall
(gravity, spin, floor bounces).  Run after build_film.py (needs film.blend),
then run build_film.py again to attach the cache.
"""
import os
import sys
import json
import struct
import numpy as np
sys.path.insert(0, os.path.dirname(__file__))
import bpy  # noqa
from noise import Perlin3  # noqa
import choreo  # noqa

ASSETS = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', 'assets'))
F0, F1 = 478, 760
FPS = 24
RNG = np.random.default_rng(5)


def stone(t):
    return 1.05 - 1.1 * choreo.smooth((t - 20.0) / 4.2)


def main():
    bpy.ops.wm.open_mainfile(filepath=os.path.join(ASSETS, 'film.blend'))
    sc = bpy.context.scene
    body = bpy.data.objects['dragon_body']
    me = body.data
    nv = len(me.vertices)
    rest = np.zeros(nv * 3, np.float32); me.attributes['rest'].data.foreach_get('vector', rest); rest = rest.reshape(-1, 3)
    along = np.zeros(nv, np.float32); me.attributes['along'].data.foreach_get('value', along)
    # spatially even sample (voxel thinning), upper / side surfaces of the sleeping pose
    sc.frame_set(F0)
    dg = bpy.context.evaluated_depsgraph_get()
    ev = body.evaluated_get(dg); m0 = ev.to_mesh()
    P0 = np.zeros(nv * 3, np.float32); m0.vertices.foreach_get('co', P0); P0 = P0.reshape(-1, 3)
    N0 = np.zeros(nv * 3, np.float32); m0.vertices.foreach_get('normal', N0); N0 = N0.reshape(-1, 3)
    ev.to_mesh_clear()
    vox = np.floor(P0 / 0.75).astype(np.int64)
    key = vox[:, 0] * 1000003 + vox[:, 1] * 1009 + vox[:, 2]
    order_perm = RNG.permutation(nv)
    _, first = np.unique(key[order_perm], return_index=True)
    cand = order_perm[first]
    cand = cand[(N0[cand, 2] > -0.15) & (P0[cand, 2] > 0.5)]
    # shedding order (matches materials_dragon.stone_layer in spirit)
    n3 = Perlin3(9)
    q = rest[cand] * 0.42
    nz = 0.5 + 0.5 * n3(q[:, 0], q[:, 1], q[:, 2]) * 1.4
    order = 0.6 * np.clip(nz, 0, 1) + 0.42 * (1 - along[cand])
    ts = np.linspace(19.0, 25.0, 600)
    st = np.array([stone(t) for t in ts])
    trel = np.interp(-order, -st, ts)            # stone(t) decreasing
    keep = (trel > 20.05) & (trel < 24.3)
    cand = cand[keep]; trel = trel[keep]
    if len(cand) > 900:
        sel = RNG.choice(len(cand), 900, replace=False)
        cand = cand[sel]; trel = trel[sel]
    n = len(cand)
    print('crust chunks', n)
    # follow the deforming surface
    nfr = F1 - F0
    track = np.zeros((nfr + 1, n, 3)); ntrack = np.zeros((nfr + 1, n, 3))
    for k in range(nfr + 1):
        sc.frame_set(F0 + k)
        dg = bpy.context.evaluated_depsgraph_get()
        ev = body.evaluated_get(dg); mm = ev.to_mesh()
        P = np.zeros(nv * 3, np.float32); mm.vertices.foreach_get('co', P)
        N = np.zeros(nv * 3, np.float32); mm.vertices.foreach_get('normal', N)
        ev.to_mesh_clear()
        Mw = np.array(body.matrix_world)
        P = P.reshape(-1, 3)[cand] @ Mw[:3, :3].T + Mw[:3, 3]
        N = N.reshape(-1, 3)[cand] @ Mw[:3, :3].T
        track[k] = P; ntrack[k] = N / (np.linalg.norm(N, axis=1, keepdims=True) + 1e-9)
        if k % 40 == 0:
            print('tracked frame', F0 + k, flush=True)
    # chunk geometry (jittered slab boxes), local frame: z = surface normal
    size = RNG.uniform(0.3, 0.8, n)
    thick = RNG.uniform(0.12, 0.28, n)
    corners = np.array([[sx, sy, sz] for sx in (-1, 1) for sy in (-1, 1) for sz in (-1, 1)], float)
    faces = np.array([[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]])
    Lc = corners[None] * np.stack([size, size * RNG.uniform(0.6, 1.0, n), thick], 1)[:, None, :]
    Lc *= RNG.uniform(0.75, 1.25, Lc.shape)
    Lc[:, :, 2] += thick[:, None] * 0.0
    F = (faces[None] + 8 * np.arange(n)[:, None, None]).reshape(-1, 4)

    def frame_of(nrm):
        up = np.where(np.abs(nrm[:, 2:3]) < 0.9, np.array([[0, 0, 1.0]]), np.array([[1.0, 0, 0]]))
        x = np.cross(up, nrm); x /= np.linalg.norm(x, axis=1, keepdims=True)
        y = np.cross(nrm, x)
        return np.stack([x, y, nrm], 2)       # columns
    out = np.zeros((nfr + 1, n * 8, 3), np.float32)
    c = np.zeros((n, 3)); v = np.zeros((n, 3)); R = np.zeros((n, 3, 3)); w = np.zeros((n, 3))
    active = np.zeros(n, bool); asleep = np.zeros(n, bool)
    SUB = 4; dt = 1.0 / (FPS * SUB)
    for k in range(nfr + 1):
        f = F0 + k; t = f / FPS
        newly = (~active) & (trel <= t)
        if newly.any():
            kk = min(k + 1, nfr)
            R[newly] = frame_of(ntrack[k][newly])
            c[newly] = track[k][newly] + ntrack[k][newly] * thick[newly, None] * 0.6
            surf_v = (track[kk][newly] - track[max(k - 1, 0)][newly]) * FPS / 2
            v[newly] = surf_v + ntrack[k][newly] * RNG.uniform(0.6, 2.4, (newly.sum(), 1)) + RNG.normal(0, 0.5, (newly.sum(), 3))
            w[newly] = RNG.normal(0, 3.0, (newly.sum(), 3))
            active |= newly
        for s in range(SUB):
            m = active & ~asleep
            if not m.any():
                break
            v[m, 2] -= 9.81 * dt
            c[m] += v[m] * dt
            th = np.linalg.norm(w[m], axis=1) * dt
            kx = w[m] / (np.linalg.norm(w[m], axis=1, keepdims=True) + 1e-12)
            K = np.zeros((m.sum(), 3, 3))
            K[:, 0, 1] = -kx[:, 2]; K[:, 0, 2] = kx[:, 1]; K[:, 1, 0] = kx[:, 2]
            K[:, 1, 2] = -kx[:, 0]; K[:, 2, 0] = -kx[:, 1]; K[:, 2, 1] = kx[:, 0]
            Rs = np.eye(3)[None] + np.sin(th)[:, None, None] * K + (1 - np.cos(th))[:, None, None] * (K @ K)
            R[m] = Rs @ R[m]
            idx = np.where(m)[0]
            lz = (np.abs(R[idx, 2, :]) * np.stack([size[idx], size[idx], thick[idx]], 1)).sum(1)
            pen = 0.02 - (c[idx, 2] - lz)
            hit = pen > 0
            if hit.any():
                ii = idx[hit]
                c[ii, 2] += pen[hit]
                v[ii, 2] = np.abs(v[ii, 2]) * 0.25
                v[ii, 0:2] *= 0.6; w[ii] *= 0.5
                slow = np.linalg.norm(v[ii], axis=1) < 0.3
                asleep[ii[slow]] = True; v[ii[slow]] = 0; w[ii[slow]] = 0
        # attached (not yet released): hidden inside the body (collapsed)
        hidden = ~active
        Wv = c[:, None, :] + np.einsum('nij,nkj->nki', R, Lc)
        Wv[hidden] = (track[k][hidden] - ntrack[k][hidden] * 0.6)[:, None, :]
        out[k] = Wv.reshape(-1, 3)
    with open(os.path.join(ASSETS, 'crust.pc2'), 'wb') as fh:
        fh.write(struct.pack('<12siiffi', b'POINTCACHE2\0', 1, n * 8, float(F0), 1.0, nfr + 1))
        fh.write(out.astype('<f4').tobytes())
    restc = np.repeat(rest[cand], 8, axis=0) + Lc.reshape(-1, 3)
    np.savez(os.path.join(ASSETS, 'crust.npz'), V0=out[0], F=F, rest=restc.astype(np.float32),
             rand=np.repeat(RNG.random(n), 8).astype(np.float32), frame_start=F0)
    print('crust done', n)


if __name__ == '__main__':
    main()
