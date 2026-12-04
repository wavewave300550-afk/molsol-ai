import { noiseBurst, type SfxRecipe, tone } from "../synth.ts";
import { MALE, scaleKeys, voice, type VoiceSpec } from "./formant.ts";
import { type Hit, Kit, pings, rand, rough, sweep, wobble } from "./kit.ts";

/**
 * The Wanderer: a dopey, shuffling zombie. A big, dark, slightly creaky male
 * voice (low formants, soft buzz) that moans without ever saying a word.
 * Groans repeat a lot, so they are quiet and every call is a little different
 * (variant, pitch, length, wobble and growl pattern).
 */

const GROAN_LEVEL = 0.05;

type Phrase = Omit<VoiceSpec, "table" | "level"> & { level?: number };

function wanderer(k: Kit, p: Phrase): void {
  voice(k, { table: MALE, formants: 0.9, tilt: 1.15, jitter: 22, level: GROAN_LEVEL, ...p });
}

/** A small random shift of the whole pitch line, on top of the engine's. */
const lift = (): number => rand(0.94, 1.06);

export const WANDERER_GROANS = {
  /** A low, rumbling "uuurgh" that sinks into a creaky growl. */
  uuurgh(s) {
    const k = new Kit(s);
    const d = rand(1.0, 1.2);
    wanderer(k, {
      dur: d,
      f0: scaleKeys([[0, 100], [0.16, 116], [0.5, 104], [d * 0.75, 86], [d, 64]], lift()),
      vowels: [[0, "oo"], [0.14, "uh"], [0.45, "er"], [d * 0.8, "er"], [d, "uh"]],
      amp: [[0, 0], [0.1, 0.75], [0.3, 1], [d * 0.65, 0.85], [d * 0.88, 0.45], [d, 0]],
      breath: [[0, 0.3], [0.12, 0.1], [d * 0.85, 0.2], [d, 0]],
      vibrato: wobble(d, 4.5, [[0, 0], [0.4, 20], [d, 40]]),
      mod: rough(d, rand(30, 38), [[0, 0.15], [0.5, 0.35], [d, 0.85]]),
    });
    return k.finish(d);
  },
  /** A hungry, drawn-out "bRAAAah" moan, the lips smacking open first. */
  braaa(s) {
    const k = new Kit(s);
    const d = rand(1.2, 1.38);
    wanderer(k, {
      dur: d,
      level: GROAN_LEVEL * 0.8,
      f0: scaleKeys([[0, 92], [0.08, 98], [0.22, 122], [0.7, 128], [d - 0.25, 108], [d, 88]], lift()),
      vowels: [[0, "mm"], [0.06, "mm"], [0.11, "er"], [0.22, "ae"], [0.5, "ah"], [d - 0.2, "ah"], [d, "uh"]],
      amp: [[0, 0], [0.04, 0.45], [0.065, 0.15], [0.1, 0.7], [0.25, 1], [d - 0.3, 0.9], [d, 0]],
      breath: [[0, 0], [0.07, 0], [0.085, 0.5], [0.13, 0.08], [d, 0.2]],
      vibrato: wobble(d, [[0, 5.5], [d, 3.8]], [[0, 0], [0.35, 15], [d, 55]]),
      mod: rough(d, rand(28, 34), [[0, 0.1], [d * 0.7, 0.3], [d, 0.55]]),
    });
    return k.finish(d);
  },
  /** A gurgly, slobbery "mlem-mlem" mumble with little spit bubbles. */
  mlem(s) {
    const k = new Kit(s);
    const d = rand(0.8, 0.9);
    wanderer(k, {
      dur: d,
      level: GROAN_LEVEL * 1.2,
      f0: scaleKeys([[0, 108], [0.14, 124], [0.3, 106], [0.42, 112], [0.55, 126], [d - 0.1, 100], [d, 92]], lift()),
      vowels: [
        [0, "mm"], [0.05, "mm"], [0.085, "ll"], [0.12, "eh"], [0.24, "eh"], [0.3, "mm"],
        [0.42, "mm"], [0.465, "ll"], [0.5, "eh"], [0.62, "eh"], [0.7, "mm"], [d, "mm"],
      ],
      amp: [[0, 0], [0.04, 0.6], [0.1, 0.85], [0.24, 0.9], [0.32, 0.55], [0.4, 0.55], [0.5, 0.9], [0.65, 0.8], [d - 0.08, 0.5], [d, 0]],
      breath: [[0, 0.05], [d, 0.05]],
      mod: rough(d, rand(18, 24), 0.45),
    });
    const bubbles: Hit[] = [];
    for (let t = rand(0.05, 0.12); t < d - 0.1; t += rand(0.07, 0.16)) {
      bubbles.push({ t, peak: rand(0.012, 0.028), attack: 0.002, decay: rand(0.02, 0.035), freq: rand(380, 760), chirp: rand(1.4, 1.9) });
    }
    pings(k, "sine", bubbles);
    return k.finish(d);
  },
  /** A sleepy, stretching yawn-groan: "haaaah-oooh-mm". */
  yawn(s) {
    const k = new Kit(s);
    const d = rand(1.3, 1.4);
    wanderer(k, {
      dur: d,
      level: GROAN_LEVEL * 0.75,
      f0: scaleKeys([[0, 92], [0.25, 118], [0.55, 150], [0.75, 140], [1.0, 100], [d - 0.12, 80], [d, 72]], lift()),
      vowels: [[0, "uh"], [0.2, "ah"], [0.7, "ah"], [0.95, "oh"], [d - 0.2, "oo"], [d, "mm"]],
      amp: [[0, 0], [0.15, 0.35], [0.4, 0.85], [0.75, 1], [1.05, 0.6], [d - 0.1, 0.25], [d, 0]],
      breath: [[0, 0.7], [0.15, 0.55], [0.5, 0.35], [1.0, 0.35], [d - 0.15, 0.3], [d, 0]],
      vibrato: wobble(d, 3.5, 18),
      mod: rough(d, 26, [[0, 0], [1.0, 0], [d, 0.6]]),
    });
    return k.finish(d);
  },
  /** A confused, nasal "hnnh?" that rises like a question. */
  hnnh(s) {
    const k = new Kit(s);
    const d = rand(0.6, 0.68);
    wanderer(k, {
      dur: d,
      f0: scaleKeys([[0, 118], [0.12, 110], [0.2, 100], [0.3, 104], [d - 0.14, 148], [d, 168]], lift()),
      vowels: [[0, "nn"], [0.16, "nn"], [0.22, "uh"], [0.3, "nn"], [d - 0.18, "uh"], [d, "uh"]],
      amp: [[0, 0], [0.05, 0.6], [0.15, 0.5], [0.2, 0.12], [0.27, 0.2], [0.35, 0.7], [d - 0.08, 0.9], [d, 0]],
      breath: [[0, 0.7], [0.05, 0.25], [0.15, 0.1], [0.22, 0.4], [0.28, 0.1], [d, 0.05]],
      jitter: 15,
    });
    return k.finish(d);
  },
  /** A dopey, slow chuckle-grunt: "huh... huh... huhhh". */
  huhuh(s) {
    const k = new Kit(s);
    const m = lift();
    const starts = [0.02, 0.27 + rand(0, 0.03), 0.55 + rand(0, 0.04)];
    const lens = [0.15, 0.15, 0.3];
    const pitch = [112, 104, 98];
    const f0: [number, number][] = [];
    const amp: [number, number][] = [];
    const breath: [number, number][] = [];
    starts.forEach((t, i) => {
      const len = lens[i];
      f0.push([t, pitch[i] * m], [t + len, pitch[i] * m * (i === 2 ? 0.72 : 0.86)]);
      amp.push([t, 0], [t + 0.03, 0], [t + 0.06, 0.9], [t + len * 0.6, 0.7], [t + len, 0]);
      breath.push([t, 0], [t + 0.02, 0.6], [t + 0.06, 0.15], [t + len, 0]);
    });
    const d = starts[2] + lens[2] + 0.02;
    wanderer(k, {
      dur: d,
      f0,
      vowels: [[0, "uh"], [d, "uh"]],
      amp,
      breath,
      mod: rough(d, 30, [[0, 0.2], [d, 0.6]]),
    });
    return k.finish(d);
  },
} satisfies Record<string, SfxRecipe>;

/** Quiet shuffling footsteps on the lawn; each call varies level, timing and colour. */
export const WANDERER_STEPS = {
  /** A clumsy boot "clump" with a brush of grass. */
  boot(s) {
    const v = rand(0.75, 1.1);
    const at = s.at + rand(0, 0.012);
    tone(s, "sine", rand(85, 108), 48, 0.11 * v, 0.003, rand(0.07, 0.09), at);
    noiseBurst(s, "lowpass", rand(420, 600), 0.8, 0.075 * v, 0.002, rand(0.04, 0.06), at);
    noiseBurst(s, "bandpass", rand(2400, 3400), 0.9, 0.022 * v, rand(0.006, 0.014), rand(0.05, 0.08), at + rand(0, 0.02));
    return 0.15;
  },
  /** A soft slipper "pad" on the grass. */
  slipper(s) {
    const v = rand(0.75, 1.1);
    const at = s.at + rand(0, 0.012);
    noiseBurst(s, "bandpass", rand(560, 760), 1.1, 0.14 * v, rand(0.006, 0.012), rand(0.05, 0.07), at);
    noiseBurst(s, "bandpass", rand(2600, 3300), 0.8, 0.035 * v, 0.01, rand(0.05, 0.07), at + 0.01);
    tone(s, "sine", rand(110, 130), 80, 0.08 * v, 0.004, 0.05, at);
    return 0.15;
  },
  /** A dragging foot: a grassy scuff ending in a soft thud. */
  drag(s) {
    const k = new Kit(s);
    const v = rand(0.75, 1.1);
    const len = rand(0.09, 0.12);
    const f0 = rand(2000, 2700);
    sweep(k, "bandpass", 0.9, 0, len, (t) => f0 - 900 * (t / len), (t) => 0.04 * v * Math.sin((Math.PI * t) / len) ** 0.7);
    tone(s, "sine", rand(85, 100), 55, 0.08 * v, 0.004, 0.04, s.at + len - 0.04);
    return k.finish(0.15);
  },
} satisfies Record<string, SfxRecipe>;
