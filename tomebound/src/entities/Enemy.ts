import * as THREE from 'three';
import { Entity } from './Entity';
import type { DamageInfo } from '../content/types';
import { setDissolve } from '../render/materials';
import { dampAngle, dampFactor, yawFromDir } from '../core/math';
import { Shape } from '../fx/Particles';
import { CORRUPTION } from '../models/EnemyModels';
import { HealOrb } from './HealOrb';

const tmp = new THREE.Vector3();
const flow = { x: 0, z: 0 };
const dissolveColor = new THREE.Color(CORRUPTION.glow).multiplyScalar(1.2);
const hitFlash = new THREE.Color(1.2, 1.1, 1.3);

/**
 * Shared enemy behaviour: summoning entrance, navigation (direct steering with
 * line of sight, flow-field descent without), stagger, death dissolve and
 * loot. Concrete enemies implement `think` (AI) and `animate` (model).
 */
export abstract class Enemy extends Entity {
  state = 'idle';
  stateTime = 0;
  speed = 3;
  /** Seconds of summoning entrance. */
  protected spawnDuration = 0.9;
  protected spawnTime = 0;
  protected spawning = true;
  protected dyingTime = 0;
  protected deathDuration = 0.85;
  protected staggerTime = 0;
  /** Damage that must land within a short window to stagger (0 = always). */
  protected poise = 12;
  /** While true, hits never interrupt (heavy attack wind-ups). */
  protected superArmor = false;
  protected dropChance = 0.16;
  readonly isBoss: boolean = false;
  /** Invoked once on death (encounter bookkeeping). */
  onKilled: ((e: Enemy) => void) | null = null;
  protected strafeSign = Math.random() < 0.5 ? -1 : 1;
  private hitSoundCooldown = 0;

  constructor() {
    super();
    this.team = 'enemy';
    this.showHealthBar = true;
  }

  protected onAdded(): void {
    this.spawnTime = 0;
    this.spawning = this.spawnDuration > 0;
    this.targetable = !this.spawning;
    if (this.spawning) {
      setDissolve(this.materials, 1, dissolveColor);
      this.world.fx.runeCircle(this.position, CORRUPTION.glow, this.radius * 2.6, this.spawnDuration + 0.4, 2.2, 2);
      this.world.fx.burst(tmp.copy(this.position).setY(0.3), { count: 14, color: CORRUPTION.glow, speed: 2, up: 2, size: 0.3, life: 0.8, drag: 1 });
    }
  }

  get player() {
    return this.world.player;
  }

  distToPlayer(): number {
    const p = this.player.position;
    return Math.hypot(p.x - this.position.x, p.z - this.position.z);
  }

  canSeePlayer(): boolean {
    const p = this.player.position;
    return this.world.collision.lineOfSight(this.position.x, this.position.z, p.x, p.z);
  }

  setState(s: string): void {
    this.state = s;
    this.stateTime = 0;
  }

  update(dt: number): void {
    super.update(dt);
    this.hitSoundCooldown -= dt;
    if (!this.alive) {
      this.dyingTime += dt;
      const k = Math.min(1, this.dyingTime / this.deathDuration);
      setDissolve(this.materials, 0.05 + k * 0.95, dissolveColor);
      this.velocity.multiplyScalar(1 - dampFactor(6, dt));
      this.integrate(dt);
      this.animateDeath(dt, k);
      if (Math.random() < dt * 30) {
        this.world.fx.emit(this.position.x + (Math.random() - 0.5) * this.radius * 2, Math.random() * this.height, this.position.z + (Math.random() - 0.5) * this.radius * 2, CORRUPTION.glow, {
          vy: 1.5,
          life: 0.6,
          size: 0.2,
          intensity: 2.5,
          shape: Shape.Sparkle,
        });
      }
      if (k >= 1) this.removed = true;
      return;
    }
    if (this.spawning) {
      this.spawnTime += dt;
      const k = Math.min(1, this.spawnTime / this.spawnDuration);
      setDissolve(this.materials, 1 - k, dissolveColor);
      this.object.position.y = 0;
      this.animate(dt);
      if (k >= 1) {
        this.spawning = false;
        this.targetable = true;
        setDissolve(this.materials, 0);
        this.onSpawned();
      }
      return;
    }
    if (this.staggerTime > 0) {
      this.staggerTime -= dt;
      this.velocity.multiplyScalar(1 - dampFactor(10, dt));
      this.integrate(dt);
      this.animate(dt);
      return;
    }
    this.stateTime += dt;
    if (this.player.alive) this.think(dt);
    else this.idleAround(dt);
    this.integrate(dt);
    this.object.rotation.y = this.facing;
    this.animate(dt);
  }

  protected onSpawned(): void {}

  /** AI decision-making; set velocity / facing / state. */
  protected abstract think(dt: number): void;
  /** Drive the model from current state. */
  protected abstract animate(dt: number): void;
  protected animateDeath(dt: number, _k: number): void {
    this.animate(dt);
  }

  protected idleAround(dt: number): void {
    this.velocity.multiplyScalar(1 - dampFactor(5, dt));
  }

  /**
   * Steer toward a point at `speed`: straight line when the path is clear,
   * otherwise descend the player flow field. Returns distance to the goal.
   */
  protected moveToward(x: number, z: number, speed: number, dt: number, accel = 10): number {
    const dx = x - this.position.x;
    const dz = z - this.position.z;
    const d = Math.hypot(dx, dz);
    let vx = 0;
    let vz = 0;
    if (d > 0.05) {
      if (this.world.collision.clearPath(this.position.x, this.position.z, x, z, this.radius * 0.9)) {
        vx = dx / d;
        vz = dz / d;
      } else if (this.world.flow.sample(this.position.x, this.position.z, flow)) {
        vx = flow.x;
        vz = flow.z;
      } else {
        vx = dx / d;
        vz = dz / d;
      }
    }
    const f = dampFactor(accel, dt);
    this.velocity.x += (vx * speed - this.velocity.x) * f;
    this.velocity.z += (vz * speed - this.velocity.z) * f;
    return d;
  }

  protected stop(dt: number, rate = 10): void {
    const f = dampFactor(rate, dt);
    this.velocity.x -= this.velocity.x * f;
    this.velocity.z -= this.velocity.z * f;
  }

  protected faceToward(x: number, z: number, rate: number, dt: number): void {
    const dx = x - this.position.x;
    const dz = z - this.position.z;
    if (dx * dx + dz * dz < 1e-4) return;
    this.facing = dampAngle(this.facing, yawFromDir(dx, dz), rate, dt);
  }

  protected faceVelocity(rate: number, dt: number): void {
    if (this.velocity.lengthSq() > 0.25) this.facing = dampAngle(this.facing, yawFromDir(this.velocity.x, this.velocity.z), rate, dt);
  }

  /** Whether the player is inside a circle (for melee hit checks). */
  protected playerInCircle(cx: number, cz: number, r: number): boolean {
    const p = this.player.position;
    const rr = r + this.player.radius;
    return (p.x - cx) ** 2 + (p.z - cz) ** 2 <= rr * rr;
  }

  /** Interrupt hook: cancel telegraphs etc. */
  protected onStagger(): void {}

  protected onDamaged(info: DamageInfo, amount: number): void {
    this.flashColor.copy(hitFlash);
    const game = this.world.game;
    if (this.hitSoundCooldown <= 0) {
      game.audio.play('enemyHit', { pitch: 0.9 + Math.random() * 0.25 });
      this.hitSoundCooldown = 0.05;
    }
    if (!this.superArmor && this.alive && (info.stagger || amount >= this.poise)) {
      this.staggerTime = info.stagger ? 0.32 : 0.18;
      this.onStagger();
    }
    const pt = info.point ?? tmp.copy(this.position).setY(this.height * 0.6);
    this.world.fx.burst(pt, { count: 6, color: 0xffd0f6, speed: 4, size: 0.18, life: 0.25, shape: Shape.Sparkle });
  }

  protected onDeath(info: DamageInfo): void {
    this.targetable = false;
    this.solid = false;
    this.dyingTime = 0;
    this.onStagger();
    const fx = this.world.fx;
    const c = tmp.copy(this.position).setY(this.height * 0.5);
    fx.burst(c, { count: 26, color: CORRUPTION.glow, speed: 6, size: 0.35, life: 0.7, up: 0.4, shape: Shape.Sparkle });
    fx.burst(c, { count: 12, color: 0x1a0f2e, speed: 3, size: 0.9, sizeEnd: 1.4, life: 0.9, up: 0.5, additive: false, drag: 3 });
    fx.flash(c, CORRUPTION.glow, this.radius * 4, 0.25, 2);
    fx.light(c, CORRUPTION.glow, 12, 7, 0.3);
    if (info.direction) this.velocity.copy(info.direction).multiplyScalar(4);
    this.world.game.audio.play('enemyDeath', { pitch: 1.4 - Math.min(0.7, this.radius * 0.4) });
    this.world.game.events.emit('death', { entity: this });
    if (Math.random() < this.dropChance) this.world.add(new HealOrb(this.position, 14));
    this.onKilled?.(this);
  }
}
