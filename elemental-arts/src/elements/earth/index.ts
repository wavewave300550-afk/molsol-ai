import { elementInfo } from "../catalog.js";
import { ElementModule } from "../types.js";
import { boulderCannon } from "./boulderCannon.js";
import { continentalCollapse } from "./continentalCollapse.js";
import { earthenGrasp } from "./earthenGrasp.js";
import { initLithicArmor, lithicArmor } from "./lithicArmor.js";
import { tectonicRupture } from "./tectonicRupture.js";

/**
 * Earth — heavy attacks, defence and battlefield control.
 * 1 Boulder Cannon · 2 Tectonic Rupture · 3 Lithic Armor · 4 Earthen Grasp · ★ Continental Collapse
 */
export const earth: ElementModule = {
  info: elementInfo("earth")!,
  abilities: [boulderCannon, tectonicRupture, lithicArmor, earthenGrasp, continentalCollapse],
  stageNotes: [
    "Your bond with the earth awakens.",
    "Stronger arts and shorter cooldowns.",
    "Lithic Armor gains a third ward and thicker plating.",
    "Boulder Cannon splinters; Rupture forks; Grasp crushes longer.",
    "Wider Collapse with 8 meteors; Lithic Armor lasts 15s.",
  ],
  init: () => initLithicArmor(),
};
