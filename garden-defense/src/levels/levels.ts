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
 * The campaign. Each level is balanced on its own (see tests/levels.test.ts
 * and the playthrough simulation), and they ramp up together:
 * more zombies, tighter spacing, more and bigger big waves, a little less
 * energy to start with and slower sky buds. Every level opens with a calm
 * spell for planting Lanterns, and the first arrivals are always gentle.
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
    ],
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
];

export function levelById(id: string): LevelDefinition | undefined {
  return LEVELS.find((l) => l.id === id);
}

/** The level after `id` in the campaign, if any. */
export function nextLevel(id: string): LevelDefinition | undefined {
  const i = LEVELS.findIndex((l) => l.id === id);
  return i >= 0 ? LEVELS[i + 1] : undefined;
}
