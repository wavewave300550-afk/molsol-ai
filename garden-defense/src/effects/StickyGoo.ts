import { DynamicDrawUsage, Euler, Group, InstancedMesh, Matrix4, Quaternion, SphereGeometry, Vector3 } from "three";
import type { System } from "../core/System.ts";
import type { ActiveEnemy, EnemySystem } from "../enemies/EnemySystem.ts";
import { cartoon } from "../render/materials.ts";
import { ParticlePool } from "./ParticlePool.ts";

/**
 * Where goo clings on a zombie, in its own space (x sideways, y up as a
 * fraction of body height, z forwards), with a blob size and squash.
 */
const CLINGS: readonly { x: number; y: number; z: number; r: number; flat: number }[] = [
  { x: 0, y: 0.9, z: 0.02, r: 0.2, flat: 0.55 }, // a dollop on the head
  { x: 0.13, y: 0.94, z: -0.05, r: 0.11, flat: 0.8 },
  { x: 0.26, y: 0.66, z: 0.02, r: 0.13, flat: 0.7 }, // shoulders
  { x: -0.25, y: 0.64, z: 0.04, r: 0.12, flat: 0.7 },
  { x: 0.06, y: 0.52, z: 0.2, r: 0.09, flat: 0.9 }, // chest
  { x: 0.12, y: 0.012, z: 0.05, r: 0.2, flat: 0.16 }, // puddles under the feet
  { x: -0.12, y: 0.012, z: -0.05, r: 0.18, flat: 0.16 },
];
/** Stretchy strings from each foot to the puddle (they stretch with the stride). */
const STRANDS: readonly { x: number; z: number }[] = [
  { x: 0.13, z: 0.06 },
  { x: -0.13, z: -0.04 },
];
const CAPACITY = 12;
const PER_ENEMY = CLINGS.length + STRANDS.length;

const _m = new Matrix4();
const _q = new Quaternion();
const _e = new Euler();
const _p = new Vector3();
const _s = new Vector3();
const _local = new Vector3();

/**
 * Shows the Sticky Dew's slow on zombies: clear, pink-tinged mucilage clings
 * to the head and shoulders and wobbles, drips fall from it, sticky puddles
 * spread under the feet and strings stretch between feet and ground with
 * every (slowed) step. It appears with a hit, stays while the slow lasts,
 * and dries off at the end. All goo on the lawn is one instanced mesh plus
 * one particle pool.
 */
export class StickyGoo implements System {
  readonly root = new Group();
  private readonly blobs: InstancedMesh;
  private readonly drips: ParticlePool;
  private readonly enemies: EnemySystem;
  private readonly dripClock = new Map<number, number>();
  private time = 0;

  constructor(enemies: EnemySystem) {
    this.enemies = enemies;
    this.root.name = "sticky-goo";
    const material = cartoon({ color: 0xffd9e8, transparent: true, opacity: 0.68, rim: 0.7 });
    material.depthWrite = false;
    this.blobs = new InstancedMesh(new SphereGeometry(1, 12, 8), material, CAPACITY * PER_ENEMY);
    this.blobs.name = "goo";
    this.blobs.instanceMatrix.setUsage(DynamicDrawUsage);
    this.blobs.frustumCulled = false;
    this.blobs.renderOrder = 3;
    this.blobs.count = 0;
    const dripMaterial = cartoon({ color: 0xffcfe0, transparent: true, opacity: 0.75, rim: 0.6 });
    dripMaterial.depthWrite = false;
    this.drips = new ParticlePool(new SphereGeometry(1, 8, 6), dripMaterial, 90);
    this.drips.mesh.renderOrder = 3;
    this.root.add(this.blobs, this.drips.mesh);
  }

  /** How many zombies are showing goo right now. */
  get gooey(): number {
    let n = 0;
    for (const e of this.enemies.enemies) if (e.model.sticky > 0.01) n++;
    return n;
  }

  update(dt: number): void {
    this.time += dt;
    let n = 0;
    let shown = 0;
    for (const enemy of this.enemies.enemies) {
      const amount = enemy.model.sticky;
      if (amount <= 0.01 || enemy.model.phase === "gone" || shown >= CAPACITY) {
        this.dripClock.delete(enemy.id);
        continue;
      }
      shown++;
      n = this.dress(enemy, amount, n);
      this.drip(enemy, amount, dt);
    }
    this.blobs.count = n;
    this.blobs.instanceMatrix.needsUpdate = true;
    this.drips.update(dt);
  }

  /** Places one zombie's goo blobs and strands; returns the next free instance. */
  private dress(enemy: ActiveEnemy, amount: number, n: number): number {
    const root = enemy.model.root;
    root.updateMatrixWorld();
    const height = enemy.species.combat.body.height;
    const scale = root.scale.x;
    // A sinking or dying zombie takes its goo with it.
    const sink = enemy.model.phase === "dying" ? 0.6 : 1;
    const t = this.time + enemy.id * 1.7;
    for (let i = 0; i < CLINGS.length; i++) {
      const c = CLINGS[i]!;
      const wobble = 1 + Math.sin(t * 5.2 + i * 1.9) * 0.08;
      _local.set(c.x / scale, (c.y * height) / scale, c.z / scale);
      _p.copy(_local).applyMatrix4(root.matrixWorld);
      if (c.y < 0.05) _p.y = root.position.y + 0.015;
      const r = c.r * amount * sink;
      _s.set(r * wobble, Math.max(1e-3, r * c.flat * (2 - wobble)), r * (1.1 - (wobble - 1)));
      _q.setFromEuler(_e.set(0, root.rotation.y + i, 0));
      this.blobs.setMatrixAt(n++, _m.compose(_p, _q, _s));
    }
    // Strings stretch while a foot is lifted: driven by the distance walked, like the gait.
    for (let i = 0; i < STRANDS.length; i++) {
      const st = STRANDS[i]!;
      const lift = Math.max(0, Math.sin(enemy.distance * 5.4 + i * Math.PI));
      const len = (0.05 + lift * 0.16) * amount;
      _local.set(st.x / scale, 0, st.z / scale);
      _p.copy(_local).applyMatrix4(root.matrixWorld);
      _p.y = root.position.y + len;
      _s.set(0.028 * amount * (1.2 - lift * 0.5), Math.max(1e-3, len), 0.028 * amount * (1.2 - lift * 0.5));
      _q.identity();
      this.blobs.setMatrixAt(n++, _m.compose(_p, _q, _s));
    }
    return n;
  }

  /** Every so often a drop of goo falls from the head or shoulders. */
  private drip(enemy: ActiveEnemy, amount: number, dt: number): void {
    const clock = (this.dripClock.get(enemy.id) ?? Math.random() * 0.3) - dt;
    if (clock > 0) {
      this.dripClock.set(enemy.id, clock);
      return;
    }
    this.dripClock.set(enemy.id, 0.28 + Math.random() * 0.3);
    const root = enemy.model.root;
    const height = enemy.species.combat.body.height;
    const scale = root.scale.x;
    const c = CLINGS[Math.floor(Math.random() * 5)]!;
    _local.set(c.x / scale, ((c.y - 0.05) * height) / scale, c.z / scale);
    _p.copy(_local).applyMatrix4(root.matrixWorld);
    this.drips.emit({
      position: _p,
      velocity: new Vector3((Math.random() - 0.5) * 0.3, -0.4, (Math.random() - 0.5) * 0.3),
      color: Math.random() < 0.5 ? 0xffc4da : 0xfff0f6,
      size: (0.035 + Math.random() * 0.025) * amount,
      life: 0.7,
      gravity: 7,
      stretch: 1.6,
      floor: root.position.y + 0.01,
      endSize: 0.5,
    });
  }

  clear(): void {
    this.blobs.count = 0;
    this.drips.clear();
    this.dripClock.clear();
  }

  dispose(): void {
    this.clear();
    this.root.removeFromParent();
    this.blobs.geometry.dispose();
  }
}
