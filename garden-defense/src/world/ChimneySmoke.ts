import { Group, Mesh, type MeshToonMaterial, SphereGeometry, type Vector3 } from "three";
import type { System } from "../core/System.ts";
import { markDynamic } from "../render/bakeStatic.ts";
import { cartoon } from "../render/materials.ts";
import { PALETTE } from "../theme/palette.ts";

const PUFFS = 5;
const LIFETIME = 4.2;

/** Soft puffs drifting up from the chimney: a small sign that someone is home. */
export class ChimneySmoke implements System {
  readonly root = new Group();
  private readonly puffs: { mesh: Mesh; material: MeshToonMaterial; offset: number }[] = [];
  enabled = true;
  private readonly origin: Vector3;

  constructor(origin: Vector3) {
    this.origin = origin;
    this.root.name = "chimney-smoke";
    markDynamic(this.root);
    const geometry = new SphereGeometry(1, 14, 10);
    for (let i = 0; i < PUFFS; i++) {
      const material = cartoon({ color: PALETTE.smoke, transparent: true, opacity: 0, rim: 0.1 });
      material.depthWrite = false;
      const mesh = new Mesh(geometry, material);
      this.root.add(mesh);
      this.puffs.push({ mesh, material, offset: (i / PUFFS) * LIFETIME });
    }
  }

  update(_dt: number, elapsed: number): void {
    for (const p of this.puffs) {
      if (!this.enabled) {
        p.mesh.visible = false;
        continue;
      }
      const age = ((elapsed + p.offset) % LIFETIME) / LIFETIME;
      p.mesh.visible = true;
      p.mesh.position.set(
        this.origin.x + age * 1.1 + Math.sin(age * 6 + p.offset) * 0.12,
        this.origin.y + age * 2.4,
        this.origin.z + age * 0.4,
      );
      p.mesh.scale.setScalar(0.18 + age * 0.42);
      p.material.opacity = Math.sin(Math.min(1, age * 1.4) * Math.PI) * 0.75;
    }
  }
}
