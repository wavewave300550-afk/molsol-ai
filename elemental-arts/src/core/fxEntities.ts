import { Dimension, Entity, system, Vector3, world } from "@minecraft/server";
import { FX_FAMILY, PROP } from "./constants.js";

/**
 * Effect entities (boulders, spires, the stone hand...) are purely visual
 * carriers: they never collide, cannot be hurt and never change terrain.
 * Every one is tracked here; anything with the effect family that is NOT
 * tracked (e.g. left behind when a world was closed mid-ability) is removed by
 * a periodic sweep, and each entity also has a behaviour-side despawn timer.
 */
const live = new Map<string, Entity>();

export function spawnFx(dim: Dimension, type: string, at: Vector3, yaw = 0): Entity | undefined {
  try {
    const e = dim.spawnEntity(type, at, { initialRotation: yaw });
    live.set(e.id, e);
    return e;
  } catch {
    return undefined;
  }
}

export function alive(e: Entity | undefined): e is Entity {
  return !!e && e.isValid;
}

export function setPhase(e: Entity | undefined, phase: number): void {
  if (!alive(e)) return;
  try {
    e.setProperty(PROP.phase, phase);
  } catch {
    /* entity unloading */
  }
}

export function setIntProp(e: Entity | undefined, prop: string, value: number): void {
  if (!alive(e)) return;
  try {
    e.setProperty(prop, value);
  } catch {
    /* entity unloading */
  }
}

/** Float properties (e.g. the Water Jet's length and pitch) use the same call. */
export const setFloatProp = setIntProp;

export function moveFx(e: Entity | undefined, at: Vector3, yaw?: number): void {
  if (!alive(e)) return;
  try {
    if (yaw === undefined) e.teleport(at);
    else e.teleport(at, { rotation: { x: 0, y: yaw } });
  } catch {
    /* entity unloading */
  }
}

export function removeFx(e: Entity | undefined): void {
  if (!e) return;
  live.delete(e.id);
  try {
    if (e.isValid) e.remove();
  } catch {
    /* already gone */
  }
}

/** Removes after `ticks` without needing a routine. */
export function removeFxLater(e: Entity | undefined, ticks: number): void {
  if (!e) return;
  system.runTimeout(() => removeFx(e), ticks);
}

export function liveFxCount(): number {
  return live.size;
}

function sweep(): void {
  for (const id of ["overworld", "nether", "the_end"]) {
    let dim: Dimension;
    try {
      dim = world.getDimension(id);
    } catch {
      continue;
    }
    let found: Entity[] = [];
    try {
      found = dim.getEntities({ families: [FX_FAMILY] });
    } catch {
      continue;
    }
    for (const e of found) {
      if (!live.has(e.id)) {
        try {
          e.remove();
        } catch {
          /* ignore */
        }
      }
    }
  }
  for (const [id, e] of live) if (!e.isValid) live.delete(id);
}

export function startFxSweeper(): void {
  system.runTimeout(sweep, 40);
  system.runInterval(sweep, 200);
}
