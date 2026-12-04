import { type ChordSpan, chordAt, type MelodyNote, parseChart, parseMelody, placeAbove, scale } from "../theory.ts";
import type { BarPlan, NoteEvent, Performance, PieceDef, Rand } from "../types.ts";
import { arpeggio, bassNote, chance, Choices, fifthOf, hit, melody, note, ornament, Voicer } from "./common.ts";

/**
 * "Seed Packet Waltz" – the title screen and level select. C major, 3/4 at
 * 92 bpm, a 24-bar loop (~47 s): A (8) – B (8) – A' (8).
 *
 * A gentle music-box waltz: plucked bass on the downbeat, soft marimba
 * "pah-pah" on beats 2 and 3, a warm pad, a lilting tune that climbs by
 * arpeggio and sighs back (with a playful E7 detour to A minor). Passes
 * alternate the colours: kalimba tune over low clarinet guide tones, then the
 * clarinet (warm low register) with a kalimba music-box counter in eighths.
 */

const BPB = 3;
const C_MAJOR = scale("C", "major");

interface Section {
  readonly name: string;
  readonly chords: readonly (readonly ChordSpan[])[];
  readonly melody: readonly (readonly MelodyNote[])[];
}

const SECTIONS: readonly Section[] = [
  {
    name: "A",
    chords: parseChart("C | Am | Dm | G7 | C | E7 | Am | G", BPB),
    melody: parseMelody("G4:1 C5:1 E5:1 | A5:2 E5:1 | F5:.5 G5:.5 F5:.5 E5:.5 D5:1 | B4:2 G4:1 | G4:1 C5:1 E5:1 | G#5:2 E5:1 | A5:1 C6:.5 B5:.5 A5:1 | D5:1 G5:2", BPB),
  },
  {
    name: "B",
    chords: parseChart("F | G | Em | Am | F | G | Am | G7", BPB),
    melody: parseMelody("A5:1 G5:1 F5:1 | D5:2 B4:1 | E5:1 G5:1 B5:1 | A5:2 E5:1 | F5:1 A5:1 C6:1 | B5:2 G5:1 | C6:.5 B5:.5 A5:.5 G5:.5 A5:1 | G5:1 F5:1 D5:1", BPB),
  },
  {
    name: "A2",
    chords: parseChart("C | Am | Dm | G7 | C | E7 | F | G7", BPB),
    melody: parseMelody("G4:1 C5:1 E5:1 | A5:2 E5:1 | F5:.5 G5:.5 F5:.5 E5:.5 D5:1 | B4:2 G4:1 | E5:1 G5:1 C6:1 | B5:2 G#5:1 | A5:.5 G5:.5 F5:1 C5:1 | D5:1 F5:1 B4:1", BPB),
  },
];

const LOOP_BARS = SECTIONS.length * 8;

class MenuPerformance implements Performance {
  private readonly rng: Rand;
  private readonly choices: Choices;
  private readonly voicer = new Voicer();

  constructor(rng: Rand) {
    this.rng = rng;
    this.choices = new Choices(rng);
  }

  plan(bar: number): BarPlan {
    const rng = this.rng;
    const pass = Math.floor(bar / LOOP_BARS);
    const sec = SECTIONS[Math.floor((bar % LOOP_BARS) / 8)]!;
    const idx = bar % 8;
    const spans = sec.chords[idx]!;
    const chord = chordAt(spans, 0);
    const ev: NoteEvent[] = [];
    const even = pass % 2 === 0;

    // Bass: the "oom" on the downbeat, sometimes a soft fifth on beat 3.
    const root = bassNote(chord.bass);
    ev.push(note("bass", "bass", 0, 1.7, root, 0.72));
    if (chance(rng, 0.35)) ev.push(note("bass", "bass", 2, 0.8, fifthOf(bassNote(chord.root)), 0.42));

    // Marimba "pah-pah", or a rocking figure on some passes.
    const v = this.voicer.voice("comp", chord, 62);
    if (this.choices.flag(`rock:${pass}:${sec.name}`, 0.35)) {
      [
        [1, v[0]!],
        [1.5, v[1]!],
        [2, v[2]!],
        [2.5, v[1]!],
      ].forEach(([beat, m], k) => ev.push(note("marimba", "comp", beat!, 0.45, m!, k % 2 ? 0.24 : 0.3)));
    } else {
      ev.push(note("marimba", "comp", 1, 0.5, [v[1]!, v[2]!], 0.32), note("marimba", "comp", 2, 0.5, [v[1]!, v[2]!], 0.27));
    }
    ev.push(note("pad", "pad", 0, 3, this.voicer.voice("pad", chord, 57), 0.42));

    // The tune and its partner.
    const tune = sec.melody[idx]!;
    if (even) {
      ev.push(...melody(tune, "kalimba", "lead", { vel: 0.72 }));
      const third = chord.tones[1]!;
      ev.push(note("lead", "counter", 0, 2.85, placeAbove(third, 55), 0.42));
    } else {
      ev.push(...ornament(melody(tune, "lead", "lead", { transpose: -12, vel: 0.66, legato: 0.94 }), C_MAJOR, rng, 0.12));
      const mb = this.voicer.voice("musicbox", chord, 77);
      [mb[0]!, mb[1]!, mb[2]!, mb[1]!, mb[2]!, mb[1]!].forEach((m, k) => ev.push(note("kalimba", "counter", k / 2, 0.4, m, k === 0 ? 0.32 : 0.24)));
    }

    // Glockenspiel twinkles at the ends of phrases.
    if (idx % 4 === 3 && chance(rng, 0.6)) {
      const notes = arpeggio(chord, 84 + Math.floor(rng() * 3), 3);
      notes.forEach((m, k) => ev.push(note("glock", "sparkle", 1.5 + k * 0.5, 0.6, m, 0.3 + k * 0.04)));
    }

    // Soft brushes of percussion.
    ev.push(hit("kick", 0, 0.32), hit("shaker", 1, 0.22), hit("shaker", 2, 0.18));
    if (chance(rng, 0.3)) ev.push(hit("shaker", 2.5, 0.13));
    if (pass > 0 && idx % 2 === 1 && chance(rng, 0.3)) ev.push(hit("wood", 2.5, 0.2, "perc", 1.2));
    return { section: sec.name, scale: C_MAJOR, chords: spans, events: ev, leadTone: 2000 };
  }
}

export const MENU: PieceDef = {
  name: "menu",
  bpm: 92,
  beatsPerBar: BPB,
  swing: 0.52,
  bars: null,
  tail: 0,
  perform: (random) => new MenuPerformance(random),
};

export const MENU_LOOP_BARS = LOOP_BARS;
