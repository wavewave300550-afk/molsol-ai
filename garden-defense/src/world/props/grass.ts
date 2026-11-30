import { type BufferGeometry, Color, ConeGeometry, InstancedMesh, Matrix4, Quaternion, Vector3 } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { paintGradient } from "../../geometry/organic.ts";
import { cartoon } from "../../render/materials.ts";
import { PALETTE } from "../../theme/palette.ts";
import type { Random } from "../../utils/random.ts";

let tuftGeometry: BufferGeometry | null = null;

/** Five curved-looking blades fanned out, dark at the root and bright at the tips. */
function tuft(): BufferGeometry {
  if (tuftGeometry) return tuftGeometry;
  const blades: BufferGeometry[] = [];
  for (let i = 0; i < 5; i++) {
    const h = 0.34 + (i % 3) * 0.08;
    const blade = new ConeGeometry(0.055, h, 3, 1);
    blade.translate(0, h / 2, 0);
    blade.rotateZ((i - 2) * 0.22);
    blade.rotateY(i * 1.26);
    blade.translate((i - 2) * 0.035, 0, ((i * 7) % 3) * 0.02 - 0.02);
    blades.push(blade.toNonIndexed());
  }
  const merged = mergeGeometries(blades)!;
  merged.deleteAttribute("uv");
  merged.computeVertexNormals();
  tuftGeometry = paintGradient(merged, PALETTE.grassTuftBase, PALETTE.grassTuftTip, { curve: 0.9 });
  return tuftGeometry;
}

export interface TuftPlacement {
  x: number;
  z: number;
  y?: number;
  scale?: number;
  /** Optional tint multiplied into the blade gradient. */
  tint?: number;
}

/**
 * Collects grass tuft positions from anywhere in the world builder and turns
 * them into a single instanced, wind-swayed mesh.
 */
export class TuftBatch {
  private readonly items: TuftPlacement[] = [];

  add(item: TuftPlacement): void {
    this.items.push(item);
  }

  get size(): number {
    return this.items.length;
  }

  build(rng: Random): InstancedMesh {
    const material = cartoon({ vertexColors: true, wind: "instanced", windAmp: 0.32, rim: 0.15 });
    const mesh = new InstancedMesh(tuft(), material, Math.max(1, this.items.length));
    mesh.name = "grass-tufts";
    mesh.count = this.items.length;
    mesh.receiveShadow = true;
    const m = new Matrix4();
    const q = new Quaternion();
    const s = new Vector3();
    const p = new Vector3();
    const up = new Vector3(0, 1, 0);
    const c = new Color();
    this.items.forEach((t, i) => {
      const k = (t.scale ?? 1) * rng.range(0.75, 1.25);
      p.set(t.x, t.y ?? 0, t.z);
      q.setFromAxisAngle(up, rng.range(0, Math.PI * 2));
      s.set(k, k * rng.range(0.8, 1.3), k);
      mesh.setMatrixAt(i, m.compose(p, q, s));
      c.set(t.tint ?? 0xffffff).offsetHSL(0, 0, rng.range(-0.05, 0.04));
      mesh.setColorAt(i, c);
    });
    mesh.computeBoundingSphere();
    return mesh;
  }
}
