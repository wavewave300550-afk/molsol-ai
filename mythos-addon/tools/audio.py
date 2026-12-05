"""
Original audio for The Long, synthesized from scratch with numpy/scipy and encoded
to mono Ogg Vorbis with ffmpeg. Nothing here is sampled: every instrument is a
small physical/spectral model.

  guzheng   additive plucked steel string with press-bends and rou-xian vibrato
  bianzhong modal bronze bell (two-tone partial set with beating pairs)
  gong      tam-tam style modal cloud with high-frequency "bloom"
  drum      tuned membrane with pitch drop
  roar      harmonic source with sub-harmonics, growl AM, moving formants, breath
  weather   thunder, lightning, rain, wind from shaped noise
  treasure  coins, crystal pings, sparkle cascades
"""
from __future__ import annotations

import math
import os
import subprocess
import tempfile

import numpy as np
from scipy.io import wavfile
from scipy.signal import butter, fftconvolve, lfilter, sosfilt

SR = 44100
TAU = 2 * math.pi


# ----------------------------------------------------------------------------- basics

def N(d):
    return int(round(d * SR))


def T(d):
    return np.arange(N(d)) / SR


class Mix:
    def __init__(self, dur=0.0):
        self.buf = np.zeros(N(dur))

    def add(self, x, at=0.0, gain=1.0):
        s = max(0, N(at))
        e = s + len(x)
        if e > len(self.buf):
            self.buf = np.concatenate([self.buf, np.zeros(e - len(self.buf))])
        self.buf[s:e] += x * gain
        return self


def noise(n, slope=0.0, rng=None):
    """Gaussian noise with a 1/f^slope power spectrum (0 white, 1 pink, 2 brown)."""
    rng = rng if rng is not None else np.random.default_rng()
    w = rng.standard_normal(n)
    if slope:
        X = np.fft.rfft(w)
        f = np.fft.rfftfreq(n, 1 / SR)
        f[0] = f[1]
        X *= f ** (-slope / 2)
        w = np.fft.irfft(X, n)
    return w / (np.std(w) + 1e-12)


def wander(n, rate, rng, lo=-1.0, hi=1.0):
    """Smooth random control signal (cosine-interpolated points at `rate` Hz)."""
    pos = np.arange(n) / SR * rate
    pts = rng.uniform(lo, hi, int(pos[-1]) + 3 if n else 3)
    i = np.floor(pos).astype(int)
    w = (1 - np.cos(np.pi * (pos - i))) / 2
    return pts[i] * (1 - w) + pts[i + 1] * w


def curve(t, pts, ease=True):
    """Piecewise curve through (time, value) points with smoothstep easing."""
    ts = np.array([p[0] for p in pts], float)
    vs = np.array([p[1] for p in pts], float)
    if len(ts) == 1:
        return np.full_like(t, vs[0])
    i = np.clip(np.searchsorted(ts, t, side="right") - 1, 0, len(ts) - 2)
    u = np.clip((t - ts[i]) / np.maximum(ts[i + 1] - ts[i], 1e-9), 0, 1)
    if ease:
        u = u * u * (3 - 2 * u)
    return vs[i] + (vs[i + 1] - vs[i]) * u


def sstep(e0, e1, x):
    u = np.clip((x - e0) / (e1 - e0), 0, 1)
    return u * u * (3 - 2 * u)


def phase(f):
    return TAU * np.cumsum(f) / SR


def _sos(kind, fc, order):
    return butter(order, fc, btype=kind, fs=SR, output="sos")


def lp(x, fc, order=2):
    return sosfilt(_sos("lowpass", fc, order), x)


def hp(x, fc, order=2):
    return sosfilt(_sos("highpass", fc, order), x)


def bp(x, lo, hi, order=2):
    return sosfilt(_sos("bandpass", [lo, hi], order), x)


def reso(x, fc, q, kind="bp", block=64):
    """Time-varying RBJ biquad (constant-peak band-pass, low-pass or high-pass)."""
    fc = np.broadcast_to(np.asarray(fc, float), x.shape)
    y = np.empty_like(x)
    zi = np.zeros(2)
    for s in range(0, len(x), block):
        w0 = TAU * min(max(fc[s], 10.0), SR * 0.45) / SR
        c, sn = math.cos(w0), math.sin(w0)
        al = sn / (2 * q)
        if kind == "bp":
            b = (al, 0.0, -al)
        elif kind == "lp":
            b = ((1 - c) / 2, 1 - c, (1 - c) / 2)
        else:
            b = ((1 + c) / 2, -(1 + c), (1 + c) / 2)
        a0 = 1 + al
        y[s:s + block], zi = lfilter(np.array(b) / a0, [1.0, -2 * c / a0, (1 - al) / a0], x[s:s + block], zi=zi)
    return y


def tail(x, d=0.08):
    """Raised-cosine fade over the last `d` seconds so truncated voices never click."""
    k = min(N(d), len(x))
    if k > 1:
        x = x.copy()
        x[-k:] *= 0.5 + 0.5 * np.cos(np.linspace(0, math.pi, k))
    return x


def norm(x, peak=1.0):
    m = np.max(np.abs(x))
    return x * (peak / m) if m > 0 else x


# ----------------------------------------------------------------------------- space

_IR = {}


def _ir(decay, bright, pre, seed=11):
    key = (decay, bright, pre, seed)
    if key not in _IR:
        rng = np.random.default_rng(seed)
        n = N(decay * 1.15)
        t = np.arange(n) / SR
        w = rng.standard_normal(n)
        h = lp(w, 2200) * np.exp(-6.9 * t / decay) + bright * hp(w, 2200) * np.exp(-6.9 * t / (decay * 0.4))
        h *= 1 - np.exp(-t / 0.03)
        ref = np.std(h[:N(0.15)])
        for _ in range(14):
            d = pre + rng.uniform(0.003, 0.075)
            if N(d) < n:
                h[N(d)] += rng.choice([-1.0, 1.0]) * rng.uniform(0.4, 1.0) * 7 * math.exp(-d * 16) * ref
        h[:N(pre)] = 0
        _IR[key] = h / np.sqrt(np.sum(h * h))
    return _IR[key]


def reverb(x, decay=2.2, mix=0.25, bright=0.5, pre=0.014):
    wet = fftconvolve(x, _ir(decay, bright, pre))
    wet[:len(x)] = x + wet[:len(x)] * mix
    wet[len(x):] *= mix
    return wet


def finalize(x, peak=0.87, drive=0.0, tail_db=-58.0):
    x = hp(x, 32)
    if drive:
        x = np.tanh(norm(x, 1 + drive)) / math.tanh(1 + drive)
    x = norm(x, peak)
    idx = np.nonzero(np.abs(x) > peak * 10 ** (tail_db / 20))[0]
    if len(idx):
        x = x[:min(len(x), idx[-1] + N(0.05))]
    fi = N(0.002)
    x[:fi] *= np.linspace(0, 1, fi)
    fo = min(N(0.12), len(x) // 4)
    x[-fo:] *= np.linspace(1, 0, fo) ** 2
    return x


# ----------------------------------------------------------------------------- instruments

PENTA = (0, 2, 4, 7, 9)  # D gong-mode pentatonic (D E F# A B), the guzheng's open tuning
D3 = 146.832


def penta(i, base=D3):
    o, d = divmod(i, 5)
    return base * 2 ** ((12 * o + PENTA[d]) / 12)


def guzheng(f0, dur=2.6, vel=1.0, bend=None, vib=0.0, vib_at=0.35, seed=0):
    """Plucked guzheng string. bend: [(t, cents), ...]; vib: rou-xian depth in cents."""
    rng = np.random.default_rng(seed + int(f0 * 7))
    t = T(dur)
    n = len(t)
    cents = curve(t, bend) if bend else np.zeros(n)
    cents = cents + 9 * np.exp(-t / 0.045)                     # tension "twang" settling
    if vib:
        cents = cents + vib * np.sin(TAU * 5.4 * t + 0.4 * np.sin(TAU * 0.9 * t)) * sstep(vib_at, vib_at + 0.35, t)
    ph = phase(f0 * 2 ** (cents / 1200))
    p = 0.16 + rng.uniform(-0.02, 0.02)                        # pluck position
    tau1 = float(np.clip(3.4 * (220 / f0) ** 0.55, 0.7, 4.5))
    att = 1 - np.exp(-t / 0.0012)
    out = np.zeros(n)
    for k in range(1, int(min(42, 9500 / f0)) + 1):
        r = k * math.sqrt(1 + 1.2e-4 * k * k)
        a = abs(math.sin(math.pi * k * p)) / k ** 0.8
        out += a * np.exp(-t * (1 + 0.32 * (k - 1) ** 1.1) / tau1) * att * np.sin(r * ph + rng.uniform(-0.15, 0.15))
    pick = bp(rng.standard_normal(n), 1800, 7500) * np.exp(-t / 0.0035)
    body = bp(out, 150, 460) * 0.55 + bp(out, 1900, 3300) * 0.25
    y = out + body + pick * 0.3 * np.max(np.abs(out))
    return tail(norm(y, vel), 0.3)


def gliss(notes, gap=0.042, vel=(0.55, 1.0), dur=2.4, seed=0):
    """Guazou sweep across strings."""
    m = Mix()
    for j, i in enumerate(notes):
        v = vel[0] + (vel[1] - vel[0]) * j / max(1, len(notes) - 1)
        m.add(guzheng(penta(i), dur, v, seed=seed + j), j * gap * (1 + 0.15 * math.sin(j * 1.7)))
    return m.buf


BELL = ((0.5, 0.42, 1.0), (1.0, 1.0, 0.8), (1.19, 0.55, 0.62), (1.5, 0.3, 0.5), (2.0, 0.55, 0.42),
        (2.51, 0.26, 0.3), (2.66, 0.2, 0.26), (3.01, 0.16, 0.2), (4.07, 0.1, 0.14), (5.42, 0.06, 0.09),
        (6.8, 0.04, 0.06))


def bell(f0, dur=4.0, vel=1.0, decay=1.6, seed=0):
    """Bronze bianzhong-style bell: inharmonic partials in beating pairs, struck."""
    rng = np.random.default_rng(seed + int(f0))
    t = T(dur)
    n = len(t)
    out = np.zeros(n)
    att = 1 - np.exp(-t / 0.0008)
    for r, a, ts in BELL:
        f = f0 * r
        if f > 15000:
            continue
        beat = rng.uniform(0.5, 2.4)
        env = np.exp(-t / (decay * ts * 2.2)) * att
        out += a * env * 0.5 * (np.sin(TAU * (f - beat / 2) * t + rng.uniform(0, TAU))
                                + np.sin(TAU * (f + beat / 2) * t + rng.uniform(0, TAU)))
    w = rng.standard_normal(n)
    strike = bp(w, 1500, 6500) * np.exp(-t / 0.005) * 0.25 + lp(w, 500) * np.exp(-t / 0.02) * 0.25
    return tail(norm(out + strike * np.max(np.abs(out)), vel), 0.4)


def ping(f0, dur=1.0, vel=1.0, decay=0.45, seed=0):
    """Glassy crystal/glockenspiel ping (free bar modes)."""
    t = T(dur)
    out = np.zeros(len(t))
    for r, a, d in ((1.0, 1.0, 1.0), (2.756, 0.42, 0.42), (5.404, 0.2, 0.2), (8.933, 0.1, 0.1)):
        if f0 * r < 17000:
            out += a * np.exp(-t / (decay * d)) * np.sin(TAU * f0 * r * t)
    out *= 1 - np.exp(-t / 0.0006)
    return tail(norm(out, vel), 0.15)


def clink(f0, vel=1.0, seed=0):
    """Small metal coin: thin-disc modes, very short."""
    rng = np.random.default_rng(seed)
    t = T(0.6)
    out = np.zeros(len(t))
    for r, a, d in ((1.0, 1.0, 0.32), (1.59, 0.7, 0.2), (2.14, 0.55, 0.14), (2.3, 0.5, 0.13),
                    (2.65, 0.35, 0.1), (2.92, 0.3, 0.08), (3.16, 0.22, 0.06)):
        f = f0 * r * rng.uniform(0.99, 1.01)
        if f < 18000:
            out += a * np.exp(-t / d) * np.sin(TAU * f * t + rng.uniform(0, TAU))
    out += hp(rng.standard_normal(len(t)), 3000) * np.exp(-t / 0.0015) * 0.8
    return tail(norm(out, vel), 0.1)


def gong(f0=70.0, dur=7.0, vel=1.0, seed=0):
    """Large gong: falling hum plus a modal cloud whose highs bloom after the strike."""
    rng = np.random.default_rng(seed)
    t = T(dur)
    n = len(t)
    glide = 1 - 0.035 * (1 - np.exp(-t / 0.6))
    P = phase(glide)
    out = (0.6 * np.sin(f0 * P) * np.exp(-t / 4.5) + 0.5 * np.sin(2.02 * f0 * P) * np.exp(-t / 3.0)
           + 0.35 * np.sin(2.93 * f0 * P) * np.exp(-t / 2.4))
    for _ in range(120):
        f = math.exp(rng.uniform(math.log(170), math.log(7500)))
        a = rng.uniform(0.3, 1.0) / (f / 300) ** 0.45
        ta = 0.004 + 0.9 * (f / 7500) ** 0.6 * rng.uniform(0.4, 1.2)
        td = 0.7 + 4.5 * (400 / (f + 400)) * rng.uniform(0.7, 1.3)
        out += 0.12 * a * (1 - np.exp(-t / ta)) * np.exp(-t / td) * np.sin(f * P + rng.uniform(0, TAU))
    out += lp(rng.standard_normal(n), 260) * np.exp(-t / 0.03) * 1.2
    out *= 1 + 0.06 * wander(n, 6, rng)
    return tail(norm(out, vel), dur * 0.3)


def drum(f0=78.0, dur=1.6, vel=1.0, seed=0):
    """Big dagu drum: tuned membrane with a pitch drop, thump and skin slap."""
    rng = np.random.default_rng(seed)
    t = T(dur)
    n = len(t)
    ph = phase(f0 * (1 + 0.7 * np.exp(-t / 0.025)))
    body = (np.sin(ph) * np.exp(-t / 0.42) + 0.45 * np.sin(1.59 * ph) * np.exp(-t / 0.18)
            + 0.25 * np.sin(2.14 * ph) * np.exp(-t / 0.1))
    y = body + lp(rng.standard_normal(n), 700) * np.exp(-t / 0.035) * 0.9 \
        + hp(rng.standard_normal(n), 2500) * np.exp(-t / 0.003) * 0.3
    return tail(np.tanh(1.6 * norm(y)) / math.tanh(1.6) * vel, 0.2)


def drone(freqs, dur, harmonics=8, bright=0.6, seed=0):
    """Soft additive pad (each voice a slowly beating chorus pair)."""
    rng = np.random.default_rng(seed)
    t = T(dur)
    out = np.zeros(len(t))
    for f in freqs:
        for det in (-0.12, 0.12):
            for k in range(1, harmonics + 1):
                out += (bright ** (k - 1)) / k * np.sin(TAU * f * k * (1 + det / 100) * t + rng.uniform(0, TAU))
    return tail(norm(out), 0.3)


# ----------------------------------------------------------------------------- creature voice

DRAGON_FORMANTS = (
    ([(0, 380), (0.3, 620), (0.7, 540), (1.0, 430)], 190, 1.0),
    ([(0, 860), (0.3, 1180), (0.7, 1060), (1.0, 820)], 250, 0.75),
    ([(0, 2000), (0.4, 2350), (1.0, 2100)], 330, 0.42),
    ([(0, 3100), (1.0, 3000)], 450, 0.22),
)


def roar(dur=3.0, f_pts=((0, 68), (0.35, 112), (1.6, 104), (2.4, 82), (3.0, 58)), env_pts=None,
         sub=0.55, breath=0.45, rough=0.5, formants=DRAGON_FORMANTS, seed=0):
    """A huge creature voice: harmonic source with sub-harmonics (period doubling), growl
    roughness, time-varying vocal-tract formants and a breathy noise layer."""
    rng = np.random.default_rng(seed)
    t = T(dur)
    n = len(t)
    u = t / dur
    f0 = curve(t, f_pts) * (1 + 0.02 * wander(n, 14, rng) + 0.008 * wander(n, 47, rng))
    ph = phase(f0)
    F = [curve(u, pts) for pts, _, _ in formants]

    def spec(fk):
        g = np.zeros(n)
        for Fi, (_, B, G) in zip(F, formants):
            g += G / (1 + ((fk - Fi) / (B / 2)) ** 2)
        return g * np.clip((7200 - fk) / 1500, 0, 1)

    voiced = np.zeros(n)
    subl = np.zeros(n)
    for k in range(1, int(6800 / np.min(f0)) + 1):
        voiced += spec(k * f0) / k ** 0.3 * np.sin(k * ph)
        h = k - 0.5
        subl += spec(h * f0) / h ** 0.3 * np.sin(h * ph)
    voiced = norm(voiced) + sub * norm(subl) * (0.6 + 0.4 * wander(n, 3, rng))
    voiced *= 1 + rough * wander(n, 38, rng)
    nz = noise(n, 1.0, rng)
    br = sum(G * reso(nz, Fi, max(Fi[0] / B, 1.5)) for Fi, (_, B, G) in zip(F, formants))
    br = norm(br) + 0.3 * norm(hp(nz, 3200))
    env_pts = env_pts or [(0, 0), (0.12, 0.85), (0.35, 1.0), (dur * 0.6, 0.9), (dur - 0.35, 0.55), (dur, 0)]
    env = curve(t, env_pts)
    y = (norm(voiced) + breath * norm(br)) * env
    y += 0.18 * np.sin(0.5 * ph) * env
    inhale = bp(noise(N(0.22), 0, rng), 600, 3500) * np.linspace(0, 1, N(0.22)) ** 2 * 0.12
    m = Mix().add(inhale).add(np.tanh(2.2 * norm(y)), 0.12)
    return reverb(m.buf, 2.4, 0.3)


# ----------------------------------------------------------------------------- sound effects

def sfx_roar():
    return finalize(roar(seed=1), drive=0.2)


def sfx_roar_short():
    return finalize(roar(1.5, ((0, 80), (0.15, 128), (0.7, 112), (1.5, 70)), seed=2,
                         env_pts=[(0, 0), (0.08, 1.0), (0.9, 0.8), (1.5, 0)]), drive=0.2)


def sfx_growl():
    f = (([(0, 300), (1.0, 340)], 160, 1.0), ([(0, 700), (1.0, 760)], 220, 0.5), ([(0, 1900), (1, 1900)], 320, 0.2))
    return finalize(roar(2.0, ((0, 42), (0.8, 50), (2.0, 40)), sub=0.8, breath=0.6, rough=0.85, formants=f, seed=3,
                         env_pts=[(0, 0), (0.4, 0.8), (1.2, 1.0), (2.0, 0)]), peak=0.7)


def sfx_pearl():
    rng = np.random.default_rng(4)
    t = T(4.0)
    n = len(t)
    m = Mix(4.0)
    m.add(ping(1318.5, 3.6, 0.8, 0.9))
    pad = np.zeros(n)
    for f in (880.0, 1318.5, 1760.0):
        for c in (-4, 0, 4):
            ff = f * 2 ** (c / 1200) * (1 + 0.002 * np.sin(TAU * 0.3 * t + c))
            v = np.sin(phase(ff)) + 0.25 * np.sin(2 * phase(ff)) + 0.08 * np.sin(3 * phase(ff))
            pad += v
    pad = norm(pad) * curve(t, [(0, 0), (0.45, 1.0), (1.6, 0.7), (4.0, 0)])
    shimmer = norm(hp(rng.standard_normal(n), 6500)) * (0.5 + 0.5 * wander(n, 9, rng)) \
        * curve(t, [(0, 0), (0.3, 1), (3.0, 0)]) * 0.12
    hum = np.sin(TAU * 110 * t) * curve(t, [(0, 0), (0.8, 0.14), (4.0, 0)])
    m.add(pad, 0, 0.7).add(shimmer).add(hum)
    return finalize(reverb(m.buf, 3.4, 0.45, bright=0.8))


def sfx_emerge():
    rng = np.random.default_rng(5)
    dur = 4.8
    t = T(dur)
    n = len(t)
    m = Mix(dur)
    sw = reso(noise(n, 1.0, rng), curve(t, [(0, 220), (2.0, 1700), (3.2, 900), (4.8, 400)]), 1.4)
    m.add(norm(sw) * curve(t, [(0, 0), (1.9, 1.0), (2.6, 0.7), (4.8, 0)]), 0, 0.6)
    f = curve(t, [(0, 55), (2.2, 82.4), (4.8, 82.4)])
    ph = phase(f)
    dr = sum((0.55 ** (k - 1)) / k * np.sin(k * ph) for k in range(1, 9))
    m.add(norm(dr) * curve(t, [(0, 0), (2.0, 1.0), (4.8, 0)]), 0, 0.25)
    m.add(gliss(range(0, 16), 0.04, (0.4, 1.0), seed=50), 1.55, 1.0)
    for j, f in enumerate((penta(15), penta(17), penta(19))):
        m.add(bell(f, 3.0, 0.5, 1.0, seed=j), 2.25 + 0.09 * j, 0.35)
    m.add(gong(62, 4.0, seed=8), 1.9, 0.35)
    return finalize(reverb(m.buf, 3.2, 0.35))


def sfx_whoosh(dur=1.3, f_pts=((0, 300), (0.45, 1400), (1.3, 420)), seed=6):
    rng = np.random.default_rng(seed)
    t = T(dur)
    n = len(t)
    env = curve(t, [(0, 0), (dur * 0.35, 1.0), (dur, 0)])
    hi = reso(noise(n, 1.0, rng), curve(t, f_pts), 1.2)
    lo = lp(noise(n, 2.0, rng), 320)
    y = (norm(hi) + 0.6 * norm(lo)) * env
    return finalize(reverb(y, 1.2, 0.18))


def sfx_ascend():
    rng = np.random.default_rng(7)
    dur = 3.0
    t = T(dur)
    n = len(t)
    up = reso(noise(n, 1.0, rng), curve(t, [(0, 200), (2.2, 2600), (3.0, 3000)]), 1.6)
    ph = phase(curve(t, [(0, 45), (2.5, 90)]))
    rum = sum(np.sin(k * ph) / k for k in range(1, 6))
    env = curve(t, [(0, 0), (1.6, 1.0), (3.0, 0)])
    y = (norm(up) + 0.6 * norm(rum) + 0.4 * norm(lp(noise(n, 2.0, rng), 200))) * env
    return finalize(reverb(y, 2.4, 0.3), drive=0.2)


def sfx_farewell():
    m = Mix(4.0)
    phrase = ((penta(13), 0.0), (penta(12), 0.3), (penta(11), 0.6))
    for j, (f, at) in enumerate(phrase):
        m.add(guzheng(f, 2.2, 0.85, seed=j), at)
    # the last string is pressed a tone up, plucked, then released down: a sighing slide
    m.add(guzheng(penta(10), 3.0, 1.0, bend=[(0, 200), (0.22, 200), (0.75, 0)], vib=14, vib_at=0.9, seed=9), 0.95)
    m.add(bell(penta(15), 3.0, 0.45, 1.1, seed=4), 1.9)
    m.add(sfx_whoosh(1.8, ((0, 900), (0.7, 500), (1.8, 260)), seed=10), 1.8, 0.25)
    return finalize(reverb(m.buf, 3.4, 0.4))


def sparkles(dur, count, f_lo, f_hi, rng, fall=0.0, density=None, vel=(0.25, 1.0)):
    m = Mix(dur)
    times = np.sort(rng.random(count) * dur) if density is None else density(rng, count)
    scale = [penta(i, D3 * 8) for i in range(-6, 12)]
    scale = [f for f in scale if f_lo <= f <= f_hi]
    for tt in times:
        idx = int(np.clip(rng.normal(len(scale) * (1 - fall * tt / dur) - 2, 2.5), 0, len(scale) - 1))
        m.add(ping(scale[idx] * rng.uniform(0.998, 1.002), 0.6, rng.uniform(*vel), rng.uniform(0.08, 0.3)), tt)
    return m.buf


def sfx_vanish():
    rng = np.random.default_rng(12)
    m = Mix(2.6)
    m.add(sparkles(2.0, 46, 1200, 5200, rng, fall=0.8), 0, 0.6)
    t = T(2.4)
    air = norm(hp(noise(len(t), 1.0, rng), 2500)) * curve(t, [(0, 0), (0.5, 1), (2.4, 0)])
    m.add(air, 0, 0.25)
    return finalize(reverb(m.buf, 2.8, 0.45, bright=0.8))


def debris_clatter(dur, count, rng, lo=500, hi=3500):
    m = Mix(dur)
    for _ in range(count):
        tt = rng.exponential(dur * 0.3)
        if tt < dur:
            k = N(rng.uniform(0.004, 0.02))
            c = bp(rng.standard_normal(k), lo * rng.uniform(0.8, 1.2), hi) * np.exp(-np.arange(k) / (k * 0.25))
            m.add(c, tt, rng.uniform(0.2, 1.0) * math.exp(-tt / dur))
    return m.buf


def boom(dur=2.0, f_hi=90, f_lo=30, tau=0.6, seed=0):
    rng = np.random.default_rng(seed)
    t = T(dur)
    n = len(t)
    ph = phase(f_lo + (f_hi - f_lo) * np.exp(-t / 0.22))
    b = (np.sin(ph) + 0.3 * np.sin(2 * ph)) * np.exp(-t / tau)
    b += norm(lp(rng.standard_normal(n), 260)) * np.exp(-t / 0.08) * 0.7
    return tail(norm(b), dur * 0.35)


def sfx_slam():
    rng = np.random.default_rng(13)
    m = Mix(2.8)
    m.add(boom(3.2, 95, 30, 0.7, 13))
    n = N(1.0)
    t = np.arange(n) / SR
    m.add(tail(norm(bp(rng.standard_normal(n), 350, 2600)) * np.exp(-t / 0.12)), 0, 0.5)
    m.add(debris_clatter(1.4, 70, rng), 0.03, 0.35)
    return finalize(reverb(m.buf, 2.0, 0.28), drive=0.5)


def sfx_ritual():
    m = Mix(5.0)
    for j, (i, at) in enumerate(((5, 0.0), (8, 0.55), (10, 1.1))):
        m.add(bell(penta(i), 3.5, 0.9, 1.4, seed=20 + j), at)
    for j, i in enumerate((12, 13)):
        m.add(bell(penta(i), 3.5, 0.6, 1.4, seed=30 + j), 1.8 + 0.03 * j)
    t = T(5.0)
    dr = drone((D3 / 2, D3 * 0.75), 5.0, 6, 0.5, seed=21) * curve(t, [(0, 0), (2.0, 0.6), (3.6, 1.0), (5.0, 0)])
    dr *= 1 + 0.25 * np.sin(TAU * 5.5 * t)
    m.add(dr, 0, 0.35)
    rng = np.random.default_rng(22)
    m.add(sparkles(2.4, 36, 1400, 6000, rng, vel=(0.2, 0.8)), 2.2, 0.35)
    return finalize(reverb(m.buf, 3.6, 0.4))


def sfx_guzheng_phrase():
    """Signature motif: sweep, then D-E-A with a pressed bend and vibrato on the A."""
    m = Mix(4.4)
    m.add(gliss(range(2, 14), 0.035, (0.35, 0.8), seed=60), 0, 0.75)
    m.add(guzheng(penta(10), 2.0, 0.9, seed=61), 0.62)
    m.add(guzheng(penta(11), 2.0, 0.85, seed=62), 0.9)
    m.add(guzheng(penta(13), 4.0, 1.0, bend=[(0, 0), (0.35, 0), (0.6, 200), (1.4, 200)], vib=18, vib_at=0.75,
                  seed=63), 1.25)
    return finalize(reverb(m.buf, 3.0, 0.35))


def sfx_bell():
    return finalize(reverb(bell(penta(10), 4.5, 1.0, 1.8, seed=70), 3.2, 0.35))


def sfx_gong():
    return finalize(reverb(gong(68, 9.0, seed=71), 3.6, 0.3), drive=0.15)


def sfx_drum():
    return finalize(reverb(drum(74, 1.6, seed=72), 1.8, 0.22), drive=0.2)


def thunder(seed, crack=1.0, dist=0.0, dur=6.0):
    rng = np.random.default_rng(seed)
    t = T(dur)
    n = len(t)
    m = Mix(dur)
    if crack > 0:
        k = N(0.7)
        tk = np.arange(k) / SR
        imp = (rng.random(k) < 0.25 * np.exp(-tk / 0.12)) * rng.standard_normal(k)
        cr = hp(imp, 600) * 3 + hp(rng.standard_normal(k), 400) * np.exp(-tk / 0.018) * 1.5
        m.add(norm(bp(cr, 300, 7000)), 0, crack)
    bumps = np.zeros(n)
    for j in range(rng.integers(4, 7)):
        c = rng.uniform(0.05, 0.4) if j == 0 else rng.uniform(0.3, dur * 0.7)
        bumps += rng.uniform(0.4, 1.0) * math.exp(-c / 3) * np.exp(-0.5 * ((t - c) / rng.uniform(0.25, 1.1)) ** 2)
    env = norm(bumps) * sstep(0, 0.04, t) * np.exp(-t / (dur * 0.45))
    rum = norm(lp(noise(n, 2.0, rng), 170 - 60 * dist, 4)) * env
    mid = norm(bp(noise(n, 1.0, rng), 70, 650 - 300 * dist)) * env * (0.55 + 0.45 * wander(n, 9, rng))
    sub = np.sin(TAU * 38 * t) * env * 0.25
    m.add(0.8 * rum + 0.95 * mid + sub)
    return finalize(reverb(m.buf, 3.0, 0.3), drive=0.5)


def sfx_lightning(seed=80):
    rng = np.random.default_rng(seed)
    dur = 2.0
    t = T(dur)
    n = len(t)
    m = Mix(dur)
    m.add(norm(hp(rng.standard_normal(n), 900)) * np.exp(-t / 0.007), 0, 1.0)
    imp = (rng.random(n) < 0.35 * np.exp(-t / 0.09)) * rng.standard_normal(n)
    m.add(norm(hp(imp, 1800)), 0, 0.8)
    buzz_f = 95 * (1 + 0.3 * wander(n, 30, rng))
    buzz = np.sign(np.sin(phase(buzz_f))) * np.exp(-t / 0.12)
    m.add(norm(bp(buzz, 200, 4000)), 0, 0.25)
    m.add(boom(2.0, 70, 32, 0.45, seed), 0.01, 0.9)
    m.add(tail(norm(hp(rng.standard_normal(n), 4200)) * np.exp(-t / 0.5), 0.3), 0, 0.12)
    return finalize(reverb(m.buf, 2.4, 0.3), drive=0.7)


def sfx_rain():
    """Rain bed with 0.6 s fades so overlapping replays crossfade seamlessly."""
    rng = np.random.default_rng(90)
    dur = 8.6
    t = T(dur)
    n = len(t)
    bed = norm(lp(hp(noise(n, 1.0, rng), 450), 9000)) * (0.8 + 0.2 * wander(n, 0.7, rng))
    drops = np.zeros(n)
    for _ in range(3800):
        s = rng.integers(0, n - N(0.03))
        k = N(rng.uniform(0.003, 0.016))
        tk = np.arange(k) / SR
        f = rng.uniform(1300, 5200)
        drops[s:s + k] += rng.lognormal(-1.2, 0.6) * np.sin(TAU * f * (1 + 6 * tk) * tk) * np.exp(-tk / (k / SR * 0.3))
    heavy = norm(lp(noise(n, 1.0, rng), 900)) * 0.25
    y = 0.55 * bed + 0.6 * norm(drops) + heavy
    y *= sstep(0, 0.6, t) * (1 - sstep(dur - 0.6, dur, t))
    return finalize(y, peak=0.75, tail_db=-80)


def sfx_wind(dur=5.0, seed=91, base=(320, 520, 860), fade=(1.2, 1.4), peak=0.85):
    rng = np.random.default_rng(seed)
    t = T(dur)
    n = len(t)
    nz = noise(n, 1.0, rng)
    howl = sum(reso(nz, b * (1 + 0.28 * wander(n, 0.45, rng)), 9.0) * g for b, g in zip(base, (1.0, 0.7, 0.45)))
    rush = bp(nz, 140, 1300)
    gust = (0.7 + 0.3 * wander(n, 0.8, rng)) * sstep(0, fade[0], t) * (1 - sstep(dur - fade[1], dur, t))
    y = (norm(howl) + 0.7 * norm(rush)) * gust
    return finalize(reverb(y, 2.0, 0.2), peak=peak, tail_db=-70)


def sfx_flight_gust():
    return sfx_wind(4.0, 92, (480, 760, 1150), (0.8, 0.9), 0.8)


def sfx_mist():
    rng = np.random.default_rng(93)
    dur = 3.2
    t = T(dur)
    n = len(t)
    y = reso(noise(n, 1.0, rng), curve(t, [(0, 2500), (1.0, 1500), (3.2, 900)]), 0.8)
    y = norm(y) * curve(t, [(0, 0), (0.6, 1.0), (3.2, 0)])
    return finalize(reverb(y, 2.0, 0.3), peak=0.7)


def sfx_storm_swell():
    rng = np.random.default_rng(94)
    dur = 6.5
    t = T(dur)
    m = Mix(dur)
    m.add(sfx_wind(6.0, 95, (150, 240, 380), (2.0, 1.0)), 0, 0.6)
    m.add(thunder(96, 0.0, 0.8, 6.0), 1.0, 0.7)
    dr = drone((36.7, 55.0), dur, 6, 0.5, seed=97) * curve(t, [(0, 0), (5.0, 1.0), (6.5, 0)])
    m.add(dr, 0, 0.45)
    return finalize(m.buf, drive=0.2)


def sfx_earth_rumble():
    rng = np.random.default_rng(100)
    dur = 4.0
    t = T(dur)
    n = len(t)
    env = curve(t, [(0, 0), (0.25, 1.0), (2.6, 0.9), (4.0, 0)])
    rum = norm(lp(noise(n, 2.0, rng), 140, 4))
    grind = norm(bp(noise(n, 0.5, rng), 180, 1100)) * np.clip(0.5 + 0.8 * wander(n, 30, rng), 0, None)
    sub = np.sin(phase(34 * (1 + 0.06 * wander(n, 2, rng))))
    m = Mix(dur).add((rum + 0.45 * grind + 0.5 * sub) * env)
    for _ in range(7):
        at = rng.uniform(0.1, 2.8)
        k = N(0.05)
        m.add(norm(bp(rng.standard_normal(k), 700, 4000)) * np.exp(-np.arange(k) / N(0.012)), at, 0.4)
    return finalize(reverb(m.buf, 2.2, 0.2), drive=0.4)


def sfx_rock_rise(seed=110):
    rng = np.random.default_rng(seed)
    m = Mix(2.0)
    k = N(0.4)
    tk = np.arange(k) / SR
    m.add(norm(hp(rng.standard_normal(k), 600)) * np.exp(-tk / 0.01), 0, 0.9)
    n = N(1.0)
    t = np.arange(n) / SR
    m.add(norm(bp(rng.standard_normal(n), 220, 3000)) * np.exp(-t / 0.18), 0, 0.6)
    m.add(boom(1.6, 80, 38, 0.35, seed), 0, 0.9)
    m.add(debris_clatter(1.3, 55, rng), 0.05, 0.4)
    return finalize(reverb(m.buf, 1.8, 0.25), drive=0.5)


def sfx_pillar_sink():
    rng = np.random.default_rng(120)
    dur = 2.6
    t = T(dur)
    n = len(t)
    env = curve(t, [(0, 0), (0.3, 1.0), (1.8, 0.8), (2.6, 0)])
    grind = reso(noise(n, 1.0, rng), curve(t, [(0, 900), (2.6, 300)]), 1.2)
    rum = lp(noise(n, 2.0, rng), 120, 4)
    dust = hp(rng.standard_normal(n), 3000) * 0.3
    y = (norm(grind) * np.clip(0.6 + 0.6 * wander(n, 24, rng), 0, None) + norm(rum) + norm(dust) * 0.2) * env
    return finalize(reverb(y, 1.8, 0.2), peak=0.75)


def sfx_coin(variant):
    rng = np.random.default_rng(130 + variant)
    m = Mix(0.8)
    count = (1, 3, 8)[variant]
    span = (0.0, 0.16, 0.45)[variant]
    for j in range(count):
        at = 0 if j == 0 else rng.uniform(0.02, span) if span else 0
        m.add(clink(rng.uniform(2300, 3600), rng.uniform(0.5, 1.0), seed=j), at)
        if variant == 0:
            m.add(clink(rng.uniform(2300, 3600), 0.35, seed=9), 0.085)
    return finalize(reverb(m.buf, 1.0, 0.15), peak=0.8)


def sfx_treasure():
    rng = np.random.default_rng(140)
    dur = 3.4
    t = T(dur)
    m = Mix(dur)

    def dens(r, c):
        return np.sort(np.clip(r.normal(1.0, 0.55, c), 0, 2.6))

    m.add(sparkles(2.8, 70, 1200, 5000, rng, density=dens, vel=(0.2, 0.9)), 0, 0.6)
    for j in range(10):
        m.add(clink(rng.uniform(2200, 3400), rng.uniform(0.3, 0.8), seed=40 + j), rng.uniform(0.0, 1.2), 0.45)
    sw = np.sin(phase(curve(t, [(0, 1000), (1.6, 4000)]))) * curve(t, [(0, 0), (0.8, 1), (1.7, 0)]) \
        * (0.6 + 0.4 * np.sin(TAU * 18 * t))
    m.add(sw, 0, 0.08)
    pad = drone((penta(5, D3), penta(7, D3), penta(8, D3)), dur, 5, 0.45, seed=141) \
        * curve(t, [(0, 0), (0.6, 1.0), (dur, 0)])
    m.add(pad, 0, 0.2)
    return finalize(reverb(m.buf, 2.6, 0.38, bright=0.8))


def sfx_empire_charge():
    rng = np.random.default_rng(150)
    dur = 5.2
    t = T(dur)
    n = len(t)
    m = Mix(dur)
    rise = curve(t, [(0, 1.0), (4.6, 2.0), (5.2, 2.0)])
    bright = curve(t, [(0, 0.35), (4.6, 0.8)])
    chord = np.zeros(n)
    for f in (D3 / 2, D3 * 0.75, D3, D3 * 1.26):
        ph = phase(f * rise)
        for k in range(1, 10):
            chord += bright ** (k - 1) / k * np.sin(k * ph)
    m.add(tail(norm(chord) * curve(t, [(0, 0), (4.8, 1.0), (5.2, 0.6)]), 0.07), 0, 0.55)
    sw = reso(noise(n, 1.0, rng), curve(t, [(0, 300), (5.0, 3200)]), 1.3)
    m.add(tail(norm(sw) * curve(t, [(0, 0), (5.0, 1.0), (5.2, 0.3)]), 0.07), 0, 0.35)
    at, rate = 0.0, 2.0
    while at < 4.9:
        m.add(drum(80, 1.0, 0.35 + 0.65 * at / 4.9, seed=int(at * 100)), at, 0.55)
        at += 1 / rate
        rate = min(16.0, rate * 1.22)
    tr = sparkles(1.6, 40, 2000, 6000, rng, vel=(0.2, 0.7))
    m.add(tr, 3.5, 0.3)
    return finalize(reverb(m.buf, 2.6, 0.3), drive=0.3)


def sfx_empire_finale():
    rng = np.random.default_rng(160)
    m = Mix(8.0)
    m.add(boom(4.0, 60, 26, 1.6, 160), 0, 1.0)
    m.add(gong(58, 9.0, seed=161), 0.02, 0.85)
    for j, i in enumerate((5, 7, 8, 10, 13)):
        m.add(bell(penta(i), 5.0, 0.75, 2.0, seed=162 + j), 0.06 + 0.02 * j, 0.45)
    for j, at in enumerate((0.0, 0.32, 0.64)):
        m.add(drum(70, 1.6, 1.0, seed=170 + j), at, 0.7)
    m.add(sparkles(3.4, 80, 1400, 6000, rng, fall=0.6, vel=(0.2, 0.9)), 0.3, 0.4)
    m.add(thunder(171, 0.0, 0.5, 6.0), 0.4, 0.5)
    return finalize(reverb(m.buf, 4.2, 0.4), drive=0.35)


def sfx_ui_select():
    return finalize(reverb(guzheng(penta(10), 1.2, 1.0, seed=180), 1.2, 0.15), peak=0.75)


def sfx_ui_ready():
    return finalize(reverb(bell(penta(15), 1.8, 1.0, 0.6, seed=181), 1.4, 0.2), peak=0.7)


def sfx_ui_denied():
    rng = np.random.default_rng(182)
    m = Mix(0.4)
    for j, at in enumerate((0.0, 0.11)):
        t = T(0.18)
        f0 = 620 * (1, 0.94)[j]
        y = sum(a * np.exp(-t / d) * np.sin(TAU * f0 * r * t) for r, a, d in ((1, 1, 0.05), (2.3, 0.5, 0.03),
                                                                              (3.9, 0.25, 0.018)))
        y += hp(rng.standard_normal(len(t)), 2000) * np.exp(-t / 0.002) * 0.4
        m.add(norm(y), at, 1.0 - 0.25 * j)
    return finalize(reverb(m.buf, 0.8, 0.12), peak=0.7)


# ----------------------------------------------------------------------------- catalogue

# event -> (category, volume, min_distance, max_distance, [(file, generator), ...])
SOUNDS = {
    "mythos.long.roar": ("neutral", 1.0, 12, 96, [("long_roar", sfx_roar)]),
    "mythos.long.roar_short": ("neutral", 1.0, 10, 80, [("long_roar_short", sfx_roar_short)]),
    "mythos.long.growl": ("neutral", 0.5, 4, 24, [("long_growl", sfx_growl)]),
    "mythos.long.pearl": ("neutral", 0.9, 8, 48, [("long_pearl", sfx_pearl)]),
    "mythos.long.emerge": ("neutral", 1.0, 10, 64, [("long_emerge", sfx_emerge)]),
    "mythos.long.whoosh": ("neutral", 0.8, 6, 40, [("long_whoosh", sfx_whoosh)]),
    "mythos.long.farewell": ("neutral", 0.9, 8, 48, [("long_farewell", sfx_farewell)]),
    "mythos.long.vanish": ("neutral", 0.8, 6, 40, [("long_vanish", sfx_vanish)]),
    "mythos.long.slam": ("neutral", 1.0, 12, 80, [("long_slam", sfx_slam)]),
    "mythos.long.ritual": ("neutral", 0.9, 8, 56, [("long_ritual", sfx_ritual)]),
    "mythos.sfx.guzheng": ("neutral", 0.9, 8, 48, [("guzheng_phrase", sfx_guzheng_phrase)]),
    "mythos.sfx.bell": ("neutral", 0.8, 8, 48, [("bell", sfx_bell)]),
    "mythos.sfx.gong": ("neutral", 1.0, 16, 96, [("gong", sfx_gong)]),
    "mythos.sfx.drum": ("neutral", 1.0, 12, 80, [("drum", sfx_drum)]),
    "mythos.sfx.ascend": ("neutral", 0.9, 10, 64, [("ascend", sfx_ascend)]),
    "mythos.sfx.mist": ("neutral", 0.5, 6, 32, [("mist", sfx_mist)]),
    "mythos.sfx.flight": ("neutral", 0.55, 4, 24, [("flight_gust", sfx_flight_gust)]),
    "mythos.sfx.thunder": ("weather", 1.0, 24, 160, [("thunder_1", lambda: thunder(81, 1.0, 0.0)),
                                                      ("thunder_2", lambda: thunder(82, 0.6, 0.3)),
                                                      ("thunder_3", lambda: thunder(83, 0.0, 0.7))]),
    "mythos.sfx.lightning": ("weather", 1.0, 16, 128, [("lightning_1", lambda: sfx_lightning(84)),
                                                        ("lightning_2", lambda: sfx_lightning(85))]),
    "mythos.sfx.rain": ("weather", 0.7, 16, 64, [("rain", sfx_rain)]),
    "mythos.sfx.wind": ("weather", 0.7, 12, 64, [("wind", sfx_wind)]),
    "mythos.sfx.storm": ("weather", 0.9, 24, 128, [("storm_swell", sfx_storm_swell)]),
    "mythos.sfx.earth": ("neutral", 1.0, 12, 80, [("earth_rumble", sfx_earth_rumble)]),
    "mythos.sfx.rock": ("neutral", 1.0, 10, 72, [("rock_rise_1", lambda: sfx_rock_rise(110)),
                                                 ("rock_rise_2", lambda: sfx_rock_rise(111))]),
    "mythos.sfx.sink": ("neutral", 0.6, 8, 48, [("pillar_sink", sfx_pillar_sink)]),
    "mythos.sfx.coin": ("neutral", 0.7, 4, 24, [("coin_1", lambda: sfx_coin(0)), ("coin_2", lambda: sfx_coin(1)),
                                                ("coin_3", lambda: sfx_coin(2))]),
    "mythos.sfx.treasure": ("neutral", 0.9, 8, 48, [("treasure", sfx_treasure)]),
    "mythos.sfx.empire_charge": ("neutral", 1.0, 16, 128, [("empire_charge", sfx_empire_charge)]),
    "mythos.sfx.empire_finale": ("neutral", 1.0, 24, 160, [("empire_finale", sfx_empire_finale)]),
    "mythos.ui.select": ("ui", 0.6, 1, 16, [("ui_select", sfx_ui_select)]),
    "mythos.ui.ready": ("ui", 0.55, 1, 16, [("ui_ready", sfx_ui_ready)]),
    "mythos.ui.denied": ("ui", 0.5, 1, 16, [("ui_denied", sfx_ui_denied)]),
}

SOUND_DIR = "sounds/mythos"


def write_ogg(x, path, q=4):
    with tempfile.TemporaryDirectory() as d:
        w = os.path.join(d, "a.wav")
        wavfile.write(w, SR, (np.clip(x, -1, 1) * 32767).astype(np.int16))
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", w, "-ac", "1", "-c:a", "libvorbis",
                        "-q:a", str(q), path], check=True)


def sound_definitions():
    defs = {}
    for ev, (cat, vol, dmin, dmax, files) in SOUNDS.items():
        defs[ev] = {"category": cat, "min_distance": float(dmin), "max_distance": float(dmax),
                    "sounds": [{"name": f"{SOUND_DIR}/{f}", "volume": vol, "load_on_low_memory": True}
                               for f, _ in files]}
    return {"format_version": "1.20.20", "sound_definitions": defs}


def render_all(rp_dir, cache_dir=None, only=None, log=print):
    """Render every sound into <rp>/sounds/mythos. Rendering is deterministic, so an
    unchanged cache copy is reused when present."""
    out = os.path.join(rp_dir, SOUND_DIR)
    os.makedirs(out, exist_ok=True)
    stats = {}
    for ev, (_, _, _, _, files) in SOUNDS.items():
        for f, gen in files:
            if only and f not in only:
                continue
            dst = os.path.join(out, f + ".ogg")
            src = os.path.join(cache_dir, f + ".ogg") if cache_dir else None
            if src and os.path.exists(src) and not only:
                with open(src, "rb") as a, open(dst, "wb") as b:
                    b.write(a.read())
                continue
            x = gen()
            assert np.all(np.isfinite(x)), f
            write_ogg(x, dst)
            if cache_dir:
                os.makedirs(cache_dir, exist_ok=True)
                with open(dst, "rb") as a, open(src, "wb") as b:
                    b.write(a.read())
            stats[f] = (len(x) / SR, float(np.sqrt(np.mean(x * x))))
            log(f"  {f:18s} {len(x) / SR:5.2f}s  rms {stats[f][1]:.3f}")
    return stats


if __name__ == "__main__":
    import sys
    import time

    t0 = time.time()
    render_all(sys.argv[1] if len(sys.argv) > 1 else "/tmp/claude-0/s/367061066821/scratchpad/snd",
               only=set(sys.argv[2:]) or None)
    print(f"done in {time.time() - t0:.1f}s")
