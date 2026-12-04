/**
 * Core Web Audio synthesis helpers for Sigilfall.
 *
 * Everything here works on any BaseAudioContext (live AudioContext or OfflineAudioContext), so
 * sounds can be rendered offline for tests. Voices are built from cheap native nodes
 * (oscillators, biquads, gains, cached noise buffers) and every finished voice detaches itself
 * from the graph, so the audio thread cost stays bounded on iPhone.
 */

/** Where a voice writes: a dry destination plus optional reverb sends. */
export interface Bus {
  ctx: BaseAudioContext;
  out: AudioNode;
  /** large-hall reverb send input */
  verb: AudioNode | null;
  /** small-room reverb send input */
  room?: AudioNode | null;
  /** shared unit-amplitude sine LFO (music parts) that voices may tap for vibrato */
  lfo?: AudioNode | null;
  /** the instrument's shared part effect (formant bank / pad filter) already sits after `out` */
  shared?: boolean;
}

export type Wave = Exclude<OscillatorType, 'custom'> | PeriodicWave;
/** Automation points: [secondsAfterStart, value] reached by exponential ramps. */
export type Pts = ReadonlyArray<readonly [number, number]>;

// ---------------------------------------------------------------------------------------------
// Source collection (lets the SFX voice manager count and stop voices early)

let sink: AudioScheduledSourceNode[] | null = null;
let created = 0;
export function setSourceSink(s: AudioScheduledSourceNode[] | null): void {
  sink = s;
}
/** Register a source node so a stolen SFX voice can stop it early. */
export function reg<T extends AudioScheduledSourceNode>(n: T): T {
  created++;
  if (sink) sink.push(n);
  return n;
}
/** Diagnostics: number of source nodes created through `reg` since the last reset. */
export function getSourceCount(): number {
  return created;
}
export function resetSourceCount(): void {
  created = 0;
}

// ---------------------------------------------------------------------------------------------
// Small math helpers

export const mtof = (m: number): number => 440 * Math.pow(2, (m - 69) / 12);
export const rnd = (a: number, b: number): number => a + Math.random() * (b - a);
export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
/** multiply by a random factor in [1 - amt, 1 + amt] */
export const jit = (x: number, amt: number): number => x * (1 + (Math.random() * 2 - 1) * amt);
export const dbToGain = (db: number): number => Math.pow(10, db / 20);
export function pick<T>(arr: readonly T[]): T {
  return arr[Math.floor(Math.random() * arr.length) % arr.length];
}

// ---------------------------------------------------------------------------------------------
// Cached buffers / waves / curves (one per context)

const noiseCache = new WeakMap<BaseAudioContext, AudioBuffer>();
const crackleCache = new WeakMap<BaseAudioContext, AudioBuffer>();
const waveCache = new WeakMap<BaseAudioContext, Map<string, PeriodicWave>>();

/** 2 s of stereo-decorrelated white noise, generated once per context. */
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
  flute: [0, 1, 0.2, 0.08, 0.035, 0.012, 0.006],
  // round ocarina, almost a sine
  ocarina: [0, 1, 0.07, 0.035, 0.01],
  // warm reed-ish / horn colour
  warm: [0, 1, 0.42, 0.22, 0.12, 0.07, 0.04, 0.02],
  // oboe: nasal, strong 2nd-4th harmonics
  reed: [0, 0.55, 0.9, 0.75, 0.5, 0.28, 0.2, 0.12, 0.08, 0.05, 0.03],
  // french horn: round, few upper harmonics
  horn: [0, 1, 0.55, 0.3, 0.16, 0.08, 0.04, 0.02],
  // soft "vocal" source for the choir (saw-like but tamed highs)
  vox: [0, 1, 0.5, 0.33, 0.25, 0.2, 0.16, 0.13, 0.11, 0.09, 0.08, 0.07, 0.06, 0.05, 0.045, 0.04],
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

const curveCache = new Map<string, Float32Array<ArrayBuffer>>();
function curve(key: string, n: number, f: (x: number) => number): Float32Array<ArrayBuffer> {
  let c = curveCache.get(key);
  if (!c) {
    c = new Float32Array(new ArrayBuffer(n * 4));
    for (let i = 0; i < n; i++) c[i] = f((i / (n - 1)) * 2 - 1);
    curveCache.set(key, c);
  }
  return c;
}

/** tanh saturation curve normalised to unity peak (`k` = drive). */
export function driveCurve(k: number): Float32Array<ArrayBuffer> {
  const kk = Math.round(k * 10) / 10;
  return curve(`drive${kk}`, 2048, (x) => Math.tanh(x * kk) / Math.tanh(kk));
}

/** Amplitude bit-crusher curve (`bits` resolution, mid-rise). */
export function crushCurve(bits: number): Float32Array<ArrayBuffer> {
  const steps = Math.pow(2, bits - 1);
  return curve(`crush${bits}`, 4096, (x) => Math.round(x * steps) / steps);
}

/** Transparent below 0.85, soft knee above, hard ceiling ~0.98. Used as the final safety stage. */
export function softClipCurve(): Float32Array<ArrayBuffer> {
  const knee = 0.85;
  const room = 0.13;
  return curve('softclip', 4096, (x) => {
    const a = Math.abs(x);
    const y = a <= knee ? a : knee + room * Math.tanh((a - knee) / room);
    return x < 0 ? -y : y;
  });
}

// ---------------------------------------------------------------------------------------------
// Node helpers

/** Run `fn` once `src` has ended (chains with any earlier handler). */
export function onEnd(src: AudioScheduledSourceNode, fn: () => void): void {
  const prev = src.onended;
  src.onended = (ev) => {
    try {
      if (typeof prev === 'function') prev.call(src, ev);
    } catch {
      /* ignore */
    }
    try {
      fn();
    } catch {
      /* ignore */
    }
  };
}

/**
 * Detach a finished note from the graph as soon as `src` ends. Without this, filters keep being
 * processed for their (sometimes long) tail and the audio thread cost grows over time.
 */
export function autoRelease(src: AudioScheduledSourceNode, ...nodes: AudioNode[]): void {
  onEnd(src, () => {
    for (const n of nodes) {
      try {
        n.disconnect();
      } catch {
        /* already disconnected */
      }
    }
  });
}

export function gainNode(ctx: BaseAudioContext, v: number): GainNode {
  const g = ctx.createGain();
  g.gain.value = v;
  return g;
}

const hasPanner = (ctx: BaseAudioContext): boolean => typeof ctx.createStereoPanner === 'function';

/**
 * Connect `node` to the bus (optionally panned / pan-swept) plus optional hall and room sends.
 * Returns the nodes that now hold connections into the bus (for autoRelease).
 */
export function toOut(b: Bus, node: AudioNode, send = 0, pan = 0, room = 0, panTo?: { t: number; to: number; dur: number }): AudioNode[] {
  let n = node;
  const held: AudioNode[] = [node];
  if ((pan !== 0 || panTo) && hasPanner(b.ctx)) {
    const p = b.ctx.createStereoPanner();
    p.pan.value = clamp(pan, -1, 1);
    if (panTo) {
      p.pan.setValueAtTime(clamp(pan, -1, 1), panTo.t);
      p.pan.linearRampToValueAtTime(clamp(panTo.to, -1, 1), panTo.t + Math.max(0.01, panTo.dur));
    }
    n.connect(p);
    n = p;
    held.push(p);
  }
  n.connect(b.out);
  const sendTo = (dest: AudioNode | null | undefined, amt: number): void => {
    if (!(amt > 0) || !dest) return;
    if (amt >= 0.999) n.connect(dest);
    else {
      const g = gainNode(b.ctx, amt);
      n.connect(g);
      g.connect(dest);
      held.push(g);
    }
  };
  sendTo(b.verb, send);
  sendTo(b.room, room);
  return held;
}

const paramBusy = new WeakSet<AudioParam>();

/**
 * Start an envelope at 0 from time `t`. The param's intrinsic value is zeroed too: a GainNode
 * defaults to 1, and when `t` sits a hair past a sample boundary Chromium may render the source's
 * first frame one frame before the setValueAtTime event applies, letting a full-scale sample
 * through (an audible click).
 */
function zeroFrom(p: AudioParam, t: number): void {
  if (!paramBusy.has(p)) {
    p.value = 0;
    paramBusy.add(p);
  }
  p.setValueAtTime(0, t);
}

/** Percussive envelope: 0 → v in `a`, hold `h`, exponential decay over `d`. Returns end time. */
export function perc(p: AudioParam, t: number, a: number, d: number, v: number, h = 0): number {
  const pk = Math.max(v, 1e-4);
  zeroFrom(p, t);
  p.linearRampToValueAtTime(pk, t + a);
  if (h > 0) p.setValueAtTime(pk, t + a + h);
  const end = t + a + h + d;
  p.exponentialRampToValueAtTime(1e-4, end);
  p.linearRampToValueAtTime(0, end + 0.005);
  return end + 0.006;
}

/** Sustained envelope: attack, decay to sustain level, release after `dur`. Returns stop time. */
export function adsr(p: AudioParam, t: number, a: number, d: number, s: number, v: number, dur: number, r: number): number {
  const pk = Math.max(v, 1e-4);
  const tr = Math.max(t + dur, t + a + 0.01);
  zeroFrom(p, t);
  p.linearRampToValueAtTime(pk, t + a);
  if (s < 0.999) p.setTargetAtTime(pk * s, t + a, Math.max(d, 0.003) / 3);
  p.setTargetAtTime(0, tr, Math.max(r, 0.005) / 5);
  return tr + r * 1.3 + 0.01;
}

/** Swell envelope: slow rise to `v` at t+a (curved), then fast release `r`. Returns stop time. */
export function swellEnv(p: AudioParam, t: number, a: number, v: number, r: number): number {
  const pk = Math.max(v, 1e-4);
  zeroFrom(p, t);
  p.setTargetAtTime(pk, t, a / 1.6);
  p.setValueAtTime(pk, t + a);
  p.setTargetAtTime(0, t + a, Math.max(r, 0.005) / 4);
  return t + a + r * 1.4 + 0.01;
}

function ramp(p: AudioParam, t: number, v0: number, to: number | undefined, glide: number, pts?: Pts): void {
  if (!paramBusy.has(p)) {
    p.value = v0;
    paramBusy.add(p);
  }
  p.setValueAtTime(v0, t);
  if (pts) {
    for (const [dt, v] of pts) p.exponentialRampToValueAtTime(Math.max(v, 0.01), t + Math.max(dt, 0.001));
  } else if (to !== undefined) {
    p.exponentialRampToValueAtTime(Math.max(to, 0.01), t + Math.max(glide, 0.001));
  }
}

/** Sine LFO into `target` (returns the depth gain so more params can be connected). */
export function lfo(ctx: BaseAudioContext, target: AudioParam, t: number, end: number, rate: number, depth: number, delay = 0, type: OscillatorType = 'sine'): GainNode {
  const o = reg(ctx.createOscillator());
  o.type = type;
  o.frequency.value = rate;
  const g = ctx.createGain();
  if (delay > 0) {
    zeroFrom(g.gain, t);
    g.gain.linearRampToValueAtTime(depth, t + delay);
  } else g.gain.value = depth;
  o.connect(g);
  g.connect(target);
  o.start(t);
  o.stop(end + 0.02);
  autoRelease(o, g);
  return g;
}

/**
 * Vibrato for a sustained voice: taps the bus' shared LFO when present (one depth gain per note,
 * no extra oscillator), else creates a private LFO. `targets` are detune params (cents).
 */
export function vibrato(b: Bus, targets: AudioParam[], t: number, end: number, cents: number, delay: number, rate = 5.4, src?: AudioScheduledSourceNode): void {
  if (!(cents > 0) || !targets.length) return;
  const { ctx } = b;
  if (b.lfo && src) {
    const g = ctx.createGain();
    zeroFrom(g.gain, t);
    g.gain.linearRampToValueAtTime(0, t + delay * 0.4);
    g.gain.linearRampToValueAtTime(cents, t + delay);
    const lfoNode = b.lfo;
    lfoNode.connect(g);
    for (const p of targets) g.connect(p);
    onEnd(src, () => {
      try {
        lfoNode.disconnect(g);
      } catch {
        /* ignore */
      }
      try {
        g.disconnect();
      } catch {
        /* ignore */
      }
    });
    return;
  }
  const g = lfo(ctx, targets[0], t, end, rate * rnd(0.94, 1.06), cents, delay);
  for (let i = 1; i < targets.length; i++) g.connect(targets[i]);
}

// ---------------------------------------------------------------------------------------------
// Generic voices

export interface EnvOpts {
  /** attack seconds */ a?: number;
  /** hold seconds */ h?: number;
  /** decay seconds (to silence) */ d: number;
  /** peak gain */ v: number;
  pan?: number;
  /** pan sweep target (reached at the end of the sound) */ panTo?: number;
  /** hall send */ send?: number;
  /** room send */ room?: number;
  /** tanh drive amount (adds a WaveShaper) */ drive?: number;
  /** amplitude bit-crush (adds a WaveShaper) */ crush?: number;
}
export interface FiltOpts {
  flt?: BiquadFilterType;
  ff?: number;
  fto?: number;
  fglide?: number;
  fpts?: Pts;
  fq?: number;
  /** filter gain (peaking / shelf types) */ fgain?: number;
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
  if (o.fgain !== undefined) f.gain.value = o.fgain;
  ramp(f.frequency, t, o.ff ?? 1000, o.fto, o.fglide ?? dur, o.fpts);
  return f;
}

/** Optional drive / crush stage. */
function shaper(ctx: BaseAudioContext, o: EnvOpts): WaveShaperNode | null {
  if (!o.drive && !o.crush) return null;
  const s = ctx.createWaveShaper();
  s.curve = o.crush ? crushCurve(o.crush) : driveCurve(o.drive as number);
  return s;
}

function finish(b: Bus, src: AudioScheduledSourceNode, node: AudioNode, t: number, end: number, o: EnvOpts, extra: AudioNode[]): void {
  const { ctx } = b;
  const a = o.a ?? 0.003;
  const h = o.h ?? 0;
  let n = node;
  const held: AudioNode[] = [...extra];
  const sh = shaper(ctx, o);
  if (sh) {
    n.connect(sh);
    n = sh;
    held.push(sh);
  }
  const g = ctx.createGain();
  perc(g.gain, t, a, o.d, o.v, h);
  n.connect(g);
  held.push(...toOut(b, g, o.send, o.pan, o.room, o.panTo !== undefined ? { t, to: o.panTo, dur: end - t } : undefined));
  autoRelease(src, ...held);
}

/** One oscillator through an optional filter with a percussive envelope. Returns end time. */
export function tone(b: Bus, t: number, o: ToneOpts): number {
  const { ctx } = b;
  const a = o.a ?? 0.004;
  const end = t + a + (o.h ?? 0) + o.d;
  const osc = reg(ctx.createOscillator());
  setWave(osc, o.type ?? 'sine');
  ramp(osc.frequency, t, o.f, o.to, o.glide ?? end - t, o.pts);
  if (o.detune) osc.detune.value = o.detune;
  if (o.vib) lfo(ctx, osc.detune, t, end, o.vibRate ?? 5.5, o.vib, o.vibDelay ?? 0);
  let node: AudioNode = osc;
  const extra: AudioNode[] = [];
  const f = makeFilter(ctx, t, end - t, o);
  if (f) {
    node.connect(f);
    node = f;
    extra.push(f);
  }
  finish(b, osc, node, t, end, { ...o, a }, extra);
  osc.start(t);
  osc.stop(end + 0.02);
  return end;
}

export interface NoiseOpts extends EnvOpts, FiltOpts {
  /** playback rate of the noise buffer (lower = darker / grainier) */ rate?: number;
  crackle?: boolean;
  /** optional second filter stage (e.g. highpass + lowpass = band) */ flt2?: BiquadFilterType;
  ff2?: number;
  fq2?: number;
}

/** Filtered noise burst / sweep. Returns end time. */
export function noise(b: Bus, t: number, o: NoiseOpts): number {
  const { ctx } = b;
  const a = o.a ?? 0.002;
  const end = t + a + (o.h ?? 0) + o.d;
  const buf = o.crackle ? crackleBuffer(ctx) : noiseBuffer(ctx);
  const src = reg(ctx.createBufferSource());
  src.buffer = buf;
  src.loop = true;
  if (o.rate) src.playbackRate.value = o.rate;
  let node: AudioNode = src;
  const extra: AudioNode[] = [];
  const f = makeFilter(ctx, t, end - t, o);
  if (f) {
    node.connect(f);
    node = f;
    extra.push(f);
  }
  if (o.flt2) {
    const f2 = ctx.createBiquadFilter();
    f2.type = o.flt2;
    f2.frequency.value = o.ff2 ?? 4000;
    f2.Q.value = o.fq2 ?? 0.7;
    node.connect(f2);
    node = f2;
    extra.push(f2);
  }
  finish(b, src, node, t, end, { ...o, a }, extra);
  src.start(t, Math.random() * (buf.duration * 0.8));
  src.stop(end + 0.02);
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
  /** tremolo depth 0..1 */ trem?: number;
  tremRate?: number;
  flt?: BiquadFilterType;
  ff?: number;
  fq?: number;
}

/** Two-operator FM voice (bells, plucks, metallic rings). Returns end time. */
export function fm(b: Bus, t: number, o: FmOpts): number {
  const { ctx } = b;
  const a = o.a ?? 0.002;
  const end = t + a + (o.h ?? 0) + o.d;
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
  let node: AudioNode = car;
  const extra: AudioNode[] = [mg];
  if (o.trem) {
    const tg = gainNode(ctx, 1 - o.trem * 0.5);
    lfo(ctx, tg.gain, t, end, o.tremRate ?? 8, o.trem * 0.5);
    node.connect(tg);
    node = tg;
    extra.push(tg);
  }
  if (o.flt) {
    const f = ctx.createBiquadFilter();
    f.type = o.flt;
    f.frequency.value = o.ff ?? 3000;
    f.Q.value = o.fq ?? 0.7;
    node.connect(f);
    node = f;
    extra.push(f);
  }
  finish(b, car, node, t, end, { ...o, a }, extra);
  car.start(t);
  mod.start(t);
  car.stop(end + 0.02);
  mod.stop(end + 0.02);
  return end;
}

export interface SampleOpts {
  v: number;
  rate?: number;
  /** playback-rate glide target (pitch bend) */ rateTo?: number;
  rateGlide?: number;
  offset?: number;
  /** stop after this many seconds (with a short fade) */ dur?: number;
  fade?: number;
  pan?: number;
  send?: number;
  room?: number;
  flt?: BiquadFilterType;
  ff?: number;
  fto?: number;
  fq?: number;
}

/** Play a (generated) sample buffer. Returns end time. */
export function sample(b: Bus, t: number, buf: AudioBuffer | null, o: SampleOpts): number {
  if (!buf) return t;
  const { ctx } = b;
  const src = reg(ctx.createBufferSource());
  src.buffer = buf;
  const rate = o.rate ?? 1;
  src.playbackRate.setValueAtTime(rate, t);
  if (o.rateTo !== undefined) src.playbackRate.exponentialRampToValueAtTime(Math.max(0.01, o.rateTo), t + (o.rateGlide ?? 0.3));
  const offset = clamp(o.offset ?? 0, 0, Math.max(0, buf.duration - 0.01));
  const natural = (buf.duration - offset) / Math.max(0.01, o.rateTo !== undefined ? Math.min(rate, o.rateTo) : rate);
  const len = o.dur !== undefined ? Math.min(o.dur, natural) : natural;
  const g = ctx.createGain();
  g.gain.value = o.v;
  g.gain.setValueAtTime(o.v, t);
  if (o.dur !== undefined && o.dur < natural) {
    const fd = o.fade ?? 0.06;
    g.gain.setValueAtTime(o.v, t + Math.max(0, len - fd));
    g.gain.linearRampToValueAtTime(0, t + len);
  }
  let node: AudioNode = src;
  const held: AudioNode[] = [];
  if (o.flt) {
    const f = ctx.createBiquadFilter();
    f.type = o.flt;
    f.Q.value = o.fq ?? 0.7;
    f.frequency.setValueAtTime(o.ff ?? 2000, t);
    if (o.fto !== undefined) f.frequency.exponentialRampToValueAtTime(Math.max(20, o.fto), t + len);
    node.connect(f);
    node = f;
    held.push(f);
  }
  node.connect(g);
  held.push(...toOut(b, g, o.send, o.pan, o.room));
  src.start(t, offset);
  src.stop(t + len + 0.01);
  autoRelease(src, ...held);
  return t + len;
}

// ---------------------------------------------------------------------------------------------
// Higher level building blocks

/** Pitched FM bell (midi note). */
export function bell(
  b: Bus,
  t: number,
  m: number,
  o: { v: number; d?: number; ratio?: number; index?: number; send?: number; room?: number; pan?: number },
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
    room: o.room,
    pan: o.pan,
  });
}

const PENTA = [0, 2, 4, 7, 9];

/** "Kira-kira" sparkle: a burst of tiny high pentatonic bells. */
export function sparkle(
  b: Bus,
  t: number,
  o: { n: number; span: number; lo: number; hi: number; v: number; d?: number; send?: number; up?: boolean; down?: boolean; root?: number },
): number {
  const notes: number[] = [];
  const root = o.root ?? 0;
  for (let m = Math.round(o.lo); m <= o.hi; m++) if (PENTA.includes((((m - root) % 12) + 12) % 12)) notes.push(m);
  if (!notes.length) notes.push(Math.round(o.lo));
  let end = t;
  for (let i = 0; i < o.n; i++) {
    const frac = o.n > 1 ? i / (o.n - 1) : 0;
    const tt = o.up || o.down ? frac * o.span * rnd(0.9, 1.1) : Math.random() * o.span;
    const idx = o.up
      ? Math.round(frac * (notes.length - 1))
      : o.down
        ? Math.round((1 - frac) * (notes.length - 1))
        : Math.floor(Math.random() * notes.length);
    const e = fm(b, t + tt, {
      f: mtof(notes[Math.min(notes.length - 1, idx)]),
      ratio: 3,
      index: 0.8,
      idec: 0.05,
      a: 0.003,
      d: o.d ?? rnd(0.14, 0.32),
      v: o.v * rnd(0.6, 1),
      pan: rnd(-0.75, 0.75),
      send: o.send,
    });
    end = Math.max(end, e);
  }
  return end;
}

/** Band-passed noise sweep: airy whooshes (optionally pan-swept). */
export function whoosh(
  b: Bus,
  t: number,
  o: { f1: number; f2: number; dur: number; v: number; q?: number; peak?: number; send?: number; room?: number; pan?: number; panTo?: number },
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
    room: o.room,
    pan: o.pan,
    panTo: o.panTo,
  });
}

/** Pitch-dropping sine thump (kick / impact body). */
export function thump(b: Bus, t: number, from: number, to: number, d: number, v: number, glide?: number, room = 0): number {
  return tone(b, t, { f: from, to, glide: glide ?? d * 0.45, a: 0.0015, d, v, room });
}

/** Metallic sword "shing": inharmonic FM partials. `p` is a pitch multiplier. */
export function shing(b: Bus, t: number, p: number, d: number, v: number, send = 0.25): number {
  fm(b, t, { f: 2650 * p, to: 2720 * p, glide: 0.05, ratio: 1.414, index: 2.6, idec: d * 0.4, iend: 0.2, a: 0.0015, d, v, send, pan: -0.2 });
  fm(b, t + 0.002, { f: 3960 * p, ratio: 2.76, index: 1.3, idec: d * 0.3, a: 0.0015, d: d * 0.75, v: v * 0.5, send, pan: 0.25 });
  tone(b, t, { f: 5280 * p, to: 5390 * p, a: 0.001, d: d * 0.45, v: v * 0.25, send });
  return t + d;
}
