import * as THREE from 'three';
import { Enemy } from '../entities/Enemy';
import { TomeguardModel, CORRUPTION } from '../models/EnemyModels';
import type { EnemyDef } from '../content/types';
import type { TelegraphHandle } from '../fx/Telegraphs';
import { dir2D, rand } from '../core/math';
import { Shape } from '../fx/Particles';

const tmp = new THREE.Vector3();
const WINDUP = 0.95;
const SLAM_RADIUS = 2.7;
const SLAM_REACH = 1.8;

/**
 * Tomeguard: a slow, durable golem of stacked tomes. Raises both fists (with
 * a ground telegraph that fills up) and slams. Super armour during the wind-up
 * means you must dodge — but its recovery is a long punish window.
 */
export class Tomeguard extends Enemy {
  private model = new TomeguardModel();
  private attackCooldown = rand(0.5, 1.2);
  private tele: TelegraphHandle | null = null;
  private slamCenter = new THREE.Vector3();

  constructor(at: THREE.Vector3) {
    super();
    this.displayName = 'Tomeguard';
    this.position.set(at.x, 0, at.z);
    this.maxHp = this.hp = 230;
    this.radius = 0.95;
    this.height = 2.9;
    this.mass = 5;
    this.speed = 2.6;
    this.poise = 40;
    this.spawnDuration = 1.1;
    this.dropChance = 0.6;
    this.object.add(this.model.root);
    this.setState('chase');
  }

  protected think(dt: number): void {
    const p = this.player.position;
    const d = this.distToPlayer();
    this.attackCooldown -= dt;
    switch (this.state) {
      case 'chase': {
        this.moveToward(p.x, p.z, this.speed, dt, 5);
        this.faceToward(p.x, p.z, 5, dt);
        if (d < SLAM_REACH + SLAM_RADIUS * 0.75 && this.attackCooldown <= 0 && this.canSeePlayer()) this.beginWindup();
        break;
      }
      case 'windup': {
        this.stop(dt, 10);
        // tracks the player only early in the wind-up
        if (this.stateTime < WINDUP * 0.45) {
          this.faceToward(p.x, p.z, 4, dt);
          this.updateSlamCenter();
          if (this.tele) this.tele.mesh.position.set(this.slamCenter.x, 0.04, this.slamCenter.z);
        }
        if (this.stateTime >= WINDUP) this.slam();
        break;
      }
      case 'slam': {
        this.stop(dt, 20);
        if (this.stateTime >= 0.15) this.setState('recover');
        break;
      }
      case 'recover': {
        this.stop(dt, 8);
        if (this.stateTime >= 1.0) {
          this.attackCooldown = rand(0.8, 1.5);
          this.setState('chase');
        }
        break;
      }
    }
  }

  private updateSlamCenter(): void {
    this.slamCenter.set(this.position.x + Math.sin(this.facing) * SLAM_REACH, 0, this.position.z + Math.cos(this.facing) * SLAM_REACH);
  }

  private beginWindup(): void {
    this.setState('windup');
    this.superArmor = true;
    this.updateSlamCenter();
    this.tele = this.world.telegraphs.circle(this.slamCenter, SLAM_RADIUS, WINDUP, 0xff3a6a);
    this.world.game.audio.play('guardWindup');
  }

  private slam(): void {
    this.superArmor = false;
    this.setState('slam');
    this.tele = null;
    const c = this.slamCenter;
    const world = this.world;
    if (this.player.canBeHit() && this.playerInCircle(c.x, c.z, SLAM_RADIUS)) {
      world.combat.deal(this.player, {
        amount: 24,
        source: this,
        element: 'arcane',
        knockback: 13,
        direction: dir2D(c, this.player.position, new THREE.Vector3()),
        hitStop: 0.08,
        shake: 0.3,
      });
    }
    world.fx.ring(c, 0xff6ad8, SLAM_RADIUS * 1.25, 0.45, 0.1, 2.4);
    world.fx.ring(c, 0xc9b8e0, SLAM_RADIUS * 0.9, 0.35, 0.16, 1.2);
    world.fx.burst(tmp.copy(c).setY(0.2), { count: 22, color: 0x8b86a6, speed: 6, size: 0.6, sizeEnd: 1.2, life: 0.7, flat: 0.35, up: 0.3, additive: false, drag: 3 });
    world.fx.burst(tmp.copy(c).setY(0.3), { count: 26, color: CORRUPTION.glow, speed: 7, size: 0.28, life: 0.5, flat: 0.25, up: 0.5, shape: Shape.Sparkle });
    world.fx.light(tmp.copy(c).setY(0.8), CORRUPTION.glow, 25, 9, 0.35);
    const d = this.distToPlayer();
    world.game.cameraRig.addTrauma(Math.max(0.1, 0.45 - d * 0.03));
    world.game.audio.play('slam');
  }

  protected onStagger(): void {
    if (this.tele) {
      this.tele.dispose();
      this.tele = null;
    }
    if (this.state === 'windup') {
      this.superArmor = false;
      this.attackCooldown = 1;
      this.setState('chase');
    }
  }

  protected animate(dt: number): void {
    const speed = Math.hypot(this.velocity.x, this.velocity.z);
    this.model.update(dt, {
      speed,
      windup: this.state === 'windup' ? Math.min(1, this.stateTime / (WINDUP * 0.8)) : this.state === 'slam' ? 1 : 0,
      slam: this.state === 'slam' ? Math.min(1, this.stateTime / 0.1) : this.state === 'recover' ? Math.max(0, 1 - this.stateTime / 0.8) : 0,
      hurt: this.staggerTime > 0 ? 1 : 0,
    });
  }

  protected animateDeath(dt: number, k: number): void {
    this.animate(dt);
    this.model.root.position.y = -k * 0.8;
    this.model.root.rotation.x = k * 0.4;
  }
}

export const TomeguardDef: EnemyDef = {
  id: 'tomeguard',
  name: 'Tomeguard',
  create: (_world, pos) => new Tomeguard(pos),
};
