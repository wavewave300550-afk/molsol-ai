import { MathUtils, PerspectiveCamera, Vector3 } from "three";
import { CAMERA_CONFIG } from "../config.ts";

export type Margins = {
  top: number;
  bottom: number;
  left: number;
  right: number;
  /**
   * Side panels (e.g. a seed column) that may cover scenery but never the
   * field: the core focus must stay clear of these. Pixels; optional.
   */
  coreLeft?: number;
  coreRight?: number;
};

const NO_MARGIN: Margins = { top: 0, bottom: 0, left: 0, right: 0 };

const _ndc = new Vector3();
const _right = new Vector3();
const _up = new Vector3();

/**
 * Angled top-down camera that keeps a set of world points framed on screen.
 *
 * The view direction is fixed (straight down the lanes, tilted by `pitchDeg`),
 * so rows always read as horizontal stripes. On every resize the rig solves
 * for the distance and centre that fit the focus points inside the screen
 * minus the configured margins, for any aspect ratio.
 */
export class CameraRig {
  readonly camera: PerspectiveCamera;
  private focus: Vector3[] = [];
  private core: Vector3[] = [];
  private readonly direction: Vector3;
  private readonly marginPx: Margins;
  /** Margins converted to normalised device units for the current viewport. */
  private margins: Margins = NO_MARGIN;
  private coreSides = { left: 0, right: 0 };
  readonly target = new Vector3();
  distance = 40;

  constructor(config = CAMERA_CONFIG) {
    this.camera = new PerspectiveCamera(config.fov, 1, config.near, config.far);
    const pitch = MathUtils.degToRad(config.pitchDeg);
    this.direction = new Vector3(0, -Math.sin(pitch), -Math.cos(pitch)).normalize();
    this.marginPx = { ...config.marginPx };
  }

  /**
   * @param points World points to keep visible (field, house front, road...).
   * @param core The must-see subset (the field). On narrow screens where
   *   fitting everything would shrink it below `minCoreShare` of the width,
   *   the rig frames only these and lets the surroundings crop.
   */
  setFocus(points: Vector3[], core: Vector3[] = []): void {
    this.focus = points.map((p) => p.clone());
    this.core = core.map((p) => p.clone());
    this.fit();
  }

  /**
   * Call on every resize with the canvas size in CSS pixels. `marginPx`
   * overrides the configured screen margins (e.g. measured HUD + notch).
   */
  setViewport(width: number, height: number, marginPx: Margins = this.marginPx): void {
    this.camera.aspect = width / height;
    const px = marginPx;
    // Never let the margins eat more than ~40% of an axis on tiny screens.
    const nx = (v: number) => Math.min(0.4, (v * 2) / width);
    const ny = (v: number) => Math.min(0.4, (v * 2) / height);
    this.margins = { top: ny(px.top), bottom: ny(px.bottom), left: nx(px.left), right: nx(px.right) };
    this.coreSides = { left: Math.min(0.45, ((px.coreLeft ?? 0) * 2) / width), right: Math.min(0.45, ((px.coreRight ?? 0) * 2) / width) };
    this.fit();
  }

  /** Re-solve framing for the current aspect ratio. */
  fit(): void {
    if (this.focus.length === 0) return;
    let points: readonly Vector3[] = this.focus;
    if (this.core.length > 0 && this.camera.aspect < this.coreOnlyBelowAspect) points = this.core;
    this.fitPoints(points);
    if (this.core.length === 0) return;
    if (points === this.focus) {
      const core = this.projectedBounds(this.core);
      const availW = 2 - this.margins.left - this.margins.right;
      if (core.maxX - core.minX < availW * this.minCoreShare) {
        points = this.core;
        this.fitPoints(points);
      }
    }
    // Keep the field out from under side panels; scenery may slide beneath them.
    const b = this.projectedBounds(this.core);
    if (b.minX < -1 + this.coreSides.left || b.maxX > 1 - this.coreSides.right) {
      this.margins = {
        ...this.margins,
        left: Math.max(this.margins.left, this.coreSides.left),
        right: Math.max(this.margins.right, this.coreSides.right),
      };
      this.fitPoints(points);
    }
  }

  /** Smallest share of the usable width the core (field) may shrink to. */
  minCoreShare = 0.62;
  /** Portrait-ish screens frame only the core so the field stays as large as possible. */
  coreOnlyBelowAspect = 1.1;

  private fitPoints(points: readonly Vector3[]): void {
    const m = this.margins;
    const availW = 2 - m.left - m.right;
    const availH = 2 - m.top - m.bottom;
    const desiredCx = (m.left - m.right) / 2;
    const desiredCy = (m.bottom - m.top) / 2;

    this.target.set(0, 0, 0);
    for (const p of points) this.target.add(p);
    this.target.divideScalar(points.length);

    // Fit the span, then re-centre; a few passes converge under perspective.
    for (let pass = 0; pass < 5; pass++) {
      let lo = 2;
      let hi = 500;
      for (let i = 0; i < 40; i++) {
        const mid = (lo + hi) / 2;
        this.place(mid);
        const b = this.projectedBounds(points);
        if (b.maxX - b.minX <= availW && b.maxY - b.minY <= availH) hi = mid;
        else lo = mid;
      }
      this.place(hi);
      const b = this.projectedBounds(points);
      const cx = (b.minX + b.maxX) / 2 - desiredCx;
      const cy = (b.minY + b.maxY) / 2 - desiredCy;
      const halfH = Math.tan(MathUtils.degToRad(this.camera.fov / 2)) * this.distance;
      const halfW = halfH * this.camera.aspect;
      _right.setFromMatrixColumn(this.camera.matrixWorld, 0);
      _up.setFromMatrixColumn(this.camera.matrixWorld, 1);
      this.target.addScaledVector(_right, cx * halfW).addScaledVector(_up, cy * halfH);
    }
    this.place(this.distance);
  }

  private place(distance: number): void {
    this.distance = distance;
    this.camera.position.copy(this.target).addScaledVector(this.direction, -distance);
    this.camera.lookAt(this.target);
    this.camera.updateMatrixWorld(true);
    this.camera.updateProjectionMatrix();
  }

  private projectedBounds(points: readonly Vector3[]) {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const p of points) {
      _ndc.copy(p).project(this.camera);
      minX = Math.min(minX, _ndc.x);
      maxX = Math.max(maxX, _ndc.x);
      minY = Math.min(minY, _ndc.y);
      maxY = Math.max(maxY, _ndc.y);
    }
    return { minX, maxX, minY, maxY };
  }
}
