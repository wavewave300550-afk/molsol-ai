/**
 * Anime / JRPG style sound effects, fully synthesized.
 *
 * Each definition receives a Bus (dry out + reverb send), a start time and a pitch multiplier and
 * returns its approximate duration. `playSfx` works on any BaseAudioContext (live or offline);
 * `SfxPlayer` adds voice management (voice cap, oldest-steal, de-duplication) for live use.
 */
import type { SfxName, SfxOptions } from './audio';
import { brass, choir, crash, flute, pad, stringsLong, timpani, tubular } from './instruments';
import {
  type Bus,
  bell,
  clamp,
  fm,
  gainNode,
  lfo,
  mtof,
  noise,
  rnd,
  setSourceSink,
  shing,
  sparkle,
  thump,
  tone,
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

const SFX: Record<SfxName, Def> = {
  // ============================================================================ UI
  tap: ({ b, t, p }) => {
    fm(b, t, { f: 1320 * p, ratio: 2, index: 0.7, idec: 0.03, a: 0.0015, d: 0.08, v: 0.13 });
    noise(b, t, { flt: 'highpass', ff: 5000, a: 0.001, d: 0.012, v: 0.035 });
    return 0.12;
  },
  confirm: ({ b, t, p }) => {
    const k = st(p);
    bell(b, t, 88 + k, { v: 0.12, d: 0.3, ratio: 2, index: 1.1, send: 0.15 });
    tone(b, t, { type: 'triangle', f: mtof(76 + k), d: 0.12, v: 0.05 });
    bell(b, t + 0.075, 95 + k, { v: 0.13, d: 0.45, ratio: 2, index: 1.1, send: 0.2 });
    tone(b, t + 0.075, { type: 'triangle', f: mtof(83 + k), d: 0.2, v: 0.05 });
    return 0.6;
  },
  back: ({ b, t, p }) => {
    const k = st(p);
    fm(b, t, { f: mtof(83 + k), ratio: 1, index: 0.8, idec: 0.05, d: 0.14, v: 0.1 });
    fm(b, t + 0.07, { f: mtof(76 + k), ratio: 1, index: 0.6, idec: 0.05, d: 0.22, v: 0.1, send: 0.1 });
    return 0.35;
  },
  tab: ({ b, t, p }) => {
    tone(b, t, { f: 1150 * p, to: 720 * p, glide: 0.03, a: 0.001, d: 0.05, v: 0.13 });
    noise(b, t, { flt: 'bandpass', ff: 2500 * p, fq: 2.5, a: 0.001, d: 0.022, v: 0.12 });
    return 0.08;
  },
  error: ({ b, t, p }) => {
    for (const dt of [0, 0.12]) {
      tone(b, t + dt, { type: 'square', f: 147 * p, a: 0.004, h: 0.06, d: 0.05, v: 0.06, flt: 'lowpass', ff: 900 });
      tone(b, t + dt, { type: 'sawtooth', f: 156 * p, a: 0.004, h: 0.06, d: 0.05, v: 0.05, flt: 'lowpass', ff: 700 });
    }
    return 0.26;
  },
  coin: ({ b, t, p }) => {
    const k = st(p);
    bell(b, t, 83 + k, { v: 0.1, d: 0.1, ratio: 3, index: 1.4 });
    bell(b, t + 0.06, 88 + k, { v: 0.12, d: 0.45, ratio: 3, index: 1.4, send: 0.2 });
    sparkle(b, t + 0.08, { n: 3, span: 0.15, lo: 96, hi: 105, v: 0.035, send: 0.25 });
    return 0.55;
  },
  reward: ({ b, t, p }) => {
    const k = st(p);
    [84, 86, 88, 91, 93, 96].forEach((m, i) =>
      bell(b, t + i * 0.055, m + k, { v: 0.085, d: 0.5, ratio: 3, index: 1.3, send: 0.3, pan: i % 2 ? 0.3 : -0.3 }),
    );
    bell(b, t + 0.36, 100 + k, { v: 0.08, d: 0.6, ratio: 3, index: 1.2, send: 0.35 });
    pad(b, t, [72 + k, 76 + k, 79 + k], 0.4, 0.6, 0.3);
    sparkle(b, t + 0.3, { n: 6, span: 0.4, lo: 96, hi: 108, v: 0.03, send: 0.4 });
    return 1.1;
  },
  levelUp: ({ b, t, p }) => {
    const k = st(p);
    [72, 76, 79, 84].forEach((m, i) => {
      brass(b, t + i * 0.075, m + k, 0.09, 0.9, 0.2);
      bell(b, t + i * 0.075, m + 12 + k, { v: 0.06, d: 0.3, ratio: 3, index: 1.2, send: 0.2 });
    });
    const tc = t + 0.32;
    for (const m of [72, 76, 79, 84]) brass(b, tc, m + k, 0.75, 1, 0.3);
    timpani(b, tc, 48 + k, 0, 0.9, 0.2);
    crash(b, tc, 0, 0, 0.6, 0.3);
    [88, 91, 96, 100].forEach((m, i) =>
      bell(b, tc + 0.05 + i * 0.07, m + k, { v: 0.06, d: 0.9, ratio: 3.5, index: 1.2, send: 0.4, pan: (i - 1.5) * 0.25 }),
    );
    sparkle(b, tc + 0.2, { n: 8, span: 0.8, lo: 96, hi: 108, v: 0.03, send: 0.5 });
    noise(b, t, { flt: 'bandpass', ff: 1000, fto: 8000, fglide: 0.4, fq: 1.5, a: 0.3, d: 0.6, v: 0.06, send: 0.3 });
    return 1.6;
  },
  unlock: ({ b, t, p }) => {
    const k = st(p);
    noise(b, t, { flt: 'bandpass', ff: 700, fto: 5000, fglide: 0.45, fq: 2, a: 0.35, d: 0.2, v: 0.12, send: 0.4 });
    const tc = t + 0.3;
    [64, 67, 72, 74, 79].forEach((m, i) =>
      bell(b, tc + i * 0.04, m + 12 + k, { v: 0.07, d: 1.3, ratio: 3.5, index: 1.3, send: 0.5, pan: (i - 2) * 0.2 }),
    );
    pad(b, tc, [60 + k, 64 + k, 67 + k, 74 + k], 0.6, 0.9, 0.5);
    choir(b, tc, [72 + k, 76 + k, 79 + k], 0.5, 0.6, 0.5);
    sparkle(b, tc + 0.1, { n: 8, span: 0.9, lo: 91, hi: 108, v: 0.03, send: 0.5 });
    return 2.0;
  },

  // ============================================================================ battle
  swing: ({ b, t, p }) => {
    whoosh(b, t, { f1: 450 * p, f2: 2300 * p, dur: 0.24, v: 0.55, q: 1.3, peak: 0.45 });
    noise(b, t + 0.05, { flt: 'highpass', ff: 3500, a: 0.04, d: 0.1, v: 0.04 });
    return 0.3;
  },
  slash: ({ b, t, p }) => {
    whoosh(b, t, { f1: 900 * p, f2: 4000 * p, dur: 0.13, v: 0.5, q: 1.6, peak: 0.6 });
    const th = t + 0.07;
    noise(b, th, { flt: 'highpass', ff: 2500, a: 0.001, d: 0.045, v: 0.3 });
    shing(b, th, p, 0.5, 0.12, 0.2);
    return 0.65;
  },
  heavyHit: ({ b, t, p }) => {
    noise(b, t, { flt: 'highpass', ff: 1200, a: 0.001, d: 0.05, v: 0.5 });
    noise(b, t + 0.004, { flt: 'bandpass', ff: 900 * p, fq: 1.4, a: 0.001, d: 0.09, v: 0.5 });
    thump(b, t, 150 * p, 40 * p, 0.42, 0.85, 0.18);
    noise(b, t, { flt: 'lowpass', ff: 800 * p, fto: 140, a: 0.003, d: 0.25, v: 0.6, send: 0.12 });
    return 0.5;
  },
  hit: ({ b, t, p }) => {
    noise(b, t, { flt: 'bandpass', ff: 2200 * p, fq: 0.8, a: 0.001, d: 0.045, v: 0.55 });
    thump(b, t, 200 * p, 62 * p, 0.17, 0.6, 0.07);
    noise(b, t, { flt: 'lowpass', ff: 1400 * p, fto: 300, a: 0.002, d: 0.1, v: 0.45 });
    return 0.25;
  },
  crit: ({ b, t, p }) => {
    noise(b, t, { flt: 'highpass', ff: 1500, a: 0.001, d: 0.05, v: 0.5 });
    thump(b, t, 180 * p, 45 * p, 0.35, 0.8, 0.12);
    noise(b, t, { flt: 'lowpass', ff: 1200 * p, fto: 200, a: 0.002, d: 0.18, v: 0.5, send: 0.15 });
    shing(b, t + 0.01, p * 1.12, 0.75, 0.14, 0.35);
    sparkle(b, t + 0.04, { n: 5, span: 0.25, lo: 96, hi: 108, v: 0.04, send: 0.4 });
    return 0.95;
  },
  arrow: ({ b, t, p }) => {
    tone(b, t, { type: 'triangle', f: 220 * p, to: 150 * p, glide: 0.08, a: 0.001, d: 0.12, v: 0.22, flt: 'lowpass', ff: 1800 });
    noise(b, t, { flt: 'bandpass', ff: 1500, fq: 3, a: 0.001, d: 0.02, v: 0.15 });
    whoosh(b, t + 0.015, { f1: 3800 * p, f2: 1200 * p, dur: 0.17, v: 0.45, q: 2.2, peak: 0.25 });
    return 0.3;
  },
  magicCast: ({ b, t, p }) => {
    tone(b, t, { f: 110 * p, to: 220 * p, glide: 0.35, a: 0.05, d: 0.35, v: 0.2 });
    fm(b, t, { f: 330 * p, to: 990 * p, glide: 0.7, ratio: 2.01, index: 2.2, idec: 2, iend: 1, a: 0.3, h: 0.3, d: 0.3, v: 0.08, send: 0.35, pan: -0.25 });
    fm(b, t, { f: 333 * p, to: 1000 * p, glide: 0.7, ratio: 3, index: 1.2, idec: 2, iend: 1, a: 0.3, h: 0.3, d: 0.3, v: 0.06, send: 0.35, pan: 0.25 });
    noise(b, t, { flt: 'bandpass', ff: 500, fto: 4500, fglide: 0.65, fq: 2.2, a: 0.55, d: 0.25, v: 0.22, send: 0.3 });
    sparkle(b, t + 0.3, { n: 7, span: 0.45, lo: 86, hi: 106, v: 0.04, send: 0.45, up: true });
    return 1.0;
  },
  magicHit: ({ b, t, p }) => {
    noise(b, t, { flt: 'bandpass', ff: 3000 * p, fq: 0.9, a: 0.001, d: 0.12, v: 0.4 });
    fm(b, t, { f: 880 * p, ratio: 3.5, index: 4, idec: 0.2, a: 0.001, d: 0.55, v: 0.12, send: 0.4 });
    fm(b, t, { f: 1320 * p, ratio: 2.5, index: 2, idec: 0.15, a: 0.001, d: 0.4, v: 0.07, send: 0.4, pan: 0.3 });
    thump(b, t, 220 * p, 70 * p, 0.2, 0.4, 0.08);
    sparkle(b, t + 0.03, { n: 5, span: 0.3, lo: 91, hi: 105, v: 0.04, send: 0.45 });
    return 0.8;
  },
  fire: ({ b, t, p }) => {
    thump(b, t, 120 * p, 50 * p, 0.4, 0.4, 0.3);
    noise(b, t, {
      flt: 'lowpass',
      ff: 350,
      fpts: [
        [0.2, 2600 * p],
        [0.9, 500],
      ],
      fq: 3,
      a: 0.12,
      h: 0.15,
      d: 0.65,
      v: 0.5,
      send: 0.15,
    });
    noise(b, t + 0.03, { crackle: true, flt: 'highpass', ff: 1500, a: 0.05, h: 0.3, d: 0.5, v: 0.5, send: 0.15 });
    return 1.0;
  },
  thunder: ({ b, t, p }) => {
    [0, 0.028, 0.065].forEach((dt, i) => noise(b, t + dt, { flt: 'highpass', ff: 1600, a: 0.001, d: 0.07, v: 0.5 - i * 0.1 }));
    tone(b, t, { type: 'sawtooth', f: 2400 * p, to: 260 * p, glide: 0.13, a: 0.001, d: 0.15, v: 0.09, flt: 'lowpass', ff: 6000 });
    thump(b, t, 80, 36, 0.8, 0.5, 0.5);
    noise(b, t + 0.03, { flt: 'lowpass', ff: 300, fq: 0.5, a: 0.08, h: 0.1, d: 1.2, v: 0.75, rate: 0.5, send: 0.2 });
    return 1.45;
  },
  dark: ({ b, t, p }) => {
    for (const dt of [-16, 0, 14]) {
      tone(b, t, { type: 'sawtooth', f: 110 * p, to: 58 * p, glide: 0.85, detune: dt, a: 0.08, h: 0.25, d: 0.6, v: 0.09, flt: 'lowpass', ff: 1100, fto: 250, fq: 6 });
    }
    tone(b, t, { f: 55 * p, to: 34 * p, glide: 0.85, a: 0.06, h: 0.25, d: 0.6, v: 0.35 });
    noise(b, t, { flt: 'bandpass', ff: 2200, fto: 300, fq: 3, a: 0.2, d: 0.7, v: 0.2, send: 0.4 });
    fm(b, t + 0.05, { f: 466 * p, to: 300 * p, ratio: 1.5, index: 2, a: 0.12, d: 0.75, v: 0.05, send: 0.45 });
    return 1.15;
  },
  holy: ({ b, t, p }) => {
    const k = st(p);
    choir(b, t, [69 + k, 73 + k, 76 + k, 81 + k], 0.8, 1, 0.55);
    pad(b, t, [57 + k, 64 + k, 69 + k], 0.7, 0.7, 0.4);
    [88, 93, 97, 100].forEach((m, i) =>
      bell(b, t + 0.1 + i * 0.08, m + k, { v: 0.06, d: 1.0, ratio: 4, index: 1, send: 0.5, pan: (i - 1.5) * 0.3 }),
    );
    noise(b, t, { flt: 'highpass', ff: 6000, a: 0.35, d: 0.9, v: 0.06, send: 0.5 });
    sparkle(b, t + 0.3, { n: 6, span: 0.8, lo: 96, hi: 108, v: 0.025, send: 0.5 });
    return 1.8;
  },
  ice: ({ b, t, p }) => {
    const clinks: Array<[number, number]> = [
      [0, 2900],
      [0.05, 4100],
      [0.1, 3400],
      [0.16, 5200],
      [0.23, 3800],
      [0.31, 4700],
      [0.4, 6100],
    ];
    clinks.forEach(([dt, f], i) =>
      fm(b, t + dt, { f: f * p, ratio: 1.41, index: 1.2, idec: 0.05, a: 0.001, d: rnd(0.15, 0.35), v: 0.07 - i * 0.005, pan: rnd(-0.6, 0.6), send: 0.35 }),
    );
    noise(b, t, { crackle: true, flt: 'highpass', ff: 5000, a: 0.002, d: 0.45, v: 0.35, send: 0.2 });
    noise(b, t, { flt: 'bandpass', ff: 7000, fto: 1500, fq: 5, a: 0.05, d: 0.5, v: 0.25, send: 0.3 });
    tone(b, t, { f: 1760 * p, to: 1700 * p, a: 0.002, d: 0.6, v: 0.04, send: 0.4 });
    return 0.9;
  },
  rift: ({ ctx, b, t, p }) => {
    // flanger-ish: dry + slowly modulated short delay
    const inp = gainNode(ctx, 0.8);
    const dl = ctx.createDelay(0.05);
    dl.delayTime.value = 0.004;
    lfo(ctx, dl.delayTime, t, t + 1.4, 0.9, 0.003);
    inp.connect(b.out);
    inp.connect(dl);
    dl.connect(b.out);
    const fb: Bus = { ctx, out: inp, verb: b.verb };
    fm(fb, t, {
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
      a: 0.05,
      h: 0.55,
      d: 0.45,
      v: 0.09,
      vib: 120,
      vibRate: 7,
      send: 0.4,
    });
    fm(fb, t, {
      f: 224 * p,
      pts: [
        [0.25, 690 * p],
        [0.6, 175 * p],
        [1.0, 410 * p],
      ],
      ratio: 2.02,
      index: 2,
      idec: 1,
      iend: 0.5,
      a: 0.05,
      h: 0.55,
      d: 0.45,
      v: 0.07,
      vib: 90,
      vibRate: 5,
      send: 0.4,
    });
    noise(fb, t, {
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
      v: 0.35,
      send: 0.3,
    });
    return 1.25;
  },
  heal: ({ b, t, p }) => {
    const k = st(p);
    [72, 76, 79, 84, 88].forEach((m, i) =>
      bell(b, t + i * 0.09, m + 12 + k, { v: 0.065, d: 0.9, ratio: 2, index: 0.8, send: 0.45, pan: (i - 2) * 0.2 }),
    );
    pad(b, t, [72 + k, 76 + k, 79 + k], 0.6, 0.6, 0.4);
    tone(b, t, { f: 523 * p, to: 1046 * p, glide: 0.6, a: 0.2, d: 0.5, v: 0.03, send: 0.4 });
    sparkle(b, t + 0.35, { n: 5, span: 0.6, lo: 96, hi: 108, v: 0.025, send: 0.5 });
    return 1.4;
  },
  shield: ({ b, t, p }) => {
    whoosh(b, t, { f1: 300 * p, f2: 1600 * p, dur: 0.3, v: 0.3, q: 2, peak: 0.6 });
    const tr = t + 0.12;
    fm(b, tr, { f: 1318 * p, ratio: 2.005, index: 1.1, idec: 0.3, a: 0.004, d: 1.0, v: 0.075, send: 0.4 });
    fm(b, tr, { f: 1321.5 * p, ratio: 3.01, index: 0.8, idec: 0.3, a: 0.004, d: 0.9, v: 0.05, send: 0.4, pan: 0.4 });
    fm(b, tr + 0.02, { f: 1975 * p, ratio: 2, index: 0.9, idec: 0.3, a: 0.004, d: 0.8, v: 0.05, send: 0.4, pan: -0.4 });
    noise(b, tr, { flt: 'highpass', ff: 4500, a: 0.1, d: 0.6, v: 0.08, send: 0.3 });
    return 1.2;
  },
  buff: ({ b, t, p }) => {
    const k = st(p);
    [72, 74, 76, 79, 81, 84, 86, 88, 91].forEach((m, i) =>
      bell(b, t + i * 0.042, m + 12 + k, { v: 0.055, d: 0.3, ratio: 3, index: 1, send: 0.35, pan: i % 2 ? 0.3 : -0.3 }),
    );
    tone(b, t, { type: 'triangle', f: 400 * p, to: 1600 * p, glide: 0.38, a: 0.1, d: 0.3, v: 0.06, send: 0.2 });
    noise(b, t + 0.1, { flt: 'highpass', ff: 5000, a: 0.2, d: 0.3, v: 0.06, send: 0.4 });
    return 0.85;
  },
  debuff: ({ b, t, p }) => {
    tone(b, t, { type: 'square', f: 520 * p, to: 170 * p, glide: 0.6, a: 0.02, h: 0.2, d: 0.42, v: 0.06, vib: 90, vibRate: 9, flt: 'lowpass', ff: 1500 });
    tone(b, t, { type: 'triangle', f: 260 * p, to: 85 * p, glide: 0.6, a: 0.02, h: 0.2, d: 0.42, v: 0.12, vib: 90, vibRate: 9 });
    const k = st(p);
    [76, 72, 69].forEach((m, i) => fm(b, t + i * 0.12, { f: mtof(m + k), ratio: 1, index: 0.8, idec: 0.1, d: 0.25, v: 0.05 }));
    return 0.75;
  },
  death: ({ b, t, p }) => {
    tone(b, t, { type: 'triangle', f: 392 * p, to: 98 * p, glide: 0.7, a: 0.01, h: 0.1, d: 0.6, v: 0.16, flt: 'lowpass', ff: 1600 });
    tone(b, t, { f: 196 * p, to: 49 * p, glide: 0.7, a: 0.01, h: 0.1, d: 0.6, v: 0.14 });
    noise(b, t + 0.05, { flt: 'lowpass', ff: 1400, fto: 200, a: 0.03, d: 0.55, v: 0.3, send: 0.3 });
    const k = st(p);
    [71, 67, 64].forEach((m, i) => bell(b, t + 0.05 + i * 0.13, m + k, { v: 0.04, d: 0.5, ratio: 2, index: 0.7, send: 0.3 }));
    return 0.95;
  },
  ultReady: ({ b, t, p }) => {
    fm(b, t, { f: 2637 * p, ratio: 2, index: 1, idec: 0.1, d: 0.35, v: 0.08, send: 0.4 });
    fm(b, t + 0.06, { f: 3951 * p, ratio: 2, index: 0.8, idec: 0.1, d: 0.5, v: 0.07, send: 0.4, pan: 0.3 });
    sparkle(b, t + 0.03, { n: 5, span: 0.35, lo: 96, hi: 108, v: 0.035, send: 0.4 });
    noise(b, t, { flt: 'highpass', ff: 7000, a: 0.05, d: 0.3, v: 0.05, send: 0.3 });
    return 0.7;
  },
  cutIn: ({ b, t, p }) => {
    noise(b, t, { flt: 'bandpass', ff: 300, fto: 6500, fglide: 0.38, fq: 1.5, a: 0.33, d: 0.07, v: 0.5 });
    tone(b, t, { type: 'sawtooth', f: 180 * p, to: 1500 * p, glide: 0.35, a: 0.3, d: 0.06, v: 0.04, flt: 'lowpass', ff: 3000 });
    const th = t + 0.35;
    const k = st(p);
    noise(b, th, { flt: 'highpass', ff: 2500, a: 0.001, d: 0.08, v: 0.5 });
    shing(b, th, p * 1.1, 0.85, 0.16, 0.45);
    bell(b, th, 88 + k, { v: 0.06, d: 0.9, ratio: 3.5, index: 1.5, send: 0.5 });
    bell(b, th, 95 + k, { v: 0.05, d: 0.9, ratio: 3.5, index: 1.5, send: 0.5 });
    thump(b, th, 90, 32, 0.85, 0.7, 0.5);
    noise(b, th, { flt: 'lowpass', ff: 600, fto: 120, a: 0.005, d: 0.8, v: 0.45, send: 0.35 });
    return 1.3;
  },
  ultimateBoom: ({ b, t, p }) => {
    tone(b, t, { f: 110 * p, to: 26, glide: 1.2, a: 0.003, h: 0.05, d: 1.7, v: 0.9 });
    noise(b, t, { flt: 'highpass', ff: 1000, a: 0.001, d: 0.1, v: 0.6 });
    noise(b, t, { flt: 'lowpass', ff: 9000, fto: 220, fglide: 1.4, fq: 0.8, a: 0.005, h: 0.05, d: 1.9, v: 0.7, send: 0.5 });
    noise(b, t + 0.01, { flt: 'bandpass', ff: 420, fq: 1.2, a: 0.002, d: 0.6, v: 0.45 });
    noise(b, t + 0.05, { crackle: true, flt: 'highpass', ff: 1800, a: 0.05, h: 0.3, d: 1.1, v: 0.35, send: 0.35 });
    noise(b, t + 0.1, { flt: 'lowpass', ff: 160, a: 0.25, d: 2.0, v: 0.9, rate: 0.5, send: 0.2 });
    return 2.6;
  },
  turnStart: ({ b, t, p }) => {
    fm(b, t, { f: 1568 * p, ratio: 2, index: 0.5, idec: 0.1, a: 0.003, d: 0.4, v: 0.05, send: 0.3 });
    tone(b, t, { f: 784 * p, a: 0.003, d: 0.25, v: 0.025 });
    return 0.45;
  },
  stun: ({ b, t, p }) => {
    for (let i = 0; i < 3; i++) {
      tone(b, t + i * 0.16, { f: 1900 * p, to: 2700 * p, glide: 0.07, a: 0.005, d: 0.1, v: 0.07, pan: i % 2 ? 0.45 : -0.45, send: 0.2 });
    }
    tone(b, t, { type: 'triangle', f: 1000 * p, a: 0.05, h: 0.4, d: 0.2, v: 0.04, vib: 160, vibRate: 11 });
    return 0.7;
  },
  advantage: ({ b, t, p }) => {
    const k = st(p);
    for (const m of [74, 79]) brass(b, t, m + k, 0.08, 0.9, 0.2);
    for (const m of [76, 79, 84]) brass(b, t + 0.1, m + k, 0.38, 1, 0.3);
    bell(b, t + 0.1, 96 + k, { v: 0.06, d: 0.6, ratio: 3.5, index: 1.2, send: 0.4 });
    sparkle(b, t + 0.12, { n: 4, span: 0.25, lo: 96, hi: 108, v: 0.03, send: 0.4 });
    return 0.8;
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
      [1.5, 1.3, 83, [67, 71, 74, 79]],
    ];
    for (const [dt, d, top, harm] of lead) {
      brass(b, t + dt, top + k, d, 1, 0.3);
      for (const m of harm) brass(b, t + dt, m + k, d, 0.62, 0.3);
    }
    timpani(b, t + 0.3, 43 + k, 0, 1, 0.2);
    timpani(b, t + 1.13, 38 + k, 0, 0.9, 0.2);
    for (const dt of [1.36, 1.41, 1.46]) timpani(b, t + dt, 43 + k, 0, 0.5, 0.1);
    timpani(b, t + 1.5, 43 + k, 0, 1, 0.3);
    crash(b, t + 0.3, 0, 0, 0.5, 0.3);
    crash(b, t + 1.5, 0, 0, 0.9, 0.4);
    pad(b, t + 1.5, [55 + k, 62 + k, 67 + k, 71 + k], 1.3, 0.8, 0.5);
    tone(b, t + 1.5, { type: 'triangle', f: mtof(43 + k), a: 0.02, h: 0.9, d: 0.6, v: 0.12 });
    [91, 95, 98, 103].forEach((m, i) =>
      bell(b, t + 1.5 + i * 0.06, m + k, { v: 0.05, d: 1.2, ratio: 3.5, index: 1.2, send: 0.5, pan: (i - 1.5) * 0.3 }),
    );
    sparkle(b, t + 1.6, { n: 10, span: 1.2, lo: 96, hi: 108, v: 0.025, send: 0.5 });
    return 3.3;
  },
  defeat: ({ b, t, p }) => {
    const k = st(p);
    // [time, duration, note] — A minor, falling
    const mel: Array<[number, number, number]> = [
      [0, 0.55, 76],
      [0.6, 0.55, 74],
      [1.2, 0.38, 72],
      [1.6, 0.38, 71],
      [2.0, 1.3, 69],
    ];
    for (const [dt, d, m] of mel) {
      flute(b, t + dt, m + k, d, 0.75, 0.4);
      stringsLong(b, t + dt, m - 12 + k, d, 0.8, 0.4);
    }
    const chords: Array<[number, number, number[], number]> = [
      [0, 1.2, [57, 60, 64], 45],
      [1.2, 0.4, [57, 62, 65], 38],
      [1.6, 0.4, [56, 59, 64], 40],
      [2.0, 1.4, [57, 60, 64], 33],
    ];
    for (const [dt, d, ms, bs] of chords) {
      pad(b, t + dt, ms.map((m) => m + k), d, 0.8, 0.4);
      tone(b, t + dt, { type: 'triangle', f: mtof(bs + k), a: 0.03, h: d * 0.6, d: d * 0.6, v: 0.12 });
    }
    tubular(b, t + 2.0, 57 + k, 0, 0.6, 0.4);
    return 3.6;
  },

  // ============================================================================ summon
  summonCharge: ({ b, t, p }) => {
    const k = st(p);
    fm(b, t, { f: 220 * p, to: 880 * p, glide: 2.0, ratio: 2, index: 1.5, idec: 3, iend: 1, a: 1.7, h: 0.15, d: 0.25, v: 0.08, send: 0.4, vib: 15, vibRate: 7 });
    fm(b, t, { f: 222 * p, to: 888 * p, glide: 2.0, ratio: 3.01, index: 1, idec: 3, iend: 1, a: 1.7, h: 0.15, d: 0.25, v: 0.06, send: 0.4, pan: 0.3 });
    noise(b, t, { flt: 'bandpass', ff: 400, fto: 5000, fglide: 2.0, fq: 3, a: 1.8, d: 0.2, v: 0.3, send: 0.3 });
    tone(b, t, { f: 55, to: 110, glide: 2, a: 1.8, d: 0.2, v: 0.25 });
    const notes = [72, 74, 76, 79, 81, 84, 86, 88, 91, 93, 96, 98, 100, 103, 105];
    let tt = 0;
    let iv = 0.24;
    for (let i = 0; i < notes.length && tt < 1.9; i++) {
      bell(b, t + tt, notes[i] + k, { v: 0.03 + i * 0.003, d: 0.4, ratio: 3, index: 1, send: 0.4, pan: i % 2 ? 0.35 : -0.35 });
      tt += iv;
      iv *= 0.9;
    }
    return 2.15;
  },
  summonBurst: ({ b, t, p }) => {
    const k = st(p);
    noise(b, t, { flt: 'highpass', ff: 2000, a: 0.001, d: 0.15, v: 0.5 });
    thump(b, t, 120, 35, 0.7, 0.6, 0.35);
    [84, 88, 91, 96].forEach((m, i) =>
      bell(b, t + i * 0.015, m + k, { v: 0.06, d: 1.3, ratio: 3.5, index: 1.5, send: 0.5, pan: (i - 1.5) * 0.3 }),
    );
    sparkle(b, t + 0.05, { n: 14, span: 1.0, lo: 91, hi: 108, v: 0.035, send: 0.5 });
    noise(b, t, { flt: 'highpass', ff: 5000, a: 0.01, d: 1.2, v: 0.1, send: 0.5 });
    return 1.6;
  },
  reveal: ({ b, t, p }) => {
    const k = st(p);
    whoosh(b, t, { f1: 1000 * p, f2: 5000 * p, dur: 0.12, v: 0.35, q: 1.5, peak: 0.6 });
    bell(b, t + 0.08, 88 + k, { v: 0.07, d: 0.5, ratio: 4, index: 1, send: 0.4 });
    bell(b, t + 0.12, 95 + k, { v: 0.06, d: 0.6, ratio: 4, index: 1, send: 0.4, pan: 0.3 });
    noise(b, t + 0.08, { flt: 'highpass', ff: 6000, a: 0.05, d: 0.35, v: 0.06, send: 0.4 });
    return 0.7;
  },
  revealSSR: ({ b, t, p }) => {
    const k = st(p);
    thump(b, t, 100, 30, 0.9, 0.6, 0.4);
    noise(b, t, { flt: 'highpass', ff: 1800, a: 0.001, d: 0.12, v: 0.4 });
    pad(b, t, [48 + k, 55 + k, 60 + k, 64 + k, 67 + k, 74 + k], 1.6, 1, 0.5);
    choir(b, t + 0.05, [72 + k, 76 + k, 79 + k, 83 + k], 1.4, 0.9, 0.6);
    for (const m of [60, 64, 67, 72]) brass(b, t, m + k, 0.9, 0.7, 0.4);
    [84, 88, 91, 95, 96, 100, 103].forEach((m, i) =>
      bell(b, t + 0.1 + i * 0.06, m + k, { v: 0.05, d: 1.4, ratio: 3.5, index: 1.3, send: 0.55, pan: i % 2 ? 0.4 : -0.4 }),
    );
    sparkle(b, t + 0.3, { n: 16, span: 1.8, lo: 96, hi: 108, v: 0.028, send: 0.6 });
    noise(b, t + 0.05, { flt: 'highpass', ff: 6000, a: 0.4, h: 0.4, d: 1.4, v: 0.08, send: 0.6 });
    crash(b, t, 0, 0, 0.8, 0.5);
    return 2.7;
  },
};

export const SFX_NAMES = Object.keys(SFX) as SfxName[];

/** Per-sound loudness trim (linear), balanced against the music with scripts/audio-check.mjs. */
const LEVEL: Partial<Record<SfxName, number>> = {
  tap: 1.7,
  tab: 1.5,
  confirm: 1.4,
  back: 1.4,
  coin: 1.7,
  reward: 1.5,
  turnStart: 1.8,
  ultReady: 1.7,
  ice: 1.6,
  arrow: 1.4,
  heal: 1.6,
  shield: 1.6,
  buff: 1.6,
  magicHit: 1.4,
  magicCast: 1.3,
  reveal: 1.6,
  stun: 1.5,
  error: 1.2,
  debuff: 1.2,
};

/** Random pitch variation for frequently repeated sounds. */
const JITTER: Partial<Record<SfxName, number>> = {
  swing: 0.05,
  slash: 0.04,
  hit: 0.06,
  heavyHit: 0.04,
  crit: 0.03,
  arrow: 0.05,
  magicHit: 0.03,
  fire: 0.03,
  ice: 0.03,
  tap: 0.012,
  tab: 0.02,
  coin: 0.015,
};

/**
 * Synthesize one SFX into `dest` starting at context time `t` (any BaseAudioContext).
 * `verb` is an optional reverb send input. Returns the duration in seconds.
 */
export function playSfx(
  ctx: BaseAudioContext,
  dest: AudioNode,
  t: number,
  name: SfxName,
  opts?: SfxOptions,
  verb?: AudioNode | null,
): number {
  const def = SFX[name];
  if (!def) return 0;
  const j = JITTER[name] ?? 0;
  const p = clamp(opts?.pitch ?? 1, 0.25, 4) * (1 + (Math.random() * 2 - 1) * j);
  return def({ ctx, b: { ctx, out: dest, verb: verb ?? null }, t, p });
}

interface Voice {
  name: SfxName;
  out: GainNode;
  verb: GainNode;
  srcs: AudioScheduledSourceNode[];
  start: number;
  end: number;
}

const MAX_VOICES = 24;
const MAX_SAME = 4;
const DEDUPE_WINDOW = 0.03;

/** Live SFX player with a voice cap: oldest voices are stolen (quick fade + early stop). */
export class SfxPlayer {
  private voices: Voice[] = [];

  constructor(
    private readonly ctx: BaseAudioContext,
    private readonly dry: AudioNode,
    private readonly wet: AudioNode,
  ) {}

  get activeVoices(): number {
    return this.voices.length;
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
    // identical trigger in the same instant: skip (avoids phasey double-loud stacks)
    if (this.voices.some((v) => v.name === name && Math.abs(v.start - t) < DEDUPE_WINDOW)) return;
    const same = this.voices.filter((v) => v.name === name);
    if (same.length >= MAX_SAME) this.kill(same[0], now);
    while (this.voices.length >= MAX_VOICES) this.kill(this.voices[0], now);

    const vol = clamp(opts?.volume ?? 1, 0, 2) * (LEVEL[name] ?? 1);
    if (vol <= 0) return;
    const out = gainNode(ctx, vol);
    const verb = gainNode(ctx, vol);
    out.connect(this.dry);
    verb.connect(this.wet);
    const srcs: AudioScheduledSourceNode[] = [];
    setSourceSink(srcs);
    let dur = 1;
    try {
      dur = playSfx(ctx, out, t, name, opts, verb);
    } finally {
      setSourceSink(null);
    }
    this.voices.push({ name, out, verb, srcs, start: t, end: t + dur + 1 });
  }

  private release(v: Voice): void {
    try {
      v.out.disconnect();
      v.verb.disconnect();
    } catch {
      /* ignore */
    }
  }

  private kill(v: Voice, now: number): void {
    const i = this.voices.indexOf(v);
    if (i >= 0) this.voices.splice(i, 1);
    for (const g of [v.out, v.verb]) {
      g.gain.cancelScheduledValues(now);
      g.gain.setTargetAtTime(0, now, 0.012);
    }
    for (const s of v.srcs) {
      try {
        s.stop(now + 0.08);
      } catch {
        /* already stopped */
      }
    }
    if (typeof setTimeout === 'function') setTimeout(() => this.release(v), 250);
  }
}
