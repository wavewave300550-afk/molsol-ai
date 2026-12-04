import { type SfxName, SFX } from "./sfx.ts";

interface PlayOptions {
  /** Pitch multiplier (1 = normal). A little randomness is added automatically. */
  pitch?: number;
  /** Volume multiplier. */
  volume?: number;
  /** Stereo pan, -1 (left) to 1 (right). */
  pan?: number;
}

/** Minimum gap between two plays of the same sound, so a volley doesn't turn into noise. */
const MIN_GAP: Record<SfxName, number> = {
  shoot: 0.04,
  impact: 0.035,
  bite: 0.06,
  plantDeath: 0.15,
  zombieDeath: 0.15,
  collect: 0.05,
  energyIn: 0.07,
  budAppear: 0.5,
  denied: 0.25,
  plant: 0.1,
  lanternRelease: 0.12,
  waveStart: 1,
  bigWave: 1.5,
  finalWave: 1.5,
  levelStart: 0.5,
  victory: 1,
  defeat: 1,
  star: 0.08,
  uiTap: 0.04,
};
const MAX_VOICES = 16;

/**
 * Tiny synthesiser for the game's sound effects: every sound is generated with
 * Web Audio nodes (no audio files to download). Browsers only allow sound
 * after a user gesture, so the engine wakes up on the first tap/click/key and
 * quietly ignores requests until then. Identical sounds are rate-limited and
 * the number of simultaneous voices is capped for mobile.
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private readonly last = new Map<SfxName, number>();
  private voices = 0;
  private mutedState = false;
  /** How many sounds were actually started (for tests and diagnostics). */
  readonly stats = Object.fromEntries(Object.keys(SFX).map((name) => [name, 0])) as Record<SfxName, number>;
  private readonly abort = new AbortController();
  private readonly volume: number;

  constructor(volume = 0.55) {
    this.volume = volume;
    if (typeof window === "undefined") return;
    const wake = () => this.unlock();
    for (const type of ["pointerdown", "keydown", "touchend"]) {
      window.addEventListener(type, wake, { signal: this.abort.signal, passive: true });
    }
  }

  get muted(): boolean {
    return this.mutedState;
  }

  setMuted(muted: boolean): void {
    this.mutedState = muted;
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(muted ? 0 : this.volume, this.ctx.currentTime, 0.03);
  }

  /** Creates/resumes the audio context; must be called from a user gesture. */
  unlock(): void {
    if (typeof window === "undefined") return;
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    if (!this.ctx) {
      this.ctx = new Ctor();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.mutedState ? 0 : this.volume;
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -16;
      comp.ratio.value = 4;
      this.master.connect(comp).connect(this.ctx.destination);
      this.noise = this.ctx.createBuffer(1, this.ctx.sampleRate, this.ctx.sampleRate);
      const data = this.noise.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
  }

  get ready(): boolean {
    return !!this.ctx && this.ctx.state === "running";
  }

  play(name: SfxName, options: PlayOptions = {}): boolean {
    if (!this.ctx || !this.master || !this.noise || this.mutedState || this.ctx.state !== "running") return false;
    const now = this.ctx.currentTime;
    if (now - (this.last.get(name) ?? -1) < MIN_GAP[name]) return false;
    if (this.voices >= MAX_VOICES) return false;
    this.last.set(name, now);
    const out = this.ctx.createGain();
    out.gain.value = options.volume ?? 1;
    let tail: AudioNode = out;
    if (options.pan && this.ctx.createStereoPanner) {
      const panner = this.ctx.createStereoPanner();
      panner.pan.value = Math.max(-1, Math.min(1, options.pan));
      out.connect(panner);
      tail = panner;
    }
    tail.connect(this.master);
    const pitch = (options.pitch ?? 1) * (0.93 + Math.random() * 0.14);
    const duration = SFX[name]({ ctx: this.ctx, out, noise: this.noise, at: now + 0.005, pitch });
    this.voices++;
    this.stats[name]++;
    window.setTimeout(() => {
      this.voices--;
      tail.disconnect();
    }, (duration + 0.1) * 1000);
    return true;
  }

  dispose(): void {
    this.abort.abort();
    void this.ctx?.close();
  }
}
