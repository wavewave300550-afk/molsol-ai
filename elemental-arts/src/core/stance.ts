import { Player, Vector3 } from "@minecraft/server";
import { V } from "./vec.js";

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
