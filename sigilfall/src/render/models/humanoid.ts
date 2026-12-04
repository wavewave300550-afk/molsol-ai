/**
 * Humanoid miniature builder: heroic anime-figure proportions (~1:5.2 head ratio), sculpted
 * lofted torso, tapered elliptical limbs with smoothly skinned elbows/knees, sculpted hands
 * and boots, a deformed-sphere anime head with a conformed face decal, then costume, hair,
 * head-gear, back pieces and weapons layered on top.
 *
 * Conventions (kept for the procedural animator): faces +Z, character's right = -X, arms
 * hang along -Y from the shoulder, weaponR sits in handR with +Y pointing forward/up.
 */
import * as THREE from 'three';
import { G, RigBuilder, shadeHex, mixHex, type Chain } from './builder';
import { buildCostume } from './costume';
import { FaceRig, type FaceStyle } from './face';
import { buildHair, buildBeard } from './hair';
import { buildHeadgear, buildHorns, buildEars } from './headgear';
import { blob, loft, ringAt, ringPoint, sphere, tube, v3, type Ring, type V3 } from './sculpt';
import type { HumanoidSpec } from './spec';
import { buildWeapon } from './weapons';
import type { MiniMaterialUniforms } from '../materials';

export interface BuildDef { k: number; leg: number; hs: number; chest: number; waist: number; hip: number; lw: number; sh: number; hand: number; neck: number; depth: number }

export const BUILDS: Record<HumanoidSpec['build'], BuildDef> = {
  small: { k: 0.72, leg: 0.86, hs: 1.42, chest: 1.0, waist: 1.14, hip: 1.02, lw: 1.05, sh: 0.98, hand: 1.2, neck: 0.55, depth: 1.08 },
  slim: { k: 1.0, leg: 1.03, hs: 1.0, chest: 0.9, waist: 0.86, hip: 0.9, lw: 0.86, sh: 0.92, hand: 0.95, neck: 0.95, depth: 0.94 },
  normal: { k: 1.0, leg: 1.0, hs: 1.0, chest: 1.0, waist: 1.0, hip: 1.0, lw: 1.0, sh: 1.0, hand: 1.0, neck: 1.0, depth: 1.0 },
  broad: { k: 1.04, leg: 0.98, hs: 0.98, chest: 1.17, waist: 1.08, hip: 1.06, lw: 1.16, sh: 1.15, hand: 1.08, neck: 1.12, depth: 1.08 },
  hulk: { k: 1.1, leg: 0.88, hs: 0.92, chest: 1.42, waist: 1.22, hip: 1.14, lw: 1.42, sh: 1.4, hand: 1.28, neck: 1.3, depth: 1.18 },
};

export interface SpringDef { bone: string; stiffness: number; damping: number; weight: number }

export interface HeadShape {
  R: number; RY: number; RZ: number; hc: number;
  fn: (d: V3, out: V3) => void;
  /** front surface point/normal at head-space (x, y) */
  surface: (x: number, y: number, p: V3, n: V3) => void;
  eyesY: number; mouthY: number; top: number; chin: number; browY: number;
}

/** Shared build context for the costume / hair / gear builders. */
export interface Ctx {
  rb: RigBuilder;
  s: HumanoidSpec;
  B: BuildDef;
  k: number;
  hipY: number;
  torsoY: number;
  shY: number;
  shX: number;
  neckY: number;
  headY: number;
  thigh: number;
  shin: number;
  footH: number;
  upper: number;
  fore: number;
  head: HeadShape;
  hs: number;
  rings: Ring[];
  /** point on the torso surface at root-space height y, angle a (0 = +x, PI/2 = front), pushed out by off */
  bodyAt: (y: number, a: number, off?: number, out?: V3) => V3;
  torsoChain: Chain;
  skin: number;
  ghost: boolean;
  glow: number;
  trim: number;
  springs: SpringDef[];
  /** root-space hip-joint / knee positions for skirt weighting */
  legJoint: { R: V3; L: V3; kneeR: V3; kneeL: V3 };
  /** weight function for long skirts/robes: hips at the top, legs further down */
  skirtWeights: (p: V3) => Array<[string, number]>;
  /** pending callbacks after all bones exist */
  bodyKind: 'body' | 'ghost';
  weaponLType?: string;
}

export interface HumanoidResult {
  height: number;
  reachR: number;
  springs: SpringDef[];
  face: FaceRig | null;
  /** finish after materials exist (attach face decal) */
  attach: (shared: MiniMaterialUniforms) => FaceRig | null;
}

const PI = Math.PI;
const tmpQ = new THREE.Quaternion();
const tmpQ2 = new THREE.Quaternion();

// ====================================================================== head shape
export function makeHead(scale: number, kind: 'human' | 'goblin' | 'beast' | 'dragon' | 'skull' | 'gentle'): HeadShape {
  const R = 0.157 * scale * (kind === 'beast' ? 1.06 : kind === 'goblin' ? 1.04 : 1);
  const RY = 0.166 * scale;
  const RZ = 0.166 * scale * (kind === 'goblin' ? 1.05 : 1);
  const hc = RY * 1.12;
  const jaw = kind === 'beast' ? 0.26 : kind === 'goblin' ? 0.46 : kind === 'gentle' ? 0.42 : kind === 'skull' ? 0.3 : 0.38;
  const chinDrop = kind === 'goblin' ? 0.26 : kind === 'beast' ? 0.12 : 0.15;
  const fn = (d: V3, out: V3) => {
    let x = d.x * R, y = d.y * RY, z = d.z * RZ;
    if (d.y < 0.18) {
      const t = Math.min(1, Math.max(0, (0.18 - d.y) / 1.18));
      const tt = Math.pow(t, 1.25);
      x *= 1 - jaw * tt;
      const front = Math.max(0, d.z);
      y -= RY * chinDrop * tt * (0.35 + 0.65 * front);
      z = z * (1 - 0.3 * tt * (d.z < 0 ? 1 : 0)) + RZ * 0.08 * tt * front;
    }
    // flatter face plane
    if (d.z > 0.25) z = 0.25 * RZ + (z - 0.25 * RZ) * 0.8;
    // fuller back of the skull
    if (d.z < 0) { z *= 1.07; if (d.y > -0.2) y += RY * 0.03 * -d.z; }
    // cheeks
    const cheek = Math.exp(-Math.pow((d.y + 0.28) / 0.24, 2)) * Math.min(1, Math.max(0, (d.z - 0.2) / 0.5)) * Math.min(1, Math.max(0, (Math.abs(d.x) - 0.15) / 0.45));
    x += Math.sign(d.x) * R * 0.06 * cheek;
    // nose (tiny anime nose) and brow ridge
    if (d.z > 0) {
      const nose = Math.exp(-(Math.pow(d.x / 0.085, 2) + Math.pow((d.y + 0.2) / 0.13, 2)));
      z += RZ * (kind === 'goblin' ? 0.16 : 0.055) * nose;
      const brow = Math.exp(-Math.pow((d.y - 0.14) / 0.1, 2)) * Math.exp(-Math.pow(d.x / 0.55, 2));
      z += RZ * (kind === 'beast' || kind === 'goblin' ? 0.05 : 0.015) * brow;
    }
    out.set(x, y + hc, z);
  };
  const d = new THREE.Vector3(), q = new THREE.Vector3(), qx = new THREE.Vector3(), qy = new THREE.Vector3();
  const solve = (x: number, y: number, dd: V3) => {
    dd.set(x / R, (y - hc) / RY, 0);
    for (let k = 0; k < 9; k++) {
      dd.z = Math.sqrt(Math.max(0.03, 1 - dd.x * dd.x - dd.y * dd.y));
      fn(dd.clone().normalize(), q);
      dd.x += ((x - q.x) / R) * 0.85;
      dd.y += ((y - q.y) / RY) * 0.85;
    }
    dd.z = Math.sqrt(Math.max(0.03, 1 - dd.x * dd.x - dd.y * dd.y));
    return dd.normalize();
  };
  const surface = (x: number, y: number, p: V3, n: V3) => {
    solve(x, y, d);
    fn(d, p);
    const e = 0.012;
    const a = d.clone(); a.x += e; a.z = Math.sqrt(Math.max(0.03, 1 - a.x * a.x - a.y * a.y)); fn(a.normalize(), qx);
    const b = d.clone(); b.y += e; b.z = Math.sqrt(Math.max(0.03, 1 - b.x * b.x - b.y * b.y)); fn(b.normalize(), qy);
    n.crossVectors(qx.sub(p), qy.sub(p)).normalize();
  };
  return {
    R, RY, RZ, hc, fn, surface,
    eyesY: hc - RY * 0.24,
    mouthY: hc - RY * 0.74,
    browY: hc + RY * 0.2,
    top: hc + RY * 1.0,
    chin: hc - RY * (1 + chinDrop),
  };
}

// ====================================================================== builder
export function buildHumanoid(rb: RigBuilder, s: HumanoidSpec): HumanoidResult {
  const B = BUILDS[s.build];
  const k = B.k;
  const ghost = !!s.ghostly;
  const footH = 0.085 * k;
  const shin = 0.42 * k * B.leg;
  const thigh = 0.43 * k * B.leg;
  const hipY = footH + shin + thigh + (ghost ? 0.16 : 0);
  const waist = 0.15 * k;
  const chestH = 0.38 * k;
  const torsoY = hipY + waist;
  const shY = torsoY + chestH;
  const neckY = torsoY + chestH + 0.045 * k;
  const neckLen = 0.034 * k * B.neck + 0.008;
  const headY = neckY + neckLen;
  const hs = B.hs * (0.5 + 0.5 * k) * 1.12;
  const shX = 0.2 * B.sh * (s.build === 'small' ? 0.9 : 1);
  const upper = 0.285 * k;
  const fore = 0.255 * k;
  const skin = s.skin;
  const T = s.torso;
  const trim = T.trim ?? shadeHex(T.color, 0.35);
  const springs: SpringDef[] = [];

  // ------------------------------------------------------------------ skeleton
  const wl = s.weaponL?.type;
  const wr = s.weaponR?.type;
  const spread = s.build === 'hulk' ? 1.7 : s.build === 'broad' ? 1.25 : s.build === 'small' ? 1.3 : 1;
  rb.bone('body', 'root');
  rb.bone('hips', 'body', [0, hipY, 0]);
  rb.bone('torso', 'hips', [0, waist, 0]);
  rb.bone('neck', 'torso', [0, chestH + 0.045 * k, -0.005]);
  rb.bone('head', 'neck', [0, neckLen, 0.012]);
  const armRRot: [number, number, number] = [0.1, 0, -0.17 * spread];
  const foreRRot: [number, number, number] = [wr && wr !== 'none' ? -0.72 : -0.32, 0, 0];
  let armLRot: [number, number, number] = [0.06, 0, 0.15 * spread];
  let foreLRot: [number, number, number] = [-0.3, 0, 0];
  if (wl === 'shield') { armLRot = [0.18, 0, 0.24 * spread]; foreLRot = [-1.05, 0, 0]; }
  else if (wl === 'bow') { armLRot = [-0.15, 0.1, 0.32 * spread]; foreLRot = [-0.55, 0, 0]; }
  else if (wl === 'orb' || wl === 'tome' || wl === 'talisman') { armLRot = [0.02, 0, 0.3 * spread]; foreLRot = [-1.15, 0, 0]; }
  else if (wl === 'lantern') { armLRot = [-0.05, 0, 0.3 * spread]; foreLRot = [-0.85, 0, 0]; }
  else if (wl === 'dagger' || wl === 'claws' || wl === 'riftblade' || wl === 'katana') { armLRot = [0.1, 0, 0.2 * spread]; foreLRot = [-0.6, 0, 0]; }
  if (wr === 'talisman' || wr === 'tome' || wr === 'claws') foreRRot[0] = -0.95;
  rb.bone('armR', 'torso', [-shX, chestH - 0.035 * k, -0.01], armRRot);
  rb.bone('foreR', 'armR', [0, -upper, 0], foreRRot);
  rb.bone('handR', 'foreR', [0, -fore, 0]);
  rb.bone('armL', 'torso', [shX, chestH - 0.035 * k, -0.01], armLRot);
  rb.bone('foreL', 'armL', [0, -upper, 0], foreLRot);
  rb.bone('handL', 'foreL', [0, -fore, 0]);
  const hipX = 0.095 * B.hip;
  rb.bone('legR', 'hips', [-hipX, -0.045 * k, 0], [0, 0, -0.05]);
  rb.bone('shinR', 'legR', [0, -thigh, 0], [0.04, 0, 0.02]);
  rb.bone('legL', 'hips', [hipX, -0.045 * k, 0], [0, 0, 0.05]);
  rb.bone('shinL', 'legL', [0, -thigh, 0], [0.04, 0, -0.02]);
  rb.bone('weaponR', 'handR', [0, -0.062 * k * B.hand, 0.004], [PI / 2, 0, 0]);
  rb.bone('weaponL', 'handL', [0, -0.062 * k * B.hand, 0.004], [PI / 2, 0, 0]);
  // aim weapons: blades forward/up, polearms & staves upright
  const aim = (bone: string, dir: V3) => {
    const b = rb.bones[bone];
    rb.bones.root.updateMatrixWorld(true);
    b.parent!.getWorldQuaternion(tmpQ);
    tmpQ2.setFromUnitVectors(v3(0, 1, 0), dir.normalize());
    b.quaternion.copy(tmpQ.invert().multiply(tmpQ2));
  };
  const upright = (t?: string) => t === 'staff' || t === 'scythe' || t === 'spear' || t === 'halberd' || t === 'lance';
  if (wr) {
    if (upright(wr)) aim('weaponR', wr === 'spear' || wr === 'lance' || wr === 'halberd' ? v3(-0.34, 1, 0.2) : v3(-0.1, 1, 0.16));
    else if (wr === 'axe' || wr === 'hammer' || wr === 'club' || wr === 'greatsword') aim('weaponR', v3(-0.42, 0.9, 0.3));
    else if (wr === 'talisman' || wr === 'tome' || wr === 'orb' || wr === 'claws') aim('weaponR', v3(0, 0.3, 1));
    else aim('weaponR', v3(-0.22, 0.72, 0.62));
  }
  if (wl) {
    if (wl === 'bow') aim('weaponL', v3(0.05, 1, 0.12));
    else if (wl === 'lantern') aim('weaponL', v3(0, 1, 0));
    else if (wl === 'dagger' || wl === 'katana' || wl === 'riftblade') aim('weaponL', v3(0.2, -0.75, 0.6));
    else if (wl === 'claws') aim('weaponL', v3(0.1, 0.3, 1));
    else if (wl === 'orb' || wl === 'tome' || wl === 'talisman') aim('weaponL', v3(0, 0.55, 1));
  }

  // ------------------------------------------------------------------ head shape
  const headKind = s.face === 'skull' ? 'skull' : s.ears === 'goblin' ? 'goblin' : s.snout === 'dragon' ? 'dragon' : s.ears === 'bear' || s.build === 'hulk' ? 'beast' : s.face === 'gentle' ? 'gentle' : 'human';
  const head = makeHead(hs, headKind);

  // ------------------------------------------------------------------ torso loft (root space)
  const Y0 = hipY;
  const ch = B.chest, wa = B.waist, hp = B.hip, dp = B.depth;
  const rings: Ring[] = [
    { y: Y0 - 0.1 * k, rx: 0.11 * hp, zf: 0.08 * dp, zb: 0.085 * dp },
    { y: Y0 - 0.04 * k, rx: 0.158 * hp, zf: 0.098 * dp, zb: 0.112 * dp },
    { y: Y0 + 0.04 * k, rx: 0.166 * hp, zf: 0.096 * dp, zb: 0.112 * dp },
    { y: Y0 + 0.12 * k, rx: 0.15 * wa, zf: 0.092 * dp, zb: 0.094 * dp },
    { y: Y0 + 0.2 * k, rx: 0.138 * wa, zf: 0.09 * dp, zb: 0.084 * dp },
    { y: Y0 + 0.29 * k, rx: (0.145 + 0.01 * ch) * ch, zf: 0.1 * dp * (0.6 + 0.4 * ch), zb: 0.086 * dp },
    { y: Y0 + 0.38 * k, rx: 0.17 * ch, zf: 0.118 * dp * (0.5 + 0.5 * ch), zb: 0.094 * dp * (0.6 + 0.4 * ch), cz: 0.004 },
    { y: Y0 + 0.455 * k, rx: 0.184 * ch, zf: 0.126 * dp * (0.5 + 0.5 * ch), zb: 0.1 * dp * (0.6 + 0.4 * ch), cz: 0.006, p: 2.25 },
    { y: Y0 + 0.515 * k, rx: 0.188 * ch, zf: 0.114 * dp * (0.5 + 0.5 * ch), zb: 0.104 * dp * (0.6 + 0.4 * ch), p: 2.4 },
    { y: Y0 + 0.555 * k, rx: 0.165 * ch, zf: 0.09 * dp * (0.6 + 0.4 * ch), zb: 0.098 * dp, p: 2.2 },
    { y: Y0 + 0.585 * k, rx: 0.09 * B.neck, zf: 0.068 * B.neck, zb: 0.074 * B.neck },
  ];
  const bodyAt = (y: number, a: number, off = 0, out = new THREE.Vector3()) => {
    const r = ringAt(rings, y);
    const rr: Ring = { ...r, rx: r.rx + off, zf: r.zf + off, zb: r.zb + off };
    return ringPoint(rr, a, out);
  };
  const waistPlaneY = torsoY + 0.02 * k;
  const torsoChain: Chain = { bones: ['hips', 'torso'], planes: [{ o: v3(0, waistPlaneY, 0), n: v3(0, 1, 0), r: 0.07 * k }] };

  const legJoint = {
    R: rb.wpos('legR'), L: rb.wpos('legL'), kneeR: rb.wpos('shinR'), kneeL: rb.wpos('shinL'),
  };
  const skirtWeights = (p: V3): Array<[string, number]> => {
    // top of the skirt stays with the hips; lower parts follow the thigh on that side
    const down = Math.min(1, Math.max(0, (Y0 - 0.02 - p.y) / (thigh * 0.9)));
    const side = Math.min(1, Math.max(0, 0.5 + p.x / (hipX * 2.4)));
    const w = Math.pow(down, 1.3) * 0.75;
    const out: Array<[string, number]> = [['hips', 1 - w]];
    if (p.y > Y0 + 0.02) return [['hips', 1]];
    out.push(['legL', w * side], ['legR', w * (1 - side)]);
    // long skirts: below the knee, follow the shins a little
    if (p.y < legJoint.kneeR.y) {
      const kd = Math.min(1, (legJoint.kneeR.y - p.y) / (shin * 0.8)) * 0.3;
      out.push(['shinL', w * side * kd], ['shinR', w * (1 - side) * kd]);
      out[1][1] *= 1 - kd; out[2][1] *= 1 - kd;
    }
    return out;
  };

  const ctx: Ctx = {
    rb, s, B, k, hipY, torsoY, shY, shX, neckY, headY, thigh, shin, footH, upper, fore, head, hs, rings, bodyAt, torsoChain,
    skin, ghost, glow: s.glow, trim, springs, legJoint, skirtWeights, bodyKind: 'body', weaponLType: wl,
  };

  // ------------------------------------------------------------------ body
  buildTorsoBody(ctx);
  buildArms(ctx);
  if (!ghost) buildLegs(ctx);
  buildNeckHead(ctx);

  // ------------------------------------------------------------------ dressing
  buildCostume(ctx);
  if (s.hair && s.hair.style !== 'none' && s.face !== 'none' && s.face !== 'skull') buildHair(ctx);
  if (s.beard) buildBeard(ctx);
  if (s.ears) buildEars(ctx);
  if (s.horns) buildHorns(ctx);
  if (s.helm) buildHeadgear(ctx);

  // ------------------------------------------------------------------ weapons
  let reachR = 0.3;
  if (s.weaponR) reachR = buildWeapon(rb, 'weaponR', s.weaponR, k).reach;
  if (s.weaponL) {
    if (s.weaponL.type === 'shield') {
      rb.bone('shield', 'foreL', [0.075 * B.lw, -fore * 0.52, 0.02], [0, PI / 2 - 0.18, 0]);
      {
        // face the shield forward-left in root space (kite point down), readable from the front
        const b = rb.bones.shield;
        rb.bones.root.updateMatrixWorld(true);
        b.parent!.getWorldQuaternion(tmpQ);
        const zf = v3(0.55, 0.0, 0.84).normalize();
        const xr = v3(0, 1, 0).cross(zf).normalize();
        const yu = zf.clone().cross(xr);
        tmpQ2.setFromRotationMatrix(new THREE.Matrix4().makeBasis(xr, yu, zf));
        b.quaternion.copy(tmpQ.invert().multiply(tmpQ2));
      }
      buildWeapon(rb, 'shield', s.weaponL, k);
    } else buildWeapon(rb, 'weaponL', s.weaponL, k);
  }

  // ------------------------------------------------------------------ height
  let top = headY + head.top + (s.hair && s.hair.style !== 'none' ? head.RY * 0.18 : 0);
  if (s.helm?.style === 'wizard') top += 0.36 * hs;
  else if (s.helm?.style === 'mitre') top += 0.26 * hs;
  else if (s.helm?.style === 'crown' || s.helm?.style === 'winged' || s.helm?.style === 'knight') top += 0.1 * hs;
  if (s.horns && s.horns.style !== 'ram') top += 0.1 * hs;
  if (s.hair?.style === 'spiky' || s.hair?.style === 'mane') top += 0.05 * hs;

  const faceStyle: FaceStyle | null = s.face === 'skull' || s.face === 'none' ? null : (s.face ?? 'hero');
  const attach = (shared: MiniMaterialUniforms): FaceRig | null => {
    if (!faceStyle) return null;
    const eyeCol = s.eyes ?? 0x3a2a20;
    const hairCol = s.hair && s.hair.style !== 'none' ? s.hair.color : shadeHex(skin, -0.55);
    const dark = mixHex(shadeHex(hairCol, -0.55), 0x1a1016, 0.6);
    const R = head.R;
    const rig = new FaceRig(
      faceStyle,
      { iris: eyeCol, ink: dark, brow: mixHex(shadeHex(hairCol, -0.25), dark, 0.35), skin, glow: s.eyeGlow ? 2.2 : 0 },
      shared,
      head.surface,
      { eyes: { y: head.eyesY, w: R * 1.86, h: (R * 1.86) / 2.67 }, mouth: { y: head.mouthY, w: R * 0.7, h: R * 0.35 } },
      { monster: headKind === 'goblin' || (s.face === 'fierce' && s.build === 'small') },
    );
    rb.bones.head.add(rig.mesh);
    return rig;
  };
  return { height: top, reachR, springs, face: null, attach };
}

// ====================================================================== torso
function buildTorsoBody(c: Ctx): void {
  const { rb, s, rings, k } = c;
  const T = s.torso;
  const bare = T.style === 'bare';
  const pants = s.legs.color;
  const top = bare ? c.skin : T.color;
  const waistLine = c.hipY + 0.07 * k;
  const accentFront = T.style === 'coat' ? (T.accent ?? shadeHex(T.color, 0.5)) : T.style === 'kimono' ? (T.accent ?? T.trim ?? 0xffffff) : null;
  const paint = (p: V3) => {
    if (p.y < waistLine) return s.legs.skirt !== undefined && T.style !== 'robe' ? s.legs.skirt : T.style === 'robe' ? T.color : pants;
    if (accentFront !== null && T.style === 'coat' && p.z > 0 && Math.abs(p.x) < 0.035 + (p.y - waistLine) * 0.12) return mixHex(accentFront, 0xffffff, 0.1);
    return top;
  };
  const geo = loft(rings, { radial: 22, sub: 2, capTop: 0.01, capBottom: 0.02, paint });
  rb.add('hips', geo, null, { world: true, chain: c.torsoChain, mat: bare ? 'skin' : T.style === 'plate' ? 'cloth' : 'cloth', kind: c.ghost ? 'body' : 'body' });
  if (bare) sculptMuscles(c);
}

function sculptMuscles(c: Ctx): void {
  const { rb, k, B } = c;
  const sk = c.skin;
  const ch = B.chest;
  const y0 = c.hipY;
  // pectorals
  for (const sx of [-1, 1]) {
    const p = c.bodyAt(y0 + 0.445 * k, PI / 2 - sx * 0.45, -0.02);
    rb.add('torso', blob(0.092 * ch, 0.05 * k, 0.03 * ch, 14, 8), sk, { world: true, pos: [p.x, p.y, p.z], rot: [0.18, sx * 0.38, sx * 0.16], mat: 'skin' });
  }
  // abs (2x3) + obliques
  for (let i = 0; i < 3; i++) for (const sx of [-1, 1]) {
    const y = y0 + (0.2 + i * 0.07) * k;
    const p = c.bodyAt(y, PI / 2 - sx * 0.2, -0.016);
    rb.add(i < 1 ? 'hips' : 'torso', blob(0.034 * B.waist, 0.028 * k, 0.014, 8, 6), shadeHex(sk, -0.03), { world: true, pos: [p.x, p.y, p.z], mat: 'skin' });
  }
  // trapezius bulk for big builds
  if (B.chest > 1.1) for (const sx of [-1, 1]) rb.add('torso', blob(0.09 * ch, 0.05, 0.07, 12, 8), sk, { world: true, pos: [sx * 0.1 * ch, y0 + 0.565 * k, -0.02], rot: [0, 0, -sx * 0.4], mat: 'skin' });
}

// ====================================================================== arms
function buildArms(c: Ctx): void {
  const { rb, s, B, k } = c;
  const bare = c.s.torso.style === 'bare';
  for (const side of ['R', 'L'] as const) {
    const sx = side === 'R' ? -1 : 1;
    const arm = `arm${side}`, fore = `fore${side}`, hand = `hand${side}`;
    const S = rb.wpos(arm), E = rb.wpos(fore), Wr = rb.wpos(hand);
    const dU = E.clone().sub(S).normalize(), dF = Wr.clone().sub(E).normalize();
    const L1 = S.distanceTo(E), L2 = E.distanceTo(Wr);
    const pts = [S.clone().addScaledVector(dU, -0.04 * k), S.clone().addScaledVector(dU, L1 * 0.45), E.clone(), E.clone().addScaledVector(dF, L2 * 0.5), Wr.clone().addScaledVector(dF, 0.01)];
    const sE = (L1 + 0.04 * k) / (L1 + L2 + 0.05 * k);
    const lw = B.lw;
    const r = (t: number): [number, number] => {
      if (t < sE) {
        const u = t / sE;
        const bic = Math.sin(Math.min(1, u * 1.25) * PI) * 0.008;
        const rr = (0.058 - 0.014 * u) * lw + bic * lw;
        return [rr * 0.94, rr + bic * 0.5];
      }
      const u = (t - sE) / (1 - sE);
      const fa = Math.sin(Math.min(1, u * 2.2) * PI * 0.5) * (1 - u) * 0.012;
      const rr = (0.044 - 0.012 * u) * lw + fa * lw;
      return [rr * 1.02, rr * 0.86];
    };
    const sleeve = s.arms.color;
    const bareThis = bare || s.bareArm === side;
    const gaunt = s.arms.gauntlet;
    const paint = (t: number) => {
      if (bareThis) return t > 0.86 && gaunt !== undefined ? gaunt : c.skin;
      if (t > sE + 0.08 && gaunt !== undefined) return gaunt;
      return sleeve;
    };
    const geo = tube(pts, { r, radial: 12, segs: 18, ref: v3(0, 0, 1), paint });
    rb.add(arm, geo, null, {
      world: true,
      chain: { bones: [arm, fore], planes: [{ o: E, n: dU.clone().add(dF).normalize(), r: 0.05 * k }] },
      mat: bareThis ? 'skin' : 'cloth',
    });
    // deltoid cap
    const dc = bareThis ? c.skin : sleeve;
    rb.add(arm, blob(0.07 * lw, 0.072 * lw, 0.07 * lw, 14, 10, (d) => -0.15 * Math.max(0, -d.y)), dc, { pos: [sx * 0.012, -0.03, 0], mat: bareThis ? 'skin' : 'cloth' });
    // hands
    buildHand(c, side);
  }
}

function buildHand(c: Ctx, side: 'R' | 'L'): void {
  const { rb, s, B, k } = c;
  const hand = `hand${side}`;
  const sx = side === 'R' ? -1 : 1;
  const hs = B.hand * k;
  const glove = s.arms.gauntlet;
  const col = glove ?? c.skin;
  const mat = glove !== undefined ? 'leather' : 'skin';
  const wType = side === 'R' ? s.weaponR?.type : s.weaponL?.type;
  const grip = wType && !['none', 'orb', 'tome', 'talisman', 'shield'].includes(wType);
  if (grip || wType === 'shield') {
    // fist wrapped around a grip along hand-local Z
    rb.add(hand, blob(0.04 * hs, 0.052 * hs, 0.042 * hs, 12, 10, (d) => 0.08 * Math.max(0, -d.y)), col, { pos: [sx * 0.004, -0.055 * hs, 0], mat });
    // finger roll + knuckle ridge (painted grooves)
    const fingers = tube([v3(-sx * 0.02 * hs, -0.088 * hs, 0.034 * hs), v3(-sx * 0.026 * hs, -0.092 * hs, 0), v3(-sx * 0.02 * hs, -0.088 * hs, -0.032 * hs)], {
      r: () => [0.02 * hs, 0.024 * hs], radial: 8, segs: 8, ref: v3(0, -1, 0),
      paint: (t) => (Math.abs(Math.sin(t * PI * 4)) < 0.18 ? shadeHex(col, -0.25) : col),
    });
    rb.add(hand, fingers, null, { mat });
    rb.add(hand, tube([v3(sx * 0.03 * hs, -0.03 * hs, 0.02 * hs), v3(sx * 0.016 * hs, -0.062 * hs, 0.044 * hs), v3(-sx * 0.006 * hs, -0.076 * hs, 0.048 * hs)], { r: (t) => 0.016 * hs * (1 - t * 0.25), radial: 7, segs: 6 }), col, { mat });
  } else {
    // open hand (casters): palm, four slightly curled fingers, thumb
    rb.add(hand, blob(0.04 * hs, 0.044 * hs, 0.022 * hs, 12, 8), col, { pos: [0, -0.048 * hs, 0.004], mat });
    for (let i = 0; i < 4; i++) {
      const x = (i - 1.5) * 0.019 * hs;
      const len = (i === 1 || i === 2 ? 0.05 : 0.042) * hs;
      rb.add(hand, tube([v3(x, -0.08 * hs, 0.004), v3(x * 1.05, -0.08 * hs - len * 0.6, 0.012 * hs), v3(x * 1.08, -0.08 * hs - len, 0.026 * hs)], { r: (t) => 0.0095 * hs * (1 - t * 0.3), radial: 6, segs: 5 }), col, { mat });
    }
    rb.add(hand, tube([v3(sx * 0.034 * hs, -0.034 * hs, 0.014), v3(sx * 0.05 * hs, -0.058 * hs, 0.03 * hs), v3(sx * 0.046 * hs, -0.078 * hs, 0.042 * hs)], { r: (t) => 0.012 * hs * (1 - t * 0.25), radial: 6, segs: 5 }), col, { mat });
  }
  if (glove !== undefined) {
    // flared gauntlet cuff on the forearm end
    rb.add(`fore${side}`, G.cyl(0.056 * B.lw * k, 0.046 * B.lw * k, 0.07 * k, 14, true), shadeHex(glove, 0.08), { pos: [0, -c.fore + 0.045 * k, 0], mat: 'metal' });
  }
}

// ====================================================================== legs & boots
function buildLegs(c: Ctx): void {
  const { rb, s, B, k } = c;
  const lw = B.lw;
  const feet = s.legs.feet ?? (s.torso.style === 'plate' ? 'greave' : 'boot');
  for (const side of ['R', 'L'] as const) {
    const sx = side === 'R' ? -1 : 1;
    const leg = `leg${side}`, sh = `shin${side}`;
    const H = rb.wpos(leg), K = rb.wpos(sh), A = rb.wpos(sh, [0, -c.shin, 0]);
    const dT = K.clone().sub(H).normalize(), dS = A.clone().sub(K).normalize();
    const pts = [H.clone().add(v3(0, 0.07 * k, 0)), H.clone().addScaledVector(dT, c.thigh * 0.45), K.clone(), K.clone().addScaledVector(dS, c.shin * 0.5), A.clone()];
    const total = 0.07 * k + c.thigh + c.shin;
    const sK = (0.07 * k + c.thigh) / total;
    const r = (t: number): [number, number] => {
      if (t < sK) {
        const u = t / sK;
        const rr = (0.094 - 0.03 * u - 0.008 * u * u) * lw;
        return [rr * 0.96, rr * (1 + 0.04 * Math.sin(u * PI))];
      }
      const u = (t - sK) / (1 - sK);
      const calf = Math.sin(Math.min(1, u * 1.8) * PI * 0.5) * (1 - u) * 0.014;
      const rr = (0.056 - 0.016 * u) * lw + calf * lw;
      return [rr * 0.95, rr + calf * 0.3];
    };
    const geo = tube(pts, { r, radial: 12, segs: 18, ref: v3(0, 0, 1), shift: (t) => (t > sK ? [0, -Math.sin(((t - sK) / (1 - sK)) * PI) * 0.008] : [0, 0]) });
    rb.add(leg, geo, s.legs.color, {
      world: true,
      chain: { bones: ['hips', leg, sh], planes: [{ o: H.clone().add(v3(0, 0.02, 0)), n: dT, r: 0.05 * k }, { o: K, n: dT.clone().add(dS).normalize(), r: 0.05 * k }] },
      mat: 'cloth',
    });
    buildFoot(c, side, feet, sx);
  }
}

function buildFoot(c: Ctx, side: 'R' | 'L', feet: string, sx: number): void {
  const { rb, s, B, k } = c;
  const sh = `shin${side}`;
  const lw = B.lw;
  const boot = s.legs.boots;
  const ay = -c.shin; // ankle in shin space
  // ground in shin space (≈ ankle - footH)
  const gy = ay - c.footH + 0.002;
  const fl = 0.135 * k * (0.75 + 0.25 * lw) * (s.build === 'small' ? 1.15 : 1);
  const fw = 0.05 * lw * k;
  const sole = feet === 'sneaker' ? 0xf2f0ea : shadeHex(boot, -0.45);
  // foot body: tapered blob from heel to toe
  const foot = sphere(14, 10, (d, o) => {
    const front = d.z > 0 ? 1 : 0;
    const z = d.z * (front ? fl * 0.72 : fl * 0.3);
    const toeT = Math.max(0, d.z);
    const x = d.x * fw * (1 - 0.18 * toeT * toeT);
    let y = d.y * c.footH * 0.62 * (1 - 0.45 * toeT * toeT);
    y = Math.max(y, -c.footH * 0.5);
    o.set(x, y, z);
  }, { paint: (d) => (d.y < -0.55 ? sole : boot) });
  const fz = 0.03 * k;
  rb.add(sh, foot, null, { pos: [0, gy + c.footH * 0.5, fz], mat: feet === 'greave' ? 'metal' : 'leather' });
  // sole slab
  rb.add(sh, blob(fw * 1.08, 0.012 * k, fl * 0.53, 12, 6), sole, { pos: [0, gy + 0.012 * k, fz + fl * 0.2], mat: feet === 'sneaker' ? 'paint' : 'leather' });
  if (feet === 'claw') {
    for (let i = -1; i <= 1; i++) rb.add(sh, G.cone(0.014 * k, 0.06 * k, 6), 0xe8e0c8, { pos: [i * fw * 0.6, gy + 0.015, fz + fl * 0.72], rot: [PI / 2 + 0.3, 0, 0], mat: 'bone' });
    return;
  }
  if (feet === 'sandal') return;
  // boot shaft + cuff
  const bootTop = feet === 'sneaker' ? 0.14 * k : feet === 'greave' ? c.shin * 0.92 : c.shin * 0.62;
  const shaft = tube([v3(0, ay - 0.01, 0.004), v3(0, ay + bootTop * 0.5, -0.004), v3(0, ay + bootTop, 0)], {
    r: (t) => { const rr = (0.05 + 0.012 * t) * lw * k + 0.006; return [rr, rr * 1.05]; }, radial: 12, segs: 6, caps: [false, false],
  });
  rb.add(sh, shaft, boot, { mat: feet === 'greave' ? 'metal' : 'leather' });
  if (feet === 'sneaker') {
    rb.add(sh, G.torus(0.056 * lw * k, 0.009, 6, 14), 0xf2f0ea, { pos: [0, ay + bootTop, 0], rot: [PI / 2, 0, 0], mat: 'cloth' });
    // laces / stripe
    for (let i = 0; i < 3; i++) rb.add(sh, G.box(0.04 * k, 0.006, 0.01, 0.3), 0xf2f0ea, { pos: [0, ay - 0.025 * k - i * 0.012 * k, 0.052 * k + i * 0.018 * k], rot: [0.9, 0, 0] });
    rb.add(sh, G.box(0.006, 0.02, fl * 0.5, 0.3), c.s.torso.accent ?? 0x7ff3ff, { pos: [sx * fw * 1.02, gy + 0.03 * k, fz], kind: 'glow' });
    return;
  }
  // cuff
  const cuffR = (0.064 * lw * k + 0.008);
  rb.add(sh, tube([v3(0, ay + bootTop - 0.03 * k, 0), v3(0, ay + bootTop + 0.012 * k, 0.004)], { r: (t) => [cuffR * (1 + t * 0.12), cuffR * (1.06 + t * 0.14)], radial: 14, segs: 3, caps: [false, false] }), shadeHex(boot, feet === 'greave' ? 0.12 : 0.1), { mat: feet === 'greave' ? 'metal' : 'leather' });
  if (feet === 'greave') {
    // knee cop
    rb.add(sh, blob(0.062 * lw * k, 0.06 * k, 0.04 * k, 12, 8), shadeHex(boot, 0.06), { pos: [0, 0.008, 0.045 * lw * k], mat: 'metal' });
    rb.add(sh, G.torus(0.035 * k, 0.008, 5, 12), c.trim, { pos: [0, 0.008, 0.07 * lw * k], mat: 'gold' });
    // toe cap plate
    rb.add(sh, blob(fw * 0.9, 0.022 * k, fl * 0.3, 10, 7), shadeHex(boot, 0.08), { pos: [0, gy + c.footH * 0.55, fz + fl * 0.42], rot: [0.25, 0, 0], mat: 'metal' });
  } else {
    // strap with buckle
    rb.add(sh, G.torus(0.057 * lw * k + 0.004, 0.006, 4, 16), shadeHex(boot, -0.3), { pos: [0, ay + bootTop * 0.45, 0], rot: [PI / 2, 0, 0], scl: [1, 1.05, 1], mat: 'leather' });
    rb.add(sh, G.box(0.02 * k, 0.018 * k, 0.008, 0.3), c.s.belt !== undefined ? shadeHex(c.s.belt, 0.2) : 0xc8a860, { pos: [sx * 0.05 * lw * k, ay + bootTop * 0.45, 0.02 * k], rot: [0, sx * 0.9, 0], mat: 'gold' });
  }
}

// ====================================================================== neck & head
function buildNeckHead(c: Ctx): void {
  const { rb, s, k, head } = c;
  const top = rb.wpos('head', [0, head.chin * 0.4 + head.RY * 0.35, -head.RZ * 0.22]);
  const bot = rb.wpos('torso', [0, 0.35 * k, -0.01]);
  const nr = 0.052 * c.B.neck * (0.75 + 0.25 * c.hs);
  const neck = tube([bot, bot.clone().lerp(top, 0.5), top], { r: (t) => { const r = nr * (1.15 - 0.15 * t); return [r, r * 0.95]; }, radial: 12, segs: 6, caps: [false, true] });
  const nh = rb.wpos('head');
  rb.add('neck', neck, s.face === 'none' ? 0x0b0a12 : c.skin, {
    world: true,
    chain: { bones: ['torso', 'neck', 'head'], planes: [{ o: rb.wpos('neck'), n: v3(0, 1, 0), r: 0.025 * k }, { o: nh.clone().add(v3(0, 0.02, 0)), n: v3(0, 1, 0), r: 0.025 * k }] },
    mat: 'skin',
  });
  const faceless = s.face === 'none';
  const skull = s.face === 'skull';
  const skinCol = faceless ? 0x0b0a12 : c.skin;
  const geo = sphere(30, 22, head.fn, skull ? { paint: (d) => (d.z > 0.5 && Math.abs(d.y + 0.05) < 0.12 && Math.abs(Math.abs(d.x) - 0.36) < 0.16 ? 0x0a0810 : c.skin) } : {});
  rb.add('head', geo, skull ? null : skinCol, { mat: faceless ? 'cloth' : skull ? 'bone' : 'skin' });
  if (faceless) {
    // void under a hood: two glowing eyes
    for (const sx of [-1, 1]) rb.add('head', blob(head.R * 0.17, head.R * 0.09, 0.012, 10, 6), s.glow, { pos: [sx * head.R * 0.36, head.eyesY, head.RZ * 0.92], rot: [0, sx * 0.25, -sx * 0.18], kind: 'glow' });
  } else if (skull) buildSkullFace(c);
}

function buildSkullFace(c: Ctx): void {
  const { rb, head, s } = c;
  const R = head.R;
  const bone = c.skin;
  const p = v3(), n = v3();
  for (const sx of [-1, 1]) {
    head.surface(sx * R * 0.36, head.eyesY, p, n);
    // deep socket + glowing ember eye
    rb.add('head', blob(R * 0.24, R * 0.21, R * 0.08, 12, 8), 0x07060a, { pos: [p.x, p.y, p.z - 0.008], mat: 'stone' });
    rb.add('head', blob(R * 0.1, R * 0.08, R * 0.05, 10, 8), s.glow, { pos: [p.x, p.y, p.z + 0.004], kind: 'glow' });
    // cheekbones
    head.surface(sx * R * 0.55, head.eyesY - head.RY * 0.32, p, n);
    rb.add('head', blob(R * 0.16, R * 0.08, R * 0.08, 10, 6), shadeHex(bone, 0.05), { pos: [p.x, p.y, p.z - 0.01], mat: 'bone' });
  }
  // nasal cavity
  head.surface(0, head.eyesY - head.RY * 0.32, p, n);
  rb.add('head', G.cone(R * 0.09, R * 0.18, 3), 0x07060a, { pos: [p.x, p.y, p.z], rot: [PI, 0, 0], mat: 'stone' });
  // teeth row
  for (let i = -3; i <= 3; i++) {
    head.surface(i * R * 0.085, head.mouthY, p, n);
    rb.add('head', G.box(R * 0.07, R * 0.12, R * 0.05, 0.3), i % 2 ? shadeHex(bone, 0.1) : bone, { pos: [p.x, p.y, p.z], mat: 'bone' });
  }
}
