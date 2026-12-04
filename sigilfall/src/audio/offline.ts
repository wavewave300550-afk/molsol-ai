/**
 * Offline rendering helpers (tests, tooling, auditioning). Renders through the same master chain
 * (reverb + compressor) as the live game, using OfflineAudioContext.
 */
import type { MusicTrack, SfxName, SfxOptions } from './audio';
import { getSong, SongPlayer, validateSongs } from './music';
import { SFX_NAMES, SfxPlayer } from './sfx';
import { SONGS } from './songs';
import { createMixer } from './synth';

export { SFX_NAMES, validateSongs };
export const MUSIC_TRACKS = Object.keys(SONGS) as MusicTrack[];

type OfflineCtor = typeof OfflineAudioContext;

function makeOffline(seconds: number, sampleRate: number): OfflineAudioContext {
  const w = globalThis as unknown as { OfflineAudioContext?: OfflineCtor; webkitOfflineAudioContext?: OfflineCtor };
  const C = w.OfflineAudioContext ?? w.webkitOfflineAudioContext;
  if (!C) throw new Error('OfflineAudioContext not supported');
  return new C(2, Math.max(1, Math.ceil(seconds * sampleRate)), sampleRate);
}

function render(ctx: OfflineAudioContext): Promise<AudioBuffer> {
  return new Promise<AudioBuffer>((resolve, reject) => {
    ctx.oncomplete = (e) => resolve(e.renderedBuffer);
    try {
      const r = ctx.startRendering() as Promise<AudioBuffer> | undefined;
      if (r && typeof r.then === 'function') r.then(resolve, reject);
    } catch (err) {
      reject(err);
    }
  });
}

export interface OfflineOpts {
  sampleRate?: number;
  musicVolume?: number;
  sfxVolume?: number;
}

/** Render one SFX (default 5 s window, starting at 20 ms). */
export function renderSfx(name: SfxName, opts: SfxOptions & OfflineOpts & { seconds?: number } = {}): Promise<AudioBuffer> {
  const sr = opts.sampleRate ?? 48000;
  const ctx = makeOffline(opts.seconds ?? 5, sr);
  const mix = createMixer(ctx, opts.musicVolume ?? 0.6, opts.sfxVolume ?? 0.9);
  const player = new SfxPlayer(ctx, mix.sfxIn, mix.sfxWet);
  player.play(name, opts, 0.02 + Math.max(0, opts.delay ?? 0));
  return render(ctx);
}

/**
 * Render `seconds` of a music track starting at `startBar`. Notes are scheduled incrementally
 * (OfflineAudioContext.suspend) exactly like the live lookahead scheduler, so render time is a
 * realistic CPU estimate. `solo` keeps only the given part indices.
 */
export function renderMusic(
  track: MusicTrack,
  seconds = 8,
  opts: OfflineOpts & { startBar?: number; solo?: number[] } = {},
): Promise<AudioBuffer> {
  const sr = opts.sampleRate ?? 48000;
  const ctx = makeOffline(seconds, sr);
  const mix = createMixer(ctx, opts.musicVolume ?? 0.6, opts.sfxVolume ?? 0.9);
  const song = getSong(track);
  const player = new SongPlayer(ctx, song, mix.musicIn, mix.musicWet, (opts.startBar ?? 0) * song.stepsPerBar);
  if (opts.solo) {
    const keep = new Set(opts.solo);
    song.parts.forEach((_, i) => {
      if (!keep.has(i)) player.setPartEnabled(i, false);
    });
  }
  const LOOK = 0.2;
  player.start(0.02);
  if (typeof ctx.suspend === 'function') {
    const quantum = 128 / sr;
    player.schedule(0.02 + LOOK, 0);
    for (let k = 1; k * 0.1 < seconds; k++) {
      const at = Math.round((k * 0.1) / quantum) * quantum;
      ctx.suspend(at).then(
        () => {
          player.schedule(at + LOOK, at);
          void ctx.resume();
        },
        () => undefined,
      );
    }
  } else {
    player.schedule(seconds, -Infinity);
  }
  return render(ctx);
}

/** Loop length and structure of every track. */
export function songInfo(): Array<{ track: MusicTrack; bars: number; seconds: number; parts: number; errors: string[] }> {
  return MUSIC_TRACKS.map((t) => {
    const s = getSong(t);
    return { track: t, bars: s.bars, seconds: s.duration, parts: s.parts.length, errors: s.errors };
  });
}
