import { type BufferGeometry, ExtrudeGeometry, Group, Shape, SphereGeometry } from "three";
import { PALETTE } from "../../theme/palette.ts";
import type { Random } from "../../utils/random.ts";
import { block, part } from "./common.ts";

let picketGeometry: BufferGeometry | null = null;

/** A plank with a rounded top and softly bevelled edges, 1 unit tall. */
export function picketGeometry_(): BufferGeometry {
  if (picketGeometry) return picketGeometry;
  const w = 0.2;
  const shape = new Shape();
  shape.moveTo(-w / 2, 0);
  shape.lineTo(w / 2, 0);
  shape.lineTo(w / 2, 1 - w / 2);
  shape.absarc(0, 1 - w / 2, w / 2, 0, Math.PI, false);
  shape.lineTo(-w / 2, 0);
  picketGeometry = new ExtrudeGeometry(shape, {
    depth: 0.05,
    bevelEnabled: true,
    bevelThickness: 0.012,
    bevelSize: 0.012,
    bevelSegments: 1,
    curveSegments: 6,
  });
  picketGeometry.translate(0, 0, -0.025);
  picketGeometry.computeVertexNormals();
  return picketGeometry;
}

const finialGeometry = new SphereGeometry(1, 12, 8);

export interface FenceOptions {
  height?: number;
  picketSpacing?: number;
  postSpacing?: number;
}

/** A sturdy post with a cap and a ball finial. */
export function createFencePost(height: number, size = 0.26, color: number = PALETTE.woodDark, finial: number = PALETTE.wood): Group {
  const post = new Group();
  post.add(block(color, [size, height, size], [0, height / 2, 0], { rounded: true }));
  post.add(block(color, [size + 0.1, 0.08, size + 0.1], [0, height + 0.04, 0]));
  const ball = part(finialGeometry, finial);
  ball.scale.setScalar(size * 0.48);
  ball.position.y = height + 0.08 + size * 0.4;
  post.add(ball);
  return post;
}

/**
 * Wooden picket fence running along local +X from the origin, facing +Z.
 * Each picket varies slightly in height, lean and tone for a hand-built feel.
 */
export function createPicketFence(length: number, rng: Random, options: FenceOptions = {}): Group {
  const height = options.height ?? 1.1;
  const spacing = options.picketSpacing ?? 0.34;
  const postSpacing = options.postSpacing ?? 2.4;
  const root = new Group();
  root.name = "fence";

  const postCount = Math.max(2, Math.round(length / postSpacing) + 1);
  for (let i = 0; i < postCount; i++) {
    const post = createFencePost(height + 0.18);
    post.position.x = (i / (postCount - 1)) * length;
    root.add(post);
  }
  for (const y of [height * 0.28, height * 0.72]) {
    root.add(block(PALETTE.woodDark, [length, 0.12, 0.08], [length / 2, y, -0.06]));
  }
  const count = Math.floor(length / spacing);
  const offset = (length - (count - 1) * spacing) / 2;
  for (let i = 0; i < count; i++) {
    const tone = rng.chance(0.6) ? PALETTE.wood : 0xf0c387;
    const picket = part(picketGeometry_(), tone);
    picket.position.set(offset + i * spacing, 0.04, 0.02);
    picket.scale.set(1, height * rng.range(0.95, 1.03), 1);
    picket.rotation.z = rng.range(-0.02, 0.02);
    root.add(picket);
  }
  return root;
}
