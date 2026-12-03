import * as THREE from 'three';
import type { World } from '../world/World';
import type { Entity } from '../entities/Entity';
import type { Team } from '../content/types';
import type { Trail } from '../fx/Trail';
import { glowTexture } from '../render/textures';
import { Shape } from '../fx/Particles';

export interface ProjectileStyle {
  color: number;
  core: number;
  size: number;
  glowSize: number;
  trailWidth: number;
  trailSegments: number;
  /** Sparkle particles emitted per second along the path. */
  sparkleRate: number;
  /** Impact burst particle count. */
  impact: number;
  /** Shape of the core: orb (sphere) or shard (elongated). */
  form?: 'orb' | 'shard' | 'tome';
}

export interface ProjectileSpec {
  team: Team;
  source: Entity | null;
  position: THREE.Vector3;
  direction: THREE.Vector3;
  speed: number;
  damage: number;
  radius: number;
  life: number;
  element: string;
  style: ProjectileStyle;
  knockback?: number;
  pierce?: number;
  hitStop?: number;
  shake?: number;
  homing?: { target: Entity | null; turnRate: number };
  /** Angular velocity around Y (rad/s) — curving / spiral shots. */
  curve?: number;
  /** Speed change per second (negative = slows). */
  accel?: number;
  minSpeed?: number;
  /** Seconds before the projectile can hit anything (spawn grace). */
  armTime?: number;
  onHit?: (p: Projectile, target: Entity) => void;
  onExpire?: (p: Projectile, hitWall: boolean) => void;
}

export class Projectile {
  active = false;
  readonly pos = new THREE.Vector3();
  readonly vel = new THREE.Vector3();
  spec!: ProjectileSpec;
  age = 0;
  pierceLeft = 0;
  hitIds = new Set<number>();
  readonly group = new THREE.Group();
  readonly core: THREE.Mesh;
  readonly glow: THREE.Sprite;
  trail: Trail | null = null;
  sparkleAcc = 0;
  spin = 0;

  constructor(orbGeom: THREE.BufferGeometry) {
    this.core = new THREE.Mesh(orbGeom, new THREE.MeshBasicMaterial({ fog: false }));
    this.glow = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: glowTexture(), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false }),
    );
    this.glow.renderOrder = 7;
    this.group.add(this.core, this.glow);
    this.group.visible = false;
  }
}

const tmp = new THREE.Vector3();

/** Pooled projectile simulation + visuals for both teams. */
export class ProjectileSystem {
  readonly group = new THREE.Group();
  private pool: Projectile[] = [];
  private orbGeom = new THREE.IcosahedronGeometry(1, 2);
  private shardGeom: THREE.BufferGeometry;
  private tomeGeom = new THREE.BoxGeometry(1.4, 0.45, 1.1);
  /** Projectile flight height above the floor. */
  static readonly HEIGHT = 1.15;

  constructor(private world: World) {
    this.shardGeom = new THREE.OctahedronGeometry(1, 0);
    this.shardGeom.scale(0.55, 0.55, 1.6);
  }

  get active(): Projectile[] {
    return this.pool.filter((p) => p.active);
  }

  spawn(spec: ProjectileSpec): Projectile {
    let p = this.pool.find((x) => !x.active);
    if (!p) {
      p = new Projectile(this.orbGeom);
      this.pool.push(p);
      this.group.add(p.group);
    }
    p.active = true;
    p.spec = spec;
    p.age = 0;
    p.pierceLeft = spec.pierce ?? 0;
    p.hitIds.clear();
    p.sparkleAcc = 0;
    p.spin = 0;
    p.pos.copy(spec.position);
    p.vel.set(spec.direction.x, 0, spec.direction.z).normalize().multiplyScalar(spec.speed);
    const s = spec.style;
    const form = s.form ?? 'orb';
    p.core.geometry = form === 'shard' ? this.shardGeom : form === 'tome' ? this.tomeGeom : this.orbGeom;
    (p.core.material as THREE.MeshBasicMaterial).color.set(s.core).multiplyScalar(form === 'tome' ? 1.2 : 2.4);
    p.core.scale.setScalar(s.size);
    (p.glow.material as THREE.SpriteMaterial).color.set(s.color).multiplyScalar(2);
    p.glow.scale.setScalar(s.glowSize);
    p.group.visible = true;
    p.group.position.copy(p.pos);
    if (s.trailWidth > 0) {
      p.trail = this.world.fx.acquireTrail(s.trailSegments, s.trailWidth, s.color, 1.8, s.core);
      p.trail.reset(p.pos);
    } else p.trail = null;
    this.orient(p);
    return p;
  }

  private orient(p: Projectile): void {
    const form = p.spec.style.form ?? 'orb';
    if (form === 'orb') return;
    tmp.copy(p.pos).add(p.vel);
    p.core.lookAt(tmp);
    if (form === 'tome') {
      p.core.rotateY(p.spin);
    }
  }

  update(dt: number): void {
    const world = this.world;
    for (const p of this.pool) {
      if (!p.active) continue;
      const s = p.spec;
      p.age += dt;
      // steering
      if (s.homing?.target && s.homing.target.alive) {
        const t = s.homing.target;
        const desired = tmp.set(t.position.x - p.pos.x, 0, t.position.z - p.pos.z);
        const cur = Math.atan2(p.vel.x, p.vel.z);
        const want = Math.atan2(desired.x, desired.z);
        let diff = want - cur;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        const maxTurn = s.homing.turnRate * dt;
        const turn = Math.max(-maxTurn, Math.min(maxTurn, diff));
        const speed = Math.hypot(p.vel.x, p.vel.z);
        const a = cur + turn;
        p.vel.set(Math.sin(a) * speed, 0, Math.cos(a) * speed);
      }
      if (s.curve) {
        const speed = Math.hypot(p.vel.x, p.vel.z);
        const a = Math.atan2(p.vel.x, p.vel.z) + s.curve * dt;
        p.vel.set(Math.sin(a) * speed, 0, Math.cos(a) * speed);
      }
      if (s.accel) {
        const speed = Math.hypot(p.vel.x, p.vel.z);
        const ns = Math.max(s.minSpeed ?? 0.5, speed + s.accel * dt);
        p.vel.multiplyScalar(ns / Math.max(1e-4, speed));
      }
      p.pos.addScaledVector(p.vel, dt);
      p.spin += dt * 8;
      p.group.position.copy(p.pos);
      this.orient(p);
      // gentle pulse
      const pulse = 1 + Math.sin(p.age * 30) * 0.08;
      p.glow.scale.setScalar(s.style.glowSize * pulse);
      p.trail?.push(p.pos);
      // sparkles along the path
      p.sparkleAcc += dt * s.style.sparkleRate;
      while (p.sparkleAcc >= 1) {
        p.sparkleAcc -= 1;
        world.fx.emit(p.pos.x + (Math.random() - 0.5) * 0.2, p.pos.y + (Math.random() - 0.5) * 0.2, p.pos.z + (Math.random() - 0.5) * 0.2, s.style.color, {
          vx: -p.vel.x * 0.08 + (Math.random() - 0.5),
          vy: (Math.random() - 0.3) * 1.2,
          vz: -p.vel.z * 0.08 + (Math.random() - 0.5),
          life: 0.35 + Math.random() * 0.25,
          size: s.style.size * (0.6 + Math.random() * 0.6),
          sizeEnd: 0.02,
          intensity: 2.2,
          shape: Math.random() < 0.4 ? Shape.Sparkle : Shape.Soft,
        });
      }
      // wall collision
      if (world.collision.isBlocked(p.pos.x, p.pos.z)) {
        this.expire(p, true);
        continue;
      }
      // entity collision
      if (p.age >= (s.armTime ?? 0)) {
        for (const e of world.entities) {
          if (!e.alive || !e.targetable || e.team === s.team || e.team === 'neutral') continue;
          if (p.hitIds.has(e.id)) continue;
          const dx = e.position.x - p.pos.x;
          const dz = e.position.z - p.pos.z;
          const r = e.radius + s.radius;
          if (dx * dx + dz * dz > r * r) continue;
          p.hitIds.add(e.id);
          if (!e.canBeHit()) continue; // dodging: pass through without consuming
          const dir = tmp.copy(p.vel).setY(0).normalize();
          world.combat.deal(e, {
            amount: s.damage,
            source: s.source,
            element: s.element,
            knockback: s.knockback ?? 0,
            direction: dir.clone(),
            hitStop: s.hitStop,
            shake: s.shake,
            point: p.pos.clone(),
          });
          s.onHit?.(p, e);
          this.impactFx(p);
          if (p.pierceLeft-- <= 0) {
            this.expire(p, false, false);
            break;
          }
        }
        if (!p.active) continue;
      }
      if (p.age >= s.life) this.expire(p, false);
    }
  }

  private impactFx(p: Projectile): void {
    const s = p.spec.style;
    const fx = this.world.fx;
    fx.burst(p.pos, { count: s.impact, color: s.color, speed: 5, size: s.size * 1.1, life: 0.4, intensity: 2.4, shape: Shape.Sparkle });
    fx.flash(p.pos, s.color, s.glowSize * 1.8, 0.16, 2.4);
  }

  expire(p: Projectile, hitWall: boolean, fx = true): void {
    if (!p.active) return;
    p.active = false;
    p.group.visible = false;
    p.trail?.release(0.18);
    p.trail = null;
    if (fx) {
      const s = p.spec.style;
      this.world.fx.burst(p.pos, { count: Math.ceil(s.impact * 0.6), color: s.color, speed: hitWall ? 4 : 2, size: s.size, life: 0.35, intensity: 2 });
      this.world.fx.flash(p.pos, s.color, s.glowSize * 1.2, 0.14, 2);
    }
    p.spec.onExpire?.(p, hitWall);
  }

  /** Remove all projectiles of a team (boss death, room reset). */
  clear(team?: Team): void {
    for (const p of this.pool) if (p.active && (!team || p.spec.team === team)) this.expire(p, false);
  }

  dispose(): void {
    for (const p of this.pool) {
      (p.core.material as THREE.Material).dispose();
      (p.glow.material as THREE.Material).dispose();
    }
    this.orbGeom.dispose();
    this.shardGeom.dispose();
    this.tomeGeom.dispose();
  }
}
