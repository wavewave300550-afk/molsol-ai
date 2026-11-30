import {
  DoubleSide,
  ExtrudeGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  Shape,
  ShapeGeometry,
  Vector3,
} from "three";
import { GRID_CONFIG } from "../config.ts";
import type { System } from "../core/System.ts";
import { roundedFrameShape } from "../render/shapes.ts";
import { PALETTE } from "../theme/palette.ts";
import { disposeObject } from "../utils/dispose.ts";
import { damp } from "../utils/math.ts";
import { type CellCoord, type GridLayout, sameCell } from "./GridLayout.ts";
import type { GridView } from "./GridView.ts";

const BRACKET_ARM = 0.56;
const BRACKET_WIDTH = 0.17;
const BRACKET_DEPTH = 0.09;
const _target = new Vector3();

/**
 * Floating markers drawn over the grid:
 * - a soft white frame that glides to whichever tile the pointer is over;
 * - four golden corner brackets that bob around the selected tile.
 * They use unlit materials so they stay crisp in sun and shadow alike.
 */
export class TileMarkers implements System {
  readonly root = new Group();
  private readonly hoverRing: Mesh;
  private readonly hoverMaterial: MeshBasicMaterial;
  private readonly selection = new Group();
  private readonly brackets: Mesh[] = [];
  private readonly selectionMaterial: MeshBasicMaterial;

  private hovered: CellCoord | null = null;
  private selected: CellCoord | null = null;
  private hoverAlpha = 0;
  private selectAlpha = 0;
  private selectScale = 1;
  private hoverVisibleLastFrame = false;
  /** When false the markers stop bobbing and pulsing (reduced-motion preference). */
  animate = true;

  private readonly layout: GridLayout;
  private readonly view: GridView;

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

    this.selectionMaterial = new MeshBasicMaterial({
      color: PALETTE.selectMarker,
      transparent: true,
      opacity: 0,
      toneMapped: false,
    });
    const bracketGeometry = createBracketGeometry();
    for (let i = 0; i < 4; i++) {
      const pivot = new Group();
      pivot.rotation.y = (i * Math.PI) / 2;
      const bracket = new Mesh(bracketGeometry, this.selectionMaterial);
      bracket.castShadow = true;
      pivot.add(bracket);
      this.brackets.push(bracket);
      this.selection.add(pivot);
    }
    this.selection.name = "selection-marker";
    this.selection.visible = false;
    this.root.add(this.selection);
  }

  setHovered(cell: CellCoord | null): void {
    this.hovered = cell;
  }

  setSelected(cell: CellCoord | null): void {
    const changed = !sameCell(cell, this.selected);
    this.selected = cell;
    if (cell && changed) {
      // Snap to the new tile and play a small "pop in".
      this.layout.cellCenter(cell, _target);
      this.selection.position.set(_target.x, this.view.surfaceY(cell), _target.z);
      this.selectScale = 1.35;
      this.selectAlpha = Math.min(this.selectAlpha, 0.35);
    }
  }

  update(dt: number, elapsed: number): void {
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
    const t = this.animate ? elapsed : 0;
    const pulse = 1 + Math.sin(t * 5) * 0.025;
    this.hoverRing.scale.setScalar((0.9 + 0.1 * this.hoverAlpha) * pulse);
    this.hoverMaterial.opacity = 0.92 * this.hoverAlpha;
    this.hoverRing.visible = this.hoverAlpha > 0.01;
    this.hoverVisibleLastFrame = this.hoverRing.visible;

    // Selection brackets: bob up and down and gently breathe outwards.
    this.selectAlpha = damp(this.selectAlpha, this.selected ? 1 : 0, 16, dt);
    this.selectScale = damp(this.selectScale, 1, 12, dt);
    this.selectionMaterial.opacity = this.selectAlpha;
    this.selection.visible = this.selectAlpha > 0.01;
    if (this.selected) {
      this.layout.cellCenter(this.selected, _target);
      this.selection.position.set(_target.x, this.view.surfaceY(this.selected), _target.z);
    }
    const half = (this.layout.tileSize - GRID_CONFIG.tileGap) / 2;
    const spread = half + 0.02 + Math.sin(t * 4.2) * 0.045;
    const lift = 0.16 + Math.sin(t * 3.1) * 0.05;
    for (const bracket of this.brackets) bracket.position.set(-spread, lift, spread);
    this.selection.scale.setScalar(this.selectScale);
  }

  dispose(): void {
    disposeObject(this.root);
  }
}

/** An L-shaped corner piece lying flat, with its corner at the origin and arms along +X and -Z. */
function createBracketGeometry(): ExtrudeGeometry {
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
  const geometry = new ExtrudeGeometry(shape, {
    depth: BRACKET_DEPTH,
    bevelEnabled: true,
    bevelThickness: 0.025,
    bevelSize: 0.025,
    bevelSegments: 2,
  });
  geometry.rotateX(-Math.PI / 2);
  return geometry;
}
