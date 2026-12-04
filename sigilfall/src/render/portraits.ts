/**
 * Portraits: renders each miniature's head (or bust) once to an image and caches it.
 * Rendering happens inside the Stage loop right before the frame's real render, so the
 * temporary draw into the main canvas is never presented.
 */
import * as THREE from 'three';
import { RACE_INFO } from '../data/races';
import type { UnitDef } from '../data/types';
import { createMiniature } from './models';
import type { Stage } from './stage';

export type PortraitKind = 'face' | 'bust';

const SIZE: Record<PortraitKind, number> = { face: 192, bust: 512 };

export class Portraits {
  private cache = new Map<string, string>();
  private waiting = new Map<string, { def: UnitDef; kind: PortraitKind; side: 'hero' | 'enemy'; cbs: ((url: string) => void)[] }>();
  private scene = new THREE.Scene();
  private cam = new THREE.PerspectiveCamera(28, 1, 0.05, 50);
  private rimLight: THREE.DirectionalLight;
  private canvas2d = document.createElement('canvas');

  constructor(private stage: Stage) {
    this.scene.add(new THREE.HemisphereLight(0xf4f0ff, 0x4a3a3a, 1.15));
    const key = new THREE.DirectionalLight(0xfff2dc, 2.1);
    key.position.set(-2, 3, 4);
    this.scene.add(key);
    this.rimLight = new THREE.DirectionalLight(0xffffff, 2.2);
    this.rimLight.position.set(3, 2, -3);
    this.scene.add(this.rimLight);
  }

  peek(id: string, kind: PortraitKind = 'face'): string | null {
    return this.cache.get(kind + ':' + id) ?? null;
  }

  /** Resolve with an image URL (rendered on the next frame if not cached). */
  get(def: UnitDef, kind: PortraitKind = 'face', side: 'hero' | 'enemy' = 'hero'): Promise<string> {
    const key = kind + ':' + def.id;
    const hit = this.cache.get(key);
    if (hit) return Promise.resolve(hit);
    return new Promise((resolve) => {
      const w = this.waiting.get(key);
      if (w) { w.cbs.push(resolve); return; }
      const first = this.waiting.size === 0;
      this.waiting.set(key, { def, kind, side, cbs: [resolve] });
      if (first) this.stage.beforeRender(() => this.flush());
    });
  }

  /** Bind an <img> to a portrait. */
  into(img: HTMLImageElement, def: UnitDef, kind: PortraitKind = 'face', side: 'hero' | 'enemy' = 'hero'): void {
    const hit = this.peek(def.id, kind);
    if (hit) { img.src = hit; return; }
    img.dataset.pid = def.id;
    void this.get(def, kind, side).then((url) => { if (img.dataset.pid === def.id) img.src = url; });
  }

  private flush(): void {
    // render at most a handful per frame to avoid hitches
    let n = 0;
    for (const [key, job] of this.waiting) {
      if (n++ >= 6) break;
      this.waiting.delete(key);
      let url = '';
      try { url = this.render(job.def, job.kind, job.side); } catch (e) { console.error('portrait', e); }
      this.cache.set(key, url);
      job.cbs.forEach((cb) => cb(url));
    }
    if (this.waiting.size) this.stage.beforeRender(() => this.flush());
  }

  private render(def: UnitDef, kind: PortraitKind, side: 'hero' | 'enemy'): string {
    const r = this.stage.renderer;
    const size = Math.min(SIZE[kind], r.domElement.width, r.domElement.height);
    const m = createMiniature(def.model, { side, noBase: true });
    m.group.rotation.y = def.model.rig === 'humanoid' ? (kind === 'bust' ? -0.3 : 0.42) : 0.75;
    this.scene.add(m.group);
    m.group.updateMatrixWorld(true);
    const head = new THREE.Vector3();
    (m.bones.head ?? m.anchors.chest).getWorldPosition(head);
    const s = m.scale;
    const rigH = m.height;
    this.rimLight.color.set(RACE_INFO[def.race].glow);
    this.cam.aspect = 1;
    const dir = new THREE.Vector3(0.16, 0.1, 1).normalize();
    const humanoid = def.model.rig === 'humanoid';
    if (kind === 'face') {
      // weapons would block the face in a tight shot
      for (const b of ['weaponR', 'weaponL', 'shield', 'orbit']) if (m.bones[b]) m.bones[b].visible = false;
      const dist = humanoid ? 1.5 * s : Math.max(1.6, rigH * 0.7);
      this.cam.fov = 30;
      const look = head.clone().add(new THREE.Vector3(0, humanoid ? 0.2 * s : 0, 0));
      this.cam.position.copy(look).addScaledVector(dir, dist);
      this.cam.lookAt(look);
    } else {
      const look = humanoid ? head.clone().add(new THREE.Vector3(0, -0.02 * s, 0)) : head.clone().setY(head.y * 0.8);
      const dist = humanoid ? 2.35 * s : Math.max(2.2, rigH * 1.2);
      this.cam.fov = 30;
      this.cam.position.copy(look).addScaledVector(new THREE.Vector3(0.12, 0.06, 1).normalize(), dist);
      this.cam.lookAt(look);
    }
    this.cam.updateProjectionMatrix();

    const prevTarget = r.getRenderTarget();
    r.setRenderTarget(null);
    const cw = r.domElement.width, ch = r.domElement.height;
    const px = r.getPixelRatio();
    const css = size / px;
    // render into the top-left corner of the drawing buffer
    r.setScissorTest(true);
    r.setViewport(0, 0, css, css);
    r.setScissor(0, 0, css, css);
    const prevClear = r.getClearAlpha();
    r.setClearColor(0x000000, 0);
    r.clear(true, true, true);
    r.render(this.scene, this.cam);
    const c = this.canvas2d;
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, size, size);
    // WebGL origin is bottom-left: the viewport occupies the bottom-left of the canvas
    ctx.drawImage(r.domElement, 0, ch - size, size, size, 0, 0, size, size);
    r.setScissorTest(false);
    r.setViewport(0, 0, cw / px, ch / px);
    r.setClearColor(0x000000, prevClear);
    r.setRenderTarget(prevTarget);
    this.scene.remove(m.group);
    m.dispose();
    return c.toDataURL('image/png');
  }
}
