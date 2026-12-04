import { noiseBurst, type SfxRecipe, tone } from "../synth.ts";
import { MALE, scaleKeys, voice, type VoiceSpec } from "./formant.ts";
import { type Hit, Kit, pings, rand, rough, shaped, wobble } from "./kit.ts";

/**
 * The Acrobat: a pompous circus showman in a striped costume, with a curled
 * moustache and huge floppy shoes. A clear, projecting male voice (a normal
 * sized head and a buzzier source than the Wanderer's) that hums, chuckles
 * and announces itself without ever saying a word. His shoes squeak.
 */

const VOICE_LEVEL = 0.05;

type Phrase = Omit<VoiceSpec, "table" | "level"> & { level?: number };

function acrobat(k: Kit, p: Phrase): void {
  voice(k, { table: MALE, formants: 1.02, tilt: 1.05, jitter: 12, bright: 13, level: VOICE_LEVEL, ...p });
}

/** A small random shift of the whole pitch line, on top of the engine's. */
const lift = (): number => rand(0.95, 1.05);

type Lines = { f0: [number, number][]; amp: [number, number][]; breath: [number, number][] };

/** Appends one syllable with a breathy "h" onset to the amp/breath/pitch lines. */
function syllable(lines: Lines, t: number, len: number, from: number, to: number, h = 0.8): void {
  lines.breath.push([t, 0], [t + 0.012, h], [t + 0.04, 0.15 * h], [t + len, 0.04]);
  lines.amp.push([t, 0], [t + 0.022, 0], [t + 0.045, 1], [t + len * 0.7, 0.7], [t + len, 0]);
  lines.f0.push([t, from], [t + len, to]);
}

/** A lip "p": the mouth snapping shut on a little puff. */
function lipPop(s: Parameters<SfxRecipe>[0], at: number, peak = 0.06): void {
  noiseBurst(s, "lowpass", 1200, 0.7, peak, 0.001, 0.035, at);
  tone(s, "sine", 380, 160, peak * 0.8, 0.001, 0.03, at);
}

export const ACROBAT_VOICES = {
  /** A pompous, closed-mouth "hmm-HM!" of self-approval. */
  hmmHm(s) {
    const k = new Kit(s);
    const d = 0.7;
    acrobat(k, {
      dur: d,
      level: VOICE_LEVEL * 1.3,
      f0: scaleKeys([[0, 150], [0.18, 146], [0.22, 140], [0.29, 196], [0.36, 214], [0.55, 192], [d, 168]], lift()),
      vowels: [[0, "mm"], [0.2, "mm"], [0.26, "nn"], [0.31, "uh"], [0.42, "uh"], [0.52, "mm"], [d, "mm"]],
      amp: [[0, 0], [0.03, 0.6], [0.16, 0.55], [0.2, 0.05], [0.26, 0.05], [0.3, 1], [0.5, 0.8], [d, 0]],
      breath: [[0, 0.4], [0.03, 0.05], [0.22, 0], [0.26, 0.45], [0.3, 0.05], [d, 0]],
      vibrato: wobble(d, 5.8, [[0, 0], [0.4, 0], [d, 30]]),
    });
    return k.finish(d);
  },
  /** A moustache-twirling "oh-ho-ho-hooo", stepping down. */
  ohoho(s) {
    const k = new Kit(s);
    const m = lift();
    const lines: Lines = { f0: [], amp: [], breath: [] };
    const notes = [196, 185, 175, 165];
    notes.forEach((p, i) => {
      const last = i === notes.length - 1;
      syllable(lines, i * 0.15, last ? 0.42 : 0.12, p * 1.04 * m, p * (last ? 0.78 : 0.95) * m);
    });
    const d = 3 * 0.15 + 0.42 + 0.01;
    acrobat(k, {
      dur: d,
      level: VOICE_LEVEL * 1.1,
      f0: lines.f0,
      vowels: [[0, "oh"], [d - 0.2, "oh"], [d, "oo"]],
      amp: lines.amp,
      breath: lines.breath,
      vibrato: wobble(d, 6, [[0, 0], [0.5, 0], [d, 45]]),
    });
    return k.finish(d);
  },
  /** A showman's "ah-HAAA!", arms flung wide. */
  ahHa(s) {
    const k = new Kit(s);
    const d = 0.8;
    acrobat(k, {
      dur: d,
      level: VOICE_LEVEL * 0.95,
      f0: scaleKeys([[0, 160], [0.12, 168], [0.17, 160], [0.23, 232], [0.3, 248], [0.62, 244], [d, 205]], lift()),
      vowels: [[0, "uh"], [0.05, "ah"], [0.14, "ah"], [0.18, "uh"], [0.24, "ah"], [d, "ah"]],
      amp: [[0, 0], [0.03, 0.7], [0.12, 0.6], [0.16, 0.08], [0.21, 0.08], [0.25, 1], [0.6, 0.85], [d, 0]],
      breath: [[0, 0.5], [0.04, 0.1], [0.17, 0.1], [0.2, 0.75], [0.25, 0.12], [d, 0.08]],
      vibrato: wobble(d, 6.2, [[0, 0], [0.32, 0], [0.5, 35], [d, 55]]),
    });
    return k.finish(d);
  },
  /** Humming his own (original) entrance march: "bm-ba-da-BAAM-bm". */
  march(s) {
    const k = new Kit(s);
    const m = lift();
    const notes: readonly (readonly [number, number, number])[] = [[0, 0.12, 147], [0.14, 0.1, 165], [0.26, 0.1, 185], [0.38, 0.3, 220], [0.72, 0.22, 147]];
    const f0: [number, number][] = [];
    const amp: [number, number][] = [];
    const vowels: [number, "mm" | "uh"][] = [];
    for (const [t, len, f] of notes) {
      f0.push([t, f * m], [t + len, f * m * 0.99]);
      amp.push([t, 0.15], [t + 0.02, 0.9], [t + len * 0.75, 0.75], [t + len, 0.15]);
      vowels.push([t, "mm"], [t + 0.03, "uh"], [t + len - 0.03, "uh"], [t + len, "mm"]);
    }
    const d = 0.95;
    acrobat(k, {
      dur: d,
      level: VOICE_LEVEL * 1.5,
      f0,
      vowels,
      amp: [[0, 0], ...amp, [d, 0]],
      breath: [[0, 0.05], [d, 0.05]],
      vibrato: wobble(d, 5.5, [[0, 0], [0.45, 0], [0.6, 30], [d, 20]]),
    });
    return k.finish(d);
  },
  /** A self-important throat-clearing "a-HEM, hm." */
  ahem(s) {
    const k = new Kit(s);
    const d = 0.62;
    acrobat(k, {
      dur: d,
      level: VOICE_LEVEL * 1.2,
      f0: scaleKeys([[0, 128], [0.1, 122], [0.15, 172], [0.28, 162], [0.36, 150], [0.44, 132], [d, 118]], lift()),
      vowels: [[0, "uh"], [0.12, "uh"], [0.16, "eh"], [0.28, "eh"], [0.34, "mm"], [d, "mm"]],
      amp: [[0, 0], [0.02, 0.6], [0.1, 0.5], [0.13, 0.1], [0.16, 1], [0.3, 0.8], [0.36, 0.45], [0.5, 0.35], [d, 0]],
      breath: [[0, 0.7], [0.04, 0.2], [0.12, 0.1], [0.14, 0.6], [0.17, 0.1], [d, 0]],
      mod: rough(d, 42, [[0, 0.75], [0.13, 0.75], [0.17, 0.1], [d, 0.15]]),
    });
    return k.finish(d);
  },
  /** Warming up for the big leap: "hup! hup!" (lips snapping shut). */
  hupHup(s) {
    const k = new Kit(s);
    const m = lift();
    const lines: Lines = { f0: [], amp: [], breath: [] };
    syllable(lines, 0, 0.13, 205 * m, 196 * m, 1);
    syllable(lines, 0.24, 0.13, 226 * m, 214 * m, 1);
    const d = 0.38;
    acrobat(k, { dur: d, level: VOICE_LEVEL * 1.3, f0: lines.f0, vowels: [[0, "uh"], [d, "uh"]], amp: lines.amp, breath: lines.breath });
    lipPop(s, s.at + 0.13, 0.05);
    lipPop(s, s.at + 0.37, 0.05);
    return k.finish(0.45);
  },
} satisfies Record<string, SfxRecipe>;

/** A rubbery clown-shoe squeak (one oscillator through one band-pass), starting `t0` s in. */
function squeak(k: Kit, t0: number, len: number, base: number, peak: number, rise = 0.55): void {
  const bp = k.filter("bandpass", rand(1900, 2500), 2.5);
  bp.connect(k.s.out);
  const wob = wobble(len, rand(28, 40), 0.035);
  shaped(
    k,
    "sawtooth",
    t0,
    len,
    (t) => base * (1 + rise * Math.sin((Math.PI * 0.85 * t) / len)) * (1 + wob(t)),
    (t) => peak * Math.pow(Math.sin((Math.PI * t) / len), 0.6),
    bp,
    1500,
  );
}

/** Big floppy shoes on the lawn: a flat "flap", and the squeak of the rubber. Quiet. */
export const ACROBAT_STEPS = {
  /** A floppy flap and one rubbery squeak. */
  squeak(s) {
    const k = new Kit(s);
    const v = rand(0.8, 1.1);
    noiseBurst(s, "bandpass", rand(650, 850), 1, 0.13 * v, 0.002, rand(0.04, 0.055));
    tone(s, "sine", rand(125, 145), 70, 0.09 * v, 0.004, 0.05);
    squeak(k, rand(0.015, 0.03), rand(0.07, 0.095), rand(650, 820), 0.16 * v);
    return k.finish(0.15);
  },
  /** Heel and toe: two little squeaks, the second higher. */
  squeakSqueak(s) {
    const k = new Kit(s);
    const v = rand(0.8, 1.1);
    const base = rand(620, 760);
    noiseBurst(s, "bandpass", rand(700, 900), 1, 0.1 * v, 0.002, 0.04);
    const gap = rand(0.075, 0.09);
    squeak(k, 0.01, 0.06, base, 0.17 * v, 0.4);
    squeak(k, 0.01 + gap, 0.055, base * 1.25, 0.14 * v, 0.35);
    return k.finish(0.17);
  },
  /** Mostly flop: a double slap of the long shoe and a tiny "eep" as it lifts. */
  flop(s) {
    const k = new Kit(s);
    const v = rand(0.8, 1.1);
    noiseBurst(s, "bandpass", rand(600, 760), 1.1, 0.12 * v, 0.002, 0.04);
    noiseBurst(s, "bandpass", rand(900, 1100), 1.1, 0.08 * v, 0.002, 0.035, s.at + rand(0.045, 0.06));
    tone(s, "sine", rand(110, 130), 65, 0.08 * v, 0.004, 0.05);
    squeak(k, rand(0.09, 0.1), 0.04, rand(900, 1050), 0.07 * v, 0.3);
    return k.finish(0.16);
  },
} satisfies Record<string, SfxRecipe>;

/** When the "HUP!" of `acrobatHup` peaks, in seconds from its start (for timing it to the take-off). */
export const HUP_ACCENT = 0.31;

/** The leap: a showman's "ah-leh-HUP!", the last syllable at `HUP_ACCENT`. */
export const acrobatHup: SfxRecipe = (s) => {
  const k = new Kit(s);
  const m = lift();
  const d = 0.46;
  acrobat(k, {
    dur: d,
    level: VOICE_LEVEL * 1.05,
    f0: [[0, 160 * m], [0.1, 172 * m], [0.15, 186 * m], [0.24, 198 * m], [0.27, 205 * m], [0.31, 262 * m], [0.4, 292 * m], [d, 270 * m]],
    vowels: [[0, "ah"], [0.09, "ah"], [0.13, "ll"], [0.16, "eh"], [0.24, "eh"], [0.3, "uh"], [0.39, "uh"], [d, "oo"]],
    amp: [[0, 0], [0.025, 0.7], [0.1, 0.6], [0.13, 0.4], [0.16, 0.7], [0.24, 0.6], [0.27, 0.05], [0.29, 0.05], [0.315, 1], [0.39, 0.9], [0.42, 0], [d, 0]],
    breath: [[0, 0.3], [0.03, 0.06], [0.26, 0.06], [0.285, 0.95], [0.31, 0.2], [0.4, 0.1], [d, 0]],
    vibrato: wobble(d, 6.5, [[0, 0], [0.32, 0], [d, 30]]),
  });
  lipPop(s, s.at + 0.415, 0.07);
  return k.finish(0.5);
};

/** The take-off: a big springy "b-yoyoyoing!" rising into the air, and the shoes pushing off. */
export const springBoing: SfxRecipe = (s) => {
  const k = new Kit(s);
  noiseBurst(s, "lowpass", 600, 0.7, 0.16, 0.002, 0.06);
  tone(s, "sine", 150, 70, 0.14, 0.003, 0.07);
  const d = 0.5;
  const spring = rand(13, 15.5);
  const lp = k.filter("lowpass", 2400, 1.2);
  lp.connect(s.out);
  const f = (t: number) => 150 * Math.pow(2.6, Math.min(1, t / 0.34)) * Math.pow(2, (280 * Math.exp(-t / 0.18) * Math.sin(2 * Math.PI * spring * t)) / 1200);
  const amp = (t: number) => Math.min(1, t / 0.008) * Math.exp(-t / 0.2);
  shaped(k, "triangle", 0, d, f, (t) => 0.22 * amp(t), lp);
  shaped(k, "sawtooth", 0, 0.22, (t) => f(t) * 2, (t) => 0.035 * amp(t) * Math.exp(-t / 0.05), lp);
  return k.finish(d);
};

/** The crash-landing: a flat thud, the body flopping, the long shoes slapping down and the costume's bells jingling. */
export const acrobatCrash: SfxRecipe = (s) => {
  const k = new Kit(s);
  tone(s, "sine", 132, 38, 0.42, 0.004, 0.24);
  noiseBurst(s, "lowpass", 520, 0.7, 0.3, 0.002, 0.12);
  const flop = s.at + rand(0.06, 0.08);
  noiseBurst(s, "bandpass", 850, 0.8, 0.24, 0.003, 0.09, flop);
  tone(s, "sine", 96, 50, 0.2, 0.004, 0.12, flop);
  noiseBurst(s, "bandpass", 1250, 1, 0.1, 0.002, 0.05, flop + rand(0.07, 0.09));
  // Little bells on the costume, jingling as it shakes (two trains so they ring over each other).
  const bells: Hit[][] = [[], []];
  const pitches = [2793, 3322, 3951];
  let t = 0.015;
  for (let i = 0; t < 0.42; i++) {
    const peak = rand(0.035, 0.06) * (1 - t * 1.4);
    bells[i % 2].push({ t, peak, attack: 0.001, decay: rand(0.12, 0.18), freq: pitches[Math.floor(Math.random() * pitches.length)] * rand(0.99, 1.01) });
    t += rand(0.035, 0.08);
  }
  pings(k, "sine", bells[0]);
  pings(k, "sine", bells[1]);
  return k.finish(0.62);
};

/** The air knocked out of him on landing: "OOF!". */
export const acrobatOof: SfxRecipe = (s) => {
  const k = new Kit(s);
  const m = lift();
  const d = 0.3;
  acrobat(k, {
    dur: d,
    level: VOICE_LEVEL * 1.25,
    f0: [[0, 168 * m], [0.03, 186 * m], [0.18, 122 * m], [d, 100 * m]],
    vowels: [[0, "uh"], [0.05, "oo"], [0.2, "oo"], [d, "uh"]],
    amp: [[0, 0], [0.01, 1], [0.08, 0.8], [0.18, 0.25], [0.22, 0], [d, 0]],
    breath: [[0, 0.95], [0.035, 0.35], [0.16, 0.4], [0.22, 0.6], [d, 0]],
    mod: rough(d, 45, 0.4),
  });
  return k.finish(d);
};

/** Back on his (wobbly) feet: a woozy, then very proud "ta-DAAA!" with a little bell. */
export const acrobatTaDa: SfxRecipe = (s) => {
  const k = new Kit(s);
  const m = lift();
  const d = 0.98;
  const dizzy = wobble(d, 3.2, [[0, 70], [0.2, 50], [0.34, 0], [d, 0]]);
  acrobat(k, {
    dur: d,
    level: VOICE_LEVEL * 1.05,
    f0: [[0, 172 * m], [0.15, 164 * m], [0.24, 160 * m], [0.29, 218 * m], [0.36, 236 * m], [0.75, 246 * m], [d, 224 * m]],
    vowels: [[0, "ah"], [0.16, "ah"], [0.2, "uh"], [0.27, "uh"], [0.31, "ah"], [d, "ah"]],
    amp: [[0, 0], [0.015, 0.75], [0.14, 0.6], [0.18, 0.05], [0.27, 0.05], [0.3, 1], [0.75, 0.85], [d, 0]],
    breath: [[0, 0.3], [0.02, 0.05], [d, 0.06]],
    bend: dizzy,
    vibrato: wobble(d, 6, [[0, 0], [0.4, 0], [0.6, 45], [d, 60]]),
  });
  // The "t" and the "d".
  noiseBurst(s, "bandpass", 3400, 1.4, 0.07, 0.001, 0.012);
  noiseBurst(s, "lowpass", 1400, 0.7, 0.06, 0.001, 0.015, s.at + 0.275);
  // A tiny circus bell for the flourish.
  tone(s, "sine", 2637, 2637, 0.045, 0.002, 0.4, s.at + 0.32);
  tone(s, "sine", 2637 * 2.76, 2637 * 2.76, 0.012, 0.002, 0.15, s.at + 0.32);
  return k.finish(d + 0.05);
};

/** Defeated: a comic deflating wail, flapping like a balloon letting go, then a flop and a last jingle of bells. */
export const acrobatDeath: SfxRecipe = (s) => {
  const k = new Kit(s);
  const m = lift();
  const d = 1.05;
  const flap = wobble(d, [[0, 7], [0.4, 12], [d, 26]], [[0, 0], [0.3, 0.12], [0.7, 0.4], [d, 0.6]]);
  acrobat(k, {
    dur: d,
    level: VOICE_LEVEL * 1.1,
    f0: [[0, 238 * m], [0.08, 284 * m], [0.28, 272 * m], [0.6, 168 * m], [0.9, 108 * m], [d, 84 * m]],
    vowels: [[0, "ah"], [0.32, "ah"], [0.6, "oh"], [0.88, "oo"], [d, "oo"]],
    amp: [[0, 0], [0.04, 0.9], [0.3, 1], [0.7, 0.8], [0.95, 0.4], [d, 0]],
    breath: [[0, 0.3], [0.05, 0.08], [0.8, 0.2], [d, 0.35]],
    vibrato: wobble(d, 5.5, [[0, 0], [0.12, 40], [0.3, 20], [d, 10]]),
    mod: (t) => 1 + flap(t),
    modBreath: true,
  });
  const flop = s.at + 1.08;
  tone(s, "sine", 120, 45, 0.3, 0.004, 0.2, flop);
  noiseBurst(s, "lowpass", 600, 0.7, 0.22, 0.003, 0.14, flop);
  const bells: Hit[] = [];
  for (let t = 1.1; t < 1.34; t += rand(0.05, 0.08)) bells.push({ t, peak: rand(0.025, 0.04), attack: 0.001, decay: rand(0.08, 0.12), freq: rand(2700, 3900) });
  pings(k, "sine", bells);
  return k.finish(1.45);
};
