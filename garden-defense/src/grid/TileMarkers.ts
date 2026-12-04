import {
  type BufferGeometry,
  DoubleSide,
  ExtrudeGeometry,
  Group,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  Shape,
  ShapeGeometry,
  Vector3,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { GRID_CONFIG } from "../config.ts";
import type { System } from "../core/System.ts";
import { roundedFrameShape } from "../render/shapes.ts";
import { radialTexture } from "../render/textures.ts";
import { PALETTE } from "../theme/palette.ts";
import { disposeObject } from "../utils/dispose.ts";
import { damp } from "../utils/math.ts";
import { type CellCoord, type GridLayout, sameCell } from "./GridLayout.ts";
import type { GridView } from "./GridView.ts";

const BRACKET_ARM = 0.56;
const BRACKET_WIDTH = 0.17;
const _target = new Vector3();

/**
 * Floating markers drawn over the grid:
 * - a soft white frame that glides to whichever tile the pointer is over;
 * - four golden corner brackets that bob around the selected tile, over a
 *   warm glow.
 * They use unlit materials so they stay crisp in sun and shade alike.
 */
/** The hover frame's colour. */
export type HoverTone = "neutral" | "valid" | "invalid" | "dig";

export class TileMarkers implements System {
  readonly root = new Group();
  /** When false the markers stop bobbing and pulsing (reduced-motion preference). */
  animate = true;
  private readonly layout: GridLayout;
  private readonly view: GridView;
  private readonly hoverRing: Mesh;
  private readonly hoverMaterial: MeshBasicMaterial;
  private readonly selection = new Group();
  private readonly brackets: Mesh;
  private readonly selectionMaterial: MeshBasicMaterial;
  private readonly glow: Mesh;
  private readonly glowMaterial: MeshBasicMaterial;
  private hovered: CellCoord | null = null;
  private selected: CellCoord | null = null;
  private hoverAlpha = 0;
  private selectAlpha = 0;
  private selectScale = 1;
  private hoverVisibleLastFrame = false;

  constructor(layout: GridLayout, view: GridView) {
    this.layout = layout;
    this.view = view;
    this.root.name = "tile-markers";
    const tile = layout.tileSize - GRID_CONFIG.tileGap;

    this.hoverMaterial = new MeshBasicMaterial({
      color: PALETTE.hoverRing,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      toneMapped: false,
      side: DoubleSide,
    });
    const ring = new ShapeGeometry(roundedFrameShape(tile - 0.12, tile - 0.12, 0.28, 0.13), 6);
    ring.rotateX(-Math.PI / 2);
    this.hoverRing = new Mesh(ring, this.hoverMaterial);
    this.hoverRing.name = "hover-ring";
    this.hoverRing.renderOrder = 2;
    this.hoverRing.visible = false;
    this.root.add(this.hoverRing);

    this.glowMaterial = new MeshBasicMaterial({
      color: PALETTE.selectMarker,
      map: radialTexture(),
      transparent: true,
      opacity: 0,
      depthWrite: false,
      toneMapped: false,
    });
    const glowGeometry = new PlaneGeometry(tile * 1.25, tile * 1.25);
    glowGeometry.rotateX(-Math.PI / 2);
    this.glow = new Mesh(glowGeometry, this.glowMaterial);
    this.glow.renderOrder = 1;
    this.glow.position.y = 0.02;

    this.selectionMaterial = new MeshBasicMaterial({
      color: PALETTE.selectMarker,
      transparent: true,
      opacity: 0,
      toneMapped: false,
    });
    this.brackets = new Mesh(createBracketsGeometry(tile / 2 + 0.03), this.selectionMaterial);
    this.brackets.renderOrder = 3;
    this.selection.add(this.glow, this.brackets);
    this.selection.name = "selection-marker";
    this.selection.visible = false;
    this.root.add(this.selection);
  }

  setHovered(cell: CellCoord | null): void {
    this.hovered = cell;
  }

  /** Tints the hover frame: neutral white, green for "you can plant here", red for "taken", gold for "dig this up". */
  setHoverTone(tone: HoverTone): void {
    this.hoverMaterial.color.set(tone === "valid" ? 0xb6ff8a : tone === "invalid" ? 0xff7a6b : tone === "dig" ? 0xffc23d : PALETTE.hoverRing);
  }

  setSelected(cell: CellCoord | null): void {
    const changed = !sameCell(cell, this.selected);
    this.selected = cell;
    if (cell && changed) {
      this.layout.cellCenter(cell, _target);
      this.selection.position.set(_target.x, this.view.surfaceY(cell), _target.z);
      this.selectScale = 1.4;
      this.selectAlpha = Math.min(this.selectAlpha, 0.3);
    }
  }

  update(dt: number, elapsed: number): void {
    const t = this.animate ? elapsed : 0;

    // Hover frame: hidden while it sits on the selected tile, which has its own marker.
    const showHover = !!this.hovered && !sameCell(this.hovered, this.selected);
    this.hoverAlpha = damp(this.hoverAlpha, showHover ? 1 : 0, 18, dt);
    if (this.hovered) {
      this.layout.cellCenter(this.hovered, _target);
      _target.y = this.view.surfaceY(this.hovered) + 0.02;
      if (!this.hoverVisibleLastFrame) this.hoverRing.position.copy(_target);
      else {
        const p = this.hoverRing.position;
        p.set(damp(p.x, _target.x, 26, dt), damp(p.y, _target.y, 26, dt), damp(p.z, _target.z, 26, dt));
      }
    }
    const pulse = 1 + Math.sin(t * 5) * 0.025;
    this.hoverRing.scale.setScalar((0.9 + 0.1 * this.hoverAlpha) * pulse);
    this.hoverMaterial.opacity = 0.92 * this.hoverAlpha;
    this.hoverRing.visible = this.hoverAlpha > 0.01;
    this.hoverVisibleLastFrame = this.hoverRing.visible;

    // Selection: brackets bob and breathe over a soft glow.
    this.selectAlpha = damp(this.selectAlpha, this.selected ? 1 : 0, 14, dt);
    this.selectScale = damp(this.selectScale, 1, 11, dt);
    this.selectionMaterial.opacity = this.selectAlpha;
    this.glowMaterial.opacity = this.selectAlpha * (0.5 + Math.sin(t * 3.2) * 0.08);
    this.selection.visible = this.selectAlpha > 0.01;
    if (this.selected) {
      this.layout.cellCenter(this.selected, _target);
      this.selection.position.set(_target.x, this.view.surfaceY(this.selected), _target.z);
    }
    const breathe = 1 + Math.sin(t * 4.2) * 0.04;
    this.brackets.scale.set(breathe, 1, breathe);
    this.brackets.position.y = 0.16 + Math.sin(t * 3.1) * 0.05;
    this.selection.scale.setScalar(this.selectScale);
  }

  dispose(): void {
    disposeObject(this.root);
  }
}

/** Four chunky L-shaped corner pieces lying flat around a square of half-size `half`. */
function createBracketsGeometry(half: number): BufferGeometry {
  const a = BRACKET_ARM;
  const w = BRACKET_WIDTH;
  const shape = new Shape();
  shape.moveTo(0, 0);
  shape.lineTo(a, 0);
  shape.lineTo(a, w);
  shape.lineTo(w, w);
  shape.lineTo(w, a);
  shape.lineTo(0, a);
  shape.closePath();
  const piece = new ExtrudeGeometry(shape, {
    depth: 0.09,
    bevelEnabled: true,
    bevelThickness: 0.025,
    bevelSize: 0.025,
    bevelSegments: 2,
  });
  // Lay flat: arms along +X and -Z, thickness up; corner at the square's front-left.
  piece.rotateX(-Math.PI / 2);
  piece.translate(-half, 0, half);
  const pieces = [0, 1, 2, 3].map((k) => piece.clone().applyMatrix4(new Matrix4().makeRotationY((k * Math.PI) / 2)));
  return mergeGeometries(pieces)!;
}
