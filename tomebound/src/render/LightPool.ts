import * as THREE from 'three';
import { noise1 } from '../core/math';

export interface LightSource {
  position: THREE.Vector3;
  color: THREE.Color;
  intensity: number;
  distance: number;
  flicker: number;
  seed: number;
}

interface PooledLight {
  light: THREE.PointLight;
  source: LightSource | null;
  fade: number; // 0..1 blend-in after reassignment
}

interface FxLight {
  light: THREE.PointLight;
  time: number;
  duration: number;
  peak: number;
  follow: THREE.Object3D | null;
}

/**
 * A fixed number of real point lights shared between many light sources.
 * Every few frames the lights move to the sources closest to the focus point
 * (the player), fading in to hide the swap. The light count never changes,
 * so materials never need to recompile mid-game.
 */
export class LightPool {
  private sources: LightSource[] = [];
  private pool: PooledLight[] = [];
  private fx: FxLight[] = [];
  private fxIndex = 0;
  private reassignTimer = 0;
  private time = 0;

  constructor(
    private scene: THREE.Scene,
    staticCount: number,
    fxCount: number,
  ) {
    for (let i = 0; i < staticCount; i++) {
      const light = new THREE.PointLight(0xffffff, 0, 10, 2);
      light.position.set(0, -100, 0);
      scene.add(light);
      this.pool.push({ light, source: null, fade: 0 });
    }
    for (let i = 0; i < fxCount; i++) {
      const light = new THREE.PointLight(0xffffff, 0, 10, 2);
      light.position.set(0, -100, 0);
      scene.add(light);
      this.fx.push({ light, time: 0, duration: 0, peak: 0, follow: null });
    }
  }

  addSource(position: THREE.Vector3, color: THREE.ColorRepresentation, intensity: number, distance: number, flicker = 0.25): LightSource {
    const s: LightSource = {
      position: position.clone(),
      color: new THREE.Color(color),
      intensity,
      distance,
      flicker,
      seed: Math.random() * 100,
    };
    this.sources.push(s);
    this.reassignTimer = 0;
    return s;
  }

  /** Brief light burst (spell impacts, explosions). */
  flash(position: THREE.Vector3, color: THREE.ColorRepresentation, intensity: number, distance: number, duration: number, follow: THREE.Object3D | null = null): void {
    if (this.fx.length === 0) return;
    // pick the dimmest fx light to steal
    let best = this.fx[this.fxIndex];
    for (const f of this.fx) if (f.time >= f.duration) { best = f; break; }
    this.fxIndex = (this.fxIndex + 1) % this.fx.length;
    best.light.position.copy(position);
    best.light.color.set(color);
    best.light.distance = distance;
    best.time = 0;
    best.duration = duration;
    best.peak = intensity;
    best.follow = follow;
    best.light.intensity = intensity;
  }

  update(dt: number, focus: THREE.Vector3): void {
    this.time += dt;
    this.reassignTimer -= dt;
    if (this.reassignTimer <= 0) {
      this.reassignTimer = 0.25;
      this.reassign(focus);
    }
    for (const p of this.pool) {
      const s = p.source;
      if (!s) {
        p.light.intensity = Math.max(0, p.light.intensity - dt * 4);
        continue;
      }
      p.fade = Math.min(1, p.fade + dt * 3);
      const fl = 1 + noise1(this.time * 9, s.seed) * s.flicker + noise1(this.time * 23, s.seed + 3) * s.flicker * 0.4;
      p.light.intensity = s.intensity * fl * p.fade;
    }
    for (const f of this.fx) {
      if (f.time >= f.duration) {
        f.light.intensity = 0;
        continue;
      }
      f.time += dt;
      const t = Math.min(1, f.time / f.duration);
      f.light.intensity = f.peak * (1 - t) * (1 - t);
      if (f.follow) f.light.position.copy(f.follow.position);
    }
  }

  private reassign(focus: THREE.Vector3): void {
    const n = this.pool.length;
    if (n === 0) return;
    const ranked = this.sources
      .map((s) => ({ s, d: s.position.distanceToSquared(focus) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, n)
      .map((r) => r.s);
    const wanted = new Set(ranked);
    // keep lights already on wanted sources
    const free: PooledLight[] = [];
    for (const p of this.pool) {
      if (p.source && wanted.has(p.source)) wanted.delete(p.source);
      else free.push(p);
    }
    for (const s of wanted) {
      const p = free.pop();
      if (!p) break;
      p.source = s;
      p.fade = 0;
      p.light.position.copy(s.position);
      p.light.color.copy(s.color);
      p.light.distance = s.distance;
    }
    for (const p of free) p.source = null;
  }

  dispose(): void {
    for (const p of this.pool) this.scene.remove(p.light);
    for (const f of this.fx) this.scene.remove(f.light);
    this.pool = [];
    this.fx = [];
    this.sources = [];
  }
}
