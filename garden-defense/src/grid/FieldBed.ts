import { Color, Group, InstancedMesh, Matrix4, Mesh, Quaternion, Vector3 } from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { GRID_CONFIG } from "../config.ts";
import { toon } from "../render/materials.ts";
import { PALETTE } from "../theme/palette.ts";
import { Random } from "../utils/random.ts";
import type { GridLayout } from "./GridLayout.ts";

export interface FieldBedOptions {
  /** Extra bed width around the tiles. */
  margin?: number;
  /** Half-width of the curb opening at each lane on the enemy (right) side. */
  laneOpening?: number;
  seed?: number;
}

/**
 * The raised lawn bed under the tiles plus a stone curb around it. The curb
 * leaves an opening at the end of every lane on the enemy side so it reads as
 * the way in.
 */
export function createFieldBed(layout: GridLayout, options: FieldBedOptions = {}): Group {
  const margin = options.margin ?? 0.25;
  const opening = options.laneOpening ?? 0.62;
  const rng = new Random(options.seed ?? 7);
  const root = new Group();
  root.name = "field-bed";

  const b = layout.bounds;
  const bedW = layout.width + margin * 2;
  const bedD = layout.depth + margin * 2;
  const bed = new Mesh(
    new RoundedBoxGeometry(bedW, GRID_CONFIG.bedHeight, bedD, 2, 0.08),
    toon(PALETTE.bed),
  );
  bed.position.set(layout.centerX, GRID_CONFIG.bedHeight / 2, layout.centerZ);
  bed.receiveShadow = true;
  root.add(bed);

  // Curb stones, laid as instanced rounded blocks.
  const thickness = 0.42;
  const height = GRID_CONFIG.bedHeight + GRID_CONFIG.tileHeight - 0.1;
  const segment = 1.05;
  const joint = 0.09;
  const stones: { x: number; z: number; length: number; alongX: boolean }[] = [];

  const minX = b.minX - margin;
  const maxX = b.maxX + margin;
  const minZ = b.minZ - margin;
  const maxZ = b.maxZ + margin;

  const run = (from: number, to: number, fixed: number, alongX: boolean, skip?: (c: number) => boolean) => {
    const count = Math.max(1, Math.round((to - from) / segment));
    const step = (to - from) / count;
    for (let i = 0; i < count; i++) {
      const c = from + step * (i + 0.5);
      if (skip?.(c)) continue;
      stones.push(alongX ? { x: c, z: fixed, length: step - joint, alongX } : { x: fixed, z: c, length: step - joint, alongX });
    }
  };

  // Back and front edges include the corners.
  run(minX - thickness, maxX + thickness, minZ - thickness / 2, true);
  run(minX - thickness, maxX + thickness, maxZ + thickness / 2, true);
  // House side: continuous.
  run(minZ, maxZ, minX - thickness / 2, false);
  // Enemy side: gaps where each lane enters.
  const laneCenters = Array.from({ length: layout.rows }, (_, r) => layout.laneZ(r));
  run(minZ, maxZ, maxX + thickness / 2, false, (z) => laneCenters.some((lz) => Math.abs(z - lz) < opening));

  const geometry = new RoundedBoxGeometry(1, 1, 1, 2, 0.2);
  const curb = new InstancedMesh(geometry, toon(0xffffff), stones.length);
  curb.name = "curb";
  curb.castShadow = true;
  curb.receiveShadow = true;
  const m = new Matrix4();
  const q = new Quaternion();
  const s = new Vector3();
  const p = new Vector3();
  const color = new Color();
  const light = new Color(PALETTE.curb);
  const shade = new Color(PALETTE.curbShade);
  stones.forEach((stone, i) => {
    const h = height * rng.range(0.94, 1.04);
    p.set(stone.x, h / 2, stone.z);
    s.set(stone.alongX ? stone.length : thickness, h, stone.alongX ? thickness : stone.length);
    curb.setMatrixAt(i, m.compose(p, q, s));
    curb.setColorAt(i, color.copy(light).lerp(shade, rng.next()));
  });
  root.add(curb);
  return root;
}
