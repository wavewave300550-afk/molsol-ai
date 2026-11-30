import {
  Box3,
  BufferAttribute,
  type BufferGeometry,
  Color,
  FrontSide,
  type Material,
  Matrix4,
  Mesh,
  MeshToonMaterial,
  type Object3D,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { cartoon } from "./materials.ts";

/** Set on an object (or an ancestor) to keep it out of static batching, e.g. because it animates. */
export const DYNAMIC_FLAG = "dynamic";

export function markDynamic(object: Object3D): void {
  object.userData[DYNAMIC_FLAG] = true;
}

/**
 * Makes an object (and everything under it) sway in the wind once baked.
 * `amplitude` is the sideways movement, in world units, at the object's top.
 * It fades to zero at the object's bottom (raised by `baseOffset`), so stems
 * and trunks stay planted.
 */
export function setSway(object: Object3D, amplitude: number, baseOffset = 0): void {
  object.userData.sway = amplitude;
  object.userData.swayBase = baseOffset;
}

export interface BakeResult {
  /** Meshes folded into batches. */
  folded: number;
  /** Draw calls the batches cost. */
  batches: number;
}

interface ColorPart {
  geometry: BufferGeometry;
}

/**
 * Collapses static scenery into as few draw calls as possible:
 *
 * - Plain-coloured cartoon meshes become one vertex-coloured mesh per shadow
 *   setting. A per-vertex `sway` attribute keeps foliage moving in the wind
 *   (on the GPU), so even trees and bushes can be merged.
 * - Textured meshes are merged per material.
 * - Instanced meshes and anything marked dynamic are left untouched.
 */
export function bakeStatic(root: Object3D): BakeResult {
  root.updateMatrixWorld(true);
  const inverseRoot = new Matrix4().copy(root.matrixWorld).invert();
  const colored = new Map<string, { castShadow: boolean; receiveShadow: boolean; parts: ColorPart[] }>();
  const textured = new Map<string, { material: Material; meshes: Mesh[] }>();
  const consumed: Mesh[] = [];
  const local = new Matrix4();

  const visit = (node: Object3D, dynamic: boolean, sway: number, swayBase: number, swayTop: number) => {
    const isDynamic = dynamic || node.userData[DYNAMIC_FLAG] === true;
    const ownSway = typeof node.userData.sway === "number";
    const amp = ownSway ? node.userData.sway : sway;
    // The whole swaying object bends as one, so measure it once: still at its
    // bottom (plus an optional offset), full amplitude at its top.
    const box = ownSway ? new Box3().setFromObject(node).applyMatrix4(inverseRoot) : null;
    const base = box ? box.min.y + (node.userData.swayBase ?? 0) : swayBase;
    const top = box ? box.max.y : swayTop;
    if (!isDynamic && node instanceof Mesh && node.constructor === Mesh && !Array.isArray(node.material)) {
      const material = node.material as Material;
      local.multiplyMatrices(inverseRoot, node.matrixWorld);
      if (isPlainCartoon(material)) {
        const key = `${node.castShadow ? 1 : 0}${node.receiveShadow ? 1 : 0}`;
        let group = colored.get(key);
        if (!group) {
          group = { castShadow: node.castShadow, receiveShadow: node.receiveShadow, parts: [] };
          colored.set(key, group);
        }
        group.parts.push({ geometry: toColoredPart(node, material as MeshToonMaterial, local, amp, base, top) });
        consumed.push(node);
      } else {
        const geometry = node.geometry as BufferGeometry;
        const key = [
          material.uuid,
          node.castShadow ? 1 : 0,
          node.receiveShadow ? 1 : 0,
          geometry.index ? "i" : "n",
          Object.keys(geometry.attributes).sort().join(","),
        ].join("|");
        let group = textured.get(key);
        if (!group) {
          group = { material, meshes: [] };
          textured.set(key, group);
        }
        group.meshes.push(node);
      }
    }
    for (const child of node.children) visit(child, isDynamic, amp, base, top);
  };
  visit(root, false, 0, 0, 0);

  let folded = 0;
  let batches = 0;

  // One vertex-coloured, wind-enabled batch per shadow combination.
  const material = cartoon({ vertexColors: true, wind: "attribute" });
  for (const group of colored.values()) {
    const merged = mergeGeometries(group.parts.map((p) => p.geometry), false);
    group.parts.forEach((p) => p.geometry.dispose());
    if (!merged) continue;
    merged.computeBoundingSphere();
    const batch = new Mesh(merged, material);
    batch.name = `scenery-batch-${group.castShadow ? "cast" : "flat"}`;
    batch.castShadow = group.castShadow;
    batch.receiveShadow = group.receiveShadow;
    root.add(batch);
    batches++;
  }
  folded += consumed.length;
  for (const mesh of consumed) mesh.removeFromParent();

  // Textured parts: merge per material.
  for (const { material: mat, meshes } of textured.values()) {
    if (meshes.length < 2) continue;
    const geometries = meshes.map((mesh) => {
      const g = mesh.geometry.clone();
      g.applyMatrix4(local.multiplyMatrices(inverseRoot, mesh.matrixWorld));
      return g;
    });
    const merged = mergeGeometries(geometries, false);
    geometries.forEach((g) => g.dispose());
    if (!merged) continue;
    const batch = new Mesh(merged, mat);
    batch.name = `static-batch-${meshes[0]!.name || "mesh"}`;
    batch.castShadow = meshes[0]!.castShadow;
    batch.receiveShadow = meshes[0]!.receiveShadow;
    for (const mesh of meshes) mesh.removeFromParent();
    root.add(batch);
    folded += meshes.length;
    batches++;
  }
  pruneEmptyGroups(root);
  return { folded, batches };
}

function isPlainCartoon(material: Material): boolean {
  return (
    material instanceof MeshToonMaterial &&
    !material.map &&
    !material.transparent &&
    material.side === FrontSide &&
    !("WIND_INSTANCED" in (material.defines ?? {}))
  );
}

const _c = new Color();

/** Bakes transform, material colour and sway weight into a standalone geometry. */
function toColoredPart(
  mesh: Mesh,
  material: MeshToonMaterial,
  matrix: Matrix4,
  amp: number,
  baseY: number,
  topY: number,
): BufferGeometry {
  const source = mesh.geometry as BufferGeometry;
  const g = source.clone();
  for (const name of Object.keys(g.attributes)) {
    if (name !== "position" && name !== "normal" && name !== "color") g.deleteAttribute(name);
  }
  if (!g.attributes.normal) g.computeVertexNormals();
  g.applyMatrix4(matrix);
  const count = g.attributes.position!.count;

  // Colour = material colour × (vertex colour if the material used them).
  const tint = material.color;
  const existing = material.vertexColors ? (g.attributes.color as BufferAttribute | undefined) : undefined;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    if (existing) _c.setRGB(existing.getX(i), existing.getY(i), existing.getZ(i));
    else _c.setRGB(1, 1, 1);
    colors[i * 3] = _c.r * tint.r;
    colors[i * 3 + 1] = _c.g * tint.g;
    colors[i * 3 + 2] = _c.b * tint.b;
  }
  g.setAttribute("color", new BufferAttribute(colors, 3));

  // Sway weight: zero at the base, `amp` at the top of the swaying object.
  const sway = new Float32Array(count);
  if (amp > 0) {
    const span = Math.max(0.05, topY - baseY);
    const pos = g.attributes.position as BufferAttribute;
    for (let i = 0; i < count; i++) {
      const t = Math.min(1, Math.max(0, (pos.getY(i) - baseY) / span));
      sway[i] = amp * t * t;
    }
  }
  g.setAttribute("sway", new BufferAttribute(sway, 1));

  if (!g.index) {
    const index = new (count > 65535 ? Uint32Array : Uint16Array)(count);
    for (let i = 0; i < count; i++) index[i] = i;
    g.setIndex(new BufferAttribute(index, 1));
  }
  return g;
}

function pruneEmptyGroups(node: Object3D): void {
  for (const child of [...node.children]) {
    pruneEmptyGroups(child);
    if (child.type === "Group" && child.children.length === 0 && !child.userData[DYNAMIC_FLAG]) {
      child.removeFromParent();
    }
  }
}
