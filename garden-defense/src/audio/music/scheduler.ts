import { Band, type Kit, LAYER_PRIORITY, type Voice } from "./band.ts";
import type { Intensity, NoteEvent, Performance, PieceDef } from "./types.ts";

/** A note as it was scheduled (for tests and diagnostics). */
export interface NoteInfo {
  readonly track: string;
  readonly bar: number;
  /** When the note's bar starts (context seconds). */
  readonly barTime: number;
  readonly time: number;
  readonly end: number;
  /** The intensity the bar was planned at. */
  readonly intensity: Intensity;
  readonly section: string;
  readonly event: NoteEvent;
}

/** Most sounding sources at once, by priority (decorations give way first). */
const VOICE_LIMIT = [18, 22, 28] as const;

/** Every sounding note of a player, so they can be counted, capped and cleaned up. */
export class VoicePool {
  private readonly voices: { voice: Voice; owner: object }[] = [];

  /** Sources sounding around time `at`. */
  count(at: number): number {
    let n = 0;
    for (const { voice } of this.voices) if (voice.end > at && voice.start <= at + 0.02) n += voice.sources;
    return n;
  }

  admit(at: number, sources: number, priority: 0 | 1 | 2): boolean {
    return this.count(at) + sources <= VOICE_LIMIT[priority];
  }

  add(voice: Voice, owner: object): void {
    this.voices.push({ voice, owner });
  }

  get size(): number {
    return this.voices.length;
  }

  /** Disconnects voices that have finished. */
  prune(now: number): void {
    for (let i = this.voices.length - 1; i >= 0; i--) {
      const { voice } = this.voices[i]!;
      if (voice.end + 0.05 < now) {
        voice.release();
        this.voices.splice(i, 1);
      }
    }
  }

  /** Cuts off and disconnects an owner's voices (its output is already silent). */
  kill(owner: object | null, at: number): void {
    for (let i = this.voices.length - 1; i >= 0; i--) {
      const entry = this.voices[i]!;
      if (owner && entry.owner !== owner) continue;
      entry.voice.stop(at);
      entry.voice.release();
      this.voices.splice(i, 1);
    }
  }
}

/** Swing: moves the off-beat eighth from 0.5 to `swing` of the beat (everything between follows). */
export function swingBeat(beat: number, swing: number): number {
  const whole = Math.floor(beat);
  const f = beat - whole;
  return whole + (f < 0.5 ? (f * swing) / 0.5 : swing + ((f - 0.5) * (1 - swing)) / 0.5);
}

/** Holds a param at its current value from `at` so a new ramp starts from there. */
export function holdAt(p: AudioParam, at: number): void {
  const v = p.value;
  if (typeof p.cancelAndHoldAtTime === "function") {
    p.cancelAndHoldAtTime(at);
  } else {
    p.cancelScheduledValues(at);
    p.setValueAtTime(v, at);
  }
}

interface Pending {
  readonly time: number;
  readonly end: number;
  readonly bar: number;
  readonly barTime: number;
  readonly intensity: Intensity;
  readonly section: string;
  readonly event: NoteEvent;
}

/**
 * One playing of a piece: its own fade gain and band, a bar clock starting at
 * `start`, and a short queue of planned notes. Bars are planned one at a time
 * as their downbeat comes within the look-ahead window, at the intensity of
 * that moment, so layers always change on a bar line; notes are created only
 * when they are about to sound.
 */
export class TrackInstance {
  readonly piece: PieceDef;
  readonly start: number;
  readonly beat: number;
  readonly barDur: number;
  readonly out: GainNode;
  private readonly pool: VoicePool;
  private readonly band: Band;
  private readonly perf: Performance;
  private readonly onNote?: (note: NoteInfo) => void;
  private queue: Pending[] = [];
  private nextBar = 0;
  /** Nothing sounds at or after this time (fade-out end). */
  private cutoff = Infinity;

  constructor(
    ctx: BaseAudioContext,
    dest: AudioNode,
    kit: Kit,
    pool: VoicePool,
    piece: PieceDef,
    start: number,
    fadeIn: number,
    onNote?: (note: NoteInfo) => void,
  ) {
    this.pool = pool;
    this.piece = piece;
    this.start = start;
    this.beat = 60 / piece.bpm;
    this.barDur = this.beat * piece.beatsPerBar;
    this.onNote = onNote;
    this.perf = piece.perform(kit.random);
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    this.out.gain.setValueAtTime(0, start);
    this.out.gain.linearRampToValueAtTime(1, start + Math.max(0.01, fadeIn));
    this.out.connect(dest);
    this.band = new Band(ctx, this.out, kit);
  }

  /** When a one-shot piece has fully rung out (Infinity for loops). */
  get end(): number {
    return this.piece.bars === null ? Infinity : this.start + this.piece.bars * this.barDur + this.piece.tail;
  }

  /** True once nothing more will sound. */
  finished(now: number): boolean {
    return now >= Math.min(this.cutoff + 0.05, this.end);
  }

  fadeOut(now: number, seconds: number): void {
    const until = now + Math.max(0.02, seconds);
    if (until >= this.cutoff) return;
    holdAt(this.out.gain, now);
    this.out.gain.linearRampToValueAtTime(0, until);
    this.cutoff = until;
  }

  /** Plans bars up to `horizon` and creates the notes that start before it. */
  update(now: number, horizon: number, intensity: Intensity): void {
    const bars = this.piece.bars;
    // After a stall (throttled timer), skip what is already over and carry on in time.
    const current = Math.floor((now - this.start) / this.barDur);
    if (current > this.nextBar) this.nextBar = current;
    let planned = false;
    while (bars === null || this.nextBar < bars) {
      const barTime = this.start + this.nextBar * this.barDur;
      if (barTime >= horizon || barTime >= this.cutoff) break;
      const plan = this.perf.plan(this.nextBar, intensity);
      if (plan.leadTone) this.band.setLeadTone(plan.leadTone, Math.max(barTime, now));
      for (const event of plan.events) {
        this.queue.push({
          time: barTime + swingBeat(event.beat, this.piece.swing) * this.beat,
          end: barTime + swingBeat(event.beat + event.dur, this.piece.swing) * this.beat,
          bar: this.nextBar,
          barTime,
          intensity,
          section: plan.section,
          event,
        });
      }
      this.nextBar++;
      planned = true;
    }
    if (planned) this.queue.sort((a, b) => a.time - b.time);
    let i = 0;
    for (; i < this.queue.length; i++) {
      const p = this.queue[i]!;
      if (p.time >= horizon) break;
      if (p.time < now || p.time >= this.cutoff) continue; // missed, or fading out
      const ev = p.event;
      const sources = ev.inst === "brass" || ev.inst === "strings" || ev.inst === "pad" || ev.notes.length > 1 ? ev.notes.length : 1;
      if (!this.pool.admit(p.time, sources, LAYER_PRIORITY[ev.layer])) continue;
      const voice = this.band.play(ev, p.time, p.end, this.beat);
      if (!voice) continue;
      this.pool.add(voice, this);
      this.onNote?.({ track: this.piece.name, bar: p.bar, barTime: p.barTime, time: p.time, end: voice.end, intensity: p.intensity, section: p.section, event: ev });
    }
    if (i > 0) this.queue = this.queue.slice(i);
  }

  /** Stops everything at once and disconnects (call when silent). */
  kill(now: number): void {
    this.queue = [];
    this.cutoff = Math.min(this.cutoff, now);
    this.pool.kill(this, now);
    this.band.dispose();
    this.out.disconnect();
  }
}
