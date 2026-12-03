import * as THREE from 'three';
import type { World } from '../world/World';
import type { DamageInfo, Team } from '../content/types';
import { collectStylized, disposeObject, setFlash, type StylizedMaterial } from '../render/materials';
import { dampFactor } from '../core/math';

let nextId = 1;

/**
 * Base class for everything that lives in a world and can move, collide or be
 * hit: the player, enemies, bosses, training dummies and pickups.
 * Position lives on `object.position` (y = ground height of the entity).
 */
export abstract class Entity {
  readonly id = nextId++;
  readonly object = new THREE.Group();
  world!: World;

  team: Team = 'neutral';
  radius = 0.5;
  height = 1.8;
  mass = 1;
  /** Pushes / is pushed by other solid entities. */
  solid = true;
  /** Can be hit by attacks and selected by auto-aim. */
  targetable = true;

  maxHp = 1;
  hp = 1;
  alive = true;
  /** Flagged for removal at the end of the frame. */
  removed = false;
  /** Seconds of invulnerability left. */
  invulnerable = 0;

  readonly velocity = new THREE.Vector3();
  readonly knock = new THREE.Vector3();
  /** Facing yaw (model forward = +Z rotated by yaw). */
  facing = 0;

  protected flash = 0;
  protected flashColor = new THREE.Color(1, 1, 1);
  protected materials: StylizedMaterial[] = [];
  /** Display health bar above the head. */
  showHealthBar = false;
  /** Seconds since last damaged (health bars fade). */
  lastHitAge = 99;
  displayName = '';

  get position(): THREE.Vector3 {
    return this.object.position;
  }

  init(world: World): void {
    this.world = world;
    world.scene.add(this.object);
    this.materials = collectStylized(this.object);
    this.onAdded();
  }

  /** Refresh material list after the model changes. */
  protected refreshMaterials(): void {
    this.materials = collectStylized(this.object);
  }

  protected onAdded(): void {}

  update(dt: number): void {
    this.lastHitAge += dt;
    if (this.invulnerable > 0) this.invulnerable -= dt;
    if (this.flash > 0) {
      this.flash = Math.max(0, this.flash - dt * 6);
      setFlash(this.materials, this.flash * this.flash, this.flashColor);
    }
  }

  /** Integrate velocity + knockback through world collision. */
  protected integrate(dt: number, knockDecay = 9): void {
    const dx = (this.velocity.x + this.knock.x) * dt;
    const dz = (this.velocity.z + this.knock.z) * dt;
    if (dx !== 0 || dz !== 0) this.world.collision.moveCircle(this.object.position, this.radius, dx, dz);
    const k = 1 - dampFactor(knockDecay, dt);
    this.knock.multiplyScalar(k);
    if (this.knock.lengthSq() < 1e-4) this.knock.set(0, 0, 0);
  }

  /** Can this entity take damage right now? */
  canBeHit(): boolean {
    return this.alive && this.targetable && this.invulnerable <= 0;
  }

  /**
   * Apply already-resolved damage (called by Combat). Returns the amount
   * actually applied.
   */
  receiveDamage(info: DamageInfo): number {
    if (!this.canBeHit()) return 0;
    const amount = Math.max(0, info.amount);
    this.hp = Math.max(0, this.hp - amount);
    this.lastHitAge = 0;
    this.flash = 1;
    if (info.knockback && info.direction) {
      const k = info.knockback / Math.max(0.3, this.mass);
      this.knock.x += info.direction.x * k;
      this.knock.z += info.direction.z * k;
    }
    this.onDamaged(info, amount);
    if (this.hp <= 0 && this.alive) {
      this.alive = false;
      this.onDeath(info);
    }
    return amount;
  }

  heal(amount: number): number {
    if (!this.alive) return 0;
    const before = this.hp;
    this.hp = Math.min(this.maxHp, this.hp + amount);
    return this.hp - before;
  }

  protected onDamaged(_info: DamageInfo, _amount: number): void {}
  protected onDeath(_info: DamageInfo): void {}

  /** Height above the entity's feet for overhead UI. */
  get headHeight(): number {
    return this.height + 0.4;
  }

  dispose(): void {
    this.object.removeFromParent();
    disposeObject(this.object);
  }
}
