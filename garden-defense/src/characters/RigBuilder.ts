import { BufferAttribute, type BufferGeometry, Bone, type Material, type Matrix4, Skeleton, SkinnedMesh, Vector3 } from "three";
import { type PartOptions, PartBuilder } from "../geometry/PartBuilder.ts";

interface BoneSpec {
  name: string;
  parent: number;
  /** Pivot in model space (bind pose). */
  at: Vector3;
}

/** Built once per character species and shared by every instance. */
export interface RigTemplate {
  readonly geometry: BufferGeometry;
  readonly bones: readonly BoneSpec[];
}

export interface RigInstance {
  readonly mesh: SkinnedMesh;
  readonly bones: Readonly<Record<string, Bone>>;
}

/**
 * Builds a whole character as ONE skinned mesh. Bones are pivots placed in
 * model space; parts are bound rigidly to a bone (or blended between two for
 * soft joints). A character made of a hundred pieces still costs one draw call,
 * and its geometry is shared by every instance; only the bones are per copy.
 */
export class RigBuilder {
  private readonly specs: BoneSpec[] = [];
  private readonly parts = new PartBuilder({ keep: ["skinIndex", "skinWeight"] });

  bone(name: string, at: Vector3 | [number, number, number], parent?: string): this {
    if (this.specs.some((b) => b.name === name)) throw new Error(`Duplicate bone "${name}"`);
    const p = parent === undefined ? -1 : this.index(parent);
    this.specs.push({ name, parent: p, at: Array.isArray(at) ? new Vector3(...at) : at.clone() });
    return this;
  }

  index(name: string): number {
    const i = this.specs.findIndex((b) => b.name === name);
    if (i < 0) throw new Error(`Unknown bone "${name}"`);
    return i;
  }

  pivot(name: string): Vector3 {
    return this.specs[this.index(name)]!.at.clone();
  }

  /** Adds a part bound rigidly to one bone. */
  add(geometry: BufferGeometry, bone: string, options: PartOptions = {}): this {
    return this.blend(geometry, () => [bone, bone, 0], options);
  }

  /**
   * Adds a part whose vertices are weighted between two bones by a function
   * of their (transformed) position: soft elbows, a bending torso.
   */
  blend(
    geometry: BufferGeometry,
    weights: (p: Vector3) => [string, string, number],
    options: PartOptions = {},
  ): this {
    const g = geometry.clone();
    if (options.matrix) g.applyMatrix4(options.matrix as Matrix4);
    const pos = g.attributes.position!;
    const index = new Uint16Array(pos.count * 4);
    const weight = new Float32Array(pos.count * 4);
    const p = new Vector3();
    const cache = new Map<string, number>();
    const idx = (name: string) => {
      let i = cache.get(name);
      if (i === undefined) {
        i = this.index(name);
        cache.set(name, i);
      }
      return i;
    };
    for (let i = 0; i < pos.count; i++) {
      const [a, b, w] = weights(p.fromBufferAttribute(pos as BufferAttribute, i));
      index[i * 4] = idx(a);
      index[i * 4 + 1] = idx(b);
      weight[i * 4] = 1 - w;
      weight[i * 4 + 1] = w;
    }
    g.setAttribute("skinIndex", new BufferAttribute(index, 4));
    g.setAttribute("skinWeight", new BufferAttribute(weight, 4));
    this.parts.add(g, { color: options.color });
    return this;
  }

  build(): RigTemplate {
    return { geometry: this.parts.build(), bones: this.specs.map((b) => ({ ...b, at: b.at.clone() })) };
  }
}

/** Creates a posable copy of a rig: fresh bones, shared geometry and material. */
export function instantiateRig(template: RigTemplate, material: Material): RigInstance {
  const bones: Bone[] = template.bones.map((spec) => {
    const bone = new Bone();
    bone.name = spec.name;
    return bone;
  });
  const roots: Bone[] = [];
  template.bones.forEach((spec, i) => {
    const bone = bones[i]!;
    if (spec.parent < 0) {
      bone.position.copy(spec.at);
      roots.push(bone);
    } else {
      bone.position.copy(spec.at).sub(template.bones[spec.parent]!.at);
      bones[spec.parent]!.add(bone);
    }
  });
  const mesh = new SkinnedMesh(template.geometry, material);
  roots.forEach((r) => mesh.add(r));
  mesh.updateMatrixWorld(true);
  mesh.bind(new Skeleton(bones));
  // The character animates far from its bind pose; skip culling rather than track bounds.
  mesh.frustumCulled = false;
  const byName: Record<string, Bone> = {};
  for (const b of bones) byName[b.name] = b;
  return { mesh, bones: byName };
}
