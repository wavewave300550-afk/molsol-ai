/**
 * Procedural sample bank: plucked strings (Karplus-Strong), mallets / bells (additive), drums
 * (membrane models) and cymbals (inharmonic square banks + noise), computed in plain JS into
 * mono AudioBuffers the first time they are needed. No audio files are involved.
 *
 * Why: a sampled note costs 2-3 nodes (buffer source + gain) instead of 5-12 oscillator /
 * filter nodes, so dense harp arpeggios and drum patterns stay cheap on iPhone, and the models
 * (KS strings, modal drums) sound far more natural than oscillator stacks.
 *
 * Memory: each buffer is generated lazily and cached per context. Low drums / timpani are stored
 * at half sample rate. A typical track touches ~25 buffers (~4-6 MB); everything ever generated
 * is bounded by the zone lists below (~14 MB worst case).
 * Cost: every generator stays well under ~10 ms of main-thread time per buffer; `prewarm`
 * spreads generation over idle macrotasks.
 */
import { mtof } from './synth';

// ---------------------------------------------------------------------------------------------
// tiny DSP toolkit

interface Coefs {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

function coefs(type: 'lp' | 'hp' | 'bp' | 'peak', f: number, q: number, sr: number, gainDb = 0): Coefs {
  const w = (2 * Math.PI * Math.min(f, sr * 0.45)) / sr;
  const cs = Math.cos(w);
  const al = Math.sin(w) / (2 * q);
  let b0: number;
  let b1: number;
  let b2: number;
  let a0: number;
  let a1: number;
  let a2: number;
  if (type === 'lp') {
    b0 = (1 - cs) / 2;
    b1 = 1 - cs;
    b2 = b0;
    a0 = 1 + al;
    a1 = -2 * cs;
    a2 = 1 - al;
  } else if (type === 'hp') {
    b0 = (1 + cs) / 2;
    b1 = -(1 + cs);
    b2 = b0;
    a0 = 1 + al;
    a1 = -2 * cs;
    a2 = 1 - al;
  } else if (type === 'bp') {
    b0 = al;
    b1 = 0;
    b2 = -al;
    a0 = 1 + al;
    a1 = -2 * cs;
    a2 = 1 - al;
  } else {
    const A = Math.pow(10, gainDb / 40);
    b0 = 1 + al * A;
    b1 = -2 * cs;
    b2 = 1 - al * A;
    a0 = 1 + al / A;
    a1 = -2 * cs;
    a2 = 1 - al / A;
  }
  return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: a1 / a0, a2: a2 / a0 };
}

function filt(d: Float32Array, c: Coefs): void {
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let i = 0; i < d.length; i++) {
    const x = d[i];
    const y = c.b0 * x + c.b1 * x1 + c.b2 * x2 - c.a1 * y1 - c.a2 * y2;
    x2 = x1;
    x1 = x;
    y2 = y1;
    y1 = y;
    d[i] = y;
  }
}

function normalize(d: Float32Array, peak = 0.9): void {
  let m = 0;
  for (let i = 0; i < d.length; i++) m = Math.max(m, Math.abs(d[i]));
  if (m > 0) {
    const s = peak / m;
    for (let i = 0; i < d.length; i++) d[i] *= s;
  }
}

/** short linear fade in / out to avoid clicks */
function fades(d: Float32Array, sr: number, inMs: number, outFrac = 0.12): void {
  const a = Math.max(1, Math.floor((sr * inMs) / 1000));
  for (let i = 0; i < a && i < d.length; i++) d[i] *= i / a;
  const o = Math.max(1, Math.floor(d.length * outFrac));
  for (let i = 0; i < o; i++) d[d.length - 1 - i] *= i / o;
}

/**
 * Seeded PRNG (mulberry32), reseeded per buffer key in `generate`: every generated sample is
 * identical across runs and devices, so the calibrated instrument levels hold exactly.
 */
let seed = 0x9e3779b9;
function rand(): number {
  seed = (seed + 0x6d2b79f5) | 0;
  let x = seed;
  x = Math.imul(x ^ (x >>> 15), x | 1);
  x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
  return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
}
function reseed(key: string): void {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  seed = h | 0;
}
const white = (): number => rand() * 2 - 1;

// ---------------------------------------------------------------------------------------------
// generators

/** Karplus-Strong plucked string with exact tuning (returns the real fundamental). */
function ks(sr: number, f: number, o: { t60: number; bright: number; pos: number; len: number; stretch: number }): { data: Float32Array; hz: number } {
  const s = o.stretch;
  // phase delay of the 2-tap loop filter (s + (1-s) z^-1) at w
  const pd = (w: number): number => Math.atan2((1 - s) * Math.sin(w), s + (1 - s) * Math.cos(w)) / w;
  let N = Math.max(4, Math.round(sr / f - (1 - s)));
  let hz = sr / (N + (1 - s));
  for (let k = 0; k < 3; k++) hz = sr / (N + pd((2 * Math.PI * hz) / sr));
  // if rounding left us far off, step N (keeps playbackRate close to 1)
  if (Math.abs(Math.log2(hz / f)) > 0.04) {
    N = Math.max(4, Math.round(sr / f - pd((2 * Math.PI * f) / sr)));
    hz = sr / (N + pd((2 * Math.PI * f) / sr));
  }
  const w0 = (2 * Math.PI * hz) / sr;
  const loss = Math.sqrt(s * s + (1 - s) * (1 - s) + 2 * s * (1 - s) * Math.cos(w0));
  const g = Math.min(0.99995, Math.pow(0.001, 1 / (hz * o.t60)) / loss);
  const line = new Float32Array(N);
  let lp = 0;
  let mean = 0;
  for (let i = 0; i < N; i++) {
    lp += o.bright * (white() - lp);
    line[i] = lp;
    mean += lp;
  }
  mean /= N;
  const P = Math.max(1, Math.round(N * o.pos));
  const ex = new Float32Array(N);
  for (let i = 0; i < N; i++) ex[i] = line[i] - mean - (line[(i - P + N) % N] - mean);
  normalize(ex, 1);
  const n = Math.floor(o.len * sr);
  const d = new Float32Array(n);
  let idx = 0;
  let last = 0;
  for (let i = 0; i < n; i++) {
    const cur = ex[idx];
    ex[idx] = g * (s * cur + (1 - s) * last);
    last = cur;
    if (++idx === N) idx = 0;
    d[i] = cur;
  }
  return { data: d, hz };
}

type Partial = readonly [ratio: number, amp: number, t60: number];

/** Additive inharmonic partials (bells, mallets). Optional detuned twins add slow beating. */
function additive(sr: number, f: number, parts: readonly Partial[], len: number, o: { attackMs?: number; twin?: number; click?: number; clickLp?: number } = {}): Float32Array {
  const n = Math.floor(len * sr);
  const d = new Float32Array(n);
  for (const [ratio, amp, t60] of parts) {
    const freqs = o.twin ? [ratio * (1 - o.twin), ratio * (1 + o.twin)] : [ratio];
    for (const r of freqs) {
      const fr = f * r;
      if (fr > sr * 0.45) continue;
      const w = (2 * Math.PI * fr) / sr;
      const c = Math.cos(w);
      const sn = Math.sin(w);
      let x = Math.cos(rand() * 6.28);
      let y = Math.sqrt(1 - x * x);
      let a = amp / freqs.length;
      const k = Math.exp(-6.9078 / (t60 * sr));
      const end = Math.min(n, Math.floor(t60 * 1.2 * sr));
      for (let i = 0; i < end; i++) {
        const nx = x * c - y * sn;
        y = x * sn + y * c;
        x = nx;
        d[i] += a * y;
        a *= k;
      }
    }
  }
  if (o.click) {
    const cl = Math.floor(sr * 0.004);
    let lp = 0;
    const kk = o.clickLp ?? 0.3;
    for (let i = 0; i < cl && i < n; i++) {
      lp += kk * (white() - lp);
      d[i] += lp * o.click * (1 - i / cl);
    }
  }
  fades(d, sr, o.attackMs ?? 0.6, 0.08);
  normalize(d, 0.9);
  return d;
}

interface Mode {
  r: number;
  a: number;
  t60: number;
}

/** Membrane (drum) model: gliding fundamental + modes, filtered noise "slap", optional drive. */
function membrane(
  sr: number,
  o: { f0: number; f1: number; tau: number; modes: Mode[]; len: number; slap: number; slapLp: number; slapDecay: number; drive?: number; noiseBody?: number },
): Float32Array {
  const n = Math.floor(o.len * sr);
  const d = new Float32Array(n);
  let ph = 0;
  const ks = o.modes.map((m) => Math.exp(-6.9078 / (m.t60 * sr)));
  const env = o.modes.map((m) => m.a);
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const f = o.f1 + (o.f0 - o.f1) * Math.exp(-t / o.tau);
    ph += (2 * Math.PI * f) / sr;
    let s = 0;
    for (let m = 0; m < o.modes.length; m++) {
      s += env[m] * Math.sin(ph * o.modes[m].r);
      env[m] *= ks[m];
    }
    d[i] = s;
  }
  // slap / stick noise
  const sl = Math.floor(sr * o.slapDecay * 4);
  const kd = Math.exp(-1 / (o.slapDecay * sr));
  let a = o.slap;
  let lp = 0;
  const c = 1 - Math.exp((-2 * Math.PI * o.slapLp) / sr);
  for (let i = 0; i < sl && i < n; i++) {
    lp += c * (white() - lp);
    d[i] += lp * a;
    a *= kd;
  }
  if (o.noiseBody) {
    // low "skin" rumble that follows the body decay
    let l2 = 0;
    let e = o.noiseBody;
    const k2 = Math.exp(-6.9078 / (o.modes[0].t60 * 0.6 * sr));
    const c2 = 1 - Math.exp((-2 * Math.PI * o.f1 * 2.5) / sr);
    for (let i = 0; i < n; i++) {
      l2 += c2 * (white() - l2);
      d[i] += l2 * e;
      e *= k2;
    }
  }
  if (o.drive) {
    const k = o.drive;
    const nt = Math.tanh(k);
    let m = 0;
    for (let i = 0; i < n; i++) m = Math.max(m, Math.abs(d[i]));
    for (let i = 0; i < n; i++) d[i] = Math.tanh((d[i] / (m || 1)) * k) / nt;
  }
  fades(d, sr, 0.3, 0.1);
  normalize(d, 0.92);
  return d;
}

/** Inharmonic square-wave bank + noise through highpass (hats / cymbals / jingles). */
function metal(
  sr: number,
  o: { freqs: number[]; len: number; hp: number; t60: number; noise: number; bright: number; darken?: number; attack?: number; lp?: number },
): Float32Array {
  const n = Math.floor(o.len * sr);
  const d = new Float32Array(n);
  const ph = o.freqs.map(() => rand());
  const inc = o.freqs.map((f) => f / sr);
  const k = Math.exp(-6.9078 / (o.t60 * sr));
  let e = 1;
  const att = Math.max(1, Math.floor((o.attack ?? 0.0005) * sr));
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let j = 0; j < ph.length; j++) {
      ph[j] += inc[j];
      if (ph[j] >= 1) ph[j] -= 1;
      s += ph[j] < 0.5 ? 1 : -1;
    }
    const a = i < att ? i / att : 1;
    d[i] = (s / ph.length + white() * o.noise) * e * a;
    e *= k;
  }
  filt(d, coefs('hp', o.hp, 0.7, sr));
  filt(d, coefs('hp', o.hp * 0.9, 0.6, sr));
  filt(d, coefs('peak', Math.min(o.bright, sr * 0.4), 0.8, sr, 5));
  if (o.lp) filt(d, coefs('lp', o.lp, 0.6, sr));
  if (o.darken) {
    // progressively darker tail (time-varying one-pole)
    let lp = 0;
    for (let i = 0; i < n; i++) {
      const fr = i / n;
      const c = 1 - o.darken * fr;
      lp += c * (d[i] - lp);
      d[i] = lp;
    }
  }
  fades(d, sr, 0.2, 0.15);
  normalize(d, 0.9);
  return d;
}

/** Band-passed grainy noise (shaker / brush / swish one-shots). */
function grains(sr: number, o: { len: number; f: number; q: number; attack: number; decay: number; grain: number }): Float32Array {
  const n = Math.floor(o.len * sr);
  const d = new Float32Array(n);
  const ka = Math.max(1, Math.floor(o.attack * sr));
  const kd = Math.exp(-1 / (o.decay * sr));
  let e = 1;
  let gr = 1;
  for (let i = 0; i < n; i++) {
    if (rand() < o.grain) gr = 0.35 + rand() * 0.65;
    const a = i < ka ? i / ka : (e *= kd);
    d[i] = white() * a * gr;
  }
  filt(d, coefs('bp', o.f, o.q, sr));
  filt(d, coefs('hp', o.f * 0.5, 0.7, sr));
  fades(d, sr, 0.2, 0.1);
  normalize(d, 0.9);
  return d;
}

// ---------------------------------------------------------------------------------------------
// instrument definitions

interface PitchedDef {
  zones: number[];
  /** storage rate: true = half, 'mid' = two thirds (content lowpassed below ~13 kHz) */
  half?: boolean | 'mid';
  gen(sr: number, m: number): { data: Float32Array; hz: number };
}

const lg = (f: number, ref: number): number => Math.log2(f / ref);

const PITCHED = {
  /** concert harp: soft finger pluck, long low strings */
  harp: {
    zones: [33, 38, 43, 48, 53, 58, 63, 68, 73, 78, 83, 88, 93],
    gen: (sr, m) => {
      const f = mtof(m);
      const t60 = Math.min(5.5, Math.max(1.1, 5.2 - 1.15 * lg(f, 55)));
      const r = ks(sr, f, {
        t60,
        bright: Math.min(0.75, 0.28 + 0.08 * lg(f, 55)),
        pos: 0.27,
        len: Math.min(3.6, t60 * 0.7),
        stretch: Math.min(0.88, 0.5 + 0.09 * Math.max(0, lg(f, 220))),
      });
      filt(r.data, coefs('lp', Math.min(9000, f * 14), 0.6, sr));
      filt(r.data, coefs('hp', 40, 0.7, sr));
      fades(r.data, sr, 1.2, 0.25);
      normalize(r.data, 0.9);
      return r;
    },
  },
  /** pizzicato strings: darker, short, with a woody body resonance */
  pizz: {
    zones: [28, 34, 40, 46, 52, 58, 64, 70, 76, 82, 88],
    gen: (sr, m) => {
      const f = mtof(m);
      const t60 = Math.max(0.28, 0.9 - 0.14 * lg(f, 55));
      const r = ks(sr, f, { t60, bright: 0.22, pos: 0.18, len: Math.min(1.1, t60 * 1.1), stretch: Math.min(0.85, 0.5 + 0.08 * Math.max(0, lg(f, 220))) });
      const body = r.data.slice();
      filt(body, coefs('bp', 380, 1.4, sr));
      for (let i = 0; i < r.data.length; i++) r.data[i] = r.data[i] * 0.8 + body[i] * 1.4;
      filt(r.data, coefs('lp', Math.min(6000, f * 9), 0.6, sr));
      fades(r.data, sr, 1.8, 0.3);
      normalize(r.data, 0.9);
      return r;
    },
  },
  /** celesta / music-box: warm fundamental with a quick bright "ping" */
  celesta: {
    zones: [60, 67, 74, 81, 88, 95, 102],
    gen: (sr, m) => {
      const f = mtof(m);
      const t = Math.max(0.7, 2.2 - 0.35 * lg(f, 262));
      const data = additive(
        sr,
        f,
        [
          [1, 1, t],
          [2, 0.12, t * 0.35],
          [3.01, 0.06, t * 0.2],
          [4.02, 0.22, t * 0.12],
          [6.8, 0.05, t * 0.06],
        ],
        Math.min(2.2, t * 0.9),
        { click: 0.08, clickLp: 0.5, twin: 0.0007 },
      );
      return { data, hz: f };
    },
  },
  /** glockenspiel: glassy metal bars */
  glock: {
    zones: [72, 79, 86, 93, 100],
    gen: (sr, m) => {
      const f = mtof(m);
      const data = additive(
        sr,
        f,
        [
          [1, 1, 2.2],
          [2.76, 0.32, 0.9],
          [5.4, 0.18, 0.4],
          [8.93, 0.1, 0.18],
        ],
        2.0,
        { click: 0.12, clickLp: 0.7 },
      );
      return { data, hz: f };
    },
  },
  /** music box comb */
  musicbox: {
    zones: [72, 79, 86, 93, 100],
    gen: (sr, m) => {
      const f = mtof(m);
      const data = additive(
        sr,
        f,
        [
          [1, 1, 1.6],
          [2.0, 0.08, 0.5],
          [3.0, 0.1, 0.4],
          [5.93, 0.14, 0.2],
          [9.7, 0.06, 0.09],
        ],
        1.6,
        { click: 0.25, clickLp: 0.8, twin: 0.0012 },
      );
      return { data, hz: f };
    },
  },
  /** tubular / temple bell */
  bell: {
    zones: [36, 43, 50, 57, 64, 71, 78],
    half: 'mid',
    gen: (sr, m) => {
      const f = mtof(m);
      const data = additive(
        sr,
        f,
        [
          [0.5, 0.35, 5],
          [1, 1, 4],
          [1.19, 0.45, 3],
          [1.5, 0.28, 2.6],
          [2.0, 0.42, 2.2],
          [2.52, 0.2, 1.5],
          [3.01, 0.16, 1.1],
          [4.07, 0.1, 0.7],
          [5.2, 0.06, 0.4],
        ],
        4.2,
        { click: 0.05, twin: 0.0015, attackMs: 1 },
      );
      return { data, hz: f };
    },
  },
  /** crystal / ice tine: very glassy inharmonic */
  crystal: {
    zones: [79, 86, 93, 100, 107],
    gen: (sr, m) => {
      const f = mtof(m);
      const data = additive(
        sr,
        f,
        [
          [1, 1, 1.3],
          [2.32, 0.5, 0.8],
          [4.25, 0.35, 0.45],
          [6.63, 0.22, 0.25],
          [9.38, 0.12, 0.12],
        ],
        1.3,
        { click: 0.2, clickLp: 0.9, twin: 0.002 },
      );
      return { data, hz: f };
    },
  },
  /** timpani tuned to the note (stored at half rate) */
  timpani: {
    zones: [33, 37, 41, 45, 49, 53],
    half: true,
    gen: (sr, m) => {
      const f = mtof(m);
      const data = membrane(sr, {
        f0: f * 1.03,
        f1: f,
        tau: 0.06,
        modes: [
          { r: 1, a: 1, t60: 2.4 },
          { r: 1.5, a: 0.5, t60: 1.6 },
          { r: 1.98, a: 0.32, t60: 1.2 },
          { r: 2.44, a: 0.18, t60: 0.8 },
          { r: 2.9, a: 0.1, t60: 0.5 },
        ],
        len: 2.6,
        slap: 0.5,
        slapLp: 700,
        slapDecay: 0.012,
        noiseBody: 0.12,
      });
      return { data, hz: f };
    },
  },
} satisfies Record<string, PitchedDef>;

export type PitchedName = keyof typeof PITCHED;

const UNPITCHED = {
  taiko: {
    half: true,
    gen: (sr: number) =>
      membrane(sr, {
        f0: 150,
        f1: 64,
        tau: 0.03,
        modes: [
          { r: 1, a: 1, t60: 1.1 },
          { r: 1.59, a: 0.35, t60: 0.6 },
          { r: 2.14, a: 0.18, t60: 0.35 },
          { r: 2.65, a: 0.1, t60: 0.25 },
        ],
        len: 1.5,
        slap: 0.9,
        slapLp: 1500,
        slapDecay: 0.012,
        noiseBody: 0.2,
        drive: 1.6,
      }),
  },
  taikoHi: {
    half: false,
    gen: (sr: number) =>
      membrane(sr, {
        f0: 380,
        f1: 250,
        tau: 0.012,
        modes: [
          { r: 1, a: 1, t60: 0.22 },
          { r: 1.6, a: 0.4, t60: 0.12 },
          { r: 2.3, a: 0.2, t60: 0.07 },
        ],
        len: 0.35,
        slap: 1.4,
        slapLp: 4000,
        slapDecay: 0.006,
        drive: 1.4,
      }),
  },
  kick: {
    half: true,
    gen: (sr: number) =>
      membrane(sr, {
        f0: 115,
        f1: 47,
        tau: 0.035,
        modes: [
          { r: 1, a: 1, t60: 0.7 },
          { r: 1.6, a: 0.15, t60: 0.2 },
        ],
        len: 0.8,
        slap: 0.7,
        slapLp: 2500,
        slapDecay: 0.004,
        drive: 1.3,
      }),
  },
  snare: {
    half: false,
    gen: (sr: number) => {
      const body = membrane(sr, {
        f0: 260,
        f1: 185,
        tau: 0.01,
        modes: [
          { r: 1, a: 1, t60: 0.16 },
          { r: 1.72, a: 0.5, t60: 0.1 },
        ],
        len: 0.45,
        slap: 0.3,
        slapLp: 5000,
        slapDecay: 0.003,
      });
      const wires = grains(sr, { len: 0.45, f: 4200, q: 0.5, attack: 0.001, decay: 0.07, grain: 0.3 });
      for (let i = 0; i < body.length; i++) body[i] = body[i] * 0.55 + wires[i] * 0.75;
      normalize(body, 0.9);
      return body;
    },
  },
  tomHi: { half: true, gen: (sr: number) => tom(sr, 210) },
  tomMid: { half: true, gen: (sr: number) => tom(sr, 150) },
  tomLo: { half: true, gen: (sr: number) => tom(sr, 98) },
  hat: {
    half: false,
    gen: (sr: number) => metal(sr, { freqs: [205.3, 304.4, 369.6, 522.7, 540, 800].map((f) => f * 1.7), len: 0.09, hp: 7000, t60: 0.06, noise: 0.5, bright: 10000 }),
  },
  openHat: {
    half: false,
    gen: (sr: number) => metal(sr, { freqs: [205.3, 304.4, 369.6, 522.7, 540, 800].map((f) => f * 1.7), len: 0.5, hp: 6500, t60: 0.42, noise: 0.5, bright: 9500, darken: 0.5 }),
  },
  crash: {
    half: 'mid',
    gen: (sr: number) =>
      metal(sr, {
        freqs: [331, 419, 557, 683, 811, 997, 1193, 1531, 1873, 2311, 2953, 3617],
        len: 3.0,
        hp: 2600,
        t60: 2.6,
        noise: 0.9,
        bright: 7500,
        darken: 0.75,
        attack: 0.001,
        lp: 13000,
      }),
  },
  /** reverse cymbal: the crash, reversed (ends at its loudest point) */
  revCrash: {
    half: 'mid',
    gen: (sr: number) => {
      const c = metal(sr, {
        freqs: [331, 419, 557, 683, 811, 997, 1193, 1531, 1873, 2311, 2953, 3617],
        len: 2.4,
        hp: 2200,
        t60: 2.4,
        noise: 1,
        bright: 7000,
        darken: 0.6,
        lp: 12000,
      });
      c.reverse();
      const o = Math.floor(sr * 0.012);
      for (let i = 0; i < o; i++) c[c.length - 1 - i] *= i / o;
      return c;
    },
  },
  shaker: { half: false, gen: (sr: number) => grains(sr, { len: 0.16, f: 6500, q: 0.9, attack: 0.012, decay: 0.035, grain: 0.15 }) },
  tamb: {
    half: false,
    gen: (sr: number) => {
      const j = metal(sr, { freqs: [5870, 6950, 7730, 8890, 10150], len: 0.32, hp: 5000, t60: 0.22, noise: 0.35, bright: 9000 });
      return j;
    },
  },
  triangle: {
    half: false,
    gen: (sr: number) =>
      additive(
        sr,
        1840,
        [
          [1, 0.6, 3.2],
          [2.01, 0.4, 2.6],
          [3.02, 0.35, 2.1],
          [4.04, 0.25, 1.6],
          [5.3, 0.15, 1.1],
        ],
        2.8,
        { click: 0.2, clickLp: 0.9, twin: 0.001 },
      ),
  },
  wood: {
    half: false,
    gen: (sr: number) =>
      additive(
        sr,
        1180,
        [
          [1, 1, 0.07],
          [2.31, 0.5, 0.035],
          [3.9, 0.25, 0.02],
        ],
        0.12,
        { click: 0.5, clickLp: 0.6 },
      ),
  },
  /** big low tam-tam / gong (half rate) */
  gong: {
    half: true,
    gen: (sr: number) =>
      additive(
        sr,
        82,
        [
          [1, 0.8, 5],
          [1.42, 0.6, 4.5],
          [1.98, 0.55, 4],
          [2.37, 0.45, 3.5],
          [2.95, 0.4, 3],
          [3.61, 0.32, 2.5],
          [4.33, 0.26, 2],
          [5.1, 0.2, 1.6],
          [6.2, 0.15, 1.2],
          [7.7, 0.1, 0.9],
        ],
        4.5,
        { twin: 0.003, attackMs: 25, click: 0.3, clickLp: 0.2 },
      ),
  },
  /** cinematic low "boom" (sub drop + body) for impacts and trailer hits */
  boom: {
    half: true,
    gen: (sr: number) =>
      membrane(sr, {
        f0: 95,
        f1: 31,
        tau: 0.12,
        modes: [
          { r: 1, a: 1, t60: 2.0 },
          { r: 2.02, a: 0.12, t60: 0.5 },
        ],
        len: 2.2,
        slap: 0.6,
        slapLp: 900,
        slapDecay: 0.02,
        noiseBody: 0.25,
        drive: 1.8,
      }),
  },
} satisfies Record<string, { half: boolean | 'mid'; gen(sr: number): Float32Array }>;

function tom(sr: number, f: number): Float32Array {
  return membrane(sr, {
    f0: f * 1.45,
    f1: f,
    tau: 0.025,
    modes: [
      { r: 1, a: 1, t60: 0.6 },
      { r: 1.5, a: 0.3, t60: 0.3 },
      { r: 2.1, a: 0.12, t60: 0.15 },
    ],
    len: 0.8,
    slap: 0.6,
    slapLp: 2500,
    slapDecay: 0.006,
    noiseBody: 0.1,
    drive: 1.2,
  });
}

export type DrumName = keyof typeof UNPITCHED;

// ---------------------------------------------------------------------------------------------
// bank

interface Entry {
  buf: AudioBuffer;
  hz: number;
}
const bank = new WeakMap<BaseAudioContext, Map<string, Entry>>();

function store(ctx: BaseAudioContext): Map<string, Entry> {
  let m = bank.get(ctx);
  if (!m) {
    m = new Map();
    bank.set(ctx, m);
  }
  return m;
}

function rateFor(ctx: BaseAudioContext, half?: boolean | 'mid'): number {
  const sr = ctx.sampleRate;
  if (!half) return sr;
  return Math.min(sr, Math.max(22050, Math.round(half === 'mid' ? (sr * 2) / 3 : sr / 2)));
}

function makeBuffer(ctx: BaseAudioContext, data: Float32Array, sr: number): AudioBuffer {
  const buf = ctx.createBuffer(1, Math.max(1, data.length), sr);
  buf.getChannelData(0).set(data);
  return buf;
}

function zoneOf(def: PitchedDef, m: number): number {
  let best = def.zones[0];
  for (const z of def.zones) if (Math.abs(z - m) < Math.abs(best - m)) best = z;
  return best;
}

/** Key of the buffer a pitched note uses (for prewarming). */
export function pitchedKey(inst: PitchedName, m: number): string {
  return `${inst}@${zoneOf(PITCHED[inst], Math.round(m))}`;
}

function generate(ctx: BaseAudioContext, key: string): Entry | null {
  reseed(key);
  const at = key.indexOf('@');
  if (at > 0) {
    const inst = key.slice(0, at) as PitchedName;
    const def: PitchedDef | undefined = PITCHED[inst];
    if (!def) return null;
    const z = parseInt(key.slice(at + 1), 10);
    const sr = rateFor(ctx, def.half);
    const r = def.gen(sr, z);
    return { buf: makeBuffer(ctx, r.data, sr), hz: r.hz };
  }
  const def = (UNPITCHED as Record<string, { half: boolean | 'mid'; gen(sr: number): Float32Array }>)[key];
  if (!def) return null;
  const sr = rateFor(ctx, def.half);
  return { buf: makeBuffer(ctx, def.gen(sr), sr), hz: 0 };
}

function entry(ctx: BaseAudioContext, key: string): Entry | null {
  const m = store(ctx);
  let e = m.get(key);
  if (!e) {
    try {
      e = generate(ctx, key) ?? undefined;
    } catch {
      e = undefined;
    }
    if (!e) return null;
    m.set(key, e);
  }
  return e;
}

/** Unpitched one-shot buffer (drums, cymbals). */
export function drum(ctx: BaseAudioContext, name: DrumName): AudioBuffer | null {
  return entry(ctx, name)?.buf ?? null;
}

/** Buffer + playback rate for a pitched note (midi, fractional allowed). */
export function pitched(ctx: BaseAudioContext, inst: PitchedName, m: number): { buf: AudioBuffer; rate: number } | null {
  const e = entry(ctx, pitchedKey(inst, m));
  if (!e) return null;
  return { buf: e.buf, rate: mtof(m) / e.hz };
}

/** Generate the given buffer keys in small idle chunks (never blocks the main thread for long). */
export function prewarm(ctx: BaseAudioContext, keys: Iterable<string>): void {
  const todo = [...new Set(keys)].filter((k) => !store(ctx).has(k));
  if (!todo.length || typeof setTimeout !== 'function') return;
  const step = (): void => {
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    while (todo.length) {
      entry(ctx, todo.shift() as string);
      const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
      if (t1 - t0 > 8) break;
    }
    if (todo.length) setTimeout(step, 16);
  };
  setTimeout(step, 0);
}

/** How many of `keys` are not generated yet for `ctx`. */
export function missingCount(ctx: BaseAudioContext, keys: Iterable<string>): number {
  const m = store(ctx);
  let n = 0;
  for (const k of keys) if (!m.has(k)) n++;
  return n;
}

/** Total bytes of generated sample data held for `ctx` (for diagnostics). */
export function bankBytes(ctx: BaseAudioContext): number {
  let n = 0;
  for (const e of store(ctx).values()) n += e.buf.length * e.buf.numberOfChannels * 4;
  return n;
}
