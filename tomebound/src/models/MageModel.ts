import * as THREE from 'three';
import { Cloth, crookedCone, eyes, glow, group, lathe, mat, mesh, raggedLathe } from './parts';
import { clamp, damp, dampFactor } from '../core/math';

export interface MagePalette {
  robe: number;
  robeDark: number;
  trim: number;
  sash: number;
  hat: number;
  cape: number;
  capeInner: number;
  skin: number;
  boots: number;
  eyes: number;
  gem: number;
}

export const DEFAULT_MAGE_PALETTE: MagePalette = {
  robe: 0x3b55c4,
  robeDark: 0x22307e,
  trim: 0xe7bd62,
  sash: 0x9b2f45,
  hat: 0x33288a,
  cape: 0x2a1d58,
  capeInner: 0x7a2340,
  skin: 0x15122a,
  boots: 0x3b2a22,
  eyes: 0xa8f4ff,
  gem: 0x7fe9ff,
};

export interface MageAnimState {
  /** Horizontal speed in units/s. */
  speed: number;
  /** 0..1 casting pose blend. */
  cast: number;
  /** Seconds since last spell release (for recoil). */
  sinceRelease: number;
  dodging: boolean;
  /** Local-space aim yaw relative to facing (for upper-body twist). */
  aimTwist: number;
  hurt: number;
  dead: number;
}

/**
 * The player mage: wide-brimmed crooked hat (strong silhouette from an
 * isometric camera), layered robe with gold trim, bell sleeves, cape and a
 * shadowed face with glowing eyes. All motion is procedural.
 */
export class MageModel {
  readonly root = new THREE.Group();
  private body = new THREE.Group();
  private torso = new THREE.Group();
  private hat = new THREE.Group();
  private head = new THREE.Group();
  private armL = new THREE.Group();
  private armR = new THREE.Group();
  private footL: THREE.Object3D;
  private footR: THREE.Object3D;
  private robe: THREE.Object3D;
  private cape: Cloth;
  private hatTip: THREE.Object3D;
  private gem: THREE.Mesh;
  private time = Math.random() * 10;
  private stride = 0;
  private lean = 0;
  private castBlend = 0;
  private dodgeSpin = 0;
  private wasDodging = false;

  constructor(readonly palette: MagePalette = DEFAULT_MAGE_PALETTE) {
    const p = palette;
    const robeMat = mat({ color: p.robe, roughness: 0.75, rim: 0x8fb0ff, rimStrength: 0.5 });
    const robeDarkMat = mat({ color: p.robeDark, roughness: 0.8, rim: 0x6f88ff, rimStrength: 0.4 });
    const trimMat = mat({ color: p.trim, roughness: 0.35, metalness: 0.6, rim: 0xffe2a0, rimStrength: 0.4 });
    const sashMat = mat({ color: p.sash, roughness: 0.6 });
    const hatMat = mat({ color: p.hat, roughness: 0.7, rim: 0x9aa8ff, rimStrength: 0.6, side: THREE.DoubleSide });
    const capeMat = mat({ color: p.cape, roughness: 0.85, side: THREE.DoubleSide, rim: 0x8f7bff, rimStrength: 0.35 });
    const skinMat = mat({ color: p.skin, roughness: 0.9, rimStrength: 0.15 });
    const bootMat = mat({ color: p.boots, roughness: 0.7 });

    // --- lower robe (skirt) -------------------------------------------------
    const skirt = mesh(
      raggedLathe(
        [
          [0.56, 0.04],
          [0.52, 0.18],
          [0.42, 0.5],
          [0.31, 0.86],
          [0.29, 0.92],
        ],
        26,
        0.05,
        2,
      ),
      robeMat,
    );
    const hem = mesh(new THREE.TorusGeometry(0.53, 0.028, 6, 32), trimMat, { pos: [0, 0.12, 0], rot: [Math.PI / 2, 0, 0] });
    const hem2 = mesh(new THREE.TorusGeometry(0.49, 0.014, 6, 32), trimMat, { pos: [0, 0.22, 0], rot: [Math.PI / 2, 0, 0] });
    // front panel (darker under-robe visible through the split)
    const panel = mesh(new THREE.CylinderGeometry(0.3, 0.5, 0.82, 12, 1, true, -0.45, 0.9), robeDarkMat, { pos: [0, 0.47, 0.035] });
    (panel.material as THREE.Material).side = THREE.DoubleSide;
    this.robe = group(skirt, hem, hem2, panel);

    // --- torso ---------------------------------------------------------------
    const chest = mesh(
      lathe(
        [
          [0.29, 0.86],
          [0.33, 1.05],
          [0.34, 1.2],
          [0.27, 1.36],
          [0.11, 1.46],
        ],
        22,
      ),
      robeMat,
    );
    const sash = mesh(new THREE.TorusGeometry(0.31, 0.05, 8, 28), sashMat, { pos: [0, 0.9, 0], rot: [Math.PI / 2, 0, 0], scale: [1, 1.05, 1] });
    const sashTail = mesh(new THREE.BoxGeometry(0.09, 0.32, 0.03), sashMat, { pos: [0.16, 0.74, 0.27], rot: [0.15, 0, 0.12] });
    const buckle = mesh(new THREE.TorusGeometry(0.055, 0.016, 6, 14), trimMat, { pos: [0, 0.9, 0.33] });
    const mantle = mesh(
      lathe(
        [
          [0.5, 1.18],
          [0.44, 1.26],
          [0.3, 1.37],
          [0.14, 1.45],
        ],
        24,
      ),
      robeDarkMat,
    );
    const mantleTrim = mesh(new THREE.TorusGeometry(0.49, 0.022, 6, 30), trimMat, { pos: [0, 1.19, 0], rot: [Math.PI / 2, 0, 0] });
    this.gem = mesh(new THREE.OctahedronGeometry(0.07, 0), glow(p.gem, 3.2), { pos: [0, 1.28, 0.33], scale: [1, 1.3, 0.6], shadow: false });
    const gemSetting = mesh(new THREE.TorusGeometry(0.075, 0.015, 6, 16), trimMat, { pos: [0, 1.28, 0.31] });
    const collar = mesh(new THREE.CylinderGeometry(0.15, 0.2, 0.16, 16, 1, true), robeDarkMat, { pos: [0, 1.48, 0] });
    (collar.material as THREE.Material).side = THREE.DoubleSide;
    this.torso.add(chest, sash, sashTail, buckle, mantle, mantleTrim, this.gem, gemSetting, collar);

    // --- head (face in shadow + glowing eyes) --------------------------------
    const face = mesh(new THREE.SphereGeometry(0.19, 18, 14), skinMat, { scale: [1, 1.08, 1] });
    const e = eyes(p.eyes, 0.13, 0.03, 4.5);
    e.position.set(0, 0.0, 0.165);
    e.children.forEach((c) => (c.scale.set(1.25, 0.75, 0.6)));
    const hair = mesh(new THREE.SphereGeometry(0.205, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), mat({ color: 0xd9dbe8, roughness: 0.8 }), {
      pos: [0, 0.02, -0.03],
      rot: [-0.35, 0, 0],
    });
    const beard = mesh(new THREE.ConeGeometry(0.12, 0.3, 10), mat({ color: 0xd9dbe8, roughness: 0.85 }), { pos: [0, -0.2, 0.11], rot: [Math.PI + 0.25, 0, 0] });
    this.head.add(face, e, hair, beard);
    this.head.position.y = 1.62;

    // --- hat -------------------------------------------------------------------
    const brim = mesh(
      lathe(
        [
          [0.02, 0.0],
          [0.42, 0.0],
          [0.5, 0.035],
          [0.49, 0.055],
          [0.4, 0.03],
          [0.02, 0.04],
        ],
        32,
      ),
      hatMat,
    );
    const cone = mesh(crookedCone(0.29, 0.92, 0.75, 6, 18), hatMat, { pos: [0, 0.03, 0] });
    cone.rotation.y = Math.PI / 2; // bend backwards
    const band = mesh(new THREE.CylinderGeometry(0.285, 0.3, 0.1, 22, 1, true), trimMat, { pos: [0, 0.08, 0] });
    (band.material as THREE.Material).side = THREE.DoubleSide;
    const star = mesh(new THREE.OctahedronGeometry(0.06, 0), glow(p.gem, 2.6), { pos: [0, 0.09, 0.3], scale: [1, 1, 0.4], shadow: false });
    this.hatTip = new THREE.Group();
    this.hat.add(brim, cone, band, star, this.hatTip);
    this.hat.position.set(0, 1.76, -0.03);
    this.hat.rotation.x = -0.32;

    // --- arms (bell sleeves + hands) -------------------------------------------
    const makeArm = (side: 1 | -1) => {
      const arm = side === 1 ? this.armR : this.armL;
      const upper = mesh(new THREE.CylinderGeometry(0.075, 0.1, 0.36, 10), robeMat, { pos: [0, -0.17, 0] });
      const sleeve = mesh(new THREE.CylinderGeometry(0.1, 0.17, 0.3, 12, 1, true), robeMat, { pos: [0, -0.44, 0] });
      (sleeve.material as THREE.Material).side = THREE.DoubleSide;
      const cuff = mesh(new THREE.TorusGeometry(0.165, 0.018, 6, 18), trimMat, { pos: [0, -0.585, 0], rot: [Math.PI / 2, 0, 0] });
      const hand = mesh(new THREE.SphereGeometry(0.075, 10, 8), mat({ color: 0x3a2c4a, roughness: 0.6 }), { pos: [0, -0.58, 0.02], scale: [0.9, 1.1, 0.9] });
      arm.add(upper, sleeve, cuff, hand);
      arm.position.set(0.37 * side, 1.36, 0);
      arm.rotation.z = 0.3 * side;
    };
    makeArm(1);
    makeArm(-1);

    // --- feet ------------------------------------------------------------------
    const bootGeom = new THREE.SphereGeometry(0.1, 10, 8);
    this.footL = mesh(bootGeom, bootMat, { pos: [-0.14, 0.06, 0.05], scale: [0.9, 0.6, 1.5] });
    this.footR = mesh(bootGeom, bootMat, { pos: [0.14, 0.06, 0.05], scale: [0.9, 0.6, 1.5] });

    // --- cape --------------------------------------------------------------------
    this.cape = new Cloth(0.78, 1.2, capeMat, 6, 10);
    this.cape.mesh.position.set(0, 1.4, -0.27);
    this.cape.mesh.rotation.x = 0.12;

    this.body.add(this.robe, this.torso, this.head, this.hat, this.armL, this.armR, this.cape.mesh);
    this.root.add(this.body, this.footL, this.footR);
    this.root.scale.setScalar(1.12);
  }

  update(dt: number, s: MageAnimState): void {
    this.time += dt;
    const t = this.time;
    const moving = clamp(s.speed / 6.5, 0, 1.2);
    this.castBlend = damp(this.castBlend, s.cast, 18, dt);
    const cb = this.castBlend;

    // stride phase advances with distance travelled
    this.stride += dt * s.speed * 1.45;
    const ph = this.stride;
    const step = Math.sin(ph);
    const bob = Math.abs(Math.cos(ph)) * 0.06 * moving;
    const idleBreath = Math.sin(t * 2.1) * 0.012 * (1 - moving);

    // body lean into motion; dodge = deep lean + spin
    const targetLean = s.dodging ? 0.5 : moving * 0.16 - cb * 0.05;
    this.lean = damp(this.lean, targetLean, 12, dt);
    if (s.dodging && !this.wasDodging) this.dodgeSpin = 0;
    this.wasDodging = s.dodging;
    if (s.dodging) this.dodgeSpin = Math.min(1, this.dodgeSpin + dt * 4.2);
    else this.dodgeSpin = damp(this.dodgeSpin, 0, 10, dt);

    this.body.position.y = bob + idleBreath;
    this.body.rotation.x = this.lean - s.hurt * 0.25;
    this.body.rotation.z = Math.sin(ph) * 0.035 * moving;
    this.body.rotation.y = s.aimTwist * 0.35 * cb + (s.dodging ? Math.sin(this.dodgeSpin * Math.PI) * 0.4 : 0);

    // robe sway
    this.robe.rotation.z = Math.sin(ph) * 0.05 * moving;
    this.robe.rotation.x = -moving * 0.12 + Math.sin(t * 1.4) * 0.01;
    this.robe.scale.y = 1 - (s.dodging ? 0.1 : 0);

    // torso twist
    this.torso.rotation.y = Math.sin(ph) * 0.12 * moving * (1 - cb);

    // head + hat follow with lag
    this.head.rotation.y = s.aimTwist * 0.3 * cb;
    this.head.rotation.x = -this.lean * 0.4;
    this.hat.rotation.z = Math.sin(t * 1.7) * 0.03 + Math.sin(ph) * 0.05 * moving;
    this.hat.rotation.x = -0.32 - moving * 0.08 + (s.dodging ? -0.25 : 0);
    this.hat.position.y = 1.76 + Math.max(0, Math.cos(ph * 2)) * 0.015 * moving;

    // arms: swing when running, cast pose when casting
    const swing = step * 0.6 * moving * (1 - cb);
    const recoil = Math.max(0, 1 - s.sinceRelease / 0.18);
    this.armR.rotation.x = -swing - cb * (1.35 - recoil * 0.35);
    this.armR.rotation.z = -(0.3 + cb * 0.3);
    this.armR.rotation.y = -cb * 0.2;
    this.armL.rotation.x = swing - cb * 0.55;
    this.armL.rotation.z = 0.3 + cb * 0.5 + Math.sin(t * 2) * 0.03;
    if (s.dodging) {
      this.armR.rotation.x = 0.9;
      this.armL.rotation.x = 0.9;
      this.armR.rotation.z = -0.6;
      this.armL.rotation.z = 0.6;
    }

    // feet
    const lift = (x: number) => Math.max(0, x) * 0.12 * moving;
    this.footL.position.z = 0.05 + step * 0.22 * moving;
    this.footR.position.z = 0.05 - step * 0.22 * moving;
    this.footL.position.y = 0.06 + lift(-Math.cos(ph));
    this.footR.position.y = 0.06 + lift(Math.cos(ph));

    // gem pulse
    const g = 1 + Math.sin(t * 3) * 0.12 + cb * 0.4;
    this.gem.scale.set(g, g * 1.3, g * 0.6);

    // cape reacts to speed
    this.cape.update(dt, clamp(moving * 0.9 + (s.dodging ? 0.6 : 0), 0, 1.3), 1);

    // death: kneel & slump
    if (s.dead > 0) {
      const d = clamp(s.dead, 0, 1);
      this.body.position.y = -d * 0.55;
      this.body.rotation.x = d * 0.9;
      this.hat.position.y = 1.76 - d * 0.3;
      this.hat.rotation.x = -0.32 + d * 0.8;
      this.armL.rotation.x = d * 0.6;
      this.armR.rotation.x = d * 0.6;
    }
  }

  /** Fast smoothing utility exposed for the player controller. */
  static blend(a: number, b: number, rate: number, dt: number): number {
    return a + (b - a) * dampFactor(rate, dt);
  }

  get hatTipWorld(): THREE.Object3D {
    return this.hatTip;
  }
}
