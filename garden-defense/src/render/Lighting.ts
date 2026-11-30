import { Box3, DirectionalLight, Group, HemisphereLight, Matrix4, Vector3 } from "three";
import { RENDER_CONFIG } from "../config.ts";
import { PALETTE } from "../theme/palette.ts";

/**
 * Bright daytime lighting: a sky/ground hemisphere fill plus one warm sun that
 * casts soft shadows. The sun sits front-right so shadows fall back and to
 * the left, away from the lanes, keeping the playfield easy to read.
 */
export class Lighting {
  readonly root = new Group();
  readonly sun: DirectionalLight;
  readonly hemi: HemisphereLight;
  /** Cool, shadowless light from the opposite side that lifts the shade. */
  readonly fill: DirectionalLight;

  private readonly sunOffset: Vector3;

  constructor(sunOffset = new Vector3(-15, 25, 10)) {
    this.sunOffset = sunOffset;
    this.root.name = "lighting";
    this.hemi = new HemisphereLight(PALETTE.hemiSky, PALETTE.hemiGround, 1.15);
    this.root.add(this.hemi);
    this.fill = new DirectionalLight(PALETTE.fill, 0.45);
    this.fill.position.set(14, 10, -12);
    this.root.add(this.fill);

    this.sun = new DirectionalLight(PALETTE.sun, 2.9);
    this.sun.castShadow = true;
    const shadow = this.sun.shadow;
    shadow.mapSize.set(RENDER_CONFIG.shadowMapSize, RENDER_CONFIG.shadowMapSize);
    shadow.radius = RENDER_CONFIG.shadowRadius;
    shadow.bias = -0.0004;
    shadow.normalBias = 0.03;
    shadow.intensity = 0.8;
    this.root.add(this.sun, this.sun.target);
  }

  /** Aims the sun at the centre of `area` and sizes its shadow camera to cover it tightly. */
  coverArea(area: Box3): void {
    const center = area.getCenter(new Vector3());
    this.sun.target.position.copy(center);
    this.sun.position.copy(center).add(this.sunOffset);
    this.sun.target.updateMatrixWorld();
    this.sun.updateMatrixWorld();

    const view = new Matrix4().lookAt(this.sun.position, center, new Vector3(0, 1, 0));
    view.setPosition(this.sun.position);
    view.invert();
    const corner = new Vector3();
    const bounds = new Box3();
    for (let i = 0; i < 8; i++) {
      corner.set(
        i & 1 ? area.max.x : area.min.x,
        i & 2 ? area.max.y : area.min.y,
        i & 4 ? area.max.z : area.min.z,
      );
      bounds.expandByPoint(corner.applyMatrix4(view));
    }
    const cam = this.sun.shadow.camera;
    cam.left = bounds.min.x;
    cam.right = bounds.max.x;
    cam.bottom = bounds.min.y;
    cam.top = bounds.max.y;
    cam.near = Math.max(0.1, -bounds.max.z - 5);
    cam.far = -bounds.min.z + 5;
    cam.updateProjectionMatrix();
  }
}
