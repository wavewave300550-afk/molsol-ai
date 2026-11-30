import { Vector3 } from "@minecraft/server";

export type V3 = Vector3;

export const V = (x: number, y: number, z: number): V3 => ({ x, y, z });
export const add = (a: V3, b: V3): V3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
export const sub = (a: V3, b: V3): V3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
export const mul = (a: V3, s: number): V3 => ({ x: a.x * s, y: a.y * s, z: a.z * s });
export const dot = (a: V3, b: V3): number => a.x * b.x + a.y * b.y + a.z * b.z;
export const len = (a: V3): number => Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z);
export const lenXZ = (a: V3): number => Math.sqrt(a.x * a.x + a.z * a.z);
export const dist = (a: V3, b: V3): number => len(sub(a, b));
export const distXZ = (a: V3, b: V3): number => lenXZ(sub(a, b));
export const flat = (a: V3): V3 => ({ x: a.x, y: 0, z: a.z });
export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const lerpV = (a: V3, b: V3, t: number): V3 => ({ x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), z: lerp(a.z, b.z, t) });

export function norm(a: V3, fallback: V3 = { x: 0, y: 0, z: 1 }): V3 {
  const l = len(a);
  return l > 1e-6 ? mul(a, 1 / l) : { ...fallback };
}

export function normXZ(a: V3, fallback: V3 = { x: 0, y: 0, z: 1 }): V3 {
  return norm(flat(a), fallback);
}

/** Minecraft yaw (degrees) for a direction: 0 = +Z (south), 90 = -X (west). */
export function yawOf(dir: V3): number {
  return (Math.atan2(-dir.x, dir.z) * 180) / Math.PI;
}

export function dirOf(yawDeg: number): V3 {
  const r = (yawDeg * Math.PI) / 180;
  return { x: -Math.sin(r), y: 0, z: Math.cos(r) };
}

export function pitchOf(dir: V3): number {
  return (-Math.atan2(dir.y, lenXZ(dir)) * 180) / Math.PI;
}

export function rotY(v: V3, deg: number): V3 {
  const r = (deg * Math.PI) / 180;
  const c = Math.cos(r);
  const s = Math.sin(r);
  return { x: v.x * c - v.z * s, y: v.y, z: v.x * s + v.z * c };
}

/** Perpendicular (left of the direction when looking along it). */
export const perp = (d: V3): V3 => ({ x: d.z, y: 0, z: -d.x });

export function angleDelta(a: number, b: number): number {
  let d = (b - a) % 360;
  if (d > 180) d -= 360;
  if (d < -180) d += 360;
  return d;
}

/** Distance from point p to segment ab. */
export function segDist(p: V3, a: V3, b: V3): number {
  const ab = sub(b, a);
  const l2 = dot(ab, ab);
  const t = l2 > 1e-9 ? clamp(dot(sub(p, a), ab) / l2, 0, 1) : 0;
  return dist(p, add(a, mul(ab, t)));
}

export const rand = (a: number, b: number): number => a + Math.random() * (b - a);
export const randInt = (a: number, b: number): number => Math.floor(rand(a, b + 1));
export const chance = (p: number): boolean => Math.random() < p;
export function pick<T>(arr: readonly T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}
export function shuffle<T>(arr: T[]): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export const easeOut = (t: number): number => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
export const easeIn = (t: number): number => Math.pow(clamp(t, 0, 1), 3);
export const easeInOut = (t: number): number => {
  const x = clamp(t, 0, 1);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
};
