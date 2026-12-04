import { type Chord, type ChordSpan, chordAt, type MelodyNote, parseChart, parseMelody, scale } from "../theory.ts";
import type { BarPlan, Inst, Intensity, NoteEvent, Performance, PieceDef, Rand } from "../types.ts";
import { approach, arpeggio, bassNote, chance, Choices, fifthOf, hit, melody, note, ornament, pick, Voicer } from "./common.ts";

/**
 * "Sprout Siege" – the gameplay loop. F major, 112 bpm, 4/4 with a light swing.
 *
 * Form (bars):  intro 4 (first time only), then a 40-bar loop (~86 s):
 *   A  (8)  the hook on the clarinet: a bouncy call (bars 1, 3, 5 share a
 *           rhythm), cheeky answers with a chromatic sneak (B natural);
 *           F | F | Bb | C7 | F | Dm | Gm7 C7 | F
 *   A2 (8)  call-and-response: kalimba and clarinet trade two-bar phrases,
 *           new answers, turning to A7 for...
 *   B  (8)  D minor, "the zombies tiptoe in": staccato bassoon-dark reed,
 *           woodblock tick-tock, a chromatic line cliche (D C# C B) over Dm
 *   A3 (8)  the hook again, with a counter-melody (alternating per pass:
 *           kalimba hook + low clarinet counter-line, or clarinet hook +
 *           glockenspiel answers), ending on F7 to lift into...
 *   C  (8)  Bb major, the sunny bridge: a lyrical tune over a descending bass
 *           (Bb A G F Eb D), ending on C7 back to the hook.
 * Each pass varies: comp patterns per section, alternative answers in A,
 * doublings, grace notes and turns, approach notes in the bass, fills and
 * sparkles are chosen at random.
 *
 * Intensity layers (same bar clock, key and tempo; they enter and leave on
 * bar lines): 1 adds a driving kit (kick, snare, hats, tom fills), brass
 * stabs and a busier bass; 2 adds sixteenth hats, four-on-the-floor kick,
 * a frantic xylophone counter-line, tremolo strings (instead of the pad) and
 * a kalimba doubling of the tune. A crash marks the step up.
 */

type Mood = "intro" | "hook" | "sneaky" | "lyrical";

interface Section {
  readonly name: string;
  readonly mood: Mood;
  readonly scale: readonly number[];
  readonly chords: readonly (readonly ChordSpan[])[];
  readonly melody: readonly (readonly MelodyNote[])[];
}

const BPB = 4;
const F_MAJOR = scale("F", "major");
const D_MINOR = scale("D", "minor");
const BB_MAJOR = scale("Bb", "major");

const HOOK_CALL = "A4:.5 C5:.5 F5:1> E5:.5' F5:.5' C5:1";
const HOOK_CALL_2 = "Bb4:.5 D5:.5 G5:1> F5:.5' G5:.5' D5:1";

const A_TUNE = [
  HOOK_CALL,
  "r:.5 A4:.5' Bb4:.5' B4!:.5' C5:.5' A4:.5' F4:1",
  HOOK_CALL_2,
  "r:.5 E5:.5' D5:.5' C5:.5' Bb4:1 G4:1",
  HOOK_CALL,
  "r:.5 D5:.5' E5:.5' F5:.5' A5:1> D5:1",
  "G5:.5 F5:.5 D5:.5 Bb4:.5 C5:.5 E5:.5 G5:.5 E5:.5",
  "F5:1.5 C5:.5' A4:.5' F4:.5' r:1",
];

const A2_TUNE = [
  HOOK_CALL,
  "r:.5 F5:.5' E5:.5' D5:.5' C5:.5' A4:.5' F4:1",
  HOOK_CALL_2,
  "r:.5 G5:.5' E5:.5' C5:.5' Bb4:.5' G4:.5' E4:1",
  HOOK_CALL,
  "r:.5 D5:.5' E5:.5' F5:.5' A5:1> D5:1",
  "F5:.5 D5:.5 Bb4:.5 D5:.5 G5:1 F5:1",
  "E5:1> C#5:.5' E5:.5' A4:1 r:1",
];

const B_TUNE = [
  "D4:.5' r:.5 F4:.5' r:.5 A4:.5' G#4!:.5' A4:.5' r:.5",
  "D5:1 C#5:1 C5:1 B4:1",
  "Bb4:.5' r:.5 D5:.5' r:.5 G4:.5' A4:.5' Bb4:1",
  "A4:.5 C#5:.5 E5:.5 G5:.5 r:.5 E5:.5' A4:1",
  "D4:.5' r:.5 F4:.5' r:.5 A4:.5' G#4!:.5' A4:.5' D5:.5'",
  "F5:1 D5:.5' Bb4:.5' r:.5 C5:.5' D5:1",
  "G4:.5 Bb4:.5 D5:.5 F5:.5 E5:1 D5:1",
  "E5:.5' r:.5 C5:.5' r:.5 Bb4:.5' G4:.5' E4:1",
];

const A3_TUNE = [...A_TUNE.slice(0, 7), "F5:1 C5:.5' A4:.5' F4:.5' A4:.5' Eb5:1"];

const C_TUNE = [
  "D5:1.5 C5:.5 D5:1 F5:1",
  "C5:2 A4:1 C5:1",
  "Bb4:1.5 A4:.5 Bb4:1 D5:1",
  "A4:2 r:1 F5:1",
  "G5:1.5 F5:.5 Eb5:1 G5:1",
  "F5:2 D5:1 Bb4:1",
  "Bb4:1 D5:1 F5:1 G5:1",
  "E5:2 r:.5 G4:.5' Bb4:.5' G4:.5'",
];

/** Low clarinet counter-line under the kalimba hook (A3, even passes). */
const COUNTER_LOW = parseMelody(
  "F3:1.5 A3:.5 C4:2 | Bb3:1 A3:1 G3:1 F3:1 | D4:1.5 C4:.5 Bb3:2 | Bb3:1 C4:1 E4:2 | A3:1.5 C4:.5 F4:2 | F4:1 E4:1 D4:2 | D4:1 F4:1 E4:1 Bb3:1 | A3:2 Eb4:2",
  BPB,
);
/** Glockenspiel answers in the gaps of the hook (A3, odd passes). */
const COUNTER_GLOCK = parseMelody("r:4 | r:3 A5:.5 C6:.5 | r:4 | r:3 E6:.5 G6:.5 | r:4 | r:3 F6:.5 A6:.5 | r:4 | r:2 C6:.5 Eb6:.5 F6:1", BPB);

const tune = (bars: readonly string[]) => parseMelody(bars.join(" | "), BPB);

const SECTIONS: Readonly<Record<string, Section>> = {
  intro: { name: "intro", mood: "intro", scale: F_MAJOR, chords: parseChart("F | Dm | Gm7 | C7", BPB), melody: parseMelody("r:4 | r:4 | r:4 | r:2 E4:.5' G4:.5' Bb4:.5' G4:.5'", BPB) },
  A: { name: "A", mood: "hook", scale: F_MAJOR, chords: parseChart("F | F | Bb | C7 | F | Dm | Gm7 C7 | F", BPB), melody: tune(A_TUNE) },
  A2: { name: "A2", mood: "hook", scale: F_MAJOR, chords: parseChart("F | F | Bb | C7 | F | Dm | Bb | A7", BPB), melody: tune(A2_TUNE) },
  B: { name: "B", mood: "sneaky", scale: D_MINOR, chords: parseChart("Dm | Dm:1 DmMaj7:1 Dm7:1 Dm6:1 | Gm | A7 | Dm | Bb | Gm7 | C7", BPB), melody: tune(B_TUNE) },
  A3: { name: "A3", mood: "hook", scale: F_MAJOR, chords: parseChart("F | F | Bb | C7 | F | Dm | Gm7 C7 | F7", BPB), melody: tune(A3_TUNE) },
  C: { name: "C", mood: "lyrical", scale: BB_MAJOR, chords: parseChart("Bb | F/A | Gm | F | Eb | Bb/D | Gm7 | C7", BPB), melody: tune(C_TUNE) },
};

const INTRO_BARS = 4;
const LOOP: readonly string[] = ["A", "A2", "B", "A3", "C"];
const LOOP_BARS = LOOP.length * 8;

/** Where a bar falls in the form. */
export function gardenForm(bar: number): { section: string; index: number; pass: number } {
  if (bar < INTRO_BARS) return { section: "intro", index: bar, pass: 0 };
  const b = bar - INTRO_BARS;
  return { section: LOOP[Math.floor((b % LOOP_BARS) / 8)]!, index: b % 8, pass: Math.floor(b / LOOP_BARS) };
}

// --- Patterns ------------------------------------------------------------------

/** [beat, voices (3 = lowest voice an octave up), velocity] */
type Step = readonly [number, readonly number[], number];
const COMP: Readonly<Record<string, readonly Step[]>> = {
  offbeat: [[0, [0], 0.55], [0.5, [2], 0.45], [1.5, [1], 0.42], [2, [0], 0.5], [2.5, [2], 0.45], [3.5, [1], 0.42]],
  broken: [[0, [0], 0.55], [0.5, [1], 0.38], [1, [2], 0.48], [1.5, [1], 0.38], [2, [0], 0.52], [2.5, [1], 0.38], [3, [2], 0.48], [3.5, [3], 0.4]],
  dyads: [[0.5, [1, 2], 0.45], [1.5, [1, 2], 0.4], [2.5, [1, 2], 0.45], [3.5, [1, 2], 0.4]],
  bounce: [[0, [0, 2], 0.5], [1, [1], 0.4], [1.5, [2], 0.38], [2.5, [0, 2], 0.48], [3.5, [1], 0.38]],
  sneaky: [[1, [0, 2], 0.42], [3, [0, 2], 0.42]],
  roll: [[0, [0], 0.42], [0.5, [1], 0.32], [1, [2], 0.38], [1.5, [3], 0.32], [2, [0], 0.4], [2.5, [1], 0.32], [3, [2], 0.36], [3.5, [3], 0.3]],
};
const HOOK_COMPS = ["offbeat", "broken", "dyads", "bounce"] as const;

type Fill = readonly (readonly [Inst, number, number, number?])[];
const FILLS: readonly Fill[] = [
  [["tom", 2, 0.6, 1.35], ["tom", 2.5, 0.6, 1.35], ["tom", 3, 0.65, 1], ["tom", 3.5, 0.72, 0.75], ["kick", 2, 0.7]],
  [["kick", 2, 0.8], ["snare", 2.5, 0.55], ["snare", 3, 0.4], ["snare", 3.25, 0.5], ["snare", 3.5, 0.62], ["snare", 3.75, 0.78]],
  [["tom", 2, 0.6, 1.35], ["tom", 2 + 1 / 3, 0.55, 1.35], ["tom", 2 + 2 / 3, 0.6, 1], ["snare", 3, 0.75], ["tom", 3.5, 0.7, 0.75], ["kick", 3.5, 0.8]],
  // The comic one: toms, then a woodblock "tok-tok".
  [["snare", 2, 0.7], ["tom", 2.5, 0.6, 1.35], ["tom", 3, 0.6, 1], ["wood", 3.5, 0.55, 1.2], ["wood", 3.75, 0.55, 0.9]],
];

/** Sixteenth-note arpeggio shapes for the frantic counter-line (-1 = rest). */
const FRANTIC: Readonly<Record<Mood, readonly number[]>> = {
  intro: [0, 1, 2, -1, 3, 2, 1, -1, 0, 2, 1, -1, 3, 1, 2, -1],
  hook: [0, 1, 2, -1, 3, 2, 1, -1, 0, 2, 1, -1, 3, 1, 2, -1],
  sneaky: [0, -1, 1, 0, 2, -1, 1, 0, 0, -1, 1, 0, 3, -1, 2, 1],
  lyrical: [0, -1, 1, -1, 2, -1, 3, -1, 2, -1, 1, -1, 2, -1, 1, -1],
};

const LEAD_TONE: Readonly<Record<Mood, number>> = { intro: 2200, hook: 2400, sneaky: 1250, lyrical: 2900 };

interface Bar {
  readonly sec: Section;
  readonly idx: number;
  readonly pass: number;
  readonly spans: readonly ChordSpan[];
  readonly next: Chord;
  readonly intensity: Intensity;
  readonly rose: boolean;
  readonly ev: NoteEvent[];
}

class GardenPerformance implements Performance {
  private readonly rng: Rand;
  private readonly choices: Choices;
  private readonly voicer = new Voicer();
  private lastIntensity: Intensity | null = null;

  constructor(rng: Rand) {
    this.rng = rng;
    this.choices = new Choices(rng);
  }

  plan(bar: number, intensity: Intensity): BarPlan {
    const at = gardenForm(bar);
    const nx = gardenForm(bar + 1);
    const sec = SECTIONS[at.section]!;
    const spans = sec.chords[at.index]!;
    const b: Bar = {
      sec,
      idx: at.index,
      pass: at.pass,
      spans,
      next: SECTIONS[nx.section]!.chords[nx.index]![0]!.chord,
      intensity,
      rose: this.lastIntensity !== null && intensity > this.lastIntensity,
      ev: [],
    };
    this.lastIntensity = intensity;
    this.bass(b);
    this.comp(b);
    if (intensity < 2) this.pad(b);
    this.lead(b);
    this.sparkles(b);
    this.percussion(b);
    if (intensity >= 1) {
      this.drums(b);
      this.brass(b);
    }
    if (intensity >= 2) {
      this.frantic(b);
      this.strings(b);
    }
    return { section: sec.name, scale: sec.scale, chords: spans, events: b.ev, leadTone: LEAD_TONE[sec.mood] + intensity * 350 };
  }

  private bass(b: Bar): void {
    const { sec, spans, intensity, ev } = b;
    const rng = this.rng;
    const first = chordAt(spans, 0);
    const second = chordAt(spans, 2);
    const r0 = bassNote(first.bass);
    const r1 = bassNote(second.bass);
    // Fifths come from the chord's root (over F/A the bass plays A, then C).
    const f0 = fifthOf(bassNote(first.root));
    const f1 = fifthOf(bassNote(second.root));
    const target = bassNote(b.next.bass);
    const n = (beat: number, midi: number, dur: number, vel: number, chromatic = false) =>
      ev.push(note("bass", "bass", beat, dur, midi, vel, chromatic ? { chromatic } : {}));
    const lead = (beat: number, dur: number, vel: number) => {
      const a = approach(target, sec.scale, rng);
      n(beat, a.midi, dur, vel, a.chromatic);
    };
    const changes = spans.length > 1 && second !== spans[0]!.chord;
    if (sec.mood === "sneaky") {
      if (intensity === 0) {
        n(0, r0, 0.35, 0.85);
        if (chance(rng, 0.4)) n(1.5, f0, 0.3, 0.5);
        n(2, r1, 0.35, 0.8);
        if (chance(rng, 0.5)) n(3, f1, 0.3, 0.55);
      } else if (intensity === 1) {
        n(0, r0, 0.3, 0.9);
        n(0.5, r0, 0.25, 0.5);
        n(1.5, f0, 0.3, 0.65);
        n(2, r1, 0.3, 0.85);
        n(2.5, r1, 0.25, 0.5);
        lead(3.5, 0.35, 0.6);
      } else {
        [r0, r0, f0, r0, r1, r1, f1].forEach((m, k) => n(k / 2, m, 0.35, k % 2 ? 0.55 : 0.85));
        lead(3.5, 0.35, 0.6);
      }
      return;
    }
    if (sec.mood === "lyrical") {
      if (intensity === 0) {
        n(0, r0, 1.8, 0.8);
        n(2, changes ? r1 : f0, 1.4, 0.68);
        if (chance(rng, 0.5)) lead(3.5, 0.4, 0.55);
      } else if (intensity === 1) {
        n(0, r0, 0.9, 0.85);
        n(1, f0, 0.9, 0.65);
        n(2, r1, 0.9, 0.8);
        lead(3, 0.9, 0.62);
      } else {
        [r0, r0 + 12, f0, r0 + 12, r1, r1 + 12, f1].forEach((m, k) => n(k / 2, m, 0.4, k % 2 ? 0.5 : 0.82));
        lead(3.5, 0.4, 0.6);
      }
      return;
    }
    // Hook and intro: a bouncy tuba-ish "oom ... pah".
    if (intensity === 0) {
      n(0, r0, 0.85, 0.9);
      if (chance(rng, 0.25)) n(1.5, r0 + 12, 0.3, 0.42);
      n(2, changes ? r1 : f0, 0.85, 0.75);
      if (chance(rng, 0.5)) lead(3.5, 0.4, 0.58);
    } else if (intensity === 1) {
      n(0, r0, 0.45, 0.9);
      n(1, f0, 0.45, 0.7);
      n(1.5, r0 + 12, 0.3, 0.48);
      n(2, r1, 0.45, 0.85);
      n(3, f1, 0.45, 0.68);
      lead(3.5, 0.4, 0.6);
    } else {
      [r0, r0 + 12, r0, f0, r1, r1 + 12, f1].forEach((m, k) => n(k / 2, m, 0.4, [0.9, 0.55, 0.8, 0.6, 0.85, 0.55, 0.7][k]!));
      lead(3.5, 0.4, 0.62);
    }
  }

  private comp(b: Bar): void {
    const { sec, spans, ev, pass, intensity } = b;
    const name = sec.mood === "sneaky" ? "sneaky" : sec.mood === "lyrical" ? "roll" : sec.mood === "intro" ? "bounce" : this.choices.pick(`comp:${pass}:${sec.name}`, HOOK_COMPS);
    const dur = sec.mood === "sneaky" ? 0.28 : sec.mood === "lyrical" ? 0.9 : 0.45;
    const voiced = new Map<ChordSpan, number[]>();
    for (const [beat, voices, vel] of COMP[name]!) {
      const span = spans.filter((s) => s.beat <= beat + 1e-6).at(-1)!;
      let v = voiced.get(span);
      if (!v) {
        v = this.voicer.voice("comp", span.chord, 59);
        voiced.set(span, v);
      }
      const notes = voices.map((i) => (i === 3 ? v[0]! + 12 : v[i]!));
      ev.push(note("marimba", "comp", beat, dur, notes, vel + intensity * 0.04));
    }
  }

  private pad(b: Bar): void {
    const { sec, spans, ev } = b;
    if (sec.mood === "intro" && b.idx < 2) return;
    const vel = sec.mood === "lyrical" ? 0.65 : sec.mood === "sneaky" ? 0.36 : 0.5;
    for (const s of spans) ev.push(note("pad", "pad", s.beat, s.length, this.voicer.voice("pad", s.chord, 57), vel));
  }

  private lead(b: Bar): void {
    const { sec, idx, pass, intensity, ev } = b;
    let bar = sec.melody[idx]!;
    // Later passes sometimes swap in the other answers.
    if (sec.name === "A" && pass >= 1 && (idx === 1 || idx === 3) && this.choices.flag(`altA:${pass}:${idx}`, 0.5)) bar = SECTIONS.A2!.melody[idx]!;
    const plays: [Inst, number, number][] = [];
    const even = pass % 2 === 0;
    let counter: { line: readonly MelodyNote[]; inst: Inst; vel: number } | null = null;
    switch (sec.name) {
      case "A":
        plays.push(["lead", 0, 0.8]);
        if (!even && idx >= 4) plays.push(["kalimba", 0, 0.5]);
        break;
      case "A2": {
        // Two-bar phrases traded between kalimba and clarinet.
        const kalimba = (Math.floor(idx / 2) % 2 === 0) === even;
        plays.push(kalimba ? ["kalimba", 0, 0.85] : ["lead", 0, 0.8]);
        break;
      }
      case "B":
        plays.push(["lead", 0, 0.8]);
        if (!even) plays.push(["marimba", 0, 0.45]);
        break;
      case "A3":
        if (even) {
          plays.push(["kalimba", 0, 0.85]);
          counter = { line: COUNTER_LOW[idx]!, inst: "lead", vel: 0.6 };
        } else {
          plays.push(["lead", 0, 0.8]);
          counter = { line: COUNTER_GLOCK[idx]!, inst: "glock", vel: 0.62 };
        }
        break;
      case "C":
        plays.push(["lead", 0, 0.76]);
        if (!even) plays.push(["glock", 12, 0.32]);
        break;
      default:
        plays.push(["lead", 0, 0.7]);
    }
    if (intensity === 2 && !plays.some(([inst]) => inst === "kalimba")) plays.push(["kalimba", 0, 0.48]);
    const legato = sec.mood === "lyrical" ? 0.96 : 0.9;
    for (const [inst, transpose, vel] of plays) {
      let line = melody(bar, inst, "lead", { transpose, vel: vel + intensity * 0.04, legato });
      if (inst === "lead") line = ornament(line, sec.scale, this.rng, pass === 0 ? 0.07 : 0.14);
      ev.push(...line);
    }
    if (counter) ev.push(...melody(counter.line, counter.inst, "counter", { vel: counter.vel, legato: 0.95 }));
  }

  private sparkles(b: Bar): void {
    const { sec, idx, spans, ev } = b;
    const rng = this.rng;
    if (sec.mood === "intro") return;
    if (idx % 4 === 3 && chance(rng, sec.mood === "sneaky" ? 0.3 : 0.55)) {
      const beats = pick(rng, [
        [2, 2.5, 3, 3.5],
        [3, 3.25, 3.5, 3.75],
        [2.5, 3, 3.5],
      ]);
      const chord = chordAt(spans, beats[0]!);
      const notes = arpeggio(chord, 81 + Math.floor(rng() * 4), beats.length);
      beats.forEach((beat, k) => ev.push(note("glock", "sparkle", beat, 0.5, notes[k]!, 0.38 + k * 0.05)));
    } else if (chance(rng, 0.1)) {
      const beat = pick(rng, [1.5, 2.5, 3.5]);
      ev.push(note("glock", "sparkle", beat, 0.5, arpeggio(chordAt(spans, beat), 86, 1)[0]!, 0.3));
    }
  }

  /** The light kit that is always there (shaker, rim or woodblock, soft kick). */
  private percussion(b: Bar): void {
    const { sec, idx, intensity, ev } = b;
    const rng = this.rng;
    const mood = sec.mood;
    if (intensity < 2) {
      if (mood === "sneaky") for (const beat of [0.5, 1.5, 2.5, 3.5]) ev.push(hit("shaker", beat, 0.42));
      else for (let k = 0; k < 8; k++) ev.push(hit("shaker", k / 2, k % 2 ? 0.55 : 0.32));
    }
    if (intensity > 0) return;
    if (mood === "sneaky") {
      ev.push(hit("kick", 0, 0.55), hit("wood", 1, 0.45, "perc", 1), hit("wood", 3, 0.42, "perc", 0.84));
    } else if (mood === "lyrical") {
      ev.push(hit("kick", 0, 0.5), hit("rim", 3, 0.35));
    } else {
      ev.push(hit("kick", 0, 0.55), hit("kick", 2, 0.45));
      if (!(mood === "intro" && idx < 2)) ev.push(hit("rim", 1, 0.5), hit("rim", 3, 0.5));
    }
    // A light fill at the end of a section: a marimba run up, or woodblock knocks.
    if (idx === 7 && chance(rng, 0.6)) {
      if (chance(rng, 0.5)) {
        let m = 65 + Math.floor(rng() * 5);
        for (let k = 0; k < 4; k++) {
          while (!sec.scale.includes(m % 12)) m++;
          ev.push(note("marimba", "fill", 3 + k / 4, 0.22, m, 0.4 + k * 0.06));
          m++;
        }
      } else {
        ev.push(hit("wood", 3, 0.45, "fill", 1.15), hit("wood", 3.25, 0.4, "fill", 1.15), hit("wood", 3.5, 0.5, "fill", 0.9));
      }
    }
  }

  /** The driving kit of intensity 1 and 2. */
  private drums(b: Bar): void {
    const { sec, idx, intensity, ev } = b;
    const rng = this.rng;
    const mood = sec.mood;
    const fillBar = idx === 7 && mood !== "intro";
    const cut = fillBar ? 2 : 4;
    const kit: NoteEvent[] = [];
    const d = (inst: Inst, beat: number, vel: number, rate?: number) => kit.push(hit(inst, beat, vel, "drums", rate));
    if (mood === "sneaky") {
      d("kick", 0, 0.85);
      d("kick", 2.5, 0.6);
      d("tom", 1.5, 0.5, 0.75);
      d("tom", 3.5, 0.45, 1);
      d("snare", 3, 0.7);
      if (intensity === 2) d("snare", 1, 0.5);
    } else if (mood === "lyrical") {
      d("kick", 0, 0.8);
      d("kick", 2, 0.7);
      d("snare", 1, 0.55);
      d("snare", 3, 0.6);
    } else {
      d("kick", 0, 0.9);
      d("kick", 1.5, 0.55);
      d("kick", 2, 0.85);
      d("snare", 1, 0.78);
      d("snare", 3, 0.8);
      if (chance(rng, 0.35)) d("snare", 2.75, 0.22);
      if (intensity === 2) {
        d("kick", 1, 0.7);
        d("kick", 3, 0.7);
        if (chance(rng, 0.5)) d("snare", 3.75, 0.4);
      }
    }
    if (intensity === 2) {
      for (let k = 0; k < 16; k++) d("hat", k / 4, [0.45, 0.2, 0.32, 0.2][k % 4]!);
      if (b.idx % 2 === 1) d("hatOpen", 3.5, 0.35);
    } else if (mood === "sneaky") {
      for (const beat of [0.5, 1.5, 2.5, 3.5]) d("hat", beat, 0.3);
    } else {
      for (let k = 0; k < 8; k++) d("hat", k / 2, k % 2 ? 0.28 : 0.42);
    }
    ev.push(...kit.filter((e) => e.beat < cut || e.inst === "hat"));
    if (fillBar) for (const [inst, beat, vel, rate] of pick(rng, FILLS)) ev.push(hit(inst, beat, vel, "fill", rate));
    if (b.rose || (idx === 0 && mood !== "intro" && (intensity === 2 || chance(rng, 0.6)))) ev.push(hit("crash", 0, 0.55, "drums"));
  }

  private brass(b: Bar): void {
    const { sec, idx, spans, intensity, ev } = b;
    const stab = (beat: number, dur: number, vel: number, center = 62) =>
      ev.push(note("brass", "brass", beat, dur, this.voicer.voice("brass", chordAt(spans, beat), center), vel));
    if (sec.mood === "lyrical") {
      for (const s of spans) ev.push(note("brass", "brass", s.beat, s.length - 0.25, this.voicer.voice("brass", s.chord, 60), 0.4));
    } else if (sec.mood === "sneaky") {
      stab(0, 0.3, 0.5, 57);
      stab(2.5, 0.25, 0.45, 57);
      if (intensity === 2) stab(1.5, 0.25, 0.4, 57);
    } else if (idx === 7 && sec.mood === "hook") {
      stab(0, 0.3, 0.6);
      stab(2, 1.5, 0.55);
    } else if (intensity === 1) {
      stab(1.5, 0.35, 0.55);
      stab(3, 0.35, 0.5);
    } else {
      stab(0, 0.3, 0.5);
      stab(1.5, 0.3, 0.55);
      stab(2.5, 0.3, 0.5);
      stab(3.5, 0.3, 0.45);
    }
  }

  private frantic(b: Bar): void {
    const { sec, spans, ev } = b;
    const shape = FRANTIC[sec.mood];
    const voiced = new Map<Chord, number[]>();
    shape.forEach((i, k) => {
      if (i < 0) return;
      const beat = k / 4;
      const chord = chordAt(spans, beat);
      let v = voiced.get(chord);
      if (!v) {
        v = this.voicer.voice("frantic", chord, 76);
        voiced.set(chord, v);
      }
      const m = i === 3 ? v[0]! + 12 : v[i]!;
      ev.push(note("xylo", "frantic", beat, 0.2, m, k % 4 === 0 ? 0.46 : 0.34));
    });
  }

  private strings(b: Bar): void {
    const { sec, spans, ev } = b;
    const center = sec.mood === "sneaky" ? 60 : 65;
    for (const s of spans) ev.push(note("strings", "strings", s.beat, s.length, this.voicer.voice("strings", s.chord, center), 0.55));
  }
}

export const GARDEN: PieceDef = {
  name: "garden",
  bpm: 112,
  beatsPerBar: BPB,
  swing: 0.54,
  bars: null,
  tail: 0,
  perform: (random) => new GardenPerformance(random),
};

/** Bars in one pass of the loop (after the intro). */
export const GARDEN_LOOP_BARS = LOOP_BARS;
export const GARDEN_INTRO_BARS = INTRO_BARS;
