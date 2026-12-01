"""Procedurally synthesises every Elemental Arts sound and writes
sounds/sound_definitions.json. Requires numpy and ffmpeg (libvorbis).

Each sound is layered from a few physical ingredients so that impacts read as
heavy and rocky rather than "synth-y":
  * sub thumps (pitch-dropping sines) for weight,
  * band-limited noise bodies for mass,
  * transient cracks and dense crackle (many tiny rock clicks) for texture,
  * damped resonant partials for stone "knocks" and bells,
  * a synthetic convolution reverb for size.
All sounds are mono so Bedrock can position them in 3D.
"""
from __future__ import annotations

import json
import os
import subprocess
import tempfile
import wave
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
RP = os.path.join(ROOT, 'packs', 'resource_packs', 'elemental_arts_rp')
OUT = os.path.join(RP, 'sounds', 'elemarts')
SR = 44100


def T(d):
    return np.arange(int(d * SR)) / SR


def noise(d, seed):
    return np.random.default_rng(seed).standard_normal(int(d * SR))


def spectral(x, lo=None, hi=None, slope=24.0):
    """Zero-phase band filter in the frequency domain with soft (dB/oct) skirts."""
    n = len(x)
    X = np.fft.rfft(x)
    f = np.fft.rfftfreq(n, 1 / SR)
    g = np.ones_like(f)
    f = np.maximum(f, 1.0)
    if lo:
        g *= np.where(f < lo, (f / lo) ** (slope / 6.0), 1.0)
    if hi:
        g *= np.where(f > hi, (hi / f) ** (slope / 6.0), 1.0)
    return np.fft.irfft(X * g, n)


def sweep_filter(x, lo_fn, hi_fn, frame=2048, hop=512):
    """Time-varying band filter via STFT; lo_fn/hi_fn map time (s) -> Hz."""
    win = np.hanning(frame)
    out = np.zeros(len(x) + frame)
    norm = np.zeros(len(x) + frame)
    pad = np.concatenate([x, np.zeros(frame)])
    f = np.maximum(np.fft.rfftfreq(frame, 1 / SR), 1.0)
    for start in range(0, len(x), hop):
        seg = pad[start:start + frame] * win
        t = (start + frame / 2) / SR
        lo, hi = lo_fn(t), hi_fn(t)
        g = np.where(f < lo, (f / lo) ** 4, 1.0) * np.where(f > hi, (hi / f) ** 4, 1.0)
        y = np.fft.irfft(np.fft.rfft(seg) * g, frame) * win
        out[start:start + frame] += y
        norm[start:start + frame] += win ** 2
    return (out / np.maximum(norm, 1e-3))[:len(x)]


def env(d, attack=0.005, tau=0.2, hold=0.0):
    t = T(d)
    a = np.clip(t / max(attack, 1e-4), 0, 1)
    dec = np.where(t < attack + hold, 1.0, np.exp(-(t - attack - hold) / tau))
    return a * dec


def swell(d, peak, tau_out=0.15, curve=2.0):
    t = T(d)
    up = np.clip(t / peak, 0, 1) ** curve
    down = np.where(t > peak, np.exp(-(t - peak) / tau_out), 1.0)
    return up * down


def thump(d, f0, f1, tau, seed=0, drive=1.6):
    t = T(d)
    freq = f1 + (f0 - f1) * np.exp(-t / (tau * 0.5))
    ph = 2 * np.pi * np.cumsum(freq) / SR
    y = np.sin(ph) * np.exp(-t / tau)
    y *= np.clip(t / 0.003, 0, 1)
    return np.tanh(y * drive) / np.tanh(drive)


def crack(d, seed, hp=1800, tau=0.025):
    n = noise(d, seed)
    return spectral(n, hp, 12000) * env(d, 0.0005, tau)


def resonant(d, freqs, taus, amps, seed=0):
    t = T(d)
    r = np.random.default_rng(seed)
    y = np.zeros_like(t)
    for f, tau, a in zip(freqs, taus, amps):
        y += a * np.sin(2 * np.pi * f * t + r.random() * 6.28) * np.exp(-t / tau)
    return y * np.clip(t / 0.001, 0, 1)


def crackle(d, seed, density_fn, lo=1500, hi=7000, click_len=(0.004, 0.018), amp_fn=None):
    """Many small rock clicks; density_fn(t) -> clicks per second."""
    r = np.random.default_rng(seed)
    n = int(d * SR)
    y = np.zeros(n + SR // 10)
    t = 0.0
    while t < d:
        rate = max(density_fn(t), 0.5)
        t += r.exponential(1 / rate)
        if t >= d:
            break
        ln = r.uniform(*click_len)
        m = int(ln * SR)
        c = r.standard_normal(m) * np.exp(-np.arange(m) / (m * 0.3))
        amp = (amp_fn(t) if amp_fn else 1.0) * r.uniform(0.3, 1.0)
        i = int(t * SR)
        y[i:i + m] += c * amp
    y = y[:n]
    return spectral(y, lo, hi)


def reverb(x, tail=1.2, mix=0.3, seed=99, damp=3000):
    n = int(tail * SR)
    ir = noise(tail, seed) * np.exp(-T(tail) / (tail / 5.5))
    ir = spectral(ir, 80, damp)
    ir[:int(0.012 * SR)] = 0
    ir /= np.sqrt(np.sum(ir ** 2)) + 1e-9
    L = len(x) + n
    nfft = 1 << (L - 1).bit_length()
    wet = np.fft.irfft(np.fft.rfft(x, nfft) * np.fft.rfft(ir, nfft), nfft)[:L]
    dry = np.concatenate([x, np.zeros(n)])
    return dry * (1 - mix) + wet * mix * 1.5


def place(dst, src, at):
    i = int(at * SR)
    end = min(len(dst), i + len(src))
    dst[i:end] += src[:end - i]
    return dst


def mobile_eq(x):
    """Tames sub-bass (phone speakers cannot reproduce it and it eats headroom)
    and adds presence so impacts stay punchy on small speakers."""
    n = len(x)
    X = np.fft.rfft(x)
    f = np.maximum(np.fft.rfftfreq(n, 1 / SR), 1.0)
    g = np.where(f < 35, (f / 35) ** 2, 1.0)                       # rumble high-pass
    shelf = np.clip((np.log2(f) - np.log2(90)) / (np.log2(260) - np.log2(90)), 0, 1)
    g *= 0.42 + 0.58 * shelf                                        # ~-7.5 dB low shelf
    g *= 1 + 0.55 * np.exp(-((np.log2(f) - np.log2(1600)) / 1.1) ** 2)  # presence bump
    g *= 1 + 0.35 * np.exp(-((np.log2(f) - np.log2(320)) / 0.8) ** 2)   # chest/body
    return np.fft.irfft(X * g, n)


def finish(x, peak_db=-1.0, drive=1.3, fade=0.03):
    x = mobile_eq(x)
    x = np.tanh(x / (np.max(np.abs(x)) + 1e-9) * drive) / np.tanh(drive)
    n = int(fade * SR)
    if n and len(x) > n:
        x[-n:] *= np.linspace(1, 0, n)
    # trim trailing silence below -60 dB
    thr = 10 ** (-60 / 20)
    nz = np.where(np.abs(x) > thr)[0]
    if len(nz):
        x = x[:nz[-1] + int(0.02 * SR)]
    return x / (np.max(np.abs(x)) + 1e-9) * 10 ** (peak_db / 20)


# ----------------------------------------------------------------------------
# Recipes
# ----------------------------------------------------------------------------

def s_boulder_form(seed=1):
    d = 0.75
    y = np.zeros(int(d * SR))
    grind = sweep_filter(noise(d, seed), lambda t: 200 + t * 600, lambda t: 500 + t * 3200)
    grind *= swell(d, 0.5, 0.1, 1.5) * (0.6 + 0.4 * np.abs(spectral(noise(d, seed + 1), None, 18)) * 3)
    y += grind * 0.7
    y += crackle(d, seed + 2, lambda t: 40 + t * 260, 1200, 6000, amp_fn=lambda t: 0.4 + t) * 1.6
    y += np.sin(2 * np.pi * 70 * T(d)) * swell(d, 0.5, 0.15) * 0.35
    lock = thump(0.3, 140, 55, 0.07, drive=2.2) + crack(0.3, seed + 3, 1200, 0.015) * 0.6
    place(y, lock * 1.3, 0.48)
    return finish(reverb(y, 0.6, 0.2))


def s_boulder_launch(seed=2):
    d = 0.9
    y = np.zeros(int(d * SR))
    whoosh = sweep_filter(noise(d, seed), lambda t: 300 - t * 150, lambda t: 2400 - t * 2000) * swell(d, 0.12, 0.22, 1.2)
    y += whoosh * 0.9
    y += thump(d, 110, 38, 0.2, drive=2.0) * 1.1
    y += crack(d, seed + 1, 2000, 0.02) * 0.8
    y += crackle(d, seed + 2, lambda t: 120 * np.exp(-t * 6), 1500, 6000) * 1.2
    return finish(reverb(y, 0.7, 0.22))


def s_impact(seed, d=1.8, sub=(62, 28), body_hi=900, size=1.0):
    y = np.zeros(int(d * SR))
    y += thump(d, sub[0], sub[1], 0.42 * size, drive=2.4) * 1.3
    body = spectral(noise(d, seed), 40, body_hi) * env(d, 0.002, 0.28 * size)
    y += body * 1.4
    y += crack(d, seed + 1, 1800, 0.03) * 1.1
    y += crack(d, seed + 2, 900, 0.06) * 0.6
    y += crackle(d, seed + 3, lambda t: 420 * np.exp(-t * 2.4 / size), 1400, 6500,
                 amp_fn=lambda t: np.exp(-t * 1.6 / size)) * 1.5
    y += resonant(d, [180, 310, 470], [0.18, 0.12, 0.08], [0.25, 0.18, 0.12], seed) * 0.6
    return finish(reverb(y, 1.1 * size, 0.28), drive=1.6)


def s_rupture_crack(seed=10):
    d = 0.6
    y = np.zeros(int(d * SR))
    for k, at in enumerate((0.0, 0.025, 0.06)):
        place(y, crack(0.2, seed + k, 1500 + k * 400, 0.018) * (1 - k * 0.2), at)
    y += resonant(d, [880, 1490, 2350, 3120], [0.08, 0.06, 0.04, 0.03], [0.4, 0.3, 0.2, 0.12], seed) * 0.5
    y += thump(d, 120, 50, 0.08, drive=2.0) * 0.8
    y += crackle(d, seed + 5, lambda t: 300 * np.exp(-t * 8), 1500, 7000) * 0.9
    return finish(reverb(y, 0.5, 0.2))


def s_rupture_spike(seed):
    d = 0.7
    y = np.zeros(int(d * SR))
    rise = sweep_filter(noise(0.12, seed), lambda t: 300 + t * 3000, lambda t: 900 + t * 9000) * swell(0.12, 0.1, 0.02)
    place(y, rise * 0.7, 0.0)
    place(y, thump(0.5, 105 + seed % 3 * 10, 48, 0.12, drive=2.4) * 1.3, 0.08)
    place(y, crack(0.3, seed + 1, 1600, 0.02) * 0.9, 0.08)
    place(y, crackle(0.5, seed + 2, lambda t: 500 * np.exp(-t * 9), 1300, 6000) * 1.4, 0.08)
    return finish(reverb(y, 0.6, 0.22), drive=1.5)


def s_rumble(seed=20, d=1.5):
    t = T(d)
    base = spectral(noise(d, seed), 25, 160)
    am = 0.6 + 0.4 * np.sin(2 * np.pi * (9 + 3 * np.sin(2 * np.pi * 0.7 * t)) * t)
    y = base * am * swell(d, 0.35, 0.6, 1.2) * 2.0
    y += np.sin(2 * np.pi * 38 * t) * swell(d, 0.3, 0.5) * 0.5
    y += crackle(d, seed + 1, lambda tt: 60 + 80 * np.sin(np.pi * tt / d), 900, 4000) * 0.6
    return finish(y, drive=1.4)


def knock(seed, f=900):
    d = 0.25
    return (resonant(d, [f, f * 1.63, f * 2.41], [0.05, 0.035, 0.02], [0.6, 0.35, 0.2], seed) +
            crack(d, seed, 2000, 0.008) * 0.5 + thump(d, 160, 80, 0.04) * 0.5)


def s_armor_assemble(seed=30):
    d = 1.4
    y = np.zeros(int(d * SR))
    times = [0.05, 0.2, 0.32, 0.42, 0.5, 0.57, 0.63]
    for k, at in enumerate(times):
        place(y, knock(seed + k, 650 + k * 90) * (0.6 + k * 0.06), at)
    t = T(d)
    hum = sum(np.sin(2 * np.pi * f * t) * a for f, a in ((110, 0.5), (220, 0.3), (330, 0.18), (440.5, 0.08)))
    hum *= swell(d, 0.75, 0.35, 1.5) * (0.85 + 0.15 * np.sin(2 * np.pi * 6 * t))
    y += spectral(hum, None, 1200) * 0.55
    place(y, thump(0.6, 130, 45, 0.16, drive=2.4) * 1.4 + crack(0.6, seed + 20, 1200, 0.03) * 0.5, 0.72)
    place(y, resonant(0.6, [523, 784, 1046], [0.3, 0.22, 0.15], [0.3, 0.2, 0.15], seed) * 0.5, 0.72)
    return finish(reverb(y, 0.9, 0.3))


def s_armor_hit(seed=40):
    d = 0.45
    y = resonant(d, [1850, 2770, 3930], [0.07, 0.05, 0.03], [0.5, 0.35, 0.2], seed)
    y += crack(d, seed + 1, 2500, 0.01) * 0.7
    y += thump(d, 200, 90, 0.05) * 0.6
    y += crackle(d, seed + 2, lambda t: 200 * np.exp(-t * 10), 1500, 7000) * 0.8
    return finish(reverb(y, 0.4, 0.2))


def s_armor_shatter(seed=45):
    d = 1.1
    y = np.zeros(int(d * SR))
    y += spectral(noise(d, seed), 300, 6000) * env(d, 0.001, 0.12) * 1.2
    y += crackle(d, seed + 1, lambda t: 900 * np.exp(-t * 4), 1500, 8000, amp_fn=lambda t: np.exp(-t * 3)) * 1.8
    y += resonant(d, [740, 1210, 1890, 2650], [0.15, 0.1, 0.07, 0.05], [0.4, 0.3, 0.2, 0.1], seed) * 0.5
    y += thump(d, 150, 55, 0.12, drive=2.0)
    return finish(reverb(y, 0.8, 0.28))


def s_grasp_emerge(seed=50):
    d = 1.3
    y = np.zeros(int(d * SR))
    y += sweep_filter(noise(d, seed), lambda t: 40, lambda t: 120 + t * 900) * swell(d, 0.55, 0.3, 1.6) * 2.2
    y += crackle(d, seed + 1, lambda t: 50 + 600 * (t / 0.55) ** 2 if t < 0.55 else 600 * np.exp(-(t - 0.55) * 6), 1000, 6000) * 1.6
    burst = thump(0.8, 90, 36, 0.25, drive=2.4) * 1.4 + spectral(noise(0.8, seed + 2), 40, 700) * env(0.8, 0.002, 0.2) * 1.2
    place(y, burst, 0.5)
    return finish(reverb(y, 0.9, 0.25))


def s_grasp_clench(seed=60):
    d = 0.8
    y = np.zeros(int(d * SR))
    y += thump(d, 120, 42, 0.16, drive=2.6) * 1.3
    y += crackle(d, seed, lambda t: 1500 * np.exp(-t * 7), 900, 5000, click_len=(0.006, 0.03)) * 2.2
    y += spectral(noise(d, seed + 1), 150, 1500) * env(d, 0.003, 0.09) * 0.9
    place(y, knock(seed + 2, 420) * 0.6, 0.0)
    return finish(reverb(y, 0.6, 0.22), drive=1.7)


def s_grasp_crush(seed=70):
    d = 0.55
    t = T(d)
    y = sweep_filter(noise(d, seed), lambda tt: 200, lambda tt: 1800) * swell(d, 0.2, 0.2)
    y *= 0.5 + 0.5 * (np.sin(2 * np.pi * 34 * t) > 0)
    y += np.sin(2 * np.pi * (70 + 6 * np.sin(2 * np.pi * 5 * t)) * t) * swell(d, 0.15, 0.25) * 0.5
    y += crackle(d, seed + 1, lambda tt: 260, 1000, 5000) * 0.9
    return finish(y, drive=1.6)


def s_meteor_fall(seed=80):
    d = 1.1
    y = sweep_filter(noise(d, seed), lambda t: 200 + 300 * (1 - t), lambda t: 3000 - t * 2300) * swell(d, 0.9, 0.1, 1.4) * 1.6
    y += crackle(d, seed + 1, lambda t: 80 + 300 * t, 1500, 7000) * 0.8
    y += spectral(noise(d, seed + 2), 30, 150) * swell(d, 0.95, 0.1, 2) * 1.2
    return finish(y)


def s_ult_charge(seed=90):
    d = 3.3
    t = T(d)
    f = 38 + 44 * (t / d) ** 1.6
    ph = 2 * np.pi * np.cumsum(f) / SR
    drone = np.sin(ph) + 0.5 * np.sin(2 * ph + 0.3) + 0.3 * np.sin(3 * ph + 1.1)
    y = drone * swell(d, 3.0, 0.2, 1.3) * 0.8
    y += spectral(noise(d, seed), 25, 220) * swell(d, 3.0, 0.2, 1.1) * 1.6 * (0.7 + 0.3 * np.sin(2 * np.pi * 7 * t))
    y += spectral(noise(d, seed + 1), 3000, 7000) * swell(d, 3.1, 0.1, 3.0) * 0.35
    y += crackle(d, seed + 2, lambda tt: 30 + 400 * (tt / d) ** 2, 1000, 6000) * 1.0
    for k, at in enumerate(np.linspace(0.4, 2.9, 6)):
        place(y, thump(0.4, 90, 40, 0.1, drive=2) * (0.3 + 0.12 * k), at)
    return finish(reverb(y, 1.4, 0.25), drive=1.4)


def s_ult_fault(seed=100):
    d = 1.7
    y = np.zeros(int(d * SR))
    y += crackle(d, seed, lambda t: 1600 * np.exp(-((t - 0.5) / 0.45) ** 2) + 100, 800, 7000, click_len=(0.003, 0.02)) * 2.4
    y += sweep_filter(noise(d, seed + 1), lambda t: 120 + 200 * t, lambda t: 400 + 1400 * t) * swell(d, 0.4, 0.5) * 1.1
    y += s_rumble(seed + 2, d) * 0.7
    for k, at in enumerate((0.05, 0.2, 0.38, 0.6)):
        place(y, crack(0.2, seed + 10 + k, 1300, 0.03) * 0.8, at)
    return finish(reverb(y, 1.0, 0.25))


def s_ult_uplift(seed=110):
    d = 2.0
    y = np.zeros(int(d * SR))
    for k, at in enumerate((0.0, 0.14, 0.3, 0.45)):
        place(y, thump(1.0, 95 - k * 6, 34, 0.3, drive=2.4) * (1.2 - k * 0.12), at)
        place(y, crack(0.3, seed + k, 1200, 0.04) * 0.7, at)
    y += sweep_filter(noise(d, seed + 5), lambda t: 30, lambda t: 300 + 600 * np.exp(-t * 2)) * swell(d, 0.25, 0.8, 1.0) * 2.0
    y += crackle(d, seed + 6, lambda t: 700 * np.exp(-t * 2.2), 1000, 6000, amp_fn=lambda t: np.exp(-t)) * 1.5
    return finish(reverb(y, 1.5, 0.3), drive=1.6)


def s_ult_collapse(seed=120):
    d = 4.5
    y = np.zeros(int(d * SR))
    y += thump(d, 58, 20, 1.2, drive=3.0) * 1.6
    y += spectral(noise(d, seed), 30, 700) * env(d, 0.002, 0.55) * 1.8
    y += spectral(noise(d, seed + 1), 600, 3000) * env(d, 0.001, 0.12) * 0.8
    for k, at in enumerate((0.0, 0.03, 0.08, 0.17)):
        place(y, crack(0.3, seed + 2 + k, 1200, 0.05) * (1.1 - k * 0.2), at)
    y += crackle(d, seed + 8, lambda t: 700 * np.exp(-t * 0.9), 900, 6000, amp_fn=lambda t: np.exp(-t * 0.7),
                 click_len=(0.005, 0.03)) * 2.0
    for k, at in enumerate((0.9, 1.5, 2.2)):
        place(y, thump(0.8, 70, 30, 0.25, drive=2) * (0.5 - k * 0.12), at)
    return finish(reverb(y, 2.6, 0.35, damp=2200), drive=1.8)


def s_ui_open(seed=130):
    d = 0.45
    y = resonant(d, [880, 1320, 1760], [0.18, 0.14, 0.1], [0.35, 0.25, 0.15], seed)
    place(y, knock(seed, 700) * 0.6, 0.0)
    return finish(reverb(y, 0.5, 0.25))


def bell(f, d=1.4, seed=0):
    return resonant(d, [f, f * 2.76, f * 5.40, f * 8.93], [0.7, 0.35, 0.18, 0.09], [0.6, 0.35, 0.22, 0.1], seed)


def s_ui_unlock(seed=140):
    d = 1.6
    y = np.zeros(int(d * SR))
    y += bell(330, d, seed) + bell(495, d, seed + 1) * 0.6
    y += spectral(noise(d, seed + 2), 4000, 9000) * swell(d, 0.08, 0.4) * 0.15
    y += thump(d, 110, 50, 0.2) * 0.6
    return finish(reverb(y, 1.2, 0.3))


def s_ui_evolve(seed=150):
    d = 2.2
    y = np.zeros(int(d * SR))
    for k, (f, at) in enumerate(((262, 0.0), (330, 0.14), (392, 0.28), (523, 0.42))):
        place(y, bell(f, 1.6, seed + k) * (0.6 + 0.1 * k), at)
    place(y, thump(1.0, 100, 38, 0.35, drive=2.4) * 1.2 + spectral(noise(1.0, seed + 9), 40, 600) * env(1.0, 0.002, 0.2), 0.42)
    y += spectral(noise(d, seed + 5), 3500, 9000) * swell(d, 0.5, 0.6, 2.0) * 0.2
    return finish(reverb(y, 1.5, 0.32))


def s_ui_deny(seed=160):
    d = 0.4
    y = np.zeros(int(d * SR))
    place(y, knock(seed, 260) + thump(0.25, 110, 70, 0.05), 0.0)
    place(y, knock(seed + 1, 220) + thump(0.25, 100, 60, 0.05), 0.11)
    return finish(y)


def s_ult_ready(seed=170):
    d = 1.0
    y = np.zeros(int(d * SR))
    for k, (f, at) in enumerate(((392, 0.0), (523, 0.08), (784, 0.16))):
        place(y, bell(f, 0.8, seed + k) * 0.5, at)
    y += spectral(noise(d, seed + 4), 4000, 10000) * swell(d, 0.2, 0.3) * 0.18
    return finish(reverb(y, 0.9, 0.3))


SOUNDS = {
    # event id: (files[(name, fn)], category, min_distance, max_distance, volume)
    'elemarts.earth.boulder.form': ([('boulder_form', lambda: s_boulder_form(1))], 16, 1.0),
    'elemarts.earth.boulder.launch': ([('boulder_launch', lambda: s_boulder_launch(2))], 24, 1.0),
    'elemarts.earth.boulder.impact': ([(f'boulder_impact{i}', (lambda i=i: s_impact(200 + i * 7))) for i in range(1, 4)], 48, 1.0),
    'elemarts.earth.rupture.crack': ([('rupture_crack', lambda: s_rupture_crack(10))], 32, 1.0),
    'elemarts.earth.rupture.spike': ([(f'rupture_spike{i}', (lambda i=i: s_rupture_spike(300 + i))) for i in range(1, 4)], 32, 0.9),
    'elemarts.earth.rupture.rumble': ([('rupture_rumble', lambda: s_rumble(20))], 32, 1.0),
    'elemarts.earth.armor.assemble': ([('armor_assemble', lambda: s_armor_assemble(30))], 24, 1.0),
    'elemarts.earth.armor.hit': ([('armor_hit', lambda: s_armor_hit(40))], 24, 1.0),
    'elemarts.earth.armor.shatter': ([('armor_shatter', lambda: s_armor_shatter(45))], 32, 1.0),
    'elemarts.earth.grasp.emerge': ([('grasp_emerge', lambda: s_grasp_emerge(50))], 40, 1.0),
    'elemarts.earth.grasp.clench': ([('grasp_clench', lambda: s_grasp_clench(60))], 32, 1.0),
    'elemarts.earth.grasp.crush': ([('grasp_crush', lambda: s_grasp_crush(70))], 24, 0.8),
    'elemarts.earth.grasp.slam': ([('grasp_slam', lambda: s_impact(400, 2.2, (55, 24), 700, 1.3))], 56, 1.0),
    'elemarts.earth.meteor.fall': ([('meteor_fall', lambda: s_meteor_fall(80))], 64, 1.0),
    'elemarts.earth.meteor.impact': ([(f'meteor_impact{i}', (lambda i=i: s_impact(500 + i * 11, 2.0, (50, 22), 800, 1.25))) for i in range(1, 3)], 72, 1.0),
    'elemarts.earth.ult.charge': ([('ult_charge', lambda: s_ult_charge(90))], 64, 1.0),
    'elemarts.earth.ult.fault': ([('ult_fault', lambda: s_ult_fault(100))], 64, 1.0),
    'elemarts.earth.ult.uplift': ([('ult_uplift', lambda: s_ult_uplift(110))], 72, 1.0),
    'elemarts.earth.ult.collapse': ([('ult_collapse', lambda: s_ult_collapse(120))], 96, 1.0),
    'elemarts.earth.ult.aftershock': ([('ult_aftershock', lambda: s_rumble(125, 1.6))], 64, 0.9),
    'elemarts.ui.open': ([('ui_open', lambda: s_ui_open(130))], 8, 0.7),
    'elemarts.ui.unlock': ([('ui_unlock', lambda: s_ui_unlock(140))], 16, 1.0),
    'elemarts.ui.evolve': ([('ui_evolve', lambda: s_ui_evolve(150))], 16, 1.0),
    'elemarts.ui.deny': ([('ui_deny', lambda: s_ui_deny(160))], 8, 0.8),
    'elemarts.ui.ult_ready': ([('ult_ready', lambda: s_ult_ready(170))], 8, 0.8),
}


def write_ogg(x, path):
    pcm = (np.clip(x, -1, 1) * 32767).astype('<i2')
    with tempfile.NamedTemporaryFile(suffix='.wav', delete=False) as tmp:
        wav = tmp.name
    with wave.open(wav, 'wb') as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(pcm.tobytes())
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', wav, '-fflags', '+bitexact', '-flags:a', '+bitexact', '-c:a', 'libvorbis',
                    '-q:a', '5', '-ac', '1', '-serial_offset', '1', path], check=True)
    os.unlink(wav)


def main():
    os.makedirs(OUT, exist_ok=True)
    defs = {}
    total = 0
    from gen_water_sounds import WATER_SOUNDS  # element sound sets live in their own modules
    all_sounds = {**SOUNDS, **WATER_SOUNDS}
    for event, (files, max_dist, vol) in all_sounds.items():
        entries = []
        for name, fn in files:
            x = fn()
            path = os.path.join(OUT, f'{name}.ogg')
            write_ogg(x, path)
            total += os.path.getsize(path)
            entries.append({'name': f'sounds/elemarts/{name}', 'volume': vol, 'load_on_low_memory': True})
        defs[event] = {'category': 'player', 'min_distance': 2.0, 'max_distance': float(max_dist), 'sounds': entries}
    with open(os.path.join(RP, 'sounds', 'sound_definitions.json'), 'w') as f:
        json.dump({'format_version': '1.20.20', 'sound_definitions': defs}, f, indent=1)
    print(f'sounds ok: {len(defs)} events, {sum(len(v[0]) for v in all_sounds.values())} files, {total / 1024:.0f} KiB')


if __name__ == '__main__':
    main()
