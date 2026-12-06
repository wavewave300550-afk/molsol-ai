# Soundtrack: "The Awakening of the Celestial Dragon"

The full 60-second soundtrack (score, ambience and sound effects) is generated
procedurally in Python with numpy and scipy. It uses no samples, downloaded
audio, AI audio services or external assets. Every sound starts as an
oscillator or seeded noise and is shaped by filters, envelopes and synthetic
reverbs. Rendering is deterministic: every random source has a fixed seed.

## Regenerate

```bash
cd celestial-dragon/audio
python3 make_soundtrack.py     # takes about 80 s on 4 cores
python3 analyze.py             # optional: checks, loudness, spectrogram.png, rms.png
```

`make_soundtrack.py --timeline other.json --out x.wav --stems dir/` renders
from a different cue sheet or to different paths.

Outputs (48 kHz, stereo, 24-bit PCM, exactly 2,880,000 samples or 60.000 s):

* `../output/soundtrack.wav`: the mastered mix
* `stems/music.wav`, `stems/ambience.wav`, `stems/sfx.wav`: the master's
  gain curve (glue compression, limiter, end fade) is applied to each stem in
  the same way, so the three stems add up to the master (within 1e-7).

Requirements: Python 3, numpy and scipy. `analyze.py` also needs matplotlib,
and runs `ffmpeg` if it is installed.

## Syncing to picture

All timing comes from `../timeline.json`, read by `cues.py`. The script reads
the `t` and `thunder_at` fields. It also reads times written in the `what`
text. For example, "THE ROAR ... 33.0-35.2, peak at 33.6" gives the roar's
start, peak and end. If a text range starts near the cue's own `t`, the
numbers are taken as relative to `t`. This means that if you move `t` without
editing the text, the whole range moves with it. Music beat grids (about
72 bpm) are fitted between cue anchors: percussion entry, orchestral hit,
launch and breakthrough. Each anchor therefore lands exactly on a downbeat.

A test confirmed this: after moving the roar by +0.4 s and the hit, a thunder,
a heartbeat and the flare in a copy of the JSON, the re-render moved each
event by exactly the edited amount.

## Files

| file | contents |
|---|---|
| `synth.py` | DSP library: PolyBLEP saw and pulse oscillators, a Rosenberg glottal-pulse source (jitter, shimmer and period doubling), noises (white, 1/f^a, Poisson impulses), RBJ biquads, block-wise time-varying biquads, STFT time-varying spectral filtering, envelopes and smooth random LFOs, panning, synthetic reverb IRs with FFT convolution, compressor, true-peak look-ahead limiter, BS.1770 loudness |
| `cues.py` | Timeline parser and named anchors |
| `instruments.py` | Synthetic orchestra: strings, choir, brass, bells, harp, taiko, timpani, cymbals, gong, sub booms, risers |
| `music.py` | The composition and arrangement |
| `ambience.py` | Storm, cathedral interior and high-altitude air beds |
| `sfx.py` | All sound effects, including the roar, and the cue dispatcher |
| `mix.py` | Buses and sends, reverb definitions, ducking, master chain, 24-bit WAV I/O |
| `make_soundtrack.py` | Entry point |
| `analyze.py` | Verification and plots (`spectrogram.png`, `rms.png`) |

## Synthesis techniques

### Music

The score moves from D minor to D major and lydian. The *celestial motif* is
D-A-E-F#-A. It is first heard on bells when the eye opens, then in minor
form (D-A-E-F-A) on horns at the launch. In the sky it plays in full, and
again an octave higher at the climax.

* **Drone (0-30 s).** Two sine waves at D1, 0.24 Hz apart, beat slowly.
  Detuned saw layers on D2 and A2 run through resonant low-passes whose
  cutoffs drift randomly.
* **Strings.** Each note is 3-6 detuned PolyBLEP saws. Every voice has its
  own delayed vibrato and pitch drift. A low-pass opens with velocity, and
  body EQ peaks plus a high-shelf cut shape the tone. Optional extras are
  bowed-tremolo amplitude flutter and rosin noise. The parts are a solo cello
  line, a 16th-note ostinato, tremolo pads and portamento glides.
* **Choir ("aah", "oh", "oo").** Each section voice is 6 saws with vibrato,
  ensemble detune and slow amplitude wander. A glottal tilt and a little
  breath noise are added. The sum goes through a parallel band-pass bank
  built from the Csound vowel formant tables (S/A/T/B), with bandwidths
  widened for an ensemble.
* **Brass.** A detuned saw stack with a pitch scoop at the attack. A 4-pole
  low-pass follows the envelope, so the sound gets brighter as it gets louder.
  Gentle tanh saturation and a 520 Hz peak are added. Low notes get a
  flutter-tongue growl: irregular amplitude modulation at about 29 Hz.
* **Bells and glockenspiel.** Additive synthesis with inharmonic partials
  (hum, prime, tierce, quint, nominal and glassy upper modes). Each partial
  is a pair of slightly detuned sines that beat, each pair has its own
  decay, and a strike click starts the note.
* **Harp.** Additive plucked string. Harmonic amplitudes follow the pluck
  position, and higher harmonics decay faster.
* **Percussion.**
  * Taiko: a sine whose pitch drops quickly, inharmonic membrane modes, and
    stick and skin noise transients, with soft clipping.
  * Timpani: modal synthesis with a tension pitch glide, played as rolls.
  * Cymbals: noise plus dense metallic partials, also reversed for swells.
  * Gong: 48 inharmonic partials in which the upper partials bloom late,
    plus band noise shimmer and a sub boom.
* **Risers.** Band-passed noise sweeping upward, reverse cymbals, and a
  reversed cathedral or sky reverb tail of the chord that is about to sound.

### Ambience

* **Storm.** White noise is sculpted frame by frame in the STFT domain:
  * Wind: a pinkish base, a smooth random gust envelope, and four resonant
    "howl" peaks whose centres wander slowly.
  * Rain: dense noise plus Poisson droplet transients (14 kernels of random
    pitch, with capped amplitudes).
  * Both use the same automation for gain and a "muffle" low-pass: full
    exterior; muffled and low inside the cathedral from 11 to 35 s; stronger
    rushing wind on the aerial shot; swept down and gone by 45.3 s in the
    cloud dive.
* **Cathedral interior.** Water drips (sine "plinks" with a fast upward
  glide), puddle splashes, a column of rain falling through the broken roof,
  a narrow resonant whistle through broken tracery, and room tone. All are
  sent to the cathedral reverb.
* **Sky.** Thin high-band air with slow swells and a whisper of low wind.

### Sound effects

* **Thunder.** The crack is a noise snap plus Poisson "tearing" crackle,
  decorrelated between left and right. The boom is low-passed brown noise
  with a falling sine. The rolling rumble is brown noise multiplied by
  random asymmetric bumps, lasting 3.8-7.5 s. Distant thunder has no crack,
  a duller low-pass and a slow onset. Very close strikes get an electric
  "leader" sizzle about 0.14 s before the crack.
* **Heartbeats.** A lub-dub pair of sub sines falling from 44-46 Hz to
  33-37 Hz, with a body thump and a soft click. Saturation adds harmonics so
  the beat comes through on small speakers. Each beat is slightly stronger
  than the one before.
* **Stone cracks.** A snap, a cascade of micro-crack impulses, ringing
  inharmonic stone modes and a low thunk. The second crack adds a grit
  trickle.
* **Debris.** A granular cascade: each grain is a click plus 3 decaying
  modes. Larger grains are lower in pitch and decay more slowly, and pans
  are random. Heavy chunks add floor thuds.
* **Creature (breath, growl, inhale).** Jittered glottal pulse trains or
  noise go through giant-tract formants (STFT time-varying formant filter),
  with roughness amplitude modulation and saturation.
* **The roar (33.0-35.2 s).** Five layers:
  1. Growl body: three "throats" of glottal pulses at about 44→84→38 Hz,
     with 5% jitter, 25% shimmer and period doubling, a sub-octave sine,
     and low formants.
  2. Scream: glottal pulses following 150→320→125 Hz, with the vowel
     morphing from "aa" to "oh".
  3. Breath and rasp: noise that is partly pitch-synchronous, through
     formants.
  4. Amplitude modulation at a wandering 30-70 Hz for roughness.
  5. Envelope-driven tanh saturation, then chest and bite EQ.

  Cathedral reverb is added at mixdown. The envelope swells fast, peaks at
  33.6 s, sustains, then decays into a growl.
* **Wings.**
  * Leathery rustle: noise through random grains.
  * Membrane snaps: a band-passed burst with decaying flutter and a low
    thump.
  * Swept band-pass whooshes, each panned toward that wing's smash.
  * Air-pressure sub thumps.
  * The launch blast adds a swept low-pass noise blast, a sub drop and
    debris blown outward.
* **Destruction.** A sub drop plus a crash whose low-pass sweeps down, a
  crunch crackle, a crumble cascade and falling blocks. The roof collapse is
  a long rumble with dense debris; it is ducked in the mids during the roar.
  The wall burst adds Doppler-like whizzing fragments that pan across.
* **Energy.** A travelling band-pass whoosh with a pan sweep, Poisson
  electric crackle, a buzzing 55 Hz hum, and high "celestial" partials that
  sparkle randomly.
* **Flare.** 26 high partials gliding upward, with sparkle amplitude
  modulation and airy noise.

### Space, mix and master

* **Synthetic stereo impulse responses.** Each channel is decorrelated
  noise. The decay time depends on frequency and is applied in the STFT
  domain. A diffusion ramp, sparse early reflections and pre-delay are
  added. There are four rooms:
  * Cathedral: RT60 6.2 s in the lows, 2.4 s in the highs.
  * Hall: 3.0 s for the score.
  * Sky: 7.5 s, slow build.
  * Valley: sparse late echoes for thunder.
* **Sends.** Interior events from 11 to 35 s go to the cathedral, the sky
  section goes to the sky reverb, and exterior events go to the valley.
* **Ducking.** The music is side-chain ducked, keyed from the roar, the
  smashes, the launch and the thunder. The roar also gets an extra dip, and
  the ambience steps back under it.
* **Master.** An 18 Hz DC/infrasonic high-pass, gentle glue compression
  (1.8:1), iterative BS.1770 loudness normalization to -15 LUFS, and a
  true-peak-aware look-ahead limiter (4× oversampled detection, 6 ms look-
  ahead, ceiling -1.3 dBTP). A final fade reaches digital zero at 59.85 s.
  Every placed event gets short raised-cosine fades.

## Measured result (ffmpeg ebur128)

Integrated loudness is -15.0 LUFS. The loudness range is about 7 LU. True
peak is -1.3 dBTP. There is no clipping and no DC offset. The last 100 ms
are exactly zero. See `spectrogram.png` and `rms.png`.
