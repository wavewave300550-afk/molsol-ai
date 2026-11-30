import { DoubleSide, Group, Mesh, MeshBasicMaterial, ShapeGeometry } from "three";
import { GRID_CONFIG } from "../config.ts";
import type { System } from "../core/System.ts";
import { roundedFrameShape } from "../render/shapes.ts";
import { PALETTE } from "../theme/palette.ts";
import { disposeObject } from "../utils/dispose.ts";
import type { CellCoord, GridLayout } from "./GridLayout.ts";

const DURATION = 0.55;
const POOL = 3;

/**
 * A golden ring that expands and fades from a tile when it is tapped or
 * clicked: instant confirmation, especially on touch screens where there is
 * no hover state.
 */
export class TileRipple implements System {
  readonly root = new Group();
  private readonly layout: GridLayout;
  private readonly rings: { mesh: Mesh; material: MeshBasicMaterial; age: number }[] = [];
  private next = 0;

  constructor(layout: GridLayout) {
    this.layout = layout;
    this.root.name = "tile-ripples";
    const tile = layout.tileSize - GRID_CONFIG.tileGap;
    const geometry = new ShapeGeometry(roundedFrameShape(tile, tile, 0.32, 0.1), 6);
    geometry.rotateX(-Math.PI / 2);
    for (let i = 0; i < POOL; i++) {
      const material = new MeshBasicMaterial({
        color: PALETTE.ripple,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        toneMapped: false,
        side: DoubleSide,
      });
      const mesh = new Mesh(geometry, material);
      mesh.visible = false;
      mesh.renderOrder = 4;
      this.root.add(mesh);
      this.rings.push({ mesh, material, age: 1 });
    }
  }

  spawn(cell: CellCoord, surfaceY: number): void {
    const ring = this.rings[this.next]!;
    this.next = (this.next + 1) % POOL;
    const c = this.layout.cellCenter(cell);
    ring.mesh.position.set(c.x, surfaceY + 0.04, c.z);
    ring.age = 0;
    ring.mesh.visible = true;
  }

  update(dt: number): void {
    for (const ring of this.rings) {
      if (!ring.mesh.visible) continue;
      ring.age += dt / DURATION;
      if (ring.age >= 1) {
        ring.mesh.visible = false;
        continue;
      }
      const e = 1 - Math.pow(1 - ring.age, 3);
      ring.mesh.scale.setScalar(0.95 + e * 0.55);
      ring.material.opacity = (1 - ring.age) * 0.9;
    }
  }

  dispose(): void {
    disposeObject(this.root);
  }
}
