// Procedural audio engine for Dungeon Overlord (Web Audio API, no audio files).
//
// Graph:  music layers ─▶ musicBus ─▶ duck ─┐
//         sfx voices ───▶ sfxBus ───────────┼─▶ master ─▶ compressor ─▶ destination
//         ambience ─────▶ ambientBus ───────┤
//         sends ────────▶ convolver (cave) ─┘
import type { AudioEngine, MusicMode, SfxName, SfxOpts } from './api';
import { Ambience } from './ambient';
import { MusicLayer } from './music';
import { DUCKING, SFX } from './sfx';
import { caveImpulse, Synth } from './synth';

const MAX_PER_NAME = 4;
const MIN_GAP = 0.04;
const MAX_VOICES = 32;
const FADE = 1.5;

type Ctor = typeof AudioContext;

class Engine implements AudioEngine {
  private ctx: AudioContext | null = null;
  private failed = false;
  private musicBus!: GainNode;
  private duck!: GainNode;
  private sfxBus!: GainNode;
  private ambientBus!: GainNode;
  private musicRev!: GainNode;
  private sfxRev!: GainNode;
  private ambientRev!: GainNode;
  private musicVol = 0.7;
  private sfxVol = 0.8;
  private mode: MusicMode = 'none';
  private layers: MusicLayer[] = [];
  private current: MusicLayer | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private ambience: Ambience | null = null;
  private wantAmbient = false;
  private perName = new Map<string, { last: number; ends: number[] }>();
  private allEnds: number[] = [];
  private suspended = false;

  unlock(): void {
    if (this.failed) return;
    try {
      if (!this.ctx) {
        const w = window as unknown as { AudioContext?: Ctor; webkitAudioContext?: Ctor };
        const AC = w.AudioContext ?? w.webkitAudioContext;
        if (!AC) { this.failed = true; return; }
        this.ctx = new AC({ latencyHint: 'interactive' });
        this.build(this.ctx);
      }
      const ctx = this.ctx;
      if (ctx.state !== 'running' && !this.suspended) void ctx.resume().catch(() => undefined);
      // iOS: a buffer started inside the gesture unlocks output
      const b = ctx.createBuffer(1, 1, 22050);
      const src = ctx.createBufferSource();
      src.buffer = b;
      src.connect(ctx.destination);
      src.start(0);
    } catch {
      this.failed = true;
      this.ctx = null;
    }
  }

  private build(ctx: AudioContext): void {
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.knee.value = 10;
    comp.ratio.value = 4;
    comp.attack.value = 0.004;
    comp.release.value = 0.2;
    comp.connect(ctx.destination);
    const master = ctx.createGain();
    master.gain.value = 0.9;
    master.connect(comp);

    const conv = ctx.createConvolver();
    conv.buffer = caveImpulse(ctx, 2.5, 2.8);
    const revRet = ctx.createGain();
    revRet.gain.value = 0.55;
    conv.connect(revRet);
    revRet.connect(master);

    this.duck = ctx.createGain();
    this.duck.connect(master);
    this.musicBus = ctx.createGain();
    this.musicBus.connect(this.duck);
    this.sfxBus = ctx.createGain();
    this.sfxBus.connect(master);
    this.ambientBus = ctx.createGain();
    this.ambientBus.gain.value = 0;
    this.ambientBus.connect(master);

    this.musicRev = ctx.createGain();
    this.musicRev.connect(conv);
    this.sfxRev = ctx.createGain();
    this.sfxRev.connect(conv);
    this.ambientRev = ctx.createGain();
    this.ambientRev.connect(conv);

    this.applyVolumes(true);
    this.ambience = new Ambience(ctx, this.ambientBus, this.ambientRev);

    // pending requests made before the unlock
    const m = this.mode;
    this.mode = 'none';
    if (m !== 'none') this.playMusic(m);
    if (this.wantAmbient) { this.wantAmbient = false; this.setAmbient(true); }
  }

  private applyVolumes(instant = false): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    const mv = this.musicVol * this.musicVol * 0.55;
    const sv = this.sfxVol * this.sfxVol * 0.85;
    const set = (p: AudioParam, v: number) => (instant ? p.setValueAtTime(v, now) : p.setTargetAtTime(v, now, 0.05));
    set(this.musicBus.gain, mv);
    set(this.musicRev.gain, mv);
    set(this.sfxBus.gain, sv);
    set(this.sfxRev.gain, sv);
    const amb = this.wantAmbient ? this.sfxVol * 0.9 : 0;
    set(this.ambientRev.gain, amb * 0.6);
    if (instant) this.ambientBus.gain.setValueAtTime(amb, now);
    else this.ambientBus.gain.setTargetAtTime(amb, now, 0.6);
  }

  setMusicVolume(v: number): void {
    this.musicVol = Math.max(0, Math.min(1, v));
    this.applyVolumes();
  }

  setSfxVolume(v: number): void {
    this.sfxVol = Math.max(0, Math.min(1, v));
    this.applyVolumes();
  }

  playMusic(mode: MusicMode): void {
    if (mode === this.mode) return;
    this.mode = mode;
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    if (this.current) this.current.fade(0, now, FADE);
    this.current = null;
    if (mode !== 'none') {
      const layer = new MusicLayer(ctx, mode, this.musicBus, this.musicRev, now + 0.08);
      layer.fade(1, now, FADE);
      this.layers.push(layer);
      this.current = layer;
    }
    this.ensureTimer();
  }

  private ensureTimer(): void {
    if (this.timer !== null) return;
    this.timer = setInterval(() => this.tick(), 100);
    this.tick();
  }

  private tick(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    for (const l of this.layers) l.schedule(now + 0.3, now);
    const alive: MusicLayer[] = [];
    for (const l of this.layers) {
      if (l !== this.current && now > l.deadAt) l.disconnect();
      else alive.push(l);
    }
    this.layers = alive;
    if (!this.layers.length && this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  sfx(name: SfxName, opts?: SfxOpts): void {
    const ctx = this.ctx;
    if (!ctx || this.suspended || ctx.state === 'closed') return;
    const fn = SFX[name];
    if (!fn) return;
    const now = ctx.currentTime;
    let rec = this.perName.get(name);
    if (!rec) { rec = { last: -1, ends: [] }; this.perName.set(name, rec); }
    if (now - rec.last < MIN_GAP) return;
    rec.ends = rec.ends.filter((e) => e > now);
    if (rec.ends.length >= MAX_PER_NAME) return;
    this.allEnds = this.allEnds.filter((e) => e > now);
    if (this.allEnds.length >= MAX_VOICES) return;

    const vol = Math.max(0, Math.min(2, opts?.volume ?? 1));
    if (vol <= 0.001) return;
    const voice = ctx.createGain();
    voice.gain.value = vol;
    const revVoice = ctx.createGain();
    revVoice.gain.value = vol;
    revVoice.connect(this.sfxRev);
    let panner: StereoPannerNode | null = null;
    const pan = opts?.pan ?? 0;
    if (pan !== 0 && typeof ctx.createStereoPanner === 'function') {
      panner = ctx.createStereoPanner();
      panner.pan.value = Math.max(-1, Math.min(1, pan));
      voice.connect(panner);
      panner.connect(this.sfxBus);
    } else {
      voice.connect(this.sfxBus);
    }
    let dur = 0.5;
    try {
      dur = fn(new Synth(ctx, voice, revVoice), now + 0.005, Math.max(0.25, Math.min(4, opts?.pitch ?? 1)));
    } catch {
      // a malformed automation should never take the game down
    }
    const end = now + dur;
    rec.last = now;
    rec.ends.push(end);
    this.allEnds.push(end);
    const d = DUCKING[name];
    if (d !== undefined) this.duckMusic(d, dur);
    setTimeout(() => {
      voice.disconnect();
      revVoice.disconnect();
      panner?.disconnect();
    }, (dur + 3) * 1000);
  }

  private duckMusic(level: number, dur: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    const g = this.duck.gain;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.linearRampToValueAtTime(level, now + 0.12);
    g.setValueAtTime(level, now + Math.max(0.2, dur * 0.7));
    g.linearRampToValueAtTime(1, now + dur + 0.8);
  }

  setAmbient(on: boolean): void {
    if (on === this.wantAmbient) return;
    this.wantAmbient = on;
    if (!this.ctx || !this.ambience) return;
    if (on) this.ambience.start();
    else this.ambience.stop();
    this.applyVolumes();
  }

  suspend(): void {
    this.suspended = true;
    if (this.ctx && this.ctx.state === 'running') void this.ctx.suspend().catch(() => undefined);
  }

  resume(): void {
    this.suspended = false;
    if (this.ctx && this.ctx.state !== 'running') void this.ctx.resume().catch(() => undefined);
  }
}

export const audio: AudioEngine = new Engine();
