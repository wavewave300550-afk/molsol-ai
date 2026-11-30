import {
  BufferAttribute,
  type BufferGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  Quaternion,
  SphereGeometry,
  Vector3,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { fuseIntoVertexColors } from "../../render/bakeStatic.ts";
import { toon } from "../../render/materials.ts";
import { PALETTE } from "../../theme/palette.ts";
import type { Random } from "../../utils/random.ts";
import { geo, part } from "./common.ts";

/** Paints a whole geometry one colour through a vertex colour attribute. */
function tint(geometry: BufferGeometry, color: number): BufferGeometry {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  const c = new Color(color);
  const count = g.attributes.position!.count;
  const data = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) data.set([c.r, c.g, c.b], i * 3);
  g.setAttribute("color", new BufferAttribute(data, 3));
  return g;
}

const flowerGeometries = new Map<number, BufferGeometry>();

/**
 * Single-mesh flower (stem, leaf, five petals, centre) merged with vertex
 * colours, so a whole meadow of flowers stays cheap to draw.
 */
function flowerGeometry(petalColor: number): BufferGeometry {
  const cached = flowerGeometries.get(petalColor);
  if (cached) return cached;
  const parts: BufferGeometry[] = [];
  const stem = new CylinderGeometry(0.035, 0.045, 0.5, 6);
  stem.translate(0, 0.25, 0);
  parts.push(tint(stem, PALETTE.stem));
  const leaf = new SphereGeometry(0.12, 8, 6);
  leaf.scale(1, 0.3, 0.55);
  leaf.rotateZ(0.5);
  leaf.translate(0.1, 0.18, 0);
  parts.push(tint(leaf, PALETTE.leafLight));
  for (let i = 0; i < 5; i++) {
    const petal = new SphereGeometry(0.11, 8, 6);
    petal.scale(1, 0.35, 0.7);
    const a = (i / 5) * Math.PI * 2;
    petal.translate(Math.cos(a) * 0.11, 0, Math.sin(a) * 0.11);
    petal.rotateY(0);
    petal.translate(0, 0.52, 0);
    parts.push(tint(petal, petalColor));
  }
  const center = new SphereGeometry(0.075, 10, 8);
  center.scale(1, 0.7, 1);
  center.translate(0, 0.55, 0);
  parts.push(tint(center, PALETTE.flowerCenter));
  const merged = mergeGeometries(parts)!;
  flowerGeometries.set(petalColor, merged);
  return merged;
}

export function createFlower(rng: Random, petalColor = rng.pick(PALETTE.petals), scale = 1): Mesh {
  const mesh = new Mesh(flowerGeometry(petalColor), toon(0xffffff, { vertexColors: true }));
  mesh.scale.setScalar(scale * rng.range(0.85, 1.15));
  mesh.rotation.y = rng.range(0, Math.PI * 2);
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  mesh.name = "flower";
  return mesh;
}

/** A small cluster of flowers in one or two colours. */
export function createFlowerPatch(rng: Random, count = 7, radius = 0.8): Group {
  const patch = new Group();
  patch.name = "flower-patch";
  const colors = [rng.pick(PALETTE.petals), rng.pick(PALETTE.petals)];
  for (let i = 0; i < count; i++) {
    const a = rng.range(0, Math.PI * 2);
    const r = Math.sqrt(rng.next()) * radius;
    const flower = createFlower(rng, rng.pick(colors), rng.range(0.85, 1.25));
    flower.position.set(Math.cos(a) * r, 0, Math.sin(a) * r);
    patch.add(flower);
  }
  return patch;
}

/** Round, puffy bush built from a few overlapping spheres. */
export function createBush(rng: Random, size = 1): Group {
  const g = geo();
  const bush = new Group();
  bush.name = "bush";
  const blobs = rng.int(3, 5);
  for (let i = 0; i < blobs; i++) {
    const r = size * rng.range(0.42, 0.62) * (i === 0 ? 1.15 : 1);
    const a = (i / blobs) * Math.PI * 2 + rng.range(-0.4, 0.4);
    const d = i === 0 ? 0 : size * rng.range(0.32, 0.5);
    const color = rng.pick([PALETTE.leaf, PALETTE.leafLight, PALETTE.leaf, PALETTE.leafDark]);
    const blob = part(g.sphere, color);
    blob.scale.set(r, r * 0.88, r);
    blob.position.set(Math.cos(a) * d, r * 0.78, Math.sin(a) * d);
    bush.add(blob);
  }
  // A few berry-coloured dots so bushes are not just green blobs.
  if (rng.chance(0.5)) {
    const berry = rng.pick([0xff6b8a, 0xffd93b, 0xffffff]);
    for (let i = 0; i < 4; i++) {
      const dot = part(g.sphereLow, berry, { castShadow: false });
      const a = rng.range(0, Math.PI * 2);
      dot.scale.setScalar(size * 0.07);
      dot.position.set(Math.cos(a) * size * 0.45, size * rng.range(0.5, 0.95), Math.sin(a) * size * 0.45);
      bush.add(dot);
    }
  }
  return bush;
}

const foliageMaterial = () => toon(0xffffff, { vertexColors: true });

export interface TreeParts {
  readonly root: Group;
  /** The leafy part, exposed so ambient motion can sway it. */
  readonly crown: Group;
}

/** Lollipop-style deciduous tree with a cloud of round leaves. */
export function createTree(rng: Random, size = 1): TreeParts {
  const g = geo();
  const root = new Group();
  root.name = "tree";
  const trunkHeight = size * rng.range(1.5, 2.0);
  const trunk = part(g.trunk, PALETTE.trunk);
  trunk.scale.set(size * 0.28, trunkHeight, size * 0.28);
  trunk.position.y = trunkHeight / 2;
  root.add(trunk);

  const crown = new Group();
  crown.position.y = trunkHeight;
  const main = size * rng.range(1.25, 1.5);
  const tones = [PALETTE.leaf, PALETTE.leafLight, PALETTE.leafDark];
  const core = part(g.sphere, rng.pick(tones));
  core.scale.setScalar(main);
  core.position.y = main * 0.85;
  crown.add(core);
  const puffs = rng.int(3, 4);
  for (let i = 0; i < puffs; i++) {
    const a = (i / puffs) * Math.PI * 2 + rng.range(0, 1);
    const r = main * rng.range(0.55, 0.72);
    const puff = part(g.sphere, rng.pick(tones));
    puff.scale.setScalar(r);
    puff.position.set(Math.cos(a) * main * 0.7, main * rng.range(0.55, 1.15), Math.sin(a) * main * 0.6);
    crown.add(puff);
  }
  fuseIntoVertexColors(crown, foliageMaterial);
  root.add(crown);
  return { root, crown };
}

/** Stacked-cone pine, used on the wilder enemy side of the map. */
export function createPine(rng: Random, size = 1): TreeParts {
  const g = geo();
  const root = new Group();
  root.name = "pine";
  const trunk = part(g.trunk, PALETTE.trunk);
  trunk.scale.set(size * 0.24, size * 1.0, size * 0.24);
  trunk.position.y = size * 0.5;
  root.add(trunk);
  const crown = new Group();
  crown.position.y = size * 0.8;
  const tiers = 3;
  for (let i = 0; i < tiers; i++) {
    const w = size * (1.35 - i * 0.3);
    const h = size * (1.5 - i * 0.18) * rng.range(0.92, 1.08);
    const cone = part(g.cone, i % 2 === 0 ? PALETTE.pine : PALETTE.pineDark);
    cone.scale.set(w, h, w);
    cone.position.y = i * size * 0.85 + h / 2;
    crown.add(cone);
  }
  fuseIntoVertexColors(crown, foliageMaterial);
  root.add(crown);
  return { root, crown };
}

let tuftGeometry: BufferGeometry | null = null;

/** Three thin blades merged into one geometry. */
function tuft(): BufferGeometry {
  if (tuftGeometry) return tuftGeometry;
  const blades: BufferGeometry[] = [];
  for (let i = 0; i < 3; i++) {
    const blade = new ConeGeometry(0.06, 0.42, 4);
    blade.translate(0, 0.21, 0);
    blade.rotateZ((i - 1) * 0.35);
    blade.rotateY(i * 2.1);
    blade.translate((i - 1) * 0.06, 0, 0);
    blades.push(blade.toNonIndexed());
  }
  tuftGeometry = mergeGeometries(blades)!;
  tuftGeometry.computeVertexNormals();
  return tuftGeometry;
}

/** Instanced grass tufts at the given ground positions (one draw call). */
export function createGrassTufts(
  rng: Random,
  positions: readonly { x: number; z: number; scale?: number; color?: number }[],
): InstancedMesh {
  const mesh = new InstancedMesh(tuft(), toon(0xffffff), positions.length);
  mesh.name = "grass-tufts";
  mesh.receiveShadow = true;
  const m = new Matrix4();
  const q = new Quaternion();
  const s = new Vector3();
  const p = new Vector3();
  const up = new Vector3(0, 1, 0);
  const c = new Color();
  positions.forEach((pos, i) => {
    const k = (pos.scale ?? 1) * rng.range(0.75, 1.3);
    p.set(pos.x, 0, pos.z);
    q.setFromAxisAngle(up, rng.range(0, Math.PI * 2));
    s.set(k, k * rng.range(0.85, 1.25), k);
    mesh.setMatrixAt(i, m.compose(p, q, s));
    mesh.setColorAt(i, c.set(pos.color ?? PALETTE.grassTuft).offsetHSL(0, 0, rng.range(-0.04, 0.04)));
  });
  return mesh;
}
