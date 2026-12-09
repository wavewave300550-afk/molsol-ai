// Portrait icons rendered from the real 3D models (cached data URLs) for the UI.
import * as THREE from 'three';
import type { AdvClass, AdvVariant, SpeciesId, SummonId } from '../game/types';
import { ADV } from '../game/data';
import { createAdventurerModel, createMonsterModel } from './models/factory';

const SIZE = 160;

export class Portraits {
  private renderer: THREE.WebGLRenderer | null = null;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
  private cache = new Map<string, string>();
  private failed = false;

  private init(): boolean {
    if (this.renderer) return true;
    if (this.failed) return false;
    try {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = SIZE;
      this.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: true });
      this.renderer.setPixelRatio(1);
      this.renderer.setSize(SIZE, SIZE, false);
      this.renderer.outputColorSpace = THREE.SRGBColorSpace;
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 1.25;
      this.renderer.setClearColor(0x000000, 0);
      this.scene.add(new THREE.HemisphereLight(0xb0b0ff, 0x302018, 1.4));
      const key = new THREE.DirectionalLight(0xffe0c0, 2.2);
      key.position.set(2, 3, 3);
      const rim = new THREE.DirectionalLight(0xa070ff, 2.0);
      rim.position.set(-3, 2, -2);
      const fill = new THREE.PointLight(0xff8a40, 3, 6, 1.5);
      fill.position.set(-1.2, 0.6, 1.6);
      this.scene.add(key, rim, fill);
      return true;
    } catch {
      this.failed = true;
      return false;
    }
  }

  /** key = species id / summon id / adventurer class. */
  get(key: string, tier = 0, variant: AdvVariant = 'normal', heroIndex = 0): string {
    const ck = `${key}|${tier}|${variant}|${heroIndex}`;
    const hit = this.cache.get(ck);
    if (hit !== undefined) return hit;
    if (!this.init()) return '';
    const isAdv = key in ADV;
    let model;
    try {
      model = isAdv ? createAdventurerModel(key as AdvClass, variant, heroIndex) : createMonsterModel(key as SpeciesId | SummonId, { tier });
    } catch {
      this.cache.set(ck, '');
      return '';
    }
    model.update(0.016, 0.4);
    model.root.rotation.y = 0.55;
    this.scene.add(model.root);
    model.root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(model.root);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    // frame the upper body / head a little more than the feet
    const h = Math.max(size.y, size.x * 0.8, size.z * 0.8);
    const focusY = center.y + size.y * 0.08;
    const dist = (h * 0.62) / Math.tan(THREE.MathUtils.degToRad(15));
    this.camera.position.set(center.x + dist * 0.25, focusY + dist * 0.22, center.z + dist * 0.95);
    this.camera.lookAt(center.x, focusY, center.z);
    this.camera.updateProjectionMatrix();
    this.renderer!.render(this.scene, this.camera);
    let url = '';
    try { url = this.renderer!.domElement.toDataURL('image/png'); } catch { url = ''; }
    this.scene.remove(model.root);
    model.dispose();
    this.cache.set(ck, url);
    return url;
  }
}
