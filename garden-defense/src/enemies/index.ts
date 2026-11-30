import { EnemyRegistry } from "./EnemyRegistry.ts";
import { WANDERER } from "./species/wanderer.ts";

/** The game's enemy catalogue. Add new zombie types here. */
export function createEnemyRegistry(): EnemyRegistry {
  return new EnemyRegistry().register(WANDERER);
}
