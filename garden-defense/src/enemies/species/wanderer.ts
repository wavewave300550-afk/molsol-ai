import {
  Box3,
  type Bone,
  type BufferGeometry,
  Color,
  type ColorRepresentation,
  ConeGeometry,
  CubicBezierCurve3,
  CatmullRomCurve3,
  Euler,
  ExtrudeGeometry,
  LatheGeometry,
  Matrix4,
  type MeshToonMaterial,
  Quaternion,
  Shape,
  SphereGeometry,
  TorusGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
} from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { type RigTemplate, RigBuilder, instantiateRig } from "../../characters/RigBuilder.ts";
import { SpringJoint } from "../../characters/SpringJoint.ts";
import { blobGeometry, paintGradient } from "../../geometry/organic.ts";
import { onEllipsoid, paintBy, placeAlong, raggedRing, taperedCapsule } from "../../geometry/primitives.ts";
import { cartoon } from "../../render/materials.ts";
import { damp } from "../../utils/math.ts";
import { smoothstep, valueNoise3 } from "../../utils/noise.ts";
import { type EnemyFrame, EnemyModelBase } from "../EnemyModelBase.ts";
import type { EnemySpecies } from "../types.ts";

/**
 * THE WANDERER: a lost, lopsided zombie with a head two sizes too big, one
 * bulging eye and one sleepy one, a slack jaw with a buck tooth, a floppy
 * ear, a loosened tie flapping over a torn shirt and moth-eaten cardigan
 * vest, patched trousers (one leg rolled up over a striped sock) and
 * mismatched shoes: a heavy work boot with a toe poking out, and a pink
 * fuzzy slipper.
 *
 * The whole body is one skinned mesh (one draw call); secondary motion on the
 * tie, ear, hair and cloth flaps comes from spring joints.
 */

const C = {
  skin: 0x93ab82,
  skinDark: 0x6f8865,
  skinLight: 0xa9bf94,
  bags: 0x8f88a2,
  noseTip: 0xc29aa2,
  mouth: 0x3a2330,
  tongue: 0xb36d88,
  teeth: 0xf1e8c9,
  eye: 0xf6dc3f,
  eyeLight: 0xfdf3a4,
  pupil: 0x251f2e,
  lash: 0x4d5a45,
  brow: 0x3b4632,
  hair: 0x3a4131,
  scar: 0x7b5468,
  stitch: 0x2a2430,
  bandaid: 0xe9c493,
  nail: 0x4a4250,
  shirt: 0xc3d3e3,
  shirtStripe: 0xa9bcd2,
  collar: 0xe2eaf2,
  vest: 0x7c6a47,
  vestDark: 0x5c4e33,
  patch: 0xe3b84a,
  plaid: 0xbf8a2c,
  tie: 0xd24c3f,
  tieStripe: 0xf1a690,
  belt: 0x5a3e2b,
  buckle: 0xdcb54b,
  pants: 0x4e5c7d,
  pantsDark: 0x39445f,
  pantsRoll: 0x63719a,
  sockRed: 0xd6463c,
  sockWhite: 0xf3efe6,
  boot: 0x7b4f31,
  bootDark: 0x45301f,
  bootLight: 0x9d6c43,
  laces: 0xeee2c3,
  slipper: 0xf59cc2,
  slipperLight: 0xfbd4e4,
  pompom: 0xffffff,
} as const;

// Head ellipsoid: the oversized cranium everything on the face hangs off.
const HEAD_C = new Vector3(0, 2.17, 0.46);
const HEAD_R = new Vector3(0.41, 0.43, 0.38);
// Torso axis: leaning forward from the waist.
const WAIST = new Vector3(0, 0.98, 0);
const TORSO_TILT = 0.27;
const TORSO_H = 0.7;
const TORSO_AXIS = new Vector3(0, Math.cos(TORSO_TILT), Math.sin(TORSO_TILT));

const v = (x: number, y: number, z: number) => new Vector3(x, y, z);
const col = (c: ColorRepresentation) => new Color(c);

function blobAt(center: Vector3, radii: Vector3, seed: number, bottom: ColorRepresentation, top: ColorRepresentation, detail = 2, roughness = 0.1): BufferGeometry {
  const g = paintGradient(blobGeometry({ detail, seed, roughness }), bottom, top, { speckle: 0.04, seed });
  return g.applyMatrix4(new Matrix4().compose(center, new Quaternion(), radii));
}

function sphere(center: Vector3, r: number, w = 12, h = 8): BufferGeometry {
  return new SphereGeometry(r, w, h).translate(center.x, center.y, center.z);
}

function torsoMatrix(scale = new Vector3(1.12, 1, 0.85)): Matrix4 {
  return new Matrix4().compose(WAIST, new Quaternion().setFromAxisAngle(v(1, 0, 0), TORSO_TILT), scale);
}

/** Point on the torso surface: local height y, angle phi (0 = front), radius r. */
function torsoPoint(y: number, phi: number, r: number): Vector3 {
  return v(Math.sin(phi) * r, y, Math.cos(phi) * r).applyMatrix4(torsoMatrix());
}

/** Bone weights for parts that bend with the spine: hips → spine → chest by height up the torso. */
function torsoWeights(p: Vector3): [string, string, number] {
  const t = p.clone().sub(WAIST).dot(TORSO_AXIS) / TORSO_H;
  if (t < 0.4) return ["hips", "spine", smoothstep(0.05, 0.4, t)];
  return ["spine", "chest", smoothstep(0.4, 0.72, t)];
}

function buildRig(): RigTemplate {
  const r = new RigBuilder();

  // --- Skeleton ------------------------------------------------------------------
  const bigEye = onEllipsoid(HEAD_C, HEAD_R, v(0.42, 0.2, 0.89));
  const smallEye = onEllipsoid(HEAD_C, HEAD_R, v(-0.4, 0.1, 0.92));
  const BIG_R = 0.15;
  const SMALL_R = 0.098;
  const bigC = bigEye.point.clone().addScaledVector(bigEye.normal, -0.055);
  const smallC = smallEye.point.clone().addScaledVector(smallEye.normal, -0.035);

  r.bone("root", [0, 0, 0])
    .bone("hips", WAIST, "root")
    .bone("spine", [0, 1.18, 0.05], "hips")
    .bone("chest", [0, 1.42, 0.12], "spine")
    .bone("neck", [0, 1.62, 0.2], "chest")
    .bone("head", [0, 1.8, 0.3], "neck")
    .bone("jaw", [0, 1.98, 0.48], "head")
    .bone("lidBig", bigC, "head")
    .bone("lidSmall", smallC, "head")
    .bone("pupils", bigC.clone().add(smallC).multiplyScalar(0.5), "head")
    .bone("hair", [0.02, 2.57, 0.4], "head")
    .bone("earBig", [0.37, 2.24, 0.38], "head")
    .bone("tie", [0, 1.57, 0.38], "chest")
    .bone("shirtFront", [0.06, 1.0, 0.27], "hips")
    .bone("shirtBack", [-0.04, 1.0, -0.23], "hips")
    .bone("upperArmL", [0.33, 1.56, 0.12], "chest")
    .bone("forearmL", [0.43, 1.17, 0.22], "upperArmL")
    .bone("handL", [0.47, 0.84, 0.31], "forearmL")
    .bone("upperArmR", [-0.33, 1.56, 0.12], "chest")
    .bone("forearmR", [-0.43, 1.17, 0.22], "upperArmR")
    .bone("handR", [-0.47, 0.84, 0.31], "forearmR")
    .bone("sleeveRag", [-0.4, 1.31, 0.19], "upperArmR")
    .bone("thighL", [0.15, 0.93, 0], "hips")
    .bone("shinL", [0.17, 0.53, 0.05], "thighL")
    .bone("footL", [0.17, 0.13, 0], "shinL")
    .bone("thighR", [-0.15, 0.93, 0], "hips")
    .bone("shinR", [-0.17, 0.53, 0.05], "thighR")
    .bone("footR", [-0.17, 0.13, 0], "shinR");

  // --- Head ------------------------------------------------------------------------
  r.add(blobAt(HEAD_C, HEAD_R, 11, C.skinDark, C.skinLight, 7, 0.05), "head");
  // Heavy brow ridge and droopy cheeks give the face its lumpy charm.
  r.add(blobAt(HEAD_C.clone().add(v(0, 0.1, 0.3)), v(0.33, 0.08, 0.1), 12, C.skinDark, C.skin, 2, 0.12), "head");
  r.add(blobAt(HEAD_C.clone().add(v(0.25, -0.17, 0.22)), v(0.1, 0.085, 0.08), 13, C.skinDark, C.skin), "head");
  r.add(blobAt(HEAD_C.clone().add(v(-0.26, -0.18, 0.21)), v(0.095, 0.08, 0.08), 14, C.skinDark, C.skin), "head");

  // Eyes: big bulging yellow eye, small sleepy one, puffy bags under both.
  const yellow = (c: Vector3, radius: number) =>
    paintBy(new SphereGeometry(radius, 22, 16).translate(c.x, c.y, c.z), (p, out) => {
      const t = smoothstep(-radius, radius, p.y - c.y);
      const k = col(C.eye).lerp(col(C.eyeLight), t * 0.7);
      out[0] = k.r;
      out[1] = k.g;
      out[2] = k.b;
    });
  r.add(yellow(bigC, BIG_R), "head");
  r.add(yellow(smallC, SMALL_R), "head");
  r.add(blobAt(bigC.clone().add(v(0, -BIG_R * 0.82, BIG_R * 0.3)), v(BIG_R * 0.85, BIG_R * 0.32, BIG_R * 0.45), 15, C.bags, C.skin), "head");
  r.add(blobAt(smallC.clone().add(v(0, -SMALL_R * 0.85, SMALL_R * 0.35)), v(SMALL_R * 0.95, SMALL_R * 0.38, SMALL_R * 0.5), 16, C.bags, C.skin), "head");

  // Pupils (slightly wall-eyed) with a glint each; one bone moves both.
  const pupilAt = (c: Vector3, radius: number, dir: Vector3, size: number) => {
    const n = dir.clone().normalize();
    const q = new Quaternion().setFromUnitVectors(v(0, 0, 1), n);
    const at = c.clone().addScaledVector(n, radius * 0.965);
    const disc = new SphereGeometry(size, 14, 10).applyMatrix4(new Matrix4().compose(at, q, v(1, 1, 0.4)));
    r.add(disc, "pupils", { color: C.pupil });
    r.add(sphere(at.clone().addScaledVector(n, size * 0.3).add(v(size * 0.35, size * 0.4, 0)), size * 0.32, 8, 6), "pupils", { color: 0xffffff });
  };
  pupilAt(bigC, BIG_R, bigEye.normal.clone().add(v(-0.1, 0.05, 0)), 0.042);
  pupilAt(smallC, SMALL_R, smallEye.normal.clone().add(v(-0.2, -0.05, 0)), 0.036);

  // Lids: skin caps around +Y with a dark lash rim; rotating the bone blinks.
  const lid = (c: Vector3, radius: number) => {
    const cap = new SphereGeometry(radius * 1.08, 20, 10, 0, Math.PI * 2, 0, 1.75);
    paintBy(cap, (p, out) => {
      const theta = Math.acos(Math.min(1, Math.max(-1, p.y / (radius * 1.08))));
      const k = col(C.skin).lerp(col(C.lash), smoothstep(1.4, 1.72, theta));
      out[0] = k.r;
      out[1] = k.g;
      out[2] = k.b;
    });
    return cap.translate(c.x, c.y, c.z);
  };
  r.add(lid(bigC, BIG_R), "lidBig");
  r.add(lid(smallC, SMALL_R), "lidSmall");

  // Brows: one raised in surprise, one sagging in a grump.
  const browArc = new TorusGeometry(BIG_R + 0.06, 0.024, 6, 16, 1.7);
  browArc.rotateZ(Math.PI / 2 - 0.85);
  browArc.applyMatrix4(new Matrix4().compose(bigC.clone().addScaledVector(bigEye.normal, 0.04).add(v(0, 0.035, 0)), new Quaternion().setFromUnitVectors(v(0, 0, 1), bigEye.normal), v(1, 1, 1)));
  r.add(browArc, "head", { color: C.brow });
  const browOuter = onEllipsoid(HEAD_C, HEAD_R, v(-0.56, 0.36, 0.74));
  const browInner = onEllipsoid(HEAD_C, HEAD_R, v(-0.2, 0.27, 0.94));
  r.add(
    taperedCapsule(browOuter.point.addScaledVector(browOuter.normal, 0.02), browInner.point.addScaledVector(browInner.normal, 0.025), 0.022, 0.028, 8, 3),
    "head",
    { color: C.brow },
  );

  // Big bulbous nose, a little crooked.
  const nose = onEllipsoid(HEAD_C, HEAD_R, v(0.06, -0.14, 1));
  const noseC = nose.point.clone().addScaledVector(nose.normal, 0.05).add(v(0.015, 0, 0));
  const noseGeo = paintBy(new SphereGeometry(0.105, 18, 14).applyMatrix4(new Matrix4().compose(noseC, new Quaternion().setFromAxisAngle(v(0, 0, 1), 0.2), v(1, 0.88, 1.12))), (p, out) => {
    const k = col(C.skin).lerp(col(C.noseTip), smoothstep(noseC.z - 0.02, noseC.z + 0.1, p.z));
    out[0] = k.r;
    out[1] = k.g;
    out[2] = k.b;
  });
  r.add(noseGeo, "head");
  for (const side of [-1, 1]) r.add(sphere(noseC.clone().add(v(side * 0.04, -0.06, 0.07)), 0.018, 8, 6), "head", { color: C.mouth });

  // Mouth: dark slot, a buck tooth and a little one.
  const mouthC = HEAD_C.clone().add(v(0.02, -0.255, 0.31));
  r.add(new SphereGeometry(1, 16, 10).applyMatrix4(new Matrix4().compose(mouthC, new Quaternion().setFromAxisAngle(v(1, 0, 0), -0.35), v(0.17, 0.06, 0.07))), "head", { color: C.mouth });
  r.add(new RoundedBoxGeometry(0.058, 0.075, 0.03, 2, 0.012).applyMatrix4(new Matrix4().compose(mouthC.clone().add(v(0.05, -0.025, 0.07)), new Quaternion().setFromAxisAngle(v(0, 0, 1), 0.12), v(1, 1, 1))), "head", { color: C.teeth });
  r.add(new RoundedBoxGeometry(0.04, 0.05, 0.024, 2, 0.01).translate(mouthC.x - 0.055, mouthC.y - 0.02, mouthC.z + 0.06), "head", { color: C.teeth });

  // Jaw: chin, crooked lower teeth and tongue.
  const jawC = HEAD_C.clone().add(v(0, -0.335, 0.17));
  r.add(blobAt(jawC, v(0.26, 0.11, 0.21), 17, C.skinDark, C.skin, 2, 0.08), "jaw");
  r.add(blobAt(jawC.clone().add(v(0.03, -0.05, 0.15)), v(0.08, 0.06, 0.06), 18, C.skinDark, C.skin), "jaw");
  r.add(blobAt(jawC.clone().add(v(0, 0.05, 0.08)), v(0.13, 0.03, 0.08), 19, C.tongue, C.tongue), "jaw");
  r.add(new RoundedBoxGeometry(0.04, 0.05, 0.025, 2, 0.01).applyMatrix4(new Matrix4().compose(jawC.clone().add(v(-0.08, 0.085, 0.15)), new Quaternion().setFromAxisAngle(v(0, 0, 1), -0.25), v(1, 1, 1))), "jaw", { color: C.teeth });
  r.add(new RoundedBoxGeometry(0.035, 0.04, 0.022, 2, 0.008).applyMatrix4(new Matrix4().compose(jawC.clone().add(v(0.1, 0.08, 0.14)), new Quaternion().setFromAxisAngle(v(0, 0, 1), 0.3), v(1, 1, 1))), "jaw", { color: C.teeth });

  // Ears: a big floppy one (it bounces) and a small one.
  // The big ear sticks out sideways and droops; its flat face turns forward.
  const earBig = new Matrix4().compose(v(0.5, 2.1, 0.4), new Quaternion().setFromEuler(new Euler(0.15, -0.55, -1.0)), v(1, 1, 1));
  r.add(blobAt(v(0, 0, 0), v(0.13, 0.18, 0.05), 20, C.skinDark, C.skin).applyMatrix4(earBig), "earBig");
  r.add(blobAt(v(0, 0.01, 0.03), v(0.08, 0.12, 0.03), 21, C.bags, C.bags).applyMatrix4(earBig), "earBig");
  const earSmall = new Matrix4().compose(v(-0.45, 2.19, 0.42), new Quaternion().setFromEuler(new Euler(0.1, 0.45, 0.55)), v(1, 1, 1));
  r.add(blobAt(v(0, 0, 0), v(0.08, 0.1, 0.035), 22, C.skinDark, C.skin).applyMatrix4(earSmall), "head");
  r.add(blobAt(v(0, 0.005, 0.02), v(0.05, 0.065, 0.02), 23, C.bags, C.bags).applyMatrix4(earSmall), "head");

  // A few defiant hairs.
  const crown = r.pivot("hair");
  for (const [dx, dz, lean, curl] of [
    [-0.04, 0, -0.08, 0.12],
    [0.02, 0.03, 0.04, -0.14],
    [0.07, -0.02, 0.12, 0.1],
  ] as const) {
    const base = crown.clone().add(v(dx, -0.02, dz));
    const curve = new CubicBezierCurve3(base, base.clone().add(v(lean * 0.5, 0.1, 0)), base.clone().add(v(lean, 0.2, curl * 0.5)), base.clone().add(v(lean + curl, 0.22, curl)));
    r.add(new TubeGeometry(curve, 8, 0.016, 5), "hair", { color: C.hair });
  }

  // Stitched forehead scar.
  const scarPts = [0, 0.25, 0.5, 0.75, 1].map((t) =>
    onEllipsoid(HEAD_C, HEAD_R, v(-0.28 + t * 0.46, 0.55 + t * 0.12, 0.74)).point,
  );
  r.add(new TubeGeometry(new CatmullRomCurve3(scarPts), 16, 0.013, 5), "head", { color: C.scar });
  for (let i = 1; i < 5; i++) {
    const t = i / 5;
    const s = onEllipsoid(HEAD_C, HEAD_R, v(-0.28 + t * 0.46, 0.55 + t * 0.12, 0.74));
    const along = scarPts[4]!.clone().sub(scarPts[0]!).normalize();
    const across = new Vector3().crossVectors(s.normal, along).normalize();
    r.add(taperedCapsule(s.point.clone().addScaledVector(across, -0.04), s.point.clone().addScaledVector(across, 0.04), 0.008, 0.008, 5, 2), "head", { color: C.stitch });
  }

  // Sticking plaster on the sleepy-side cheek.
  const plaster = onEllipsoid(HEAD_C, HEAD_R, v(-0.62, -0.3, 0.72));
  const plasterGeo = new RoundedBoxGeometry(0.13, 0.05, 0.016, 2, 0.008);
  placeAlong(plasterGeo.rotateZ(0.5).rotateX(Math.PI / 2), plaster.point, plaster.normal);
  r.add(plasterGeo, "head", { color: C.bandaid });

  // Neck.
  r.add(taperedCapsule(v(0, 1.58, 0.15), v(0, 1.86, 0.33), 0.105, 0.1), "neck", { color: C.skinDark });

  // --- Torso: striped shirt under a torn, open cardigan vest ----------------------
  const shirtProfile = [
    [0.001, -0.02],
    [0.27, 0],
    [0.3, 0.1],
    [0.33, 0.26],
    [0.33, 0.4],
    [0.31, 0.5],
    [0.26, 0.6],
    [0.16, 0.68],
    [0.001, 0.7],
  ].map(([x, y]) => new Vector2(x!, y!));
  const shirt = paintBy(new LatheGeometry(shirtProfile, 30), (p, out) => {
    const stripe = Math.cos(Math.atan2(p.x, p.z) * 16) > 0.55 ? 1 : 0;
    const k = col(C.shirt).lerp(col(C.shirtStripe), stripe * 0.8);
    out[0] = k.r;
    out[1] = k.g;
    out[2] = k.b;
  }).applyMatrix4(torsoMatrix());
  r.blend(shirt, torsoWeights);

  const vestProfile = [
    [0.3, 0.05],
    [0.33, 0.13],
    [0.36, 0.27],
    [0.36, 0.4],
    [0.34, 0.5],
    [0.29, 0.59],
  ].map(([x, y]) => new Vector2(x!, y!));
  const vest = new LatheGeometry(vestProfile, 32, 0.46, Math.PI * 2 - 0.92);
  {
    const pos = vest.attributes.position!;
    for (let i = 0; i < pos.count; i++) {
      if (pos.getY(i) > 0.06) continue;
      const a = Math.atan2(pos.getX(i), pos.getZ(i));
      pos.setY(i, 0.05 + Math.abs(Math.sin(a * 5.5)) * 0.07 - 0.02);
    }
    vest.computeVertexNormals();
  }
  paintBy(vest, (p, out) => {
    const a = Math.atan2(p.x, p.z);
    let k = col(C.vest).lerp(col(C.vestDark), Math.sin(p.y * 90) > 0.6 ? 0.45 : 0);
    // Two moth holes showing the shirt underneath, with darker frayed rims.
    for (const [ha, hy, hr] of [
      [1.2, 0.33, 0.055],
      [-2.1, 0.2, 0.045],
    ] as const) {
      const d = Math.hypot((a - ha) * 0.34, p.y - hy);
      if (d < hr) k = col(C.shirtStripe);
      else if (d < hr + 0.018) k = col(C.vestDark).lerp(col(0x2e2618), 0.4);
    }
    out[0] = k.r;
    out[1] = k.g;
    out[2] = k.b;
  });
  vest.applyMatrix4(torsoMatrix(v(1.12, 1, 0.85)));
  r.blend(vest, torsoWeights);

  // Patch on the vest's side.
  const patchAt = torsoPoint(0.3, 2.25, 0.375);
  const patchNormal = patchAt.clone().sub(WAIST.clone().addScaledVector(TORSO_AXIS, 0.3)).normalize();
  const patch = paintBy(new RoundedBoxGeometry(0.14, 0.13, 0.02, 2, 0.01), (p, out) => {
    const line = Math.abs(Math.sin(p.x * 70)) < 0.25 || Math.abs(Math.sin(p.y * 70)) < 0.25;
    const k = col(C.patch).lerp(col(C.plaid), line ? 0.8 : 0);
    out[0] = k.r;
    out[1] = k.g;
    out[2] = k.b;
  });
  r.blend(placeAlong(patch.rotateX(Math.PI / 2).rotateY(0.2), patchAt, patchNormal), torsoWeights);

  // Collar points, buttons (one hanging by a thread), torn shirt tails.
  for (const side of [-1, 1]) {
    const flap = new ConeGeometry(0.07, 0.17, 4).scale(1, 1, 0.3);
    flap.rotateZ(Math.PI + side * 0.5);
    flap.rotateX(-0.5);
    flap.translate(side * 0.09, 1.6, 0.33);
    r.add(flap, "chest", { color: C.collar });
  }
  for (const y of [0.14, 0.27]) r.blend(sphere(torsoPoint(y, 0, 0.3 * 0.85 + 0.012).add(v(0, 0, 0.01)), 0.022, 8, 6), torsoWeights, { color: 0xf4f0e4 });
  const hang = torsoPoint(0.4, 0, 0.31 * 0.85 + 0.01);
  r.blend(taperedCapsule(hang, hang.clone().add(v(0.01, -0.07, 0.03)), 0.004, 0.004, 4, 1), torsoWeights, { color: 0xf4f0e4 });
  r.blend(sphere(hang.clone().add(v(0.01, -0.09, 0.035)), 0.022, 8, 6), torsoWeights, { color: 0xf4f0e4 });
  r.add(new ConeGeometry(0.1, 0.24, 5).scale(1, 1, 0.3).rotateZ(Math.PI).translate(0.06, 0.9, 0.27), "shirtFront", { color: C.shirt });
  r.add(new ConeGeometry(0.11, 0.26, 5).scale(1, 1, 0.3).rotateZ(Math.PI).translate(-0.04, 0.89, -0.23), "shirtBack", { color: C.shirtStripe });

  // Loosened necktie: knot plus a flapping, striped blade.
  r.add(blobAt(v(0, 1.57, 0.39), v(0.05, 0.045, 0.035), 24, C.tie, C.tie), "chest");
  const tieShape = new Shape();
  tieShape.moveTo(-0.035, 0);
  tieShape.lineTo(0.035, 0);
  tieShape.lineTo(0.075, -0.34);
  tieShape.lineTo(0, -0.43);
  tieShape.lineTo(-0.075, -0.34);
  tieShape.closePath();
  const tieGeo = new ExtrudeGeometry(tieShape, { depth: 0.02, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.006, bevelSegments: 1 });
  paintBy(tieGeo, (p, out) => {
    const k = col(C.tie).lerp(col(C.tieStripe), Math.sin((p.x + p.y) * 38) > 0.55 ? 0.75 : 0);
    out[0] = k.r;
    out[1] = k.g;
    out[2] = k.b;
  });
  tieGeo.rotateX(0.18).rotateZ(0.08).translate(0, 1.55, 0.39);
  r.add(tieGeo, "tie");

  // Belt and buckle.
  const belt = new TorusGeometry(0.29, 0.035, 8, 32).rotateX(Math.PI / 2).scale(1.12, 1, 0.86).translate(0, 1.0, 0);
  r.add(belt, "hips", { color: C.belt });
  r.add(new RoundedBoxGeometry(0.09, 0.07, 0.03, 2, 0.01).translate(0, 1.0, 0.255), "hips", { color: C.buckle });

  // --- Legs: patched trousers, a rolled-up leg and mismatched shoes -----------------
  r.add(blobAt(v(0, 0.88, 0), v(0.3, 0.19, 0.24), 25, C.pantsDark, C.pants, 2, 0.06), "hips");
  for (const side of [1, -1]) {
    const L = side > 0 ? "L" : "R";
    r.add(taperedCapsule(v(side * 0.15, 0.95, 0), v(side * 0.17, 0.53, 0.05), 0.135, 0.11), `thigh${L}`, { color: C.pants });
    r.add(sphere(v(side * 0.17, 0.53, 0.05), 0.108), `shin${L}`, { color: C.pants });
  }
  // Left: full trouser leg with a torn knee and a ragged cuff.
  r.add(taperedCapsule(v(0.17, 0.53, 0.05), v(0.17, 0.18, 0), 0.102, 0.088), "shinL", { color: C.pants });
  r.add(new SphereGeometry(1, 14, 10).applyMatrix4(new Matrix4().compose(v(0.17, 0.54, 0.15), new Quaternion(), v(0.066, 0.056, 0.03))), "shinL", { color: C.skin });
  r.add(new TorusGeometry(0.066, 0.012, 5, 14).scale(1, 0.85, 1).translate(0.17, 0.54, 0.152), "shinL", { color: C.pantsDark });
  r.add(raggedRing(0.096, 0.09, 7, 0.6, 21, 3).translate(0.17, 0.26, 0), "shinL", { color: C.pantsDark });
  // Right: rolled up over a striped sock.
  r.add(taperedCapsule(v(-0.17, 0.53, 0.05), v(-0.17, 0.38, 0.03), 0.102, 0.096), "shinR", { color: C.pants });
  r.add(new TorusGeometry(0.1, 0.036, 8, 20).rotateX(Math.PI / 2).translate(-0.17, 0.37, 0.03), "shinR", { color: C.pantsRoll });
  const sock = paintBy(taperedCapsule(v(-0.17, 0.39, 0.03), v(-0.17, 0.13, 0), 0.072, 0.066), (p, out) => {
    const k = Math.sin(p.y * 80) > 0 ? col(C.sockRed) : col(C.sockWhite);
    out[0] = k.r;
    out[1] = k.g;
    out[2] = k.b;
  });
  r.add(sock, "shinR");

  // Left foot: a big scuffed work boot, laces, and a toe poking through.
  r.add(taperedCapsule(v(0.17, 0.11, 0), v(0.17, 0.27, 0), 0.11, 0.105), "footL", { color: C.boot });
  r.add(blobAt(v(0.17, 0.095, 0.1), v(0.13, 0.1, 0.22), 26, C.bootDark, C.boot, 2, 0.06), "footL");
  r.add(blobAt(v(0.17, 0.09, 0.25), v(0.115, 0.08, 0.1), 27, C.boot, C.bootLight, 2, 0.05), "footL");
  r.add(new RoundedBoxGeometry(0.27, 0.05, 0.48, 2, 0.02).translate(0.17, 0.025, 0.09), "footL", { color: C.bootDark });
  for (const [z, ry] of [
    [-0.01, 0.35],
    [0.05, -0.35],
    [0.11, 0.35],
  ] as const) {
    r.add(new RoundedBoxGeometry(0.14, 0.016, 0.022, 1, 0.006).rotateY(ry).translate(0.17, 0.18 - z * 0.25, z), "footL", { color: C.laces });
  }
  r.add(sphere(v(0.215, 0.145, 0.285), 0.04, 10, 8), "footL", { color: C.mouth });
  r.add(sphere(v(0.215, 0.15, 0.3), 0.034, 10, 8), "footL", { color: C.skin });
  // Right foot: a fuzzy pink slipper with a pompom.
  const fuzz = (g: BufferGeometry, base: ColorRepresentation, light: ColorRepresentation) =>
    paintBy(g, (p, out) => {
      const k = col(base).lerp(col(light), valueNoise3(p.x * 40, p.y * 40, p.z * 40, 9) * 0.6);
      out[0] = k.r;
      out[1] = k.g;
      out[2] = k.b;
    });
  r.add(fuzz(blobGeometry({ detail: 2, seed: 28, roughness: 0.12 }).clone().applyMatrix4(new Matrix4().compose(v(-0.17, 0.075, 0.1), new Quaternion(), v(0.13, 0.085, 0.21))), C.slipper, C.slipperLight), "footR");
  r.add(new RoundedBoxGeometry(0.22, 0.03, 0.4, 2, 0.012).translate(-0.17, 0.015, 0.1), "footR", { color: C.slipperLight });
  r.add(new TorusGeometry(0.085, 0.026, 6, 18).rotateX(Math.PI / 2).translate(-0.17, 0.14, 0), "footR", { color: C.slipperLight });
  r.add(fuzz(blobGeometry({ detail: 1, seed: 29, roughness: 0.3 }).clone().applyMatrix4(new Matrix4().compose(v(-0.17, 0.165, 0.22), new Quaternion(), v(0.068, 0.062, 0.068))), C.pompom, 0xffe6f0), "footR");

  // --- Arms ------------------------------------------------------------------------
  // Left: long sleeve ending in a ragged cuff.
  r.add(sphere(v(0.32, 1.55, 0.12), 0.11), "upperArmL", { color: C.shirt });
  r.add(taperedCapsule(v(0.33, 1.56, 0.12), v(0.43, 1.17, 0.22), 0.095, 0.082), "upperArmL", { color: C.shirt });
  r.add(sphere(v(0.43, 1.17, 0.22), 0.081), "forearmL", { color: C.shirt });
  r.add(taperedCapsule(v(0.43, 1.17, 0.22), v(0.465, 0.9, 0.29), 0.08, 0.074), "forearmL", { color: C.shirt });
  r.add(placeAlong(raggedRing(0.078, 0.075, 6, 0.6, 18, 5), v(0.466, 0.9, 0.292), v(-0.035, 0.27, -0.07)), "forearmL", { color: C.shirtStripe });
  r.add(taperedCapsule(v(0.46, 0.94, 0.28), v(0.47, 0.84, 0.31), 0.062, 0.058), "forearmL", { color: C.skin });
  // Right: sleeve torn off above the elbow, a flapping rag, a stitched forearm.
  r.add(sphere(v(-0.32, 1.55, 0.12), 0.11), "upperArmR", { color: C.shirt });
  r.add(taperedCapsule(v(-0.33, 1.56, 0.12), v(-0.395, 1.32, 0.185), 0.098, 0.092), "upperArmR", { color: C.shirt });
  r.add(placeAlong(raggedRing(0.094, 0.07, 6, 0.65, 18, 7), v(-0.395, 1.33, 0.185), v(0.065, 0.24, -0.065)), "upperArmR", { color: C.shirtStripe });
  r.add(taperedCapsule(v(-0.38, 1.38, 0.17), v(-0.43, 1.17, 0.22), 0.074, 0.07), "upperArmR", { color: C.skin });
  r.add(new ConeGeometry(0.06, 0.2, 4).scale(1, 1, 0.3).rotateZ(Math.PI + 0.2).translate(-0.42, 1.22, 0.2), "sleeveRag", { color: C.shirt });
  r.add(sphere(v(-0.43, 1.17, 0.22), 0.07), "forearmR", { color: C.skin });
  r.add(taperedCapsule(v(-0.43, 1.17, 0.22), v(-0.47, 0.84, 0.31), 0.068, 0.058), "forearmR", { color: C.skin });
  const scarA = v(-0.46, 1.08, 0.3);
  const scarB = v(-0.475, 0.94, 0.33);
  r.add(taperedCapsule(scarA, scarB, 0.01, 0.01, 5, 2), "forearmR", { color: C.scar });
  for (let i = 1; i < 4; i++) {
    const p = scarA.clone().lerp(scarB, i / 4);
    r.add(taperedCapsule(p.clone().add(v(-0.035, 0, 0.01)), p.clone().add(v(0.03, 0, 0.012)), 0.006, 0.006, 4, 1), "forearmR", { color: C.stitch });
  }

  // Hands: three chunky fingers, a thumb and dark nails.
  for (const side of [1, -1]) {
    const bone = side > 0 ? "handL" : "handR";
    const w = r.pivot(bone);
    r.add(blobAt(w.clone().add(v(0, -0.075, 0.035)), v(0.074, 0.088, 0.052), 30 + side, C.skinDark, C.skin), bone);
    for (const i of [-1, 0, 1]) {
      const base = w.clone().add(v(i * 0.034, -0.14, 0.05));
      const tip = w.clone().add(v(i * 0.038, -0.24, 0.09 - Math.abs(i) * 0.012));
      r.add(taperedCapsule(base, tip, 0.026, 0.021, 8, 3), bone, { color: C.skin });
      r.add(sphere(tip.clone().add(v(0, -0.012, 0.012)), 0.015, 6, 5), bone, { color: C.nail });
    }
    r.add(taperedCapsule(w.clone().add(v(-side * 0.06, -0.08, 0.05)), w.clone().add(v(-side * 0.075, -0.15, 0.11)), 0.025, 0.021, 8, 3), bone, { color: C.skin });
  }

  return r.build();
}

// --- Model -----------------------------------------------------------------------

let template: RigTemplate | null = null;
let material: MeshToonMaterial | null = null;

const BLINK_TIME = 0.17;

export class WandererModel extends EnemyModelBase {
  private readonly bones: Readonly<Record<string, Bone>>;
  private readonly springs: Record<"tie" | "earBig" | "hair" | "shirtFront" | "shirtBack" | "sleeveRag" | "head", SpringJoint>;
  private readonly hipsY: number;
  private readonly pupilRest: Vector3;
  private readonly look = new Vector3();
  private readonly lookTarget = new Vector3();
  private nextLook = 1.5;
  private nextBlink = 1 + Math.random() * 3;
  private blinkT = -1;
  private nextChew = 1.5 + Math.random() * 3;
  private chewT = -1;
  private yaw = 0;
  private yawTarget = 0;

  constructor() {
    super();
    this.strideLength = 1.15;
    template ??= buildRig();
    material ??= cartoon({ vertexColors: true, doubleSided: true, rim: 0.34 });
    const rig = instantiateRig(template, material);
    rig.mesh.name = "wanderer";
    rig.mesh.castShadow = true;
    rig.mesh.receiveShadow = true;
    this.root.name = "the-wanderer";
    this.body.add(rig.mesh);
    this.bones = rig.bones;
    this.hipsY = this.bones.hips!.position.y;
    this.pupilRest = this.bones.pupils!.position.clone();
    const b = this.bones;
    this.springs = {
      tie: new SpringJoint(b.tie!, 38, 3.6),
      earBig: new SpringJoint(b.earBig!, 55, 4),
      hair: new SpringJoint(b.hair!, 80, 5),
      shirtFront: new SpringJoint(b.shirtFront!, 50, 4.5),
      shirtBack: new SpringJoint(b.shirtBack!, 50, 4.5),
      sleeveRag: new SpringJoint(b.sleeveRag!, 45, 4),
      head: new SpringJoint(b.head!, 70, 7),
    };
  }

  dispose(): void {
    this.root.removeFromParent();
    const mesh = this.body.children[0] as { skeleton?: { dispose(): void } } | undefined;
    mesh?.skeleton?.dispose();
  }

  protected pose(f: EnemyFrame): void {
    const b = this.bones;
    const w = f.walk;
    const e = f.emerge;
    const m = f.motion;
    const t = f.time;
    // A lopsided rhythm: the heavy boot step lingers, the slipper step hurries.
    const g = f.gait + 0.28 * Math.sin(f.gait);
    const sL = Math.sin(g);
    const cL = Math.cos(g);
    const sR = -sL;
    const cR = -cL;

    // Legs (negative X rotation swings a hanging limb forward).
    b.thighL!.rotation.set(-0.44 * sL * w - 0.05, 0, 0.05);
    b.shinL!.rotation.x = (0.9 * Math.max(0, cL) * w + 0.14) * (1 - e * 0.5);
    b.footL!.rotation.x = -(b.thighL!.rotation.x + b.shinL!.rotation.x) * 0.7 + 0.18 * Math.max(0, -cL) * w;
    b.thighR!.rotation.set(-0.3 * sR * w - 0.03, 0, -0.06);
    b.shinR!.rotation.x = 0.45 * Math.max(0, cR) * w + 0.12;
    b.footR!.rotation.x = -(b.thighR!.rotation.x + b.shinR!.rotation.x) * 0.85;

    // Hips: bob twice a step, dip on the heavy boot, roll and twist.
    b.hips!.position.y = this.hipsY - 0.06 * w + 0.05 * w * Math.abs(cL) - 0.035 * w * Math.max(0, sL);
    b.hips!.rotation.set(0.04 * w, 0.12 * sL * w, 0.1 * sL * w);

    // Spine and chest: hunched, counter-twisting, listing to one side.
    b.spine!.rotation.set(0.08 + 0.05 * w + 0.03 * Math.sin(2 * g - 0.6) * w, -0.09 * sL * w, -0.03);
    b.chest!.rotation.set(0.06 + 0.04 * Math.sin(2 * g - 0.9) * w - e * 0.15, -0.11 * sL * w, 0.06 - 0.07 * sL * w);

    // Arms: dangling, swinging opposite the legs, elbows and wrists trailing.
    const reach = (rest: number, up: number) => rest + (up - rest) * e;
    b.upperArmL!.rotation.set(reach(-0.2 + 0.42 * sL * w + 0.03 * Math.sin(t * 1.3) * m, -2.5), 0, reach(0.15, 0.35));
    b.forearmL!.rotation.x = reach(-0.32 - 0.24 * Math.sin(g - 0.7) * w, -0.3);
    b.handL!.rotation.x = -0.15 + 0.2 * Math.sin(g - 1.3) * w;
    b.upperArmR!.rotation.set(reach(-0.32 + 0.55 * sR * w + 0.04 * Math.sin(t * 1.1 + 1) * m, -2.7), 0, reach(-0.17, -0.4));
    b.forearmR!.rotation.x = reach(-0.48 + 0.3 * Math.sin(g - 0.7) * w, -0.2);
    b.handR!.rotation.x = -0.2 - 0.22 * Math.sin(g - 1.3) * w;

    // Head: heavy, lolling, wobbling a beat behind the body; looks around now and then.
    b.neck!.rotation.x = 0.1 + 0.05 * Math.sin(2 * g - 1.2) * w - e * 0.2;
    if (m > 0) {
      this.nextLook -= f.dt;
      if (this.nextLook <= 0) {
        this.yawTarget = (Math.random() * 2 - 1) * 0.4;
        this.lookTarget.set((Math.random() * 2 - 1) * 0.022, (Math.random() * 2 - 1) * 0.012, 0);
        this.nextLook = 1.8 + Math.random() * 3;
      }
    } else {
      this.yawTarget = 0;
      this.lookTarget.set(0, 0, 0);
    }
    this.yaw = damp(this.yaw, this.yawTarget, 2.5, f.dt);
    b.head!.rotation.y = this.yaw;
    this.springs.head.update(
      f.dt,
      -0.04 + 0.09 * Math.sin(2 * g - 1.6) * w + e * -0.25,
      0.1 + 0.17 * Math.sin(g * 0.5 + 0.4) * w + 0.08 * Math.sin(t * 0.6) * m,
    );

    // Eyes: blink (the small eye a beat late) and wander.
    this.nextBlink -= f.dt;
    if (this.nextBlink <= 0) {
      this.blinkT = 0;
      this.nextBlink = 2 + Math.random() * 3.5;
    }
    let bigClosed = 0;
    let smallClosed = 0;
    if (this.blinkT >= 0) {
      this.blinkT += f.dt;
      bigClosed = Math.sin(Math.min(1, this.blinkT / BLINK_TIME) * Math.PI);
      smallClosed = Math.sin(Math.min(1, Math.max(0, (this.blinkT - 0.07) / BLINK_TIME)) * Math.PI);
      if (this.blinkT > BLINK_TIME + 0.08) this.blinkT = -1;
    }
    const wide = e * 0.25; // eyes pop while clawing out of the ground
    b.lidBig!.rotation.x = -1.2 - wide + (0.25 + 1.2 + wide) * bigClosed;
    b.lidSmall!.rotation.x = -0.58 - wide * 0.5 + (0.25 + 0.58) * smallClosed;
    this.look.set(damp(this.look.x, this.lookTarget.x, 6, f.dt), damp(this.look.y, this.lookTarget.y, 6, f.dt), 0);
    b.pupils!.position.copy(this.pupilRest).add(this.look);

    // Jaw: slack, with a mumbling chew every few seconds.
    this.nextChew -= f.dt;
    if (this.nextChew <= 0) {
      this.chewT = 0;
      this.nextChew = 2.4 + Math.random() * 3.5;
    }
    let chew = 0;
    if (this.chewT >= 0) {
      this.chewT += f.dt;
      const p = this.chewT / 0.95;
      chew = Math.abs(Math.sin(p * Math.PI * 3)) * 0.3 * (1 - p * 0.4);
      if (p >= 1) this.chewT = -1;
    }
    b.jaw!.rotation.x = 0.07 + chew + 0.025 * Math.sin(t * 1.7) * m + e * 0.35;

    // Secondary motion: tie, floppy ear, hair, shirt tails and the sleeve rag.
    this.springs.tie.update(f.dt, -0.12 + 0.28 * Math.sin(g - 1.0) * w - e * 0.3, 0.3 * Math.sin(g + 0.4) * w);
    this.springs.earBig.update(f.dt, 0.12 * Math.sin(2 * g) * w, -0.3 * Math.sin(2 * g - 1.1) * w - 0.05);
    this.springs.hair.update(f.dt, 0.22 * Math.sin(2 * g - 1.5) * w, 0.16 * Math.sin(g) * w);
    this.springs.shirtFront.update(f.dt, 0.25 * Math.sin(2 * g - 0.9) * w, 0.1 * sL * w);
    this.springs.shirtBack.update(f.dt, -0.22 * Math.sin(2 * g - 0.7) * w, -0.1 * sL * w);
    this.springs.sleeveRag.update(f.dt, 0.4 * Math.sin(g - 1.6) * w, 0.15 * Math.sin(g) * w);
  }
}

export const WANDERER: EnemySpecies = {
  id: "wanderer",
  name: "The Wanderer",
  blurb: "A lost, lopsided zombie who shuffles towards the house in one work boot and one fuzzy slipper.",
  speed: 0.5,
  speedJitter: 0.08,
  fieldScale: 1.15,
  createModel: () => new WandererModel(),
  hitVolumes: [new Box3(new Vector3(-0.45, 0, -0.35), new Vector3(0.45, 2.7, 0.9))],
  portrait: {
    camera: new Vector3(2.2, 2.3, 5.4),
    target: new Vector3(0, 1.3, 0.25),
    fov: 32,
  },
};
