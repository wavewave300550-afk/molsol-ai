import { Vector3 } from "@minecraft/server";

/** Small immutable vector helpers (Bedrock uses plain {x, y, z} objects). */
export const V = {
  of(x: number, y: number, z: number): Vector3 {
    return { x, y, z };
  },
  add(a: Vector3, b: Vector3): Vector3 {
    return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
  },
  sub(a: Vector3, b: Vector3): Vector3 {
    return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
  },
  scale(a: Vector3, s: number): Vector3 {
    return { x: a.x * s, y: a.y * s, z: a.z * s };
  },
  len(a: Vector3): number {
    return Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z);
  },
  dist(a: Vector3, b: Vector3): number {
    return V.len(V.sub(a, b));
  },
  distXZ(a: Vector3, b: Vector3): number {
    return Math.hypot(a.x - b.x, a.z - b.z);
  },
  norm(a: Vector3): Vector3 {
    const l = V.len(a);
    return l < 1e-6 ? { x: 0, y: 0, z: 0 } : V.scale(a, 1 / l);
  },
  lerp(a: Vector3, b: Vector3, t: number): Vector3 {
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t };
  },
  /** Horizontal unit vector (y = 0). Falls back to +Z when degenerate. */
  flat(a: Vector3): Vector3 {
    const l = Math.hypot(a.x, a.z);
    return l < 1e-6 ? { x: 0, y: 0, z: 1 } : { x: a.x / l, y: 0, z: a.z / l };
  },
  /** Rotates a horizontal vector around Y by `deg` degrees. */
  rotY(a: Vector3, deg: number): Vector3 {
    const r = (deg * Math.PI) / 180;
    const c = Math.cos(r);
    const s = Math.sin(r);
    return { x: a.x * c - a.z * s, y: a.y, z: a.x * s + a.z * c };
  },
  /** Minecraft yaw (degrees) that faces along a horizontal direction. */
  yawOf(dir: Vector3): number {
    return (Math.atan2(-dir.x, dir.z) * 180) / Math.PI;
  },
  /** Horizontal direction for a Minecraft yaw. */
  dirOfYaw(yaw: number): Vector3 {
    const r = (yaw * Math.PI) / 180;
    return { x: -Math.sin(r), y: 0, z: Math.cos(r) };
  },
  up(a: Vector3, dy: number): Vector3 {
    return { x: a.x, y: a.y + dy, z: a.z };
  },
};

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function rand(lo: number, hi: number): number {
  return lo + Math.random() * (hi - lo);
}

/** Piecewise-linear keyframe sampling: keys are [time, value] sorted by time. */
export function sampleKeys(keys: [number, number][], t: number): number {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    const [t1, v1] = keys[i];
    if (t <= t1) {
      const [t0, v0] = keys[i - 1];
      const u = (t - t0) / Math.max(1e-6, t1 - t0);
      const s = u * u * (3 - 2 * u);
      return v0 + (v1 - v0) * s;
    }
  }
  return keys[keys.length - 1][1];
}
