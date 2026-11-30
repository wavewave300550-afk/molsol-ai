import {
  type BufferGeometry,
  CylinderGeometry,
  Group,
  IcosahedronGeometry,
  Matrix4,
  Mesh,
  Shape,
  ShapeGeometry,
  SphereGeometry,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { lathe, paintSolid } from "../../geometry/organic.ts";
import { setSway } from "../../render/bakeStatic.ts";
import { PALETTE } from "../../theme/palette.ts";
import type { Random } from "../../utils/random.ts";
import { painted } from "./common.ts";

export type FlowerKind = "daisy" | "cosmos" | "tulip" | "allium" | "lavender";

export const FLOWER_KINDS: readonly FlowerKind[] = ["daisy", "cosmos", "tulip", "allium", "lavender"];

/** Normalises parts (non-indexed, no UVs) so they can be merged into one mesh. */
function combine(parts: BufferGeometry[]): BufferGeometry {
  const ready = parts.map((p) => {
    const g = p.index ? p.toNonIndexed() : p;
    if (g.attributes.uv) g.deleteAttribute("uv");
    if (!g.attributes.normal) g.computeVertexNormals();
    return g;
  });
  const merged = mergeGeometries(ready, false);
  if (!merged) throw new Error("Could not merge flower parts");
  merged.computeBoundingSphere();
  return merged;
}

/** A lobed, slightly cupped petal disc facing up. */
function petalDisc(lobes: number, inner: number, outer: number, cup = 0.5): BufferGeometry {
  const shape = new Shape();
  const steps = lobes * 10;
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    const lobe = Math.pow(Math.abs(Math.cos((lobes * a) / 2)), 0.7);
    const r = inner + (outer - inner) * lobe;
    if (i === 0) shape.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else shape.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  const g = new ShapeGeometry(shape, 1);
  g.rotateX(-Math.PI / 2);
  const pos = g.attributes.position!;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    pos.setY(i, ((x * x + z * z) / (outer * outer)) * outer * cup);
  }
  g.computeVertexNormals();
  return g;
}

function stemAndLeaves(height: number, leafLength = 0.12): BufferGeometry[] {
  const stem = new CylinderGeometry(0.024, 0.034, height, 5);
  stem.translate(0, height / 2, 0);
  const parts = [paintSolid(stem, PALETTE.stem)];
  for (const [side, y] of [
    [1, height * 0.25],
    [-1, height * 0.42],
  ] as const) {
    const leaf = new SphereGeometry(1, 7, 5);
    leaf.scale(leafLength, leafLength * 0.22, leafLength * 0.45);
    leaf.rotateZ(side * 0.55);
    leaf.translate(side * leafLength * 0.8, y, 0);
    parts.push(paintSolid(leaf, PALETTE.leaf));
  }
  return parts;
}

/** Tilts the flower head towards the camera so it reads from above. */
const headPose = (height: number) => new Matrix4().makeRotationX(0.4).setPosition(0, height, 0);

const cache = new Map<string, BufferGeometry>();

export function flowerGeometry(kind: FlowerKind, color: number): BufferGeometry {
  const key = `${kind}|${color}`;
  const cached = cache.get(key);
  if (cached) return cached;
  let parts: BufferGeometry[];
  switch (kind) {
    case "daisy": {
      const h = 0.5;
      const head = paintSolid(petalDisc(11, 0.07, 0.17, 0.35), color);
      const eye = new SphereGeometry(0.06, 9, 6);
      eye.scale(1, 0.6, 1);
      eye.translate(0, 0.03, 0);
      const pose = headPose(h);
      parts = [...stemAndLeaves(h), head.applyMatrix4(pose), paintSolid(eye, PALETTE.flowerCenter).applyMatrix4(pose)];
      break;
    }
    case "cosmos": {
      const h = 0.58;
      const head = paintSolid(petalDisc(6, 0.05, 0.2, 0.45), color);
      const eye = new SphereGeometry(0.05, 8, 6);
      eye.scale(1, 0.7, 1);
      eye.translate(0, 0.035, 0);
      const pose = headPose(h);
      parts = [...stemAndLeaves(h), head.applyMatrix4(pose), paintSolid(eye, 0xffd23f).applyMatrix4(pose)];
      break;
    }
    case "tulip": {
      const h = 0.46;
      const cup = lathe(
        [
          [0.0, 0.0],
          [0.07, 0.012],
          [0.115, 0.06],
          [0.125, 0.13],
          [0.105, 0.2],
          [0.09, 0.215],
        ],
        11,
      );
      // Scallop the rim into three petal tips.
      const pos = cup.attributes.position!;
      for (let i = 0; i < pos.count; i++) {
        const y = pos.getY(i);
        if (y > 0.15) {
          const a = Math.atan2(pos.getZ(i), pos.getX(i));
          pos.setY(i, y + Math.max(0, Math.cos(a * 3)) * 0.04);
        }
      }
      cup.computeVertexNormals();
      cup.translate(0, h - 0.02, 0);
      const stem = new CylinderGeometry(0.026, 0.034, h, 5);
      stem.translate(0, h / 2, 0);
      const leafParts: BufferGeometry[] = [];
      for (const side of [1, -1]) {
        const leaf = new SphereGeometry(1, 7, 5);
        leaf.scale(0.06, 0.26, 0.03);
        leaf.rotateZ(side * 0.3);
        leaf.translate(side * 0.07, 0.2, 0);
        leafParts.push(paintSolid(leaf, PALETTE.leaf));
      }
      parts = [paintSolid(stem, PALETTE.stem), ...leafParts, paintSolid(cup, color)];
      break;
    }
    case "allium": {
      const h = 0.72;
      const ball = new IcosahedronGeometry(0.13, 1);
      ball.translate(0, h, 0);
      parts = [...stemAndLeaves(h, 0.14), paintSolid(ball, color)];
      break;
    }
    case "lavender": {
      const h = 0.42;
      const spikes: BufferGeometry[] = [];
      for (let i = 0; i < 5; i++) {
        const bud = new SphereGeometry(0.05 - i * 0.004, 7, 5);
        bud.scale(1, 1.4, 1);
        bud.translate(0, h + i * 0.065, 0);
        spikes.push(paintSolid(bud, color));
      }
      parts = [...stemAndLeaves(h, 0.1), ...spikes];
      break;
    }
  }
  const merged = combine(parts);
  cache.set(key, merged);
  return merged;
}

const KIND_COLORS: Record<FlowerKind, readonly number[]> = {
  daisy: [0xffffff, 0xffffff, 0xfff3a6],
  cosmos: [0xff7eb6, 0xff9fcb, 0xffffff, 0xff6b6b],
  tulip: [0xff5f6d, 0xffd23f, 0xff8fb8, 0xffa25a],
  allium: [0xb98cff, 0xa97cf0],
  lavender: [0x9a7dff, 0xb79cff],
};

/** One flower that sways in the wind once baked. */
export function createFlower(rng: Random, kind: FlowerKind = rng.pick(FLOWER_KINDS), scale = 1): Mesh {
  const color = rng.pick(KIND_COLORS[kind]);
  const mesh = new Mesh(flowerGeometry(kind, color), painted());
  mesh.scale.setScalar(scale * rng.range(0.85, 1.15));
  mesh.rotation.y = rng.range(-0.4, 0.4);
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  mesh.name = `flower-${kind}`;
  setSway(mesh, 0.06 * scale);
  return mesh;
}

/** A natural-looking clump of one or two flower kinds. */
export function createFlowerClump(rng: Random, count = 7, radius = 0.7, kinds?: readonly FlowerKind[]): Group {
  const clump = new Group();
  clump.name = "flower-clump";
  const mix = kinds ?? [rng.pick(FLOWER_KINDS), rng.pick(FLOWER_KINDS)];
  for (let i = 0; i < count; i++) {
    const a = rng.range(0, Math.PI * 2);
    const r = Math.sqrt(rng.next()) * radius;
    const flower = createFlower(rng, rng.pick(mix), rng.range(0.9, 1.25));
    flower.position.set(Math.cos(a) * r, 0, Math.sin(a) * r);
    clump.add(flower);
  }
  return clump;
}
