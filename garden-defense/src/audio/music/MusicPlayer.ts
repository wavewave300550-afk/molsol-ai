import { type Kit, waves } from "./band.ts";
import { sampleBank } from "./samples.ts";
import { holdAt, type NoteInfo, TrackInstance, VoicePool } from "./scheduler.ts";
import { GARDEN } from "./songs/garden.ts";
import { MENU } from "./songs/menu.ts";
import { DEFEAT, VICTORY } from "./songs/stingers.ts";
import type { Intensity, PieceDef } from "./types.ts";

export type { NoteInfo } from "./scheduler.ts";

export type MusicTrack = "menu" | "garden";
export type MusicStinger = "victory" | "defeat";

export interface MusicOptions {
  random?: () => number;
  /** Default true in browsers: the player runs its own scheduling timer. Otherwise call update() often (every frame). */
  autoTick?: boolean;
  /** Diagnostics: called for every note as it is scheduled. */
  onNote?: (note: NoteInfo) => void;
}

const TRACKS: Readonly<Record<MusicTrack, PieceDef>> = { menu: MENU, garden: GARDEN };
const STINGERS: Readonly<Record<MusicStinger, PieceDef>> = { victory: VICTORY, defeat: DEFEAT };

/** Output level of the player (sets the overall loudness, about -20 dBFS RMS at intensity 0). */
const LEVEL = 0.95;
/** Muffled (pause menu): about -8 dB, low-passed. */
const MUFFLED_LEVEL = 0.4;
const MUFFLED_CUTOFF = 600;
/** How far ahead notes are created, in seconds (stretched if updates come late). */
const LOOKAHEAD = 0.25;
const MAX_LOOKAHEAD = 1;
const TICK_MS = 40;

/**
 * A transparent safety limiter for rare peaks: linear up to -9 dBFS, then a
 * smooth knee that never exceeds -6.5 dBFS.
 */
function softKnee(): Float32Array<ArrayBuffer> {
  const n = 2048;
  const curve = new Float32Array(n);
  const knee = 0.355;
  const ceiling = 0.47;
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    const a = Math.abs(x);
    const y = a <= knee ? a : knee + (ceiling - knee) * Math.tanh((a - knee) / (ceiling - knee));
    curve[i] = Math.sign(x) * y;
  }
  return curve;
}

/**
 * The soundtrack: looping tracks with crossfades, intensity layers on a
 * shared bar clock, one-shot stingers and a pause-menu muffle. Every note is
 * synthesised live (see band.ts and samples.ts); notes are created just
 * before they sound (about 0.25 s ahead) and disconnected once finished.
 *
 * Signal flow: tracks (each with its own fade gain) -> mix -> muffle
 * low-pass -> level -> soft-knee safety shaper -> `output`, with a small
 * filtered feedback-delay "room" fed by per-instrument sends.
 */
export class MusicPlayer {
  private readonly ctx: BaseAudioContext;
  private readonly kit: Kit;
  private readonly pool = new VoicePool();
  private readonly mix: GainNode;
  private readonly lowpass: BiquadFilterNode;
  private readonly level: GainNode;
  private readonly statics: AudioNode[] = [];
  private readonly autoTick: boolean;
  private readonly onNote?: (note: NoteInfo) => void;
  private current: TrackInstance | null = null;
  private stinger: TrackInstance | null = null;
  private fading: TrackInstance[] = [];
  private trackName: MusicTrack | null = null;
  private intensityLevel: Intensity = 0;
  private muffled = false;
  private timer: ReturnType<typeof setInterval> | null = null;
  private lastTick = -1;
  private disposed = false;

  constructor(ctx: BaseAudioContext, output: AudioNode, options: MusicOptions = {}) {
    this.ctx = ctx;
    this.onNote = options.onNote;
    this.autoTick = options.autoTick ?? (typeof window !== "undefined" && typeof setInterval === "function");
    this.mix = ctx.createGain();
    this.lowpass = ctx.createBiquadFilter();
    this.lowpass.type = "lowpass";
    this.lowpass.Q.value = 0;
    this.lowpass.frequency.value = this.openCutoff;
    this.level = ctx.createGain();
    this.level.gain.value = LEVEL;
    const safety = ctx.createWaveShaper();
    safety.curve = softKnee();
    this.mix.connect(this.lowpass).connect(this.level).connect(safety).connect(output);
    const room = this.buildRoom();
    this.statics.push(this.mix, this.lowpass, this.level, safety);
    this.kit = { bank: sampleBank(ctx), waves: waves(ctx), room, random: options.random ?? Math.random };
  }

  /** The looping track playing (or fading in), or null. */
  get track(): MusicTrack | null {
    return this.trackName;
  }

  get intensity(): Intensity {
    return this.intensityLevel;
  }

  /** Crossfades to a looping track (null = fade to silence). Asking for the track already playing does nothing. */
  play(track: MusicTrack | null, fade = 1.2): void {
    if (this.disposed || track === this.trackName) return;
    const now = this.ctx.currentTime;
    fade = Math.max(0.02, fade);
    this.retire(now, fade);
    this.trackName = track;
    if (track) this.current = new TrackInstance(this.ctx, this.mix, this.kit, this.pool, TRACKS[track], now + 0.05, fade, this.onNote);
    this.wake();
  }

  /** 0 calm, 1 big wave, 2 final wave. Layers change on the next bar line. */
  setIntensity(level: Intensity): void {
    this.intensityLevel = level >= 2 ? 2 : level >= 1 ? 1 : 0;
  }

  /** Fades out any loop quickly and plays a piece once. Returns its length in seconds (until silence). */
  playStinger(name: MusicStinger): number {
    if (this.disposed) return 0;
    const now = this.ctx.currentTime;
    this.retire(now, 0.35);
    this.trackName = null;
    const piece = STINGERS[name];
    const start = now + 0.1;
    this.stinger = new TrackInstance(this.ctx, this.mix, this.kit, this.pool, piece, start, 0.005, this.onNote);
    this.wake();
    return this.stinger.end - now;
  }

  /** Pause menu: muffled and quieter while keeping time; false restores smoothly. */
  setMuffled(muffled: boolean): void {
    if (this.disposed || muffled === this.muffled) return;
    this.muffled = muffled;
    const now = this.ctx.currentTime;
    holdAt(this.lowpass.frequency, now);
    holdAt(this.level.gain, now);
    this.lowpass.frequency.setTargetAtTime(muffled ? MUFFLED_CUTOFF : this.openCutoff, now, muffled ? 0.08 : 0.12);
    this.level.gain.setTargetAtTime(muffled ? LEVEL * MUFFLED_LEVEL : LEVEL, now, 0.1);
  }

  /** Creates the notes due in the next ~0.25 s. Called by the player's timer (autoTick) or by hand. */
  update(): void {
    if (this.disposed || this.ctx.state === "closed") return;
    const now = this.ctx.currentTime;
    const tracks = this.tracks();
    if (!tracks.length) {
      this.pool.prune(now);
      if (this.pool.size === 0) this.sleep();
      return;
    }
    const gap = this.lastTick >= 0 ? now - this.lastTick : 0;
    this.lastTick = now;
    const horizon = now + Math.min(MAX_LOOKAHEAD, Math.max(LOOKAHEAD, gap * 1.5));
    for (const t of tracks) t.update(now, horizon, this.intensityLevel);
    for (const t of tracks) {
      if (!t.finished(now)) continue;
      t.kill(now);
      if (t === this.current) {
        this.current = null;
        this.trackName = null;
      }
      if (t === this.stinger) this.stinger = null;
      this.fading = this.fading.filter((f) => f !== t);
    }
    this.pool.prune(now);
  }

  /** Stops everything (quick fade) and releases all nodes and timers. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.sleep();
    const now = this.ctx.currentTime;
    holdAt(this.level.gain, now);
    this.level.gain.linearRampToValueAtTime(0, now + 0.04);
    const tracks = this.tracks();
    this.current = null;
    this.stinger = null;
    this.fading = [];
    this.trackName = null;
    // Once the fade is done, cut every note and let go of all the nodes.
    const finish = () => {
      const at = this.ctx.currentTime;
      this.pool.kill(null, at);
      for (const t of tracks) t.kill(at);
      for (const n of this.statics) n.disconnect();
    };
    if (this.ctx.state === "running" && typeof setTimeout === "function") setTimeout(finish, 80);
    else finish();
  }

  private get openCutoff(): number {
    return Math.min(18000, this.ctx.sampleRate * 0.45);
  }

  private tracks(): TrackInstance[] {
    const list = [...this.fading];
    if (this.current) list.push(this.current);
    if (this.stinger) list.push(this.stinger);
    return list;
  }

  /** Fades out whatever is playing. */
  private retire(now: number, fade: number): void {
    for (const t of [this.current, this.stinger]) {
      if (!t) continue;
      t.fadeOut(now, t === this.stinger ? Math.min(fade, 0.3) : fade);
      this.fading.push(t);
    }
    this.current = null;
    this.stinger = null;
  }

  private wake(): void {
    this.update();
    if (this.autoTick && !this.timer && !this.disposed) this.timer = setInterval(() => this.update(), TICK_MS);
  }

  private sleep(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.lastTick = -1;
  }

  /**
   * A small, dark "room": two filtered feedback delays (left and right) fed by
   * each instrument's send. Cheap (no convolver) and static.
   */
  private buildRoom(): AudioNode {
    const ctx = this.ctx;
    const input = ctx.createGain();
    const hp = ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 280;
    const wet = ctx.createGain();
    wet.gain.value = 0.55;
    input.connect(hp);
    this.statics.push(input, hp, wet);
    for (const [time, cutoff, pan] of [
      [0.067, 2600, -0.65],
      [0.103, 2100, 0.65],
    ] as const) {
      const delay = ctx.createDelay(0.5);
      delay.delayTime.value = time;
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = cutoff;
      lp.Q.value = 0;
      const fb = ctx.createGain();
      fb.gain.value = 0.36;
      hp.connect(delay).connect(lp).connect(fb).connect(delay);
      let tail: AudioNode = lp;
      if (typeof ctx.createStereoPanner === "function") {
        const p = ctx.createStereoPanner();
        p.pan.value = pan;
        lp.connect(p);
        tail = p;
        this.statics.push(p);
      }
      tail.connect(wet);
      this.statics.push(delay, lp, fb);
    }
    wet.connect(this.mix);
    return input;
  }
}
