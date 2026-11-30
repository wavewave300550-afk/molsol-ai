import {
  DirectionalLight,
  Vector3,
  HemisphereLight,
  NeutralToneMapping,
  PerspectiveCamera,
  Scene,
  SRGBColorSpace,
  WebGLRenderer,
} from "three";
import { RENDER_CONFIG } from "../config.ts";
import { PALETTE } from "../theme/palette.ts";
import type { PlantSpecies } from "./types.ts";

export interface PortraitOptions {
  /** Output size in pixels (square). */
  size?: number;
  /** Extra turn around the plant, in radians (for close-up previews). */
  orbit?: number;
}

/**
 * Renders a species' model to a transparent PNG for its seed card, using a
 * short-lived offscreen renderer so the colour pipeline matches the game.
 * The model is posed at rest, smiling at the camera.
 */
export function renderPortrait(species: PlantSpecies, options: PortraitOptions = {}): string {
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

    const model = species.createModel();
    model.setMood("idle");
    const f = species.portrait;
    const camera = new PerspectiveCamera(f.fov, 1, 0.05, 50);
    const offset = f.camera.clone().sub(f.target).applyAxisAngle(new Vector3(0, 1, 0), options.orbit ?? 0);
    camera.position.copy(f.target).add(offset);
    camera.lookAt(f.target);
    // Look at the viewer for the portrait.
    model.lookAt(camera.position.clone().sub(f.target).normalize());
    model.settle();
    scene.add(model.root);
    renderer.render(scene, camera);
    const url = canvas.toDataURL("image/png");
    model.dispose();
    return url;
  } finally {
    renderer.dispose();
    renderer.forceContextLoss();
  }
}
