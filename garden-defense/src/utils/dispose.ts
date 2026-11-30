import { type Material, type Object3D, Mesh } from "three";

/** Frees GPU memory for every geometry and material under `root`. */
export function disposeObject(root: Object3D): void {
  const materials = new Set<Material>();
  root.traverse((node) => {
    if (node instanceof Mesh) {
      node.geometry.dispose();
      const list: Material[] = Array.isArray(node.material) ? node.material : [node.material];
      list.forEach((m) => materials.add(m));
    }
  });
  materials.forEach((m) => m.dispose());
}
