import { CapsuleGeometry, Group, Mesh, Shape, ShapeGeometry, Vector3 } from "three";
import type { System } from "../core/System.ts";
import { markDynamic } from "../render/bakeStatic.ts";
import { cartoon, toon } from "../render/materials.ts";
import { PALETTE } from "../theme/palette.ts";
import type { Random } from "../utils/random.ts";

interface Butterfly {
  root: Group;
  left: Mesh;
  right: Mesh;
  center: Vector3;
  radius: Vector3;
  speed: number;
  phase: number;
}

/** Wing outline: a big rounded fore-wing and a smaller hind-wing. */
function wingGeometry(): ShapeGeometry {
  const s = new Shape();
  s.moveTo(0, 0);
  s.bezierCurveTo(0.08, 0.2, 0.3, 0.26, 0.32, 0.12);
  s.bezierCurveTo(0.34, 0.02, 0.2, -0.02, 0.12, -0.02);
  s.bezierCurveTo(0.24, -0.08, 0.22, -0.22, 0.12, -0.2);
  s.bezierCurveTo(0.05, -0.18, 0.02, -0.08, 0, 0);
  const g = new ShapeGeometry(s, 6);
  g.rotateX(-Math.PI / 2);
  return g;
}

/**
 * A few butterflies looping lazily around the flower beds. Their flight paths
 * are kept outside the lawn so they never cover a tile.
 */
export class Butterflies implements System {
  readonly root = new Group();
  private readonly flock: Butterfly[] = [];
  enabled = true;

  constructor(rng: Random, spots: readonly { center: Vector3; radius: Vector3 }[]) {
    this.root.name = "butterflies";
    markDynamic(this.root);
    const wing = wingGeometry();
    const body = new CapsuleGeometry(0.025, 0.14, 3, 6);
    body.rotateX(Math.PI / 2);
    const bodyMaterial = toon(0x4a3b52);
    spots.forEach((spot, i) => {
      const material = cartoon({ color: PALETTE.butterflies[i % PALETTE.butterflies.length], doubleSided: true, rim: 0.2 });
      const root = new Group();
      const left = new Mesh(wing, material);
      const right = new Mesh(wing, material);
      right.scale.x = -1;
      root.add(left, right, new Mesh(body, bodyMaterial));
      root.scale.setScalar(1.25);
      this.root.add(root);
      this.flock.push({
        root,
        left,
        right,
        center: spot.center,
        radius: spot.radius,
        speed: rng.range(0.35, 0.55),
        phase: rng.range(0, Math.PI * 2),
      });
    });
  }

  update(_dt: number, elapsed: number): void {
    for (const b of this.flock) {
      const t = this.enabled ? elapsed * b.speed + b.phase : b.phase;
      const x = b.center.x + Math.sin(t) * b.radius.x;
      const z = b.center.z + Math.sin(t * 2) * b.radius.z * 0.5;
      const y = b.center.y + Math.sin(t * 3.1) * b.radius.y;
      // Face the direction of travel.
      const dx = Math.cos(t) * b.radius.x;
      const dz = Math.cos(t * 2) * b.radius.z;
      b.root.position.set(x, y, z);
      b.root.rotation.y = Math.atan2(dx, dz);
      const flap = this.enabled ? Math.sin(elapsed * 16 + b.phase) : 0;
      b.left.rotation.z = 0.25 + flap * 0.85;
      b.right.rotation.z = -(0.25 + flap * 0.85);
    }
  }
}
