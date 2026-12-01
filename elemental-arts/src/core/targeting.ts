import { Entity, Player, Vector3 } from "@minecraft/server";
import { enemiesNear, isPlayer, isTarget, NEVER_HIT } from "./combat.js";
import { FX_FAMILY } from "./constants.js";
import { V } from "./vec.js";

export interface Lock {
  entity?: Entity;
  point: Vector3;
}

/**
 * Finds what the player is aiming at: the creature under the crosshair, then
 * any creature inside a narrow cone (aim assist for touch screens), then the
 * block being looked at, and finally a point straight ahead.
 */
export function acquireTarget(player: Player, range: number, coneCos = 0.95): Lock {
  const head = player.getHeadLocation();
  const dir = V.norm(player.getViewDirection());
  try {
    const hits = player.getEntitiesFromViewDirection({ maxDistance: range, excludeFamilies: [FX_FAMILY, "inanimate"], excludeTypes: NEVER_HIT });
    for (const h of hits) if (isTarget(player, h.entity)) return { entity: h.entity, point: h.entity.location };
  } catch {
    /* ray failed */
  }
  let best: Entity | undefined;
  let bestScore = Infinity;
  for (const e of enemiesNear(player, player.location, range)) {
    const to = V.sub(V.up(e.location, 0.9), head);
    const d = V.len(to);
    const cos = (to.x * dir.x + to.y * dir.y + to.z * dir.z) / Math.max(d, 1e-3);
    if (cos < coneCos) continue;
    const score = (1 - cos) * 40 + d * 0.05;
    if (score < bestScore) {
      bestScore = score;
      best = e;
    }
  }
  if (best) return { entity: best, point: best.location };
  try {
    const b = player.getBlockFromViewDirection({ maxDistance: range });
    if (b) {
      const l = b.block.location;
      return { point: { x: l.x + b.faceLocation.x, y: l.y + b.faceLocation.y, z: l.z + b.faceLocation.z } };
    }
  } catch {
    /* ray failed */
  }
  return { point: V.add(head, V.scale(dir, Math.min(10, range))) };
}

/** Pins an entity in place (used by grabs and prisons); returns it while still valid. */
export function holdAt(victim: Entity | undefined, at: Vector3): Entity | undefined {
  if (!victim || !victim.isValid) return undefined;
  try {
    victim.teleport(at, { keepVelocity: false });
    if (!isPlayer(victim)) victim.clearVelocity();
  } catch {
    return undefined;
  }
  return victim;
}

/** Puts out burning entities (water arts). */
export function douse(e: Entity | undefined): void {
  if (!e || !e.isValid) return;
  try {
    e.extinguishFire(false);
  } catch {
    /* not burning / unsupported */
  }
}
