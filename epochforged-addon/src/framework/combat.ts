import { Difficulty, Dimension, Entity, EntityDamageCause, EntityHealthComponent, GameMode, Player, world } from "@minecraft/server";
import { V3, dist, distXZ, flat, norm, segDist, sub, yawOf, angleDelta } from "./math.js";

/** No single boss hit may remove more than this fraction of a player's maximum health. */
export const MAX_HIT_FRACTION = 0.55;
const DEFENDER_FAMILIES = ["irongolem", "snowgolem", "wolf"];

export function difficultyScale(): number {
  switch (world.getDifficulty()) {
    case Difficulty.Easy:
      return 0.65;
    case Difficulty.Hard:
      return 1.3;
    case Difficulty.Peaceful:
      return 0;
    default:
      return 1;
  }
}

export function health(e: Entity): EntityHealthComponent | undefined {
  try {
    return e.getComponent(EntityHealthComponent.componentId) as EntityHealthComponent | undefined;
  } catch {
    return undefined;
  }
}

export function isAlive(e: Entity | undefined): e is Entity {
  if (!e || !e.isValid) return false;
  const h = health(e);
  return !h || h.currentValue > 0;
}

export function isFightingPlayer(p: Player): boolean {
  if (!p.isValid) return false;
  const gm = p.getGameMode();
  if (gm === GameMode.Creative || gm === GameMode.Spectator) return false;
  return isAlive(p);
}

export function playersNear(dim: Dimension, at: V3, r: number): Player[] {
  return dim.getPlayers({ location: at, maxDistance: r }).filter(isFightingPlayer);
}

/** Everything a boss attack may hurt: fighting players plus golems / wolves defending them. */
export function victimsNear(dim: Dimension, at: V3, r: number): Entity[] {
  const out: Entity[] = playersNear(dim, at, r);
  for (const fam of DEFENDER_FAMILIES) {
    for (const e of dim.getEntities({ location: at, maxDistance: r, families: [fam] })) {
      if (isAlive(e)) out.push(e);
    }
  }
  return out;
}

export function bodyCenter(e: Entity): V3 {
  return { x: e.location.x, y: e.location.y + 0.9, z: e.location.z };
}

// ------------------------------------------------------------------ shapes

export type Shape = (e: Entity) => boolean;

export const sphere = (c: V3, r: number): Shape => (e) => dist(bodyCenter(e), c) <= r + 0.3;

export const cylinder = (c: V3, r: number, below = 1.0, above = 2.5): Shape => (e) => {
  const l = e.location;
  return distXZ(l, c) <= r + 0.3 && l.y >= c.y - below && l.y <= c.y + above;
};

export const capsule = (a: V3, b: V3, r: number): Shape => (e) => {
  const c = bodyCenter(e);
  return Math.min(segDist(c, a, b), segDist(e.location, a, b)) <= r + 0.3;
};

export const sector = (o: V3, yawDeg: number, halfAngle: number, r: number, height = 3): Shape => (e) => {
  const l = e.location;
  const d = distXZ(l, o);
  if (d > r + 0.3 || Math.abs(l.y - o.y) > height) return false;
  if (d < 0.8) return true;
  return Math.abs(angleDelta(yawDeg, yawOf(flat(sub(l, o))))) <= halfAngle;
};

/**
 * Band of an arc (annulus sector) between radii rIn and rOut, spanning yaw angles [a0, a1] (degrees, either order).
 * With `jumpable`, targets more than 0.6 blocks above `groundY` are missed (sweeping tails, ground waves).
 */
export const arcBand = (o: V3, a0: number, a1: number, rIn: number, rOut: number, groundY?: number): Shape => (e) => {
  const l = e.location;
  const d = distXZ(l, o);
  if (d < rIn - 0.3 || d > rOut + 0.3 || Math.abs(l.y - o.y) > 3) return false;
  if (groundY !== undefined && l.y - groundY > 0.6) return false;
  const ang = yawOf(flat(sub(l, o)));
  const lo = Math.min(a0, a1);
  const span = Math.abs(a1 - a0);
  let rel = (ang - lo) % 360;
  if (rel < 0) rel += 360;
  return rel <= span + 4 || rel >= 356;
};

/** Expanding ground ring: only hits targets standing near ground level, so it can be jumped. */
export const groundRing = (c: V3, rIn: number, rOut: number, groundY: number, jumpClear = 0.55): Shape => (e) => {
  const d = distXZ(e.location, c);
  return d >= rIn && d <= rOut && e.location.y - groundY < jumpClear;
};

// ------------------------------------------------------------------ damage

export interface HitOpts {
  dmg: number;
  kb?: number;
  up?: number;
  from?: V3;
  once?: Set<string>;
  key?: string;
  cause?: EntityDamageCause;
  /** Seconds of burning applied on hit (fire attacks). */
  fire?: number;
}

export function damage(src: Entity, victim: Entity, o: HitOpts): boolean {
  if (!victim.isValid) return false;
  if (o.once) {
    const k = `${o.key ?? "hit"}:${victim.id}`;
    if (o.once.has(k)) return false;
    o.once.add(k);
  }
  const hp = health(victim);
  if (!hp || hp.currentValue <= 0) return false;
  let amount = o.dmg * difficultyScale();
  if (amount <= 0) return false;
  if (victim.typeId === "minecraft:player") amount = Math.min(amount, hp.effectiveMax * MAX_HIT_FRACTION);
  try {
    victim.applyDamage(amount, {
      cause: o.cause ?? EntityDamageCause.entityAttack,
      damagingEntity: src.isValid ? src : undefined,
    });
  } catch {
    return false;
  }
  if (o.fire) {
    try {
      victim.setOnFire(o.fire, true);
    } catch {
      // fire-immune or unsupported
    }
  }
  if (o.kb || o.up) {
    const dir = norm(flat(sub(victim.location, o.from ?? src.location)));
    try {
      victim.applyKnockback({ x: dir.x * (o.kb ?? 0), z: dir.z * (o.kb ?? 0) }, o.up ?? 0.2);
    } catch {
      // some entities cannot be knocked back
    }
  }
  return true;
}

/** Applies damage to every victim inside `shape` within `reach` of `at`. Returns the victims hit. */
export function hitArea(src: Entity, at: V3, reach: number, shape: Shape, o: HitOpts): Entity[] {
  const hit: Entity[] = [];
  for (const v of victimsNear(src.dimension, at, reach + 2)) {
    if (v.id === src.id) continue;
    if (shape(v) && damage(src, v, o)) hit.push(v);
  }
  return hit;
}
