import { PlantRegistry } from "./PlantRegistry.ts";
import { LANTERN_BLOOM } from "./species/lanternBloom.ts";
import { SEED_BLASTER } from "./species/seedBlaster.ts";

/** The game's plant catalogue. Add new species here; the seed tray follows. */
export function createPlantRegistry(): PlantRegistry {
  return new PlantRegistry().register(SEED_BLASTER).register(LANTERN_BLOOM);
}
