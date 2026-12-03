import * as THREE from 'three';
import type { GraphicsQuality } from '../core/save';

export interface SceneLike {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  update(dt: number, time: number): void;
  resize(width: number, height: number): void;
}

/**
 * One WebGL renderer and one canvas for the whole game (mobile friendly).
 * Scenes are swapped, never re-created contexts.
 */
export class RenderSystem {
  readonly renderer: THREE.WebGLRenderer;
  readonly canvas: HTMLCanvasElement;
  private active: SceneLike | null = null;
  private last = performance.now();
  private time = 0;
  private quality: GraphicsQuality = 'high';
  private frameHooks = new Set<(dt: number, time: number) => void>();
  width = 1;
  height = 1;

  // performance numbers (exposed for testing)
  fps = 60;
  frameMs = 16;
  /** Average main-thread time spent per frame on game logic + issuing draw calls (debug). */
  cpuMs = 0;
  private fpsFrames = 0;
  private fpsTime = 0;
  private cpuAcc = 0;

  constructor(private readonly host: HTMLElement) {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'game-canvas';
    host.prepend(this.canvas);
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.setClearColor(0xfff3e0, 1);

    const ro = new ResizeObserver(() => this.resize());
    ro.observe(host);
    this.resize();
    this.renderer.setAnimationLoop(() => this.frame());
  }

  setQuality(q: GraphicsQuality): void {
    this.quality = q;
    this.resize();
  }

  get pixelRatio(): number {
    const dpr = window.devicePixelRatio || 1;
    return this.quality === 'high' ? Math.min(dpr, 2) : Math.min(dpr, 1.25);
  }

  setScene(s: SceneLike | null): void {
    this.active = s;
    if (s) s.resize(this.width, this.height);
  }

  get scene(): SceneLike | null {
    return this.active;
  }

  onFrame(fn: (dt: number, time: number) => void): () => void {
    this.frameHooks.add(fn);
    return () => this.frameHooks.delete(fn);
  }

  resize(): void {
    const w = Math.max(1, this.host.clientWidth);
    const h = Math.max(1, this.host.clientHeight);
    this.width = w;
    this.height = h;
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(w, h, false);
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    this.active?.resize(w, h);
  }

  private frame(): void {
    const now = performance.now();
    const raw = (now - this.last) / 1000;
    this.last = now;
    const dt = Math.min(raw, 1 / 20);
    this.time += dt;

    this.fpsFrames++;
    this.fpsTime += raw;
    if (this.fpsTime >= 1) {
      this.fps = this.fpsFrames / this.fpsTime;
      this.frameMs = (this.fpsTime / this.fpsFrames) * 1000;
      this.cpuMs = this.cpuAcc / this.fpsFrames;
      this.fpsFrames = 0;
      this.fpsTime = 0;
      this.cpuAcc = 0;
    }

    for (const fn of this.frameHooks) fn(dt, this.time);
    if (this.active) {
      this.active.update(dt, this.time);
      this.renderer.render(this.active.scene, this.active.camera);
    }
    this.cpuAcc += performance.now() - now;
  }

  info(): { drawCalls: number; triangles: number; geometries: number; textures: number; programs: number } {
    const i = this.renderer.info;
    return {
      drawCalls: i.render.calls,
      triangles: i.render.triangles,
      geometries: i.memory.geometries,
      textures: i.memory.textures,
      programs: i.programs?.length ?? 0,
    };
  }
}
