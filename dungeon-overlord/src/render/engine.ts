// Three.js setup: renderer, scene, isometric camera rig, lights, bloom, quality levels.
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import type { Settings } from '../game/types';

export type Quality = Settings['quality'];

/** Isometric orbit: fixed pitch, free yaw, orthographic zoom. */
export class IsoCamera {
  camera: THREE.OrthographicCamera;
  target = new THREE.Vector3(16.5, 0, 16);
  yaw = Math.PI * 0.25;
  yawGoal = Math.PI * 0.25;
  /** visible world height (smaller = closer) */
  zoom = 12;
  zoomGoal = 12;
  pitch = THREE.MathUtils.degToRad(57);
  minZoom = 4.5;
  maxZoom = 20;
  bounds = { x0: 0, x1: 33, z0: 0, z1: 33 };
  private goal = new THREE.Vector3(16.5, 0, 16);
  private shakeT = 0;
  private shakeAmp = 0;
  private aspect = 1;

  constructor() {
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
  }

  setAspect(a: number): void { this.aspect = a; this.apply(); }

  /** Pan by a screen-space delta in CSS pixels. */
  panPixels(dx: number, dy: number, viewH: number): void {
    const k = this.zoom / viewH;
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const fwd = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    // screen up maps to world "forward"; vertical pixels are stretched by the pitch
    this.goal.addScaledVector(right, -dx * k);
    this.goal.addScaledVector(fwd, (dy * k) / Math.sin(this.pitch));
    this.clampGoal();
    this.target.copy(this.goal);
  }

  zoomBy(f: number): void { this.zoomGoal = THREE.MathUtils.clamp(this.zoomGoal * f, this.minZoom, this.maxZoom); this.zoom = this.zoomGoal; }
  rotateBy(rad: number, snap = false): void {
    this.yawGoal += rad;
    if (!snap) this.yaw = this.yawGoal;
  }
  focus(x: number, z: number, instant = false): void {
    this.goal.set(x, 0, z);
    this.clampGoal();
    if (instant) this.target.copy(this.goal);
  }
  shake(amp: number): void { this.shakeAmp = Math.max(this.shakeAmp, amp); this.shakeT = 0.35; }

  private clampGoal(): void {
    this.goal.x = THREE.MathUtils.clamp(this.goal.x, this.bounds.x0, this.bounds.x1);
    this.goal.z = THREE.MathUtils.clamp(this.goal.z, this.bounds.z0, this.bounds.z1);
  }

  update(dt: number): void {
    const k = 1 - Math.exp(-dt * 10);
    this.target.lerp(this.goal, k);
    this.yaw += (this.yawGoal - this.yaw) * (1 - Math.exp(-dt * 8));
    this.zoom += (this.zoomGoal - this.zoom) * k;
    this.shakeT = Math.max(0, this.shakeT - dt);
    this.apply();
  }

  apply(): void {
    const h = this.zoom / 2;
    const w = h * this.aspect;
    const c = this.camera;
    c.left = -w; c.right = w; c.top = h; c.bottom = -h;
    c.updateProjectionMatrix();
    const dist = 60;
    const dir = new THREE.Vector3(Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), Math.cos(this.yaw) * Math.cos(this.pitch));
    const t = this.target.clone();
    if (this.shakeT > 0) {
      const a = this.shakeAmp * (this.shakeT / 0.35);
      t.x += (Math.random() - 0.5) * a;
      t.z += (Math.random() - 0.5) * a;
    } else this.shakeAmp = 0;
    c.position.copy(t).addScaledVector(dir, dist);
    c.lookAt(t);
  }
}

export class Engine {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  iso = new IsoCamera();
  quality: Quality;
  key: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
  /** pooled real-time point lights (constant count so shaders never recompile) */
  points: THREE.PointLight[] = [];
  private composer: EffectComposer | null = null;
  private bloom: UnrealBloomPass | null = null;
  width = 1;
  height = 1;

  constructor(canvas: HTMLCanvasElement, quality: Quality) {
    this.quality = quality;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: quality !== 'low', powerPreference: 'high-performance', stencil: false });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.25;
    this.renderer.shadowMap.enabled = quality === 'high';
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.scene.background = new THREE.Color(0x07060b);
    this.scene.fog = new THREE.Fog(0x07060b, 55, 95);

    this.hemi = new THREE.HemisphereLight(0x6a6fa8, 0x1c1018, 1.35);
    this.scene.add(this.hemi);
    this.key = new THREE.DirectionalLight(0xffe2c0, 1.0);
    this.key.position.set(-6, 14, 4);
    this.key.castShadow = quality === 'high';
    const sm = quality === 'high' ? 2048 : 1024;
    this.key.shadow.mapSize.set(sm, sm);
    const sc = this.key.shadow.camera;
    sc.left = -16; sc.right = 16; sc.top = 16; sc.bottom = -16; sc.near = 1; sc.far = 50;
    this.key.shadow.bias = -0.0008;
    this.key.shadow.normalBias = 0.02;
    this.scene.add(this.key, this.key.target);

    const nPoints = quality === 'high' ? 6 : quality === 'medium' ? 4 : 2;
    for (let i = 0; i < nPoints; i++) {
      const p = new THREE.PointLight(0xffa050, 0, 5, 1.6);
      this.points.push(p);
      this.scene.add(p);
    }
    this.setupPost();
  }

  private setupPost(): void {
    this.composer?.dispose();
    this.composer = null;
    this.bloom = null;
    if (this.quality === 'low') return;
    const composer = new EffectComposer(this.renderer);
    composer.addPass(new RenderPass(this.scene, this.iso.camera));
    const res = new THREE.Vector2(256, 256);
    this.bloom = new UnrealBloomPass(res, this.quality === 'high' ? 0.75 : 0.6, 0.55, 0.82);
    composer.addPass(this.bloom);
    composer.addPass(new OutputPass());
    this.composer = composer;
  }

  pixelRatio(): number {
    const dpr = window.devicePixelRatio || 1;
    return Math.min(dpr, this.quality === 'high' ? 2 : this.quality === 'medium' ? 1.5 : 1);
  }

  resize(w: number, h: number): void {
    this.width = w;
    this.height = h;
    this.renderer.setPixelRatio(this.pixelRatio());
    this.renderer.setSize(w, h, false);
    this.iso.setAspect(w / h);
    if (this.composer) {
      this.composer.setPixelRatio(this.pixelRatio());
      this.composer.setSize(w, h);
      // bloom at reduced resolution is plenty and much cheaper on phones
      this.bloom?.setSize((w * this.pixelRatio()) / 2, (h * this.pixelRatio()) / 2);
    }
  }

  setQuality(q: Quality): void {
    if (q === this.quality) return;
    this.quality = q;
    this.renderer.shadowMap.enabled = q === 'high';
    this.key.castShadow = q === 'high';
    const sm = q === 'high' ? 2048 : 1024;
    this.key.shadow.map?.dispose();
    this.key.shadow.map = null;
    this.key.shadow.mapSize.set(sm, sm);
    this.setupPost();
    this.resize(this.width, this.height);
    this.scene.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | undefined;
      if (m) m.needsUpdate = true;
    });
  }

  update(dt: number): void {
    this.iso.update(dt);
    // keep the shadow frustum centred on what the camera sees
    const t = this.iso.target;
    this.key.position.set(t.x - 6, 14, t.z + 4);
    this.key.target.position.set(t.x, 0, t.z);
    const span = Math.max(10, this.iso.zoom * 0.95 * Math.max(1, this.width / this.height));
    const sc = this.key.shadow.camera;
    if (Math.abs(sc.right - span) > 0.5) {
      sc.left = -span; sc.right = span; sc.top = span; sc.bottom = -span;
      sc.updateProjectionMatrix();
    }
  }

  render(): void {
    if (this.composer) this.composer.render();
    else this.renderer.render(this.scene, this.iso.camera);
  }

  /** Screen (CSS px) -> point on the plane y = h. */
  pick(x: number, y: number, h = 0): THREE.Vector3 | null {
    const ndc = new THREE.Vector2((x / this.width) * 2 - 1, -(y / this.height) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.iso.camera);
    const p = new THREE.Vector3();
    return ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -h), p) ? p : null;
  }

  /** World -> screen (CSS px). */
  project(v: THREE.Vector3, out = new THREE.Vector3()): THREE.Vector3 {
    out.copy(v).project(this.iso.camera);
    out.x = (out.x * 0.5 + 0.5) * this.width;
    out.y = (-out.y * 0.5 + 0.5) * this.height;
    return out;
  }
}
