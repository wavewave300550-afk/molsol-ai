import { noiseBurst, type SfxRecipe, tone } from "../synth.ts";
import { MALE, scaleKeys, voice, type VoiceSpec } from "./formant.ts";
import { clamp, type Contour, drive, glide, type Hit, Kit, noiseHits, pings, rand, rough, shaped, softLimit, sweep, wobble } from "./kit.ts";

/**
 * The Phase 8 plants:
 * - the Maple Cyclone's spinning winged seeds (a papery "fwip-fwip" whirr),
 *   slicing through zombies, swinging round at the far end and caught again;
 * - the Devouring Pitcher, a giant jug-shaped plant with a big, round, deep
 *   wordless voice: lunge, gulp, chew, "mmm", stomach gurgles, the burp;
 * - the Shy Mimosa folding its leaves, its glassy shield and its shockwave.
 */

// ------------------------------------------------------------------ Maple Cyclone

/** The papery flutter of a spinning samara: a pulse train (0..1) at `rate` Hz, which may change over time. */
function flutter(dur: number, rate: Contour): (t: number) => number {
  const spin = wobble(dur, rate, 1);
  return (t) => Math.pow(0.5 + 0.5 * spin(t), 2.2);
}

/** The throw: a quick whoosh, then the seed's whirring "fwfwfwfw" spinning away and fading. */
export const samaraThrow: SfxRecipe = (s) => {
  const k = new Kit(s);
  sweep(k, "bandpass", 1.3, 0, 0.14, (t) => 700 * Math.pow(3800 / 700, t / 0.14), (t) => 0.5 * Math.min(1, t / 0.03) * Math.exp(-t / 0.05));
  const d = rand(0.7, 0.82);
  const rate = rand(17, 21);
  const whirr = flutter(d + 0.05, [[0, rate], [d, rate * 0.75]]);
  const env = (t: number) => Math.min(1, t / 0.05) * Math.exp(-t / (d * 0.38));
  sweep(k, "bandpass", 1.6, 0.05, d, (t) => 2600 - 1300 * (t / d), (t) => 0.4 * env(t) * (0.15 + 0.85 * whirr(t)), s.out, 900);
  // The seed's wing humming as it spins.
  shaped(k, "triangle", 0.05, d * 0.7, (t) => 330 - 60 * (t / d), (t) => 0.035 * env(t) * (0.3 + 0.7 * whirr(t + 0.012)), s.out, 900);
  return k.finish(d + 0.06);
};

/** At the far end the seed swings round: the whirr swells and bends, like a little helicopter turning. */
export const samaraTurn: SfxRecipe = (s) => {
  const k = new Kit(s);
  const d = 0.5;
  const rate = rand(16, 19);
  const whirr = flutter(d, [[0, rate], [d / 2, rate * 1.25], [d, rate]]);
  const swell = (t: number) => Math.pow(Math.sin((Math.PI * t) / d), 1.5);
  sweep(k, "bandpass", 1.5, 0, d, (t) => 1500 + 1100 * Math.sin((Math.PI * t) / d), (t) => 0.26 * swell(t) * (0.2 + 0.8 * whirr(t)), s.out, 900);
  sweep(k, "lowpass", 0.8, 0, d, () => 900, (t) => 0.08 * swell(t));
  return k.finish(d);
};

/** A slicing, papery "thwip!" as a spinning seed cuts through a zombie. */
export const samaraHit: SfxRecipe = (s) => {
  const k = new Kit(s);
  const len = rand(0.045, 0.06);
  const top = rand(4200, 5200);
  sweep(k, "bandpass", 2.2, 0, len, (t) => top * Math.pow(1400 / top, t / len), (t) => 0.45 * Math.min(1, t / 0.003) * Math.exp(-t / 0.02));
  noiseBurst(s, "highpass", 6000, 0.7, 0.06, 0.0008, 0.012);
  tone(s, "sine", rand(240, 290), 110, 0.16, 0.002, 0.05, s.at + 0.012);
  noiseBurst(s, "lowpass", 900, 0.7, 0.09, 0.002, 0.035, s.at + 0.01);
  return k.finish(0.12);
};

/** Home again: the seed's last "fwip" and a woody "tock" as the plant catches it. */
export const samaraCatch: SfxRecipe = (s) => {
  const k = new Kit(s);
  sweep(k, "bandpass", 1.8, 0, 0.07, (t) => 1300 * Math.pow(3.2, t / 0.07), (t) => 0.13 * Math.sin((Math.PI * t) / 0.07));
  const tock = s.at + 0.07;
  tone(s, "sine", rand(950, 1050), 700, 0.2, 0.001, 0.045, tock);
  tone(s, "triangle", rand(1900, 2100), 1500, 0.04, 0.001, 0.02, tock);
  noiseBurst(s, "bandpass", 1700, 2, 0.09, 0.001, 0.02, tock);
  noiseBurst(s, "bandpass", 4200, 0.8, 0.035, 0.004, 0.06, tock + 0.012);
  return k.finish(0.2);
};

/** Nobody home to catch it: the seed spins down and lands softly on the grass. */
export const samaraDrop: SfxRecipe = (s) => {
  const k = new Kit(s);
  const d = 0.32;
  const rate = rand(14, 16);
  const whirr = flutter(d, [[0, rate], [d, rate * 0.5]]);
  sweep(k, "bandpass", 1.4, 0, d, (t) => 2000 - 900 * (t / d), (t) => 0.12 * (1 - 0.6 * (t / d)) * (0.2 + 0.8 * whirr(t)));
  noiseBurst(s, "bandpass", 2600, 0.9, 0.04, 0.006, 0.06, s.at + d);
  tone(s, "sine", 160, 90, 0.04, 0.004, 0.04, s.at + d);
  return k.finish(d + 0.08);
};

// ------------------------------------------------------------------ Devouring Pitcher

const PITCHER_LEVEL = 0.05;

type Phrase = Omit<VoiceSpec, "table" | "level"> & { level?: number };

/** The pitcher's voice: a big round jug of a head (very low formants), a soft source. */
function pitcher(k: Kit, p: Phrase): void {
  voice(k, { table: MALE, formants: 0.8, tilt: 1.2, jitter: 14, bright: 8, level: PITCHER_LEVEL, ...p });
}

/** The lunge: a whoosh, the lid stretching open with a wet "shlorp", and a big wet SNAP. */
export const pitcherLunge: SfxRecipe = (s) => {
  const k = new Kit(s);
  sweep(k, "bandpass", 1.2, 0, 0.16, (t) => 450 * Math.pow(4, t / 0.16), (t) => 0.17 * Math.min(1, t / 0.05) * (1 - 0.6 * (t / 0.16)));
  const wet = rough(0.2, 32, 0.7);
  sweep(k, "bandpass", 5, 0.02, 0.2, (t) => 1300 - 700 * (t / 0.2), (t) => 0.16 * Math.sin((Math.PI * t) / 0.2) * wet(t), s.out, 1200);
  const snap = s.at + 0.17;
  noiseBurst(s, "bandpass", 2200, 1.5, 0.32, 0.001, 0.03, snap);
  tone(s, "sine", 720, 210, 0.24, 0.001, 0.05, snap);
  tone(s, "sine", 150, 58, 0.3, 0.003, 0.13, snap);
  noiseBurst(s, "lowpass", 1500, 0.7, 0.14, 0.002, 0.06, snap + 0.012);
  return k.finish(0.4);
};

/**
 * Swallowed whole: a slurp while the zombie is pulled in (0.4 s), a huge
 * cartoon GULP, and a deep "bloop" as it lands in the pitcher's juices.
 */
export const pitcherGulp: SfxRecipe = (s) => {
  const k = new Kit(s);
  const pull = 0.38;
  const slurp = rough(pull, 30, 0.6);
  sweep(k, "bandpass", 4, 0, pull, (t) => 380 * Math.pow(1500 / 380, t / pull), (t) => 0.1 * Math.pow(t / pull, 1.3) * slurp(t), s.out, 1200);
  const gulp = s.at + pull;
  noiseBurst(s, "lowpass", 700, 0.7, 0.22, 0.002, 0.05, gulp);
  tone(s, "sine", 360, 82, 0.46, 0.006, 0.24, gulp);
  // The throat closing over it: a "guh" through a falling resonance.
  const throat = k.filter("bandpass", 900, 3);
  throat.connect(s.out);
  shaped(k, "triangle", pull, 0.18, (t) => 190 - 80 * (t / 0.18), (t) => 0.3 * Math.min(1, t / 0.01) * Math.exp(-t / 0.06), throat);
  // "Bloop", and a few bubbles rising.
  const plop = s.at + pull + 0.24;
  tone(s, "sine", 170, 68, 0.22, 0.004, 0.18, plop);
  const bubbles: Hit[] = [];
  for (let t = pull + 0.29; t < pull + 0.55; t += rand(0.05, 0.09)) bubbles.push({ t, peak: rand(0.04, 0.07), attack: 0.002, decay: rand(0.03, 0.05), freq: rand(220, 420), chirp: rand(1.6, 2.2) });
  pings(k, "sine", bubbles);
  return k.finish(1.0);
};

/** Chewing it over: "munch, munch, munch", crunchy and wet. */
export const pitcherChew: SfxRecipe = (s) => {
  const k = new Kit(s);
  const munches = 3 + (Math.random() < 0.5 ? 1 : 0);
  const crunch: Hit[] = [];
  const thumps: Hit[] = [];
  const squish: Hit[] = [];
  let t = 0;
  let last = 0;
  for (let i = 0; i < munches; i++) {
    last = t;
    const v = 1 - i * 0.12;
    thumps.push({ t, peak: 0.2 * v, attack: 0.004, decay: 0.09, freq: rand(120, 140), chirp: 0.55 });
    squish.push({ t: t + 0.005, peak: 0.13 * v, attack: 0.008, decay: 0.08 });
    for (let j = 0; j < 4; j++) crunch.push({ t: t + rand(0, 0.07), peak: rand(0.06, 0.13) * v, attack: 0.001, decay: rand(0.01, 0.025), freq: rand(1400, 3000) });
    t += rand(0.2, 0.25);
  }
  pings(k, "sine", thumps);
  noiseHits(k, "bandpass", 1.4, crunch);
  noiseHits(k, "lowpass", 1.6, squish.map((h) => ({ ...h, freq: rand(600, 900) })));
  return k.finish(last + 0.13);
};

/** A thinning high-pass for the hums, so they carry on a phone's small speaker without booming on headphones. */
function humOut(k: Kit): BiquadFilterNode {
  const hp = k.filter("highpass", 200, 0.8);
  hp.connect(k.s.out);
  return hp;
}

/** A satisfied, closed-mouth "mmmm-MMM". */
export const pitcherMmm: SfxRecipe = (s) => {
  const k = new Kit(s);
  const d = 0.85;
  noiseBurst(s, "bandpass", 2200, 2, 0.05, 0.001, 0.012);
  pitcher(k, {
    dur: d,
    out: humOut(k),
    level: PITCHER_LEVEL * 3.4,
    bright: 14,
    f0: scaleKeys([[0, 140], [0.15, 176], [0.42, 166], [0.55, 182], [d, 124]], rand(0.95, 1.05)),
    vowels: [[0, "mm"], [0.12, "nn"], [0.5, "nn"], [0.62, "mm"], [d, "mm"]],
    amp: [[0, 0], [0.06, 0.75], [0.35, 0.9], [0.6, 0.8], [d, 0]],
    breath: [[0, 0], [0.6, 0], [0.75, 0.25], [d, 0]],
    vibrato: wobble(d, 5, [[0, 0], [0.3, 20], [d, 35]]),
  });
  return k.finish(d);
};

/** Stomach gurgles while it digests (quiet; several kinds). */
export const PITCHER_GURGLES = {
  /** A low, grumbling tummy rumble. */
  rumble(s) {
    const k = new Kit(s);
    const d = rand(0.75, 0.95);
    const base = rand(70, 86);
    const wob = wobble(d, rand(6, 8), 70);
    const flap = rough(d, rand(16, 22), 0.75);
    // A gurgly "wah" through one resonant low-pass, so the growl reaches a phone's speaker.
    const lp = k.filter("lowpass", 500, 3.5);
    lp.connect(s.out);
    drive(lp.frequency, s.at, d, 200, (t) => (420 + 260 * Math.sin((Math.PI * 2.2 * t) / d) ** 2) * k.pitch);
    shaped(k, "sawtooth", 0, d, (t) => base * (1 + 0.25 * Math.sin((Math.PI * t) / d)) * Math.pow(2, wob(t) / 1200), (t) => 0.1 * Math.sin((Math.PI * t) / d) * flap(t), lp, 1200);
    const bubbles: Hit[] = [];
    for (let t = rand(0.2, 0.35); t < d - 0.1; t += rand(0.12, 0.25)) bubbles.push({ t, peak: rand(0.025, 0.045), attack: 0.002, decay: 0.04, freq: rand(200, 380), chirp: 1.8 });
    pings(k, "sine", bubbles);
    return k.finish(d);
  },
  /** "Blub-blub-blop": bubbles rising through the juice. */
  bubbles(s) {
    const k = new Kit(s);
    const d = rand(0.6, 0.75);
    const bubbles: Hit[] = [];
    for (let t = 0; t < d - 0.08; t += rand(0.05, 0.12)) bubbles.push({ t, peak: rand(0.06, 0.11), attack: 0.002, decay: rand(0.03, 0.06), freq: rand(170, 420), chirp: rand(1.6, 2.4) });
    pings(k, "sine", bubbles);
    sweep(k, "lowpass", 1.5, 0, d, (t) => 300 + 300 * Math.sin((Math.PI * t) / d), (t) => 0.06 * Math.sin((Math.PI * t) / d));
    return k.finish(d);
  },
  /** A rising stomach squeak, "grrr-ooo-ip", ending in a pop. */
  squeak(s) {
    const k = new Kit(s);
    const d = rand(0.5, 0.6);
    const wob = wobble(d, 9, 50);
    const bp = k.filter("bandpass", 500, 3);
    bp.connect(s.out);
    const flap = rough(d, 24, [[0, 0.8], [d * 0.5, 0.3], [d, 0.1]]);
    shaped(k, "sawtooth", 0, d, (t) => 110 * Math.pow(3.4, Math.pow(t / d, 1.6)) * Math.pow(2, wob(t) / 1200), (t) => 0.14 * Math.min(1, t / 0.08) * flap(t) * clamp((d - t) / 0.08, 0, 1), bp, 1200);
    tone(s, "sine", 260, 560, 0.06, 0.002, 0.04, s.at + d - 0.03);
    return k.finish(d + 0.03);
  },
  /** One big lazy "glorp". */
  glorp(s) {
    const k = new Kit(s);
    const lp = k.filter("lowpass", 1300, 4);
    lp.connect(s.out);
    shaped(k, "triangle", 0, 0.3, (t) => 160 * Math.pow(3, t / 0.3), (t) => 0.14 * Math.min(1, t / 0.03) * Math.exp(-t / 0.12), lp);
    pings(k, "sine", [
      { t: 0.18, peak: 0.05, attack: 0.002, decay: 0.05, freq: 260, chirp: 2 },
      { t: 0.3, peak: 0.035, attack: 0.002, decay: 0.04, freq: 340, chirp: 1.9 },
    ]);
    return k.finish(0.4);
  },
} satisfies Record<string, SfxRecipe>;

/**
 * Digestion done: a huge, rattling, jug-resonant "BRRRAAWWP", with a little
 * pop of the lips at the end.
 */
export const pitcherBurp: SfxRecipe = (s) => {
  const k = new Kit(s);
  const d = rand(1.0, 1.1);
  const m = rand(0.95, 1.05);
  const limit = softLimit(k, 0.4, 0.55);
  noiseBurst(s, "lowpass", 600, 0.7, 0.14, 0.002, 0.04);
  const line: [number, number][] = [[0, 72 * m], [0.05, 96 * m], [0.2, 104 * m], [0.5, 96 * m], [0.8, 84 * m], [d, 62 * m]];
  pitcher(k, {
    dur: d,
    level: PITCHER_LEVEL * 2.6,
    formants: 0.76,
    tilt: 0.95,
    jitter: 45,
    layers: [-18, 16],
    f0: line,
    vowels: [[0, "uh"], [0.08, "ah"], [0.45, "ah"], [0.7, "oh"], [0.9, "oh"], [d, "uh"]],
    amp: [[0, 0], [0.02, 0.7], [0.06, 1], [0.6, 0.95], [0.85, 0.6], [d - 0.03, 0.35], [d, 0]],
    breath: [[0, 0.2], [d, 0.1]],
    mod: rough(d, rand(30, 36), [[0, 0.85], [0.1, 0.55], [0.7, 0.6], [d, 0.9]]),
    out: limit,
  });
  // The jug's body booming along an octave down.
  const jug = k.filter("bandpass", 260, 5);
  jug.connect(limit);
  const growl = rough(d, 34, 0.7);
  shaped(k, "sawtooth", 0, d, (t) => glide(line, t) * 0.5, (t) => 0.16 * Math.min(1, t / 0.04) * clamp((d - t) / 0.1, 0, 1) * growl(t), jug);
  // A little "p".
  tone(s, "sine", 420, 150, 0.08, 0.002, 0.04, s.at + d);
  noiseBurst(s, "lowpass", 1100, 0.7, 0.06, 0.001, 0.03, s.at + d);
  return k.finish(d + 0.08);
};

/** ...and a tiny, polite, embarrassed "hm-hm". */
export const pitcherPardon: SfxRecipe = (s) => {
  const k = new Kit(s);
  const d = 0.44;
  pitcher(k, {
    dur: d,
    out: humOut(k),
    level: PITCHER_LEVEL * 2.4,
    formants: 0.92,
    f0: scaleKeys([[0, 205], [0.1, 222], [0.14, 196], [0.2, 236], [0.32, 228], [d, 200]], rand(0.96, 1.04)),
    vowels: [[0, "mm"], [d, "mm"]],
    amp: [[0, 0], [0.025, 0.8], [0.1, 0.7], [0.14, 0.08], [0.18, 0.08], [0.21, 0.9], [0.34, 0.6], [d, 0]],
    breath: [[0, 0.3], [0.03, 0], [0.16, 0], [0.18, 0.35], [0.21, 0], [d, 0]],
  });
  return k.finish(d);
};

// ------------------------------------------------------------------ Shy Mimosa

/** The leaflets folding up in a quick wave from base to tip: silky, layered ticks over a soft swish. */
export const mimosaFold: SfxRecipe = (s) => {
  const k = new Kit(s);
  const a: Hit[] = [];
  const b: Hit[] = [];
  const n = 18 + Math.floor(Math.random() * 6);
  for (let i = 0; i < n; i++) {
    // Bunched up at the start (the wave racing along the stalk), thinning out towards the tips.
    const x = i / n;
    const t = 0.27 * Math.pow(x, 1.3) + rand(0, 0.012);
    const peak = rand(0.12, 0.22) * (1 - 0.5 * x);
    if (i % 2) a.push({ t, peak, attack: 0.0006, decay: rand(0.008, 0.016), freq: rand(5200, 8000) });
    else b.push({ t, peak: peak * 0.8, attack: 0.0008, decay: rand(0.012, 0.022), freq: rand(2800, 4200) });
  }
  noiseHits(k, "bandpass", 3, a);
  noiseHits(k, "bandpass", 2.2, b);
  sweep(k, "bandpass", 0.9, 0, 0.32, (t) => 2600 * Math.pow(2.3, t / 0.32), (t) => 0.16 * Math.min(1, t / 0.04) * (1 - t / 0.32));
  return k.finish(0.36);
};

/** The shield going up: a quick glassy rising arpeggio, then a gentle shimmering glow. */
export const shieldShimmer: SfxRecipe = (s) => {
  const k = new Kit(s);
  const run = [1568, 1976, 2349, 2794, 3136];
  pings(k, "sine", run.map((f, i) => ({ t: i * 0.032, peak: 0.075 - i * 0.006, attack: 0.002, decay: 0.2, freq: f })));
  const d = 0.85;
  const shimmer = wobble(d, 8.5, 0.4);
  const glow = (t: number) => Math.min(1, t / 0.12) * Math.exp(-t / 0.35);
  shaped(k, "sine", 0.12, d, () => 2349, (t) => 0.065 * glow(t) * (1 + shimmer(t)));
  shaped(k, "sine", 0.12, d, () => 3136 * 1.004, (t) => 0.045 * glow(t) * (1 - shimmer(t + 0.03)));
  shaped(k, "sine", 0.12, d * 0.6, () => 2349 * 2.76, (t) => 0.008 * glow(t));
  sweep(k, "highpass", 0.7, 0.1, 0.6, () => 7000, (t) => 0.02 * Math.sin((Math.PI * t) / 0.6));
  return k.finish(0.12 + d);
};

/** The shockwave: a soft, deep "whumf" and a push of air rolling outward. */
export const shockWhumf: SfxRecipe = (s) => {
  const k = new Kit(s);
  tone(s, "sine", 96, 38, 0.32, 0.018, 0.36);
  sweep(k, "lowpass", 0.9, 0, 0.42, (t) => 300 + 800 * Math.sin((Math.PI * t) / 0.42), (t) => 0.3 * Math.min(1, t / 0.03) * Math.exp(-t / 0.13));
  sweep(k, "bandpass", 1, 0.04, 0.4, (t) => 600 * Math.pow(3.5, t / 0.4), (t) => 0.2 * Math.sin((Math.PI * t) / 0.4) * (1 - t / 0.4));
  return k.finish(0.5);
};

/** A bite bouncing off the shield: a glassy "ping" over a rubbery "bwong". */
export const shieldBlock: SfxRecipe = (s) => {
  const k = new Kit(s);
  noiseBurst(s, "bandpass", 2800, 2, 0.1, 0.001, 0.015);
  const lp = k.filter("lowpass", 2000, 1);
  lp.connect(s.out);
  const spring = rand(8, 10);
  const base = rand(400, 450);
  shaped(
    k,
    "triangle",
    0,
    0.32,
    (t) => base * (1 + 0.3 * Math.exp(-t / 0.03)) * Math.pow(2, (140 * Math.exp(-t / 0.1) * Math.sin(2 * Math.PI * spring * t)) / 1200),
    (t) => 0.2 * Math.min(1, t / 0.004) * Math.exp(-t / 0.1),
    lp,
  );
  const f = rand(2000, 2200);
  tone(s, "sine", f, f, 0.08, 0.001, 0.26);
  tone(s, "sine", f * 2.76, f * 2.76, 0.025, 0.001, 0.1);
  return k.finish(0.34);
};
