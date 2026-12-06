#!/usr/bin/env python3
"""
analyze.py -- verification of the rendered soundtrack.

    python3 analyze.py

* checks format / length of output/soundtrack.wav and the stems
* NaN / clipping / DC-offset / end-silence checks
* runs ffmpeg ebur128 (integrated loudness, LRA, true peak) if available
* prints a short-term loudness table per stem
* writes spectrogram.png (with cue markers) and rms.png
"""
from __future__ import annotations

import os
import re
import subprocess
import sys
import wave

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

from synth import SR, loudness_blocks, lufs_integrated, true_peak_per_sample, to_db  # noqa: E402
from mix import read_wav24  # noqa: E402
from cues import Timeline  # noqa: E402

OUT_WAV = os.path.normpath(os.path.join(HERE, "..", "output", "soundtrack.wav"))
STEMS = {k: os.path.join(HERE, "stems", f"{k}.wav") for k in ("music", "ambience", "sfx")}


def wav_info(path):
    with wave.open(path, "rb") as w:
        return dict(ch=w.getnchannels(), sw=w.getsampwidth(), sr=w.getframerate(), n=w.getnframes())


def ffmpeg_ebur128(path):
    try:
        r = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-i", path, "-af",
                            "ebur128=peak=true", "-f", "null", "-"], capture_output=True, text=True)
    except FileNotFoundError:
        return None
    txt = r.stderr[r.stderr.rfind("Summary:"):]
    out = {}
    for key, pat in (("I", r"I:\s+(-?[\d.]+) LUFS"), ("LRA", r"LRA:\s+([\d.]+) LU"),
                     ("TP", r"Peak:\s+(-?[\d.]+|-inf) dBFS")):
        m = re.search(pat, txt)
        out[key] = float(m.group(1)) if m else None
    return out


def main():
    tl = Timeline()
    info = wav_info(OUT_WAV)
    print("soundtrack.wav:", info, f"duration={info['n'] / info['sr']:.6f}s")
    x = read_wav24(OUT_WAV)
    stems = {k: read_wav24(p) for k, p in STEMS.items() if os.path.exists(p)}
    for k, p in STEMS.items():
        if os.path.exists(p):
            print(f"stem {k}:", wav_info(p))
    print("finite:", bool(np.all(np.isfinite(x))))
    print("samples at |x|>=0.9999:", int(np.sum(np.abs(x) >= 0.9999)))
    print("DC offset L/R: %.2e %.2e" % tuple(x.mean(axis=1)))
    print("sample peak dBFS: %.2f" % to_db(np.abs(x).max()))
    print("true peak (4x os) dBTP: %.2f" % to_db(true_peak_per_sample(x).max()))
    print("internal BS.1770 integrated: %.2f LUFS" % lufs_integrated(x))
    tail = x[:, int(59.9 * SR):]
    print("last 100 ms max |x|: %.3e (zero samples: %d/%d)" % (np.abs(tail).max(), int(np.sum(tail == 0)), tail.size))
    if stems:
        s = sum(stems.values())
        print("stems sum vs master max diff: %.2e" % np.abs(s - x).max())
    eb = ffmpeg_ebur128(OUT_WAV)
    if eb:
        print("ffmpeg ebur128: integrated %.1f LUFS, LRA %.1f LU, true peak %.1f dBTP" %
              (eb["I"], eb["LRA"], eb["TP"]))

    # short-term loudness per second (3 s window), per stem
    print("\n  t   master  " + "  ".join(f"{k:>8s}" for k in stems))
    rows = {}
    for k, v in [("master", x)] + list(stems.items()):
        t, l = loudness_blocks(v, block=1.0, step=0.5)
        rows[k] = (t, l)
    t = rows["master"][0]
    for i in range(0, len(t), 2):
        print(f"{t[i]:5.1f} " + "  ".join(f"{rows[k][1][i]:8.1f}" for k in rows))

    # ---- plots
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    from scipy import signal

    mono = x.mean(axis=0)
    f, tt, S = signal.spectrogram(mono, SR, nperseg=4096, noverlap=3072, window="hann")
    Sd = 10 * np.log10(S + 1e-14)
    fig, ax = plt.subplots(figsize=(18, 7))
    ax.pcolormesh(tt, f, Sd, vmin=Sd.max() - 95, vmax=Sd.max(), shading="auto", cmap="magma")
    ax.set_yscale("symlog", linthresh=300, linscale=0.6)
    ax.set_ylim(20, 20000)
    ax.set_xlim(0, 60)
    ax.set_xticks(np.arange(0, 61, 2))
    ax.set_xlabel("time (s)")
    ax.set_ylabel("Hz")
    ax.set_title("soundtrack.wav - spectrogram (cue times marked)")
    ymax = 20000
    for c in tl.cues:
        tc = c.raw.get("thunder_at", c.t)
        ax.axvline(tc, color="cyan", lw=0.6, alpha=0.55)
        ax.text(tc, ymax * 0.8, f"{c.type[:9]} {tc:g}", rotation=90, fontsize=6, color="cyan",
                va="top")
    plt.tight_layout()
    plt.savefig(os.path.join(HERE, "spectrogram.png"), dpi=80)
    plt.close(fig)

    fig, ax = plt.subplots(figsize=(18, 6))
    w = int(0.05 * SR)
    for k, v in [("master", x)] + list(stems.items()):
        p = np.mean(v ** 2, axis=0)
        r = np.sqrt(np.convolve(p, np.ones(w) / w, mode="same"))[::480]
        ax.plot(np.arange(len(r)) * 480 / SR, to_db(r), lw=1.2 if k == "master" else 0.8, label=k,
                alpha=1.0 if k == "master" else 0.7)
    for c in tl.cues:
        tc = c.raw.get("thunder_at", c.t)
        ax.axvline(tc, color="gray", lw=0.5, alpha=0.6)
        ax.text(tc, -1, f"{c.type[:8]} {tc:g}", rotation=90, fontsize=6, va="top")
    ax.set_ylim(-80, 0)
    ax.set_xlim(0, 60)
    ax.set_xticks(np.arange(0, 61, 2))
    ax.grid(alpha=0.3)
    ax.set_ylabel("RMS dBFS (50 ms)")
    ax.set_xlabel("time (s)")
    ax.legend(loc="lower left")
    ax.set_title("RMS over time (master + stems)")
    plt.tight_layout()
    plt.savefig(os.path.join(HERE, "rms.png"), dpi=80)
    plt.close(fig)
    print("\nwrote spectrogram.png, rms.png")


if __name__ == "__main__":
    main()
