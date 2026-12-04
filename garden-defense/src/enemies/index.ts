import { EnemyRegistry } from "./EnemyRegistry.ts";
import { ACROBAT } from "./species/acrobat.ts";
import { DIVA } from "./species/diva.ts";
import { WANDERER } from "./species/wanderer.ts";

/** The game's enemy catalogue. Add new zombie types here. */
export function createEnemyRegistry(): EnemyRegistry {
  return new EnemyRegistry().register(WANDERER).register(DIVA).register(ACROBAT);
}
