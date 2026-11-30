import type { Object3D } from "three";
import type { System } from "../core/System.ts";
import { markDynamic } from "../render/bakeStatic.ts";

interface Sway {
  object: Object3D;
  baseX: number;
  baseZ: number;
  amplitude: number;
  speed: number;
  phase: number;
}

/**
 * Gentle idle motion for scenery (flowers nodding, tree crowns swaying) so the
 * garden feels alive. Purely cosmetic and very cheap: a couple of sines per
 * object per frame.
 */
export class AmbientMotion implements System {
  private readonly items: Sway[] = [];
  /** When false, scenery holds still (e.g. the player prefers reduced motion). */
  enabled = true;

  sway(object: Object3D, amplitude = 0.05, speed = 1.4, phase = Math.random() * Math.PI * 2): void {
    // Animated objects must stay separate meshes, so keep them out of static batching.
    markDynamic(object);
    this.items.push({
      object,
      baseX: object.rotation.x,
      baseZ: object.rotation.z,
      amplitude,
      speed,
      phase,
    });
  }

  get count(): number {
    return this.items.length;
  }

  update(_dt: number, elapsed: number): void {
    for (const s of this.items) {
      const t = elapsed * s.speed + s.phase;
      const amplitude = this.enabled ? s.amplitude : 0;
      s.object.rotation.z = s.baseZ + Math.sin(t) * amplitude;
      s.object.rotation.x = s.baseX + Math.cos(t * 0.77) * amplitude * 0.6;
    }
  }
}
