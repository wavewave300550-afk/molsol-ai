import { Player } from "@minecraft/server";
import { Routine } from "../core/scheduler.js";

export type RankId = "common" | "uncommon" | "rare" | "super" | "epic" | "ultra" | "legendary" | "mystic";

export interface RankDef {
  id: RankId;
  name: string;
  /** 0 (Common) .. 7 (Mystic). */
  tier: number;
  /** Minecraft formatting code used for names of this rank. */
  color: string;
  icon: string;
  /** Diamonds to buy an element of this rank directly. */
  purchaseCost: number;
  /** Emeralds to fuse an element of this rank. */
  fusionCost: number;
  /** Diamonds to evolve to stage 2, 3, 4 and 5. */
  evolveCosts: [number, number, number, number];
}

export type Acquisition = { kind: "starter" } | { kind: "purchase" } | { kind: "fusion"; recipe: [string, string] };

export interface ElementInfo {
  id: string;
  name: string;
  rank: RankId;
  /** Formatting code for the element's name. */
  color: string;
  acquire: Acquisition;
  /** One-line flavour shown in the Codex. */
  theme: string;
  /** UI icon path. */
  icon: string;
}

export interface CastContext {
  player: Player;
  element: ElementInfo;
  /** Evolution stage 1..5. */
  stage: number;
  /** Damage multiplier from evolution. */
  power: number;
}

export interface AbilityDef {
  /** Stable id, e.g. "earth.boulder_cannon". */
  id: string;
  /** Hotbar order: 1..4 are normal arts, 5 is the ultimate. */
  slot: 1 | 2 | 3 | 4 | 5;
  name: string;
  itemId: string;
  /** Matches the item's minecraft:cooldown category (drives the hotbar overlay). */
  cooldownCategory: string;
  icon: string;
  /** Short line for menus and the HUD guide. */
  summary: string;
  /** Lore lines on the item. */
  details: string[];
  /** Base cooldown in ticks before evolution reductions. */
  baseCooldown: number;
  ultimate?: boolean;
  /** Starts the art. Returns a choreography routine, or a reason string when refused. */
  cast(ctx: CastContext): Routine | string;
  /**
   * Optional re-cast hook while the art is still active (ignores cooldown).
   * Returns true when it handled the input.
   */
  recast?(ctx: CastContext): boolean;
}

export interface ElementModule {
  info: ElementInfo;
  abilities: AbilityDef[];
  /** What each evolution stage adds, index 0 = stage 1. */
  stageNotes: string[];
  /** Registers event listeners the element needs (called once at startup). */
  init?(): void;
}
