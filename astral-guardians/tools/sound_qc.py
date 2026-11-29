#!/usr/bin/env python3
"""
sound_qc - objective checks for the sound set built by sounds.py (nobody has to listen).

    python3 tools/sound_qc.py <ogg_dir> [--png <dir>] [--asr] [--determinism]

Reads the encoded OGG files back and checks, per file: mono / 44.1 kHz, duration
(the EXACT ones to the sample), decoded peak <= -1 dBFS, DC offset, silent edges
(fade-in >= 3 ms, fade-out >= 10 ms) and the loudness class. Extra checks:

  * barrage_voice: syllable onsets (rising edge of the envelope) against the
    0.020 + k * 0.100 s grid, plus the envelope peaks;
  * timestop_start / timestop_end: tick times recovered from the high band;
  * loudness order (heavy_hit and counter_trigger are the loudest non-voice sounds,
    the spoken line sits above the tail of timestop_start);
  * --determinism: renders everything twice in fresh processes and compares the
    SHA-256 of the float arrays;
  * --png: spectrograms (needs matplotlib);
  * --asr: transcribes timestop_voice with PocketSphinx if it is installed.

Exit code 0 = every hard check passed.
"""
from __future__ import annotations

import math
import os
import subprocess
import sys

import numpy as np
import soundfile as sf
from scipy import signal

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import sounds as S  # noqa: E402

SR = S.SR
EXACT = {"heavy_charge": 0.50, "barrage_voice": 3.05, "timestop_ambience": 5.00}
TARGET = {"summon": 0.9, "desummon": 0.6, "switch": 0.12, "deny": 0.18, "tick": 0.08, "swing1": 0.2, "swing2": 0.2,
          "hit1": 0.25, "hit2": 0.25, "hit3": 0.25, "cry1": 0.3, "cry2": 0.3, "heavy_charge": 0.5, "heavy_hit": 0.9,
          "barrage_voice": 3.05, "barrage_end_voice": 0.6, "lance_fire": 0.5, "lance_hit": 0.3, "counter_ready": 0.4,
          "counter_trigger": 0.6, "timestop_voice": 1.3, "timestop_start": 2.6, "timestop_ambience": 5.0,
          "timestop_end": 1.5}
VOICE = {"cry1", "cry2", "barrage_voice", "barrage_end_voice", "timestop_voice"}
# loudness classes (active RMS, dBFS)
CLASS = {
    "impact/voice/clang (-14..-18)": (-18.6, -13.0, ["hit1", "hit2", "hit3", "heavy_hit", "counter_trigger", "lance_hit",
                                                    "cry1", "cry2", "barrage_voice", "barrage_end_voice", "timestop_voice",
                                                    "summon", "timestop_start", "timestop_end", "lance_fire", "heavy_charge"]),
    "whoosh/UI (-20..-24)": (-24.5, -19.0, ["swing1", "swing2", "switch", "deny", "tick", "desummon", "counter_ready"]),
    # raised from the first draft's -27 and given a mid-range pad so it survives phone speakers
    "ambience (-22..-28)": (-28.0, -22.0, ["timestop_ambience"]),
}


def dbfs(v: float) -> float:
    return 20.0 * math.log10(max(v, 1e-12))


def rms_db(x: np.ndarray) -> float:
    return 10.0 * math.log10(max(float(np.mean(x ** 2)), 1e-24))


def envelope(x: np.ndarray, smooth: float = 0.002) -> np.ndarray:
    """Rectified signal smoothed with a zero-phase moving average of `smooth` seconds."""
    k = max(1, int(smooth * SR))
    return np.convolve(np.abs(x), np.ones(k) / k, mode="same")


def edge_quiet_time(x: np.ndarray, thr_db: float = -40.0) -> tuple:
    """Time until the signal first rises above thr_db re its peak, and time it stays below at the end."""
    thr = np.max(np.abs(x)) * 10.0 ** (thr_db / 20.0)
    idx = np.flatnonzero(np.abs(x) > thr)
    return idx[0] / SR, (len(x) - 1 - idx[-1]) / SR


def barrage_hf_peaks(x: np.ndarray):
    """Blind envelope peak picking: peaks of the 2 ms envelope of the band above 4 kHz
    (where only the T bursts live), no knowledge of the grid except a 60 ms minimum gap."""
    sos = signal.butter(6, 4000.0, btype="high", fs=SR, output="sos")
    e = envelope(signal.sosfiltfilt(sos, x), 0.002)
    pk, _ = signal.find_peaks(e, height=0.2 * e.max(), distance=int(0.080 * SR))
    return pk / SR


def barrage_onsets(x: np.ndarray):
    """Onset of every syllable: first crossing of 25 % of the slot's peak on the 1 ms envelope
    (searched from 12 ms before to 60 ms after each grid point), and the time of the slot's
    envelope peak (5 ms smoothing)."""
    e_fast = envelope(x, 0.001)
    e_slow = envelope(x, 0.005)
    onsets, peaks = [], []
    for k in range(S.BARRAGE_COUNT):
        g = S.BARRAGE_T0 + k * S.BARRAGE_STEP
        a, b = int((g - 0.012) * SR), int((g + 0.060) * SR)
        a = max(a, 0)
        seg = e_fast[a:b]
        floor = float(np.min(e_fast[max(0, a - int(0.004 * SR)): a + int(0.010 * SR)]))
        thr = floor + 0.25 * (float(np.max(seg)) - floor)
        onsets.append((a + int(np.argmax(seg > thr))) / SR)
        seg2 = e_slow[a: int((g + 0.085) * SR)]
        peaks.append((a + int(np.argmax(seg2))) / SR)
    return np.array(onsets), np.array(peaks)


def tick_times(x: np.ndarray, lo: float = 2500.0, min_gap: float = 0.030, rel: float = 0.12):
    """Times of click-like events: peaks of the rise ("novelty") of the high-passed
    envelope, i.e. how much the 2 ms envelope grew within the last 6 ms. Steady or
    slowly moving tones (chords, whooshes) produce no novelty."""
    sos = signal.butter(4, lo, btype="high", fs=SR, output="sos")
    e = envelope(signal.sosfiltfilt(sos, x), 0.002)
    d = int(0.006 * SR)
    nov = np.maximum(0.0, e - np.concatenate([np.zeros(d), e[:-d]]))
    pk, _ = signal.find_peaks(nov, height=rel * nov.max(), distance=int(min_gap * SR))
    return pk / SR - 0.003


def spectrogram_png(x: np.ndarray, title: str, path: str, fmax: float = 12000.0, log_f: bool = False) -> None:
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    nfft = 1024 if len(x) > SR // 2 else 512
    f, t, sxx = signal.spectrogram(x, SR, window="hann", nperseg=nfft, noverlap=nfft - nfft // 8, mode="magnitude")
    sdb = 20.0 * np.log10(sxx / (np.max(sxx) + 1e-20) + 1e-6)
    fig, ax = plt.subplots(2, 1, figsize=(11, 6.2), gridspec_kw={"height_ratios": [1, 3]}, sharex=True)
    tt = np.arange(len(x)) / SR
    ax[0].plot(tt, x, lw=0.5, color="#1f3b73")
    ax[0].set_ylim(-1, 1)
    ax[0].set_ylabel("amplitude")
    ax[0].set_title(title)
    ax[0].grid(alpha=0.3)
    m = ax[1].pcolormesh(t, f, sdb, vmin=-80, vmax=0, cmap="magma", shading="auto")
    if log_f:
        ax[1].set_yscale("log")
        ax[1].set_ylim(30, fmax)
    else:
        ax[1].set_ylim(0, fmax)
    ax[1].set_ylabel("Hz")
    ax[1].set_xlabel("s")
    fig.colorbar(m, ax=ax, label="dB re max", pad=0.01)
    fig.savefig(path, dpi=100)
    plt.close(fig)


def main(argv) -> int:
    args = [a for a in argv[1:] if not a.startswith("--")]
    if not args:
        print(__doc__)
        return 2
    ogg_dir = args[0]
    png_dir = argv[argv.index("--png") + 1] if "--png" in argv else None
    if png_dir:
        args = [a for a in args if a != png_dir]
    fails = []

    def check(ok: bool, msg: str) -> None:
        if not ok:
            fails.append(msg)
            print("  FAIL:", msg)

    data = {}
    print("%-22s %7s %7s %8s %8s %9s %7s %7s %7s" % ("file", "dur s", "peak", "rms", "act.rms", "DC", "in ms", "out ms", "bytes"))
    total = 0
    for name in S.all_basenames():
        path = os.path.join(ogg_dir, name + ".ogg")
        if not os.path.isfile(path):
            check(False, "%s missing" % path)
            continue
        info = sf.info(path)
        x, sr = sf.read(path, dtype="float64", always_2d=True)
        check(sr == SR and x.shape[1] == 1 and info.format == "OGG" and info.subtype == "VORBIS",
              "%s is not mono 44.1 kHz OGG Vorbis (%s %s %d Hz %d ch)" % (name, info.format, info.subtype, sr, x.shape[1]))
        x = x[:, 0]
        data[name] = x
        size = os.path.getsize(path)
        total += size
        peak = float(np.max(np.abs(x)))
        dc = float(np.mean(x))
        q_in, q_out = edge_quiet_time(x)
        print("%-22s %7.3f %7.2f %8.2f %8.2f %+9.1e %7.1f %7.1f %7d" % (
            name + ".ogg", len(x) / SR, dbfs(peak), rms_db(x), S.active_rms_db(x), dc, q_in * 1e3, q_out * 1e3, size))
        check(peak <= 10 ** (-1.0 / 20) + 1e-9, "%s peak %.2f dBFS > -1 dBFS" % (name, dbfs(peak)))
        check(abs(dc) < 1e-3, "%s DC offset %.2e" % (name, dc))
        check(max(abs(x[0]), abs(x[-1])) < 2e-3, "%s edge samples not silent (%.1e / %.1e)" % (name, x[0], x[-1]))
        # the fades themselves: nothing loud in the first 1 ms / last 1 ms (a 3 ms / 10 ms
        # raised-cosine fade is at most 25 % / 2.5 % of its plateau there)
        head, tail = float(np.max(np.abs(x[: int(0.001 * SR)]))), float(np.max(np.abs(x[-int(0.001 * SR):])))
        check(head < 0.10 * peak, "%s: level in the first 1 ms is %.1f dB re peak" % (name, dbfs(head / peak)))
        check(tail < 0.05 * peak, "%s: level in the last 1 ms is %.1f dB re peak" % (name, dbfs(tail / peak)))
        if name in EXACT:
            check(len(x) == int(round(EXACT[name] * SR)), "%s must be exactly %.2f s, is %d samples" % (name, EXACT[name], len(x)))
        elif name == "timestop_voice":
            check(len(x) <= int(1.30 * SR), "timestop_voice longer than 1.30 s")
        else:
            check(abs(len(x) / SR - TARGET[name]) <= 0.15 * TARGET[name] + 0.01, "%s duration %.3f s vs target %.2f" % (name, len(x) / SR, TARGET[name]))
    print("total: %d files, %d bytes (%.0f KB)" % (len(data), total, total / 1024))
    check(total < 700 * 1024, "total size above 700 KB")

    print("\nloudness classes (active RMS = RMS over 20 ms frames within 20 dB of the loudest frame)")
    for label, (lo, hi, names) in CLASS.items():
        vals = {n: S.active_rms_db(data[n]) for n in names if n in data}
        print("  %-30s %s" % (label, "  ".join("%s %.1f" % (n, v) for n, v in vals.items())))
        for n, v in vals.items():
            check(lo <= v <= hi, "%s active RMS %.1f outside %s" % (n, v, label))
    nonvoice = {n: S.active_rms_db(x) for n, x in data.items() if n not in VOICE}
    order = sorted(nonvoice, key=nonvoice.get, reverse=True)
    print("  loudest non-voice sounds: %s" % ", ".join("%s %.1f" % (n, nonvoice[n]) for n in order[:4]))
    check(set(order[:2]) == {"heavy_hit", "counter_trigger"}, "heavy_hit / counter_trigger are not the two loudest non-voice sounds")

    if "timestop_voice" in data and "timestop_start" in data:
        v = data["timestop_voice"]
        st = data["timestop_start"]
        sos = signal.butter(4, [300.0, 4000.0], btype="band", fs=SR, output="sos")
        tail = st[int(0.35 * SR):]
        print("\ntimestop_voice vs timestop_start tail (t >= 0.35 s)")
        print("  voice active RMS %.1f dBFS | start tail: rms %.1f, active %.1f, loudest 50 ms %.1f dBFS" % (
            S.active_rms_db(v), rms_db(tail), S.active_rms_db(tail), S.active_rms_db(tail, 0.050, 0.010, 0.0)))
        vb, tb = signal.sosfilt(sos, v), signal.sosfilt(sos, tail)
        print("  speech band 300-4000 Hz: voice active %.1f dBFS, start tail active %.1f dBFS" % (S.active_rms_db(vb), S.active_rms_db(tb)))
        check(S.active_rms_db(v) - S.active_rms_db(tail) >= 6.0, "timestop_voice is not clearly above the tail of timestop_start")
        first = edge_quiet_time(v, -20.0)[0]
        print("  speech onset (first sample above -20 dB re peak): %.1f ms" % (first * 1e3))
        check(first <= 0.050, "speech starts later than 50 ms")

    if "barrage_voice" in data:
        on, pkt = barrage_onsets(data["barrage_voice"])
        grid = S.BARRAGE_T0 + S.BARRAGE_STEP * np.arange(S.BARRAGE_COUNT)
        err = (on - grid) * 1e3
        print("\nbarrage_voice: %d syllables" % len(on))
        print("  onset - grid (ms): min %+.2f  max %+.2f  mean %+.2f" % (err.min(), err.max(), err.mean()))
        print("  onset spacing (ms): min %.2f  max %.2f" % (np.diff(on).min() * 1e3, np.diff(on).max() * 1e3))
        print("  envelope peak - grid (ms): min %+.1f  max %+.1f  mean %+.1f ; peak spacing %.1f..%.1f ms" % (
            ((pkt - grid) * 1e3).min(), ((pkt - grid) * 1e3).max(), ((pkt - grid) * 1e3).mean(), np.diff(pkt).min() * 1e3, np.diff(pkt).max() * 1e3))
        lv = [rms_db(data["barrage_voice"][int(g * SR): int((g + 0.09) * SR)]) for g in grid]
        print("  syllable level (dBFS) first 5: %s  last 5: %s" % (" ".join("%.1f" % v for v in lv[:5]), " ".join("%.1f" % v for v in lv[-5:])))
        hf = barrage_hf_peaks(data["barrage_voice"])
        print("  blind peak picking above 4 kHz: %d peaks; first %.4f s; spacing min %.2f max %.2f mean %.3f ms" % (
            len(hf), hf[0], np.diff(hf).min() * 1e3, np.diff(hf).max() * 1e3, np.diff(hf).mean() * 1e3))
        if len(hf) == S.BARRAGE_COUNT:
            print("  HF burst peak - grid (ms): min %+.2f  max %+.2f" % (((hf - grid) * 1e3).min(), ((hf - grid) * 1e3).max()))
            check(np.max(np.abs(hf - grid)) <= 0.003, "barrage T-burst peaks off the grid by more than 3 ms")
        check(len(hf) == S.BARRAGE_COUNT, "expected %d T bursts, found %d" % (S.BARRAGE_COUNT, len(hf)))
        check(np.max(np.abs(err)) <= 3.0, "barrage onset off the grid by %.2f ms" % np.max(np.abs(err)))
        check(lv[-1] > lv[0] + 3.0, "barrage intensity does not grow")

    # designed click schedules vs events found in the audio (novelty peaks of the high band)
    for name, lo, want in (("timestop_start", 1200.0, S.timestop_start_ticks()), ("timestop_end", 1500.0, S.timestop_end_ticks()),
                           ("heavy_charge", 3000.0, np.array(S.heavy_charge_clicks()))):
        if name in data:
            found = tick_times(data[name], lo, 0.010, 0.04)
            near = np.array([found[np.argmin(np.abs(found - w))] for w in want])
            err = (near - want) * 1e3
            print("\n%s: %d designed clicks, gaps (ms): %s" % (name, len(want), " ".join("%.0f" % (g * 1e3) for g in np.diff(want))))
            print("  measured (s): %s" % " ".join("%.3f" % v for v in near))
            print("  measured - designed (ms): min %+.1f  max %+.1f" % (err.min(), err.max()))
            check(np.max(np.abs(err)) <= 6.0, "%s: a designed click was not found within 6 ms" % name)

    if "--determinism" in argv:
        code = "import sys; sys.path.insert(0, %r); import sounds as S; print(S.pcm_digest(S.render_all()))" % os.path.dirname(os.path.abspath(__file__))
        d = [subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, check=True).stdout.strip() for _ in range(2)]
        print("\ndeterminism: float arrays of two fresh processes: %s\n  %s\n  %s" % ("IDENTICAL" if d[0] == d[1] else "DIFFERENT", d[0], d[1]))
        check(d[0] == d[1], "two runs produced different float arrays")

    if png_dir:
        os.makedirs(png_dir, exist_ok=True)
        for name, x in data.items():
            low = name in ("timestop_ambience", "heavy_hit", "timestop_start")
            spectrogram_png(x, name, os.path.join(png_dir, name + ".png"), fmax=8000.0 if low else 12000.0)
        print("\nspectrograms written to %s" % png_dir)

    if "--asr" in argv and "timestop_voice" in data:
        try:
            from pocketsphinx import Decoder
            dec = Decoder(samprate=16000, loglevel="FATAL")
            x16 = signal.resample_poly(data["timestop_voice"], 160, 441)
            x16 = x16 / np.max(np.abs(x16)) * 0.7
            hyps = []
            for seed in (1, 2, 3, 4):
                for lv in (0.002, 0.005):
                    y = np.concatenate([np.zeros(4800), x16, np.zeros(4800)])
                    y = y + np.random.default_rng(seed).standard_normal(len(y)) * lv
                    dec.start_utt()
                    dec.process_raw((np.clip(y, -1, 1) * 32767).astype(np.int16).tobytes(), full_utt=True)
                    dec.end_utt()
                    hyps.append(dec.hyp().hypstr if dec.hyp() else "")
            hit = sum(h == "zero hour" for h in hyps)
            print("\nASR (PocketSphinx, stock en-us model + open-vocabulary trigram LM, 8 noise-floor conditions):")
            print("  'zero hour' in %d/8 decodes; all hypotheses: %s" % (hit, sorted(set(hyps))))
        except ImportError:
            print("\nASR: pocketsphinx is not installed - skipped")

    print("\n%s" % ("ALL CHECKS PASSED" if not fails else "%d CHECK(S) FAILED" % len(fails)))
    return 0 if not fails else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv))
