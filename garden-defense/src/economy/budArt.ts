import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DataTexture,
  Float32BufferAttribute,
  LatheGeometry,
  LinearFilter,
  Matrix4,
  QuadraticBezierCurve3,
  RGBAFormat,
  SphereGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
} from "three";
import { PartBuilder } from "../geometry/PartBuilder.ts";

/**
 * Artwork for the Bloom bud collectible: a plump, glowing flower bud whose
 * petals shade from leaf green at the base to warm gold at the tips, just
 * parting at the top to show the light inside; curled sepals and a stem curl
 * underneath; a few loose petals that float around it; and a soft glow
 * texture for its halo and the pool of light it casts on the lawn.
 *
 * Model space: the bud is about one unit tall, centred on the origin.
 */

/** Height of the bud body in model units (used to size it on screen). */
export const BUD_HEIGHT = 1.05;

const COLORS = {
  base: 0x4f9e38,
  lower: 0x86c444,
  middle: 0xcfdc48,
  upper: 0xffcf3a,
  tip: 0xfff0a0,
  core: 0xfff7c8,
  sepal: 0x3f8f34,
  sepalTip: 0x7fc552,
  stem: 0x3c8a32,
} as const;

/** Colour stops along the bud's height (model y). */
const STOPS: readonly [number, Color][] = [
  [-0.5, new Color(COLORS.base)],
  [-0.18, new Color(COLORS.lower)],
  [0.1, new Color(COLORS.middle)],
  [0.34, new Color(COLORS.upper)],
  [0.58, new Color(COLORS.tip)],
];

function gradientAt(y: number, out: Color): Color {
  if (y <= STOPS[0]![0]) return out.copy(STOPS[0]![1]);
  for (let i = 1; i < STOPS.length; i++) {
    const [y1, c1] = STOPS[i]!;
    const [y0, c0] = STOPS[i - 1]!;
    if (y <= y1) return out.copy(c0).lerp(c1, (y - y0) / (y1 - y0));
  }
  return out.copy(STOPS[STOPS.length - 1]![1]);
}

/**
 * A petal shell: a pointed, cupped oval facing +Z, base at y = 0.
 * `cup` curls its edges back towards -Z (around the bud).
 */
export function petalShell(width: number, height: number, depth: number, cup: number, segments = 14): BufferGeometry {
  const g = new SphereGeometry(1, segments, Math.max(8, Math.round(segments * 0.75)));
  const pos = g.attributes.position!;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const t = (y + 1) / 2; // 0 base → 1 tip
    // Rounded belly low down, a soft point at the tip.
    const w = Math.pow(Math.sin(Math.PI * Math.min(1, 0.08 + t * 0.92)), 0.7) * (1 - 0.3 * t * t);
    const px = x * width * w;
    const pz = z * depth * w - cup * (px / width) ** 2 * width;
    pos.setXYZ(i, px, t * height, pz);
  }
  g.computeVertexNormals();
  return g;
}

/** Bottom and tip of the bud's teardrop (model y). */
const BUD_BOTTOM = -0.45;
const BUD_TOP = 0.58;

/** Radius of the teardrop at height y: a plump belly tapering to a soft point. */
function budRadius(y: number): number {
  const t = Math.min(1, Math.max(0, (y - BUD_BOTTOM) / (BUD_TOP - BUD_BOTTOM)));
  return 0.37 * Math.pow(Math.sin(Math.PI * Math.pow(t, 0.82)), 0.72) * (1 - 0.18 * t);
}

/**
 * A petal wrapped around the teardrop: a patch of its surface (centred on
 * `angle`, `halfWidth` radians either side) lifted `lift` off it, rising to a
 * soft point at `top`. Edges darken slightly to read as separate petals, and
 * curl out a touch near the top as if the bud is about to open.
 */
function wrappedPetal(angle: number, halfWidth: number, top: number, lift: number, lighten: number, shade = 0): BufferGeometry {
  const cols = 14;
  const rows = 12;
  const positions: number[] = [];
  const colors: number[] = [];
  const index: number[] = [];
  const c = new Color();
  const edge = new Color(0x557d18);
  const deep = new Color(0x3f7f2c);
  for (let j = 0; j <= rows; j++) {
    const v = j / rows;
    const y = BUD_BOTTOM + 0.04 + (top - BUD_BOTTOM - 0.04) * v;
    // Full width low down, narrowing to a point at the tip.
    const w = halfWidth * Math.pow(Math.max(0, 1 - Math.pow(v, 2.4)), 0.55);
    for (let i = 0; i <= cols; i++) {
      const u = (i / cols) * 2 - 1;
      const a = angle + u * w;
      const curl = 0.035 * Math.pow(Math.abs(u), 3) * v * v;
      const r = budRadius(y) + lift + curl + 0.012 * (1 - u * u);
      positions.push(Math.sin(a) * r, y, Math.cos(a) * r);
      gradientAt(y, c);
      if (lighten) c.lerp(new Color(0xffffff), lighten);
      if (shade) c.lerp(deep, shade * (1 - v) * (1 - v));
      // A darker rim and a faint centre vein, so each petal reads on its own.
      c.lerp(edge, Math.pow(Math.abs(u), 5) * 0.55 + Math.exp(-((u / 0.08) ** 2)) * 0.12 * (1 - v));
      colors.push(c.r, c.g, c.b);
    }
  }
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const a = j * (cols + 1) + i;
      const b = a + 1;
      const d = a + cols + 1;
      const e = d + 1;
      index.push(a, b, d, b, e, d);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(positions, 3));
  g.setAttribute("color", new Float32BufferAttribute(colors, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** The bud body: a glowing teardrop wrapped in two layers of petals, with sepals and a stem curl. */
export function budBodyGeometry(): BufferGeometry {
  const b = new PartBuilder();
  // The teardrop itself: green low down, glowing pale gold at the tip where the petals part.
  const profile: Vector2[] = [];
  for (let k = 0; k <= 20; k++) {
    const y = BUD_BOTTOM + ((BUD_TOP - BUD_BOTTOM) * k) / 20;
    profile.push(new Vector2(Math.max(0.001, budRadius(y)), y));
  }
  const body = new LatheGeometry(profile, 24);
  const pos = body.attributes.position!;
  const tint = new Float32Array(pos.count * 3);
  const c = new Color();
  const core = new Color(COLORS.core);
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    gradientAt(y, c).lerp(core, Math.min(1, Math.max(0, (y - 0.25) / 0.25)));
    tint.set([c.r, c.g, c.b], i * 3);
  }
  body.setAttribute("color", new BufferAttribute(tint, 3));
  b.add(body);
  // Inner petals reach nearly to the tip; outer ones wrap the belly.
  for (let k = 0; k < 3; k++) b.add(wrappedPetal((k / 3) * Math.PI * 2 + Math.PI / 3, 1.25, 0.5, 0.012, 0.08));
  for (let k = 0; k < 3; k++) b.add(wrappedPetal((k / 3) * Math.PI * 2, 1.2, 0.3, 0.045, 0, 0.35));

  // Curled sepals cupping the base.
  for (let k = 0; k < 5; k++) {
    const g = petalShell(0.13, 0.36, 0.04, 0.4, 10);
    g.applyMatrix4(
      new Matrix4()
        .makeRotationY(((k + 0.5) / 5) * Math.PI * 2)
        .multiply(new Matrix4().makeTranslation(0, -0.42, 0.12))
        .multiply(new Matrix4().makeRotationX(2.2)),
    );
    const pos = g.attributes.position!;
    const data = new Float32Array(pos.count * 3);
    const c = new Color();
    const lo = new Color(COLORS.sepal);
    const hi = new Color(COLORS.sepalTip);
    for (let i = 0; i < pos.count; i++) {
      c.copy(lo).lerp(hi, Math.min(1, Math.max(0, (-0.42 - pos.getY(i)) / 0.3)));
      data.set([c.r, c.g, c.b], i * 3);
    }
    g.setAttribute("color", new BufferAttribute(data, 3));
    b.add(g);
  }
  // A little stem with a curl at the end.
  const curve = new QuadraticBezierCurve3(new Vector3(0, -0.42, 0), new Vector3(0.02, -0.62, 0), new Vector3(0.14, -0.66, 0));
  b.add(new TubeGeometry(curve, 8, 0.045, 6), { color: COLORS.stem });
  const curl = new SphereGeometry(0.05, 8, 6);
  curl.translate(0.15, -0.65, 0);
  b.add(curl, { color: COLORS.stem });
  return b.build();
}

/** One loose floating petal (about 0.3 units long), facing +Z, centred. */
export function floatingPetalGeometry(): BufferGeometry {
  const g = petalShell(0.12, 0.3, 0.03, 0.35, 10);
  g.translate(0, -0.15, 0);
  const pos = g.attributes.position!;
  const data = new Float32Array(pos.count * 3);
  const c = new Color();
  const lo = new Color(0xd6e85a);
  const hi = new Color(0xffd84a);
  for (let i = 0; i < pos.count; i++) {
    c.copy(lo).lerp(hi, Math.min(1, Math.max(0, pos.getY(i) / 0.3 + 0.5)));
    data.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute("color", new BufferAttribute(data, 3));
  return g;
}

let glowTexture: DataTexture | null = null;

/**
 * Soft round glow (white, premultiplied falloff) for additive halos. Built
 * from data, so it works without a canvas (and in tests).
 */
export function glowMap(size = 64): DataTexture {
  if (glowTexture) return glowTexture;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x + 0.5) / size - 0.5;
      const dy = (y + 0.5) / size - 0.5;
      const d = Math.min(1, Math.hypot(dx, dy) * 2);
      // An aura: soft in the middle (where the bud itself is), brightest just
      // outside it, then a long gentle tail.
      const ring = Math.exp(-(((d - 0.5) / 0.2) ** 2));
      const inner = Math.min(1, Math.max(0, (d - 0.34) / 0.18));
      const tail = Math.pow(1 - d, 2) * inner * inner;
      const a = Math.min(1, ring * 0.8 + tail * 0.4) * (d < 1 ? 1 : 0);
      const v = Math.round(Math.min(1, a) * 255);
      const i = (y * size + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = v;
      data[i + 3] = v;
    }
  }
  glowTexture = new DataTexture(data, size, size, RGBAFormat);
  glowTexture.magFilter = LinearFilter;
  glowTexture.minFilter = LinearFilter;
  glowTexture.generateMipmaps = false;
  glowTexture.needsUpdate = true;
  return glowTexture;
}
