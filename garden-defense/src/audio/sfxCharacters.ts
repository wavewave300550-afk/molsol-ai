import { noiseBurst, type SfxRecipe, tone } from "./synth.ts";
import { DIVA_RAGES, DIVA_STEPS, DIVA_VOICES, divaDeath, divaScream, divaStomp, wigLand } from "./voices/diva.ts";
import { blendTables, FEMALE, MALE, voice } from "./voices/formant.ts";
import { choose, clamp, drive, fade, type Hit, Kit, noiseHits, pings, rand, rough, shaped, spikes, sweep, wobble } from "./voices/kit.ts";
import { WANDERER_GROANS, WANDERER_STEPS } from "./voices/wanderer.ts";

export { lastVariant } from "./voices/kit.ts";

const pick = <T>(items: readonly T[]): T => items[Math.floor(Math.random() * items.length)];

/** Sounds with several internal variants (one is picked at random per play, never the same twice in a row). */
export const CHARACTER_VARIANTS = {
  wandererGroan: WANDERER_GROANS,
  wandererStep: WANDERER_STEPS,
  divaVoice: DIVA_VOICES,
  divaRage: DIVA_RAGES,
  divaStep: DIVA_STEPS,
} satisfies Record<string, Record<string, SfxRecipe>>;

/**
 * Character and gameplay sounds added in Phase 7: zombie voices and
 * footsteps, the new plants, the shovel and extra interface sounds.
 * Voices are wordless formant-synthesised hums, moans and shrieks.
 */
export const CHARACTER_SFX = {
  // ---------------------------------------------------------------- plants
  /** Prickly spines jabbing a biter: a cluster of tiny bright ticks, a "tsk" and a squeak. */
  thornPrick(s) {
    const k = new Kit(s);
    const ticks: Hit[] = [];
    const n = 4 + Math.floor(Math.random() * 3);
    let t = rand(0, 0.006);
    for (let i = 0; i < n; i++) {
      ticks.push({ t, peak: rand(0.2, 0.3) * (1 - i * 0.09), attack: 0.0008, decay: rand(0.012, 0.024), freq: rand(3600, 6000) });
      t += rand(0.011, 0.026);
    }
    noiseHits(k, "bandpass", 4.5, ticks);
    tone(s, "triangle", rand(850, 1000), 480, 0.14, 0.001, 0.025);
    noiseBurst(s, "bandpass", rand(2800, 3500), 1.4, 0.11, 0.002, 0.045, s.at + rand(0.025, 0.04));
    const len = rand(0.08, 0.1);
    const wob = wobble(len, 38, 0.05);
    const top = rand(2200, 2600);
    shaped(k, "triangle", rand(0.05, 0.07), len, (x) => (1600 + (top - 1600) * Math.sin((Math.PI * 0.8 * x) / len)) * (1 + wob(x)), (x) => 0.1 * Math.sin((Math.PI * x) / len));
    return k.finish(0.25);
  },
  /** A zombie's "ow!" yelp. Pass the caller's pitch: about 0.8 for the Wanderer, 1.35 for the Diva. */
  zombieOuch(s) {
    const k = new Kit(s);
    const d = rand(0.3, 0.34);
    const v1 = pick(["ah", "ae", "uh"] as const);
    const base = 210;
    voice(k, {
      dur: d,
      table: blendTables(MALE, FEMALE, (s.pitch - 0.8) / 0.55),
      tilt: 1.15,
      bright: 12,
      jitter: 20,
      level: 0.05,
      f0: [[0, base * 0.85], [0.04, base * 1.38], [0.1, base * 1.28], [d, base * 0.72]],
      vowels: [[0, "uh"], [0.05, v1], [0.13, v1], [d - 0.04, "oo"], [d, "oo"]],
      amp: [[0, 0], [0.012, 1], [0.12, 0.9], [d - 0.08, 0.45], [d, 0]],
      breath: [[0, 0.5], [0.03, 0.15], [d, 0.1]],
      vibrato: wobble(d, 9, [[0, 0], [0.1, 40], [d, 60]]),
    });
    return k.finish(d);
  },
  /** The balsam's 0.9 s fuse: a rubbery balloon squeak rising in pitch over a fizz and an accelerating tick. */
  balsamFuse(s) {
    const k = new Kit(s);
    const d = 0.9;
    const f = (t: number) => 230 * Math.pow(760 / 230, Math.pow(Math.min(1, t / 0.86), 1.4));
    const wob = wobble(d, [[0, 20], [d, 38]], 35);
    const flutter = rough(d, 28, 0.35);
    const bp = k.filter("bandpass", 600, 2.2);
    bp.connect(s.out);
    drive(bp.frequency, s.at, d, 200, (t) => f(t) * 2.1 * k.pitch);
    const freq = (t: number) => f(t) * Math.pow(2, wob(t) / 1200);
    const amp = (t: number) => (0.35 + 0.65 * Math.min(1, t / 0.12)) * (0.8 + (0.2 * t) / d) * flutter(t) * clamp((d - t) / 0.045, 0, 1);
    shaped(k, "sawtooth", 0, d, freq, (t) => 0.5 * amp(t), bp, 1500);
    shaped(k, "triangle", 0, d, freq, (t) => 0.1 * amp(t), s.out, 1500);
    sweep(k, "highpass", 0.7, 0, d, (t) => 3500 + (1500 * t) / d, (t) => (0.022 + (0.03 * t) / d) * (Math.random() < 0.08 ? rand(1.5, 3) : 1) * clamp((d - t) / 0.03, 0, 1), s.out, 2000);
    const ticks: Hit[] = [];
    let gap = 0.13;
    for (let t = 0.03; t < d - 0.03; t += gap) {
      const x = t / d;
      ticks.push({ t, peak: 0.09 + 0.08 * x, attack: 0.0006, decay: 0.018, freq: 2200 + 1500 * x });
      gap = Math.max(0.022, gap * 0.85);
    }
    noiseHits(k, "bandpass", 6, ticks);
    return k.finish(d);
  },
  /** The showpiece "KA-POP!": crack, sub thump, whoosh, then seeds pattering down and a petal shimmer. */
  balsamBurst(s) {
    const k = new Kit(s);
    noiseBurst(s, "bandpass", 2300, 0.9, 0.3, 0.001, 0.05);
    tone(s, "square", 1800, 700, 0.05, 0.001, 0.02);
    const pop = s.at + 0.045;
    tone(s, "sine", 160, 40, 0.38, 0.004, 0.42, pop);
    tone(s, "sine", 540, 150, 0.2, 0.003, 0.09, pop);
    noiseBurst(s, "lowpass", 1500, 0.7, 0.25, 0.002, 0.13, pop);
    noiseBurst(s, "lowpass", 320, 0.7, 0.2, 0.01, 0.6, pop);
    sweep(k, "bandpass", 1.2, 0.05, 0.7, (t) => 3500 * Math.pow(500 / 3500, t / 0.7), (t) => 0.15 * Math.min(1, t / 0.07) * Math.exp(-t / 0.22));
    const a: Hit[] = [];
    const b: Hit[] = [];
    const tok: Hit[] = [];
    for (let i = 0; i < 24; i++) {
      const t = 0.26 + 1.38 * Math.pow(Math.random(), 1.5);
      const peak = rand(0.05, 0.11) * (1 - (0.6 * (t - 0.26)) / 1.38);
      const h: Hit = { t, peak, attack: 0.0008, decay: rand(0.012, 0.03), freq: rand(1500, 4200) };
      (i % 2 ? a : b).push(h);
      if (Math.random() < 0.35) (i % 2 ? b : a).push({ ...h, t: t + rand(0.045, 0.09), peak: peak * 0.45, freq: (h.freq ?? 2000) * rand(0.85, 1.1) });
      if (Math.random() < 0.4) tok.push({ t, peak: peak * 0.5, attack: 0.001, decay: 0.03, freq: rand(700, 1600) });
    }
    noiseHits(k, "bandpass", 3.5, a);
    noiseHits(k, "bandpass", 3.5, b);
    pings(k, "sine", tok);
    const notes = [2093, 2349, 2637, 3136, 3520];
    const sparkle: Hit[][] = [[], []];
    let t = 0.16;
    for (let i = 0; t < 1.45; i++) {
      sparkle[i % 2].push({ t, peak: rand(0.03, 0.05) * (1 - (0.4 * t) / 1.5), attack: 0.002, decay: rand(0.16, 0.26), freq: pick(notes) });
      t += rand(0.06, 0.13);
    }
    pings(k, "sine", sparkle[0]);
    pings(k, "sine", sparkle[1]);
    noiseBurst(s, "highpass", 6500, 0.6, 0.035, 0.12, 0.9, s.at + 0.15);
    return k.finish(1.8);
  },
  /** A wet, gloopy "thwip-plip": a sticky dew glob flicked off a leaf. */
  dewShoot(s) {
    const k = new Kit(s);
    sweep(k, "bandpass", 3, 0, 0.07, (t) => 700 * Math.pow(2600 / 700, t / 0.07), (t) => 0.22 * Math.min(1, t / 0.006) * Math.exp(-t / 0.025));
    tone(s, "sine", rand(240, 290), rand(850, 1000), 0.18, 0.004, 0.05);
    const wob = wobble(0.1, 30, 0.08);
    shaped(k, "triangle", 0.01, 0.1, (t) => (300 - (120 * t) / 0.1) * (1 + wob(t)), (t) => 0.12 * Math.sin((Math.PI * t) / 0.1));
    const p = s.at + rand(0.08, 0.1);
    tone(s, "sine", rand(800, 950), rand(1900, 2300), 0.17, 0.002, 0.045, p);
    tone(s, "sine", rand(1100, 1300), rand(2400, 2800), 0.045, 0.002, 0.03, p + 0.03);
    return k.finish(0.2);
  },
  /** A sticky "splortch" squelch and a stretchy goo "boing". */
  dewSplat(s) {
    const k = new Kit(s);
    const bumps = [0, rand(0.03, 0.04), rand(0.065, 0.08), rand(0.1, 0.12)];
    const squelch = spikes(bumps.map((t, i) => ({ t, peak: [1, 0.7, 0.55, 0.3][i], attack: 0.006, decay: 0.05 })));
    sweep(k, "bandpass", 3.5, 0, 0.18, (t) => 1900 * Math.pow(450 / 1900, t / 0.18), (t) => 0.3 * squelch(t), s.out, 1500);
    noiseBurst(s, "lowpass", 600, 0.7, 0.2, 0.002, 0.08);
    tone(s, "sine", 170, 70, 0.22, 0.003, 0.1);
    const lp = k.filter("lowpass", 1500, 2);
    lp.connect(s.out);
    const spring = rand(10, 12.5);
    shaped(
      k,
      "triangle",
      0.05,
      0.28,
      (t) => 210 * Math.pow(2, (300 * Math.exp(-t / 0.1) * Math.sin(2 * Math.PI * spring * t)) / 1200) * (1 + 0.25 * t),
      (t) => 0.16 * Math.min(1, t / 0.02) * Math.exp(-t / 0.12),
      lp,
    );
    tone(s, "sine", 1200, 2400, 0.04, 0.002, 0.03, s.at + rand(0.12, 0.16));
    tone(s, "sine", 1000, 2100, 0.03, 0.002, 0.03, s.at + rand(0.2, 0.26));
    return k.finish(0.35);
  },

  // ---------------------------------------------------------------- shovel
  /** A light metallic trowel "clink-clink" as the shovel is picked up. */
  shovelPick(s) {
    const f = rand(1150, 1250);
    const ring = (at: number, v: number) => {
      tone(s, "sine", f, f * 0.998, 0.14 * v, 0.001, 0.2, at);
      tone(s, "sine", f * 1.004 + 3, f, 0.05 * v, 0.001, 0.16, at);
      tone(s, "sine", f * 2.32, f * 2.31, 0.065 * v, 0.001, 0.12, at);
      tone(s, "sine", f * 3.87, f * 3.85, 0.025 * v, 0.001, 0.07, at);
    };
    noiseBurst(s, "highpass", 3000, 0.7, 0.09, 0.0008, 0.015);
    tone(s, "sine", 430, 340, 0.12, 0.002, 0.04);
    ring(s.at, 1);
    ring(s.at + rand(0.05, 0.065), 0.4);
    return 0.25;
  },
  /** A spade scraping into soil, a crunch, roots tearing, then a cork-like pop as the plant comes free. */
  shovelDig(s) {
    const k = new Kit(s);
    sweep(k, "bandpass", 1.4, 0, 0.22, (t) => 1600 - (500 * t) / 0.22, (t) => 0.2 * Math.min(1, t / 0.03) * (0.55 + 0.45 * Math.random()) * (1 - (0.3 * t) / 0.22), s.out, 1200);
    noiseBurst(s, "lowpass", 420, 0.7, 0.15, 0.03, 0.2, s.at + 0.02);
    const crunch: Hit[] = [];
    for (let i = 0; i < 9; i++) crunch.push({ t: rand(0.16, 0.3), peak: rand(0.12, 0.24), attack: 0.001, decay: rand(0.01, 0.025), freq: rand(1200, 2600) });
    noiseHits(k, "lowpass", 0.9, crunch);
    const snaps: Hit[] = [];
    let gap = 0.05;
    for (let t = 0.27; t < 0.45; t += gap * rand(0.6, 1.1), gap *= 0.8) {
      snaps.push({ t, peak: rand(0.08, 0.15), attack: 0.0008, decay: rand(0.008, 0.02), freq: rand(2000, 3400) });
    }
    noiseHits(k, "bandpass", 2.5, snaps);
    const creak = rough(0.18, 55, 0.9);
    const bp = k.filter("bandpass", 900, 4);
    bp.connect(s.out);
    shaped(k, "sawtooth", 0.27, 0.18, (t) => 170 - (60 * t) / 0.18, (t) => 0.12 * Math.sin((Math.PI * t) / 0.18) * creak(t), bp, 1500);
    const pop = s.at + 0.47;
    tone(s, "sine", 700, 230, 0.28, 0.001, 0.06, pop);
    noiseBurst(s, "bandpass", 1200, 1, 0.13, 0.001, 0.03, pop);
    tone(s, "sine", 140, 60, 0.17, 0.004, 0.09, pop + 0.015);
    return k.finish(0.6);
  },

  // ---------------------------------------------------------------- zombies
  /** The Wanderer's wordless moans (6 variants). */
  wandererGroan: (s) => choose("wandererGroan", WANDERER_GROANS)(s),
  /** A soft shuffling step on grass (boot, slipper or drag). Quiet. */
  wandererStep: (s) => choose("wandererStep", WANDERER_STEPS)(s),
  /** The Diva's sassy hums and laughs (6 variants). */
  divaVoice: (s) => choose("divaVoice", DIVA_VOICES)(s),
  /** A crisp high-heel "click-clack" (flagstone or lawn). Quiet. */
  divaStep: (s) => choose("divaStep", DIVA_STEPS)(s),
  /** The wig flies off: stab, gasp, operatic shriek, voice crack, wailing fall. */
  divaScream,
  /** An angry heel stomp. */
  divaStomp,
  /** Furious grunts and huffs while she charges (5 variants). */
  divaRage: (s) => choose("divaRage", DIVA_RAGES)(s),
  /** A dramatic swoon and a soft flop on the lawn. */
  divaDeath,
  /** The wig landing on the grass. */
  wigLand,

  // ---------------------------------------------------------------- interface
  /** A soft whoosh-pop as a panel opens. */
  uiOpen(s) {
    const k = new Kit(s);
    sweep(k, "bandpass", 1.4, 0, 0.13, (t) => 500 * Math.pow(5, t / 0.13), (t) => 0.1 * Math.sin((Math.PI * t) / 0.13));
    tone(s, "sine", 380, 820, 0.2, 0.003, 0.07, s.at + 0.1);
    tone(s, "triangle", 1640, 1640, 0.035, 0.002, 0.06, s.at + 0.12);
    return k.finish(0.22);
  },
  /** The reverse: a pop that sinks into a falling whoosh. */
  uiClose(s) {
    const k = new Kit(s);
    tone(s, "sine", 820, 380, 0.18, 0.003, 0.06);
    sweep(k, "bandpass", 1.4, 0.03, 0.15, (t) => 2500 * Math.pow(0.2, t / 0.15), (t) => 0.09 * Math.sin((Math.PI * t) / 0.15));
    return k.finish(0.22);
  },
  /** A tactile two-part switch click. */
  uiToggle(s) {
    const v = rand(0.92, 1.08);
    noiseBurst(s, "bandpass", 3500 * v, 1.5, 0.1, 0.0008, 0.012);
    tone(s, "sine", 760 * v, 540 * v, 0.16, 0.0015, 0.035);
    noiseBurst(s, "bandpass", 2600 * v, 1.5, 0.05, 0.0008, 0.012, s.at + 0.028);
    tone(s, "sine", 1100 * v, 1000 * v, 0.04, 0.001, 0.02, s.at + 0.028);
    return 0.09;
  },
  /** A tiny tick whose pitch follows the caller's pitch (e.g. the slider value). */
  uiSlider(s) {
    const f = (1000 * clamp(s.pitch, 0.4, 2.4)) / s.pitch;
    tone(s, "triangle", f, f * 0.97, 0.09, 0.001, 0.035);
    tone(s, "sine", f * 2, f * 2, 0.02, 0.001, 0.018);
    return 0.06;
  },
  /** A magical sparkle reveal and a little "da-da-DAAA" fanfare: a new plant unlocked. */
  unlock(s) {
    const k = new Kit(s);
    sweep(k, "bandpass", 1.2, 0, 0.55, (t) => 700 * Math.pow(6, t / 0.55), (t) => 0.07 * Math.sin((Math.PI * t) / 0.55));
    const gliss = [1046.5, 1174.7, 1318.5, 1568, 1760, 2093, 2349, 2637, 3136];
    const streams: Hit[][] = [[], [], []];
    gliss.forEach((f, i) => streams[i % 3].push({ t: 0.02 + i * 0.048, peak: 0.075 - i * 0.004, attack: 0.002, decay: 0.13, freq: f }));
    for (const st of streams) pings(k, "sine", st);
    const lead: readonly (readonly [number, number, number])[] = [[0, 784, 0.1], [0.12, 1046.5, 0.1], [0.24, 1318.5, 0.66]];
    const noteAt = (t: number) => lead.reduce((f, [st, nf]) => (t >= st ? nf : f), lead[0][1]);
    const env = (t: number) =>
      lead.reduce((v, [st, , len]) => {
        const x = t - st;
        if (x < 0 || x > len) return v;
        return v + Math.min(1, x / 0.012) * (len > 0.3 ? Math.exp(-x / 0.4) : 1 - 0.4 * (x / len)) * Math.min(1, (len - x) / 0.02);
      }, 0);
    shaped(k, "triangle", 0.5, 0.92, noteAt, (t) => 0.16 * env(t));
    shaped(k, "sine", 0.5, 0.92, (t) => noteAt(t) / 2, (t) => 0.08 * env(t));
    const pad = k.gain(0);
    pad.connect(s.out);
    drive(pad.gain, s.at + 0.74, 0.74, 400, (t) => 0.05 * Math.min(1, t / 0.03) * Math.exp(-t / 0.35) * fade(t, 0.74));
    for (const f of [523.25, 659.25, 783.99]) {
      const o = k.osc("triangle", f * k.pitch);
      o.connect(pad);
      k.run(o, s.at + 0.74, s.at + 1.49);
    }
    tone(s, "sine", 261.6, 261.6, 0.12, 0.01, 0.6, s.at + 0.74);
    const bells: Hit[][] = [[], []];
    let t = 0.8;
    for (let i = 0; t < 1.3; i++) {
      bells[i % 2].push({ t, peak: rand(0.025, 0.045), attack: 0.002, decay: rand(0.15, 0.22), freq: pick([2093, 2637, 3136, 3520]) });
      t += rand(0.06, 0.11);
    }
    pings(k, "sine", bells[0]);
    pings(k, "sine", bells[1]);
    noiseBurst(s, "highpass", 7000, 0.6, 0.03, 0.08, 0.6, s.at + 0.75);
    return k.finish(1.5);
  },
} satisfies Record<string, SfxRecipe>;

/** Minimum seconds between two plays of the same sound (see `SFX_GAP`). */
export const CHARACTER_SFX_GAP: Partial<Record<keyof typeof CHARACTER_SFX, number>> = {
  thornPrick: 0.05,
  zombieOuch: 0.12,
  balsamFuse: 0.3,
  balsamBurst: 0.1,
  dewShoot: 0.04,
  dewSplat: 0.04,
  shovelPick: 0.1,
  shovelDig: 0.2,
  wandererGroan: 0.6,
  wandererStep: 0.07,
  divaVoice: 0.6,
  divaStep: 0.07,
  divaScream: 1,
  divaStomp: 0.12,
  divaRage: 0.4,
  divaDeath: 0.3,
  wigLand: 0.15,
  uiOpen: 0.08,
  uiClose: 0.08,
  uiToggle: 0.05,
  uiSlider: 0.03,
  unlock: 1,
};
