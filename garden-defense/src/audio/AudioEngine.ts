import { DEFAULT_GAP, SFX, SFX_GAP, type SfxName } from "./sfx.ts";

export interface PlayOptions {
  /** Pitch multiplier (1 = normal). A little randomness is added automatically. */
  pitch?: number;
  /** Volume multiplier. */
  volume?: number;
  /** Stereo pan, -1 (left) to 1 (right). */
  pan?: number;
  /** Seconds from now (so a sound can land on a beat of an animation). */
  delay?: number;
  /** Exactly the given pitch, without the usual small random variation (slider ticks). */
  steady?: boolean;
}

/** Background chatter that gives way first when lots is going on. */
const AMBIENT_SOUNDS: ReadonlySet<string> = new Set([
  "wandererStep",
  "divaStep",
  "wandererGroan",
  "divaVoice",
  "divaRage",
  "acrobatStep",
  "acrobatVoice",
  "pitcherGurgle",
  "budAppear",
  "trail",
]);
/** Moments that must always be heard, however busy the lawn is. */
const KEY_SOUNDS: ReadonlySet<string> = new Set([
  "divaScream",
  "balsamBurst",
  "pitcherBurp",
  "victory",
  "defeat",
  "bigWave",
  "finalWave",
  "levelStart",
  "unlock",
  "uiTap",
  "uiOpen",
  "uiClose",
  "uiToggle",
  "uiSlider",
  "denied",
  "star",
]);
/** Most sounds at once. Ambient chatter stops at `AMBIENT_VOICES`; key moments may go over by `KEY_EXTRA`. */
const MAX_VOICES = 16;
const AMBIENT_VOICES = 9;
const KEY_EXTRA = 8;

/** The three mix buses: music, sound effects, and the garden ambience (which follows the effects volume). */
export interface AudioBuses {
  readonly context: AudioContext;
  readonly music: GainNode;
  readonly sfx: GainNode;
  readonly ambience: GainNode;
}

type AudioSessionNavigator = Navigator & { audioSession?: { type: string } };

/**
 * The game's sound: a small synthesiser for every effect (Web Audio nodes, no
 * audio files), plus mix buses for the music and the ambience.
 *
 * - Browsers only allow sound after a user gesture. The engine wakes up on
 *   the first touch, click or key (creating the context inside the gesture
 *   and playing a silent buffer, which is what iOS Safari needs) and quietly
 *   ignores requests until then. On iPhone it also asks for "playback" audio,
 *   so sound plays like a video does, and it resumes after interruptions
 *   (calls, Siri, switching apps).
 * - Identical sounds are rate limited, and the number of voices is capped
 *   with priorities: footsteps and mumbling give way first, key moments
 *   (a scream, an explosion, fanfares, buttons) always get through.
 * - Volumes: music and effects have their own levels (0..1, perceptual),
 *   and a master mute.
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private ambienceBus: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private readonly last = new Map<SfxName, number>();
  private voices = 0;
  private mutedState = false;
  private musicLevel = 0.7;
  private sfxLevel = 0.85;
  private readonly readyListeners = new Set<(buses: AudioBuses) => void>();
  /** How many sounds were actually started (for tests and diagnostics). */
  readonly stats = Object.fromEntries(Object.keys(SFX).map((name) => [name, 0])) as Record<SfxName, number>;
  /** Requests turned away by the voice cap. */
  dropped = 0;
  private readonly abort = new AbortController();
  private readonly volume: number;

  constructor(volume = 0.6) {
    this.volume = volume;
    if (typeof window === "undefined") return;
    const wake = () => this.unlock();
    // Every kind of gesture iOS and Android count as "user activation".
    for (const type of ["pointerdown", "pointerup", "touchstart", "touchend", "click", "keydown"]) {
      window.addEventListener(type, wake, { signal: this.abort.signal, passive: true, capture: true });
    }
    // Background tabs and locked phones stay silent (and save battery); sound comes back with the page.
    document.addEventListener(
      "visibilitychange",
      () => {
        if (document.hidden) void this.ctx?.suspend().catch(() => undefined);
        else this.resume();
      },
      { signal: this.abort.signal },
    );
    window.addEventListener("pageshow", () => this.resume(), { signal: this.abort.signal });
  }

  get muted(): boolean {
    return this.mutedState;
  }

  /** Music volume, 0..1. */
  get musicVolume(): number {
    return this.musicLevel;
  }

  /** Sound effects (and ambience) volume, 0..1. */
  get sfxVolume(): number {
    return this.sfxLevel;
  }

  setMuted(muted: boolean): void {
    this.mutedState = muted;
    this.applyLevels();
  }

  setMusicVolume(level: number): void {
    this.musicLevel = clamp01(level);
    this.applyLevels();
  }

  setSfxVolume(level: number): void {
    this.sfxLevel = clamp01(level);
    this.applyLevels();
  }

  /** The mix buses, once sound is running (null before the first gesture). */
  get buses(): AudioBuses | null {
    if (!this.ctx || !this.musicBus || !this.sfxBus || !this.ambienceBus) return null;
    return { context: this.ctx, music: this.musicBus, sfx: this.sfxBus, ambience: this.ambienceBus };
  }

  /** Calls back (once) when the audio context exists, immediately if it already does. */
  onReady(listener: (buses: AudioBuses) => void): () => void {
    const buses = this.buses;
    if (buses) {
      listener(buses);
      return () => undefined;
    }
    this.readyListeners.add(listener);
    return () => this.readyListeners.delete(listener);
  }

  /** Seconds on the audio clock (0 before sound starts). */
  get now(): number {
    return this.ctx?.currentTime ?? 0;
  }

  /** Creates/resumes the audio context; must be called from a user gesture. */
  unlock(): void {
    if (typeof window === "undefined") return;
    if (this.ctx && this.ctx.state === "running") return;
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    let created = false;
    if (!this.ctx) {
      // iPhone: play like media (not silenced like a ringtone), and mix sensibly.
      try {
        const session = (navigator as AudioSessionNavigator).audioSession;
        if (session && session.type !== "playback") session.type = "playback";
      } catch {
        /* not supported */
      }
      try {
        this.ctx = new Ctor({ latencyHint: "interactive" });
      } catch {
        return;
      }
      this.build(this.ctx);
      created = true;
    }
    const ctx = this.ctx;
    // A silent buffer played inside the gesture is what finally unlocks iOS Safari.
    try {
      const blip = ctx.createBufferSource();
      blip.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
      blip.connect(ctx.destination);
      blip.start(0);
    } catch {
      /* ignore */
    }
    if (ctx.state !== "running") void ctx.resume().catch(() => undefined);
    if (created) {
      const buses = this.buses!;
      for (const listener of [...this.readyListeners]) listener(buses);
      this.readyListeners.clear();
    }
  }

  /** Tries to resume after an interruption (works without a gesture on most browsers; gestures retry). */
  private resume(): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state === "running" || ctx.state === "closed") return;
    void ctx.resume().catch(() => undefined);
  }

  private build(ctx: AudioContext): void {
    this.master = ctx.createGain();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.knee.value = 10;
    comp.ratio.value = 4;
    comp.attack.value = 0.004;
    comp.release.value = 0.2;
    this.master.connect(comp).connect(ctx.destination);
    this.musicBus = ctx.createGain();
    this.sfxBus = ctx.createGain();
    this.ambienceBus = ctx.createGain();
    this.musicBus.connect(this.master);
    this.sfxBus.connect(this.master);
    this.ambienceBus.connect(this.sfxBus);
    this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    // Interruptions (a phone call) suspend the context; come back when possible.
    ctx.onstatechange = () => {
      if (ctx.state !== "running" && typeof document !== "undefined" && !document.hidden) window.setTimeout(() => this.resume(), 250);
    };
    this.applyLevels(true);
  }

  private applyLevels(instant = false): void {
    const ctx = this.ctx;
    if (!ctx || !this.master || !this.musicBus || !this.sfxBus) return;
    // Squared: sliders feel even across their range.
    const set = (node: GainNode, value: number) => {
      if (instant) node.gain.value = value;
      else node.gain.setTargetAtTime(value, ctx.currentTime, 0.04);
    };
    set(this.master, this.mutedState ? 0 : this.volume);
    set(this.musicBus, this.musicLevel * this.musicLevel);
    set(this.sfxBus, this.sfxLevel * this.sfxLevel);
  }

  get ready(): boolean {
    return !!this.ctx && this.ctx.state === "running";
  }

  /** Plays a sound effect. Returns false if it was not started (silent, rate limited or too busy). */
  play(name: SfxName, options: PlayOptions = {}): boolean {
    if (!this.ctx || !this.sfxBus || !this.noise || this.mutedState || this.ctx.state !== "running") return false;
    if (this.sfxLevel <= 0.001) return false;
    const now = this.ctx.currentTime;
    const at = now + 0.005 + Math.max(0, options.delay ?? 0);
    if (at - (this.last.get(name) ?? -1) < (SFX_GAP[name] ?? DEFAULT_GAP)) return false;
    const limit = KEY_SOUNDS.has(name) ? MAX_VOICES + KEY_EXTRA : AMBIENT_SOUNDS.has(name) ? AMBIENT_VOICES : MAX_VOICES;
    if (this.voices >= limit) {
      this.dropped++;
      return false;
    }
    this.last.set(name, at);
    const out = this.ctx.createGain();
    out.gain.value = options.volume ?? 1;
    let tail: AudioNode = out;
    if (options.pan && this.ctx.createStereoPanner) {
      const panner = this.ctx.createStereoPanner();
      panner.pan.value = Math.max(-1, Math.min(1, options.pan));
      out.connect(panner);
      tail = panner;
    }
    tail.connect(this.sfxBus);
    const pitch = (options.pitch ?? 1) * (options.steady ? 1 : 0.93 + Math.random() * 0.14);
    const duration = SFX[name]({ ctx: this.ctx, out, noise: this.noise, at, pitch });
    this.voices++;
    this.stats[name]++;
    window.setTimeout(() => {
      this.voices--;
      tail.disconnect();
    }, (duration + (at - now) + 0.1) * 1000);
    return true;
  }

  /** Plays a sound by name if the game has it (for optional, data-driven sounds). */
  playNamed(name: string, options: PlayOptions = {}): boolean {
    return name in SFX ? this.play(name as SfxName, options) : false;
  }

  /** Sounds playing right now. */
  get activeVoices(): number {
    return this.voices;
  }

  dispose(): void {
    this.abort.abort();
    void this.ctx?.close();
  }
}

function clamp01(v: number): number {
  return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0;
}
