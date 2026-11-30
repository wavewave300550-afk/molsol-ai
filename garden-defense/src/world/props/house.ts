import { CylinderGeometry, ExtrudeGeometry, Group, Shape, Vector3 } from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { cartoon } from "../../render/materials.ts";
import { brickTexture, sidingTexture } from "../../render/textures.ts";
import { PALETTE } from "../../theme/palette.ts";
import type { Random } from "../../utils/random.ts";
import { block, geo, part } from "./common.ts";
import { createFlower } from "./flowers.ts";

export interface HouseInfo {
  readonly root: Group;
  /** Local X of the bottom step: the edge of the house facing the lawn. */
  readonly frontX: number;
  /** Total height (roof ridge), for camera framing. */
  readonly height: number;
  /** Local position at the top of the chimney, where smoke comes out. */
  readonly chimneyTop: Vector3;
  readonly width: number;
  readonly depth: number;
}

const BOARD = 0.27;

/**
 * A cosy suburban cottage seen from its back garden: lap siding, a shingled
 * gable roof with white bargeboards, a brick chimney, gutters, shuttered
 * windows with flower boxes, and a back door opening onto a railed deck.
 *
 * Origin: centre of the footprint at ground level. The deck and door face +X
 * (the lawn); +Z faces the camera.
 */
export function createHouse(rng: Random): HouseInfo {
  const W = 4.8;
  const D = 6.6;
  const H = 2.9;
  const base = 0.42;
  const rise = 2.3;
  const overhang = 0.5;
  const g = geo();
  const root = new Group();
  root.name = "house";

  // --- Foundation and walls -------------------------------------------------
  const foundation = part(new RoundedBoxGeometry(W + 0.32, base, D + 0.32, 2, 0.06), PALETTE.foundation);
  foundation.position.y = base / 2;
  root.add(foundation);

  const wallTexture = sidingTexture().clone();
  wallTexture.repeat.set(1, H / (8 * BOARD));
  wallTexture.needsUpdate = true;
  const walls = part(new RoundedBoxGeometry(W, H, D, 2, 0.05), cartoon({ map: wallTexture, color: PALETTE.wall }));
  walls.position.y = base + H / 2;
  walls.name = "walls";
  root.add(walls);

  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      root.add(block(PALETTE.trim, [0.22, H, 0.22], [(sx * W) / 2, base + H / 2, (sz * D) / 2]));
    }
    root.add(block(PALETTE.trim, [0.08, 0.2, D], [sx * (W / 2 + 0.03), base + H - 0.1, 0]));
  }
  for (const sz of [-1, 1]) root.add(block(PALETTE.trim, [W, 0.16, 0.08], [0, base + H - 0.08, sz * (D / 2 + 0.03)]));

  // Gable ends, sided like the walls.
  const gableShape = new Shape();
  gableShape.moveTo(-W / 2, 0);
  gableShape.lineTo(W / 2, 0);
  gableShape.lineTo(0, rise);
  gableShape.closePath();
  const gableGeometry = new ExtrudeGeometry(gableShape, { depth: D - 0.04, bevelEnabled: false });
  gableGeometry.translate(0, 0, -(D - 0.04) / 2);
  const gableTexture = sidingTexture().clone();
  gableTexture.repeat.set(1, 1 / (8 * BOARD));
  gableTexture.needsUpdate = true;
  const gable = part(gableGeometry, cartoon({ map: gableTexture, color: PALETTE.wall }));
  gable.position.y = base + H - 0.01;
  root.add(gable);

  // --- Roof -----------------------------------------------------------------
  const top = base + H + rise;
  const angle = Math.atan2(rise, W / 2);
  const slabLength = W / 2 / Math.cos(angle) + overhang;
  const slabThickness = 0.16;
  const slabDepth = D + 0.9;
  const rows = 7;
  for (const side of [1, -1]) {
    const dx = Math.cos(angle) * side;
    const dy = -Math.sin(angle);
    const nx = Math.sin(angle) * side;
    const ny = Math.cos(angle);
    const along = (t: number, lift: number, target: Vector3) =>
      target.set(dx * t + nx * lift, top + dy * t + ny * lift, 0);
    const p = new Vector3();

    const slab = part(new RoundedBoxGeometry(slabLength, slabThickness, slabDepth, 2, 0.05), PALETTE.roofDark);
    along(slabLength / 2 - 0.08, slabThickness / 2, p);
    slab.position.copy(p);
    slab.rotation.z = -angle * side;
    root.add(slab);

    // Overlapping shingle courses, each tipped up a little at its lower edge.
    const step = slabLength / rows;
    for (let i = 0; i < rows; i++) {
      const color = rng.chance(0.5) ? PALETTE.roof : PALETTE.roofLight;
      const course = block(color, [step + 0.1, 0.09, slabDepth - 0.04], [0, 0, 0], { rounded: true });
      along(step * (i + 0.5), slabThickness + 0.03, p);
      course.position.copy(p);
      course.rotation.z = -angle * side + side * 0.07;
      root.add(course);
    }

    // White bargeboards framing the gable ends.
    for (const sz of [-1, 1]) {
      const board = block(PALETTE.trim, [slabLength + 0.06, 0.24, 0.1], [0, 0, 0]);
      along(slabLength / 2 - 0.05, slabThickness / 2 + 0.03, p);
      board.position.set(p.x, p.y, sz * (slabDepth / 2 + 0.03));
      board.rotation.z = -angle * side;
      root.add(board);
    }

    // Gutter along the eave.
    const eave = along(slabLength - 0.06, -0.02, new Vector3());
    const gutter = part(new CylinderGeometry(0.09, 0.09, slabDepth - 0.2, 10), PALETTE.gutter);
    gutter.rotation.x = Math.PI / 2;
    gutter.position.set(eave.x, eave.y - 0.05, 0);
    root.add(gutter);
    if (side === 1) {
      const pipeX = W / 2 + 0.14;
      const pipeZ = D / 2 - 0.25;
      const pipe = part(new CylinderGeometry(0.065, 0.065, eave.y - 0.15, 8), PALETTE.gutter);
      pipe.position.set(pipeX, (eave.y - 0.15) / 2 + 0.05, pipeZ);
      const elbow = part(new CylinderGeometry(0.065, 0.065, eave.x - pipeX + 0.1, 8), PALETTE.gutter);
      elbow.rotation.z = Math.PI / 2;
      elbow.position.set((eave.x + pipeX) / 2, eave.y - 0.12, pipeZ);
      const shoe = part(new CylinderGeometry(0.065, 0.065, 0.3, 8), PALETTE.gutter);
      shoe.rotation.z = Math.PI / 2;
      shoe.position.set(pipeX + 0.12, 0.1, pipeZ);
      root.add(pipe, elbow, shoe);
    }
  }
  const ridge = part(new CylinderGeometry(0.17, 0.17, slabDepth + 0.12, 12), PALETTE.roofDark);
  ridge.rotation.x = Math.PI / 2;
  ridge.position.y = top + slabThickness + 0.08;
  root.add(ridge);

  // Brick chimney on the far slope.
  const chimneyTexture = brickTexture().clone();
  chimneyTexture.repeat.set(1.2, 2.4);
  chimneyTexture.needsUpdate = true;
  const chimneyX = -W * 0.24;
  const chimneyZ = -D * 0.24;
  const chimney = part(new RoundedBoxGeometry(0.85, 2.1, 0.85, 2, 0.05), cartoon({ map: chimneyTexture, color: PALETTE.chimney }));
  chimney.position.set(chimneyX, top - 0.25, chimneyZ);
  root.add(chimney);
  root.add(block(PALETTE.stoneLight, [1.02, 0.16, 1.02], [chimneyX, top + 0.86, chimneyZ], { rounded: true }));
  root.add(block(0x5b4a44, [0.55, 0.04, 0.55], [chimneyX, top + 0.95, chimneyZ]));
  const chimneyTop = new Vector3(chimneyX, top + 1.0, chimneyZ);

  // --- Lawn-side facade -------------------------------------------------------
  const fx = W / 2;
  // Back door.
  root.add(block(PALETTE.trim, [0.1, 2.18, 1.34], [fx + 0.03, base + 1.09, 0]));
  root.add(block(PALETTE.accent, [0.12, 1.98, 1.08], [fx + 0.06, base + 0.99, 0]));
  root.add(block(PALETTE.window, [0.13, 0.5, 0.64], [fx + 0.08, base + 1.48, 0]));
  root.add(block(PALETTE.trim, [0.14, 0.05, 0.64], [fx + 0.085, base + 1.48, 0]));
  root.add(block(PALETTE.trim, [0.14, 0.5, 0.05], [fx + 0.085, base + 1.48, 0]));
  for (const z of [-0.24, 0.24]) root.add(block(PALETTE.accentDark, [0.13, 0.55, 0.36], [fx + 0.075, base + 0.52, z]));
  const knob = part(g.sphereLow, PALETTE.doorKnob, { castShadow: false });
  knob.scale.setScalar(0.075);
  knob.position.set(fx + 0.17, base + 1.0, 0.36);
  root.add(knob);

  // Little gabled canopy over the door, on two brackets.
  const canopyRidgeY = base + 2.62;
  for (const side of [1, -1]) {
    const slab = block(PALETTE.roof, [1.0, 0.1, 0.98], [0, 0, 0], { rounded: true });
    slab.position.set(fx + 0.48, canopyRidgeY - Math.sin(0.5) * 0.49, side * Math.cos(0.5) * 0.49);
    slab.rotation.x = side * 0.5;
    root.add(slab);
    const bracket = block(PALETTE.trim, [0.6, 0.08, 0.08], [fx + 0.26, base + 2.22, side * 0.72]);
    bracket.rotation.z = -0.6;
    root.add(bracket);
  }

  // Lantern beside the door.
  root.add(block(PALETTE.trim, [0.05, 0.42, 0.24], [fx + 0.03, base + 1.75, 0.98]));
  root.add(block(0x46424f, [0.26, 0.07, 0.26], [fx + 0.18, base + 1.95, 0.98]));
  root.add(block(PALETTE.lantern, [0.2, 0.28, 0.2], [fx + 0.18, base + 1.77, 0.98], { castShadow: false }));
  root.add(block(0x46424f, [0.22, 0.05, 0.22], [fx + 0.18, base + 1.61, 0.98]));

  const winY = base + 1.62;
  for (const z of [-2.15, 2.15]) {
    const win = createWindow(rng, true);
    win.position.set(fx, winY, z);
    root.add(win);
  }
  const southWindow = createWindow(rng, true);
  southWindow.position.set(0.15, winY, D / 2);
  southWindow.rotation.y = -Math.PI / 2;
  root.add(southWindow);

  // Round attic window in the camera-facing gable.
  const attic = new Group();
  const atticFrame = part(new CylinderGeometry(0.42, 0.42, 0.1, 22), PALETTE.trim);
  const atticGlass = part(new CylinderGeometry(0.31, 0.31, 0.12, 22), PALETTE.window, { castShadow: false });
  attic.add(atticFrame, atticGlass);
  attic.add(block(PALETTE.trim, [0.06, 0.13, 0.62], [0, 0, 0]), block(PALETTE.trim, [0.62, 0.13, 0.06], [0, 0, 0]));
  attic.rotation.x = Math.PI / 2;
  attic.position.set(0, base + H + rise * 0.42, D / 2 + 0.02);
  root.add(attic);

  // --- Deck -----------------------------------------------------------------
  const deckDepth = 2.1;
  const deckWidth = 3.6;
  const deckTop = base;
  root.add(block(PALETTE.deckDark, [deckDepth, deckTop - 0.07, deckWidth], [fx + deckDepth / 2, (deckTop - 0.07) / 2, 0]));
  const planks = 9;
  const plankPitch = deckDepth / planks;
  for (let i = 0; i < planks; i++) {
    const tone = rng.chance(0.5) ? PALETTE.deck : 0xd59a60;
    root.add(block(tone, [plankPitch - 0.03, 0.07, deckWidth], [fx + (i + 0.5) * plankPitch, deckTop - 0.035, 0]));
  }
  // Two steps down to the lawn.
  root.add(block(PALETTE.deck, [0.42, 0.28, 1.5], [fx + deckDepth + 0.21, 0.14, 0]));
  root.add(block(PALETTE.deckDark, [0.42, 0.14, 1.5], [fx + deckDepth + 0.63, 0.07, 0]));
  root.add(block(PALETTE.doormat, [0.5, 0.025, 0.9], [fx + 0.4, deckTop + 0.012, 0], { castShadow: false }));

  // White railing on three sides, open at the steps.
  const railTop = deckTop + 0.82;
  const ex = fx + deckDepth - 0.06;
  const hz = deckWidth / 2 - 0.06;
  const rail = (x0: number, z0: number, x1: number, z1: number) => {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const alongX = Math.abs(x1 - x0) > Math.abs(z1 - z0);
    const cx = (x0 + x1) / 2;
    const cz = (z0 + z1) / 2;
    root.add(block(PALETTE.trim, alongX ? [len, 0.08, 0.1] : [0.1, 0.08, len], [cx, railTop, cz]));
    root.add(block(PALETTE.trim, alongX ? [len, 0.06, 0.08] : [0.08, 0.06, len], [cx, deckTop + 0.12, cz]));
    const count = Math.max(1, Math.round(len / 0.2));
    for (let i = 1; i < count; i++) {
      const t = i / count;
      root.add(block(PALETTE.trim, [0.05, 0.68, 0.05], [x0 + (x1 - x0) * t, deckTop + 0.46, z0 + (z1 - z0) * t]));
    }
    for (const [px, pz] of [
      [x0, z0],
      [x1, z1],
    ] as const) {
      root.add(block(PALETTE.trim, [0.13, 0.92, 0.13], [px, deckTop + 0.44, pz]));
      root.add(block(PALETTE.trim, [0.17, 0.06, 0.17], [px, railTop + 0.06, pz]));
    }
  };
  rail(fx + 0.1, -hz, ex, -hz);
  rail(fx + 0.1, hz, ex, hz);
  rail(ex, -hz, ex, -0.82);
  rail(ex, 0.82, ex, hz);

  return { root, frontX: fx + deckDepth + 0.84, height: top + 0.3, chimneyTop, width: W, depth: D };
}

/**
 * A white-framed window with a glass shine, muntins, sill, teal shutters and
 * a flower box, built facing +X with its centre at the origin.
 */
function createWindow(rng: Random, withBox: boolean): Group {
  const win = new Group();
  win.name = "window";
  const w = 1.05;
  const h = 1.15;
  win.add(block(PALETTE.trim, [0.1, h, w], [0.02, 0, 0]));
  win.add(block(PALETTE.window, [0.11, h - 0.2, w - 0.2], [0.03, 0, 0], { castShadow: false }));
  win.add(block(PALETTE.trim, [0.12, h - 0.2, 0.06], [0.04, 0, 0], { castShadow: false }));
  win.add(block(PALETTE.trim, [0.12, 0.06, w - 0.2], [0.04, 0, 0], { castShadow: false }));
  for (const [y, z, len] of [
    [0.18, -0.2, 0.34],
    [0.26, 0.24, 0.16],
  ] as const) {
    const shine = block(PALETTE.windowShine, [0.115, 0.06, len], [0.04, y, z], { castShadow: false });
    shine.rotation.x = -0.75;
    win.add(shine);
  }
  win.add(block(PALETTE.trim, [0.26, 0.08, w + 0.16], [0.1, -h / 2 - 0.02, 0]));
  for (const side of [-1, 1]) {
    const z = side * (w / 2 + 0.25);
    win.add(block(PALETTE.accent, [0.07, h, 0.4], [0.05, 0, z], { rounded: true }));
    for (const y of [-0.33, -0.11, 0.11, 0.33]) {
      win.add(block(PALETTE.accentDark, [0.075, 0.035, 0.3], [0.06, y, z], { castShadow: false }));
    }
  }
  if (withBox) {
    win.add(block(PALETTE.wood, [0.38, 0.28, w + 0.1], [0.2, -h / 2 - 0.22, 0], { rounded: true }));
    win.add(block(PALETTE.soil, [0.3, 0.04, w], [0.2, -h / 2 - 0.07, 0], { castShadow: false }));
    for (let i = 0; i < 4; i++) {
      const flower = createFlower(rng, rng.pick(["daisy", "cosmos", "tulip"] as const), 0.62);
      flower.position.set(0.2, -h / 2 - 0.08, -0.42 + i * 0.28);
      win.add(flower);
    }
  }
  return win;
}
