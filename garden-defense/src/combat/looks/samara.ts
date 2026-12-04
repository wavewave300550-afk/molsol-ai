import { BufferAttribute, BufferGeometry, Color, CylinderGeometry, Matrix4, SphereGeometry, Vector3 } from "three";
import { PartBuilder } from "../../geometry/PartBuilder.ts";

/**
 * The Maple Cyclone's shot: a pair of winged maple seeds (a double samara),
 * joined at their seeds with the two papery wings spread in a wide V. In
 * flight it spins flat like a boomerang, about +Y, centred on the seeds.
 *
 * Each wing is a veined, slightly cambered and twisted paddle: a thick dark
 * rib along its leading edge, fine veins fanning out from the seed, deep
 * scarlet at the neck warming through orange to a golden, papery tip, and an
 * inked trailing margin so it reads at phone size. The plump seeds are ridged
 * and joined by a little stalk.
 *
 * Built once, with vertex colours, in world units (about 0.7 across). The
 * pair lies in the XZ plane: seeds at the origin, wings out along ±X and
 * swept back a little (towards −Z), leading edges and stalk towards +Z.
 * One draw call for every samara in flight (instanced).
 */
export function createSamaraGeometry(): BufferGeometry {
  return samaraPairGeometry("full");
}

/** How finely a samara pair is built: the flying shot and close-ups, or little ones hanging in a crown. */
export type SamaraDetail = "full" | "low";

const C = {
  neck: 0x8a1d1b,
  base: 0xc42b27,
  mid: 0xea642b,
  tip: 0xf7b447,
  paper: 0xffdc94,
  rib: 0x631810,
  vein: 0x982d1c,
  margin: 0xa52f1d,
  seed: 0xa53f20,
  seedTop: 0xdc8048,
  seedVein: 0x5e1f10,
  stalk: 0x7d2a18,
} as const;

const WING_LENGTH = 0.31;
const WING_WIDTH = 0.125;
/** Distance from the pair's centre to each seed. */
const SEED_OFFSET = 0.05;
/** The wings sweep back from the ±X axis by this much (radians). */
const SWEEP = 0.3;
/** Each wing rises a little towards its tip (radians). */
const DIHEDRAL = 0.14;

/** Columns across a wing (0 leading edge → 1 trailing edge); veins sit on the marked ones. */
const ACROSS: Record<SamaraDetail, readonly number[]> = {
  full: [0, 0.05, 0.11, 0.3, 0.34, 0.38, 0.57, 0.61, 0.65, 0.92, 1],
  low: [0, 0.08, 0.5, 1],
};
const VEINS: Record<SamaraDetail, readonly number[]> = { full: [4, 7], low: [] };
const ROWS: Record<SamaraDetail, number> = { full: 8, low: 5 };

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Leading and trailing edge offsets across the wing at u (0 at the seed → 1 at the tip). */
function wingEdges(u: number): { lead: number; trail: number } {
  // The leading edge runs straight, then curls in at the tip; the trailing edge swells into a rounded paddle.
  const lead = 0.3 * WING_WIDTH * smooth(0.8, 1, u) ** 2;
  const round = Math.sqrt(Math.max(0, 1 - Math.max(0, (u - 0.6) / 0.4) ** 2));
  const width = WING_WIDTH * (0.24 + 0.76 * smooth(0, 0.62, u)) * round;
  return { lead, trail: lead + width };
}

const _c = new Color();
const _k = new Color();

function wingColor(u: number, v: number, column: number, detail: SamaraDetail, out: Color): Color {
  // Scarlet at the neck, orange through the middle, golden at the tip.
  out.set(C.base).lerp(_k.set(C.mid), smooth(0.08, 0.55, u)).lerp(_k.set(C.tip), smooth(0.55, 1, u));
  out.lerp(_k.set(C.neck), (1 - smooth(0, 0.16, u)) * 0.7);
  // The thin trailing half is papery and lighter, as if the sun shone through it.
  out.lerp(_k.set(C.paper), smooth(0.45, 0.95, v) * smooth(0.15, 0.7, u) * 0.5);
  if (VEINS[detail].includes(column)) out.lerp(_k.set(C.vein), 0.5 * (1 - 0.45 * u));
  if (v <= 0.06) out.lerp(_k.set(C.rib), 0.78);
  else if (v <= 0.12) out.lerp(_k.set(C.rib), 0.25);
  if (v >= 0.999) out.lerp(_k.set(C.margin), 0.55);
  return out;
}

/** One wing in its own frame: X along the wing from the seed, +Z towards the trailing edge, +Y up. */
function wingGeometry(detail: SamaraDetail): BufferGeometry {
  const across = ACROSS[detail];
  const rows = ROWS[detail];
  const cols = across.length;
  const positions = new Float32Array((rows + 1) * cols * 3);
  const colors = new Float32Array((rows + 1) * cols * 3);
  for (let i = 0; i <= rows; i++) {
    // Rows bunch up towards the rounded tip.
    const u = 1 - Math.pow(1 - i / rows, 1.5);
    const e = wingEdges(u);
    for (let j = 0; j < cols; j++) {
      const v = across[j]!;
      const z = e.lead + (e.trail - e.lead) * v;
      const x = SEED_OFFSET * 0.35 + u * WING_LENGTH;
      // A gentle camber across the wing, a twist that lifts the trailing edge towards the tip, and a raised rib.
      let y = 0.22 * (e.trail - e.lead) * Math.sin(Math.PI * v) * 0.4 + z * 0.3 * u;
      if (v <= 0.06) y += 0.004;
      const k = (i * cols + j) * 3;
      positions[k] = x;
      positions[k + 1] = y;
      positions[k + 2] = z;
      wingColor(u, v, j, detail, _c);
      colors[k] = _c.r;
      colors[k + 1] = _c.g;
      colors[k + 2] = _c.b;
    }
  }
  const index: number[] = [];
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < cols - 1; j++) {
      const a = i * cols + j;
      const b = a + cols;
      index.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(positions, 3));
  g.setAttribute("color", new BufferAttribute(colors, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** A plump, ridged nutlet (long axis X), lighter on top. */
function seedGeometry(detail: SamaraDetail): BufferGeometry {
  const g = detail === "full" ? new SphereGeometry(1, 9, 7) : new SphereGeometry(1, 7, 5);
  g.deleteAttribute("uv");
  const pos = g.attributes.position!;
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    // Ridges run along the seed.
    const ridge = Math.pow(Math.abs(Math.cos(Math.atan2(z, y) * 3)), 6) * (1 - x * x);
    _c.set(C.seed).lerp(_k.set(C.seedTop), smooth(-0.3, 0.9, y)).lerp(_k.set(C.seedVein), ridge * 0.45);
    colors.set([_c.r, _c.g, _c.b], i * 3);
  }
  g.setAttribute("color", new BufferAttribute(colors, 3));
  return g;
}

/**
 * A double samara in the flight orientation described above (seeds at the
 * origin, wings along ±X swept towards −Z, stalk towards +Z). The plant reuses
 * it, scaled, for the keys hanging in its crown and the one in its hand.
 */
export function samaraPairGeometry(detail: SamaraDetail = "full"): BufferGeometry {
  const b = new PartBuilder();
  const wing = wingGeometry(detail);
  const seed = seedGeometry(detail);
  const up = new Vector3(0, 1, 0);
  for (const side of [1, -1]) {
    // Each wing's frame: X along the wing, Z towards its trailing edge (backwards), Y up with a little dihedral.
    const dir = new Vector3(side * Math.cos(SWEEP), 0, -Math.sin(SWEEP));
    const back = new Vector3(-side * Math.sin(SWEEP), 0, -Math.cos(SWEEP));
    const x = dir.clone().applyAxisAngle(back, side * DIHEDRAL);
    const y = new Vector3().crossVectors(back, x).normalize();
    if (y.dot(up) < 0) y.negate();
    const m = new Matrix4().makeBasis(x, y, back);
    const g = wing.clone().applyMatrix4(m);
    // Mirroring flips the winding: keep both wings' faces pointing up.
    g.computeVertexNormals();
    if (g.attributes.normal!.getY(Math.floor(g.attributes.normal!.count / 2)) < 0) {
      const idx = g.index!;
      for (let i = 0; i < idx.count; i += 3) {
        const t = idx.getX(i + 1);
        idx.setX(i + 1, idx.getX(i + 2));
        idx.setX(i + 2, t);
      }
      g.computeVertexNormals();
    }
    b.add(g);
    // The seed sits at the wing's root, on its leading edge.
    const at = dir.clone().multiplyScalar(SEED_OFFSET).addScaledVector(back, 0.008);
    const seedBasis = new Matrix4().makeBasis(dir, up, new Vector3().crossVectors(dir, up)).scale(new Vector3(0.062, 0.04, 0.047));
    b.add(seed, { matrix: new Matrix4().makeTranslation(at.x, at.y + 0.006, at.z).multiply(seedBasis) });
  }
  // The little stalk where the pair hangs from its twig.
  const stalk = new CylinderGeometry(0.008, 0.011, 0.05, detail === "full" ? 6 : 5, 1);
  stalk.deleteAttribute("uv");
  stalk.rotateX(Math.PI / 2).translate(0, 0.006, 0.028);
  b.add(stalk, { color: C.stalk });
  return b.build();
}
