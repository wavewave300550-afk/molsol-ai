import { type BufferGeometry, Color, type ColorRepresentation, ConeGeometry, CylinderGeometry, Group } from "three";
import { blobGeometry, paintGradient } from "../../geometry/organic.ts";
import { setSway } from "../../render/bakeStatic.ts";
import { PALETTE } from "../../theme/palette.ts";
import type { Random } from "../../utils/random.ts";
import { part, painted } from "./common.ts";

const paintedCache = new Map<string, BufferGeometry>();

/** A lumpy blob painted with a bottom-to-top gradient; cached per look. */
function foliageBlob(
  seed: number,
  bottom: ColorRepresentation,
  top: ColorRepresentation,
  options: { detail?: number; roughness?: number; flatBottom?: number; speckle?: number } = {},
): BufferGeometry {
  const key = `${seed}|${String(bottom)}|${String(top)}|${options.detail ?? 3}|${options.roughness ?? 0.16}|${options.flatBottom ?? 0}|${options.speckle ?? 0.08}`;
  let g = paintedCache.get(key);
  if (!g) {
    const shape = blobGeometry({
      detail: options.detail ?? 3,
      seed,
      roughness: options.roughness ?? 0.16,
      flatBottom: options.flatBottom ?? 0,
    });
    g = paintGradient(shape, bottom, top, { speckle: options.speckle ?? 0.08, seed, curve: 0.8 });
    paintedCache.set(key, g);
  }
  return g;
}

export interface CrownPalette {
  bottom: ColorRepresentation;
  top: ColorRepresentation;
}

export const LEAFY: CrownPalette = { bottom: PALETTE.leafBottom, top: PALETTE.leafTop };
export const LEAFY_ALT: CrownPalette = { bottom: PALETTE.leafAltBottom, top: PALETTE.leafAltTop };
export const BLOSSOM: CrownPalette = { bottom: PALETTE.blossomBottom, top: PALETTE.blossomTop };

function trunkWithBranches(rng: Random, height: number, radius: number): Group {
  const trunk = new Group();
  const main = part(new CylinderGeometry(radius * 0.7, radius, height, 9), PALETTE.trunk);
  main.position.y = height / 2;
  trunk.add(main);
  // Root flare.
  const flare = part(new CylinderGeometry(radius * 1.05, radius * 1.45, height * 0.16, 9), PALETTE.trunkDark);
  flare.position.y = height * 0.08;
  trunk.add(flare);
  for (let i = 0; i < 2; i++) {
    const len = height * rng.range(0.42, 0.55);
    const branch = part(new CylinderGeometry(radius * 0.28, radius * 0.45, len, 7), PALETTE.trunk);
    const a = rng.range(0, Math.PI * 2) + i * Math.PI;
    const tilt = rng.range(0.55, 0.8);
    branch.position.set(Math.cos(a) * len * 0.3, height * rng.range(0.62, 0.82), Math.sin(a) * len * 0.3);
    branch.rotation.set(Math.sin(a) * tilt, 0, -Math.cos(a) * tilt);
    trunk.add(branch);
  }
  return trunk;
}

/** Round, cloud-like deciduous tree with a gradient crown that sways. */
export function createTree(rng: Random, size = 1, colors: CrownPalette = LEAFY): Group {
  const root = new Group();
  root.name = "tree";
  const trunkHeight = size * rng.range(1.7, 2.2);
  root.add(trunkWithBranches(rng, trunkHeight, size * 0.26));

  const crown = new Group();
  crown.position.y = trunkHeight;
  const main = size * rng.range(1.35, 1.6);
  const core = part(foliageBlob(rng.int(1, 6), colors.bottom, colors.top), painted());
  core.scale.set(main, main * 0.92, main);
  core.position.y = main * 0.78;
  crown.add(core);
  const puffs = rng.int(3, 5);
  for (let i = 0; i < puffs; i++) {
    const a = (i / puffs) * Math.PI * 2 + rng.range(0, 0.8);
    const r = main * rng.range(0.5, 0.68);
    const puff = part(foliageBlob(rng.int(7, 14), colors.bottom, colors.top, { detail: 2, roughness: 0.18 }), painted());
    puff.scale.setScalar(r);
    puff.position.set(Math.cos(a) * main * 0.72, main * rng.range(0.45, 1.15), Math.sin(a) * main * 0.66);
    crown.add(puff);
  }
  setSway(crown, size * 0.1, 0);
  root.add(crown);
  return root;
}

/** Stacked-cone conifer for the wilder side of the map. */
export function createPine(rng: Random, size = 1): Group {
  const root = new Group();
  root.name = "pine";
  const trunk = part(new CylinderGeometry(size * 0.16, size * 0.24, size * 1.1, 8), PALETTE.trunk);
  trunk.position.y = size * 0.55;
  root.add(trunk);
  const crown = new Group();
  crown.position.y = size * 0.75;
  const tiers = 4;
  for (let i = 0; i < tiers; i++) {
    const w = size * (1.45 - i * 0.28) * rng.range(0.94, 1.06);
    const h = size * (1.35 - i * 0.12);
    const cone = new ConeGeometry(1, 1, 11, 2);
    const coneMesh = part(paintGradient(cone, PALETTE.pineBottom, PALETTE.pineTop, { speckle: 0.06, seed: i }), painted());
    coneMesh.scale.set(w, h, w);
    coneMesh.position.y = i * size * 0.72 + h / 2;
    coneMesh.rotation.y = rng.range(0, Math.PI);
    crown.add(coneMesh);
  }
  setSway(crown, size * 0.08, 0);
  root.add(crown);
  return root;
}

export interface BushOptions {
  /** Hydrangea-style flower clusters on top. */
  blooms?: boolean;
  colors?: CrownPalette;
}

/** A puffy shrub of several blobs, optionally dotted with flower clusters. */
export function createBush(rng: Random, size = 1, options: BushOptions = {}): Group {
  const bush = new Group();
  bush.name = "bush";
  const colors = options.colors ?? (rng.chance(0.5) ? LEAFY : LEAFY_ALT);
  const blobs = rng.int(3, 5);
  const placed: { x: number; y: number; z: number; r: number }[] = [];
  for (let i = 0; i < blobs; i++) {
    const r = size * rng.range(0.42, 0.6) * (i === 0 ? 1.2 : 1);
    const a = (i / blobs) * Math.PI * 2 + rng.range(-0.4, 0.4);
    const d = i === 0 ? 0 : size * rng.range(0.34, 0.52);
    const blob = part(
      foliageBlob(rng.int(20, 30), colors.bottom, colors.top, { detail: 2, roughness: 0.17, flatBottom: 0.55 }),
      painted(),
    );
    blob.scale.set(r, r * 0.9, r);
    const p = { x: Math.cos(a) * d, y: r * 0.72, z: Math.sin(a) * d, r };
    blob.position.set(p.x, p.y, p.z);
    placed.push(p);
    bush.add(blob);
  }
  if (options.blooms) {
    const color = rng.pick(PALETTE.hydrangea);
    const count = rng.int(4, 6);
    for (let i = 0; i < count; i++) {
      const host = rng.pick(placed);
      const a = rng.range(0, Math.PI * 2);
      const up = rng.range(0.35, 0.8);
      const light = new Color(color).lerp(new Color(0xffffff), 0.35).getHex();
      const bloom = part(foliageBlob(40 + i, color, light, { detail: 1, roughness: 0.25, speckle: 0.14 }), painted());
      bloom.scale.setScalar(size * rng.range(0.16, 0.22));
      bloom.position.set(
        host.x + Math.cos(a) * host.r * Math.sqrt(1 - up * up) * 0.95,
        host.y + host.r * up * 0.9,
        host.z + Math.sin(a) * host.r * Math.sqrt(1 - up * up) * 0.95,
      );
      bush.add(bloom);
    }
  }
  setSway(bush, size * 0.05, 0);
  return bush;
}

/** A neat, round clipped shrub (for pots and formal borders). */
export function createTopiary(rng: Random, size = 1): Group {
  const g = new Group();
  g.name = "topiary";
  const ball = part(
    foliageBlob(rng.int(50, 54), PALETTE.hedgeBottom, PALETTE.hedgeTop, { detail: 2, roughness: 0.07, speckle: 0.1 }),
    painted(),
  );
  ball.scale.setScalar(size * 0.5);
  ball.position.y = size * 0.45;
  g.add(ball);
  setSway(g, size * 0.03, 0);
  return g;
}

/** Long trimmed hedge segment along local +X. */
export function createHedge(rng: Random, length: number, height = 1.1): Group {
  const g = new Group();
  g.name = "hedge";
  const count = Math.max(2, Math.round(length / 0.9));
  for (let i = 0; i < count; i++) {
    const r = height * rng.range(0.52, 0.62);
    const blob = part(
      foliageBlob(rng.int(60, 66), PALETTE.hedgeBottom, PALETTE.hedgeTop, { detail: 2, roughness: 0.12, flatBottom: 0.6 }),
      painted(),
    );
    blob.scale.set(r * 1.05, r, r * 0.9);
    blob.position.set(((i + 0.5) / count) * length, r * 0.72, rng.range(-0.08, 0.08));
    g.add(blob);
  }
  setSway(g, 0.03, 0);
  return g;
}
