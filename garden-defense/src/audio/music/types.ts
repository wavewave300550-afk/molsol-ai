import type { ChordSpan } from "./theory.ts";

export type Intensity = 0 | 1 | 2;
export type Rand = () => number;

/** Every instrument of the band. */
export type Inst =
  | "lead" // clarinet / bassoon-like reed (filtered odd-harmonic wave + vibrato)
  | "kalimba"
  | "marimba"
  | "glock"
  | "xylo"
  | "bass" // plucked, slightly tuba-ish bouncy bass
  | "tuba" // sustained "wah" tuba (stingers)
  | "pad"
  | "brass" // stabs and swells (chords)
  | "strings" // tremolo strings (chords)
  | "kick"
  | "snare"
  | "rim"
  | "wood"
  | "shaker"
  | "hat"
  | "hatOpen"
  | "tom"
  | "crash";

/** What a note is doing in the arrangement (diagnostics, tests, voice priorities). */
export type Layer = "lead" | "counter" | "comp" | "bass" | "pad" | "sparkle" | "perc" | "drums" | "fill" | "brass" | "strings" | "frantic";

export interface NoteEvent {
  readonly inst: Inst;
  readonly layer: Layer;
  /** Start, in beats from the bar line (before swing). */
  readonly beat: number;
  /** Length in beats (may run past the bar line). */
  readonly dur: number;
  /** MIDI notes: one for melodic instruments, several for brass/strings/pad chords, none for drums. */
  readonly notes: readonly number[];
  /** 0..1 */
  readonly vel: number;
  /** A deliberate chromatic passing/approach note. */
  readonly chromatic?: boolean;
  /** Drum pitch (playback-rate multiplier). */
  readonly rate?: number;
  /** A droop: the pitch sags by this many cents towards the end of the note. */
  readonly bend?: number;
}

export interface BarPlan {
  readonly section: string;
  /** Pitch classes of the section's key. */
  readonly scale: readonly number[];
  readonly chords: readonly ChordSpan[];
  readonly events: readonly NoteEvent[];
  /** Brightness of the lead reed for this bar (low-pass Hz). */
  readonly leadTone?: number;
}

/** One playing of a piece: it remembers its own variations and voice leading. */
export interface Performance {
  plan(bar: number, intensity: Intensity): BarPlan;
}

export interface PieceDef {
  readonly name: string;
  readonly bpm: number;
  readonly beatsPerBar: number;
  /** Where the off-beat eighth falls, as a fraction of the beat (0.5 = straight). */
  readonly swing: number;
  /** Bars in a one-shot piece; null for an endless loop. */
  readonly bars: number | null;
  /** Seconds of ring-out after the last bar of a one-shot piece. */
  readonly tail: number;
  perform(random: Rand): Performance;
}
