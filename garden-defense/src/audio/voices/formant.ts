import { clamp, drive, fade, glide, type Keys, type Kit, lin, qDb, smooth, wander } from "./kit.ts";

/**
 * A tiny wordless "singer": a glottal buzz (a soft sawtooth-like wave with
 * pitch jitter and vibrato) plus breath noise, shaped by a vocal tract of four
 * resonant low-pass filters in series (a cascade formant filter). Gliding the
 * four resonances between vowel targets makes "ah", "oo", "mm"... sounds.
 */

export type Vowel = "ah" | "ae" | "eh" | "ee" | "ih" | "oh" | "oo" | "uh" | "er" | "ll" | "mm" | "nn";

/** Four formant frequencies (Hz) and their sharpness (plain Q). */
export interface Shape {
  readonly f: readonly number[];
  readonly q: readonly number[];
}

export type VowelTable = Readonly<Record<Vowel, Shape>>;

const OPEN = [6, 9, 12, 10];
const CLOSED = [6, 8, 10, 8];
const NASAL = [2.2, 0.8, 0.7, 0.7];
const LIQUID = [3.5, 3, 4, 4];

const shape = (f1: number, f2: number, f3: number, f4: number, q = OPEN): Shape => ({ f: [f1, f2, f3, f4], q });

/** Adult male-ish vowel targets (classic F1–F4 averages). */
export const MALE: VowelTable = {
  ah: shape(730, 1090, 2440, 3400),
  ae: shape(660, 1720, 2410, 3400),
  eh: shape(530, 1840, 2480, 3500),
  ee: shape(270, 2290, 3010, 3600, CLOSED),
  ih: shape(390, 1990, 2550, 3500),
  oh: shape(570, 840, 2410, 3300),
  oo: shape(300, 870, 2240, 3300, CLOSED),
  uh: shape(640, 1190, 2390, 3400),
  er: shape(490, 1350, 1690, 3300),
  ll: shape(360, 1050, 2600, 3300, LIQUID),
  mm: shape(250, 1000, 2000, 3000, NASAL),
  nn: shape(260, 1400, 2300, 3200, [2.4, 1, 0.8, 0.7]),
};

/** Adult female-ish vowel targets: higher, wider-spaced formants. */
export const FEMALE: VowelTable = {
  ah: shape(850, 1220, 2810, 3800),
  ae: shape(860, 2050, 2850, 3900),
  eh: shape(610, 2330, 2990, 4000),
  ee: shape(310, 2790, 3310, 4100, CLOSED),
  ih: shape(430, 2480, 3070, 4000),
  oh: shape(590, 920, 2710, 3800),
  oo: shape(370, 950, 2670, 3800, CLOSED),
  uh: shape(760, 1400, 2780, 3900),
  er: shape(500, 1640, 1960, 3800),
  ll: shape(400, 1200, 2900, 3800, LIQUID),
  mm: shape(280, 1100, 2200, 3300, NASAL),
  nn: shape(290, 1600, 2600, 3500, [2.4, 1, 0.8, 0.7]),
};

function mix(a: Shape, b: Shape, x: number): Shape {
  return {
    f: a.f.map((f, i) => f + (b.f[i] - f) * x),
    q: a.q.map((q, i) => q + (b.q[i] - q) * x),
  };
}

/** A vocal tract part-way between two tables (0 = `a`, 1 = `b`). */
export function blendTables(a: VowelTable, b: VowelTable, x: number): VowelTable {
  const w = clamp(x, 0, 1);
  return Object.fromEntries((Object.keys(a) as Vowel[]).map((v) => [v, mix(a[v], b[v], w)])) as Record<Vowel, Shape>;
}

/** Vowel targets over time, eased from one to the next. */
export type VowelKeys = readonly (readonly [number, Vowel])[];

function vowelTrack(keys: VowelKeys, table: VowelTable): (t: number) => Shape {
  return (t) => {
    if (t <= keys[0][0]) return table[keys[0][1]];
    for (let i = 1; i < keys.length; i++) {
      const [tb, vb] = keys[i];
      if (t <= tb) {
        const [ta, va] = keys[i - 1];
        return mix(table[va], table[vb], tb > ta ? smooth((t - ta) / (tb - ta)) : 1);
      }
    }
    return table[keys[keys.length - 1][1]];
  };
}

const waves = new WeakMap<BaseAudioContext, Map<number, PeriodicWave>>();

/** A glottal-ish buzz: harmonics falling off as 1/n^tilt (cached per audio context). */
export function glottal(ctx: BaseAudioContext, tilt: number): PeriodicWave {
  let cache = waves.get(ctx);
  if (!cache) {
    cache = new Map();
    waves.set(ctx, cache);
  }
  const key = Math.round(tilt * 20);
  let wave = cache.get(key);
  if (!wave) {
    const n = 160;
    const real = new Float32Array(n);
    const imag = new Float32Array(n);
    for (let h = 1; h < n; h++) imag[h] = Math.pow(h, -key / 20);
    wave = ctx.createPeriodicWave(real, imag);
    cache.set(key, wave);
  }
  return wave;
}

/** Aspiration noise relative to the voiced buzz (calibrated so 1 ≈ an equally loud whisper). */
const BREATH = 0.9;

/** Level of the unshaped breath "air" that rides on top of the shaped breath. */
const AIR = 0.2;

export interface VoiceSpec {
  /** Start, in seconds after the sound's start. */
  t0?: number;
  dur: number;
  /** Pitch contour in Hz (the sound's pitch multiplier is applied on top). */
  f0: Keys;
  vowels: VowelKeys;
  /** Voiced level contour (0–1). */
  amp: Keys;
  /** Breath / aspiration contour (0–1). */
  breath?: Keys;
  /** Overall gain. */
  level: number;
  table: VowelTable;
  /** Formant scale: below 1 a bigger, darker head; above 1 a smaller, brighter one. */
  formants?: number;
  /** Source softness: 1 is buzzy, 1.6 is mellow. */
  tilt?: number;
  /** Pitch wobble in cents (see `wobble`). */
  vibrato?: (t: number) => number;
  /** Slow random pitch wander in cents. */
  jitter?: number;
  /** Extra pitch offset in cents (cracks, flips). */
  bend?: (t: number) => number;
  /** Amplitude multiplier over time (growl, tremolo, sobs). */
  mod?: (t: number) => number;
  /** Apply `mod` to the breath too. */
  modBreath?: boolean;
  /** Layered sources, detuned by these cents (default one source). */
  layers?: readonly number[];
  /**
   * High-shelf gain in dB from ~2 kHz (default +16). A four-pole tract lacks the
   * higher formants that keep a real voice clear; this puts them back. Lower it
   * (or go negative) to keep a high, bright voice from getting shrill.
   */
  bright?: number;
  /** Lift F1 to follow a high pitch, as singers do (keeps high notes full). */
  trackF1?: boolean;
  out?: AudioNode;
}

/** Schedules one voice phrase. Nodes: 6 + layers (+5 with breath). */
export function voice(k: Kit, v: VoiceSpec): void {
  const at = k.at + (v.t0 ?? 0);
  const dur = v.dur;
  const pitchAt = (t: number) => glide(v.f0, t) * k.pitch;
  const size = (v.formants ?? 1) * Math.pow(k.pitch, 0.25);
  const top = k.ctx.sampleRate * 0.42;

  // Each layer's pitch: the contour plus its detune, jitter, bends and vibrato (cents).
  const layers = v.layers ?? [0];
  const drifts = layers.map(() => wander(dur, 0.05));
  const layerPitch = (i: number, t: number): number => {
    let c = layers[i] + (v.jitter ?? 0) * drifts[i](t) + (v.bend ? v.bend(t) : 0);
    if (v.vibrato) c += v.vibrato(t + i * 0.023) * (1 + 0.12 * i);
    return pitchAt(t) * Math.pow(2, c / 1200);
  };

  const tract = [0, 1, 2, 3].map(() => k.filter("lowpass", 1000));
  for (let i = 0; i < 3; i++) tract[i].connect(tract[i + 1]);
  const out = v.out ?? k.s.out;
  const presence = k.filter("highshelf", 2000, Math.SQRT1_2, v.bright ?? 16);
  tract[3].connect(presence).connect(out);
  // Sample the vowel track once and fill all eight formant curves from it.
  const shapeAt = vowelTrack(v.vowels, v.table);
  const n = Math.max(2, Math.ceil(dur * (v.trackF1 ? 300 : 160)) + 1);
  const freqs = tract.map(() => new Float32Array(n));
  const qs = tract.map(() => new Float32Array(n));
  for (let j = 0; j < n; j++) {
    const t = (j / (n - 1)) * dur;
    const sh = shapeAt(t);
    for (let i = 0; i < 4; i++) {
      let hz = sh.f[i] * size;
      // F1 follows the sung pitch exactly (vibrato too) so high notes stay full and steady.
      if (i === 0 && v.trackF1) hz = Math.max(hz, layerPitch(0, t) * 1.1);
      freqs[i][j] = Math.min(top, hz);
      qs[i][j] = qDb(sh.q[i]);
    }
  }
  tract.forEach((f, i) => {
    f.frequency.setValueCurveAtTime(freqs[i], at, dur);
    f.Q.setValueCurveAtTime(qs[i], at, dur);
  });

  const src = k.gain(0);
  src.connect(tract[0]);
  const wave = glottal(k.ctx, v.tilt ?? 1.2);
  layers.forEach((_, i) => {
    const o = k.osc(wave, layerPitch(i, 0));
    o.connect(src);
    drive(o.frequency, at, dur, 500, (t) => layerPitch(i, t));
    k.run(o, at, at + dur + 0.01);
  });
  const shimmer = wander(dur, 0.03);
  const level = v.level / Math.sqrt(layers.length);
  const mod = v.mod;
  drive(src.gain, at, dur, mod ? 1000 : 400, (t) => level * lin(v.amp, t) * (1 + 0.07 * shimmer(t)) * (mod ? mod(t) : 1) * fade(t, dur));

  if (v.breath) {
    const breath = v.breath;
    const n = k.noise();
    const hp = k.filter("highpass", 700);
    const g = k.gain(0);
    n.connect(hp).connect(g).connect(tract[0]);
    // A little unfiltered "air" on top of the shaped breath.
    const air = k.filter("highpass", 3000);
    g.connect(air).connect(k.gain(AIR)).connect(out);
    const bm = v.modBreath && mod ? mod : null;
    drive(g.gain, at, dur, bm ? 1000 : 300, (t) => v.level * BREATH * lin(breath, t) * (bm ? bm(t) : 1) * fade(t, dur));
    k.run(n, at, at + dur + 0.01);
  }
}

/** Multiplies the values of a contour (e.g. to shift a whole pitch line). */
export const scaleKeys = (keys: Keys, m: number): Keys => keys.map(([t, v]) => [t, v * m] as const);
