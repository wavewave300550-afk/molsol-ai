import * as THREE from 'three';
import { ease, Tweens } from '../../core/tween';
import { sparkleTexture } from '../materials';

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
  private textures = { circle: circleTex(), slash: slashTex(), ring: ringTex(), pillar: pillarTex() };

  constructor(tweens: Tweens) {
    this.tweens = tweens;
    for (let i = 0; i < 64; i++) {
      const s = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: sparkleTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
      );
      s.visible = false;
      this.group.add(s);
      this.free.push(s);
    }
  }

  burst(at: THREE.Vector3, color: THREE.ColorRepresentation, count = 10, opts: { speed?: number; size?: number; up?: number; gravity?: number; life?: number } = {}): void {
    const col = new THREE.Color(color);
    for (let i = 0; i < count; i++) {
      const sprite = this.free.pop();
      if (!sprite) return;
      sprite.visible = true;
      (sprite.material as THREE.SpriteMaterial).color.copy(col);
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
      .then(() => this.dispose(m));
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
      .then(() => this.dispose(m));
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
      .then(() => this.dispose(m));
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
      .then(() => this.dispose(m));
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
    this.dispose(m);
  }

  private dispose(m: THREE.Mesh): void {
    this.group.remove(m);
    m.geometry.dispose();
    (m.material as THREE.Material).dispose();
    for (const child of m.children) {
      if (child instanceof THREE.Sprite) child.material.dispose();
    }
  }

  update(dt: number): void {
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
