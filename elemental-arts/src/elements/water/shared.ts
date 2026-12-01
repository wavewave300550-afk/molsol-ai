export const WATER_ITEMS = {
  jet: { item: "elemarts:water_jet", category: "elemarts_water_1", icon: "textures/items/elemarts/water_jet" },
  tide: { item: "elemarts:water_tidal_push", category: "elemarts_water_2", icon: "textures/items/elemarts/water_tidal_push" },
  flow: { item: "elemarts:water_flow_step", category: "elemarts_water_3", icon: "textures/items/elemarts/water_flow_step" },
  prison: { item: "elemarts:water_aqua_prison", category: "elemarts_water_4", icon: "textures/items/elemarts/water_aqua_prison" },
  dominion: { item: "elemarts:water_ocean_dominion", category: "elemarts_water_ult", icon: "textures/items/elemarts/water_ocean_dominion" },
} as const;

/** Right-hand perpendicular of a horizontal direction. */
export function rightOf(dir: { x: number; y: number; z: number }): { x: number; y: number; z: number } {
  return { x: -dir.z, y: 0, z: dir.x };
}
