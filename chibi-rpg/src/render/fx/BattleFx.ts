import * as THREE from 'three';
import { ease, Tweens } from '../../core/tween';
import { sparkleTexture, toonMaterial } from '../materials';
import { gear } from '../models/kit';

/** Pooled, cheap battle effects: sparkles, slashes, magic circles, projectiles, beams. */

function canvasTexture(size: number, draw: (g: CanvasRenderingContext2D, s: number) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d')!, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const circleTex = () =>
  canvasTexture(256, (g, s) => {
    const c = s / 2;
    g.strokeStyle = '#ffffff';
    g.lineWidth = 7;
    g.beginPath();
    g.arc(c, c, c - 8, 0, Math.PI * 2);
    g.stroke();
    g.lineWidth = 3;
    g.beginPath();
    g.arc(c, c, c - 26, 0, Math.PI * 2);
    g.stroke();
    g.beginPath();
    g.arc(c, c, c * 0.42, 0, Math.PI * 2);
    g.stroke();
    // star
    g.lineWidth = 4;
    g.beginPath();
    for (let i = 0; i <= 5; i++) {
      const a = -Math.PI / 2 + (i * 4 * Math.PI) / 5;
      const x = c + Math.cos(a) * (c - 28);
      const y = c + Math.sin(a) * (c - 28);
      if (i === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.stroke();
    // dots
    g.fillStyle = '#ffffff';
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      g.beginPath();
      g.arc(c + Math.cos(a) * (c - 17), c + Math.sin(a) * (c - 17), 4, 0, Math.PI * 2);
      g.fill();
    }
  });

const slashTex = () =>
  canvasTexture(256, (g, s) => {
    const grad = g.createLinearGradient(0, 0, s, s);
    grad.addColorStop(0, 'rgba(255,255,255,0)');
    grad.addColorStop(0.5, 'rgba(255,255,255,1)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.beginPath();
    g.moveTo(s * 0.1, s * 0.85);
    g.quadraticCurveTo(s * 0.55, s * 0.55, s * 0.9, s * 0.08);
    g.quadraticCurveTo(s * 0.6, s * 0.7, s * 0.1, s * 0.85);
    g.fill();
  });

const ringTex = () =>
  canvasTexture(128, (g, s) => {
    const c = s / 2;
    const grad = g.createRadialGradient(c, c, c * 0.55, c, c, c);
    grad.addColorStop(0, 'rgba(255,255,255,0)');
    grad.addColorStop(0.55, 'rgba(255,255,255,0.95)');
    grad.addColorStop(0.75, 'rgba(255,255,255,0.5)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, s, s);
  });

const pillarTex = () =>
  canvasTexture(64, (g, s) => {
    const grad = g.createLinearGradient(0, 0, s, 0);
    grad.addColorStop(0, 'rgba(255,255,255,0)');
    grad.addColorStop(0.5, 'rgba(255,255,255,0.9)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, s, s);
    const fade = g.createLinearGradient(0, 0, 0, s);
    fade.addColorStop(0, 'rgba(0,0,0,1)');
    fade.addColorStop(1, 'rgba(0,0,0,0)');
    g.globalCompositeOperation = 'destination-out';
    g.fillStyle = fade;
    g.fillRect(0, 0, s, s * 0.6);
  });

const glowTex = () =>
  canvasTexture(64, (g, s) => {
    const c = s / 2;
    const grad = g.createRadialGradient(c, c, 0, c, c, c);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.3, 'rgba(255,255,255,0.75)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, s, s);
  });

/** Honeycomb pattern for energy shields. */
const hexTex = () =>
  canvasTexture(256, (g, s) => {
    g.fillStyle = 'rgba(255,255,255,0.16)';
    g.fillRect(0, 0, s, s);
    g.strokeStyle = 'rgba(255,255,255,1)';
    g.lineWidth = 5;
    const r = s / 8;
    const w = Math.sqrt(3) * r;
    for (let row = -1; row < 7; row++) {
      for (let col = -1; col < 6; col++) {
        const cx = col * w + (row % 2 ? w / 2 : 0);
        const cy = row * r * 1.5;
        g.beginPath();
        for (let i = 0; i <= 6; i++) {
          const a = Math.PI / 6 + (i * Math.PI) / 3;
          const x = cx + Math.cos(a) * r * 0.92;
          const y = cy + Math.sin(a) * r * 0.92;
          if (i === 0) g.moveTo(x, y);
          else g.lineTo(x, y);
        }
        g.stroke();
      }
    }
  });

interface Particle {
  sprite: THREE.Sprite;
  vel: THREE.Vector3;
  life: number;
  max: number;
  size: number;
  gravity: number;
}

export class BattleFx {
  readonly group = new THREE.Group();
  private particles: Particle[] = [];
  private free: THREE.Sprite[] = [];
  private tweens: Tweens;
  private textures = { circle: circleTex(), slash: slashTex(), ring: ringTex(), pillar: pillarTex(), glow: glowTex(), hex: hexTex() };
  private gearGeo: THREE.BufferGeometry | null = null;
  private tickers = new Set<(dt: number) => void>();
  private gearMat: THREE.MeshToonMaterial | null = null;

  /** Honeycomb texture (shield bubbles). */
  get hexTexture(): THREE.Texture {
    return this.textures.hex;
  }

  /** Crescent slash texture. */
  get slashTexture(): THREE.Texture {
    return this.textures.slash;
  }

  /** Soft round glow texture. */
  get glowTexture(): THREE.Texture {
    return this.textures.glow;
  }

  constructor(tweens: Tweens) {
    this.tweens = tweens;
    for (let i = 0; i < 96; i++) {
      const s = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: sparkleTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
      );
      s.visible = false;
      this.group.add(s);
      this.free.push(s);
    }
  }

  burst(at: THREE.Vector3, color: THREE.ColorRepresentation, count = 10, opts: { speed?: number; size?: number; up?: number; gravity?: number; life?: number; solid?: boolean } = {}): void {
    const col = new THREE.Color(color);
    const blending = opts.solid ? THREE.NormalBlending : THREE.AdditiveBlending;
    for (let i = 0; i < count; i++) {
      const sprite = this.free.pop();
      if (!sprite) return;
      sprite.visible = true;
      const mat = sprite.material as THREE.SpriteMaterial;
      mat.color.copy(col);
      mat.blending = blending;
      mat.map = opts.solid ? this.textures.glow : sparkleTexture();
      sprite.position.copy(at);
      const dir = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.8 + (opts.up ?? 0.2), Math.random() - 0.5).normalize();
      const speed = (opts.speed ?? 2.4) * (0.5 + Math.random() * 0.7);
      const life = (opts.life ?? 0.55) * (0.7 + Math.random() * 0.6);
      this.particles.push({ sprite, vel: dir.multiplyScalar(speed), life, max: life, size: (opts.size ?? 0.28) * (0.6 + Math.random() * 0.8), gravity: opts.gravity ?? 3 });
    }
  }

  /** Rising sparkles (heal / buff). */
  rise(at: THREE.Vector3, color: THREE.ColorRepresentation, count = 8): void {
    this.burst(at, color, count, { speed: 1.1, up: 2.5, gravity: -0.6, size: 0.24, life: 0.9 });
  }

  slash(at: THREE.Vector3, color: THREE.ColorRepresentation, flip = false, big = false): void {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ map: this.textures.slash, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }),
    );
    m.position.copy(at);
    m.rotation.z = flip ? Math.PI * 0.5 : 0;
    this.group.add(m);
    const size = big ? 2.2 : 1.3;
    void this.tweens
      .run(0.28, (k) => {
        m.scale.setScalar(size * (0.6 + k * 0.5));
        (m.material as THREE.MeshBasicMaterial).opacity = 1 - k;
      }, ease.out)
      .then(() => this.disposeMesh(m));
  }

  /** Flat magic circle on the ground. */
  circle(at: THREE.Vector3, color: THREE.ColorRepresentation, radius = 0.9, duration = 0.9): void {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ map: this.textures.circle, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
    );
    m.rotation.x = -Math.PI / 2;
    m.position.set(at.x, 0.03, at.z);
    this.group.add(m);
    void this.tweens
      .run(duration, (k) => {
        const grow = Math.min(1, k * 3);
        m.scale.setScalar(radius * 2 * (0.4 + 0.6 * ease.back(grow)));
        m.rotation.z = k * 2.2;
        (m.material as THREE.MeshBasicMaterial).opacity = k < 0.7 ? 1 : 1 - (k - 0.7) / 0.3;
      }, ease.linear)
      .then(() => this.disposeMesh(m));
  }

  /** Expanding soft ring (impact / landing). */
  ring(at: THREE.Vector3, color: THREE.ColorRepresentation, radius = 1.2): void {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ map: this.textures.ring, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
    );
    m.rotation.x = -Math.PI / 2;
    m.position.set(at.x, 0.05, at.z);
    this.group.add(m);
    void this.tweens
      .run(0.5, (k) => {
        m.scale.setScalar(radius * 2 * (0.2 + k));
        (m.material as THREE.MeshBasicMaterial).opacity = 1 - k;
      }, ease.out)
      .then(() => this.disposeMesh(m));
  }

  /** Vertical light pillar (ultimate charge, heal). */
  pillar(at: THREE.Vector3, color: THREE.ColorRepresentation, height = 3, duration = 0.9, radius = 0.55): void {
    const m = new THREE.Mesh(
      new THREE.CylinderGeometry(radius, radius, height, 20, 1, true),
      new THREE.MeshBasicMaterial({ map: this.textures.pillar, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }),
    );
    m.position.set(at.x, height / 2, at.z);
    this.group.add(m);
    void this.tweens
      .run(duration, (k) => {
        m.scale.set(1 - k * 0.3, Math.min(1, k * 4), 1 - k * 0.3);
        (m.material as THREE.MeshBasicMaterial).opacity = k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4;
      }, ease.linear)
      .then(() => this.disposeMesh(m));
  }

  /** Glowing orb flying from a to b. */
  async projectile(from: THREE.Vector3, to: THREE.Vector3, color: THREE.ColorRepresentation, duration = 0.32, size = 0.16): Promise<void> {
    const m = new THREE.Mesh(new THREE.SphereGeometry(size, 12, 10), new THREE.MeshBasicMaterial({ color }));
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: sparkleTexture(), color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    halo.scale.setScalar(size * 5);
    m.add(halo);
    this.group.add(m);
    const mid = from.clone().lerp(to, 0.5);
    mid.y += 0.6;
    let lastTrail = 0;
    await this.tweens.run(
      duration,
      (k) => {
        const a = from.clone().lerp(mid, k);
        const b = mid.clone().lerp(to, k);
        m.position.copy(a.lerp(b, k));
        if (k - lastTrail > 0.12) {
          lastTrail = k;
          this.burst(m.position, color, 1, { speed: 0.3, size: 0.2, life: 0.3, gravity: 0 });
        }
      },
      ease.in,
    );
    this.disposeMesh(m);
  }

  /** Adds any object for `seconds`, updating it every frame, then removes and disposes it. */
  async spawn<T extends THREE.Object3D>(obj: T, seconds: number, update: (k: number, obj: T) => void, easing = ease.linear): Promise<void> {
    this.group.add(obj);
    await this.tweens.run(seconds, (k) => update(k, obj), easing);
    this.group.remove(obj);
    obj.traverse((o) => {
      if (o instanceof THREE.Mesh || o instanceof THREE.Sprite) {
        if (o.geometry !== this.gearGeo) o.geometry.dispose();
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of mats) if (m !== this.gearMat) m.dispose();
      }
    });
  }

  /** Keeps an object on stage until `release` (e.g. a summoned construct). */
  attach(obj: THREE.Object3D): void {
    this.group.add(obj);
  }

  /** Removes an attached object and frees its geometry and materials. */
  release(obj: THREE.Object3D): void {
    this.group.remove(obj);
    obj.traverse((o) => {
      if (o instanceof THREE.Mesh || o instanceof THREE.Sprite) {
        o.geometry.dispose();
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of mats) if (!(m instanceof THREE.ShaderMaterial)) m.dispose();
      }
    });
  }

  /** Per-frame callback until the returned function is called. */
  addTicker(fn: (dt: number) => void): () => void {
    this.tickers.add(fn);
    return () => this.tickers.delete(fn);
  }

  /** Additive glow sprite that swells and fades. */
  glow(at: THREE.Vector3, color: THREE.ColorRepresentation, size = 1, seconds = 0.45, grow = 1.6, solid = false): Promise<void> {
    const sp = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: this.textures.glow, color, transparent: true, depthWrite: false, blending: solid ? THREE.NormalBlending : THREE.AdditiveBlending }),
    );
    sp.position.copy(at);
    sp.renderOrder = 4;
    return this.spawn(sp, seconds, (k) => {
      sp.scale.setScalar(size * (0.5 + k * grow));
      sp.material.opacity = k < 0.25 ? k / 0.25 : 1 - (k - 0.25) / 0.75;
    });
  }

  /** Glowing line between two points that fades out. */
  beam(from: THREE.Vector3, to: THREE.Vector3, color: THREE.ColorRepresentation, width = 0.06, seconds = 0.5): Promise<void> {
    const len = from.distanceTo(to);
    const m = new THREE.Mesh(
      new THREE.CylinderGeometry(width, width, len, 8, 1, true),
      new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false }),
    );
    m.position.copy(from).lerp(to, 0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize());
    return this.spawn(m, seconds, (k) => {
      const w = k < 0.2 ? k / 0.2 : 1;
      m.scale.set(w * (1 - k * 0.6), 1, w * (1 - k * 0.6));
      m.material.opacity = 1 - k;
    });
  }

  /** Honeycomb dome that pops up around a point. */
  hexDome(at: THREE.Vector3, color: THREE.ColorRepresentation, radius = 0.8, seconds = 0.7): Promise<void> {
    const m = new THREE.Mesh(
      new THREE.SphereGeometry(1, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.62),
      new THREE.MeshBasicMaterial({ map: this.textures.hex, color, transparent: true, depthWrite: false, side: THREE.DoubleSide }),
    );
    m.position.set(at.x, 0.02, at.z);
    return this.spawn(m, seconds, (k) => {
      const g = Math.min(1, k * 3.5);
      m.scale.setScalar(radius * ease.back(g));
      m.rotation.y = k * 0.8;
      m.material.opacity = k < 0.6 ? 0.95 : 0.95 * (1 - (k - 0.6) / 0.4);
    });
  }

  /** Little brass gears flying out of an impact. */
  gears(at: THREE.Vector3, count = 4, color: THREE.ColorRepresentation = 0xe3b24f): void {
    this.gearGeo ??= gear(0.07, 8, 0.025);
    this.gearMat ??= toonMaterial({ color });
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(this.gearGeo, this.gearMat);
      m.position.copy(at);
      const vel = new THREE.Vector3((Math.random() - 0.5) * 2.4, 1.6 + Math.random() * 1.6, (Math.random() - 0.5) * 2.4);
      const spin = new THREE.Vector3(Math.random() * 12, Math.random() * 12, Math.random() * 12);
      const start = at.clone();
      const s0 = 0.7 + Math.random() * 0.6;
      void this.spawn(m, 0.7, (k) => {
        const t = k * 0.7;
        m.position.set(start.x + vel.x * t, start.y + vel.y * t - 4.5 * t * t, start.z + vel.z * t);
        m.rotation.set(spin.x * t, spin.y * t, spin.z * t);
        m.scale.setScalar(s0 * (k < 0.75 ? 1 : 1 - (k - 0.75) / 0.25));
      });
    }
  }

  /** Fiery explosion: flash, flames, embers and a shock ring (saturated so it reads on the pastel field). */
  fireBurst(at: THREE.Vector3, scale = 1): void {
    void this.glow(at, 0xff6a2a, 1.5 * scale, 0.6, 1.3, true);
    void this.glow(at, 0xffc44a, 0.9 * scale, 0.45, 1.6, true);
    void this.glow(at, 0xfff2c0, 0.8 * scale, 0.3, 1.4);
    this.burst(at, 0xff5a24, Math.round(7 * scale), { speed: 3 * scale, size: 0.36, up: 0.6, gravity: -1.5, life: 0.6, solid: true });
    this.burst(at, 0xffb347, Math.round(5 * scale), { speed: 2.2 * scale, size: 0.26, up: 1.2, gravity: -2.5, life: 0.75, solid: true });
    this.ring(new THREE.Vector3(at.x, 0, at.z), 0xff8a3a, 0.9 * scale);
  }

  /** Rising embers. */
  embers(at: THREE.Vector3, count = 6, color: THREE.ColorRepresentation = 0xff7a2a): void {
    this.burst(at, color, count, { speed: 0.9, up: 2.6, gravity: -1.2, size: 0.17, life: 0.9, solid: true });
  }

  private disposeMesh(m: THREE.Mesh): void {
    this.group.remove(m);
    m.geometry.dispose();
    (m.material as THREE.Material).dispose();
    for (const child of m.children) {
      if (child instanceof THREE.Sprite) child.material.dispose();
    }
  }

  /** Frees what the effects own (textures, shared gear geometry); call when the battle scene is torn down. */
  dispose(): void {
    this.tickers.clear();
    for (const t of Object.values(this.textures)) t.dispose();
    this.gearGeo?.dispose();
    this.gearMat?.dispose();
    this.gearGeo = null;
    this.gearMat = null;
  }

  update(dt: number): void {
    for (const fn of this.tickers) fn(dt);
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        p.sprite.visible = false;
        this.free.push(p.sprite);
        this.particles.splice(i, 1);
        continue;
      }
      p.vel.y -= p.gravity * dt;
      p.vel.multiplyScalar(1 - dt * 1.5);
      p.sprite.position.addScaledVector(p.vel, dt);
      const k = p.life / p.max;
      p.sprite.scale.setScalar(p.size * (0.4 + k * 0.8));
      (p.sprite.material as THREE.SpriteMaterial).opacity = Math.min(1, k * 1.6);
    }
  }
}
