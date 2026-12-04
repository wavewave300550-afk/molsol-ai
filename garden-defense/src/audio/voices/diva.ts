import { drum, noiseBurst, type SfxRecipe, tone } from "../synth.ts";
import { FEMALE, scaleKeys, voice, type VoiceSpec } from "./formant.ts";
import { drive, fade, glide, Kit, rand, rough, shaped, softLimit, sweep, wobble } from "./kit.ts";

/**
 * The Diva: a vain, theatrical zombie in a towering wig. A bright female voice
 * (higher, wider formants, a gentle high-shelf so it never gets shrill) that
 * hums, laughs, huffs and, when the wig flies off, shrieks like an opera star.
 */

const VOICE_LEVEL = 0.05;

type Phrase = Omit<VoiceSpec, "table" | "level"> & { level?: number };

function diva(k: Kit, p: Phrase): void {
  voice(k, { table: FEMALE, formants: 1, tilt: 1.0, jitter: 10, bright: 10, level: VOICE_LEVEL, ...p });
}

const lift = (): number => rand(0.95, 1.05);

/** Syllable helper: appends a breathy "h" + vowel onset, a hold and a release to amp/breath/pitch lines. */
function syllable(
  lines: { f0: [number, number][]; amp: [number, number][]; breath: [number, number][] },
  t: number,
  len: number,
  from: number,
  to: number,
  h = 0.9,
): void {
  lines.breath.push([t, 0], [t + 0.012, h], [t + 0.04, 0.2 * h], [t + len, 0.05]);
  lines.amp.push([t, 0], [t + 0.025, 0], [t + 0.045, 1], [t + len * 0.65, 0.65], [t + len, 0]);
  lines.f0.push([t, from], [t + len, to]);
}

export const DIVA_VOICES = {
  /** A haughty closed-mouth "mm-HMM!". */
  mmHmm(s) {
    const k = new Kit(s);
    const d = 0.75;
    diva(k, {
      dur: d,
      level: VOICE_LEVEL * 4.4,
      f0: scaleKeys([[0, 300], [0.16, 290], [0.2, 280], [0.27, 380], [0.34, 440], [0.58, 415], [d, 350]], lift()),
      vowels: [[0, "mm"], [0.2, "mm"], [0.27, "nn"], [0.33, "mm"], [d, "mm"]],
      amp: [[0, 0], [0.03, 0.65], [0.15, 0.6], [0.19, 0.05], [0.25, 0.05], [0.3, 1], [0.55, 0.85], [d, 0]],
      breath: [[0, 0], [0.22, 0], [0.25, 0.35], [0.3, 0.04], [d, 0]],
      vibrato: wobble(d, 6, [[0, 0], [0.4, 0], [d, 35]]),
    });
    return k.finish(d);
  },
  /** A dismissive nasal "hmph!" ending in a little lip puff. */
  hmph(s) {
    const k = new Kit(s);
    diva(k, {
      dur: 0.27,
      level: VOICE_LEVEL * 4,
      f0: scaleKeys([[0, 420], [0.08, 400], [0.27, 300]], lift()),
      vowels: [[0, "nn"], [0.1, "mm"], [0.27, "mm"]],
      breath: [[0, 0], [0.02, 0.6], [0.07, 0.25], [0.2, 0.1], [0.26, 0]],
      amp: [[0, 0], [0.05, 0], [0.08, 1], [0.2, 0.7], [0.26, 0]],
    });
    noiseBurst(s, "lowpass", 1100, 0.7, 0.1, 0.002, 0.07, s.at + 0.26);
    noiseBurst(s, "bandpass", 1800, 1.2, 0.05, 0.001, 0.03, s.at + 0.265);
    return k.finish(0.42);
  },
  /** A showy "ooh-la-laaa" with a little melisma at the end. */
  oohLaLa(s) {
    const k = new Kit(s);
    const d = 1.15;
    diva(k, {
      dur: d,
      trackF1: true,
      f0: scaleKeys(
        [
          [0, 340], [0.07, 392], [0.3, 392], [0.36, 523], [0.52, 523], [0.57, 659], [0.64, 659], [0.68, 587],
          [0.74, 587], [0.78, 523], [0.84, 523], [0.88, 494], [0.94, 494], [0.98, 440], [d, 430],
        ],
        lift(),
      ),
      vowels: [[0, "oo"], [0.3, "oo"], [0.33, "ll"], [0.37, "ah"], [0.52, "ah"], [0.54, "ll"], [0.58, "ah"], [d, "ah"]],
      amp: [[0, 0], [0.05, 0.7], [0.3, 0.85], [0.335, 0.45], [0.38, 1], [0.52, 0.95], [0.545, 0.5], [0.59, 1], [0.95, 0.85], [d, 0]],
      breath: [[0, 0.1], [d, 0.12]],
      vibrato: wobble(d, 6.2, [[0, 10], [0.3, 25], [0.55, 10], [0.95, 45], [d, 70]]),
    });
    return k.finish(d);
  },
  /** A snooty "ah-ha-ha-haaa" laugh, stepping down. */
  haHaHa(s) {
    const k = new Kit(s);
    const m = lift();
    const lines = { f0: [] as [number, number][], amp: [] as [number, number][], breath: [] as [number, number][] };
    const notes = [523, 494, 466, 440];
    notes.forEach((p, i) => {
      const last = i === notes.length - 1;
      syllable(lines, i * 0.14, last ? 0.4 : 0.11, p * 1.03 * m, p * (last ? 0.8 : 0.94) * m);
    });
    const d = 3 * 0.14 + 0.4 + 0.01;
    diva(k, {
      dur: d,
      trackF1: true,
      f0: lines.f0,
      vowels: [[0, "ah"], [d, "ah"]],
      amp: lines.amp,
      breath: lines.breath,
      vibrato: wobble(d, 6.5, [[0, 0], [0.45, 0], [d, 50]]),
    });
    return k.finish(d);
  },
  /** An air kiss: a lip smack, a "mwah" and a tiny sparkle. */
  mwah(s) {
    const k = new Kit(s);
    noiseBurst(s, "bandpass", 2400, 2, 0.12, 0.001, 0.012);
    tone(s, "sine", 1400, 900, 0.05, 0.001, 0.02);
    diva(k, {
      t0: 0.03,
      dur: 0.42,
      trackF1: true,
      f0: scaleKeys([[0, 330], [0.07, 380], [0.12, 470], [0.3, 420], [0.42, 370]], lift()),
      vowels: [[0, "mm"], [0.05, "mm"], [0.09, "oo"], [0.15, "ah"], [0.42, "ah"]],
      amp: [[0, 0], [0.03, 0.55], [0.06, 0.55], [0.13, 1], [0.3, 0.75], [0.42, 0]],
      breath: [[0, 0], [0.3, 0.1], [0.42, 0.2]],
    });
    tone(s, "sine", 2637, 2637, 0.03, 0.004, 0.12, s.at + 0.42);
    tone(s, "sine", 3520, 3520, 0.02, 0.004, 0.1, s.at + 0.47);
    return k.finish(0.62);
  },
  /** A sassy "uh-uh" (no, no, darling). */
  uhUh(s) {
    const k = new Kit(s);
    const d = 0.5;
    diva(k, {
      dur: d,
      level: VOICE_LEVEL * 1.2,
      f0: scaleKeys([[0, 470], [0.12, 440], [0.2, 400], [0.24, 340], [d, 300]], lift()),
      vowels: [[0, "uh"], [d, "uh"]],
      amp: [[0, 0], [0.012, 1], [0.11, 0.8], [0.15, 0.05], [0.21, 0.05], [0.225, 0.9], [0.38, 0.6], [d, 0]],
      breath: [[0, 0], [d, 0.15]],
    });
    return k.finish(d);
  },
} satisfies Record<string, SfxRecipe>;

export const DIVA_RAGES = {
  /** A furious, gravelly "hrrgh!". */
  hrrgh(s) {
    const k = new Kit(s);
    const d = 0.6;
    diva(k, {
      dur: d,
      level: VOICE_LEVEL * 1.9,
      f0: scaleKeys([[0, 300], [0.15, 350], [d, 250]], lift()),
      vowels: [[0, "er"], [0.3, "er"], [d, "uh"]],
      amp: [[0, 0], [0.05, 0], [0.09, 1], [0.4, 0.8], [d, 0]],
      breath: [[0, 0], [0.03, 0.9], [0.08, 0.35], [0.5, 0.3], [d, 0]],
      mod: rough(d, 38, 0.75),
      jitter: 40,
    });
    return k.finish(d);
  },
  /** A short, punchy "ugh!" and an exasperated exhale. */
  ugh(s) {
    const k = new Kit(s);
    const d = 0.44;
    diva(k, {
      dur: d,
      level: VOICE_LEVEL * 1.25,
      f0: scaleKeys([[0, 380], [0.05, 410], [0.3, 280]], lift()),
      vowels: [[0, "uh"], [d, "uh"]],
      amp: [[0, 0], [0.008, 1], [0.12, 0.75], [0.28, 0.2], [0.32, 0]],
      breath: [[0, 0], [0.26, 0], [0.3, 0.45], [d, 0]],
      mod: rough(d, 50, 0.3),
    });
    return k.finish(d);
  },
  /** A bull-like snort through the nose, then a hot huff. */
  snort(s) {
    const k = new Kit(s);
    const flutter = rough(0.2, rand(24, 30), 0.85);
    sweep(k, "bandpass", 1.3, 0, 0.2, (t) => 700 + 500 * (t / 0.2), (t) => 0.34 * Math.min(1, t / 0.03) * flutter(t), k.s.out, 1500);
    diva(k, {
      t0: 0.26,
      dur: 0.4,
      level: VOICE_LEVEL * 1.8,
      f0: scaleKeys([[0, 320], [0.4, 260]], lift()),
      vowels: [[0, "uh"], [0.4, "ah"]],
      amp: [[0, 0], [0.04, 0.45], [0.12, 0.2], [0.25, 0]],
      breath: [[0, 0], [0.03, 1], [0.2, 0.5], [0.4, 0]],
    });
    return k.finish(0.66);
  },
  /** A low, rattling growl, building and fading. */
  growl(s) {
    const k = new Kit(s);
    const d = 0.75;
    diva(k, {
      dur: d,
      f0: scaleKeys([[0, 190], [0.2, 235], [0.55, 228], [d, 170]], lift()),
      vowels: [[0, "er"], [0.3, "uh"], [0.6, "ah"], [d, "uh"]],
      amp: [[0, 0], [0.08, 0.8], [0.4, 1], [d, 0]],
      breath: [[0, 0.3], [d, 0.3]],
      level: VOICE_LEVEL * 1.3,
      mod: rough(d, 44, 0.85),
      modBreath: true,
      jitter: 50,
    });
    return k.finish(d);
  },
  /** A growl that bursts into an outraged "AH!". */
  grrAh(s) {
    const k = new Kit(s);
    const d = 0.75;
    diva(k, {
      dur: d,
      trackF1: true,
      level: VOICE_LEVEL * 0.9,
      f0: scaleKeys([[0, 230], [0.33, 240], [0.37, 400], [0.45, 440], [d, 330]], lift()),
      vowels: [[0, "er"], [0.33, "er"], [0.38, "ah"], [d, "ah"]],
      amp: [[0, 0], [0.05, 0.7], [0.3, 0.8], [0.35, 0.2], [0.38, 1], [0.6, 0.8], [d, 0]],
      breath: [[0, 0.2], [0.35, 0.2], [0.38, 0.5], [0.45, 0.15], [d, 0.1]],
      mod: rough(d, 42, [[0, 0.8], [0.34, 0.8], [0.38, 0.15], [d, 0.25]]),
    });
    return k.finish(d);
  },
} satisfies Record<string, SfxRecipe>;

export const DIVA_STEPS = {
  /** Heel and toe on a garden flagstone: a crisp "click-clack". */
  flagstone(s) {
    const v = rand(0.8, 1.1);
    const toe = s.at + rand(0.05, 0.068);
    noiseBurst(s, "bandpass", rand(2800, 3300), 3, 0.1 * v, 0.001, 0.018);
    tone(s, "sine", rand(1750, 1950), 1650, 0.05 * v, 0.001, 0.03);
    noiseBurst(s, "bandpass", rand(2100, 2500), 2.5, 0.065 * v, 0.001, 0.022, toe);
    tone(s, "sine", rand(1350, 1500), 1300, 0.03 * v, 0.001, 0.025, toe);
    return 0.12;
  },
  /** Heels sinking into the lawn: a duller tick and a brush of grass. */
  lawn(s) {
    const v = rand(0.8, 1.1);
    noiseBurst(s, "bandpass", rand(1500, 1900), 2, 0.08 * v, 0.001, 0.02);
    tone(s, "sine", rand(1050, 1200), 950, 0.045 * v, 0.001, 0.025);
    noiseBurst(s, "bandpass", rand(2000, 2600), 1.2, 0.02 * v, 0.006, 0.05, s.at + rand(0.04, 0.055));
    return 0.12;
  },
} satisfies Record<string, SfxRecipe>;

/** A short dramatic orchestra hit: a sawtooth chord through a closing low-pass. */
function stab(k: Kit, t0: number, notes: readonly number[], peak: number, len: number): void {
  const at = k.at + t0;
  const lp = k.filter("lowpass", 3200, 1.3);
  const g = k.gain(0);
  lp.connect(g).connect(k.s.out);
  drive(lp.frequency, at, len, 200, (t) => 550 + 3000 * Math.exp(-t / 0.09));
  drive(g.gain, at, len, 800, (t) => peak * (t < 0.006 ? t / 0.006 : Math.exp(-(t - 0.006) / 0.16)) * fade(t, len));
  for (const f of notes) {
    const o = k.osc("sawtooth", f * k.pitch);
    o.detune.value = rand(-8, 8);
    o.connect(lp);
    k.run(o, at, at + len + 0.01);
  }
}

/**
 * The wig flies off: a dramatic orchestra stab and a sharp gasp, then a huge
 * operatic shriek sliding up to a wobbling top note ("ah" opening to "ee"),
 * a voice crack, and a breathless, wailing fall.
 */
export const divaScream: SfxRecipe = (s) => {
  const k = new Kit(s);
  const total = 2.3;
  // Orchestra: a diminished-chord stab, a timpani hit and a soft cymbal.
  stab(k, 0, [130.8, 155.6, 185, 220, 261.6], 0.07, 0.6);
  drum(s, s.at, 0.3, 98);
  noiseBurst(s, "highpass", 4200, 0.6, 0.04, 0.004, 0.55);
  // A sharp, rising gasp.
  sweep(k, "bandpass", 1.6, 0.03, 0.15, (t) => 900 + 1600 * (t / 0.15), (t) => 0.26 * Math.pow(t / 0.15, 1.4));

  const t0 = 0.15;
  const d = total - t0 - 0.03;
  const top = 1.07;
  const line: [number, number][] = [
    [0, 760], [0.04, 700], [0.11, 500], [0.19, 620], [0.45, 700], [0.8, 1040], [0.97, 1180], [top, 1200],
    [top + 0.015, 1700], [top + 0.07, 1650], [top + 0.09, 880], [top + 0.12, 880], [1.45, 640], [1.75, 420], [2.0, 300], [d, 250],
  ];
  const limit = softLimit(k, 0.38, 0.52);
  const tremble = wobble(d, 7.3, [[0, 0], [0.5, 0], [0.85, 0.22], [top, 0.3], [1.2, 0.15], [1.6, 0.35], [d, 0.2]]);
  voice(k, {
    t0,
    dur: d,
    table: FEMALE,
    formants: 1.04,
    tilt: 1.05,
    bright: -2,
    trackF1: true,
    layers: [-14, 13],
    jitter: 18,
    level: 0.042,
    f0: line,
    vowels: [[0, "uh"], [0.11, "ah"], [0.55, "ah"], [0.9, "eh"], [1.03, "ee"], [top + 0.09, "ee"], [1.3, "ah"], [1.75, "oh"], [d, "oo"]],
    amp: [
      [0, 0], [0.015, 0.35], [0.05, 0.05], [0.09, 0], [0.12, 0.6], [0.25, 0.85], [0.75, 1], [top, 1], [top + 0.015, 0.42],
      [top + 0.07, 0.38], [top + 0.09, 0.3], [top + 0.13, 0.9], [1.4, 0.75], [1.75, 0.45], [2.0, 0.15], [d, 0],
    ],
    breath: [[0, 0], [0.11, 0], [0.15, 0.25], [top - 0.02, 0.15], [top + 0.04, 0.6], [top + 0.11, 0.2], [1.45, 0.3], [1.85, 0.4], [d, 0]],
    vibrato: wobble(d, [[0, 5.6], [0.9, 6.4], [1.2, 6.6], [d, 4.4]], [[0, 0], [0.3, 0], [0.85, 85], [top, 95], [1.2, 60], [1.5, 120], [d, 90]]),
    mod: (t) => 1 + tremble(t),
    out: limit,
  });
  // A comic string tremolo rising under her, an octave down, until the crack.
  const swell = top + 0.06 - 0.2;
  const trem = wobble(swell, 11, 0.45);
  const lp = k.filter("lowpass", 1400, 0.8);
  lp.connect(k.s.out);
  for (const detune of [-10, 9]) {
    const o = shaped(k, "sawtooth", t0 + 0.2, swell, (t) => glide(line, t + 0.2) * 0.5, (t) => 0.025 * Math.min(1, t / 0.5) * (1 + trem(t)), lp);
    o.detune.value = detune;
  }
  return k.finish(total);
};

/** An angry heel stomp: a low thump with a sharp heel click. */
export const divaStomp: SfxRecipe = (s) => {
  tone(s, "sine", rand(110, 128), 42, 0.42, 0.003, 0.18);
  noiseBurst(s, "lowpass", 450, 0.8, 0.28, 0.002, 0.08);
  noiseBurst(s, "bandpass", rand(3000, 3400), 2.5, 0.16, 0.001, 0.025, s.at + 0.004);
  tone(s, "sine", rand(1450, 1600), 1250, 0.07, 0.001, 0.03, s.at + 0.004);
  noiseBurst(s, "bandpass", 2600, 1, 0.03, 0.01, 0.08, s.at + 0.02);
  return 0.25;
};

/** A dramatic swoon: "oh... ohhh!" falling into a sigh, then a soft flop on the lawn. */
export const divaDeath: SfxRecipe = (s) => {
  const k = new Kit(s);
  const d = 1.12;
  diva(k, {
    dur: d,
    trackF1: true,
    f0: scaleKeys([[0, 470], [0.08, 440], [0.3, 400], [0.42, 660], [0.5, 700], [0.62, 640], [0.9, 420], [d, 280]], lift()),
    vowels: [[0, "oh"], [0.34, "oh"], [0.42, "uh"], [0.48, "oh"], [0.9, "oh"], [d, "oo"]],
    amp: [[0, 0], [0.04, 0.55], [0.25, 0.4], [0.34, 0], [0.42, 0], [0.47, 1], [0.65, 0.9], [0.95, 0.5], [d, 0]],
    breath: [[0, 0.3], [0.3, 0.3], [0.37, 0.6], [0.42, 0.2], [1.0, 0.5], [d, 0]],
    vibrato: wobble(d, 5.5, [[0, 0], [0.55, 0], [0.8, 60], [d, 80]]),
  });
  const flop = s.at + 1.15;
  tone(s, "sine", 130, 48, 0.3, 0.004, 0.2, flop);
  noiseBurst(s, "lowpass", 600, 0.7, 0.24, 0.003, 0.15, flop);
  noiseBurst(s, "bandpass", 3000, 0.8, 0.05, 0.01, 0.12, flop + 0.01);
  return k.finish(1.4);
};

/** The wig lands on the grass: a soft fluffy "flump" and a puff of hairspray. */
export const wigLand: SfxRecipe = (s) => {
  const k = new Kit(s);
  sweep(k, "lowpass", 0.7, 0, 0.24, () => 650, (t) => 0.24 * (t < 0.012 ? t / 0.012 : Math.exp(-(t - 0.012) / 0.05)) + 0.07 * Math.max(0, Math.sin(((t - 0.09) / 0.1) * Math.PI)) * (t > 0.09 && t < 0.19 ? 1 : 0));
  tone(s, "sine", 150, 80, 0.08, 0.006, 0.08);
  noiseBurst(s, "bandpass", 4200, 0.8, 0.055, 0.03, 0.16, s.at + 0.04);
  noiseBurst(s, "bandpass", 2000, 1, 0.045, 0.02, 0.1, s.at + 0.01);
  return k.finish(0.3);
};
