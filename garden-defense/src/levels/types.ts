/** A run of one kind of enemy inside a wave. */
export interface SpawnGroup {
  /** Enemy species id (from the enemy registry). */
  readonly species: string;
  readonly count: number;
}

/**
 * One wave of a level. Enemies arrive one at a time, `spacing[0]` seconds
 * apart at the start of the wave, closing in to `spacing[1]` by its end, so
 * every wave builds up. Big waves are announced a few seconds early with a
 * banner and a horn.
 */
export interface WaveDefinition {
  /** Seconds of calm after the previous wave has finished arriving (the first wave: after the preparation time). */
  readonly delay: number;
  /** Who comes, in order. */
  readonly enemies: readonly SpawnGroup[];
  /** Seconds between arrivals: [at the start of the wave, at its end]. */
  readonly spacing: readonly [number, number];
  /** A big wave: warned about, arrives in a rush, ignores the calm-down limit. */
  readonly big?: boolean;
}

/** Everything that makes one level what it is. */
export interface LevelDefinition {
  /** Stable id, used for save data. */
  readonly id: string;
  /** 1-based position in the campaign. */
  readonly number: number;
  readonly name: string;
  /** One line for the level card. */
  readonly tagline: string;
  /** Bloom Energy in the bank at the start. */
  readonly startingEnergy: number;
  /** Bloom buds drifting down from the sky: seconds between them, and before the first. */
  readonly sky: { readonly interval: number; readonly firstDelay: number };
  /** Seconds to plant before the first zombie arrives. */
  readonly prep: number;
  /** In order; the last wave is the final wave (always big). */
  readonly waves: readonly WaveDefinition[];
  /**
   * The director holds back ordinary arrivals while this many enemies are on
   * the lawn, so a struggling garden is never buried (big waves still come).
   */
  readonly maxAlive: number;
  /** Card colours for the level select screen: [top, bottom] of its sky. */
  readonly theme: readonly [string, string];
  /** The time of day painted on its level card. */
  readonly scene: LevelScene;
  /** Short tips shown one by one during the preparation time. */
  readonly tips?: readonly string[];
  /** A plant (species id) the player earns by winning this level for the first time. */
  readonly reward?: string;
}

/** Level card scenery. */
export type LevelScene = "morning" | "noon" | "party" | "sunset" | "dusk";

/** Total number of enemies a level sends. */
export function levelEnemyCount(level: LevelDefinition): number {
  let n = 0;
  for (const wave of level.waves) for (const group of wave.enemies) n += group.count;
  return n;
}
