import { PlantRegistry } from "./PlantRegistry.ts";
import { BURST_BALSAM } from "./species/burstBalsam.ts";
import { DEVOURING_PITCHER } from "./species/devouringPitcher.ts";
import { LANTERN_BLOOM } from "./species/lanternBloom.ts";
import { MAPLE_CYCLONE } from "./species/mapleCyclone.ts";
import { SEED_BLASTER } from "./species/seedBlaster.ts";
import { SHY_MIMOSA } from "./species/shyMimosa.ts";
import { STICKY_DEW } from "./species/stickyDew.ts";
import { THORN_BASTION } from "./species/thornBastion.ts";

/**
 * The game's plant catalogue, in seed tray order. Add new species here; the
 * seed tray follows. The starters come first, then the plants earned by
 * winning levels 1–6, in that order (see `levels/unlocks.ts`).
 */
export function createPlantRegistry(): PlantRegistry {
  return new PlantRegistry()
    .register(SEED_BLASTER)
    .register(LANTERN_BLOOM)
    .register(THORN_BASTION)
    .register(BURST_BALSAM)
    .register(STICKY_DEW)
    .register(MAPLE_CYCLONE)
    .register(SHY_MIMOSA)
    .register(DEVOURING_PITCHER);
}
