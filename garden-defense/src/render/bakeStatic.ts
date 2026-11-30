import { BufferAttribute, type BufferGeometry, type Color, type Material, Matrix4, Mesh, type Object3D } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/** Set on an object (or an ancestor) to keep it out of static batching, e.g. because it animates. */
export const DYNAMIC_FLAG = "dynamic";

export function markDynamic(object: Object3D): void {
  object.userData[DYNAMIC_FLAG] = true;
}

/**
 * Merges every non-animated plain mesh under `root` that shares a material
 * (and shadow flags) into one mesh, baking in world transforms. Scenery built
 * from dozens of small parts then costs a handful of draw calls instead of
 * hundreds. Instanced meshes and anything marked dynamic are left untouched.
 *
 * Returns the number of meshes that were folded into batches.
 */
export function bakeStatic(root: Object3D): number {
  root.updateMatrixWorld(true);
  const inverseRoot = new Matrix4().copy(root.matrixWorld).invert();
  const groups = new Map<string, { material: Material; meshes: Mesh[] }>();

  const visit = (node: Object3D, dynamic: boolean) => {
    const isDynamic = dynamic || node.userData[DYNAMIC_FLAG] === true;
    if (!isDynamic && node instanceof Mesh && !Array.isArray(node.material) && node.constructor === Mesh) {
      const geometry = node.geometry as BufferGeometry;
      const key = [
        node.material.uuid,
        node.castShadow ? 1 : 0,
        node.receiveShadow ? 1 : 0,
        geometry.index ? "i" : "n",
        Object.keys(geometry.attributes).sort().join(","),
      ].join("|");
      let group = groups.get(key);
      if (!group) {
        group = { material: node.material, meshes: [] };
        groups.set(key, group);
      }
      group.meshes.push(node);
    }
    for (const child of node.children) visit(child, isDynamic);
  };
  visit(root, false);

  let folded = 0;
  const matrix = new Matrix4();
  for (const { material, meshes } of groups.values()) {
    if (meshes.length < 2) continue;
    const geometries = meshes.map((mesh) => {
      matrix.multiplyMatrices(inverseRoot, mesh.matrixWorld);
      const g = mesh.geometry.clone();
      g.applyMatrix4(matrix);
      // Negative scales flip winding; RoundedBox and friends never use them here.
      return g;
    });
    const merged = mergeGeometries(geometries, false);
    geometries.forEach((g) => g.dispose());
    if (!merged) continue;
    const batch = new Mesh(merged, material);
    batch.name = `static-batch-${meshes[0]!.name || "mesh"}`;
    batch.castShadow = meshes[0]!.castShadow;
    batch.receiveShadow = meshes[0]!.receiveShadow;
    for (const mesh of meshes) mesh.removeFromParent();
    root.add(batch);
    folded += meshes.length;
  }
  pruneEmptyGroups(root);
  return folded;
}

function pruneEmptyGroups(node: Object3D): void {
  for (const child of [...node.children]) {
    pruneEmptyGroups(child);
    if (child.type === "Group" && child.children.length === 0 && !child.userData[DYNAMIC_FLAG]) {
      child.removeFromParent();
    }
  }
}

/**
 * Collapses all meshes under `group` into a single child mesh, turning each
 * part's material colour into vertex colours. Use it for small animated props
 * (a tree crown that sways as one piece) so they cost one draw call, not five.
 */
export function fuseIntoVertexColors(group: Object3D, makeMaterial: () => Material): Mesh | null {
  group.updateMatrixWorld(true);
  const inverse = new Matrix4().copy(group.matrixWorld).invert();
  const parts: BufferGeometry[] = [];
  let castShadow = false;
  let receiveShadow = false;
  const meshes: Mesh[] = [];
  group.traverse((node) => {
    if (!(node instanceof Mesh) || Array.isArray(node.material)) return;
    const color = (node.material as Material & { color?: Color }).color;
    const g = (node.geometry.index ? node.geometry.toNonIndexed() : node.geometry.clone()) as BufferGeometry;
    g.applyMatrix4(new Matrix4().multiplyMatrices(inverse, node.matrixWorld));
    const count = g.attributes.position!.count;
    const data = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) data.set([color?.r ?? 1, color?.g ?? 1, color?.b ?? 1], i * 3);
    g.setAttribute("color", new BufferAttribute(data, 3));
    for (const name of Object.keys(g.attributes)) {
      if (name !== "position" && name !== "normal" && name !== "color") g.deleteAttribute(name);
    }
    parts.push(g);
    castShadow ||= node.castShadow;
    receiveShadow ||= node.receiveShadow;
    meshes.push(node);
  });
  if (parts.length === 0) return null;
  const merged = mergeGeometries(parts, false);
  parts.forEach((g) => g.dispose());
  if (!merged) return null;
  for (const mesh of meshes) mesh.removeFromParent();
  const fused = new Mesh(merged, makeMaterial());
  fused.castShadow = castShadow;
  fused.receiveShadow = receiveShadow;
  group.add(fused);
  return fused;
}
