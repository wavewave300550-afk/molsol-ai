"""
sfx.py -- procedural sound effects, synchronised to timeline.json cues.

Techniques (all generated from noise, oscillators and filters):
  thunder        crack = noise snap + Poisson 'tearing' crackle; boom = low-passed
                 brown noise + falling sine; roll = brown noise x random bumps
  heartbeat      lub-dub of pitch-dropping sub sines (44->33 Hz) + soft click,
                 saturated for upper harmonics
  stone crack    snap + micro-crack impulse cascade + inharmonic ringing modes
  debris         granular cascade: each grain = click + 3 decaying modes,
                 size-dependent pitch/decay, random pan; big chunks get thuds
  creature       glottal pulse trains with jitter/shimmer/period doubling,
                 time-varying formant filtering in the STFT domain, noise rasp
  roar           5 layers: growl body, rising/falling scream, rasp noise,
                 AM roughness, saturation (+ cathedral reverb at mix time)
  wings          swept band-pass whooshes, membrane snaps with flutter AM,
                 air-pressure thumps
  destruction    sub drop + low-pass-swept crash + crunch + crumble tails
  energy         travelling whoosh + electric crackle + buzzing hum +
                 high 'celestial' shimmer partials, pan sweeps
"""
from __future__ import annotations

import math

import numpy as np
from scipy import signal

from synth import (SR, ns, tvec, rng, white, colored, sparse_impulses,
                   env_smooth, env_lin, exp_decay, smooth_random, random_bumps,
                   osc_saw, phase_cycles, glottal, pan, width,
                   lowpass, highpass, bandpass, biquad, tv_biquad, saturate,
                   spectral_filter, lorentz, lp_curve)
from instruments import sub_boom
from mix import Bus


# --------------------------------------------------------------------------
# small building blocks
# --------------------------------------------------------------------------
def _onepole_lp(x, fc):
    a = math.exp(-2 * math.pi * min(fc, SR * 0.45) / SR)
    return signal.lfilter([1 - a], [1, -a], x)


def _norm(x, peak=1.0):
    m = np.max(np.abs(x))
    return x * (peak / m) if m > 0 else x


def _place(buf, sig, start):
    """Add (2, m) or (m,) sig into buf (2, n) / (n,) at sample `start`."""
    n = buf.shape[-1]
    m = sig.shape[-1]
    a, b = max(start, 0), min(start + m, n)
    if b > a:
        buf[..., a:b] += sig[..., a - start:b - start]


def crackle(n, rate, seed, hp=1500.0, lp=16000.0, tau_ms=(0.25, 1.5)):
    """Electric / tearing crackle: Poisson impulses through tiny noise bursts."""
    imp = sparse_impulses(n, rate, seed, amp_sigma=0.9)
    g = rng(seed + 1)
    k1 = g.standard_normal(ns(0.004)) * exp_decay(ns(0.004), tau_ms[0] / 1000)
    k2 = g.standard_normal(ns(0.012)) * exp_decay(ns(0.012), tau_ms[1] / 1000)
    y = signal.fftconvolve(imp, k1)[:n] + 0.5 * signal.fftconvolve(imp, k2)[:n]
    y = highpass(y, hp, 2)
    return lowpass(y, lp, 2) if lp < 20000 else y


def whoosh(dur, f_path, peak_t, seed, q=1.3, attack_pow=2.0, decay=0.35):
    """Band-pass swept noise. f_path = [(t, Hz), ...]; amplitude peaks at
    peak_t with a power-law build and exponential decay. Mono."""
    n = ns(dur)
    t = tvec(n)
    fc = np.exp(env_smooth([(a, math.log(b)) for a, b in f_path], n))
    y = tv_biquad(white(n, seed), "bandpass", fc, q, block=64)
    y += 0.35 * tv_biquad(colored(n, 1.0, seed + 1), "lowpass", fc * 0.8, 0.7, block=64)
    env = np.where(t < peak_t, (t / max(peak_t, 1e-3)) ** attack_pow,
                   np.exp(-(t - peak_t) / decay))
    return y * env


def _impact(size, g, bright=1.0):
    """One stone impact grain. size ~0.15 (grit) .. 3 (big block)."""
    dur = 0.05 + 0.16 * size ** 0.8 + (0.35 if size > 1.2 else 0.0)
    n = ns(dur)
    t = tvec(n)
    nz = g.standard_normal(n)
    fc = float(np.clip(9000.0 / size ** 0.6 * bright, 700, 16000))
    y = _onepole_lp(nz, fc) * np.exp(-t / (0.0012 + 0.004 * size)) * 0.9
    base = g.uniform(900, 4200) / size ** 0.55
    for r in (1.0, g.uniform(1.35, 1.8), g.uniform(2.2, 2.9)):
        f = base * r
        if f < 15000:
            y += g.uniform(0.15, 0.55) * np.sin(2 * np.pi * f * t + g.uniform(0, 6.28)) * \
                np.exp(-t / (0.006 + 0.02 * size ** 0.6 / r))
    if size > 1.2:   # heavy chunk: floor thud
        f = g.uniform(55, 95) * (1 + 0.6 * np.exp(-t / 0.03))
        y += 0.9 * (size / 3.0) * np.sin(2 * np.pi * phase_cycles(f)) * np.exp(-t / (0.05 + 0.04 * size))
        y += 0.5 * _onepole_lp(g.standard_normal(n), 400) * np.exp(-t / 0.04) * size / 3
    y *= 1 - np.exp(-t / 0.0004)
    return y * size ** 0.85


def debris_cascade(dur, rate_points, seed, size_mu=-0.9, size_sigma=0.6,
                   chunk_times=(), chunk_size=2.4, spread=0.8, pan_center=0.0,
                   bright=1.0, tail=0.6):
    """Granular cascade of falling stone. rate_points: [(t, grains/s)]."""
    g = rng(seed)
    n = ns(dur + tail)
    out = np.zeros((2, n))
    rate = env_lin(rate_points, n)
    hits = np.flatnonzero(g.random(n) < rate / SR)
    for h in hits:
        size = float(np.clip(g.lognormal(size_mu, size_sigma), 0.08, 2.0))
        y = _impact(size, g, bright)
        _place(out, pan(y, np.clip(pan_center + g.uniform(-spread, spread), -1, 1)), h)
    for ct in chunk_times:
        sz = chunk_size * g.uniform(0.7, 1.2)
        y = _impact(sz, g, bright * 0.8)
        _place(out, pan(y, np.clip(pan_center + g.uniform(-0.5, 0.5), -1, 1)), ns(ct))
    # normalise so that the loudest grain/chunk sits at ~1.0 regardless of density
    return _norm(out, 1.0)


def grit_trickle(dur, seed, rate0=260.0, decay=0.5):
    """Fine grit / sand trickle after a crack (stereo)."""
    n = ns(dur)
    t = tvec(n)
    rate = rate0 * np.exp(-t / decay) + 8.0 * np.exp(-t / (decay * 3))
    out = np.zeros((2, n))
    for ch in range(2):
        out[ch] = crackle(n, rate, seed + ch, hp=2500.0, lp=14000.0, tau_ms=(0.2, 0.6))
    out = _norm(out, 0.5)
    out += debris_cascade(dur, [(0, 18), (dur * 0.4, 6), (dur, 0)], seed + 5,
                          size_mu=-1.8, size_sigma=0.4, spread=0.4, tail=0.2)[:, :n] * 0.6
    return out


# --------------------------------------------------------------------------
# thunder & lightning
# --------------------------------------------------------------------------
THUNDER = {
    #           crack  crack_lp  boom  roll  rumble_lp  attack  sizzle
    "distant": (0.00, 3000.0, 0.25, 7.5, 160.0, 0.55, 0.0),
    "big":     (0.55, 7000.0, 0.85, 6.5, 240.0, 0.03, 0.0),
    "close":   (1.00, 16000.0, 1.00, 4.8, 300.0, 0.004, 0.6),
    "sharp":   (0.90, 15000.0, 0.70, 3.8, 280.0, 0.004, 0.5),
    "huge":    (1.00, 16000.0, 1.00, 5.2, 320.0, 0.004, 0.7),
}


def thunder_kind(cue):
    s = (cue.thunder + " " + cue.what).lower()
    if "distant" in s:
        return "distant"
    if "huge" in s:
        return "huge"
    if "very close" in s or ("close" in s and "boom" in s):
        return "close"
    if "sharp" in s or "close" in s:
        return "sharp"
    return "big"


def thunder(kind, seed):
    """Returns stereo thunder starting at the crack/onset (t=0)."""
    crack, crack_lp, boom, roll, rlp, attack, _ = THUNDER[kind]
    g = rng(seed)
    dur = roll + 1.5
    n = ns(dur)
    t = tvec(n)
    # -- rolling rumble: brown noise x random bumps, decorrelated L/R
    nb = 7 + int(roll)
    times = np.concatenate([[attack + 0.08], np.sort(g.uniform(0.3, roll * 0.85, nb - 1))])
    amps = g.uniform(0.35, 1.0, nb) * np.exp(-times / (roll * 0.5))
    amps[0] = 1.0
    widths = g.uniform(0.25, 0.9, nb) * (1.6 if kind == "distant" else 1.0)
    bumps = random_bumps(n, times, amps, widths)
    bumps *= env_smooth([(0, 0), (attack, 1), (dur - 1.0, 0.6), (dur, 0)], n)
    rum = np.zeros((2, n))
    for ch in range(2):
        r = lowpass(colored(n, 2.0, seed + ch), rlp, 4)
        r += 0.22 * bandpass(colored(n, 1.0, seed + 10 + ch), 110, 3.2 * rlp, 2)
        r *= 1 + 0.35 * smooth_random(n, 4.0, seed + 20 + ch)
        rum[ch] = r
    rum *= bumps
    rum = _norm(rum, 0.55 if kind == "distant" else 0.75)
    out = rum
    if crack > 0:
        # initial snap + tearing crackle (spread across the sky) + boom body
        cr = np.zeros((2, n))
        for ch in range(2):
            snap = white(n, seed + 30 + ch) * np.exp(-t / 0.0035) * (1 - np.exp(-t / 0.0003))
            tear_rate = 2600 * np.exp(-t / 0.07) + 140 * np.exp(-t / 0.35)
            tear = crackle(n, tear_rate, seed + 40 + ch, hp=400.0, lp=crack_lp,
                           tau_ms=(0.4, 2.5)) * np.exp(-t / 0.3)
            cr[ch] = lowpass(snap, crack_lp, 2) * 1.0 + tear * 0.22
        cr = _norm(cr, crack)
        bm = lowpass(colored(n, 2.0, seed + 50), 380, 2) * env_smooth(
            [(0, 0), (0.012, 1), (0.25, 0.5), (1.6, 0)], n)
        bm = _norm(bm, 1.0) + 0.8 * sub_boom(58, 30, dur=dur, tau=0.25, seed=seed + 51)[:n] * \
            np.exp(-t / 0.7)
        bm = _norm(bm, 0.85 * boom)
        out = out + cr + pan(bm, 0.0) * 1.0
    return out


def lightning_sizzle(seed, dur=0.14):
    """Electric 'leader' sizzle right before a very close strike."""
    n = ns(dur + 0.05)
    t = tvec(n)
    rate = 900 * np.clip(t / dur, 0, 1) ** 2 * (t < dur)
    out = np.zeros((2, n))
    for ch in range(2):
        out[ch] = crackle(n, rate, seed + ch, hp=2500, tau_ms=(0.15, 0.5))
    return _norm(out, 0.5)


# --------------------------------------------------------------------------
# heartbeat, stone
# --------------------------------------------------------------------------
def heartbeat(intensity=1.0, seed=0):
    n = ns(1.2)
    t = tvec(n)
    y = np.zeros(n)
    for dt, amp, f1, f2 in ((0.0, 1.0, 46.0, 33.0), (0.29, 0.55, 50.0, 37.0)):
        tt = np.maximum(t - dt, 0)
        on = (t >= dt).astype(float)
        f = f2 + (f1 - f2) * np.exp(-tt / 0.06)
        ph = np.cumsum(f * on) / SR
        e = (1 - np.exp(-tt / 0.006)) * np.exp(-tt / 0.17) * on
        y += amp * np.sin(2 * np.pi * ph) * e
        att = (1 - np.exp(-tt / 0.002)) * on
        body = bandpass(white(n, seed + int(dt * 100)), 60, 160) * np.exp(-tt / 0.05) * att
        y += 0.25 * amp * body
        click = lowpass(white(n, seed + 5 + int(dt * 100)), 900, 2) * np.exp(-tt / 0.007) * att
        y += 0.12 * amp * click
    y = saturate(y * (1.0 + 0.3 * intensity), 1.6)   # harmonics at 2f/3f: audible on small speakers
    return _norm(y, 1.0) * intensity


def stone_crack(seed, size=1.0):
    """Sharp, close stone crack -> stereo."""
    g = rng(seed)
    n = ns(0.7)
    t = tvec(n)
    snap = white(n, seed) * np.exp(-t / 0.0025) * (1 - np.exp(-t / 0.0002))
    snap = highpass(snap, 900, 2)
    micro_rate = 3500 * np.exp(-t / 0.035) + 120 * np.exp(-t / 0.15)
    micro = crackle(n, micro_rate, seed + 1, hp=1200, lp=14000, tau_ms=(0.2, 0.9)) * 0.25
    modes = np.zeros(n)
    for _ in range(6):
        f = g.uniform(1300, 6500)
        modes += g.uniform(0.2, 0.5) * np.sin(2 * np.pi * f * t + g.uniform(0, 6.28)) * \
            np.exp(-t / g.uniform(0.012, 0.05))
    thunk = np.sin(2 * np.pi * phase_cycles(160 * (1 + 0.5 * np.exp(-t / 0.01)))) * np.exp(-t / 0.035) * 0.6
    y = snap + micro + modes * (1 - np.exp(-t / 0.0005)) * 0.5 + thunk
    out = np.stack([y, np.roll(y, 9) * 0.92])   # tiny inter-aural offset
    out[:, :9] *= 0
    return _norm(out, 1.0) * size


# --------------------------------------------------------------------------
# creature vocal tract (shared by breath, growl, roar)
# --------------------------------------------------------------------------
def _formant_filter(x, t0, formant_fn, tilt_hz=None, floor=0.015):
    """Time-varying formant filter in the STFT domain.
    formant_fn(times (T,)) -> list of (freq (T,), bw (T,), amp)."""
    def gain(f, t):
        G = np.full((len(t), len(f)), floor)
        for fc, bw, a in formant_fn(t):
            fc = np.broadcast_to(np.asarray(fc, float), t.shape)[:, None]
            bw = np.broadcast_to(np.asarray(bw, float), t.shape)[:, None]
            G += a * lorentz(f[None, :], fc, bw)
        if tilt_hz:
            G *= lp_curve(f, tilt_hz, 1)[None, :]
        return G
    return spectral_filter(x, gain, nfft=2048, hop=256)


def _jitter(n, seed, cutoff=60.0, amount=0.05):
    j = lowpass(white(n, seed), cutoff, 2)
    return 1.0 + amount * j / (np.std(j) + 1e-12)


def roughness(n, seed, f_lo=30.0, f_hi=70.0, depth=0.45, rate=2.0):
    """Irregular 30-70 Hz amplitude modulation ('pitched-down' roughness)."""
    fm = 0.5 * (f_lo + f_hi) + 0.5 * (f_hi - f_lo) * smooth_random(n, rate, seed)
    return 1.0 - depth * (0.5 + 0.5 * np.sin(2 * np.pi * phase_cycles(fm)))


def creature_exhale(seed, dur=2.2):
    """Huge-lunged exhale: turbulent noise through a giant vocal tract,
    with a slow 'snore' flutter. Stereo."""
    n = ns(dur)
    t = tvec(n)
    env = env_smooth([(0, 0), (0.28, 1.0), (0.9, 0.85), (dur - 0.2, 0.15), (dur, 0)], n)
    flutter = 1 + 0.35 * np.sin(2 * np.pi * phase_cycles(17 + 4 * smooth_random(n, 1.0, seed)))
    out = np.zeros((2, n))
    for ch in range(2):
        src = colored(n, 0.6, seed + ch) * env * flutter
        def fm(tt):
            dark = np.interp(tt, [0, dur], [1.0, 0.8])
            return [(170 * dark, 110, 1.0), (430 * dark, 180, 0.7), (880 * dark, 300, 0.4),
                    (1700 * dark, 500, 0.2), (3000, 900, 0.07)]
        out[ch] = _formant_filter(src, 0, fm)
    rumble = lowpass(colored(n, 2.0, seed + 9), 120, 2) * env * 0.5
    out += pan(_norm(rumble, 1.0) * 0.4, 0)
    return _norm(out, 1.0)


def growl(seed, dur=1.6, f_from=30.0, f_to=52.0, rise=True):
    """Low guttural growl: jittered glottal pulses with period doubling,
    giant-tract formants and roughness; crescendo if rise."""
    n = ns(dur + 0.4)
    t = tvec(n)
    f0 = np.exp(env_smooth([(0, math.log(f_from)), (dur, math.log(f_to)), (dur + 0.4, math.log(f_to * 0.85))], n))
    src = np.zeros(n)
    for k in range(2):
        s, _ = glottal(f0 * (1 + 0.015 * k) * _jitter(n, seed + k, 50, 0.07), seed + 10 + k,
                       shimmer=0.3, subharm=0.45)
        src += s
    src += 0.3 * highpass(colored(n, 0.5, seed + 3), 200) * (0.6 + 0.4 * np.abs(src) / (np.abs(src).max() + 1e-9))
    env = env_smooth([(0, 0), (0.25, 0.35), (dur * 0.7, 0.8), (dur, 1.0), (dur + 0.35, 0)], n) if rise else \
        env_smooth([(0, 0), (0.15, 1.0), (dur, 0.7), (dur + 0.35, 0)], n)
    src *= env * roughness(n, seed + 5, 22, 45, 0.4)

    def fm(tt):
        return [(230, 120, 1.0), (520, 160, 0.8), (980, 260, 0.45), (1800, 400, 0.18), (2900, 700, 0.06)]
    y = _formant_filter(src, 0, fm)
    y = saturate(_norm(y, 1.0) * 2.0, 2.0)
    out = np.stack([y, np.roll(y, 25)])
    return _norm(out, 1.0)


def inhale_strain(seed, dur=1.1):
    """Deep inhale (rising, airy) with a tense low strain underneath."""
    n = ns(dur + 0.3)
    t = tvec(n)
    env = env_smooth([(0, 0), (dur * 0.85, 1.0), (dur, 0.6), (dur + 0.25, 0)], n)
    out = np.zeros((2, n))
    for ch in range(2):
        src = colored(n, 0.3, seed + ch) * env
        def fm(tt):
            up = np.interp(tt, [0, dur], [0.8, 1.25])
            return [(220 * up, 150, 1.0), (600 * up, 260, 0.8), (1300 * up, 400, 0.5),
                    (2600 * up, 800, 0.25)]
        out[ch] = _formant_filter(src, 0, fm)
    out = _norm(out, 1.0) * 0.8
    strain = growl(seed + 7, dur=dur, f_from=26, f_to=38)[:, :n]
    return _norm(out + 0.55 * strain, 1.0)


def roar(A, seed=777):
    """THE ROAR. Times from anchors: roar (start), roar_peak, roar_end.

    (a) growl body: 3 'throats' of Rosenberg glottal pulses ~46->84->46 Hz
        with heavy jitter (5 %), shimmer (25 %) and period doubling, plus a
        sine sub-octave for chest weight; giant-tract formants
    (b) scream: glottal pulses 150->320->150 Hz with vowel morph 'aa'->'oh'
    (c) rasp/breath: pitch-synchronous + turbulent noise through formants
    (d) saturation (tanh) of the layered sum
    (e) roughness: AM at a wandering 30-70 Hz
    (f) long cathedral reverb is applied by the mixer send.
    Returns stereo, starting at the roar onset."""
    L = A["roar_end"] - A["roar"]
    pk = A["roar_peak"] - A["roar"]
    dur = L + 0.7
    n = ns(dur)
    t = tvec(n)
    g = rng(seed)
    def vow_at(tt):                       # vowel morph: 0 = 'aa' (to the peak) -> 1 = 'oh'
        return np.clip((tt - pk) / max(L - pk, 0.1), 0, 1)

    # ---- (a) growl body
    f_body = env_smooth([(0, 44), (0.22, 60), (pk, 84), (pk + 0.45, 78), (L - 0.7, 70),
                         (L - 0.1, 50), (L + 0.6, 38)], n)
    body = np.zeros((2, n))
    for k in range(3):
        fk = f_body * (1 + 0.013 * (k - 1)) * _jitter(n, seed + k, 70, 0.05)
        s, ph = glottal(fk, seed + 10 + k, shimmer=0.25, subharm=0.35)
        body += pan(s, (k - 1) * 0.35)
    def fm_body(tt):        # giant vocal tract: low formants, 'aa' -> 'oh'
        v = vow_at(tt)
        return [(280 - 60 * v, 140, 1.0), (640 - 150 * v, 190, 0.85), (1150 - 250 * v, 270, 0.5),
                (2100 - 150 * v, 420, 0.25), (3000, 650, 0.1)]
    body = np.stack([_formant_filter(body[c], 0, fm_body) for c in range(2)])
    body = _norm(body, 1.0)
    sub = np.sin(2 * np.pi * phase_cycles(f_body * 0.5)) * 0.8
    sub += 0.3 * np.sin(2 * np.pi * phase_cycles(f_body))

    # ---- (b) mid scream layer
    f_scr = env_smooth([(0, 150), (0.18, 190), (pk, 320), (pk + 0.35, 300), (L - 0.65, 215),
                        (L - 0.05, 150), (L + 0.6, 125)], n)
    wob = 1 + 0.018 * np.sin(2 * np.pi * phase_cycles(6.5 + smooth_random(n, 2, seed + 30)))
    scr, scr_ph = glottal(f_scr * wob * _jitter(n, seed + 31, 90, 0.015), seed + 32,
                          shimmer=0.18, subharm=0.15, open_q=0.45)
    scr2, _ = glottal(f_scr * 1.007 * wob * _jitter(n, seed + 33, 90, 0.015), seed + 34,
                      shimmer=0.18, subharm=0.1, open_q=0.45)

    def fm_scr(tt):
        v = vow_at(tt)
        return [(730 - 300 * v, 110, 1.0), (1150 - 360 * v, 130, 0.75), (2450 - 150 * v, 180, 0.35),
                (3300, 260, 0.2), (4100, 350, 0.08)]
    scream = np.stack([_formant_filter(scr, 0, fm_scr, tilt_hz=5000),
                       _formant_filter(scr2, 0, fm_scr, tilt_hz=5000)])
    scream = _norm(scream, 1.0)
    scr_env = env_smooth([(0, 0), (0.12, 0.25), (pk, 1.0), (pk + 0.5, 0.85), (L - 0.5, 0.45),
                          (L, 0.08), (L + 0.3, 0)], n)

    # ---- (c) rasp / breath noise (pitch-synchronous bursts + turbulence)
    pulse = 0.55 + 0.45 * (np.cos(2 * np.pi * ph) > 0.2)
    rasp = np.zeros((2, n))
    for ch in range(2):
        nz = white(n, seed + 40 + ch) * pulse

        def fm_r(tt):
            v = vow_at(tt)
            return [(500 - 120 * v, 300, 0.7), (1100 - 250 * v, 400, 1.0), (2300, 700, 0.8),
                    (3600, 1000, 0.45), (6000, 2500, 0.2)]
        rasp[ch] = _formant_filter(nz, 0, fm_r)
    rasp = _norm(rasp, 1.0)

    # ---- envelopes & layering
    env = env_smooth([(0, 0), (0.05, 0.3), (pk * 0.55, 0.78), (pk, 1.0), (pk + 0.35, 0.94),
                      (L - 0.75, 0.82), (L - 0.25, 0.5), (L, 0.2), (L + 0.6, 0)], n)
    rough = roughness(n, seed + 50, 30, 70, 0.42, 2.5)
    mix = (1.0 * body + 0.9 * scream * scr_env + 0.22 * rasp * (0.4 + 0.6 * scr_env)) * env * rough
    mix += pan(sub * env * rough, 0) * 0.45
    # ---- saturation (drive follows the envelope -> grittier at the peak)
    mix = saturate(mix * (0.7 + 1.1 * env), 1.8)
    mix = biquad(mix, "peak", 160, 0.8, 3.0)      # chest
    mix = biquad(mix, "peak", 2600, 1.2, 2.0)     # bite/presence
    mix = highpass(mix, 24, 2)
    return _norm(mix, 1.0)


# --------------------------------------------------------------------------
# wings
# --------------------------------------------------------------------------
def membrane_snap(seed, size=1.0):
    """Leathery membrane snapping taut: band-passed burst with decaying flutter."""
    n = ns(0.6)
    t = tvec(n)
    y = bandpass(white(n, seed), 140 / size, 1800, 2) * np.exp(-t / 0.06) * (1 - np.exp(-t / 0.0015))
    y *= 1 + 0.6 * np.sin(2 * np.pi * 24 * t) * np.exp(-t / 0.15)
    thump = np.sin(2 * np.pi * phase_cycles(70 / size * (1 + 0.5 * np.exp(-t / 0.02)))) * np.exp(-t / 0.08)
    crack = highpass(white(n, seed + 1), 1500) * np.exp(-t / 0.004) * 0.4
    return _norm(y + 0.8 * thump + crack, 1.0)


def leather_rustle(dur, seed, density=60.0):
    """Crinkly membrane rustle: noise through short random grains."""
    n = ns(dur)
    out = np.zeros((2, n))
    for ch in range(2):
        imp = np.abs(sparse_impulses(n, density, seed + ch, 0.7))
        grain = np.hanning(ns(0.018))
        envl = signal.fftconvolve(imp, grain)[:n]
        out[ch] = bandpass(white(n, seed + 5 + ch), 700, 5000) * envl
    return _norm(out, 1.0)


def wing_unfurl(seed, dur=3.2, hits=((1.3, -1), (1.8, 1))):
    """Wings unfurling. `hits` = [(time relative to start, side -1/+1)] of the
    wing smashes that follow: each wing's big whoosh peaks just before its hit."""
    n = ns(dur + 0.8)
    out = np.zeros((2, n))
    env = env_smooth([(0, 0), (0.4, 0.6), (1.6, 1.0), (dur, 0.3), (dur + 0.5, 0)], n)
    out += leather_rustle(dur + 0.8, seed) * env * 0.35
    # two huge whooshes, one per wing, each sweeping towards its smash
    for k, (th, side) in enumerate(hits):
        pk = min(0.85, max(th - 0.08, 0.3))
        w = whoosh(pk + 1.0, [(0, 160), (pk, 700), (pk + 1.0, 220)], pk, seed + 10 + k, q=1.1, decay=0.25)
        _place(out, pan(w, np.linspace(0.3 * side, 0.85 * side, len(w))) * 0.9, ns(th - 0.08 - pk))
    # membrane snaps as the wings catch air (left wing first, then right),
    # all before the wing smashes that follow ~1.3 s after the unfurl starts
    for k, (st, p, sz) in enumerate(((0.3, -0.6, 0.8), (0.62, 0.6, 0.8), (0.9, -0.5, 1.3),
                                     (1.05, 0.5, 1.3))):
        _place(out, pan(membrane_snap(seed + 20 + k, sz), p) * (0.7 + 0.2 * sz), ns(st))
    thump = sub_boom(55, 30, 1.2, 1.0, seed + 30, tau=0.1)
    _place(out, pan(thump, 0) * 0.6, ns(1.3))
    return _norm(out, 1.0)


def wingbeat(kind, seed):
    """Returns (stereo, preroll): preroll = seconds before the cue time
    where the signal starts (downstroke builds up to the cue)."""
    P = {"launch": (0.55, 2.2, 1.0, 0.55), "storm": (0.42, 1.3, 0.8, 0.4),
         "sky": (0.5, 0.9, 0.45, 0.6)}[kind]
    pre, size, thump_amt, air = P
    dur = pre + 1.6
    n = ns(dur)
    out = np.zeros((2, n))
    lo = 110 / size ** 0.4
    for ch in range(2):
        w = whoosh(pre + 0.9, [(0, lo), (pre, lo * 5.5), (pre + 0.9, lo * 1.6)], pre,
                   seed + ch, q=1.0, attack_pow=2.2, decay=0.28)
        if kind == "sky":
            w += 0.5 * whoosh(pre + 0.9, [(0, 600), (pre, 2800), (pre + 0.9, 900)], pre,
                              seed + 5 + ch, q=0.8, decay=0.3)
        _place(out[ch], w, 0)
        # upstroke, softer & brighter
        u = whoosh(0.9, [(0, 300), (0.45, 1300), (0.9, 500)], 0.45, seed + 8 + ch, q=1.2, decay=0.25)
        _place(out[ch], u * 0.35, ns(pre + 0.45))
    out = _norm(out, 1.0)
    snap = membrane_snap(seed + 20, size=min(size, 1.5))
    _place(out, pan(snap, 0) * (0.6 if kind != "sky" else 0.25), ns(pre))
    th = sub_boom(48, 26, 1.0, 1.0, seed + 30, tau=0.12)
    _place(out, pan(th, 0) * thump_amt, ns(pre - 0.01))
    return _norm(out, 1.0), pre


def launch_blast(seed):
    """39.2: colossal downstroke + air blast + debris blown out."""
    wb, pre = wingbeat("launch", seed)
    n = ns(4.5)
    out = np.zeros((2, n))
    _place(out, wb, 0)
    t = tvec(n)
    tb = np.maximum(t - pre, 0)
    on = (t >= pre).astype(float)
    blast = np.zeros((2, n))
    for ch in range(2):
        nz = colored(n, 1.0, seed + 40 + ch)
        fc = 400 + 6000 * np.exp(-tb / 0.18)
        blast[ch] = tv_biquad(nz, "lowpass", fc, 0.8) * np.exp(-tb / 0.35) * on * (1 - np.exp(-tb / 0.003))
    out += _norm(blast, 0.9)
    boom = sub_boom(60, 22, 3.0, 1.0, seed + 50, tau=0.3)
    _place(out, pan(boom, 0) * 1.0, ns(pre))
    deb = debris_cascade(2.6, [(0, 160), (0.6, 90), (2.0, 15), (2.6, 0)], seed + 60,
                         size_mu=-0.5, size_sigma=0.7, spread=1.0, chunk_times=(0.25, 0.6, 1.1),
                         chunk_size=2.0)
    _place(out, deb * 0.45, ns(pre + 0.05))
    return _norm(out, 1.0), pre


# --------------------------------------------------------------------------
# destruction
# --------------------------------------------------------------------------
def impact_boom(seed, size=1.0, crumble=2.6, exterior=False):
    """Massive stone impact: sub drop + LP-swept crash + crunch + crumble tail."""
    g = rng(seed)
    dur = 1.0 + crumble + 0.8
    n = ns(dur)
    t = tvec(n)
    out = np.zeros((2, n))
    for ch in range(2):
        nz = colored(n, 0.8, seed + ch)
        fc = 700 + 9000 * np.exp(-t / 0.12)
        crash = tv_biquad(nz, "lowpass", fc, 0.7) * np.exp(-t / 0.28) * (1 - np.exp(-t / 0.0015))
        crunch_rate = 4000 * np.exp(-t / 0.08) + 300 * np.exp(-t / 0.5)
        crunch = crackle(n, crunch_rate, seed + 10 + ch, hp=300, lp=9000, tau_ms=(0.6, 4.0)) * \
            np.exp(-t / 0.6)
        out[ch] = _norm(crash, 1.0) + 0.45 * _norm(crunch, 1.0)
    boom = sub_boom(70 * size ** -0.2, 24, 2.6, 1.0, seed + 20, tau=0.22)
    _place(out, pan(boom, 0) * 1.1, 0)
    deb = debris_cascade(crumble, [(0, 220), (0.5, 120), (crumble * 0.7, 25), (crumble, 0)],
                         seed + 30, size_mu=-0.6, size_sigma=0.7, spread=0.9,
                         chunk_times=sorted(g.uniform(0.3, crumble * 0.8, 5)), chunk_size=2.4)
    _place(out, deb * 0.5, ns(0.05))
    return _norm(out, 1.0)


def roof_collapse(seed, dur=2.0, duck=None):
    """Long rumbling crash: rumble bed + dense debris + big blocks."""
    g = rng(seed)
    tot = dur + 2.5
    n = ns(tot)
    t = tvec(n)
    times = np.sort(g.uniform(0.0, dur, 9))
    bumps = random_bumps(n, times, g.uniform(0.5, 1.0, 9), g.uniform(0.2, 0.6, 9))
    bumps *= env_smooth([(0, 0), (0.08, 1), (dur, 0.8), (tot, 0)], n)
    out = np.zeros((2, n))
    for ch in range(2):
        r = lowpass(colored(n, 2.0, seed + ch), 220, 4)
        r += 0.35 * bandpass(colored(n, 1.0, seed + 5 + ch), 150, 1500, 2)
        out[ch] = r * bumps
    out = _norm(out, 0.9)
    deb = debris_cascade(dur + 1.5, [(0, 120), (0.3, 300), (dur, 200), (dur + 1.5, 0)], seed + 10,
                         size_mu=-0.4, size_sigma=0.8, spread=1.0,
                         chunk_times=sorted(g.uniform(0.1, dur + 0.8, 10)), chunk_size=2.6)
    _place(out, deb * 0.55, 0)
    if duck is not None:   # leave room for the roar in the mids/highs
        out *= duck(n)
    return _norm(out, 1.0)


def wall_burst(seed, dur=1.7):
    """Exterior: wall explodes outward, debris whizzing past camera."""
    g = rng(seed)
    out = np.zeros((2, ns(dur + 3.5)))
    _place(out, impact_boom(seed, 1.3, crumble=2.2, exterior=True) * 1.0, 0)
    for k in range(7):
        st = g.uniform(0.05, dur * 0.8)
        d = g.uniform(0.35, 0.7)
        side = g.choice([-1, 1])
        f1 = g.uniform(900, 2500)
        w = whoosh(d, [(0, f1), (d * 0.5, f1 * 0.8), (d, f1 * 0.35)], d * 0.5, seed + 10 + k, q=2.0,
                   attack_pow=3.0, decay=0.08)
        p = np.linspace(-0.9 * side, 0.9 * side, len(w))
        _place(out, pan(w, p) * g.uniform(0.3, 0.6), ns(st))
        imp = _impact(g.uniform(1.0, 2.5), g, 0.9)
        _place(out, pan(imp, 0.9 * side) * 0.5, ns(st + d * 0.8))
    return _norm(out, 1.0)


# --------------------------------------------------------------------------
# body movement
# --------------------------------------------------------------------------
def claw_scrape(seed, dur=0.8):
    """Claws dragging on stone: stick-slip modulated band noise + screech partials."""
    g = rng(seed)
    n = ns(dur)
    t = tvec(n)
    ss = 55 + 25 * smooth_random(n, 6, seed)
    stick = 0.5 + 0.5 * np.sign(np.sin(2 * np.pi * phase_cycles(ss)))
    stick = _onepole_lp(stick, 400)
    y = bandpass(white(n, seed + 1), 1800, 7500, 2) * (0.3 + 0.7 * stick)
    for f in (2300, 3150, 4400):
        f = f * g.uniform(0.9, 1.1) * (1 + 0.03 * smooth_random(n, 3, seed + int(f)))
        y += 0.08 * np.sin(2 * np.pi * phase_cycles(f)) * stick
    env = env_smooth([(0, 0), (0.05, 1), (dur * 0.7, 0.8), (dur, 0)], n)
    return _norm(y * env, 1.0)


def body_shift(seed, dur=3.5):
    """Heavy body shifting: low friction rumble + stone grinding."""
    n = ns(dur)
    t = tvec(n)
    out = np.zeros((2, n))
    env = env_smooth([(0, 0), (0.4, 0.8), (1.5, 1.0), (dur - 0.6, 0.6), (dur, 0)], n)
    for ch in range(2):
        rum = lowpass(colored(n, 2.0, seed + ch), 180, 4)
        grind_am = 0.5 + 0.5 * np.abs(np.sin(2 * np.pi * phase_cycles(11 + 5 * smooth_random(n, 2, seed + 3 + ch))))
        grind = bandpass(colored(n, 1.0, seed + 5 + ch), 180, 1400, 2) * grind_am
        out[ch] = _norm(rum, 1.0) * 0.8 + _norm(grind, 1.0) * 0.45
    out += debris_cascade(dur, [(0, 10), (1.0, 40), (dur, 10)], seed + 9, size_mu=-1.3,
                          size_sigma=0.5, spread=0.8)[:, :n] * 0.5
    return _norm(out * env, 1.0)


def floor_thud(seed):
    n = ns(2.2)
    out = pan(sub_boom(62, 30, 2.2, 1.0, seed, tau=0.12), 0)
    t = tvec(n)
    low = lowpass(white(n, seed + 1), 300, 2) * np.exp(-t / 0.05) * (1 - np.exp(-t / 0.002))
    out += pan(_norm(low, 0.7), 0)
    deb = debris_cascade(1.2, [(0, 80), (0.4, 20), (1.2, 0)], seed + 2, size_mu=-1.2, size_sigma=0.5)
    _place(out, deb * 0.3, ns(0.03))
    return _norm(out, 1.0)


# --------------------------------------------------------------------------
# energy / magic
# --------------------------------------------------------------------------
def energy_surge(seed, dur=2.2, pan_from=-0.8, pan_to=0.8, bright=1.0):
    """Traveling energy surge along the body: whoosh + electric crackle +
    buzz + high celestial shimmer, panned across."""
    g = rng(seed)
    n = ns(dur + 0.6)
    t = tvec(n)
    env = env_smooth([(0, 0), (0.25 * dur, 0.8), (0.55 * dur, 1.0), (dur, 0.35), (dur + 0.5, 0)], n)
    p = np.interp(t, [0, dur], [pan_from, pan_to])
    w = whoosh(dur + 0.6, [(0, 220), (0.5 * dur, 2200 * bright), (dur + 0.6, 700)], 0.5 * dur,
               seed, q=1.4, attack_pow=1.6, decay=0.5)
    out = pan(_norm(w, 1.0) * 0.8, p)
    rate = 40 + 260 * env
    cr = crackle(n, rate, seed + 1, hp=2200, tau_ms=(0.15, 0.6))
    jit = np.clip(p + 0.3 * smooth_random(n, 8, seed + 2), -1, 1)
    out += pan(_norm(cr, 1.0) * 0.55 * env, jit)
    buzz_f = 55 * (1 + 0.04 * smooth_random(n, 9, seed + 3))
    buzz = bandpass(osc_saw(buzz_f), 200, 2200) * (1 + 0.5 * np.sin(2 * np.pi * 7 * t))
    out += pan(_norm(buzz, 1.0) * 0.25 * env, p * 0.7)
    shimmer = np.zeros(n)
    for k, ratio in enumerate((16, 24, 30, 36, 40, 48)):     # D harmonics around 1.2-3.5 kHz
        f = 73.42 * ratio * bright ** 0.5
        am = 0.5 + 0.5 * smooth_random(n, 14, seed + 10 + k)
        shimmer += np.sin(2 * np.pi * f * t + g.uniform(0, 6.28)) * am / (1 + 0.2 * k)
    out += width(pan(_norm(shimmer, 1.0) * 0.22 * env * bright, p), 1.5)
    return _norm(out, 1.0)


def energy_pulse(seed, bright=1.0):
    n = ns(2.0)
    t = tvec(n)
    out = energy_surge(seed, dur=1.2, pan_from=-0.3, pan_to=0.3, bright=bright)[:, :n] * 0.8
    out = np.pad(out, ((0, 0), (0, max(0, n - out.shape[1]))))[:, :n]
    whomp = sub_boom(70, 34, 1.5, 1.0, seed + 5, tau=0.15)
    _place(out, pan(whomp, 0) * 0.6, ns(0.25))
    return _norm(out, 1.0)


def eye_open_boom(seed):
    """Deep sub boom + airy bloom (the music supplies the bell chord)."""
    n = ns(4.0)
    t = tvec(n)
    out = pan(sub_boom(52, 24, 4.0, 1.0, seed, tau=0.5, sat=1.3), 0)
    bloom = np.zeros((2, n))
    for ch in range(2):
        bloom[ch] = lowpass(colored(n, 1.0, seed + 1 + ch), 1200, 2)
    bloom *= env_smooth([(0, 0), (0.05, 1), (0.6, 0.4), (2.5, 0)], n)
    out += _norm(bloom, 0.35)
    return _norm(out, 1.0)


def flare_shimmer(seed, dur=3.0):
    """Diamond-ring flare: shimmering, airy upward glissando of high partials."""
    g = rng(seed)
    n = ns(dur)
    t = tvec(n)
    out = np.zeros((2, n))
    for k in range(26):
        f0 = g.uniform(1500, 4500)
        glide = 2 ** (1.2 * (1 - np.exp(-t / 0.7)))
        am = (0.5 + 0.5 * smooth_random(n, g.uniform(8, 20), seed + k)) ** 2
        s = np.sin(2 * np.pi * phase_cycles(f0 * glide) + g.uniform(0, 6.28)) * am
        out += pan(s, g.uniform(-0.9, 0.9))
    air = np.stack([highpass(white(n, seed + 100 + c), 5000, 2) for c in range(2)])
    out = _norm(out, 1.0) + _norm(air, 0.35)
    env = env_smooth([(0, 0), (0.18, 0.7), (0.45, 1.0), (1.2, 0.6), (dur, 0)], n)
    return _norm(out * env, 1.0)


def cloud_whoosh(seed, dur=1.6):
    """Diving into cloud: big, muffled (low-passed) whoosh."""
    n = ns(dur)
    out = np.zeros((2, n))
    for ch in range(2):
        w = whoosh(dur, [(0, 900), (0.5, 450), (dur, 160)], 0.45, seed + ch, q=0.6, decay=0.45)
        out[ch] = lowpass(w, 900, 2)
    return _norm(out, 1.0)


# --------------------------------------------------------------------------
# cue dispatcher
# --------------------------------------------------------------------------
def space_for(t, A):
    """Which reverb a diegetic event at time t lives in."""
    if A["interior"] <= t < A["exterior"]:
        return "cathedral"
    if t >= A["sky"] - 0.05:
        return "sky"
    return "valley"


def render_sfx(tl, n):
    """Generate every SFX cue. Returns (sfx Bus, duck-key Bus)."""
    A = tl.anchors()
    bus = Bus("sfx", n)
    key = Bus("key", n)
    hb_count = 0
    crack_count = 0

    def put(sig, t, gain, p=0.0, send=0.25, key_amt=0.0, space=None, fout=0.05):
        sp = space or space_for(t, A)
        bus.place(sig, t, gain, p, sends={sp: send}, fout=fout)
        if key_amt > 0:
            key.place(sig, t, gain * key_amt, p, fout=fout)

    for i, c in enumerate(tl.cues):
        seed = 5000 + 37 * i
        if c.type == "lightning":
            kind = thunder_kind(c)
            th = thunder(kind, seed)
            gain = {"distant": 0.75, "big": 1.1, "close": 1.4, "sharp": 1.1, "huge": 1.4}[kind]
            p = {"distant": -0.3, "big": 0.25, "close": -0.15, "sharp": 0.3, "huge": -0.35}[kind]
            th = th * 1.0
            put(th, c.thunder_at, gain, p, send=0.35 if kind != "distant" else 0.5,
                key_amt=0.6 if kind != "distant" else 0.0, space="valley", fout=0.6)
            if THUNDER[kind][6] > 0 and c.thunder_at - c.t < 0.4:
                sz = lightning_sizzle(seed + 1)
                put(sz, c.thunder_at - 0.14, 0.45 * THUNDER[kind][6] * gain, p, send=0.2, space="valley")
        elif c.type == "heartbeat":
            hb_count += 1
            put(heartbeat(1.0 + 0.15 * (hb_count - 1), seed), c.t, 0.72 + 0.08 * hb_count, 0,
                send=0.18)
        elif c.type == "stone_crack":
            crack_count += 1
            put(stone_crack(seed, 1.0), c.t, 0.55 if crack_count == 1 else 0.48,
                0.15 if crack_count == 1 else -0.2, send=0.22)
            if c.has("grit", "trickle"):
                put(grit_trickle(2.0, seed + 3), c.t + 0.05, 0.3, -0.1, send=0.3)
        elif c.type == "eye_open":
            put(eye_open_boom(seed), c.t, 0.95, 0, send=0.35, key_amt=0.4)
        elif c.type == "energy":
            s, e = c.span(1.3)
            if e - s > 1.6:      # travelling surge along the body
                put(energy_surge(seed, e - s, -0.85, 0.85, 1.0), s, 0.5, 0, send=0.35)
            else:
                bright = 1.5 if c.has("bright") else 1.0
                put(energy_pulse(seed, bright), c.t, 0.42 * bright ** 0.5, 0, send=0.35)
        elif c.type == "debris":
            s, e = c.span(2.5)
            tt = c.text_times()
            if e - s <= 1.01 and tt and tt[-1] > c.t:
                e = tt[-1]
            d = e - s
            if c.has("big", "heavy", "chunk"):
                g = rng(seed)
                deb = debris_cascade(d, [(0, 60), (0.3, 150), (d * 0.6, 120), (d, 10)], seed,
                                     size_mu=-0.6, size_sigma=0.75, spread=0.9,
                                     chunk_times=sorted(g.uniform(0.1, d, 9)), chunk_size=2.6)
                put(deb, s, 0.6, 0, send=0.4)
            else:
                deb = debris_cascade(d, [(0, 30), (0.4, 110), (d * 0.5, 70), (d, 8)], seed,
                                     size_mu=-1.15, size_sigma=0.6, spread=0.8,
                                     chunk_times=(0.6, 1.5), chunk_size=1.6)
                put(deb, s, 0.5, 0, send=0.4)
        elif c.type == "creature":
            if c.has("exhale"):
                put(creature_exhale(seed), c.t, 0.6, 0, send=0.4)
                gs, ge = c.span(1.5)
                if gs > c.t:
                    put(growl(seed + 1, ge - gs, 30, 55, rise=True), gs, 0.42, 0, send=0.4)
            elif c.has("inhale", "crouch"):
                s, e = c.span(1.1)
                put(inhale_strain(seed, e - s), s, 0.55, 0, send=0.25)
                put(body_shift(seed + 2, e - s + 0.3), s, 0.35, 0, send=0.2)
        elif c.type == "movement":
            put(body_shift(seed, 3.6), c.t, 0.45, 0, send=0.35)
            for k, dt in enumerate((0.25, 0.95, 1.9)):
                put(claw_scrape(seed + 10 + k, 0.7 + 0.2 * k), c.t + dt, 0.22, (-0.5, 0.4, -0.2)[k],
                    send=0.35)
            for k, tt in enumerate([v for v in c.text_times() if v > c.t]):
                put(floor_thud(seed + 20 + k), tt, 0.85, (-0.3, 0.3)[k % 2], send=0.4)
        elif c.type == "wings":
            s, e = c.span(3.2)
            hits = [(d.t - s, -1 if d.has("left") else 1) for d in tl.all("destruction")
                    if s < d.t < e and d.has("left", "right")]
            put(wing_unfurl(seed, e - s, hits or ((1.3, -1), (1.8, 1))), s, 0.8, 0, send=0.35)
        elif c.type == "destruction":
            if c.has("roof"):
                s, e = c.span(2.0)
                rs, re_ = A["roar"] - s, A["roar_end"] - s

                def duckf(m, rs=rs, re_=re_):
                    return env_smooth([(0, 1), (rs, 1), (rs + 0.25, 0.3), (re_ - 0.3, 0.3),
                                       (re_, 1), (re_ + 1, 1)], m)
                put(roof_collapse(seed, e - s, duck=duckf), s, 0.8, 0.1, send=0.45, key_amt=0.4)
            elif c.has("wall", "exterior", "burst"):
                s, e = c.span(1.7)
                put(wall_burst(seed, e - s), s, 0.95, 0, send=0.3, key_amt=0.6, space="valley")
            else:
                p = -0.8 if c.has("left") else 0.8 if c.has("right") else 0.0
                put(impact_boom(seed, 1.0), c.t, 1.0, p, send=0.45, key_amt=0.8)
        elif c.type == "roar":
            r = roar(A, seed)
            put(r, A["roar"], 2.0, 0, send=0.33, key_amt=1.0, space="cathedral", fout=0.3)
        elif c.type == "wingbeat":
            if c.has("launch"):
                sig, pre = launch_blast(seed)
                put(sig, c.t - pre, 1.0, 0, send=0.3, key_amt=0.8, space="valley")
            else:
                kind = "sky" if c.t >= A["sky"] - 0.05 else "storm"
                sig, pre = wingbeat(kind, seed)
                gain = 0.75 if kind == "storm" else (0.42 if not c.has("final") else 0.5)
                put(sig, c.t - pre, gain, 0, send=0.3 if kind == "storm" else 0.45,
                    key_amt=0.3 if kind == "storm" else 0.0, space=space_for(c.t, A))
        elif c.type == "transition" and c.has("clouds"):
            put(cloud_whoosh(seed, A["storm_end"] - c.t + 0.4), c.t - 0.1, 0.55, 0, send=0.2,
                space="valley")
        elif c.type == "flare":
            put(flare_shimmer(seed, 3.2), c.t - 0.12, 0.32, 0, send=0.6, space="sky")
    return bus, key
