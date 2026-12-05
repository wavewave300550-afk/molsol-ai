import { CameraShakeType, Dimension, Entity, MolangVariableMap, Vector3, system } from "@minecraft/server";
import { PROP, ParticleId, SoundId, VFX, VfxKind } from "../generated/constants.js";
import { data } from "./store.js";
import { dist } from "./math.js";

/** Effects helpers: every call is safe against unloaded chunks and invalid entities. */

export function sound(dim: Dimension, id: SoundId, at: Vector3, volume = 1, pitch = 1): void {
  try {
    dim.playSound(id, at, { volume, pitch });
  } catch {
    // location not loaded
  }
}

export function particle(dim: Dimension, id: ParticleId, at: Vector3, vars?: Record<string, number>): void {
  try {
    let m: MolangVariableMap | undefined;
    if (vars) {
      m = new MolangVariableMap();
      for (const k in vars) m.setFloat(`variable.${k}`, vars[k]);
    }
    dim.spawnParticle(id, at, m);
  } catch {
    // location not loaded
  }
}

/** Positional camera shake for every player near `at` (respects each player's setting). */
export function shake(dim: Dimension, at: Vector3, radius: number, intensity: number, seconds: number): void {
  for (const p of dim.getPlayers({ location: at, maxDistance: radius })) {
    if (!data(p).shake) continue;
    const k = 1 - dist(p.location, at) / radius;
    try {
      p.camera.addShake({
        intensity: Math.min(4, intensity * (0.35 + 0.65 * k)),
        duration: seconds,
        type: CameraShakeType.Positional,
      });
    } catch {
      // camera unavailable
    }
  }
}

function isAir(dim: Dimension, at: Vector3): boolean {
  try {
    const b = dim.getBlock(at);
    return !b || b.isAir || b.isLiquid;
  } catch {
    return true;
  }
}

/** Surface height below a point (searching from a little above it), or the point itself. */
export function ground(dim: Dimension, at: Vector3, above = 3, depth = 20): Vector3 {
  let start = { x: at.x, y: at.y + above, z: at.z };
  for (let k = 0; k < 6 && !isAir(dim, start); k++) start = { x: start.x, y: start.y + 1, z: start.z };
  try {
    const hit = dim.getBlockFromRay(start, { x: 0, y: -1, z: 0 }, {
      maxDistance: above + depth + 6,
      includeLiquidBlocks: true,
      includePassableBlocks: false,
    });
    if (hit) return { x: at.x, y: hit.block.location.y + hit.faceLocation.y, z: at.z };
  } catch {
    // outside the world or unloaded
  }
  return { x: at.x, y: at.y, z: at.z };
}

export interface VfxOpts {
  variant?: number;
  scale?: number;
  radius?: number;
  phase?: number;
  spin?: number;
  lift?: number;
  yaw?: number;
}

interface VfxItem {
  e: Entity;
  kind: VfxKind;
}

/**
 * A set of scenery entities owned by one sequence. Retreating plays each entity's
 * exit animation and removes it afterwards; clearing removes everything at once.
 * The behaviour pack also gives every scenery entity a despawn timer as a backstop.
 */
export class VfxGroup {
  private items: VfxItem[] = [];

  constructor(
    private readonly track: (e: Entity) => void,
    private readonly untrack: (id: string) => void,
  ) {}

  spawn(dim: Dimension, kind: VfxKind, at: Vector3, o: VfxOpts = {}): Entity | undefined {
    const def = VFX[kind];
    let e: Entity;
    try {
      e = dim.spawnEntity(def.id, at, { initialRotation: o.yaw ?? Math.random() * 360 });
    } catch {
      return undefined;
    }
    this.track(e);
    const set = (k: string, v: number | undefined) => {
      if (v === undefined) return;
      try {
        e.setProperty(k, v);
      } catch {
        // out of range or invalid
      }
    };
    if (o.variant !== undefined) set(PROP.variant, Math.abs(Math.floor(o.variant)) % def.variants);
    set(PROP.scale, o.scale);
    set(PROP.radius, o.radius);
    set(PROP.phase, o.phase);
    set(PROP.spin, o.spin);
    set(PROP.lift, o.lift);
    this.items.push({ e, kind });
    return e;
  }

  stage(e: Entity | undefined, stage: number): void {
    if (!e) return;
    try {
      if (e.isValid) e.setProperty(PROP.stage, stage);
    } catch {
      // gone
    }
  }

  /** Charge (stage 3) every entity of the given kinds. */
  charge(kinds: VfxKind[]): void {
    for (const it of this.items) if (kinds.includes(it.kind)) this.stage(it.e, 3);
  }

  of(kind: VfxKind): Entity[] {
    return this.items.filter((it) => it.kind === kind && it.e.isValid).map((it) => it.e);
  }

  retreatEntity(e: Entity | undefined): void {
    const it = this.items.find((x) => x.e === e);
    if (it) this.retreatItem(it);
  }

  retreat(kinds?: VfxKind[]): void {
    for (const it of [...this.items]) if (!kinds || kinds.includes(it.kind)) this.retreatItem(it);
  }

  private retreatItem(it: VfxItem): void {
    this.items = this.items.filter((x) => x !== it);
    this.stage(it.e, 2);
    system.runTimeout(() => this.removeEntity(it.e), Math.ceil(VFX[it.kind].retreat * 20) + 3);
  }

  private removeEntity(e: Entity): void {
    const id = e.id;
    try {
      if (e.isValid) e.remove();
    } catch {
      // already gone
    }
    this.untrack(id);
  }

  clear(): void {
    for (const it of this.items) this.removeEntity(it.e);
    this.items = [];
  }

  get size(): number {
    return this.items.length;
  }
}
