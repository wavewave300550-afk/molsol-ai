import {
  DirectionalLight,
  HemisphereLight,
  NeutralToneMapping,
  type Object3D,
  PerspectiveCamera,
  Scene,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
} from "three";
import { RENDER_CONFIG } from "../config.ts";
import { PALETTE } from "../theme/palette.ts";

export interface PortraitFraming {
  /** Camera position and look-at target in the object's space. */
  camera: Vector3;
  target: Vector3;
  fov: number;
}

export interface PortraitOptions {
  /** Output size in pixels (square). */
  size?: number;
  /** Extra turn around the subject, in radians. */
  orbit?: number;
}

/**
 * Renders any posed object to a transparent PNG with a short-lived offscreen
 * renderer, so the colour pipeline matches the game. Used for seed cards and
 * for character close-ups during art review.
 */
export function renderObjectPortrait(subject: Object3D, framing: PortraitFraming, options: PortraitOptions = {}): string {
  const size = options.size ?? 256;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: true });
  try {
    renderer.setPixelRatio(1);
    renderer.setSize(size, size, false);
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = SRGBColorSpace;
    renderer.toneMapping = NeutralToneMapping;
    renderer.toneMappingExposure = RENDER_CONFIG.exposure;

    const scene = new Scene();
    scene.add(new HemisphereLight(PALETTE.hemiSky, PALETTE.hemiGround, 1.0));
    const key = new DirectionalLight(PALETTE.sun, 2.1);
    key.position.set(1.5, 3.2, 2.6);
    const rim = new DirectionalLight(0xd8ecff, 1.1);
    rim.position.set(-2.5, 1.6, -2);
    scene.add(key, rim);

    const camera = new PerspectiveCamera(framing.fov, 1, 0.05, 50);
    const offset = framing.camera.clone().sub(framing.target).applyAxisAngle(new Vector3(0, 1, 0), options.orbit ?? 0);
    camera.position.copy(framing.target).add(offset);
    camera.lookAt(framing.target);
    const parent = subject.parent;
    scene.add(subject);
    subject.updateMatrixWorld(true);
    renderer.render(scene, camera);
    if (parent) parent.add(subject);
    else subject.removeFromParent();
    return canvas.toDataURL("image/png");
  } finally {
    renderer.dispose();
    renderer.forceContextLoss();
  }
}
