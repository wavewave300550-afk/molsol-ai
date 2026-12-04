import { PlantRegistry } from "./PlantRegistry.ts";
import { BURST_BALSAM } from "./species/burstBalsam.ts";
import { LANTERN_BLOOM } from "./species/lanternBloom.ts";
import { SEED_BLASTER } from "./species/seedBlaster.ts";
import { STICKY_DEW } from "./species/stickyDew.ts";
import { THORN_BASTION } from "./species/thornBastion.ts";

/**
 * The game's plant catalogue, in seed tray order. Add new species here; the
 * seed tray follows. The starters come first, then the plants earned by
 * winning levels 1, 2 and 3 (see `levels/unlocks.ts`).
 */
export function createPlantRegistry(): PlantRegistry {
  return new PlantRegistry().register(SEED_BLASTER).register(LANTERN_BLOOM).register(THORN_BASTION).register(BURST_BALSAM).register(STICKY_DEW);
}
