import type { SfxContext } from "../synth.ts";

/**
 * Small toolkit for the character sounds: a node tracker that cleans up after
 * itself, breakpoint curves, smooth randomness and "hit trains" (many short
 * ticks played through one source, which keeps node counts low on mobile).
 */

/** Time/value breakpoints: `[seconds from the sound's start, value]`. */
export type Keys = readonly (readonly [number, number])[];

/** A constant or a breakpoint contour. */
export type Contour = number | Keys;

export const rand = (lo: number, hi: number): number => lo + Math.random() * (hi - lo);

export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** Ease in-out between 0 and 1. */
export const smooth = (x: number): number => x * x * (3 - 2 * x);

/** Linear interpolation through breakpoints (held flat outside them). */
export function lin(keys: Keys, t: number): number {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    const b = keys[i];
    if (t <= b[0]) {
      const a = keys[i - 1];
      const span = b[0] - a[0];
      return a[1] + (b[1] - a[1]) * (span > 0 ? (t - a[0]) / span : 1);
    }
  }
  return keys[keys.length - 1][1];
}

/** Smooth glide through positive breakpoints in the log domain (pitch contours). */
export function glide(keys: Keys, t: number): number {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    const b = keys[i];
    if (t <= b[0]) {
      const a = keys[i - 1];
      const span = b[0] - a[0];
      return a[1] * Math.pow(b[1] / a[1], smooth(span > 0 ? (t - a[0]) / span : 1));
    }
  }
  return keys[keys.length - 1][1];
}

export function val(c: Contour, t: number): number {
  return typeof c === "number" ? c : lin(c, t);
}

/** A smooth random wander in [-1, 1] with a new target every `step` seconds. */
export function wander(dur: number, step: number): (t: number) => number {
  const n = Math.ceil(dur / step) + 2;
  const knots = Array.from({ length: n }, () => Math.random() * 2 - 1);
  return (t) => {
    const x = Math.max(0, t) / step;
    const i = Math.min(n - 2, Math.floor(x));
    return knots[i] + (knots[i + 1] - knots[i]) * smooth(Math.min(1, x - i));
  };
}

/** A sine wobble whose rate (Hz) and depth may change over time (vibrato, tremolo). */
export function wobble(dur: number, rate: Contour, depth: Contour, phase = Math.random() * Math.PI * 2): (t: number) => number {
  const step = 0.002;
  const n = Math.ceil(dur / step) + 2;
  const ph = new Float64Array(n);
  let p = phase;
  for (let i = 0; i < n; i++) {
    ph[i] = p;
    p += 2 * Math.PI * val(rate, i * step) * step;
  }
  return (t) => {
    const x = clamp(t / step, 0, n - 1.001);
    const i = Math.floor(x);
    const at = ph[i] + (ph[i + 1] - ph[i]) * (x - i);
    return Math.sin(at) * val(depth, t);
  };
}

/** A growl / vocal fry: amplitude flutter at about `rate` Hz with an uneven depth per cycle (returns a gain multiplier). */
export function rough(dur: number, rate: number, depth: Contour): (t: number) => number {
  const n = Math.ceil(dur * rate * 1.3) + 4;
  const heights = Array.from({ length: n }, () => 0.45 + Math.random() * 0.55);
  const sway = Math.random() * 6;
  return (t) => {
    const ph = Math.max(0, t * rate + 0.35 * Math.sin(t * 17 + sway));
    const c = Math.floor(ph);
    const pulse = Math.sin(Math.PI * (ph - c)) ** 2;
    return 1 - clamp(val(depth, t), 0, 1) * heights[c % n] * pulse;
  };
}

/** One short percussive hit in a train: times are seconds from the sound's start. */
export interface Hit {
  t: number;
  peak: number;
  decay: number;
  attack?: number;
  /** Filter or oscillator frequency for this hit (multiplied by the sound's pitch). */
  freq?: number;
  /** Optional upward/downward chirp: frequency multiplier reached after `decay`. */
  chirp?: number;
}

const hitEnd = (h: Hit): number => h.t + (h.attack ?? 0.001) + h.decay;

/** The summed envelope of a hit train. */
export function spikes(hits: readonly Hit[]): (t: number) => number {
  return (t) => {
    let v = 0;
    for (const h of hits) {
      const x = t - h.t;
      if (x < 0) continue;
      const a = h.attack ?? 0.001;
      if (x < a) v += (h.peak * x) / a;
      else {
        const y = (x - a) / h.decay;
        if (y < 1) v += h.peak * Math.exp(-4.6 * y) * (1 - y);
      }
    }
    return v;
  };
}

/** The summed envelope of a hit train sampled over [0, dur] (built hit by hit: cheap for long, sparse trains). */
export function hitCurve(hits: readonly Hit[], dur: number, rate: number): Float32Array<ArrayBuffer> {
  const n = Math.max(2, Math.ceil(dur * rate) + 1);
  const values = new Float32Array(n);
  const step = dur / (n - 1);
  for (const h of hits) {
    const a = h.attack ?? 0.001;
    const from = Math.max(0, Math.ceil(h.t / step));
    const to = Math.min(n - 1, Math.floor((h.t + a + h.decay) / step));
    for (let j = from; j <= to; j++) {
      const x = j * step - h.t;
      if (x < a) values[j] += (h.peak * x) / a;
      else {
        const y = (x - a) / h.decay;
        if (y < 1) values[j] += h.peak * Math.exp(-4.6 * y) * (1 - y);
      }
    }
  }
  return values;
}

/** Samples `fn` over [0, dur] at `rate` points per second. */
export function sample(dur: number, rate: number, fn: (t: number) => number): Float32Array<ArrayBuffer> {
  const n = Math.max(2, Math.ceil(dur * rate) + 1);
  const values = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const v = fn((i / (n - 1)) * dur);
    values[i] = Number.isFinite(v) ? v : 0;
  }
  return values;
}

/** Drives an AudioParam with `fn` from `at` for `dur` seconds (a value curve: no other automation on that param). */
export function drive(param: AudioParam, at: number, dur: number, rate: number, fn: (t: number) => number): void {
  param.setValueCurveAtTime(sample(dur, rate, fn), at, dur);
}

/**
 * Creates and tracks the nodes of one sound. When the last source has stopped
 * every tracked node is disconnected, so nothing lingers in the audio graph.
 */
export class Kit {
  readonly s: SfxContext;
  readonly ctx: BaseAudioContext;
  readonly at: number;
  readonly pitch: number;
  private readonly nodes: AudioNode[] = [];
  private last: AudioScheduledSourceNode | null = null;
  private lastStop = -Infinity;

  constructor(s: SfxContext) {
    this.s = s;
    this.ctx = s.ctx;
    this.at = s.at;
    this.pitch = s.pitch;
  }

  keep<T extends AudioNode>(node: T): T {
    this.nodes.push(node);
    return node;
  }

  gain(value = 0): GainNode {
    const g = this.keep(this.ctx.createGain());
    g.gain.value = value;
    return g;
  }

  /** A biquad. `q` is a plain quality factor for every type (converted to dB for low/high-pass). */
  filter(type: BiquadFilterType, freq: number, q = Math.SQRT1_2, gainDb = 0): BiquadFilterNode {
    const f = this.keep(this.ctx.createBiquadFilter());
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = type === "lowpass" || type === "highpass" ? qDb(q) : q;
    if (gainDb) f.gain.value = gainDb;
    return f;
  }

  osc(type: OscillatorType | PeriodicWave, freq = 440): OscillatorNode {
    const o = this.keep(this.ctx.createOscillator());
    // PeriodicWave has no members in the DOM typings, so narrow by hand.
    if (typeof type === "string") o.type = type as OscillatorType;
    else o.setPeriodicWave(type);
    o.frequency.value = freq;
    return o;
  }

  /** A looping white-noise source with a random speed, so repeats never sound identical. */
  noise(): AudioBufferSourceNode {
    const src = this.keep(this.ctx.createBufferSource());
    src.buffer = this.s.noise;
    src.loop = true;
    src.playbackRate.value = rand(0.82, 1.18);
    return src;
  }

  /** Starts and stops a source (absolute times). */
  run(src: AudioScheduledSourceNode, start: number, stop: number): void {
    if ("buffer" in src) (src as AudioBufferSourceNode).start(start, Math.random() * 0.9);
    else src.start(start);
    src.stop(stop);
    if (stop >= this.lastStop) {
      this.lastStop = stop;
      this.last = src;
    }
  }

  /** Arranges the clean-up and returns the sound's length. */
  finish(length: number): number {
    const nodes = this.nodes;
    if (this.last) {
      this.last.onended = () => {
        for (const n of nodes) n.disconnect();
      };
    }
    return length;
  }
}

/** Plain quality factor to the dB value low/high-pass biquads expect. */
export const qDb = (q: number): number => 20 * Math.log10(Math.max(0.05, q));

/** A train of noise ticks through one filter (each hit may retune it). Times are relative to the sound's start. */
export function noiseHits(k: Kit, type: BiquadFilterType, q: number, hits: readonly Hit[], out: AudioNode = k.s.out): void {
  if (!hits.length) return;
  const sorted = [...hits].sort((a, b) => a.t - b.t);
  const t0 = sorted[0].t;
  const end = Math.max(...sorted.map(hitEnd));
  const src = k.noise();
  const f = k.filter(type, (sorted[0].freq ?? 2000) * k.pitch, q);
  const g = k.gain(0);
  src.connect(f).connect(g).connect(out);
  for (const h of sorted) if (h.freq) f.frequency.setValueAtTime(h.freq * k.pitch, k.at + h.t);
  g.gain.setValueCurveAtTime(hitCurve(sorted.map((h) => ({ ...h, t: h.t - t0 })), end - t0, 3000), k.at + t0, end - t0);
  k.run(src, k.at + t0, k.at + end + 0.01);
}

/** A train of short tonal pings from one oscillator (each hit sets its pitch, optionally chirping). */
export function pings(k: Kit, type: OscillatorType, hits: readonly Hit[], out: AudioNode = k.s.out): void {
  if (!hits.length) return;
  const sorted = [...hits].sort((a, b) => a.t - b.t);
  const t0 = sorted[0].t;
  const end = Math.max(...sorted.map(hitEnd));
  const o = k.osc(type, (sorted[0].freq ?? 1000) * k.pitch);
  const g = k.gain(0);
  o.connect(g).connect(out);
  for (const h of sorted) {
    const f = (h.freq ?? 1000) * k.pitch;
    o.frequency.setValueAtTime(f, k.at + h.t);
    if (h.chirp) o.frequency.exponentialRampToValueAtTime(f * h.chirp, k.at + h.t + (h.attack ?? 0.001) + h.decay * 0.6);
  }
  g.gain.setValueCurveAtTime(hitCurve(sorted.map((h) => ({ ...h, t: h.t - t0 })), end - t0, 3000), k.at + t0, end - t0);
  k.run(o, k.at + t0, k.at + end + 0.01);
}

/**
 * Filtered noise with a moving filter and a shaped level (whooshes, scrapes,
 * fizz). `freq` and `amp` are contours over [0, dur] relative to `t0`.
 */
export function sweep(
  k: Kit,
  type: BiquadFilterType,
  q: number,
  t0: number,
  dur: number,
  freq: (t: number) => number,
  amp: (t: number) => number,
  out: AudioNode = k.s.out,
  rate = 600,
): void {
  const src = k.noise();
  const f = k.filter(type, freq(0) * k.pitch, q);
  const g = k.gain(0);
  src.connect(f).connect(g).connect(out);
  drive(f.frequency, k.at + t0, dur, 200, (t) => freq(t) * k.pitch);
  drive(g.gain, k.at + t0, dur, rate, (t) => amp(t) * fade(t, dur));
  k.run(src, k.at + t0, k.at + t0 + dur + 0.01);
}

/** A tone whose pitch and level follow functions over [0, dur] (relative to `t0`). */
export function shaped(
  k: Kit,
  type: OscillatorType | PeriodicWave,
  t0: number,
  dur: number,
  freq: (t: number) => number,
  amp: (t: number) => number,
  out: AudioNode = k.s.out,
  rate = 600,
): OscillatorNode {
  const o = k.osc(type, freq(0) * k.pitch);
  const g = k.gain(0);
  o.connect(g).connect(out);
  drive(o.frequency, k.at + t0, dur, 500, (t) => Math.max(20, freq(t) * k.pitch));
  drive(g.gain, k.at + t0, dur, rate, (t) => amp(t) * fade(t, dur));
  k.run(o, k.at + t0, k.at + t0 + dur + 0.01);
  return o;
}

/**
 * A soft-knee peak limiter (one WaveShaper): untouched below `knee`, then easing
 * smoothly towards `ceiling`, so rare in-phase peaks of layered voices stay polite.
 */
export function softLimit(k: Kit, knee: number, ceiling: number, out: AudioNode = k.s.out): WaveShaperNode {
  const n = 2049;
  const curve = new Float32Array(n);
  const room = ceiling - knee;
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    const a = Math.abs(x);
    curve[i] = Math.sign(x) * (a <= knee ? a : knee + room * Math.tanh((a - knee) / room));
  }
  const shaper = k.keep(k.ctx.createWaveShaper());
  shaper.curve = curve;
  shaper.connect(out);
  return shaper;
}

/** A tiny fade at both ends of a curve so it can never click. */
export const fade = (t: number, dur: number): number => clamp(Math.min(t / 0.003, (dur - t) / 0.006), 0, 1);

/** Variant picker that never plays the same variant twice in a row. */
const lastPick = new Map<string, number>();

/** Which variant each varied sound played last (for diagnostics and tests). */
export const lastVariant: Record<string, string> = {};

export function choose<T>(name: string, variants: Readonly<Record<string, T>>): T {
  const keys = Object.keys(variants);
  const prev = lastPick.get(name);
  let i = Math.floor(Math.random() * (prev === undefined ? keys.length : keys.length - 1));
  if (prev !== undefined && keys.length > 1 && i >= prev) i++;
  i = Math.min(keys.length - 1, i);
  lastPick.set(name, i);
  lastVariant[name] = keys[i];
  return variants[keys[i]];
}
