"""
ambience.py -- storm, cathedral interior and high-altitude air beds.

The storm bed (wind + rain) is synthesised as white noise sculpted by a
time-varying spectral mask in the STFT domain:
  * wind  = pinkish broadband base x gust envelope x (1 + several moving,
            resonant 'howl' peaks whose centre frequencies wander slowly)
  * rain  = (white noise + Poisson droplet transients) x hiss-shaped mask
  * both are multiplied by a time-varying low-pass 'muffle' curve and gains
    that follow the picture: exterior (full), interior 11-35 s (muffled and
    low), aerial (stronger rushing wind), into the clouds (sweep down, gone).
Interior layers (drips, splashes, rain falling through the broken roof, a
whistle through broken windows) are discrete events sent to the cathedral
reverb. The sky bed is thin, airy high-band noise with slow swells.
"""
from __future__ import annotations

import numpy as np
from scipy import signal

from synth import (ns, tvec, rng, white, colored, sparse_impulses, env_smooth,
                   smooth_random, smooth_random_at, interp_at, spectral_filter,
                   lorentz, lp_curve, hp_curve, highpass, bandpass, lowpass,
                   tv_biquad, phase_cycles)
from mix import Bus


def _shot_start(tl, word, default):
    for s in tl.shots:
        if word in s.get("id", "").lower():
            return float(s["start"])
    return default


def storm_automation(tl):
    """Gain / muffle automation (lists of (t, value)) driven by the cue sheet."""
    A = tl.anchors()
    s0, I, E = A["storm_start"], A["interior"], A["exterior"]
    AE, C, SE = A["aerial"], A["clouds"], A["storm_end"]
    appr = _shot_start(tl, "approach", 7.0)
    x = 0.06  # picture cuts -> fast (but click-free) sound cuts
    wind = [(s0, 0.0), (s0 + 1.5, 1.0), (I - x, 1.05), (I + x, 0.40), (E - x, 0.40),
            (E + x, 1.15), (AE - x, 1.15), (AE + 0.2, 1.45), (C, 1.45), (C + 0.35, 0.9),
            (SE, 0.0)]
    rain = [(s0, 0.0), (s0 + 1.2, 0.85), (appr, 0.9), (appr + 0.8, 1.12), (I - x, 1.12),
            (I + x, 0.16), (E - x, 0.16), (E + x, 1.1), (AE - x, 1.1), (AE + 0.2, 0.8),
            (C, 0.8), (SE - 0.3, 0.0)]
    cutoff = [(s0, 16000), (I - x, 16000), (I + x, 480), (E - x, 480), (E + x, 16000),
              (C, 16000), (C + 0.45, 380), (SE, 150)]
    interior = [(0, 0), (I - x, 0), (I + x, 1), (E - x, 1), (E + x, 0)]
    return dict(wind=wind, rain=rain, cutoff=cutoff, interior=interior)


def storm_wind(dur, auto, seed=100):
    n = ns(dur)
    out = np.zeros((2, n))
    for ch in range(2):
        sd = seed + 10 * ch

        def mask(f, t):
            gust = 0.62 + 0.38 * smooth_random_at(t, 0.22, seed)          # shared gusts
            gust += 0.25 * np.maximum(smooth_random_at(t, 0.5, seed + 1), 0)
            # an establishing gust right at the top of the film (howl reads at once)
            t_open = auto["wind"][0][0]
            gust += 0.55 * np.exp(-0.5 * ((t - (t_open + 2.6)) / 1.1) ** 2)
            gust = np.clip(gust, 0.15, 1.5)[:, None]
            base = (np.maximum(f, 40) / 200.0) ** -0.45 * hp_curve(f, 55, 2)
            base = base[None, :] * lp_curve(f[None, :], 1500 + 3500 * gust, 2)
            howl = np.zeros((len(t), len(f)))
            for k, (c, q, a) in enumerate(((380, 8, 1.0), (640, 10, 0.8), (1050, 12, 0.55),
                                           (240, 6, 0.6))):
                fc = c * 2 ** (0.55 * smooth_random_at(t, 0.13 + 0.05 * k, sd + 3 + k))
                howl += a * lorentz(f[None, :], fc[:, None], fc[:, None] / q)
            m = base * gust * (1 + 6.0 * howl * gust ** 2)
            m *= interp_at(t, auto["wind"])[:, None]
            m *= lp_curve(f[None, :], interp_at(t, auto["cutoff"])[:, None], 2)
            return m
        out[ch] = spectral_filter(white(n, sd), mask, nfft=2048, hop=512)
    return out


def _droplets(n, rate, seed):
    """Dense rain droplets: Poisson impulses through 3 tiny 'tick' kernels."""
    g = rng(seed)
    y = np.zeros(n)
    K = 14
    for k in range(K):
        f = 1400 * (9000 / 1400) ** (k / (K - 1)) * g.uniform(0.92, 1.08)
        tau = g.uniform(0.0004, 0.0011)
        imp = sparse_impulses(n, rate / K, seed + k, amp_sigma=0.8, cap=3.5)
        m = ns(0.008)
        tt = tvec(m)
        ker = np.sin(2 * np.pi * f * tt + g.uniform(0, 6)) * np.exp(-tt / tau)
        ker += 0.6 * g.standard_normal(m) * np.exp(-tt / (tau * 0.7))
        y += signal.fftconvolve(imp, ker)[:n]
    clk = sparse_impulses(n, rate * 0.5, seed + 9, amp_sigma=0.7, cap=3.0)
    y += highpass(signal.fftconvolve(clk, np.exp(-tvec(ns(0.004)) / 0.0007))[:n], 1500, 2)
    return y


def storm_rain(dur, auto, seed=200):
    n = ns(dur)
    out = np.zeros((2, n))
    for ch in range(2):
        sd = seed + 10 * ch
        src = white(n, sd) + 0.9 * _droplets(n, 1400.0, sd + 1)

        def mask(f, t):
            shape = hp_curve(f, 380, 2) * (0.45 + lorentz(f, 4200, 7500)) * lp_curve(f, 12500, 2)
            m = shape[None, :] * (1 + 0.12 * smooth_random_at(t, 0.7, sd + 2))[:, None]
            m = m * interp_at(t, auto["rain"])[:, None]
            m *= lp_curve(f[None, :], interp_at(t, auto["cutoff"])[:, None], 2)
            return m
        out[ch] = spectral_filter(src, mask, nfft=2048, hop=512)
    return out


def rumble_bed(dur, auto, seed=300):
    """Continuous distant storm rumble (very low)."""
    n = ns(dur)
    t = tvec(n)
    out = np.zeros((2, n))
    sw = 0.55 + 0.45 * smooth_random(n, 0.12, seed)
    for ch in range(2):
        out[ch] = lowpass(colored(n, 2.0, seed + ch), 110, 4)
    out /= np.std(out) + 1e-12
    g = np.interp(t, [p[0] for p in auto["wind"]], [p[1] for p in auto["wind"]])
    inside = np.interp(t, [p[0] for p in auto["interior"]], [p[1] for p in auto["interior"]])
    return out * sw * g * (1 - 0.4 * inside)


# -- interior --------------------------------------------------------------
def drip(g):
    """Water drop 'plink': short sine with a fast upward glide (bubble resonance)."""
    f1 = g.uniform(650, 1500)
    f2 = f1 * g.uniform(1.6, 2.6)
    tau = g.uniform(0.010, 0.035)
    n = ns(tau * 7 + 0.01)
    t = tvec(n)
    f = f2 - (f2 - f1) * np.exp(-t / g.uniform(0.004, 0.012))
    y = np.sin(2 * np.pi * phase_cycles(f)) * np.exp(-t / tau) * (1 - np.exp(-t / 0.0004))
    return y


def splash(g):
    n = ns(0.25)
    t = tvec(n)
    y = bandpass(g.standard_normal(n), 600, 4500) * np.exp(-t / g.uniform(0.03, 0.07))
    y *= 1 - np.exp(-t / 0.002)
    for _ in range(3):
        d = drip(g) * 0.5
        s = ns(g.uniform(0.02, 0.15))
        m = min(len(d), n - s)
        y[s:s + m] += d[:m]
    return y


def interior_layers(bus: Bus, A, seed=400):
    """Cathedral interior: reverberant drips & splashes, rain column through
    the broken roof, wind whistling through broken tracery, room tone."""
    I, E = A["interior"], A["exterior"]
    g = rng(seed)
    t = I + 0.05
    while t < E - 0.1:                         # drips
        y = drip(g) if g.random() < 0.75 else 0.4 * highpass(g.standard_normal(ns(0.006)), 1500, 2) * \
            np.exp(-tvec(ns(0.006)) / 0.0012)
        bus.place(y, t, 0.10 * min(g.lognormal(0, 0.5), 2.0), g.uniform(-0.9, 0.9),
                  sends={"cathedral": 0.9}, fin=0.0005, fout=0.003)
        t += g.exponential(1 / 6.0)
    t = I + 0.2
    while t < E - 0.2:                         # splashes in puddles
        bus.place(splash(g), t, 0.07 * g.lognormal(0, 0.4), g.uniform(-0.7, 0.7),
                  sends={"cathedral": 0.8}, fin=0.001, fout=0.02)
        t += g.exponential(1 / 1.4)
    d = E - I + 0.4
    n = ns(d)
    env = env_smooth([(0, 0), (0.15, 1), (d - 0.25, 1), (d, 0)], n)
    col = np.stack([bandpass(colored(n, 0.5, seed + 1 + c), 500, 6500) for c in range(2)])
    col *= (0.8 + 0.2 * smooth_random(n, 0.5, seed + 5)) * env
    col = col / np.std(col) * 0.022
    col[0] *= 0.7                               # column of rain falls right of centre
    bus.place(col, I - 0.05, 1.0, sends={"cathedral": 0.9}, dry=0.6)
    wn = white(n, seed + 7)
    fc = 1150 * (1 + 0.07 * smooth_random(n, 0.2, seed + 8))
    whistle = tv_biquad(wn, "bandpass", fc, 28.0, block=128)
    whistle *= (0.5 + 0.5 * smooth_random(n, 0.15, seed + 9)) ** 2 * env
    whistle = whistle / (np.std(whistle) + 1e-12) * 0.006
    bus.place(whistle, I - 0.05, 1.0, -0.6, sends={"cathedral": 1.0}, dry=0.3)
    tone = lowpass(colored(n, 1.0, seed + 11), 260, 2) * env
    bus.place(tone / np.std(tone) * 0.01, I - 0.05, 1.0, 0.0, sends={"cathedral": 0.5})


# -- sky -------------------------------------------------------------------
def sky_air(dur, seed=500):
    """Thin high-altitude air: soft high-band noise with slow swells + a
    whisper of low wind. Stereo, wide."""
    n = ns(dur)
    out = np.zeros((2, n))
    for ch in range(2):
        sd = seed + 10 * ch

        def mask(f, t):
            sw = (0.6 + 0.4 * smooth_random_at(t, 0.07, seed))[:, None]
            hi = hp_curve(f, 1300, 2) * lp_curve(f, 9500, 2)
            fc = 3200 * 2 ** (0.5 * smooth_random_at(t, 0.05, sd + 1))
            hi = hi[None, :] * (0.5 + lorentz(f[None, :], fc[:, None], 2500))
            lo = (hp_curve(f, 60, 2) * lp_curve(f, 380, 2))[None, :] * \
                (0.6 + 0.4 * smooth_random_at(t, 0.09, sd + 2))[:, None]
            return (0.55 * hi * sw + 1.1 * lo)
        out[ch] = spectral_filter(white(n, sd), mask, nfft=2048, hop=512)
    return out


def render_ambience(tl, n):
    A = tl.anchors()
    auto = storm_automation(tl)
    bus = Bus("ambience", n)
    d = A["storm_end"] + 0.3 - A["storm_start"]
    wind = storm_wind(d, auto)
    rain = storm_rain(d, auto)
    rum = rumble_bed(d, auto)
    wind = wind / np.sqrt(np.mean(wind[:, :ns(10)] ** 2)) * 0.05     # calibrate on the opening
    rain = rain / np.sqrt(np.mean(rain[:, :ns(10)] ** 2)) * 0.045
    storm = wind + rain + rum * 0.03
    s0 = A["storm_start"]
    bus.place(storm, s0, 1.0, sends={"valley": 0.12}, fin=0.05, fout=0.2)
    # muffled exterior heard from inside also excites the nave
    inside = np.interp(tvec(storm.shape[1]) + s0, [p[0] for p in auto["interior"]],
                       [p[1] for p in auto["interior"]])
    bus.place(storm * inside, s0, 1.0, dry=0.0, sends={"cathedral": 0.45}, fin=0.05, fout=0.2)
    interior_layers(bus, A)
    # high-altitude air
    sa = A["sky_amb"]
    d2 = A["silence"] - sa + 0.3
    air = sky_air(d2 + 0.6)
    m = air.shape[1]
    env = env_smooth([(0, 0), (0.25, 0.5), (1.4, 1.0), (d2 - 2.6, 1.0), (d2 - 0.4, 0.0), (d2 + 0.6, 0.0)], m)
    air = air / np.sqrt(np.mean(air ** 2)) * 0.03 * env
    bus.place(air, sa - 0.25, 1.0, sends={"sky": 0.3}, fin=0.05, fout=0.3)
    return bus
