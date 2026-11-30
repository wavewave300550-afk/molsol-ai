import { BufferAttribute, type BufferGeometry, LatheGeometry, Matrix4, Quaternion, Vector2, Vector3 } from "three";

/**
 * A smooth capsule from `a` to `b` that tapers from radius `ra` to `rb`:
 * the workhorse for limbs, necks and fingers.
 */
export function taperedCapsule(a: Vector3, b: Vector3, ra: number, rb: number, radial = 12, caps = 4): BufferGeometry {
  const length = a.distanceTo(b);
  const profile: Vector2[] = [];
  for (let i = 0; i <= caps; i++) {
    const t = -Math.PI / 2 + (i / caps) * (Math.PI / 2);
    profile.push(new Vector2(Math.max(1e-4, ra * Math.cos(t)), ra * Math.sin(t)));
  }
  for (let i = 0; i <= caps; i++) {
    const t = (i / caps) * (Math.PI / 2);
    profile.push(new Vector2(Math.max(1e-4, rb * Math.cos(t)), length + rb * Math.sin(t)));
  }
  const g = new LatheGeometry(profile, radial);
  const dir = b.clone().sub(a).normalize();
  const q = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), dir);
  g.applyMatrix4(new Matrix4().compose(a, q, new Vector3(1, 1, 1)));
  return g;
}

/**
 * A ring of ragged fabric: a short tube whose lower edge is cut into uneven
 * points, for torn cuffs and hems. Built around +Y with its top at y = 0.
 */
export function raggedRing(radius: number, height: number, points = 9, depth = 0.5, radial = 27, seed = 1): BufferGeometry {
  const g = new LatheGeometry([new Vector2(radius, 0), new Vector2(radius * 1.04, -height)], radial);
  const pos = g.attributes.position as BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    if (pos.getY(i) > -height * 0.5) continue;
    const a = Math.atan2(pos.getX(i), pos.getZ(i));
    const saw = Math.abs(((a / (Math.PI * 2)) * points + seed * 0.37) % 1 - 0.5) * 2; // 0..1 zigzag
    const jitter = Math.sin(a * 7 + seed) * 0.15;
    pos.setY(i, -height * (1 - depth + depth * (saw + jitter)));
  }
  g.computeVertexNormals();
  return g;
}

/** Point and outward normal on an ellipsoid surface in a given direction. */
export function onEllipsoid(center: Vector3, radii: Vector3, direction: Vector3): { point: Vector3; normal: Vector3 } {
  const d = direction.clone().normalize();
  const k = 1 / Math.sqrt((d.x / radii.x) ** 2 + (d.y / radii.y) ** 2 + (d.z / radii.z) ** 2);
  const point = center.clone().addScaledVector(d, k);
  const normal = new Vector3(
    (point.x - center.x) / radii.x ** 2,
    (point.y - center.y) / radii.y ** 2,
    (point.z - center.z) / radii.z ** 2,
  ).normalize();
  return { point, normal };
}

/** Rotates `geometry` so its +Y axis points along `up` and its +Z along `forward`, then moves it to `at`. */
export function placeAlong(geometry: BufferGeometry, at: Vector3, up: Vector3, forward?: Vector3): BufferGeometry {
  const y = up.clone().normalize();
  const zHint = forward?.clone() ?? (Math.abs(y.z) < 0.9 ? new Vector3(0, 0, 1) : new Vector3(1, 0, 0));
  const x = new Vector3().crossVectors(y, zHint).normalize();
  const z = new Vector3().crossVectors(x, y).normalize();
  const m = new Matrix4().makeBasis(x, y, z).setPosition(at);
  return geometry.applyMatrix4(m);
}

/** Paints vertices with a colour function of their (already transformed) position. */
export function paintBy(geometry: BufferGeometry, fn: (p: Vector3, out: [number, number, number]) => void): BufferGeometry {
  const pos = geometry.attributes.position as BufferAttribute;
  const data = new Float32Array(pos.count * 3);
  const p = new Vector3();
  const out: [number, number, number] = [1, 1, 1];
  for (let i = 0; i < pos.count; i++) {
    fn(p.fromBufferAttribute(pos, i), out);
    data.set(out, i * 3);
  }
  geometry.setAttribute("color", new BufferAttribute(data, 3));
  return geometry;
}
