"""Luminance statistics of the rendered EXRs, per frame and per shot.

Used to calibrate the per-shot exposure in shots.py (the render is
scene-referred; exposure is applied in post.py).

  python3 exposure_stats.py [--exr ../render/exr]
"""
import os
import sys
import glob
import json
import argparse
import numpy as np
import OpenEXR
import Imath
sys.path.insert(0, os.path.dirname(__file__))
import shots as SH  # noqa
import choreo  # noqa

FLOAT = Imath.PixelType(Imath.PixelType.FLOAT)


def lum(path):
    e = OpenEXR.InputFile(path)
    dw = e.header()['dataWindow']
    w, h = dw.max.x + 1, dw.max.y + 1
    c = [np.frombuffer(e.channel('ViewLayer.Combined.' + k, FLOAT), np.float32).reshape(h, w)[::2, ::2] for k in 'RGB']
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--exr', default=os.path.join(os.path.dirname(__file__), '..', 'render', 'exr'))
    a = ap.parse_args()
    cache_p = os.path.join(a.exr, 'stats.json')
    cache = json.load(open(cache_p)) if os.path.exists(cache_p) else {}
    for p in sorted(glob.glob(os.path.join(a.exr, 'f*.exr'))):
        k = os.path.basename(p)
        try:
            mt = os.path.getmtime(p)
            if k in cache and cache[k].get('mtime') == mt:
                continue
            L = lum(p)
        except OSError:          # frame being re-rendered / requeued
            cache.pop(k, None)
            continue
        cache[k] = dict(logavg=float(np.exp(np.mean(np.log(L + 1e-4)))),
                        p=[float(x) for x in np.percentile(L, [10, 50, 90, 99])], mtime=mt)
    json.dump(cache, open(cache_p, 'w'))
    shots = SH.build_shots(None)
    print('%-18s %5s %8s %8s %8s %8s  %s' % ('shot', 'n', 'logavg', 'p50', 'p90', 'p99', 'exposure -> key(logavg*exp)'))
    for s in shots:
        rows = [cache[k] for k in cache if os.path.exists(os.path.join(a.exr, k)) and s.t0 <= int(k[1:5]) / choreo.FPS < s.t1]
        if not rows:
            continue
        la = np.median([r['logavg'] for r in rows])
        p = np.median([r['p'] for r in rows], axis=0)
        e = s.cfg.get('exposure', 1.0)
        e = e((s.t0 + s.t1) / 2) if callable(e) else e
        print('%-18s %5d %8.4f %8.4f %8.4f %8.4f  %.2f -> %.3f  (p90 %.2f)' % (s.name, len(rows), la, p[1], p[2], p[3], e, la * e, p[2] * e))


if __name__ == '__main__':
    main()
