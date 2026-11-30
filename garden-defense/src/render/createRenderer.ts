import { NeutralToneMapping, PCFShadowMap, SRGBColorSpace, WebGLRenderer } from "three";
import { RENDER_CONFIG } from "../config.ts";

export function createRenderer(container: HTMLElement): WebGLRenderer {
  const renderer = new WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, RENDER_CONFIG.maxPixelRatio));
  renderer.outputColorSpace = SRGBColorSpace;
  // Neutral keeps the cartoon palette saturated instead of washing it out.
  renderer.toneMapping = NeutralToneMapping;
  renderer.toneMappingExposure = RENDER_CONFIG.exposure;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.domElement.classList.add("game-canvas");
  // Stops the browser from scrolling or zooming the page while the player taps tiles.
  renderer.domElement.style.touchAction = "none";
  container.appendChild(renderer.domElement);
  return renderer;
}

export function isWebGLAvailable(): boolean {
  try {
    const canvas = document.createElement("canvas");
    return !!(canvas.getContext("webgl2") || canvas.getContext("webgl"));
  } catch {
    return false;
  }
}
