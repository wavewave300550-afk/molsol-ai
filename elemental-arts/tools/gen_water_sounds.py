"""Water sound recipes (merged into sound_definitions.json by gen_sounds.py).

Water is built from different ingredients than stone: Minnaert bubbles
(short sines whose pitch rises as they pop), turbulent hiss, broadband splash
bursts with droplet patter, and low rolling roars for swells and waves.
"""
from __future__ import annotations

import numpy as np

from gen_sounds import SR, T, crackle, env, finish, noise, place, reverb, spectral, sweep_filter, swell, thump


def bubble(f0, dur=0.035, rise=1.7):
    t = T(dur)
    f = f0 * (1 + (rise - 1) * (t / dur))
    ph = 2 * np.pi * np.cumsum(f) / SR
    return np.sin(ph) * np.exp(-t / (dur * 0.35)) * np.clip(t / 0.002, 0, 1)


def gurgle(d, seed, rate_fn, lo=280, hi=1300, amp=1.0):
    r = np.random.default_rng(seed)
    y = np.zeros(int(d * SR) + SR // 10)
    t = 0.0
    while t < d:
        t += r.exponential(1 / max(rate_fn(t), 0.5))
        if t >= d:
            break
        b = bubble(r.uniform(lo, hi), r.uniform(0.015, 0.05), r.uniform(1.3, 2.2)) * r.uniform(0.3, 1.0) * amp
        place(y, b, t)
    return y[:int(d * SR)]


def hiss(d, seed, lo=900, hi=9000, turb=18):
    n = spectral(noise(d, seed), lo, hi)
    am = 0.55 + 0.45 * np.abs(spectral(noise(d, seed + 1), None, turb)) * 6
    return n * np.clip(am, 0, 1.6)


def splash(seed, size=1.0, d=1.2):
    y = np.zeros(int(d * SR))
    y += spectral(noise(d, seed), 300, 9000) * env(d, 0.002, 0.09 * size) * 1.4
    y += spectral(noise(d, seed + 1), 120, 1800) * env(d, 0.004, 0.16 * size) * 0.9
    y += crackle(d, seed + 2, lambda t: 900 * np.exp(-t * 4 / size), 2500, 9500, click_len=(0.002, 0.008),
                 amp_fn=lambda t: np.exp(-t * 3 / size)) * 1.2
    y += gurgle(d, seed + 3, lambda t: 260 * np.exp(-t * 5 / size), 350, 1500, 0.6)
    y += thump(d, 110, 55, 0.07 * size, drive=1.6) * 0.5 * size
    return y


def s_jet_start(seed=900):
    d = 0.9
    y = np.zeros(int(d * SR))
    y += thump(d, 150, 60, 0.08, drive=2.0) * 0.9
    y += hiss(d, seed, 700, 9000) * swell(d, 0.06, 0.35, 0.6) * 1.2
    y += splash(seed + 5, 0.7, d) * 0.6
    return finish(reverb(y, 0.6, 0.2))


def s_jet_loop(seed=910):
    d = 0.75
    y = hiss(d, seed, 600, 8500, 24) * 1.2
    y += sweep_filter(noise(d, seed + 2), lambda t: 200, lambda t: 1400) * 0.5
    y += gurgle(d, seed + 3, lambda t: 140, 300, 1200, 0.5)
    n = int(0.06 * SR)
    y[:n] *= np.linspace(0, 1, n)
    return finish(y, drive=1.2, fade=0.06)


def s_jet_impact(seed=920):
    return finish(reverb(splash(seed, 0.7, 0.7), 0.5, 0.2))


def roar(d, seed, peak, lo_end=60, hi_peak=1600):
    y = sweep_filter(noise(d, seed), lambda t: lo_end, lambda t: 250 + hi_peak * min(1.0, t / peak)) * swell(d, peak, 0.5, 1.4) * 2.0
    y += spectral(noise(d, seed + 1), 25, 160) * swell(d, peak, 0.6, 1.2) * 1.6
    y += hiss(d, seed + 2, 2000, 9000) * swell(d, peak * 1.1, 0.4, 2.2) * 0.5
    return y


def s_wave_rise(seed=930):
    return finish(reverb(roar(1.1, seed, 0.75), 0.9, 0.25))


def s_wave_surge(seed=935):
    d = 1.3
    t = T(d)
    y = roar(d, seed, 0.4) * (0.8 + 0.2 * np.sin(2 * np.pi * 1.6 * t))
    y += gurgle(d, seed + 4, lambda tt: 120, 250, 900, 0.5)
    return finish(reverb(y, 0.8, 0.25))


def s_wave_crash(seed, size=1.0):
    d = 2.2 * size
    y = np.zeros(int(d * SR))
    y += splash(seed, 1.6 * size, d) * 1.4
    y += spectral(noise(d, seed + 9), 2000, 9500) * env(d, 0.01, 0.6 * size) * 0.9
    y += thump(d, 80, 32, 0.3 * size, drive=2.2) * 1.0
    y += crackle(d, seed + 10, lambda t: 500 * np.exp(-t * 1.4 / size), 3000, 9500, click_len=(0.002, 0.007),
                 amp_fn=lambda t: np.exp(-t * 1.2 / size)) * 0.9
    return finish(reverb(y, 1.3 * size, 0.3), drive=1.5)


def s_dash(seed=950):
    d = 0.8
    y = sweep_filter(noise(d, seed), lambda t: 300, lambda t: 3800 - t * 3000) * swell(d, 0.1, 0.25, 0.8) * 1.4
    place(y, splash(seed + 2, 0.8, 0.7) * 0.8, 0.0)
    y += gurgle(d, seed + 3, lambda t: 300 * np.exp(-t * 4), 400, 1600, 0.6)
    return finish(reverb(y, 0.6, 0.2))


def s_dash_land(seed=955):
    return finish(reverb(splash(seed, 1.1, 1.1), 0.7, 0.25))


def s_prison_form(seed=960):
    d = 1.2
    y = gurgle(d, seed, lambda t: 80 + 700 * min(1.0, t / 0.5), 250, 1400, 1.0)
    y += sweep_filter(noise(d, seed + 1), lambda t: 100, lambda t: 300 + 1500 * t) * swell(d, 0.6, 0.3) * 0.9
    y += np.sin(2 * np.pi * (90 + 40 * T(d)) * T(d)) * swell(d, 0.7, 0.3) * 0.4
    return finish(reverb(y, 0.9, 0.3))


def s_prison_churn(seed=965):
    d = 0.9
    t = T(d)
    y = gurgle(d, seed, lambda tt: 260, 200, 1000, 0.9)
    y += spectral(noise(d, seed + 1), 60, 500) * (0.6 + 0.4 * np.sin(2 * np.pi * 4 * t)) * 0.9
    n = int(0.05 * SR)
    y[:n] *= np.linspace(0, 1, n)
    return finish(y, fade=0.08)


def s_prison_burst(seed=970):
    d = 1.3
    y = np.zeros(int(d * SR))
    y += thump(d, 220, 70, 0.06, drive=2.4) * 1.0
    y += splash(seed, 1.4, d) * 1.3
    return finish(reverb(y, 0.9, 0.28))


def s_maelstrom(seed=980):
    d = 3.2
    t = T(d)
    rot = 0.6 + 0.4 * np.sin(2 * np.pi * (1.2 + 1.6 * t / d) * t)
    y = spectral(noise(d, seed), 30, 380) * swell(d, 2.6, 0.5, 1.3) * 2.2 * rot
    y += sweep_filter(noise(d, seed + 1), lambda tt: 200, lambda tt: 700 + 1500 * tt / d) * swell(d, 2.8, 0.4, 1.6) * rot * 1.2
    y += gurgle(d, seed + 2, lambda tt: 60 + 200 * tt / d, 150, 700, 0.6)
    return finish(reverb(y, 1.6, 0.3), drive=1.4)


def s_ult_crash(seed=990):
    d = 4.6
    y = np.zeros(int(d * SR))
    y += thump(d, 60, 22, 1.1, drive=3.0) * 1.4
    y += splash(seed, 3.0, d) * 1.8
    y += spectral(noise(d, seed + 4), 1500, 9500) * env(d, 0.01, 1.4) * 1.1
    y += crackle(d, seed + 5, lambda t: 700 * np.exp(-t * 0.8), 2500, 9500, click_len=(0.002, 0.008),
                 amp_fn=lambda t: np.exp(-t * 0.7)) * 1.2
    return finish(reverb(y, 2.4, 0.35, damp=3500), drive=1.7)


def s_geyser(seed=1000):
    d = 1.8
    y = np.zeros(int(d * SR))
    y += thump(d, 120, 40, 0.2, drive=2.4)
    y += sweep_filter(noise(d, seed), lambda t: 150, lambda t: 1200 + 6000 * min(1.0, t / 0.3)) * swell(d, 0.15, 0.8, 0.6) * 1.6
    y += hiss(d, seed + 2, 1500, 9500) * swell(d, 0.3, 0.9) * 0.8
    return finish(reverb(y, 1.1, 0.28))


def s_rain(seed=1010):
    d = 3.0
    y = crackle(d, seed, lambda t: 900 * (1 - t / d * 0.6), 2500, 9500, click_len=(0.002, 0.006)) * 1.4
    y += hiss(d, seed + 1, 3000, 9500, 6) * 0.35
    y += gurgle(d, seed + 2, lambda t: 90, 800, 2200, 0.25)
    n = int(0.3 * SR)
    y[:n] *= np.linspace(0, 1, n)
    return finish(y, drive=1.2, fade=0.6)


WATER_SOUNDS = {
    'elemarts.water.jet.start': ([('water_jet_start', s_jet_start)], 24, 1.0),
    'elemarts.water.jet.loop': ([('water_jet_loop', s_jet_loop)], 24, 0.85),
    'elemarts.water.jet.impact': ([('water_jet_impact', s_jet_impact)], 24, 0.8),
    'elemarts.water.wave.rise': ([('water_wave_rise', s_wave_rise)], 40, 1.0),
    'elemarts.water.wave.surge': ([('water_wave_surge', s_wave_surge)], 40, 0.9),
    'elemarts.water.wave.crash': ([(f'water_wave_crash{i}', (lambda i=i: s_wave_crash(940 + i * 3))) for i in (1, 2)], 48, 1.0),
    'elemarts.water.dash': ([('water_dash', s_dash)], 24, 1.0),
    'elemarts.water.dash_land': ([('water_dash_land', s_dash_land)], 24, 1.0),
    'elemarts.water.prison.form': ([('water_prison_form', s_prison_form)], 32, 1.0),
    'elemarts.water.prison.churn': ([('water_prison_churn', s_prison_churn)], 24, 0.8),
    'elemarts.water.prison.burst': ([('water_prison_burst', s_prison_burst)], 40, 1.0),
    'elemarts.water.ult.maelstrom': ([('water_ult_maelstrom', s_maelstrom)], 80, 1.0),
    'elemarts.water.ult.wave': ([('water_ult_wave', lambda: finish(reverb(roar(2.2, 985, 1.4, 40, 1200), 1.6, 0.3), drive=1.5))], 96, 1.0),
    'elemarts.water.ult.crash': ([('water_ult_crash', s_ult_crash)], 96, 1.0),
    'elemarts.water.ult.geyser': ([('water_ult_geyser', s_geyser)], 72, 1.0),
    'elemarts.water.ult.rain': ([('water_ult_rain', s_rain)], 64, 0.8),
}
