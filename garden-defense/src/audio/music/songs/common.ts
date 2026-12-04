import { type Chord, type MelodyNote, mod12, placeAbove, step, voicing } from "../theory.ts";
import type { Inst, Layer, NoteEvent, Rand } from "../types.ts";

/** Shared helpers for writing the arrangements. */

export const chance = (rng: Rand, p: number): boolean => rng() < p;

export function pick<T>(rng: Rand, items: readonly T[]): T {
  return items[Math.min(items.length - 1, Math.floor(rng() * items.length))]!;
}

export function note(inst: Inst, layer: Layer, beat: number, dur: number, notes: number | readonly number[], vel: number, extra: Partial<NoteEvent> = {}): NoteEvent {
  return { inst, layer, beat, dur, notes: typeof notes === "number" ? [notes] : notes, vel: Math.max(0, Math.min(1, vel)), ...extra };
}

/** A drum or percussion hit. */
export function hit(inst: Inst, beat: number, vel: number, layer: Layer = "perc", rate?: number): NoteEvent {
  return { inst, layer, beat, dur: 0.25, notes: [], vel: Math.max(0, Math.min(1, vel)), ...(rate ? { rate } : {}) };
}

export interface MelodyStyle {
  readonly transpose?: number;
  readonly vel?: number;
  /** Fraction of the written length that is held (default 0.9). */
  readonly legato?: number;
}

/** Turns one bar of a written melody into note events. */
export function melody(bar: readonly MelodyNote[], inst: Inst, layer: Layer, style: MelodyStyle = {}): NoteEvent[] {
  const out: NoteEvent[] = [];
  for (const n of bar) {
    if (n.midi === null) continue;
    const dur = n.staccato ? Math.min(n.dur * 0.5, 0.3) : n.dur * (style.legato ?? 0.9);
    const vel = (style.vel ?? 0.8) * (n.accent ? 1.15 : 1);
    out.push(note(inst, layer, n.beat, dur, n.midi + (style.transpose ?? 0), vel, n.chromatic ? { chromatic: true } : {}));
  }
  return out;
}

/**
 * Light, random ornaments on a melody line (all from the key's scale): a grace
 * note from above before some longer notes, and a turn on some long ones.
 */
export function ornament(events: readonly NoteEvent[], scalePcs: readonly number[], rng: Rand, amount: number): NoteEvent[] {
  const out: NoteEvent[] = [];
  for (const e of events) {
    const m = e.notes[0]!;
    if (e.dur >= 0.85 && e.beat >= 0.25 && !e.chromatic && chance(rng, amount)) {
      out.push({ ...e, beat: e.beat - 0.125, dur: 0.11, notes: [step(m, scalePcs, 1)], vel: e.vel * 0.7 }, e);
    } else if (e.dur >= 1.3 && !e.chromatic && chance(rng, amount * 0.8)) {
      const up = step(m, scalePcs, 1);
      out.push({ ...e, dur: 0.23 }, { ...e, beat: e.beat + 0.25, dur: 0.23, notes: [up], vel: e.vel * 0.85 }, { ...e, beat: e.beat + 0.5, dur: e.dur - 0.5 });
    } else {
      out.push(e);
    }
  }
  return out;
}

/** The bass register: the pitch class between C2 and B2. */
export const bassNote = (pc: number): number => placeAbove(pc, 36);

/** A fifth above the root, or a fourth below if that would be too high. */
export const fifthOf = (root: number): number => (root + 7 <= 50 ? root + 7 : root - 5);

/** A note leading into `target`: a step below/above, chromatic or diatonic. */
export function approach(target: number, scalePcs: readonly number[], rng: Rand): { midi: number; chromatic: boolean } {
  const r = rng();
  const midi = r < 0.35 ? target - 1 : r < 0.5 ? target + 1 : r < 0.8 ? step(target, scalePcs, -1) : step(target, scalePcs, 1);
  return { midi, chromatic: !scalePcs.includes(mod12(midi)) };
}

/** Ascending chord tones starting at or above `from`. */
export function arpeggio(chord: Chord, from: number, count: number): number[] {
  const out: number[] = [];
  let m = from - 1;
  while (out.length < count) {
    m++;
    if (chord.tones.includes(mod12(m))) out.push(m);
  }
  return out;
}

/** Random choices remembered per key (e.g. one comp pattern per section and pass). */
export class Choices {
  private readonly rng: Rand;
  private readonly memo = new Map<string, number>();

  constructor(rng: Rand) {
    this.rng = rng;
  }

  private value(key: string): number {
    let v = this.memo.get(key);
    if (v === undefined) {
      v = this.rng();
      this.memo.set(key, v);
      if (this.memo.size > 512) this.memo.delete(this.memo.keys().next().value!);
    }
    return v;
  }

  pick<T>(key: string, items: readonly T[]): T {
    return items[Math.min(items.length - 1, Math.floor(this.value(key) * items.length))]!;
  }

  flag(key: string, p: number): boolean {
    return this.value(key) < p;
  }
}

/** Voicings with memory, so each chord part moves smoothly to the next chord. */
export class Voicer {
  private readonly prev = new Map<string, number[]>();

  voice(part: string, chord: Chord, center: number, count = 3): number[] {
    const v = voicing(chord, center, count, this.prev.get(part));
    this.prev.set(part, v);
    return v;
  }
}
