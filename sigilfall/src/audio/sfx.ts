/**
 * Anime / JRPG style sound effects, fully synthesized and layered like a produced gacha RPG:
 *   hits    = transient (crack) + body (pitched thump + filtered noise) + tail (room / hall),
 *             plus a sub drop for heavy hits;
 *   slashes = filtered-noise sweep + metallic FM ring;
 *   magic   = FM bells / chimes, shimmering tremolo partials, formant choir, swells;
 *   UI      = soft, short, rounded tones (no noise bursts), kept far below combat in loudness.
 *
 * Each definition receives a Bus (dry out + hall / room sends), a start time and a pitch
 * multiplier and returns its duration. `playSfx` works on any BaseAudioContext (live or offline);
 * `SfxPlayer` adds voice management (priority-aware voice cap, per-sound cap, a source-node
 * budget, de-duplication, spam attenuation) and music ducking for big moments.
 */
import type { SfxName, SfxOptions } from './audio';
import { brass, brassChord, choir, crash, flute, harp, horn, hornChord, pad, strings, strPad, swell, timpani, timpRoll, warmPad } from './instruments';
import type { Mixer } from './mixer';
import { type PitchedName, drum, pitched, pitchedKey } from './samples';
import {
  type Bus,
  autoRelease,
  bell,
  clamp,
  dbToGain,
  fm,
  gainNode,
  jit,
  lfo,
  mtof,
  noise,
  pick,
  reg,
  rnd,
  sample,
  setSourceSink,
  shing,
  sparkle,
  thump,
  tone,
  toOut,
  whoosh,
} from './synth';

interface S {
  ctx: BaseAudioContext;
  b: Bus;
  t: number;
  /** pitch multiplier (includes random variation) */
  p: number;
}
type Def = (s: S) => number;

/** semitone offset for a pitch multiplier (for midi based instruments) */
const st = (p: number): number => 12 * Math.log2(p);
const side = (): number => (Math.random() < 0.5 ? -1 : 1);

/** play a pitched sample note (crystal / bell / celesta ...) */
function ping(b: Bus, t: number, inst: PitchedName, m: number, v: number, o: { pan?: number; send?: number; room?: number; dur?: number } = {}): number {
  const s = pitched(b.ctx, inst, m);
  if (!s) return t;
  return sample(b, t, s.buf, { v, rate: s.rate, pan: o.pan, send: o.send, room: o.room, dur: o.dur, fade: 0.1 });
}

/** big low cinematic boom sample */
function boomHit(b: Bus, t: number, v: number, rate = 1, send = 0.2): number {
  return sample(b, t, drum(b.ctx, 'boom'), { v, rate: rate * rnd(0.97, 1.03), send });
}

/** crash cymbal sample */
function cymbal(b: Bus, t: number, v: number, send = 0.35, rate = 1): number {
  return sample(b, t, drum(b.ctx, 'crash'), { v, rate: rate * rnd(0.97, 1.03), send });
}

/** bright broadband transient ("crack") */
function crack(b: Bus, t: number, v: number, hp = 2200, room = 0.2): void {
  noise(b, t, { flt: 'highpass', ff: hp * rnd(0.9, 1.1), a: 0.0005, d: 0.022, v, room });
  noise(b, t + 0.0015, { flt: 'bandpass', ff: 4200 * rnd(0.85, 1.15), fq: 0.8, a: 0.0006, d: 0.035, v: v * 0.45 });
}

/** A bus `k` times louder than `b` (for layering instruments whose music level is too polite). */
function gained(b: Bus, k: number): Bus {
  const { ctx } = b;
  const out = gainNode(ctx, k);
  out.connect(b.out);
  const send = (dest: AudioNode | null | undefined): GainNode | null => {
    if (!dest) return null;
    const g = gainNode(ctx, k);
    g.connect(dest);
    return g;
  };
  return { ctx, out, verb: send(b.verb), room: send(b.room) };
}

/** tremolo-gated growl voice (used by `dark`) */
function growl(b: Bus, t: number, f: number, to: number, d: number, v: number): number {
  const { ctx } = b;
  const trem = gainNode(ctx, 0.6);
  lfo(ctx, trem.gain, t, t + d, 8.5, 0.4, 0.05, 'triangle');
  const held = toOut(b, trem, 0.25, 0, 0.2);
  const bus: Bus = { ctx, out: trem, verb: null };
  let end = t;
  for (const dt of [-17, 0, 15]) {
    end = tone(bus, t, { type: 'sawtooth', f, to, glide: d * 0.9, detune: dt + rnd(-3, 3), a: 0.03, h: d * 0.35, d: d * 0.6, v, flt: 'lowpass', ff: 1100, fto: 180, fq: 7 });
  }
  // the LFO / gain stage outlives the voices; a silent timer source detaches it afterwards
  const timer = reg(ctx.createConstantSource());
  timer.offset.value = 0;
  timer.start(t);
  timer.stop(end + 0.05);
  autoRelease(timer, trem, ...held);
  return end;
}

const SFX: Record<SfxName, Def> = {
  // ============================================================================ UI
  tap: ({ b, t, p }) => {
    const f = 1040 * p;
    tone(b, t, { f: f * 1.14, to: f * 0.9, glide: 0.03, a: 0.0025, d: 0.065, v: 0.11, room: 0.25 });
    tone(b, t, { type: 'triangle', f: f * 2.01, a: 0.002, d: 0.022, v: 0.016 });
    return 0.1;
  },
  select: ({ b, t, p }) => {
    const k = st(p);
    fm(b, t, { f: mtof(88 + k), ratio: 3.01, index: 0.45, idec: 0.02, a: 0.002, d: 0.08, v: 0.055, room: 0.3, pan: -0.08 });
    fm(b, t + 0.028, { f: mtof(95 + k), ratio: 3.01, index: 0.35, idec: 0.02, a: 0.002, d: 0.12, v: 0.04, room: 0.3, send: 0.08, pan: 0.08 });
    return 0.18;
  },
  tab: ({ b, t, p }) => {
    tone(b, t, { f: 740 * p, to: 1010 * p, glide: 0.035, a: 0.003, d: 0.06, v: 0.085, room: 0.25 });
    noise(b, t, { flt: 'bandpass', ff: 1700, fto: 2900, fq: 1.1, a: 0.008, d: 0.035, v: 0.01 });
    return 0.1;
  },
  confirm: ({ b, t, p }) => {
    const k = st(p);
    bell(b, t, 81 + k, { v: 0.06, d: 0.25, ratio: 2, index: 0.6, room: 0.3 });
    tone(b, t, { type: 'triangle', f: mtof(69 + k), a: 0.003, d: 0.12, v: 0.03 });
    bell(b, t + 0.07, 88 + k, { v: 0.065, d: 0.45, ratio: 2, index: 0.6, send: 0.15, room: 0.25 });
    tone(b, t + 0.07, { f: mtof(76 + k), a: 0.003, d: 0.25, v: 0.028, send: 0.1 });
    return 0.6;
  },
  back: ({ b, t, p }) => {
    const k = st(p);
    fm(b, t, { f: mtof(84 + k), ratio: 1, index: 0.45, idec: 0.04, d: 0.12, v: 0.055, room: 0.25 });
    fm(b, t + 0.065, { f: mtof(79 + k), ratio: 1, index: 0.35, idec: 0.05, d: 0.22, v: 0.055, room: 0.25, send: 0.08 });
    return 0.35;
  },
  error: ({ b, t, p }) => {
    const k = st(p);
    [
      [0, 64],
      [0.12, 61],
    ].forEach(([dt, m]) => {
      tone(b, t + dt, { type: 'triangle', f: mtof(m + k), a: 0.005, h: 0.04, d: 0.1, v: 0.09, flt: 'lowpass', ff: 1000, room: 0.2 });
      tone(b, t + dt, { f: mtof(m + 1 + k), a: 0.005, h: 0.04, d: 0.1, v: 0.035 });
    });
    return 0.32;
  },
  coin: ({ b, t, p }) => {
    const k = st(p);
    bell(b, t, 83 + k, { v: 0.05, d: 0.09, ratio: 3, index: 0.9 });
    bell(b, t + 0.055, 88 + k, { v: 0.065, d: 0.4, ratio: 3, index: 0.9, send: 0.15, room: 0.2 });
    sparkle(b, t + 0.07, { n: 3, span: 0.14, lo: 96, hi: 105, v: 0.016, send: 0.25 });
    return 0.5;
  },
  panelOpen: ({ b, t, p }) => {
    const k = st(p);
    noise(b, t, { flt: 'bandpass', ff: 450, fto: 2100, fglide: 0.18, fq: 0.8, a: 0.1, d: 0.12, v: 0.026, room: 0.25 });
    bell(b, t + 0.1, 88 + k, { v: 0.022, d: 0.5, ratio: 2, index: 0.45, send: 0.3, pan: -0.15 });
    bell(b, t + 0.145, 95 + k, { v: 0.016, d: 0.6, ratio: 2, index: 0.4, send: 0.35, pan: 0.2 });
    return 0.8;
  },
  panelClose: ({ b, t, p }) => {
    const k = st(p);
    noise(b, t, { flt: 'bandpass', ff: 2000, fto: 480, fglide: 0.16, fq: 0.8, a: 0.035, d: 0.13, v: 0.024, room: 0.25 });
    bell(b, t + 0.075, 83 + k, { v: 0.019, d: 0.35, ratio: 2, index: 0.4, send: 0.25, pan: 0.15 });
    bell(b, t + 0.12, 76 + k, { v: 0.018, d: 0.45, ratio: 2, index: 0.35, send: 0.25, pan: -0.15 });
    return 0.65;
  },
  sparkle: ({ b, t, p }) => {
    const k = st(p);
    sparkle(b, t, { n: 6, span: 0.32, lo: 91 + k, hi: 103 + k, v: 0.03, send: 0.45, up: Math.random() < 0.5 });
    fm(b, t + 0.02, { f: 2637 * p, ratio: 2, index: 0.25, a: 0.06, d: 0.55, v: 0.01, send: 0.45, trem: 0.6, tremRate: 9 });
    return 0.8;
  },
  footstep: ({ b, t, p }) => {
    const f = rnd(0.85, 1.15) * p;
    const pan = rnd(-0.25, 0.25);
    noise(b, t, { flt: 'bandpass', ff: 650 * f, fq: 0.9, a: 0.003, d: 0.045, v: 0.07, room: 0.2, pan });
    tone(b, t, { f: 145 * f, to: 92 * f, glide: 0.03, a: 0.002, d: 0.05, v: 0.06 });
    noise(b, t + 0.012, { flt: 'highpass', ff: 2600, a: 0.002, d: 0.018, v: 0.01, pan });
    return 0.1;
  },
  turnStart: ({ b, t, p }) => {
    const k = st(p);
    bell(b, t, 84 + k, { v: 0.045, d: 0.35, ratio: 2, index: 0.5, send: 0.25 });
    bell(b, t + 0.09, 91 + k, { v: 0.04, d: 0.5, ratio: 2, index: 0.5, send: 0.3 });
    return 0.65;
  },
  reward: ({ b, t, p }) => {
    const k = st(p);
    [84, 86, 88, 91, 93, 96].forEach((m, i) =>
      bell(b, t + i * 0.055, m + k, { v: 0.06, d: 0.5, ratio: 3, index: 1.1, send: 0.3, pan: i % 2 ? 0.3 : -0.3 }),
    );
    bell(b, t + 0.36, 100 + k, { v: 0.055, d: 0.7, ratio: 3, index: 1.1, send: 0.4 });
    warmPad(b, t, [72 + k, 76 + k, 79 + k], 0.45, 0.6, 0.3);
    harp(b, t + 0.33, 60 + k, 1, 0.7, 0.3);
    sparkle(b, t + 0.3, { n: 6, span: 0.45, lo: 96, hi: 108, v: 0.022, send: 0.45 });
    return 1.3;
  },
  levelUp: ({ b, t, p }) => {
    const k = st(p);
    [72, 76, 79, 84].forEach((m, i) => {
      brass(b, t + i * 0.075, m + k, 0.09, 0.85, 0.25);
      bell(b, t + i * 0.075, m + 12 + k, { v: 0.045, d: 0.3, ratio: 3, index: 1.1, send: 0.2 });
    });
    const tc = t + 0.32;
    brassChord(b, tc, [64 + k, 67 + k, 72 + k, 76 + k, 79 + k, 84 + k], 0.8, 1, 0.35);
    hornChord(b, tc, [48 + k, 55 + k, 60 + k], 0.9, 0.9, 0.3);
    timpani(b, tc, 43 + k, 0, 0.95, 0.25);
    crash(b, tc, 0, 0, 0.8, 0.35);
    [88, 91, 96, 100].forEach((m, i) => bell(b, tc + 0.05 + i * 0.07, m + k, { v: 0.045, d: 1, ratio: 3.5, index: 1.1, send: 0.45, pan: (i - 1.5) * 0.25 }));
    sparkle(b, tc + 0.2, { n: 8, span: 0.8, lo: 96, hi: 108, v: 0.022, send: 0.5 });
    noise(b, t, { flt: 'bandpass', ff: 900, fto: 8000, fglide: 0.34, fq: 1.4, a: 0.3, d: 0.5, v: 0.045, send: 0.3 });
    return 2.0;
  },
  unlock: ({ b, t, p }) => {
    const k = st(p);
    noise(b, t, { flt: 'bandpass', ff: 650, fto: 5200, fglide: 0.42, fq: 1.8, a: 0.34, d: 0.2, v: 0.08, send: 0.4 });
    ping(b, t + 0.05, 'celesta', 84 + k, 0.08, { send: 0.3 });
    const tc = t + 0.3;
    [64, 67, 72, 74, 79].forEach((m, i) => bell(b, tc + i * 0.04, m + 12 + k, { v: 0.05, d: 1.3, ratio: 3.5, index: 1.2, send: 0.5, pan: (i - 2) * 0.2 }));
    pad(b, tc, [60 + k, 64 + k, 67 + k, 74 + k], 0.7, 0.9, 0.5);
    choir(gained(b, 2), tc, [72 + k, 76 + k, 79 + k], 0.6, 0.7, 0.5);
    sparkle(b, tc + 0.1, { n: 8, span: 0.9, lo: 91, hi: 108, v: 0.022, send: 0.5 });
    return 2.2;
  },
  rarityUp: ({ b, t, p }) => {
    const k = st(p);
    // fast rising run: harp + glassy bells, panned left → right
    const run = [67, 69, 71, 74, 76, 79, 81, 83, 86, 88, 91, 93];
    run.forEach((m, i) => {
      const tt = t + i * 0.03;
      harp(b, tt, m - 12 + k, 0.3, 0.6 + i * 0.03, 0.3);
      bell(b, tt, m + 12 + k, { v: 0.022 + i * 0.003, d: 0.28, ratio: 3, index: 0.9, send: 0.35, pan: -0.6 + i * 0.11 });
    });
    noise(b, t, { flt: 'bandpass', ff: 600, fto: 7500, fglide: 0.38, fq: 1.6, a: 0.35, d: 0.05, v: 0.09, send: 0.3 });
    tone(b, t, { type: 'sawtooth', f: 196 * p, to: 784 * p, glide: 0.37, a: 0.33, d: 0.06, v: 0.02, flt: 'lowpass', ff: 2600 });
    // rank-up hit
    const th = t + 0.4;
    brassChord(b, th, [64 + k, 67 + k, 72 + k, 76 + k, 79 + k], 0.55, 1, 0.35);
    warmPad(b, th, [48 + k, 55 + k, 60 + k, 64 + k, 67 + k, 72 + k], 0.9, 0.9, 0.5);
    thump(b, th, 110, 42, 0.45, 0.4, 0.2);
    cymbal(b, th, 0.17, 0.45);
    [84, 88, 91, 96, 100].forEach((m, i) => bell(b, th + 0.02 + i * 0.05, m + k, { v: 0.045, d: 1.2, ratio: 3.5, index: 1.3, send: 0.55, pan: (i - 2) * 0.25 }));
    ping(b, th, 'crystal', 96 + k, 0.09, { send: 0.5 });
    sparkle(b, th + 0.1, { n: 10, span: 1, lo: 96, hi: 108, v: 0.024, send: 0.55, up: true });
    return 2.1;
  },

  // ============================================================================ physical combat
  whoosh: ({ b, t, p }) => {
    const dir = side();
    whoosh(b, t, { f1: 480 * p, f2: 2700 * p, dur: 0.17, v: 0.3, q: 0.9, peak: 0.55, pan: -0.35 * dir, panTo: 0.35 * dir });
    noise(b, t + 0.035, { flt: 'highpass', ff: 3800, a: 0.05, d: 0.06, v: 0.035, pan: 0.2 * dir });
    noise(b, t, { flt: 'lowpass', ff: 380, fto: 900, a: 0.08, d: 0.08, v: 0.12 });
    return 0.2;
  },
  swing: ({ b, t, p }) => {
    const dir = side();
    whoosh(b, t, { f1: 300 * p, f2: 1800 * p, dur: 0.26, v: 0.4, q: 1, peak: 0.5, pan: -0.3 * dir, panTo: 0.3 * dir });
    noise(b, t, { flt: 'lowpass', ff: 260, fto: 750, a: 0.12, d: 0.13, v: 0.17 });
    noise(b, t + 0.06, { flt: 'highpass', ff: 3600, a: 0.05, d: 0.09, v: 0.03 });
    return 0.3;
  },
  slash: ({ b, t, p }) => {
    whoosh(b, t, { f1: 900 * p, f2: 4300 * p, dur: 0.12, v: 0.34, q: 1.4, peak: 0.65, pan: -0.2, panTo: 0.25 });
    const th = t + 0.07;
    crack(b, th, 0.3, 2600);
    noise(b, th, { flt: 'bandpass', ff: 1400 * p, fq: 1, a: 0.001, d: 0.05, v: 0.2 });
    thump(b, th, 230 * p, 95 * p, 0.08, 0.22, 0.04);
    shing(b, th + 0.004, p * rnd(0.97, 1.03), 0.55, 0.07, 0.25);
    return 0.7;
  },
  hit: ({ b, t, p }) => {
    const q = rnd(0.9, 1.1);
    noise(b, t, { flt: 'highpass', ff: 3000, a: 0.0005, d: 0.012, v: 0.28 });
    noise(b, t, { flt: 'bandpass', ff: 2200 * p * q, fq: 1, a: 0.001, d: 0.035, v: 0.38, room: 0.25 });
    thump(b, t, 210 * p, 70 * p, 0.16, 0.6, 0.06);
    noise(b, t, { flt: 'lowpass', ff: 1600 * p, fto: 250, a: 0.002, d: 0.1, v: 0.48, room: 0.3 });
    tone(b, t, { type: 'triangle', f: 420 * p * q, to: 180 * p, glide: 0.03, a: 0.001, d: 0.05, v: 0.12 });
    return 0.3;
  },
  heavyHit: ({ b, t, p }) => {
    noise(b, t, { flt: 'highpass', ff: 2000, a: 0.0005, d: 0.02, v: 0.38 });
    noise(b, t, { flt: 'bandpass', ff: 900 * p, fq: 1.2, a: 0.001, d: 0.08, v: 0.42, drive: 2, room: 0.3 });
    thump(b, t, 160 * p, 45 * p, 0.38, 0.75, 0.16);
    tone(b, t, { f: 62 * p, to: 34 * p, glide: 0.3, a: 0.003, d: 0.45, v: 0.45 });
    noise(b, t, { flt: 'lowpass', ff: 900 * p, fto: 140, a: 0.003, d: 0.28, v: 0.5, room: 0.35, send: 0.08 });
    noise(b, t + 0.03, { crackle: true, flt: 'bandpass', ff: 2500, fq: 0.7, a: 0.01, d: 0.25, v: 0.12, room: 0.3 });
    return 0.6;
  },
  crit: ({ b, t, p }) => {
    crack(b, t, 0.42, 1800, 0.3);
    noise(b, t, { flt: 'bandpass', ff: 2600 * p, fq: 1, a: 0.001, d: 0.06, v: 0.35, drive: 2 });
    thump(b, t, 185 * p, 50 * p, 0.3, 0.7, 0.12);
    tone(b, t, { f: 60 * p, to: 32 * p, glide: 0.3, a: 0.003, d: 0.4, v: 0.4 });
    noise(b, t, { flt: 'lowpass', ff: 1300 * p, fto: 200, a: 0.002, d: 0.2, v: 0.45, room: 0.3, send: 0.12 });
    shing(b, t + 0.006, p * 1.12, 0.75, 0.085, 0.35);
    fm(b, t, { f: 1800 * p, ratio: 1.41, index: 2.5, idec: 0.06, a: 0.001, d: 0.25, v: 0.05, send: 0.3 });
    sparkle(b, t + 0.04, { n: 5, span: 0.25, lo: 96, hi: 108, v: 0.03, send: 0.4 });
    return 1.0;
  },
  impact: ({ b, t, p }) => {
    noise(b, t, { flt: 'lowpass', ff: 3600, a: 0.0008, d: 0.025, v: 0.34 });
    thump(b, t, 125 * p, 40 * p, 0.36, 0.8, 0.14);
    tone(b, t, { f: 54 * p, to: 27 * p, glide: 0.45, a: 0.004, d: 0.6, v: 0.55 });
    noise(b, t, { flt: 'lowpass', ff: 650 * p, fto: 90, a: 0.002, d: 0.3, v: 0.6, room: 0.4 });
    noise(b, t, { flt: 'bandpass', ff: 380 * p, fq: 1.5, a: 0.001, d: 0.12, v: 0.3, drive: 2.5 });
    noise(b, t + 0.05, { flt: 'lowpass', ff: 1800, fto: 400, rate: 0.6, a: 0.05, d: 0.5, v: 0.08, room: 0.3, send: 0.1 });
    return 0.75;
  },
  arrow: ({ b, t, p }) => {
    tone(b, t, { type: 'triangle', f: 196 * p, to: 160 * p, glide: 0.1, a: 0.001, d: 0.14, v: 0.18, flt: 'lowpass', ff: 2200, vib: 30, vibRate: 24 });
    noise(b, t, { flt: 'bandpass', ff: 1500, fq: 3, a: 0.001, d: 0.02, v: 0.12 });
    whoosh(b, t + 0.015, { f1: 4200 * p, f2: 1500 * p, dur: 0.18, v: 0.28, q: 3, peak: 0.2, pan: -0.3, panTo: 0.4 });
    tone(b, t + 0.02, { f: 3200 * p, to: 2350 * p, glide: 0.16, a: 0.01, d: 0.15, v: 0.012 });
    return 0.32;
  },
  finisher: ({ b, t, p }) => {
    const k = st(p);
    // crack ×2
    noise(b, t, { flt: 'highpass', ff: 1800, a: 0.0005, d: 0.05, v: 0.55, drive: 2.5 });
    noise(b, t + 0.012, { flt: 'bandpass', ff: 4500, fq: 0.7, a: 0.0005, d: 0.045, v: 0.32, room: 0.3 });
    // body + crunch
    thump(b, t, 150 * p, 42 * p, 0.5, 0.85, 0.2);
    noise(b, t, { flt: 'bandpass', ff: 600 * p, fq: 1.2, a: 0.001, d: 0.15, v: 0.45, drive: 3, room: 0.3 });
    // sub
    boomHit(b, t, 0.85, p, 0.15);
    tone(b, t, { f: 58 * p, to: 24, glide: 1.4, a: 0.004, d: 1.8, v: 0.6 });
    // metallic ring + shimmer
    shing(b, t + 0.004, p * 0.92, 1.2, 0.08, 0.5);
    [88, 95, 100, 103].forEach((m, i) => bell(b, t + 0.03 + i * 0.03, m + k, { v: 0.032, d: 2.0, ratio: 3.5, index: 1.4, send: 0.6, pan: (i - 1.5) * 0.35 }));
    fm(b, t + 0.05, { f: 3136 * p, ratio: 2.01, index: 0.5, a: 0.1, d: 1.6, v: 0.016, trem: 0.7, tremRate: 12, send: 0.6 });
    // debris, rumble, cymbal, huge tail
    noise(b, t + 0.04, { crackle: true, flt: 'highpass', ff: 1200, a: 0.03, h: 0.2, d: 1.3, v: 0.3, send: 0.4 });
    noise(b, t + 0.08, { flt: 'lowpass', ff: 220, rate: 0.4, a: 0.2, d: 2.4, v: 0.5, send: 0.3 });
    cymbal(b, t, 0.2, 0.5);
    noise(b, t, { flt: 'lowpass', ff: 8000, fto: 300, fglide: 1.2, a: 0.003, h: 0.05, d: 1.6, v: 0.4, send: 0.8 });
    return 3.4;
  },

  // ============================================================================ magic
  magicCast: ({ b, t, p }) => {
    tone(b, t, { f: 110 * p, to: 220 * p, glide: 0.4, a: 0.08, d: 0.35, v: 0.12 });
    fm(b, t, { f: 330 * p, to: 990 * p, glide: 0.7, ratio: 2.01, index: 2, idec: 2, iend: 1, a: 0.3, h: 0.25, d: 0.3, v: 0.06, send: 0.35, pan: -0.3, trem: 0.4, tremRate: 11 });
    fm(b, t, { f: 333 * p, to: 1000 * p, glide: 0.7, ratio: 3, index: 1.1, idec: 2, iend: 1, a: 0.3, h: 0.25, d: 0.3, v: 0.045, send: 0.35, pan: 0.3, trem: 0.4, tremRate: 13 });
    noise(b, t, { flt: 'bandpass', ff: 500, fto: 4500, fglide: 0.65, fq: 2.2, a: 0.55, d: 0.25, v: 0.18, send: 0.3 });
    sparkle(b, t + 0.3, { n: 7, span: 0.45, lo: 86, hi: 106, v: 0.03, send: 0.45, up: true });
    return 1.0;
  },
  magicHit: ({ b, t, p }) => {
    const k = st(p);
    noise(b, t, { flt: 'bandpass', ff: 3000 * p, fq: 0.9, a: 0.001, d: 0.1, v: 0.35, room: 0.2 });
    fm(b, t, { f: 880 * p, ratio: 3.5, index: 3.5, idec: 0.2, a: 0.001, d: 0.55, v: 0.09, send: 0.4 });
    fm(b, t, { f: 1320 * p, ratio: 2.5, index: 1.8, idec: 0.15, a: 0.001, d: 0.4, v: 0.05, send: 0.4, pan: 0.3 });
    ping(b, t + 0.01, 'crystal', 96 + k + pick([0, 2, 4, 7]), 0.12, { pan: rnd(-0.4, 0.4), send: 0.4 });
    thump(b, t, 220 * p, 70 * p, 0.2, 0.4, 0.08);
    sparkle(b, t + 0.03, { n: 5, span: 0.3, lo: 91, hi: 105, v: 0.03, send: 0.45 });
    return 0.85;
  },
  charge: ({ b, t, p }) => {
    const k = st(p);
    const D = 0.8;
    tone(b, t, { f: 65 * p, to: 130 * p, glide: D, a: D * 0.9, d: 0.08, v: 0.22 });
    fm(b, t, { f: 262 * p, to: 1046 * p, glide: D, ratio: 2.01, index: 1.8, idec: 2, iend: 1, a: D * 0.85, d: 0.1, v: 0.055, trem: 0.8, tremRate: 14, send: 0.3, pan: -0.3 });
    fm(b, t, { f: 264 * p, to: 1056 * p, glide: D, ratio: 3.01, index: 1.1, idec: 2, iend: 1, a: D * 0.85, d: 0.1, v: 0.04, trem: 0.8, tremRate: 17, send: 0.3, pan: 0.3 });
    noise(b, t, { flt: 'bandpass', ff: 300, fto: 6000, fglide: D, fq: 2.2, a: D * 0.9, d: 0.06, v: 0.2, send: 0.25 });
    sparkle(b, t + 0.2, { n: 7, span: 0.55, lo: 84 + k, hi: 103 + k, v: 0.022, up: true, send: 0.3 });
    return D + 0.15;
  },
  beam: ({ b, t, p }) => {
    const D = 0.7;
    const h = D - 0.15;
    noise(b, t, { flt: 'bandpass', ff: 2500, fq: 0.8, a: 0.001, d: 0.06, v: 0.18 });
    tone(b, t, { type: 'sawtooth', f: 110 * p, a: 0.02, h, d: 0.13, v: 0.11, flt: 'bandpass', ff: 900, fto: 1500, fq: 3, vib: 25, vibRate: 18 });
    tone(b, t, { type: 'square', f: 220.7 * p, a: 0.02, h, d: 0.13, v: 0.04, flt: 'lowpass', ff: 2400, pan: 0.35 });
    tone(b, t, { type: 'sawtooth', f: 109.3 * p, a: 0.02, h, d: 0.13, v: 0.055, flt: 'lowpass', ff: 1600, pan: -0.35 });
    noise(b, t, { flt: 'highpass', ff: 5000, a: 0.03, h: D - 0.2, d: 0.15, v: 0.07, send: 0.2 });
    tone(b, t, { f: 55 * p, a: 0.03, h, d: 0.15, v: 0.24 });
    fm(b, t, { f: 1760 * p, ratio: 1.5, index: 0.8, a: 0.05, h: D - 0.2, d: 0.2, v: 0.022, trem: 0.7, tremRate: 23, send: 0.3 });
    return D + 0.12;
  },
  explosion: ({ b, t, p }) => {
    const k = st(p);
    noise(b, t, { flt: 'highpass', ff: 1200, a: 0.0006, d: 0.04, v: 0.45 });
    noise(b, t, { flt: 'lowpass', ff: 7000, fto: 180, fglide: 0.9, fq: 0.8, a: 0.004, h: 0.04, d: 1.3, v: 0.6, drive: 1.5, room: 0.2, send: 0.35 });
    boomHit(b, t, 0.8, p);
    tone(b, t, { f: 80 * p, to: 26, glide: 0.9, a: 0.003, d: 1.3, v: 0.55 });
    noise(b, t + 0.04, { crackle: true, flt: 'highpass', ff: 1500, a: 0.05, h: 0.3, d: 1.2, v: 0.3, send: 0.3 });
    noise(b, t + 0.08, { flt: 'lowpass', ff: 200, rate: 0.4, a: 0.2, d: 1.6, v: 0.5, send: 0.2 });
    [76, 83, 88].forEach((m, i) => bell(b, t + 0.02 + i * 0.03, m + k, { v: 0.03, d: 1.2, ratio: 3.5, index: 2, send: 0.5, pan: (i - 1) * 0.4 }));
    sparkle(b, t + 0.1, { n: 8, span: 0.8, lo: 91, hi: 108, v: 0.022, send: 0.5 });
    return 2.3;
  },
  shatter: ({ b, t, p }) => {
    const k = st(p);
    noise(b, t, { flt: 'highpass', ff: 4000, a: 0.0005, d: 0.03, v: 0.36 });
    noise(b, t, { flt: 'bandpass', ff: 3200, fq: 1.5, a: 0.001, d: 0.08, v: 0.22, room: 0.3 });
    thump(b, t, 320 * p, 160 * p, 0.06, 0.18, 0.03);
    for (let i = 0; i < 14; i++) {
      const tt = t + (i < 6 ? rnd(0, 0.05) : rnd(0.05, 0.6));
      ping(b, tt, 'crystal', Math.round(rnd(88, 108)) + k, 0.1 * (i < 6 ? 1 : 0.6) * rnd(0.6, 1), { pan: rnd(-0.8, 0.8), send: 0.3, dur: 0.6 });
    }
    fm(b, t, { f: 3700 * p, ratio: 1.47, index: 2, idec: 0.1, d: 0.4, v: 0.04, send: 0.35 });
    noise(b, t + 0.01, { crackle: true, flt: 'highpass', ff: 5000, a: 0.002, d: 0.45, v: 0.3, room: 0.2 });
    return 1.1;
  },
  portal: ({ b, t, p }) => {
    const k = st(p);
    const D = 1.5;
    tone(b, t, { f: 40 * p, to: 76 * p, glide: D, a: D * 0.75, d: 0.6, v: 0.3 });
    noise(b, t, {
      flt: 'bandpass',
      ff: 400,
      fpts: [
        [0.6, 1800],
        [1.2, 900],
        [1.5, 3000],
      ],
      fq: 4,
      a: D * 0.6,
      h: 0.3,
      d: 0.6,
      v: 0.16,
      pan: -0.6,
      panTo: 0.6,
      send: 0.4,
    });
    noise(b, t, {
      flt: 'bandpass',
      ff: 900,
      fpts: [
        [0.5, 500],
        [1.1, 2400],
        [1.5, 1200],
      ],
      fq: 4,
      a: D * 0.6,
      h: 0.3,
      d: 0.6,
      v: 0.14,
      pan: 0.6,
      panTo: -0.6,
      send: 0.4,
    });
    choir(gained(b, 2), t + 0.1, [57 + k, 64 + k, 71 + k, 76 + k], D - 0.2, 0.8, 0.5);
    fm(b, t + 0.3, { f: 1975 * p, ratio: 2.01, index: 0.6, a: 0.8, d: 0.9, v: 0.024, trem: 0.8, tremRate: 11, send: 0.5, pan: -0.4 });
    fm(b, t + 0.35, { f: 2637 * p, ratio: 1.5, index: 0.5, a: 0.8, d: 0.9, v: 0.02, trem: 0.8, tremRate: 13, send: 0.5, pan: 0.4 });
    swell(b, t, 0, 1.1, 0.9, 0.3);
    const tb = t + 1.1;
    [76, 83, 88, 95].forEach((m, i) => bell(b, tb + i * 0.04, m + k, { v: 0.035, d: 1.3, ratio: 3.5, index: 1.2, send: 0.55, pan: (i - 1.5) * 0.3 }));
    sparkle(b, tb + 0.05, { n: 8, span: 0.8, lo: 91, hi: 108, v: 0.02, send: 0.55 });
    thump(b, tb, 90, 40, 0.5, 0.28, 0.25);
    return 2.6;
  },
  pillar: ({ b, t, p }) => {
    const k = st(p);
    noise(b, t, { flt: 'bandpass', ff: 250, fto: 6000, fglide: 0.18, fq: 1.2, a: 0.15, d: 0.5, v: 0.26, send: 0.3 });
    const tc = t + 0.1;
    thump(b, tc, 140 * p, 45 * p, 0.4, 0.6, 0.18);
    noise(b, tc, { flt: 'lowpass', ff: 3000, fto: 300, a: 0.003, d: 0.4, v: 0.3, send: 0.25 });
    (
      [
        [60, 0.042, -0.3],
        [67, 0.038, 0.3],
        [72, 0.034, -0.2],
        [79, 0.03, 0.2],
        [84, 0.026, 0],
      ] as const
    ).forEach(([m, v, pan]) => fm(b, tc, { f: mtof(m + k), ratio: 2, index: 1.2, idec: 0.3, iend: 0.3, a: 0.02, h: 0.4, d: 0.9, v, trem: 0.3, tremRate: 7, send: 0.5, pan }));
    choir(gained(b, 2), tc, [72 + k, 76 + k, 79 + k, 84 + k], 0.8, 0.9, 0.5);
    sparkle(b, tc + 0.1, { n: 10, span: 0.9, lo: 91 + k, hi: 108 + k, v: 0.024, send: 0.5, up: true });
    noise(b, tc, { flt: 'highpass', ff: 6000, a: 0.1, h: 0.4, d: 0.8, v: 0.05, send: 0.5 });
    return 1.9;
  },
  fire: ({ b, t, p }) => {
    noise(b, t, {
      flt: 'lowpass',
      ff: 300,
      fpts: [
        [0.12, 2400 * p],
        [0.8, 400],
      ],
      fq: 2.5,
      a: 0.06,
      h: 0.1,
      d: 0.7,
      v: 0.5,
      send: 0.15,
      room: 0.2,
      drive: 1.5,
    });
    thump(b, t, 110 * p, 45 * p, 0.4, 0.42, 0.25);
    noise(b, t + 0.03, { crackle: true, flt: 'highpass', ff: 1400, a: 0.05, h: 0.35, d: 0.55, v: 0.5, send: 0.15 });
    noise(b, t + 0.1, { crackle: true, flt: 'bandpass', ff: 3500, fq: 0.8, rate: 1.4, a: 0.05, h: 0.2, d: 0.6, v: 0.28, pan: 0.3 });
    noise(b, t, { flt: 'bandpass', ff: 700, fq: 0.7, rate: 0.5, a: 0.1, h: 0.2, d: 0.6, v: 0.22, room: 0.2, pan: -0.2 });
    return 1.15;
  },
  thunder: ({ b, t, p }) => {
    [0, 0.025, 0.06].forEach((dt, i) => noise(b, t + dt * rnd(0.8, 1.2), { flt: 'highpass', ff: 1500, a: 0.0005, d: 0.06, v: 0.5 - i * 0.11, drive: 2 }));
    tone(b, t, { type: 'sawtooth', f: 2600 * p, to: 220 * p, glide: 0.12, a: 0.001, d: 0.14, v: 0.07, flt: 'lowpass', ff: 6000 });
    noise(b, t, { crackle: true, flt: 'bandpass', ff: 3500, fq: 0.6, a: 0.001, d: 0.25, v: 0.25, send: 0.3 });
    thump(b, t, 85, 32, 0.9, 0.5, 0.5);
    noise(b, t + 0.04, { flt: 'lowpass', ff: 380, fto: 140, fq: 0.6, a: 0.12, h: 0.15, d: 1.4, v: 0.8, rate: 0.35, send: 0.25 });
    noise(b, t + 0.45, { flt: 'lowpass', ff: 250, rate: 0.3, a: 0.15, d: 0.9, v: 0.38, send: 0.3, pan: rnd(-0.4, 0.4) });
    return 1.85;
  },
  dark: ({ b, t, p }) => {
    noise(b, t, { flt: 'lowpass', ff: 300, fto: 3000, fglide: 0.35, a: 0.34, d: 0.04, v: 0.22, send: 0.2 });
    tone(b, t, { type: 'sawtooth', f: 50 * p, to: 100 * p, glide: 0.35, a: 0.33, d: 0.05, v: 0.055, flt: 'lowpass', ff: 600 });
    const tg = t + 0.33;
    growl(b, tg, 55 * p, 41 * p, 0.9, 0.08);
    thump(b, tg, 70, 30, 0.7, 0.55, 0.4);
    fm(b, tg, { f: 116.5 * p, ratio: 1.5, index: 2.5, a: 0.03, d: 0.9, v: 0.045, send: 0.4 });
    fm(b, tg, { f: 123.5 * p, ratio: 1.5, index: 2.5, a: 0.03, d: 0.9, v: 0.035, send: 0.4 });
    noise(b, tg, { flt: 'bandpass', ff: 2200, fto: 400, fq: 3, a: 0.05, d: 0.8, v: 0.11, send: 0.5 });
    return 1.4;
  },
  holy: ({ b, t, p }) => {
    const k = st(p);
    choir(gained(b, 2), t, [69 + k, 73 + k, 76 + k, 81 + k], 0.9, 1, 0.55);
    warmPad(b, t, [57 + k, 64 + k, 69 + k], 0.8, 0.7, 0.4);
    [88, 93, 97, 100].forEach((m, i) => bell(b, t + 0.1 + i * 0.08, m + k, { v: 0.045, d: 1, ratio: 4, index: 0.9, send: 0.5, pan: (i - 1.5) * 0.3 }));
    harp(b, t + 0.05, 57 + k, 1, 0.6, 0.4);
    noise(b, t, { flt: 'highpass', ff: 6000, a: 0.35, d: 0.9, v: 0.05, send: 0.5 });
    sparkle(b, t + 0.3, { n: 6, span: 0.8, lo: 96, hi: 108, v: 0.02, send: 0.5 });
    return 1.9;
  },
  ice: ({ b, t, p }) => {
    const k = st(p);
    noise(b, t, { flt: 'highpass', ff: 5000, a: 0.0005, d: 0.03, v: 0.28 });
    [0, 0.04, 0.09, 0.15, 0.22, 0.3, 0.38].forEach((dt, i) =>
      ping(b, t + dt * rnd(0.85, 1.15), 'crystal', 91 + k + pick([0, 2, 4, 7, 9, 12, 14]), 0.12 - i * 0.01, { pan: rnd(-0.6, 0.6), send: 0.35 }),
    );
    fm(b, t, { f: 1760 * p, ratio: 2.76, index: 0.9, a: 0.01, d: 0.8, v: 0.035, send: 0.45, trem: 0.4, tremRate: 7 });
    noise(b, t, { crackle: true, flt: 'highpass', ff: 4500, a: 0.002, d: 0.5, v: 0.32, send: 0.2 });
    noise(b, t, { flt: 'bandpass', ff: 7000, fto: 2000, fq: 4, a: 0.05, d: 0.6, v: 0.11, send: 0.3 });
    return 1.0;
  },
  rift: ({ b, t, p }) => {
    fm(b, t, {
      f: 220 * p,
      pts: [
        [0.25, 700 * p],
        [0.6, 170 * p],
        [1.0, 420 * p],
      ],
      ratio: 1.5,
      index: 3,
      idec: 1,
      iend: 0.5,
      a: 0.04,
      h: 0.55,
      d: 0.4,
      v: 0.08,
      vib: 120,
      vibRate: 7,
      send: 0.35,
      crush: 4,
    });
    for (let i = 0; i < 9; i++) {
      const tt = t + i * 0.09 + rnd(0, 0.03);
      fm(b, tt, { f: rnd(800, 2400) * p, ratio: pick([1.5, 2.76, 3.3]), index: 2, a: 0.002, h: 0.03, d: 0.03, v: 0.035, pan: rnd(-0.8, 0.8), crush: 3, send: 0.3 });
    }
    noise(b, t, {
      flt: 'bandpass',
      ff: 300,
      fpts: [
        [0.4, 3200],
        [1.0, 400],
      ],
      fq: 7,
      a: 0.2,
      h: 0.3,
      d: 0.5,
      v: 0.26,
      send: 0.3,
    });
    fm(b, t + 0.1, { f: 1318 * p, ratio: 2.01, index: 0.6, a: 0.3, d: 0.8, v: 0.022, trem: 0.9, tremRate: 16, send: 0.5 });
    return 1.3;
  },
  heal: ({ b, t, p }) => {
    const k = st(p);
    [72, 76, 79, 84, 88].forEach((m, i) => bell(b, t + i * 0.09, m + 12 + k, { v: 0.045, d: 0.9, ratio: 2, index: 0.7, send: 0.45, pan: (i - 2) * 0.2 }));
    [60, 64, 67, 72].forEach((m, i) => harp(b, t + i * 0.07, m + k, 1, 0.55, 0.4));
    warmPad(b, t, [72 + k, 76 + k, 79 + k], 0.7, 0.6, 0.4);
    tone(b, t, { f: 523 * p, to: 1046 * p, glide: 0.6, a: 0.2, d: 0.5, v: 0.02, send: 0.4 });
    sparkle(b, t + 0.35, { n: 5, span: 0.6, lo: 96, hi: 108, v: 0.018, send: 0.5 });
    return 1.5;
  },
  shield: ({ b, t, p }) => {
    whoosh(b, t, { f1: 300 * p, f2: 1600 * p, dur: 0.3, v: 0.22, q: 2, peak: 0.6 });
    const tr = t + 0.12;
    fm(b, tr, { f: 1318 * p, ratio: 2.005, index: 1.1, idec: 0.3, a: 0.004, d: 1.0, v: 0.055, send: 0.4 });
    fm(b, tr, { f: 1321.5 * p, ratio: 3.01, index: 0.8, idec: 0.3, a: 0.004, d: 0.9, v: 0.038, send: 0.4, pan: 0.4 });
    fm(b, tr + 0.02, { f: 1975 * p, ratio: 2, index: 0.9, idec: 0.3, a: 0.004, d: 0.8, v: 0.038, send: 0.4, pan: -0.4 });
    tone(b, tr, { f: 110 * p, a: 0.02, h: 0.2, d: 0.5, v: 0.1 });
    noise(b, tr, { flt: 'highpass', ff: 4500, a: 0.1, d: 0.6, v: 0.05, send: 0.3 });
    return 1.25;
  },
  buff: ({ b, t, p }) => {
    const k = st(p);
    [72, 74, 76, 79, 81, 84, 86, 88, 91].forEach((m, i) => bell(b, t + i * 0.042, m + 12 + k, { v: 0.04, d: 0.3, ratio: 3, index: 0.9, send: 0.35, pan: i % 2 ? 0.3 : -0.3 }));
    tone(b, t, { type: 'triangle', f: 400 * p, to: 1600 * p, glide: 0.38, a: 0.1, d: 0.3, v: 0.045, send: 0.2 });
    noise(b, t + 0.1, { flt: 'highpass', ff: 5000, a: 0.2, d: 0.3, v: 0.045, send: 0.4 });
    return 0.9;
  },
  debuff: ({ b, t, p }) => {
    tone(b, t, { type: 'square', f: 520 * p, to: 170 * p, glide: 0.6, a: 0.02, h: 0.2, d: 0.42, v: 0.045, vib: 90, vibRate: 9, flt: 'lowpass', ff: 1400 });
    tone(b, t, { type: 'triangle', f: 260 * p, to: 85 * p, glide: 0.6, a: 0.02, h: 0.2, d: 0.42, v: 0.1, vib: 90, vibRate: 9 });
    const k = st(p);
    [76, 72, 69].forEach((m, i) => fm(b, t + i * 0.12, { f: mtof(m + k), ratio: 1, index: 0.8, idec: 0.1, d: 0.25, v: 0.04, send: 0.2 }));
    return 0.8;
  },
  death: ({ b, t, p }) => {
    tone(b, t, { type: 'triangle', f: 392 * p, to: 98 * p, glide: 0.7, a: 0.01, h: 0.1, d: 0.6, v: 0.13, flt: 'lowpass', ff: 1600 });
    tone(b, t, { f: 196 * p, to: 49 * p, glide: 0.7, a: 0.01, h: 0.1, d: 0.6, v: 0.11 });
    const tf = t + 0.28;
    thump(b, tf, 120, 45, 0.3, 0.45, 0.12, 0.3);
    noise(b, tf, { flt: 'lowpass', ff: 1200, fto: 200, a: 0.004, d: 0.35, v: 0.3, room: 0.35 });
    const k = st(p);
    [71, 67, 64].forEach((m, i) => bell(b, t + 0.05 + i * 0.13, m + k, { v: 0.032, d: 0.5, ratio: 2, index: 0.7, send: 0.3 }));
    noise(b, t + 0.3, { flt: 'highpass', ff: 5000, a: 0.2, d: 0.5, v: 0.025, send: 0.4 });
    return 1.0;
  },
  stun: ({ b, t, p }) => {
    for (let i = 0; i < 5; i++) {
      const f = rnd(2100, 2700) * p;
      fm(b, t + i * 0.11, { f, to: f * 1.3, glide: 0.06, ratio: 2, index: 0.5, a: 0.004, d: 0.09, v: 0.045, pan: i % 2 ? 0.5 : -0.5, send: 0.25 });
    }
    tone(b, t, { type: 'triangle', f: 1000 * p, a: 0.05, h: 0.4, d: 0.2, v: 0.03, vib: 160, vibRate: 11 });
    return 0.75;
  },
  advantage: ({ b, t, p }) => {
    const k = st(p);
    brassChord(b, t, [74 + k, 79 + k], 0.08, 0.9, 0.2);
    brassChord(b, t + 0.1, [67 + k, 76 + k, 79 + k, 84 + k], 0.4, 1, 0.3);
    bell(b, t + 0.1, 96 + k, { v: 0.045, d: 0.6, ratio: 3.5, index: 1.1, send: 0.4 });
    sparkle(b, t + 0.12, { n: 4, span: 0.25, lo: 96, hi: 108, v: 0.022, send: 0.4 });
    return 0.85;
  },
  ultReady: ({ b, t, p }) => {
    fm(b, t, { f: 2637 * p, ratio: 2, index: 0.9, idec: 0.1, d: 0.35, v: 0.06, send: 0.4 });
    fm(b, t + 0.06, { f: 3951 * p, ratio: 2, index: 0.7, idec: 0.1, d: 0.5, v: 0.05, send: 0.4, pan: 0.3 });
    sparkle(b, t + 0.03, { n: 5, span: 0.35, lo: 96, hi: 108, v: 0.026, send: 0.4, up: true });
    noise(b, t, { flt: 'highpass', ff: 7000, a: 0.05, d: 0.3, v: 0.035, send: 0.3 });
    return 0.75;
  },
  slowmo: ({ b, t, p }) => {
    noise(b, t, { flt: 'bandpass', ff: 3200, fto: 450, fglide: 0.45, fq: 0.8, a: 0.35, d: 0.6, v: 0.22, send: 0.4, pan: -0.45, panTo: 0.45 });
    tone(b, t + 0.15, { type: 'sawtooth', f: 330 * p, to: 40 * p, glide: 1.1, a: 0.04, h: 0.3, d: 0.9, v: 0.06, flt: 'lowpass', ff: 2200, fto: 200 });
    tone(b, t + 0.15, { f: 165 * p, to: 22 * p, glide: 1.1, a: 0.04, h: 0.3, d: 0.9, v: 0.32 });
    thump(b, t + 0.2, 70, 40, 0.35, 0.38, 0.15);
    thump(b, t + 0.68, 60, 34, 0.4, 0.3, 0.18);
    fm(b, t + 0.1, { f: 1760 * p, to: 1320 * p, glide: 1.2, ratio: 2.01, index: 0.8, a: 0.05, d: 1.3, v: 0.025, send: 0.6, trem: 0.5, tremRate: 3 });
    noise(b, t + 0.2, { flt: 'lowpass', ff: 900, fto: 200, rate: 0.5, a: 0.3, d: 1.0, v: 0.14, send: 0.4 });
    return 1.8;
  },
  cutIn: ({ b, t, p }) => {
    const k = st(p);
    noise(b, t, { flt: 'bandpass', ff: 300, fto: 6500, fglide: 0.36, fq: 1.5, a: 0.33, d: 0.05, v: 0.38, pan: -0.5, panTo: 0.5 });
    tone(b, t, { type: 'sawtooth', f: 160 * p, to: 1400 * p, glide: 0.34, a: 0.3, d: 0.05, v: 0.03, flt: 'lowpass', ff: 3000 });
    const th = t + 0.35;
    crack(b, th, 0.45, 2500, 0.3);
    shing(b, th, p * 1.1, 0.85, 0.09, 0.45);
    bell(b, th, 88 + k, { v: 0.045, d: 0.9, ratio: 3.5, index: 1.5, send: 0.5 });
    bell(b, th, 95 + k, { v: 0.035, d: 0.9, ratio: 3.5, index: 1.5, send: 0.5 });
    thump(b, th, 90, 32, 0.85, 0.6, 0.5);
    boomHit(b, th, 0.5, 1.1);
    noise(b, th, { flt: 'lowpass', ff: 600, fto: 120, a: 0.005, d: 0.8, v: 0.4, send: 0.35 });
    cymbal(b, th, 0.14, 0.45);
    return 1.5;
  },
  ultimateBoom: ({ b, t, p }) => {
    boomHit(b, t, 0.95, p, 0.2);
    tone(b, t, { f: 110 * p, to: 26, glide: 1.2, a: 0.003, h: 0.05, d: 1.7, v: 0.75 });
    noise(b, t, { flt: 'highpass', ff: 1000, a: 0.001, d: 0.1, v: 0.5 });
    noise(b, t, { flt: 'lowpass', ff: 9000, fto: 220, fglide: 1.4, fq: 0.8, a: 0.005, h: 0.05, d: 1.9, v: 0.6, send: 0.5 });
    noise(b, t + 0.01, { flt: 'bandpass', ff: 420, fq: 1.2, a: 0.002, d: 0.6, v: 0.4, drive: 2 });
    noise(b, t + 0.05, { crackle: true, flt: 'highpass', ff: 1800, a: 0.05, h: 0.3, d: 1.1, v: 0.3, send: 0.35 });
    noise(b, t + 0.1, { flt: 'lowpass', ff: 160, a: 0.25, d: 2.0, v: 0.8, rate: 0.5, send: 0.2 });
    cymbal(b, t, 0.16, 0.45);
    return 2.8;
  },
  victory: ({ b, t, p }) => {
    const k = st(p);
    // [time, duration, melody note, harmony]  — G major fanfare
    const lead: Array<[number, number, number, number[]]> = [
      [0.0, 0.09, 67, [59, 62]],
      [0.1, 0.09, 71, [62, 67]],
      [0.2, 0.09, 74, [67, 71]],
      [0.3, 0.42, 79, [67, 71, 74]],
      [0.75, 0.11, 76, [67, 72]],
      [0.88, 0.11, 78, [69, 74]],
      [1.0, 0.11, 79, [71, 74]],
      [1.13, 0.32, 81, [66, 69, 74]],
      [1.5, 1.4, 83, [67, 71, 74, 79]],
    ];
    for (const [dt, d, top, harm] of lead) {
      brass(b, t + dt, top + k, d, 1, 0.3);
      brassChord(b, t + dt, harm.map((m) => m + k), d, 0.8, 0.3);
    }
    hornChord(b, t + 1.5, [43 + k, 50 + k, 55 + k, 59 + k], 1.5, 0.9, 0.35);
    strings(b, t + 1.5, 86 + k, 1.3, 0.7, 0.4);
    timpani(b, t + 0.3, 43 + k, 0, 1, 0.2);
    timpani(b, t + 1.13, 38 + k, 0, 0.9, 0.2);
    timpRoll(b, t + 1.2, 43 + k, 0.3, 0.7, 0.2);
    timpani(b, t + 1.5, 43 + k, 0, 1, 0.3);
    crash(b, t + 0.3, 0, 0, 0.6, 0.3);
    crash(b, t + 1.5, 0, 0, 1, 0.4);
    strPad(b, t + 1.5, [55 + k, 62 + k, 67 + k, 71 + k], 1.4, 0.8, 0.5);
    [91, 95, 98, 103].forEach((m, i) => bell(b, t + 1.5 + i * 0.06, m + k, { v: 0.035, d: 1.2, ratio: 3.5, index: 1.1, send: 0.5, pan: (i - 1.5) * 0.3 }));
    sparkle(b, t + 1.6, { n: 10, span: 1.2, lo: 96, hi: 108, v: 0.018, send: 0.5 });
    return 3.6;
  },
  defeat: ({ b, t, p }) => {
    const k = st(p);
    // [time, duration, note] — A minor, falling
    const mel: Array<[number, number, number]> = [
      [0, 0.55, 76],
      [0.6, 0.55, 74],
      [1.2, 0.38, 72],
      [1.6, 0.38, 71],
      [2.0, 1.4, 69],
    ];
    for (const [dt, d, m] of mel) {
      flute(b, t + dt, m + k, d, 0.8, 0.45);
      strings(b, t + dt, m - 12 + k, d, 0.7, 0.45);
    }
    const chords: Array<[number, number, number[], number]> = [
      [0, 1.2, [57, 60, 64], 45],
      [1.2, 0.4, [57, 62, 65], 38],
      [1.6, 0.4, [56, 59, 64], 40],
      [2.0, 1.5, [57, 60, 64], 33],
    ];
    for (const [dt, d, ms, bs] of chords) {
      strPad(b, t + dt, ms.map((m) => m + k), d, 0.75, 0.45);
      horn(b, t + dt, bs + 12 + k, d, 0.6, 0.35);
    }
    ping(b, t + 2.0, 'bell', 57 + k, 0.2, { send: 0.5 });
    return 4.0;
  },

  // ============================================================================ summon
  summonCharge: ({ b, t, p }) => {
    const k = st(p);
    fm(b, t, { f: 220 * p, to: 880 * p, glide: 2.0, ratio: 2, index: 1.5, idec: 3, iend: 1, a: 1.7, h: 0.15, d: 0.25, v: 0.06, send: 0.4, vib: 15, vibRate: 7 });
    fm(b, t, { f: 222 * p, to: 888 * p, glide: 2.0, ratio: 3.01, index: 1, idec: 3, iend: 1, a: 1.7, h: 0.15, d: 0.25, v: 0.045, send: 0.4, pan: 0.3 });
    noise(b, t, { flt: 'bandpass', ff: 400, fto: 5000, fglide: 2.0, fq: 3, a: 1.8, d: 0.2, v: 0.24, send: 0.3 });
    tone(b, t, { f: 55, to: 110, glide: 2, a: 1.8, d: 0.2, v: 0.22 });
    choir(gained(b, 2), t + 0.3, [57 + k, 64 + k, 69 + k], 1.7, 0.6, 0.5);
    swell(b, t + 0.2, 0, 1.85, 0.8, 0.3);
    const notes = [72, 74, 76, 79, 81, 84, 86, 88, 91, 93, 96, 98, 100, 103, 105];
    let tt = 0;
    let iv = 0.24;
    for (let i = 0; i < notes.length && tt < 1.9; i++) {
      bell(b, t + tt, notes[i] + k, { v: 0.022 + i * 0.0025, d: 0.4, ratio: 3, index: 0.9, send: 0.4, pan: i % 2 ? 0.35 : -0.35 });
      tt += iv;
      iv *= 0.9;
    }
    return 2.2;
  },
  summonBurst: ({ b, t, p }) => {
    const k = st(p);
    crack(b, t, 0.4, 2000, 0.3);
    thump(b, t, 120, 35, 0.7, 0.55, 0.35);
    boomHit(b, t, 0.45, 1.2);
    [84, 88, 91, 96].forEach((m, i) => bell(b, t + i * 0.015, m + k, { v: 0.045, d: 1.3, ratio: 3.5, index: 1.4, send: 0.5, pan: (i - 1.5) * 0.3 }));
    sparkle(b, t + 0.05, { n: 14, span: 1.0, lo: 91, hi: 108, v: 0.024, send: 0.5 });
    noise(b, t, { flt: 'highpass', ff: 5000, a: 0.01, d: 1.2, v: 0.07, send: 0.5 });
    cymbal(b, t, 0.12, 0.5);
    return 1.7;
  },
  reveal: ({ b, t, p }) => {
    const k = st(p);
    whoosh(b, t, { f1: 1000 * p, f2: 5000 * p, dur: 0.12, v: 0.26, q: 1.5, peak: 0.6 });
    bell(b, t + 0.08, 88 + k, { v: 0.05, d: 0.5, ratio: 4, index: 0.9, send: 0.4 });
    bell(b, t + 0.12, 95 + k, { v: 0.045, d: 0.6, ratio: 4, index: 0.9, send: 0.4, pan: 0.3 });
    ping(b, t + 0.08, 'celesta', 84 + k, 0.08, { send: 0.3 });
    noise(b, t + 0.08, { flt: 'highpass', ff: 6000, a: 0.05, d: 0.35, v: 0.04, send: 0.4 });
    return 0.75;
  },
  revealSSR: ({ b, t, p }) => {
    const k = st(p);
    boomHit(b, t, 0.6, 1);
    thump(b, t, 100, 30, 0.9, 0.5, 0.4);
    crack(b, t, 0.3, 1800, 0.3);
    warmPad(b, t, [48 + k, 55 + k, 60 + k, 64 + k, 67 + k, 74 + k], 1.8, 1, 0.5);
    choir(gained(b, 2), t + 0.05, [72 + k, 76 + k, 79 + k, 83 + k], 1.6, 0.9, 0.6);
    brassChord(b, t, [60 + k, 64 + k, 67 + k, 72 + k], 1.0, 1, 0.4);
    hornChord(b, t, [48 + k, 55 + k], 1.2, 0.9, 0.35);
    [84, 88, 91, 95, 96, 100, 103].forEach((m, i) => bell(b, t + 0.1 + i * 0.06, m + k, { v: 0.036, d: 1.4, ratio: 3.5, index: 1.2, send: 0.55, pan: i % 2 ? 0.4 : -0.4 }));
    sparkle(b, t + 0.3, { n: 16, span: 1.8, lo: 96, hi: 108, v: 0.02, send: 0.6 });
    noise(b, t + 0.05, { flt: 'highpass', ff: 6000, a: 0.4, h: 0.4, d: 1.4, v: 0.06, send: 0.6 });
    cymbal(b, t, 0.2, 0.5);
    return 3.0;
  },
};

export const SFX_NAMES = Object.keys(SFX) as SfxName[];

/** Sample-bank buffers the SFX use (generated in idle chunks right after unlock). */
export function sfxSampleKeys(): string[] {
  const keys = new Set<string>(['boom', 'crash', 'revCrash']);
  const span = (inst: PitchedName, lo: number, hi: number): void => {
    for (let m = lo; m <= hi; m++) keys.add(pitchedKey(inst, m));
  };
  span('crystal', 84, 110);
  span('harp', 45, 84);
  span('timpani', 36, 46);
  span('celesta', 82, 88);
  span('bell', 54, 60);
  return [...keys];
}

// ---------------------------------------------------------------------------------------------
// Mix data

export type SfxCategory = 'ui' | 'jingle' | 'combat' | 'big';

/** Category of each sound (drives voice priority and the loudness checks in audio-check). */
export const SFX_CATEGORY: Record<SfxName, SfxCategory> = {
  tap: 'ui',
  select: 'ui',
  tab: 'ui',
  confirm: 'ui',
  back: 'ui',
  error: 'ui',
  coin: 'ui',
  panelOpen: 'ui',
  panelClose: 'ui',
  sparkle: 'ui',
  footstep: 'ui',
  turnStart: 'ui',
  reward: 'jingle',
  levelUp: 'jingle',
  unlock: 'jingle',
  rarityUp: 'jingle',
  advantage: 'jingle',
  ultReady: 'jingle',
  victory: 'jingle',
  defeat: 'jingle',
  summonCharge: 'jingle',
  summonBurst: 'jingle',
  reveal: 'jingle',
  revealSSR: 'jingle',
  whoosh: 'combat',
  swing: 'combat',
  slash: 'combat',
  hit: 'combat',
  heavyHit: 'combat',
  crit: 'combat',
  impact: 'combat',
  arrow: 'combat',
  magicCast: 'combat',
  magicHit: 'combat',
  charge: 'combat',
  beam: 'combat',
  shatter: 'combat',
  portal: 'combat',
  pillar: 'combat',
  fire: 'combat',
  thunder: 'combat',
  dark: 'combat',
  holy: 'combat',
  ice: 'combat',
  rift: 'combat',
  heal: 'combat',
  shield: 'combat',
  buff: 'combat',
  debuff: 'combat',
  death: 'combat',
  stun: 'combat',
  slowmo: 'big',
  cutIn: 'big',
  ultimateBoom: 'big',
  explosion: 'big',
  finisher: 'big',
};

/**
 * Per-sound loudness trims in dB, calibrated with scripts/audio-check.mjs (BS.1770 momentary-max
 * loudness at default volume) toward: UI -30..-38 LUFS, hits -14..-18, spells -14..-22,
 * jingles -14..-20, big moments -10..-12 (limited). Keeps UI >= 8 dB under the hits.
 */
const TRIM_DB: Partial<Record<SfxName, number>> = {
  tap: 11.0,
  select: 10.6,
  tab: 12.5,
  confirm: 2.1,
  back: 4.7,
  error: -2.1,
  coin: 2.2,
  panelOpen: 6.3,
  panelClose: 8.5,
  sparkle: 3.5,
  footstep: 15.1,
  turnStart: 2.6,
  reward: -4.0,
  levelUp: -2.9,
  unlock: -5.0,
  rarityUp: -5.4,
  advantage: -2.9,
  ultReady: 4.6,
  victory: -4.4,
  defeat: -4.7,
  summonCharge: -3.8,
  summonBurst: -0.5,
  reveal: 3.7,
  revealSSR: -1.8,
  whoosh: 9.9,
  swing: 9.5,
  slash: 8.5,
  hit: 13.7,
  heavyHit: 8.0,
  crit: 10.6,
  impact: 8.3,
  arrow: 13.6,
  magicCast: 4.2,
  magicHit: 7.8,
  charge: -2.9,
  beam: -1.9,
  shatter: 8.4,
  portal: -5.3,
  pillar: -3.5,
  fire: -2.5,
  thunder: 1.2,
  dark: -0.2,
  holy: -5.7,
  ice: 6.9,
  rift: 1.9,
  heal: -3.9,
  shield: 1.1,
  buff: 4.4,
  debuff: 2.1,
  death: 0.2,
  stun: 7.4,
  finisher: 0.5,
  explosion: -1.3,
  slowmo: -4.4,
  cutIn: -1.0,
  ultimateBoom: -0.9,
};
const LEVEL: Partial<Record<SfxName, number>> = Object.fromEntries(Object.entries(TRIM_DB).map(([k, v]) => [k, dbToGain(v as number)]));

/** Random pitch variation (± fraction) per play, so repeats never sound identical. */
const JITTER: Partial<Record<SfxName, number>> = {
  tap: 0.012,
  select: 0.01,
  tab: 0.015,
  coin: 0.012,
  footstep: 0.06,
  whoosh: 0.07,
  swing: 0.06,
  slash: 0.05,
  hit: 0.06,
  heavyHit: 0.05,
  crit: 0.03,
  impact: 0.05,
  arrow: 0.05,
  magicHit: 0.03,
  fire: 0.04,
  ice: 0.03,
  thunder: 0.04,
  shatter: 0.04,
  explosion: 0.03,
  beam: 0.02,
  charge: 0.02,
  finisher: 0.02,
  ultimateBoom: 0.02,
  death: 0.03,
  stun: 0.03,
};

/** Music ducking for big moments: [level, hold seconds]. */
const DUCK: Partial<Record<SfxName, readonly [number, number]>> = {
  finisher: [0.4, 1.4],
  ultimateBoom: [0.5, 1.1],
  cutIn: [0.6, 0.9],
  explosion: [0.65, 0.7],
  slowmo: [0.55, 1.2],
  revealSSR: [0.55, 1.6],
  rarityUp: [0.6, 1.0],
  summonBurst: [0.7, 0.8],
  levelUp: [0.7, 1.2],
  portal: [0.75, 1.2],
};

/**
 * Synthesize one SFX into `bus` starting at context time `t` (any BaseAudioContext).
 * Returns the duration in seconds.
 */
export function playSfx(ctx: BaseAudioContext, bus: Bus, t: number, name: SfxName, opts?: SfxOptions): number {
  const def = SFX[name];
  if (!def) return 0;
  const j = JITTER[name] ?? 0.008;
  const p = clamp(opts?.pitch ?? 1, 0.25, 4) * jit(1, j);
  return def({ ctx, b: bus, t, p });
}

interface Voice {
  name: SfxName;
  prio: number;
  out: GainNode;
  hall: GainNode;
  room: GainNode;
  srcs: AudioScheduledSourceNode[];
  start: number;
  end: number;
}

const PRIORITY: Record<SfxCategory, number> = { ui: 1, combat: 2, jingle: 3, big: 3 };
/** at most this many voices alive at once */
const MAX_VOICES = 20;
/** source-node budget across all voices (oscillators + buffer sources) */
const MAX_SOURCES = 170;
const DEDUPE_WINDOW = 0.025;
const SAME_CAP: Partial<Record<SfxCategory, number>> = { ui: 2, big: 2 };
const SAME_CAP_NAME: Partial<Record<SfxName, number>> = { footstep: 4, hit: 4, whoosh: 3 };

/** Live SFX player: priority-aware voice stealing, node budget, spam attenuation, ducking. */
export class SfxPlayer {
  private voices: Voice[] = [];

  constructor(
    private readonly ctx: BaseAudioContext,
    private readonly mixer: Pick<Mixer, 'sfxDry' | 'sfxHall' | 'sfxRoom'> & Partial<Pick<Mixer, 'duck'>>,
  ) {}

  get activeVoices(): number {
    return this.voices.length;
  }

  get activeSources(): number {
    return this.voices.reduce((n, v) => n + v.srcs.length, 0);
  }

  play(name: SfxName, opts: SfxOptions | undefined, t: number): void {
    if (!Object.prototype.hasOwnProperty.call(SFX, name)) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    this.voices = this.voices.filter((v) => {
      if (v.end > now) return true;
      this.release(v);
      return false;
    });
    const cat = SFX_CATEGORY[name];
    const prio = PRIORITY[cat];
    // identical trigger in the same instant: skip (avoids phasey double-loud stacks)
    if (this.voices.some((v) => v.name === name && Math.abs(v.start - t) < DEDUPE_WINDOW)) return;
    const same = this.voices.filter((v) => v.name === name);
    const cap = SAME_CAP_NAME[name] ?? SAME_CAP[cat] ?? 3;
    if (same.length >= cap) this.kill(same[0], now);
    // spam attenuation: each recent copy of the same sound lowers the new one a little
    const recent = same.filter((v) => t - v.start < 0.12).length;
    const spam = Math.pow(0.78, recent);

    const user = clamp(opts?.volume ?? 1, 0, 2);
    const vol = user * (LEVEL[name] ?? 1) * spam;
    if (vol <= 0) return;
    if (!this.makeRoom(prio, now)) return;

    const out = gainNode(ctx, vol);
    const hall = gainNode(ctx, vol);
    const room = gainNode(ctx, vol);
    out.connect(this.mixer.sfxDry);
    hall.connect(this.mixer.sfxHall);
    room.connect(this.mixer.sfxRoom);
    const srcs: AudioScheduledSourceNode[] = [];
    setSourceSink(srcs);
    let dur = 1;
    try {
      dur = playSfx(ctx, { ctx, out, verb: hall, room }, t, name, opts);
    } finally {
      setSourceSink(null);
    }
    this.voices.push({ name, prio, out, hall, room, srcs, start: t, end: t + dur + 0.3 });
    const dk = DUCK[name];
    if (dk && this.mixer.duck) this.mixer.duck(1 - (1 - dk[0]) * clamp(user, 0, 1), t, dk[1]);
    // over the node budget after all (a huge sound): steal older, lower-priority voices
    while (this.activeSources > MAX_SOURCES && this.voices.length > 1) {
      const victim = this.pickVictim(prio, this.voices[this.voices.length - 1]);
      if (!victim) break;
      this.kill(victim, now);
    }
  }

  /** Free voices until there is room for a new voice of priority `prio`. False = drop it. */
  private makeRoom(prio: number, now: number): boolean {
    while (this.voices.length >= MAX_VOICES || this.activeSources > MAX_SOURCES - 24) {
      const victim = this.pickVictim(prio, null);
      if (!victim) return false;
      this.kill(victim, now);
    }
    return true;
  }

  /** oldest voice with priority <= prio (never `except`) */
  private pickVictim(prio: number, except: Voice | null): Voice | null {
    let best: Voice | null = null;
    for (const v of this.voices) {
      if (v === except || v.prio > prio) continue;
      if (!best || v.prio < best.prio || (v.prio === best.prio && v.start < best.start)) best = v;
    }
    return best;
  }

  private release(v: Voice): void {
    for (const g of [v.out, v.hall, v.room]) {
      try {
        g.disconnect();
      } catch {
        /* ignore */
      }
    }
  }

  private kill(v: Voice, now: number): void {
    const i = this.voices.indexOf(v);
    if (i >= 0) this.voices.splice(i, 1);
    for (const g of [v.out, v.hall, v.room]) {
      g.gain.cancelScheduledValues(now);
      g.gain.setValueAtTime(g.gain.value, now);
      g.gain.setTargetAtTime(0, now, 0.015);
    }
    for (const s of v.srcs) {
      try {
        s.stop(now + 0.09);
      } catch {
        /* already stopped */
      }
    }
    if (typeof setTimeout === 'function') setTimeout(() => this.release(v), 250);
  }
}
