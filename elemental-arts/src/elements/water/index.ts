import { elementInfo } from "../catalog.js";
import { ElementModule } from "../types.js";
import { aquaPrison } from "./aquaPrison.js";
import { flowStep } from "./flowStep.js";
import { oceanDominion } from "./oceanDominion.js";
import { tidalPush } from "./tidalPush.js";
import { waterJet } from "./waterJet.js";

/**
 * Water — pressure, sweeping waves, fluid movement and control.
 * 1 Water Jet · 2 Tidal Push · 3 Flow Step · 4 Aqua Prison · ★ Ocean Dominion
 */
export const water: ElementModule = {
  info: elementInfo("water")!,
  abilities: [waterJet, tidalPush, flowStep, aquaPrison, oceanDominion],
  stageNotes: [
    "The currents answer your call.",
    "Stronger arts and shorter cooldowns.",
    "Flow Step lands harder; Aqua Prison drags foes from farther away.",
    "Water Jet ends in a pressure burst; Tidal Push sends a second wave; Flow Step chains twice; Aqua Prison holds 4s.",
    "Ocean Dominion covers more ground and the tide heals you more.",
  ],
};
