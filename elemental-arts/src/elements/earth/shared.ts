import { Player, Vector3 } from "@minecraft/server";
import { V } from "../../core/vec.js";

/** Earth art item ids and cooldown categories (must match the item JSON). */
export const EARTH_ITEMS = {
  boulder: { item: "elemarts:earth_boulder_cannon", category: "elemarts_earth_1", icon: "textures/items/elemarts/earth_boulder_cannon" },
  rupture: { item: "elemarts:earth_tectonic_rupture", category: "elemarts_earth_2", icon: "textures/items/elemarts/earth_tectonic_rupture" },
  armor: { item: "elemarts:earth_lithic_armor", category: "elemarts_earth_3", icon: "textures/items/elemarts/earth_lithic_armor" },
  grasp: { item: "elemarts:earth_earthen_grasp", category: "elemarts_earth_4", icon: "textures/items/elemarts/earth_earthen_grasp" },
  collapse: { item: "elemarts:earth_continental_collapse", category: "elemarts_earth_ult", icon: "textures/items/elemarts/earth_continental_collapse" },
} as const;

/** Where a caster is and which way they face, captured at cast time. */
export interface Stance {
  feet: Vector3;
  head: Vector3;
  view: Vector3;
  forward: Vector3;
  yaw: number;
}

export function stanceOf(player: Player): Stance {
  const view = V.norm(player.getViewDirection());
  const forward = V.flat(view);
  return { feet: player.location, head: player.getHeadLocation(), view, forward, yaw: V.yawOf(forward) };
}

export function easeOutBack(t: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  const u = t - 1;
  return 1 + c3 * u * u * u + c1 * u * u;
}

export function easeInQuad(t: number): number {
  return t * t;
}
