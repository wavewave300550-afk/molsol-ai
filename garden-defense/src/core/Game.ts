import { Color, Fog, Scene, type WebGLRenderer } from "three";
import { RENDER_CONFIG } from "../config.ts";
import { type Margins, CameraRig } from "../render/CameraRig.ts";
import { createRenderer } from "../render/createRenderer.ts";
import { Lighting } from "../render/Lighting.ts";
import { SceneLayers } from "../render/SceneLayers.ts";
import { PALETTE } from "../theme/palette.ts";
import { EventBus } from "./EventBus.ts";
import type { GameEvents } from "./events.ts";
import type { System } from "./System.ts";

/**
 * Longest frame step systems will see. Large enough that movement keeps real
 * time down to ~10 fps, small enough that a resumed background tab doesn't
 * teleport everything.
 */
const MAX_DT = 1 / 10;

/**
 * Owns the renderer, scene, camera and frame loop. Gameplay lives in systems
 * registered with `addSystem`; they are ticked in registration order.
 *
 * Mobile-minded rendering:
 * - the shadow map is re-rendered only when something that casts a shadow
 *   moved (`requestShadowUpdate`), not every frame;
 * - an adaptive governor lowers the pixel ratio if frames run slow and
 *   raises it again when there is headroom.
 */
export class Game {
  readonly scene = new Scene();
  readonly renderer: WebGLRenderer;
  readonly rig = new CameraRig();
  readonly lighting = new Lighting();
  readonly layers: SceneLayers;
  readonly events = new EventBus<GameEvents>();

  private readonly container: HTMLElement;
  private readonly systems: System[] = [];
  private readonly resizeObserver: ResizeObserver;
  private insetProvider: (() => Margins) | null = null;
  private lastTime = -1;
  private elapsed = 0;
  private running = false;
  private shadowFrames = 2;

  private pixelRatio: number;
  private readonly maxPixelRatio: number;
  private frameMs = 16;
  private slowFor = 0;
  private fastFor = 0;

  constructor(container: HTMLElement) {
    this.container = container;
    this.renderer = createRenderer(container);
    this.renderer.shadowMap.autoUpdate = false;
    this.maxPixelRatio = Math.min(window.devicePixelRatio || 1, RENDER_CONFIG.maxPixelRatio);
    this.pixelRatio = this.maxPixelRatio;
    this.renderer.setPixelRatio(this.pixelRatio);
    this.scene.background = new Color(PALETTE.sky);
    this.scene.fog = new Fog(PALETTE.fog, 50, 150);
    this.scene.add(this.lighting.root);
    this.layers = new SceneLayers(this.scene);

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.resize();
  }

  addSystem<T extends System>(system: T): T {
    this.systems.push(system);
    return system;
  }

  /** Ask for the shadow map to be redrawn on the next frame (something moved). */
  requestShadowUpdate(frames = 1): void {
    this.shadowFrames = Math.max(this.shadowFrames, frames);
  }

  /**
   * Supplies the screen space (CSS px per edge) the camera must keep clear,
   * e.g. HUD panels plus the device's safe areas. Re-read on every resize.
   */
  setInsetProvider(provider: () => Margins): void {
    this.insetProvider = provider;
    this.resize();
  }

  /** Current device-pixel ratio after adaptive quality. */
  get currentPixelRatio(): number {
    return this.pixelRatio;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.lastTime = -1;
    this.renderer.setAnimationLoop((time) => this.frame(time));
  }

  stop(): void {
    this.running = false;
    this.renderer.setAnimationLoop(null);
  }

  resize(): void {
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    this.renderer.setSize(width, height, false);
    this.rig.setViewport(width, height, this.insetProvider?.());
    // Keep the haze relative to how far back the camera had to go.
    const fog = this.scene.fog as Fog;
    fog.near = this.rig.distance * 1.7;
    fog.far = this.rig.distance * 5;
    this.requestShadowUpdate();
  }

  /** Renders one frame immediately (used for the first paint and by tests). */
  renderNow(): void {
    this.renderer.shadowMap.needsUpdate = true;
    this.renderer.render(this.scene, this.rig.camera);
  }

  dispose(): void {
    this.stop();
    this.resizeObserver.disconnect();
    for (const system of this.systems) system.dispose?.();
    this.systems.length = 0;
    this.events.clear();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  private frame(time: number): void {
    const rawMs = this.lastTime < 0 ? 16 : time - this.lastTime;
    const dt = this.lastTime < 0 ? 0 : Math.min(MAX_DT, rawMs / 1000);
    this.lastTime = time;
    this.elapsed += dt;
    for (const system of this.systems) system.update(dt, this.elapsed);
    if (this.shadowFrames > 0) {
      this.renderer.shadowMap.needsUpdate = true;
      this.shadowFrames--;
    }
    this.renderer.render(this.scene, this.rig.camera);
    this.governQuality(rawMs, dt);
  }

  /** Steps the pixel ratio down when frames are slow and back up when there is headroom. */
  private governQuality(rawMs: number, dt: number): void {
    if (rawMs > 250) return; // tab switch or breakpoint, not a real frame
    this.frameMs += (rawMs - this.frameMs) * 0.05;
    if (this.frameMs > RENDER_CONFIG.slowFrameMs) {
      this.slowFor += dt;
      this.fastFor = 0;
    } else if (this.frameMs < RENDER_CONFIG.fastFrameMs) {
      this.fastFor += dt;
      this.slowFor = 0;
    } else {
      this.slowFor = this.fastFor = 0;
    }
    let next = this.pixelRatio;
    if (this.slowFor > 1.5 && this.pixelRatio > RENDER_CONFIG.minPixelRatio) next = this.pixelRatio - 0.25;
    else if (this.fastFor > 6 && this.pixelRatio < this.maxPixelRatio) next = this.pixelRatio + 0.25;
    if (next !== this.pixelRatio) {
      this.pixelRatio = Math.min(this.maxPixelRatio, Math.max(RENDER_CONFIG.minPixelRatio, next));
      this.renderer.setPixelRatio(this.pixelRatio);
      this.resize();
      this.slowFor = this.fastFor = 0;
      this.frameMs = 16;
    }
  }
}
