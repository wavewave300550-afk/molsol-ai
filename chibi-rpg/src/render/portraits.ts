import * as THREE from 'three';
import type { ModelSpec, RaceId } from '../core/types';
import { createUnitModel } from './models/modelFactory';

/**
 * Renders head-and-shoulders portraits from the 3D models (so UI portraits
 * always match the model). Rendered once into an off-screen target and cached
 * as image URLs.
 */

const SIZE = 256;
const cache = new Map<string, string>();

function linearToSrgb(v: number): number {
  const c = v / 255;
  const s = c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
  return Math.max(0, Math.min(255, Math.round(s * 255)));
}

const lut = new Uint8Array(256);
for (let i = 0; i < 256; i++) lut[i] = linearToSrgb(i);

export class PortraitRenderer {
  private target: THREE.WebGLRenderTarget;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(26, 1, 0.1, 20);
  private canvas = document.createElement('canvas');

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    this.target = new THREE.WebGLRenderTarget(SIZE, SIZE, { samples: 4 });
    this.canvas.width = this.canvas.height = SIZE;
    this.scene.add(new THREE.HemisphereLight(0xf4f8ff, 0xffe4ef, 2.4));
    const key = new THREE.DirectionalLight(0xfff6ea, 2.2);
    key.position.set(1.5, 2.5, 3);
    this.scene.add(key);
  }

  get(key: string, spec: ModelSpec, race: RaceId): string {
    const hit = cache.get(key);
    if (hit) return hit;
    const url = this.render(spec, race);
    cache.set(key, url);
    return url;
  }

  private render(spec: ModelSpec, race: RaceId): string {
    const model = createUnitModel(spec, race, { outlines: true });
    model.update(0, 0);
    model.root.rotation.y = -0.32;
    this.scene.add(model.root);

    const h = model.height;
    const focusY = h * 0.66;
    this.camera.position.set(0.28, focusY + 0.06, 2.6);
    this.camera.lookAt(0, focusY - 0.02, 0);
    this.camera.updateProjectionMatrix();

    const prevTarget = this.renderer.getRenderTarget();
    const prevClear = new THREE.Color();
    this.renderer.getClearColor(prevClear);
    const prevAlpha = this.renderer.getClearAlpha();
    this.renderer.setRenderTarget(this.target);
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.clear();
    this.renderer.render(this.scene, this.camera);
    const px = new Uint8Array(SIZE * SIZE * 4);
    this.renderer.readRenderTargetPixels(this.target, 0, 0, SIZE, SIZE, px);
    this.renderer.setRenderTarget(prevTarget);
    this.renderer.setClearColor(prevClear, prevAlpha);

    this.scene.remove(model.root);
    model.dispose();

    const g = this.canvas.getContext('2d')!;
    const img = g.createImageData(SIZE, SIZE);
    for (let y = 0; y < SIZE; y++) {
      const src = (SIZE - 1 - y) * SIZE * 4;
      const dst = y * SIZE * 4;
      for (let x = 0; x < SIZE * 4; x += 4) {
        // MSAA edges come out premultiplied against the transparent clear: undo it.
        const a = px[src + x + 3];
        const k = a > 0 && a < 255 ? 255 / a : 1;
        img.data[dst + x] = lut[Math.min(255, Math.round(px[src + x] * k))];
        img.data[dst + x + 1] = lut[Math.min(255, Math.round(px[src + x + 1] * k))];
        img.data[dst + x + 2] = lut[Math.min(255, Math.round(px[src + x + 2] * k))];
        img.data[dst + x + 3] = a;
      }
    }
    g.clearRect(0, 0, SIZE, SIZE);
    g.putImageData(img, 0, 0);
    return this.canvas.toDataURL('image/png');
  }

  dispose(): void {
    this.target.dispose();
  }
}
