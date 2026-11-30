import { CylinderGeometry, ExtrudeGeometry, Group, Shape } from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { PALETTE } from "../../theme/palette.ts";
import { geo, part } from "./common.ts";
import { createFlower } from "./plants.ts";
import type { Random } from "../../utils/random.ts";

export interface HouseOptions {
  /** Footprint along X (the side facing the lawn is +X). */
  width?: number;
  /** Footprint along Z. */
  depth?: number;
  wallHeight?: number;
}

export interface HouseInfo {
  readonly root: Group;
  /** Local X of the front (door) wall. */
  readonly frontX: number;
  /** Total height including the chimney, for camera framing. */
  readonly height: number;
}

/**
 * A cosy cartoon cottage. Its door faces +X so it looks out over the lawn.
 * Origin is the centre of the footprint at ground level.
 */
export function createHouse(rng: Random, options: HouseOptions = {}): HouseInfo {
  const W = options.width ?? 4.4;
  const D = options.depth ?? 6.2;
  const H = options.wallHeight ?? 2.9;
  const base = 0.34;
  const rise = 1.85;
  const g = geo();
  const root = new Group();
  root.name = "house";

  // Foundation and walls.
  const foundation = part(new RoundedBoxGeometry(W + 0.34, base, D + 0.34, 2, 0.08), PALETTE.foundation);
  foundation.position.y = base / 2;
  const walls = part(new RoundedBoxGeometry(W, H, D, 2, 0.1), PALETTE.wall);
  walls.position.y = base + H / 2;
  root.add(foundation, walls);

  // Gable: a triangular prism of wall colour under the roof.
  const gableShape = new Shape();
  gableShape.moveTo(-W / 2, 0);
  gableShape.lineTo(W / 2, 0);
  gableShape.lineTo(0, rise);
  gableShape.closePath();
  const gableGeometry = new ExtrudeGeometry(gableShape, { depth: D - 0.02, bevelEnabled: false });
  gableGeometry.translate(0, 0, -(D - 0.02) / 2);
  const gable = part(gableGeometry, PALETTE.wall);
  gable.position.y = base + H - 0.01;
  root.add(gable);

  // Two roof slabs meeting at the ridge, with a generous cartoon overhang.
  const top = base + H + rise;
  const angle = Math.atan2(rise, W / 2);
  const overhang = 0.55;
  const slabLength = W / 2 / Math.cos(angle) + overhang;
  const slabThickness = 0.3;
  const slabDepth = D + 0.8;
  const slabGeometry = new RoundedBoxGeometry(slabLength, slabThickness, slabDepth, 2, 0.1);
  for (const side of [1, -1]) {
    const slab = part(slabGeometry, PALETTE.roof);
    const dx = Math.cos(angle) * side;
    const dy = -Math.sin(angle);
    const nx = Math.sin(angle) * side;
    const ny = Math.cos(angle);
    slab.position.set(dx * (slabLength / 2 - 0.08) + nx * (slabThickness / 2), top + dy * (slabLength / 2 - 0.08) + ny * (slabThickness / 2), 0);
    slab.rotation.z = -angle * side;
    root.add(slab);
  }
  const ridge = part(new CylinderGeometry(0.2, 0.2, slabDepth + 0.08, 12), PALETTE.roofDark);
  ridge.rotation.x = Math.PI / 2;
  ridge.position.y = top + 0.2;
  root.add(ridge);

  // Roof shingle stripes on the lawn-facing slab for a bit of texture.
  for (let i = 1; i <= 3; i++) {
    const t = i / 4;
    const stripe = part(g.box, PALETTE.roofDark, { castShadow: false });
    const along = t * (slabLength - overhang * 0.2);
    stripe.scale.set(0.08, 0.05, slabDepth - 0.1);
    stripe.position.set(
      Math.cos(angle) * along + Math.sin(angle) * (slabThickness + 0.01),
      top - Math.sin(angle) * along + Math.cos(angle) * (slabThickness + 0.01),
      0,
    );
    stripe.rotation.z = -angle;
    root.add(stripe);
  }

  // Chimney on the back slope.
  const chimney = part(g.box, PALETTE.chimney);
  chimney.scale.set(0.7, 1.7, 0.7);
  chimney.position.set(-W * 0.22, top - 0.1, -D * 0.26);
  const cap = part(g.box, PALETTE.roofDark);
  cap.scale.set(0.9, 0.2, 0.9);
  cap.position.set(chimney.position.x, chimney.position.y + 0.9, chimney.position.z);
  root.add(chimney, cap);

  const fx = W / 2;

  // Front door with frame, knob and a little awning.
  const frame = part(g.box, PALETTE.wallTrim);
  frame.scale.set(0.12, 2.12, 1.38);
  frame.position.set(fx + 0.03, base + 1.06, 0);
  const door = part(g.box, PALETTE.door);
  door.scale.set(0.14, 1.9, 1.1);
  door.position.set(fx + 0.07, base + 0.95, 0);
  const knob = part(g.sphereLow, PALETTE.doorKnob, { castShadow: false });
  knob.scale.setScalar(0.08);
  knob.position.set(fx + 0.17, base + 0.95, 0.34);
  const awning = part(new RoundedBoxGeometry(0.95, 0.14, 1.9, 2, 0.05), PALETTE.roof);
  awning.position.set(fx + 0.42, base + 2.4, 0);
  awning.rotation.z = -0.38;
  root.add(frame, door, knob, awning);

  // Front step.
  const step = part(new RoundedBoxGeometry(0.9, 0.22, 1.6, 2, 0.06), PALETTE.stone);
  step.position.set(fx + 0.5, 0.11, 0);
  root.add(step);

  // Windows: two on the lawn side, one on the side facing the camera.
  const addWindow = (x: number, y: number, z: number, facesX: boolean) => {
    const win = new Group();
    const trim = part(g.box, PALETTE.wallTrim);
    trim.scale.set(0.1, 1.12, 1.12);
    const glass = part(g.box, PALETTE.window, { castShadow: false });
    glass.scale.set(0.12, 0.88, 0.88);
    const barH = part(g.box, PALETTE.wallTrim, { castShadow: false });
    barH.scale.set(0.14, 0.07, 0.9);
    const barV = part(g.box, PALETTE.wallTrim, { castShadow: false });
    barV.scale.set(0.14, 0.9, 0.07);
    const sill = part(g.box, PALETTE.wallTrim);
    sill.scale.set(0.26, 0.1, 1.28);
    sill.position.set(0.06, -0.6, 0);
    win.add(trim, glass, barH, barV, sill);
    win.position.set(x, y, z);
    if (!facesX) win.rotation.y = -Math.PI / 2;
    root.add(win);
    return win;
  };
  const winY = base + 1.75;
  for (const z of [-1.95, 1.95]) {
    addWindow(fx + 0.03, winY, z, true);
    // Flower box under each lawn-side window.
    const box = part(g.box, PALETTE.deck);
    box.scale.set(0.38, 0.3, 1.2);
    box.position.set(fx + 0.2, winY - 0.82, z);
    root.add(box);
    for (let i = 0; i < 3; i++) {
      const flower = createFlower(rng, rng.pick(PALETTE.petals), 0.55);
      flower.position.set(fx + 0.22, winY - 0.67, z - 0.38 + i * 0.38);
      root.add(flower);
    }
  }
  addWindow(0, winY, D / 2 + 0.03, false);

  // Round attic window in the gable facing the camera.
  const attic = new Group();
  const atticFrame = part(new CylinderGeometry(0.42, 0.42, 0.1, 20), PALETTE.wallTrim);
  const atticGlass = part(new CylinderGeometry(0.3, 0.3, 0.12, 20), PALETTE.window, { castShadow: false });
  attic.add(atticFrame, atticGlass);
  attic.rotation.x = Math.PI / 2;
  attic.position.set(0, base + H + rise * 0.42, D / 2 + 0.02);
  root.add(attic);

  return { root, frontX: fx + 0.95, height: top + 1.1 };
}
