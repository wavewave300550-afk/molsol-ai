/**
 * Sigilfall audio: synthesized anime-style SFX + procedural fantasy music (Web Audio, no files).
 *
 *   import { audio } from './audio/audio';
 *   window.addEventListener('pointerdown', () => audio.unlock());
 *   audio.music('title');
 *   audio.sfx('confirm');
 *
 * Every method is a silent no-op when Web Audio is unavailable; nothing here throws.
 */
import { type Mixer, createMixer } from './mixer';
import { MusicDirector, musicOutOf } from './music';
import { prewarm } from './samples';
import { SfxPlayer, sfxSampleKeys } from './sfx';

export type SfxName =
  // UI
  | 'tap' | 'confirm' | 'back' | 'tab' | 'error' | 'reward' | 'levelUp' | 'unlock' | 'coin'
  | 'select' | 'panelOpen' | 'panelClose' | 'sparkle' | 'footstep' | 'rarityUp'
  // battle
  | 'swing' | 'slash' | 'heavyHit' | 'hit' | 'crit' | 'arrow' | 'magicCast' | 'magicHit'
  | 'fire' | 'thunder' | 'dark' | 'holy' | 'ice' | 'rift' | 'heal' | 'shield' | 'buff' | 'debuff'
  | 'death' | 'ultReady' | 'cutIn' | 'ultimateBoom' | 'turnStart' | 'stun' | 'advantage'
  | 'victory' | 'defeat'
  | 'whoosh' | 'charge' | 'impact' | 'explosion' | 'beam' | 'shatter' | 'portal' | 'pillar'
  | 'slowmo' | 'finisher'
  // summon
  | 'summonCharge' | 'summonBurst' | 'reveal' | 'revealSSR';

export type MusicTrack = 'title' | 'adventure' | 'battle' | 'boss' | 'tower' | 'summon';

export interface SfxOptions { volume?: number; pitch?: number; delay?: number }

export interface AudioManager {
  /** Must be called from inside a user gesture (pointerdown/touchend/click). Creates/resumes the AudioContext (handle webkitAudioContext + iOS silent-buffer unlock). Safe to call many times. */
  unlock(): void;
  readonly unlocked: boolean;
  sfx(name: SfxName, opts?: SfxOptions): void;          // no-op (no throw) before unlock
  music(track: MusicTrack | null): void;                // crossfade ~1.2s to the new looping track; same track = no-op; null = fade out
  setMusicVolume(v: number): void;                      // 0..1, applies immediately (smoothly)
  setSfxVolume(v: number): void;                        // 0..1
  /** pause everything (e.g. document hidden) / resume */
  setSuspended(s: boolean): void;
}

type Ctor = typeof AudioContext;

function findContextCtor(): Ctor | null {
  try {
    if (typeof window === 'undefined') return null;
    const w = window as unknown as { AudioContext?: Ctor; webkitAudioContext?: Ctor };
    return w.AudioContext ?? w.webkitAudioContext ?? null;
  } catch {
    return null;
  }
}

const clamp01 = (v: number): number => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);
const nowMs = (): number => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now());

class WebAudioManager implements AudioManager {
  private ctx: AudioContext | null = null;
  private mixer: Mixer | null = null;
  private director: MusicDirector | null = null;
  private player: SfxPlayer | null = null;
  private wantedTrack: MusicTrack | null = null;
  private musicVol = 0.6;
  private sfxVol = 0.9;
  private userSuspended = false;
  private hidden = false;
  private everRan = false;
  private lastUnlock = -1e9;
  private failed = false;

  constructor() {
    try {
      if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
        this.hidden = document.visibilityState === 'hidden';
        document.addEventListener('visibilitychange', () => {
          try {
            this.hidden = document.visibilityState === 'hidden';
            this.applyRunState();
          } catch {
            /* ignore */
          }
        });
        // iOS bfcache / app switch
        if (typeof window !== 'undefined') {
          window.addEventListener('pageshow', () => {
            try {
              this.hidden = document.visibilityState === 'hidden';
              this.applyRunState();
            } catch {
              /* ignore */
            }
          });
        }
      }
    } catch {
      /* ignore */
    }
  }

  get unlocked(): boolean {
    return !!this.ctx && (this.everRan || this.ctx.state === 'running');
  }

  unlock(): void {
    try {
      if (this.failed) return;
      if (!this.ctx && !this.create()) return;
      const ctx = this.ctx as AudioContext;
      this.lastUnlock = nowMs();
      if (ctx.state === 'running') {
        this.everRan = true;
        return;
      }
      if (this.userSuspended) return;
      // iOS: playing a (silent) buffer inside the gesture unlocks output
      try {
        const buf = ctx.createBuffer(1, 1, ctx.sampleRate);
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.connect(ctx.destination);
        src.start(0);
      } catch {
        /* ignore */
      }
      this.resumeCtx();
    } catch {
      /* ignore */
    }
  }

  sfx(name: SfxName, opts?: SfxOptions): void {
    try {
      const ctx = this.ctx;
      if (!ctx || !this.player || this.userSuspended || this.hidden) return;
      if (ctx.state !== 'running') {
        // Right after unlock() the context may still be starting: allow sounds from that gesture,
        // otherwise drop them so nothing piles up in a suspended context and bursts later.
        if (ctx.state === 'closed' || nowMs() - this.lastUnlock > 800) return;
      }
      const delay = opts && Number.isFinite(opts.delay) ? Math.max(0, opts.delay as number) : 0;
      this.player.play(name, opts, ctx.currentTime + 0.012 + delay);
    } catch {
      /* ignore */
    }
  }

  music(track: MusicTrack | null): void {
    try {
      this.wantedTrack = track ?? null;
      if (this.director) this.director.play(this.wantedTrack);
    } catch {
      /* ignore */
    }
  }

  setMusicVolume(v: number): void {
    try {
      this.musicVol = clamp01(v);
      this.mixer?.setMusicVolume(this.musicVol);
    } catch {
      /* ignore */
    }
  }

  setSfxVolume(v: number): void {
    try {
      this.sfxVol = clamp01(v);
      this.mixer?.setSfxVolume(this.sfxVol);
    } catch {
      /* ignore */
    }
  }

  setSuspended(s: boolean): void {
    try {
      this.userSuspended = !!s;
      this.applyRunState();
    } catch {
      /* ignore */
    }
  }

  // -------------------------------------------------------------------------------------------

  private create(): boolean {
    const C = findContextCtor();
    if (!C) {
      this.failed = true;
      return false;
    }
    let ctx: AudioContext;
    try {
      ctx = new C({ latencyHint: 'interactive' });
    } catch {
      try {
        ctx = new C();
      } catch {
        this.failed = true;
        return false;
      }
    }
    try {
      const mixer = createMixer(ctx, this.musicVol, this.sfxVol);
      this.ctx = ctx;
      this.mixer = mixer;
      this.player = new SfxPlayer(ctx, mixer);
      this.director = new MusicDirector(ctx, musicOutOf(mixer));
      try {
        prewarm(ctx, sfxSampleKeys());
      } catch {
        /* generated lazily on first use instead */
      }
    } catch {
      this.failed = true;
      try {
        void ctx.close();
      } catch {
        /* ignore */
      }
      return false;
    }
    try {
      ctx.addEventListener('statechange', () => {
        if (ctx.state === 'running') {
          this.everRan = true;
          if (this.userSuspended || this.hidden) this.applyRunState();
        }
      });
    } catch {
      /* old WebKit: no statechange */
    }
    if (this.wantedTrack) this.director?.play(this.wantedTrack);
    return true;
  }

  private resumeCtx(): void {
    const ctx = this.ctx;
    if (!ctx || typeof ctx.resume !== 'function') return;
    try {
      const r = ctx.resume() as Promise<void> | undefined;
      if (r && typeof r.then === 'function') {
        r.then(
          () => {
            if (ctx.state === 'running') {
              this.everRan = true;
              this.director?.tick();
            }
          },
          () => undefined,
        );
      }
    } catch {
      /* ignore */
    }
  }

  private applyRunState(): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state === 'closed') return;
    const shouldRun = !this.userSuspended && !this.hidden;
    if (shouldRun) {
      if (ctx.state !== 'running') this.resumeCtx();
    } else if (ctx.state === 'running' && typeof ctx.suspend === 'function') {
      try {
        const r = ctx.suspend() as Promise<void> | undefined;
        if (r && typeof r.catch === 'function') r.catch(() => undefined);
      } catch {
        /* ignore */
      }
    }
  }
}

function createManager(): AudioManager {
  try {
    return new WebAudioManager();
  } catch {
    const noop = (): void => undefined;
    return { unlock: noop, unlocked: false, sfx: noop, music: noop, setMusicVolume: noop, setSfxVolume: noop, setSuspended: noop };
  }
}

export const audio: AudioManager = createManager();
