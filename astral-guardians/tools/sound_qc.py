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
  * --asr: transcribes the spoken lines (and their raw stems) with PocketSphinx if it is installed.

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
EXACT = {"heavy_charge": 0.50, "barrage_voice": 3.05, "timestop_ambience": 5.00,
         "sov_barrage_voice": 3.05, "sov_obelisk_fall": 0.60, "sov_timestop_ambience": 9.00,
         "mnd_barrage_voice": 3.05, "lmp_barrage_voice": 3.05, "lmp_rewind": 1.60,
         "vrn_barrage_voice": 3.05, "vrn_heartbeat": 0.80}
# spoken lines: upper limits instead of targets
MAXDUR = {"timestop_voice": 1.30, "sov_obelisk_voice": 1.00, "sov_timestop_voice": 1.30, "sov_timestop_end_voice": 1.60,
          "mnd_cage_voice": 1.20, "lmp_name_voice": 1.10, "lmp_moth_voice": 1.20, "lmp_trigger_voice": 1.10,
          "vrn_name_voice": 1.20, "vrn_overload_voice": 1.10}
TARGET = {"summon": 0.9, "desummon": 0.6, "switch": 0.12, "deny": 0.18, "tick": 0.08, "swing1": 0.2, "swing2": 0.2,
          "hit1": 0.25, "hit2": 0.25, "hit3": 0.25, "cry1": 0.3, "cry2": 0.3, "heavy_charge": 0.5, "heavy_hit": 0.9,
          "barrage_voice": 3.05, "barrage_end_voice": 0.6, "lance_fire": 0.5, "lance_hit": 0.3, "counter_ready": 0.4,
          "counter_trigger": 0.6, "timestop_voice": 1.3, "timestop_start": 2.6, "timestop_ambience": 5.0,
          "timestop_end": 1.5,
          "sov_barrage_voice": 3.05, "sov_barrage_end_voice": 0.6, "sov_kick_swing": 0.3, "sov_kick_hit": 0.6,
          "sov_blade_throw": 0.55, "sov_blade_hit1": 0.2, "sov_blade_hit2": 0.2, "sov_obelisk_fall": 0.6,
          "sov_obelisk_impact": 1.4, "sov_timestop_start": 2.6, "sov_timestop_ambience": 9.0, "sov_timestop_end": 1.5,
          "mnd_barrage_voice": 3.05, "mnd_barrage_end_voice": 0.6, "mnd_mend": 1.2, "mnd_shatter": 0.7, "mnd_restore1": 0.35,
          "mnd_restore2": 0.35, "mnd_rebuild_cast": 1.3, "mnd_recall_throw": 0.5, "mnd_recall_hit1": 0.25,
          "mnd_recall_hit2": 0.25, "mnd_cage_build": 1.2, "mnd_cage_break": 0.8,
          "lmp_barrage_voice": 3.05, "lmp_barrage_end_voice": 0.6, "lmp_plant": 0.35, "lmp_pinch": 0.35, "lmp_charge_blast": 1.3,
          "lmp_moth_release": 0.5, "lmp_moth_tick1": 0.18, "lmp_moth_tick2": 0.18, "lmp_moth_blast": 0.8, "lmp_bubble_fire": 0.45,
          "lmp_bubble_blast": 0.9, "lmp_hide": 0.9, "lmp_trigger_blast": 1.5, "lmp_rewind": 1.6,
          "vrn_barrage_voice": 3.05, "vrn_barrage_end_voice": 0.6, "vrn_life": 0.9, "vrn_revert": 0.5, "vrn_bite1": 0.2,
          "vrn_bite2": 0.2, "vrn_grow": 0.7, "vrn_snare1": 0.3, "vrn_snare2": 0.3, "vrn_heal": 1.1, "vrn_bloom": 0.8,
          "vrn_reflect1": 0.3, "vrn_reflect2": 0.3, "vrn_overload_hit": 1.2, "vrn_heartbeat": 0.8}
VOICE = {"cry1", "cry2", "barrage_voice", "barrage_end_voice", "timestop_voice",
         "sov_barrage_voice", "sov_barrage_end_voice", "sov_obelisk_voice", "sov_timestop_voice", "sov_timestop_end_voice",
         "mnd_barrage_voice", "mnd_barrage_end_voice", "mnd_cage_voice",
         "lmp_name_voice", "lmp_barrage_voice", "lmp_barrage_end_voice", "lmp_moth_voice", "lmp_trigger_voice",
         "vrn_name_voice", "vrn_barrage_voice", "vrn_barrage_end_voice", "vrn_overload_voice"}
# the spoken lines: file -> (words, raw stem); "obelisk" is not in the recogniser's dictionary
SPOKEN = {"timestop_voice": ("zero hour", "zero_hour"), "sov_obelisk_voice": ("obelisk", "obelisk"),
          "sov_timestop_voice": ("high noon", "high_noon"), "sov_timestop_end_voice": ("the shadow moves", "shadow_moves"),
          "mnd_cage_voice": ("keystone", "keystone"), "lmp_name_voice": ("lamplighter", "lamplighter"),
          "lmp_moth_voice": ("to the flame", "to_the_flame"), "lmp_trigger_voice": ("last light", "last_light"),
          "vrn_name_voice": ("vernal warden", "vernal_warden"), "vrn_overload_voice": ("quickening", "quickening")}
# loudness classes (active RMS, dBFS)
CLASS = {
    "impact/voice/clang (-14..-18)": (-18.6, -13.0, ["hit1", "hit2", "hit3", "heavy_hit", "counter_trigger", "lance_hit",
                                                    "cry1", "cry2", "barrage_voice", "barrage_end_voice", "timestop_voice",
                                                    "summon", "timestop_start", "timestop_end", "lance_fire", "heavy_charge",
                                                    "sov_kick_hit", "sov_blade_hit1", "sov_blade_hit2", "sov_barrage_voice",
                                                    "sov_barrage_end_voice", "sov_obelisk_voice", "sov_timestop_voice",
                                                    "sov_timestop_end_voice", "sov_obelisk_fall", "sov_timestop_start",
                                                    "sov_timestop_end",
                                                    "mnd_barrage_voice", "mnd_barrage_end_voice", "mnd_cage_voice", "mnd_shatter",
                                                    "mnd_recall_hit1", "mnd_recall_hit2", "mnd_cage_build", "mnd_mend",
                                                    "mnd_rebuild_cast", "mnd_cage_break",
                                                    "lmp_name_voice", "lmp_barrage_voice", "lmp_barrage_end_voice", "lmp_moth_voice",
                                                    "lmp_trigger_voice", "lmp_charge_blast", "lmp_moth_blast", "lmp_bubble_blast",
                                                    "lmp_trigger_blast", "lmp_rewind",
                                                    "vrn_name_voice", "vrn_barrage_voice", "vrn_barrage_end_voice",
                                                    "vrn_overload_voice", "vrn_overload_hit", "vrn_heartbeat", "vrn_reflect1",
                                                    "vrn_reflect2", "vrn_life", "vrn_grow", "vrn_heal", "vrn_bite1", "vrn_bite2"]),
    "the loudest (-12..-13)": (-13.0, -12.0, ["sov_obelisk_impact"]),
    "whoosh/UI (-20..-24)": (-24.5, -18.8, ["swing1", "swing2", "switch", "deny", "tick", "desummon", "counter_ready",
                                            "sov_kick_swing", "sov_blade_throw", "mnd_recall_throw", "mnd_restore1",
                                            "mnd_restore2", "lmp_plant", "lmp_pinch", "lmp_moth_release", "lmp_moth_tick1",
                                            "lmp_moth_tick2", "lmp_bubble_fire", "lmp_hide", "vrn_revert", "vrn_snare1",
                                            "vrn_snare2", "vrn_bloom"]),
    # raised from the first draft's -27 and given a mid-range pad so it survives phone speakers
    "ambience (-22..-28)": (-28.0, -22.0, ["timestop_ambience", "sov_timestop_ambience"]),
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


def hp_rms_db(x: np.ndarray, fc: float = 250.0) -> float:
    """Whole-file RMS of the content above fc: what is left on a phone speaker."""
    return rms_db(signal.sosfilt(signal.butter(4, fc, btype="high", fs=SR, output="sos"), x))


def barrage_hf_peaks(x: np.ndarray, cutoff: float = 4000.0):
    """Blind envelope peak picking: peaks of the 2 ms envelope of the band above `cutoff`
    (where only the T bursts / beat ticks live), no knowledge of the grid except an 80 ms minimum gap."""
    sos = signal.butter(6, cutoff, btype="high", fs=SR, output="sos")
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
    print("%-26s %7s %7s %8s %8s %8s %9s %7s %7s %7s" % ("file", "dur s", "peak", "rms", "act.rms", ">250Hz", "DC", "in ms", "out ms", "bytes"))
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
        print("%-26s %7.3f %7.2f %8.2f %8.2f %8.2f %+9.1e %7.1f %7.1f %7d" % (
            name + ".ogg", len(x) / SR, dbfs(peak), rms_db(x), S.active_rms_db(x), hp_rms_db(x), dc, q_in * 1e3, q_out * 1e3, size))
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
        elif name in MAXDUR:
            check(len(x) <= int(MAXDUR[name] * SR), "%s longer than %.2f s" % (name, MAXDUR[name]))
        else:
            check(abs(len(x) / SR - TARGET[name]) <= 0.15 * TARGET[name] + 0.01, "%s duration %.3f s vs target %.2f" % (name, len(x) / SR, TARGET[name]))
    print("total: %d files, %d bytes (%.0f KB)" % (len(data), total, total / 1024))
    check(total < 1536 * 1024, "total size above 1.5 MB (four guardians; the first alone was budgeted at 700 KB)")

    print("\nloudness classes (active RMS = RMS over 20 ms frames within 20 dB of the loudest frame)")
    for label, (lo, hi, names) in CLASS.items():
        vals = {n: S.active_rms_db(data[n]) for n in names if n in data}
        print("  %-30s %s" % (label, "  ".join("%s %.1f" % (n, v) for n, v in vals.items())))
        for n, v in vals.items():
            check(lo <= v <= hi, "%s active RMS %.1f outside %s" % (n, v, label))
    nonvoice = {n: S.active_rms_db(x) for n, x in data.items() if n not in VOICE and not n.startswith(("sov_", "mnd_", "lmp_", "vrn_"))}
    order = sorted(nonvoice, key=nonvoice.get, reverse=True)
    print("  Sentinel, loudest non-voice sounds: %s" % ", ".join("%s %.1f" % (n, nonvoice[n]) for n in order[:4]))
    check(set(order[:2]) == {"heavy_hit", "counter_trigger"}, "heavy_hit / counter_trigger are not the two loudest non-voice sounds")
    sov = {n: S.active_rms_db(x) for n, x in data.items() if n not in VOICE and n.startswith("sov_")}
    if sov:
        order = sorted(sov, key=sov.get, reverse=True)
        print("  Sovereign, loudest non-voice sounds: %s" % ", ".join("%s %.1f" % (n, sov[n]) for n in order[:4]))
        every = {n: S.active_rms_db(x) for n, x in data.items()}
        check(max(every, key=every.get) == "sov_obelisk_impact", "sov_obelisk_impact is not the loudest sound of the pack")
        check(order[:2] == ["sov_obelisk_impact", "sov_kick_hit"], "sov_kick_hit is not the second loudest impact of the Sovereign set")
        hp = {n: hp_rms_db(x) for n, x in data.items() if n.startswith("sov_")}
        weak = [n for n, v in hp.items() if v < rms_db(data[n]) - 6.0]
        print("  Sovereign files that lose more than 6 dB when everything below 250 Hz is removed: %s" % (", ".join(weak) or "none"))
        check(not weak, "relies on sub-250 Hz energy: %s" % ", ".join(weak))
        check(hp.get("sov_timestop_ambience", 0.0) > -32.0, "sov_timestop_ambience has less than -32 dBFS above 250 Hz")
    mnd = {n: x for n, x in data.items() if n.startswith("mnd_")}
    if mnd:
        loss = {n: rms_db(x) - hp_rms_db(x) for n, x in mnd.items()}
        print("  Mender: loss when everything below 250 Hz is removed (dB): %s" % "  ".join("%s %.1f" % (n[4:], v) for n, v in loss.items()))
        weak = [n for n, v in loss.items() if v > 6.0]
        check(not weak, "relies on sub-250 Hz energy: %s" % ", ".join(weak))
        order = sorted((n for n in mnd if n not in VOICE), key=lambda n: S.active_rms_db(mnd[n]), reverse=True)
        print("  Mender, loudest non-voice sounds: %s" % ", ".join("%s %.1f" % (n, S.active_rms_db(mnd[n])) for n in order[:3]))

    lmp = {n: x for n, x in data.items() if n.startswith("lmp_")}
    if lmp:
        loss = {n: rms_db(x) - hp_rms_db(x) for n, x in lmp.items()}
        print("  Lamplighter: loss when everything below 250 Hz is removed (dB): %s" % "  ".join("%s %.1f" % (n[4:], v) for n, v in loss.items()))
        weak = [n for n, v in loss.items() if v > 6.0]
        check(not weak, "relies on sub-250 Hz energy: %s" % ", ".join(weak))
        order = sorted((n for n in lmp if n not in VOICE), key=lambda n: S.active_rms_db(lmp[n]), reverse=True)
        print("  Lamplighter, loudest non-voice sounds: %s" % ", ".join("%s %.1f" % (n, S.active_rms_db(lmp[n])) for n in order[:4]))
        check(order[0] == "lmp_charge_blast", "lmp_charge_blast is not the loudest sound of the Lamplighter set")

    vrn = {n: x for n, x in data.items() if n.startswith("vrn_")}
    if vrn:
        loss = {n: rms_db(x) - hp_rms_db(x) for n, x in vrn.items()}
        print("  Warden: loss when everything below 250 Hz is removed (dB): %s" % "  ".join("%s %.1f" % (n[4:], v) for n, v in loss.items()))
        weak = [n for n, v in loss.items() if v > 6.0]
        check(not weak, "relies on sub-250 Hz energy: %s" % ", ".join(weak))
        order = sorted((n for n in vrn if n not in VOICE), key=lambda n: S.active_rms_db(vrn[n]), reverse=True)
        print("  Warden, loudest non-voice sounds: %s" % ", ".join("%s %.1f" % (n, S.active_rms_db(vrn[n])) for n in order[:4]))
        check(order[0] == "vrn_overload_hit", "vrn_overload_hit is not the loudest sound of the Warden set")

    # Warden timing contracts
    def first_rise(x, t_from, t_to, frac=0.25, smooth=0.001):
        """Time at which the envelope first exceeds floor + frac * (peak - floor) inside [t_from, t_to]."""
        e = envelope(x, smooth)
        a, b = max(0, int(t_from * SR)), int(t_to * SR)
        floor = float(np.min(e[a: a + max(1, int(0.004 * SR))]))
        return (a + int(np.argmax(e[a:b] > floor + frac * (float(np.max(e[a:b])) - floor)))) / SR

    if "vrn_heartbeat" in data:
        x = data["vrn_heartbeat"]
        lub = first_rise(x, 0.0, 0.10)
        dub = first_rise(x, S.VRN_HEART_DUB - 0.030, S.VRN_HEART_DUB + 0.060)
        tail = rms_db(x[-int(0.040 * SR):])
        loop = np.tile(x, 3)
        seam = len(x)
        seam_pk = float(np.max(np.abs(loop[seam - int(0.010 * SR): seam + int(0.003 * SR)])))
        step = float(np.max(np.abs(np.diff(loop[seam - 4: seam + 4]))))
        lub_hp = hp_rms_db(x[: int(0.25 * SR)])
        print("\nvrn_heartbeat: lub onset %.2f ms, dub onset %.4f s (designed %.3f); last 40 ms at %.1f dBFS;" % (lub * 1e3, dub, S.VRN_HEART_DUB, tail))
        print("  looped back-to-back: peak within 10 ms before / 3 ms after the seam %.1f dBFS, largest sample step across it %.1e;" % (dbfs(seam_pk), step))
        print("  energy above 250 Hz: %.1f %% (loss %.1f dB); dub is %.1f dB below lub" % (
            100.0 * 10 ** ((hp_rms_db(x) - rms_db(x)) / 10.0), rms_db(x) - hp_rms_db(x),
            dbfs(float(np.max(np.abs(x[: int(0.2 * SR)])))) - dbfs(float(np.max(np.abs(x[int(0.26 * SR):]))))))
        check(lub <= 0.010, "vrn_heartbeat: lub later than 10 ms")
        check(abs(dub - S.VRN_HEART_DUB) <= 0.010, "vrn_heartbeat: dub not at about 0.28 s")
        check(tail < -55.0, "vrn_heartbeat: something is still sounding in the last 40 ms (it would be cut off in the loop)")
        check(seam_pk < 10 ** (-40.0 / 20.0) and step < 1e-3, "vrn_heartbeat does not loop cleanly")
        check(rms_db(x) - hp_rms_db(x) < 3.0, "vrn_heartbeat: less than half of its energy is above 250 Hz")
    if "vrn_life" in data:
        pop = first_rise(data["vrn_life"], S.VRN_LIFE_POP - 0.008, S.VRN_LIFE_POP + 0.030, 0.5)
        sos = signal.butter(4, 2400.0, btype="high", fs=SR, output="sos")
        eh = envelope(signal.sosfiltfilt(sos, data["vrn_life"]), 0.005)
        late = eh[int(0.5 * SR):]
        chirp_t = 0.5 + int(np.argmax(late > 0.3 * late.max())) / SR
        print("vrn_life: pop onset %.4f s (designed %.3f); chirp starts at %.3f s (designed 0.580)" % (pop, S.VRN_LIFE_POP, chirp_t))
        check(abs(pop - S.VRN_LIFE_POP) <= 0.010, "vrn_life: pop not at about 0.35 s")
        check(abs(chirp_t - 0.580) <= 0.020, "vrn_life: no chirp at the end")
    if "vrn_bloom" in data:
        sos = signal.butter(6, 2300.0, btype="high", fs=SR, output="sos")
        xh = signal.sosfiltfilt(sos, data["vrn_bloom"])
        found = tick_times(data["vrn_bloom"], 2300.0, 0.015, 0.25)
        found = found[found > 0.45]
        print("vrn_bloom: sparkle pings found at (s): %s (designed from %.3f)" % (" ".join("%.3f" % v for v in found), S.VRN_BLOOM_SPARKLE))
        check(len(found) >= 3 and np.min(np.abs(found - S.VRN_BLOOM_SPARKLE)) <= 0.010, "vrn_bloom: sparkle not at about 0.5 s")
    if "vrn_overload_hit" in data:
        x = data["vrn_overload_hit"]
        hit = first_rise(x, 0.0, 0.05)
        beat = first_rise(x, S.VRN_OVERLOAD_BEAT - 0.006, S.VRN_OVERLOAD_BEAT + 0.060, 0.5)
        print("vrn_overload_hit: impact onset %.2f ms; first heartbeat onset %.4f s (designed %.3f); rush level 0.2-0.4 s %.1f dBFS, 0.55-0.75 s %.1f dBFS" % (
            hit * 1e3, beat, S.VRN_OVERLOAD_BEAT, rms_db(x[int(0.2 * SR): int(0.4 * SR)]), rms_db(x[int(0.55 * SR): int(0.75 * SR)])))
        check(hit <= 0.010, "vrn_overload_hit: impact later than 10 ms")
        check(abs(beat - S.VRN_OVERLOAD_BEAT) <= 0.010, "vrn_overload_hit: heartbeat not at 0.80 s")
        check(rms_db(x[int(0.55 * SR): int(0.75 * SR)]) > rms_db(x[int(0.2 * SR): int(0.4 * SR)]) + 3.0, "vrn_overload_hit: the rush does not rise")

    # Lamplighter timing contracts
    if "lmp_pinch" in data:
        x = data["lmp_pinch"]
        e = envelope(x, 0.0005)
        onset = int(np.argmax(e > 0.25 * e.max())) / SR
        print("\nlmp_pinch: first transient reaches 25 %% of the peak at %.2f ms; envelope peak at %.2f ms" % (onset * 1e3, int(np.argmax(e)) / SR * 1e3))
        check(onset <= 0.010, "lmp_pinch transient later than 10 ms")
    if "lmp_rewind" in data:
        x = data["lmp_rewind"]
        e = envelope(x, 0.001)
        a, b = int((S.LMP_REWIND_SNAP - 0.012) * SR), int((S.LMP_REWIND_SNAP + 0.020) * SR)
        floor = float(np.min(e[a - int(0.004 * SR): a + int(0.011 * SR)]))
        onset = (a + int(np.argmax(e[a:b] > floor + 0.25 * (float(np.max(e[a:b])) - floor)))) / SR
        peak_t = int(np.argmax(np.abs(x))) / SR
        print("lmp_rewind: snap designed at %.3f s; onset %.4f s (%+.2f ms); largest sample of the file at %.4f s; swell just before it is %.1f dB below the snap" % (
            S.LMP_REWIND_SNAP, onset, (onset - S.LMP_REWIND_SNAP) * 1e3, peak_t, dbfs(float(np.max(e[a:b])) / max(float(np.max(e[:a])), 1e-9))))
        check(abs(onset - S.LMP_REWIND_SNAP) <= 0.002, "lmp_rewind snap is %.2f ms off 0.800 s" % ((onset - S.LMP_REWIND_SNAP) * 1e3))
        check(abs(peak_t - S.LMP_REWIND_SNAP) <= 0.010, "the loudest instant of lmp_rewind is not the snap")
        sos = signal.butter(6, 2500.0, btype="high", fs=SR, output="sos")     # above the whoosh
        eh = envelope(signal.sosfiltfilt(sos, x), 0.002)
        rows = []
        xh = signal.sosfiltfilt(sos, x)
        ends = list(S.LMP_REWIND_TICKS) + [S.LMP_REWIND_SNAP]
        for k, te in enumerate(S.LMP_REWIND_TICKS):
            i = int(te * SR)
            s_ = int(0.008 * SR)                                  # search +-8 ms around the designed click
            pk_i = i - s_ + int(np.argmax(eh[i - s_: i + s_]))
            w = int(min(0.030, 0.40 * (ends[k + 1] - te)) * SR)   # compare equal windows that stay clear of the next tick
            before = rms_db(xh[pk_i - w: pk_i - int(0.002 * SR)])
            after = rms_db(xh[pk_i + int(0.002 * SR): pk_i + w])
            rows.append((pk_i / SR, before - after))
        print("  reversed ticks, click found at (s): %s" % " ".join("%.3f" % r[0] for r in rows))
        print("  level just before minus just after each click (dB; positive = it swells INTO the click): %s" % " ".join("%+.0f" % r[1] for r in rows))
        check(max(abs(r[0] - te) for r, te in zip(rows, S.LMP_REWIND_TICKS)) <= 0.004, "lmp_rewind: a reversed tick is not where it was designed")
        check(all(r[1] > 3.0 for r in rows), "lmp_rewind: the ticks before the snap do not all swell into their clicks")
        found = tick_times(x[int(0.9 * SR):], 2500.0, 0.050, 0.3) + 0.9
        print("  forward ticks after the snap found at (s): %s (designed %s); level of the last 150 ms: %.1f dBFS" % (
            " ".join("%.3f" % v for v in found), " ".join("%.3f" % v for v in S.LMP_REWIND_SETTLE), rms_db(x[-int(0.15 * SR):])))
        check(len(found) == 2 and np.max(np.abs(found - np.array(S.LMP_REWIND_SETTLE))) <= 0.006, "lmp_rewind: the two settling ticks are not at 1.05 / 1.35 s")
        check(rms_db(x[-int(0.15 * SR):]) < -55.0, "lmp_rewind does not end in silence")
    if "lmp_hide" in data:
        found = tick_times(data["lmp_hide"], 300.0, 0.050, 0.3)
        print("lmp_hide: events found at (s): %s (clunk designed at %.3f, pulses at 0.680 / 0.820)" % (" ".join("%.3f" % v for v in found), S.LMP_HIDE_CLUNK))
        check(np.min(np.abs(found - S.LMP_HIDE_CLUNK)) <= 0.006, "lmp_hide: no clunk at 0.60 s")

    # Mender timing contracts: the lock of the cage and the clack of the restore variants
    if "mnd_cage_build" in data:
        x = data["mnd_cage_build"]
        e = envelope(x, 0.001)
        a, b = int((S.MND_CAGE_LOCK - 0.012) * SR), int((S.MND_CAGE_LOCK + 0.020) * SR)
        floor = float(np.min(e[a - int(0.004 * SR): a + int(0.010 * SR)]))
        onset = (a + int(np.argmax(e[a:b] > floor + 0.25 * (float(np.max(e[a:b])) - floor)))) / SR
        peak_t = int(np.argmax(np.abs(x))) / SR
        slams = S.mnd_cage_slams()
        found = tick_times(x, 1500.0, 0.010, 0.04)
        near = np.array([found[np.argmin(np.abs(found - w))] for w in slams])
        print("\nmnd_cage_build: lock designed at %.3f s; onset of the lock transient %.4f s (%+.2f ms); largest sample of the file at %.4f s" % (
            S.MND_CAGE_LOCK, onset, (onset - S.MND_CAGE_LOCK) * 1e3, peak_t))
        print("  slams designed (s): %s" % " ".join("%.3f" % v for v in slams))
        print("  slams measured (s): %s" % " ".join("%.3f" % v for v in near))
        check(abs(onset - S.MND_CAGE_LOCK) <= 0.002, "mnd_cage_build lock is %.2f ms off 0.400 s" % ((onset - S.MND_CAGE_LOCK) * 1e3))
        check(abs(peak_t - S.MND_CAGE_LOCK) <= 0.020, "the loudest instant of mnd_cage_build is not the lock")
        check(np.max(np.abs(near - slams)) <= 0.006, "mnd_cage_build: a designed slam was not found within 6 ms")
    for name in ("mnd_restore1", "mnd_restore2"):
        if name in data:
            x = data[name]
            e = envelope(x, 0.001)
            pk_t = int(np.argmax(e)) / SR
            a = int((S.MND_RESTORE_CLACK - 0.010) * SR)
            pre = float(np.max(e[:a]))
            onset = (a + int(np.argmax(e[a:] > pre + 0.25 * (float(np.max(e)) - pre)))) / SR
            after = rms_db(x[int((pk_t + 0.045) * SR):])
            print("%s: clack onset %.4f s (designed %.3f), envelope peak %.4f s; swell before it peaks %.1f dB below the clack; %.1f dBFS left 45 ms after it" % (
                name, onset, S.MND_RESTORE_CLACK, pk_t, dbfs(float(np.max(e)) / max(pre, 1e-9)), after))
            check(0.25 <= pk_t <= 0.30, "%s: the clack (envelope peak) is at %.3f s, not within 0.25-0.30 s" % (name, pk_t))
            check(abs(onset - S.MND_RESTORE_CLACK) <= 0.003, "%s: clack onset %.4f s is off the designed %.3f s" % (name, onset, S.MND_RESTORE_CLACK))
            check(after < S.active_rms_db(x) - 12.0, "%s: something audible is left after the clack" % name)

    for vname, sname in (("timestop_voice", "timestop_start"), ("sov_timestop_voice", "sov_timestop_start")):
        if vname not in data or sname not in data:
            continue
        v = data[vname]
        st = data[sname]
        sos = signal.butter(4, [300.0, 4000.0], btype="band", fs=SR, output="sos")
        tail = st[int(0.35 * SR):]
        print("\n%s vs %s tail (t >= 0.35 s)" % (vname, sname))
        print("  voice active RMS %.1f dBFS | start tail: rms %.1f, active %.1f, loudest 50 ms %.1f dBFS" % (
            S.active_rms_db(v), rms_db(tail), S.active_rms_db(tail), S.active_rms_db(tail, 0.050, 0.010, 0.0)))
        vb, tb = signal.sosfilt(sos, v), signal.sosfilt(sos, tail)
        print("  speech band 300-4000 Hz: voice active %.1f dBFS, start tail active %.1f dBFS" % (S.active_rms_db(vb), S.active_rms_db(tb)))
        check(S.active_rms_db(v) - S.active_rms_db(tail) >= 6.0, "%s is not clearly above the tail of %s" % (vname, sname))
        first = edge_quiet_time(v, -20.0)[0]
        print("  speech onset (first sample above -20 dB re peak): %.1f ms" % (first * 1e3))
        check(first <= 0.050, "speech starts later than 50 ms")

    for bname, cutoff in (("barrage_voice", 4000.0), ("sov_barrage_voice", 7000.0), ("mnd_barrage_voice", 7000.0),
                          ("lmp_barrage_voice", 9000.0), ("vrn_barrage_voice", 5000.0)):
        if bname not in data:
            continue
        on, pkt = barrage_onsets(data[bname])
        grid = S.BARRAGE_T0 + S.BARRAGE_STEP * np.arange(S.BARRAGE_COUNT)
        err = (on - grid) * 1e3
        print("\n%s: %d syllables" % (bname, len(on)))
        print("  onset - grid (ms): min %+.2f  max %+.2f  mean %+.2f" % (err.min(), err.max(), err.mean()))
        print("  onset spacing (ms): min %.2f  max %.2f" % (np.diff(on).min() * 1e3, np.diff(on).max() * 1e3))
        print("  envelope peak - grid (ms): min %+.1f  max %+.1f  mean %+.1f ; peak spacing %.1f..%.1f ms" % (
            ((pkt - grid) * 1e3).min(), ((pkt - grid) * 1e3).max(), ((pkt - grid) * 1e3).mean(), np.diff(pkt).min() * 1e3, np.diff(pkt).max() * 1e3))
        lv = [rms_db(data[bname][int(g * SR): int((g + 0.09) * SR)]) for g in grid]
        print("  syllable level (dBFS) first 5: %s  last 5: %s" % (" ".join("%.1f" % v for v in lv[:5]), " ".join("%.1f" % v for v in lv[-5:])))
        hf = barrage_hf_peaks(data[bname], cutoff)
        print("  blind peak picking above %.0f kHz: %d peaks; first %.4f s; spacing min %.2f max %.2f mean %.3f ms" % (
            cutoff / 1e3, len(hf), hf[0], np.diff(hf).min() * 1e3, np.diff(hf).max() * 1e3, np.diff(hf).mean() * 1e3))
        if len(hf) == S.BARRAGE_COUNT:
            print("  HF burst peak - grid (ms): min %+.2f  max %+.2f" % (((hf - grid) * 1e3).min(), ((hf - grid) * 1e3).max()))
            check(np.max(np.abs(hf - grid)) <= 0.003, "%s: beat markers off the grid by more than 3 ms" % bname)
        check(len(hf) == S.BARRAGE_COUNT, "%s: expected %d beat markers, found %d" % (bname, S.BARRAGE_COUNT, len(hf)))
        check(np.max(np.abs(err)) <= 3.0, "%s onset off the grid by %.2f ms" % (bname, np.max(np.abs(err))))
        check(np.mean(lv[-5:]) > np.mean(lv[:5]) + 3.0, "%s intensity does not grow" % bname)

    # designed click schedules vs events found in the audio (novelty peaks of the high band)
    for name, lo, want in (("timestop_start", 1200.0, S.timestop_start_ticks()), ("timestop_end", 1500.0, S.timestop_end_ticks()),
                           ("heavy_charge", 3000.0, np.array(S.heavy_charge_clicks())),
                           ("sov_timestop_start", 1500.0, S.timestop_start_ticks()), ("sov_timestop_end", 2000.0, S.timestop_end_ticks())):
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
            low = name in ("timestop_ambience", "heavy_hit", "timestop_start", "sov_timestop_ambience", "sov_obelisk_impact", "mnd_mend")
            spectrogram_png(x, name, os.path.join(png_dir, name + ".png"), fmax=8000.0 if low else 12000.0)
        print("\nspectrograms written to %s" % png_dir)

    if "--asr" in argv:
        try:
            from pocketsphinx import Decoder
            dec = Decoder(samprate=16000, loglevel="FATAL")

            def hear(x, sr):
                """Hypotheses of 8 decodes (4 noise seeds x 2 low noise floors; PocketSphinx dislikes digital silence)."""
                g = math.gcd(16000, sr)
                x16 = signal.resample_poly(x, 16000 // g, sr // g)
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
                return hyps

            print("\nASR (PocketSphinx, stock en-us model + open-vocabulary trigram LM, 8 noise-floor conditions each;")
            print("     'obelisk' is not in its dictionary, so that line can only be compared with its raw stem):")
            for name, (words, stem) in SPOKEN.items():
                if name not in data:
                    continue
                h = hear(data[name], SR)
                line = "  %-24s %-18r %d/8 exact; heard: %s" % (name, words, sum(v == words for v in h), sorted(set(h)))
                raw_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "voice_stems", stem + ".wav")
                if os.path.isfile(raw_path):
                    rx, rsr = sf.read(raw_path, dtype="float64")
                    rh = hear(rx, rsr)
                    line += "\n  %-24s %-18s %d/8 exact; heard: %s" % ("  (raw espeak stem)", "", sum(v == words for v in rh), sorted(set(rh)))
                print(line)
        except ImportError:
            print("\nASR: pocketsphinx is not installed - skipped")

    print("\n%s" % ("ALL CHECKS PASSED" if not fails else "%d CHECK(S) FAILED" % len(fails)))
    return 0 if not fails else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv))
