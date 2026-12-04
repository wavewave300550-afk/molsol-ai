import type { SfxRecipe } from "./synth.ts";
import { ACROBAT_STEPS, ACROBAT_VOICES, acrobatCrash, acrobatDeath, acrobatHup, acrobatOof, acrobatTaDa, springBoing } from "./voices/acrobat.ts";
import { blendTables, FEMALE, MALE, voice } from "./voices/formant.ts";
import { choose, Kit, rand, wobble } from "./voices/kit.ts";
import {
  mimosaFold,
  PITCHER_GURGLES,
  pitcherBurp,
  pitcherChew,
  pitcherGulp,
  pitcherLunge,
  pitcherMmm,
  pitcherPardon,
  samaraCatch,
  samaraDrop,
  samaraHit,
  samaraThrow,
  samaraTurn,
  shieldBlock,
  shieldShimmer,
  shockWhumf,
} from "./voices/plants8.ts";

/** Phase 8 sounds with several internal variants (one picked at random per play, never the same twice in a row). */
export const PHASE8_VARIANTS = {
  acrobatVoice: ACROBAT_VOICES,
  acrobatStep: ACROBAT_STEPS,
  pitcherGurgle: PITCHER_GURGLES,
} satisfies Record<string, Record<string, SfxRecipe>>;

/** The vocal tract for a zombie's yelp at a given pitch (as `zombieOuch`: about 0.8 for the Wanderer, 1.35 for the Diva). */
const tractFor = (pitch: number) => blendTables(MALE, FEMALE, (pitch - 0.8) / 0.55);

/**
 * Sounds added in Phase 8: the Maple Cyclone, the Devouring Pitcher, the Shy
 * Mimosa and The Acrobat, plus two zombie reactions (being swallowed, being
 * shoved). Voices are wordless formant-synthesised hums and yelps.
 */
export const PHASE8_SFX = {
  // ---------------------------------------------------------------- Maple Cyclone
  /** The throw: a whoosh and the seed whirring away (0.75–0.9 s, fading). */
  samaraThrow,
  /** The seed swinging round at the far end: a soft whirring swell. */
  samaraTurn,
  /** A slicing, papery "thwip!" through a zombie. */
  samaraHit,
  /** Home again: "fwip-tock", caught. */
  samaraCatch,
  /** Nobody to catch it: it spins down onto the grass. */
  samaraDrop,

  // ---------------------------------------------------------------- Devouring Pitcher
  /** A whoosh, a wet stretch and a big wet SNAP. */
  pitcherLunge,
  /** Slurp, GULP, and a "bloop" deep inside. */
  pitcherGulp,
  /** "Munch, munch, munch". */
  pitcherChew,
  /** A satisfied, closed-mouth "mmmm". */
  pitcherMmm,
  /** Stomach gurgles while digesting (4 variants). Quiet. */
  pitcherGurgle: (s) => choose("pitcherGurgle", PITCHER_GURGLES)(s),
  /** The huge, rattling burp when digestion is over. */
  pitcherBurp,
  /** A tiny, embarrassed "hm-hm" after the burp. */
  pitcherPardon,

  // ---------------------------------------------------------------- Shy Mimosa
  /** The leaves folding up: silky, layered ticks. */
  mimosaFold,
  /** The shield going up: glassy, bright and gentle. */
  shieldShimmer,
  /** The shockwave: a soft, deep "whumf". */
  shockWhumf,
  /** A bite bouncing off the shield: "ping-bwong". */
  shieldBlock,

  // ---------------------------------------------------------------- zombies
  /** Swallowed whole: a muffled, closed-mouth "mmph!" from inside the pitcher. Pass the zombie's `ouch` pitch. */
  zombieMmph(s) {
    const k = new Kit(s);
    const d = rand(0.3, 0.34);
    const base = 210;
    // Heard from inside a pitcher: everything above a muffled band is gone.
    const muffle = k.filter("lowpass", 1100, 0.9);
    muffle.connect(s.out);
    voice(k, {
      dur: d,
      table: tractFor(s.pitch),
      tilt: 1.15,
      bright: 0,
      jitter: 25,
      level: 0.05 * 2.2,
      f0: [[0, base * 0.9], [0.045, base * 1.45], [0.12, base * 1.32], [d, base * 0.78]],
      vowels: [[0, "mm"], [0.06, "mm"], [0.1, "nn"], [0.17, "mm"], [d, "mm"]],
      amp: [[0, 0], [0.012, 1], [0.12, 0.9], [d - 0.1, 0.5], [d, 0]],
      breath: [[0, 0], [d - 0.1, 0], [d - 0.07, 0.5], [d, 0]],
      vibrato: wobble(d, 10, [[0, 0], [0.1, 40], [d, 70]]),
      out: muffle,
    });
    return k.finish(d);
  },
  /** Shoved back by a shockwave: a light, surprised "whoa!". Pass the zombie's `ouch` pitch. */
  zombieWhoa(s) {
    const k = new Kit(s);
    const d = rand(0.4, 0.45);
    const base = 190;
    voice(k, {
      dur: d,
      table: tractFor(s.pitch),
      tilt: 1.15,
      bright: 12,
      jitter: 15,
      level: 0.05,
      f0: [[0, base * 0.95], [0.08, base * 1.3], [0.2, base * 1.36], [d, base * 0.92]],
      vowels: [[0, "oo"], [0.07, "oh"], [0.17, "ah"], [d, "ah"]],
      amp: [[0, 0], [0.03, 0.75], [0.15, 1], [0.3, 0.7], [d, 0]],
      breath: [[0, 0.7], [0.05, 0.2], [d, 0.12]],
      vibrato: wobble(d, 7, [[0, 0], [0.15, 25], [d, 50]]),
    });
    return k.finish(d);
  },

  // ---------------------------------------------------------------- The Acrobat
  /** His theatrical hums, chuckles and flourishes (6 variants). */
  acrobatVoice: (s) => choose("acrobatVoice", ACROBAT_VOICES)(s),
  /** Big floppy clown shoes: a flap and a rubbery squeak (3 variants). Quiet. */
  acrobatStep: (s) => choose("acrobatStep", ACROBAT_STEPS)(s),
  /** Leaping: a showman's "ah-leh-HUP!" (the "HUP" at `HUP_ACCENT`). */
  acrobatHup,
  /** A springy "b-yoyoyoing!" for the take-off. */
  springBoing,
  /** Crash-landing: thud, flop, shoes slapping down, bells jingling. */
  acrobatCrash,
  /** "OOF!" */
  acrobatOof,
  /** Back up, woozy but proud: "ta-DAAA!". */
  acrobatTaDa,
  /** A comic deflating wail, a flop and a last jingle. */
  acrobatDeath,
} satisfies Record<string, SfxRecipe>;

/** Minimum seconds between two plays of the same sound (see `SFX_GAP`). */
export const PHASE8_SFX_GAP: Partial<Record<keyof typeof PHASE8_SFX, number>> = {
  samaraThrow: 0.06,
  samaraTurn: 0.12,
  samaraHit: 0.05,
  samaraCatch: 0.08,
  samaraDrop: 0.1,
  pitcherLunge: 0.15,
  pitcherGulp: 0.3,
  pitcherChew: 0.3,
  pitcherMmm: 0.5,
  pitcherGurgle: 1,
  pitcherBurp: 0.6,
  pitcherPardon: 0.6,
  mimosaFold: 0.15,
  shieldShimmer: 0.2,
  shockWhumf: 0.15,
  shieldBlock: 0.08,
  zombieMmph: 0.12,
  zombieWhoa: 0.5,
  acrobatVoice: 0.6,
  acrobatStep: 0.07,
  acrobatHup: 0.3,
  springBoing: 0.15,
  acrobatCrash: 0.15,
  acrobatOof: 0.2,
  acrobatTaDa: 0.4,
  acrobatDeath: 0.3,
};
