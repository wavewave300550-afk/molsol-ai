import { Biquad, fadeEdges, makeBuffer, mulberry32, normalize, removeDc, samples } from "./dsp.ts";
import { mtof } from "./theory.ts";

/**
 * The band's one-shot tones, synthesised once per audio context into short
 * buffers: mallets (marimba, kalimba, glockenspiel, xylophone) by modal
 * synthesis (a few decaying partials at the bar's own ratios), the plucked
 * bass by additive synthesis with a little pitch "boing", and the drum kit
 * from swept sines and filtered noise. Notes replay a buffer at the needed
 * pitch (playback rate) from the nearest of a few baked base notes.
 */

/** A pitched instrument baked at a few base notes. */
export interface SampleSet {
  readonly bases: readonly number[];
  readonly buffers: readonly AudioBuffer[];
}

export interface SampleBank {
  readonly marimba: SampleSet;
  readonly kalimba: SampleSet;
  readonly glock: SampleSet;
  readonly xylo: SampleSet;
  readonly bass: SampleSet;
  readonly kick: AudioBuffer;
  readonly snare: AudioBuffer;
  readonly rim: AudioBuffer;
  readonly wood: AudioBuffer;
  readonly shaker: AudioBuffer;
  readonly hat: AudioBuffer;
  readonly hatOpen: AudioBuffer;
  readonly tom: AudioBuffer;
  readonly crash: AudioBuffer;
}

const banks = new WeakMap<BaseAudioContext, SampleBank>();

/** The sample bank for a context (baked on first use, then shared). */
export function sampleBank(ctx: BaseAudioContext): SampleBank {
  let bank = banks.get(ctx);
  if (!bank) {
    bank = bake(ctx);
    banks.set(ctx, bank);
  }
  return bank;
}

/** The buffer and playback rate that play `midi` on a sampled instrument. */
export function pickSample(set: SampleSet, midi: number): { buffer: AudioBuffer; rate: number } {
  let best = 0;
  for (let i = 1; i < set.bases.length; i++) if (Math.abs(set.bases[i]! - midi) < Math.abs(set.bases[best]! - midi)) best = i;
  return { buffer: set.buffers[best]!, rate: Math.pow(2, (midi - set.bases[best]!) / 12) };
}

interface Mode {
  /** Frequency ratio to the fundamental. */
  readonly ratio: number;
  readonly amp: number;
  /** Exponential decay time constant in seconds. */
  readonly decay: number;
  /** Starting phase in radians (spread phases make a less peaky waveform). */
  readonly phase?: number;
}

interface ModalOptions {
  readonly seconds: number;
  readonly attack: number;
  /** Mallet/pluck click: level of a short burst of low-passed noise. */
  readonly click?: number;
  readonly clickTone?: number;
  /** Onset pitch bend in cents that settles over `bendTime` seconds. */
  readonly bend?: number;
  readonly bendTime?: number;
  readonly rate?: number;
  readonly seed: number;
}

/** Sum of exponentially decaying partials (rotating phasors: no trig per sample). */
function modal(ctx: BaseAudioContext, freq: number, modes: readonly Mode[], o: ModalOptions): AudioBuffer {
  const sr = o.rate ?? ctx.sampleRate;
  const buffer = makeBuffer(ctx, o.seconds, sr);
  const d = samples(buffer);
  for (const mode of modes) {
    const f = freq * mode.ratio;
    if (f > sr * 0.4) continue;
    const k = Math.exp(-1 / (mode.decay * sr));
    let a = mode.amp;
    if (o.bend) {
      // Pitch glide at the onset ("boing"), then a steady tone.
      const bendTime = o.bendTime ?? 0.03;
      let phase = mode.phase ?? 0;
      for (let i = 0; i < d.length; i++) {
        const t = i / sr;
        const cents = o.bend * Math.exp(-t / bendTime);
        phase += (2 * Math.PI * f * Math.pow(2, cents / 1200)) / sr;
        d[i]! += a * Math.sin(phase);
        a *= k;
      }
    } else {
      const w = (2 * Math.PI * f) / sr;
      const c = Math.cos(w);
      const s = Math.sin(w);
      let re = Math.cos(mode.phase ?? 0);
      let im = Math.sin(mode.phase ?? 0);
      for (let i = 0; i < d.length; i++) {
        d[i]! += a * im;
        const nr = re * c - im * s;
        im = re * s + im * c;
        re = nr;
        a *= k;
        if ((i & 1023) === 0) {
          const n = Math.hypot(re, im);
          re /= n;
          im /= n;
        }
      }
    }
  }
  if (o.click) {
    const rnd = mulberry32(o.seed);
    const lp = new Biquad("lowpass", o.clickTone ?? 3000, 0.7, sr);
    const n = Math.round(0.006 * sr);
    for (let i = 0; i < n && i < d.length; i++) d[i]! += o.click * lp.process(rnd() * 2 - 1) * (1 - i / n);
  }
  const att = Math.max(1, Math.round(o.attack * sr));
  for (let i = 0; i < att && i < d.length; i++) d[i]! *= i / att;
  removeDc(d);
  normalize(d, 1);
  fadeEdges(d, sr, 0, Math.min(0.08, o.seconds * 0.2));
  return buffer;
}

function set(bases: number[], make: (freq: number, seed: number) => AudioBuffer): SampleSet {
  return { bases, buffers: bases.map((m, i) => make(mtof(m), 17 + i * 31)) };
}

/** Filtered-noise drum: `shape(t)` is the amplitude envelope; `tone` adds a pitched body. */
function drum(
  ctx: BaseAudioContext,
  seconds: number,
  seed: number,
  filters: readonly [kind: "lowpass" | "highpass" | "bandpass", freq: number, q: number][],
  noiseShape: (t: number) => number,
  tone?: (t: number) => number,
  rate = ctx.sampleRate,
): AudioBuffer {
  const buffer = makeBuffer(ctx, seconds, rate);
  const d = samples(buffer);
  const rnd = mulberry32(seed);
  const chain = filters.map(([kind, f, q]) => new Biquad(kind, f, q, rate));
  for (let i = 0; i < d.length; i++) {
    const t = i / rate;
    let x = rnd() * 2 - 1;
    for (const f of chain) x = f.process(x);
    d[i] = x * noiseShape(t) + (tone ? tone(t) : 0);
  }
  removeDc(d);
  normalize(d, 1);
  fadeEdges(d, rate, 0.0005, Math.min(0.03, seconds * 0.25));
  return buffer;
}

/** A sine whose frequency follows `freq(t)`, with amplitude `amp(t)` (returns a sampler). */
function sweep(freq: (t: number) => number, amp: (t: number) => number): (t: number) => number {
  let phase = 0;
  let last = 0;
  return (t: number) => {
    phase += 2 * Math.PI * freq(t) * (t - last);
    last = t;
    return Math.sin(phase) * amp(t);
  };
}

function bake(ctx: BaseAudioContext): SampleBank {
  const low = Math.max(22050, Math.round(ctx.sampleRate / 2));
  const marimba = set([54, 66, 78], (f, seed) =>
    modal(
      ctx,
      f,
      [
        { ratio: 1, amp: 1, decay: 0.42 * Math.pow(262 / f, 0.35) },
        { ratio: 4, amp: 0.28, decay: 0.07 },
        { ratio: 9.9, amp: 0.07, decay: 0.018 },
      ],
      { seconds: 1.1, attack: 0.0015, click: 0.12, clickTone: 2500, seed },
    ),
  );
  const kalimba = set([66, 78], (f, seed) =>
    modal(
      ctx,
      f,
      [
        { ratio: 1, amp: 1, decay: 0.75 },
        { ratio: 2, amp: 0.05, decay: 0.25, phase: 1.3 },
        { ratio: 6.27, amp: 0.11, decay: 0.05, phase: 2.1 },
      ],
      { seconds: 1.5, attack: 0.004, click: 0.035, clickTone: 3500, seed },
    ),
  );
  const glock = set([84, 96], (f, seed) =>
    modal(
      ctx,
      f,
      [
        { ratio: 1, amp: 1, decay: 0.9 },
        { ratio: 2.756, amp: 0.22, decay: 0.22 },
        { ratio: 5.404, amp: 0.06, decay: 0.07 },
      ],
      { seconds: 1.6, attack: 0.001, click: 0.03, clickTone: 6000, seed },
    ),
  );
  const xylo = set([72, 84], (f, seed) =>
    modal(
      ctx,
      f,
      [
        { ratio: 1, amp: 1, decay: 0.2 },
        { ratio: 3, amp: 0.3, decay: 0.07 },
        { ratio: 6, amp: 0.06, decay: 0.025 },
      ],
      { seconds: 0.5, attack: 0.001, click: 0.1, clickTone: 3500, seed },
    ),
  );
  const bassModes: Mode[] = [1, 2, 3, 4, 5, 6, 7, 8].map((k) => ({
    ratio: k,
    amp: [1, 0.75, 0.5, 0.32, 0.2, 0.12, 0.07, 0.04][k - 1]!,
    decay: 0.85 / (1 + 0.55 * (k - 1)),
    // Schroeder-like phases keep the onset from piling every harmonic into one spike.
    phase: (Math.PI * k * k) / 8,
  }));
  const bass = set([36, 48], (f, seed) =>
    modal(ctx, f, bassModes, { seconds: 1.4, attack: 0.004, bend: 40, bendTime: 0.035, click: 0.05, clickTone: 900, rate: low, seed }),
  );

  const kickBody = sweep((t) => 46 + 110 * Math.exp(-t / 0.03), (t) => Math.exp(-t / 0.16) * Math.min(1, t / 0.001));
  const kick = drum(ctx, 0.4, 3, [["lowpass", 2000, 0.7]], (t) => 0.25 * Math.exp(-t / 0.003), kickBody, low);
  const snareTone = sweep((t) => 185 + 40 * Math.exp(-t / 0.01), (t) => 0.55 * Math.exp(-t / 0.05));
  const snare = drum(
    ctx,
    0.3,
    5,
    [
      ["highpass", 1200, 0.7],
      ["bandpass", 3200, 0.6],
    ],
    (t) => 1.6 * Math.exp(-t / 0.085) * Math.min(1, t / 0.001),
    snareTone,
  );
  const rimTone = sweep(() => 1700, (t) => 0.5 * Math.exp(-t / 0.009));
  const rim = drum(ctx, 0.07, 7, [["bandpass", 2500, 4]], (t) => 3 * Math.exp(-t / 0.012), rimTone);
  const woodA = sweep(() => 950, (t) => Math.exp(-t / 0.045));
  const woodB = sweep(() => 950 * 2.7, (t) => 0.25 * Math.exp(-t / 0.015));
  const wood = drum(ctx, 0.14, 11, [["lowpass", 3000, 0.7]], (t) => 0.3 * Math.exp(-t / 0.003), (t) => woodA(t) + woodB(t));
  const shaker = drum(
    ctx,
    0.12,
    13,
    [
      ["bandpass", 6200, 0.8],
      ["lowpass", 10000, 0.7],
    ],
    (t) => (t < 0.014 ? Math.pow(t / 0.014, 2) : Math.exp(-(t - 0.014) / 0.032)),
  );
  const hat = drum(
    ctx,
    0.09,
    19,
    [
      ["highpass", 7000, 0.7],
      ["lowpass", 11500, 0.7],
    ],
    (t) => Math.exp(-t / 0.02),
  );
  const hatOpen = drum(
    ctx,
    0.42,
    23,
    [
      ["highpass", 6500, 0.7],
      ["lowpass", 11000, 0.7],
    ],
    (t) => Math.exp(-t / 0.12),
  );
  const tomBody = sweep((t) => 140 * (1 + 0.45 * Math.exp(-t / 0.05)), (t) => Math.exp(-t / 0.2) * Math.min(1, t / 0.002));
  const tom = drum(ctx, 0.5, 29, [["lowpass", 1100, 0.7]], (t) => 0.35 * Math.exp(-t / 0.02), tomBody, low);
  const crash = drum(
    ctx,
    1.7,
    31,
    [
      ["highpass", 3200, 0.7],
      ["lowpass", 9000, 0.7],
    ],
    (t) => Math.min(1, t / 0.004) * (0.75 * Math.exp(-t / 0.5) + 0.25 * Math.exp(-t / 0.08)),
  );
  return { marimba, kalimba, glock, xylo, bass, kick, snare, rim, wood, shaker, hat, hatOpen, tom, crash };
}
