import { type ChordSpan, chordAt, noteToMidi, parseChart, parseMelody, scale } from "../theory.ts";
import type { BarPlan, NoteEvent, Performance, PieceDef } from "../types.ts";
import { hit, melody, note, Voicer } from "./common.ts";

/**
 * The end-of-level pieces, played once.
 *
 * Victory – F major (the garden's key), 126 bpm, 5 bars + ring-out (~10.9 s):
 * a brass-and-clarinet fanfare opens with a triplet pickup leaping to the
 * tonic (snare roll into a crash), climbs through Bb – C and Dm – Bb, races up
 * a C7 run with a glockenspiel sweep, and lands on a held F major chord
 * (brass, pad, kalimba, glockenspiel) over a timpani-like tom.
 *
 * Defeat – D minor, 76 bpm, 2 bars + ring-out (~7.6 s): a mopey bassoon-ish
 * reed whose long notes sag in pitch, a plodding "wah" tuba, a hopeful little
 * tiptoe (woodblock) up the A7... that collapses onto a drooping low D, one
 * small plink, and a soft fade.
 */

const fixed = (name: string, bpm: number, bars: readonly NoteEvent[][], chords: readonly (readonly ChordSpan[])[], scalePcs: readonly number[], tail: number, leadTone: number): PieceDef => {
  const plan = (bar: number): BarPlan => ({ section: name, scale: scalePcs, chords: chords[bar]!, events: bars[bar] ?? [], leadTone });
  const perf: Performance = { plan };
  return { name, bpm, beatsPerBar: 4, swing: 0.5, bars: bars.length, tail, perform: () => perf };
};

// --- Victory -------------------------------------------------------------------

const V_CHORDS = parseChart("F | Bb C | Dm Bb | C7 | F", 4);
const V_TUNE = parseMelody("C5:1/3> C5:1/3 C5:1/3 F5:1.5> A5:.5 C6:1 | Bb5:1> A5:.5 Bb5:.5 C6:1> G5:1 | A5:1.5> F5:.5 D5:1 F5:1 | G5:.5 A5:.5 Bb5:.5 B5!:.5 C6:2> | F5:4>", 4);

function victoryBars(): NoteEvent[][] {
  const voicer = new Voicer();
  const bars: NoteEvent[][] = V_TUNE.map((line, i) => {
    const last = i === V_TUNE.length - 1;
    const tune = melody(line, "brass", "lead", { vel: 0.8, legato: 0.92 }).map((e) => (last ? { ...e, dur: 5 } : e));
    const reed = melody(line, "lead", "lead", { transpose: -12, vel: 0.62, legato: 0.92 }).map((e) => (last ? { ...e, dur: 5 } : e));
    return [...tune, ...reed];
  });
  const stab = (bar: number, beat: number, dur: number, vel: number, count = 3) =>
    bars[bar]!.push(note("brass", "brass", beat, dur, voicer.voice("brass", chordAt(V_CHORDS[bar]!, beat), 60, count), vel));
  stab(0, 1, 1.4, 0.7);
  stab(0, 3, 0.9, 0.62);
  stab(1, 0, 0.9, 0.65);
  stab(1, 2, 0.9, 0.68);
  stab(2, 0, 1.4, 0.65);
  stab(2, 2, 1.4, 0.65);
  stab(3, 0, 0.4, 0.6);
  stab(3, 2, 1.8, 0.7);
  stab(4, 0, 5, 0.72);

  // Bass: bouncing quarters, then the long low F.
  const bass = [
    [, "F2", "C3", "F2"],
    ["Bb2", "F2", "C3", "G2"],
    ["D2", "A2", "Bb2", "F2"],
    ["C3", "G2", "C3", "E2"],
  ];
  bass.forEach((row, bar) => row.forEach((n, beat) => n && bars[bar]!.push(note("bass", "bass", beat, 0.8, noteToMidi(n), 0.85))));
  bars[4]!.push(note("bass", "bass", 0, 4, noteToMidi("F2"), 0.9));

  // Marimba: off-beat chords under the fanfare, then bubbling arpeggios.
  for (const beat of [1.5, 2.5, 3.5]) bars[0]!.push(note("marimba", "comp", beat, 0.4, voicer.voice("comp", V_CHORDS[0]![0]!.chord, 65).slice(1), 0.42));
  for (let bar = 1; bar <= 3; bar++) {
    for (let k = 0; k < 8; k++) {
      const v = voicer.voice("arp", chordAt(V_CHORDS[bar]!, k / 2), 65);
      const shape = [v[0]!, v[1]!, v[2]!, v[0]! + 12, v[2]!, v[1]!, v[2]!, v[0]! + 12];
      bars[bar]!.push(note("marimba", "comp", k / 2, 0.4, shape[k]!, k % 2 ? 0.34 : 0.45));
    }
  }
  bars[4]!.push(note("kalimba", "comp", 0, 5, [noteToMidi("F5"), noteToMidi("A5"), noteToMidi("C6")], 0.5));
  V_CHORDS.slice(0, 4).forEach((spans, bar) => {
    for (const s of spans) bars[bar]!.push(note("pad", "pad", s.beat, s.length, voicer.voice("pad", s.chord, 57), 0.4));
  });
  bars[4]!.push(note("pad", "pad", 0, 5, voicer.voice("pad", V_CHORDS[4]![0]!.chord, 60, 4), 0.75));

  // Drums: a snare roll into the first landing, a steady beat, a roll into the last chord.
  [0, 0.25, 0.5, 0.75].forEach((beat, k) => bars[0]!.push(hit("snare", beat, 0.28 + k * 0.1, "drums")));
  bars[0]!.push(hit("crash", 1, 0.6, "drums"), hit("kick", 1, 0.9, "drums"), hit("kick", 3, 0.7, "drums"), hit("snare", 3, 0.5, "drums"));
  for (const bar of [1, 2]) {
    bars[bar]!.push(hit("kick", 0, 0.85, "drums"), hit("kick", 2, 0.8, "drums"), hit("snare", 1, 0.7, "drums"), hit("snare", 3, 0.72, "drums"));
    for (let k = 0; k < 8; k++) bars[bar]!.push(hit("hat", k / 2, k % 2 ? 0.25 : 0.38, "drums"));
  }
  bars[3]!.push(hit("kick", 0, 0.85, "drums"), hit("snare", 1, 0.7, "drums"));
  for (let k = 0; k < 8; k++) bars[3]!.push(hit("snare", 2 + k / 4, 0.3 + k * 0.07, "fill"));
  bars[4]!.push(hit("crash", 0, 0.7, "drums"), hit("kick", 0, 1, "drums"), hit("tom", 0, 0.75, "drums", 0.72));

  // Glockenspiel: a sweep up the C7 chord, then the final ding.
  ["C6", "E6", "G6", "Bb6", "C7", "E7", "G7"].forEach((n, k) => bars[3]!.push(note("glock", "sparkle", 2.25 + k / 4, 0.4, noteToMidi(n), 0.34 + k * 0.03)));
  bars[4]!.push(note("glock", "sparkle", 0, 4, [noteToMidi("F6"), noteToMidi("C7")], 0.55));
  return bars;
}

export const VICTORY: PieceDef = fixed("victory", 126, victoryBars(), V_CHORDS, scale("F", "major"), 1.4, 3000);

// --- Defeat --------------------------------------------------------------------

const D_CHORDS = parseChart("Dm Gm | A7 Dm", 4);
const D_TUNE = parseMelody("A4:1.5 F4:.5 Bb4:1 G4:1 | E4:.5' C#4:.5' E4:.5' G4:.5' D4:2", 4);
const D_TUBA = parseMelody("D3:1 A2:1 G2:1 Bb2:1 | A2:1 C#3:1 D2:2", 4);

function defeatBars(): NoteEvent[][] {
  const voicer = new Voicer();
  const bars: NoteEvent[][] = D_TUNE.map((line, i) => {
    const reed = melody(line, "lead", "lead", { vel: 0.72, legato: 0.95 }).map((e) => {
      const final = i === 1 && e.beat === 2;
      if (final) return { ...e, dur: 3, vel: 0.66, bend: -130 };
      return e.dur >= 0.9 ? { ...e, bend: -45 } : e;
    });
    const tuba = melody(D_TUBA[i]!, "tuba", "bass", { vel: 0.75, legato: 0.85 }).map((e) => (i === 1 && e.beat === 2 ? { ...e, dur: 2.6, bend: -100 } : e));
    return [...reed, ...tuba];
  });
  D_CHORDS.forEach((spans, bar) => {
    for (const s of spans) {
      const v = voicer.voice("comp", s.chord, 60);
      bars[bar]!.push(note("marimba", "comp", s.beat, 0.3, [v[0]!, v[2]!], 0.3));
      const last = bar === 1 && s.beat === 2;
      bars[bar]!.push(note("pad", "pad", s.beat, last ? 3 : s.length, voicer.voice("pad", s.chord, 57), last ? 0.42 : 0.34));
    }
  });
  // The hopeful tiptoe on the woodblock...
  [0, 0.5, 1, 1.5].forEach((beat, k) => bars[1]!.push(hit("wood", beat, 0.2, "perc", k % 2 ? 0.9 : 1.1)));
  // ...and one small, sad plink at the very end.
  bars[1]!.push(note("kalimba", "sparkle", 3.5, 1.5, noteToMidi("D6"), 0.22));
  return bars;
}

export const DEFEAT: PieceDef = fixed("defeat", 76, defeatBars(), D_CHORDS, scale("D", "minor"), 1.3, 1100);
