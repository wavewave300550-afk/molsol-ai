import type { Vector3 } from "@minecraft/server";

export const DEG = Math.PI / 180;

export function v3(x: number, y: number, z: number): Vector3 {
    return { x, y, z };
}

export function add(a: Vector3, b: Vector3): Vector3 {
    return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

export function sub(a: Vector3, b: Vector3): Vector3 {
    return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

export function scale(a: Vector3, s: number): Vector3 {
    return { x: a.x * s, y: a.y * s, z: a.z * s };
}

export function dot(a: Vector3, b: Vector3): number {
    return a.x * b.x + a.y * b.y + a.z * b.z;
}

export function length(a: Vector3): number {
    return Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z);
}

export function distance(a: Vector3, b: Vector3): number {
    return length(sub(a, b));
}

/** Unit vector; `fallback` (default straight down the Z axis) when the input is degenerate. */
export function normalize(a: Vector3, fallback: Vector3 = { x: 0, y: 0, z: 1 }): Vector3 {
    const l = length(a);
    if (!(l > 1e-6) || !Number.isFinite(l)) return fallback;
    return { x: a.x / l, y: a.y / l, z: a.z / l };
}

export function lerp(a: Vector3, b: Vector3, t: number): Vector3 {
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t };
}

export function clamp(v: number, lo: number, hi: number): number {
    return v < lo ? lo : v > hi ? hi : v;
}

export function isFiniteVec(a: Vector3 | undefined): a is Vector3 {
    return !!a && Number.isFinite(a.x) && Number.isFinite(a.y) && Number.isFinite(a.z);
}

/**
 * The `maxDistance` to hand to a raycast (getBlockFromRay, getBlockFromViewDirection,
 * getEntitiesFromViewDirection) that has to reach `distance` blocks.
 *
 * The engine reads that option as a whole number of blocks - it is an int32 in the native binding,
 * although the typings say `number` - so a fraction is dropped: 5.5 reaches 5 blocks and 0.8 reaches
 * none. Ask for the next whole block and compare the hit against the real distance yourself.
 */
export function rayReach(distance: number): number {
    return Number.isFinite(distance) ? Math.max(1, Math.ceil(distance)) : 1;
}

/** Horizontal unit vector a Minecraft yaw (degrees) faces: yaw 0 = +Z (south), yaw 90 = -X (west). */
export function yawForward(yaw: number): Vector3 {
    const r = yaw * DEG;
    return { x: -Math.sin(r), y: 0, z: Math.cos(r) };
}

/** Horizontal unit vector pointing to the right-hand side of something facing `yaw`. */
export function yawRight(yaw: number): Vector3 {
    const r = yaw * DEG;
    return { x: -Math.cos(r), y: 0, z: -Math.sin(r) };
}

/** Minecraft yaw (degrees, -180..180) of a direction; `fallback` when it is vertical. */
export function yawOf(dir: Vector3, fallback = 0): number {
    if (Math.abs(dir.x) < 1e-6 && Math.abs(dir.z) < 1e-6) return fallback;
    return Math.atan2(-dir.x, dir.z) / DEG;
}

/** Minecraft pitch (degrees, positive = looking down) of a direction. */
export function pitchOf(dir: Vector3): number {
    const h = Math.sqrt(dir.x * dir.x + dir.z * dir.z);
    return Math.atan2(-dir.y, h) / DEG;
}

export function horizontal(a: Vector3): Vector3 {
    return { x: a.x, y: 0, z: a.z };
}

/** Distance from point `p` to the segment a-b, and the parameter (0..1) of the closest point. */
export function pointSegment(p: Vector3, a: Vector3, b: Vector3): { dist: number; t: number } {
    const ab = sub(b, a);
    const l2 = dot(ab, ab);
    const t = l2 > 1e-9 ? clamp(dot(sub(p, a), ab) / l2, 0, 1) : 0;
    return { dist: distance(p, add(a, scale(ab, t))), t };
}

/** Deterministic-enough random in [lo, hi). */
export function rand(lo: number, hi: number): number {
    return lo + Math.random() * (hi - lo);
}
