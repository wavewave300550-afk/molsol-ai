import { BoxGeometry, Color, ConeGeometry, Group, InstancedMesh, Matrix4, Quaternion, Vector3 } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { toon } from "../../render/materials.ts";
import { PALETTE } from "../../theme/palette.ts";
import type { Random } from "../../utils/random.ts";
import { geo, part } from "./common.ts";

export interface FenceOptions {
  height?: number;
  picketSpacing?: number;
  postSpacing?: number;
}

let picketGeometry: ReturnType<typeof mergeGeometries> | null = null;

/** One picket: a plank with a pointed top. Built once and instanced. */
function picket(): NonNullable<typeof picketGeometry> {
  if (picketGeometry) return picketGeometry;
  const plank = new BoxGeometry(0.24, 1, 0.08);
  plank.translate(0, 0.5, 0);
  const tip = new ConeGeometry(0.17, 0.2, 4);
  tip.rotateY(Math.PI / 4);
  tip.scale(1, 1, 0.33);
  tip.translate(0, 1.1, 0);
  picketGeometry = mergeGeometries([plank.toNonIndexed(), tip.toNonIndexed()])!;
  picketGeometry.computeVertexNormals();
  return picketGeometry;
}

/**
 * Wooden picket fence running along local +X from the origin, facing +Z.
 * Pickets are instanced, so even a long fence is a few draw calls.
 */
export function createPicketFence(length: number, rng: Random, options: FenceOptions = {}): Group {
  const height = options.height ?? 1.15;
  const spacing = options.picketSpacing ?? 0.42;
  const postSpacing = options.postSpacing ?? 2.4;
  const g = geo();
  const root = new Group();
  root.name = "fence";

  // Posts with little caps.
  const postCount = Math.max(2, Math.round(length / postSpacing) + 1);
  for (let i = 0; i < postCount; i++) {
    const x = (i / (postCount - 1)) * length;
    const post = part(g.box, PALETTE.fenceDark);
    post.scale.set(0.26, height + 0.2, 0.26);
    post.position.set(x, (height + 0.2) / 2, 0);
    const cap = part(g.box, PALETTE.fenceDark);
    cap.scale.set(0.34, 0.1, 0.34);
    cap.position.set(x, height + 0.24, 0);
    root.add(post, cap);
  }

  // Two rails behind the pickets.
  for (const y of [height * 0.3, height * 0.75]) {
    const rail = part(g.box, PALETTE.fenceDark);
    rail.scale.set(length, 0.13, 0.1);
    rail.position.set(length / 2, y, 0.1);
    root.add(rail);
  }

  // Pickets in front of the rails, each a touch different in height and tone.
  const count = Math.floor(length / spacing);
  const pickets = new InstancedMesh(picket(), toon(0xffffff), count);
  pickets.castShadow = true;
  pickets.receiveShadow = true;
  const m = new Matrix4();
  const q = new Quaternion();
  const s = new Vector3();
  const p = new Vector3();
  const tone = new Color();
  const light = new Color(PALETTE.fence);
  const dark = new Color(PALETTE.fenceDark);
  const offset = (length - (count - 1) * spacing) / 2;
  for (let i = 0; i < count; i++) {
    p.set(offset + i * spacing, 0, 0.19);
    s.set(1, height * rng.range(0.93, 1.03), 1);
    q.setFromAxisAngle(new Vector3(0, 0, 1), rng.range(-0.025, 0.025));
    pickets.setMatrixAt(i, m.compose(p, q, s));
    pickets.setColorAt(i, tone.copy(light).lerp(dark, rng.range(0, 0.35)));
  }
  root.add(pickets);
  return root;
}
