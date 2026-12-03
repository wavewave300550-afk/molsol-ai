import { MathUtils, type PerspectiveCamera, Vector3 } from "three";

const _dir = new Vector3();
const _forward = new Vector3();

/** A screen-space box in client (CSS) pixels. */
export interface ClientRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * The world point that appears at the centre of `rect` (e.g. a HUD icon),
 * `depth` units in front of the camera, plus the world height that covers
 * `rect.height` pixels there. 3D things can fly "into" a DOM element this way.
 */
export function worldBehindScreenRect(
  camera: PerspectiveCamera,
  viewport: ClientRect,
  rect: ClientRect,
  depth: number,
): { position: Vector3; size: number } | null {
  if (viewport.width <= 0 || viewport.height <= 0) return null;
  const x = ((rect.left + rect.width / 2 - viewport.left) / viewport.width) * 2 - 1;
  const y = -(((rect.top + rect.height / 2 - viewport.top) / viewport.height) * 2 - 1);
  camera.updateMatrixWorld();
  _dir.set(x, y, 0.5).unproject(camera).sub(camera.position).normalize();
  camera.getWorldDirection(_forward);
  const along = depth / Math.max(0.05, _dir.dot(_forward));
  const position = camera.position.clone().addScaledVector(_dir, along);
  const worldPerPixel = (2 * depth * Math.tan(MathUtils.degToRad(camera.fov / 2))) / viewport.height;
  return { position, size: rect.height * worldPerPixel };
}
