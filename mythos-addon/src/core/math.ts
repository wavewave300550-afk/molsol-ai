import { Vector3 } from "@minecraft/server";

/** Vector helpers. Yaw follows Minecraft: 0 faces +Z (south), 90 faces -X (west). */

export const v3 = (x: number, y: number, z: number): Vector3 => ({ x, y, z });
export const add = (a: Vector3, b: Vector3): Vector3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
export const sub = (a: Vector3, b: Vector3): Vector3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
export const mul = (a: Vector3, k: number): Vector3 => ({ x: a.x * k, y: a.y * k, z: a.z * k });
export const len = (a: Vector3): number => Math.hypot(a.x, a.y, a.z);
export const dist = (a: Vector3, b: Vector3): number => len(sub(a, b));
export const flatDist = (a: Vector3, b: Vector3): number => Math.hypot(a.x - b.x, a.z - b.z);
export const up = (a: Vector3, h: number): Vector3 => ({ x: a.x, y: a.y + h, z: a.z });

export function norm(a: Vector3): Vector3 {
  const l = len(a);
  return l > 1e-6 ? mul(a, 1 / l) : { x: 0, y: 0, z: 0 };
}

export function flatNorm(a: Vector3): Vector3 {
  const l = Math.hypot(a.x, a.z);
  return l > 1e-6 ? { x: a.x / l, y: 0, z: a.z / l } : { x: 0, y: 0, z: 1 };
}

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const lerpV = (a: Vector3, b: Vector3, t: number): Vector3 => ({
  x: lerp(a.x, b.x, t),
  y: lerp(a.y, b.y, t),
  z: lerp(a.z, b.z, t),
});
export const clamp = (x: number, a: number, b: number): number => (x < a ? a : x > b ? b : x);
export const smooth = (t: number): number => {
  const u = clamp(t, 0, 1);
  return u * u * (3 - 2 * u);
};

const RAD = Math.PI / 180;

/** Unit vector the yaw faces. */
export function forward(yaw: number): Vector3 {
  return { x: -Math.sin(yaw * RAD), y: 0, z: Math.cos(yaw * RAD) };
}

/** Unit vector to the left of an entity facing `yaw`. */
export function left(yaw: number): Vector3 {
  return { x: Math.cos(yaw * RAD), y: 0, z: Math.sin(yaw * RAD) };
}

export function yawOf(dir: Vector3): number {
  return Math.atan2(-dir.x, dir.z) / RAD;
}

export function angleDelta(from: number, to: number): number {
  let d = (to - from) % 360;
  if (d > 180) d -= 360;
  if (d < -180) d += 360;
  return d;
}

export const lerpAngle = (a: number, b: number, t: number): number => a + angleDelta(a, b) * t;

/** Point on a horizontal circle; angle in degrees measured like yaw. */
export function ring(center: Vector3, radius: number, angle: number, h = 0): Vector3 {
  const f = forward(angle);
  return { x: center.x + f.x * radius, y: center.y + h, z: center.z + f.z * radius };
}

export const rand = (a: number, b: number): number => a + Math.random() * (b - a);
export const randInt = (a: number, b: number): number => Math.floor(rand(a, b + 1));
export const pick = <T>(xs: readonly T[]): T => xs[Math.floor(Math.random() * xs.length)];

export function shuffle<T>(xs: T[]): T[] {
  for (let i = xs.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [xs[i], xs[j]] = [xs[j], xs[i]];
  }
  return xs;
}
