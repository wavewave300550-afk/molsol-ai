import * as THREE from 'three';
import { Enemy } from '../entities/Enemy';
import { GloomlingModel } from '../models/EnemyModels';
import type { EnemyDef } from '../content/types';
import { dir2D, rand } from '../core/math';
import { Shape } from '../fx/Particles';

const tmp = new THREE.Vector3();

/**
 * Gloomling: fragile, fast swarmer. Circles in, crouches (telegraph), then
 * pounces in a straight line. Dodge sideways or blast them mid-air.
 */
export class Gloomling extends Enemy {
  private model = new GloomlingModel();
  private attackCooldown = rand(0.6, 1.4);
  private leapDir = new THREE.Vector3();
  private leapHit = false;
  private orbitAngle = Math.random() * Math.PI * 2;

  constructor(at: THREE.Vector3) {
    super();
    this.displayName = 'Gloomling';
    this.position.set(at.x, 0, at.z);
    this.maxHp = this.hp = 36;
    this.radius = 0.45;
    this.height = 1.0;
    this.mass = 0.6;
    this.speed = 5.2;
    this.poise = 8;
    this.spawnDuration = 0.7;
    this.dropChance = 0.12;
    this.object.add(this.model.root);
    this.setState('chase');
  }

  protected think(dt: number): void {
    const p = this.player.position;
    const d = this.distToPlayer();
    this.attackCooldown -= dt;
    switch (this.state) {
      case 'chase': {
        // approach from a personal angle so packs surround instead of stacking
        this.orbitAngle += dt * 0.4 * this.strafeSign;
        const off = d > 4 ? Math.min(2.2, d * 0.25) : 0;
        const gx = p.x + Math.cos(this.orbitAngle) * off;
        const gz = p.z + Math.sin(this.orbitAngle) * off;
        this.moveToward(gx, gz, this.speed, dt, 8);
        this.faceVelocity(14, dt);
        if (d < 3.6 && this.attackCooldown <= 0 && this.canSeePlayer()) {
          this.setState('windup');
          this.world.game.audio.play('gloomWindup', { pitch: rand(0.9, 1.2) });
        }
        break;
      }
      case 'windup': {
        this.stop(dt, 14);
        this.faceToward(p.x, p.z, 16, dt);
        if (this.stateTime >= 0.42) {
          dir2D(this.position, p, this.leapDir);
          this.leapHit = false;
          this.setState('leap');
          this.world.game.audio.play('lunge', { pitch: rand(1.1, 1.3) });
        }
        break;
      }
      case 'leap': {
        this.velocity.copy(this.leapDir).multiplyScalar(12.5);
        if (!this.leapHit && this.player.canBeHit() && this.playerInCircle(this.position.x, this.position.z, this.radius + 0.25)) {
          this.leapHit = true;
          this.world.combat.deal(this.player, {
            amount: 9,
            source: this,
            element: 'arcane',
            knockback: 7,
            direction: this.leapDir.clone(),
            shake: 0.15,
          });
        }
        if (this.stateTime >= 0.26) {
          this.setState('recover');
          this.world.fx.burst(tmp.copy(this.position).setY(0.1), { count: 6, color: 0x6a5a8a, speed: 2, size: 0.4, life: 0.4, flat: 0.2, additive: false });
        }
        break;
      }
      case 'recover': {
        this.stop(dt, 8);
        if (this.stateTime >= 0.55) {
          this.attackCooldown = rand(1.1, 1.9);
          this.setState('chase');
        }
        break;
      }
    }
  }

  protected onStagger(): void {
    if (this.state === 'windup' || this.state === 'leap') {
      this.attackCooldown = rand(0.6, 1.0);
      this.setState('chase');
    }
  }

  protected animate(dt: number): void {
    const speed = Math.hypot(this.velocity.x, this.velocity.z);
    this.model.update(dt, {
      speed: this.state === 'leap' ? 0 : speed,
      windup: this.state === 'windup' ? Math.min(1, this.stateTime / 0.42) : 0,
      leap: this.state === 'leap' ? Math.min(1, this.stateTime / 0.26) : 0,
      hurt: this.staggerTime > 0 ? 1 : 0,
    });
    if (this.state === 'windup' && Math.random() < dt * 20) {
      this.world.fx.emit(this.position.x, 0.5, this.position.z, 0xffd35a, { vy: 1.2, life: 0.3, size: 0.15, shape: Shape.Sparkle, intensity: 2.5 });
    }
  }

  protected animateDeath(dt: number, k: number): void {
    this.animate(dt);
    this.model.root.scale.setScalar(1 - k * 0.5);
  }
}

export const GloomlingDef: EnemyDef = {
  id: 'gloomling',
  name: 'Gloomling',
  create: (_world, pos) => new Gloomling(pos),
};
