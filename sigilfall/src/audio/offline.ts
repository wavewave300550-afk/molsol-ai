/**
 * Offline rendering helpers (tests, tooling, auditioning). Renders through the same master chain
 * (glue compressor, convolution reverbs, limiter) as the live game, using OfflineAudioContext.
 */
import type { MusicTrack, SfxName, SfxOptions } from './audio';
import { createMixer } from './mixer';
import { getSong, musicOutOf, SongPlayer, validateSongs } from './music';
import { bankBytes } from './samples';
import { SFX_CATEGORY, SFX_NAMES, SfxPlayer } from './sfx';
import { SONGS } from './songs';
import { getSourceCount, resetSourceCount } from './synth';

export { SFX_CATEGORY, SFX_NAMES, validateSongs };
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
    let done = false;
    const finish = (b: AudioBuffer): void => {
      if (!done) {
        done = true;
        resolve(b);
      }
    };
    ctx.oncomplete = (e) => finish(e.renderedBuffer);
    try {
      const r = ctx.startRendering() as Promise<AudioBuffer> | undefined;
      if (r && typeof r.then === 'function') r.then(finish, reject);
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
  return renderSfxInfo(name, opts).then((r) => r.buffer);
}

/** Like renderSfx, also reporting how many source nodes (oscillators / buffers) the sound used. */
export function renderSfxInfo(
  name: SfxName,
  opts: SfxOptions & OfflineOpts & { seconds?: number } = {},
): Promise<{ buffer: AudioBuffer; sources: number }> {
  const sr = opts.sampleRate ?? 48000;
  const ctx = makeOffline(opts.seconds ?? 5, sr);
  const mix = createMixer(ctx, opts.musicVolume ?? 0.6, opts.sfxVolume ?? 0.9);
  const player = new SfxPlayer(ctx, mix);
  resetSourceCount();
  player.play(name, opts, 0.02 + Math.max(0, opts.delay ?? 0));
  const sources = getSourceCount();
  return render(ctx).then((buffer) => ({ buffer, sources }));
}

/**
 * Stress test: trigger `names` `count` times each, `spacing` seconds apart (0 = all at once), through
 * one SfxPlayer, to check voice limiting, de-duplication and peak safety. Also reports the most
 * voices / sources alive at once.
 */
export function renderSfxSpam(
  names: SfxName[],
  count: number,
  spacing: number,
  opts: OfflineOpts & { seconds?: number } = {},
): Promise<{ buffer: AudioBuffer; maxVoices: number; maxSources: number }> {
  const sr = opts.sampleRate ?? 48000;
  const ctx = makeOffline(opts.seconds ?? 5, sr);
  const mix = createMixer(ctx, opts.musicVolume ?? 0.6, opts.sfxVolume ?? 0.9);
  const player = new SfxPlayer(ctx, mix);
  let maxVoices = 0;
  let maxSources = 0;
  for (let i = 0; i < count; i++) {
    for (const n of names) {
      player.play(n, undefined, 0.02 + i * spacing);
      maxVoices = Math.max(maxVoices, player.activeVoices);
      maxSources = Math.max(maxSources, player.activeSources);
    }
  }
  return render(ctx).then((buffer) => ({ buffer, maxVoices, maxSources }));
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
  return renderMusicInfo(track, seconds, opts).then((r) => r.buffer);
}

/** Like renderMusic, also reporting sources created and the generated sample-bank size. */
export function renderMusicInfo(
  track: MusicTrack,
  seconds = 8,
  opts: OfflineOpts & { startBar?: number; solo?: number[] } = {},
): Promise<{ buffer: AudioBuffer; sources: number; sampleBytes: number }> {
  const sr = opts.sampleRate ?? 48000;
  const ctx = makeOffline(seconds, sr);
  const mix = createMixer(ctx, opts.musicVolume ?? 0.6, opts.sfxVolume ?? 0.9);
  const song = getSong(track);
  resetSourceCount();
  const player = new SongPlayer(ctx, song, musicOutOf(mix), (opts.startBar ?? 0) * song.stepsPerBar);
  if (opts.solo) {
    const keep = new Set(opts.solo);
    song.parts.forEach((_, i) => {
      if (!keep.has(i)) player.setPartEnabled(i, false);
    });
  }
  const LOOK = 0.25;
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
  return render(ctx).then((buffer) => ({ buffer, sources: getSourceCount(), sampleBytes: bankBytes(ctx) }));
}

/** Form and loop points of every track. */
export function songInfo(): Array<{
  track: MusicTrack;
  bars: number;
  /** full length (intro + loop body) in seconds: where the loop seam is */
  seconds: number;
  /** where playback jumps back to after `seconds` */
  loopStart: number;
  loopSeconds: number;
  bpm: number;
  parts: number;
  errors: string[];
}> {
  return MUSIC_TRACKS.map((t) => {
    const s = getSong(t);
    return {
      track: t,
      bars: s.bars,
      seconds: s.duration,
      loopStart: s.loopStep * s.stepDur,
      loopSeconds: s.loopDuration,
      bpm: Math.round(60 / (s.stepDur * (s.stepsPerBar / Math.max(1, beatsOf(t))))),
      parts: s.parts.length,
      errors: s.errors,
    };
  });
}

function beatsOf(t: MusicTrack): number {
  return SONGS[t].beatsPerBar;
}
