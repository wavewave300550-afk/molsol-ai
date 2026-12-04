/**
 * Tiny music-theory toolkit for the soundtrack: note names, chord symbols,
 * scales, a compact melody notation and smooth chord voicings.
 *
 * Melody notation (one string per section, bars separated by `|`):
 *   `A4:.5`   A4 for half a beat        `r:1`     a one-beat rest
 *   `C5:1/3`  a triplet eighth           `B4!:.5`  a chromatic passing note
 *   `F5:1>`   accented                   `E5:.5'`  staccato
 * Every bar must add up to the bar length; the parser throws otherwise, so a
 * typo in a tune fails the unit tests instead of drifting out of time.
 *
 * Chord charts: `"F | Gm7 C7 | Dm:1 DmMaj7:1 Dm7:1 Dm6:1 | F/A"`. Chords in a
 * bar share it evenly unless they give their length in beats after a colon.
 */

const LETTER: Readonly<Record<string, number>> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

export const mod12 = (n: number): number => ((n % 12) + 12) % 12;

/** Frequency in Hz of a MIDI note (A4 = 69 = 440 Hz). */
export const mtof = (midi: number): number => 440 * Math.pow(2, (midi - 69) / 12);

export function pitchClass(name: string): number {
  const m = /^([A-G])(#|b)?$/.exec(name);
  if (!m) throw new Error(`Bad pitch class "${name}"`);
  return mod12(LETTER[m[1]!]! + (m[2] === "#" ? 1 : m[2] === "b" ? -1 : 0));
}

/** "C4" -> 60, "Bb3" -> 58, "F#5" -> 78. */
export function noteToMidi(name: string): number {
  const m = /^([A-G])(#|b)?(-?\d)$/.exec(name);
  if (!m) throw new Error(`Bad note "${name}"`);
  return (Number(m[3]) + 1) * 12 + LETTER[m[1]!]! + (m[2] === "#" ? 1 : m[2] === "b" ? -1 : 0);
}

// --- Scales --------------------------------------------------------------------

const MODES = {
  major: [0, 2, 4, 5, 7, 9, 11],
  /** Natural minor plus the raised leading tone (harmonic minor). */
  minor: [0, 2, 3, 5, 7, 8, 10, 11],
} as const;

export type ScaleKind = keyof typeof MODES;

/** Pitch classes of a key, e.g. scale("F", "major"). */
export function scale(tonic: string, kind: ScaleKind): number[] {
  const t = pitchClass(tonic);
  return MODES[kind].map((i) => mod12(t + i));
}

/** The next note above (dir 1) or below (dir -1) `midi` whose pitch class is in `pcs`. */
export function step(midi: number, pcs: readonly number[], dir: 1 | -1): number {
  for (let m = midi + dir; Math.abs(m - midi) <= 12; m += dir) if (pcs.includes(mod12(m))) return m;
  return midi + dir * 2;
}

/** The note with pitch class `pc` in [lo, lo + 11]. */
export function placeAbove(pc: number, lo: number): number {
  return lo + mod12(pc - lo);
}

// --- Chords --------------------------------------------------------------------

const QUALITY: Readonly<Record<string, readonly number[]>> = {
  "": [0, 4, 7],
  m: [0, 3, 7],
  "7": [0, 4, 7, 10],
  m7: [0, 3, 7, 10],
  maj7: [0, 4, 7, 11],
  mMaj7: [0, 3, 7, 11],
  "6": [0, 4, 7, 9],
  m6: [0, 3, 7, 9],
  dim: [0, 3, 6],
  sus4: [0, 5, 7],
};

export interface Chord {
  readonly symbol: string;
  /** Pitch class of the root. */
  readonly root: number;
  /** Pitch class in the bass (the root, or the note after a slash). */
  readonly bass: number;
  /** Chord tones as pitch classes, root first (root, third, fifth, seventh...). */
  readonly tones: readonly number[];
}

export function parseChord(symbol: string): Chord {
  const m = /^([A-G](?:#|b)?)(maj7|mMaj7|m7|m6|m|dim|sus4|7|6)?(?:\/([A-G](?:#|b)?))?$/.exec(symbol);
  if (!m) throw new Error(`Bad chord "${symbol}"`);
  const root = pitchClass(m[1]!);
  const tones = QUALITY[m[2] ?? ""]!.map((i) => mod12(root + i));
  return { symbol, root, bass: m[3] ? pitchClass(m[3]) : root, tones };
}

export interface ChordSpan {
  /** Beat in the bar where the chord starts. */
  readonly beat: number;
  /** Length in beats. */
  readonly length: number;
  readonly chord: Chord;
}

/** Parses a chord chart into bars of chord spans. */
export function parseChart(src: string, beatsPerBar: number): ChordSpan[][] {
  return src.split("|").map((bar, i) => {
    const items = bar.trim().split(/\s+/).filter(Boolean);
    if (!items.length) throw new Error(`Empty bar ${i + 1} in chart "${src}"`);
    const spans: ChordSpan[] = [];
    let beat = 0;
    for (const item of items) {
      const [sym, len] = item.split(":");
      const length = len ? Number(len) : beatsPerBar / items.length;
      spans.push({ beat, length, chord: parseChord(sym!) });
      beat += length;
    }
    if (Math.abs(beat - beatsPerBar) > 1e-6) throw new Error(`Bar ${i + 1} of chart "${src}" has ${beat} beats`);
    return spans;
  });
}

/** The chord sounding at `beat`. */
export function chordAt(spans: readonly ChordSpan[], beat: number): Chord {
  let found = spans[0]!;
  for (const s of spans) if (s.beat <= beat + 1e-6) found = s;
  return found.chord;
}

/**
 * A close voicing of `count` chord tones near `center` (MIDI), moving as
 * little as possible from `prev` (smooth voice leading). Sevenths drop their
 * fifth first; triads with four voices double the root.
 */
export function voicing(chord: Chord, center: number, count: number, prev?: readonly number[]): number[] {
  let pcs = [...chord.tones];
  const fifth = mod12(chord.root + 7);
  while (pcs.length > count) pcs.splice(pcs.includes(fifth) ? pcs.indexOf(fifth) : 0, 1);
  while (pcs.length < count) pcs = [...pcs, chord.root];
  let best: number[] = [];
  let bestCost = Infinity;
  for (let rot = 0; rot < pcs.length; rot++) {
    const order = [...pcs.slice(rot), ...pcs.slice(0, rot)];
    for (let bottom = center - 12; bottom <= center + 6; bottom++) {
      if (mod12(bottom) !== order[0]) continue;
      const notes = [bottom];
      for (let k = 1; k < order.length; k++) notes.push(notes[k - 1]! + 1 + mod12(order[k]! - notes[k - 1]! - 1));
      const mean = notes.reduce((a, b) => a + b, 0) / notes.length;
      let cost = Math.abs(mean - center);
      if (prev && prev.length === notes.length) for (let k = 0; k < notes.length; k++) cost += 0.6 * Math.abs(notes[k]! - prev[k]!);
      if (cost < bestCost) {
        bestCost = cost;
        best = notes;
      }
    }
  }
  return best;
}

// --- Melodies ------------------------------------------------------------------

export interface MelodyNote {
  /** Beat in the bar. */
  readonly beat: number;
  /** Length in beats. */
  readonly dur: number;
  /** MIDI note, or null for a rest. */
  readonly midi: number | null;
  readonly staccato: boolean;
  readonly accent: boolean;
  /** A deliberate chromatic passing/approach note (outside the key and the chord). */
  readonly chromatic: boolean;
}

function parseDur(text: string): number {
  const [a, b] = text.split("/");
  const v = b === undefined ? Number(a) : Number(a) / Number(b);
  if (!Number.isFinite(v) || v <= 0) throw new Error(`Bad duration "${text}"`);
  return v;
}

/** Parses melody notation (see the top of this file) into bars of notes. */
export function parseMelody(src: string, beatsPerBar: number): MelodyNote[][] {
  return src.split("|").map((bar, i) => {
    const notes: MelodyNote[] = [];
    let beat = 0;
    for (const token of bar.trim().split(/\s+/).filter(Boolean)) {
      const m = /^(r|[A-G](?:#|b)?-?\d)(!)?:([\d./]+)(['>]*)$/.exec(token);
      if (!m) throw new Error(`Bad melody token "${token}" in bar ${i + 1}`);
      const dur = parseDur(m[3]!);
      notes.push({
        beat,
        dur,
        midi: m[1] === "r" ? null : noteToMidi(m[1]!),
        staccato: m[4]!.includes("'"),
        accent: m[4]!.includes(">"),
        chromatic: m[2] === "!",
      });
      beat += dur;
    }
    if (Math.abs(beat - beatsPerBar) > 0.01) throw new Error(`Melody bar ${i + 1} has ${beat} beats: "${bar.trim()}"`);
    return notes;
  });
}
