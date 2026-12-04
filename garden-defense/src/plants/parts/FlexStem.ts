import {
  BufferAttribute,
  BufferGeometry,
  Bone,
  CatmullRomCurve3,
  Color,
  type ColorRepresentation,
  type Material,
  Skeleton,
  SkinnedMesh,
  Vector3,
} from "three";
import { PartBuilder } from "../../geometry/PartBuilder.ts";
import { smoothstep } from "../../utils/noise.ts";

export interface StemFrame {
  point: Vector3;
  tangent: Vector3;
  normal: Vector3;
  binormal: Vector3;
  radius: number;
}

export interface FlexStemOptions {
  /** Control points of the rest curve, base first. */
  points: readonly Vector3[];
  /** Radius along the stem (t = 0 base → 1 tip). */
  radius: (t: number) => number;
  /** Curve positions (t) of the joints. The first must be 0 and the last 1. */
  joints?: readonly number[];
  radialSegments?: number;
  tubularSegments?: number;
  colors: { base: ColorRepresentation; tip: ColorRepresentation; stripe: ColorRepresentation };
  material: Material;
  /**
   * Geometry built once is reused by every stem with the same key (only the
   * bones are per instance). Omit to always build fresh geometry.
   */
  cacheKey?: string;
  /**
   * Extra per-vertex float attributes (name → the value the tube itself gets),
   * e.g. `{ glow: 0 }` for a glowing material. Decorations must carry them too.
   */
  extraAttributes?: Readonly<Record<string, number>>;
  /**
   * Adds more parts that should bend with the stem (hairs, a leaf, a flower).
   * Use `skin(t, geometry)` to bind a part to the stem at curve position t.
   */
  decorate?: (ctx: StemDecorator) => void;
}

export interface StemDecorator {
  builder: PartBuilder;
  frameAt(t: number): StemFrame;
  /** Binds a part's vertices to the joints around curve position t. */
  skin(t: number, geometry: BufferGeometry): BufferGeometry;
}

/**
 * A soft, organic stem: a tapered tube skinned to a short chain of bones, so
 * bending it is a few rotations instead of rebuilding geometry. Anything
 * parented to `tip` (a fruit, a flower head) rides along with the bend.
 */
const geometryCache = new Map<string, BufferGeometry>();

export class FlexStem {
  readonly mesh: SkinnedMesh;
  readonly bones: readonly Bone[];
  readonly curve: CatmullRomCurve3;
  private readonly joints: readonly number[];
  private readonly radiusAt: (t: number) => number;

  constructor(o: FlexStemOptions) {
    this.curve = new CatmullRomCurve3([...o.points], false, "centripetal");
    this.joints = o.joints ?? [0, 0.34, 0.68, 1];
    this.radiusAt = o.radius;
    let geometry = o.cacheKey ? geometryCache.get(o.cacheKey) : undefined;
    if (!geometry) {
      const radial = o.radialSegments ?? 10;
      const tubular = o.tubularSegments ?? 28;
      const extra = o.extraAttributes ?? {};
      const builder = new PartBuilder({ keep: ["skinIndex", "skinWeight", ...Object.keys(extra)] });
      const tube = this.tube(radial, tubular, o.colors);
      for (const [name, value] of Object.entries(extra)) {
        tube.setAttribute(name, new BufferAttribute(new Float32Array(tube.attributes.position!.count).fill(value), 1));
      }
      builder.add(tube);
      o.decorate?.({
        builder,
        frameAt: (t) => this.frameAt(t),
        skin: (t, part) => this.bind(t, part),
      });
      geometry = builder.build();
      if (o.cacheKey) geometryCache.set(o.cacheKey, geometry);
    }

    // Bones at the joints, each relative to its parent.
    const bones: Bone[] = [];
    let previous = new Vector3();
    this.joints.forEach((t, i) => {
      const bone = new Bone();
      bone.name = `stem-${i}`;
      const p = this.curve.getPointAt(t);
      bone.position.copy(i === 0 ? p : p.clone().sub(previous));
      previous = p;
      if (i > 0) bones[i - 1]!.add(bone);
      bones.push(bone);
    });
    this.bones = bones;
    this.mesh = new SkinnedMesh(geometry, o.material);
    this.mesh.name = "stem";
    this.mesh.add(bones[0]!);
    this.mesh.updateMatrixWorld(true);
    this.mesh.bind(new Skeleton(bones));
    // Bones grow and bend at runtime; skip culling rather than track bounds.
    this.mesh.frustumCulled = false;
  }

  /** The last bone: attach the fruit or flower head here. */
  get tip(): Bone {
    return this.bones[this.bones.length - 1]!;
  }

  frameAt(t: number): StemFrame {
    const point = this.curve.getPointAt(t);
    const tangent = this.curve.getTangentAt(t).normalize();
    // A stable side vector: prefer the plant's Z axis, fall back to X.
    const side = Math.abs(tangent.z) < 0.9 ? new Vector3(0, 0, 1) : new Vector3(1, 0, 0);
    const normal = new Vector3().crossVectors(side, tangent).normalize();
    const binormal = new Vector3().crossVectors(tangent, normal).normalize();
    return { point, tangent, normal, binormal, radius: this.radiusAt(t) };
  }

  private skinWeights(t: number): [number, number, number] {
    const j = this.joints;
    for (let k = 0; k < j.length - 1; k++) {
      if (t <= j[k + 1]! || k === j.length - 2) {
        const w = Math.min(1, Math.max(0, (t - j[k]!) / (j[k + 1]! - j[k]!)));
        return [k, k + 1, w];
      }
    }
    return [0, 1, 0];
  }

  private bind(t: number, geometry: BufferGeometry): BufferGeometry {
    const [a, b, w] = this.skinWeights(t);
    const count = geometry.attributes.position!.count;
    const index = new Uint16Array(count * 4);
    const weight = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
      index[i * 4] = a;
      index[i * 4 + 1] = b;
      weight[i * 4] = 1 - w;
      weight[i * 4 + 1] = w;
    }
    geometry.setAttribute("skinIndex", new BufferAttribute(index, 4));
    geometry.setAttribute("skinWeight", new BufferAttribute(weight, 4));
    return geometry;
  }

  private tube(radial: number, tubular: number, colors: FlexStemOptions["colors"]): BufferGeometry {
    const cols = radial + 1;
    const rows = tubular + 1;
    const positions = new Float32Array(rows * cols * 3);
    const normals = new Float32Array(rows * cols * 3);
    const color = new Float32Array(rows * cols * 3);
    const skinIndex = new Uint16Array(rows * cols * 4);
    const skinWeight = new Float32Array(rows * cols * 4);
    const base = new Color(colors.base);
    const tip = new Color(colors.tip);
    const stripe = new Color(colors.stripe);
    const c = new Color();
    for (let i = 0; i < rows; i++) {
      const t = i / tubular;
      const f = this.frameAt(t);
      const [a, b, w] = this.skinWeights(t);
      for (let j = 0; j < cols; j++) {
        const angle = (j / radial) * Math.PI * 2;
        const nx = f.normal.x * Math.cos(angle) + f.binormal.x * Math.sin(angle);
        const ny = f.normal.y * Math.cos(angle) + f.binormal.y * Math.sin(angle);
        const nz = f.normal.z * Math.cos(angle) + f.binormal.z * Math.sin(angle);
        const k = i * cols + j;
        positions.set([f.point.x + nx * f.radius, f.point.y + ny * f.radius, f.point.z + nz * f.radius], k * 3);
        normals.set([nx, ny, nz], k * 3);
        c.copy(base).lerp(tip, smoothstep(0, 1, t));
        c.lerp(stripe, smoothstep(0.6, 0.95, Math.cos(angle * 4)) * 0.4);
        color.set([c.r, c.g, c.b], k * 3);
        skinIndex.set([a, b, 0, 0], k * 4);
        skinWeight.set([1 - w, w, 0, 0], k * 4);
      }
    }
    const index: number[] = [];
    for (let i = 0; i < tubular; i++) {
      for (let j = 0; j < radial; j++) {
        const a = i * cols + j;
        const b = a + cols;
        // Counter-clockwise seen from outside (the frames are right-handed: tangent × normal = binormal).
        index.push(a, a + 1, b, b, a + 1, b + 1);
      }
    }
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(positions, 3));
    g.setAttribute("normal", new BufferAttribute(normals, 3));
    g.setAttribute("color", new BufferAttribute(color, 3));
    g.setAttribute("skinIndex", new BufferAttribute(skinIndex, 4));
    g.setAttribute("skinWeight", new BufferAttribute(skinWeight, 4));
    g.setIndex(index);
    return g;
  }
}
