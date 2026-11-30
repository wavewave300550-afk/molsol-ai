import { Group, TorusGeometry } from "three";
import { blobGeometry, paintGradient } from "../../geometry/organic.ts";
import { setSway } from "../../render/bakeStatic.ts";
import { PALETTE } from "../../theme/palette.ts";
import type { Random } from "../../utils/random.ts";
import { block, part, painted } from "./common.ts";
import { createFencePost, picketGeometry_ } from "./fence.ts";

export interface GateInfo {
  readonly root: Group;
  /** Clear opening between the posts, along Z. */
  readonly opening: number;
}

/**
 * The garden gate where the enemy road enters: two tall posts, a wooden
 * double arch wrapped in climbing roses, and two picket doors swung open
 * outwards (towards +X, the road).
 *
 * Origin: centre of the opening at ground level. The opening spans Z.
 */
export function createGardenGate(rng: Random, opening = 2.8): GateInfo {
  const root = new Group();
  root.name = "garden-gate";
  const half = opening / 2;
  const postHeight = 2.5;
  const postZ = half + 0.2;

  for (const side of [-1, 1]) {
    const post = createFencePost(postHeight, 0.34, PALETTE.trim, PALETTE.trim);
    post.position.z = side * postZ;
    root.add(post);
  }

  // Double arch with lattice slats between the two hoops.
  const arcRadius = postZ;
  const archY = postHeight + 0.1;
  for (const x of [-0.22, 0.22]) {
    const hoop = part(new TorusGeometry(arcRadius, 0.1, 8, 32, Math.PI), PALETTE.trim);
    hoop.rotation.y = Math.PI / 2;
    hoop.scale.set(1, 0.5, 1);
    hoop.position.set(x, archY, 0);
    root.add(hoop);
  }
  const slats = 9;
  for (let i = 0; i <= slats; i++) {
    const a = (i / slats) * Math.PI;
    const z = Math.cos(a) * arcRadius;
    const y = archY + Math.sin(a) * arcRadius * 0.5;
    const slat = block(PALETTE.trim, [0.62, 0.07, 0.09], [0, y, z]);
    slat.rotation.x = Math.atan2(Math.cos(a) * 0.5, Math.sin(a)) * 0.6;
    root.add(slat);
  }

  // Climbing roses: leafy clumps along the arch and down the posts, dotted with blooms.
  const vines = new Group();
  const leafGeometry = paintGradient(blobGeometry({ detail: 1, seed: 71, roughness: 0.25 }), PALETTE.leafAltBottom, PALETTE.leafTop, {
    speckle: 0.1,
  });
  const roseGeometry = paintGradient(blobGeometry({ detail: 1, seed: 72, roughness: 0.3 }), PALETTE.rose, PALETTE.roseLight, {
    speckle: 0.12,
  });
  // Roses climb one post and spill over part of the arch, leaving the frame readable.
  const anchors: [number, number, number][] = [];
  for (let i = 0; i < 8; i++) {
    const a = rng.range(Math.PI * 0.45, Math.PI - 0.05);
    anchors.push([rng.range(-0.26, 0.26), archY + Math.sin(a) * arcRadius * 0.5 + 0.05, Math.cos(a) * arcRadius]);
  }
  for (let i = 0; i < 6; i++) {
    anchors.push([rng.range(-0.22, 0.22), rng.range(0.4, postHeight), -postZ + rng.range(-0.18, 0.18)]);
  }
  for (const [x, y, z] of anchors) {
    const leaf = part(leafGeometry, painted());
    leaf.scale.setScalar(rng.range(0.14, 0.2));
    leaf.position.set(x, y, z);
    vines.add(leaf);
    if (rng.chance(0.8)) {
      const rose = part(roseGeometry, painted(), { castShadow: false });
      rose.scale.setScalar(rng.range(0.11, 0.15));
      rose.position.set(x + rng.range(-0.1, 0.1), y + rng.range(0.06, 0.14), z + rng.range(-0.1, 0.1));
      vines.add(rose);
    }
  }
  setSway(vines, 0.03);
  root.add(vines);

  // A blank hanging sign under the arch's crown, on the garden side.
  const signY = archY + arcRadius * 0.5 - 0.42;
  root.add(block(PALETTE.wood, [0.1, 0.42, 1.25], [-0.3, signY, 0], { rounded: true }));
  root.add(block(PALETTE.woodDark, [0.11, 0.06, 1.05], [-0.31, signY + 0.1, 0]));
  root.add(block(PALETTE.woodDark, [0.11, 0.06, 0.8], [-0.31, signY - 0.06, 0]));
  for (const z of [-0.45, 0.45]) root.add(block(PALETTE.woodDark, [0.04, 0.34, 0.04], [-0.3, signY + 0.36, z]));

  // Two picket doors, swung open towards the road.
  const leafWidth = half - 0.04;
  for (const side of [-1, 1]) {
    const hinge = new Group();
    hinge.position.z = side * (half - 0.02);
    hinge.rotation.y = side * -1.2;
    const door = new Group();
    const toward = -side;
    door.add(block(PALETTE.woodDark, [0.08, 0.1, leafWidth], [0, 0.32, (toward * leafWidth) / 2]));
    door.add(block(PALETTE.woodDark, [0.08, 0.1, leafWidth], [0, 0.88, (toward * leafWidth) / 2]));
    const brace = block(PALETTE.woodDark, [0.07, 0.09, Math.hypot(leafWidth, 0.56)], [0, 0.6, (toward * leafWidth) / 2]);
    brace.rotation.x = toward * Math.atan2(0.56, leafWidth);
    door.add(brace);
    const pickets = 5;
    for (let i = 0; i < pickets; i++) {
      const picket = part(picketGeometry_(), PALETTE.wood);
      picket.rotation.y = Math.PI / 2;
      picket.scale.set(1, 1.12 + Math.sin((i / (pickets - 1)) * Math.PI) * 0.12, 1);
      picket.position.set(0.06, 0.06, toward * (0.12 + (i / (pickets - 1)) * (leafWidth - 0.24)));
      door.add(picket);
    }
    hinge.add(door);
    root.add(hinge);
  }

  return { root, opening };
}
