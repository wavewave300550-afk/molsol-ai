/**
 * Small offline DSP used to bake short sample buffers once per audio context
 * (mallet tones, drum hits, wind and leaf noise). Baking a note once and
 * replaying it costs one or two nodes per note instead of five or six, which
 * keeps the soundtrack light on phones. Everything is computed here in code:
 * there are no audio files.
 */

export type BiquadKind = "lowpass" | "highpass" | "bandpass";

/** RBJ-cookbook biquad for baking (direct form I). */
export class Biquad {
  private readonly b0: number;
  private readonly b1: number;
  private readonly b2: number;
  private readonly a1: number;
  private readonly a2: number;
  private x1 = 0;
  private x2 = 0;
  private y1 = 0;
  private y2 = 0;

  constructor(kind: BiquadKind, freq: number, q: number, sampleRate: number) {
    const w = (2 * Math.PI * Math.min(freq, sampleRate * 0.45)) / sampleRate;
    const cos = Math.cos(w);
    const alpha = Math.sin(w) / (2 * q);
    let b0: number, b1: number, b2: number;
    if (kind === "lowpass") {
      b0 = (1 - cos) / 2;
      b1 = 1 - cos;
      b2 = (1 - cos) / 2;
    } else if (kind === "highpass") {
      b0 = (1 + cos) / 2;
      b1 = -(1 + cos);
      b2 = (1 + cos) / 2;
    } else {
      b0 = alpha;
      b1 = 0;
      b2 = -alpha;
    }
    const a0 = 1 + alpha;
    this.b0 = b0 / a0;
    this.b1 = b1 / a0;
    this.b2 = b2 / a0;
    this.a1 = (-2 * cos) / a0;
    this.a2 = (1 - alpha) / a0;
  }

  process(x: number): number {
    const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1;
    this.x1 = x;
    this.y2 = this.y1;
    this.y1 = y;
    return y;
  }
}

/** Deterministic random numbers (mulberry32), so baked sounds are identical everywhere. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Scales the data so its loudest sample is `peak`. */
export function normalize(data: Float32Array, peak = 1): void {
  let max = 0;
  for (let i = 0; i < data.length; i++) max = Math.max(max, Math.abs(data[i]!));
  if (max <= 0) return;
  const k = peak / max;
  for (let i = 0; i < data.length; i++) data[i]! *= k;
}

/** Removes any DC offset. */
export function removeDc(data: Float32Array): void {
  let sum = 0;
  for (let i = 0; i < data.length; i++) sum += data[i]!;
  const mean = sum / data.length;
  for (let i = 0; i < data.length; i++) data[i]! -= mean;
}

/** Short linear fades at both ends so a one-shot never clicks. */
export function fadeEdges(data: Float32Array, sampleRate: number, fadeIn: number, fadeOut: number): void {
  const a = Math.min(data.length, Math.max(1, Math.round(fadeIn * sampleRate)));
  const b = Math.min(data.length, Math.max(1, Math.round(fadeOut * sampleRate)));
  for (let i = 0; i < a; i++) data[i]! *= i / a;
  for (let i = 0; i < b; i++) data[data.length - 1 - i]! *= i / b;
}

/** A mono buffer of `seconds` at `rate` (the context's rate unless given). */
export function makeBuffer(ctx: BaseAudioContext, seconds: number, rate = ctx.sampleRate): AudioBuffer {
  return ctx.createBuffer(1, Math.max(1, Math.round(seconds * rate)), rate);
}

/** Channel 0 of a buffer, as a Float32Array to write into. */
export function samples(buffer: AudioBuffer): Float32Array {
  return buffer.getChannelData(0);
}
