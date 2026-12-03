import * as THREE from 'three';
import { Entity } from './Entity';
import { DummyModel } from '../models/EnemyModels';
import type { DamageInfo } from '../content/types';

/** Indestructible practice target for the hub. Resets after a short rest. */
export class TrainingDummy extends Entity {
  private model = new DummyModel();

  constructor(at: THREE.Vector3, facing = 0) {
    super();
    this.team = 'enemy';
    this.displayName = 'Training Dummy';
    this.radius = 0.5;
    this.height = 2.2;
    this.mass = 1000;
    this.maxHp = this.hp = 500;
    this.showHealthBar = true;
    this.position.set(at.x, 0, at.z);
    this.facing = facing;
    this.object.rotation.y = facing;
    this.object.add(this.model.root);
  }

  receiveDamage(info: DamageInfo): number {
    const applied = super.receiveDamage({ ...info, knockback: 0 });
    if (!this.alive || this.hp <= 0) {
      this.alive = true;
      this.hp = this.maxHp;
    }
    this.model.hit(Math.min(2, 0.4 + applied / 25));
    this.world.game.audio.play('dummyHit', { pitch: 0.9 + Math.random() * 0.3 });
    return applied;
  }

  update(dt: number): void {
    super.update(dt);
    this.model.update(dt);
    if (this.lastHitAge > 3 && this.hp < this.maxHp) this.hp = Math.min(this.maxHp, this.hp + dt * 400);
  }
}
