import type { ProgressStore } from "./ProgressStore.ts";
import type { LevelDefinition } from "./types.ts";

/** Plants every garden starts with. */
export const STARTER_PLANTS: readonly string[] = ["seed-blaster", "lantern-bloom"];

type Progress = Pick<ProgressStore, "record" | "everythingOpen">;

/** The level whose first win earns a plant, if any level offers it. */
export function rewardLevel(speciesId: string, levels: readonly LevelDefinition[]): LevelDefinition | null {
  return levels.find((l) => l.reward === speciesId) ?? null;
}

/**
 * Whether the player may plant a species: the starters always; a reward
 * plant once its level has been won. Plants no level offers are open too
 * (so a new species is never lost behind a missing reward).
 */
export function isPlantUnlocked(speciesId: string, levels: readonly LevelDefinition[], progress: Progress): boolean {
  if (STARTER_PLANTS.includes(speciesId) || progress.everythingOpen) return true;
  const level = rewardLevel(speciesId, levels);
  return !level || progress.record(level.id).completed;
}

/** The species the player has unlocked, in catalogue order. */
export function unlockedPlants<T extends { readonly id: string }>(species: readonly T[], levels: readonly LevelDefinition[], progress: Progress): T[] {
  return species.filter((s) => isPlantUnlocked(s.id, levels, progress));
}

/**
 * The seeds the player may use in a level: every plant earned, narrowed to
 * the level's own roster if it has one (kept in catalogue order).
 */
export function levelRoster<T extends { readonly id: string }>(
  species: readonly T[],
  levels: readonly LevelDefinition[],
  progress: Progress,
  level: LevelDefinition | null,
): T[] {
  const earned = unlockedPlants(species, levels, progress);
  return level?.roster ? earned.filter((s) => level.roster!.includes(s.id)) : earned;
}
