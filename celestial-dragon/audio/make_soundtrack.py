#!/usr/bin/env python3
"""
make_soundtrack.py -- entry point. Regenerates the full 60 s soundtrack.

    python3 make_soundtrack.py            # from celestial-dragon/audio/

Reads ../timeline.json, synthesises music / ambience / SFX procedurally,
mixes and masters, and writes
    ../output/soundtrack.wav             (48 kHz, stereo, 24-bit PCM, 60.000 s)
    stems/{music,ambience,sfx}.wav       (same format; they sum to the master)
"""
from __future__ import annotations

import argparse
import os
import sys
import time

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

from synth import ns, db, env_smooth, lufs_integrated, true_peak_per_sample, to_db  # noqa: E402
from cues import Timeline  # noqa: E402
from mix import build_irs, duck_gain, master, write_wav24  # noqa: E402
from music import compose  # noqa: E402
from ambience import render_ambience  # noqa: E402
from sfx import render_sfx  # noqa: E402

OUT_WAV = os.path.normpath(os.path.join(HERE, "..", "output", "soundtrack.wav"))
STEM_DIR = os.path.join(HERE, "stems")

# relative stem balance before mastering (dB)
STEM_TRIM_DB = {"music": 0.0, "ambience": 4.0, "sfx": 6.0}
TARGET_LUFS = -15.0
CEILING_DBTP = -1.3


def log(msg, t0=[time.time()]):
    print(f"[{time.time() - t0[0]:6.1f}s] {msg}", flush=True)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--timeline", default=None, help="cue sheet JSON (default ../timeline.json)")
    ap.add_argument("--out", default=OUT_WAV, help="output WAV path")
    ap.add_argument("--stems", default=STEM_DIR, help="stem directory")
    args = ap.parse_args()
    out_wav, stem_dir = args.out, args.stems
    tl = Timeline(args.timeline) if args.timeline else Timeline()
    A = tl.anchors()
    n = ns(tl.duration)
    log(f"timeline: {tl.title!r}, {len(tl.cues)} cues, {tl.duration:.3f} s -> {n} samples")

    irs = build_irs()
    log("reverb impulse responses built: " + ", ".join(irs))

    music_a, music_b, post_a = compose(tl, n, irs)
    log("score composed")
    amb_bus = render_ambience(tl, n)
    log("ambience generated")
    sfx_bus, key_bus = render_sfx(tl, n)
    log("sound effects generated")

    # sky section sits below the battle, then grows into the climax / flare
    sky_dyn = env_smooth([(0, 1.0), (A["sky"] - 0.5, 1.0), (A["sky"] + 0.8, 1.0), (A["sky"] + 2.5, 0.78),
                          (A["climax"] - 1.0, 0.76),
                          (A["flare"], 0.74), (tl.duration, 0.74)], n)
    music = post_a(music_a.render(irs)) + music_b.render(irs) * sky_dyn
    ambience = amb_bus.render(irs)
    sfx = sfx_bus.render(irs)
    log("reverbs rendered")

    # ---- sidechain: music ducks under big SFX, and explicitly under the roar
    duck = duck_gain(key_bus.dry, n, thresh_db=-24.0, ratio=3.0, max_red_db=8.0)
    r0, r1 = A["roar"], A["roar_end"]
    roar_dip = env_smooth([(0, 1), (r0 - 0.1, 1), (r0 + 0.2, db(-2.0)), (r1 - 0.25, db(-2.0)),
                           (r1 + 0.5, 1), (tl.duration, 1)], n)
    music = music * duck * roar_dip
    # ambience also steps back a little under the roar
    ambience = ambience * env_smooth([(0, 1), (r0, 1), (r0 + 0.2, db(-4)), (r1, db(-4)),
                                      (r1 + 0.4, 1), (tl.duration, 1)], n)

    stems = {"music": music * db(STEM_TRIM_DB["music"]),
             "ambience": ambience * db(STEM_TRIM_DB["ambience"]),
             "sfx": sfx * db(STEM_TRIM_DB["sfx"])}
    for k, v in stems.items():
        if not np.all(np.isfinite(v)):
            raise RuntimeError(f"non-finite samples in stem {k}")

    out, stems_out, info = master(stems, A, target_lufs=TARGET_LUFS, ceiling_db=CEILING_DBTP)
    log(f"mastered: pre-master {info['pre_lufs']:.1f} LUFS, max limiter GR {info['gain_red_max_db']:.1f} dB, "
        f"max comp GR {info['comp_red_max_db']:.1f} dB")

    assert out.shape == (2, n)
    os.makedirs(os.path.dirname(os.path.abspath(out_wav)), exist_ok=True)
    os.makedirs(stem_dir, exist_ok=True)
    write_wav24(out_wav, out)
    for k, v in stems_out.items():
        pk = np.max(np.abs(v))
        if pk > 0.999:      # extremely rare: a stem peaking above the summed master
            v = v * (0.999 / pk)
        write_wav24(os.path.join(stem_dir, f"{k}.wav"), v)
    tp = to_db(np.max(true_peak_per_sample(out)))
    log(f"wrote {out_wav}  ({lufs_integrated(out):.2f} LUFS internal est., ~{tp:.2f} dBTP)")
    log(f"stems -> {stem_dir}")
    if info["limiter_events"]:
        log("limiter > 1 dB at: " + ", ".join(f"{t:.1f}s ({g:.1f} dB)" for t, g in info["limiter_events"]))


if __name__ == "__main__":
    main()
