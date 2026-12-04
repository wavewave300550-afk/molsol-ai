/**
 * Shared Web Audio synthesis helpers for Sigilfall.
 *
 * Everything here works on any BaseAudioContext (live AudioContext or OfflineAudioContext),
 * so sounds can be rendered offline for tests. All voices are built from cheap native nodes
 * (oscillators, biquads, gains, one cached noise buffer) to stay light on iPhone CPUs.
 */

/** Where a voice writes: a dry destination plus an optional reverb send input. */
export interface Bus {
  ctx: BaseAudioContext;
  out: AudioNode;
  verb: AudioNode | null;
}

export type Wave = Exclude<OscillatorType, 'custom'> | PeriodicWave;
/** Automation points: [secondsAfterStart, value] reached by exponential ramps. */
export type Pts = ReadonlyArray<readonly [number, number]>;

// ---------------------------------------------------------------------------------------------
// Source collection (lets the SFX voice manager stop stolen voices early)

let sink: AudioScheduledSourceNode[] | null = null;
export function setSourceSink(s: AudioScheduledSourceNode[] | null): void {
  sink = s;
}
/** Register a source node so a stolen SFX voice can stop it early. */
export function reg<T extends AudioScheduledSourceNode>(n: T): T {
  if (sink) sink.push(n);
  return n;
}

// ---------------------------------------------------------------------------------------------
// Small math helpers

export const mtof = (m: number): number => 440 * Math.pow(2, (m - 69) / 12);
export const rnd = (a: number, b: number): number => a + Math.random() * (b - a);
export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
export function pick<T>(arr: readonly T[]): T {
  return arr[Math.floor(Math.random() * arr.length) % arr.length];
}

// ---------------------------------------------------------------------------------------------
// Cached buffers / waves (one per context)

const noiseCache = new WeakMap<BaseAudioContext, AudioBuffer>();
const crackleCache = new WeakMap<BaseAudioContext, AudioBuffer>();
const waveCache = new WeakMap<BaseAudioContext, Map<string, PeriodicWave>>();

/** 2 s of mono white noise, generated once per context. */
export function noiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  let b = noiseCache.get(ctx);
  if (!b) {
    const len = Math.floor(ctx.sampleRate * 2);
    b = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    noiseCache.set(ctx, b);
  }
  return b;
}

/** 1.5 s of sparse random crackles (fire / debris / ice). */
export function crackleBuffer(ctx: BaseAudioContext): AudioBuffer {
  let b = crackleCache.get(ctx);
  if (!b) {
    const sr = ctx.sampleRate;
    const len = Math.floor(sr * 1.5);
    b = ctx.createBuffer(1, len, sr);
    const d = b.getChannelData(0);
    let i = 0;
    while (i < len) {
      i += Math.floor(sr * (0.004 + Math.random() * 0.03));
      const amp = 0.25 + Math.random() * 0.75;
      const n = Math.floor(sr * (0.0006 + Math.random() * 0.004));
      for (let k = 0; k < n && i + k < len; k++) {
        d[i + k] += (Math.random() * 2 - 1) * amp * Math.exp((-6 * k) / n);
      }
    }
    crackleCache.set(ctx, b);
  }
  return b;
}

const WAVES = {
  // soft breathy flute: strong fundamental, weak upper partials
  flute: [0, 1, 0.24, 0.09, 0.04, 0.015],
  // round ocarina, almost a sine
  ocarina: [0, 1, 0.07, 0.035, 0.01],
  // warm reed-ish / horn colour for pads
  warm: [0, 1, 0.42, 0.22, 0.12, 0.07, 0.04, 0.02],
} as const;
export type WaveName = keyof typeof WAVES;

export function wave(ctx: BaseAudioContext, name: WaveName): PeriodicWave {
  let m = waveCache.get(ctx);
  if (!m) {
    m = new Map();
    waveCache.set(ctx, m);
  }
  let w = m.get(name);
  if (!w) {
    const src = WAVES[name];
    const imag = new Float32Array(src.length);
    for (let i = 0; i < src.length; i++) imag[i] = src[i];
    const real = new Float32Array(src.length);
    w = ctx.createPeriodicWave(real, imag);
    m.set(name, w);
  }
  return w;
}

function setWave(o: OscillatorNode, w: Wave): void {
  if (typeof w === 'string') o.type = w as OscillatorType;
  else o.setPeriodicWave(w);
}

// ---------------------------------------------------------------------------------------------
// Node helpers

/**
 * Detach a finished note from the graph as soon as `src` ends. Without this, filters keep being
 * processed for their (sometimes long) tail and the audio thread cost grows over time.
 */
export function autoRelease(src: AudioScheduledSourceNode, ...nodes: AudioNode[]): void {
  src.onended = () => {
    for (const n of nodes) {
      try {
        n.disconnect();
      } catch {
        /* already disconnected */
      }
    }
  };
}

export function gainNode(ctx: BaseAudioContext, v: number): GainNode {
  const g = ctx.createGain();
  g.gain.value = v;
  return g;
}

/**
 * Connect `node` to the bus (optionally panned) plus an optional reverb send.
 * Returns the nodes that now hold connections into the bus (for autoRelease).
 */
export function toOut(b: Bus, node: AudioNode, send = 0, pan = 0): AudioNode[] {
  let n = node;
  const held: AudioNode[] = [node];
  if (pan !== 0 && typeof b.ctx.createStereoPanner === 'function') {
    const p = b.ctx.createStereoPanner();
    p.pan.value = clamp(pan, -1, 1);
    n.connect(p);
    n = p;
    held.push(p);
  }
  n.connect(b.out);
  if (send > 0 && b.verb) {
    if (send >= 0.999) n.connect(b.verb);
    else {
      const g = gainNode(b.ctx, send);
      n.connect(g);
      g.connect(b.verb);
      held.push(g);
    }
  }
  return held;
}

/** Percussive envelope: 0 → v in `a`, hold `h`, exponential decay over `d`. Returns end time. */
export function perc(p: AudioParam, t: number, a: number, d: number, v: number, h = 0): number {
  const pk = Math.max(v, 1e-4);
  p.setValueAtTime(0, t);
  p.linearRampToValueAtTime(pk, t + a);
  if (h > 0) p.setValueAtTime(pk, t + a + h);
  const end = t + a + h + d;
  p.exponentialRampToValueAtTime(1e-4, end);
  p.linearRampToValueAtTime(0, end + 0.005);
  return end + 0.006;
}

/** Sustained envelope: attack, decay to sustain level, release after `dur`. Returns stop time. */
export function adsr(
  p: AudioParam,
  t: number,
  a: number,
  d: number,
  s: number,
  v: number,
  dur: number,
  r: number,
): number {
  const pk = Math.max(v, 1e-4);
  const tr = Math.max(t + dur, t + a + 0.01);
  p.setValueAtTime(0, t);
  p.linearRampToValueAtTime(pk, t + a);
  if (s < 0.999) p.setTargetAtTime(pk * s, t + a, Math.max(d, 0.003) / 3);
  p.setTargetAtTime(0, tr, Math.max(r, 0.005) / 5);
  return tr + r * 1.3 + 0.01;
}

function ramp(p: AudioParam, t: number, v0: number, to: number | undefined, glide: number, pts?: Pts): void {
  p.setValueAtTime(v0, t);
  if (pts) {
    for (const [dt, v] of pts) p.exponentialRampToValueAtTime(Math.max(v, 0.01), t + Math.max(dt, 0.001));
  } else if (to !== undefined) {
    p.exponentialRampToValueAtTime(Math.max(to, 0.01), t + Math.max(glide, 0.001));
  }
}

/** Sine LFO into `target` (returns the depth gain so more params can be connected). */
export function lfo(
  ctx: BaseAudioContext,
  target: AudioParam,
  t: number,
  end: number,
  rate: number,
  depth: number,
  delay = 0,
): GainNode {
  const o = reg(ctx.createOscillator());
  o.frequency.value = rate;
  const g = ctx.createGain();
  if (delay > 0) {
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(depth, t + delay);
  } else g.gain.value = depth;
  o.connect(g);
  g.connect(target);
  o.start(t);
  o.stop(end + 0.02);
  autoRelease(o, g);
  return g;
}

// ---------------------------------------------------------------------------------------------
// Generic voices

export interface EnvOpts {
  /** attack seconds */ a?: number;
  /** hold seconds */ h?: number;
  /** decay seconds (to silence) */ d: number;
  /** peak gain */ v: number;
  pan?: number;
  send?: number;
}
export interface FiltOpts {
  flt?: BiquadFilterType;
  ff?: number;
  fto?: number;
  fglide?: number;
  fpts?: Pts;
  fq?: number;
}
export interface ToneOpts extends EnvOpts, FiltOpts {
  type?: Wave;
  f: number;
  to?: number;
  glide?: number;
  pts?: Pts;
  detune?: number;
  /** vibrato depth in cents */ vib?: number;
  vibRate?: number;
  vibDelay?: number;
}

function makeFilter(ctx: BaseAudioContext, t: number, dur: number, o: FiltOpts): BiquadFilterNode | null {
  if (!o.flt) return null;
  const f = ctx.createBiquadFilter();
  f.type = o.flt;
  f.Q.value = o.fq ?? (o.flt === 'bandpass' ? 1 : 0.7);
  ramp(f.frequency, t, o.ff ?? 1000, o.fto, o.fglide ?? dur, o.fpts);
  return f;
}

/** One oscillator through an optional filter with a percussive envelope. Returns end time. */
export function tone(b: Bus, t: number, o: ToneOpts): number {
  const { ctx } = b;
  const a = o.a ?? 0.004;
  const h = o.h ?? 0;
  const end = t + a + h + o.d;
  const osc = reg(ctx.createOscillator());
  setWave(osc, o.type ?? 'sine');
  ramp(osc.frequency, t, o.f, o.to, o.glide ?? end - t, o.pts);
  if (o.detune) osc.detune.value = o.detune;
  if (o.vib) lfo(ctx, osc.detune, t, end, o.vibRate ?? 5.5, o.vib, o.vibDelay ?? 0);
  let node: AudioNode = osc;
  const f = makeFilter(ctx, t, end - t, o);
  if (f) {
    node.connect(f);
    node = f;
  }
  const g = ctx.createGain();
  perc(g.gain, t, a, o.d, o.v, h);
  node.connect(g);
  const held = toOut(b, g, o.send, o.pan);
  if (f) held.push(f);
  osc.start(t);
  osc.stop(end + 0.02);
  autoRelease(osc, ...held);
  return end;
}

export interface NoiseOpts extends EnvOpts, FiltOpts {
  /** playback rate of the noise buffer (lower = darker / grainier) */ rate?: number;
  crackle?: boolean;
}

/** Filtered noise burst / sweep. Returns end time. */
export function noise(b: Bus, t: number, o: NoiseOpts): number {
  const { ctx } = b;
  const a = o.a ?? 0.002;
  const h = o.h ?? 0;
  const end = t + a + h + o.d;
  const buf = o.crackle ? crackleBuffer(ctx) : noiseBuffer(ctx);
  const src = reg(ctx.createBufferSource());
  src.buffer = buf;
  src.loop = true;
  if (o.rate) src.playbackRate.value = o.rate;
  let node: AudioNode = src;
  const f = makeFilter(ctx, t, end - t, o);
  if (f) {
    node.connect(f);
    node = f;
  }
  const g = ctx.createGain();
  perc(g.gain, t, a, o.d, o.v, h);
  node.connect(g);
  const held = toOut(b, g, o.send, o.pan);
  if (f) held.push(f);
  src.start(t, Math.random() * (buf.duration * 0.8));
  src.stop(end + 0.02);
  autoRelease(src, ...held);
  return end;
}

export interface FmOpts extends EnvOpts {
  type?: Wave;
  f: number;
  to?: number;
  glide?: number;
  pts?: Pts;
  /** modulator : carrier frequency ratio */ ratio: number;
  /** modulation index at the attack */ index: number;
  /** time for the index to fall (brightness decay) */ idec?: number;
  /** final index as a fraction of the initial one */ iend?: number;
  vib?: number;
  vibRate?: number;
}

/** Two-operator FM voice (bells, plucks, metallic rings). Returns end time. */
export function fm(b: Bus, t: number, o: FmOpts): number {
  const { ctx } = b;
  const a = o.a ?? 0.002;
  const h = o.h ?? 0;
  const end = t + a + h + o.d;
  const car = reg(ctx.createOscillator());
  setWave(car, o.type ?? 'sine');
  const mod = reg(ctx.createOscillator());
  const glide = o.glide ?? end - t;
  ramp(car.frequency, t, o.f, o.to, glide, o.pts);
  ramp(
    mod.frequency,
    t,
    o.f * o.ratio,
    o.to !== undefined ? o.to * o.ratio : undefined,
    glide,
    o.pts ? o.pts.map(([dt, v]) => [dt, v * o.ratio] as const) : undefined,
  );
  const mg = ctx.createGain();
  const dev = o.index * o.f * o.ratio;
  mg.gain.setValueAtTime(dev, t);
  mg.gain.setTargetAtTime(dev * (o.iend ?? 0.08), t + a, Math.max(o.idec ?? o.d * 0.4, 0.005) / 3);
  mod.connect(mg);
  mg.connect(car.frequency);
  if (o.vib) lfo(ctx, car.detune, t, end, o.vibRate ?? 6, o.vib);
  const g = ctx.createGain();
  perc(g.gain, t, a, o.d, o.v, h);
  car.connect(g);
  const held = toOut(b, g, o.send, o.pan);
  car.start(t);
  mod.start(t);
  car.stop(end + 0.02);
  mod.stop(end + 0.02);
  autoRelease(car, mg, ...held);
  return end;
}

// ---------------------------------------------------------------------------------------------
// Higher level building blocks

/** Pitched FM bell (midi note). */
export function bell(
  b: Bus,
  t: number,
  m: number,
  o: { v: number; d?: number; ratio?: number; index?: number; send?: number; pan?: number },
): number {
  const d = o.d ?? 1;
  return fm(b, t, {
    f: mtof(m),
    ratio: o.ratio ?? 3.5,
    index: o.index ?? 1.4,
    idec: d * 0.35,
    a: 0.003,
    d,
    v: o.v,
    send: o.send,
    pan: o.pan,
  });
}

const PENTA = [0, 2, 4, 7, 9];

/** "Kira-kira" sparkle: a burst of tiny high pentatonic bells. */
export function sparkle(
  b: Bus,
  t: number,
  o: { n: number; span: number; lo: number; hi: number; v: number; d?: number; send?: number; up?: boolean; down?: boolean },
): number {
  const notes: number[] = [];
  for (let m = Math.round(o.lo); m <= o.hi; m++) if (PENTA.includes(((m % 12) + 12) % 12)) notes.push(m);
  if (!notes.length) notes.push(Math.round(o.lo));
  let end = t;
  for (let i = 0; i < o.n; i++) {
    const frac = o.n > 1 ? i / (o.n - 1) : 0;
    const tt = o.up || o.down ? frac * o.span : Math.random() * o.span;
    const idx = o.up
      ? Math.round(frac * (notes.length - 1))
      : o.down
        ? Math.round((1 - frac) * (notes.length - 1))
        : Math.floor(Math.random() * notes.length);
    const e = fm(b, t + tt, {
      f: mtof(notes[idx]),
      ratio: 3,
      index: 0.9,
      idec: 0.05,
      a: 0.0025,
      d: o.d ?? rnd(0.12, 0.3),
      v: o.v * rnd(0.65, 1),
      pan: rnd(-0.7, 0.7),
      send: o.send,
    });
    end = Math.max(end, e);
  }
  return end;
}

/** Band-passed noise sweep: airy whooshes. */
export function whoosh(
  b: Bus,
  t: number,
  o: { f1: number; f2: number; dur: number; v: number; q?: number; peak?: number; send?: number; pan?: number },
): number {
  const pk = o.peak ?? 0.4;
  return noise(b, t, {
    flt: 'bandpass',
    ff: o.f1,
    fto: o.f2,
    fglide: o.dur,
    fq: o.q ?? 1.2,
    a: o.dur * pk,
    d: o.dur * (1 - pk),
    v: o.v,
    send: o.send,
    pan: o.pan,
  });
}

/** Pitch-dropping sine thump (kick / impact body). */
export function thump(b: Bus, t: number, from: number, to: number, d: number, v: number, glide?: number): number {
  return tone(b, t, { f: from, to, glide: glide ?? d * 0.45, a: 0.001, d, v });
}

/** Metallic sword "shing": inharmonic FM partials. `p` is a pitch multiplier. */
export function shing(b: Bus, t: number, p: number, d: number, v: number, send = 0.25): number {
  fm(b, t, { f: 2650 * p, to: 2720 * p, glide: 0.05, ratio: 1.414, index: 3.2, idec: d * 0.5, iend: 0.25, a: 0.002, d, v, send, pan: -0.15 });
  fm(b, t, { f: 3960 * p, ratio: 2.76, index: 1.6, idec: d * 0.3, a: 0.002, d: d * 0.7, v: v * 0.55, send, pan: 0.2 });
  tone(b, t, { f: 5280 * p, to: 5420 * p, a: 0.001, d: d * 0.45, v: v * 0.3, send });
  return t + d;
}

// ---------------------------------------------------------------------------------------------
// Reverb + master mixer

/** Generates a smooth stereo hall impulse response (damped, decorrelated noise). */
export function makeImpulse(ctx: BaseAudioContext, seconds = 1.7): AudioBuffer {
  const sr = ctx.sampleRate;
  const len = Math.max(2, Math.floor(sr * seconds));
  const buf = ctx.createBuffer(2, len, sr);
  const pre = Math.floor(sr * 0.012);
  const fadeIn = Math.floor(sr * 0.006);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    let lp = 0;
    for (let i = pre; i < len; i++) {
      const x = (i - pre) / (len - pre);
      const env = Math.exp(-x * 6.2) * (1 - x);
      const k = 0.62 - 0.55 * x; // one-pole coefficient: bright early, darker late
      lp += k * (Math.random() * 2 - 1 - lp);
      const fi = i - pre < fadeIn ? (i - pre) / fadeIn : 1;
      d[i] = lp * env * fi;
    }
    // a few early reflections for a sense of space
    const taps = c === 0 ? [0.019, 0.031, 0.047, 0.067] : [0.023, 0.037, 0.053, 0.071];
    taps.forEach((tt, j) => {
      const i = Math.floor(sr * tt);
      if (i < len) d[i] += (j % 2 ? -0.5 : 0.6) * (1 - j * 0.15);
    });
  }
  return buf;
}

let clipCurve: Float32Array<ArrayBuffer> | null = null;
function softClipCurve(): Float32Array<ArrayBuffer> {
  if (!clipCurve) {
    const n = 4096;
    const knee = 0.8;
    const room = 0.19;
    clipCurve = new Float32Array(new ArrayBuffer(n * 4));
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1)) * 2 - 1;
      const a = Math.abs(x);
      const y = a <= knee ? a : knee + room * Math.tanh((a - knee) / room);
      clipCurve[i] = x < 0 ? -y : y;
    }
  }
  return clipCurve;
}

export interface Mixer {
  ctx: BaseAudioContext;
  musicIn: GainNode;
  musicWet: GainNode;
  sfxIn: GainNode;
  sfxWet: GainNode;
  setMusicVolume(v: number): void;
  setSfxVolume(v: number): void;
}

/** Internal scaling so that music sits under the SFX at the default volumes. */
export const MUSIC_SCALE = 0.55;
export const SFX_SCALE = 1.0;
const MASTER_GAIN = 0.8;

/**
 * Master graph:
 *   music dry/wet + sfx dry/wet → (wet → highpass → convolver) → master → compressor → destination
 */
export function createMixer(ctx: BaseAudioContext, musicVolume: number, sfxVolume: number, dest?: AudioNode): Mixer {
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -12;
  comp.knee.value = 8;
  comp.ratio.value = 8;
  comp.attack.value = 0.003;
  comp.release.value = 0.22;
  // Final safety stage: transparent below 0.8, soft knee above, hard ceiling ~0.95 (never clips).
  const shaper = ctx.createWaveShaper();
  shaper.curve = softClipCurve();
  comp.connect(shaper);
  shaper.connect(dest ?? ctx.destination);

  const master = gainNode(ctx, MASTER_GAIN);
  master.connect(comp);

  const verbIn = ctx.createBiquadFilter();
  verbIn.type = 'highpass';
  verbIn.frequency.value = 240;
  const verb = ctx.createConvolver();
  verb.buffer = makeImpulse(ctx);
  const verbOut = gainNode(ctx, 0.55);
  verbIn.connect(verb);
  verb.connect(verbOut);
  verbOut.connect(master);

  const mv = clamp(musicVolume, 0, 1) * MUSIC_SCALE;
  const sv = clamp(sfxVolume, 0, 1) * SFX_SCALE;
  const musicIn = gainNode(ctx, mv);
  const musicWet = gainNode(ctx, mv);
  const sfxIn = gainNode(ctx, sv);
  const sfxWet = gainNode(ctx, sv);
  musicIn.connect(master);
  sfxIn.connect(master);
  musicWet.connect(verbIn);
  sfxWet.connect(verbIn);

  const smooth = (g: GainNode, v: number): void => {
    const now = ctx.currentTime;
    g.gain.cancelScheduledValues(now);
    g.gain.setTargetAtTime(v, now, 0.04);
  };
  return {
    ctx,
    musicIn,
    musicWet,
    sfxIn,
    sfxWet,
    setMusicVolume(v) {
      const x = clamp(v, 0, 1) * MUSIC_SCALE;
      smooth(musicIn, x);
      smooth(musicWet, x);
    },
    setSfxVolume(v) {
      const x = clamp(v, 0, 1) * SFX_SCALE;
      smooth(sfxIn, x);
      smooth(sfxWet, x);
    },
  };
}
