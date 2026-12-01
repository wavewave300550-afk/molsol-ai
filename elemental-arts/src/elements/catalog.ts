import { Acquisition, ElementInfo, RankDef, RankId } from "./types.js";

/** Evolution stage names, index = stage - 1. */
export const STAGE_NAMES = ["Awakened", "Adept", "Master", "Sovereign", "Ascended"];
export const STAGE_NUMERALS = ["I", "II", "III", "IV", "V"];
export const MAX_STAGE = 5;

function evo(mult: number): [number, number, number, number] {
  return [3, 6, 10, 16].map((d) => Math.round(d * mult)) as [number, number, number, number];
}

export const RANKS: RankDef[] = [
  { id: "common", name: "Common", tier: 0, color: "§7", icon: "textures/ui/elemarts/rank_common", purchaseCost: 8, fusionCost: 0, evolveCosts: evo(1) },
  { id: "uncommon", name: "Uncommon", tier: 1, color: "§a", icon: "textures/ui/elemarts/rank_uncommon", purchaseCost: 16, fusionCost: 12, evolveCosts: evo(1.5) },
  { id: "rare", name: "Rare", tier: 2, color: "§9", icon: "textures/ui/elemarts/rank_rare", purchaseCost: 24, fusionCost: 20, evolveCosts: evo(2) },
  { id: "super", name: "Super", tier: 3, color: "§b", icon: "textures/ui/elemarts/rank_super", purchaseCost: 32, fusionCost: 28, evolveCosts: evo(2.5) },
  { id: "epic", name: "Epic", tier: 4, color: "§5", icon: "textures/ui/elemarts/rank_epic", purchaseCost: 40, fusionCost: 36, evolveCosts: evo(3) },
  { id: "ultra", name: "Ultra", tier: 5, color: "§c", icon: "textures/ui/elemarts/rank_ultra", purchaseCost: 48, fusionCost: 44, evolveCosts: evo(3.5) },
  { id: "legendary", name: "Legendary", tier: 6, color: "§6", icon: "textures/ui/elemarts/rank_legendary", purchaseCost: 56, fusionCost: 52, evolveCosts: evo(4) },
  { id: "mystic", name: "Mystic", tier: 7, color: "§d", icon: "textures/ui/elemarts/rank_mystic", purchaseCost: 64, fusionCost: 64, evolveCosts: evo(5) },
];

export function rankOf(id: RankId): RankDef {
  return RANKS.find((r) => r.id === id) ?? RANKS[0];
}

const SEALED_ICON = "textures/ui/elemarts/orb_sealed";

function el(id: string, name: string, rank: RankId, color: string, acquire: ElementInfo["acquire"], theme: string, icon?: string): ElementInfo {
  return { id, name, rank, color, acquire, theme, icon: icon ?? SEALED_ICON };
}

const starter: Acquisition = { kind: "starter" };
const buy: Acquisition = { kind: "purchase" };
const fuse = (a: string, b: string): Acquisition => ({ kind: "fusion", recipe: [a, b] });

/**
 * The full roster: 44 elements across 8 ranks. Only elements with an
 * implementation in the registry can be obtained; the rest are shown as
 * "sealed" in the Codex until a future update awakens them.
 */
export const ELEMENTS: ElementInfo[] = [
  // Common (5) — the starters
  el("earth", "Earth", "common", "§6", starter, "Heavy strikes, unbreakable defence, total control of the battlefield.", "textures/ui/elemarts/orb_earth"),
  el("water", "Water", "common", "§9", starter, "Flowing pressure, tides and healing currents.", "textures/ui/elemarts/orb_water"),
  el("wind", "Wind", "common", "§b", starter, "Speed, evasion and cutting gales.", "textures/ui/elemarts/orb_wind"),
  el("fire", "Fire", "common", "§c", starter, "Relentless burning damage and explosive bursts.", "textures/ui/elemarts/orb_fire"),
  el("plant", "Plant", "common", "§a", starter, "Roots, thorns and regenerating growth.", "textures/ui/elemarts/orb_plant"),
  // Uncommon (8)
  el("ice", "Ice", "uncommon", "§b", fuse("water", "wind"), "Freezing control and shattering lances."),
  el("lightning", "Lightning", "uncommon", "§e", buy, "Chain strikes faster than sight."),
  el("metal", "Metal", "uncommon", "§7", buy, "Forged blades and iron bulwarks."),
  el("sand", "Sand", "uncommon", "§e", fuse("earth", "wind"), "Blinding storms and shifting dunes."),
  el("magma", "Magma", "uncommon", "§6", fuse("earth", "fire"), "Molten rock that burns and hardens."),
  el("steam", "Steam", "uncommon", "§f", fuse("water", "fire"), "Scalding pressure and concealing fog."),
  el("poison", "Poison", "uncommon", "§2", fuse("plant", "water"), "Lingering toxins and corrosive mists."),
  el("crystal", "Crystal", "uncommon", "§d", buy, "Refracting shards and prismatic barriers."),
  // Rare (8)
  el("light", "Light", "rare", "§e", buy, "Radiant beams and blinding judgement."),
  el("shadow", "Shadow", "rare", "§8", buy, "Ambush, darkness and stolen strength."),
  el("sound", "Sound", "rare", "§3", buy, "Resonant shockwaves that ignore armour."),
  el("magnetism", "Magnetism", "rare", "§c", fuse("metal", "lightning"), "Pull, repel and crush with polarity."),
  el("storm", "Storm", "rare", "§9", fuse("lightning", "wind"), "Thunderheads, gusts and rolling bolts."),
  el("blossom", "Blossom", "rare", "§d", fuse("plant", "light"), "Petal storms that heal allies."),
  el("glacier", "Glacier", "rare", "§b", fuse("ice", "earth"), "Moving walls of ancient ice."),
  el("mist", "Mist", "rare", "§7", fuse("steam", "wind"), "Illusions and vanishing steps."),
  // Super (7)
  el("plasma", "Plasma", "super", "§d", fuse("lightning", "fire"), "Superheated arcs and searing orbs."),
  el("gravity", "Gravity", "super", "§5", buy, "Bend weight itself: lift, pin and crush."),
  el("spirit", "Spirit", "super", "§f", buy, "Ancestral guardians and soul flames."),
  el("typhoon", "Typhoon", "super", "§3", fuse("storm", "water"), "Spiralling seas and drowning winds."),
  el("obsidian", "Obsidian", "super", "§5", fuse("magma", "water"), "Volcanic glass, razor-sharp and unyielding."),
  el("aurora", "Aurora", "super", "§a", fuse("light", "ice"), "Polar lights that mend and dazzle."),
  el("quicksilver", "Quicksilver", "super", "§7", fuse("metal", "water"), "Liquid metal that flows into any shape."),
  // Epic (6)
  el("solar", "Solar", "epic", "§6", fuse("light", "plasma"), "The fury of a burning star."),
  el("lunar", "Lunar", "epic", "§9", fuse("shadow", "light"), "Tides of moonlight and silver crescents."),
  el("inferno", "Inferno", "epic", "§4", fuse("magma", "plasma"), "Hellfire that consumes everything."),
  el("phantom", "Phantom", "epic", "§8", fuse("spirit", "shadow"), "Intangible hunters from beyond."),
  el("tempest", "Tempest", "epic", "§3", fuse("typhoon", "storm"), "A hurricane given will."),
  el("abyss", "Abyss", "epic", "§1", fuse("shadow", "gravity"), "Crushing depths that swallow light."),
  // Ultra (5)
  el("void", "Void", "ultra", "§5", fuse("gravity", "abyss"), "Erasure. Nothing remains."),
  el("chaos", "Chaos", "ultra", "§c", buy, "Unpredictable power that breaks every rule."),
  el("starfall", "Starfall", "ultra", "§e", fuse("solar", "gravity"), "Call the heavens down."),
  el("dragon", "Dragon", "ultra", "§4", fuse("inferno", "spirit"), "The soul of an ancient wyrm."),
  el("eclipse", "Eclipse", "ultra", "§6", fuse("solar", "lunar"), "When sun and moon become one."),
  // Legendary (3)
  el("time", "Time", "legendary", "§e", buy, "Slow, rewind and freeze the moment."),
  el("space", "Space", "legendary", "§9", fuse("void", "gravity"), "Fold distance and tear rifts."),
  el("genesis", "Genesis", "legendary", "§a", fuse("plant", "starfall"), "The first spark of all life."),
  // Mystic (2)
  el("origin", "Origin", "mystic", "§d", fuse("genesis", "space"), "The element before all elements."),
  el("oblivion", "Oblivion", "mystic", "§0", fuse("void", "chaos"), "The end of every story."),
];

export function elementInfo(id: string | undefined): ElementInfo | undefined {
  return id ? ELEMENTS.find((e) => e.id === id) : undefined;
}

export function elementsOfRank(rank: RankId): ElementInfo[] {
  return ELEMENTS.filter((e) => e.rank === rank);
}

export function starters(): ElementInfo[] {
  return ELEMENTS.filter((e) => e.acquire.kind === "starter");
}
