import * as THREE from 'three';
import { Enemy } from '../entities/Enemy';
import { InkwraithModel, CORRUPTION } from '../models/EnemyModels';
import type { EnemyDef } from '../content/types';
import { rand } from '../core/math';
import { Shape } from '../fx/Particles';

const tmp = new THREE.Vector3();
const CHARGE = 0.75;

export const ENEMY_ORB_STYLE = {
  color: CORRUPTION.glow,
  core: 0xffd2f6,
  size: 0.2,
  glowSize: 1.25,
  trailWidth: 0.2,
  trailSegments: 10,
  sparkleRate: 12,
  impact: 8,
};

/**
 * Inkwraith: a floating caster that keeps its distance, strafes, fires
 * three-orb volleys and blinks away when cornered.
 */
export class Inkwraith extends Enemy {
  private model = new InkwraithModel();
  private castCooldown = rand(1.0, 2.0);
  private blinkCooldown = rand(1, 3);
  private strafeTimer = rand(1.5, 3);

  constructor(at: THREE.Vector3) {
    super();
    this.displayName = 'Inkwraith';
    this.position.set(at.x, 0, at.z);
    this.maxHp = this.hp = 70;
    this.radius = 0.55;
    this.height = 2.2;
    this.mass = 0.8;
    this.speed = 3.4;
    this.poise = 14;
    this.dropChance = 0.25;
    this.object.add(this.model.root);
    this.setState('move');
  }

  protected think(dt: number): void {
    const p = this.player.position;
    const d = this.distToPlayer();
    const los = this.canSeePlayer();
    this.castCooldown -= dt;
    this.blinkCooldown -= dt;
    this.strafeTimer -= dt;
    if (this.strafeTimer <= 0) {
      this.strafeSign *= -1;
      this.strafeTimer = rand(1.5, 3);
    }
    switch (this.state) {
      case 'move': {
        if (d < 4.2 && this.blinkCooldown <= 0) {
          this.blink();
          return;
        }
        if (d > 10.5 || !los) {
          this.moveToward(p.x, p.z, this.speed, dt, 6);
        } else {
          // orbit at range: tangent + push in/out to stay between 6.5 and 10
          const dx = (this.position.x - p.x) / d;
          const dz = (this.position.z - p.z) / d;
          const radial = d < 6.5 ? 1 : d > 9.5 ? -1 : 0;
          let vx = -dz * this.strafeSign * 0.8 + dx * radial;
          let vz = dx * this.strafeSign * 0.8 + dz * radial;
          const len = Math.hypot(vx, vz) || 1;
          vx /= len;
          vz /= len;
          const f = 1 - Math.exp(-5 * dt);
          this.velocity.x += (vx * this.speed * 0.8 - this.velocity.x) * f;
          this.velocity.z += (vz * this.speed * 0.8 - this.velocity.z) * f;
          // flip strafe if blocked
          if (this.world.collision.isBlocked(this.position.x + vx * 1.2, this.position.z + vz * 1.2)) this.strafeSign *= -1;
        }
        this.faceToward(p.x, p.z, 8, dt);
        if (los && d < 13 && this.castCooldown <= 0) {
          this.setState('charge');
          this.world.game.audio.play('wraithCharge');
        }
        break;
      }
      case 'charge': {
        this.stop(dt, 6);
        this.faceToward(p.x, p.z, 10, dt);
        if (Math.random() < dt * 40) {
          const o = this.model.orbAnchor.getWorldPosition(tmp);
          this.world.fx.implode(o, CORRUPTION.glow, 0.9, 1, 0.25, 0.14);
        }
        if (this.stateTime >= CHARGE) this.fire();
        break;
      }
      case 'recover': {
        this.stop(dt, 6);
        if (this.stateTime >= 0.4) this.setState('move');
        break;
      }
    }
  }

  private fire(): void {
    const world = this.world;
    const o = this.model.orbAnchor.getWorldPosition(new THREE.Vector3());
    o.y = 1.25;
    const p = this.player.position;
    const base = Math.atan2(p.x - o.x, p.z - o.z);
    for (const off of [-0.26, 0, 0.26]) {
      const a = base + off;
      world.projectiles.spawn({
        team: 'enemy',
        source: this,
        position: o.clone(),
        direction: new THREE.Vector3(Math.sin(a), 0, Math.cos(a)),
        speed: 9.5,
        damage: 10,
        radius: 0.34,
        life: 2.4,
        element: 'arcane',
        knockback: 4,
        shake: 0.12,
        style: ENEMY_ORB_STYLE,
      });
    }
    world.fx.flash(o, CORRUPTION.glow, 2, 0.2, 2.2);
    world.fx.light(o, CORRUPTION.glow, 12, 6, 0.2);
    world.game.audio.play('enemyCast');
    this.castCooldown = rand(2.3, 3.2);
    this.setState('recover');
  }

  private blink(): void {
    const world = this.world;
    const p = this.player.position;
    const from = this.position.clone();
    // try a few spots 6-9 units away from the player with line of sight
    for (let i = 0; i < 12; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = rand(6.5, 9);
      const x = p.x + Math.cos(a) * r;
      const z = p.z + Math.sin(a) * r;
      if (world.collision.isBlocked(x, z, this.radius + 0.2)) continue;
      if (!world.collision.lineOfSight(x, z, p.x, p.z)) continue;
      if (world.flow.distanceAt(x, z) === Infinity) continue;
      world.fx.burst(tmp.copy(from).setY(1.1), { count: 22, color: 0x150a26, speed: 3, size: 0.8, sizeEnd: 1.2, life: 0.6, additive: false });
      world.fx.burst(tmp, { count: 14, color: CORRUPTION.glow, speed: 4, size: 0.25, life: 0.4, shape: Shape.Sparkle });
      this.position.set(x, 0, z);
      this.world.collision.resolveCircle(this.position, this.radius);
      world.fx.burst(tmp.copy(this.position).setY(1.1), { count: 22, color: 0x150a26, speed: 3, size: 0.8, sizeEnd: 1.2, life: 0.6, additive: false });
      world.fx.flash(tmp, CORRUPTION.glow, 2.2, 0.25, 2);
      world.game.audio.play('blink');
      this.blinkCooldown = rand(4.5, 6);
      this.castCooldown = Math.min(this.castCooldown, 0.5);
      return;
    }
    this.blinkCooldown = 1;
  }

  protected onStagger(): void {
    if (this.state === 'charge') {
      this.castCooldown = rand(0.8, 1.4);
      this.setState('move');
      this.world.game.audio.stop('wraithCharge');
    }
  }

  protected animate(dt: number): void {
    const speed = Math.hypot(this.velocity.x, this.velocity.z);
    this.model.update(dt, {
      speed,
      charge: this.state === 'charge' ? Math.min(1, this.stateTime / CHARGE) : 0,
      hurt: this.staggerTime > 0 ? 1 : 0,
    });
    if (Math.random() < dt * 10) {
      this.world.fx.emit(this.position.x + (Math.random() - 0.5) * 0.6, 0.35, this.position.z + (Math.random() - 0.5) * 0.6, 0x10081c, {
        vy: -0.3,
        life: 0.8,
        size: 0.5,
        sizeEnd: 0.1,
        alpha: 0.6,
        additive: false,
      });
    }
  }

  protected animateDeath(dt: number, k: number): void {
    this.animate(dt);
    this.model.root.position.y = k * 0.6;
  }
}

export const InkwraithDef: EnemyDef = {
  id: 'inkwraith',
  name: 'Inkwraith',
  create: (_world, pos) => new Inkwraith(pos),
};
