import * as THREE from 'three';
import type { World } from '../world/World';
import type { Entity } from '../entities/Entity';
import type { DamageInfo, DamageModifier, Team } from '../content/types';
import { dir2D } from '../core/math';

const tmp = new THREE.Vector3();
const tmp2 = new THREE.Vector3();

/**
 * Central damage pipeline. Every hit in the game flows through `deal`, which
 * runs registered modifiers, applies the damage, and fires feedback (numbers,
 * hit-stop, shake, events). Future systems — elements, resistances, status
 * effects, crits — attach as modifiers instead of touching attack code.
 */
export class Combat {
  /** Global modifier chain. Empty by design until the elemental system lands. */
  static readonly modifiers: DamageModifier[] = [];

  constructor(private world: World) {}

  deal(target: Entity, info: DamageInfo): number {
    if (!target.canBeHit()) return 0;
    if (!info.direction) {
      info.direction = new THREE.Vector3();
      if (info.source) dir2D(info.source.position, target.position, info.direction);
      else info.direction.set(0, 0, 1);
    }
    for (const m of Combat.modifiers) m(target, info);
    const applied = target.receiveDamage(info);
    if (applied <= 0 && target.alive) return 0;
    const game = this.world.game;
    if (info.hitStop) game.hitStop(info.hitStop);
    if (info.shake) game.cameraRig.addTrauma(info.shake);
    game.events.emit('damage', { target, info, amount: applied });
    return applied;
  }

  /** Living, hittable entities hostile to `team` within radius of a point. */
  hostilesInRadius(team: Team, center: THREE.Vector3, radius: number, out: Entity[] = []): Entity[] {
    out.length = 0;
    for (const e of this.world.entities) {
      if (!e.alive || !e.targetable || e.team === team || e.team === 'neutral') continue;
      const dx = e.position.x - center.x;
      const dz = e.position.z - center.z;
      const r = radius + e.radius;
      if (dx * dx + dz * dz <= r * r) out.push(e);
    }
    return out;
  }

  /** Hostiles inside a capsule from a to b (beams, lances, charges). */
  hostilesOnSegment(team: Team, a: THREE.Vector3, b: THREE.Vector3, halfWidth: number, out: Entity[] = []): Entity[] {
    out.length = 0;
    const ab = tmp.set(b.x - a.x, 0, b.z - a.z);
    const len2 = ab.x * ab.x + ab.z * ab.z;
    for (const e of this.world.entities) {
      if (!e.alive || !e.targetable || e.team === team || e.team === 'neutral') continue;
      const ap = tmp2.set(e.position.x - a.x, 0, e.position.z - a.z);
      let t = len2 > 0 ? (ap.x * ab.x + ap.z * ab.z) / len2 : 0;
      t = Math.max(0, Math.min(1, t));
      const cx = a.x + ab.x * t - e.position.x;
      const cz = a.z + ab.z * t - e.position.z;
      const r = halfWidth + e.radius;
      if (cx * cx + cz * cz <= r * r) out.push(e);
    }
    return out;
  }

  /** Hostiles inside a cone (melee sweeps). */
  hostilesInCone(team: Team, center: THREE.Vector3, yaw: number, radius: number, halfAngle: number, out: Entity[] = []): Entity[] {
    out.length = 0;
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    const cosA = Math.cos(halfAngle);
    for (const e of this.world.entities) {
      if (!e.alive || !e.targetable || e.team === team || e.team === 'neutral') continue;
      const dx = e.position.x - center.x;
      const dz = e.position.z - center.z;
      const d = Math.hypot(dx, dz);
      if (d > radius + e.radius) continue;
      if (d < e.radius) {
        out.push(e);
        continue;
      }
      if ((dx * fx + dz * fz) / d >= cosA - e.radius / d) out.push(e);
    }
    return out;
  }
}
