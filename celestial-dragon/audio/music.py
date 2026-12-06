"""
music.py -- original score for "The Awakening of the Celestial Dragon".

Key plan: D minor (storm, cathedral, awakening, battle) -> D major / lydian
(above the clouds), with a Bb-lydian chromatic-mediant flare resolving to a
final D major add9.

The CELESTIAL MOTIF is the rising figure D - A - E - F# - A (root, fifth,
ninth, major third, fifth): first heard as bells when the eye opens (with
the F# 'golden' third glowing against the minor drone), in minor form
(D - A - E - F - A) on horns at the launch, then in full in the sky section
and once more, an octave higher, at the climax.

All sync points come from timeline.json via cues.Timeline.anchors(); beat
grids are fitted between anchors (~72 bpm) so the downbeats land exactly on
the percussion entry, the orchestral hit, the launch and the breakthrough.

Two music buses:
  music_a : everything up to the cloud dive (hall / cathedral reverbs); it is
            low-pass 'muffled' and faded as the dragon enters the clouds
  music_b : the sky section (vast 'sky' reverb)
"""
from __future__ import annotations

import os

import numpy as np

from synth import (SR, ns, tvec, rng, hz, env_smooth, smooth_random, osc_saw,
                   tv_biquad, pan, convolve_reverb, spectral_filter,
                   lp_curve, interp_at)
from instruments import (strings_note, Choir, brass_note, bell, harp, taiko, timpani,
                         timpani_roll, cymbal, cymbal_swell, reverse_cymbal, gong,
                         sub_boom, noise_riser, air_pad, glide_strings,
                         GLOCK)
from mix import Bus

DEBUG = os.environ.get("CD_DEBUG") == "1"   # print per-family balance table


def tr(p, semis):
    """Transpose a note name / frequency by semitones -> Hz."""
    return hz(p) * 2.0 ** (semis / 12.0)


def beat_grid(t_a, t_b, bpm=72.0):
    """Beat times from t_a to t_b inclusive with an integer number of beats
    as close as possible to `bpm` (keeps both anchors on downbeats)."""
    nb = max(1, int(round((t_b - t_a) * bpm / 60.0)))
    return t_a + np.arange(nb + 1) * (t_b - t_a) / nb


def balance(sig2, p):
    """Stereo balance for an already-stereo signal."""
    gl, gr = min(1.0, 1.0 - p), min(1.0, 1.0 + p)
    return np.stack([sig2[0] * gl, sig2[1] * gr])


# --------------------------------------------------------------------------
class Score:
    """Holds buses/choirs and offers note-placing helpers with fresh seeds."""

    def __init__(self, n, A):
        self.n, self.A = n, A
        self.a = Bus("music_a", n)
        self.b = Bus("music_b", n)
        self.choir_a = Choir(n, 101)
        self.choir_b = Choir(n, 202)
        self.k = 0

    def seed(self):
        self.k += 1
        return 7000 + 13 * self.k

    # ---- optional balance diagnostics (CD_DEBUG=1): energy per family / 2 s
    log: dict = {}

    def _log(self, fam, sig, t, gain):
        if not DEBUG:
            return
        x = np.atleast_2d(np.asarray(sig)) * gain
        e = np.sum(x ** 2, axis=0)
        for k in range(0, x.shape[-1], ns(2.0)):
            b = int((t + k / SR) // 2)
            self.log[(fam, b)] = self.log.get((fam, b), 0.0) + float(np.sum(e[k:k + ns(2.0)]))

    def report(self):
        fams = sorted({f for f, _ in self.log})
        print("t    " + " ".join(f"{f[:7]:>8s}" for f in fams))
        for b in range(30):
            row = [self.log.get((f, b), 0.0) / ns(2.0) for f in fams]
            print(f"{2 * b:3d}  " + " ".join(f"{10 * np.log10(v + 1e-12):8.1f}" for v in row))

    # ---- instrument helpers ------------------------------------------------
    def strings(self, bus, pitch, t, dur, vel, gain=1.0, p=0.0, sends=None, **kw):
        sig = strings_note(pitch, dur, vel=vel, seed=self.seed(), **kw)
        self._log("strings", sig, t, gain)
        bus.place(balance(sig, p), t, gain, sends=sends)

    def strings_chord(self, bus, pitches, t, dur, vel, gain=1.0, sends=None, **kw):
        for i, ptc in enumerate(pitches):
            self.strings(bus, ptc, t, dur, vel, gain, p=0.0, sends=sends, **kw)

    def brass(self, bus, pitch, t, dur, vel, gain=1.0, p=0.0, sends=None, **kw):
        sig = brass_note(pitch, dur, vel=vel, seed=self.seed(), **kw)
        self._log("brass", sig, t, gain)
        bus.place(sig, t, gain, p, sends=sends)

    def brass_chord(self, bus, pitches, t, dur, vel, gain=1.0, p=0.25, sends=None, **kw):
        growl = kw.pop("growl", 0.22)
        for i, ptc in enumerate(pitches):
            low = hz(ptc) < 120          # low brass gets the flutter 'growl'
            self.brass(bus, ptc, t + 0.004 * i, dur, vel, gain, p=p + 0.08 * (i - len(pitches) / 2),
                       sends=sends, growl=growl if low else 0.0, **kw)

    def choir(self, which, voicing, t, dur, vel, vowel="a", **kw):
        ch = self.choir_a if which == "a" else self.choir_b
        for part, pitches in voicing.items():
            for ptc in pitches:
                ch.note(part, ptc, t, dur, vel, vowel=vowel, **kw)

    def drum(self, bus, kind, t, vel, gain=1.0, p=0.0, sends=None, tune=1.0):
        sig = taiko(kind, vel, self.seed(), tune)
        self._log("drums", sig, t, gain)
        bus.place(sig, t, gain, p, sends=sends, fout=0.05)

    def timp(self, bus, pitch, t, vel, gain=1.0, p=-0.2, sends=None):
        bus.place(timpani(pitch, vel, self.seed()), t, gain, p, sends=sends, fout=0.05)

    def bell(self, bus, pitch, t, vel, gain=1.0, sends=None, **kw):
        sig = bell(pitch, vel=vel, seed=self.seed(), **kw)
        self._log("bells", sig, t, gain)
        bus.place(sig, t, gain, sends=sends, fout=0.2)

    def harp(self, bus, pitch, t, vel, gain=1.0, p=0.0, sends=None, dur=2.5):
        sig = harp(pitch, dur, vel, self.seed())
        self._log("harp", sig, t, gain)
        bus.place(sig, t, gain, p, sends=sends, fout=0.1)


# --------------------------------------------------------------------------
# section 1 : storm & cathedral (0 -> ~16 s)
# --------------------------------------------------------------------------
def drone(dur, seed):
    """Low D pedal: beating sub sines + detuned saw layers through slowly
    wandering resonant low-passes."""
    n = ns(dur)
    t = tvec(n)
    g = rng(seed)
    out = np.zeros((2, n))
    sub = 0.5 * (np.sin(2 * np.pi * 36.71 * t) + np.sin(2 * np.pi * 36.95 * t + 1.0))
    out += pan(sub * 0.65, 0)
    layers = [(73.42, 0.42, -0.4), (73.42 * 1.0035, 0.42, 0.4), (110.0 * 0.998, 0.2, -0.65),
              (110.0 * 1.0025, 0.2, 0.65), (146.83, 0.09, 0.0), (55.0 * 0.999, 0.12, 0.0)]
    for k, (f, amp, p) in enumerate(layers):
        drift = 2 ** (4 * smooth_random(n, 0.05, seed + k) / 1200)
        s = osc_saw(f * drift, phase0=g.random())
        fc = 110 + 230 * (0.5 + 0.5 * smooth_random(n, 0.06, seed + 10 + k))
        s = tv_biquad(s, "lowpass", fc, 1.5, block=128)
        out += pan(s * amp, p)
    return out * (1 + 0.22 * smooth_random(n, 0.09, seed + 20))


def section_opening(S: Score):
    A, a = S.A, S.a
    t0, t_hit = A["drone"], A["hit"]
    d = t_hit - t0 + 0.4
    n = ns(d)
    env = env_smooth([(0, 0), (4.0, 1.0), (A["interior"] - t0, 1.0), (A["interior"] - t0 + 1.5, 0.8),
                      (A["eye"] - t0, 0.8), (A["eye"] - t0 + 1.0, 1.0),
                      (A["perc_in"] - t0, 1.0), (A["perc_in"] - t0 + 2.5, 0.35),
                      (A["riser"] - t0, 0.3), (t_hit - t0, 0.0), (d, 0)], n)
    a.place(drone(d, 11) * env, t0, 0.2, sends={"hall": 0.2}, fin=0.5, fout=0.05)

    # very soft, distant high choir shimmer ('oo') + air partials
    hc = dict(attack=3.0, release=3.0, vib=10.0)
    S.choir_a.note("S", "D5", t0 + 0.6, 7.5, 0.10, vowel="u", **hc)
    S.choir_a.note("S", "A5", t0 + 2.4, 7.0, 0.07, vowel="u", **hc)
    S.choir_a.note("A", "F4", t0 + 5.5, 7.5, 0.09, vowel="o", **hc)
    S.choir_a.note("S", "E5", t0 + 9.0, 6.5, 0.07, vowel="u", **hc)
    S.choir_a.note("A", "D4", t0 + 11.5, 5.0, 0.07, vowel="u", **hc)
    a.place(air_pad(["D6", "A6"], 13.0, 0.045, S.seed(), attack=4, release=4), t0 + 1.0, 1.0,
            sends={"hall": 0.9})

    # the lonely low string line (cello section), mournful, in D minor
    sw = A["swell"]
    line = [("A3", 5.6, 1.95), ("Bb3", 7.5, 1.45), ("A3", 8.9, 0.95), ("G3", 9.8, 1.25),
            ("F3", 11.0, 1.35), ("E3", 12.3, 1.35), ("D3", 13.6, sw - 13.6 + 0.6)]
    for i, (ptc, st, du) in enumerate(line):
        vel = 0.5 if i else 0.42
        S.strings(a, ptc, t0 + st, du, vel, gain=0.5, p=-0.2, sends={"hall": 0.5},
                  attack=0.35 if i == 0 else 0.16, release=0.55, voices=3, detune=5,
                  bright=0.35, vib=14, swell=[(0, 0.85), (du * 0.5, 1.0), (du, 0.9)])
        S.strings(a, tr(ptc, -12), t0 + st, du, vel * 0.5, gain=0.45, p=0.2, sends={"hall": 0.4},
                  attack=0.4, release=0.6, voices=3, detune=6, bright=0.2, vib=8)


# --------------------------------------------------------------------------
# section 2 : the awakening (swell -> eye -> energy, ~16 -> 24 s)
# --------------------------------------------------------------------------
EYE_CHORD = ["D3", "A3", "E4", "A4", "F#5", "D6"]


def section_awakening(S: Score, irs):
    A, a = S.A, S.a
    sw, eye, pin = A["swell"], A["eye"], A["perc_in"]

    # rising shimmer / reverse swell into the eye-open (sw -> eye)
    L = eye - sw
    chord = np.zeros((2, ns(9.0)))
    for i, ptc in enumerate(EYE_CHORD):
        b = bell(ptc, 9.0, 0.8, seed=900 + i, decay=4.5)
        chord[:, :b.shape[1]] += b
    wet = convolve_reverb(chord, irs["cathedral"])
    rev = (wet + 0.3 * chord)[:, ::-1]
    m = ns(L)
    rev = rev[:, -m:] if rev.shape[1] >= m else np.pad(rev, ((0, 0), (m - rev.shape[1], 0)))
    rev = rev * np.linspace(0, 1, m) ** 1.5
    rev /= np.max(np.abs(rev)) + 1e-9
    a.place(rev, sw, 0.45, fin=0.3, fout=0.008)
    a.place(noise_riser(L, S.seed(), 900, 11000, 1.0), sw, 0.035, fin=0.2, fout=0.008,
            sends={"cathedral": 0.3})
    for ptc in ("A5", "D6", "E6"):          # high violins tremolo crescendo
        S.strings(a, ptc, sw - 0.6, L + 0.6, 0.35, gain=0.35, sends={"cathedral": 0.5},
                  attack=L * 0.8, release=0.05, voices=4, bright=0.5, vib=6, tremolo=0.6)

    # 17.5  the eye opens: celestial bell chord + shimmering pad bloom
    for i, ptc in enumerate(EYE_CHORD):
        S.bell(a, ptc, eye + 0.006 * i, [0.9, 0.8, 0.7, 0.65, 0.6, 0.4][i], gain=1.5,
               sends={"cathedral": 0.75}, dur=9.0, decay=4.5)
    bloom = dict(attack=0.9, release=2.5, vib=12)
    S.choir("a", {"T": ["A3"], "A": ["D4", "F#4"], "S": ["A4", "E5"]}, eye, 2.6, 0.32, "a", **bloom)
    for ptc in ("D4", "A4", "F#5"):         # pad blooms below the bells, then recedes
        S.strings(a, ptc, eye, 2.8, 0.38, gain=0.28, sends={"cathedral": 0.6}, attack=0.7,
                  release=2.0, voices=5, bright=0.55, vib=8, tremolo=0.3,
                  swell=[(0, 1.0), (1.0, 1.0), (1.6, 0.55), (2.8, 0.6)])
    a.place(air_pad(["D7", "A7"], 3.0, 0.05, S.seed(), attack=0.6, release=3.0, sparkle=9),
            eye, 1.0, sends={"cathedral": 0.8})
    # the celestial motif, first statement (bells / glock, in the stone hall)
    for i, ptc in enumerate(("D5", "A5", "E6", "F#6", "A6")):
        S.bell(a, ptc, eye + 0.9 + 0.3 * i, 0.55 - 0.04 * i, gain=1.4, sends={"cathedral": 0.7},
               partials=GLOCK, dur=4.5, decay=2.2)
        S.bell(a, tr(ptc, -12), eye + 0.9 + 0.3 * i, 0.3, gain=0.8, sends={"cathedral": 0.7},
               dur=6.0, decay=3.0)

    # energy & stirring: Bb/D -> Gm/D -> A, crescendo towards the percussion
    t1 = eye + 2.1
    seg = (pin - t1)
    c1, c2, c3 = t1, t1 + seg * 0.4, t1 + seg * 0.75
    pads = [(c1, c2, ["Bb3", "F4"], ["F5"], {"A": ["D4", "F4"]}),
            (c2, c3, ["G3", "D4", "Bb3"], ["G5"], {"A": ["D4", "G4"]}),
            (c3, pin, ["A3", "E4", "C#4"], ["A5"], {"A": ["C#4", "E4"]})]
    for k, (s0, s1, mids, high, ch) in enumerate(pads):
        v = 0.28 + 0.12 * k
        S.strings_chord(a, mids, s0, s1 - s0 + 0.05, v, gain=0.28, sends={"cathedral": 0.45},
                        attack=0.5, release=0.4, voices=5, bright=0.45, vib=8, tremolo=0.5)
        S.strings_chord(a, high, s0, s1 - s0 + 0.05, v, gain=0.22, sends={"cathedral": 0.5},
                        attack=0.6, release=0.4, voices=5, bright=0.5, vib=8, tremolo=0.6)
        S.choir("a", ch, s0, s1 - s0 + 0.1, 0.16 + 0.07 * k, "o", attack=0.7, release=0.6)
    S.strings_chord(a, ["D2", "D3"], t1, pin - t1 + 0.1, 0.42, gain=0.4, sends={"hall": 0.3},
                    attack=1.0, release=0.3, voices=4, bright=0.3, vib=4,
                    swell=[(0, 0.6), (pin - t1, 1.0)])
    a.place(timpani_roll("A2", pin - c3, [(0, 0.15), (pin - c3, 0.75)], S.seed()), c3, 0.55,
            -0.2, sends={"hall": 0.3})


# --------------------------------------------------------------------------
# sections 3 & 4 : the rising and the battle (24 -> 45 s)
# --------------------------------------------------------------------------
def ostinato(S, bus, beats, chords, vel_fn, sends, gain=1.0, basses=True, skip=lambda t: False):
    """16th-note string ostinato; chords[i] = (root, third, fifth) for beat i."""
    for bi in range(len(beats) - 1):
        tb, bd = beats[bi], beats[bi + 1] - beats[bi]
        s16 = bd / 4.0
        R, T, F = chords[bi]
        pat = [R, R, F, R] if bi % 2 == 0 else [T, R, F, R]
        for k, ptc in enumerate(pat):
            tt = tb + k * s16
            if skip(tt):
                continue
            v = vel_fn(tt) * (1.0, 0.62, 0.8, 0.66)[k]
            S.strings(bus, ptc, tt, s16 * 0.6, v, gain=gain, p=-0.1, sends=sends, attack=0.004,
                      release=0.045, voices=4, detune=6, vib=0.0, bright=0.6 + 0.4 * v, spread=0.5)
        if basses and not skip(tb):
            S.strings(bus, tr(R, -12), tb, bd * 0.45, vel_fn(tb) * 0.9, gain=gain * 0.9, p=0.15,
                      sends=sends, attack=0.01, release=0.15, voices=3, vib=0.0, bright=0.4)


def drums(S, bus, beats, vel_fn, density, sends, gain=1.0, skip=lambda t: False):
    """Taiko ensemble. density 1 = beats + offbeats, 2 = 'doubled'."""
    def hit(kind, t, v, g, p):
        if not skip(t):
            S.drum(bus, kind, t, v, g, p, sends)

    for bi in range(len(beats) - 1):
        tb, bd = beats[bi], beats[bi + 1] - beats[bi]
        v = vel_fn(tb)
        if density >= 2:
            hit("odaiko", tb, v, gain * 1.0, 0.0)
            hit("big", tb + bd / 2, v * 0.85, gain * 0.8, -0.35)
            for k in range(4):
                hit("mid", tb + k * bd / 4, v * (0.75 if k % 2 == 0 else 0.5), gain * 0.6,
                    0.35 if k % 2 else -0.2)
            for k in range(4):
                hit("shime", tb + k * bd / 4 + bd / 8, v * 0.35, gain * 0.35, 0.5)
        else:
            hit("odaiko" if bi % 2 == 0 else "big", tb, v, gain * (1.0 if bi % 2 == 0 else 0.85), 0.0)
            hit("mid", tb + bd * 0.5, v * 0.55, gain * 0.55, -0.3)
            hit("mid", tb + bd * 0.75, v * 0.45, gain * 0.5, 0.3)


TRIADS = {   # (root, third, fifth) for the cello ostinato register
    "Dm": ("D3", "F3", "A3"), "Bb": ("Bb2", "D3", "F3"), "Gm": ("G2", "Bb2", "D3"),
    "A": ("A2", "C#3", "E3"), "Asus": ("A2", "D3", "E3"), "Eb": ("Eb3", "G3", "Bb3"),
    "C": ("C3", "E3", "G3"),
}
BRASS = {
    "Dm": ["D2", "A2", "D3", "F3", "A3"], "Bb": ["Bb1", "F2", "Bb2", "D3", "F3"],
    "Gm": ["G1", "D2", "G2", "Bb2", "D3"], "A": ["A1", "E2", "A2", "C#3", "E3"],
    "Asus": ["A1", "E2", "A2", "D3", "E3"], "Eb": ["Eb2", "Bb2", "Eb3", "G3"],
    "C": ["C2", "G2", "C3", "E3", "G3"],
}
CHOIR = {
    "Dm": {"B": ["D3"], "T": ["A3"], "A": ["F4"], "S": ["D5", "A5"]},
    "Bb": {"B": ["Bb2"], "T": ["F3"], "A": ["D4"], "S": ["F5", "Bb5"]},
    "Gm": {"B": ["G2"], "T": ["D3"], "A": ["Bb4"], "S": ["D5", "G5"]},
    "A": {"B": ["A2"], "T": ["E3"], "A": ["C#4"], "S": ["E5", "A5"]},
    "Asus": {"B": ["A2"], "T": ["E3"], "A": ["D4"], "S": ["E5", "A5"]},
    "Eb": {"B": ["Eb3"], "T": ["G3"], "A": ["Bb4"], "S": ["Eb5", "G5"]},
    "C": {"B": ["C3"], "T": ["G3"], "A": ["E4"], "S": ["E5", "G5"]},
}
VIOLINS = {
    "Dm": ["D5", "F5", "A5"], "Bb": ["D5", "F5", "Bb5"], "Gm": ["D5", "G5", "Bb5"],
    "A": ["C#5", "E5", "A5"], "Asus": ["D5", "E5", "A5"], "Eb": ["Eb5", "G5", "Bb5"],
    "C": ["E5", "G5", "C6"],
}


def section_rising(S: Score):
    """24 -> 30: percussion enters, cello ostinato, crescendo, riser."""
    A, a = S.A, S.a
    pin, rise, hit = A["perc_in"], A["riser"], A["hit"]
    beats = beat_grid(pin, hit)
    nb = len(beats) - 1
    prog = (["Dm", "Dm", "Bb", "Bb", "Gm", "A", "A"] * 3)[:nb]
    hall = {"hall": 0.3}

    def vel(t):
        return 0.42 + 0.5 * ((t - pin) / (hit - pin)) ** 1.3

    ostinato(S, a, beats, [TRIADS[c] for c in prog], vel, {"hall": 0.18}, gain=0.75)
    drums(S, a, beats, lambda t: 0.3 + 0.62 * ((t - pin) / (hit - pin)), 1, {"hall": 0.25}, gain=0.65)
    # sustained harmony: violins tremolo, choir 'oh', low brass from the Gm
    for bi, c in enumerate(prog):
        if bi and prog[bi - 1] == c:
            continue
        s0 = beats[bi]
        j = bi
        while j < nb and prog[j] == c:
            j += 1
        dur = beats[j] - s0 + 0.03
        v = vel(s0)
        S.strings_chord(a, VIOLINS[c], s0, dur, v * 0.7, gain=0.15, sends=hall, attack=0.25,
                        release=0.25, voices=5, bright=0.55, vib=7, tremolo=0.45)
        if bi >= 2:
            S.choir("a", CHOIR[c], s0, dur, 0.12 + 0.25 * (s0 - pin) / (hit - pin), "o",
                    attack=0.35, release=0.3)
        if bi >= 4:
            S.brass_chord(a, BRASS[c][:3], s0, dur, 0.55 + 0.25 * (bi >= 5), gain=0.18,
                          sends=hall, attack=0.25, release=0.2, bright=0.6)
    # riser into the hit: reverse cymbal, noise sweep, timpani + shime roll
    L = hit - rise
    a.place(reverse_cymbal(L, 0.9, S.seed()), rise, 0.55, sends=hall, fin=0.1, fout=0.004)
    a.place(noise_riser(L + 0.6, S.seed(), 500, 9000, 1.0), hit - L - 0.6, 0.05, fout=0.004)
    a.place(timpani_roll("A2", hit - beats[-2], [(0, 0.35), (hit - beats[-2], 1.0)], S.seed(), 17),
            beats[-2], 0.6, -0.2, sends=hall)
    k, tt = 0, beats[-2]
    while tt < hit - 0.02:
        S.drum(a, "shime", tt, 0.35 + 0.5 * (tt - beats[-2]) / (hit - beats[-2]), 0.35, 0.4, hall)
        step = (beats[-1] - beats[-2]) / (8.0 if tt < (beats[-2] + hit) / 2 else 12.0)
        tt += step


def section_battle(S: Score):
    """30 -> 45: orchestral hit, wings & roar (music ducks), launch with
    doubled percussion, horn motif in minor, dive into the clouds."""
    A, a = S.A, S.a
    hit, drive, sky = A["hit"], A["drive"], A["sky"]
    r0, r1 = A["roar"], A["roar_end"]
    hall = {"hall": 0.28}
    gA = beat_grid(hit, drive)            # 30 -> 39.2
    gB = beat_grid(drive, sky)            # 39.2 -> 45
    nA, nB = len(gA) - 1, len(gB) - 1

    def in_roar(t):
        return r0 - 0.05 <= t < r1 - 0.25

    # ---- harmony plan on grid A: Dm Dm Bb Bb | (roar: Bb held) | Gm Gm Eb Asus A
    progA = []
    for i in range(nA):
        f = i / nA
        progA.append("Dm" if f < 0.18 else "Bb" if f < 0.54 else "Gm" if f < 0.72 else
                     "Eb" if f < 0.82 else "Asus" if f < 0.91 else "A")
    # ---- THE HIT
    S.brass_chord(a, BRASS["Dm"], hit, gA[2] - hit + 0.02, 1.0, gain=0.4, sends=hall, attack=0.02,
                  release=0.2, scoop=20, bright=1.0,
                  swell=[(0, 1.0), (0.35, 0.72), (gA[2] - hit, 0.9)])
    a.place(cymbal(5.0, 0.95, S.seed()), hit, 0.5, sends=hall, fout=0.3)
    S.timp(a, "D2", hit, 1.0, 0.9, sends=hall)
    S.drum(a, "odaiko", hit, 1.0, 1.0, 0.0, hall)
    a.place(sub_boom(55, 26, 2.5, 1.0, S.seed()), hit, 0.55, fout=0.2)
    a.place(glide_strings("D4", "D5", 0.12, 0.6, S.seed(), attack=0.01, release=0.3), hit, 0.25,
            sends=hall)

    # ---- held chords (brass / choir / violins) per harmony block, skipping the roar gap
    blocks = []
    i = 0
    while i < nA:
        j = i
        while j < nA and progA[j] == progA[i]:
            j += 1
        blocks.append((progA[i], gA[i], gA[j]))
        i = j
    for c, s0, s1 in blocks:
        if s0 >= r0 - 0.2 and s1 <= r1 + 0.3:
            continue                       # fully inside the roar: tacet
        if s0 < r0 < s1:
            s1 = r0 - 0.1                  # cut off as the roar begins
        elif s0 < r1 < s1:
            s0 = r1 - 0.2                  # re-enter as the roar decays
        dur = s1 - s0 + 0.03
        S.choir("a", CHOIR[c], s0, dur, 0.55, "a", attack=0.06 if s0 == hit else 0.2, release=0.3)
        S.strings_chord(a, VIOLINS[c], s0, dur, 0.75, gain=0.25, sends=hall, attack=0.05,
                        release=0.25, voices=5, bright=0.7, vib=6, tremolo=0.5)
        if s0 > hit:
            S.brass_chord(a, BRASS[c], s0, dur, 0.85, gain=0.3, sends=hall, attack=0.12,
                          release=0.25, bright=0.85)
    # under the roar: one sustained, darker Bb / Gm-ish pad (ducked again in the mix)
    S.brass_chord(a, ["Bb1", "F2", "Bb2", "D3"], r0 - 0.15, r1 - r0 + 0.2, 0.6, gain=0.4,
                  sends=hall, attack=0.5, release=0.4, bright=0.5)
    S.choir("a", {"B": ["Bb2"], "T": ["F3"], "A": ["D4"]}, r0 - 0.15, r1 - r0 + 0.2, 0.35, "o",
            attack=0.6, release=0.4)
    a.place(timpani_roll("D2", 0.75, [(0, 0.2), (0.75, 0.9)], S.seed(), 16), r1 - 0.7, 0.6, -0.2,
            sends=hall)

    # ---- ostinato & drums on grid A (silent during the roar)
    def velA(t):
        return 0.8 + 0.15 * (t - hit) / (drive - hit)
    chordsA = [TRIADS[c] for c in progA]
    keep = [i for i in range(nA) if not in_roar(gA[i])]
    for i in keep:
        ostinato(S, a, gA[i:i + 2], [chordsA[i]], velA, {"hall": 0.2}, gain=0.72, skip=in_roar)
    drums(S, a, gA, lambda t: 0.85 + 0.15 * (t - hit) / (drive - hit), 1, {"hall": 0.25},
          gain=0.65, skip=in_roar)
    # crouch -> launch build: timpani roll, cymbal swell, string glide
    crouch = gA[-3]
    a.place(timpani_roll("A2", drive - crouch, [(0, 0.4), (drive - crouch, 1.0)], S.seed(), 18),
            crouch, 0.6, -0.2, sends=hall)
    a.place(cymbal_swell(drive - crouch, 0.9, S.seed()), crouch, 0.55, sends=hall, fout=0.004)
    a.place(glide_strings("A4", "A5", drive - crouch, 0.6, S.seed(), attack=0.5, release=0.02,
                          curve=2.5), crouch, 0.3, sends=hall, fout=0.01)

    # ---- LAUNCH: grid B, percussion doubles, horn motif (minor form)
    progB = (["Dm", "Dm", "C", "Bb", "Bb", "Asus", "A"] * 2)[:nB]
    a.place(cymbal(4.0, 1.0, S.seed()), drive, 0.55, sends=hall, fout=0.3)
    S.timp(a, "D2", drive, 1.0, 0.9, sends=hall)
    a.place(sub_boom(50, 24, 2.5, 1.0, S.seed()), drive, 0.5, fout=0.2)
    ostinato(S, a, gB, [TRIADS[c] for c in progB], lambda t: 0.95, {"hall": 0.2}, gain=0.75)
    drums(S, a, gB, lambda t: 0.95, 2, {"hall": 0.25}, gain=0.6)
    i = 0
    while i < nB:
        j = i
        while j < nB and progB[j] == progB[i]:
            j += 1
        c, s0, s1 = progB[i], gB[i], gB[j]
        dur = s1 - s0 + 0.03
        S.brass_chord(a, BRASS[c], s0, dur, 0.95, gain=0.3, sends=hall, attack=0.05 if i == 0 else 0.1,
                      release=0.25, bright=1.0)
        S.choir("a", CHOIR[c], s0, dur, 0.65, "a", attack=0.12, release=0.3)
        S.strings_chord(a, VIOLINS[c], s0, dur, 0.85, gain=0.22, sends=hall, attack=0.06,
                        release=0.25, voices=5, bright=0.8, vib=6, tremolo=0.55)
        i = j
    # horn line: D A E F (A held) C#  -- the celestial motif in minor
    mel = ["D4", "A4", "E5", "F5", "A5", "A5", "C#5"]
    k = 0
    while k < min(nB, len(mel)):
        j = k + 1
        while j < min(nB, len(mel)) and mel[j] == mel[k]:
            j += 1
        s0, s1 = gB[k], gB[j]
        S.brass(a, mel[k], s0, s1 - s0 - 0.02, 0.95, gain=0.42, p=-0.3, sends={"hall": 0.4},
                attack=0.05, release=0.2, voices=4, bright=0.9, scoop=40)
        S.brass(a, tr(mel[k], -12), s0, s1 - s0 - 0.02, 0.9, gain=0.32, p=-0.3, sends={"hall": 0.4},
                attack=0.05, release=0.2, voices=4, bright=0.8, scoop=30)
        S.strings(a, tr(mel[k], 12), s0, s1 - s0 - 0.02, 0.8, gain=0.25, p=0.2, sends=hall,
                  attack=0.04, release=0.2, voices=6, bright=0.8, vib=10)
        k = j


# --------------------------------------------------------------------------
# section 5 : above the clouds (45 -> 60 s)
# --------------------------------------------------------------------------
SKY_CHORDS = {   # (bass/low strings, mid strings, high strings, choir voicing)
    "Dadd9": (["D2", "D3"], ["A3", "F#4"], ["A5", "E6"],
              {"B": ["D3"], "T": ["A3"], "A": ["F#4"]}),
    "E/D": (["D2", "D3"], ["B3", "E4"], ["G#5", "B5"],
            {"B": ["D3"], "T": ["B3"], "A": ["G#4"]}),
    "Bm": (["B1", "B2"], ["F#3", "D4"], ["F#5", "B5"],
           {"B": ["B2"], "T": ["F#3"], "A": ["D4"]}),
    "G": (["G1", "G2"], ["D3", "B3"], ["B5", "D6"],
          {"B": ["G2"], "T": ["D3"], "A": ["B4"]}),
    "Asus": (["A1", "A2"], ["E3", "D4"], ["A5", "D6"],
             {"B": ["A2"], "T": ["E3"], "A": ["D4"]}),
    "A": (["A1", "A2"], ["E3", "C#4"], ["A5", "C#6"],
          {"B": ["A2"], "T": ["E3"], "A": ["C#4"]}),
    "Bb": (["Bb1", "Bb2"], ["F3", "D4", "E4"], ["F5", "Bb5", "D6"],
           {"B": ["Bb2"], "T": ["F3"], "A": ["D4"], "S": ["F5"]}),
    "Dfin": (["D1", "D2"], ["A3", "F#4"], ["E5", "A5", "F#6"],
             {"B": ["D3"], "T": ["A3"], "A": ["F#4"], "S": ["E5", "F#5"]}),
}
ARP = {
    "Dadd9": ["D3", "A3", "E4", "F#4", "A4", "D5", "E5", "F#5", "A5"],
    "E/D": ["D3", "B3", "E4", "G#4", "B4", "D5", "E5", "G#5", "B5"],
    "Bm": ["B2", "F#3", "B3", "D4", "F#4", "B4", "D5", "F#5"],
    "G": ["G2", "D3", "G3", "B3", "D4", "F#4", "G4", "B4", "D5", "F#5"],
    "Asus": ["A2", "E3", "A3", "D4", "E4", "A4", "D5", "E5"],
    "A": ["A2", "E3", "A3", "C#4", "E4", "A4", "C#5", "E5"],
}
BB_LYDIAN = ["Bb4", "C5", "D5", "E5", "F5", "G5", "A5", "Bb5", "C6", "D6", "E6", "F6",
             "G6", "A6", "Bb6", "C7", "D7", "E7", "F7"]


def section_sky(S: Score, irs):
    A, b = S.A, S.b
    s, c, fl, fi, sil, ti = A["sky"], A["climax"], A["flare"], A["final"], A["silence"], A["title"]
    SKY = {"sky": 0.55}
    span1, span2 = c - s, fl - c
    plan = [("Dadd9", s), ("E/D", s + 0.49 * span1), ("Bm", s + 0.77 * span1), ("G", c),
            ("Asus", c + 0.52 * span2), ("A", c + 0.77 * span2), ("Bb", fl), ("Dfin", fi)]
    ends = [p[1] for p in plan[1:]] + [sil - 0.9]

    # -- the burst: reverse swell into the breakthrough, soft crash + timpani
    pre = s - A["clouds"]
    chord = np.zeros((2, ns(8.0)))
    for i, ptc in enumerate(["D4", "A4", "F#5", "E6", "A6"]):
        bb = bell(ptc, 8.0, 0.8, seed=950 + i, decay=4.0)
        chord[:, :bb.shape[1]] += bb
    wet = convolve_reverb(chord, irs["sky"])[:, ::-1]
    m = ns(pre)
    rv = wet[:, -m:] * np.linspace(0, 1, m) ** 2
    b.place(rv / (np.max(np.abs(rv)) + 1e-9), A["clouds"], 0.5, fin=0.2, fout=0.01)
    b.place(reverse_cymbal(pre, 0.8, S.seed()), A["clouds"], 0.6, fin=0.2, fout=0.01, sends=SKY)
    b.place(cymbal(6.0, 0.6, S.seed(), decay=2.5), s, 0.5, sends={"sky": 0.7}, fout=0.5)
    S.timp(b, "D2", s, 0.9, 1.0, sends=SKY)
    S.drum(b, "odaiko", s, 0.7, 0.6, 0.0, SKY)
    b.place(sub_boom(45, 28, 3.0, 0.8, S.seed(), tau=0.5), s, 0.5, fout=0.3)

    # -- harmony: low strings, mid strings, high strings, choir; crossfaded chords
    for k, ((name, t0), t1) in enumerate(zip(plan, ends)):
        lo, mid, hi, chv = SKY_CHORDS[name]
        final = name == "Dfin"
        dur = t1 - t0 + (0.0 if final else 0.35)
        rel = 1.6 if final else 0.7
        climb = 0.75 + 0.25 * np.clip((t0 - s) / (fl - s), 0, 1)
        v = 1.0 if name == "Bb" else climb
        swell = [(0, 0.75), (min(0.9, dur * 0.4), 1.0), (dur, 0.8 if final else 1.0)]
        att = 0.25 if k == 0 else 0.5
        S.strings_chord(b, lo, t0, dur, 0.55 * v, gain=0.6, sends={"sky": 0.35}, attack=att,
                        release=rel, voices=4, bright=0.35, vib=5, swell=swell)
        S.strings_chord(b, mid, t0, dur, 0.5 * v, gain=0.35, sends=SKY, attack=att + 0.05,
                        release=rel, voices=5, bright=0.5, vib=8, swell=swell)
        S.strings_chord(b, hi, t0, dur, 0.5 * v, gain=0.22, sends={"sky": 0.7}, attack=att + 0.2,
                        release=rel, voices=6, bright=0.6, vib=9, swell=swell)
        S.choir("b", chv, t0, dur, 0.42 * v, "a", attack=att + 0.1, release=rel + 0.3, swell=swell)
        if name in ("Dadd9", "G", "Bb", "Dfin"):
            S.brass_chord(b, lo[:1] + mid[:2], t0, dur, 0.6 * v, gain=0.2, p=0.2,
                          sends={"sky": 0.5}, attack=0.4, release=rel, bright=0.55, scoop=15)
        if name in ARP:                       # harp arpeggio rolling up through the chord
            notes = ARP[name]
            step = min(0.13, (t1 - t0) / (len(notes) + 2))
            for i, ptc in enumerate(notes):
                S.harp(b, ptc, t0 + 0.05 + i * step, 0.55 - 0.02 * i, gain=0.8,
                       p=-0.5 + i / len(notes), sends={"sky": 0.6})

    # -- air shimmer throughout
    b.place(air_pad(["A6", "D7", "E7"], fl - s, 0.06, S.seed(), attack=2.5, release=2.0), s, 1.0,
            sends={"sky": 0.9})

    # -- melody 1: the celestial motif, broad (horns + violins + sopranos + chimes)
    t_e, t_b = plan[1][1], plan[2][1]
    q = min(0.55, (t_e - s) / 6.2)
    mel1 = [("D4", s, q), ("A4", s + q, q), ("E5", s + 2 * q, q), ("F#5", s + 3 * q, 2.2 * q),
            ("A5", s + 5.2 * q, t_e - s - 5.2 * q), ("G#5", t_e, (t_b - t_e) * 0.6),
            ("F#5", t_e + (t_b - t_e) * 0.6, (t_b - t_e) * 0.2),
            ("E5", t_e + (t_b - t_e) * 0.8, (t_b - t_e) * 0.2), ("F#5", t_b, c - t_b)]
    for i, (ptc, t0, du) in enumerate(mel1):
        S.strings(b, ptc, t0, du + 0.05, 0.7, gain=0.34, p=0.15, sends={"sky": 0.6}, attack=0.12,
                  release=0.5, voices=6, bright=0.65, vib=12)
        S.brass(b, tr(ptc, -12), t0, du + 0.03, 0.75, gain=0.32, p=-0.3, sends={"sky": 0.5},
                attack=0.1, release=0.45, voices=3, bright=0.6, scoop=25)
        S.choir_b.note("S", ptc, t0, du + 0.05, 0.4, vowel="a", attack=0.15, release=0.5)
        if i < 5:
            S.bell(b, tr(ptc, 12), t0, 0.5, gain=0.9, sends={"sky": 0.8}, partials=GLOCK, dur=4.0,
                   decay=2.0)
            S.bell(b, ptc, t0, 0.35, gain=0.75, sends={"sky": 0.8}, dur=6.0, decay=3.5)

    # -- climax: motif an octave higher, faster; build to the flare
    qq = min(0.45, (fl - c) / 6.0)
    mel2 = [("D5", c, qq), ("A5", c + qq, qq), ("E6", c + 2 * qq, qq), ("F#6", c + 3 * qq, qq),
            ("A6", c + 4 * qq, fi - c - 4 * qq + 0.6)]
    for i, (ptc, t0, du) in enumerate(mel2):
        S.strings(b, ptc, t0, du, 0.8, gain=0.3, p=0.15, sends={"sky": 0.65}, attack=0.08,
                  release=1.2, voices=6, bright=0.7, vib=12)
        S.brass(b, tr(ptc, -12), t0, min(du, fi - t0), 0.85, gain=0.34, p=-0.3, sends={"sky": 0.5},
                attack=0.08, release=0.6, voices=3, bright=0.75, scoop=25)
        S.bell(b, tr(ptc, 12) if i < 3 else ptc, t0, 0.55, gain=0.9, sends={"sky": 0.8},
               partials=GLOCK, dur=4.0, decay=2.0)
    S.choir_b.note("S", "A5", c + 2 * qq, fl - c - 2 * qq + 0.1, 0.5, vowel="a", attack=1.2,
                   release=0.4, swell=[(0, 0.6), (fl - c - 2 * qq, 1.0)])
    S.choir_b.note("S", "A5", fl, fi - fl + 0.2, 0.62, vowel="a", attack=0.1, release=0.6)
    a_roll = c - 1.0
    b.place(timpani_roll("D2", 1.0, [(0, 0.2), (1.0, 0.8)], S.seed()), a_roll, 0.5, -0.2, sends=SKY)
    b.place(timpani_roll("A2", 1.0, [(0, 0.3), (1.0, 0.95)], S.seed()), fl - 1.0, 0.55, -0.2, sends=SKY)
    b.place(cymbal_swell(fl - plan[4][1], 0.9, S.seed()), plan[4][1], 0.45, sends=SKY, fout=0.01)

    # -- 55.5 diamond-ring flare: Bb-lydian harp/glock glissando + crash + timpani
    S.timp(b, "F2", fl, 0.9, 0.8, sends=SKY)
    b.place(cymbal(6.0, 0.7, S.seed(), decay=2.8), fl, 0.4, sends={"sky": 0.8}, fout=0.5)
    gl = BB_LYDIAN
    for i, ptc in enumerate(gl):
        tt = fl + i * 0.045
        S.harp(b, ptc, tt, 0.5, gain=0.75, p=-0.7 + 1.4 * i / len(gl), sends={"sky": 0.7}, dur=2.0)
        if i % 3 == 0:
            S.bell(b, ptc, tt, 0.4, gain=0.6, sends={"sky": 0.9}, partials=GLOCK, dur=3.0, decay=1.6)
    b.place(glide_strings("A5", "A6", 0.7, 0.5, S.seed(), attack=0.1, release=0.6, curve=1.5), fl,
            0.22, sends={"sky": 0.7})

    # -- 57.0 final chord bloom (choir/strings handled in the plan) + bells
    for i, ptc in enumerate(["D4", "A4", "E5", "F#5"]):
        S.bell(b, ptc, fi + 0.02 * i, 0.45, gain=0.8, sends={"sky": 0.8}, dur=3.5, decay=2.5)
    # -- 57.5 low gong / boom under the end title
    gd = max(1.0, sil - ti)
    b.place(gong("D2", gd + 0.5, 0.9, S.seed()), ti, 0.55, sends={"sky": 0.4}, fout=0.4)
    b.place(sub_boom(46, 30, gd, 0.9, S.seed(), tau=0.6, sat=1.2), ti, 0.4, fout=0.4)


# --------------------------------------------------------------------------
def muffle_curve(A):
    """Cloud dive on music_a: low-pass sweep + fade (from the transition cue)."""
    c, se = A["clouds"], A["storm_end"]
    return ([(0, 18000), (c, 18000), (c + 0.5 * (se - c), 900), (se, 250)],
            [(0, 1.0), (c, 1.0), (A["sky"], 0.25), (se + 0.1, 0.0)])


def compose(tl, n, irs):
    """Render the full score -> (music_a Bus, music_b Bus, post-process fn)."""
    A = tl.anchors()
    S = Score(n, A)
    section_opening(S)
    section_awakening(S, irs)
    section_rising(S)
    section_battle(S)
    section_sky(S, irs)
    ca, cb = S.choir_a.render(), S.choir_b.render()
    S._log("choir", ca * 0.5, 0.0, 1.0)
    S._log("choir", cb * 0.5, 0.0, 1.0)
    S.a.place(ca, 0.0, 0.5, sends={"hall": 0.4}, fin=0.0, fout=0.0)
    S.b.place(cb, 0.0, 0.5, sends={"sky": 0.75}, fin=0.0, fout=0.0)
    if DEBUG:
        S._log("total_a", S.a.dry, 0.0, 1.0)
        S._log("total_b", S.b.dry, 0.0, 1.0)
        S.report()

    def post_a(x2):
        """Apply the cloud-dive muffle to the rendered music_a stem."""
        fc_pts, g_pts = muffle_curve(A)
        s = ns(A["clouds"] - 0.2)
        seg = x2[:, s:]

        def mask(f, t):
            tt = t + s / SR
            m = lp_curve(f[None, :], interp_at(tt, fc_pts)[:, None], 2) * \
                interp_at(tt, g_pts)[:, None]
            return np.where((tt < A["clouds"])[:, None], 1.0, m)
        y = x2.copy()
        y[:, s:] = spectral_filter(seg, mask, nfft=2048, hop=512)
        return y
    return S.a, S.b, post_a
