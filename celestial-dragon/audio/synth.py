"""
synth.py -- DSP building blocks for the procedural soundtrack.

Everything is plain numpy / scipy, deterministic (explicit seeds), and
vectorised where possible.  Conventions:

* sample rate SR = 48 kHz, float64 signals
* mono signal  -> shape (n,)
* stereo signal -> shape (2, n)
* times are in seconds, frequencies in Hz
"""
from __future__ import annotations

import math
import re

import numpy as np
from numpy.lib.stride_tricks import sliding_window_view
from scipy import signal
from scipy.interpolate import CubicSpline
from scipy.ndimage import minimum_filter1d

SR = 48000
TWO_PI = 2.0 * np.pi


# --------------------------------------------------------------------------
# basic helpers
# --------------------------------------------------------------------------
def ns(sec: float) -> int:
    """Seconds -> whole samples."""
    return int(round(sec * SR))


def tvec(n: int) -> np.ndarray:
    """Time axis (seconds) of n samples."""
    return np.arange(n) / SR


def rng(seed: int) -> np.random.Generator:
    return np.random.default_rng(seed)


def db(x):
    return 10.0 ** (np.asarray(x, float) / 20.0)


def to_db(x, floor=1e-12):
    return 20.0 * np.log10(np.maximum(np.abs(x), floor))


_NOTE_RE = re.compile(r"^([A-Ga-g])([#b]?)(-?\d)$")
_PC = {"C": 0, "D": 2, "E": 4, "F": 5, "G": 7, "A": 9, "B": 11}


def midi_hz(m: float) -> float:
    return 440.0 * 2.0 ** ((m - 69.0) / 12.0)


def note_midi(name: str) -> int:
    """'D4' -> 62, 'F#5' -> 78, 'Bb2' -> 46."""
    m = _NOTE_RE.match(name.strip())
    if not m:
        raise ValueError(f"bad note name {name!r}")
    letter, acc, octv = m.groups()
    pc = _PC[letter.upper()] + (1 if acc == "#" else -1 if acc == "b" else 0)
    return 12 * (int(octv) + 1) + pc


def hz(name_or_freq) -> float:
    """Note name or a frequency -> frequency in Hz."""
    if isinstance(name_or_freq, str):
        return midi_hz(note_midi(name_or_freq))
    return float(name_or_freq)


# --------------------------------------------------------------------------
# envelopes & control signals
# --------------------------------------------------------------------------
def env_lin(points, n: int) -> np.ndarray:
    """Piecewise-linear envelope through [(t, value), ...] (t in seconds)."""
    ts = np.array([p[0] for p in points], float)
    vs = np.array([p[1] for p in points], float)
    return np.interp(tvec(n), ts, vs)


def env_db(points, n: int) -> np.ndarray:
    """Piecewise envelope interpolated in dB: [(t, dB), ...]."""
    return db(env_lin(points, n))


def env_smooth(points, n: int) -> np.ndarray:
    """Like env_lin, but each segment is a raised-cosine (S-curve) blend."""
    ts = np.array([p[0] for p in points], float)
    vs = np.array([p[1] for p in points], float)
    t = tvec(n)
    idx = np.clip(np.searchsorted(ts, t, side="right") - 1, 0, len(ts) - 2)
    t0, t1 = ts[idx], ts[idx + 1]
    frac = np.clip((t - t0) / np.maximum(t1 - t0, 1e-9), 0.0, 1.0)
    frac = 0.5 - 0.5 * np.cos(np.pi * frac)
    out = vs[idx] + (vs[idx + 1] - vs[idx]) * frac
    out[t < ts[0]] = vs[0]
    out[t >= ts[-1]] = vs[-1]
    return out


def env_adsr(n: int, a: float, d: float, s: float, r: float, hold: float) -> np.ndarray:
    """Attack/decay/sustain/release; `hold` = time at which release starts."""
    pts = [(0.0, 0.0), (a, 1.0), (a + d, s), (max(hold, a + d), s), (max(hold, a + d) + r, 0.0)]
    return env_smooth(pts, n)


def exp_decay(n: int, tau: float) -> np.ndarray:
    return np.exp(-tvec(n) / tau)


def fades(x: np.ndarray, fin: float = 0.004, fout: float = 0.02) -> np.ndarray:
    """Raised-cosine fade-in/out on the last axis (prevents clicks)."""
    x = np.array(x, float, copy=True)
    n = x.shape[-1]
    a, b = min(ns(fin), n // 2), min(ns(fout), n // 2)
    if a > 0:
        x[..., :a] *= 0.5 - 0.5 * np.cos(np.linspace(0, np.pi, a))
    if b > 0:
        x[..., n - b:] *= 0.5 + 0.5 * np.cos(np.linspace(0, np.pi, b))
    return x


def smooth_random(n: int, rate: float, seed: int) -> np.ndarray:
    """Smooth random control signal (cubic spline through random knots placed
    `rate` times per second). Output roughly in [-1, 1]."""
    g = rng(seed)
    nk = int(n / SR * rate) + 5
    knots = g.uniform(-1.0, 1.0, nk)
    tk = (np.arange(nk) - 2) / rate
    return np.clip(CubicSpline(tk, knots)(tvec(n)), -1.3, 1.3)


def random_bumps(n: int, times, amps, widths) -> np.ndarray:
    """Sum of asymmetric (fast-rise / slow-fall) bumps, used for rolling
    thunder or gusts."""
    t = tvec(n)
    out = np.zeros(n)
    for tc, a, w in zip(times, amps, widths):
        rise = np.exp(-0.5 * ((t - tc) / (0.35 * w)) ** 2)
        fall = np.exp(-np.maximum(t - tc, 0.0) / w)
        out += a * np.where(t < tc, rise, fall)
    return out


# --------------------------------------------------------------------------
# noise sources
# --------------------------------------------------------------------------
def white(n: int, seed: int) -> np.ndarray:
    return rng(seed).standard_normal(n)


def colored(n: int, alpha: float, seed: int, fmin: float = 15.0) -> np.ndarray:
    """1/f^alpha noise (alpha=1 pink, 2 brown), unit RMS, via FFT shaping."""
    x = rng(seed).standard_normal(n)
    X = np.fft.rfft(x)
    f = np.fft.rfftfreq(n, 1.0 / SR)
    X *= 1.0 / np.maximum(f, fmin) ** (alpha / 2.0)
    y = np.fft.irfft(X, n)
    return y / (np.std(y) + 1e-12)


def sparse_impulses(n: int, rate, seed: int, amp_sigma: float = 0.6, cap: float = 5.0) -> np.ndarray:
    """Poisson impulse train; `rate` (events/s) may be an array (time-varying).
    Amplitudes are log-normal (lots of small, a few big), capped at `cap`."""
    g = rng(seed)
    rate = np.broadcast_to(np.asarray(rate, float), (n,))
    hit = g.random(n) < rate / SR
    out = np.zeros(n)
    k = int(hit.sum())
    out[hit] = np.minimum(g.lognormal(0.0, amp_sigma, k), cap) * g.choice([-1.0, 1.0], k)
    return out


# --------------------------------------------------------------------------
# oscillators
# --------------------------------------------------------------------------
def phase_cycles(freq, n: int | None = None, phase0: float = 0.0) -> np.ndarray:
    """Instantaneous frequency (Hz, scalar or array) -> running phase in cycles."""
    f = np.asarray(freq, float)
    if f.ndim == 0:
        f = np.full(n, float(f))
    ph = np.cumsum(f) / SR
    return ph - ph[0] + phase0


def osc_sine(freq, n: int | None = None, phase0: float = 0.0) -> np.ndarray:
    return np.sin(TWO_PI * phase_cycles(freq, n, phase0))


def _polyblep(ph: np.ndarray, dt: np.ndarray) -> np.ndarray:
    """PolyBLEP residual for a unit step at phase wrap (vectorised)."""
    c = np.zeros_like(ph)
    m = ph < dt
    t = ph[m] / dt[m]
    c[m] = t + t - t * t - 1.0
    m = ph > 1.0 - dt
    t = (ph[m] - 1.0) / dt[m]
    c[m] = t * t + t + t + 1.0
    return c


def osc_saw(freq, n: int | None = None, phase0: float = 0.0) -> np.ndarray:
    """Band-limited sawtooth (PolyBLEP)."""
    f = np.asarray(freq, float)
    if f.ndim == 0:
        f = np.full(n, float(f))
    ph = phase_cycles(f, None, phase0) % 1.0
    dt = np.clip(f / SR, 1e-6, 0.5)
    return 2.0 * ph - 1.0 - _polyblep(ph, dt)


def osc_pulse(freq, width: float = 0.5, n: int | None = None, phase0: float = 0.0) -> np.ndarray:
    """Band-limited pulse (difference of two PolyBLEP saws)."""
    f = np.asarray(freq, float)
    if f.ndim == 0:
        f = np.full(n, float(f))
    a = osc_saw(f, None, phase0)
    b = osc_saw(f, None, (phase0 + width) % 1.0)
    return 0.5 * (a - b)


def glottal(freq, seed: int, shimmer: float = 0.0, subharm: float = 0.0,
            open_q: float = 0.55, n: int | None = None):
    """Rosenberg glottal-flow *derivative* pulse train driven by an
    instantaneous-frequency array (jitter is applied by the caller through
    `freq`). `shimmer` = random per-cycle amplitude variation, `subharm` =
    period-doubling depth (alternate cycles louder/softer -> f0/2 component,
    the 'growl' of large animals). Returns (signal, cycle_phase)."""
    f = np.asarray(freq, float)
    if f.ndim == 0:
        f = np.full(n, float(f))
    cyc = phase_cycles(f)
    k = np.floor(cyc).astype(np.int64)
    p = cyc - k
    tp, tn = open_q * 0.72, open_q * 0.28
    g = np.where(p < tp, 0.5 * (1.0 - np.cos(np.pi * p / tp)),
                 np.where(p < tp + tn, np.cos(0.5 * np.pi * (p - tp) / tn), 0.0))
    d = np.gradient(g) * SR / np.maximum(f, 1.0) * 0.12
    amps = 1.0 + shimmer * rng(seed).standard_normal(int(k.max()) + 2)
    amps *= 1.0 + subharm * np.where(np.arange(len(amps)) % 2 == 0, 1.0, -1.0)
    d *= np.clip(amps[k], 0.0, None)
    return d, p


# --------------------------------------------------------------------------
# filters
# --------------------------------------------------------------------------
def rbj(kind: str, f0: float, q: float = 0.7071, gain_db: float = 0.0):
    """RBJ audio-EQ-cookbook biquad coefficients (b, a) normalised by a0."""
    f0 = min(max(f0, 5.0), SR * 0.49)
    w0 = TWO_PI * f0 / SR
    cw, sw = math.cos(w0), math.sin(w0)
    alpha = sw / (2.0 * q)
    A = 10.0 ** (gain_db / 40.0)
    if kind == "lowpass":
        b = [(1 - cw) / 2, 1 - cw, (1 - cw) / 2]
        a = [1 + alpha, -2 * cw, 1 - alpha]
    elif kind == "highpass":
        b = [(1 + cw) / 2, -(1 + cw), (1 + cw) / 2]
        a = [1 + alpha, -2 * cw, 1 - alpha]
    elif kind == "bandpass":           # constant 0 dB peak gain
        b = [alpha, 0.0, -alpha]
        a = [1 + alpha, -2 * cw, 1 - alpha]
    elif kind == "notch":
        b = [1.0, -2 * cw, 1.0]
        a = [1 + alpha, -2 * cw, 1 - alpha]
    elif kind == "peak":
        b = [1 + alpha * A, -2 * cw, 1 - alpha * A]
        a = [1 + alpha / A, -2 * cw, 1 - alpha / A]
    elif kind in ("lowshelf", "highshelf"):
        sq = 2.0 * math.sqrt(A) * alpha
        if kind == "lowshelf":
            b = [A * ((A + 1) - (A - 1) * cw + sq), 2 * A * ((A - 1) - (A + 1) * cw),
                 A * ((A + 1) - (A - 1) * cw - sq)]
            a = [(A + 1) + (A - 1) * cw + sq, -2 * ((A - 1) + (A + 1) * cw),
                 (A + 1) + (A - 1) * cw - sq]
        else:
            b = [A * ((A + 1) + (A - 1) * cw + sq), -2 * A * ((A - 1) + (A + 1) * cw),
                 A * ((A + 1) + (A - 1) * cw - sq)]
            a = [(A + 1) - (A - 1) * cw + sq, 2 * ((A - 1) - (A + 1) * cw),
                 (A + 1) - (A - 1) * cw - sq]
    else:
        raise ValueError(kind)
    a0 = a[0]
    return np.array(b) / a0, np.array(a) / a0


def biquad(x, kind, f0, q=0.7071, gain_db=0.0):
    b, a = rbj(kind, f0, q, gain_db)
    return signal.lfilter(b, a, x, axis=-1)


def lowpass(x, fc, order=2):
    sos = signal.butter(order, min(fc, SR * 0.45), "low", fs=SR, output="sos")
    return signal.sosfilt(sos, x, axis=-1)


def highpass(x, fc, order=2):
    sos = signal.butter(order, fc, "high", fs=SR, output="sos")
    return signal.sosfilt(sos, x, axis=-1)


def bandpass(x, lo, hi, order=2):
    sos = signal.butter(order, [lo, min(hi, SR * 0.45)], "band", fs=SR, output="sos")
    return signal.sosfilt(sos, x, axis=-1)


def tv_biquad(x, kind, f0, q=0.7071, gain_db=0.0, block: int = 64):
    """Time-varying biquad: coefficients recomputed every `block` samples
    from the (array) cutoff `f0`, filter state carried across blocks."""
    x = np.asarray(x, float)
    n = x.shape[-1]
    f0 = np.broadcast_to(np.asarray(f0, float), (n,))
    q = np.broadcast_to(np.asarray(q, float), (n,))
    y = np.empty_like(x)
    zi = np.zeros(x.shape[:-1] + (2,))
    for s in range(0, n, block):
        e = min(n, s + block)
        c = (s + e) // 2
        b, a = rbj(kind, float(f0[c]), float(q[c]), gain_db)
        y[..., s:e], zi = signal.lfilter(b, a, x[..., s:e], axis=-1, zi=zi)
    return y


def formant_bank(x, formants, bw_scale=1.0):
    """Parallel band-pass formant filter. formants: [(freq, gain_db, bw), ...]."""
    out = np.zeros_like(x)
    for f, g_db, bw in formants:
        q = f / (bw * bw_scale)
        out += db(g_db) * biquad(x, "bandpass", f, q)
    return out


# --------------------------------------------------------------------------
# STFT-domain (time-varying spectral) processing
# --------------------------------------------------------------------------
def _sqrt_hann(nfft):
    return np.sqrt(0.5 - 0.5 * np.cos(TWO_PI * np.arange(nfft) / nfft))


def stft(x, nfft=2048, hop=512):
    """x (..., n) -> complex frames (..., T, nfft//2+1)."""
    x = np.asarray(x, float)
    pad = [(0, 0)] * (x.ndim - 1) + [(nfft, nfft + hop)]
    xp = np.pad(x, pad)
    fr = sliding_window_view(xp, nfft, axis=-1)[..., ::hop, :]
    return np.fft.rfft(fr * _sqrt_hann(nfft), axis=-1)


def istft(Z, n, nfft=2048, hop=512):
    fr = np.fft.irfft(Z, n=nfft, axis=-1) * _sqrt_hann(nfft)
    T = fr.shape[-2]
    out = np.zeros(fr.shape[:-2] + ((T - 1) * hop + nfft,))
    for k in range(nfft // hop):
        seg = fr[..., k * hop:(k + 1) * hop]
        out[..., k * hop:k * hop + T * hop] += seg.reshape(seg.shape[:-2] + (T * hop,))
    out /= (nfft / hop) / 2.0
    return out[..., nfft:nfft + n]


def stft_axes(n, nfft=2048, hop=512):
    """(frequencies (F,), frame-centre times (T,)) for stft()."""
    T = (n + 2 * nfft + hop - nfft) // hop + 1
    t = (np.arange(T) * hop + nfft / 2 - nfft) / SR
    return np.fft.rfftfreq(nfft, 1.0 / SR), t


def spectral_filter(x, gain_fn, nfft=2048, hop=512):
    """Time-varying filtering: gain_fn(freqs (F,), times (T,)) -> (T, F) gains."""
    x = np.asarray(x, float)
    n = x.shape[-1]
    Z = stft(x, nfft, hop)
    f, t = stft_axes(n, nfft, hop)
    t = t[:Z.shape[-2]]
    Z *= gain_fn(f, t)
    return istft(Z, n, nfft, hop)


def lorentz(f, fc, bw):
    """Resonance-shaped bump (peak 1 at fc, half-power width bw); broadcasts."""
    return 1.0 / (1.0 + ((f - fc) / (0.5 * bw)) ** 2)


def lp_curve(f, fc, order=2):
    """Magnitude of a Butterworth-like low-pass (broadcasts fc against f)."""
    return 1.0 / np.sqrt(1.0 + (f / np.maximum(fc, 1.0)) ** (2 * order))


def hp_curve(f, fc, order=2):
    return 1.0 / np.sqrt(1.0 + (np.maximum(fc, 1.0) / np.maximum(f, 1e-3)) ** (2 * order))


# --------------------------------------------------------------------------
# spatial / effects
# --------------------------------------------------------------------------
def pan(x, p=0.0):
    """Equal-power pan of a mono signal; p in [-1 (L), 1 (R)], scalar or array."""
    th = (np.clip(np.asarray(p, float), -1, 1) + 1.0) * np.pi / 4.0
    return np.stack([x * np.cos(th), x * np.sin(th)])


def pan_stereo(x2, p=0.0):
    """Pan an already-stereo signal: the mid is equal-power panned to p and
    the side is narrowed by up to 70 % (p=0 returns the input unchanged)."""
    if p == 0:
        return x2
    p = float(np.clip(p, -1, 1))
    th = (p + 1.0) * np.pi / 4.0
    m = 0.5 * (x2[0] + x2[1])
    s = 0.5 * (x2[0] - x2[1]) * (1.0 - 0.7 * abs(p))
    return np.stack([m * math.sqrt(2) * math.cos(th) + s, m * math.sqrt(2) * math.sin(th) - s])


def stereo(x):
    x = np.asarray(x, float)
    return x if x.ndim == 2 else pan(x, 0.0)


def width(x2, amount):
    """Mid/side width: 0 = mono, 1 = unchanged, >1 wider."""
    m = 0.5 * (x2[0] + x2[1])
    s = 0.5 * (x2[0] - x2[1]) * amount
    return np.stack([m + s, m - s])


def saturate(x, drive=1.0):
    return np.tanh(drive * x) / math.tanh(drive)


def mod_delay(x, delay_s):
    """Fractional, time-varying delay line (vectorised via interpolation)."""
    n = x.shape[-1]
    idx = np.arange(n) - np.asarray(delay_s) * SR
    return np.interp(idx, np.arange(n), x, left=0.0, right=0.0)


def chorus(x, seed, voices=3, depth=0.004, base=0.012, rate=0.35, mix=0.5):
    """Simple multi-tap chorus for ensemble thickening (mono in, stereo out)."""
    n = len(x)
    out = np.zeros((2, n))
    for v in range(voices):
        lfo = smooth_random(n, rate, seed + v)
        d = base + depth * (0.5 + 0.5 * lfo) * (1 + v * 0.3)
        out += pan(mod_delay(x, d), (v / max(voices - 1, 1)) * 1.6 - 0.8)
    return (1 - mix) * pan(x, 0) + mix * out / math.sqrt(voices)


# --------------------------------------------------------------------------
# reverb: synthetic impulse responses + FFT convolution
# --------------------------------------------------------------------------
def make_ir(length, rt_low, rt_high, seed, predelay=0.02, er_taps=24,
            er_span=0.12, er_gain=0.6, build=0.03, hf_cut=11000.0,
            lf_cut=35.0):
    """Stereo, decorrelated, frequency-dependent-decay reverb impulse response.

    The late tail is Gaussian noise whose decay time varies smoothly with
    frequency (rt_low at 60 Hz ... rt_high at 12 kHz), applied in the STFT
    domain. Early reflections are sparse random taps. Each channel uses its
    own noise -> natural stereo width. Normalised to unit energy."""
    n = ns(length)
    chans = []
    for ch in range(2):
        g = rng(seed * 31 + ch)
        noise = g.standard_normal(n)
        nfft, hop = 1024, 256
        f, t = stft_axes(n, nfft, hop)
        Z = stft(noise, nfft, hop)
        t = np.maximum(t[:Z.shape[0]], 0.0)
        lf = np.clip(np.log(np.maximum(f, 60.0) / 60.0) / np.log(12000.0 / 60.0), 0, 1)
        rt = rt_low * (rt_high / rt_low) ** lf                   # geometric blend
        Z *= np.exp(-6.9078 * t[:, None] / rt[None, :])
        Z *= lp_curve(f, hf_cut, 2) * hp_curve(f, lf_cut, 2)
        late = istft(Z, n, nfft, hop)
        late *= 1.0 - np.exp(-tvec(n) / build)                     # diffusion build-up
        late /= np.sqrt(np.sum(late ** 2)) + 1e-12
        er = np.zeros(n)
        times = np.sort(g.uniform(0.004, er_span, er_taps))
        amps = g.uniform(0.4, 1.0, er_taps) * np.exp(-times / er_span) * g.choice([-1, 1], er_taps)
        er[(times * SR).astype(int)] = amps
        er = lowpass(er, 6500.0, 2)
        er /= np.sqrt(np.sum(er ** 2)) + 1e-12
        ir = late + er_gain * er
        ir = np.concatenate([np.zeros(ns(predelay)), ir])[:n]
        chans.append(ir / np.sqrt(np.sum(ir ** 2)))
    return np.stack(chans)


def convolve_reverb(send2, ir2, cross=0.25):
    """Stereo send (2, n) through stereo IR (2, m); output (2, n).
    Only the active (non-silent) region of the send is convolved."""
    n = send2.shape[-1]
    out = np.zeros_like(send2)
    act = np.flatnonzero(np.any(np.abs(send2) > 1e-9, axis=0))
    if len(act) == 0:
        return out
    s, e = act[0], act[-1] + 1
    xl = (1 - cross) * send2[0, s:e] + cross * send2[1, s:e]
    xr = (1 - cross) * send2[1, s:e] + cross * send2[0, s:e]
    for ch, x in enumerate((xl, xr)):
        y = signal.fftconvolve(x, ir2[ch])
        m = min(len(y), n - s)
        out[ch, s:s + m] = y[:m]
    return out


# --------------------------------------------------------------------------
# dynamics & loudness
# --------------------------------------------------------------------------
def _smooth_gain_db(target_db, frame, attack, release):
    """One-pole attack/release smoothing of a gain-reduction curve (dB, <=0)
    computed at control rate (one value per `frame` samples)."""
    ca = math.exp(-frame / (attack * SR))
    cr = math.exp(-frame / (release * SR))
    out = np.empty_like(target_db)
    y = 0.0
    for i, v in enumerate(target_db):
        c = ca if v < y else cr
        y = c * y + (1.0 - c) * v
        out[i] = y
    return out


def _control_to_audio(ctrl, frame, n):
    centers = np.arange(len(ctrl)) * frame + frame / 2.0
    return np.interp(np.arange(n), centers, ctrl)


def compressor_gain(key, thresh_db, ratio, attack=0.02, release=0.25, knee_db=6.0,
                    max_red_db=24.0, frame=64):
    """Feed-forward compressor gain (linear, per sample) from key signal (..., n)."""
    k = np.asarray(key, float)
    if k.ndim == 2:
        k = np.sqrt(0.5 * (k[0] ** 2 + k[1] ** 2))
    n = k.shape[-1]
    nf = n // frame + 1
    kp = np.pad(k, (0, nf * frame - n))
    lvl = 10 * np.log10(np.mean(kp.reshape(nf, frame) ** 2, axis=1) + 1e-12)
    over = lvl - thresh_db
    # soft knee
    red = np.where(over <= -knee_db / 2, 0.0,
                   np.where(over >= knee_db / 2, over,
                            (over + knee_db / 2) ** 2 / (2 * knee_db)))
    gr = -np.minimum(red * (1.0 - 1.0 / ratio), max_red_db)
    gr = _smooth_gain_db(gr, frame, attack, release)
    return db(_control_to_audio(gr, frame, n))


def true_peak_per_sample(x2, os_factor=4):
    """Approximate inter-sample (true) peak magnitude per original sample."""
    x2 = np.atleast_2d(x2)
    up = signal.resample_poly(x2, os_factor, 1, axis=-1)
    pk = np.abs(up).max(axis=0)
    n = x2.shape[-1]
    pk = pk[: n * os_factor].reshape(n, os_factor).max(axis=1)
    return np.maximum(pk, np.abs(x2).max(axis=0))


def limiter_gain(x2, ceiling_db=-1.2, lookahead=0.006, release=0.12, frame=16):
    """Look-ahead brick-wall limiter gain (true-peak aware). The required gain
    is min-held over the look-ahead window, then smoothed with a window no
    longer than the hold so it never exceeds the requirement; release is a
    one-pole at control rate."""
    n = x2.shape[-1]
    ceil = db(ceiling_db)
    req = np.minimum(1.0, ceil / np.maximum(true_peak_per_sample(x2), 1e-9))
    L = max(ns(lookahead), 2)
    held = minimum_filter1d(req, size=2 * L + 1, mode="nearest")
    w = np.hanning(2 * L + 1)
    g = np.convolve(np.pad(held, L, mode="edge"), w / w.sum(), mode="valid")
    g = np.minimum(g, held)
    # control-rate release (min-hold first so interpolation stays safe)
    g = minimum_filter1d(g, size=2 * frame + 1, mode="nearest")
    nf = n // frame + 1
    gp = np.pad(g, (0, nf * frame - n), mode="edge").reshape(nf, frame).min(axis=1)
    gdb = to_db(gp)
    gdb = _smooth_gain_db(gdb, frame, 1e-5, release)
    gdb = np.minimum(gdb, to_db(gp))
    out = db(_control_to_audio(gdb, frame, n))
    return np.minimum(out, g)


_KW = (
    (np.array([1.53512485958697, -2.69169618940638, 1.19839281085285]),
     np.array([1.0, -1.69065929318241, 0.73248077421585])),
    (np.array([1.0, -2.0, 1.0]),
     np.array([1.0, -1.99004745483398, 0.99007225036621])),
)


def k_weight(x2):
    y = np.atleast_2d(x2)
    for b, a in _KW:
        y = signal.lfilter(b, a, y, axis=-1)
    return y


def loudness_blocks(x2, block=0.4, step=0.1):
    """Per-block loudness (LUFS) of K-weighted signal; returns (times, lufs)."""
    y = k_weight(x2)
    bl, st = ns(block), ns(step)
    ms = np.mean(y ** 2, axis=0) * y.shape[0]   # sum over channels of mean square
    c = np.concatenate([[0.0], np.cumsum(ms)])
    starts = np.arange(0, y.shape[-1] - bl + 1, st)
    e = (c[starts + bl] - c[starts]) / bl
    return (starts + bl / 2) / SR, -0.691 + 10 * np.log10(e + 1e-15)


def lufs_integrated(x2):
    """ITU-R BS.1770-4 integrated loudness (gated)."""
    y = k_weight(x2)
    bl, st = ns(0.4), ns(0.1)
    ms = np.sum(y ** 2, axis=0)
    c = np.concatenate([[0.0], np.cumsum(ms)])
    starts = np.arange(0, y.shape[-1] - bl + 1, st)
    z = (c[starts + bl] - c[starts]) / bl
    lk = -0.691 + 10 * np.log10(z + 1e-15)
    z = z[lk > -70]
    if len(z) == 0:
        return -100.0
    rel = -0.691 + 10 * np.log10(z.mean()) - 10
    lk = -0.691 + 10 * np.log10(z + 1e-15)
    return float(-0.691 + 10 * np.log10(z[lk > rel].mean()))


def smooth_random_at(times, rate: float, seed: int) -> np.ndarray:
    """smooth_random() evaluated at arbitrary times (s), e.g. STFT frame times."""
    times = np.asarray(times, float)
    g = rng(seed)
    t_end = max(float(times.max()), 0.0) + 1.0
    nk = int(t_end * rate) + 5
    knots = g.uniform(-1.0, 1.0, nk)
    tk = (np.arange(nk) - 2) / rate
    return np.clip(CubicSpline(tk, knots)(times), -1.3, 1.3)


def interp_at(times, points):
    """Piecewise-linear automation [(t, v), ...] evaluated at times."""
    return np.interp(times, [p[0] for p in points], [p[1] for p in points])
