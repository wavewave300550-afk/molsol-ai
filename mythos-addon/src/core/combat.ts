import { Dimension, Entity, EntityDamageCause, Player, Vector3 } from "@minecraft/server";
import { dist, flatNorm, sub } from "./math.js";
import { FAMILY } from "../generated/constants.js";

/**
 * Abilities only harm hostile mobs ("monster" family). Players, villagers, pets,
 * passive animals, items and every Mythos entity are never touched.
 */
export function enemies(dim: Dimension, at: Vector3, radius: number, owner: Player): Entity[] {
  try {
    return dim
      .getEntities({ location: at, maxDistance: radius, families: ["monster"], excludeFamilies: [FAMILY.all] })
      .filter((e) => e.isValid && e.id !== owner.id && e.typeId !== "minecraft:player")
      .sort((a, b) => dist(a.location, at) - dist(b.location, at));
  } catch {
    return [];
  }
}

export interface Blow {
  damage: number;
  cause?: EntityDamageCause;
  /** knockback away from this point */
  from?: Vector3;
  push?: number;
  lift?: number;
  fire?: number;
}

export function strike(e: Entity, owner: Player, b: Blow): void {
  if (!e.isValid) return;
  try {
    e.applyDamage(b.damage, { cause: b.cause ?? EntityDamageCause.entityAttack, damagingEntity: owner });
  } catch {
    // immune or removed
  }
  if (!e.isValid) return;
  if (b.from && (b.push || b.lift)) {
    const d = flatNorm(sub(e.location, b.from));
    try {
      e.applyKnockback({ x: d.x * (b.push ?? 0), z: d.z * (b.push ?? 0) }, b.lift ?? 0);
    } catch {
      // entity cannot be knocked back
    }
  }
  if (b.fire) {
    try {
      e.setOnFire(b.fire, true);
    } catch {
      // fire immune
    }
  }
}

/** Strike every enemy within `radius` of `at`; returns how many were hit. */
export function blast(dim: Dimension, at: Vector3, radius: number, owner: Player, b: Blow): number {
  const list = enemies(dim, at, radius, owner);
  for (const e of list) strike(e, owner, { ...b, from: b.from ?? at });
  return list.length;
}
