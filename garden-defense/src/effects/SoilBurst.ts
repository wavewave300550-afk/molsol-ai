import {
  Color,
  DynamicDrawUsage,
  Euler,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  type MeshToonMaterial,
  Quaternion,
  SphereGeometry,
  Vector3,
} from "three";
import type { System } from "../core/System.ts";
import { rockGeometry } from "../geometry/organic.ts";
import { cartoon } from "../render/materials.ts";

interface Chunk {
  active: boolean;
  position: Vector3;
  velocity: Vector3;
  spin: Vector3;
  rotation: Vector3;
  size: number;
  age: number;
  life: number;
  bounced: boolean;
  groundY: number;
}

interface Puff {
  mesh: Mesh;
  material: MeshToonMaterial;
  age: number;
  life: number;
  drift: Vector3;
}

const CAPACITY = 180;
const GRAVITY = 13;
const SOIL = [0x6b4428, 0x8a5a36, 0x5a3820, 0xa0704a];
const GRASS = 0x79c24f;

const _m = new Matrix4();
const _q = new Quaternion();
const _s = new Vector3();
const _euler = new Euler();

/**
 * A burst of soil clods and dust puffs, used when something is planted (and
 * later for impacts). All clods share one instanced draw call.
 */
export class SoilBurst implements System {
  readonly root = new Group();
  private readonly mesh: InstancedMesh;
  private readonly chunks: Chunk[] = [];
  private readonly puffs: Puff[] = [];
  private next = 0;
  private nextPuff = 0;
  private live = 0;

  constructor() {
    this.root.name = "soil-burst";
    this.mesh = new InstancedMesh(rockGeometry(4), cartoon({ rim: 0.12 }), CAPACITY);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    const color = new Color();
    for (let i = 0; i < CAPACITY; i++) {
      this.chunks.push({
        active: false,
        position: new Vector3(),
        velocity: new Vector3(),
        spin: new Vector3(),
        rotation: new Vector3(),
        size: 0,
        age: 0,
        life: 1,
        bounced: false,
        groundY: 0,
      });
      this.mesh.setMatrixAt(i, _m.makeScale(0, 0, 0));
      this.mesh.setColorAt(i, color.set(i % 9 === 0 ? GRASS : SOIL[i % SOIL.length]!));
    }
    this.root.add(this.mesh);

    const puffGeometry = new SphereGeometry(1, 14, 10);
    for (let i = 0; i < 8; i++) {
      const material = cartoon({ color: 0xd9b88f, transparent: true, opacity: 0, rim: 0.05 });
      material.depthWrite = false;
      const mesh = new Mesh(puffGeometry, material);
      mesh.visible = false;
      this.root.add(mesh);
      this.puffs.push({ mesh, material, age: 1, life: 1, drift: new Vector3() });
    }
  }

  /** Throws soil out from `at` (a point on the ground). */
  burst(at: Vector3, count = 18, power = 1): void {
    for (let i = 0; i < count; i++) {
      const c = this.chunks[this.next]!;
      this.next = (this.next + 1) % CAPACITY;
      const a = Math.random() * Math.PI * 2;
      const out = (1.1 + Math.random() * 1.6) * power;
      c.active = true;
      c.position.set(at.x + Math.cos(a) * 0.15, at.y + 0.06, at.z + Math.sin(a) * 0.15);
      c.velocity.set(Math.cos(a) * out, (2.6 + Math.random() * 2.2) * power, Math.sin(a) * out);
      c.spin.set(Math.random() * 10 - 5, Math.random() * 10 - 5, Math.random() * 10 - 5);
      c.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      c.size = 0.035 + Math.random() * 0.05;
      c.age = 0;
      c.life = 0.6 + Math.random() * 0.4;
      c.bounced = false;
      c.groundY = at.y;
      this.live++;
    }
    for (let i = 0; i < 3; i++) {
      const p = this.puffs[this.nextPuff]!;
      this.nextPuff = (this.nextPuff + 1) % this.puffs.length;
      const a = (i / 3) * Math.PI * 2 + Math.random();
      p.mesh.position.set(at.x + Math.cos(a) * 0.2, at.y + 0.1, at.z + Math.sin(a) * 0.2);
      p.drift.set(Math.cos(a) * 0.5, 0.5, Math.sin(a) * 0.5);
      p.age = 0;
      p.life = 0.55 + Math.random() * 0.2;
      p.mesh.visible = true;
    }
  }

  update(dt: number): void {
    if (this.live > 0) {
      this.live = 0;
      this.chunks.forEach((c, i) => {
        if (!c.active) return;
        c.age += dt;
        if (c.age >= c.life) {
          c.active = false;
          this.mesh.setMatrixAt(i, _m.makeScale(0, 0, 0));
          return;
        }
        this.live++;
        c.velocity.y -= GRAVITY * dt;
        c.velocity.multiplyScalar(1 - 0.6 * dt);
        c.position.addScaledVector(c.velocity, dt);
        if (c.position.y < c.groundY + c.size * 0.4 && c.velocity.y < 0) {
          c.position.y = c.groundY + c.size * 0.4;
          c.velocity.y *= c.bounced ? 0 : -0.3;
          c.velocity.x *= 0.45;
          c.velocity.z *= 0.45;
          c.spin.multiplyScalar(0.4);
          c.bounced = true;
        }
        c.rotation.addScaledVector(c.spin, dt);
        const fade = Math.min(1, (c.life - c.age) / 0.25);
        _q.setFromEuler(_euler.set(c.rotation.x, c.rotation.y, c.rotation.z));
        _s.setScalar(c.size * fade);
        this.mesh.setMatrixAt(i, _m.compose(c.position, _q, _s));
      });
      this.mesh.instanceMatrix.needsUpdate = true;
    }
    for (const p of this.puffs) {
      if (!p.mesh.visible) continue;
      p.age += dt;
      const t = p.age / p.life;
      if (t >= 1) {
        p.mesh.visible = false;
        continue;
      }
      p.mesh.position.addScaledVector(p.drift, dt);
      p.mesh.scale.setScalar(0.14 + t * 0.36);
      p.material.opacity = Math.sin(Math.min(1, t * 1.6) * Math.PI) * 0.55;
    }
  }

  /** True while clods are flying (so shadows/time can keep up). */
  get busy(): boolean {
    return this.live > 0;
  }

  /** Removes every clod and puff at once. */
  clear(): void {
    this.chunks.forEach((c, i) => {
      if (!c.active) return;
      c.active = false;
      this.mesh.setMatrixAt(i, _m.makeScale(0, 0, 0));
    });
    this.mesh.instanceMatrix.needsUpdate = true;
    this.live = 0;
    for (const p of this.puffs) p.mesh.visible = false;
  }
}
