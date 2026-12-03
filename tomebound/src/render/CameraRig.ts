import * as THREE from 'three';
import { clamp, dampFactor, noise1 } from '../core/math';

const tmp = new THREE.Vector3();
const raycaster = new THREE.Raycaster();
const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

/**
 * Isometric follow camera: fixed 45° yaw, steep pitch, narrow FOV for an
 * isometric look with real perspective depth. Smooth spring follow with a
 * small look-ahead, trauma-based shake and aspect-aware framing so portrait
 * phones still see enough of the arena.
 */
export class CameraRig {
  readonly camera: THREE.PerspectiveCamera;
  readonly yaw = Math.PI / 4;
  pitch = THREE.MathUtils.degToRad(52);
  baseDistance = 25;
  zoom = 1;
  private zoomNow = 1;
  private focus = new THREE.Vector3();
  private lookAhead = new THREE.Vector3();
  private trauma = 0;
  private time = 0;
  private aspect = 16 / 9;
  /** Optional cinematic override target (boss intro). */
  override: THREE.Vector3 | null = null;
  overrideZoom = 1;

  constructor() {
    this.camera = new THREE.PerspectiveCamera(30, 16 / 9, 0.5, 220);
  }

  /** World-space unit vectors for screen right / screen up on the ground. */
  readonly screenRight = new THREE.Vector3(Math.cos(Math.PI / 4), 0, -Math.sin(Math.PI / 4));
  readonly screenUp = new THREE.Vector3(-Math.sin(Math.PI / 4), 0, -Math.cos(Math.PI / 4));

  /** Convert a screen-space vector (x right, y up) to a world XZ direction. */
  screenToWorld(x: number, y: number, out: THREE.Vector3): THREE.Vector3 {
    return out.set(this.screenRight.x * x + this.screenUp.x * y, 0, this.screenRight.z * x + this.screenUp.z * y);
  }

  resize(width: number, height: number): void {
    this.aspect = width / Math.max(1, height);
    this.camera.aspect = this.aspect;
    this.camera.updateProjectionMatrix();
  }

  /** Snap immediately to a target (on world load). */
  snap(target: THREE.Vector3): void {
    this.focus.copy(target);
    this.lookAhead.set(0, 0, 0);
    this.zoomNow = this.zoom;
    this.apply(0);
  }

  addTrauma(amount: number): void {
    this.trauma = clamp(this.trauma + amount, 0, 1);
  }

  update(dt: number, target: THREE.Vector3, lead: THREE.Vector3): void {
    this.time += dt;
    const goal = this.override ?? target;
    const desiredAhead = this.override ? tmp.set(0, 0, 0) : tmp.copy(lead);
    this.lookAhead.lerp(desiredAhead, dampFactor(3, dt));
    const fx = goal.x + this.lookAhead.x;
    const fz = goal.z + this.lookAhead.z;
    const k = dampFactor(this.override ? 3 : 7, dt);
    this.focus.x += (fx - this.focus.x) * k;
    this.focus.z += (fz - this.focus.z) * k;
    this.focus.y += (goal.y * 0.3 - this.focus.y) * k;
    const zoomGoal = this.override ? this.overrideZoom : this.zoom;
    this.zoomNow += (zoomGoal - this.zoomNow) * dampFactor(2.5, dt);
    this.trauma = Math.max(0, this.trauma - dt * 1.6);
    this.apply(dt);
  }

  private apply(_dt: number): void {
    // portrait screens: pull back so the horizontal view stays usable
    const aspectBoost = this.aspect < 1.25 ? Math.pow(1.25 / this.aspect, 0.75) : 1;
    const dist = this.baseDistance * this.zoomNow * aspectBoost;
    const cp = Math.cos(this.pitch);
    const sp = Math.sin(this.pitch);
    const cam = this.camera;
    cam.position.set(
      this.focus.x + Math.sin(this.yaw) * cp * dist,
      this.focus.y + sp * dist,
      this.focus.z + Math.cos(this.yaw) * cp * dist,
    );
    cam.lookAt(this.focus.x, this.focus.y + 0.6, this.focus.z);
    // shake: rotational jitter scaled by trauma²
    const s = this.trauma * this.trauma;
    if (s > 0.0001) {
      const t = this.time * 22;
      cam.rotateX(noise1(t, 1) * 0.025 * s);
      cam.rotateY(noise1(t, 2) * 0.025 * s);
      cam.rotateZ(noise1(t, 3) * 0.035 * s);
    }
  }

  /** Ground point under a normalised device coordinate (mouse aim). */
  groundPoint(ndc: THREE.Vector2, height: number, out: THREE.Vector3): THREE.Vector3 | null {
    raycaster.setFromCamera(ndc, this.camera);
    plane.constant = -height;
    return raycaster.ray.intersectPlane(plane, out);
  }

  /** Pixels per world unit at distance 1 (for point-sprite sizing). */
  pixelScale(heightPx: number): number {
    return heightPx / (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2));
  }
}
