"""
mix.py -- buses, reverb sends, ducking, master chain and WAV export.

Signal flow
-----------
  generators --place()--> Bus (dry stereo buffer + per-reverb send buffers)
  Bus.render()  = dry + sum_r convolve(send_r, IR_r)      -> stem (2, N)
  music stem   *= sidechain duck gain (keyed from the SFX stem + roar)
  master        = sum(stems) -> DC/sub high-pass -> glue compressor
                  -> loudness normalisation -> true-peak look-ahead limiter
                  -> end fade to digital zero
  The master's gain curve is applied identically to every stem, so the
  exported stems sum exactly to the master.
"""
from __future__ import annotations

import wave

import numpy as np

from synth import (SR, ns, db, fades, pan, pan_stereo, make_ir, convolve_reverb,
                   compressor_gain, limiter_gain, lufs_integrated, highpass,
                   to_db, env_smooth)


# --------------------------------------------------------------------------
# reverbs (synthetic IRs). name -> make_ir kwargs
# --------------------------------------------------------------------------
REVERBS = {
    # vast stone nave: long, dark-ish, dense distant early reflections
    "cathedral": dict(length=7.5, rt_low=6.2, rt_high=2.4, predelay=0.045,
                      er_taps=30, er_span=0.22, er_gain=0.7, build=0.05,
                      hf_cut=9000.0, seed=11),
    # scoring-stage hall for non-diegetic music
    "hall": dict(length=4.5, rt_low=3.0, rt_high=1.6, predelay=0.025,
                 er_taps=24, er_span=0.09, er_gain=0.5, build=0.03,
                 hf_cut=12000.0, seed=23),
    # 'vast open sky': very long, smooth, slow build, bright air
    "sky": dict(length=9.0, rt_low=7.5, rt_high=5.0, predelay=0.07,
                er_taps=12, er_span=0.3, er_gain=0.25, build=0.25,
                hf_cut=14000.0, seed=37),
    # mountain valley: sparse late echoes, moderate tail (thunder, exterior)
    "valley": dict(length=5.0, rt_low=3.6, rt_high=1.2, predelay=0.09,
                   er_taps=10, er_span=0.9, er_gain=0.9, build=0.12,
                   hf_cut=6000.0, seed=41),
}


class Bus:
    """A stereo stem with reverb sends."""

    def __init__(self, name: str, n: int):
        self.name = name
        self.n = n
        self.dry = np.zeros((2, n))
        self.sends: dict[str, np.ndarray] = {}

    def _add(self, buf, sig, start):
        s0, s1 = start, start + sig.shape[-1]
        a, b = max(s0, 0), min(s1, self.n)
        if b > a:
            buf[:, a:b] += sig[:, a - s0:b - s0]

    def place(self, sig, t: float, gain: float = 1.0, pan_pos=0.0, sends=None,
              fin: float = 0.002, fout: float = 0.015, dry: float = 1.0):
        """Mix a mono/stereo event starting at time t (s). Mono events are
        equal-power panned with `pan_pos`; every event gets short fades."""
        sig = np.asarray(sig, float)
        sig = fades(sig, fin, fout) * gain
        sig = pan(sig, pan_pos) if sig.ndim == 1 else pan_stereo(sig, pan_pos)
        start = int(round(t * SR))
        if dry:
            self._add(self.dry, sig * dry, start)
        for name, amt in (sends or {}).items():
            if amt <= 0:
                continue
            if name not in self.sends:
                self.sends[name] = np.zeros((2, self.n))
            self._add(self.sends[name], sig * amt, start)

    def render(self, irs: dict) -> np.ndarray:
        out = self.dry.copy()
        for name, send in self.sends.items():
            out += convolve_reverb(send, irs[name])
        return out


def build_irs(names=None):
    names = names or list(REVERBS)
    return {k: make_ir(**REVERBS[k]) for k in names}


# --------------------------------------------------------------------------
# mastering
# --------------------------------------------------------------------------
def duck_gain(key, n, thresh_db=-22.0, ratio=3.0, max_red_db=9.0):
    """Sidechain gain for the music bus from a key signal."""
    return compressor_gain(key, thresh_db, ratio, attack=0.012, release=0.45,
                           knee_db=8.0, max_red_db=max_red_db)


def master(stems: dict, anchors: dict, target_lufs=-15.0, ceiling_db=-1.2):
    """Returns (master (2,N), processed stems dict, info dict)."""
    names = list(stems)
    n = stems[names[0]].shape[-1]
    # 1) DC / infrasonic clean-up on each stem (linear -> stems still sum)
    stems = {k: highpass(v, 18.0, 2) for k, v in stems.items()}
    mix = sum(stems.values())

    # 2) gentle glue compression (slow, 1.8:1) - gain curve shared by stems
    pre = lufs_integrated(mix)
    trim = db(target_lufs - pre)
    g_comp = compressor_gain(mix * trim, thresh_db=-17.0, ratio=1.8, attack=0.03,
                             release=0.35, knee_db=10.0, max_red_db=6.0)
    gain = trim * g_comp

    # 3) iterate loudness normalisation + true-peak limiting
    for _ in range(4):
        y = mix * gain
        g_lim = limiter_gain(y, ceiling_db=ceiling_db, lookahead=0.006, release=0.12)
        out = y * g_lim
        err = target_lufs - lufs_integrated(out)
        if abs(err) < 0.1:
            break
        gain = gain * db(err)
    total = gain * g_lim

    # 4) end: guarantee decay to digital silence by the 'silence' anchor
    t_sil = anchors["silence"]
    fade_curve = env_smooth([(0.0, 1.0), (t_sil - 1.6, 1.0), (t_sil - 0.05, 0.0)], n)
    fade_curve[ns(t_sil - 0.05):] = 0.0
    # first ~20 ms: tiny fade-in so the file never starts on a click
    fade_curve[:ns(0.02)] *= np.linspace(0, 1, ns(0.02))
    total = total * fade_curve

    out = mix * total
    stems_out = {k: v * total for k, v in stems.items()}
    # summarise where the limiter works (> 1 dB), per 0.5 s window
    gr = -to_db(g_lim)
    w = ns(0.5)
    win = gr[: n // w * w].reshape(-1, w).max(axis=1)
    events = [(i * 0.5, float(v)) for i, v in enumerate(win) if v > 1.0]
    info = dict(pre_lufs=pre, gain_red_max_db=float(gr.max()),
                comp_red_max_db=float(-to_db(g_comp).min()), limiter_events=events)
    return out, stems_out, info


# --------------------------------------------------------------------------
# WAV export (24-bit PCM via the stdlib wave module)
# --------------------------------------------------------------------------
def write_wav24(path: str, x2: np.ndarray):
    x2 = np.clip(np.nan_to_num(x2), -1.0, 1.0 - 2.0 ** -23)
    q = np.ascontiguousarray(np.round(x2.T * (2 ** 23 - 1)).astype("<i4"))   # (n, 2)
    b = q.view(np.uint8).reshape(-1, 4)[:, :3].tobytes()   # little-endian 24 bit
    with wave.open(path, "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(3)
        w.setframerate(SR)
        w.writeframes(b)


def read_wav24(path: str) -> np.ndarray:
    with wave.open(path, "rb") as w:
        assert w.getsampwidth() == 3
        raw = np.frombuffer(w.readframes(w.getnframes()), np.uint8).reshape(-1, 3)
        ch = w.getnchannels()
    v = (raw[:, 0].astype(np.int32) | (raw[:, 1].astype(np.int32) << 8)
         | (raw[:, 2].astype(np.int32) << 16))
    v = np.where(v >= 2 ** 23, v - 2 ** 24, v)
    return (v.reshape(-1, ch).T / (2 ** 23 - 1)).astype(np.float64)
