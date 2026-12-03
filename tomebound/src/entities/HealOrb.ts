import * as THREE from 'three';
import { Entity } from './Entity';
import { glowSprite } from '../render/materials';
import { Shape } from '../fx/Particles';

const COLOR = 0x5cffb0;

/** Healing mote dropped by enemies; drifts to the player when nearby. */
export class HealOrb extends Entity {
  private t = Math.random() * 10;
  private vel = new THREE.Vector3();
  private core: THREE.Mesh;
  private age = 0;

  constructor(at: THREE.Vector3, readonly amount: number) {
    super();
    this.team = 'neutral';
    this.solid = false;
    this.targetable = false;
    this.radius = 0.3;
    this.position.set(at.x, 0, at.z);
    this.core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.16, 1), new THREE.MeshBasicMaterial({ color: new THREE.Color(COLOR).multiplyScalar(2.6), fog: false }));
    this.core.position.y = 0.8;
    const halo = glowSprite(COLOR, 1.1, 1.6, 0.9);
    halo.position.y = 0.8;
    this.object.add(this.core, halo);
    this.vel.set((Math.random() - 0.5) * 3, 0, (Math.random() - 0.5) * 3);
  }

  update(dt: number): void {
    this.t += dt;
    this.age += dt;
    const p = this.world.player;
    this.core.position.y = 0.8 + Math.sin(this.t * 3) * 0.12;
    this.core.rotation.y += dt * 2;
    const dx = p.position.x - this.position.x;
    const dz = p.position.z - this.position.z;
    const d = Math.hypot(dx, dz);
    if (p.alive && this.age > 0.4 && d < 3.5) {
      const pull = 14 * (1 - d / 3.5) + 4;
      this.vel.x += (dx / d) * pull * dt * 4;
      this.vel.z += (dz / d) * pull * dt * 4;
    }
    this.vel.multiplyScalar(Math.exp(-4 * dt));
    this.world.collision.moveCircle(this.position, this.radius, this.vel.x * dt, this.vel.z * dt);
    if (Math.random() < dt * 8) {
      this.world.fx.emit(this.position.x, this.core.position.y, this.position.z, COLOR, { vy: 0.8, life: 0.6, size: 0.14, intensity: 2, shape: Shape.Sparkle });
    }
    if (p.alive && d < 0.75 && this.age > 0.3) {
      const healed = p.heal(this.amount);
      this.world.fx.burst(p.position.clone().setY(1), { count: 18, color: COLOR, speed: 3, up: 1.2, size: 0.25, life: 0.6, shape: Shape.Sparkle });
      this.world.game.audio.play('pickup');
      if (healed > 0) this.world.game.events.emit('heal', { target: p, amount: healed });
      this.removed = true;
    }
    if (this.age > 25) this.removed = true;
  }
}
