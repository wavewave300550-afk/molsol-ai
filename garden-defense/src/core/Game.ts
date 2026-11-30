import { Color, Fog, Scene, type WebGLRenderer } from "three";
import { CameraRig } from "../render/CameraRig.ts";
import { createRenderer } from "../render/createRenderer.ts";
import { Lighting } from "../render/Lighting.ts";
import { SceneLayers } from "../render/SceneLayers.ts";
import { PALETTE } from "../theme/palette.ts";
import { EventBus } from "./EventBus.ts";
import type { GameEvents } from "./events.ts";
import type { System } from "./System.ts";

/** Longest frame step systems will see, so a background tab does not cause a huge jump. */
const MAX_DT = 1 / 20;

/**
 * Owns the renderer, scene, camera and frame loop. Gameplay lives in systems
 * registered with `addSystem`; they are ticked in registration order.
 */
export class Game {
  readonly scene = new Scene();
  readonly renderer: WebGLRenderer;
  readonly rig = new CameraRig();
  readonly lighting = new Lighting();
  readonly layers: SceneLayers;
  readonly events = new EventBus<GameEvents>();

  private readonly systems: System[] = [];
  private readonly resizeObserver: ResizeObserver;
  private lastTime = -1;
  private elapsed = 0;
  private running = false;

  private readonly container: HTMLElement;

  constructor(container: HTMLElement) {
    this.container = container;
    this.renderer = createRenderer(container);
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
    this.rig.setViewport(width, height);
    // Keep the haze relative to how far back the camera had to go.
    const fog = this.scene.fog as Fog;
    fog.near = this.rig.distance * 1.7;
    fog.far = this.rig.distance * 5;
  }

  /** Renders one frame immediately (used for the first paint and by tests). */
  renderNow(): void {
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
    const dt = this.lastTime < 0 ? 0 : Math.min(MAX_DT, (time - this.lastTime) / 1000);
    this.lastTime = time;
    this.elapsed += dt;
    for (const system of this.systems) system.update(dt, this.elapsed);
    this.renderer.render(this.scene, this.rig.camera);
  }
}
