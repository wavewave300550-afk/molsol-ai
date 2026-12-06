"""
instruments.py -- synthetic orchestra for the score.

Every instrument returns a numpy signal starting at the note onset (mono (n,)
or stereo (2, n)); the arranger (music.py) places it on a Bus.

  strings_note  : ensemble of detuned PolyBLEP saws, per-voice vibrato and
                  drift, body EQ, low-pass that opens with velocity
  Choir         : per-voice glottal-ish saw sources with vibrato/ensemble
                  detune summed per section, then a parallel formant bank
                  (Csound vowel tables, widened for an ensemble) + breath
  brass_note    : detuned saw stack, pitch scoop, slow attack, envelope-
                  following time-varying low-pass ('blat'), optional growl
  bell          : additive inharmonic partials as beating doublets, each with
                  its own decay (celestial chime); glock for sparkle
  harp          : additive plucked string (pluck-position spectrum)
  taiko/timpani : pitch-swept sine membrane + inharmonic body modes +
                  stick/skin noise transients
  cymbal/gong   : noise + dense inharmonic partials, gong with delayed
                  'bloom' of upper partials
  sub_boom      : pitch-dropping sine with harmonic saturation
"""
from __future__ import annotations

import math

import numpy as np

from synth import (ns, tvec, rng, hz, env_smooth, exp_decay,
                   smooth_random, osc_saw, phase_cycles, white, pan,
                   biquad, lowpass, highpass, bandpass, tv_biquad, formant_bank,
                   saturate)


# --------------------------------------------------------------------------
# helpers
# --------------------------------------------------------------------------
def _vibrato(n, seed, rate=5.4, depth_cents=10.0, delay=0.35, drift_cents=4.0):
    """Frequency multiplier with delayed-onset vibrato and slow random drift."""
    g = rng(seed)
    t = tvec(n)
    r = rate * (1.0 + 0.08 * g.standard_normal())
    onset = np.clip((t - delay) / 0.8, 0.0, 1.0)
    cents = depth_cents * onset * np.sin(2 * np.pi * r * t + g.uniform(0, 6.28))
    cents += drift_cents * smooth_random(n, 0.8, int(g.integers(1 << 30)))
    return 2.0 ** (cents / 1200.0)


def _note_env(n, attack, dur, release, shape="cos"):
    return env_smooth([(0.0, 0.0), (attack, 1.0), (max(dur, attack), 1.0),
                       (max(dur, attack) + release, 0.0)], n)


# --------------------------------------------------------------------------
# strings
# --------------------------------------------------------------------------
def strings_note(pitch, dur, vel=0.8, attack=0.25, release=0.6, voices=6,
                 detune=7.0, bright=0.5, vib=9.0, seed=0, spread=0.7,
                 swell=None, tremolo=0.0):
    """Ensemble string note -> stereo. `swell` optional (t, gain) points for
    dynamics within the note; `tremolo` > 0 adds bowed-tremolo amplitude
    flutter (rate ~ 12 Hz)."""
    f0 = hz(pitch)
    n = ns(dur + release)
    g = rng(seed)
    out = np.zeros((2, n))
    for v in range(voices):
        fm = f0 * 2 ** (g.normal(0, detune) / 1200.0) * _vibrato(
            n, int(g.integers(1 << 30)), rate=5.0 + g.uniform(-0.6, 0.6),
            depth_cents=vib, delay=0.25 + g.uniform(0, 0.3), drift_cents=3.0)
        s = osc_saw(fm, phase0=g.random())
        if tremolo > 0:
            tr = 12.0 + g.uniform(-1.5, 1.5)
            s *= 1.0 - tremolo * (0.5 + 0.5 * np.sin(2 * np.pi * tr * tvec(n) + g.uniform(0, 6.28)))
        p = (v / max(voices - 1, 1) * 2 - 1) * spread if voices > 1 else 0.0
        out += pan(s, p)
    env = _note_env(n, attack, dur, release)
    if swell is not None:
        env *= env_smooth(swell, n)
    out *= env
    # tone: brightness follows velocity; bowed-string body resonances
    fc = min(13000.0, f0 * 3.0 + 900.0 + 5200.0 * bright * vel)
    out = lowpass(out, fc, 2)
    out = biquad(out, "peak", 300.0, 1.1, 2.5)
    out = biquad(out, "peak", 1250.0, 1.4, 1.5)
    out = biquad(out, "highshelf", 4500.0, 0.7, -5.0)
    # rosin / bow noise
    bn = bandpass(white(n, int(g.integers(1 << 30))), 2500, 7000) * env * 0.03 * bright
    out += pan(bn, 0.0)
    return out * vel / math.sqrt(voices)


# --------------------------------------------------------------------------
# choir
# --------------------------------------------------------------------------
# (freq Hz, gain dB, bandwidth Hz) - Csound formant tables
VOWELS = {
    ("S", "a"): [(800, 0, 80), (1150, -6, 90), (2900, -32, 120), (3900, -20, 130), (4950, -50, 140)],
    ("S", "o"): [(450, 0, 70), (800, -11, 80), (2830, -22, 100), (3800, -22, 130), (4950, -50, 135)],
    ("S", "u"): [(325, 0, 50), (700, -16, 60), (2700, -35, 170), (3800, -40, 180), (4950, -60, 200)],
    ("A", "a"): [(800, 0, 80), (1150, -4, 90), (2800, -20, 120), (3500, -36, 130), (4950, -60, 140)],
    ("A", "o"): [(450, 0, 70), (800, -9, 80), (2830, -16, 100), (3500, -28, 130), (4950, -55, 135)],
    ("A", "u"): [(325, 0, 50), (700, -12, 60), (2530, -30, 170), (3500, -40, 180), (4950, -64, 200)],
    ("T", "a"): [(650, 0, 80), (1080, -6, 90), (2650, -7, 120), (2900, -8, 130), (3250, -22, 140)],
    ("T", "o"): [(400, 0, 40), (800, -10, 80), (2600, -12, 100), (2800, -12, 120), (3000, -26, 120)],
    ("T", "u"): [(350, 0, 40), (600, -20, 60), (2700, -17, 100), (2900, -14, 120), (3300, -26, 120)],
    ("B", "a"): [(600, 0, 60), (1040, -7, 70), (2250, -9, 110), (2450, -9, 120), (2750, -20, 130)],
    ("B", "o"): [(400, 0, 40), (750, -11, 80), (2400, -21, 100), (2600, -20, 120), (2900, -40, 120)],
    ("B", "u"): [(350, 0, 40), (600, -20, 80), (2400, -32, 100), (2675, -28, 120), (2950, -36, 120)],
}


class Choir:
    """Section buffers (per voice part + vowel), formant-filtered on render."""

    def __init__(self, n_total: int, seed: int = 0):
        self.n = n_total
        self.seed = seed
        self.bufs: dict = {}
        self._k = 0

    def note(self, part, pitch, t0, dur, vel=0.7, vowel="a", attack=0.45,
             release=0.9, voices=6, vib=16.0, swell=None):
        f0 = hz(pitch)
        n = ns(dur + release)
        self._k += 1
        g = rng(self.seed * 1000 + self._k)
        src = np.zeros((2, n))
        for v in range(voices):
            fm = f0 * 2 ** (g.normal(0, 9.0) / 1200.0) * _vibrato(
                n, int(g.integers(1 << 30)), rate=5.3 + g.uniform(-0.5, 0.5),
                depth_cents=vib * g.uniform(0.6, 1.2), delay=0.2 + g.uniform(0, 0.4),
                drift_cents=5.0)
            s = osc_saw(fm, phase0=g.random())
            # per-voice slow amplitude wander (singers breathing/phrasing)
            s *= 1.0 + 0.18 * smooth_random(n, 1.3, int(g.integers(1 << 30)))
            src += pan(s, g.uniform(-0.8, 0.8))
        src = lowpass(src, 1700.0, 1)   # glottal spectral tilt (-12 dB/oct total)
        env = _note_env(n, attack, dur, release)
        if swell is not None:
            env *= env_smooth(swell, n)
        src *= env
        breath = np.stack([white(n, int(g.integers(1 << 30))), white(n, int(g.integers(1 << 30)))])
        src += highpass(breath, 900.0, 2) * env * 0.05
        src *= vel / math.sqrt(voices)
        key = (part, vowel)
        if key not in self.bufs:
            self.bufs[key] = np.zeros((2, self.n))
        s0 = ns(t0)
        e0 = min(self.n, s0 + n)
        if e0 > s0:
            self.bufs[key][:, s0:e0] += src[:, :e0 - s0]

    def render(self):
        out = np.zeros((2, self.n))
        for (part, vowel), buf in self.bufs.items():
            act = np.flatnonzero(np.any(buf != 0.0, axis=0))
            if len(act) == 0:
                continue
            s, e = act[0], min(self.n, act[-1] + ns(0.5))
            seg = buf[:, s:e]
            y = formant_bank(seg, VOWELS[(part, vowel)], bw_scale=2.2)
            y += 0.12 * lowpass(seg, 500.0, 2)          # chest warmth
            out[:, s:e] += y * 3.0
        return out


# --------------------------------------------------------------------------
# brass
# --------------------------------------------------------------------------
def brass_note(pitch, dur, vel=0.8, attack=0.12, release=0.35, voices=3,
               growl=0.0, bright=1.0, seed=0, swell=None, scoop=35.0):
    """Low brass / horns: saw stack with an envelope-following low-pass."""
    f0 = hz(pitch)
    n = ns(dur + release)
    g = rng(seed)
    t = tvec(n)
    bend = 2 ** ((-scoop * np.exp(-t / 0.07)) / 1200.0)
    src = np.zeros(n)
    for v in range(voices):
        fm = f0 * bend * 2 ** (g.normal(0, 5.0) / 1200.0) * _vibrato(
            n, int(g.integers(1 << 30)), rate=4.8, depth_cents=4.0, delay=0.6, drift_cents=2.5)
        src += osc_saw(fm, phase0=g.random())
    src /= voices
    env = _note_env(n, attack, dur, release)
    if swell is not None:
        env *= env_smooth(swell, n)
    level = env * vel
    if growl > 0:   # flutter-tongue / rasp: irregular ~30 Hz amplitude modulation
        fr = 29.0 * (1 + 0.15 * smooth_random(n, 3.0, int(g.integers(1 << 30))))
        src *= 1.0 - growl * (0.5 + 0.5 * np.sin(2 * np.pi * phase_cycles(fr)))
    cutoff = np.clip(f0 * (1.3 + 9.0 * bright * level ** 1.6), 80.0, 9000.0)
    y = tv_biquad(src, "lowpass", cutoff, 1.0, block=64)
    y = tv_biquad(y, "lowpass", np.minimum(cutoff * 1.8, 12000.0), 0.6, block=64)   # 4-pole total
    y = saturate(y * (0.7 + 0.7 * level), 1.2)          # gentle 'brassy' compression
    y = biquad(y, "peak", 520.0, 1.0, 3.0)
    y = biquad(y, "highshelf", 3500.0, 0.7, -6.0)
    return y * level * 1.25


# --------------------------------------------------------------------------
# bells / chimes / harp
# --------------------------------------------------------------------------
# (ratio, amplitude, relative decay) -- 'celestial' bell with hum, prime,
# major tierce, fifth, nominal and glassy upper partials
CELESTIAL_BELL = [(0.5, 0.35, 1.5), (1.0, 1.0, 1.0), (1.25, 0.22, 0.6), (1.5, 0.28, 0.55),
                  (2.0, 0.55, 0.45), (2.756, 0.30, 0.3), (3.0, 0.12, 0.25),
                  (4.07, 0.16, 0.18), (5.40, 0.10, 0.12), (6.8, 0.05, 0.08), (8.93, 0.04, 0.05)]
GLOCK = [(1.0, 1.0, 1.0), (2.756, 0.25, 0.25), (5.404, 0.12, 0.12), (8.933, 0.05, 0.06)]


def bell(pitch, dur=7.0, vel=0.8, seed=0, partials=CELESTIAL_BELL, decay=4.0,
         beat_hz=0.8, bright=1.0):
    """Additive inharmonic bell -> stereo. Each partial is a slightly
    detuned pair (beating) panned apart, decaying at its own rate."""
    f0 = hz(pitch)
    n = ns(dur)
    t = tvec(n)
    g = rng(seed)
    out = np.zeros((2, n))
    for r, a, d in partials:
        f = f0 * r
        if f > 17000:
            continue
        tau = decay * d
        m = min(n, ns(tau * 7.0))
        a = a * (bright ** (r > 2.0))
        e = np.exp(-t[:m] / tau)
        e *= 1.0 - np.exp(-t[:m] / 0.0015)           # strike (avoid click)
        bh = beat_hz * g.uniform(0.4, 1.3)
        for sgn, side in ((-1, -0.45), (1, 0.45)):
            s = np.sin(2 * np.pi * (f + sgn * bh / 2) * t[:m] + g.uniform(0, 6.28)) * e * a * 0.5
            out[:, :m] += pan(s, side * g.uniform(0.3, 1.0))
    click = highpass(white(ns(0.01), seed + 1), 2000) * exp_decay(ns(0.01), 0.0015) * 0.15 * bright
    out[:, :len(click)] += click
    return out * vel * 0.35


def harp(pitch, dur=2.5, vel=0.7, seed=0, pluck_pos=0.18, n_harm=14):
    """Additive plucked string: harmonic k ~ sin(k*pi*p)/k^1.2, higher decay faster."""
    f0 = hz(pitch)
    n = ns(dur)
    t = tvec(n)
    g = rng(seed)
    y = np.zeros(n)
    for k in range(1, n_harm + 1):
        f = f0 * k * (1 + 0.0004 * k * k)       # slight stiffness
        if f > 16000:
            break
        a = abs(math.sin(k * math.pi * pluck_pos)) / k ** 1.2
        tau = 1.6 / (1 + 0.45 * k) * (440.0 / f0) ** 0.3
        y += a * np.sin(2 * np.pi * f * t + g.uniform(0, 6.28)) * np.exp(-t / tau)
    y *= 1 - np.exp(-t / 0.002)
    return y * vel * 0.5


# --------------------------------------------------------------------------
# percussion
# --------------------------------------------------------------------------
TAIKO_SIZES = {
    # f_end, f_start, pitch tau, decay, noise brightness
    "odaiko": (46.0, 92.0, 0.040, 0.75, 0.6),
    "big": (58.0, 118.0, 0.030, 0.50, 0.8),
    "mid": (92.0, 170.0, 0.022, 0.32, 1.0),
    "shime": (240.0, 330.0, 0.010, 0.16, 1.4),
}
MEMBRANE = [(1.59, 0.32, 0.45), (2.14, 0.22, 0.32), (2.30, 0.16, 0.28),
            (2.65, 0.12, 0.22), (2.92, 0.08, 0.18), (3.16, 0.05, 0.14)]


def taiko(size="big", vel=0.8, seed=0, tune=1.0):
    fe, fs, ptau, dec, nb = TAIKO_SIZES[size]
    fe, fs = fe * tune, fs * tune
    g = rng(seed)
    fe *= 1 + g.normal(0, 0.015)
    dec *= 0.8 + 0.4 * vel
    n = ns(dec * 4)
    t = tvec(n)
    f = fe + (fs - fe) * np.exp(-t / ptau)
    ph = phase_cycles(f)
    y = np.sin(2 * np.pi * ph) * np.exp(-t / dec)
    for r, a, d in MEMBRANE:
        y += a * np.sin(2 * np.pi * ph * r + g.uniform(0, 6.28)) * np.exp(-t / (dec * d))
    stick = bandpass(white(n, seed + 7), 700, 4000) * np.exp(-t / 0.006) * 0.35 * nb * vel
    skin = lowpass(white(n, seed + 9), 500, 2) * np.exp(-t / 0.035) * 0.9
    y = y + stick + skin
    y = saturate(y * (0.8 + 0.8 * vel), 1.4)
    return y * vel


TIMPANI_MODES = [(1.0, 1.0, 1.0), (1.504, 0.45, 0.8), (1.742, 0.28, 0.6), (2.0, 0.22, 0.55),
                 (2.245, 0.14, 0.45), (2.494, 0.10, 0.4), (2.8, 0.05, 0.3)]


def timpani(pitch, vel=0.8, seed=0, decay=2.4, length=None):
    f0 = hz(pitch)
    g = rng(seed)
    n = ns(length or decay * 3.5)
    t = tvec(n)
    glide = 1 + 0.018 * vel * np.exp(-t / 0.06)
    ph = phase_cycles(f0 * glide)
    y = np.zeros(n)
    for r, a, d in TIMPANI_MODES:
        y += a * np.sin(2 * np.pi * ph * r + g.uniform(0, 6.28)) * np.exp(-t / (decay * d))
    thud = np.sin(2 * np.pi * phase_cycles(f0 * 0.62 * glide)) * np.exp(-t / 0.12) * 0.7
    mallet = lowpass(white(n, seed + 3), 1200 + 2500 * vel, 2) * np.exp(-t / 0.01) * 0.5
    y = (y + thud + mallet) * (1 - np.exp(-t / 0.002))
    return y * vel * 0.8


def timpani_roll(pitch, dur, vel_points, seed=0, rate=15.0):
    """Single-stroke roll; vel_points = [(t, vel), ...] over the roll."""
    n = ns(dur + 3.0)
    out = np.zeros(n)
    g = rng(seed)
    k = 0
    tt = 0.0
    times = []
    while tt < dur:
        times.append(tt)
        tt += 1.0 / rate * (1 + 0.12 * g.standard_normal())
    vel = np.interp(times, [p[0] for p in vel_points], [p[1] for p in vel_points])
    for tt, v in zip(times, vel):
        h = timpani(pitch, v * g.uniform(0.85, 1.0), seed + k, decay=1.6, length=min(2.5, dur - tt + 2.0))
        s = ns(tt)
        m = min(len(h), n - s)
        out[s:s + m] += h[:m]
        k += 1
    return out * 0.45


def cymbal(dur=4.0, vel=0.8, seed=0, decay=1.6):
    """Crash cymbal: bright noise + dense metallic partials -> stereo."""
    n = ns(dur)
    t = tvec(n)
    g = rng(seed)
    out = np.zeros((2, n))
    for ch in range(2):
        nz = highpass(white(n, seed + ch), 3000, 2)
        bright = highpass(white(n, seed + 10 + ch), 8000, 2)
        y = nz * np.exp(-t / decay) * 0.5 + bright * np.exp(-t / (decay * 0.3)) * 0.4
        for _ in range(28):
            f = g.uniform(2500, 11000)
            y += 0.06 * np.sin(2 * np.pi * f * t + g.uniform(0, 6.28)) * np.exp(-t / (decay * g.uniform(0.3, 1.0)))
        out[ch] = y
    out *= 1 - np.exp(-tvec(n) / 0.001)
    return biquad(out, "peak", 5500, 0.8, 3.0) * vel * 0.5


def cymbal_swell(dur, vel=0.7, seed=0):
    """Suspended-cymbal roll crescendo (mallet roll) ending at `dur`."""
    n = ns(dur)
    t = tvec(n)
    out = np.zeros((2, n))
    for ch in range(2):
        y = bandpass(white(n, seed + ch), 2500, 12000, 2)
        y *= 1 + 0.25 * np.sin(2 * np.pi * 17.0 * t + ch)
        out[ch] = y
    env = (t / dur) ** 2.2
    return out * env * vel * 0.35


def reverse_cymbal(dur, vel=0.7, seed=0):
    c = cymbal(dur + 0.1, vel, seed, decay=dur * 0.45)
    return c[:, :ns(dur)][:, ::-1].copy()


def gong(pitch=55.0, dur=8.0, vel=0.9, seed=0):
    """Tam-tam / gong: many inharmonic partials; upper partials 'bloom'
    (delayed swell) and glide slightly; plus a low boom."""
    f0 = hz(pitch)
    n = ns(dur)
    t = tvec(n)
    g = rng(seed)
    out = np.zeros((2, n))
    for k in range(48):
        r = (1.0 + k * 0.62) ** 1.08 * g.uniform(0.97, 1.03)
        f = f0 * r
        if f > 9000:
            break
        bloom = 0.02 + 0.9 * (k / 48.0) ** 1.3
        dec = 6.0 / (1 + 0.08 * k)
        e = (1 - np.exp(-t / bloom)) * np.exp(-t / dec)
        gl = 1 + 0.004 * g.uniform(-1, 1) * (1 - np.exp(-t / 0.8))
        a = 1.0 / (1 + 0.12 * k)
        s = np.sin(2 * np.pi * phase_cycles(f * gl) + g.uniform(0, 6.28)) * e * a
        out += pan(s, g.uniform(-0.7, 0.7))
    out *= 0.12
    sb = sub_boom(f0, f0 * 0.75, dur=min(4.0, dur), vel=0.6, seed=seed + 1)
    sbp = np.zeros(n)
    sbp[:len(sb)] = sb[:n]
    out += pan(sbp, 0)
    mallet = lowpass(white(n, seed + 5), 800, 2) * np.exp(-t / 0.03) * 0.3
    out += pan(mallet, 0)
    # metallic shimmer: band noise that blooms after the strike and darkens
    for ch in range(2):
        nz = bandpass(white(n, seed + 20 + ch), 250, 3500, 2)
        out[ch] += nz * (1 - np.exp(-t / 0.35)) * np.exp(-t / 1.6) * 0.05
    return out * vel


def sub_boom(f_start=60.0, f_end=30.0, dur=2.5, vel=1.0, seed=0, tau=0.35, sat=1.6):
    """Cinematic sub drop: falling sine + soft click, saturated for harmonics
    (so it reads on small speakers too). Mono."""
    n = ns(dur)
    t = tvec(n)
    f = f_end + (f_start - f_end) * np.exp(-t / tau)
    y = np.sin(2 * np.pi * phase_cycles(f)) * env_smooth([(0, 0), (0.008, 1), (dur * 0.35, 0.55), (dur, 0)], n)
    y = saturate(y * 1.5, sat)
    click = lowpass(white(n, seed), 2500, 2) * np.exp(-t / 0.006) * 0.25
    return (y + click) * vel


# --------------------------------------------------------------------------
# risers / swells
# --------------------------------------------------------------------------
def noise_riser(dur, seed=0, f_lo=300.0, f_hi=9000.0, vel=0.8):
    """Noise through a band-pass sweeping up exponentially; stereo."""
    n = ns(dur)
    t = tvec(n)
    fc = f_lo * (f_hi / f_lo) ** ((t / dur) ** 1.6)
    out = np.zeros((2, n))
    for ch in range(2):
        out[ch] = tv_biquad(white(n, seed + ch), "bandpass", fc, 1.6, block=128)
    env = (t / dur) ** 2.0
    return out * env * vel


def shepard_riser(dur, base="D3", seed=0, vel=0.5, octaves=3):
    """Rising tone cluster (Shepard-style glide) -> stereo."""
    n = ns(dur)
    t = tvec(n)
    f0 = hz(base)
    out = np.zeros((2, n))
    g = rng(seed)
    for k in range(octaves * 2):
        start = f0 * 2 ** (k * 0.5)
        f = start * 2 ** (1.0 * (t / dur) ** 1.5)
        w = np.exp(-0.5 * ((np.log2(f / (f0 * 2 ** (octaves / 2)))) / 0.9) ** 2)
        s = osc_saw(f * 2 ** (g.normal(0, 6) / 1200), phase0=g.random())
        out += pan(s * w, g.uniform(-0.6, 0.6))
    out = lowpass(out, 5000, 2)
    return out * (t / dur) ** 2 * vel * 0.4


def air_pad(pitches, dur, vel=0.3, seed=0, attack=2.0, release=2.0, sparkle=6.0):
    """Celestial 'air' shimmer: high sine partials with slow detune and
    random fast-ish amplitude sparkle -> stereo."""
    n = ns(dur + release)
    g = rng(seed)
    out = np.zeros((2, n))
    for p in pitches:
        f = hz(p)
        for k in range(3):
            fm = f * 2 ** ((g.normal(0, 4) + 3 * smooth_random(n, 0.3, int(g.integers(1 << 30)))) / 1200)
            am = 0.55 + 0.45 * smooth_random(n, sparkle * g.uniform(0.6, 1.4), int(g.integers(1 << 30)))
            out += pan(np.sin(2 * np.pi * phase_cycles(fm) + g.uniform(0, 6.28)) * am, g.uniform(-0.9, 0.9))
    out *= _note_env(n, attack, dur, release)
    return out * vel / math.sqrt(3 * len(pitches))


def glide_strings(p_from, p_to, dur, vel=0.5, seed=0, voices=5, attack=0.3, release=0.4,
                  curve=2.0):
    """Ensemble string portamento (for swells / glissandi)."""
    f1, f2 = hz(p_from), hz(p_to)
    n = ns(dur + release)
    t = tvec(n)
    x = np.clip(t / dur, 0, 1) ** curve
    f = f1 * (f2 / f1) ** x
    g = rng(seed)
    out = np.zeros((2, n))
    for v in range(voices):
        fm = f * 2 ** (g.normal(0, 8) / 1200) * _vibrato(n, int(g.integers(1 << 30)), depth_cents=6)
        out += pan(osc_saw(fm, phase0=g.random()), g.uniform(-0.7, 0.7))
    out = lowpass(out, 6000, 2)
    out = biquad(out, "highshelf", 4500.0, 0.7, -5.0)
    return out * _note_env(n, attack, dur, release) * vel / math.sqrt(voices)
