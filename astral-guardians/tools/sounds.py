#!/usr/bin/env python3
"""
sounds - the complete, original sound set of Astral Guardians (guardian No.001,
MIDNIGHT SENTINEL, No.002, NOON SOVEREIGN, No.003, DAWN MENDER, No.004, DUSK
LAMPLIGHTER, and No.005, VERNAL WARDEN), synthesized from nothing but maths.

Every file is built in Python/numpy: there are no samples, no downloaded audio and
nothing copied from anywhere. The only non-procedural inputs are ten small speech
stems (tools/voice_stems/*.wav) that were generated with espeak-ng and are
re-processed here into the guardians' voices; if a stem is missing the build
re-creates it by calling espeak-ng with the same arguments.

    python3 tools/sounds.py <out_dir>        # writes <out_dir>/<basename>.ogg

    from sounds import SOUND_EVENTS, build
    build("packs/RP/sounds/astral")          # -> SOUND_EVENTS

Output: OGG Vorbis, mono, 44100 Hz. The synthesis is deterministic (fixed seeds):
two runs give identical float arrays (see render_all() / pcm_digest()).

Conventions shared by every sound
  * the first transient sits a few ms into the file, behind a 3 ms fade-in, and the
    file ends with a fade-out of at least 10 ms, so no file can click at its edges;
  * DC is removed, the peak stays below -1 dBFS (also after Vorbis decoding);
  * loudness is set per sound as the RMS of its "active part" (see active_rms_db).

The tonal centre of the whole set is A (the drone of stopped time sits on A1/E2,
chimes are A major, the big bell hums on A2) so that overlapping sounds agree.
"""
from __future__ import annotations

import hashlib
import math
import os
import shutil
import subprocess
import sys
import tempfile
import zlib
from functools import lru_cache
from typing import Callable, Dict, List, Optional, Sequence, Tuple

import numpy as np
import soundfile as sf
from scipy import signal

SR = 44100
SEED = 0x5E17                       # salt of every random generator in this file
PRE = 0.004                         # lead-in before the first transient of a file (s)
PEAK_CEILING_DB = -1.5              # peak of the synthesized arrays
DECODED_PEAK_LIMIT_DB = -1.0        # peak the decoded OGG must not exceed
VORBIS_COMPRESSION = 0.5            # libsndfile compression level (= Vorbis quality 0.5, "q5")

HERE = os.path.dirname(os.path.abspath(__file__))
VOICE_STEM = os.path.join(HERE, "voice_stems", "zero_hour.wav")
# The exact command that produced the stem (and re-creates it when it is missing).
ESPEAK_ARGS = ["-v", "en-us+victor", "-s", "125", "-p", "45"]
ESPEAK_TEXT = "Zero hour!"

# ----------------------------------------------------------------------------- events

def _event(files: Sequence[str], volume: float = 1.0, max_distance: float = 24.0) -> dict:
    return {"files": list(files), "volume": volume, "max_distance": max_distance, "category": "player"}


SOUND_EVENTS: Dict[str, dict] = {
    "astral.summon":            _event(["summon"]),
    "astral.desummon":          _event(["desummon"]),
    "astral.switch":            _event(["switch"], 0.6, 16.0),
    "astral.deny":              _event(["deny"], 0.6, 16.0),
    "astral.tick":              _event(["tick"], 0.6, 16.0),
    "astral.swing":             _event(["swing1", "swing2"]),
    "astral.hit":               _event(["hit1", "hit2", "hit3"]),
    "astral.cry":               _event(["cry1", "cry2"]),
    "astral.heavy_charge":      _event(["heavy_charge"]),
    "astral.heavy_hit":         _event(["heavy_hit"]),
    "astral.barrage_voice":     _event(["barrage_voice"]),
    "astral.barrage_end_voice": _event(["barrage_end_voice"]),
    "astral.lance_fire":        _event(["lance_fire"]),
    "astral.lance_hit":         _event(["lance_hit"]),
    "astral.counter_ready":     _event(["counter_ready"]),
    "astral.counter_trigger":   _event(["counter_trigger"]),
    "astral.timestop_voice":    _event(["timestop_voice"], 1.0, 48.0),
    "astral.timestop_start":    _event(["timestop_start"], 1.0, 48.0),
    "astral.timestop_ambience": _event(["timestop_ambience"], 1.0, 48.0),
    "astral.timestop_end":      _event(["timestop_end"], 1.0, 48.0),
    # guardian No.002, NOON SOVEREIGN
    "astral.sov_barrage_voice":      _event(["sov_barrage_voice"]),
    "astral.sov_barrage_end_voice":  _event(["sov_barrage_end_voice"]),
    "astral.sov_kick_swing":         _event(["sov_kick_swing"]),
    "astral.sov_kick_hit":           _event(["sov_kick_hit"]),
    "astral.sov_blade_throw":        _event(["sov_blade_throw"]),
    "astral.sov_blade_hit":          _event(["sov_blade_hit1", "sov_blade_hit2"]),
    "astral.sov_obelisk_voice":      _event(["sov_obelisk_voice"]),
    "astral.sov_obelisk_fall":       _event(["sov_obelisk_fall"]),
    "astral.sov_obelisk_impact":     _event(["sov_obelisk_impact"], 1.0, 48.0),
    "astral.sov_timestop_voice":     _event(["sov_timestop_voice"], 1.0, 48.0),
    "astral.sov_timestop_start":     _event(["sov_timestop_start"], 1.0, 48.0),
    "astral.sov_timestop_ambience":  _event(["sov_timestop_ambience"], 1.0, 48.0),
    "astral.sov_timestop_end_voice": _event(["sov_timestop_end_voice"], 1.0, 48.0),
    "astral.sov_timestop_end":       _event(["sov_timestop_end"], 1.0, 48.0),
    # guardian No.003, DAWN MENDER
    "astral.mnd_barrage_voice":      _event(["mnd_barrage_voice"]),
    "astral.mnd_barrage_end_voice":  _event(["mnd_barrage_end_voice"]),
    "astral.mnd_mend":               _event(["mnd_mend"]),
    "astral.mnd_shatter":            _event(["mnd_shatter"]),
    "astral.mnd_restore":            _event(["mnd_restore1", "mnd_restore2"]),
    "astral.mnd_rebuild_cast":       _event(["mnd_rebuild_cast"]),
    "astral.mnd_recall_throw":       _event(["mnd_recall_throw"]),
    "astral.mnd_recall_hit":         _event(["mnd_recall_hit1", "mnd_recall_hit2"]),
    "astral.mnd_cage_voice":         _event(["mnd_cage_voice"], 1.0, 48.0),
    "astral.mnd_cage_build":         _event(["mnd_cage_build"], 1.0, 48.0),
    "astral.mnd_cage_break":         _event(["mnd_cage_break"], 1.0, 48.0),
    # guardian No.004, DUSK LAMPLIGHTER
    "astral.lmp_name_voice":         _event(["lmp_name_voice"]),
    "astral.lmp_barrage_voice":      _event(["lmp_barrage_voice"]),
    "astral.lmp_barrage_end_voice":  _event(["lmp_barrage_end_voice"]),
    "astral.lmp_plant":              _event(["lmp_plant"]),
    "astral.lmp_pinch":              _event(["lmp_pinch"]),
    "astral.lmp_charge_blast":       _event(["lmp_charge_blast"], 1.0, 48.0),
    "astral.lmp_moth_voice":         _event(["lmp_moth_voice"]),
    "astral.lmp_moth_release":       _event(["lmp_moth_release"]),
    "astral.lmp_moth_tick":          _event(["lmp_moth_tick1", "lmp_moth_tick2"]),
    "astral.lmp_moth_blast":         _event(["lmp_moth_blast"], 1.0, 48.0),
    "astral.lmp_bubble_fire":        _event(["lmp_bubble_fire"]),
    "astral.lmp_bubble_blast":       _event(["lmp_bubble_blast"], 1.0, 48.0),
    "astral.lmp_hide":               _event(["lmp_hide"]),
    "astral.lmp_trigger_voice":      _event(["lmp_trigger_voice"], 1.0, 48.0),
    "astral.lmp_trigger_blast":      _event(["lmp_trigger_blast"], 1.0, 48.0),
    "astral.lmp_rewind":             _event(["lmp_rewind"], 1.0, 48.0),
    # guardian No.005, VERNAL WARDEN
    "astral.vrn_name_voice":         _event(["vrn_name_voice"]),
    "astral.vrn_barrage_voice":      _event(["vrn_barrage_voice"]),
    "astral.vrn_barrage_end_voice":  _event(["vrn_barrage_end_voice"]),
    "astral.vrn_life":               _event(["vrn_life"]),
    "astral.vrn_revert":             _event(["vrn_revert"]),
    "astral.vrn_bite":               _event(["vrn_bite1", "vrn_bite2"]),
    "astral.vrn_grow":               _event(["vrn_grow"]),
    "astral.vrn_snare":              _event(["vrn_snare1", "vrn_snare2"]),
    "astral.vrn_heal":               _event(["vrn_heal"]),
    "astral.vrn_bloom":              _event(["vrn_bloom"]),
    "astral.vrn_reflect":            _event(["vrn_reflect1", "vrn_reflect2"]),
    "astral.vrn_overload_voice":     _event(["vrn_overload_voice"], 1.0, 48.0),
    "astral.vrn_overload_hit":       _event(["vrn_overload_hit"], 1.0, 48.0),
    "astral.vrn_heartbeat":          _event(["vrn_heartbeat"], 1.0, 48.0),
}

# Timing contract of the barrage cry: syllable k starts at BARRAGE_T0 + k * BARRAGE_STEP.
BARRAGE_T0 = 0.020
BARRAGE_STEP = 0.100
BARRAGE_COUNT = 30

# ----------------------------------------------------------------------------- basics

def n_(sec: float) -> int:
    return int(round(sec * SR))


def tgrid(n: int) -> np.ndarray:
    return np.arange(n, dtype=np.float64) / SR


def db(x: float) -> float:
    return 10.0 ** (x / 20.0)


def _rng(tag: str) -> np.random.Generator:
    """Independent, reproducible generator per sound (never the process-global one)."""
    return np.random.default_rng([SEED, zlib.crc32(tag.encode("utf8"))])


def smoothstep(x):
    x = np.clip(x, 0.0, 1.0)
    return x * x * (3.0 - 2.0 * x)


def pk(x: np.ndarray, peak: float = 1.0) -> np.ndarray:
    """Scale a layer to a given peak."""
    m = float(np.max(np.abs(x))) if len(x) else 0.0
    return x if m <= 0.0 else x * (peak / m)


def put(buf: np.ndarray, x: np.ndarray, t0: float, gain: float = 1.0) -> None:
    """Mix x into buf at time t0 (sample accurate, truncated at the end of buf)."""
    i = int(round(t0 * SR))
    if i < 0:
        x = x[-i:]
        i = 0
    j = min(len(buf), i + len(x))
    if j > i:
        buf[i:j] += gain * x[: j - i]


def phase_of(freq: np.ndarray) -> np.ndarray:
    """Phase (rad) of an oscillator following a per-sample frequency curve, starting at 0."""
    ph = np.empty(len(freq))
    ph[0] = 0.0
    np.cumsum(freq[:-1], out=ph[1:])
    return ph * (2.0 * np.pi / SR)


def end_fade(x: np.ndarray, sec: float = 0.006) -> np.ndarray:
    """Raised-cosine fade over the last `sec` seconds (at most a quarter of x), in place.
    Every layer goes through this so that no layer is cut off mid-ring inside a mix."""
    r = min(len(x) // 4, n_(sec))
    if r >= 2:
        x[-r:] *= 0.5 + 0.5 * np.cos(np.pi * (np.arange(r) + 1) / r)
    return x


def env_exp(n: int, tau: float, attack: float = 0.0004) -> np.ndarray:
    """Percussive envelope: short raised-cosine attack, exponential decay (time constant
    tau), and a final fade so that it ends at exactly 0."""
    e = np.exp(-tgrid(n) / tau)
    a = min(n, max(2, n_(attack)))
    e[:a] *= 0.5 - 0.5 * np.cos(np.pi * np.arange(a) / a)
    return end_fade(e)


def fade(x: np.ndarray, fin: float, fout: float) -> np.ndarray:
    """Raised-cosine fade-in / fade-out; the first and last sample become exactly 0."""
    y = x.copy()
    a = min(len(y) // 2, max(2, n_(fin)))
    b = min(len(y) // 2, max(2, n_(fout)))
    y[:a] *= 0.5 - 0.5 * np.cos(np.pi * np.arange(a) / a)
    y[-b:] *= 0.5 + 0.5 * np.cos(np.pi * (np.arange(b) + 1) / b)
    return y


# ----------------------------------------------------------------------------- filters

@lru_cache(maxsize=None)
def _sos(kind: str, f1: float, f2: float, order: int):
    if kind == "band":
        return signal.butter(order, [f1, f2], btype="band", fs=SR, output="sos")
    return signal.butter(order, f1, btype=kind, fs=SR, output="sos")


def lp(x, fc, order=2):
    return signal.sosfilt(_sos("low", float(fc), 0.0, order), x)


def hp(x, fc, order=2):
    return signal.sosfilt(_sos("high", float(fc), 0.0, order), x)


def bp(x, f1, f2, order=2):
    return signal.sosfilt(_sos("band", float(f1), float(min(f2, 0.49 * SR)), order), x)


def peq(x, f0, gain_db, q=1.0):
    """Peaking EQ (RBJ cookbook)."""
    a_ = 10.0 ** (gain_db / 40.0)
    w0 = 2.0 * np.pi * f0 / SR
    al = np.sin(w0) / (2.0 * q)
    b = np.array([1 + al * a_, -2 * np.cos(w0), 1 - al * a_])
    a = np.array([1 + al / a_, -2 * np.cos(w0), 1 - al / a_])
    return signal.lfilter(b / a[0], a / a[0], x)


def shelf(x, f0, gain_db, high=False, slope=0.9):
    """Low / high shelf (RBJ cookbook)."""
    a_ = 10.0 ** (gain_db / 40.0)
    w0 = 2.0 * np.pi * f0 / SR
    cw, sw = np.cos(w0), np.sin(w0)
    al = sw / 2.0 * np.sqrt((a_ + 1.0 / a_) * (1.0 / slope - 1.0) + 2.0)
    k = 2.0 * np.sqrt(a_) * al
    if high:
        b = np.array([a_ * ((a_ + 1) + (a_ - 1) * cw + k), -2 * a_ * ((a_ - 1) + (a_ + 1) * cw), a_ * ((a_ + 1) + (a_ - 1) * cw - k)])
        a = np.array([(a_ + 1) - (a_ - 1) * cw + k, 2 * ((a_ - 1) - (a_ + 1) * cw), (a_ + 1) - (a_ - 1) * cw - k])
    else:
        b = np.array([a_ * ((a_ + 1) - (a_ - 1) * cw + k), 2 * a_ * ((a_ - 1) - (a_ + 1) * cw), a_ * ((a_ + 1) - (a_ - 1) * cw - k)])
        a = np.array([(a_ + 1) + (a_ - 1) * cw + k, -2 * ((a_ - 1) + (a_ + 1) * cw), (a_ + 1) + (a_ - 1) * cw - k])
    return signal.lfilter(b / a[0], a / a[0], x)


def sat(x: np.ndarray, drive: float) -> np.ndarray:
    """Soft saturation of a roughly unit-peak signal (tanh), unit peak out."""
    return np.tanh(x * drive) / np.tanh(drive)


def resonator(x: np.ndarray, f, bw, block: int = 24) -> np.ndarray:
    """Klatt-style 2-pole resonator with unity gain at DC. f / bw may be per-sample curves."""
    if np.ndim(f) == 0 and np.ndim(bw) == 0:
        c = -math.exp(-2.0 * math.pi * bw / SR)
        b = 2.0 * math.exp(-math.pi * bw / SR) * math.cos(2.0 * math.pi * f / SR)
        return signal.lfilter([1.0 - b - c], [1.0, -b, -c], x)
    f = np.broadcast_to(np.asarray(f, dtype=np.float64), x.shape)
    bw = np.broadcast_to(np.asarray(bw, dtype=np.float64), x.shape)
    y = np.empty_like(x)
    y1 = y2 = 0.0
    for i in range(0, len(x), block):
        j = min(len(x), i + block)
        m = (i + j) // 2
        c = -math.exp(-2.0 * math.pi * bw[m] / SR)
        b = 2.0 * math.exp(-math.pi * bw[m] / SR) * math.cos(2.0 * math.pi * f[m] / SR)
        seg, _ = signal.lfilter([1.0 - b - c], [1.0, -b, -c], x[i:j], zi=[b * y1 + c * y2, c * y1])
        y[i:j] = seg
        if j - i >= 2:
            y1, y2 = seg[-1], seg[-2]
        else:
            y1, y2 = seg[-1], y1
    return y


# ----------------------------------------------------------------------------- generators

def shaped_noise(rng: np.random.Generator, n: int, band: Callable, nfft: int = 512) -> np.ndarray:
    """White noise re-shaped in the STFT domain.

    band(t, f) -> gain, called with t as a column (frame centre times, s) and f as a
    row (bin frequencies, Hz). This gives noise bands that sweep along any curve
    (whooshes) without a sample loop.
    """
    hop = nfft // 4
    x = rng.standard_normal(n + 2 * nfft)
    w = np.hanning(nfft + 1)[:-1]
    nfr = 1 + (len(x) - nfft) // hop
    idx = np.arange(nfft)[None, :] + hop * np.arange(nfr)[:, None]
    spec = np.fft.rfft(x[idx] * w, axis=1)
    tf = (np.arange(nfr) * hop + nfft / 2 - nfft) / SR
    ff = np.fft.rfftfreq(nfft, 1.0 / SR)
    spec *= band(tf[:, None], ff[None, :])
    frames = np.fft.irfft(spec, n=nfft, axis=1) * w
    out = np.zeros(len(x))
    for k in range(nfr):
        out[k * hop: k * hop + nfft] += frames[k]
    return out[nfft: nfft + n] / 1.5


def logband(f, fc, width_oct):
    """Gaussian band on a log-frequency axis (constant-Q), centre fc, sigma in octaves."""
    return np.exp(-0.5 * (np.log2(np.maximum(f, 15.0) / fc) / width_oct) ** 2)


def modal(n: int, freqs, amps, taus, rng: Optional[np.random.Generator] = None, attack: float = 0.0004,
          warp: Optional[np.ndarray] = None, twin: float = 0.0, twin_amp: float = 0.6) -> np.ndarray:
    """Bank of exponentially decaying sine partials (struck metal, bells, clicks).

    warp: optional "warped time" (integral of a pitch factor) to glide all partials;
    twin: relative detune of a second copy of every partial (beating / shimmer).
    """
    t = tgrid(n)
    base = t if warp is None else warp
    top = 0.47 * SR * (1.0 if warp is None else 1.0 / max(1e-9, float(np.max(np.diff(warp)) * SR)))
    y = np.zeros(n)
    for f, a, tau in zip(freqs, amps, taus):
        if f >= top:
            continue
        e = a * np.exp(-t / tau)
        p0 = rng.uniform(0.0, 2.0 * np.pi) if rng is not None else 0.0
        y += e * np.sin(2.0 * np.pi * f * base + p0)
        if twin and f * (1.0 + twin) < top:
            p1 = rng.uniform(0.0, 2.0 * np.pi) if rng is not None else 0.0
            y += twin_amp * e * np.sin(2.0 * np.pi * f * (1.0 + twin) * base + p1)
    a = min(n, max(2, n_(attack)))
    y[:a] *= 0.5 - 0.5 * np.cos(np.pi * np.arange(a) / a)
    return end_fade(y, 0.008)


def thump(dur: float, f0: float, f1: float, tau_pitch: float, tau_amp: float, attack: float = 0.0012) -> np.ndarray:
    """Sine whose pitch drops exponentially from f0 to f1: the body of every impact."""
    n = n_(dur)
    t = tgrid(n)
    f = f1 + (f0 - f1) * np.exp(-t / tau_pitch)
    return np.sin(phase_of(f)) * env_exp(n, tau_amp, attack)


def noise_burst(rng: np.random.Generator, dur: float, f1: float, f2: float, tau: float, attack: float = 0.0003,
                order: int = 2) -> np.ndarray:
    """Band-limited noise with a percussive envelope (cracks, plosive bursts)."""
    n = n_(dur)
    pad = 256
    x = bp(rng.standard_normal(n + pad), f1, f2, order)[pad:]
    return x * env_exp(n, tau, attack)


def clock_tick(rng: np.random.Generator, rate: float = 1.0, bright: float = 1.0, drop: float = 0.28) -> np.ndarray:
    """One tick of a clock escapement.

    A faint "drop" click, then 5.5 ms later the "lock" click: a sub-millisecond noise
    transient plus a few very short metal resonances. rate < 1 plays the tick as if
    time ran slower (lower and longer), which the time-stop sounds use.
    """
    freqs = np.array([1320.0, 2140.0, 3470.0, 4930.0, 6850.0]) * rate
    taus = np.array([0.0062, 0.0050, 0.0036, 0.0026, 0.0018]) / rate
    amps = np.array([0.55, 1.0, 0.80, 0.50 * bright, 0.30 * bright])
    n = n_(0.060 / rate)
    lock = modal(n, freqs, amps, taus, rng, attack=0.00015 / rate)
    nb = noise_burst(rng, 0.004 / rate, min(2500.0 * rate, 9000.0), min(11000.0 * rate, 16000.0), 0.0006 / rate, 0.0001)
    lock[: len(nb)] += 0.9 * bright * pk(nb)
    out = np.zeros(n + n_(0.0055 / rate))
    if drop > 0.0:
        d = modal(n_(0.012 / rate), freqs[1:4] * 1.31, amps[1:4], taus[1:4] * 0.6, rng, attack=0.00015 / rate)
        put(out, pk(d), 0.0, drop)
    put(out, pk(lock), 0.0055 / rate)
    return out


def ratchet_click(rng: np.random.Generator, rate: float = 1.0) -> np.ndarray:
    """Pawl of a winding ratchet dropping onto a tooth: duller and woodier than a tick."""
    freqs = np.array([760.0, 1480.0, 2650.0, 4100.0, 5600.0]) * rate * rng.uniform(0.97, 1.03, 5)
    taus = np.array([0.0080, 0.0058, 0.0038, 0.0026, 0.0018]) / rate
    amps = np.array([0.6, 1.0, 0.8, 0.45, 0.25])
    n = n_(0.045)
    y = modal(n, freqs, amps, taus, rng, attack=0.00015)
    nb = noise_burst(rng, 0.004, 1800.0, 9000.0, 0.0007, 0.0001)
    y[: len(nb)] += 0.7 * pk(nb)
    return pk(y)


def chime(dur: float, f0: float, rng: np.random.Generator, tau: float = 0.20, nharm: int = 7, rolloff: float = 1.25,
          stretch: float = 0.0009, strike: float = 0.12, warp: Optional[np.ndarray] = None, attack: float = 0.0008) -> np.ndarray:
    """One note of a small brass bell / chime.

    Slightly stretched harmonic partials (so chords stay clean), every partial doubled
    with a 0.2 % detuned twin for shimmer, plus a fast-decaying inharmonic strike tone.
    """
    k = np.arange(1, nharm + 1)
    freqs = f0 * k * np.sqrt(1.0 + stretch * k * k)
    amps = k ** (-rolloff)
    taus = tau / k ** 0.65
    n = n_(dur)
    y = modal(n, freqs, amps, taus, rng, attack=attack, warp=warp, twin=0.002, twin_amp=0.55)
    if strike > 0.0:
        y += modal(n, [f0 * 2.76, f0 * 5.40], [strike, 0.6 * strike], [tau * 0.22, tau * 0.12], rng, attack=attack, warp=warp)
    return y


# ----------------------------------------------------------------------------- reverb

@lru_cache(maxsize=None)
def room_ir(tag: str, rt60: float, pre: float = 0.010, lo_cut: float = 160.0, hi_cut: float = 7500.0,
            hf_ratio: float = 0.5, early: int = 6) -> np.ndarray:
    """Synthetic room impulse response: a few early reflections and a dense noise tail
    whose high band decays faster (hf_ratio) than the rest. Unit energy."""
    rng = _rng("ir:" + tag)
    n = n_(rt60 * 1.15)
    t = tgrid(n)
    w = rng.standard_normal(n)
    hi = hp(w, 2500.0, 2)
    tail = (w - hi) * np.exp(-6.908 * t / rt60) + hi * np.exp(-6.908 * t / (rt60 * hf_ratio))
    tail *= np.minimum(1.0, t / 0.004)
    tail = hp(lp(tail, hi_cut, 2), lo_cut, 2)
    ir = np.zeros(n_(pre) + n)
    ir[n_(pre):] = tail / np.sqrt(np.sum(tail ** 2))
    for k in range(early):
        tk = pre * 0.4 + rng.uniform(0.002, 0.028)
        ir[n_(tk)] += rng.choice([-1.0, 1.0]) * 0.33 * 0.78 ** k
    ir = ir / np.sqrt(np.sum(ir ** 2))
    ir.setflags(write=False)
    return ir


def reverb(x: np.ndarray, ir: np.ndarray, wet_db: float, dry: float = 1.0) -> np.ndarray:
    """dry + wet; the result is len(ir) - 1 samples longer than x (the tail)."""
    y = signal.fftconvolve(x, ir) * db(wet_db)
    y[: len(x)] += dry * x
    return y


# ----------------------------------------------------------------------------- loudness

def active_rms_db(x: np.ndarray, win: float = 0.020, hop: float = 0.005, gate_db: float = 20.0) -> float:
    """RMS (dBFS) over the active part of a sound.

    The signal is cut into 20 ms frames (5 ms hop); frames within gate_db of the
    loudest frame count as active. Leading/trailing silence and the quiet end of a
    decay therefore do not dilute the figure.
    """
    x = np.asarray(x, dtype=np.float64)
    w, h = n_(win), n_(hop)
    if len(x) <= w:
        ms = np.array([np.mean(x ** 2)])
    else:
        c = np.concatenate([[0.0], np.cumsum(x ** 2)])
        starts = np.arange(0, len(x) - w + 1, h)
        ms = (c[starts + w] - c[starts]) / w
    top = float(np.max(ms))
    if top <= 0.0:
        return -200.0
    act = ms[ms >= top * 10.0 ** (-gate_db / 10.0)]
    return 10.0 * math.log10(float(np.mean(act)))


def _soft_limit(x: np.ndarray, ceiling: float, knee: float = 0.6) -> np.ndarray:
    """Transparent below knee*ceiling, then a tanh shoulder that never exceeds ceiling."""
    th = knee * ceiling
    a = np.abs(x)
    over = a > th
    if not np.any(over):
        return x
    y = x.copy()
    y[over] = np.sign(x[over]) * (th + (ceiling - th) * np.tanh((a[over] - th) / (ceiling - th)))
    return y


def finalize(x: np.ndarray, dur: float, level_db: float, fin: float = 0.003, fout: float = 0.012) -> np.ndarray:
    """Exact length, DC removal, edge fades, loudness (active RMS) and peak ceiling."""
    n = n_(dur)
    y = np.zeros(n)
    m = min(n, len(x))
    y[:m] = x[:m]
    y = hp(y, 22.0, 2)
    y = fade(y, fin, fout)
    y -= np.mean(y)
    y = fade(y, fin, fout)
    ceiling = db(PEAK_CEILING_DB)
    for _ in range(8):
        g = db(level_db - active_rms_db(y))
        y = _soft_limit(y * g, ceiling)
        if abs(level_db - active_rms_db(y)) < 0.05:
            break
    return y


# ----------------------------------------------------------------------------- the voice

# Formants of the guardian's vocal tract (a large one: ordinary male values scaled by ~0.92).
# (frequency Hz, bandwidth Hz) for F1..F4; F5.. are fixed "higher pole" resonances.
VOWELS = {
    "i": [(375.0, 70.0), (1800.0, 100.0), (2400.0, 140.0), (3250.0, 200.0)],     # /I/ as in "tick"
    "o": [(630.0, 85.0), (940.0, 95.0), (2350.0, 150.0), (3150.0, 220.0)],       # /O/ as in "tock"
    "a": [(730.0, 90.0), (1170.0, 100.0), (2330.0, 150.0), (3150.0, 220.0)],     # /a/ as in "hah"
    "j": [(270.0, 60.0), (2000.0, 110.0), (2700.0, 160.0), (3300.0, 220.0)],     # /j/ glide ("hyah")
}
HIGH_POLES = [(4150.0, 330.0), (5050.0, 430.0), (5950.0, 530.0), (6900.0, 650.0)]


def glottal(f0: np.ndarray, rng: np.random.Generator, oq: float = 0.60, skew: float = 0.70, jitter: float = 0.012,
            shimmer: float = 0.05, rough: float = 0.0, tilt: float = 3000.0, phase0: float = 0.0) -> np.ndarray:
    """Glottal flow-derivative pulse train (Rosenberg pulse) following the f0 curve.

    jitter: slow random pitch wobble; shimmer: random per-pulse amplitude;
    rough: every second pulse is weakened (a sub-octave growl = "grit");
    tilt: corner of a one-pole low-pass (lower = softer, higher = shouted).
    """
    n = len(f0)
    wob = lp(rng.standard_normal(n + 512), 40.0, 1)[512:]
    wob /= np.std(wob) + 1e-12
    f = f0 * (1.0 + jitter * wob)
    cyc = phase_of(f) / (2.0 * np.pi) + phase0          # phase0: where in the glottal cycle the train starts
    k = np.floor(cyc).astype(np.int64)
    fr = cyc - k
    amp = 1.0 + shimmer * rng.standard_normal(int(k[-1]) + 2)
    amp[1::2] *= 1.0 - rough
    tp = oq * skew
    tn = oq - tp
    g = np.where(fr < tp, 0.5 * (1.0 - np.cos(np.pi * fr / tp)),
                 np.where(fr < oq, np.cos(0.5 * np.pi * (fr - tp) / tn), 0.0))
    d = np.diff(g, prepend=0.0) * (SR / f) * amp[k]
    return lp(d, tilt, 1)


def vtract(src: np.ndarray, formants, scale=1.0) -> np.ndarray:
    """Cascade formant filter: F1..F4 (possibly time-varying) + fixed higher poles."""
    y = src
    for f, bw in formants:
        y = resonator(y, np.asarray(f) * scale if np.ndim(f) else f * scale, bw)
    for f, bw in HIGH_POLES:
        y = resonator(y, f * scale, bw)
    return y


def _glide(n: int, a, b, t0: float, t1: float) -> np.ndarray:
    """Per-sample curve going smoothly from a to b between times t0 and t1 (s)."""
    t = tgrid(n)
    return a + (b - a) * smoothstep((t - t0) / max(1e-9, t1 - t0))


def _formant_track(n: int, start, mid, end, t_in: float, t_out: float, dur: float):
    """F1..F4 curves: start -> mid over the first t_in s, mid -> end over the last t_out s."""
    out = []
    for (fs, _), (fm, bw), (fe, _) in zip(start, mid, end):
        c = _glide(n, fs, fm, 0.0, t_in)
        c = c + (fe - fm) * smoothstep((tgrid(n) - (dur - t_out)) / max(1e-9, t_out))
        out.append((c, bw))
    return out


def _voiced(rng, dur, f0a, f0b, formants, scale=1.0, att=0.004, rel=0.008, breath=0.04, **src) -> np.ndarray:
    """A voiced stretch: glottal source (+ a little aspiration) through the vocal tract."""
    n = n_(dur)
    t = tgrid(n)
    f0 = f0a + (f0b - f0a) * (t / max(dur, 1e-9)) if np.ndim(f0a) == 0 else f0a
    s = glottal(f0, rng, **src)
    s += breath * np.std(s) * hp(rng.standard_normal(n + 256), 900.0, 1)[256:]
    y = vtract(s, formants, scale)
    a, r = max(2, n_(att)), max(2, n_(rel))
    y[:a] *= 0.5 - 0.5 * np.cos(np.pi * np.arange(a) / a)
    y[-r:] *= 0.5 + 0.5 * np.cos(np.pi * (np.arange(r) + 1) / r)
    return y


def _aspiration(rng, dur, formants, scale=1.0, att=0.3, hp_cut=500.0) -> np.ndarray:
    """Breath noise through the vocal tract (the "h" of a shout, the puff after a plosive)."""
    n = n_(dur)
    s = hp(rng.standard_normal(n + 256), hp_cut, 1)[256:]
    wide = [(f, bw * (3.0 if i == 0 else 1.5)) for i, (f, bw) in enumerate(formants)]
    y = vtract(s, wide, scale)
    t = tgrid(n) / dur
    return y * smoothstep(t / att) * (1.0 - smoothstep((t - 0.75) / 0.25))


def syl_tik(rng: np.random.Generator, f0: float, dur_v: float = 0.045, scale: float = 1.0, tilt: float = 3000.0,
            rough: float = 0.1, t_gain: float = 1.0, k_gain: float = 1.0) -> np.ndarray:
    """"TIK": T burst at sample 0, ~45 ms /I/ starting 10 ms later, clipped K. ~90 ms."""
    vot = 0.010
    out = np.zeros(n_(vot + dur_v + 0.034))
    V = VOWELS["i"]
    n = n_(dur_v)
    start = [(300.0, 0), (1760.0, 0), (2500.0, 0), (3250.0, 0)]          # alveolar release
    end = [(300.0, 0), (2020.0, 0), (2230.0, 0), (3200.0, 0)]            # velar closure ("pinch")
    track = _formant_track(n, start, V, end, 0.012, 0.014, dur_v)
    v = pk(_voiced(rng, dur_v, f0 * 1.03, f0 * 0.96, track, scale, att=0.003, rel=0.007, tilt=tilt, rough=rough))
    put(out, v, vot)
    tb = noise_burst(rng, 0.011, 3300.0 * scale, 9500.0 * scale, 0.0026, 0.0003)
    put(out, pk(tb), 0.0, 0.95 * t_gain)
    put(out, pk(_aspiration(rng, 0.013, V, scale, att=0.15)), 0.002, 0.20 * t_gain)
    kb = noise_burst(rng, 0.010, 1900.0 * scale, 3400.0 * scale, 0.0026, 0.0003)
    put(out, pk(kb), vot + dur_v + 0.011, 0.42 * k_gain)
    return out


def syl_tock(rng: np.random.Generator, f0a: float = 108.0, f0b: float = 84.0, dur_v: float = 0.180) -> np.ndarray:
    """"TOCK": strong T burst at sample 0, open /O/ (~180 ms, falling pitch, gritty), hard K."""
    vot = 0.026
    clos = 0.048
    out = np.zeros(n_(vot + dur_v + clos + 0.090))
    V = VOWELS["o"]
    n = n_(dur_v)
    start = [(430.0, 0), (1500.0, 0), (2500.0, 0), (3200.0, 0)]
    end = [(480.0, 0), (1120.0, 0), (1950.0, 0), (3100.0, 0)]
    track = _formant_track(n, start, V, end, 0.035, 0.032, dur_v)
    t = tgrid(n) / dur_v
    f0 = f0b + (f0a - f0b) * (1.0 - t) ** 1.3 + 7.0 * np.exp(-((t - 0.10) / 0.10) ** 2)
    v = pk(_voiced(rng, dur_v, f0, None, track, 1.0, att=0.004, rel=0.012, tilt=3600.0, rough=0.34, jitter=0.02,
                   shimmer=0.08, breath=0.06))
    put(out, v, vot)
    tb = noise_burst(rng, 0.016, 3000.0, 9000.0, 0.0038, 0.0003)
    put(out, pk(tb), 0.0, 0.72)
    put(out, pk(_aspiration(rng, 0.030, V, 1.0, att=0.12)), 0.003, 0.26)
    tk = vot + dur_v + clos
    kb = noise_burst(rng, 0.030, 950.0, 2300.0, 0.0065, 0.0003) + 0.45 * noise_burst(rng, 0.030, 2800.0, 4600.0, 0.0045, 0.0003)
    put(out, pk(kb), tk, 0.60)
    neutral = [(520.0, 90.0), (1350.0, 110.0), (2300.0, 160.0), (3200.0, 220.0)]
    put(out, pk(_aspiration(rng, 0.060, neutral, 1.0, att=0.08)), tk + 0.004, 0.16)
    return out


def syl_hah(rng: np.random.Generator, f0a: float = 134.0, f0b: float = 104.0, dur_v: float = 0.185) -> np.ndarray:
    """"HAH!": breath onset, open /a/ with slightly falling pitch, abrupt glottal cut-off."""
    h = 0.042
    out = np.zeros(n_(h + dur_v + 0.040))
    V = VOWELS["a"]
    n = n_(dur_v)
    track = _formant_track(n, [(620.0, 0), (1170.0, 0), (2330.0, 0), (3150.0, 0)], V,
                           [(640.0, 0), (1150.0, 0), (2330.0, 0), (3150.0, 0)], 0.025, 0.030, dur_v)
    t = tgrid(n) / dur_v
    f0 = f0b + (f0a - f0b) * (1.0 - t) ** 0.9 + 6.0 * np.exp(-((t - 0.12) / 0.10) ** 2)
    v = pk(_voiced(rng, dur_v, f0, None, track, 1.0, att=0.010, rel=0.014, tilt=3800.0, rough=0.22, jitter=0.018,
                   shimmer=0.07, breath=0.08))
    put(out, v * (1.0 - 0.25 * t), h - 0.006)
    put(out, pk(_aspiration(rng, h + 0.020, V, 1.0, att=0.55)), 0.0, 0.30)
    put(out, pk(_aspiration(rng, 0.035, V, 1.0, att=0.10)), h + dur_v - 0.010, 0.07)
    return out


def syl_hyah(rng: np.random.Generator, dur_v: float = 0.205) -> np.ndarray:
    """"HYAH!": breath onset, /j/ -> /a/ glide with a rise-fall pitch, abrupt cut-off."""
    h = 0.030
    out = np.zeros(n_(h + dur_v + 0.040))
    J, A = VOWELS["j"], VOWELS["a"]
    n = n_(dur_v)
    track = []
    for (fj, _), (fa, bw) in zip(J, A):
        track.append((_glide(n, fj, fa, 0.020, 0.095), bw))
    t = tgrid(n) / dur_v
    f0 = 116.0 + 36.0 * np.exp(-((t - 0.42) / 0.26) ** 2) - 10.0 * t
    v = pk(_voiced(rng, dur_v, f0, None, track, 1.0, att=0.012, rel=0.014, tilt=3800.0, rough=0.18, jitter=0.018,
                   shimmer=0.07, breath=0.08))
    put(out, v * (0.75 + 0.25 * smoothstep(t / 0.4)), h - 0.006)
    put(out, pk(_aspiration(rng, h + 0.020, J, 1.0, att=0.5, hp_cut=900.0)), 0.0, 0.26)
    put(out, pk(_aspiration(rng, 0.035, A, 1.0, att=0.10)), h + dur_v - 0.010, 0.07)
    return out


def _vdelay(x: np.ndarray, delay: np.ndarray) -> np.ndarray:
    """Time-varying delay line (linear interpolation); delay in seconds per sample."""
    pos = np.arange(len(x)) - delay * SR
    return np.interp(pos, np.arange(len(x)), x, left=0.0, right=0.0)


def _comb_wet(x: np.ndarray, freq: float, fb: float) -> np.ndarray:
    """Wet part of a damped feedback comb tuned to freq (a short metallic resonance)."""
    d = max(2, int(round(SR / freq)))
    a = np.zeros(d + 2)
    a[0] = 1.0
    a[d] = -fb * 0.7                    # two adjacent taps = a gentle low-pass in the loop
    a[d + 1] = -fb * 0.3
    b = np.zeros(d + 1)
    b[d] = 1.0
    return signal.lfilter(b, a, x)


def spirit_fx(x: np.ndarray, tag: str, *, double: float = 0.40, growl: float = 0.18, metal: float = 0.22,
              drive: float = 2.0, low_db: float = 3.0, pres_db: float = 3.0, room_db: float = -16.0,
              rt60: float = 0.42, tail: float = 0.30) -> np.ndarray:
    """The guardian's voice treatment, shared by the spoken line and all battle cries.

    growl : amplitude flutter at 55 Hz (A1), a gear-like roughness under the voice
    double: two slowly modulated, slightly detuned copies 12 / 17 ms behind the voice
    metal : feedback combs tuned to A2 / E3 / A3, i.e. the voice rings inside armour
    drive : tanh saturation
    then a low shelf, a presence peak and a short room.
    Returns the processed signal plus `tail` seconds of reverb tail.
    """
    rng = _rng("fx:" + tag)
    x = pk(hp(x, 60.0, 2))
    n = len(x)
    t = tgrid(n)
    if growl:
        x = x * (1.0 - growl * (0.5 - 0.5 * np.sin(2.0 * np.pi * 55.0 * t)))
    y = x.copy()
    if double:
        p1, p2 = rng.uniform(0.0, 2.0 * np.pi, 2)
        y += double * 0.75 * _vdelay(x, 0.0120 + 0.0022 * np.sin(2.0 * np.pi * 0.83 * t + p1))
        y += double * 0.60 * _vdelay(x, 0.0170 + 0.0026 * np.sin(2.0 * np.pi * 0.61 * t + p2))
    if metal:
        c = _comb_wet(y, 110.0, 0.55) + 0.8 * _comb_wet(y, 164.81, 0.50) + 0.6 * _comb_wet(y, 220.0, 0.45)
        y = y + metal * hp(c, 180.0, 1)
    y = sat(pk(y), drive)
    y = shelf(y, 170.0, low_db)
    y = peq(y, 2900.0, pres_db, 0.9)
    y = lp(y, 10500.0, 2)
    out = reverb(y, room_ir("voice", rt60, 0.012, 200.0, 6500.0, 0.55), room_db)
    return out[: n + n_(tail)]


def _load_stem() -> Tuple[np.ndarray, int]:
    """The raw espeak-ng rendering of the spoken line (stem file, else espeak-ng itself)."""
    if os.path.isfile(VOICE_STEM):
        x, sr = sf.read(VOICE_STEM, dtype="float64", always_2d=False)
    else:
        exe = shutil.which("espeak-ng") or "/usr/bin/espeak-ng"
        if not os.path.isfile(exe):
            raise RuntimeError("voice stem %s is missing and espeak-ng is not installed" % VOICE_STEM)
        with tempfile.TemporaryDirectory() as tmp:
            wav = os.path.join(tmp, "zero_hour.wav")
            subprocess.run([exe, *ESPEAK_ARGS, "-w", wav, ESPEAK_TEXT], check=True, capture_output=True)
            x, sr = sf.read(wav, dtype="float64", always_2d=False)
    if x.ndim > 1:
        x = x.mean(axis=1)
    return x, int(sr)


# ----------------------------------------------------------------------------- the sounds

A_MAJOR_CHIME = (880.00, 1108.73, 1318.51, 1760.00)       # A5 C#6 E6 A6


def _chime_chord(rng, dur, notes=A_MAJOR_CHIME, tau=0.20, strum=0.013, warp=None, attack=0.0008) -> np.ndarray:
    """An upward-strummed chord of chime notes."""
    out = np.zeros(n_(dur + strum * len(notes)))
    for i, f in enumerate(notes):
        w = None if warp is None else warp[: n_(dur)]
        put(out, chime(dur, f, rng, tau=tau * (880.0 / f) ** 0.25, warp=w, attack=attack), i * strum, 0.9 ** i)
    return out


def snd_summon() -> np.ndarray:
    """Rising noise whoosh -> body thump at 0.26 s -> A-major chime chord that rings out."""
    rng = _rng("summon")
    out = np.zeros(n_(0.90))
    T = 0.258
    m = n_(0.34)
    tt = tgrid(m)
    fc = lambda t: 260.0 * (7000.0 / 260.0) ** (np.clip(t / T, 0.0, 1.0) ** 1.15)
    w = shaped_noise(rng, m, lambda t, f: logband(f, fc(t), 0.50))
    env = (0.07 + 0.93 * np.clip(tt / T, 0.0, 1.0) ** 1.7) * smoothstep(tt / 0.012) * (1.0 - smoothstep((tt - T) / 0.060))
    put(out, pk(w * env), 0.0, 0.52)
    f = 190.0 * (1500.0 / 190.0) ** np.clip(tt / T, 0.0, 1.0)
    ph = phase_of(f)
    put(out, pk((np.sin(ph) + 0.35 * np.sin(2.0 * ph)) * env), 0.0, 0.10)
    put(out, thump(0.22, 108.0, 46.0, 0.028, 0.062), T, 0.55)
    put(out, pk(noise_burst(rng, 0.060, 150.0, 520.0, 0.016, 0.001)), T, 0.30)
    chord = _chime_chord(rng, 0.62, tau=0.20)
    spark = modal(n_(0.25), rng.uniform(5200.0, 9800.0, 9), rng.uniform(0.3, 1.0, 9), rng.uniform(0.03, 0.08, 9), rng, 0.001)
    wet = np.zeros(len(chord))
    put(wet, pk(chord), 0.0, 0.78)
    put(wet, pk(spark), 0.0, 0.08)
    wet = reverb(wet, room_ir("hall", 0.55, 0.012, 300.0, 9000.0, 0.6), -15.0)
    put(out, wet, T + 0.004)
    return finalize(out, 0.90, -17.0, 0.003, 0.060)


def snd_desummon() -> np.ndarray:
    """Chime chord sliding down 1.3 octaves, falling whoosh, soft implosion at 0.38 s."""
    rng = _rng("desummon")
    out = np.zeros(n_(0.60))
    T = 0.375
    m = n_(0.56)
    tt = tgrid(m)
    fall = 2.0 ** (-1.3 * np.clip(tt / 0.42, 0.0, 1.0) ** 1.25)
    warp = phase_of(fall) / (2.0 * np.pi)
    chord = _chime_chord(rng, 0.52, notes=(880.00, 1108.73, 1318.51), tau=0.15, strum=0.010, warp=warp, attack=0.008)
    put(out, pk(chord), PRE, 0.50)
    fc = lambda t: 5200.0 * (230.0 / 5200.0) ** (np.clip(t / T, 0.0, 1.0) ** 0.9)
    w = shaped_noise(rng, m, lambda t, f: logband(f, fc(t), 0.55))
    env = (0.25 + 0.75 * np.clip(tt / T, 0.0, 1.0) ** 2.0) * smoothstep(tt / 0.03) * (1.0 - smoothstep((tt - T) / 0.045))
    put(out, pk(w * env), 0.0, 0.42)
    fw = lp(rng.standard_normal(n_(0.20) + 512), 330.0, 4)[512:]
    tf = tgrid(len(fw))
    put(out, pk(end_fade(fw * smoothstep(tf / 0.035) * np.exp(-tf / 0.035), 0.02)), T - 0.030, 0.70)
    put(out, thump(0.20, 92.0, 44.0, 0.030, 0.050, 0.006), T, 0.75)
    return finalize(out, 0.60, -19.5, 0.004, 0.090)


def snd_switch() -> np.ndarray:
    """One crisp escapement tick plus a tiny, soft E7 ping."""
    rng = _rng("switch")
    out = np.zeros(n_(0.12))
    tick = clock_tick(rng, rate=1.0, bright=1.1, drop=0.25)
    put(out, pk(tick), PRE)
    t0 = PRE + 0.0055
    ping = modal(n_(0.105), [2637.02, 5274.04], [1.0, 0.22], [0.022, 0.011], None, attack=0.0012)
    put(out, ping, t0, 0.21)
    return finalize(out, 0.12, -22.0, 0.003, 0.030)


def snd_deny() -> np.ndarray:
    """Dull low tock and a very short, low-passed buzz."""
    rng = _rng("deny")
    out = np.zeros(n_(0.18))
    tock = modal(n_(0.10), [236.0, 402.0, 655.0, 990.0], [1.0, 0.8, 0.45, 0.2], [0.020, 0.015, 0.009, 0.006], rng, attack=0.0006)
    tock[: n_(0.004)] += 0.3 * pk(noise_burst(rng, 0.004, 500.0, 2500.0, 0.0008))
    put(out, lp(pk(tock), 1700.0, 2), PRE)
    n = n_(0.105)
    t = tgrid(n)
    buzz = np.zeros(n)
    for f in (87.31, 92.50):                                   # F2 + F#2: a sour, rough interval
        for h in range(1, 9):
            buzz += np.sin(2.0 * np.pi * f * h * t) / h
    buzz = lp(buzz, 430.0, 2) * smoothstep(t / 0.006) * (1.0 - smoothstep((t - 0.070) / 0.035))
    put(out, pk(buzz), PRE + 0.016, 0.42)
    return finalize(out, 0.18, -22.0, 0.003, 0.030)


def snd_tick() -> np.ndarray:
    """A single soft clock tick: the switch tick played darker, lower and without the ping."""
    rng = _rng("tick")
    out = np.zeros(n_(0.08))
    tick = lp(clock_tick(rng, rate=0.72, bright=0.5, drop=0.20), 4200.0, 2)
    put(out, pk(tick), PRE)
    return finalize(out, 0.08, -23.5, 0.003, 0.020)


def _swing(tag: str, dur: float, f_lo: float, f_hi: float, f_end: float, peak_at: float) -> np.ndarray:
    rng = _rng(tag)
    n = n_(dur)
    t = tgrid(n)

    def fc(tt):
        u = np.clip(tt / dur, 0.0, 1.0)
        up = f_lo * (f_hi / f_lo) ** smoothstep(u / peak_at)
        down = f_hi * (f_end / f_hi) ** smoothstep((u - peak_at) / (1.0 - peak_at))
        return np.where(u < peak_at, up, down)

    body = shaped_noise(rng, n, lambda tt, f: logband(f, fc(tt), 0.42), nfft=256)
    air = shaped_noise(rng, n, lambda tt, f: logband(f, 2.6 * fc(tt), 0.55), nfft=256)
    u = t / dur
    env = np.where(u < peak_at, smoothstep(u / peak_at) ** 1.4, (1.0 - smoothstep((u - peak_at) / (1.0 - peak_at))) ** 1.6)
    return finalize(pk(body * env) * 0.8 + pk(air * env ** 1.5) * 0.22, dur, -21.0, 0.004, 0.030)


def snd_swing1() -> np.ndarray:
    """Whoosh: noise band sweeping 600 -> 2600 -> 800 Hz with an airy upper layer."""
    return _swing("swing1", 0.20, 600.0, 2600.0, 800.0, 0.40)


def snd_swing2() -> np.ndarray:
    """Heavier whoosh: 430 -> 1900 -> 520 Hz, peaking a little later."""
    return _swing("swing2", 0.22, 430.0, 1900.0, 520.0, 0.46)


def _hit(tag: str, f0: float, f1: float, crack: Tuple[float, float], ring: Sequence[float]) -> np.ndarray:
    rng = _rng(tag)
    out = np.zeros(n_(0.25))
    put(out, sat(thump(0.20, f0, f1, 0.022, 0.044), 2.2), PRE, 0.62)           # sub thump (+ harmonics)
    put(out, thump(0.10, 2.3 * f0, 2.6 * f1, 0.012, 0.022, 0.0008), PRE, 0.50)     # mid body, ~300 -> 145 Hz
    put(out, pk(noise_burst(rng, 0.075, 170.0, 800.0, 0.017, 0.0006)), PRE, 1.00)  # knock
    put(out, pk(noise_burst(rng, 0.016, crack[0], crack[1], 0.0045, 0.0002, order=3)), PRE, 1.10)   # 15 ms crack
    r = modal(n_(0.22), ring, [1.0, 0.8, 0.5, 0.3], [0.050, 0.042, 0.030, 0.020], rng, attack=0.0004, twin=0.004)
    put(out, pk(r), PRE, 0.17)                                                    # gauntlet ring
    return finalize(sat(pk(out), 1.6), 0.25, -16.0, 0.003, 0.040)


def snd_hit1() -> np.ndarray:
    """Punch: 130 -> 55 Hz sub thump, 15 ms 1-3 kHz crack, low knock, faint gauntlet ring."""
    return _hit("hit1", 130.0, 55.0, (1000.0, 3000.0), (1740.0, 2890.0, 4320.0, 6100.0))


def snd_hit2() -> np.ndarray:
    """Variant: slightly higher thump and crack, different ring."""
    return _hit("hit2", 138.0, 58.0, (1200.0, 3300.0), (1930.0, 3120.0, 4650.0, 6480.0))


def snd_hit3() -> np.ndarray:
    """Variant: slightly lower thump and crack, different ring."""
    return _hit("hit3", 124.0, 52.0, (900.0, 2700.0), (1580.0, 2650.0, 4040.0, 5730.0))


def _cry(tag: str, syl: np.ndarray) -> np.ndarray:
    y = np.zeros(len(syl) + n_(PRE))
    put(y, syl, PRE)
    y = spirit_fx(y, tag, drive=2.4, room_db=-17.0, tail=0.12)
    return finalize(y, 0.30, -15.5, 0.003, 0.035)


def snd_cry1() -> np.ndarray:
    """Formant-synth shout "HAH!"."""
    return _cry("cry1", syl_hah(_rng("cry1")))


def snd_cry2() -> np.ndarray:
    """Formant-synth shout "HYAH!"."""
    return _cry("cry2", syl_hyah(_rng("cry2")))


def snd_heavy_charge() -> np.ndarray:
    """Mainspring being wound: accelerating ratchet clicks over a tone rising one octave;
    everything swells and is cut at exactly 0.50 s."""
    rng = _rng("heavy_charge")
    n = n_(0.50)
    t = tgrid(n)
    u = np.clip(t / 0.488, 0.0, 1.0)
    out = np.zeros(n)
    times = heavy_charge_clicks()
    for i, tk in enumerate(times):
        v = i / (len(times) - 1)
        put(out, ratchet_click(rng, rate=0.85 + 0.55 * v), tk, db(-9.0 + 9.0 * v) * 0.80)
    # spring tension tone: A2 -> A3
    f = 110.0 * 2.0 ** (u ** 1.3)
    ph = phase_of(f)
    tone = np.zeros(n)
    for h in range(1, 13):
        res = np.exp(-0.5 * (np.log2(h * f / (700.0 + 2300.0 * u)) / 0.9) ** 2)      # rising resonance
        tone += (h ** -0.9) * (0.25 + res) * np.sin(h * ph + 0.7 * h)
    out += pk(tone * (0.06 + 0.94 * u ** 1.7)) * 0.62
    # metallic strain of the spring: inharmonic partials tracking the tone
    strain = sum(a * np.sin(r * ph + p) for r, a, p in ((5.43, 1.0, 0.3), (8.93, 0.7, 1.1), (13.34, 0.45, 2.0)))
    out += pk(strain * u ** 2.6) * 0.16
    riser = shaped_noise(rng, n, lambda tt, ff: logband(ff, 1400.0 * (5.0 ** np.clip(tt / 0.488, 0.0, 1.0)), 0.6))
    out += pk(riser * u ** 2.4) * 0.22
    return finalize(out, 0.50, -17.5, 0.004, 0.012)


def snd_heavy_hit() -> np.ndarray:
    """The big one: 70 -> 32 Hz sub drop, crack, tower-bell partials on A2, dense short room."""
    rng = _rng("heavy_hit")
    out = np.zeros(n_(0.90))
    T = 0.005
    put(out, sat(thump(0.85, 70.0, 32.0, 0.085, 0.230, 0.002), 3.0), T, 0.40)      # sub drop (+ harmonics)
    put(out, thump(0.35, 200.0, 78.0, 0.030, 0.075, 0.001), T, 0.42)               # chest-level body
    wet = np.zeros(n_(0.89))
    put(wet, pk(noise_burst(rng, 0.25, 90.0, 620.0, 0.055, 0.001)), 0.0, 0.95)
    put(wet, pk(noise_burst(rng, 0.030, 1200.0, 7000.0, 0.0055, 0.0002, order=3)), 0.0, 1.15)
    put(wet, pk(noise_burst(rng, 0.110, 350.0, 1700.0, 0.024, 0.0004)), 0.0, 0.90)
    # clock-tower bell: hum A2, prime A3, minor-third tierce, quint, nominal ... then gong-like upper partials
    bf = [110.0, 220.0, 262.4, 331.0, 441.5, 556.0, 663.0, 884.0, 1106.0, 1342.0, 1621.0, 2212.0, 2904.0, 3752.0]
    ba = [0.90, 0.80, 0.62, 0.45, 0.72, 0.34, 0.46, 0.42, 0.34, 0.30, 0.24, 0.20, 0.14, 0.10]
    bt = [0.30, 0.28, 0.26, 0.24, 0.22, 0.19, 0.17, 0.15, 0.13, 0.11, 0.095, 0.08, 0.065, 0.05]
    bell = modal(n_(0.89), bf, ba, bt, rng, attack=0.0006, twin=0.0045, twin_amp=0.6)
    put(wet, pk(bell), 0.0, 1.00)
    wet = reverb(wet, room_ir("vault", 0.65, 0.008, 140.0, 6500.0, 0.5, 8), -8.0)
    put(out, wet, T)
    return finalize(sat(pk(out), 1.9), 0.90, -13.3, 0.003, 0.120)


def snd_barrage_voice() -> np.ndarray:
    """30 shouted "TIK" syllables on an exact 100 ms grid, rising 4 semitones and growing
    louder and brighter, each with slightly different pitch / length / colour, with a faint
    ratchet click on every beat."""
    rng = _rng("barrage_voice")
    n = n_(3.05)
    dry = np.zeros(n)
    clicks = np.zeros(n)
    for k in range(BARRAGE_COUNT):
        v = k / (BARRAGE_COUNT - 1)
        t0 = BARRAGE_T0 + k * BARRAGE_STEP                     # exact: no timing jitter
        semis = 4.0 * v + rng.normal(0.0, 0.35)
        gain = db(-7.0 + 7.0 * v ** 0.8 + rng.normal(0.0, 0.7))
        syl = syl_tik(rng, 118.0 * 2.0 ** (semis / 12.0), dur_v=0.045 + rng.uniform(-0.004, 0.004),
                      scale=1.0 + rng.normal(0.0, 0.02) + 0.03 * v, tilt=2300.0 + 2000.0 * v,
                      rough=float(np.clip(0.10 + rng.normal(0.0, 0.05), 0.0, 0.3)),
                      t_gain=db(rng.normal(0.0, 0.7)), k_gain=db(rng.normal(0.0, 1.5)))
        put(dry, syl, t0, gain)
        put(clicks, ratchet_click(rng, rate=0.95 + 0.25 * v), t0, 0.11 * db(-3.0 + 3.0 * v))
    y = spirit_fx(dry, "barrage_voice", double=0.30, metal=0.16, drive=2.2, room_db=-19.0, rt60=0.30, tail=0.0)
    y = pk(y[:n]) + clicks
    return finalize(y, 3.05, -16.0, 0.003, 0.040)


def snd_barrage_end_voice() -> np.ndarray:
    """The finisher: one low, gritty "TOCK!" with a short room tail."""
    rng = _rng("barrage_end_voice")
    syl = syl_tock(rng)
    y = np.zeros(len(syl) + n_(0.010))
    put(y, syl, 0.010)
    y = spirit_fx(y, "barrage_end_voice", drive=2.8, room_db=-13.0, rt60=0.50, tail=0.30)
    return finalize(y, 0.60, -15.0, 0.003, 0.060)


def snd_lance_fire() -> np.ndarray:
    """Blade of light: metallic shing (inharmonic 2.6-9.5 kHz partials + upward scrape),
    a fast downward chirp, and a falling whoosh tail."""
    rng = _rng("lance_fire")
    out = np.zeros(n_(0.50))
    fr = np.sort(np.exp(rng.uniform(np.log(2600.0), np.log(9500.0), 15)))
    shing = modal(n_(0.42), fr, (fr / 2600.0) ** -0.6 * rng.uniform(0.6, 1.0, 15), 0.16 * (fr / 2600.0) ** -0.7, rng,
                  attack=0.003, twin=0.003)
    put(out, pk(shing), PRE, 0.34)
    m = n_(0.09)
    scrape = shaped_noise(rng, m, lambda t, f: logband(f, 2600.0 * (3.6 ** np.clip(t / 0.06, 0.0, 1.0)), 0.4), nfft=256)
    tt = tgrid(m)
    put(out, pk(end_fade(scrape * smoothstep(tt / 0.004) * np.exp(-tt / 0.022), 0.015)), PRE, 0.45)
    c = n_(0.22)
    tc = tgrid(c)
    ph = phase_of(330.0 + 3500.0 * np.exp(-tc / 0.042))
    chirp = (np.sin(ph) + 0.30 * np.sin(2.0 * ph) + 0.12 * np.sin(3.0 * ph)) * env_exp(c, 0.060, 0.002)
    put(out, pk(chirp), PRE + 0.004, 0.55)
    w = n_(0.45)
    tw = tgrid(w)
    fc = lambda t: 3600.0 * (480.0 / 3600.0) ** np.clip(t / 0.42, 0.0, 1.0)
    tail = shaped_noise(rng, w, lambda t, f: logband(f, fc(t), 0.5))
    put(out, pk(end_fade(tail * smoothstep(tw / 0.035) * np.exp(-tw / 0.13), 0.05)), PRE + 0.030, 0.42)
    return finalize(out, 0.50, -18.0, 0.003, 0.060)


def snd_lance_hit() -> np.ndarray:
    """Piercing zap: bright crack, a 6.5 -> 0.9 kHz buzzing chirp, short high ring, small thump."""
    rng = _rng("lance_hit")
    out = np.zeros(n_(0.30))
    put(out, pk(noise_burst(rng, 0.014, 2200.0, 12000.0, 0.0032, 0.0002, order=3)), PRE, 0.85)
    c = n_(0.10)
    tc = tgrid(c)
    ph = phase_of(900.0 + 5600.0 * np.exp(-tc / 0.012))
    zap = np.sin(ph) * (0.55 + 0.45 * np.sign(np.sin(2.0 * np.pi * 186.0 * tc))) * env_exp(c, 0.024, 0.0005)
    put(out, pk(lp(zap, 9000.0, 2)), PRE, 0.60)
    ring = modal(n_(0.27), [2960.0, 4470.0, 6310.0, 8150.0], [1.0, 0.8, 0.55, 0.35], [0.060, 0.046, 0.032, 0.022], rng,
                 attack=0.0004, twin=0.004)
    put(out, pk(ring), PRE, 0.26)
    put(out, thump(0.12, 175.0, 80.0, 0.020, 0.028), PRE, 0.60)
    put(out, pk(noise_burst(rng, 0.040, 300.0, 950.0, 0.010, 0.0005)), PRE, 0.35)
    return finalize(sat(pk(out), 1.2), 0.30, -16.5, 0.003, 0.040)


def snd_counter_ready() -> np.ndarray:
    """Guard stance: shimmering metal partials that rise 4 semitones over a soft A2/E3 hum."""
    rng = _rng("counter_ready")
    n = n_(0.40)
    t = tgrid(n)
    out = np.zeros(n)
    hum = sum(a * np.sin(2.0 * np.pi * f * t + p) for f, a, p in ((110.0, 1.0, 0.0), (164.81, 0.55, 1.0), (220.0, 0.35, 2.0), (330.0, 0.15, 0.5)))
    out += pk(hum * smoothstep(t / 0.070) * (1.0 - smoothstep((t - 0.27) / 0.12))) * 0.20
    rise = 2.0 ** ((4.0 / 12.0) * np.clip(t / 0.33, 0.0, 1.0) ** 0.8)
    warp = phase_of(rise) / (2.0 * np.pi)
    fr = np.sort(np.exp(rng.uniform(np.log(2100.0), np.log(7600.0), 12)))
    shim = np.zeros(n)
    for f in fr:
        am = 0.6 + 0.4 * np.sin(2.0 * np.pi * rng.uniform(11.0, 24.0) * t + rng.uniform(0.0, 6.28))
        shim += (f / 2100.0) ** -0.5 * am * np.sin(2.0 * np.pi * f * warp + rng.uniform(0.0, 6.28))
    env = smoothstep(t / 0.045) * np.exp(-np.maximum(t - 0.14, 0.0) / 0.10)
    out += pk(shim * env) * 0.55
    m = n_(0.11)
    tm = tgrid(m)
    scrape = shaped_noise(rng, m, lambda tt, f: logband(f, 2200.0 * (3.4 ** np.clip(tt / 0.08, 0.0, 1.0)), 0.4), nfft=256)
    put(out, pk(end_fade(scrape * smoothstep(tm / 0.006) * np.exp(-tm / 0.030), 0.02)), 0.002, 0.36)
    return finalize(out, 0.40, -20.0, 0.004, 0.050)


def snd_counter_trigger() -> np.ndarray:
    """Parry: hard, bright, inharmonic steel clang (fast attack, beating partials) and a
    fast whoosh right behind it."""
    rng = _rng("counter_trigger")
    out = np.zeros(n_(0.60))
    ratios = np.array([1.0, 1.47, 2.09, 2.56, 3.39, 4.08, 5.21, 6.33, 7.62, 9.10, 10.90, 12.70])
    fr = 622.0 * ratios
    clang = modal(n_(0.60), fr, ratios ** -0.55 * rng.uniform(0.7, 1.0, len(fr)), 0.21 * ratios ** -0.55, rng,
                  attack=0.0003, twin=0.006, twin_amp=0.7)
    wet = np.zeros(n_(0.60))
    put(wet, pk(clang), 0.0, 0.80)
    put(wet, pk(noise_burst(rng, 0.020, 1500.0, 12000.0, 0.0040, 0.0002, order=3)), 0.0, 0.70)
    wet = reverb(wet, room_ir("hall", 0.55, 0.012, 300.0, 9000.0, 0.6), -16.0)
    put(out, wet, PRE)
    put(out, thump(0.12, 230.0, 110.0, 0.020, 0.030), PRE, 0.45)
    m = n_(0.46)
    tm = tgrid(m)

    def fc(t):
        u = np.clip(t / 0.44, 0.0, 1.0)
        return np.where(u < 0.25, 900.0 * (5200.0 / 900.0) ** smoothstep(u / 0.25),
                        5200.0 * (1200.0 / 5200.0) ** smoothstep((u - 0.25) / 0.75))

    w = shaped_noise(rng, m, lambda t, f: logband(f, fc(t), 0.5), nfft=256)
    u = tm / 0.44
    env = np.where(u < 0.25, smoothstep(u / 0.25) ** 1.3, (1.0 - smoothstep((u - 0.25) / 0.75)) ** 1.8)
    put(out, pk(w * env), PRE + 0.060, 0.50)
    return finalize(sat(pk(out), 1.3), 0.60, -14.0, 0.003, 0.060)


def snd_timestop_voice() -> np.ndarray:
    """"ZERO HOUR": the espeak-ng stem (a deep voice already: f0 falls from ~105 to ~68 Hz,
    formants ~10 % below an average male) run through the guardian's voice treatment.

    The stem is deliberately NOT pitch-shifted any further: resampling it two semitones
    down also drags the formants down, and an offline recogniser then stopped hearing
    "zero hour" (0 of 8 decodes instead of 8 of 8). All effects below kept 8 of 8."""
    x, sr = _load_stem()
    x = x / np.max(np.abs(x))
    onset = int(np.flatnonzero(np.abs(x) > 0.02)[0])
    last = int(np.flatnonzero(np.abs(x) > 0.02)[-1])
    lead = int(0.006 * sr)
    x = x[max(0, onset - lead): min(len(x), last + int(0.03 * sr))]
    g = math.gcd(SR, sr)
    y = signal.resample_poly(x, SR // g, sr // g)               # 22.05 kHz -> 44.1 kHz, same pitch
    y = np.concatenate([np.zeros(n_(0.004)), y])
    y = spirit_fx(y, "timestop_voice", drive=2.0, room_db=-15.0, rt60=0.45, tail=0.30)
    return finalize(y, min(1.30, len(y) / SR), -15.0, 0.003, 0.080)


def _tape_chord(n: int, notes: Sequence[float], speed: np.ndarray, rng: np.random.Generator, harm: int = 10,
                rolloff: float = 1.1, detune: float = 0.004) -> np.ndarray:
    """A chord of two detuned saw-like voices per note whose pitch follows `speed`
    (1 = nominal pitch, 0 = tape standing still)."""
    warped = phase_of(speed) / (2.0 * np.pi)                    # integral of the speed curve (s)
    y = np.zeros(n)
    for f in notes:
        for dt in (-detune, detune):
            p0 = rng.uniform(0.0, 2.0 * np.pi)
            for h in range(1, harm + 1):
                y += h ** -rolloff * np.sin(2.0 * np.pi * f * (1.0 + dt) * h * warped + p0 * h)
    return y


TIMESTOP_TICK_GAPS = (0.10, 0.14, 0.20, 0.30, 0.45, 0.65)       # gaps between the slowing ticks (s)
TIMESTOP_END_GAPS = (0.280, 0.210, 0.160, 0.120, 0.090, 0.070, 0.055, 0.045, 0.040)   # ... and the quickening ones


def timestop_start_ticks() -> np.ndarray:
    """Times (s) of the main click of every tick in timestop_start."""
    return 0.060 + np.concatenate([[0.0], np.cumsum(TIMESTOP_TICK_GAPS)])


def timestop_end_ticks() -> np.ndarray:
    """Times (s) of the ticks in timestop_end; the last entry (1.10 s) is the release itself."""
    return 0.030 + np.concatenate([[0.0], np.cumsum(TIMESTOP_END_GAPS)])


def heavy_charge_clicks() -> List[float]:
    """Times (s) of the ratchet clicks in heavy_charge: gaps shrink geometrically, 74 -> 13 ms."""
    times, tk, gap = [], 0.012, 0.074
    while tk < 0.486:
        times.append(tk)
        tk += gap
        gap *= 0.868
    return times


def snd_timestop_start() -> np.ndarray:
    """Time stops: deep boom at t=0, an A-minor(add9) chord that tape-stops to 0 Hz over
    1.2 s, and clock ticks that fall further and further apart (and lower) until silence."""
    rng = _rng("timestop_start")
    n = n_(2.60)
    t = tgrid(n)
    T = 0.005
    out = np.zeros(n)
    put(out, sat(thump(1.00, 78.0, 30.0, 0.110, 0.150, 0.003), 2.8), T, 0.62)      # deep boom (+ harmonics)
    put(out, thump(0.35, 190.0, 70.0, 0.040, 0.070, 0.002), T, 0.50)               # body of the boom
    wet = np.zeros(n)
    put(wet, pk(noise_burst(rng, 0.30, 80.0, 560.0, 0.045, 0.002)), T, 0.90)
    put(wet, pk(noise_burst(rng, 0.090, 500.0, 2600.0, 0.014, 0.0005)), T, 0.60)
    # the chord and its tape stop
    speed = np.clip(1.0 - (t - T) / 1.20, 0.0, 1.0) ** 1.5
    chord = _tape_chord(n, (220.00, 261.63, 329.63, 440.00, 493.88), speed, rng, rolloff=0.9)
    chord = lp(chord, 4500.0, 2) * speed ** 0.40 * smoothstep((t - T) / 0.012)
    out += pk(chord) * 0.40
    # slowing ticks
    for i, tk in enumerate(timestop_start_ticks()):
        rate = 1.0 if i == 0 else (TIMESTOP_TICK_GAPS[0] / TIMESTOP_TICK_GAPS[i - 1]) ** 0.75
        tick = pk(clock_tick(rng, rate=rate, bright=1.0, drop=0.25))
        put(wet, tick, tk - 0.0055 / rate, 0.30 * db(-1.1 * i))
        put(out, tick, tk - 0.0055 / rate, 0.20 * db(-1.1 * i))
    wet = reverb(wet, room_ir("void", 1.50, 0.020, 110.0, 4200.0, 0.45, 8), -11.0)
    out += wet[:n]
    return finalize(out, 2.60, -15.0, 0.003, 0.300)


def snd_timestop_ambience() -> np.ndarray:
    """Stopped time: detuned sine drone on A1 / E2 with a slow tremolo, faint glassy
    partials, and a muffled pulse once per second. Exactly 5.00 s."""
    rng = _rng("timestop_ambience")
    n = n_(5.00)
    t = tgrid(n)
    drone = np.zeros(n)
    for f, a in ((55.0, 1.00), (55.4, 0.80), (82.4, 0.80), (82.8, 0.60), (110.2, 0.50), (164.6, 0.42), (165.2, 0.30),
                 (220.4, 0.30), (247.2, 0.16), (330.6, 0.24), (331.4, 0.14), (440.8, 0.12), (155.6, 0.08)):
        drone += a * np.sin(2.0 * np.pi * f * t + rng.uniform(0.0, 2.0 * np.pi))
    drone *= 1.0 - 0.30 * (0.5 + 0.5 * np.cos(2.0 * np.pi * 0.4 * t))          # tremolo, 2.5 s period
    glass = np.zeros(n)
    for f, cyc, a in ((2217.46, 3, 1.0), (2959.96, 2, 0.8), (3322.44, 5, 0.6), (4434.92, 4, 0.45), (5274.04, 3, 0.3),
                      (6644.88, 2, 0.2)):
        am = (0.5 - 0.5 * np.cos(2.0 * np.pi * cyc * t / 5.0 + rng.uniform(0.0, 2.0 * np.pi))) ** 2
        vib = 0.9 * np.sin(2.0 * np.pi * rng.uniform(3.5, 5.5) * t + rng.uniform(0.0, 2.0 * np.pi))
        glass += a * am * np.sin(2.0 * np.pi * f * t + vib)
    # A mid-range pad (A minor add9, slowly beating pairs) carries the atmosphere on phone speakers,
    # which reproduce almost nothing of the 55 / 82 Hz drone.
    pad = np.zeros(n)
    for f, cyc, a in ((220.0, 2, 1.0), (261.6, 3, 0.7), (329.6, 2, 0.8), (493.9, 4, 0.5), (659.3, 3, 0.4), (880.0, 5, 0.22)):
        swell = 0.55 + 0.45 * np.cos(2.0 * np.pi * cyc * t / 5.0 + rng.uniform(0.0, 2.0 * np.pi))
        for det in (-0.7, 0.9):
            pad += a * swell * np.sin(2.0 * np.pi * (f + det) * t + rng.uniform(0.0, 2.0 * np.pi))
    pulse = np.zeros(n)
    for k in range(5):
        tk = 0.5 + k
        put(pulse, thump(0.30, 74.0, 47.0, 0.030, 0.075, 0.006), tk, 1.0)
        put(pulse, pk(lp(clock_tick(rng, rate=0.5, bright=0.3, drop=0.0), 1400.0, 2)), tk, 0.9)
    y = 0.75 * pk(drone) + 0.42 * pk(pad) + 0.20 * pk(glass) + 0.55 * pk(pulse)
    y *= smoothstep(t / 0.20) * (1.0 - smoothstep((t - 4.65) / 0.35))
    return finalize(y, 5.00, -23.0, 0.200, 0.350)


TIMESTOP_END_RELEASE = 1.10                                     # the chime / release instant (s)


def snd_timestop_end() -> np.ndarray:
    """Time resumes: ticks speeding up, an A-major chord "tape-starting" from 0 Hz to
    pitch, then at 1.10 s a bright release whoosh with the A-major chime."""
    rng = _rng("timestop_end")
    n = n_(1.50)
    t = tgrid(n)
    TR = TIMESTOP_END_RELEASE
    out = np.zeros(n)
    times = timestop_end_ticks()                                                # last one = 1.10
    for i, tk in enumerate(times[:-1]):
        v = i / (len(times) - 2)
        rate = 0.30 + 0.70 * v ** 1.2
        tick = pk(clock_tick(rng, rate=rate, bright=0.8 + 0.3 * v, drop=0.25))
        put(out, tick, tk - 0.0055 / rate, 0.42 * db(-9.0 + 9.0 * v))
    speed = np.clip(t / TR, 0.0, 1.0) ** 2.2
    chord = _tape_chord(n, (220.00, 277.18, 329.63, 440.00), speed, rng)
    cenv = speed ** 0.9 * np.where(t < TR, 1.0, np.exp(-(t - TR) / 0.030))
    out += pk(lp(chord, 4200.0, 2) * cenv) * 0.36
    # release
    m = n_(0.42)
    tm = tgrid(m)

    def fc(tt):
        u = np.clip(tt / 0.40, 0.0, 1.0)
        return np.where(u < 0.2, 1400.0 * (7500.0 / 1400.0) ** smoothstep(u / 0.2),
                        7500.0 * (2600.0 / 7500.0) ** smoothstep((u - 0.2) / 0.8))

    w = shaped_noise(rng, m, lambda tt, f: logband(f, fc(tt), 0.55), nfft=256)
    u = tm / 0.40
    env = np.where(u < 0.2, smoothstep(u / 0.2) ** 1.2, (1.0 - smoothstep((u - 0.2) / 0.8)) ** 2.0)
    put(out, pk(w * env), TR - 0.035, 0.40)
    chord2 = _chime_chord(rng, 0.38, tau=0.13, strum=0.009)
    put(out, pk(chord2), TR, 0.62)
    put(out, thump(0.16, 96.0, 50.0, 0.026, 0.045), TR, 0.30)
    return finalize(out, 1.50, -17.5, 0.003, 0.070)


# ============================================================================= guardian No.002
# NOON SOVEREIGN - a haughty sun-king of bronze and gold. Everything below is new
# code with its own random streams; none of it touches the Sentinel's sounds.
#
# The Sovereign is a different entity from the Sentinel and is voiced differently:
#   * higher pitch (cries around 150-240 Hz, speech around 125 Hz instead of 105 -> 70),
#   * a smaller, brighter vocal tract (formants scaled up by SOV_SCALE instead of down),
#   * no 55 Hz growl; a tight single double, combs tuned to A4 / E5 / A5 (two octaves
#     above the Sentinel's), a leaner low end, more presence and air, a bright room.
# Every sound keeps real energy above 250 Hz so that it survives a phone speaker.

SOV_STEMS = {
    "obelisk":      (["-v", "en-us", "-s", "135", "-p", "62"], "Obelisk!"),
    "high_noon":    (["-v", "en-us", "-s", "135", "-p", "62"], "High noon!"),
    "shadow_moves": (["-v", "en-us", "-s", "135", "-p", "62"], "The shadow moves."),
}
SOV_SCALE = 1.08
SOV_VOWELS = {
    "e": [(500.0, 75.0), (1880.0, 100.0), (2600.0, 150.0), (3450.0, 220.0)],     # /e/, start of "nay"
    "i": [(360.0, 65.0), (2150.0, 110.0), (2800.0, 160.0), (3500.0, 220.0)],     # /I/, end of "nay"
    "a": [(800.0, 95.0), (1300.0, 105.0), (2550.0, 150.0), (3450.0, 220.0)],     # /a/ as in "hah"
    "n": [(270.0, 90.0), (1250.0, 220.0), (2350.0, 260.0), (3300.0, 300.0)],     # nasal murmur
}
SOV_BELL = (                                                     # bronze bell on A3 with a MAJOR tierce
    (220.0, 0.50, 0.50), (440.0, 0.90, 0.45), (554.4, 0.60, 0.40), (660.0, 0.50, 0.36), (880.0, 0.80, 0.32),
    (1109.0, 0.45, 0.27), (1320.0, 0.50, 0.23), (1765.0, 0.40, 0.19), (2225.0, 0.30, 0.15), (2660.0, 0.28, 0.12),
    (3540.0, 0.20, 0.09), (4450.0, 0.14, 0.07), (5600.0, 0.10, 0.05),
)
SOV_CHORD = (440.00, 554.37, 659.26, 880.00, 987.77)             # A major add9, an octave above the Sentinel's


def _load_named_stem(name: str) -> Tuple[np.ndarray, int]:
    """Raw espeak-ng rendering of one of the Sovereign's lines (stem file, else espeak-ng)."""
    path = os.path.join(HERE, "voice_stems", name + ".wav")
    if os.path.isfile(path):
        x, sr = sf.read(path, dtype="float64", always_2d=False)
    else:
        args, text = SOV_STEMS.get(name) or MND_STEMS[name]
        exe = shutil.which("espeak-ng") or "/usr/bin/espeak-ng"
        if not os.path.isfile(exe):
            raise RuntimeError("voice stem %s is missing and espeak-ng is not installed" % path)
        with tempfile.TemporaryDirectory() as tmp:
            wav = os.path.join(tmp, name + ".wav")
            subprocess.run([exe, *args, "-w", wav, text], check=True, capture_output=True)
            x, sr = sf.read(wav, dtype="float64", always_2d=False)
    if x.ndim > 1:
        x = x.mean(axis=1)
    return x, int(sr)


def sovereign_fx(x: np.ndarray, tag: str, *, double: float = 0.26, metal: float = 0.17, drive: float = 1.6,
                 pres_db: float = 4.0, air_db: float = 3.0, room_db: float = -17.0, rt60: float = 0.34,
                 tail: float = 0.25) -> np.ndarray:
    """The Sovereign's voice treatment (speech and cries): one tight double 9 ms behind
    the voice, short combs on A4 / E5 / A5 (a small bright bronze ring), mild tanh drive,
    a cut below 200 Hz, presence and air boosts, and a short bright room."""
    rng = _rng("sovfx:" + tag)
    x = pk(hp(x, 90.0, 2))
    n = len(x)
    t = tgrid(n)
    y = x.copy()
    if double:
        y += double * _vdelay(x, 0.0090 + 0.0012 * np.sin(2.0 * np.pi * 1.3 * t + rng.uniform(0.0, 2.0 * np.pi)))
    if metal:
        c = _comb_wet(y, 440.0, 0.52) + 0.8 * _comb_wet(y, 659.26, 0.48) + 0.6 * _comb_wet(y, 880.0, 0.44)
        y = y + metal * hp(c, 400.0, 1)
    y = sat(pk(y), drive)
    y = shelf(y, 200.0, -2.5)
    y = peq(y, 3400.0, pres_db, 0.9)
    y = shelf(y, 6000.0, air_db, high=True)
    y = lp(y, 12000.0, 2)
    out = reverb(y, room_ir("sov_voice", rt60, 0.008, 300.0, 9000.0, 0.8), room_db)
    return out[: n + n_(tail)]


def _sov_speech(stem: str, tag: str, max_dur: float, level_db: float = -15.0, tail: float = 0.25, fout: float = 0.080) -> np.ndarray:
    """A spoken line of the Sovereign: trimmed stem -> 44.1 kHz (pitch untouched) -> sovereign_fx."""
    x, sr = _load_named_stem(stem)
    x = x / np.max(np.abs(x))
    loud = np.flatnonzero(np.abs(x) > 0.02)
    x = x[max(0, int(loud[0]) - int(0.006 * sr)): min(len(x), int(loud[-1]) + int(0.03 * sr))]
    g = math.gcd(SR, sr)
    y = signal.resample_poly(x, SR // g, sr // g)
    y = np.concatenate([np.zeros(n_(0.004)), y])
    y = sovereign_fx(y, tag, tail=tail)
    return finalize(y, min(max_dur, len(y) / SR), level_db, 0.003, fout)


def sun_tick(rng: np.random.Generator, rate: float = 1.0) -> np.ndarray:
    """The Sovereign's tick: a small bright bronze click (resonances 3-10.6 kHz at rate 1).
    rate < 1 plays it slowed down, like clock_tick."""
    freqs = np.array([2950.0, 4380.0, 6120.0, 8300.0, 10600.0]) * rate
    taus = np.array([0.0050, 0.0040, 0.0030, 0.0022, 0.0016]) / rate
    y = modal(n_(0.050 / rate), freqs, [0.5, 0.9, 1.0, 0.7, 0.45], taus, rng, attack=0.00012 / rate)
    nb = noise_burst(rng, 0.003 / rate, min(4000.0 * rate, 9000.0), min(14000.0 * rate, 16000.0), 0.0005 / rate, 0.0001)
    y[: len(nb)] += 0.7 * pk(nb)
    return pk(y)


def sov_bell(dur: float, rng: np.random.Generator, decay: float = 1.0, bright: float = 1.0) -> np.ndarray:
    """Strike of the Sovereign's bronze bell (see SOV_BELL): doubled, beating partials plus a strike transient."""
    f = [p[0] for p in SOV_BELL]
    a = [p[1] * (bright if p[0] > 1500.0 else 1.0) for p in SOV_BELL]
    tau = [p[2] * decay for p in SOV_BELL]
    y = modal(n_(dur), f, a, tau, rng, attack=0.0005, twin=0.004, twin_amp=0.6)
    nb = noise_burst(rng, 0.030, 1500.0, 9000.0, 0.0050, 0.0002, order=3)
    y[: len(nb)] += 0.9 * np.max(np.abs(y)) * pk(nb)
    return y


def syl_nay(rng: np.random.Generator, f0: float, dur_v: float = 0.046, scale: float = SOV_SCALE, tilt: float = 4000.0,
            rough: float = 0.06) -> np.ndarray:
    """"NAY": 14 ms nasal murmur starting at sample 0, then an /e/ -> /I/ glide; one voiced
    stretch of about 60 ms whose pitch falls by ~2.5 semitones (the scorn)."""
    nas = 0.014
    dur = nas + dur_v
    n = n_(dur)
    t = tgrid(n)
    # phase0: the first glottal closure (the actual excitation) falls ~1 ms after sample 0, just
    # behind the 0.6 ms attack ramp, instead of most of a pitch period later
    src = glottal(f0 * (1.07 - 0.15 * t / dur), rng, oq=0.55, skew=0.75, jitter=0.010, shimmer=0.05, rough=rough, tilt=tilt,
                  phase0=0.36)
    src += 0.03 * np.std(src) * hp(rng.standard_normal(n + 256), 900.0, 1)[256:]
    track = []
    for (fn, _), (fe, bw), (fi, _) in zip(SOV_VOWELS["n"], SOV_VOWELS["e"], SOV_VOWELS["i"]):
        c = _glide(n, 0.5 * (fn + fe), fe, nas - 0.002, nas + 0.008)
        track.append((c + (fi - fe) * smoothstep((t - nas - 0.010) / max(1e-9, dur_v - 0.014)), bw))
    vowel = pk(vtract(src, track, scale))
    nasal = pk(lp(vtract(src, SOV_VOWELS["n"], scale), 1100.0, 2))
    m = smoothstep((t - nas + 0.003) / 0.006)
    y = vowel * m + 0.70 * nasal * (1.0 - m)
    a, r = n_(0.0006), n_(0.008)
    y[:a] *= 0.5 - 0.5 * np.cos(np.pi * np.arange(a) / a)
    y[-r:] *= 0.5 + 0.5 * np.cos(np.pi * (np.arange(r) + 1) / r)
    return y


def snd_sov_barrage_voice() -> np.ndarray:
    """30 shouted "NAY" syllables on the exact 100 ms grid (same contract as barrage_voice),
    climbing ~4 semitones and ~6 dB, each a little different, with a faint bright bronze
    tick on every beat."""
    rng = _rng("sov_barrage_voice")
    n = n_(3.05)
    dry = np.zeros(n)
    ticks = np.zeros(n)
    for k in range(BARRAGE_COUNT):
        v = k / (BARRAGE_COUNT - 1)
        t0 = BARRAGE_T0 + k * BARRAGE_STEP                     # exact: no timing jitter
        semis = 4.0 * v + rng.normal(0.0, 0.30)
        gain = db(-6.0 + 6.0 * v ** 0.8 + rng.normal(0.0, 0.6))
        syl = syl_nay(rng, 152.0 * 2.0 ** (semis / 12.0), dur_v=0.046 + rng.uniform(-0.004, 0.004),
                      scale=SOV_SCALE * (1.0 + rng.normal(0.0, 0.015)), tilt=3400.0 + 2200.0 * v,
                      rough=float(np.clip(0.06 + rng.normal(0.0, 0.03), 0.0, 0.2)))
        put(dry, syl, t0, gain)
        put(ticks, sun_tick(rng, rate=0.92 + 0.16 * v), t0, 0.10 * db(-3.0 + 3.0 * v))
    y = sovereign_fx(dry, "sov_barrage_voice", double=0.20, metal=0.14, drive=1.9, room_db=-20.0, rt60=0.25, tail=0.0)
    y = pk(y[:n]) + ticks
    return finalize(y, 3.05, -16.0, 0.003, 0.040)


def snd_sov_barrage_end_voice() -> np.ndarray:
    """One scornful "HAH!": breath onset, open /a/ whose pitch RISES 168 -> 236 Hz and is cut
    off abruptly, then a short bright room tail."""
    rng = _rng("sov_barrage_end_voice")
    h, dur_v = 0.036, 0.215
    syl = np.zeros(n_(0.010 + h + dur_v + 0.030))
    A = SOV_VOWELS["a"]
    n = n_(dur_v)
    t = tgrid(n) / dur_v
    track = _formant_track(n, [(690.0, 0), (1300.0, 0), (2550.0, 0), (3450.0, 0)], A,
                           [(860.0, 0), (1360.0, 0), (2600.0, 0), (3450.0, 0)], 0.025, 0.060, dur_v)
    f0 = 168.0 + 68.0 * smoothstep(t / 0.85)
    v = pk(_voiced(rng, dur_v, f0, None, track, SOV_SCALE, att=0.008, rel=0.006, tilt=4600.0, rough=0.12, jitter=0.012,
                   shimmer=0.06, breath=0.07, oq=0.55, skew=0.75))
    put(syl, v * (0.70 + 0.30 * t), 0.010 + h - 0.006)
    put(syl, pk(_aspiration(rng, h + 0.020, A, SOV_SCALE, att=0.55, hp_cut=700.0)), 0.010, 0.30)
    y = sovereign_fx(syl, "sov_barrage_end_voice", drive=2.1, room_db=-13.0, rt60=0.45, tail=0.36)
    return finalize(y, 0.60, -15.0, 0.003, 0.060)


def snd_sov_kick_swing() -> np.ndarray:
    """Leg whoosh: a thin rising pre-swish (500 -> 2400 Hz), then a wide, heavy noise band
    sweeping 320 -> 1300 -> 340 Hz that peaks at 0.19 s."""
    rng = _rng("sov_kick_swing")
    dur, pa = 0.30, 0.63
    n = n_(dur)
    u = tgrid(n) / dur

    def fc(tt):
        w = np.clip(tt / dur, 0.0, 1.0)
        return np.where(w < pa, 320.0 * (1300.0 / 320.0) ** smoothstep(w / pa), 1300.0 * (340.0 / 1300.0) ** smoothstep((w - pa) / (1.0 - pa)))

    body = shaped_noise(rng, n, lambda tt, f: logband(f, fc(tt), 0.60), nfft=512)
    air = shaped_noise(rng, n, lambda tt, f: logband(f, 3.0 * fc(tt), 0.55), nfft=256)
    env = np.where(u < pa, smoothstep(u / pa) ** 2.2, (1.0 - smoothstep((u - pa) / (1.0 - pa))) ** 1.5)
    pre = shaped_noise(rng, n, lambda tt, f: logband(f, 500.0 * 4.8 ** np.clip(tt / (pa * dur), 0.0, 1.0), 0.30), nfft=256)
    penv = smoothstep(u / 0.10) * (0.35 + 0.65 * np.clip(u / pa, 0.0, 1.0)) * (1.0 - smoothstep((u - pa) / 0.10))
    y = pk(body * env) * 0.85 + pk(air * env ** 1.4) * 0.20 + pk(pre * penv) * 0.30
    return finalize(y, dur, -20.0, 0.004, 0.035)


def snd_sov_kick_hit() -> np.ndarray:
    """Kick impact: hard 1.5-7 kHz crack, saturated thud (150 -> 60 Hz) with a mid body
    (420 -> 190 Hz) and a 250-1100 Hz knock, and a short bronze "bong" (the Sovereign's bell,
    damped) in a small room."""
    rng = _rng("sov_kick_hit")
    out = np.zeros(n_(0.60))
    put(out, sat(thump(0.30, 150.0, 60.0, 0.030, 0.060), 2.4), PRE, 0.36)
    put(out, thump(0.18, 420.0, 190.0, 0.018, 0.036, 0.0008), PRE, 0.60)
    put(out, pk(noise_burst(rng, 0.110, 250.0, 1100.0, 0.026, 0.0006)), PRE, 1.10)
    put(out, pk(noise_burst(rng, 0.022, 1500.0, 7000.0, 0.0050, 0.0002, order=3)), PRE, 1.10)
    wet = np.zeros(n_(0.58))
    put(wet, pk(sov_bell(0.56, rng, decay=0.45, bright=0.8)), 0.0, 0.75)
    wet = reverb(wet, room_ir("sov_court", 0.40, 0.008, 250.0, 8000.0, 0.6), -14.0)
    put(out, wet, PRE)
    return finalize(sat(pk(out), 1.7), 0.60, -14.0, 0.003, 0.070)


def snd_sov_blade_throw() -> np.ndarray:
    """Seven bright metallic "shing" flicks 55 ms apart, each a little higher than the last
    (inharmonic 3.2-11 kHz partials + a tiny upward scrape), over a light airy whoosh."""
    rng = _rng("sov_blade_throw")
    out = np.zeros(n_(0.55))
    base = np.sort(np.exp(rng.uniform(np.log(3200.0), np.log(8800.0), 7)))
    for k in range(7):
        tk = 0.010 + 0.055 * k
        s = 2.0 ** (0.5 * k / 12.0) * rng.uniform(0.99, 1.01)                     # +3 semitones over the fan
        fr = base * s
        shing = modal(n_(0.16), fr, (fr / fr[0]) ** -0.5 * rng.uniform(0.6, 1.0, 7), 0.045 * (fr / fr[0]) ** -0.6, rng,
                      attack=0.0015, twin=0.004)
        put(out, pk(shing), tk, 0.36 * db(rng.normal(0.0, 0.8)))
        m = n_(0.030)
        tm = tgrid(m)
        scrape = shaped_noise(rng, m, lambda tt, f, s=s: logband(f, 3400.0 * s * 2.6 ** np.clip(tt / 0.02, 0.0, 1.0), 0.40), nfft=128)
        put(out, pk(end_fade(scrape * smoothstep(tm / 0.002) * np.exp(-tm / 0.008), 0.008)), tk, 0.42)
    n = len(out)
    t = tgrid(n)
    air = shaped_noise(rng, n, lambda tt, f: logband(f, 2600.0 + 2200.0 * np.clip(tt / 0.40, 0.0, 1.0), 0.55), nfft=256)
    aenv = smoothstep(t / 0.03) * (1.0 - smoothstep((t - 0.33) / 0.20)) * (0.75 + 0.25 * np.cos(2.0 * np.pi * (t - 0.010) / 0.055))
    out += pk(air * aenv) * 0.22
    return finalize(out, 0.55, -19.0, 0.003, 0.060)


def _sov_blade_hit(tag: str, f_th: float, crack: Tuple[float, float], ping: Tuple[float, float]) -> np.ndarray:
    rng = _rng(tag)
    out = np.zeros(n_(0.20))
    put(out, thump(0.070, f_th, 0.5 * f_th, 0.010, 0.014, 0.0006), PRE, 0.80)       # the thunk (mid-band)
    put(out, pk(noise_burst(rng, 0.040, 300.0, 1500.0, 0.0075, 0.0004)), PRE, 0.80)
    put(out, pk(noise_burst(rng, 0.010, crack[0], crack[1], 0.0024, 0.0002, order=3)), PRE, 1.00)   # the stab
    p = modal(n_(0.17), [ping[0], ping[1], ping[1] * 1.37], [1.0, 0.5, 0.25], [0.034, 0.024, 0.015], rng, attack=0.0004, twin=0.003)
    put(out, pk(p), PRE, 0.22)
    return finalize(sat(pk(out), 1.3), 0.20, -17.5, 0.003, 0.035)


def snd_sov_blade_hit1() -> np.ndarray:
    """Blade stab: 330 -> 165 Hz thunk, 300-1500 Hz knock, 2.5-9 kHz stab, A7 / E8 ping."""
    return _sov_blade_hit("sov_blade_hit1", 330.0, (2500.0, 9000.0), (3520.0, 5274.0))


def snd_sov_blade_hit2() -> np.ndarray:
    """Variant: 290 -> 145 Hz thunk, darker stab, B7 / F#8 ping."""
    return _sov_blade_hit("sov_blade_hit2", 290.0, (2100.0, 8000.0), (3951.0, 5920.0))


def snd_sov_obelisk_voice() -> np.ndarray:
    """"Obelisk!" - espeak-ng stem (en-us, f0 ~125 Hz) through the Sovereign's voice treatment."""
    return _sov_speech("obelisk", "sov_obelisk_voice", 1.00, tail=0.22, fout=0.070)


def snd_sov_obelisk_fall() -> np.ndarray:
    """Something enormous dropping out of the sky: a beating whistle falling 2.6 kHz ->
    480 Hz ever faster, a noise band above it, and a growing low-mid roar; everything
    swells until 0.572 s, is faded out over 22 ms and followed by 6 ms of silence: the file
    is exactly 0.60 s and nothing is left ringing when the impact file starts."""
    rng = _rng("sov_obelisk_fall")
    n = n_(0.60)
    t = tgrid(n)
    u = np.clip(t / 0.572, 0.0, 1.0)
    f = 2600.0 * (480.0 / 2600.0) ** (u ** 1.6)
    ph = phase_of(f)
    whistle = np.sin(ph) + 0.8 * np.sin(1.013 * ph + 1.0) + 0.35 * np.sin(2.0 * ph + 0.5) + 0.15 * np.sin(3.0 * ph + 2.0)
    out = pk(whistle * (0.10 + 0.90 * u ** 1.8)) * 0.50
    wind = shaped_noise(rng, n, lambda tt, ff: logband(ff, 1.9 * 2600.0 * (480.0 / 2600.0) ** (np.clip(tt / 0.572, 0.0, 1.0) ** 1.6), 0.55), nfft=256)
    out += pk(wind * (0.08 + 0.92 * u ** 2.0)) * 0.55
    roar = shaped_noise(rng, n, lambda tt, ff: logband(ff, 420.0, 0.75))
    out += pk(roar * u ** 2.8) * 0.50
    out[n_(0.594):] = 0.0                                       # 6 ms of true silence let the codec settle
    out[: n_(0.594)] = end_fade(out[: n_(0.594)], 0.022)
    return finalize(out, 0.60, -16.5, 0.004, 0.012)


def snd_sov_obelisk_impact() -> np.ndarray:
    """Colossal stone slab hitting the ground: saturated sub slam (62 -> 30 Hz), strong
    260 -> 85 Hz and 560 -> 250 Hz bodies and a 220-1200 Hz noise slam, five irregular stone cracks, a tail of
    ~70 gravel grains thinning out over a second, and a low-mid rumble."""
    rng = _rng("sov_obelisk_impact")
    n = n_(1.40)
    out = np.zeros(n)
    T = 0.005
    put(out, sat(thump(1.00, 62.0, 30.0, 0.090, 0.260, 0.002), 3.0), T, 0.26)
    put(out, sat(thump(0.55, 260.0, 85.0, 0.035, 0.110, 0.001), 1.8), T, 0.50)
    put(out, sat(thump(0.40, 560.0, 250.0, 0.030, 0.085, 0.0008), 1.5), T, 0.55)      # body that a phone can play
    wet = np.zeros(n)
    put(wet, pk(noise_burst(rng, 0.50, 220.0, 1200.0, 0.095, 0.001)), T, 1.30)
    for dt, a, tau in ((0.0, 1.00, 0.0070), (0.019, 0.60, 0.0055), (0.048, 0.50, 0.0060), (0.097, 0.36, 0.0050), (0.165, 0.26, 0.0050)):
        lo = rng.uniform(800.0, 1400.0)
        put(wet, pk(noise_burst(rng, 0.040, lo, lo * rng.uniform(4.5, 6.5), tau, 0.0002, order=3)), T + dt, 0.95 * a)
        put(wet, pk(noise_burst(rng, 0.090, 300.0, 1500.0, 0.022, 0.0005)), T + dt, 0.60 * a)
    # debris: grains thin out and get quieter; each is a few ms of band-passed noise
    for _ in range(70):
        tg = T + 0.05 + rng.exponential(0.33)
        if tg > 1.30:
            continue
        fc = float(np.exp(rng.uniform(np.log(650.0), np.log(5200.0))))
        g = noise_burst(rng, rng.uniform(0.010, 0.028), fc / 1.5, fc * 1.5, rng.uniform(0.0018, 0.0055), 0.0003)
        put(wet, pk(g), tg, 0.42 * rng.uniform(0.35, 1.0) * math.exp(-(tg - T) / 0.55))
    m = n_(1.30)
    tm = tgrid(m)
    gravel = shaped_noise(rng, m, lambda tt, f: logband(f, 1700.0, 0.9))
    flut = 0.55 + 0.45 * np.abs(lp(rng.standard_normal(m + 512), 28.0, 2)[512:]) / 0.05
    put(wet, pk(end_fade(gravel * np.clip(flut, 0.0, 2.0) * smoothstep(tm / 0.03) * np.exp(-tm / 0.30), 0.05)), T, 0.30)
    rumble = shaped_noise(rng, m, lambda tt, f: logband(f, 170.0, 0.9) + 0.8 * logband(f, 480.0, 0.6), nfft=2048)
    put(out, pk(end_fade(rumble * smoothstep(tm / 0.02) * np.exp(-tm / 0.42), 0.10)), T, 0.45)
    wet = reverb(wet, room_ir("sov_quarry", 0.60, 0.010, 180.0, 7000.0, 0.5, 8), -10.0)
    out += wet[:n]
    return finalize(sat(pk(out), 2.2), 1.40, -12.4, 0.003, 0.200)


def snd_sov_timestop_voice() -> np.ndarray:
    """"High noon!" - espeak-ng stem through the Sovereign's voice treatment."""
    return _sov_speech("high_noon", "sov_timestop_voice", 1.30, tail=0.30, fout=0.080)


def snd_sov_timestop_start() -> np.ndarray:
    """Time stops, sun-king style: the bronze bell struck hard at t=0 over a boom, a bright
    A-major(add9) chord with a 9 Hz shimmer that tape-stops to 0 Hz over 1.2 s, a searing
    7-13 kHz "glare" hiss that fades within a second, and bright ticks on the same slowing
    schedule as timestop_start."""
    rng = _rng("sov_timestop_start")
    n = n_(2.60)
    t = tgrid(n)
    T = 0.005
    out = np.zeros(n)
    put(out, sat(thump(0.90, 90.0, 38.0, 0.100, 0.150, 0.003), 2.6), T, 0.42)
    put(out, thump(0.35, 230.0, 95.0, 0.040, 0.070, 0.002), T, 0.40)
    wet = np.zeros(n)
    put(wet, pk(sov_bell(1.60, rng, decay=0.80)), T, 0.85)
    put(wet, pk(noise_burst(rng, 0.25, 120.0, 700.0, 0.045, 0.002)), T, 0.50)
    speed = np.clip(1.0 - (t - T) / 1.20, 0.0, 1.0) ** 1.5
    chord = _tape_chord(n, SOV_CHORD, speed, rng, harm=8, rolloff=1.0, detune=0.003)
    shim = 1.0 - 0.28 * (0.5 + 0.5 * np.sin(2.0 * np.pi * 9.0 * phase_of(speed) / (2.0 * np.pi)))   # shimmer slows down too
    chord = lp(chord, 6500.0, 2) * shim * speed ** 0.40 * smoothstep((t - T) / 0.012)
    out += pk(chord) * 0.36
    m = n_(1.30)
    tm = tgrid(m)
    glare = shaped_noise(rng, m, lambda tt, f: logband(f, 9500.0, 0.35), nfft=256)
    gfl = 0.7 + 0.3 * np.clip(np.abs(lp(rng.standard_normal(m + 512), 20.0, 2)[512:]) / 0.04, 0.0, 2.0)
    put(out, pk(end_fade(glare * gfl * smoothstep(tm / 0.010) * np.exp(-tm / 0.36), 0.10)), T, 0.20)
    for i, tk in enumerate(timestop_start_ticks()):
        rate = 1.0 if i == 0 else (TIMESTOP_TICK_GAPS[0] / TIMESTOP_TICK_GAPS[i - 1]) ** 0.75
        tick = sun_tick(rng, rate=rate)
        put(wet, tick, tk, 0.26 * db(-1.1 * i))
        put(out, tick, tk, 0.20 * db(-1.1 * i))
    wet = reverb(wet, room_ir("sov_sky", 1.30, 0.018, 250.0, 9000.0, 0.6, 8), -12.0)
    out += wet[:n]
    return finalize(out, 2.60, -15.0, 0.003, 0.300)


def snd_sov_timestop_ambience() -> np.ndarray:
    """Stopped time under a frozen noon sun: beating open fifths on A3 / E4 / A4 (+ soft E5,
    A5), a faint heat-haze shimmer (flickering 6-11 kHz noise and three high partials) and
    a soft mallet-like bloom every 1.5 s. Exactly 9.00 s; every beat / swell period divides
    the length so that back-to-back plays line up."""
    rng = _rng("sov_timestop_ambience")
    n = n_(9.00)
    t = tgrid(n)
    drone = np.zeros(n)
    for f, beat, a in ((220.0, 3, 1.00), (330.0, 4, 0.85), (440.0, 2, 0.70), (660.0, 5, 0.30), (880.0, 3, 0.16), (110.0, 2, 0.35)):
        p0 = rng.uniform(0.0, 2.0 * np.pi, 3)
        swell = 0.70 + 0.30 * np.cos(2.0 * np.pi * (1 + beat % 3) * t / 9.0 + p0[2])
        drone += a * swell * (np.sin(2.0 * np.pi * f * t + p0[0]) + 0.85 * np.sin(2.0 * np.pi * (f + beat / 9.0) * t + p0[1]))
    haze = shaped_noise(rng, n, lambda tt, f: logband(f, 8000.0, 0.40), nfft=256)
    flick = lp(rng.standard_normal(n + 2048), 11.0, 2)[2048:]
    haze *= 0.55 + 0.45 * np.clip(np.abs(flick) / (np.std(flick) + 1e-12), 0.0, 2.5) / 2.5
    glint = np.zeros(n)
    for f, cyc, a in ((3520.0, 4, 1.0), (5274.04, 3, 0.7), (7040.0, 5, 0.45)):
        am = (0.5 - 0.5 * np.cos(2.0 * np.pi * cyc * t / 9.0 + rng.uniform(0.0, 2.0 * np.pi))) ** 2
        glint += a * am * np.sin(2.0 * np.pi * f * t + 1.2 * np.sin(2.0 * np.pi * rng.uniform(4.0, 6.0) * t))
    pulse = np.zeros(n)
    m = n_(1.2)
    tm = tgrid(m)
    bloom = end_fade((np.sin(2.0 * np.pi * 330.0 * tm) + 0.6 * np.sin(2.0 * np.pi * 660.0 * tm + 1.0) + 0.5 * np.sin(2.0 * np.pi * 165.0 * tm))
                     * smoothstep(tm / 0.12) * np.exp(-tm / 0.28), 0.10)
    for k in range(6):
        put(pulse, bloom, 0.75 + 1.5 * k - 0.06)
    y = pk(drone) + 0.050 * pk(haze) + 0.045 * pk(glint) + 0.30 * pk(pulse)
    y *= smoothstep(t / 0.20) * (1.0 - smoothstep((t - 8.60) / 0.40))
    return finalize(y, 9.00, -23.0, 0.200, 0.400)


def snd_sov_timestop_end_voice() -> np.ndarray:
    """"The shadow moves." - espeak-ng stem through the Sovereign's voice treatment."""
    return _sov_speech("shadow_moves", "sov_timestop_end_voice", 1.60, tail=0.32, fout=0.100)


def snd_sov_timestop_end() -> np.ndarray:
    """Time resumes: bright ticks on the quickening schedule of timestop_end, the A-major
    (add9) chord tape-starting from 0 Hz, then at 1.10 s the bronze bell, a bright whoosh
    and a short mid thump."""
    rng = _rng("sov_timestop_end")
    n = n_(1.50)
    t = tgrid(n)
    TR = TIMESTOP_END_RELEASE
    out = np.zeros(n)
    times = timestop_end_ticks()
    for i, tk in enumerate(times[:-1]):
        v = i / (len(times) - 2)
        put(out, sun_tick(rng, rate=0.30 + 0.70 * v ** 1.2), tk, 0.40 * db(-9.0 + 9.0 * v))
    speed = np.clip(t / TR, 0.0, 1.0) ** 2.2
    chord = _tape_chord(n, SOV_CHORD, speed, rng, harm=8, rolloff=1.0, detune=0.003)
    cenv = speed ** 0.9 * np.where(t < TR, 1.0, np.exp(-(t - TR) / 0.030))
    out += pk(lp(chord, 6500.0, 2) * cenv) * 0.34
    m = n_(0.42)
    tm = tgrid(m)

    def fc(tt):
        w = np.clip(tt / 0.40, 0.0, 1.0)
        return np.where(w < 0.2, 1800.0 * (9000.0 / 1800.0) ** smoothstep(w / 0.2), 9000.0 * (3200.0 / 9000.0) ** smoothstep((w - 0.2) / 0.8))

    w = shaped_noise(rng, m, lambda tt, f: logband(f, fc(tt), 0.55), nfft=256)
    u = tm / 0.40
    env = np.where(u < 0.2, smoothstep(u / 0.2) ** 1.2, (1.0 - smoothstep((u - 0.2) / 0.8)) ** 2.0)
    put(out, pk(w * env), TR - 0.035, 0.36)
    put(out, pk(sov_bell(0.40, rng, decay=0.42, bright=1.2)), TR, 0.66)
    put(out, thump(0.14, 240.0, 110.0, 0.022, 0.035), TR, 0.28)
    return finalize(out, 1.50, -17.5, 0.003, 0.070)


# ============================================================================= guardian No.003
# DAWN MENDER - an original character: a gentle but strong artisan-spirit of cracked
# porcelain mended with gold seams, carrying an hourglass. It restores broken things.
# New code with its own random streams; nothing above is touched.
#
# Third voice of the pack, deliberately unlike the other two:
#   * young and clear: cries at 205-300 Hz, speech around 200 Hz (espeak-ng en-us+f2),
#   * the smallest vocal tract (formants scaled up by MND_SCALE), a breathy, soft-edged
#     glottal source (long open phase, added aspiration), hardly any saturation,
#   * a faint glassy sheen (combs on D6 / A6) instead of armour or bronze, a warm room.
# Materials: porcelain "tinks" (short, damped, inharmonic), glass chimes (pure, ringing),
# stone clacks and grit. The chimes are in D major, the subdominant of the A the other
# two guardians share. Nothing here depends on energy below 250 Hz.

MND_STEMS = {"keystone": (["-v", "en-us+f2", "-s", "135", "-p", "55"], "Keystone!")}
MND_SCALE = 1.15
MND_VOWELS = {                                                   # before scaling by MND_SCALE
    "a": [(780.0, 95.0), (1300.0, 105.0), (2550.0, 150.0), (3400.0, 220.0)],
    "e": [(500.0, 75.0), (1880.0, 100.0), (2600.0, 150.0), (3450.0, 220.0)],
    "i": [(330.0, 65.0), (2250.0, 110.0), (2900.0, 160.0), (3500.0, 220.0)],
}
MND_CHORD = (587.33, 880.00, 1174.66, 1479.98, 1760.00)          # D5 A5 D6 F#6 A6
MND_RESTORE_CLACK = 0.270                                        # the clack of mnd_restore1/2 (s)
MND_CAGE_LOCK = 0.400                                            # the lock of mnd_cage_build (s)
MND_CAGE_SLAM_GAPS = (0.092, 0.078, 0.064, 0.052, 0.042, 0.034, 0.028)   # gaps before the lock, shrinking


def mnd_cage_slams() -> np.ndarray:
    """Times (s) of the stone slams in mnd_cage_build; the last one is the lock at 0.400."""
    return MND_CAGE_LOCK - np.concatenate([np.cumsum(MND_CAGE_SLAM_GAPS[::-1])[::-1], [0.0]])


def mender_fx(x: np.ndarray, tag: str, *, breath: float = 0.05, double: float = 0.14, glass: float = 0.07,
              drive: float = 1.15, room_db: float = -16.0, rt60: float = 0.40, tail: float = 0.25) -> np.ndarray:
    """The Mender's voice treatment: a little breath noise riding on the voice, one soft
    double, a faint glassy ring (combs on D6 / A6), almost no drive, a touch of warmth at
    300 Hz, presence and air, and a warm short room."""
    rng = _rng("mndfx:" + tag)
    x = pk(hp(x, 110.0, 2))
    n = len(x)
    t = tgrid(n)
    y = x.copy()
    if breath:
        env = lp(np.abs(x), 30.0, 2)
        y += breath * pk(env) * pk(hp(rng.standard_normal(n + 256), 2500.0, 2)[256:]) * 3.0
    if double:
        y += double * _vdelay(x, 0.0140 + 0.0018 * np.sin(2.0 * np.pi * 0.9 * t + rng.uniform(0.0, 2.0 * np.pi)))
    if glass:
        y = y + glass * hp(_comb_wet(y, 1174.66, 0.42) + 0.7 * _comb_wet(y, 1760.0, 0.38), 800.0, 1)
    y = sat(pk(y), drive)
    y = shelf(y, 300.0, 1.5)
    y = peq(y, 2600.0, 2.5, 0.8)
    y = shelf(y, 8000.0, 2.0, high=True)
    y = lp(y, 13000.0, 2)
    out = reverb(y, room_ir("mnd_voice", rt60, 0.010, 250.0, 7500.0, 0.55), room_db)
    return out[: n + n_(tail)]


def porcelain_tink(rng: np.random.Generator, f0: float = 2400.0, tau: float = 0.028, level_click: float = 0.5) -> np.ndarray:
    """A chip of porcelain being tapped: five damped inharmonic partials and a tiny click."""
    fr = f0 * np.array([1.0, 1.71, 2.53, 3.62, 4.90]) * rng.uniform(0.985, 1.015, 5)
    y = modal(n_(min(0.25, tau * 7.0)), fr, [1.0, 0.7, 0.5, 0.35, 0.2], tau * np.array([1.0, 0.75, 0.55, 0.40, 0.30]), rng,
              attack=0.00015)
    nb = noise_burst(rng, 0.003, 3000.0, 14000.0, 0.0005, 0.0001)
    y[: len(nb)] += level_click * np.max(np.abs(y)) * pk(nb)
    return pk(y)


def glass_chime(dur: float, f0: float, rng: np.random.Generator, tau: float = 0.30, attack: float = 0.001) -> np.ndarray:
    """A small glass bell: an almost pure tone with weak, fast-dying upper partials, doubled 0.15 % apart."""
    return modal(n_(dur), [f0, 2.01 * f0, 2.76 * f0, 4.10 * f0], [1.0, 0.16, 0.20, 0.06], [tau, 0.6 * tau, 0.35 * tau, 0.2 * tau], rng,
                 attack=attack, twin=0.0015, twin_amp=0.5)


def stone_clack(rng: np.random.Generator, rate: float = 1.0, grit: float = 0.8) -> np.ndarray:
    """Two blocks of stone knocking together: dull resonances at 430-3600 Hz that die within
    ~40 ms, and a short gritty noise burst."""
    fr = np.array([430.0, 790.0, 1380.0, 2250.0, 3600.0]) * rate * rng.uniform(0.96, 1.04, 5)
    y = modal(n_(0.075 / rate), fr, [0.8, 1.0, 0.8, 0.5, 0.3], np.array([0.014, 0.010, 0.007, 0.0045, 0.003]) / rate, rng, attack=0.0002)
    nb = noise_burst(rng, 0.014, 700.0 * rate, min(6500.0 * rate, 12000.0), 0.0024, 0.0002)
    y[: len(nb)] += grit * np.max(np.abs(y)) * pk(nb)
    return pk(y)


def _grains(rng: np.random.Generator, n: int, times, f_lo: float, f_hi: float, decay: float, t0: float = 0.0) -> np.ndarray:
    """Scatter short band-passed noise grains (grit, crumbs) at the given times; later grains are quieter."""
    out = np.zeros(n)
    for tg in times:
        fc = float(np.exp(rng.uniform(np.log(f_lo), np.log(f_hi))))
        g = noise_burst(rng, rng.uniform(0.008, 0.022), fc / 1.5, min(fc * 1.5, 16000.0), rng.uniform(0.0015, 0.0045), 0.0003)
        put(out, pk(g), tg, rng.uniform(0.35, 1.0) * math.exp(-max(0.0, tg - t0) / decay))
    return out


def syl_ta(rng: np.random.Generator, f0: float, dur_v: float = 0.050, scale: float = MND_SCALE, tilt: float = 3200.0,
           breath: float = 0.12) -> np.ndarray:
    """"TA": a light T burst at sample 0, then ~50 ms of open, breathy /a/ starting 9 ms
    later and ending on a little puff of air (no closing consonant)."""
    vot = 0.009
    out = np.zeros(n_(vot + dur_v + 0.030))
    A = MND_VOWELS["a"]
    n = n_(dur_v)
    track = _formant_track(n, [(520.0, 0), (1650.0, 0), (2650.0, 0), (3400.0, 0)], A,
                           [(700.0, 0), (1350.0, 0), (2550.0, 0), (3400.0, 0)], 0.014, 0.014, dur_v)
    v = pk(_voiced(rng, dur_v, f0 * 1.04, f0 * 0.97, track, scale, att=0.003, rel=0.012, breath=breath, oq=0.66, skew=0.66,
                   jitter=0.008, shimmer=0.04, tilt=tilt, phase0=0.43))
    put(out, v, vot)
    put(out, pk(noise_burst(rng, 0.008, 3800.0, 11000.0, 0.0020, 0.0003)), 0.0, 0.75)
    put(out, pk(_aspiration(rng, 0.012, A, scale, att=0.15)), 0.002, 0.22)
    put(out, pk(_aspiration(rng, 0.028, A, scale, att=0.15, hp_cut=900.0)), vot + dur_v - 0.010, 0.10)
    return out


def snd_mnd_barrage_voice() -> np.ndarray:
    """30 bright, breathy "TA" syllables on the exact 100 ms grid (same contract as the other
    two barrage cries), climbing ~4 semitones and ~6 dB, with a porcelain tink on every beat
    whose pitch walks up a D-major pentatonic scale."""
    rng = _rng("mnd_barrage_voice")
    n = n_(3.05)
    dry = np.zeros(n)
    tinks = np.zeros(n)
    penta = (2349.3, 2637.0, 2960.0, 3520.0, 3951.1, 4698.6)     # D7 E7 F#7 A7 B7 D8
    for k in range(BARRAGE_COUNT):
        v = k / (BARRAGE_COUNT - 1)
        t0 = BARRAGE_T0 + k * BARRAGE_STEP                     # exact: no timing jitter
        semis = 4.0 * v + rng.normal(0.0, 0.30)
        gain = db(-6.0 + 6.0 * v ** 0.8 + rng.normal(0.0, 0.6))
        syl = syl_ta(rng, 208.0 * 2.0 ** (semis / 12.0), dur_v=0.050 + rng.uniform(-0.004, 0.004),
                     scale=MND_SCALE * (1.0 + rng.normal(0.0, 0.015)), tilt=2800.0 + 1800.0 * v,
                     breath=float(np.clip(0.12 + rng.normal(0.0, 0.03), 0.04, 0.2)))
        put(dry, syl, t0, gain)
        put(tinks, porcelain_tink(rng, penta[(k // 5) % 6], 0.022), t0, 0.13 * db(-3.0 + 3.0 * v))
    y = mender_fx(dry, "mnd_barrage_voice", breath=0.03, double=0.10, glass=0.06, drive=1.3, room_db=-20.0, rt60=0.25, tail=0.0)
    y = pk(y[:n]) + tinks
    return finalize(y, 3.05, -16.0, 0.003, 0.040)


def snd_mnd_barrage_end_voice() -> np.ndarray:
    """The finishing shout "TEI!": T burst, a long /e/ -> /i/ glide whose pitch rises to
    ~300 Hz and settles, a breathy release, a warm room tail."""
    rng = _rng("mnd_barrage_end_voice")
    vot, dur_v = 0.012, 0.270
    syl = np.zeros(n_(0.010 + vot + dur_v + 0.050))
    E, I = MND_VOWELS["e"], MND_VOWELS["i"]
    n = n_(dur_v)
    t = tgrid(n) / dur_v
    track = [(_glide(n, fe, fi, 0.110, 0.230), bw) for (fe, bw), (fi, _) in zip(E, I)]
    f0 = 236.0 + 62.0 * np.exp(-((t - 0.30) / 0.24) ** 2) - 14.0 * t
    v = pk(_voiced(rng, dur_v, f0, None, track, MND_SCALE, att=0.004, rel=0.030, breath=0.10, oq=0.64, skew=0.68, jitter=0.010,
                   shimmer=0.05, tilt=4200.0, rough=0.04, phase0=0.40))
    put(syl, v * (1.0 - 0.30 * t ** 2), 0.010 + vot)
    put(syl, pk(noise_burst(rng, 0.010, 3600.0, 11000.0, 0.0026, 0.0003)), 0.010, 0.80)
    put(syl, pk(_aspiration(rng, 0.016, E, MND_SCALE, att=0.15)), 0.012, 0.24)
    put(syl, pk(_aspiration(rng, 0.060, I, MND_SCALE, att=0.25, hp_cut=1200.0)), 0.010 + vot + dur_v - 0.030, 0.09)
    y = mender_fx(syl, "mnd_barrage_end_voice", drive=1.5, room_db=-13.0, rt60=0.50, tail=0.32)
    return finalize(y, 0.60, -15.0, 0.003, 0.060)


def snd_mnd_mend() -> np.ndarray:
    """Healing touch, landing at t=0: a soft upward arpeggio of five glass chimes (D major),
    a warm three-note pad that swells and glides up a whole tone, a rising thread of
    sparkle and a breath of air."""
    rng = _rng("mnd_mend")
    n = n_(1.20)
    t = tgrid(n)
    out = np.zeros(n)
    for i, f in enumerate(MND_CHORD):
        put(out, glass_chime(1.05, f, rng, tau=0.34 * (587.33 / f) ** 0.3, attack=0.004), PRE + 0.062 * i, 0.50 * 0.88 ** i)
    lift = 2.0 ** ((2.0 / 12.0) * smoothstep(t / 0.9))
    warp = phase_of(lift) / (2.0 * np.pi)
    pad = np.zeros(n)
    for f, a in ((293.66, 1.0), (440.0, 0.8), (739.99, 0.5), (587.33, 0.5)):
        for det in (-0.9, 1.1):
            pad += a * np.sin(2.0 * np.pi * (f + det) * warp + rng.uniform(0.0, 2.0 * np.pi))
    pad *= smoothstep(t / 0.22) * np.exp(-np.maximum(t - 0.45, 0.0) / 0.34) * (1.0 - 0.15 * np.sin(2.0 * np.pi * 5.0 * t))
    out += pk(pad) * 0.36
    rise = 2.0 ** ((7.0 / 12.0) * np.clip(t / 0.9, 0.0, 1.0))
    wr = phase_of(rise) / (2.0 * np.pi)
    spark = np.zeros(n)
    for f in (3520.0, 4698.6, 5919.9, 7040.0):
        am = 0.5 + 0.5 * np.sin(2.0 * np.pi * rng.uniform(7.0, 13.0) * t + rng.uniform(0.0, 6.28))
        spark += (3520.0 / f) ** 0.5 * am * np.sin(2.0 * np.pi * f * wr + rng.uniform(0.0, 6.28))
    out += pk(spark * smoothstep(t / 0.10) * np.exp(-np.maximum(t - 0.30, 0.0) / 0.30)) * 0.10
    air = shaped_noise(rng, n, lambda tt, f: logband(f, 1800.0 * 2.6 ** np.clip(tt / 0.9, 0.0, 1.0), 0.6))
    out += pk(air * smoothstep(t / 0.15) * np.exp(-np.maximum(t - 0.35, 0.0) / 0.25)) * 0.07
    y = reverb(out, room_ir("mnd_hall", 0.70, 0.012, 300.0, 9000.0, 0.6), -15.0)
    return finalize(y, 1.20, -18.0, 0.003, 0.150)


def _shatter_layers(rng: np.random.Generator, dur: float, shards: int, spread: float, crack: float = 1.0) -> np.ndarray:
    """Ceramic breaking: a crack, then shards (porcelain tinks) and crumbs raining down."""
    n = n_(dur)
    out = np.zeros(n)
    put(out, pk(noise_burst(rng, 0.020, 1500.0, 11000.0, 0.0040, 0.0002, order=3)), 0.0, 1.00 * crack)
    put(out, pk(noise_burst(rng, 0.080, 400.0, 2200.0, 0.016, 0.0004)), 0.0, 0.85 * crack)
    for _ in range(shards):
        tg = rng.exponential(spread)
        if tg > dur - 0.05:
            continue
        put(out, porcelain_tink(rng, float(np.exp(rng.uniform(np.log(1700.0), np.log(6500.0)))), rng.uniform(0.008, 0.035), 0.4),
            tg, 0.55 * rng.uniform(0.3, 1.0) * math.exp(-tg / (2.2 * spread)))
    out += 0.45 * _grains(rng, n, rng.exponential(spread * 1.2, int(shards * 1.5)), 700.0, 5500.0, 1.8 * spread)
    m = n - 1
    tm = tgrid(m)
    grit = shaped_noise(rng, m, lambda tt, f: logband(f, 2600.0, 0.9))
    flut = np.clip(np.abs(lp(rng.standard_normal(m + 512), 35.0, 2)[512:]) / 0.06, 0.0, 2.0)
    put(out, pk(end_fade(grit * (0.4 + 0.6 * flut) * smoothstep(tm / 0.01) * np.exp(-tm / (1.5 * spread)), 0.03)), 0.0, 0.32)
    return out


def snd_mnd_shatter() -> np.ndarray:
    """Ceramic / stone shattering: a crack and a 400-2200 Hz crunch, about 45 shards tinkling
    down over half a second, crumbs and a flickering bed of grit, small room."""
    rng = _rng("mnd_shatter")
    body = _shatter_layers(rng, 0.66, 46, 0.11)
    out = np.zeros(n_(0.70))
    put(out, reverb(body, room_ir("mnd_work", 0.30, 0.006, 300.0, 9000.0, 0.6), -17.0), PRE)
    return finalize(sat(pk(out), 1.3), 0.70, -15.5, 0.003, 0.060)


def _mnd_restore(tag: str, rate: float) -> np.ndarray:
    rng = _rng(tag)
    out = np.zeros(n_(0.35))
    tc = MND_RESTORE_CLACK
    swell = _shatter_layers(rng, tc - 0.012, 12, 0.07, crack=0.0)[::-1].copy()          # a small shatter, backwards
    t = tgrid(len(swell))
    swell = lp(swell, 7000.0, 2) * smoothstep(t / 0.03) * (0.15 + 0.85 * (t / t[-1]) ** 1.5)
    put(out, pk(end_fade(swell, 0.004)), 0.008, 0.42)
    put(out, lp(stone_clack(rng, rate=rate, grit=0.6), 8000.0, 2), tc, 1.00)
    put(out, porcelain_tink(rng, 2960.0 * rate, 0.014, 0.3), tc, 0.16)
    return finalize(out, 0.35, -20.5, 0.004, 0.030)


def snd_mnd_restore1() -> np.ndarray:
    """A block popping back into existence: a reversed mini-shatter that swells for a quarter
    of a second into a firm stone clack (with a small porcelain tink) at 0.270 s."""
    return _mnd_restore("mnd_restore1", 1.00)


def snd_mnd_restore2() -> np.ndarray:
    """Variant: different debris, the clack about a tone lower."""
    return _mnd_restore("mnd_restore2", 0.89)


def snd_mnd_rebuild_cast() -> np.ndarray:
    """Start of Reconstruction: a swirl of grit whose band climbs 500 -> 3600 Hz and whose
    rotation speeds up (4 -> 11 Hz), ever denser grit grains and glass pings that climb in
    pitch, and a faint glass tone gliding up an octave."""
    rng = _rng("mnd_rebuild_cast")
    n = n_(1.30)
    t = tgrid(n)
    u = np.clip(t / 1.22, 0.0, 1.0)
    out = np.zeros(n)
    swirl = shaped_noise(rng, n, lambda tt, f: logband(f, 500.0 * 7.2 ** (np.clip(tt / 1.22, 0.0, 1.0) ** 1.2), 0.55))
    rot = 0.5 + 0.5 * np.sin(phase_of(4.0 + 7.0 * u ** 1.5))
    out += pk(swirl * (0.35 + 0.65 * rot) * (0.12 + 0.88 * u ** 1.4)) * 0.55
    times = 1.22 * rng.uniform(0.0, 1.0, 60) ** 0.55                              # denser towards the end
    out += 0.38 * pk(_grains(rng, n, times, 900.0, 6000.0, 1e9) * (0.2 + 0.8 * u ** 1.2))
    for tp in np.sort(1.20 * rng.uniform(0.0, 1.0, 22) ** 0.6):
        v = tp / 1.20
        f = 1760.0 * 2.0 ** (v * 1.25) * 2.0 ** (rng.integers(0, 3) * 2.0 / 12.0)
        put(out, glass_chime(0.20, f, rng, tau=0.045), tp, 0.16 * (0.4 + 0.6 * v))
    tone = np.sin(phase_of(587.33 * 2.0 ** u)) + 0.5 * np.sin(2.0 * phase_of(587.33 * 2.0 ** u) + 1.0)
    out += pk(tone * u ** 1.6 * (1.0 - 0.3 * rot)) * 0.14
    return finalize(out, 1.30, -18.0, 0.004, 0.080)


def snd_mnd_recall_throw() -> np.ndarray:
    """Fragments yanked through the air: a noise band that swells backwards (slow rise, abrupt
    stop at 0.42 s) while its centre climbs 450 -> 3200 Hz, an airy layer and a few
    grit grains that get louder towards the stop."""
    rng = _rng("mnd_recall_throw")
    n = n_(0.50)
    t = tgrid(n)
    te = 0.420
    u = np.clip(t / te, 0.0, 1.0)
    fc = lambda tt: 450.0 * (3200.0 / 450.0) ** (np.clip(tt / te, 0.0, 1.0) ** 1.4)
    body = shaped_noise(rng, n, lambda tt, f: logband(f, fc(tt), 0.50), nfft=256)
    air = shaped_noise(rng, n, lambda tt, f: logband(f, 2.4 * fc(tt), 0.55), nfft=256)
    env = (0.05 + 0.95 * u ** 2.6) * smoothstep(t / 0.02) * (1.0 - smoothstep((t - te) / 0.030))
    out = pk(body * env) * 0.85 + pk(air * env ** 1.3) * 0.22
    g = _grains(rng, n_(te), te * rng.uniform(0.0, 1.0, 14) ** 0.6, 1200.0, 6000.0, 1e9)
    out[: len(g)] += 0.22 * pk(g * u[: len(g)] ** 2.5)
    return finalize(out, 0.50, -20.0, 0.004, 0.040)


def _mnd_recall_hit(tag: str, rate: float, f_th: float) -> np.ndarray:
    rng = _rng(tag)
    out = np.zeros(n_(0.25))
    put(out, thump(0.10, f_th, 0.45 * f_th, 0.014, 0.022, 0.0008), PRE, 0.75)        # body thud, mid-band
    put(out, sat(thump(0.14, 0.42 * f_th, 0.20 * f_th, 0.020, 0.036), 2.0), PRE, 0.30)
    put(out, pk(noise_burst(rng, 0.060, 250.0, 1100.0, 0.014, 0.0005)), PRE, 0.85)
    put(out, stone_clack(rng, rate=rate), PRE, 0.95)
    put(out, pk(noise_burst(rng, 0.012, 1500.0, 8000.0, 0.0030, 0.0002, order=3)), PRE, 0.70)
    g = _grains(rng, n_(0.20), 0.02 + rng.exponential(0.035, 9), 900.0, 5000.0, 0.06)
    put(out, pk(g), PRE, 0.20)
    return finalize(sat(pk(out), 1.4), 0.25, -16.0, 0.003, 0.040)


def snd_mnd_recall_hit1() -> np.ndarray:
    """A stone chunk striking a body: 330 -> 150 Hz thud with a knock, a stone clack, a 3 ms
    crack and a sprinkle of crumbs."""
    return _mnd_recall_hit("mnd_recall_hit1", 0.90, 330.0)


def snd_mnd_recall_hit2() -> np.ndarray:
    """Variant: smaller, higher stone (clack and thud ~2.5 semitones up)."""
    return _mnd_recall_hit("mnd_recall_hit2", 1.05, 380.0)


def snd_mnd_cage_voice() -> np.ndarray:
    """"Keystone!" - espeak-ng stem (en-us+f2, f0 ~200 Hz) through the Mender's voice treatment."""
    x, sr = _load_named_stem("keystone")
    x = x / np.max(np.abs(x))
    loud = np.flatnonzero(np.abs(x) > 0.02)
    x = x[max(0, int(loud[0]) - int(0.006 * sr)): min(len(x), int(loud[-1]) + int(0.03 * sr))]
    g = math.gcd(SR, sr)
    y = np.concatenate([np.zeros(n_(0.004)), signal.resample_poly(x, SR // g, sr // g)])
    y = mender_fx(y, "mnd_cage_voice", tail=0.28)
    return finalize(y, min(1.20, len(y) / SR), -15.0, 0.003, 0.080)


def snd_mnd_cage_build() -> np.ndarray:
    """The cage closes: seven stone slams with shrinking gaps (92 -> 28 ms), each harder and
    higher, then the lock at exactly 0.400 s (boom with a 480 -> 200 Hz body, noise slam,
    crack and a big clack), and a D-major glass chime chord ringing over a short tail."""
    rng = _rng("mnd_cage_build")
    n = n_(1.20)
    out = np.zeros(n)
    wet = np.zeros(n)
    times = mnd_cage_slams()
    for i, tk in enumerate(times[:-1]):
        v = i / (len(times) - 2)
        slam = stone_clack(rng, rate=0.62 + 0.30 * v)
        put(wet, slam, tk, 0.55 * db(-8.0 + 6.0 * v))
        put(wet, thump(0.08, 300.0 + 120.0 * v, 150.0, 0.012, 0.018, 0.0008), tk, 0.35 * db(-8.0 + 6.0 * v))
    TL = MND_CAGE_LOCK
    put(out, sat(thump(0.45, 200.0, 70.0, 0.035, 0.085, 0.0008), 2.4), TL, 0.50)
    put(out, thump(0.22, 480.0, 200.0, 0.020, 0.045, 0.0006), TL, 0.65)
    put(wet, pk(noise_burst(rng, 0.20, 250.0, 1300.0, 0.040, 0.0005)), TL, 1.00)
    put(wet, pk(noise_burst(rng, 0.024, 1500.0, 9000.0, 0.0050, 0.0002, order=3)), TL, 0.95)
    put(wet, stone_clack(rng, rate=0.55), TL, 1.00)
    for i, f in enumerate(MND_CHORD[:4]):
        put(wet, glass_chime(0.78, f, rng, tau=0.26 * (587.33 / f) ** 0.3), TL + 0.004 + 0.006 * i, 0.30 * 0.9 ** i)
    wet = reverb(wet, room_ir("mnd_vault", 0.60, 0.010, 250.0, 8500.0, 0.55, 8), -13.0)
    out += wet[:n]
    return finalize(sat(pk(out), 1.5), 1.20, -14.5, 0.003, 0.150)


def snd_mnd_cage_break() -> np.ndarray:
    """The cage crumbling to dust: a soft crack, stone crumbs and grit whose band sinks
    3 kHz -> 900 Hz, a slow hiss of dust, and a quiet glass chord (D major, top note first)
    released over it."""
    rng = _rng("mnd_cage_break")
    n = n_(0.80)
    t = tgrid(n)
    out = np.zeros(n)
    put(out, pk(noise_burst(rng, 0.050, 500.0, 4000.0, 0.010, 0.002)), PRE, 0.55)
    crumble = shaped_noise(rng, n, lambda tt, f: logband(f, 3000.0 * 0.30 ** np.clip(tt / 0.6, 0.0, 1.0), 0.8))
    flut = np.clip(np.abs(lp(rng.standard_normal(n + 512), 30.0, 2)[512:]) / 0.055, 0.0, 2.0)
    out += pk(crumble * (0.35 + 0.65 * flut) * smoothstep(t / 0.015) * np.exp(-t / 0.22)) * 0.55
    out += 0.50 * pk(_grains(rng, n, 0.01 + rng.exponential(0.16, 55), 500.0, 4000.0, 0.30))
    dust = shaped_noise(rng, n, lambda tt, f: logband(f, 6500.0, 0.5), nfft=256)
    out += pk(dust * smoothstep(t / 0.08) * np.exp(-np.maximum(t - 0.15, 0.0) / 0.25)) * 0.10
    for i, f in enumerate(MND_CHORD[3::-1]):
        put(out, glass_chime(0.66, f, rng, tau=0.20, attack=0.010), 0.050 + 0.035 * i, 0.13)
    return finalize(out, 0.80, -18.0, 0.004, 0.120)


# ============================================================================= guardian No.004
# DUSK LAMPLIGHTER - an original character: a tall, eerily calm lamplighter spirit with a
# brass street-lantern for a head. It plants hidden charges and lights them with a pinch.
# New code with its own random streams; nothing above is touched.
#
# Fourth voice of the pack: low-to-mid (speech ~85-120 Hz, cries 130-170 Hz), soft-spoken
# and DRY - no growl, no saturation to speak of, hardly any room. What marks it is the
# lantern: the voice is heard through a small hollow body (three fixed resonances and a
# glass comb) with a faint flame hiss riding under it. Its battle cry is mostly breath
# and friction ("KSHA", a match being struck) rather than a sung vowel.
# Materials: brass lantern clicks, glass, flame hiss, gunpowder fizz and sparks, clockwork.

LMP_STEMS = {
    "lamplighter":  (["-v", "en-us+m3", "-s", "115", "-p", "50"], "Lamplighter."),
    "to_the_flame": (["-v", "en-us+m3", "-s", "125", "-p", "50"], "To the flame."),
    "last_light":   (["-v", "en-us+m3", "-s", "115", "-p", "50"], "Last light!"),
}
LMP_VOWEL_A = [(720.0, 100.0), (1220.0, 110.0), (2450.0, 160.0), (3350.0, 230.0)]
LMP_BELL = (                                                     # brass lantern body rung like a bell, on E4
    (329.6, 0.55, 0.50), (659.3, 0.90, 0.45), (784.0, 0.55, 0.40), (988.9, 0.50, 0.34), (1318.5, 0.75, 0.30),
    (1702.0, 0.45, 0.24), (2110.0, 0.40, 0.19), (2760.0, 0.30, 0.15), (3480.0, 0.22, 0.11), (4390.0, 0.15, 0.08),
)
LMP_REWIND_SNAP = 0.800                                          # the snap of lmp_rewind (s)
LMP_REWIND_TICKS = (0.130, 0.280, 0.405, 0.510, 0.595, 0.665, 0.720, 0.762)   # reversed ticks end here
LMP_REWIND_SETTLE = (1.050, 1.350)                               # forward ticks after the snap
LMP_HIDE_CLUNK = 0.600                                           # lantern door closing in lmp_hide (s)


def _lmp_stem(name: str) -> Tuple[np.ndarray, int]:
    """Raw espeak-ng rendering of one of the Lamplighter's lines (stem file, else espeak-ng), trimmed."""
    path = os.path.join(HERE, "voice_stems", name + ".wav")
    if os.path.isfile(path):
        x, sr = sf.read(path, dtype="float64", always_2d=False)
    else:
        args, text = LMP_STEMS[name]
        exe = shutil.which("espeak-ng") or "/usr/bin/espeak-ng"
        if not os.path.isfile(exe):
            raise RuntimeError("voice stem %s is missing and espeak-ng is not installed" % path)
        with tempfile.TemporaryDirectory() as tmp:
            wav = os.path.join(tmp, name + ".wav")
            subprocess.run([exe, *args, "-w", wav, text], check=True, capture_output=True)
            x, sr = sf.read(wav, dtype="float64", always_2d=False)
    if x.ndim > 1:
        x = x.mean(axis=1)
    x = x / np.max(np.abs(x))
    loud = np.flatnonzero(np.abs(x) > 0.02)
    return x[max(0, int(loud[0]) - int(0.006 * sr)): min(len(x), int(loud[-1]) + int(0.03 * sr))], int(sr)


@lru_cache(maxsize=None)
def _lantern_ir() -> np.ndarray:
    """Impulse response of the lantern body: three short resonances (a hollow "inside a jar" colour)."""
    n = n_(0.060)
    t = tgrid(n)
    ir = np.zeros(n)
    for f, a, tau in ((610.0, 1.0, 0.0075), (1480.0, 0.7, 0.0055), (2950.0, 0.45, 0.0040)):
        ir += a * np.exp(-t / tau) * np.sin(2.0 * np.pi * f * t)
    ir = end_fade(ir, 0.01)
    ir /= np.sqrt(np.sum(ir ** 2))
    ir.setflags(write=False)
    return ir


def lantern_fx(x: np.ndarray, tag: str, *, hollow: float = 0.45, glass: float = 0.08, hiss: float = 0.035, drive: float = 1.05,
               room_db: float = -23.0, rt60: float = 0.22, tail: float = 0.15) -> np.ndarray:
    """The Lamplighter's voice treatment: the voice plus itself heard through the lantern
    body (hollow), a faint glass comb (E6), a crackling flame hiss that follows the voice,
    practically no drive, lows trimmed, and a very small, dry room."""
    rng = _rng("lmpfx:" + tag)
    x = pk(hp(x, 100.0, 2))
    n = len(x)
    y = x.copy()
    if hollow:
        y += hollow * pk(signal.fftconvolve(x, _lantern_ir())[:n]) * 0.9
    if glass:
        y += glass * hp(_comb_wet(y, 1318.5, 0.40), 900.0, 1)
    y = sat(pk(y), drive)
    if hiss:
        env = lp(np.abs(x), 18.0, 2)
        fl = hp(lp(rng.standard_normal(n + 512), 9000.0, 2), 3500.0, 2)[512:]
        crackle = 0.6 + 0.4 * np.clip(np.abs(lp(rng.standard_normal(n + 512), 45.0, 2)[512:]) / 0.07, 0.0, 2.5)
        y += hiss * 4.0 * pk(fl) * crackle * (0.25 * float(np.max(env)) + env)
    y = shelf(y, 220.0, -3.0)
    y = peq(y, 2300.0, 2.0, 0.9)
    y = lp(y, 9500.0, 2)
    out = reverb(y, room_ir("lmp_voice", rt60, 0.006, 300.0, 6000.0, 0.5), room_db)
    return out[: n + n_(tail)]


def _lmp_speech(stem: str, tag: str, max_dur: float, level_db: float, **fx) -> np.ndarray:
    x, sr = _lmp_stem(stem)
    g = math.gcd(SR, sr)
    y = np.concatenate([np.zeros(n_(0.004)), signal.resample_poly(x, SR // g, sr // g)])
    y = lantern_fx(y, tag, **fx)
    return finalize(y, min(max_dur, len(y) / SR), level_db, 0.003, 0.070)


def brass_click(rng: np.random.Generator, rate: float = 1.0, ring: float = 1.0) -> np.ndarray:
    """A brass lantern latch: a click whose metal rings a little longer than a clock tick."""
    fr = np.array([1850.0, 2950.0, 4400.0, 6300.0, 8600.0]) * rate * rng.uniform(0.98, 1.02, 5)
    y = modal(n_(0.11 * ring / rate), fr, [0.8, 1.0, 0.7, 0.45, 0.25], np.array([0.016, 0.012, 0.008, 0.005, 0.003]) * ring / rate, rng,
              attack=0.00015, twin=0.006, twin_amp=0.4)
    nb = noise_burst(rng, 0.003, 2500.0 * rate, min(12000.0 * rate, 16000.0), 0.0006, 0.0001)
    y[: len(nb)] += 0.8 * np.max(np.abs(y)) * pk(nb)
    return pk(y)


def flint_tick(rng: np.random.Generator, rate: float = 1.0) -> np.ndarray:
    """Flint on steel: a hard bright click followed by 25 ms of sparks (a tiny fizz)."""
    n = n_(0.040)
    y = np.zeros(n)
    put(y, pk(noise_burst(rng, 0.004, 3500.0 * rate, 14000.0, 0.0006, 0.0001, order=3)), 0.0, 1.0)
    fz = hp(rng.standard_normal(n + 256), 5000.0 * rate, 2)[256:] * env_exp(n, 0.008, 0.001)
    fz *= 0.4 + 0.6 * np.clip(np.abs(lp(rng.standard_normal(n + 256), 400.0, 1)[256:]) / 0.2, 0.0, 2.0)
    return pk(y + 0.22 * pk(fz))


def flame_noise(rng: np.random.Generator, n: int, fc, width: float, flutter_hz: float = 35.0, depth: float = 0.6, nfft: int = 512) -> np.ndarray:
    """Noise band (centre fc: Hz or a function of time) with the irregular flutter of a flame."""
    band = (lambda tt, f: logband(f, fc(tt), width)) if callable(fc) else (lambda tt, f: logband(f, fc, width))
    y = shaped_noise(rng, n, band, nfft=nfft)
    fl = np.abs(lp(rng.standard_normal(n + 1024), flutter_hz, 2)[1024:])
    return y * (1.0 - depth + depth * np.clip(fl / (2.0 * np.mean(fl) + 1e-12), 0.0, 1.5))


def _sparks(rng: np.random.Generator, n: int, times, f_lo: float = 3000.0, f_hi: float = 11000.0, decay: float = 0.2) -> np.ndarray:
    """Sparks / crackle: very short bright noise ticks at the given times, later ones quieter."""
    out = np.zeros(n)
    for tg in times:
        fc = float(np.exp(rng.uniform(np.log(f_lo), np.log(f_hi))))
        g = noise_burst(rng, rng.uniform(0.003, 0.009), fc / 1.4, min(fc * 1.6, 16000.0), rng.uniform(0.0006, 0.0020), 0.0001)
        put(out, pk(g), tg, rng.uniform(0.3, 1.0) * math.exp(-tg / decay))
    return out


def syl_ksha(rng: np.random.Generator, f0: float, gain_v: float = 0.55, dur_sh: float = 0.046, tilt: float = 2600.0) -> np.ndarray:
    """"KSHA": a K burst at sample 0, ~46 ms of "sh" friction that dies away like a struck
    match, and a short, half-voiced /a/ (from 28 ms, ~40 ms long) that never gets loud."""
    out = np.zeros(n_(0.085))
    put(out, pk(noise_burst(rng, 0.008, 1500.0, 4200.0, 0.0022, 0.0002)), 0.0, 0.80)
    m = n_(dur_sh)
    tm = tgrid(m)
    sh = bp(rng.standard_normal(m + 512), 2100.0, 6200.0, 3)[512:]
    put(out, pk(end_fade(sh * smoothstep(tm / 0.0015) * np.exp(-tm / 0.020), 0.006)), 0.0015, 0.85)
    dur_v = 0.040
    n = n_(dur_v)
    track = _formant_track(n, [(520.0, 0), (1600.0, 0), (2500.0, 0), (3350.0, 0)], LMP_VOWEL_A,
                           [(650.0, 0), (1250.0, 0), (2450.0, 0), (3350.0, 0)], 0.012, 0.012, dur_v)
    v = pk(_voiced(rng, dur_v, f0 * 1.03, f0 * 0.95, track, 1.0, att=0.006, rel=0.012, breath=0.20, oq=0.70, skew=0.62,
                   jitter=0.010, shimmer=0.05, tilt=tilt, phase0=0.45))
    put(out, v, 0.028, gain_v)
    return out


def snd_lmp_name_voice() -> np.ndarray:
    """"Lamplighter." - espeak-ng stem (en-us+m3, slow) through the lantern treatment; calm."""
    return _lmp_speech("lamplighter", "lmp_name_voice", 1.10, -16.0, tail=0.15)


def snd_lmp_barrage_voice() -> np.ndarray:
    """30 dry "KSHA" syllables on the exact 100 ms grid (same contract as the other three
    barrage cries): friction first, a little voice after, rising ~4 semitones and ~6 dB,
    with a flint tick (click + sparks) on every beat."""
    rng = _rng("lmp_barrage_voice")
    n = n_(3.05)
    dry = np.zeros(n)
    ticks = np.zeros(n)
    for k in range(BARRAGE_COUNT):
        v = k / (BARRAGE_COUNT - 1)
        t0 = BARRAGE_T0 + k * BARRAGE_STEP                     # exact: no timing jitter
        semis = 4.0 * v + rng.normal(0.0, 0.30)
        gain = db(-6.0 + 6.0 * v ** 0.8 + rng.normal(0.0, 0.6))
        syl = syl_ksha(rng, 132.0 * 2.0 ** (semis / 12.0), gain_v=0.50 + 0.15 * v + rng.normal(0.0, 0.03),
                       dur_sh=0.046 + rng.uniform(-0.005, 0.005), tilt=2300.0 + 1500.0 * v)
        put(dry, syl, t0, gain)
        put(ticks, flint_tick(rng, rate=0.95 + 0.15 * v), t0, 0.26 * db(-3.0 + 3.0 * v))
    y = lantern_fx(dry, "lmp_barrage_voice", hollow=0.35, hiss=0.0, room_db=-24.0, rt60=0.18, tail=0.0)
    y = pk(y[:n]) + ticks
    return finalize(y, 3.05, -16.0, 0.003, 0.040)


def snd_lmp_barrage_end_voice() -> np.ndarray:
    """The finisher: a sharp exhale "HAH" (mostly breath, a short falling /a/) and, right
    behind it, a flare of flame that roars up and dies within a third of a second."""
    rng = _rng("lmp_barrage_end_voice")
    h, dur_v = 0.030, 0.120
    syl = np.zeros(n_(0.010 + h + dur_v + 0.060))
    n = n_(dur_v)
    t = tgrid(n) / dur_v
    track = _formant_track(n, [(620.0, 0), (1220.0, 0), (2450.0, 0), (3350.0, 0)], LMP_VOWEL_A,
                           [(600.0, 0), (1200.0, 0), (2450.0, 0), (3350.0, 0)], 0.020, 0.030, dur_v)
    v = pk(_voiced(rng, dur_v, 158.0 - 34.0 * t, None, track, 1.0, att=0.006, rel=0.030, breath=0.22, oq=0.70, skew=0.62,
                   jitter=0.012, shimmer=0.06, tilt=3000.0, phase0=0.45))
    put(syl, v * (1.0 - 0.5 * t), 0.010 + h - 0.006, 0.80)
    put(syl, pk(_aspiration(rng, h + dur_v + 0.050, LMP_VOWEL_A, 1.0, att=0.12, hp_cut=800.0)), 0.010, 0.75)
    y = lantern_fx(syl, "lmp_barrage_end_voice", hiss=0.0, room_db=-20.0, rt60=0.30, tail=0.40)
    out = np.zeros(n_(0.60))
    put(out, pk(y), 0.0, 1.0)
    m = n_(0.50)
    tm = tgrid(m)
    flare = flame_noise(rng, m, lambda tt: 500.0 + 1600.0 * np.exp(-np.maximum(tt, 0.0) / 0.10), 0.9, 30.0, 0.55)
    put(out, pk(end_fade(flare * smoothstep(tm / 0.045) * np.exp(-tm / 0.095), 0.05)), 0.060, 0.80)
    put(out, 0.25 * pk(_sparks(rng, m, 0.02 + rng.exponential(0.09, 16), decay=0.15)), 0.070)
    return finalize(out, 0.60, -15.5, 0.003, 0.060)


def snd_lmp_plant() -> np.ndarray:
    """Arming a charge: a soft fingertip tap, a tiny fizz that catches and grows for 0.15 s,
    then a quiet brass latch click at 0.24 s."""
    rng = _rng("lmp_plant")
    out = np.zeros(n_(0.35))
    put(out, pk(lp(noise_burst(rng, 0.030, 500.0, 2600.0, 0.006, 0.001), 3000.0, 2)), PRE, 0.45)
    m = n_(0.21)
    tm = tgrid(m)
    fizz = flame_noise(rng, m, 6500.0, 0.5, 90.0, 0.8, nfft=256)
    put(out, pk(end_fade(fizz * smoothstep(tm / 0.16) ** 1.5 * (1.0 - smoothstep((tm - 0.17) / 0.04)), 0.01)), 0.035, 0.40)
    put(out, 0.22 * pk(_sparks(rng, m, 0.04 + 0.16 * rng.uniform(0.0, 1.0, 9) ** 0.6, decay=1e9)), 0.035)
    put(out, brass_click(rng, rate=0.85, ring=0.8), 0.240, 0.75)
    return finalize(out, 0.35, -23.0, 0.003, 0.040)


def snd_lmp_pinch() -> np.ndarray:
    """The detonation gesture: a crisp dry "t-k" (two clicks 11 ms apart, the first at
    4 ms), then the hiss of a snuffed wick sinking from 7 to 3.5 kHz over 0.25 s."""
    rng = _rng("lmp_pinch")
    out = np.zeros(n_(0.35))
    put(out, pk(noise_burst(rng, 0.005, 3200.0, 12000.0, 0.0008, 0.0001, order=3)), PRE, 1.00)
    k = pk(noise_burst(rng, 0.012, 1300.0, 4200.0, 0.0022, 0.0002)) + 0.5 * modal(n_(0.012), [1750.0, 2600.0], [1.0, 0.6], [0.003, 0.002], rng, 0.0002)
    put(out, pk(k), PRE + 0.011, 0.85)
    m = n_(0.30)
    tm = tgrid(m)
    hiss = shaped_noise(rng, m, lambda tt, f: logband(f, 7000.0 * 0.5 ** np.clip(tt / 0.25, 0.0, 1.0), 0.45), nfft=256)
    put(out, pk(end_fade(hiss * smoothstep(tm / 0.012) * np.exp(-tm / 0.075), 0.03)), PRE + 0.024, 0.30)
    return finalize(out, 0.35, -19.5, 0.003, 0.040)


def _lmp_boom(rng: np.random.Generator, out: np.ndarray, wet: np.ndarray, t0: float, size: float = 1.0, crack: float = 1.0) -> None:
    """Explosion core shared by the fire blasts: crack, saturated boom, mid body, noise slam."""
    put(out, sat(thump(0.60 * size, 125.0 / size, 45.0 / size, 0.050 * size, 0.130 * size, 0.0010), 3.0), t0, 0.40)
    put(out, sat(thump(0.35 * size, 400.0 / size, 135.0 / size, 0.024 * size, 0.060 * size, 0.0006), 1.6), t0, 0.60)
    put(wet, pk(noise_burst(rng, 0.30 * size, 200.0, 1300.0 / size ** 0.5, 0.060 * size, 0.0005)), t0, 1.10)
    put(wet, pk(noise_burst(rng, 0.030, 1000.0, 9000.0, 0.0050, 0.0002, order=3)), t0, 1.10 * crack)
    put(wet, pk(noise_burst(rng, 0.004, 3000.0, 14000.0, 0.0007, 0.0001, order=3)), t0, 0.60 * crack)


def snd_lmp_charge_blast() -> np.ndarray:
    """A planted charge going off: a tight crack-boom (crack, saturated 125 -> 45 Hz boom,
    400 -> 135 Hz body, 200-1300 Hz slam), a 0.3 s flame roar, sparks and falling debris."""
    rng = _rng("lmp_charge_blast")
    n = n_(1.30)
    out = np.zeros(n)
    wet = np.zeros(n)
    T = 0.005
    _lmp_boom(rng, out, wet, T)
    m = n_(0.80)
    tm = tgrid(m)
    roar = flame_noise(rng, m, lambda tt: 380.0 + 1500.0 * np.exp(-np.maximum(tt, 0.0) / 0.16), 1.0, 28.0, 0.55)
    put(wet, pk(end_fade(roar * smoothstep(tm / 0.015) * np.exp(-tm / 0.17), 0.08)), T + 0.010, 0.75)
    put(wet, 0.30 * pk(_sparks(rng, n_(1.0), 0.03 + rng.exponential(0.20, 40), decay=0.30)), T)
    put(wet, 0.60 * pk(_grains(rng, n_(1.1), 0.08 + rng.exponential(0.30, 46), 500.0, 4000.0, 0.60)), T)
    wet = reverb(wet, room_ir("lmp_street", 0.55, 0.012, 200.0, 7000.0, 0.5, 8), -11.0)
    out += wet[:n]
    return finalize(sat(pk(out), 2.1), 1.30, -13.2, 0.003, 0.200)


def snd_lmp_moth_voice() -> np.ndarray:
    """"To the flame." as said by the little clockwork moth: the same stem, band-limited to
    0.9-4.5 kHz (tinny), fluttered by a 36 Hz wing-beat gate, with a faint gear tick train."""
    rng = _rng("lmp_moth_voice")
    x, sr = _lmp_stem("to_the_flame")
    g = math.gcd(SR, sr)
    y = np.concatenate([np.zeros(n_(0.004)), signal.resample_poly(x, SR // g, sr // g)])
    y = lantern_fx(y, "lmp_moth_voice", hollow=0.25, glass=0.15, hiss=0.0, room_db=-30.0, rt60=0.15, tail=0.08)
    y = pk(lp(hp(y, 900.0, 2), 4500.0, 2))
    n = len(y)
    t = tgrid(n)
    y *= 1.0 - 0.38 * (0.5 + 0.5 * np.sign(np.sin(2.0 * np.pi * 36.0 * t)) * smoothstep(np.abs(np.sin(2.0 * np.pi * 36.0 * t)) / 0.35))
    env = lp(np.abs(y), 20.0, 2)
    gears = np.zeros(n)
    for tk in np.arange(0.010, n / SR - 0.03, 1.0 / 36.0):
        put(gears, clock_tick(rng, rate=1.7, bright=0.8, drop=0.0), tk, 1.0)
    y += 0.07 * pk(gears) * (0.3 + pk(env))
    return finalize(y, min(1.20, n / SR), -17.0, 0.003, 0.050)


def snd_lmp_moth_release() -> np.ndarray:
    """A lantern door clicking open (latch, then the door stop) and stiff wings taking off:
    13 papery wing beats that speed up (24 -> 40 per second), rise and thin out."""
    rng = _rng("lmp_moth_release")
    out = np.zeros(n_(0.50))
    put(out, brass_click(rng, rate=1.0), PRE, 0.85)
    put(out, brass_click(rng, rate=0.72, ring=1.3), 0.060, 0.60)
    tk, k = 0.110, 0
    while tk < 0.46:
        v = (tk - 0.11) / 0.35
        f = 1700.0 + 2600.0 * v
        beat = noise_burst(rng, 0.016, f, f * 3.2, 0.0045, 0.0015) * (1.0 if k % 2 == 0 else 0.7)
        put(out, pk(beat), tk, 0.55 * (1.0 - 0.75 * v))
        put(out, clock_tick(rng, rate=1.5 + 0.6 * v, bright=0.7, drop=0.0), tk - 0.0055 / (1.5 + 0.6 * v), 0.16 * (1.0 - 0.7 * v))
        tk += 1.0 / (24.0 + 16.0 * v)
        k += 1
    return finalize(out, 0.50, -20.0, 0.003, 0.040)


def _lmp_moth_tick(tag: str, rate: float) -> np.ndarray:
    rng = _rng(tag)
    out = np.zeros(n_(0.18))
    for i, a in enumerate((0.55, 1.0, 0.7, 0.4)):                       # four wing flicks 13 ms apart
        f = 1500.0 * rate * (1.0 + 0.12 * i)
        put(out, pk(noise_burst(rng, 0.010, f, f * 3.0, 0.0028, 0.0008)), PRE + 0.013 * i, 0.50 * a)
    put(out, lp(clock_tick(rng, rate=0.80 * rate, bright=0.5, drop=0.0), 5500.0, 2), PRE + 0.013 - 0.0055 / (0.80 * rate), 0.85)
    put(out, modal(n_(0.10), [640.0 * rate, 905.0 * rate], [1.0, 0.6], [0.022, 0.016], rng, 0.0008), PRE + 0.013, 0.12)   # a dark little knock
    return finalize(out, 0.18, -24.0, 0.003, 0.040)


def snd_lmp_moth_tick1() -> np.ndarray:
    """One clockwork wing-flutter tick: four dry wing flicks 13 ms apart around a muted
    gear tick, with a faint dark knock (640 / 905 Hz) under it."""
    return _lmp_moth_tick("lmp_moth_tick1", 1.00)


def snd_lmp_moth_tick2() -> np.ndarray:
    """Variant, about a tone lower."""
    return _lmp_moth_tick("lmp_moth_tick2", 0.89)


def snd_lmp_moth_blast() -> np.ndarray:
    """The moth's charge: a firecracker - a hard, bright pop on a small, high boom (the
    blast core at 0.55 size), then a spray of ~70 sparks and a short fizz."""
    rng = _rng("lmp_moth_blast")
    n = n_(0.80)
    out = np.zeros(n)
    wet = np.zeros(n)
    T = 0.005
    _lmp_boom(rng, out, wet, T, size=0.55, crack=1.3)
    put(wet, 0.75 * pk(_sparks(rng, n_(0.70), 0.012 + rng.exponential(0.13, 70), decay=0.32)), T)
    m = n_(0.45)
    tm = tgrid(m)
    fizz = flame_noise(rng, m, 5500.0, 0.6, 80.0, 0.8, nfft=256)
    put(wet, pk(end_fade(fizz * smoothstep(tm / 0.01) * np.exp(-tm / 0.11), 0.05)), T + 0.015, 0.30)
    wet = reverb(wet, room_ir("lmp_street", 0.55, 0.012, 200.0, 7000.0, 0.5, 8), -15.0)
    out += wet[:n]
    return finalize(sat(pk(out), 1.7), 0.80, -14.8, 0.003, 0.100)


def snd_lmp_bubble_fire() -> np.ndarray:
    """A soft breath across glass ("fffh", a noise band coloured by two glass resonances)
    and, at 0.30 s, the small wet pop of a bubble closing (a sine chirping 520 -> 1500 Hz)."""
    rng = _rng("lmp_bubble_fire")
    n = n_(0.45)
    t = tgrid(n)
    breath = shaped_noise(rng, n, lambda tt, f: logband(f, 2600.0, 0.9))
    breath = breath + 1.4 * resonator(breath, 1240.0, 90.0) * 0.1 + 1.0 * resonator(breath, 2780.0, 140.0) * 0.1
    out = pk(breath * smoothstep(t / 0.09) * (1.0 - smoothstep((t - 0.20) / 0.16))) * 0.70
    m = n_(0.070)
    tm = tgrid(m)
    pop = np.sin(phase_of(520.0 * (1500.0 / 520.0) ** np.clip(tm / 0.035, 0.0, 1.0))) * env_exp(m, 0.014, 0.002)
    put(out, pk(pop), 0.300, 0.55)
    put(out, pk(noise_burst(rng, 0.012, 1500.0, 6000.0, 0.002, 0.0005)), 0.300, 0.12)
    return finalize(out, 0.45, -23.0, 0.004, 0.050)


def snd_lmp_bubble_blast() -> np.ndarray:
    """A pressure pop, not fire: air rushing INWARD for 0.19 s (a band sinking 3.2 kHz ->
    450 Hz, swelling), then at 0.20 s a hollow thump (320 -> 150 Hz, a jar-like 330 / 495 Hz
    ring, a low-passed puff) and a breath of air escaping."""
    rng = _rng("lmp_bubble_blast")
    n = n_(0.90)
    out = np.zeros(n)
    TP = 0.200
    m = n_(TP + 0.02)
    tm = tgrid(m)
    suck = shaped_noise(rng, m, lambda tt, f: logband(f, 3200.0 * (450.0 / 3200.0) ** (np.clip(tt / TP, 0.0, 1.0) ** 1.3), 0.55), nfft=256)
    put(out, pk(suck * (0.05 + 0.95 * np.clip(tm / TP, 0.0, 1.0) ** 2.4) * smoothstep(tm / 0.02) * (1.0 - smoothstep((tm - TP + 0.012) / 0.012))), 0.0, 0.50)
    put(out, thump(0.30, 320.0, 150.0, 0.030, 0.060, 0.0015), TP, 0.95)
    put(out, sat(thump(0.35, 150.0, 60.0, 0.040, 0.080, 0.002), 2.0), TP, 0.30)
    put(out, modal(n_(0.45), [330.0, 495.0, 742.0, 1100.0], [1.0, 0.7, 0.35, 0.15], [0.085, 0.065, 0.040, 0.025], rng, 0.002), TP, 0.50)
    put(out, pk(lp(noise_burst(rng, 0.20, 200.0, 1600.0, 0.035, 0.002), 1800.0, 2)), TP, 0.80)
    w = n_(0.60)
    tw = tgrid(w)
    air = shaped_noise(rng, w, lambda tt, f: logband(f, 1100.0 + 1400.0 * np.clip(tt / 0.3, 0.0, 1.0), 0.8))
    put(out, pk(end_fade(air * smoothstep(tw / 0.03) * np.exp(-tw / 0.16), 0.08)), TP + 0.02, 0.38)
    y = reverb(out, room_ir("lmp_jar", 0.35, 0.008, 250.0, 5000.0, 0.5), -14.0)
    return finalize(sat(pk(y), 1.4), 0.90, -15.0, 0.004, 0.120)


def snd_lmp_hide() -> np.ndarray:
    """The flame hiding inside a host: an inward rush (a band sinking 2.6 kHz -> 500 Hz while
    it swells) cut off by a muffled lantern-door clunk at 0.60 s, then a heartbeat-like
    double pulse (0.68 / 0.82 s) fading away."""
    rng = _rng("lmp_hide")
    n = n_(0.90)
    out = np.zeros(n)
    TC = LMP_HIDE_CLUNK
    m = n_(TC + 0.03)
    tm = tgrid(m)
    rush = shaped_noise(rng, m, lambda tt, f: logband(f, 2600.0 * (500.0 / 2600.0) ** (np.clip(tt / TC, 0.0, 1.0) ** 1.2), 0.60))
    put(out, pk(rush * (0.06 + 0.94 * np.clip(tm / TC, 0.0, 1.0) ** 2.0) * smoothstep(tm / 0.03) * (1.0 - smoothstep((tm - TC + 0.010) / 0.020))), 0.0, 0.60)
    clunk = lp(brass_click(rng, rate=0.30, ring=1.2), 1600.0, 2)
    put(out, pk(clunk), TC, 0.85)
    put(out, thump(0.10, 360.0, 170.0, 0.014, 0.024, 0.0008), TC, 0.70)
    for tb, a in ((0.680, 0.55), (0.820, 0.40)):
        put(out, thump(0.12, 300.0, 140.0, 0.020, 0.030, 0.003), tb, a)
        put(out, sat(thump(0.14, 130.0, 60.0, 0.025, 0.040, 0.004), 2.0), tb, 0.35 * a)
        put(out, pk(lp(noise_burst(rng, 0.05, 250.0, 900.0, 0.012, 0.003), 1000.0, 2)), tb, 0.6 * a)
    return finalize(out, 0.90, -19.5, 0.004, 0.060)


def snd_lmp_trigger_voice() -> np.ndarray:
    """"Last light!" - the one line said with force: same stem voice, more drive, more of the
    lantern body, a longer room than its other lines."""
    return _lmp_speech("last_light", "lmp_trigger_voice", 1.10, -14.5, hollow=0.55, drive=1.7, hiss=0.05, room_db=-17.0,
                       rt60=0.35, tail=0.18)


def snd_lmp_trigger_blast() -> np.ndarray:
    """The ultimate going off: the blast core (larger), a long flame roar, the lantern body
    ringing like a brass bell (E4, ten beating partials), and a whine that climbs from
    500 Hz to 3.4 kHz between 0.35 s and the end of the file, where the rewind takes over."""
    rng = _rng("lmp_trigger_blast")
    n = n_(1.50)
    t = tgrid(n)
    out = np.zeros(n)
    wet = np.zeros(n)
    T = 0.005
    _lmp_boom(rng, out, wet, T, size=1.25)
    m = n_(0.90)
    tm = tgrid(m)
    roar = flame_noise(rng, m, lambda tt: 350.0 + 1400.0 * np.exp(-np.maximum(tt, 0.0) / 0.20), 1.0, 26.0, 0.55)
    put(wet, pk(end_fade(roar * smoothstep(tm / 0.015) * np.exp(-tm / 0.22), 0.08)), T + 0.010, 0.70)
    bell = modal(n_(1.40), [p[0] for p in LMP_BELL], [p[1] for p in LMP_BELL], [p[2] for p in LMP_BELL], rng, attack=0.0005,
                 twin=0.005, twin_amp=0.6)
    put(wet, pk(bell), T, 0.70)
    put(wet, 0.25 * pk(_sparks(rng, n_(1.0), 0.03 + rng.exponential(0.22, 40), decay=0.30)), T)
    wet = reverb(wet, room_ir("lmp_street", 0.55, 0.012, 200.0, 7000.0, 0.5, 8), -11.0)
    out = pk(out + wet[:n])
    u = np.clip((t - 0.35) / 1.13, 0.0, 1.0)
    ph = phase_of(500.0 * 6.8 ** (u ** 1.5))
    whine = (np.sin(ph) + 0.8 * np.sin(1.011 * ph + 1.0) + 0.3 * np.sin(2.0 * ph + 0.4)) * u ** 1.6
    out = sat(out, 2.0) + 0.30 * pk(whine)
    return finalize(out, 1.50, -13.6, 0.003, 0.020)


def snd_lmp_rewind() -> np.ndarray:
    """Time running backwards, exactly 1.60 s: eight clock ticks played in REVERSE (each one,
    with its little room, swells up into its click), closer together and higher each time,
    under a reversed whoosh; 10 ms of nothing, then a hard snap at exactly 0.800 s; then two ordinary forward
    ticks at 1.05 and 1.35 s and silence."""
    rng = _rng("lmp_rewind")
    n = n_(1.60)
    out = np.zeros(n)
    TS = LMP_REWIND_SNAP
    ir = room_ir("lmp_rewind", 0.28, 0.004, 400.0, 8000.0, 0.6, 4)
    for i, te in enumerate(LMP_REWIND_TICKS):
        v = i / (len(LMP_REWIND_TICKS) - 1)
        rate = 0.62 + 0.95 * v
        tick = pk(clock_tick(rng, rate=rate, bright=0.9 + 0.3 * v, drop=0.0))
        k0 = n_(0.0055 / rate)                                   # where the click sits in the forward tick
        gap = te - (LMP_REWIND_TICKS[i - 1] if i else -0.05)      # the swell must fit between two clicks
        keep = min(len(tick) + n_(0.16), k0 + n_(0.80 * gap))
        wetk = end_fade(reverb(tick, ir, -5.0)[:keep], min(0.05, 0.4 * gap))
        rev = wetk[::-1]
        put(out, rev, te - (len(wetk) - 1 - k0) / SR, 0.21 * db(-6.0 + 6.0 * v))
    m = n_(TS)
    tm = tgrid(m)
    w = shaped_noise(rng, m, lambda tt, f: logband(f, 450.0 * 4.0 ** (np.clip(tt / TS, 0.0, 1.0) ** 1.5), 0.50))   # stays under the ticks
    wenv = (0.03 + 0.97 * (tm / TS) ** 2.6) * smoothstep(tm / 0.03) * (1.0 - smoothstep((tm - TS + 0.022) / 0.012))
    put(out, pk(w * wenv), 0.0, 0.13)
    out[n_(TS - 0.010):] = 0.0                                   # 10 ms of nothing, then the snap
    out[n_(TS):] = 0.0
    snap = np.zeros(n_(0.20))
    put(snap, pk(noise_burst(rng, 0.006, 2000.0, 14000.0, 0.0010, 0.0001, order=3)), 0.0, 1.00)
    put(snap, stone_clack(rng, rate=1.5, grit=0.5), 0.0, 0.70)
    put(snap, brass_click(rng, rate=0.8, ring=1.5), 0.0, 0.60)
    put(snap, thump(0.09, 420.0, 190.0, 0.012, 0.020, 0.0005), 0.0, 0.55)
    put(out, pk(snap), TS, 1.00)
    for ts, a in zip(LMP_REWIND_SETTLE, (0.36, 0.28)):
        put(out, pk(clock_tick(rng, rate=1.0, bright=1.0, drop=0.25)), ts - 0.0055, a)
    return finalize(out, 1.60, -17.5, 0.004, 0.100)


# ============================================================================= guardian No.005
# VERNAL WARDEN - an original character: a calm, strong keeper of living wood and gold
# leaf, a guardian of spring that wakes life in whatever it touches.
# New code with its own random streams; nothing above is touched.
#
# Fifth voice of the pack: mid-pitched (speech ~135 Hz, cries 140-210 Hz), ROUND and dark -
# its cries are built on /w/ and /o/ (low second formant), the glottal source is soft-edged,
# the top end is rolled off. It is heard through a hollow trunk (four low body resonances
# at 235 / 470 / 820 / 1340 Hz, far lower and warmer than the Lamplighter's lantern) with
# a rustle of leaves under it and a small dark room around it.
# Materials: creaking green wood (stick-slip pulse trains through wood resonances),
# rustling leaves, wooden knocks, marimba-like sap drops, an invented chirp, a heartbeat.

VRN_STEMS = {
    "vernal_warden": (["-v", "en-us+m7", "-s", "135", "-p", "70"], "Vernal Warden."),
    "quickening":    (["-v", "en-us+m7", "-s", "115", "-p", "70"], "Quickening!"),
}
VRN_SCALE = 0.97
VRN_W = [(300.0, 70.0), (640.0, 90.0), (2250.0, 160.0), (3200.0, 230.0)]      # /w/
VRN_O = [(520.0, 80.0), (880.0, 95.0), (2450.0, 160.0), (3250.0, 230.0)]      # /o/
VRN_LIFE_POP = 0.350                                             # the pop of vrn_life (s)
VRN_BLOOM_SPARKLE = 0.500                                        # first sparkle of vrn_bloom (s)
VRN_HEART_LUB = 0.004                                            # lub of vrn_heartbeat (s)
VRN_HEART_DUB = 0.280                                            # dub of vrn_heartbeat (s)
VRN_OVERLOAD_BEAT = 0.800                                        # the first, oversized heartbeat in vrn_overload_hit (s)


def _vrn_stem(name: str) -> Tuple[np.ndarray, int]:
    """Raw espeak-ng rendering of one of the Warden's lines (stem file, else espeak-ng), trimmed."""
    path = os.path.join(HERE, "voice_stems", name + ".wav")
    if os.path.isfile(path):
        x, sr = sf.read(path, dtype="float64", always_2d=False)
    else:
        args, text = VRN_STEMS[name]
        exe = shutil.which("espeak-ng") or "/usr/bin/espeak-ng"
        if not os.path.isfile(exe):
            raise RuntimeError("voice stem %s is missing and espeak-ng is not installed" % path)
        with tempfile.TemporaryDirectory() as tmp:
            wav = os.path.join(tmp, name + ".wav")
            subprocess.run([exe, *args, "-w", wav, text], check=True, capture_output=True)
            x, sr = sf.read(wav, dtype="float64", always_2d=False)
    if x.ndim > 1:
        x = x.mean(axis=1)
    x = x / np.max(np.abs(x))
    loud = np.flatnonzero(np.abs(x) > 0.02)
    return x[max(0, int(loud[0]) - int(0.006 * sr)): min(len(x), int(loud[-1]) + int(0.03 * sr))], int(sr)


@lru_cache(maxsize=None)
def _trunk_ir() -> np.ndarray:
    """Impulse response of a hollow trunk: four low, short body resonances."""
    n = n_(0.090)
    t = tgrid(n)
    ir = np.zeros(n)
    for f, a, tau in ((235.0, 1.0, 0.012), (470.0, 0.8, 0.010), (820.0, 0.6, 0.008), (1340.0, 0.35, 0.006)):
        ir += a * np.exp(-t / tau) * np.sin(2.0 * np.pi * f * t)
    ir = end_fade(ir, 0.015)
    ir /= np.sqrt(np.sum(ir ** 2))
    ir.setflags(write=False)
    return ir


def leaf_rustle(rng: np.random.Generator, n: int, fc, width: float = 0.6, density: float = 240.0, nfft: int = 256) -> np.ndarray:
    """Leaves: a noise band (centre fc: Hz or a function of time) broken into many tiny,
    irregular crinkles (`density` per second)."""
    band = (lambda tt, f: logband(f, fc(tt), width)) if callable(fc) else (lambda tt, f: logband(f, fc, width))
    y = shaped_noise(rng, n, band, nfft=nfft)
    imp = (rng.uniform(size=n + 512) < density / SR) * rng.uniform(0.3, 1.0, n + 512)
    env = lp(imp, 45.0, 1)[512:]
    return y * (0.12 + 0.88 * env / (np.max(env) + 1e-12))


def wood_creak(rng: np.random.Generator, dur: float, r0: float, r1: float, p0: float = 1.0, p1: float = 1.0,
               curve: float = 1.0, jitter: float = 0.35) -> np.ndarray:
    """Green wood creaking: a stick-slip pulse train whose rate runs from r0 to r1 pulses per
    second (irregular, like real fibres letting go) through four wood resonances whose
    pitch runs from p0 to p1."""
    n = n_(dur)
    u = tgrid(n) / dur
    rate = r0 * (r1 / r0) ** (u ** curve)
    wob = lp(rng.standard_normal(n + 512), 25.0, 1)[512:]
    cyc = phase_of(rate) / (2.0 * np.pi) + jitter * wob / (np.std(wob) + 1e-12)
    k = np.floor(cyc).astype(np.int64)
    hits = np.flatnonzero(np.diff(k, prepend=k[0]) > 0)
    src = np.zeros(n)
    src[hits] = rng.uniform(0.45, 1.0, len(hits))
    pitch = p0 * (p1 / p0) ** u
    y = np.zeros(n)
    for f, bw, a in ((620.0, 90.0, 1.0), (1450.0, 150.0, 0.8), (2600.0, 240.0, 0.5), (3900.0, 320.0, 0.3)):
        y += a * pk(hp(resonator(src, f * pitch, bw), 250.0, 2))
    return y


def wood_knock(rng: np.random.Generator, f0: float = 950.0, tau: float = 0.018, click: float = 0.6) -> np.ndarray:
    """A woodblock-like knock: one clear hollow resonance, three weak overtones, a tiny click."""
    fr = f0 * np.array([1.0, 1.92, 2.95, 4.30]) * rng.uniform(0.985, 1.015, 4)
    y = modal(n_(min(0.20, tau * 7.0)), fr, [1.0, 0.35, 0.25, 0.12], tau * np.array([1.0, 0.5, 0.35, 0.25]), rng, attack=0.0002)
    nb = noise_burst(rng, 0.003, 2000.0, 9000.0, 0.0005, 0.0001)
    y[: len(nb)] += click * np.max(np.abs(y)) * pk(nb)
    return pk(y)


def sap_drop(rng: np.random.Generator, f0: float, tau: float = 0.11) -> np.ndarray:
    """A drop of sap on wood: a soft marimba-like note (bar partials 1 : 3.98 : 9.3) that
    starts 3 % sharp and settles within 15 ms - round and woody, nothing like a glass chime."""
    n = n_(min(0.60, tau * 6.0))
    t = tgrid(n)
    warp = phase_of(1.0 + 0.03 * np.exp(-t / 0.006)) / (2.0 * np.pi)
    return modal(n, [f0, 3.98 * f0, 9.3 * f0], [1.0, 0.20, 0.04], [tau, 0.35 * tau, 0.12 * tau], rng, attack=0.002, warp=warp)


def critter_chirp(rng: np.random.Generator, pitch: float = 1.0) -> np.ndarray:
    """An invented little animal call (no real species): a rising "pip" (2.6 -> 4.3 kHz in
    55 ms) and, 30 ms later, a short falling trill (3.9 -> 3.1 kHz, 38 Hz warble)."""
    out = np.zeros(n_(0.22))
    m = n_(0.055)
    tm = tgrid(m)
    ph = phase_of(2600.0 * pitch * (4300.0 / 2600.0) ** (tm / 0.055))
    put(out, (np.sin(ph) + 0.25 * np.sin(2.0 * ph)) * np.sin(np.pi * tm / 0.055) ** 0.7, 0.0, 1.0)
    m = n_(0.110)
    tm = tgrid(m)
    f = 3900.0 * pitch * (3100.0 / 3900.0) ** (tm / 0.110) + 260.0 * np.sin(2.0 * np.pi * 38.0 * tm)
    ph = phase_of(f)
    trill = (np.sin(ph) + 0.2 * np.sin(2.0 * ph)) * (0.55 + 0.45 * np.cos(2.0 * np.pi * 38.0 * tm)) * np.sin(np.pi * tm / 0.110) ** 0.6
    put(out, trill, 0.085, 0.8)
    return pk(out)


def _twig_cracks(rng: np.random.Generator, n: int, times, f_lo: float = 1500.0, f_hi: float = 6000.0, decay: float = 0.08) -> np.ndarray:
    """Small dry cracks (twigs, thorns): 1-2 ms noise ticks, each with a short woody ring."""
    out = np.zeros(n)
    for tg in times:
        fc = float(np.exp(rng.uniform(np.log(f_lo), np.log(f_hi))))
        a = rng.uniform(0.35, 1.0) * math.exp(-max(0.0, tg) / decay)
        put(out, pk(noise_burst(rng, 0.006, fc / 1.5, min(fc * 1.7, 15000.0), rng.uniform(0.0008, 0.0020), 0.0001)), tg, a)
        put(out, wood_knock(rng, fc * 0.55, 0.004, 0.0), tg, 0.5 * a)
    return out


def warden_fx(x: np.ndarray, tag: str, *, wood: float = 0.50, rustle: float = 0.030, drive: float = 1.3,
              room_db: float = -18.0, rt60: float = 0.32, tail: float = 0.20) -> np.ndarray:
    """The Warden's voice treatment: the voice plus itself heard through a hollow trunk, a
    little warmth (drive, low shelf), leaves rustling in time with the speech, a rolled-off
    top, and a small dark room."""
    rng = _rng("vrnfx:" + tag)
    x = pk(hp(x, 90.0, 2))
    n = len(x)
    y = x.copy()
    if wood:
        y += wood * 0.9 * pk(signal.fftconvolve(x, _trunk_ir())[:n])
    y = sat(pk(y), drive)
    if rustle:
        env = lp(np.abs(x), 15.0, 2)
        y += rustle * 4.0 * pk(leaf_rustle(rng, n, 4200.0, 0.55, 260.0)) * (0.20 * float(np.max(env)) + env)
    y = shelf(y, 250.0, 2.0)
    y = peq(y, 1900.0, 1.5, 0.9)
    y = shelf(y, 5500.0, -3.0, high=True)
    y = lp(y, 8500.0, 2)
    out = reverb(y, room_ir("vrn_voice", rt60, 0.010, 200.0, 4500.0, 0.45), room_db)
    return out[: n + n_(tail)]


def _vrn_speech(stem: str, tag: str, max_dur: float, level_db: float, **fx) -> np.ndarray:
    x, sr = _vrn_stem(stem)
    g = math.gcd(SR, sr)
    y = np.concatenate([np.zeros(n_(0.004)), signal.resample_poly(x, SR // g, sr // g)])
    y = warden_fx(y, tag, **fx)
    return finalize(y, min(max_dur, len(y) / SR), level_db, 0.003, 0.070)


def syl_woh(rng: np.random.Generator, f0: float, dur_v: float = 0.048, scale: float = VRN_SCALE, tilt: float = 2400.0,
            rough: float = 0.04) -> np.ndarray:
    """"WOH": voiced from sample 0 - 16 ms of /w/ opening into ~48 ms of round /o/, pitch
    falling slightly. The first glottal closure falls about 1 ms after the start."""
    wdur = 0.016
    dur = wdur + dur_v
    n = n_(dur)
    t = tgrid(n)
    track = [(_glide(n, fw, fo, 0.004, wdur + 0.010), bw) for (fw, _), (fo, bw) in zip(VRN_W, VRN_O)]
    v = pk(_voiced(rng, dur, f0 * 1.02, f0 * 0.96, track, scale, att=0.0008, rel=0.012, breath=0.04, oq=0.58, skew=0.72,
                   jitter=0.008, shimmer=0.04, tilt=tilt, rough=rough, phase0=0.38))
    return v * (0.70 + 0.30 * smoothstep((t - 0.006) / wdur))


def snd_vrn_name_voice() -> np.ndarray:
    """"Vernal Warden." - espeak-ng stem (en-us+m7, f0 ~135 Hz) through the trunk treatment; calm."""
    return _vrn_speech("vernal_warden", "vrn_name_voice", 1.20, -16.0, tail=0.14)


def snd_vrn_barrage_voice() -> np.ndarray:
    """30 round "WOH" syllables on the exact 100 ms grid (same contract as the other four
    barrage cries), rising ~4 semitones and ~6 dB, with a small woodblock knock on every beat."""
    rng = _rng("vrn_barrage_voice")
    n = n_(3.05)
    dry = np.zeros(n)
    knocks = np.zeros(n)
    for k in range(BARRAGE_COUNT):
        v = k / (BARRAGE_COUNT - 1)
        t0 = BARRAGE_T0 + k * BARRAGE_STEP                     # exact: no timing jitter
        semis = 4.0 * v + rng.normal(0.0, 0.30)
        gain = db(-6.0 + 6.0 * v ** 0.8 + rng.normal(0.0, 0.6))
        syl = syl_woh(rng, 140.0 * 2.0 ** (semis / 12.0), dur_v=0.048 + rng.uniform(-0.004, 0.004),
                      scale=VRN_SCALE * (1.0 + rng.normal(0.0, 0.015)), tilt=2100.0 + 1300.0 * v,
                      rough=float(np.clip(0.04 + rng.normal(0.0, 0.02), 0.0, 0.12)))
        put(dry, syl, t0, gain)
        put(knocks, wood_knock(rng, 930.0 * (1.0 + 0.12 * v), 0.016), t0, 0.22 * db(-3.0 + 3.0 * v))
    y = warden_fx(dry, "vrn_barrage_voice", wood=0.40, rustle=0.0, drive=1.6, room_db=-21.0, rt60=0.22, tail=0.0)
    y = pk(y[:n]) + knocks
    return finalize(y, 3.05, -16.0, 0.003, 0.040)


def snd_vrn_barrage_end_voice() -> np.ndarray:
    """The finisher: a full "HOH!" (breath, then 240 ms of /o/ rising to ~210 Hz and falling)
    with wood splitting under it - one crack at 60 ms and a run of splinters after it."""
    rng = _rng("vrn_barrage_end_voice")
    h, dur_v = 0.028, 0.240
    syl = np.zeros(n_(0.010 + h + dur_v + 0.030))
    n = n_(dur_v)
    t = tgrid(n) / dur_v
    track = _formant_track(n, [(460.0, 0), (900.0, 0), (2450.0, 0), (3250.0, 0)], VRN_O,
                           [(430.0, 0), (800.0, 0), (2400.0, 0), (3250.0, 0)], 0.025, 0.050, dur_v)
    f0 = 166.0 + 46.0 * np.exp(-((t - 0.35) / 0.28) ** 2) - 8.0 * t
    v = pk(_voiced(rng, dur_v, f0, None, track, VRN_SCALE, att=0.008, rel=0.025, breath=0.05, oq=0.58, skew=0.72, jitter=0.012,
                   shimmer=0.06, tilt=3000.0, rough=0.10, phase0=0.38))
    put(syl, v * (1.0 - 0.25 * t ** 2), 0.010 + h - 0.006)
    put(syl, pk(_aspiration(rng, h + 0.020, VRN_O, VRN_SCALE, att=0.5, hp_cut=600.0)), 0.010, 0.22)
    y = warden_fx(syl, "vrn_barrage_end_voice", rustle=0.0, drive=1.9, room_db=-14.0, rt60=0.42, tail=0.32)
    out = np.zeros(n_(0.60))
    put(out, pk(y), 0.0, 1.0)
    TC = 0.060
    put(out, pk(noise_burst(rng, 0.020, 900.0, 7000.0, 0.0035, 0.0002, order=3)), TC, 0.70)
    put(out, wood_knock(rng, 520.0, 0.022, 0.3), TC, 0.55)
    gaps = 0.014 * 0.80 ** np.arange(9)
    put(out, 0.50 * pk(_twig_cracks(rng, n_(0.20), np.cumsum(gaps), 1200.0, 4500.0, 0.07)), TC)
    return finalize(out, 0.60, -15.0, 0.003, 0.060)


def snd_vrn_life() -> np.ndarray:
    """Something coming alive: a stretchy creak of fast-growing wood whose pulses and pitch
    both climb, a pop at 0.35 s, leaves settling, and at 0.58 s a small bright chirp."""
    rng = _rng("vrn_life")
    out = np.zeros(n_(0.90))
    TP = VRN_LIFE_POP
    cr = wood_creak(rng, TP - 0.012, 28.0, 150.0, 0.80, 1.55, curve=1.3)
    tc = tgrid(len(cr)) / (TP - 0.012)
    put(out, pk(end_fade(cr * (0.25 + 0.75 * tc ** 1.3) * smoothstep(tc / 0.06), 0.008)), PRE, 0.55)
    m = n_(0.050)
    tm = tgrid(m)
    pop = np.sin(phase_of(380.0 * (1150.0 / 380.0) ** np.clip(tm / 0.016, 0.0, 1.0))) * env_exp(m, 0.011, 0.0006)
    put(out, pk(pop), TP, 0.90)
    put(out, pk(noise_burst(rng, 0.008, 1200.0, 6000.0, 0.0012, 0.0002)), TP, 0.45)
    put(out, thump(0.06, 330.0, 170.0, 0.010, 0.014, 0.0006), TP, 0.45)
    r = n_(0.24)
    tr = tgrid(r)
    put(out, pk(end_fade(leaf_rustle(rng, r, 4000.0, 0.6, 300.0) * np.exp(-tr / 0.07), 0.03)), TP + 0.010, 0.22)
    put(out, critter_chirp(rng), 0.580, 0.42)
    return finalize(out, 0.90, -18.0, 0.003, 0.080)


def snd_vrn_revert() -> np.ndarray:
    """The reverse: a quick inward creak (pulses slowing, pitch sinking, swelling) that stops
    dead, then a stony "clop" at 0.30 s as the creature is a block again."""
    rng = _rng("vrn_revert")
    out = np.zeros(n_(0.50))
    cr = wood_creak(rng, 0.27, 150.0, 34.0, 1.45, 0.80, curve=0.8)
    tc = tgrid(len(cr)) / 0.27
    put(out, pk(end_fade(cr * (0.20 + 0.80 * tc ** 1.6) * smoothstep(tc / 0.06), 0.006)), PRE, 0.55)
    put(out, stone_clack(rng, rate=0.78, grit=0.6), 0.300, 0.95)
    put(out, thump(0.09, 330.0, 160.0, 0.014, 0.022, 0.0006), 0.300, 0.55)
    return finalize(out, 0.50, -19.5, 0.003, 0.050)


def _vrn_bite(tag: str, rate: float) -> np.ndarray:
    rng = _rng(tag)
    out = np.zeros(n_(0.20))
    put(out, wood_knock(rng, 1500.0 * rate, 0.006, 0.9), PRE, 1.00)               # jaws meeting
    put(out, pk(noise_burst(rng, 0.004, 2500.0, 11000.0, 0.0008, 0.0001, order=3)), PRE, 0.70)
    put(out, wood_knock(rng, 1150.0 * rate, 0.005, 0.6), PRE + 0.009, 0.45)
    put(out, thump(0.05, 380.0 * rate, 190.0 * rate, 0.008, 0.012, 0.0005), PRE, 0.40)
    times = 0.014 + np.sort(rng.uniform(0.0, 0.085, 6))
    put(out, 0.45 * pk(_twig_cracks(rng, n_(0.15), times, 1600.0 * rate, 5500.0 * rate, 0.045)), PRE)
    return finalize(out, 0.20, -18.0, 0.003, 0.035)


def snd_vrn_bite1() -> np.ndarray:
    """A small snapping bite: two wooden jaw clicks 9 ms apart with a bright snap, a little
    mid thump, and six twiggy cracks in the next 90 ms."""
    return _vrn_bite("vrn_bite1", 1.00)


def snd_vrn_bite2() -> np.ndarray:
    """Variant: about two semitones lower, different crunch."""
    return _vrn_bite("vrn_bite2", 0.89)


def snd_vrn_grow() -> np.ndarray:
    """A bramble shooting up: four overlapping rising creaks, a rustle whose band climbs
    2.5 -> 6 kHz, and thorny little clicks that get denser."""
    rng = _rng("vrn_grow")
    n = n_(0.70)
    t = tgrid(n)
    out = np.zeros(n)
    for i, (t0, d) in enumerate(((0.0, 0.34), (0.08, 0.36), (0.17, 0.36), (0.27, 0.34))):
        cr = wood_creak(rng, d, 36.0 + 8.0 * i, 170.0 + 20.0 * i, 0.85 + 0.12 * i, 1.55 + 0.15 * i, curve=1.2)
        tc = tgrid(len(cr)) / d
        put(out, pk(end_fade(cr * np.sin(np.pi * tc ** 0.8) ** 0.8, 0.02)), PRE + t0, 0.42)
    rus = leaf_rustle(rng, n, lambda tt: 2500.0 * 2.4 ** np.clip(tt / 0.6, 0.0, 1.0), 0.6, 320.0)
    out += pk(rus * smoothstep(t / 0.10) * (1.0 - smoothstep((t - 0.45) / 0.22))) * 0.30
    times = 0.06 + 0.52 * rng.uniform(0.0, 1.0, 16) ** 0.7
    out += 0.30 * pk(_twig_cracks(rng, n, times, 2500.0, 8000.0, 1e9))
    return finalize(out, 0.70, -18.0, 0.003, 0.060)


def _vrn_snare(tag: str, rate: float) -> np.ndarray:
    rng = _rng(tag)
    out = np.zeros(n_(0.30))
    d = 0.135
    cr = wood_creak(rng, d, 260.0 * rate, 95.0 * rate, 2.3 * rate, 1.9 * rate, curve=0.8, jitter=0.5)
    tc = tgrid(len(cr)) / d
    put(out, pk(end_fade(hp(cr, 1200.0, 2) * smoothstep(tc / 0.08) * (0.5 + 0.5 * tc), 0.004)), PRE, 0.70)
    sc = leaf_rustle(rng, n_(d), 3600.0 * rate, 0.5, 900.0)
    put(out, pk(end_fade(sc * smoothstep(tc / 0.10), 0.004)), PRE, 0.45)
    put(out, wood_knock(rng, 1800.0 * rate, 0.005, 0.8), PRE + d + 0.004, 0.80)   # the tug when it holds
    r = n_(0.12)
    tr = tgrid(r)
    put(out, pk(end_fade(leaf_rustle(rng, r, 4200.0, 0.6, 300.0) * np.exp(-tr / 0.035), 0.02)), PRE + d + 0.012, 0.18)
    return finalize(out, 0.30, -20.5, 0.003, 0.040)


def snd_vrn_snare1() -> np.ndarray:
    """Thorns catching: 135 ms of dry scratch (fast stick-slip pulses through high wood
    resonances plus crinkled noise, slowing as it grips), a small tug click, leaves settling."""
    return _vrn_snare("vrn_snare1", 1.00)


def snd_vrn_snare2() -> np.ndarray:
    """Variant: a little lower and slower."""
    return _vrn_snare("vrn_snare2", 0.88)


def snd_vrn_heal() -> np.ndarray:
    """Lush, gentle healing: a warm wooden hum (G3 / D4 / G4 / D5, beating pairs, swelling),
    a leafy shimmer whose band climbs 2.5 -> 6.5 kHz, and three soft marimba-like sap drops
    (G5, B5, D6 at 0.30 / 0.55 / 0.78 s)."""
    rng = _rng("vrn_heal")
    n = n_(1.10)
    t = tgrid(n)
    hum = np.zeros(n)
    for f, a in ((196.0, 0.8), (293.66, 1.0), (392.0, 0.8), (587.33, 0.35)):
        for det in (-0.8, 0.9):
            hum += a * np.sin(2.0 * np.pi * (f + det) * t + rng.uniform(0.0, 2.0 * np.pi))
    hum = sat(pk(hum), 1.4) * smoothstep(t / 0.35) * (1.0 - smoothstep((t - 0.70) / 0.36)) * (1.0 - 0.10 * np.sin(2.0 * np.pi * 4.0 * t))
    out = pk(hum) * 0.50
    out += 0.25 * pk(signal.fftconvolve(hum, _trunk_ir())[:n])
    rus = leaf_rustle(rng, n, lambda tt: 2500.0 * 2.6 ** np.clip(tt / 1.0, 0.0, 1.0), 0.6, 420.0)
    out += pk(rus * smoothstep(t / 0.30) * (1.0 - smoothstep((t - 0.70) / 0.36))) * 0.16
    for f, td, a in ((783.99, 0.300, 0.34), (987.77, 0.550, 0.30), (1174.66, 0.780, 0.26)):
        put(out, sap_drop(rng, f, 0.10), td, a)
    y = reverb(out, room_ir("vrn_grove", 0.50, 0.012, 250.0, 6000.0, 0.5), -16.0)
    return finalize(y, 1.10, -18.3, 0.004, 0.120)


def snd_vrn_bloom() -> np.ndarray:
    """A big flower opening: a soft unfurling rustle, a flute-like tone gliding up an octave
    (G4 -> G5), and from 0.50 s six tiny high sap-drop pings."""
    rng = _rng("vrn_bloom")
    n = n_(0.80)
    t = tgrid(n)
    rus = leaf_rustle(rng, n, lambda tt: 1800.0 * 2.3 ** np.clip(tt / 0.5, 0.0, 1.0), 0.6, 260.0)
    out = pk(rus * np.sin(np.pi * np.clip(t / 0.62, 0.0, 1.0)) ** 1.5) * 0.50
    ph = phase_of(392.0 * 2.0 ** (smoothstep(t / 0.50)) * (1.0 + 0.004 * np.sin(2.0 * np.pi * 5.5 * t)))
    tone = (np.sin(ph) + 0.30 * np.sin(2.0 * ph + 0.5) + 0.08 * np.sin(3.0 * ph)) * smoothstep(t / 0.20) * np.exp(-np.maximum(t - 0.46, 0.0) / 0.11)
    out += pk(tone) * 0.40
    TS = VRN_BLOOM_SPARKLE
    notes = np.array([2637.0, 3136.0, 3520.0, 3951.1, 4698.6, 5274.0])[rng.permutation(6)]
    for f, dt in zip(notes, (0.0, 0.030, 0.055, 0.085, 0.120, 0.160)):
        put(out, sap_drop(rng, f, 0.035), TS + dt, 0.20)
    return finalize(out, 0.80, -19.5, 0.004, 0.080)


def _vrn_reflect(tag: str, rate: float) -> np.ndarray:
    rng = _rng(tag)
    out = np.zeros(n_(0.30))
    TW = 0.040
    m = n_(TW)
    tm = tgrid(m)
    sw = shaped_noise(rng, m, lambda tt, f: logband(f, 1200.0 * rate * 6.0 ** np.clip(tt / TW, 0.0, 1.0), 0.45), nfft=128)
    put(out, pk(end_fade(sw * (tm / TW) ** 2.0, 0.002)), 0.0, 0.40)                # the whip coming round
    wet = np.zeros(n_(0.25))
    put(wet, pk(noise_burst(rng, 0.006, 2500.0, 14000.0, 0.0008, 0.0001, order=3)), 0.0, 1.00)
    put(wet, pk(noise_burst(rng, 0.030, 900.0 * rate, 5000.0, 0.0060, 0.0002)), 0.0, 0.75)
    put(wet, wood_knock(rng, 1900.0 * rate, 0.008, 0.5), 0.0, 0.55)
    put(wet, thump(0.07, 430.0 * rate, 200.0 * rate, 0.010, 0.018, 0.0005), 0.0, 0.50)
    put(wet, 0.32 * pk(_twig_cracks(rng, n_(0.20), 0.018 + np.sort(rng.uniform(0.0, 0.13, 7)), 2000.0, 7000.0, 0.06)), 0.0)
    wet = reverb(wet, room_ir("vrn_grove", 0.50, 0.012, 250.0, 6000.0, 0.5), -19.0)
    put(out, wet, TW)
    return finalize(sat(pk(out), 1.3), 0.30, -16.5, 0.003, 0.040)


def snd_vrn_reflect1() -> np.ndarray:
    """The blow thrown back: a 40 ms upward swish, then a whip crack (very bright 6 ms snap,
    a 0.9-5 kHz crack, a woody ring, a mid thump) and a rattle of thorns."""
    return _vrn_reflect("vrn_reflect1", 1.00)


def snd_vrn_reflect2() -> np.ndarray:
    """Variant: about two semitones lower, different rattle."""
    return _vrn_reflect("vrn_reflect2", 0.89)


def snd_vrn_overload_voice() -> np.ndarray:
    """"Quickening!" - the line said with force: louder, more drive, a longer room."""
    return _vrn_speech("quickening", "vrn_overload_voice", 1.10, -14.5, wood=0.45, drive=1.8, rustle=0.04, room_db=-15.0,
                       rt60=0.40, tail=0.20)


def _heart_thump(rng: np.random.Generator, f0: float, f1: float, tau: float, size: float = 1.0) -> np.ndarray:
    """One heart sound for small speakers: a 300-900 Hz body (two thumps 3.5 % apart and 7 ms
    apart, so it beats against itself), a low-passed knock, and only a little real sub."""
    out = np.zeros(n_(0.26 * size))
    put(out, thump(0.22 * size, f0, f1, 0.030 * size, tau * size, 0.002), 0.0, 1.00)
    put(out, thump(0.22 * size, f0 * 1.035, f1 * 1.035, 0.030 * size, tau * size * 1.1, 0.003), 0.007, 0.70)
    put(out, pk(lp(noise_burst(rng, 0.10 * size, 300.0, 900.0, 0.020 * size, 0.0015), 1100.0, 2)), 0.0, 0.55)
    put(out, sat(thump(0.20 * size, 0.36 * f0, 0.30 * f1, 0.030 * size, 0.055 * size, 0.003), 2.0), 0.0, 0.22)
    return out


def snd_vrn_overload_hit() -> np.ndarray:
    """Quickening lands: a heavy open-palm impact (broad slap, 480 -> 210 and 260 -> 110 Hz
    bodies, knock), a rush like blood in the ears that climbs and throbs faster until
    0.78 s, and at 0.80 s the first, oversized heartbeat (lub; dub at 1.03 s)."""
    rng = _rng("vrn_overload_hit")
    n = n_(1.20)
    t = tgrid(n)
    out = np.zeros(n)
    T = 0.005
    put(out, pk(noise_burst(rng, 0.060, 700.0, 5000.0, 0.0090, 0.0006)), T, 0.95)                 # the slap
    put(out, pk(noise_burst(rng, 0.006, 2000.0, 10000.0, 0.0010, 0.0002, order=3)), T, 0.50)
    put(out, thump(0.20, 480.0, 210.0, 0.020, 0.040, 0.0008), T, 0.80)
    put(out, sat(thump(0.30, 260.0, 110.0, 0.035, 0.070, 0.001), 2.0), T, 0.55)
    put(out, sat(thump(0.40, 110.0, 45.0, 0.050, 0.110, 0.002), 2.6), T, 0.28)
    put(out, pk(noise_burst(rng, 0.16, 200.0, 1000.0, 0.035, 0.0006)), T, 0.90)
    TB = VRN_OVERLOAD_BEAT
    u = np.clip((t - 0.10) / (TB - 0.12), 0.0, 1.0)
    rush = shaped_noise(rng, n, lambda tt, f: logband(f, 380.0 * 3.4 ** (np.clip((tt - 0.10) / (TB - 0.12), 0.0, 1.0) ** 1.3), 0.70))
    throb = 0.65 + 0.35 * np.sin(phase_of(5.0 + 9.0 * u ** 1.5))
    renv = u ** 2.0 * (1.0 - smoothstep((t - (TB - 0.035)) / 0.030))
    out += pk(rush * throb * renv) * 0.80
    ring = np.sin(phase_of(5200.0 * 1.25 ** u)) + 0.7 * np.sin(phase_of(5290.0 * 1.25 ** u) + 1.0)
    out += pk(ring * renv) * 0.035
    put(out, pk(_heart_thump(rng, 400.0, 215.0, 0.055, size=1.25)), TB, 0.95)
    put(out, pk(_heart_thump(rng, 500.0, 270.0, 0.040, size=1.0)), TB + 0.230, 0.62)
    return finalize(sat(pk(out), 1.7), 1.20, -14.2, 0.003, 0.080)


def snd_vrn_heartbeat() -> np.ndarray:
    """One heartbeat, exactly 0.80 s, made to be replayed back-to-back: lub at 4 ms, dub at
    0.28 s, each a doubled, slightly detuned 300-900 Hz thump (low-passed at 2.8 kHz so it
    does not tire), plus a faint 6.2 kHz ringing that swells with the lub and is gone, like
    everything else, by 0.74 s."""
    rng = _rng("vrn_heartbeat")
    n = n_(0.80)
    t = tgrid(n)
    beat = np.zeros(n)
    put(beat, pk(_heart_thump(rng, 430.0, 240.0, 0.045)), VRN_HEART_LUB, 1.00)
    put(beat, pk(_heart_thump(rng, 520.0, 290.0, 0.035)), VRN_HEART_DUB, 0.72)
    beat = lp(sat(pk(beat), 1.5), 2800.0, 2)
    ring = np.sin(2.0 * np.pi * 6200.0 * t) + 0.8 * np.sin(2.0 * np.pi * 6337.0 * t + 1.0) + 0.4 * np.sin(2.0 * np.pi * 7930.0 * t + 2.0)
    renv = smoothstep(t / 0.040) * np.exp(-t / 0.17) * (1.0 - smoothstep((t - 0.60) / 0.14))
    y = pk(beat) + 0.030 * pk(ring * renv)
    y *= 1.0 - smoothstep((t - 0.66) / 0.08)                     # nothing is left to be cut off at the loop point
    return finalize(y, 0.80, -15.5, 0.003, 0.020)


# name -> builder, in a fixed order (the order of SOUND_EVENTS)
BUILDERS: Dict[str, Callable[[], np.ndarray]] = {
    "summon": snd_summon, "desummon": snd_desummon, "switch": snd_switch, "deny": snd_deny, "tick": snd_tick,
    "swing1": snd_swing1, "swing2": snd_swing2, "hit1": snd_hit1, "hit2": snd_hit2, "hit3": snd_hit3,
    "cry1": snd_cry1, "cry2": snd_cry2, "heavy_charge": snd_heavy_charge, "heavy_hit": snd_heavy_hit,
    "barrage_voice": snd_barrage_voice, "barrage_end_voice": snd_barrage_end_voice, "lance_fire": snd_lance_fire,
    "lance_hit": snd_lance_hit, "counter_ready": snd_counter_ready, "counter_trigger": snd_counter_trigger,
    "timestop_voice": snd_timestop_voice, "timestop_start": snd_timestop_start,
    "timestop_ambience": snd_timestop_ambience, "timestop_end": snd_timestop_end,
    # guardian No.002, NOON SOVEREIGN
    "sov_barrage_voice": snd_sov_barrage_voice, "sov_barrage_end_voice": snd_sov_barrage_end_voice,
    "sov_kick_swing": snd_sov_kick_swing, "sov_kick_hit": snd_sov_kick_hit, "sov_blade_throw": snd_sov_blade_throw,
    "sov_blade_hit1": snd_sov_blade_hit1, "sov_blade_hit2": snd_sov_blade_hit2,
    "sov_obelisk_voice": snd_sov_obelisk_voice, "sov_obelisk_fall": snd_sov_obelisk_fall,
    "sov_obelisk_impact": snd_sov_obelisk_impact, "sov_timestop_voice": snd_sov_timestop_voice,
    "sov_timestop_start": snd_sov_timestop_start, "sov_timestop_ambience": snd_sov_timestop_ambience,
    "sov_timestop_end_voice": snd_sov_timestop_end_voice, "sov_timestop_end": snd_sov_timestop_end,
    # guardian No.003, DAWN MENDER
    "mnd_barrage_voice": snd_mnd_barrage_voice, "mnd_barrage_end_voice": snd_mnd_barrage_end_voice,
    "mnd_mend": snd_mnd_mend, "mnd_shatter": snd_mnd_shatter, "mnd_restore1": snd_mnd_restore1,
    "mnd_restore2": snd_mnd_restore2, "mnd_rebuild_cast": snd_mnd_rebuild_cast,
    "mnd_recall_throw": snd_mnd_recall_throw, "mnd_recall_hit1": snd_mnd_recall_hit1,
    "mnd_recall_hit2": snd_mnd_recall_hit2, "mnd_cage_voice": snd_mnd_cage_voice,
    "mnd_cage_build": snd_mnd_cage_build, "mnd_cage_break": snd_mnd_cage_break,
    # guardian No.004, DUSK LAMPLIGHTER
    "lmp_name_voice": snd_lmp_name_voice, "lmp_barrage_voice": snd_lmp_barrage_voice,
    "lmp_barrage_end_voice": snd_lmp_barrage_end_voice, "lmp_plant": snd_lmp_plant, "lmp_pinch": snd_lmp_pinch,
    "lmp_charge_blast": snd_lmp_charge_blast, "lmp_moth_voice": snd_lmp_moth_voice,
    "lmp_moth_release": snd_lmp_moth_release, "lmp_moth_tick1": snd_lmp_moth_tick1, "lmp_moth_tick2": snd_lmp_moth_tick2,
    "lmp_moth_blast": snd_lmp_moth_blast, "lmp_bubble_fire": snd_lmp_bubble_fire, "lmp_bubble_blast": snd_lmp_bubble_blast,
    "lmp_hide": snd_lmp_hide, "lmp_trigger_voice": snd_lmp_trigger_voice, "lmp_trigger_blast": snd_lmp_trigger_blast,
    "lmp_rewind": snd_lmp_rewind,
    # guardian No.005, VERNAL WARDEN
    "vrn_name_voice": snd_vrn_name_voice, "vrn_barrage_voice": snd_vrn_barrage_voice,
    "vrn_barrage_end_voice": snd_vrn_barrage_end_voice, "vrn_life": snd_vrn_life, "vrn_revert": snd_vrn_revert,
    "vrn_bite1": snd_vrn_bite1, "vrn_bite2": snd_vrn_bite2, "vrn_grow": snd_vrn_grow, "vrn_snare1": snd_vrn_snare1,
    "vrn_snare2": snd_vrn_snare2, "vrn_heal": snd_vrn_heal, "vrn_bloom": snd_vrn_bloom, "vrn_reflect1": snd_vrn_reflect1,
    "vrn_reflect2": snd_vrn_reflect2, "vrn_overload_voice": snd_vrn_overload_voice,
    "vrn_overload_hit": snd_vrn_overload_hit, "vrn_heartbeat": snd_vrn_heartbeat,
}


# ----------------------------------------------------------------------------- build

def all_basenames() -> List[str]:
    return [b for ev in SOUND_EVENTS.values() for b in ev["files"]]


def render(name: str) -> np.ndarray:
    """Synthesize one sound: mono float64 at 44.1 kHz, already levelled and faded."""
    return BUILDERS[name]()


def render_all() -> Dict[str, np.ndarray]:
    return {name: render(name) for name in all_basenames()}


def pcm_digest(sounds: Dict[str, np.ndarray]) -> str:
    """SHA-256 over all synthesized float arrays (to prove that two runs are identical)."""
    h = hashlib.sha256()
    for name in sorted(sounds):
        h.update(name.encode("utf8"))
        h.update(np.ascontiguousarray(sounds[name], dtype="<f8").tobytes())
    return h.hexdigest()


def write_ogg(path: str, x: np.ndarray) -> float:
    """Encode to OGG Vorbis and read it back. If the decoded peak overshoots (lossy codecs
    do that on transients) the gain is trimmed and the file re-encoded. Returns the gain."""
    limit = db(DECODED_PEAK_LIMIT_DB)
    gain = 1.0
    for _ in range(6):
        sf.write(path, (x * gain).astype(np.float32), SR, format="OGG", subtype="VORBIS",
                 compression_level=VORBIS_COMPRESSION)
        y, sr = sf.read(path, dtype="float64", always_2d=True)
        if sr != SR or y.shape[1] != 1 or y.shape[0] != len(x):
            raise RuntimeError("%s did not round-trip (sr=%s, shape=%s, expected %d samples)" % (path, sr, y.shape, len(x)))
        peak = float(np.max(np.abs(y)))
        if peak <= limit:
            return gain
        gain *= limit / peak * 0.995
    raise RuntimeError("could not bring the decoded peak of %s below %.1f dBFS" % (path, DECODED_PEAK_LIMIT_DB))


def build(out_dir: str) -> dict:
    """Synthesize every sound and write <out_dir>/<basename>.ogg. Returns SOUND_EVENTS."""
    os.makedirs(out_dir, exist_ok=True)
    missing = [b for b in all_basenames() if b not in BUILDERS]
    if missing:
        raise RuntimeError("no builder for: %s" % ", ".join(missing))
    for name in all_basenames():
        write_ogg(os.path.join(out_dir, name + ".ogg"), render(name))
    return SOUND_EVENTS


def main(argv: Sequence[str]) -> int:
    if len(argv) != 2 or argv[1].startswith("-"):
        print(__doc__.strip().splitlines()[0])
        print("usage: python3 tools/sounds.py <out_dir>")
        return 2
    out_dir = argv[1]
    os.makedirs(out_dir, exist_ok=True)
    sounds = render_all()
    total = 0
    for name, x in sounds.items():
        path = os.path.join(out_dir, name + ".ogg")
        gain = write_ogg(path, x)
        size = os.path.getsize(path)
        total += size
        print("%-20s %6.3f s  peak %6.2f dBFS  active rms %6.2f dBFS  %7d bytes%s" % (
            name + ".ogg", len(x) / SR, 20.0 * math.log10(np.max(np.abs(x)) * gain), active_rms_db(x * gain), size,
            "" if gain == 1.0 else "  (trimmed %.2f dB after decode check)" % (20.0 * math.log10(gain))))
    print("%d files, %d bytes, pcm sha256 %s" % (len(sounds), total, pcm_digest(sounds)))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
