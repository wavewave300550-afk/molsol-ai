import { BufferAttribute, BufferGeometry, Color, type ColorRepresentation, CylinderGeometry } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { smoothstep, valueNoise3 } from "../../utils/noise.ts";

export interface LeafColors {
  /** Main blade colour. */
  base: ColorRepresentation;
  /** Lighter tone towards the midrib and base. */
  light: ColorRepresentation;
  /** Vein lines. */
  vein: ColorRepresentation;
  /** Darker margin, like an inked outline. */
  rim: ColorRepresentation;
  petiole: ColorRepresentation;
}

export interface LeafOptions {
  length: number;
  width: number;
  /** Stalk length before the blade starts. */
  petiole?: number;
  /** How far the two basal lobes sweep back (heart-shaped base), as a fraction of length. */
  lobe?: number;
  /** Waves along each margin, and how deep they cut. */
  waves?: number;
  waveDepth?: number;
  /** Upward arch of the midrib, and droop towards the tip (fractions of length). */
  arch?: number;
  droop?: number;
  /** Positive lifts the edges into a shallow cup; negative folds them down. */
  cup?: number;
  /** Vertical undulation of the margin. */
  ruffle?: number;
  /** Number of side-vein pairs. */
  veins?: number;
  seed?: number;
  segmentsU?: number;
  segmentsV?: number;
  colors: LeafColors;
}

/**
 * Procedural botanical leaf: a heart-based, triangular blade with a wavy,
 * ruffled margin, a raised midrib, pinnate side veins and a darker edge, all
 * baked into vertex colours. The petiole starts at the origin and the blade
 * runs along +X, facing +Y.
 *
 * Carries a `sway` attribute (0 at the stalk, 1 at the tip) so wind-enabled
 * materials can make it flutter.
 */
export function leafGeometry(o: LeafOptions): BufferGeometry {
  const L = o.length;
  const W = o.width;
  const petiole = o.petiole ?? L * 0.18;
  const lobe = o.lobe ?? 0.2;
  const waves = o.waves ?? 5;
  const waveDepth = o.waveDepth ?? 0.08;
  const arch = o.arch ?? 0.12;
  const droop = o.droop ?? 0.18;
  const cup = o.cup ?? 0.18;
  const ruffle = o.ruffle ?? 0.05;
  const veinPairs = o.veins ?? 5;
  const seed = o.seed ?? 1;
  const nu = o.segmentsU ?? 16;
  const nv = o.segmentsV ?? 10;

  const base = new Color(o.colors.base);
  const light = new Color(o.colors.light);
  const vein = new Color(o.colors.vein);
  const rim = new Color(o.colors.rim);
  const c = new Color();

  const cols = nv + 1;
  const rows = nu + 1;
  const positions = new Float32Array(rows * cols * 3);
  const colors = new Float32Array(rows * cols * 3);
  const sway = new Float32Array(rows * cols);
  const total = petiole + L;

  for (let i = 0; i < rows; i++) {
    const u = i / nu;
    const halfWidth =
      (W / 2) * Math.pow(Math.sin(Math.PI * (0.14 + 0.86 * u)), 0.8) * (1 + waveDepth * Math.sin(u * Math.PI * waves + seed));
    for (let j = 0; j < cols; j++) {
      const v = -1 + (2 * j) / nv;
      const av = Math.abs(v);
      const x = petiole + L * u - lobe * L * v * v * Math.pow(1 - u, 3);
      const z = v * halfWidth;
      const y =
        L * (arch * Math.sin(Math.PI * u) - droop * u * u) +
        cup * halfWidth * v * v +
        ruffle * W * Math.sin(u * Math.PI * (waves + 1) * 1.3 + seed * 2 + v) * av * av;
      const k = (i * cols + j) * 3;
      positions[k] = x;
      positions[k + 1] = y;
      positions[k + 2] = z;

      // Colour: light centre, veins, inked margin, faint mottling.
      c.copy(base).lerp(light, 0.1 + 0.5 * (1 - av) * (1 - u * 0.5));
      const midrib = 1 - smoothstep(0.02, 0.1, av);
      const q = u * veinPairs - av * 1.6;
      const veinLine = smoothstep(0.9, 0.99, Math.abs(Math.cos(Math.PI * q))) * smoothstep(0.12, 0.22, av) * (1 - smoothstep(0.7, 0.88, av));
      c.lerp(vein, Math.max(midrib * 0.75, veinLine * (1 - u) * 0.35));
      c.lerp(rim, Math.max(smoothstep(0.84, 1, av), smoothstep(0.94, 1, u)) * 0.6);
      c.offsetHSL(0, 0, (valueNoise3(x * 6, z * 6, seed, seed) - 0.5) * 0.035);
      colors[k] = c.r;
      colors[k + 1] = c.g;
      colors[k + 2] = c.b;
      sway[i * cols + j] = Math.pow((petiole + L * u) / total, 1.5);
    }
  }
  const index: number[] = [];
  for (let i = 0; i < nu; i++) {
    for (let j = 0; j < nv; j++) {
      const a = i * cols + j;
      const b = a + 1;
      const d = a + cols;
      const e = d + 1;
      index.push(a, b, d, b, e, d);
    }
  }
  const blade = new BufferGeometry();
  blade.setAttribute("position", new BufferAttribute(positions, 3));
  blade.setAttribute("color", new BufferAttribute(colors, 3));
  blade.setAttribute("sway", new BufferAttribute(sway, 1));
  blade.setIndex(index);
  blade.computeVertexNormals();
  // Make the top face point up whatever the winding came out as.
  if (blade.attributes.normal!.getY(Math.floor(rows / 2) * cols + Math.floor(cols / 2)) < 0) {
    const idx = blade.index!;
    for (let i = 0; i < idx.count; i += 3) {
      const t = idx.getX(i + 1);
      idx.setX(i + 1, idx.getX(i + 2));
      idx.setX(i + 2, t);
    }
    blade.computeVertexNormals();
  }

  // Stalk.
  const stalk = new CylinderGeometry(0.02, 0.03, petiole + 0.02, 6, 1);
  stalk.rotateZ(-Math.PI / 2);
  stalk.translate((petiole + 0.02) / 2, 0, 0);
  stalk.deleteAttribute("uv");
  const pc = new Color(o.colors.petiole);
  const n = stalk.attributes.position!.count;
  const stalkColors = new Float32Array(n * 3);
  const stalkSway = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    stalkColors.set([pc.r, pc.g, pc.b], i * 3);
    stalkSway[i] = Math.pow(Math.max(0, stalk.attributes.position!.getX(i)) / total, 1.5);
  }
  stalk.setAttribute("color", new BufferAttribute(stalkColors, 3));
  stalk.setAttribute("sway", new BufferAttribute(stalkSway, 1));

  const merged = mergeGeometries([blade, stalk], false);
  if (!merged) throw new Error("Could not build leaf");
  return merged;
}
