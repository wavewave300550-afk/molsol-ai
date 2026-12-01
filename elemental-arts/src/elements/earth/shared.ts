
/** Earth art item ids and cooldown categories (must match the item JSON). */
export const EARTH_ITEMS = {
  boulder: { item: "elemarts:earth_boulder_cannon", category: "elemarts_earth_1", icon: "textures/items/elemarts/earth_boulder_cannon" },
  rupture: { item: "elemarts:earth_tectonic_rupture", category: "elemarts_earth_2", icon: "textures/items/elemarts/earth_tectonic_rupture" },
  armor: { item: "elemarts:earth_lithic_armor", category: "elemarts_earth_3", icon: "textures/items/elemarts/earth_lithic_armor" },
  grasp: { item: "elemarts:earth_earthen_grasp", category: "elemarts_earth_4", icon: "textures/items/elemarts/earth_earthen_grasp" },
  collapse: { item: "elemarts:earth_continental_collapse", category: "elemarts_earth_ult", icon: "textures/items/elemarts/earth_continental_collapse" },
} as const;

export { easeInQuad, easeOutBack, stanceOf } from "../../core/stance.js";
export type { Stance } from "../../core/stance.js";
