import { type BufferGeometry, Shape, ShapeGeometry, SphereGeometry } from "three";
import { PartBuilder } from "../../geometry/PartBuilder.ts";

/**
 * The Maple Cyclone's shot: a pair of winged maple seeds (a double samara),
 * joined at their seeds with the two papery wings spread in a wide V. In
 * flight it spins flat like a boomerang, about +Y, centred on the seeds.
 *
 * Built once, with vertex colours, in world units (about 0.7 across), so it
 * reads at phone size from the game camera. One draw call for every samara
 * in flight (instanced).
 */
export function createSamaraGeometry(): BufferGeometry {
  const b = new PartBuilder();
  for (const side of [1, -1]) {
    // The seed: a plump, slightly flattened nut.
    const seed = new SphereGeometry(1, 12, 8);
    seed.scale(0.1, 0.07, 0.085).translate(0.07 * side, 0, 0);
    b.add(seed, { color: 0x9c5a2c });
    // The wing: a curved paddle with a thick leading edge, swept back.
    const wing = new Shape();
    wing.moveTo(0, -0.05);
    wing.bezierCurveTo(0.12, -0.09, 0.3, -0.1, 0.38, -0.02);
    wing.bezierCurveTo(0.41, 0.04, 0.34, 0.1, 0.22, 0.09);
    wing.bezierCurveTo(0.12, 0.08, 0.05, 0.05, 0, 0.04);
    wing.closePath();
    const g = new ShapeGeometry(wing, 8);
    // Lay it flat (in the XZ plane), sweep it back and give it a little twist.
    g.rotateX(-Math.PI / 2);
    const pos = g.attributes.position!;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      pos.setY(i, pos.getY(i) + x * x * 0.25 + pos.getZ(i) * x * 0.4);
    }
    g.computeVertexNormals();
    if (side < 0) g.rotateY(Math.PI);
    g.translate(0.1 * side, 0.01, 0);
    b.add(g, { color: side > 0 ? 0xd9622e : 0xe58a3a });
  }
  return b.build();
}
