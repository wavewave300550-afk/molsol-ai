import { Biquad, makeBuffer, mulberry32, normalize, removeDc, samples } from "./dsp.ts";
import { holdAt } from "./scheduler.ts";

export type BirdSpecies = "twoNote" | "trill" | "warble" | "chirps" | "coo";

/** Something the ambience scheduled (for tests and diagnostics). */
export interface AmbienceSound {
  readonly kind: "gust" | "rustle" | "bird";
  readonly species?: BirdSpecies;
  readonly time: number;
  readonly duration: number;
  readonly pan: number;
  readonly distant: boolean;
}

export interface AmbienceOptions {
  random?: () => number;
  /** Default true in browsers: the ambience runs its own scheduling timer. Otherwise call update() often. */
  autoTick?: boolean;
  /** Diagnostics: called for every gust, rustle and bird call as it is scheduled. */
  onSound?: (sound: AmbienceSound) => void;
}

/** Overall level of the ambience (quiet: it sits under everything). */
const LEVEL = 0.5;
const WIND_LEVEL = 0.2;
const BIRD_LEVEL = 0.085;
const RUSTLE_LEVEL = 0.06;
const MUFFLED_LEVEL = 0.4;
const MUFFLED_CUTOFF = 600;
const LOOKAHEAD = 0.3;
const TICK_MS = 100;
/** Resting cutoff of the wind's low-pass (gusts open it up). */
const WIND_CUTOFF = 380;

interface Buffers {
  readonly wind: AudioBuffer;
  readonly rustle: AudioBuffer;
}

const bufferCache = new WeakMap<BaseAudioContext, Buffers>();

/** The wind bed (seamlessly looping pink noise) and the leaf-rustle texture, made once per context. */
function buffers(ctx: BaseAudioContext): Buffers {
  let b = bufferCache.get(ctx);
  if (b) return b;
  const rnd = mulberry32(4242);
  // Wind: pink noise (Kellet's filter), high-passed, with a crossfaded loop seam.
  const rate = Math.max(22050, Math.round(ctx.sampleRate / 2));
  const seconds = 6;
  const fadeLen = Math.round(0.5 * rate);
  const raw = new Float32Array(Math.round(seconds * rate) + fadeLen);
  const hp = new Biquad("highpass", 45, 0.7, rate);
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  for (let i = 0; i < raw.length; i++) {
    const w = rnd() * 2 - 1;
    b0 = 0.99765 * b0 + w * 0.099046;
    b1 = 0.963 * b1 + w * 0.2965164;
    b2 = 0.57 * b2 + w * 1.0526913;
    raw[i] = hp.process(b0 + b1 + b2 + w * 0.1848);
  }
  const wind = makeBuffer(ctx, seconds, rate);
  const wd = samples(wind);
  const m = wd.length;
  for (let i = 0; i < m; i++) wd[i] = i < fadeLen ? raw[i]! * (i / fadeLen) + raw[m + i]! * (1 - i / fadeLen) : raw[i]!;
  removeDc(wd);
  normalize(wd, 0.8);
  // Leaves: thousands of tiny crackles (windowed noise grains), crisp and high.
  const rustle = makeBuffer(ctx, 3);
  const rd = samples(rustle);
  const sr = ctx.sampleRate;
  for (let g = 0; g < 3 * 260; g++) {
    const len = Math.round((0.002 + rnd() * 0.012) * sr);
    const pos = Math.floor(rnd() * (rd.length - len));
    const a = Math.pow(rnd(), 2);
    for (let j = 0; j < len; j++) rd[pos + j]! += a * (rnd() * 2 - 1) * Math.sin((Math.PI * j) / len);
  }
  const crisp = new Biquad("highpass", 1400, 0.7, sr);
  for (let i = 0; i < rd.length; i++) rd[i] = crisp.process(rd[i]!);
  removeDc(rd);
  normalize(rd, 0.9);
  b = { wind, rustle };
  bufferCache.set(ctx, b);
  return b;
}

interface WindSide {
  readonly src: AudioBufferSourceNode;
  readonly lp: BiquadFilterNode;
  readonly gain: GainNode;
  readonly pan: AudioNode;
}

interface Sound {
  readonly end: number;
  readonly sources: readonly AudioScheduledSourceNode[];
  readonly nodes: readonly AudioNode[];
}

/** Automation targets of one bird's voice. */
interface Beak {
  readonly f: AudioParam;
  readonly g: AudioParam;
}

function panner(ctx: BaseAudioContext, pan: number): AudioNode {
  if (typeof ctx.createStereoPanner !== "function") return ctx.createGain();
  const p = ctx.createStereoPanner();
  p.pan.value = pan;
  return p;
}

/**
 * The garden's soundscape: a soft wind bed (one looping noise buffer, two
 * decorrelated sides) with slow random gusts that sweep across the stereo
 * field, leaves rustling now and then (more when the wind picks up), and
 * birds: five kinds with their own calls, each bird with its own pitch,
 * place and distance (distant ones are quieter and darker), at random
 * 2–9 s intervals when fully lively.
 */
export class Ambience {
  private readonly ctx: BaseAudioContext;
  private readonly random: () => number;
  private readonly autoTick: boolean;
  private readonly onSound?: (sound: AmbienceSound) => void;
  private readonly bufs: Buffers;
  private readonly fader: GainNode;
  private readonly lowpass: BiquadFilterNode;
  private readonly level: GainNode;
  private readonly near: GainNode;
  private readonly far: GainNode;
  private readonly farTone: BiquadFilterNode;
  private readonly windBus: GainNode;
  private readonly windHp: BiquadFilterNode;
  private readonly statics: AudioNode[];
  private wind: WindSide[] = [];
  private sounds: Sound[] = [];
  private running = false;
  private stopAt = Infinity;
  private nextGust = 0;
  private nextBird = 0;
  private nextRustle = 0;
  private lively = 1;
  private muffled = false;
  private timer: ReturnType<typeof setInterval> | null = null;
  private lastTick = -1;
  private disposed = false;

  constructor(ctx: BaseAudioContext, output: AudioNode, options: AmbienceOptions = {}) {
    this.ctx = ctx;
    this.random = options.random ?? Math.random;
    this.onSound = options.onSound;
    this.autoTick = options.autoTick ?? (typeof window !== "undefined" && typeof setInterval === "function");
    this.bufs = buffers(ctx);
    this.fader = ctx.createGain();
    this.fader.gain.value = 0;
    this.lowpass = ctx.createBiquadFilter();
    this.lowpass.type = "lowpass";
    this.lowpass.Q.value = 0;
    this.lowpass.frequency.value = this.openCutoff;
    this.level = ctx.createGain();
    this.level.gain.value = LEVEL;
    this.fader.connect(this.lowpass).connect(this.level).connect(output);
    this.near = ctx.createGain();
    this.near.connect(this.fader);
    this.farTone = ctx.createBiquadFilter();
    this.farTone.type = "lowpass";
    this.farTone.frequency.value = 2300;
    this.farTone.Q.value = 0;
    this.far = ctx.createGain();
    this.far.gain.value = 0.5;
    this.far.connect(this.farTone).connect(this.fader);
    this.windHp = ctx.createBiquadFilter();
    this.windHp.type = "highpass";
    this.windHp.frequency.value = 80;
    this.windBus = ctx.createGain();
    this.windBus.gain.value = WIND_LEVEL;
    this.windHp.connect(this.windBus).connect(this.fader);
    this.statics = [this.fader, this.lowpass, this.level, this.near, this.far, this.farTone, this.windHp, this.windBus];
  }

  /** Fades the garden in (does nothing more if it is already playing). */
  start(fade = 2.5): void {
    if (this.disposed) return;
    const now = this.ctx.currentTime;
    if (!this.running) {
      this.running = true;
      this.buildWind(now);
      this.nextGust = now + 1 + this.random() * 3;
      this.nextBird = now + 1.5 + this.random() * 3;
      this.nextRustle = now + 3 + this.random() * 5;
    }
    this.stopAt = Infinity;
    holdAt(this.fader.gain, now);
    this.fader.gain.linearRampToValueAtTime(1, now + Math.max(0.05, fade));
    this.update();
    if (this.autoTick && !this.timer) this.timer = setInterval(() => this.update(), TICK_MS);
  }

  /** Fades out, then stops all work. */
  stop(fade = 2): void {
    if (this.disposed || !this.running) return;
    const now = this.ctx.currentTime;
    const until = now + Math.max(0.05, fade);
    if (until >= this.stopAt) return;
    holdAt(this.fader.gain, now);
    this.fader.gain.linearRampToValueAtTime(0, until);
    this.stopAt = until;
  }

  /** 0..1: how lively the birds are (0 = none). */
  setLiveliness(amount: number): void {
    const was = this.lively;
    this.lively = Math.max(0, Math.min(1, Number.isFinite(amount) ? amount : 0));
    if (this.running && this.lively > was + 0.2) this.nextBird = Math.min(this.nextBird, this.ctx.currentTime + 1 + this.random() * 2);
  }

  setMuffled(muffled: boolean): void {
    if (this.disposed || muffled === this.muffled) return;
    this.muffled = muffled;
    const now = this.ctx.currentTime;
    holdAt(this.lowpass.frequency, now);
    holdAt(this.level.gain, now);
    this.lowpass.frequency.setTargetAtTime(muffled ? MUFFLED_CUTOFF : this.openCutoff, now, muffled ? 0.08 : 0.12);
    this.level.gain.setTargetAtTime(muffled ? LEVEL * MUFFLED_LEVEL : LEVEL, now, 0.1);
  }

  /** Schedules the next ~0.3 s of gusts, rustles and birds. Called by its own timer (autoTick) or by hand. */
  update(): void {
    if (this.disposed || !this.running || this.ctx.state === "closed") return;
    const now = this.ctx.currentTime;
    if (now >= this.stopAt) {
      this.teardown(now);
      return;
    }
    const gap = this.lastTick >= 0 ? now - this.lastTick : 0;
    this.lastTick = now;
    const horizon = Math.min(this.stopAt, now + Math.min(1.2, Math.max(LOOKAHEAD, gap * 1.5)));
    const rnd = this.random;
    while (this.nextGust < horizon) {
      const t = Math.max(this.nextGust, now + 0.01);
      this.nextGust = t + this.gust(t) + 1 + rnd() * 6;
    }
    while (this.nextRustle < horizon) {
      const t = Math.max(this.nextRustle, now + 0.01);
      this.rustle(t, 0.4 + rnd() * 0.6);
      this.nextRustle = t + 3 + rnd() * 9;
    }
    while (this.nextBird < horizon) {
      const t = Math.max(this.nextBird, now + 0.01);
      if (this.lively < 0.02) {
        this.nextBird = t + 2;
        continue;
      }
      const length = this.birdSequence(t);
      // 2–9 s between birds when fully lively, rarer as it calms down.
      this.nextBird = t + Math.max(length * 0.6, (2 + rnd() * 7) / (0.2 + 0.8 * this.lively));
    }
    for (let i = this.sounds.length - 1; i >= 0; i--) {
      const s = this.sounds[i]!;
      if (s.end + 0.05 < now) {
        for (const n of s.nodes) n.disconnect();
        this.sounds.splice(i, 1);
      }
    }
  }

  dispose(): void {
    if (this.disposed) return;
    const now = this.ctx.currentTime;
    this.sleep();
    holdAt(this.level.gain, now);
    this.level.gain.linearRampToValueAtTime(0, now + 0.04);
    this.disposed = true;
    const finish = () => {
      this.teardown(this.ctx.currentTime);
      for (const n of this.statics) n.disconnect();
    };
    if (this.ctx.state === "running" && typeof setTimeout === "function") setTimeout(finish, 80);
    else finish();
  }

  private get openCutoff(): number {
    return Math.min(18000, this.ctx.sampleRate * 0.45);
  }

  private sleep(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.lastTick = -1;
  }

  private teardown(now: number): void {
    this.sleep();
    this.running = false;
    this.stopAt = Infinity;
    for (const side of this.wind) {
      try {
        side.src.stop(now);
      } catch {
        /* not started */
      }
      side.src.disconnect();
      side.lp.disconnect();
      side.gain.disconnect();
      side.pan.disconnect();
    }
    this.wind = [];
    for (const s of this.sounds) {
      for (const src of s.sources) {
        try {
          if (s.end > now) src.stop(now);
        } catch {
          /* not started */
        }
      }
      for (const n of s.nodes) n.disconnect();
    }
    this.sounds = [];
  }

  private buildWind(now: number): void {
    const ctx = this.ctx;
    const buffer = this.bufs.wind;
    this.wind = [-0.6, 0.6].map((pan, i) => {
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = true;
      src.playbackRate.value = i ? 0.89 : 1;
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.Q.value = 0;
      lp.frequency.value = WIND_CUTOFF;
      const gain = ctx.createGain();
      gain.gain.value = 1;
      const p = panner(ctx, pan);
      src.connect(lp).connect(gain).connect(p).connect(this.windHp);
      src.start(now, i ? buffer.duration * 0.47 : 0);
      return { src, lp, gain, pan: p };
    });
  }

  /** A gust: the wind swells and brightens, one side a little before the other. Returns its length. */
  private gust(t: number): number {
    const rnd = this.random;
    const strength = 0.25 + rnd() * 0.75;
    const length = 3 + rnd() * 5;
    const rise = length * (0.3 + rnd() * 0.2);
    const lag = (rnd() < 0.5 ? -1 : 1) * (0.2 + rnd() * 0.6);
    this.wind.forEach((side, i) => {
      const at = t + (i === 0 ? Math.max(0, -lag) : Math.max(0, lag));
      side.lp.frequency.setTargetAtTime(WIND_CUTOFF * (1.5 + 2.4 * strength), at, rise / 3);
      side.lp.frequency.setTargetAtTime(WIND_CUTOFF * (0.85 + rnd() * 0.3), at + rise, (length - rise) / 3);
      side.gain.gain.setTargetAtTime(1.2 + 1.1 * strength, at, rise / 3);
      side.gain.gain.setTargetAtTime(0.8 + rnd() * 0.35, at + rise, (length - rise) / 3);
    });
    this.onSound?.({ kind: "gust", time: t, duration: length, pan: lag < 0 ? -0.5 : 0.5, distant: false });
    // The leaves answer a strong gust.
    if (strength > 0.45 && rnd() < 0.75) this.rustle(t + rise * 0.7, strength);
    return length;
  }

  /** Leaves rustling: a stretch of the crackle texture through a band-pass, swelling and settling. */
  private rustle(t: number, strength: number): void {
    const ctx = this.ctx;
    const rnd = this.random;
    const buffer = this.bufs.rustle;
    const dur = 0.5 + rnd() * 1.1;
    const rate = 0.8 + rnd() * 0.4;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = rate;
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = 2200 + rnd() * 2600;
    bp.Q.value = 0.7;
    const g = ctx.createGain();
    const peak = RUSTLE_LEVEL * strength;
    g.gain.setValueAtTime(0, t);
    // Two or three swells, like a branch moving.
    const swells = 2 + Math.floor(rnd() * 2);
    for (let k = 0; k < swells; k++) {
      const a = t + (dur * (k + 0.5)) / swells;
      g.gain.linearRampToValueAtTime(peak * (0.55 + rnd() * 0.45), a);
      if (k < swells - 1) g.gain.linearRampToValueAtTime(peak * 0.25, a + dur / swells / 2);
    }
    g.gain.linearRampToValueAtTime(0, t + dur);
    const pan = rnd() * 1.6 - 0.8;
    const p = panner(ctx, pan);
    const distant = rnd() < 0.3;
    src.connect(bp).connect(g).connect(p).connect(distant ? this.far : this.near);
    const maxOffset = Math.max(0, buffer.duration - dur * rate - 0.05);
    src.start(t, rnd() * maxOffset);
    src.stop(t + dur + 0.02);
    this.sounds.push({ end: t + dur + 0.02, sources: [src], nodes: [src, bp, g, p] });
    this.onSound?.({ kind: "rustle", time: t, duration: dur, pan, distant });
  }

  /** One bird calling once to three times. Returns how long it lasts. */
  private birdSequence(t: number): number {
    const ctx = this.ctx;
    const rnd = this.random;
    const lively = this.lively;
    // Calmer birds dominate as it gets quieter (dusk, menu).
    const weights: [BirdSpecies, number][] = [
      ["twoNote", 1],
      ["trill", 0.8 * lively],
      ["warble", 1 * lively],
      ["chirps", 1 * lively],
      ["coo", 0.45 + 0.6 * (1 - lively)],
    ];
    let r = rnd() * weights.reduce((a, [, w]) => a + w, 0);
    let species: BirdSpecies = "twoNote";
    for (const [s, w] of weights) {
      r -= w;
      if (r <= 0) {
        species = s;
        break;
      }
    }
    const distant = species === "coo" || rnd() < 0.35;
    const pan = (rnd() * 2 - 1) * (distant ? 0.9 : 0.75);
    const pitch = 0.9 + rnd() * 0.2;
    const amp = BIRD_LEVEL * (0.6 + 0.4 * rnd()) * (0.75 + 0.25 * lively) * (distant ? 0.55 : 1);
    const osc = ctx.createOscillator();
    osc.type = species === "coo" ? "triangle" : "sine";
    const g = ctx.createGain();
    g.gain.value = 0;
    const p = panner(ctx, pan);
    osc.connect(g).connect(p).connect(distant ? this.far : this.near);
    const beak: Beak = { f: osc.frequency, g: g.gain };
    const repeats = species === "trill" || species === "warble" ? 1 + Math.floor(rnd() * 2) : species === "chirps" ? 1 : 2 + Math.floor(rnd() * 2);
    const motif = this.motif(pitch);
    let at = t;
    let end = t;
    for (let k = 0; k < repeats; k++) {
      end = this.call(species, beak, at, pitch * (1 + (rnd() - 0.5) * 0.03), amp * (0.85 + rnd() * 0.3), motif, k) + 0.02;
      at = end + (species === "coo" ? 0.9 + rnd() * 0.6 : 0.5 + rnd() * 1.1);
    }
    osc.start(t);
    osc.stop(end);
    this.sounds.push({ end, sources: [osc], nodes: [osc, g, p] });
    this.onSound?.({ kind: "bird", species, time: t, duration: end - t, pan, distant });
    return end - t;
  }

  /** A short song phrase for warblers: pitches and lengths. */
  private motif(pitch: number): { f: number; d: number; flick: boolean }[] {
    const rnd = this.random;
    const n = 5 + Math.floor(rnd() * 4);
    return Array.from({ length: n }, () => ({ f: (2300 + rnd() * 2000) * pitch, d: 0.06 + rnd() * 0.08, flick: rnd() < 0.35 }));
  }

  /** One call of a species from `t`; returns when it ends. */
  private call(species: BirdSpecies, b: Beak, t: number, p: number, a: number, motif: readonly { f: number; d: number; flick: boolean }[], repeat: number): number {
    const rnd = this.random;
    const { f, g } = b;
    switch (species) {
      case "twoNote": {
        // "tee-yoo": a high whistle, then a lower, falling one.
        const f1 = 3300 * p;
        const f2 = 2650 * p;
        f.setValueAtTime(f1 * 1.04, t);
        f.linearRampToValueAtTime(f1 * 0.97, t + 0.16);
        g.setValueAtTime(0, t);
        g.linearRampToValueAtTime(a, t + 0.02);
        g.linearRampToValueAtTime(a * 0.7, t + 0.13);
        g.linearRampToValueAtTime(0, t + 0.17);
        const t2 = t + 0.23;
        f.setValueAtTime(f2 * 1.02, t2);
        f.linearRampToValueAtTime(f2 * 1.06, t2 + 0.04);
        f.linearRampToValueAtTime(f2 * 0.88, t2 + 0.3);
        g.setValueAtTime(0, t2);
        g.linearRampToValueAtTime(a * 0.9, t2 + 0.025);
        g.linearRampToValueAtTime(a * 0.55, t2 + 0.24);
        g.linearRampToValueAtTime(0, t2 + 0.31);
        return t2 + 0.31;
      }
      case "trill": {
        // A rapid run of falling syllables that swells and sinks.
        const n = 10 + Math.floor(rnd() * 11);
        const rate = 16 + rnd() * 7;
        g.setValueAtTime(0, t);
        for (let k = 0; k < n; k++) {
          const ts = t + k / rate;
          const hi = 4300 * p * (1 - (0.12 * k) / n);
          f.setValueAtTime(hi, ts);
          f.exponentialRampToValueAtTime(hi * 0.72, ts + 0.75 / rate);
          const ak = a * 0.8 * (0.4 + 0.6 * Math.sin((Math.PI * (k + 0.5)) / n));
          g.setValueAtTime(0, ts);
          g.linearRampToValueAtTime(ak, ts + 0.22 / rate);
          g.linearRampToValueAtTime(0, ts + 0.82 / rate);
        }
        return t + n / rate;
      }
      case "warble": {
        // A connected song phrase with glides and flicks (sometimes shortened on the repeat).
        const notes = repeat > 0 && rnd() < 0.5 ? motif.slice(0, -1 - Math.floor(rnd() * 2)) : motif;
        let tt = t;
        f.setValueAtTime(notes[0]!.f, tt);
        g.setValueAtTime(0, tt);
        for (const n of notes) {
          f.linearRampToValueAtTime(n.f, tt + 0.02);
          f.linearRampToValueAtTime(n.f * (n.flick ? 1.18 : 0.95 + rnd() * 0.08), tt + n.d);
          g.linearRampToValueAtTime(a * 0.75 * (0.6 + 0.4 * rnd()), tt + 0.012);
          g.linearRampToValueAtTime(a * 0.4, tt + n.d - 0.01);
          g.linearRampToValueAtTime(a * 0.06, tt + n.d + 0.012);
          tt += n.d + 0.015 + rnd() * 0.03;
        }
        g.linearRampToValueAtTime(0, tt + 0.02);
        return tt + 0.02;
      }
      case "chirps": {
        // A sparrow-ish burst of quick up-and-down "chip"s.
        const count = 3 + Math.floor(rnd() * 5);
        let ts = t;
        for (let k = 0; k < count; k++) {
          const d = 0.035 + rnd() * 0.02;
          const j = 0.94 + rnd() * 0.12;
          f.setValueAtTime(3600 * p * j, ts);
          f.linearRampToValueAtTime(5300 * p * j, ts + d * 0.4);
          f.exponentialRampToValueAtTime(3900 * p * j, ts + d);
          g.setValueAtTime(0, ts);
          g.linearRampToValueAtTime(a * 0.8, ts + 0.005);
          g.linearRampToValueAtTime(a * 0.25, ts + d * 0.7);
          g.linearRampToValueAtTime(0, ts + d);
          ts += d + 0.06 + rnd() * 0.12;
        }
        return ts;
      }
      case "coo": {
        // A far-off dove: "coo-OOO, coo, coo", soft and hooty.
        const base = 520 * p;
        const parts: [number, number, number, number, number][] = [
          [0, 0.32, 1, 1.06, 0.98],
          [0.45, 0.6, 1.02, 1.12, 0.97],
          [1.25, 0.3, 0.98, 1.01, 0.95],
          [1.7, 0.3, 0.96, 0.99, 0.93],
        ];
        for (const [start, d, from, peak, to] of parts) {
          const ts = t + start;
          f.setValueAtTime(base * from, ts);
          f.linearRampToValueAtTime(base * peak, ts + d * 0.4);
          f.linearRampToValueAtTime(base * to, ts + d);
          g.setValueAtTime(0, ts);
          g.linearRampToValueAtTime(a, ts + 0.06);
          g.linearRampToValueAtTime(a * 0.7, ts + d - 0.08);
          g.linearRampToValueAtTime(0, ts + d);
        }
        return t + 2;
      }
    }
  }
}
