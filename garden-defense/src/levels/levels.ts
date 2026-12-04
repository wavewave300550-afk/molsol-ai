import type { LevelDefinition, SpawnGroup, WaveDefinition } from "./types.ts";

/** A wave of Wanderers. */
const wanderers = (delay: number, count: number, spacing: [number, number], big = false): WaveDefinition => ({
  delay,
  enemies: [{ species: "wanderer", count }],
  spacing,
  big,
});

/**
 * Wanderers with Divas spread evenly among them. A Diva never leads a wave
 * (the crowd arrives first, so she makes an entrance) and two Divas never
 * arrive back to back.
 */
export function mixDivas(wandererCount: number, divaCount: number): SpawnGroup[] {
  const total = wandererCount + divaCount;
  const order: string[] = [];
  let placed = 0;
  for (let i = 0; i < total; i++) {
    // Divas land at evenly spaced slots after the opening Wanderers.
    const due = Math.floor(((i + 1) * (divaCount + 0.5)) / total + 0.25);
    if (placed < divaCount && i > 0 && due > placed && order.at(-1) !== "diva") {
      order.push("diva");
      placed++;
    } else if (order.filter((k) => k === "wanderer").length < wandererCount) {
      order.push("wanderer");
    } else {
      order.push("diva");
      placed++;
    }
  }
  const groups: SpawnGroup[] = [];
  for (const species of order) {
    const last = groups.at(-1);
    if (last && last.species === species) groups[groups.length - 1] = { species, count: last.count + 1 };
    else groups.push({ species, count: 1 });
  }
  return groups;
}

/** A wave of Wanderers with some Divas among them. */
const withDivas = (delay: number, count: number, divas: number, spacing: [number, number], big = false): WaveDefinition => ({
  delay,
  enemies: mixDivas(count, divas),
  spacing,
  big,
});

/**
 * A crowd of Wanderers with other zombies spread evenly among them (in the
 * order given, taking turns). Specials never lead the crowd, and two never
 * arrive back to back while there are Wanderers to put between them.
 */
export function crowd(wandererCount: number, specials: Readonly<Record<string, number>>): SpawnGroup[] {
  // Specials take turns: a, d, a, d, a...
  const pools = Object.entries(specials).filter(([, n]) => n > 0).map(([species, n]) => ({ species, n }));
  const extras: string[] = [];
  for (let left = true; left; ) {
    left = false;
    for (const pool of pools) {
      if (pool.n <= 0) continue;
      extras.push(pool.species);
      pool.n--;
      left = true;
    }
  }
  const total = wandererCount + extras.length;
  const order: string[] = [];
  let w = 0;
  let x = 0;
  for (let i = 0; i < total; i++) {
    // The special due by now (evenly spaced over the crowd, after the opening Wanderer).
    const due = Math.floor(((i + 1) * (extras.length + 0.5)) / total + 0.25);
    const canSpecial = x < extras.length && (i > 0 || wandererCount === 0);
    // Back to back only when the specials outnumber the Wanderers left to put between them.
    const crowded = extras.length - x > wandererCount - w;
    const wantSpecial = canSpecial && due > x && (order.at(-1) === "wanderer" || w >= wandererCount || crowded);
    if ((wantSpecial || w >= wandererCount) && x < extras.length) order.push(extras[x++]!);
    else {
      order.push("wanderer");
      w++;
    }
  }
  const groups: SpawnGroup[] = [];
  for (const species of order) {
    const last = groups.at(-1);
    if (last && last.species === species) groups[groups.length - 1] = { species, count: last.count + 1 };
    else groups.push({ species, count: 1 });
  }
  return groups;
}

/** A wave of a mixed crowd (see `crowd`). */
const mixed = (
  delay: number,
  count: number,
  specials: Readonly<Record<string, number>>,
  spacing: [number, number],
  big = false,
  rows?: readonly number[],
): WaveDefinition => ({
  delay,
  enemies: crowd(count, specials).map((g) => (rows ? { ...g, rows } : g)),
  spacing,
  big,
});

/** Every seed in the game, in tray order (for level rosters). */
const ALL_SEEDS = [
  "seed-blaster",
  "lantern-bloom",
  "thorn-bastion",
  "burst-balsam",
  "sticky-dew",
  "maple-cyclone",
  "shy-mimosa",
  "devouring-pitcher",
] as const;
const without = (...ids: string[]) => ALL_SEEDS.filter((id) => !ids.includes(id));

/**
 * The campaign. Each level is balanced on its own (see tests/levels.test.ts
 * and the playthrough simulation).
 *
 * Levels 1–5 teach the basics and ramp up together: more zombies, tighter
 * spacing, more and bigger big waves, a little less energy to start with and
 * slower sky buds. From level 6 on, each level asks for a different plan
 * rather than just more of the same: the Acrobat arrives and leaps the first
 * plant in his way; long lone streams reward the Pitcher; crowds funnelled
 * down two lanes reward piercing samaras; a ready-made garden with little
 * energy; a gala of Divas (too big to swallow); an Acrobat troupe; no
 * Lanterns (catch the sky's buds instead); no Seed Blasters; stampedes down
 * one side of the lawn; and a long finale with everything.
 *
 * Every level opens with a calm spell for planting, and its first arrivals
 * are always gentle. Rewards: one new plant for each of the first six levels.
 */
export const LEVELS: readonly LevelDefinition[] = [
  {
    id: "level-1",
    number: 1,
    name: "First Sprouts",
    tagline: "A few sleepy Wanderers stroll in. Grow Lanterns first, then defend!",
    startingEnergy: 150,
    sky: { interval: 6, firstDelay: 3 },
    prep: 32,
    maxAlive: 4,
    theme: ["#bfe8ff", "#e9f8c9"],
    scene: "morning",
    tips: [
      "Lantern Blooms make Bloom Energy all game long: plant a few first",
      "Seed Blasters shoot every zombie that walks down their row",
      "Glowing buds fade if you leave them: collect them quickly",
    ],
    reward: "thorn-bastion",
    waves: [
      wanderers(0, 1, [0, 0]),
      wanderers(18, 2, [12, 12]),
      wanderers(16, 3, [9, 8]),
      wanderers(14, 5, [3.4, 2.6], true),
    ],
  },
  {
    id: "level-2",
    number: 2,
    name: "Busy Borders",
    tagline: "More visitors, and your first big wave halfway through.",
    startingEnergy: 150,
    sky: { interval: 6.5, firstDelay: 4 },
    prep: 28,
    maxAlive: 6,
    theme: ["#a9e1ff", "#ffeeb8"],
    scene: "noon",
    tips: ["Big waves are announced with a horn: guard every row before then", "A second Lantern column keeps the energy coming"],
    reward: "burst-balsam",
    waves: [
      wanderers(0, 2, [11, 11]),
      wanderers(14, 3, [8.5, 7.5]),
      wanderers(13, 6, [3, 2.2], true),
      wanderers(15, 4, [6.5, 5.5]),
      wanderers(13, 8, [2.6, 1.9], true),
    ],
  },
  {
    id: "level-3",
    number: 3,
    name: "Garden Party",
    tagline: "Uninvited guests keep turning up, and a Diva makes her entrance.",
    startingEnergy: 125,
    sky: { interval: 7, firstDelay: 5 },
    prep: 26,
    maxAlive: 7,
    theme: ["#ffd6e8", "#fff1c2"],
    scene: "party",
    tips: [
      "Starting energy is lower here: plant Lanterns straight away",
      "The Diva is tougher than a Wanderer, and knocking her wig off makes her furious and fast",
      "A Thorn Bastion in front holds a Diva up while your Blasters work on her",
    ],
    reward: "sticky-dew",
    waves: [
      wanderers(0, 3, [9.5, 8.5]),
      wanderers(13, 4, [7, 6]),
      wanderers(12, 7, [2.7, 2], true),
      withDivas(13, 4, 1, [5.5, 4.5]),
      withDivas(11, 5, 1, [4.6, 3.6]),
      withDivas(13, 8, 2, [2.3, 1.7], true),
    ],
  },
  {
    id: "level-4",
    number: 4,
    name: "Golden Hour",
    tagline: "Two big waves before the finale. Every row needs a guard.",
    startingEnergy: 125,
    sky: { interval: 7.5, firstDelay: 5 },
    prep: 24,
    maxAlive: 8,
    theme: ["#ffd9a8", "#ffe9c7"],
    scene: "sunset",
    tips: [
      "Three big waves this time: build up between them",
      "Sticky Dew slows a furious Diva right down",
      "Save a Burst Balsam for when a crowd bunches up",
    ],
    reward: "maple-cyclone",
    waves: [
      wanderers(0, 3, [8.5, 7.5]),
      wanderers(12, 5, [6.5, 5.5]),
      withDivas(12, 7, 1, [2.5, 1.8], true),
      withDivas(12, 5, 1, [5, 4]),
      withDivas(11, 8, 1, [2.3, 1.7], true),
      withDivas(12, 5, 1, [4.2, 3.4]),
      withDivas(12, 10, 2, [2.1, 1.5], true),
    ],
  },
  {
    id: "level-5",
    number: 5,
    name: "The Great Shamble",
    tagline: "The biggest crowd yet, Divas and all, in four big waves. Hold the garden!",
    startingEnergy: 100,
    sky: { interval: 8, firstDelay: 6 },
    prep: 26,
    maxAlive: 10,
    theme: ["#c9b8ff", "#ffd7b0"],
    scene: "dusk",
    tips: [
      "Buds fall more slowly at dusk: every Lantern counts",
      "The last two waves are huge: keep planting between waves",
      "Dig up a worn-out Thorn Bastion with the shovel and plant a fresh one",
      "Maple Cyclone seeds cut through every zombie in a row, there and back again",
    ],
    reward: "shy-mimosa",
    waves: [
      wanderers(0, 3, [9, 8]),
      wanderers(11, 6, [5.8, 4.8]),
      withDivas(11, 8, 1, [2.3, 1.7], true),
      withDivas(11, 6, 1, [4.6, 3.6]),
      withDivas(10, 9, 2, [2.1, 1.5], true),
      withDivas(11, 7, 1, [3.9, 3.1]),
      withDivas(11, 10, 2, [2, 1.4], true),
      withDivas(13, 12, 3, [1.8, 1.2], true),
    ],
  },
  {
    id: "level-6",
    number: 6,
    name: "The Big Top",
    tagline: "The circus is in town, and its Acrobats leap right over your first plant!",
    rule: "Acrobats!",
    startingEnergy: 125,
    sky: { interval: 7.5, firstDelay: 5 },
    prep: 28,
    maxAlive: 8,
    theme: ["#ffe1c4", "#fff6d8"],
    scene: "circus",
    tips: [
      "The Acrobat leaps over the first plant in his way, then walks on",
      "Give him something cheap to jump: a Lantern or a Mimosa out in front",
      "He only jumps once, and he's open to every shot while he flies",
    ],
    reward: "devouring-pitcher",
    waves: [
      wanderers(0, 3, [9, 8]),
      mixed(14, 4, { acrobat: 1 }, [7, 6]),
      mixed(13, 6, { acrobat: 2 }, [2.6, 2], true),
      mixed(13, 4, { acrobat: 2, diva: 1 }, [5, 4]),
      mixed(11, 5, { acrobat: 2 }, [4.4, 3.4]),
      mixed(13, 8, { acrobat: 4, diva: 1 }, [2.2, 1.6], true),
    ],
  },
  {
    id: "level-7",
    number: 7,
    name: "Lunch Break",
    tagline: "A long, steady stream of hungry visitors. Feed them to a Pitcher!",
    rule: "Endless stream",
    startingEnergy: 150,
    sky: { interval: 9, firstDelay: 6 },
    prep: 26,
    maxAlive: 7,
    theme: ["#b9e8ff", "#fff3c0"],
    scene: "noon",
    tips: [
      "A Devouring Pitcher swallows a Wanderer or an Acrobat whole, then needs a long nap",
      "While it digests it can't defend itself: cover it with a Thorn Bastion",
      "Divas are far too big to swallow",
    ],
    waves: [
      wanderers(0, 3, [10, 9]),
      wanderers(13, 4, [8, 7]),
      mixed(12, 4, { acrobat: 2 }, [6, 5]),
      mixed(13, 8, { acrobat: 2 }, [2.6, 2], true),
      mixed(12, 5, { acrobat: 2 }, [5, 4]),
      mixed(11, 5, { acrobat: 2, diva: 1 }, [4.5, 3.5]),
      mixed(13, 10, { acrobat: 4, diva: 1 }, [2.2, 1.6], true),
    ],
  },
  {
    id: "level-8",
    number: 8,
    name: "Single File",
    tagline: "The zombies squeeze down just a few rows at a time. Line them up!",
    rule: "Narrow paths",
    startingEnergy: 125,
    sky: { interval: 8, firstDelay: 5 },
    prep: 26,
    maxAlive: 9,
    theme: ["#c6ecff", "#e6f8c4"],
    scene: "morning",
    tips: [
      "Each wave comes down only a few rows: watch where they're heading",
      "Maple Cyclone seeds cut through a whole queue of zombies, there and back",
      "A Shy Mimosa shoves back everyone around it when bitten",
    ],
    waves: [
      mixed(0, 3, {}, [8, 7], false, [2]),
      mixed(13, 5, {}, [6, 5], false, [1, 3]),
      mixed(12, 9, { acrobat: 1 }, [2.4, 1.8], true, [0, 4]),
      mixed(12, 6, { diva: 1 }, [4.6, 3.6], false, [1, 2, 3]),
      mixed(12, 10, { acrobat: 2 }, [2.2, 1.6], true, [0, 1]),
      mixed(12, 6, { diva: 1 }, [4.2, 3.4], false, [3, 4]),
      mixed(13, 16, { acrobat: 3, diva: 2 }, [2, 1.4], true, [0, 2, 4]),
    ],
  },
  {
    id: "level-9",
    number: 9,
    name: "Grandma's Garden",
    tagline: "Grandma left you her garden, but hardly any energy. Make it work!",
    rule: "Ready-made garden",
    startingEnergy: 50,
    sky: { interval: 9.5, firstDelay: 6 },
    prep: 24,
    maxAlive: 9,
    theme: ["#ffd9ea", "#fff0cf"],
    scene: "party",
    preset: [
      // Lopsided on purpose: the outer lanes have no Blaster, and every Bastion
      // is an Acrobat's springboard. Spotting the gaps is the level.
      ...[0, 2, 4].map((row) => ({ species: "lantern-bloom", row, col: 0 })),
      ...[1, 2, 3].map((row) => ({ species: "seed-blaster", row, col: 1 })),
      ...[0, 2, 4].map((row) => ({ species: "thorn-bastion", row, col: 7 })),
    ],
    tips: [
      "Grandma's garden has gaps: the outer lanes have no Blasters yet!",
      "Acrobats will jump her Thorn Bastions: what's behind them?",
      "The shovel can dig up a plant that's in the wrong place",
    ],
    waves: [
      wanderers(0, 4, [7, 6]),
      mixed(12, 5, { acrobat: 2 }, [5, 4]),
      mixed(12, 9, { acrobat: 3, diva: 1 }, [2.4, 1.8], true),
      mixed(12, 6, { acrobat: 2, diva: 1 }, [4.2, 3.4]),
      mixed(11, 10, { acrobat: 4, diva: 1 }, [2.2, 1.6], true),
      mixed(12, 6, { acrobat: 2, diva: 1 }, [4, 3.2]),
      mixed(13, 14, { acrobat: 5, diva: 2 }, [2, 1.4], true),
    ],
  },
  {
    id: "level-10",
    number: 10,
    name: "Diva Gala",
    tagline: "Every Diva in town is coming to the garden gala, wigs and all.",
    rule: "Divas galore",
    startingEnergy: 125,
    sky: { interval: 8, firstDelay: 5 },
    prep: 28,
    maxAlive: 9,
    theme: ["#ffcfb0", "#ffe9d0"],
    scene: "sunset",
    tips: [
      "A Pitcher can't swallow a Diva: she's far too big",
      "Sticky Dew slows a furious Diva; Thorn Bastions make her bite hurt",
      "Burst Balsams are best where several Divas bunch up",
    ],
    waves: [
      wanderers(0, 3, [9, 8]),
      mixed(13, 3, { diva: 1 }, [7, 6]),
      mixed(12, 4, { diva: 2 }, [5.5, 4.5]),
      mixed(12, 6, { diva: 4 }, [2.6, 2], true),
      mixed(12, 4, { diva: 2, acrobat: 1 }, [4.6, 3.6]),
      mixed(12, 6, { diva: 5, acrobat: 1 }, [2.4, 1.8], true),
      mixed(12, 4, { diva: 3 }, [4.2, 3.4]),
      mixed(13, 8, { diva: 7, acrobat: 2 }, [2.2, 1.6], true),
    ],
  },
  {
    id: "level-11",
    number: 11,
    name: "Acrobat Troupe",
    tagline: "The whole troupe tumbles in. Every one of them will try to jump!",
    rule: "Acrobat rush",
    startingEnergy: 125,
    sky: { interval: 8.5, firstDelay: 5 },
    prep: 26,
    maxAlive: 10,
    theme: ["#ffd2c2", "#fff3c9"],
    scene: "circus",
    tips: [
      "Each Acrobat jumps just once: a cheap plant up front wastes his leap",
      "Pitchers love Acrobats",
      "A Shy Mimosa's shockwave sends a whole bunch tumbling back",
    ],
    waves: [
      mixed(0, 2, { acrobat: 1 }, [8, 7]),
      mixed(13, 3, { acrobat: 3 }, [6, 5]),
      mixed(12, 4, { acrobat: 6 }, [2.6, 2], true),
      mixed(12, 3, { acrobat: 4 }, [4.6, 3.6]),
      mixed(12, 5, { acrobat: 8, diva: 1 }, [2.4, 1.8], true),
      mixed(12, 4, { acrobat: 4, diva: 1 }, [4.2, 3.4]),
      mixed(13, 6, { acrobat: 12, diva: 2 }, [2.2, 1.6], true),
    ],
  },
  {
    id: "level-12",
    number: 12,
    name: "Lights Out",
    tagline: "No Lanterns tonight! Catch every bud that drifts down from the sky.",
    rule: "No Lanterns",
    startingEnergy: 300,
    sky: { interval: 2.8, firstDelay: 1.5 },
    prep: 26,
    maxAlive: 9,
    theme: ["#b7a6f2", "#ffc9a8"],
    scene: "dusk",
    roster: without("lantern-bloom"),
    tips: [
      "No Lanterns here: buds fall from the sky much more often instead",
      "Every bud counts: catch them before they fade",
      "Spend early: the first waves are gentle",
    ],
    waves: [
      wanderers(0, 3, [9, 8]),
      mixed(13, 4, { acrobat: 1 }, [7, 6]),
      mixed(12, 8, { acrobat: 2, diva: 1 }, [2.6, 2], true),
      mixed(12, 5, { acrobat: 2, diva: 1 }, [4.6, 3.6]),
      mixed(11, 10, { acrobat: 3, diva: 2 }, [2.4, 1.8], true),
      mixed(12, 6, { acrobat: 2, diva: 1 }, [4.2, 3.4]),
      mixed(13, 13, { acrobat: 4, diva: 3 }, [2.2, 1.6], true),
    ],
  },
  {
    id: "level-13",
    number: 13,
    name: "Seedless Sunday",
    tagline: "The Seed Blasters have the day off. Defend the garden without them!",
    rule: "No Seed Blasters",
    startingEnergy: 150,
    sky: { interval: 8.5, firstDelay: 5 },
    prep: 28,
    maxAlive: 10,
    theme: ["#c2ecff", "#f2fbd0"],
    scene: "morning",
    roster: without("seed-blaster"),
    tips: [
      "No Seed Blasters today: Maple Cyclones and Sticky Dew do the shooting",
      "A Maple's seeds hit every zombie in the row, twice",
      "Pitchers and Balsams take care of the rest",
    ],
    waves: [
      wanderers(0, 4, [8, 7]),
      mixed(13, 5, { acrobat: 1 }, [6, 5]),
      mixed(12, 9, { acrobat: 2, diva: 1 }, [2.4, 1.8], true),
      mixed(12, 6, { acrobat: 2, diva: 1 }, [4.4, 3.4]),
      mixed(11, 11, { acrobat: 3, diva: 2 }, [2.2, 1.6], true),
      mixed(12, 6, { acrobat: 2, diva: 2 }, [4, 3.2]),
      mixed(13, 15, { acrobat: 4, diva: 3 }, [2, 1.4], true),
    ],
  },
  {
    id: "level-14",
    number: 14,
    name: "Stampede",
    tagline: "Huge crowds charge down one side of the lawn, then the other.",
    rule: "Stampedes",
    startingEnergy: 100,
    sky: { interval: 9.5, firstDelay: 6 },
    prep: 26,
    maxAlive: 11,
    theme: ["#8fa0d8", "#c8b8f0"],
    scene: "night",
    tips: [
      "The big waves pile into just two or three rows: be ready to switch",
      "Burst Balsams and Mimosa shockwaves break up a stampede",
      "Keep some energy in hand for whichever side they pick",
    ],
    waves: [
      wanderers(0, 4, [8, 7]),
      mixed(13, 5, { acrobat: 2 }, [5, 4], false, [0, 1, 2]),
      mixed(12, 9, { acrobat: 3, diva: 1 }, [2.2, 1.7], true, [2, 3, 4]),
      mixed(12, 6, { acrobat: 2, diva: 1 }, [4.2, 3.4]),
      mixed(11, 10, { acrobat: 3, diva: 2 }, [2.2, 1.6], true, [0, 1]),
      mixed(12, 7, { acrobat: 2, diva: 2 }, [4, 3.2]),
      mixed(12, 10, { acrobat: 3, diva: 2 }, [2.2, 1.6], true, [3, 4]),
      mixed(13, 16, { acrobat: 5, diva: 4 }, [1.9, 1.3], true),
    ],
  },
  {
    id: "level-15",
    number: 15,
    name: "The Long Night",
    tagline: "Everyone comes back for one last, long night. Hold on till dawn!",
    rule: "Finale",
    startingEnergy: 100,
    sky: { interval: 10, firstDelay: 6 },
    prep: 30,
    maxAlive: 12,
    theme: ["#6f7fc0", "#b9a8e8"],
    scene: "night",
    tips: [
      "The longest night of all: build your economy first",
      "Five big waves: rebuild between them, and replace worn-out walls",
      "Use everything you've learned. Good luck!",
    ],
    waves: [
      wanderers(0, 4, [8, 7]),
      mixed(13, 6, { acrobat: 2 }, [5, 4]),
      mixed(12, 10, { acrobat: 3, diva: 2 }, [2.2, 1.6], true),
      mixed(12, 7, { acrobat: 2, diva: 1 }, [4.2, 3.4]),
      mixed(11, 11, { acrobat: 4, diva: 2 }, [2.1, 1.5], true),
      mixed(12, 7, { acrobat: 3, diva: 2 }, [3.8, 3]),
      mixed(12, 12, { acrobat: 5, diva: 3 }, [2, 1.4], true),
      mixed(12, 6, { acrobat: 3, diva: 2 }, [3.6, 2.8]),
      mixed(13, 18, { acrobat: 6, diva: 5 }, [1.8, 1.2], true),
    ],
  },
];

export function levelById(id: string): LevelDefinition | undefined {
  return LEVELS.find((l) => l.id === id);
}

/** The level after `id` in the campaign, if any. */
export function nextLevel(id: string): LevelDefinition | undefined {
  const i = LEVELS.findIndex((l) => l.id === id);
  return i >= 0 ? LEVELS[i + 1] : undefined;
}
