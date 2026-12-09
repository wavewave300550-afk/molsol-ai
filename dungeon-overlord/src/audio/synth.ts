// Low-level synthesis helpers for the procedural audio engine.
// Everything takes a BaseAudioContext so the same code runs in a live AudioContext
// and in an OfflineAudioContext (used by the audio tests).

export type NoiseKind = 'white' | 'pink' | 'brown';

export const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

const noiseCache = new WeakMap<BaseAudioContext, Partial<Record<NoiseKind, AudioBuffer>>>();

/** 2 s mono noise buffer, generated once per context and kind. */
export function noiseBuffer(ctx: BaseAudioContext, kind: NoiseKind): AudioBuffer {
  let c = noiseCache.get(ctx);
  if (!c) { c = {}; noiseCache.set(ctx, c); }
  const hit = c[kind];
  if (hit) return hit;
  const len = Math.floor(ctx.sampleRate * 2);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  if (kind === 'white') {
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  } else if (kind === 'pink') {
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759;
      b2 = 0.969 * b2 + w * 0.153852; b3 = 0.8665 * b3 + w * 0.3104856;
      b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
      d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
      b6 = w * 0.115926;
    }
  } else {
    let last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      last = (last + 0.02 * w) / 1.02;
      d[i] = last * 3.5;
    }
  }
  c[kind] = buf;
  return buf;
}

/** Stereo cave impulse response: decaying noise that darkens over time. */
export function caveImpulse(ctx: BaseAudioContext, seconds = 2.5, decay = 2.8): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * seconds);
  const pre = Math.floor(ctx.sampleRate * 0.018);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let y = 0;
    for (let i = 0; i < len; i++) {
      if (i < pre) { d[i] = 0; continue; }
      const t = (i - pre) / (len - pre);
      const x = (Math.random() * 2 - 1) * Math.pow(1 - t, decay);
      const a = 0.85 - 0.7 * t; // one-pole lowpass gets darker as the tail decays
      y += (x - y) * a;
      d[i] = y;
    }
    // a few early reflections off the cave walls
    for (let k = 0; k < 6; k++) {
      const at = pre + Math.floor(ctx.sampleRate * (0.01 + Math.random() * 0.07));
      if (at < len) d[at] += (Math.random() < 0.5 ? -1 : 1) * (0.5 - k * 0.06);
    }
  }
  return buf;
}

const curveCache = new Map<number, Float32Array<ArrayBuffer>>();
export function distCurve(k: number): Float32Array<ArrayBuffer> {
  let c = curveCache.get(k);
  if (!c) {
    const n = 1024;
    c = new Float32Array(new ArrayBuffer(n * 4));
    for (let i = 0; i < n; i++) {
      const x = (i * 2) / n - 1;
      c[i] = ((3 + k) * x * 20 * (Math.PI / 180)) / (Math.PI + k * Math.abs(x));
    }
    curveCache.set(k, c);
  }
  return c;
}

export interface FilterSpec {
  type: BiquadFilterType;
  f: number;
  /** sweep target */
  f2?: number;
  /** sweep time (default: the sound's duration) */
  t2?: number;
  q?: number;
  gain?: number;
}

export interface ToneSpec {
  type?: OscillatorType;
  f: number;
  /** glide target (exponential unless fexp === false) */
  f2?: number;
  /** glide time, default dur */
  ft?: number;
  fexp?: boolean;
  /** frequency breakpoints [timeOffset, freq] (overrides f2) */
  fPts?: [number, number][];
  t: number;
  dur: number;
  a?: number;
  hold?: number;
  g?: number;
  detune?: number;
  /** vibrato [rateHz, depthCents] */
  vib?: [number, number];
  /** tremolo [rateHz, depth 0..1] */
  trem?: [number, number];
  filter?: FilterSpec;
  filter2?: FilterSpec;
  dist?: number;
  rev?: number;
  out?: AudioNode;
}

export interface NoiseSpec {
  kind?: NoiseKind;
  t: number;
  dur: number;
  a?: number;
  hold?: number;
  g?: number;
  rate?: number;
  trem?: [number, number];
  filter?: FilterSpec;
  filter2?: FilterSpec;
  rev?: number;
  out?: AudioNode;
}

const EPS = 0.0001;

/**
 * A Synth writes notes into `out`, with an optional reverb send `rev`.
 * It is cheap to create (no nodes until a note is played).
 */
export class Synth {
  constructor(public ctx: BaseAudioContext, public out: AudioNode, public rev: AudioNode | null) {}

  /** Gain envelope: silence -> peak in `a` -> hold -> exponential release ending at t + dur. */
  env(t: number, a: number, hold: number, dur: number, peak: number, out?: AudioNode): GainNode {
    const g = this.ctx.createGain();
    const end = Math.max(dur, a + hold + 0.02);
    g.gain.setValueAtTime(EPS, t);
    g.gain.linearRampToValueAtTime(Math.max(EPS * 2, peak), t + a);
    if (hold > 0) g.gain.setValueAtTime(Math.max(EPS * 2, peak), t + a + hold);
    g.gain.exponentialRampToValueAtTime(EPS, t + end);
    g.connect(out ?? this.out);
    return g;
  }

  /** Send a node to the reverb at a level. */
  send(node: AudioNode, amount: number): void {
    if (!this.rev || amount <= 0) return;
    const s = this.ctx.createGain();
    s.gain.value = amount;
    node.connect(s);
    s.connect(this.rev);
  }

  filter(spec: FilterSpec, t: number, dur: number): BiquadFilterNode {
    const f = this.ctx.createBiquadFilter();
    f.type = spec.type;
    f.Q.value = spec.q ?? 0.7;
    if (spec.gain !== undefined) f.gain.value = spec.gain;
    const nyq = this.ctx.sampleRate * 0.45;
    f.frequency.setValueAtTime(Math.min(nyq, Math.max(10, spec.f)), t);
    if (spec.f2 !== undefined) {
      f.frequency.exponentialRampToValueAtTime(Math.min(nyq, Math.max(10, spec.f2)), t + Math.max(0.01, spec.t2 ?? dur));
    }
    return f;
  }

  private tremolo(node: AudioNode, t: number, dur: number, trem: [number, number]): AudioNode {
    const g = this.ctx.createGain();
    g.gain.value = 1 - trem[1] / 2;
    const l = this.ctx.createOscillator();
    l.frequency.value = trem[0];
    const lg = this.ctx.createGain();
    lg.gain.value = trem[1] / 2;
    l.connect(lg);
    lg.connect(g.gain);
    l.start(t);
    l.stop(t + dur + 0.05);
    node.connect(g);
    return g;
  }

  tone(s: ToneSpec): void {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = s.type ?? 'sine';
    if (s.fPts && s.fPts.length) {
      o.frequency.setValueAtTime(Math.max(1, s.fPts[0][1]), s.t + s.fPts[0][0]);
      for (let i = 1; i < s.fPts.length; i++) {
        o.frequency.exponentialRampToValueAtTime(Math.max(1, s.fPts[i][1]), s.t + s.fPts[i][0]);
      }
    } else {
      o.frequency.setValueAtTime(Math.max(1, s.f), s.t);
      if (s.f2 !== undefined) {
        const at = s.t + Math.max(0.005, s.ft ?? s.dur);
        if (s.fexp === false) o.frequency.linearRampToValueAtTime(s.f2, at);
        else o.frequency.exponentialRampToValueAtTime(Math.max(1, s.f2), at);
      }
    }
    if (s.detune) o.detune.value = s.detune;
    if (s.vib) {
      const l = ctx.createOscillator();
      l.frequency.value = s.vib[0];
      const lg = ctx.createGain();
      lg.gain.value = s.vib[1];
      l.connect(lg);
      lg.connect(o.detune);
      l.start(s.t);
      l.stop(s.t + s.dur + 0.05);
    }
    let node: AudioNode = o;
    if (s.dist) {
      const ws = ctx.createWaveShaper();
      ws.curve = distCurve(s.dist);
      node.connect(ws);
      node = ws;
    }
    if (s.filter) { const f = this.filter(s.filter, s.t, s.dur); node.connect(f); node = f; }
    if (s.filter2) { const f = this.filter(s.filter2, s.t, s.dur); node.connect(f); node = f; }
    if (s.trem) node = this.tremolo(node, s.t, s.dur, s.trem);
    const g = this.env(s.t, s.a ?? 0.005, s.hold ?? 0, s.dur, s.g ?? 0.2, s.out);
    node.connect(g);
    this.send(g, s.rev ?? 0);
    o.start(s.t);
    o.stop(s.t + s.dur + 0.05);
  }

  noise(s: NoiseSpec): void {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer(ctx, s.kind ?? 'white');
    src.loop = true;
    if (s.rate) src.playbackRate.value = s.rate;
    let node: AudioNode = src;
    if (s.filter) { const f = this.filter(s.filter, s.t, s.dur); node.connect(f); node = f; }
    if (s.filter2) { const f = this.filter(s.filter2, s.t, s.dur); node.connect(f); node = f; }
    if (s.trem) node = this.tremolo(node, s.t, s.dur, s.trem);
    const g = this.env(s.t, s.a ?? 0.005, s.hold ?? 0, s.dur, s.g ?? 0.2, s.out);
    node.connect(g);
    this.send(g, s.rev ?? 0);
    src.start(s.t, Math.random() * 1.5);
    src.stop(s.t + s.dur + 0.05);
  }

  /** Two-operator FM bell / metal. ratio ~3.5 bell, 2.76 metal, 1.41 glassy. */
  fm(f: number, t: number, dur: number, g: number, ratio = 3.5, index = 3, rev = 0, a = 0.002, out?: AudioNode): void {
    const ctx = this.ctx;
    const c = ctx.createOscillator();
    c.frequency.value = f;
    const m = ctx.createOscillator();
    m.frequency.value = f * ratio;
    const mg = ctx.createGain();
    mg.gain.setValueAtTime(f * index, t);
    mg.gain.exponentialRampToValueAtTime(Math.max(1, f * index * 0.04), t + dur);
    m.connect(mg);
    mg.connect(c.frequency);
    const e = this.env(t, a, 0, dur, g, out);
    c.connect(e);
    this.send(e, rev);
    c.start(t); m.start(t);
    c.stop(t + dur + 0.05); m.stop(t + dur + 0.05);
  }

  /** Pitch-dropping sine thump with a short click: kicks, impacts, footfalls. */
  thud(t: number, f0: number, f1: number, dur: number, g: number, rev = 0): void {
    this.tone({ type: 'sine', f: f0, f2: f1, ft: dur * 0.55, t, dur, a: 0.002, g, rev });
    this.noise({ kind: 'white', t, dur: 0.035, a: 0.001, g: g * 0.25, filter: { type: 'lowpass', f: 1400 } });
  }

  // ---------- instruments shared by music and stingers ----------

  /** Choir-like pad: detuned saws through formant bandpasses and a moving lowpass. */
  choir(t: number, dur: number, freqs: number[], g: number, rev = 0.5, bright = 1, attack = 0.9): void {
    const ctx = this.ctx;
    const mix = ctx.createGain();
    mix.gain.value = 0.55 / Math.max(1, freqs.length);
    for (const f of freqs) {
      for (const d of [-9, 8]) {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.value = f;
        o.detune.value = d + (Math.random() - 0.5) * 4;
        o.connect(mix);
        o.start(t);
        o.stop(t + dur + 0.1);
      }
    }
    const a = Math.min(attack, dur * 0.4);
    const e = this.env(t, a, Math.max(0, dur - a - Math.min(1.2, dur * 0.35)), dur, g);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 0.8;
    lp.frequency.setValueAtTime(450 * bright, t);
    lp.frequency.linearRampToValueAtTime(1000 * bright, t + dur * 0.5);
    lp.frequency.linearRampToValueAtTime(550 * bright, t + dur);
    mix.connect(lp);
    lp.connect(e);
    const formants: [number, number, number][] = [[700, 5, 0.9], [1150, 6, 0.6], [2600, 7, 0.18 * bright]];
    for (const [ff, q, lvl] of formants) {
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(ff, t);
      bp.frequency.linearRampToValueAtTime(ff * 0.88, t + dur);
      bp.Q.value = q;
      const lg = ctx.createGain();
      lg.gain.value = lvl;
      mix.connect(bp);
      bp.connect(lg);
      lg.connect(e);
    }
    this.send(e, rev);
  }

  /** War horn: two detuned saws, scooped pitch, vibrato, opening lowpass. */
  horn(t: number, f: number, dur: number, g: number, rev = 0.6): void {
    for (const d of [-7, 6]) {
      this.tone({
        type: 'sawtooth', f: f * 0.93, f2: f, ft: 0.12, t, dur, a: 0.14, hold: Math.max(0, dur - 0.55), g: g * 0.5,
        detune: d, vib: [5, 10], filter: { type: 'lowpass', f: 320, f2: 1500, t2: 0.45, q: 1.6 }, rev,
      });
    }
  }

  /** Brass stab: fast filter-envelope "blat" on detuned saws. */
  brass(t: number, freqs: number[], dur: number, g: number, rev = 0.3): void {
    const ctx = this.ctx;
    const mix = ctx.createGain();
    mix.gain.value = 0.6 / Math.max(1, freqs.length);
    for (const f of freqs) {
      for (const d of [-6, 7]) {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.value = f;
        o.detune.value = d;
        o.connect(mix);
        o.start(t);
        o.stop(t + dur + 0.08);
      }
    }
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 2;
    lp.frequency.setValueAtTime(250, t);
    lp.frequency.exponentialRampToValueAtTime(2800, t + 0.05);
    lp.frequency.exponentialRampToValueAtTime(900, t + Math.max(0.12, dur));
    mix.connect(lp);
    const e = this.env(t, 0.02, Math.max(0, dur - 0.18), dur, g);
    lp.connect(e);
    this.send(e, rev);
  }

  /** Soft plucked string. */
  pluck(t: number, f: number, dur: number, g: number, rev = 0.35, type: OscillatorType = 'triangle'): void {
    this.tone({ type, f, t, dur, a: 0.003, g, filter: { type: 'lowpass', f: 2600, f2: 380, t2: dur * 0.8, q: 1.2 }, rev });
  }

  /** Taiko / war drum. */
  taiko(t: number, g: number, f0 = 105, rev = 0.25): void {
    this.tone({ type: 'sine', f: f0, f2: f0 * 0.42, ft: 0.22, t, dur: 0.55, a: 0.002, g, rev });
    this.tone({ type: 'triangle', f: f0 * 1.6, f2: f0 * 0.7, ft: 0.08, t, dur: 0.12, a: 0.001, g: g * 0.3 });
    this.noise({ kind: 'white', t, dur: 0.06, a: 0.001, g: g * 0.35, filter: { type: 'lowpass', f: 900 } });
  }

  hat(t: number, g: number, open = false): void {
    this.noise({ kind: 'white', t, dur: open ? 0.22 : 0.045, a: 0.001, g, filter: { type: 'highpass', f: 7000 } });
  }

  crash(t: number, g: number, rev = 0.5): void {
    this.noise({ kind: 'white', t, dur: 1.8, a: 0.003, g, filter: { type: 'highpass', f: 3500 }, filter2: { type: 'lowpass', f: 12000, f2: 4000 }, rev });
  }
}
