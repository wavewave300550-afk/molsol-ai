import {
  type BufferGeometry,
  Color,
  DynamicDrawUsage,
  Euler,
  InstancedMesh,
  type Material,
  Matrix4,
  Quaternion,
  Vector3,
} from "three";

/** One particle's launch parameters. */
export interface ParticleSpec {
  position: Vector3;
  velocity: Vector3;
  color: number | Color;
  /** World size at birth. */
  size: number;
  /** Seconds. */
  life: number;
  /** Downward acceleration (units/s²). */
  gravity?: number;
  /** Fraction of velocity lost per second. */
  drag?: number;
  /** Radians per second. */
  spin?: number;
  /** Ground height: particles bounce once and settle here. */
  floor?: number;
  /** Stretch along the velocity (droplets, streaks). */
  stretch?: number;
  /** Size multiplier reached at the end of life (default 0: shrink away). */
  endSize?: number;
}

interface Live {
  p: Vector3;
  v: Vector3;
  rot: Euler;
  spin: Vector3;
  color: Color;
  size: number;
  endSize: number;
  age: number;
  life: number;
  gravity: number;
  drag: number;
  floor: number;
  stretch: number;
  bounced: boolean;
}

const _m = new Matrix4();
const _q = new Quaternion();
const _s = new Vector3();
const _up = new Vector3(0, 1, 0);
const _dir = new Vector3();

/**
 * A fixed-capacity pool of instanced particles: one draw call however many are
 * alive, nothing allocated per particle after warm-up, and the instance count
 * is trimmed to the live particles so idle pools cost nothing.
 */
export class ParticlePool {
  readonly mesh: InstancedMesh;
  private readonly live: Live[] = [];
  private readonly spare: Live[] = [];
  private readonly capacity: number;

  constructor(geometry: BufferGeometry, material: Material, capacity: number) {
    this.capacity = capacity;
    this.mesh = new InstancedMesh(geometry, material, capacity);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.setColorAt(0, new Color(1, 1, 1));
  }

  get alive(): number {
    return this.live.length;
  }

  emit(spec: ParticleSpec): void {
    let p: Live;
    if (this.live.length >= this.capacity) {
      p = this.live.shift()!; // recycle the oldest
    } else {
      p = this.spare.pop() ?? {
        p: new Vector3(),
        v: new Vector3(),
        rot: new Euler(),
        spin: new Vector3(),
        color: new Color(),
        size: 0,
        endSize: 0,
        age: 0,
        life: 1,
        gravity: 0,
        drag: 0,
        floor: -Infinity,
        stretch: 0,
        bounced: false,
      };
    }
    p.p.copy(spec.position);
    p.v.copy(spec.velocity);
    p.rot.set(Math.random() * 6.28, Math.random() * 6.28, Math.random() * 6.28);
    const spin = spec.spin ?? 0;
    p.spin.set((Math.random() - 0.5) * spin, (Math.random() - 0.5) * spin, (Math.random() - 0.5) * spin);
    p.color.set(spec.color as number);
    p.size = spec.size;
    p.endSize = spec.endSize ?? 0;
    p.age = 0;
    p.life = spec.life;
    p.gravity = spec.gravity ?? 0;
    p.drag = spec.drag ?? 0;
    p.floor = spec.floor ?? -Infinity;
    p.stretch = spec.stretch ?? 0;
    p.bounced = false;
    this.live.push(p);
  }

  update(dt: number): void {
    if (this.live.length === 0 && this.mesh.count === 0) return;
    let n = 0;
    for (let i = 0; i < this.live.length; i++) {
      const p = this.live[i]!;
      p.age += dt;
      if (p.age >= p.life) {
        this.spare.push(p);
        continue;
      }
      p.v.y -= p.gravity * dt;
      if (p.drag > 0) p.v.multiplyScalar(Math.max(0, 1 - p.drag * dt));
      p.p.addScaledVector(p.v, dt);
      if (p.p.y < p.floor) {
        p.p.y = p.floor;
        p.v.y = p.bounced ? 0 : -p.v.y * 0.3;
        p.v.x *= 0.5;
        p.v.z *= 0.5;
        p.spin.multiplyScalar(0.4);
        p.bounced = true;
      }
      p.rot.x += p.spin.x * dt;
      p.rot.y += p.spin.y * dt;
      p.rot.z += p.spin.z * dt;
      const t = p.age / p.life;
      const size = p.size * (1 + (p.endSize - 1) * t * t);
      if (p.stretch > 0 && p.v.lengthSq() > 1e-4) {
        _q.setFromUnitVectors(_up, _dir.copy(p.v).normalize());
        _s.set(size, size * (1 + p.stretch), size);
      } else {
        _q.setFromEuler(p.rot);
        _s.setScalar(size);
      }
      this.mesh.setMatrixAt(n, _m.compose(p.p, _q, _s));
      this.mesh.setColorAt(n, p.color);
      this.live[n] = p;
      n++;
    }
    this.live.length = n;
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  clear(): void {
    this.spare.push(...this.live);
    this.live.length = 0;
    this.mesh.count = 0;
  }
}
