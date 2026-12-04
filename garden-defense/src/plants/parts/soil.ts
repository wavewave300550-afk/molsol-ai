import { type BufferGeometry, Matrix4, Quaternion, Vector3 } from "three";
import { blobGeometry, paintGradient, rockGeometry } from "../../geometry/organic.ts";
import { PartBuilder } from "../../geometry/PartBuilder.ts";
import { Random } from "../../utils/random.ts";

export const SOIL_COLORS = { dark: 0x553621, light: 0x93633f, crumb: 0x6f4a2f } as const;

/**
 * The fresh mound of soil every plant grows from: a low lumpy heap with a few
 * crumbs scattered around it. Deterministic for a given seed.
 */
export function soilMoundGeometry(options: { seed?: number; radius?: number } = {}): BufferGeometry {
  const rng = new Random(options.seed ?? 77);
  const k = (options.radius ?? 0.5) / 0.5;
  const b = new PartBuilder();
  const mound = paintGradient(blobGeometry({ detail: 2, seed: 33, roughness: 0.22, flatBottom: 0.85 }), SOIL_COLORS.dark, SOIL_COLORS.light, {
    speckle: 0.1,
    seed: 3,
  });
  b.add(mound, { matrix: new Matrix4().compose(new Vector3(0, 0.035, 0), new Quaternion(), new Vector3(0.5 * k, 0.095, 0.5 * k)) });
  for (let i = 0; i < 6; i++) {
    const a = rng.range(0, Math.PI * 2);
    const d = rng.range(0.32, 0.56) * k;
    const s = rng.range(0.035, 0.06);
    b.add(rockGeometry(rng.int(1, 6)), {
      matrix: new Matrix4().compose(
        new Vector3(Math.cos(a) * d, 0.03, Math.sin(a) * d),
        new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), rng.range(0, 6)),
        new Vector3(s, s * 0.7, s),
      ),
      color: i % 3 === 0 ? SOIL_COLORS.light : SOIL_COLORS.crumb,
    });
  }
  return b.build();
}
