"""
EPOCHFORGED original sound effects, synthesised from scratch (no samples).

Techniques: modal synthesis (inharmonic decaying partials) for metal and glass,
Karplus-Strong plucked strings for the Renaissance lute motifs, filtered noise for
steam, wind, paper and electricity, oscillators with pitch envelopes for motors,
whines and the mechanical lion. Output: mono 22.05 kHz Ogg Vorbis (small, mobile
friendly).
"""
from __future__ import annotations

import math
import os
import subprocess
import tempfile
import wave

import numpy as np

SR = 22050


# --------------------------------------------------------------------------- primitives

def t_axis(dur):
    return np.arange(int(dur * SR)) / SR


def env_exp(dur, decay, attack=0.002):
    t = t_axis(dur)
    e = np.exp(-t / max(1e-4, decay))
    if attack > 0:
        e *= np.clip(t / attack, 0, 1)
    return e


def env_ad(dur, attack, release):
    t = t_axis(dur)
    e = np.minimum(1.0, t / max(1e-4, attack))
    tail = np.clip((dur - t) / max(1e-4, release), 0, 1)
    return e * tail


def noise(dur, rng):
    return rng.uniform(-1, 1, int(dur * SR))


def onepole_lp(x, cutoff):
    a = math.exp(-2 * math.pi * cutoff / SR)
    y = np.empty_like(x)
    acc = 0.0
    for i, v in enumerate(x):
        acc = (1 - a) * v + a * acc
        y[i] = acc
    return y


def onepole_hp(x, cutoff):
    return x - onepole_lp(x, cutoff)


def biquad_bp(x, f0, q):
    """Band-pass (constant skirt gain) biquad; f0 may be an array (time-varying)."""
    f0 = np.broadcast_to(np.asarray(f0, dtype=float), x.shape)
    y = np.zeros_like(x)
    x1 = x2 = y1 = y2 = 0.0
    for i in range(len(x)):
        w0 = 2 * math.pi * min(f0[i], SR * 0.45) / SR
        alpha = math.sin(w0) / (2 * q)
        cw = math.cos(w0)
        b0, b2 = alpha, -alpha
        a0, a1, a2 = 1 + alpha, -2 * cw, 1 - alpha
        yi = (b0 * x[i] + b2 * x2 - a1 * y1 - a2 * y2) / a0
        x2, x1 = x1, x[i]
        y2, y1 = y1, yi
        y[i] = yi
    return y


def osc(freq, dur, kind="sine", phase=0.0):
    freq = np.broadcast_to(np.asarray(freq, dtype=float), (int(dur * SR),))
    ph = np.cumsum(freq) / SR + phase
    if kind == "sine":
        return np.sin(2 * math.pi * ph)
    if kind == "saw":
        return 2 * (ph % 1.0) - 1
    if kind == "square":
        return np.sign(np.sin(2 * math.pi * ph))
    if kind == "tri":
        return 2 * np.abs(2 * (ph % 1.0) - 1) - 1
    raise ValueError(kind)


def modal(dur, partials, rng=None, strike_noise=0.0):
    """partials: list of (freq, amp, decay)."""
    t = t_axis(dur)
    out = np.zeros_like(t)
    for f, a, d in partials:
        out += a * np.sin(2 * math.pi * f * t + (rng.uniform(0, 6.28) if rng is not None else 0)) * np.exp(-t / d)
    if strike_noise and rng is not None:
        out += strike_noise * onepole_hp(noise(dur, rng), 2000) * env_exp(dur, 0.006)
    return out


def karplus(freq, dur, rng, damp=0.996, bright=0.5):
    n = int(SR / freq)
    buf = rng.uniform(-1, 1, n) * 1.0
    buf = onepole_lp(buf, 1500 + bright * 4000)
    out = np.zeros(int(dur * SR))
    idx = 0
    for i in range(len(out)):
        v = buf[idx]
        nxt = buf[(idx + 1) % n]
        buf[idx] = damp * 0.5 * (v + nxt)
        out[i] = v
        idx = (idx + 1) % n
    return out


def pad(x, dur):
    n = int(dur * SR)
    if len(x) >= n:
        return x[:n]
    return np.concatenate([x, np.zeros(n - len(x))])


def mixat(dst, src, at, gain=1.0):
    i = int(at * SR)
    j = min(len(dst), i + len(src))
    if i < len(dst):
        dst[i:j] += src[: j - i] * gain
    return dst


def norm(x, peak=0.89):
    m = np.max(np.abs(x)) or 1.0
    x = x / m * peak
    fade = min(len(x), int(0.004 * SR))
    if fade:
        x[-fade:] *= np.linspace(1, 0, fade)
    return x


# --------------------------------------------------------------------------- building blocks

def metal_clang(rng, base=420, dur=0.9, bright=1.0):
    ratios = [1.0, 2.32, 2.91, 4.11, 5.37, 6.94, 8.62]
    parts = [(base * r * rng.uniform(0.98, 1.02), 1.0 / (1 + i * 0.6), dur * 0.55 / (1 + i * 0.35)) for i, r in
             enumerate(ratios)]
    return modal(dur, parts, rng, strike_noise=0.5 * bright)


def whoosh(rng, dur=0.35, f0=500, f1=2200, q=1.2, gain=1.0):
    n = noise(dur, rng)
    f = np.linspace(f0, f1, len(n))
    y = biquad_bp(n, f, q)
    bell = np.sin(np.linspace(0, math.pi, len(n))) ** 1.6
    return y * bell * gain


def crackle(rng, dur, density=0.35, hp=1800):
    n = noise(dur, rng)
    gate = (rng.uniform(0, 1, len(n) // 60 + 1) < density).repeat(60)[: len(n)]
    return onepole_hp(n * gate, hp)


def hum(dur, f=60, harm=(1, 0.5, 0.33, 0.25, 0.15)):
    t = t_axis(dur)
    return sum(a * np.sin(2 * math.pi * f * (i + 1) * t) for i, a in enumerate(harm))


def thump(dur=0.4, f0=110, f1=40, decay=0.12):
    f = np.linspace(f0, f1, int(dur * SR))
    return osc(f, dur) * env_exp(dur, decay)


# --------------------------------------------------------------------------- sound recipes

def s_click(rng):
    return modal(0.09, [(rng.uniform(2400, 3200), 1, 0.012), (rng.uniform(5200, 6400), 0.5, 0.008)], rng, 0.6)


def s_gear_tick(rng):
    out = np.zeros(int(0.5 * SR))
    for k in range(6):
        mixat(out, s_click(rng), k * 0.075, 0.8 - k * 0.08)
    return out


def s_gear_spin(rng):
    dur = 1.0
    out = np.zeros(int(dur * SR))
    t = 0.0
    rate = 0.09
    while t < dur - 0.05:
        mixat(out, s_click(rng), t, 0.55)
        t += rate
        rate = max(0.022, rate * 0.86)
    motor = osc(np.linspace(80, 240, len(out)), dur, "saw") * env_ad(dur, 0.2, 0.25) * 0.12
    return out + onepole_lp(motor, 900)


def s_steam(rng):
    dur = 0.8
    return onepole_hp(noise(dur, rng), 2500) * env_ad(dur, 0.02, 0.6) * 0.8


def s_piston(rng):
    dur = 0.6
    out = thump(0.35, 140, 50, 0.08) * 1.2
    out = pad(out, dur)
    mixat(out, metal_clang(rng, 300, 0.4, 0.6) * 0.35, 0.0)
    mixat(out, s_steam(rng)[: int(0.45 * SR)] * 0.6, 0.12)
    return out


def s_clang(rng):
    return metal_clang(rng, rng.uniform(360, 460), 1.1)


def s_unfold(rng):
    dur = 1.0
    out = np.zeros(int(dur * SR))
    for k in range(7):
        mixat(out, s_click(rng), 0.05 + k * 0.1 + rng.uniform(-0.02, 0.02), 0.6)
    slide = biquad_bp(noise(0.7, rng), np.linspace(600, 1800, int(0.7 * SR)), 2) * env_ad(0.7, 0.1, 0.3) * 0.5
    mixat(out, slide, 0.05)
    mixat(out, metal_clang(rng, 520, 0.5, 0.4) * 0.5, 0.75)
    return out


def s_ring_hum(rng):
    dur = 1.6
    t = t_axis(dur)
    tone = sum(a * np.sin(2 * math.pi * f * t + 0.3 * np.sin(2 * math.pi * 5 * t)) for f, a in
               ((220, 0.6), (330, 0.35), (440, 0.3), (660, 0.12)))
    shimmer = onepole_hp(noise(dur, rng), 5000) * 0.08
    return (tone + shimmer) * env_ad(dur, 0.25, 0.8)


def s_rotor(rng):
    dur = 1.4
    n = biquad_bp(noise(dur, rng), 400, 0.9)
    rate = np.linspace(4, 18, len(n))
    chop = 0.5 + 0.5 * np.sin(2 * math.pi * np.cumsum(rate) / SR)
    return n * chop ** 2 * env_ad(dur, 0.3, 0.3) * 1.4


def s_dive(rng):
    dur = 0.9
    tone = osc(np.linspace(1400, 300, int(dur * SR)), dur) * 0.4
    air = whoosh(rng, dur, 1800, 300, 0.8)
    return (tone + air) * env_ad(dur, 0.05, 0.1)


def s_quill(rng):
    dur = 0.6
    n = onepole_hp(noise(dur, rng), 3000)
    jitter = (rng.uniform(0, 1, int(dur * 120) + 1) > 0.4).repeat(int(SR / 120) + 1)[: len(n)]
    return n * jitter * env_ad(dur, 0.03, 0.15) * 0.6


def s_paper(rng):
    dur = 0.8
    n = biquad_bp(noise(dur, rng), 2200, 0.7)
    am = np.abs(np.sin(2 * math.pi * np.cumsum(rng.uniform(8, 25, len(n))) / SR))
    return n * am * env_ad(dur, 0.05, 0.4)


def s_lion_roar(rng):
    dur = 1.5
    f = 70 + 25 * np.sin(np.linspace(0, math.pi, int(dur * SR)))
    src = osc(f, dur, "saw") + 0.4 * osc(f * 2.01, dur, "saw")
    growl = 0.6 + 0.4 * np.sin(2 * math.pi * 23 * t_axis(dur))
    body = biquad_bp(src, 700, 1.2) * 1.2 + biquad_bp(src, 1600, 2.5) * 0.6
    metal = metal_clang(rng, 180, dur, 0.3) * 0.25
    return (body * growl + metal) * env_ad(dur, 0.15, 0.6)


def s_growl(rng):
    dur = 0.8
    f = 60 + 8 * np.sin(2 * math.pi * 3 * t_axis(dur))
    src = osc(f, dur, "saw")
    return biquad_bp(src, 500, 1.5) * (0.6 + 0.4 * np.sin(2 * math.pi * 19 * t_axis(dur))) * env_ad(dur, 0.1, 0.3)


def s_cannon(rng):
    dur = 1.4
    out = thump(0.9, 90, 32, 0.3) * 1.4
    out = pad(out, dur)
    crack = onepole_lp(noise(0.4, rng), 2500) * env_exp(0.4, 0.05)
    mixat(out, crack, 0.0, 1.0)
    rumble = onepole_lp(noise(dur, rng), 180) * env_exp(dur, 0.45) * 2.0
    return out + rumble


def s_tank_roll(rng):
    dur = 1.6
    grind = biquad_bp(noise(dur, rng), 250, 1.0) * (0.7 + 0.3 * np.sin(2 * math.pi * 11 * t_axis(dur)))
    motor = onepole_lp(osc(55, dur, "saw"), 400) * 0.5
    clacks = np.zeros(int(dur * SR))
    for k in range(10):
        mixat(clacks, s_click(rng) * 0.4, k * 0.15)
    return (grind + motor + clacks) * env_ad(dur, 0.2, 0.3)


def s_twang(rng):
    dur = 1.0
    out = karplus(98, dur, rng, 0.993, 0.3) * 1.2
    mixat(out, modal(0.2, [(900, 1, 0.03), (1500, 0.5, 0.02)], rng, 0.3) * 0.6, 0.0)
    mixat(out, whoosh(rng, 0.25, 1500, 400, 1.0) * 0.6, 0.02)
    return out


def s_creak(rng):
    dur = 0.7
    f = 180 + 40 * np.sin(2 * math.pi * 1.5 * t_axis(dur)) + rng.uniform(-10, 10, int(dur * SR))
    src = osc(f, dur, "saw")
    pulses = (np.sin(2 * math.pi * np.cumsum(np.full(len(src), 30.0)) / SR) > 0.6).astype(float)
    return biquad_bp(src * pulses, 900, 3) * env_ad(dur, 0.1, 0.2) * 2


def s_volley(rng):
    dur = 1.0
    out = np.zeros(int(dur * SR))
    for k in range(11):
        pop = thump(0.12, 220, 80, 0.03) + onepole_lp(noise(0.12, rng), 3000) * env_exp(0.12, 0.015)
        mixat(out, pop, k * 0.055 + rng.uniform(0, 0.01), 0.8)
    return out


def s_great_gear(rng):
    dur = 2.2
    grind = biquad_bp(noise(dur, rng), np.linspace(150, 500, int(dur * SR)), 1.2)
    rot = 0.6 + 0.4 * np.sin(2 * math.pi * np.cumsum(np.linspace(2, 9, int(dur * SR))) / SR)
    low = onepole_lp(osc(np.linspace(40, 70, int(dur * SR)), dur, "saw"), 300)
    return (grind * rot + low * 0.6) * env_ad(dur, 0.6, 0.3)


def s_impact_heavy(rng):
    dur = 1.0
    out = pad(thump(0.6, 120, 35, 0.16) * 1.5, dur)
    mixat(out, onepole_lp(noise(0.5, rng), 1200) * env_exp(0.5, 0.08), 0.0, 0.8)
    debris = np.zeros(int(dur * SR))
    for k in range(9):
        mixat(debris, s_click(rng) * 0.3, 0.08 + rng.uniform(0, 0.6))
    return out + debris


def s_impact_light(rng):
    dur = 0.3
    return thump(dur, 200, 70, 0.05) + onepole_lp(noise(dur, rng), 2500) * env_exp(dur, 0.02) * 0.7


def s_swish(rng):
    return whoosh(rng, 0.28, rng.uniform(500, 700), rng.uniform(2400, 3200), 1.4)


def s_lute(notes, rng, spacing=0.11, dur=1.8):
    out = np.zeros(int(dur * SR))
    for k, f in enumerate(notes):
        mixat(out, karplus(f, dur - k * spacing, rng, 0.9965, 0.6) * (1 - k * 0.05), k * spacing)
    return out


def s_chime(rng):
    d = [293.66, 349.23, 440.0, 523.25, 587.33]          # D dorian arpeggio (D F A C D)
    return s_lute(d, rng)


def s_intro_davinci(rng):
    dur = 3.0
    out = s_lute([146.83, 220.0, 293.66, 349.23, 440.0, 587.33], rng, 0.16, dur)
    gong = modal(dur, [(110, 1, 1.4), (167, 0.6, 1.1), (231, 0.5, 0.9), (298, 0.3, 0.7), (377, 0.2, 0.5)], rng, 0.3)
    return out + gong * 0.7


def s_phase(rng):
    dur = 2.0
    boom = pad(thump(1.0, 80, 30, 0.35) * 1.4, dur)
    t = t_axis(dur)
    rise = sum(np.sin(2 * math.pi * f * t * (1 + t * 0.6)) * a for f, a in ((220, 0.3), (330, 0.2), (440, 0.15)))
    shimmer = onepole_hp(noise(dur, rng), 4000) * np.linspace(0, 0.25, len(t))
    return boom + (rise + shimmer) * env_ad(dur, 0.8, 0.5)


def s_warn(rng):
    dur = 0.35
    return osc(np.linspace(900, 1500, int(dur * SR)), dur, "tri") * env_ad(dur, 0.02, 0.2) * 0.5


# ---- electricity / Edison

def s_zap(rng):
    dur = 0.35
    c = crackle(rng, dur, 0.5, 1500) * env_exp(dur, 0.08)
    buzz = osc(120, dur, "saw") * env_exp(dur, 0.05) * 0.4
    return c + biquad_bp(buzz, 1800, 2)


def s_arc(rng):
    dur = 0.8
    t = t_axis(dur)
    saw = osc(100 + 8 * np.sin(2 * math.pi * 7 * t), dur, "saw")
    ring = saw * np.sin(2 * math.pi * 1300 * t)
    c = crackle(rng, dur, 0.3, 2200)
    return (biquad_bp(ring, 1500, 1.2) * 0.8 + c * 0.6 + saw * 0.15) * env_ad(dur, 0.01, 0.3)


def s_discharge(rng):
    dur = 2.2
    crack = onepole_hp(noise(0.3, rng), 800) * env_exp(0.3, 0.04) * 1.5
    out = pad(crack, dur)
    thunder = onepole_lp(noise(dur, rng), 300) * env_exp(dur, 0.7) * 3.0
    sizzle = crackle(rng, dur, 0.25, 2500) * env_exp(dur, 0.9) * 0.6
    return out + thunder + sizzle


def s_glass(rng):
    dur = 1.0
    out = onepole_hp(noise(dur, rng), 3500) * env_exp(dur, 0.05) * 0.8
    for k in range(18):
        f = rng.uniform(2800, 9000)
        ping = modal(0.4, [(f, 1, rng.uniform(0.03, 0.12))], rng)
        mixat(out, ping, rng.uniform(0.0, 0.35) ** 2, rng.uniform(0.2, 0.5))
    mixat(out, thump(0.2, 300, 120, 0.03) * 0.4, 0.0)
    return out


def s_tink(rng):
    return modal(0.6, [(2650, 1, 0.18), (5300, 0.3, 0.08), (7900, 0.15, 0.05)], rng, 0.2) + \
        pad(hum(0.6, 60) * env_ad(0.6, 0.15, 0.3) * 0.12, 0.6)


def s_bulb_on(rng):
    dur = 1.0
    return pad(s_tink(rng), dur) + hum(dur, 60) * env_ad(dur, 0.3, 0.4) * 0.25 + crackle(rng, dur, 0.1, 3000) * 0.1


def s_flicker(rng):
    dur = 0.9
    gate = (rng.uniform(0, 1, 12) > 0.45).repeat(int(dur * SR / 12) + 1)[: int(dur * SR)]
    return (hum(dur, 60) * 0.4 + crackle(rng, dur, 0.4, 2000) * 0.5) * gate * env_ad(dur, 0.02, 0.2)


def s_hum_loop(rng):
    dur = 2.0
    t = t_axis(dur)
    return hum(dur, 60) * (0.85 + 0.15 * np.sin(2 * math.pi * 1.0 * t)) * 0.6 + crackle(rng, dur, 0.05, 3000) * 0.1


def s_charge(rng):
    dur = 1.6
    f = np.geomspace(180, 2400, int(dur * SR))
    return (osc(f, dur) * 0.6 + osc(f * 1.5, dur) * 0.2 + crackle(rng, dur, 0.15, 2500) * 0.3) * env_ad(dur, 0.1, 0.05)


def s_clamp(rng):
    dur = 0.8
    out = metal_clang(rng, 260, dur, 1.2)
    mixat(out, thump(0.3, 160, 60, 0.05), 0.0, 1.0)
    mixat(out, s_click(rng), 0.06, 0.8)
    return out


def s_crank(rng):
    dur = 0.8
    out = np.zeros(int(dur * SR))
    for k in range(8):
        mixat(out, s_click(rng) * 0.6, k * 0.09)
    mixat(out, s_creak(rng)[: int(0.5 * SR)] * 0.3, 0.1)
    return out


def s_snap(rng):
    dur = 0.25
    return biquad_bp(noise(dur, rng), 2600, 1.5) * env_exp(dur, 0.012) * 2.5 + s_zap(rng)[: int(dur * SR)] * 0.25


def s_blackout(rng):
    dur = 1.4
    whine = osc(np.geomspace(1800, 60, int(dur * SR)), dur, "saw") * env_ad(dur, 0.01, 0.4) * 0.4
    return onepole_lp(whine, 2500) + pad(thump(0.5, 90, 40, 0.15), dur) * 1.2


def s_screw(rng):
    dur = 0.4
    f = np.linspace(1200, 1650, int(dur * SR)) * (1 + 0.04 * np.sin(2 * math.pi * 30 * t_axis(dur)))
    return osc(f, dur, "tri") * env_ad(dur, 0.03, 0.15) * 0.4 + pad(s_click(rng) * 0.4, dur)


def s_dash(rng):
    return pad(whoosh(rng, 0.3, 700, 3500, 1.6) * 1.2, 0.45) + crackle(rng, 0.45, 0.4, 2000) * env_exp(0.45, 0.15)


def s_assemble(rng):
    dur = 1.6
    out = np.zeros(int(dur * SR))
    for k in range(10):
        mixat(out, s_click(rng), 0.04 + k * 0.12 * (1 - k * 0.04), 0.5 + k * 0.03)
    for at in (0.45, 1.0, 1.35):
        mixat(out, metal_clang(rng, rng.uniform(300, 500), 0.5, 0.5) * 0.4, at)
    return out


def s_hurt_davinci(rng):
    dur = 0.4
    out = pad(thump(0.3, 160, 70, 0.05), dur)
    mixat(out, metal_clang(rng, rng.uniform(600, 800), 0.35, 0.8) * 0.3, 0.0)
    mixat(out, onepole_lp(noise(0.2, rng), 1500) * env_exp(0.2, 0.03) * 0.5, 0)
    return out


def s_hurt_edison(rng):
    dur = 0.4
    return pad(thump(0.25, 180, 80, 0.04), dur) + pad(s_zap(rng), dur) * 0.5


def s_intro_edison(rng):
    dur = 2.2
    out = pad(s_bulb_on(rng), dur)
    mixat(out, s_charge(rng)[: int(1.0 * SR)] * 0.5, 0.0)
    mixat(out, s_discharge(rng)[: int(1.0 * SR)] * 0.5, 1.0)
    return out


def s_defeat_lute(rng):
    dur = 3.0
    notes = [587.33, 523.25, 440.0, 349.23, 293.66, 220.0]
    out = s_lute(notes, rng, 0.22, dur)
    t = t_axis(dur)
    pad_tone = sum(np.sin(2 * math.pi * f * t) * a for f, a in ((146.83, 0.3), (220, 0.2))) * env_ad(dur, 0.6, 1.2)
    return out + pad_tone


def s_defeat_edison(rng):
    dur = 2.2
    out = pad(s_flicker(rng), dur)
    mixat(out, s_glass(rng) * 0.6, 0.9)
    mixat(out, s_tink(rng) * 0.6, 1.3)
    return out


# id -> (recipe, variants, category gain, max_distance)
SOUNDS = {
    # shared / UI
    "epf.ui.phase": (s_phase, 1, 1.0, 64),
    "epf.ui.warn": (s_warn, 1, 0.7, 40),
    "epf.impact.heavy": (s_impact_heavy, 2, 1.0, 48),
    "epf.impact.light": (s_impact_light, 3, 0.8, 32),
    "epf.swish": (s_swish, 3, 0.7, 24),
    "epf.mech.click": (s_click, 3, 0.6, 20),
    "epf.mech.assemble": (s_assemble, 1, 0.9, 32),
    "epf.mech.clang": (s_clang, 2, 0.9, 40),
    # Leonardo
    "epf.davinci.intro": (s_intro_davinci, 1, 1.0, 64),
    "epf.davinci.defeat": (s_defeat_lute, 1, 1.0, 64),
    "epf.davinci.hurt": (s_hurt_davinci, 3, 0.8, 24),
    "epf.davinci.gear_tick": (s_gear_tick, 1, 0.7, 24),
    "epf.davinci.gear_spin": (s_gear_spin, 2, 0.8, 32),
    "epf.davinci.steam": (s_steam, 2, 0.6, 24),
    "epf.davinci.piston": (s_piston, 2, 0.9, 32),
    "epf.davinci.unfold": (s_unfold, 1, 0.9, 32),
    "epf.davinci.ring_hum": (s_ring_hum, 1, 0.8, 40),
    "epf.davinci.rotor": (s_rotor, 1, 0.9, 48),
    "epf.davinci.dive": (s_dive, 1, 1.0, 48),
    "epf.davinci.quill": (s_quill, 2, 0.6, 20),
    "epf.davinci.paper": (s_paper, 2, 0.6, 24),
    "epf.davinci.chime": (s_chime, 1, 0.8, 48),
    "epf.davinci.lion_roar": (s_lion_roar, 2, 1.0, 48),
    "epf.davinci.lion_growl": (s_growl, 1, 0.8, 24),
    "epf.davinci.cannon": (s_cannon, 2, 1.0, 64),
    "epf.davinci.tank_roll": (s_tank_roll, 1, 0.9, 40),
    "epf.davinci.twang": (s_twang, 2, 1.0, 48),
    "epf.davinci.creak": (s_creak, 1, 0.6, 20),
    "epf.davinci.volley": (s_volley, 1, 1.0, 48),
    "epf.davinci.great_gear": (s_great_gear, 1, 1.0, 64),
    # Edison
    "epf.edison.intro": (s_intro_edison, 1, 1.0, 64),
    "epf.edison.defeat": (s_defeat_edison, 1, 1.0, 64),
    "epf.edison.hurt": (s_hurt_edison, 3, 0.8, 24),
    "epf.edison.zap": (s_zap, 3, 0.8, 32),
    "epf.edison.arc": (s_arc, 2, 0.9, 40),
    "epf.edison.discharge": (s_discharge, 1, 1.0, 96),
    "epf.edison.glass": (s_glass, 3, 0.9, 32),
    "epf.edison.tink": (s_tink, 2, 0.7, 24),
    "epf.edison.bulb_on": (s_bulb_on, 1, 0.8, 32),
    "epf.edison.flicker": (s_flicker, 2, 0.8, 32),
    "epf.edison.hum": (s_hum_loop, 1, 0.7, 32),
    "epf.edison.charge": (s_charge, 1, 0.9, 48),
    "epf.edison.clamp": (s_clamp, 1, 1.0, 32),
    "epf.edison.crank": (s_crank, 1, 0.6, 24),
    "epf.edison.snap": (s_snap, 2, 0.9, 32),
    "epf.edison.blackout": (s_blackout, 1, 1.0, 64),
    "epf.edison.screw": (s_screw, 1, 0.6, 16),
    "epf.edison.dash": (s_dash, 3, 0.9, 32),
}


def write_wav(path, x):
    data = (np.clip(x, -1, 1) * 32767).astype("<i2").tobytes()
    with wave.open(path, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(data)


def render_all(out_root):
    """Render every sound to <out_root>/sounds/epf/...ogg; returns sound_definitions dict."""
    defs = {}
    tmp = tempfile.mkdtemp(prefix="epf_sfx_")
    for sid, (fn, variants, gain, maxd) in SOUNDS.items():
        parts = sid.split(".")
        group, name = (parts[1], "_".join(parts[2:])) if len(parts) > 2 else ("misc", parts[1])
        files = []
        for v in range(variants):
            rng = np.random.default_rng(sum(map(ord, sid)) * 31 + v)
            x = norm(np.asarray(fn(rng), dtype=float), 0.89 * gain)
            rel = f"sounds/epf/{group}/{name}_{v + 1}"
            wav = os.path.join(tmp, f"{group}_{name}_{v}.wav")
            write_wav(wav, x)
            ogg = os.path.join(out_root, rel + ".ogg")
            os.makedirs(os.path.dirname(ogg), exist_ok=True)
            subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", wav, "-c:a", "libvorbis", "-q:a", "3", ogg],
                           check=True)
            files.append({"name": rel, "volume": 1.0, "load_on_low_memory": True})
        defs[sid] = {"category": "hostile", "min_distance": 2.0, "max_distance": float(maxd), "sounds": files}
    return defs


# short names used in client-entity animations
ANIM_SOUNDS = {
    "davinci": {"click": "epf.mech.click", "swish": "epf.swish", "gear_tick": "epf.davinci.gear_tick",
                "gear_spin": "epf.davinci.gear_spin", "unfold": "epf.davinci.unfold", "ring_hum": "epf.davinci.ring_hum",
                "piston": "epf.davinci.piston", "rotor": "epf.davinci.rotor", "dive": "epf.davinci.dive",
                "quill": "epf.davinci.quill", "chime": "epf.davinci.chime", "clang": "epf.mech.clang"},
    "edison": {"tink": "epf.edison.tink", "swish": "epf.swish", "zap": "epf.edison.zap", "hum": "epf.edison.flicker",
               "screw": "epf.edison.screw", "snap": "epf.edison.snap", "charge": "epf.edison.charge",
               "dash": "epf.edison.dash", "clamp": "epf.edison.clamp", "crank": "epf.edison.crank",
               "shatter": "epf.edison.glass"},
    "mech_lion": {"assemble": "epf.mech.assemble", "click": "epf.mech.click", "roar": "epf.davinci.lion_roar",
                  "growl": "epf.davinci.lion_growl", "clang": "epf.mech.clang"},
    "armored_chariot": {"assemble": "epf.mech.assemble", "click": "epf.mech.click", "piston": "epf.davinci.piston",
                        "clang": "epf.mech.clang"},
    "giant_crossbow": {"assemble": "epf.mech.assemble", "creak": "epf.davinci.creak", "twang": "epf.davinci.twang"},
    "organ_gun": {"assemble": "epf.mech.assemble", "click": "epf.mech.click"},
    "blueprint": {"paper": "epf.davinci.paper"},
    "great_gear": {},
    "generator": {"assemble": "epf.mech.assemble", "clang": "epf.mech.clang", "click": "epf.mech.click",
                  "hum": "epf.edison.hum"},
    "electric_chair": {"assemble": "epf.mech.assemble", "click": "epf.mech.click", "clamp": "epf.edison.clamp",
                       "clang": "epf.mech.clang"},
    "prop": {},
}
