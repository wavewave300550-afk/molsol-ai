import { InstancedMesh, Matrix4, MeshBasicMaterial, PlaneGeometry, Quaternion, Vector3 } from "three";
import { radialTexture } from "../render/textures.ts";

interface Blob {
  x: number;
  z: number;
  radiusX: number;
  radiusZ: number;
}

/**
 * Soft round contact shadows under props. The sun's shadow map gives the
 * directional shadows; these blobs add the cartoon "grounded" look right under
 * each object. All blobs share one instanced draw call.
 */
export class BlobShadows {
  private readonly blobs: Blob[] = [];

  add(x: number, z: number, radius: number, stretchZ = 1): void {
    this.blobs.push({ x, z, radiusX: radius, radiusZ: radius * stretchZ });
  }

  build(color = 0x1d4a1c, opacity = 0.26): InstancedMesh {
    const geometry = new PlaneGeometry(2, 2);
    geometry.rotateX(-Math.PI / 2);
    const material = new MeshBasicMaterial({
      color,
      map: radialTexture(),
      transparent: true,
      opacity,
      depthWrite: false,
      fog: false,
    });
    const mesh = new InstancedMesh(geometry, material, Math.max(1, this.blobs.length));
    mesh.name = "blob-shadows";
    mesh.count = this.blobs.length;
    mesh.renderOrder = -1;
    const m = new Matrix4();
    const q = new Quaternion();
    const p = new Vector3();
    const s = new Vector3();
    this.blobs.forEach((b, i) => {
      p.set(b.x, 0.07, b.z);
      s.set(b.radiusX, 1, b.radiusZ);
      mesh.setMatrixAt(i, m.compose(p, q, s));
    });
    mesh.computeBoundingSphere();
    return mesh;
  }
}
