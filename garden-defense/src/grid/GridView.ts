import { Color, Group, InstancedMesh, Matrix4, Quaternion, Vector3 } from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { GRID_CONFIG, INTERACTION_CONFIG } from "../config.ts";
import type { System } from "../core/System.ts";
import { paintGradient } from "../geometry/organic.ts";
import { cartoon } from "../render/materials.ts";
import { grassTexture } from "../render/textures.ts";
import { PALETTE } from "../theme/palette.ts";
import { disposeObject } from "../utils/dispose.ts";
import { damp } from "../utils/math.ts";
import { createFieldBed } from "./FieldBed.ts";
import { type CellCoord, type GridLayout, sameCell } from "./GridLayout.ts";

interface TileState {
  readonly cell: CellCoord;
  readonly baseColor: Color;
  hover: number;
  select: number;
  lane: number;
  /** 1 right after a tap, decays to 0: drives the hop-and-squash animation. */
  pop: number;
  /** 1 right after a refused action, decays to 0: a quick side-to-side shake. */
  shake: number;
}

export interface GridViewOptions {
  /** Called on frames where tiles move, so the shadow map can be refreshed. */
  onShadowsDirty?: () => void;
}

const POP_DURATION = 0.42;
const SHAKE_DURATION = 0.45;
const SETTLED = 0.002;
const _color = new Color();
const _hover = new Color(PALETTE.tileHover);
const _selected = new Color(PALETTE.tileSelected);
const _refused = new Color(0xff8a70);
const _m = new Matrix4();
const _p = new Vector3();
const _s = new Vector3();
const _q = new Quaternion();

/**
 * Turns per-instance tile ids into a quarter-turn rotation and an offset of
 * the grass texture, so the 45 tiles do not look stamped from one image.
 */
const UV_JITTER = /* glsl */ `
#ifdef USE_MAP
{
  float tid = float(gl_InstanceID);
  float rot = floor(mod(tid * 7.0, 4.0)) * 1.5707963;
  vec2 c = vMapUv - 0.5;
  float cs = cos(rot);
  float sn = sin(rot);
  vMapUv = vec2(c.x * cs - c.y * sn, c.x * sn + c.y * cs) + 0.5 + vec2(fract(tid * 0.371), fract(tid * 0.619));
}
#endif
`;

/**
 * Renders the 5×9 lawn as one instanced mesh: rounded turf blocks in two
 * alternating greens with fine grass detail, darkening towards their base
 * for depth. Tiles animate smoothly between their normal, hovered, selected
 * and "same lane as hover" looks, and hop when tapped.
 */
export class GridView implements System {
  readonly root = new Group();
  readonly mesh: InstancedMesh;
  private readonly layout: GridLayout;
  private readonly states: TileState[] = [];
  private readonly baseY: number;
  private readonly onShadowsDirty?: () => void;
  private hovered: CellCoord | null = null;
  private selected: CellCoord | null = null;
  private dirty = true;

  constructor(layout: GridLayout, options: GridViewOptions = {}) {
    this.layout = layout;
    this.onShadowsDirty = options.onShadowsDirty;
    this.root.name = "grid";
    this.root.add(createFieldBed(layout));

    const size = layout.tileSize - GRID_CONFIG.tileGap;
    const block = new RoundedBoxGeometry(size, GRID_CONFIG.tileHeight, size, 3, GRID_CONFIG.tileRadius);
    const geometry = paintGradient(block, 0x7d8a6e, 0xffffff, { curve: 3 });
    const material = cartoon({ map: grassTexture(), vertexColors: true, rim: 0.12 });
    const baseCompile = material.onBeforeCompile;
    material.onBeforeCompile = (shader, renderer) => {
      baseCompile.call(material, shader, renderer);
      shader.vertexShader = shader.vertexShader.replace("#include <uv_vertex>", `#include <uv_vertex>\n${UV_JITTER}`);
    };
    material.customProgramCacheKey = () => "cartoon-tiles-v1";

    this.mesh = new InstancedMesh(geometry, material, layout.cellCount);
    this.mesh.name = "tiles";
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.baseY = GRID_CONFIG.bedHeight + GRID_CONFIG.tileHeight / 2;
    for (const cell of layout.cells()) {
      const baseColor = new Color((cell.row + cell.col) % 2 === 0 ? PALETTE.tileLight : PALETTE.tileDark);
      this.states.push({ cell, baseColor, hover: 0, select: 0, lane: 0, pop: 0, shake: 0 });
    }
    this.root.add(this.mesh);
    this.update(0, 0);
    this.mesh.computeBoundingSphere();
  }

  setHovered(cell: CellCoord | null): void {
    this.hovered = cell;
    this.dirty = true;
  }

  setSelected(cell: CellCoord | null): void {
    this.selected = cell;
    this.dirty = true;
  }

  /** Plays the tap hop on a tile. */
  pop(cell: CellCoord): void {
    const state = this.state(cell);
    if (state) state.pop = 1;
    this.dirty = true;
  }

  /** A quick "no" shake with a warm flash, e.g. when a tile is already taken. */
  shake(cell: CellCoord): void {
    const state = this.state(cell);
    if (state) state.shake = 1;
    this.dirty = true;
  }

  /** Current (animated) height of a tile's top face. */
  surfaceY(cell: CellCoord): number {
    const s = this.state(cell);
    return this.tileY(s) + GRID_CONFIG.tileHeight / 2;
  }

  update(dt: number, elapsed: number): void {
    const rate = INTERACTION_CONFIG.smoothing;
    let moving = false;
    let changed = this.dirty;
    for (const s of this.states) {
      const isHover = sameCell(s.cell, this.hovered);
      const isSelected = sameCell(s.cell, this.selected);
      const inLane = !!this.hovered && this.hovered.row === s.cell.row && !isHover;
      const liftBefore = Math.max(s.hover, s.select);
      const laneBefore = s.lane;
      const popBefore = s.pop + s.shake;
      s.hover = settle(damp(s.hover, isHover ? 1 : 0, rate, dt), isHover ? 1 : 0);
      s.select = settle(damp(s.select, isSelected ? 1 : 0, rate, dt), isSelected ? 1 : 0);
      s.lane = settle(damp(s.lane, inLane ? 1 : 0, rate * 0.7, dt), inLane ? 1 : 0);
      s.pop = Math.max(0, s.pop - dt / POP_DURATION);
      s.shake = Math.max(0, s.shake - dt / SHAKE_DURATION);
      // Height changes move shadows; colour-only changes do not.
      if (popBefore > 0 || Math.max(s.hover, s.select) !== liftBefore) moving = true;
      if (s.lane !== laneBefore || isSelected || s.select > 0) changed = true;
    }
    changed ||= moving;
    if (!changed) return;
    this.dirty = false;

    const glow = 0.06 * Math.sin(elapsed * 3.2);
    this.states.forEach((s, i) => {
      // Hop and squash: up, stretch, land, settle.
      const stretch = s.pop > 0 ? Math.sin((1 - s.pop) * Math.PI * 2) * 0.16 * s.pop : 0;
      const shakeX = s.shake > 0 ? Math.sin(s.shake * Math.PI * 7) * 0.09 * s.shake : 0;
      _p.set(this.layout.columnX(s.cell.col) + shakeX, this.tileY(s), this.layout.laneZ(s.cell.row));
      _s.set(1 - stretch * 0.4, 1 + stretch, 1 - stretch * 0.4);
      this.mesh.setMatrixAt(i, _m.compose(_p, _q, _s));

      _color
        .copy(s.baseColor)
        .lerp(_hover, s.lane * 0.14)
        .lerp(_hover, s.hover * 0.45)
        .lerp(_selected, s.select * (0.42 + glow))
        .lerp(_refused, s.shake * 0.5);
      this.mesh.setColorAt(i, _color);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    if (moving) this.onShadowsDirty?.();
  }

  dispose(): void {
    disposeObject(this.root);
  }

  /** Resting height plus hover/selection lift plus the tap hop. */
  private tileY(s: TileState | undefined): number {
    if (!s) return this.baseY;
    const hop = s.pop > 0 ? Math.sin((1 - s.pop) * Math.PI) * 0.2 : 0;
    return this.baseY + Math.max(s.hover, s.select) * INTERACTION_CONFIG.hoverLift + hop;
  }

  private state(cell: CellCoord): TileState | undefined {
    return this.layout.inBounds(cell) ? this.states[this.layout.indexOf(cell)] : undefined;
  }
}

/** Snaps a smoothed value onto its target once it is visually there. */
function settle(value: number, target: number): number {
  return Math.abs(value - target) < SETTLED ? target : value;
}
