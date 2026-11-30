import {
  CanvasTexture,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  PlaneGeometry,
  Quaternion,
  SRGBColorSpace,
  Vector3,
} from "three";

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

  build(color = 0x1d4a1c, opacity = 0.3): InstancedMesh {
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
      p.set(b.x, 0.018, b.z);
      s.set(b.radiusX, 1, b.radiusZ);
      mesh.setMatrixAt(i, m.compose(p, q, s));
    });
    return mesh;
  }
}

function radialTexture(): CanvasTexture {
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.45, "rgba(255,255,255,0.75)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}
